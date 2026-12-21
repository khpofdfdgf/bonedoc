// Dữ liệu riêng cho kịch bản mql (app Quản lý trên điện thoại): ghi thẳng vào CSDL của máy chủ tạm (chỉ trong thư mục --out).
//  - 1 đơn nghỉ phép chờ duyệt (điều dưỡng KV1) + 1 yêu cầu điều chỉnh tồn kho chờ duyệt (dược sĩ KV1 lập) + 1 đề nghị thu chi chờ duyệt (thu ngân lập),
//  - 2 lượt khám đang chờ hôm nay, cảnh báo nguy kịch chưa xác nhận > 30 phút, cảnh báo quản trị, chứng chỉ sắp hết hạn.
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

module.exports = async ({ log, login }) => {
  const i = process.argv.indexOf('--out');
  if (i < 0) throw new Error('mql-seed cần --out để tìm CSDL của máy chủ tạm');
  const file = path.join(path.resolve(process.argv[i + 1]), 'data', 'tenants', 'PK001', 'clinic.db');
  if (!fs.existsSync(file)) throw new Error('không thấy ' + file);
  const db = new DatabaseSync(file);
  db.exec('PRAGMA busy_timeout = 5000');
  const one = (sql, ...a) => db.prepare(sql).get(...a);
  const run = (sql, ...a) => db.prepare(sql).run(...a);
  const user = (name) => one('SELECT id, branch_id FROM users WHERE username = ?', name);
  const p2 = (n) => String(n).padStart(2, '0');
  const local = (offMin = 0, dayOff = 0) => { const d = new Date(Date.now() + offMin * 60000 + dayOff * 864e5); return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}T${p2(d.getHours())}:${p2(d.getMinutes())}:${p2(d.getSeconds())}`; };
  const utc = (offMin) => new Date(Date.now() + offMin * 60000).toISOString().replace('T', ' ').slice(0, 19);

  const nurse = user('dieuduong_kv1'), pharm = user('duocsi_kv1'), cash = user('thungan_kv1'), doc = user('bacsi_kv1');
  // hồ sơ nhân sự của điều dưỡng (nếu seed chung chưa có)
  let emp = one('SELECT id FROM hr_employees WHERE user_id = ?', nurse.id);
  if (!emp) {
    const r = run('INSERT INTO hr_employees(code, user_id, branch_id, full_name, dob, national_id_enc, national_id_hash, position, join_date) VALUES (?,?,?,?,?,?,?,?,?)',
      'NV-QL01', nurse.id, nurse.branch_id || 1, 'Điều dưỡng Khu vực 1', '1992-03-04', 'enc', 'hash-ql-01', 'Điều dưỡng', '2021-01-01');
    emp = { id: Number(r.lastInsertRowid) };
  }
  run('INSERT INTO hr_leaves(employee_id, type, from_date, to_date, days, reason) VALUES (?,?,?,?,?,?)', emp.id, 'annual', local(0, 3).slice(0, 10), local(0, 4).slice(0, 10), 2, 'Việc gia đình');
  // điều chỉnh tồn kho: cần một lô thuốc
  const drug = one('SELECT id FROM drugs ORDER BY id LIMIT 1');
  const lot = run('INSERT INTO ph_batches(drug_id, branch_id, batch_no, expiry_date, qty_on_hand, unit_cost) VALUES (?,?,?,?,?,?)', drug.id, 1, 'QL-LOT-01', '2031-01-01', 100, 50000);
  run('INSERT INTO ph_adjustment_requests(code, at, branch_id, batch_id, drug_id, qty_delta, value, reason, created_by) VALUES (?,?,?,?,?,?,?,?,?)',
    'YC-QL-01', local(-30), 1, Number(lot.lastInsertRowid), drug.id, -3, 150000, 'Hỏng vỡ khi vận chuyển (kịch bản)', pharm.id);
  run("INSERT INTO fin_approvals(type, amount, reason, requested_by) VALUES ('discount', 200000, 'Khách hàng thân thiết giảm giá (kịch bản)', ?)", cash.id);
  // lượt khám đang chờ hôm nay: đăng ký bằng API của tiếp tân (bảng bệnh nhân có cột mã hóa), rồi lùi giờ đăng ký để có thời gian chờ
  const rec = await login('tieptan_kv1');
  const room = one('SELECT code FROM reception_rooms ORDER BY code LIMIT 1')?.code;
  const ids = [];
  for (const [n, m] of [[1, -25], [2, -12]]) {
    const pr = await rec.post('/api/reception/patients', { full_name: 'Bệnh nhân kịch bản ' + n, dob: '1990', gender: 'female', phone: '0912000' + String(n).padStart(3, '0'), consent: true });
    if (pr.status !== 200) throw new Error('tạo bệnh nhân: ' + JSON.stringify(pr.data));
    const vr = await rec.post('/api/reception/visits', { patient_id: pr.data.id, room, reason: 'Khám kịch bản' });
    if (vr.status !== 200) throw new Error('đăng ký khám: ' + JSON.stringify(vr.data));
    ids.push([vr.data.id, m]);
  }
  for (const [id, m] of ids) run('UPDATE visits SET registered_at = ? WHERE id = ?', local(m), id);  // cảnh báo
  run("INSERT INTO clinical_alerts(kind, doctor_id, message, created_at) VALUES ('lab_critical', ?, 'Kết quả nguy kịch (kịch bản): BN-QL Nguyễn Văn Kịch - Kali 7.1', ?)", doc.id, utc(-50));
  run("INSERT INTO adm_alerts(kind, severity, message) VALUES ('rpo_breach', 'high', 'Bản sao lưu gần nhất vượt mục tiêu RPO (kịch bản)')");
  run('INSERT INTO hr_licenses(employee_id, type, number, expires_at) VALUES (?,?,?,?)', emp.id, 'practice', 'CCHN-QL-01', local(0, 12).slice(0, 10));
  db.close();
  log('(mql-seed) nghỉ phép, điều chỉnh kho, thu chi, 2 lượt khám chờ, cảnh báo đã tạo');
};
