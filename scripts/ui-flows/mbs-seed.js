// Dữ liệu riêng cho kịch bản mbs (app Bác sĩ trên điện thoại). Dùng API như người dùng thật (tiếp tân, điều dưỡng, bác sĩ, KTV):
//  - Bình: chờ khám của bacsi_kv1, dị ứng, điều dưỡng đã đo sinh hiệu (huyết áp cao), có SĐT
//  - Chính: chờ khám chưa giao bác sĩ
//  - Đức: đang khám, 2 xét nghiệm (1 nguy kịch -> cảnh báo, 1 bình thường) + 1 chỉ định CĐHA có ảnh PNG liên kết
//  - 2 lịch tái khám của bacsi_kv1 (1 quá hạn, 1 sắp tới)
// Ghi thẳng CSDL tạm chỉ để đặt số chứng chỉ KTV và lùi ngày hẹn tái khám (chỉ trong thư mục --out).
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const { DatabaseSync } = require('node:sqlite');

function png(w, h) {
  const raw = Buffer.alloc((w + 1) * h);
  for (let y = 0; y < h; y++) { raw[y * (w + 1)] = 0; for (let x = 0; x < w; x++) raw[y * (w + 1) + 1 + x] = Math.min(255, Math.round(((x - w / 2) ** 2 + (y - h / 2) ** 2) < (w * h) / 6 ? 60 + (x * 190) / w : (y * 120) / h)); }
  const chunk = (t, d) => { const b = Buffer.alloc(12 + d.length); b.writeUInt32BE(d.length, 0); b.write(t, 4, 'latin1'); d.copy(b, 8); b.writeUInt32BE(zlib.crc32(b.subarray(4, 8 + d.length)) >>> 0, 8 + d.length); return b; };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 0;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

module.exports = async ({ login, log }) => {
  const i = process.argv.indexOf('--out');
  if (i < 0) throw new Error('mbs-seed cần --out để tìm CSDL của máy chủ tạm');
  const file = path.join(path.resolve(process.argv[i + 1]), 'data', 'tenants', 'PK001', 'clinic.db');
  if (!fs.existsSync(file)) throw new Error('không thấy ' + file);
  const rc = await login('tieptan_kv1'), doc = await login('bacsi_kv1'), nurse = await login('dieuduong_kv1'), tech = await login('ktv_kv1');
  const must = (r, what) => { if (r.status !== 200) throw new Error(`${what}: ${r.status} ${JSON.stringify(r.data)}`); return r.data; };
  const docId = must(await doc.get('/api/me'), 'me').user.id;
  const db = new DatabaseSync(file);
  db.exec('PRAGMA busy_timeout = 5000');
  db.prepare("UPDATE users SET practice_license_no = COALESCE(NULLIF(practice_license_no, ''), 'KTV-MBS-01') WHERE username = 'ktv_kv1'").run();
  const lic = db.prepare("SELECT e.id FROM hr_employees e JOIN users u ON u.id = e.user_id WHERE u.username = 'ktv_kv1'").get?.();
  if (lic) db.prepare("INSERT INTO hr_licenses(employee_id, type, number, scope, issuer, issued_at, expires_at) SELECT ?, 'practice', 'KTV-MBS-01', 'Xét nghiệm', 'Sở Y tế', '2020-01-01', '2040-01-01' WHERE NOT EXISTS (SELECT 1 FROM hr_licenses WHERE employee_id = ?)").run(lic.id, lic.id);

  const patient = async (o) => must(await rc.post('/api/reception/patients', { consent: true, confirm_new: true, ...o }), 'tạo bệnh nhân ' + o.full_name).id;
  const visit = async (pid, doctorId, reason) => must(await rc.post('/api/reception/visits', { patient_id: pid, doctor_id: doctorId, reason, force: true }), 'đăng ký khám').id;
  const pBinh = await patient({ full_name: 'Trần Thị Bình', dob: '1985-03-04', gender: 'female', phone: '0912345678', allergy: 'Penicillin, hải sản' });
  const pChinh = await patient({ full_name: 'Lê Văn Chính', dob: '1972-11-20', gender: 'male', phone: '0987654321' });
  const pDuc = await patient({ full_name: 'Phạm Minh Đức', dob: '1990-07-15', gender: 'male', phone: '0933222111' });
  const pHoa = await patient({ full_name: 'Nguyễn Thị Hoa', dob: '1960-01-30', gender: 'female', phone: '0905111222' });

  const vBinh = await visit(pBinh, docId, 'Đau đầu, chóng mặt 3 ngày');
  await visit(pChinh, null, 'Ho kéo dài');
  const o = must(await nurse.post(`/api/clinical/visits/${vBinh}/open`), 'điều dưỡng mở bệnh án');
  must(await nurse.put(`/api/clinical/encounters/${o.encounter_id}/vitals`, { temp: 37.4, pulse: 88, bp_sys: 150, bp_dia: 95, resp: 18, spo2: 97, weight: 58, height: 158 }), 'sinh hiệu');

  const vDuc = await visit(pDuc, docId, 'Mệt mỏi, khát nước nhiều');
  const enc = must(await doc.post(`/api/clinical/visits/${vDuc}/start`), 'bắt đầu khám').encounter_id;
  const svcs = must(await doc.get('/api/clinical/services'), 'dịch vụ');
  const all = db.prepare("SELECT id, category FROM services WHERE active = 1 AND category IN ('lab', 'imaging') ORDER BY id").all();
  const labs = all.filter((s) => s.category === 'lab'), img = all.find((s) => s.category === 'imaging');
  if (labs.length < 2 || !img || !svcs.length) throw new Error('thiếu dịch vụ lab/imaging trong dữ liệu mẫu');
  const order = async (sid) => must(await doc.post(`/api/clinical/encounters/${enc}/orders`, { service_id: sid, confirm_warnings: true, confirm_duplicate: true, note: 'Theo dõi đường huyết' }), 'chỉ định').id;
  const labCrit = await order(labs[0].id), labOk = await order(labs[1].id), imgId = await order(img.id);
  const result = async (id, values) => {
    must(await tech.post(`/api/clinical/lab/${id}/collect`), 'lấy mẫu');
    must(await tech.post(`/api/clinical/lab/${id}/start`), 'bắt đầu làm');
    must(await tech.post(`/api/clinical/lab/${id}/result`, { values }), 'nhập kết quả');
  };
  await result(labCrit, [{ name: 'Glucose', value: '1.5', unit: 'mmol/L', ref_low: 3.9, ref_high: 6.4, crit_low: 2.2, crit_high: 25 }, { name: 'Creatinin', value: '150', unit: 'µmol/L', ref_low: 62, ref_high: 106 }]);
  await result(labOk, [{ name: 'Hồng cầu', value: '4.6', unit: 'T/L', ref_low: 4.0, ref_high: 5.5 }]);
  const buf = png(160, 160);
  const up = must(await doc.post(`/api/clinical/encounters/${enc}/attachments`, { name: 'x-quang-nguc.png', size: buf.length }), 'khởi tạo tệp');
  must(await doc.put(`/api/clinical/attachments/${up.id}/parts/0`, { data: buf.toString('base64') }), 'tải phần tệp');
  must(await doc.post(`/api/clinical/attachments/${up.id}/complete`), 'hoàn tất tệp');
  must(await doc.post(`/api/clinical/imaging/${imgId}/studies`, { kind: 'attachment', attachment_id: up.id, modality: 'CR' }), 'liên kết ảnh');

  const f1 = must(await doc.post('/api/reception/followups', { patient_id: pHoa, doctor_id: docId, after_days: 3, note: 'Tái khám huyết áp, mang theo sổ theo dõi' }), 'tái khám 1');
  must(await doc.post('/api/reception/followups', { patient_id: pBinh, doctor_id: docId, after_days: 10, note: 'Kiểm tra lại sau đổi thuốc' }), 'tái khám 2');
  db.prepare("UPDATE followups SET due_date = date('now', '-5 days') WHERE id = ?").run(f1.id);
  db.close();
  log(`(mbs-seed) bác sĩ ${docId}: hàng chờ Bình(visit ${vBinh}), Đức đang khám (xét nghiệm ${labCrit}/${labOk}, CĐHA ${imgId})`);
  return { ids: { vBinh, vDuc, labCrit, labOk, imgId, pBinh } };
};
