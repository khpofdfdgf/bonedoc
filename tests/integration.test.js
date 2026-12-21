// Kiểm thử liên module: cấu trúc app và một luồng khám đầy đủ.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { start } = require('./helper');

test('integration: menu, giao diện, route không trùng', async () => {
  const t = await start();
  try {
    const keys = t.app.menus.map(m => m.key);
    assert.deepEqual(keys.filter((k, i) => keys.indexOf(k) !== i), [], 'trùng key menu');
    // Mỗi mục menu có trang React web/src/pages/<khóa>.jsx (khung nạp theo khóa, xem web/src/shell/PageHost.jsx)
    const missing = keys.filter(k => !fs.existsSync(path.join(__dirname, '..', 'web', 'src', 'pages', k + '.jsx')));
    assert.deepEqual(missing, [], 'thiếu trang React (web/src/pages/<khóa>.jsx)');
    const routes = t.app.routes.map(r => r.method + ' ' + r.path);
    assert.deepEqual(routes.filter((k, i) => routes.indexOf(k) !== i), [], 'trùng route');
    // Tài khoản đầu tiên (chủ phòng khám) chỉ thấy menu khai báo đúng vai trò/quyền hạn của mình (không có quyền ngoại lệ)
    const me = await t.admin.get('/api/me');
    const u = me.data.user;
    const can = (r) => (String(r).startsWith('perm:') ? u.perms.includes(String(r).slice(5)) : u.roles.includes(r));
    const expected = t.app.menus.filter(m => m.roles === '*' || [].concat(m.roles).some(can)).map(m => m.key);
    assert.deepEqual(me.data.menu.map(m => m.key).sort(), expected.sort());
    for (const k of me.data.menu.map(m => m.key)) assert.ok(!/^clin_|^fin_billing$|^ph_dispense$/.test(k), 'admin không thấy tab chuyên môn: ' + k);

    // ma trận phân quyền
    const pm = await t.admin.get('/api/permissions');
    assert.equal(pm.status, 200);
    assert.ok(pm.data.roles.some(r => r.key === 'technician'));
    assert.equal(pm.data.routes.length, t.app.routes.length);
    const doc = await t.login('doctor');
    assert.equal((await doc.get('/api/permissions')).status, 403);
    // admin không tự vào được route chuyên môn
    const clinicalOnly = t.app.routes.find(r => r.path.startsWith('/api/clinical/') && Array.isArray(r.roles) && !r.roles.includes('admin') && r.method === 'GET' && !r.path.includes(':'));
    if (clinicalOnly) assert.equal((await t.admin.get(clinicalOnly.path)).status, 403, clinicalOnly.path);
  } finally { await t.stop(); }
});
