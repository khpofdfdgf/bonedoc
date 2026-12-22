// Đợt 9, nhóm PM: bài viết trên trang phần mềm (platform/modules/blog.js + marketing/pages.js):
// quyền admin, nháp / xuất bản / gỡ, slug + chuyển hướng 301, ảnh (chữ ký tệp, ≤ 1 MB), Markdown an toàn, nháp không lộ ra ngoài.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const saved = { CLINIC_KEY: process.env.CLINIC_KEY, PLATFORM_ADMIN_PASSWORD: process.env.PLATFORM_ADMIN_PASSWORD, PUBLIC_URL: process.env.PUBLIC_URL };
process.env.CLINIC_KEY = 'a'.repeat(64);
process.env.PLATFORM_ADMIN_PASSWORD = 'SysAdmin2026x';
delete process.env.PUBLIC_URL;
const { createPlatform } = require('../core/platform');
test.after(() => { for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } });

const tmp = (p) => fs.mkdtempSync(path.join(process.env.KIROCREW_SCRATCH || os.tmpdir(), p));
function client(base) {
  const jar = {};
  const call = async (method, url, body, extra = {}) => {
    const cookie = Object.entries(jar).filter(([, v]) => v).map(([k, v]) => `${k}=${v}`).join('; ');
    const res = await fetch(base + url, { method, redirect: 'manual', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'clinic', ...(cookie ? { cookie } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body), ...extra });
    for (const c of res.headers.getSetCookie()) { const kv = c.split(';')[0], i = kv.indexOf('='); jar[kv.slice(0, i)] = kv.slice(i + 1); }
    const type = res.headers.get('content-type') || '';
    const data = type.includes('json') ? await res.json() : type.startsWith('image/') ? Buffer.from(await res.arrayBuffer()) : await res.text();
    return { status: res.status, data, headers: res.headers };
  };
  return { get: (u) => call('GET', u), post: (u, b = {}) => call('POST', u, b), put: (u, b = {}) => call('PUT', u, b), del: (u) => call('DELETE', u) };
}
async function start() {
  const web = tmp('bl-web-');
  fs.writeFileSync(path.join(web, 'site.html'), '<!doctype html><html><head><meta charset="utf-8">\n<!--SITE_HEAD-->\n</head><body><div id="root"></div></body></html>');
  const p = createPlatform({ dataDir: tmp('bl-data-'), modulesDir: tmp('bl-mods-'), webDir: web, log: () => {} });
  await new Promise((r) => p.server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${p.server.address().port}`;
  const pub = client(base), sys = client(base);
  assert.equal((await sys.post('/api/platform/login', { username: 'sysadmin', password: process.env.PLATFORM_ADMIN_PASSWORD })).status, 200);
  const stop = () => new Promise((r) => { p.server.close(() => { p.close(); r(); }); p.server.closeAllConnections?.(); });
  return { p, base, pub, sys, stop };
}
// Ảnh tối thiểu có đúng chữ ký tệp
const PAD = Buffer.alloc(64, 7);
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), PAD]);
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), PAD]);
const WEBP = Buffer.concat([Buffer.from('RIFF'), Buffer.from([0x30, 0, 0, 0]), Buffer.from('WEBP'), PAD]);
const b64 = (b) => b.toString('base64');
const ldAll = (html) => [...String(html).matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1])).flat();

async function draft(t, o = {}) {
  const r = await t.sys.post('/api/platform/posts', { title: 'Hướng dẫn đặt lịch khám', description: 'Cách đặt lịch khám trên app.', body: '## Bước 1\n\nMở app và chọn **Đặt khám**.', ...o });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  return r.data;
}
const publish = async (t, id) => { const r = await t.sys.post(`/api/platform/posts/${id}/publish`); assert.equal(r.status, 200, JSON.stringify(r.data)); return r.data; };

test('quyền: API admin cần đăng nhập sysadmin, API công khai không cần', async () => {
  const t = await start();
  try {
    for (const [m, u] of [['get', '/api/platform/posts'], ['get', '/api/platform/posts/1'], ['post', '/api/platform/posts'], ['put', '/api/platform/posts/1'], ['post', '/api/platform/posts/1/publish'],
      ['post', '/api/platform/posts/1/unpublish'], ['del', '/api/platform/posts/1'], ['post', '/api/platform/posts/1/media'], ['post', '/api/platform/posts/preview']]) {
      const r = await t.pub[m](u, ...(m === 'get' || m === 'del' ? [] : [{}]));
      assert.equal(r.status, 401, `${m} ${u}`);
    }
    assert.equal((await t.pub.get('/api/platform/public/posts')).status, 200);
    // POST công khai cần header chống CSRF như các route nền tảng khác
    const raw = await fetch(t.base + '/api/platform/posts', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    assert.ok([401, 403].includes(raw.status));
  } finally { await t.stop(); }
});

test('nháp không lộ: danh sách, bài, ảnh, trang HTML, sitemap; có audit nền tảng và nhật ký bài', async () => {
  const t = await start();
  try {
    const d = await draft(t);
    assert.equal(d.status, 'draft');
    assert.equal(d.slug, 'huong-dan-dat-lich-kham');
    const img = (await t.sys.post(`/api/platform/posts/${d.id}/media`, { data: b64(PNG) })).data;
    assert.match(img.url, /^\/api\/platform\/public\/posts\/media\/\d+$/);
    await t.sys.put(`/api/platform/posts/${d.id}`, { cover_media_id: img.id });
    assert.equal((await t.pub.get('/api/platform/public/posts')).data.total, 0);
    assert.equal((await t.pub.get(`/api/platform/public/posts/${d.slug}`)).status, 404);
    assert.equal((await t.pub.get(img.url)).status, 404, 'ảnh của nháp');
    assert.equal((await t.pub.get(`/phan-mem/bai-viet/${d.slug}`)).status, 404);
    const list = (await t.pub.get('/phan-mem/bai-viet')).data;
    assert.ok(!list.includes(d.slug) && !list.includes(d.title));
    assert.ok(!(await t.pub.get('/sitemap.xml')).data.includes('/bai-viet/' + d.slug));
    // quản trị vẫn thấy
    assert.equal((await t.sys.get('/api/platform/posts')).data.items.length, 1);
    const full = (await t.sys.get(`/api/platform/posts/${d.id}`)).data;
    assert.equal(full.media.length, 1);
    assert.ok(full.log.some((l) => l.action === 'create') && full.log.some((l) => l.action === 'media_add'));
    const acts = t.p.pdb.all('SELECT action FROM platform_audit').map((a) => a.action);
    assert.ok(acts.includes('post_create') && acts.includes('post_media_add') && acts.includes('post_update'), acts.join());
  } finally { await t.stop(); }
});

test('xuất bản và gỡ: cần mô tả + nội dung; bài hiện ở API, trang HTML, sitemap có lastmod; gỡ rồi 404', async () => {
  const t = await start();
  try {
    const empty = await t.sys.post('/api/platform/posts', { title: 'Chưa có gì' });
    assert.equal((await t.sys.post(`/api/platform/posts/${empty.data.id}/publish`)).status, 400, 'thiếu mô tả và nội dung');
    const d = await draft(t);
    const img = (await t.sys.post(`/api/platform/posts/${d.id}/media`, { data: b64(JPEG) })).data;
    await t.sys.put(`/api/platform/posts/${d.id}`, { cover_media_id: img.id, body: `## Bước 1\n\n![Màn hình đặt khám](${img.url})\n\nMở app.` });
    const pub = await publish(t, d.id);
    assert.equal(pub.status, 'published');
    assert.equal((await t.sys.post(`/api/platform/posts/${d.id}/publish`)).status, 409);
    const api = (await t.pub.get(`/api/platform/public/posts/${d.slug}`)).data;
    assert.equal(api.title, d.title);
    assert.ok(api.html.includes(`<img src="${img.url}"`));
    assert.ok(!('body' in api) && !('status' in api), 'API công khai không lộ nguồn Markdown / trạng thái');
    const media = await t.pub.get(img.url);
    assert.equal(media.status, 200);
    assert.equal(media.headers.get('content-type'), 'image/jpeg');
    assert.equal(media.headers.get('cache-control'), 'public, max-age=300', 'ảnh bài đã xuất bản được lưu đệm ngắn (lõi đọc obj.cache)');
    assert.equal(media.headers.get('x-content-type-options'), 'nosniff');
    assert.ok(Buffer.compare(media.data, JPEG) === 0);
    // trang HTML: BlogPosting, article, canonical, ảnh bìa, breadcrumb, h1 + body dựng sẵn
    const page = await t.pub.get(`/phan-mem/bai-viet/${d.slug}`);
    assert.equal(page.status, 200);
    assert.match(page.data, /property="og:type" content="article"/);
    assert.match(page.data, /article:published_time/);
    assert.match(page.data, /article:modified_time/);
    assert.ok(page.data.includes(`rel="canonical" href="${t.base}/phan-mem/bai-viet/${d.slug}"`));
    assert.ok(page.data.includes(`og:image" content="${t.base}${img.url}"`));
    const ld = ldAll(page.data), bp = ld.find((x) => x['@type'] === 'BlogPosting');
    assert.ok(bp && bp.headline === d.title && bp.datePublished && bp.dateModified, 'BlogPosting');
    assert.ok(ld.some((x) => x['@type'] === 'BreadcrumbList'));
    assert.match(page.data, /<h1>Hướng dẫn đặt lịch khám<\/h1>/);
    assert.match(page.data, /<h2 id="[a-z0-9-]*buoc-1">Bước 1<\/h2>/);
    // danh sách + sitemap
    const l = (await t.pub.get('/api/platform/public/posts')).data;
    assert.equal(l.total, 1); assert.equal(l.items[0].slug, d.slug); assert.equal(l.items[0].cover_url, img.url);
    assert.ok(!('body' in l.items[0]));
    assert.ok((await t.pub.get('/phan-mem/bai-viet')).data.includes(`href="/phan-mem/bai-viet/${d.slug}"`));
    const sm = (await t.pub.get('/sitemap.xml')).data;
    assert.match(sm, new RegExp(`<loc>${t.base}/phan-mem/bai-viet/${d.slug}</loc><lastmod>\\d{4}-\\d{2}-\\d{2}`));
    // gỡ
    assert.equal((await t.sys.post(`/api/platform/posts/${d.id}/unpublish`)).data.status, 'unpublished');
    assert.equal((await t.sys.post(`/api/platform/posts/${d.id}/unpublish`)).status, 409);
    assert.equal((await t.pub.get(`/api/platform/public/posts/${d.slug}`)).status, 404);
    assert.equal((await t.pub.get(`/phan-mem/bai-viet/${d.slug}`)).status, 404);
    assert.equal((await t.pub.get(img.url)).status, 404);
    assert.equal((await t.pub.get('/api/platform/public/posts')).data.total, 0);
    assert.ok(!(await t.pub.get('/phan-mem/bai-viet')).data.includes(d.slug));
    // xóa: bài đang xuất bản không xóa được; đã gỡ thì xóa được, kéo theo ảnh
    await publish(t, d.id);
    assert.equal((await t.sys.del(`/api/platform/posts/${d.id}`)).status, 409);
    await t.sys.post(`/api/platform/posts/${d.id}/unpublish`);
    assert.equal((await t.sys.del(`/api/platform/posts/${d.id}`)).status, 200);
    assert.equal(t.p.pdb.get('SELECT COUNT(*) n FROM blog_media').n, 0);
    assert.equal((await t.sys.get(`/api/platform/posts/${d.id}`)).status, 404);
  } finally { await t.stop(); }
});
test('bài đã gỡ không vào sitemap (kể cả bài từng xuất bản)', async () => {
  const t = await start();
  try {
    const d = await draft(t), e = await draft(t, { title: 'Bài còn xuất bản' });
    await publish(t, d.id); await publish(t, e.id);
    await t.sys.post(`/api/platform/posts/${d.id}/unpublish`);
    const sm = (await t.pub.get('/sitemap.xml')).data;
    assert.ok(!sm.includes('/bai-viet/' + d.slug + '<'));
    assert.ok(sm.includes('/bai-viet/' + e.slug + '<'));
  } finally { await t.stop(); }
});

