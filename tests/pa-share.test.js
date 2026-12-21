// CS: chia sẻ liên phòng khám qua app bệnh nhân. Mặc định TẮT; mức 1 tóm tắt (chỉ khi lượt khám mở), mức 2 hồ sơ đầy đủ một lần (4 giờ),
// mức 3 khẩn cấp; nhập vào bệnh án, cảnh báo tương tác thuốc ngoài; nhật ký hai phía; không bắc cầu; rút đồng ý; quyền vai trò.
const test = require('node:test');
const assert = require('node:assert');
const { startPA, localStamp } = require('./pa_helper');

let seq = 0;
const stampAgo = (hours) => localStamp(new Date(Date.now() - hours * 3600e3));
const addDays = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return localStamp(d).slice(0, 10); };

const mkPatient = (s, code, name, o = {}) => s.inClinic(code, (sv, db) => db.run('INSERT INTO patients(code, full_name, dob, gender, allergy, medical_history) VALUES (?,?,?,?,?,?)',
  `BN-CS-${++seq}`, name, '1990-01-15', 'female', o.allergy ?? null, o.history ?? null).id);
const mkDrug = (s, code, name, ai) => s.inClinic(code, (sv, db) => db.run('INSERT INTO drugs(code, name, active_ingredient, strength, dosage_form, route, unit) VALUES (?,?,?,?,?,?,?)',
  `CS${++seq}${Date.now() % 100000}`, name, ai, '20mg', 'viên', 'uống', 'viên').id);
const mkVisit = (s, code, pid, o = {}) => s.inClinic(code, (sv, db) => db.run('INSERT INTO visits(code, patient_id, doctor_id, status, reason, registered_at, finished_at) VALUES (?,?,?,?,?,?,?)',
  `LK-CS-${++seq}`, pid, o.doctor ?? null, o.status ?? 'waiting', 'Khám', o.at ?? stampAgo(0), o.finished ?? null).id);
const mkRx = (s, code, pid, visitId, drugId, o = {}) => s.inClinic(code, (sv, db) => {
  const doc = db.get("SELECT id FROM users WHERE username = 'bacsi'").id;
  const rx = db.run('INSERT INTO prescriptions(code, visit_id, patient_id, doctor_id, diagnosis_icd, status, issued_at) VALUES (?,?,?,?,?,?,?)', `DT-CS-${++seq}`, visitId, pid, doc, 'E78', 'issued', o.at ?? stampAgo(24)).id;
  db.run('INSERT INTO prescription_items(prescription_id, drug_id, quantity, unit, dose, frequency, route, days) VALUES (?,?,?,?,?,?,?,?)', rx, drugId, 30, 'viên', '1 viên', 'tối', 'uống', o.days ?? 30);
  return rx;
});
const link = (s, profileId, tenant, patientId) => s.p.pdb.run("INSERT INTO pa_links(profile_id, tenant_code, patient_id, patient_code, method, level) VALUES (?,?,?,?, 'staff', 'M1')", profileId, tenant, patientId, 'BN' + patientId);
const sharePost = (c, body) => c.put('/api/patient/sharing', { accept: true, text_version: '0.1-nhap', ...body });
const external = (c, v) => c.get(`/api/pa-share/visits/${v}/external`);
const count = (s, sql, ...a) => s.p.pdb.get(sql, ...a).n;
const audits = (s, code, action) => s.inClinic(code, (sv, db) => db.all('SELECT * FROM audit_log WHERE action = ?', action));

// PKA: bệnh nhân có dị ứng + tiền sử + bệnh mạn + đơn simvastatin (30 ngày). PKB: lượt khám đang mở của cùng người, đã liên kết cả hai.
async function setup(opts = {}) {
  const s = await startPA({ clinics: opts.clinics || ['PKA', 'PKB'] });
  const bn = await s.patient('0901000001', { full_name: 'Nguyễn Thị Chia Sẻ', dob: '1990-01-15', gender: 'female' });
  const me = await bn.me();
  const simva = mkDrug(s, 'PKA', 'Simvastatin 20mg', 'simvastatin');
  const clari = mkDrug(s, 'PKB', 'Clarithromycin 500mg', 'clarithromycin');
  const pa = mkPatient(s, 'PKA', 'Nguyễn Thị Chia Sẻ', { allergy: 'Penicillin', history: 'Hen phế quản' });
  const va = mkVisit(s, 'PKA', pa, { status: 'done', finished: stampAgo(24), at: stampAgo(25) });
  mkRx(s, 'PKA', pa, va, simva);
  s.inClinic('PKA', (sv, db) => db.run("INSERT INTO clinical_chronic(patient_id, icd, name, targets, status) VALUES (?,?,?,?, 'active')", pa, 'E78', 'Rối loạn mỡ máu', '[]'));
  const pb = mkPatient(s, 'PKB', 'Nguyễn Thị Chia Sẻ', { allergy: 'Aspirin' });
  const vb = mkVisit(s, 'PKB', pb);
  link(s, me.self_profile_id, 'PKA', pa); link(s, me.self_profile_id, 'PKB', pb);
  const docB = await s.staff('PKB', 'bacsi');
  return { s, bn, me, simva, clari, pa, pb, vb, docB, profile: me.self_profile_id };
}

