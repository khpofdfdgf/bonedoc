// Nguồn tin đẩy của app Quản lý (hợp đồng WAVE4_BRIEF 6.1). Không giữ trạng thái; chỉ SELECT id/chi nhánh/người lập (không tên, không cột mã hóa).
// Tin trung tính: "Có việc chờ duyệt" / "Có cảnh báo cần xử lý", không nêu loại việc, tên nhân viên, bệnh nhân hay số tiền.
//  - ql_approvals_<loại>: việc chờ duyệt mới -> quản lý của chi nhánh (không gồm người lập việc: route gốc cấm tự duyệt). Mỗi loại một nguồn
//    (bảng khác nhau, mốc id riêng, bảng chưa có thì bỏ qua đúng loại đó); cùng kind 'ql_approvals' nên bộ quét gộp 1 tin / người / 30 phút.
//    Người nhận chỉ là vai trò manager (app Quản lý chỉ mở cho owner/admin/manager, danh sách chi tiết trong app còn lọc lại theo quyền thật của từng người).
//  - ql_critical_unacked: kết quả nguy kịch chưa ai xác nhận quá 30 phút -> quản lý (tùy chọn, khẩn).
// Không có nguồn cho kiểm kê (chỉ duyệt được khi đã đếm xong, không có mốc id để bắt) và cho cảnh báo tồn kho/chứng chỉ (tính theo ngày, không có id tăng dần).
const mk = ({ name, tables, main, sql, area = 'patients' }) => ({
  key: `ql_approvals_${name}`,
  tables,
  area,
  every: 30,
  start: (db) => db.get(`SELECT COALESCE(MAX(id), 0) AS m FROM ${main}`).m,
  scan: (db, mark) => db.all(sql, mark).map((r) => ({ id: r.id, roles: ['manager'], branch_id: r.branch_id ?? 1, except: r.actor ? [r.actor] : [] })),
  kind: 'ql_approvals',
  quiet: 1800,
  urgent: false,
  title: 'Có việc chờ duyệt',
  body: (n) => (n > 1 ? `Có ${n} việc chờ duyệt` : 'Có việc chờ duyệt'),
  ref: '#ql_approvals',
});

