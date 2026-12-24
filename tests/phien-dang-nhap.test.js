// Phiên đăng nhập: danh sách / đăng xuất từng phiên (nhân viên, admin phòng khám, quản trị nền tảng), cảnh báo thiết bị lạ,
// đăng nhập máy tính bằng mã QR (hết hạn, dùng một lần, khác phòng khám, tài khoản bị khóa, gắn với trình duyệt).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

process.env.CLINIC_KEY = 'b'.repeat(64);
process.env.PLATFORM_ADMIN_PASSWORD = 'SysAdmin2026x';
const { start } = require('./helper');
const { createPlatform } = require('../core/platform');
const { describeUa, maskIp } = require('../core/device');

const UA = {
  win: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36',
  and: 'Mozilla/5.0 (Linux; Android 14; SM-S911B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Mobile Safari/537.36',
  app: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36 Edg/126.0 BonedocApp/1.2.0',
  mac: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15',
  fox: 'Mozilla/5.0 (X11; Linux x86_64; rv:127.0) Gecko/20100101 Firefox/127.0',
};
// Client có cookie riêng, User-Agent riêng và header phụ (vd. X-Clinic).
function client(base, ua, extra = {}) {
  const jar = {};
  const call = async (method, url, body, h = {}) => {
    const cookie = Object.entries(jar).filter(([, v]) => v).map(([k, v]) => `${k}=${v}`).join('; ');
    const res = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'clinic', 'User-Agent': ua, ...extra, ...h, ...(cookie ? { cookie } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body) });
    for (const c of res.headers.getSetCookie()) { const kv = c.split(';')[0], i = kv.indexOf('='); jar[kv.slice(0, i)] = kv.slice(i + 1); }
    return { status: res.status, data: (res.headers.get('content-type') || '').includes('json') ? await res.json() : await res.text(), headers: res.headers };
  };
  return { jar, call, get: (u) => call('GET', u), post: (u, b = {}) => call('POST', u, b) };
}
const PW = 'Passw0rd123x';
// Tạo nhân viên (đã đổi mật khẩu) bằng admin của helper.
let seq = 0;
async function mkUser(t, roles = ['receptionist'], extra = {}) {
  const username = `ph${++seq}_${Date.now() % 100000}`;
  const r = await t.admin.post('/api/users', { username, full_name: 'Nhân viên ' + username, password: PW, roles, ...extra });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  t.db.run('UPDATE users SET must_change_password = 0 WHERE id = ?', r.data.id);
  return { username, id: r.data.id };
}
const login = async (t, u, ua) => { const c = client(t.base, ua); const r = await c.post('/api/auth/login', { username: u.username, password: PW }); assert.equal(r.status, 200, JSON.stringify(r.data)); return c; };
const alertsOf = async (c) => (await c.get('/api/auth/sessions')).data.alerts;

test('nhận diện thiết bị từ User-Agent và che IP', () => {
  assert.equal(describeUa(UA.win).label, 'Chrome trên Windows');
  assert.equal(describeUa(UA.and).label, 'Chrome trên Android');
  assert.equal(describeUa(UA.app).label, 'App Windows');
  assert.equal(describeUa('Mozilla/5.0 (Linux; Android 14) BonedocApp/1.0.3').label, 'App Android');
  assert.equal(describeUa(UA.mac).label, 'Safari trên macOS');
  assert.equal(describeUa(UA.fox).label, 'Firefox trên Linux');
  assert.equal(describeUa('').label, 'Thiết bị không rõ');
  assert.equal(maskIp('113.161.22.9'), '113.161.*.*');
  assert.equal(maskIp('::ffff:10.1.2.3'), '10.1.*.*');
  assert.equal(maskIp('2001:db8:1:2::5'), '2001:db8:*');
});

