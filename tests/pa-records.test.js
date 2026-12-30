// Nhóm HS (Đợt 3): hồ sơ khám, kết quả và phát hành kết quả cho bệnh nhân (module pa_records + patient_records).
// Chính sách phát hành, độ trễ, giữ lại, nguy kịch cần bác sĩ cho hiện, manual, cô lập bệnh nhân/phòng khám, hồ sơ gộp,
// cài đặt, thông báo đúng một lần, quyền vai trò, ảnh/PDF, nhật ký.
const test = require('node:test');
const assert = require('node:assert');
const { startPA, localStamp } = require('./pa_helper');

const hoursAgo = (h) => localStamp(new Date(Date.now() - h * 3600e3));
let seq = 0;

// ---- Dữ liệu mẫu ghi thẳng vào CSDL phòng khám ----
function patient(db, name, o = {}) {
  seq++;
  return db.run('INSERT INTO patients(code, full_name, dob, gender, branch_id, merged_into) VALUES (?,?,?,?,?,?)', `BN-HS-${seq}`, name, o.dob ?? '1990-01-15', 'female', o.branch ?? 1, o.merged_into ?? null).id;
}
function visit(db, pid, o = {}) {
  seq++;
  const doc = db.get("SELECT id FROM users WHERE username = 'bacsi'").id;
  return db.run('INSERT INTO visits(code, patient_id, doctor_id, status, branch_id, registered_at, reason) VALUES (?,?,?,?,?,?,?)', `LK-HS-${seq}`, pid, doc, o.status ?? 'done', o.branch ?? 1, o.at ?? hoursAgo(5), o.reason ?? 'Khám tổng quát').id;
}
function service(db, name, category) {
  seq++;
  return db.run('INSERT INTO services(code, name, category, price) VALUES (?,?,?,?)', `DV-HS-${seq}`, name, category, 100000).id;
}
// Xét nghiệm đã duyệt. values: [{ name, value, unit, ref_low, ref_high, crit_low, crit_high, flag }]
function lab(db, vid, o = {}) {
  const svc = service(db, o.name ?? 'Công thức máu', 'lab');
  const vs = db.run("INSERT INTO visit_services(visit_id, service_id, unit_price, status, result_at) VALUES (?,?,?,?,?)", vid, svc, 100000, o.stage === 'approved' || !o.stage ? 'done' : 'ordered', o.at ?? hoursAgo(1)).id;
  const stage = o.stage ?? 'approved';
  const l = db.run('INSERT INTO clinical_lab_orders(visit_service_id, stage, sample_code, approved_at, description, conclusion, critical) VALUES (?,?,?,?,?,?,?)',
    vs, stage, `MS-HS-${++seq}`, stage === 'approved' ? (o.at ?? hoursAgo(1)) : null, null, o.conclusion ?? null, o.critical ? 1 : 0).id;
  (o.values ?? [{ name: 'Glucose', value: '5.2', unit: 'mmol/L', ref_low: 3.9, ref_high: 6.1, flag: 'N' }]).forEach((v, i) =>
    db.run('INSERT INTO clinical_lab_values(lab_id, pos, name, value, unit, ref_low, ref_high, crit_low, crit_high, flag) VALUES (?,?,?,?,?,?,?,?,?,?)',
      l, i, v.name, v.value, v.unit ?? null, v.ref_low ?? null, v.ref_high ?? null, v.crit_low ?? null, v.crit_high ?? null, v.flag ?? 'N'));
  return vs;
}
const CRIT = [{ name: 'Kali', value: '7.1', unit: 'mmol/L', ref_low: 3.5, ref_high: 5.1, crit_high: 6.5, flag: 'HH' }];

const link = (s, code, profileId, pid) => s.p.pdb.run("INSERT INTO pa_links(profile_id, tenant_code, patient_id, patient_code, method, level) VALUES (?,?,?,?,'staff','M1')", profileId, code, pid, `BN-${pid}`);
async function setup(extra = {}) {
  const s = await startPA();
  const bn = await s.patient('0901000001', { full_name: 'Nguyễn Văn Kết Quả', dob: '1990-05-01', gender: 'male' });
  const me = await bn.me();
  return { s, bn, pf: me.self_profile_id, ...extra };
}
const setSetting = async (s, k, v) => {
  const ql = await s.staff('PKA', 'quanly');
  const r = await ql.put('/api/pa-records/settings', { [k]: String(v) });
  assert.equal(r.status, 200, JSON.stringify(r.data));
};
const results = async (bn, pf) => (await bn.get(`/api/patient/results?profile_id=${pf}`)).data;
const has = (list, id, kind = 'lab') => list.items.some(x => x.id === id && x.kind === kind);

test('HS: chính sách after_approval, độ trễ, giữ lại, manual, nguy kịch cần bác sĩ cho hiện', async () => {
  const { s, bn, pf } = await setup();
  try {
    const ids = await s.inClinic('PKA', (sv, db) => {
      const pid = patient(db, 'Nguyễn Văn Kết Quả'), v = visit(db, pid);
      return { pid, v, normal: lab(db, v), critical: lab(db, v, { name: 'Điện giải đồ', values: CRIT, critical: true }), draft: lab(db, v, { name: 'Men gan', stage: 'resulted' }) };
    });
    link(s, 'PKA', pf, ids.pid);
    let r = await results(bn, pf);
    assert.deepEqual(r.errors, []);
    assert.ok(has(r, ids.normal), 'after_approval: kết quả đã duyệt hiện ngay');
    assert.ok(!has(r, ids.critical), 'nguy kịch bị giữ');
    assert.ok(!has(r, ids.draft), 'chưa duyệt thì không hiện');
    // ẩn chi tiết cả bằng đường trực tiếp (không lộ có tồn tại)
    for (const id of [ids.critical, ids.draft]) assert.equal((await bn.get(`/api/patient/results/PKA/lab/${id}?profile_id=${pf}`)).status, 404);
    const det = (await bn.get(`/api/patient/results/PKA/lab/${ids.normal}?profile_id=${pf}`)).data;
    assert.equal(det.values[0].name, 'Glucose'); assert.equal(det.values[0].ref_high, 6.1); assert.equal(det.tenant_code, 'PKA');

    const bs = await s.staff('PKA', 'bacsi'), ktv = await s.staff('PKA', 'ktv'), ql = await s.staff('PKA', 'quanly');
    // nguy kịch: phát hành thường bị từ chối; chỉ bác sĩ 'release'
    assert.equal((await ktv.post(`/api/pa-records/results/lab/${ids.critical}/publish`)).status, 409);
    assert.equal((await ktv.post(`/api/pa-records/results/lab/${ids.critical}/release`)).status, 403);
    assert.equal((await ql.post(`/api/pa-records/results/lab/${ids.critical}/release`)).status, 403);
    let rel = await bs.post(`/api/pa-records/results/lab/${ids.critical}/release`, { note: 'Đã gọi điện báo' });
    assert.equal(rel.status, 200); assert.equal(rel.data.state, 'visible');
    r = await results(bn, pf);
    assert.ok(has(r, ids.critical), 'sau khi bác sĩ cho hiện');
    const cd = (await bn.get(`/api/patient/results/PKA/lab/${ids.critical}?profile_id=${pf}`)).data;
    assert.equal(cd.values[0].flag, 'HH'); assert.equal(cd.values[0].flag_label, 'Rất cao');

    // giữ lại (cần lý do) rồi cho hiện
    assert.equal((await ktv.post(`/api/pa-records/results/lab/${ids.normal}/hold`, { reason: '' })).status, 400);
    assert.equal((await ktv.post(`/api/pa-records/results/lab/${ids.normal}/hold`, { reason: 'Kiểm tra lại mẫu' })).status, 200);
    assert.ok(!has(await results(bn, pf), ids.normal), 'đang giữ');
    assert.equal((await ktv.post(`/api/pa-records/results/lab/${ids.normal}/publish`)).status, 200);
    assert.ok(has(await results(bn, pf), ids.normal), 'bỏ giữ bằng phát hành');

    // tắt giữ nguy kịch: nguy kịch mới hiện như thường
    const more = await s.inClinic('PKA', (sv, db) => lab(db, ids.v, { name: 'Điện giải 2', values: CRIT, critical: true }));
    assert.ok(!has(await results(bn, pf), more));
    await setSetting(s, 'patientapp.critical_hold', 0);
    assert.ok(has(await results(bn, pf), more), 'critical_hold = 0');
    await setSetting(s, 'patientapp.critical_hold', 1);
    assert.ok(!has(await results(bn, pf), more), 'bật lại thì lại ẩn (chưa ai cho hiện)');

    // độ trễ: mới duyệt 1 giờ trước, trễ 3 giờ -> ẩn; duyệt 4 giờ trước -> hiện
    await setSetting(s, 'patientapp.results_delay_hours', 3);
    const old = await s.inClinic('PKA', (sv, db) => lab(db, ids.v, { name: 'Nước tiểu', at: hoursAgo(4) }));
    const late = await s.inClinic('PKA', (sv, db) => lab(db, ids.v, { name: 'Mới duyệt' }));
    r = await results(bn, pf);
    assert.ok(!has(r, late), 'đang trong độ trễ'); assert.ok(has(r, old), 'đã qua độ trễ');
    assert.equal((await bs.get('/api/pa-records/results?status=delay')).data.items.find(x => x.id === late).visible_at > new Date().toISOString(), true);
    // phát hành sớm bỏ qua độ trễ
    assert.equal((await bs.post(`/api/pa-records/results/lab/${late}/publish`)).status, 200);
    assert.ok(has(await results(bn, pf), late));
    const lst = (await bs.get('/api/pa-records/results')).data;
    assert.ok(lst.items.find(x => x.id === ids.draft).state === 'pending');
    await setSetting(s, 'patientapp.results_delay_hours', 0);

    // manual: chỉ hiện khi phát hành
    await setSetting(s, 'patientapp.results_policy', 'manual');
    const m1 = await s.inClinic('PKA', (sv, db) => lab(db, ids.v, { name: 'HbA1c' }));
    r = await results(bn, pf);
    assert.ok(!has(r, m1), 'manual: chưa phát hành');
    assert.equal((await bs.get('/api/pa-records/results?status=wait_manual')).data.items.some(x => x.id === m1), true);
    assert.equal((await ktv.post(`/api/pa-records/results/lab/${m1}/publish`)).status, 200);
    assert.ok(has(await results(bn, pf), m1), 'manual: đã phát hành');
    assert.equal((await ktv.post(`/api/pa-records/results/lab/${ids.draft}/publish`)).status, 409);   // chưa duyệt
  } finally { await s.stop(); }
});

