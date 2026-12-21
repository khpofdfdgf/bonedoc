#!/usr/bin/env node
// Cứu tài khoản khi quên mật khẩu. Chỉ người có quyền vào máy chủ mới chạy được.
//   node scripts/reset-password.js <ten_dang_nhap> --clinic PK001   tài khoản của một phòng khám (kể cả chủ phòng khám)
//   node scripts/reset-password.js <ten_dang_nhap> --platform       admin hệ thống (cổng /platform)
//   node scripts/reset-password.js <ten_dang_nhap>                  chế độ một phòng khám cũ (DB_FILE hoặc data/clinic.db)
// Tạo mật khẩu tạm, buộc đổi ở lần đăng nhập sau, tắt 2FA (cài lại sau khi vào), thu hồi mọi phiên, ghi nhật ký.
const path = require('node:path');
const C = require('../core/crypto');

const args = process.argv.slice(2);
const username = args.find(a => !a.startsWith('--') && args[args.indexOf(a) - 1] !== '--clinic');
const clinic = args.includes('--clinic') ? String(args[args.indexOf('--clinic') + 1] || '').toUpperCase() : null;
const platformMode = args.includes('--platform');
if (!username) { console.error('Cách dùng: node scripts/reset-password.js <ten_dang_nhap> [--clinic MÃ | --platform]'); process.exit(1); }
let pw; do pw = C.randomToken().replace(/[-_]/g, '').slice(0, 14); while (!/[a-z]/i.test(pw) || !/\d/.test(pw) || pw.length < 14);
const dataDir = process.env.DATA_DIR || path.join(__dirname, '..', 'data');

function resetIn(db, audit) {
  const u = db.get('SELECT id, active FROM users WHERE username = ?', username);
  if (!u) { console.error(`Không có tài khoản "${username}"`); process.exit(1); }
  db.tx(() => {
    db.run('UPDATE users SET password_hash = ?, must_change_password = 1, failed_logins = 0, locked_until = NULL, totp_enabled = 0, totp_secret = NULL, backup_codes = NULL, totp_last_step = NULL WHERE id = ?', C.hashPassword(pw), u.id);
    db.run('DELETE FROM sessions WHERE user_id = ?', u.id);
    db.run('INSERT INTO audit_log(action, entity, entity_id, detail) VALUES (?,?,?,?)', 'password_reset_cli', 'user', String(u.id), JSON.stringify({ username }));
  });
  audit?.();
  return u;
}

let u;
if (platformMode) {
  const { openPlatformDb } = require('../core/platform');
  const pdb = openPlatformDb(path.join(dataDir, 'platform.db'));
  u = pdb.get('SELECT id, active FROM platform_admins WHERE username = ?', username);
  if (!u) { console.error(`Không có admin hệ thống "${username}"`); process.exit(1); }
  pdb.run('UPDATE platform_admins SET password_hash = ?, must_change_password = 1, totp_enabled = 0, totp_secret_enc = NULL, backup_codes = NULL WHERE id = ?', C.hashPassword(pw), u.id);
  pdb.run('DELETE FROM platform_sessions WHERE admin_id = ?', u.id);
  pdb.run("INSERT INTO platform_audit(action, detail) VALUES ('password_reset_cli', ?)", JSON.stringify({ username }));
  pdb.raw.close();
} else if (clinic) {
  const { openPlatformDb } = require('../core/platform');
  const { openDb } = require('../core/db');
  const pdb = openPlatformDb(path.join(dataDir, 'platform.db'));
  const t = pdb.get('SELECT * FROM tenants WHERE code = ?', clinic);
  if (!t) { console.error(`Không có phòng khám "${clinic}"`); process.exit(1); }
  const key = C.unwrapKey(t.dek_wrapped);
  const db = openDb(path.resolve(dataDir, t.db_path), { crypto: C.forKey(key) });
  u = C.runWithKey(key, () => resetIn(db, () => pdb.run("INSERT INTO platform_audit(action, tenant_code, detail) VALUES ('tenant_password_reset_cli', ?, ?)", clinic, JSON.stringify({ username }))));
  db.raw.close(); pdb.raw.close();
} else {
  const { openDb } = require('../core/db');
  const db = openDb(process.env.DB_FILE || path.join(dataDir, 'clinic.db'));
  u = resetIn(db); db.raw.close();
}
console.log(`Mật khẩu tạm của ${username}: ${pw}`);
console.log('Đăng nhập bằng mật khẩu này rồi đổi ngay.' + (u.active ? '' : ' Lưu ý: tài khoản đang bị khóa.'));
