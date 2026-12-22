// Đợt 5, nhóm DPS: bác sĩ đọc phim của đối tác KÝ báo cáo CĐHA, tiếp nhận nộp PDF, danh sách chờ đọc, mẫu, phòng khám trả ca, nguồn tin đẩy dp.js.
// Chạy: node --test --no-warnings tests/m-dps.test.js
const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { start } = require('./helper');
const dp = require('../modules/push/sources/dp.js');
const bs = require('../modules/push/sources/bs.js');

// Tạo tài khoản đối tác bằng API của admin rồi đăng nhập (mẫu của partner-roles.test.js)
async function partner(t, o) {
  const username = 'p' + Math.random().toString(36).slice(2, 9), password = 'Passw0rd123';
  const r = await t.admin.post('/api/users', { username, full_name: o.full_name || username, password, kind: 'partner', ...o });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const c = t.client();
  await c.post('/api/auth/login', { username, password });
  await c.post('/api/auth/password', { old_password: password, new_password: password + 'x' });
  c.userId = r.data.id; c.username = username;
  return c;
}
const P = '/api/imaging/ptl';
const PDF = Buffer.from('%PDF-1.4\nx\n%%EOF');

async function world() {
  const t = await start();
  const db = t.db, w = { t, db };
  w.doctor = await t.login('doctor');            // bác sĩ chỉ định của phòng khám
  w.ktv = await t.login('technician');
  w.tt = await t.login('receptionist');
  w.svc = db.get("SELECT id FROM services WHERE category = 'imaging' LIMIT 1")?.id ?? db.run("INSERT INTO services(code, name, category, price) VALUES ('CT-DPS','CT sọ não','imaging',1500000)").id;
  w.pat = db.run("INSERT INTO patients(code, full_name, dob, gender) VALUES ('BN-DPS1','Nguyễn Văn An','1990-05-01','male')").id;
  w.pA = db.run("INSERT INTO ph_partners(code, name, types) VALUES ('DT-DPS-A','Trung tâm A','imaging')").id;
  w.pB = db.run("INSERT INTO ph_partners(code, name, types) VALUES ('DT-DPS-B','Trung tâm B','imaging')").id;
  w.staffA = await partner(t, { partner_type: 'imaging', partner_id: w.pA, partner_role: 'staff' });
  w.docA = await partner(t, { partner_type: 'imaging', partner_id: w.pA, partner_role: 'doctor', practice_license_no: 'CCHN-A-001', full_name: 'BS. Lê Minh' });
  w.doc2A = await partner(t, { partner_type: 'imaging', partner_id: w.pA, partner_role: 'doctor', practice_license_no: 'CCHN-A-002', full_name: 'BS. Hoàng Nam' });
  w.docB = await partner(t, { partner_type: 'imaging', partner_id: w.pB, partner_role: 'doctor', practice_license_no: 'CCHN-B-001' });
  w.staffB = await partner(t, { partner_type: 'imaging', partner_id: w.pB, partner_role: 'staff' });
  for (const d of [w.docA, w.doc2A, w.docB]) assert.equal((await t.admin.put('/api/imaging/reader-scopes/' + d.userId, { modalities: ['ALL'] })).status, 200);   // Đợt 9: phạm vi hành nghề trước khi ký
  w.n = 0;
  // Ca mới: chỉ định -> phòng khám gửi đối tác A; images = số tệp DICOM sẵn sàng thêm vào
  w.mk = async ({ images = 1, pdf = false, priority = 'routine', partner_id = w.pA } = {}) => {
    const v = db.run("INSERT INTO visits(code, patient_id, doctor_id, status) VALUES (?,?,?,'examining')", 'V-DPS' + (++w.n) + Math.random().toString(36).slice(2, 6), w.pat, w.doctor.userId ?? w.doctor.userId).id;
    const vs = db.run('INSERT INTO visit_services(visit_id, service_id, unit_price, ordered_by) VALUES (?,?,?,?)', v, w.svc, 1500000, w.doctor.userId).id;
    const r = await w.doctor.post('/api/imaging/orders', { visit_service_id: vs, partner_id, consent: true, modality: 'CT', body_part: 'Sọ não', priority, partner_cost: 400000 });
    assert.equal(r.status, 200, JSON.stringify(r.data));
    for (let i = 0; i < images; i++) w.file(r.data.id, 'dicom');
    if (pdf) w.file(r.data.id, 'report_pdf');
    return r.data;
  };
  w.file = (orderId, kind, status = 'ready') => db.run('INSERT INTO img_ext_files(order_id, kind, name, size, parts, status) VALUES (?,?,?,?,?,?)', orderId, kind, `${kind}.bin`, 10, 1, status).id;
  w.row = (id) => db.get('SELECT * FROM img_ext_orders WHERE id = ?', id);
  w.audits = (action) => db.all('SELECT * FROM audit_log WHERE action = ?', action);
  return w;
}
const body = { description: 'Không thấy tổn thương nhu mô não.', conclusion: 'Chưa thấy bất thường.' };

