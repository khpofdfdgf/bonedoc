// Định dạng dùng chung. Không có JSX: chạy được cả trong node:test.

// Thoát ký tự HTML. Chỉ cần khi tự ghép chuỗi HTML (cửa sổ in, SVG từ máy chủ...). JSX đã tự thoát.
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// 1234567 -> "1.234.567 ₫"
export const money = (n) => (Number(n) || 0).toLocaleString('vi-VN') + ' ₫';

// Số kiểu Việt Nam, tối đa `digits` chữ số thập phân.
export const num = (n, digits = 0) => (Number(n) || 0).toLocaleString('vi-VN', { maximumFractionDigits: digits });

// Giờ lưu trên máy chủ có 3 dạng (xem core/time.js, cùng quy tắc):
//   'YYYY-MM-DD HH:MM:SS' (dấu cách, có giây) và 'YYYY-MM-DDTHH:MM[:SS]Z' = UTC -> đổi sang giờ Việt Nam (+07)
//   'YYYY-MM-DDTHH:MM[:SS]' (không Z) = giờ địa phương do máy chủ ghi -> giữ nguyên; 'YYYY-MM-DD' -> giữ nguyên
// Chỉ đổi cách HIỂN THỊ; giá trị gửi lên máy chủ hoặc so sánh vẫn dùng chuỗi gốc.
const UTC_SPACE = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})$/;
const ISO_TZ = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(Z|[+-]\d{2}:?\d{2})$/;
const p2 = (n) => String(n).padStart(2, '0');
// -> 'YYYY-MM-DDTHH:MM:SS' giờ Việt Nam; chuỗi không mang múi giờ rõ ràng thì trả nguyên
export function toVn(s) {
  const t = String(s ?? '').trim();
  const m = UTC_SPACE.exec(t) || ISO_TZ.exec(t);
  if (!m || +m[2] < 1 || +m[2] > 12 || +m[3] < 1 || +m[3] > 31 || +m[4] > 23 || +m[5] > 59 || +(m[6] || 0) > 59) return t;
  let ms = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0));
  if (m[7] && m[7] !== 'Z') ms -= (m[7][0] === '-' ? -1 : 1) * (+m[7].slice(1, 3) * 60 + +m[7].slice(-2)) * 60e3;
  const x = new Date(ms + 7 * 3600e3);
  return `${x.getUTCFullYear()}-${p2(x.getUTCMonth() + 1)}-${p2(x.getUTCDate())}T${p2(x.getUTCHours())}:${p2(x.getUTCMinutes())}:${p2(x.getUTCSeconds())}`;
}

// "2026-12-21T09:30:00" -> "2026-12-21 09:30"; "2026-12-21 02:30:00" (UTC) -> "2026-12-21 09:30"
export const date = (s) => (s ? toVn(s).replace('T', ' ').slice(0, 16) : '');

// "2026-12-21T09:30:00" -> "2026-12-21"; "2026-12-21 20:00:00" (UTC) -> "2026-12-22"
export const day = (s) => (s ? toVn(s).slice(0, 10) : '');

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
