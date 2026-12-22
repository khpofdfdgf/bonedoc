// Nguồn tin đẩy của app Mua thuốc (hợp đồng: docs/WAVE4_BRIEF.md mục 6.1, docs/WAVE5_BRIEF.md mục 6.2).
// Người nhận: tài khoản đối tác loại buyer của ĐÚNG partner_id của đơn, theo danh sách người nhận cụ thể (users), không bao giờ theo vai trò.
// Tin TRUNG TÍNH: không có mã đơn, tên thuốc, số tiền. Không giữ trạng thái; chỉ SELECT id/partner_id (không tên, không cột mã hóa).

// Tài khoản buyer đang hoạt động của một đối tác (mục 6.2). Bộ nhớ đệm chỉ sống trong một lần quét.
const buyers = (db, partnerId, now = new Date().toISOString()) => db.all(
  "SELECT id FROM users WHERE kind = 'partner' AND active = 1 AND (expires_at IS NULL OR expires_at > ?) AND partner_type = 'buyer' AND partner_id = ?",
  now, partnerId).map((u) => u.id);

const usersOf = (db, rows) => {
  const cache = new Map();
  return rows.map((r) => {
    if (!cache.has(r.partner_id)) cache.set(r.partner_id, buyers(db, r.partner_id));
    return { id: r.id, users: cache.get(r.partner_id), except: r.actor_id ? [r.actor_id] : [] };
  }).filter((x) => x.users.length);
};

module.exports = [
  {
    // Phòng khám duyệt / từ chối / hủy / đóng gói (xuất kho) đơn của đối tác. Mốc: audit_log.id (bảng chỉ thêm, id tăng) lọc đúng entity + action.
    // Đối tác tự hủy đơn của mình (cổng đối tác ghi cùng action 'cancel') thì không báo lại chính người đó (except).
    key: 'mt_status',
    tables: ['audit_log', 'ph_b2b_orders', 'users'],
    every: 20,
    start: (db) => db.get('SELECT COALESCE(MAX(id), 0) AS m FROM audit_log').m,
    scan: (db, mark) => usersOf(db, db.all(`SELECT a.id, o.partner_id, a.user_id AS actor_id FROM audit_log a JOIN ph_b2b_orders o ON o.id = CAST(a.entity_id AS INTEGER)
      WHERE a.id > ? AND a.entity = 'ph_b2b_order' AND a.action IN ('approve','reject','cancel','pack') ORDER BY a.id LIMIT 200`, mark)),
    kind: 'mt_status', quiet: 120, urgent: false,
    title: 'Đơn hàng có cập nhật',
    body: (n) => (n > 1 ? `Có ${n} cập nhật về đơn hàng` : 'Có cập nhật về đơn hàng'),
    ref: '#mt_orders',
  },
  {
    // Giao hàng của đơn đối tác đổi trạng thái (đang giao, đã giao, giao không thành công, hoàn). Mốc: delivery_events.id (chỉ thêm, id tăng).
    key: 'mt_delivery',
    tables: ['delivery_events', 'deliveries', 'ph_b2b_orders', 'users'],
    every: 20,
    start: (db) => db.get('SELECT COALESCE(MAX(id), 0) AS m FROM delivery_events').m,
    scan: (db, mark) => usersOf(db, db.all(`SELECT e.id, o.partner_id FROM delivery_events e JOIN deliveries d ON d.id = e.delivery_id JOIN ph_b2b_orders o ON o.delivery_id = d.id
      WHERE e.id > ? AND d.source_type = 'partner_order' AND e.to_status IN ('in_transit','delivered','failed','returned') ORDER BY e.id LIMIT 200`, mark)),
    kind: 'mt_status', quiet: 120, urgent: false,
    title: 'Đơn hàng có cập nhật',
    body: (n) => (n > 1 ? `Có ${n} cập nhật về đơn hàng` : 'Có cập nhật về đơn hàng'),
    ref: '#mt_orders',
  },
];
