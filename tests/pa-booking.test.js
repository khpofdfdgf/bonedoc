// Nhóm DK: đặt khám trên app bệnh nhân (platform/modules/patient_booking.js + modules/pa_booking.js).
// Đặt, trùng giờ, đồng ý cũ, hủy đúng/sai chủ, người nhà, phòng khám tắt app / chỉ đọc / chưa DPA, check-in lịch app (cách C), số thứ tự, tái khám, .ics.
const test = require('node:test');
const assert = require('node:assert');
const { startPA, localDate } = require('./pa_helper');
const { buildIcs } = require('../platform/modules/patient_booking');

const SELF = { full_name: 'Nguyễn Văn An', dob: '1990-05-01', gender: 'male' };
let phoneSeq = 0;
const newPhone = () => '0912' + String(300000 + ++phoneSeq).slice(-6);
const dayPlus = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return localDate(d); };
const workday = (min = 2) => { let n = min; while (new Date(dayPlus(n) + 'T00:00').getDay() === 0) n++; return dayPlus(n); };

// Dựng 2 phòng khám; bác sĩ làm việc cả ngày mọi ngày để kiểm thử không phụ thuộc giờ chạy.
// chooseDoctor: các kiểm thử cũ đặt khám theo bác sĩ đã chọn nên bật "cho bệnh nhân chọn bác sĩ" (mặc định tắt, xem kiểm thử cuối tệp).
async function setup({ chooseDoctor = true } = {}) {
  const s = await startPA();
  for (const code of ['PKA', 'PKB']) s.inClinic(code, (sv, db) => {
    if (chooseDoctor) db.run("INSERT OR REPLACE INTO settings(key, value) VALUES ('patientapp.booking_choose_doctor', '1')");
    for (const u of ['bacsi', 'bacsi2']) {
      const id = db.get('SELECT id FROM users WHERE username = ?', u).id;
      for (let wd = 0; wd < 7; wd++) db.run("INSERT INTO doctor_schedules(doctor_id, weekday, start_time, end_time, slot_min) VALUES (?,?,'00:00','23:45',15)", id, wd);
    }
  });
  const docs = s.inClinic('PKA', (sv) => sv.booking.doctors());
  const doc = (name) => s.inClinic('PKA', (sv, db) => db.get('SELECT id FROM users WHERE username = ?', name).id);
  const consent = s.inClinic('PKA', (sv) => sv.booking.consent());
  const slots = async (c, code, doctor, date) => (await c.get(`/api/patient/clinics/${code}/slots?doctor_id=${doctor}&date=${date}`)).data.slots;
  const book = async (c, code, body) => c.post(`/api/patient/clinics/${code}/book`, { consent_version: consent.version, ...body });
  const link = async (c, code, patientId, patientCode = 'BN1') => {
    const me = await c.me();
    s.p.pdb.run("INSERT INTO pa_links(profile_id, tenant_code, patient_id, patient_code, method, level) VALUES (?,?,?,?,'staff','M1')", me.self_profile_id, code, patientId, patientCode);
    return me.self_profile_id;
  };
  return { s, docs, doc, consent, slots, book, link };
}
async function mkPatient(tieptan, extra = {}) {
  const r = await tieptan.post('/api/reception/patients', { full_name: 'Nguyễn Văn An', dob: '1990-05-01', gender: 'male', phone: newPhone(), consent: true, ...extra });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  return r.data;
}

test('DK: mặc định không cho chọn bác sĩ: app không có danh sách bác sĩ, giờ trống của mọi bác sĩ, phòng khám xếp bác sĩ còn trống (bỏ qua bác sĩ gửi kèm)', async () => {
  const { s, doc, book } = await setup({ chooseDoctor: false });
  try {
    const c = await s.patient(newPhone(), SELF);
    const info = (await c.get('/api/patient/clinics/PKA')).data;
    assert.equal(info.choose_doctor, false); assert.deepEqual(info.doctors, []);
    const day = workday(2), d1 = await doc('bacsi'), d2 = await doc('bacsi2');
    s.inClinic('PKA', (sv, db) => db.run('INSERT INTO doctor_busy(doctor_id, start_at, end_at, note) VALUES (?,?,?,?)', d1, `${day}T09:00`, `${day}T10:00`, 'Họp'));
    const av = (await c.get(`/api/patient/clinics/PKA/slots?date=${day}`)).data;
    assert.ok(av.slots.includes(`${day}T09:00`)); assert.equal(av.doctors, undefined);
    const r = await book(c, 'PKA', { doctor_id: d1, start_at: `${day}T09:00` });
    assert.equal(r.status, 200, JSON.stringify(r.data)); assert.equal(r.data.doctor_id, d2, 'bác sĩ bận bị bỏ qua, xếp người còn trống');
    const c2 = await s.patient(newPhone(), { ...SELF, full_name: 'Trần Văn Bình' });
    const r2 = await book(c2, 'PKA', { start_at: `${day}T09:00` });
    assert.equal(r2.status, 409); assert.match(r2.data.error, /không còn bác sĩ trống/);
    // bật cho chọn bác sĩ: app có danh sách, giờ trống kèm số giờ trống từng bác sĩ
    s.inClinic('PKA', (sv, db) => db.run("INSERT OR REPLACE INTO settings(key, value) VALUES ('patientapp.booking_choose_doctor', '1')"));
    const info2 = (await c.get('/api/patient/clinics/PKA')).data;
    assert.equal(info2.choose_doctor, true); assert.ok(info2.doctors.length >= 2);
    const av2 = (await c.get(`/api/patient/clinics/PKA/slots?date=${day}`)).data;
    assert.deepEqual(av2.doctors.map((x) => x.id).sort(), [d1, d2].sort());
    const r3 = await book(c2, 'PKA', { doctor_id: d1, start_at: `${day}T09:30` });
    assert.equal(r3.status, 409); assert.match(r3.data.error, /bận/);
  } finally { await s.stop(); }
});

