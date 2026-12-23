// Lõi app bệnh nhân: đăng nhập OTP, phiên riêng (cookie pt), hoàn tất đăng ký, hồ sơ người nhà, xác nhận lại bằng OTP,
// đăng xuất mọi thiết bị, hộp thư, dịch vụ đặt lịch của phòng khám (ctx.services.booking), mã hóa nhị phân, loại đối tác CĐHA.
const test = require('node:test');
const assert = require('node:assert');
const { startPA, localStamp } = require('./pa_helper');
const C = require('../core/crypto');

test('mã hóa nhị phân: encryptBuffer/decryptBuffer giữ nguyên dữ liệu, sai khóa thì lỗi', () => {
  const k1 = C.forKey(Buffer.alloc(32, 1)), k2 = C.forKey(Buffer.alloc(32, 2));
  const buf = Buffer.from([0, 1, 2, 250, 255, 7, 8, 9]);
  const e = k1.encryptBuffer(buf);
  assert.ok(Buffer.isBuffer(e)); assert.equal(e.length, buf.length + 30);
  assert.deepEqual(k1.decryptBuffer(e), buf);
  assert.throws(() => k2.decryptBuffer(e));
  assert.throws(() => k1.decryptBuffer(Buffer.from('xx')));
});

test('app bệnh nhân: OTP, hoàn tất đăng ký, phiên tách biệt, hồ sơ người nhà, xác nhận lại, đăng xuất mọi nơi', async () => {
  const s = await startPA();
  try {
    const c = s.client();
    // chưa đăng nhập
    assert.equal((await c.get('/api/patient/me')).status, 401);
    // CSRF: yêu cầu ghi thiếu header bị chặn kể cả route công khai
    assert.equal((await c.post('/api/patient/auth/otp', { phone: '0901234567' }, { 'X-Requested-With': '' })).status, 403);
    // SĐT sai định dạng
    assert.equal((await c.post('/api/patient/auth/otp', { phone: '12345' })).status, 400);
    const o = await c.post('/api/patient/auth/otp', { phone: '0901 234 567' });
    assert.equal(o.status, 200); assert.equal(o.data.phone_masked, '090****567'); assert.match(o.data.dev_code, /^\d{6}$/);
    // gửi lại quá nhanh
    assert.equal((await c.post('/api/patient/auth/otp', { phone: '0901234567' })).status, 429);
    // sai mã: còn lượt
    const wrong = o.data.dev_code === '000000' ? '111111' : '000000';
    const bad = await c.post('/api/patient/auth/verify', { phone: '0901234567', code: wrong });
    assert.equal(bad.status, 400); assert.equal(bad.data.tries_left, 4);
    const v = await c.post('/api/patient/auth/verify', { phone: '0901234567', code: o.data.dev_code });
    assert.equal(v.status, 200); assert.equal(v.data.new_account, true); assert.equal(v.data.need_onboarding, true);
    assert.ok(c.jar.pt, 'cookie pt'); assert.ok(!c.jar.sid && !c.jar.psid);
    // mã đã dùng không dùng lại được
    assert.equal((await c.post('/api/patient/auth/verify', { phone: '0901234567', code: o.data.dev_code })).status, 400);
    // chưa hoàn tất đăng ký: /me được, việc khác bị chặn
    const me0 = (await c.get('/api/patient/me')).data;
    assert.equal(me0.need_onboarding, true); assert.equal(me0.profiles.length, 0);
    const blocked = await c.get('/api/patient/profiles');
    assert.equal(blocked.status, 403); assert.equal(blocked.data.need_onboarding, true);
    const terms = (await c.get('/api/patient/terms')).data;
    assert.ok(terms.text.length > 100);
    assert.equal((await c.post('/api/patient/onboard', { full_name: 'A', dob: '1990-01-01', gender: 'male', accept_terms: true, terms_version: terms.version })).status, 400);
    assert.equal((await c.post('/api/patient/onboard', { full_name: 'Nguyễn Văn An', dob: '1990-02-30', gender: 'male', accept_terms: true, terms_version: terms.version })).status, 400);
    assert.equal((await c.post('/api/patient/onboard', { full_name: 'Nguyễn Văn An', dob: '1990-01-01', gender: 'male', accept_terms: false, terms_version: terms.version })).status, 400);
    assert.equal((await c.post('/api/patient/onboard', { full_name: 'Nguyễn Văn An', dob: '1990-01-01', gender: 'male', accept_terms: true, terms_version: 'cu' })).status, 409);
    const ob = await c.post('/api/patient/onboard', { full_name: '  Nguyễn   Văn An ', dob: '1990-01-01', gender: 'male', accept_terms: true, terms_version: terms.version });
    assert.equal(ob.status, 200); assert.equal(ob.data.profiles[0].full_name, 'Nguyễn Văn An');
    const me = (await c.get('/api/patient/me')).data;
    assert.equal(me.need_onboarding, false); assert.ok(me.self_profile_id); assert.equal(me.account.phone_masked, '090****567');
    // dữ liệu cá nhân trên platform.db đã mã hóa
    const raw = s.p.pdb.get('SELECT * FROM pa_profiles WHERE id = ?', me.self_profile_id);
    assert.ok(!String(raw.full_name_enc).includes('Nguyễn')); assert.ok(!String(raw.dob_enc).includes('1990'));
    assert.ok(!String(s.p.pdb.get('SELECT phone_enc FROM pa_accounts').phone_enc).includes('0901234567'));
    // hồ sơ người nhà
    assert.equal((await c.post('/api/patient/profiles', { relation: 'child', full_name: 'Nguyễn Bé', dob: '2020-03-04', gender: 'female' })).status, 400);   // thiếu xác nhận giám hộ
    const kid = await c.post('/api/patient/profiles', { relation: 'child', full_name: 'Nguyễn Bé', dob: '2020-03-04', gender: 'female', confirm_guardian: true });
    assert.equal(kid.status, 200); assert.equal(kid.data.relation_label, 'Con');
    assert.equal((await c.put('/api/patient/profiles/' + kid.data.id, { dob: '2099-01-01' })).status, 400);
    assert.equal((await c.put('/api/patient/profiles/' + kid.data.id, { full_name: 'Nguyễn Bé Na' })).data.full_name, 'Nguyễn Bé Na');
    assert.equal((await c.post(`/api/patient/profiles/${me.self_profile_id}/delete`)).status, 409);
    // tài khoản khác không thấy/sửa hồ sơ của mình
    const other = await s.patient('0912345678');
    assert.equal((await other.put('/api/patient/profiles/' + kid.data.id, { full_name: 'Hack' })).status, 404);
    assert.equal((await c.post(`/api/patient/profiles/${kid.data.id}/delete`)).status, 200);
    // phiên bệnh nhân không vào được API nhân viên / admin hệ thống
    assert.equal((await c.get('/api/me?clinic=PKA')).status, 401);
    assert.equal((await c.get('/api/platform/me')).status, 401);
    // xác nhận lại bằng OTP
    assert.equal((await c.get('/api/patient/me')).data.elevated, false);
    const eo = await c.post('/api/patient/auth/elevate/otp');
    assert.equal(eo.status, 200);
    assert.equal((await c.post('/api/patient/auth/elevate', { code: eo.data.dev_code })).status, 200);
    assert.equal((await c.get('/api/patient/me')).data.elevated, true);
    // đăng nhập máy thứ hai -> thông báo thiết bị mới (khác trình duyệt), rồi đăng xuất mọi nơi
    const c2 = s.client({ 'User-Agent': 'Mozilla/5.0 (Linux; Android 14) Chrome/130.0 Mobile' });
    s.p.pdb.run('UPDATE pa_otps SET created_at = ?', new Date(Date.now() - 120e3).toISOString());   // giả lập đã qua thời gian chờ gửi lại
    const o2 = await c2.post('/api/patient/auth/otp', { phone: '0901234567' });
    assert.equal(o2.status, 200);
    assert.equal((await c2.post('/api/patient/auth/verify', { phone: '0901234567', code: o2.data.dev_code })).data.new_account, false);
    const inbox = (await c.get('/api/patient/notifications')).data;
    assert.ok(inbox.items.some(n => n.kind === 'security'), JSON.stringify(inbox));
    assert.equal((await c.post('/api/patient/notifications/read', {})).status, 200);
    assert.equal((await c.get('/api/patient/notifications?unread=1')).data.items.length, 0);
    assert.equal((await c.get('/api/patient/auth/sessions')).data.length, 2);
    assert.equal((await c2.post('/api/patient/auth/logout-all')).data.sessions, 2);
    assert.equal((await c.get('/api/patient/me')).status, 401);
    // nhật ký tài khoản bệnh nhân chỉ thêm
    assert.throws(() => s.p.pdb.run('DELETE FROM pa_audit'));
  } finally { await s.stop(); }
});

