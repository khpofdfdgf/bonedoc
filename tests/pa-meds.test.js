// Nhóm TH (Đợt 3): thuốc đang dùng, thuốc tự khai, lời nhắc uống thuốc, đánh dấu đã uống, lịch .ics.
const test = require('node:test');
const assert = require('node:assert');
const { startPA, localDate } = require('./pa_helper');
const { suggestTimes, buildIcs, icsFold } = require('../platform/modules/patient_meds');
const { timesPerDay } = require('../modules/pa_meds');

const day = (n) => localDate(new Date(Date.now() + n * 864e5));
let seq = 0;

// Dữ liệu phòng khám: bệnh nhân, thuốc, đơn (chèn trực tiếp CSDL qua s.inClinic).
const mkPatient = (s, code, name) => s.inClinic(code, (sv, db) => db.run('INSERT INTO patients(code, full_name, dob, gender) VALUES (?,?,?,?)', `BN${++seq}${Date.now() % 100000}`, name, '1990-01-15', 'female').id);
const mkDrug = (s, code, name, strength = '500mg') => s.inClinic(code, (sv, db) => db.run('INSERT INTO drugs(code, name, active_ingredient, strength, dosage_form, route, unit) VALUES (?,?,?,?,?,?,?)',
  `TH${++seq}${Date.now() % 100000}`, name, 'Hoạt chất ' + name, strength, 'viên', 'uống', 'viên').id);
function mkRx(s, code, patientId, { daysAgo = 0, status = 'issued', items, national } = {}) {
  return s.inClinic(code, (sv, db) => {
    const doctor = db.get("SELECT id FROM users WHERE username = 'bacsi'").id;
    const visit = db.run('INSERT INTO visits(code, patient_id, doctor_id, status, reason) VALUES (?,?,?,?,?)', `LK${++seq}${Date.now() % 100000}`, patientId, doctor, 'done', 'Khám').id;
    const rx = db.run('INSERT INTO prescriptions(code, visit_id, patient_id, doctor_id, diagnosis_icd, status, issued_at, national_rx_code, advice) VALUES (?,?,?,?,?,?,?,?,?)',
      `DT${++seq}${Date.now() % 100000}`, visit, patientId, doctor, 'J06.9', status, `${day(-daysAgo)} 09:00`, national ?? null, 'Uống sau ăn').id;
    const ids = items.map(it => db.run('INSERT INTO prescription_items(prescription_id, drug_id, quantity, unit, dose, frequency, route, days, instructions, dispensed_qty) VALUES (?,?,?,?,?,?,?,?,?,?)',
      rx, it.drug, it.qty ?? 10, 'viên', it.dose ?? '1 viên', it.freq ?? '3 lần/ngày', 'uống', it.days ?? 7, it.ins ?? null, it.got ?? 0).id);
    return { id: rx, items: ids };
  });
}
const link = (s, profileId, tenant, patientId) => s.p.pdb.run("INSERT INTO pa_links(profile_id, tenant_code, patient_id, patient_code, method, level) VALUES (?,?,?,?, 'staff', 'M1')", profileId, tenant, patientId, 'BN' + patientId);
async function setup(extra = {}) {
  const s = await startPA();
  const bn = await s.patient('0901000001', { full_name: 'Nguyễn Văn An', dob: '1990-05-01', gender: 'male' });
  const me = await bn.me();
  const pid = mkPatient(s, 'PKA', 'Nguyễn Văn An');
  link(s, me.self_profile_id, 'PKA', pid);
  return { s, bn, me, pid, ...extra };
}
const parseIcs = (txt) => {
  const raw = txt.split('\r\n');
  assert.equal(raw.pop(), '', 'kết thúc bằng CRLF');
  const lines = [];
  for (const l of raw) { if (l.startsWith(' ')) lines[lines.length - 1] += l.slice(1); else lines.push(l); }
  return { raw, lines };
};

