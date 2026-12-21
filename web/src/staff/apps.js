// App theo vai trò trong khung nhân viên trên điện thoại (/m). Mỗi app: khóa, tên, vai trò dùng được, các tab dưới.
// Tab = khóa màn hình web/src/staff/screens/<khóa>.jsx. Màn hình chi tiết (không phải tab) do từng nhóm tự đặt tên theo tiền tố của app.
// Một tài khoản nhiều vai trò thì chọn app ở thanh trên (nhớ trên máy). 'me' (Tôi) là màn hình chung.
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
    { key: 'ql_alerts', label: 'Cảnh báo', icon: 'alert-triangle' }, ME] },
];

// App mà tài khoản dùng được (đối tác không có app nhân viên).
export const appsFor = (user) => (user?.kind === 'partner' ? [] : APPS.filter((a) => a.roles.some((r) => (user?.roles || []).includes(r))));
// App chứa màn hình khóa key (theo tiền tố), để tô sáng tab và đổi app khi mở liên kết của app khác.
export const appOfScreen = (key) => APPS.find((a) => String(key || '').startsWith(a.key + '_')) || null;