test('CS: mặc định tắt; chưa liên kết; bật đồng ý cần OTP; thấy tóm tắt khi lượt khám mở; nhật ký hai phía và gộp thông báo', async () => {
  const f = await setup();
  const { s, bn, vb, docB, profile } = f;
  try {
    // chưa đồng ý: không thấy dữ liệu, được gợi ý xin đồng ý
    let r = (await external(docB, vb)).data;
    assert.equal(r.linked, true); assert.equal(r.consent, false); assert.equal(r.can_request, true); assert.equal(r.sources, undefined);
    assert.equal(count(s, 'SELECT COUNT(*) n FROM pa_access_log'), 0, 'chưa đồng ý thì không ghi nhật ký xem');
    // bệnh nhân chưa liên kết app
    const pc = mkPatient(s, 'PKB', 'Người Chưa Liên Kết'), vc = mkVisit(s, 'PKB', pc);
    assert.equal((await external(docB, vc)).data.linked, false);
    // bật đồng ý: cần OTP xác nhận lại; phải đọc văn bản đúng phiên bản
    const bad = await sharePost(bn, { enabled: true, profile_id: profile });
    assert.equal(bad.status, 403); assert.equal(bad.data.need_elevation, true);
    await bn.elevate();
    assert.equal((await bn.put('/api/patient/sharing', { enabled: true, profile_id: profile, text_version: '0.1-nhap' })).status, 400, 'thiếu accept');
    const old = await sharePost(bn, { enabled: true, profile_id: profile, text_version: '0.0' });
    assert.equal(old.status, 409); assert.equal(old.data.text_version, '0.1-nhap');
    assert.equal((await sharePost(bn, { enabled: true, profile_id: profile, scopes: ['khong-co'] })).status, 400);
    const on = await sharePost(bn, { enabled: true, profile_id: profile, scopes: ['allergy', 'history', 'chronic', 'meds'] });
    assert.equal(on.status, 200, JSON.stringify(on.data)); assert.equal(on.data.consent.text_version, '0.1-nhap');
    const view = (await bn.get('/api/patient/sharing?profile_id=' + profile)).data;
    assert.equal(view.consent.target, '*'); assert.equal(view.clinics.length, 2); assert.ok(view.text.draft);
    // bác sĩ PKB thấy tóm tắt từ PKA
    r = (await external(docB, vb)).data;
    assert.equal(r.consent, true); assert.equal(r.sources.length, 1);
    const a = r.sources[0];
    assert.equal(a.tenant_code, 'PKA'); assert.match(a.clinic, /PKA/);
    assert.deepEqual(a.allergies.map(x => x.text), ['Penicillin']);
    assert.deepEqual(a.history.map(x => x.text), ['Hen phế quản']);
    assert.equal(a.chronic[0].icd, 'E78');
    assert.equal(a.meds.length, 1); assert.match(a.meds[0].name, /Simvastatin/); assert.ok(a.meds[0].until >= addDays(0));
    assert.equal(a.vaccines, undefined, 'mục không được chọn thì không trả');
    // nhật ký: nền tảng + phòng khám nguồn + phòng khám xem + thông báo gộp
    assert.equal(count(s, "SELECT COUNT(*) n FROM pa_access_log WHERE what = 'summary' AND source_tenant = 'PKA' AND viewer_tenant = 'PKB'"), 1);
    const al = audits(s, 'PKA', 'external_view'); assert.equal(al.length, 1); assert.match(al[0].username, /PKB/); assert.doesNotMatch(al[0].detail, /Penicillin|Simvastatin/, 'nhật ký không chứa nội dung sức khỏe');
    assert.equal(audits(s, 'PKB', 'external_view').length, 1);
    await external(docB, vb); await external(docB, vb);
    assert.equal(count(s, "SELECT COUNT(*) n FROM pa_access_log WHERE what = 'summary'"), 1, 'xem lặp liên tục chỉ ghi một dòng');
    const notes = (await bn.get('/api/patient/notifications')).data.items.filter(n => n.kind === 'share_view');
    assert.equal(notes.length, 1, 'gộp thông báo theo lượt khám'); assert.doesNotMatch(notes[0].title + notes[0].body, /Penicillin|Simvastatin|Hen/);
    const log = (await bn.get('/api/patient/access-log')).data.items;
    assert.equal(log.length, 1); assert.equal(log[0].what, 'summary'); assert.equal(log[0].viewer_name, 'BS. Mẫu'); assert.match(log[0].basis_label, /đồng ý/); assert.equal(log[0].source_tenant, 'PKA');
    assert.ok(!JSON.stringify(log).includes('Penicillin'));
    // người khác không thấy nhật ký của mình
    const other = await s.patient('0902000002');
    assert.equal((await other.get('/api/patient/access-log')).data.items.length, 0);
    // nhật ký chỉ thêm
    assert.throws(() => s.p.pdb.run("UPDATE pa_access_log SET what = 'x'"), /append-only/);
    assert.throws(() => s.p.pdb.run('DELETE FROM pa_access_log'), /append-only/);
  } finally { await s.stop(); }
});

