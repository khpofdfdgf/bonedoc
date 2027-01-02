// Ứng dụng của MỘT phòng khám: router, xác thực, phân quyền, phạm vi khu vực, nhật ký, nạp module.
// Nhiều phòng khám: core/platform.js tạo một ứng dụng như thế này cho mỗi phòng khám (CSDL và khóa riêng).
//
// HỢP ĐỒNG MODULE (modules/<ten>.js):
//   module.exports = {
//     name: 'reception',
//     feature: 'crm',                 // (tuỳ chọn) tính năng gói thuê bao của cả module
//     migrate(db, ctx) {},            // tạo bảng riêng của module (CREATE TABLE IF NOT EXISTS)
//     routes(r, ctx) {},              // r.get/post/put/del(path, roles, handler, opts?)
//                                     //   opts: { maxBody: số byte, feature: 'delivery' }
//     menu: [{ key, label, roles, feature? }],  // tab giao diện; trang React: web/src/pages/<key>.jsx
//     permissions: { 'perm.key': { label: 'Mô tả', roles: ['manager'] } }  // (tuỳ chọn) quyền hạn riêng
//   }
// QUYỀN HẠN: mỗi tài khoản có NHIỀU vai trò và NHIỀU quyền hạn. Quyền hạn = mặc định theo vai trò (roles)
// + cấp thêm riêng cho người (grant) - thu hồi riêng (deny), lưu ở bảng user_permissions.
// Route/menu có thể khai báo 'perm:<key>' thay cho vai trò; trong handler dùng q.user.can('<key>').
// handler(q) nhận q = { user, body, query, params, ip, db, audit(action, entity, id, detail), legal, crypto, scope, tenant }
// và trả về object JSON. Ném lỗi bằng q.fail(status, message, extra).
// PHẠM VI KHU VỰC: q.scope (core/scope.js) — lọc dữ liệu theo khu vực và liên khu vực.
// KHÔNG giữ trạng thái gắn với db ở cấp module (biến ngoài hàm routes): một tiến trình chạy nhiều phòng khám.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const runtime = require('./runtime');
const { openDb } = require('./db');
const C = require('./crypto');
const legal = require('./legal');
const { makeScope } = require('./scope');
const { registerAccountRoutes, PARTNER_ROLES, partnerRoleOf } = require('./accounts');
const { createSessions, SESSION_PATHS } = require('./sessions');
const { describeUa } = require('./device');

const ROLES = {
  owner: 'Chủ phòng khám', admin: 'Quản trị khu vực', manager: 'Quản lý', doctor: 'Bác sĩ', nurse: 'Điều dưỡng',
  technician: 'Kỹ thuật viên', receptionist: 'Tiếp tân', pharmacist: 'Dược sĩ', cashier: 'Thu ngân',
  accountant: 'Kế toán', hr: 'Nhân sự', shipper: 'Giao hàng', partner: 'Đối tác', tech_admin: 'Quản trị kỹ thuật',
};
// Phạm vi từng vai trò (hiển thị ở trang Phân quyền; quyền thật nằm ở khai báo route).
// NGUYÊN TẮC: quản trị (owner, admin) KHÔNG tự động có quyền chuyên môn (bệnh án, kê đơn, thu tiền).
// Người cần cả hai thì gán thêm vai trò tương ứng (một tài khoản có thể có nhiều vai trò).
const ROLE_SCOPE = {
  owner: 'Đúng 1 tài khoản mỗi phòng khám, do admin hệ thống tạo. Toàn quyền quản trị mọi khu vực: khu vực, liên khu vực, admin khu vực, tài khoản, đối tác, cấu hình, sao lưu. Không tự có quyền chuyên môn.',
  admin: 'Quản trị khu vực được giao: tài khoản nhân viên và đối tác, chi nhánh, cấu hình, nhật ký, sao lưu, yêu cầu dữ liệu cá nhân. Không tạo admin khác. Không xem bệnh án, không kê đơn, không thu tiền.',
  manager: 'Xem báo cáo, duyệt (giảm giá, hoàn tiền, điều chỉnh kho, lịch làm việc), xem nhật ký.',
  doctor: 'Khám bệnh, bệnh án, chẩn đoán, kê đơn, chỉ định cận lâm sàng, hẹn tái khám, giấy tờ y tế. Cần chứng chỉ hành nghề còn hạn.',
  nurse: 'Đo sinh hiệu, hỗ trợ khám, hàng chờ, xem bệnh án của lượt đang khám.',
  technician: 'Danh sách chỉ định xét nghiệm/chẩn đoán hình ảnh, nhận mẫu, nhập và trả kết quả. Chỉ thấy thông tin hành chính tối thiểu và chỉ định, không xem toàn bộ bệnh án.',
  receptionist: 'Hồ sơ hành chính bệnh nhân, đăng ký khám, lấy số, lịch hẹn, tái khám, gọi nhắc. Không xem chẩn đoán, bệnh án.',
  pharmacist: 'Kho thuốc, phát thuốc theo đơn, nhà cung cấp, sổ thuốc kiểm soát đặc biệt, đóng gói đơn giao.',
  cashier: 'Thu phí, phiếu thu, tạm ứng, chốt ca, nhận tiền thu hộ của người giao hàng.',
  accountant: 'Bảng giá, hóa đơn điện tử, sổ quỹ, đối soát, công nợ, lương.',
  hr: 'Hồ sơ nhân viên, hợp đồng, ca, chấm công, kỳ lương.',
  shipper: 'Đơn giao thuốc được giao cho mình: nhận hàng, giao, chụp ảnh xác nhận, thu hộ, nộp tiền cuối ca.',
  partner: 'Tài khoản đối tác do admin tạo: chỉ vào cổng đối tác, chỉ thấy dữ liệu của chính đối tác.',
  tech_admin: 'Quản trị kỹ thuật & thiết bị: chỉnh sửa/sinh mã nguồn firmware Kiosk, biên dịch tại chỗ, nạp USB/Serial, quản lý thư viện .bin, OTA và cấp mã Kiosk. Không xem bệnh án, không kê đơn, không thu tiền.',
};
const ANY = '*';            // mọi người đã đăng nhập (trừ đối tác, xem PARTNER_ANY)
const PUBLIC = 'public';    // không cần đăng nhập (dùng rất hạn chế: đặt lịch online...)
const SESSION_HOURS = 8;
// Route ANY mà tài khoản đối tác được gọi.
// Thông báo đẩy (modules/push.js): đối tác đăng ký máy của mình; tin tới đối tác chỉ gửi theo danh sách người nhận cụ thể, không theo vai trò.
const PARTNER_ANY = new Set(['/api/me', '/api/auth/logout', '/api/auth/password', '/api/auth/2fa', '/api/auth/2fa/setup',
  '/api/auth/2fa/enable', '/api/auth/2fa/disable', '/api/auth/2fa/backup-codes',
  '/api/push/key', '/api/push/subscribe', '/api/push/unsubscribe', '/api/push/check', '/api/push/test',
  '/api/auth/sessions', '/api/auth/sessions/revoke', '/api/auth/sessions/revoke-others', '/api/auth/sessions/alerts/read']);   // phiên đăng nhập của chính mình
