// Dữ liệu riêng cho kịch bản mgh.js (app Giao hàng): ghi thẳng vào CSDL của máy chủ tạm (chỉ trong thư mục --out), rồi điều phối (duocsi_kv1) gán bằng API.
//  - đơn A: gán giaohang_kv1, giữ lạnh, có mã niêm phong (quét bằng camera giả: mã QR), thu hộ 250.000, hẹn 09:30
//  - đơn B: gán giaohang_kv1, đơn thuốc có ghi chú chứa tên thuốc (app không được hiện), không thu tiền, không hẹn giờ
//  - đơn C: gán đối tác vận chuyển DT-GHN (doitac_vanchuyen), thu hộ 100.000, không niêm phong
//  - đơn D: của đối tác khác (đã ở trạng thái đã gán): doitac_vanchuyen và giaohang_kv1 không được thấy
// Kết quả cho kịch bản nằm ở global.__gh. Trả { camera } để Chrome có camera giả đọc mã niêm phong của đơn A.
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const CAM = require('./_lib/camera');

module.exports = async ({ log, login }) => {
  const i = process.argv.indexOf('--out');
  if (i < 0) throw new Error('mgh-seed cần --out để tìm CSDL của máy chủ tạm');
  const file = path.join(path.resolve(process.argv[i + 1]), 'data', 'tenants', 'PK001', 'clinic.db');
  if (!fs.existsSync(file)) throw new Error('không thấy ' + file);
  const db = new DatabaseSync(file);
  db.exec('PRAGMA busy_timeout = 5000');
  // hàm của máy chủ dùng trong trigger mã hóa; dữ liệu ghi ở đây là bản rõ (máy chủ đọc được: chỉ giải mã giá trị có tiền tố enc1:)
  db.function('enc_field', (v) => v);
  db.function('ph_hash', (v) => v);
  const one = (sql, ...a) => db.prepare(sql).get(...a);
  const run = (sql, ...a) => Number(db.prepare(sql).run(...a).lastInsertRowid);
  const ship = one("SELECT id, branch_id FROM users WHERE username = 'giaohang_kv1'");
  const vc = one("SELECT id, partner_id FROM users WHERE username = 'doitac_vanchuyen'");
  const ds = one("SELECT id, branch_id FROM users WHERE username = 'duocsi_kv1'");
  if (!ship || !vc || !ds || vc.partner_id == null) throw new Error('thiếu tài khoản mẫu giaohang_kv1/doitac_vanchuyen/duocsi_kv1');
  const br = ds.branch_id || 1;
  const day = new Date().toLocaleDateString('sv-SE');
  const mk = (code, o) => run(`INSERT INTO deliveries(code, branch_id, source_type, recipient_name, recipient_phone, address, note, cod_amount, fee, status, requires_cold, seal_code, created_by, updated_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, code, br, o.source ?? 'other', o.name, o.phone, o.address, o.note ?? null, o.cod ?? 0, 15000, o.status ?? 'packed', o.cold ? 1 : 0, o.seal ?? null, ds.id, new Date().toISOString());
  const A = { code: 'GH5-A001', name: 'Trần Thị Thu', seal: 'NP-GH0001' };
  const B = { code: 'GH5-B002', name: 'Lê Văn Bình' };
  const C = { code: 'GH5-C003', name: 'Phạm Văn Đối Tác' };
  const D = { code: 'GH5-D004', name: 'Hoàng Khác Đối Tác' };
  A.id = mk(A.code, { name: A.name, phone: '0912345678', address: '12 Lê Lợi, Phường Bến Nghé, Quận 1', cod: 250000, cold: true, seal: A.seal });
  B.id = mk(B.code, { name: B.name, phone: '0987654321', address: '45 Nguyễn Huệ, Quận 1', source: 'prescription', note: 'Amoxicillin 500mg - viêm phổi' });
  C.id = mk(C.code, { name: C.name, phone: '0909111222', address: '8 Hai Bà Trưng, Quận 3', cod: 100000, source: 'partner_order', note: 'Đơn đối tác DH-C' });
  D.id = mk(D.code, { name: D.name, phone: '0909333444', address: '99 Võ Văn Tần, Quận 3', status: 'assigned' });
  run("UPDATE deliveries SET carrier_partner_id = ? WHERE id = ?", vc.partner_id + 1000, D.id);
  db.close();

  const disp = await login('duocsi_kv1');
  const must = (r, what) => { if (r.status !== 200) throw new Error(`${what}: ${r.status} ${JSON.stringify(r.data)}`); return r.data; };
  must(await disp.post(`/api/delivery/${A.id}/assign`, { user_id: ship.id, scheduled_at: `${day}T09:30` }), 'gán đơn A');
  must(await disp.post(`/api/delivery/${B.id}/assign`, { user_id: ship.id }), 'gán đơn B');
  must(await disp.post(`/api/delivery/${C.id}/assign`, { carrier_partner_id: vc.partner_id }), 'gán đơn C');
  global.__gh = { A, B, C, D, partnerId: vc.partner_id, drug: 'Amoxicillin' };
  log(`  (mgh-seed) đơn A/B/C/D = ${A.id}/${B.id}/${C.id}/${D.id}, đối tác #${vc.partner_id}`);
  return { camera: CAM.qrVideo(CAM.outFile('cam-seal.y4m'), A.seal) };
};
