// Module phòng khám "Hồ sơ & kết quả trên app bệnh nhân" (xem docs/modules/pa_records.md). Bảng riêng tiền tố pa_.
// Dịch vụ ctx.services.pa_records do nền tảng (platform/modules/patient_records.js) gọi qua pctx.patient.callTenant.
const routes = require('./pa_records/routes');

module.exports = {
  name: 'pa_records',
  feature: 'patient_app',
  migrate(db) {
    db.exec(`
    -- Phát hành kết quả cho bệnh nhân. status: auto (chưa ai thao tác, chỉ lưu mốc đã báo) | published (nhân viên phát hành)
    -- | held (đang giữ) | released (bác sĩ đã báo bệnh nhân, cho hiện). Mỗi kết quả (kind, ref_id) tối đa một dòng.
    -- kind: lab | imaging (ref_id = visit_services.id) | ext_lab (ph_lab_orders.id) | ext_imaging (ca CĐHA đối tác).
    CREATE TABLE IF NOT EXISTS pa_publications(
      id INTEGER PRIMARY KEY, kind TEXT NOT NULL, ref_id INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'auto' CHECK (status IN ('auto','published','held','released')),
      by_user INTEGER, by_name TEXT, at TEXT, reason TEXT, notified_at TEXT,
      UNIQUE(kind, ref_id));
    `);
  },
  routes(r, ctx) { routes(r, ctx); },
  menu: [
    { key: 'pa_results', label: 'Kết quả trên app bệnh nhân', roles: ['doctor', 'technician', 'manager'], icon: 'file-medical', group: 'clinical', order: 90 },
    { key: 'pa_settings', label: 'Cài đặt app bệnh nhân', roles: ['admin', 'manager'], icon: 'settings', group: 'admin', order: 90 },
  ],
};
