// Nguồn tin đẩy MẪU, chỉ dùng trong kiểm thử của nhóm WP (không nằm trong modules/push/sources/ nên không chạy ở máy thật).
// Theo hợp đồng docs/WAVE4_BRIEF.md mục 6.1. Bảng wp_sample_events do bài kiểm thử tạo.
module.exports = [{
  key: 'wp_sample',
  tables: ['wp_sample_events'],
  every: 15,
  start: (db) => db.get('SELECT COALESCE(MAX(id), 0) AS m FROM wp_sample_events').m,
  scan: (db, mark) => db.all('SELECT id, user_id, role, branch_id, except_id FROM wp_sample_events WHERE id > ? ORDER BY id LIMIT 200', mark)
    .map((r) => ({ id: r.id, users: r.user_id ? [r.user_id] : [], roles: r.role ? [r.role] : undefined, branch_id: r.branch_id ?? undefined, except: r.except_id ? [r.except_id] : [] })),
  kind: 'sample', quiet: 60, urgent: true,
  title: 'Có việc mới',
  body: (n) => (n > 1 ? `Có ${n} việc cần xem` : 'Có việc cần xem'),
  ref: '#me',
}];
