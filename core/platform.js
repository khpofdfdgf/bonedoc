// Nền tảng nhiều phòng khám.
//
// - data/platform.db: admin hệ thống, gói cước, danh sách phòng khám (khóa dữ liệu đã bọc), nhật ký nền tảng.
// - data/tenants/<MÃ>/clinic.db: CSDL riêng của từng phòng khám. Phòng khám cũ data/clinic.db thành PK001.
// - Mỗi phòng khám chạy một ứng dụng core/app.js riêng (module nạp riêng, khóa mã hóa riêng).
// - Định tuyến: /api/platform/* -> cổng admin hệ thống; /api/* -> phòng khám theo cookie phiên (MÃ.token),
//   tham số ?clinic=MÃ hoặc header X-Clinic; còn lại -> tệp tĩnh (giao diện React web/dist, /platform -> platform.html).
// - Admin hệ thống KHÔNG đọc dữ liệu bệnh nhân: API nền tảng chỉ trả thông tin phòng khám, gói, số lượng tài khoản.
//
// MÔ-ĐUN NỀN TẢNG (platform/modules/*.js): { name, migrate(pdb, pctx), routes(pr, pctx) } với pr.get/post/put/del(path, roles, fn, opts)
// roles: 'sysadmin' (mọi admin hệ thống) hoặc PUBLIC. pctx: { pdb, fail, tenants, C, T, QR, plans, log }.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const C = require('./crypto');
const T = require('./totp');
const QR = require('./qr');
const { createApp, serveStatic, clientIp, rateLimiter, SEC, PROD, HttpError, PUBLIC, WEB_DIST, STAFF_PATH } = require('./app');
const { createSite } = require('./site-html');
const { createPlatformSessions } = require('./platform-sessions');
const { describeUa } = require('./device');
const runtime = require('./runtime');
const { createEdge } = require('./ratelimit');
const { acquire: lockFile } = require('./lock');

const SESSION_HOURS = 8, IDLE_MIN = Number(process.env.PLATFORM_IDLE_MINUTES || 30);
// Đường dẫn gọn -> tệp HTML của bản dựng: /platform (cổng admin hệ thống), /app (app bệnh nhân).
// /m: app nhân viên trên điện thoại (theo vai trò: KTV, bác sĩ, điều dưỡng, dược sĩ, tiếp tân, chủ/quản lý).
// Gốc / là trang giới thiệu phần mềm (core/site-html.js); phần mềm nhân viên trên máy tính ở /quan-ly (STAFF_PATH).
const STATIC_ALIAS = { '/platform': '/platform.html', '/ide': '/ide.html', '/ide/': '/ide.html', '/app': '/patient.html', '/app/': '/patient.html', '/m/': '/staff.html', [STAFF_PATH]: '/index.html' };
// /m -> /m/: phạm vi service worker của app nhân viên là /m/ (phạm vi /m sẽ chứa cả /modules/*, /me... vì phạm vi so theo tiền tố chuỗi).
const REDIRECT = { '/m': '/m/', [STAFF_PATH + '/']: STAFF_PATH, '/dang-nhap': STAFF_PATH };
const CODE_RE = /^[A-Z0-9]{3,12}$/;
// Tính năng theo gói. Hóa đơn điện tử có ở MỌI gói: bán dịch vụ phải xuất hóa đơn điện tử theo quy định.
const DEFAULT_PLANS = [
  { code: 'trial', name: 'Dùng thử 30 ngày', price_month: 0, price_year: 0, max_regions: 1, max_users: 10, max_partners: 2, max_kiosk_code_kb: 1024, sort: 0, features: ['einvoice', 'crm', 'delivery', 'reports', 'patient_app'] },
  { code: 'basic', name: 'Cơ bản', price_month: 790000, price_year: 7900000, max_regions: 1, max_users: 10, max_partners: 2, max_kiosk_code_kb: 512, sort: 1, features: ['einvoice'] },
  { code: 'standard', name: 'Chuẩn', price_month: 1990000, price_year: 19900000, max_regions: 3, max_users: 30, max_partners: 10, max_kiosk_code_kb: 1024, sort: 2, features: ['einvoice', 'crm', 'delivery', 'reports', 'patient_app'] },
  { code: 'pro', name: 'Chuyên nghiệp', price_month: 4990000, price_year: 49900000, max_regions: 10, max_users: 100, max_partners: null, max_kiosk_code_kb: null, sort: 3, features: ['einvoice', 'crm', 'delivery', 'reports', 'region_links', 'partner_sales', 'api', 'patient_app'] },
];
const FEATURES = { einvoice: 'Hóa đơn điện tử', crm: 'Khách hàng (CRM)', delivery: 'Giao thuốc', reports: 'Báo cáo quản trị', region_links: 'Liên khu vực', partner_sales: 'Cổng đối tác mua thuốc', api: 'API tích hợp',
  patient_app: 'App bệnh nhân & Zalo' };
// Tính năng thêm sau khi gói đã có trong CSDL: thêm một lần vào các gói mặc định (admin hệ thống vẫn bỏ được sau đó).
const FEATURE_MIGRATIONS = [{ key: 'feature_patient_app_v1', feature: 'patient_app', plans: ['trial', 'standard', 'pro'] }];
const STATUSES = { trial: 'Dùng thử', active: 'Đang hoạt động', grace: 'Ân hạn thanh toán', restricted: 'Hạn chế (quá hạn)', read_only: 'Chỉ đọc (quá hạn)', suspended: 'Tạm khóa', closed: 'Đã chấm dứt' };
// Vai trò tài khoản cổng quản trị nền tảng. super: toàn quyền (thêm / khóa tài khoản quản trị, khôi phục khóa, cấu hình cổng gửi tin).
// manager: quản lý phòng khám, gói cước, thuê bao, bài viết... (route có ro.super trả 403).
const ADMIN_ROLES = { super: 'Toàn quyền', manager: 'Quản lý' };
const PLAN_CODE_RE = /^[a-z0-9][a-z0-9_-]{1,19}$/;

function openPlatformDb(file) {
  const raw = new DatabaseSync(file);
  raw.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000; PRAGMA secure_delete = ON;');
  const db = {
    raw, exec: (s) => raw.exec(s),
    all: (s, ...p) => raw.prepare(s).all(...p), get: (s, ...p) => raw.prepare(s).get(...p),
    run: (s, ...p) => { const r = raw.prepare(s).run(...p); return { changes: Number(r.changes), id: Number(r.lastInsertRowid) }; },
    tx(fn) { raw.exec('BEGIN IMMEDIATE'); try { const r = fn(); raw.exec('COMMIT'); return r; } catch (e) { raw.exec('ROLLBACK'); throw e; } },
    hasColumn: (t, c) => raw.prepare(`PRAGMA table_info(${t})`).all().some(x => x.name === c),
  };
  db.exec(`
  CREATE TABLE IF NOT EXISTS platform_admins(
    id INTEGER PRIMARY KEY, username TEXT UNIQUE NOT NULL, full_name TEXT NOT NULL, password_hash TEXT NOT NULL, email TEXT,
    role TEXT NOT NULL DEFAULT 'super', totp_secret_enc TEXT, totp_enabled INTEGER DEFAULT 0, totp_last_step INTEGER, backup_codes TEXT,
    active INTEGER DEFAULT 1, must_change_password INTEGER DEFAULT 1, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
  CREATE TABLE IF NOT EXISTS platform_sessions(
    token_hash TEXT PRIMARY KEY, admin_id INTEGER NOT NULL REFERENCES platform_admins(id),
    created_at TEXT DEFAULT CURRENT_TIMESTAMP, expires_at TEXT NOT NULL, last_seen TEXT, ip TEXT);
  CREATE TABLE IF NOT EXISTS plans(
    code TEXT PRIMARY KEY, name TEXT NOT NULL, price_month INTEGER NOT NULL DEFAULT 0, price_year INTEGER NOT NULL DEFAULT 0,
    max_regions INTEGER, max_users INTEGER, max_partners INTEGER, max_kiosk_code_kb INTEGER, features TEXT NOT NULL DEFAULT '[]', active INTEGER DEFAULT 1, sort INTEGER DEFAULT 0);
  CREATE TABLE IF NOT EXISTS tenants(
    id INTEGER PRIMARY KEY, code TEXT UNIQUE NOT NULL, name TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'trial',
    plan_code TEXT NOT NULL REFERENCES plans(code), db_path TEXT NOT NULL, dek_wrapped TEXT NOT NULL,
    extra_regions INTEGER DEFAULT 0, extra_users INTEGER DEFAULT 0, extra_partners INTEGER DEFAULT 0, extra_kiosk_code_kb INTEGER DEFAULT 0,
    tax_code TEXT, address TEXT, contact_name TEXT, contact_phone TEXT, contact_email TEXT,
    trial_ends_at TEXT, period_end TEXT, note TEXT, created_by INTEGER, created_at TEXT DEFAULT CURRENT_TIMESTAMP, closed_at TEXT);
  -- Nhật ký nền tảng: chỉ thêm.
  CREATE TABLE IF NOT EXISTS platform_audit(
    id INTEGER PRIMARY KEY, at TEXT DEFAULT CURRENT_TIMESTAMP, admin_id INTEGER, username TEXT, ip TEXT,
    action TEXT NOT NULL, tenant_code TEXT, detail TEXT);
  CREATE TRIGGER IF NOT EXISTS paudit_no_update BEFORE UPDATE ON platform_audit BEGIN SELECT RAISE(ABORT, 'platform_audit is append-only'); END;
  CREATE TRIGGER IF NOT EXISTS paudit_no_delete BEFORE DELETE ON platform_audit BEGIN SELECT RAISE(ABORT, 'platform_audit is append-only'); END;
  -- Quyền hỗ trợ: chủ phòng khám cho admin hệ thống vào phần cấu hình trong thời gian giới hạn.
  CREATE TABLE IF NOT EXISTS support_grants(
    id INTEGER PRIMARY KEY, tenant_code TEXT NOT NULL, granted_by INTEGER NOT NULL, scope TEXT NOT NULL DEFAULT 'config',
    reason TEXT, expires_at TEXT NOT NULL, revoked_at TEXT, used_by INTEGER, used_at TEXT, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
  `);
  db.exec('CREATE TABLE IF NOT EXISTS platform_meta(key TEXT PRIMARY KEY, value TEXT, at TEXT DEFAULT CURRENT_TIMESTAMP)');
  if (!db.hasColumn('plans', 'max_kiosk_code_kb')) {
    db.exec('ALTER TABLE plans ADD COLUMN max_kiosk_code_kb INTEGER');
    for (const p of DEFAULT_PLANS) {
      db.run('UPDATE plans SET max_kiosk_code_kb = ? WHERE code = ?', p.max_kiosk_code_kb ?? null, p.code);
    }
  }
  if (!db.hasColumn('tenants', 'extra_kiosk_code_kb')) {
    db.exec('ALTER TABLE tenants ADD COLUMN extra_kiosk_code_kb INTEGER DEFAULT 0');
  }
  const fresh = !db.get('SELECT 1 FROM plans LIMIT 1');
  for (const p of DEFAULT_PLANS) db.run('INSERT OR IGNORE INTO plans(code, name, price_month, price_year, max_regions, max_users, max_partners, max_kiosk_code_kb, features, sort) VALUES (?,?,?,?,?,?,?,?,?,?)',
    p.code, p.name, p.price_month, p.price_year, p.max_regions, p.max_users, p.max_partners, p.max_kiosk_code_kb ?? null, JSON.stringify(p.features), p.sort);
  for (const m of FEATURE_MIGRATIONS) {
    if (db.get('SELECT 1 FROM platform_meta WHERE key = ?', m.key)) continue;
    if (!fresh) for (const code of m.plans) {
      const row = db.get('SELECT features FROM plans WHERE code = ?', code);
      if (!row) continue;
      const f = JSON.parse(row.features || '[]');
      if (!f.includes(m.feature)) db.run('UPDATE plans SET features = ? WHERE code = ?', JSON.stringify([...f, m.feature]), code);
    }
    db.run('INSERT INTO platform_meta(key, value) VALUES (?, ?)', m.key, JSON.stringify(m.plans));
  }
  return db;
}

