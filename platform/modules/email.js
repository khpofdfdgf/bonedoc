// Mô-đun nền tảng "email": MỘT cổng gửi email cho cả hệ thống (mã đăng nhập / xác minh / đặt lại mật khẩu của app người bệnh...).
// Xem docs/modules/email.md. Phần thuần: ./email/lib.js; SMTP không thư viện: ./email/smtp.js. Cấu trúc giống cổng SMS (platform/modules/sms.js).
//
// pctx.services.email (phòng khám dùng qua ctx.platform?.services?.email):
//   status() / live()
//   send({ to, template, vars }, { tenant, ref }) -> { ok, id, mock }     CHỈ theo mẫu (email/lib.js TEMPLATES). Ghi nhật ký rồi gửi ngầm.
//   otp.send({ email, purpose, ip, template }) / otp.verify({ email, purpose, code })   mã 6 số, 5 phút, gửi lại sau 60 giây, 5 lần thử
//   mockOutbox() (chỉ khi không chạy thật), drain() (kiểm thử)
//   sender(code) / setSender(code, { from_name, reply_to })   tên người gửi của từng phòng khám (cùng địa chỉ gửi)
// Cấu hình: trang /platform > Gửi email (lưu mã hóa trong platform.db) đè biến môi trường cùng tên: EMAIL_PROVIDER = mock | smtp | http, EMAIL_FROM, EMAIL_FROM_NAME, EMAIL_CLINIC_FROM_NAME, SMTP_HOST / SMTP_PORT / SMTP_SECURE / SMTP_USER / SMTP_PASS,
// EMAIL_HTTP_URL / EMAIL_HTTP_SECRET. Chạy thật mà chưa cấu hình: send() trả 503 (trừ EMAIL_MOCK_OK=1).
// Nhật ký email_log không lưu địa chỉ rõ và nội dung: chỉ mã băm, địa chỉ che, trạng thái. Nội dung mã hóa chỉ giữ lúc chờ gửi.
const runtime = require('../../core/runtime');
const crypto = require('node:crypto');
const L = require('./email/lib');
const { smtpSend } = require('./email/smtp');
const { rateLimiter, PROD } = require('../../core/app');
const { ipBucket } = require('../../core/ipbucket');
const G = require('./gateway/store');

// Địa chỉ gửi phải là email đúng ngay lúc lưu (lỗi gõ đã gặp: anhk@gmail,com với dấu phẩy thay dấu chấm,
// lưu được nhưng cổng lặng lẽ ở chế độ mô phỏng).
const emailAddr = (key) => (v) => {
  if (L.isEmail(v)) return v;
  const e = new Error(v.includes(',') ? 'Địa chỉ email có dấu phẩy. Đổi thành dấu chấm, vd. ten@gmail.com' : 'Địa chỉ email chưa đúng, vd. ten@gmail.com');
  e.status = 400; e.field = key;
  throw e;
};

