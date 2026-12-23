// Tên miền riêng của phòng khám (platform/modules/domains.js + core/site-html.js handleCustom): thêm, xác minh bằng TXT,
// trang của phòng khám ở gốc tên miền riêng, robots/sitemap riêng, /pk/<MÃ> chuyển 301, /platform không mở, Caddy hỏi được phép.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const dns = require('node:dns');
const http = require('node:http');

process.env.CLINIC_KEY = process.env.CLINIC_KEY || 'a'.repeat(64);
process.env.PLATFORM_ADMIN_PASSWORD = process.env.PLATFORM_ADMIN_PASSWORD || 'SysAdmin2026x';
const { createPlatform } = require('../core/platform');
const { normDomain } = require('../platform/modules/domains');

const tmp = (p) => fs.mkdtempSync(path.join(process.env.KIROCREW_SCRATCH || os.tmpdir(), p));
const content = { name: 'Phòng khám Sao Mai', tagline: 'Khám chữa bệnh gần nhà', about: 'Phòng khám đa khoa.', booking: true,
  branches: [{ id: 1, show: true, hours: [{ from_day: 1, to_day: 6, open: '07:30', close: '17:00' }] }],
  services: { hide_categories: [], hide_ids: [] }, people: [], news: { enabled: false, items: [] } };

test('normDomain: chuẩn hóa và từ chối tên không hợp lệ', () => {
  assert.equal(normDomain(' https://WWW.PhongKhamABC.vn/dat-lich?x=1 '), 'phongkhamabc.vn');
  assert.equal(normDomain('xn--phngkhm-yxa5c.vn'), 'xn--phngkhm-yxa5c.vn');
  for (const bad of ['', 'localhost', 'abc', '1.2.3.4', 'a..b.vn', '-a.vn', 'phòngkhám.vn', 'a b.vn', 'x.123']) assert.equal(normDomain(bad), null, bad);
});

