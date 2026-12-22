// Đợt 5 (phần nền): vị trí trong đối tác (users.partner_role), app điện thoại cho đối tác, thông báo đẩy tới đối tác.
const { test } = require('node:test');
const assert = require('node:assert');
const { start } = require('./helper');
const { PARTNER_ROLES, partnerRoleOf } = require('../core/accounts');

// Tạo tài khoản đối tác bằng API của admin rồi đăng nhập (đổi mật khẩu lần đầu như nhân viên).
async function partner(t, o) {
  const username = 'p' + Math.random().toString(36).slice(2, 9), password = 'Passw0rd123';
  // Đợt 5: tài khoản đối tác phải gắn một đối tác có thật trong danh bạ, đúng loại (core/accounts.js checkPartnerLink)
  const pid = o.partner_id ?? t.db.run('INSERT INTO ph_partners(code, name, types) VALUES (?,?,?)', 'PR' + username, 'Đối tác ' + username, o.partner_type).id;
  const r = await t.admin.post('/api/users', { username, full_name: o.full_name || username, password, kind: 'partner', partner_id: pid, ...o });
  if (r.status !== 200) return { status: r.status, data: r.data };
  const c = t.client();
  await c.post('/api/auth/login', { username, password });
  await c.post('/api/auth/password', { old_password: password, new_password: password + 'x' });
  c.userId = r.data.id;
  return c;
}

test('P5: vị trí trong đối tác: hợp lệ theo loại, bác sĩ đọc phim bắt buộc CCHN, loại không chia vị trí thì bỏ qua', async () => {
  const t = await start();
  try {
    assert.equal((await partner(t, { partner_type: 'imaging', partner_role: 'boss' })).status, 400, 'vị trí lạ');
    const noLic = await partner(t, { partner_type: 'imaging', partner_role: 'doctor' });
    assert.equal(noLic.status, 400); assert.equal(noLic.data.field, 'practice_license_no');
    const doc = await partner(t, { partner_type: 'imaging', partner_role: 'doctor', practice_license_no: ' CCHN-1 ' });
    const staff = await partner(t, { partner_type: 'imaging' });   // thiếu vị trí -> mặc định 'staff'
    const buyer = await partner(t, { partner_type: 'buyer', partner_role: 'doctor', practice_license_no: 'X' });   // không chia vị trí: bỏ qua cả hai
    const row = (id) => t.db.get('SELECT partner_role, practice_license_no FROM users WHERE id = ?', id);
    assert.deepEqual(row(doc.userId), { partner_role: 'doctor', practice_license_no: 'CCHN-1' });
    assert.deepEqual(row(staff.userId), { partner_role: 'staff', practice_license_no: null });
    assert.deepEqual(row(buyer.userId), { partner_role: null, practice_license_no: null });
    // /api/me: vị trí hiệu lực + nhãn
    const me = (await doc.get('/api/me')).data;
    assert.equal(me.user.partner_role, 'doctor'); assert.equal(me.user.practice_license_no, 'CCHN-1');
    assert.equal(me.partner_roles.imaging.doctor.license, true);
    assert.equal((await buyer.get('/api/me')).data.user.partner_role, null);
    // tài khoản cũ chưa có vị trí -> mặc định
    t.db.run('UPDATE users SET partner_role = NULL WHERE id = ?', staff.userId);
    assert.equal((await staff.get('/api/me')).data.user.partner_role, 'staff');
    // đổi vị trí: lên bác sĩ cần CCHN; có CCHN thì được; về tiếp nhận vẫn giữ CCHN
    assert.equal((await t.admin.put('/api/users/' + staff.userId, { partner_role: 'doctor' })).status, 400);
    assert.equal((await t.admin.put('/api/users/' + staff.userId, { partner_role: 'doctor', practice_license_no: 'CCHN-2' })).status, 200);
    // Đợt 5 (rà soát bảo mật): đổi vị trí / CCHN hủy mọi phiên đang mở của tài khoản đó
    assert.equal((await staff.get('/api/me')).status, 401, 'đổi vị trí hủy phiên cũ');
    assert.equal(t.db.get('SELECT partner_role AS r FROM users WHERE id = ?', staff.userId).r, 'doctor');
    assert.equal((await t.admin.put('/api/users/' + doc.userId, { practice_license_no: '' })).status, 400, 'bác sĩ đọc phim không bỏ được CCHN');
    // nhân viên: partner_role bị bỏ qua
    const nurse = await t.login('nurse');
    assert.equal((await nurse.get('/api/me')).data.user.partner_role, null);
    assert.equal(partnerRoleOf({ kind: 'staff', partner_role: 'doctor' }), null);
    assert.equal(partnerRoleOf({ kind: 'partner', partner_type: 'imaging', partner_role: 'x' }), Object.keys(PARTNER_ROLES.imaging)[0]);
  } finally { await t.stop(); }
});

