// Ghép các nhóm Đợt 3: xóa tài khoản app dọn dữ liệu của mọi mô-đun (thuốc tự khai, đồng ý chia sẻ, chỉ mục lịch đặt),
// thông báo của người nhà mở đúng hồ sơ (ref có profile_id), số điện thoại đăng ký lại được sau khi xóa.
const test = require('node:test');
const assert = require('node:assert');
const { startPA } = require('./pa_helper');

const oldOtps = (s) => s.p.pdb.run('UPDATE pa_otps SET created_at = ?', new Date(Date.now() - 3600e3).toISOString());   // qua giới hạn gửi lại mã

test('ghép đợt 3: xóa tài khoản dọn dữ liệu mọi mô-đun, giữ nhật ký; đăng ký lại được', async () => {
  const s = await startPA();
  try {
    const bn = await s.patient('0905111222', { full_name: 'Lê Thị Xóa', dob: '1985-03-03', gender: 'female' });
    const me = await bn.me(), prof = me.self_profile_id;
    const pid = s.inClinic('PKA', (sv, db) => db.run("INSERT INTO patients(code, full_name, dob, gender) VALUES ('BNX1', 'Lê Thị Xóa', '1985-03-03', 'female')").id);
    s.p.pdb.run("INSERT INTO pa_links(profile_id, tenant_code, patient_id, patient_code, method, level) VALUES (?, 'PKA', ?, 'BNX1', 'staff', 'M1')", prof, pid);
    // thuốc tự khai (nhóm TH)
    const med = await bn.post('/api/patient/meds/self', { profile_id: prof, name: 'Vitamin C', dose: '1 viên/ngày' });
    assert.equal(med.status, 200, JSON.stringify(med.data));
    // đồng ý chia sẻ (nhóm CS) cần OTP xác nhận lại
    oldOtps(s); await bn.elevate();
    const sh = (await bn.get('/api/patient/sharing?profile_id=' + prof)).data;
    const on = await bn.put('/api/patient/sharing', { profile_id: prof, accept: true, text_version: sh.text.version });
    assert.equal(on.status, 200, JSON.stringify(on.data));
    // chỉ mục lịch đặt qua app (nhóm DK)
    s.p.pdb.run("INSERT INTO pa_bookings(account_id, profile_id, tenant_code, appointment_code, start_at) VALUES (?, ?, 'PKA', 'APPX1', '2030-01-01T08:00')", me.account.id, prof);
    // xóa tài khoản (nhóm LK)
    assert.equal((await bn.post('/api/patient/account/delete', { confirm: 'XOA' })).status, 200);
    const db = s.p.pdb;
    assert.equal(db.get('SELECT COUNT(*) n FROM pa_self_meds WHERE profile_id = ?', prof).n, 0, 'thuốc tự khai đã xóa');
    assert.equal(db.get("SELECT COUNT(*) n FROM pa_consents WHERE profile_id = ? AND status = 'active'", prof).n, 0, 'đồng ý chia sẻ đã rút');
    assert.ok(db.get("SELECT COUNT(*) n FROM pa_consents WHERE profile_id = ? AND status = 'withdrawn'", prof).n >= 1, 'giữ dòng đồng ý để chứng minh lịch sử');
    assert.equal(db.get('SELECT COUNT(*) n FROM pa_bookings WHERE account_id = ?', me.account.id).n, 0, 'chỉ mục lịch đặt đã xóa');
    assert.equal(db.get("SELECT COUNT(*) n FROM pa_links WHERE profile_id = ? AND status = 'active'", prof).n, 0, 'liên kết đã hủy');
    assert.equal(db.get('SELECT status FROM pa_accounts WHERE id = ?', me.account.id).status, 'deleted');
    assert.ok(db.get('SELECT COUNT(*) n FROM pa_audit WHERE account_id = ?', me.account.id).n > 0, 'nhật ký thao tác vẫn giữ');
    assert.equal((await bn.get('/api/patient/me')).status, 401, 'phiên đã đăng xuất');
    // cùng số điện thoại đăng ký lại thành tài khoản mới, không thấy dữ liệu cũ
    oldOtps(s);
    const again = await s.patient('0905111222', { full_name: 'Lê Thị Mới', dob: '1985-03-03', gender: 'female' });
    const m2 = await again.me();
    assert.notEqual(m2.account.id, me.account.id);
    assert.equal(m2.links.length, 0);
    const meds = await again.get('/api/patient/meds?profile_id=' + m2.self_profile_id);
    assert.equal(meds.status, 200, JSON.stringify(meds.data));
    assert.equal((meds.data.self || []).length, 0, 'tài khoản mới không thấy thuốc tự khai cũ');
  } finally { await s.stop(); }
});

test('ghép đợt 3: thông báo của người nhà có profile_id để app mở đúng hồ sơ', async () => {
  const s = await startPA();
  try {
    const bn = await s.patient('0905333444');
    const kid = (await bn.post('/api/patient/profiles', { relation: 'child', full_name: 'Bé Thông Báo', dob: '2021-01-01', gender: 'male', confirm_guardian: true })).data;
    const pid = s.inClinic('PKA', (sv, db) => db.run("INSERT INTO patients(code, full_name, dob, gender) VALUES ('BNK1', 'Bé Thông Báo', '2021-01-01', 'male')").id);
    s.p.pdb.run("INSERT INTO pa_links(profile_id, tenant_code, patient_id, patient_code, method, level) VALUES (?, 'PKA', ?, 'BNK1', 'staff', 'M1')", kid.id, pid);
    const n = s.inClinic('PKA', (sv, db, e) => e.app.ctx.platform.services.patients.notifyPatient({ tenantCode: 'PKA', patientId: pid, kind: 'result', title: 'Có kết quả mới', ref: '#results' }));
    assert.equal(n, 1);
    const it = (await bn.get('/api/patient/notifications')).data.items.find(x => x.kind === 'result');
    assert.equal(it.ref, '#results?profile_id=' + kid.id);
    assert.equal(it.profile_id, kid.id);
  } finally { await s.stop(); }
});