test('TH: gợi ý giờ uống, đọc số lần/ngày, gấp dòng .ics theo octet', () => {
  assert.deepEqual(suggestTimes(1), ['08:00']);
  assert.deepEqual(suggestTimes(2), ['08:00', '20:00']);
  assert.deepEqual(suggestTimes(3), ['07:00', '12:00', '19:00']);
  assert.deepEqual(suggestTimes(4), ['07:00', '11:00', '15:00', '21:00']);
  assert.equal(suggestTimes(6).length, 6);
  assert.equal(timesPerDay('3 lần/ngày'), 3);
  assert.equal(timesPerDay('2 lần mỗi ngày'), 2);
  assert.equal(timesPerDay('mỗi 8 giờ'), 3);
  assert.equal(timesPerDay('sáng 1, tối 1'), 2);
  assert.equal(timesPerDay('khi đau'), null);
  const long = 'SUMMARY:' + 'Uống thuốc kháng sinh buổi sáng '.repeat(8);
  const folded = icsFold(long).split('\r\n');
  assert.ok(folded.length > 2);
  for (const l of folded) assert.ok(Buffer.byteLength(l) <= 75, `dòng ${Buffer.byteLength(l)} octet`);
  assert.equal(folded.map((l, i) => (i ? l.slice(1) : l)).join(''), long, 'gỡ gấp dòng ra đúng nội dung (không cắt giữa ký tự UTF-8)');
  assert.ok(!/\uFFFD/.test(icsFold(long)));
});

test('TH: đơn còn hạn, hết hạn, đã hủy, quá 180 ngày; trạng thái phát thuốc; nhật ký xem', async () => {
  const { s, bn, me, pid } = await setup();
  try {
    const d1 = mkDrug(s, 'PKA', 'Amoxicillin'), d2 = mkDrug(s, 'PKA', 'Paracetamol', '500mg'), d3 = mkDrug(s, 'PKA', 'Cefuroxim');
    const active = mkRx(s, 'PKA', pid, { daysAgo: 1, national: 'QG-0001', items: [{ drug: d1, days: 7, freq: '3 lần/ngày', qty: 21, got: 21 }, { drug: d2, days: 3, freq: '2 lần/ngày', qty: 6, got: 2 }] });
    const expired = mkRx(s, 'PKA', pid, { daysAgo: 30, items: [{ drug: d3, days: 5 }] });
    const cancelled = mkRx(s, 'PKA', pid, { daysAgo: 1, status: 'cancelled', items: [{ drug: d3, days: 7 }] });
    const old = mkRx(s, 'PKA', pid, { daysAgo: 200, items: [{ drug: d3, days: 300 }] });
    const r = await bn.get('/api/patient/meds');
    assert.equal(r.status, 200, JSON.stringify(r.data));
    assert.match(r.data.notice, /Không tự ý đổi liều/);
    const c = r.data.clinics[0];
    assert.equal(c.tenant_code, 'PKA');
    assert.deepEqual(c.prescriptions.map(p => p.id).sort(), [active.id, expired.id].sort(), 'chỉ đơn trong 180 ngày và không bị hủy');
    assert.ok(!c.prescriptions.some(p => [cancelled.id, old.id].includes(p.id)));
    assert.deepEqual(c.items.map(i => i.name).sort(), ['Amoxicillin', 'Paracetamol'], 'thuốc đang dùng: chỉ đơn còn hạn');
    const amo = c.items.find(i => i.name === 'Amoxicillin');
    assert.equal(amo.times_per_day, 3); assert.equal(amo.days, 7);
    assert.equal(amo.start_date, day(-1)); assert.equal(amo.end_date, day(5)); assert.equal(amo.active, true); assert.equal(amo.dispense_status, 'full');
    assert.equal(c.items.find(i => i.name === 'Paracetamol').dispense_status, 'partial');
    // hết hạn: thuốc đơn cũ không active
    const exp = (await bn.get(`/api/patient/meds/rx/PKA/${expired.id}`)).data;
    assert.equal(exp.items[0].active, false); assert.equal(exp.active, false);
    const det = (await bn.get(`/api/patient/meds/rx/PKA/${active.id}`)).data;
    assert.equal(det.national_rx_code, 'QG-0001'); assert.equal(det.doctor_name, 'BS. Mẫu'); assert.equal(det.items.length, 2);
    assert.deepEqual(det.items[0].suggested_times, ['07:00', '12:00', '19:00']);
    assert.equal((await bn.get(`/api/patient/meds/rx/PKA/${cancelled.id}`)).status, 404, 'đơn hủy không xem được');
    assert.equal((await bn.get(`/api/patient/meds/rx/PKA/${old.id}`)).status, 404, 'đơn quá 180 ngày không còn trong danh sách');
    // nhật ký xem của phòng khám
    const n = s.inClinic('PKA', (sv, db) => db.all("SELECT * FROM audit_log WHERE username = 'patient_app' AND action = 'patient_app_view'"));
    assert.ok(n.length >= 3); assert.ok(n.every(x => JSON.parse(x.detail).account_id === me.account.id));
  } finally { await s.stop(); }
});

