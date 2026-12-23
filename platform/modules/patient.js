// Mô-đun nền tảng "patient": LÕI tài khoản bệnh nhân dùng chung cho mọi phòng khám (app bệnh nhân ở /app).
//
// - Đăng nhập bằng SĐT hoặc email: mã OTP (SMS / email) hoặc mật khẩu tùy chọn. Phiên riêng (cookie 'pt'), tách hẳn phiên nhân viên và admin hệ thống.
// - Hồ sơ người: bản thân (self) và người nhà (con, bố mẹ...). Liên kết với hồ sơ bệnh nhân ở từng phòng khám: bảng pa_links
//   (mô-đun patient_link tạo liên kết; các mô-đun khác chỉ đọc).
// - Bệnh án KHÔNG chép lên nền tảng: mô-đun patient_* gọi dịch vụ của phòng khám qua pctx.patient.callTenant().
// - Dữ liệu cá nhân ở đây mã hóa bằng KHÓA CHỦ (pctx.PC), kể cả khi hàm được gọi từ ngữ cảnh một phòng khám.
// Hợp đồng cho mô-đun khác (pctx.patient, pctx.services.patients): docs/WAVE3_BRIEF.md mục 4.
const crypto = require('node:crypto');
const C = require('../../core/crypto');
const legalFile = require('../../core/legal');
const EL = require('./email/lib');
const { rateLimiter } = require('../../core/app');
const { ipBucket } = require('../../core/ipbucket');

const PHONE_RE = /^0(3|5|7|8|9)\d{8}$/;                  // di động Việt Nam 10 số
const OTP_TTL = 300, OTP_RESEND = 60, OTP_MAX_TRIES = 5;   // giây, giây, lần
const SESSION_DAYS = Number(process.env.PATIENT_SESSION_DAYS || 30);
const IDLE_DAYS = Number(process.env.PATIENT_IDLE_DAYS || 7);
const ELEVATE_MIN = 10;                                    // xác nhận lại bằng OTP có hiệu lực 10 phút cho việc nhạy cảm
const MAX_PROFILES = 10;
const RELATIONS = { self: 'Bản thân', child: 'Con', parent: 'Bố/mẹ', spouse: 'Vợ/chồng', sibling: 'Anh/chị/em', grandparent: 'Ông/bà', other: 'Người nhà khác' };
const GENDERS = ['male', 'female', 'other'];
const FRESH_MIN = 15;                                      // phiên mới đăng nhập (mã hoặc mật khẩu) trong 15 phút: được đặt mật khẩu đầu tiên / thêm SĐT hoặc email còn thiếu mà không cần xác nhận lại
const PW_MAX_FAILS = 5, PW_WINDOW_MS = 15 * 60e3;         // sai mật khẩu: 5 lần / 15 phút / định danh thì khóa tạm
const ONBOARD_OK = new Set(['/api/patient/me', '/api/patient/onboard', '/api/patient/auth/logout', '/api/patient/auth/logout-all',
  '/api/patient/account/password', '/api/patient/account/contact/otp', '/api/patient/account/contact/verify']);
const LG = (k, d) => { try { const v = legalFile.get().patient_app?.[k]; return v === undefined ? d : v; } catch { return d; } };

const DEFAULT_TERMS = `ĐIỀU KHOẢN SỬ DỤNG VÀ THÔNG BÁO XỬ LÝ DỮ LIỆU CÁ NHÂN (BẢN NHÁP, CẦN LUẬT SƯ DUYỆT)

1. Ai giữ dữ liệu. Đơn vị vận hành nền tảng giữ tài khoản app của bạn: số điện thoại, họ tên, ngày sinh, giới tính, hồ sơ người nhà bạn thêm, liên kết với phòng khám, lựa chọn chia sẻ và nhật ký truy cập. Hồ sơ bệnh án vẫn do từng phòng khám giữ; app chỉ hiển thị những gì phòng khám cho phép bạn xem.
2. Mục đích. Đăng nhập, đặt lịch khám, nhận đơn thuốc và kết quả từ phòng khám đã liên kết, nhắc lịch hẹn, tái khám, uống thuốc. Không dùng cho mục đích khác nếu bạn chưa đồng ý riêng.
3. Không bán dữ liệu, không quảng cáo theo bệnh. Tin nhắn SMS/Zalo không ghi chẩn đoán, kết quả hay tên thuốc.
4. Chia sẻ giữa các phòng khám mặc định TẮT. Chỉ khi bạn bật, phòng khám bạn đang khám mới xem được tóm tắt (dị ứng, tiền sử, thuốc đang dùng) trong thời gian khám. Bạn xem được ai đã xem và rút lại bất cứ lúc nào.
5. Người nhà. Khi thêm hồ sơ con hoặc người nhà, bạn xác nhận mình là cha mẹ, người giám hộ hoặc được người đó đồng ý.
6. Quyền của bạn. Xem, sửa, xóa dữ liệu, rút đồng ý, yêu cầu xuất dữ liệu, khiếu nại. Xóa tài khoản không xóa bệnh án mà phòng khám phải lưu theo luật.
7. Bảo vệ. Dữ liệu lưu tại Việt Nam, mã hóa khi lưu và khi truyền. Sự cố lộ dữ liệu được thông báo theo quy định.
Căn cứ: Luật Bảo vệ dữ liệu cá nhân 91/2025/QH15, Nghị định 356/2025/NĐ-CP, Luật Khám bệnh, chữa bệnh 15/2023/QH15.`;

// Bảng tài khoản (Đợt 8): SĐT hoặc email (ít nhất một), mật khẩu tùy chọn. Cột *_hash để tìm, *_enc để hiển thị (mã hóa khóa chủ).
const ACCOUNTS_DDL = (name) => `CREATE TABLE ${name}(
    id INTEGER PRIMARY KEY,
    phone_hash TEXT UNIQUE,                     -- HMAC(khóa chủ, 'phone:' + SĐT chuẩn hóa); NULL nếu tài khoản chỉ có email
    phone_enc TEXT,                             -- SĐT, mã hóa bằng khóa chủ
    status TEXT NOT NULL DEFAULT 'active',      -- active | locked | deleted
    terms_version TEXT, terms_at TEXT,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP, last_login_at TEXT, deleted_at TEXT,
    email_hash TEXT UNIQUE,                     -- HMAC(khóa chủ, 'pa-email:' + email chữ thường)
    email_enc TEXT,
    password_hash TEXT, password_set_at TEXT,   -- scrypt (core/crypto hashPassword); NULL = chưa đặt mật khẩu
    phone_verified_at TEXT, email_verified_at TEXT)`;

// Dựng lại pa_accounts từ bảng kiểu cũ (phone_hash / phone_enc NOT NULL, chưa có cột email, mật khẩu) theo cách chuẩn của SQLite:
// tắt khóa ngoại, bảng mới, chép (giữ nguyên id), xóa bảng cũ, đổi tên, tạo lại chỉ mục. Chạy một lần (khi chưa có cột email_hash), trong một giao dịch.
function rebuildAccounts(pdb) {
  pdb.exec('PRAGMA foreign_keys = OFF');
  try {
    pdb.exec('BEGIN IMMEDIATE');
    try {
      pdb.exec(ACCOUNTS_DDL('pa_accounts_new'));
      pdb.exec(`INSERT INTO pa_accounts_new(id, phone_hash, phone_enc, status, terms_version, terms_at, created_at, last_login_at, deleted_at, phone_verified_at)
        SELECT id, phone_hash, phone_enc, status, terms_version, terms_at, created_at, last_login_at, deleted_at,
          CASE WHEN status = 'deleted' THEN NULL ELSE COALESCE(created_at, CURRENT_TIMESTAMP) END FROM pa_accounts`);
      pdb.exec('DROP TABLE pa_accounts');
      pdb.exec('ALTER TABLE pa_accounts_new RENAME TO pa_accounts');
      pdb.exec('CREATE INDEX IF NOT EXISTS ix_pa_accounts_status ON pa_accounts(status)');
      if (pdb.all('PRAGMA foreign_key_check').length) throw new Error('pa_accounts: khóa ngoại hỏng sau khi dựng lại bảng');
      pdb.exec('COMMIT');
    } catch (e) { try { pdb.exec('ROLLBACK'); } catch { /* đã hủy */ } throw e; }
  } finally { pdb.exec('PRAGMA foreign_keys = ON'); }
}

