// Bảng của module pa_share ở CSDL phòng khám (bên XEM). Dữ liệu nhập từ phòng khám khác nằm riêng ở đây,
// để không bao giờ chia tiếp (không bắc cầu). Cột sức khỏe được mã hóa ở lớp ứng dụng (encField, đọc tự giải mã).
exports.migrate = (db) => {
  db.exec(`
  -- Thuốc đang dùng nhập từ phòng khám khác (bác sĩ chọn "Nhập vào bệnh án"): dùng để cảnh báo tương tác khi kê đơn.
  CREATE TABLE IF NOT EXISTS pa_external_meds(
    id INTEGER PRIMARY KEY, patient_id INTEGER NOT NULL, source_tenant TEXT NOT NULL, source_name TEXT,
    name TEXT NOT NULL, active_ingredient TEXT, dose TEXT, frequency TEXT,    -- name, active_ingredient, dose, frequency: mã hóa cột
    since TEXT, until TEXT,                                                    -- ngày bắt đầu, ngày dự kiến hết thuốc (YYYY-MM-DD)
    status TEXT NOT NULL DEFAULT 'active',                                     -- active | stopped
    as_of TEXT, visit_id INTEGER, imported_at TEXT, imported_by INTEGER, imported_by_name TEXT,
    stopped_at TEXT, stopped_by INTEGER, stop_reason TEXT);
  CREATE INDEX IF NOT EXISTS ix_pa_extmeds_pt ON pa_external_meds(patient_id, status);
  CREATE TABLE IF NOT EXISTS pa_external_conditions(
    id INTEGER PRIMARY KEY, patient_id INTEGER NOT NULL, source_tenant TEXT NOT NULL, source_name TEXT,
    icd TEXT, name TEXT NOT NULL,                                              -- name: mã hóa cột
    status TEXT NOT NULL DEFAULT 'active', as_of TEXT, visit_id INTEGER, imported_at TEXT, imported_by INTEGER, imported_by_name TEXT);
  CREATE INDEX IF NOT EXISTS ix_pa_extcond_pt ON pa_external_conditions(patient_id, status);
  `);
};
