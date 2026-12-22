// Nguồn tin đẩy của app Ca chụp (đối tác CĐHA; hợp đồng: docs/WAVE4_BRIEF.md 6.1 + docs/WAVE5_BRIEF.md 6.2). CommonJS, KHÔNG giữ trạng thái trong tệp;
// db = ctx.db của từng phòng khám. Chỉ SELECT id/mã đối tác/mức ưu tiên và id người nhận (không tên, không mã ca, không cột mã hóa).
// Người nhận: mọi tài khoản đối tác CĐHA đang hoạt động của ĐÚNG partner_id (cả tiếp nhận và bác sĩ đọc phim), chỉ theo `users` (không theo vai trò).
// Ca Khẩn đi nguồn riêng cd_stat (urgent) vì cờ `urgent` là của cả nguồn, không theo từng tin; nguồn cd_new bỏ qua ca Khẩn (users rỗng, mốc vẫn tiến lên).

const partnerUsers = (db, partnerId, cache) => {
  if (!cache.has(partnerId)) {
    cache.set(partnerId, db.all("SELECT id FROM users WHERE kind = 'partner' AND active = 1 AND (expires_at IS NULL OR expires_at > ?) AND partner_type = 'imaging' AND partner_id = ? ORDER BY id",
      new Date().toISOString(), partnerId).map((u) => u.id));
  }
  return cache.get(partnerId);
};

const scanOrders = (stat) => (db, mark) => {
  const cache = new Map();
  return db.all("SELECT id, partner_id, priority FROM img_ext_orders WHERE id > ? AND status <> 'cancelled' ORDER BY id LIMIT 200", mark)
    .map((r) => ({ id: r.id, users: (r.priority === 'stat') === stat ? partnerUsers(db, r.partner_id, cache) : [] }));
};
const start = (db) => db.get('SELECT COALESCE(MAX(id), 0) AS m FROM img_ext_orders').m;

module.exports = [
  {
    key: 'cd_new',
    tables: ['img_ext_orders', 'users'],
    every: 30,
    start,
    scan: scanOrders(false),
    kind: 'cd_new', quiet: 300, urgent: false,
    title: 'Có ca chụp mới',
    body: (n) => (n > 1 ? `Có ${n} ca chụp mới` : 'Có ca chụp mới'),
    ref: '#cd_cases',
  },
  {
    key: 'cd_stat',
    tables: ['img_ext_orders', 'users'],
    every: 30,
    start,
    scan: scanOrders(true),
    kind: 'cd_stat', quiet: 60, urgent: true,
    title: 'Có ca chụp khẩn',
    body: (n) => (n > 1 ? `Có ${n} ca chụp khẩn` : 'Có ca chụp khẩn'),
    ref: '#cd_cases',
  },
];
