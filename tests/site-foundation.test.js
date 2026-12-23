// Đợt 6, nền trang web công khai (core/site-html.js): đường dẫn /pk/<MÃ>, /phan-mem, /tai-app trả site.html có chèn thẻ <head>
// (thoát HTML, JSON-LD an toàn), 404 cho phòng khám không có, robots.txt, sitemap.xml, nhà cung cấp do mô-đun nền tảng đăng ký;
// quy tắc đường dẫn phía máy chủ và phía giao diện (web/src/site/common/route.js) giống nhau.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const http = require('node:http');

process.env.CLINIC_KEY = 'a'.repeat(64);
process.env.PLATFORM_ADMIN_PASSWORD = 'SysAdmin2026x';
delete process.env.PUBLIC_URL;
const { createPlatform } = require('../core/platform');
const { matchSite, pathOf, headTags, ssrPage, crumbsLd } = require('../core/site-html');

const tmp = (p) => fs.mkdtempSync(path.join(process.env.KIROCREW_SCRATCH || os.tmpdir(), p));
const TOK = 'Ab3_d-EfGh1jK2lM';   // mã phiếu khảo sát mẫu (16 ký tự)
const SAMPLES = ['/pk/PK001', '/pk/pk001/', '/pk/PK001/dich-vu', '/pk/PK001/bac-si/12', '/pk/PK001/a/b/c', '/pk/P1', '/pk/PK-01', '/pk/PK001/Dich-Vu',
  '/phan-mem', '/phan-mem/', '/phan-mem/bang-gia', '/phan-mem/bang-gia/x', '/phan-mem/tinh-nang/tiep-don', '/phan-mem/a/b/c', '/phan-mem/<x>', '/phan-mem/Bai-Viet',
  '/huong-dan', '/huong-dan/', '/huong-dan/tiep-don', '/huong-dan/tiep-don/dang-ky-kham', '/huong-dan/a/b/c', '/huong-dan/img/a.png', '/huong-dan/Tiep-Don',
  `/khao-sat/PK001/${TOK}`, `/khao-sat/pk001/${TOK}/`, '/khao-sat/PK001/ngan', `/khao-sat/PK-1/${TOK}`, '/khao-sat/PK001', `/khao-sat/PK001/${TOK}/x`,
  '/tai-app', '/tai-app/', '/tai-app/x', '/', '/app', '/m/', '/pk', '/pk/'];

test('nền trang web: quy tắc đường dẫn máy chủ = giao diện', async () => {
  const web = await import(pathToFileURL(path.join(__dirname, '..', 'web', 'src', 'site', 'common', 'route.js')).href);
  for (const p of SAMPLES) assert.deepEqual(web.matchSite(p), matchSite(p), p);
  assert.deepEqual(matchSite('/pk/pk001/'), { section: 'clinic', code: 'PK001', page: '', sub: '' });
  assert.deepEqual(matchSite('/'), { section: 'software', code: null, page: '', sub: '' }, 'gốc là trang giới thiệu');
  assert.equal(pathOf(matchSite('/')), '/'); assert.equal(pathOf(matchSite('/phan-mem/bang-gia')), '/phan-mem/bang-gia');
  assert.equal(matchSite('/quan-ly'), null, 'phần mềm nhân viên không phải trang công khai');
  assert.deepEqual(matchSite('/pk/PK001/bac-si/12'), { section: 'clinic', code: 'PK001', page: 'bac-si', sub: '12' });
  assert.equal(matchSite('/pk/PK001/a/b/c'), null);
  assert.equal(matchSite('/phan-mem/<x>'), null);
  assert.deepEqual(matchSite('/phan-mem/tinh-nang/tiep-don'), { section: 'software', code: null, page: 'tinh-nang', sub: 'tiep-don' });
  assert.deepEqual(matchSite('/huong-dan/tiep-don/dang-ky-kham/'), { section: 'guide', code: null, page: 'tiep-don', sub: 'dang-ky-kham' });
  assert.equal(matchSite('/huong-dan/img/a.png'), null, 'ảnh hướng dẫn không phải trang');
  assert.deepEqual(matchSite(`/khao-sat/pk001/${TOK}`), { section: 'survey', code: 'PK001', page: TOK, sub: '' });
  assert.equal(matchSite('/khao-sat/PK001/ngan'), null, 'mã phiếu quá ngắn');
  assert.equal(web.bookingPath('PK 1&x'), '/modules/reception_booking.html?clinic=PK%201%26x');
  assert.equal(web.softwarePath('tinh-nang', 'tiep-don'), '/phan-mem/tinh-nang/tiep-don');
  assert.equal(web.guidePath('tiep-don'), '/huong-dan/tiep-don');
  assert.equal(web.surveyPath('PK001', TOK), `/khao-sat/PK001/${TOK}`);
  for (const p of ['/pk/PK001/dich-vu/x', '/phan-mem/tinh-nang/tiep-don', '/huong-dan/a/b', `/khao-sat/PK001/${TOK}`, '/tai-app']) assert.equal(pathOf(matchSite(p)), p);
});

