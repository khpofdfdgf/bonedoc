const test = require('node:test');
const assert = require('node:assert');
const { start } = require('./helper');

async function setup() {
  const t = await start();
  const doc = await t.login('doctor');
  await t.admin.put(`/api/users/${doc.userId}`, { practice_license_no: 'CCHN-001234' });
  const doc2 = await t.login('doctor');             // bác sĩ chưa có chứng chỉ hành nghề
  const nurse = await t.login('nurse');
  const recep = await t.login('receptionist');
  const db = t.db;
  let n = 0;
  const patient = (o = {}) => db.run('INSERT INTO patients(code, full_name, dob, gender, address, allergy) VALUES (?,?,?,?,?,?)',
    `BN${++n}${Date.now() % 100000}`, o.name || 'Nguyễn Văn A', o.dob || '1980-05-05', 'M', o.address === undefined ? '1 Lê Lợi, Hà Nội' : o.address, o.allergy ?? null).id;
  const visit = (pid, doctorId = null) => db.run('INSERT INTO visits(code, patient_id, doctor_id, status, reason) VALUES (?,?,?,?,?)', `LK${++n}${Date.now() % 100000}`, pid, doctorId, 'waiting', 'Đau đầu').id;
  const drug = (o) => db.run('INSERT INTO drugs(code, name, active_ingredient, strength, dosage_form, route, unit, control_class) VALUES (?,?,?,?,?,?,?,?)',
    `T${++n}${Date.now() % 100000}`, o.name, o.ai, o.strength === undefined ? '500mg' : o.strength, 'viên', 'uống', 'viên', o.cls || 'normal').id;
  const service = (name, price = 100000) => db.run('INSERT INTO services(code, name, category, price, bhyt_price) VALUES (?,?,?,?,?)', `S${++n}${Date.now() % 100000}`, name, 'lab', price, 50000).id;
  const begin = async (pid, c = doc) => {
    const v = visit(pid);
    const s = await c.post(`/api/clinical/visits/${v}/start`);
    assert.equal(s.status, 200, JSON.stringify(s.data));
    return { v, e: s.data.encounter_id };
  };
  const setDx = (c, e) => c.put(`/api/clinical/encounters/${e}`, { dx_primary_icd: 'J06.9', reason: 'Ho, sốt' });
  return { t, doc, doc2, nurse, recep, db, patient, visit, drug, service, begin, setDx };
}
const item = (drug_id, extra = {}) => ({ drug_id, per_dose: 1, times_per_day: 3, days: 5, route: 'uống', ...extra });

test('phân quyền: lễ tân không vào được; điều dưỡng không kê đơn', async () => {
  const s = await setup();
  try {
    assert.equal((await s.recep.get('/api/clinical/queue')).status, 403);
    assert.equal((await s.recep.get('/api/clinical/records?q=ab')).status, 403);
    assert.equal((await s.nurse.get('/api/clinical/queue')).status, 200);
    const { e } = await s.begin(s.patient());
    assert.equal((await s.nurse.post(`/api/clinical/encounters/${e}/prescribe`, { items: [] })).status, 403);
    assert.equal((await s.nurse.post(`/api/clinical/visits/${s.visit(s.patient())}/start`)).status, 403);
  } finally { await s.t.stop(); }
});

test('hàng chờ, gọi vào khám, sinh hiệu, ICD-10', async () => {
  const s = await setup();
  try {
    const pid = s.patient();
    const v = s.visit(pid, s.doc.userId);
    const q = await s.doc.get('/api/clinical/queue');
    assert.ok(q.data.some(x => x.id === v && x.status === 'waiting'));
    const st = await s.doc.post(`/api/clinical/visits/${v}/start`);
    assert.equal(st.status, 200);
    assert.equal(s.db.get('SELECT status, started_at FROM visits WHERE id = ?', v).status, 'examining');
    assert.ok(s.db.get('SELECT started_at FROM visits WHERE id = ?', v).started_at);
    assert.equal((await s.doc.post(`/api/clinical/visits/${v}/start`)).status, 200, 'gọi lại không lỗi');
    // một lượt khám một bệnh án
    assert.equal(s.db.get('SELECT COUNT(*) n FROM clinical_encounters WHERE visit_id = ?', v).n, 1);
    // lượt khám giao cho bác sĩ khác
    const v2 = s.visit(s.patient(), s.doc.userId);
    assert.equal((await s.doc2.post(`/api/clinical/visits/${v2}/start`)).status, 403);

    const e = st.data.encounter_id;
    const bad = await s.nurse.put(`/api/clinical/encounters/${e}/vitals`, { temp: 46 });
    assert.equal(bad.data.needs_confirmation, true);
    const ok = await s.nurse.put(`/api/clinical/encounters/${e}/vitals`, { temp: 38.2, weight: 70, height: 170, bp_sys: 150, bp_dia: 95 });
    assert.equal(ok.data.ok, true);
    assert.equal(ok.data.vitals.bmi, 24.2);
    assert.equal(ok.data.vitals.bp_class, 'high');
    assert.ok(ok.data.vitals.flags.includes('temp'));
    assert.equal((await s.nurse.put(`/api/clinical/encounters/${e}`, { reason: 'x' })).status, 403, 'điều dưỡng không sửa phần bác sĩ');

    const i = await s.doc.get('/api/clinical/icd10?q=' + encodeURIComponent('tang huyet ap'));
    assert.ok(i.data.slice(0, 3).some(x => x.code === 'I10'));
    const i2 = await s.doc.get('/api/clinical/icd10?q=' + encodeURIComponent('tăng huyết áp'));
    assert.ok(i2.data.slice(0, 3).some(x => x.code === 'I10'));
    assert.ok(s.db.get('SELECT COUNT(*) n FROM clinical_icd10').n >= 140);
    assert.ok(s.db.get('SELECT COUNT(*) n FROM clinical_interactions').n >= 30);
  } finally { await s.t.stop(); }
});

test('kê đơn: giấy phép hành nghề, số ngày tối đa, hoạt chất + hàm lượng, tách đơn gây nghiện', async () => {
  const s = await setup();
  try {
    const para = s.drug({ name: 'Panadol', ai: 'Paracetamol' });
    const nostrength = s.drug({ name: 'Kem X', ai: 'Hoạt chất X', strength: '' });
    const morph = s.drug({ name: 'Morphin', ai: 'Morphine', strength: '10mg', cls: 'narcotic' });
    const diaz = s.drug({ name: 'Seduxen', ai: 'Diazepam', strength: '5mg', cls: 'psychotropic' });
    const { e } = await s.begin(s.patient());
    // chưa có chẩn đoán
    assert.equal((await s.doc.post(`/api/clinical/encounters/${e}/prescribe`, { items: [item(para)] })).status, 400);
    await s.setDx(s.doc, e);
    const body = { items: [item(para)] };
    // bác sĩ chưa có CCHN
    const b2 = await s.begin(s.patient(), s.doc2);
    await s.setDx(s.doc2, b2.e);
    assert.equal((await s.doc2.post(`/api/clinical/encounters/${b2.e}/prescribe`, body)).status, 403);
    // thiếu hàm lượng
    assert.equal((await s.doc.post(`/api/clinical/encounters/${e}/prescribe`, { items: [item(nostrength)] })).status, 400);
    // quá số ngày (30)
    assert.equal((await s.doc.post(`/api/clinical/encounters/${e}/prescribe`, { items: [item(para, { days: 31 })] })).status, 400);
    // TH-10: cờ chronic với ICD chính không thuộc danh mục mạn tính (J06.9) bị từ chối
    assert.equal((await s.doc.post(`/api/clinical/encounters/${e}/prescribe`, { chronic: true, items: [item(para, { days: 60 })] })).status, 400);
    // mạn tính (tăng huyết áp I10) cho phép 90, nhưng không quá 90
    await s.doc.put(`/api/clinical/encounters/${e}`, { dx_primary_icd: 'I10' });
    assert.equal((await s.doc.post(`/api/clinical/encounters/${e}/prescribe`, { chronic: true, items: [item(para, { days: 91 })] })).status, 400);
    assert.equal((await s.doc.post(`/api/clinical/encounters/${e}/prescribe`, { chronic: true, items: [item(para, { days: 60 })] })).status, 200);
    // gây nghiện tối đa 10 ngày
    assert.equal((await s.doc.post(`/api/clinical/encounters/${e}/prescribe`, { items: [item(morph, { days: 11 })] })).status, 400);
    // thiếu cách dùng
    assert.equal((await s.doc.post(`/api/clinical/encounters/${e}/prescribe`, { items: [{ drug_id: para, quantity: 3, days: 1 }] })).status, 400);

    const r = await s.doc.post(`/api/clinical/encounters/${e}/prescribe`, { items: [item(para), item(morph, { days: 3 }), item(diaz, { days: 3 })], advice: 'Uống nhiều nước',
      override_reasons: { [`interaction:${Math.min(morph, diaz)}-${Math.max(morph, diaz)}:${s.db.get("SELECT id FROM clinical_interactions WHERE ingredient_a = 'diazepam' AND ingredient_b = 'morphine'").id}`]: 'Giảm đau cuối đời, theo dõi hô hấp' } });
    assert.equal(r.status, 200, JSON.stringify(r.data));
    assert.equal(r.data.ok, true, JSON.stringify(r.data));
    assert.deepEqual(r.data.prescriptions.map(x => x.rx_type).sort(), ['narcotic', 'normal', 'psychotropic']);
    const narc = s.db.get("SELECT * FROM prescriptions WHERE rx_type = 'narcotic'");
    assert.equal(s.db.all('SELECT * FROM prescription_items WHERE prescription_id = ?', narc.id).length, 1);
    const pi = s.db.get('SELECT * FROM prescription_items i JOIN prescriptions p ON p.id = i.prescription_id WHERE p.rx_type = ? AND i.drug_id = ? AND i.days = 5', 'normal', para);
    assert.equal(pi.quantity, 15, '1 viên x 3 lần x 5 ngày');
    assert.equal(pi.route, 'uống');
    // đơn gây nghiện cần địa chỉ
    const noaddr = await s.begin(s.patient({ address: '' }));
    await s.setDx(s.doc, noaddr.e);
    assert.equal((await s.doc.post(`/api/clinical/encounters/${noaddr.e}/prescribe`, { items: [item(morph, { days: 3 })] })).status, 400);
    assert.ok(s.db.get("SELECT 1 FROM audit_log WHERE action = 'prescribe'"));
  } finally { await s.t.stop(); }
});

test('cảnh báo dị ứng và tương tác: cần xác nhận lý do, ghi vết', async () => {
  const s = await setup();
  try {
    const amox = s.drug({ name: 'Amoxicillin 500', ai: 'Amoxicillin' });
    const para = s.drug({ name: 'Panadol', ai: 'Paracetamol' });
    const war = s.drug({ name: 'Warfarin', ai: 'Warfarin', strength: '5mg' });
    const asp = s.drug({ name: 'Aspirin', ai: 'Aspirin', strength: '81mg' });
    const para2 = s.drug({ name: 'Efferalgan', ai: 'Paracetamol' });
    const { e } = await s.begin(s.patient({ allergy: 'Dị ứng kháng sinh nhóm penicillin' }));
    await s.setDx(s.doc, e);
    const url = `/api/clinical/encounters/${e}/prescribe`;
    const r1 = await s.doc.post(url, { items: [item(amox)] });
    assert.equal(r1.data.needs_confirmation, true);
    assert.ok(r1.data.required_keys.includes(`allergy:${amox}`));
    assert.equal(s.db.get('SELECT COUNT(*) n FROM prescriptions').n, 0, 'không lưu khi chưa xác nhận');
    const r1b = await s.doc.post(url, { items: [item(amox)], override_reasons: { [`allergy:${amox}`]: '  ' } });
    assert.equal(r1b.data.needs_confirmation, true, 'lý do trống không được chấp nhận');
    const r2 = await s.doc.post(url, { items: [item(amox)], override_reasons: { [`allergy:${amox}`]: 'Đã từng dùng, dung nạp tốt' } });
    assert.equal(r2.data.ok, true, JSON.stringify(r2.data));
    const ov = s.db.get('SELECT * FROM clinical_alert_overrides');
    assert.equal(ov.kind, 'allergy'); assert.equal(ov.user_id, s.doc.userId); assert.match(ov.reason, /dung nạp/); assert.ok(ov.at);

    // tương tác nghiêm trọng warfarin + aspirin
    const b = await s.begin(s.patient());
    await s.setDx(s.doc, b.e);
    const u2 = `/api/clinical/encounters/${b.e}/prescribe`;
    const c = await s.doc.post(`/api/clinical/encounters/${b.e}/check-rx`, { items: [item(war), item(asp)] });
    assert.ok(c.data.warnings.some(w => w.kind === 'interaction' && w.severity === 'severe'));
    const r3 = await s.doc.post(u2, { items: [item(war), item(asp)] });
    assert.equal(r3.data.needs_confirmation, true);
    const key = r3.data.required_keys[0];
    const r4 = await s.doc.post(u2, { items: [item(war), item(asp)], override_reasons: { [key]: 'Bệnh nhân van tim cơ học, theo dõi INR' } });
    assert.equal(r4.data.ok, true, JSON.stringify(r4.data));
    // trùng hoạt chất: chỉ cảnh báo, không chặn
    const d = await s.begin(s.patient());
    await s.setDx(s.doc, d.e);
    const r5 = await s.doc.post(`/api/clinical/encounters/${d.e}/prescribe`, { items: [item(para), item(para2)] });
    assert.equal(r5.data.ok, true);
    assert.ok(r5.data.warnings.some(w => w.kind === 'duplicate'));
  } finally { await s.t.stop(); }
});

