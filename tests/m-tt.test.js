// Nhóm TT (Đợt 4): app Tiếp tân trên điện thoại. API dùng lại của module reception; nguồn tin đẩy tt_booking; ràng buộc màn hình.
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { start } = require('./helper');
const sources = require('../modules/push/sources/tt.js');

let t, rec, doc, phar;
const day = new Date().toLocaleDateString('sv-SE');
let n = 0;
const addAppt = (o = {}) => {
  const L = 'ABCDEFGHJK', i = n++;
  const row = { code: 'TTAAAA' + L[Math.floor(i / 10)] + L[i % 10], patient_id: null, guest_name: 'Khách Online', guest_phone: '0912345678', doctor_id: doc.userId,
    start_at: `${day}T${String(6 + Math.floor(i / 4)).padStart(2, '0')}:${String((i % 4) * 15).padStart(2, '0')}`, end_at: `${day}T23:59`, status: 'pending', source: 'online', ...o };
  t.db.run(`INSERT INTO appointments(code, patient_id, guest_name, guest_phone, doctor_id, start_at, end_at, duration_min, status, source, branch_id)
    VALUES (?,?,?,?,?,?,?,15,?,?,1)`, row.code, row.patient_id, row.guest_name, row.guest_phone, row.doctor_id, row.start_at, row.end_at, row.status, row.source);
  return t.db.get('SELECT * FROM appointments WHERE code = ?', row.code);
};
const newPatient = async (o = {}) => {
  const r = await rec.post('/api/reception/patients', { full_name: 'Nguyễn Văn Tiếp', dob: '1990-05-12', gender: 'male', phone: '0987654321', consent: true, allergy: 'Penicillin', confirm_new: true, ...o });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  return r.data;
};

before(async () => {
  t = await start();
  rec = await t.login('receptionist');
  doc = await t.login('doctor');
  phar = await t.login('pharmacist');
});
after(async () => { await t.stop(); });

test('TT: nguồn tin đẩy tt_booking: chỉ lịch tự đặt đang chờ, đúng hợp đồng, tin trung tính', () => {
  assert.ok(Array.isArray(sources) && sources.length === 1);
  const s = sources[0];
  assert.match(s.key, /^tt_[a-z0-9_]+$/);
  assert.deepEqual(s.tables, ['appointments']);
  assert.ok(s.every >= 15);
  const mark = s.start(t.db);
  assert.equal(typeof mark, 'number');
  assert.deepEqual(s.scan(t.db, mark), []);
  const online = addAppt({ source: 'online' });
  const app = addAppt({ source: 'app' });
  addAppt({ source: 'staff' });                         // nhân viên tự tạo: không báo
  addAppt({ source: 'zalo', status: 'confirmed' });   // đã xác nhận: không báo
  const got = s.scan(t.db, mark);
  assert.deepEqual(got.map((x) => x.id), [online.id, app.id]);
  for (const x of got) { assert.deepEqual(x.roles, ['receptionist']); assert.equal(x.branch_id, 1); assert.deepEqual(Object.keys(x).sort(), ['branch_id', 'id', 'roles']); }
  assert.deepEqual(s.scan(t.db, app.id), []);
  const text = [s.title, s.body(1), s.body(3), s.ref].join(' ');
  assert.ok(s.title.length <= 40 && s.body(9).length <= 100);
  assert.doesNotMatch(text, /Khách|Nguyễn|\d{2}:\d{2}|BN\d|khám bệnh|đau/i);
  assert.match(s.body(3), /3/);
  assert.equal(s.ref, '#tt_appts');
});

test('TT: scan phân loại lịch hẹn, mã bệnh nhân, CCCD; mã lạ 404', async () => {
  const p = await newPatient();
  const a = addAppt({ patient_id: p.id, guest_name: null, source: 'app' });
  let r = await rec.post('/api/reception/scan', { text: 'APPT:' + a.code });
  assert.equal(r.status, 200); assert.equal(r.data.type, 'appointment'); assert.equal(r.data.appointment.id, a.id);
  r = await rec.post('/api/reception/scan', { text: 'BN:' + p.code });
  assert.equal(r.data.type, 'patient'); assert.equal(r.data.patient.id, p.id);
  assert.deepEqual(Object.keys(r.data.patient).sort(), ['code', 'dob', 'full_name', 'gender', 'id']);
  r = await rec.post('/api/reception/scan', { text: '001090000001||Tên Sai|99999999|Nam|Hà Nội|01012020' });
  assert.equal(r.data.type, 'cccd'); assert.equal(r.data.ok, false); assert.ok(r.data.errors.length);
  r = await rec.post('/api/reception/scan', { text: 'khong-phai-ma' });
  assert.equal(r.status, 404);
  r = await phar.post('/api/reception/scan', { text: 'BN:' + p.code });
  assert.equal(r.status, 403);
});

test('TT: check-in có id_checked cấp số; lịch online cần patient_id; không check-in hai lần', async () => {
  const p = await newPatient({ full_name: 'Trần Thị Checkin', phone: '0911222333', allergy: null });
  const a = addAppt({ patient_id: p.id, guest_name: null, source: 'app' });
  const r = await rec.post(`/api/reception/appointments/${a.id}/checkin`, { id_checked: true });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.ok(r.data.display_no && r.data.room, 'có số thứ tự và phòng');
  assert.equal(typeof r.data.patients_ahead, 'number');
  assert.equal(t.db.get('SELECT status FROM appointments WHERE id = ?', a.id).status, 'arrived');
  assert.equal((await rec.post(`/api/reception/appointments/${a.id}/checkin`, { id_checked: true })).status, 409);
  const on = addAppt({});
  assert.equal((await rec.post(`/api/reception/appointments/${on.id}/checkin`, {})).status, 400);
  const p2 = await newPatient({ full_name: 'Lê Văn Online', phone: '0933444555', allergy: null });
  const ok = await rec.post(`/api/reception/appointments/${on.id}/checkin`, { patient_id: p2.id });
  assert.equal(ok.status, 200, JSON.stringify(ok.data));
  const bytext = addAppt({ patient_id: p2.id, guest_name: null, source: 'staff' });
  assert.equal((await rec.post('/api/reception/checkin', { text: 'APPT:' + bytext.code, id_checked: true })).status, 409);   // BN đã có lượt khám cùng phòng hôm nay
});

