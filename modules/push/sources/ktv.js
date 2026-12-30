// Nguồn tin đẩy của app Kỹ thuật viên (hợp đồng: docs/WAVE4_BRIEF.md mục 6.1). Không giữ trạng thái trong tệp; chỉ SELECT id/chi nhánh (không tên, không cột mã hóa).
// Tin TRUNG TÍNH: không tên bệnh nhân, tên xét nghiệm, mã mẫu hay kết quả.
module.exports = [
  {
    // Chỉ định xét nghiệm/CĐHA mới, chưa tiếp nhận mẫu -> kỹ thuật viên của chi nhánh đó.
    key: 'ktv_new',
    tables: ['visit_services', 'services', 'visits', 'clinical_lab_orders', 'work_assignments'],
    every: 30,
    start: (db) => db.get('SELECT COALESCE(MAX(id), 0) AS m FROM visit_services').m,
    scan: (db, mark) => db.all(`SELECT vs.id, COALESCE(v.branch_id, 1) AS branch_id, wa.assignee_user_id
        FROM visit_services vs JOIN services s ON s.id = vs.service_id JOIN visits v ON v.id = vs.visit_id
        LEFT JOIN clinical_lab_orders l ON l.visit_service_id = vs.id
        LEFT JOIN work_assignments wa ON wa.visit_service_id = vs.id AND wa.status = 'active'
        WHERE vs.id > ? AND s.category IN ('lab', 'imaging') AND vs.status = 'ordered' AND l.id IS NULL
        ORDER BY vs.id LIMIT 200`, mark)
      // Có assignment active: chỉ gửi cho assignee; chưa có: giữ gửi toàn KTV chi nhánh.
      .map((r) => (r.assignee_user_id
        ? { id: r.id, users: [r.assignee_user_id], branch_id: r.branch_id }
        : { id: r.id, roles: ['technician'], branch_id: r.branch_id })),
    kind: 'ktv_new', quiet: 300, urgent: false,
    title: 'Có việc xét nghiệm mới',
    body: (n) => (n > 1 ? `Có ${n} việc chờ lấy mẫu` : 'Có việc chờ lấy mẫu'),
    ref: '#ktv_work',
  },
  {
    // Máy xét nghiệm (LIS) gửi giá trị nguy kịch, chờ người duyệt -> kỹ thuật viên của chi nhánh máy.
    key: 'ktv_lis',
    tables: ['adm_lis_alerts', 'adm_lis_devices'],
    every: 15,
    start: (db) => db.get('SELECT COALESCE(MAX(id), 0) AS m FROM adm_lis_alerts').m,
    scan: (db, mark) => db.all(`SELECT a.id, COALESCE(d.branch_id, 1) AS branch_id
        FROM adm_lis_alerts a LEFT JOIN adm_lis_devices d ON d.id = a.device_id
        WHERE a.id > ? AND a.kind = 'critical' AND a.ack_at IS NULL ORDER BY a.id LIMIT 200`, mark)
      .map((r) => ({ id: r.id, roles: ['technician'], branch_id: r.branch_id })),
    kind: 'ktv_lis', quiet: 60, urgent: true,
    title: 'Có kết quả máy cần duyệt',
    body: (n) => (n > 1 ? `Có ${n} kết quả từ máy cần xem ngay` : 'Có kết quả từ máy cần xem ngay'),
    ref: '#ktv_work',
  },
];