const SETUP_2FA_OK = new Set(['/api/me', '/api/auth/logout', '/api/auth/password', '/api/auth/2fa', '/api/auth/2fa/setup', '/api/auth/2fa/enable']);
// Phòng khám bị hạn chế do quá hạn thanh toán: tính năng bị khóa (mọi yêu cầu, hoặc chỉ ghi).
const RESTRICTED_ALL = new Set(['reports']);
const RESTRICTED_WRITE = new Set(['crm', 'partner_sales', 'api']);
// push: nhân viên đăng ký/hủy thông báo đẩy trên máy của mình (định danh thiết bị, không phải dữ liệu người bệnh).
const DPA_FREE = new Set(['core', 'admin', 'subscription', 'push', 'setup']);
const AUTH_PATHS = new Set(['/api/auth/login', '/api/auth/login/otp', '/api/auth/logout', '/api/auth/password', '/api/me',
  '/api/auth/2fa', '/api/auth/2fa/setup', '/api/auth/2fa/enable', '/api/auth/2fa/disable', '/api/auth/2fa/backup-codes', ...SESSION_PATHS]);

class HttpError extends Error { constructor(status, msg, extra) { super(msg); this.status = status; this.extra = extra; } }
const fail = (status, msg, extra) => { throw new HttpError(status, msg, extra); };   // extra: vd. { field: 'new_password' } để giao diện báo đúng ô

// Bản dựng giao diện React (cd web; npm.cmd run build). public/ (nếu có) chứa tệp tĩnh thêm ngoài bản dựng.
// Địa chỉ phần mềm nhân viên trên máy tính. Gốc / của nền tảng là trang giới thiệu (core/site-html.js).
const STAFF_PATH = '/quan-ly';
const WEB_DIST = process.env.WEB_DIST ? path.resolve(process.env.WEB_DIST) : path.join(__dirname, '..', 'web', 'dist');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8', '.webmanifest': 'application/manifest+json', '.mp4': 'video/mp4', '.webm': 'video/webm', '.ico': 'image/x-icon', '.json': 'application/json; charset=utf-8' };
const SEC = { 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'no-referrer',
  'Content-Security-Policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; frame-ancestors 'none'",
  'Permissions-Policy': 'camera=(self), geolocation=(self), microphone=(self), serial=(self)' };
// Chạy thật (NODE_ENV=production) hoặc sau proxy HTTPS: cookie Secure + HSTS. Bắt buộc dùng TLS khi triển khai.
const PROD = process.env.NODE_ENV === 'production' || !!process.env.HTTPS;
if (PROD) SEC['Strict-Transport-Security'] = 'max-age=31536000; includeSubDomains';
const MAX_BODY = Number(process.env.MAX_BODY_BYTES || 2e6);
const IDLE_MINUTES = Number(process.env.SESSION_IDLE_MINUTES || 30);

