// Gọi API công khai (không đăng nhập). Mã phòng khám lấy từ ?clinic= (hoặc localStorage như trang cũ), gửi qua header X-Clinic.
import { raw } from '../../lib/api.js';

export const query = new URLSearchParams(location.search);
export const clinicCode = (upper = false) => {
  let c = query.get('clinic') || '';
  if (!c) { try { c = localStorage.getItem('clinic') || ''; } catch { /* chế độ riêng tư */ } }
  c = c.trim();
  return upper ? c.toUpperCase() : c;
};

// pubCall(clinic)(url, method, body) -> { ok, status, data }. Không toast, không chuyển về đăng nhập.
export const pubCall = (clinic, extra = {}) => async (url, method = 'GET', body) => {
  const headers = { ...extra };
  if (clinic) headers['X-Clinic'] = clinic;
  const r = await raw(url, method, body, { headers });
  return { ok: r.ok, status: r.status, data: r.data && typeof r.data === 'object' ? r.data : {} };
};

// SVG mã QR do máy chủ tạo: chỉ đổi kích thước hiển thị.
export const sizeSvg = (svg, n) => String(svg || '').replace(/width="\d+" height="\d+"/, `width="${n}" height="${n}"`);