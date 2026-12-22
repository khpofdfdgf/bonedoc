// Đợt 9, nhóm HD: nền hướng dẫn sử dụng (platform/modules/guide.js + guide/lib.js): đọc docs/guide, kiểm front matter, tìm không dấu,
// API công khai, nút "?" (go), ảnh, trang /huong-dan có nội dung dựng sẵn + JSON-LD, sitemap có lastmod, đọc lại khi tệp đổi.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

process.env.CLINIC_KEY = 'a'.repeat(64);
process.env.PLATFORM_ADMIN_PASSWORD = 'SysAdmin2026x';
delete process.env.PUBLIC_URL;
const { createPlatform } = require('../core/platform');
const { create, parseFront } = require('../platform/modules/guide/lib');

const tmp = (p) => fs.mkdtempSync(path.join(process.env.KIROCREW_SCRATCH || os.tmpdir(), p));
const put = (dir, rel, text) => { const f = path.join(dir, ...rel.split('/')); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); return f; };
const art = (o = {}, body = 'Nội dung.') => `---\ntitle: ${o.title ?? 'Bài thử'}\ndescription: ${o.description ?? 'Mô tả bài thử.'}\n${o.extra ?? ''}---\n${body}\n`;
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(40, 1)]);
const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(40, 2)]);
const WEBP = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBP'), Buffer.alloc(20)]);

function fixture() {
  const d = tmp('guide-');
  put(d, 'bat-dau/dang-nhap.md', art({ title: 'Đăng nhập bằng email', description: 'Cách đăng nhập phần mềm.', extra: 'roles: [owner, receptionist]  # ai dùng\nmenus: [adm_dashboard]\norder: 20\n' },
    '## Các bước\n1. Nhập **tên** đăng nhập.\n\nHướng dẫn chi tiết về mật khẩu và xác thực.\n\n## Lưu ý\nĐổi mật khẩu định kỳ.'));
  put(d, 'bat-dau/bat-dau-nhanh.md', art({ title: 'Bắt đầu nhanh', description: 'Các việc đầu tiên.', extra: 'roles: [owner]\norder: 10\n' }, 'Mở đầu.'));
  put(d, 'tiep-don/dang-ky-kham.md', art({ title: 'Đăng ký khám', description: 'Tạo lượt khám mới.', extra: 'roles: [receptionist]\nmenus: [register]\napps: [m:tt]\norder: 10\n' }, 'Bước một.'));
  put(d, 'app-nguoi-benh/cai-app.md', art({ title: 'Cài app', description: 'Cài app lên điện thoại.', extra: 'roles: [patient]\napps: [patient]\n' }, 'Cài đặt.'));
  put(d, 'app-nguoi-benh/xau.md', art({ title: 'Bài độc', description: 'Thử an toàn.', extra: 'roles: [patient]\n' },
    '<script>alert(1)</script>\n\n[bấm](javascript:alert(2))\n\n![a](https://evil.example/x.png)\n\n![b](/huong-dan/img/khong-co.png)\n\n![c](/huong-dan/img/a.png)\n\n![d](/huong-dan/img/b.jpg)\n\n![e](/huong-dan/img/c.webp)'));
  // bài lỗi
  put(d, 'bat-dau/thieu-tieu-de.md', '---\ndescription: x\n---\nnội dung');
  put(d, 'bat-dau/khong-front.md', 'Không có front matter.');
  put(d, 'bat-dau/tieu-de-dai.md', art({ title: 'x'.repeat(71) }));
  put(d, 'bat-dau/mo-ta-dai.md', art({ description: 'y'.repeat(161) }));
  put(d, 'bat-dau/order-sai.md', art({ extra: 'order: abc\n' }));
  put(d, 'bat-dau/Ten-Hoa.md', art());
  // nhóm tên img và ảnh
  put(d, 'img/bai.md', art({ title: 'Nhóm img' }));
  fs.mkdirSync(path.join(d, 'img'), { recursive: true });
  fs.writeFileSync(path.join(d, 'img', 'a.png'), PNG);
  fs.writeFileSync(path.join(d, 'img', 'b.jpg'), JPG);
  fs.writeFileSync(path.join(d, 'img', 'c.webp'), WEBP);
  fs.writeFileSync(path.join(d, 'img', 'to.png'), Buffer.concat([PNG, Buffer.alloc(151 * 1024)]));
  fs.writeFileSync(path.join(d, 'img', 'gia.png'), Buffer.from('không phải ảnh'));
  fs.writeFileSync(path.join(d, 'img', 'sai-duoi.png'), JPG);
  fs.writeFileSync(path.join(d, 'img', 'Hoa.png'), PNG);
  return d;
}

