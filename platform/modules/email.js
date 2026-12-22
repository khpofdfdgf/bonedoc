// Mô-đun nền tảng "email": MỘT cổng gửi email cho cả hệ thống (mã đăng nhập / xác minh / đặt lại mật khẩu của app người bệnh...).
// Xem docs/modules/email.md. Phần thuần: ./email/lib.js; SMTP không thư viện: ./email/smtp.js. Cấu trúc giống cổng SMS (platform/modules/sms.js).
//
// pctx.services.email (phòng khám dùng qua ctx.platform?.services?.email):
//   status() / live()
//   send({ to, template, vars }, { tenant, ref }) -> { ok, id, mock }     CHỈ theo mẫu (email/lib.js TEMPLATES). Ghi nhật ký rồi gửi ngầm.
//   otp.send({ email, purpose, ip, template }) / otp.verify({ email, purpose, code })   mã 6 số, 5 phút, gửi lại sau 60 giây, 5 lần thử
//   mockOutbox() (chỉ khi không chạy thật), drain() (kiểm thử)
// Cấu hình bằng biến môi trường: EMAIL_PROVIDER = mock | smtp | http, EMAIL_FROM, SMTP_HOST / SMTP_PORT / SMTP_SECURE / SMTP_USER / SMTP_PASS,
// EMAIL_HTTP_URL / EMAIL_HTTP_SECRET. Chạy thật mà chưa cấu hình: send() trả 503 (trừ EMAIL_MOCK_OK=1).
// Nhật ký email_log không lưu địa chỉ rõ và nội dung: chỉ mã băm, địa chỉ che, trạng thái. Nội dung mã hóa chỉ giữ lúc chờ gửi.
const crypto = require('node:crypto');
const L = require('./email/lib');
const { smtpSend } = require('./email/smtp');
const { rateLimiter, PROD } = require('../../core/app');

const OTP_TTL = 300, OTP_RESEND = 60, OTP_MAX_TRIES = 5;
const QUEUE_MAX_AGE = 15 * 60e3, LOG_KEEP_DAYS = 400;

