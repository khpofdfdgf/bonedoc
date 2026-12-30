// App theo vai trò trong khung nhân viên trên điện thoại (/m). Mỗi app: khóa, tên, ai dùng được, các tab dưới.
// Tab = khóa màn hình web/src/staff/screens/<khóa>.jsx. Màn hình chi tiết (không phải tab) do từng nhóm tự đặt tên theo tiền tố của app.
// Một tài khoản dùng được nhiều app thì chọn ở thanh trên (nhớ trên máy); app đầu tiên trong APPS là mặc định. 'me' (Tôi) là màn hình chung.
//
// Ai dùng được:
//   roles: ['doctor']                        nhân viên có MỘT trong các vai trò này
//   perms: ['clinical.imaging_report']       (thêm) nhân viên có ĐỦ các quyền hạn này (me.user.perms)
//   partner: { types: ['imaging'], roles: ['doctor'] }   tài khoản ĐỐI TÁC theo loại (partner_type) và vị trí (partner_role,
//                                            core/accounts.js PARTNER_ROLES; thiếu roles = mọi vị trí). Đối tác chỉ dùng app có 'partner'.
const ME = { key: 'me', label: 'Tôi', icon: 'user' };

export const APPS = [
  { key: 'tt', label: 'Tiếp tân', icon: 'user-check', roles: ['receptionist'], tabs: [
    { key: 'tt_checkin', label: 'Check-in', icon: 'qr' }, { key: 'tt_queue', label: 'Hàng chờ', icon: 'list-ordered' },
    { key: 'tt_appts', label: 'Lịch hẹn', icon: 'calendar' }, ME] },
  { key: 'bs', label: 'Bác sĩ', icon: 'stethoscope', roles: ['doctor'], tabs: [
    { key: 'bs_queue', label: 'Hàng chờ', icon: 'list-ordered' }, { key: 'bs_results', label: 'Kết quả', icon: 'flask' },
    { key: 'bs_followups', label: 'Tái khám', icon: 'calendar-clock' }, ME] },
  { key: 'dd', label: 'Điều dưỡng', icon: 'heart', roles: ['nurse'], tabs: [
    { key: 'dd_queue', label: 'Bệnh nhân', icon: 'users' }, { key: 'dd_tasks', label: 'Thủ thuật', icon: 'clipboard-list' }, ME] },
  { key: 'ktv', label: 'Kỹ thuật viên', icon: 'flask', roles: ['technician'], tabs: [
    { key: 'ktv_work', label: 'Việc cần làm', icon: 'clipboard-list' }, { key: 'ktv_scan', label: 'Quét mã', icon: 'scan' },
    { key: 'ktv_done', label: 'Đã trả', icon: 'check' }, ME] },
  { key: 'ds', label: 'Dược sĩ', icon: 'pill', roles: ['pharmacist'], tabs: [
    { key: 'ds_queue', label: 'Đơn chờ phát', icon: 'receipt' }, { key: 'ds_scan', label: 'Kiểm thuốc', icon: 'scan' },
    { key: 'ds_ship', label: 'Đóng gói', icon: 'package' }, ME] },
  { key: 'ql', label: 'Quản lý', icon: 'chart', roles: ['owner', 'admin', 'manager'], tabs: [
    { key: 'ql_today', label: 'Hôm nay', icon: 'dashboard' }, { key: 'ql_approvals', label: 'Chờ duyệt', icon: 'check' },
    { key: 'ql_alerts', label: 'Cảnh báo', icon: 'alert-triangle' },
    { key: 'ql_assign', label: 'Phân công KTV', icon: 'users', roles: ['manager'] }, ME] },
  // Đọc phim CĐHA: bác sĩ của phòng khám có quyền đọc kết quả CĐHA (clinical.imaging_report) đọc chỉ định nội bộ;
  // bác sĩ đọc phim của đối tác CĐHA đọc ca phòng khám gửi. Đứng trước 'cd' để là app mặc định của bác sĩ đọc phim đối tác.
  { key: 'dp', label: 'Đọc phim', icon: 'eye', roles: ['doctor'], perms: ['clinical.imaging_report'], partner: { types: ['imaging'], roles: ['doctor'] }, tabs: [
    { key: 'dp_work', label: 'Chờ đọc', icon: 'eye' }, { key: 'dp_done', label: 'Đã đọc', icon: 'check' }, ME] },
  // Đối tác CĐHA (CT, MRI, X-quang): tiếp nhận ca, chụp, tải ảnh, đối soát.
  { key: 'cd', label: 'Ca chụp', icon: 'scan', partner: { types: ['imaging'] }, tabs: [
    { key: 'cd_cases', label: 'Ca chụp', icon: 'clipboard-list' }, { key: 'cd_scan', label: 'Quét phiếu', icon: 'qr' },
    { key: 'cd_stats', label: 'Đối soát', icon: 'chart' }, ME] },
  // Đối tác mua thuốc (nhà thuốc mua buôn của phòng khám).
  { key: 'mt', label: 'Mua thuốc', icon: 'shopping-cart', partner: { types: ['buyer'] }, tabs: [
    { key: 'mt_shop', label: 'Đặt hàng', icon: 'shopping-cart' }, { key: 'mt_orders', label: 'Đơn hàng', icon: 'package' },
    { key: 'mt_debt', label: 'Công nợ', icon: 'wallet' }, ME] },
  // Giao hàng: nhân viên giao hàng của phòng khám và đối tác vận chuyển.
  { key: 'gh', label: 'Giao hàng', icon: 'truck', roles: ['shipper'], partner: { types: ['logistics'] }, tabs: [
    { key: 'gh_list', label: 'Cần giao', icon: 'truck' }, { key: 'gh_cod', label: 'Thu hộ', icon: 'banknote' },
    { key: 'gh_done', label: 'Đã giao', icon: 'check' }, ME] },
];

const has = (list, xs) => (list || []).some((x) => (xs || []).includes(x));
const staffOk = (a, u) => has(a.roles, u.roles) && (a.perms || []).every((p) => (u.perms || []).includes(p));
const partnerOk = (a, u) => !!a.partner && a.partner.types.includes(u.partner_type) && (!a.partner.roles || a.partner.roles.includes(u.partner_role));
// App mà tài khoản dùng được (theo thứ tự APPS; app đầu là mặc định). Tab có roles chỉ hiện cho vai trò đó
// (vd. ql_assign chỉ manager; chủ/quản trị vẫn dùng app Quản lý nhưng không thấy tab phân công).
export const appsFor = (user) => (!user ? [] : APPS
  .filter((a) => (user.kind === 'partner' ? partnerOk(a, user) : staffOk(a, user)))
  .map((a) => ({ ...a, tabs: a.tabs.filter((t) => !t.roles || has(t.roles, user.roles)) })));
// App chứa màn hình khóa key (theo tiền tố), để tô sáng tab và đổi app khi mở liên kết của app khác.
export const appOfScreen = (key) => APPS.find((a) => String(key || '').startsWith(a.key + '_')) || null;