test('kết thúc khám, tái khám, khóa bệnh án, addendum, ký', async () => {
  const s = await setup();
  try {
    const para = s.drug({ name: 'Panadol', ai: 'Paracetamol' });
    const pid = s.patient();
    const { v, e } = await s.begin(pid);
    assert.equal((await s.doc.post(`/api/clinical/encounters/${e}/finish`)).status, 400, 'thiếu chẩn đoán chính');
    await s.doc.put(`/api/clinical/encounters/${e}`, { dx_primary_icd: 'I10', dx_secondary: [{ icd: 'E78.5' }], conclusion: 'THA độ 1', disposition: 'followup' });
    assert.equal((await s.doc.put(`/api/clinical/encounters/${e}`, { dx_secondary: [{ icd: 'I10' }] })).status, 400, 'trùng chẩn đoán chính');
    assert.equal((await s.doc.put(`/api/clinical/encounters/${e}`, { dx_primary_icd: 'abc' })).status, 400);
    const enc = (await s.doc.get(`/api/clinical/encounters/${e}`)).data;
    assert.equal(enc.encounter.dx_primary_text, 'Tăng huyết áp nguyên phát');
    assert.equal(enc.encounter.dx_secondary[0].icd, 'E78.5');
    await s.doc.post(`/api/clinical/encounters/${e}/prescribe`, { items: [item(para)] });
    const fu = new Date(Date.now() + 14 * 86400e3).toLocaleDateString('sv-SE');
    assert.equal((await s.doc.post(`/api/clinical/encounters/${e}/finish`, { followup_date: '2020-01-01' })).status, 400);
    const f = await s.doc.post(`/api/clinical/encounters/${e}/finish`, { followup_date: fu });
    assert.equal(f.status, 200, JSON.stringify(f.data));
    const vi = s.db.get('SELECT status, finished_at FROM visits WHERE id = ?', v);
    assert.equal(vi.status, 'done'); assert.ok(vi.finished_at);
    assert.equal(s.db.get('SELECT followup_date FROM prescriptions WHERE visit_id = ?', v).followup_date, fu);
    // khóa
    assert.equal((await s.doc.put(`/api/clinical/encounters/${e}`, { conclusion: 'sửa lén' })).status, 409);
    assert.equal((await s.doc.post(`/api/clinical/encounters/${e}/prescribe`, { items: [item(para)] })).status, 409);
    assert.equal((await s.doc.put(`/api/clinical/encounters/${e}/vitals`, { pulse: 80 })).status, 409);
    assert.equal((await s.nurse.put(`/api/clinical/encounters/${e}/vitals`, { pulse: 80 })).status, 403);   // C-1: lượt đã xong, điều dưỡng không còn quyền
    // addendum
    assert.equal((await s.doc.post(`/api/clinical/encounters/${e}/addendum`, { content: 'x' })).status, 400, 'thiếu lý do');
    const a = await s.doc.post(`/api/clinical/encounters/${e}/addendum`, { reason: 'Bổ sung kết quả', content: 'HA đo lại 135/85' });
    assert.equal(a.status, 200);
    const ad = s.db.get('SELECT * FROM clinical_addenda');
    assert.equal(ad.by_user_id, s.doc.userId); assert.ok(ad.at); assert.equal(ad.reason, 'Bổ sung kết quả');
    assert.equal(s.db.get('SELECT conclusion FROM clinical_encounters WHERE id = ?', e).conclusion, 'THA độ 1', 'nội dung gốc không đổi');
    // ký
    const sg = await s.doc.post(`/api/clinical/encounters/${e}/sign`);
    assert.equal(sg.status, 200); assert.equal(sg.data.content_hash.length, 64);
    assert.equal(s.db.get('SELECT status FROM clinical_encounters WHERE id = ?', e).status, 'signed');
    assert.equal((await s.doc.put(`/api/clinical/encounters/${e}`, { conclusion: 'z' })).status, 409);
    assert.equal((await s.doc.post(`/api/clinical/encounters/${e}/addendum`, { reason: 'r', content: 'c' })).status, 200, 'đã ký vẫn bổ sung được');
  } finally { await s.t.stop(); }
});

test('hoàn tất khám có ngày tái khám nhưng không có đơn: vẫn lưu followup_date', async () => {
  const s = await setup();
  try {
    const { v, e } = await s.begin(s.patient());
    await s.setDx(s.doc, e);
    const fu = new Date(Date.now() + 7 * 86400e3).toLocaleDateString('sv-SE');
    assert.equal((await s.doc.post(`/api/clinical/encounters/${e}/finish`, { followup_date: fu })).status, 200);
    assert.equal(s.db.get('SELECT followup_date FROM prescriptions WHERE visit_id = ?', v).followup_date, fu);
  } finally { await s.t.stop(); }
});

test('chỉ định CLS: giá, cảnh báo trùng 24h, hủy, kết quả', async () => {
  const s = await setup();
  try {
    const sv = s.service('Công thức máu');
    const pid = s.patient();
    const { e, v } = await s.begin(pid);
    const o1 = await s.doc.post(`/api/clinical/encounters/${e}/orders`, { service_id: sv });
    assert.equal(o1.status, 200); assert.equal(o1.data.unit_price, 100000);
    const row = s.db.get('SELECT * FROM visit_services WHERE id = ?', o1.data.id);
    assert.equal(row.visit_id, v); assert.equal(row.status, 'ordered'); assert.equal(row.ordered_by, s.doc.userId);
    const dup = await s.doc.post(`/api/clinical/encounters/${e}/orders`, { service_id: sv });
    assert.equal(dup.data.needs_confirmation, true);
    assert.equal(s.db.get('SELECT COUNT(*) n FROM visit_services').n, 1);
    const o2 = await s.doc.post(`/api/clinical/encounters/${e}/orders`, { service_id: sv, confirm_duplicate: true });
    assert.equal(o2.data.ok, true);
    assert.equal((await s.doc.post(`/api/clinical/orders/${o2.data.id}/cancel`, {})).status, 400);
    assert.equal((await s.doc.post(`/api/clinical/orders/${o2.data.id}/cancel`, { reason: 'chỉ định nhầm' })).status, 200);
    assert.equal(s.db.get('SELECT status FROM visit_services WHERE id = ?', o2.data.id).status, 'cancelled');
    assert.equal((await s.recep.post(`/api/clinical/orders/${o1.data.id}/result`, { result: 'x' })).status, 403);
    assert.equal((await s.nurse.post(`/api/clinical/orders/${o1.data.id}/result`, { result: 'WBC 7.2' })).status, 200);
    assert.equal((await s.nurse.post(`/api/clinical/orders/${o1.data.id}/result`, { result: 'sửa' })).status, 409);
    assert.equal((await s.doc.post(`/api/clinical/orders/${o1.data.id}/cancel`, { reason: 'x' })).status, 409);
    const list = await s.doc.get(`/api/clinical/orders?visit_id=${v}`);
    assert.equal(list.data.length, 2);
  } finally { await s.t.stop(); }
});

test('tra cứu bệnh án ghi audit; xuất nhật ký truy cập theo bệnh nhân', async () => {
  const s = await setup();
  try {
    const pid = s.patient({ name: 'Trần Thị Bình' });
    const { e } = await s.begin(pid);
    await s.setDx(s.doc, e);
    assert.equal((await s.doc.post(`/api/clinical/encounters/${e}/finish`)).status, 200);
    const found = await s.doc.get('/api/clinical/records?q=' + encodeURIComponent('Bình'));
    assert.equal(found.data.length, 1);
    assert.equal((await s.doc.get('/api/clinical/records?q=a')).status, 400);
    const tl = await s.doc.get(`/api/clinical/records/${pid}?icd=J06.9`);
    assert.equal(tl.data.encounters.length, 1);
    assert.equal((await s.doc.get(`/api/clinical/records/${pid}?icd=Z00.0`)).data.encounters.length, 0);
    // C-1: điều dưỡng không còn xem được bệnh án của lượt khám đã hoàn tất
    assert.equal((await s.nurse.get(`/api/clinical/records/${pid}`)).status, 403);
    await s.doc.get(`/api/clinical/encounters/${e}`);
    const views = s.db.all("SELECT * FROM audit_log WHERE action = 'view' AND entity = 'patient_record' AND entity_id = ?", String(pid));
    assert.ok(views.length >= 3);
    assert.ok(views.some(x => x.user_id === s.doc.userId));
    assert.equal((await s.nurse.get(`/api/clinical/records/${pid}/access-log`)).status, 403);
    const log = await s.t.admin.get(`/api/clinical/records/${pid}/access-log`);
    assert.equal(log.status, 200); assert.ok(log.data.length >= 3);
    assert.equal((await s.recep.get(`/api/clinical/records/${pid}`)).status, 403);
  } finally { await s.t.stop(); }
});

test('in đơn thuốc, bản sao, trẻ em; liên thông đơn thuốc quốc gia (mock)', async () => {
  const s = await setup();
  try {
    s.db.run("UPDATE branches SET name = 'PK Hoa Sen', address = '12 Trần Phú', license_no = 'GPHD-99' WHERE id = 1");
    const para = s.drug({ name: 'Hapacol', ai: 'Paracetamol', strength: '150mg' });
    const dob = new Date(Date.now() - 30 * 30.4 * 86400e3).toLocaleDateString('sv-SE');
    const pid = s.patient({ name: 'Bé <An>', dob });
    s.db.run("UPDATE patients SET guardian_name = 'Lê Thị Mẹ', guardian_relation = 'mẹ' WHERE id = ?", pid);
    const { e } = await s.begin(pid);
    await s.nurse.put(`/api/clinical/encounters/${e}/vitals`, { weight: 12.5 });
    await s.setDx(s.doc, e);
    const r = await s.doc.post(`/api/clinical/encounters/${e}/prescribe`, { items: [item(para)], advice: 'Hạ sốt khi >38.5' });
    const rid = r.data.prescriptions[0].id;
    const p1 = await s.doc.get(`/api/clinical/prescriptions/${rid}/print`);
    assert.equal(p1.status, 200);
    assert.match(p1.data, /PK Hoa Sen/); assert.match(p1.data, /GPHD-99/); assert.match(p1.data, /CCHN-001234/);
    assert.match(p1.data, new RegExp(r.data.prescriptions[0].code)); assert.match(p1.data, /Paracetamol/); assert.match(p1.data, /150mg/);
    assert.match(p1.data, /tháng tuổi/); assert.match(p1.data, /12\.5 kg/); assert.match(p1.data, /Lê Thị Mẹ/);
    assert.ok(p1.data.includes('Bé &lt;An&gt;'), 'thoát HTML');
    assert.doesNotMatch(p1.data, /BẢN SAO/);
    const p2 = await s.doc.get(`/api/clinical/prescriptions/${rid}/print`);
    assert.match(p2.data, /BẢN SAO/);
    assert.equal((await s.recep.get(`/api/clinical/prescriptions/${rid}/print`)).status, 403);
    assert.ok(s.db.get("SELECT 1 FROM audit_log WHERE action = 'print' AND entity = 'prescription'"));

    const n = await s.doc.post(`/api/clinical/prescriptions/${rid}/national`);
    assert.equal(n.status, 200); assert.equal(n.data.mode, 'mock'); assert.match(n.data.national_rx_code, /^MOCK-/);
    assert.equal(n.data.payload.bac_si.so_cchn, 'CCHN-001234');
    assert.equal(n.data.payload.thuoc[0].ten_hoat_chat, 'Paracetamol');
    assert.equal(n.data.payload.benh_nhan.can_nang_kg, 12.5);
    assert.equal(s.db.get('SELECT national_rx_code FROM prescriptions WHERE id = ?', rid).national_rx_code, n.data.national_rx_code);
    // hủy đơn cần lý do
    assert.equal((await s.doc.post(`/api/clinical/prescriptions/${rid}/cancel`, {})).status, 400);
    assert.equal((await s.doc.post(`/api/clinical/prescriptions/${rid}/cancel`, { reason: 'kê nhầm' })).status, 200);
    assert.equal(s.db.get('SELECT status FROM prescriptions WHERE id = ?', rid).status, 'cancelled');
  } finally { await s.t.stop(); }
});

