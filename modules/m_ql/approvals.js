// Gom mọi việc chờ duyệt của người dùng hiện tại vào một danh sách (app Quản lý, /m). KHÔNG viết lại logic duyệt:
// mỗi mục mang `decide` trỏ tới ĐÚNG route gốc (hr, pharmacy, finance, clinical); app gọi route đó nên quyền, phạm vi, nhật ký giữ nguyên.
// Chỉ liệt kê việc mà route gốc sẽ CHO người này quyết: cùng vai trò/perm:, cùng phạm vi khu vực, bỏ việc do chính mình lập (route gốc từ chối tự duyệt).
// Bảng của module khác chưa có thì bỏ qua loại đó.
const U = require('./lib');
const PU = require('../pharmacy/util');

const LEAVE = { annual: 'phép năm', sick: 'nghỉ ốm', unpaid: 'không lương', wedding: 'cưới', funeral: 'tang', other: 'khác', comp: 'nghỉ bù' };
const DAYTYPE = { weekday: 'ngày thường', weekly_off: 'ngày nghỉ tuần', holiday: 'ngày lễ' };
const ADJ = { bonus: 'Thưởng', attendance_cut: 'Trừ thưởng chuyên cần', advance: 'Ứng' };
const FIELD = { full_name: 'Họ tên', dob: 'Ngày sinh', phone: 'Số điện thoại', email: 'Email', address: 'Địa chỉ', tax_code: 'Mã số thuế', si_no: 'Số sổ BHXH',
  bank_account: 'Số tài khoản', bank_name: 'Ngân hàng', emergency_contact: 'Liên hệ khẩn cấp', education: 'Trình độ', national_id: 'CCCD' };
const SENSITIVE = new Set(['tax_code', 'si_no', 'bank_account', 'national_id']);
const FIN = { discount: 'Giảm giá', expense: 'Chi tiền', waive: 'Miễn phí', refund_advance: 'Hoàn tạm ứng', adjust: 'Điều chỉnh' };
const dmy = (s) => { const d = String(s || '').slice(0, 10); return /^\d{4}-\d{2}-\d{2}$/.test(d) ? d.split('-').reverse().join('/') : d; };
const num = (n) => (Number(n) || 0).toLocaleString('vi-VN', { maximumFractionDigits: 3 });
const money = (n) => (Number(n) || 0).toLocaleString('vi-VN') + ' ₫';

// Mô tả cách quyết định: approve/reject gọi route gốc. url = duyệt; reject_url = từ chối (null = route gốc không có từ chối).
// reason_required: route gốc bắt buộc lý do khi từ chối; reason_used: route gốc có lưu lý do/nhận xét (gửi trong thân yêu cầu ở trường reason_field); approve_note_required: duyệt cũng phải kèm nhận xét.
const decide = ({ url, reject_url = url, approve_body = {}, reject_body = {}, reason_required = false, reason_used = reason_required, reason_field = 'note', approve_label = 'Duyệt', reject_label = 'Từ chối', approve_note_required = false }) => ({
  method: 'POST', url, reject_url, approve_body, reject_body, reason_required, reason_used, reason_field, approve_label, reject_label, approve_note_required });
const byId = (p, id) => `${p}/${id}`;