test('TH: đơn do bác sĩ kê qua API, hủy đơn thì biến mất khỏi app và lời nhắc tự tắt', async () => {
  const { s, bn, me, pid } = await setup();
  try {
    const drug = mkDrug(s, 'PKA', 'Augmentin', '625mg');
    const doc = await s.staff('PKA', 'bacsi');
    const visit = s.inClinic('PKA', (sv, db) => db.run("INSERT INTO visits(code, patient_id, doctor_id, status, reason) VALUES (?,?,?,?,?)", `LKA${Date.now() % 1e6}`, pid, db.get("SELECT id FROM users WHERE username = 'bacsi'").id, 'waiting', 'Ho').id);
    const st = await doc.post(`/api/clinical/visits/${visit}/start`);
    assert.equal(st.status, 200, JSON.stringify(st.data));
    const e = st.data.encounter_id;
    assert.equal((await doc.put(`/api/clinical/encounters/${e}`, { dx_primary_icd: 'J06.9', reason: 'Ho' })).status, 200);
    const rx = await doc.post(`/api/clinical/encounters/${e}/prescribe`, { items: [{ drug_id: drug, per_dose: 1, times_per_day: 2, days: 5, route: 'uống', instructions: 'Uống sau ăn' }] });
    assert.equal(rx.status, 200, JSON.stringify(rx.data));
    const rxId = rx.data.prescriptions[0].id;
    const m = (await bn.get('/api/patient/meds')).data;
    const it = m.clinics[0].items[0];
    assert.equal(it.name, 'Augmentin'); assert.equal(it.times_per_day, 2); assert.equal(it.instructions, 'Uống sau ăn'); assert.equal(it.end_date, day(4));
    const rem = await bn.post('/api/patient/meds/reminders', { source: 'rx', ref: it.ref });
    assert.equal(rem.status, 200, JSON.stringify(rem.data));
    assert.deepEqual(rem.data.times, ['08:00', '20:00']);
    assert.equal((await doc.post(`/api/clinical/prescriptions/${rxId}/cancel`, { reason: 'Kê nhầm' })).status, 200);
    const m2 = (await bn.get('/api/patient/meds')).data;
    assert.equal(m2.clinics[0].items.length, 0);
    assert.equal(m2.reminders[0].active, false); assert.match(m2.reminders[0].stopped, /không còn hiệu lực/);
    assert.equal((await bn.get('/api/patient/meds/today')).data.total, 0);
  } finally { await s.stop(); }
});

