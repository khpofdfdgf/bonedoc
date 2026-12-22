'use strict';
// Nguồn tin đẩy của app Giao hàng (hợp đồng: docs/WAVE4_BRIEF.md 6.1, docs/WAVE5_BRIEF.md 6.2). Không giữ trạng thái trong tệp.
// Đơn mới giao cho tôi: nhân viên giao hàng theo assigned_to; đối tác vận chuyển theo carrier_partner_id -> các tài khoản logistics đang hoạt động
// của ĐÚNG đối tác đó (chỉ theo danh sách id cụ thể, không bao giờ theo vai trò). Chỉ SELECT id (không tên, địa chỉ, SĐT, cột mã hóa).
// Tin TRUNG TÍNH: không mã đơn, tên, địa chỉ, tiền thu hộ.
const ASSIGN_EVENTS = ['assign', 'reassign', 'redeliver'];

module.exports = [{
  key: 'gh_assigned',
  tables: ['delivery_events', 'deliveries', 'users'],
  every: 20,
  // Mốc: id lớn nhất của dòng thời gian đơn giao (bảng chỉ thêm, id tăng dần).
  start: (db) => db.get('SELECT COALESCE(MAX(id), 0) AS m FROM delivery_events').m,
  scan: (db, mark) => {
    const rows = db.all(`SELECT e.id, d.assigned_to, d.carrier_partner_id FROM delivery_events e JOIN deliveries d ON d.id = e.delivery_id
      WHERE e.id > ? AND e.event IN (${ASSIGN_EVENTS.map(() => '?').join(',')}) AND d.status = 'assigned' ORDER BY e.id LIMIT 200`, mark, ...ASSIGN_EVENTS);
    const now = new Date().toISOString();
    const byPartner = new Map();
    const partnerUsers = (pid) => {
      if (!byPartner.has(pid)) {
        byPartner.set(pid, db.all(`SELECT id FROM users WHERE kind = 'partner' AND active = 1 AND (expires_at IS NULL OR expires_at > ?)
          AND partner_type = 'logistics' AND partner_id = ?`, now, pid).map((u) => u.id));
      }
      return byPartner.get(pid);
    };
    return rows.map((r) => ({ id: r.id, users: r.carrier_partner_id != null ? partnerUsers(r.carrier_partner_id) : (r.assigned_to != null ? [r.assigned_to] : []) }));
  },
  kind: 'gh_assigned', quiet: 120, urgent: false,
  title: 'Có đơn giao mới',
  body: (n) => (n > 1 ? `Có ${n} đơn giao mới` : 'Có đơn giao mới'),
  ref: '#gh_list',
}];
