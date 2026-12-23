// Thành phần dùng chung của app Quản lý trên điện thoại (nhóm QL). Không có màn hình ở đây (thư mục con không tự đăng ký).
import './ql.css';
import { useEffect, useRef } from 'react';
import { useInterval, dmy, tsMs } from '../lib.js';

// Làm mới danh sách theo chu kỳ khi màn hình đang hiện; quay lại tab thì làm mới ngay.
export function useLive(reload, ms = 30000) {
  const ref = useRef(reload);
  ref.current = reload;
  useInterval(() => { if (document.visibilityState === 'visible') ref.current(); }, ms);
  useEffect(() => {
    const on = () => { if (document.visibilityState === 'visible') ref.current(); };
    document.addEventListener('visibilitychange', on);
    return () => document.removeEventListener('visibilitychange', on);
  }, []);
}

// "5 phút trước", "2 giờ trước", "21/12"
export function ago(iso) {
  const t = tsMs(iso);   // giờ UTC của SQLite hoặc giờ địa phương (staff/lib.js)
  if (!Number.isFinite(t)) return '';
  const m = Math.max(0, Math.round((Date.now() - t) / 60000));
  if (m < 1) return 'vừa xong';
  if (m < 60) return `${m} phút trước`;
  if (m < 1440) return `${Math.floor(m / 60)} giờ trước`;
  if (m < 7 * 1440) return `${Math.floor(m / 1440)} ngày trước`;
  return dmy(new Date(t).toLocaleDateString('sv-SE'));
}

export const SEV_TONE = { high: 'bad', warn: 'warn', info: 'info' };
export const SEV_LABEL = { high: 'Khẩn', warn: 'Cần xem', info: 'Lưu ý' };
export const SEV_ICON = { high: 'alert-triangle', warn: 'bell', info: 'info' };

// Mở trang bản đầy đủ: '#hr_attendance' -> '/quan-ly#hr_attendance' (phần mềm nhân viên trên máy tính)
export const desktopHref = (d) => (d ? '/quan-ly#' + String(d).replace(/^\/?#?/, '') : null);

// Cần có mạng: duyệt/từ chối không xếp hàng khi mất mạng (WAVE4_BRIEF 2.4).
export const online = () => navigator.onLine !== false;
