const test = require('node:test');
const assert = require('node:assert');
const { start } = require('./helper');

const pad = (n) => String(n).padStart(2, '0');
const fmt = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const dayPlus = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return fmt(d); };
const workday = (min = 2) => { let n = min; while (new Date(dayPlus(n) + 'T00:00').getDay() === 0) n++; return dayPlus(n); };
const nextSunday = () => { let n = 3; while (new Date(dayPlus(n) + 'T00:00').getDay() !== 0) n++; return dayPlus(n); };

let seq = 0;
async function mkPatient(c, name, extra = {}) {
  seq++;
  const r = await c.post('/api/reception/patients', {
    full_name: name, dob: '1990', gender: 'female', phone: '09' + String(10000000 + seq), consent: true, ...extra,
  });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.created, true, JSON.stringify(r.data));
  return r.data;
}
const audits = (t, action, id) => t.db.all('SELECT * FROM audit_log WHERE action = ? AND (? IS NULL OR entity_id = ?)', action, id ?? null, id == null ? null : String(id));

test('reception: admin không có quyền ngoại lệ; technician chỉ hàng chờ phòng XN/CĐHA', async () => {
  const t = await start();
  try {
    const rec = await t.login('receptionist'), tech = await t.login('technician'), nurse = await t.login('nurse');
    for (const [m, u] of [['get', '/api/reception/patients'], ['get', '/api/reception/appointments'], ['get', '/api/reception/queue'], ['get', '/api/reception/followups'], ['post', '/api/reception/visits'], ['post', '/api/reception/patients'], ['get', '/api/reception/rooms']]) {
      assert.equal((await t.admin[m](u, m === 'post' ? {} : undefined)).status, 403, 'admin bị chặn: ' + u);
    }
    assert.equal((await t.admin.get('/api/reception/stats')).status, 403);
    const menus = (await t.admin.get('/api/me')).data.menu;
    assert.ok(!JSON.stringify(menus).match(/"key":"(patients|register|appointments|queue|followups)"/), 'admin không có menu tiếp đón');
    const reg = async (name, room) => (await rec.post('/api/reception/visits', { patient_id: (await mkPatient(rec, name)).id, room, reason: 'Đau họng' })).data;
    await reg('Bệnh Một', 'XN1'); await reg('Bệnh Hai', 'P1');
    const q = await tech.get('/api/reception/queue');
    assert.equal(q.status, 200);
    assert.ok(q.data.items.length === 1 && q.data.items[0].room === 'XN1', 'technician chỉ thấy phòng XN/CĐHA');
    assert.ok(!JSON.stringify(q.data).match(/Đau họng/) && q.data.items[0].reason === undefined);
    assert.equal((await tech.get('/api/reception/rooms')).data.every(x => /^XN/.test(x.code)), true);
    assert.equal((await tech.post('/api/reception/queue/call-next', { room: 'P1' })).status, 403);
    const c = await tech.post('/api/reception/queue/call-next', { room: 'XN1' });
    assert.equal(c.status, 200); assert.ok(c.data.visit_id);
    assert.equal((await tech.post('/api/reception/queue/' + c.data.visit_id + '/recall', {})).status, 200);
    assert.equal((await tech.get('/api/reception/queue/calls')).data.every(x => x.room === 'XN1'), true);
    for (const [m, u, b] of [['post', '/api/reception/queue/' + c.data.visit_id + '/state', { state: 'examining' }], ['get', '/api/reception/patients'], ['get', '/api/reception/appointments'], ['post', '/api/reception/visits', {}]])
      assert.equal((await tech[m](u, b)).status, 403, 'technician bị chặn: ' + u);
    assert.equal((await nurse.get('/api/reception/queue')).data.items.length, 2, 'điều dưỡng vẫn thấy mọi phòng');
  } finally { await t.stop(); }
});

test('reception: phân quyền', async () => {
  const t = await start();
  try {
    const anon = t.client(), doc = await t.login('doctor'), cash = await t.login('cashier'), rec = await t.login('receptionist');
    assert.equal((await anon.get('/api/reception/patients')).status, 401);
    assert.equal((await doc.post('/api/reception/patients', {})).status, 403, 'bác sĩ không tạo hồ sơ');
    assert.equal((await cash.post('/api/reception/visits', {})).status, 403, 'thu ngân không đăng ký khám');
    assert.equal((await cash.get('/api/reception/patients')).status, 200);
    assert.equal((await rec.get('/api/reception/patients/duplicates')).status, 403);
    assert.equal((await rec.post('/api/reception/patients/merge', {})).status, 403);
    assert.equal((await rec.get('/api/reception/reminders')).status, 200);
    assert.equal((await rec.post('/api/reception/reminders/dispatch')).status, 403);
    assert.ok(audits(t, 'forbidden').length >= 3);
  } finally { await t.stop(); }
});

test('reception: hồ sơ bệnh nhân, CCCD, đồng ý, người giám hộ', async () => {
  const t = await start();
  try {
    const rec = await t.login('receptionist'), mgr = await t.login('manager');
    // thiếu trường bắt buộc
    let r = await rec.post('/api/reception/patients', { full_name: 'x' });
    assert.equal(r.status, 400); assert.match(r.data.error, /dob/); assert.match(r.data.error, /gender/); assert.match(r.data.error, /phone/); assert.match(r.data.error, /consent/);
    assert.equal(t.db.get('SELECT COUNT(*) n FROM patients').n, 0, 'không lưu khi thiếu trường');
    // CCCD sai độ dài
    r = await rec.post('/api/reception/patients', { full_name: 'a', dob: '1990', gender: 'male', phone: '0912345678', consent: true, id_number: '12345' });
    assert.equal(r.status, 400); assert.match(r.data.error, /12 chữ số/);
    // mã tỉnh sai
    r = await rec.post('/api/reception/patients', { full_name: 'a', dob: '1990', gender: 'male', phone: '0912345678', consent: true, id_number: '999090123456' });
    assert.equal(r.status, 400); assert.match(r.data.error, /Mã tỉnh/);
    // tạo hợp lệ: tự viết hoa, sinh mã, mã hóa CCCD
    const nid = '001090123456';
    r = await rec.post('/api/reception/patients', { full_name: '  nguyễn   văn an ', dob: '1990', gender: 'Nam', phone: '0912 345 678', consent: true, id_number: nid, marketing_consent: false });
    assert.equal(r.status, 200); assert.equal(r.data.created, true); assert.equal(r.data.code, 'BN000001'); assert.deepEqual(r.data.warnings, []);
    const id = r.data.id;
    const row = t.db.get('SELECT * FROM patients WHERE id = ?', id);
    assert.equal(row.full_name, 'Nguyễn Văn An'); assert.equal(row.gender, 'male'); assert.equal(row.phone, '0912345678');
    assert.ok(row.national_id_enc && !row.national_id_enc.includes(nid), 'CCCD phải được mã hóa');
    assert.ok(row.national_id_hash && row.national_id_hash !== nid);
    assert.equal(row.consent_version, '1.0'); assert.ok(row.consent_at);
    assert.equal(t.db.get('SELECT COUNT(*) n FROM patient_consents WHERE patient_id = ?', id).n, 1);
    // mã thứ hai tăng
    assert.equal((await mkPatient(rec, 'Trần B')).code, 'BN000002');
    // CCCD che 6 số giữa
    const d = await rec.get(`/api/reception/patients/${id}`);
    assert.equal(d.data.patient.national_id_masked, '001******456');
    assert.ok(!JSON.stringify(d.data).includes(nid));
    assert.equal(d.data.patient.national_id_enc, undefined);
    assert.ok(audits(t, 'view', id).length >= 1, 'xem hồ sơ phải ghi audit');
    // xem đầy đủ: lễ tân bị chặn, quản lý cần lý do + có audit
    assert.equal((await rec.post(`/api/reception/patients/${id}/national-id`, { reason: 'x' })).status, 403);
    assert.equal((await mgr.post(`/api/reception/patients/${id}/national-id`, {})).status, 400);
    r = await mgr.post(`/api/reception/patients/${id}/national-id`, { reason: 'Đối chiếu bảo hiểm' });
    assert.equal(r.data.national_id, nid);
    const a = audits(t, 'view_national_id', id); assert.equal(a.length, 1); assert.match(a[0].detail, /Đối chiếu/);
    // trùng CCCD bị chặn
    r = await rec.post('/api/reception/patients', { full_name: 'Người Khác', dob: '1990', gender: 'male', phone: '0988888888', consent: true, id_number: nid });
    assert.equal(r.status, 409); assert.match(r.data.error, /BN000001/);
    // trùng họ tên + SĐT: cảnh báo, không tạo cho tới khi xác nhận
    r = await rec.post('/api/reception/patients', { full_name: 'nguyễn văn an', dob: '1985', gender: 'male', phone: '0912345678', consent: true });
    assert.equal(r.data.created, false); assert.equal(r.data.duplicates[0].code, 'BN000001');
    assert.equal(t.db.get('SELECT COUNT(*) n FROM patients').n, 2);
    r = await rec.post('/api/reception/patients', { full_name: 'nguyễn văn an', dob: '1985', gender: 'male', phone: '0912345678', consent: true, confirm_new: true });
    assert.equal(r.data.created, true);
    // cảnh báo CCCD lệch giới tính/năm sinh
    r = await rec.post('/api/reception/patients', { full_name: 'Lệch Giới', dob: '1991', gender: 'female', phone: '0977000111', consent: true, id_number: '001090999999' });
    assert.equal(r.data.created, true); assert.equal(r.data.warnings.length, 2);
    // sửa SĐT: một dòng log với giá trị cũ/mới
    r = await rec.put(`/api/reception/patients/${id}`, { phone: '0933333333' });
    assert.equal(r.status, 200); assert.deepEqual(r.data.changed, ['phone']);
    const up = audits(t, 'update', id); assert.equal(up.length, 1);
    assert.deepEqual(JSON.parse(up[0].detail), { fields: ['phone'] }, 'T-5: audit chỉ ghi tên trường, không ghi giá trị');
    assert.ok(!up[0].detail.includes('0912345678') && !up[0].detail.includes('0933333333'));
    const hist = t.db.get('SELECT * FROM patient_history WHERE patient_id = ?', id);
    assert.equal(hist.field, 'phone'); assert.ok(!hist.old_enc.includes('0912345678'), 'lịch sử giá trị được mã hóa');
    assert.equal(t.db.get('SELECT COUNT(*) n FROM audit_log WHERE detail LIKE ?', '%0933333333%').n, 0);
    // tìm kiếm: theo tên không dấu, SĐT, CCCD, mã
    for (const qs of ['nguyen van an', '0933333333', nid, 'BN000001']) {
      const s = await rec.get('/api/reception/patients?q=' + encodeURIComponent(qs));
      assert.ok(s.data.some(x => x.id === id), 'tìm theo ' + qs);
    }
    // trẻ dưới 16 tuổi bắt buộc có giám hộ
    const y = new Date().getFullYear();
    r = await rec.post('/api/reception/patients', { full_name: 'Bé An', dob: String(y - 5), gender: 'male', consent: true });
    assert.equal(r.status, 400); assert.match(r.data.error, /giám hộ/);
    r = await rec.post('/api/reception/patients', { full_name: 'Bé An', dob: String(y - 5), gender: 'male', consent: true, guardian_name: 'mẹ an', guardian_phone: '0944444444', guardian_relation: 'mẹ' });
    assert.equal(r.status, 200, JSON.stringify(r.data)); assert.equal(r.data.created, true);
    // rút đồng ý được ghi lại có phiên bản
    r = await rec.post(`/api/reception/patients/${id}/consents`, { kind: 'marketing', granted: true });
    assert.equal(r.status, 400, 'đồng ý tiếp thị cần người đồng ý + bằng chứng');
    r = await rec.post(`/api/reception/patients/${id}/consents`, { kind: 'marketing', granted: true, given_by: 'Nguyễn Văn A', note: 'Phiếu đồng ý số 12' });
    assert.equal(r.status, 200);
    assert.equal(t.db.get('SELECT marketing_consent m FROM patients WHERE id = ?', id).m, 1);
    assert.equal(t.db.get("SELECT COUNT(*) n FROM patient_consents WHERE patient_id = ? AND kind = 'marketing'", id).n, 1);
  } finally { await t.stop(); }
});

test('reception: BHYT và đăng ký khám, số thứ tự, trùng chuyên khoa', async () => {
  const t = await start();
  try {
    const rec = await t.login('receptionist');
    const p = await mkPatient(rec, 'An Bình', { allergy: 'Penicillin' });
    // chưa có thẻ
    let r = await rec.post('/api/reception/visits', { patient_id: p.id, payer: 'bhyt', room: 'P1' });
    assert.equal(r.status, 400);
    // thẻ sai định dạng
    r = await rec.post(`/api/reception/patients/${p.id}/insurance`, { card_no: '123', valid_from: '2020-01-01', valid_to: '2030-01-01' });
    assert.equal(r.status, 400);
    // thẻ hết hạn
    r = await rec.post(`/api/reception/patients/${p.id}/insurance`, { card_no: 'DN4010000000001', benefit_rate: 80, valid_from: '2020-01-01', valid_to: '2021-01-01' });
    assert.equal(r.status, 200); assert.equal(r.data.status, 'expired'); assert.ok(r.data.verified_at);
    r = await rec.post('/api/reception/visits', { patient_id: p.id, payer: 'bhyt', room: 'P1' });
    assert.equal(r.status, 400); assert.match(r.data.error, /hết hạn/);
    // thẻ còn hạn nhưng sắp hết
    const soon = dayPlus(10), from = dayPlus(-300);
    await rec.post(`/api/reception/patients/${p.id}/insurance`, { card_no: 'DN4010000000002', benefit_rate: 80, valid_from: from, valid_to: soon });
    r = await rec.post('/api/reception/visits', { patient_id: p.id, payer: 'bhyt', room: 'P1', reason: 'Ho' });
    assert.equal(r.status, 200, JSON.stringify(r.data)); assert.equal(r.data.display_no, 'A001'); assert.equal(r.data.queue_no, 1);
    assert.ok(r.data.warnings.some(w => /sắp hết hạn/.test(w)) && r.data.warnings.some(w => /dị ứng/i.test(w) && !/Penicillin/.test(w)), 'tiếp tân chỉ thấy nhắc có dị ứng');
    assert.ok(r.data.qr.includes(r.data.code));
    const v = t.db.get('SELECT * FROM visits WHERE id = ?', r.data.id); assert.equal(v.status, 'waiting'); assert.equal(v.room, 'P1');
    // đăng ký trùng phòng cùng ngày bị chặn
    r = await rec.post('/api/reception/visits', { patient_id: p.id, payer: 'self', room: 'P1' });
    assert.equal(r.status, 409);
    r = await rec.post('/api/reception/visits', { patient_id: p.id, payer: 'self', room: 'P1', force: true });
    assert.equal(r.status, 200); assert.equal(r.data.queue_no, 2);
    // phòng khác bắt đầu số riêng với ký hiệu khác
    r = await rec.post('/api/reception/visits', { patient_id: (await mkPatient(rec, 'Cao Dũng')).id, room: 'P2' });
    assert.equal(r.data.display_no, 'B001');
    // số không trùng khi đăng ký đồng thời
    const ps = []; for (let i = 0; i < 8; i++) ps.push((await mkPatient(rec, 'Song Song ' + i)).id);
    const rs = await Promise.all(ps.map(id => rec.post('/api/reception/visits', { patient_id: id, room: 'P3' })));
    const nums = rs.map(x => x.data.queue_no).sort((a, b) => a - b);
    assert.deepEqual(nums, [1, 2, 3, 4, 5, 6, 7, 8]);
    // ưu tiên thủ công cần lý do, có audit
    const q2 = await mkPatient(rec, 'Thai Phụ');
    r = await rec.post('/api/reception/visits', { patient_id: q2.id, room: 'P4', priority_reason: 'pregnant' });
    assert.equal(r.status, 400);
    r = await rec.post('/api/reception/visits', { patient_id: q2.id, room: 'P4', priority_reason: 'pregnant', priority_note: 'Thai 30 tuần' });
    assert.equal(r.data.priority, 1); assert.equal(audits(t, 'priority_grant', r.data.id).length, 1);
    // tự ưu tiên theo tuổi (trẻ < 6, người >= 75)
    const y = new Date().getFullYear();
    const kid = await mkPatient(rec, 'Bé Nhỏ', { dob: String(y - 3), guardian_name: 'Mẹ', guardian_phone: '0900000001' });
    const old = await mkPatient(rec, 'Cụ Già', { dob: String(y - 80) });
    r = await rec.post('/api/reception/visits', { patient_id: kid.id, room: 'P5' }); assert.equal(r.data.priority_reason, 'child_under_age');
    r = await rec.post('/api/reception/visits', { patient_id: old.id, room: 'P5' }); assert.equal(r.data.priority_reason, 'elderly');
  } finally { await t.stop(); }
});

