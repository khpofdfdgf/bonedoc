// Dữ liệu riêng cho kịch bản zalo: bác sĩ mẫu có hồ sơ nhân sự nhưng chưa xuất bản ca làm việc nên không còn giờ trống để đặt lịch.
// Gỡ hồ sơ nhân sự của bác sĩ (trong CSDL của máy chủ tạm, chỉ ở thư mục --out): dịch vụ lịch làm việc coi là "chưa quản lý" và cho đặt theo giờ làm việc mặc định của phòng khám.
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

function findDb(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { const r = findDb(p); if (r) return r; }
    else if (e.name === 'clinic.db') return p;
  }
  return null;
}

module.exports = async ({ log }) => {
  const i = process.argv.indexOf('--out');
  if (i < 0) throw new Error('zalo-seed cần --out để tìm CSDL của máy chủ tạm');
  const file = findDb(path.join(path.resolve(process.argv[i + 1]), 'data', 'tenants'));
  if (!file) throw new Error('không thấy clinic.db của máy chủ tạm');
  const db = new DatabaseSync(file);
  db.exec('PRAGMA busy_timeout = 5000');
  db.function('enc_field', (v) => v);
  db.function('ph_hash', () => null);
  const n = db.prepare("DELETE FROM hr_employees WHERE user_id IN (SELECT id FROM users WHERE roles LIKE '%doctor%')").run().changes;
  db.close();
  log(`  (zalo-seed) đã gỡ ${n} hồ sơ nhân sự của bác sĩ để có giờ trống mặc định`);
};
