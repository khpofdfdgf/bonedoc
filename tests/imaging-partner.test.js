// Nhóm HA (Đợt 3): cổng đối tác CĐHA. Chạy: node --test --no-warnings tests/imaging-partner.test.js
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startPA, PW } = require('./pa_helper');
const C = require('../core/crypto');
const { makeDicom, makeSeries } = require('./fixtures/dicom');
const dicomLib = require('../modules/imaging/dicom');

const PDF_BUF = Buffer.from('%PDF-1.4\nthử\n%%EOF');
let s, bs, bs2, ktv, tt, ql, kt, ptA, ptB, bsPKB;
let ids = {};   // dữ liệu mẫu PKA

const partnerClient = async (code, username) => {
  const c = s.client({ 'X-Clinic': code });
  const r = await c.post(`/api/auth/login?clinic=${code}`, { username, password: PW });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  return c;
};
// Tải một tệp qua cổng đối tác theo phần (tiến trình giống giao diện)
async function upload(c, orderId, name, buf, kind = 'dicom') {
  const init = await c.post(`/api/imaging/ptl/orders/${orderId}/files`, { name, size: buf.length, kind });
  if (init.status !== 200) return { init };
  for (let n = 0; n < init.data.parts; n++) {
    const r = await c.put(`/api/imaging/ptl/files/${init.data.id}/parts/${n}`, { data: buf.subarray(n * init.data.part_size, (n + 1) * init.data.part_size).toString('base64') });
    assert.equal(r.status, 200, JSON.stringify(r.data));
  }
  const done = await c.post(`/api/imaging/ptl/files/${init.data.id}/complete`, {});
  return { init, done, id: init.data.id };
}
const mkOrder = async (extra = {}, vsKey = 'vs') => {
  const r = await bs.post('/api/imaging/orders', { visit_service_id: ids[vsKey], partner_id: ids.partnerA, consent: true, modality: 'CT', body_part: 'Sọ não', contrast: true, priority: 'urgent',
    clinical_info: 'Đau đầu 3 ngày', safety_note: 'Dị ứng cản quang nhẹ', partner_cost: 500000, ...extra });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  return r.data;
};
const newVs = (category = 'imaging', patient = ids.patient) => s.inClinic('PKA', (sv, db) => {
  const svc = db.get('SELECT id FROM services WHERE category = ? LIMIT 1', category)?.id ?? db.run('INSERT INTO services(code, name, category, price) VALUES (?,?,?,?)', 'T-' + category, category === 'imaging' ? 'CT sọ não' : 'Khám', category, 1500000).id;
  const v = db.run("INSERT INTO visits(code, patient_id, doctor_id, status) VALUES (?,?,?,'examining')", 'V' + Math.random().toString(36).slice(2, 8), patient, ids.bacsi).id;
  return db.run("INSERT INTO visit_services(visit_id, service_id, unit_price, ordered_by) VALUES (?,?,?,?)", v, svc, 1500000, ids.bacsi).id;
});

before(async () => {
  s = await startPA({ clinics: ['PKA', 'PKB'] });
  bs = await s.staff('PKA', 'bacsi'); bs2 = await s.staff('PKA', 'bacsi2'); ktv = await s.staff('PKA', 'ktv'); tt = await s.staff('PKA', 'tieptan');
  ql = await s.staff('PKA', 'quanly'); kt = await s.staff('PKA', 'ketoan');
  bsPKB = await s.staff('PKB', 'bacsi');
  const hash = C.hashPassword(PW);
  s.inClinic('PKA', (sv, db) => {
    ids.bacsi = db.get("SELECT id FROM users WHERE username = 'bacsi'").id;
    ids.patient = db.run("INSERT INTO patients(code, full_name, dob, gender, phone, allergy, medical_history) VALUES ('BN-HA1','Nguyễn Văn An','1990-05-01','male','0912345678','Penicillin','Tiền sử tăng huyết áp, đái tháo đường')").id;
    ids.patient2 = db.run("INSERT INTO patients(code, full_name, dob, gender) VALUES ('BN-HA2','Trần Thị Bình','1985-03-02','female')").id;
    ids.partnerA = db.run("INSERT INTO ph_partners(code, name, types, address, phone) VALUES ('DT-IMG-A','Trung tâm CĐHA A','imaging','1 Đường A','0281111111')").id;
    ids.partnerB = db.run("INSERT INTO ph_partners(code, name, types) VALUES ('DT-IMG-B','Trung tâm CĐHA B','imaging')").id;
    ids.partnerLab = db.run("INSERT INTO ph_partners(code, name, types) VALUES ('DT-LAB-X','Phòng xét nghiệm X','lab')").id;
    for (const [u, pid] of [['ptA', ids.partnerA], ['ptB', ids.partnerB]])
      db.run("INSERT INTO users(username, full_name, password_hash, roles, kind, partner_type, partner_id, must_change_password) VALUES (?,?,?,'partner','partner','imaging',?,0)", u, u, hash, pid);
    db.run("INSERT INTO users(username, full_name, password_hash, roles, kind, partner_type, partner_id, must_change_password) VALUES ('ptLab','ptLab',?,'partner','partner','lab',?,0)", hash, ids.partnerLab);
    db.run("INSERT OR IGNORE INTO regions(id, code, name) VALUES (2,'KV2','Khu vực 2')");
    db.run("INSERT OR IGNORE INTO branches(id, code, name, region_id) VALUES (2,'CN02','Chi nhánh 2',2)");
    db.run("INSERT INTO users(username, full_name, password_hash, roles, branch_id, must_change_password) VALUES ('ktv2','KTV 2',?,'technician',2,0)", hash);
    db.run("INSERT INTO users(username, full_name, password_hash, roles, branch_id, practice_license_no, must_change_password) VALUES ('bacsi_kv2','BS KV2',?,'doctor',2,'CCHN-9',0)", hash);
  });
  ids.vs = newVs();
  ptA = await partnerClient('PKA', 'ptA'); ptB = await partnerClient('PKA', 'ptB');
});
after(async () => { await s.stop(); });

