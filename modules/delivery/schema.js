// Bảng riêng của module Giao thuốc (tiền tố delivery_). Bảng dùng chung deliveries, cod_handovers do lõi tạo.
// delivery_proofs.photo, signature được lõi tự mã hóa (core/db.js ENCRYPTED) sau khi mọi module đã migrate.
function migrate(db) {
  db.exec(`
  -- Dòng thời gian của đơn giao: chỉ thêm, không sửa, không xóa.
  CREATE TABLE IF NOT EXISTS delivery_events(
    id INTEGER PRIMARY KEY, delivery_id INTEGER NOT NULL REFERENCES deliveries(id),
    event TEXT NOT NULL, from_status TEXT, to_status TEXT, user_id INTEGER, actor TEXT, detail TEXT,
    lat REAL, lng REAL, at TEXT NOT NULL);
  CREATE INDEX IF NOT EXISTS ix_delivery_events_d ON delivery_events(delivery_id, id);
  CREATE TRIGGER IF NOT EXISTS delivery_events_no_update BEFORE UPDATE ON delivery_events BEGIN SELECT RAISE(ABORT, 'delivery_events is append-only'); END;
  CREATE TRIGGER IF NOT EXISTS delivery_events_no_delete BEFORE DELETE ON delivery_events BEGIN SELECT RAISE(ABORT, 'delivery_events is append-only'); END;

  -- Bằng chứng giao / giao thất bại. photo: data URL JPEG đã thu nhỏ (<= 1 MB); signature: data URL chữ ký.
  -- Hết thời hạn lưu (legal delivery.photo_retention_days) thì photo, signature bị xóa, dòng giữ lại (purged_at).
  CREATE TABLE IF NOT EXISTS delivery_proofs(
    id INTEGER PRIMARY KEY, delivery_id INTEGER NOT NULL REFERENCES deliveries(id),
    kind TEXT NOT NULL CHECK (kind IN ('delivered','failed')),
    photo TEXT, signature TEXT, recipient_name TEXT, relation TEXT, lat REAL, lng REAL,
    otp_ok INTEGER, reason TEXT, note TEXT, by_user INTEGER REFERENCES users(id),
    at TEXT NOT NULL, purged_at TEXT,
    legal_hold INTEGER NOT NULL DEFAULT 0, hold_reason TEXT);   -- giữ do khiếu nại: không tự xóa ảnh
  CREATE INDEX IF NOT EXISTS ix_delivery_proofs_d ON delivery_proofs(delivery_id);
  CREATE INDEX IF NOT EXISTS ix_delivery_proofs_at ON delivery_proofs(at);

  -- Mã nhận hàng: số lần nhập sai, số lần gửi, hạn dùng. Chỉ lưu băm của mã (deliveries.otp_hash), không lưu mã.
  CREATE TABLE IF NOT EXISTS delivery_otp(
    delivery_id INTEGER PRIMARY KEY REFERENCES deliveries(id),
    wrong INTEGER NOT NULL DEFAULT 0, sends INTEGER NOT NULL DEFAULT 0,
    channel TEXT, to_masked TEXT, issued_at TEXT, expires_at TEXT);

  -- Tiền thu hộ đã thu khi giao thành công. Nộp (cod_handovers) tra theo delivery_ids của phiếu còn hiệu lực.
  CREATE TABLE IF NOT EXISTS delivery_cod(
    delivery_id INTEGER PRIMARY KEY REFERENCES deliveries(id),
    collector_id INTEGER NOT NULL REFERENCES users(id), amount INTEGER NOT NULL, collected_at TEXT NOT NULL);
  CREATE INDEX IF NOT EXISTS ix_delivery_cod_c ON delivery_cod(collector_id, collected_at);

  -- Bảng phí giao: theo khu vực (region_id) hoặc khoảng cách (km_from <= km < km_to, km_to rỗng = không giới hạn).
  CREATE TABLE IF NOT EXISTS delivery_fees(
    id INTEGER PRIMARY KEY, kind TEXT NOT NULL CHECK (kind IN ('region','distance')),
    region_id INTEGER REFERENCES regions(id), km_from REAL, km_to REAL, fee INTEGER NOT NULL CHECK (fee >= 0),
    note TEXT, active INTEGER NOT NULL DEFAULT 1, created_by INTEGER, created_at TEXT, updated_at TEXT);

  CREATE TABLE IF NOT EXISTS delivery_config(
    key TEXT PRIMARY KEY, value TEXT, updated_by INTEGER, updated_at TEXT);
  `);
  // Ghi chú ngắn dành cho người giao (đơn thuốc): thay cho ghi chú tự do deliveries.note, vốn không tới người giao.
  // Mã nhận hàng: wrong_total = số lần nhập sai cả lượt giao (gửi lại mã không xóa, chỉ nhận hàng mới / giao lại mới xóa); last_send_at = lần gửi mã thành công gần nhất.
  if (!db.hasColumn('delivery_otp', 'wrong_total')) db.exec('ALTER TABLE delivery_otp ADD COLUMN wrong_total INTEGER NOT NULL DEFAULT 0');
  if (!db.hasColumn('delivery_otp', 'last_send_at')) db.exec('ALTER TABLE delivery_otp ADD COLUMN last_send_at TEXT');
  if (!db.hasColumn('deliveries', 'courier_note')) db.exec('ALTER TABLE deliveries ADD COLUMN courier_note TEXT');
  // GT-25 chuỗi lạnh: nhiệt độ (°C, một chữ số thập phân) lúc nhận / lúc giao, lý do khi ngoài 2-8 °C. Cột mới, đơn cũ để trống.
  for (const [col, type] of [['temp_pickup', 'REAL'], ['temp_pickup_reason', 'TEXT'], ['temp_deliver', 'REAL'], ['temp_deliver_reason', 'TEXT']]) {
    if (!db.hasColumn('deliveries', col)) db.exec(`ALTER TABLE deliveries ADD COLUMN ${col} ${type}`);
  }
  // Chống bấm trùng ở app người giao: cùng (người dùng, client_ref) trả lại kết quả cũ; khác nội dung thì 409. Chỉ lưu kết quả thành công.
  db.exec(`
  CREATE TABLE IF NOT EXISTS delivery_client_refs(
    user_id INTEGER NOT NULL, client_ref TEXT NOT NULL, action TEXT NOT NULL, delivery_id INTEGER NOT NULL,
    body_hash TEXT NOT NULL, response TEXT NOT NULL, at TEXT NOT NULL, PRIMARY KEY(user_id, client_ref));
  CREATE INDEX IF NOT EXISTS ix_delivery_client_refs_at ON delivery_client_refs(at);`);
}
module.exports = { migrate };