test('HS: cô lập bệnh nhân và phòng khám, hồ sơ người nhà, nhật ký xem', async () => {
  const { s, bn, pf } = await setup();
  try {
    const A = await s.inClinic('PKA', (sv, db) => { const pid = patient(db, 'Nguyễn Văn Kết Quả'), other = patient(db, 'Người Lạ'); const v = visit(db, pid), v2 = visit(db, other); return { pid, other, v, v2, mine: lab(db, v), theirs: lab(db, v2) }; });
    const B = await s.inClinic('PKB', (sv, db) => { const pid = patient(db, 'Nguyễn Văn Kết Quả B'); const v = visit(db, pid); return { pid, v, mine: lab(db, v) }; });
    link(s, 'PKA', pf, A.pid);
    // kết quả/lượt khám của người khác cùng phòng khám -> 404
    assert.equal((await bn.get(`/api/patient/results/PKA/lab/${A.theirs}?profile_id=${pf}`)).status, 404);
    assert.equal((await bn.get(`/api/patient/records/PKA/visits/${A.v2}?profile_id=${pf}`)).status, 404);
    // chưa liên kết phòng khám B: không xem được dù id đúng
    assert.equal((await bn.get(`/api/patient/results/PKB/lab/${B.mine}?profile_id=${pf}`)).status, 404);
    assert.equal((await bn.get(`/api/patient/records/PKB/visits/${B.v}?profile_id=${pf}`)).status, 404);
    // id lấy từ phòng khám này không dùng được ở phòng khám kia
    link(s, 'PKB', pf, B.pid);
    const list = await results(bn, pf);
    assert.deepEqual(list.items.map(x => x.tenant_code).sort(), ['PKA', 'PKB']);
    // tài khoản khác, hồ sơ khác: không xem được qua profile_id của người khác
    const other = await s.patient('0901000002', { full_name: 'Người Khác', dob: '1985-01-01', gender: 'male' });
    assert.equal((await other.get(`/api/patient/results?profile_id=${pf}`)).status, 404);
    assert.equal((await other.get(`/api/patient/results/PKA/lab/${A.mine}?profile_id=${pf}`)).status, 404);
    const mine = await other.get('/api/patient/results'); assert.equal(mine.status, 200); assert.equal(mine.data.items.length, 0);
    assert.equal((await other.get(`/api/patient/results/PKA/lab/${A.mine}`)).status, 404);   // hồ sơ của họ chưa liên kết
    // patient_id không nhận từ trình duyệt
    assert.equal((await bn.get(`/api/patient/results/PKA/lab/${A.theirs}?profile_id=${pf}&patient_id=${A.other}`)).status, 404);
    // chưa đăng nhập
    assert.equal((await s.client().get('/api/patient/results')).status, 401);
    // thông tin khác: kind lạ, id lạ
    assert.equal((await bn.get(`/api/patient/results/PKA/xxx/1?profile_id=${pf}`)).status, 404);
    assert.equal((await bn.get(`/api/patient/results/PKA/lab/abc?profile_id=${pf}`)).status, 400);
    // nhật ký: mỗi lần xem có audit_log với account_id
    const d = await bn.get(`/api/patient/results/PKA/lab/${A.mine}?profile_id=${pf}`); assert.equal(d.status, 200);
    await bn.get(`/api/patient/records/PKA/visits/${A.v}?profile_id=${pf}`);
    const au = await s.inClinic('PKA', (sv, db) => db.all("SELECT * FROM audit_log WHERE action = 'patient_app_view' AND username = 'patient_app'"));
    const acc = (await bn.me()).account.id;
    assert.ok(au.some(x => x.entity === 'result' && JSON.parse(x.detail).account_id === acc && JSON.parse(x.detail).kind === 'lab'));
    assert.ok(au.some(x => x.entity === 'visit' && String(x.entity_id) === String(A.v)));
    // phòng khám tắt app: không xem được, phòng khám khác vẫn xem
    await s.inClinic('PKA', (sv, db) => db.run("INSERT INTO settings(key, value) VALUES ('patientapp.enabled','0') ON CONFLICT(key) DO UPDATE SET value='0'"));
    const off = (await bn.get(`/api/patient/results?profile_id=${pf}`)).data;
    assert.equal(off.items.length, 1); assert.equal(off.items[0].tenant_code, 'PKB'); assert.equal(off.errors[0].tenant_code, 'PKA');
    assert.equal((await bn.get(`/api/patient/results/PKA/lab/${A.mine}?profile_id=${pf}`)).status, 403);
  } finally { await s.stop(); }
});

