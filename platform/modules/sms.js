// Mô-đun nền tảng "sms": MỘT cổng gửi SMS cho cả hệ thống (mã OTP, tin chăm sóc khách hàng, tin quảng cáo có kiểm luật).
// Xem docs/modules/sms.md. Phần thuần (số điện thoại, mẫu tin, nhà cung cấp): ./sms/lib.js.
//
// pctx.services.sms (phòng khám dùng qua ctx.platform.services.sms, luôn gọi bằng ?. vì có thể chạy không có nền tảng):
//   status()                         -> nhà cung cấp, đã cấu hình chưa, giới hạn, danh sách mẫu tin
//   live()                           -> true khi có nhà cung cấp thật (không phải mô phỏng)
//   send({ to, template, vars } | { to, text, kind: 'ads', consent }, { tenant, ref }) -> { ok, id, mock, segments }
//       Tin OTP / chăm sóc khách hàng: CHỈ theo mẫu (template). Tự soạn chỉ cho quảng cáo (kiểm đồng ý, QC, giờ, 3 tin/ngày, cách từ chối).
//       Ghi nhật ký rồi gửi ngầm (không chờ nhà cung cấp). Lỗi kiểm tra ném HttpError 400 / 409 / 429 / 503.
//   otp.send({ phone, purpose, ip, tenant, template }) / otp.verify({ phone, purpose, code })   mã 6 số dùng chung (vd. đăng ký dùng thử)
//   mockOutbox()                     -> tin mô phỏng gần nhất (chỉ khi không chạy thật; để thử và kiểm thử)
//   drain()                          -> Promise chờ mọi tin đang gửi xong (kiểm thử)
// Cấu hình: trang /platform > Gửi SMS (lưu mã hóa trong platform.db, gateway_settings) đè biến môi trường cùng tên: SMS_PROVIDER = mock | esms | speedsms | http, xem lib.config().
// Chạy thật mà chưa cấu hình nhà cung cấp: send() trả 503 (trừ SMS_MOCK_OK=1 chỉ để thử).
// Nhật ký sms_log không lưu số điện thoại rõ và nội dung tin: chỉ mã băm, số che, số đoạn, trạng thái. Nội dung mã hóa (payload_enc)
// chỉ giữ trong lúc chờ gửi, gửi xong / lỗi / quá hạn thì xóa.
const runtime = require('../../core/runtime');
const crypto = require('node:crypto');
const L = require('./sms/lib');
const Z = require('./sms/zalo');
const { rateLimiter, PROD } = require('../../core/app');
const { ipBucket } = require('../../core/ipbucket');
const C = require('../../core/crypto');
const G = require('./gateway/store');

// Ô cấu hình trên trang /platform > Gửi Zalo / SMS (đè biến môi trường cùng tên). show: chỉ hiện với nhà cung cấp đó (một hoặc danh sách).
const SMS_ONLY = Object.keys(L.PROVIDERS).filter((k) => k !== 'zalo');   // brandname, dòng từ chối quảng cáo: Zalo không dùng
const FIELDS = [
  G.field('SMS_PROVIDER', 'Nhà cung cấp', G.pick(Object.keys(L.PROVIDERS)), { kind: 'select', options: Object.entries(L.PROVIDERS).map(([k, p]) => ({ value: k, label: p.label })) }),
  G.field('ZALO_APP_ID', 'Zalo: App ID', G.text(40), { show: 'zalo', hint: 'Ứng dụng trên developers.zalo.me, đã liên kết với Zalo OA của bạn' }),
  G.field('ZALO_APP_SECRET', 'Zalo: khóa bí mật của ứng dụng', G.text(200), { secret: true, show: 'zalo' }),
  G.field('ZALO_REFRESH_TOKEN', 'Zalo: refresh token của OA', G.text(1000), { secret: true, show: 'zalo', max: 1000, hint: 'Lấy một lần ở Zalo API Explorer. Hệ thống tự làm mới và tự lưu token mới.' }),
  G.field('ZALO_ZNS_TEMPLATES', 'Zalo: mã mẫu ZNS', G.text(1000), { show: 'zalo', max: 1000, hint: 'Dạng khóa=mã, cách nhau dấu phẩy. Vd. otp_login=231234, appt_remind=231235' }),
  G.field('ZALO_ZNS_DEV', 'Zalo: chế độ thử (chỉ gửi tới số quản trị app Zalo)', G.pick(['0', '1']), { kind: 'bool', show: 'zalo' }),
  G.field('SMS_BRANDNAME', 'Tên thương hiệu (brandname)', G.text(20), { hint: 'Tên đã đăng ký với nhà mạng, vd. BONEDOC', show: SMS_ONLY }),
  G.field('SMS_ESMS_API_KEY', 'eSMS: ApiKey', G.text(200), { secret: true, show: 'esms' }),
  G.field('SMS_ESMS_SECRET_KEY', 'eSMS: SecretKey', G.text(200), { secret: true, show: 'esms' }),
  G.field('SMS_ESMS_SANDBOX', 'eSMS: chế độ thử', G.pick(['0', '1']), { kind: 'bool', show: 'esms' }),
  G.field('SMS_SPEEDSMS_TOKEN', 'SpeedSMS: access token', G.text(200), { secret: true, show: 'speedsms' }),
  G.field('SMS_HTTP_URL', 'Cổng riêng: địa chỉ https', G.https, { show: 'http' }),
  G.field('SMS_HTTP_SECRET', 'Cổng riêng: khóa ký', G.text(200), { secret: true, show: 'http' }),
  G.field('SMS_ADS_OPTOUT', 'Dòng từ chối quảng cáo', G.text(80), { hint: 'Do nhà cung cấp cấp, vd. Tu choi QC: soan TC gui 8079', show: SMS_ONLY }),
  G.field('SMS_DAILY_MAX', 'Tối đa tin thường mỗi ngày (cả hệ thống)', G.int(1, 1000000), { group: 'limits', kind: 'number' }),
  G.field('SMS_OTP_DAILY_MAX', 'Tối đa mã OTP mỗi ngày', G.int(1, 1000000), { group: 'limits', kind: 'number' }),
  G.field('SMS_TENANT_DAILY_MAX', 'Tối đa mỗi phòng khám mỗi ngày', G.int(1, 1000000), { group: 'limits', kind: 'number' }),
  G.field('SMS_PHONE_10MIN_MAX', 'Tối đa tới một số trong 10 phút', G.int(1, 100), { group: 'limits', kind: 'number' }),
  G.field('SMS_PHONE_DAY_MAX', 'Tối đa tới một số mỗi ngày', G.int(1, 500), { group: 'limits', kind: 'number' }),
  G.field('SMS_ADS_PHONE_DAY_MAX', 'Quảng cáo tối đa mỗi người mỗi ngày', G.int(1, 3), { group: 'limits', kind: 'number', hint: 'Luật cho tối đa 3' }),
];

