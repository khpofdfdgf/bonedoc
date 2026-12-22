// Đợt 6, nhóm APP: API công khai của trang tải app (platform/modules/getapp.js) và hàm thuần của trang /tai-app.
//   GET /api/platform/public/app-qr[?pk=MÃ]  -> SVG QR, chỉ chứa địa chỉ của chính máy chủ
//   GET /api/platform/public/getapp[?pk=MÃ]  -> { clinic: { code, name } | null }
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { pathToFileURL } = require('node:url');

process.env.CLINIC_KEY = 'a'.repeat(64);
process.env.PLATFORM_ADMIN_PASSWORD = 'SysAdmin2026x';
delete process.env.PUBLIC_URL;
const { createPlatform } = require('../core/platform');
const QR = require('../core/qr');
const { originOf } = require('../platform/modules/getapp');

const tmp = (p) => fs.mkdtempSync(path.join(process.env.KIROCREW_SCRATCH || os.tmpdir(), p));

async function start() {
  const web = tmp('app-web-'), mods = tmp('app-mods-');
  fs.writeFileSync(path.join(web, 'site.html'), '<!doctype html><html><head><!--SITE_HEAD--></head><body><div id="root"></div></body></html>');
  const p = createPlatform({ dataDir: tmp('app-data-'), webDir: web, publicDir: '', modulesDir: mods, log: () => {} });
  await new Promise((r) => p.server.listen(0, '127.0.0.1', r));
  const port = p.server.address().port;
  // fetch không cho đặt Host: dùng node:http
  const get = (u, headers = {}) => new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path: u, method: 'GET', headers }, (res) => {
      let b = ''; res.setEncoding('utf8'); res.on('data', (c) => { b += c; }); res.on('end', () => resolve({ status: res.statusCode, type: res.headers['content-type'] || '', text: b }));
    });
    req.on('error', reject); req.end();
  });
  return { p, port, get, stop: () => new Promise((r) => { p.server.close(() => { p.close(); r(); }); p.server.closeAllConnections?.(); }) };
}

test('app-qr: trả SVG hợp lệ, chỉ mã hóa địa chỉ của chính máy chủ (Host hợp lệ)', async () => {
  const s = await start();
  try {
    const r = await s.get('/api/platform/public/app-qr', { Host: `localhost:${s.port}` });
    assert.equal(r.status, 200, r.text);
    assert.match(r.type, /image\/svg\+xml/);
    assert.match(r.text, /^<svg[\s>]/);
    assert.match(r.text, /<\/svg>\s*$/);
    assert.equal(r.text, QR.svg(`http://localhost:${s.port}/app`, 6), 'QR = địa chỉ máy chủ + /app');
    // qua proxy https
    const h = await s.get('/api/platform/public/app-qr', { Host: 'app.example.vn', 'X-Forwarded-Proto': 'https' });
    assert.equal(h.text, QR.svg('https://app.example.vn/app', 6));
  } finally { await s.stop(); }
});

test('app-qr: Host lạ/độc không vào QR; có PUBLIC_URL thì luôn dùng PUBLIC_URL', async () => {
  const s = await start();
  try {
    for (const host of ['evil.com/x y', 'a b', 'ev"il.com', 'x.com@evil.com', '<s>']) {
      const r = await s.get('/api/platform/public/app-qr', { Host: host });
      assert.ok(r.status >= 400 && r.status < 500, `${host} -> ${r.status}`);
      assert.ok(!r.text.includes('<svg'), host);
    }
    process.env.PUBLIC_URL = 'https://bonedoc.vn/';
    const r = await s.get('/api/platform/public/app-qr', { Host: 'evil.example' });
    assert.equal(r.status, 200);
    assert.equal(r.text, QR.svg('https://bonedoc.vn/app', 6), 'bỏ qua Host khi có PUBLIC_URL');
    process.env.PUBLIC_URL = 'javascript:alert(1)';
    assert.equal(originOf({ host: 'ok.vn' }), 'http://ok.vn', 'PUBLIC_URL sai định dạng bị bỏ qua');
    process.env.PUBLIC_URL = 'https://bonedoc.vn/x?y';
    assert.equal(originOf({ host: 'ok.vn' }), 'http://ok.vn');
  } finally { delete process.env.PUBLIC_URL; await s.stop(); }
});