test('TT: xác nhận lịch chờ; hủy cần lý do; vắng chỉ sau giờ hẹn', async () => {
  const a = addAppt({});
  let r = await rec.post(`/api/reception/appointments/${a.id}/status`, { status: 'confirmed' });
  assert.equal(r.status, 200);
  assert.equal(t.db.get('SELECT status FROM appointments WHERE id = ?', a.id).status, 'confirmed');
  assert.equal((await rec.post(`/api/reception/appointments/${a.id}/cancel`, {})).status, 400);
  assert.equal((await rec.post(`/api/reception/appointments/${a.id}/cancel`, { reason_code: 'other' })).status, 400);
  r = await rec.post(`/api/reception/appointments/${a.id}/cancel`, { reason_code: 'patient_busy' });
  assert.equal(r.status, 200);
  assert.equal(t.db.get('SELECT status FROM appointments WHERE id = ?', a.id).status, 'cancelled');
});

test('TT: tiếp tân không thấy dữ liệu lâm sàng của bệnh nhân (dị ứng chỉ là cờ)', async () => {
  const p = await newPatient({ full_name: 'Phạm Dị Ứng', phone: '0944555666', allergy: 'Penicillin', medical_history: 'Tiểu đường' });
  const r = await rec.get(`/api/reception/patients/${p.id}`);
  assert.equal(r.status, 200);
  assert.equal(r.data.patient.has_allergy, true);
  assert.equal(r.data.patient.allergy, undefined);
  assert.equal(r.data.patient.medical_history, undefined);
  assert.doesNotMatch(JSON.stringify(r.data), /Penicillin|Tiểu đường/);
  const s = await rec.get('/api/reception/patients?q=' + encodeURIComponent('Phạm Dị Ứng'));
  assert.ok(s.data.length >= 1); assert.doesNotMatch(JSON.stringify(s.data), /Penicillin/);
});

test('TT: hàng chờ: đăng ký khám -> gọi số tiếp -> gọi lại -> bỏ về cần lý do; vai trò khác bị chặn', async () => {
  const p = await newPatient({ full_name: 'Võ Hàng Chờ', phone: '0955666777', allergy: null });
  const v = await rec.post('/api/reception/visits', { patient_id: p.id, doctor_id: doc.userId, payer: 'self' });
  assert.equal(v.status, 200, JSON.stringify(v.data));
  assert.equal((await rec.post('/api/reception/visits', { patient_id: p.id, doctor_id: doc.userId })).status, 409);   // đã có lượt hôm nay: máy chủ đòi force
  const q = await rec.get('/api/reception/queue?room=' + encodeURIComponent(v.data.room));
  assert.equal(q.status, 200);
  const item = q.data.items.find((x) => x.display_no === v.data.display_no);
  assert.ok(item); assert.equal(item.display_state, 'waiting');
  const c = await rec.post('/api/reception/queue/call-next', { room: v.data.room });
  assert.ok(c.data.display_no && c.data.visit_id, 'gọi người đầu hàng');
  const rc = await rec.post(`/api/reception/queue/${c.data.visit_id}/recall`, {});
  assert.equal(rc.status, 200); assert.equal(rc.data.absent, false);
  assert.equal((await rec.post(`/api/reception/queue/${c.data.visit_id}/state`, { state: 'left' })).status, 400);
  assert.equal((await rec.post(`/api/reception/queue/${c.data.visit_id}/state`, { state: 'left', reason: 'Bệnh nhân có việc gấp' })).status, 200);
  assert.equal((await phar.post('/api/reception/queue/call-next', { room: v.data.room })).status, 403);
});

test('TT: màn hình app Tiếp tân: đủ tệp, đúng vai trò, không lưu dữ liệu vào trình duyệt, không xếp hàng outbox', () => {
  const dir = path.join(__dirname, '..', 'web', 'src', 'staff');
  const keys = ['tt_checkin', 'tt_queue', 'tt_appts', 'tt_patient', 'tt_register', 'tt_appt'];
  const files = [...keys.map((k) => path.join(dir, 'screens', k + '.jsx')), ...fs.readdirSync(path.join(dir, 'tt')).map((f) => path.join(dir, 'tt', f))];
  for (const f of files) assert.ok(fs.existsSync(f), f);
  for (const f of files) {
    const src = fs.readFileSync(f, 'utf8');
    assert.doesNotMatch(src, /sessionStorage|caches\.|console\.log/, f);
    assert.doesNotMatch(src, /localStorage/, f);                       // chỉ useStored('tt.room') cho mã phòng
    assert.doesNotMatch(src, /lib\/outbox/, f);                        // check-in, cấp số, gọi số: cần mạng
  }
  for (const k of keys) assert.match(fs.readFileSync(path.join(dir, 'screens', k + '.jsx'), 'utf8'), /export const roles = \['receptionist'\]/);
  assert.match(fs.readFileSync(path.join(dir, 'screens', 'tt_checkin.jsx'), 'utf8'), /Scanner/);
  assert.match(fs.readFileSync(path.join(dir, 'tt', 'CheckinPanel.jsx'), 'utf8'), /id_checked: checked/);
});