function migrate(pdb) {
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
  `);
}

function routes(pr, pctx) {
  const { pdb, fail, audit, PC, log } = pctx;
  const iso = (ms = Date.now()) => new Date(ms).toISOString();
  const ago = (ms) => iso(Date.now() - ms);
  const count = (where, ...a) => pdb.get(`SELECT COUNT(*) n FROM email_log WHERE ${where}`, ...a).n;
  const addrHash = (e) => PC.blindHash('email:' + L.normEmail(e));
  const retryDelays = () => { const v = String(process.env.EMAIL_RETRY_MS || '5000,30000').split(',').map(Number).filter((n) => Number.isFinite(n) && n >= 0); return v.length ? v : [5000, 30000]; };
  const scrub = (e) => (e ? String(e).replace(/[A-Za-z0-9._+-]+@[A-Za-z0-9.-]+/g, '***@***').replace(/\d{7,}/g, '***').slice(0, 300) : null);
  const devOtp = () => !PROD && process.env.DEV_OTP === '1';

  function limits(cfg, { ah, tenant, kind }) {
    if (count('addr_hash = ? AND created_at >= ?', ah, ago(600e3)) >= cfg.addr_10min_max) fail(429, 'Đã gửi quá nhiều thư tới địa chỉ này. Thử lại sau 10 phút.');
    if (count('addr_hash = ? AND created_at >= ?', ah, ago(864e5)) >= cfg.addr_day_max) fail(429, 'Địa chỉ này đã nhận quá nhiều thư trong ngày. Thử lại vào ngày mai.');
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
    const cfg = L.config();
    if (!cfg.live || cfg.provider !== row.provider) { finish(id, 'failed', 'Nhà cung cấp email đã đổi hoặc chưa cấu hình'); return; }
    let msg;
    try { msg = JSON.parse(PC.decrypt(row.payload_enc)); } catch { finish(id, 'failed', 'Không đọc được thư chờ gửi'); return; }
    const attempts = row.attempts + 1;
    pdb.run('UPDATE email_log SET attempts = ? WHERE id = ?', attempts, id);
    let r;
    try {
      if (row.provider === 'smtp') {
        if (!L.smtpOk(cfg.smtp, { allowLocal: cfg.allow_local, prod: PROD })) throw Object.assign(new Error('SMTP_HOST / SMTP_SECURE không hợp lệ (cần TLS)'), { retry: false });
        const m = L.buildMessage({ from: cfg.from, fromName: cfg.from_name, to: msg.to, subject: msg.subject, text: msg.text, messageId: `bd${id}.${crypto.randomBytes(6).toString('hex')}@${cfg.from.split('@')[1]}` });
        const res = await smtpSend({ ...cfg.smtp, from: cfg.from, to: msg.to, data: m.data, timeoutMs: cfg.timeout_ms });
        r = { ok: true, id: res.id || m.id };
      } else {
        if (!L.httpUrlOk(cfg.http_url, { allowLocal: cfg.allow_local, prod: PROD })) throw Object.assign(new Error('EMAIL_HTTP_URL không hợp lệ (cần https)'), { retry: false });
        const body = JSON.stringify({ id: 'bd' + id, from: cfg.from, from_name: cfg.from_name, to: msg.to, subject: msg.subject, text: msg.text });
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

  // Gửi một thư theo mẫu. opts: { tenant, ref }
  function send(m = {}, opts = {}) {
    const cfg = L.config();
    if (!cfg.live && PROD && !cfg.mock_ok) fail(503, 'Chưa cấu hình gửi email. Liên hệ quản trị hệ thống.');
    const to = L.normEmail(m.to);
    if (!L.isEmail(to)) fail(400, 'Địa chỉ email không hợp lệ', { field: 'email' });
    if (!m.template) fail(400, 'Thư chỉ gửi theo mẫu (template)');
    let r; try { r = L.render(m.template, m.vars || {}); } catch (e) { fail(400, e.message); }
    const tenant = opts.tenant ? String(opts.tenant).toUpperCase().slice(0, 12) : null, ah = addrHash(to);
    limits(cfg, { ah, tenant, kind: r.kind });
    const provider = cfg.live ? cfg.provider : 'mock', t = iso();
    const id = pdb.run(`INSERT INTO email_log(created_at, tenant_code, kind, template, ref, addr_hash, addr_mask, provider, status, payload_enc) VALUES (?,?,?,?,?,?,?,?,?,?)`,
      t, tenant, r.kind, m.template, opts.ref ? String(opts.ref).slice(0, 60) : null, ah, L.maskEmail(to), provider, provider === 'mock' ? 'mock' : 'queued',
      provider === 'mock' ? null : PC.encrypt(JSON.stringify({ to, subject: r.subject, text: r.text }))).id;
    if (provider === 'mock') { if (!PROD) { outbox.push({ id, at: t, to, subject: r.subject, text: r.text, template: m.template, tenant }); if (outbox.length > 50) outbox.shift(); } }
    else schedule(id);
    return { ok: true, id, mock: provider === 'mock' };
  }

  // ---------- Mã OTP qua email ----------
  const ipRl = rateLimiter({ windowMs: 600e3 }), ipDayRl = rateLimiter({ windowMs: 864e5 });
  const otpHash = (ah, purpose, code) => PC.blindHash(`email-otp:${ah}:${purpose}:${code}`);
  function otpSend({ email, purpose, ip = null, tenant = null, template = 'otp_login' } = {}) {
    const e = L.normEmail(email);
    if (!L.isEmail(e)) fail(400, 'Địa chỉ email không hợp lệ', { field: 'email' });
    if (!/^[a-z_]{2,20}$/.test(String(purpose))) fail(400, 'Mục đích mã không hợp lệ');
    if (!Object.prototype.hasOwnProperty.call(L.TEMPLATES, template) || L.TEMPLATES[template].kind !== 'otp') fail(400, 'Mẫu thư mã không hợp lệ');
    const ah = addrHash(e), c = (w, ...a) => pdb.get(`SELECT COUNT(*) n FROM email_otp WHERE ${w}`, ...a).n;
    if (c('addr_hash = ? AND created_at > ?', ah, ago(600e3)) >= 3) fail(429, 'Đã gửi quá nhiều mã. Thử lại sau 10 phút.');
    if (c('addr_hash = ? AND created_at > ?', ah, ago(864e5)) >= 10) fail(429, 'Đã gửi quá nhiều mã trong ngày. Thử lại vào ngày mai.');
    const last = pdb.get('SELECT created_at FROM email_otp WHERE addr_hash = ? AND purpose = ? ORDER BY id DESC LIMIT 1', ah, purpose);
    const wait = last ? OTP_RESEND - Math.floor((Date.now() - Date.parse(last.created_at)) / 1000) : 0;
    if (wait > 0) fail(429, `Vui lòng chờ ${wait} giây rồi gửi lại mã`, { resend_in: wait });
    if (ip) {
      if (ipRl.count('otp:' + ip) >= 20 || ipDayRl.count('otp:' + ip) >= 50) fail(429, 'Thao tác quá nhiều lần. Thử lại sau.');
      ipRl.note('otp:' + ip); ipDayRl.note('otp:' + ip);
    }
    const code = String(crypto.randomInt(0, 1e6)).padStart(6, '0');
    const r = send({ to: e, template, vars: { code, minutes: OTP_TTL / 60 } }, { tenant, ref: 'otp:' + purpose });
    pdb.run("UPDATE email_otp SET used_at = 'superseded' WHERE addr_hash = ? AND purpose = ? AND used_at IS NULL", ah, purpose);
    pdb.run('INSERT INTO email_otp(addr_hash, purpose, code_hash, expires_at, ip_hash, created_at) VALUES (?,?,?,?,?,?)',
      ah, purpose, otpHash(ah, purpose, code), iso(Date.now() + OTP_TTL * 1000), ip ? PC.blindHash('ip:' + ip) : null, iso());
    return { ok: true, channel: 'email', expires_in: OTP_TTL, resend_in: OTP_RESEND, email_masked: L.maskEmail(e), ...(r.mock && devOtp() ? { dev_code: code } : {}) };
  }
  function otpVerify({ email, purpose, code } = {}) {
    const ah = addrHash(email), cd = String(code ?? '').trim();
    const o = pdb.get('SELECT * FROM email_otp WHERE addr_hash = ? AND purpose = ? AND used_at IS NULL AND expires_at > ? ORDER BY id DESC LIMIT 1', ah, String(purpose), iso());
    if (!o) fail(400, 'Mã đã hết hạn hoặc chưa được gửi. Bấm "Gửi lại mã".', { field: 'code', expired: true });
    if (o.attempts >= OTP_MAX_TRIES) { pdb.run("UPDATE email_otp SET used_at = 'locked' WHERE id = ?", o.id); fail(429, 'Nhập sai quá nhiều lần. Bấm "Gửi lại mã".'); }
    pdb.run('UPDATE email_otp SET attempts = attempts + 1 WHERE id = ?', o.id);
    const want = Buffer.from(o.code_hash), got = Buffer.from(/^\d{6}$/.test(cd) ? otpHash(ah, String(purpose), cd) : 'x'.repeat(want.length));
    if (got.length !== want.length || !crypto.timingSafeEqual(got, want)) {
      const left = OTP_MAX_TRIES - o.attempts - 1;
      if (left <= 0) pdb.run("UPDATE email_otp SET used_at = 'locked' WHERE id = ?", o.id);
      fail(400, left > 0 ? `Mã không đúng (còn ${left} lần thử)` : 'Nhập sai quá nhiều lần. Bấm "Gửi lại mã".', { field: 'code', tries_left: Math.max(0, left) });
    }
    pdb.run('UPDATE email_otp SET used_at = ? WHERE id = ?', iso(), o.id);
    return true;
  }

  function status() {
    const cfg = L.config();
    return {
      provider: cfg.provider, label: L.PROVIDERS[cfg.provider].label, live: cfg.live, missing: cfg.missing, unknown_provider: cfg.unknown,
      from: cfg.from || null, from_name: cfg.from_name, prod: PROD, blocked: !cfg.live && PROD && !cfg.mock_ok,
      smtp: cfg.provider === 'smtp' ? { host: cfg.smtp.host, port: cfg.smtp.port, secure: cfg.smtp.secure, auth: !!cfg.smtp.user } : null,
      limits: { daily_max: cfg.daily_max, otp_daily_max: cfg.otp_daily_max, tenant_daily_max: cfg.tenant_daily_max, addr_10min_max: cfg.addr_10min_max, addr_day_max: cfg.addr_day_max },
      last_24h: { otp: count("kind = 'otp' AND created_at >= ?", ago(864e5)), other: count("kind <> 'otp' AND created_at >= ?", ago(864e5)) },
      providers: Object.entries(L.PROVIDERS).map(([k, p]) => ({ key: k, label: p.label, env: p.env })),
      templates: Object.entries(L.TEMPLATES).map(([key, t]) => ({ key, kind: t.kind, label: t.label, subject: t.subject, text: t.text })),
    };
  }
  if (L.config().live && !PROD) log('[email] CẢNH BÁO: đang gửi email thật nhưng máy chủ chưa chạy chế độ thật (đặt NODE_ENV=production và chạy sau HTTPS).');

  pctx.services.email = { status, live: () => L.config().live, send, drain, otp: { send: otpSend, verify: otpVerify }, mockOutbox: () => (PROD ? [] : outbox.slice()), templates: L.TEMPLATES };

  // ---------- Admin hệ thống ----------
  const outRow = (r) => ({ id: r.id, created_at: r.created_at, tenant_code: r.tenant_code, kind: r.kind, template: r.template, ref: r.ref, email: r.addr_mask,
    provider: r.provider, provider_id: r.provider_id, status: r.status, error: r.error, attempts: r.attempts, sent_at: r.sent_at });
  pr.get('/api/platform/email/status', 'sysadmin', () => status());
  pr.get('/api/platform/email/log', 'sysadmin', (q) => {
    const w = [], a = [];
    if (q.query.status) { w.push('status = ?'); a.push(String(q.query.status)); }
    if (q.query.kind) { w.push('kind = ?'); a.push(String(q.query.kind)); }
    const lim = Math.min(Math.max(Math.floor(Number(q.query.limit)) || 200, 1), 500);
    return { items: pdb.all(`SELECT * FROM email_log ${w.length ? 'WHERE ' + w.join(' AND ') : ''} ORDER BY id DESC LIMIT ${lim}`, ...a).map(outRow) };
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
  const t0 = setTimeout(resume, 2000); t0.unref?.();
  const tidy = () => {
    try {
      pdb.run('DELETE FROM email_log WHERE created_at < ?', ago(LOG_KEEP_DAYS * 864e5));
      pdb.run('DELETE FROM email_otp WHERE created_at < ?', ago(864e5));
      pdb.run("UPDATE email_log SET status = 'expired', error = 'Quá hạn chờ gửi', payload_enc = NULL WHERE status = 'queued' AND created_at < ?", ago(QUEUE_MAX_AGE));
    } catch { /* CSDL đã đóng */ }
  };
  const t1 = setInterval(tidy, 3600e3); t1.unref?.();
}

module.exports = { name: 'email', migrate, routes };
