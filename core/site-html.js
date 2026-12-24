// Trang web công khai (Đợt 6, mở rộng Đợt 9). Máy chủ trả web/dist/site.html cho các đường dẫn dưới đây và chèn:
//   - thẻ <head> cho SEO (tiêu đề, mô tả, canonical, Open Graph, JSON-LD) vào chỗ <!--SITE_HEAD--> (không có thì chèn trước </head>);
//   - NỘI DUNG dựng sẵn (meta.body) vào <!--SITE_BODY--> trong #root (không có thì vào <div id="root"></div>): máy tìm kiếm và người tắt
//     JavaScript vẫn đọc được; React vẽ đè khi chạy.
//   /pk/<MÃ>[/<trang>[/<mục>]]      trang web của một phòng khám           section 'clinic'   (mô-đun phòng khám site)
//   /phan-mem[/<trang>[/<mục>]]     giới thiệu phần mềm, tính năng, bài viết section 'software' (platform/modules/marketing.js, blog.js)
//   /huong-dan[/<nhóm>[/<bài>]]     hướng dẫn sử dụng                     section 'guide'    (platform/modules/guide.js)
//   /huong-dan/img/<tệp>            ảnh của bài hướng dẫn (png/jpg/webp)    provider.asset()
//   /khao-sat/<MÃ>/<mã phiếu>       phiếu khảo sát người bệnh (noindex)     section 'survey'   (ctx.services.survey của phòng khám)
//   /tai-app                        tải / cài app bệnh nhân                 section 'getapp'
// Giao diện (web/src/site/main.jsx) chọn phần theo cùng quy tắc (web/src/site/common/route.js; tests/site-foundation.test.js so khớp hai bên).
//
// Nhà cung cấp theo section, mô-đun nền tảng đăng ký qua pctx.site.register(section, { meta, urls, asset }):
//   meta({ section, code, page, sub, origin }) -> null (404) | {
//     title, description?, image? (đường dẫn /... cùng gốc), jsonld? (đối tượng hoặc mảng), noindex?, status?,
//     body? (HTML DỰNG SẴN, nhà cung cấp tự thoát / dùng core/md.js; nên dùng ssrPage() dưới đây),
//     redirect? ('/phan-mem/bai-viet/slug-moi': chuyển hướng 301, phải là đường dẫn công khai hợp lệ),
//     ogType? ('website' | 'article'), published?, modified? (ISO, cho bài viết) }
//   urls({ origin }) -> ['/', { loc: '/phan-mem/bai-viet/x', lastmod: '2026-12-22' }, ...]   (sitemap.xml)
//   asset(name) -> { type, body: Buffer } | null       (chỉ section 'guide': /huong-dan/img/<name>)
// Phần 'clinic' và 'survey' có sẵn ở đây: gọi dịch vụ của phòng khám (ctx.services.site.publicMeta / .sitemap, ctx.services.survey.publicMeta).
// /robots.txt và /sitemap.xml cũng do đây trả. Mọi giá trị chèn vào HTML đều được thoát; JSON-LD thoát '<', '>', '&'.
// Gốc cho canonical / sitemap: biến môi trường PUBLIC_URL (vd. https://bonedoc.vn), không có thì lấy Host của yêu cầu (chỉ khi chạy thử).
const fs = require('node:fs');
const path = require('node:path');
const { ipBucket } = require('./ipbucket');

const CODE = /^[A-Za-z0-9]{3,12}$/;
const SLUG = /^[a-z0-9-]{1,60}$/;          // trang con và mục: chữ thường không dấu, số, gạch nối (vd. dich-vu, bac-si)
const TOKEN = /^[A-Za-z0-9_-]{16,128}$/;   // mã phiếu khảo sát (dùng một lần)
const GUIDE_IMG = /^\/huong-dan\/img\/([a-z0-9][a-z0-9._-]{0,80}\.(?:png|jpe?g|webp))$/;
const HOST = /^[A-Za-z0-9.-]+(:\d{1,5})?$/;
const ORIGIN = /^https?:\/\/[A-Za-z0-9.-]+(:\d{1,5})?$/;
const ISO = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})?)?$/;
const MAX_BODY = 300000;

