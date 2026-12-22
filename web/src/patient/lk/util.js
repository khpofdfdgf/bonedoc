import { toVn } from '../../lib/format.js';
// Tiện ích nhóm LK. Thời điểm từ máy chủ là UTC (ISO có Z, hoặc 'YYYY-MM-DD HH:MM:SS' của SQLite): đổi sang giờ Việt Nam (+07) khi hiển thị, như date() của lib/format.js.
// -> 'YYYY-MM-DD[THH:MM:SS]' giờ Việt Nam, hoặc null khi không đọc được.
const vn = (s) => { if (!s) return null; const v = toVn(s); return /^\d{4}-\d{2}-\d{2}/.test(v) ? v : null; };
// 'dd/mm/yyyy'
export const dmyLocal = (s) => { const v = vn(s); return v ? `${v.slice(8, 10)}/${v.slice(5, 7)}/${v.slice(0, 4)}` : ''; };
// 'dd/mm/yyyy HH:mm' (chuỗi chỉ có ngày thì chỉ trả ngày)
export const dtLocal = (s) => { const v = vn(s); return v ? `${dmyLocal(s)}${/^.{10}T\d{2}:\d{2}/.test(v) ? ' ' + v.slice(11, 16) : ''}` : ''; };
// Mã phòng khám + mã nhận hồ sơ từ chuỗi quét/dán: nhận cả URL '.../app#link_claim?c=PK001-XXXX' lẫn mã trần.
export const claimFromText = (t) => {
  const s = String(t || '').trim();
  const m = /[?&]c=([A-Za-z0-9-]+)/.exec(s);
  return (m ? m[1] : s).toUpperCase().replace(/\s+/g, '');
};
