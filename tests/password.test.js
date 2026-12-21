// Đổi mật khẩu: lần đầu đăng nhập, sai mật khẩu hiện tại, luật mật khẩu mới, đặt lại cho người khác, cứu bằng dòng lệnh.
const test = require('node:test');
const assert = require('node:assert');
const { execFileSync } = require('node:child_process');
const path = require('node:path');
const { start } = require('./helper');

async function freshUser(t, roles = ['receptionist']) {
  const username = 'nv' + Math.random().toString(36).slice(2, 8), password = 'TamThoi2026x';
  const r = await t.admin.post('/api/users', { username, full_name: username, password, roles });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const c = t.client();
  const l = await c.post('/api/auth/login', { username, password });
  assert.equal(l.status, 200); assert.equal(l.data.must_change_password, true);
  return { c, id: r.data.id, username, password };
}

test('đổi mật khẩu lần đầu: thành công, phiên mới, mật khẩu cũ hết dùng', async () => {
  const t = await start();
  try {
    const { c, username, password } = await freshUser(t);
    assert.equal((await c.get('/api/reception/patients')).status, 403, 'chưa đổi thì chưa dùng được');
    const r = await c.post('/api/auth/password', { old_password: password, new_password: 'MatKhauMoi2026' });
    assert.equal(r.status, 200, JSON.stringify(r.data));
    const me = await c.get('/api/me');
    assert.equal(me.status, 200); assert.equal(me.data.user.must_change_password, 0);
    assert.equal((await c.get('/api/reception/patients')).status, 200, 'đổi xong dùng được ngay, không phải đăng nhập lại');
    assert.equal((await t.client().post('/api/auth/login', { username, password })).status, 401, 'mật khẩu cũ hết dùng');
    assert.equal((await t.client().post('/api/auth/login', { username, password: 'MatKhauMoi2026' })).status, 200);
    assert.ok(t.db.get("SELECT 1 FROM audit_log WHERE action = 'password_change'"));
  } finally { await t.stop(); }
});

test('đổi mật khẩu: báo đúng ô lỗi; không cho giữ nguyên mật khẩu cũ; chặn dò mật khẩu hiện tại', async () => {
  const t = await start();
  try {
    const { c, username, password } = await freshUser(t);
    const tryPw = (old_password, new_password) => c.post('/api/auth/password', { old_password, new_password });
    let r = await tryPw(password, password);
    assert.equal(r.status, 400); assert.equal(r.data.field, 'new_password'); assert.match(r.data.error, /khác mật khẩu hiện tại/);
    r = await tryPw(password, 'ngan123');
    assert.equal(r.data.field, 'new_password'); assert.match(r.data.error, /10 ký tự/);
    r = await tryPw(password, 'chicochukhongso');
    assert.equal(r.data.field, 'new_password');
    r = await tryPw(password, username + '2026xx');
    assert.equal(r.data.field, 'new_password'); assert.match(r.data.error, /tên đăng nhập/);
    r = await tryPw('sai-mat-khau', 'MatKhauMoi2026');
    assert.equal(r.status, 400); assert.equal(r.data.field, 'old_password'); assert.match(r.data.error, /hiện tại không đúng/);
    for (let i = 0; i < 4; i++) await tryPw('sai' + i, 'MatKhauMoi2026');
    r = await tryPw(password, 'MatKhauMoi2026');
    assert.equal(r.status, 429, 'sai 5 lần thì tạm chặn, kể cả lần nhập đúng');
    const fails = t.db.all("SELECT detail FROM audit_log WHERE action = 'password_change_failed'").map(x => JSON.parse(x.detail).reason);
    assert.ok(fails.includes('wrong_current') && fails.includes('same_as_current') && fails.includes('weak'));
    assert.ok(!t.db.all('SELECT detail FROM audit_log').some(x => String(x.detail).includes('MatKhauMoi2026')), 'không ghi mật khẩu vào nhật ký');
  } finally { await t.stop(); }
});

test('admin đặt lại mật khẩu cho người khác: buộc đổi, đăng xuất phiên cũ; không tự đặt lại cho mình', async () => {
  const t = await start();
  try {
    const rec = await t.login('receptionist');
    assert.equal((await rec.get('/api/me')).status, 200);
    let r = await t.admin.put('/api/users/' + rec.userId, { password: 'MatKhauTam2026' });
    assert.equal(r.status, 200, JSON.stringify(r.data));
    assert.equal((await rec.get('/api/me')).status, 401, 'phiên cũ bị đăng xuất');
    const me = (await t.admin.get('/api/me')).data.user;
    r = await t.admin.put('/api/users/' + me.id, { password: 'MatKhauTam2026' });
    assert.equal(r.status, 403);
  } finally { await t.stop(); }
});

test('cứu tài khoản bằng dòng lệnh: mật khẩu tạm, buộc đổi, đăng xuất phiên cũ', async () => {
  const t = await start();
  try {
    const rec = await t.login('receptionist');
    const username = t.db.get('SELECT username FROM users WHERE id = ?', rec.userId).username;
    const dbFile = t.db.get('PRAGMA database_list').file;
    const out = execFileSync(process.execPath, ['--no-warnings', path.join(__dirname, '..', 'scripts', 'reset-password.js'), username],
      { env: { ...process.env, DB_FILE: dbFile }, encoding: 'utf8' });
    const pw = /: (\S+)\s*$/m.exec(out.split('\n')[0])[1];
    assert.equal((await rec.get('/api/me')).status, 401);
    const c = t.client();
    const l = await c.post('/api/auth/login', { username, password: pw });
    assert.equal(l.status, 200); assert.equal(l.data.must_change_password, true);
  } finally { await t.stop(); }
});
