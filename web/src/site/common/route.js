// Đường dẫn trang web công khai (Đợt 6, mở rộng Đợt 9). CÙNG quy tắc với core/site-html.js matchSite (tests/site-foundation.test.js so khớp hai bên).
//   /pk/<MÃ>[/<trang>[/<mục>]]      -> { section: 'clinic', code, page, sub }
//   / , /phan-mem[/<trang>[/<mục>]] -> { section: 'software', page, sub }   (gốc / = trang giới thiệu; /phan-mem chuyển về /)
//   /huong-dan[/<nhóm>[/<bài>]]     -> { section: 'guide', page, sub }
//   /khao-sat/<MÃ>/<mã phiếu>       -> { section: 'survey', code, page: mã phiếu }
//   /tai-app                        -> { section: 'getapp' }
// Trang con và mục: chữ thường không dấu, số, gạch nối (vd. dich-vu, bac-si). Mỗi trang là một lần tải trang thật
// (thẻ <a href>), để máy chủ chèn đúng tiêu đề/mô tả và nội dung dựng sẵn cho máy tìm kiếm.
const CODE = /^[A-Za-z0-9]{3,12}$/;
const SLUG = /^[a-z0-9-]{1,60}$/;
const TOKEN = /^[A-Za-z0-9_-]{16,128}$/;

const two = (re, p) => { const m = re.exec(p); if (!m) return undefined; if ((m[1] && !SLUG.test(m[1])) || (m[2] && !SLUG.test(m[2]))) return null; return { page: m[1] || '', sub: m[2] || '' }; };

// Trang ở tên miền riêng của phòng khám: máy chủ chèn <meta name="bonedoc-clinic" content="MÃ"> (core/site-html.js handleCustom).
// Khi đó trang của phòng khám nằm ở gốc (/, /dich-vu, /bac-si/<mục>...) thay vì /pk/<MÃ>/...
const ownMeta = typeof document !== 'undefined' ? document.querySelector('meta[name="bonedoc-clinic"]') : null;
export const OWN_CLINIC = ownMeta && CODE.test(ownMeta.content || '') ? ownMeta.content.toUpperCase() : null;
const OWN_PAGES = new Set(['dich-vu', 'bac-si', 'tin', 'lien-he']);

export function matchSite(pathname) {
  let p = String(pathname || '/');
  if (p.length > 1) p = p.replace(/\/+$/, '');
  let m;
  if (OWN_CLINIC && (m = /^\/(?:([a-z0-9-]{1,60})(?:\/([a-z0-9-]{1,60}))?)?$/.exec(p)) && (!m[1] || OWN_PAGES.has(m[1]))) {
    return { section: 'clinic', code: OWN_CLINIC, page: m[1] || '', sub: m[2] || '' };
  }
  if ((m = /^\/pk\/([^/]+)(?:\/([^/]+)(?:\/([^/]+))?)?$/.exec(p))) {
    if (!CODE.test(m[1]) || (m[2] && !SLUG.test(m[2])) || (m[3] && !SLUG.test(m[3]))) return null;
    return { section: 'clinic', code: m[1].toUpperCase(), page: m[2] || '', sub: m[3] || '' };
  }
  let t;
  if ((t = two(/^\/phan-mem(?:\/([^/]+)(?:\/([^/]+))?)?$/, p)) !== undefined) return t && { section: 'software', code: null, ...t };
  if ((t = two(/^\/huong-dan(?:\/([^/]+)(?:\/([^/]+))?)?$/, p)) !== undefined) return t && { section: 'guide', code: null, ...t };
  if ((m = /^\/khao-sat\/([^/]+)\/([^/]+)$/.exec(p))) {
    if (!CODE.test(m[1]) || !TOKEN.test(m[2])) return null;
    return { section: 'survey', code: m[1].toUpperCase(), page: m[2], sub: '' };
  }
  if (p === '/tai-app') return { section: 'getapp', code: null, page: '', sub: '' };
  if (p === '/') return { section: 'software', code: null, page: '', sub: '' };   // gốc luôn là trang giới thiệu phần mềm
  return null;
}

const tail = (page, sub) => (page ? '/' + page : '') + (page && sub ? '/' + sub : '');
export const clinicPath = (code, page = '', sub = '') => (OWN_CLINIC && String(code).toUpperCase() === OWN_CLINIC ? tail(page, sub) || '/' : `/pk/${code}${tail(page, sub)}`);
export const softwarePath = (page = '', sub = '') => (page ? `/phan-mem${tail(page, sub)}` : '/');   // trang giới thiệu ở gốc
// Phần mềm nhân viên trên máy tính (đăng nhập phòng khám). Cùng giá trị với STAFF_PATH ở core/app.js.
export const STAFF_PATH = '/quan-ly';
export const guidePath = (group = '', article = '') => `/huong-dan${tail(group, article)}`;
export const surveyPath = (code, token) => `/khao-sat/${code}/${token}`;
export const GETAPP_PATH = '/tai-app';
// App người bệnh (PWA, src/patient) và trang đặt lịch sẵn có của phòng khám (src/standalone/booking)
export const APP_PATH = '/app';
export const bookingPath = (code) => `/modules/reception_booking.html?clinic=${encodeURIComponent(code)}`;
