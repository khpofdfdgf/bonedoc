// Kiểm thử trình xem DICOM: hình học xoay/reset, hit-test và phép đo sau xoay.
// Phần hình học nạp DicomViewer qua Vite (SSR) nên không cần trình duyệt; phần tương tác
// chạy Chrome không đầu qua scripts/ui-check.js nếu máy có Chrome/Edge.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { spawn } = require('node:child_process');
const { pathToFileURL } = require('node:url');
const { createRequire } = require('node:module');
const { makeDicom } = require('./fixtures/dicom');

const ROOT = path.join(__dirname, '..');
const WEB = path.join(ROOT, 'web');
const webRequire = createRequire(path.join(WEB, 'package.json'));
const CHROME = [process.env.CHROME_PATH, 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe', '/usr/bin/google-chrome', '/usr/bin/chromium',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find((p) => p && fs.existsSync(p));

let vite, viewer;
test.before(async () => {
  const { createServer } = await import(pathToFileURL(path.join(WEB, 'node_modules', 'vite', 'dist', 'node', 'index.js')).href);
  vite = await createServer({ root: WEB, configFile: false, logLevel: 'error', server: { middlewareMode: true }, appType: 'custom' });
  viewer = await vite.ssrLoadModule('/src/ui/dicom/DicomViewer.jsx');
});
test.after(async () => { if (vite) await vite.close(); });

const near = (a, b, eps = 1e-9) => Math.abs(a - b) <= eps;

test('hình học xoay: 0/90/180/270 nghịch đảo đúng với pan và zoom', () => {
  const { imageToStage, stageToImage } = viewer;
  const frame = { cols: 100, rows: 80 }, size = { w: 400, h: 300 }, scale = 1.7;
  for (const rot of [0, 90, 180, 270]) {
    const view = { x: 23, y: -17, z: 1.7, rot };
    for (const [x, y] of [[0, 0], [100, 0], [0, 80], [100, 80], [50, 40], [12.5, 63.25]]) {
      const [sx, sy] = imageToStage(x, y, frame, scale, view, size);
      const [bx, by] = stageToImage(sx, sy, frame, scale, view, size);
      assert.ok(near(bx, x) && near(by, y), `rot ${rot}: (${x},${y}) -> (${bx},${by})`);
    }
    const c = imageToStage(50, 40, frame, scale, view, size);
    assert.deepEqual(c, [size.w / 2 + view.x, size.h / 2 + view.y], `tâm ảnh phải cố định khi xoay ${rot}`);
  }
});

test('hit-test: điểm trong ảnh đúng, điểm ngoài bị loại ở mọi góc', () => {
  const { imageToStage, hitTestImage } = viewer;
  const frame = { cols: 100, rows: 80 }, size = { w: 400, h: 300 }, scale = 2;
  for (const rot of [0, 90, 180, 270]) {
    const view = { x: 0, y: 0, rot };
    for (const [x, y] of [[0, 0], [100, 0], [0, 80], [100, 80], [50, 40]]) {
      const [sx, sy] = imageToStage(x, y, frame, scale, view, size);
      const h = hitTestImage(sx, sy, frame, scale, view, size);
      assert.equal(h.inside, true);
      assert.ok(near(h.x, x) && near(h.y, y));
    }
    const out = hitTestImage(0, 0, frame, scale, view, size);
    assert.equal(out.inside, false, `góc ${rot}: góc khung nhìn không nằm trong ảnh`);
  }
});

test('phép đo sau xoay: đầu mút nghịch đảo đúng, khoảng cách không đổi', () => {
  const { imageToStage, stageToImage } = viewer;
  const frame = { cols: 100, rows: 80 }, size = { w: 400, h: 300 }, scale = 2;
  const a = [20, 40], b = [80, 40];
  for (const rot of [0, 90, 180, 270]) {
    const view = { x: 11, y: -9, rot };
    const A = imageToStage(a[0], a[1], frame, scale, view, size);
    const B = imageToStage(b[0], b[1], frame, scale, view, size);
    assert.ok(near(Math.hypot(B[0] - A[0], B[1] - A[1]), 60 * scale), `chiều dài màn hình góc ${rot}`);
    const ba = stageToImage(A[0], A[1], frame, scale, view, size);
    const bb = stageToImage(B[0], B[1], frame, scale, view, size);
    assert.ok(near(ba[0], a[0]) && near(ba[1], a[1]) && near(bb[0], b[0]) && near(bb[1], b[1]));
    // PixelSpacing 0,5 mm: phép đo tính trên tọa độ ảnh nên không phụ thuộc góc xoay.
    const mm = Math.hypot((bb[0] - ba[0]) * 0.5, (bb[1] - ba[1]) * 0.5);
    assert.ok(near(mm, 30), `góc ${rot}: ${mm} mm`);
  }
});

test('nút xoay/reset: xoay 90° theo vòng, reset chỉ xóa góc và giữ zoom/pan', () => {
  const { nextRot, rotateView, resetRotation } = viewer;
  assert.deepEqual([0, 90, 180, 270].map(nextRot), [90, 180, 270, 0]);
  let v = { z: 2.5, x: 10, y: 20, rot: 0 };
  for (const rot of [90, 180, 270, 0]) { v = rotateView(v); assert.deepEqual(v, { z: 2.5, x: 10, y: 20, rot }); }
  assert.deepEqual(resetRotation({ z: 2.5, x: 10, y: 20, rot: 270 }), { z: 2.5, x: 10, y: 20, rot: 0 });
});

test('giao diện: có nút xoay/đặt lại, không nạp module hóa đơn', () => {
  const React = webRequire('react');
  const { renderToStaticMarkup } = webRequire('react-dom/server');
  const html = renderToStaticMarkup(React.createElement(viewer.default, {
    series: [{ key: 's', label: 'CT thử', modality: 'CT', files: [{ url: '/x', name: 'x', instance_no: 1, kind: 'dicom' }] }], height: 300,
  }));
  assert.match(html, /aria-label="Xoay 90 độ"/);
  assert.match(html, /aria-label="Đặt lại xoay"/);
  assert.match(html, /Xoay 90°/);
  const src = fs.readFileSync(path.join(WEB, 'src', 'ui', 'dicom', 'DicomViewer.jsx'), 'utf8');
  assert.doesNotMatch(src, /from\s+['"][^'"]*(finance|invoice)/i, 'viewer không được import hóa đơn');
});

// ---- Tương tác trình duyệt (Chrome/Edge). Bỏ qua nếu máy không có trình duyệt.
async function flow({ B, base, step, sleep }) {
  const V = '[data-testid="dicom-viewer"]', cv = `${V} canvas`;
  const q = (s) => JSON.stringify(s);
  const click = async (sel) => {
    const ok = await B.ev(`(() => { const el = document.querySelector(${q(sel)}); if (!el) return false; el.click(); return true; })()`);
    if (!ok) throw new Error('không thấy ' + sel);
    await sleep(350);
  };
  const rot = () => B.text(`${V} .dcm-br`);
  const stats = () => B.ev(`(() => { const c = document.querySelector(${q(cv)}); const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    let l = 0, r = 0, t = 0, b = 0, nl = 0, nr = 0, nt = 0, nb = 0, y = 0;
    for (let py = 0; py < c.height; py++) for (let px = 0; px < c.width; px++) {
      const i = (py * c.width + px) * 4, v = d[i] + d[i + 1] + d[i + 2];
      if (px < c.width / 2) { l += v; nl++; } else { r += v; nr++; }
      if (py < c.height / 2) { t += v; nt++; } else { b += v; nb++; }
      if (d[i] > 200 && d[i + 1] > 180 && d[i + 2] < 80) y++;
    }
    return { l: l / nl, r: r / nr, t: t / nt, b: b / nb, y }; })()`);

  await B.goto(base + '/');
  await step('mở DicomViewer, canvas có ảnh', async () => {
    if (!(await B.waitFor(`document.querySelector('${cv}') && document.querySelector('${cv}').width > 0`, 20000))) throw new Error('canvas không hiện');
  });
  const s0 = await stats();
  await step('ảnh gốc: gradient sáng bên phải', async () => {
    if (!(s0.r > s0.l + 5)) throw new Error(JSON.stringify(s0));
    return `phải ${s0.r.toFixed(0)} > trái ${s0.l.toFixed(0)}`;
  });

  const rotateSel = `${V} button[aria-label="Xoay 90 độ"]`;
  await click(rotateSel);
  const s90 = await stats();
  await step('xoay 90°: canvas xoay, gradient sáng xuống dưới', async () => {
    if (!(s90.b > s90.t + 5)) throw new Error(JSON.stringify(s90));
    if (!(await rot()).includes('xoay 90°')) throw new Error('nhãn xoay: ' + (await rot()));
  });
  await click(rotateSel);
  const s180 = await stats();
  await step('xoay 180°: gradient sáng bên trái', async () => {
    if (!(s180.l > s180.r + 5)) throw new Error(JSON.stringify(s180));
  });
  await click(rotateSel);
  const s270 = await stats();
  await step('xoay 270°: gradient sáng lên trên', async () => {
    if (!(s270.t > s270.b + 5)) throw new Error(JSON.stringify(s270));
  });
  await click(rotateSel);
  const s360 = await stats();
  await step('xoay 360°: trở về hướng ban đầu', async () => {
    if (!(s360.r > s360.l + 5)) throw new Error(JSON.stringify(s360));
  });

  await click(rotateSel);
  await click(`${V} button[aria-label="Phóng to"]`);
  await step('xoay không làm mất zoom', async () => {
    const t = await rot();
    if (!t.includes('125%') || !t.includes('xoay 90°')) throw new Error(t);
  });
  await click(`${V} button[aria-label="Đặt lại xoay"]`);
  const sr = await stats();
  await step('đặt lại xoay: về 0°, giữ zoom, ảnh về hướng gốc', async () => {
    const t = await rot();
    if (t.includes('xoay') || !t.includes('125%')) throw new Error(t);
    if (!(sr.r > sr.l + 5)) throw new Error(JSON.stringify(sr));
  });
  await click(`${V} .dcm-bar button[title^="Đặt lại cửa sổ"]`);
  await step('đặt lại tất cả: xoay 0°, zoom 100%', async () => {
    const t = await rot();
    if (t.includes('xoay') || !t.includes('100%')) throw new Error(t);
  });

  // Đo trên ảnh đã xoay: nét đo và nhãn vẫn còn sau khi xoay tiếp.
  await click(rotateSel);
  await click(`${V} .dcm-group button[aria-pressed]:nth-of-type(5)`);
  const c = await B.ev(`(() => { const r = document.querySelector('${V} .dcm-stage').getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }; })()`);
  await B.cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: c.x - 60, y: c.y - 30, button: 'left', buttons: 1, clickCount: 1 });
  for (let i = 1; i <= 6; i++) await B.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: c.x - 60 + i * 20, y: c.y - 30 + i * 10, button: 'left', buttons: 1 });
  await B.cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: c.x + 60, y: c.y + 30, button: 'left', buttons: 0, clickCount: 1 });
  await sleep(350);
  const m0 = await stats();
  await click(rotateSel);
  await click(rotateSel);
  const m1 = await stats();
  await step('đo sau xoay: nét đo còn, không bị xóa/lệch khỏi canvas', async () => {
    if (m0.y < 30) throw new Error('không thấy nét đo: ' + JSON.stringify(m0));
    if (m1.y < 30) throw new Error('xoay làm mất nét đo: ' + JSON.stringify(m1));
    return `điểm vàng ${m0.y} -> ${m1.y}`;
  });
}