test('DPS: tiếp nhận (staff) không ký 403, không xem danh sách chờ đọc 403; nộp thiếu PDF 400; nộp có PDF -> nguồn pdf', async () => {
  const w = await world();
  try {
    const o = await w.mk({ images: 2 });
    assert.equal((await w.staffA.post(`${P}/orders/${o.id}/sign`, body)).status, 403);
    assert.equal((await w.staffA.get(`${P}/worklist`)).status, 403);
    assert.equal(w.row(o.id).status, 'sent');
    const view = (await w.staffA.get(`${P}/orders/${o.id}`)).data;
    assert.equal(view.my_role, 'staff'); assert.equal(view.can_sign, false); assert.equal(view.can_submit_pdf, false);
    // staff nhập tay họ tên/CCHN trên báo cáo của PDF; thiếu PDF thì 400
    assert.equal((await w.staffA.post(`${P}/orders/${o.id}/report`, { ...body, radiologist_name: 'BS. Trung tâm', radiologist_license: 'CCHN-X' })).status, 200);
    let r = await w.staffA.post(`${P}/orders/${o.id}/submit`, {});
    assert.equal(r.status, 400); assert.equal(r.data.field, 'report_pdf');
    // tệp PDF còn đang tải không tính
    w.file(o.id, 'report_pdf', 'uploading');
    assert.equal((await w.staffA.post(`${P}/orders/${o.id}/submit`, {})).status, 409);
    db_clear(w, o.id);
    w.file(o.id, 'report_pdf');
    assert.equal((await w.staffA.get(`${P}/orders/${o.id}`)).data.can_submit_pdf, true);
    r = await w.staffA.post(`${P}/orders/${o.id}/submit`, {});
    assert.equal(r.status, 200, JSON.stringify(r.data));
    const row = w.row(o.id);
    assert.equal(row.status, 'submitted'); assert.equal(row.report_source, 'pdf'); assert.equal(row.sign_hash, null); assert.equal(row.read_by, null);
    assert.equal(row.radiologist_name, 'BS. Trung tâm');
    const st = (await w.staffA.get(`${P}/orders/${o.id}`)).data;
    assert.equal(st.report_state, 'pdf'); assert.equal(st.report.source, 'pdf');
    assert.ok(w.audits('submit').length >= 1);
    // phía phòng khám: nguồn kết quả = pdf, chưa ký
    const c = (await w.doctor.get(`/api/imaging/orders/${o.id}`)).data;
    assert.equal(c.report_source, 'pdf'); assert.equal(c.signed, false); assert.equal(c.can_return, true);
  } finally { await w.t.stop(); }
});
function db_clear(w, id) { w.db.run("DELETE FROM img_ext_files WHERE order_id = ? AND kind = 'report_pdf'", id); }