test('reception: hàng chờ, xen kẽ ưu tiên 1:3, cấp cứu, gọi lại, vắng, quay lại sau CLS', async () => {
  const t = await start();
  try {
    const rec = await t.login('receptionist'), nurse = await t.login('nurse'), doc = await t.login('doctor');
    const reg = async (name, room, extra = {}) => (await rec.post('/api/reception/visits', { patient_id: (await mkPatient(rec, name)).id, room, ...extra })).data;
    // 10 thường + 4 ưu tiên
    const normals = [], pris = [];
    for (let i = 0; i < 10; i++) normals.push(await reg('Thuong ' + i, 'R1'));
    for (let i = 0; i < 4; i++) pris.push(await reg('Uu Tien ' + i, 'R1', { priority_reason: 'disabled', priority_note: 'Khuyết tật nặng' }));
    const order = [];
    for (let i = 0; i < 14; i++) { const c = await nurse.post('/api/reception/queue/call-next', { room: 'R1' }); order.push(c.data.visit_id); }
    const isP = (id) => pris.some(p => p.id === id);
    assert.deepEqual(order.map(id => isP(id) ? 'P' : 'N').join(''), 'PNNNPNNNPNNNPN'.slice(0, 13) + 'N', 'xen kẽ 1 ưu tiên : 3 thường');
    assert.deepEqual(order.filter(isP), pris.map(p => p.id), 'ưu tiên giữ thứ tự đăng ký');
    assert.deepEqual(order.filter(id => !isP(id)), normals.map(p => p.id));
    assert.equal((await nurse.post('/api/reception/queue/call-next', { room: 'R1' })).data.empty, true);
    // lời gọi và nhật ký
    const calls = await nurse.get('/api/reception/queue/calls?room=R1');
    assert.equal(calls.data.length, 14); assert.match(calls.data[0].speech, /Mời bệnh nhân số/); assert.match(calls.data[0].speech, /vào phòng R1/);
    assert.ok(!/Thuong|Uu Tien/.test(calls.data[0].speech), 'mặc định không đọc tên');

    // cấp cứu nhảy lên đầu
    const a = await reg('Binh Thuong 1', 'R2'), b = await reg('Binh Thuong 2', 'R2');
    const em = await reg('Cap Cuu', 'R2', { priority_reason: 'emergency', priority_note: 'Khó thở' });
    let qd = await nurse.get('/api/reception/queue?room=R2');
    assert.equal(qd.data.items.filter(x => x.display_state === 'waiting')[0].visit_id, em.id);
    const c = await nurse.post('/api/reception/queue/call-next', { room: 'R2', with_name: true });
    assert.equal(c.data.visit_id, em.id); assert.match(c.data.speech, /Cap Cuu/);

    // gọi lại tối đa 3 lần rồi tạm vắng và đẩy lùi 5 vị trí
    const ids = []; for (let i = 0; i < 7; i++) ids.push((await reg('Hang ' + i, 'R3')).id);
    await nurse.post('/api/reception/queue/call-next', { room: 'R3' });                // gọi lần 1: ids[0]
    assert.equal((await nurse.post(`/api/reception/queue/${ids[0]}/recall`)).data.calls, 2);
    assert.equal((await nurse.post(`/api/reception/queue/${ids[0]}/recall`)).data.calls, 3);
    const ab = await nurse.post(`/api/reception/queue/${ids[0]}/recall`);
    assert.equal(ab.data.absent, true);
    qd = await nurse.get('/api/reception/queue?room=R3');
    assert.deepEqual(qd.data.items.filter(x => x.display_state === 'waiting').map(x => x.visit_id), [ids[1], ids[2], ids[3], ids[4], ids[5], ids[0], ids[6]]);
    assert.equal(qd.data.items.find(x => x.visit_id === ids[0]).absent_count, 1);
    assert.equal((await nurse.get('/api/reception/queue/calls?room=R3')).data[0].kind, 'absent');

    // luồng trạng thái: khám -> chờ CLS -> quay lại xếp ngay đầu hàng
    await nurse.post('/api/reception/queue/call-next', { room: 'R3' });                // ids[1]
    assert.equal((await nurse.post(`/api/reception/queue/${ids[1]}/state`, { state: 'done' })).status, 409, 'không nhảy cóc trạng thái');
    assert.equal((await nurse.post(`/api/reception/queue/${ids[1]}/state`, { state: 'examining' })).status, 200);
    assert.equal(t.db.get('SELECT status FROM visits WHERE id = ?', ids[1]).status, 'examining');
    assert.equal((await nurse.post(`/api/reception/queue/${ids[1]}/state`, { state: 'lab_wait' })).status, 200);
    qd = await nurse.get('/api/reception/queue?room=R3');
    assert.equal(qd.data.items.find(x => x.visit_id === ids[1]).display_state, 'lab_wait');
    assert.equal((await nurse.post(`/api/reception/queue/${ids[1]}/state`, { state: 'returned' })).status, 200);
    qd = await nurse.get('/api/reception/queue?room=R3');
    assert.equal(qd.data.items.filter(x => x.display_state === 'waiting')[0].visit_id, ids[1], 'quay lại lên đầu hàng');
    await nurse.post(`/api/reception/queue/${ids[1]}/state`, { state: 'examining' });
    assert.equal((await nurse.post(`/api/reception/queue/${ids[1]}/state`, { state: 'done' })).status, 403, 'T-6: lễ tân/điều dưỡng không đặt done');
    assert.equal((await rec.post(`/api/reception/queue/${ids[1]}/state`, { state: 'done' })).status, 403);
    assert.equal((await doc.post(`/api/reception/queue/${ids[1]}/state`, { state: 'done' })).status, 200);
    assert.equal(t.db.get('SELECT status FROM visits WHERE id = ?', ids[1]).status, 'done');

    // cảnh báo chờ quá ngưỡng
    t.db.run("UPDATE visits SET registered_at = ? WHERE id = ?", new Date(Date.now() - 50 * 60e3).toISOString().slice(0, 16), ids[6]);   // lệch múi giờ không ảnh hưởng ngưỡng 45 phút khi đặt rõ ràng bên dưới
    const d = new Date(Date.now() - 50 * 60e3), loc = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
    t.db.run('UPDATE visits SET registered_at = ? WHERE id = ?', loc, ids[6]);
    if (loc.slice(0, 10) === fmt(new Date())) {
      qd = await nurse.get('/api/reception/queue?room=R3');
      assert.equal(qd.data.items.find(x => x.visit_id === ids[6]).wait_alert, true);
    }
    // đổi thứ tự cần lý do; chuyển phòng cần lý do
    assert.equal((await doc.post(`/api/reception/queue/${ids[6]}/reorder`, { before_visit_id: ids[2] })).status, 400);
    assert.equal((await doc.post(`/api/reception/queue/${ids[6]}/reorder`, { before_visit_id: ids[2], reason: 'Ca nặng' })).status, 200);
    assert.equal((await rec.post(`/api/reception/queue/${ids[5]}/transfer`, { room: 'R9' })).status, 400);
    assert.equal((await rec.post(`/api/reception/queue/${ids[5]}/transfer`, { room: 'R9', reason: 'Đổi chuyên khoa' })).status, 200);
    // màn hình công khai không lộ tên/mã bệnh nhân
    const pub = await t.client().get('/api/public/reception/display?room=R3');
    assert.equal(pub.status, 200);
    assert.ok(!/Hang|BN0/.test(JSON.stringify(pub.data)));
    assert.ok(pub.data.next[0].display_no);
  } finally { await t.stop(); }
});

test('reception: lịch hẹn, chặn trùng, hủy, đổi giờ, check-in, vắng', async () => {
  const t = await start();
  try {
    const rec = await t.login('receptionist'), doc = await t.login('doctor'), doc2 = await t.login('doctor'), mgr = await t.login('manager');
    const day = workday(2), slot = `${day}T09:00`;
    const p1 = await mkPatient(rec, 'Lịch Một'), p2 = await mkPatient(rec, 'Lịch Hai');
    let r = await rec.post('/api/reception/appointments', { patient_id: p1.id, doctor_id: doc.userId, start_at: slot, room: 'P1', reason: 'Khám' });
    assert.equal(r.status, 200, JSON.stringify(r.data)); const a1 = r.data;
    assert.equal(a1.end_at, `${day}T09:15`);
    // trùng bác sĩ, trùng phòng, trùng bệnh nhân
    r = await rec.post('/api/reception/appointments', { patient_id: p2.id, doctor_id: doc.userId, start_at: `${day}T09:10` });
    assert.equal(r.status, 409); assert.match(r.data.error, /bác sĩ/);
    r = await rec.post('/api/reception/appointments', { patient_id: p2.id, doctor_id: doc2.userId, start_at: slot, room: 'P1' });
    assert.equal(r.status, 409); assert.match(r.data.error, /phòng/);
    r = await rec.post('/api/reception/appointments', { patient_id: p1.id, doctor_id: doc2.userId, start_at: `${day}T09:05` });
    assert.equal(r.status, 409); assert.match(r.data.error, /Bệnh nhân/);
    // liền kề thì được
    r = await rec.post('/api/reception/appointments', { patient_id: p2.id, doctor_id: doc.userId, start_at: `${day}T09:15` });
    assert.equal(r.status, 200);
    // quá khứ bị chặn
    assert.equal((await rec.post('/api/reception/appointments', { patient_id: p2.id, doctor_id: doc.userId, start_at: `${dayPlus(-2)}T09:00` })).status, 400);
    // đồng thời: chỉ một thành công
    const ps = []; for (let i = 0; i < 6; i++) ps.push((await mkPatient(rec, 'Dong Thoi ' + i)).id);
    const day2 = workday(3), s2 = `${day2}T10:00`;
    const rs = await Promise.all(Array.from({ length: 24 }, (_, i) => rec.post('/api/reception/appointments', { patient_id: ps[i % 6], doctor_id: doc.userId, start_at: s2 })));
    assert.equal(rs.filter(x => x.status === 200).length, 1);
    assert.equal(rs.filter(x => x.status === 409).length, 23);
    assert.equal(t.db.get("SELECT COUNT(*) n FROM appointments WHERE doctor_id = ? AND start_at = ?", doc.userId, s2).n, 1);
    // khung trống phản ánh lịch đã đặt
    const sl = await rec.get(`/api/reception/slots?doctor_id=${doc.userId}&date=${day}`);
    assert.ok(!sl.data.slots.includes(slot) && sl.data.slots.includes(`${day}T09:30`));
    // đổi giờ giữ lịch sử
    r = await rec.put(`/api/reception/appointments/${a1.id}/reschedule`, { start_at: `${day}T10:30`, reason: 'BN xin dời' });
    assert.equal(r.status, 200);
    let ap = (await rec.get(`/api/reception/appointments/${a1.id}`)).data;
    const h = ap.history.find(x => x.action === 'reschedule'); assert.equal(h.from, slot); assert.equal(h.to, `${day}T10:30`); assert.ok(h.by);
    // hủy: bắt buộc lý do, giải phóng khung, báo waitlist
    assert.equal((await rec.post(`/api/reception/appointments/${a1.id}/cancel`, {})).status, 400);
    assert.equal((await rec.post(`/api/reception/appointments/${a1.id}/cancel`, { reason_code: 'other' })).status, 400);
    const w = await mkPatient(rec, 'Chờ Slot');
    await rec.post('/api/reception/waitlist', { patient_id: w.id, doctor_id: doc.userId });
    r = await rec.post(`/api/reception/appointments/${a1.id}/cancel`, { reason_code: 'patient_busy' });
    assert.equal(r.status, 200); assert.ok(r.data.waitlist_notified);
    assert.equal(t.db.get("SELECT status FROM reminders WHERE kind = 'waitlist'").status, 'queued');
    r = await rec.post('/api/reception/appointments', { patient_id: p1.id, doctor_id: doc.userId, start_at: `${day}T10:30` });
    assert.equal(r.status, 200, 'khung đã giải phóng');
    // nghỉ phép: khóa ngày và liệt kê lịch bị ảnh hưởng
    const lv = await mgr.post('/api/reception/leaves', { doctor_id: doc.userId, date: day, reason: 'Phép' });
    assert.equal(lv.status, 200); assert.ok(lv.data.affected_appointments.length >= 2);
    assert.deepEqual((await rec.get(`/api/reception/slots?doctor_id=${doc.userId}&date=${day}`)).data.slots, []);
    assert.equal((await rec.post('/api/reception/appointments', { patient_id: p2.id, doctor_id: doc.userId, start_at: `${day}T14:00` })).status, 409);
    // lịch làm việc theo ca: ngoài ca bị chặn
    await mgr.post('/api/reception/schedules', { doctor_id: doc2.userId, weekday: new Date(day2 + 'T00:00').getDay(), start_time: '08:00', end_time: '09:00', slot_min: 20 });
    assert.equal((await rec.post('/api/reception/appointments', { patient_id: p2.id, doctor_id: doc2.userId, start_at: `${day2}T15:00` })).status, 409);
    assert.equal((await rec.post('/api/reception/appointments', { patient_id: p2.id, doctor_id: doc2.userId, start_at: `${day2}T08:20` })).status, 200);
    assert.deepEqual((await rec.get(`/api/reception/slots?doctor_id=${doc2.userId}&date=${day2}`)).data.slots, [`${day2}T08:00`, `${day2}T08:40`]);
    // vắng mặt: chỉ khi đã quá giờ hẹn
    const fut = (await rec.post('/api/reception/appointments', { patient_id: p2.id, doctor_id: doc.userId, start_at: `${workday(5)}T08:00` })).data;
    assert.equal((await rec.post(`/api/reception/appointments/${fut.id}/status`, { status: 'no_show' })).status, 409);
    const past = t.db.run("INSERT INTO appointments(code, patient_id, doctor_id, start_at, end_at, duration_min, status) VALUES ('PAST0001', ?, ?, '2020-01-01T09:00', '2020-01-01T09:15', 15, 'confirmed')", p2.id, doc.userId);
    assert.equal((await rec.post(`/api/reception/appointments/${past.id}/status`, { status: 'no_show' })).status, 200);
    const d = await rec.get(`/api/reception/patients/${p2.id}`);
    assert.ok(d.data.alerts.some(x => x.type === 'no_show'));
    // check-in từ lịch hẹn tạo lượt khám (trong ngày hẹn)
    const todayStr = fmt(new Date());
    const p3 = await mkPatient(rec, 'Check In');
    const tnow = new Date(Date.now() + 3600e3), hh = tnow.getHours();
    if (fmt(tnow) === todayStr) {
      const cell = `${todayStr}T${pad(hh)}:${pad(tnow.getMinutes() - (tnow.getMinutes() % 5))}`;
      const cr = await rec.post('/api/reception/appointments', { patient_id: p3.id, doctor_id: doc2.userId, start_at: cell });
      if (cr.status === 200) {
        const ci = await rec.post(`/api/reception/appointments/${cr.data.id}/checkin`, { room: 'P1' });
        assert.equal(ci.status, 200, JSON.stringify(ci.data)); assert.ok(ci.data.display_no);
        assert.equal(t.db.get('SELECT status FROM appointments WHERE id = ?', cr.data.id).status, 'arrived');
        assert.equal(t.db.get('SELECT appointment_id a FROM visits WHERE id = ?', ci.data.id).a, cr.data.id);
      }
    }
    // giờ hẹn cách giờ chạy ít nhất 5 tiếng (chạy buổi tối mà hẹn 23:00 thì thành "đúng giờ"): chiều/tối hẹn 06:00, sáng hẹn 23:00
    const farHm = new Date().getHours() >= 12 ? ['06:00', '06:15'] : ['23:00', '23:15'];
    const today2 = t.db.run("INSERT INTO appointments(code, patient_id, doctor_id, start_at, end_at, duration_min, status) VALUES ('TODAY001', ?, ?, ?, ?, 15, 'confirmed')", p3.id, doc.userId, `${todayStr}T${farHm[0]}`, `${todayStr}T${farHm[1]}`);
    const ci2 = await rec.post(`/api/reception/appointments/${today2.id}/checkin`, { room: 'P7' });
    assert.equal(ci2.status, 200, JSON.stringify(ci2.data));
    assert.equal(ci2.data.on_time, false);
    assert.equal(t.db.get('SELECT status FROM appointments WHERE id = ?', today2.id).status, 'arrived');
    assert.equal(t.db.get('SELECT visit_type, appointment_id FROM visits WHERE id = ?', ci2.data.id).appointment_id, today2.id);
    assert.equal((await rec.post(`/api/reception/appointments/${a1.id}/checkin`, {})).status, 409);
  } finally { await t.stop(); }
});