test('HS: hồ sơ gộp, chi tiết lượt khám (chẩn đoán, đơn thuốc, phiếu thu) và cài đặt hiển thị', async () => {
  const { s, bn, pf } = await setup();
  try {
    const X = await s.inClinic('PKA', (sv, db) => {
      const main = patient(db, 'Nguyễn Văn Kết Quả'), dup = patient(db, 'Nguyễn Văn Kết Qua', { merged_into: main });
      const v1 = visit(db, main), v2 = visit(db, dup, { at: hoursAgo(30) });
      const doc = db.get("SELECT id FROM users WHERE username = 'bacsi'").id;
      const enc = db.run("INSERT INTO clinical_encounters(visit_id, patient_id, doctor_id, status, dx_primary_icd, dx_primary_text, conclusion, followup_date) VALUES (?,?,?,?,?,?,?,?)", v1, main, doc, 'completed', 'J00', 'Viêm mũi họng cấp', 'Nghỉ ngơi', '2027-01-10').id;
      const drug = db.run("INSERT INTO drugs(code, name, active_ingredient, strength, unit) VALUES ('D-HS','Paracetamol 500','paracetamol','500mg','viên')").id;
      const rx = db.run("INSERT INTO prescriptions(code, visit_id, patient_id, doctor_id, advice, status) VALUES ('DT-HS-1',?,?,?,'Uống nhiều nước','issued')", v1, main, doc).id;
      db.run("INSERT INTO prescription_items(prescription_id, drug_id, quantity, unit, dose, frequency, days) VALUES (?,?,?,?,?,?,?)", rx, drug, 10, 'viên', '1 viên', '3 lần/ngày', 3);
      db.run("INSERT INTO clinical_documents(code, doc_type, encounter_id, visit_id, patient_id, content, issued_by) VALUES ('GT-HS-1','sick_leave',?,?,?,'{}',?)", enc, v1, main, doc);
      const svcExam = service(db, 'Khám tổng quát', 'exam');
      db.run("INSERT INTO visit_services(visit_id, service_id, unit_price, status) VALUES (?,?,?,'done')", v1, svcExam, 150000);
      const shiftless = db.get("SELECT id FROM users WHERE username = 'thungan'").id;
      let rc = null;
      try {
        rc = db.run("INSERT INTO fin_receipts(code, visit_id, patient_id, cashier_id, subtotal, patient_gross, patient_due, created_at) VALUES ('PT-HS-1',?,?,?,?,?,?,?)", v1, main, shiftless, 150000, 150000, 150000, hoursAgo(4)).id;
        db.run("INSERT INTO fin_receipt_items(receipt_id, kind, ref_id, name, qty, unit_price, amount, patient_amount) VALUES (?,?,?,?,?,?,?,?)", rc, 'service', svcExam, 'Khám tổng quát', 1, 150000, 150000, 150000);
      } catch (e) { rc = null; }
      return { main, dup, v1, v2, res1: lab(db, v1), res2: lab(db, v2, { name: 'Sinh hóa' }), rc };
    });
    link(s, 'PKA', pf, X.main);
    const rec = (await bn.get(`/api/patient/records?profile_id=${pf}`)).data;
    assert.deepEqual(rec.items.map(v => v.id), [X.v1, X.v2], 'lượt khám của hồ sơ phụ đã gộp cũng hiện, mới nhất trước');
    assert.equal(rec.items[0].diagnosis, 'Viêm mũi họng cấp'); assert.equal(rec.items[0].tenant_code, 'PKA'); assert.equal(rec.items[0].results_count, 1);
    assert.equal(rec.items[1].diagnosis, null);
    const r = (await results(bn, pf)).items.map(x => x.id).sort();
    assert.deepEqual(r, [X.res1, X.res2].sort(), 'kết quả của hồ sơ phụ cũng hiện');
    assert.equal((await bn.get(`/api/patient/results/PKA/lab/${X.res2}?profile_id=${pf}`)).status, 200);
    assert.equal((await bn.get(`/api/patient/records/PKA/visits/${X.v2}?profile_id=${pf}`)).status, 200);

    let v = (await bn.get(`/api/patient/records/PKA/visits/${X.v1}?profile_id=${pf}`)).data;
    assert.equal(v.diagnosis.primary_text, 'Viêm mũi họng cấp'); assert.equal(v.followup_date, '2027-01-10');
    assert.deepEqual(v.advice, ['Uống nhiều nước']);
    assert.equal(v.prescriptions[0].items[0].drug_name, 'Paracetamol 500'); assert.equal(v.prescriptions[0].items[0].frequency, '3 lần/ngày');
    assert.equal(v.documents[0].label, 'Giấy nghỉ việc hưởng BHXH');
    assert.equal(v.services.find(x => x.id === X.res1).result_status, 'ready');
    assert.equal(v.results[0].id, X.res1);
    assert.ok(X.rc, 'tạo được phiếu thu mẫu'); { assert.equal(v.receipts[0].code, 'PT-HS-1'); assert.equal(v.receipts[0].items[0].name, 'Khám tổng quát'); }
    // cài đặt ẩn
    await setSetting(s, 'patientapp.show_diagnosis', 0); await setSetting(s, 'patientapp.show_prescriptions', 0); await setSetting(s, 'patientapp.show_invoices', 0);
    v = (await bn.get(`/api/patient/records/PKA/visits/${X.v1}?profile_id=${pf}`)).data;
    assert.equal(v.diagnosis, undefined); assert.equal(v.prescriptions, undefined); assert.equal(v.receipts, undefined);
    assert.equal((await bn.get(`/api/patient/records?profile_id=${pf}`)).data.items[0].diagnosis, null);
  } finally { await s.stop(); }
});

test('HS: cài đặt app bệnh nhân, kiểm tra giá trị, quyền vai trò', async () => {
  const s = await startPA();
  try {
    const ql = await s.staff('PKA', 'quanly'), ad = await s.staff('PKA', 'admin'), bs = await s.staff('PKA', 'bacsi'), tt = await s.staff('PKA', 'tieptan'), chu = await s.staff('PKA', 'chu');
    const g = (await ql.get('/api/pa-records/settings')).data;
    assert.equal(g.settings['patientapp.results_policy'], 'after_approval'); assert.equal(g.settings['patientapp.critical_hold'], '1');
    assert.equal((await bs.get('/api/pa-records/settings')).status, 403); assert.equal((await tt.get('/api/pa-records/settings')).status, 403);
    assert.equal((await bs.put('/api/pa-records/settings', { 'patientapp.critical_hold': '0' })).status, 403);
    for (const [k, v] of [['patientapp.results_policy', 'tuy_y'], ['patientapp.results_delay_hours', '-1'], ['patientapp.results_delay_hours', '999'], ['patientapp.results_delay_hours', 'abc'],
      ['patientapp.critical_hold', '2'], ['patientapp.booking_days_ahead', '0'], ['patientapp.khong_co', '1']]) {
      const r = await ad.put('/api/pa-records/settings', { [k]: v });
      assert.equal(r.status, 400, `${k}=${v}`); assert.ok(r.data.error);
    }
    assert.equal((await ad.put('/api/pa-records/settings', {})).status, 400);
    const ok = await ad.put('/api/pa-records/settings', { 'patientapp.results_policy': 'manual', 'patientapp.results_delay_hours': 6, 'patientapp.show_invoices': false });
    assert.equal(ok.status, 200); assert.equal(ok.data.settings['patientapp.results_policy'], 'manual'); assert.equal(ok.data.settings['patientapp.show_invoices'], '0');
    assert.equal((await chu.get('/api/pa-records/settings')).data.settings['patientapp.results_delay_hours'], '6');
    // PKB không bị ảnh hưởng
    const qlB = await s.staff('PKB', 'quanly');
    assert.equal((await qlB.get('/api/pa-records/settings')).data.settings['patientapp.results_policy'], 'after_approval');
    // nhật ký cài đặt
    const au = await s.inClinic('PKA', (sv, db) => db.all("SELECT detail FROM audit_log WHERE action = 'pa_settings_update'"));
    assert.ok(au.length >= 1 && JSON.parse(au[0].detail)['patientapp.results_policy'].to === 'manual');
    // danh sách kết quả: vai trò
    for (const u of [bs, await s.staff('PKA', 'ktv'), ql]) assert.equal((await u.get('/api/pa-records/results')).status, 200);
    for (const u of [tt, await s.staff('PKA', 'thungan'), await s.staff('PKA', 'duocsi')]) assert.equal((await u.get('/api/pa-records/results')).status, 403);
    assert.equal((await bs.get('/api/pa-records/results?status=khong')).status, 400);
    assert.equal((await bs.post('/api/pa-records/results/lab/99999/hold', { reason: 'abc' })).status, 404);
    // menu
    const menu = (await bs.get('/api/me')).data.menu ?? [];
    assert.ok(JSON.stringify(menu).includes('pa_results'));
  } finally { await s.stop(); }
});

