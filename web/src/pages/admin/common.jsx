// Mã dùng chung của nhóm trang quản trị (người dùng, phân quyền, liên khu vực, chi nhánh, an ninh, cấu hình, sao lưu).
import { Tag } from '../../ui/index.js';

// Vai trò cần số chứng chỉ hành nghề; vai trò chuyên môn (để cảnh báo khi trùng admin).
export const LICENSED = ['doctor', 'technician', 'pharmacist'];
export const SPECIALIST = ['doctor', 'nurse', 'technician', 'pharmacist', 'cashier', 'accountant'];

// Cảnh báo (không chặn): thiếu số chứng chỉ hành nghề; admin kèm vai trò chuyên môn.
export function roleWarnings(roles, license, roleNames = {}) {
  const w = [];
  const miss = LICENSED.filter((x) => roles.includes(x));
  if (miss.length && !String(license || '').trim()) w.push(`Vai trò ${miss.map((x) => roleNames[x] || x).join(', ')} cần số chứng chỉ hành nghề; chưa có.`);
  if (roles.includes('admin') && roles.some((x) => SPECIALIST.includes(x))) w.push('Vừa là quản trị hệ thống vừa có vai trò chuyên môn: nên dùng tài khoản riêng để tách nhiệm vụ.');
  return w;
}

export function Warnings({ list }) {
  return list.map((x) => <div key={x}><Tag tone="warn">Cảnh báo</Tag> {x}</div>);
}

// Hạn dùng chọn theo ngày: máy chủ nhận hết ngày giờ Việt Nam.
export const endOfDay = (d) => (d ? d + 'T23:59:59+07:00' : null);
export const dayOnly = (s) => (s ? String(s).slice(0, 10) : '');

// Ô tick có nhãn nằm ngang (checkbox không thuộc form dọc của base.css).
export function Check({ label, hint, title, compact, ...rest }) {
  return (
    <label className="inline" title={title} style={{ flexDirection: 'row', alignItems: 'center', gap: compact ? 4 : 6, color: 'inherit', fontSize: 'inherit', whiteSpace: compact ? 'nowrap' : undefined, margin: compact ? '0 10px 2px 0' : undefined }}>
      <input type="checkbox" style={{ width: 'auto' }} {...rest} />
      {compact ? label : <b>{label}</b>}
      {hint && <span className="muted">{hint}</span>}
    </label>
  );
}

// Ghép nhiều kết quả useApi thành một để dùng với <Async>: data = mảng dữ liệu theo thứ tự.
export function joinStates(...states) {
  const error = states.find((s) => s.error)?.error || null;
  const ready = states.every((s) => s.data !== undefined);
  return {
    data: ready ? states.map((s) => s.data) : undefined,
    error,
    loading: states.some((s) => s.loading),
    reload: () => states.forEach((s) => s.reload()),
  };
}