test('HA: đồng ý của bệnh nhân là bắt buộc; chỉ gửi dịch vụ CĐHA; đối tác phải loại imaging', async () => {
  let r = await bs.post('/api/imaging/orders', { visit_service_id: ids.vs, partner_id: ids.partnerA });
  assert.equal(r.status, 400); assert.match(r.data.error, /đồng ý/);
  r = await bs.post('/api/imaging/orders', { visit_service_id: ids.vs, partner_id: ids.partnerA, consent: 'true' });
  assert.equal(r.status, 400);
  const exam = newVs('exam');
  r = await bs.post('/api/imaging/orders', { visit_service_id: exam, partner_id: ids.partnerA, consent: true });
  assert.equal(r.status, 400); assert.match(r.data.error, /chẩn đoán hình ảnh/);
  r = await bs.post('/api/imaging/orders', { visit_service_id: ids.vs, partner_id: ids.partnerLab, consent: true });
  assert.equal(r.status, 400);
  r = await bs.post('/api/imaging/orders', { visit_service_id: ids.vs, partner_id: ids.partnerA, consent: true, modality: 'ZZ' });
  assert.equal(r.status, 400);
  const o = await mkOrder();
  assert.match(o.code, /^CD-[A-Z0-9]{8}$/);
  r = await bs.post('/api/imaging/orders', { visit_service_id: ids.vs, partner_id: ids.partnerA, consent: true });
  assert.equal(r.status, 409);   // đã gửi
  ids.order = o;
  // consent được ghi vào audit_log
  const a = s.inClinic('PKA', (sv, db) => db.all("SELECT detail FROM audit_log WHERE action = 'consent' AND entity = 'patient_record'"));
  assert.ok(a.some(x => /imaging_partner/.test(x.detail)));
  // lễ tân cũng gửi được (nhân viên), kế toán thì không
  r = await kt.post('/api/imaging/orders', { visit_service_id: ids.vs, partner_id: ids.partnerA, consent: true });
  assert.equal(r.status, 403);
});

test('HA: cô lập đối tác và phòng khám; tài khoản khác loại bị chặn', async () => {
  const mine = await ptA.get('/api/imaging/ptl/orders');
  assert.equal(mine.status, 200); assert.equal(mine.data.length, 1); assert.equal(mine.data[0].code, ids.order.code);
  assert.equal((await ptB.get('/api/imaging/ptl/orders')).data.length, 0);
  assert.equal((await ptB.get(`/api/imaging/ptl/orders/${ids.order.id}`)).status, 404);
  assert.equal((await ptB.post(`/api/imaging/ptl/orders/${ids.order.id}/files`, { name: 'a.dcm', size: 10 })).status, 404);
  assert.equal((await ptB.get(`/api/imaging/ptl/lookup?code=${ids.order.code}`)).status, 404);
  assert.equal((await ptA.get(`/api/imaging/ptl/lookup?code=${ids.order.code.toLowerCase()}`)).status, 200);
  assert.equal((await ptB.get(`/api/imaging/ptl/orders/${ids.order.id}/series`)).status, 404);
  // nhân viên không vào cổng đối tác; đối tác không vào API phòng khám
  assert.equal((await bs.get('/api/imaging/ptl/orders')).status, 403);
  assert.equal((await ptA.get('/api/imaging/orders')).status, 403);
  const lab = await partnerClient('PKA', 'ptLab');
  assert.equal((await lab.get('/api/imaging/ptl/orders')).status, 403);
  // phòng khám khác không thấy ca (CSDL riêng)
  assert.equal((await bsPKB.get(`/api/imaging/orders/${ids.order.id}`)).status, 404);
  assert.equal((await bsPKB.get('/api/imaging/orders')).data.length, 0);
  // menu: đối tác chỉ thấy trang của mình
  const me = (await ptA.get('/api/me')).data;
  const keys = (me.menu || me.items || []).map(m => m.key);
  assert.ok(keys.includes('img_ptl_orders') && keys.includes('img_ptl_stats') && !keys.includes('img_orders'), keys.join());
});

test('HA: đối tác chỉ thấy thông tin bệnh nhân tối thiểu', async () => {
  const d = (await ptA.get(`/api/imaging/ptl/orders/${ids.order.id}`)).data;
  assert.deepEqual(Object.keys(d.patient).sort(), ['dob', 'full_name', 'gender']);
  assert.equal(d.patient.full_name, 'Nguyễn Văn An');
  assert.equal(d.safety_note, 'Dị ứng cản quang nhẹ');
  const txt = JSON.stringify(d) + JSON.stringify((await ptA.get('/api/imaging/ptl/orders')).data);
  for (const leak of ['0912345678', 'Penicillin', 'tăng huyết áp', 'BN-HA1', 'patient_id']) assert.ok(!txt.includes(leak), 'lộ ' + leak);
  // phòng khám bật chia sẻ SĐT thì mới có
  s.inClinic('PKA', (sv, db) => db.run("INSERT OR REPLACE INTO settings(key, value) VALUES ('imaging.share_phone', '1')"));
  assert.equal((await ptA.get(`/api/imaging/ptl/orders/${ids.order.id}`)).data.patient.phone, '0912345678');
  s.inClinic('PKA', (sv, db) => db.run("DELETE FROM settings WHERE key = 'imaging.share_phone'"));
});