test('HS: phạm vi khu vực "records" với danh sách kết quả của nhân viên', async () => {
  const s = await startPA();
  try {
    const bs = await s.staff('PKA', 'bacsi');
    const x = await s.inClinic('PKA', (sv, db) => {
      db.run("INSERT INTO regions(id, code, name) VALUES (2, 'KV2', 'KV2')"); db.run("INSERT INTO branches(id, code, name, region_id) VALUES (2, 'CN02', 'Chi nhánh 2', 2)");
      const p1 = patient(db, 'BN Chi nhánh 1'), p2 = patient(db, 'BN Chi nhánh 2', { branch: 2 });
      return { a: lab(db, visit(db, p1)), b: lab(db, visit(db, p2, { branch: 2 })) };
    });
    const list = (await bs.get('/api/pa-records/results')).data.items.map(i => i.id);
    assert.ok(list.includes(x.a)); assert.ok(!list.includes(x.b), 'khu vực khác không thấy');
    assert.equal((await bs.post(`/api/pa-records/results/lab/${x.b}/hold`, { reason: 'thử' })).status, 403);
  } finally { await s.stop(); }
});

test('HS: thông báo "Có kết quả mới" đúng một lần, chỉ bệnh nhân có liên kết, tiêu đề trung tính', async () => {
  const { s, bn, pf } = await setup();
  try {
    const X = await s.inClinic('PKA', (sv, db) => {
      const pid = patient(db, 'Nguyễn Văn Kết Quả'), other = patient(db, 'Chưa Có App');
      const v = visit(db, pid);
      return { pid, other, v, a: lab(db, v, { name: 'Đường huyết rất đặc biệt' }), crit: lab(db, v, { name: 'Kali máu', values: CRIT, critical: true }), o1: lab(db, visit(db, other)) };
    });
    link(s, 'PKA', pf, X.pid);
    const notifs = async () => (await bn.get('/api/patient/notifications')).data;
    const sweep = () => s.inClinic('PKA', (sv) => sv.pa_records.sweep());
    assert.equal(await sweep(), 1, 'một thông báo cho kết quả hiện');
    assert.equal(await sweep(), 0, 'lần sau không báo lại');
    let n = await notifs();
    assert.equal(n.items.filter(i => i.kind === 'result').length, 1);
    const it = n.items.find(i => i.kind === 'result');
    assert.match(it.title, /^Có kết quả mới tại Phòng khám PKA/);
    const blob = JSON.stringify(it);
    for (const w of ['Kali', 'Đường huyết', 'đặc biệt', 'Glucose', '5.2', 'nguy kịch']) assert.ok(!blob.includes(w), 'không lộ nội dung: ' + w);
    // lõi gắn profile_id để app mở đúng hồ sơ người (bản thân/người nhà) khi bấm thông báo
    assert.match(it.ref, new RegExp('^#result\\?clinic=PKA&kind=lab&id=' + X.a + '&profile_id=' + it.profile_id + '$'));
    // kết quả nguy kịch chưa cho hiện thì không báo; sau khi bác sĩ cho hiện thì báo đúng một lần
    const bs = await s.staff('PKA', 'bacsi');
    assert.equal((await bs.post(`/api/pa-records/results/lab/${X.crit}/release`, {})).status, 200);   // release tự quét
    n = await notifs();
    assert.equal(n.items.filter(i => i.kind === 'result').length, 2);
    assert.equal(await sweep(), 0);
    assert.equal((await notifs()).items.filter(i => i.kind === 'result').length, 2);
    // kết quả cũ (quá cửa sổ báo) không báo dồn
    const old = await s.inClinic('PKA', (sv, db) => lab(db, X.v, { name: 'Cũ', at: localStamp(new Date(Date.now() - 20 * 864e5)) }));
    assert.equal(await sweep(), 0); assert.ok(old);
    // giữ lại thì không báo; bỏ giữ thì báo
    const held = await s.inClinic('PKA', (sv, db) => lab(db, X.v, { name: 'Mới giữ' }));
    const ktv = await s.staff('PKA', 'ktv');
    assert.equal((await ktv.post(`/api/pa-records/results/lab/${held}/hold`, { reason: 'Chờ báo' })).status, 200);
    assert.equal(await sweep(), 0);
    assert.equal((await ktv.post(`/api/pa-records/results/lab/${held}/publish`)).status, 200);
    assert.equal((await notifs()).items.filter(i => i.kind === 'result').length, 3);
    // bệnh nhân không có app: không ai nhận
    const pa = s.p.pdb.get('SELECT COUNT(*) n FROM pa_notifications').n;
    assert.equal(pa, 3 + (await notifs()).items.filter(i => i.kind !== 'result').length);
  } finally { await s.stop(); }
});

