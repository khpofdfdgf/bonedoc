// Hằng số và hàm nhỏ dùng chung của app Tiếp tân (/m). Không có JSX.
export const APPT_ST = {
  pending: ['warn', 'Chờ xác nhận'], confirmed: ['info', 'Đã xác nhận'], arrived: ['ok', 'Đã đến'], in_progress: ['brand', 'Đang khám'],
  done: ['muted', 'Hoàn tất'], cancelled: ['bad', 'Đã hủy'], no_show: ['bad', 'Vắng mặt'],
};
export const SRC = { online: 'Đặt online', app: 'Từ app', zalo: 'Zalo' };
export const SELF_SOURCES = ['online', 'app', 'zalo'];
export const Q_ST = { waiting: ['info', 'Chờ khám'], called: ['warn', 'Đã gọi'], examining: ['brand', 'Đang khám'], lab_wait: ['muted', 'Chờ cận lâm sàng'], done: ['muted', 'Hoàn tất'], left: ['bad', 'Bỏ về'] };
export const CANCEL_REASONS = [['patient_busy', 'Bệnh nhân bận'], ['doctor_off', 'Bác sĩ nghỉ'], ['other', 'Khác']];
export const PAYERS = [['self', 'Tự túc'], ['bhyt', 'BHYT']];
export const hhmm = (s) => String(s || '').slice(11, 16);

// Chuyển dữ liệu giữa hai màn hình (vd. CCCD vừa quét sang màn hình đăng ký) CHỈ trong bộ nhớ:
// không ghi vào địa chỉ hay bộ nhớ của trình duyệt vì có thể là dữ liệu cá nhân.
let box = null;
export const setHandoff = (o) => { box = o; };
export const takeHandoff = () => { const b = box; box = null; return b; };

// Số tuổi từ ngày/năm sinh (null nếu không rõ)
export const ageFrom = (dob) => {
  const m = /^(\d{4})(?:-(\d{2})-(\d{2}))?/.exec(String(dob || ''));
  if (!m) return null;
  const n = new Date();
  let a = n.getFullYear() - +m[1];
  if (m[2] && (n.getMonth() + 1 < +m[2] || (n.getMonth() + 1 === +m[2] && n.getDate() < +m[3]))) a--;
  return a;
};
