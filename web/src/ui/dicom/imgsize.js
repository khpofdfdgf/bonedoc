// Đọc kích thước PNG (IHDR) / JPEG (SOF) từ byte đầu tệp, để từ chối ảnh "bom giải nén" TRƯỚC khi createImageBitmap.
// Giữ cùng giới hạn với máy chủ (modules/imaging/dicom.js: MAX_PIXELS).
export const MAX_PIXELS = 100e6;

// u8: Uint8Array -> { w, h } hoặc null nếu không đọc được.
export function imageSize(u8) {
  const n = u8.length;
  if (n > 24 && u8[0] === 0x89 && u8[1] === 0x50) {
    if (u8[12] !== 0x49 || u8[13] !== 0x48 || u8[14] !== 0x44 || u8[15] !== 0x52) return null;
    const r = (o) => ((u8[o] << 24) | (u8[o + 1] << 16) | (u8[o + 2] << 8) | u8[o + 3]) >>> 0;
    return { w: r(16), h: r(20) };
  }
  if (u8[0] !== 0xFF || u8[1] !== 0xD8) return null;
  let p = 2;
  while (p + 4 <= n) {
    if (u8[p] !== 0xFF) { p++; continue; }
    const m = u8[p + 1];
    if (m === 0xFF) { p++; continue; }
    if (m === 0xD8 || m === 0x01 || m === 0 || (m >= 0xD0 && m <= 0xD7)) { p += 2; continue; }
    if (m === 0xD9 || m === 0xDA) return null;
    const len = (u8[p + 2] << 8) | u8[p + 3];
    if (m >= 0xC0 && m <= 0xCF && m !== 0xC4 && m !== 0xC8 && m !== 0xCC) {
      if (p + 9 > n) return null;
      return { h: (u8[p + 5] << 8) | u8[p + 6], w: (u8[p + 7] << 8) | u8[p + 8] };
    }
    if (len < 2) return null;
    p += 2 + len;
  }
  return null;
}

// Ném Error(tiếng Việt) nếu ảnh quá lớn hoặc không đọc được kích thước; expect = { rows, cols } nếu phải khớp DICOM.
export function assertImageSize(u8, expect) {
  const s = imageSize(u8);
  if (!s) throw new Error('Không đọc được kích thước ảnh.');
  if (!s.w || !s.h || s.w * s.h > MAX_PIXELS) throw new Error('Ảnh quá lớn để xem trên trình duyệt.');
  if (expect && (s.w !== expect.cols || s.h !== expect.rows)) throw new Error('Kích thước ảnh JPEG không khớp ảnh DICOM.');
}
