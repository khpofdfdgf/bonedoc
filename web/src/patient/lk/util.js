// Tiện ích nhóm LK. Thời điểm từ máy chủ là UTC (ISO có Z, hoặc 'YYYY-MM-DD HH:MM:SS' của SQLite): đổi sang giờ máy khi hiển thị.
const asDate = (s) => {
  if (!s) return null;
  let v = String(s);
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(v)) v = v.replace(' ', 'T') + 'Z';
  const d = new Date(v);
  return isNaN(d) ? null : d;
};
const p2 = (n) => String(n).padStart(2, '0');
// 'dd/mm/yyyy'
export const dmyLocal = (s) => { const d = asDate(s); return d ? `${p2(d.getDate())}/${p2(d.getMonth() + 1)}/${d.getFullYear()}` : ''; };
// 'dd/mm/yyyy HH:mm'
export const dtLocal = (s) => { const d = asDate(s); return d ? `${dmyLocal(s)} ${p2(d.getHours())}:${p2(d.getMinutes())}` : ''; };
// Mã phòng khám + mã nhận hồ sơ từ chuỗi quét/dán: nhận cả URL '.../app#link_claim?c=PK001-XXXX' lẫn mã trần.
export const claimFromText = (t) => {
  const s = String(t || '').trim();
  const m = /[?&]c=([A-Za-z0-9-]+)/.exec(s);
  return (m ? m[1] : s).toUpperCase().replace(/\s+/g, '');
};