test('reception: tái khám từ đơn thuốc, API, mẫu chuỗi, nhắc lịch', async () => {
  const t = await start();
  try {
    const rec = await t.login('receptionist'), doc = await t.login('doctor');
    const p = await mkPatient(rec, 'Tái Khám');
    const v = (await rec.post('/api/reception/visits', { patient_id: p.id, doctor_id: doc.userId, room: 'P1' })).data;
    const sun = nextSunday();
    t.db.run("INSERT INTO prescriptions(code, visit_id, patient_id, doctor_id, followup_date, advice) VALUES ('RX1', ?, ?, ?, ?, 'Nhịn ăn sáng')", v.id, p.id, doc.userId, sun);
    // lượt khám chưa xong thì chưa tạo
    assert.equal((await rec.post('/api/reception/followups/sync')).data.created, 0);
    let r = await rec.get('/api/reception/followups');
    assert.equal(r.data.length, 0);
    t.db.run("UPDATE visits SET status = 'done' WHERE id = ?", v.id);
    r = await rec.get('/api/reception/followups');
    assert.equal(r.data.length, 0, 'TH-1: GET không ghi, chưa sync thì chưa có');
    assert.equal(t.db.get('SELECT COUNT(*) n FROM followups').n, 0);
    assert.equal((await rec.post('/api/reception/followups/sync')).data.created, 1);
    r = await rec.get('/api/reception/followups');
    assert.equal(r.data.length, 1); assert.equal(r.data[0].source, 'prescription'); assert.equal(r.data[0].visit_id, v.id);
    assert.notEqual(r.data[0].due_date, sun, 'rơi vào Chủ nhật phải dời sang ngày làm việc kế tiếp');
    assert.equal(new Date(r.data[0].due_date + 'T00:00').getDay(), 1);
    assert.match(r.data[0].note, /Nhịn ăn/);
    // idempotent
    assert.equal((await rec.get('/api/reception/followups')).data.length, 1);
    assert.equal((await rec.post('/api/reception/followups/sync')).data.created, 0);
    assert.equal(audits(t, 'sync').length >= 2, true, 'đồng bộ có audit');
    // đặt lịch từ tái khám: đúng bác sĩ, ghi chú chuẩn bị đi theo
    const fid = r.data[0].id;
    const b = await rec.post(`/api/reception/followups/${fid}/book`, {});
    assert.equal(b.status, 200, JSON.stringify(b.data));
    const ap = t.db.get('SELECT * FROM appointments WHERE id = ?', b.data.id);
    assert.equal(ap.doctor_id, doc.userId); assert.equal(ap.followup_id, fid); assert.match(ap.notes, /Nhịn ăn/); assert.ok(ap.start_at.startsWith(r.data[0].due_date));
    assert.equal(t.db.get('SELECT status FROM followups WHERE id = ?', fid).status, 'booked');
    // hủy lịch hẹn trả tái khám về chờ đặt
    await rec.post(`/api/reception/appointments/${b.data.id}/cancel`, { reason_code: 'doctor_off' });
    assert.equal(t.db.get('SELECT status FROM followups WHERE id = ?', fid).status, 'pending');
    // API cho module khác: sau 7 ngày, bác sĩ gọi
    r = await doc.post('/api/reception/followups', { patient_id: p.id, doctor_id: doc.userId, visit_id: v.id, after_days: 7, note: 'Mang kết quả xét nghiệm' });
    assert.equal(r.status, 200);
    let exp = dayPlus(7); if (new Date(exp + 'T00:00').getDay() === 0) exp = dayPlus(8);
    assert.equal(r.data.due_date, exp); assert.ok(r.data.suggested_slot.startsWith(exp));
    assert.equal((await doc.post('/api/reception/followups', { patient_id: p.id, doctor_id: doc.userId, visit_id: v.id, after_days: 7 })).status, 409, 'một lượt khám một tái khám qua API');
    assert.equal((await doc.post('/api/reception/followups', { patient_id: p.id })).status, 400);
    // tự đặt luôn
    r = await doc.post('/api/reception/followups', { patient_id: p.id, doctor_id: doc.userId, after_days: 14, auto_book: true });
    assert.ok(r.data.appointment.id);
    // mẫu chuỗi
    r = await doc.post('/api/reception/followups/series', { patient_id: p.id, doctor_id: doc.userId, template: 'pregnancy', start_date: dayPlus(0) });
    assert.equal(r.status, 200); assert.equal(r.data.items.length, 8);
    assert.equal((await doc.post('/api/reception/followups/series', { patient_id: p.id, template: 'xyz' })).status, 400);
    // quá hạn
    t.db.run("INSERT INTO followups(patient_id, due_date, source) VALUES (?, '2020-01-01', 'manual')", p.id);
    const lst = (await rec.get('/api/reception/followups')).data.find(x => x.due_date === '2020-01-01');
    assert.equal(lst.overdue, true); assert.equal(lst.lost, true);
    // nhắc (mock)
    const mgr = await t.login('manager');
    // Tắt khung yên tĩnh TRƯỚC khi tạo tin: tạo trong 21:00-07:00 thì giờ gửi bị dời sang sáng hôm sau (test không phụ thuộc giờ chạy)
    t.db.run("INSERT OR REPLACE INTO settings(key, value) VALUES ('reception.quiet_hours', '')");
    const g = await mgr.post('/api/reception/reminders/generate');
    assert.equal(g.status, 200);
    const dsp = await mgr.post('/api/reception/reminders/dispatch');
    assert.equal(dsp.data.mode, 'mock'); assert.ok(dsp.data.sent >= 1);
    assert.equal(t.db.get("SELECT COUNT(*) n FROM reminders WHERE status = 'queued'").n, 0);
  } finally { await t.stop(); }
});

test('reception: đặt lịch online (public) giới hạn và không lộ dữ liệu', async () => {
  const t = await start();
  try {
    const rec = await t.login('receptionist'), doc = await t.login('doctor');
    const pub = t.client();
    const victim = await mkPatient(rec, 'Nạn Nhân Bí Mật', { phone: '0905550001' });
    const day = workday(2);
    const ds = await pub.get('/api/public/booking/doctors');
    assert.equal(ds.status, 200); assert.ok(ds.data.some(d => d.id === doc.userId));
    assert.ok(!JSON.stringify(ds.data).includes('password'));
    const sl = await pub.get(`/api/public/booking/slots?doctor_id=${doc.userId}&date=${day}`);
    assert.ok(sl.data.slots.length > 0);
    const body = (i, phone = '0901112223') => ({ full_name: 'khách ' + i, phone, dob: '1995', doctor_id: doc.userId, start_at: `${day}T${pad(8 + i)}:00`, reason: 'Đau đầu', consent: true });
    // không đồng ý / thiếu thông tin
    assert.equal((await pub.post('/api/public/booking/book', { ...body(0), consent: false })).status, 400);
    assert.equal((await pub.post('/api/public/booking/book', { ...body(0), phone: '123' })).status, 400);
    assert.equal((await pub.post('/api/public/booking/book', { ...body(0), website: 'http://spam' })).status, 400, 'honeypot');
    // đặt 3 lịch ok, lần 4 bị từ chối
    const codes = [];
    for (let i = 0; i < 3; i++) { const r = await pub.post('/api/public/booking/book', body(i)); assert.equal(r.status, 200, JSON.stringify(r.data)); assert.equal(r.data.status, 'pending'); codes.push(r.data.code); }
    const r4 = await pub.post('/api/public/booking/book', body(3)); assert.equal(r4.status, 409); assert.match(r4.data.error, /tối đa 3/);
    // khung đã đầy: thông báo chung, không lộ ai đặt
    const full = await pub.post('/api/public/booking/book', body(0, '0907778889'));
    assert.equal(full.status, 409); assert.ok(!/khách|0901112223/.test(JSON.stringify(full.data)));
    // lịch xuất hiện cho lễ tân
    const list = await rec.get(`/api/reception/appointments?date=${day}`);
    assert.equal(list.data.filter(a => a.source === 'online').length, 3);
    // tra cứu: cần đúng mã + SĐT; sai thì cùng một thông báo 404
    const ok = await pub.post('/api/public/booking/lookup', { code: codes[0], phone: '0901112223' });
    assert.equal(ok.status, 200); assert.deepEqual(Object.keys(ok.data).sort(), ['code', 'doctor', 'start_at', 'status']);
    const bad1 = await pub.post('/api/public/booking/lookup', { code: codes[0], phone: '0909999999' });
    const bad2 = await pub.post('/api/public/booking/lookup', { code: 'ZZZZZZZZ', phone: '0901112223' });
    assert.equal(bad1.status, 404); assert.deepEqual(bad1.data, bad2.data);
    // người ngoài không hủy được lịch của người khác; chủ lịch hủy được
    assert.equal((await pub.post('/api/public/booking/cancel', { code: codes[0], phone: '0909999999' })).status, 404);
    assert.equal((await pub.post('/api/public/booking/cancel', { code: codes[0], phone: '0901112223' })).status, 200);
    assert.equal(t.db.get('SELECT status FROM appointments WHERE code = ?', codes[0]).status, 'cancelled');
    // không có API công khai nào lộ bệnh nhân
    for (const u of ['/api/reception/patients', '/api/reception/appointments', '/api/reception/queue']) assert.equal((await pub.get(u)).status, 401);
    assert.equal((await fetch(t.base + '/api/reception/patients', { method: 'POST', body: '{}' })).status, 403);
    // lịch online không cho đặt quá xa
    assert.equal((await pub.get(`/api/public/booking/slots?doctor_id=${doc.userId}&date=${dayPlus(400)}`)).status, 400);
    assert.ok(audits(t, 'online_booking').length >= 3);
  } finally { await t.stop(); }
});

test('reception: giới hạn tần suất đặt lịch online', async () => {
  const t = await start();
  try {
    const doc = await t.login('doctor'), pub = t.client();
    let limited = 0;
    for (let i = 0; i < 14; i++) {
      const r = await pub.post('/api/public/booking/book', { full_name: 'x', phone: '0900000000', dob: '1990', doctor_id: doc.userId, start_at: 'xx', consent: false });
      if (r.status === 429) limited++;
    }
    assert.ok(limited >= 1, 'phải bị giới hạn tần suất (429)');
  } finally { await t.stop(); }
});

test('reception: gộp hồ sơ trùng và hoàn tác', async () => {
  const t = await start();
  try {
    const rec = await t.login('receptionist'), mgr = await t.login('manager');
    const A = await mkPatient(rec, 'Lê Văn Gộp', { phone: '0911111111', allergy: 'Aspirin' });
    const B = await mkPatient(rec, 'Lê Văn Gộp', { phone: '0922222222', address: '12 Lý Thường Kiệt', allergy: 'Hải sản', confirm_new: true });
    const code = (await rec.get('/api/reception/patients/' + B.id)).data.patient.code;
    const vA = (await rec.post('/api/reception/visits', { patient_id: A.id, room: 'P1' })).data;
    const vB = (await rec.post('/api/reception/visits', { patient_id: B.id, room: 'P2' })).data;
    t.db.run("INSERT INTO followups(patient_id, due_date) VALUES (?, '2030-01-01')", B.id);
    // quét trùng cho quản lý
    const dup = await mgr.get('/api/reception/patients/duplicates');
    assert.equal(dup.status, 200);
    // (khác SĐT nên chưa trùng theo SĐT) tạo trùng SĐT để thấy trong quét
    t.db.run("UPDATE patients SET phone = '0911111111' WHERE id = ?", B.id);
    const dup2 = await mgr.get('/api/reception/patients/duplicates');
    assert.ok(dup2.data.some(x => x.score === 80));
    t.db.run("UPDATE patients SET phone = '0922222222' WHERE id = ?", B.id);
    // gộp
    assert.equal((await mgr.post('/api/reception/patients/merge', { primary_id: A.id, secondary_id: A.id })).status, 400);
    assert.equal((await mgr.post('/api/reception/patients/merge', { primary_id: A.id, secondary_id: B.id })).status, 400, 'T-7: thiếu lý do');
    const m = await mgr.post('/api/reception/patients/merge', { primary_id: A.id, secondary_id: B.id, reason: 'Trùng người', field_choices: { address: 'secondary' } });
    assert.equal(m.status, 200, JSON.stringify(m.data));
    assert.equal(t.db.get('SELECT COUNT(*) n FROM visits WHERE patient_id = ?', A.id).n, 2, 'toàn bộ lượt khám về hồ sơ chính');
    assert.equal(t.db.get('SELECT COUNT(*) n FROM visits WHERE patient_id = ?', B.id).n, 0);
    assert.equal(t.db.get('SELECT COUNT(*) n FROM followups WHERE patient_id = ?', A.id).n, 1);
    const pa = t.db.get('SELECT * FROM patients WHERE id = ?', A.id);
    assert.equal(pa.address, '12 Lý Thường Kiệt'); assert.match(pa.allergy, /Aspirin/); assert.match(pa.allergy, /Hải sản/, 'dị ứng được hợp nhất');
    assert.equal(t.db.get('SELECT merged_into m FROM patients WHERE id = ?', B.id).m, A.id);
    // tra mã cũ tự chuyển sang hồ sơ chính
    const old = await rec.get('/api/reception/patients/by-code/' + code);
    assert.equal(old.data.id, A.id); assert.equal(old.data.redirected_from, code);
    const s = await rec.get('/api/reception/patients?q=' + code);
    assert.deepEqual(s.data.map(x => x.id), [A.id]);
    assert.equal((await rec.get('/api/reception/patients/' + B.id)).data.merged_into, A.id);
    assert.equal((await rec.post('/api/reception/visits', { patient_id: B.id, room: 'P3' })).status, 409);
    assert.equal(audits(t, 'merge', A.id).length, 1);
    // trùng gộp lần hai
    assert.equal((await mgr.post('/api/reception/patients/merge', { primary_id: A.id, secondary_id: B.id, reason: 'x y z' })).status, 409);
    // hoàn tác
    const u = await mgr.post(`/api/reception/patients/merges/${m.data.merge_id}/undo`);
    assert.equal(u.status, 200);
    assert.equal(t.db.get('SELECT patient_id p FROM visits WHERE id = ?', vB.id).p, B.id);
    assert.equal(t.db.get('SELECT patient_id p FROM visits WHERE id = ?', vA.id).p, A.id);
    assert.equal(t.db.get('SELECT merged_into m FROM patients WHERE id = ?', B.id).m, null);
    const pa2 = t.db.get('SELECT * FROM patients WHERE id = ?', A.id);
    assert.equal(pa2.address, null); assert.equal(pa2.allergy, 'Aspirin');
    assert.equal(t.db.get('SELECT COUNT(*) n FROM followups WHERE patient_id = ?', B.id).n, 1);
    assert.equal(audits(t, 'merge_undo', A.id).length, 1);
    assert.equal((await mgr.post(`/api/reception/patients/merges/${m.data.merge_id}/undo`)).status, 409);
    // quá 30 ngày không hoàn tác
    const m2 = await mgr.post('/api/reception/patients/merge', { primary_id: A.id, secondary_id: B.id, reason: 'Gộp lại' });
    t.db.run("UPDATE patient_merges SET at = '2020-01-01 00:00:00' WHERE id = ?", m2.data.merge_id);
    assert.equal((await mgr.post(`/api/reception/patients/merges/${m2.data.merge_id}/undo`)).status, 409);
  } finally { await t.stop(); }
});