test('DPS: bác sĩ đọc phim KÝ: họ tên + CCHN từ tài khoản, mã băm SHA-256, chữ ký mô phỏng, nhật ký; /submit của bác sĩ 409', async () => {
  const w = await world();
  try {
    const o = await w.mk();
    assert.equal((await w.docA.post(`${P}/orders/${o.id}/submit`, {})).status, 409, 'bác sĩ dùng Ký và nộp');
    // thiếu mô tả / kết luận / chưa có ảnh
    let r = await w.docA.post(`${P}/orders/${o.id}/sign`, {});
    assert.equal(r.status, 400); assert.equal(r.data.field, 'description');
    r = await w.docA.post(`${P}/orders/${o.id}/sign`, { description: body.description });
    assert.equal(r.status, 400); assert.equal(r.data.field, 'conclusion');
    const empty = await w.mk({ images: 0 });
    r = await w.docA.post(`${P}/orders/${empty.id}/sign`, body);
    assert.equal(r.status, 400); assert.match(r.data.error, /ảnh|PDF/);
    // còn tệp đang tải -> 409
    const up = w.file(o.id, 'dicom', 'uploading');
    assert.equal((await w.docA.post(`${P}/orders/${o.id}/sign`, body)).status, 409);
    w.db.run('DELETE FROM img_ext_files WHERE id = ?', up);
    // thiếu CCHN -> 409 (admin bỏ CCHN trực tiếp vì API không cho)
    w.db.run('UPDATE users SET practice_license_no = NULL WHERE id = ?', w.docA.userId);
    r = await w.docA.post(`${P}/orders/${o.id}/sign`, body);
    assert.equal(r.status, 409); assert.match(r.data.error, /CCHN|chứng chỉ/);
    assert.equal(w.row(o.id).status, 'sent');
    w.db.run("UPDATE users SET practice_license_no = 'CCHN-A-001' WHERE id = ?", w.docA.userId);
    // tên/CCHN gõ tay bị bỏ qua
    r = await w.docA.post(`${P}/orders/${o.id}/sign`, { ...body, radiologist_name: 'Giả mạo', radiologist_license: 'FAKE-1' });
    assert.equal(r.status, 200, JSON.stringify(r.data));
    const row = w.row(o.id);
    assert.equal(row.radiologist_name, 'BS. Lê Minh'); assert.equal(row.radiologist_license, 'CCHN-A-001');
    assert.equal(row.report_source, 'doctor'); assert.equal(row.read_by, w.docA.userId); assert.ok(row.read_at);
    const pc = w.db.get('SELECT code FROM patients WHERE id = ?', w.pat).code;
    const shas = w.db.all("SELECT sha256 FROM img_ext_files WHERE order_id = ? AND status = 'ready'", o.id).map(x => x.sha256 || '').sort();
    const want = require('../modules/imaging/sig').hashV2([row.code, pc, row.partner_id, body.description, body.conclusion, 0, '', 'BS. Lê Minh', 'CCHN-A-001', row.read_at, shas]);   // băm v2 (Đợt 5, rà soát bảo mật)
    assert.equal(row.sign_hash, want); assert.equal(r.data.sign_hash, want);
    assert.match(row.signature, /^MOCK-SIG-[0-9A-F]{32}$/); assert.equal(r.data.signature, row.signature);
    assert.equal(r.data.status, 'submitted'); assert.equal(r.data.read_at, row.read_at);
    const a = w.audits('sign'); assert.equal(a.length, 1); assert.match(a[0].detail ?? JSON.stringify(a[0]), /mô phỏng/);
    // ký lần 2 / sau khi nộp: 409; sửa báo cáo: 409
    assert.equal((await w.docA.post(`${P}/orders/${o.id}/sign`, body)).status, 409);
    assert.equal((await w.docA.post(`${P}/orders/${o.id}/report`, body)).status, 409);
    // chi tiết đối tác + phòng khám
    const d = (await w.docA.get(`${P}/orders/${o.id}`)).data;
    assert.equal(d.report_state, 'signed'); assert.equal(d.read_by_name, 'BS. Lê Minh'); assert.equal(d.report.sign_hash, want); assert.equal(d.can_sign, false);
    const c = (await w.doctor.get(`/api/imaging/orders/${o.id}`)).data;
    assert.equal(c.signed, true); assert.equal(c.report_source, 'doctor'); assert.equal(c.sign_hash, want); assert.equal(c.read_by_name, 'BS. Lê Minh'); assert.equal(c.radiologist_license, 'CCHN-A-001');
    // cảnh báo thường (không nguy kịch)
    const al = w.db.all("SELECT message FROM clinical_alerts WHERE kind = 'imaging_ext' AND visit_service_id = ?", w.row(o.id).visit_service_id);
    assert.equal(al.length, 1); assert.ok(!al[0].message.startsWith('[NGUY KỊCH]'));
  } finally { await w.t.stop(); }
});