test('mẫu đơn và giấy nghỉ ốm / chuyển tuyến', async () => {
  const s = await setup();
  try {
    const para = s.drug({ name: 'Panadol', ai: 'Paracetamol' });
    const tp = await s.doc.post('/api/clinical/templates', { name: 'Cảm cúm', items: [item(para)], advice: 'Nghỉ ngơi' });
    assert.equal(tp.status, 200);
    assert.equal((await s.doc.get('/api/clinical/templates')).data.length, 1);
    assert.equal((await s.doc2.get('/api/clinical/templates')).data.length, 0, 'mẫu riêng không chia sẻ');
    assert.equal((await s.doc2.del(`/api/clinical/templates/${tp.data.id}`)).status, 403);
    assert.equal((await s.doc.del(`/api/clinical/templates/${tp.data.id}`)).status, 200);
    assert.equal((await s.doc.get('/api/clinical/templates')).data.length, 0);

    const { e } = await s.begin(s.patient());
    const url = `/api/clinical/encounters/${e}/documents`;
    assert.equal((await s.doc.post(url, { doc_type: 'sick_leave', from_date: '2026-12-20', to_date: '2026-12-22', employer: 'Cty A' })).status, 400, 'chưa có chẩn đoán');
    await s.setDx(s.doc, e);
    assert.equal((await s.doc.post(url, { doc_type: 'sick_leave', from_date: '2026-12-22', to_date: '2026-12-20', employer: 'Cty A' })).status, 400);
    assert.equal((await s.doc.post(url, { doc_type: 'sick_leave', from_date: '2026-12-01', to_date: '2027-03-01', employer: 'Cty A' })).status, 400, 'vượt số ngày tối đa');
    const sl = await s.doc.post(url, { doc_type: 'sick_leave', from_date: '2026-12-20', to_date: '2026-12-22', employer: 'Cty <A>' });
    assert.equal(sl.status, 200);
    const pr = await s.doc.get(`/api/clinical/documents/${sl.data.id}/print`);
    assert.match(pr.data, /NGHỈ VIỆC HƯỞNG BẢO HIỂM XÃ HỘI/); assert.match(pr.data, /3<\/b> ngày/); assert.ok(pr.data.includes('Cty &lt;A&gt;'));
    const rf = await s.doc.post(url, { doc_type: 'referral', to_facility: 'BV Bạch Mai', reason: 'Cần chụp CT' });
    assert.equal(rf.status, 200);
    assert.match((await s.doc.get(`/api/clinical/documents/${rf.data.id}/print`)).data, /CHUYỂN TUYẾN/);
    assert.equal((await s.doc2.post(`/api/clinical/documents/${rf.data.id}/cancel`, { reason: 'x' })).status, 403);
    assert.equal((await s.doc.post(`/api/clinical/documents/${rf.data.id}/cancel`, { reason: 'nhầm' })).status, 200);
    // bác sĩ không có CCHN không cấp giấy
    const b2 = await s.begin(s.patient(), s.doc2);
    await s.setDx(s.doc2, b2.e);
    assert.equal((await s.doc2.post(`/api/clinical/encounters/${b2.e}/documents`, { doc_type: 'referral', to_facility: 'X', reason: 'Y' })).status, 403);
  } finally { await s.t.stop(); }
});

// ===== Bổ sung: C-1, T-1, T-2, T-3, T-12, TH-10 =====
const crypto2 = require('node:crypto');
const bio = (n) => `/api/clinical/${n}`;

test('C-1: chỉ bác sĩ điều trị / ca chờ cùng chi nhánh / bác sĩ từng khám được xem; còn lại bị chặn', async () => {
  const s = await setup();
  try {
    s.db.run("INSERT OR IGNORE INTO branches(id, code, name) VALUES (2, 'CN02', 'Chi nhánh 2')");
    const pid = s.patient();
    const { e, v } = await s.begin(pid);                       // doc khám lượt của mình, đang examining, chi nhánh 1
    // điều dưỡng/bác sĩ khác cùng chi nhánh: lượt đang examining -> xem được
    assert.equal((await s.nurse.get(bio(`encounters/${e}`))).status, 200);
    assert.equal((await s.doc2.get(bio(`encounters/${e}`))).status, 200);
    // chi nhánh khác: bị chặn
    const nurse2 = await s.t.login('nurse'); await s.t.admin.put(`/api/users/${nurse2.userId}`, { branch_id: 2 });
    assert.equal((await nurse2.get(bio(`encounters/${e}`))).status, 403);
    assert.equal((await nurse2.get(bio(`records/${pid}`))).status, 403);
    assert.equal((await nurse2.get(bio('queue'))).data.some(x => x.id === v), false);
    assert.equal((await nurse2.post(bio(`visits/${v}/open`))).status, 403);
    assert.equal((await nurse2.put(bio(`encounters/${e}/vitals`), { temp: 37 })).status, 403);
    // hoàn tất khám: điều dưỡng/bác sĩ khác không còn xem được; bác sĩ điều trị vẫn xem
    await s.setDx(s.doc, e);
    assert.equal((await s.doc.post(bio(`encounters/${e}/finish`))).status, 200);
    assert.equal((await s.nurse.get(bio(`encounters/${e}`))).status, 403);
    assert.equal((await s.doc2.get(bio(`encounters/${e}`))).status, 403);
    assert.equal((await s.doc.get(bio(`encounters/${e}`))).status, 200);
    // bác sĩ đã từng khám bệnh nhân (cùng chi nhánh) xem được lịch sử lượt cũ
    const pid2 = s.patient();
    const a = await s.begin(pid2); await s.setDx(s.doc, a.e); await s.doc.post(bio(`encounters/${a.e}/finish`));
    const b = await s.begin(pid2, s.doc2); await s.setDx(s.doc2, b.e); await s.doc2.post(bio(`encounters/${b.e}/finish`));
    assert.equal((await s.doc.get(bio(`encounters/${b.e}`))).status, 200);   // doc từng khám pid2
    assert.equal((await s.doc2.get(bio(`encounters/${a.e}`))).status, 200); // doc2 cũng đã từng khám pid2
    // tìm bệnh nhân theo phần patients của khu vực (cùng khu vực 1): thấy, nhưng bệnh án vẫn bị chặn ở trên (phần records chỉ theo điều trị/ca chờ/đã khám)
    const nm = s.db.get('SELECT full_name FROM patients WHERE id = ?', pid).full_name;
    assert.equal((await nurse2.get(bio('records?q=' + encodeURIComponent(nm)))).data.length, 2);   // pid và pid2 cùng tên
  } finally { await s.t.stop(); }
});

test('C-1: truy cập khẩn cấp (phá kính): bắt buộc lý do, có hạn, audit mức cao, quản lý xem lại', async () => {
  const s = await setup();
  try {
    s.db.run("INSERT OR IGNORE INTO branches(id, code, name) VALUES (2, 'CN02', 'Chi nhánh 2')");
    const pid = s.patient();
    const { e } = await s.begin(pid); await s.setDx(s.doc, e); await s.doc.post(bio(`encounters/${e}/finish`));
    const nurse2 = await s.t.login('nurse'); await s.t.admin.put(`/api/users/${nurse2.userId}`, { branch_id: 2 });
    const mgr = await s.t.login('manager');
    assert.equal((await nurse2.get(bio(`encounters/${e}`))).status, 403);
    assert.equal((await nurse2.post(bio('break-glass'), { patient_id: pid })).status, 400);
    assert.equal((await nurse2.post(bio('break-glass'), { patient_id: pid, reason: 'ngắn' })).status, 400);
    assert.equal((await s.recep.post(bio('break-glass'), { patient_id: pid, reason: 'Bệnh nhân cấp cứu, mất ý thức, cần tiền sử dị ứng' })).status, 403);
    const g = await nurse2.post(bio('break-glass'), { patient_id: pid, reason: 'Bệnh nhân cấp cứu, mất ý thức, cần tiền sử dị ứng' });
    assert.equal(g.status, 200, JSON.stringify(g.data));
    assert.ok(new Date(g.data.expires_at) > new Date());
    assert.equal((await nurse2.get(bio(`encounters/${e}`))).status, 200);
    assert.equal((await nurse2.get(bio(`records/${pid}`))).data.encounters.length, 1);
    assert.equal((await nurse2.put(bio(`encounters/${e}/vitals`), { temp: 37 })).status, 403);   // chỉ đọc, không ghi
    const hi = s.db.all("SELECT * FROM audit_log WHERE action = 'break_glass' AND entity_id = ?", String(pid));
    assert.equal(hi.length, 1); assert.match(hi[0].detail, /"level":"high"/);
    assert.ok(s.db.all("SELECT 1 FROM audit_log WHERE action = 'view' AND detail LIKE '%break_glass%'").length >= 1);
    // quản lý (chi nhánh 1 chứa bệnh nhân) xem danh sách và xem xét
    assert.equal((await nurse2.get(bio('break-glass'))).status, 403);
    const list = await mgr.get(bio('break-glass?pending=1'));
    assert.equal(list.status, 200); assert.equal(list.data.length, 1); assert.equal(list.data[0].patient_id, pid);
    assert.equal((await mgr.post(bio(`break-glass/${g.data.grant_id}/review`), { outcome: 'justified' })).status, 400);
    assert.equal((await mgr.post(bio(`break-glass/${g.data.grant_id}/review`), { outcome: 'justified', note: 'Có hồ sơ cấp cứu' })).status, 200);
    assert.equal((await mgr.get(bio('break-glass?pending=1'))).data.length, 0);
    assert.equal((await nurse2.get(bio(`encounters/${e}`))).status, 403);   // xem xét xong thì thu hồi
    // hết hạn
    const g2 = await nurse2.post(bio('break-glass'), { patient_id: pid, reason: 'Cấp cứu lần hai, cần xem đơn thuốc cũ' });
    assert.equal((await nurse2.get(bio(`encounters/${e}`))).status, 200);
    s.db.run("UPDATE clinical_break_glass SET expires_at = ? WHERE id = ?", new Date(Date.now() - 1000).toISOString(), g2.data.grant_id);
    assert.equal((await nurse2.get(bio(`encounters/${e}`))).status, 403);
  } finally { await s.t.stop(); }
});

test('T-1: kết quả CLS: chặn khi bệnh án khóa, ghi người nhập, theo chi nhánh', async () => {
  const s = await setup();
  try {
    s.db.run("INSERT OR IGNORE INTO branches(id, code, name) VALUES (2, 'CN02', 'Chi nhánh 2')");
    const { e } = await s.begin(s.patient()); await s.setDx(s.doc, e);
    const o1 = (await s.doc.post(bio(`encounters/${e}/orders`), { service_id: s.service('XN máu') })).data.id;
    const o2 = (await s.doc.post(bio(`encounters/${e}/orders`), { service_id: s.service('XN nước tiểu') })).data.id;
    const nurse2 = await s.t.login('nurse'); await s.t.admin.put(`/api/users/${nurse2.userId}`, { branch_id: 2 });
    assert.equal((await nurse2.post(bio(`orders/${o1}/result`), { result: 'x' })).status, 403);
    assert.equal((await s.nurse.post(bio(`orders/${o1}/result`), { result: 'Bình thường' })).status, 200);
    assert.equal(s.db.get('SELECT result_by FROM clinical_order_results WHERE visit_service_id = ?', o1).result_by, s.nurse.userId);
    assert.equal((await s.doc.get(bio('orders?status=done'))).data.find(x => x.id === o1).result_by, s.nurse.userId);
    await s.doc.post(bio(`encounters/${e}/finish`));
    const r = await s.doc.post(bio(`orders/${o2}/result`), { result: 'muộn' });
    assert.equal(r.status, 409);
    assert.equal(s.db.get('SELECT status FROM visit_services WHERE id = ?', o2).status, 'ordered');
  } finally { await s.t.stop(); }
});