// ---------------------------------------------------------------- bản sửa theo docs/review.md
test('reception C-10: tin nhắc không chứa ghi chú/thông tin sức khỏe', async () => {
  const t = await start();
  try {
    const rec = await t.login('receptionist'), mgr = await t.login('manager'), doc = await t.login('doctor');
    const p = await mkPatient(rec, 'Nhắc An Toàn', { phone: '0905551111' });
    // Giờ hẹn = 3 giờ nữa, làm tròn lên 5 phút; ca làm việc đặt theo ĐÚNG ngày của giờ hẹn (chạy sau 21:00 thì giờ hẹn sang ngày hôm sau)
    let d = new Date(Math.ceil((Date.now() + 3 * 3600e3) / 300e3) * 300e3);
    if (d.getHours() === 23 && d.getMinutes() >= 50) d = new Date(d.getTime() + 15 * 60e3);   // khung 5 phút cuối ngày vượt 23:59
    t.db.run("INSERT OR REPLACE INTO settings(key, value) VALUES ('reception.quiet_hours', '')");
    await mgr.post('/api/reception/schedules', { doctor_id: doc.userId, weekday: d.getDay(), start_time: '00:00', end_time: '23:59', slot_min: 5 });
    const start_at = `${fmt(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
    const a = await rec.post('/api/reception/appointments', { patient_id: p.id, doctor_id: doc.userId, start_at, reason: 'Đái tháo đường', notes: 'Nhịn ăn, xét nghiệm HbA1c' });
    assert.equal(a.status, 200, JSON.stringify(a.data));
    await mgr.post('/api/reception/followups', { patient_id: p.id, doctor_id: doc.userId, after_days: 1, note: 'Tái khám đái tháo đường (HbA1c)' });
    await mgr.post('/api/reception/reminders/generate');
    const msgs = (await mgr.get('/api/reception/reminders')).data.map(x => x.message);
    assert.ok(msgs.length >= 2, JSON.stringify(msgs));
    for (const m of msgs) assert.ok(!/đái tháo|HbA1c|Nhịn ăn|xét nghiệm|Lưu ý:|Chuẩn bị:/i.test(m), 'tin chứa dữ liệu sức khỏe: ' + m);
    assert.ok(msgs.some(m => m.includes(a.data.code)), 'tin có mã lịch');
  } finally { await t.stop(); }
});

test('reception T-4: thu ngân chỉ đọc thông tin cơ bản, danh sách/tìm kiếm có audit', async () => {
  const t = await start();
  try {
    const rec = await t.login('receptionist'), cash = await t.login('cashier'), mgr = await t.login('manager'), doc = await t.login('doctor');
    const p = await mkPatient(rec, 'Thu Ngân Xem', { allergy: 'Penicillin', medical_history: 'Hen suyễn', address: '1 Phố Cổ' });
    assert.equal(t.db.get('SELECT medical_history FROM patients WHERE id = ?', p.id).medical_history, null, 'tiếp tân không nhập được tiền sử bệnh');
    t.db.run("UPDATE patients SET medical_history = 'Hen suyễn' WHERE id = ?", p.id);
    for (let i = 0; i < 14; i++) await mkPatient(rec, 'Danh Sách ' + 'ABCDEFGHIJKLMN'[i]);
    const d = await cash.get('/api/reception/patients/' + p.id);
    assert.equal(d.status, 200);
    assert.deepEqual(Object.keys(d.data), ['patient']);
    assert.deepEqual(Object.keys(d.data.patient).sort(), ['code', 'dob', 'full_name', 'gender', 'id']);
    assert.ok(!JSON.stringify(d.data).match(/Penicillin|Hen suyễn|Phố Cổ/));
    const bc = await cash.get('/api/reception/patients/by-code/' + p.code);
    assert.deepEqual(Object.keys(bc.data).sort(), ['code', 'dob', 'full_name', 'gender', 'id']);
    for (const c of [cash, rec, mgr]) {
      const l = await c.get('/api/reception/patients');
      assert.ok(l.data.length <= 10, 'không q: trả tối đa 10');
      assert.ok(l.data.every(x => x.allergy === undefined && x.insurance_no === undefined && x.phone === undefined));
    }
    const s = await cash.get('/api/reception/patients?q=' + encodeURIComponent('Thu Ngân'));
    assert.equal(s.data.length, 1); assert.equal(s.data[0].allergy, undefined); assert.equal(s.data[0].phone, undefined);
    assert.equal((await rec.get('/api/reception/patients?q=Penicillin')).status, 200);
    // quản lý (không lâm sàng) không thấy dị ứng/tiền sử; bác sĩ thì thấy
    const dm = await mgr.get('/api/reception/patients/' + p.id);
    assert.equal(dm.data.patient.allergy, undefined); assert.equal(dm.data.patient.medical_history, undefined);
    assert.equal((await doc.get('/api/reception/patients/' + p.id)).data.patient.allergy, 'Penicillin');
    // tiếp tân: ghi được dị ứng nhưng chỉ thấy cờ, không đọc lại nội dung/tiền sử; điều dưỡng thấy chi tiết
    const nurse = await t.login('nurse');
    const rd = await rec.get('/api/reception/patients/' + p.id);
    assert.equal(rd.data.patient.allergy, undefined); assert.equal(rd.data.patient.medical_history, undefined);
    assert.equal(rd.data.patient.has_allergy, true);
    assert.ok(!JSON.stringify(rd.data).match(/Penicillin|Hen suyễn/), 'tiếp tân không thấy nội dung dị ứng/tiền sử');
    assert.ok(rd.data.alerts.some(a => a.type === 'allergy'), 'vẫn có nhắc báo bác sĩ');
    const rs = await rec.get('/api/reception/patients?q=' + encodeURIComponent('Thu Ngân'));
    assert.equal(rs.data[0].allergy, undefined); assert.equal(rs.data[0].has_allergy, true);
    assert.ok(!JSON.stringify((await rec.get('/api/reception/patients/by-code/' + p.code)).data).match(/Penicillin|Hen suyễn/));
    assert.equal((await nurse.get('/api/reception/patients/' + p.id)).data.patient.allergy, 'Penicillin');
    // tiếp tân ghi thêm dị ứng: bổ sung, không ghi đè nội dung đã có
    assert.equal((await rec.put('/api/reception/patients/' + p.id, { allergy: 'Hải sản' })).status, 200);
    assert.equal(t.db.get('SELECT allergy FROM patients WHERE id = ?', p.id).allergy, 'Penicillin; Hải sản');
    assert.equal((await rec.put('/api/reception/patients/' + p.id, { medical_history: 'Ghi đè' })).status, 200);
    assert.equal(t.db.get('SELECT medical_history FROM patients WHERE id = ?', p.id).medical_history, 'Hen suyễn', 'tiếp tân không sửa tiền sử');
    // cảnh báo khi đăng ký khám không lộ tên thuốc
    const rv = await rec.post('/api/reception/visits', { patient_id: p.id, room: 'P1' });
    assert.ok(rv.data.warnings.some(w => /dị ứng/i.test(w))); assert.ok(!JSON.stringify(rv.data).match(/Penicillin|Hải sản/));
    // các API lịch/tái khám/chờ có SĐT, lý do: thu ngân bị chặn
    for (const u of ['/api/reception/appointments', '/api/reception/followups', '/api/reception/waitlist']) assert.equal((await cash.get(u)).status, 403, u);
    // audit tìm kiếm không ghi từ khóa
    const au = audits(t, 'search');
    assert.ok(au.length >= 2); assert.ok(au.every(x => !/Thu Ngân|Penicillin/.test(x.detail)));
    assert.ok(audits(t, 'list').length >= 3);
    assert.ok(audits(t, 'view', p.id).some(x => /basic/.test(x.detail || '')));
  } finally { await t.stop(); }
});

test('reception T-6: bỏ về cần lý do, bị chặn khi đã có bệnh án/đơn/chỉ định; lễ tân không đặt done', async () => {
  const t = await start();
  try {
    const rec = await t.login('receptionist'), doc = await t.login('doctor');
    const mk = async (name) => { const p = await mkPatient(rec, name); return (await rec.post('/api/reception/visits', { patient_id: p.id, doctor_id: doc.userId, room: 'L1' })).data; };
    const leave = (v, body) => rec.post(`/api/reception/queue/${v.id}/state`, { state: 'left', ...body });
    const v1 = await mk('Bỏ Về Một');
    assert.equal((await leave(v1, {})).status, 400, 'thiếu lý do');
    assert.equal((await leave(v1, { reason: 'ab' })).status, 400);
    assert.equal((await leave(v1, { reason: 'Bệnh nhân có việc gấp' })).status, 200);
    assert.equal(t.db.get('SELECT status FROM visits WHERE id = ?', v1.id).status, 'cancelled');
    assert.match(audits(t, 'queue_state', v1.id)[0].detail, /việc gấp/);
    // đã có bệnh án
    const v2 = await mk('Bỏ Về Hai'), pid2 = t.db.get('SELECT patient_id p FROM visits WHERE id = ?', v2.id).p;
    t.db.run('INSERT INTO clinical_encounters(visit_id, patient_id, doctor_id) VALUES (?,?,?)', v2.id, pid2, doc.userId);
    assert.equal((await leave(v2, { reason: 'Bỏ về giữa chừng' })).status, 409);
    // đã có đơn thuốc
    const v3 = await mk('Bỏ Về Ba'), pid3 = t.db.get('SELECT patient_id p FROM visits WHERE id = ?', v3.id).p;
    t.db.run("INSERT INTO prescriptions(code, visit_id, patient_id, doctor_id) VALUES ('RXL3', ?, ?, ?)", v3.id, pid3, doc.userId);
    assert.equal((await leave(v3, { reason: 'Bỏ về giữa chừng' })).status, 409);
    // đã có chỉ định dịch vụ
    const v4 = await mk('Bỏ Về Bốn'), pid4 = t.db.get('SELECT patient_id p FROM visits WHERE id = ?', v4.id).p;
    const svc = t.db.get('SELECT id, price FROM services LIMIT 1') || { id: t.db.run("INSERT INTO services(code, name, price) VALUES ('TSV','Dịch vụ thử',1000)").id, price: 1000 };
    t.db.run('INSERT INTO visit_services(visit_id, service_id, unit_price) VALUES (?,?,?)', v4.id, svc.id, svc.price);
    assert.equal((await leave(v4, { reason: 'Bỏ về giữa chừng' })).status, 409);
    assert.equal(t.db.get('SELECT status FROM visits WHERE id = ?', v4.id).status, 'waiting');
    // lễ tân không đặt done
    const v5 = await mk('Done Lễ Tân');
    await rec.post(`/api/reception/queue/${v5.id}/state`, { state: 'examining' });
    assert.equal((await rec.post(`/api/reception/queue/${v5.id}/state`, { state: 'done' })).status, 403);
    assert.equal(t.db.get('SELECT status FROM visits WHERE id = ?', v5.id).status, 'examining');
  } finally { await t.stop(); }
});

test('reception T-7: gộp bắt buộc lý do; hai hồ sơ đều có bệnh án cần bác sĩ khác xác nhận', async () => {
  const t = await start();
  try {
    const rec = await t.login('receptionist'), mgr = await t.login('manager'), doc = await t.login('doctor'), nurse = await t.login('nurse');
    const A = await mkPatient(rec, 'Gộp Bệnh Án', { phone: '0911000001' });
    const B = await mkPatient(rec, 'Gộp Bệnh Án', { phone: '0911000002', confirm_new: true });
    assert.equal((await mgr.post('/api/reception/patients/merge', { primary_id: A.id, secondary_id: B.id })).status, 400, 'thiếu lý do');
    for (const P of [A, B]) {
      const v = (await rec.post('/api/reception/visits', { patient_id: P.id, doctor_id: doc.userId, room: 'M' + P.id })).data;
      t.db.run('INSERT INTO clinical_encounters(visit_id, patient_id, doctor_id) VALUES (?,?,?)', v.id, P.id, doc.userId);
    }
    const body = { primary_id: A.id, secondary_id: B.id, reason: 'Cùng một người' };
    assert.equal((await mgr.post('/api/reception/patients/merge', body)).status, 409, 'chưa có xác nhận bác sĩ');
    assert.equal((await nurse.post('/api/reception/patients/merge/approve', body)).status, 403, 'không phải bác sĩ');
    assert.equal((await doc.post('/api/reception/patients/merge/approve', { primary_id: A.id, secondary_id: B.id })).status, 400, 'xác nhận cần lý do');
    const ap = await doc.post('/api/reception/patients/merge/approve', body);
    assert.equal(ap.status, 200, JSON.stringify(ap.data));
    // người gộp trùng người xác nhận (admin = chính người đã xác nhận) bị từ chối
    const own = await t.admin.post('/api/reception/patients/merge/approve', body);
    assert.equal(own.status, 403, 'admin không có vai trò bác sĩ');
    const m = await mgr.post('/api/reception/patients/merge', body);
    assert.equal(m.status, 200, JSON.stringify(m.data));
    const row = t.db.get('SELECT reason, approved_by FROM patient_merges WHERE id = ?', m.data.merge_id);
    assert.equal(row.reason, 'Cùng một người'); assert.equal(row.approved_by, doc.userId);
    assert.ok(t.db.get('SELECT used_at FROM patient_merge_approvals WHERE id = ?', ap.data.approval_id).used_at);
    assert.equal(audits(t, 'merge_approve').length, 1);
    // một xác nhận chỉ dùng một lần
    await mgr.post(`/api/reception/patients/merges/${m.data.merge_id}/undo`);
    assert.equal((await mgr.post('/api/reception/patients/merge', body)).status, 409);
    // chỉ một bên có bệnh án: không cần xác nhận thứ hai
    const C = await mkPatient(rec, 'Gộp Một Bên', { phone: '0911000003' });
    const D = await mkPatient(rec, 'Gộp Một Bên', { phone: '0911000004', confirm_new: true });
    assert.equal((await mgr.post('/api/reception/patients/merge', { primary_id: C.id, secondary_id: D.id, reason: 'Trùng' })).status, 200);
  } finally { await t.stop(); }
});

test('reception T-8: đồng ý có phiên bản khi đặt online, chuyển sang patient_consents', async () => {
  const t = await start();
  try {
    const rec = await t.login('receptionist'), mgr = await t.login('manager'), doc = await t.login('doctor'), pub = t.client();
    await mgr.post('/api/reception/schedules', { doctor_id: doc.userId, weekday: new Date(workday(2) + 'T12:00').getDay(), start_time: '08:00', end_time: '17:00', slot_min: 15 });
    const cs = await pub.get('/api/public/booking/consent');
    assert.equal(cs.status, 200); assert.equal(cs.data.version, '1.0'); assert.ok(cs.data.text.length > 50);
    const day = workday(2);
    const body = { full_name: 'khách đồng ý', phone: '0906660001', dob: '1992', doctor_id: doc.userId, start_at: `${day}T09:00`, consent: true };
    assert.equal((await pub.post('/api/public/booking/book', { ...body, consent_version: '0.1' })).status, 409, 'phiên bản cũ');
    const r = await pub.post('/api/public/booking/book', { ...body, consent_version: cs.data.version });
    assert.equal(r.status, 200, JSON.stringify(r.data));
    const ap = t.db.get('SELECT * FROM appointments WHERE code = ?', r.data.code);
    assert.equal(ap.consent_version, '1.0'); assert.ok(ap.consent_at);
    // staff không giả mạo được consent_version
    const p0 = await mkPatient(rec, 'Staff Đặt');
    const sa = await rec.post('/api/reception/appointments', { patient_id: p0.id, doctor_id: doc.userId, start_at: `${day}T10:00`, consent_version: '9.9' });
    assert.equal(t.db.get('SELECT consent_version v FROM appointments WHERE id = ?', sa.data.id).v, null);
    // chuyển đồng ý khi gắn hồ sơ lúc check-in
    const p = await mkPatient(rec, 'Khách Đồng Ý');
    const today = fmt(new Date());
    t.db.run("UPDATE appointments SET start_at = ?, end_at = ? WHERE id = ?", `${today}T23:50`, `${today}T23:59`, ap.id);
    t.db.run('UPDATE patients SET consent_at = NULL, consent_version = NULL WHERE id = ?', p.id);
    t.db.run('DELETE FROM patient_consents WHERE patient_id = ?', p.id);
    const ci = await rec.post(`/api/reception/appointments/${ap.id}/checkin`, { patient_id: p.id, room: 'T8' });
    assert.equal(ci.status, 200, JSON.stringify(ci.data));
    const pc = t.db.all("SELECT * FROM patient_consents WHERE patient_id = ? AND kind = 'data_processing'", p.id);
    assert.equal(pc.length, 1); assert.equal(pc[0].version, '1.0'); assert.match(pc[0].note, new RegExp(r.data.code));
    assert.equal(t.db.get('SELECT consent_version v FROM patients WHERE id = ?', p.id).v, '1.0');
  } finally { await t.stop(); }
});

test('reception TH-5: giới hạn độ dài trường, trang đặt lịch hiển thị đồng ý', async () => {
  const t = await start();
  try {
    const rec = await t.login('receptionist'), doc = await t.login('doctor'), pub = t.client();
    const long = 'a'.repeat(500);
    const r = await pub.post('/api/public/booking/book', { full_name: long, phone: '0906660002', dob: '1990', doctor_id: doc.userId, start_at: `${workday(2)}T09:00`, consent: true });
    assert.equal(r.status, 400); assert.match(r.data.error, /quá dài/);
    assert.equal((await pub.post('/api/public/booking/book', { full_name: 'ok', phone: '0906660002', dob: '1990', reason: long, doctor_id: doc.userId, start_at: `${workday(2)}T09:00`, consent: true })).status, 400);
    assert.equal((await rec.post('/api/reception/patients', { full_name: long, dob: '1990', gender: 'male', phone: '0912345670', consent: true })).status, 400);
    // HTML do Vite dựng không còn form: kiểm tra mã nguồn React của trang đặt lịch có ô consent_version
    const src = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'web', 'src', 'standalone', 'booking', 'Booking.jsx'), 'utf8');
    assert.match(src, /id="cver"/); assert.match(src, /name="consent_version"/);
  } finally { await t.stop(); }
});

test('reception TH-1: GET /followups không ghi dữ liệu', async () => {
  const t = await start();
  try {
    const rec = await t.login('receptionist'), doc = await t.login('doctor');
    const p = await mkPatient(rec, 'Tái Khám Đọc');
    const v = (await rec.post('/api/reception/visits', { patient_id: p.id, doctor_id: doc.userId, room: 'F1' })).data;
    t.db.run("INSERT INTO prescriptions(code, visit_id, patient_id, doctor_id, followup_date) VALUES ('RXF', ?, ?, ?, ?)", v.id, p.id, doc.userId, dayPlus(5));
    t.db.run("UPDATE visits SET status = 'done' WHERE id = ?", v.id);
    const before = t.db.get('SELECT COUNT(*) n FROM audit_log').n;
    assert.equal((await rec.get('/api/reception/followups')).data.length, 0);
    assert.equal(t.db.get('SELECT COUNT(*) n FROM followups').n, 0);
    assert.equal((await rec.post('/api/reception/followups/sync')).data.created, 1);
    assert.equal((await rec.get('/api/reception/followups')).data.length, 1);
    assert.ok(t.db.get('SELECT COUNT(*) n FROM audit_log').n > before, 'sync có audit');
  } finally { await t.stop(); }
});
test('reception TD-01: ảnh chân dung webcam, kiểm tra định dạng/dung lượng, có audit, thu ngân không truy cập', async () => {
  const t = await start();
  try {
    const rec = await t.login('receptionist'), cash = await t.login('cashier');
    const p = await mkPatient(rec, 'Ảnh Mẫu');
    const png = 'data:image/png;base64,iVBORw0KGgo=';
    assert.equal((await rec.get(`/api/reception/patients/${p.id}/photo`)).data.data_url, null);
    assert.equal((await rec.put(`/api/reception/patients/${p.id}/photo`, { data_url: png })).status, 200);
    assert.equal((await rec.get(`/api/reception/patients/${p.id}/photo`)).data.data_url, png);
    const bad = await rec.put(`/api/reception/patients/${p.id}/photo`, { data_url: 'data:text/html;base64,PGI+' });
    assert.equal(bad.status, 400); assert.equal(bad.data.field, 'data_url');
    assert.equal((await rec.put(`/api/reception/patients/${p.id}/photo`, { data_url: 'data:image/jpeg;base64,' + 'A'.repeat(400001) })).status, 400);
    assert.equal((await cash.get(`/api/reception/patients/${p.id}/photo`)).status, 403);
    assert.equal((await cash.put(`/api/reception/patients/${p.id}/photo`, { data_url: png })).status, 403);
    assert.equal((await t.admin.get(`/api/reception/patients/${p.id}/photo`)).status, 403);
    assert.ok(audits(t, 'update_photo', p.id).length === 1 && audits(t, 'view_photo', p.id).length >= 1);
  } finally { await t.stop(); }
});
test('reception TD-19: nhắc 24h + 2h, khung yên tĩnh, trả lời 1/2, thử lại và đổi sang SMS', async () => {
  const t = await start();
  try {
    const rec = await t.login('receptionist'), mgr = await t.login('manager'), doc = await t.login('doctor');
    const p = await mkPatient(rec, 'Nhắc Hai Lần', { phone: '0905552222' });
    const day = workday(1);
    await mgr.post('/api/reception/schedules', { doctor_id: doc.userId, weekday: new Date(day + 'T12:00').getDay(), start_time: '00:00', end_time: '23:59', slot_min: 5 });
    const mk = async (hhmm) => { const r = await rec.post('/api/reception/appointments', { patient_id: p.id, doctor_id: doc.userId, start_at: `${day}T${hhmm}`, reason: 'x' }); assert.equal(r.status, 200, JSON.stringify(r.data)); return r.data; };
    const a1 = await mk('09:00'), a2 = await mk('06:00');   // 06:00: mốc 2h trước (04:00) và 24h trước (06:00 hôm trước) rơi vào khung yên tĩnh
    t.db.run("UPDATE appointments SET start_at = ? WHERE id = ?", `${fmt(new Date(Date.now() + 30 * 3600e3))}T09:00`, a1.id);
    await mgr.post('/api/reception/reminders/generate');
    const rows = (await mgr.get('/api/reception/reminders')).data.filter(x => x.ref_id === a1.id && x.kind.startsWith('appointment'));
    assert.deepEqual(rows.map(x => x.kind).sort(), ['appointment', 'appointment_2h']);
    assert.ok(rows.every(x => x.send_after.slice(11, 16) >= '07:00' && x.send_after.slice(11, 16) < '21:00'), JSON.stringify(rows.map(x => x.send_after)));
    assert.equal(rows.find(x => x.kind === 'appointment_2h').send_after.slice(11), '07:00');
    // khung yên tĩnh: đang trong khung thì không gửi gì
    t.db.run("INSERT OR REPLACE INTO settings(key, value) VALUES ('reception.quiet_hours', '00:00-23:59')");
    const q1 = await mgr.post('/api/reception/reminders/dispatch'); assert.equal(q1.data.quiet_hours, true); assert.equal(q1.data.sent, 0);
    t.db.run("INSERT OR REPLACE INTO settings(key, value) VALUES ('reception.quiet_hours', '')");
    const r2h = rows.find(x => x.kind === 'appointment_2h');
    t.db.run("UPDATE reminders SET send_after = '2999-01-01T00:00' WHERE ref_id = ? AND kind = 'appointment'", a1.id);   // chỉ thử nghiệm lỗi gửi trên tin 2h
    // lỗi gửi: đổi Zalo sang SMS, thử lại, đủ 3 lần thì failed
    const ad = require('../modules/reception')._internal.adapters, orig = ad.notifier.send;
    ad.notifier.send = () => ({ ok: false, mode: 'mock' });
    try {
      t.db.run("UPDATE reminders SET send_after = '2000-01-01T00:00' WHERE id = ?", r2h.id);
      for (let i = 1; i <= 3; i++) {
        const d = await mgr.post('/api/reception/reminders/dispatch');
        assert.equal(d.status, 200); assert.equal(d.data.sent, 0);
        const m = t.db.get('SELECT * FROM reminders WHERE id = ?', r2h.id);
        assert.equal(m.attempts, i); assert.equal(m.channel, 'sms'); assert.equal(m.status, i < 3 ? 'queued' : 'failed');
      }
    } finally { ad.notifier.send = orig; }
    // trả lời 1 = xác nhận, 2 = huỷ
    const rem = t.db.get("SELECT id FROM reminders WHERE kind = 'appointment' AND ref_id = ?", a1.id).id;
    assert.equal((await rec.post(`/api/reception/reminders/${rem}/reply`, { answer: '9' })).status, 400);
    assert.equal((await rec.post(`/api/reception/reminders/${rem}/reply`, { answer: '1' })).data.status, 'confirmed');
    assert.equal(t.db.get('SELECT status FROM appointments WHERE id = ?', a1.id).status, 'confirmed');
    assert.equal((await rec.post(`/api/reception/reminders/${rem}/reply`, { answer: '2' })).data.status, 'cancelled');
    assert.equal(t.db.get('SELECT status FROM appointments WHERE id = ?', a1.id).status, 'cancelled');
    assert.equal((await rec.post(`/api/reception/reminders/${rem}/reply`, { answer: '1' })).status, 409);
    // lịch đã huỷ thì tin chưa gửi bị bỏ qua
    const d2 = await mgr.post('/api/reception/reminders/dispatch');
    assert.equal(t.db.get("SELECT status FROM reminders WHERE kind = 'appointment' AND ref_id = ?", a1.id).status, 'skipped'); assert.ok(d2.data.skipped >= 1);
    assert.equal((await mgr.post(`/api/reception/reminders/${rem}/reply`, { answer: '1' })).status, 409);
    assert.ok(audits(t, 'cancel_by_reply', a1.id).length === 1);
    const k2 = t.db.all("SELECT kind, send_after FROM reminders WHERE ref_id = ? AND kind LIKE 'appointment%'", a2.id);
    assert.deepEqual(k2.map(x => x.kind), ['appointment'], 'lịch 06:00: mốc 2h (04:00) dời sang 07:00 đã quá giờ hẹn nên bỏ');
    assert.equal(k2[0].send_after.slice(11), '07:00', 'mốc 24h (06:00) rơi vào khung yên tĩnh nên dời sang 07:00');
  } finally { await t.stop(); }
});

// ======================================================================
// Đợt 2: QR, CCCD, kiosk, TV, theo dõi, bỏ hẹn, báo cáo, nhập/xuất, phòng/thiết bị, khu vực
const nowL = () => { const d = new Date(); return `${fmt(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`; };
// đưa lịch hẹn về hôm nay (API không cho đặt trong quá khứ/giờ nghỉ)
const moveToday = (t, id, hhmm = '09:00') => t.db.run('UPDATE appointments SET start_at = ?, end_at = ? WHERE id = ?', `${fmt(new Date())}T${hhmm}`, `${fmt(new Date())}T${hhmm}`.replace(/:\d\d$/, ':15'), id);

test('reception TD-02/10/11/03: QR phiếu + lịch hẹn, check-in bằng QR, đọc QR CCCD', async () => {
  const t = await start();
  try {
    const rec = await t.login('receptionist'), doc = await t.login('doctor');
    const p = await mkPatient(rec, 'Trần Thị Mã QR');
    const qr = await rec.get(`/api/reception/patients/${p.id}/qr`);
    assert.equal(qr.data.text, 'BN:' + p.code); assert.match(qr.data.svg, /^<svg/);
    const v = await rec.post('/api/reception/visits', { patient_id: p.id, room: 'P1', origin: 'http://192.168.1.5:3000' });
    assert.match(v.data.qr_svg, /^<svg/); assert.match(v.data.qr_url, /^http:\/\/192\.168\.1\.5:3000\/modules\/queue_track\.html\?t=/);
    const day = workday(2);
    const a = (await rec.post('/api/reception/appointments', { patient_id: p.id, doctor_id: doc.userId, start_at: `${day}T09:00` })).data;
    const view = (await rec.get('/api/reception/appointments/' + a.id)).data; assert.equal(view.qr_text, 'APPT:' + a.code);
    assert.match((await rec.get(`/api/reception/appointments/${a.id}/qr`)).data.svg, /^<svg/);
    // quét: lịch hẹn, bệnh nhân, lượt khám
    assert.equal((await rec.post('/api/reception/scan', { text: 'APPT:' + a.code })).data.type, 'appointment');
    assert.equal((await rec.post('/api/reception/scan', { text: 'BN:' + p.code })).data.patient.id, p.id);
    assert.equal((await rec.post('/api/reception/scan', { text: v.data.qr_url })).data.type, 'visit');
    assert.equal((await rec.post('/api/reception/scan', { text: 'xxxx' })).status, 404);
    // check-in bằng QR (đưa lịch về hôm nay)
    moveToday(t, a.id, nowL().slice(11, 16));
    const ci = await rec.post('/api/reception/checkin', { text: 'APPT:' + a.code, room: 'P2' });
    assert.equal(ci.status, 200, JSON.stringify(ci.data)); assert.ok(ci.data.display_no);
    assert.equal((await rec.get('/api/reception/appointments/' + a.id)).data.status, 'arrived');
    assert.equal((await rec.post('/api/reception/checkin', { text: 'APPT:' + a.code })).status, 409);
    assert.ok(audits(t, 'checkin', a.id).some(x => /qr/.test(x.detail)));
    // CCCD gắn chip
    const good = '001090012345|123456789|Nguyễn Văn An|20051990|Nam|Hà Nội|10012022';
    let r = await rec.post('/api/reception/cccd/parse', { text: good });
    assert.equal(r.data.ok, true, JSON.stringify(r.data));
    assert.deepEqual([r.data.fields.id_number, r.data.fields.full_name, r.data.fields.dob, r.data.fields.gender, r.data.fields.id_issued_date], ['001090012345', 'Nguyễn Văn An', '1990-05-20', 'male', '2022-01-10']);
    for (const bad of ['00109001234|123456789|An|20051990|Nam|HN|10012022', '001090012345||An|31021990|Nam|HN|10012022', '001090012345||An|20051990|Nam|HN|10012080', '999090012345||An|20051990|Nam|HN|10012022', 'abc'])
      assert.equal((await rec.post('/api/reception/cccd/parse', { text: bad })).data.ok, false, bad);
    // giới tính lệch -> cảnh báo; trùng số -> cảnh báo
    r = await rec.post('/api/reception/cccd/parse', { text: '001190012345||An|20051990|Nam|HN|10012022' }); assert.ok(r.data.warnings.length);
    await mkPatient(rec, 'Có CCCD', { id_number: '001090012345', id_type: 'cccd', dob: '1990-05-20', gender: 'male' });
    r = await rec.post('/api/reception/cccd/parse', { text: good }); assert.ok(r.data.existing && /đã có/.test(r.data.duplicate_warning));
    assert.equal((await t.login('cashier').then(c => c.post('/api/reception/cccd/parse', { text: good }))).status, 403);
  } finally { await t.stop(); }
});

test('reception TD-26: theo dõi số qua QR, báo đúng một lần khi còn 3 người, hết hạn cuối ngày', async () => {
  const t = await start();
  try {
    const rec = await t.login('receptionist'), nurse = await t.login('nurse');
    const vs = [];
    for (let i = 0; i < 6; i++) { const p = await mkPatient(rec, 'Theo Dõi ' + 'ABCDEF'[i]); vs.push((await rec.post('/api/reception/visits', { patient_id: p.id, room: 'P1' })).data); }
    const tk = (v) => new URL(v.track_path, 'http://x').searchParams.get('t');
    const pub = t.client();
    let r = await pub.get('/api/public/track/' + tk(vs[5]));
    assert.equal(r.status, 200); assert.equal(r.data.ahead, 5); assert.equal(r.data.display_no, vs[5].display_no); assert.ok(!JSON.stringify(r.data).match(/Theo Dõi/));
    assert.equal(t.db.all("SELECT * FROM reminders WHERE kind = 'queue_ahead' AND ref_id = ?", vs[5].id).length, 0);
    const notes = () => t.db.all("SELECT * FROM reminders WHERE kind = 'queue_ahead' AND ref_id = ?", vs[5].id);
    await nurse.post('/api/reception/queue/call-next', { room: 'P1' });
    assert.equal(notes().length, 0, 'còn 4 người đứng trước: chưa báo');
    await nurse.post('/api/reception/queue/call-next', { room: 'P1' });
    assert.equal(notes().length, 1, 'còn 3 người đứng trước: báo');
    assert.equal(notes()[0].status, 'sent'); assert.ok(!/Theo Dõi/.test(notes()[0].message));
    await nurse.post('/api/reception/queue/call-next', { room: 'P1' }); await pub.get('/api/public/track/' + tk(vs[5]));
    assert.equal(notes().length, 1, 'chỉ báo đúng một lần');
    r = await pub.get('/api/public/track/' + tk(vs[5])); assert.equal(r.data.ahead, 2); assert.equal(r.data.status, 'waiting');
    assert.equal((await pub.get('/api/public/track/khongcotoken123')).status, 404);
    t.db.run("UPDATE reception_track SET day = '2020-01-01' WHERE visit_id = ?", vs[5].id);
    assert.equal((await pub.get('/api/public/track/' + tk(vs[5]))).status, 410, 'hết hạn cuối ngày');
  } finally { await t.stop(); }
});
test('reception TD-13/25: kiosk lấy số bằng CCCD, biểu mẫu rút gọn, báo hết giấy; màn hình TV riêng tư', async () => {
  const t = await start();
  try {
    const rec = await t.login('receptionist'), mgr = await t.login('manager'), nurse = await t.login('nurse');
    const p = await mkPatient(rec, 'Lê Văn Kiosk', { id_number: '001090012345', id_type: 'cccd', dob: '1990-05-20', gender: 'male' });
    const pub = t.client();
    assert.equal((await rec.post('/api/reception/kiosks', { name: 'Sảnh' })).status, 403, 'tiếp tân không tạo kiosk');
    const k = (await mgr.post('/api/reception/kiosks', { name: 'Kiosk sảnh' })).data; assert.ok(k.token);
    assert.equal((await pub.get('/api/public/kiosk/config?k=Kxxxxxxxxxxxxxxxxxxxxxxxxxxx')).status, 403);
    assert.equal((await pub.post('/api/public/kiosk/identify', { id_number: '001090012345' })).status, 403, 'không có mã kiosk');
    const cfg = await pub.get('/api/public/kiosk/config?k=' + k.token); assert.equal(cfg.status, 200);
    await mgr.post('/api/reception/rooms', { code: 'P1', name: 'Phòng 1' });
    let idr = await pub.post('/api/public/kiosk/identify', { k: k.token, id_number: '001090012345' });
    assert.equal(idr.data.found, true); assert.equal(idr.data.candidates[0].name_masked, 'Lê V. K.');
    assert.ok(!JSON.stringify(idr.data).includes('Kiosk') && !JSON.stringify(idr.data).includes('0901'), 'không lộ tên đầy đủ/SĐT');
    let tk = await pub.post('/api/public/kiosk/ticket', { k: k.token, session: idr.data.session, room: 'P1' });
    assert.equal(tk.status, 200, JSON.stringify(tk.data)); assert.match(tk.data.display_no, /^[A-Z]\d{3}$/); assert.match(tk.data.qr_svg, /^<svg/);
    assert.ok(!JSON.stringify(tk.data).includes('Kiosk'));
    assert.equal(t.db.get('SELECT source FROM reception_visit_meta ORDER BY visit_id DESC').source, 'kiosk');
    assert.equal((await pub.post('/api/public/kiosk/ticket', { k: k.token, session: idr.data.session, room: 'P1' })).status, 401, 'phiên dùng một lần');
    idr = await pub.post('/api/public/kiosk/identify', { k: k.token, id_number: '001090012345' });
    assert.equal((await pub.post('/api/public/kiosk/ticket', { k: k.token, session: idr.data.session, room: 'P1' })).data.duplicate, true);
    // không có hồ sơ
    assert.equal((await pub.post('/api/public/kiosk/identify', { k: k.token, phone: '0911111111' })).data.found, false);
    const reg = await pub.post('/api/public/kiosk/register', { k: k.token, full_name: 'Phạm Mới', dob: '1985', gender: 'female', phone: '0911111111', consent: true });
    assert.equal(reg.data.created, true, JSON.stringify(reg.data));
    assert.equal((await pub.post('/api/public/kiosk/register', { k: k.token, full_name: 'Phạm Mới', dob: '1985', gender: 'female', phone: '0911111111' })).status, 400, 'thiếu đồng ý');
    const dup = await pub.post('/api/public/kiosk/register', { k: k.token, full_name: 'Phạm Mới', dob: '1985', gender: 'female', phone: '0911111111', consent: true });
    assert.equal(dup.data.desk, true, 'nghi trùng -> ra quầy');
    // hết giấy -> cảnh báo ở trang quản trị
    assert.equal((await pub.post('/api/public/kiosk/report', { k: k.token, kind: 'paper_out' })).status, 200);
    await pub.post('/api/public/kiosk/report', { k: k.token, kind: 'paper_out' });
    const al = (await mgr.get('/api/reception/kiosk-alerts?open=1')).data; assert.equal(al.length, 1); assert.equal(al[0].kind, 'paper_out');
    assert.equal((await mgr.get('/api/reception/kiosks')).data[0].paper_status, 'out');
    await mgr.post(`/api/reception/kiosk-alerts/${al[0].id}/resolve`);
    assert.equal((await mgr.get('/api/reception/kiosks')).data[0].paper_status, 'ok');
    // tắt kiosk
    await mgr.put('/api/reception/kiosks/' + k.id, { active: false });
    assert.equal((await pub.get('/api/public/kiosk/config?k=' + k.token)).status, 403, 'kiosk đã tắt');
    // màn hình TV
    await nurse.post('/api/reception/queue/call-next', { room: 'P1' });
    let tv = await pub.get('/api/public/reception/display');
    assert.equal(tv.status, 200); assert.ok(tv.data.calling.length >= 1); assert.ok(!JSON.stringify(tv.data).match(/Lê|Kiosk|Phạm/), 'mặc định chỉ số, không tên');
    assert.ok(tv.data.latest_call.id);
    await mgr.post('/api/reception/tv-layouts', { code: 'SANH', name: 'Sảnh', rooms: ['P1'], privacy: 'initials', marquee: 'Chào mừng', video_url: '/media/a.mp4' });
    assert.equal((await mgr.post('/api/reception/tv-layouts', { code: 'BAD', name: 'x', video_url: 'http://evil/x.mp4' })).status, 400);
    tv = await pub.get('/api/public/reception/display?layout=SANH');
    assert.equal(tv.data.layout.marquee, 'Chào mừng'); assert.equal(tv.data.calling[0].name, 'Lê V. K.'); assert.ok(!JSON.stringify(tv.data).includes('Lê Văn'));
    assert.equal((await pub.get('/api/public/reception/display?layout=NOPE')).status, 404);
  } finally { await t.stop(); }
});

test('reception TD-22/27: vắng cuối ngày, gọi lại, cờ 3 lần, bệnh nặng lên đầu, báo cáo + Excel', async () => {
  const t = await start();
  try {
    const rec = await t.login('receptionist'), mgr = await t.login('manager'), doc = await t.login('doctor');
    const p = await mkPatient(rec, 'Vắng Liên Tiếp'), p2 = await mkPatient(rec, 'Bệnh Nặng');
    const ids = [];
    for (let i = 0; i < 3; i++) {
      const day = workday(2 + i * 3);
      const a = (await rec.post('/api/reception/appointments', { patient_id: p.id, doctor_id: doc.userId, start_at: `${day}T09:00` })).data;
      t.db.run("UPDATE appointments SET start_at = ?, end_at = ?, status = 'confirmed' WHERE id = ?", `${dayPlus(-3 + i)}T09:00`, `${dayPlus(-3 + i)}T09:15`, a.id); ids.push(a.id);
    }
    const a2 = (await rec.post('/api/reception/appointments', { patient_id: p2.id, doctor_id: doc.userId, start_at: `${workday(2)}T10:00` })).data;
    t.db.run('UPDATE appointments SET start_at = ?, end_at = ? WHERE id = ?', `${dayPlus(-1)}T10:00`, `${dayPlus(-1)}T10:15`, a2.id);
    assert.equal((await mgr.post('/api/reception/noshow/sweep', {})).data.changed, 4);
    assert.equal(t.db.get('SELECT status FROM appointments WHERE id = ?', ids[0]).status, 'no_show');
    // hôm nay: trước 23:59 chưa chuyển, từ 23:59 chuyển
    const a3 = (await rec.post('/api/reception/appointments', { patient_id: p2.id, doctor_id: doc.userId, start_at: `${workday(2)}T11:00` })).data;
    // 00:00 hôm nay: luôn đã qua giờ hẹn (thống kê bỏ hẹn chỉ tính lịch có start_at < bây giờ; 11:00 thì chạy trước 11 giờ sáng sẽ thiếu)
    t.db.run('UPDATE appointments SET start_at = ?, end_at = ? WHERE id = ?', `${fmt(new Date())}T00:00`, `${fmt(new Date())}T00:15`, a3.id);
    assert.equal((await mgr.post('/api/reception/noshow/sweep', { as_of: `${fmt(new Date())}T23:58` })).data.changed, 0);
    assert.equal((await mgr.post('/api/reception/noshow/sweep', { as_of: `${fmt(new Date())}T23:59` })).data.changed, 1);
    // cờ: 3 lần liên tiếp -> đặt lịch mới báo cờ
    const nb = await rec.post('/api/reception/appointments', { patient_id: p.id, doctor_id: doc.userId, start_at: `${workday(12)}T09:00` });
    assert.equal(nb.data.flag, 'phone_confirm_required'); assert.equal(nb.data.consecutive_no_shows, 3);
    // bệnh nặng: đơn thuốc ICD ung thư của p2 -> lên đầu danh sách gọi lại
    const v2 = (await rec.post('/api/reception/visits', { patient_id: p2.id, room: 'P1', force: true })).data;
    t.db.run("INSERT INTO prescriptions(code, visit_id, patient_id, doctor_id, diagnosis_icd) VALUES ('RX1', ?, ?, ?, 'C34.9')", v2.id, p2.id, doc.userId);
    let rl = (await rec.get('/api/reception/recall-list')).data;
    assert.equal(rl.items[0].patient_id, p2.id); assert.equal(rl.items[0].severe, true);
    const flagged = rl.items.find(x => x.patient_id === p.id); assert.equal(flagged.flag, 'phone_confirm_required');
    // kết quả cuộc gọi
    assert.equal((await rec.post('/api/reception/callbacks', { appointment_id: ids[2], result: 'bad' })).status, 400);
    assert.equal((await rec.post('/api/reception/callbacks', { appointment_id: ids[2], result: 'no_answer', note: 'Máy bận' })).status, 200);
    rl = (await rec.get('/api/reception/recall-list')).data;
    const it = rl.items.find(x => x.ref_id === ids[2]); assert.equal(it.last_result, 'no_answer'); assert.equal(it.attempts, 1);
    await rec.post('/api/reception/callbacks', { appointment_id: ids[2], result: 'rescheduled' });
    assert.ok(!(await rec.get('/api/reception/recall-list')).data.items.some(x => x.ref_id === ids[2] && x.kind === 'noshow'), 'đã hẹn lại thì rời danh sách');
    assert.equal((await rec.post('/api/reception/callbacks', { appointment_id: nb.data.id, result: 'refused' })).status, 409, 'chỉ lịch đã vắng');
    assert.ok(audits(t, 'callback').length >= 2);
    // thống kê bỏ hẹn theo bác sĩ + Excel
    const st = (await mgr.get(`/api/reception/noshow-stats?from=${dayPlus(-10)}&to=${dayPlus(0)}`)).data;
    assert.equal(st.no_show, 5); assert.ok(st.by_doctor[0].rate > 0); assert.ok(st.flagged.some(x => x.id === p.id));
    const xs = await mgr.get(`/api/reception/noshow-stats?from=${dayPlus(-10)}&to=${dayPlus(0)}&format=xlsx`); assert.equal(xs.status, 200); assert.ok(String(xs.data).startsWith('PK'), 'tệp .xlsx (zip)');
    // báo cáo: đăng ký theo nguồn, bệnh nhân mới/cũ
    const rep = (await mgr.get(`/api/reception/report?from=${dayPlus(-1)}&to=${dayPlus(0)}`)).data;
    assert.equal(rep.registrations.total, 1); assert.equal(rep.registrations.by_source.counter, 1); assert.equal(rep.patients.new, 1);
    assert.ok(rep.schedule_fill.length >= 1);
    assert.equal((await mgr.get(`/api/reception/report?from=${dayPlus(-1)}&to=${dayPlus(0)}&format=xlsx`)).status, 200);
    assert.equal((await rec.get('/api/reception/report')).status, 403);
    assert.equal((await mgr.get('/api/reception/report?from=2020-01-01&to=2022-01-01')).status, 400);
  } finally { await t.stop(); }
});

test('reception TD-28: nhập 5.000 dòng (CSV/xlsx), dòng lỗi/trùng, xuất có kiểm soát', async () => {
  const t = await start();
  try {
    const mgr = await t.login('manager'), rec = await t.login('receptionist');
    const xl = require('../modules/reception/xlsx');
    await mkPatient(mgr, 'Đã Có Sẵn', { phone: '0988000111', dob: '1980' });
    const head = 'Họ tên,Ngày sinh,Giới tính,SĐT,Địa chỉ,Số giấy tờ';
    const lines = [head];
    for (let i = 0; i < 5000; i++) lines.push(`Nguyễn Văn ${String.fromCharCode(65 + i % 26)}${i},${1 + i % 28}/${1 + i % 12}/${1960 + i % 40},${i % 2 ? 'Nam' : 'Nữ'},${'0' + String(900000000 + i)},"Số ${i}, Q1",`);
    lines.push('Lỗi Ngày,32/13/1990,Nam,0912345678,,');            // ngày sinh sai
    lines.push('Lỗi SĐT,01/01/1990,Nam,123,,');                     // SĐT sai
    lines.push('Lỗi CCCD,01/01/1990,Nam,0912345679,,12345');        // CCCD sai
    lines.push('Đã Có Sẵn,01/01/1980,Nữ,0988000111,,');           // trùng hồ sơ hiện có
    lines.push('Nguyễn Văn A0,01/01/1960,Nữ,0900000000,,');        // trùng dòng trước trong tệp
    assert.equal((await rec.post('/api/reception/patient-import', { format: 'csv', data: lines.join('\n') })).status, 403);
    const t0 = Date.now();
    const dry = await mgr.post('/api/reception/patient-import', { format: 'csv', data: lines.slice(0, 50).join('\n') + '\n' + lines.slice(5001).join('\n'), dry_run: true });
    assert.equal(dry.status, 200, JSON.stringify(dry.data)); assert.equal(dry.data.created, 0); assert.equal(dry.data.errors, 3);
    const before = t.db.get('SELECT COUNT(*) n FROM patients').n;
    const r = await mgr.post('/api/reception/patient-import', { format: 'csv', data: lines.join('\n') });
    const secs = (Date.now() - t0) / 1000;
    assert.equal(r.status, 200, JSON.stringify(r.data).slice(0, 400));
    assert.equal(r.data.created, 5000); assert.equal(r.data.errors, 3); assert.equal(r.data.duplicates, 2);
    assert.ok(secs < 120, 'nhập 5.000 dòng dưới 2 phút: ' + secs);
    assert.equal(t.db.get('SELECT COUNT(*) n FROM patients').n, before + 5000);
    assert.ok(r.data.problems.every(x => x.row > 5000 && x.message));
    assert.match(r.data.problems.find(x => /ngày|dob/i.test(x.message)).message, /dob/);
    assert.ok(r.data.error_csv.includes('ly_do') && r.data.error_csv.includes('Lỗi SĐT'));
    assert.equal(t.db.get("SELECT COUNT(*) n FROM patients WHERE full_name = 'Đã Có Sẵn'").n, 1, 'không ghi đè hồ sơ trùng');
    assert.equal(t.db.get("SELECT COUNT(*) n FROM patients WHERE consent_at IS NULL").n, 5000, 'hồ sơ nhập chưa có đồng ý');
    // xlsx
    const x = xl.build([['Họ tên', 'Ngày sinh', 'Giới tính', 'SĐT'], ['Trần Excel', 33000, 'Nam', 912000111]]);
    assert.deepEqual(xl.read(x)[1], ['Trần Excel', '33000', 'Nam', '912000111']);
    const rx = await mgr.post('/api/reception/patient-import', { format: 'xlsx', data: x.toString('base64') });
    assert.equal(rx.data.created, 1, JSON.stringify(rx.data));
    assert.equal(t.db.get("SELECT dob, phone FROM patients WHERE full_name = 'Trần Excel'").dob, '1990-05-07');
    assert.equal(t.db.get("SELECT phone FROM patients WHERE full_name = 'Trần Excel'").phone, '0912000111');
    // xuất: cần mục đích + lý do; chăm sóc chỉ người đồng ý nhận tin
    assert.equal((await mgr.get('/api/reception/patient-export?purpose=care')).status, 400);
    await mkPatient(rec, 'Nhận Tin', { marketing_consent: true });
    const ex = await mgr.get('/api/reception/patient-export?purpose=care&reason=Nhac+tai+kham&format=csv');
    const csv = String(ex.data); assert.equal(ex.status, 200); assert.ok(csv.includes('Nhận Tin') && !csv.includes('Đã Có Sẵn'));
    assert.ok(audits(t, 'export_patients').length === 1);
    assert.equal((await rec.get('/api/reception/patient-export?purpose=care&reason=abc')).status, 403);
  } finally { await t.stop(); }
});

test('reception TD-16: thiết bị, bảo trì, dịch vụ cần thiết bị riêng, phòng bảo trì không có khung giờ trống', async () => {
  const t = await start();
  try {
    const mgr = await t.login('manager'), rec = await t.login('receptionist'), doc = await t.login('doctor');
    await mgr.post('/api/reception/rooms', { code: 'P1', name: 'Khám tổng quát', kind: 'general' });
    await mgr.post('/api/reception/rooms', { code: 'SA1', name: 'Siêu âm 1', kind: 'ultrasound', capacity: 2 });
    assert.equal((await mgr.post('/api/reception/rooms', { code: 'P1', kind: 'xxx' })).status, 400);
    assert.equal((await rec.post('/api/reception/equipment', { code: 'US1', name: 'Máy siêu âm', type: 'ultrasound', room: 'SA1' })).status, 403);
    assert.equal((await mgr.post('/api/reception/equipment', { code: 'US1', name: 'Máy siêu âm', type: 'ultrasound', room: 'SA1' })).status, 200);
    assert.equal((await mgr.post('/api/reception/equipment', { code: 'US2', name: 'x', type: 'ultrasound', room: 'KHONG' })).status, 400);
    const sid = t.db.run("INSERT INTO services(code, name, category, price) VALUES ('SIEUAM', 'Siêu âm bụng', 'imaging', 150000)").id;
    assert.equal((await mgr.post('/api/reception/service-requirements', { service_id: sid, equip_type: 'ultrasound' })).status, 200);
    const p = await mkPatient(rec, 'Cần Siêu Âm'), p2 = await mkPatient(rec, 'Siêu Âm Hai');
    const day = workday(2), slot = `${day}T09:00`;
    let r = await rec.post('/api/reception/appointments', { patient_id: p.id, doctor_id: doc.userId, start_at: slot, service_id: sid, room: 'P1' });
    assert.equal(r.status, 409, 'siêu âm không đặt vào phòng không có máy: ' + JSON.stringify(r.data));
    r = await rec.post('/api/reception/appointments', { patient_id: p.id, doctor_id: doc.userId, start_at: slot, service_id: sid });
    assert.equal(r.status, 200, JSON.stringify(r.data)); assert.equal(r.data.room, 'SA1', 'tự chọn phòng có máy');
    // thiết bị chỉ có 1 máy: lịch trùng giờ ở bác sĩ khác bị chặn vì máy bận
    const doc2 = await t.login('doctor');
    r = await rec.post('/api/reception/appointments', { patient_id: p2.id, doctor_id: doc2.userId, start_at: slot, service_id: sid });
    assert.equal(r.status, 409, 'máy đang bận: ' + JSON.stringify(r.data));
    // bảo trì thiết bị -> không đặt được
    const day2 = workday(3);
    const m = await mgr.post('/api/reception/maintenance', { target_type: 'equipment', target: 'US1', from_at: `${day2}T08:00`, to_at: `${day2}T10:00`, reason: 'Hiệu chuẩn' });
    assert.equal(m.status, 200);
    assert.equal((await rec.post('/api/reception/appointments', { patient_id: p2.id, doctor_id: doc.userId, start_at: `${day2}T09:00`, service_id: sid })).status, 409);
    assert.equal((await rec.post('/api/reception/appointments', { patient_id: p2.id, doctor_id: doc.userId, start_at: `${day2}T10:00`, service_id: sid })).status, 200, 'hết giờ bảo trì thì đặt được');
    // bảo trì phòng: khung giờ trống bị loại
    const day3 = workday(4);
    let slots = (await rec.get(`/api/reception/slots?doctor_id=${doc.userId}&date=${day3}&room=SA1`)).data.slots;
    assert.ok(slots.includes(`${day3}T09:00`));
    await mgr.post('/api/reception/maintenance', { target_type: 'room', target: 'SA1', from_at: `${day3}T08:00`, to_at: `${day3}T11:00`, kind: 'repair' });
    slots = (await rec.get(`/api/reception/slots?doctor_id=${doc.userId}&date=${day3}&room=SA1`)).data.slots;
    assert.ok(!slots.some(s => s >= `${day3}T08:00` && s < `${day3}T11:00`) && slots.length > 0, 'phòng bảo trì không còn khung giờ trống');
    assert.equal((await rec.post('/api/reception/appointments', { patient_id: p.id, doctor_id: doc.userId, start_at: `${day3}T09:00`, room: 'SA1' })).status, 409);
    // phòng tắt/bảo trì: không đăng ký khám được
    await mgr.post('/api/reception/rooms', { code: 'P1', status: 'maintenance' });
    assert.equal((await rec.post('/api/reception/visits', { patient_id: p.id, room: 'P1' })).status, 409);
    await mgr.post('/api/reception/rooms', { code: 'P1', status: 'active', active: false });
    assert.equal((await rec.post('/api/reception/visits', { patient_id: p.id, room: 'P1' })).status, 409);
    await mgr.post('/api/reception/rooms', { code: 'P1', active: true });
    assert.equal((await rec.post('/api/reception/visits', { patient_id: p.id, room: 'P1' })).status, 200);
    // đóng lịch bảo trì
    const mid = m.data.id; assert.equal((await mgr.post(`/api/reception/maintenance/${mid}/done`, {})).status, 200);
    assert.equal((await mgr.post(`/api/reception/maintenance/${mid}/cancel`, {})).status, 409);
    assert.ok(audits(t, 'create').some(x => x.entity === 'maintenance'));
  } finally { await t.stop(); }
});

test('reception: phạm vi khu vực, bác sĩ theo khu vực, đặt lịch online theo chi nhánh, dịch vụ lịch làm việc nhân sự', async () => {
  const t = await start();
  try {
    t.db.run("INSERT OR REPLACE INTO settings(key, value) VALUES ('patientapp.booking_choose_doctor', '1')");   // đặt online theo bác sĩ đã chọn
    t.db.run("INSERT INTO regions(id, code, name) VALUES (2, 'KV2', 'Khu vực 2')");
    t.db.run("INSERT INTO branches(id, code, name, region_id) VALUES (2, 'CN02', 'Chi nhánh 2', 2)");
    const rec1 = await t.login('receptionist'), rec2 = await t.login('receptionist'), doc1 = await t.login('doctor'), doc2 = await t.login('doctor'), mgr1 = await t.login('manager');
    t.db.run('UPDATE users SET branch_id = 2 WHERE id IN (?, ?)', rec2.userId, doc2.userId);
    const p1 = await mkPatient(rec1, 'Bệnh Nhân Kv1'), p2 = await mkPatient(rec2, 'Bệnh Nhân Kv2');
    assert.equal(t.db.get('SELECT branch_id FROM patients WHERE id = ?', p2.id).branch_id, 2, 'hồ sơ mới gắn chi nhánh của người tạo');
    assert.equal(t.db.get('SELECT branch_id FROM patients WHERE id = ?', p1.id).branch_id, 1);
    const names = async (c, q) => (await c.get('/api/reception/patients?q=' + encodeURIComponent(q))).data.map(x => x.full_name);
    assert.deepEqual(await names(rec1, 'Bệnh Nhân'), ['Bệnh Nhân Kv1']); assert.deepEqual(await names(rec2, 'Bệnh Nhân'), ['Bệnh Nhân Kv2']);
    assert.equal((await rec1.get('/api/reception/patients/' + p2.id)).status, 403);
    assert.equal((await rec1.get('/api/reception/patients/by-code/' + p2.code)).status, 403);
    assert.equal((await rec1.put('/api/reception/patients/' + p2.id, { address: 'x' })).status, 403);
    assert.equal((await rec1.post('/api/reception/visits', { patient_id: p2.id, room: 'P1' })).status, 403);
    // bác sĩ chọn được
    assert.deepEqual((await rec1.get('/api/reception/doctors')).data.map(d => d.id), [doc1.userId]);
    assert.deepEqual((await rec2.get('/api/reception/doctors')).data.map(d => d.id), [doc2.userId]);
    const day = workday(2);
    assert.equal((await rec1.post('/api/reception/appointments', { patient_id: p1.id, doctor_id: doc2.userId, start_at: `${day}T09:00` })).status, 403, 'bác sĩ khu vực khác');
    const a1 = (await rec1.post('/api/reception/appointments', { patient_id: p1.id, doctor_id: doc1.userId, start_at: `${day}T09:00` })).data;
    const a2 = (await rec2.post('/api/reception/appointments', { patient_id: p2.id, doctor_id: doc2.userId, start_at: `${day}T09:00` })).data;
    assert.equal(t.db.get('SELECT branch_id FROM appointments WHERE id = ?', a2.id).branch_id, 2);
    assert.deepEqual((await rec1.get('/api/reception/appointments?date=' + day)).data.map(a => a.id), [a1.id]);
    assert.equal((await rec1.get('/api/reception/appointments/' + a2.id)).status, 403);
    assert.equal((await rec1.post(`/api/reception/appointments/${a2.id}/cancel`, { reason_code: 'patient_busy' })).status, 403);
    // hàng chờ, lượt khám, tái khám, nhắc
    const v2 = (await rec2.post('/api/reception/visits', { patient_id: p2.id, room: 'P1' })).data;
    assert.equal((await rec1.get('/api/reception/queue')).data.items.length, 0); assert.equal((await rec2.get('/api/reception/queue')).data.items.length, 1);
    assert.equal((await rec1.get('/api/reception/visits')).data.length, 0);
    assert.equal((await rec1.post(`/api/reception/queue/${v2.id}/state`, { state: 'examining' })).status, 404);
    await rec2.post('/api/reception/followups', { patient_id: p2.id, due_date: dayPlus(5), doctor_id: doc2.userId });
    assert.equal((await rec1.get('/api/reception/followups')).data.length, 0); assert.equal((await rec2.get('/api/reception/followups')).data.length, 1);
    assert.equal((await mgr1.get('/api/reception/stats')).data.visits, 0);
    // liên kết KV1-KV2 cho phần bệnh nhân: thấy, và vẫn không thấy phần chưa chia sẻ
    const link = t.db.run("INSERT INTO region_links(name, scopes) VALUES ('A', 'patients')").id;
    t.db.run('INSERT INTO region_link_members(link_id, region_id) VALUES (?,1),(?,2)', link, link);
    assert.deepEqual((await names(rec1, 'Bệnh Nhân')).sort(), ['Bệnh Nhân Kv1', 'Bệnh Nhân Kv2']);
    assert.equal((await rec1.get('/api/reception/patients/' + p2.id)).status, 200);
    assert.equal((await rec1.get('/api/reception/queue')).data.items.length, 1);
    assert.equal((await mgr1.get('/api/reception/stats')).data.visits, 0, 'báo cáo chưa chia sẻ');
    // đặt lịch online: chọn chi nhánh
    const pub = t.client();
    const br = (await pub.get('/api/public/booking/branches?clinic=PK001')).data; assert.equal(br.branches.length, 2);
    assert.deepEqual((await pub.get('/api/public/booking/doctors?branch_id=2')).data.map(d => d.id), [doc2.userId]);
    const day2 = workday(5);
    const bk = { full_name: 'Khách Online', phone: '0933000111', dob: '1992', start_at: `${day2}T09:00`, doctor_id: doc2.userId, consent: true };
    assert.equal((await pub.post('/api/public/booking/book', { ...bk, branch_id: 1 })).status, 400, 'bác sĩ không thuộc chi nhánh đã chọn');
    const ok = await pub.post('/api/public/booking/book', { ...bk, branch_id: 2 });
    assert.equal(ok.status, 200, JSON.stringify(ok.data)); assert.match(ok.data.qr_svg, /^<svg/); assert.equal(ok.data.qr_text, 'APPT:' + ok.data.code);
    assert.equal(t.db.get('SELECT branch_id FROM appointments WHERE code = ?', ok.data.code).branch_id, 2);
    // lịch làm việc từ nhân sự
    const calls = [];
    t.app.ctx.services.hrSchedule = { canBook: (d, s) => { calls.push([d, s]); return s.endsWith('T10:00') ? { ok: false, reason: 'Bác sĩ trực khoa khác' } : { ok: true }; } };
    const day3 = workday(6);
    const slots = (await rec1.get(`/api/reception/slots?doctor_id=${doc1.userId}&date=${day3}`)).data.slots;
    assert.ok(slots.includes(`${day3}T09:00`) && !slots.includes(`${day3}T10:00`));
    const bad = await rec1.post('/api/reception/appointments', { patient_id: p1.id, doctor_id: doc1.userId, start_at: `${day3}T10:00` });
    assert.equal(bad.status, 409); assert.match(bad.data.error, /trực khoa khác/);
    assert.equal((await rec1.post('/api/reception/appointments', { patient_id: p1.id, doctor_id: doc1.userId, start_at: `${day3}T09:30` })).status, 200);
    t.app.ctx.services.hrSchedule = { canBook() { throw new Error('hỏng'); } };
    assert.equal((await rec1.post('/api/reception/appointments', { patient_id: p1.id, doctor_id: doc1.userId, start_at: `${day3}T10:30` })).status, 200, 'lỗi dịch vụ ngoài không chặn');
    delete t.app.ctx.services.hrSchedule;
  } finally { await t.stop(); }
});

test('reception: phòng khám read_only vẫn tiếp nhận cấp cứu và gọi số, chặn đăng ký thường', async () => {
  const os = require('node:os'), fs = require('node:fs'), path = require('node:path');
  const { createApp } = require('../core/app');
  const dir = fs.mkdtempSync(path.join(process.env.KIROCREW_SCRATCH || os.tmpdir(), 'clinic-ro-'));
  const app = createApp({ dbFile: path.join(dir, 't.db'), log: () => {}, tenant: { code: 'T1', status: 'active', features: [], limits: {} }, bootstrapOwner: true });
  await new Promise(r => app.server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${app.server.address().port}`;
  const mk = () => { let cookie = ''; const call = async (method, url, body) => {
    const res = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'clinic', cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
    const sc = res.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
    return { status: res.status, data: res.headers.get('content-type')?.includes('json') ? await res.json() : await res.text() }; };
    return { get: (u) => call('GET', u), post: (u, b = {}) => call('POST', u, b) }; };
  try {
    const admin = mk(); assert.equal((await admin.post('/api/auth/login', { username: 'admin', password: process.env.ADMIN_PASSWORD })).status, 200);
    const user = async (role) => { const u = 'ro_' + role, pw = 'Passw0rd123'; assert.equal((await admin.post('/api/users', { username: u, full_name: u, password: pw, roles: [role] })).status, 200);
      const c = mk(); await c.post('/api/auth/login', { username: u, password: pw }); await c.post('/api/auth/password', { old_password: pw, new_password: pw + 'x' }); return c; };
    const rec = await user('receptionist'), nurse = await user('nurse');
    const p = (await rec.post('/api/reception/patients', { full_name: 'Cấp Cứu', dob: '1980', gender: 'male', phone: '0944000111', consent: true })).data;
    const waiting = (await rec.post('/api/reception/visits', { patient_id: p.id, room: 'P1' })).data;
    app.ctx.tenant.status = 'read_only';
    assert.equal((await rec.get('/api/reception/patients?q=C%E1%BA%A5p')).status, 200, 'tra cứu không bị khóa');
    const blocked = await rec.post('/api/reception/visits', { patient_id: p.id, room: 'P1', force: true });
    assert.equal(blocked.status, 402); assert.match(blocked.data.error, /cấp cứu/);
    assert.equal((await rec.post('/api/reception/patients', { full_name: 'Mới', dob: '1980', gender: 'male', phone: '0944000222', consent: true })).status, 402, 'ghi khác vẫn bị khóa');
    const em = await rec.post('/api/reception/visits', { patient_id: p.id, room: 'P1', force: true, priority_reason: 'emergency', priority_note: 'Đau ngực cấp' });
    assert.equal(em.status, 200, JSON.stringify(em.data)); assert.equal(em.data.priority, 2);
    const call = await nurse.post('/api/reception/queue/call-next', { room: 'P1' });
    assert.equal(call.status, 200, JSON.stringify(call.data)); assert.equal(call.data.display_no, em.data.display_no, 'cấp cứu được gọi trước');
    assert.equal((await nurse.post(`/api/reception/queue/${em.data.id}/state`, { state: 'examining' })).status, 200);
    assert.equal((await nurse.post(`/api/reception/queue/${waiting.id}/recall`, {})).status, 409, 'thao tác trên lượt đã có không bị 402');
  } finally { await new Promise(r => { app.server.close(r); app.server.closeAllConnections?.(); }); }
});

test('reception: đăng ký chỉ bắt buộc 1 trong 2 (SĐT hoặc số giấy tờ)', async () => {
  const t = await start();
  try {
    const rec = await t.login('receptionist'), mgr = await t.login('manager'), pub = t.client();
    // 1. Chỉ có SĐT (không có CCCD) -> OK
    const rPhoneOnly = await rec.post('/api/reception/patients', { full_name: 'Chỉ SĐT', dob: '1990', gender: 'male', phone: '0955111222', consent: true });
    assert.equal(rPhoneOnly.status, 200, JSON.stringify(rPhoneOnly.data));
    assert.equal(rPhoneOnly.data.created, true);

    // 2. Chỉ có CCCD (không có SĐT) -> OK
    const rIdOnly = await rec.post('/api/reception/patients', { full_name: 'Chỉ CCCD', dob: '1990', gender: 'male', id_number: '001090654321', consent: true });
    assert.equal(rIdOnly.status, 200, JSON.stringify(rIdOnly.data));
    assert.equal(rIdOnly.data.created, true);

    // 3. Thiếu cả 2 -> 400
    const rNeither = await rec.post('/api/reception/patients', { full_name: 'Thiếu Cả Hai', dob: '1990', gender: 'male', consent: true });
    assert.equal(rNeither.status, 400);
    assert.match(rNeither.data.error, /số điện thoại hoặc số giấy tờ/i);

    // 4. Có CCCD hợp lệ nhưng SĐT sai định dạng -> 400
    const rBadPhone = await rec.post('/api/reception/patients', { full_name: 'SĐT Sai', dob: '1990', gender: 'male', phone: '123', id_number: '001090654322', consent: true });
    assert.equal(rBadPhone.status, 400);
    assert.match(rBadPhone.data.error, /không hợp lệ/);

    // 5. Có SĐT nhưng CCCD sai -> 400
    const rBadId = await rec.post('/api/reception/patients', { full_name: 'CCCD Sai', dob: '1990', gender: 'male', phone: '0955111333', id_number: '123', consent: true });
    assert.equal(rBadId.status, 400);
    assert.match(rBadId.data.error, /12 chữ số/);

    // 6. Sửa hồ sơ: xóa SĐT khi ĐÃ có CCCD -> OK
    const pWithId = await rec.post('/api/reception/patients', { full_name: 'Đủ Hai', dob: '1990', gender: 'female', phone: '0955111444', id_number: '001190654323', consent: true });
    assert.equal(pWithId.status, 200);
    assert.equal((await rec.put(`/api/reception/patients/${pWithId.data.id}`, { phone: '' })).status, 200);

    // 7. Sửa hồ sơ: xóa SĐT khi KHÔNG có CCCD -> 400
    assert.equal((await rec.put(`/api/reception/patients/${rPhoneOnly.data.id}`, { phone: '' })).status, 400);

    // 8. Kiosk quick register chỉ nhập CCCD (không nhập SĐT) -> OK
    const k = (await mgr.post('/api/reception/kiosks', { name: 'Kiosk 1 trong 2' })).data;
    const kr = await pub.post('/api/public/kiosk/register', { k: k.token, full_name: 'Khách Kiosk CCCD', dob: '1988', gender: 'male', id_number: '001088654324', consent: true });
    assert.equal(kr.status, 200);
    assert.equal(kr.data.created, true, JSON.stringify(kr.data));
    const krMissing = await pub.post('/api/public/kiosk/register', { k: k.token, full_name: 'Khách Thiếu', dob: '1988', gender: 'male', consent: true });
    assert.equal(krMissing.data.created, false);
    assert.equal(krMissing.data.desk, true);
  } finally { await t.stop(); }
});

test('reception: mã hẹn 9 chữ số và kiosk tra cứu bằng mã hẹn / mã BN / CCCD / SĐT', async () => {
  const t = await start();
  try {
    const rec = await t.login('receptionist'), mgr = await t.login('manager'), doc = await t.login('doctor'), pub = t.client();
    const docId = (await doc.get('/api/me')).data.user.id;
    await mgr.post('/api/reception/rooms', { code: 'P1', name: 'Phòng 1' });
    const k = (await mgr.post('/api/reception/kiosks', { name: 'Kiosk Đa Mã' })).data;

    // Tạo bệnh nhân có đủ mã BN, CCCD, SĐT
    const p = await mkPatient(rec, 'Trần Văn Mã', { id_number: '001090777888', phone: '0966777888' });
    const bnDigits = p.code.replace(/^BN/, '');

    // Tạo lịch hẹn hôm nay -> mã luôn là 9 chữ số
    const day = fmt(new Date());
    const startAt = `${day}T23:30`;
    // Thêm ca làm việc cả ngày cho bác sĩ
    const wd = new Date(day + 'T00:00:00').getDay();
    t.db.run("INSERT INTO doctor_schedules(doctor_id, weekday, start_time, end_time, slot_min) VALUES (?,?,'00:00','23:45',15)", docId, wd);
    const ap = await rec.post('/api/reception/appointments', { patient_id: p.id, doctor_id: docId, start_at: startAt, room: 'P1' });
    assert.equal(ap.status, 200, JSON.stringify(ap.data));
    assert.match(ap.data.code, /^\d{9}$/, 'mã hẹn phải luôn là 9 chữ số');

    // Quét mã tại quầy nhận ra mã hẹn 9 số (không cần tiền tố APPT:)
    const sc = await rec.post('/api/reception/scan', { text: ap.data.code });
    assert.equal(sc.status, 200, JSON.stringify(sc.data));
    assert.equal(sc.data.type, 'appointment');
    assert.equal(sc.data.appointment.code, ap.data.code);

    // Kiosk tra cứu bằng mã BN (đầy đủ BN... và chỉ 6 số), CCCD, SĐT
    for (const qBody of [
      { code: p.code },
      { code: bnDigits },
      { code: '001090777888' },
      { code: '0966777888' },
      { code: ap.data.code },
    ]) {
      const r = await pub.post('/api/public/kiosk/identify', { k: k.token, ...qBody });
      assert.equal(r.status, 200, JSON.stringify({ qBody, data: r.data }));
      assert.equal(r.data.found, true, 'phải tìm thấy với ' + JSON.stringify(qBody));
      assert.equal(r.data.candidates[0].has_patient, true);
    }

    // Check-in trực tiếp trên kiosk bằng mã hẹn 9 số (đã liên kết hồ sơ)
    const idAppt = await pub.post('/api/public/kiosk/identify', { k: k.token, code: ap.data.code });
    assert.equal(idAppt.data.by, 'appointment');
    assert.equal(idAppt.data.candidates[0].appointment.code, ap.data.code);
    const tk = await pub.post('/api/public/kiosk/ticket', { k: k.token, session: idAppt.data.session, use_appointment: true });
    assert.equal(tk.status, 200, JSON.stringify(tk.data));
    assert.match(tk.data.display_no, /^[A-Z]\d{3}$/);

    // Lịch hẹn đặt online/app chưa liên kết hồ sơ (patient_id = NULL) vẫn tìm thấy bằng mã hẹn 9 số và hướng dẫn ra quầy
    const guestCode = '987654321';
    t.db.run(`INSERT INTO appointments(code, branch_id, patient_id, guest_name, guest_dob, doctor_id, room, start_at, end_at, duration_min, status, source)
      VALUES (?,1,NULL,'Khách Chưa Liên Kết','1992-01-01',?,'P1',?,?,15,'confirmed','app')`, guestCode, docId, `${day}T22:00`, `${day}T22:15`);
    const idGuest = await pub.post('/api/public/kiosk/identify', { k: k.token, code: guestCode });
    assert.equal(idGuest.status, 200);
    assert.equal(idGuest.data.found, true);
    assert.equal(idGuest.data.by, 'appointment');
    assert.equal(idGuest.data.candidates[0].has_patient, false);
    const tkGuest = await pub.post('/api/public/kiosk/ticket', { k: k.token, session: idGuest.data.session, use_appointment: true });
    assert.equal(tkGuest.status, 409);
    assert.equal(tkGuest.data.desk, true);
  } finally { await t.stop(); }
});
