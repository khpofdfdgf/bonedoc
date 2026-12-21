// Giờ từ máy chủ có 2 dạng: cột mặc định CURRENT_TIMESTAMP của SQLite là giờ UTC 'YYYY-MM-DD HH:MM:SS' (dấu cách, không múi giờ);
// giờ máy chủ tự ghi theo giờ địa phương là 'YYYY-MM-DDTHH:mm'. Hàm thuần (không React), dùng được cả trong kiểm thử node.
export const SQLITE_UTC = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/;
// -> mốc thời gian (ms) đúng cho cả hai dạng; không đọc được -> NaN
export const tsMs = (s) => { if (!s) return NaN; const t = String(s); return Date.parse(SQLITE_UTC.test(t) ? t.replace(' ', 'T') + 'Z' : t); };
// -> 'YYYY-MM-DD HH:mm' theo giờ máy (chuỗi không đọc được thì cắt như cũ)
export const localStamp = (s) => {
  const t = tsMs(s);
  if (!Number.isFinite(t)) return s ? String(s).replace('T', ' ').slice(0, 16) : '';
  const d = new Date(t);
  return `${d.toLocaleDateString('sv-SE')} ${d.toTimeString().slice(0, 5)}`;
};