test('TH: cô lập bệnh nhân và phòng khám; người nhà xem đúng hồ sơ', async () => {
  const { s, bn, me, pid } = await setup();
  try {
    const d = mkDrug(s, 'PKA', 'Metformin');
    const mine = mkRx(s, 'PKA', pid, { items: [{ drug: d }] });
    // bệnh nhân khác ở cùng phòng khám, và một hồ sơ ở phòng khám khác
    const other = await s.patient('0901000002', { full_name: 'Trần Thị Bình', dob: '1985-01-01', gender: 'female' });
    const om = await other.me();
    const opid = mkPatient(s, 'PKA', 'Trần Thị Bình');
    link(s, om.self_profile_id, 'PKA', opid);
    const theirs = mkRx(s, 'PKA', opid, { items: [{ drug: mkDrug(s, 'PKA', 'Thuốc của Bình') }] });
    const pkbP = mkPatient(s, 'PKB', 'Nguyễn Văn An');
    const pkbRx = mkRx(s, 'PKB', pkbP, { items: [{ drug: mkDrug(s, 'PKB', 'Thuốc PKB') }] });
    assert.deepEqual((await bn.get('/api/patient/meds')).data.clinics.map(c => c.items.map(i => i.name)), [['Metformin']], 'chỉ thuốc của mình, không thuốc của người khác hay phòng khám khác');
    assert.equal((await bn.get(`/api/patient/meds/rx/PKA/${theirs.id}`)).status, 404, 'đơn của bệnh nhân khác cùng phòng khám');
    assert.equal((await bn.get(`/api/patient/meds/rx/PKB/${pkbRx.id}`)).status, 404, 'phòng khám chưa liên kết');
    assert.equal((await bn.get(`/api/patient/meds/rx/PKA/${mine.id}?profile_id=${om.self_profile_id}`)).status, 404, 'hồ sơ của tài khoản khác');
    assert.equal((await bn.get(`/api/patient/meds?profile_id=${om.self_profile_id}`)).status, 404);
    assert.equal((await bn.get('/api/patient/meds/today?profile_id=' + om.self_profile_id)).status, 404);
    // dịch vụ phòng khám không trả đơn của người khác dù biết id
    assert.throws(() => s.inClinic('PKA', (sv) => sv.pa_meds.prescription({ patientId: opid, id: mine.id })), (e) => e.status === 404);
    // chưa đăng nhập
    assert.equal((await s.client().get('/api/patient/meds')).status, 401);
    // người nhà: hồ sơ con liên kết với bệnh nhân nhỏ tuổi
    const kid = (await bn.post('/api/patient/profiles', { relation: 'child', full_name: 'Nguyễn Bé', dob: '2020-03-04', gender: 'female', confirm_guardian: true })).data;
    const kpid = mkPatient(s, 'PKA', 'Nguyễn Bé');
    link(s, kid.id, 'PKA', kpid);
    mkRx(s, 'PKA', kpid, { items: [{ drug: mkDrug(s, 'PKA', 'Siro ho', '5ml'), freq: '2 lần/ngày' }] });
    assert.deepEqual((await bn.get(`/api/patient/meds?profile_id=${kid.id}`)).data.clinics[0].items.map(i => i.name), ['Siro ho']);
    assert.deepEqual((await bn.get('/api/patient/meds')).data.clinics[0].items.map(i => i.name), ['Metformin']);
    // thuốc tự khai và lời nhắc tách theo hồ sơ
    const sm = await bn.post(`/api/patient/meds/self?profile_id=${kid.id}`, { name: 'Vitamin D' });
    assert.equal((await bn.get('/api/patient/meds')).data.self.length, 0);
    assert.equal((await bn.get(`/api/patient/meds?profile_id=${kid.id}`)).data.self[0].id, sm.data.id);
  } finally { await s.stop(); }
});

