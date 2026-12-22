// Đường dẫn trang web công khai (Đợt 6). CÙNG quy tắc với core/site-html.js matchSite (tests/site-foundation.test.js so khớp hai bên).
//   /pk/<MÃ>[/<trang>[/<mục>]]  -> { section: 'clinic', code, page, sub }
//   /phan-mem[/<trang>]         -> { section: 'software', page }
//   /tai-app                    -> { section: 'getapp' }
// Trang con và mục: chữ thường không dấu, số, gạch nối (vd. dich-vu, bac-si). Mỗi trang là một lần tải trang thật
// (thẻ <a href>), để máy chủ chèn đúng tiêu đề/mô tả cho máy tìm kiếm.
const CODE = /^[A-Za-z0-9]{3,12}$/;
const SLUG = /^[a-z0-9-]{1,60}$/;

export function matchSite(pathname) {
  let p = String(pathname || '/');
  if (p.length > 1) p = p.replace(/\/+$/, '');
  let m;
  if ((m = /^\/pk\/([^/]+)(?:\/([^/]+)(?:\/([^/]+))?)?$/.exec(p))) {
    if (!CODE.test(m[1]) || (m[2] && !SLUG.test(m[2])) || (m[3] && !SLUG.test(m[3]))) return null;
    return { section: 'clinic', code: m[1].toUpperCase(), page: m[2] || '', sub: m[3] || '' };
  }
  if ((m = /^\/phan-mem(?:\/([^/]+))?$/.exec(p))) {
    if (m[1] && !SLUG.test(m[1])) return null;
    return { section: 'software', code: null, page: m[1] || '', sub: '' };
  }
  if (p === '/tai-app') return { section: 'getapp', code: null, page: '', sub: '' };
  return null;
}

export const clinicPath = (code, page = '', sub = '') => `/pk/${code}${page ? '/' + page : ''}${sub ? '/' + sub : ''}`;
export const softwarePath = (page = '') => `/phan-mem${page ? '/' + page : ''}`;
export const GETAPP_PATH = '/tai-app';
// App người bệnh (PWA, src/patient) và trang đặt lịch sẵn có của phòng khám (src/standalone/booking)
export const APP_PATH = '/app';
export const bookingPath = (code) => `/modules/reception_booking.html?clinic=${encodeURIComponent(code)}`;