test('CS: hạn lượt khám (đang mở, xong +24 giờ, quá hạn, hủy)', async () => {
  const f = await setup();
  const { s, bn, pb, docB, profile } = f;
  try {
    await bn.elevate(); await sharePost(bn, { enabled: true, profile_id: profile });
    const ok = async (v) => (await external(docB, v)).data;
    const vDone2h = mkVisit(s, 'PKB', pb, { status: 'done', finished: stampAgo(2), at: stampAgo(3), doctor: f.docB.me.id });
    const vDone25h = mkVisit(s, 'PKB', pb, { status: 'done', finished: stampAgo(25), at: stampAgo(26), doctor: f.docB.me.id });
    const vStale = mkVisit(s, 'PKB', pb, { status: 'waiting', at: stampAgo(24 * 4) });
    const vCancel = mkVisit(s, 'PKB', pb, { status: 'cancelled', doctor: f.docB.me.id });
    assert.equal((await ok(f.vb)).consent, true, 'đang chờ');
    assert.equal((await ok(vDone2h)).consent, true, 'xong 2 giờ trước vẫn xem được');
    const late = await ok(vDone25h);
    assert.ok(!late.consent); assert.equal(late.open, false, 'quá 24 giờ sau khi xong: hết quyền');
    assert.equal(late.sources, undefined);
    // bác sĩ khác chi nhánh/khác lượt khám đã đóng: không xem được lượt khám của người khác
    const doc2 = await s.staff('PKB', 'bacsi2');
    assert.equal((await external(doc2, vDone2h)).status, 403, 'lượt khám đã xong chỉ bác sĩ của lượt khám xem');
    assert.equal((await external(doc2, f.vb)).status, 200, 'bác sĩ cùng chi nhánh khi lượt khám đang mở');
    assert.equal((await ok(vStale)).open, false, 'lượt chờ từ nhiều ngày trước coi như đã đóng');
    assert.equal((await external(docB, vCancel)).data.open, false);
    // hết hạn thật sự chặn cả yêu cầu/khẩn cấp
    assert.equal((await docB.post(`/api/pa-share/visits/${vDone25h}/request`, { scope: 'summary' })).status, 409);
    assert.equal((await docB.post(`/api/pa-share/visits/${vDone25h}/emergency`, { reason: 'Bệnh nhân cấp cứu, cần biết dị ứng' })).status, 409);
  } finally { await s.stop(); }
});