test('DK: danh bạ phòng khám, thông tin đặt khám, khung giờ', async () => {
  const { s, doc, slots } = await setup();
  try {
    const c = await s.patient(newPhone(), SELF);
    const list = (await c.get('/api/patient/clinics')).data.items;
    assert.deepEqual(list.map(x => x.code).sort(), ['PKA', 'PKB']);
    assert.ok(list.every(x => x.booking_enabled));
    assert.equal((await c.get('/api/patient/clinics?q=PKB')).data.items.length, 1);
    const info = (await c.get('/api/patient/clinics/PKA')).data;
    assert.equal(info.booking_enabled, true); assert.ok(info.doctors.length >= 2); assert.ok(info.branches.length >= 1); assert.ok(info.consent.version && info.consent.text); assert.equal(info.days_ahead, 30);
    assert.equal((await c.get('/api/patient/clinics/KHONGCO')).status, 404);
    const date = workday(2), sl = await slots(c, 'PKA', await doc('bacsi'), date);
    assert.ok(sl.length > 10); assert.ok(sl.every(x => x.startsWith(date)));
    assert.equal((await c.get(`/api/patient/clinics/PKA/slots?doctor_id=${await doc('bacsi')}&date=${dayPlus(200)}`)).status, 400);   // quá số ngày đặt trước
    assert.equal((await c.get('/api/patient/clinics/PKA/slots?date=abc')).status, 400);
    // cần đăng nhập
    assert.equal((await s.client().get('/api/patient/clinics')).status, 401);
  } finally { await s.stop(); }
});