// IP thật: sau reverse proxy tin cậy (TRUST_PROXY=1) là phần tử cuối do proxy thêm vào X-Forwarded-For.
// Có X-Forwarded-For mà chưa đặt TRUST_PROXY: mọi người dùng chung IP của proxy (giới hạn theo IP khóa lẫn nhau). Báo MỘT lần (AU11, Đợt 8).
let xffWarned = false;
function clientIp(req) {
  const trust = process.env.TRUST_PROXY === '1';
  if (!trust && !xffWarned && req.headers['x-forwarded-for']) {
    xffWarned = true;
    console.warn('[mạng] Yêu cầu có X-Forwarded-For nhưng chưa đặt TRUST_PROXY=1: nếu máy chủ chạy sau MỘT reverse proxy tin cậy, hãy đặt TRUST_PROXY=1, nếu không mọi giới hạn theo IP dùng chung IP của proxy.');
  }
  const xff = trust ? String(req.headers['x-forwarded-for'] || '').split(',').map(s => s.trim()).filter(Boolean).pop() : null;
  return xff || req.socket.remoteAddress;
}

// Giới hạn thử sai (đăng nhập, mật khẩu hiện tại, mã 2FA): theo khóa, trong cửa sổ 15 phút.
// Một tiến trình: đếm trong bộ nhớ như cũ. Chạy nhiều tiến trình (runtime.shared, xem core/shared.js): đếm chung qua tệp runtime.db
// nên giới hạn đúng bằng một tiến trình (không yếu đi N lần). API vẫn ĐỒNG BỘ. Tên bộ đếm = vị trí dòng gọi + cửa sổ + phòng khám,
// giống nhau ở mọi tiến trình (hoặc đặt rõ qua opts.name).
function rateLimiter({ windowMs = 15 * 60e3, name } = {}) {
  const m = new Map();
  const site = name || (() => { const l = String(new Error().stack).split('\n')[3] || ''; return l.replace(/^.*[\\/](core|modules|platform)[\\/]/, '$1/').replace(/[()\s]|^at/g, ''); })();
  const ns = `rl|${runtime.scope}|${site}|${windowMs}`;
  const count = (k) => {
    if (runtime.shared) return runtime.shared.count(ns, k, windowMs);
    const now = Date.now(); const a = (m.get(k) || []).filter(t => now - t < windowMs); if (a.length) m.set(k, a); else m.delete(k); return a.length;
  };
  const timer = setInterval(() => { if (!runtime.shared) for (const k of [...m.keys()]) count(k); }, windowMs); timer.unref();
  return {
    count,
    note: (k) => { if (runtime.shared) return runtime.shared.note(ns, k, windowMs); count(k); (m.get(k) || m.set(k, []).get(k)).push(Date.now()); },
    clear: (k) => { if (runtime.shared) runtime.shared.clear(ns, k); m.delete(k); },
    MAX_PAIR: 5, MAX_IP: 30 };
}

// opts.key: khóa dữ liệu của phòng khám (Buffer 32 byte). opts.tenant: thông tin phòng khám do nền tảng giữ
// ({ code, name, status, plan_code, features, limits }), cập nhật tại chỗ khi nền tảng đổi. Không có tenant = chế độ một phòng khám.
function createApp(opts = {}) {
  const run = (fn) => C.runWithKey(opts.key, fn);
  return run(() => runtime.withScope(opts.tenant?.code, () => buildApp(opts)));
}