test('HS: xét nghiệm gửi ngoài, CĐHA đối tác (imagingExt), ảnh/PDF và quyền xem tệp', async () => {
  const { s, bn, pf } = await setup();
  try {
    const PDF = Buffer.from('%PDF-1.4\n% kết quả thử\n%%EOF');
    const DCM = Buffer.concat([Buffer.alloc(128), Buffer.from('DICM'), Buffer.from('dữ liệu ảnh dicom giả')]);
    const X = await s.inClinic('PKA', (sv, db) => {
      const pid = patient(db, 'Nguyễn Văn Kết Quả'), other = patient(db, 'Người Lạ');
      const v = visit(db, pid), doc = db.get("SELECT id FROM users WHERE username = 'bacsi'").id;
      const partner = db.run("INSERT INTO ph_partners(code, name, types) VALUES ('DT-LAB','Labo ngoài','lab')").id;
      const mkExt = (p, code, text, file) => db.run("INSERT INTO ph_lab_orders(sample_code, patient_id, visit_id, partner_id, collected_by, collected_at, status, result_text, result_file, result_file_name, result_at, consent_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)",
        code, p, v, partner, doc, hoursAgo(10), 'resulted', text, file, file ? 'ket-qua.pdf' : null, hoursAgo(2), hoursAgo(10)).id;
      const ext = mkExt(pid, 'NGOAI-1', 'HBsAg âm tính', 'data:application/pdf;base64,' + PDF.toString('base64'));
      db.run("INSERT INTO ph_lab_order_items(order_id, test_id, name, cost_price, sale_price) VALUES (?,?,?,?,?)", ext, 1, 'HBsAg', 1, 2);
      const extOther = mkExt(other, 'NGOAI-2', 'Của người khác', null);
      // CĐHA của phòng khám có báo cáo đã duyệt + 1 ảnh DICOM đính kèm
      const svc = service(db, 'Chụp X-quang ngực', 'imaging');
      const vs = db.run("INSERT INTO visit_services(visit_id, service_id, unit_price, status) VALUES (?,?,?,'done')", v, svc, 200000).id;
      db.run("INSERT INTO clinical_imaging_reports(visit_service_id, status, description, conclusion, reported_by, approved_by, approved_at) VALUES (?,?,?,?,?,?,?)", vs, 'approved', 'Phổi sáng đều', 'Chưa phát hiện bất thường', doc, doc, hoursAgo(1));
      const enc = db.run("INSERT INTO clinical_encounters(visit_id, patient_id, doctor_id, status) VALUES (?,?,?,'completed')", v, pid, doc).id;
      const mkAtt = (name, ext, buf, patient_id) => {
        const a = db.run("INSERT INTO clinical_attachments(encounter_id, patient_id, name, ext, mime, size, parts, status, uploaded_by) VALUES (?,?,?,?,?,?,1,'ready',?)", enc, patient_id, name, ext, 'x', buf.length, doc).id;
        db.run('INSERT INTO clinical_attachment_parts(attachment_id, n, data_enc, raw_size) VALUES (?,?,?,?)', a, 0, db.crypto.encrypt(buf.toString('base64')), buf.length);
        return a;
      };
      const att = mkAtt('xq.dcm', 'dcm', DCM, pid), foreign = mkAtt('khac.dcm', 'dcm', DCM, other);
      db.run("INSERT INTO clinical_imaging_studies(visit_service_id, kind, attachment_id, modality, linked_by) VALUES (?,'attachment',?,'CR',?)", vs, att, doc);
      db.run("INSERT INTO clinical_imaging_studies(visit_service_id, kind, attachment_id, modality, linked_by) VALUES (?,'attachment',?,'CR',?)", vs, foreign, doc);
      // CĐHA đối tác (dịch vụ giả của nhóm HA): 1 ca bình thường, 1 ca nguy kịch
      const mkR = (id, critical) => ({ id, code: 'CA-' + id, modality: 'CT', body_part: 'sọ não', partner_name: 'Trung tâm CĐHA Hòa Bình', completed_at: hoursAgo(1), findings: 'Không thấy tổn thương', conclusion: 'Bình thường',
        radiologist_name: 'BS. Đọc Phim', critical, visit_id: v, visit_code: 'LK-X', report_pdf_file_id: id * 10 + 1, series: [{ key: 's' + id, label: 'Axial', modality: 'CT', count: 1, files: [{ id: id * 10, name: 'a.dcm', instance_no: 1, kind: 'dicom' }] }] });
      sv.imagingExt = {
        resultsForPatient: ({ patientIds }) => (patientIds.includes(pid) ? [mkR(7, false), mkR(8, true)] : []),
        fileForPatient: ({ patientIds, fileId }) => (patientIds.includes(pid) && [70, 80].includes(fileId) ? { buffer: DCM, mime: 'application/dicom', name: 'a.dcm' } : patientIds.includes(pid) && [71, 81].includes(fileId) ? { buffer: PDF, mime: 'application/pdf', name: 'bc.pdf' } : null),
      };
      return { pid, ext, extOther, vs, att, foreign };
    });
    link(s, 'PKA', pf, X.pid);
    const list = (await results(bn, pf)).items;
    const kinds = list.map(i => i.kind + ':' + i.id);
    assert.ok(kinds.includes('ext_lab:' + X.ext)); assert.ok(!kinds.includes('ext_lab:' + X.extOther));
    assert.ok(kinds.includes('imaging:' + X.vs)); assert.ok(kinds.includes('ext_imaging:7')); assert.ok(!kinds.includes('ext_imaging:8'), 'ca đối tác nguy kịch bị giữ');
    // XN gửi ngoài
    const el = (await bn.get(`/api/patient/results/PKA/ext_lab/${X.ext}?profile_id=${pf}`)).data;
    assert.equal(el.result_text, 'HBsAg âm tính'); assert.equal(el.documents.length, 1); assert.match(el.title, /HBsAg/);
    const pdf = await bn.get(el.documents[0].url);
    assert.equal(pdf.status, 200); assert.match(pdf.headers.get('content-type'), /application\/pdf/); assert.match(pdf.headers.get('content-disposition'), /inline/);
    assert.ok(Buffer.compare(pdf.data, PDF) === 0);
    assert.equal((await bn.get(`/api/patient/results/PKA/ext_lab/${X.extOther}?profile_id=${pf}`)).status, 404);
    // CĐHA phòng khám: báo cáo + chỉ ảnh của chính bệnh nhân
    const im = (await bn.get(`/api/patient/results/PKA/imaging/${X.vs}?profile_id=${pf}`)).data;
    assert.equal(im.report.conclusion, 'Chưa phát hiện bất thường');
    assert.equal(im.series.length, 1); assert.equal(im.series[0].files.length, 1); assert.equal(im.series[0].files[0].kind, 'dicom');
    const img = await bn.get(im.series[0].files[0].url);
    assert.equal(img.status, 200); assert.ok(Buffer.compare(img.data, DCM) === 0);
    assert.equal((await bn.get(`/api/patient/results/PKA/imaging/${X.vs}/files/${X.foreign}?profile_id=${pf}`)).status, 404, 'ảnh của người khác');
    assert.equal((await bn.get(`/api/patient/results/PKA/imaging/${X.vs}/files/${X.att}?profile_id=${pf}`)).status, 200);
    assert.equal((await bn.get(`/api/patient/results/PKA/lab/${X.vs}/files/${X.att}?profile_id=${pf}`)).status, 404, 'sai loại kết quả');
    // CĐHA đối tác
    const ei = (await bn.get(`/api/patient/results/PKA/ext_imaging/7?profile_id=${pf}`)).data;
    assert.equal(ei.report.conclusion, 'Bình thường'); assert.equal(ei.report.partner_name, 'Trung tâm CĐHA Hòa Bình');
    assert.equal(ei.series[0].files[0].url, `/api/patient/results/PKA/ext_imaging/7/files/70?profile_id=${pf}`);
    assert.equal((await bn.get(ei.series[0].files[0].url)).status, 200);
    assert.equal((await bn.get(ei.documents[0].url)).status, 200);
    // tệp của ca nguy kịch đang giữ: không lấy được dù biết mã tệp
    assert.equal((await bn.get(`/api/patient/results/PKA/ext_imaging/8/files/80?profile_id=${pf}`)).status, 404);
    assert.equal((await bn.get(`/api/patient/results/PKA/ext_imaging/7/files/80?profile_id=${pf}`)).status, 404, 'tệp của ca khác');
    // bác sĩ cho hiện ca đối tác nguy kịch
    const bs = await s.staff('PKA', 'bacsi');
    const st = (await bs.get('/api/pa-records/results')).data.items.find(x => x.kind === 'ext_imaging' && x.id === 8);
    assert.equal(st.state, 'critical_wait'); assert.equal(st.has_app, true);
    assert.equal((await bs.post('/api/pa-records/results/ext_imaging/8/release', {})).status, 200);
    assert.equal((await bn.get(`/api/patient/results/PKA/ext_imaging/8/files/80?profile_id=${pf}`)).status, 200);
    // giữ ảnh phòng khám -> tệp cũng bị chặn
    assert.equal((await bs.post(`/api/pa-records/results/imaging/${X.vs}/hold`, { reason: 'Đọc lại phim' })).status, 200);
    assert.equal((await bn.get(`/api/patient/results/PKA/imaging/${X.vs}/files/${X.att}?profile_id=${pf}`)).status, 404);
    // mã hóa khi lưu: tệp đính kèm không lộ 'DICM' trong CSDL
    const raw = await s.inClinic('PKA', (sv, db) => db.get('SELECT data_enc FROM clinical_attachment_parts WHERE attachment_id = ?', X.att).data_enc);
    assert.ok(!String(raw).includes('DICM'));
    // thiếu imagingExt (nhóm HA chưa xong) không làm hỏng danh sách
    await s.inClinic('PKA', (sv) => { delete sv.imagingExt; });
    const again = await results(bn, pf);
    assert.deepEqual(again.errors, []); assert.ok(!again.items.some(i => i.kind === 'ext_imaging'));
  } finally { await s.stop(); }
});

