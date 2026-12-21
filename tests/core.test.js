const test = require('node:test');
const assert = require('node:assert');
const { start } = require('./helper');

test('core: đăng nhập, phân quyền, nhật ký', async () => {
  const t = await start();
  try {
    const anon = t.client();
    assert.equal((await anon.get('/api/me')).status, 401);
    assert.equal((await anon.post('/api/auth/login', { username: 'admin', password: 'sai' })).status, 401);
    const me = await t.admin.get('/api/me');
    // Tài khoản đầu tiên là chủ phòng khám: có vai trò owner + admin, không có vai trò chuyên môn.
    assert.equal(me.status, 200); assert.deepEqual(me.data.user.roles, ['owner', 'admin']); assert.equal(me.data.user.kind, 'owner');

    const doc = await t.login('doctor');
    assert.equal((await doc.get('/api/audit')).status, 403);
    assert.equal((await t.admin.get('/api/audit')).status, 200);

    const forged = t.client();
    const r = await fetch(t.base + '/api/auth/logout', { method: 'POST' });
    assert.equal(r.status, 403, 'thiếu header CSRF phải bị chặn');

    assert.throws(() => t.db.run('DELETE FROM audit_log'), /append-only/);

    // URL hỏng không làm sập máy chủ
    assert.equal((await fetch(t.base + '/%E0%A4%A')).status, 400);
    assert.equal((await fetch(t.base + '/api/users/%E0%A4%A', { method: 'PUT', headers: { 'X-Requested-With': 'clinic' } })).status, 401);
    assert.equal((await t.admin.put('/api/users/%E0%A4%A', {})).status, 400);
    assert.equal((await t.admin.get('/api/me')).status, 200, 'máy chủ vẫn sống');
    assert.equal((await fetch(t.base + '/..%2f..%2fpackage.json')).status, 404);

    // Đăng nhập sai nhiều lần: chặn theo IP+tên, không khóa tài khoản admin cho phiên khác
    const bad = t.client();
    // 1 lần sai ở đầu test + 4 lần = 5
    for (let i = 0; i < 4; i++) assert.equal((await bad.post('/api/auth/login', { username: 'admin', password: 'sai' + i })).status, 401);
    assert.equal((await bad.post('/api/auth/login', { username: 'admin', password: 'sai' })).status, 429);
    assert.equal((await t.admin.get('/api/me')).status, 200, 'phiên admin hiện có không bị ảnh hưởng');
    const unknown = await t.client().post('/api/auth/login', { username: 'khongco', password: 'x' });
    assert.equal(unknown.status, 401);
    assert.equal(unknown.data.error, 'Sai tên đăng nhập hoặc mật khẩu');
  } finally { await t.stop(); }
});
