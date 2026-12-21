// Định dạng dùng chung. Không có JSX: chạy được cả trong node:test.

// Thoát ký tự HTML. Chỉ cần khi tự ghép chuỗi HTML (cửa sổ in, SVG từ máy chủ...). JSX đã tự thoát.
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// 1234567 -> "1.234.567 ₫"
export const money = (n) => (Number(n) || 0).toLocaleString('vi-VN') + ' ₫';

// Số kiểu Việt Nam, tối đa `digits` chữ số thập phân.
export const num = (n, digits = 0) => (Number(n) || 0).toLocaleString('vi-VN', { maximumFractionDigits: digits });

// "2026-12-21T09:30:00" -> "2026-12-21 09:30"
export const date = (s) => (s ? String(s).replace('T', ' ').slice(0, 16) : '');

// "2026-12-21T09:30:00" -> "2026-12-21"
export const day = (s) => (s ? String(s).slice(0, 10) : '');

// "2026-12-21" -> "21/12/2026"
export const dmy = (s) => { const d = day(s); return /^\d{4}-\d{2}-\d{2}$/.test(d) ? d.split('-').reverse().join('/') : d; };

// Ngày hôm nay theo giờ máy, dạng YYYY-MM-DD
export const today = () => new Date().toLocaleDateString('sv-SE');

// Cộng ngày: addDays('2026-12-21', 7) -> '2026-12-28'
export const addDays = (d, n) => { const x = new Date(String(d).slice(0, 10) + 'T00:00:00'); x.setDate(x.getDate() + n); return x.toLocaleDateString('sv-SE'); };

// Tháng hiện tại YYYY-MM
export const thisMonth = () => today().slice(0, 7);

// Chuỗi truy vấn từ object, bỏ giá trị rỗng/null/false: qs({ a: 1, b: '' }) -> "?a=1"
export function qs(o) {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(o || {})) {
    if (v === '' || v == null || v === false) continue;
    p.set(k, v === true ? '1' : String(v));
  }
  const s = p.toString();
  return s ? '?' + s : '';
}

// Nối tên lớp CSS, bỏ giá trị rỗng: cx('a', on && 'on') -> "a on"
export const cx = (...a) => a.flat().filter(Boolean).join(' ');