test('Phiên đăng nhập: xem, đăng xuất một phiên, đăng xuất mọi thiết bị khác', async () => {
  const t = await start();
  try {
    const u = await mkUser(t);
    const a = await login(t, u, UA.win), b = await login(t, u, UA.and), c = await login(t, u, UA.app);
    const list = (await a.get('/api/auth/sessions')).data;
    assert.equal(list.sessions.length, 3);
    assert.deepEqual(list.sessions.map((s) => s.device).sort(), ['App Windows', 'Chrome trên Android', 'Chrome trên Windows']);
    assert.equal(list.sessions.filter((s) => s.current).length, 1);
    assert.equal(list.sessions.find((s) => s.current).device, 'Chrome trên Windows', 'đánh dấu đúng thiết bị này');
    assert.ok(list.sessions.every((s) => s.ip === '127.0.*.*' && /^[0-9a-f]{16}$/.test(s.id) && s.created_at && s.last_seen), 'IP đã che, có giờ tạo và hoạt động');
    assert.ok(!JSON.stringify(list).includes('127.0.0.1'), 'không lộ IP đầy đủ');
    // đăng xuất phiên khác
    const idB = list.sessions.find((s) => s.device === 'Chrome trên Android').id;
    assert.equal((await a.post('/api/auth/sessions/revoke', { id: idB })).data.current, false);
    assert.equal((await b.get('/api/me')).status, 401, 'phiên bị đăng xuất không dùng được nữa');
    assert.equal((await c.get('/api/me')).status, 200);
    assert.equal((await a.post('/api/auth/sessions/revoke', { id: idB })).status, 404, 'đã hết phiên này');
    assert.equal((await a.post('/api/auth/sessions/revoke', { id: 'xyz' })).status, 400);
    // không đụng được phiên của người khác
    const other = await mkUser(t), o = await login(t, other, UA.fox);
    const idO = (await o.get('/api/auth/sessions')).data.sessions[0].id;
    assert.equal((await a.post('/api/auth/sessions/revoke', { id: idO })).status, 404);
    assert.equal((await o.get('/api/me')).status, 200);
    // đăng xuất mọi thiết bị khác: giữ phiên này
    const d = await login(t, u, UA.mac);
    assert.equal((await a.post('/api/auth/sessions/revoke-others')).data.count, 2);
    assert.equal((await a.get('/api/me')).status, 200);
    assert.equal((await c.get('/api/me')).status, 401); assert.equal((await d.get('/api/me')).status, 401);
    assert.equal((await a.get('/api/auth/sessions')).data.sessions.length, 1);
    assert.equal((await o.get('/api/me')).status, 200, 'người khác không bị ảnh hưởng');
    // tự đăng xuất phiên hiện tại qua danh sách
    const idA = (await a.get('/api/auth/sessions')).data.sessions[0].id;
    assert.equal((await a.post('/api/auth/sessions/revoke', { id: idA })).data.current, true);
    assert.equal((await a.get('/api/me')).status, 401);
    const audit = t.db.all("SELECT action FROM audit_log WHERE action LIKE 'session_revoke%'").map((x) => x.action);
    assert.ok(audit.includes('session_revoke') && audit.includes('session_revoke_others'));
    // phiên hết hạn không hiện trong danh sách
    const e = await login(t, u, UA.win);
    t.db.run("UPDATE sessions SET expires_at = '2000-01-01T00:00:00.000Z' WHERE user_id = ? AND ua = ?", u.id, UA.win);
    assert.equal((await e.get('/api/auth/sessions')).status, 401);
  } finally { await t.stop(); }
});