const OTP_TTL = 300, OTP_RESEND = 60, OTP_MAX_TRIES = 5;
const QUEUE_MAX_AGE = 10 * 60e3;          // tin chờ gửi quá 10 phút (máy khởi động lại...) thì bỏ: mã OTP đã hết hạn
const LOG_KEEP_DAYS = 400;                // nhật ký giữ ~13 tháng để đối soát cước

function migrate(pdb) {
  G.migrate(pdb);
  pdb.exec(`
  CREATE TABLE IF NOT EXISTS sms_log(
    id INTEGER PRIMARY KEY, created_at TEXT NOT NULL, tenant_code TEXT, kind TEXT NOT NULL, template TEXT, ref TEXT,
    phone_hash TEXT NOT NULL, phone_mask TEXT NOT NULL, segments INTEGER NOT NULL, unicode INTEGER NOT NULL DEFAULT 0,
    provider TEXT NOT NULL, provider_id TEXT, status TEXT NOT NULL, error TEXT, attempts INTEGER NOT NULL DEFAULT 0,
    payload_enc TEXT, sent_at TEXT, dlr_at TEXT, cost REAL);
  CREATE INDEX IF NOT EXISTS sms_log_phone ON sms_log(phone_hash, created_at);
  CREATE INDEX IF NOT EXISTS sms_log_tenant ON sms_log(tenant_code, created_at);
  CREATE INDEX IF NOT EXISTS sms_log_pid ON sms_log(provider, provider_id);
  CREATE INDEX IF NOT EXISTS sms_log_status ON sms_log(status, created_at);
  CREATE TABLE IF NOT EXISTS sms_otp(
    id INTEGER PRIMARY KEY, phone_hash TEXT NOT NULL, purpose TEXT NOT NULL, code_hash TEXT NOT NULL, expires_at TEXT NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0, used_at TEXT, ip_hash TEXT, created_at TEXT NOT NULL);
  CREATE INDEX IF NOT EXISTS sms_otp_phone ON sms_otp(phone_hash, purpose, created_at);
  CREATE TABLE IF NOT EXISTS zalo_token(
    id INTEGER PRIMARY KEY CHECK (id = 1), seed_hash TEXT NOT NULL, refresh_enc TEXT NOT NULL, access_enc TEXT, access_exp TEXT,
    updated_at TEXT NOT NULL, error TEXT);
  `);
}