test('DPS: nguy kịch bắt buộc critical_note; tin clinical_alerts giữ tiền tố [NGUY KỊCH] cho bs_critical', async () => {
  const w = await world();
  try {
    const o = await w.mk();
    let r = await w.docA.post(`${P}/orders/${o.id}/sign`, { ...body, critical: true });
    assert.equal(r.status, 400); assert.equal(r.data.field, 'critical_note');
    r = await w.docA.post(`${P}/orders/${o.id}/sign`, { ...body, critical: true, critical_note: 'ab' });
    assert.equal(r.status, 400);
    const mark = bs.find((s) => s.key === 'bs_critical').start(w.db);
    r = await w.docA.post(`${P}/orders/${o.id}/sign`, { ...body, critical: true, critical_note: 'Đã báo BS chỉ định qua điện thoại lúc 10:05' });
    assert.equal(r.status, 200, JSON.stringify(r.data));
    const al = w.db.get("SELECT message, doctor_id FROM clinical_alerts WHERE kind = 'imaging_ext' AND visit_service_id = ?", w.row(o.id).visit_service_id);
    assert.ok(al.message.startsWith('[NGUY KỊCH] ')); assert.equal(al.doctor_id, w.doctor.userId);
    const items = bs.find((s) => s.key === 'bs_critical').scan(w.db, mark);
    assert.deepEqual(items.map((i) => i.users), [[w.doctor.userId]]);
    assert.equal(w.row(o.id).critical, 1); assert.match(w.row(o.id).critical_note, /điện thoại/);
    assert.equal((await w.docA.get(`${P}/orders/${o.id}`)).data.report.critical_note, w.row(o.id).critical_note);
    // đường PDF cũng cần critical_note
    const o2 = await w.mk({ pdf: true });
    r = await w.staffA.post(`${P}/orders/${o2.id}/submit`, { ...body, radiologist_name: 'BS X', radiologist_license: 'L1', critical: true });
    assert.equal(r.status, 400); assert.equal(r.data.field, 'critical_note');
  } finally { await w.t.stop(); }
});

