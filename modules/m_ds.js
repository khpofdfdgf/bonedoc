// Module "App Dược sĩ trên điện thoại" (nhóm DS, Đợt 4): phần máy chủ bổ sung cho /m (app dược sĩ). Không menu (không có trang bản máy tính).
// Phát thuốc, FEFO, thuốc kiểm soát (2 người), đóng gói đơn giao dùng NGUYÊN các route của module pharmacy (/api/ph/...).
// Module này chỉ thêm: (1) bảng mã vạch hộp thuốc ph_drug_barcodes + tra mã, (2) hàng chờ phát có kèm 2 yếu tố nhận diện người bệnh,
// (3) nhật ký "đã quét kiểm" khi phát thuốc (ph_scan_checks). Xem docs/modules/m_ds.md.
const barcodes = require('./m_ds/barcodes');
const rx = require('./m_ds/rx');

module.exports = {
  name: 'm_ds',
  migrate(db) {
    db.exec(`
    -- Một mã -> một thuốc; nhiều mã -> một thuốc được (mỗi quy cách/nhà sản xuất một mã). gtin: GTIN-14 suy ra từ mã nếu hợp lệ (tra EAN-13 = GTIN-14 bỏ số 0 đầu).
    CREATE TABLE IF NOT EXISTS ph_drug_barcodes(
      id INTEGER PRIMARY KEY, code TEXT NOT NULL UNIQUE, gtin TEXT, drug_id INTEGER NOT NULL REFERENCES drugs(id),
      created_by INTEGER, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
    CREATE INDEX IF NOT EXISTS ix_ph_drug_barcodes_drug ON ph_drug_barcodes(drug_id);
    CREATE UNIQUE INDEX IF NOT EXISTS ux_ph_drug_barcodes_gtin ON ph_drug_barcodes(gtin) WHERE gtin IS NOT NULL;
    -- Bằng chứng đã quét kiểm hộp thuốc khi phát (thực hành tốt nhà thuốc). Chỉ thêm, không sửa. Không chứa tên người bệnh.
    CREATE TABLE IF NOT EXISTS ph_scan_checks(
      id INTEGER PRIMARY KEY, prescription_id INTEGER NOT NULL REFERENCES prescriptions(id), branch_id INTEGER NOT NULL,
      lines_total INTEGER NOT NULL, lines_ok INTEGER NOT NULL, mismatches INTEGER NOT NULL DEFAULT 0, detail TEXT,
      user_id INTEGER NOT NULL, at TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS ix_ph_scan_checks_rx ON ph_scan_checks(prescription_id, id);
    `);
  },
  routes(r, ctx) {
    barcodes.routes(r, ctx);
    rx.routes(r, ctx);
  },
};
