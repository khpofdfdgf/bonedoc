// Thành phần dùng chung của app Mua thuốc (thư mục con: không tự đăng ký màn hình).
import './mt.css';
import { toast } from '../lib.js';
import { Empty, Icon, Load } from '../ui.js';

// Trạng thái đơn đối tác: [tông màu, chữ] (như bản máy tính ph_ptl_orders).
export const ST = {
  pending: ['warn', 'Chờ duyệt'], approved: ['info', 'Đã duyệt, đang chuẩn bị'], packed: ['ok', 'Đã xuất kho'], returned: ['bad', 'Hàng hoàn'],
  cancelled: ['muted', 'Đã hủy'], rejected: ['bad', 'Bị từ chối'],
};
export const DL = {
  packed: 'Đã đóng gói', assigned: 'Đã gán người giao', in_transit: 'Đang giao', delivered: 'Đã giao', failed: 'Giao thất bại',
  returned: 'Hoàn về kho', cancelled: 'Hủy giao', pending: 'Chờ',
};
export const INV = { none: 'Chưa có', pending: 'Chờ xuất hóa đơn', issued: 'Đã xuất', adjust_needed: 'Cần điều chỉnh' };
export const PAY = { credit: 'Ghi công nợ', cod: 'Thu hộ khi nhận hàng' };

// Đặt hàng, hủy đơn cần mạng (không xếp hàng khi mất mạng: đơn trùng, giá/tồn thay đổi).
export function needNet(what = 'Thao tác này') {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) { toast(`Cần có mạng: ${what} không lưu tạm trên máy được`, true); return false; }
  return true;
}

// Như Load, nhưng thiếu tính năng gói (402) hoặc không đúng loại đối tác (403) thì báo gọn.
export function MtLoad({ s, children, ...rest }) {
  const code = s.error?.status;
  if (s.data === undefined && code === 402) return <Empty icon="lock" title="Chưa có tính năng này" text="Gói dịch vụ của phòng khám chưa bao gồm bán buôn cho đối tác. Vui lòng liên hệ phòng khám." />;
  if (s.data === undefined && code === 403) return <Empty icon="lock" title="Không có quyền" text={s.error.message || 'Tài khoản này không dùng được cổng mua thuốc.'} />;
  return <Load s={s} {...rest}>{children}</Load>;
}

export const Note = ({ tone = 'warn', icon = 'alert-triangle', children, ...rest }) => (
  <div className={'mt-note ' + tone} role="status" {...rest}><Icon name={icon} size={18} /><span>{children}</span></div>
);

export const Stat = ({ label, value, tone }) => <div className={'mt-stat' + (tone ? ' ' + tone : '')}><small>{label}</small><b>{value}</b></div>;

// Số lượng gõ tay -> số (chấp nhận dấu phẩy thập phân); NaN nếu sai.
export const toNum = (v) => Number(String(v).trim().replace(',', '.'));