function migrate(pdb) {
  const old = pdb.get("SELECT 1 x FROM sqlite_master WHERE type = 'table' AND name = 'pa_accounts'");
  if (old && !pdb.all('PRAGMA table_info(pa_accounts)').some((c) => c.name === 'email_hash')) rebuildAccounts(pdb);
  pdb.exec(ACCOUNTS_DDL('IF NOT EXISTS pa_accounts'));
  pdb.exec(`
  CREATE TABLE IF NOT EXISTS pa_pw_fails(id INTEGER PRIMARY KEY, key_hash TEXT NOT NULL, at TEXT NOT NULL);   -- sai mật khẩu (theo định danh đã băm), để khóa tạm
  CREATE INDEX IF NOT EXISTS ix_pa_pw_fails ON pa_pw_fails(key_hash, at);
  CREATE TABLE IF NOT EXISTS pa_profiles(
    id INTEGER PRIMARY KEY, account_id INTEGER NOT NULL REFERENCES pa_accounts(id),
    relation TEXT NOT NULL DEFAULT 'self',      -- self | child | parent | spouse | sibling | grandparent | other
    full_name_enc TEXT NOT NULL, dob_enc TEXT, gender TEXT,   -- ngày sinh YYYY-MM-DD hoặc YYYY, mã hóa
    created_at TEXT DEFAULT CURRENT_TIMESTAMP, updated_at TEXT, deleted_at TEXT);
  CREATE UNIQUE INDEX IF NOT EXISTS ux_pa_profile_self ON pa_profiles(account_id) WHERE relation = 'self' AND deleted_at IS NULL;
  CREATE INDEX IF NOT EXISTS ix_pa_profiles_acc ON pa_profiles(account_id);
  CREATE TABLE IF NOT EXISTS pa_otps(
    id INTEGER PRIMARY KEY, phone_hash TEXT NOT NULL, purpose TEXT NOT NULL,   -- login | elevate | claim | zalo | ...
    code_hash TEXT NOT NULL, expires_at TEXT NOT NULL, attempts INTEGER DEFAULT 0, used_at TEXT,
    channel TEXT, ip TEXT, ref TEXT, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
  CREATE INDEX IF NOT EXISTS ix_pa_otps_phone ON pa_otps(phone_hash, purpose, id);
  -- Nhập sai mã (mỗi lần một dòng) theo (định danh đã băm, mục đích): chặn đoán mã tích lũy theo ngày / tuần. Giữ 7 ngày.
  CREATE TABLE IF NOT EXISTS pa_otp_fails(id INTEGER PRIMARY KEY, key_hash TEXT NOT NULL, purpose TEXT NOT NULL, at TEXT NOT NULL);
  CREATE INDEX IF NOT EXISTS ix_pa_otp_fails ON pa_otp_fails(key_hash, purpose, at);
  CREATE TABLE IF NOT EXISTS pa_sessions(
    token_hash TEXT PRIMARY KEY, account_id INTEGER NOT NULL REFERENCES pa_accounts(id),
    created_at TEXT NOT NULL, expires_at TEXT NOT NULL, last_seen TEXT, ip TEXT, device TEXT, elevated_until TEXT);
  -- Liên kết hồ sơ người (platform) <-> hồ sơ bệnh nhân ở một phòng khám. Mỗi hồ sơ phòng khám chỉ liên kết với một hồ sơ người.
  CREATE TABLE IF NOT EXISTS pa_links(
    id INTEGER PRIMARY KEY, profile_id INTEGER NOT NULL REFERENCES pa_profiles(id), tenant_code TEXT NOT NULL,
    patient_id INTEGER NOT NULL, patient_code TEXT,
    method TEXT NOT NULL,                       -- claim (A: bệnh nhân tự nhận) | staff (B: nhân viên đồng bộ) | booking (C: đặt lịch trên app)
    level TEXT NOT NULL DEFAULT 'M0',           -- M0: đã xác minh SĐT bằng OTP | M1: nhân viên đã đối chiếu giấy tờ tại quầy
    status TEXT NOT NULL DEFAULT 'active',      -- active | revoked
    linked_by_user INTEGER, linked_by_name TEXT, created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    revoked_at TEXT, revoked_by TEXT, revoke_reason TEXT);
  CREATE UNIQUE INDEX IF NOT EXISTS ux_pa_link_active ON pa_links(tenant_code, patient_id) WHERE status = 'active';
  CREATE INDEX IF NOT EXISTS ix_pa_links_profile ON pa_links(profile_id, status);
  -- Hộp thư trong app (tiêu đề, nội dung mã hóa). Tin ngoài app (SMS/Zalo) không chứa thông tin sức khỏe.
  CREATE TABLE IF NOT EXISTS pa_notifications(
    id INTEGER PRIMARY KEY, account_id INTEGER NOT NULL, profile_id INTEGER, at TEXT DEFAULT CURRENT_TIMESTAMP,
    kind TEXT NOT NULL, title_enc TEXT NOT NULL, body_enc TEXT, tenant_code TEXT, ref TEXT, read_at TEXT);
  CREATE INDEX IF NOT EXISTS ix_pa_notif_acc ON pa_notifications(account_id, id);
  CREATE TABLE IF NOT EXISTS pa_config(key TEXT PRIMARY KEY, value TEXT);
  -- Nhật ký thao tác của tài khoản bệnh nhân (đăng nhập, liên kết, đồng ý...): chỉ thêm.
  CREATE TABLE IF NOT EXISTS pa_audit(
    id INTEGER PRIMARY KEY, at TEXT DEFAULT CURRENT_TIMESTAMP, account_id INTEGER, action TEXT NOT NULL, tenant_code TEXT, detail TEXT, ip TEXT);
  CREATE TRIGGER IF NOT EXISTS pa_audit_no_update BEFORE UPDATE ON pa_audit BEGIN SELECT RAISE(ABORT, 'pa_audit is append-only'); END;
  CREATE TRIGGER IF NOT EXISTS pa_audit_no_delete BEFORE DELETE ON pa_audit BEGIN SELECT RAISE(ABORT, 'pa_audit is append-only'); END;
  `);
}