// Mẫu tên người gửi cho thư của phòng khám: phải có {clinic}, không có ký tự dễ giả địa chỉ.
const clinicFrom = (key) => (v) => {
  const bad = (m) => { const e = new Error(m); e.status = 400; e.field = key; throw e; };
  if (!v.includes('{clinic}')) bad('Cần có {clinic} (chỗ điền tên phòng khám), vd. {clinic} qua Bonedoc');
  if (/[<>"\\@\r\n]/.test(v)) bad('Không dùng các ký tự < > " \\ @');
  if (v.length > 60) bad('Tối đa 60 ký tự');
  return v;
};

// Ô cấu hình trên trang /platform > Gửi email (đè biến môi trường cùng tên).
const FIELDS = [
  G.field('EMAIL_PROVIDER', 'Cách gửi', G.pick(Object.keys(L.PROVIDERS)), { kind: 'select', options: Object.entries(L.PROVIDERS).map(([k, p]) => ({ value: k, label: p.label })) }),
  G.field('EMAIL_FROM', 'Địa chỉ gửi', emailAddr, { hint: 'vd. khongtraloi@ten-mien.vn (tên miền có SPF, DKIM, DMARC)' }),
  G.field('EMAIL_FROM_NAME', 'Tên người gửi', G.text(60), { hint: 'vd. Bonedoc (thư của hệ thống, app người bệnh)' }),
  G.field('EMAIL_CLINIC_FROM_NAME', 'Tên người gửi thư của phòng khám', clinicFrom, { hint: 'Mọi phòng khám gửi từ cùng địa chỉ trên, mỗi phòng khám một tên. {clinic} = tên phòng khám. Để trống = {clinic}. vd. {clinic} qua Bonedoc' }),
  G.field('SMTP_HOST', 'SMTP: máy chủ', G.text(200), { show: 'smtp', hint: 'vd. smtp.gmail.com' }),
  G.field('SMTP_PORT', 'SMTP: cổng', G.int(1, 65535), { show: 'smtp', kind: 'number', hint: '465 (TLS) hoặc 587 (STARTTLS)' }),
  G.field('SMTP_SECURE', 'SMTP: mã hóa', G.pick(['tls', 'starttls', 'none']), { show: 'smtp', kind: 'select', options: [{ value: 'tls', label: 'TLS (cổng 465)' }, { value: 'starttls', label: 'STARTTLS (cổng 587)' }, { value: 'none', label: 'Không (chỉ máy thử)' }] }),
  G.field('SMTP_USER', 'SMTP: tài khoản', G.text(200), { show: 'smtp' }),
  G.field('SMTP_PASS', 'SMTP: mật khẩu', G.text(200), { secret: true, show: 'smtp' }),
  G.field('EMAIL_HTTP_URL', 'Cổng riêng: địa chỉ https', G.https, { show: 'http' }),
  G.field('EMAIL_HTTP_SECRET', 'Cổng riêng: khóa ký', G.text(200), { secret: true, show: 'http' }),
  G.field('EMAIL_DAILY_MAX', 'Tối đa thư thường mỗi ngày (cả hệ thống)', G.int(1, 1000000), { group: 'limits', kind: 'number' }),
  G.field('EMAIL_OTP_DAILY_MAX', 'Tối đa mã OTP mỗi ngày', G.int(1, 1000000), { group: 'limits', kind: 'number' }),
  G.field('EMAIL_TENANT_DAILY_MAX', 'Tối đa mỗi phòng khám mỗi ngày', G.int(1, 1000000), { group: 'limits', kind: 'number' }),
  G.field('EMAIL_ADDR_10MIN_MAX', 'Tối đa tới một địa chỉ trong 10 phút', G.int(1, 100), { group: 'limits', kind: 'number' }),
  G.field('EMAIL_ADDR_DAY_MAX', 'Tối đa tới một địa chỉ mỗi ngày', G.int(1, 500), { group: 'limits', kind: 'number' }),
];

const OTP_TTL = 300, OTP_RESEND = 60, OTP_MAX_TRIES = 5;
const QUEUE_MAX_AGE = 15 * 60e3, LOG_KEEP_DAYS = 400;

function migrate(pdb) {
  G.migrate(pdb);
  pdb.exec(`
  CREATE TABLE IF NOT EXISTS email_log(
    id INTEGER PRIMARY KEY, created_at TEXT NOT NULL, tenant_code TEXT, kind TEXT NOT NULL, template TEXT, ref TEXT,
    addr_hash TEXT NOT NULL, addr_mask TEXT NOT NULL, provider TEXT NOT NULL, provider_id TEXT, status TEXT NOT NULL, error TEXT,
    attempts INTEGER NOT NULL DEFAULT 0, payload_enc TEXT, sent_at TEXT);
  CREATE INDEX IF NOT EXISTS email_log_addr ON email_log(addr_hash, created_at);
  CREATE INDEX IF NOT EXISTS email_log_status ON email_log(status, created_at);
  CREATE TABLE IF NOT EXISTS email_otp(
    id INTEGER PRIMARY KEY, addr_hash TEXT NOT NULL, purpose TEXT NOT NULL, code_hash TEXT NOT NULL, expires_at TEXT NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0, used_at TEXT, ip_hash TEXT, created_at TEXT NOT NULL);
  CREATE INDEX IF NOT EXISTS email_otp_addr ON email_otp(addr_hash, purpose, created_at);
  -- Nhập sai mã (mỗi lần một dòng), để chặn đoán mã tích lũy theo ngày / tuần cho từng (địa chỉ, mục đích). Giữ 7 ngày.
  CREATE TABLE IF NOT EXISTS email_otp_fails(id INTEGER PRIMARY KEY, addr_hash TEXT NOT NULL, purpose TEXT NOT NULL, at TEXT NOT NULL);
  CREATE INDEX IF NOT EXISTS email_otp_fails_addr ON email_otp_fails(addr_hash, purpose, at);
  `);
  // ck_hash: khóa ĐẾM giới hạn (bỏ +tag, gộp dấu chấm gmail); addr_hash vẫn là địa chỉ nguyên để so mã.
  if (!pdb.all('PRAGMA table_info(email_otp)').some((c) => c.name === 'ck_hash')) pdb.exec('ALTER TABLE email_otp ADD COLUMN ck_hash TEXT');
  pdb.exec('CREATE INDEX IF NOT EXISTS email_otp_ck ON email_otp(ck_hash, purpose, created_at)');
  // Tên người gửi riêng của phòng khám (trống = tên phòng khám) và email nhận thư trả lời (Reply-To; trống = không đặt).
  const tcols = pdb.all('PRAGMA table_info(tenants)').map((c) => c.name);
  for (const c of ['email_from_name', 'email_reply_to']) if (!tcols.includes(c)) pdb.exec(`ALTER TABLE tenants ADD COLUMN ${c} TEXT`);
}

function routes(pr, pctx) {
  const { pdb, fail, audit, PC, log } = pctx;
  const S = G.store(pdb, PC);
  const getCfg = () => L.config(S.env('email'));
  const iso = (ms = Date.now()) => new Date(ms).toISOString();
  const ago = (ms) => iso(Date.now() - ms);
  const count = (where, ...a) => pdb.get(`SELECT COUNT(*) n FROM email_log WHERE ${where}`, ...a).n;
  const addrHash = (e) => PC.blindHash('email:' + L.normEmail(e));                       // địa chỉ nguyên (so mã)
  const limHash = (e) => PC.blindHash('email-lim:' + L.limitKey(e));                     // khóa đếm giới hạn: bỏ +tag, gộp dấu chấm gmail
  const retryDelays = () => { const v = String(process.env.EMAIL_RETRY_MS || '5000,30000').split(',').map(Number).filter((n) => Number.isFinite(n) && n >= 0); return v.length ? v : [5000, 30000]; };
  const scrub = (e) => (e ? String(e).replace(/[A-Za-z0-9._+-]+@[A-Za-z0-9.-]+/g, '***@***').replace(/\d{7,}/g, '***').slice(0, 300) : null);
  const devOtp = () => !PROD && process.env.DEV_OTP === '1';
  // Cảnh báo một lần mỗi ngày khi mã email trong ngày đạt 80% hạn mức (như cổng SMS)
  let warnedDay = '';
  const nearLimit = (cfg) => count("kind = 'otp' AND created_at >= ?", ago(864e5)) >= Math.ceil(cfg.otp_daily_max * 0.8);
  const warnNear = (cfg) => { const d = iso().slice(0, 10); if (warnedDay !== d && nearLimit(cfg)) { warnedDay = d; log('[email] CẢNH BÁO: mã đăng nhập email trong ngày đã đạt 80% hạn mức (EMAIL_OTP_DAILY_MAX=' + cfg.otp_daily_max + ').'); } };

  // B-9: cảnh báo sao lưu (backup_alert) không bị hạn mức thư theo phòng khám / toàn hệ thống chặn (thư OTP, báo cáo, phiếu lương có thể đã dùng hết hạn mức);
  // vẫn chịu giới hạn theo địa chỉ nhận, và tối đa ALERT_DAILY_MAX thư mỗi phòng khám mỗi ngày để không thành đường gửi thư tràn.
  const ALERT_TEMPLATES = ['backup_alert'], ALERT_DAILY_MAX = 50;
  function limits(cfg, { ah, tenant, kind, template }) {
    if (count('addr_hash = ? AND created_at >= ?', ah, ago(600e3)) >= cfg.addr_10min_max) fail(429, 'Đã gửi quá nhiều thư tới địa chỉ này. Thử lại sau 10 phút.');
    if (count('addr_hash = ? AND created_at >= ?', ah, ago(864e5)) >= cfg.addr_day_max) fail(429, 'Địa chỉ này đã nhận quá nhiều thư trong ngày. Thử lại vào ngày mai.');
    if (ALERT_TEMPLATES.includes(template)) {
      if (count('template = ? AND tenant_code IS ? AND created_at >= ?', template, tenant, ago(864e5)) >= ALERT_DAILY_MAX) fail(429, 'Phòng khám đã gửi quá nhiều cảnh báo trong ngày.');
      return;
    }
    if (tenant && count('tenant_code = ? AND created_at >= ?', tenant, ago(864e5)) >= cfg.tenant_daily_max) fail(429, 'Phòng khám đã gửi hết số thư cho phép trong ngày.');
    if (kind === 'otp') { if (count("kind = 'otp' AND created_at >= ?", ago(864e5)) >= cfg.otp_daily_max) fail(429, 'Hệ thống đã gửi hết số mã xác thực qua email cho phép trong ngày. Thử lại sau.'); }
    else if (count("kind <> 'otp' AND created_at >= ?", ago(864e5)) >= cfg.daily_max) fail(429, 'Hệ thống đã gửi hết số thư cho phép trong ngày.');
  }

  const outbox = [];
  let chain = Promise.resolve(), inflight = 0;
  function schedule(id, delay = 0) {
    inflight++;
    const run = () => { chain = chain.then(() => deliver(id)).catch((e) => log('[email] gửi lỗi', id, e.message)).finally(() => { inflight--; }); };
    if (delay > 0) { const t = setTimeout(run, delay); t.unref?.(); } else run();
  }
  async function drain() { for (let i = 0; i < 1000 && inflight > 0; i++) { await chain; await new Promise((r) => setTimeout(r, 5)); } }
  const finish = (id, status, error, attempts) => pdb.run('UPDATE email_log SET status = ?, error = ?, attempts = COALESCE(?, attempts), payload_enc = NULL WHERE id = ?', status, scrub(error), attempts ?? null, id);

  async function deliver(id) {
    const row = pdb.get('SELECT * FROM email_log WHERE id = ?', id);
    if (!row || row.status !== 'queued' || !row.payload_enc) return;
    if (Date.now() - Date.parse(row.created_at) > QUEUE_MAX_AGE) { finish(id, 'expired', 'Quá hạn chờ gửi'); return; }
    const cfg = getCfg();
    if (!cfg.live || cfg.provider !== row.provider) { finish(id, 'failed', 'Nhà cung cấp email đã đổi hoặc chưa cấu hình'); return; }
    let msg;
    try { msg = JSON.parse(PC.decrypt(row.payload_enc)); } catch { finish(id, 'failed', 'Không đọc được thư chờ gửi'); return; }
    const attempts = row.attempts + 1;
    pdb.run('UPDATE email_log SET attempts = ? WHERE id = ?', attempts, id);
    let r;
    try {
      if (row.provider === 'smtp') {
        if (!L.smtpOk(cfg.smtp, { allowLocal: cfg.allow_local, prod: PROD })) throw Object.assign(new Error('SMTP_HOST / SMTP_SECURE không hợp lệ (cần TLS)'), { retry: false });
        // thư của phòng khám: tên người gửi + Reply-To theo phòng khám (lưu trong thư chờ gửi lúc send); thư hệ thống: tên chung
        const m = L.buildMessage({ from: cfg.from, fromName: msg.from_name || cfg.from_name, to: msg.to, replyTo: msg.reply_to || null, replyName: msg.from_name || null,
          subject: msg.subject, text: msg.text, messageId: `bd${id}.${crypto.randomBytes(6).toString('hex')}@${cfg.from.split('@')[1]}` });
        const res = await smtpSend({ ...cfg.smtp, from: cfg.from, to: msg.to, data: m.data, timeoutMs: cfg.timeout_ms });
        r = { ok: true, id: res.id || m.id };
      } else {
        if (!L.httpUrlOk(cfg.http_url, { allowLocal: cfg.allow_local, prod: PROD })) throw Object.assign(new Error('EMAIL_HTTP_URL không hợp lệ (cần https)'), { retry: false });
        const body = JSON.stringify({ id: 'bd' + id, from: cfg.from, from_name: msg.from_name || cfg.from_name, ...(msg.reply_to ? { reply_to: msg.reply_to } : {}), to: msg.to, subject: msg.subject, text: msg.text });
        const ts = String(Math.floor(Date.now() / 1000));
        const sig = crypto.createHmac('sha256', cfg.http_secret).update(ts + '.' + body).digest('hex');
        const res = await fetch(cfg.http_url, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Bonedoc-Timestamp': ts, 'X-Bonedoc-Signature': sig }, body, redirect: 'error', signal: AbortSignal.timeout(cfg.timeout_ms) });
        const raw = (await res.text()).slice(0, 4000);
        let b = {}; try { b = JSON.parse(raw); } catch { /* không phải JSON */ }
        if (res.status >= 200 && res.status < 300 && b.ok !== false) r = { ok: true, id: b.id != null ? String(b.id).slice(0, 120) : null };
        else throw Object.assign(new Error(`HTTP ${res.status}: ${String(b.error || 'bị từ chối').slice(0, 120)}`), { retry: res.status >= 500 || res.status === 429 });
      }
    } catch (e) {
      const retry = e.retry !== false, delays = retryDelays();
      if (retry && attempts <= delays.length) { pdb.run('UPDATE email_log SET error = ? WHERE id = ?', scrub(e.message), id); schedule(id, delays[attempts - 1]); return; }
      finish(id, 'failed', e.message, attempts); return;
    }
    pdb.run("UPDATE email_log SET status = 'sent', provider_id = ?, sent_at = ?, error = NULL, payload_enc = NULL WHERE id = ?", r.id, iso(), id);
  }

  // ---------- Tên người gửi theo phòng khám ----------
  // Mọi phòng khám gửi từ CÙNG địa chỉ gửi của hệ thống (EMAIL_FROM), nhưng tên người gửi là tên phòng khám (hoặc tên riêng phòng khám đặt),
  // theo mẫu EMAIL_CLINIC_FROM_NAME ({clinic}). Reply-To: email phòng khám muốn nhận thư trả lời (không đặt thì không có).
  const tenantRow = (code) => pdb.get('SELECT code, name, email_from_name, email_reply_to FROM tenants WHERE code = ?', String(code || '').toUpperCase().slice(0, 12));
  function senderFor(code, cfg = getCfg()) {
    const t = code ? tenantRow(code) : null;
    if (!t) return { name: cfg.from_name, reply_to: null, clinic: false };
    return { name: L.senderName(cfg.clinic_from, t.email_from_name || t.name) || cfg.from_name, reply_to: L.isEmail(t.email_reply_to) ? L.normEmail(t.email_reply_to) : null, clinic: true };
  }
  function senderView(code) {
    const t = tenantRow(code) || fail(404, 'Không thấy phòng khám');
    const cfg = getCfg(), s = senderFor(t.code, cfg);
    return { code: t.code, clinic_name: t.name, custom_name: t.email_from_name || null, reply_to: t.email_reply_to || null,
      from_name: s.name, from_address: cfg.from || null, format: cfg.clinic_from, live: cfg.live,
      preview: cfg.from ? `${s.name} <${cfg.from}>` : s.name };
  }
  // Đổi tên người gửi / Reply-To của một phòng khám. b: { from_name?, reply_to? } ('' hoặc null = bỏ). Trả { view, changed }.
  function setSender(code, b = {}) {
    const t = tenantRow(code) || fail(404, 'Không thấy phòng khám');
    const sets = {};
    if (b.from_name !== undefined) {
      const raw = L.oneLine(b.from_name ?? '');
      if (/[<>"\\@]/.test(raw)) fail(400, 'Tên người gửi không dùng các ký tự < > " \\ @', { field: 'from_name' });
      if (raw.length > 60) fail(400, 'Tên người gửi tối đa 60 ký tự', { field: 'from_name' });
      sets.email_from_name = L.displayName(raw) || null;
    }
    if (b.reply_to !== undefined) {
      const e = L.normEmail(b.reply_to ?? '');
      if (e && !L.isEmail(e)) fail(400, e.includes(',') ? 'Địa chỉ email có dấu phẩy. Đổi thành dấu chấm, vd. ten@gmail.com' : 'Email nhận thư trả lời chưa đúng, vd. lienhe@phongkham.vn', { field: 'reply_to' });
      sets.email_reply_to = e || null;
    }
    const ks = Object.keys(sets).filter((k) => (sets[k] ?? null) !== (t[k] ?? null));
    if (ks.length) pdb.run(`UPDATE tenants SET ${ks.map((k) => k + ' = ?').join(', ')} WHERE code = ?`, ...ks.map((k) => sets[k]), t.code);
    return { view: senderView(t.code), changed: Object.fromEntries(ks.map((k) => [k, sets[k]])) };
  }
  // Nhật ký: không ghi email rõ (chỉ che), tên người gửi ghi rõ.
  const maskSender = (c) => Object.fromEntries(Object.entries(c).map(([k, v]) => [k, k === 'email_reply_to' && v ? L.maskEmail(v) : v]));

  // Gửi một thư theo mẫu. opts: { tenant, ref }
  function send(m = {}, opts = {}) {
    const cfg = getCfg();
    if (!cfg.live && PROD && !cfg.mock_ok) fail(503, 'Chưa cấu hình gửi email. Liên hệ quản trị hệ thống.');
    const to = L.normEmail(m.to);
    if (!L.isEmail(to)) fail(400, 'Địa chỉ email không hợp lệ', { field: 'email' });
    if (!m.template) fail(400, 'Thư chỉ gửi theo mẫu (template)');
    let r; try { r = L.render(m.template, m.vars || {}); } catch (e) { fail(400, e.message); }
    const tenant = opts.tenant ? String(opts.tenant).toUpperCase().slice(0, 12) : null, ah = limHash(to);
    limits(cfg, { ah, tenant, kind: r.kind, template: m.template });
    if (r.kind === 'otp') warnNear(cfg);
    const provider = cfg.live ? cfg.provider : 'mock', t = iso();
    const who = senderFor(tenant, cfg), extra = who.clinic ? { from_name: who.name, ...(who.reply_to ? { reply_to: who.reply_to } : {}) } : {};
    const id = pdb.run(`INSERT INTO email_log(created_at, tenant_code, kind, template, ref, addr_hash, addr_mask, provider, status, payload_enc) VALUES (?,?,?,?,?,?,?,?,?,?)`,
      t, tenant, r.kind, m.template, opts.ref ? String(opts.ref).slice(0, 60) : null, ah, L.maskEmail(to), provider, provider === 'mock' ? 'mock' : 'queued',
      provider === 'mock' ? null : PC.encrypt(JSON.stringify({ to, subject: r.subject, text: r.text, ...extra }))).id;
    if (provider === 'mock') { if (!PROD) { outbox.push({ id, at: t, to, subject: r.subject, text: r.text, template: m.template, tenant, from_name: who.name, reply_to: who.reply_to }); if (outbox.length > 50) outbox.shift(); } }
    else schedule(id);
    return { ok: true, id, mock: provider === 'mock' };
  }

  // ---------- Mã OTP qua email ----------
  // Giới hạn tính theo khóa ĐẾM (limHash: bỏ +tag, gộp dấu chấm gmail) và mục đích, không gộp mọi mục đích:
  //   3 mã / 10 phút cho mỗi (mục đích, hộp thư, dải IP) và 8 mã / giờ cho mỗi (mục đích, hộp thư) từ mọi IP; trần 10 mã / ngày mỗi hộp thư.
  // Người ngoài xin mã cho hộp thư của người khác không chiếm hết lượt của chủ hộp thư (khác dải IP) và không làm mất mã chủ hộp thư đã nhận:
  // mã mới KHÔNG vô hiệu mã cũ còn hạn (giữ tối đa 3 mã còn hạn); dùng đúng một mã thì các mã còn lại cùng (địa chỉ, mục đích) hết hiệu lực.
  const ipRl = rateLimiter({ windowMs: 600e3 }), ipDayRl = rateLimiter({ windowMs: 864e5 });
  const otpHash = (ah, purpose, code) => PC.blindHash(`email-otp:${ah}:${purpose}:${code}`);
  const MAX_LIVE = 3, FAIL_DAY = 15, FAIL_WEEK = 40;
  const failCount = (ah, purpose, ms) => pdb.get('SELECT COUNT(*) n FROM email_otp_fails WHERE addr_hash = ? AND purpose = ? AND at > ?', ah, purpose, ago(ms)).n;
  function otpSend({ email, purpose, ip = null, tenant = null, template = 'otp_login' } = {}) {
    const e = L.normEmail(email);
    if (!L.isEmail(e)) fail(400, 'Địa chỉ email không hợp lệ', { field: 'email' });
    if (!/^[a-z_]{2,20}$/.test(String(purpose))) fail(400, 'Mục đích mã không hợp lệ');
    if (!Object.prototype.hasOwnProperty.call(L.TEMPLATES, template) || L.TEMPLATES[template].kind !== 'otp') fail(400, 'Mẫu thư mã không hợp lệ');
    const ah = addrHash(e), ck = limHash(e), ipb = ipBucket(ip), iph = ipb ? PC.blindHash('ip:' + ipb) : null;
    const c = (w, ...a) => pdb.get(`SELECT COUNT(*) n FROM email_otp WHERE ${w}`, ...a).n;
    if (c('ck_hash = ? AND purpose = ? AND ip_hash IS ? AND created_at > ?', ck, purpose, iph, ago(600e3)) >= 3) fail(429, 'Đã gửi quá nhiều mã. Thử lại sau 10 phút.');
    if (c('ck_hash = ? AND purpose = ? AND created_at > ?', ck, purpose, ago(3600e3)) >= 8) fail(429, 'Đã gửi quá nhiều mã. Thử lại sau.');
    if (c('ck_hash = ? AND created_at > ?', ck, ago(864e5)) >= 10) fail(429, 'Đã gửi quá nhiều mã trong ngày. Thử lại vào ngày mai.');
    const last = pdb.get('SELECT created_at FROM email_otp WHERE ck_hash = ? AND purpose = ? AND ip_hash IS ? ORDER BY id DESC LIMIT 1', ck, purpose, iph);
    const wait = last ? OTP_RESEND - Math.floor((Date.now() - Date.parse(last.created_at)) / 1000) : 0;
    if (wait > 0) fail(429, `Vui lòng chờ ${wait} giây rồi gửi lại mã`, { resend_in: wait });
    if (ipb) {
      if (ipRl.count('otp:' + ipb) >= 20 || ipDayRl.count('otp:' + ipb) >= 50) fail(429, 'Thao tác quá nhiều lần. Thử lại sau.');
      ipRl.note('otp:' + ipb); ipDayRl.note('otp:' + ipb);
    }
    const code = String(crypto.randomInt(0, 1e6)).padStart(6, '0');
    const r = send({ to: e, template, vars: { code, minutes: OTP_TTL / 60 } }, { tenant, ref: 'otp:' + purpose });
    pdb.run('INSERT INTO email_otp(addr_hash, ck_hash, purpose, code_hash, expires_at, ip_hash, created_at) VALUES (?,?,?,?,?,?,?)',
      ah, ck, purpose, otpHash(ah, purpose, code), iso(Date.now() + OTP_TTL * 1000), iph, iso());
    // giữ tối đa MAX_LIVE mã còn hạn: mã cũ nhất bị thay
    pdb.run(`UPDATE email_otp SET used_at = 'superseded' WHERE addr_hash = ? AND purpose = ? AND used_at IS NULL AND id NOT IN
      (SELECT id FROM email_otp WHERE addr_hash = ? AND purpose = ? AND used_at IS NULL ORDER BY id DESC LIMIT ${MAX_LIVE})`, ah, purpose, ah, purpose);
    return { ok: true, channel: 'email', expires_in: OTP_TTL, resend_in: OTP_RESEND, email_masked: L.maskEmail(e), ...(r.mock && devOtp() ? { dev_code: code } : {}) };
  }
  function otpVerify({ email, purpose, code } = {}) {
    const ah = addrHash(email), cd = String(code ?? '').trim(), pu = String(purpose);
    // đoán mã tích lũy: 15 lần sai / ngày và 40 lần sai / 7 ngày cho mỗi (địa chỉ, mục đích); đăng nhập bằng mật khẩu không bị bộ đếm này
    if (failCount(ah, pu, 864e5) >= FAIL_DAY || failCount(ah, pu, 7 * 864e5) >= FAIL_WEEK) fail(429, 'Nhập sai mã quá nhiều lần. Thử lại sau hoặc đăng nhập bằng mật khẩu.');
    const live = pdb.all('SELECT * FROM email_otp WHERE addr_hash = ? AND purpose = ? AND used_at IS NULL AND expires_at > ? ORDER BY id DESC', ah, pu, iso());
    if (!live.length) fail(400, 'Mã đã hết hạn hoặc chưa được gửi. Bấm "Gửi lại mã".', { field: 'code', expired: true });
    const cand = live.filter((o) => o.attempts < OTP_MAX_TRIES);
    if (!cand.length) { pdb.run("UPDATE email_otp SET used_at = 'locked' WHERE addr_hash = ? AND purpose = ? AND used_at IS NULL", ah, pu); fail(429, 'Nhập sai quá nhiều lần. Bấm "Gửi lại mã".'); }
    let hit = null;   // so với mọi mã còn lượt (không dừng sớm)
    for (const o of cand) {
      const want = Buffer.from(o.code_hash), got = Buffer.from(/^\d{6}$/.test(cd) ? otpHash(ah, pu, cd) : 'x'.repeat(want.length));
      if (got.length === want.length && crypto.timingSafeEqual(got, want) && !hit) hit = o;
    }
    if (!hit) {
      for (const o of cand) pdb.run(o.attempts + 1 >= OTP_MAX_TRIES ? "UPDATE email_otp SET attempts = attempts + 1, used_at = 'locked' WHERE id = ?" : 'UPDATE email_otp SET attempts = attempts + 1 WHERE id = ?', o.id);
      pdb.run('DELETE FROM email_otp_fails WHERE at < ?', ago(7 * 864e5));
      pdb.run('INSERT INTO email_otp_fails(addr_hash, purpose, at) VALUES (?,?,?)', ah, pu, iso());
      const left = Math.max(...cand.map((o) => OTP_MAX_TRIES - o.attempts - 1));
      fail(400, left > 0 ? `Mã không đúng (còn ${left} lần thử)` : 'Nhập sai quá nhiều lần. Bấm "Gửi lại mã".', { field: 'code', tries_left: Math.max(0, left) });
    }
    pdb.run("UPDATE email_otp SET used_at = 'superseded' WHERE addr_hash = ? AND purpose = ? AND used_at IS NULL", ah, pu);
    pdb.run('UPDATE email_otp SET used_at = ? WHERE id = ?', iso(), hit.id);
    return true;
  }
  function status() {
    const cfg = getCfg();
    return {
      provider: cfg.provider, label: L.PROVIDERS[cfg.provider].label, live: cfg.live, missing: cfg.missing, unknown_provider: cfg.unknown,
      from: cfg.from || null, from_name: cfg.from_name, clinic_from: cfg.clinic_from, prod: PROD, mock_ok: cfg.mock_ok, blocked: !cfg.live && PROD && !cfg.mock_ok,
      smtp: cfg.provider === 'smtp' ? { host: cfg.smtp.host, port: cfg.smtp.port, secure: cfg.smtp.secure, auth: !!cfg.smtp.user } : null,
      limits: { daily_max: cfg.daily_max, otp_daily_max: cfg.otp_daily_max, tenant_daily_max: cfg.tenant_daily_max, addr_10min_max: cfg.addr_10min_max, addr_day_max: cfg.addr_day_max },
      otp_today: count("kind = 'otp' AND created_at >= ?", ago(864e5)), otp_daily_max: cfg.otp_daily_max, near_limit: nearLimit(cfg),
      last_24h: { otp: count("kind = 'otp' AND created_at >= ?", ago(864e5)), other: count("kind <> 'otp' AND created_at >= ?", ago(864e5)) },
      providers: Object.entries(L.PROVIDERS).map(([k, p]) => ({ key: k, label: p.label, env: p.env })),
      templates: Object.entries(L.TEMPLATES).map(([key, t]) => ({ key, kind: t.kind, label: t.label, subject: t.subject, text: t.text })),
    };
  }
  if (getCfg().live && !PROD) log('[email] CẢNH BÁO: đang gửi email thật nhưng máy chủ chưa chạy chế độ thật (đặt NODE_ENV=production và chạy sau HTTPS).');

  // AU14: hai cấu hình dễ nhầm khi triển khai thật (chỉ cảnh báo, không đổi hành vi)
  if (process.env.DEV_OTP === '1' && getCfg().live) log('[email] CẢNH BÁO: DEV_OTP=1 đang bật cùng cổng email thật. Mã thử chỉ trả khi gửi mô phỏng, nhưng hãy bỏ DEV_OTP khi chạy thật.');
  if (PROD && getCfg().mock_ok && !getCfg().live) log('[email] CẢNH BÁO: EMAIL_MOCK_OK=1 trong khi chạy thật: thư KHÔNG được gửi (mô phỏng), người dùng sẽ không nhận được mã. Chỉ dùng khi thử.');
  pctx.services.email = { status, live: () => getCfg().live, send, drain, otp: { send: otpSend, verify: otpVerify }, mockOutbox: () => (PROD ? [] : outbox.slice()), templates: L.TEMPLATES,
    sender: senderView, setSender };   // tên người gửi / Reply-To theo phòng khám (phòng khám gọi qua ctx.platform.services.email)

  // ---------- Admin hệ thống ----------
  const outRow = (r) => ({ id: r.id, created_at: r.created_at, tenant_code: r.tenant_code, kind: r.kind, template: r.template, ref: r.ref, email: r.addr_mask,
    provider: r.provider, provider_id: r.provider_id, status: r.status, error: r.error, attempts: r.attempts, sent_at: r.sent_at });
  pr.get('/api/platform/email/status', 'sysadmin', () => status());
  G.mountConfig(pr, pctx, { channel: 'email', fields: FIELDS, S, status, rateLimiter });
  pr.get('/api/platform/email/log', 'sysadmin', (q) => {
    const w = [], a = [];
    if (q.query.status) { w.push('status = ?'); a.push(String(q.query.status)); }
    if (q.query.kind) { w.push('kind = ?'); a.push(String(q.query.kind)); }
    const lim = Math.min(Math.max(Math.floor(Number(q.query.limit)) || 200, 1), 500);
    return { items: pdb.all(`SELECT * FROM email_log ${w.length ? 'WHERE ' + w.join(' AND ') : ''} ORDER BY id DESC LIMIT ${lim}`, ...a).map(outRow) };
  });
  // Tên người gửi / Reply-To của một phòng khám (admin hệ thống sửa giúp; phòng khám tự sửa ở Cấu hình > Email gửi khách).
  pr.get('/api/platform/tenants/:code/email-sender', 'sysadmin', (q) => senderView(q.params.code));
  pr.put('/api/platform/tenants/:code/email-sender', 'sysadmin', (q) => {
    const r = setSender(q.params.code, { from_name: q.body.from_name, reply_to: q.body.reply_to });
    if (Object.keys(r.changed).length) audit(q.admin, q.ip, 'email_sender', r.view.code, maskSender(r.changed));
    return r.view;
  });
  pr.post('/api/platform/email/test', 'sysadmin', (q) => {
    const t = new Intl.DateTimeFormat('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', dateStyle: 'short', timeStyle: 'short' }).format(new Date());
    const r = send({ to: q.body.email, template: 'test', vars: { time: t } }, { ref: 'test' });
    audit(q.admin, q.ip, 'email_test', null, { id: r.id, mock: r.mock });
    return r;
  });

  // ---------- Khởi động và dọn ----------
  const resume = () => {
    try {
      pdb.run("UPDATE email_log SET status = 'expired', error = 'Máy chủ khởi động lại, quá hạn chờ', payload_enc = NULL WHERE status = 'queued' AND created_at < ?", ago(QUEUE_MAX_AGE));
      for (const r of pdb.all("SELECT id FROM email_log WHERE status = 'queued' ORDER BY id")) schedule(r.id);
    } catch { /* CSDL đã đóng */ }
  };
  const t0 = setTimeout(runtime.leaderOnly(resume), 2000); t0.unref?.();   // gửi tiếp tin còn xếp hàng: chỉ tiến trình chủ
  const tidy = () => {
    try {
      pdb.run('DELETE FROM email_log WHERE created_at < ?', ago(LOG_KEEP_DAYS * 864e5));
      pdb.run('DELETE FROM email_otp WHERE created_at < ?', ago(864e5));
      pdb.run('DELETE FROM email_otp_fails WHERE at < ?', ago(7 * 864e5));
      pdb.run("UPDATE email_log SET status = 'expired', error = 'Quá hạn chờ gửi', payload_enc = NULL WHERE status = 'queued' AND created_at < ?", ago(QUEUE_MAX_AGE));
    } catch { /* CSDL đã đóng */ }
  };
  const t1 = setInterval(runtime.leaderOnly(tidy), 3600e3); t1.unref?.();
}

module.exports = { name: 'email', migrate, routes };
