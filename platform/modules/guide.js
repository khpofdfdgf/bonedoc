// Mô-đun nền tảng "guide" (Đợt 9, nhóm HD): trung tâm hướng dẫn sử dụng /huong-dan. Xem docs/modules/guide.md.
//   GET /api/platform/public/guide/index                   -> mục lục theo nhóm và theo vai trò
//   GET /api/platform/public/guide/page?group=&slug=       -> { title, description, html, toc, roles, updated, prev, next, ... }
//   GET /api/platform/public/guide/search?q=               -> tối đa 20 kết quả, tìm không dấu, có đoạn trích
//   GET /api/platform/public/guide/go?menu=|app=|screen=   -> chuyển tới bài phù hợp nhất (nút "?"), không có thì /huong-dan
//   GET /api/platform/guide/index                          -> (chỉ sysadmin) nhóm NỘI BỘ van-hanh, quan-tri-he-thong; công khai không có các nhóm này
//   GET /api/platform/guide/page?group=&slug=              -> (chỉ sysadmin) một bài nội bộ; đọc trong /platform#guide/<nhóm>/<bài>
// Bài nguồn: docs/guide/<nhóm>/<bài>.md (đổi thư mục bằng biến môi trường GUIDE_DIR, dùng cho test). Không có bảng dữ liệu.
const path = require('node:path');
const { rateLimiter } = require('../../core/app');
const { ipBucket } = require('../../core/ipbucket');
const { crumbsLd, ssrPage, esc } = require('../../core/site-html');
const { create } = require('./guide/lib');

const MAX_PER_MIN = 90;
const BRAND = 'Bonedoc';
const HOME_TITLE = 'Hướng dẫn sử dụng phần mềm phòng khám Bonedoc';
const HOME_DESC = 'Hướng dẫn từng bước cho chủ phòng khám, tiếp tân, bác sĩ, dược sĩ, thu ngân, đối tác và người bệnh dùng phần mềm Bonedoc.';
const NAV = [{ href: '/huong-dan', label: 'Hướng dẫn' }, { href: '/phan-mem', label: 'Phần mềm' }, { href: '/tai-app', label: 'Tải app' }];
const iso = (ms) => new Date(ms).toISOString().slice(0, 10);