test('TH: thuốc tự khai được mã hóa, sửa, xóa; tài khoản khác không đụng được', async () => {
  const { s, bn, me } = await setup();
  try {
    assert.equal((await bn.post('/api/patient/meds/self', { name: '' })).status, 400);
    assert.equal((await bn.post('/api/patient/meds/self', { name: 'x'.repeat(121) })).status, 400);
    const a = await bn.post('/api/patient/meds/self', { name: 'Glucosamine Bí Mật', dose: '1 viên sáng', note: 'Mua ở hiệu thuốc Z' });
    assert.equal(a.status, 200, JSON.stringify(a.data));
    const raw = JSON.stringify(s.p.pdb.all('SELECT * FROM pa_self_meds'));
    for (const t of ['Glucosamine', 'Bí Mật', '1 viên sáng', 'hiệu thuốc']) assert.ok(!raw.includes(t), 'còn bản rõ: ' + t);
    const list = (await bn.get('/api/patient/meds')).data;
    assert.equal(list.self[0].name, 'Glucosamine Bí Mật'); assert.equal(list.self[0].note, 'Mua ở hiệu thuốc Z');
    const u = await bn.put(`/api/patient/meds/self/${a.data.id}`, { dose: '2 viên', active: false });
    assert.equal(u.data.dose, '2 viên'); assert.equal(u.data.active, false); assert.equal(u.data.name, 'Glucosamine Bí Mật', 'không gửi tên thì giữ nguyên');
    const other = await s.patient('0901000003');
    assert.equal((await other.put(`/api/patient/meds/self/${a.data.id}`, { name: 'Hack' })).status, 404);
    assert.equal((await other.post(`/api/patient/meds/self/${a.data.id}/delete`)).status, 404);
    const rem = await bn.post('/api/patient/meds/reminders', { source: 'self', ref: String(a.data.id), times: ['09:30'] });
    assert.equal(rem.status, 200, JSON.stringify(rem.data));
    assert.ok(!JSON.stringify(s.p.pdb.all('SELECT * FROM pa_med_reminders')).includes('Glucosamine'), 'tên trong lời nhắc cũng mã hóa');
    assert.equal((await bn.post(`/api/patient/meds/self/${a.data.id}/delete`)).status, 200);
    const after = (await bn.get('/api/patient/meds')).data;
    assert.equal(after.self.length, 0); assert.equal(after.reminders.length, 0, 'xóa thuốc thì xóa lời nhắc');
  } finally { await s.stop(); }
});

test('TH: đặt nhắc, hôm nay cần uống, đánh dấu đã uống và bỏ đánh dấu', async () => {
  const { s, bn, me, pid } = await setup();
  try {
    const d = mkDrug(s, 'PKA', 'Amlodipin', '5mg');
    const rx = mkRx(s, 'PKA', pid, { daysAgo: 2, items: [{ drug: d, days: 10, freq: '3 lần/ngày' }] });
    const ref = `PKA:${rx.items[0]}`;
    assert.equal((await bn.post('/api/patient/meds/reminders', { source: 'rx', ref: 'PKA:99999' })).status, 404);
    assert.equal((await bn.post('/api/patient/meds/reminders', { source: 'rx', ref: 'PKB:' + rx.items[0] })).status, 404, 'phòng khám chưa liên kết');
    assert.equal((await bn.post('/api/patient/meds/reminders', { source: 'rx', ref, times: ['25:00'] })).status, 400);
    assert.equal((await bn.post('/api/patient/meds/reminders', { source: 'rx', ref, end_date: day(30) })).status, 400, 'không nhắc quá ngày hết thuốc');
    assert.equal((await bn.post('/api/patient/meds/reminders', { source: 'rx', ref, start_date: day(-9) })).status, 400, 'không bắt đầu trước ngày kê');
    const r = await bn.post('/api/patient/meds/reminders', { source: 'rx', ref });
    assert.equal(r.status, 200, JSON.stringify(r.data));
    assert.deepEqual(r.data.times, ['07:00', '12:00', '19:00']); assert.equal(r.data.start_date, day(0)); assert.equal(r.data.end_date, day(7));
    assert.equal(r.data.name, 'Amlodipin 5mg');
    assert.equal((await bn.post('/api/patient/meds/reminders', { source: 'rx', ref })).status, 409, 'một thuốc một lời nhắc');
    assert.ok(!JSON.stringify(s.p.pdb.all('SELECT * FROM pa_med_reminders')).includes('Amlodipin'));
    const today = (await bn.get('/api/patient/meds/today')).data;
    assert.equal(today.total, 3); assert.equal(today.taken, 0); assert.deepEqual(today.doses.map(x => x.time), ['07:00', '12:00', '19:00']);
    const m = (await bn.get('/api/patient/meds')).data;
    assert.equal(m.clinics[0].items[0].reminder_id, r.data.id);
    // đánh dấu
    const mark = (time, taken = true, date = day(0), who = bn, id = r.data.id) => who.post('/api/patient/meds/doses', { reminder_id: id, date, time, taken });
    assert.equal((await mark('07:00')).data.taken, true);
    assert.equal((await mark('07:00')).status, 200, 'đánh dấu lặp không lỗi');
    assert.equal(s.p.pdb.get('SELECT COUNT(*) n FROM pa_med_doses').n, 1);
    assert.equal((await bn.get('/api/patient/meds/today')).data.taken, 1);
    assert.equal((await mark('08:00')).status, 400, 'giờ không có trong lời nhắc');
    assert.equal((await mark('07:00', true, day(20))).status, 400, 'ngoài thời gian nhắc');
    assert.equal((await mark('07:00', true, 'abc')).status, 400);
    const other = await s.patient('0901000004');
    assert.equal((await mark('12:00', true, day(0), other)).status, 404, 'tài khoản khác không đánh dấu hộ');
    assert.equal((await other.put(`/api/patient/meds/reminders/${r.data.id}`, { times: ['06:00'] })).status, 404);
    assert.equal((await mark('07:00', false)).data.taken, false);
    assert.equal((await bn.get('/api/patient/meds/today')).data.taken, 0);
    // xem ngày khác
    assert.equal((await bn.get(`/api/patient/meds/today?date=${day(3)}`)).data.total, 3);
    assert.equal((await bn.get(`/api/patient/meds/today?date=${day(9)}`)).data.total, 0);
    // sửa giờ
    const up = await bn.put(`/api/patient/meds/reminders/${r.data.id}`, { times: ['08:00', '20:00'] });
    assert.deepEqual(up.data.times, ['08:00', '20:00']);
    assert.equal((await bn.get('/api/patient/meds/today')).data.total, 2);
    assert.equal((await bn.put(`/api/patient/meds/reminders/${r.data.id}`, { times: [] })).status, 400);
    await mark('08:00');
    assert.equal((await bn.post(`/api/patient/meds/reminders/${r.data.id}/delete`)).status, 200);
    assert.equal(s.p.pdb.get('SELECT COUNT(*) n FROM pa_med_doses').n, 0);
    assert.equal((await bn.get('/api/patient/meds/today')).data.total, 0);
  } finally { await s.stop(); }
});