test('Quản trị > Tài khoản: số phiên còn sống và "Đăng xuất mọi thiết bị"', async () => {
  const t = await start();
  try {
    const u = await mkUser(t, ['receptionist']);
    const a = await login(t, u, UA.win), b = await login(t, u, UA.and);
    const row = () => t.admin.get('/api/adm/users').then((r) => r.data.find((x) => x.id === u.id));
    assert.equal((await row()).sessions, 2);
    // nhân viên thường không gọi được
    const staff = await login(t, await mkUser(t, ['manager']), UA.win);
    assert.equal((await staff.post(`/api/adm/users/${u.id}/logout-all`, {})).status, 403);
    assert.equal((await t.admin.post(`/api/adm/users/${u.id}/logout-all`, { reason: 'mất điện thoại' })).data.count, 2);
    assert.equal((await a.get('/api/me')).status, 401); assert.equal((await b.get('/api/me')).status, 401);
    assert.equal((await row()).sessions, 0);
    const au = t.db.get("SELECT * FROM audit_log WHERE action = 'logout_all' AND entity_id = ?", String(u.id));
    assert.ok(au && JSON.parse(au.detail).count === 2, 'có nhật ký');
    assert.equal((await t.admin.post('/api/adm/users/99999/logout-all', {})).status, 404);
    const me = t.db.get("SELECT id FROM users WHERE username = 'admin'");
    assert.equal((await t.admin.post(`/api/adm/users/${me.id}/logout-all`, {})).status, 400, 'đăng xuất của mình dùng Phiên đăng nhập');
  } finally { await t.stop(); }
});

test('cảnh báo đăng nhập từ thiết bị mới: chỉ một lần, không báo thiết bị đã biết, tắt được', async () => {
  const t = await start();
  try {
    const u = await mkUser(t, ['receptionist'], { email: 'nv.thu@example.vn' });
    const a = await login(t, u, UA.win);   // lần đầu: không báo
    assert.equal((await alertsOf(a)).length, 0, 'lần đăng nhập đầu của tài khoản không báo');
    await login(t, u, UA.win);             // cùng thiết bị
    assert.equal((await alertsOf(a)).length, 0);
    const b = await login(t, u, UA.and);   // thiết bị mới
    const al = await alertsOf(a);
    assert.equal(al.length, 1);
    assert.equal(al[0].device, 'Chrome trên Android'); assert.equal(al[0].network, '127.0.*.*');
    assert.equal((await a.get('/api/me')).data.login_alerts, 1, 'hiện số cảnh báo chưa xem trong /api/me');
    await login(t, u, UA.and); await login(t, u, UA.win);
    assert.equal((await alertsOf(a)).length, 1, 'đăng nhập lại từ máy đã biết không báo nữa');
    assert.ok(t.db.get("SELECT 1 FROM audit_log WHERE action = 'login_new_device' AND entity_id = ?", String(u.id)));
    assert.equal((await b.post('/api/auth/sessions/alerts/read')).data.count, 1);
    assert.equal((await a.get('/api/me')).data.login_alerts, 0);
    // quá 90 ngày chưa thấy thì coi là mới
    t.db.run("UPDATE login_devices SET last_seen = ? WHERE user_id = ?", new Date(Date.now() - 100 * 864e5).toISOString(), u.id);
    await login(t, u, UA.win);
    assert.equal((await alertsOf(a)).length, 2);
    // tắt trong cài đặt phòng khám: không báo nữa, vẫn đăng nhập bình thường
    assert.equal((await t.admin.post('/api/adm/security/login-settings', { login_alert: false })).data.login_alert, false);
    assert.equal((await t.admin.get('/api/adm/security/login-settings')).data.login_alert, false);
    await login(t, u, UA.fox);
    assert.equal((await alertsOf(a)).length, 2);
    // chỉ chủ phòng khám đổi cài đặt
    const mgr = await login(t, await mkUser(t, ['manager']), UA.win);
    assert.equal((await mgr.post('/api/adm/security/login-settings', { login_alert: true })).status, 403);
    assert.equal((await t.admin.post('/api/adm/security/login-settings', {})).status, 400);
    // lỗi khi báo không làm hỏng đăng nhập
    t.db.run('DROP TABLE login_alerts');
    assert.equal((await t.admin.post('/api/adm/security/login-settings', { login_alert: true })).status, 200);
    const c = client(t.base, UA.mac);
    assert.equal((await c.post('/api/auth/login', { username: u.username, password: PW })).status, 200, 'báo lỗi vẫn đăng nhập được');
  } finally { await t.stop(); }
});

