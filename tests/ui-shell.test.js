// Kiểm thử khung giao diện React (web/): icon, nhóm menu, phục vụ tệp tĩnh. Không dùng trình duyệt
// (kiểm tra bằng trình duyệt: node scripts/ui-check.js, xem docs/REACT_BRIEF.md).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { start } = require('./helper');

const WEB = path.join(__dirname, '..', 'web');
const loadIcons = () => import(pathToFileURL(path.join(WEB, 'src', 'ui', 'icons.js')).href).then((m) => m.default);

// Tên icon trong hợp đồng (docs/PHASE4_BRIEF.md mục 4)
const CONTRACT = ('home dashboard users user user-plus user-check id-card calendar calendar-plus calendar-check clock list-ordered repeat clipboard-list stethoscope file-medical flask scan pill package truck handshake receipt wallet invoice chart briefcase calendar-clock timer banknote heart megaphone message shield log building settings lock database alert-triangle bell ' +
  'search plus edit trash check x save printer download upload refresh filter eye eye-off phone logout key menu chevron-down chevron-right arrow-left info external').split(' ');

test('icons.js: đủ icon trong hợp đồng, SVG hợp lệ', async () => {
  const I = await loadIcons();
  assert.deepEqual(CONTRACT.filter((n) => !I.paths[n]), []);
  for (const [n, d] of Object.entries(I.paths)) assert.match(d, /^<(path|circle|rect|ellipse)/, n);
  for (const [n, d] of Object.entries(I.paths)) assert.doesNotMatch(d, /<script|on\w+=|javascript:/i, n);
  assert.ok(I.paths[I.DEFAULT]);
});

test('menu: mọi key của app có nhóm và icon trong bảng ánh xạ', async () => {
  const I = await loadIcons(), t = await start();
  try {
    const gids = I.groups.map((g) => g.id);
    const bad = [];
    for (const m of t.app.menus) {
      // Cách 1: bảng ánh xạ trong icons.js. Cách 2: menu tự khai báo icon (tên có trong icons.js) và nhóm (group hoặc theo module).
      const x = I.map[m.key];
      const groupOk = gids.includes(m.group) || I.groups.some((g) => g.modules.includes(m.module));
      const own = m.icon && I.paths[m.icon] && groupOk;
      if (!(x && gids.includes(x[0]) && I.paths[x[1]]) && !own) bad.push(m.key);
    }
    assert.deepEqual(bad, [], 'thiếu nhóm/icon (khai báo icon + group ở menu của module, hoặc trong web/src/ui/icons.js): ' + bad);
    for (const [k, [, icon]] of Object.entries(I.map)) assert.ok(I.paths[icon], `${k}: icon ${icon} không tồn tại`);
  } finally { await t.stop(); }
});

test('tệp tĩnh: bản dựng React trước, public/ sau; lưu đệm đúng; chặn ra ngoài thư mục', async () => {
  const { createApp } = require('../core/app');
  const dir = fs.mkdtempSync(path.join(process.env.KIROCREW_SCRATCH || os.tmpdir(), 'ui-static-'));
  const web = path.join(dir, 'dist'), pub = path.join(dir, 'public');
  fs.mkdirSync(path.join(web, 'assets'), { recursive: true });
  fs.mkdirSync(pub, { recursive: true });
  fs.writeFileSync(path.join(web, 'index.html'), '<!doctype html><div id="root"></div><script type="module" src="/assets/index-AbCd1234.js"></script>');
  fs.writeFileSync(path.join(web, 'assets', 'index-AbCd1234.js'), 'console.log(1)');
  fs.writeFileSync(path.join(pub, 'index.html'), 'GIAO DIỆN CŨ');
  fs.writeFileSync(path.join(pub, 'old.js'), 'cu()');
  fs.writeFileSync(path.join(dir, 'secret.txt'), 'bí mật');
  const app = createApp({ dbFile: path.join(dir, 't.db'), webDir: web, publicDir: pub, log: () => {} });
  await new Promise((r) => app.server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${app.server.address().port}`;
  try {
    const home = await fetch(base + '/');
    assert.equal(home.status, 200);
    assert.match(await home.text(), /id="root"/, 'trang chủ là bản dựng React');
    assert.equal(home.headers.get('cache-control'), 'no-cache');
    assert.match(home.headers.get('content-security-policy'), /default-src 'self'/);
    assert.equal(home.headers.get('x-frame-options'), 'DENY');
    const js = await fetch(base + '/assets/index-AbCd1234.js');
    assert.equal(js.status, 200);
    assert.match(js.headers.get('content-type'), /javascript/);
    assert.match(js.headers.get('cache-control'), /immutable/, 'tệp có mã băm lưu đệm lâu');
    const old = await fetch(base + '/old.js');
    assert.equal(old.status, 200, 'không có trong bản dựng thì lấy ở public/');
    assert.equal(await old.text(), 'cu()');
    const again = await fetch(base + '/', { headers: { 'If-Modified-Since': home.headers.get('last-modified') } });
    assert.equal(again.status, 304);
    const staff = await fetch(base + '/quan-ly');   // phần mềm nhân viên cũng mở ở /quan-ly
    assert.equal(staff.status, 200); assert.match(await staff.text(), /id="root"/);
    for (const bad of ['/../secret.txt', '/%2e%2e/secret.txt', '/assets/../../secret.txt', '/%00', '/khong-co.js']) {
      const r = await fetch(base + bad);
      assert.ok(r.status === 404 || r.status === 400, `${bad} -> ${r.status}`);
    }
  } finally {
    await new Promise((r) => { app.server.close(r); app.server.closeAllConnections?.(); });
  }
});

test('chưa dựng giao diện: trang chủ báo cách dựng (503), không trắng trang', async () => {
  const { createApp } = require('../core/app');
  const dir = fs.mkdtempSync(path.join(process.env.KIROCREW_SCRATCH || os.tmpdir(), 'ui-nobuild-'));
  const app = createApp({ dbFile: path.join(dir, 't.db'), webDir: path.join(dir, 'khong-co-dist'), publicDir: path.join(dir, 'khong-co-public'), log: () => {} });
  await new Promise((r) => app.server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${app.server.address().port}`;
  try {
    const r = await fetch(base + '/');
    assert.equal(r.status, 503);
    assert.equal(r.headers.get('cache-control'), 'no-store');
    assert.match(r.headers.get('content-security-policy'), /default-src 'self'/);
    assert.match(await r.text(), /npm\.cmd run build/);
    assert.equal((await fetch(base + '/assets/x-AbCd1234.js')).status, 404, 'tệp khác vẫn 404');
  } finally {
    await new Promise((r) => { app.server.close(r); app.server.closeAllConnections?.(); });
  }
});

test('web/: chỉ React là thư viện chạy; máy chủ không có thư viện ngoài', () => {
  const web = JSON.parse(fs.readFileSync(path.join(WEB, 'package.json'), 'utf8'));
  assert.deepEqual(Object.keys(web.dependencies).sort(), ['react', 'react-dom']);
  const root = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8'));
  assert.equal(root.dependencies, undefined, 'package.json gốc không có dependencies');
  assert.ok(fs.existsSync(path.join(WEB, 'index.html')));
});