test('TH: tệp .ics đúng RFC 5545 (CRLF, gấp dòng 75 octet, UID, DTSTAMP, RRULE, VALARM), mặc định không ghi tên thuốc', async () => {
  const { s, bn, pid } = await setup();
  try {
    assert.equal((await bn.get('/api/patient/meds/reminders.ics')).status, 404, 'chưa có lời nhắc');
    const d = mkDrug(s, 'PKA', 'Thuốc Có Tên Rất Dài Để Thử Gấp Dòng Trong Tệp Lịch Điện Thoại', '500mg');
    const rx = mkRx(s, 'PKA', pid, { items: [{ drug: d, days: 14, freq: '2 lần/ngày' }, { drug: mkDrug(s, 'PKA', 'Vitamin C'), days: 5, freq: '1 lần/ngày' }] });
    for (const id of rx.items) assert.equal((await bn.post('/api/patient/meds/reminders', { source: 'rx', ref: `PKA:${id}` })).status, 200);
    const r = await bn.get('/api/patient/meds/reminders.ics');
    assert.equal(r.status, 200);
    assert.match(r.headers.get('content-type'), /^text\/calendar/);
    assert.match(r.headers.get('content-disposition'), /attachment.*\.ics/);
    const txt = r.data;
    assert.ok(!/(^|[^\r])\n/.test(txt), 'mọi xuống dòng là CRLF');
    const { raw, lines } = parseIcs(txt);
    for (const l of raw) assert.ok(Buffer.byteLength(l) <= 75, `dòng quá 75 octet: ${l}`);
    assert.equal(lines[0], 'BEGIN:VCALENDAR'); assert.equal(lines.at(-1), 'END:VCALENDAR');
    assert.ok(lines.includes('VERSION:2.0')); assert.ok(lines.some(l => l.startsWith('PRODID:')));
    const count = (x) => lines.filter(l => l === x).length;
    assert.equal(count('BEGIN:VEVENT'), 3); assert.equal(count('END:VEVENT'), 3);   // 2 + 1 giờ uống
    assert.equal(count('BEGIN:VALARM'), 3); assert.equal(count('END:VALARM'), 3);
    const uids = lines.filter(l => l.startsWith('UID:'));
    assert.equal(uids.length, 3); assert.equal(new Set(uids).size, 3, 'UID duy nhất');
    assert.equal(lines.filter(l => /^DTSTAMP:\d{8}T\d{6}Z$/.test(l)).length, 3);
    assert.equal(lines.filter(l => /^DTSTART:\d{8}T\d{6}$/.test(l)).length, 3);
    assert.ok(lines.filter(l => l.startsWith('RRULE:FREQ=DAILY;UNTIL=')).length === 3);
    assert.ok(lines.includes(`RRULE:FREQ=DAILY;UNTIL=${day(13).replace(/-/g, '')}T235959`), 'đến ngày kết thúc của đơn');
    assert.ok(lines.includes('TRIGGER:PT0S'));
    assert.equal(lines.filter(l => l === 'SUMMARY:Đến giờ uống thuốc').length, 3);
    assert.ok(!txt.includes('Vitamin') && !txt.includes('Thuốc Có Tên'), 'mặc định không ghi tên thuốc');
    assert.ok(lines.some(l => l.startsWith('DESCRIPTION:Không tự ý đổi liều')));
    // có tên thuốc khi người dùng chọn
    const named = parseIcs((await bn.get('/api/patient/meds/reminders.ics?names=1')).data);
    assert.ok(named.lines.some(l => l === 'SUMMARY:Uống thuốc: Vitamin C 500mg'), named.lines.filter(l => l.startsWith('SUMMARY')).join('|'));
    assert.ok(named.lines.some(l => l.startsWith('SUMMARY:Uống thuốc: Thuốc Có Tên Rất Dài')));
    assert.ok(named.raw.length > named.lines.length, 'tên dài đã được gấp dòng');
    // lời nhắc đã tắt hoặc hết hạn không vào lịch
    const ics = buildIcs([{ id: 7, name: 'A; B, C\\D', times: ['08:00'], start_date: '2026-01-01', end_date: '2026-01-02' }], { names: true, now: new Date('2026-01-01T00:00:00Z') });
    assert.ok(ics.includes('SUMMARY:Uống thuốc: A\\; B\\, C\\\\D'), 'thoát ký tự đặc biệt');
    assert.ok(ics.includes('DTSTAMP:20260101T000000Z'));
  } finally { await s.stop(); }
});

