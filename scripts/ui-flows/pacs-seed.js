// Dữ liệu riêng cho kịch bản pacs (chia sẻ liên phòng khám): cùng một người khám ở PK001 (dị ứng Penicillin, hen phế quản, đơn simvastatin 30 ngày)
// và đang chờ khám ở PK002. Ghi thẳng vào CSDL của máy chủ tạm (thư mục --out); ghi mã hồ sơ ra <out>/cs-seed.json cho kịch bản.
//   node scripts/ui-check.js --build --users none --seed scripts/ui-flows/pacs-seed.js --flow scripts/ui-flows/pacs.js --out "$env:KIROCREW_SCRATCH\w3-CS\flow"
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const pad = (n) => String(n).padStart(2, '0');
const local = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;

function open(file) {
  const db = new DatabaseSync(file);
  db.exec('PRAGMA busy_timeout = 5000');
  // Trigger của CSDL gọi enc_field/ph_hash (cần khóa của máy chủ). Máy chủ đọc được chuỗi chưa mã hóa, nên dùng bản giả ở đây.
  db.function('enc_field', (v) => v);
  db.function('ph_hash', (v) => null);
  return db;
}

module.exports = async ({ log }) => {
  const i = process.argv.indexOf('--out');
  if (i < 0) throw new Error('pacs-seed cần --out');
  const out = path.resolve(process.argv[i + 1]);
  const f1 = path.join(out, 'data', 'tenants', 'PK001', 'clinic.db'), f2 = path.join(out, 'data', 'tenants', 'PK002', 'clinic.db');
  if (!fs.existsSync(f1) || !fs.existsSync(f2)) throw new Error('không thấy CSDL PK001/PK002 của máy chủ tạm');
  const name = 'Lê Thị Chia Sẻ';
  const res = {};
  // PK001: lịch sử khám
  let db = open(f1);
  const doc = db.prepare("SELECT id FROM users WHERE username = 'bacsi_kv1'").get().id;
  const drug = db.prepare("INSERT INTO drugs(code, name, active_ingredient, strength, dosage_form, route, unit) VALUES ('CS-SIMVA', 'Simvastatin 20mg', 'simvastatin', '20mg', 'viên', 'uống', 'viên')").run().lastInsertRowid;
  const p1 = db.prepare("INSERT INTO patients(code, full_name, dob, gender, allergy, medical_history) VALUES ('BN-CS-PK1', ?, '1985-05-05', 'female', 'Penicillin', 'Hen phế quản')").run(name).lastInsertRowid;
  const v1 = db.prepare("INSERT INTO visits(code, patient_id, doctor_id, status, reason, registered_at, finished_at) VALUES ('LK-CS-PK1', ?, ?, 'done', 'Khám mỡ máu', ?, ?)")
    .run(p1, doc, local(new Date(Date.now() - 48 * 3600e3)), local(new Date(Date.now() - 47 * 3600e3))).lastInsertRowid;
  const rx = db.prepare("INSERT INTO prescriptions(code, visit_id, patient_id, doctor_id, diagnosis_icd, status, issued_at) VALUES ('DT-CS-PK1', ?, ?, ?, 'E78', 'issued', ?)")
    .run(v1, p1, doc, local(new Date(Date.now() - 47 * 3600e3))).lastInsertRowid;
  db.prepare("INSERT INTO prescription_items(prescription_id, drug_id, quantity, unit, dose, frequency, route, days) VALUES (?,?,30,'viên','1 viên','tối','uống',30)").run(rx, drug);
  db.close();
  res.pk001 = { patient_id: Number(p1) };
  // PK002: đang chờ khám
  db = open(f2);
  const p2 = db.prepare("INSERT INTO patients(code, full_name, dob, gender) VALUES ('BN-CS-PK2', ?, '1985-05-05', 'female')").run(name).lastInsertRowid;
  const v2 = db.prepare("INSERT INTO visits(code, patient_id, status, reason, registered_at, queue_no) VALUES ('LK-CS-PK2', ?, 'waiting', 'Đau ngực nhẹ', ?, 1)").run(p2, local(new Date())).lastInsertRowid;
  db.close();
  res.pk002 = { patient_id: Number(p2), visit_id: Number(v2) };
  res.name = name;
  fs.writeFileSync(path.join(out, 'cs-seed.json'), JSON.stringify(res));
  log(`  (pacs-seed) PK001 bn #${p1} (đơn simvastatin), PK002 bn #${p2} lượt chờ #${v2}`);
};