test('T-2: lưu giá trị cũ khi sửa, trường bắt buộc, băm ký gồm đơn/CLS và verify, addendum chỉ bác sĩ phụ trách', async () => {
  const s = await setup();
  try {
    const para = s.drug({ name: 'Panadol', ai: 'Paracetamol' });
    const { e } = await s.begin(s.patient());
    await s.doc.put(bio(`encounters/${e}`), { dx_primary_icd: 'J06.9', history: 'Ho 2 ngày' });
    await s.doc.put(bio(`encounters/${e}`), { history: 'Ho 3 ngày' });
    const revs = s.db.all('SELECT * FROM clinical_revisions WHERE encounter_id = ? ORDER BY id', e);
    assert.equal(revs.length, 2);
    assert.equal(JSON.parse(revs[1].before_json).history, 'Ho 2 ngày');
    await s.doc.put(bio(`encounters/${e}/vitals`), { temp: 37 });
    assert.equal(s.db.all('SELECT 1 FROM clinical_revisions WHERE encounter_id = ? AND fields = ?', e, 'vitals').length, 1);
    // thiếu lý do khám (trường bắt buộc mặc định)
    await s.doc.put(bio(`encounters/${e}`), { reason: '' });
    const f = await s.doc.post(bio(`encounters/${e}/finish`));
    assert.equal(f.status, 400); assert.match(f.data.error, /lý do khám/);
    await s.doc.put(bio(`encounters/${e}`), { reason: 'Ho' });
    assert.equal((await s.doc.post(bio(`encounters/${e}/prescribe`), { items: [item(para)] })).status, 200);
    assert.equal((await s.doc.post(bio(`encounters/${e}/finish`))).status, 200);
    const sg = await s.doc.post(bio(`encounters/${e}/sign`));
    assert.equal(sg.status, 200);
    const v1 = (await s.doc.get(bio(`encounters/${e}/verify`))).data;
    assert.equal(v1.valid, true); assert.equal(v1.stored_hash, sg.data.content_hash);
    // addendum: bác sĩ khác bị chặn; bác sĩ phụ trách được, và băm lúc ký vẫn hợp lệ
    assert.equal((await s.doc2.post(bio(`encounters/${e}/addendum`), { reason: 'r', content: 'c' })).status, 403);
    assert.equal((await s.doc.post(bio(`encounters/${e}/addendum`), { content: 'c' })).status, 400);
    assert.equal((await s.doc.post(bio(`encounters/${e}/addendum`), { reason: 'Bổ sung', content: 'Ghi chú' })).status, 200);
    assert.equal((await s.doc.get(bio(`encounters/${e}/verify`))).data.valid, true);
    // sửa lén đơn thuốc trong CSDL -> verify báo sai
    s.db.run('UPDATE prescription_items SET days = days + 5 WHERE prescription_id IN (SELECT id FROM prescriptions WHERE visit_id = (SELECT visit_id FROM clinical_encounters WHERE id = ?))', e);
    assert.equal((await s.doc.get(bio(`encounters/${e}/verify`))).data.valid, false);
  } finally { await s.t.stop(); }
});

test('T-3: giấy phép hết hạn/thu hồi (hr_licenses) chặn kê đơn, ký, cấp giấy', async () => {
  const s = await setup();
  try {
    const para = s.drug({ name: 'Panadol', ai: 'Paracetamol' });
    const { e } = await s.begin(s.patient()); await s.setDx(s.doc, e);
    const emp = s.db.run(`INSERT INTO hr_employees(code, user_id, full_name, dob, national_id_enc, national_id_hash, position, join_date) VALUES (?,?,?,?,?,?,?,?)`,
      'NV-T3', s.doc.userId, 'BS T3', '1980-01-01', 'x', crypto2.randomUUID(), 'Bác sĩ', '2020-01-01').id;
    const lic = s.db.run("INSERT INTO hr_licenses(employee_id, type, number, expires_at, status) VALUES (?,?,?,?,?)", emp, 'CCHN', 'CCHN-001234', '2000-01-01', 'active').id;
    assert.equal((await s.doc.post(bio(`encounters/${e}/prescribe`), { items: [item(para)] })).status, 403);
    assert.equal((await s.doc.post(bio(`encounters/${e}/documents`), { doc_type: 'referral', to_facility: 'BV A', reason: 'x' })).status, 403);
    s.db.run("UPDATE hr_licenses SET expires_at = '2999-01-01', status = 'revoked' WHERE id = ?", lic);
    assert.equal((await s.doc.post(bio(`encounters/${e}/prescribe`), { items: [item(para)] })).status, 403);
    s.db.run("UPDATE hr_licenses SET status = 'active' WHERE id = ?", lic);
    assert.equal((await s.doc.post(bio(`encounters/${e}/prescribe`), { items: [item(para)] })).status, 200);
    assert.equal((await s.doc.post(bio(`encounters/${e}/finish`))).status, 200);
    s.db.run("UPDATE hr_licenses SET status = 'revoked' WHERE id = ?", lic);
    assert.equal((await s.doc.post(bio(`encounters/${e}/sign`))).status, 403);
    s.db.run("UPDATE hr_licenses SET status = 'active' WHERE id = ?", lic);
    assert.equal((await s.doc.post(bio(`encounters/${e}/sign`))).status, 200);
  } finally { await s.t.stop(); }
});

test('T-12: admin không tự động có quyền lâm sàng (cần vai trò doctor + giấy phép)', async () => {
  const s = await setup();
  try {
    const para = s.drug({ name: 'Panadol', ai: 'Paracetamol' });
    const { e, v } = await s.begin(s.patient()); await s.setDx(s.doc, e);
    const A = s.t.admin;
    assert.equal((await A.get(bio('queue'))).status, 403);
    assert.equal((await A.get(bio(`encounters/${e}`))).status, 403);
    assert.equal((await A.post(bio(`encounters/${e}/prescribe`), { items: [item(para)] })).status, 403);
    assert.equal((await A.post(bio(`encounters/${e}/sign`))).status, 403);
    assert.equal((await A.post(bio(`encounters/${e}/documents`), { doc_type: 'referral' })).status, 403);
    assert.equal((await A.post(bio(`visits/${v}/start`))).status, 403);
    assert.equal((await A.get(bio('records?q=ab'))).status, 403);
    // admin có thêm vai trò doctor nhưng không phải bác sĩ phụ trách và chưa có giấy phép -> vẫn không được ghi
    const dadmin = await s.t.login('admin', 'doctor');
    assert.equal((await dadmin.post(bio(`encounters/${e}/prescribe`), { items: [item(para)] })).status, 403);
    // việc quản trị vẫn dùng được
    assert.equal((await A.get(bio(`records/${s.db.get('SELECT patient_id FROM clinical_encounters WHERE id = ?', e).patient_id}/access-log`))).status, 200);
  } finally { await s.t.stop(); }
});

test('TH-10: chronic chỉ khi ICD chính thuộc danh mục mạn tính; ngày tối đa vẫn theo luật', async () => {
  const s = await setup();
  try {
    const para = s.drug({ name: 'Metformin', ai: 'Metformin', strength: '500mg' });
    const { e } = await s.begin(s.patient());
    await s.doc.put(bio(`encounters/${e}`), { dx_primary_icd: 'J06.9' });
    const bad = await s.doc.post(bio(`encounters/${e}/prescribe`), { chronic: true, items: [item(para, { days: 60 })] });
    assert.equal(bad.status, 400); assert.match(bad.data.error, /mạn tính/);
    assert.equal((await s.doc.post(bio(`encounters/${e}/check-rx`), { chronic: true, items: [item(para, { days: 60 })] })).status, 400);
    await s.doc.put(bio(`encounters/${e}`), { dx_primary_icd: 'E11.9' });
    assert.equal((await s.doc.post(bio(`encounters/${e}/check-rx`), { chronic: true, items: [item(para, { days: 90 })] })).status, 200);
    assert.equal((await s.doc.post(bio(`encounters/${e}/prescribe`), { chronic: true, items: [item(para, { days: 90 })] })).status, 200);
    // không cờ chronic: vẫn tối đa 30 ngày dù ICD mạn tính
    assert.equal((await s.doc.post(bio(`encounters/${e}/prescribe`), { items: [item(s.drug({ name: 'M2', ai: 'Gliclazide' }), { days: 60 })] })).status, 400);
  } finally { await s.t.stop(); }
});
// ---------- Kỹ thuật viên: xét nghiệm & CĐHA ----------
async function labSetup() {
  const s = await setup();
  s.tech = await s.t.login('technician');
  await s.t.admin.put(`/api/users/${s.tech.userId}`, { practice_license_no: 'KTV-0001' });
  s.tech2 = await s.t.login('technician');
  await s.t.admin.put(`/api/users/${s.tech2.userId}`, { practice_license_no: 'KTV-0002' });
  s.tech3 = await s.t.login('technician');           // chưa có giấy phép
  s.svc = (cat, name = 'XN máu') => s.db.run('INSERT INTO services(code, name, category, price) VALUES (?,?,?,?)', `L${Date.now() % 1e7}${Math.floor(Math.random() * 1e4)}`, name, cat, 50000).id;
  s.order = async (cat = 'lab', extra = {}) => {
    const pid = s.patient({ name: 'Lê Văn Mẫu', allergy: 'Penicillin' });
    s.db.run("UPDATE patients SET medical_history = 'Tiểu đường', insurance_no = 'DN4797912345678', national_id_hash = 'h' WHERE id = ?", pid);
    const { e } = await s.begin(pid);
    const o = await s.doc.post(`/api/clinical/encounters/${e}/orders`, { service_id: s.svc(cat), note: 'Nhịn đói', dx_hint: 'Nghi tiểu đường', ...extra });
    assert.equal(o.status, 200, JSON.stringify(o.data));
    return { id: o.data.id, e, pid };
  };
  return s;
}
const L = (id, p = '') => `/api/clinical/lab/${id}${p}`;

test('KTV: chỉ thấy thông tin tối thiểu; 403 khi xem bệnh án/đơn thuốc; admin bị 403', async () => {
  const s = await labSetup();
  try {
    const { id, e } = await s.order();
    const wl = await s.tech.get('/api/clinical/lab/worklist');
    assert.equal(wl.status, 200);
    const row = wl.data.find(x => x.id === id);
    assert.ok(row); assert.equal(row.stage, 'ordered'); assert.equal(row.order_note, 'Nhịn đói'); assert.equal(row.dx_hint, 'Nghi tiểu đường'); assert.equal(row.birth_year, '1980');
    const raw = JSON.stringify(wl.data);
    for (const bad of ['Penicillin', 'allergy', 'medical_history', 'Tiểu đường', 'DN4797912345678', 'insurance', 'national_id', 'address', 'phone', '1 Lê Lợi'])
      assert.ok(!raw.includes(bad), 'lộ ' + bad);
    const det = JSON.stringify((await s.tech.get(L(id))).data);
    assert.ok(!det.includes('Penicillin') && !det.includes('DN4797912345678'));
    for (const url of [`/api/clinical/encounters/${e}`, '/api/clinical/queue', '/api/clinical/records?q=Le', '/api/clinical/orders', '/api/clinical/drugs', '/api/clinical/prescriptions/1/print', '/api/clinical/templates'])
      assert.equal((await s.tech.get(url)).status, 403, url);
    assert.equal((await s.tech.post('/api/clinical/break-glass', { patient_id: 1, reason: 'khẩn cấp xem hồ sơ bệnh nhân' })).status, 403, 'KTV không phá kính');
    assert.equal((await s.tech.post(`/api/clinical/encounters/${e}/orders`, { service_id: 1 })).status, 403);
    // admin không có quyền ngoại lệ
    for (const url of ['/api/clinical/lab/worklist', '/api/clinical/queue', '/api/clinical/records?q=Le', `/api/clinical/encounters/${e}`, '/api/clinical/break-glass'])
      assert.equal((await s.t.admin.get(url)).status, 403, url);
    assert.equal((await s.t.admin.post(L(id, '/collect'))).status, 403);
    assert.equal((await s.nurse.get('/api/clinical/lab/worklist')).status, 403);
    assert.equal((await s.recep.get('/api/clinical/lab/worklist')).status, 403);
    // break-glass chỉ cho doctor/nurse; quản lý xem lại; admin 403
    assert.equal((await s.t.admin.post('/api/clinical/break-glass', { patient_id: 1, reason: 'khẩn cấp xem hồ sơ bệnh nhân' })).status, 403);
    assert.equal((await s.nurse.post('/api/clinical/break-glass', { patient_id: row ? s.db.get('SELECT id FROM patients LIMIT 1').id : 1, reason: 'khẩn cấp xem hồ sơ bệnh nhân' })).status, 200);
  } finally { await s.t.stop(); }
});

