// Đợt 8 (ST): nhân viên / đối tác đăng nhập bằng tên đăng nhập, email hoặc số điện thoại; SĐT lưu bản mã; email, SĐT duy nhất.
const { test } = require('node:test');
const assert = require('node:assert');
const { start } = require('./helper');
const T = require('../core/totp');

const PW = 'Passw0rd123';
async function mk(t, over = {}) {
  const username = over.username || 'st' + Math.random().toString(36).slice(2, 8);
  const r = await t.admin.post('/api/users', { username, full_name: username, password: PW, roles: ['nurse'], ...over });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  return { username, id: r.data.id };
}
const login = (t, username, password = PW) => t.client().post('/api/auth/login', { username, password });

test('ST: đăng nhập bằng tên, email (hoa thường khác), SĐT (0... và +84)', async () => {
  const t = await start();
  try {
    const a = await mk(t, { email: 'An.Test@Example.com', phone: '0912 345 678' });
    for (const id of [a.username, 'an.test@example.com', 'AN.TEST@EXAMPLE.COM', ' An.Test@Example.com ', '0912345678', '+84912345678', '+84 912 345 678', '84912345678']) {
      const c = t.client(), r = await c.post('/api/auth/login', { username: id, password: PW });
      assert.equal(r.status, 200, 'đăng nhập bằng ' + id + ': ' + JSON.stringify(r.data));
      assert.equal((await c.get('/api/me')).data.user.id, a.id);
    }
    // sai mật khẩu: lời chung, không phân biệt định danh có tồn tại hay không
    const msgs = new Set();
    for (const id of [a.username, 'an.test@example.com', '0912345678', 'khong.co@x.vn', '0999999999', 'khongco']) {
      const r = await login(t, id, 'sai-mat-khau-1');
      assert.equal(r.status, 401); msgs.add(r.data.error);
    }
    assert.ok([...msgs].every((m) => m === [...msgs][0] || /hint/.test(m)) || msgs.size <= 1, 'lời lỗi như nhau');
    // tài khoản ngừng hoạt động / hết hạn vẫn theo luật cũ
    const b = await mk(t, { email: 'b@x.vn', phone: '0922222222' });
    t.db.run('UPDATE users SET active = 0 WHERE id = ?', b.id);
    assert.equal((await login(t, 'b@x.vn')).status, 401);
    t.db.run('UPDATE users SET active = 1, expires_at = ? WHERE id = ?', '2000-01-01T00:00:00.000Z', b.id);
    assert.equal((await login(t, '0922222222')).status, 403);
    assert.equal((await login(t, b.username)).status, 403);
  } finally { await t.stop(); }
});

test('ST: trùng email giữa 2 tài khoản -> không đăng nhập bằng email, tên đăng nhập vẫn được; trùng SĐT tương tự', async () => {
  const t = await start();
  try {
    const a = await mk(t, { email: 'chung@x.vn', phone: '0933333333' });
    const b = await mk(t);
    // dữ liệu cũ (trước khi có luật duy nhất): ghi thẳng vào CSDL
    t.db.run('UPDATE users SET email = ?, phone_enc = ? WHERE id = ?', 'CHUNG@x.vn', '0933333333', b.id);
    assert.equal((await login(t, 'chung@x.vn')).status, 401);
    assert.equal((await login(t, '0933333333')).status, 401);
    assert.equal((await login(t, a.username)).status, 200);
    assert.equal((await login(t, b.username)).status, 200);
  } finally { await t.stop(); }
});

