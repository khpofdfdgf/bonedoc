// Dùng chung cho các module phòng khám của app bệnh nhân (modules/pa_*.js). Không phải module (trình nạp chỉ đọc modules/*.js).
//
// Cài đặt của phòng khám cho app bệnh nhân: bảng settings, khóa 'patientapp.*'. Thiếu thì dùng DEFAULTS.
// Trang cài đặt (pa_settings) đọc/ghi các khóa này; module khác chỉ đọc qua setting(db, key).
const DEFAULTS = {
  'patientapp.enabled': '1',                 // phòng khám xuất hiện trên app, nhận đặt lịch và liên kết
  'patientapp.booking_enabled': '1',         // cho đặt lịch qua app
  'patientapp.booking_auto_confirm': '1',    // lịch đặt từ app (SĐT đã xác minh OTP) xác nhận ngay
  'patientapp.booking_days_ahead': '30',     // đặt trước tối đa N ngày
  'patientapp.booking_choose_doctor': '0',   // cho người bệnh chọn bác sĩ (app, trang đặt lịch web, Zalo). Tắt: phòng khám tự xếp bác sĩ còn trống
  'patientapp.results_policy': 'after_approval',   // after_approval: kết quả đã duyệt tự hiện | manual: nhân viên phát hành từng kết quả
  'patientapp.results_delay_hours': '0',     // hiện kết quả sau N giờ kể từ khi duyệt (để bác sĩ báo trực tiếp trước)
  'patientapp.critical_hold': '1',           // kết quả nguy kịch: giữ lại đến khi bác sĩ xác nhận đã báo bệnh nhân
  'patientapp.show_diagnosis': '1',          // hiện chẩn đoán trong lượt khám đã xong
  'patientapp.show_invoices': '1',           // hiện phiếu thu/hóa đơn
  'patientapp.share_enabled': '1',           // tham gia chia sẻ tóm tắt giữa các phòng khám (khi bệnh nhân đồng ý)
  'patientapp.show_prescriptions': '1',      // hiện đơn thuốc, thuốc đang dùng
  'patientapp.claim_days': '30',             // mã QR "nhận hồ sơ trên app" (phiếu, đơn thuốc) hết hạn sau N ngày
  'patientapp.claim_on_prescription': '1',   // in khối mã QR nhận hồ sơ trên đơn thuốc khi bệnh nhân chưa liên kết
};
const setting = (db, key) => db.get('SELECT value FROM settings WHERE key = ?', key)?.value ?? DEFAULTS[key];
const setSetting = (db, key, value) => {
  if (!(key in DEFAULTS)) throw new Error('Khóa cài đặt app bệnh nhân không hợp lệ: ' + key);
  db.run('INSERT INTO settings(key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', key, String(value));
};
const allSettings = (db) => Object.fromEntries(Object.keys(DEFAULTS).map(k => [k, setting(db, k)]));

// Hồ sơ chính của bệnh nhân (theo dõi gộp hồ sơ: merged_into). Đã xóa thì null.
function resolvePatient(db, id) {
  let p = db.get('SELECT * FROM patients WHERE id = ?', Number(id));
  for (let i = 0; p && p.merged_into && i < 10; i++) p = db.get('SELECT * FROM patients WHERE id = ?', p.merged_into);
  return p && !p.deleted_at ? p : null;
}
// Mọi id hồ sơ đã gộp vào hồ sơ chính (để lấy cả lượt khám cũ ghi theo hồ sơ phụ).
function patientIds(db, mainId) {
  const out = new Set([Number(mainId)]);
  for (let i = 0; i < 5; i++) {
    const more = db.all(`SELECT id FROM patients WHERE merged_into IN (${[...out].map(() => '?').join(',')})`, ...out).map(r => r.id).filter(x => !out.has(x));
    if (!more.length) break;
    more.forEach(x => out.add(x));
  }
  return [...out];
}
// Nhật ký của phòng khám cho thao tác qua app (bệnh nhân tự xem hồ sơ, đặt lịch...). detail nên có account_id.
const appAudit = (db, action, entity, entityId, detail) => db.run('INSERT INTO audit_log(username, action, entity, entity_id, detail) VALUES (?,?,?,?,?)',
  'patient_app', action, entity ?? null, entityId == null ? null : String(entityId), detail == null ? null : JSON.stringify(detail));
// Tên phòng khám để hiển thị.
const clinicName = (db, tenant) => tenant?.name || db.get("SELECT value FROM settings WHERE key IN ('clinic.name','clinic_name') ORDER BY key LIMIT 1")?.value || 'Phòng khám';

module.exports = { DEFAULTS, setting, setSetting, allSettings, resolvePatient, patientIds, appAudit, clinicName };
