#!/usr/bin/env node
// Dựng lại ảnh của trang web phần mềm (/ và /phan-mem/...), không cần thư viện ngoài. Chạy sau khi giao diện đổi:
//   node scripts/build-site-images.js                 chụp lại ảnh màn hình + dựng lại ảnh chia sẻ
//   node scripts/build-site-images.js --only shots    chỉ ảnh chụp màn hình   (web/public/site/img/<id>-640.webp, -1280.webp)
//   node scripts/build-site-images.js --only og       chỉ ảnh chia sẻ 1200x630 (web/public/site/og/<tên>.png)
//   node scripts/build-site-images.js --list          in các mục menu của tài khoản mẫu (để chọn màn hình chụp)
//   --build               dựng giao diện React vào thư mục tạm (mặc định dùng web/dist; chưa có thì tự dựng)
//   --base http://...     chụp từ máy chủ đang chạy thay vì dựng máy chủ tạm (không tạo dữ liệu mẫu; cần Chrome/Edge)
//   --out THƯ_MỤC         nơi ghi ảnh (mặc định web/public/site)
//   --keep                giữ thư mục tạm (dữ liệu, bản dựng) để xem lại
// Cách làm: máy chủ TẠM + dữ liệu mẫu (tên giả, không dữ liệu thật) -> Chrome không đầu (giao thức DevTools) chụp màn hình thật ->
// WebP. Ảnh chia sẻ vẽ từ mẫu SVG (hero.svg + chữ) rồi chụp bằng cùng Chrome. Không tải gì từ Internet, không đụng data/ thật.
// Danh sách màn hình ở SCREENS, chữ ảnh chia sẻ ở OG. Chữ thay thế, kích thước ảnh nằm ở web/src/site/software/art.jsx (SHOTS).
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const net = require('node:net');
const crypto = require('node:crypto');
const { spawn, spawnSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..');
const PW = process.env.DEMO_PASSWORD || 'Demo@12345';
const A = (() => { const o = {}, a = process.argv.slice(2); for (let i = 0; i < a.length; i++) if (a[i].startsWith('--')) { const k = a[i].slice(2); if (a[i + 1] !== undefined && !a[i + 1].startsWith('--')) o[k] = a[++i]; else o[k] = true; } return o; })();
const OUT = path.resolve(A.out && A.out !== true ? A.out : path.join(ROOT, 'web', 'public', 'site'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...m) => console.log(...m);

// ---------- Cấu hình ----------
// Ảnh màn hình phần mềm nhân viên: tài khoản mẫu (PK001) + mục menu. wait = chờ thêm (ms) cho biểu đồ vẽ xong.
const SCREENS = [
  { id: 'tiep-don', user: 'tieptan_kv1', key: 'queue' },
  { id: 'kham-benh', user: 'bacsi_kv1', key: 'clin_exam' },
  { id: 'thu-ngan', user: 'thungan_kv1', key: 'fin_billing' },
  { id: 'kho-thuoc', user: 'duocsi_kv1', key: 'ph_stock' },
  { id: 'bao-cao', user: 'quanly_kv1', key: 'fin_dashboard', wait: 1200 },
];
const SIZES = [640, 1280];          // chiều rộng ảnh (srcset); ảnh điện thoại chỉ có 390
const SHOT_W = 1280, SHOT_H = 800;  // khung chụp (px)
const WEBP_Q = { 640: 72, 1280: 76, 390: 74 };
const PHONE = { id: 'app-benh-nhan', phone: '0912345678', w: 390, h: 800 };

// Ảnh chia sẻ 1200x630: tên tệp (không đuôi) -> { title, sub }. Máy chủ chọn tệp theo trang (platform/modules/marketing/pages.js OG_FILE).
const OG = {
  'trang-chu': { title: 'Phần mềm quản lý phòng khám nhiều cơ sở', sub: 'Tiếp đón, khám bệnh, kê đơn, xét nghiệm, nhà thuốc, thu ngân và app cho người bệnh trên một hệ thống.' },
  'tinh-nang': { title: 'Tính năng phần mềm quản lý phòng khám', sub: 'Từ tiếp đón, khám bệnh, xét nghiệm đến kho thuốc, thu phí, nhân sự và chăm sóc khách hàng.' },
  'giai-phap': { title: 'Giải pháp theo loại phòng khám', sub: 'Đa khoa, chuyên khoa, nha khoa, chẩn đoán hình ảnh, chuỗi chi nhánh, nhà thuốc và giao thuốc.' },
  'bang-gia': { title: 'Bảng giá phần mềm quản lý phòng khám', sub: 'Các gói thuê bao theo tháng hoặc theo năm. Có thể dùng thử trước.' },
  'dung-thu': { title: 'Đăng ký dùng thử Bonedoc', sub: 'Dùng thử 30 ngày, không cần thẻ thanh toán. Chúng tôi tạo phòng khám dùng thử cho bạn.' },
  'hoi-dap': { title: 'Hỏi đáp về Bonedoc', sub: 'Dữ liệu lưu thế nào, dùng thử, gửi tin nhắn, hóa đơn điện tử, BHYT và bảo vệ dữ liệu cá nhân.' },
  'bai-viet': { title: 'Bài viết về quản lý phòng khám', sub: 'Kinh nghiệm quản lý phòng khám và cách dùng phần mềm Bonedoc.' },
  'phap-ly': { title: 'Điều khoản và chính sách dữ liệu', sub: 'Cách Bonedoc xử lý thông tin cá nhân và điều khoản sử dụng dịch vụ.' },
};

// ---------- Tiện ích ----------
const freePort = () => new Promise((ok, no) => { const s = net.createServer(); s.on('error', no); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => ok(p)); }); });
function findChrome() {
  const c = [process.env.CHROME_PATH, 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
    '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'];
  return c.find((p) => p && fs.existsSync(p));
}
const escXml = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
// Ngắt chữ thành các dòng không quá n ký tự (theo từ)
function wrap(text, n) { const out = []; let cur = ''; for (const w of String(text).split(/\s+/)) { if (cur && (cur + ' ' + w).length > n) { out.push(cur); cur = w; } else cur = cur ? cur + ' ' + w : w; } if (cur) out.push(cur); return out; }