test('CS: nhập vào bệnh án, cảnh báo tương tác với thuốc ngoài khi kê đơn ở phòng khám xem', async () => {
  const f = await setup();
  const { s, bn, vb, pb, docB, clari, profile } = f;
  try {
    await bn.elevate(); await sharePost(bn, { enabled: true, profile_id: profile });
    const st = await docB.post(`/api/clinical/visits/${vb}/start`); assert.equal(st.status, 200, JSON.stringify(st.data));
    const enc = st.data.encounter_id;
    const sum = (await external(docB, vb)).data.sources[0];
    const check = () => docB.post(`/api/clinical/encounters/${enc}/check-rx`, { items: [{ drug_id: clari, per_dose: 1, times_per_day: 2, days: 5, route: 'uống' }] });
    assert.equal((await check()).data.warnings.filter(w => w.kind === 'interaction').length, 0, 'chưa nhập thì chưa cảnh báo');
    // nhập: dị ứng + thuốc + bệnh mạn
    const pick = (k) => [...sum.allergies, ...sum.meds, ...sum.chronic].find(x => x.key.startsWith(k)).key;
    const imp = await docB.post(`/api/pa-share/visits/${vb}/import`, { items: [{ source: 'PKA', key: pick('allergy:') }, { source: 'PKA', key: pick('med:') }, { source: 'PKA', key: pick('chronic:') }, { source: 'PKA', key: 'med:khongco' }] });
    assert.equal(imp.status, 200, JSON.stringify(imp.data)); assert.equal(imp.data.imported, 3); assert.equal(imp.data.skipped.length, 1);
    const pt = s.inClinic('PKB', (sv, db) => db.get('SELECT allergy FROM patients WHERE id = ?', pb));
    assert.match(pt.allergy, /Aspirin/); assert.match(pt.allergy, /\[Từ Phòng khám PKA ngày \d{4}-\d{2}-\d{2}\] Penicillin/);
    const em = s.inClinic('PKB', (sv, db) => db.all('SELECT * FROM pa_external_meds'));
    assert.equal(em.length, 1); assert.match(em[0].name, /Simvastatin/); assert.equal(em[0].source_tenant, 'PKA');
    const raw = s.inClinic('PKB', (sv, db) => db.raw.prepare('SELECT name FROM pa_external_meds').get().name);
    assert.ok(String(raw).startsWith('enc1:'), 'cột tên thuốc ngoài được mã hóa');
    assert.equal(s.inClinic('PKB', (sv, db) => db.get('SELECT COUNT(*) n FROM pa_external_conditions').n), 1);
    // nhập lại: bỏ qua trùng
    assert.equal((await docB.post(`/api/pa-share/visits/${vb}/import`, { items: [{ source: 'PKA', key: pick('med:') }, { source: 'PKA', key: pick('allergy:') }] })).data.imported, 0);
    assert.equal(count(s, "SELECT COUNT(*) n FROM pa_access_log WHERE what = 'import'"), 1);
    // kê đơn clarithromycin: tương tác chống chỉ định với simvastatin (thuốc ngoài)
    const w = (await check()).data.warnings.find(x => x.kind === 'interaction');
    assert.ok(w, 'có cảnh báo tương tác'); assert.equal(w.blocking, true); assert.match(w.message, /đang dùng, kê ở Phòng khám PKA/);
    // dị ứng nhập từ ngoài cũng vào cảnh báo dị ứng: dùng amoxicillin (nhóm penicillin) nếu danh mục có luật; tối thiểu hồ sơ đã ghi nguồn
    // kê đơn thật: cần giấy phép hành nghề; có thì phải xác nhận lý do
    const owner = await s.staff('PKB', 'chu');
    assert.equal((await owner.put(`/api/users/${docB.me.id}`, { practice_license_no: 'CCHN-001234' })).status, 200);
    await docB.put(`/api/clinical/encounters/${enc}`, { dx_primary_icd: 'J06.9', reason: 'Viêm họng' });
    const rx = await docB.post(`/api/clinical/encounters/${enc}/prescribe`, { items: [{ drug_id: clari, per_dose: 1, times_per_day: 2, days: 5, route: 'uống' }] });
    assert.equal(rx.status, 200, JSON.stringify(rx.data)); assert.equal(rx.data.needs_confirmation, true);
    // đánh dấu đã ngừng thuốc ngoài: hết cảnh báo
    const list = (await docB.get(`/api/pa-share/patients/${pb}/external-meds`)).data;
    assert.equal(list.length, 1);
    const nurse = await s.staff('PKB', 'dieuduong');
    assert.equal((await nurse.post(`/api/pa-share/patients/${pb}/external-meds/${list[0].id}/stop`, {})).status, 403, 'điều dưỡng không ngừng thuốc');
    assert.equal((await docB.post(`/api/pa-share/patients/${pb}/external-meds/${list[0].id}/stop`, { reason: 'Bệnh nhân báo đã ngừng' })).status, 200);
    assert.equal((await docB.post(`/api/pa-share/patients/${pb}/external-meds/${list[0].id}/stop`, {})).status, 409);
    assert.equal((await check()).data.warnings.filter(x => x.kind === 'interaction').length, 0);
    // lỗi dịch vụ không chặn kê đơn
    s.inClinic('PKB', (sv) => { sv.pa_share.externalDrugs = () => { throw new Error('hỏng'); }; });
    assert.equal((await check()).status, 200);
  } finally { await s.stop(); }
});

