// Trang web công khai (Đợt 6). Máy chủ trả web/dist/site.html cho các đường dẫn dưới đây và chèn thẻ <head> cho SEO
// (tiêu đề, mô tả, canonical, Open Graph, JSON-LD) vào chỗ <!--SITE_HEAD--> (không có thì chèn trước </head>):
//   /pk/<MÃ>[/<trang>[/<mục>]]   trang web của một phòng khám           section 'clinic'   (nhóm PK, mô-đun phòng khám site)
//   /phan-mem[/<trang>]          giới thiệu phần mềm, bảng giá, dùng thử section 'software' (nhóm PM)
//   /tai-app                     tải / cài app bệnh nhân                 section 'getapp'   (nhóm APP)
// Giao diện (web/src/site/main.jsx) chọn phần theo cùng quy tắc (web/src/site/common/route.js; tests/site-foundation.test.js so khớp hai bên).
//
// Nhà cung cấp theo section, mô-đun nền tảng đăng ký qua pctx.site.register(section, { meta, urls }):
//   meta({ section, code, page, sub, origin }) -> { title, description?, image?, jsonld?, noindex?, status? } | null   (null = 404)
//   urls({ origin }) -> ['/phan-mem', '/phan-mem/bang-gia', ...]   (đưa vào sitemap.xml)
// Phần 'clinic' có sẵn ở đây: gọi ctx.services.site.publicMeta({ page, sub, origin }) và .sitemap() của mô-đun phòng khám
// (trả null = chưa bật trang web hoặc trang không có -> 404; chưa có mô-đun -> chỉ tên phòng khám, noindex).
// /robots.txt và /sitemap.xml cũng do đây trả. Mọi giá trị chèn vào HTML đều được thoát; JSON-LD thoát '<', '>', '&'.
// Gốc cho canonical / sitemap: biến môi trường PUBLIC_URL (vd. https://bonedoc.vn), không có thì lấy Host của yêu cầu.
const fs = require('node:fs');
const path = require('node:path');

const CODE = /^[A-Za-z0-9]{3,12}$/;
const SLUG = /^[a-z0-9-]{1,60}$/;     // trang con và mục: chữ thường không dấu, số, gạch nối (vd. dich-vu, bac-si)
const HOST = /^[A-Za-z0-9.-]+(:\d{1,5})?$/;
const ORIGIN = /^https?:\/\/[A-Za-z0-9.-]+(:\d{1,5})?$/;

// Đường dẫn -> { section, code, page, sub } hoặc null (không phải trang công khai).
function matchSite(pathname) {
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

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clip = (s, n) => { const t = String(s ?? '').replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n - 1) + '…' : t; };
const ldJson = (o) => JSON.stringify(o).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026')
  .replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');

// Thẻ <head> từ meta. url = địa chỉ đầy đủ của trang (canonical), origin = gốc (ảnh og:image là đường dẫn tương đối).
function headTags(meta, { url, origin } = {}) {
  const title = clip(meta.title || 'Bonedoc', 120), desc = clip(meta.description || '', 300), t = [];
  t.push(`<title>${esc(title)}</title>`);
  if (desc) t.push(`<meta name="description" content="${esc(desc)}">`);
  if (meta.noindex) t.push('<meta name="robots" content="noindex">');
  else if (url) t.push(`<link rel="canonical" href="${esc(url)}">`);
  t.push('<meta property="og:type" content="website">', '<meta property="og:locale" content="vi_VN">', `<meta property="og:title" content="${esc(title)}">`);
  if (desc) t.push(`<meta property="og:description" content="${esc(desc)}">`);
  if (url) t.push(`<meta property="og:url" content="${esc(url)}">`);
  if (origin && typeof meta.image === 'string' && /^\/[A-Za-z0-9/_.?=&%-]{1,300}$/.test(meta.image)) t.push(`<meta property="og:image" content="${esc(origin + meta.image)}">`);
  if (meta.jsonld && typeof meta.jsonld === 'object') t.push(`<script type="application/ld+json">${ldJson(meta.jsonld)}</script>`);
  return t.join('\n  ');
}