test('slug: tự sinh từ tiêu đề, trùng thì thêm số, sửa được, địa chỉ cũ chuyển hướng 301 (cả khi đổi nhiều lần), nháp đổi tên không để lại chuyển hướng', async () => {
  const t = await start();
  try {
    const a = await draft(t), b = await draft(t);
    assert.equal(a.slug, 'huong-dan-dat-lich-kham');
    assert.equal(b.slug, 'huong-dan-dat-lich-kham-2');
    const sl = await t.sys.post('/api/platform/posts', { title: '???' });
    assert.match(sl.data.slug, /^bai-viet(-\d+)?$/);
    // định dạng slug
    for (const bad of ['Có Dấu', 'a_b', '-a', 'a--b', 'a'.repeat(61), '']) {
      const r = await t.sys.put(`/api/platform/posts/${a.id}`, { slug: bad });
      assert.ok([400].includes(r.status), `slug "${bad}" -> ${r.status}`);
    }
    assert.equal((await t.sys.put(`/api/platform/posts/${a.id}`, { slug: b.slug })).status, 409, 'trùng bài khác');
    // đổi slug khi còn nháp: không có chuyển hướng
    assert.equal((await t.sys.put(`/api/platform/posts/${a.id}`, { slug: 'dat-lich-1' })).data.slug, 'dat-lich-1');
    assert.equal(t.p.pdb.get('SELECT COUNT(*) n FROM blog_slugs').n, 0);
    // xuất bản rồi đổi slug
    await publish(t, a.id);
    assert.equal((await t.sys.put(`/api/platform/posts/${a.id}`, { slug: 'dat-lich-2' })).data.slug, 'dat-lich-2');
    let r = await t.pub.get('/phan-mem/bai-viet/dat-lich-1');
    assert.equal(r.status, 301);
    assert.equal(r.headers.get('location'), '/phan-mem/bai-viet/dat-lich-2');
    assert.equal((await t.pub.get('/phan-mem/bai-viet/dat-lich-2')).status, 200);
    assert.deepEqual((await t.pub.get('/api/platform/public/posts/dat-lich-1')).data, { redirect: '/phan-mem/bai-viet/dat-lich-2' });
    // đổi lần hai: cả hai địa chỉ cũ cùng về địa chỉ mới nhất
    await t.sys.put(`/api/platform/posts/${a.id}`, { slug: 'dat-lich-3' });
    for (const old of ['dat-lich-1', 'dat-lich-2']) {
      r = await t.pub.get('/phan-mem/bai-viet/' + old);
      assert.equal(r.status, 301, old); assert.equal(r.headers.get('location'), '/phan-mem/bai-viet/dat-lich-3');
    }
    // địa chỉ cũ không dùng lại cho bài khác; quay lại địa chỉ cũ của chính bài thì được
    assert.equal((await t.sys.put(`/api/platform/posts/${b.id}`, { slug: 'dat-lich-1' })).status, 409);
    assert.equal((await t.sys.put(`/api/platform/posts/${a.id}`, { slug: 'dat-lich-1' })).status, 200);
    assert.equal((await t.pub.get('/phan-mem/bai-viet/dat-lich-1')).status, 200);
    assert.equal((await t.pub.get('/phan-mem/bai-viet/dat-lich-3')).status, 301);
    // sitemap chỉ có địa chỉ hiện tại
    const sm = (await t.pub.get('/sitemap.xml')).data;   // sitemap giữ 10 phút: chỉ hỏi một lần trong mỗi test
    assert.ok(sm.includes('/bai-viet/dat-lich-1<') && !sm.includes('/bai-viet/dat-lich-3<') && !sm.includes('/bai-viet/dat-lich-2<'));
    // gỡ bài: địa chỉ cũ cũng 404 (không chuyển hướng tới trang 404)
    await t.sys.post(`/api/platform/posts/${a.id}/unpublish`);
    for (const u of ['dat-lich-1', 'dat-lich-2', 'dat-lich-3']) assert.equal((await t.pub.get('/phan-mem/bai-viet/' + u)).status, 404, u);
  } finally { await t.stop(); }
});