test('CS: không bắc cầu, nguồn tắt chia sẻ, bên xem tắt chia sẻ', async () => {
  const f = await setup({ clinics: ['PKA', 'PKB', 'PKC'] });
  const { s, bn, vb, pb, docB, me, profile } = f;
  try {
    await bn.elevate(); await sharePost(bn, { enabled: true, profile_id: profile });
    // PKB nhập dữ liệu từ PKA vào bệnh án của mình
    await docB.post(`/api/clinical/visits/${vb}/start`);
    const sum = (await external(docB, vb)).data.sources[0];
    await docB.post(`/api/pa-share/visits/${vb}/import`, { items: [...sum.allergies, ...sum.meds].map(x => ({ source: 'PKA', key: x.key })) });
    // PKC: bệnh nhân khám ở PKC, đã liên kết
    const pcx = mkPatient(s, 'PKC', 'Nguyễn Thị Chia Sẻ'), vcx = mkVisit(s, 'PKC', pcx);
    link(s, profile, 'PKC', pcx);
    const docC = await s.staff('PKC', 'bacsi');
    const r = (await external(docC, vcx)).data;
    assert.equal(r.consent, true); assert.deepEqual(r.sources.map(x => x.tenant_code).sort(), ['PKA', 'PKB']);
    const b = r.sources.find(x => x.tenant_code === 'PKB');
    assert.deepEqual(b.allergies.map(x => x.text), ['Aspirin'], 'chỉ dị ứng PKB tự ghi, không có dòng nhập từ PKA');
    assert.deepEqual(b.meds, [], 'thuốc ngoài đã nhập ở PKB không chia tiếp');
    assert.equal(JSON.stringify(b).includes('Penicillin') || JSON.stringify(b).includes('Simvastatin'), false);
    // đồng ý chỉ cho một nguồn
    await sharePost(bn, { enabled: true, profile_id: profile, sources: ['PKA'] });
    assert.deepEqual((await external(docC, vcx)).data.sources.map(x => x.tenant_code), ['PKA']);
    // đồng ý chỉ cho một phòng khám nhận (PKB), PKC không thấy
    await sharePost(bn, { enabled: true, profile_id: profile, target: 'PKB' });
    assert.equal((await external(docC, vcx)).data.consent, false);
    assert.equal((await external(docB, vb)).data.consent, true);
    assert.equal((await sharePost(bn, { enabled: true, profile_id: profile, target: 'PKZ' })).status, 400);
    await sharePost(bn, { enabled: true, profile_id: profile });
    // PKA tắt chia sẻ: không làm nguồn
    s.inClinic('PKA', (sv, db) => db.run("INSERT INTO settings(key, value) VALUES ('patientapp.share_enabled','0') ON CONFLICT(key) DO UPDATE SET value = excluded.value"));
    assert.deepEqual((await external(docC, vcx)).data.sources.map(x => x.tenant_code), ['PKB']);
    assert.equal((await bn.get('/api/patient/sharing?profile_id=' + profile)).data.clinics.find(c => c.code === 'PKA').share_enabled, false);
    // PKC tắt chia sẻ: không làm bên xem
    s.inClinic('PKC', (sv, db) => db.run("INSERT INTO settings(key, value) VALUES ('patientapp.share_enabled','0') ON CONFLICT(key) DO UPDATE SET value = excluded.value"));
    assert.equal((await external(docC, vcx)).data.enabled, false);
    assert.equal((await docC.post(`/api/pa-share/visits/${vcx}/request`, { scope: 'summary' })).status, 403);
    assert.equal((await docC.post(`/api/pa-share/visits/${vcx}/emergency`, { reason: 'Cấp cứu, cần biết dị ứng ngay' })).status, 403);
    // phòng khám tắt app bệnh nhân: cũng không tham gia
    s.inClinic('PKA', (sv, db) => db.run("INSERT INTO settings(key, value) VALUES ('patientapp.share_enabled','1') ON CONFLICT(key) DO UPDATE SET value = excluded.value"));
    s.inClinic('PKB', (sv, db) => db.run("INSERT INTO settings(key, value) VALUES ('patientapp.enabled','0') ON CONFLICT(key) DO UPDATE SET value = excluded.value"));
    s.inClinic('PKC', (sv, db) => db.run("INSERT INTO settings(key, value) VALUES ('patientapp.share_enabled','1') ON CONFLICT(key) DO UPDATE SET value = excluded.value"));
    assert.deepEqual((await external(docC, vcx)).data.sources.map(x => x.tenant_code), ['PKA']);
    void me; void pb;
  } finally { await s.stop(); }
});