// Điện thoại (đã đăng nhập) quét mã của máy tính. Trả { pc, start, phone }.
async function qrStart(t, pcUa = UA.win, extraHeaders = {}) {
  const pc = client(t.base, pcUa, extraHeaders);
  const s = await pc.post('/api/auth/qr/start', {});
  assert.equal(s.status, 200, JSON.stringify(s.data));
  const token = s.data.payload.split(':').slice(2).join(':');
  return { pc, s: s.data, token };
}
test('đăng nhập máy tính bằng mã QR: duyệt trên điện thoại, dùng một lần', async () => {
  const t = await start();
  try {
    const u = await mkUser(t, ['receptionist']);
    const phone = await login(t, u, UA.and);
    const { pc, s, token } = await qrStart(t, UA.win);
    assert.match(s.payload, /^bonedoc-login:-:/); assert.ok(s.qr_svg.includes('<svg')); assert.equal(s.expires_in, 60); assert.equal(s.interval_ms, 2000);
    assert.ok(pc.jar.qrn, 'cookie gắn với trình duyệt');
    assert.ok(!JSON.stringify(s).includes(token.slice(0, 20)) || s.payload.includes(token), 'mã chỉ nằm trong payload');
    assert.equal((await pc.post('/api/auth/qr/poll', { id: s.id })).data.status, 'pending');
    // điện thoại xem máy tính nào
    const ins = await phone.post('/api/auth/qr/inspect', { token });
    assert.equal(ins.status, 200, JSON.stringify(ins.data));
    assert.equal(ins.data.device, 'Chrome trên Windows'); assert.equal(ins.data.network, '127.0.*.*'); assert.equal(ins.data.same_network, true);
    assert.equal((await pc.post('/api/auth/qr/poll', { id: s.id })).data.status, 'scanned');
    assert.equal((await pc.get('/api/me')).status, 401, 'chưa duyệt thì chưa có phiên');
    // chưa đăng nhập thì không duyệt được
    assert.equal((await client(t.base, UA.fox).post('/api/auth/qr/approve', { token })).status, 401);
    assert.equal((await phone.post('/api/auth/qr/approve', { token })).status, 200);
    const done = await pc.post('/api/auth/qr/poll', { id: s.id });
    assert.equal(done.data.status, 'approved'); assert.equal(done.data.ok, true);
    const me = await pc.get('/api/me');
    assert.equal(me.status, 200); assert.equal(me.data.user.username, u.username, 'máy tính vào đúng tài khoản của điện thoại');
    const mine = (await pc.get('/api/auth/sessions')).data.sessions;
    assert.equal(mine.find((x) => x.current).via, 'qr'); assert.equal(mine.find((x) => x.current).device, 'Chrome trên Windows');
    // dùng một lần
    assert.equal((await pc.post('/api/auth/qr/poll', { id: s.id })).data.status, 'expired');
    assert.equal((await phone.post('/api/auth/qr/approve', { token })).status, 404);
    assert.equal((await phone.post('/api/auth/qr/inspect', { token })).status, 404);
    assert.ok(t.db.get("SELECT 1 FROM audit_log WHERE action = 'qr_login_approve' AND entity_id = ?", String(u.id)));
    const lg = t.db.all("SELECT detail FROM audit_log WHERE action = 'login' AND entity_id = ?", String(u.id)).map((x) => x.detail);
    assert.ok(lg.some((d) => d && d.includes('"via":"qr"')), 'nhật ký đăng nhập ghi via qr');
    // máy tính mới -> cảnh báo thiết bị mới
    assert.ok((await alertsOf(phone)).some((x) => x.device === 'Chrome trên Windows' && x.via === 'qr'));
  } finally { await t.stop(); }
});

