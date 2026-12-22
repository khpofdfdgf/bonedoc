// Nền tảng nhiều phòng khám: admin hệ thống, tạo phòng khám + chủ duy nhất, tách dữ liệu, khóa riêng, khu vực,
// liên khu vực, quản trị khu vực, đối tác, giới hạn gói, tình trạng thanh toán, khôi phục/chuyển chủ, 2FA, nhận phòng khám cũ.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

process.env.CLINIC_KEY = 'a'.repeat(64);
process.env.PLATFORM_ADMIN_PASSWORD = 'SysAdmin2026x';
const T = require('../core/totp');
const { createPlatform } = require('../core/platform');

const tmp = (p) => fs.mkdtempSync(path.join(process.env.KIROCREW_SCRATCH || os.tmpdir(), p));
function client(base) {
  const jar = {};
  const call = async (method, url, body, headers = {}) => {
    const cookie = Object.entries(jar).filter(([, v]) => v).map(([k, v]) => `${k}=${v}`).join('; ');
    const res = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'clinic', ...(cookie ? { cookie } : {}), ...headers },
      body: body === undefined ? undefined : JSON.stringify(body) });
    for (const c of res.headers.getSetCookie()) { const kv = c.split(';')[0], i = kv.indexOf('='); jar[kv.slice(0, i)] = kv.slice(i + 1); }
    const type = res.headers.get('content-type') || '';
    return { status: res.status, data: type.includes('json') ? await res.json() : await res.text() };
  };
  return { jar, call, get: (u, h) => call('GET', u, undefined, h), post: (u, b = {}, h) => call('POST', u, b, h), put: (u, b = {}, h) => call('PUT', u, b, h), del: (u, h) => call('DELETE', u, undefined, h) };
}
async function startPlatform(dataDir = tmp('plat-')) {
  const p = createPlatform({ dataDir, log: () => {} });
  await new Promise(r => p.server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${p.server.address().port}`;
  const sys = client(base);
  assert.equal((await sys.post('/api/platform/login', { username: 'sysadmin', password: process.env.PLATFORM_ADMIN_PASSWORD })).status, 200);
  // Đăng nhập tài khoản phòng khám; mật khẩu tạm thì đổi ngay.
  async function login(code, username, password) {
    const c = client(base);
    const r = await c.post(`/api/auth/login?clinic=${code}`, { username, password });
    assert.equal(r.status, 200, `${code}/${username}: ${JSON.stringify(r.data)}`);
    if (r.data.must_change_password) {
      const np = 'MatKhau2026' + username.replace(/[^a-z]/gi, '').slice(0, 3);
      assert.equal((await c.post('/api/auth/password', { old_password: password, new_password: np })).status, 200);
      c.password = np;
    } else c.password = password;
    return c;
  }
  async function mkUser(owner, b) {
    const r = await owner.post('/api/users', { password: 'Passw0rd123', ...b });
    assert.equal(r.status, 200, JSON.stringify(r.data)); return r.data.id;
  }
  // Chủ phòng khám chấp nhận Thỏa thuận xử lý dữ liệu (bắt buộc trước khi nhập dữ liệu bệnh nhân)
  async function acceptDpa(owner) {
    const d = (await owner.get('/api/sub/dpa')).data;
    const r = await owner.post('/api/sub/dpa/accept', { version: d.document.version, agree: true });
    assert.equal(r.status, 200, JSON.stringify(r.data));
  }
  const stop = () => new Promise(r => { p.server.close(() => { p.close(); r(); }); p.server.closeAllConnections?.(); });
  return { p, base, sys, login, mkUser, acceptDpa, stop, client: () => client(base), dataDir };
}

test('nền tảng: admin hệ thống, 2FA, tạo phòng khám với đúng 1 chủ, tách dữ liệu và khóa giữa các phòng khám', async () => {
  const s = await startPlatform();
  try {
    // 2FA cho admin hệ thống
    const st = await s.sys.post('/api/platform/2fa/setup');
    assert.equal(st.status, 200); assert.match(st.data.qr_svg, /^<svg/);
    assert.equal((await s.sys.post('/api/platform/2fa/enable', { code: '000000' })).status, 400);
    const en = await s.sys.post('/api/platform/2fa/enable', { code: T.totp(st.data.secret) });
    assert.equal(en.status, 200); assert.equal(en.data.backup_codes.length, 10);
    const sys2 = s.client();
    const l1 = await sys2.post('/api/platform/login', { username: 'sysadmin', password: process.env.PLATFORM_ADMIN_PASSWORD });
    assert.equal(l1.data.need_otp, true);
    assert.equal((await sys2.get('/api/platform/tenants')).status, 401, 'chưa qua bước 2 thì chưa vào được');
    assert.equal((await sys2.post('/api/platform/login/otp', { challenge: l1.data.challenge, code: T.totp(st.data.secret, Date.now() + 30e3) })).status, 200);
    assert.equal((await sys2.get('/api/platform/tenants')).status, 200);

    // Tạo hai phòng khám
    const a = await s.sys.post('/api/platform/tenants', { code: 'PKA', name: 'Phòng khám A', plan_code: 'standard', owner_username: 'chu_a' });
    assert.equal(a.status, 200, JSON.stringify(a.data)); assert.ok(a.data.owner.temp_password);
    const b = await s.sys.post('/api/platform/tenants', { code: 'PKB', name: 'Phòng khám B', plan_code: 'basic', owner_username: 'chu_b' });
    assert.equal(b.status, 200);
    assert.equal((await s.sys.post('/api/platform/tenants', { code: 'PKA', name: 'Trùng' })).status, 409);
    assert.equal((await s.sys.post('/api/platform/tenants/PKA/owner', { username: 'chu_a2' })).status, 409, 'mỗi phòng khám đúng 1 chủ');
    // Đợt 8: email liên hệ thành email đăng nhập của chủ -> sai dạng bị chặn TRƯỚC khi tạo gì (không để lại phòng khám dở)
    const badEmail = await s.sys.post('/api/platform/tenants', { code: 'PKE', name: 'PK email sai', plan_code: 'basic', owner_username: 'chu_e', contact_email: 'khong-phai-email' });
    assert.equal(badEmail.status, 400); assert.equal(badEmail.data.field, 'contact_email');
    assert.ok(!(await s.sys.get('/api/platform/tenants')).data.some((x) => x.code === 'PKE'), 'không tạo phòng khám dở');

    const ownA = await s.login('PKA', 'chu_a', a.data.owner.temp_password);
    const meA = (await ownA.get('/api/me')).data;
    assert.equal(meA.user.kind, 'owner'); assert.equal(meA.tenant.code, 'PKA'); assert.equal(meA.tenant.plan_code, 'standard');
    const ownB = await s.login('PKB', 'chu_b', b.data.owner.temp_password);
    assert.equal((await s.client().post('/api/auth/login?clinic=PKB', { username: 'chu_a', password: ownA.password })).status, 401, 'tài khoản PKA không đăng nhập PKB');
    assert.equal((await s.client().post('/api/auth/login?clinic=ZZZ', { username: 'chu_a', password: ownA.password })).status, 401);

    // Dữ liệu bệnh nhân tách hẳn
    await s.mkUser(ownA, { username: 'tt_a', full_name: 'Tiếp tân A', roles: ['receptionist'] });
    await s.mkUser(ownB, { username: 'tt_b', full_name: 'Tiếp tân B', roles: ['receptionist'] });
    const recA = await s.login('PKA', 'tt_a', 'Passw0rd123'), recB = await s.login('PKB', 'tt_b', 'Passw0rd123');
    // Chưa chấp nhận Thỏa thuận xử lý dữ liệu: chưa nhập được bệnh nhân
    const noDpa = await recA.post('/api/reception/patients', { full_name: 'Chưa DPA', dob: '1980-01-01', gender: 'male', phone: '0911000999', consent: true });
    assert.equal(noDpa.status, 403); assert.equal(noDpa.data.need_dpa, true);
    await s.acceptDpa(ownA); await s.acceptDpa(ownB);
    const pt = await recA.post('/api/reception/patients', { full_name: 'Nguyễn Văn Riêng', dob: '1980-01-01', gender: 'male', phone: '0911222333', consent: true });
    assert.equal(pt.status, 200, JSON.stringify(pt.data));
    assert.ok((await recA.get('/api/reception/patients?q=0911222333')).data.some(x => x.id === pt.data.id));
    assert.equal((await recB.get('/api/reception/patients?q=0911222333')).data.length, 0, 'PKB không thấy bệnh nhân PKA');
    // Cookie PKA gửi kèm X-Clinic: PKB -> không có phiên ở PKB
    assert.equal((await recA.get('/api/me', { 'X-Clinic': 'PKB' })).status, 401);
    // Khóa riêng: bản mã của PKA không giải được bằng khóa PKB
    const rawPhone = s.p.tenants.withTenantDb('PKA', (db) => db.raw.prepare('SELECT phone FROM patients WHERE id = ?').get(pt.data.id).phone);
    assert.match(rawPhone, /^enc1:/);
    assert.throws(() => s.p.tenants.withTenantDb('PKB', (db) => db.crypto.decField(rawPhone)));
    assert.equal(s.p.tenants.withTenantDb('PKA', (db) => db.crypto.decField(rawPhone)), '0911222333');
    // Admin hệ thống chỉ thấy số lượng, không thấy dữ liệu bệnh nhân
    const t = await s.sys.get('/api/platform/tenants/PKA');
    assert.equal(t.data.usage.users, 2); assert.equal(t.data.dek_wrapped, undefined);
    assert.ok(!JSON.stringify(t.data).includes('Nguyễn Văn Riêng'));
  } finally { await s.stop(); }
});

test('nền tảng: khu vực, quản trị khu vực, liên khu vực theo gói, không bắc cầu, đối tác', async () => {
  const s = await startPlatform();
  try {
    const a = (await s.sys.post('/api/platform/tenants', { code: 'PKR', name: 'PK khu vực', plan_code: 'standard', owner_username: 'chu_r' })).data;
    const own = await s.login('PKR', 'chu_r', a.owner.temp_password);
    // Khu vực theo giới hạn gói Chuẩn (3)
    const kv2 = (await own.post('/api/regions', { code: 'KV2', name: 'Khu vực 2' })).data.id;
    const kv3 = (await own.post('/api/regions', { code: 'KV3', name: 'Khu vực 3' })).data.id;
    const over = await own.post('/api/regions', { code: 'KV4', name: 'Khu vực 4' });
    assert.equal(over.status, 402); assert.equal(over.data.limit, 'regions');
    const [cn2, cn3] = s.p.tenants.withTenantDb('PKR', (db) => [
      db.run("INSERT INTO branches(code, name) VALUES ('CN02', 'Chi nhánh 2')").id, db.run("INSERT INTO branches(code, name) VALUES ('CN03', 'Chi nhánh 3')").id]);
    assert.equal((await own.put(`/api/branches/${cn2}/region`, { region_id: kv2 })).status, 200);
    assert.equal((await own.put(`/api/branches/${cn3}/region`, { region_id: kv3 })).status, 200);

    // Quản trị khu vực 2
    await s.mkUser(own, { username: 'adm_kv2', full_name: 'Admin KV2', roles: ['admin'], branch_id: cn2 });
    const adm2 = await s.login('PKR', 'adm_kv2', 'Passw0rd123');
    assert.equal((await adm2.post('/api/users', { username: 'bs_kv2', full_name: 'BS KV2', password: 'Passw0rd123', roles: ['doctor'], branch_id: cn2 })).status, 200);
    assert.equal((await adm2.post('/api/users', { username: 'bs_kv1x', full_name: 'BS', password: 'Passw0rd123', roles: ['doctor'], branch_id: 1 })).status, 403, 'không tạo ở khu vực khác');
    assert.equal((await adm2.post('/api/users', { username: 'adm_x', full_name: 'X', password: 'Passw0rd123', roles: ['admin'], branch_id: cn2 })).status, 403, 'không tạo admin khác');
    const ownerId = (await own.get('/api/me')).data.user.id;
    assert.equal((await adm2.put(`/api/users/${ownerId}`, { active: false })).status, 403, 'không đụng chủ phòng khám');
    assert.equal((await adm2.post('/api/regions', { code: 'KVX', name: 'x' })).status, 403, 'chỉ chủ tạo khu vực');

    // Liên khu vực cần gói có tính năng region_links
    const bs1 = await s.mkUser(own, { username: 'bs_kv1', full_name: 'BS KV1', roles: ['doctor'], branch_id: 1 });
    const d1 = await s.login('PKR', 'bs_kv1', 'Passw0rd123');
    assert.deepEqual((await d1.get('/api/scope/me')).data.shared.patients, [1]);
    const noFeat = await own.post('/api/region-links', { region_ids: [1, kv2], scopes: ['patients'] });
    assert.equal(noFeat.status, 402, 'gói Chuẩn chưa có liên khu vực');
    assert.equal((await s.sys.put('/api/platform/tenants/PKR', { plan_code: 'pro' })).status, 200);
    assert.equal((await own.post('/api/region-links', { region_ids: [1, kv2], scopes: ['patients', 'records'] })).status, 200);
    assert.equal((await own.post('/api/region-links', { region_ids: [kv2, kv3], scopes: ['pharmacy'] })).status, 200);
    assert.equal((await own.post('/api/region-links', { region_ids: [1], scopes: ['patients'] })).status, 400, 'nhóm cần ≥ 2 khu vực');
    const sc = (await d1.get('/api/scope/me')).data;
    assert.deepEqual(sc.shared.patients, [1, kv2]); assert.deepEqual(sc.shared.records, [1, kv2]);
    assert.deepEqual(sc.shared.pharmacy, [1], 'KV1 không bắc cầu sang KV3 qua KV2');
    const sc2 = (await (await s.login('PKR', 'bs_kv2', 'Passw0rd123')).get('/api/scope/me')).data;
    assert.deepEqual(sc2.shared.pharmacy, [kv2, kv3]);
    assert.ok(bs1);

    // Đối tác: chỉ admin tạo, chỉ vào được route của đối tác
    assert.equal((await d1.post('/api/users', { kind: 'partner', username: 'nt_x', full_name: 'NT', password: 'Passw0rd123', partner_type: 'buyer' })).status, 403);
    // tài khoản đối tác phải gắn một đối tác có thật, đúng loại (Đợt 5 A2)
    const ptn = s.p.tenants.withTenantDb('PKR', (db) => db.run("INSERT INTO ph_partners(code, name, types) VALUES ('DT-MA', 'Nhà thuốc Minh An', 'buyer')").id);
    await s.mkUser(own, { kind: 'partner', username: 'nt_minhan', full_name: 'Nhà thuốc Minh An', partner_type: 'buyer', partner_id: ptn, roles: ['doctor'] });
    const pa = await s.login('PKR', 'nt_minhan', 'Passw0rd123');
    const me = (await pa.get('/api/me')).data;
    assert.deepEqual(me.user.roles, ['partner'], 'đối tác chỉ có vai trò partner dù bị gán thêm');
    assert.ok(me.menu.every(m => [].concat(m.roles).includes('partner')));
    assert.equal((await pa.get('/api/reception/patients')).status, 403);
    assert.equal((await pa.get('/api/users/lookup')).status, 403);
    assert.equal((await pa.get('/api/regions')).status, 403);
  } finally { await s.stop(); }
});

test('nền tảng: giới hạn tài khoản theo gói, chỉ đọc / hạn chế / tạm khóa khi quá hạn, khôi phục và chuyển chủ', async () => {
  const s = await startPlatform();
  try {
    const b = (await s.sys.post('/api/platform/tenants', { code: 'PKL', name: 'PK giới hạn', plan_code: 'basic', owner_username: 'chu_l' })).data;
    const own = await s.login('PKL', 'chu_l', b.owner.temp_password);
    await s.acceptDpa(own);
    for (let i = 1; i <= 9; i++) await s.mkUser(own, { username: `nv${i}`, full_name: `NV ${i}`, roles: ['receptionist'] });
    const over = await own.post('/api/users', { username: 'nv10', full_name: 'NV 10', password: 'Passw0rd123', roles: ['receptionist'] });
    assert.equal(over.status, 402, 'gói Cơ bản: tối đa 10 tài khoản nhân viên (kể cả chủ)');
    assert.equal((await s.sys.put('/api/platform/tenants/PKL', { extra_users: 10 })).status, 200);
    assert.equal((await own.post('/api/users', { username: 'nv10', full_name: 'NV 10', password: 'Passw0rd123', roles: ['receptionist'] })).status, 200, 'mua thêm 10 tài khoản');
    const rec = await s.login('PKL', 'nv1', 'Passw0rd123');
    // Gói Cơ bản không có CRM: tiếp tân (có vai trò dùng CRM) bị chặn 402 và không thấy menu CRM
    const crm = await rec.get('/api/crm/customers');
    assert.equal(crm.status, 402); assert.equal(crm.data.feature, 'crm');
    assert.ok(!(await rec.get('/api/me')).data.menu.some(m => m.module === 'crm'), 'ẩn menu tính năng ngoài gói');

    const mk = () => rec.post('/api/reception/patients', { full_name: 'BN Trạng thái', dob: '1990-01-01', gender: 'female', phone: '0900111' + String(Math.floor(Math.random() * 900) + 100), consent: true });
    assert.equal((await s.sys.put('/api/platform/tenants/PKL', { status: 'read_only' })).status, 200);
    assert.equal((await mk()).status, 402, 'chỉ đọc: không ghi');
    assert.equal((await rec.get('/api/reception/patients')).status, 200, 'chỉ đọc: vẫn xem');
    assert.equal((await s.sys.put('/api/platform/tenants/PKL', { status: 'restricted' })).status, 200);
    assert.equal((await mk()).status, 200, 'hạn chế: tiếp đón vẫn chạy');
    assert.equal((await s.sys.put('/api/platform/tenants/PKL', { status: 'suspended' })).status, 200);
    assert.equal((await rec.get('/api/me')).status, 403);
    assert.equal((await s.client().post('/api/auth/login?clinic=PKL', { username: 'nv2', password: 'Passw0rd123' })).status, 403);
    assert.equal((await s.sys.put('/api/platform/tenants/PKL', { status: 'active' })).status, 200);

    // Khôi phục chủ: bắt buộc ghi cách xác minh; mật khẩu tạm; phiên cũ mất
    assert.equal((await s.sys.post('/api/platform/tenants/PKL/owner/reset', {})).status, 400);
    const rs = await s.sys.post('/api/platform/tenants/PKL/owner/reset', { verification: 'Gọi lại số đăng ký, đối chiếu CCCD' });
    assert.equal(rs.status, 200);
    assert.equal((await own.get('/api/me')).status, 401, 'phiên cũ của chủ bị hủy');
    const own2 = await s.login('PKL', 'chu_l', rs.data.temp_password);
    // Chuyển chủ cho nv1: nv1 thành chủ, chủ cũ thành nhân viên
    const tr = await s.sys.post('/api/platform/tenants/PKL/owner/transfer', { username: 'nv1', reason: 'Hợp đồng chuyển nhượng số 12/2026' });
    assert.equal(tr.status, 200, JSON.stringify(tr.data));
    assert.equal((await own2.get('/api/me')).status, 401);
    const newOwner = await s.login('PKL', 'nv1', rec.password);
    assert.equal((await newOwner.get('/api/me')).data.user.kind, 'owner');
    const oldOwner = await s.login('PKL', 'chu_l', own2.password);
    const om = (await oldOwner.get('/api/me')).data.user;
    assert.equal(om.kind, 'staff'); assert.ok(!om.roles.includes('admin'));
    assert.ok((await s.sys.get('/api/platform/audit?tenant=PKL')).data.some(x => x.action === 'owner_transfer'));
  } finally { await s.stop(); }
});

test('nền tảng: 2FA bắt buộc cho chủ phòng khám, đăng nhập 2 bước, mã dự phòng dùng 1 lần', async () => {
  const s = await startPlatform();
  try {
    const a = (await s.sys.post('/api/platform/tenants', { code: 'PKF', name: 'PK 2FA', plan_code: 'standard', owner_username: 'chu_f' })).data;
    s.p.tenants.withTenantDb('PKF', (db) => db.run("INSERT OR REPLACE INTO settings(key, value) VALUES ('security.require_2fa', '1')"));
    const own = await s.login('PKF', 'chu_f', a.owner.temp_password);
    const blocked = await own.get('/api/users');
    assert.equal(blocked.status, 403); assert.equal(blocked.data.must_setup_2fa, true);
    assert.equal((await own.get('/api/me')).data.must_setup_2fa, true);
    const st = (await own.post('/api/auth/2fa/setup')).data;
    const en = await own.post('/api/auth/2fa/enable', { code: T.totp(st.secret) });
    assert.equal(en.status, 200);
    assert.equal((await own.get('/api/users')).status, 200);
    assert.equal((await own.post('/api/auth/2fa/disable', { password: own.password, code: T.totp(st.secret, Date.now() + 30e3) })).status, 403, 'bắt buộc thì không tắt được');
    // Đăng nhập lại: cần mã
    const c = s.client();
    const l = await c.post('/api/auth/login?clinic=PKF', { username: 'chu_f', password: own.password });
    assert.equal(l.data.need_otp, true);
    assert.equal((await c.post('/api/auth/login/otp?clinic=PKF', { challenge: l.data.challenge, code: '123456' })).status, 401);
    assert.equal((await c.post('/api/auth/login/otp?clinic=PKF', { challenge: l.data.challenge, code: en.data.backup_codes[0] })).status, 200, 'mã dự phòng');
    const c2 = s.client();
    const l2 = await c2.post('/api/auth/login?clinic=PKF', { username: 'chu_f', password: own.password });
    assert.equal((await c2.post('/api/auth/login/otp?clinic=PKF', { challenge: l2.data.challenge, code: en.data.backup_codes[0] })).status, 401, 'mã dự phòng chỉ dùng 1 lần');
    assert.equal((await c2.post('/api/auth/login/otp?clinic=PKF', { challenge: l2.data.challenge, code: T.totp(st.secret, Date.now() + 30e3) })).status, 200);
  } finally { await s.stop(); }
});

test('nền tảng: nhận data/clinic.db cũ thành PK001, dữ liệu mã hóa cũ vẫn đọc được', async () => {
  const dir = tmp('legacy-');
  const { createApp } = require('../core/app');
  process.env.ADMIN_PASSWORD = 'Admin12345!';
  const old = createApp({ dbFile: path.join(dir, 'clinic.db'), log: () => {} });
  const pid = old.db.run("INSERT INTO patients(full_name, phone, allergy) VALUES ('BN cũ', '0987000111', 'Penicillin')").id;
  old.db.raw.close();
  const s = await startPlatform(dir);
  try {
    const rows = (await s.sys.get('/api/platform/tenants')).data;
    assert.equal(rows[0].code, 'PK001');
    // Phòng khám cũ có tài khoản admin (chủ ở chế độ một phòng khám) -> vẫn đăng nhập được bằng mã PK001
    const adm = await s.login('PK001', 'admin', 'Admin12345!');
    assert.equal((await adm.get('/api/me')).data.tenant.code, 'PK001');
    const p = s.p.tenants.withTenantDb('PK001', (db) => db.get('SELECT phone, allergy FROM patients WHERE id = ?', pid));
    assert.deepEqual({ ...p }, { phone: '0987000111', allergy: 'Penicillin' });
  } finally { await s.stop(); }
});