test('CS: mức 2 (hồ sơ đầy đủ một lần, 4 giờ, OTP) và yêu cầu đồng ý tóm tắt', async () => {
  const f = await setup({ clinics: ['PKA', 'PKB', 'PKC'] });
  const { s, bn, vb, docB, profile } = f;
  try {
    // chưa bật đồng ý: bác sĩ xin xem tóm tắt -> bệnh nhân duyệt (OTP + đọc văn bản) -> thành đồng ý riêng cho PKB
    const sq = await docB.post(`/api/pa-share/visits/${vb}/request`, { scope: 'summary' });
    assert.equal(sq.status, 200, JSON.stringify(sq.data)); assert.equal(sq.data.status, 'pending');
    assert.equal((await docB.post(`/api/pa-share/visits/${vb}/request`, { scope: 'summary' })).data.existing, true, 'không gửi trùng');
    assert.equal((await docB.post(`/api/pa-share/visits/${vb}/request`, { scope: 'sai' })).status, 400);
    assert.equal((await bn.get('/api/patient/me')).data.pending_share_requests, 1);
    const lst = (await bn.get('/api/patient/share-requests')).data;
    assert.equal(lst.pending, 1); assert.equal(lst.items[0].viewer_clinic, 'Phòng khám PKB'); assert.equal(lst.items[0].scope, 'summary');
    assert.equal((await bn.post(`/api/patient/share-requests/${sq.data.request_id}/approve`, { accept: true, text_version: '0.1-nhap' })).status, 403, 'duyệt cần OTP');
    // tài khoản khác không thấy/duyệt
    const other = await s.patient('0902000002');
    assert.equal((await other.post(`/api/patient/share-requests/${sq.data.request_id}/approve`, {})).status, 404);
    assert.equal((await other.get('/api/patient/share-requests')).data.items.length, 0);
    const fq = await docB.post(`/api/pa-share/visits/${vb}/request`, { scope: 'full', reason: 'Đau ngực, cần xem các lần khám trước' });
    assert.equal(fq.status, 200); const id = fq.data.request_id;
    assert.equal((await bn.post(`/api/patient/share-requests/${id}/approve`, {})).status, 403, 'duyệt hồ sơ đầy đủ cần OTP');
    await bn.elevate();
    assert.equal((await bn.post(`/api/patient/share-requests/${sq.data.request_id}/approve`, { text_version: '0.1-nhap' })).status, 400, 'phải đồng ý văn bản');
    assert.equal((await bn.post(`/api/patient/share-requests/${sq.data.request_id}/approve`, { accept: true, text_version: '0.1-nhap' })).status, 200);
    assert.equal((await external(docB, vb)).data.consent, true);
    assert.equal((await docB.post(`/api/pa-share/visits/${vb}/request`, { scope: 'summary' })).status, 409, 'đã đồng ý rồi');
    // mức 2
    assert.equal((await docB.post(`/api/pa-share/visits/${vb}/request`, { scope: 'full' })).status, 400, 'cần lý do');
    assert.equal((await docB.get(`/api/pa-share/requests/${id}`)).data.status, 'pending');
    assert.equal((await docB.get(`/api/pa-share/requests/${id}/record`)).status, 409, 'chưa duyệt thì chưa xem được');
    const req = (await bn.get('/api/patient/share-requests?status=pending')).data.items.find(x => x.id === id);
    assert.equal(req.reason, 'Đau ngực, cần xem các lần khám trước'); assert.equal(req.viewer_name, 'BS. Mẫu');
    assert.equal((await bn.post(`/api/patient/share-requests/${id}/approve`, {})).status, 200);
    assert.equal((await bn.post(`/api/patient/share-requests/${id}/approve`, {})).status, 409, 'đã xử lý');
    const row = s.p.pdb.get('SELECT * FROM pa_share_requests WHERE id = ?', id);
    const hours = (Date.parse(row.expires_at) - Date.parse(row.decided_at)) / 3600e3;
    assert.ok(Math.abs(hours - 4) < 0.01, 'hiệu lực 4 giờ');
    assert.ok(!String(row.reason).includes('Đau ngực'), 'lý do mã hóa ở nền tảng');
    const rec = await docB.get(`/api/pa-share/requests/${id}/record`);
    assert.equal(rec.status, 200, JSON.stringify(rec.data));
    assert.equal(rec.data.sources.length, 1); assert.equal(rec.data.sources[0].tenant_code, 'PKA');
    assert.equal(rec.data.sources[0].visits.length, 1); assert.match(rec.data.sources[0].visits[0].prescriptions[0].items[0].name, /Simvastatin/);
    assert.equal(s.p.pdb.get('SELECT used_count FROM pa_share_requests WHERE id = ?', id).used_count, 1);
    assert.equal(count(s, "SELECT COUNT(*) n FROM pa_access_log WHERE what = 'full' AND basis = ?", 'request:' + id), 1);
    assert.equal(audits(s, 'PKA', 'external_view').filter(a => JSON.parse(a.detail).what === 'full').length, 1);
    assert.ok((await bn.get('/api/patient/notifications')).data.items.some(n => n.kind === 'share_view' && /hồ sơ đầy đủ/.test(n.title)));
    // chỉ người xin được xem; phòng khám khác không thấy yêu cầu
    const doc2 = await s.staff('PKB', 'bacsi2');
    assert.equal((await doc2.get(`/api/pa-share/requests/${id}/record`)).status, 403);
    const docC = await s.staff('PKC', 'bacsi');
    assert.equal((await docC.get(`/api/pa-share/requests/${id}`)).status, 404);
    assert.equal((await docC.get(`/api/pa-share/requests/${id}/record`)).status, 404);
    // quá 4 giờ: hết hạn
    s.p.pdb.run('UPDATE pa_share_requests SET expires_at = ? WHERE id = ?', new Date(Date.now() - 1000).toISOString(), id);
    assert.equal((await docB.get(`/api/pa-share/requests/${id}/record`)).status, 403);
    assert.equal((await docB.get(`/api/pa-share/requests/${id}`)).data.status, 'expired');
    // từ chối
    const fq2 = await docB.post(`/api/pa-share/visits/${vb}/request`, { scope: 'full', reason: 'Xin lại lần hai' });
    assert.equal((await bn.post(`/api/patient/share-requests/${fq2.data.request_id}/deny`, {})).status, 200, 'từ chối không cần OTP');
    assert.equal((await docB.get(`/api/pa-share/requests/${fq2.data.request_id}/record`)).status, 403);
    // yêu cầu quá hạn chờ: tự hết hạn
    const fq3 = await docB.post(`/api/pa-share/visits/${vb}/request`, { scope: 'full', reason: 'Xin lần ba' });
    s.p.pdb.run('UPDATE pa_share_requests SET expires_at = ? WHERE id = ?', new Date(Date.now() - 1000).toISOString(), fq3.data.request_id);
    assert.equal((await bn.post(`/api/patient/share-requests/${fq3.data.request_id}/approve`, {})).status, 409);
    assert.equal((await bn.get('/api/patient/me')).data.pending_share_requests, 0);
  } finally { await s.stop(); }
});