// ---- I1: lộ trình bệnh nhân (PJ-01…PJ-10) ----
const jFrom = () => new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10);
const jTo = () => new Date(Date.now() + 300 * 864e5).toISOString().slice(0, 10);
const jUrl = (code, pf, extra = '') => `/api/patient/records/${code}/journey?profile_id=${pf}&from=${jFrom()}&to=${jTo()}${extra}`;
const journey = async (bn, pf, code = 'PKA', extra = '') => {
  const r = await bn.get(jUrl(code, pf, extra));
  assert.equal(r.status, 200, JSON.stringify(r.data));
  return r.data;
};
const journeyAudits = (s, code = 'PKA') => s.inClinic(code, (sv, db) => db.all("SELECT * FROM audit_log WHERE action = 'patient_app_view'")
  .filter(x => { try { return JSON.parse(x.detail).what === 'journey'; } catch { return false; } }));

test('PJ-01: lộ trình nhiều loại mốc, thứ tự tăng dần và audit journey', async () => {
  const { s, bn, pf } = await setup();
  try {
    const X = await s.inClinic('PKA', (sv, db) => {
      const pid = patient(db, 'Nguyễn Văn Lộ Trình'), v = visit(db, pid, { at: hoursAgo(8) });
      const doc = db.get("SELECT id FROM users WHERE username = 'bacsi'").id;
      db.run('UPDATE visits SET started_at = ?, finished_at = ? WHERE id = ?', hoursAgo(7), hoursAgo(1), v);
      db.run("INSERT INTO clinical_encounters(visit_id, patient_id, doctor_id, status, completed_at) VALUES (?,?,?,?,?)", v, pid, doc, 'completed', hoursAgo(2));
      const vs = lab(db, v, { at: hoursAgo(1) });
      db.run('UPDATE clinical_lab_orders SET collected_by = ?, collected_at = ?, started_by = ?, started_at = ?, entered_by = ?, entered_at = ?, approved_by = ?, approved_at = ? WHERE visit_service_id = ?', doc, hoursAgo(6), doc, hoursAgo(5), doc, hoursAgo(3), doc, hoursAgo(1), vs);
      const rx = db.run("INSERT INTO prescriptions(code, visit_id, patient_id, doctor_id, status, issued_at, followup_date) VALUES ('DT-PJ-1',?,?,?,'issued',?,?)", v, pid, doc, hoursAgo(2), '2027-01-06').id;
      db.run("INSERT INTO deliveries(code, source_type, source_id, patient_id, status, delivered_at) VALUES ('GH-PJ-1','prescription',?,?, 'delivered', ?)", rx, pid, hoursAgo(1));
      db.run("INSERT INTO followups(patient_id, visit_id, doctor_id, due_date, status) VALUES (?,?,?,?,'pending')", pid, v, doc, '2027-01-06');
      db.run("INSERT INTO appointments(code, patient_id, doctor_id, start_at, end_at, duration_min, status) VALUES ('LH-PJ-1',?,?,?,? ,30,'confirmed')", pid, doc, '2027-01-06T08:00', '2027-01-06T08:30');
      return { pid, v, vs, rx };
    });
    link(s, 'PKA', pf, X.pid);
    const j = await journey(bn, pf);
    const kinds = new Set(j.items.map(x => x.kind));
    for (const k of ['appointment', 'visit_registered', 'visit_started', 'exam_completed', 'visit_closed', 'service_ordered', 'sample_collected', 'service_in_progress', 'service_completed', 'prescription_issued', 'medication_delivered', 'followup_due'])
      assert.ok(kinds.has(k), 'thiếu mốc ' + k);
    assert.equal(j.tenant_code, 'PKA');
    assert.deepEqual(j.items.map(x => x.sort_at), [...j.items.map(x => x.sort_at)].sort(), 'tăng dần');
    const ordered = j.items.find(x => x.kind === 'service_ordered' && x.service.id === X.vs);
    assert.equal(ordered.result_status, 'ready');
    assert.deepEqual(ordered.result, { kind: 'lab', id: X.vs });
    assert.ok((await journeyAudits(s)).some(x => x.entity === 'patient' && String(x.entity_id) === String(X.pid) && JSON.parse(x.detail).patient_id === X.pid));
  } finally { await s.stop(); }
});

test('PJ-02: unlinked, revoked, profile khác account và cross-clinic đều 404, không audit', async () => {
  const { s, bn, pf } = await setup();
  try {
    const pid = await s.inClinic('PKA', (sv, db) => patient(db, 'Nguyễn Văn Chưa Liên Kết'));
    assert.equal((await bn.get(jUrl('PKA', pf))).status, 404, 'chưa liên kết');
    link(s, 'PKA', pf, pid);
    await s.p.pdb.run("UPDATE pa_links SET status = 'revoked' WHERE profile_id = ? AND tenant_code = 'PKA'", pf);
    assert.equal((await bn.get(jUrl('PKA', pf))).status, 404, 'đã thu hồi');
    await s.p.pdb.run("UPDATE pa_links SET status = 'active' WHERE profile_id = ? AND tenant_code = 'PKA'", pf);
    const other = await s.patient('0901999999', { full_name: 'Người Khác', dob: '1985-01-01', gender: 'male' });
    assert.equal((await other.get(jUrl('PKA', pf))).status, 404, 'profile khác account');
    assert.equal((await bn.get(jUrl('PKB', pf))).status, 404, 'chưa liên kết phòng khám B');
    assert.equal((await journeyAudits(s)).length, 0, 'không audit dữ liệu khi 404');
  } finally { await s.stop(); }
});

test('PJ-03: bệnh nhân đã gộp có đủ hồ sơ phụ, không trùng, không lộ người khác', async () => {
  const { s, bn, pf } = await setup();
  try {
    const X = await s.inClinic('PKA', (sv, db) => {
      const main = patient(db, 'Hồ Sơ Chính'), dup = patient(db, 'Hồ Sơ Phụ', { merged_into: main }), other = patient(db, 'Người Ngoài');
      return { main, dup, other, v1: visit(db, main), v2: visit(db, dup, { at: hoursAgo(30) }), v3: visit(db, other) };
    });
    link(s, 'PKA', pf, X.main);
    const j = await journey(bn, pf);
    const visitIds = j.items.filter(x => x.kind === 'visit_registered').map(x => x.visit_id);
    assert.ok(visitIds.includes(X.v1) && visitIds.includes(X.v2));
    assert.ok(!visitIds.includes(X.v3));
    const ids = j.items.map(x => x.id);
    assert.equal(new Set(ids).size, ids.length, 'không trùng id');
  } finally { await s.stop(); }
});