test('DPS: nháp người khác 409 trừ take_over (có nhật ký); mẫu báo cáo; danh sách chờ đọc đúng thứ tự và trường', async () => {
  const w = await world();
  try {
    const a = await w.mk({ images: 2 });
    const b = await w.mk({ priority: 'stat' });
    const c = await w.mk({ priority: 'urgent' });
    const none = await w.mk({ images: 0 });      // chưa có ảnh: không vào danh sách
    const others = await w.mk({ partner_id: w.pB });
    let wl = await w.docA.get(`${P}/worklist`);
    assert.equal(wl.status, 200);
    assert.deepEqual(wl.data.map((x) => x.id), [b.id, c.id, a.id], 'Khẩn -> Ưu tiên -> thường');
    const first = wl.data.find((x) => x.id === a.id);
    assert.equal(first.ready_images, 2); assert.equal(first.has_report_pdf, false); assert.equal(first.report_state, 'none');
    assert.equal(first.draft_by_me, false); assert.equal(first.draft_by_other, false); assert.equal(typeof first.waiting_minutes, 'number'); assert.equal(first.read_by_name, null);
    assert.ok(!wl.data.some((x) => x.id === none.id || x.id === others.id), 'không có ảnh / ca đối tác khác không hiện');
    // mẫu báo cáo
    const tp = (await w.docA.get(`${P}/templates?modality=CT`)).data;
    assert.ok(tp.length >= 1 && tp.every((x) => x.modality === 'CT' && x.key && x.label && x.description && x.conclusion));
    assert.ok((await w.docA.get(`${P}/templates?modality=OT`)).data.length > 1, 'không có mẫu đúng loại: trả đủ mẫu');
    assert.equal((await w.staffA.get(`${P}/templates`)).status, 200);
    // nháp
    assert.equal((await w.docA.post(`${P}/orders/${a.id}/report`, { ...body, template_key: 'khong_co' })).status, 400);
    let r = await w.docA.post(`${P}/orders/${a.id}/report`, { ...body, template_key: 'ct_head', radiologist_name: 'Giả' });
    assert.equal(r.status, 200); assert.equal(r.data.report_state, 'draft');
    assert.equal(w.row(a.id).radiologist_name, null, 'nháp không ghi tên gõ tay');
    wl = await w.docA.get(`${P}/worklist`); assert.equal(wl.data.find((x) => x.id === a.id).draft_by_me, true);
    wl = await w.doc2A.get(`${P}/worklist`); assert.equal(wl.data.find((x) => x.id === a.id).draft_by_other, true);
    assert.equal((await w.doc2A.get(`${P}/orders/${a.id}`)).data.report.draft_by_other, true);
    // bác sĩ khác: 409 khi lưu và khi ký
    r = await w.doc2A.post(`${P}/orders/${a.id}/report`, { description: 'Bản của người khác', conclusion: 'KL' });
    assert.equal(r.status, 409); assert.equal(r.data.draft_by_other, true);
    assert.equal(w.row(a.id).description, body.description);
    assert.equal((await w.doc2A.post(`${P}/orders/${a.id}/sign`, {})).status, 409);
    // tiếp nhận không đè nháp của bác sĩ
    assert.equal((await w.staffA.post(`${P}/orders/${a.id}/report`, body)).status, 409);
    // take_over
    r = await w.doc2A.post(`${P}/orders/${a.id}/report`, { description: 'Bản tiếp quản', conclusion: 'KL mới', take_over: true });
    assert.equal(r.status, 200);
    assert.equal(w.row(a.id).draft_by, w.doc2A.userId); assert.equal(w.row(a.id).description, 'Bản tiếp quản');
    assert.equal(w.audits('report_take_over').length, 1);
    // người cũ giờ là người khác
    assert.equal((await w.docA.post(`${P}/orders/${a.id}/report`, body)).status, 409);
    // ký (tiếp quản) bởi bác sĩ 1 cần take_over, ký bởi chủ nháp thì không
    r = await w.doc2A.post(`${P}/orders/${a.id}/sign`, {});
    assert.equal(r.status, 200, JSON.stringify(r.data));
    assert.equal(w.row(a.id).radiologist_name, 'BS. Hoàng Nam'); assert.equal(w.row(a.id).description, 'Bản tiếp quản');
    wl = await w.docA.get(`${P}/worklist`); assert.ok(!wl.data.some((x) => x.id === a.id), 'đã nộp: rời danh sách chờ đọc');
  } finally { await w.t.stop(); }
});