test('CS: mức 3 khẩn cấp, rút đồng ý, quyền vai trò', async () => {
  const f = await setup();
  const { s, bn, vb, pb, docB, profile } = f;
  try {
    const em = (c, v, reason) => c.post(`/api/pa-share/visits/${v}/emergency`, { reason });
    // chưa đồng ý, chưa duyệt: khẩn cấp vẫn xem được nhưng phải có lý do và quyền
    assert.equal((await em(docB, vb, 'ngắn')).status, 400);
    const e = await em(docB, vb, 'Bệnh nhân lơ mơ, cần biết dị ứng thuốc');
    assert.equal(e.status, 200, JSON.stringify(e.data)); assert.equal(e.data.basis, 'emergency'); assert.equal(e.data.sources[0].allergies[0].text, 'Penicillin');
    assert.equal(e.data.sources[0].meds.length, 1);
    const ph = audits(s, 'PKA', 'external_view').find(a => JSON.parse(a.detail).what === 'emergency');
    assert.equal(JSON.parse(ph.detail).level, 'high'); assert.match(JSON.parse(ph.detail).reason, /lơ mơ/);
    assert.equal(audits(s, 'PKB', 'external_emergency').length, 1);
    const log = (await bn.get('/api/patient/access-log')).data.items.find(x => x.what === 'emergency');
    assert.equal(log.basis_label, 'Truy cập khẩn cấp'); assert.match(log.reason, /lơ mơ/);
    const n1 = (await bn.get('/api/patient/notifications')).data.items.filter(n => n.kind === 'share_emergency');
    assert.equal(n1.length, 1); assert.equal(n1[0].tenant_code, 'PKB');
    await em(docB, vb, 'Vẫn đang cấp cứu, kiểm tra lại'); 
    assert.equal((await bn.get('/api/patient/notifications')).data.items.filter(n => n.kind === 'share_emergency').length, 2, 'khẩn cấp báo mọi lần');
    // quyền: lễ tân/dược sĩ không có quyền; điều dưỡng có quyền break_glass theo mặc định nhưng lượt khám thì cùng chi nhánh
    for (const u of ['tieptan', 'duocsi', 'thungan']) {
      const c = await s.staff('PKB', u);
      assert.equal((await em(c, vb, 'Cần xem gấp dị ứng thuốc')).status, 403, u);
      assert.equal((await external(c, vb)).status, 403, u);
    }
    const nurse = await s.staff('PKB', 'dieuduong');
    assert.equal((await external(nurse, vb)).status, 200, 'điều dưỡng xem được khi lượt khám đang mở');
    assert.equal((await nurse.post(`/api/pa-share/visits/${vb}/import`, { items: [{ source: 'PKA', key: 'allergy:x' }] })).status, 403, 'điều dưỡng không nhập vào bệnh án');
    // khẩn cấp cần liên kết
    const pc = mkPatient(s, 'PKB', 'Chưa Liên Kết'), vc = mkVisit(s, 'PKB', pc);
    assert.equal((await em(docB, vc, 'Cần xem gấp dị ứng thuốc')).status, 409);
    // thu hồi quyền break_glass của bác sĩ 2 -> không dùng được
    const doc2 = await s.staff('PKB', 'bacsi2');
    s.inClinic('PKB', (sv, db) => db.run("INSERT INTO user_permissions(user_id, perm, effect) VALUES (?, 'clinical.break_glass', 'deny')", doc2.me.id));
    assert.equal((await em(await s.staff('PKB', 'bacsi2'), vb, 'Cần xem gấp dị ứng thuốc')).status, 403);
    // rút đồng ý: không cần OTP, có hiệu lực ngay
    await bn.elevate(); await sharePost(bn, { enabled: true, profile_id: profile });
    assert.equal((await external(docB, vb)).data.consent, true);
    s.p.pdb.run('UPDATE pa_sessions SET elevated_until = NULL');   // rút đồng ý không cần xác nhận lại
    const off = await bn.put('/api/patient/sharing', { enabled: false, profile_id: profile });
    assert.equal(off.status, 200); assert.equal(off.data.withdrawn, 1);
    const r = (await external(docB, vb)).data;
    assert.equal(r.consent, false); assert.equal(r.sources, undefined);
    assert.equal(count(s, "SELECT COUNT(*) n FROM pa_consents WHERE status = 'withdrawn'"), 1);
    assert.equal(count(s, "SELECT COUNT(*) n FROM pa_consents WHERE status = 'active'"), 0);
    assert.ok(s.p.pdb.get("SELECT withdrawn_at FROM pa_consents WHERE status = 'withdrawn'").withdrawn_at);
    assert.equal(count(s, "SELECT COUNT(*) n FROM pa_audit WHERE action IN ('share_consent_on','share_consent_off')"), 2);
    void pb;
  } finally { await s.stop(); }
});

