// Route của lõi: đăng nhập (2 bước khi bật 2FA), đổi mật khẩu, 2FA, tài khoản, quyền hạn riêng, khu vực, liên khu vực.
//
// QUY TẮC TÀI KHOẢN
// - Chủ phòng khám (kind='owner'): đúng 1 tài khoản, do nền tảng tạo. Có mọi quyền quản trị (vai trò 'owner' + 'admin').
//   Không ai trong phòng khám sửa, khóa, đặt lại mật khẩu hay 2FA của chủ; việc đó do admin hệ thống làm.
// - Quản trị khu vực (vai trò 'admin'): quản lý tài khoản nhân viên và đối tác có chi nhánh thuộc khu vực mình quản trị.
//   Không cấp vai trò admin/owner, không quản lý admin khác, không tự đổi vai trò/trạng thái của mình.
// - Đối tác (kind='partner'): chỉ admin tạo; chỉ có vai trò 'partner'; chỉ gọi được route có vai trò 'partner'.
const runtime = require('./runtime');
const T = require('./totp');
const QR = require('./qr');
const { ipBucket } = require('./ipbucket');
const { SCOPES, SCOPE_LABELS } = require('./scope');

const PARTNER_TYPES = {
  buyer: 'Đối tác mua thuốc', insurer: 'Bảo hiểm', lab: 'Xét nghiệm', imaging: 'Chẩn đoán hình ảnh (CT, MRI, X-quang)', corporate: 'Công ty hợp đồng',
  logistics: 'Vận chuyển', supplier: 'Nhà cung cấp', other: 'Khác',
};
// Vị trí trong đối tác (users.partner_role) theo loại đối tác. Loại không có ở đây: không chia vị trí (partner_role = null).
// Vị trí đầu tiên là mặc định (tài khoản cũ chưa có vị trí). license: vị trí hành nghề, bắt buộc có số chứng chỉ hành nghề (CCHN).
//   CĐHA: 'staff' tiếp nhận ca, chụp, tải ảnh, đối soát; 'doctor' bác sĩ đọc phim: đọc ảnh, viết và ký báo cáo (gồm cả việc của staff).
const PARTNER_ROLES = {
  imaging: {
    staff: { label: 'Tiếp nhận, kỹ thuật viên chụp' },
    doctor: { label: 'Bác sĩ đọc phim (chẩn đoán hình ảnh)', license: true },
  },
};
// Vị trí hiệu lực của một tài khoản: null với nhân viên và loại đối tác không chia vị trí; giá trị lạ/chưa có -> mặc định.
function partnerRoleOf(u) {
  const m = u && u.kind === 'partner' ? PARTNER_ROLES[u.partner_type] : null;
  if (!m) return null;
  return m[u.partner_role] ? u.partner_role : Object.keys(m)[0];
}
const NOT_BY_ADMIN = new Set(['owner', 'admin', 'tech_admin', 'partner']);   // admin khu vực không cấp được
const NOT_BY_OWNER = new Set(['owner', 'partner']);            // 'partner' chỉ gán qua kind=partner
const USER_COLS = 'id, username, full_name, roles, branch_id, kind, partner_type, partner_id, partner_role, practice_license_no, license_expires_at, active, expires_at, totp_enabled, email, phone_enc AS phone, must_change_password, created_at';