test('P5: 2FA bắt buộc (khi bật) cho bác sĩ đọc phim của đối tác; menu đối tác lọc theo vị trí', async () => {
  const t = await start();
  try {
    const doc = await partner(t, { partner_type: 'imaging', partner_role: 'doctor', practice_license_no: 'CCHN-9' });
    const staff = await partner(t, { partner_type: 'imaging', partner_role: 'staff' });
    t.db.run("INSERT OR REPLACE INTO settings(key, value) VALUES ('security.require_2fa', '1')");   // sau khi tạo: admin cũng thuộc diện bắt buộc 2FA
    assert.equal((await doc.get('/api/me')).data.must_setup_2fa, true, 'ký báo cáo y khoa: bắt buộc 2FA');
    assert.equal((await staff.get('/api/me')).data.must_setup_2fa, false);
    t.db.run("DELETE FROM settings WHERE key = 'security.require_2fa'");
    // menu cổng CĐHA hiện cho cả hai vị trí (không khai báo partner_roles)
    for (const c of [doc, staff]) assert.ok((await c.get('/api/me')).data.menu.some((m) => m.key === 'img_ptl_orders'));
  } finally { await t.stop(); }
});

test('P5: thông báo đẩy: đối tác đăng ký được máy; tin tới đối tác chỉ theo danh sách cụ thể, không theo vai trò', async () => {
  process.env.PUSH_ALLOW_LOCAL = '1';
  const t = await start();
  try {
    const p = await partner(t, { partner_type: 'logistics' });
    assert.equal((await p.get('/api/push/key')).status, 200);
    const crypto = require('node:crypto'), W = require('../modules/push/webpush');
    const e = crypto.createECDH('prime256v1'); e.generateKeys();
    const sub = { endpoint: 'http://127.0.0.1:9999/p5-dev', keys: { p256dh: W.b64u(e.getPublicKey()), auth: W.b64u(crypto.randomBytes(16)) } };
    assert.equal((await p.post('/api/push/subscribe', sub)).status, 200);
    assert.equal((await p.post('/api/push/check', { endpoint: sub.endpoint })).data.known, true);
    const svc = t.app.ctx.services.push;
    // theo vai trò: không bao giờ tới đối tác (kể cả khi gọi vai trò 'partner')
    const before = t.db.get('SELECT COUNT(*) AS n FROM push_log WHERE user_id = ?', p.userId).n;
    await svc.toRoles(['partner'], { kind: 'x', title: 'T', body: 'B' });
    assert.equal(t.db.get('SELECT COUNT(*) AS n FROM push_log WHERE user_id = ?', p.userId).n, before, 'toRoles bỏ qua đối tác');
    // danh sách cụ thể: có gửi (không có máy chủ đẩy ở cổng 9999 -> có dòng nhật ký, lỗi mạng)
    await svc.toUsers([p.userId], { kind: 'gh_new', title: 'Có đơn giao mới', body: 'Có đơn giao mới' });
    assert.equal(t.db.get('SELECT COUNT(*) AS n FROM push_log WHERE user_id = ?', p.userId).n, before + 1, 'toUsers gửi tới đối tác');
    assert.equal((await p.post('/api/push/unsubscribe', { endpoint: sub.endpoint })).status, 200);
    // route ANY khác vẫn bị chặn với đối tác
    assert.equal((await p.get('/api/users/lookup')).status, 403);
  } finally { await t.stop(); delete process.env.PUSH_ALLOW_LOCAL; }
});