test('HA: tải theo phần, BLOB mã hóa không chứa DICM, tải về đúng nội dung, ghi audit', async () => {
  const big = makeDicom({ patientName: 'NGUYEN^VAN AN', birthDate: '19900501', rows: 640, cols: 900, bits: 16, instance: 1, seriesDescription: 'Soc nao khong can quang' });   // ~1,1 MB = 2 phần
  assert.ok(big.length > 1048576);
  const series = makeSeries({ count: 3, patientName: 'NGUYEN^VAN AN', birthDate: '19900501', seriesNumber: 2 });
  const up = await upload(ptA, ids.order.id, 'big.dcm', big);
  assert.equal(up.init.data.parts, 2);
  assert.equal(up.done.status, 200, JSON.stringify(up.done.data));
  assert.equal(up.done.data.file.patient_match, 'ok');
  ids.bigFile = up.id;
  ids.seriesFiles = [];
  for (const f of series) { const u = await upload(ptA, ids.order.id, f.name, f.buf); assert.equal(u.done.status, 200); ids.seriesFiles.push(u.id); }
  // trạng thái tự chuyển sang 'đang chụp'
  assert.equal((await ptA.get(`/api/imaging/ptl/orders/${ids.order.id}`)).data.status, 'in_progress');
  // đọc thẳng BLOB: không thấy 'DICM', không thấy tên bệnh nhân; giải mã ra đúng nội dung
  const raw = s.inClinic('PKA', (sv, db) => db.all('SELECT n, data FROM img_ext_file_parts WHERE file_id = ? ORDER BY n', ids.bigFile));
  assert.equal(raw.length, 2);
  for (const p of raw) { const b = Buffer.from(p.data); assert.ok(!b.includes('DICM'), 'BLOB chưa mã hóa'); assert.ok(!b.includes('NGUYEN')); }
  const all = s.inClinic('PKA', (sv, db) => db.all('SELECT data FROM img_ext_file_parts'));
  assert.ok(all.every(p => !Buffer.from(p.data).includes('DICM')));
  const dl = await bs.get(`/api/imaging/files/${ids.bigFile}/download`);
  assert.equal(dl.status, 200); assert.ok(Buffer.compare(dl.data, big) === 0);
  assert.equal((await ptA.get(`/api/imaging/ptl/files/${ids.bigFile}/download`)).status, 200);
  // loạt ảnh gom theo series_uid, sắp theo số thứ tự; metadata đọc từ tiêu đề
  const sr = (await bs.get(`/api/imaging/orders/${ids.order.id}/series`)).data;
  const s3 = sr.series.find(x => x.files.length === 3);
  assert.ok(s3, JSON.stringify(sr.series.map(x => x.files.length)));
  assert.deepEqual(s3.files.map(f => f.instance_no), [1, 2, 3]);
  assert.equal(s3.modality, 'CT'); assert.equal(s3.files[0].kind, 'dicom');
  assert.equal(sr.series.find(x => x.label === 'Soc nao khong can quang').files.length, 1);
  // audit mỗi lần xem/tải
  const au = s.inClinic('PKA', (sv, db) => db.all("SELECT action, entity FROM audit_log WHERE entity IN ('img_ext_file','img_ext_images')").map(x => x.action + ':' + x.entity));
  for (const k of ['upload:img_ext_file', 'download:img_ext_file', 'view:img_ext_images']) assert.ok(au.includes(k), k);
  // ca khác của chính đối tác khác không tải được tệp này
  assert.equal((await ptB.get(`/api/imaging/ptl/files/${ids.bigFile}/download`)).status, 404);
  assert.equal((await ptB.put(`/api/imaging/ptl/files/${ids.bigFile}/parts/0`, { data: 'AAAA' })).status, 404);
});