function createPlatform({ dataDir, publicDir = path.join(__dirname, '..', 'public'), webDir = WEB_DIST, modulesDir, platformModulesDir = path.join(__dirname, '..', 'platform', 'modules'), assetlinksFile = path.join(__dirname, '..', 'config', 'android-assetlinks.json'), log = console.log } = {}) {
  if (!dataDir) throw new Error('createPlatform: thiếu dataDir');
  const staticDirs = [webDir, publicDir].filter(Boolean);
  fs.mkdirSync(path.join(dataDir, 'tenants'), { recursive: true });
  // Nhiều tiến trình khởi động cùng lúc: khóa tệp để migration của platform.db và mô-đun nền tảng chạy lần lượt (nhả ở cuối phần nạp mô-đun).
  runtime.initShared(dataDir, C.defaultKey());
  const releaseInit = runtime.shared ? lockFile(path.join(dataDir, '.init.lock')) : () => {};
  const pdb = openPlatformDb(path.join(dataDir, 'platform.db'));
  // Khóa chủ phải khớp dữ liệu đã có. Tệp khóa bị xóa (hoặc thư mục nhà đổi) thì máy tự tạo khóa MỚI và không mở được dữ liệu cũ:
  // DỪNG ngay, trước khi mô-đun nào ghi gì bằng khóa sai. Không xóa hay sửa dữ liệu.
  // Chỉ lấy khóa bọc thật ('w1.'): phòng khám đã đóng có dek_wrapped = 'destroyed:...' (khóa đã hủy), không dùng để kiểm.
  const probe = pdb.get("SELECT code, dek_wrapped FROM tenants WHERE dek_wrapped LIKE 'w1.%' ORDER BY rowid LIMIT 1");
  if (probe) {
    try { C.unwrapKey(probe.dek_wrapped); }
    catch {
      // Có mã khôi phục (platform/modules/keyrecovery.js) thì chỉ cách cấp lại đúng khóa cũ.
      let hint = '';
      try {
        if (pdb.get("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'key_escrow'") && pdb.get('SELECT 1 FROM key_escrow WHERE id = 1'))
          hint = ' Máy này CÓ mã khôi phục: dừng máy chủ, chạy "node scripts/recover-key.js" rồi nhập mã khôi phục để cấp lại đúng khóa cũ.';
      } catch { /* bỏ qua */ }
      throw new Error(`Khóa chủ không khớp dữ liệu ở ${dataDir}: không mở được khóa dữ liệu của phòng khám ${probe.code}. `
        + `Khóa đang dùng: ${C.keySource()}. Tệp khóa cũ có thể đã bị xóa hoặc thay (xem cả Thùng rác). Khôi phục tệp khóa cũ, `
        + 'hoặc đặt CLINIC_KEY / CLINIC_KEY_FILE đúng, rồi chạy lại. Dữ liệu chưa bị đổi.' + hint);
    }
  }
  const fail = (s, m, extra) => { throw new HttpError(s, m, extra); };
  const paudit = (admin, ip, action, tenantCode, detail) => pdb.run('INSERT INTO platform_audit(admin_id, username, ip, action, tenant_code, detail) VALUES (?,?,?,?,?,?)',
    admin?.id ?? null, admin?.username ?? null, ip ?? null, action, tenantCode ?? null, detail == null ? null : JSON.stringify(detail));
  const passwordOk = (pw) => typeof pw === 'string' && pw.length >= 10 && pw.length <= 200 && /[a-z]/i.test(pw) && /\d/.test(pw);
  const tempPassword = () => { let p; do p = C.randomToken().replace(/[-_]/g, '').slice(0, 14); while (!/[a-z]/i.test(p) || !/\d/.test(p) || p.length < 14); return p; };
  // Dịch vụ nền tảng cho phòng khám gọi lúc xử lý yêu cầu (ctx.platform.services trong module phòng khám), vd.
  //   pservices.patients.links.fromBooking(...)  (mô-đun nền tảng patient_link đăng ký)
  // Mô-đun nền tảng điền vào lúc nạp; phòng khám chỉ gọi lúc chạy, luôn dùng ?. vì mô-đun có thể chưa có.
  const pservices = {};
  // Nhóm phiên ngoài admin hệ thống: realms.patient = { cookie, maxAgeSec, resolve(tokenHash, info) -> người dùng | null, guard(người dùng, path) -> null | { status, body } }
  // Route nền tảng có đường dẫn /api/patient/* thuộc nhóm 'patient' (cookie riêng, không dùng phiên admin hệ thống).
  const realms = {};
  // Bộ mã hóa gắn cố định với KHÓA CHỦ: dữ liệu ở platform.db (tài khoản bệnh nhân...) luôn mã hóa bằng khóa này,
  // kể cả khi hàm được gọi từ trong ngữ cảnh một phòng khám (lúc đó C.encrypt dùng khóa của phòng khám, KHÔNG dùng được).
  const PC = C.forKey(C.defaultKey());

  // ---------- Gói và thông tin phòng khám ----------
  const planOf = (code) => { const p = pdb.get('SELECT * FROM plans WHERE code = ?', code); return p && { ...p, features: JSON.parse(p.features || '[]') }; };
  const infoOf = (row) => {
    const p = planOf(row.plan_code) || { features: [], name: row.plan_code };
    const lim = (base, extra) => (base == null ? null : base + (extra || 0));
    return { code: row.code, name: row.name, status: row.status, plan_code: row.plan_code, plan_name: p.name, features: p.features,
      limits: { regions: lim(p.max_regions, row.extra_regions), users: lim(p.max_users, row.extra_users), partners: lim(p.max_partners, row.extra_partners), kiosk_code_kb: lim(p.max_kiosk_code_kb, row.extra_kiosk_code_kb) },
      trial_ends_at: row.trial_ends_at, period_end: row.period_end,
      // Đã chấp nhận Thỏa thuận xử lý dữ liệu chưa (mô-đun billing đăng ký tenants.dpaAccepted); không có mô-đun thì coi như đã chấp nhận.
      dpaAccepted: () => (typeof tenants?.dpaAccepted === 'function' ? tenants.dpaAccepted(row.code) : true) };
  };
  const cache = new Map();   // code -> { app, info, key }
  const rowOf = (code) => pdb.get('SELECT * FROM tenants WHERE code = ?', String(code || '').toUpperCase());
  const dbPathOf = (row) => path.resolve(dataDir, row.db_path);
  function open(code) {
    const row = rowOf(code);
    if (!row || row.status === 'closed') return null;
    let e = cache.get(row.code);
    if (e) { Object.assign(e.info, infoOf(row)); return e; }
    const key = C.unwrapKey(row.dek_wrapped), info = infoOf(row);
    // Nhiều tiến trình cùng mở một phòng khám lần đầu: khóa tệp để migration (ALTER TABLE ADD COLUMN...) chạy lần lượt.
    const mk = () => createApp({ dbFile: dbPathOf(row), key, tenant: info, platform: { code: row.code, db: pdb, services: pservices }, modulesDir, publicDir, webDir, log, bootstrapOwner: false });
    let app;
    if (runtime.shared) { const release = lockFile(path.join(dataDir, `.open-${row.code}.lock`)); try { app = mk(); } finally { release(); } } else app = mk();
    cache.set(row.code, (e = { app, info, key }));
    return e;
  }
  const refreshLocal = (code) => { const e = cache.get(code), row = rowOf(code); if (e && row) Object.assign(e.info, infoOf(row)); if (row?.status === 'closed') cache.delete(code); };
  // Đổi gói / trạng thái ở một tiến trình: báo các tiến trình khác (IPC trên cùng máy, Redis pub/sub nếu có) làm mới ngay.
  const refresh = (code) => { refreshLocal(code); runtime.invalidate('tenant', code); };
  runtime.onInvalidate('tenant', (code) => refreshLocal(String(code || '')));
  // Tiến trình chủ (leader) mở mọi phòng khám còn hoạt động để bộ hẹn giờ của từng phòng khám chạy, giống một tiến trình duy nhất hôm nay.
  const openAll = () => { for (const t of pdb.all("SELECT code FROM tenants WHERE status <> 'closed' ORDER BY id")) { try { open(t.code); } catch (e) { log('[nền tảng] không mở được', t.code, e?.message); } } };
  runtime.onBecomeLeader(openAll);
  // Chạy fn(db) trong CSDL của phòng khám (đúng khóa). Dùng cho việc của nền tảng: tạo/khôi phục tài khoản chủ, đếm số lượng.
  const withTenantDb = (code, fn) => { const e = open(code); if (!e) fail(404, 'Không thấy phòng khám'); return C.runWithKey(e.key, () => fn(e.app.db, e)); };
  const usageOf = (code) => withTenantDb(code, (db) => ({
    users: db.get("SELECT COUNT(*) n FROM users WHERE active = 1 AND kind <> 'partner'").n,
    partners: db.get("SELECT COUNT(*) n FROM users WHERE active = 1 AND kind = 'partner'").n,
    regions: db.get('SELECT COUNT(*) n FROM regions WHERE active = 1').n,
    branches: db.get('SELECT COUNT(*) n FROM branches WHERE COALESCE(active, 1) = 1').n,
    owner: db.get("SELECT username, full_name, totp_enabled, active FROM users WHERE kind = 'owner'") || null,
  }));

  // Email của chủ cũng là định danh đăng nhập (core/accounts.js findLogin): đúng dạng, không trùng tài khoản khác trong phòng khám.
  const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
  function createOwner(code, { username, full_name, email, password } = {}) {
    username = String(username || '').trim();
    email = String(email || '').trim().slice(0, 120) || null;
    if (!/^[A-Za-z0-9._-]{3,50}$/.test(username)) fail(400, 'Tên đăng nhập chủ phòng khám 3-50 ký tự không dấu', { field: 'owner_username' });
    if (email && !EMAIL_RE.test(email)) fail(400, 'Email chủ phòng khám không hợp lệ', { field: 'email' });
    if (password != null && !passwordOk(password)) fail(400, 'Mật khẩu cần ít nhất 10 ký tự, có chữ và số', { field: 'owner_password' });
    const pw = password || tempPassword();
    return withTenantDb(code, (db) => {
      if (db.get("SELECT 1 FROM users WHERE kind = 'owner'")) fail(409, 'Phòng khám đã có tài khoản chủ (mỗi phòng khám đúng 1)');
      if (db.get('SELECT 1 FROM users WHERE username = ?', username)) fail(409, 'Tên đăng nhập đã có trong phòng khám', { field: 'owner_username' });
      if (email && db.get('SELECT 1 FROM users WHERE email_hash = em_hash(?)', email)) fail(409, 'Email này đã dùng cho tài khoản khác trong phòng khám', { field: 'email' });
      const id = db.run("INSERT INTO users(username, full_name, password_hash, roles, kind, branch_id, email, must_change_password) VALUES (?,?,?, 'owner,admin', 'owner', 1, ?, ?)",
        username, String(full_name || 'Chủ phòng khám').trim(), C.hashPassword(pw), email || null, password ? 0 : 1).id;
      db.run("INSERT INTO audit_log(action, entity, entity_id, detail) VALUES ('create_owner', 'user', ?, ?)", String(id), JSON.stringify({ by: 'platform' }));
      return { id, username, temp_password: password ? undefined : pw };
    });
  }
  function createTenant(b, admin, ip) {
    const code = String(b.code || '').trim().toUpperCase();
    if (!CODE_RE.test(code)) fail(400, 'Mã phòng khám 3-12 ký tự: chữ in hoa không dấu, số', { field: 'code' });
    if (rowOf(code)) fail(409, 'Mã phòng khám đã tồn tại', { field: 'code' });
    const name = String(b.name || '').trim(); if (!name) fail(400, 'Thiếu tên phòng khám', { field: 'name' });
    // Kiểm trước khi tạo gì: email liên hệ thành email đăng nhập của chủ (createOwner chạy sau khi đã ghi phòng khám).
    if (b.contact_email && !EMAIL_RE.test(String(b.contact_email).trim())) fail(400, 'Email liên hệ không hợp lệ', { field: 'contact_email' });
    const plan = planOf(b.plan_code || 'trial'); if (!plan || !plan.active) fail(400, 'Gói không hợp lệ', { field: 'plan_code' });
    const rel = path.join('tenants', code, 'clinic.db');
    if (fs.existsSync(path.resolve(dataDir, rel))) fail(409, 'Thư mục dữ liệu của mã này đã tồn tại');
    fs.mkdirSync(path.resolve(dataDir, 'tenants', code), { recursive: true });
    const trialEnd = plan.code === 'trial' ? new Date(Date.now() + 30 * 86400e3).toISOString().slice(0, 10) : null;
    pdb.run(`INSERT INTO tenants(code, name, status, plan_code, db_path, dek_wrapped, tax_code, address, contact_name, contact_phone, contact_email, trial_ends_at, note, created_by)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, code, name, plan.code === 'trial' ? 'trial' : 'active', plan.code, rel, C.wrapKey(C.newKey()),
      b.tax_code || null, b.address || null, b.contact_name || null, b.contact_phone || null, b.contact_email || null, trialEnd, b.note || null, admin?.id ?? null);
    withTenantDb(code, (db) => { db.run('UPDATE branches SET name = ? WHERE id = 1', name); db.run("INSERT OR REPLACE INTO settings(key, value) VALUES ('clinic.name', ?)", name); });
    const owner = createOwner(code, { username: b.owner_username || 'chu_pk', full_name: b.owner_full_name, email: b.contact_email, password: b.owner_password });
    paudit(admin, ip, 'create_tenant', code, { name, plan: plan.code, owner: owner.username });
    return { code, owner };
  }
  // Phòng khám cũ (chế độ một phòng khám): data/clinic.db thành PK001, giữ khóa chủ làm khóa dữ liệu (không mã hóa lại).
  function adoptLegacy() {
    const legacy = path.join(dataDir, 'clinic.db');
    if (pdb.get('SELECT 1 FROM tenants LIMIT 1') || !fs.existsSync(legacy)) return null;
    let name = 'Phòng khám';
    try { const d = new DatabaseSync(legacy, { readOnly: true }); name = d.prepare('SELECT name FROM branches WHERE id = 1').get()?.name || name; d.close(); } catch { /* giữ tên mặc định */ }
    pdb.run("INSERT INTO tenants(code, name, status, plan_code, db_path, dek_wrapped, note) VALUES ('PK001', ?, 'active', 'pro', 'clinic.db', ?, 'Chuyển từ chế độ một phòng khám')",
      name, C.wrapKey(C.defaultKey()));
    paudit(null, null, 'adopt_legacy', 'PK001', { db: 'clinic.db' });
    log('[nền tảng] Đã nhận data/clinic.db thành phòng khám PK001.');
    return 'PK001';
  }
  adoptLegacy();

  // ---------- Admin hệ thống đầu tiên ----------
  if (!pdb.get('SELECT 1 FROM platform_admins LIMIT 1')) {
    const pw = process.env.PLATFORM_ADMIN_PASSWORD || tempPassword();
    pdb.run('INSERT INTO platform_admins(username, full_name, password_hash, must_change_password) VALUES (?,?,?,?)',
      'sysadmin', 'Quản trị hệ thống', C.hashPassword(pw), process.env.PLATFORM_ADMIN_PASSWORD ? 0 : 1);
    if (!process.env.PLATFORM_ADMIN_PASSWORD) {
      const f = path.join(dataDir, 'sysadmin-initial-password.txt');
      try { fs.writeFileSync(f, pw + '\n', { mode: 0o600 }); log(`[nền tảng] Mật khẩu sysadmin ban đầu ở ${f}. Đổi mật khẩu, bật 2FA rồi xóa tệp này.`); } catch { log('[nền tảng] Không ghi được tệp mật khẩu sysadmin; đặt PLATFORM_ADMIN_PASSWORD.'); }
    }
  }

  // ---------- Router nền tảng ----------
  const routes = [];
  const add = (method) => (p, roles, fn, ro = {}) => {
    const keys = [], re = new RegExp('^' + p.replace(/:(\w+)/g, (_, k) => { keys.push(k); return '([^/]+)'; }) + '$');
    if (typeof fn !== 'function') throw new Error(`route nền tảng ${method} ${p}: thiếu handler`);
    if (![PUBLIC, 'sysadmin', 'patient'].includes(roles)) throw new Error(`route nền tảng ${method} ${p}: roles phải là 'sysadmin', 'patient' hoặc PUBLIC`);
    if (roles === 'patient' && !p.startsWith('/api/patient/')) throw new Error(`route nền tảng ${method} ${p}: route của bệnh nhân phải bắt đầu bằng /api/patient/`);
    // ro.csrf: route PUBLIC vẫn bắt header chống CSRF (biểu mẫu công khai chỉ nhận từ trang của mình, vd. đăng ký dùng thử)
    // ro.super: chỉ tài khoản quản trị "toàn quyền" (role super) gọi được; tài khoản "quản lý" (manager) nhận 403.
    if (ro.super && roles !== 'sysadmin') throw new Error(`route nền tảng ${method} ${p}: ro.super chỉ dùng với roles 'sysadmin'`);
    routes.push({ method, re, keys, roles, fn, path: p, maxBody: Math.min(Number(ro.maxBody) || 1e6, 30e6), csrf: !!ro.csrf, superOnly: !!ro.super });
  };
  const pr = { get: add('GET'), post: add('POST'), put: add('PUT'), del: add('DELETE'), PUBLIC };
  const rl = rateLimiter();
  const DUMMY = C.hashPassword(C.randomToken());
  const require2fa = () => PROD || process.env.PLATFORM_REQUIRE_2FA === '1';
  const challenges = runtime.tempMap('platform-login-challenge');   // chạy nhiều tiến trình: dùng chung (core/runtime.js)
  // Phiên đăng nhập + cảnh báo thiết bị lạ của quản trị nền tảng: trạng thái trong platform.db (core/platform-sessions.js).
  const psess = createPlatformSessions({ pdb, PC, fail, paudit, getServices: () => pservices, idleMin: IDLE_MIN, log });
  psess.migrate(); psess.registerRoutes(pr);
  // opts.login: đăng nhập thật (so thiết bị, báo thiết bị lạ). Lưu User-Agent cắt ngắn + nhãn thiết bị để hiện ở Tài khoản & 2FA.
  const newSession = (q, adminId, opts = {}) => {
    const token = C.randomToken(), now = new Date(), ua = String(q.ua || '').slice(0, 200), dev = describeUa(ua);
    pdb.run('INSERT INTO platform_sessions(token_hash, admin_id, created_at, expires_at, ip, last_seen, ua, device) VALUES (?,?,?,?,?,?,?,?)',
      C.sha256(token), adminId, now.toISOString(), new Date(now.getTime() + SESSION_HOURS * 3600e3).toISOString(), q.ip, now.toISOString(), ua, dev.label);
    q.setCookie(token);
    if (opts.login) psess.afterLogin(q, adminId, dev, C.sha256(token));
  };
  const secretOf = (a) => (a.totp_secret_enc ? C.decrypt(a.totp_secret_enc) : null);
  function verifySecond(a, code) {
    const c = String(code ?? '').trim();
    if (/^\d{6}$/.test(c)) { const s = T.verifyTotp(secretOf(a), c); if (s != null && s > (a.totp_last_step || 0)) { pdb.run('UPDATE platform_admins SET totp_last_step = ? WHERE id = ?', s, a.id); return 'totp'; } return null; }
    const rest = c ? T.useBackupCode(a.backup_codes, c) : null;
    if (rest != null) { pdb.run('UPDATE platform_admins SET backup_codes = ? WHERE id = ?', rest, a.id); return 'backup'; }
    return null;
  }
  const finish = (q, a, via) => { newSession(q, a.id, { login: true }); paudit(a, q.ip, 'login', null, via ? { second_factor: via } : null); return { ok: true, must_change_password: !!a.must_change_password, must_setup_2fa: require2fa() && !a.totp_enabled }; };
  pr.post('/api/platform/login', PUBLIC, (q) => {
    const username = String(q.body.username || '').slice(0, 100), password = String(q.body.password || '').slice(0, 200);
    const k1 = `p:${q.ip}|${username.toLowerCase()}`, k2 = `i:${q.ip}`;
    if (rl.count(k1) >= rl.MAX_PAIR || rl.count(k2) >= rl.MAX_IP) fail(429, 'Đăng nhập sai quá nhiều lần. Thử lại sau 15 phút.');
    const a = pdb.get('SELECT * FROM platform_admins WHERE username = ?', username);
    const ok = C.verifyPassword(password, a ? a.password_hash : DUMMY);
    if (!a || !a.active || !ok) { rl.note(k1); rl.note(k2); paudit(null, q.ip, 'login_failed', null, a ? { admin_id: a.id } : 'unknown'); fail(401, 'Sai tên đăng nhập hoặc mật khẩu'); }
    rl.clear(k1);
    if (a.totp_enabled) { const id = C.randomToken(); challenges.set(id, { adminId: a.id, exp: Date.now() + 5 * 60e3, tries: 0 }); return { ok: false, need_otp: true, challenge: id }; }
    return finish(q, a);
  });
  pr.post('/api/platform/login/otp', PUBLIC, (q) => {
    const id = String(q.body.challenge || ''), ch = challenges.get(id);
    if (!ch || ch.exp < Date.now()) fail(401, 'Phiên xác thực đã hết hạn. Đăng nhập lại.');
    if (++ch.tries > 5) { challenges.delete(id); fail(429, 'Nhập sai mã quá nhiều lần. Đăng nhập lại.'); }
    challenges.set(id, ch);
    const a = pdb.get('SELECT * FROM platform_admins WHERE id = ? AND active = 1', ch.adminId); if (!a) fail(401, 'Đăng nhập lại.');
    const via = verifySecond(a, q.body.code);
    if (!via) { paudit(a, q.ip, 'login_otp_failed'); fail(401, 'Mã xác thực không đúng', { field: 'code' }); }
    challenges.delete(id); return finish(q, a, via);
  });
  pr.post('/api/platform/logout', 'sysadmin', (q) => { pdb.run('DELETE FROM platform_sessions WHERE token_hash = ?', q.tokenHash); q.setCookie(''); return { ok: true }; });
  pr.get('/api/platform/me', 'sysadmin', (q) => ({ admin: q.admin, login_alerts: psess.unreadFor(q.admin.id, q.tokenHash), must_setup_2fa: require2fa() && !q.admin.totp_enabled, features: FEATURES, statuses: STATUSES, admin_roles: ADMIN_ROLES }));
  pr.post('/api/platform/password', 'sysadmin', (q) => {
    const a = pdb.get('SELECT * FROM platform_admins WHERE id = ?', q.admin.id), np = q.body.new_password, k = `c:${a.id}`;
    if (rl.count(k) >= rl.MAX_PAIR) fail(429, 'Nhập sai quá nhiều lần. Thử lại sau 15 phút.');
    if (!C.verifyPassword(String(q.body.old_password || ''), a.password_hash)) { rl.note(k); fail(400, 'Mật khẩu hiện tại không đúng', { field: 'old_password' }); }
    if (!passwordOk(np)) fail(400, 'Mật khẩu mới cần ít nhất 10 ký tự, có cả chữ và số', { field: 'new_password' });
    if (np === q.body.old_password) fail(400, 'Mật khẩu mới phải khác mật khẩu hiện tại', { field: 'new_password' });
    if (np.toLowerCase().includes(a.username.toLowerCase())) fail(400, 'Mật khẩu mới không được chứa tên đăng nhập', { field: 'new_password' });
    pdb.run('UPDATE platform_admins SET password_hash = ?, must_change_password = 0 WHERE id = ?', C.hashPassword(np), a.id);
    pdb.run('DELETE FROM platform_sessions WHERE admin_id = ?', a.id); newSession(q, a.id);
    paudit(a, q.ip, 'password_change'); return { ok: true };
  });
  pr.post('/api/platform/2fa/setup', 'sysadmin', (q) => {
    if (q.admin.totp_enabled) fail(409, '2FA đang bật');
    const secret = T.newSecret(); pdb.run('UPDATE platform_admins SET totp_secret_enc = ?, totp_last_step = NULL WHERE id = ?', C.encrypt(secret), q.admin.id);
    const uri = T.otpauthUri(secret, q.admin.username, 'Phong kham - Nen tang');
    return { secret, uri, qr_svg: QR.svg(uri, 4) };
  });
  pr.post('/api/platform/2fa/enable', 'sysadmin', (q) => {
    const a = pdb.get('SELECT * FROM platform_admins WHERE id = ?', q.admin.id);
    if (a.totp_enabled) fail(409, '2FA đang bật'); if (!a.totp_secret_enc) fail(400, 'Chưa tạo mã 2FA');
    const step = T.verifyTotp(secretOf(a), q.body.code); if (step == null) fail(400, 'Mã không đúng', { field: 'code' });
    const { codes, hashes } = T.newBackupCodes();
    pdb.run('UPDATE platform_admins SET totp_enabled = 1, totp_last_step = ?, backup_codes = ? WHERE id = ?', step, JSON.stringify(hashes), a.id);
    paudit(a, q.ip, '2fa_enable'); return { ok: true, backup_codes: codes };
  });

  // Gói cước
  pr.get('/api/platform/plans', 'sysadmin', () => pdb.all('SELECT * FROM plans ORDER BY sort, code').map(p => ({ ...p, features: JSON.parse(p.features || '[]') })));
  // Kiểm các trường của gói. create: gói mới bắt buộc có tên và hai ô giá; không gửi tính năng thì chỉ có hóa đơn điện tử.
  function planFields(b, create) {
    const sets = {};
    if (b.name !== undefined || create) { const n = String(b.name ?? '').trim(); if (!n) fail(400, 'Thiếu tên gói', { field: 'name' }); if (n.length > 80) fail(400, 'Tên gói tối đa 80 ký tự', { field: 'name' }); sets.name = n; }
    // Ô giá để trống KHÔNG được thành 0 (gói trả phí thành miễn phí, báo cáo doanh thu tính 0). Miễn phí thì gõ rõ 0.
    for (const k of ['price_month', 'price_year']) if (b[k] !== undefined || create) {
      if (b[k] == null || String(b[k]).trim() === '') fail(400, 'Nhập giá (gõ 0 nếu miễn phí)', { field: k });
      const n = Number(b[k]); if (!Number.isInteger(n) || n < 0) fail(400, 'Giá phải là số nguyên không âm', { field: k }); sets[k] = n;
    }
    for (const k of ['max_regions', 'max_users', 'max_partners', 'max_kiosk_code_kb']) if (b[k] !== undefined) { if (b[k] === null || b[k] === '') sets[k] = null; else { const n = Number(b[k]); if (!Number.isInteger(n) || n < 0) fail(400, 'Giới hạn phải là số nguyên không âm', { field: k }); sets[k] = n; } }
    const feats = b.features !== undefined ? b.features : create ? ['einvoice'] : undefined;
    if (feats !== undefined) { const f = [...new Set([].concat(feats))]; if (f.some(x => !FEATURES[x])) fail(400, 'Tính năng không hợp lệ'); if (!f.includes('einvoice')) fail(400, 'Mọi gói phải có hóa đơn điện tử (bắt buộc theo quy định)'); sets.features = JSON.stringify(f); }
    if (b.active !== undefined) sets.active = b.active ? 1 : 0;
    return sets;
  }
  // Tạo gói cước mới (mã cố định sau khi tạo; ngừng bán bằng "Đang bán" = tắt, không xóa vì phòng khám / hóa đơn cũ còn dùng mã).
  pr.post('/api/platform/plans', 'sysadmin', (q) => {
    const code = String(q.body.code || '').trim().toLowerCase();
    if (!PLAN_CODE_RE.test(code)) fail(400, 'Mã gói 2-20 ký tự: chữ thường không dấu, số, - hoặc _', { field: 'code' });
    if (planOf(code)) fail(409, 'Mã gói đã có', { field: 'code' });
    const sets = planFields(q.body, true), sort = (pdb.get('SELECT MAX(sort) m FROM plans').m ?? 0) + 1;
    const cols = ['code', ...Object.keys(sets), 'sort'];
    pdb.run(`INSERT INTO plans(${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`, code, ...Object.values(sets), sort);
    paudit(q.admin, q.ip, 'create_plan', null, { plan: code, ...sets, features: JSON.parse(sets.features) });
    return planOf(code);
  });
  pr.put('/api/platform/plans/:code', 'sysadmin', (q) => {
    const p = planOf(q.params.code); if (!p) fail(404, 'Không thấy gói');
    const b = q.body, sets = planFields(b, false);
    const ks = Object.keys(sets); if (ks.length) pdb.run(`UPDATE plans SET ${ks.map(k => k + ' = ?').join(', ')} WHERE code = ?`, ...ks.map(k => sets[k]), p.code);
    for (const t of pdb.all('SELECT code FROM tenants WHERE plan_code = ?', p.code)) refresh(t.code);
    paudit(q.admin, q.ip, 'update_plan', null, { plan: p.code, ...b }); return { ok: true };
  });

  // Tài khoản quản trị nền tảng (chỉ tài khoản toàn quyền): thêm (mật khẩu tạm, đổi khi đăng nhập lần đầu), đổi vai trò, khóa / mở, đặt lại mật khẩu.
  // Thao tác đổi quyền phải nhập lại mật khẩu của chính mình (confirm_password): phiên bị lộ không đủ để tạo thêm tài khoản quản trị.
  const SUPER = { super: true };
  const adminOut = (a) => ({ id: a.id, username: a.username, full_name: a.full_name, email: a.email || null, role: a.role, active: !!a.active,
    totp_enabled: !!a.totp_enabled, must_change_password: !!a.must_change_password, created_at: a.created_at, sessions: psess.countByAdmin()[a.id] || 0,
    last_login: pdb.get("SELECT MAX(at) at FROM platform_audit WHERE admin_id = ? AND action = 'login'", a.id)?.at ?? null });
  const adminRow = (id) => pdb.get('SELECT * FROM platform_admins WHERE id = ?', Number(id)) || fail(404, 'Không thấy tài khoản');
  const confirmSelf = (q) => {
    const k = `c:${q.admin.id}`;
    if (rl.count(k) >= rl.MAX_PAIR) fail(429, 'Nhập sai mật khẩu quá nhiều lần. Thử lại sau 15 phút.');
    const me = pdb.get('SELECT password_hash FROM platform_admins WHERE id = ?', q.admin.id);
    if (!C.verifyPassword(String(q.body.confirm_password || '').slice(0, 200), me.password_hash)) { rl.note(k); fail(400, 'Mật khẩu của bạn không đúng', { field: 'confirm_password' }); }
  };
  const nameOk = (v) => { const n = String(v ?? '').trim(); if (!n || n.length > 100) fail(400, 'Nhập họ tên (tối đa 100 ký tự)', { field: 'full_name' }); return n; };
  const emailOk = (v) => { const e = String(v ?? '').trim().slice(0, 120) || null; if (e && !EMAIL_RE.test(e)) fail(400, 'Email không hợp lệ', { field: 'email' }); return e; };
  const roleOk = (v) => { if (!ADMIN_ROLES[v]) fail(400, 'Vai trò: super (toàn quyền) hoặc manager (quản lý)', { field: 'role' }); return v; };
  pr.get('/api/platform/admins', 'sysadmin', () => pdb.all('SELECT * FROM platform_admins ORDER BY id').map(adminOut), SUPER);
  pr.post('/api/platform/admins', 'sysadmin', (q) => {
    const b = q.body, username = String(b.username || '').trim();
    if (!/^[A-Za-z0-9._-]{3,50}$/.test(username)) fail(400, 'Tên đăng nhập 3-50 ký tự không dấu (chữ, số, . _ -)', { field: 'username' });
    const full_name = nameOk(b.full_name), email = emailOk(b.email), role = roleOk(b.role || 'manager');
    confirmSelf(q);
    if (pdb.get('SELECT 1 FROM platform_admins WHERE lower(username) = lower(?)', username)) fail(409, 'Tên đăng nhập đã có', { field: 'username' });
    const pw = tempPassword();
    const id = pdb.run('INSERT INTO platform_admins(username, full_name, password_hash, email, role, must_change_password) VALUES (?,?,?,?,?,1)', username, full_name, C.hashPassword(pw), email, role).id;
    paudit(q.admin, q.ip, 'admin_create', null, { id, username, role });
    return { ...adminOut(adminRow(id)), temp_password: pw };
  }, SUPER);
  pr.put('/api/platform/admins/:id', 'sysadmin', (q) => {
    const a = adminRow(q.params.id), b = q.body, sets = {};
    if (b.full_name !== undefined) sets.full_name = nameOk(b.full_name);
    if (b.email !== undefined) sets.email = emailOk(b.email);
    if (b.role !== undefined && b.role !== a.role) sets.role = roleOk(b.role);
    if (b.active !== undefined && (b.active ? 1 : 0) !== a.active) sets.active = b.active ? 1 : 0;
    const access = sets.role !== undefined || sets.active !== undefined;
    if (access && a.id === q.admin.id) fail(409, 'Không tự đổi vai trò hay tự khóa tài khoản của mình');
    if (access && a.role === 'super' && a.active && (sets.role === 'manager' || sets.active === 0)
      && pdb.get("SELECT COUNT(*) n FROM platform_admins WHERE role = 'super' AND active = 1").n <= 1) fail(409, 'Phải còn ít nhất một tài khoản toàn quyền đang hoạt động');
    if (access) confirmSelf(q);
    const ks = Object.keys(sets);
    if (ks.length) pdb.run(`UPDATE platform_admins SET ${ks.map(k => k + ' = ?').join(', ')} WHERE id = ?`, ...ks.map(k => sets[k]), a.id);
    if (sets.active === 0) pdb.run('DELETE FROM platform_sessions WHERE admin_id = ?', a.id);
    if (ks.length) paudit(q.admin, q.ip, 'admin_update', null, { id: a.id, username: a.username, ...sets });
    return adminOut(adminRow(a.id));
  }, SUPER);
  // Quên mật khẩu / mất máy 2FA: mật khẩu tạm mới, tắt 2FA (đăng nhập lại phải bật lại), đăng xuất mọi phiên.
  pr.post('/api/platform/admins/:id/reset', 'sysadmin', (q) => {
    const a = adminRow(q.params.id);
    if (a.id === q.admin.id) fail(409, 'Đổi mật khẩu của mình ở mục Tài khoản & 2FA');
    confirmSelf(q);
    const pw = tempPassword();
    pdb.run('UPDATE platform_admins SET password_hash = ?, must_change_password = 1, totp_enabled = 0, totp_secret_enc = NULL, totp_last_step = NULL, backup_codes = NULL WHERE id = ?', C.hashPassword(pw), a.id);
    pdb.run('DELETE FROM platform_sessions WHERE admin_id = ?', a.id);
    paudit(q.admin, q.ip, 'admin_reset', null, { id: a.id, username: a.username });
    return { username: a.username, temp_password: pw };
  }, SUPER);

  // Đăng xuất mọi thiết bị của một tài khoản quản trị khác (nghi lộ mật khẩu, mất máy). Cần mật khẩu của chính mình như các thao tác quyền khác.
  pr.post('/api/platform/admins/:id/logout-all', 'sysadmin', (q) => {
    const a = adminRow(q.params.id);
    if (a.id === q.admin.id) fail(409, 'Đăng xuất thiết bị của mình ở mục Tài khoản & 2FA > Phiên đăng nhập');
    confirmSelf(q);
    const n = pdb.run('DELETE FROM platform_sessions WHERE admin_id = ?', a.id).changes;
    paudit(q.admin, q.ip, 'admin_logout_all', null, { id: a.id, username: a.username, count: n });
    return { ok: true, count: n };
  }, SUPER);

  // Phòng khám
  const tenantOut = (row, usage) => ({ ...row, dek_wrapped: undefined, db_path: undefined, info: infoOf(row), usage });
  pr.get('/api/platform/tenants', 'sysadmin', (q) => pdb.all('SELECT * FROM tenants ORDER BY id').map(t => {
    let usage = null; if (q.query.usage === '1' && t.status !== 'closed') try { usage = usageOf(t.code); } catch { usage = null; }
    return tenantOut(t, usage);
  }));
  pr.get('/api/platform/tenants/:code', 'sysadmin', (q) => { const t = rowOf(q.params.code); if (!t) fail(404, 'Không thấy phòng khám'); return tenantOut(t, t.status === 'closed' ? null : usageOf(t.code)); });
  pr.post('/api/platform/tenants', 'sysadmin', (q) => createTenant(q.body, q.admin, q.ip));
  pr.put('/api/platform/tenants/:code', 'sysadmin', (q) => {
    const t = rowOf(q.params.code); if (!t) fail(404, 'Không thấy phòng khám');
    const b = q.body, sets = {};
    if (b.name !== undefined) sets.name = String(b.name).trim() || fail(400, 'Thiếu tên', { field: 'name' });
    if (b.plan_code !== undefined) { const p = planOf(b.plan_code); if (!p || !p.active) fail(400, 'Gói không hợp lệ', { field: 'plan_code' }); sets.plan_code = p.code; }
    if (b.status !== undefined) { if (!STATUSES[b.status]) fail(400, 'Trạng thái không hợp lệ', { field: 'status' }); sets.status = b.status; if (b.status === 'closed') sets.closed_at = new Date().toISOString(); }
    for (const k of ['extra_regions', 'extra_users', 'extra_partners', 'extra_kiosk_code_kb']) if (b[k] !== undefined) { const n = Number(b[k]); if (!Number.isInteger(n) || n < 0) fail(400, 'Số mua thêm không hợp lệ', { field: k }); sets[k] = n; }
    for (const k of ['tax_code', 'address', 'contact_name', 'contact_phone', 'contact_email', 'trial_ends_at', 'period_end', 'note']) if (b[k] !== undefined) sets[k] = b[k] || null;
    const ks = Object.keys(sets); if (ks.length) pdb.run(`UPDATE tenants SET ${ks.map(k => k + ' = ?').join(', ')} WHERE code = ?`, ...ks.map(k => sets[k]), t.code);
    refresh(t.code); paudit(q.admin, q.ip, 'update_tenant', t.code, b); return { ok: true, info: infoOf(rowOf(t.code)) };
  });
  pr.post('/api/platform/tenants/:code/owner', 'sysadmin', (q) => {
    const t = rowOf(q.params.code); if (!t) fail(404, 'Không thấy phòng khám');
    const o = createOwner(t.code, { username: q.body.username, full_name: q.body.full_name, email: q.body.email });
    paudit(q.admin, q.ip, 'create_owner', t.code, { username: o.username }); return o;
  });
  // Khôi phục chủ phòng khám (quên mật khẩu / mất 2FA): mật khẩu tạm, tắt 2FA, đăng xuất mọi phiên. Chỉ sau khi đã xác minh chủ.
  pr.post('/api/platform/tenants/:code/owner/reset', 'sysadmin', (q) => {
    const t = rowOf(q.params.code); if (!t) fail(404, 'Không thấy phòng khám');
    if (String(q.body.verification || '').trim().length < 5) fail(400, 'Ghi cách đã xác minh chủ phòng khám (bắt buộc)', { field: 'verification' });
    const pw = tempPassword();
    const owner = withTenantDb(t.code, (db) => {
      const o = db.get("SELECT id, username FROM users WHERE kind = 'owner'"); if (!o) fail(404, 'Phòng khám chưa có tài khoản chủ');
      db.run('UPDATE users SET password_hash = ?, must_change_password = 1, totp_enabled = 0, totp_secret = NULL, backup_codes = NULL, totp_last_step = NULL, failed_logins = 0 WHERE id = ?', C.hashPassword(pw), o.id);
      db.run('DELETE FROM sessions WHERE user_id = ?', o.id);
      db.run("INSERT INTO audit_log(action, entity, entity_id, detail) VALUES ('owner_reset_by_platform', 'user', ?, ?)", String(o.id), JSON.stringify({ admin: q.admin.username }));
      return o;
    });
    paudit(q.admin, q.ip, 'owner_reset', t.code, { owner: owner.username, verification: String(q.body.verification).slice(0, 300) });
    return { username: owner.username, temp_password: pw };
  });
  // Chuyển chủ phòng khám sang một tài khoản nhân viên đang có. Chủ cũ thành nhân viên, mất quyền ngay.
  pr.post('/api/platform/tenants/:code/owner/transfer', 'sysadmin', (q) => {
    const t = rowOf(q.params.code); if (!t) fail(404, 'Không thấy phòng khám');
    if (String(q.body.reason || '').trim().length < 5) fail(400, 'Ghi lý do và căn cứ chuyển chủ (bắt buộc)', { field: 'reason' });
    const res = withTenantDb(t.code, (db) => db.tx(() => {
      const nu = db.get("SELECT * FROM users WHERE username = ? AND active = 1 AND kind = 'staff'", String(q.body.username || ''));
      if (!nu) fail(404, 'Không thấy tài khoản nhân viên đang hoạt động với tên này', { field: 'username' });
      const old = db.get("SELECT * FROM users WHERE kind = 'owner'");
      if (old) {
        const keep = String(old.roles || '').split(',').filter(x => x && x !== 'owner' && x !== 'admin');
        db.run("UPDATE users SET kind = 'staff', roles = ? WHERE id = ?", keep.join(','), old.id);
        db.run('DELETE FROM sessions WHERE user_id = ?', old.id);
      }
      const nr = [...new Set(['owner', 'admin', ...String(nu.roles || '').split(',').filter(Boolean)])];
      db.run("UPDATE users SET kind = 'owner', roles = ? WHERE id = ?", nr.join(','), nu.id);
      db.run('DELETE FROM sessions WHERE user_id = ?', nu.id);
      db.run("INSERT INTO audit_log(action, entity, entity_id, detail) VALUES ('owner_transfer', 'user', ?, ?)", String(nu.id), JSON.stringify({ from: old?.username ?? null, admin: q.admin.username }));
      return { from: old?.username ?? null, to: nu.username };
    }));
    paudit(q.admin, q.ip, 'owner_transfer', t.code, { ...res, reason: String(q.body.reason).slice(0, 300) });
    return res;
  });
  pr.get('/api/platform/audit', 'sysadmin', (q) => pdb.all('SELECT * FROM platform_audit WHERE (? IS NULL OR tenant_code = ?) ORDER BY id DESC LIMIT 500', q.query.tenant ?? null, q.query.tenant ?? null));

  // Mô-đun nền tảng (thuê bao, hóa đơn...)
  // call(code, fn): chạy fn(services, db, e) trong ngữ cảnh khóa của phòng khám; services = ctx.services của phòng khám đó.
  const call = (code, fn) => withTenantDb(code, (db, e) => fn(e.app.ctx.services, db, e));
  const tenants = { open, refresh, rowOf, infoOf, usageOf, withTenantDb, call, createTenant, createOwner, list: () => pdb.all('SELECT * FROM tenants ORDER BY id') };
  // Trang web công khai /pk/<MÃ>, /phan-mem, /tai-app, robots.txt, sitemap.xml (core/site-html.js). Mô-đun nền tảng thêm nội dung SEO qua pctx.site.register.
  const site = createSite({ dirs: staticDirs, tenants, SEC, log, ipOf: clientIp, domains: () => pservices.domains });
  const edge = createEdge({ getConfig: () => pservices.scale?.edgeConfig?.(), runtime, log });
  const pctx = { pdb, fail, audit: paudit, tenants, C, PC, T, QR, planOf, FEATURES, STATUSES, log, services: pservices, realms, PROD, site: { register: site.register }, webDir, runtime, edge, dataDir, openAll };
  if (fs.existsSync(platformModulesDir)) for (const f of fs.readdirSync(platformModulesDir).filter(f => f.endsWith('.js')).sort()) {
    const m = require(path.join(platformModulesDir, f));
    try { m.migrate?.(pdb, pctx); m.routes?.(pr, pctx); } catch (e) { releaseInit(); e.message = `[platform module ${f}] ${e.message}`; throw e; }
  }
  releaseInit();

  // ---------- HTTP ----------
  const json = (res, code, obj, headers = {}) => {
    if (res.headersSent) return res.end();
    // Chuyển hướng (q.redirect): chỉ tới đường dẫn cùng gốc ('/...', không '//' hay '\'), không nhận địa chỉ ngoài.
    if (obj && obj.__redirect) {
      const to = String(obj.to || '');
      if (!/^\/(?![/\\])[A-Za-z0-9/_.~%?=&#:+,-]{0,500}$/.test(to)) { res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8', ...SEC }); return res.end(JSON.stringify({ error: 'Chuyển hướng không hợp lệ' })); }
      res.writeHead(302, { Location: to, 'Cache-Control': 'no-store', ...SEC, ...headers }); return res.end();
    }
    // Kết quả dạng tệp (q.file): ics, PDF, ảnh... Mặc định tải về (attachment); inline: true để trình duyệt mở.
    if (obj && obj.__raw) {
      // obj.cache: cho tệp công khai (ảnh bài viết...), chỉ nhận dạng 'public|private, max-age=N' (N ≤ 1 năm); còn lại không lưu đệm.
      const m = /^(public|private), max-age=(\d{1,8})$/.exec(String(obj.cache || ''));
      const cache = m && Number(m[2]) <= 31536000 ? obj.cache : 'no-store';
      const h = { 'Content-Type': obj.type, 'Cache-Control': cache, ...(cache === 'no-store' ? {} : { 'X-Content-Type-Options': 'nosniff' }), ...SEC, ...headers };
      if (obj.filename) h['Content-Disposition'] = `${obj.inline ? 'inline' : 'attachment'}; filename="${String(obj.filename).replace(/[^\w.\-]/g, '_')}"`;
      res.writeHead(code, h); return res.end(obj.body);
    }
    res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...SEC, ...headers }); res.end(JSON.stringify(obj));
  };
  // /api/patient/* thuộc nhóm phiên 'patient' (app bệnh nhân); còn lại là cổng admin hệ thống.
  const realmOf = (p) => (p.startsWith('/api/patient/') ? 'patient' : 'admin');
  async function platformHandle(req, res, url) {
    const ip = clientIp(req); let cookie = null;
    const secure = PROD || req.headers['x-forwarded-proto'] === 'https';
    const realm = realmOf(url.pathname), R = realm === 'patient' ? realms.patient : null;
    const cookieName = realm === 'patient' ? (R?.cookie || 'pt') : 'psid';
    const maxAge = realm === 'patient' ? (R?.maxAgeSec || 30 * 86400) : SESSION_HOURS * 3600;
    const send = (code, obj) => json(res, code, obj, cookie === null ? {} : { 'Set-Cookie': `${cookieName}=${cookie}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${cookie ? maxAge : 0}${secure ? '; Secure' : ''}` });
    const route = routes.find(x => x.method === req.method && x.re.test(url.pathname));
    if (!route) return send(404, { error: 'Không có API này' });
    // App bệnh nhân: mọi yêu cầu ghi (kể cả đăng nhập OTP) phải có header chống CSRF.
    if (req.method !== 'GET' && (route.roles !== PUBLIC || realm === 'patient' || route.csrf) && req.headers['x-requested-with'] !== 'clinic') return send(403, { error: 'Thiếu header bảo vệ CSRF' });
    const sid = new RegExp(`(?:^|;\\s*)${cookieName}=([^;]+)`).exec(req.headers.cookie || '')?.[1], tokenHash = sid ? C.sha256(sid) : null;
    const ua = String(req.headers['user-agent'] || '').slice(0, 300);
    if (realm === 'patient') {
      let patient = null;
      if (tokenHash && R?.resolve) patient = R.resolve(tokenHash, { ip, ua });
      if (route.roles !== PUBLIC && route.roles !== 'patient') return send(404, { error: 'Không có API này' });
      if (route.roles === 'patient') {
        if (!patient) return send(401, { error: 'Chưa đăng nhập', need_login: true });
        const g = R?.guard ? R.guard(patient, route.path) : null;
        if (g) return send(g.status, g.body);
      }
      return runPlatformRoute(req, res, url, route, send, { patient, tokenHash, ip, ua, setCookie: (t) => { cookie = t; } });
    }
    if (route.roles === 'patient') return send(404, { error: 'Không có API này' });
    let admin = null;
    if (tokenHash) {
      const now = new Date(), s = pdb.get('SELECT * FROM platform_sessions WHERE token_hash = ? AND expires_at > ?', tokenHash, now.toISOString());
      if (s && s.last_seen && now - new Date(s.last_seen) >= IDLE_MIN * 60e3) pdb.run('DELETE FROM platform_sessions WHERE token_hash = ?', tokenHash);
      else if (s) {
        const a = pdb.get('SELECT id, username, full_name, email, role, totp_enabled, must_change_password FROM platform_admins WHERE id = ? AND active = 1', s.admin_id);
        if (a) { admin = a; pdb.run('UPDATE platform_sessions SET last_seen = ? WHERE token_hash = ?', now.toISOString(), tokenHash); }
      }
    }
    if (route.roles !== PUBLIC) {
      if (!admin) return send(401, { error: 'Chưa đăng nhập cổng quản trị hệ thống' });
      if (admin.must_change_password && !['/api/platform/password', '/api/platform/me', '/api/platform/logout'].includes(route.path)) return send(403, { error: 'Cần đổi mật khẩu trước', must_change_password: true });
      if (require2fa() && !admin.totp_enabled && !['/api/platform/me', '/api/platform/logout', '/api/platform/password', '/api/platform/2fa/setup', '/api/platform/2fa/enable'].includes(route.path))
        return send(403, { error: 'Cần bật xác thực 2 lớp (2FA) trước', must_setup_2fa: true });
      if (route.superOnly && admin.role !== 'super') return send(403, { error: 'Chỉ tài khoản quản trị toàn quyền làm được việc này' });
    }
    return runPlatformRoute(req, res, url, route, send, { admin, tokenHash, ip, ua, setCookie: (t) => { cookie = t; } });
  }
  // Đọc thân yêu cầu (JSON) rồi gọi handler. q = { admin | patient, body, params, query, ip, ua, headers, tokenHash, fail, setCookie, file }
  async function runPlatformRoute(req, res, url, route, send, base) {
    const limit = route.roles === PUBLIC ? Math.min(32e3, route.maxBody) : route.maxBody;
    if (Number(req.headers['content-length'] || 0) > limit) return send(413, { error: 'Dữ liệu quá lớn' });
    const chunks = []; let size = 0;
    for await (const c of req) { size += c.length; if (size > limit) return send(413, { error: 'Dữ liệu quá lớn' }); chunks.push(c); }
    const raw = Buffer.concat(chunks).toString('utf8');
    let body = {}; try { body = raw ? JSON.parse(raw) : {}; } catch { return send(400, { error: 'JSON không hợp lệ' }); }
    if (!body || typeof body !== 'object' || Array.isArray(body)) return send(400, { error: 'Dữ liệu phải là đối tượng JSON' });
    const m = url.pathname.match(route.re), params = {};
    for (let i = 0; i < route.keys.length; i++) { try { params[route.keys[i]] = decodeURIComponent(m[i + 1]); } catch { return send(400, { error: 'Đường dẫn không hợp lệ' }); } }
    const q = { admin: null, patient: null, ...base, body, rawBody: raw, params, query: Object.fromEntries(url.searchParams), fail,
      headers: { host: req.headers.host, origin: req.headers.origin, 'x-forwarded-proto': req.headers['x-forwarded-proto'], authorization: req.headers.authorization },
      file: (b, type, filename, o = {}) => ({ __raw: true, body: b, type, filename, inline: !!o.inline }),
      redirect: (to) => ({ __redirect: true, to }) };   // 302 tới đường dẫn cùng gốc (vd. nút "?" -> /huong-dan/...)
    try { send(200, await route.fn(q)); }
    catch (e) {
      if (e instanceof HttpError) return send(e.status, { ...(e.extra || {}), error: e.message });
      if (/UNIQUE constraint/.test(e.message)) return send(409, { error: 'Dữ liệu bị trùng' });
      log('[nền tảng lỗi]', req.method, url.pathname, e); send(500, { error: 'Lỗi máy chủ' });
    }
  }
  // Phòng khám của yêu cầu: ?clinic= hoặc X-Clinic (ưu tiên, dùng khi đăng nhập), rồi tiền tố cookie phiên.
  const codeOf = (req, url) => {
    const explicit = url.searchParams.get('clinic') || req.headers['x-clinic'];
    const fromCookie = /(?:^|;\s*)sid=([A-Za-z0-9]+)\./.exec(req.headers.cookie || '')?.[1];
    const c = String(explicit || fromCookie || '').trim().toUpperCase();
    return CODE_RE.test(c) ? c : null;
  };
  const unknownRl = rateLimiter();
  // Digital Asset Links cho app Android (TWA): đọc config/android-assetlinks.json (do scripts/build-android.js ghi), chỉ trả tên gói + dấu vân tay SHA-256.
  function serveAssetlinks(req, res) {
    let body = null;
    try {
      const list = JSON.parse(fs.readFileSync(assetlinksFile, 'utf8'));
      const out = (Array.isArray(list) ? list : []).filter(e => e?.target?.namespace === 'android_app'
        && /^[A-Za-z][\w]*(\.[A-Za-z][\w]*)+$/.test(e.target.package_name) && Array.isArray(e.target.sha256_cert_fingerprints)
        && e.target.sha256_cert_fingerprints.every(f => /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/.test(f)))
        .map(e => ({ relation: ['delegate_permission/common.handle_all_urls'], target: { namespace: 'android_app', package_name: e.target.package_name, sha256_cert_fingerprints: e.target.sha256_cert_fingerprints } }));
      if (out.length) body = JSON.stringify(out);
    } catch { /* không có tệp hoặc hỏng: 404 */ }
    if (!body) { res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...SEC }); return res.end(req.method === 'HEAD' ? undefined : JSON.stringify({ error: 'Không tìm thấy' })); }
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'public, max-age=3600', 'Content-Length': Buffer.byteLength(body), ...SEC });
    res.end(req.method === 'HEAD' ? undefined : body);
  }
  async function handle(req, res) {
    const url = new URL(req.url, 'http://x');
    if (url.pathname.startsWith('/api/platform/') || url.pathname.startsWith('/api/patient/')) return platformHandle(req, res, url);
    if (!url.pathname.startsWith('/api/')) {
      if (REDIRECT[url.pathname]) { res.writeHead(302, { Location: REDIRECT[url.pathname] + url.search, 'Cache-Control': 'no-store', ...SEC }); return res.end(); }
      if (url.pathname === '/.well-known/assetlinks.json' && (req.method === 'GET' || req.method === 'HEAD')) return serveAssetlinks(req, res);
      // Tên miền riêng của phòng khám (platform/modules/domains.js): trang của phòng khám ở gốc; API, app, tệp chạy như thường.
      const cd = pservices.domains?.lookup?.(req.headers.host);
      if (cd && site.handleCustom(req, res, url, cd)) return;
      if (site.handle(req, res, url)) return;
      return serveStatic(STATIC_ALIAS[url.pathname] || url.pathname, res, staticDirs, req);
    }
    const ip = clientIp(req);
    if (unknownRl.count('u:' + ip) >= 30) return json(res, 429, { error: 'Thử quá nhiều lần. Thử lại sau 15 phút.' });
    const code = codeOf(req, url), e = code ? open(code) : null;
    if (!e) {
      unknownRl.note('u:' + ip);
      // API công khai (trang web, đặt lịch...): mã lạ trả 404 như phòng khám bị khóa, không dò được mã nào có thật / bị khóa
      if (url.pathname.startsWith('/api/public/')) return json(res, 404, { error: 'Không tìm thấy phòng khám' });
      const login = url.pathname === '/api/auth/login';
      return json(res, 401, { error: login ? 'Sai mã phòng khám, tên đăng nhập hoặc mật khẩu' : 'Chưa chọn phòng khám hoặc mã phòng khám không đúng', need_clinic: true });
    }
    return e.app.handle(req, res);
  }
  // /healthz: còn sống (không đụng CSDL). /readyz: sẵn sàng nhận việc (CSDL mở được, đang không tắt dần). Không trả dữ liệu nhạy cảm.
  // Redis lỗi KHÔNG làm /readyz hỏng (hệ thống vẫn chạy bằng bộ nhớ nội bộ, mở cửa khi lỗi); thêm ?strict=1 nếu muốn coi Redis lỗi là chưa sẵn sàng.
  function health(req, res, pathname, url) {
    const head = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...SEC };
    if (pathname === '/healthz') { res.writeHead(200, head); return res.end(req.method === 'HEAD' ? undefined : '{"ok":true}'); }
    let db = 'ok';
    try { pdb.get('SELECT 1'); for (const e of cache.values()) e.app.db.get('SELECT 1'); } catch { db = 'loi'; }
    const rs = runtime.redis?.status?.();
    const redis = rs ? (rs.state === 'up' ? 'ok' : 'loi') : 'tat';
    const ready = db === 'ok' && !runtime.draining && !(url.searchParams.get('strict') === '1' && redis === 'loi');
    res.writeHead(ready ? 200 : 503, head);
    res.end(req.method === 'HEAD' ? undefined : JSON.stringify({ ready, db, redis, draining: runtime.draining }));
  }
  // Giới hạn tốc độ ở cổng vào (core/ratelimit.js) rồi mới định tuyến.
  async function gate(req, res) {
    const url = new URL(req.url, 'http://x');
    if (url.pathname === '/healthz' || url.pathname === '/readyz') return health(req, res, url.pathname, url);
    const ip = clientIp(req), r = await edge.check(req, url.pathname, ip);
    if (r.headers) for (const [k, v] of Object.entries(r.headers)) res.setHeader(k, v);
    if (!r.ok) {
      const msg = `Bạn thao tác quá nhanh. Thử lại sau ${r.retry} giây.`;
      if (url.pathname.startsWith('/api/')) return json(res, 429, { error: msg, retry_after: r.retry });
      res.writeHead(429, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', ...SEC });
      return res.end(`<!doctype html><html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Thao tác quá nhanh</title></head>`
        + `<body style="font-family:system-ui,sans-serif;max-width:32rem;margin:15vh auto;padding:0 1rem"><h1>Thao tác quá nhanh</h1><p>${msg}</p><p><a href="/">Về trang chủ</a></p></body></html>`);
    }
    return handle(req, res);
  }
  const server = http.createServer((req, res) => {
    const m = runtime.metrics; m.requests++; m.inflight++;
    res.on('close', () => { m.inflight--; if (res.statusCode >= 500) m.errors5xx++; });
    if (runtime.draining) res.setHeader('Connection', 'close');
    gate(req, res).catch((err) => {
      log('[lỗi ngoài]', req.method, req.url, err?.message);
      if (!res.headersSent) res.writeHead(err instanceof URIError ? 400 : 500, { 'Content-Type': 'text/plain; charset=utf-8', ...SEC });
      res.end(err instanceof URIError ? 'Bad request' : 'Server error');
    });
  });
  const close = () => {
    for (const e of cache.values()) try { e.app.db.raw.close(); } catch { /* bỏ qua */ }
    try { pdb.raw.close(); } catch { /* bỏ qua */ }
    if (runtime.shared) { try { runtime.shared.close(); } catch { /* bỏ qua */ } runtime.shared = null; }
    runtime.detachRedis();
  };
  // Tắt êm: ngừng nhận kết nối mới, chờ yêu cầu đang chạy xong tối đa waitMs, rồi đóng hết. Việc nền ngừng ngay (không còn là leader).
  function drain(waitMs = 10e3) {
    runtime.draining = true;
    return new Promise((resolve) => {
      let done = false;
      const fin = () => { if (done) return; done = true; clearTimeout(t); resolve(); };
      const t = setTimeout(() => { try { server.closeAllConnections?.(); } catch { /* bỏ qua */ } fin(); }, waitMs); t.unref?.();
      if (!server.listening) return fin();
      server.close(() => fin());
      try { server.closeIdleConnections?.(); } catch { /* bỏ qua */ }
      const iv = setInterval(() => { try { server.closeIdleConnections?.(); } catch { /* bỏ qua */ } if (done) clearInterval(iv); }, 200); iv.unref?.();
    });
  }
  return { server, handle, pdb, tenants, routes, createTenant, createOwner, open, openAll, adoptLegacy, close, drain, FEATURES, STATUSES, planOf, edge };
}

module.exports = { createPlatform, openPlatformDb, DEFAULT_PLANS, FEATURES, STATUSES };