// Mỗi loại: { type, label, icon, desktop, tables, need(q, ctx) -> bool, list(q, ctx) -> [{ id, title, sub, at, amount?, by_name, decide, details?, blocked? }] }.
// `need` lặp lại quyền của route duyệt gốc (vai trò hoặc perm:); `list` lọc theo phạm vi như route danh sách gốc.
const HR = ['hr', 'manager'];
const staffOk = (q, branch) => q.scope.has(branch ?? 1, 'staff');
const TYPES = [
  { type: 'hr_leave', label: 'Nghỉ phép', icon: 'calendar', desktop: '#hr_attendance', tables: ['hr_leaves', 'hr_employees'],
    need: (q) => q.user.allowed(HR),
    list: (q, { db }) => db.all(`SELECT l.id, l.type, l.from_date, l.to_date, l.days, l.reason, l.created_at, e.full_name, e.user_id, e.branch_id
        FROM hr_leaves l JOIN hr_employees e ON e.id = l.employee_id WHERE l.status = 'pending' ORDER BY l.id DESC LIMIT 1000`)
      .filter((x) => x.user_id !== q.user.id && staffOk(q, x.branch_id))
      .map((x) => ({ id: x.id, title: `${x.full_name}: nghỉ ${LEAVE[x.type] || x.type} ${num(x.days)} ngày`, sub: `${dmy(x.from_date)} - ${dmy(x.to_date)}`, at: x.created_at, by_name: x.full_name,
        details: [['Loại nghỉ', LEAVE[x.type] || x.type], ['Từ ngày', dmy(x.from_date)], ['Đến ngày', dmy(x.to_date)], ['Số ngày', num(x.days)], ['Lý do', x.reason || '']],
        decide: decide({ url: `/api/hr/leaves/${x.id}/decide`, approve_body: { approve: true }, reject_body: { approve: false } }) })) },

  { type: 'hr_overtime', label: 'Tăng ca', icon: 'timer', desktop: '#hr_attendance', tables: ['hr_overtime', 'hr_employees'],
    need: (q) => q.user.allowed(HR),
    list: (q, { db }) => db.all(`SELECT o.id, o.work_date, o.hours, o.day_type, o.night, o.reason, o.consent_at, o.settle, o.created_at, e.full_name, e.user_id, e.branch_id
        FROM hr_overtime o JOIN hr_employees e ON e.id = o.employee_id WHERE o.status = 'pending' ORDER BY o.id DESC LIMIT 1000`)
      .filter((x) => x.user_id !== q.user.id && staffOk(q, x.branch_id))
      .map((x) => ({ id: x.id, title: `${x.full_name}: tăng ca ${num(x.hours)} giờ`, sub: `${dmy(x.work_date)} · ${DAYTYPE[x.day_type] || x.day_type}${x.night ? ' · ban đêm' : ''}`, at: x.created_at, by_name: x.full_name,
        blocked: x.consent_at ? null : 'Chưa có xác nhận đồng ý làm thêm giờ của người lao động (chỉ từ chối được)',
        details: [['Ngày', dmy(x.work_date)], ['Số giờ', num(x.hours)], ['Loại ngày', DAYTYPE[x.day_type] || x.day_type], ['Hình thức', x.settle === 'comp' ? 'Nghỉ bù' : 'Trả tiền'], ['Lý do', x.reason || '']],
        decide: decide({ url: `/api/hr/overtime/${x.id}/decide`, approve_body: { approve: true }, reject_body: { approve: false } }) })) },

  { type: 'hr_adjustment', label: 'Thưởng, trừ thưởng chuyên cần', icon: 'coins', desktop: '#hr_adjust', tables: ['hr_adjustments', 'hr_employees', 'hr_pay_periods'],
    need: (q) => q.user.allowed(['perm:hr.adjust.approve']),
    list: (q, { db }) => db.all(`SELECT a.id, a.month, a.kind, a.amount, a.reason, a.created_at, a.created_by, e.full_name, e.user_id, e.branch_id, u.full_name AS creator
        FROM hr_adjustments a JOIN hr_employees e ON e.id = a.employee_id LEFT JOIN users u ON u.id = a.created_by
        WHERE a.status = 'pending' AND NOT EXISTS (SELECT 1 FROM hr_pay_periods p WHERE p.month = a.month AND p.status = 'locked') ORDER BY a.id DESC LIMIT 1000`)
      .filter((x) => x.created_by !== q.user.id && x.user_id !== q.user.id && staffOk(q, x.branch_id))
      .map((x) => ({ id: x.id, title: `${x.full_name}: ${(ADJ[x.kind] || x.kind).toLowerCase()} ${money(x.amount)}`, sub: `Tháng ${x.month} · ${U.clip(x.reason, 80)}`, at: x.created_at, amount: x.amount, by_name: x.creator || x.full_name,
        details: [['Nhân viên', x.full_name], ['Loại', ADJ[x.kind] || x.kind], ['Tháng', x.month], ['Số tiền', money(x.amount)], ['Lý do', x.reason || ''], ['Người lập', x.creator || '']],
        decide: decide({ url: `/api/hr/adjustments/${x.id}/decide`, approve_body: { approve: true }, reject_body: { approve: false }, reason_required: true }) })) },

  { type: 'hr_advance', label: 'Ứng lương', icon: 'banknote', desktop: '#hr_adjust', tables: ['hr_advances', 'hr_employees'],
    need: (q) => q.user.allowed(['perm:hr.adjust.approve']),
    list: (q, { db }) => db.all(`SELECT a.id, a.amount, a.installments, a.reason, a.created_at, a.requested_by, e.full_name, e.user_id, e.branch_id
        FROM hr_advances a JOIN hr_employees e ON e.id = a.employee_id WHERE a.status = 'pending' ORDER BY a.id DESC LIMIT 1000`)
      .filter((x) => x.requested_by !== q.user.id && x.user_id !== q.user.id && staffOk(q, x.branch_id))
      .map((x) => ({ id: x.id, title: `${x.full_name}: ứng lương ${money(x.amount)}`, sub: `Trừ trong ${x.installments} kỳ${x.reason ? ' · ' + U.clip(x.reason, 60) : ''}`, at: x.created_at, amount: x.amount, by_name: x.full_name,
        details: [['Nhân viên', x.full_name], ['Số tiền', money(x.amount)], ['Số kỳ trừ', String(x.installments)], ['Lý do', x.reason || '']],
        decide: decide({ url: `/api/hr/advances/${x.id}/decide`, approve_body: { approve: true }, reject_body: { approve: false } }) })) },

  { type: 'hr_profile', label: 'Đổi thông tin hồ sơ nhân viên', icon: 'id-card', desktop: '#hr_employees', tables: ['hr_profile_changes', 'hr_employees'],
    need: (q) => q.user.allowed(HR),
    list: (q, { db }) => db.all(`SELECT p.id, p.field, p.old_value, p.new_value, p.created_at, e.full_name, e.user_id, e.branch_id
        FROM hr_profile_changes p JOIN hr_employees e ON e.id = p.employee_id WHERE p.status = 'pending' ORDER BY p.id DESC LIMIT 1000`)
      .filter((x) => x.user_id !== q.user.id && staffOk(q, x.branch_id))
      .map((x) => { const v = (s) => (SENSITIVE.has(x.field) ? U.mask(s) : U.clip(s, 80)); const f = FIELD[x.field] || x.field;
        return { id: x.id, title: `${x.full_name}: đổi ${f.toLowerCase()}`, sub: `${v(x.old_value) || '(trống)'} → ${v(x.new_value) || '(trống)'}`, at: x.created_at, by_name: x.full_name,
          details: [['Nhân viên', x.full_name], ['Mục đổi', f], ['Giá trị cũ', v(x.old_value)], ['Giá trị mới', v(x.new_value)]],
          decide: decide({ url: `/api/hr/profile-changes/${x.id}/decide`, approve_body: { approve: true }, reject_body: { approve: false }, reason_used: true }) }; }) },

  { type: 'hr_swap', label: 'Đổi ca', icon: 'repeat', desktop: '#hr_shifts', tables: ['hr_shift_swaps', 'hr_shifts', 'hr_employees'],
    need: (q) => q.user.allowed(HR),
    list: (q, { db }) => db.all(`SELECT w.id, w.reason, w.created_at, s.work_date, s.start_time, s.end_time, a.full_name AS from_name, a.branch_id, b.full_name AS to_name
        FROM hr_shift_swaps w JOIN hr_shifts s ON s.id = w.shift_id JOIN hr_employees a ON a.id = w.from_employee_id JOIN hr_employees b ON b.id = w.to_employee_id
        WHERE w.status = 'pending' ORDER BY w.id DESC LIMIT 1000`)
      .filter((x) => staffOk(q, x.branch_id))
      .map((x) => ({ id: x.id, title: `${x.from_name} đổi ca cho ${x.to_name}`, sub: `${dmy(x.work_date)} · ${x.start_time}-${x.end_time}`, at: x.created_at, by_name: x.from_name,
        details: [['Người đổi', x.from_name], ['Người nhận ca', x.to_name], ['Ngày', dmy(x.work_date)], ['Giờ', `${x.start_time}-${x.end_time}`], ['Lý do', x.reason || '']],
        decide: decide({ url: `/api/hr/shift-swaps/${x.id}/decide`, approve_body: { approve: true }, reject_body: { approve: false } }) })) },

  { type: 'hr_device', label: 'Thiết bị chấm công', icon: 'phone', desktop: '#hr_attendance', tables: ['hr_trusted_devices', 'hr_employees'],
    need: (q) => q.user.allowed(HR),
    list: (q, { db }) => db.all(`SELECT t.id, t.label, t.created_at, e.full_name, e.branch_id FROM hr_trusted_devices t JOIN hr_employees e ON e.id = t.employee_id
        WHERE t.status = 'pending' ORDER BY t.id DESC LIMIT 1000`)
      .filter((x) => staffOk(q, x.branch_id))
      .map((x) => ({ id: x.id, title: `${x.full_name}: đăng ký thiết bị chấm công`, sub: U.clip(x.label || 'Thiết bị mới', 80), at: x.created_at, by_name: x.full_name,
        details: [['Nhân viên', x.full_name], ['Thiết bị', x.label || '']],
        decide: decide({ url: `/api/hr/trusted-devices/${x.id}/decide`, approve_body: { approve: true }, reject_body: { approve: false } }) })) },

  { type: 'ph_adjust', label: 'Điều chỉnh tồn kho thuốc', icon: 'package', desktop: '#ph_stock', tables: ['ph_adjustment_requests', 'ph_batches', 'drugs'],
    need: (q) => q.user.allowed(['manager']),
    list: (q, { db }) => db.all(`SELECT x.id, x.code, x.at, x.branch_id, x.qty_delta, x.value, x.reason, x.controlled, x.created_by, d.name AS drug_name, d.unit, b.batch_no, u.full_name AS creator
        FROM ph_adjustment_requests x JOIN drugs d ON d.id = x.drug_id JOIN ph_batches b ON b.id = x.batch_id LEFT JOIN users u ON u.id = x.created_by
        WHERE x.status = 'pending' ORDER BY x.id DESC LIMIT 1000`)
      .filter((x) => x.created_by !== q.user.id && U.phBranchOk(q, x.branch_id))
      .map((x) => ({ id: x.id, title: `${x.drug_name}: ${x.qty_delta > 0 ? '+' : ''}${num(x.qty_delta)} ${x.unit || ''}`.trim(), sub: `${x.code} · ${U.clip(x.reason, 70)}`, at: x.at, amount: x.value, by_name: x.creator,
        blocked: x.controlled ? U.ctrlBlock(q) : null,
        details: [['Mã yêu cầu', x.code], ['Thuốc', x.drug_name], ['Lô', x.batch_no], ['Điều chỉnh', `${x.qty_delta > 0 ? '+' : ''}${num(x.qty_delta)} ${x.unit || ''}`.trim()], ['Giá trị', money(x.value)],
          ['Lý do', x.reason || ''], ['Thuốc kiểm soát đặc biệt', x.controlled ? 'Có' : 'Không'], ['Người lập', x.creator || '']],
        decide: decide({ url: `/api/ph/adjustments/requests/${x.id}/approve`, reject_url: `/api/ph/adjustments/requests/${x.id}/reject`, reason_required: true }) })) },

  { type: 'ph_stocktake', label: 'Kiểm kê kho thuốc', icon: 'clipboard-list', desktop: '#ph_stock', tables: ['ph_stocktakes', 'ph_stocktake_items', 'drugs'],
    need: (q) => q.user.allowed(['manager']),
    // Chỉ đợt đã nhập đủ số thực tế (route duyệt từ chối đợt còn dòng chưa đếm). Route gốc không có "từ chối".
    list: (q, { db }) => db.all(`SELECT s.id, s.code, s.kind, s.started_at, s.branch_id, s.created_by, u.full_name AS creator,
          (SELECT COUNT(*) FROM ph_stocktake_items i WHERE i.stocktake_id = s.id) AS n_items,
          (SELECT COUNT(*) FROM ph_stocktake_items i WHERE i.stocktake_id = s.id AND i.diff <> 0) AS n_diff
        FROM ph_stocktakes s LEFT JOIN users u ON u.id = s.created_by WHERE s.status = 'open'
          AND EXISTS (SELECT 1 FROM ph_stocktake_items i WHERE i.stocktake_id = s.id)
          AND NOT EXISTS (SELECT 1 FROM ph_stocktake_items i WHERE i.stocktake_id = s.id AND i.counted_qty IS NULL) ORDER BY s.id DESC LIMIT 500`)
      .filter((x) => x.created_by !== q.user.id && U.phBranchOk(q, x.branch_id))
      .map((x) => ({ id: x.id, title: `Kiểm kê ${x.code}: ${x.n_diff} lô chênh lệch`, sub: `${x.n_items} lô đã đếm`, at: x.started_at, by_name: x.creator,
        details: [['Mã đợt', x.code], ['Số lô', String(x.n_items)], ['Lô chênh lệch', String(x.n_diff)], ['Người lập', x.creator || '']],
        decide: decide({ url: `/api/ph/stocktakes/${x.id}/approve`, reject_url: null, approve_label: 'Duyệt kiểm kê' }) })) },

  { type: 'ph_destruction', label: 'Hủy thuốc', icon: 'trash', desktop: '#ph_stock', tables: ['ph_destructions'],
    need: (q) => q.user.allowed(['manager']),
    list: (q, { db }) => db.all(`SELECT d.id, d.code, d.reason, d.total_value, d.has_controlled, d.created_at, d.branch_id, d.created_by, u.full_name AS creator
        FROM ph_destructions d LEFT JOIN users u ON u.id = d.created_by WHERE d.status = 'pending' ORDER BY d.id DESC LIMIT 500`)
      .filter((x) => x.created_by !== q.user.id && U.phBranchOk(q, x.branch_id))
      .map((x) => ({ id: x.id, title: `Phiếu hủy thuốc ${x.code}`, sub: `${money(x.total_value)} · ${U.clip(x.reason, 60)}`, at: x.created_at, amount: x.total_value, by_name: x.creator,
        blocked: x.has_controlled ? U.ctrlBlock(q) : null,
        details: [['Mã phiếu', x.code], ['Giá trị', money(x.total_value)], ['Lý do', x.reason || ''], ['Thuốc kiểm soát đặc biệt', x.has_controlled ? 'Có' : 'Không'], ['Người lập', x.creator || '']],
        decide: decide({ url: `/api/ph/destructions/${x.id}/approve`, reject_url: null, approve_label: 'Duyệt hủy' }) })) },

  { type: 'ph_po', label: 'Đơn đặt mua thuốc', icon: 'truck', desktop: '#ph_suppliers', tables: ['ph_po', 'ph_suppliers'],
    need: (q) => q.user.allowed(['perm:pharmacy.po_approve']),
    // Route gốc không có "từ chối": thay bằng hủy đơn (cần lý do; dược sĩ hoặc quản lý).
    list: (q, { db }) => db.all(`SELECT p.id, p.code, p.total, p.ordered_at, p.branch_id, p.created_by, s.name AS supplier, u.full_name AS creator
        FROM ph_po p JOIN ph_suppliers s ON s.id = p.supplier_id LEFT JOIN users u ON u.id = p.created_by WHERE p.status = 'pending' ORDER BY p.id DESC LIMIT 500`)
      .filter((x) => U.phBranchOk(q, x.branch_id))
      .map((x) => ({ id: x.id, title: `Đơn mua ${x.code}: ${money(x.total)}`, sub: x.supplier, at: x.ordered_at, amount: x.total, by_name: x.creator || x.supplier,
        details: [['Mã đơn', x.code], ['Nhà cung cấp', x.supplier], ['Tổng tiền', money(x.total)], ['Người lập', x.creator || '']],
        decide: decide({ url: `/api/ph/po/${x.id}/approve`, reject_url: q.user.allowed(['pharmacist', 'manager']) ? `/api/ph/po/${x.id}/cancel` : null,
          reject_body: {}, reason_required: true, reason_field: 'reason', reject_label: 'Hủy đơn' }) })) },

  { type: 'ph_return', label: 'Trả hàng nhà cung cấp', icon: 'refresh', desktop: '#ph_suppliers', tables: ['ph_supplier_returns', 'ph_suppliers'],
    need: (q) => q.user.allowed(['manager']),
    list: (q, { db }) => db.all(`SELECT x.id, x.code, x.total, x.reason, x.at, x.branch_id, x.created_by, s.name AS supplier, u.full_name AS creator
        FROM ph_supplier_returns x JOIN ph_suppliers s ON s.id = x.supplier_id LEFT JOIN users u ON u.id = x.created_by WHERE x.status = 'pending' ORDER BY x.id DESC LIMIT 500`)
      .filter((x) => x.created_by !== q.user.id && U.phBranchOk(q, x.branch_id))
      .map((x) => ({ id: x.id, title: `Trả hàng ${x.code}: ${money(x.total)}`, sub: `${x.supplier} · ${U.clip(x.reason, 60)}`, at: x.at, amount: x.total, by_name: x.creator || x.supplier,
        // thuốc kiểm soát đặc biệt: route gốc chặn khi thiếu chứng chỉ; báo trước để khỏi bấm rồi mới thấy lỗi
        blocked: db.all('SELECT d.control_class FROM ph_supplier_return_items i JOIN drugs d ON d.id = i.drug_id WHERE i.return_id = ?', x.id).some((d) => PU.isCtrl(d.control_class)) ? U.ctrlBlock(q) : null,
        details: [['Mã phiếu', x.code], ['Nhà cung cấp', x.supplier], ['Giá trị', money(x.total)], ['Lý do', x.reason || ''], ['Người lập', x.creator || '']],
        decide: decide({ url: `/api/ph/supplier-returns/${x.id}/approve`, reject_url: `/api/ph/supplier-returns/${x.id}/reject` }) })) },

  { type: 'ph_b2b', label: 'Đơn bán buôn đối tác', icon: 'store', desktop: '#ph_b2b', tables: ['ph_b2b_orders', 'ph_partners'],
    need: (q, ctx) => ctx.hasFeature('partner_sales') && q.user.allowed(['perm:pharmacy.b2b_approve']),
    list: (q, { db }) => db.all(`SELECT o.id, o.code, o.total, o.payment_method, o.created_at, o.branch_id, o.note, p.name AS partner
        FROM ph_b2b_orders o JOIN ph_partners p ON p.id = o.partner_id WHERE o.status = 'pending' ORDER BY o.id DESC LIMIT 500`)
      .filter((x) => U.phBranchOk(q, x.branch_id))
      .map((x) => ({ id: x.id, title: `Đơn ${x.code}: ${money(x.total)}`, sub: `${x.partner} · ${x.payment_method === 'cod' ? 'Thu hộ khi giao' : 'Ghi nợ'}`, at: x.created_at, amount: x.total, by_name: x.partner,
        details: [['Mã đơn', x.code], ['Đối tác', x.partner], ['Tổng tiền', money(x.total)], ['Thanh toán', x.payment_method === 'cod' ? 'Thu hộ khi giao' : 'Ghi nợ'], ['Ghi chú', x.note || '']],
        decide: decide({ url: `/api/ph/b2b/orders/${x.id}/approve`, reject_url: `/api/ph/b2b/orders/${x.id}/reject`, reason_required: true, reason_field: 'reason' }) })) },

  { type: 'fin_approval', label: 'Phê duyệt thu chi', icon: 'wallet', desktop: '#fin_billing', tables: ['fin_approvals'],
    need: (q) => q.user.allowed(['manager']),
    list: (q, { db }) => db.all(`SELECT a.id, a.type, a.amount, a.reason, a.created_at, a.requested_by, u.full_name AS requester FROM fin_approvals a LEFT JOIN users u ON u.id = a.requested_by
        WHERE a.status = 'pending' ORDER BY a.id DESC LIMIT 1000`)
      .filter((x) => x.requested_by !== q.user.id)
      .map((x) => ({ id: x.id, title: `${FIN[x.type] || x.type}: ${money(x.amount)}`, sub: U.clip(x.reason, 80), at: x.created_at, amount: x.amount, by_name: x.requester,
        details: [['Loại', FIN[x.type] || x.type], ['Số tiền', money(x.amount)], ['Lý do', x.reason || ''], ['Người đề nghị', x.requester || '']],
        decide: decide({ url: `/api/finance/approvals/${x.id}/approve`, reject_url: `/api/finance/approvals/${x.id}/reject`, reason_used: true }) })) },

  { type: 'fin_refund', label: 'Hoàn tiền', icon: 'receipt', desktop: '#fin_billing', tables: ['fin_refunds', 'fin_receipts'],
    need: (q) => q.user.allowed(['manager']),
    list: (q, { db }) => {
      const L = require('../finance/lib');
      return db.all(`SELECT f.id, f.amount, f.reason, f.needs_special, f.created_at, f.requested_by, r.code AS receipt_code, r.branch_id, u.full_name AS requester
          FROM fin_refunds f JOIN fin_receipts r ON r.id = f.receipt_id LEFT JOIN users u ON u.id = f.requested_by WHERE f.status = 'requested' ORDER BY f.id DESC LIMIT 1000`)
        .filter((x) => x.requested_by !== q.user.id && L.opHas(db, q, x.branch_id))
        .map((x) => ({ id: x.id, title: `Hoàn tiền ${money(x.amount)}`, sub: `Phiếu ${x.receipt_code} · ${U.clip(x.reason, 60)}`, at: x.created_at, amount: x.amount, by_name: x.requester,
          blocked: x.needs_special && !q.user.can('finance.refund_done') ? 'Dịch vụ đã thực hiện: cần quyền duyệt hoàn tiền dịch vụ đã thực hiện' : null,
          details: [['Phiếu thu', x.receipt_code], ['Số tiền', money(x.amount)], ['Lý do', x.reason || ''], ['Dịch vụ đã thực hiện', x.needs_special ? 'Có' : 'Không'], ['Người đề nghị', x.requester || '']],
          decide: decide({ url: `/api/finance/refunds/${x.id}/approve`, reject_url: `/api/finance/refunds/${x.id}/reject`, reason_used: true }) }));
    } },

  // "Phá kính": quản lý xem lại lượt truy cập khẩn cấp. Duyệt = hợp lý, từ chối = vi phạm; cả hai đều phải ghi nhận xét (route gốc yêu cầu).
  { type: 'bg_review', label: 'Truy cập khẩn cấp chờ xem lại', icon: 'alert-triangle', desktop: '#clin_breakglass', tables: ['clinical_break_glass', 'users', 'patients'], audit: true,
    need: (q) => q.user.allowed(['manager']),
    list: (q, { db }) => {
      const b = Number(q.user.branch_id || 1);
      return db.all(`SELECT g.id, g.reason, g.granted_at, g.user_id, g.user_branch_id, g.patient_branch_id, u.full_name AS user_name, p.code AS patient_code
          FROM clinical_break_glass g JOIN users u ON u.id = g.user_id JOIN patients p ON p.id = g.patient_id WHERE g.reviewed_at IS NULL ORDER BY g.id DESC LIMIT 1000`)
        .filter((x) => x.user_id !== q.user.id && [x.user_branch_id ?? 1, x.patient_branch_id ?? 1].includes(b))
        .map((x) => ({ id: x.id, title: `${x.user_name} truy cập hồ sơ khẩn cấp`, sub: U.clip(x.reason, 80), at: x.granted_at, by_name: x.user_name,
          details: [['Nhân viên', x.user_name], ['Mã bệnh nhân', x.patient_code], ['Thời điểm', String(x.granted_at || '').replace('T', ' ').slice(0, 16)], ['Lý do truy cập', x.reason || '']],
          decide: decide({ url: `/api/clinical/break-glass/${x.id}/review`, approve_body: { outcome: 'justified' }, reject_body: { outcome: 'violation' }, reason_required: true,
            approve_note_required: true, approve_label: 'Hợp lý', reject_label: 'Vi phạm' }) }));
    } },
];