test('hướng dẫn: front matter hợp lệ được nhận, bài lỗi bị bỏ và chỉ cảnh báo một lần, nhóm img bị từ chối', () => {
  const dir = fixture(), logs = [];
  const g = create({ dir, log: (m) => logs.push(m) });
  const keys = g.pages().map((p) => p.group + '/' + p.slug);
  assert.deepEqual(keys, ['bat-dau/bat-dau-nhanh', 'bat-dau/dang-nhap', 'tiep-don/dang-ky-kham', 'app-nguoi-benh/xau', 'app-nguoi-benh/cai-app'], 'đúng thứ tự nhóm, order, rồi tiêu đề');
  const p = g.pageOf('bat-dau', 'dang-nhap');
  assert.deepEqual(p.roles, ['owner', 'receptionist']);
  assert.deepEqual(p.menus, ['adm_dashboard']);
  assert.equal(p.order, 20);
  assert.equal(g.pageOf('img', 'bai'), null, 'nhóm img không phải nhóm bài');
  const warn = logs.join('\n');
  for (const k of ['thieu-tieu-de', 'khong-front', 'tieu-de-dai', 'mo-ta-dai', 'order-sai', 'Ten-Hoa']) assert.match(warn, new RegExp(k), 'cảnh báo cho ' + k);
  const n = logs.length;
  g.fresh(true); g.fresh(true);
  assert.equal(logs.length, n, 'cảnh báo chỉ một lần');
  assert.deepEqual(parseFront('---\ntitle: A # chú thích\nroles: [a, "b"]\n---\nx').meta, { title: 'A', roles: ['a', 'b'] });
  assert.ok(parseFront('không có').error);
  // vai trò sai chỉ bị bỏ khỏi danh sách, bài vẫn hiện
  put(dir, 'bat-dau/vai-sai.md', art({ extra: 'roles: [owner, ma-sai]\nmenus: [ok_menu, "bad menu!"]\n' }));
  const g2 = create({ dir, log: () => {} });
  assert.deepEqual(g2.pageOf('bat-dau', 'vai-sai').roles, ['owner']);
  assert.deepEqual(g2.pageOf('bat-dau', 'vai-sai').menus, ['ok_menu']);
});

test('hướng dẫn: đọc lại khi tệp đổi, kiểm tối đa 5 giây một lần', () => {
  const dir = fixture();
  let t = 1000000;
  const g = create({ dir, log: () => {}, now: () => t });
  assert.equal(g.pageOf('quan-tri', 'moi'), null);
  put(dir, 'quan-tri/moi.md', art({ title: 'Bài mới' }));
  t += 4000;
  assert.equal(g.pageOf('quan-tri', 'moi'), null, 'chưa tới 5 giây: dùng bộ nhớ đệm');
  t += 1500;
  assert.equal(g.pageOf('quan-tri', 'moi').title, 'Bài mới');
  put(dir, 'quan-tri/moi.md', art({ title: 'Bài mới đã sửa' }));
  const f = path.join(dir, 'quan-tri', 'moi.md');
  fs.utimesSync(f, new Date(Date.now() + 10000), new Date(Date.now() + 10000));
  t += 6000;
  assert.equal(g.pageOf('quan-tri', 'moi').title, 'Bài mới đã sửa');
  fs.unlinkSync(f);
  t += 6000;
  assert.equal(g.pageOf('quan-tri', 'moi'), null, 'bài xóa thì biến mất');
});

test('hướng dẫn: tìm không dấu, tối đa 20 kết quả, có đoạn trích', () => {
  const dir = fixture();
  const g = create({ dir, log: () => {} });
  const r = g.search('dang nhap');
  assert.equal(r[0].slug, 'dang-nhap', 'tiêu đề khớp xếp đầu');
  assert.ok(r[0].snippet && r[0].url === '/huong-dan/bat-dau/dang-nhap');
  assert.ok(g.search('MAT KHAU').some((x) => x.slug === 'dang-nhap'), 'khớp trong nội dung, không phân biệt hoa thường');
  assert.ok(/mật khẩu/i.test(g.search('mat khau')[0].snippet), 'đoạn trích quanh từ khóa: ' + g.search('mat khau')[0].snippet);
  assert.deepEqual(g.search('x'), [], 'một ký tự: không tìm');
  assert.deepEqual(g.search('khongcotu'), []);
  assert.deepEqual(g.search('dang khongcotu'), [], 'mọi từ khóa phải có');
  for (let i = 0; i < 30; i++) put(dir, `tiep-don/bai-${i}.md`, art({ title: 'Sao lưu số ' + i, description: 'Sao lưu dữ liệu.' }));
  g.fresh(true);
  assert.equal(g.search('sao luu').length, 20);
});

