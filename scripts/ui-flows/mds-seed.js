// Dữ liệu riêng cho kịch bản mds.js (app Dược sĩ): ghi thẳng vào CSDL của máy chủ tạm (chỉ trong thư mục --out).
//  - Paracetamol: 2 lô (PA-LOT1 hạn gần hơn = lô FEFO, PA-LOT2), đã gán mã vạch EAN-13; Amoxicillin: 1 lô, CHƯA gán mã (kịch bản gán trên điện thoại)
//  - đơn 1 (thường, 2 thuốc), đơn 2 (có thuốc gây nghiện, rx_type narcotic), đơn 3 (giao tận nơi, bác sĩ đã ký bệnh án, yêu cầu giao)
// Kết quả cho kịch bản nằm ở global.__ds.
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const ean13 = (body) => { let s = 0; for (let i = 0; i < 12; i++) s += Number(body[i]) * (i % 2 ? 3 : 1); return body + ((10 - (s % 10)) % 10); };
const month = (n) => { const d = new Date(); d.setUTCMonth(d.getUTCMonth() + n); return d.toISOString().slice(0, 10); };

module.exports = async ({ log, login }) => {
  const i = process.argv.indexOf('--out');
  if (i < 0) throw new Error('mds-seed cần --out để tìm CSDL của máy chủ tạm');
  const file = path.join(path.resolve(process.argv[i + 1]), 'data', 'tenants', 'PK001', 'clinic.db');
  if (!fs.existsSync(file)) throw new Error('không thấy ' + file);
  const db = new DatabaseSync(file);
  db.exec('PRAGMA busy_timeout = 5000');
  db.function('enc_field', (v) => v);   // hàm của máy chủ dùng trong trigger mã hóa; dữ liệu ghi ở đây không có cột mã hóa
  const one = (sql, ...a) => db.prepare(sql).get(...a);
  const run = (sql, ...a) => Number(db.prepare(sql).run(...a).lastInsertRowid);
  const ph = one("SELECT id, branch_id FROM users WHERE username = 'duocsi_kv1'");
  const doc = one("SELECT id FROM users WHERE username = 'bacsi_kv1'");
  if (!ph || !doc) throw new Error('thiếu tài khoản mẫu duocsi_kv1/bacsi_kv1');
  const br = ph.branch_id || 1;
  const drug = (like) => one('SELECT id, name FROM drugs WHERE name LIKE ? AND active = 1', like + '%');
  const para = drug('Paracetamol'), amox = drug('Amoxicillin');
  const dz = one("SELECT id, name FROM drugs WHERE control_class = 'narcotic' AND active = 1 LIMIT 1");
  if (!para || !amox || !dz) throw new Error('danh mục thuốc mẫu thiếu Paracetamol/Amoxicillin/thuốc gây nghiện');

  const batch = (d, no, exp, qty) => run('INSERT INTO ph_batches(drug_id, branch_id, batch_no, expiry_date, qty_on_hand, unit_cost) VALUES (?,?,?,?,?,?)', d, br, no, exp, qty, 100);
  batch(para.id, 'PA-LOT1', month(14), 200); batch(para.id, 'PA-LOT2', month(30), 100);
  batch(amox.id, 'AM-LOT1', month(20), 100); batch(amox.id, 'AM-OLD', month(-2), 40);
  batch(dz.id, 'DZ-LOT1', month(18), 50);
  const paraCode = ean13('893100000001'), amoxCode = ean13('893100000002');
  run('INSERT INTO ph_drug_barcodes(code, gtin, drug_id, created_by) VALUES (?,?,?,?)', paraCode, paraCode.padStart(14, '0'), para.id, ph.id);

  // Bệnh nhân + lượt khám tạo bằng API (CSDL mã hóa một số cột bằng hàm riêng của máy chủ); đơn thuốc ghi thẳng.
  const rec = await login('tieptan_kv1'), docApi = await login('bacsi_kv1');
  const must = (r, what) => { if (r.status !== 200) throw new Error(`${what}: ${r.status} ${JSON.stringify(r.data)}`); return r.data; };
  const rx = async (name, dob, items, { rx_type = 'normal' } = {}) => {
    const p = must(await rec.post('/api/reception/patients', { full_name: name, dob, gender: 'female', phone: '09' + String(10000000 + Math.floor(Math.random() * 89999999)), consent: true }), 'tạo bệnh nhân');
    const pid = p.id ?? p.patient?.id;
    const v = must(await rec.post('/api/reception/visits', { patient_id: pid, reason: 'Kịch bản dược sĩ' }), 'đăng ký khám');
    const vid = v.visit_id ?? v.id ?? v.visit?.id;
    const rid = run('INSERT INTO prescriptions(code, visit_id, patient_id, doctor_id, rx_type) VALUES (?,?,?,?,?)', 'DTDS' + String(vid).padStart(3, '0'), vid, pid, doc.id, rx_type);
    const ids = items.map(([d, q, unit]) => run('INSERT INTO prescription_items(prescription_id, drug_id, quantity, unit, dose, frequency, days) VALUES (?,?,?,?,?,?,?)', rid, d, q, unit, '1 viên', '2 lần/ngày', 5));
    return { pid, vid, rid, ids, code: one('SELECT code FROM patients WHERE id = ?', pid).code };
  };  const unitOf = (d) => one('SELECT unit FROM drugs WHERE id = ?', d).unit;
  const r1 = await rx('Nguyễn Thị Lan', '1985-06-20', [[para.id, 20, unitOf(para.id)], [amox.id, 10, unitOf(amox.id)]]);
  const r2 = await rx('Trần Văn Kiểm Soát', '1970-02-11', [[dz.id, 2, unitOf(dz.id)]], { rx_type: 'narcotic' });
  const r3 = await rx('Lê Thị Giao Tận Nơi', '1992-09-30', [[para.id, 6, unitOf(para.id)]]);
  // đơn 3: bệnh án đã ký + yêu cầu giao tận nơi
  const enc = must(await docApi.post(`/api/clinical/visits/${r3.vid}/start`), 'bác sĩ gọi khám');
  run("UPDATE clinical_encounters SET status = 'signed', signed_at = datetime('now'), signed_by = ? WHERE id = ?", doc.id, enc.encounter_id);
  run('INSERT INTO clinical_rx_delivery(prescription_id, recipient_name, address, phone, requested_by) VALUES (?,?,?,?,?)', r3.rid, 'Lê Thị Giao Tận Nơi', '12 Đường Thử Nghiệm, Quận 1', '0909123456', doc.id);
  db.close();
  global.__ds = { ids: { para: para.id, amox: amox.id, dz: dz.id }, branch: br, paraCode, amoxCode, para: para.name, amox: amox.name, dz: dz.name, r1, r2, r3, names: { r1: 'Nguyễn Thị Lan', r2: 'Trần Văn Kiểm Soát', r3: 'Lê Thị Giao Tận Nơi' } };
  log(`  (mds-seed) đơn ${r1.rid}/${r2.rid}/${r3.rid}, mã đã gán ${paraCode}, mã chưa gán ${amoxCode}`);
};