const L = 'ORDER BY 1 LIMIT 200';
module.exports = [
  mk({ name: 'leave', area: 'staff', tables: ['hr_leaves', 'hr_employees'], main: 'hr_leaves',
    sql: `SELECT l.id, e.branch_id, e.user_id AS actor FROM hr_leaves l JOIN hr_employees e ON e.id = l.employee_id WHERE l.id > ? AND l.status = 'pending' ${L}` }),
  mk({ name: 'overtime', area: 'staff', tables: ['hr_overtime', 'hr_employees'], main: 'hr_overtime',
    sql: `SELECT o.id, e.branch_id, e.user_id AS actor FROM hr_overtime o JOIN hr_employees e ON e.id = o.employee_id WHERE o.id > ? AND o.status = 'pending' ${L}` }),
  mk({ name: 'adjustment', area: 'staff', tables: ['hr_adjustments', 'hr_employees'], main: 'hr_adjustments',
    sql: `SELECT a.id, e.branch_id, a.created_by AS actor FROM hr_adjustments a JOIN hr_employees e ON e.id = a.employee_id WHERE a.id > ? AND a.status = 'pending' ${L}` }),
  mk({ name: 'advance', area: 'staff', tables: ['hr_advances', 'hr_employees'], main: 'hr_advances',
    sql: `SELECT a.id, e.branch_id, a.requested_by AS actor FROM hr_advances a JOIN hr_employees e ON e.id = a.employee_id WHERE a.id > ? AND a.status = 'pending' ${L}` }),
  mk({ name: 'profile', area: 'staff', tables: ['hr_profile_changes', 'hr_employees'], main: 'hr_profile_changes',
    sql: `SELECT p.id, e.branch_id, e.user_id AS actor FROM hr_profile_changes p JOIN hr_employees e ON e.id = p.employee_id WHERE p.id > ? AND p.status = 'pending' ${L}` }),
  mk({ name: 'swap', area: 'staff', tables: ['hr_shift_swaps', 'hr_employees'], main: 'hr_shift_swaps',
    sql: `SELECT w.id, e.branch_id FROM hr_shift_swaps w JOIN hr_employees e ON e.id = w.from_employee_id WHERE w.id > ? AND w.status = 'pending' ${L}` }),
  mk({ name: 'device', area: 'staff', tables: ['hr_trusted_devices', 'hr_employees'], main: 'hr_trusted_devices',
    sql: `SELECT t.id, e.branch_id FROM hr_trusted_devices t JOIN hr_employees e ON e.id = t.employee_id WHERE t.id > ? AND t.status = 'pending' ${L}` }),
  mk({ name: 'ph_adjust', area: 'pharmacy', tables: ['ph_adjustment_requests'], main: 'ph_adjustment_requests',
    sql: `SELECT id, branch_id, created_by AS actor FROM ph_adjustment_requests WHERE id > ? AND status = 'pending' ${L}` }),
  mk({ name: 'ph_destruction', area: 'pharmacy', tables: ['ph_destructions'], main: 'ph_destructions',
    sql: `SELECT id, branch_id, created_by AS actor FROM ph_destructions WHERE id > ? AND status = 'pending' ${L}` }),
  mk({ name: 'ph_po', area: 'pharmacy', tables: ['ph_po'], main: 'ph_po',
    sql: `SELECT id, branch_id, created_by AS actor FROM ph_po WHERE id > ? AND status = 'pending' ${L}` }),
  mk({ name: 'ph_return', area: 'pharmacy', tables: ['ph_supplier_returns'], main: 'ph_supplier_returns',
    sql: `SELECT id, branch_id, created_by AS actor FROM ph_supplier_returns WHERE id > ? AND status = 'pending' ${L}` }),
  mk({ name: 'ph_b2b', area: 'pharmacy', tables: ['ph_b2b_orders'], main: 'ph_b2b_orders',
    sql: `SELECT id, branch_id FROM ph_b2b_orders WHERE id > ? AND status = 'pending' ${L}` }),
  mk({ name: 'fin', area: 'reports', tables: ['fin_approvals', 'users'], main: 'fin_approvals',
    sql: `SELECT a.id, COALESCE(u.branch_id, 1) AS branch_id, a.requested_by AS actor FROM fin_approvals a LEFT JOIN users u ON u.id = a.requested_by WHERE a.id > ? AND a.status = 'pending' ${L}` }),
  mk({ name: 'refund', area: 'reports', tables: ['fin_refunds', 'fin_receipts'], main: 'fin_refunds',
    sql: `SELECT f.id, r.branch_id, f.requested_by AS actor FROM fin_refunds f JOIN fin_receipts r ON r.id = f.receipt_id WHERE f.id > ? AND f.status = 'requested' ${L}` }),
  mk({ name: 'bg', area: 'records', tables: ['clinical_break_glass'], main: 'clinical_break_glass',
    sql: `SELECT id, COALESCE(user_branch_id, 1) AS branch_id, user_id AS actor FROM clinical_break_glass WHERE id > ? AND reviewed_at IS NULL ${L}` }),

  {
    key: 'ql_critical_unacked',
    tables: ['clinical_alerts', 'users'],
    area: 'records',
    every: 60,
    start: (db) => db.get('SELECT COALESCE(MAX(id), 0) AS m FROM clinical_alerts').m,
    // id tăng dần theo thời gian nên "quá 30 phút" chỉ lọc từ đầu dãy: dòng trẻ hơn chưa trả thì mốc chưa vượt qua nó
    scan: (db, mark) => db.all(`SELECT a.id, COALESCE(u.branch_id, 1) AS branch_id FROM clinical_alerts a LEFT JOIN users u ON u.id = a.doctor_id
        WHERE a.id > ? AND a.kind IN ('lab_critical','imaging_critical') AND a.ack_at IS NULL AND a.created_at <= datetime('now', '-30 minutes') ORDER BY a.id LIMIT 200`, mark)
      .map((r) => ({ id: r.id, roles: ['manager'], branch_id: r.branch_id })),
    kind: 'ql_critical',
    quiet: 1800,
    urgent: true,
    title: 'Có cảnh báo cần xử lý',
    body: (n) => (n > 1 ? `Có ${n} cảnh báo chưa ai xử lý` : 'Có cảnh báo chưa ai xử lý'),
    ref: '#ql_alerts',
  },
];
