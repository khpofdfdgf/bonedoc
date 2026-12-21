// Dữ liệu riêng cho kịch bản mktv (app Kỹ thuật viên): bật bước duyệt xét nghiệm, thêm KTV thứ hai (người duyệt), một chỉ định xét nghiệm + một chỉ định CĐHA chờ làm.
// Ghi thẳng vào CSDL của máy chủ tạm (chỉ trong thư mục --out).
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

module.exports = async ({ log, login, pw }) => {
  const i = process.argv.indexOf('--out');
  if (i < 0) throw new Error('mktv-seed cần --out để tìm CSDL của máy chủ tạm');
  const file = path.join(path.resolve(process.argv[i + 1]), 'data', 'tenants', 'PK001', 'clinic.db');
  if (!fs.existsSync(file)) throw new Error('không thấy ' + file);
  // Bệnh nhân tạo qua API (trigger mã hóa trong CSDL cần hàm của máy chủ); phần còn lại ghi thẳng.
  const rec = await login('tieptan_kv1');
  const newPatient = async (full_name, dob, gender, phone) => {
    const r = await rec.post('/api/reception/patients', { full_name, dob, gender, phone, address: '1 Lê Lợi, Hà Nội', consent: true });
    if (r.status !== 200 && r.status !== 201) throw new Error('tạo bệnh nhân: ' + r.status + ' ' + JSON.stringify(r.data));
    return r.data.id ?? r.data.patient?.id;
  };
  const p1 = await newPatient('Nguyễn Thị Mẫu', '1985-03-12', 'female', '0912345601');
  const p2 = await newPatient('Trần Văn Chụp', '1972-09-01', 'male', '0912345602');
  const db = new DatabaseSync(file);
  db.exec('PRAGMA busy_timeout = 5000');
  const one = (sql, ...a) => db.prepare(sql).get(...a);
  const run = (sql, ...a) => db.prepare(sql).run(...a);
  const doc = one("SELECT id FROM users WHERE username = 'bacsi_kv1'");
  if (!one("SELECT 1 FROM users WHERE username = 'ktv2_kv1'")) {
    const adm = await login('admin_kv1');
    const r = await adm.post('/api/users', { username: 'ktv2_kv1', full_name: 'KTV. Người duyệt', password: pw, roles: ['technician'], branch_id: 1, practice_license_no: 'CCHN-KTV-KV1B' });
    if (r.status !== 200) throw new Error('tạo ktv2_kv1: ' + r.status + ' ' + JSON.stringify(r.data));
    run("UPDATE users SET must_change_password = 0 WHERE username = 'ktv2_kv1'");
  }
  run("INSERT OR REPLACE INTO settings(key, value) VALUES ('clinical.lab_require_approval', '1')");
  const svc = (code, name, cat) => one('SELECT id FROM services WHERE code = ?', code)?.id || Number(run('INSERT INTO services(code, name, category, price) VALUES (?,?,?,?)', code, name, cat, 80000).lastInsertRowid);
  const mk = (n, pid, service, note, hint) => {
    const vid = Number(run("INSERT INTO visits(code, patient_id, branch_id, status, reason) VALUES (?,?,1,'waiting','Khám')", `LKKTV${n}`, pid).lastInsertRowid);
    const id = Number(run('INSERT INTO visit_services(visit_id, service_id, quantity, unit_price, ordered_by) VALUES (?,?,1,80000,?)', vid, service, doc.id).lastInsertRowid);
    run('INSERT INTO clinical_order_notes(visit_service_id, note, dx_hint) VALUES (?,?,?)', id, note, hint);
    run('INSERT INTO clinical_order_codes(visit_service_id, code) VALUES (?,?)', id, `PCDKTV${n}`);
    return id;
  };
  const a = mk(1, p1, svc('KTV-SH', 'Sinh hóa máu', 'lab'), 'Nhịn đói 8 giờ', 'Nghi đái tháo đường');
  const b = mk(2, p2, svc('KTV-SA', 'Siêu âm bụng', 'imaging'), 'Siêu âm gan mật', null);
  log(`(mktv-seed) chỉ định xét nghiệm ${a}, CĐHA ${b}, KTV thứ hai ktv2_kv1`);
  db.close();
};