const two = (re, p) => { const m = re.exec(p); if (!m) return undefined; if ((m[1] && !SLUG.test(m[1])) || (m[2] && !SLUG.test(m[2]))) return null; return { page: m[1] || '', sub: m[2] || '' }; };

// Đường dẫn -> { section, code, page, sub } hoặc null (không phải trang công khai).
function matchSite(pathname) {
  let p = String(pathname || '/');
  if (p.length > 1) p = p.replace(/\/+$/, '');
  let m;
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
// Ngược lại của matchSite: { section, code, page, sub } -> đường dẫn.
function pathOf(m) {
  const tail = (m.page ? '/' + m.page : '') + (m.sub ? '/' + m.sub : '');
  if (m.section === 'clinic') return `/pk/${m.code}${tail}`;
  if (m.section === 'software') return m.page ? `/phan-mem${tail}` : '/';   // trang giới thiệu ở gốc, trang con ở /phan-mem/...
  if (m.section === 'guide') return `/huong-dan${tail}`;
  if (m.section === 'survey') return `/khao-sat/${m.code}/${m.page}`;
  return '/tai-app';
}

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clip = (s, n) => { const t = String(s ?? '').replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n - 1) + '…' : t; };
const ldJson = (o) => JSON.stringify(o).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026')
  .replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');

// Thẻ <head> từ meta. url = địa chỉ đầy đủ của trang (canonical), origin = gốc (ảnh og:image là đường dẫn tương đối).
function headTags(meta, { url, origin } = {}) {
  const title = clip(meta.title || 'Bonedoc', 120), desc = clip(meta.description || '', 300), t = [];
  const article = meta.ogType === 'article';
  t.push(`<title>${esc(title)}</title>`);
  if (desc) t.push(`<meta name="description" content="${esc(desc)}">`);
  if (meta.noindex) t.push('<meta name="robots" content="noindex">');
  else if (url) t.push(`<link rel="canonical" href="${esc(url)}">`);
  t.push(`<meta property="og:type" content="${article ? 'article' : 'website'}">`, '<meta property="og:locale" content="vi_VN">', `<meta property="og:title" content="${esc(title)}">`);
  if (desc) t.push(`<meta property="og:description" content="${esc(desc)}">`);
  if (url) t.push(`<meta property="og:url" content="${esc(url)}">`);
  const hasImg = !!origin && typeof meta.image === 'string' && /^\/[A-Za-z0-9/_.?=&%-]{1,300}$/.test(meta.image);
  if (hasImg) {
    t.push(`<meta property="og:image" content="${esc(origin + meta.image)}">`);
    // Ảnh chia sẻ tự dựng (/site/og/*.png, scripts/build-site-images.js) luôn 1200x630
    if (/^\/site\/og\/[a-z0-9-]+\.png$/.test(meta.image)) t.push('<meta property="og:image:width" content="1200">', '<meta property="og:image:height" content="630">');
  }
  t.push(`<meta name="twitter:card" content="${hasImg ? 'summary_large_image' : 'summary'}">`, `<meta name="twitter:title" content="${esc(title)}">`);
  if (desc) t.push(`<meta name="twitter:description" content="${esc(desc)}">`);
  if (hasImg) t.push(`<meta name="twitter:image" content="${esc(origin + meta.image)}">`);
  // Mã xác minh chủ sở hữu trang với Google Search Console / Bing Webmaster (trang chủ phòng khám, trang phần mềm)
  if (meta.verify && typeof meta.verify === 'object') {
    if (/^[A-Za-z0-9_-]{10,100}$/.test(String(meta.verify.google || ''))) t.push(`<meta name="google-site-verification" content="${esc(meta.verify.google)}">`);
    if (/^[A-Za-z0-9]{10,64}$/.test(String(meta.verify.bing || ''))) t.push(`<meta name="msvalidate.01" content="${esc(meta.verify.bing)}">`);
  }
  if (article && ISO.test(String(meta.published || ''))) t.push(`<meta property="article:published_time" content="${esc(meta.published)}">`);
  if (article && ISO.test(String(meta.modified || ''))) t.push(`<meta property="article:modified_time" content="${esc(meta.modified)}">`);
  if (meta.jsonld && typeof meta.jsonld === 'object') t.push(`<script type="application/ld+json">${ldJson(meta.jsonld)}</script>`);
  return t.join('\n  ');
}