test('CS: bệnh nhân chỉ sửa đồng ý của hồ sơ mình; hồ sơ người nhà; khóa dữ liệu', async () => {
  const f = await setup();
  const { s, bn, profile } = f;
  try {
    const other = await s.patient('0902000002');
    assert.equal((await other.get('/api/patient/sharing?profile_id=' + profile)).status, 404);
    await other.elevate();
    assert.equal((await sharePost(other, { enabled: true, profile_id: profile })).status, 404);
    // hồ sơ chưa liên kết phòng khám nào: không bật được
    assert.equal((await sharePost(other, { enabled: true })).status, 409);
    // người nhà: bật được cho hồ sơ con
    const kid = (await bn.post('/api/patient/profiles', { relation: 'child', full_name: 'Nguyễn Bé', dob: '2020-03-04', gender: 'female', confirm_guardian: true })).data;
    assert.equal((await bn.get('/api/patient/sharing?profile_id=' + kid.id)).data.consent, null, 'mặc định tắt');
    // cột nhạy cảm ở nền tảng đã mã hóa
    await bn.elevate(); await sharePost(bn, { enabled: true, profile_id: profile });
    const rq = (await s.staff('PKB', 'bacsi').then(c => c.post(`/api/pa-share/visits/${f.vb}/request`, { scope: 'full', reason: 'Chi tiết lý do rất nhạy cảm' }))).data;
    assert.ok(rq.request_id);
    assert.ok(!JSON.stringify(s.p.pdb.all('SELECT * FROM pa_share_requests')).includes('nhạy cảm'));
    // route bác sĩ cần đăng nhập nhân viên
    assert.equal((await s.client().get(`/api/pa-share/visits/${f.vb}/external`)).status, 401);
  } finally { await s.stop(); }
});
