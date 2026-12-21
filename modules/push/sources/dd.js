// Nguồn tin đẩy của app Điều dưỡng (hợp đồng WAVE4_BRIEF 6.1). Không giữ trạng thái; chỉ SELECT id/chi nhánh (không tên, không cột mã hóa).
// dd_waiting: có bệnh nhân mới đăng ký khám (chờ đo sinh hiệu) -> mọi điều dưỡng của chi nhánh đó. Tin trung tính, không tên/mã.
module.exports = [{
  key: 'dd_waiting',
  tables: ['visits'],
  every: 15,
  start: (db) => db.get('SELECT COALESCE(MAX(id), 0) AS m FROM visits').m,
  scan: (db, mark) => db.all("SELECT id, branch_id FROM visits WHERE id > ? AND status = 'waiting' ORDER BY id LIMIT 200", mark)
    .map((r) => ({ id: r.id, roles: ['nurse'], branch_id: r.branch_id ?? 1 })),
  kind: 'dd_waiting',
  quiet: 300,
  urgent: false,
  title: 'Có bệnh nhân chờ',
  body: (n) => (n > 1 ? `Có ${n} bệnh nhân mới chờ đo sinh hiệu` : 'Có bệnh nhân mới chờ đo sinh hiệu'),
  ref: '#dd_queue',
}];