test('?pk: phòng khám hợp lệ có tên; mã sai, không có, bị khóa -> không lộ gì và QR không đổi', async () => {
  const s = await start();
  try {
    s.p.createTenant({ code: 'PKA', name: 'PK <An> Bình', plan_code: 'standard', owner_username: 'chu_a' }, null, '127.0.0.1');
    s.p.createTenant({ code: 'PKB', name: 'PK Bị Khóa', plan_code: 'standard', owner_username: 'chu_b' }, null, '127.0.0.1');
    s.p.pdb.run("UPDATE tenants SET status = 'suspended' WHERE code = 'PKB'");
    const H = { Host: 'h.vn' };
    const ok = JSON.parse((await s.get('/api/platform/public/getapp?pk=pka', H)).text);
    assert.deepEqual(ok, { clinic: { code: 'PKA', name: 'PK <An> Bình' } }, 'chỉ mã + tên');
    const none = (await s.get('/api/platform/public/getapp', H)).text;
    for (const pk of ['PKB', 'KHONGCO', 'a b', "x'--", 'P'.repeat(40)]) {
      const r = await s.get('/api/platform/public/getapp?pk=' + encodeURIComponent(pk), H);
      assert.equal(r.status, 200); assert.equal(r.text, none, pk);
      assert.deepEqual(JSON.parse(r.text), { clinic: null });
    }
    const base = (await s.get('/api/platform/public/app-qr', H)).text;
    for (const pk of ['PKB', 'KHONGCO']) assert.equal((await s.get('/api/platform/public/app-qr?pk=' + pk, H)).text, base, 'pk không hợp lệ: QR như không có pk');
    assert.equal((await s.get('/api/platform/public/app-qr?pk=PKA', H)).text, QR.svg('http://h.vn/app?pk=PKA', 6));
  } finally { await s.stop(); }
});

test('giới hạn tần suất theo IP -> 429', async () => {
  const s = await start();
  try {
    let last = 0;
    for (let i = 0; i < 40; i++) { last = (await s.get('/api/platform/public/getapp', { Host: 'h.vn' })).status; if (last === 429) break; }
    assert.equal(last, 429);
    assert.equal((await s.get('/api/platform/public/app-qr', { Host: 'h.vn' })).status, 429, 'dùng chung giới hạn');
  } finally { await s.stop(); }
});

test('/tai-app có trang (SEO mặc định) và hàm nhận hệ điều hành', async () => {
  const s = await start();
  try {
    const r = await s.get('/tai-app', { Host: 'h.vn' });
    assert.equal(r.status, 200); assert.match(r.text, /Tải app Bonedoc/);
  } finally { await s.stop(); }
  const os_ = await import(pathToFileURL(path.join(__dirname, '..', 'web', 'src', 'site', 'getapp', 'os.js')).href);
  assert.equal(os_.detectOs('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Safari/604.1', 5), 'ios');
  assert.equal(os_.detectOs('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari/605.1', 5), 'ios', 'iPad giả Mac');
  assert.equal(os_.detectOs('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari/605.1', 0), 'desktop');
  assert.equal(os_.detectOs('Mozilla/5.0 (Linux; Android 14; Pixel 8) Chrome/120', 5), 'android');
  assert.equal(os_.detectOs('Mozilla/5.0 (Windows NT 10.0) Chrome/120', 0), 'desktop');
  for (const o of os_.OS_LIST) assert.ok(os_.STEPS[o.key].steps.length >= 4, o.key);
  assert.match(os_.STEPS.ios.note, /16\.4/);
});

test('bố cục máy tính của /app: CSS có điều hướng trái, lưới trang chủ, hộp thoại giữa; điện thoại giữ nguyên', () => {
  const css = fs.readFileSync(path.join(__dirname, '..', 'web', 'src', 'patient', 'patient.css'), 'utf8');
  const i = css.indexOf('@media (min-width: 1024px)');
  assert.ok(i > 0, 'có khối >= 1024 px');
  const desk = css.slice(i);
  assert.match(desk, /\.pa-tabs \{[^}]*flex-direction: column/);
  assert.match(desk, /\[data-screen="home"\] \.pa-body \{[^}]*grid-template-columns/);
  assert.match(desk, /\.pa-sheet-bg \{[^}]*align-items: center/);
  assert.match(css.slice(0, i), /\.pa-app \{ max-width: 520px/, 'khung điện thoại không đổi');
  const app = fs.readFileSync(path.join(__dirname, '..', 'web', 'src', 'patient', 'App.jsx'), 'utf8');
  assert.match(app, /className="pa-brand"/);
});