test('KTV: nhận mẫu → làm → nhập kết quả theo chỉ số → bác sĩ chỉ định thấy; cờ tự tính', async () => {
  const s = await labSetup();
  try {
    const { id } = await s.order();
    assert.equal((await s.tech.post(L(id, '/start'))).status, 409, 'chưa nhận mẫu');
    assert.equal((await s.tech.post(L(id, '/result'), { values: [{ name: 'Glucose', value: '5' }] })).status, 409, 'chưa nhận mẫu');
    const c = await s.tech.post(L(id, '/collect'));
    assert.equal(c.status, 200); assert.match(c.data.sample_code, /^MS\d{8}-\d{4}$/); assert.equal(c.data.barcode, c.data.sample_code);
    assert.equal((await s.tech2.post(L(id, '/collect'))).status, 409);
    const lab = s.db.get('SELECT * FROM clinical_lab_orders WHERE visit_service_id = ?', id);
    assert.equal(lab.collected_by, s.tech.userId); assert.ok(lab.collected_at);
    const id2 = (await s.order()).id;
    assert.notEqual((await s.tech.post(L(id2, '/collect'))).data.sample_code, c.data.sample_code);
    assert.equal((await s.tech.post(L(id, '/start'))).status, 200);
    assert.equal((await s.tech.get('/api/clinical/lab/worklist?stage=in_progress')).data.filter(x => x.id === id).length, 1);
    // bác sĩ chưa thấy giá trị khi chưa trả
    assert.equal((await s.doc.get(L(id))).data.values, undefined);
    assert.equal((await s.tech.post(L(id, '/result'), { values: [] })).status, 400);
    assert.equal((await s.tech.post(L(id, '/result'), { values: [{ name: 'X', value: '1', ref_low: 'abc' }] })).status, 400);
    const vals = [
      { name: 'Glucose', value: '5,2', unit: 'mmol/L', ref_low: 3.9, ref_high: 6.4, crit_low: 2.2, crit_high: 25 },
      { name: 'Creatinin', value: '150', unit: 'µmol/L', ref_low: 62, ref_high: 106 },
      { name: 'K+', value: '3.1', unit: 'mmol/L', ref_low: 3.5, ref_high: 5.0 },
    ];
    const rs = await s.tech.post(L(id, '/result'), { values: vals });
    assert.equal(rs.status, 200, JSON.stringify(rs.data)); assert.equal(rs.data.stage, 'approved');
    const d = (await s.doc.get(L(id))).data;
    assert.deepEqual(d.values.map(v => v.flag), ['N', 'H', 'L']);
    assert.equal((await s.db.get('SELECT status FROM visit_services WHERE id = ?', id)).status, 'done');
    assert.ok(s.db.get('SELECT result FROM visit_services WHERE id = ?', id).result.includes('Creatinin'));
    assert.equal(s.db.get('SELECT result_by FROM clinical_order_results WHERE visit_service_id = ?', id).result_by, s.tech.userId);
    assert.equal((await s.doc.get('/api/clinical/lab/alerts')).data.length, 0, 'không nguy kịch');
    // bác sĩ khác: ca đã xong và không phải bác sĩ chỉ định -> không thấy
    s.db.run("UPDATE visits SET status = 'done'");
    assert.equal((await s.doc2.get(L(id))).status, 404);
    assert.equal((await s.tech.post(L(id, '/result'), { values: vals })).status, 409, 'không nhập đè kết quả đã trả');
    assert.ok(s.db.get("SELECT 1 FROM audit_log WHERE action = 'lab_release'"));
    // lọc theo ngày / chi nhánh
    assert.equal((await s.tech.get('/api/clinical/lab/worklist?date=xx')).status, 400);
    assert.equal((await s.tech.get('/api/clinical/lab/worklist?date=2000-01-01')).data.length, 0);
    assert.equal((await s.tech.get('/api/clinical/lab/worklist?branch_id=2')).status, 403);
    assert.equal((await s.tech.get('/api/clinical/lab/worklist?stage=approved&category=lab')).data.length, 1);
  } finally { await s.t.stop(); }
});

test('KTV: CĐHA cần kết luận; dịch vụ ngoài lab/imaging không vào danh sách', async () => {
  const s = await labSetup();
  try {
    const { id } = await s.order('imaging');
    const other = await s.order('procedure');
    const wl = (await s.tech.get('/api/clinical/lab/worklist')).data;
    assert.ok(wl.some(x => x.id === id) && !wl.some(x => x.id === other.id));
    assert.equal((await s.tech.post(L(other.id, '/collect'))).status, 404);
    await s.tech.post(L(id, '/collect'));
    assert.equal((await s.tech.post(L(id, '/result'), { description: 'Gan đồng nhất' })).status, 400);
    assert.equal((await s.tech.post(L(id, '/result'), { description: 'Gan đồng nhất', conclusion: 'Chưa thấy bất thường' })).status, 200);
    const d = (await s.doc.get(L(id))).data;
    assert.equal(d.conclusion, 'Chưa thấy bất thường'); assert.equal(d.values.length, 0);
  } finally { await s.t.stop(); }
});

test('KTV: giấy phép hợp lệ khi trả; bước duyệt: người nhập ≠ người duyệt', async () => {
  const s = await labSetup();
  try {
    const { id } = await s.order();
    await s.tech3.post(L(id, '/collect'));
    const v = { values: [{ name: 'Glucose', value: '5', unit: 'mmol/L' }] };
    assert.equal((await s.tech3.post(L(id, '/result'), v)).status, 403, 'chưa có giấy phép');
    assert.equal(s.db.get('SELECT stage FROM clinical_lab_orders WHERE visit_service_id = ?', id).stage, 'collected', 'không để dở dang');
    // bật bước duyệt
    s.db.run("INSERT INTO settings(key, value) VALUES ('clinical.lab_require_approval', '1')");
    const rs = await s.tech3.post(L(id, '/result'), v);
    assert.equal(rs.status, 200); assert.equal(rs.data.stage, 'resulted');
    assert.equal((await s.doc.get(L(id))).data.values, undefined, 'chưa duyệt thì bác sĩ chưa thấy giá trị');
    assert.equal(s.db.get('SELECT status FROM visit_services WHERE id = ?', id).status, 'ordered');
    assert.equal((await s.tech3.post(L(id, '/approve'))).status, 403, 'tự duyệt');
    assert.equal((await s.tech.post(L(id, '/approve'))).status, 200);
    assert.equal((await s.doc.get(L(id))).data.values.length, 1);
    assert.equal(s.db.get('SELECT approved_by FROM clinical_lab_orders WHERE visit_service_id = ?', id).approved_by, s.tech.userId);
    // người duyệt chưa có giấy phép -> không duyệt được
    const id2 = (await s.order()).id;
    await s.tech.post(L(id2, '/collect'));
    await s.tech.post(L(id2, '/result'), v);
    assert.equal((await s.tech3.post(L(id2, '/approve'))).status, 403, 'người duyệt chưa có giấy phép');
  } finally { await s.t.stop(); }
});

test('KTV: kết quả nguy kịch tạo cảnh báo cho bác sĩ chỉ định; đính chính cần lý do và lưu bản cũ', async () => {
  const s = await labSetup();
  try {
    const { id } = await s.order();
    await s.tech.post(L(id, '/collect'));
    const rs = await s.tech.post(L(id, '/result'), { values: [{ name: 'K+', value: '7.2', unit: 'mmol/L', ref_low: 3.5, ref_high: 5, crit_low: 2.5, crit_high: 6.5 }] });
    assert.equal(rs.status, 200);
    const al = (await s.doc.get('/api/clinical/lab/alerts?open=1')).data;
    assert.equal(al.length, 1); assert.match(al[0].message, /nguy kịch/); assert.match(al[0].message, /K\+ 7\.2/);
    assert.equal((await s.doc2.get('/api/clinical/lab/alerts')).data.length, 0, 'chỉ bác sĩ chỉ định nhận');
    assert.equal((await s.doc2.post(`/api/clinical/lab/alerts/${al[0].id}/ack`, {})).status, 404);
    assert.equal((await s.tech.get(L(id))).data.critical, true);
    assert.equal((await s.doc.post(`/api/clinical/lab/alerts/${al[0].id}/ack`, { note: 'đã xử trí' })).status, 200);
    assert.equal((await s.doc.get('/api/clinical/lab/alerts?open=1')).data.length, 0);
    // đính chính
    const fix = { values: [{ name: 'K+', value: '4.1', unit: 'mmol/L', ref_low: 3.5, ref_high: 5, crit_low: 2.5, crit_high: 6.5 }] };
    assert.equal((await s.tech2.post(L(id, '/correct'), fix)).status, 400, 'thiếu lý do');
    assert.equal((await s.tech3.post(L(id, '/correct'), { ...fix, reason: 'Mẫu bị tán huyết' })).status, 403, 'cần giấy phép');
    assert.equal((await s.doc.post(L(id, '/correct'), { ...fix, reason: 'Mẫu bị tán huyết' })).status, 403, 'bác sĩ không sửa kết quả');
    assert.equal((await s.tech2.post(L(id, '/correct'), { ...fix, reason: 'Mẫu bị tán huyết' })).status, 200);
    const d = (await s.doc.get(L(id))).data;
    assert.equal(d.values[0].value, '4.1'); assert.equal(d.corrected_count, 1); assert.equal(d.critical, false);
    assert.equal(d.corrections[0].reason, 'Mẫu bị tán huyết');
    const c = s.db.get('SELECT before_json FROM clinical_lab_corrections');
    assert.equal(JSON.parse(c.before_json).values[0].value, '7.2');
    assert.ok(s.db.get('SELECT result FROM visit_services WHERE id = ?', id).result.startsWith('[Đính chính]'));
    // chỉ định đã nhận mẫu thì bác sĩ không hủy trực tiếp
    const o2 = await s.order(); await s.tech.post(L(o2.id, '/collect'));
    assert.equal((await s.doc.post(`/api/clinical/orders/${o2.id}/cancel`, { reason: 'nhầm' })).status, 409);
    assert.equal((await s.nurse.post(`/api/clinical/orders/${o2.id}/result`, { result: 'x' })).status, 409);
  } finally { await s.t.stop(); }
});

// ===================== Đợt phase 4: tính năng mở rộng (KB-03..KB-26) =====================
const A = '/api/clinical';
const b64 = (buf) => Buffer.from(buf).toString('base64');

