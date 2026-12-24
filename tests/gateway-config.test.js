// Cấu hình cổng SMS / email trên giao diện /platform (lưu mã hóa trong platform.db, đè biến môi trường)
// và: người khác sửa tài khoản (vai trò, quyền hạn, khu vực, thông tin) thì người đó bị đăng xuất ngay.
const test = require('node:test');
const assert = require('node:assert');
const { startPA, client } = require('./pa_helper');

const ENV = ['SMS_PROVIDER', 'SMS_BRANDNAME', 'EMAIL_PROVIDER', 'EMAIL_FROM', 'SMTP_HOST', 'SMTP_PASS'];
const saved = Object.fromEntries(ENV.map((k) => [k, process.env[k]]));
const resetEnv = () => { for (const k of ENV) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; } };

async function sys(base) {
  const c = client(base);
  assert.equal((await c.post('/api/platform/login', { username: 'sysadmin', password: process.env.PLATFORM_ADMIN_PASSWORD })).status, 200);
  return c;
}

test('cấu hình email trên giao diện: cần mật khẩu, lưu mã hóa, không trả mật khẩu, có hiệu lực ngay, xóa thì về biến môi trường', async () => {
  for (const k of ENV) delete process.env[k];
  const s = await startPA({ clinics: ['PKA'] });
  try {
    const anon = client(s.base);
    assert.equal((await anon.get('/api/platform/email/config')).status, 401);
    assert.equal((await anon.put('/api/platform/email/config', { values: {} })).status, 401);
    const a = await sys(s.base);
    const f0 = (await a.get('/api/platform/email/config')).data.fields;
    assert.ok(f0.find((f) => f.key === 'SMTP_PASS').secret);
    assert.equal((await a.get('/api/platform/email/status')).data.live, false);
    const values = { EMAIL_PROVIDER: 'smtp', EMAIL_FROM: 'khongtraloi@bonedoc.vn', SMTP_HOST: 'smtp.bonedoc.vn', SMTP_PASS: 'MatKhauSmtp#1' };
    const bad = await a.put('/api/platform/email/config', { password: 'sai', values });
    assert.equal(bad.status, 400); assert.equal(bad.data.field, 'password');
    const ok = await a.put('/api/platform/email/config', { password: process.env.PLATFORM_ADMIN_PASSWORD, values });
    assert.equal(ok.status, 200, JSON.stringify(ok.data));
    assert.deepEqual(ok.data.changed.sort(), Object.keys(values).sort());
    assert.equal(ok.data.status.live, true);
    assert.equal(ok.data.status.provider, 'smtp');
    // Dịch vụ email của phòng khám thấy ngay cấu hình mới
    assert.equal(s.emailSvc('PKA').live(), true);
    // Không trả mật khẩu, CSDL không lưu rõ
    const view = (await a.get('/api/platform/email/config')).data.fields;
    const pass = view.find((f) => f.key === 'SMTP_PASS');
    assert.equal(pass.value, ''); assert.equal(pass.set, true); assert.equal(pass.source, 'ui');
    assert.ok(!JSON.stringify(view).includes('MatKhauSmtp#1'));
    const rows = s.p.pdb.all("SELECT * FROM gateway_settings WHERE channel = 'email'");
    assert.equal(rows.length, 4);
    assert.ok(!JSON.stringify(rows).includes('MatKhauSmtp#1') && !JSON.stringify(rows).includes('smtp.bonedoc.vn'));
    // Kiểm giá trị: lựa chọn lạ, xuống dòng
    const b2 = await a.put('/api/platform/email/config', { password: process.env.PLATFORM_ADMIN_PASSWORD, values: { SMTP_SECURE: 'abc' } });
    assert.equal(b2.status, 400); assert.equal(b2.data.field, 'SMTP_SECURE');
    const b3 = await a.put('/api/platform/email/config', { password: process.env.PLATFORM_ADMIN_PASSWORD, values: { EMAIL_FROM_NAME: 'a\r\nBcc: x@y.z' } });
    assert.equal(b3.status, 400);
    // Lỗi gõ đã gặp: dấu phẩy thay dấu chấm. Báo ngay ở ô, không lưu, cổng vẫn chạy thật với địa chỉ cũ.
    const b4 = await a.put('/api/platform/email/config', { password: process.env.PLATFORM_ADMIN_PASSWORD, values: { EMAIL_FROM: 'anhk41173@gmail,com' } });
    assert.equal(b4.status, 400); assert.equal(b4.data.field, 'EMAIL_FROM'); assert.match(b4.data.error, /dấu phẩy/);
    const b5 = await a.put('/api/platform/email/config', { password: process.env.PLATFORM_ADMIN_PASSWORD, values: { EMAIL_FROM: 'khong-phai-email' } });
    assert.equal(b5.status, 400); assert.equal(b5.data.field, 'EMAIL_FROM');
    assert.equal((await a.get('/api/platform/email/status')).data.live, true, 'địa chỉ cũ vẫn giữ');
    // Để trống = xóa giá trị đã lưu, quay về biến môi trường (ở đây không có) -> mô phỏng
    const clr = await a.put('/api/platform/email/config', { password: process.env.PLATFORM_ADMIN_PASSWORD, values: { EMAIL_PROVIDER: '' } });
    assert.deepEqual(clr.data.changed, ['EMAIL_PROVIDER']);
    assert.equal(clr.data.status.live, false);
    // Nhật ký nền tảng chỉ có tên khóa
    const au = s.p.pdb.all("SELECT * FROM platform_audit WHERE action = 'email_config'");
    assert.ok(au.length >= 2); assert.ok(!JSON.stringify(au).includes('MatKhauSmtp#1'));
  } finally { await s.stop(); resetEnv(); }
});