// JSON-LD BreadcrumbList: items = [['Bonedoc', '/'], ['Tính năng', '/phan-mem/tinh-nang'], ...] (đường dẫn cùng gốc).
function crumbsLd(origin, items) {
  return { '@context': 'https://schema.org', '@type': 'BreadcrumbList',
    itemListElement: items.map(([name, p], k) => ({ '@type': 'ListItem', position: k + 1, name: clip(name, 110), ...(origin && p ? { item: origin + p } : {}) })) };
}

// Khung HTML dựng sẵn cho meta.body (mọi chữ được thoát, trừ `html` là HTML ĐÃ an toàn, vd. kết quả core/md.js render()).
//   ssrPage({ brand, home, nav: [{ href, label }], crumbs: [[label, href]], h1, lead, html, foot: [{ href, label }] })
const safePath = (h) => (typeof h === 'string' && /^\/[A-Za-z0-9/_.?=&%#-]{0,300}$/.test(h) && !h.startsWith('//') ? h : null);
function ssrPage({ brand = 'Bonedoc', home = '/', nav = [], crumbs = [], h1 = '', lead = '', html = '', foot = [] } = {}) {
  const link = (l) => (safePath(l.href) ? `<a href="${esc(l.href)}">${esc(l.label)}</a>` : esc(l.label));
  const out = [`<div class="sx-ssr">`, `<header class="sx-ssr-head"><a href="${esc(safePath(home) || '/')}"><b>${esc(brand)}</b></a>`];
  if (nav.length) out.push(`<nav aria-label="Các trang">${nav.map(link).join(' · ')}</nav>`);
  out.push('</header>', '<main id="sx-main" class="sx-ssr-main">');
  if (crumbs.length) out.push(`<nav class="sx-ssr-crumbs" aria-label="Đường dẫn">${crumbs.map(([label, href]) => link({ label, href })).join(' › ')}</nav>`);
  if (h1) out.push(`<h1>${esc(h1)}</h1>`);
  if (lead) out.push(`<p class="sx-ssr-lead">${esc(lead)}</p>`);
  if (html) out.push(String(html));
  out.push('</main>');
  if (foot.length) out.push(`<footer class="sx-ssr-foot">${foot.map(link).join(' · ')}</footer>`);
  out.push('</div>');
  return out.join('\n');
}

const SOFTWARE_PAGES = {
  '': { title: 'Bonedoc - Phần mềm quản lý phòng khám', description: 'Phần mềm quản lý phòng khám nhiều cơ sở: tiếp đón, khám bệnh, kê đơn, xét nghiệm, chẩn đoán hình ảnh, nhà thuốc, thu ngân, app cho người bệnh, nhân viên và đối tác.' },
  'bang-gia': { title: 'Bảng giá - Bonedoc', description: 'Các gói thuê bao phần mềm quản lý phòng khám Bonedoc: tính năng, số cơ sở, số tài khoản và giá theo tháng, theo năm.' },
  'dung-thu': { title: 'Đăng ký dùng thử - Bonedoc', description: 'Đăng ký dùng thử phần mềm quản lý phòng khám Bonedoc. Chúng tôi liên hệ lại để tạo phòng khám dùng thử cho bạn.' },
};
const IMG_TYPES = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp' };

function createSite({ dirs, tenants, SEC = {}, log = () => {}, ipOf = null, domains = null }) {
  const providers = {};
  const register = (section, p) => { providers[section] = { ...(providers[section] || {}), ...p }; };

  register('software', {
    meta: ({ page, sub }) => (sub ? null : SOFTWARE_PAGES[page] ?? null),
    urls: () => Object.keys(SOFTWARE_PAGES).map((k) => (k ? '/phan-mem/' + k : '/')),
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
          // phần tử: 'dich-vu' | 'dich-vu/kham-tong-quat' | { loc: 'dich-vu/x', lastmod } (tương đối với /pk/<MÃ>)
          if (Array.isArray(pages)) {
            for (const pg of pages) {
              const rel = typeof pg === 'string' ? pg : String(pg?.loc ?? '');
              if (rel !== '' && !rel.split('/').every((x) => SLUG.test(x))) continue;
              const loc = `/pk/${t.code}${rel ? '/' + rel : ''}`;
              out.push(typeof pg === 'string' ? loc : { loc, lastmod: pg.lastmod });
            }
          }
        } catch (e) { log('[trang web] sitemap', t.code, e.message); }
      }
      return out;
    },
  });
  // Phiếu khảo sát: luôn noindex; tiêu đề do phòng khám trả (ctx.services.survey.publicMeta({ token }) -> { title } | null = phiếu không còn dùng được).
  register('survey', {
    meta: ({ code, page }) => {
      const row = tenants.rowOf(code);
      if (!row || HIDDEN.has(row.status)) return null;
      let m;
      try { m = tenants.call(row.code, (services) => (services.survey?.publicMeta ? services.survey.publicMeta({ token: page }) : undefined)); }
      catch (e) { log('[trang web] khảo sát', row.code, e.message); m = undefined; }
      if (m === null) return { title: 'Phiếu khảo sát không còn dùng được', noindex: true, status: 404 };
      return { title: clip(m?.title || `Khảo sát ý kiến người bệnh - ${row.name}`, 120), noindex: true };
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
  const injectHead = (html, head) => (html.includes('<!--SITE_HEAD-->') ? html.replace('<!--SITE_HEAD-->', () => head) : html.replace('</head>', () => `  ${head}\n</head>`));
  const injectBody = (html, body) => {
    if (html.includes('<!--SITE_BODY-->')) return html.replace('<!--SITE_BODY-->', () => body);
    return body ? html.replace('<div id="root"></div>', () => `<div id="root">${body}</div>`) : html;
  };

  const send = (res, req, code, headers, body) => {
    res.writeHead(code, { 'Cache-Control': 'no-cache', ...SEC, ...headers });
    res.end(req.method === 'HEAD' ? undefined : body);
  };
  const sendText = (res, req, code, type, body, cache = 'no-cache') => send(res, req, code, { 'Content-Type': type, 'Cache-Control': cache }, body);

  // Trang ở tên miền riêng: ctx = { origin: 'https://<tên miền>', strip: '/pk/<MÃ>' } -> liên kết, canonical, JSON-LD bỏ /pk/<MÃ>.
  const cleaner = (strip) => {
    if (!strip) return (s) => s;
    const re = new RegExp(strip.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?=[/"\'?#<]|$)', 'g');
    return (s) => (typeof s === 'string' ? s.replace(re, (x, off, str) => (str[off + strip.length] === '/' ? '' : '/')) : s);
  };

  function page(req, res, m, ctx = {}) {
    const html = template();
    if (!html) return sendText(res, req, 503, 'text/html; charset=utf-8', '<!doctype html><meta charset="utf-8"><title>Chưa dựng giao diện</title><p>Chưa dựng giao diện (web/dist/site.html). Chạy: cd web; npm.cmd run build</p>', 'no-store');
    const origin = ctx.origin || originOf(req), prov = providers[m.section], clean = cleaner(ctx.strip);
    let meta = null;
    try { meta = prov?.meta ? prov.meta({ ...m, origin }) : null; } catch (e) { log('[trang web]', m.section, e.message); meta = { title: 'Bonedoc', noindex: true, status: 500 }; }
    if (meta && typeof meta.redirect === 'string') {
      const to = matchSite(meta.redirect.split('?')[0]);
      if (to && pathOf(to) !== pathOf(m)) return send(res, req, 301, { Location: clean(pathOf(to)), 'Cache-Control': 'public, max-age=3600', 'Content-Type': 'text/plain; charset=utf-8' }, 'Moved');
      log('[trang web] chuyển hướng không hợp lệ', m.section, meta.redirect);
      meta = null;
    }
    const status = meta ? (Number.isInteger(meta.status) ? meta.status : 200) : 404;
    if (!meta) meta = { title: 'Không tìm thấy trang - Bonedoc', noindex: true };
    if (ctx.strip && meta.jsonld) { try { meta = { ...meta, jsonld: JSON.parse(clean(JSON.stringify(meta.jsonld))) }; } catch { meta = { ...meta, jsonld: null }; } }
    let head = headTags(meta, { url: origin && status === 200 ? origin + clean(pathOf(m)) : null, origin });
    // Giao diện biết đang ở tên miền riêng của phòng khám nào (web/src/site/common/route.js OWN_CLINIC)
    if (ctx.strip && m.code) head += `\n  <meta name="bonedoc-clinic" content="${esc(m.code)}">`;
    // Nội dung quá dài thì bỏ hẳn (React vẫn vẽ trang), không cắt giữa thẻ HTML (rà soát Đợt 9, A-9).
    const tooLong = typeof meta.body === 'string' && meta.body.length > MAX_BODY;
    if (tooLong) log('[trang web] nội dung dựng sẵn quá dài, bỏ', m.section, pathOf(m), meta.body.length);
    const body = status === 200 && typeof meta.body === 'string' && !tooLong ? clean(meta.body) : '';
    const extra = { 'Content-Type': 'text/html; charset=utf-8' };
    if (meta.noindex) extra['X-Robots-Tag'] = 'noindex';
    if (m.section === 'survey') Object.assign(extra, { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });   // mã phiếu nằm trên địa chỉ
    return send(res, req, status, extra, injectBody(injectHead(html, head), body));
  }

  function guideAsset(req, res, name) {
    let a = null;
    try { a = providers.guide?.asset ? providers.guide.asset(name) : null; } catch (e) { log('[trang web] ảnh hướng dẫn', e.message); }
    const type = IMG_TYPES[path.extname(name).toLowerCase()];
    if (!a || !Buffer.isBuffer(a.body) || !type) return sendText(res, req, 404, 'text/plain; charset=utf-8', '404');
    return send(res, req, 200, { 'Content-Type': type, 'Cache-Control': 'public, max-age=86400', 'X-Content-Type-Options': 'nosniff' }, a.body);
  }

  function robots(req, res) {
    const origin = originOf(req);
    // Ảnh chia sẻ (og:image) nằm dưới /api/...: cho robot tải được (rà soát Đợt 9, A-10).
    const lines = ['User-agent: *', 'Allow: /$', 'Allow: /pk/', 'Allow: /phan-mem', 'Allow: /huong-dan', 'Allow: /tai-app', 'Allow: /assets/', 'Allow: /site/', 'Allow: /favicon.svg',
      'Allow: /api/public/site/media/', 'Allow: /api/platform/public/posts/media/', 'Disallow: /'];
    if (origin) lines.push('', `Sitemap: ${origin}/sitemap.xml`);
    return sendText(res, req, 200, 'text/plain; charset=utf-8', lines.join('\n') + '\n', 'public, max-age=3600');
  }

  // Danh sách đường dẫn (không gồm gốc) giữ 10 phút cho MỌI Host: đổi Host liên tục không bắt mở lại CSDL từng phòng khám.
  let smCache = null;   // { at, urls: [{ loc, lastmod }] }
  function sitemap(req, res) {
    const origin = originOf(req);
    if (!origin) return sendText(res, req, 404, 'text/plain; charset=utf-8', '404');
    if (!smCache || Date.now() - smCache.at > 600e3) {
      const seen = new Map();
      for (const [section, p] of Object.entries(providers)) {
        try {
          for (const u of [].concat(p.urls?.({ origin }) ?? [])) {
            const loc = typeof u === 'string' ? u : typeof u?.loc === 'string' ? u.loc : null;
            const mm = loc && matchSite(loc);
            if (!mm || mm.section === 'survey') continue;
            const lastmod = typeof u === 'object' && ISO.test(String(u.lastmod || '')) ? String(u.lastmod) : null;
            // image: đường dẫn ảnh cùng gốc (vd. /site/og/trang-chu.png) -> thẻ image:image trong sitemap
            const image = typeof u === 'object' && typeof u.image === 'string' && /^\/[A-Za-z0-9/_.-]{1,200}$/.test(u.image) ? u.image : null;
            if (!seen.has(loc) || (lastmod && !seen.get(loc)?.lastmod)) seen.set(loc, { lastmod, image });
          }
        } catch (e) { log('[trang web] sitemap', section, e.message); }
      }
      smCache = { at: Date.now(), urls: [...seen].map(([loc, v]) => ({ loc, lastmod: v.lastmod, image: v.image })) };
    }
    const body = smCache.urls.map((u) => `  <url><loc>${esc(origin + u.loc)}</loc>${u.lastmod ? `<lastmod>${esc(u.lastmod)}</lastmod>` : ''}${u.image ? `<image:image><image:loc>${esc(origin + u.image)}</image:loc></image:image>` : ''}</url>`).join('\n');
    const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">\n${body}\n</urlset>\n`;
    return sendText(res, req, 200, 'application/xml; charset=utf-8', xml, 'public, max-age=600');
  }

  // ---------- Tên miền riêng của phòng khám (cd = { domain, code, www } từ platform/modules/domains.js) ----------
  // Trang của phòng khám ở gốc: /, /dich-vu, /bac-si/<mục>, /tin, /lien-he. robots.txt, sitemap.xml riêng. /dat-lich -> trang đặt lịch.
  // /platform không mở ở đây. Còn lại (/api, /quan-ly, /m/, /assets, /khao-sat...) để máy chủ xử lý như ở tên miền chính.
  const CLINIC_PAGES = new Set(['dich-vu', 'bac-si', 'tin', 'lien-he']);
  function handleCustom(req, res, url, cd) {
    if (req.method !== 'GET' && req.method !== 'HEAD') return false;
    const base = `https://${cd.domain}`, code = cd.code;
    const moved = (to, status = 301) => { send(res, req, status, { Location: to, 'Cache-Control': status === 301 ? 'public, max-age=3600' : 'no-store', 'Content-Type': 'text/plain; charset=utf-8' }, 'Moved'); return true; };
    if (cd.www) return moved(base + url.pathname + url.search);
    const p = url.pathname.length > 1 ? url.pathname.replace(/\/+$/, '') : url.pathname;
    if (p === '/platform' || p === '/platform.html' || p.startsWith('/platform/')) { sendText(res, req, 404, 'text/plain; charset=utf-8', '404'); return true; }
    if (p === '/robots.txt') {
      const lines = ['User-agent: *', 'Allow: /', 'Allow: /api/public/site/media/', 'Disallow: /api/', 'Disallow: /quan-ly', 'Disallow: /m/', 'Disallow: /app', 'Disallow: /modules/', 'Disallow: /khao-sat/', '', `Sitemap: ${base}/sitemap.xml`];
      sendText(res, req, 200, 'text/plain; charset=utf-8', lines.join('\n') + '\n', 'public, max-age=3600');
      return true;
    }
    if (p === '/sitemap.xml') {
      let pages = null;
      try { pages = tenants.call(code, (services) => services.site?.sitemap?.() ?? null); } catch (e) { log('[trang web] sitemap', code, e.message); }
      const rows = [];
      for (const pg of Array.isArray(pages) ? pages : []) {
        const rel = typeof pg === 'string' ? pg : String(pg?.loc ?? '');
        if (rel !== '' && !rel.split('/').every((x) => SLUG.test(x))) continue;
        const lastmod = typeof pg === 'object' && ISO.test(String(pg.lastmod || '')) ? String(pg.lastmod) : null;
        rows.push(`  <url><loc>${esc(base + (rel ? '/' + rel : '/'))}</loc>${lastmod ? `<lastmod>${esc(lastmod)}</lastmod>` : ''}</url>`);
      }
      sendText(res, req, 200, 'application/xml; charset=utf-8', `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${rows.join('\n')}\n</urlset>\n`, 'public, max-age=600');
      return true;
    }
    if (p === '/dat-lich') return moved(`/modules/reception_booking.html?clinic=${encodeURIComponent(code)}`, 302);
    // Trang giới thiệu Bonedoc và app người bệnh ở tên miền chính (một tài khoản người bệnh cho mọi phòng khám)
    const main = envOrigin();
    if (main && (p === '/phan-mem' || p.startsWith('/phan-mem/') || p === '/app' || p.startsWith('/app/') || p === '/tai-app')) return moved(main + p + url.search, 302);
    let m = /^\/pk\/([^/]+)((?:\/[^/]+){0,2})$/.exec(p);
    if (m && m[1].toUpperCase() === code) return moved((m[2] || '/') + url.search);
    m = /^\/(?:([a-z0-9-]{1,60})(?:\/([a-z0-9-]{1,60}))?)?$/.exec(p);
    if (!m || (m[1] && !CLINIC_PAGES.has(m[1]))) return false;
    if (!pageRate(req)) { send(res, req, 429, { 'Content-Type': 'text/plain; charset=utf-8', 'Retry-After': '60', 'Cache-Control': 'no-store' }, 'Quá nhiều yêu cầu, vui lòng thử lại sau một phút.'); return true; }
    page(req, res, { section: 'clinic', code, page: m[1] || '', sub: m[2] || '' }, { origin: base, strip: `/pk/${code}` });
    return true;
  }

  // true = đã trả lời yêu cầu này
  function handle(req, res, url) {
    if (req.method !== 'GET' && req.method !== 'HEAD') return false;
    if (url.pathname === '/robots.txt') { robots(req, res); return true; }
    if (url.pathname === '/sitemap.xml') { sitemap(req, res); return true; }
    const img = GUIDE_IMG.exec(url.pathname);
    if (img) { guideAsset(req, res, img[1]); return true; }
    // Trang giới thiệu đã chuyển về gốc: /phan-mem -> / (301, địa chỉ cũ giữ được thứ hạng tìm kiếm)
    if (/^\/phan-mem\/?$/.test(url.pathname)) { send(res, req, 301, { Location: '/' + url.search, 'Cache-Control': 'public, max-age=3600', 'Content-Type': 'text/plain; charset=utf-8' }, 'Moved'); return true; }
    const m = matchSite(url.pathname);
    if (!m) return false;
    // Phòng khám có tên miền riêng đã xác minh: /pk/<MÃ>/... chuyển hẳn sang tên miền đó (thứ hạng tìm kiếm dồn về một địa chỉ)
    if (m.section === 'clinic') {
      let own = null;
      try { own = domains?.()?.primaryOf?.(m.code) || null; } catch { own = null; }
      if (own) { send(res, req, 301, { Location: `https://${own}${cleaner(`/pk/${m.code}`)(pathOf(m))}${url.search}`, 'Cache-Control': 'public, max-age=3600', 'Content-Type': 'text/plain; charset=utf-8' }, 'Moved'); return true; }
    }
    if (!pageRate(req)) { send(res, req, 429, { 'Content-Type': 'text/plain; charset=utf-8', 'Retry-After': '60', 'Cache-Control': 'no-store' }, 'Quá nhiều yêu cầu, vui lòng thử lại sau một phút.'); return true; }
    page(req, res, m);
    return true;
  }

  // Giới hạn trang HTML công khai theo IP (IPv6 gộp /64): PAGE_MAX lượt / phút. Mỗi trang mở CSDL phòng khám và dựng nội dung (rà soát Đợt 9, A-2).
  const PAGE_MAX = 240, pageHits = new Map();
  let pageSweep = Date.now();
  function pageRate(req) {
    let ip = null;
    try { ip = ipOf ? ipOf(req) : req.socket?.remoteAddress; } catch { ip = null; }
    const k = ipBucket(ip) || String(ip || '?'), t = Date.now();
    if (t - pageSweep > 120e3) { pageSweep = t; for (const [key, a] of pageHits) if (!a.length || t - a[a.length - 1] > 60e3) pageHits.delete(key); }
    const a = (pageHits.get(k) || []).filter((x) => t - x < 60e3);
    if (a.length >= PAGE_MAX) { pageHits.set(k, a); return false; }
    a.push(t); pageHits.set(k, a);
    return true;
  }

  return { register, handle, handleCustom, matchSite, headTags };
}

module.exports = { createSite, matchSite, pathOf, headTags, crumbsLd, ssrPage, esc, clip };