test('DPS: phòng khám trả ca về (lý do >= 5, chỉ ca submitted, quyền xem), đối tác thấy lý do, ký lại được', async () => {
  const w = await world();
  try {
    const o = await w.mk();
    assert.equal((await w.doctor.post(`/api/imaging/orders/${o.id}/return`, { reason: 'Sai vùng chụp' })).status, 409, 'chưa nộp');
    assert.equal((await w.docA.post(`${P}/orders/${o.id}/sign`, body)).status, 200);
    const oldHash = w.row(o.id).sign_hash;
    // lý do ngắn / thiếu
    let r = await w.doctor.post(`/api/imaging/orders/${o.id}/return`, { reason: 'abc' });
    assert.equal(r.status, 400); assert.equal(r.data.field, 'reason');
    assert.equal((await w.doctor.post(`/api/imaging/orders/${o.id}/return`, {})).status, 400);
    // không có quyền: tiếp tân 403; đối tác không dùng được; tài khoản bác sĩ khác chi nhánh/khác 404
    assert.equal((await w.tt.post(`/api/imaging/orders/${o.id}/return`, { reason: 'Thiếu kết luận rõ' })).status, 403);
    assert.equal((await w.docA.post(`/api/imaging/orders/${o.id}/return`, { reason: 'Thiếu kết luận rõ' })).status, 403);
    assert.equal(w.row(o.id).status, 'submitted');
    r = await w.doctor.post(`/api/imaging/orders/${o.id}/return`, { reason: 'Thiếu mô tả vùng tuyến yên' });
    assert.equal(r.status, 200, JSON.stringify(r.data)); assert.equal(r.data.status, 'in_progress');
    const row = w.row(o.id);
    assert.equal(row.status, 'in_progress'); assert.equal(row.return_reason, 'Thiếu mô tả vùng tuyến yên'); assert.ok(row.returned_at);
    assert.equal(row.sign_hash, null); assert.equal(row.signature, null); assert.equal(row.report_source, null); assert.equal(row.draft_by, w.docA.userId, 'ca bác sĩ đã ký bị trả: giữ bác sĩ đó làm chủ bản nháp (Đợt 5, rà soát bảo mật)');
    assert.equal(row.description, body.description, 'nội dung giữ lại thành nháp');
    const log = w.audits('return'); assert.equal(log.length, 1);
    assert.match(log[0].detail ?? JSON.stringify(log[0]), new RegExp(oldHash));
    // đối tác thấy lý do, trạng thái returned, ca quay lại danh sách chờ đọc
    const d = (await w.docA.get(`${P}/orders/${o.id}`)).data;
    assert.equal(d.report_state, 'returned'); assert.equal(d.return_reason, 'Thiếu mô tả vùng tuyến yên'); assert.equal(d.report.return_reason, d.return_reason); assert.equal(d.can_sign, true);
    assert.equal((await w.staffA.get(`${P}/orders`)).data.find((x) => x.id === o.id).report_state, 'returned');
    assert.ok((await w.docA.get(`${P}/worklist`)).data.some((x) => x.id === o.id));
    // sửa và ký lại -> hash mới; sau khi bác sĩ lưu nháp trạng thái = draft
    assert.equal((await w.docA.post(`${P}/orders/${o.id}/report`, { description: 'Đã bổ sung vùng tuyến yên, không thấy khối.', conclusion: body.conclusion })).status, 200);
    assert.equal((await w.docA.get(`${P}/orders/${o.id}`)).data.report_state, 'draft');
    r = await w.docA.post(`${P}/orders/${o.id}/sign`, {});
    assert.equal(r.status, 200); assert.notEqual(r.data.sign_hash, oldHash);
    // ca đã nhận không trả được
    assert.equal((await w.ktv.post(`/api/imaging/orders/${o.id}/accept`, {})).status, 200);
    assert.equal((await w.doctor.post(`/api/imaging/orders/${o.id}/return`, { reason: 'Muốn sửa nữa nhé' })).status, 409);
    assert.equal(w.row(o.id).status, 'completed');
  } finally { await w.t.stop(); }
});

