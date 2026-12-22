// Nguồn tin đẩy của app Đọc phim (hợp đồng docs/WAVE4_BRIEF.md 6.1 + docs/WAVE5_BRIEF.md 6.2). CommonJS, KHÔNG giữ trạng thái; db = ctx.db của từng phòng khám.
// Tin trung tính: không tên/mã bệnh nhân, không loại chụp. Đối tác chỉ nhận qua users: [id] (không bao giờ theo vai trò).
// Chỉ SELECT id người nhận / id dòng; không đọc cột mã hóa.

const PARTNER_USERS = `SELECT id FROM users WHERE kind = 'partner' AND active = 1 AND (expires_at IS NULL OR expires_at > ?)
  AND partner_type = 'imaging' AND partner_id = ?`;
const doctors = (db, partnerId) => db.all(PARTNER_USERS + " AND COALESCE(partner_role, 'staff') = 'doctor'", new Date().toISOString(), partnerId).map((u) => u.id);
const everyone = (db, partnerId) => db.all(PARTNER_USERS, new Date().toISOString(), partnerId).map((u) => u.id);

// Ảnh sẵn sàng mới (img_ext_files.id, chỉ tệp dicom/image của ca còn mở). Tệp đang tải (id nhỏ hơn) chặn mốc tối đa 15 phút để không bỏ sót khi hoàn tất.
// Mỗi ca chỉ báo ở tệp sẵn sàng đầu tiên (không báo mỗi tệp DICOM). Ca Khẩn đi nguồn riêng dp_ready_stat (urgent), ca còn lại dp_ready.
function scanReady(db, mark, stat) {
  const rows = db.all(`SELECT f.id, f.status, f.created_at, f.kind, o.partner_id, o.priority, o.status AS ost,
      (f.created_at < strftime('%Y-%m-%d %H:%M:%S', 'now', '-15 minutes')) AS stale,
      EXISTS (SELECT 1 FROM img_ext_files g WHERE g.order_id = f.order_id AND g.id < f.id AND g.kind IN ('dicom', 'image') AND g.status = 'ready' AND g.deleted_at IS NULL) AS has_earlier
    FROM img_ext_files f JOIN img_ext_orders o ON o.id = f.order_id WHERE f.id > ? ORDER BY f.id LIMIT 200`, mark);
  const out = [];
  for (const r of rows) {
    if (r.status === 'uploading' && !r.stale) break;   // chưa xong: giữ mốc lại, quét lại lần sau
    const ok = r.status === 'ready' && (r.kind === 'dicom' || r.kind === 'image') && ['sent', 'scheduled', 'in_progress'].includes(r.ost) && !r.has_earlier && (r.priority === 'stat') === stat;
    out.push({ id: r.id, users: ok ? doctors(db, r.partner_id) : [] });
  }
  return out;
}
function scanReturned(db, mark, forDoctors) {
  return db.all('SELECT r.id, o.partner_id FROM img_ext_returns r JOIN img_ext_orders o ON o.id = r.order_id WHERE r.id > ? ORDER BY r.id LIMIT 200', mark)
    .map((r) => ({ id: r.id, users: everyone(db, r.partner_id).filter((id) => doctors(db, r.partner_id).includes(id) === forDoctors) }));
}
const startFiles = (db) => db.get('SELECT COALESCE(MAX(id), 0) AS m FROM img_ext_files').m;

module.exports = [
  {
    key: 'dp_ready',
    tables: ['img_ext_files', 'img_ext_orders', 'users'],
    every: 30,
    start: startFiles,
    scan: (db, mark) => scanReady(db, mark, false),
    kind: 'dp_ready',
    quiet: 300,
    urgent: false,
    title: 'Có ca chờ đọc',
    body: (n) => (n > 1 ? `Có ${n} ca chờ đọc` : 'Có ca chờ đọc'),
    ref: '#dp_work',
  },
  {
    key: 'dp_ready_stat',
    tables: ['img_ext_files', 'img_ext_orders', 'users'],
    every: 15,
    start: startFiles,
    scan: (db, mark) => scanReady(db, mark, true),
    kind: 'dp_ready_stat',
    quiet: 60,
    urgent: true,
    title: 'Có ca khẩn chờ đọc',
    body: (n) => (n > 1 ? `Có ${n} ca khẩn chờ đọc` : 'Có ca khẩn chờ đọc'),
    ref: '#dp_work',
  },
  {
    // Phòng khám trả ca về sửa (img_ext_returns.id) -> mọi tài khoản đang hoạt động của đúng đối tác đó:
    // bác sĩ đọc phim mở app Đọc phim (dp_returned), tiếp nhận/KTV mở app Ca chụp (dp_returned_staff, cùng nội dung).
    key: 'dp_returned',
    tables: ['img_ext_returns', 'img_ext_orders', 'users'],
    every: 30,
    start: (db) => db.get('SELECT COALESCE(MAX(id), 0) AS m FROM img_ext_returns').m,
    scan: (db, mark) => scanReturned(db, mark, true),
    kind: 'dp_returned',
    quiet: 60,
    urgent: false,
    title: 'Có ca cần sửa kết quả',
    body: (n) => (n > 1 ? `Có ${n} ca cần sửa kết quả` : 'Có ca cần sửa kết quả'),
    ref: '#dp_work',
  },
  {
    key: 'dp_returned_staff',
    tables: ['img_ext_returns', 'img_ext_orders', 'users'],
    every: 30,
    start: (db) => db.get('SELECT COALESCE(MAX(id), 0) AS m FROM img_ext_returns').m,
    scan: (db, mark) => scanReturned(db, mark, false),
    kind: 'dp_returned_staff',
    quiet: 60,
    urgent: false,
    title: 'Có ca cần sửa kết quả',
    body: (n) => (n > 1 ? `Có ${n} ca cần sửa kết quả` : 'Có ca cần sửa kết quả'),
    ref: '#cd_cases',
  },
];