function buildApp({ dbFile, key, tenant = null, platform = null, modulesDir = path.join(__dirname, '..', 'modules'), publicDir = path.join(__dirname, '..', 'public'), webDir = WEB_DIST, log = console.log, bootstrapOwner = !tenant } = {}) {
  const staticDirs = [webDir, publicDir].filter(Boolean);
  const Cx = key ? C.forKey(key) : C;
  const db = openDb(dbFile, { crypto: Cx });
  const getTenant = () => tenant;
  const routes = [];
  const menus = [];
  const PERMS = {};   // key -> { label, roles, module }
  let curModule = 'core', curFeature = null;

  // ---- Quyền hạn
  const overridesOf = (userId) => db.all('SELECT perm, effect, expires_at, note, granted_by, granted_at FROM user_permissions WHERE user_id = ? ORDER BY perm', userId);
  const effectivePerms = (userId, roles, kind) => {
    const now = new Date().toISOString(), grant = new Set(), deny = new Set();
    for (const o of overridesOf(userId)) if (!o.expires_at || o.expires_at > now) (o.effect === 'deny' ? deny : grant).add(o.perm);
    return Object.keys(PERMS).filter(k => !deny.has(k) && (kind !== 'partner' || PERMS[k].roles.includes('partner'))
      && (grant.has(k) || PERMS[k].roles.some(x => roles.includes(x)))).sort();
  };
  // Danh sách truy cập: phần tử là vai trò ('doctor') hoặc quyền hạn ('perm:clinical.break_glass').
  const allowedBy = (user, list) => [].concat(list).some(x => String(x).startsWith('perm:') ? user.perms.includes(x.slice(5)) : user.roles.includes(x));
  const loadUser = (u) => {
    let roles = u.roles ? u.roles.split(',').filter(Boolean) : [];
    if (u.kind === 'owner') roles = [...new Set(['owner', 'admin', ...roles])];   // chủ phòng khám có mọi quyền quản trị
    if (u.kind === 'partner') roles = ['partner'];
    const user = { ...u, roles, isOwner: u.kind === 'owner', partner_role: partnerRoleOf(u) };   // vị trí trong đối tác (null với nhân viên)
    user.perms = effectivePerms(user.id, user.roles, u.kind);
    Object.defineProperty(user, 'can', { value: (p) => user.perms.includes(p) });          // không đưa vào JSON
    Object.defineProperty(user, 'allowed', { value: (list) => allowedBy(user, list) });
    return user;
  };
  const hasFeature = (f) => !f || !tenant || (tenant.features || []).includes(f);
  // Menu cho đối tác: roles có 'partner'; partner_types (tùy chọn) giới hạn loại đối tác, vd. ['logistics'];
  // partner_roles (tùy chọn) giới hạn vị trí trong đối tác (core/accounts.js PARTNER_ROLES), vd. ['doctor'].
  const visibleMenu = (m, user) => hasFeature(m.feature)
    && (user.kind === 'partner'
      ? Array.isArray(m.roles) && m.roles.includes('partner') && (!m.partner_types || [].concat(m.partner_types).includes(user.partner_type))
        && (!m.partner_roles || [].concat(m.partner_roles).includes(partnerRoleOf(user)))
      : (m.roles === ANY || user.allowed(m.roles)));
  // 2FA bắt buộc: khi chạy thật (hoặc cài đặt security.require_2fa = 1) với chủ, quản trị khu vực, đối tác mua thuốc.
  const require2fa = (u) => {
    const on = PROD || db.get("SELECT value FROM settings WHERE key = 'security.require_2fa'")?.value === '1';
    if (!on) return false;
    const roles = Array.isArray(u.roles) ? u.roles : String(u.roles || '').split(',');
    // + bác sĩ đọc phim của đối tác (ký báo cáo chẩn đoán hình ảnh)
    return u.kind === 'owner' || roles.includes('admin') || roles.includes('tech_admin') || (u.kind === 'partner' && (u.partner_type === 'buyer' || !!PARTNER_ROLES[u.partner_type]?.[partnerRoleOf(u)]?.license));
  };

  // opts (tùy chọn): { maxBody: số byte (tối đa 30 MB; route công khai giữ 32 KB), feature: tính năng gói thuê bao }
  const add = (method) => (p, roles, fn, ro = {}) => {
    if (typeof fn !== 'function') throw new Error(`route ${method} ${p}: thiếu handler`);
    const keys = [];
    const re = new RegExp('^' + p.replace(/:(\w+)/g, (_, k) => { keys.push(k); return '([^/]+)'; }) + '$');
    const maxBody = Number(ro.maxBody) > 0 ? Math.min(Number(ro.maxBody), 30e6) : null;
    routes.push({ method, re, keys, roles: roles === ANY || roles === PUBLIC ? roles : [].concat(roles), fn, path: p, maxBody,
      module: curModule, feature: 'feature' in ro ? ro.feature : curFeature, allowReadOnly: !!ro.allowReadOnly });
  };
  const r = { get: add('GET'), post: add('POST'), put: add('PUT'), del: add('DELETE'), ANY, PUBLIC };

  const audit = (user, ip) => (action, entity, id, detail) =>
    db.run('INSERT INTO audit_log(user_id, username, ip, action, entity, entity_id, detail) VALUES (?,?,?,?,?,?,?)',
      user?.id ?? null, user?.username ?? null, ip ?? null, action, entity ?? null, id == null ? null : String(id),
      detail == null ? null : (typeof detail === 'string' ? detail : JSON.stringify(detail)));

  // ---- Tài khoản đầu tiên (chế độ một phòng khám): chủ phòng khám, tên đăng nhập 'admin'.
  // Chế độ nhiều phòng khám: nền tảng tạo chủ phòng khám khi tạo phòng khám.
  if (bootstrapOwner && !db.get('SELECT 1 FROM users LIMIT 1')) {
    const pw = process.env.ADMIN_PASSWORD || C.randomToken().slice(0, 14);
    db.run("INSERT INTO users(username, full_name, password_hash, roles, kind, must_change_password) VALUES (?,?,?,?, 'owner', ?)",
      'admin', 'Chủ phòng khám', C.hashPassword(pw), 'owner,admin', process.env.ADMIN_PASSWORD ? 0 : 1);
    if (process.env.ADMIN_PASSWORD) log('[khởi tạo] Tài khoản admin dùng mật khẩu từ ADMIN_PASSWORD.');
    else {
      // Không in mật khẩu ra log: ghi vào tệp chỉ quản trị đọc, xóa sau khi đổi mật khẩu.
      const f = path.join(path.dirname(path.resolve(String(dbFile))), 'admin-initial-password.txt');
      try { fs.writeFileSync(f, pw + '\n', { mode: 0o600 }); log(`[khởi tạo] Mật khẩu admin ban đầu ở ${f}. Đổi mật khẩu rồi xóa tệp này.`); }
      catch { log('[khởi tạo] Không ghi được tệp mật khẩu; đặt ADMIN_PASSWORD và khởi tạo lại.'); }
    }
  }

  // ---- Xác thực
  const passwordOk = (pw) => typeof pw === 'string' && pw.length >= 10 && pw.length <= 200 && /[a-z]/i.test(pw) && /\d/.test(pw);
  // Chống dò mật khẩu: giới hạn theo (IP, tên đăng nhập) và theo IP, không khóa cứng tài khoản
  // (khóa cứng cho phép kẻ xấu khóa tài khoản quản trị từ xa).
  const rl = rateLimiter();
  const DUMMY_HASH = C.hashPassword(C.randomToken());
  const cookieOf = (token) => (token && tenant ? `${tenant.code}.${token}` : token);
  // opts: { login: true } khi là đăng nhập thật (so thiết bị, báo thiết bị lạ); { via: 'qr' } khi đăng nhập bằng mã QR.
  // Lưu thêm User-Agent (cắt ngắn) và nhãn thiết bị để người dùng thấy "đang đăng nhập ở đâu" (core/sessions.js).
  const newSession = (q, userId, opts = {}) => {
    const token = C.randomToken(), now = new Date(), ua = String(q.headers?.['user-agent'] || '').slice(0, 200), dev = describeUa(ua);
    db.run('INSERT INTO sessions(token_hash, user_id, created_at, expires_at, ip, last_seen, ua, device, via) VALUES (?,?,?,?,?,?,?,?,?)',
      C.sha256(token), userId, now.toISOString(), new Date(now.getTime() + SESSION_HOURS * 3600e3).toISOString(), q.ip, now.toISOString(), ua, dev.label, opts.via || 'password');
    q.setCookie(token);
    if (opts.login) sess.afterLogin(q, userId, dev, opts.via || 'password', C.sha256(token));
  };
  // Phiên đăng nhập, cảnh báo thiết bị lạ, đăng nhập bằng mã QR: toàn bộ trạng thái trong CSDL (core/sessions.js).
  const sess = createSessions({ db, C: Cx, fail, ANY, PUBLIC, audit, getTenant, getPlatform: () => platform, getServices: () => ctxRef?.services || {},
    idleMinutes: IDLE_MINUTES, getNewSession: () => newSession, log });
  sess.migrate();
  sess.registerRoutes(r);
  const accounts = registerAccountRoutes(r, { db, C: Cx, ROLES, ROLE_SCOPE, fail, ANY, PUBLIC, audit, passwordOk, rl, newSession, PERMS,
    effectivePerms, overridesOf, menus, routes, visibleMenu, getTenant, require2fa, legal, DUMMY_HASH, sessions: sess });

  // ---- Nạp module
  const { checkLicense } = require('./license');
  let ctxRef = null;
  const ctx = { db, crypto: Cx, legal, ROLES, fail, checkLicense: (userId, onDate) => checkLicense(db, userId, onDate),
    get tenant() { return tenant; }, scopeOf: (user) => makeScope(db, user), accounts, hasFeature,
    // services: hàm module đăng ký cho module khác gọi lúc xử lý yêu cầu (riêng từng phòng khám), vd.
    //   ctx.services.vouchers = { check, redeem }  (crm)   ->  ctx.services.vouchers?.redeem(...)  (finance)
    // Không gọi lúc nạp module (module khác có thể chưa nạp). Luôn dùng ?. và có đường lùi khi chưa có.
    services: {},
    // platform: { code, db } khi chạy nhiều phòng khám (null ở chế độ một phòng khám). Chỉ đọc/ghi dòng WHERE tenant_code = code.
    platform, sessions: sess };
  ctxRef = ctx;
  const files = fs.existsSync(modulesDir) ? fs.readdirSync(modulesDir).filter(f => f.endsWith('.js')).sort() : [];
  for (const f of files) {
    const m = require(path.join(modulesDir, f));
    curModule = m.name || f.replace(/\.js$/, ''); curFeature = m.feature || null;
    try { m.migrate?.(db, ctx); m.routes?.(r, ctx); } catch (e) { e.message = `[module ${f}] ${e.message}`; throw e; }
    // featureExempt: route của module vẫn chạy dù gói không có tính năng (vd. rút đồng ý, từ chối nhận tin: quyền của người bệnh).
    const exempt = new Set(m.featureExempt || []);
    for (const rt of routes) if (rt.module === curModule && exempt.has(rt.path)) rt.feature = null;
    for (const it of m.menu || []) menus.push({ ...it, module: m.name, feature: it.feature ?? m.feature ?? null });
    for (const [k, p] of Object.entries(m.permissions || {})) {
      const def = typeof p === 'string' ? { label: p, roles: [] } : { label: p.label || k, roles: [].concat(p.roles || []) };
      PERMS[k] = { ...def, module: m.name };
    }
  }
  curModule = 'core'; curFeature = null;
  for (const rt of routes) for (const x of Array.isArray(rt.roles) ? rt.roles : [])
    if (String(x).startsWith('perm:') && !PERMS[x.slice(5)]) throw new Error(`route ${rt.method} ${rt.path}: quyền ${x} chưa khai báo`);
  db.protectColumns();   // mã hóa SĐT, dị ứng, bệnh sử... (core/db.js ENCRYPTED)

  // ---- HTTP
  const handle = async (req, res) => {
    const url = new URL(req.url, 'http://x');
    const ip = clientIp(req);
    let cookie = null;
    const extraCookies = [];   // cookie phụ (vd. qrn của đăng nhập bằng mã QR): [{ name, value, maxAge, path }]
    const send = (code, obj, headers = {}) => {
      if (res.headersSent) return res.end();
      const h = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...SEC, ...headers };
      const secure = PROD || req.headers['x-forwarded-proto'] === 'https';
      const setC = [];
      if (cookie !== null) setC.push(`sid=${cookieOf(cookie)}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${cookie ? SESSION_HOURS * 3600 : 0}${secure ? '; Secure' : ''}`);
      for (const c of extraCookies) setC.push(`${c.name}=${c.value}; HttpOnly; SameSite=Strict; Path=${c.path}; Max-Age=${c.value ? c.maxAge : 0}${secure ? '; Secure' : ''}`);
      if (setC.length) h['Set-Cookie'] = setC;
      if (obj && obj.__raw) {
        h['Content-Type'] = obj.type;
        if (obj.filename) h['Content-Disposition'] = `attachment; filename="${String(obj.filename).replace(/[^\w.\-]/g, '_')}"`;
        // Tệp công khai (vd. ảnh trang web phòng khám) được phép cache; chỉ dạng "public, max-age=N" và khi không đặt cookie.
        if (cookie === null && typeof obj.cache === 'string' && /^public, max-age=\d{1,7}$/.test(obj.cache)) h['Cache-Control'] = obj.cache;
        res.writeHead(code, h); return res.end(obj.body);
      }
      res.writeHead(code, h); res.end(JSON.stringify(obj));
    };
    // Phần mềm nhân viên ở /quan-ly, IDE độc lập ở /ide (chạy cả nền tảng lẫn một phòng khám).
    if (!url.pathname.startsWith('/api/')) {
      const target = url.pathname === STAFF_PATH ? '/index.html' : (url.pathname === '/ide' || url.pathname === '/ide/' ? '/ide.html' : url.pathname);
      return serveStatic(target, res, staticDirs, req);
    }

    const route = routes.find(rt => rt.method === req.method && rt.re.test(url.pathname));
    if (!route) return send(404, { error: 'Không có API này' });
    // Chống CSRF: yêu cầu thay đổi dữ liệu phải có header X-Requested-With (trình duyệt khác nguồn không tự gửi được).
    if (req.method !== 'GET' && route.roles !== PUBLIC && req.headers['x-requested-with'] !== 'clinic') return send(403, { error: 'Thiếu header bảo vệ CSRF' });

    // Xác thực TRƯỚC khi đọc body: người chưa đăng nhập không làm tốn bộ nhớ/CPU.
    let sid = /(?:^|;\s*)sid=([^;]+)/.exec(req.headers.cookie || '')?.[1] || null;
    if (sid && tenant) sid = sid.startsWith(tenant.code + '.') ? sid.slice(tenant.code.length + 1) : null;   // phiên của phòng khám khác
    const tokenHash = sid ? C.sha256(sid) : null;
    let user = null;
    if (tokenHash) {
      const now = new Date();
      const s = db.get('SELECT * FROM sessions WHERE token_hash = ? AND expires_at > ?', tokenHash, now.toISOString());
      const idleOk = s && (!s.last_seen || now - new Date(s.last_seen) < IDLE_MINUTES * 60e3);
      if (s && !idleOk) db.run('DELETE FROM sessions WHERE token_hash = ?', tokenHash);
      const u = idleOk && db.get(`SELECT id, username, full_name, roles, branch_id, must_change_password, practice_license_no, kind, partner_type, partner_id, partner_role,
        expires_at, totp_enabled, email FROM users WHERE id = ? AND active = 1`, s.user_id);
      if (u && u.expires_at && u.expires_at <= now.toISOString()) db.run('DELETE FROM sessions WHERE user_id = ?', u.id);   // tài khoản hết hạn
      else if (u) { user = loadUser(u); db.run('UPDATE sessions SET last_seen = ? WHERE token_hash = ?', now.toISOString(), tokenHash); }
    }
    const st = tenant?.status;
    if ((st === 'suspended' || st === 'closed') && !['/api/auth/login', '/api/auth/logout'].includes(route.path)) {
      // API công khai: trả 404 giống mã phòng khám không có (core/platform.js), không lộ việc phòng khám bị khóa
      if (route.path.startsWith('/api/public/')) return send(404, { error: 'Không tìm thấy phòng khám' });
      return send(403, { error: 'Phòng khám đang bị tạm khóa trên nền tảng. Liên hệ quản trị hệ thống.', tenant_status: st });
    }
    if (route.roles !== PUBLIC) {
      if (!user) return send(401, { error: 'Chưa đăng nhập' });
      if (user.must_change_password && !['/api/auth/password', '/api/me', '/api/auth/logout'].includes(route.path)) return send(403, { error: 'Cần đổi mật khẩu trước', must_change_password: true });
      if (require2fa(user) && !user.totp_enabled && !SETUP_2FA_OK.has(route.path)) return send(403, { error: 'Cần bật xác thực 2 lớp (2FA) trước', must_setup_2fa: true });
      if (user.kind === 'partner' && route.roles === ANY && !PARTNER_ANY.has(route.path)) return send(403, { error: 'Tài khoản đối tác không dùng được chức năng này' });
      if (route.roles !== ANY && !user.allowed(route.roles)) {   // không có ngoại lệ cho quản trị
        audit(user, ip)('forbidden', 'route', `${req.method} ${route.path}`);
        return send(403, { error: 'Không có quyền' });
      }
    }
    // Gói thuê bao và tình trạng thanh toán của phòng khám
    if (!hasFeature(route.feature)) return send(402, { error: 'Gói thuê bao hiện tại chưa có tính năng này. Chủ phòng khám có thể nâng gói.', feature: route.feature });
    if (st === 'read_only' && req.method !== 'GET' && !AUTH_PATHS.has(route.path) && !route.allowReadOnly)
      return send(402, { error: 'Phòng khám đang ở chế độ chỉ đọc do quá hạn thanh toán. Vẫn xem và xuất được dữ liệu.', tenant_status: st });
    // Chưa chấp nhận Thỏa thuận xử lý dữ liệu (nhiều phòng khám): chưa ghi được dữ liệu cá nhân, sức khỏe.
    // Vẫn làm được: đăng nhập, tài khoản, khu vực (core), quản trị và quyền của chủ thể dữ liệu (admin), thuê bao.
    if (tenant?.dpaAccepted && req.method !== 'GET' && !DPA_FREE.has(route.module) && !AUTH_PATHS.has(route.path) && !tenant.dpaAccepted())
      return send(403, { error: 'Chủ phòng khám cần chấp nhận Thỏa thuận xử lý dữ liệu (trang Thuê bao & thanh toán) trước khi nhập dữ liệu.', need_dpa: true });
    if (st === 'restricted' && (RESTRICTED_ALL.has(route.feature) || (req.method !== 'GET' && RESTRICTED_WRITE.has(route.feature))))
      return send(402, { error: 'Tính năng tạm khóa do quá hạn thanh toán. Tiếp đón, khám, kê đơn, phát thuốc, thu tiền vẫn dùng được.', tenant_status: st });

    const limit = route.roles === PUBLIC ? 32e3 : (route.maxBody || MAX_BODY);
    if (Number(req.headers['content-length'] || 0) > limit) return send(413, { error: 'Dữ liệu quá lớn' });
    const chunks = []; let size = 0;
    for await (const c of req) { size += c.length; if (size > limit) return send(413, { error: 'Dữ liệu quá lớn' }); chunks.push(c); }
    const raw = Buffer.concat(chunks).toString('utf8');
    let body = {};
    try { body = raw ? JSON.parse(raw) : {}; } catch { return send(400, { error: 'JSON không hợp lệ' }); }
    if (body === null || typeof body !== 'object' || Array.isArray(body)) return send(400, { error: 'Dữ liệu phải là đối tượng JSON' });

    const m = url.pathname.match(route.re);
    const params = {};
    for (let i = 0; i < route.keys.length; i++) { const v = safeDecode(m[i + 1]); if (v === null) return send(400, { error: 'Đường dẫn không hợp lệ' }); params[route.keys[i]] = v; }
    // rawBody: thân yêu cầu gốc (chuỗi) để kiểm tra chữ ký webhook (Zalo...) đúng từng byte.
    const q = { user, body, rawBody: raw, params, query: Object.fromEntries(url.searchParams), ip, db, tokenHash, legal: legal.get(), crypto: Cx, tenant,
      headers: { host: req.headers.host, origin: req.headers.origin, 'user-agent': req.headers['user-agent'], 'x-forwarded-proto': req.headers['x-forwarded-proto'],
        'x-zevent-signature': req.headers['x-zevent-signature'] },   // chữ ký webhook Zalo OA (module zalobot kiểm tra trên q.rawBody)
      audit: audit(user, ip), fail, setCookie: (t) => { cookie = t; },
      setExtraCookie: (name, value, maxAge, p) => { extraCookies.push({ name, value, maxAge, path: p }); },
      getCookie: (name) => new RegExp('(?:^|;\\s*)' + name + '=([^;]+)').exec(req.headers.cookie || '')?.[1] || null, checkLicense: ctx.checkLicense,
      file: (b, type, filename, o = {}) => ({ __raw: true, body: b, type, filename, cache: o.cache }) };
    let scope;
    Object.defineProperty(q, 'scope', { get: () => (scope ??= user ? makeScope(db, user) : null) });
    try { send(200, await route.fn(q)); }
    catch (e) {
      if (e instanceof HttpError) return send(e.status, { ...(e.extra || {}), error: e.message });
      if (/UNIQUE constraint/.test(e.message)) return send(409, { error: 'Dữ liệu bị trùng' });
      if (/FOREIGN KEY|NOT NULL|CHECK constraint/.test(e.message)) { log('[dữ liệu]', req.method, url.pathname, e.message); return send(400, { error: 'Dữ liệu không hợp lệ' }); }
      log('[lỗi]', req.method, url.pathname, e); send(500, { error: 'Lỗi máy chủ' });
    }
  };
  const handleSafe = (req, res) => C.runWithKey(key, () => handle(req, res)).catch((e) => {
    log('[lỗi ngoài]', req.method, req.url, e?.message);
    if (!res.headersSent) res.writeHead(e instanceof URIError ? 400 : 500, { 'Content-Type': 'text/plain; charset=utf-8', ...SEC });
    res.end(e instanceof URIError ? 'Bad request' : 'Server error');
  });
  // Máy chủ riêng cho chế độ một phòng khám (và kiểm thử). Chế độ nhiều phòng khám dùng handleSafe qua core/platform.js.
  const server = http.createServer(handleSafe);
  return { server, handle: handleSafe, db, routes, menus, perms: PERMS, ctx, tenant };
}