test('ST: tạo / sửa trùng email hoặc SĐT -> 409; định dạng sai -> 400; sửa SĐT, bỏ SĐT', async () => {
  const t = await start();
  try {
    const a = await mk(t, { email: 'a@x.vn', phone: '0944444444' });
    const dup = (over) => t.admin.post('/api/users', { username: 'd' + Math.random().toString(36).slice(2, 8), full_name: 'D', password: PW, roles: ['nurse'], ...over });
    assert.equal((await dup({ email: 'A@X.vn' })).status, 409);
    assert.equal((await dup({ phone: '+84944444444' })).data.field, 'phone');
    assert.equal((await dup({ phone: '0944444444' })).status, 409);
    assert.equal((await dup({ email: 'khong-hop-le' })).status, 400);
    assert.equal((await dup({ phone: '12345' })).status, 400);
    assert.equal((await dup({ phone: '0244444444' })).status, 400, 'không phải di động');
    const b = await mk(t);
    assert.equal((await t.admin.put('/api/users/' + b.id, { email: 'a@x.vn' })).status, 409);
    assert.equal((await t.admin.put('/api/users/' + b.id, { phone: '0944 444 444' })).status, 409);
    assert.equal((await t.admin.put('/api/users/' + a.id, { email: 'a@x.vn', phone: '0944444444' })).status, 200, 'giữ nguyên giá trị của chính mình');
    assert.equal((await t.admin.put('/api/users/' + b.id, { email: 'b@x.vn', phone: '0955555555' })).status, 200);
    assert.equal((await login(t, '0955555555')).status, 200);
    assert.equal((await t.admin.put('/api/users/' + b.id, { phone: '' })).status, 200);
    assert.equal((await login(t, '0955555555')).status, 401, 'đã bỏ SĐT');
    assert.equal(t.db.raw.prepare('SELECT phone_hash h FROM users WHERE id = ?').get(b.id).h, null);
    const list = (await t.admin.get('/api/users')).data;
    assert.equal(list.find((u) => u.id === a.id).phone, '0944444444');
    assert.equal(list.find((u) => u.id === a.id).email, 'a@x.vn');
    // audit không ghi email / SĐT rõ
    const au = JSON.stringify(t.db.all('SELECT detail FROM audit_log'));
    assert.ok(!au.includes('b@x.vn') && !au.includes('0955555555') && !au.includes('0944444444'));
  } finally { await t.stop(); }
});

test('ST (Đợt 9, AU13): email nhân viên lưu bản mã + băm; đăng nhập, kiểm trùng vẫn đúng (hoa thường khác)', async () => {
  const t = await start();
  try {
    const a = await mk(t, { email: 'Mai.Le@PhongKham.vn' });
    const raw = t.db.raw.prepare('SELECT email, email_hash FROM users WHERE id = ?').get(a.id);
    assert.ok(raw.email.startsWith('enc1:'), 'email lưu bản mã');
    assert.ok(!raw.email.toLowerCase().includes('mai.le') && !raw.email.includes('phongkham'));
    assert.match(raw.email_hash, /^[0-9a-f]{64}$/);
    assert.equal(t.db.get('SELECT email FROM users WHERE id = ?', a.id).email, 'Mai.Le@PhongKham.vn', 'đọc qua tầng CSDL tự giải mã');
    assert.equal((await login(t, 'mai.le@phongkham.vn')).status, 200);
    assert.equal((await t.admin.post('/api/users', { username: 'trungmail', full_name: 'Trùng', password: PW, roles: ['nurse'], email: 'MAI.LE@phongkham.VN' })).status, 409);
    // sửa email: bản mã + băm mới, email cũ hết đăng nhập được
    assert.equal((await t.admin.put('/api/users/' + a.id, { email: 'mai.moi@phongkham.vn' })).status, 200);
    assert.equal((await login(t, 'mai.moi@phongkham.vn')).status, 200);
    assert.equal((await login(t, 'mai.le@phongkham.vn')).status, 401);
    assert.ok(t.db.raw.prepare('SELECT email FROM users WHERE id = ?').get(a.id).email.startsWith('enc1:'));
    // dữ liệu cũ còn email rõ (trước Đợt 9): lần mở sau tự mã hóa và điền băm
    t.db.raw.exec('DROP TRIGGER IF EXISTS enc_users_upd');
    t.db.raw.prepare("UPDATE users SET email = 'cu@x.vn', email_hash = NULL WHERE id = ?").run(a.id);
    t.db.protectColumns();
    const r2 = t.db.raw.prepare('SELECT email, email_hash FROM users WHERE id = ?').get(a.id);
    assert.ok(r2.email.startsWith('enc1:')); assert.match(r2.email_hash, /^[0-9a-f]{64}$/);
    assert.equal((await login(t, 'CU@x.vn')).status, 200);
  } finally { await t.stop(); }
});

test('ST: SĐT lưu bản mã (CSDL không có số rõ), có băm để tìm', async () => {
  const t = await start();
  try {
    const a = await mk(t, { phone: '+84 977 123 456' });
    const raw = t.db.raw.prepare('SELECT phone_enc, phone_hash FROM users WHERE id = ?').get(a.id);
    assert.ok(raw.phone_enc.startsWith('enc1:'));
    assert.ok(!raw.phone_enc.includes('977123456') && !raw.phone_enc.includes('0977'));
    assert.match(raw.phone_hash, /^[0-9a-f]{64}$/);
    assert.equal(t.db.get('SELECT phone_enc FROM users WHERE id = ?', a.id).phone_enc, '0977123456');
  } finally { await t.stop(); }
});