// ---------- Chrome (giao thức DevTools) ----------
async function launchChrome(dir) {
  const exe = findChrome();
  if (!exe) throw new Error('Không tìm thấy Chrome/Edge (đặt CHROME_PATH)');
  const prof = fs.mkdtempSync(path.join(dir, 'chrome-'));
  const ch = spawn(exe, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${prof}`, '--hide-scrollbars', '--no-first-run', '--no-default-browser-check',
    '--disable-extensions', '--mute-audio', '--disable-gpu', '--lang=vi-VN', 'about:blank'], { stdio: 'ignore' });
  let port;
  for (let i = 0; i < 150 && !port; i++) { await sleep(100); try { port = fs.readFileSync(path.join(prof, 'DevToolsActivePort'), 'utf8').split('\n')[0]; } catch { /* chưa có */ } }
  if (!port) { ch.kill(); throw new Error('Chrome không mở cổng DevTools'); }
  const tgt = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json();
  const ws = new WebSocket(tgt.webSocketDebuggerUrl);
  await new Promise((ok, no) => { ws.addEventListener('open', ok, { once: true }); ws.addEventListener('error', no, { once: true }); });
  let id = 0; const pend = new Map();
  ws.addEventListener('message', (m) => { const d = JSON.parse(m.data); if (d.id && pend.has(d.id)) { pend.get(d.id)(d); pend.delete(d.id); } });
  const cdp = (method, params = {}) => new Promise((ok, no) => { const i = ++id; pend.set(i, (d) => (d.error ? no(new Error(method + ': ' + d.error.message)) : ok(d.result))); ws.send(JSON.stringify({ id: i, method, params })); });
  await cdp('Page.enable'); await cdp('Runtime.enable');
  const ev = async (expression) => {
    const r = await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result?.value;
  };
  const B = {
    cdp, ev,
    viewport: (w, h, mobile = false) => cdp('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile }),
    async goto(url) { await cdp('Page.navigate', { url }); await sleep(300); await B.ready(); },
    // Chờ trang tải xong và hết ô "Đang tải" (tối đa 15 s)
    async ready(ms = 15000) {
      const t0 = Date.now(); await sleep(300);
      while (Date.now() - t0 < ms) {
        let st = false; try { st = await ev("document.readyState === 'complete' && !document.querySelector('#main .loading, #root > .loading, .pa-loading')"); } catch { /* trang đang đổi */ }
        if (st) { await sleep(500); return true; }
        await sleep(150);
      }
      return false;
    },
    async waitFor(expr, ms = 10000) { const t0 = Date.now(); while (Date.now() - t0 < ms) { try { const v = await ev(expr); if (v) return v; } catch { /* trang đang đổi */ } await sleep(150); } return null; },
    // Chụp thành WebP; scale < 1 thu nhỏ khi chụp (nét hơn tự thu ảnh sau)
    async shot(w, h, scale, quality, fmt = 'webp') {
      const r = await cdp('Page.captureScreenshot', { format: fmt, ...(fmt === 'webp' ? { quality } : {}), clip: { x: 0, y: 0, width: w, height: h, scale } });
      return Buffer.from(r.data, 'base64');
    },
    async clearSession() { await cdp('Network.enable'); await cdp('Network.clearBrowserCookies'); },
    close() { try { ws.close(); } catch { /* đã đóng */ } try { ch.kill(); } catch { /* đã dừng */ } setTimeout(() => { try { fs.rmSync(prof, { recursive: true, force: true }); } catch { /* còn giữ tệp */ } }, 800); },
  };
  return B;
}

// ---------- Máy chủ tạm + dữ liệu mẫu ----------
async function startServer(tmp) {
  let dist = process.env.WEB_DIST ? path.resolve(process.env.WEB_DIST) : path.join(ROOT, 'web', 'dist');
  if (A.build || !fs.existsSync(path.join(dist, 'index.html'))) {
    dist = path.join(tmp, 'dist');
    const env = { ...process.env, WEB_OUT: dist, WEB_ENTRIES: 'index,patient,site' };
    for (const k of ['WEB_PAGES', 'WEB_PLATFORM_PAGES', 'WEB_STAFF_SCREENS', 'WEB_PATIENT_SCREENS', 'WEB_PATIENT_CARDS']) delete env[k];
    const r = spawnSync(process.execPath, [path.join(ROOT, 'web', 'node_modules', 'vite', 'bin', 'vite.js'), 'build', '--logLevel', 'warn', '--bypass-lock'], { cwd: path.join(ROOT, 'web'), env, encoding: 'utf8' });
    if (r.status !== 0) throw new Error('Lỗi dựng giao diện\n' + r.stdout + r.stderr);
    log('Đã dựng giao diện vào ' + dist);
  }
  const dataDir = path.join(tmp, 'data');
  fs.mkdirSync(dataDir, { recursive: true });
  const env = { ...process.env, DATA_DIR: dataDir, CLINIC_KEY: crypto.randomBytes(32).toString('hex'), NODE_ENV: 'development', DEV_OTP: '1', WEB_DIST: dist, DEMO_PASSWORD: PW,
    SCHED_OFF: '1', CLINIC_BACKUP_KEY: crypto.randomBytes(32).toString('hex') };
  for (const k of ['HTTPS', 'PUBLIC_URL', 'WEB_OUT', 'WEB_ENTRIES', 'PORT']) delete env[k];
  const s = spawnSync(process.execPath, ['--no-warnings', path.join(ROOT, 'scripts', 'seed-platform-demo.js')], { cwd: ROOT, env, encoding: 'utf8' });
  if (s.status !== 0) throw new Error('Lỗi tạo dữ liệu mẫu\n' + s.stdout + s.stderr);
  const port = await freePort();
  const fd = fs.openSync(path.join(tmp, 'server.log'), 'w');
  const srv = spawn(process.execPath, ['--no-warnings', path.join(ROOT, 'server.js')], { cwd: ROOT, env: { ...env, PORT: String(port), HOST: '127.0.0.1' }, stdio: ['ignore', fd, fd] });
  const base = `http://127.0.0.1:${port}`;
  let up = false;
  for (let i = 0; i < 100 && !up; i++) { await sleep(150); try { up = (await fetch(base + '/favicon.svg')).ok; } catch { /* chưa lên */ } }
  if (!up) { srv.kill(); throw new Error('Máy chủ tạm không chạy được: ' + fs.readFileSync(path.join(tmp, 'server.log'), 'utf8').slice(-1500)); }
  log('Máy chủ tạm: ' + base);
  return { base, stop: () => { try { srv.kill(); } catch { /* đã dừng */ } } };
}

// Client API bằng Node (đăng nhập tài khoản mẫu, gọi API để tạo dữ liệu)
async function apiClient(base, username, code = 'PK001') {
  let cookie = '';
  const call = async (method, url, body) => {
    const res = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'clinic', 'X-Clinic': code, ...(cookie ? { cookie } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
    for (const c of res.headers.getSetCookie?.() || []) cookie = [cookie, c.split(';')[0]].filter(Boolean).join('; ');
    const data = (res.headers.get('content-type') || '').includes('json') ? await res.json().catch(() => ({})) : await res.text();
    return { status: res.status, data };
  };
  const r = await call('POST', '/api/auth/login?clinic=' + code, { username, password: PW });
  if (r.status !== 200) throw new Error(`Đăng nhập ${username}: ${r.status} ${JSON.stringify(r.data).slice(0, 200)}`);
  return { get: (u) => call('GET', u), post: (u, b = {}) => call('POST', u, b), put: (u, b = {}) => call('PUT', u, b) };
}

// ---------- Chụp màn hình ----------
async function loginStaff(B, base, user, code = 'PK001') {
  await B.clearSession();
  await B.goto(base + '/favicon.svg');
  const r = await B.ev(`(async () => {
    try { localStorage.clear(); localStorage.setItem('clinic', ${JSON.stringify(code)}); } catch (e) {}
    const h = { 'Content-Type': 'application/json', 'X-Requested-With': 'clinic', 'X-Clinic': ${JSON.stringify(code)} };
    const r = await fetch('/api/auth/login?clinic=' + ${JSON.stringify(code)}, { method: 'POST', headers: h, body: JSON.stringify({ username: ${JSON.stringify(user)}, password: ${JSON.stringify(PW)} }) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok || d.need_otp || d.must_change_password) return { ok: false, error: r.status + ' ' + (d.error || '') };
    const me = await (await fetch('/api/me', { headers: h })).json();
    return { ok: true, menu: (me.menu || []).map((m) => m.key + ':' + m.label) };
  })()`);
  if (!r.ok) throw new Error('Đăng nhập ' + user + ' không được: ' + r.error);
  return r.menu;
}

async function captureStaff(B, base, outImg) {
  await B.viewport(SHOT_W, SHOT_H);
  for (const s of SCREENS) {
    const menu = await loginStaff(B, base, s.user);
    if (A.list) { log(s.user + ': ' + menu.join(' | ')); continue; }
    await B.goto(`${base}/quan-ly#${s.key}`);
    await B.ev('location.reload()'); await sleep(400); await B.ready();
    if (!(await B.waitFor(`!!document.querySelector('[data-page="${s.key}"], [data-legacy="${s.key}"]')`, 15000))) throw new Error('Không mở được màn hình ' + s.key);
    await sleep(s.wait || 600);
    for (const w of SIZES) {
      const buf = await B.shot(SHOT_W, SHOT_H, w / SHOT_W, WEBP_Q[w]);
      fs.writeFileSync(path.join(outImg, `${s.id}-${w}.webp`), buf);
      log(`  ${s.id}-${w}.webp ${(buf.length / 1024).toFixed(1)} KB`);
    }
  }
}

// App người bệnh trên điện thoại (390x800): đăng nhập bằng SĐT mẫu + mã thử của máy chủ OTP mô phỏng
async function capturePhone(B, base, outImg) {
  await B.clearSession();
  await B.viewport(PHONE.w, PHONE.h, true);
  await B.goto(base + '/app');
  await B.ev("fetch('/api/patient/auth/logout', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'clinic' }, body: '{}' }).catch(() => 0)");
  await B.goto(base + '/app#home');
  await B.ev('location.reload()'); await sleep(500); await B.ready();
  if (!(await B.waitFor("!!document.querySelector('.pa-login input[name=id]')", 15000))) throw new Error('Không thấy màn hình đăng nhập app người bệnh');
  const set = (sel, v) => B.ev(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); const p = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value'); p.set.call(el, ${JSON.stringify(v)}); el.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
  await set('.pa-login input[name=id]', PHONE.phone);
  // Máy chủ giới hạn gửi mã (seed app người bệnh vừa xin mã cho cùng số): chờ rồi bấm lại
  let code = null;
  for (let k = 0; k < 3 && !code; k++) {
    await B.ev("document.querySelector('.pa-login button[type=submit]').click()");
    code = await B.waitFor("document.querySelector('[data-dev-code]')?.dataset.devCode", k ? 10000 : 6000);
    if (!code && k < 2) { log('  chờ 40 giây để được gửi lại mã thử...'); await sleep(40000); }
  }
  if (!code) throw new Error('Không thấy mã thử (máy chủ phải chạy OTP mô phỏng): ' + String(await B.ev('document.body.innerText')).slice(0, 300));
  await set('.pa-login .pa-otp', code);
  if (!(await B.waitFor("!!document.querySelector('.pa-tabs')", 15000))) throw new Error('Không vào được trang chủ app người bệnh (đã chạy scripts/seed-patient-demo.js chưa?)');
  await sleep(1200); await B.ready();
  const buf = await B.shot(PHONE.w, PHONE.h, 1, WEBP_Q[390]);
  fs.writeFileSync(path.join(outImg, `${PHONE.id}-390.webp`), buf);
  log(`  ${PHONE.id}-390.webp ${(buf.length / 1024).toFixed(1)} KB`);
}

// ---------- Ảnh chia sẻ ----------
function ogSvg({ title, sub }, heroUri) {
  const t = wrap(title, 21).slice(0, 3), s = wrap(sub, 40).slice(0, 4);
  const y0 = 250 - (t.length - 1) * 28;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
  <!-- Mẫu ảnh chia sẻ (og:image) 1200x630. Dựng lại bằng scripts/build-site-images.js -->
  <defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#f1faf6"/><stop offset="1" stop-color="#d9efe5"/></linearGradient>
  <linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#12936a"/><stop offset="1" stop-color="#0b6e4f"/></linearGradient></defs>
  <rect width="1200" height="630" fill="url(#bg)"/>
  <rect x="0" y="0" width="14" height="630" fill="url(#g)"/>
  <image href="${heroUri}" x="690" y="150" width="490" height="306"/>
  <g transform="translate(64 64)"><rect width="56" height="56" rx="14" fill="url(#g)"/><path d="M24 12h8v12h12v8H32v12h-8V32H12v-8h12z" fill="#fff"/></g>
  <text x="136" y="104" font-family="'Segoe UI',system-ui,Arial,sans-serif" font-size="38" font-weight="700" fill="#0b6e4f">Bonedoc</text>
  <g font-family="'Segoe UI',system-ui,Arial,sans-serif" fill="#14201b">
    ${t.map((l, i) => `<text x="64" y="${y0 + i * 62}" font-size="54" font-weight="700">${escXml(l)}</text>`).join('\n    ')}
    ${s.map((l, i) => `<text x="64" y="${y0 + t.length * 62 + 6 + i * 36}" font-size="27" fill="#3c4a44">${escXml(l)}</text>`).join('\n    ')}
  </g>
  <rect x="64" y="540" width="300" height="48" rx="24" fill="url(#g)"/>
  <text x="214" y="572" text-anchor="middle" font-family="'Segoe UI',system-ui,Arial,sans-serif" font-size="24" font-weight="600" fill="#fff">Dùng thử 30 ngày</text>
</svg>`;
}

async function captureOg(B, outOg) {
  const hero = fs.readFileSync(path.join(OUT, 'img', 'hero.svg'));
  const heroUri = 'data:image/svg+xml;base64,' + hero.toString('base64');
  await B.viewport(1200, 630);
  for (const [name, o] of Object.entries(OG)) {
    const svg = ogSvg(o, heroUri);
    fs.writeFileSync(path.join(outOg, name + '.svg'), svg);
    await B.goto('data:image/svg+xml;base64,' + Buffer.from(svg).toString('base64'));
    const png = await B.shot(1200, 630, 1, 0, 'png');
    fs.writeFileSync(path.join(outOg, name + '.png'), png);
    log(`  og/${name}.png ${(png.length / 1024).toFixed(1)} KB`);
  }
}

async function main() {
  const only = A.only && A.only !== true ? String(A.only) : 'all';
  const wantShots = (only === 'all' || only === 'shots') || A.list, wantOg = (only === 'all' || only === 'og') && !A.list;
  const outImg = path.join(OUT, 'img'), outOg = path.join(OUT, 'og');
  fs.mkdirSync(outImg, { recursive: true }); fs.mkdirSync(outOg, { recursive: true });
  const tmp = fs.mkdtempSync(path.join(process.env.KIROCREW_SCRATCH || os.tmpdir(), 'site-img-'));
  let srv = null, B = null;
  try {
    B = await launchChrome(tmp);
    if (wantShots) {
      let base = A.base && A.base !== true ? String(A.base).replace(/\/$/, '') : null;
      if (!base) {
        srv = await startServer(tmp); base = srv.base;
        const p = spawnSync(process.execPath, ['--no-warnings', path.join(ROOT, 'scripts', 'seed-patient-demo.js'), '--base', base], { cwd: ROOT, env: { ...process.env, DEMO_PASSWORD: PW }, encoding: 'utf8' });
        if (p.status !== 0) log('CẢNH BÁO: seed app người bệnh lỗi: ' + (p.stdout + p.stderr).slice(-300));
        await seedDemo(base);
      }
      log('Ảnh chụp màn hình:');
      await captureStaff(B, base, outImg);
      if (!A.list) await capturePhone(B, base, outImg);
    }
    if (wantOg) { log('Ảnh chia sẻ:'); await captureOg(B, outOg); }
    log('Xong. Ảnh ở ' + OUT);
  } finally {
    if (B) B.close();
    if (srv) srv.stop();
    if (!A.keep) setTimeout(() => { try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* còn giữ tệp */ } }, 1500);
    else log('Giữ thư mục tạm: ' + tmp);
  }
}

// Dữ liệu mẫu cho các màn hình trông có việc: kho thuốc có lô, vài lượt khám đã thu tiền, vài người đang chờ. Chỉ tên giả, số điện thoại giả.
// Dùng API thật như người dùng (cùng cách scripts/ui-flows/f2-data.js).
async function seedDemo(base) {
  const ok = (r, what) => { if (r.status >= 300) throw new Error(`${what}: ${r.status} ${JSON.stringify(r.data).slice(0, 200)}`); return r.data; };
  const who = {};
  const login = async (u) => (who[u] ||= await apiClient(base, u));
  const rec = await login('tieptan_kv1'), doc = await login('bacsi_kv1'), cash = await login('thungan_kv1'), ph = await login('duocsi_kv1');
  // Kho thuốc: một nhà cung cấp, mỗi thuốc một lô (một lô gần hết hạn để có cảnh báo)
  const dd = ok(await ph.get('/api/ph/drugs'), 'danh mục thuốc');
  const drugs = (Array.isArray(dd) ? dd : dd.drugs || []).filter((d) => !d.control_class || d.control_class === 'normal').slice(0, 8);
  const day = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
  if (drugs.length) {
    const sup = ok(await ph.post('/api/ph/suppliers', { name: 'Công ty Dược Hòa An', tax_code: '0312345678', license_expiry: day(900), payment_days: 30 }), 'nhà cung cấp').id;
    ok(await ph.post('/api/ph/receipts', { supplier_id: sup, invoice_no: 'HD-0001', items: drugs.map((d, i) => ({ drug_id: d.id, batch_no: 'L' + (240 + i), expiry_date: day(260 + i * 60), qty: [240, 120, 60, 300, 80, 150, 40, 200][i], unit_cost: 800 + i * 350 })) }), 'nhập kho');
  }
  // Lượt khám: 4 người đã khám xong và thu tiền, 1 người đang khám, 3 người đang chờ
  const people = [['Nguyễn Thị Lan', '1988-04-12', 'female'], ['Trần Văn Hùng', '1962-09-30', 'male'], ['Lê Minh Châu', '2001-01-20', 'female'], ['Phạm Quốc Đạt', '1995-06-05', 'male'],
    ['Võ Thị Mai', '1979-11-02', 'female'], ['Đặng Anh Tuấn', '1990-08-17', 'male'], ['Bùi Ngọc Hà', '1999-03-09', 'female'], ['Hoàng Gia Bảo', '1984-12-25', 'male']];
  const svc = ok(await cash.get('/api/finance/services'), 'bảng giá').services.filter((s) => s.price > 0 && s.category !== 'imaging');
  const visits = [];
  for (const [i, [full_name, dob, gender]] of people.entries()) {
    const p = ok(await rec.post('/api/reception/patients', { full_name, dob, gender, phone: '09120008' + String(10 + i), address: 'Hà Nội', consent: true, confirm_new: true }), 'bệnh nhân');
    const v = ok(await rec.post('/api/reception/visits', { patient_id: p.id ?? p.patient?.id, payer: 'self', reason: ['Ho, sổ mũi', 'Đau lưng', 'Khám tổng quát', 'Đau đầu', 'Sốt nhẹ', 'Đau họng', 'Tái khám', 'Mệt mỏi'][i], room: i % 2 ? 'PK2' : 'PK1' }), 'đăng ký khám');
    visits.push(v.id ?? v.visit?.id ?? v.visit_id);
  }
  ok(await cash.post('/api/finance/shifts/open', { counter: 'Q1' }), 'mở ca').ok;
  for (const [i, vid] of visits.slice(0, 5).entries()) {
    const st = ok(await doc.post(`/api/clinical/visits/${vid}/start`, {}), 'bắt đầu khám');
    const eid = st.encounter_id;
    ok(await doc.put('/api/clinical/encounters/' + eid, { dx_primary_icd: ['J00', 'M54.5', 'Z00.0', 'R51', 'J02.9'][i], reason: 'Khám theo hẹn', history: 'Triệu chứng 2-3 ngày, không dị ứng thuốc.', exam: 'Tỉnh, tiếp xúc tốt. Sinh hiệu ổn định.', conclusion: 'Theo dõi, uống thuốc theo đơn.' }), 'chẩn đoán');
    for (const s of svc.slice(i % 2, (i % 2) + 2)) await doc.post('/api/clinical/encounters/' + eid + '/orders', { service_id: s.id, quantity: 1, confirm_duplicate: true, confirm_warnings: true });
    if (drugs[i]) await doc.post('/api/clinical/encounters/' + eid + '/prescribe', { items: [{ drug_id: drugs[i].id, quantity: 10, dose: '1 viên', frequency: '2 lần/ngày', days: 5 }] });
    if (i < 4) {
      await doc.post(`/api/clinical/encounters/${eid}/finish`, {});
      const prev = (await cash.get(`/api/finance/visits/${vid}/billing`)).data?.totals;
      const due = prev?.patient_due ?? prev?.patient_gross ?? 0;
      await cash.post('/api/finance/receipts', { visit_id: vid, ...(due > 0 ? { payments: [{ method: i % 2 ? 'transfer' : 'cash', amount: due }] } : {}) });
    }
  }
  log('Đã tạo dữ liệu mẫu cho ảnh chụp.');
}
main().catch((e) => { console.error(e.message || e); process.exitCode = 2; });