test('tên miền riêng: thêm, xác minh TXT, trang ở gốc, robots/sitemap, chuyển 301, chặn /platform, domain-check', async () => {
  const web = tmp('cd-web-');
  fs.writeFileSync(path.join(web, 'site.html'), '<!doctype html><html><head><meta charset="utf-8">\n<!--SITE_HEAD-->\n</head><body><div id="root"></div></body></html>');
  fs.writeFileSync(path.join(web, 'index.html'), '<!doctype html><title>NHAN VIEN</title>');
  const saved = process.env.PUBLIC_URL;
  process.env.PUBLIC_URL = 'https://bonedoc.example';
  const p = createPlatform({ dataDir: tmp('cd-data-'), webDir: web, publicDir: '', log: () => {} });
  await new Promise((r) => p.server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${p.server.address().port}`;
  const jar = {};
  // fetch không cho đặt Host: yêu cầu tới tên miền riêng đi bằng node:http
  const port = () => p.server.address().port;
  const viaHost = (method, url, host) => new Promise((ok, no) => {
    const q = http.request({ host: '127.0.0.1', port: port(), path: url, method, headers: { Host: host } }, (r) => {
      let b = ''; r.setEncoding('utf8'); r.on('data', (c) => { b += c; });
      r.on('end', () => { const type = r.headers['content-type'] || ''; ok({ status: r.statusCode, location: r.headers.location || null, data: type.includes('json') ? JSON.parse(b || 'null') : b }); });
    });
    q.on('error', no); q.end();
  });
  const call = async (method, url, body, host) => {
    if (host) return viaHost(method, url, host);
    const res = await fetch(base + url, { method, redirect: 'manual', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'clinic', cookie: jar.c || '', ...(host ? { Host: host } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body) });
    const sc = res.headers.getSetCookie?.()[0]; if (sc) jar.c = sc.split(';')[0];
    const type = res.headers.get('content-type') || '';
    return { status: res.status, location: res.headers.get('location'), data: type.includes('json') ? await res.json() : await res.text() };
  };
  const origResolve = dns.promises.resolveTxt;
  try {
    p.createTenant({ code: 'PKD', name: 'Phòng khám Sao Mai', plan_code: 'pro', owner_username: 'chu_d', owner_password: 'Passw0rd123' }, null, '127.0.0.1');
    // chủ phòng khám xuất bản trang web
    const login = await call('POST', '/api/auth/login?clinic=PKD', { username: 'chu_d', password: 'Passw0rd123' });
    assert.equal(login.status, 200, JSON.stringify(login.data));
    if (login.data.must_change_password) assert.equal((await call('POST', '/api/auth/password?clinic=PKD', { old_password: 'Passw0rd123', new_password: 'MatKhau2026chu' })).status, 200);
    const dpa = (await call('GET', '/api/sub/dpa?clinic=PKD')).data;
    assert.equal((await call('POST', '/api/sub/dpa/accept?clinic=PKD', { version: dpa.document.version, agree: true })).status, 200);
    p.tenants.withTenantDb('PKD', (db) => db.run("INSERT INTO services(code, name, category, price) VALUES ('K1','Khám nội','exam',120000)"));
    assert.equal((await call('PUT', '/api/site/draft?clinic=PKD', { content })).status, 200);
    assert.equal((await call('POST', '/api/site/publish?clinic=PKD', {})).status, 200);
    jar.c = '';

    // admin hệ thống thêm tên miền
    assert.equal((await call('POST', '/api/platform/login', { username: 'sysadmin', password: process.env.PLATFORM_ADMIN_PASSWORD })).status, 200);
    const A = '/api/platform/tenants/PKD/domains';
    assert.equal((await call('POST', A, { domain: 'bonedoc.example' })).status, 400, 'không nhận tên miền của Bonedoc');
    assert.equal((await call('POST', A, { domain: 'x' })).status, 400);
    const add = await call('POST', A, { domain: 'https://www.PhongKhamABC.vn/' });
    assert.equal(add.status, 200, JSON.stringify(add.data));
    assert.equal(add.data.domain, 'phongkhamabc.vn'); assert.equal(add.data.status, 'pending');
    const txt = add.data.dns.find((r) => r.type === 'TXT');
    assert.equal(txt.name, '_bonedoc.phongkhamabc.vn'); assert.match(txt.value, /^bonedoc-verify=[0-9a-f]{32}$/);
    assert.equal(add.data.dns.find((r) => r.type === 'CNAME').value, 'bonedoc.example');
    assert.equal((await call('POST', A, { domain: 'phongkhamabc.vn' })).status, 409, 'trùng');

    // chưa xác minh: tên miền chưa mở trang (rơi về trang giới thiệu của nền tảng), Caddy không được cấp chứng chỉ
    assert.equal((await call('GET', '/api/platform/public/domain-check?domain=phongkhamabc.vn')).status, 404);
    assert.ok(!String((await call('GET', '/', undefined, 'phongkhamabc.vn')).data).includes('bonedoc-clinic'));

    // DNS sai mã, rồi đúng mã
    dns.promises.resolveTxt = async () => [['bonedoc-verify=sai']];
    let v = await call('POST', A + '/phongkhamabc.vn/verify');
    assert.equal(v.status, 200); assert.equal(v.data.ok, false); assert.match(v.data.error, /sai mã/);
    dns.promises.resolveTxt = async (name) => (name === '_bonedoc.phongkhamabc.vn' ? [['bonedoc-verify=', txt.value.split('=')[1]]] : []);
    v = await call('POST', A + '/phongkhamabc.vn/verify');
    assert.equal(v.data.ok, true, JSON.stringify(v.data)); assert.equal(v.data.item.status, 'verified');
    assert.equal((await call('GET', '/api/platform/public/domain-check?domain=phongkhamabc.vn')).status, 200);
    assert.equal((await call('GET', '/api/platform/public/domain-check?domain=www.phongkhamabc.vn')).status, 200);
    assert.equal((await call('GET', '/api/platform/public/domain-check?domain=khac.vn')).status, 404);

    // trang ở gốc tên miền riêng
    const H = 'phongkhamabc.vn';
    const home = await call('GET', '/', undefined, H);
    assert.equal(home.status, 200);
    assert.match(home.data, /<title>Phòng khám Sao Mai<\/title>/);
    assert.match(home.data, /<link rel="canonical" href="https:\/\/phongkhamabc\.vn\/">/);
    assert.match(home.data, /<meta name="bonedoc-clinic" content="PKD">/);
    assert.ok(!home.data.includes('/pk/PKD'), 'không còn /pk/PKD trong trang (liên kết, JSON-LD)');
    const sv = await call('GET', '/dich-vu', undefined, H);
    assert.equal(sv.status, 200); assert.match(sv.data, /canonical" href="https:\/\/phongkhamabc\.vn\/dich-vu"/);
    assert.equal((await call('GET', '/pk/PKD/dich-vu', undefined, H)).location, '/dich-vu');
    assert.equal((await call('GET', '/dich-vu', undefined, 'www.phongkhamabc.vn')).location, 'https://phongkhamabc.vn/dich-vu');
    assert.equal((await call('GET', '/dat-lich', undefined, H)).location, '/modules/reception_booking.html?clinic=PKD');
    assert.equal((await call('GET', '/app', undefined, H)).location, 'https://bonedoc.example/app', 'app người bệnh ở tên miền chính');
    assert.equal((await call('GET', '/platform', undefined, H)).status, 404);
    assert.match((await call('GET', '/quan-ly', undefined, H)).data, /NHAN VIEN/, 'nhân viên vẫn đăng nhập được ở tên miền riêng');
    assert.equal((await call('GET', '/khong-co-trang-nay', undefined, H)).status, 404);
    const rb = await call('GET', '/robots.txt', undefined, H);
    assert.match(rb.data, /Sitemap: https:\/\/phongkhamabc\.vn\/sitemap\.xml/); assert.match(rb.data, /Disallow: \/quan-ly/);
    const sm = await call('GET', '/sitemap.xml', undefined, H);
    assert.match(sm.data, /<loc>https:\/\/phongkhamabc\.vn\/<\/loc>/); assert.match(sm.data, /<loc>https:\/\/phongkhamabc\.vn\/dich-vu<\/loc>/);
    assert.ok(!sm.data.includes('/pk/'));
    // API công khai của phòng khám chạy ở tên miền riêng
    assert.equal((await call('GET', '/api/public/site?clinic=PKD', undefined, H)).status, 200);

    // tên miền chính: /pk/PKD chuyển hẳn sang tên miền riêng
    const mv = await call('GET', '/pk/PKD/dich-vu?x=1');
    assert.equal(mv.status, 301); assert.equal(mv.location, 'https://phongkhamabc.vn/dich-vu?x=1');
    assert.equal((await call('GET', '/pk/PKD')).location, 'https://phongkhamabc.vn/');

    // gỡ: trang quay về /pk/PKD
    assert.equal((await call('DELETE', A + '/phongkhamabc.vn')).status, 200);
    assert.equal((await call('GET', '/pk/PKD')).status, 200);
    assert.equal((await call('GET', '/api/platform/public/domain-check?domain=phongkhamabc.vn')).status, 404);
    const audit = p.pdb.all("SELECT action FROM platform_audit WHERE action LIKE 'domain_%'").map((r) => r.action);
    for (const a of ['domain_add', 'domain_verify', 'domain_remove']) assert.ok(audit.includes(a), a);
  } finally {
    dns.promises.resolveTxt = origResolve;
    if (saved === undefined) delete process.env.PUBLIC_URL; else process.env.PUBLIC_URL = saved;
    await new Promise((r) => { p.server.close(() => { p.close(); r(); }); p.server.closeAllConnections?.(); });
  }
});