test('hướng dẫn: ảnh chỉ nhận tên hợp lệ, đúng chữ ký, ≤ 150 KB', () => {
  const dir = fixture();
  const g = create({ dir, log: () => {} });
  assert.equal(g.asset('a.png').type, 'image/png');
  assert.equal(g.asset('b.jpg').type, 'image/jpeg');
  assert.equal(g.asset('c.webp').type, 'image/webp');
  for (const bad of ['../a.png', '..%2Fa.png', 'a/../a.png', 'Hoa.png', 'to.png', 'gia.png', 'sai-duoi.png', 'khong-co.png', 'a.gif', 'a', '', null, 'a.png/', '.png', 'a..png', 'a b.png'])
    assert.equal(g.asset(bad), null, 'từ chối: ' + bad);
  // liên kết tượng trưng (nếu hệ thống cho phép tạo) không được theo
  const target = path.join(tmp('guide-out-'), 'ngoai.png');
  fs.writeFileSync(target, PNG);
  try { fs.symlinkSync(target, path.join(dir, 'img', 'lk.png')); assert.equal(g.asset('lk.png'), null, 'liên kết tượng trưng'); } catch { /* không tạo được trên máy này */ }
});

async function start(dir) {
  const web = tmp('guide-web-'), mods = tmp('guide-mods-');
  fs.writeFileSync(path.join(web, 'site.html'), '<!doctype html><html><head><meta charset="utf-8">\n<!--SITE_HEAD-->\n</head><body><div id="root"><!--SITE_BODY--></div></body></html>');
  const old = process.env.GUIDE_DIR;
  process.env.GUIDE_DIR = dir;
  const p = createPlatform({ dataDir: tmp('guide-data-'), webDir: web, publicDir: '', modulesDir: mods, platformModulesDir: path.join(__dirname, '..', 'platform', 'modules'), log: () => {} });
  if (old === undefined) delete process.env.GUIDE_DIR; else process.env.GUIDE_DIR = old;
  await new Promise((r) => p.server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${p.server.address().port}`;
  const get = async (u, method = 'GET') => {
    const r = await fetch(base + u, { method, redirect: 'manual' });
    const type = r.headers.get('content-type') || '';
    return { status: r.status, type, headers: r.headers, text: /image/.test(type) ? '' : await r.text(), buf: /image/.test(type) ? Buffer.from(await r.arrayBuffer()) : null };
  };
  const api = async (u) => { const r = await get('/api/platform/public/guide/' + u); return { status: r.status, data: /json/.test(r.type) ? JSON.parse(r.text) : r.text, headers: r.headers }; };
  return { p, get, api, stop: () => new Promise((r) => { p.server.close(() => { p.close(); r(); }); p.server.closeAllConnections?.(); }) };
}

test('hướng dẫn: API index / page / search / go', async () => {
  const s = await start(fixture());
  try {
    const ix = (await s.api('index')).data;
    assert.deepEqual(ix.groups.map((g) => g.slug), ['bat-dau', 'tiep-don', 'app-nguoi-benh']);
    assert.equal(ix.groups[0].label, 'Bắt đầu');
    assert.ok(ix.roles.find((r) => r.code === 'owner' && r.label === 'Chủ phòng khám').articles.length >= 2);
    assert.ok(ix.roles.find((r) => r.code === 'patient' && r.label === 'Người bệnh'));

    const pg = await s.api('page?group=bat-dau&slug=dang-nhap');
    assert.equal(pg.status, 200);
    const d = pg.data;
    assert.equal(d.title, 'Đăng nhập bằng email');
    assert.deepEqual(d.roles, ['owner', 'receptionist']);
    assert.match(d.html, /<h2 id="cac-buoc">/);
    assert.deepEqual(d.toc.map((t) => t.text), ['Các bước', 'Lưu ý']);
    assert.equal(d.prev.slug, 'bat-dau-nhanh');
    assert.equal(d.next, null);
    assert.match(d.updated, /^\d{4}-\d{2}-\d{2}$/);
    assert.equal((await s.api('page?group=bat-dau&slug=khong-co')).status, 404);
    assert.equal((await s.api('page?group=img&slug=bai')).status, 404);
    assert.equal((await s.api('page?group=..&slug=x')).status, 404);
    assert.equal((await s.api('page')).status, 404);

    // nội dung không đáng tin: không HTML thô, không javascript:, ảnh ngoài bị bỏ, tối đa 2 ảnh
    const bad = (await s.api('page?group=app-nguoi-benh&slug=xau')).data;
    assert.ok(!/<script/i.test(bad.html) && !bad.html.includes('javascript:') && !bad.html.includes('evil.example'), bad.html);
    assert.match(bad.html, /&lt;script&gt;/);
    const imgs = bad.html.match(/<img /g) || [];
    assert.equal(imgs.length, 2, 'tối đa 2 ảnh: ' + bad.html);
    assert.ok(!bad.html.includes('khong-co.png"'), 'ảnh không có tệp bị bỏ');

    const se = (await s.api('search?q=' + encodeURIComponent('Đăng nhập'))).data;
    assert.equal(se.results[0].slug, 'dang-nhap');
    assert.deepEqual((await s.api('search?q=a')).data.results, []);
    assert.deepEqual((await s.api('search')).data.results, []);

    // go: menu / app / screen, không có -> /huong-dan, đầu vào lạ không thành địa chỉ ngoài
    const go = async (qs) => { const r = await s.get('/api/platform/public/guide/go?' + qs); return { r, to: /http-equiv="refresh" content="0;url=([^"]+)"/.exec(r.text)?.[1] ?? r.headers.get('location') }; };
    assert.equal((await go('menu=register')).to, '/huong-dan/tiep-don/dang-ky-kham');
    assert.equal((await go('menu=adm_dashboard')).to, '/huong-dan/bat-dau/dang-nhap');
    assert.equal((await go('app=m:tt')).to, '/huong-dan/tiep-don/dang-ky-kham');
    assert.equal((await go('screen=patient')).to, '/huong-dan/app-nguoi-benh/cai-app');
    assert.equal((await go('screen=platform')).to, '/huong-dan', 'chưa có bài cho /platform');
    assert.equal((await go('menu=khong_co')).to, '/huong-dan');
    assert.equal((await go('')).to, '/huong-dan');
    assert.equal((await go('menu=' + encodeURIComponent('//evil.example'))).to, '/huong-dan');
    assert.equal((await go('screen=bat-dau')).to, '/huong-dan', 'screen chỉ nhận patient / platform');
    const r = (await go('menu=register')).r;
    assert.equal(r.status, 302, 'lõi có q.redirect: chuyển hướng 302 thật');
    assert.equal(r.headers.get('location'), '/huong-dan/tiep-don/dang-ky-kham');
    assert.match(r.headers.get('cache-control'), /no-store/);
  } finally { await s.stop(); }
});

test('hướng dẫn: trang /huong-dan có nội dung dựng sẵn, JSON-LD TechArticle + BreadcrumbList, ảnh, sitemap có lastmod', async () => {
  const dir = fixture(), s = await start(dir);
  try {
    const home = await s.get('/huong-dan');
    assert.equal(home.status, 200);
    assert.match(home.text, /<title>Hướng dẫn sử dụng phần mềm phòng khám Bonedoc<\/title>/);
    assert.match(home.text, /<h1>Hướng dẫn sử dụng<\/h1>/);
    assert.match(home.text, /href="\/huong-dan\/bat-dau\/dang-nhap"/);
    assert.ok(home.text.includes('Bài độc'), 'bài độc vẫn có trong mục lục (chỉ nội dung bị thoát)');
    assert.ok(!home.text.includes('Nhóm img'), 'nhóm img không vào mục lục');

    const grp = await s.get('/huong-dan/tiep-don');
    assert.equal(grp.status, 200);
    assert.match(grp.text, /<h1>Tiếp đón<\/h1>/);
    assert.match(grp.text, /Đăng ký khám/);

    const a = await s.get('/huong-dan/bat-dau/dang-nhap');
    assert.equal(a.status, 200);
    assert.match(a.text, /<title>Đăng nhập bằng email - Hướng dẫn Bonedoc<\/title>/);
    assert.match(a.text, /<meta name="description" content="Cách đăng nhập phần mềm\.">/);
    assert.match(a.text, /<link rel="canonical" href="http:\/\/127\.0\.0\.1:\d+\/huong-dan\/bat-dau\/dang-nhap">/);
    assert.match(a.text, /article:modified_time/);
    assert.match(a.text, /<h1>Đăng nhập bằng email<\/h1>/);
    assert.match(a.text, /<h2 id="cac-buoc">Các bước<\/h2>/);
    assert.match(a.text, /<strong>tên<\/strong>/);
    assert.match(a.text, /href="#cac-buoc"/, 'mục lục trong nội dung dựng sẵn');
    const lds = [...a.text.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/gs)].map((m) => JSON.parse(m[1]));
    const flat = lds.flat();
    const ta = flat.find((x) => x['@type'] === 'TechArticle'), bc = flat.find((x) => x['@type'] === 'BreadcrumbList');
    assert.equal(ta.headline, 'Đăng nhập bằng email');
    assert.match(ta.dateModified, /^\d{4}-\d{2}-\d{2}$/);
    assert.deepEqual(bc.itemListElement.map((x) => x.name), ['Bonedoc', 'Hướng dẫn', 'Bắt đầu', 'Đăng nhập bằng email']);

    // bài độc: thân trang dựng sẵn cũng không có HTML thô
    const bad = await s.get('/huong-dan/app-nguoi-benh/xau');
    assert.equal(bad.status, 200);
    assert.ok(!/<script>alert/.test(bad.text) && !bad.text.includes('javascript:'));

    for (const u of ['/huong-dan/khong-co', '/huong-dan/bat-dau/khong-co', '/huong-dan/img', '/huong-dan/img/bai']) {
      const r = await s.get(u);
      assert.equal(r.status, 404, u);
      assert.match(r.text, /noindex/);
    }

    // ảnh
    const ok = await s.get('/huong-dan/img/a.png');
    assert.equal(ok.status, 200); assert.equal(ok.type, 'image/png'); assert.ok(ok.buf.equals(PNG));
    assert.equal((await s.get('/huong-dan/img/b.jpg')).type, 'image/jpeg');
    for (const u of ['/huong-dan/img/to.png', '/huong-dan/img/gia.png', '/huong-dan/img/sai-duoi.png', '/huong-dan/img/khong-co.png', '/huong-dan/img/Hoa.png', '/huong-dan/img/..%2Fa.png', '/huong-dan/img/%2e%2e/a.png', '/huong-dan/img/a.gif'])
      assert.equal((await s.get(u)).status, 404, u);

    // sitemap
    const sm = (await s.get('/sitemap.xml')).text;
    assert.match(sm, /<loc>http:\/\/127\.0\.0\.1:\d+\/huong-dan<\/loc><lastmod>\d{4}-\d{2}-\d{2}<\/lastmod>/);
    assert.match(sm, /\/huong-dan\/bat-dau\/dang-nhap<\/loc><lastmod>\d{4}-\d{2}-\d{2}<\/lastmod>/);
    assert.match(sm, /\/huong-dan\/tiep-don<\/loc><lastmod>/);
    assert.ok(!sm.includes('/huong-dan/img') && !sm.includes('thieu-tieu-de'), 'không có ảnh hay bài lỗi');
    assert.match((await s.get('/robots.txt')).text, /Allow: \/huong-dan/);
  } finally { await s.stop(); }
});

test('hướng dẫn: bài mới thêm vào thư mục hiện ra sau khi đọc lại (qua máy chủ)', async () => {
  const dir = fixture(), s = await start(dir);
  try {
    assert.equal((await s.get('/huong-dan/tiep-don/moi')).status, 404);
    put(dir, 'tiep-don/moi.md', art({ title: 'Bài vừa thêm', description: 'Bài do nhóm khác viết.', extra: 'menus: [adm_backup]\n' }));
    await new Promise((r) => setTimeout(r, 5200));
    const r = await s.get('/huong-dan/tiep-don/moi');
    assert.equal(r.status, 200);
    assert.match(r.text, /Bài vừa thêm/);
    assert.equal((await s.api('page?group=tiep-don&slug=moi')).status, 200);
    const g = await s.get('/api/platform/public/guide/go?menu=adm_backup');
    assert.equal(g.status, 302, 'nút "?" chuyển hướng 302');
    assert.equal(g.headers.get('location'), '/huong-dan/tiep-don/moi');
  } finally { await s.stop(); }
});

test('hướng dẫn: giới hạn tần suất như các API công khai khác', async () => {
  const s = await start(fixture());
  try {
    let last = 0;
    for (let i = 0; i < 95 && last !== 429; i++) last = (await s.api('index')).status;
    assert.equal(last, 429);
  } finally { await s.stop(); }
});

test('hướng dẫn: thư mục docs/guide thật đọc được, bài khung của HD hợp lệ', () => {
  const logs = [];
  const g = create({ dir: path.join(__dirname, '..', 'docs', 'guide'), log: (m) => logs.push(m) });
  for (const k of ['bat-dau/bat-dau-nhanh', 'bat-dau/dang-nhap', 'bat-dau/mat-khau-va-2fa', 'app-nguoi-benh/cai-app', 'app-nguoi-benh/nhan-ho-so', 'app-nguoi-benh/thong-bao-va-tin-khuyen-mai', 'app-nguoi-benh/dang-nhap-app'])
    assert.ok(g.pageOf(...k.split('/')), 'có bài ' + k);
  assert.ok(!logs.some((m) => /bat-dau\/|app-nguoi-benh\//.test(m)), 'bài khung không có cảnh báo: ' + logs.join('\n'));
  assert.equal(g.find({ app: 'patient' }), '/huong-dan/app-nguoi-benh/cai-app');
  assert.equal(g.find({ menu: 'adm_dashboard' }), '/huong-dan/bat-dau/bat-dau-nhanh');
});

// ---------- Rà soát Đợt 9, A-4: nhóm nội bộ không ra công khai ----------
function internalFixture() {
  const d = fixture();
  put(d, 'quan-tri-he-thong/tong-quan-cong-platform.md', art({ title: 'Tổng quan cổng platform', description: 'Cổng quản trị hệ thống.', extra: 'roles: [sysadmin]\napps: [platform]\norder: 1\n' },
    '## Đăng nhập\nXem [Cài đặt](/huong-dan/van-hanh/cai-dat) và [Bắt đầu](/huong-dan/bat-dau/dang-nhap). Tệp `sysadmin-initial-password.txt`.'));
  put(d, 'van-hanh/cai-dat.md', art({ title: 'Cài đặt lần đầu', description: 'Cài máy chủ.', extra: 'roles: [sysadmin]\nmenus: [adm_backup]\n' }, 'Đặt khóa chủ.'));
  return d;
}

test('hướng dẫn nội bộ (A-4): công khai không thấy van-hanh / quan-tri-he-thong ở trang, API, tìm kiếm, sitemap', async () => {
  const s = await start(internalFixture());
  try {
    for (const u of ['/huong-dan/van-hanh', '/huong-dan/van-hanh/cai-dat', '/huong-dan/quan-tri-he-thong', '/huong-dan/quan-tri-he-thong/tong-quan-cong-platform']) {
      const r = await s.get(u);
      assert.equal(r.status, 404, u);
      assert.match(r.text, /noindex/, u);
      assert.ok(!r.text.includes('sysadmin-initial-password'), u);
    }
    const home = await s.get('/huong-dan');
    assert.ok(!/van-hanh|quan-tri-he-thong|Tổng quan cổng platform|Cài đặt lần đầu/.test(home.text), 'trang chủ không liệt kê bài nội bộ');
    const ix = (await s.api('index')).data;
    assert.ok(!ix.groups.some((g) => ['van-hanh', 'quan-tri-he-thong'].includes(g.slug)), 'index công khai');
    assert.ok(!ix.roles.some((r) => r.code === 'sysadmin'), 'vai trò chỉ có bài nội bộ không hiện');
    assert.equal(ix.total, 5, 'total chỉ đếm bài công khai');
    assert.equal((await s.api('page?group=van-hanh&slug=cai-dat')).status, 404);
    assert.equal((await s.api('page?group=quan-tri-he-thong&slug=tong-quan-cong-platform')).status, 404);
    assert.deepEqual((await s.api('search?q=' + encodeURIComponent('khóa chủ'))).data.results, []);
    assert.deepEqual((await s.api('search?q=' + encodeURIComponent('cổng platform'))).data.results, []);
    const sm = (await s.get('/sitemap.xml')).text;
    assert.ok(!sm.includes('van-hanh') && !sm.includes('quan-tri-he-thong'), 'sitemap');
    assert.equal((await s.get('/api/platform/guide/index')).status, 401, 'API nội bộ cần đăng nhập sysadmin');
    assert.equal((await s.get('/api/platform/guide/page?group=van-hanh&slug=cai-dat')).status, 401);
    // nút "?": screen=platform chuyển tới trang đọc trong /platform
    const g = await s.get('/api/platform/public/guide/go?screen=platform');
    assert.equal(g.headers.get('location'), '/platform#guide/quan-tri-he-thong/tong-quan-cong-platform');
  } finally { await s.stop(); }
});

test('hướng dẫn nội bộ (A-4): sysadmin đọc index / page nội bộ, bài công khai không đọc được qua API nội bộ', async () => {
  const s = await start(internalFixture());
  try {
    const jar = {};
    const call = async (u, method = 'GET', body) => {
      const cookie = Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; ');
      const r = await fetch(`http://127.0.0.1:${s.p.server.address().port}` + u, { method, redirect: 'manual', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'clinic', ...(cookie ? { cookie } : {}) }, body: body && JSON.stringify(body) });
      for (const c of r.headers.getSetCookie()) { const kv = c.split(';')[0], i = kv.indexOf('='); jar[kv.slice(0, i)] = kv.slice(i + 1); }
      return { status: r.status, data: (r.headers.get('content-type') || '').includes('json') ? await r.json() : await r.text() };
    };
    assert.equal((await call('/api/platform/login', 'POST', { username: 'sysadmin', password: process.env.PLATFORM_ADMIN_PASSWORD })).status, 200);
    const ix = await call('/api/platform/guide/index');
    assert.equal(ix.status, 200);
    assert.deepEqual(ix.data.groups.map((g) => g.slug), ['quan-tri-he-thong', 'van-hanh']);
    assert.equal(ix.data.total, 2);
    const pg = await call('/api/platform/guide/page?group=quan-tri-he-thong&slug=tong-quan-cong-platform');
    assert.equal(pg.status, 200);
    assert.match(pg.data.html, /href="\/huong-dan\/van-hanh\/cai-dat"/, 'liên kết nội bộ giữ nguyên, giao diện /platform tự mở trong cổng');
    assert.ok(!pg.data.html.includes('<script'));
    assert.equal(pg.data.next, null);
    assert.equal((await call('/api/platform/guide/page?group=bat-dau&slug=dang-nhap')).status, 404, 'bài công khai không đi qua API nội bộ');
    assert.equal((await call('/api/platform/guide/page?group=van-hanh&slug=khong-co')).status, 404);
  } finally { await s.stop(); }
});

