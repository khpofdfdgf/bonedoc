// Đổi giờ lưu trong cơ sở dữ liệu sang giờ Việt Nam (UTC+7, không có giờ mùa hè) để xuất CSV / PDF / email. Hàm thuần, không phụ thuộc múi giờ của tiến trình.
//
// Quy ước lưu (đã kiểm trên toàn mã):
//   'YYYY-MM-DD HH:MM:SS'      có dấu cách, có giây = UTC (CURRENT_TIMESTAMP, datetime('now'))
//   'YYYY-MM-DDTHH:MM[:SS]Z'   hoặc có độ lệch +hh:mm  = UTC / có múi giờ (toISOString())
//   'YYYY-MM-DDTHH:MM[:SS]'    chữ T, không Z = giờ địa phương do mã tự ghi (giữ nguyên)
//   'YYYY-MM-DD'               chỉ ngày (giữ nguyên)
// shortcut: chuỗi có dấu cách nhưng không có giây ('YYYY-MM-DD HH:MM') coi là giờ địa phương, vì SQLite luôn ghi giây; cần khác thì sửa UTC_SPACE.
const VN_OFFSET_MS = 7 * 3600e3;
const UTC_SPACE = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})$/;
const ISO_TZ = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(Z|[+-]\d{2}:?\d{2})$/;
const p2 = (n) => String(n).padStart(2, '0');

// -> mốc thời gian (ms) nếu chuỗi mang múi giờ rõ ràng (UTC / có Z / có độ lệch), ngược lại null
function utcMs(s) {
  const t = String(s ?? '').trim();
  const m = UTC_SPACE.exec(t) || ISO_TZ.exec(t);
  if (!m || +m[2] < 1 || +m[2] > 12 || +m[3] < 1 || +m[3] > 31 || +m[4] > 23 || +m[5] > 59 || +(m[6] || 0) > 59) return null;
  if (m[7] === undefined) return Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]);
  const base = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0));
  if (m[7] === 'Z') return base;
  const off = (m[7][0] === '-' ? -1 : 1) * (+m[7].slice(1, 3) * 60 + +m[7].slice(-2)) * 60e3;
  return base - off;
}

const isUtc = (s) => utcMs(s) !== null && !Number.isNaN(utcMs(s));

// Mốc ms -> 'YYYY-MM-DDTHH:MM:SS' giờ Việt Nam
function vnIso(ms) {
  const x = new Date(ms + VN_OFFSET_MS);
  return `${x.getUTCFullYear()}-${p2(x.getUTCMonth() + 1)}-${p2(x.getUTCDate())}T${p2(x.getUTCHours())}:${p2(x.getUTCMinutes())}:${p2(x.getUTCSeconds())}`;
}

// -> chuỗi giờ địa phương dạng 'YYYY-MM-DDTHH:MM:SS'. Giờ UTC được đổi sang +07; giờ địa phương và ngày giữ nguyên; rỗng -> ''.
function toVn(s) {
  const ms = utcMs(s);
  if (ms === null || Number.isNaN(ms)) return s == null ? '' : String(s);
  return vnIso(ms);
}

// -> 'YYYY-MM-DD HH:MM' (hoặc 'YYYY-MM-DD HH:MM:SS' khi seconds) theo giờ Việt Nam; chuỗi chỉ có ngày -> trả ngày
function vnStamp(s, { seconds = false } = {}) {
  const v = toVn(s);
  if (!v) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return v;
  return v.replace('T', ' ').slice(0, seconds ? 19 : 16);
}

// -> 'YYYY-MM-DD' theo giờ Việt Nam
const vnDay = (s) => toVn(s).slice(0, 10);

// Giờ Việt Nam hiện tại, dạng 'YYYY-MM-DDTHH:MM:SS' (không phụ thuộc TZ của tiến trình)
const vnNow = (now = Date.now()) => vnIso(+now);

module.exports = { VN_OFFSET_MS, isUtc, utcMs, toVn, vnStamp, vnDay, vnNow };