test('nền tảng: route bệnh nhân phải bắt đầu /api/patient/, dịch vụ đặt lịch của phòng khám, loại đối tác CĐHA', async () => {
  const s = await startPA();
  try {
    // dịch vụ ctx.services.booking gọi từ nền tảng (không có người dùng nhân viên). Kiểm thử đặt theo bác sĩ đã chọn: bật cho chọn bác sĩ.
    s.inClinic('PKA', (sv, db) => db.run("INSERT OR REPLACE INTO settings(key, value) VALUES ('patientapp.booking_choose_doctor', '1')"));
    const ds = s.inClinic('PKA', (sv) => sv.booking.doctors());
    assert.ok(ds.length >= 2);
    let day = new Date(Date.now() + 86400e3); while (day.getDay() === 0) day = new Date(day.getTime() + 86400e3);   // tránh Chủ nhật (phòng khám nghỉ)
    const date = localStamp(day).slice(0, 10);
    const slots = s.inClinic('PKA', (sv) => sv.booking.slots(ds[0].id, date));
    assert.ok(slots.length > 0);
    const consent = s.inClinic('PKA', (sv) => sv.booking.consent());
    const b = s.inClinic('PKA', (sv) => sv.booking.book({ doctor_id: ds[0].id, start_at: slots[0], full_name: 'trần thị bình', phone: '0987654321', dob: '1985', consent_version: consent.version }, { source: 'app' }));
    assert.equal(b.status, 'confirmed'); assert.equal(b.source, 'app'); assert.equal(b.guest_name, 'Trần Thị Bình'); assert.match(b.qr_svg, /^<svg/);
    assert.throws(() => s.inClinic('PKA', (sv) => sv.booking.book({ doctor_id: ds[0].id, start_at: slots[0], full_name: 'Lê C', phone: '0911111111', dob: '1980', consent_version: consent.version }, { source: 'zalo' })), (e) => e.status === 409);
    const z = s.inClinic('PKA', (sv) => sv.booking.book({ doctor_id: ds[0].id, start_at: slots[1], full_name: 'Lê C', phone: '0911111111', dob: '1980', consent_version: consent.version }, { source: 'zalo' }));
    assert.equal(z.status, 'pending');
    assert.throws(() => s.inClinic('PKA', (sv) => sv.booking.book({ doctor_id: ds[0].id, start_at: slots[2], full_name: 'Lê C', phone: '0911111111', dob: '1980', consent_version: 'cu' }, { source: 'app' })), (e) => e.status === 409);
    assert.equal(s.inClinic('PKA', (sv) => sv.booking.listByPhone('0987654321')).length, 1);
    assert.equal(s.inClinic('PKA', (sv) => sv.booking.find(b.code)).code, b.code);
    assert.equal(s.inClinic('PKA', (sv) => sv.booking.cancel(b.code, { by: 'app' })).ok, true);
    assert.equal(s.inClinic('PKA', (sv) => sv.booking.find(b.code)).status, 'cancelled');
    // phòng khám khác không thấy lịch của PKA
    assert.equal(s.inClinic('PKB', (sv) => sv.booking.listByPhone('0987654321')).length, 0);
    // dịch vụ nền tảng gọi từ phòng khám (ctx.platform.services.patients): báo cho tài khoản đã liên kết
    const bn = await s.patient('0977000111');
    const me = await bn.me();
    const pid = s.inClinic('PKA', (sv, db) => db.run("INSERT INTO patients(code, full_name, dob, gender) VALUES ('BNT1', 'Bệnh Nhân Thử', '1990-01-15', 'female')").id);
    s.p.pdb.run("INSERT INTO pa_links(profile_id, tenant_code, patient_id, patient_code, method, level) VALUES (?, 'PKA', ?, 'BNT1', 'staff', 'M1')", me.self_profile_id, pid);
    const ps = s.inClinic('PKA', (sv, db, e) => e.app.ctx.platform.services.patients);
    assert.deepEqual(s.inClinic('PKA', () => ps.linkedPatientIds('PKA')), [pid]);
    assert.equal(s.inClinic('PKA', () => ps.notifyPatient({ tenantCode: 'PKA', patientId: pid, kind: 'result', title: 'Có kết quả mới tại Phòng khám PKA' })), 1);
    const inbox = (await bn.get('/api/patient/notifications')).data;
    assert.ok(inbox.items.some(n => n.kind === 'result' && n.tenant_name === 'Phòng khám PKA'), JSON.stringify(inbox));
    // tiêu đề thông báo lưu mã hóa bằng khóa chủ (gọi từ ngữ cảnh phòng khám vẫn dùng khóa chủ)
    assert.ok(!s.p.pdb.get("SELECT title_enc FROM pa_notifications WHERE kind = 'result'").title_enc.includes('kết quả'));
    assert.equal((await bn.get('/api/patient/me')).data.links.length, 1);
    // tính năng gói: patient_app có ở gói Chuyên nghiệp
    assert.ok(s.p.planOf('pro').features.includes('patient_app'));
    assert.ok(!s.p.planOf('basic').features.includes('patient_app'));
    // loại đối tác CĐHA tạo được tài khoản
    const ql = await s.staff('PKA', 'quanly');
    const pt = await ql.post('/api/ph/partners', { name: 'Trung tâm CĐHA Thử', types: ['imaging'] });
    assert.equal(pt.status, 200, JSON.stringify(pt.data));
    assert.ok((await ql.get('/api/ph/partner-options?type=imaging')).data.some(x => x.id === pt.data.id));
    const admin = await s.staff('PKA', 'chu');
    const r = await admin.post('/api/users', { kind: 'partner', partner_type: 'imaging', partner_id: pt.data.id, username: 'cdha_test', full_name: 'Trung tâm CĐHA', password: 'Passw0rd123' });
    assert.equal(r.status, 200, JSON.stringify(r.data));
  } finally { await s.stop(); }
});

test('nền tảng: kiểm tra khai báo route bệnh nhân', () => {
  const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
  const dir = fs.mkdtempSync(path.join(process.env.KIROCREW_SCRATCH || os.tmpdir(), 'pa-mod-'));
  fs.writeFileSync(path.join(dir, 'x.js'), "module.exports = { routes(pr) { pr.get('/api/other/x', 'patient', () => ({})); } };");
  const { createPlatform } = require('../core/platform');
  const data = fs.mkdtempSync(path.join(process.env.KIROCREW_SCRATCH || os.tmpdir(), 'pa-data-'));
  assert.throws(() => createPlatform({ dataDir: data, platformModulesDir: dir, log: () => {} }), /\/api\/patient\//);
});
