'use strict';
// Nguồn tin đẩy của app Tiếp tân (hợp đồng: docs/WAVE4_BRIEF.md mục 6.1). Không giữ trạng thái trong tệp này.
// Tin TRUNG TÍNH: không tên, mã, giờ hẹn hay lý do khám; chỉ nói có việc mới. Chỉ SELECT id và branch_id (không cột mã hóa, không tên).
const SELF = ['online', 'app', 'zalo'];

module.exports = [{
  key: 'tt_booking',                       // lịch hẹn mới tự đặt (online/app/Zalo) đang chờ xác nhận
  tables: ['appointments'],
  every: 30,
  start: (db) => db.get('SELECT COALESCE(MAX(id), 0) AS m FROM appointments').m,
  scan: (db, mark) => db.all(
    `SELECT id, branch_id FROM appointments WHERE id > ? AND status = 'pending' AND source IN (${SELF.map(() => '?').join(',')}) ORDER BY id LIMIT 200`,
    mark, ...SELF,
  ).map((r) => ({ id: r.id, roles: ['receptionist'], branch_id: r.branch_id ?? 1 })),
  kind: 'tt_booking',
  quiet: 300,
  title: 'Có lịch hẹn mới',
  body: (n) => (n > 1 ? `Có ${n} lịch hẹn mới chờ xác nhận` : 'Có lịch hẹn mới chờ xác nhận'),
  ref: '#tt_appts',
}];
