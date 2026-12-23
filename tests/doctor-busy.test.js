// Bảng lịch + lịch bận bác sĩ (modules/reception.js: /api/reception/busy) và đặt lịch của người bệnh theo cài đặt
// "Cho bệnh nhân chọn bác sĩ" (patientapp.booking_choose_doctor, mặc định tắt: phòng khám tự xếp bác sĩ còn trống).
const test = require('node:test');
const assert = require('node:assert');
const { start } = require('./helper');

const pad = (n) => String(n).padStart(2, '0');
const local = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
// ngày làm việc (bỏ Chủ nhật: giờ mặc định của phòng khám nghỉ Chủ nhật), cách hôm nay ít nhất min ngày
const workday = (min = 2) => { for (let n = min; ; n++) { const d = new Date(); d.setDate(d.getDate() + n); if (d.getDay() !== 0) return local(d); } };

test('lịch bận: bác sĩ tự xếp, giờ bận không nhận lịch hẹn, bảng lịch tuần, chỉ sửa được của mình', async () => {
  const t = await start();
  try {
    const doc1 = await t.login('doctor'), doc2 = await t.login('doctor'), mgr = await t.login('manager'), rec = await t.login('receptionist');
    const day = workday(2);
    const b1 = await doc1.post('/api/reception/busy', { start_at: `${day}T09:00`, end_at: `${day}T10:00`, note: 'Họp chuyên môn' });
    assert.equal(b1.status, 200, JSON.stringify(b1.data)); assert.deepEqual(b1.data.affected_appointments, []);
    // không xếp hộ bác sĩ khác; quản lý xếp giúp được; lễ tân chỉ xem
    assert.equal((await doc1.post('/api/reception/busy', { doctor_id: doc2.userId, start_at: `${day}T09:00`, end_at: `${day}T10:00` })).status, 403);
    assert.equal((await mgr.post('/api/reception/busy', { doctor_id: doc2.userId, start_at: `${day}T13:30`, end_at: `${day}T17:00`, note: 'Mổ' })).status, 200);
    assert.equal((await rec.post('/api/reception/busy', { doctor_id: doc1.userId, start_at: `${day}T15:00`, end_at: `${day}T16:00` })).status, 403);
    // kiểm giá trị: kết thúc trước bắt đầu, khoảng đã qua, trùng giờ bận đã có
    const bad = await doc1.post('/api/reception/busy', { start_at: `${day}T10:00`, end_at: `${day}T09:00` });
    assert.equal(bad.status, 400); assert.equal(bad.data.field, 'end_at');
    assert.equal((await doc1.post('/api/reception/busy', { start_at: '2020-01-06T09:00', end_at: '2020-01-06T10:00' })).status, 400);
    assert.equal((await doc1.post('/api/reception/busy', { start_at: `${day}T09:30`, end_at: `${day}T11:00` })).status, 409);

    // giờ trống bỏ giờ bận; đặt hoặc đổi giờ vào giờ bận bị chặn
    const slots = (await rec.get(`/api/reception/slots?doctor_id=${doc1.userId}&date=${day}`)).data.slots;
    assert.ok(slots.includes(`${day}T08:45`) && slots.includes(`${day}T10:00`), JSON.stringify(slots));
    assert.ok(!slots.some((s) => s >= `${day}T09:00` && s < `${day}T10:00`), 'không có giờ trống trong giờ bận');
    const p = (await rec.post('/api/reception/patients', { full_name: 'Bệnh Nhân Lịch Bận', dob: '1990-01-01', gender: 'male', phone: '0901234560', consent: true })).data;
    const r = await rec.post('/api/reception/appointments', { patient_id: p.id, doctor_id: doc1.userId, start_at: `${day}T09:15` });
    assert.equal(r.status, 409); assert.match(r.data.error, /bận/); assert.equal(r.data.busy, true);
    const ok = await rec.post('/api/reception/appointments', { patient_id: p.id, doctor_id: doc1.userId, start_at: `${day}T10:30` });
    assert.equal(ok.status, 200, JSON.stringify(ok.data));
    assert.equal((await rec.put(`/api/reception/appointments/${ok.data.id}/reschedule`, { start_at: `${day}T09:30` })).status, 409);
    // giờ bận chồng lên lịch hẹn đã có: vẫn lưu, không tự hủy, báo lịch bị ảnh hưởng để dời
    const b3 = await doc1.post('/api/reception/busy', { start_at: `${day}T10:30`, end_at: `${day}T11:00` });
    assert.equal(b3.status, 200); assert.deepEqual(b3.data.affected_appointments.map((a) => a.code), [ok.data.code]);
    assert.equal(t.db.get('SELECT status FROM appointments WHERE id = ?', ok.data.id).status, 'confirmed');

    // bảng lịch: mỗi bác sĩ, mỗi ngày: ca, giờ bận, số lịch hẹn; ai sửa được dòng nào
    const board = (await rec.get(`/api/reception/busy?from=${day}&days=3`)).data;
    assert.deepEqual(board.days.length, 3); assert.equal(board.days[0], day);
    const row = board.doctors.find((d) => d.id === doc1.userId);
    assert.equal(row.can_edit, false, 'lễ tân chỉ xem');
    assert.deepEqual(row.days[0].busy.map((b) => [b.start_at, b.end_at, b.note]), [[`${day}T09:00`, `${day}T10:00`, 'Họp chuyên môn'], [`${day}T10:30`, `${day}T11:00`, null]]);
    assert.equal(row.days[0].appts, 1); assert.ok(row.days[0].shifts.length >= 1); assert.equal(row.days[0].leave, false);
    assert.deepEqual(row.days[1].busy, []);
    const mine = (await doc1.get(`/api/reception/busy?from=${day}`)).data;
    assert.equal(mine.days.length, 7);
    assert.equal(mine.doctors.find((d) => d.id === doc1.userId).can_edit, true); assert.equal(mine.doctors.find((d) => d.id === doc2.userId).can_edit, false);
    assert.equal((await mgr.get(`/api/reception/busy?from=${day}`)).data.doctors.find((d) => d.id === doc2.userId).can_edit, true);

    // xóa: bác sĩ khác không xóa được; chính mình xóa thì giờ trống mở lại
    assert.equal((await doc2.del(`/api/reception/busy/${b1.data.id}`)).status, 403);
    assert.equal((await doc1.del(`/api/reception/busy/${b1.data.id}`)).status, 200);
    assert.equal((await doc1.del(`/api/reception/busy/${b1.data.id}`)).status, 404);
    assert.ok((await rec.get(`/api/reception/slots?doctor_id=${doc1.userId}&date=${day}`)).data.slots.includes(`${day}T09:15`));
    assert.ok(t.db.get("SELECT 1 FROM audit_log WHERE entity = 'doctor_busy' AND action = 'delete'"), 'ghi nhật ký');
  } finally { await t.stop(); }
});

