#!/usr/bin/env node
// Tạo tài khoản MẪU cho từng vai trò để chạy thử. KHÔNG dùng khi chạy thật.
// Chạy: node scripts/seed-demo-users.js   (chạy lại không tạo trùng; tài khoản đã có thì bỏ qua)
const path = require('node:path');
if (process.env.NODE_ENV === 'production') { console.error('Không tạo tài khoản mẫu khi NODE_ENV=production'); process.exit(1); }
const { openDb } = require('../core/db');
const C = require('../core/crypto');

const db = openDb(process.env.DB_FILE || path.join(__dirname, '..', 'data', 'clinic.db'));
const PASSWORD = process.env.DEMO_PASSWORD || 'Demo@12345';
const USERS = [
  ['quanly', 'Nguyễn Văn Quản', 'manager', null],
  ['bacsi', 'BS. Trần Minh Khoa', 'doctor', 'CCHN-000123'],
  ['dieuduong', 'ĐD. Lê Thị Hoa', 'nurse', 'CCHN-000456'],
  ['ktv', 'KTV. Phạm Văn Long', 'technician', 'CCHN-000789'],
  ['tieptan', 'Võ Thị Lan', 'receptionist', null],
  ['duocsi', 'DS. Hoàng Thị Mai', 'pharmacist', 'CCHN-001011'],
  ['thungan', 'Đặng Văn Tú', 'cashier', null],
  ['ketoan', 'Bùi Thị Ngọc', 'accountant', null],
  ['nhansu', 'Đỗ Văn Hùng', 'hr', null],
  ['bacsi_tieptan', 'BS. Ngô Thanh Bình (2 vai trò)', 'doctor,receptionist', 'CCHN-001213'],
];
for (const [username, full_name, roles, lic] of USERS) {
  if (db.get('SELECT 1 FROM users WHERE username = ?', username)) { console.log(`bỏ qua ${username} (đã có)`); continue; }
  db.run('INSERT INTO users(username, full_name, password_hash, roles, practice_license_no, must_change_password) VALUES (?,?,?,?,?,0)',
    username, full_name, C.hashPassword(PASSWORD), roles, lic);
  db.run('INSERT INTO audit_log(action, entity, detail) VALUES (?,?,?)', 'seed_demo_user', 'user', username);
  console.log(`tạo ${username.padEnd(14)} ${roles}`);
}
console.log(`Mật khẩu chung: ${PASSWORD}`);
db.raw.close();
