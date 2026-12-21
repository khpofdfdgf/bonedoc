// Mã dùng chung của nhóm Nhân sự (hồ sơ, tổ chức, hợp đồng, nghỉ việc, tuyển dụng, đào tạo, cổng nhân viên, báo cáo).
import { useSession } from '../../lib/session.js';
import { Empty, Tag } from '../../ui/index.js';

// hr + manager = quản lý nhân sự (như HR trong modules/hr.js); accountant chỉ xem.
export function useHrRoles() {
  const { user, hasRole, can } = useSession();
  const canEdit = hasRole('hr') || hasRole('manager');
  return { user, canEdit, canSal: can('hr.salary.view'), hasRole };
}

// Tài khoản chưa liên kết hồ sơ nhân viên: API trả 404 hoặc { employee: null }. Hiện ghi chú, không báo lỗi đỏ.
export const NO_PROFILE = 'Tài khoản chưa liên kết hồ sơ nhân viên. Liên hệ bộ phận nhân sự.';
export const NoProfile = () => <Empty text={NO_PROFILE} icon="user" />;

export const STATUS_LABEL = { working: 'Đang làm', probation: 'Thử việc', maternity: 'Nghỉ thai sản', unpaid_leave: 'Nghỉ không lương', resigned: 'Đã nghỉ việc' };
export const statusTone = (s) => (s === 'working' ? 'ok' : s === 'resigned' ? 'bad' : 'warn');
export const StatusTag = ({ status }) => <Tag tone={statusTone(status)}>{STATUS_LABEL[status] || status}</Tag>;

// Chuỗi ngày: lấy 10 ký tự đầu
export const d10 = (s) => String(s || '').slice(0, 10);

// Số hoặc undefined (ô trống)
export const numOrU = (v) => (v === '' || v == null ? undefined : Number(v));

// Gỡ các khóa rỗng khỏi object gửi lên máy chủ
export function dropEmpty(o, keys) {
  const r = { ...o };
  for (const k of keys) if (r[k] === '' || r[k] == null) delete r[k];
  return r;
}