function routes(pr, pctx) {
  const { fail, log } = pctx;
  // Thư mục đọc lúc khởi động; GUIDE_DIR (test) đọc ở đây một lần.
  const dir = process.env.GUIDE_DIR ? path.resolve(process.env.GUIDE_DIR) : path.join(__dirname, '..', '..', 'docs', 'guide');
  const store = create({ dir, log });
  const rl = rateLimiter({ windowMs: 60e3 });
  const limit = (q) => {
    const k = 'guide:' + (ipBucket(q.ip) || '?');   // IPv6 gộp /64 (rà soát Đợt 9, A-3)
    if (rl.count(k) >= MAX_PER_MIN) fail(429, 'Bạn thao tác quá nhiều lần. Vui lòng đợi một phút.');
    rl.note(k);
  };
  const str = (v) => (typeof v === 'string' ? v : '');

  pr.get('/api/platform/public/guide/index', pr.PUBLIC, (q) => { limit(q); return store.index(); });

  pr.get('/api/platform/public/guide/page', pr.PUBLIC, (q) => {
    limit(q);
    return store.page(str(q.query.group), str(q.query.slug)) || fail(404, 'Không có bài hướng dẫn này');
  });

  pr.get('/api/platform/public/guide/search', pr.PUBLIC, (q) => {
    limit(q);
    const text = str(q.query.q).slice(0, 100);
    return { q: text, results: store.search(text) };
  });

  // Bài NỘI BỘ (nhóm van-hanh, quan-tri-he-thong; rà soát Đợt 9, A-4): chỉ admin hệ thống, đọc trong /platform. Không có ở API công khai.
  pr.get('/api/platform/guide/index', 'sysadmin', () => store.index('int'));
  pr.get('/api/platform/guide/page', 'sysadmin', (q) => store.page(str(q.query.group), str(q.query.slug), 'int') || fail(404, 'Không có bài hướng dẫn nội bộ này'));

  // Nút "?" mở tab mới tới đây. Địa chỉ đích luôn là /huong-dan/... do chính máy chủ dựng (không nhận địa chỉ từ yêu cầu).
  pr.get('/api/platform/public/guide/go', pr.PUBLIC, (q) => {
    limit(q);
    const to = store.find({ menu: str(q.query.menu), app: str(q.query.app), screen: str(q.query.screen) }) || '/huong-dan';
    // shortcut: lõi nền tảng chưa có chuyển hướng 302 từ route; dùng q.redirect khi có (xem docs/modules/guide.md), không thì trang meta refresh.
    if (typeof q.redirect === 'function') return q.redirect(to);
    const html = `<!doctype html><html lang="vi"><head><meta charset="utf-8"><meta name="robots" content="noindex"><meta http-equiv="refresh" content="0;url=${esc(to)}"><title>Hướng dẫn sử dụng</title></head>`
      + `<body><p><a href="${esc(to)}">Mở hướng dẫn</a></p></body></html>`;
    return q.file(Buffer.from(html, 'utf8'), 'text/html; charset=utf-8', 'huong-dan.html', { inline: true });
  });

  // ---------- Trang /huong-dan (SEO) ----------
  const crumbs = (...c) => [['Bonedoc', '/phan-mem'], ['Hướng dẫn', '/huong-dan'], ...c];
  const list = (pages) => `<ul>${pages.map((p) => `<li><a href="${esc(store.urlOf(p))}">${esc(p.title)}</a>: ${esc(p.description)}</li>`).join('')}</ul>`;

  pctx.site.register('guide', {
    meta: ({ page, sub, origin }) => {
      const ld = (items) => crumbsLd(origin, items);
      if (!page) {
        const groups = store.pubGroups();
        const html = groups.map((g) => `<h2><a href="/huong-dan/${esc(g.slug)}">${esc(g.label)}</a></h2>${list(g.pages)}`).join('');
        return { title: HOME_TITLE, description: HOME_DESC, jsonld: ld(crumbs().slice(0, 2)),
          body: ssrPage({ brand: BRAND, home: '/phan-mem', nav: NAV, crumbs: crumbs().slice(0, 1), h1: 'Hướng dẫn sử dụng', lead: HOME_DESC, html, foot: NAV }) };
      }
      const g = store.pubGroups().find((x) => x.slug === page);
      if (!g) return null;   // gồm cả nhóm tên "img": không phải nhóm
      if (!sub) {
        return { title: `${g.label} - Hướng dẫn sử dụng ${BRAND}`, description: `Các bài hướng dẫn nhóm "${g.label}" của phần mềm ${BRAND}.`,
          jsonld: ld(crumbs([g.label, '/huong-dan/' + g.slug])),
          body: ssrPage({ brand: BRAND, home: '/phan-mem', nav: NAV, crumbs: crumbs(), h1: g.label, html: list(g.pages), foot: NAV }) };
      }
      const p = store.pageOf(page, sub);
      if (!p) return null;
      const r = store.render(p), url = `/huong-dan/${p.group}/${p.slug}`;
      const toc = r.toc.length ? `<nav aria-label="Mục lục"><ul>${r.toc.map((t) => `<li><a href="#${esc(t.id)}">${esc(t.text)}</a></li>`).join('')}</ul></nav>` : '';
      return { title: `${p.title} - Hướng dẫn ${BRAND}`, description: p.description, ogType: 'article', modified: iso(p.mtime),
        jsonld: [
          { '@context': 'https://schema.org', '@type': 'TechArticle', headline: p.title, description: p.description, inLanguage: 'vi', dateModified: iso(p.mtime),
            ...(origin ? { mainEntityOfPage: origin + url } : {}), author: { '@type': 'Organization', name: BRAND }, publisher: { '@type': 'Organization', name: BRAND } },
          ld(crumbs([g.label, '/huong-dan/' + g.slug], [p.title, url])),
        ],
        body: ssrPage({ brand: BRAND, home: '/phan-mem', nav: NAV, crumbs: crumbs([g.label, '/huong-dan/' + g.slug]), h1: p.title, lead: p.description,
          html: toc + `<div class="sx-md">${r.html}</div>`, foot: NAV }) };
    },
    urls: () => {
      const gs = store.pubGroups(), out = [{ loc: '/huong-dan', lastmod: gs.length ? iso(store.newest(store.pubPages())) : undefined }];
      for (const g of gs) {
        out.push({ loc: '/huong-dan/' + g.slug, lastmod: iso(store.newest(g.pages)) });
        for (const p of g.pages) out.push({ loc: store.urlOf(p), lastmod: iso(p.mtime) });
      }
      return out;
    },
    asset: (name) => store.asset(name),
  });
}

module.exports = { name: 'guide', routes };