test('nền trang web: ssrPage thoát chữ, chỉ nhận đường dẫn cùng gốc; crumbsLd', () => {
  const h = ssrPage({ brand: 'B <x>', nav: [{ href: '/phan-mem', label: 'Giới <i>' }, { href: 'javascript:alert(1)', label: 'xấu' }, { href: '//evil.com', label: 'ngoài' }],
    crumbs: [['Bonedoc', '/phan-mem'], ['Tính "năng"', '/phan-mem/tinh-nang']], h1: '<h1>x', lead: 'a & b', html: '<p>đã an toàn</p>', foot: [{ href: '/phan-mem/bao-mat', label: 'Bảo mật' }] });
  assert.match(h, /<b>B &lt;x&gt;<\/b>/);
  assert.match(h, /<a href="\/phan-mem">Giới &lt;i&gt;<\/a>/);
  assert.ok(!h.includes('javascript:') && !h.includes('//evil.com'), 'liên kết xấu chỉ còn chữ');
  assert.match(h, /<h1>&lt;h1&gt;x<\/h1>/);
  assert.match(h, /<p>đã an toàn<\/p>/);
  assert.match(h, /Tính &quot;năng&quot;/);
  const ld = crumbsLd('https://b.vn', [['Bonedoc', '/phan-mem'], ['Tính năng', '/phan-mem/tinh-nang']]);
  assert.equal(ld['@type'], 'BreadcrumbList');
  assert.deepEqual(ld.itemListElement[1], { '@type': 'ListItem', position: 2, name: 'Tính năng', item: 'https://b.vn/phan-mem/tinh-nang' });
});