test('HA: kiểm tra chữ ký tệp, kích thước phần, thiếu phần, giới hạn dung lượng', async () => {
  const pdf = Buffer.from('%PDF-1.4\nthử\n%%EOF');
  // PDF khai báo là DICOM -> từ chối, xóa phần
  const bad = await upload(ptA, ids.order.id, 'x.dcm', pdf, 'dicom');
  assert.equal(bad.done.status, 400); assert.match(bad.done.data.error, /DICM/);
  assert.equal(s.inClinic('PKA', (sv, db) => db.get('SELECT COUNT(*) AS n FROM img_ext_file_parts WHERE file_id = ?', bad.id).n), 0);
  assert.equal((await ptA.post(`/api/imaging/ptl/files/${bad.id}/complete`, {})).status, 409);
  // DICOM khai báo là ảnh thường / JPG giả
  assert.equal((await upload(ptA, ids.order.id, 'a.jpg', makeDicom(), 'image')).done.status, 400);
  const jpg = Buffer.concat([Buffer.from([0xFF, 0xD8, 0xFF, 0xE0]), Buffer.alloc(500, 1)]);
  const okJ = await upload(ptA, ids.order.id, 'a.jpg', jpg, 'image'); assert.equal(okJ.done.status, 200);
  const okP = await upload(ptA, ids.order.id, 'kq.pdf', pdf, 'report_pdf'); assert.equal(okP.done.status, 200);
  ids.pdfFile = okP.id;
  // PNG
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]), Buffer.alloc(100)]);
  assert.equal((await upload(ptA, ids.order.id, 'b.png', png, 'image')).done.status, 200);
  // phần sai độ dài / sai số thứ tự / không phải base64; thiếu phần
  const init = await ptA.post(`/api/imaging/ptl/orders/${ids.order.id}/files`, { name: 'm.dcm', size: 2 * 1048576 + 10, kind: 'dicom' });
  assert.equal(init.data.parts, 3);
  const f = init.data.id;
  assert.equal((await ptA.put(`/api/imaging/ptl/files/${f}/parts/0`, { data: Buffer.alloc(100).toString('base64') })).status, 400);
  assert.equal((await ptA.put(`/api/imaging/ptl/files/${f}/parts/3`, { data: 'AAAA' })).status, 400);
  assert.equal((await ptA.put(`/api/imaging/ptl/files/${f}/parts/0`, { data: '***' })).status, 400);
  assert.equal((await ptA.put(`/api/imaging/ptl/files/${f}/parts/0`, { data: Buffer.alloc(1048576).toString('base64') })).status, 200);
  const miss = await ptA.post(`/api/imaging/ptl/files/${f}/complete`, {});
  assert.equal(miss.status, 409); assert.deepEqual(miss.data.missing, [1, 2]);
  assert.equal((await ptA.post(`/api/imaging/ptl/files/${f}/delete`, {})).status, 200);
  assert.equal((await ptA.put(`/api/imaging/ptl/files/${f}/parts/1`, { data: 'AAAA' })).status, 404);
  // giới hạn theo khóa pháp lý imaging_partner.* (mặc định 100 MB/tệp, 2048 MB/ca)
  const huge = await ptA.post(`/api/imaging/ptl/orders/${ids.order.id}/files`, { name: 'h.dcm', size: 101 * 1048576, kind: 'dicom' });
  assert.equal(huge.status, 413);
  assert.equal((await ptA.post(`/api/imaging/ptl/orders/${ids.order.id}/files`, { name: 'h.dcm', size: 0 })).status, 400);
  assert.equal((await ptA.post(`/api/imaging/ptl/orders/${ids.order.id}/files`, { name: 'h.dcm', size: 10, kind: 'exe' })).status, 400);
  // chỉ đọc tiêu đề DICOM không thư viện: Implicit VR, ảnh nén (đa khung), tên có dấu
  const imp = dicomLib.readHeader(makeDicom({ transferSyntax: '1.2.840.10008.1.2', patientName: 'NGUYEN^VAN AN', frames: 3, rows: 8, cols: 8, instance: 7 }));
  assert.equal(imp.frames, 3); assert.equal(imp.instance_no, 7); assert.equal(imp.rows, 8);
  assert.equal(dicomLib.readHeader(Buffer.from('không phải DICOM')), null);
  assert.equal(dicomLib.matchPatient({ patient_name: 'NGUYEN^VAN AN', birth_date: '19900501' }, { full_name: 'Nguyễn Văn An', dob: '1990-05-01' }), 'ok');
  assert.equal(dicomLib.matchPatient({ patient_name: 'AN^NGUYEN VAN', birth_date: '' }, { full_name: 'Nguyễn Văn An', dob: '1990-05-01' }), 'ok');
  assert.equal(dicomLib.matchPatient({ patient_name: 'TRAN^THI BINH', birth_date: '19850302' }, { full_name: 'Nguyễn Văn An', dob: '1990-05-01' }), 'mismatch');
  assert.equal(dicomLib.matchPatient({ patient_name: '', birth_date: '' }, { full_name: 'A', dob: null }), 'unknown');
});

test('HA: quyền xem ảnh và báo cáo, ghi nhận audit', async () => {
  const id = ids.order.id;
  for (const [c, name] of [[tt, 'tiếp tân'], [ql, 'quản lý']]) {
    assert.equal((await c.get(`/api/imaging/orders/${id}/series`)).status, 403, name);
    assert.equal((await c.get(`/api/imaging/files/${ids.bigFile}/download`)).status, 403, name);
    const d = (await c.get(`/api/imaging/orders/${id}`)).data;
    assert.equal(d.can_view, false); assert.equal(d.files, undefined); assert.equal(d.clinical_info, undefined);
  }
  assert.equal((await ptA.get(`/api/imaging/orders`)).status, 403);
  assert.equal((await bs.get(`/api/imaging/orders/${id}/series`)).status, 200);     // bác sĩ chỉ định
  assert.equal((await bs2.get(`/api/imaging/orders/${id}/series`)).status, 200);    // bác sĩ cùng khu vực có phạm vi 'records'
  assert.equal((await ktv.get(`/api/imaging/orders/${id}/series`)).status, 200);    // KTV cùng chi nhánh
  const ktv2 = await s.staff('PKA', 'ktv2'), kv2 = await s.staff('PKA', 'bacsi_kv2');
  assert.equal((await ktv2.get(`/api/imaging/orders/${id}/series`)).status, 403);   // KTV chi nhánh khác
  assert.equal((await kv2.get(`/api/imaging/orders/${id}/series`)).status, 403);    // bác sĩ khu vực khác
  assert.equal((await kv2.get(`/api/imaging/orders/${id}`)).status, 403);
  assert.equal((await kv2.get(`/api/imaging/files/${ids.bigFile}/download`)).status, 403);
  assert.equal((await kv2.get('/api/imaging/orders')).data.length, 0);
  assert.equal((await kv2.post(`/api/imaging/orders/${id}/accept`, {})).status, 403);
});