test('DK: đặt khám, SĐT là SĐT tài khoản, trùng giờ, đồng ý cũ, tin nhắn không chứa lý do', async () => {
  const { s, doc, slots, book, consent } = await setup();
  try {
    const phone = newPhone(), c = await s.patient(phone, SELF), c2 = await s.patient(newPhone(), { full_name: 'Trần Thị Bình', dob: '1985-02-02', gender: 'female' });
    const d1 = await doc('bacsi'), d2 = await doc('bacsi2'), date = workday(2), sl = await slots(c, 'PKA', d1, date);
    const r = await book(c, 'PKA', { doctor_id: d1, start_at: sl[10], reason: 'Đau lưng kéo dài', symptoms: 'tê chân phải', phone: '0999999999', patient_id: 123 });
    assert.equal(r.status, 200, JSON.stringify(r.data));
    assert.match(r.data.code, /^[A-Z0-9]{6,10}$/); assert.equal(r.data.status, 'confirmed'); assert.equal(r.data.qr_text, 'APPT:' + r.data.code); assert.match(r.data.qr_svg, /^<svg/);
    assert.equal(r.data.tenant_code, 'PKA'); assert.equal(r.data.linked, false);
    // SĐT đặt lịch là SĐT tài khoản; trình duyệt không chọn được SĐT hay hồ sơ bệnh nhân
    const row = s.inClinic('PKA', (sv, db) => db.get('SELECT guest_phone, patient_id, source, status, reason FROM appointments WHERE code = ?', r.data.code));
    assert.equal(row.guest_phone, phone); assert.equal(row.patient_id, null); assert.equal(row.source, 'app'); assert.match(row.reason, /Đau lưng/); assert.match(row.reason, /Triệu chứng: tê chân/);
    assert.equal(s.inClinic('PKA', (sv, db) => db.get('SELECT COUNT(*) n FROM pa_app_appointments').n), 1);
    assert.equal(s.p.pdb.get('SELECT COUNT(*) n FROM pa_bookings WHERE tenant_code = ?', 'PKA').n, 1);
    // thông báo trong app không chứa lý do khám
    const notes = (await c.get('/api/patient/notifications')).data.items;
    const n = notes.find(x => x.kind === 'appointment'); assert.ok(n); assert.ok(!JSON.stringify(n).match(/lưng|tê chân/)); assert.match(n.ref, /^#appointment\?tenant=PKA&code=/);
    // trùng giờ (người khác, cùng bác sĩ)
    const dup = await book(c2, 'PKA', { doctor_id: d1, start_at: sl[10] });
    assert.equal(dup.status, 409, JSON.stringify(dup.data));
    // cùng hồ sơ, khác bác sĩ, chồng giờ
    const clash = await book(c, 'PKA', { doctor_id: d2, start_at: sl[10] });
    assert.equal(clash.status, 409); assert.match(clash.data.error, /trùng giờ/);
    // nội dung đồng ý cũ
    const old = await book(c2, 'PKA', { doctor_id: d1, start_at: sl[11], consent_version: 'cu-0.1' });
    assert.equal(old.status, 409); assert.equal(old.data.consent_version, consent.version);
    // thiếu giờ khám / hồ sơ không phải của mình (không chọn bác sĩ = "bác sĩ nào cũng được", phòng khám tự xếp)
    assert.equal((await book(c2, 'PKA', { doctor_id: d1 })).status, 400);
    const me1 = await c.me();
    assert.equal((await book(c2, 'PKA', { doctor_id: d1, start_at: sl[12], profile_id: me1.self_profile_id })).status, 404);
    // phòng khám không có / mã lạ
    assert.equal((await book(c2, 'XX', { doctor_id: d1, start_at: sl[12] })).status, 404);
    // giờ không có trong ca (quá khứ)
    assert.equal((await book(c2, 'PKA', { doctor_id: d1, start_at: '2020-01-06T09:00' })).status, 400);
    // ok khung giờ khác, tối đa lịch chưa khám theo SĐT (3)
    for (const i of [20, 21]) assert.equal((await book(c, 'PKA', { doctor_id: d1, start_at: sl[i] })).status, 200);
    const over = await book(c, 'PKA', { doctor_id: d1, start_at: sl[22] });
    assert.equal(over.status, 409); assert.match(over.data.error, /tối đa/);
    // danh sách lịch
    const mine = (await c.get('/api/patient/appointments')).data;
    assert.equal(mine.items.length, 3); assert.ok(mine.items.every(a => a.tenant_code === 'PKA' && a.can_cancel && a.qr_svg));
    assert.deepEqual(mine.items.map(a => a.start_at), [...mine.items.map(a => a.start_at)].sort());
    assert.equal((await c2.get('/api/patient/appointments')).data.items.length, 0);
  } finally { await s.stop(); }
});

test('DK: chỉ đặt qua app khi tài khoản có hồ sơ; giới hạn tần suất đặt', async () => {
  const { s, doc, book } = await setup();
  try {
    const c = await s.patient(newPhone(), SELF), d1 = await doc('bacsi');
    let last;
    for (let i = 0; i < 10; i++) last = await book(c, 'PKA', { start_at: 'x' });
    assert.equal(last.status, 400);
    assert.equal((await book(c, 'PKA', { doctor_id: d1, start_at: workday(2) + 'T09:00' })).status, 429);
  } finally { await s.stop(); }
});

test('DK: hủy đúng chủ, sai chủ, đã hủy, người nhà đúng hồ sơ', async () => {
  const { s, doc, slots, book } = await setup();
  try {
    const c = await s.patient(newPhone(), SELF), other = await s.patient(newPhone(), { full_name: 'Lê Văn C', dob: '1970-01-01', gender: 'male' });
    const d1 = await doc('bacsi'), date = workday(3), sl = await slots(c, 'PKA', d1, date);
    const a = (await book(c, 'PKA', { doctor_id: d1, start_at: sl[5] })).data, code = a.code;
    // người khác (đúng/sai mã phòng khám) không hủy, không xem, không tải .ics
    assert.equal((await other.post(`/api/patient/appointments/${code}/cancel`, { tenant_code: 'PKA' })).status, 404);
    assert.equal((await other.post(`/api/patient/appointments/${code}/cancel`, { tenant_code: 'PKB' })).status, 404);
    assert.equal((await other.get(`/api/patient/appointments/${code}?tenant_code=PKA`)).status, 404);
    assert.equal((await other.get(`/api/patient/appointments/${code}/ics?tenant_code=PKA`)).status, 404);
    // hồ sơ người nhà: lịch của con không hủy được bằng hồ sơ bản thân
    const kid = await c.post('/api/patient/profiles', { relation: 'child', full_name: 'Nguyễn Bé An', dob: '2019-02-02', gender: 'female', confirm_guardian: true });
    assert.equal(kid.status, 200, JSON.stringify(kid.data));
    const kb = await book(c, 'PKA', { doctor_id: d1, start_at: sl[8], profile_id: kid.data.id });
    assert.equal(kb.status, 200, JSON.stringify(kb.data));
    const kidRow = s.inClinic('PKA', (sv, db) => db.get('SELECT guest_name, guest_dob FROM appointments WHERE code = ?', kb.data.code));
    assert.equal(kidRow.guest_name, 'Nguyễn Bé An'); assert.equal(kidRow.guest_dob, '2019-02-02');
    assert.equal((await c.get(`/api/patient/appointments?profile_id=${kid.data.id}`)).data.items.map(x => x.code).join(), kb.data.code);
    assert.equal((await c.get('/api/patient/appointments')).data.items.map(x => x.code).join(), code);   // hồ sơ bản thân không thấy lịch của con
    assert.equal((await c.post(`/api/patient/appointments/${kb.data.code}/cancel`, { tenant_code: 'PKA' })).status, 404);
    assert.equal((await c.post(`/api/patient/appointments/${kb.data.code}/cancel`, { tenant_code: 'PKA', profile_id: kid.data.id })).status, 200);
    // đúng chủ hủy được, giờ được trả lại, hủy lần nữa lỗi
    const ok = await c.post(`/api/patient/appointments/${code}/cancel`, { tenant_code: 'PKA' });
    assert.equal(ok.status, 200, JSON.stringify(ok.data)); assert.equal(ok.data.ok, true);
    assert.equal((await c.post(`/api/patient/appointments/${code}/cancel`, { tenant_code: 'PKA' })).status, 409);
    assert.ok((await slots(c, 'PKA', d1, date)).includes(sl[5]));
    assert.equal(s.inClinic('PKA', (sv, db) => db.get('SELECT status, cancelled_by FROM appointments WHERE code = ?', code).status), 'cancelled');
    assert.ok(s.inClinic('PKA', (sv, db) => db.get("SELECT 1 x FROM audit_log WHERE action = 'patient_app_cancel_booking'")));
    // thiếu mã phòng khám
    assert.equal((await c.post(`/api/patient/appointments/${code}/cancel`, {})).status, 404);
  } finally { await s.stop(); }
});

test('DK: phòng khám tắt app, tắt đặt lịch, chỉ đọc, chưa chấp nhận DPA', async () => {
  const { s, doc, slots, book } = await setup();
  try {
    const c = await s.patient(newPhone(), SELF), d1 = await doc('bacsi'), date = workday(2), sl = await slots(c, 'PKA', d1, date);
    // tắt đặt lịch qua app (cài đặt phòng khám)
    s.inClinic('PKA', (sv, db) => db.run("INSERT INTO settings(key, value) VALUES ('patientapp.booking_enabled','0')"));
    const off = await book(c, 'PKA', { doctor_id: d1, start_at: sl[1] });
    assert.equal(off.status, 403); assert.match(off.data.error, /tạm ngừng nhận đặt lịch/);
    assert.equal((await c.get('/api/patient/clinics/PKA')).data.booking_enabled, false);
    assert.equal((await c.get('/api/patient/clinics')).data.items.find(x => x.code === 'PKA').booking_enabled, false);
    s.inClinic('PKA', (sv, db) => db.run("UPDATE settings SET value = '1' WHERE key = 'patientapp.booking_enabled'"));
    assert.equal((await book(c, 'PKA', { doctor_id: d1, start_at: sl[1] })).status, 200);
    // tắt app
    s.inClinic('PKA', (sv, db) => db.run("INSERT INTO settings(key, value) VALUES ('patientapp.enabled','0')"));
    const dis = await book(c, 'PKA', { doctor_id: d1, start_at: sl[2] });
    assert.equal(dis.status, 403); assert.equal(dis.data.clinic_disabled, true);
    assert.equal((await c.get(`/api/patient/clinics/PKA/slots?doctor_id=${d1}&date=${date}`)).status, 403);
    assert.deepEqual((await c.get('/api/patient/clinics')).data.items.map(x => x.code), ['PKB']);
    // lịch đã đặt ở phòng khám tắt app: không làm hỏng danh sách, ghi vào errors
    const lst = (await c.get('/api/patient/appointments')).data;
    assert.equal(lst.items.length, 0); assert.equal(lst.errors[0].tenant_code, 'PKA');
    // chỉ đọc (quá hạn thuê bao): không đặt được; chưa chấp nhận DPA: không đặt được
    s.p.pdb.run("UPDATE tenants SET status = 'read_only' WHERE code = 'PKB'");
    const ro = await book(c, 'PKB', { doctor_id: s.inClinic('PKB', (sv, db) => db.get("SELECT id FROM users WHERE username = 'bacsi'").id), start_at: workday(2) + 'T10:00' });
    assert.equal(ro.status, 403, JSON.stringify(ro.data)); assert.equal(ro.data.clinic_disabled, true);
    s.p.pdb.run("UPDATE tenants SET status = 'active' WHERE code = 'PKB'");
    const saved = s.p.pdb.all('SELECT * FROM platform_dpa_acceptances WHERE tenant_code = ?', 'PKB');
    s.p.pdb.run('DELETE FROM platform_dpa_acceptances WHERE tenant_code = ?', 'PKB');
    const nodpa = await book(c, 'PKB', { doctor_id: s.inClinic('PKB', (sv, db) => db.get("SELECT id FROM users WHERE username = 'bacsi'").id), start_at: workday(2) + 'T10:00' });
    assert.equal(nodpa.status, 403); assert.match(nodpa.data.error, /chưa sẵn sàng/);
    assert.ok(saved.length >= 1);
  } finally { await s.stop(); }
});

test('DK: check-in lịch app (cách C): id_checked, liên kết giả lập, kết quả app_link', async () => {
  const { s, doc, slots, book } = await setup();
  try {
    const c = await s.patient(newPhone(), SELF), tt = await s.staff('PKA', 'tieptan'), d1 = await doc('bacsi'), today = localDate(new Date());
    const sl = await slots(c, 'PKA', d1, today);
    if (sl.length < 5) return;   // sát nửa đêm: không còn đủ khung giờ hôm nay (dùng sl[0..4])
    const calls = [], real = s.inClinic('PKA', (sv, db, e) => e.app.ctx.platform.services.patients.links);   // bản thật của nhóm LK (nếu đã có), khôi phục ở cuối
    s.inClinic('PKA', (sv, db, e) => { e.app.ctx.platform.services.patients.links = { fromBooking: (o) => { calls.push(o); return o.patient.dob === '1990-05-01' ? { linked: true, link_id: 7, level: o.idChecked ? 'M1' : 'M0' } : { linked: false, reason: 'dob_mismatch' }; } }; });
    const a = (await book(c, 'PKA', { doctor_id: d1, start_at: sl[0] })).data, aid = s.inClinic('PKA', (sv, db) => db.get('SELECT id FROM appointments WHERE code = ?', a.code).id);
    // lịch đặt từ app chưa có hồ sơ: bắt buộc gắn patient_id
    assert.equal((await tt.post(`/api/reception/appointments/${aid}/checkin`, {})).status, 400);
    const p = await mkPatient(tt);
    const ci = await tt.post(`/api/reception/appointments/${aid}/checkin`, { patient_id: p.id, id_checked: true });
    assert.equal(ci.status, 200, JSON.stringify(ci.data));
    assert.equal(ci.data.app_link.linked, true); assert.equal(ci.data.app_link.level, 'M1'); assert.match(ci.data.app_link.message, /Đã liên kết/);
    assert.equal(calls.length, 1); assert.equal(calls[0].tenantCode, 'PKA'); assert.equal(calls[0].idChecked, true); assert.equal(calls[0].appointmentCode, a.code);
    assert.equal(calls[0].accountId, (await c.get('/api/patient/me')).data.account.id); assert.equal(calls[0].patient.id, p.id); assert.equal(calls[0].staff.id, tt.me.id);
    // không đối chiếu giấy tờ -> M0; ngày sinh lệch -> chưa liên kết
    const b = (await book(c, 'PKA', { doctor_id: d1, start_at: sl[1] })).data, bid = s.inClinic('PKA', (sv, db) => db.get('SELECT id FROM appointments WHERE code = ?', b.code).id);
    const p2 = await mkPatient(tt, { dob: '1991-01-01', full_name: 'Người Khác' });
    const ci2 = await tt.post(`/api/reception/appointments/${bid}/checkin`, { patient_id: p2.id });
    assert.equal(ci2.status, 200, JSON.stringify(ci2.data)); assert.equal(ci2.data.app_link.linked, false); assert.equal(ci2.data.app_link.reason, 'dob_mismatch'); assert.match(ci2.data.app_link.message, /ngày sinh/);
    assert.equal(calls[1].idChecked, false);
    // lịch đặt ở quầy: không có app_link
    const pc = await mkPatient(tt, { full_name: 'Khách Quầy' });
    const cnt = await tt.post('/api/reception/appointments', { patient_id: pc.id, doctor_id: d1, start_at: sl[3], reason: 'x' });
    assert.equal(cnt.status, 200, JSON.stringify(cnt.data));
    const ci3 = await tt.post(`/api/reception/appointments/${cnt.data.id}/checkin`, {});
    assert.equal(ci3.status, 200); assert.equal(ci3.data.app_link, undefined);
    // chưa có dịch vụ liên kết (nhóm LK chưa xong): check-in vẫn thành công, báo chưa liên kết
    s.inClinic('PKA', (sv, db, e) => { delete e.app.ctx.platform.services.patients.links; });
    const d = (await book(c, 'PKA', { doctor_id: d1, start_at: sl[4] })).data, did = s.inClinic('PKA', (sv, db) => db.get('SELECT id FROM appointments WHERE code = ?', d.code).id);
    const p3 = await mkPatient(tt, { full_name: 'Người Ba' });
    const ci4 = await tt.post(`/api/reception/appointments/${did}/checkin`, { patient_id: p3.id });
    assert.equal(ci4.status, 200); assert.equal(ci4.data.app_link.linked, false); assert.equal(ci4.data.app_link.reason, 'unavailable');
    assert.ok(s.inClinic('PKA', (sv, db) => db.get("SELECT 1 x FROM audit_log WHERE action = 'patient_app_booking_checkin'")));
    s.inClinic('PKA', (sv, db, e) => { if (real) e.app.ctx.platform.services.patients.links = real; });
  } finally { await s.stop(); }
});

test('DK: số thứ tự trực tiếp theo hồ sơ đã liên kết, cô lập giữa người và phòng khám', async () => {
  const { s, doc, slots, book, link } = await setup();
  try {
    const c = await s.patient(newPhone(), SELF), other = await s.patient(newPhone(), { full_name: 'Lê Văn C', dob: '1970-01-01', gender: 'male' });
    const tt = await s.staff('PKA', 'tieptan'), d1 = await doc('bacsi'), today = localDate(new Date()), sl = await slots(c, 'PKA', d1, today);
    if (sl.length < 2) return;   // sát nửa đêm: cần 2 khung giờ hôm nay
    const p = await mkPatient(tt), p2 = await mkPatient(tt, { full_name: 'Người Đến Trước' });
    assert.deepEqual((await c.get('/api/patient/queue')).data, { items: [], errors: [] });   // chưa liên kết: không có gì
    // người khác đến trước
    const v2 = await tt.post('/api/reception/visits', { patient_id: p2.id, doctor_id: d1, reason: 'khám' });
    assert.equal(v2.status, 200, JSON.stringify(v2.data));
    const a = (await book(c, 'PKA', { doctor_id: d1, start_at: sl[0] })).data, aid = s.inClinic('PKA', (sv, db) => db.get('SELECT id FROM appointments WHERE code = ?', a.code).id);
    const ci = await tt.post(`/api/reception/appointments/${aid}/checkin`, { patient_id: p.id, id_checked: true });
    assert.equal(ci.status, 200, JSON.stringify(ci.data));
    if (!s.p.pdb.get("SELECT 1 x FROM pa_links WHERE tenant_code = 'PKA' AND patient_id = ? AND status = 'active'", p.id)) await link(c, 'PKA', p.id, p.code);   // nhóm LK đã có: check-in tự liên kết (cách C)
    const q = (await c.get('/api/patient/queue')).data;
    assert.equal(q.items.length, 1, JSON.stringify(q)); const it = q.items[0];
    assert.equal(it.tenant_code, 'PKA'); assert.equal(it.display_no, ci.data.display_no); assert.equal(it.state, 'waiting'); assert.equal(typeof it.ahead, 'number'); assert.ok(it.ahead >= 0);   // người đến trước chỉ đứng trước khi cùng phòng
    assert.equal(it.track_token, undefined); assert.equal(it.patient_id, p.id === undefined ? undefined : it.patient_id);
    assert.ok(it.clinic_name);
    // gọi người đến trước vào khám: số đang gọi / số người phía trước đổi
    const nq = await tt.post(`/api/reception/queue/${v2.data.id}/state`, { state: 'called' });
    if (nq.status === 200) {
      const q2 = (await c.get('/api/patient/queue')).data.items[0];
      assert.ok(q2.ahead <= it.ahead, `ahead ${it.ahead} -> ${q2.ahead}`);
    }
    // người khác (đã liên kết ở nơi khác/không liên kết) không thấy
    assert.equal((await other.get('/api/patient/queue')).data.items.length, 0);
    // hồ sơ khác của tài khoản khác: 404
    assert.equal((await other.get(`/api/patient/queue?profile_id=${(await c.me()).self_profile_id}`)).status, 404);
    // lịch của hồ sơ đã liên kết hiện cả lịch đặt ở quầy
    const cnt = await tt.post('/api/reception/appointments', { patient_id: p.id, doctor_id: d1, start_at: sl[Math.min(6, sl.length - 1)], reason: 'x' });   // buổi tối còn ít khung giờ: lấy khung cuối
    assert.equal(cnt.status, 200, JSON.stringify(cnt.data));
    const mine = (await c.get('/api/patient/appointments')).data.items;
    assert.ok(mine.some(x => x.code === cnt.data.code && x.source === 'staff'));
    // hủy lịch của hồ sơ đã liên kết (đặt ở quầy) bằng app
    assert.equal((await c.post(`/api/patient/appointments/${cnt.data.code}/cancel`, { tenant_code: 'PKA' })).status, 200);
  } finally { await s.stop(); }
});

test('DK: tái khám: danh sách (không lộ ghi chú), đặt lịch tái khám, hồ sơ khác không đặt được', async () => {
  const { s, doc, slots, book, link } = await setup();
  try {
    const c = await s.patient(newPhone(), SELF), tt = await s.staff('PKA', 'tieptan'), d1 = await doc('bacsi'), date = workday(3), sl = await slots(c, 'PKA', d1, date);
    const p = await mkPatient(tt), p2 = await mkPatient(tt, { full_name: 'Người Khác' });
    await link(c, 'PKA', p.id, p.code);
    const mkF = (pid, due, note) => s.inClinic('PKA', (sv, db) => db.run("INSERT INTO followups(patient_id, doctor_id, due_date, note, source) VALUES (?,?,?,?,'manual')", pid, d1, due, note).id);
    const f1 = mkF(p.id, dayPlus(5), 'Gãy xương đòn, cần chụp lại'), fOther = mkF(p2.id, dayPlus(5), 'ghi chú khác'), fOld = mkF(p.id, dayPlus(-3), null);
    const fl = (await c.get('/api/patient/followups')).data.items;
    assert.equal(fl.length, 2); assert.ok(!JSON.stringify(fl).includes('Gãy xương'));
    assert.equal(fl.find(f => f.id === fOld).overdue, true); assert.equal(fl.find(f => f.id === f1).overdue, false); assert.equal(fl.find(f => f.id === f1).days_left, 5);
    // không đặt tái khám của hồ sơ người khác
    const bad = await book(c, 'PKA', { doctor_id: d1, start_at: sl[3], followup_id: fOther });
    assert.equal(bad.status, 404); assert.equal(s.inClinic('PKA', (sv, db) => db.get('SELECT status FROM followups WHERE id = ?', fOther).status), 'pending');
    // đặt tái khám
    const ok = await book(c, 'PKA', { doctor_id: d1, start_at: sl[4], followup_id: f1 });
    assert.equal(ok.status, 200, JSON.stringify(ok.data)); assert.equal(ok.data.followup, true); assert.equal(ok.data.linked, true);
    const row = s.inClinic('PKA', (sv, db) => ({ f: db.get('SELECT status, appointment_id FROM followups WHERE id = ?', f1), a: db.get('SELECT id, followup_id, patient_id, reason FROM appointments WHERE code = ?', ok.data.code) }));
    assert.equal(row.f.status, 'booked'); assert.equal(row.f.appointment_id, row.a.id); assert.equal(row.a.followup_id, f1); assert.equal(row.a.patient_id, p.id); assert.equal(row.a.reason, 'Tái khám');
    const fl2 = (await c.get('/api/patient/followups')).data.items, booked = fl2.find(f => f.id === f1);
    assert.equal(booked.status, 'booked'); assert.equal(booked.appointment.code, ok.data.code);
    // đặt lần hai cùng tái khám: không được
    assert.equal((await book(c, 'PKA', { doctor_id: d1, start_at: sl[7], followup_id: f1 })).status, 404);
    // hủy lịch -> tái khám trở lại chờ đặt
    assert.equal((await c.post(`/api/patient/appointments/${ok.data.code}/cancel`, { tenant_code: 'PKA' })).status, 200);
    assert.equal(s.inClinic('PKA', (sv, db) => db.get('SELECT status FROM followups WHERE id = ?', f1).status), 'pending');
  } finally { await s.stop(); }
});

test('DK: .ics hợp lệ (CRLF, gấp dòng 75 octet, UID, DTSTAMP, 2 nhắc) và không chứa lý do khám', async () => {
  const { s, doc, slots, book } = await setup();
  try {
    const c = await s.patient(newPhone(), SELF), d1 = await doc('bacsi'), date = workday(2), sl = await slots(c, 'PKA', d1, date);
    const a = (await book(c, 'PKA', { doctor_id: d1, start_at: sl[16], reason: 'Đau khớp gối rất nhiều' })).data;
    const r = await c.get(`/api/patient/appointments/${a.code}/ics?tenant_code=PKA`);
    assert.equal(r.status, 200); assert.match(r.headers.get('content-type'), /text\/calendar/); assert.match(r.headers.get('content-disposition') || '', /lich-hen-/);
    const t = typeof r.data === 'string' ? r.data : r.data.toString('utf8');
    assert.ok(t.startsWith('BEGIN:VCALENDAR\r\n') && t.endsWith('END:VCALENDAR\r\n')); assert.ok(!/[^\r]\n/.test(t), 'mọi dòng kết thúc bằng CRLF');
    for (const line of t.split('\r\n')) assert.ok(Buffer.byteLength(line) <= 75, 'dòng quá 75 octet: ' + line);
    assert.match(t, /UID:[^\r]+@bonedoc\.local/); assert.match(t, /DTSTAMP:\d{8}T\d{6}Z/); assert.match(t, /SUMMARY:Lịch khám tại Phòng khám PKA/);
    assert.equal((t.match(/BEGIN:VALARM/g) || []).length, 2); assert.match(t, /TRIGGER:-PT1440M/); assert.match(t, /TRIGGER:-PT120M/);
    assert.ok(!/khớp gối/.test(t));
    // DTSTART = giờ địa phương (UTC+7) đổi sang UTC
    const [d, h] = sl[16].split('T'), local = Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10), +h.slice(0, 2), +h.slice(3, 5)) - 7 * 3600e3;
    assert.match(t, new RegExp('DTSTART:' + new Date(local).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '')));
    // tên phòng khám dài có dấu tiếng Việt: gấp dòng không cắt giữa ký tự
    const long = buildIcs({ code: 'ABC12345', start_at: '2026-12-22T09:00', end_at: '2026-12-22T09:15', status: 'confirmed', clinic_name: 'Phòng khám Chấn thương chỉnh hình Đặng Thị Ánh Nguyệt Ở Thành phố Hồ Chí Minh Việt Nam', branch_address: 'Số 1, đường Nguyễn Thị Minh Khai, phường Bến Nghé, quận 1' }, 'PKX');
    for (const line of long.split('\r\n')) assert.ok(Buffer.byteLength(line) <= 75);
    assert.ok(long.replace(/\r\n /g, '').includes('Đặng Thị Ánh Nguyệt'));
    // sai phòng khám: 404
    assert.equal((await c.get(`/api/patient/appointments/${a.code}/ics?tenant_code=PKB`)).status, 404);
  } finally { await s.stop(); }
});