function registerAccountRoutes(r, env) {
  const { db, C, ROLES, ROLE_SCOPE, fail, ANY, PUBLIC, audit, passwordOk, rl, newSession, PERMS, effectivePerms, overridesOf,
    menus, routes, visibleMenu, getTenant, require2fa, legal, DUMMY_HASH } = env;
  const nowIso = () => new Date().toISOString();
  const splitRoles = (s) => (Array.isArray(s) ? s : String(s || '').split(',').filter(Boolean));
  const branchRegion = () => Object.fromEntries(db.all('SELECT id, region_id FROM branches').map(b => [b.id, b.region_id ?? 1]));
  const homeRegion = (u) => db.get('SELECT region_id FROM branches WHERE id = ?', u.branch_id || 1)?.region_id ?? 1;
  const userRow = (id) => db.get(`SELECT ${USER_COLS} FROM users WHERE id = ?`, Number(id));
  const iso = (v, field) => { if (v == null || v === '') return null; const t = Date.parse(v); if (isNaN(t)) fail(400, 'Ngày giờ không hợp lệ', { field }); return new Date(t).toISOString(); };

  // ---------- Ai quản lý được ai ----------
  function canManage(q, target) {
    if (!target || target.kind === 'owner') return false;
    if (q.user.isOwner) return true;
    if (!q.user.roles.includes('admin') || target.id === q.user.id) return false;
    if (splitRoles(target.roles).includes('admin')) return false;
    return q.scope.canAdminRegion(homeRegion(target));
  }
  const assertManage = (q, target) => {
    if (!target) fail(404, 'Không thấy người dùng');
    if (target.kind === 'owner') fail(403, 'Tài khoản chủ phòng khám chỉ do quản trị nền tảng thay đổi');
    if (!canManage(q, target)) fail(403, 'Bạn không quản lý tài khoản này (khác khu vực hoặc là quản trị viên)');
  };
  function cleanRoles(q, list, kind) {
    if (kind === 'partner') return ['partner'];
    let roles = [...new Set([].concat(list || []).map(String))].filter(x => ROLES[x]);
    if (kind === 'owner') roles = roles.filter(x => x !== 'owner');   // vai trò owner gắn với loại tài khoản, không cấp qua danh sách
    const bad = roles.filter(x => (q.user.isOwner ? NOT_BY_OWNER : NOT_BY_ADMIN).has(x));
    if (bad.length) fail(403, `Bạn không được cấp vai trò: ${bad.map(x => ROLES[x]).join(', ')}`, { field: 'roles' });
    return roles;
  }
  // Vai trò lưu cho chủ phòng khám: luôn có owner + admin; muốn bỏ quyền quản trị của chủ là lỗi.
  function ownerRoles(target, roles) {
    if (target.kind !== 'owner') return roles;
    if (!roles.includes('admin')) fail(409, 'Chủ phòng khám luôn có quyền quản trị; chỉ thêm/bớt được vai trò chuyên môn', { field: 'roles' });
    return [...new Set(['owner', 'admin', ...roles])];
  }
  function checkBranch(q, branchId) {
    const b = db.get('SELECT id, region_id FROM branches WHERE id = ?', Number(branchId));
    if (!b) fail(400, 'Chi nhánh không tồn tại', { field: 'branch_id' });
    if (!q.scope.canAdminRegion(b.region_id ?? 1)) fail(403, 'Chi nhánh này không thuộc khu vực bạn quản trị', { field: 'branch_id' });
    return b;
  }
  const activeCount = (partner) => db.get(`SELECT COUNT(*) n FROM users WHERE active = 1 AND ${partner ? "kind = 'partner'" : "kind <> 'partner'"}`).n;
  function checkLimit(partner) {
    const lim = getTenant()?.limits || {}, max = partner ? lim.partners : lim.users;
    if (max != null && activeCount(partner) >= max)
      fail(402, `Gói thuê bao cho tối đa ${max} tài khoản ${partner ? 'đối tác' : 'nhân viên'}. Nâng gói hoặc mua thêm.`, { limit: partner ? 'partners' : 'users' });
  }
  const killSessions = (id) => db.run('DELETE FROM sessions WHERE user_id = ?', id);
  // Tài khoản đối tác thấy mọi ca gửi tới đối tác đó, từ mọi chi nhánh, và ph_partners không có cột khu vực/chi nhánh.
  // Vì vậy chỉ chủ phòng khám hoặc admin quản trị MỌI khu vực được tạo / đổi định danh tài khoản đối tác.
  const globalAdmin = (q) => q.user.isOwner || q.scope.adminRegions().length >= db.get('SELECT COUNT(*) n FROM regions').n;
  const needGlobalAdmin = (q) => { if (!globalAdmin(q)) fail(403, 'Tài khoản đối tác xem được ca của mọi chi nhánh nên chỉ quản trị viên toàn phòng khám (mọi khu vực) được tạo hoặc đổi. Hãy nhờ quản trị viên toàn phòng khám.'); };
  const PH_TYPE = { insurer: 'insurance', corporate: 'other', supplier: 'other' };
  // Đối tác phải có trong danh bạ đối tác, còn hoạt động và đúng loại của tài khoản.
  function checkPartnerLink(ptype, pid) {
    if (pid == null || !Number.isInteger(pid) || pid <= 0) fail(400, 'Tài khoản đối tác phải chọn một đối tác', { field: 'partner_id' });
    if (!db.get("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'ph_partners'")) fail(409, 'Chưa có danh bạ đối tác để gắn tài khoản', { field: 'partner_id' });
    const p = db.get('SELECT id, types, active FROM ph_partners WHERE id = ?', pid);
    if (!p) fail(400, 'Không thấy đối tác này trong danh bạ đối tác', { field: 'partner_id' });
    if (!p.active) fail(409, 'Đối tác đã ngừng hợp tác, không gắn tài khoản được', { field: 'partner_id' });
    const need = PH_TYPE[ptype] || ptype;   // loại tài khoản đối tác -> loại trong danh bạ đối tác (ph_partners.types)
    if (!String(p.types || '').split(',').map(x => x.trim()).includes(need)) fail(400, `Đối tác này không thuộc loại "${PARTNER_TYPES[ptype] || ptype}"`, { field: 'partner_id' });
  }

  // ---------- Đăng nhập ----------
  const challenges = runtime.tempMap('login-challenge');   // mã thử thách 2FA -> { userId, exp, tries }; chạy nhiều tiến trình thì dùng chung (core/runtime.js)
  function verifySecond(u, code) {
    const c = String(code ?? '').trim();
    if (/^\d{6}$/.test(c)) {
      const step = T.verifyTotp(u.totp_secret, c);
      if (step != null && step > (u.totp_last_step || 0)) { db.run('UPDATE users SET totp_last_step = ? WHERE id = ?', step, u.id); return 'totp'; }
      return null;   // sai, hoặc dùng lại mã đã dùng
    }
    const rest = c ? T.useBackupCode(u.backup_codes, c) : null;
    if (rest != null) { db.run('UPDATE users SET backup_codes = ? WHERE id = ?', rest, u.id); return 'backup'; }
    return null;
  }
  function finishLogin(q, u, via) {
    db.run('UPDATE users SET failed_logins = 0, locked_until = NULL WHERE id = ?', u.id);
    db.run('DELETE FROM sessions WHERE expires_at < ?', nowIso());
    newSession(q, u.id, { login: true });   // login: so thiết bị, báo thiết bị lạ (core/sessions.js)
    audit(u, q.ip)('login', 'user', u.id, via ? { second_factor: via } : null);
    return { ok: true, must_change_password: !!u.must_change_password, must_setup_2fa: require2fa(u) && !u.totp_enabled };
  }
  // Ô "tên đăng nhập" nhận: tên đăng nhập, email (có @) hoặc SĐT (toàn số, +84...). Trả { rows, key }:
  // rows = các tài khoản khớp (đúng 1 mới đăng nhập được), key = chuỗi đã chuẩn hóa để giới hạn tần suất.
  function findLogin(raw) {
    const s = String(raw || '').trim();
    if (s.includes('@')) return { rows: db.all('SELECT * FROM users WHERE email_hash = em_hash(?)', s), key: s.toLowerCase(), kind: 'email' };
    if (/^\+?[\d\s.()-]{8,20}$/.test(s)) {
      // Thử TÊN ĐĂNG NHẬP đúng y trước (tên toàn số không bị SĐT của người khác che mất), rồi mới tới SĐT.
      const byName = db.all('SELECT * FROM users WHERE username = ?', s);
      if (byName.length) return { rows: byName, key: s.toLowerCase(), kind: 'phone' };
      const p = C.normPhone(s);
      return { rows: db.all('SELECT * FROM users WHERE phone_hash = ph_hash(?)', p), key: p, kind: 'phone' };
    }
    return { rows: db.all('SELECT * FROM users WHERE username = ?', s), key: s.toLowerCase(), kind: 'name' };
  }
  r.post('/api/auth/login', PUBLIC, (q) => {
    const username = String(q.body.username || '').slice(0, 100), password = String(q.body.password || '').slice(0, 200);
    const found = findLogin(username), u = found.rows.length === 1 ? found.rows[0] : null;
    // Khóa theo chuỗi đã chuẩn hóa VÀ theo tài khoản tìm được: đổi qua lại tên / email / SĐT không lách được giới hạn.
    const ib = ipBucket(q.ip) ?? q.ip;
    const pairKey = `p:${ib}|${found.key}`, acctKey = u ? `p:${ib}|#${u.id}` : null, ipKey = `i:${ib}`;
    // Khóa theo chuỗi nhập hoặc theo IP: 429. Khóa theo TÀI KHOẢN thì KHÔNG trả 429 riêng: trả đúng 401 như sai mật khẩu (không kiểm mật khẩu thật,
    // vẫn chạy kiểm giả) và đếm vào khóa theo chuỗi nhập, để người dò không phân biệt được hai định danh (tên / SĐT / email) có cùng tài khoản.
    if (rl.count(pairKey) >= rl.MAX_PAIR || rl.count(ipKey) >= rl.MAX_IP) fail(429, 'Đăng nhập sai quá nhiều lần. Thử lại sau 15 phút.');
    const acctLocked = !!acctKey && rl.count(acctKey) >= rl.MAX_PAIR;
    const ok = C.verifyPassword(password, u && !acctLocked ? u.password_hash : DUMMY_HASH) && !acctLocked;   // luôn chạy scrypt để không lộ tên tồn tại qua thời gian
    if (!u || !u.active || !ok) {
      rl.note(pairKey); rl.note(ipKey); if (acctKey && !acctLocked) rl.note(acctKey);
      if (u) db.run('UPDATE users SET failed_logins = failed_logins + 1 WHERE id = ?', u.id);
      // không ghi chuỗi nhập; trùng định danh (nhiều tài khoản) ghi lý do riêng để quản trị tra
      audit(null, q.ip)('login_failed', 'user', u?.id ?? null, u ? null : (found.rows.length > 1 ? 'ambiguous_identifier' : 'unknown_username'));
      fail(401, getTenant() ? 'Sai mã phòng khám, tên đăng nhập hoặc mật khẩu' : 'Sai tên đăng nhập hoặc mật khẩu', found.kind !== 'name' ? { hint: 'Đăng nhập bằng email hoặc số điện thoại không được thì dùng tên đăng nhập.' } : undefined);
    }
    rl.clear(pairKey); rl.clear(acctKey);
    const t = getTenant();
    if (t && ['suspended', 'closed'].includes(t.status)) fail(403, 'Phòng khám đang bị tạm khóa trên nền tảng. Liên hệ quản trị hệ thống.');
    if (u.expires_at && u.expires_at <= nowIso()) fail(403, 'Tài khoản đã hết hạn sử dụng. Liên hệ quản trị phòng khám.');
    if (u.totp_enabled) {
      const id = C.randomToken();
      challenges.set(id, { userId: u.id, exp: Date.now() + 5 * 60e3, tries: 0 });
      return { ok: false, need_otp: true, challenge: id };
    }
    return finishLogin(q, u);
  });
  r.post('/api/auth/login/otp', PUBLIC, (q) => {
    const id = String(q.body.challenge || ''), ch = challenges.get(id);
    if (!ch || ch.exp < Date.now()) fail(401, 'Phiên xác thực đã hết hạn. Đăng nhập lại.');
    if (++ch.tries > 5) { challenges.delete(id); fail(429, 'Nhập sai mã quá nhiều lần. Đăng nhập lại.'); }
    challenges.set(id, ch);
    const u = db.get('SELECT * FROM users WHERE id = ? AND active = 1', ch.userId);
    if (!u) { challenges.delete(id); fail(401, 'Đăng nhập lại.'); }
    const via = verifySecond(u, q.body.code);
    if (!via) { audit(u, q.ip)('login_otp_failed', 'user', u.id); fail(401, 'Mã xác thực không đúng', { field: 'code' }); }
    challenges.delete(id);
    return finishLogin(q, u, via);
  });
  r.post('/api/auth/logout', ANY, (q) => {
    db.run('DELETE FROM sessions WHERE token_hash = ?', q.tokenHash);
    q.audit('logout', 'user', q.user.id); q.setCookie(''); return { ok: true };
  });
  // Đổi mật khẩu của chính mình. Thứ tự kiểm tra: giới hạn thử -> mật khẩu hiện tại -> mật khẩu mới.
  const PW_RULE = 'Mật khẩu mới cần ít nhất 10 ký tự, có cả chữ và số';
  r.post('/api/auth/password', ANY, (q) => {
    const old_password = String(q.body.old_password ?? '').slice(0, 200), new_password = q.body.new_password;
    const u = db.get('SELECT * FROM users WHERE id = ?', q.user.id);
    const failKey = `c:${u.id}`;
    const reject = (reason, msg, field) => { q.audit('password_change_failed', 'user', u.id, { reason }); fail(400, msg, { field }); };
    if (rl.count(failKey) >= rl.MAX_PAIR) fail(429, 'Nhập sai mật khẩu hiện tại quá nhiều lần. Thử lại sau 15 phút.', { field: 'old_password' });
    if (!C.verifyPassword(old_password, u.password_hash)) { rl.note(failKey); reject('wrong_current', 'Mật khẩu hiện tại không đúng', 'old_password'); }
    rl.clear(failKey);
    if (!passwordOk(new_password)) reject('weak', PW_RULE, 'new_password');
    if (new_password === old_password) reject('same_as_current', 'Mật khẩu mới phải khác mật khẩu hiện tại', 'new_password');
    if (new_password.toLowerCase().includes(u.username.toLowerCase())) reject('contains_username', 'Mật khẩu mới không được chứa tên đăng nhập', 'new_password');
    db.run('UPDATE users SET password_hash = ?, must_change_password = 0 WHERE id = ?', C.hashPassword(new_password), u.id);
    killSessions(u.id);           // hủy mọi phiên cũ (kể cả phiên hiện tại) và cấp phiên mới
    newSession(q, u.id);
    q.audit('password_change', 'user', u.id); return { ok: true };
  });

  // ---------- 2FA của chính mình ----------
  r.get('/api/auth/2fa', ANY, (q) => {
    const u = db.get('SELECT totp_enabled, backup_codes FROM users WHERE id = ?', q.user.id);
    let left = 0; try { left = JSON.parse(u.backup_codes || '[]').length; } catch { /* rỗng */ }
    return { enabled: !!u.totp_enabled, required: require2fa(q.user), backup_left: left };
  });
  r.post('/api/auth/2fa/setup', ANY, (q) => {
    const u = db.get('SELECT username, totp_enabled FROM users WHERE id = ?', q.user.id);
    if (u.totp_enabled) fail(409, '2FA đang bật. Tắt trước khi cài lại.');
    const secret = T.newSecret();
    db.run('UPDATE users SET totp_secret = ?, totp_last_step = NULL WHERE id = ?', secret, q.user.id);
    const t = getTenant(), uri = T.otpauthUri(secret, (t ? t.code + ':' : '') + u.username, t ? `Phong kham ${t.code}` : 'Phong kham');
    return { secret, uri, qr_svg: QR.svg(uri, 4) };
  });
  r.post('/api/auth/2fa/enable', ANY, (q) => {
    const u = db.get('SELECT * FROM users WHERE id = ?', q.user.id);
    if (u.totp_enabled) fail(409, '2FA đang bật');
    if (!u.totp_secret) fail(400, 'Chưa tạo mã. Bấm "Cài đặt 2FA" trước.');
    const step = T.verifyTotp(u.totp_secret, q.body.code);
    if (step == null) fail(400, 'Mã không đúng. Kiểm tra giờ trên điện thoại rồi nhập mã mới.', { field: 'code' });
    const { codes, hashes } = T.newBackupCodes();
    db.run('UPDATE users SET totp_enabled = 1, totp_last_step = ?, backup_codes = ? WHERE id = ?', step, JSON.stringify(hashes), u.id);
    q.audit('2fa_enable', 'user', u.id);
    return { ok: true, backup_codes: codes };
  });
  r.post('/api/auth/2fa/disable', ANY, (q) => {
    if (require2fa(q.user)) fail(403, 'Tài khoản này bắt buộc dùng 2FA');
    const u = db.get('SELECT * FROM users WHERE id = ?', q.user.id);
    if (!u.totp_enabled) fail(409, '2FA đang tắt');
    if (!C.verifyPassword(String(q.body.password || ''), u.password_hash)) fail(400, 'Mật khẩu không đúng', { field: 'password' });
    if (!verifySecond(u, q.body.code)) fail(400, 'Mã xác thực không đúng', { field: 'code' });
    db.run('UPDATE users SET totp_enabled = 0, totp_secret = NULL, backup_codes = NULL, totp_last_step = NULL WHERE id = ?', u.id);
    q.audit('2fa_disable', 'user', u.id); return { ok: true };
  });
  r.post('/api/auth/2fa/backup-codes', ANY, (q) => {
    const u = db.get('SELECT * FROM users WHERE id = ?', q.user.id);
    if (!u.totp_enabled) fail(409, '2FA đang tắt');
    if (!verifySecond(u, q.body.code)) fail(400, 'Mã xác thực không đúng', { field: 'code' });
    const { codes, hashes } = T.newBackupCodes();
    db.run('UPDATE users SET backup_codes = ? WHERE id = ?', JSON.stringify(hashes), u.id);
    q.audit('2fa_backup_regenerate', 'user', u.id); return { backup_codes: codes };
  });

  // ---------- Thông tin phiên ----------
  r.get('/api/me', ANY, (q) => {
    const t = getTenant();
    return {
      user: { ...q.user, region_id: q.scope.home(), regions: q.scope.own(), owner: q.user.isOwner },
      roles: ROLES, partner_types: PARTNER_TYPES, partner_roles: PARTNER_ROLES,
      menu: menus.filter(m => visibleMenu(m, q.user)),
      tenant: t ? { code: t.code, name: t.name, status: t.status, plan_code: t.plan_code, plan_name: t.plan_name, features: t.features, limits: t.limits } : null,
      must_setup_2fa: require2fa(q.user) && !q.user.totp_enabled,
      // cảnh báo đăng nhập thiết bị lạ chưa xem (không tính cảnh báo do chính phiên này gây ra: người dùng vừa tự đăng nhập ở đây)
      login_alerts: db.get('SELECT COUNT(*) n FROM login_alerts WHERE user_id = ? AND read_at IS NULL AND (session_hash IS NULL OR session_hash <> ?)', q.user.id, q.tokenHash || '').n,
      scope: q.scope.summary(),
    };
  });
  r.get('/api/scope/me', ANY, (q) => q.scope.summary());
  // Ma trận phân quyền sinh tự động từ khai báo route: luôn khớp với code.
  r.get('/api/permissions', ['admin', 'manager'], () => ({
    roles: Object.entries(ROLES).map(([key, label]) => ({ key, label, scope: ROLE_SCOPE[key] || '' })),
    menus: menus.map(m => ({ key: m.key, label: m.label, module: m.module, feature: m.feature || null, roles: m.roles === ANY ? ['*'] : [].concat(m.roles) })),
    routes: routes.map(rt => ({ method: rt.method, path: rt.path, feature: rt.feature || null, roles: rt.roles === ANY ? ['*'] : rt.roles === PUBLIC ? ['public'] : rt.roles })),
    permissions: Object.entries(PERMS).map(([key, p]) => ({ key, ...p })),
    partner_types: PARTNER_TYPES, partner_roles: PARTNER_ROLES, scopes: SCOPES.map(k => ({ key: k, label: SCOPE_LABELS[k] })),
  }));

  // ---------- Email / SĐT của tài khoản (đăng nhập được bằng chúng) ----------
  // Trả { email, phone_enc } đã chuẩn hóa (null = bỏ trống). Email và SĐT duy nhất trong phòng khám (không tính tài khoản exceptId).
  function cleanContact({ email, phone }, exceptId) {
    const out = {};
    if (email !== undefined) {
      const e = String(email ?? '').trim().slice(0, 120);
      if (e && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)) fail(400, 'Email không hợp lệ', { field: 'email' });
      if (e && db.get('SELECT 1 FROM users WHERE email_hash = em_hash(?) AND id <> ?', e, exceptId ?? 0)) fail(409, 'Email này đã dùng cho tài khoản khác', { field: 'email' });
      out.email = e || null;
    }
    if (phone !== undefined) {
      const p = C.normPhone(String(phone ?? '').trim().slice(0, 30));
      if (p && !/^0[35789]\d{8}$/.test(p)) fail(400, 'Số điện thoại di động không hợp lệ (vd. 0912345678)', { field: 'phone' });
      // trùng SĐT của người khác, hoặc trùng TÊN ĐĂNG NHẬP toàn số của người khác (nếu không, chuỗi đó sẽ trỏ nhầm vào tài khoản này)
      if (p && (db.get('SELECT 1 FROM users WHERE phone_hash = ph_hash(?) AND id <> ?', p, exceptId ?? 0) || db.get('SELECT 1 FROM users WHERE username = ? AND id <> ?', p, exceptId ?? 0))) fail(409, 'Số điện thoại này đã dùng cho tài khoản khác', { field: 'phone' });
      out.phone_enc = p || null;
    }
    return out;
  }
  // Email / SĐT đăng nhập của chính mình (SĐT giải mã chỉ khi mở màn này, không đưa vào /api/me).
  r.get('/api/auth/contact', ANY, (q) => { const n = userRow(q.user.id); return { email: n.email || null, phone: n.phone || null }; });
  // Tự sửa email / SĐT của mình: cần mật khẩu hiện tại (email / SĐT là định danh đăng nhập). Nhân viên; đối tác nhờ quản trị sửa (PARTNER_ANY không mở).
  r.post('/api/auth/contact', ANY, (q) => {
    const u = db.get('SELECT * FROM users WHERE id = ?', q.user.id), failKey = `c:${u.id}`;
    if (rl.count(failKey) >= rl.MAX_PAIR) fail(429, 'Nhập sai mật khẩu quá nhiều lần. Thử lại sau 15 phút.', { field: 'password' });
    if (!C.verifyPassword(String(q.body.password ?? '').slice(0, 200), u.password_hash)) { rl.note(failKey); q.audit('contact_change_failed', 'user', u.id); fail(400, 'Mật khẩu không đúng', { field: 'password' }); }
    rl.clear(failKey);
    const sets = cleanContact({ email: q.body.email, phone: q.body.phone }, u.id), keys = Object.keys(sets);
    if (!keys.length) fail(400, 'Không có gì để sửa');
    db.run(`UPDATE users SET ${keys.map(k => k + ' = ?').join(', ')} WHERE id = ?`, ...keys.map(k => sets[k]), u.id);
    q.audit('contact_change', 'user', u.id, { email: 'email' in sets, phone: 'phone_enc' in sets });   // không ghi giá trị
    const n = userRow(u.id);
    return { ok: true, email: n.email, phone: n.phone };
  });

  // ---------- Tài khoản ----------
  r.get('/api/users', ['admin', 'manager', 'hr'], (q) => {
    const rows = db.all(`SELECT ${USER_COLS} FROM users ORDER BY id`);
    if (q.user.isOwner) return rows;
    const br = branchRegion(), see = new Set([...q.scope.adminRegions(), ...q.scope.regions('staff')]);
    return rows.filter(u => u.id === q.user.id || see.has(br[u.branch_id || 1] ?? 1));
  });
  r.get('/api/users/lookup', ANY, (q) => {   // danh sách gọn (để chọn bác sĩ...): nhân viên đang hoạt động, không gồm đối tác
    const role = q.query.role, br = branchRegion();
    return db.all("SELECT id, full_name, roles, branch_id FROM users WHERE active = 1 AND kind <> 'partner'")
      .filter(u => !role || splitRoles(u.roles).includes(role))
      .map(u => ({ id: u.id, full_name: u.full_name, branch_id: u.branch_id, region_id: br[u.branch_id || 1] ?? 1 }));
  });
  r.post('/api/users', ['admin'], (q) => {
    const b = q.body, partner = b.kind === 'partner';
    if (partner) needGlobalAdmin(q);
    const username = String(b.username || '').trim();
    if (!/^[A-Za-z0-9._-]{3,50}$/.test(username)) fail(400, 'Tên đăng nhập 3-50 ký tự: chữ không dấu, số, dấu chấm, gạch', { field: 'username' });
    if (!String(b.full_name || '').trim()) fail(400, 'Thiếu họ tên', { field: 'full_name' });
    if (!passwordOk(b.password)) fail(400, 'Mật khẩu cần ít nhất 10 ký tự, có chữ và số', { field: 'password' });
    if (db.get('SELECT 1 FROM users WHERE username = ?', username)) fail(409, 'Tên đăng nhập đã tồn tại', { field: 'username' });
    // tên đăng nhập toàn số mà trùng SĐT đã có của tài khoản khác: đăng nhập bằng chuỗi đó sẽ lẫn giữa hai tài khoản
    if (/^\d+$/.test(username) && db.get('SELECT 1 FROM users WHERE phone_hash = ph_hash(?)', C.normPhone(username))) fail(409, 'Tên đăng nhập trùng số điện thoại của tài khoản khác', { field: 'username' });
    const branch = checkBranch(q, b.branch_id || q.user.branch_id || 1);
    const roles = cleanRoles(q, b.roles, partner ? 'partner' : 'staff');
    let ptype = null, pid = null, prole = null, lic = partner ? null : (b.practice_license_no || null), licExp = null;
    if (partner) {
      ptype = String(b.partner_type || '');
      if (!PARTNER_TYPES[ptype]) fail(400, 'Loại đối tác không hợp lệ', { field: 'partner_type' });
      pid = b.partner_id != null && b.partner_id !== '' ? Number(b.partner_id) : null;
      checkPartnerLink(ptype, pid);
      ({ prole, lic, licExp } = partnerPosition(ptype, b.partner_role, b.practice_license_no, b.license_expires_at));
    }
    const contact = cleanContact({ email: b.email, phone: b.phone });
    checkLimit(partner);
    const { id } = db.run(`INSERT INTO users(username, full_name, password_hash, roles, branch_id, practice_license_no, license_expires_at, kind, partner_type, partner_id, partner_role, expires_at, email, phone_enc)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, username, String(b.full_name).trim(), C.hashPassword(b.password), roles.join(','), branch.id,
      lic, licExp, partner ? 'partner' : 'staff', ptype, pid, prole, iso(b.expires_at, 'expires_at'), contact.email ?? null, contact.phone_enc ?? null);
    q.audit('create', 'user', id, { roles: roles.join(','), kind: partner ? 'partner' : 'staff', partner_type: ptype, partner_role: prole, branch_id: branch.id });
    return { id };
  });
  // Vị trí + CCHN của tài khoản đối tác: vị trí phải thuộc loại đối tác; vị trí hành nghề (license) bắt buộc có CCHN.
  // Loại đối tác không chia vị trí: không lưu vị trí, không lưu CCHN.
  // licenseExpires: hạn CCHN 'YYYY-MM-DD' (tùy chọn; ký báo cáo bị chặn khi quá hạn, core/license.js).
  function partnerPosition(ptype, role, license, licenseExpires) {
    const m = PARTNER_ROLES[ptype];
    if (!m) return { prole: null, lic: null, licExp: null };
    const r = role == null || role === '' ? Object.keys(m)[0] : String(role);
    if (!m[r]) fail(400, `Vị trí trong đối tác không hợp lệ (${Object.keys(m).join(', ')})`, { field: 'partner_role' });
    const lic = String(license ?? '').trim().slice(0, 40) || null;
    if (m[r].license && !lic) fail(400, `Vị trí "${m[r].label}" cần số chứng chỉ hành nghề`, { field: 'practice_license_no' });
    const e = licenseExpires == null || licenseExpires === '' ? null : String(licenseExpires).slice(0, 10);
    if (e && !(/^\d{4}-\d{2}-\d{2}$/.test(e) && !isNaN(Date.parse(e)))) fail(400, 'Hạn chứng chỉ hành nghề không hợp lệ (YYYY-MM-DD)', { field: 'license_expires_at' });
    return { prole: r, lic, licExp: lic ? e : null };
  }
  r.put('/api/users/:id', ['admin'], (q) => {
    const b = q.body, id = Number(q.params.id), cur = userRow(id);
    if (!cur) fail(404, 'Không thấy người dùng');
    if (id === q.user.id) {
      // Chính mình: chỉ sửa họ tên, email. Chủ phòng khám tự thêm/bớt được vai trò chuyên môn và số CCHN của mình
      // (vd. chủ đồng thời là bác sĩ); quyền quản trị của chủ luôn giữ nguyên.
      const ok = ['full_name', 'email', 'phone', ...(cur.kind === 'owner' ? ['roles', 'practice_license_no'] : [])];
      const extra = Object.keys(b).filter(k => !ok.includes(k));
      if (extra.length) fail(403, b.password ? 'Dùng nút "Đổi mật khẩu" để đổi mật khẩu của chính mình' : 'Không tự đổi vai trò, chi nhánh hoặc trạng thái của chính mình');
    } else assertManage(q, cur);
    // Tài khoản đối tác: admin khu vực chỉ được khóa (active = false); mọi thay đổi khác (kể cả đặt lại mật khẩu) cần admin toàn phòng khám.
    if (cur.kind === 'partner' && !globalAdmin(q) && Object.keys(b).some(k => !(k === 'active' && !b.active))) needGlobalAdmin(q);
    const sets = {};
    if (b.roles !== undefined) sets.roles = ownerRoles(cur, cleanRoles(q, b.roles, cur.kind)).join(',');
    if (b.branch_id !== undefined) sets.branch_id = checkBranch(q, b.branch_id).id;
    if (b.full_name !== undefined) { if (!String(b.full_name).trim()) fail(400, 'Thiếu họ tên', { field: 'full_name' }); sets.full_name = String(b.full_name).trim(); }
    // Chỉ kiểm khi email / SĐT thật sự đổi (dữ liệu cũ có thể trùng; lưu lại vai trò không được bị chặn vì việc đó).
    const chEmail = b.email !== undefined && String(b.email ?? '').trim().toLowerCase() !== String(cur.email ?? '').toLowerCase();
    const chPhone = b.phone !== undefined && C.normPhone(b.phone) !== C.normPhone(cur.phone);
    // Chính mình mà email / SĐT thật sự đổi: phải qua nút "Email, số điện thoại đăng nhập" (cần mật khẩu hiện tại, /api/auth/contact). Giá trị không đổi thì bỏ qua.
    if (id === q.user.id && (chEmail || chPhone)) fail(403, 'Dùng nút "Email, số điện thoại đăng nhập" ở thanh trên để đổi email, SĐT của chính mình');
    Object.assign(sets, cleanContact({ email: chEmail ? b.email : undefined, phone: chPhone ? b.phone : undefined }, id));
    if (b.practice_license_no !== undefined && cur.kind !== 'partner') sets.practice_license_no = b.practice_license_no || null;
    if (cur.kind === 'partner' && (b.partner_role !== undefined || b.practice_license_no !== undefined || b.license_expires_at !== undefined)) {   // vị trí trong đối tác + CCHN + hạn CCHN
      const p = partnerPosition(cur.partner_type, b.partner_role !== undefined ? b.partner_role : cur.partner_role,
        b.practice_license_no !== undefined ? b.practice_license_no : cur.practice_license_no,
        b.license_expires_at !== undefined ? b.license_expires_at : cur.license_expires_at);
      sets.partner_role = p.prole; sets.practice_license_no = p.lic; sets.license_expires_at = p.licExp;
    }
    if (b.expires_at !== undefined) sets.expires_at = iso(b.expires_at, 'expires_at');
    if (b.partner_id !== undefined && cur.kind === 'partner') {
      sets.partner_id = b.partner_id == null || b.partner_id === '' ? null : Number(b.partner_id);
      checkPartnerLink(cur.partner_type, sets.partner_id);
    }
    if (b.active !== undefined) { if (b.active && !cur.active) checkLimit(cur.kind === 'partner'); sets.active = b.active ? 1 : 0; }
    if (b.password) {
      // Đặt lại mật khẩu cho NGƯỜI KHÁC: mật khẩu tạm, buộc đổi khi đăng nhập.
      if (!passwordOk(b.password)) fail(400, 'Mật khẩu cần ít nhất 10 ký tự, có cả chữ và số', { field: 'password' });
      sets.password_hash = C.hashPassword(b.password); sets.must_change_password = 1;
    }
    if (b.reset_2fa) Object.assign(sets, { totp_enabled: 0, totp_secret: null, backup_codes: null, totp_last_step: null });
    const keys = Object.keys(sets);
    if (keys.length) db.run(`UPDATE users SET ${keys.map(k => k + ' = ?').join(', ')} WHERE id = ?`, ...keys.map(k => sets[k]), id);
    // Khóa, đặt lại mật khẩu, đặt lại 2FA: đăng xuất mọi phiên đang mở của người đó.
    // (Vai trò, chi nhánh, hạn dùng được đọc lại ở mỗi yêu cầu nên có hiệu lực ngay, không cần đăng xuất.)
    // Đổi định danh đối tác (đối tác, vị trí, CCHN, hạn CCHN) cũng hủy phiên: quyền cũ không được giữ lại.
    // Người khác sửa tài khoản (bất kỳ trường nào thật sự đổi): đăng xuất mọi phiên của người đó, đăng nhập lại mới dùng tiếp.
    const changed = keys.filter(k => k === 'password_hash' || String(sets[k] ?? '') !== String(cur[k] ?? ''));
    const loggedOut = id !== q.user.id && (changed.length > 0 || !!b.reset_2fa);
    if (loggedOut) killSessions(id);
    q.audit('update', 'user', id, { ...b, password: b.password ? '***' : undefined, email: b.email ? '***' : b.email, phone: b.phone ? '***' : b.phone, logged_out: loggedOut || undefined });   // không ghi email / SĐT rõ
    return { ok: true, logged_out: loggedOut };
  });

  // ---------- Quyền hạn riêng của từng tài khoản ----------
  r.get('/api/users/:id/permissions', ['admin', 'manager'], (q) => {
    const u = userRow(q.params.id);
    if (!u) fail(404, 'Không thấy người dùng');
    if (!q.user.isOwner && u.id !== q.user.id && !q.scope.adminRegions().concat(q.scope.regions('staff')).includes(homeRegion(u))) fail(403, 'Tài khoản thuộc khu vực khác');
    const roles = splitRoles(u.roles);
    return { user_id: u.id, roles, overrides: overridesOf(u.id), effective: effectivePerms(u.id, roles, u.kind),
      available: Object.entries(PERMS).filter(([, p]) => u.kind !== 'partner' || p.roles.includes('partner'))
        .map(([key, p]) => ({ key, ...p, by_role: p.roles.some(x => roles.includes(x)) })) };
  });
  // Thay toàn bộ quyền riêng: { grant: ['k' | {perm, expires_at, note}], deny: [...] }
  r.put('/api/users/:id/permissions', ['admin'], (q) => {
    const id = Number(q.params.id), target = userRow(id);
    if (!target) fail(404, 'Không thấy người dùng');
    if (id === q.user.id) fail(403, 'Không tự cấp hoặc thu hồi quyền của chính mình; cần một quản trị viên khác');
    assertManage(q, target);
    if (target.kind === 'partner') needGlobalAdmin(q);   // quyền của tài khoản đối tác áp lên ca mọi chi nhánh
    const norm = (x) => typeof x === 'string' ? { perm: x } : (x && typeof x === 'object' ? x : {});
    const items = [...[].concat(q.body.grant || []).map(x => ({ ...norm(x), effect: 'grant' })), ...[].concat(q.body.deny || []).map(x => ({ ...norm(x), effect: 'deny' }))];
    const seen = new Set();
    for (const it of items) {
      if (!PERMS[it.perm]) fail(400, `Quyền hạn không tồn tại: ${String(it.perm).slice(0, 80)}`);
      if (target.kind === 'partner' && it.effect === 'grant' && !PERMS[it.perm].roles.includes('partner')) fail(400, 'Tài khoản đối tác chỉ nhận quyền hạn dành cho đối tác');
      if (seen.has(it.perm)) fail(400, `Quyền ${it.perm} vừa cấp vừa thu hồi`);
      seen.add(it.perm);
      if (it.expires_at != null && (typeof it.expires_at !== 'string' || isNaN(Date.parse(it.expires_at)))) fail(400, `expires_at không hợp lệ (${it.perm})`);
    }
    const before = overridesOf(id);
    db.tx(() => {
      db.run('DELETE FROM user_permissions WHERE user_id = ?', id);
      for (const it of items) db.run('INSERT INTO user_permissions(user_id, perm, effect, expires_at, note, granted_by) VALUES (?,?,?,?,?,?)',
        id, it.perm, it.effect, it.expires_at ? new Date(it.expires_at).toISOString() : null, it.note ? String(it.note).slice(0, 300) : null, q.user.id);
    });
    // Quyền hạn đổi: đăng xuất người đó để phiên mới nhận đúng quyền.
    const key = (o) => `${o.effect}:${o.perm}:${o.expires_at ? new Date(o.expires_at).toISOString() : ''}`;
    const loggedOut = before.map(key).sort().join('|') !== items.map(key).sort().join('|');
    if (loggedOut) killSessions(id);
    q.audit('set_permissions', 'user', id, { before: before.map(o => `${o.effect}:${o.perm}`), after: items.map(o => `${o.effect}:${o.perm}`), logged_out: loggedOut || undefined });
    return { ok: true, logged_out: loggedOut, effective: effectivePerms(id, splitRoles(target.roles), target.kind) };
  });

  // ---------- Khu vực ----------
  r.get('/api/regions', ANY, (q) => {
    const br = db.all('SELECT id, code, name, region_id, active FROM branches ORDER BY id');
    const admins = db.all("SELECT u.id, u.full_name, u.branch_id FROM users u WHERE u.active = 1 AND u.kind <> 'partner' AND (',' || u.roles || ',') LIKE '%,admin,%'");
    const extra = db.all('SELECT user_id, region_id FROM user_regions WHERE is_admin = 1');
    const regionOf = Object.fromEntries(br.map(b => [b.id, b.region_id ?? 1]));
    return db.all('SELECT * FROM regions ORDER BY id').map(rg => ({
      ...rg, branches: br.filter(b => (b.region_id ?? 1) === rg.id),
      admins: admins.filter(a => (regionOf[a.branch_id || 1] ?? 1) === rg.id || extra.some(x => x.user_id === a.id && x.region_id === rg.id)).map(a => ({ id: a.id, full_name: a.full_name })),
      mine: q.scope.own().includes(rg.id), can_admin: q.scope.canAdminRegion(rg.id),
    }));
  });
  r.post('/api/regions', ['owner'], (q) => {
    const code = String(q.body.code || '').trim().toUpperCase(), name = String(q.body.name || '').trim();
    if (!/^[A-Z0-9_-]{1,20}$/.test(code)) fail(400, 'Mã khu vực 1-20 ký tự: chữ in hoa không dấu, số', { field: 'code' });
    if (!name) fail(400, 'Thiếu tên khu vực', { field: 'name' });
    const max = getTenant()?.limits?.regions, n = db.get('SELECT COUNT(*) n FROM regions WHERE active = 1').n;
    if (max != null && n >= max) fail(402, `Gói thuê bao cho tối đa ${max} khu vực. Nâng gói hoặc mua thêm khu vực.`, { limit: 'regions' });
    const { id } = db.run('INSERT INTO regions(code, name) VALUES (?,?)', code, name);
    q.audit('create', 'region', id, { code, name }); return { id };
  });
  r.put('/api/regions/:id', ['owner'], (q) => {
    const id = Number(q.params.id), rg = db.get('SELECT * FROM regions WHERE id = ?', id);
    if (!rg) fail(404, 'Không thấy khu vực');
    if (q.body.name !== undefined) { if (!String(q.body.name).trim()) fail(400, 'Thiếu tên khu vực', { field: 'name' }); db.run('UPDATE regions SET name = ? WHERE id = ?', String(q.body.name).trim(), id); }
    if (q.body.active !== undefined) {
      if (!q.body.active && db.get('SELECT 1 FROM branches WHERE region_id = ? AND COALESCE(active, 1) = 1', id)) fail(409, 'Khu vực còn chi nhánh đang hoạt động: chuyển hoặc ngừng chi nhánh trước');
      if (q.body.active && !rg.active) { const max = getTenant()?.limits?.regions; if (max != null && db.get('SELECT COUNT(*) n FROM regions WHERE active = 1').n >= max) fail(402, `Gói thuê bao cho tối đa ${max} khu vực.`, { limit: 'regions' }); }
      db.run('UPDATE regions SET active = ? WHERE id = ?', q.body.active ? 1 : 0, id);
    }
    q.audit('update', 'region', id, q.body); return { ok: true };
  });
  r.put('/api/branches/:id/region', ['owner'], (q) => {
    const id = Number(q.params.id), rid = Number(q.body.region_id);
    if (!db.get('SELECT 1 FROM branches WHERE id = ?', id)) fail(404, 'Không thấy chi nhánh');
    if (!db.get('SELECT 1 FROM regions WHERE id = ? AND active = 1', rid)) fail(400, 'Khu vực không tồn tại hoặc đã ngừng', { field: 'region_id' });
    const old = db.get('SELECT region_id FROM branches WHERE id = ?', id).region_id;
    db.run('UPDATE branches SET region_id = ? WHERE id = ?', rid, id);
    q.audit('move_branch', 'branch', id, { from_region: old, to_region: rid }); return { ok: true };
  });

  // ---------- Liên khu vực ----------
  const linkOut = (l) => ({ ...l, scopes: String(l.scopes).split(',').filter(Boolean),
    region_ids: db.all('SELECT region_id FROM region_link_members WHERE link_id = ? ORDER BY region_id', l.id).map(x => x.region_id) });
  r.get('/api/region-links', ['admin', 'manager'], () => ({
    links: db.all('SELECT * FROM region_links ORDER BY active DESC, id').map(linkOut),
    scopes: SCOPES.map(k => ({ key: k, label: SCOPE_LABELS[k] })),
  }));
  function saveLink(q, id) {
    const b = q.body;
    const regionIds = [...new Set([].concat(b.region_ids || []).map(Number))].sort((a, c) => a - c);
    const scopes = [...new Set([].concat(b.scopes || []).map(String))];
    if (regionIds.length < 2) fail(400, 'Nhóm liên kết cần ít nhất 2 khu vực', { field: 'region_ids' });
    const codes = regionIds.map(rid => db.get('SELECT code FROM regions WHERE id = ? AND active = 1', rid)?.code || fail(400, `Khu vực ${rid} không tồn tại hoặc đã ngừng`, { field: 'region_ids' }));
    if (!scopes.length || scopes.some(s => !SCOPES.includes(s))) fail(400, 'Chọn phần dùng chung: ' + SCOPES.map(k => SCOPE_LABELS[k]).join(', '), { field: 'scopes' });
    const name = String(b.name || '').trim() || codes.join(' - ');
    return db.tx(() => {
      if (id) db.run('UPDATE region_links SET name = ?, scopes = ?, note = ?, active = COALESCE(?, active), updated_at = CURRENT_TIMESTAMP WHERE id = ?',
        name, scopes.join(','), b.note ?? null, b.active === undefined ? null : (b.active ? 1 : 0), id);
      else id = db.run('INSERT INTO region_links(name, scopes, note, created_by) VALUES (?,?,?,?)', name, scopes.join(','), b.note ?? null, q.user.id).id;
      db.run('DELETE FROM region_link_members WHERE link_id = ?', id);
      for (const rid of regionIds) db.run('INSERT INTO region_link_members(link_id, region_id) VALUES (?,?)', id, rid);
      q.audit('save', 'region_link', id, { name, regions: codes, scopes });
      return id;
    });
  }
  r.post('/api/region-links', ['owner'], (q) => ({ id: saveLink(q) }), { feature: 'region_links' });
  r.put('/api/region-links/:id', ['owner'], (q) => {
    if (!db.get('SELECT 1 FROM region_links WHERE id = ?', Number(q.params.id))) fail(404, 'Không thấy nhóm liên kết');
    saveLink(q, Number(q.params.id)); return { ok: true };
  }, { feature: 'region_links' });
  r.del('/api/region-links/:id', ['owner'], (q) => {
    const id = Number(q.params.id);
    if (!db.run('UPDATE region_links SET active = 0, updated_at = CURRENT_TIMESTAMP WHERE id = ?', id).changes) fail(404, 'Không thấy nhóm liên kết');
    q.audit('disable', 'region_link', id); return { ok: true };
  }, { feature: 'region_links' });

  // ---------- Khu vực thêm của một tài khoản ----------
  r.get('/api/users/:id/regions', ['admin'], (q) => {
    const u = userRow(q.params.id); if (!u) fail(404, 'Không thấy người dùng');
    return { home_region: homeRegion(u), regions: db.all('SELECT region_id, is_admin FROM user_regions WHERE user_id = ? ORDER BY region_id', u.id) };
  });
  r.put('/api/users/:id/regions', ['admin'], (q) => {
    const id = Number(q.params.id), target = userRow(id);
    assertManage(q, target);
    if (target.kind === 'partner') fail(400, 'Tài khoản đối tác không gán khu vực thêm');
    const items = [].concat(q.body.regions || []).map(x => (typeof x === 'object' ? { region_id: Number(x.region_id), is_admin: x.is_admin ? 1 : 0 } : { region_id: Number(x), is_admin: 0 }));
    for (const it of items) {
      if (!db.get('SELECT 1 FROM regions WHERE id = ? AND active = 1', it.region_id)) fail(400, `Khu vực ${it.region_id} không tồn tại`);
      if (!q.scope.canAdminRegion(it.region_id)) fail(403, 'Chỉ gán được khu vực bạn quản trị');
      if (it.is_admin && (!q.user.isOwner || !splitRoles(target.roles).includes('admin'))) fail(403, 'Chỉ chủ phòng khám giao quyền quản trị khu vực, cho người có vai trò Quản trị khu vực');
    }
    const beforeRegions = db.all('SELECT region_id, is_admin FROM user_regions WHERE user_id = ? ORDER BY region_id', id);
    db.tx(() => {
      if (q.user.isOwner) db.run('DELETE FROM user_regions WHERE user_id = ?', id);
      else for (const rid of q.scope.adminRegions()) db.run('DELETE FROM user_regions WHERE user_id = ? AND region_id = ?', id, rid);
      for (const it of items) db.run('INSERT OR REPLACE INTO user_regions(user_id, region_id, is_admin) VALUES (?,?,?)', id, it.region_id, it.is_admin);
    });
    const after = db.all('SELECT region_id, is_admin FROM user_regions WHERE user_id = ? ORDER BY region_id', id);
    const loggedOut = id !== q.user.id && JSON.stringify(beforeRegions) !== JSON.stringify(after);
    if (loggedOut) killSessions(id);   // khu vực đổi: đăng xuất người đó
    q.audit('set_regions', 'user', id, { regions: items, logged_out: loggedOut || undefined }); return { ok: true, logged_out: loggedOut };
  });

  r.get('/api/audit', ['admin', 'manager'], (q) => {
    const { user, entity, entity_id, from, to } = q.query;
    return db.all(`SELECT * FROM audit_log WHERE (? IS NULL OR username = ?) AND (? IS NULL OR entity = ?) AND (? IS NULL OR entity_id = ?)
      AND at >= COALESCE(?, '0000') AND at < COALESCE(?, '9999') ORDER BY id DESC LIMIT 500`,
      user ?? null, user ?? null, entity ?? null, entity ?? null, entity_id ?? null, entity_id ?? null, from ?? null, to ?? null);
  });
  r.get('/api/legal', ANY, () => legal.get());

  return { canManage, assertManage, needGlobalAdmin, cleanRoles, ownerRoles, checkBranch, PARTNER_TYPES };
}

module.exports = { registerAccountRoutes, PARTNER_TYPES, PARTNER_ROLES, partnerRoleOf };
