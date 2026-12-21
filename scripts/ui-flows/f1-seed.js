// Dữ liệu riêng cho kịch bản f1: một đơn giao thuốc thu hộ (COD) đã giao + phiếu nộp tiền chờ thu ngân nhận.
// Không có API tạo "đơn giao đã giao xong" gọn, nên ghi thẳng vào CSDL của máy chủ tạm (chỉ trong thư mục --out).
//   node scripts/ui-check.js --build --pages fin_billing,fin_services,fin_cashbook,fin_cod,fin_dashboard --users none \
//     --seed scripts/ui-flows/f1-seed.js --flow scripts/ui-flows/f1.js --out "$env:KIROCREW_SCRATCH\react-f1\flow"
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

module.exports = async ({ login, log }) => {
  const i = process.argv.indexOf('--out');
  if (i < 0) throw new Error('f1-seed cần --out để tìm CSDL của máy chủ tạm');
  const file = findDb(path.join(path.resolve(process.argv[i + 1]), 'data', 'tenants'));
  if (!file) throw new Error('không thấy clinic.db của máy chủ tạm');
  const ship = (await (await login('giaohang_kv1')).get('/api/me')).data.user;
  const db = new DatabaseSync(file);
  db.exec('PRAGMA busy_timeout = 5000');
  // Trigger của CSDL gọi enc_field/ph_hash (cần khóa của máy chủ). Máy chủ đọc được chuỗi chưa mã hóa (decField), nên dùng bản giả ở đây.
  db.function('enc_field', (v) => v);
  db.function('ph_hash', (v) => null);
  const d = db.prepare('INSERT INTO deliveries(code, source_type, recipient_name, cod_amount, status, assigned_to, branch_id) VALUES (?,?,?,?,?,?,?)')
    .run('GH-F1', 'prescription', 'Người nhận F1', 300000, 'delivered', ship.id, 1).lastInsertRowid;
  db.prepare("INSERT INTO cod_handovers(code, branch_id, shipper_id, amount, delivery_ids, status) VALUES (?,?,?,?,?, 'submitted')")
    .run('NT-F1', 1, ship.id, 300000, JSON.stringify([Number(d)]));
  db.close();
  log('  (f1-seed) đã tạo phiếu nộp thu hộ NT-F1 (300.000 ₫)');
};