test('HA: tệp lệch bệnh nhân bị đánh dấu, báo cả hai phía, phòng khám phải xác nhận', async () => {
  const vs2 = newVs();
  const o = await mkOrder({}, vs2 === ids.vs ? 'vs' : (ids.vs2 = vs2, 'vs2'));
  const wrong = makeDicom({ patientName: 'TRAN^THI BINH', birthDate: '19850302' });
  const up = await upload(ptA, o.id, 'sai.dcm', wrong);
  assert.equal(up.done.status, 200);
  assert.equal(up.done.data.file.patient_match, 'mismatch'); assert.match(up.done.data.warning, /không khớp/);
  const view = (await ptA.get(`/api/imaging/ptl/orders/${o.id}`)).data;
  assert.equal(view.mismatch, true);
  assert.equal((await bs.get(`/api/imaging/orders/${o.id}`)).data.mismatch, true);
  // hoàn tất báo cáo + nộp
  assert.equal((await ptA.post(`/api/imaging/ptl/orders/${o.id}/report`, { description: 'Không thấy tổn thương', conclusion: 'Bình thường', radiologist_name: 'BS. Lê Minh', radiologist_license: '001234/HCM-CCHN' })).status, 200);
  assert.equal((await ptA.post(`/api/imaging/ptl/orders/${o.id}/submit`, {})).status, 400, 'đợt 5: tiếp nhận nộp phải có PDF kết quả');
  assert.equal((await upload(ptA, o.id, 'kq.pdf', PDF_BUF, 'report_pdf')).done.status, 200);
  assert.equal((await ptA.post(`/api/imaging/ptl/orders/${o.id}/submit`, {})).status, 200);
  const alert = s.inClinic('PKA', (sv, db) => db.get("SELECT * FROM clinical_alerts WHERE kind = 'imaging_ext' AND visit_service_id = ?", ids.vs2));
  assert.match(alert.message, /LỆCH/);
  let r = await bs.post(`/api/imaging/orders/${o.id}/accept`, {});
  assert.equal(r.status, 409); assert.equal(r.data.need_confirm, true);
  assert.equal(s.inClinic('PKA', (sv, db) => db.get('SELECT status FROM visit_services WHERE id = ?', ids.vs2).status), 'ordered');
  r = await bs.post(`/api/imaging/orders/${o.id}/accept`, { confirm_mismatch: true, confirm_pdf_signer: true });
  assert.equal(r.status, 200);
  const a = s.inClinic('PKA', (sv, db) => db.get("SELECT * FROM img_ext_orders WHERE id = ?", o.id));
  assert.equal(a.mismatch_ack_by, s.inClinic('PKA', (sv, db) => db.get("SELECT id FROM users WHERE username='bacsi'").id));
  // xóa tệp lệch (ca khác) -> hết cờ
  const vs3 = newVs(); ids.vs3 = vs3;
  const o3 = await mkOrder({}, 'vs3');
  const w = await upload(ptA, o3.id, 'sai.dcm', wrong);
  assert.equal((await ptA.get(`/api/imaging/ptl/orders/${o3.id}`)).data.mismatch, true);
  await ptA.post(`/api/imaging/ptl/files/${w.id}/delete`, {});
  assert.equal((await ptA.get(`/api/imaging/ptl/orders/${o3.id}`)).data.mismatch, false);
  assert.equal((await bs.post(`/api/imaging/orders/${o3.id}/cancel`, {})).status, 400);
  assert.equal((await bs.post(`/api/imaging/orders/${o3.id}/cancel`, { reason: 'Bệnh nhân không đến' })).status, 200);
  assert.equal((await ptA.post(`/api/imaging/ptl/orders/${o3.id}/files`, { name: 'x.dcm', size: 10 })).status, 409);
  assert.equal((await ptA.get(`/api/imaging/ptl/orders/${o3.id}`)).data.status, 'cancelled');
});