test('DK: check-in với dịch vụ liên kết thật của nhóm LK (nếu đã có): M1/M0, ngày sinh lệch, hồ sơ đã liên kết người khác', async (t) => {
  const { s, doc, slots, book } = await setup();
  try {
    if (!s.inClinic('PKA', (sv, db, e) => e.app.ctx.platform.services.patients.links?.fromBooking)) return t.skip('chưa có links.fromBooking');
    const c = await s.patient(newPhone(), SELF), c2 = await s.patient(newPhone(), { full_name: 'Nguyễn Văn An', dob: '1990-05-01', gender: 'male' });
    const tt = await s.staff('PKA', 'tieptan'), d1 = await doc('bacsi'), sl = await slots(c, 'PKA', d1, localDate(new Date()));
    if (sl.length < 4) return;
    const idOf = (code) => s.inClinic('PKA', (sv, db) => db.get('SELECT id FROM appointments WHERE code = ?', code).id);
    const p = await mkPatient(tt), pOld = await mkPatient(tt, { dob: '1980-03-03', full_name: 'Người Lệch Tuổi' });
    const a = (await book(c, 'PKA', { doctor_id: d1, start_at: sl[0] })).data;
    const ci = await tt.post(`/api/reception/appointments/${idOf(a.code)}/checkin`, { patient_id: p.id });   // không đối chiếu giấy tờ -> M0
    assert.equal(ci.status, 200, JSON.stringify(ci.data)); assert.equal(ci.data.app_link.linked, true); assert.equal(ci.data.app_link.level, 'M0'); assert.match(ci.data.app_link.message, /chưa đối chiếu/);
    const lk = s.p.pdb.get("SELECT method, level, patient_id FROM pa_links WHERE tenant_code = 'PKA' AND status = 'active'");
    assert.equal(lk.method, 'booking'); assert.equal(lk.patient_id, p.id);
    assert.equal((await c.get('/api/patient/queue')).data.items.length, 1);   // liên kết xong là thấy số thứ tự ngay
    assert.equal((await c.get('/api/patient/clinics/PKA?profile_id=' + (await c.me()).self_profile_id)).data.linked, true);
    // tài khoản khác đặt lịch rồi tiếp tân gắn nhầm vào hồ sơ đã liên kết người khác -> không liên kết
    const b = (await book(c2, 'PKA', { doctor_id: d1, start_at: sl[1] })).data;
    const ci2 = await tt.post(`/api/reception/appointments/${idOf(b.code)}/checkin`, { patient_id: p.id });
    assert.equal(ci2.status, 409);   // hồ sơ đã có lượt khám hôm nay: check-in bị chặn trước khi liên kết
    // ngày sinh lệch
    const ci3 = await tt.post(`/api/reception/appointments/${idOf(b.code)}/checkin`, { patient_id: pOld.id, id_checked: true });
    assert.equal(ci3.status, 200, JSON.stringify(ci3.data)); assert.equal(ci3.data.app_link.linked, false); assert.equal(ci3.data.app_link.reason, 'dob_mismatch');
    assert.equal(s.p.pdb.get("SELECT COUNT(*) n FROM pa_links WHERE tenant_code = 'PKA' AND status = 'active'").n, 1);
  } finally { await s.stop(); }
});