test('mã QR: hết hạn, từ chối, gắn với trình duyệt, tài khoản bị khóa / hết hạn, đã tắt, giới hạn xin mã', async () => {
  const t = await start();
  try {
    const u = await mkUser(t, ['receptionist']);
    const phone = await login(t, u, UA.and);
    // hết hạn
    let x = await qrStart(t);
    t.db.run("UPDATE qr_logins SET expires_at = ? WHERE id = ?", new Date(Date.now() - 1000).toISOString(), x.s.id);
    assert.equal((await phone.post('/api/auth/qr/inspect', { token: x.token })).status, 404);
    assert.equal((await phone.post('/api/auth/qr/approve', { token: x.token })).status, 404);
    assert.equal((await x.pc.post('/api/auth/qr/poll', { id: x.s.id })).data.status, 'expired');
    // duyệt xong nhưng quá hạn chờ nhận (60 giây + 30 giây): không cấp phiên
    x = await qrStart(t);
    assert.equal((await phone.post('/api/auth/qr/approve', { token: x.token })).status, 200);
    t.db.run("UPDATE qr_logins SET expires_at = ? WHERE id = ?", new Date(Date.now() - 40e3).toISOString(), x.s.id);
    assert.equal((await x.pc.post('/api/auth/qr/poll', { id: x.s.id })).data.status, 'expired');
    assert.equal((await x.pc.get('/api/me')).status, 401);
    // từ chối trên điện thoại
    x = await qrStart(t);
    assert.equal((await phone.post('/api/auth/qr/deny', { token: x.token })).status, 200);
    assert.equal((await x.pc.post('/api/auth/qr/poll', { id: x.s.id })).data.status, 'denied');
    assert.equal((await phone.post('/api/auth/qr/approve', { token: x.token })).status, 404, 'đã từ chối thì không duyệt được nữa');
    // gắn với trình duyệt: trình duyệt khác biết id cũng không nhận được phiên
    x = await qrStart(t);
    assert.equal((await phone.post('/api/auth/qr/approve', { token: x.token })).status, 200);
    const thief = client(t.base, UA.fox);
    assert.equal((await thief.post('/api/auth/qr/poll', { id: x.s.id })).data.status, 'expired', 'không có cookie nonce');
    thief.jar.qrn = 'x'.repeat(43);
    assert.equal((await thief.post('/api/auth/qr/poll', { id: x.s.id })).data.status, 'expired', 'nonce sai');
    assert.equal((await thief.get('/api/me')).status, 401);
    assert.equal((await x.pc.post('/api/auth/qr/poll', { id: x.s.id })).data.status, 'approved', 'đúng trình duyệt thì nhận được');
    // mã giả
    assert.equal((await phone.post('/api/auth/qr/inspect', { token: 'khong-co-that' })).status, 404);
    assert.equal((await phone.post('/api/auth/qr/inspect', {})).status, 404);
    // tài khoản bị khóa sau khi duyệt
    const v = await mkUser(t, ['receptionist']), vphone = await login(t, v, UA.and);
    x = await qrStart(t);
    assert.equal((await vphone.post('/api/auth/qr/approve', { token: x.token })).status, 200);
    t.db.run('UPDATE users SET active = 0 WHERE id = ?', v.id);
    assert.equal((await x.pc.post('/api/auth/qr/poll', { id: x.s.id })).data.status, 'denied');
    assert.equal((await x.pc.get('/api/me')).status, 401);
    // tài khoản hết hạn sau khi duyệt
    const w = await mkUser(t, ['receptionist']), wphone = await login(t, w, UA.and);
    x = await qrStart(t);
    assert.equal((await wphone.post('/api/auth/qr/approve', { token: x.token })).status, 200);
    t.db.run("UPDATE users SET expires_at = '2000-01-01T00:00:00.000Z' WHERE id = ?", w.id);
    const r = await x.pc.post('/api/auth/qr/poll', { id: x.s.id });
    assert.equal(r.data.status, 'denied'); assert.match(r.data.error, /hết hạn/);
    // đối tác không duyệt được
    const partner = t.db.run("INSERT INTO users(username, full_name, password_hash, roles, kind, must_change_password) VALUES ('dt_qr', 'Đối tác', ?, 'partner', 'partner', 0)", t.app.ctx.crypto.hashPassword(PW)).id;
    const pc2 = client(t.base, UA.and); assert.equal((await pc2.post('/api/auth/login', { username: 'dt_qr', password: PW })).status, 200);
    x = await qrStart(t);
    assert.equal((await pc2.post('/api/auth/qr/approve', { token: x.token })).status, 403); assert.ok(partner);
    // giới hạn xin mã theo IP: 20 mã / 10 phút
    t.db.run('DELETE FROM qr_logins');
    for (let i = 0; i < 20; i++) assert.equal((await client(t.base, UA.win).post('/api/auth/qr/start', {})).status, 200);
    assert.equal((await client(t.base, UA.win).post('/api/auth/qr/start', {})).status, 429);
    // phòng khám tắt đăng nhập QR
    t.db.run('DELETE FROM qr_logins');
    assert.equal((await t.admin.post('/api/adm/security/login-settings', { qr_login: false })).data.qr_login, false);
    const off = await client(t.base, UA.win).post('/api/auth/qr/start', {});
    assert.equal(off.status, 403); assert.match(off.data.error, /tắt đăng nhập bằng mã QR/);
    assert.equal((await phone.post('/api/auth/qr/inspect', { token: 'x' })).status, 403);
  } finally { await t.stop(); }
});