test('ST: 2FA vẫn bắt khi đăng nhập bằng email; khóa sau nhiều lần sai áp dụng chung cho tài khoản', async () => {
  const t = await start();
  try {
    const a = await mk(t, { email: 'otp@x.vn', phone: '0966666666' });
    const secret = T.newSecret();
    t.db.run('UPDATE users SET totp_secret = ?, totp_enabled = 1 WHERE id = ?', secret, a.id);
    const c = t.client(), r = await c.post('/api/auth/login', { username: 'otp@x.vn', password: PW });
    assert.equal(r.status, 200); assert.equal(r.data.need_otp, true);
    assert.equal((await c.get('/api/me')).status, 401, 'chưa qua bước 2 thì chưa có phiên');
    assert.equal((await c.post('/api/auth/login/otp', { challenge: r.data.challenge, code: '000000' })).status, 401);
    assert.equal((await c.post('/api/auth/login/otp', { challenge: r.data.challenge, code: T.totp(secret) })).status, 200);
    assert.equal((await c.get('/api/me')).data.user.id, a.id);
    // sai 5 lần, đổi qua lại tên / email / SĐT: vẫn bị khóa chung, kể cả khi nhập đúng mật khẩu
    const c2 = t.client();
    for (const id of [a.username, 'otp@x.vn', '0966666666', '+84966666666', a.username]) assert.equal((await c2.post('/api/auth/login', { username: id, password: 'sai-mat-khau-1' })).status, 401);
    // AU4: khóa theo TÀI KHOẢN trả đúng 401 như sai mật khẩu (kể cả mật khẩu đúng), không phải 429 riêng; định danh lạ cũng 401, hai bên không phân biệt được
    for (const id of [a.username, 'otp@x.vn', '0966666666', 'khong.co@x.vn', '0999999999']) assert.equal((await c2.post('/api/auth/login', { username: id, password: PW })).status, 401, id);
  } finally { await t.stop(); }
});

test('ST: đối tác đăng nhập bằng email / SĐT; tự sửa email / SĐT cần mật khẩu hiện tại', async () => {
  const t = await start();
  try {
    const pid = t.db.run('INSERT INTO ph_partners(code, name, types) VALUES (?,?,?)', 'PRX', 'Đối tác X', 'buyer').id;
    const p = await mk(t, { kind: 'partner', partner_type: 'buyer', partner_id: pid, roles: undefined, email: 'dt@x.vn', phone: '0988888888' });
    const c = t.client();
    assert.equal((await c.post('/api/auth/login', { username: 'DT@x.vn', password: PW })).status, 200);
    assert.equal((await c.get('/api/me')).data.user.kind, 'partner');
    assert.equal((await t.client().post('/api/auth/login', { username: '+84988888888', password: PW })).status, 200);
    assert.equal((await c.post('/api/auth/contact', { password: PW, email: 'moi@x.vn' })).status, 403, 'đối tác do admin sửa, không tự sửa');
    // nhân viên tự sửa
    const s = await mk(t, { email: 'nv@x.vn' }), sc = t.client();
    await sc.post('/api/auth/login', { username: 'nv@x.vn', password: PW });
    assert.equal((await sc.post('/api/auth/password', { old_password: PW, new_password: PW + 'x' })).status, 200);
    assert.equal((await sc.post('/api/auth/contact', { password: 'sai-mat-khau-1', email: 'moi@x.vn' })).status, 400);
    assert.equal((await sc.post('/api/auth/contact', { password: PW + 'x', email: 'moi@x.vn', phone: '0977000111' })).status, 200);
    assert.deepEqual((await sc.get('/api/auth/contact')).data, { email: 'moi@x.vn', phone: '0977000111' }, 'màn tự sửa đọc lại email / SĐT của mình');
    assert.equal((await c.get('/api/auth/contact')).status, 403, 'đối tác không mở màn này');
    assert.equal((await t.client().get('/api/auth/contact')).status, 401);
    assert.equal((await t.client().post('/api/auth/login', { username: 'moi@x.vn', password: PW + 'x' })).status, 200);
    assert.equal((await t.client().post('/api/auth/login', { username: '0977000111', password: PW + 'x' })).status, 200);
    assert.equal((await t.client().post('/api/auth/login', { username: 'nv@x.vn', password: PW + 'x' })).status, 401, 'email cũ hết dùng');
    assert.equal((await sc.post('/api/auth/contact', { password: PW + 'x', email: 'dt@x.vn' })).status, 409);
    assert.equal((await sc.post('/api/auth/contact', { password: PW + 'x' })).status, 400);
    assert.ok(s.id !== p.id);
    const au = JSON.stringify(t.db.all('SELECT detail FROM audit_log'));
    assert.ok(!au.includes('moi@x.vn') && !au.includes('0977000111'));  } finally { await t.stop(); }
});