test('HA: báo cáo, hẹn giờ, nộp kết quả -> cảnh báo bác sĩ chỉ định; nhận -> studies + visit_services', async () => {
  const id = ids.order.id;
  assert.equal((await ptA.post(`/api/imaging/ptl/orders/${id}/status`, { status: 'scheduled' })).status, 400);
  assert.equal((await ptA.post(`/api/imaging/ptl/orders/${id}/status`, { status: 'scheduled', scheduled_at: '2026-12-30T09:30' })).status, 200);
  assert.equal((await ptA.post(`/api/imaging/ptl/orders/${id}/status`, { status: 'completed' })).status, 400);
  // thiếu trường báo cáo
  let r = await ptA.post(`/api/imaging/ptl/orders/${id}/submit`, {});
  assert.equal(r.status, 400); assert.equal(r.data.field, 'description');
  assert.equal((await ptA.post(`/api/imaging/ptl/orders/${id}/report`, { description: 'Không thấy xuất huyết.', conclusion: 'Nhồi máu não cấp', radiologist_name: 'BS. Lê Minh', radiologist_license: '', critical: true })).status, 200);
  r = await ptA.post(`/api/imaging/ptl/orders/${id}/submit`, {});
  assert.equal(r.status, 400); assert.equal(r.data.field, 'radiologist_license');
  assert.equal((await ptA.post(`/api/imaging/ptl/orders/${id}/report`, { description: 'Không thấy xuất huyết.', conclusion: 'Nhồi máu não cấp', radiologist_name: 'BS. Lê Minh', radiologist_license: '001234/HCM-CCHN', critical: true, critical_note: 'Đã báo BS Nam qua điện thoại lúc 10:05' })).status, 200);
  // chưa có phòng khám nhận: không accept được
  assert.equal((await bs.post(`/api/imaging/orders/${id}/accept`, {})).status, 409);
  // ca không có tệp nào không nộp được
  const vsE = newVs(); ids.vsE = vsE; const e = await mkOrder({}, 'vsE');
  await ptA.post(`/api/imaging/ptl/orders/${e.id}/report`, { description: 'a', conclusion: 'b', radiologist_name: 'c', radiologist_license: 'd' });
  r = await ptA.post(`/api/imaging/ptl/orders/${e.id}/submit`, {});
  assert.equal(r.status, 400); assert.equal(r.data.field, 'report_pdf'); assert.match(r.data.error, /PDF/);
  // nộp
  assert.equal((await ptA.post(`/api/imaging/ptl/orders/${id}/submit`, {})).status, 200);
  const alerts = s.inClinic('PKA', (sv, db) => db.all("SELECT doctor_id, message, patient_id FROM clinical_alerts WHERE kind = 'imaging_ext' AND visit_service_id = ?", ids.vs));
  assert.equal(alerts.length, 1); assert.equal(alerts[0].doctor_id, ids.bacsi); assert.match(alerts[0].message, /NGUY KỊCH/);
  assert.equal(alerts[0].patient_id, ids.patient);
  const mine = (await bs.get('/api/clinical/lab/alerts?open=1')).data;
  assert.ok(mine.some(a => a.kind === 'imaging_ext' && a.visit_service_id === ids.vs));
  // sau khi nộp: đối tác không sửa, không tải thêm
  assert.equal((await ptA.post(`/api/imaging/ptl/orders/${id}/report`, { description: 'x' })).status, 409);
  assert.equal((await ptA.post(`/api/imaging/ptl/orders/${id}/files`, { name: 'x.dcm', size: 10 })).status, 409);
  assert.equal((await ptA.post(`/api/imaging/ptl/files/${ids.bigFile}/delete`, {})).status, 409);
  assert.equal((await ptA.post(`/api/imaging/ptl/orders/${id}/submit`, {})).status, 409);
  // app/imagingExt: chưa nhận thì chưa có kết quả
  assert.equal(s.inClinic('PKA', (sv) => sv.imagingExt.resultsForPatient({ patientIds: [ids.patient] })).filter(x => x.code === ids.order.code).length, 0);
  assert.equal(s.inClinic('PKA', (sv) => sv.imagingExt.fileForPatient({ patientIds: [ids.patient], fileId: ids.bigFile })), null);
  // KTV nhận kết quả
  assert.equal((await tt.post(`/api/imaging/orders/${id}/accept`, {})).status, 403);
  r = await ktv.post(`/api/imaging/orders/${id}/accept`, { confirm_pdf_signer: true });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const row = s.inClinic('PKA', (sv, db) => ({
    vs: db.get('SELECT status, result FROM visit_services WHERE id = ?', ids.vs),
    st: db.all('SELECT kind, accession, modality, study_uid FROM clinical_imaging_studies WHERE visit_service_id = ?', ids.vs) }));
  assert.equal(row.vs.status, 'done'); assert.match(row.vs.result, /Nhồi máu não cấp/);
  assert.equal(row.st.length, 1); assert.equal(row.st[0].kind, 'partner'); assert.equal(row.st[0].accession, ids.order.code); assert.ok(row.st[0].study_uid);
  assert.equal((await bs.post(`/api/imaging/orders/${id}/accept`, {})).status, 409);
  // trang CĐHA của bác sĩ (wave2.studiesOf) thấy ca đối tác
  const rep = await bs.get(`/api/clinical/imaging/${ids.vs}/report`);
  assert.equal(rep.status, 200, JSON.stringify(rep.data));
  const st = rep.data.studies.find(x => x.kind === 'partner');
  assert.equal(st.ext_order_id, id); assert.equal(st.viewer_url, `/api/imaging/orders/${id}/series`); assert.equal(st.partner_name, 'Trung tâm CĐHA A');
  assert.equal((await bs.get('/api/clinical/imaging/reports')).status, 200);
});

test('HA: dịch vụ imagingExt cho app bệnh nhân và trang bác sĩ', async () => {
  const x = s.inClinic('PKA', (sv) => sv.imagingExt.resultsForPatient({ patientIds: [ids.patient] }));
  const res = x.find(o => o.code === ids.order.code);
  assert.ok(res); assert.equal(res.modality, 'CT'); assert.equal(res.conclusion, 'Nhồi máu não cấp'); assert.equal(res.critical, 1);
  assert.equal(res.radiologist_name, 'BS. Lê Minh'); assert.ok(res.completed_at && res.submitted_at && res.visit_code);
  assert.equal(res.report_pdf_file_id, ids.pdfFile);
  assert.ok(res.series.length >= 2); assert.deepEqual(Object.keys(res.series[0].files[0]).sort(), ['id', 'instance_no', 'kind', 'name']);
  assert.equal(s.inClinic('PKA', (sv) => sv.imagingExt.resultsForPatient({ patientIds: [ids.patient2] })).length, 0);
  const f = s.inClinic('PKA', (sv) => sv.imagingExt.fileForPatient({ patientIds: [ids.patient], fileId: ids.bigFile }));
  assert.equal(f.mime, 'application/dicom'); assert.ok(f.buffer.subarray(128, 132).toString() === 'DICM');
  assert.equal(s.inClinic('PKA', (sv) => sv.imagingExt.fileForPatient({ patientIds: [ids.patient2], fileId: ids.bigFile })), null);   // sai bệnh nhân
  assert.equal(s.inClinic('PKA', (sv) => sv.imagingExt.fileForPatient({ patientIds: [ids.patient], fileId: 99999 })), null);
  // tệp của ca chưa nhận (ca lệch đã nhận vs2; ca e chưa nộp) -> null
  const pend = s.inClinic('PKA', (sv, db) => db.get("SELECT f.id FROM img_ext_files f JOIN img_ext_orders o ON o.id = f.order_id WHERE o.status <> 'completed' LIMIT 1"));
  if (pend) assert.equal(s.inClinic('PKA', (sv) => sv.imagingExt.fileForPatient({ patientIds: [ids.patient], fileId: pend.id })), null);
  const sf = s.inClinic('PKA', (sv) => sv.imagingExt.studiesFor(ids.vs));
  assert.equal(sf.length, 1); assert.equal(sf[0].status, 'completed'); assert.ok(sf[0].series[0].files[0].url.startsWith('/api/imaging/files/'));
  // không có kết quả: ca bị hủy không hiện
  assert.equal(s.inClinic('PKA', (sv) => sv.imagingExt.studiesFor(ids.vs3)).length, 0);
});

