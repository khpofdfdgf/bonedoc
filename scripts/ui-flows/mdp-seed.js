// Dữ liệu riêng cho kịch bản mdp (app Đọc phim trên điện thoại, đợt 5, nhóm DPM). Dùng API như người dùng thật:
//  - 2 ca gửi đối tác DT-CDHA (bacsi_kv1 chỉ định + gửi; doitac_cdha tải ảnh DICOM): Khẩn (CT, dị ứng cản quang) và Thường (MRI)
//  - 1 chỉ định CĐHA NỘI BỘ của bacsi_kv1 có ảnh DICOM đính kèm (liên kết vào chỉ định)
// Ghi thẳng CSDL tạm (chỉ trong thư mục --out) chỉ để chắc bacsi_kv1 có số chứng chỉ hành nghề hợp lệ.
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { makeSeries } = require('../../tests/fixtures/dicom');

module.exports = async ({ login, log }) => {
  const i = process.argv.indexOf('--out');
  if (i < 0) throw new Error('mdp-seed cần --out để tìm CSDL của máy chủ tạm');
  const file = path.join(path.resolve(process.argv[i + 1]), 'data', 'tenants', 'PK001', 'clinic.db');
  if (!fs.existsSync(file)) throw new Error('không thấy ' + file);
  const must = (r, what) => { if (r.status !== 200) throw new Error(`${what}: ${r.status} ${JSON.stringify(r.data)}`); return r.data; };
  const rc = await login('tieptan_kv1'), doc = await login('bacsi_kv1'), ptl = await login('doitac_cdha');
  const docId = must(await doc.get('/api/me'), 'me').user.id;
  const db = new DatabaseSync(file);
  db.exec('PRAGMA busy_timeout = 5000');
  db.prepare("UPDATE users SET practice_license_no = COALESCE(NULLIF(practice_license_no, ''), 'CCHN-DPM-0001') WHERE username = 'bacsi_kv1'").run();
  // Đợt 9: bác sĩ đọc phim đối tác phải có phạm vi hành nghề mới ký được
  db.exec('CREATE TABLE IF NOT EXISTS img_reader_scopes(user_id INTEGER PRIMARY KEY, modalities TEXT NOT NULL, note TEXT, updated_by INTEGER, updated_at TEXT DEFAULT CURRENT_TIMESTAMP)');
  db.prepare("INSERT OR REPLACE INTO img_reader_scopes(user_id, modalities, note) SELECT id, 'CT,MR,XR,US,MG', 'seed mdp' FROM users WHERE username = 'bsdoc_cdha'").run();
  const emp = db.prepare('SELECT id FROM hr_employees WHERE user_id = ?').get(docId);
  if (emp && !db.prepare('SELECT 1 FROM hr_licenses WHERE employee_id = ?').get(emp.id)) {
    db.prepare('INSERT INTO hr_licenses(employee_id, type, number, scope, issuer, issued_at, expires_at) VALUES (?,?,?,?,?,?,?)').run(emp.id, 'practice', 'CCHN-DPM-0001', 'Chẩn đoán hình ảnh', 'Sở Y tế', '2020-01-01', '2040-01-01');
  }
  const partner = db.prepare("SELECT id FROM ph_partners WHERE code = 'DT-CDHA'").get();
  if (!partner) throw new Error('thiếu đối tác DT-CDHA');
  const img = db.prepare("SELECT id FROM services WHERE active = 1 AND category = 'imaging' ORDER BY id").get();
  if (!img) throw new Error('thiếu dịch vụ imaging');
  db.close();

  // Một bệnh nhân: đăng ký, khám, chỉ định CĐHA. Trả { enc, vs }.
  const order = async (name, dob, gender, reason) => {
    const p = must(await rc.post('/api/reception/patients', { full_name: name, dob, gender, phone: '09' + String(Date.now() + Math.random() * 1e6).replace('.', '').slice(-8), consent: true, confirm_new: true }), 'tạo bệnh nhân ' + name);
    const v = must(await rc.post('/api/reception/visits', { patient_id: p.id, doctor_id: docId, reason, force: true }), 'đăng ký khám');
    const enc = must(await doc.post(`/api/clinical/visits/${v.id}/start`), 'bắt đầu khám').encounter_id;
    must(await doc.put(`/api/clinical/encounters/${enc}`, { dx_primary_icd: 'R51', dx_primary_text: 'Đau đầu', reason, history: reason }), 'bệnh án');
    const vs = must(await doc.post(`/api/clinical/encounters/${enc}/orders`, { service_id: img.id, confirm_warnings: true, confirm_duplicate: true }), 'chỉ định CĐHA').id;
    return { enc, vs, pid: p.id };
  };
  // Tải một loạt DICOM lên ca đối tác (khởi tạo -> PUT phần -> complete) bằng tài khoản đối tác tiếp nhận.
  const upload = async (orderId, files) => {
    for (const f of files) {
      const r = must(await ptl.post(`/api/imaging/ptl/orders/${orderId}/files`, { name: f.name, size: f.buf.length, kind: 'dicom' }), 'khởi tạo tệp');
      for (let n = 0; n < r.parts; n++) must(await ptl.put(`/api/imaging/ptl/files/${r.id}/parts/${n}`, { data: f.buf.subarray(n * r.part_size, (n + 1) * r.part_size).toString('base64') }), 'tải phần');
      must(await ptl.post(`/api/imaging/ptl/files/${r.id}/complete`, {}), 'hoàn tất tệp');
    }
  };
  const send = async (o, extra) => {
    const r = must(await doc.post('/api/imaging/orders', { visit_service_id: o.vs, partner_id: partner.id, consent: true, ...extra }), 'gửi đối tác');
    return r;
  };

  const a = await order('Phạm Thị Đối Tác', '1979-08-09', 'female', 'Đau đầu dữ dội đột ngột');
  const ra = await send(a, { modality: 'CT', body_part: 'Sọ não', priority: 'stat', safety_note: 'Dị ứng cản quang; không mang thai', clinical_info: 'Đau đầu dữ dội đột ngột 2 giờ, nghi xuất huyết' });
  await upload(ra.id, makeSeries({ count: 4, patientName: 'PHAM^THI DOI TAC', birthDate: '19790809', modality: 'CT', seriesDescription: 'Sọ não không thuốc' }));
  const b = await order('Trần Văn Thường', '1966-03-21', 'male', 'Chóng mặt kéo dài');
  const rb = await send(b, { modality: 'MR', body_part: 'Sọ não', priority: 'routine', clinical_info: 'Chóng mặt 1 tháng' });
  await upload(rb.id, makeSeries({ count: 3, patientName: 'TRAN^VAN THUONG', birthDate: '19660321', modality: 'MR', seriesDescription: 'T2 axial' }));

  // chỉ định nội bộ có ảnh DICOM đính kèm
  const c = await order('Lê Văn Nội Bộ', '1990-07-15', 'male', 'Ho kéo dài, chụp CT ngực');
  const files = makeSeries({ count: 1, patientName: 'LE^VAN NOI BO', birthDate: '19900715', modality: 'CT', seriesDescription: 'Ngực' });
  for (const f of files) {
    const up = must(await doc.post(`/api/clinical/encounters/${c.enc}/attachments`, { name: f.name, size: f.buf.length }), 'khởi tạo tệp nội bộ');
    must(await doc.put(`/api/clinical/attachments/${up.id}/parts/0`, { data: f.buf.toString('base64') }), 'tải phần tệp nội bộ');
    must(await doc.post(`/api/clinical/attachments/${up.id}/complete`), 'hoàn tất tệp nội bộ');
    must(await doc.post(`/api/clinical/imaging/${c.vs}/studies`, { kind: 'attachment', attachment_id: up.id, modality: 'CT' }), 'liên kết ảnh');
  }
  log(`(mdp-seed) ca đối tác ${ra.code} (Khẩn) + ${rb.code}; chỉ định nội bộ #${c.vs}`);
  return { ids: { ptlA: ra.id, ptlB: rb.id, codeA: ra.code, codeB: rb.code, vsC: c.vs } };
};