test('ST (AU4): khóa theo tài khoản không phát lộ định danh cùng tài khoản; hết lượt theo chuỗi nhập thì 429 như định danh lạ', async () => {
  const t = await start();
  try {
    const a = await mk(t, { email: 'au4@x.vn', phone: '0944444444' });
    const c = t.client();
    for (let i = 0; i < 5; i++) assert.equal((await c.post('/api/auth/login', { username: a.username, password: 'sai-mat-khau-1' })).status, 401);
    // cùng tài khoản (email, SĐT) và định danh lạ: cùng mã trạng thái và cùng lời lỗi
    const same = [], other = [];
    for (const id of ['au4@x.vn', '0944444444']) same.push(await c.post('/api/auth/login', { username: id, password: 'sai-mat-khau-1' }));
    for (const id of ['la1@x.vn', '0977000111']) other.push(await c.post('/api/auth/login', { username: id, password: 'sai-mat-khau-1' }));
    assert.deepEqual([...same, ...other].map((r) => r.status), [401, 401, 401, 401]);
    assert.equal(new Set([...same, ...other].map((r) => r.data.error)).size, 1);
    // mật khẩu đúng vẫn bị từ chối khi khóa tài khoản (401), và lần lặp lại cùng chuỗi nhập đếm vào khóa theo chuỗi: sau 5 lần là 429 cho mọi chuỗi
    assert.equal((await c.post('/api/auth/login', { username: 'au4@x.vn', password: PW })).status, 401);
    for (let i = 0; i < 4; i++) await c.post('/api/auth/login', { username: 'au4@x.vn', password: 'sai-mat-khau-1' });
    assert.equal((await c.post('/api/auth/login', { username: 'au4@x.vn', password: 'sai-mat-khau-1' })).status, 429);
    for (let i = 0; i < 5; i++) await c.post('/api/auth/login', { username: 'la1@x.vn', password: 'sai-mat-khau-1' });
    assert.equal((await c.post('/api/auth/login', { username: 'la1@x.vn', password: 'sai-mat-khau-1' })).status, 429);
  } finally { await t.stop(); }
});

test('ST (AU5): tên đăng nhập toàn số được thử trước SĐT; SĐT trùng tên đăng nhập của người khác 409; tạo tên toàn số trùng SĐT 409', async () => {
  const t = await start();
  try {
    const a = await mk(t, { username: '0913800444' });
    const b = await mk(t);
    const dup = await t.admin.put('/api/users/' + b.id, { phone: '0913800444' });
    assert.equal(dup.status, 409, JSON.stringify(dup.data)); assert.match(dup.data.error, /Số điện thoại này đã dùng cho tài khoản khác/);
    // dữ liệu cũ đã trùng (ghi thẳng): chuỗi toàn số trỏ về tên đăng nhập trước
    t.db.run('UPDATE users SET phone_enc = ? WHERE id = ?', '0913800444', b.id);
    const r = await login(t, '0913800444');
    assert.equal(r.status, 200, JSON.stringify(r.data));
    const me = await (async () => { const c = t.client(); await c.post('/api/auth/login', { username: '0913800444', password: PW }); return (await c.get('/api/me')).data.user.id; })();
    assert.equal(me, a.id);
    // tạo tên đăng nhập toàn số trùng SĐT của tài khoản khác
    const x = await mk(t, { phone: '0911222333' });
    const bad = await t.admin.post('/api/users', { username: '0911222333', full_name: 'Trùng', password: PW, roles: ['nurse'] });
    assert.equal(bad.status, 409, JSON.stringify(bad.data)); assert.match(bad.data.error, /Tên đăng nhập trùng số điện thoại của tài khoản khác/);
    assert.ok(x.id);
  } finally { await t.stop(); }
});

test('ST (AU6): tự đổi email / SĐT của mình qua PUT /api/users/:id bị 403; giá trị không đổi thì lưu bình thường', async () => {
  const t = await start();
  try {
    const me = (await t.admin.get('/api/me')).data.user;
    const cur = (await t.admin.get('/api/auth/contact')).data;
    const same = await t.admin.put('/api/users/' + me.id, { full_name: me.full_name, email: cur.email || '', phone: cur.phone || '' });
    assert.equal(same.status, 200, JSON.stringify(same.data));
    const e = await t.admin.put('/api/users/' + me.id, { email: 'moi@x.vn' });
    assert.equal(e.status, 403); assert.match(e.data.error, /Email, số điện thoại đăng nhập/);
    const p = await t.admin.put('/api/users/' + me.id, { phone: '0912000111' });
    assert.equal(p.status, 403);
    // người khác vẫn sửa được
    const o = await mk(t);
    assert.equal((await t.admin.put('/api/users/' + o.id, { email: 'khac@x.vn' })).status, 200);
  } finally { await t.stop(); }
});