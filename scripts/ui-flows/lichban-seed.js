// Dữ liệu cho kịch bản lichban: bác sĩ Khu vực 1 và Khu vực 2 làm việc cả ngày mọi ngày (có chứng chỉ, ca nhân sự hôm nay đến 2 ngày tới),
// và phòng khám BẬT "Cho bệnh nhân chọn bác sĩ" (mặc định tắt). Ghi thẳng vào CSDL của máy chủ tạm (chỉ trong thư mục --out).
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

module.exports = async ({ login, log }) => {
  const i = process.argv.indexOf('--out');
  if (i < 0) throw new Error('lichban-seed cần --out để tìm CSDL của máy chủ tạm');
  const file = path.join(path.resolve(process.argv[i + 1]), 'data', 'tenants', 'PK001', 'clinic.db');
  if (!fs.existsSync(file)) throw new Error('không thấy ' + file);
  const ids = [];
  for (const u of ['bacsi_kv1', 'bacsi_kv2']) ids.push((await (await login(u)).get('/api/me')).data.user.id);
  const db = new DatabaseSync(file);
  db.exec('PRAGMA busy_timeout = 5000');
  const day = (n) => { const d = new Date(Date.now() + n * 864e5); return new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10); };
  for (const id of ids) {
    db.prepare('DELETE FROM doctor_schedules WHERE doctor_id = ?').run(id);
    const ins = db.prepare("INSERT INTO doctor_schedules(doctor_id, weekday, start_time, end_time, slot_min) VALUES (?,?,'00:00','23:45',15)");
    for (let wd = 0; wd < 7; wd++) ins.run(id, wd);
    // Nhân sự: đặt hẹn chỉ nhận bác sĩ có chứng chỉ còn hạn và giờ nằm trong ca đã công bố
    const emp = db.prepare('SELECT id, branch_id FROM hr_employees WHERE user_id = ?').get(id);
    if (!emp) continue;
    if (!db.prepare('SELECT 1 FROM hr_licenses WHERE employee_id = ?').get(emp.id)) {
      db.prepare('INSERT INTO hr_licenses(employee_id, type, number, scope, issuer, issued_at, expires_at) VALUES (?,?,?,?,?,?,?)')
        .run(emp.id, 'practice', 'CCHN-LB-' + id, 'Khám bệnh, chữa bệnh', 'Sở Y tế', '2020-01-01', '2040-01-01');
    }
    const sh = db.prepare('INSERT INTO hr_shifts(employee_id, work_date, start_time, end_time, name, kind, status, published, branch_id) VALUES (?,?,?,?,?,?,?,1,?)');
    for (const n of [0, 1, 2]) sh.run(emp.id, day(n), '00:00', '23:59', 'Ca kịch bản lịch bận', 'doctor', 'active', emp.branch_id ?? 1);
  }
  db.prepare("INSERT INTO settings(key, value) VALUES ('patientapp.booking_choose_doctor', '1') ON CONFLICT(key) DO UPDATE SET value = excluded.value").run();
  db.close();
  log('(lichban-seed) bác sĩ ' + ids.join(', ') + '; bật cho bệnh nhân chọn bác sĩ');
};