const browserTest = CHROME ? test : test.skip;
browserTest('tương tác: xoay/reset, zoom, phép đo sau xoay (Chrome)', { timeout: 180000 }, async () => {
  const work = fs.mkdtempSync(path.join(process.env.KIROCREW_SCRATCH || os.tmpdir(), 'dcm-rot-'));
  const web = WEB.replace(/\\/g, '/');
  fs.writeFileSync(path.join(work, 'index.html'), '<!doctype html><html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:0;background:#111}</style></head><body><div id="root"></div><script type="module" src="./main.jsx"></script></body></html>');
  fs.writeFileSync(path.join(work, 'main.jsx'), `import React from 'react';
import { createRoot } from 'react-dom/client';
import DicomViewer from '${web}/src/ui/dicom/DicomViewer.jsx';
const series = [{ key: 's', label: 'CT thử', modality: 'CT', files: [{ url: '/f.dcm', name: 'IM1', instance_no: 1, kind: 'dicom' }] }];
createRoot(document.getElementById('root')).render(<DicomViewer series={series} height={480} />);
`);
  fs.writeFileSync(path.join(work, 'flow.cjs'), `module.exports = ${flow.toString()};\n`);
  const dicom = makeDicom({ rows: 64, cols: 96, bits: 16, instance: 1 });
  const { createServer } = await import(pathToFileURL(path.join(WEB, 'node_modules', 'vite', 'dist', 'node', 'index.js')).href);
  const vs = await createServer({
    root: work, configFile: false, logLevel: 'error', esbuild: { jsx: 'automatic' },
    resolve: { alias: [
      { find: /^react-dom(\/.*)?$/, replacement: `${web}/node_modules/react-dom$1` },
      { find: /^react(\/.*)?$/, replacement: `${web}/node_modules/react$1` },
    ] },
    server: { middlewareMode: true, hmr: false, ws: false, fs: { allow: [work, WEB] } }, appType: 'custom',
  });
  const srv = http.createServer((req, res) => {
    const u = req.url.split('?')[0];
    if (u === '/f.dcm') { res.writeHead(200, { 'Content-Type': 'application/octet-stream' }); res.end(dicom); return; }
    if (u === '/' || u === '/index.html') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(fs.readFileSync(path.join(work, 'index.html')));
      return;
    }
    vs.middlewares(req, res);
  });
  await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
  const base = `http://127.0.0.1:${srv.address().port}`;
  const out = path.join(work, 'out');
  try {
    const child = spawn(process.execPath, ['--no-warnings', path.join(ROOT, 'scripts', 'ui-check.js'), '--base', base,
      '--users', 'none', '--flow', path.join(work, 'flow.cjs'), '--no-shots', '--out', out], { cwd: ROOT, env: { ...process.env }, stdio: ['ignore', 'pipe', 'pipe'] });
    let log = '';
    child.stdout.on('data', (d) => { log += d; });
    child.stderr.on('data', (d) => { log += d; });
    const code = await new Promise((ok) => child.on('close', ok));
    assert.equal(code, 0, log.slice(-5000));
  } finally {
    await new Promise((ok) => srv.close(ok));
    await vs.close();
    try { fs.rmSync(work, { recursive: true, force: true }); } catch { /* tệp còn mở */ }
  }
});