test('nền trang web: thẻ <head> thoát HTML, JSON-LD không đóng được thẻ script, ảnh chỉ đường dẫn nội bộ', () => {
  const h = headTags({ title: 'PK "A" <b>&', description: '<script>x</script>', image: 'https://evil.example/x.png',
    jsonld: { '@type': 'MedicalClinic', name: '</script><script>alert(1)</script>' } }, { url: 'http://h/pk/A', origin: 'http://h' });
  assert.match(h, /<title>PK &quot;A&quot; &lt;b&gt;&amp;<\/title>/);
  assert.ok(!h.includes('<script>x'), h);
  assert.equal((h.match(/<\/script>/g) || []).length, 1, 'chỉ một thẻ đóng của chính JSON-LD');
  assert.ok(!h.includes('evil.example'), 'og:image ngoài bị bỏ');
  assert.match(headTags({ title: 'x', image: '/api/public/site/media/1?clinic=PK001' }, { origin: 'http://h' }), /og:image" content="http:\/\/h\/api\/public\/site\/media\/1\?clinic=PK001"/);
  assert.match(headTags({ title: 'x', noindex: true }, { url: 'http://h/x' }), /noindex/);
  const v = headTags({ title: 'x', verify: { google: 'abcDEF_123-xyz', bing: '0123456789ABCDEF' } });
  assert.match(v, /<meta name="google-site-verification" content="abcDEF_123-xyz">/);
  assert.match(v, /<meta name="msvalidate.01" content="0123456789ABCDEF">/);
  assert.ok(!headTags({ title: 'x', verify: { google: '"><script>', bing: 'x y' } }).includes('verification'), 'mã xác minh sai dạng bị bỏ');
  assert.ok(!headTags({ title: 'x', noindex: true }, { url: 'http://h/x' }).includes('canonical'));
});

async function start({ withSite = true } = {}) {
  const web = tmp('site-web-'), mods = tmp('site-mods-'), pmods = tmp('site-pmods-');
  if (withSite) fs.writeFileSync(path.join(web, 'site.html'), '<!doctype html><html><head><meta charset="utf-8">\n<!--SITE_HEAD-->\n</head><body><div id="root"></div></body></html>');
  // mô-đun nền tảng thử: đăng ký thêm trang cho phần 'software'
  fs.writeFileSync(path.join(pmods, 'sitetest.js'), `module.exports = { name: 'sitetest', routes(pr, pctx) {
    pctx.site.register('software', {
      meta: ({ page, sub }) => page === '' ? { title: 'Bonedoc' }
        : page === 'thu' && !sub ? { title: 'Thử <b>', description: 'Mô tả', jsonld: { name: '</script><script>alert(1)</script>' }, body: '<main><h1>Nội dung dựng sẵn</h1></main>' }
        : page === 'bai-viet' && sub === 'cu' ? { redirect: '/phan-mem/bai-viet/moi' }
        : page === 'bai-viet' && sub === 'xau' ? { redirect: 'https://evil.example/x' }
        : page === 'bai-viet' && sub === 'moi' ? { title: 'Bài mới', ogType: 'article', published: '2026-12-01T08:00:00+07:00', modified: '2026-12-20', body: '<article>bài</article>' }
        : null,
      urls: () => { globalThis.__siteUrlsCalls = (globalThis.__siteUrlsCalls || 0) + 1;
        return ['/phan-mem', '/phan-mem/thu', '/khong-hop-le', 42, { loc: '/phan-mem/bai-viet/moi', lastmod: '2026-12-20' }, { loc: '/phan-mem/bai-viet/moi' }, { loc: '/phan-mem/x', lastmod: '<b>' }, '/khao-sat/PK001/${TOK}']; },
    });
    pctx.site.register('guide', {
      meta: ({ page, sub }) => (!page ? { title: 'Hướng dẫn', body: '<p>Mục lục</p>' } : null),
      urls: () => ['/huong-dan'],
      asset: (name) => (name === 'anh.png' ? { type: 'image/png', body: Buffer.from([137, 80, 78, 71]) } : null),
    });
  } };`);
  const p = createPlatform({ dataDir: tmp('site-data-'), webDir: web, publicDir: '', modulesDir: mods, platformModulesDir: pmods, log: () => {} });
  await new Promise((r) => p.server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${p.server.address().port}`;
  const get = async (u, method = 'GET') => { const r = await fetch(base + u, { method, redirect: 'manual' }); return { status: r.status, type: r.headers.get('content-type') || '', csp: r.headers.get('content-security-policy') || '', headers: r.headers, text: await r.text() }; };
  return { p, base, get, web, stop: () => new Promise((r) => { p.server.close(() => { p.close(); r(); }); p.server.closeAllConnections?.(); }) };
}

test('nền trang web: /pk/<MÃ> trả site.html có tiêu đề phòng khám (đã thoát); phòng khám không có/tạm khóa -> 404 noindex', async () => {
  const s = await start();
  try {
    s.p.createTenant({ code: 'PKS', name: 'PK <Sao> & "Mai"', plan_code: 'standard', owner_username: 'chu_s' }, null, '127.0.0.1');
    const r = await s.get('/pk/pks');
    assert.equal(r.status, 200, r.text);
    assert.match(r.type, /text\/html/);
    assert.match(r.text, /<title>PK &lt;Sao&gt; &amp; &quot;Mai&quot;<\/title>/);
    assert.ok(!r.text.includes('<!--SITE_HEAD-->'));
    assert.match(r.csp, /default-src 'self'/, 'giữ CSP chung');
    const miss = await s.get('/pk/KHONGCO');
    assert.equal(miss.status, 404); assert.match(miss.text, /noindex/); assert.match(miss.text, /id="root"/);
    s.p.pdb.run("UPDATE tenants SET status = 'suspended' WHERE code = 'PKS'");
    assert.equal((await s.get('/pk/PKS')).status, 404, 'phòng khám tạm khóa không hiện trang web');
    assert.equal((await s.get('/pk/PK$1')).status, 404);
  } finally { await s.stop(); }
});

test('nền trang web: nhà cung cấp do mô-đun nền tảng đăng ký, JSON-LD an toàn, HEAD, robots.txt, sitemap.xml', async () => {
  const s = await start();
  try {
    const r = await s.get('/phan-mem/thu');
    assert.equal(r.status, 200);
    assert.match(r.text, /<title>Thử &lt;b&gt;<\/title>/);
    assert.match(r.text, /<link rel="canonical" href="http:\/\/127\.0\.0\.1:\d+\/phan-mem\/thu">/);
    assert.ok(!r.text.includes('</script><script>alert'), 'JSON-LD không thoát ra được thẻ script');
    assert.equal((await s.get('/phan-mem/khong-co')).status, 404);
    assert.equal((await s.get('/tai-app')).status, 200, 'phần getapp có sẵn nội dung mặc định');
    const h = await s.get('/', 'HEAD');   // gốc = trang giới thiệu phần mềm
    assert.equal(h.status, 200); assert.equal(h.text, '');
    const mv = await s.get('/phan-mem');
    assert.equal(mv.status, 301);
    const rb = await s.get('/robots.txt');
    assert.equal(rb.status, 200);
    for (const line of ['Allow: /$', 'Allow: /pk/', 'Allow: /phan-mem', 'Allow: /tai-app', 'Allow: /assets/', 'Disallow: /']) assert.ok(rb.text.split('\n').includes(line), line);
    assert.match(rb.text, /Sitemap: http:\/\/127\.0\.0\.1:\d+\/sitemap\.xml/);
    const sm = await s.get('/sitemap.xml');
    assert.equal(sm.status, 200); assert.match(sm.type, /xml/);
    assert.match(sm.text, /<loc>http:\/\/127\.0\.0\.1:\d+\/phan-mem\/thu<\/loc>/);
    assert.match(sm.text, /\/tai-app<\/loc>/);
    assert.ok(!sm.text.includes('khong-hop-le') && !sm.text.includes('>42<'), 'URL không hợp lệ bị bỏ');
    // trang khác vẫn là tệp tĩnh như cũ
    assert.equal((await s.get('/khong-co.html')).status, 404);
  } finally { await s.stop(); }
});

test('nền trang web (Đợt 9): nội dung dựng sẵn, chuyển hướng 301, bài viết, hướng dẫn + ảnh, khảo sát noindex, sitemap lastmod, robots', async () => {
  const s = await start();
  try {
    // khuôn chưa có <!--SITE_BODY-->: chèn vào <div id="root"></div>
    const r = await s.get('/phan-mem/thu');
    assert.match(r.text, /<div id="root"><main><h1>Nội dung dựng sẵn<\/h1><\/main><\/div>/);
    // khuôn có <!--SITE_BODY-->
    const tplFile = path.join(s.web, 'site.html');
    fs.writeFileSync(tplFile, '<!doctype html><html><head><meta charset="utf-8">\n<!--SITE_HEAD-->\n</head><body><div id="root"><!--SITE_BODY--></div></body></html>');
    const t = Date.now() / 1000 + 5; fs.utimesSync(tplFile, t, t);
    const r2 = await s.get('/phan-mem/thu');
    assert.match(r2.text, /<div id="root"><main><h1>Nội dung dựng sẵn<\/h1><\/main><\/div>/);
    assert.ok(!r2.text.includes('<!--SITE_BODY-->'));
    const nf = await s.get('/phan-mem/khong-co');
    assert.equal(nf.status, 404); assert.ok(!nf.text.includes('Nội dung dựng sẵn')); assert.equal(nf.headers.get('x-robots-tag'), 'noindex');
    // chuyển hướng slug cũ -> mới (301, đường dẫn cùng gốc); chuyển hướng ra ngoài bị bỏ -> 404
    const mv = await s.get('/phan-mem/bai-viet/cu');
    assert.equal(mv.status, 301); assert.equal(mv.headers.get('location'), '/phan-mem/bai-viet/moi');
    assert.equal((await s.get('/phan-mem/bai-viet/xau')).status, 404);
    const art = await s.get('/phan-mem/bai-viet/moi');
    assert.equal(art.status, 200);
    assert.match(art.text, /og:type" content="article"/);
    assert.match(art.text, /article:published_time" content="2026-12-01T08:00:00\+07:00"/);
    assert.match(art.text, /article:modified_time" content="2026-12-20"/);
    assert.match(art.text, /<article>bài<\/article>/);
    // hướng dẫn + ảnh
    const g = await s.get('/huong-dan');
    assert.equal(g.status, 200); assert.match(g.text, /<p>Mục lục<\/p>/); assert.match(g.text, /canonical" href="http:\/\/127\.0\.0\.1:\d+\/huong-dan"/);
    assert.equal((await s.get('/huong-dan/khong-co/bai')).status, 404);
    const img = await fetch(s.base + '/huong-dan/img/anh.png');
    assert.equal(img.status, 200); assert.equal(img.headers.get('content-type'), 'image/png'); assert.match(img.headers.get('cache-control'), /max-age=86400/);
    assert.equal((await fetch(s.base + '/huong-dan/img/khong.png')).status, 404);
    assert.equal((await fetch(s.base + '/huong-dan/img/..%2f..%2fplatform.db')).status, 404);
    // khảo sát: phòng khám không có -> 404; có phòng khám (chưa có dịch vụ khảo sát) -> 200 noindex, không gửi Referer, không lưu đệm
    assert.equal((await s.get(`/khao-sat/KHONGCO/${TOK}`)).status, 404);
    s.p.createTenant({ code: 'PKK', name: 'PK Khảo sát', plan_code: 'standard', owner_username: 'chu_k' }, null, '127.0.0.1');
    const sv = await s.get(`/khao-sat/pkk/${TOK}`);
    assert.equal(sv.status, 200);
    assert.match(sv.text, /<title>Khảo sát ý kiến người bệnh - PK Khảo sát<\/title>/);
    assert.match(sv.text, /name="robots" content="noindex"/); assert.ok(!sv.text.includes('canonical'));
    assert.equal(sv.headers.get('referrer-policy'), 'no-referrer'); assert.equal(sv.headers.get('cache-control'), 'no-store');
    // robots + sitemap (lastmod hợp lệ giữ, lastmod xấu bỏ, trùng gộp, khảo sát không vào sitemap)
    const rb = await s.get('/robots.txt');
    assert.ok(rb.text.split('\n').includes('Allow: /huong-dan'));
    const sm = await s.get('/sitemap.xml');
    assert.match(sm.text, /<url><loc>http:\/\/127\.0\.0\.1:\d+\/phan-mem\/bai-viet\/moi<\/loc><lastmod>2026-12-20<\/lastmod><\/url>/);
    assert.equal((sm.text.match(/bai-viet\/moi/g) || []).length, 1, 'gộp trùng');
    assert.match(sm.text, /\/phan-mem\/x<\/loc><\/url>/); assert.ok(!sm.text.includes('&lt;b&gt;'));
    assert.match(sm.text, /\/huong-dan<\/loc>/);
    assert.ok(!sm.text.includes('/khao-sat/'));
  } finally { await s.stop(); }
});

// GET với Host tùy ý (fetch không cho đặt Host)
const rawGet = (base, p, host) => new Promise((resolve, reject) => {
  const u = new URL(base + p);
  const rq = http.request({ hostname: u.hostname, port: u.port, path: p, method: 'GET', headers: { Host: host } }, (res) => {
    let b = ''; res.setEncoding('utf8'); res.on('data', (c) => { b += c; }); res.on('end', () => resolve({ status: res.statusCode, text: b }));
  });
  rq.on('error', reject); rq.end();
});

test('nền trang web: sitemap giữ danh sách 10 phút cho mọi Host (đổi Host không bắt tính lại); gốc theo Host khi chạy thử', async () => {
  const s = await start();
  try {
    globalThis.__siteUrlsCalls = 0;
    const a = await rawGet(s.base, '/sitemap.xml', 'a.example:80'), b = await rawGet(s.base, '/sitemap.xml', 'b.example:80');
    for (let i = 0; i < 4; i++) await rawGet(s.base, '/sitemap.xml', i % 2 ? 'a.example:80' : 'b.example:80');
    assert.equal(globalThis.__siteUrlsCalls, 1, 'nhà cung cấp chỉ được gọi một lần');
    assert.match(a.text, /<loc>http:\/\/a\.example:80\/phan-mem\/thu<\/loc>/); assert.match(b.text, /<loc>http:\/\/b\.example:80\/phan-mem\/thu<\/loc>/);
    assert.equal((await rawGet(s.base, '/sitemap.xml', 'bad host<x>')).status, 404, 'Host không hợp lệ');
  } finally { await s.stop(); }
});

test('nền trang web: chạy thật (NODE_ENV=production) mà chưa đặt PUBLIC_URL -> không canonical, không sitemap; có PUBLIC_URL thì dùng nó', async () => {
  const s = await start();
  const env = { NODE_ENV: process.env.NODE_ENV, PUBLIC_URL: process.env.PUBLIC_URL };
  try {
    process.env.NODE_ENV = 'production'; delete process.env.PUBLIC_URL;
    const r = await rawGet(s.base, '/phan-mem/thu', 'evil.example');
    assert.equal(r.status, 200); assert.ok(!r.text.includes('canonical') && !r.text.includes('evil.example'), r.text);
    assert.equal((await rawGet(s.base, '/sitemap.xml', 'evil.example')).status, 404);
    assert.ok(!(await rawGet(s.base, '/robots.txt', 'evil.example')).text.includes('Sitemap:'));
    process.env.PUBLIC_URL = 'https://bonedoc.vn/';
    const ok = await rawGet(s.base, '/phan-mem/thu', 'evil.example');
    assert.match(ok.text, /<link rel="canonical" href="https:\/\/bonedoc\.vn\/phan-mem\/thu">/); assert.ok(!ok.text.includes('evil.example'));
    assert.match((await rawGet(s.base, '/robots.txt', 'evil.example')).text, /Sitemap: https:\/\/bonedoc\.vn\/sitemap\.xml/);
  } finally {
    for (const [k, v] of Object.entries(env)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
    await s.stop();
  }
});

test('nền trang web: API công khai của phòng khám với mã lạ -> 404 (không phải 401 "chọn phòng khám")', async () => {
  const s = await start();
  try {
    const r = await fetch(s.base + '/api/public/booking/branches?clinic=KHONGCO');
    assert.equal(r.status, 404); const d = await r.json(); assert.ok(!d.need_clinic); assert.equal(d.error, 'Không tìm thấy phòng khám');
    assert.equal((await fetch(s.base + '/api/reception/patients?clinic=KHONGCO')).status, 401, 'API nội bộ giữ nguyên');
  } finally { await s.stop(); }
});

test('nền trang web: chưa dựng site.html -> 503 rõ ràng', async () => {
  const s = await start({ withSite: false });
  try {
    const r = await s.get('/');
    assert.equal(r.status, 503); assert.match(r.text, /Chưa dựng giao diện/);
  } finally { await s.stop(); }
});