test('KB-03/04/06: gợi ý triệu chứng, khám theo hệ cơ quan, mẫu bệnh án theo chuyên khoa', async () => {
  const s = await setup();
  try {
    assert.equal((await s.doc.get(`${A}/symptoms?q=d`)).data.length, 0, 'dưới 2 ký tự không gợi ý');
    assert.ok((await s.doc.get(`${A}/symptoms?q=${encodeURIComponent('đau')}`)).data.includes('Đau đầu'));
    assert.ok((await s.doc.get(`${A}/symptoms?q=dau%20d`)).data.includes('Đau đầu'), 'không dấu');
    assert.equal((await s.recep.get(`${A}/symptoms?q=ho`)).status, 403);
    const { e } = await s.begin(s.patient());
    // KB-04
    const sys = (await s.doc.get(`${A}/exam-systems`)).data;
    const normal = sys.find(x => x.key === 'cardio').normal;
    const r1 = await s.doc.put(`${A}/encounters/${e}/structured`, { exam_json: { cardio: { normal: true, text: normal }, resp: { normal: false, text: 'Ran ẩm đáy phổi phải' } } });
    assert.equal(r1.status, 200, JSON.stringify(r1.data));
    const enc = (await s.doc.get(`${A}/encounters/${e}`)).data.encounter;
    assert.equal(enc.exam_json.cardio.normal, true); assert.equal(enc.exam_json.resp.normal, false);
    assert.match(enc.exam, /Tim mạch: Tim đều/); assert.match(enc.exam, /Hô hấp: Ran ẩm.*\[khác chuẩn\]/);
    assert.equal((await s.doc.put(`${A}/encounters/${e}/structured`, { exam_json: { resp: { normal: false, text: '' } } })).status, 400, 'khác thường cần mô tả');
    // KB-06: >= 8 mẫu dựng sẵn; đổi mẫu không mất dữ liệu trùng trường
    const tpls = (await s.doc.get(`${A}/enc-templates`)).data;
    assert.ok(tpls.length >= 8 && tpls.every(t => t.fields.length > 0));
    const noi = tpls.find(t => t.name === 'Nội tổng quát'), nhi = tpls.find(t => t.name === 'Nhi khoa');
    await s.doc.put(`${A}/encounters/${e}/structured`, { template_id: noi.id, form_data: { onset: '2 ngày', pain_scale: 4, appetite: 'kém' } });
    await s.doc.put(`${A}/encounters/${e}/structured`, { template_id: nhi.id, form_data: { fever_days: 2 } });
    const e2 = (await s.doc.get(`${A}/encounters/${e}`)).data.encounter;
    assert.equal(e2.form_template.name, 'Nhi khoa');
    assert.equal(e2.form_data.onset, '2 ngày'); assert.equal(e2.form_data.appetite, 'kém'); assert.equal(e2.form_data.fever_days, 2); assert.equal(e2.form_data.pain_scale, 4);
    // tạo mẫu mới không cần lập trình; sửa mẫu không đổi bệnh án đã lưu
    const nm = await s.doc.post(`${A}/enc-templates`, { name: 'Mẫu thử', specialty: 'thu', fields: [{ key: 'onset', label: 'Khởi phát', type: 'text' }, { key: 'x1', label: 'Chọn', type: 'select', options: ['a', 'b'] }] });
    assert.equal(nm.status, 200);
    assert.equal((await s.doc.post(`${A}/enc-templates`, { name: 'Sai', fields: [{ key: 'A B', label: 'x' }] })).status, 400);
    assert.equal((await s.doc.post(`${A}/enc-templates`, { name: 'Sai', fields: [{ key: 'k', label: 'x', type: 'select', options: ['a'] }] })).status, 400);
    await s.doc.put(`${A}/encounters/${e}/structured`, { template_id: nm.data.id });
    await s.doc.put(`${A}/enc-templates/${nm.data.id}`, { fields: [{ key: 'onset', label: 'ĐỔI NHÃN', type: 'text' }] });
    const snap = (await s.doc.get(`${A}/encounters/${e}`)).data.encounter.form_template;
    assert.equal(snap.fields.length, 2); assert.equal(snap.fields[0].label, 'Khởi phát');
    assert.equal((await s.recep.get(`${A}/enc-templates`)).status, 403);
    // bệnh án in được (có phần khám theo hệ cơ quan)
    const pr = await s.doc.get(`${A}/encounters/${e}/print`);
    assert.equal(pr.status, 200); assert.match(pr.data, /BỆNH ÁN NGOẠI TRÚ/); assert.match(pr.data, /khác chuẩn/);
    // khóa: không đổi cấu trúc khi đã hoàn tất
    await s.setDx(s.doc, e);
    assert.equal((await s.doc.post(`${A}/encounters/${e}/finish`, {})).status, 200);
    assert.equal((await s.doc.put(`${A}/encounters/${e}/structured`, { pregnancy: 'no' })).status, 409);
  } finally { await s.t.stop(); }
});

test('KB-08/10: sao chép từ lượt khám trước phải rà soát; xem phiên bản; xuất nhật ký bệnh án', async () => {
  const s = await setup();
  try {
    const pid = s.patient();
    const a = await s.begin(pid);
    await s.doc.put(`${A}/encounters/${a.e}`, { history: 'Ho 2 ngày, sốt nhẹ', dx_primary_icd: 'J06.9', reason: 'Ho' });
    await s.doc.post(`${A}/encounters/${a.e}/finish`, {});
    const b = await s.begin(pid);
    const cp = await s.doc.post(`${A}/encounters/${b.e}/copy-from`, { source_id: a.e, fields: ['history'] });
    assert.equal(cp.status, 200); assert.equal(cp.data.needs_review, true);
    assert.equal((await s.doc.get(`${A}/encounters/${b.e}`)).data.encounter.history, 'Ho 2 ngày, sốt nhẹ');
    await s.doc.put(`${A}/encounters/${b.e}`, { dx_primary_icd: 'J06.9', reason: 'Tái khám' });
    const f1 = await s.doc.post(`${A}/encounters/${b.e}/finish`, {});
    assert.equal(f1.status, 409, 'chưa rà soát nội dung sao chép'); assert.match(f1.data.error, /rà soát/);
    assert.equal((await s.doc2.post(`${A}/encounters/${b.e}/copy-from`, { source_id: a.e })).status, 403);
    assert.equal((await s.doc.post(`${A}/encounters/${b.e}/copy-from`, { source_id: a.e, fields: ['x'] })).status, 400);
    await s.doc.put(`${A}/encounters/${b.e}/structured`, { reviewed_copy: true });
    assert.equal((await s.doc.post(`${A}/encounters/${b.e}/finish`, {})).status, 200);
    // lượt khác bệnh nhân không sao chép được
    const c = await s.begin(s.patient());
    assert.equal((await s.doc.post(`${A}/encounters/${c.e}/copy-from`, { source_id: a.e })).status, 404);
    // phiên bản (KB-10): giá trị cũ xem lại được; bản lưu trong CSDL được mã hóa
    const revs = (await s.doc.get(`${A}/encounters/${b.e}/revisions`)).data;
    assert.ok(revs.revisions.some(x => x.fields.startsWith('copy:') && 'history' in x.before));
    // nhật ký theo bệnh án + CSV; chỉ quản lý/admin
    const mgr = await s.t.login('manager');
    assert.equal((await s.doc.get(`${A}/encounters/${b.e}/audit-log`)).status, 403);
    const log = await mgr.get(`${A}/encounters/${b.e}/audit-log`);
    assert.equal(log.status, 200); assert.ok(log.data.some(x => x.action === 'copy_forward'));
    const csv = await mgr.get(`${A}/encounters/${b.e}/audit-log?format=csv`);
    assert.equal(csv.status, 200); assert.match(csv.data, /copy_forward/);
  } finally { await s.t.stop(); }
});

test('KB-09: tệp đính kèm: tải theo phần, định dạng, kích thước, mã hóa khi lưu, nhật ký', async () => {
  const s = await setup();
  try {
    const { e } = await s.begin(s.patient());
    const pdf = Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(1_500_000, 7)]);   // 2 phần
    const init = await s.doc.post(`${A}/encounters/${e}/attachments`, { name: 'xn.pdf', size: pdf.length });
    assert.equal(init.status, 200); assert.equal(init.data.parts, 2);
    const id = init.data.id;
    assert.equal((await s.doc.post(`${A}/attachments/${id}/complete`)).status, 400, 'thiếu phần');
    // sau lần thất bại tệp bị hủy: khởi tạo lại
    const init2 = await s.doc.post(`${A}/encounters/${e}/attachments`, { name: 'xn.pdf', size: pdf.length });
    const id2 = init2.data.id;
    for (let n = 0; n < 2; n++) assert.equal((await s.doc.put(`${A}/attachments/${id2}/parts/${n}`, { data: b64(pdf.subarray(n * 1_000_000, (n + 1) * 1_000_000)) })).status, 200);
    assert.equal((await s.doc.put(`${A}/attachments/${id2}/parts/5`, { data: b64('x') })).status, 400);
    assert.equal((await s.doc2.put(`${A}/attachments/${id2}/parts/0`, { data: b64('x') })).status, 403);
    assert.equal((await s.doc.post(`${A}/attachments/${id2}/complete`)).status, 200);
    const stored = s.db.get('SELECT data_enc FROM clinical_attachment_parts WHERE attachment_id = ? AND n = 0', id2).data_enc;
    assert.ok(!stored.includes(b64(pdf.subarray(0, 40))), 'tệp phải được mã hóa khi lưu');
    const got = await s.doc.get(`${A}/encounters/${e}/attachments`);
    assert.equal(got.data.length, 1); assert.equal(got.data[0].size, pdf.length);
    assert.ok(s.db.get("SELECT 1 FROM audit_log WHERE action = 'attachment_upload'"));
    await s.doc.get(`${A}/attachments/${id2}/download`);
    assert.ok(s.db.get("SELECT 1 FROM audit_log WHERE action = 'attachment_download'"), 'mỗi lần tải được ghi nhật ký');
    // định dạng / kích thước / nội dung giả mạo
    assert.equal((await s.doc.post(`${A}/encounters/${e}/attachments`, { name: 'virus.exe', size: 10 })).status, 400);
    assert.equal((await s.doc.post(`${A}/encounters/${e}/attachments`, { name: 'x.html', size: 10 })).status, 400);
    assert.equal((await s.doc.post(`${A}/encounters/${e}/attachments`, { name: 'big.pdf', size: 21 * 1024 * 1024 })).status, 413);
    assert.equal((await s.doc.post(`${A}/encounters/${e}/attachments`, { name: 'ok.pdf', size: 20 * 1024 * 1024 })).status, 200, 'đúng 20 MB được phép');
    const fake = await s.doc.post(`${A}/encounters/${e}/attachments`, { name: 'fake.png', size: 20 });
    await s.doc.put(`${A}/attachments/${fake.data.id}/parts/0`, { data: b64('not really a png....') });
    assert.equal((await s.doc.post(`${A}/attachments/${fake.data.id}/complete`)).status, 400, 'nội dung không khớp định dạng');
    // người không có quyền xem bệnh án không tải được; xóa cần lý do
    const other = await s.t.login('doctor');
    s.db.run("UPDATE visits SET status = 'done'");
    assert.equal((await other.get(`${A}/attachments/${id2}/download`)).status, 403);
    assert.equal((await s.doc.post(`${A}/attachments/${id2}/delete`, {})).status, 400);
    assert.equal((await s.doc.post(`${A}/attachments/${id2}/delete`, { reason: 'tải nhầm' })).status, 200);
    assert.equal((await s.doc.get(`${A}/attachments/${id2}/download`)).status, 404);
  } finally { await s.t.stop(); }
});

test('KB-12/14: liều theo cân nặng, cảnh báo liều tối đa/ngày, dị ứng mới vào hồ sơ có hiệu lực ngay', async () => {
  const s = await setup();
  try {
    const para = s.drug({ name: 'Panadol', ai: 'Paracetamol', strength: '500mg' });
    const amox = s.drug({ name: 'Amoxicillin 500', ai: 'Amoxicillin', strength: '500mg' });
    const kid = s.patient({ dob: '2020-03-01', name: 'Bé An' });
    const { e } = await s.begin(kid);
    await s.setDx(s.doc, e);
    // chưa có cân nặng
    assert.equal((await s.doc.post(`${A}/encounters/${e}/dose-calc`, { drug_id: para, mg_per_kg: 15, times_per_day: 3, days: 5 })).status, 400);
    await s.nurse.put(`${A}/encounters/${e}/vitals`, { weight: 20, height: 110 });
    const dc = await s.doc.post(`${A}/encounters/${e}/dose-calc`, { drug_id: para, mg_per_kg: 15, times_per_day: 3, days: 5 });
    assert.equal(dc.status, 200, JSON.stringify(dc.data));
    assert.equal(dc.data.per_dose_mg, 300); assert.equal(dc.data.per_dose_units, 0.5); assert.equal(dc.data.quantity, 8);   // ceil(0.5*3*5)=8
    assert.equal(dc.data.warnings.length, 0);
    // kê theo mg/kg: 0,5 viên x 3 lần x 5 ngày -> 8 viên (làm tròn lên)
    const ok = await s.doc.post(`${A}/encounters/${e}/prescribe`, { items: [{ drug_id: para, mg_per_kg: 15, times_per_day: 3, days: 5, route: 'uống' }] });
    assert.equal(ok.status, 200, JSON.stringify(ok.data));
    const it = s.db.get('SELECT i.quantity FROM prescription_items i JOIN prescriptions p ON p.id = i.prescription_id WHERE p.visit_id = (SELECT visit_id FROM clinical_encounters WHERE id = ?) AND i.drug_id = ?', e, para);
    assert.equal(it.quantity, 8);
    // vượt liều tối đa theo cân nặng: 2 viên x 4 lần = 4000 mg/ngày > 60 mg/kg x 20 kg = 1200
    const body = { items: [{ drug_id: amox, per_dose: 1, times_per_day: 3, days: 5, route: 'uống' }, { drug_id: para, per_dose: 2, times_per_day: 4, days: 3, route: 'uống' }] };
    const chk = await s.doc.post(`${A}/encounters/${e}/check-rx`, body);
    const w = chk.data.warnings.find(x => x.kind === 'max_dose');
    assert.ok(w && w.blocking && /vượt mức tối đa/.test(w.message), JSON.stringify(chk.data));
    // vượt liều là cảnh báo chặn: thiếu lý do thì chưa kê; ghi lý do thì kê được
    const held = await s.doc.post(`${A}/encounters/${e}/prescribe`, body);
    assert.equal(held.data.needs_confirmation, true); assert.ok(held.data.required_keys.includes(w.key));
    const sent = await s.doc.post(`${A}/encounters/${e}/prescribe`, { ...body, override_reasons: { [w.key]: 'Đã cân nhắc lâm sàng, theo dõi sát' } });
    assert.equal(sent.status, 200); assert.equal(sent.data.ok, true);
    assert.ok(s.db.get('SELECT 1 FROM clinical_alert_overrides WHERE alert_key = ? AND reason IS NOT NULL', w.key), 'lý do vượt liều được lưu');
    // người lớn: tối đa 4 g/ngày
    const adult = await s.begin(s.patient());
    await s.setDx(s.doc, adult.e);
    const a4 = await s.doc.post(`${A}/encounters/${adult.e}/check-rx`, { items: [{ drug_id: para, per_dose: 2, times_per_day: 4, days: 3, route: 'uống' }] });
    assert.ok(!a4.data.warnings.some(x => x.kind === 'max_dose'), '2 viên x 4 lần = 4000 mg chưa vượt');
    const a6 = await s.doc.post(`${A}/encounters/${adult.e}/check-rx`, { items: [{ drug_id: para, per_dose: 3, times_per_day: 4, days: 3, route: 'uống' }] });
    assert.ok(a6.data.warnings.some(x => x.kind === 'max_dose'), '3 viên x 4 lần = 6000 mg vượt 4 g/ngày');
  } finally { await s.t.stop(); }
});

