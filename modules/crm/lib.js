// Phần thuần của CRM (không CSDL): giờ Việt Nam, bỏ dấu, bộ lọc từ khóa quảng cáo, giới hạn độ dài tin quảng cáo SMS.
// Giờ Việt Nam cố định UTC+7 (không có giờ mùa hè), nên không phụ thuộc múi giờ của máy chủ.
const VN_MS = 7 * 3600e3;
const pad = (n) => String(n).padStart(2, '0');
const vn = (d) => new Date(d.getTime() + VN_MS);   // đọc bằng getUTC* để ra giờ Việt Nam
const localDate = (d = new Date()) => { const x = vn(d); return `${x.getUTCFullYear()}-${pad(x.getUTCMonth() + 1)}-${pad(x.getUTCDate())}`; };
const localIso = (d = new Date()) => { const x = vn(d); return `${localDate(d)}T${pad(x.getUTCHours())}:${pad(x.getUTCMinutes())}`; };
const hhmm = (d) => { const x = vn(d); return `${pad(x.getUTCHours())}:${pad(x.getUTCMinutes())}`; };
const addDays = (d, n) => new Date(d.getTime() + n * 86400e3);
// Thời điểm "giờ:phút" (giờ Việt Nam) của ngày chứa d, cộng thêm plusDays ngày.
const atVn = (d, h, m, plusDays = 0) => { const x = vn(d); return new Date(Date.UTC(x.getUTCFullYear(), x.getUTCMonth(), x.getUTCDate() + plusDays, h, m) - VN_MS); };
const inWindow = (d, w) => hhmm(d) >= w.from && hhmm(d) < w.to;
const nextWindow = (d, w) => {
  if (inWindow(d, w)) return d;
  return atVn(d, Number(w.from.slice(0, 2)), Number(w.from.slice(3, 5)), hhmm(d) < w.from ? 0 : 1);
};
// Khung yên tĩnh (tin chăm sóc): "21:00-07:00" (qua nửa đêm được). Rỗng = tắt.
const parseQuiet = (v) => { const m = /^(\d{2}:\d{2})-(\d{2}:\d{2})$/.exec(String(v ?? '')); return m ? [m[1], m[2]] : null; };
const inQuiet = (d, w) => { if (!w) return false; const t = hhmm(d); return w[0] > w[1] ? (t >= w[0] || t < w[1]) : (t >= w[0] && t < w[1]); };
const afterQuiet = (d, w) => {   // giờ kết thúc khung yên tĩnh gần nhất sau d
  const t = hhmm(d), end = [Number(w[1].slice(0, 2)), Number(w[1].slice(3, 5))];
  return atVn(d, end[0], end[1], (w[0] > w[1] && t >= w[0]) ? 1 : 0);
};

const noAccent = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D');
// Tin quảng cáo SMS: cổng thêm "QC" và dòng từ chối vào cuối, mà cổng chỉ nhận tối đa 459 ký tự không dấu -> nội dung soạn tối đa 370.
const SMS_AD_MAX = 370;
const adTooLong = (text) => noAccent(text).length > SMS_AD_MAX;

// Từ khóa quảng cáo: tin chăm sóc không được chứa. Không phân biệt hoa thường, có dấu hoặc không dấu.
// Từ dễ trùng khi bỏ dấu (giảm / giám, quà / qua, tặng / tăng): chỉ bắt dạng có dấu, hoặc dạng không dấu viết đúng như vậy trong tin
// (không bắt "giám đốc", "tăng cường"). Các từ còn lại bắt cả khi gõ lẫn dấu.
const AD_TERMS = ['khuyến mãi', 'khuyến mại', 'giảm', 'voucher', 'ưu đãi', 'quà', 'tặng', 'miễn phí', 'combo'];
const AD_AMBIGUOUS = new Set(['giảm', 'quà', 'tặng']);
const wordRe = (t) => new RegExp(`(?<![\\p{L}\\p{N}])${t}(?![\\p{L}\\p{N}])`, 'u');   // t chỉ gồm chữ và dấu cách
const adTerms = (text) => {
  const raw = String(text ?? '').toLowerCase().normalize('NFC'), plain = noAccent(raw);
  const hit = new Set();
  if (raw.includes('%')) hit.add('%');
  for (const t of AD_TERMS) {
    const p = noAccent(t);
    if (wordRe(t).test(raw) || wordRe(p).test(raw) || (!AD_AMBIGUOUS.has(t) && wordRe(p).test(plain))) hit.add(t);
  }
  return [...hit];
};

module.exports = { localDate, localIso, hhmm, addDays, atVn, inWindow, nextWindow, parseQuiet, inQuiet, afterQuiet, noAccent, SMS_AD_MAX, adTooLong, adTerms };