test('hướng dẫn nội bộ (A-4): docs/guide thật: không bài công khai nào liên kết sang bài nội bộ, mọi liên kết /huong-dan/... đều tới bài có thật', () => {
  const g = create({ dir: path.join(__dirname, '..', 'docs', 'guide'), log: () => {} });
  const all = new Set(g.pages().map((p) => p.group + '/' + p.slug)), groups = new Set(g.pages().map((p) => p.group));
  const bad = [], leaks = [];
  for (const p of g.pages()) {
    for (const m of p.src.matchAll(/\]\((\/huong-dan[^)\s]*)\)/g)) {
      const parts = m[1].split('#')[0].split('/').filter(Boolean).slice(1);   // bỏ "huong-dan"
      const ok = parts.length === 0 || (parts.length === 1 && groups.has(parts[0])) || (parts.length === 2 && all.has(parts.join('/')));
      if (!ok) bad.push(`${p.group}/${p.slug}: ${m[1]}`);
      if (!p.internal && parts[0] && g.INTERNAL_GROUPS.has(parts[0])) leaks.push(`${p.group}/${p.slug}: ${m[1]}`);
    }
  }
  assert.deepEqual(bad, [], 'liên kết hỏng');
  assert.deepEqual(leaks, [], 'bài công khai trỏ sang bài nội bộ (người đọc sẽ gặp 404)');
  assert.ok(g.pubGroups().every((x) => !g.INTERNAL_GROUPS.has(x.slug)));
  assert.equal(g.find({ app: 'platform' }), '/platform#guide/quan-tri-he-thong/tong-quan-cong-platform');
});