function routes(pr, pctx) {
  const { pdb, fail, PC, tenants, PROD, realms } = pctx;
  const now = () => new Date().toISOString();
  const later = (ms) => new Date(Date.now() + ms).toISOString();
  const normPhone = (s) => C.normPhone(s);
  const phoneHash = (p) => PC.phoneHash(normPhone(p));
  const maskPhone = (p) => { const s = normPhone(p); return s.length >= 7 ? s.slice(0, 3) + '****' + s.slice(-3) : '***'; };
  const termsVersion = () => String(LG('terms_version', '1.0'));
  const ipRl = rateLimiter({ windowMs: 3600e3 }), ipDayRl = rateLimiter({ windowMs: 864e5 });
  const dec = (v) => { try { return v ? PC.decrypt(v) : null; } catch { return null; } };
  const enc = (v) => (v == null || v === '' ? null : PC.encrypt(String(v)));

  // ---------- Nhật ký ----------
  const audit = (q, action, detail, accountId, tenantCode) => pdb.run('INSERT INTO pa_audit(account_id, action, tenant_code, detail, ip) VALUES (?,?,?,?,?)',
    accountId ?? q?.patient?.id ?? null, action, tenantCode ?? null, detail == null ? null : JSON.stringify(detail), q?.ip ?? null);

  // ---------- OTP ----------
  // Nhà cung cấp gửi mã: providers[tên].send({ phone, code, purpose, text }) -> { ok, channel?, error? }. Chọn bằng pa_config.otp_provider.
  // 'mock' (mặc định): không gửi thật; khi chưa chạy thật, trả dev_code để thử. Chạy thật với mock bị chặn (trừ PATIENT_OTP_MOCK=1).
  // 'sms': qua cổng SMS dùng chung (pctx.services.sms), mẫu otp_login (đăng nhập) / otp_elevate (xác nhận lại và mục đích khác). Lỗi cổng (400/429/503) ném nguyên ra cho người dùng.
  // Mặc định (chưa đặt pa_config.otp_provider): 'sms' khi cổng đang chạy thật, không thì 'mock'.
  const providers = { mock: { label: 'Mô phỏng (không gửi thật)', send: () => ({ ok: true, channel: 'mock' }) },
    // Cổng dùng chung gửi qua Zalo ZNS hoặc SMS tùy cấu hình của admin hệ thống; channel cho app biết để báo "đã gửi qua Zalo".
    sms: { label: 'Tin nhắn (cổng dùng chung: Zalo hoặc SMS)', send: ({ phone, code, purpose }) => {
      const g = pctx.services.sms; if (!g) fail(503, 'Chưa có cổng gửi tin. Liên hệ quản trị hệ thống.');
      const r = g.send({ to: phone, template: purpose === 'login' ? 'otp_login' : 'otp_elevate', vars: { code, minutes: OTP_TTL / 60 } }, { ref: 'otp:patient' });
      return { ok: true, channel: r?.channel === 'zalo' ? 'zalo' : 'sms' };
    } } };
  const cfg = (k, d) => pdb.get('SELECT value FROM pa_config WHERE key = ?', k)?.value ?? d;
  const otpHash = (ph, purpose, code) => PC.blindHash(`otp:${ph}:${purpose}:${code}`);
  // Giới hạn mã (SMS): theo (mục đích, SĐT, dải IP) 3 mã / 10 phút và gửi lại sau 60 giây; theo (mục đích, SĐT) từ mọi IP 8 mã / giờ;
  // trần 10 mã / ngày mỗi SĐT (như cũ). Mã mới KHÔNG vô hiệu mã cũ còn hạn: giữ tối đa 3 mã còn hạn mỗi (SĐT, mục đích), nên người ngoài
  // xin mã cho SĐT của người khác không làm mất mã chủ SĐT đã nhận. Dùng đúng một mã thì các mã còn lại hết hiệu lực.
  const MAX_LIVE = 3, FAIL_DAY = 15, FAIL_WEEK = 40;
  const MSG_TOO_MANY_WRONG = 'Nhập sai mã quá nhiều lần. Thử lại sau hoặc đăng nhập bằng mật khẩu.';
  const failCount = (ph, purpose, ms) => pdb.get('SELECT COUNT(*) n FROM pa_otp_fails WHERE key_hash = ? AND purpose = ? AND at > ?', ph, purpose, later(-ms)).n;
  function otpSend({ phone, purpose = 'login', ip = null, ref = null } = {}) {
    const p = normPhone(phone);
    if (!PHONE_RE.test(p)) fail(400, 'Số điện thoại di động không hợp lệ (10 số, bắt đầu bằng 03, 05, 07, 08, 09)', { field: 'phone' });
    if (!/^[a-z_]{2,20}$/.test(String(purpose))) fail(400, 'Mục đích mã không hợp lệ');
    const ph = phoneHash(p), ipb = ipBucket(ip);
    const cnt = (w, ...a) => pdb.get(`SELECT COUNT(*) n FROM pa_otps WHERE phone_hash = ? AND ${w}`, ph, ...a).n;
    if (cnt('purpose = ? AND ip IS ? AND created_at > ?', purpose, ipb, later(-600e3)) >= 3) fail(429, 'Đã gửi quá nhiều mã. Thử lại sau 10 phút.');
    if (cnt('purpose = ? AND created_at > ?', purpose, later(-3600e3)) >= 8) fail(429, 'Đã gửi quá nhiều mã. Thử lại sau.');
    if (cnt('created_at > ?', later(-864e5)) >= 10) fail(429, 'Đã gửi quá nhiều mã trong ngày. Thử lại vào ngày mai.');
    const last = pdb.get('SELECT created_at FROM pa_otps WHERE phone_hash = ? AND purpose = ? AND ip IS ? ORDER BY id DESC LIMIT 1', ph, purpose, ipb);
    const wait = last ? OTP_RESEND - Math.floor((Date.now() - Date.parse(last.created_at)) / 1000) : 0;
    if (wait > 0) fail(429, `Vui lòng chờ ${wait} giây rồi gửi lại mã`, { resend_in: wait });
    // theo dải IP (IPv6 gộp /64): 20 mã mỗi giờ và 50 mã mỗi ngày (chống bơm tin tốn tiền qua API công khai; trần chung của cổng SMS chặn thêm)
    if (ipb) {
      if (ipRl.count('otp:' + ipb) >= 20 || ipDayRl.count('otp:' + ipb) >= 50) fail(429, 'Thao tác quá nhiều lần. Thử lại sau.');
      ipRl.note('otp:' + ipb); ipDayRl.note('otp:' + ipb);
    }
    const name = cfg('otp_provider', null) || (pctx.services.sms?.live() ? 'sms' : 'mock'), prov = providers[name] || providers.mock, mock = !providers[name] || name === 'mock';
    if (mock && PROD && process.env.PATIENT_OTP_MOCK !== '1') fail(503, 'Chưa cấu hình nhà cung cấp gửi mã OTP (SMS hoặc Zalo). Liên hệ quản trị hệ thống.');
    const code = String(crypto.randomInt(0, 1e6)).padStart(6, '0');
    // Gửi trước, lưu mã sau: gửi lỗi thì mã cũ (nếu còn hạn) vẫn dùng được. Lỗi rõ từ cổng SMS (400 / 429 / 503) báo nguyên văn cho người dùng.
    let r;
    try { r = prov.send({ phone: p, code, purpose, text: `Ma xac thuc cua ban la ${code}. Khong chia se ma nay cho bat ky ai. Het han sau ${OTP_TTL / 60} phut.` }) || {}; }
    catch (e) {
      if (e.status) throw e;
      r = { ok: false, error: e.message };
    }
    if (!r.ok) fail(502, 'Không gửi được mã xác thực, thử lại sau');
    pdb.run('INSERT INTO pa_otps(phone_hash, purpose, code_hash, expires_at, channel, ip, ref, created_at) VALUES (?,?,?,?,?,?,?,?)', ph, purpose, otpHash(ph, purpose, code), later(OTP_TTL * 1000), name, ipb, ref, now());
    pdb.run(`UPDATE pa_otps SET used_at = 'superseded' WHERE phone_hash = ? AND purpose = ? AND used_at IS NULL AND id NOT IN
      (SELECT id FROM pa_otps WHERE phone_hash = ? AND purpose = ? AND used_at IS NULL ORDER BY id DESC LIMIT ${MAX_LIVE})`, ph, purpose, ph, purpose);
    return { ok: true, channel: r.channel || name, expires_in: OTP_TTL, resend_in: OTP_RESEND, phone_masked: maskPhone(p), ...(mock && !PROD && process.env.DEV_OTP === '1' ? { dev_code: code } : {}) };
  }
  // Kiểm tra mã. Sai thì ném lỗi 400 (còn lượt) hoặc 429 (hết lượt). Đúng thì trả true; mã đó và các mã còn lại cùng (SĐT, mục đích) hết dùng được.
  // Nhập sai tích lũy: 15 lần / ngày và 40 lần / 7 ngày cho mỗi (SĐT, mục đích) thì 429 (đăng nhập bằng mật khẩu không bị bộ đếm này).
  function otpVerify({ phone, purpose = 'login', code } = {}) {
    const p = normPhone(phone), ph = phoneHash(p), c = String(code ?? '').trim();
    if (failCount(ph, purpose, 864e5) >= FAIL_DAY || failCount(ph, purpose, 7 * 864e5) >= FAIL_WEEK) fail(429, MSG_TOO_MANY_WRONG);
    const live = pdb.all('SELECT * FROM pa_otps WHERE phone_hash = ? AND purpose = ? AND used_at IS NULL AND expires_at > ? ORDER BY id DESC', ph, purpose, now());
    if (!live.length) fail(400, 'Mã đã hết hạn hoặc chưa được gửi. Bấm "Gửi lại mã".', { field: 'code', expired: true });
    const cand = live.filter((o) => o.attempts < OTP_MAX_TRIES);
    if (!cand.length) { pdb.run("UPDATE pa_otps SET used_at = 'locked' WHERE phone_hash = ? AND purpose = ? AND used_at IS NULL", ph, purpose); fail(429, 'Nhập sai quá nhiều lần. Bấm "Gửi lại mã".'); }
    let hit = null;   // so với mọi mã còn lượt (không dừng sớm)
    for (const o of cand) {
      const want = Buffer.from(o.code_hash), got = Buffer.from(/^\d{6}$/.test(c) ? otpHash(ph, purpose, c) : 'x'.repeat(want.length));
      if (got.length === want.length && crypto.timingSafeEqual(got, want) && !hit) hit = o;
    }
    if (!hit) {
      for (const o of cand) pdb.run(o.attempts + 1 >= OTP_MAX_TRIES ? "UPDATE pa_otps SET attempts = attempts + 1, used_at = 'locked' WHERE id = ?" : 'UPDATE pa_otps SET attempts = attempts + 1 WHERE id = ?', o.id);
      pdb.run('DELETE FROM pa_otp_fails WHERE at < ?', later(-7 * 864e5));
      pdb.run('INSERT INTO pa_otp_fails(key_hash, purpose, at) VALUES (?,?,?)', ph, purpose, now());
      const left = Math.max(...cand.map((o) => OTP_MAX_TRIES - o.attempts - 1));
      fail(400, left > 0 ? `Mã không đúng (còn ${left} lần thử)` : 'Nhập sai quá nhiều lần. Bấm "Gửi lại mã".', { field: 'code', tries_left: Math.max(0, left) });
    }
    pdb.run("UPDATE pa_otps SET used_at = 'superseded' WHERE phone_hash = ? AND purpose = ? AND used_at IS NULL", ph, purpose);
    pdb.run('UPDATE pa_otps SET used_at = ? WHERE id = ?', now(), hit.id);
    return true;
  }
  // ---------- Định danh (SĐT hoặc email) và mã qua SMS / email ----------
  const emailHash = (e) => PC.blindHash('pa-email:' + EL.normEmail(e));
  const maskIdent = (kind, v) => (kind === 'email' ? EL.maskEmail(v) : maskPhone(v));
  // Một ô nhập: có '@' là email, còn lại là SĐT. Trả { kind, value } đã chuẩn hóa; sai định dạng -> 400.
  function parseIdent(raw, loose) {
    const s = String(raw ?? '').trim();
    if (s.includes('@')) { if (!EL.isEmail(s)) { if (loose) return null; fail(400, 'Email không hợp lệ', { field: 'email' }); } return { kind: 'email', value: EL.normEmail(s) }; }
    const p = normPhone(s);
    if (!PHONE_RE.test(p)) { if (loose) return null; fail(400, 'Số điện thoại di động không hợp lệ', { field: 'phone' }); }
    return { kind: 'phone', value: p };
  }
  // Thân yêu cầu: { id } | { email } | { phone } (API cũ chỉ có phone)
  function identOf(b = {}) {
    if (b.id != null && String(b.id).trim() !== '') return parseIdent(b.id);
    if (b.email != null && String(b.email).trim() !== '') { const e = String(b.email).includes('@') ? parseIdent(b.email) : null; if (!e) fail(400, 'Email không hợp lệ', { field: 'email' }); return e; }
    return parseIdent(b.phone);
  }
  const emailSvc = () => pctx.services.email || fail(503, 'Chưa có cổng email. Liên hệ quản trị hệ thống.');
  const EMAIL_TPL = { login: 'otp_login', elevate: 'otp_elevate' };
  // Gửi mã tới SĐT (cổng SMS) hoặc email (cổng email, mẫu theo mục đích).
  function codeSend({ kind, value, purpose, ip }) {
    if (kind === 'phone') return otpSend({ phone: value, purpose, ip });
    return { ...emailSvc().otp.send({ email: value, purpose, ip, template: EMAIL_TPL[purpose] || 'otp_verify' }) };
  }
  function codeVerify({ kind, value, purpose, code }) {
    if (kind === 'phone') return otpVerify({ phone: value, purpose, code });
    return emailSvc().otp.verify({ email: value, purpose, code });
  }
  const accountBy = (kind, value) => (kind === 'email' ? pdb.get('SELECT * FROM pa_accounts WHERE email_hash = ?', emailHash(value)) : pdb.get('SELECT * FROM pa_accounts WHERE phone_hash = ?', phoneHash(value)));

  // ---------- Mật khẩu ----------
  let dummyPw = null;                                     // băm giả: luôn chạy kiểm mật khẩu kể cả khi không có tài khoản (không lộ qua thời gian)
  const pwOk = (password, stored) => {
    const pw = String(password ?? '').slice(0, 200);
    const ok = C.verifyPassword(pw, stored || (dummyPw ??= C.hashPassword(crypto.randomBytes(12).toString('hex'))));
    return !!stored && ok;
  };
  const pwFailKey = (s) => PC.blindHash('pa-pwfail:' + s);
  const pwIpRl = rateLimiter({ windowMs: PW_WINDOW_MS });
  // Kiểm mật khẩu có đếm sai theo khóa (định danh đã chuẩn hóa hoặc 'acc:<id>'). Khóa tạm khi sai quá nhiều, kể cả khi định danh không có thật.
  // accKey (đăng nhập bằng mật khẩu): thêm khóa theo TÀI KHOẢN (5 lần / 15 phút, dùng chung với xác nhận lại), để SĐT và email của cùng tài khoản
  // không có hai lượt đoán. Chỉ khóa tài khoản bị chạm (khóa theo định danh chưa) thì trả đúng kết quả "sai mật khẩu" như mọi lần sai
  // (không kiểm mật khẩu thật, chạy kiểm giả) và đếm vào khóa theo định danh: không phát lộ hai định danh có chung tài khoản.
  function pwCheck(key, password, stored, ip, accKey = null) {
    const k = pwFailKey(key), ka = accKey ? pwFailKey(accKey) : null, since = later(-PW_WINDOW_MS), ipb = ipBucket(ip);
    const n = (kh) => pdb.get('SELECT COUNT(*) n FROM pa_pw_fails WHERE key_hash = ? AND at > ?', kh, since).n;
    if (ipb && pwIpRl.count('pw:' + ipb) >= PW_MAX_FAILS * 6) fail(429, 'Thao tác quá nhiều lần. Thử lại sau 15 phút.');
    if (n(k) >= PW_MAX_FAILS) fail(429, 'Đăng nhập sai quá nhiều lần. Thử lại sau 15 phút, hoặc đăng nhập bằng mã.');
    const accFull = !!ka && n(ka) >= PW_MAX_FAILS;
    if (pwOk(password, accFull ? null : stored)) { pdb.run('DELETE FROM pa_pw_fails WHERE key_hash = ?', k); if (ka) pdb.run('DELETE FROM pa_pw_fails WHERE key_hash = ?', ka); return true; }
    pdb.run('DELETE FROM pa_pw_fails WHERE at < ?', later(-864e5));
    pdb.run('INSERT INTO pa_pw_fails(key_hash, at) VALUES (?,?)', k, now());
    if (ka && !accFull) pdb.run('INSERT INTO pa_pw_fails(key_hash, at) VALUES (?,?)', ka, now());
    if (ipb) pwIpRl.note('pw:' + ipb);
    return false;
  }
  const PW_RULE = 'Mật khẩu ít nhất 8 ký tự, có cả chữ và số';
  // Mật khẩu phổ biến (so không phân biệt hoa thường), gồm kiểu hay dùng ở Việt Nam. Chỉ chặn khi KHỚP CẢ CHUỖI.
  const COMMON_PW = new Set(`password1 password12 password123 passw0rd p@ssw0rd qwerty123 qwerty12 qwertyui1 qwerty1234 qwerty123456 abc12345 abc123456 abcd1234 abcd12345 abcde12345 abc@1234 admin123 admin1234 admin12345 administrator1
    letmein123 welcome1 welcome123 iloveyou1 iloveyou123 monkey123 dragon123 football1 baseball1 master123 sunshine1 princess1 shadow123 superman1 michael123 jordan123 trustno1 whatever1 freedom1 hello123 hello1234 test1234 test12345 guest1234 user1234 login123 changeme1
    matkhau1 matkhau12 matkhau123 matkhau1234 matkhau12345 matkhau2023 matkhau2024 matkhau2025 anhyeuem1 anhyeuem12 anhyeuem123 emyeuanh1 emyeuanh123 yeuem123 yeuem1234 yeu123456 iloveyou2 vietnam123 vietnam1234 vietnam12345 hanoi123 hanoi1234 saigon123 saigon1234 hochiminh1
    benhnhan1 benhnhan123 phongkham1 phongkham123 bonedoc123 bonedoc1234 bacsi123 giadinh1 giadinh123 mothaiba1 123456789a 12345678a 1234567a8 123456a789 a12345678 a123456789 a1234567890 a1b2c3d4 a1b2c3d4e5 1q2w3e4r 1qaz2wsx 1qazxsw2 1q2w3e4r5t zxcvbnm123 asdfghjk1 asdf1234 asdfgh123 qazwsx123 123qweasd qwe12345 qwe123456 qweasd123 zaq12wsx
    11111111a 00000000a 12341234a 87654321a 987654321a a1111111 a0000000 aa123456 aaa12345 abcdefg1 abcdefgh1 abcdef123 zz123456 vn123456 vn12345678 vietnam2024 vietnam2025 vietnam2026 bonedoc2026 password2026`.split(/\s+/).filter(Boolean));
  function checkNewPassword(pw, who = {}) {
    const s = String(pw ?? '');
    if (s.length < 8 || s.length > 128 || !/\p{L}/u.test(s) || !/\d/.test(s)) fail(400, PW_RULE, { field: 'new_password' });
    const low = s.toLowerCase();
    if (COMMON_PW.has(low)) fail(400, 'Mật khẩu này quá phổ biến, dễ bị đoán. Hãy chọn mật khẩu khác.', { field: 'new_password' });
    const digits = String(who.phone ?? '').replace(/\D/g, '');
    for (let i = 0; i + 6 <= digits.length; i++) if (s.includes(digits.slice(i, i + 6))) fail(400, 'Mật khẩu không được chứa 6 số liền nhau của số điện thoại của bạn.', { field: 'new_password' });
    const local = String(who.email ?? '').split('@')[0].toLowerCase();
    if (local.length >= 4 && low.includes(local)) fail(400, 'Mật khẩu không được chứa phần đầu email của bạn.', { field: 'new_password' });
    return s;
  }
  // ---------- Tài khoản, hồ sơ người ----------
  const profileView = (r) => r && ({ id: r.id, account_id: r.account_id, relation: r.relation, relation_label: RELATIONS[r.relation] || r.relation, is_self: r.relation === 'self',
    full_name: dec(r.full_name_enc), dob: dec(r.dob_enc), gender: r.gender, created_at: r.created_at, deleted: !!r.deleted_at });
  const profilesOf = (accountId) => pdb.all('SELECT * FROM pa_profiles WHERE account_id = ? AND deleted_at IS NULL ORDER BY relation <> \'self\', id', accountId).map(profileView);
  const profile = (id) => profileView(pdb.get('SELECT * FROM pa_profiles WHERE id = ?', Number(id)));
  const ownProfile = (q, id) => {
    const r = pdb.get('SELECT * FROM pa_profiles WHERE id = ? AND account_id = ? AND deleted_at IS NULL', Number(id), q.patient.id);
    if (!r) fail(404, 'Không thấy hồ sơ', { field: 'profile_id' });
    return profileView(r);
  };
  // profile_id trong query/body; thiếu thì dùng hồ sơ bản thân.
  const profileFromQ = (q) => ownProfile(q, q.query.profile_id ?? q.body?.profile_id ?? q.patient.self_profile_id);
  const accountByPhone = (phone) => { const p = normPhone(phone); if (!PHONE_RE.test(p)) return null; const a = pdb.get("SELECT id, status FROM pa_accounts WHERE phone_hash = ? AND status = 'active'", phoneHash(p)); return a ? { id: a.id, profiles: profilesOf(a.id) } : null; };
  const accountByEmail = (email) => { if (!EL.isEmail(email)) return null; const a = pdb.get("SELECT id, status FROM pa_accounts WHERE email_hash = ? AND status = 'active'", emailHash(email)); return a ? { id: a.id, profiles: profilesOf(a.id) } : null; };
  const requireElevated = (q) => { if (!q.patient?.elevated) fail(403, 'Việc này cần xác nhận lại bằng mã xác thực hoặc mật khẩu', { need_elevation: true }); };
  const cleanName = (s) => String(s ?? '').trim().replace(/\s+/g, ' ');
  const validDob = (s) => { const v = String(s ?? '').trim(); if (/^\d{4}$/.test(v)) return +v >= 1900 && +v <= new Date().getFullYear() ? v : null; if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return null; const t = Date.parse(v + 'T00:00:00Z'); return !isNaN(t) && t <= Date.now() && +v.slice(0, 4) >= 1900 && new Date(t).toISOString().slice(0, 10) === v ? v : null; };
  function checkPerson(b, partial = false) {
    const o = {};
    if (!partial || b.full_name !== undefined) { const n = cleanName(b.full_name); if (n.length < 2 || n.length > 100) fail(400, 'Họ tên 2-100 ký tự', { field: 'full_name' }); o.full_name = n; }
    if (!partial || b.dob !== undefined) { const d = validDob(b.dob); if (!d) fail(400, 'Ngày sinh không hợp lệ (YYYY-MM-DD)', { field: 'dob' }); o.dob = d; }
    if (!partial || b.gender !== undefined) { if (!GENDERS.includes(b.gender)) fail(400, 'Giới tính: male | female | other', { field: 'gender' }); o.gender = b.gender; }
    return o;
  }

  // ---------- Liên kết (chỉ đọc ở lõi; mô-đun patient_link tạo/hủy) ----------
  const tenantName = (code) => tenants.rowOf(code)?.name ?? code;
  const linkView = (l) => l && ({ id: l.id, profile_id: l.profile_id, tenant_code: l.tenant_code, tenant_name: tenantName(l.tenant_code), patient_id: l.patient_id, patient_code: l.patient_code,
    method: l.method, level: l.level, status: l.status, linked_by_name: l.linked_by_name, created_at: l.created_at, revoked_at: l.revoked_at, revoked_by: l.revoked_by });
  // o: { accountId?, profileId?, tenantCode?, patientId? } -> liên kết đang hiệu lực
  function links(o = {}) {
    const w = ["l.status = 'active'", 'p.deleted_at IS NULL'], a = [];
    if (o.accountId != null) { w.push('p.account_id = ?'); a.push(Number(o.accountId)); }
    if (o.profileId != null) { w.push('l.profile_id = ?'); a.push(Number(o.profileId)); }
    if (o.tenantCode != null) { w.push('l.tenant_code = ?'); a.push(String(o.tenantCode).toUpperCase()); }
    if (o.patientId != null) { w.push('l.patient_id = ?'); a.push(Number(o.patientId)); }
    return pdb.all(`SELECT l.* FROM pa_links l JOIN pa_profiles p ON p.id = l.profile_id WHERE ${w.join(' AND ')} ORDER BY l.id`, ...a).map(linkView);
  }
  const ownLink = (q, id) => { const l = links({ accountId: q.patient.id }).find(x => x.id === Number(id)); if (!l) fail(404, 'Không thấy liên kết'); return l; };
  const linkFor = (profileId, tenantCode) => links({ profileId, tenantCode })[0] ?? null;

  // ---------- Phòng khám ----------
  const CLOSED = new Set(['suspended', 'closed']);
  // Phòng khám dùng được app: gói có tính năng patient_app, không bị khóa, cài đặt patientapp.enabled khác '0'.
  function clinic(code) {
    const row = tenants.rowOf(code);
    if (!row) return null;
    const info = tenants.infoOf(row);
    const out = { code: row.code, name: row.name, status: row.status, address: row.address ?? null, enabled: false, reason: null };
    if (CLOSED.has(row.status)) { out.reason = 'Phòng khám tạm ngừng trên nền tảng'; return out; }
    if (!(info.features || []).includes('patient_app')) { out.reason = 'Phòng khám chưa dùng app bệnh nhân'; return out; }
    let on = '1';
    try { on = tenants.call(row.code, (s, db) => db.get("SELECT value FROM settings WHERE key = 'patientapp.enabled'")?.value ?? '1'); } catch { on = '0'; }
    if (on === '0') { out.reason = 'Phòng khám đã tắt app bệnh nhân'; return out; }
    out.enabled = true;
    return out;
  }
  const clinics = () => tenants.list().map(t => clinic(t.code)).filter(c => c && c.enabled);
  // Gọi dịch vụ của phòng khám: fn(services, db, e) chạy trong ngữ cảnh khóa của phòng khám đó.
  // o.write: yêu cầu ghi (đặt lịch, liên kết...) -> chặn khi phòng khám chỉ đọc/hạn chế do quá hạn hoặc chưa chấp nhận DPA.
  function callTenant(code, fn, o = {}) {
    const c = clinic(code);
    if (!c) fail(404, 'Không thấy phòng khám');
    if (!c.enabled) fail(403, c.reason || 'Phòng khám chưa dùng app bệnh nhân', { clinic_disabled: true });
    if (o.write) {
      const row = tenants.rowOf(code), info = tenants.infoOf(row);
      if (row.status === 'read_only' || row.status === 'restricted') fail(403, 'Phòng khám tạm chưa nhận yêu cầu qua app. Vui lòng gọi điện cho phòng khám.', { clinic_disabled: true });
      if (typeof info.dpaAccepted === 'function' && !info.dpaAccepted()) fail(403, 'Phòng khám chưa sẵn sàng nhận dữ liệu qua app.', { clinic_disabled: true });
    }
    return tenants.call(c.code, fn);
  }

  // ---------- Thông báo trong app ----------
  // { account_id, profile_id?, tenant_code?, kind, title, body?, ref? }. Không đưa chẩn đoán/kết quả chi tiết vào tiêu đề.
  // ref dạng '#màn_hình?...' được gắn thêm profile_id để app mở đúng hồ sơ người (bản thân/người nhà) khi bấm thông báo.
  const withProfile = (ref, profileId) => {
    const r = ref == null ? null : String(ref);
    if (!r || !r.startsWith('#') || profileId == null || /[?&]profile_id=/.test(r)) return r;
    return r + (r.includes('?') ? '&' : '?') + 'profile_id=' + Number(profileId);
  };
  // notifyAcct: thông báo của chính nền tảng (bảo mật tài khoản...), không thuộc phòng khám nào.
  // notify (xuất cho mô-đun khác và phòng khám): BẮT BUỘC có tenant_code / tenantCode, thiếu thì trả 0, không ghi gì (ghi cảnh báo một lần):
  // thông báo không rõ của phòng khám nào dễ rơi nhầm vào tài khoản của phòng khám khác.
  let warnedNoTenant = false;
  function notify(n = {}) {
    const tc = n.tenant_code ?? n.tenantCode;
    if (!tc) {
      if (!warnedNoTenant) { warnedNoTenant = true; console.warn('[patient] notify bỏ qua: thiếu tenant_code (thông báo không rõ phòng khám nào).'); }
      return 0;
    }
    return notifyAcct({ ...n, tenant_code: tc }) || 0;
  }
  function notifyAcct(n = {}) {
    let acc = n.account_id;
    if (acc == null && n.profile_id != null) acc = pdb.get('SELECT account_id FROM pa_profiles WHERE id = ?', Number(n.profile_id))?.account_id;
    if (acc == null || !n.kind || !n.title) return null;
    if (!pdb.get("SELECT 1 x FROM pa_accounts WHERE id = ? AND status = 'active'", Number(acc))) return null;   // tài khoản khóa / đã xóa không nhận thông báo
    const ref = withProfile(n.ref, n.profile_id);
    const id = pdb.run('INSERT INTO pa_notifications(account_id, profile_id, at, kind, title_enc, body_enc, tenant_code, ref) VALUES (?,?,?,?,?,?,?,?)',
      Number(acc), n.profile_id ?? null, now(), String(n.kind).slice(0, 40), PC.encrypt(String(n.title).slice(0, 200)), n.body ? PC.encrypt(String(n.body).slice(0, 2000)) : null,
      n.tenant_code ?? null, ref == null ? null : ref.slice(0, 240)).id;
    // Móc sau khi có thông báo (vd. gửi thông báo đẩy tới máy của bệnh nhân). Móc lỗi không làm hỏng việc chính.
    // Móc nhận { id, account_id, profile_id, kind, tenant_code, ref } — KHÔNG có tiêu đề/nội dung: tin đẩy hiện trên màn hình khóa phải trung tính.
    if (!NO_PUSH.has(String(n.kind))) for (const fn of notifyHooks) { try { fn({ id, account_id: Number(acc), profile_id: n.profile_id ?? null, kind: String(n.kind), tenant_code: n.tenant_code ?? null, ref }); } catch { /* bỏ qua */ } }
    return id;
  }
  const notifyHooks = [];
  const NO_PUSH = new Set(['promo']);   // tin khuyến mãi chỉ vào hộp thư, không có thông báo đẩy

  // ---------- Phiên ----------
  const deviceName = (ua = '') => {
    const os = /Android/i.test(ua) ? 'Android' : /iPhone|iPad|iPod/i.test(ua) ? 'iPhone/iPad' : /Windows/i.test(ua) ? 'Windows' : /Mac OS X/i.test(ua) ? 'Mac' : /Linux/i.test(ua) ? 'Linux' : 'Thiết bị khác';
    const br = /Zalo/i.test(ua) ? 'Zalo' : /Edg\//.test(ua) ? 'Edge' : /CriOS|Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : 'Trình duyệt';
    return `${br} trên ${os}`;
  };
  function newSession(q, accountId) {
    const token = C.randomToken(), t = now();
    pdb.run('INSERT INTO pa_sessions(token_hash, account_id, created_at, expires_at, last_seen, ip, device) VALUES (?,?,?,?,?,?,?)',
      C.sha256(token), accountId, t, later(SESSION_DAYS * 864e5), t, q.ip ?? null, deviceName(q.ua));
    q.setCookie(token);
  }
  realms.patient = {
    cookie: 'pt',
    maxAgeSec: SESSION_DAYS * 86400,
    resolve(tokenHash) {
      const s = pdb.get('SELECT * FROM pa_sessions WHERE token_hash = ? AND expires_at > ?', tokenHash, now());
      if (!s) return null;
      if (s.last_seen && Date.now() - Date.parse(s.last_seen) > IDLE_DAYS * 864e5) { pdb.run('DELETE FROM pa_sessions WHERE token_hash = ?', tokenHash); return null; }
      const a = pdb.get("SELECT * FROM pa_accounts WHERE id = ? AND status = 'active'", s.account_id);
      if (!a) return null;
      if (!s.last_seen || Date.now() - Date.parse(s.last_seen) > 60e3) pdb.run('UPDATE pa_sessions SET last_seen = ? WHERE token_hash = ?', now(), tokenHash);
      const self = pdb.get("SELECT id FROM pa_profiles WHERE account_id = ? AND relation = 'self' AND deleted_at IS NULL", a.id);
      return { id: a.id, phone: dec(a.phone_enc), email: dec(a.email_enc), has_password: !!a.password_hash, elevated: !!s.elevated_until && s.elevated_until > now(), elevated_until: s.elevated_until ?? null,
        token_hash: tokenHash, session_started: s.created_at, self_profile_id: self?.id ?? null, onboarded: !!self && a.terms_version === termsVersion() };
    },
    guard(p, routePath) {
      if (!p.onboarded && !ONBOARD_OK.has(routePath)) return { status: 403, body: { error: 'Cần hoàn tất thông tin cá nhân và đồng ý điều khoản', need_onboarding: true } };
      return null;
    },
  };

  // Gọi lần lượt mọi phòng khám mà hồ sơ người đã liên kết: fn(services, link, db, e) -> mảng | đối tượng | null.
  // Mỗi phần tử kết quả được gắn tenant_code, tenant_name. Phòng khám lỗi/tắt app không làm hỏng cả danh sách: ghi vào errors.
  //   const { items, errors } = gather(profile.id, (s, l) => s.pa_records.visits({ patientId: l.patient_id, accountId, profileId }));
  function gather(profileId, fn, o = {}) {
    const items = [], errors = [];
    for (const l of links({ profileId }).filter(x => !o.tenantCode || x.tenant_code === String(o.tenantCode).toUpperCase())) {
      try {
        const r = callTenant(l.tenant_code, (s, db, e) => fn(s, l, db, e), { write: !!o.write });
        const tag = (x) => (x && typeof x === 'object' ? { ...x, tenant_code: l.tenant_code, tenant_name: l.tenant_name } : x);
        if (Array.isArray(r)) items.push(...r.map(tag)); else if (r != null) items.push(tag(r));
      } catch (e) { errors.push({ tenant_code: l.tenant_code, tenant_name: l.tenant_name, status: e.status ?? 500, error: e.status ? e.message : 'Lỗi khi lấy dữ liệu từ phòng khám' }); }
    }
    return { items, errors };
  }
  // Báo cho (các) tài khoản đang liên kết với một hồ sơ bệnh nhân của phòng khám. Trả số thông báo đã tạo.
  // patientIds: các id hồ sơ đã gộp vào patientId (phòng khám tính, modules/pa/common.js patientIds); dùng liên kết của bất kỳ id nào,
  // mỗi hồ sơ người (và tài khoản) chỉ một dòng. Thiếu tenantCode: trả 0, không ghi gì (như notify).
  function notifyPatient({ tenantCode, patientId, patientIds, kind, title, body, ref } = {}) {
    if (!tenantCode) return notify({ kind, title });
    const ids = [...new Set([patientId, ...(Array.isArray(patientIds) ? patientIds : [])].filter((x) => x != null && x !== '').map(Number).filter(Number.isFinite))];
    const seen = new Set();
    let n = 0;
    for (const id of ids) for (const l of links({ tenantCode, patientId: id })) {
      if (seen.has(l.profile_id)) continue;
      seen.add(l.profile_id);
      if (notify({ profile_id: l.profile_id, tenant_code: l.tenant_code, kind, title, body, ref })) n++;
    }
    return n;
  }
  // Thư báo thay đổi bảo mật tới email đã xác minh (khi đổi / bỏ email: email CŨ). Lỗi gửi (cổng email chưa có, quá hạn mức...) không làm hỏng việc đổi.
  // Chỉ nhận 'change' trong danh sách cố định của mẫu; thư không chứa SĐT / email mới. SMS báo thay đổi: chưa làm (cần đăng ký mẫu với nhà mạng).
  const vnTime = () => new Intl.DateTimeFormat('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', dateStyle: 'short', timeStyle: 'short' }).format(new Date());
  function securityMail(to, change) {
    try {
      if (!to || !pctx.services.email) return false;
      pctx.services.email.send({ to, template: 'security_notice', vars: { change, time: vnTime() } }, { ref: 'security' });
      return true;
    } catch { return false; }
  }
  // Id hồ sơ bệnh nhân (của phòng khám) đang có liên kết app — để tác vụ nền chỉ xử lý người dùng app.
  const linkedPatientIds = (tenantCode) => pdb.all("SELECT DISTINCT patient_id FROM pa_links WHERE tenant_code = ? AND status = 'active'", String(tenantCode).toUpperCase()).map(r => r.patient_id);

  // ---------- Dùng chung cho các mô-đun patient_* (xem docs/WAVE3_BRIEF.md mục 4) ----------
  const meExtras = [];
  // Quyền của chủ thể dữ liệu: mỗi mô-đun đăng ký phần dữ liệu của mình cho bản xuất và việc xóa tài khoản
  // (mô-đun patient_link gọi khi người dùng xuất/xóa). export: (accountId) => ({ tên: dữ_liệu }); delete: (accountId) => void.
  const dsrHooks = { export: [], delete: [] };
  // Xóa tài khoản: dọn dữ liệu riêng của các mô-đun patient_* (bảng nào có thì dọn). Đồng ý chia sẻ chuyển 'withdrawn',
  // yêu cầu đang chờ chuyển 'cancelled' (giữ dòng để chứng minh lịch sử). Nhật ký truy cập/thao tác giữ theo nghĩa vụ giải trình.
  dsrHooks.delete.push((accountId) => {
    const has = (t) => !!pdb.get("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?", t);
    const profs = pdb.all('SELECT id FROM pa_profiles WHERE account_id = ?', Number(accountId)).map(r => r.id);
    const inP = profs.length ? `(${profs.map(() => '?').join(',')})` : '(NULL)', t = now();
    if (has('pa_med_doses') && has('pa_med_reminders')) pdb.run(`DELETE FROM pa_med_doses WHERE reminder_id IN (SELECT id FROM pa_med_reminders WHERE profile_id IN ${inP})`, ...profs);
    for (const tb of ['pa_med_reminders', 'pa_self_meds', 'pa_share_notices']) if (has(tb)) pdb.run(`DELETE FROM ${tb} WHERE profile_id IN ${inP}`, ...profs);
    if (has('pa_bookings')) pdb.run('DELETE FROM pa_bookings WHERE account_id = ?', Number(accountId));
    if (has('pa_consents')) pdb.run(`UPDATE pa_consents SET status = 'withdrawn', withdrawn_at = ? WHERE status = 'active' AND profile_id IN ${inP}`, t, ...profs);
    if (has('pa_share_requests')) pdb.run(`UPDATE pa_share_requests SET status = 'cancelled', decided_at = ? WHERE status = 'pending' AND profile_id IN ${inP}`, t, ...profs);
  });
  pctx.patient = {
    dsrHooks, notifyHooks,
    PC, PHONE_RE, RELATIONS, normPhone, phoneHash, maskPhone, now, later, enc, dec,
    otp: { send: otpSend, verify: otpVerify, providers },
    accountByPhone, accountByEmail, emailHash, parseIdent, maskIdent, profilesOf, profile, ownProfile, profileFromQ, requireElevated,
    links, ownLink, linkFor, linkView, clinic, clinics, callTenant, gather, tenantName, notify, notifyPatient, linkedPatientIds, audit, meExtras, termsVersion,
  };
  // Cho module phòng khám gọi (ctx.platform.services.patients). Các mô-đun patient_* thêm nhánh của mình (links, share...).
  pctx.services.patients = Object.assign(pctx.services.patients || {}, { otp: { send: otpSend, verify: otpVerify }, notify, notifyPatient, notifyHooks, linkedPatientIds, accountByPhone, accountByEmail, clinic });

  // ---------- Route: đăng nhập ----------
  pr.get('/api/patient/terms', pr.PUBLIC, () => ({ version: termsVersion(), title: 'Điều khoản sử dụng và xử lý dữ liệu cá nhân', text: String(LG('terms_text', DEFAULT_TERMS)) }));
  // Nhận mã đăng nhập: { id } | { email } | { phone }. SĐT -> SMS; email -> thư (mẫu otp_login).
  pr.post('/api/patient/auth/otp', pr.PUBLIC, (q) => {
    const id = identOf(q.body);
    const r = codeSend({ ...id, purpose: 'login', ip: q.ip });
    return { ...r, kind: id.kind, id_masked: maskIdent(id.kind, id.value) };
  });
  // Đăng nhập xong (mã hoặc mật khẩu): tạo phiên, ghi nhật ký, báo thiết bị mới.
  function finishLogin(q, a, created, via) {
    const dev = deviceName(q.ua);
    const known = !created && pdb.get('SELECT 1 FROM pa_sessions WHERE account_id = ? AND device = ?', a.id, dev);
    newSession(q, a.id);
    pdb.run('UPDATE pa_accounts SET last_login_at = ? WHERE id = ?', now(), a.id);
    audit(q, created ? 'signup' : 'login', { device: dev, via }, a.id);
    if (!created && !known) notifyAcct({ account_id: a.id, kind: 'security', title: 'Đăng nhập trên thiết bị mới', body: `Tài khoản vừa đăng nhập trên ${dev}. Nếu không phải bạn, hãy vào Tài khoản > Bảo mật và đăng xuất mọi thiết bị.` });
    const self = pdb.get("SELECT id FROM pa_profiles WHERE account_id = ? AND relation = 'self' AND deleted_at IS NULL", a.id);
    return { ok: true, new_account: created, need_onboarding: !self || a.terms_version !== termsVersion(), has_password: !!a.password_hash };
  }
  pr.post('/api/patient/auth/verify', pr.PUBLIC, (q) => {
    const id = identOf(q.body);
    const vk = 'verify:' + (ipBucket(q.ip) ?? '');
    if (ipRl.count(vk) >= 60) fail(429, 'Thao tác quá nhiều lần. Thử lại sau.');
    ipRl.note(vk);
    codeVerify({ ...id, purpose: 'login', code: q.body.code });
    let a = accountBy(id.kind, id.value), created = false;
    if (a && a.status === 'locked') fail(403, 'Tài khoản đang bị khóa. Liên hệ hỗ trợ.');
    const t = now();
    if (!a) {
      const sql = id.kind === 'email' ? 'INSERT INTO pa_accounts(email_hash, email_enc, email_verified_at, created_at) VALUES (?,?,?,?)' : 'INSERT INTO pa_accounts(phone_hash, phone_enc, phone_verified_at, created_at) VALUES (?,?,?,?)';
      const nid = pdb.run(sql, id.kind === 'email' ? emailHash(id.value) : phoneHash(id.value), PC.encrypt(id.value), t, t).id;
      a = pdb.get('SELECT * FROM pa_accounts WHERE id = ?', nid); created = true;
    } else pdb.run(`UPDATE pa_accounts SET ${id.kind}_verified_at = COALESCE(${id.kind}_verified_at, ?) WHERE id = ?`, t, a.id);
    return finishLogin(q, a, created, id.kind === 'email' ? 'email_code' : 'sms_code');
  });
  // Đăng nhập bằng mật khẩu: { id, password }. Luôn chạy kiểm mật khẩu (kể cả khi không có tài khoản), lời lỗi chung, khóa tạm khi sai nhiều.
  pr.post('/api/patient/auth/password', pr.PUBLIC, (q) => {
    const raw = String(q.body.id ?? q.body.email ?? q.body.phone ?? '').trim().slice(0, 254);
    const id = parseIdent(raw, true);
    const a = id ? accountBy(id.kind, id.value) : null;
    const usable = a && a.status === 'active' && a.password_hash ? a.password_hash : null;
    const ok = pwCheck('login:' + (id ? id.kind + ':' + id.value : 'bad:' + raw.toLowerCase()), q.body.password, usable, q.ip, a ? 'acc:' + a.id : null);
    if (!ok) fail(400, 'Sai thông tin đăng nhập', { field: 'password' });
    return finishLogin(q, a, false, 'password');
  });
  pr.post('/api/patient/auth/logout', 'patient', (q) => { pdb.run('DELETE FROM pa_sessions WHERE token_hash = ?', q.patient.token_hash); q.setCookie(''); return { ok: true }; });
  pr.post('/api/patient/auth/logout-all', 'patient', (q) => {
    const n = pdb.run('DELETE FROM pa_sessions WHERE account_id = ?', q.patient.id).changes;
    audit(q, 'logout_all', { sessions: n }); q.setCookie(''); return { ok: true, sessions: n };
  });
  pr.get('/api/patient/auth/sessions', 'patient', (q) => pdb.all('SELECT token_hash, created_at, last_seen, device, expires_at FROM pa_sessions WHERE account_id = ? AND expires_at > ? ORDER BY last_seen DESC', q.patient.id, now())
    .map(s => ({ id: s.token_hash.slice(0, 12), device: s.device, created_at: s.created_at, last_seen: s.last_seen, expires_at: s.expires_at, current: s.token_hash === q.patient.token_hash })));
  // Xác nhận lại trước việc nhạy cảm (bật chia sẻ, duyệt xem hồ sơ đầy đủ, xóa tài khoản, đổi SĐT / email...):
  // bằng mã gửi tới SĐT hoặc email của tài khoản (channel: 'phone' | 'email', mặc định SĐT nếu có), hoặc bằng mật khẩu.
  const elevChannel = (q) => {
    const ch = q.body.channel === 'email' || q.body.channel === 'phone' ? q.body.channel : (q.patient.phone ? 'phone' : 'email');
    const value = ch === 'phone' ? q.patient.phone : q.patient.email;
    if (!value) fail(400, ch === 'phone' ? 'Tài khoản chưa có số điện thoại' : 'Tài khoản chưa có email', { field: 'channel' });
    return { kind: ch, value };
  };
  pr.post('/api/patient/auth/elevate/otp', 'patient', (q) => {
    const c = elevChannel(q);
    return { ...codeSend({ ...c, purpose: 'elevate', ip: q.ip }), kind: c.kind, id_masked: maskIdent(c.kind, c.value) };
  });
  pr.post('/api/patient/auth/elevate', 'patient', (q) => {
    if (q.body.password !== undefined) {
      const stored = pdb.get('SELECT password_hash FROM pa_accounts WHERE id = ?', q.patient.id)?.password_hash;
      if (!pwCheck('acc:' + q.patient.id, q.body.password, stored, q.ip)) fail(400, 'Mật khẩu không đúng', { field: 'password' });
    } else codeVerify({ ...elevChannel(q), purpose: 'elevate', code: q.body.code });
    const until = later(ELEVATE_MIN * 60e3);
    pdb.run('UPDATE pa_sessions SET elevated_until = ? WHERE token_hash = ?', until, q.patient.token_hash);
    audit(q, 'elevate', { via: q.body.password !== undefined ? 'password' : 'code' }); return { ok: true, elevated_until: until };
  });

  // ---------- Route: bảo mật tài khoản (mật khẩu, SĐT, email) ----------
  // Cho phép khi đã xác nhận lại, hoặc (việc "thêm lần đầu") khi phiên mới đăng nhập trong FRESH_MIN phút.
  const fresh = (q) => Date.now() - Date.parse(q.patient.session_started) < FRESH_MIN * 60e3;
  const needSure = (q, firstTime) => { if (!(q.patient.elevated || (firstTime && fresh(q)))) fail(403, 'Việc này cần xác nhận lại bằng mã xác thực hoặc mật khẩu', { need_elevation: true }); };
  const KIND_LABEL = { phone: 'số điện thoại', email: 'email' };
  const otherSessionsOut = (q) => pdb.run('DELETE FROM pa_sessions WHERE account_id = ? AND token_hash <> ?', q.patient.id, q.patient.token_hash).changes;
  // Đặt / đổi mật khẩu. Đã có mật khẩu: cần old_password đúng hoặc phiên đã xác nhận lại. Chưa có: cần xác nhận lại hoặc phiên mới đăng nhập.
  pr.post('/api/patient/account/password', 'patient', (q) => {
    const a = pdb.get('SELECT password_hash FROM pa_accounts WHERE id = ?', q.patient.id), had = !!a.password_hash;
    const pw = checkNewPassword(q.body.new_password, { phone: q.patient.phone, email: q.patient.email });
    if (had && q.body.old_password !== undefined) { if (!pwCheck('acc:' + q.patient.id, q.body.old_password, a.password_hash, q.ip)) fail(400, 'Mật khẩu hiện tại không đúng', { field: 'old_password' }); }
    else needSure(q, !had);
    pdb.run('UPDATE pa_accounts SET password_hash = ?, password_set_at = ? WHERE id = ?', C.hashPassword(pw), now(), q.patient.id);
    const out = had ? otherSessionsOut(q) : 0;
    audit(q, had ? 'password_change' : 'password_set', { sessions_out: out });
    notifyAcct({ account_id: q.patient.id, kind: 'security', title: had ? 'Đã đổi mật khẩu' : 'Đã đặt mật khẩu', body: 'Nếu không phải bạn, hãy đăng nhập bằng mã và đổi lại mật khẩu, rồi đăng xuất mọi thiết bị.' });
    securityMail(q.patient.email, had ? 'đổi mật khẩu' : 'đặt mật khẩu');
    return { ok: true, has_password: true, sessions_out: out };
  });
  pr.post('/api/patient/account/password/remove', 'patient', (q) => {
    const a = pdb.get('SELECT password_hash FROM pa_accounts WHERE id = ?', q.patient.id);
    if (!a.password_hash) fail(409, 'Tài khoản chưa đặt mật khẩu');
    if (q.body.password !== undefined) { if (!pwCheck('acc:' + q.patient.id, q.body.password, a.password_hash, q.ip)) fail(400, 'Mật khẩu không đúng', { field: 'password' }); }
    else needSure(q, false);
    pdb.run('UPDATE pa_accounts SET password_hash = NULL, password_set_at = NULL WHERE id = ?', q.patient.id);
    const out = otherSessionsOut(q);
    audit(q, 'password_remove', { sessions_out: out });
    notifyAcct({ account_id: q.patient.id, kind: 'security', title: 'Đã bỏ mật khẩu', body: 'Từ giờ bạn đăng nhập bằng mã gửi tới số điện thoại hoặc email.' });
    securityMail(q.patient.email, 'bỏ mật khẩu');
    return { ok: true, has_password: false, sessions_out: out };
  });
  // Thêm / đổi SĐT hoặc email: mã gửi tới địa chỉ MỚI. Đã thuộc tài khoản khác thì 409 (lời chung, không nói của ai).
  const contactTarget = (q) => {
    const kind = q.body.kind;
    if (kind !== 'phone' && kind !== 'email') fail(400, 'kind phải là phone hoặc email', { field: 'kind' });
    const id = parseIdent(kind === 'email' ? q.body.value ?? q.body.email : q.body.value ?? q.body.phone);
    if (id.kind !== kind) fail(400, kind === 'email' ? 'Email không hợp lệ' : 'Số điện thoại di động không hợp lệ', { field: 'value' });
    needSure(q, !(kind === 'phone' ? q.patient.phone : q.patient.email));
    if ((kind === 'phone' ? q.patient.phone : q.patient.email) === id.value) fail(400, `Đây đang là ${KIND_LABEL[kind]} của tài khoản này`, { field: 'value' });
    return id;
  };
  // Lời chung: không nói định danh thuộc ai. Chỉ báo SAU KHI mã đúng (kẻ dò không có mã, nên không dò được định danh nào đã có tài khoản).
  const contactTaken = (kind) => fail(409, `Không dùng được ${KIND_LABEL[kind]} này cho tài khoản của bạn. Nếu đây là tài khoản cũ của bạn, hãy đăng nhập bằng nó.`, { field: 'value' });
  // Giới hạn gửi mã thêm / đổi định danh: theo tài khoản 5 mã / giờ và 10 mã / ngày; theo dải IP gộp 15 mã / giờ (lượt nào cũng tính, kể cả định danh đã có chủ).
  const ctcRl = rateLimiter({ windowMs: 3600e3 }), ctcDayRl = rateLimiter({ windowMs: 864e5 }), ctcIpRl = rateLimiter({ windowMs: 3600e3 });
  pr.post('/api/patient/account/contact/otp', 'patient', (q) => {
    const id = contactTarget(q), ak = 'ctc:' + q.patient.id, ik = 'ctc:' + (ipBucket(q.ip) ?? '');
    if (ctcRl.count(ak) >= 5 || ctcDayRl.count(ak) >= 10 || ctcIpRl.count(ik) >= 15) fail(429, 'Đã gửi quá nhiều mã. Thử lại sau.');
    ctcRl.note(ak); ctcDayRl.note(ak); ctcIpRl.note(ik);
    // định danh đã thuộc tài khoản khác đi đúng đường gửi mã như định danh trống (cùng phản hồi, cùng bộ đếm)
    return { ...codeSend({ ...id, purpose: 'contact', ip: q.ip }), kind: id.kind, id_masked: maskIdent(id.kind, id.value) };
  });
  pr.post('/api/patient/account/contact/verify', 'patient', (q) => {
    const id = contactTarget(q);
    codeVerify({ ...id, purpose: 'contact', code: q.body.code });
    const other = accountBy(id.kind, id.value);
    if (other && other.id !== q.patient.id) contactTaken(id.kind);
    const had = !!(id.kind === 'phone' ? q.patient.phone : q.patient.email), t = now();
    try {
      pdb.run(`UPDATE pa_accounts SET ${id.kind}_hash = ?, ${id.kind}_enc = ?, ${id.kind}_verified_at = ? WHERE id = ?`, id.kind === 'email' ? emailHash(id.value) : phoneHash(id.value), PC.encrypt(id.value), t, q.patient.id);
    } catch (e) { if (/UNIQUE/i.test(String(e.message))) contactTaken(id.kind); throw e; }
    const out = had ? otherSessionsOut(q) : 0;
    audit(q, had ? 'contact_change' : 'contact_add', { kind: id.kind, sessions_out: out });
    notifyAcct({ account_id: q.patient.id, kind: 'security', title: `Đã ${had ? 'đổi' : 'thêm'} ${KIND_LABEL[id.kind]} đăng nhập`, body: 'Nếu không phải bạn, hãy đổi mật khẩu và đăng xuất mọi thiết bị.' });
    // thư báo tới email đã xác minh: đổi email thì tới email CŨ; thêm email lần đầu thì chưa có email cũ nên tới chính email vừa xác minh
    securityMail(id.kind === 'email' && !had ? id.value : q.patient.email, `${had ? 'đổi' : 'thêm'} ${KIND_LABEL[id.kind]}`);
    return { ok: true, kind: id.kind, id_masked: maskIdent(id.kind, id.value), sessions_out: out };
  });
  pr.post('/api/patient/account/contact/remove', 'patient', (q) => {
    const kind = q.body.kind;
    if (kind !== 'phone' && kind !== 'email') fail(400, 'kind phải là phone hoặc email', { field: 'kind' });
    needSure(q, false);
    const other = kind === 'phone' ? q.patient.email : q.patient.phone;
    if (!(kind === 'phone' ? q.patient.phone : q.patient.email)) fail(409, `Tài khoản chưa có ${KIND_LABEL[kind]}`);
    if (!other) fail(409, 'Không bỏ được: tài khoản cần có ít nhất một số điện thoại hoặc email để đăng nhập.');
    pdb.run(`UPDATE pa_accounts SET ${kind}_hash = NULL, ${kind}_enc = NULL, ${kind}_verified_at = NULL WHERE id = ?`, q.patient.id);
    const out = otherSessionsOut(q);
    audit(q, 'contact_remove', { kind, sessions_out: out });
    notifyAcct({ account_id: q.patient.id, kind: 'security', title: `Đã bỏ ${KIND_LABEL[kind]} đăng nhập` });
    securityMail(q.patient.email, `bỏ ${KIND_LABEL[kind]}`);
    return { ok: true, sessions_out: out };
  });

  // ---------- Route: thông tin tài khoản, hoàn tất đăng ký ----------
  pr.get('/api/patient/me', 'patient', (q) => {
    const a = pdb.get('SELECT * FROM pa_accounts WHERE id = ?', q.patient.id);
    const out = {
      account: { id: a.id, phone_masked: q.patient.phone ? maskPhone(q.patient.phone) : null, email_masked: q.patient.email ? EL.maskEmail(q.patient.email) : null,
        has_password: !!a.password_hash, phone_verified: !!a.phone_verified_at, email_verified: !!a.email_verified_at, password_set_at: a.password_set_at ?? null, created_at: a.created_at, terms_version: a.terms_version, terms_at: a.terms_at },
      terms_version: termsVersion(), need_onboarding: !q.patient.onboarded, elevated: q.patient.elevated, elevated_until: q.patient.elevated_until,
      self_profile_id: q.patient.self_profile_id, profiles: profilesOf(a.id), relations: RELATIONS,
      unread_notifications: pdb.get('SELECT COUNT(*) n FROM pa_notifications WHERE account_id = ? AND read_at IS NULL', a.id).n,
      links: links({ accountId: a.id }),
    };
    for (const fn of meExtras) { try { Object.assign(out, fn(q) || {}); } catch { /* phần mở rộng lỗi không làm hỏng /me */ } }
    return out;
  });
  pr.post('/api/patient/onboard', 'patient', (q) => {
    const b = q.body;
    if (b.accept_terms !== true) fail(400, 'Cần đồng ý Điều khoản sử dụng và xử lý dữ liệu cá nhân', { field: 'accept_terms' });
    if (String(b.terms_version ?? '') !== termsVersion()) fail(409, 'Điều khoản vừa được cập nhật, vui lòng đọc lại', { terms_version: termsVersion() });
    const selfRow = pdb.get("SELECT * FROM pa_profiles WHERE account_id = ? AND relation = 'self' AND deleted_at IS NULL", q.patient.id);
    if (!selfRow || b.full_name !== undefined) {
      const o = checkPerson(b, !!selfRow);
      if (selfRow) pdb.run('UPDATE pa_profiles SET full_name_enc = COALESCE(?, full_name_enc), dob_enc = COALESCE(?, dob_enc), gender = COALESCE(?, gender), updated_at = ? WHERE id = ?',
        o.full_name ? PC.encrypt(o.full_name) : null, o.dob ? PC.encrypt(o.dob) : null, o.gender ?? null, now(), selfRow.id);
      else pdb.run("INSERT INTO pa_profiles(account_id, relation, full_name_enc, dob_enc, gender, created_at) VALUES (?, 'self', ?, ?, ?, ?)", q.patient.id, PC.encrypt(o.full_name), PC.encrypt(o.dob), o.gender, now());
    }
    pdb.run('UPDATE pa_accounts SET terms_version = ?, terms_at = ? WHERE id = ?', termsVersion(), now(), q.patient.id);
    audit(q, 'onboard', { terms_version: termsVersion() });
    return { ok: true, profiles: profilesOf(q.patient.id) };
  });

  // ---------- Route: hồ sơ người (bản thân, người nhà) ----------
  pr.get('/api/patient/profiles', 'patient', (q) => profilesOf(q.patient.id).map(p => ({ ...p, links: links({ profileId: p.id }).length })));
  pr.post('/api/patient/profiles', 'patient', (q) => {
    const b = q.body;
    if (!RELATIONS[b.relation] || b.relation === 'self') fail(400, 'Quan hệ không hợp lệ', { field: 'relation' });
    if (b.confirm_guardian !== true) fail(400, 'Cần xác nhận bạn là cha mẹ, người giám hộ hoặc được người này đồng ý', { field: 'confirm_guardian' });
    const o = checkPerson(b);
    if (pdb.get('SELECT COUNT(*) n FROM pa_profiles WHERE account_id = ? AND deleted_at IS NULL', q.patient.id).n >= MAX_PROFILES) fail(409, `Tối đa ${MAX_PROFILES} hồ sơ mỗi tài khoản`);
    const id = pdb.run('INSERT INTO pa_profiles(account_id, relation, full_name_enc, dob_enc, gender, created_at) VALUES (?,?,?,?,?,?)', q.patient.id, b.relation, PC.encrypt(o.full_name), PC.encrypt(o.dob), o.gender, now()).id;
    audit(q, 'profile_add', { profile_id: id, relation: b.relation });
    return profile(id);
  });
  pr.put('/api/patient/profiles/:id', 'patient', (q) => {
    const p = ownProfile(q, q.params.id), o = checkPerson(q.body, true);
    if (q.body.relation !== undefined && !p.is_self) { if (!RELATIONS[q.body.relation] || q.body.relation === 'self') fail(400, 'Quan hệ không hợp lệ', { field: 'relation' }); o.relation = q.body.relation; }
    pdb.run('UPDATE pa_profiles SET full_name_enc = COALESCE(?, full_name_enc), dob_enc = COALESCE(?, dob_enc), gender = COALESCE(?, gender), relation = COALESCE(?, relation), updated_at = ? WHERE id = ?',
      o.full_name ? PC.encrypt(o.full_name) : null, o.dob ? PC.encrypt(o.dob) : null, o.gender ?? null, o.relation ?? null, now(), p.id);
    audit(q, 'profile_update', { profile_id: p.id, fields: Object.keys(o) });
    return profile(p.id);
  });
  pr.post('/api/patient/profiles/:id/delete', 'patient', (q) => {
    const p = ownProfile(q, q.params.id);
    if (p.is_self) fail(409, 'Không xóa được hồ sơ bản thân. Muốn ngừng dùng app, hãy xóa tài khoản.');
    if (links({ profileId: p.id }).length) fail(409, 'Hồ sơ còn liên kết với phòng khám. Hủy liên kết trước.');
    pdb.run('UPDATE pa_profiles SET deleted_at = ? WHERE id = ?', now(), p.id);
    audit(q, 'profile_delete', { profile_id: p.id }); return { ok: true };
  });

  // ---------- Route: tin khuyến mãi (người bệnh tự ngừng nhận) ----------
  // Dịch vụ phòng khám (modules/crm.js): s.crm.patientMarketing({ patientId }) -> { consent }, s.crm.patientOptout({ patientId, source }) -> { ok, cancelled }.
  // Phòng khám không có CRM (thiếu dịch vụ) thì bỏ qua. Bật lại tin khuyến mãi chỉ làm được ở phòng khám (cần đồng ý có ghi nhận tại quầy).
  const linkedClinics = (accountId) => { const m = new Map(); for (const l of links({ accountId })) { if (!m.has(l.tenant_code)) m.set(l.tenant_code, []); m.get(l.tenant_code).push(l); } return m; };
  pr.get('/api/patient/marketing', 'patient', (q) => {
    const items = [];
    for (const [code, ls] of linkedClinics(q.patient.id)) {
      let seen = false, consent = false;
      try {
        for (const l of ls) {
          const r = callTenant(code, (s) => (s.crm?.patientMarketing ? s.crm.patientMarketing({ patientId: l.patient_id }) : null));
          if (r) { seen = true; if (r.consent) consent = true; }
        }
      } catch { continue; }   // phòng khám tắt app / lỗi: không liệt kê
      if (seen) items.push({ tenant_code: code, tenant_name: tenantName(code), consent });
    }
    return { items };
  });
  pr.post('/api/patient/marketing/optout', 'patient', (q) => {
    const code = String(q.body.tenant_code ?? '').trim().toUpperCase();
    const ls = linkedClinics(q.patient.id).get(code);
    if (!code || !ls) fail(404, 'Bạn chưa liên kết với phòng khám này', { field: 'tenant_code' });
    let profiles = 0, cancelled = 0;
    for (const l of ls) {
      const r = callTenant(code, (s) => (s.crm?.patientOptout ? s.crm.patientOptout({ patientId: l.patient_id, source: 'patient_app' }) : null), { write: true });
      if (r) { profiles++; cancelled += Number(r.cancelled) || 0; }
    }
    audit(q, 'marketing_optout', { profiles, cancelled }, q.patient.id, code);
    return { ok: true, tenant_code: code, profiles, cancelled };
  });

  // ---------- Route: hộp thư trong app ----------
  pr.get('/api/patient/notifications', 'patient', (q) => {
    const rows = pdb.all(`SELECT * FROM pa_notifications WHERE account_id = ? AND (? = 0 OR read_at IS NULL) ORDER BY id DESC LIMIT 100`, q.patient.id, q.query.unread === '1' ? 1 : 0);
    return { unread: pdb.get('SELECT COUNT(*) n FROM pa_notifications WHERE account_id = ? AND read_at IS NULL', q.patient.id).n,
      items: rows.map(n => ({ id: n.id, at: n.at, kind: n.kind, title: dec(n.title_enc), body: dec(n.body_enc), profile_id: n.profile_id, tenant_code: n.tenant_code, tenant_name: n.tenant_code ? tenantName(n.tenant_code) : null, ref: n.ref, read: !!n.read_at })) };
  });
  pr.post('/api/patient/notifications/read', 'patient', (q) => {
    const ids = Array.isArray(q.body.ids) ? q.body.ids.map(Number).filter(Boolean).slice(0, 200) : null;
    const n = ids ? pdb.run(`UPDATE pa_notifications SET read_at = ? WHERE account_id = ? AND read_at IS NULL AND id IN (${ids.map(() => '?').join(',') || 'NULL'})`, now(), q.patient.id, ...ids).changes
      : pdb.run('UPDATE pa_notifications SET read_at = ? WHERE account_id = ? AND read_at IS NULL', now(), q.patient.id).changes;
    return { ok: true, marked: n };
  });
}

module.exports = { name: 'patient', migrate, routes, PHONE_RE, RELATIONS };