test('PJ-04: show_diagnosis=0 và encounter chưa completed không lộ chẩn đoán', async () => {
  const { s, bn, pf } = await setup();
  try {
    const X = await s.inClinic('PKA', (sv, db) => {
      const pid = patient(db, 'Nguyễn Văn Chẩn Đoán'), doc = db.get("SELECT id FROM users WHERE username = 'bacsi'").id;
      const v1 = visit(db, pid), v2 = visit(db, pid, { at: hoursAgo(2) });
      db.run("INSERT INTO clinical_encounters(visit_id, patient_id, doctor_id, status, dx_primary_text, completed_at) VALUES (?,?,?,?,?,?)", v1, pid, doc, 'completed', 'Bệnh bí mật', hoursAgo(1));
      db.run("INSERT INTO clinical_encounters(visit_id, patient_id, doctor_id, status, dx_primary_text) VALUES (?,?,?,?,?)", v2, pid, doc, 'examining', 'Chưa hoàn tất');
      const drug = db.run("INSERT INTO drugs(code, name, active_ingredient, unit) VALUES ('D-PJ-04','Thuốc Bí Mật','thành phần thử','viên')").id;
      const rx = db.run("INSERT INTO prescriptions(code, visit_id, patient_id, doctor_id, status) VALUES ('DT-PJ-04',?,?,?,'issued')", v1, pid, doc).id;
      db.run("INSERT INTO prescription_items(prescription_id, drug_id, quantity, unit) VALUES (?,?,?,?)", rx, drug, 1, 'viên');
      return { pid, v1, v2 };
    });
    link(s, 'PKA', pf, X.pid);
    await setSetting(s, 'patientapp.show_diagnosis', 0);
    await setSetting(s, 'patientapp.show_prescriptions', 0);
    let j = await journey(bn, pf);
    const done = j.items.find(x => x.kind === 'exam_completed');
    assert.ok(done && done.visit_id === X.v1);
    assert.ok(!('diagnosis' in done));
    assert.ok(!j.items.some(x => x.kind === 'exam_completed' && x.visit_id === X.v2));
    assert.ok(j.items.some(x => x.kind === 'visit_registered' && x.visit_id === X.v2), 'vẫn có mốc vận hành');
    assert.ok(!JSON.stringify(j).includes('Bệnh bí mật'));
    assert.ok(!JSON.stringify(j).includes('Thuốc Bí Mật'), 'show_prescriptions=0 không lộ thuốc');
    assert.ok(!('items' in j.items.find(x => x.kind === 'prescription_issued').prescription));
    await setSetting(s, 'patientapp.show_diagnosis', 1);
    await setSetting(s, 'patientapp.show_prescriptions', 1);
    j = await journey(bn, pf);
    assert.equal(j.items.find(x => x.kind === 'exam_completed').diagnosis.primary_text, 'Bệnh bí mật');
    assert.equal(j.items.find(x => x.kind === 'prescription_issued').prescription.items[0].drug_name, 'Thuốc Bí Mật');
  } finally { await s.stop(); }
});

test('PJ-05: held/critical_wait/wait_manual/delay/pending không lộ approved_at, result hay lý do giữ', async () => {
  const { s, bn, pf } = await setup();
  try {
    const X = await s.inClinic('PKA', (sv, db) => {
      const pid = patient(db, 'Nguyễn Văn Kết Quả Ẩn'), v = visit(db, pid);
      const held = lab(db, v, { name: 'Đang giữ' });
      db.run("INSERT INTO pa_publications(kind, ref_id, status, reason) VALUES ('lab',?,'held','Lý do bí mật')", held);
      return { pid, v, held, critical: lab(db, v, { name: 'Nguy kịch', values: CRIT, critical: true }), pending: lab(db, v, { name: 'Chờ duyệt', stage: 'resulted' }) };
    });
    link(s, 'PKA', pf, X.pid);
    let j = await journey(bn, pf);
    for (const id of [X.held, X.critical, X.pending]) {
      const svc = j.items.find(x => x.kind === 'service_ordered' && x.service.id === id);
      assert.ok(svc && svc.result === null && svc.result_status !== 'ready');
      assert.ok(!j.items.some(x => x.kind === 'service_completed' && x.result?.id === id));
    }
    assert.ok(!JSON.stringify(j).includes('Lý do bí mật'));
    assert.ok(!JSON.stringify(j).includes('critical_wait'));
    await setSetting(s, 'patientapp.results_policy', 'manual');
    const manual = await s.inClinic('PKA', (sv, db) => lab(db, X.v, { name: 'Chờ phát hành' }));
    j = await journey(bn, pf);
    assert.ok(!j.items.some(x => x.kind === 'service_completed' && x.result?.id === manual));
    assert.ok(!JSON.stringify(j).includes('wait_manual'));
    await setSetting(s, 'patientapp.results_policy', 'after_approval');
    await setSetting(s, 'patientapp.results_delay_hours', 3);
    const delay = await s.inClinic('PKA', (sv, db) => lab(db, X.v, { name: 'Đang trễ' }));
    j = await journey(bn, pf);
    const d = j.items.find(x => x.kind === 'service_ordered' && x.service.id === delay);
    assert.equal(d.result_status, 'processing'); assert.equal(d.result, null);
    assert.ok(!j.items.some(x => x.kind === 'service_completed' && x.result?.id === delay));
    assert.ok(!JSON.stringify(j).includes('"state"'));
  } finally { await s.stop(); }
});

test('PJ-06: kết quả visible có result.kind/id và route kết quả vẫn kiểm tra ownership', async () => {
  const { s, bn, pf } = await setup();
  try {
    const X = await s.inClinic('PKA', (sv, db) => {
      const pid = patient(db, 'Nguyễn Văn Kết Quả Hiện'), other = patient(db, 'Người Khác');
      const v = visit(db, pid), ov = visit(db, other);
      const partner = db.run("INSERT INTO ph_partners(code, name, types) VALUES ('DT-PJ06','Labo PJ06','lab')").id;
      const doc = db.get("SELECT id FROM users WHERE username = 'bacsi'").id;
      const pdf = Buffer.from('%PDF-1.4\n%%EOF').toString('base64');
      const ext = db.run("INSERT INTO ph_lab_orders(sample_code, patient_id, visit_id, partner_id, collected_by, collected_at, consent_at, status, result_text, result_file, result_file_name, result_at) VALUES ('PJ06-EXT',?,?,?,?,?,?, 'resulted','Kết quả ngoài','data:application/pdf;base64,'||? ,'pj06.pdf',?)", pid, v, partner, doc, hoursAgo(2), hoursAgo(2), pdf, hoursAgo(1)).id;
      const otherExt = db.run("INSERT INTO ph_lab_orders(sample_code, patient_id, visit_id, partner_id, collected_by, collected_at, consent_at, status, result_text, result_file, result_file_name, result_at) VALUES ('PJ06-OTHER',?,?,?,?,?,?, 'resulted','Của người khác','data:application/pdf;base64,'||? ,'other.pdf',?)", other, ov, partner, doc, hoursAgo(2), hoursAgo(2), pdf, hoursAgo(1)).id;
      return { pid, other, vs: lab(db, v), otherVs: lab(db, ov), ext, otherExt };
    });
    link(s, 'PKA', pf, X.pid);
    const j = await journey(bn, pf);
    const done = j.items.find(x => x.kind === 'service_completed' && x.result?.kind === 'lab' && x.result?.id === X.vs);
    assert.ok(done); assert.deepEqual(done.result, { kind: 'lab', id: X.vs });
    const r = await bn.get(`/api/patient/results/PKA/lab/${X.vs}?profile_id=${pf}`);
    assert.equal(r.status, 200);
    assert.equal((await bn.get(`/api/patient/results/PKA/lab/${X.otherVs}?profile_id=${pf}`)).status, 404);
    const ext = j.items.find(x => x.kind === 'service_completed' && x.result?.kind === 'ext_lab' && x.result.id === X.ext);
    assert.ok(ext, 'kết quả ngoài visible');
    const er = await bn.get(`/api/patient/results/PKA/ext_lab/${X.ext}?profile_id=${pf}`);
    assert.equal(er.status, 200); assert.equal(er.data.documents.length, 1);
    const file = await bn.get(er.data.documents[0].url);
    assert.equal(file.status, 200); assert.match(file.headers.get('content-type'), /application\/pdf/);
    assert.equal((await bn.get(`/api/patient/results/PKA/ext_lab/${X.otherExt}?profile_id=${pf}`)).status, 404, 'file/kết quả người khác');
  } finally { await s.stop(); }
});