test('TH: show_prescriptions = 0 thì ẩn đơn thuốc, không trả thuốc, không đặt nhắc theo đơn', async () => {
  const { s, bn, pid } = await setup();
  try {
    const d = mkDrug(s, 'PKA', 'Losartan');
    const rx = mkRx(s, 'PKA', pid, { items: [{ drug: d }] });
    const ref = `PKA:${rx.items[0]}`;
    assert.equal((await bn.post('/api/patient/meds/reminders', { source: 'rx', ref })).status, 200);
    s.inClinic('PKA', (sv, db) => db.run("INSERT INTO settings(key, value) VALUES ('patientapp.show_prescriptions', '0') ON CONFLICT(key) DO UPDATE SET value = excluded.value"));
    const m = (await bn.get('/api/patient/meds')).data;
    assert.equal(m.clinics[0].enabled, false); assert.equal(m.clinics[0].items.length, 0); assert.equal(m.clinics[0].prescriptions.length, 0);
    assert.equal(m.reminders[0].active, true, 'ẩn đơn không làm tắt lời nhắc đã đặt');
    assert.equal((await bn.get(`/api/patient/meds/rx/PKA/${rx.id}`)).status, 403);
    assert.equal((await bn.post('/api/patient/meds/reminders', { source: 'rx', ref: `PKA:${rx.items[0]}`, times: ['09:00'] })).status, 404, 'đơn đang ẩn thì không đặt nhắc mới');
    s.inClinic('PKA', (sv, db) => db.run("UPDATE settings SET value = '1' WHERE key = 'patientapp.show_prescriptions'"));
    assert.equal((await bn.get('/api/patient/meds')).data.clinics[0].items.length, 1);
  } finally { await s.stop(); }
});