function routes(pr, pctx) {
  const { pdb, fail, audit, PC, log } = pctx;
  const S = G.store(pdb, PC);
  const getCfg = () => L.config(S.env('sms'));
  const iso = (ms = Date.now()) => new Date(ms).toISOString();
  const ago = (ms) => iso(Date.now() - ms);
  const count = (where, ...args) => pdb.get(`SELECT COUNT(*) n FROM sms_log WHERE ${where}`, ...args).n;
  // 0:00 hôm nay giờ Việt Nam (UTC+7, không đổi giờ) theo ISO UTC
  const vnDayStart = () => { const [y, m, d] = L.vnParts().day.split('-').map(Number); return iso(Date.UTC(y, m - 1, d) - 7 * 3600e3); };
  const retryDelays = () => { const v = String(process.env.SMS_RETRY_MS || '5000,30000').split(',').map(Number).filter((n) => Number.isFinite(n) && n >= 0); return v.length ? v : [5000, 30000]; };

  // Khóa đường dẫn nhận trạng thái tin (DLR): suy ra từ khóa chủ, không đoán được, cố định theo nhà cung cấp.
  // SMS_DLR_VER (mặc định v1): đổi để xoay khóa khi địa chỉ nhận trạng thái bị lộ (rồi cập nhật lại địa chỉ ở nhà cung cấp)
  const dlrVer = () => (/^[a-z0-9]{1,8}$/.test(String(process.env.SMS_DLR_VER || '')) ? process.env.SMS_DLR_VER : 'v1');
  const dlrKey = () => Buffer.from(crypto.hkdfSync('sha256', C.defaultKey(), Buffer.alloc(0), `bonedoc/sms/dlr/${dlrVer()}`, 32));
  const dlrToken = (provider) => crypto.createHmac('sha256', dlrKey()).update('dlr:' + provider).digest('hex').slice(0, 40);
  const publicOrigin = () => { const u = String(process.env.PUBLIC_URL || '').replace(/\/+$/, ''); return /^https?:\/\/[A-Za-z0-9.-]+(:\d{1,5})?$/.test(u) ? u : null; };
  const callbackUrl = (provider) => { const o = publicOrigin(); return o && provider !== 'mock' ? `${o}/api/platform/public/sms/dlr/${provider}/${dlrToken(provider)}` : null; };

  function limits(cfg, { ph, tenant, kind, ref = '' }) {
    if (count('phone_hash = ? AND created_at >= ?', ph, ago(600e3)) >= cfg.phone_10min_max) fail(429, 'Đã gửi quá nhiều tin tới số này. Thử lại sau 10 phút.');
    if (count('phone_hash = ? AND created_at >= ?', ph, ago(864e5)) >= cfg.phone_day_max) fail(429, 'Số này đã nhận quá nhiều tin trong ngày. Thử lại vào ngày mai.');
    if (kind === 'ads' && count("phone_hash = ? AND kind = 'ads' AND created_at >= ?", ph, vnDayStart()) >= cfg.ads_phone_day_max)
      fail(429, `Mỗi người chỉ nhận tối đa ${cfg.ads_phone_day_max} tin quảng cáo mỗi ngày`);
    if (tenant && count('tenant_code = ? AND created_at >= ?', tenant, ago(864e5)) >= cfg.tenant_daily_max) fail(429, 'Phòng khám đã gửi hết số tin cho phép trong ngày. Liên hệ quản trị hệ thống.');
    // Trần riêng cho mã OTP (API công khai dễ bị bơm tin): hết trần OTP thì tin nhắc lịch / giao hàng vẫn gửi được, và ngược lại.
    if (kind === 'otp') {
      const n = count("kind = 'otp' AND created_at >= ?", ago(864e5));
      if (n >= cfg.otp_daily_max) fail(429, 'Hệ thống đã gửi hết số mã xác thực cho phép trong ngày. Thử lại sau.');
      // Mã đăng ký dùng thử (form công khai, dễ bị bơm) có trần riêng nhỏ hơn: bơm mã dùng thử không làm hết mã đăng nhập của người bệnh (rà soát Đợt 9, A-3).
      if (ref === 'otp:trial' && count("kind = 'otp' AND ref = 'otp:trial' AND created_at >= ?", ago(864e5)) >= trialOtpMax(cfg))
        fail(429, 'Hôm nay đã gửi quá nhiều mã đăng ký dùng thử. Vui lòng thử lại vào ngày mai hoặc liên hệ trực tiếp với chúng tôi.');
      if (n + 1 >= Math.ceil(cfg.otp_daily_max * 0.8) && Date.now() - warnedAt > 3600e3) { warnedAt = Date.now(); log(`[sms] CẢNH BÁO: đã dùng ${n + 1}/${cfg.otp_daily_max} mã OTP trong 24 giờ (có thể đang bị bơm tin)`); }
    } else if (count("kind <> 'otp' AND created_at >= ?", ago(864e5)) >= cfg.daily_max) fail(429, 'Hệ thống đã gửi hết số tin cho phép trong ngày. Liên hệ quản trị hệ thống.');
  }
  let warnedAt = 0;
  // Trần mã dùng thử mỗi 24 giờ: SMS_TRIAL_OTP_DAILY_MAX, mặc định 1/5 trần mã chung (tối thiểu 20).
  const trialOtpMax = (cfg) => { const v = Number(process.env.SMS_TRIAL_OTP_DAILY_MAX); return Number.isInteger(v) && v > 0 ? v : Math.max(20, Math.floor(cfg.otp_daily_max / 5)); };

  const outbox = [];   // tin mô phỏng gần nhất (bộ nhớ, chỉ khi không chạy thật)
  let chain = Promise.resolve(), inflight = 0;
  function schedule(id, delay = 0) {
    inflight++;
    const run = () => { chain = chain.then(() => deliver(id)).catch((e) => log('[sms] gửi lỗi', id, e.message)).finally(() => { inflight--; }); };
    if (delay > 0) { const t = setTimeout(run, delay); t.unref?.(); } else run();
  }
  async function drain() { for (let i = 0; i < 1000 && inflight > 0; i++) { await chain; await new Promise((r) => setTimeout(r, 5)); } }
  // Lỗi từ nhà cung cấp có thể lặp lại số điện thoại / nội dung: che dãy số dài trước khi lưu vào nhật ký
  const scrub = (e) => (e ? String(e).replace(/\d{7,}/g, '***').slice(0, 300) : null);
  const finish = (id, status, error, attempts) => pdb.run('UPDATE sms_log SET status = ?, error = ?, attempts = COALESCE(?, attempts), payload_enc = NULL WHERE id = ?', status, scrub(error), attempts ?? null, id);
  // Đọc tối đa 4 KB phản hồi (cổng lạ trả thân rất lớn không làm đầy bộ nhớ)
  async function readLimited(res, max = 4096) {
    if (!res.body?.getReader) return (await res.text()).slice(0, max);
    const rd = res.body.getReader(), parts = []; let n = 0;
    try {
      while (n < max) { const { done, value } = await rd.read(); if (done) break; parts.push(Buffer.from(value)); n += value.length; }
    } finally { try { await rd.cancel(); } catch { /* đã đóng */ } }
    return Buffer.concat(parts).toString('utf8').slice(0, max);
  }

  // Gọi nhà cung cấp một lần rồi đọc kết quả.
  async function call(row, prov, cfg, req) {
    let status = 0, raw = '', timedOut = false;
    try {
      const res = await fetch(req.url, { ...req.init, redirect: 'error', signal: AbortSignal.timeout(cfg.timeout_ms) });
      status = res.status; raw = await readLimited(res);
    } catch (e) { status = 0; timedOut = e?.name === 'TimeoutError' || e?.name === 'AbortError'; }
    const who = row.provider === 'zalo' ? 'Zalo' : 'nhà cung cấp SMS';
    // Hết thời gian chờ: nhà cung cấp có thể đã nhận tin. Chỉ gửi lại khi nhà cung cấp chống trùng theo mã của mình.
    return status !== 0 ? prov.parse(status, raw)
      : timedOut && !L.IDEMPOTENT.has(row.provider) ? { ok: false, retry: false, error: 'Không rõ kết quả (hết thời gian chờ); không gửi lại để tránh trùng tin' }
        : { ok: false, retry: true, error: timedOut ? `Hết thời gian chờ ${who}` : `Không kết nối được ${who}` };
  }

  async function deliver(id) {
    const row = pdb.get('SELECT * FROM sms_log WHERE id = ?', id);
    if (!row || row.status !== 'queued' || !row.payload_enc) return;
    if (Date.now() - Date.parse(row.created_at) > QUEUE_MAX_AGE) { finish(id, 'expired', 'Quá 10 phút chưa gửi được'); return; }
    const cfg = getCfg(), prov = L.PROVIDERS[row.provider];
    if (!cfg.live || cfg.provider !== row.provider || !prov?.request) { finish(id, 'failed', 'Nhà cung cấp SMS đã đổi hoặc chưa cấu hình'); return; }
    if (row.provider === 'http' && !L.httpUrlOk(cfg.http_url, { allowLocal: cfg.allow_local, prod: PROD })) { finish(id, 'failed', 'SMS_HTTP_URL không hợp lệ (cần https)'); return; }
    let msg;
    try { msg = JSON.parse(PC.decrypt(row.payload_enc)); } catch { finish(id, 'failed', 'Không đọc được tin chờ gửi'); return; }
    let r;
    if (row.provider === 'zalo') {
      const tplId = cfg.zalo_templates[msg.template];
      if (!tplId || !msg.data) { finish(id, 'failed', `Chưa khai báo mã mẫu Zalo cho mẫu ${msg.template || '?'}`); return; }
      const zc = { ...cfg, ...zaloUrls(cfg) };
      // Access token hết hạn giữa chừng: làm mới một lần rồi gửi lại.
      for (let pass = 0; pass < 2; pass++) {
        let token;
        try { token = await zaloToken(cfg, { force: pass > 0 }); } catch (e) { r = { ok: false, retry: !!e.retry, error: e.message }; break; }
        r = await call(row, prov, cfg, prov.request(zc, { to: msg.to, template_id: tplId, data: msg.data, ref: 'bd' + id }, token));
        if (!r.token) break;
      }
      if (r.token) r = { ok: false, retry: false, error: r.error + ' (đã làm mới token mà vẫn lỗi)' };
    } else {
      r = await call(row, prov, cfg, prov.request(cfg, { to: msg.to, text: msg.text, unicode: !!row.unicode, ref: 'bd' + id, callback: callbackUrl(row.provider) }));
    }
    const attempts = row.attempts + 1, delays = retryDelays();
    if (r.ok) {
      pdb.run("UPDATE sms_log SET status = 'sent', provider_id = ?, cost = COALESCE(?, cost), attempts = ?, sent_at = ?, error = NULL, payload_enc = NULL WHERE id = ?",
        r.id ?? null, r.cost ?? null, attempts, iso(), id);
      return;
    }
    if (r.retry && attempts <= delays.length) { pdb.run('UPDATE sms_log SET attempts = ?, error = ? WHERE id = ?', attempts, scrub(r.error), id); schedule(id, delays[attempts - 1]); return; }
    finish(id, 'failed', r.error, attempts);
  }

  // ---------- Token Zalo OA (nhà cung cấp zalo) ----------
  // Refresh token chỉ dùng được MỘT lần: làm mới tuần tự (một lời gọi một lúc), lưu ngay token mới (mã hóa) rồi mới dùng access token.
  // Admin nhập refresh token khác (hoặc đổi App ID) thì bắt đầu lại từ giá trị mới; nhập lại đúng giá trị cũ thì giữ token đang dùng.
  const zaloUrls = (cfg) => (!PROD && cfg.allow_local ? { zalo_api_url: cfg.zalo_api_url_test || null, zalo_oauth_url: cfg.zalo_oauth_url_test || null } : {});
  const zaloSeed = (cfg) => PC.blindHash(`zalo-seed:${cfg.zalo_app_id}:${cfg.zalo_refresh_token}`);
  const zaloRow = (cfg) => { const r = pdb.get('SELECT * FROM zalo_token WHERE id = 1'); return r && r.seed_hash === zaloSeed(cfg) ? r : null; };
  let zaloBusy = null;
  function zaloToken(cfg, { force = false } = {}) {
    const r = zaloRow(cfg);
    if (!force && r?.access_enc && !r.error && Date.parse(r.access_exp) - Date.now() > 5 * 60e3) { try { return Promise.resolve(PC.decrypt(r.access_enc)); } catch { /* khóa khác: làm mới */ } }
    if (zaloBusy) return zaloBusy;
    zaloBusy = (async () => {
      const cur = zaloRow(cfg);
      let refresh = cfg.zalo_refresh_token;
      try { if (cur) refresh = PC.decrypt(cur.refresh_enc); } catch { /* khóa khác: dùng giá trị admin nhập */ }
      const req = Z.tokenRequest({ ...cfg, ...zaloUrls(cfg) }, refresh);
      let status = 0, raw = '';
      try { const res = await fetch(req.url, { ...req.init, redirect: 'error', signal: AbortSignal.timeout(cfg.timeout_ms) }); status = res.status; raw = await readLimited(res); }
      catch { status = 0; }
      const t = Z.tokenParse(status, raw), at = iso();
      if (!t.ok) {
        if (cur) pdb.run('UPDATE zalo_token SET error = ? WHERE id = 1', scrub(t.error));
        else pdb.run('INSERT OR REPLACE INTO zalo_token(id, seed_hash, refresh_enc, access_enc, access_exp, updated_at, error) VALUES (1,?,?,NULL,NULL,?,?)', zaloSeed(cfg), PC.encrypt(refresh), at, scrub(t.error));
        throw Object.assign(new Error(t.error), { retry: t.retry });
      }
      pdb.run('INSERT OR REPLACE INTO zalo_token(id, seed_hash, refresh_enc, access_enc, access_exp, updated_at, error) VALUES (1,?,?,?,?,?,NULL)',
        zaloSeed(cfg), PC.encrypt(t.refresh), PC.encrypt(t.access), iso(Date.now() + t.expiresIn * 1000), at);
      return t.access;
    })().finally(() => { zaloBusy = null; });
    return zaloBusy;
  }
  function zaloStatus(cfg) {
    const r = zaloRow(cfg);
    return { templates: cfg.zalo_templates, bad: cfg.zalo_templates_bad, dev: cfg.zalo_dev,
      unmapped: Object.keys(L.TEMPLATES).filter((k) => !cfg.zalo_templates[k]),
      token: r ? { ok: !!r.access_enc && !r.error, access_exp: r.access_exp, rotated_at: r.updated_at, error: r.error } : null };
  }

  // Gửi một tin. Mẫu (template + vars), hoặc quảng cáo tự soạn (text + kind 'ads' + consent). opts: { tenant, ref }
  // Nhà cung cấp zalo: chỉ tin theo mẫu đã khai báo mã mẫu ZNS; không gửi SMS.
  function send(m = {}, opts = {}) {
    const cfg = getCfg();
    if (!cfg.live && PROD && !cfg.mock_ok) fail(503, 'Chưa cấu hình nhà cung cấp gửi tin (Zalo hoặc SMS). Liên hệ quản trị hệ thống.');
    const phone = L.normPhone(m.to);
    if (!L.PHONE_RE.test(phone)) fail(400, 'Số điện thoại di động không hợp lệ (10 số, bắt đầu bằng 03, 05, 07, 08, 09)', { field: 'phone' });
    const zalo = cfg.live && cfg.provider === 'zalo';
    let kind, text, data = null;
    if (m.template) {
      try { ({ kind, text } = L.render(m.template, m.vars || {})); } catch (e) { fail(400, e.message); }
      if (zalo) {
        if (!cfg.zalo_templates[m.template]) fail(503, `Chưa khai báo mẫu Zalo cho "${L.TEMPLATES[m.template].label}" (${m.template}). Liên hệ quản trị hệ thống.`);
        try { data = L.zaloData(m.template, m.vars || {}); } catch (e) { fail(400, e.message); }
      }
    } else {
      if (zalo) fail(400, 'Kênh Zalo chỉ gửi tin theo mẫu đã được Zalo duyệt. Tin quảng cáo tự soạn không gửi được qua Zalo.');
      kind = m.kind;
      // Tin tự soạn chỉ cho quảng cáo (luôn kiểm đồng ý, chữ QC, giờ gửi, 3 tin/ngày). Tin chăm sóc khách hàng phải dùng mẫu đã đăng ký:
      // tránh quảng cáo trá hình qua loại notice, và brandname chăm sóc khách hàng chỉ gửi được đúng mẫu.
      if (kind === 'notice') fail(400, 'Tin chăm sóc khách hàng phải dùng mẫu tin đã đăng ký (template), không gửi nội dung tự soạn');
      if (kind !== 'ads') fail(400, 'Tin tự soạn chỉ dùng loại ads (quảng cáo); tin khác dùng mẫu tin');
      if (typeof m.text !== 'string') fail(400, 'Thiếu nội dung tin');
      text = L.clean(m.unicode ? m.text : L.noAccent(m.text));
      if (!text) fail(400, 'Thiếu nội dung tin');
    }
    if (kind === 'ads') {
      try { text = L.adsText(text, { consent: m.consent }); } catch (e) { fail(e.status || 400, e.message); }
      // Nghị định 91/2020: tin quảng cáo phải có cách từ chối nhận. Gửi thật mà chưa cấu hình thì không gửi.
      if (cfg.live && !cfg.ads_optout) fail(503, 'Chưa cấu hình cách từ chối nhận quảng cáo (SMS_ADS_OPTOUT). Liên hệ quản trị hệ thống.');
      if (cfg.ads_optout && !text.includes(cfg.ads_optout)) text = `${text} ${cfg.ads_optout}`;
    }
    const seg = L.segments(text);
    if (seg.length > L.MAX_CHARS) fail(400, `Tin quá dài (tối đa ${L.MAX_CHARS} ký tự không dấu)`);
    const tenant = opts.tenant ? String(opts.tenant).toUpperCase().slice(0, 12) : null;
    const ph = PC.phoneHash(phone);
    limits(cfg, { ph, tenant, kind, ref: opts.ref ? String(opts.ref) : '' });
    const provider = cfg.live ? cfg.provider : 'mock', t = iso();
    const segs = zalo ? 1 : seg.segments;   // Zalo: một tin một lượt tính phí, không chia đoạn
    const payload = zalo ? { to: phone, text, template: m.template, data } : { to: phone, text };
    const id = pdb.run(`INSERT INTO sms_log(created_at, tenant_code, kind, template, ref, phone_hash, phone_mask, segments, unicode, provider, status, payload_enc)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`, t, tenant, kind, m.template || null, opts.ref ? String(opts.ref).slice(0, 60) : null, ph, L.maskPhone(phone),
      segs, seg.unicode && !zalo ? 1 : 0, provider, provider === 'mock' ? 'mock' : 'queued', provider === 'mock' ? null : PC.encrypt(JSON.stringify(payload))).id;
    if (provider === 'mock') {
      if (!PROD) { outbox.push({ id, at: t, to: phone, text, kind, template: m.template || null, tenant }); if (outbox.length > 50) outbox.shift(); }
    } else schedule(id);
    return { ok: true, id, mock: provider === 'mock', segments: segs, channel: provider === 'mock' ? 'mock' : zalo ? 'zalo' : 'sms' };
  }

  // ---------- Mã OTP dùng chung ----------
  const ipRl = rateLimiter({ windowMs: 600e3 }), ipDayRl = rateLimiter({ windowMs: 864e5 });
  // Mã thử (dev_code) chỉ khi BẬT RÕ DEV_OTP=1 và không chạy thật: quên đặt NODE_ENV khi triển khai cũng không lộ mã.
  const devOtp = () => !PROD && process.env.DEV_OTP === '1';
  const otpHash = (ph, purpose, code) => PC.blindHash(`sms-otp:${ph}:${purpose}:${code}`);
  function otpSend({ phone, purpose, ip = null, tenant = null, template = 'otp_trial' } = {}) {
    const p = L.normPhone(phone);
    if (!L.PHONE_RE.test(p)) fail(400, 'Số điện thoại di động không hợp lệ (10 số, bắt đầu bằng 03, 05, 07, 08, 09)', { field: 'phone' });
    if (!/^[a-z_]{2,20}$/.test(String(purpose))) fail(400, 'Mục đích mã không hợp lệ');
    if (!Object.prototype.hasOwnProperty.call(L.TEMPLATES, template) || L.TEMPLATES[template].kind !== 'otp') fail(400, 'Mẫu tin mã không hợp lệ');
    const ph = PC.phoneHash(p), c = (where, ...a) => pdb.get(`SELECT COUNT(*) n FROM sms_otp WHERE ${where}`, ...a).n;
    if (c('phone_hash = ? AND created_at > ?', ph, ago(600e3)) >= 3) fail(429, 'Đã gửi quá nhiều mã. Thử lại sau 10 phút.');
    if (c('phone_hash = ? AND created_at > ?', ph, ago(864e5)) >= 10) fail(429, 'Đã gửi quá nhiều mã trong ngày. Thử lại vào ngày mai.');
    const last = pdb.get('SELECT created_at FROM sms_otp WHERE phone_hash = ? AND purpose = ? ORDER BY id DESC LIMIT 1', ph, purpose);
    const wait = last ? OTP_RESEND - Math.floor((Date.now() - Date.parse(last.created_at)) / 1000) : 0;
    if (wait > 0) fail(429, `Vui lòng chờ ${wait} giây rồi gửi lại mã`, { resend_in: wait });
    ip = ipBucket(ip) || (ip ? String(ip).slice(0, 64) : null);   // IPv6 gộp /64: đổi địa chỉ trong dải không vượt được giới hạn
    if (ip) {
      if (ipRl.count('otp:' + ip) >= 20 || ipDayRl.count('otp:' + ip) >= 50) fail(429, 'Thao tác quá nhiều lần. Thử lại sau.');
      ipRl.note('otp:' + ip); ipDayRl.note('otp:' + ip);
    }
    const code = String(crypto.randomInt(0, 1e6)).padStart(6, '0');
    const r = send({ to: p, template, vars: { code, minutes: OTP_TTL / 60 } }, { tenant, ref: 'otp:' + purpose });
    pdb.run('UPDATE sms_otp SET used_at = ? WHERE phone_hash = ? AND purpose = ? AND used_at IS NULL', 'superseded', ph, purpose);
    pdb.run('INSERT INTO sms_otp(phone_hash, purpose, code_hash, expires_at, ip_hash, created_at) VALUES (?,?,?,?,?,?)',
      ph, purpose, otpHash(ph, purpose, code), iso(Date.now() + OTP_TTL * 1000), ip ? PC.blindHash('ip:' + ip) : null, iso());
    return { ok: true, channel: r.channel, expires_in: OTP_TTL, resend_in: OTP_RESEND, phone_masked: L.maskPhone(p), ...(r.mock && devOtp() ? { dev_code: code } : {}) };
  }
  // Đúng: trả true và mã hết dùng được. Sai: 400 (còn lượt) hoặc 429 (hết lượt).
  function otpVerify({ phone, purpose, code } = {}) {
    const p = L.normPhone(phone), ph = PC.phoneHash(p), cd = String(code ?? '').trim();
    const o = pdb.get('SELECT * FROM sms_otp WHERE phone_hash = ? AND purpose = ? AND used_at IS NULL AND expires_at > ? ORDER BY id DESC LIMIT 1', ph, String(purpose), iso());
    if (!o) fail(400, 'Mã đã hết hạn hoặc chưa được gửi. Bấm "Gửi lại mã".', { field: 'otp', expired: true });
    if (o.attempts >= OTP_MAX_TRIES) { pdb.run("UPDATE sms_otp SET used_at = 'locked' WHERE id = ?", o.id); fail(429, 'Nhập sai quá nhiều lần. Bấm "Gửi lại mã".'); }
    pdb.run('UPDATE sms_otp SET attempts = attempts + 1 WHERE id = ?', o.id);
    const want = Buffer.from(o.code_hash), got = Buffer.from(/^\d{6}$/.test(cd) ? otpHash(ph, String(purpose), cd) : 'x'.repeat(want.length));
    if (got.length !== want.length || !crypto.timingSafeEqual(got, want)) {
      const left = OTP_MAX_TRIES - o.attempts - 1;
      if (left <= 0) pdb.run("UPDATE sms_otp SET used_at = 'locked' WHERE id = ?", o.id);
      fail(400, left > 0 ? `Mã không đúng (còn ${left} lần thử)` : 'Nhập sai quá nhiều lần. Bấm "Gửi lại mã".', { field: 'otp', tries_left: Math.max(0, left) });
    }
    pdb.run('UPDATE sms_otp SET used_at = ? WHERE id = ?', iso(), o.id);
    return true;
  }

  function status() {
    const cfg = getCfg();
    return {
      provider: cfg.provider, label: L.PROVIDERS[cfg.provider].label, live: cfg.live, missing: cfg.missing, unknown_provider: cfg.unknown,
      brandname: cfg.brandname, sandbox: cfg.sandbox, prod: PROD, blocked: !cfg.live && PROD && !cfg.mock_ok,
      callback_url: callbackUrl(cfg.provider), dlr_method: L.PROVIDERS[cfg.provider].dlrMethod || null,
      limits: { daily_max: cfg.daily_max, otp_daily_max: cfg.otp_daily_max, tenant_daily_max: cfg.tenant_daily_max, phone_10min_max: cfg.phone_10min_max, phone_day_max: cfg.phone_day_max, ads_phone_day_max: cfg.ads_phone_day_max },
      last_24h: { otp: count("kind = 'otp' AND created_at >= ?", ago(864e5)), other: count("kind <> 'otp' AND created_at >= ?", ago(864e5)) },
      // Zalo không gửi tin quảng cáo tự soạn nên không cần dòng từ chối quảng cáo
      ads_optout: cfg.ads_optout, ads_blocked: cfg.live && cfg.provider !== 'zalo' && !cfg.ads_optout,
      channel: cfg.provider === 'zalo' ? 'zalo' : 'sms', zalo: cfg.provider === 'zalo' ? zaloStatus(cfg) : null,
      providers: Object.entries(L.PROVIDERS).map(([k, p]) => ({ key: k, label: p.label, env: p.env })),
      templates: Object.entries(L.TEMPLATES).map(([key, t]) => ({ key, kind: t.kind, label: t.label, text: t.text, zalo_id: cfg.zalo_templates[key] || null })),
    };
  }

  // Số tin của một tháng (giờ VN), theo phòng khám hoặc tất cả. Tin mô phỏng / lỗi / quá hạn không tính vào "billable".
  const monthRange = (month) => {
    const mo = /^\d{4}-(0[1-9]|1[0-2])$/.test(String(month || '')) ? month : L.vnParts().day.slice(0, 7);
    const [y, m] = mo.split('-').map(Number);
    return { month: mo, from: iso(Date.UTC(y, m - 1, 1) - 7 * 3600e3), to: iso(Date.UTC(y, m, 1) - 7 * 3600e3) };
  };
  const SUMS = `COUNT(*) messages, COALESCE(SUM(segments), 0) segments, COALESCE(SUM(status = 'delivered'), 0) delivered,
    COALESCE(SUM(status = 'failed' OR status = 'expired'), 0) failed, COALESCE(SUM(status = 'mock'), 0) mock,
    COALESCE(SUM(CASE WHEN status IN ('sent', 'delivered') THEN segments ELSE 0 END), 0) billable_segments, COALESCE(SUM(COALESCE(cost, 0)), 0) cost`;
  function usage({ tenant = null, month } = {}) {
    const r = monthRange(month);
    if (tenant) return { month: r.month, tenant_code: String(tenant).toUpperCase(), ...pdb.get(`SELECT ${SUMS} FROM sms_log WHERE tenant_code = ? AND created_at >= ? AND created_at < ?`, String(tenant).toUpperCase(), r.from, r.to) };
    return { month: r.month, items: pdb.all(`SELECT COALESCE(tenant_code, '') tenant_code, ${SUMS} FROM sms_log WHERE created_at >= ? AND created_at < ? GROUP BY COALESCE(tenant_code, '') ORDER BY segments DESC`, r.from, r.to)
      .map((x) => ({ ...x, tenant_code: x.tenant_code || null })) };
  }

  // Có nhà cung cấp thật mà máy chủ không chạy chế độ thật (thiếu NODE_ENV=production / HTTPS): cookie không Secure, không bắt 2FA...
  if (getCfg().live && !PROD) log('[sms] CẢNH BÁO: đang gửi SMS thật nhưng máy chủ chưa chạy chế độ thật (đặt NODE_ENV=production và chạy sau HTTPS).');

  pctx.services.sms = {
    status, live: () => getCfg().live, send, drain, usage,
    // Kênh tin đang dùng: 'zalo' (Zalo ZNS, không gửi SMS), 'sms', hoặc 'mock' (chưa gửi thật)
    channel: () => { const c = getCfg(); return !c.live ? 'mock' : c.provider === 'zalo' ? 'zalo' : 'sms'; },
    otp: { send: otpSend, verify: otpVerify },
    mockOutbox: () => (PROD ? [] : outbox.slice()),
    templates: L.TEMPLATES,
  };

  // ---------- Trạng thái tin từ nhà cung cấp (DLR) ----------
  const dlrRl = rateLimiter({ windowMs: 60e3 });
  function onDlr(q, input) {
    const k = 'dlr:' + (ipBucket(q.ip) || '?');
    if (dlrRl.count(k) >= 600) fail(429, 'Quá nhiều yêu cầu');
    dlrRl.note(k);
    const provider = String(q.params.provider || '');
    const prov = Object.prototype.hasOwnProperty.call(L.PROVIDERS, provider) ? L.PROVIDERS[provider] : null;
    const want = Buffer.from(dlrToken(provider)), got = Buffer.from(String(q.params.token || ''));
    if (!prov?.dlr || got.length !== want.length || !crypto.timingSafeEqual(got, want)) fail(404, 'Không có API này');
    const d = prov.dlr(input);
    if (!d || !d.id) return { ok: true, ignored: true };
    const row = pdb.get('SELECT id, status FROM sms_log WHERE provider = ? AND provider_id = ?', provider, d.id);
    if (!row) return { ok: true, ignored: true };
    // Cước chỉ ghi một lần và trong khoảng hợp lý (0-100.000 đ/tin); trạng thái chỉ đi từ queued/sent sang delivered/failed.
    const cost = Number.isFinite(d.cost) && d.cost >= 0 && d.cost <= 100000 ? d.cost : null;
    if (d.status && ['sent', 'queued'].includes(row.status)) pdb.run('UPDATE sms_log SET status = ?, dlr_at = ?, cost = COALESCE(cost, ?) WHERE id = ?', d.status, iso(), cost, row.id);
    else if (cost != null) pdb.run('UPDATE sms_log SET cost = ? WHERE id = ? AND cost IS NULL', cost, row.id);
    return { ok: true };
  }
  pr.get('/api/platform/public/sms/dlr/:provider/:token', pr.PUBLIC, (q) => onDlr(q, q.query));
  pr.post('/api/platform/public/sms/dlr/:provider/:token', pr.PUBLIC, (q) => onDlr(q, q.body));

  // ---------- Admin hệ thống ----------
  const outRow = (r) => ({ id: r.id, created_at: r.created_at, tenant_code: r.tenant_code, kind: r.kind, template: r.template, ref: r.ref, phone: r.phone_mask,
    segments: r.segments, unicode: !!r.unicode, provider: r.provider, provider_id: r.provider_id, status: r.status, error: r.error, attempts: r.attempts,
    sent_at: r.sent_at, dlr_at: r.dlr_at, cost: r.cost });
  pr.get('/api/platform/sms/status', 'sysadmin', () => status());
  G.mountConfig(pr, pctx, { channel: 'sms', fields: FIELDS, S, status, rateLimiter });
  pr.get('/api/platform/sms/log', 'sysadmin', (q) => {
    const w = [], a = [];
    if (q.query.tenant) { w.push('tenant_code = ?'); a.push(String(q.query.tenant).toUpperCase()); }
    if (q.query.status) { w.push('status = ?'); a.push(String(q.query.status)); }
    if (q.query.kind) { w.push('kind = ?'); a.push(String(q.query.kind)); }
    const lim = Math.min(Math.max(Math.floor(Number(q.query.limit)) || 200, 1), 500);
    return { items: pdb.all(`SELECT * FROM sms_log ${w.length ? 'WHERE ' + w.join(' AND ') : ''} ORDER BY id DESC LIMIT ${lim}`, ...a).map(outRow) };
  });
  // Số tin theo phòng khám trong một tháng (giờ VN). Dùng để đối soát cước / lập hóa đơn dịch vụ SMS.
  pr.get('/api/platform/sms/usage', 'sysadmin', (q) => usage({ month: q.query.month }));
  // Kiểm tra kết nối Zalo OA: làm mới token ngay (token mới được lưu lại). Lỗi thì trả nguyên văn của Zalo.
  pr.post('/api/platform/sms/zalo/check', 'sysadmin', async (q) => {
    const cfg = getCfg();
    if (cfg.provider !== 'zalo') fail(400, 'Chưa chọn nhà cung cấp Zalo ZNS');
    if (!cfg.live) fail(400, 'Còn thiếu: ' + cfg.missing.join(', '));
    try { await zaloToken(cfg, { force: true }); } catch (e) { audit(q.admin, q.ip, 'zalo_token_check', null, { ok: false }); fail(502, e.message); }
    audit(q.admin, q.ip, 'zalo_token_check', null, { ok: true });
    return { ok: true, zalo: zaloStatus(cfg) };
  });
  pr.post('/api/platform/sms/test', 'sysadmin', (q) => {
    const hm = new Intl.DateTimeFormat('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date());
    const r = send({ to: q.body.phone, template: 'test', vars: { time: hm } }, { ref: 'test' });
    audit(q.admin, q.ip, 'sms_test', null, { id: r.id, mock: r.mock });
    return r;
  });

  // ---------- Khởi động và dọn ----------
  // Tin còn chờ gửi (máy vừa khởi động lại): mới thì gửi tiếp, quá 10 phút thì bỏ (xóa nội dung).
  const resume = () => {
    try {
      pdb.run("UPDATE sms_log SET status = 'expired', error = 'Máy chủ khởi động lại, quá hạn chờ', payload_enc = NULL WHERE status = 'queued' AND created_at < ?", ago(QUEUE_MAX_AGE));
      for (const r of pdb.all("SELECT id, provider, attempts FROM sms_log WHERE status = 'queued' ORDER BY id")) {
        // đã thử gửi trước khi khởi động lại mà nhà cung cấp không chống trùng: không gửi lại (có thể đã tới người nhận)
        if (r.attempts > 0 && !L.IDEMPOTENT.has(r.provider)) finish(r.id, 'failed', 'Không rõ kết quả lần gửi trước khi khởi động lại; không gửi lại để tránh trùng tin');
        else schedule(r.id);
      }
    } catch { /* CSDL đã đóng */ }
  };
  const t0 = setTimeout(runtime.leaderOnly(resume), 2000); t0.unref?.();   // gửi tiếp tin còn xếp hàng: chỉ tiến trình chủ
  const tidy = () => {
    try {
      pdb.run('DELETE FROM sms_log WHERE created_at < ?', ago(LOG_KEEP_DAYS * 864e5));
      pdb.run('DELETE FROM sms_otp WHERE created_at < ?', ago(864e5));
      pdb.run("UPDATE sms_log SET payload_enc = NULL WHERE payload_enc IS NOT NULL AND status <> 'queued'");
      // tin kẹt ở hàng chờ (lỗi bất ngờ khi gửi): quá hạn thì bỏ và xóa nội dung
      pdb.run("UPDATE sms_log SET status = 'expired', error = 'Quá hạn chờ gửi', payload_enc = NULL WHERE status = 'queued' AND created_at < ?", ago(QUEUE_MAX_AGE));
      // Zalo: refresh token sống 3 tháng. Quá 7 ngày chưa làm mới (ít tin) thì làm mới để token không hết hạn.
      const c = getCfg(), z = c.live && c.provider === 'zalo' ? zaloRow(c) : null;
      if (z && !z.error && Date.now() - Date.parse(z.updated_at) > 7 * 864e5) zaloToken(c, { force: true }).catch((e) => log('[sms] làm mới token Zalo lỗi:', e.message));
    } catch { /* CSDL đã đóng */ }
  };
  const t1 = setInterval(runtime.leaderOnly(tidy), 3600e3); t1.unref?.();
}

module.exports = { name: 'sms', migrate, routes };