test('KB-14: ghi dị ứng mới vào hồ sơ bệnh nhân và cảnh báo ngay', async () => {
  const s = await setup();
  try {
    const amox = s.drug({ name: 'Amoxicillin 500', ai: 'Amoxicillin', strength: '500mg' });
    const pid = s.patient();
    const { e } = await s.begin(pid);
    await s.setDx(s.doc, e);
    assert.equal((await s.doc.post(`${A}/encounters/${e}/allergy`, { text: '' })).status, 400);
    const r1 = await s.doc.post(`${A}/encounters/${e}/allergy`, { text: 'Penicillin' });
    assert.equal(r1.status, 200); assert.match(r1.data.allergy, /Penicillin/);
    assert.match(s.db.get('SELECT allergy FROM patients WHERE id = ?', pid).allergy, /Penicillin/);
    await s.doc.post(`${A}/encounters/${e}/allergy`, { text: 'penicillin' });   // không lặp
    assert.equal(s.db.get('SELECT allergy FROM patients WHERE id = ?', pid).allergy.split(';').length, 1);
    const chk = await s.doc.post(`${A}/encounters/${e}/check-rx`, { items: [{ drug_id: amox, per_dose: 1, times_per_day: 3, days: 5, route: 'uống' }] });
    assert.ok(chk.data.warnings.some(x => x.kind === 'allergy' && x.blocking));
    assert.ok(s.db.get("SELECT 1 FROM audit_log WHERE action = 'add_allergy'"));
    assert.equal((await s.recep.post(`${A}/encounters/${e}/allergy`, { text: 'x' })).status, 403);
  } finally { await s.t.stop(); }
});

test('KB-11/16: tồn kho khi kê, thuốc ngừng/hết hàng được đánh dấu khi áp dụng đơn mẫu và kê lại', async () => {
  const s = await setup();
  try {
    const d1 = s.drug({ name: 'Thuốc A', ai: 'Paracetamol' }), d2 = s.drug({ name: 'Thuốc B', ai: 'Ibuprofen', strength: '400mg' }), d3 = s.drug({ name: 'Thuốc C', ai: 'Cetirizine', strength: '10mg' });
    s.db.run("INSERT INTO ph_batches(drug_id, branch_id, batch_no, expiry_date, qty_on_hand) VALUES (?,?,?,?,?)", d1, 1, 'L1', '2099-01-01', 50);
    const list = (await s.doc.get(`${A}/drugs?q=thuoc`)).data;
    assert.equal(list.find(x => x.id === d1).stock, 50); assert.equal(list.find(x => x.id === d2).stock, 0);
    const tpl = await s.doc.post(`${A}/templates`, { name: 'Đơn cảm', items: [item(d1), item(d2), item(d3)] });
    s.db.run('UPDATE drugs SET active = 0 WHERE id = ?', d3);
    const ex = (await s.doc.get(`${A}/templates/${tpl.data.id}/expand`)).data;
    assert.equal(ex.items.length, 3);
    assert.equal(ex.items.find(x => x.drug_id === d1).out_of_stock, false);
    assert.equal(ex.items.find(x => x.drug_id === d2).out_of_stock, true);
    assert.equal(ex.items.find(x => x.drug_id === d3).inactive, true);
    // chỉ chủ mẫu thấy
    assert.equal((await s.doc2.get(`${A}/templates/${tpl.data.id}/expand`)).status, 404);
    // kê lại đơn cũ
    const { e } = await s.begin(s.patient()); await s.setDx(s.doc, e);
    const rx = await s.doc.post(`${A}/encounters/${e}/prescribe`, { items: [item(d1)], advice: 'Uống nhiều nước' });
    const re = await s.doc.get(`${A}/prescriptions/${rx.data.prescriptions[0].id}/expand`);
    assert.equal(re.status, 200); assert.equal(re.data.items[0].drug_id, d1); assert.equal(re.data.advice, 'Uống nhiều nước');
    // thư viện dặn dò
    const adv = (await s.doc.get(`${A}/advice`)).data;
    assert.ok(adv.length >= 10);
    assert.equal((await s.doc.post(`${A}/advice`, { text: 'Câu dặn mới của phòng khám' })).status, 200);
  } finally { await s.t.stop(); }
});

test('KB-17: QR đơn thuốc quét ra đúng đơn; in đơn có mã QR', async () => {
  const s = await setup();
  try {
    const d = s.drug({ name: 'Panadol', ai: 'Paracetamol' });
    const { e } = await s.begin(s.patient()); await s.setDx(s.doc, e);
    const rx = (await s.doc.post(`${A}/encounters/${e}/prescribe`, { items: [item(d)] })).data.prescriptions[0];
    const pr = await s.doc.get(`${A}/prescriptions/${rx.id}/print`);
    assert.match(pr.data, /<svg[^>]*viewBox/);
    const svg = await s.doc.get(`${A}/prescriptions/${rx.id}/qr`);
    assert.equal(svg.status, 200); assert.match(svg.data, /^<svg/);
    // nội dung QR = RX|<mã đơn>|<mã xác thực>
    const qrMod = require('../modules/clinical/ext');
    const text = qrMod.rxQrText({ code: rx.code });
    assert.match(text, new RegExp(`^RX\\|${rx.code}\\|[a-f0-9]{10}$`));
    const v = await s.doc.get(`${A}/verify-rx?code=${encodeURIComponent(text)}`);
    assert.equal(v.status, 200); assert.equal(v.data.id, rx.id);
    assert.equal((await s.doc.get(`${A}/verify-rx?code=${encodeURIComponent('RX|' + rx.code + '|0000000000')}`)).status, 404, 'mã bị sửa');
    assert.equal((await s.doc.get(`${A}/verify-rx?code=abc`)).status, 400);
    // bộ tạo QR: phiên bản và kích thước theo độ dài dữ liệu
    const m = require('../modules/clinical/qr').matrix('RX|DT20261220-0001|a1b2c3d4e5');
    assert.ok([25, 29, 33].includes(m.length)); assert.equal(m[0][0], true);
  } finally { await s.t.stop(); }
});

test('KB-18: tự gửi liên thông (mock), lỗi vào hàng đợi, tối đa 5 lần, màn hình theo dõi', async () => {
  const s = await setup();
  try {
    const d = s.drug({ name: 'Panadol', ai: 'Paracetamol' });
    const mgr = await s.t.login('manager');
    const { e } = await s.begin(s.patient()); await s.setDx(s.doc, e);
    const ok = await s.doc.post(`${A}/encounters/${e}/prescribe`, { items: [item(d)] });
    assert.match(ok.data.prescriptions[0].national_rx_code, /^MOCK-/, 'mỗi đơn có mã liên thông');
    // lỗi hệ thống quốc gia: 7 lần lỗi liên tiếp
    s.db.run("INSERT INTO settings(key, value) VALUES ('clinical.national_rx_mock_fail', '7')");
    const e2 = await s.begin(s.patient()); await s.setDx(s.doc, e2.e);
    const bad = await s.doc.post(`${A}/encounters/${e2.e}/prescribe`, { items: [item(d)] });
    assert.equal(bad.status, 200, 'đơn vẫn được kê dù liên thông lỗi');
    assert.equal(bad.data.prescriptions[0].national_queue_status, 'error');
    const rxid = bad.data.prescriptions[0].id;
    let q1 = (await s.doc.get(`${A}/national/queue`)).data;
    assert.equal(q1.summary.error, 1); assert.equal(q1.summary.sent, 1); assert.equal(q1.max_attempts, 5);
    const row = q1.items.find(x => x.prescription_id === rxid);
    assert.equal(row.attempts, 1); assert.ok(row.next_try_at); assert.match(row.last_error, /Mô phỏng/);
    // tự thử lại chỉ khi đến hạn
    assert.equal((await mgr.post(`${A}/national/retry`)).data.processed, 0);
    s.db.run("UPDATE clinical_national_queue SET next_try_at = '2000-01-01T00:00:00.000Z' WHERE status = 'error'");
    assert.equal((await mgr.post(`${A}/national/retry`)).data.processed, 1);
    for (let i = 0; i < 3; i++) await s.doc.post(`${A}/national/${row.id}/resend`);
    q1 = (await s.doc.get(`${A}/national/queue`)).data;
    assert.equal(q1.items.find(x => x.prescription_id === rxid).status, 'failed', 'quá 5 lần thì ngừng tự động');
    assert.equal(q1.items.find(x => x.prescription_id === rxid).attempts, 5);
    s.db.run("UPDATE clinical_national_queue SET next_try_at = '2000-01-01T00:00:00.000Z'");
    assert.equal((await mgr.post(`${A}/national/retry`)).data.processed, 0, 'đơn failed không tự gửi lại');
    // gửi lại thủ công sau khi hệ thống phục hồi (còn 2 lần lỗi giả lập)
    s.db.run("UPDATE settings SET value = '0' WHERE key = 'clinical.national_rx_mock_fail'");
    const re = await s.doc.post(`${A}/national/${row.id}/resend`);
    assert.equal(re.data.ok, true); assert.match(re.data.national_rx_code, /^MOCK-/);
    assert.equal(s.db.get('SELECT status FROM clinical_national_queue WHERE id = ?', row.id).status, 'sent');
    assert.equal((await s.nurse.get(`${A}/national/queue`)).status, 403);
  } finally { await s.t.stop(); }
});