test('HA: đối soát phía đối tác và phòng khám', async () => {
  const month = new Date().toLocaleString('sv-SE').slice(0, 7);
  const st = (await ptA.get(`/api/imaging/ptl/stats?month=${month}`)).data;
  assert.equal(st.submitted, 2); assert.equal(st.completed, 2); assert.equal(st.amount, 1000000); assert.equal(st.amount_accepted, 1000000);
  assert.equal(st.by_modality.CT, 2);
  assert.equal(st.open.sent, 1);   // ca không có tệp
  assert.equal((await ptA.get('/api/imaging/ptl/stats?month=2026-13')).status, 400);
  const today = new Date().toLocaleString('sv-SE').slice(0, 10);
  const rc = await kt.get(`/api/imaging/reconcile?partner_id=${ids.partnerA}&from=${today.slice(0, 8)}01&to=${today}`);
  assert.equal(rc.status, 200, JSON.stringify(rc.data));
  assert.equal(rc.data.cases, 2); assert.equal(rc.data.total_cost, 1000000); assert.equal(rc.data.accepted, 2); assert.equal(rc.data.not_accepted, 0); assert.equal(rc.data.mismatches, 1);
  assert.equal((await ql.get(`/api/imaging/reconcile?partner_id=${ids.partnerB}&from=2026-01-01&to=2026-12-31`)).data.cases, 0);
  assert.equal((await bs.get(`/api/imaging/reconcile?partner_id=${ids.partnerA}&from=2026-01-01&to=2026-12-31`)).status, 403);
  assert.equal((await ptA.get(`/api/imaging/reconcile?partner_id=${ids.partnerA}&from=2026-01-01&to=2026-12-31`)).status, 403);
  assert.equal((await kt.get('/api/imaging/reconcile?partner_id=1')).status, 400);
  // đối tác B không thấy số liệu của A
  assert.equal((await ptB.get(`/api/imaging/ptl/stats?month=${month}`)).data.submitted, 0);
});

test('HA: danh sách ca, ứng viên, phiếu hẹn chụp', async () => {
  const cand = (await bs.get('/api/imaging/candidates')).data;
  assert.ok(!cand.some(c => c.visit_service_id === ids.vs));
  const vsN = newVs(); ids.vsN = vsN;
  const cd = (await bs.get('/api/imaging/candidates')); assert.ok(cd.data.some(c => c.visit_service_id === vsN && c.modality === 'US'));
  const list = (await tt.get('/api/imaging/orders')).data;
  assert.ok(list.length >= 3); assert.ok(list.every(x => x.files === undefined && typeof x.file_count === 'number'));
  assert.equal((await tt.get('/api/imaging/orders?status=completed')).data.every(x => x.status === 'completed'), true);
  assert.equal((await tt.get('/api/imaging/orders?status=bogus')).status, 400);
  assert.equal((await tt.get('/api/imaging/orders?q=Nguy')).data.length >= 3, true);
  const slip = (await tt.get(`/api/imaging/orders/${ids.order.id}/slip`)).data;
  assert.match(slip.html, new RegExp(ids.order.code)); assert.match(slip.html, /<svg/); assert.match(slip.html, /Trung tâm CĐHA A/);
  assert.equal((await bsPKB.get(`/api/imaging/orders/${ids.order.id}/slip`)).status, 404);
  assert.equal((await bs.get('/api/imaging/partners')).data.map(p => p.code).sort().join(), 'DT-IMG-A,DT-IMG-B');
});