const SOFTWARE_PAGES = {
  '': { title: 'Bonedoc - Phần mềm quản lý phòng khám', description: 'Phần mềm quản lý phòng khám nhiều cơ sở: tiếp đón, khám bệnh, kê đơn, xét nghiệm, chẩn đoán hình ảnh, nhà thuốc, thu ngân, app cho người bệnh, nhân viên và đối tác.' },
  'bang-gia': { title: 'Bảng giá - Bonedoc', description: 'Các gói thuê bao phần mềm quản lý phòng khám Bonedoc: tính năng, số cơ sở, số tài khoản và giá theo tháng, theo năm.' },
  'dung-thu': { title: 'Đăng ký dùng thử - Bonedoc', description: 'Đăng ký dùng thử phần mềm quản lý phòng khám Bonedoc. Chúng tôi liên hệ lại để tạo phòng khám dùng thử cho bạn.' },
};

function createSite({ dirs, tenants, SEC = {}, log = () => {} }) {
  const providers = {};
  const register = (section, p) => { providers[section] = { ...(providers[section] || {}), ...p }; };

  register('software', {
    meta: ({ page }) => SOFTWARE_PAGES[page] ?? null,
    urls: () => Object.keys(SOFTWARE_PAGES).map((k) => (k ? '/phan-mem/' + k : '/phan-mem')),
  });
  register('getapp', {
    meta: () => ({ title: 'Tải app Bonedoc cho người bệnh', description: 'Cài app Bonedoc trên điện thoại Android, iPhone hoặc máy tính để đặt khám, xem kết quả, đơn thuốc và nhắc tái khám.' }),
    urls: () => ['/tai-app'],
  });
  const HIDDEN = new Set(['suspended', 'closed']);
  register('clinic', {
    meta: ({ code, page, sub, origin }) => {
      const row = tenants.rowOf(code);
      if (!row || HIDDEN.has(row.status)) return null;
      let m;
      try { m = tenants.call(row.code, (services) => (services.site?.publicMeta ? services.site.publicMeta({ page, sub, origin }) : undefined)); }
      catch (e) { log('[trang web] meta', row.code, e.message); return { title: row.name, noindex: true }; }
      if (m === null) return null;
      if (m === undefined) return page ? null : { title: row.name, noindex: true };
      return m;
    },
    urls: () => {
      const out = [];
      for (const t of tenants.list()) {
        if (HIDDEN.has(t.status)) continue;
        try {
          const pages = tenants.call(t.code, (services) => services.site?.sitemap?.() ?? null);
          if (Array.isArray(pages)) for (const pg of pages) if (pg === '' || SLUG.test(pg)) out.push(`/pk/${t.code}${pg ? '/' + pg : ''}`);
        } catch (e) { log('[trang web] sitemap', t.code, e.message); }
      }
      return out;
    },
  });

  // Chạy thật (giống PROD của core/app.js) mà chưa đặt PUBLIC_URL: không lấy Host của yêu cầu cho canonical / sitemap
  // (Host giả + bộ đệm phía trước không phân theo Host có thể làm hỏng các trang được cache). Báo một lần khi khởi động.
  const prod = () => process.env.NODE_ENV === 'production' || !!process.env.HTTPS;
  const envOrigin = () => { const env = String(process.env.PUBLIC_URL || '').replace(/\/+$/, ''); return ORIGIN.test(env) ? env : null; };
  if (prod() && !envOrigin()) log('[trang web] Chưa đặt PUBLIC_URL (vd. https://bonedoc.vn): trang công khai sẽ không có canonical và sitemap.xml.');
  const originOf = (req) => {
    const env = envOrigin();
    if (env) return env;
    if (prod()) return null;
    const host = String(req.headers.host || '');
    if (!HOST.test(host)) return null;
    const https = req.headers['x-forwarded-proto'] === 'https';
    return `${https ? 'https' : 'http'}://${host}`;
  };

  // Khuôn site.html: tệp đầu tiên có trong dirs, đọc lại khi tệp đổi.
  let tpl = null;
  const template = () => {
    for (const d of [].concat(dirs).filter(Boolean)) {
      const f = path.join(path.resolve(d), 'site.html');
      let st; try { st = fs.statSync(f); } catch { continue; }
      if (!tpl || tpl.file !== f || tpl.mtime !== st.mtimeMs) tpl = { file: f, mtime: st.mtimeMs, html: fs.readFileSync(f, 'utf8') };
      return tpl.html;
    }
    return null;
  };
  const inject = (html, head) => (html.includes('<!--SITE_HEAD-->') ? html.replace('<!--SITE_HEAD-->', () => head) : html.replace('</head>', () => `  ${head}\n</head>`));

  const sendText = (res, req, code, type, body, cache = 'no-cache') => {
    res.writeHead(code, { 'Content-Type': type, 'Cache-Control': cache, ...SEC });
    res.end(req.method === 'HEAD' ? undefined : body);
  };

  function page(req, res, m) {
    const html = template();
    if (!html) return sendText(res, req, 503, 'text/html; charset=utf-8', '<!doctype html><meta charset="utf-8"><title>Chưa dựng giao diện</title><p>Chưa dựng giao diện (web/dist/site.html). Chạy: cd web; npm.cmd run build</p>', 'no-store');
    const origin = originOf(req), prov = providers[m.section];
    let meta = null;
    try { meta = prov?.meta ? prov.meta({ ...m, origin }) : null; } catch (e) { log('[trang web]', m.section, e.message); meta = { title: 'Bonedoc', noindex: true, status: 500 }; }
    const status = meta ? (Number.isInteger(meta.status) ? meta.status : 200) : 404;
    if (!meta) meta = { title: 'Không tìm thấy trang - Bonedoc', noindex: true };
    const rel = m.section === 'clinic' ? `/pk/${m.code}${m.page ? '/' + m.page : ''}${m.sub ? '/' + m.sub : ''}`
      : m.section === 'software' ? `/phan-mem${m.page ? '/' + m.page : ''}` : '/tai-app';
    const head = headTags(meta, { url: origin && status === 200 ? origin + rel : null, origin });
    return sendText(res, req, status, 'text/html; charset=utf-8', inject(html, head));
  }

  function robots(req, res) {
    const origin = originOf(req);
    const lines = ['User-agent: *', 'Allow: /pk/', 'Allow: /phan-mem', 'Allow: /tai-app', 'Allow: /assets/', 'Allow: /favicon.svg', 'Disallow: /'];
    if (origin) lines.push('', `Sitemap: ${origin}/sitemap.xml`);
    return sendText(res, req, 200, 'text/plain; charset=utf-8', lines.join('\n') + '\n', 'public, max-age=3600');
  }

  // Danh sách đường dẫn (không gồm gốc) giữ 10 phút cho MỌI Host: đổi Host liên tục không bắt mở lại CSDL từng phòng khám.
  let smCache = null;   // { at, urls }
  function sitemap(req, res) {
    const origin = originOf(req);
    if (!origin) return sendText(res, req, 404, 'text/plain; charset=utf-8', '404');
    if (!smCache || Date.now() - smCache.at > 600e3) {
      const urls = [];
      for (const [section, p] of Object.entries(providers)) {
        try { for (const u of [].concat(p.urls?.({ origin }) ?? [])) if (typeof u === 'string' && matchSite(u)) urls.push(u); }
        catch (e) { log('[trang web] sitemap', section, e.message); }
      }
      smCache = { at: Date.now(), urls: [...new Set(urls)] };
    }
    const body = smCache.urls.map((u) => `  <url><loc>${esc(origin + u)}</loc></url>`).join('\n');
    const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${body}\n</urlset>\n`;
    return sendText(res, req, 200, 'application/xml; charset=utf-8', xml, 'public, max-age=600');
  }

  // true = đã trả lời yêu cầu này
  function handle(req, res, url) {
    if (req.method !== 'GET' && req.method !== 'HEAD') return false;
    if (url.pathname === '/robots.txt') { robots(req, res); return true; }
    if (url.pathname === '/sitemap.xml') { sitemap(req, res); return true; }
    const m = matchSite(url.pathname);
    if (!m) return false;
    page(req, res, m);
    return true;
  }

  return { register, handle, matchSite, headTags };
}

module.exports = { createSite, matchSite, headTags, esc };