test('DPS: cô lập giữa đối tác; đối tác khác 404; loại đối tác khác 403; phòng khám không dùng cổng', async () => {
  const w = await world();
  try {
    const o = await w.mk();
    for (const [m, u, b] of [['post', 'sign', body], ['post', 'report', body], ['post', 'submit', {}], ['get', '', undefined]])
      for (const c of [w.docB, w.staffB]) {
        const r = m === 'get' ? await c.get(`${P}/orders/${o.id}`) : await c.post(`${P}/orders/${o.id}/${u}`, b);
        assert.equal(r.status, 404, `${c.username} ${u}`);
      }
    assert.equal((await w.docB.get(`${P}/worklist`)).data.length, 0);
    assert.equal((await w.docB.get(`${P}/orders`)).data.length, 0);
    assert.equal(w.row(o.id).status, 'sent');
    // người khác loại: đối tác lab; nhân viên phòng khám
    const lab = await partner(w.t, { partner_type: 'lab', partner_id: w.db.run("INSERT INTO ph_partners(code, name, types) VALUES ('DT-DPS-L','Xét nghiệm','lab')").id });
    assert.equal((await lab.post(`${P}/orders/${o.id}/sign`, body)).status, 403);
    assert.equal((await lab.get(`${P}/worklist`)).status, 403);
    assert.equal((await w.doctor.post(`${P}/orders/${o.id}/sign`, body)).status, 403);
    // bác sĩ B không trả/duyệt ca của A bằng route phòng khám
    assert.equal((await w.docB.post(`/api/imaging/orders/${o.id}/return`, { reason: 'Thử trả ca khác' })).status, 403);
    // mã đối tác trong thân yêu cầu không có tác dụng
    assert.equal((await w.docB.post(`${P}/orders/${o.id}/sign`, { ...body, partner_id: w.pA })).status, 404);
  } finally { await w.t.stop(); }
});