function safeDecode(s) { try { return decodeURIComponent(s); } catch { return null; } }

// Tệp tĩnh: tìm lần lượt trong các thư mục (bản dựng React web/dist trước, rồi public/ nếu có).
// Tệp có mã băm trong tên ở /assets/ (Vite tạo) được lưu đệm lâu; ảnh của trang web công khai /site/img, /site/og (tên cố định, tạo bằng scripts/build-site-images.js) lưu 1 ngày; còn lại trình duyệt hỏi lại mỗi lần (no-cache + Last-Modified).
function serveStatic(p, res, dirs, req) {
  const rel = safeDecode(p);
  if (rel === null || rel.includes('\0')) { res.writeHead(400, SEC); return res.end('400'); }
  for (const dir of [].concat(dirs)) {
    const root = path.resolve(dir);
    const file = path.resolve(root, '.' + (p === '/' ? '/index.html' : rel));
    if (!file.startsWith(root + path.sep)) continue;
    let st;
    try { st = fs.statSync(file); } catch { continue; }
    if (st.isDirectory()) continue;
    const immutable = rel.startsWith('/assets/') && /-[A-Za-z0-9_-]{8}\.[a-z0-9]+$/i.test(rel);
    const h = { 'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream', ...SEC,
      'Cache-Control': immutable ? 'public, max-age=31536000, immutable' : /^\/site\/(img|og)\//.test(rel) ? 'public, max-age=86400' : 'no-cache', 'Last-Modified': st.mtime.toUTCString() };
    // Khung ứng dụng (phần mềm nhân viên /, app /app, /m, cổng /platform): không cho máy tìm kiếm lập chỉ mục (Đợt 9). Trang công khai do core/site-html.js trả.
    if (/^(index|patient|staff|platform|ide|app-offline|m-offline)\.html$/.test(path.basename(file))) h['X-Robots-Tag'] = 'noindex, nofollow';
    const ims = req && Date.parse(req.headers['if-modified-since'] || '');
    if (!immutable && ims && Math.floor(st.mtimeMs / 1000) * 1000 <= ims) { res.writeHead(304, h); return res.end(); }
    res.writeHead(200, h);
    return fs.createReadStream(file).pipe(res);
  }
  // Chưa dựng giao diện (web/dist trống): báo cách dựng thay vì trang 404 trắng.
  if (p === '/' || p === '/index.html' || p === '/platform.html' || p === '/patient.html' || p === '/staff.html' || p === '/ide.html') {
    res.writeHead(503, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', ...SEC });
    return res.end('<!doctype html><html lang="vi"><meta charset="utf-8"><title>Chưa dựng giao diện</title>'
      + '<body style="font-family:system-ui,sans-serif;max-width:560px;margin:60px auto;padding:0 16px;line-height:1.5">'
      + '<h2>Chưa dựng giao diện</h2><p>Máy chủ đang chạy nhưng chưa có giao diện React đã dựng (<code>web/dist</code>). Chạy:</p>'
      + '<pre style="background:#f3f5f7;padding:12px;border-radius:8px">cd web\nnpm.cmd ci\nnpm.cmd run build</pre><p>rồi tải lại trang.</p></body></html>');
  }
  res.writeHead(404, SEC); res.end('404');
}

module.exports = { createApp, ROLES, ROLE_SCOPE, ANY, PUBLIC, HttpError, serveStatic, clientIp, rateLimiter, SEC, PROD, MIME, WEB_DIST, STAFF_PATH };