// ---- Đợt 9 sửa lỗi rà soát (nhóm FX-I): B-7, B-12 ----
test('FX-I B-7: máy chủ từ chối ảnh PNG/JPEG khai báo quá lớn và DICOM quá nhiều khung khi complete', async () => {
  ids.vsB7 = newVs();
  const o = await mkOrder({}, 'vsB7');
  const png = (w, h) => { const b = Buffer.alloc(64); Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]).copy(b); b.writeUInt32BE(13, 8); b.write('IHDR', 12, 'latin1'); b.writeUInt32BE(w, 16); b.writeUInt32BE(h, 20); return b; };
  const jpeg = (w, h) => Buffer.from([0xFF, 0xD8, 0xFF, 0xE0, 0, 4, 0, 0, 0xFF, 0xC0, 0, 11, 8, h >> 8, h & 255, w >> 8, w & 255, 1, 1, 0x11, 0, 0xFF, 0xD9]);
  let r = await upload(ptA, o.id, 'bom.png', png(60000, 60000), 'image');
  assert.equal(r.done.status, 400); assert.match(r.done.data.error, /Ảnh quá lớn/);
  r = await upload(ptA, o.id, 'bom.jpg', jpeg(60000, 60000), 'image');
  assert.equal(r.done.status, 400); assert.match(r.done.data.error, /Ảnh quá lớn/);
  r = await upload(ptA, o.id, 'ok.png', png(4000, 3000), 'image');
  assert.equal(r.done.status, 200, JSON.stringify(r.done.data));
  r = await upload(ptA, o.id, 'ok.jpg', jpeg(4000, 3000), 'image');
  assert.equal(r.done.status, 200, JSON.stringify(r.done.data));
  r = await upload(ptA, o.id, 'nhieu-khung.dcm', makeDicom({ rows: 4, cols: 4, bits: 8, frames: 6000 }));
  assert.equal(r.done.status, 400); assert.match(r.done.data.error, /khung/);
  r = await upload(ptA, o.id, 'ok.dcm', makeDicom({ rows: 8, cols: 8, bits: 8, frames: 3 }));
  assert.equal(r.done.status, 200, JSON.stringify(r.done.data));
  assert.equal(dicomLib.sizeProblem('image', png(10000, 10000), null), null);
  assert.match(dicomLib.sizeProblem('image', png(10001, 10000), null), /quá lớn/);
});

test('FX-I B-12: PDF do đối tác nộp thì phòng khám phải xác nhận đã kiểm người ký mới nhận được, có ghi audit', async () => {
  ids.vsB12 = newVs();
  // D7: giả lập assignment nội bộ đã có trước khi chuyển ca đối tác; accept không được đóng assignment này.
  const aid = s.inClinic('PKA', (sv, db) => {
    const ktvId = db.get("SELECT id FROM users WHERE username = 'ktv'").id;
    return db.run(`INSERT INTO work_assignments(visit_service_id, assignee_user_id, status, method, assigned_by, assigned_at, candidate_json, version)
      VALUES (?,?,'active','manual',?,?, '[]',1)`, ids.vsB12, ktvId, ktvId, new Date().toISOString()).id;
  });
  const o = await mkOrder({}, 'vsB12');
  assert.equal((await ptA.post(`/api/imaging/ptl/orders/${o.id}/report`, { description: 'Bình thường', conclusion: 'Không có gì', radiologist_name: 'BS. Giả Mạo', radiologist_license: '999999/GIA-CCHN' })).status, 200);
  assert.equal((await upload(ptA, o.id, 'kq.pdf', PDF_BUF, 'report_pdf')).done.status, 200);
  assert.equal((await ptA.post(`/api/imaging/ptl/orders/${o.id}/submit`, {})).status, 200);
  const view = (await bs.get(`/api/imaging/orders/${o.id}`)).data;
  assert.equal(view.report_source, 'pdf'); assert.equal(view.signed, false);
  let r = await bs.post(`/api/imaging/orders/${o.id}/accept`, {});
  assert.equal(r.status, 409); assert.equal(r.data.need_confirm_pdf, true); assert.match(r.data.error, /chữ ký chưa được xác thực/);
  r = await bs.post(`/api/imaging/orders/${o.id}/accept`, { confirm_pdf_signer: 'true' });
  assert.equal(r.status, 409, 'chỉ nhận cờ boolean true');
  assert.equal(s.inClinic('PKA', (sv, db) => db.get('SELECT status FROM img_ext_orders WHERE id = ?', o.id).status), 'submitted');
  r = await bs.post(`/api/imaging/orders/${o.id}/accept`, { confirm_pdf_signer: true });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const au = s.inClinic('PKA', (sv, db) => db.all("SELECT detail FROM audit_log WHERE action = 'accept' AND entity = 'img_ext_order' AND entity_id = ?", String(o.id)));
  assert.ok(au.some((x) => /pdf_signer_confirmed/.test(x.detail) && /999999/.test(x.detail)), 'audit ghi cờ xác nhận và CCHN đã khai');
  // CE-08: nhận ca đối tác ghi event external, không work credit; legacy visit_services.done giữ nguyên.
  const ce = s.inClinic('PKA', (sv, db) => db.get("SELECT * FROM completion_events WHERE visit_service_id = ? AND source_type = 'partner_accept'", ids.vsB12));
  assert.ok(ce); assert.equal(ce.event_type, 'service_completed');
  assert.equal(JSON.parse(ce.payload_json).external, true);
  const cr = s.inClinic('PKA', (sv, db) => db.all('SELECT * FROM completion_credits WHERE event_id = ?', ce.id));
  assert.ok(cr.length > 0 && cr.every(x => x.work_qty === 0));
  assert.ok(cr.some(x => x.credit_role === 'orderer' && x.pay_eligible === 1 && x.amount === 1500000));
  assert.equal(s.inClinic('PKA', (sv, db) => db.get('SELECT status FROM visit_services WHERE id = ?', ids.vsB12).status), 'done');
  const assignment = s.inClinic('PKA', (sv, db) => db.get('SELECT status FROM work_assignments WHERE id = ?', aid));
  assert.equal(assignment.status, 'active', 'partner accept không đóng assignment KTV nội bộ');
  assert.equal(s.inClinic('PKA', (sv, db) => db.get("SELECT COUNT(*) n FROM work_assignment_events WHERE assignment_id = ? AND type = 'completed'", aid).n), 0);
  assert.equal(s.inClinic('PKA', (sv, db) => db.get("SELECT COUNT(*) n FROM audit_log WHERE action = 'assignment_complete' AND entity_id = ?", String(aid)).n), 0);
});