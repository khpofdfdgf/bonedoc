// Thành phần dùng chung của app Điều dưỡng (thư mục con: không tự đăng ký màn hình).
import { useInterval, ageGender, cx } from '../lib.js';
import { Badge } from '../ui.js';
import './dd.css';

// Làm mới danh sách khi màn hình đang hiện (tab trình duyệt không bị ẩn, đang có mạng)
export function useVisibleInterval(fn, ms = 25000) {
  useInterval(() => { if (document.visibilityState === 'visible' && navigator.onLine !== false) fn(); }, ms);
}

export const yob = (dob) => (dob ? String(dob).slice(0, 4) : '');

// Nhận diện người bệnh 2 yếu tố: họ tên + năm sinh (tuổi) + mã bệnh nhân; số thứ tự to bên phải.
export function Ident({ p, className }) {
  return (
    <div className={cx('dd-ident', className)} data-testid="dd-ident">
      <div className="dd-ident-name">{p.full_name}</div>
      <div className="dd-ident-sub">Sinh {yob(p.dob) || '—'} · {ageGender(p.dob, p.gender)}</div>
      <div className="dd-ident-code">Mã BN: {p.patient_code}</div>
      <div className="dd-ident-no">{p.display_no || (p.queue_no != null ? `#${p.queue_no}` : '')}{p.room ? <span className="dd-ident-room">Phòng {p.room}</span> : null}</div>
    </div>
  );
}

export const AllergyBadge = ({ on }) => (on ? <Badge tone="bad">Dị ứng</Badge> : null);

// Số thứ tự để ghi nhãn hộp thư đi (KHÔNG có tên/giá trị)
export const stt = (p) => p.display_no || (p.queue_no != null ? String(p.queue_no) : String(p.visit_id));