test('đặt lịch online: mặc định không chọn bác sĩ (phòng khám xếp người trống); bật cho chọn thì bác sĩ bận bị báo, chọn người khác', async () => {
  const t = await start();
  try {
    const doc1 = await t.login('doctor'), doc2 = await t.login('doctor'), pub = t.client();
    const day = workday(2);
    assert.equal((await doc1.post('/api/reception/busy', { start_at: `${day}T07:30`, end_at: `${day}T11:30`, note: 'Hội chẩn' })).status, 200);   // bận cả buổi sáng
    const cs = (await pub.get('/api/public/booking/consent')).data;
    const body = (phone, startAt, extra = {}) => ({ full_name: 'Nguyễn Văn Khách', phone, dob: '1990', start_at: startAt, consent: true, consent_version: cs.version, ...extra });
    const docOf = (code) => t.db.get('SELECT doctor_id FROM appointments WHERE code = ?', code).doctor_id;

    // Mặc định: không cho chọn bác sĩ
    assert.equal((await pub.get('/api/public/booking/branches')).data.choose_doctor, false);
    const av = (await pub.get(`/api/public/booking/slots?date=${day}`)).data;
    assert.ok(av.slots.includes(`${day}T09:00`), 'còn bác sĩ khác trống'); assert.equal(av.doctors, undefined, 'không cho chọn thì không báo từng bác sĩ');
    const r1 = await pub.post('/api/public/booking/book', body('0901110001', `${day}T09:00`, { doctor_id: doc1.userId }));
    assert.equal(r1.status, 200, JSON.stringify(r1.data));
    assert.equal(docOf(r1.data.code), doc2.userId, 'bác sĩ gửi kèm bị bỏ qua, xếp bác sĩ còn trống');
    const r2 = await pub.post('/api/public/booking/book', body('0901110002', `${day}T09:00`));
    assert.equal(r2.status, 409); assert.match(r2.data.error, /không còn bác sĩ trống/);
    const r2b = await pub.post('/api/public/booking/book', body('0901110002', `${day}T14:00`));
    assert.equal(r2b.status, 200, JSON.stringify(r2b.data));
    assert.equal(docOf(r2b.data.code), doc1.userId, 'ưu tiên bác sĩ ít lịch trong ngày');

    // Bật cho chọn bác sĩ
    t.db.run("INSERT OR REPLACE INTO settings(key, value) VALUES ('patientapp.booking_choose_doctor', '1')");
    assert.equal((await pub.get('/api/public/booking/branches')).data.choose_doctor, true);
    const free = Object.fromEntries((await pub.get(`/api/public/booking/slots?date=${day}`)).data.doctors.map((d) => [d.id, d.free]));
    assert.ok(free[doc1.userId] < free[doc2.userId], 'bác sĩ bận buổi sáng còn ít giờ trống hơn: ' + JSON.stringify(free));
    assert.ok(!(await pub.get(`/api/public/booking/slots?date=${day}&doctor_id=${doc1.userId}`)).data.slots.includes(`${day}T09:15`));
    const r3 = await pub.post('/api/public/booking/book', body('0901110003', `${day}T09:15`, { doctor_id: doc1.userId }));
    assert.equal(r3.status, 409); assert.match(r3.data.error, /bận/); assert.equal(r3.data.busy, true);
    const r4 = await pub.post('/api/public/booking/book', body('0901110003', `${day}T09:15`, { doctor_id: doc2.userId }));
    assert.equal(r4.status, 200, JSON.stringify(r4.data)); assert.equal(docOf(r4.data.code), doc2.userId);
    const r5 = await pub.post('/api/public/booking/book', body('0901110004', `${day}T15:00`));   // "bác sĩ nào cũng được"
    assert.equal(r5.status, 200, JSON.stringify(r5.data));
  } finally { await t.stop(); }
});
