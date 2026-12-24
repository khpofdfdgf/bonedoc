// Cổng /platform: tạo gói cước mới; tài khoản quản trị thêm (toàn quyền / quản lý), xác nhận mật khẩu, khóa, đặt lại, quyền theo vai trò.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

process.env.CLINIC_KEY = 'b'.repeat(64);
process.env.PLATFORM_ADMIN_PASSWORD = 'SysAdmin2026x';
const { createPlatform } = require('../core/platform');

const PW = process.env.PLATFORM_ADMIN_PASSWORD;
function client(base) {
  const jar = {};
  const call = async (method, url, body) => {
    const cookie = Object.entries(jar).filter(([, v]) => v).map(([k, v]) => `${k}=${v}`).join('; ');
    const res = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'clinic', ...(cookie ? { cookie } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body) });
    for (const c of res.headers.getSetCookie()) { const kv = c.split(';')[0], i = kv.indexOf('='); jar[kv.slice(0, i)] = kv.slice(i + 1); }
    return { status: res.status, data: (res.headers.get('content-type') || '').includes('json') ? await res.json() : await res.text() };
  };
  return { get: (u) => call('GET', u), post: (u, b = {}) => call('POST', u, b), put: (u, b = {}) => call('PUT', u, b) };
}
async function start() {
  const dataDir = fs.mkdtempSync(path.join(process.env.KIROCREW_SCRATCH || os.tmpdir(), 'plat-adm-'));
  const p = createPlatform({ dataDir, log: () => {} });
  await new Promise((r) => p.server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${p.server.address().port}`;
  const sys = client(base);
  assert.equal((await sys.post('/api/platform/login', { username: 'sysadmin', password: PW })).status, 200);
  const stop = () => new Promise((r) => { p.server.close(() => { p.close(); r(); }); p.server.closeAllConnections?.(); });
  return { base, sys, stop, client: () => client(base) };
}
// Đăng nhập bằng mật khẩu tạm rồi đổi ngay (bắt buộc trước khi làm việc khác).
async function firstLogin(s, username, temp, np) {
  const c = s.client();
  const l = await c.post('/api/platform/login', { username, password: temp });
  assert.equal(l.status, 200, JSON.stringify(l.data)); assert.equal(l.data.must_change_password, true);
  assert.equal((await c.get('/api/platform/tenants')).status, 403, 'chưa đổi mật khẩu thì chưa làm việc được');
  assert.equal((await c.post('/api/platform/password', { old_password: temp, new_password: np })).status, 200);
  return c;
}

test('gói cước: admin tạo gói mới, kiểm mã / giá / hóa đơn điện tử, dùng được cho phòng khám', async () => {
  const s = await start();
  try {
    const ok = { code: 'Vang', name: 'Gói Vàng', price_month: 2990000, price_year: 29900000, max_users: 50, max_regions: '', features: ['einvoice', 'crm', 'reports'] };
    assert.equal((await s.sys.post('/api/platform/plans', { ...ok, code: 'x' })).data.field, 'code', 'mã quá ngắn');
    assert.equal((await s.sys.post('/api/platform/plans', { ...ok, code: 'vàng' })).status, 400, 'mã có dấu');
    const noPrice = await s.sys.post('/api/platform/plans', { ...ok, price_year: '' });
    assert.equal(noPrice.status, 400); assert.equal(noPrice.data.field, 'price_year', 'giá trống không thành 0');
    assert.equal((await s.sys.post('/api/platform/plans', { ...ok, name: ' ' })).data.field, 'name');
    assert.match((await s.sys.post('/api/platform/plans', { ...ok, features: ['crm'] })).data.error, /hóa đơn điện tử/);
    assert.equal((await s.sys.post('/api/platform/plans', { ...ok, features: ['einvoice', 'khong_co'] })).status, 400);
    assert.equal((await s.sys.post('/api/platform/plans', { ...ok, code: 'pro' })).status, 409, 'trùng mã gói có sẵn');

    const r = await s.sys.post('/api/platform/plans', ok);
    assert.equal(r.status, 200, JSON.stringify(r.data));
    assert.equal(r.data.code, 'vang', 'mã đổi thành chữ thường');
    assert.deepEqual([r.data.price_month, r.data.max_users, r.data.max_regions, r.data.active], [2990000, 50, null, 1]);
    assert.deepEqual(r.data.features, ['einvoice', 'crm', 'reports']);
    assert.equal((await s.sys.post('/api/platform/plans', ok)).status, 409, 'tạo lại cùng mã');
    const list = (await s.sys.get('/api/platform/plans')).data;
    assert.equal(list.at(-1).code, 'vang', 'gói mới xếp cuối');
    assert.ok(list.at(-1).sort > list.find((p) => p.code === 'pro').sort);
    // chỉ có hóa đơn điện tử khi không gửi tính năng
    const bare = await s.sys.post('/api/platform/plans', { code: 'goi-le_1', name: 'Gói lẻ', price_month: 0, price_year: 0 });
    assert.equal(bare.status, 200, JSON.stringify(bare.data)); assert.deepEqual(bare.data.features, ['einvoice']);
    // phòng khám dùng gói mới; sửa gói mới như gói cũ
    const t = await s.sys.post('/api/platform/tenants', { code: 'PKV01', name: 'PK gói Vàng', plan_code: 'vang', owner_username: 'chu_v1' });
    assert.equal(t.status, 200, JSON.stringify(t.data));
    const info = (await s.sys.get('/api/platform/tenants/PKV01')).data.info;
    assert.equal(info.plan_name, 'Gói Vàng'); assert.equal(info.limits.users, 50); assert.ok(info.features.includes('crm'));
    assert.equal((await s.sys.put('/api/platform/plans/vang', { price_month: 3190000, active: false })).status, 200);
    assert.equal((await s.sys.post('/api/platform/tenants', { code: 'PKV02', name: 'PK 2', plan_code: 'vang', owner_username: 'chu_v2' })).status, 400, 'gói ngừng bán không chọn được');
    const audit = (await s.sys.get('/api/platform/audit')).data;
    assert.ok(audit.some((a) => a.action === 'create_plan' && JSON.parse(a.detail).plan === 'vang'));
  } finally { await s.stop(); }
});

test('tài khoản quản trị: toàn quyền tạo tài khoản quản lý; quản lý không vào được việc nhạy cảm; khóa, đặt lại, đổi vai trò', async () => {
  const s = await start();
  try {
    const me = (await s.sys.get('/api/platform/me')).data;
    assert.equal(me.admin.role, 'super'); assert.equal(me.admin_roles.manager, 'Quản lý');
    // kiểm dữ liệu và mật khẩu xác nhận
    const base = { username: 'ql_an', full_name: 'Nguyễn An', email: 'an@example.com', role: 'manager', confirm_password: PW };
    assert.equal((await s.sys.post('/api/platform/admins', { ...base, username: 'a b' })).data.field, 'username');
    assert.equal((await s.sys.post('/api/platform/admins', { ...base, email: 'an@' })).data.field, 'email');
    assert.equal((await s.sys.post('/api/platform/admins', { ...base, role: 'owner' })).data.field, 'role');
    const wrong = await s.sys.post('/api/platform/admins', { ...base, confirm_password: 'SaiMatKhau123' });
    assert.equal(wrong.status, 400); assert.equal(wrong.data.field, 'confirm_password');
    assert.equal((await s.sys.post('/api/platform/admins', { ...base, username: 'SYSADMIN' })).status, 409, 'trùng tên (không phân biệt hoa thường)');
    const c = await s.sys.post('/api/platform/admins', base);
    assert.equal(c.status, 200, JSON.stringify(c.data));
    assert.equal(c.data.role, 'manager'); assert.equal(c.data.must_change_password, true); assert.ok(c.data.temp_password.length >= 14);
    assert.ok(!JSON.stringify((await s.sys.get('/api/platform/audit')).data).includes(PW), 'nhật ký không ghi mật khẩu');

    // quản lý: làm việc thường được, việc nhạy cảm bị chặn
    const m = await firstLogin(s, 'ql_an', c.data.temp_password, 'QuanLyAn2026x');
    assert.equal((await m.get('/api/platform/me')).data.admin.role, 'manager');
    assert.equal((await m.get('/api/platform/tenants')).status, 200);
    assert.equal((await m.post('/api/platform/plans', { code: 'bac', name: 'Gói Bạc', price_month: 990000, price_year: 9900000 })).status, 200, 'quản lý tạo gói được');
    assert.equal((await m.get('/api/platform/admins')).status, 403);
    assert.equal((await m.post('/api/platform/admins', { ...base, username: 'ql_khac', confirm_password: 'QuanLyAn2026x' })).status, 403);
    assert.equal((await m.post('/api/platform/key-recovery', { password: 'QuanLyAn2026x' })).status, 403);
    assert.equal((await m.put('/api/platform/email/config', { password: 'QuanLyAn2026x', values: {} })).status, 403);
    assert.equal((await m.get('/api/platform/email/config')).status, 200, 'xem cấu hình được, đổi thì không');

    // không tự khóa / tự hạ quyền; không đặt lại chính mình
    const self = me.admin.id;
    assert.equal((await s.sys.put(`/api/platform/admins/${self}`, { active: false, confirm_password: PW })).status, 409);
    assert.equal((await s.sys.put(`/api/platform/admins/${self}`, { role: 'manager', confirm_password: PW })).status, 409);
    assert.equal((await s.sys.post(`/api/platform/admins/${self}/reset`, { confirm_password: PW })).status, 409);
    // sửa họ tên không cần mật khẩu; đổi quyền thì cần
    assert.equal((await s.sys.put(`/api/platform/admins/${c.data.id}`, { full_name: 'Nguyễn Văn An' })).data.full_name, 'Nguyễn Văn An');
    assert.equal((await s.sys.put(`/api/platform/admins/${c.data.id}`, { active: false })).data.field, 'confirm_password');

    // khóa: phiên đang mở mất ngay, đăng nhập lại không được
    assert.equal((await s.sys.put(`/api/platform/admins/${c.data.id}`, { active: false, confirm_password: PW })).status, 200);
    assert.equal((await m.get('/api/platform/tenants')).status, 401);
    assert.equal((await s.client().post('/api/platform/login', { username: 'ql_an', password: 'QuanLyAn2026x' })).status, 401);
    // mở khóa + đặt lại mật khẩu: mật khẩu tạm mới, phải đổi lại
    assert.equal((await s.sys.put(`/api/platform/admins/${c.data.id}`, { active: true, confirm_password: PW })).data.active, true);
    const rs = await s.sys.post(`/api/platform/admins/${c.data.id}/reset`, { confirm_password: PW });
    assert.equal(rs.status, 200); assert.notEqual(rs.data.temp_password, c.data.temp_password);
    assert.equal((await s.client().post('/api/platform/login', { username: 'ql_an', password: 'QuanLyAn2026x' })).status, 401, 'mật khẩu cũ hết dùng');
    const m2 = await firstLogin(s, 'ql_an', rs.data.temp_password, 'QuanLyAn2027y');
    // nâng lên toàn quyền: thấy danh sách tài khoản
    assert.equal((await s.sys.put(`/api/platform/admins/${c.data.id}`, { role: 'super', confirm_password: PW })).data.role, 'super');
    const all = (await m2.get('/api/platform/admins')).data;
    assert.deepEqual(all.map((a) => [a.username, a.role]), [['sysadmin', 'super'], ['ql_an', 'super']]);
    assert.ok(all[0].last_login, 'có thời điểm đăng nhập gần nhất');
    assert.ok(!('password_hash' in all[0]) && !('totp_secret_enc' in all[0]), 'không trả mật khẩu băm / khóa 2FA');
    const acts = (await s.sys.get('/api/platform/audit')).data.map((a) => a.action);
    for (const a of ['admin_create', 'admin_update', 'admin_reset']) assert.ok(acts.includes(a), a);
  } finally { await s.stop(); }
});