test('phòng khám tự đặt tên email gửi khách (cùng địa chỉ, khác tên), chỉ chủ / quản trị sửa', async () => {
  const s = await startPA({ clinics: ['PKA'] });
  try {
    const chu = await s.staff('PKA', 'chu'), ql = await s.staff('PKA', 'quanly'), bs = await s.staff('PKA', 'bacsi');
    const g = await chu.get('/api/adm/email-sender');
    assert.equal(g.status, 200, JSON.stringify(g.data));
    assert.equal(g.data.from_name, 'Phòng khám PKA');
    assert.equal(g.data.custom_name, null);
    assert.equal((await bs.get('/api/adm/email-sender')).status, 403, 'bác sĩ không xem được');
    assert.equal((await ql.get('/api/adm/email-sender')).status, 200, 'quản lý xem được');
    assert.equal((await ql.put('/api/adm/email-sender', { from_name: 'X' })).status, 403, 'quản lý không sửa được');
    const bad = await chu.put('/api/adm/email-sender', { from_name: 'A <B>' });
    assert.equal(bad.status, 400); assert.equal(bad.data.field, 'from_name');
    const ok = await chu.put('/api/adm/email-sender', { from_name: 'Nha khoa A', reply_to: ' LienHe@PKA.vn ' });
    assert.equal(ok.status, 200, JSON.stringify(ok.data));
    assert.equal(ok.data.from_name, 'Nha khoa A');
    assert.equal(ok.data.reply_to, 'lienhe@pka.vn');
    const svc = s.emailSvc('PKA');
    svc.send({ to: 'bn@x.vn', template: 'test', vars: { time: '1' } }, { tenant: 'PKA' });
    const ob = svc.mockOutbox().at(-1);
    assert.equal(ob.from_name, 'Nha khoa A');
    assert.equal(ob.reply_to, 'lienhe@pka.vn');
    // Ghi nhật ký ở phòng khám.
    const au = s.inClinic('PKA', (svc, db) => db.all("SELECT * FROM audit_log WHERE action = 'update' AND entity = 'email_sender'"));
    assert.ok(au.length >= 1);
  } finally { await s.stop(); }
});

test('cấu hình SMS trên giao diện đè biến môi trường; giới hạn quảng cáo tối đa 3', async () => {
  for (const k of ENV) delete process.env[k];
  process.env.SMS_BRANDNAME = 'TUENV';
  const s = await startPA({ clinics: ['PKA'] });
  try {
    const a = await sys(s.base);
    const v0 = (await a.get('/api/platform/sms/config')).data.fields.find((f) => f.key === 'SMS_BRANDNAME');
    assert.equal(v0.value, 'TUENV'); assert.equal(v0.source, 'env');
    const r = await a.put('/api/platform/sms/config', { password: process.env.PLATFORM_ADMIN_PASSWORD, values: { SMS_BRANDNAME: 'BONEDOC' } });
    assert.equal(r.status, 200);
    assert.equal(r.data.status.brandname, 'BONEDOC');
    const bad = await a.put('/api/platform/sms/config', { password: process.env.PLATFORM_ADMIN_PASSWORD, values: { SMS_ADS_PHONE_DAY_MAX: '5' } });
    assert.equal(bad.status, 400); assert.equal(bad.data.field, 'SMS_ADS_PHONE_DAY_MAX');
  } finally { await s.stop(); resetEnv(); }
});

test('người khác sửa tài khoản thì người đó bị đăng xuất; tự sửa họ tên không bị', async () => {
  const s = await startPA({ clinics: ['PKA'] });
  try {
    const st = async (u) => { const c = await s.staff('PKA', u); c.noRelogin = true; return c; };
    const chu = await st('chu');
    const alive = async (c) => (await c.get('/api/me')).status === 200;
    // 1) đổi họ tên
    let bs = await st('bacsi');
    let r = await chu.put('/api/users/' + bs.me.id, { full_name: 'BS. Mẫu Đổi Tên' });
    assert.equal(r.status, 200); assert.equal(r.data.logged_out, true);
    assert.equal(await alive(bs), false);
    // lưu lại đúng giá trị cũ: không đăng xuất
    bs = await st('bacsi');
    r = await chu.put('/api/users/' + bs.me.id, { full_name: 'BS. Mẫu Đổi Tên' });
    assert.equal(r.data.logged_out, false);
    assert.equal(await alive(bs), true);
    // 2) đổi vai trò
    r = await chu.put(`/api/adm/users/${bs.me.id}/roles`, { roles: ['doctor', 'nurse'] });
    assert.equal(r.status, 200, JSON.stringify(r.data)); assert.equal(r.data.logged_out, true);
    assert.equal(await alive(bs), false);
    // 3) đổi quyền hạn riêng
    bs = await st('bacsi');
    const av = (await chu.get(`/api/users/${bs.me.id}/permissions`)).data.available.find((p) => !p.by_role);
    r = await chu.put(`/api/users/${bs.me.id}/permissions`, { grant: [av.key] });
    assert.equal(r.status, 200, JSON.stringify(r.data)); assert.equal(r.data.logged_out, true);
    assert.equal(await alive(bs), false);
    // 4) chủ tự sửa họ tên của mình: không bị đăng xuất
    r = await chu.put('/api/users/' + chu.me.id, { full_name: 'Chủ Đổi Tên' });
    assert.equal(r.status, 200); assert.equal(r.data.logged_out, false);
    assert.equal(await alive(chu), true);
  } finally { await s.stop(); }
});