// Danh sách đầy đủ (mới nhất trước). only = một loại. withAudit = ghi nhật ký xem danh sách "phá kính" như route gốc (không ghi khi chỉ đếm).
function collect(q, ctx, { only = null, withAudit = false } = {}) {
  const out = [];
  for (const T of TYPES) {
    if (only && T.type !== only) continue;
    if (!U.hasTables(ctx.db, T.tables) || !T.need(q, ctx)) continue;
    // SQL lấy rộng (LIMIT 500-1000) rồi mới lọc phạm vi/tự duyệt trong JS: tránh đếm thiếu khi việc mới nhất thuộc chi nhánh khác; mỗi loại hiện tối đa 100
    const rows = T.list(q, ctx).slice(0, 100);
    if (T.audit && withAudit && rows.length) q.audit('list_break_glass', 'patient_record', null, { count: rows.length, via: 'm_ql' });
    for (const x of rows) out.push({ type: T.type, type_label: T.label, icon: T.icon, id: x.id, title: x.title, sub: x.sub || '', at: U.isoOf(x.at), amount: x.amount ?? null,
      by_name: x.by_name || '', decide: x.decide, blocked: x.blocked || null, details: (x.details || []).filter(([, v]) => v !== '' && v != null), desktop: T.desktop });
  }
  return out.sort((a, b) => String(b.at || '').localeCompare(String(a.at || '')));
}

const TYPE_LIST = TYPES.map(({ type, label, icon, desktop }) => ({ type, label, icon, desktop }));
module.exports = { collect, TYPES, TYPE_LIST };