test('ảnh: chữ ký PNG / JPEG / WebP, từ chối GIF, SVG, tệp giả, quá 1 MB, quá nhiều ảnh; ảnh bìa phải là ảnh của bài', async () => {
  const t = await start();
  try {
    const d = await draft(t), other = await draft(t, { title: 'Bài khác' });
    const up = (id, buf) => t.sys.post(`/api/platform/posts/${id}/media`, { data: typeof buf === 'string' ? buf : b64(buf) });
    for (const [buf, mime] of [[PNG, 'image/png'], [JPEG, 'image/jpeg'], [WEBP, 'image/webp']]) {
      const r = await up(d.id, buf);
      assert.equal(r.status, 200); assert.equal(r.data.mime, mime); assert.equal(r.data.size, buf.length);
    }
    assert.equal((await up(d.id, 'data:image/png;base64,' + b64(PNG))).status, 200, 'data URL');
    for (const [name, buf] of [['GIF', Buffer.from('GIF89a' + 'x'.repeat(40))], ['SVG', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>')],
      ['văn bản tên .png', Buffer.from('not an image at all, just text')], ['PNG cụt', PNG.subarray(0, 5)], ['RIFF không phải WebP', Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WAVE'), PAD])], ['rỗng', Buffer.alloc(0)]]) {
      const r = await up(d.id, buf);
      assert.equal(r.status, 400, name);
    }
    assert.equal((await up(d.id, '***không phải base64***')).status, 400);
    assert.equal((await t.sys.post(`/api/platform/posts/${d.id}/media`, {})).status, 400);
    // đúng 1 MB nhận, hơn 1 MB từ chối
    const big = Buffer.concat([PNG, Buffer.alloc(1048576 - PNG.length)]);
    assert.equal(big.length, 1048576);
    assert.equal((await up(other.id, big)).status, 200);
    assert.equal((await up(other.id, Buffer.concat([big, Buffer.from([1])]))).status, 400);
    // mỗi bài tối đa 20 ảnh (d đã có 4)
    for (let i = 0; i < 16; i++) assert.equal((await up(d.id, PNG)).status, 200);
    assert.equal((await up(d.id, PNG)).status, 400);
    // ảnh bìa
    const full = (await t.sys.get(`/api/platform/posts/${d.id}`)).data;
    const foreign = (await t.sys.get(`/api/platform/posts/${other.id}`)).data.media[0];
    assert.equal((await t.sys.put(`/api/platform/posts/${d.id}`, { cover_media_id: foreign.id })).status, 400, 'ảnh của bài khác');
    assert.equal((await t.sys.put(`/api/platform/posts/${d.id}`, { cover_media_id: 99999 })).status, 400);
    assert.equal((await t.sys.put(`/api/platform/posts/${d.id}`, { cover_media_id: full.media[0].id })).data.cover_url, full.media[0].url);
    // xóa ảnh bìa thì bài không còn bìa
    await t.sys.del(`/api/platform/posts/${d.id}/media/${full.media[0].id}`);
    assert.equal((await t.sys.get(`/api/platform/posts/${d.id}`)).data.cover_url, null);
    assert.equal((await t.sys.del(`/api/platform/posts/${d.id}/media/${foreign.id}`)).status, 404, 'không xóa ảnh của bài khác qua bài này');
  } finally { await t.stop(); }
});

test('Markdown: không lọt HTML / script / liên kết javascript; ảnh chỉ của chính bài; JSON-LD không bị phá bởi tiêu đề', async () => {
  const t = await start();
  try {
    const a = await draft(t, { title: 'Bài A' }), b = await draft(t, { title: 'Bài </script><img src=x onerror=alert(1)> B' });
    const mine = (await t.sys.post(`/api/platform/posts/${a.id}/media`, { data: b64(PNG) })).data;
    const theirs = (await t.sys.post(`/api/platform/posts/${b.id}/media`, { data: b64(PNG) })).data;
    await publish(t, b.id);   // bài B xuất bản: ảnh của B công khai
    const md = [
      '# Tiêu đề lớn', '', '<script>alert(1)</script> <b onclick="x()">đậm</b> <iframe src="https://evil.example"></iframe>', '',
      '[bấm](javascript:alert(1)) [ok](/phan-mem/bang-gia) [mail](mailto:a@b.vn?subject=x)', '',
      `![của tôi](${mine.url})`, `![của bài khác](${theirs.url})`, '![ngoài](https://evil.example/x.png)', '![tương đối](/uploads/x.png)', '',
      '| a | b |', '|---|---|', '| 1 | 2 |',
    ].join('\n');
    await t.sys.put(`/api/platform/posts/${a.id}`, { body: md });
    const pv = (await t.sys.post('/api/platform/posts/preview', { body: md, post_id: a.id })).data.html;
    await publish(t, a.id);
    const api = (await t.pub.get(`/api/platform/public/posts/${a.slug}`)).data.html;
    const page = (await t.pub.get(`/phan-mem/bai-viet/${a.slug}`)).data;
    for (const html of [pv, api, page]) {
      const body = html.includes('<main') ? html.slice(html.indexOf('<main')) : html;
      assert.ok(!/<script|<iframe|<b onclick|onerror=|javascript:/i.test(body.replace(/<script type="application\/ld\+json">[\s\S]*?<\/script>/g, '')), 'lọt HTML: ' + body.slice(0, 200));
      assert.ok(body.includes('&lt;script&gt;'), 'script phải hiện dạng chữ');
      assert.ok(body.includes(`<img src="${mine.url}"`), 'ảnh của bài phải hiện');
      assert.ok(!body.includes(theirs.url), 'ảnh của bài khác lọt vào');
      assert.ok(!body.includes('evil.example/x.png') && !body.includes('/uploads/x.png'), 'ảnh ngoài lọt vào');
      assert.ok(body.includes('href="/phan-mem/bang-gia"'));
      assert.ok(!body.includes('subject=x'), 'mailto có tham số');
    }
    // tiêu đề bài B có thẻ script: JSON-LD vẫn hợp lệ và không đóng sớm; HTML dùng dạng thoát
    const pb = (await t.pub.get(`/phan-mem/bai-viet/${b.slug}`)).data;
    assert.equal((pb.match(/<script/g) || []).length, ldAll(pb).length === 0 ? 0 : (pb.match(/<script type="application\/ld\+json">/g) || []).length);
    assert.ok(ldAll(pb).some((x) => x['@type'] === 'BlogPosting'));
    assert.ok(!pb.includes('<img src=x'), 'tiêu đề lọt HTML');
    // nội dung quá dài / sai kiểu
    assert.equal((await t.sys.put(`/api/platform/posts/${a.id}`, { body: 'x'.repeat(100001) })).status, 400);
    assert.equal((await t.sys.put(`/api/platform/posts/${a.id}`, { body: { x: 1 } })).status, 400);
    assert.equal((await t.sys.put(`/api/platform/posts/${a.id}`, { title: 'x'.repeat(151) })).status, 400);
    assert.equal((await t.sys.post('/api/platform/posts', { title: ' ' })).status, 400);
  } finally { await t.stop(); }
});

test('danh sách công khai phân trang, sắp theo ngày đăng mới nhất, kích thước bị chặn', async () => {
  const t = await start();
  try {
    for (let i = 1; i <= 23; i++) {
      const d = await draft(t, { title: `Bài số ${i}` });
      await publish(t, d.id);
      t.p.pdb.run('UPDATE blog_posts SET published_at = ? WHERE id = ?', new Date(Date.UTC(2026, 0, 1, 0, i)).toISOString(), d.id);
    }
    let r = (await t.pub.get('/api/platform/public/posts')).data;
    assert.equal(r.total, 23); assert.equal(r.pages, 3); assert.equal(r.page, 1); assert.equal(r.items.length, 10);
    assert.equal(r.items[0].title, 'Bài số 23');
    r = (await t.pub.get('/api/platform/public/posts?page=3')).data;
    assert.equal(r.items.length, 3); assert.equal(r.items[2].title, 'Bài số 1');
    assert.equal((await t.pub.get('/api/platform/public/posts?page=99')).data.page, 3, 'trang quá lớn thì về trang cuối');
    assert.equal((await t.pub.get('/api/platform/public/posts?page=abc&size=1000')).data.items.length, 20);
    assert.equal((await t.pub.get('/api/platform/public/posts?size=0')).data.items.length, 1);
    const a = (await t.sys.get('/api/platform/posts')).data;
    assert.equal(a.counts.published, 23);
    assert.ok(a.notice.includes('15/2023/QH15'), 'nhắc quy định quảng cáo y tế trong trình soạn');
    assert.equal((await t.sys.get('/api/platform/posts?status=xyz')).status, 400);
  } finally { await t.stop(); }
});