// ---------- Nhiều phòng khám + cổng nền tảng ----------
function platformClient(base, ua, extra = {}) { return client(base, ua, extra); }
async function startPlatform() {
  const dataDir = fs.mkdtempSync(path.join(process.env.KIROCREW_SCRATCH || os.tmpdir(), 'phien-pl-'));
  const p = createPlatform({ dataDir, log: () => {} });
  await new Promise((r) => p.server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${p.server.address().port}`;
  const stop = () => new Promise((r) => { p.server.close(() => { p.close(); r(); }); p.server.closeAllConnections?.(); });
  return { p, base, stop };
}

test('quản trị nền tảng: phiên đăng nhập, đăng xuất mọi thiết bị (chỉ toàn quyền), cảnh báo thiết bị lạ có email', async () => {
  const s = await startPlatform();
  try {
    const sysA = platformClient(s.base, UA.win);
    assert.equal((await sysA.post('/api/platform/login', { username: 'sysadmin', password: process.env.PLATFORM_ADMIN_PASSWORD })).status, 200);
    // thêm tài khoản quản lý có email, đổi mật khẩu tạm
    const created = await sysA.post('/api/platform/admins', { username: 'ql_phien', full_name: 'Quản lý Phiên', email: 'ql.phien@example.vn', role: 'manager', confirm_password: process.env.PLATFORM_ADMIN_PASSWORD });
    assert.equal(created.status, 200, JSON.stringify(created.data));
    const NEWPW = 'QuanLy2026xyz';
    const m1 = platformClient(s.base, UA.win);
    assert.equal((await m1.post('/api/platform/login', { username: 'ql_phien', password: created.data.temp_password })).status, 200);
    assert.equal((await m1.post('/api/platform/password', { old_password: created.data.temp_password, new_password: NEWPW })).status, 200);
    const m2 = platformClient(s.base, UA.and), m3 = platformClient(s.base, UA.and);
    assert.equal((await m2.post('/api/platform/login', { username: 'ql_phien', password: NEWPW })).status, 200);   // thiết bị mới
    assert.equal((await m3.post('/api/platform/login', { username: 'ql_phien', password: NEWPW })).status, 200);   // cùng thiết bị: không báo thêm
    const list = (await m1.get('/api/platform/sessions')).data;
    assert.equal(list.sessions.length, 3); assert.equal(list.sessions.filter((x) => x.current).length, 1);
    assert.ok(list.sessions.every((x) => x.ip === '127.0.*.*'));
    assert.equal(list.alerts.length, 1); assert.equal(list.alerts[0].device, 'Chrome trên Android'); assert.equal(list.alerts[0].emailed, 1);
    assert.equal((await m1.get('/api/platform/me')).data.login_alerts, 1);
    const outbox = s.p.pdb.all("SELECT template, addr_mask FROM email_log WHERE template = 'login_alert'");
    assert.equal(outbox.length, 1, 'một thư cảnh báo'); assert.match(outbox[0].addr_mask, /@example\.vn$/);
    assert.equal((await m1.post('/api/platform/sessions/alerts/read')).data.count, 1);
    // đăng xuất một phiên khác, rồi mọi phiên khác
    const idOf = (l, dev) => l.sessions.find((x) => x.device === dev && !x.current).id;
    assert.equal((await m1.post('/api/platform/sessions/revoke', { id: idOf(list, 'Chrome trên Android') })).status, 200);
    assert.equal((await m1.post('/api/platform/sessions/revoke', { id: 'abcdefabcdefabcd' })).status, 404);
    assert.equal((await m1.post('/api/platform/sessions/revoke-others')).data.count, 1);
    assert.equal((await m2.get('/api/platform/me')).status, 401); assert.equal((await m3.get('/api/platform/me')).status, 401);
    assert.equal((await m1.get('/api/platform/me')).status, 200);
    assert.equal((await sysA.get('/api/platform/me')).status, 200, 'không đụng phiên của quản trị khác');
    // sysadmin thấy số phiên và đăng xuất mọi thiết bị của ql_phien
    const m4 = platformClient(s.base, UA.fox); await m4.post('/api/platform/login', { username: 'ql_phien', password: NEWPW });
    const row = () => sysA.get('/api/platform/admins').then((r) => r.data.find((x) => x.username === 'ql_phien'));
    assert.equal((await row()).sessions, 2);
    // quản lý (không phải toàn quyền) không dùng được; thiếu / sai mật khẩu xác nhận thì từ chối
    const adminId = (await row()).id, sysId = (await sysA.get('/api/platform/admins')).data.find((x) => x.username === 'sysadmin').id;
    assert.equal((await m1.post(`/api/platform/admins/${sysId}/logout-all`, { confirm_password: NEWPW })).status, 403);
    assert.equal((await sysA.post(`/api/platform/admins/${adminId}/logout-all`, {})).status, 400);
    assert.equal((await sysA.post(`/api/platform/admins/${adminId}/logout-all`, { confirm_password: 'sai-mat-khau-1' })).status, 400);
    assert.equal((await sysA.post(`/api/platform/admins/${sysId}/logout-all`, { confirm_password: process.env.PLATFORM_ADMIN_PASSWORD })).status, 409, 'tự đăng xuất ở mục phiên của mình');
    const out = await sysA.post(`/api/platform/admins/${adminId}/logout-all`, { confirm_password: process.env.PLATFORM_ADMIN_PASSWORD });
    assert.equal(out.status, 200); assert.equal(out.data.count, 2);
    assert.equal((await m1.get('/api/platform/me')).status, 401); assert.equal((await m4.get('/api/platform/me')).status, 401);
    assert.equal((await row()).sessions, 0);
    assert.ok(s.p.pdb.get("SELECT 1 FROM platform_audit WHERE action = 'admin_logout_all'"));
    assert.ok(s.p.pdb.get("SELECT 1 FROM platform_audit WHERE action = 'login_new_device'"));
  } finally { await s.stop(); }
});

test('nhiều phòng khám: cảnh báo thiết bị lạ gửi email chủ phòng khám; mã QR của phòng khám này không dùng cho phòng khám khác', async () => {
  const s = await startPlatform();
  try {
    const sys = platformClient(s.base, UA.win);
    await sys.post('/api/platform/login', { username: 'sysadmin', password: process.env.PLATFORM_ADMIN_PASSWORD });
    const OPW = 'ChuPhongKham2026x';
    for (const [code, owner] of [['PKQA1', 'chu_qa1'], ['PKQB1', 'chu_qb1']]) {
      const r = await sys.post('/api/platform/tenants', { code, name: 'PK ' + code, plan_code: 'pro', owner_username: owner, owner_password: OPW, contact_email: `${owner}@example.vn` });
      assert.equal(r.status, 200, JSON.stringify(r.data));
    }
    const clinicA = { 'X-Clinic': 'PKQA1' }, clinicB = { 'X-Clinic': 'PKQB1' };
    const login1 = async (ua, h, user) => { const c = platformClient(s.base, ua, h); const r = await c.post('/api/auth/login', { username: user, password: OPW }); assert.equal(r.status, 200, JSON.stringify(r.data)); return c; };
    const a1 = await login1(UA.win, clinicA, 'chu_qa1');
    assert.equal((await a1.get('/api/auth/sessions')).data.alerts.length, 0);
    const a2 = await login1(UA.and, clinicA, 'chu_qa1');
    const al = (await a1.get('/api/auth/sessions')).data.alerts;
    assert.equal(al.length, 1); assert.equal(al[0].emailed, 1, 'chủ có email: có gửi');
    const mails = s.p.pdb.all("SELECT template, tenant_code, addr_mask FROM email_log WHERE template = 'login_alert' AND tenant_code = 'PKQA1'");
    assert.equal(mails.length, 1); assert.match(mails[0].addr_mask, /@example\.vn$/);
    const sent = s.p.tenants.open('PKQA1').app.ctx.platform.services.email.mockOutbox().filter((x) => x.template === 'login_alert').at(-1);
    assert.ok(sent && sent.to === 'chu_qa1@example.vn');
    assert.match(sent.text, /Chrome trên Android/); assert.match(sent.text, /127\.0\.\*\.\*/); assert.match(sent.text, /quan-ly#phien-dang-nhap/); assert.match(sent.text, /đổi mật khẩu ngay/);
    assert.ok(!sent.text.includes('127.0.0.1'));
    // QR: mã của PKQA1 không dùng được ở phiên của PKQB1
    const b1 = await login1(UA.win, clinicB, 'chu_qb1');
    const pc = platformClient(s.base, UA.fox, clinicA);
    const st = await pc.post('/api/auth/qr/start', {});
    assert.equal(st.status, 200, JSON.stringify(st.data)); assert.match(st.data.payload, /^bonedoc-login:PKQA1:/);
    const token = st.data.payload.split(':').slice(2).join(':');
    assert.equal((await b1.post('/api/auth/qr/inspect', { token })).status, 404, 'khác phòng khám');
    assert.equal((await b1.post('/api/auth/qr/approve', { token })).status, 404);
    assert.equal((await pc.post('/api/auth/qr/poll', { id: st.data.id })).data.status, 'pending', 'mã vẫn chưa bị dùng');
    // đúng phòng khám thì được
    assert.equal((await a2.post('/api/auth/qr/approve', { token })).status, 200);
    assert.equal((await pc.post('/api/auth/qr/poll', { id: st.data.id })).data.status, 'approved');
    assert.equal((await pc.get('/api/me')).data.user.username, 'chu_qa1');
    assert.equal((await pc.get('/api/me')).data.tenant.code, 'PKQA1');
    // cookie sid của PKQA1 không vào được PKQB1
    const cross = platformClient(s.base, UA.fox, clinicB); cross.jar.sid = pc.jar.sid;
    assert.equal((await cross.get('/api/me')).status, 401);
  } finally { await s.stop(); }
});