test('DPS: nguồn tin đẩy dp_ready / dp_ready_stat / dp_returned: chỉ đúng bác sĩ đọc phim của đối tác, mốc tăng, tin trung tính', async () => {
  const w = await world();
  try {
    const src = (k) => dp.find((s) => s.key === k);
    assert.deepEqual(dp.map((s) => s.key), ['dp_ready', 'dp_ready_stat', 'dp_returned', 'dp_returned_staff']);
    for (const s of dp) {
      assert.ok(s.every >= 15); assert.ok(!/[A-ZÀ-Ỹ]{2,}\d|BN-|CD-/.test(s.title + s.body(1) + s.body(5)));
      assert.ok(s.ref.startsWith('#'));
    }
    const r0 = src('dp_ready').start(w.db), rt0 = src('dp_returned').start(w.db);
    // ca thường 3 tệp -> một lần báo (tệp sẵn sàng đầu tiên); ca Khẩn -> nguồn urgent; ca đối tác B -> bác sĩ B
    const a = await w.mk({ images: 3 }), b = await w.mk({ priority: 'stat' }), c = await w.mk({ partner_id: w.pB });
    const n1 = src('dp_ready').scan(w.db, r0), n2 = src('dp_ready_stat').scan(w.db, r0);
    const flat = (items) => items.flatMap((i) => i.users).sort();
    assert.deepEqual(flat(n1), [w.docA.userId, w.doc2A.userId, w.docB.userId].sort(), 'mỗi ca một lần, chỉ bác sĩ đọc phim, không tiếp nhận');
    assert.equal(n1.filter((i) => i.users.length).length, 2); assert.deepEqual(flat(n2), [w.docA.userId, w.doc2A.userId].sort());
    assert.ok(src('dp_ready_stat').urgent && !src('dp_ready').urgent);
    assert.ok(!flat(n1).includes(w.staffA.userId) && !flat(n1).includes(w.doctor.userId));
    // mốc: id lớn nhất; quét lại từ mốc mới không báo lại
    const mark = Math.max(...n1.map((i) => i.id));
    assert.deepEqual(src('dp_ready').scan(w.db, mark), []);
    // tệp đang tải chặn mốc; xong thì được báo
    const up = w.file(a.id + 0, 'dicom', 'uploading'), o2 = await w.mk({ images: 0 });
    const up2 = w.file(o2.id, 'dicom', 'uploading');
    assert.deepEqual(src('dp_ready').scan(w.db, mark), [], 'tệp đang tải: giữ mốc');
    w.db.run("UPDATE img_ext_files SET status = 'ready' WHERE id = ?", up2);
    assert.deepEqual(src('dp_ready').scan(w.db, mark), [], 'tệp đang tải trước đó vẫn chặn mốc (tối đa 15 phút)');
    w.db.run("UPDATE img_ext_files SET created_at = datetime('now', '-20 minutes') WHERE id = ?", up);   // tải dở quá 15 phút: bỏ qua
    const n3 = src('dp_ready').scan(w.db, mark);
    assert.deepEqual(flat(n3), [w.docA.userId, w.doc2A.userId].sort());
    void up;
    // tài khoản hết hạn/khóa không được báo
    w.db.run('UPDATE users SET active = 0 WHERE id = ?', w.doc2A.userId);
    const o3 = await w.mk(); assert.deepEqual(flat(src('dp_ready').scan(w.db, Math.max(...n3.map((i) => i.id)))), [w.docA.userId]);
    // ca đã nộp trước khi quét: không báo
    w.db.run("UPDATE img_ext_orders SET status = 'submitted' WHERE id = ?", o3.id);
    assert.deepEqual(flat(src('dp_ready').scan(w.db, Math.max(...n3.map((i) => i.id)))), []);
    // trả ca -> mọi tài khoản đối tác đó: bác sĩ qua dp_returned, tiếp nhận qua dp_returned_staff
    const o4 = await w.mk({ pdf: true });
    assert.equal((await w.staffA.post(`${P}/orders/${o4.id}/submit`, { ...body, radiologist_name: 'BS X', radiologist_license: 'L1' })).status, 200);
    assert.equal((await w.ktv.post(`/api/imaging/orders/${o4.id}/return`, { reason: 'PDF thiếu trang cuối' })).status, 200);
    assert.deepEqual(flat(src('dp_returned').scan(w.db, rt0)), [w.docA.userId], 'bác sĩ hoạt động (doc2A đã khóa)');
    assert.deepEqual(flat(src('dp_returned_staff').scan(w.db, rt0)), [w.staffA.userId]);
    assert.deepEqual(src('dp_returned').scan(w.db, Math.max(...src('dp_returned').scan(w.db, rt0).map((i) => i.id))), []);
    void b; void c;
  } finally { await w.t.stop(); }
});

test('DPS: cột mới đủ, migrate chạy lại không lỗi, nhật ký trả ca ghi bảng img_ext_returns', async () => {
  const w = await world();
  try {
    const cols = w.db.all('PRAGMA table_info(img_ext_orders)').map((c) => c.name);
    for (const c of ['critical_note', 'read_by', 'read_at', 'sign_hash', 'signature', 'report_source', 'report_template', 'draft_by', 'draft_at', 'returned_at', 'return_reason', 'returned_by'])
      assert.ok(cols.includes(c), c);
    require('../modules/imaging.js').migrate(w.db);
    const o = await w.mk();
    await w.docA.post(`${P}/orders/${o.id}/sign`, body);
    await w.doctor.post(`/api/imaging/orders/${o.id}/return`, { reason: 'Cần đọc lại kỹ hơn' });
    const rows = w.db.all('SELECT * FROM img_ext_returns WHERE order_id = ?', o.id);
    assert.equal(rows.length, 1); assert.equal(rows[0].reason, 'Cần đọc lại kỹ hơn'); assert.ok(rows[0].prev_hash);
  } finally { await w.t.stop(); }
});
