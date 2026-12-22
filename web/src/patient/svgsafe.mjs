// Lọc chặt SVG do máy chủ tạo (mã QR) trước khi chèn vào trang. Chỉ nhận chuỗi bắt đầu bằng <svg và kết thúc bằng </svg>;
// không hợp lệ thì trả false (không vẽ). Mã QR chỉ có <rect>, <path>: loại hẳn mọi thứ có thể chạy mã hoặc tải ngoài.
// File .mjs thuần (không React) để kiểm thử bằng node (tests/pa-notify-sec.test.js).
export function safeSvg(html) {
  if (typeof html !== 'string' || html.length > 200000) return false;
  const s = html.trim();
  if (!/^<svg[\s>]/i.test(s) || !/<\/svg>\s*$/i.test(s)) return false;
  if (/<\s*(script|foreignObject|iframe|object|embed|style|link|meta|base|form|input|animate|set|handler|listener)\b/i.test(s)) return false;
  if (/<!\s*(ENTITY|DOCTYPE|\[CDATA)/i.test(s)) return false;
  if (/&#|&(colon|tab|newline|lpar|rpar);/i.test(s)) return false;             // chữ mã hóa che javascript: / on...
  if (/(^|[\s/"'`<])on[a-z0-9_:-]*\s*=/i.test(s)) return false;                // mọi thuộc tính on* (cả "/onload=", "onload =", "<svg/onload=")
  if (/javascript\s*:|vbscript\s*:|data\s*:/i.test(s)) return false;
  for (const m of s.matchAll(/(?:xlink:)?href\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]*))/gi)) {   // href chỉ được trỏ nội bộ (#...)
    if (!String(m[1] ?? m[2] ?? m[3] ?? '').trim().startsWith('#')) return false;
  }
  if (/url\s*\(\s*["']?\s*(?!#)/i.test(s)) return false;                        // url(...) ngoài #
  return true;
}