test('PJ-07: CĐHA nội bộ, đối tác và thư viện ảnh không trộn nguồn', async () => {
  const { s, bn, pf } = await setup();
  try {
    const X = await s.inClinic('PKA', (sv, db) => {
      const pid = patient(db, 'Nguyễn Văn CĐHA'), v = visit(db, pid), doc = db.get("SELECT id FROM users WHERE username = 'bacsi'").id;
      const svc = service(db, 'X-quang ngực', 'imaging');
      const vs = db.run("INSERT INTO visit_services(visit_id, service_id, unit_price, status) VALUES (?,?,?,'ordered')", v, svc, 200000).id;
      db.run("INSERT INTO clinical_imaging_reports(visit_service_id, status, reported_by, approved_by, approved_at) VALUES (?,'approved',?,?,?)", vs, doc, doc, hoursAgo(1));
      const mk = (id, completed) => ({ id, modality: 'CT', body_part: 'sọ não', completed_at: completed, submitted_at: hoursAgo(2), visit_id: v, visit_code: 'LK-PARTNER', series: [] });
      sv.imagingExt = { resultsForPatient: ({ patientIds }) => patientIds.includes(pid) ? [mk(701, hoursAgo(1)), mk(702, null)] : [] };
      return { pid, vs };
    });
    link(s, 'PKA', pf, X.pid);
    const j = await journey(bn, pf);
    assert.ok(j.items.some(x => x.kind === 'service_completed' && x.result?.kind === 'imaging' && x.result.id === X.vs));
    assert.ok(j.items.some(x => x.kind === 'service_completed' && x.result?.kind === 'ext_imaging' && x.result.id === 701));
    assert.ok(!j.items.some(x => x.result?.kind === 'ext_imaging' && x.result.id === 702), 'ca đối tác chưa completed');
    assert.ok(!j.items.some(x => String(x.ref?.kind).includes('img_lib')));
  } finally { await s.stop(); }
});

test('PJ-08: appointment/delivery của người khác và patient_id truyền tay không xuất hiện', async () => {
  const { s, bn, pf } = await setup();
  try {
    const X = await s.inClinic('PKA', (sv, db) => {
      const pid = patient(db, 'Bệnh Nhân Chính'), other = patient(db, 'Người Lạ');
      const doc = db.get("SELECT id FROM users WHERE username = 'bacsi'").id;
      db.run("INSERT INTO appointments(code, patient_id, doctor_id, start_at, end_at, duration_min, status, guest_name, guest_phone, notes) VALUES ('LH-NGUOI-LA',?,?,?,? ,30,'confirmed','Khách Bí Mật','0900000000','Ghi chú bí mật')", other, doc, '2027-01-06T08:00', '2027-01-06T08:30');
      const rx = db.run("INSERT INTO prescriptions(code, visit_id, patient_id, doctor_id, status) VALUES ('DT-NGUOI-LA',?,?,?,'issued')", visit(db, other), other, doc).id;
      db.run("INSERT INTO deliveries(code, source_type, source_id, patient_id, recipient_name, recipient_phone, address, status, delivered_at) VALUES ('GH-NGUOI-LA','prescription',?,?, 'Người Nhận Lạ','0911111111','Địa chỉ bí mật','delivered',?)", rx, other, hoursAgo(1));
      return { pid, other };
    });
    link(s, 'PKA', pf, X.pid);
    const j = await journey(bn, pf, 'PKA', `&patient_id=${X.other}`);
    const blob = JSON.stringify(j);
    for (const secret of ['LH-NGUOI-LA', 'Khách Bí Mật', 'Ghi chú bí mật', 'GH-NGUOI-LA', 'Người Nhận Lạ', 'Địa chỉ bí mật']) assert.ok(!blob.includes(secret));
    assert.ok(!j.items.some(x => x.ref?.kind === 'appointment' && x.visit_id == null && x.title === 'Lịch hẹn khám' && x.ref.id === X.other));
  } finally { await s.stop(); }
});

test('PJ-09: followup date-only, cursor ổn định, limit và khoảng >400 ngày', async () => {
  const { s, bn, pf } = await setup();
  try {
    const pid = await s.inClinic('PKA', (sv, db) => {
      const pid = patient(db, 'Nguyễn Văn Phân Trang'), v = visit(db, pid);
      const doc = db.get("SELECT id FROM users WHERE username = 'bacsi'").id;
      db.run("INSERT INTO followups(patient_id, visit_id, doctor_id, due_date, status) VALUES (?,?,?,?,'pending')", pid, v, doc, '2027-01-06');
      lab(db, v);
      db.run('UPDATE visits SET started_at = ?, finished_at = ? WHERE id = ?', hoursAgo(4), hoursAgo(1), v);
      return pid;
    });
    link(s, 'PKA', pf, pid);
    const page1 = await journey(bn, pf, 'PKA', '&limit=2');
    assert.equal(page1.items.length, 2); assert.ok(page1.next_cursor);
    const page2 = await journey(bn, pf, 'PKA', '&limit=2&cursor=' + encodeURIComponent(page1.next_cursor));
    assert.equal(page2.items.length, 2);
    assert.equal(new Set([...page1.items, ...page2.items].map(x => x.id)).size, 4, 'không lặp giữa hai trang');
    const again = await journey(bn, pf, 'PKA', '&limit=2');
    assert.deepEqual(again, page1, 'cursor/trang ổn định');
    const fu = (await journey(bn, pf)).items.find(x => x.kind === 'followup_due');
    assert.equal(fu.at, '2027-01-06');
    assert.equal(fu.sort_at, '2027-01-06T00:00:00+07:00');
    assert.equal(fu.time_precision, 'date');
    assert.equal(fu.planned, true);
    const bad = await bn.get(`/api/patient/records/PKA/journey?profile_id=${pf}&from=2026-01-01&to=2027-12-31`);
    assert.equal(bad.status, 400, 'khoảng >400 ngày');
    assert.equal((await bn.get(jUrl('PKA', pf, '&limit=101'))).status, 400);
  } finally { await s.stop(); }
});

test('PJ-10: JSON lộ trình không chứa actor KTV', async () => {
  const { s, bn, pf } = await setup();
  try {
    const pid = await s.inClinic('PKA', (sv, db) => {
      const pid = patient(db, 'Nguyễn Văn Không Lộ KTV'), v = visit(db, pid);
      const doc = db.get("SELECT id FROM users WHERE username = 'bacsi'").id, ktv = db.get("SELECT id FROM users WHERE username = 'ktv'").id;
      const vs = lab(db, v);
      db.run('UPDATE clinical_lab_orders SET collected_by = ?, collected_at = ?, started_by = ?, started_at = ?, entered_by = ?, entered_at = ?, approved_by = ?, approved_at = ? WHERE visit_service_id = ?', ktv, hoursAgo(6), ktv, hoursAgo(5), ktv, hoursAgo(3), doc, hoursAgo(1), vs);
      return pid;
    });
    link(s, 'PKA', pf, pid);
    const blob = JSON.stringify(await journey(bn, pf));
    for (const key of ['entered_by', 'approved_by', 'assignee', 'collected_by', 'assigned_to_me', 'assignment_id', 'assigned_at']) assert.ok(!blob.includes(key), key);
  } finally { await s.stop(); }
});