test('KB-19/21: mã vạch phiếu chỉ định duy nhất; cảnh báo cản quang/thai kỳ khi chỉ định CĐHA; danh sách chờ chụp (mock)', async () => {
  const s = await setup();
  try {
    const tech = await s.t.login('technician');
    const svc = (name, cat) => s.db.run('INSERT INTO services(code, name, category, price) VALUES (?,?,?,?)', 'SV' + Math.random().toString(36).slice(2, 8), name, cat, 100000).id;
    const ct = svc('CT ngực có cản quang', 'imaging'), lab = svc('Công thức máu', 'lab'), xq = svc('X-quang phổi thẳng', 'imaging');
    const pid = s.db.run('INSERT INTO patients(code, full_name, dob, gender, address, allergy) VALUES (?,?,?,?,?,?)', 'BNF' + Date.now() % 100000, 'Trần Thị B', '1995-02-02', 'female', 'HN', 'Dị ứng thuốc cản quang').id;
    const { e } = await s.begin(pid);
    const o1 = await s.doc.post(`${A}/encounters/${e}/orders`, { service_id: lab });
    const o2 = await s.doc.post(`${A}/encounters/${e}/orders`, { service_id: svc('Đường huyết', 'lab') });
    assert.match(o1.data.barcode, /^CD\d{8}-\d{4}$/); assert.notEqual(o1.data.barcode, o2.data.barcode);
    // CT cản quang + dị ứng cản quang + nữ tuổi sinh sản chưa xác nhận thai
    const w = await s.doc.post(`${A}/encounters/${e}/orders`, { service_id: ct });
    assert.equal(w.data.needs_confirmation, true);
    assert.ok(w.data.warnings.some(x => x.key === 'contrast_allergy')); assert.ok(w.data.warnings.some(x => x.key === 'pregnancy_unknown'));
    assert.equal(s.db.get("SELECT COUNT(*) n FROM visit_services WHERE service_id = ?", ct).n, 0, 'chưa chỉ định khi chưa xác nhận');
    await s.doc.put(`${A}/encounters/${e}/structured`, { pregnancy: 'yes' });
    const w2 = await s.doc.post(`${A}/encounters/${e}/orders`, { service_id: xq });
    assert.ok(w2.data.warnings.some(x => x.key === 'pregnancy'));
    const okx = await s.doc.post(`${A}/encounters/${e}/orders`, { service_id: xq, confirm_warnings: true, dx_hint: 'Ho kéo dài' });
    assert.equal(okx.status, 200); assert.equal(okx.data.ok, true);
    await s.doc.put(`${A}/encounters/${e}/structured`, { pregnancy: 'no' });
    assert.equal(s.db.get('SELECT pregnancy FROM clinical_encounters WHERE id = ?', e).pregnancy, 'no');
    // MWL (mock): KTV thấy tên, giới, năm sinh, mô tả chỉ định, mã tiếp nhận = mã vạch
    const mwl = (await tech.get(`${A}/imaging/mwl`)).data;
    assert.equal(mwl.mode, 'mock');
    const it = mwl.items.find(x => x.RequestedProcedureDescription.includes('X-quang'));
    assert.ok(it); assert.equal(it.Modality, 'CR'); assert.equal(it.PatientSex, 'F'); assert.equal(it.ReasonForTheRequestedProcedure, 'Ho kéo dài'); assert.match(it.AccessionNumber, /^CD/);
    assert.ok(!JSON.stringify(mwl).includes('cản quang'), 'KTV không thấy tiền sử dị ứng');
    assert.equal((await s.nurse.get(`${A}/imaging/mwl`)).status, 403);
  } finally { await s.t.stop(); }
});

test('KB-20: khoảng tham chiếu theo giới và tuổi khi kỹ thuật viên không nhập', async () => {
  const s = await setup();
  try {
    const tech = await s.t.login('technician');
    await s.t.admin.put(`/api/users/${tech.userId}`, { practice_license_no: 'CCHN-KTV-1' });
    const svc = s.db.run("INSERT INTO services(code, name, category, price) VALUES ('XNHB', 'Hemoglobin', 'lab', 1000)").id;
    const mk = async (gender) => {
      const pid = s.db.run('INSERT INTO patients(code, full_name, dob, gender) VALUES (?,?,?,?)', 'BH' + gender + Date.now() % 100000, 'BN ' + gender, '1985-01-01', gender).id;
      const { e } = await s.begin(pid);
      const o = await s.doc.post(`${A}/encounters/${e}/orders`, { service_id: svc });
      await tech.post(`${A}/lab/${o.data.id}/collect`);
      return o.data.id;
    };
    const run = async (id) => { await tech.post(`${A}/lab/${id}/result`, { values: [{ name: 'Hemoglobin', value: '12.5' }] }); return (await s.doc.get(`${A}/lab/${id}`)).data.values[0]; };
    const male = await run(await mk('male')), female = await run(await mk('female'));
    assert.equal(male.flag, 'L', 'nam: 13,5-17,5'); assert.equal(female.flag, 'N', 'nữ: 12-15,5');
    assert.equal(male.unit, 'g/dL'); assert.equal(male.ref_low, 13.5);
    const ref = (await tech.get(`${A}/lab-refs?name=Hemoglobin&gender=female&age=40`)).data;
    assert.equal(ref.ref_low, 12);
    assert.equal((await tech.get(`${A}/lab-refs?name=Hemoglobin&age=5`)).data.ref_low, 11, 'trẻ em');
  } finally { await s.t.stop(); }
});

test('KB-23/24: giấy nghỉ ốm/chuyển tuyến: số liên tục theo năm, chồng khoảng nghỉ, mã cơ sở BHYT, ký số (mock)', async () => {
  const s = await setup();
  try {
    const pid = s.patient();
    const { e } = await s.begin(pid); await s.setDx(s.doc, e);
    const url = `${A}/encounters/${e}/documents`;
    const sl = { doc_type: 'sick_leave', from_date: '2026-12-21', to_date: '2026-12-23', employer: 'Cty X' };
    const a = await s.doc.post(url, sl);
    assert.equal(a.status, 200); assert.match(a.data.code, /^NO\d{4}-00001$/); assert.equal(a.data.year_no, 1);
    const ov = await s.doc.post(url, { ...sl, from_date: '2026-12-23', to_date: '2026-12-25' });
    assert.equal(ov.data.needs_confirmation, true); assert.match(ov.data.warning, /chồng/);
    const b = await s.doc.post(url, { ...sl, from_date: '2026-12-23', to_date: '2026-12-25', confirm_overlap: true });
    assert.equal(b.data.year_no, 2);
    // hủy giấy vẫn giữ số; giấy mới là số kế tiếp
    assert.equal((await s.doc.post(`${A}/documents/${b.data.id}/cancel`, { reason: 'nhầm' })).status, 200);
    const c = await s.doc.post(url, { ...sl, from_date: '2027-01-10', to_date: '2027-01-11' });
    assert.equal(c.data.year_no, 3);
    // giấy đã hủy không tính chồng
    const d = await s.doc.post(url, { ...sl, from_date: '2026-12-24', to_date: '2026-12-25' });
    assert.equal(d.status, 200, JSON.stringify(d.data));
    // chuyển tuyến BHYT cần mã cơ sở nhận; số riêng theo loại giấy
    s.db.run("UPDATE visits SET payer = 'bhyt' WHERE id = (SELECT visit_id FROM clinical_encounters WHERE id = ?)", e);
    const rf = { doc_type: 'referral', to_facility: 'BV Đa khoa tỉnh', reason: 'Cần can thiệp chuyên sâu' };
    assert.equal((await s.doc.post(url, rf)).status, 400);
    assert.equal((await s.doc.post(url, { ...rf, to_facility_code: '12A' })).status, 400);
    const r1 = await s.doc.post(url, { ...rf, to_facility_code: '01234' });
    assert.equal(r1.status, 200); assert.match(r1.data.code, /^CT\d{4}-00001$/);
    const pr = (await s.doc.get(`${A}/documents/${r1.data.id}/print`)).data;
    assert.match(pr, /01234/); assert.match(pr, /Viêm|J06|Tóm tắt/);
    // ký số (mock)
    const sg = await s.doc.post(`${A}/documents/${r1.data.id}/sign`);
    assert.equal(sg.status, 200); assert.equal(sg.data.mode, 'mock'); assert.match(sg.data.signature, /^MOCK-SIG-/);
    assert.equal((await s.doc2.post(`${A}/documents/${r1.data.id}/sign`)).status, 403);
    assert.equal((await s.doc.post(`${A}/documents/${b.data.id}/sign`)).status, 409, 'giấy đã hủy');
    s.db.run("INSERT INTO settings(key, value) VALUES ('clinical.sign_mode', 'live')");
    assert.equal((await s.doc.post(`${A}/documents/${a.data.id}/sign`)).status, 501);
  } finally { await s.t.stop(); }
});

test('KB-25: theo dõi bệnh mạn tính: nhiều bệnh, biểu đồ kèm mục tiêu, chưa đạt khi 2 lần liên tiếp vượt ngưỡng', async () => {
  const s = await setup();
  try {
    const pid = s.patient({ dob: '1960-01-01' });
    const first = await s.begin(pid);
    assert.equal((await s.doc.post(`${A}/patients/${pid}/chronic`, { icd: 'bad' })).status, 400);
    assert.equal((await s.doc.post(`${A}/patients/${pid}/chronic`, { icd: 'Z99.9' })).status, 400, 'bệnh chưa có mục tiêu mặc định cần khai báo mục tiêu');
    const c1 = await s.doc.post(`${A}/patients/${pid}/chronic`, { icd: 'I10' });
    const c2 = await s.doc.post(`${A}/patients/${pid}/chronic`, { icd: 'E11.9' });
    assert.equal(c1.status, 200); assert.equal(c2.status, 200);
    assert.equal((await s.doc.post(`${A}/patients/${pid}/chronic`, { icd: 'I10' })).status, 409);
    assert.equal((await s.doc.get(`${A}/patients/${pid}/chronic`)).data.length, 2);
    const bp = async (sys, dia, enc) => { await s.doc.put(`${A}/encounters/${enc}/vitals`, { bp_sys: sys, bp_dia: dia, glucose: 6 }); await s.setDx(s.doc, enc); await s.doc.post(`${A}/encounters/${enc}/finish`, {}); };
    await bp(130, 85, first.e);                                   // đạt
    let ch = (await s.doc.get(`${A}/chronic/${c1.data.id}/chart`)).data;
    assert.equal(ch.not_at_goal, false); assert.equal(ch.series[0].points.length, 1); assert.equal(ch.series[0].high, 140);
    const second = await s.begin(pid); await bp(150, 95, second.e);   // 1 lần vượt: chưa đánh dấu
    ch = (await s.doc.get(`${A}/chronic/${c1.data.id}/chart`)).data;
    assert.equal(ch.not_at_goal, false);
    const third = await s.begin(pid); await bp(160, 100, third.e);    // 2 lần liên tiếp vượt
    ch = (await s.doc.get(`${A}/chronic/${c1.data.id}/chart`)).data;
    assert.equal(ch.not_at_goal, true); assert.equal(ch.series[0].points.map(p => p.in_target).join(), 'true,false,false');
    // đường huyết 6 mmol/L trong mục tiêu
    assert.equal((await s.doc.get(`${A}/chronic/${c2.data.id}/chart`)).data.not_at_goal, false);
    // kết thúc theo dõi cần lý do; bác sĩ không liên quan bị chặn
    const other = await s.t.login('doctor');
    assert.equal((await other.get(`${A}/patients/${pid}/chronic`)).status, 403);
    assert.equal((await s.doc.post(`${A}/chronic/${c2.data.id}/close`, {})).status, 400);
    assert.equal((await s.doc.post(`${A}/chronic/${c2.data.id}/close`, { reason: 'Đã ổn định, chuyển tuyến dưới' })).status, 200);
    assert.ok(s.db.get("SELECT 1 FROM audit_log WHERE entity = 'clinical_chronic'"));
  } finally { await s.t.stop(); }
});

test('KB-26: báo cáo tỷ lệ tái khám đúng hẹn theo bệnh', async () => {
  const s = await setup();
  try {
    const mgr = await s.t.login('manager');
    const d = (n) => new Date(Date.now() + n * 86400e3).toLocaleDateString('sv-SE');   // ngày địa phương như máy chủ (UTC lệch ngày lúc 00:00-07:00)
    const done = async (pid, icd, fu) => {
      const { e } = await s.begin(pid);
      await s.doc.put(`${A}/encounters/${e}`, { dx_primary_icd: icd, reason: 'khám' });
      await s.doc.post(`${A}/encounters/${e}/finish`, { followup_date: fu });
    };
    const p1 = s.patient(), p2 = s.patient(), p3 = s.patient();
    await done(p1, 'I10', d(0)); await done(p2, 'I10', d(0)); await done(p3, 'E11.9', d(30));
    // p2 đã tái khám đúng hẹn: thêm lượt khám mới cùng ngày hẹn; p1 chưa quay lại nhưng chưa quá hạn -> đang chờ
    s.db.run("INSERT INTO visits(code, patient_id, status, reason, registered_at) VALUES ('TK1', ?, 'done', 'tái khám', ?)", p2, d(1) + 'T09:00');
    let rep = (await mgr.get(`${A}/reports/followup-adherence`)).data;
    const i10 = rep.by_disease.find(x => x.icd === 'I10');
    assert.equal(i10.total, 2); assert.equal(i10.on_time, 1); assert.equal(i10.pending, 1); assert.equal(i10.rate, 100);
    // quá hẹn quá thời gian chờ: coi là bỏ hẹn
    s.db.run("UPDATE clinical_encounters SET followup_date = ? WHERE patient_id = ?", d(-10), p1);
    rep = (await mgr.get(`${A}/reports/followup-adherence`)).data;
    const i10b = rep.by_disease.find(x => x.icd === 'I10');
    assert.equal(i10b.missed, 1); assert.equal(i10b.rate, 50);
    assert.equal((await s.nurse.get(`${A}/reports/followup-adherence`)).status, 403);
    assert.equal((await mgr.get(`${A}/reports/followup-adherence?from=xx`)).status, 400);
  } finally { await s.t.stop(); }
});
