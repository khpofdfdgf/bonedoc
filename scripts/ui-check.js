#!/usr/bin/env node
// Kiểm tra giao diện bằng Chrome không đầu (giao thức DevTools), không cần thư viện ngoài.
// Mặc định: dựng máy chủ TẠM (dữ liệu mẫu riêng, cổng trống) -> đăng nhập từng tài khoản -> mở từng mục menu ->
// ghi lỗi console, lỗi API, trang hỏng, trang còn giao diện cũ -> chụp ảnh -> report.json. Không đụng data/ thật.
//
//   node scripts/ui-check.js --build --pages clin_exam,clin_records --users bacsi_kv1
//   node scripts/ui-check.js --build --users chu_pk,admin_kv1 --keys adm_users,adm_regions --mobile
//   node scripts/ui-check.js --build --entries platform --platform --users none
//   node scripts/ui-check.js --base http://127.0.0.1:3000 --users chu_pk      (máy chủ đang chạy, không dựng/seed)
//
// Tùy chọn:
//   --build               dựng giao diện vào <out>/dist (không đụng web/dist). Không có: dùng web/dist (hoặc WEB_DIST).
//   --pages a,b           chỉ đưa các trang React này vào bản dựng (WEB_PAGES); trang khác chạy giao diện cũ.
//                         Không có --keys thì chỉ mở các trang này.
//   --platform-pages a,b  như --pages cho cổng /platform (WEB_PLATFORM_PAGES)
//   --entries a,b         chỉ dựng các trang HTML này: index, platform, patient, staff, kiosk, track, tv, booking, site (WEB_ENTRIES)
//   --users a,b | none    tài khoản PK001 (mặc định: bộ phủ mọi vai trò). Dạng PK002:chu_pk2 cho phòng khám khác.
//   --keys a,b            chỉ mở các mục menu này (mục mà tài khoản không có thì bỏ qua)
//   --platform            kiểm tra thêm cổng /platform bằng sysadmin;  --platform-keys a,b để giới hạn
//   --urls /a,/b          mở thêm trang công khai (vd. /modules/queue_tv.html?clinic=PK001)
//   (máy chủ tạm luôn chạy dữ liệu mẫu chung scripts/ui-seed/*.js trước; --no-seed để bỏ)
//   --seed a.js,b.js      chạy trước khi mở trình duyệt: module.exports = async (ctx) => { ... return { urls: [...], camera: 'tệp.y4m' } }
//                         ctx = { base, login(user, code?), platformLogin(), pw } ; client = { get, post, put, del } -> { status, data }
//   --camera tệp.y4m      camera giả cho Chrome: getUserMedia đọc tệp video Y4M/MJPEG (lặp lại), quyền camera tự cho phép.
//                         Seed trả { camera } cũng được (vd. tạo video có mã QR để thử máy quét).
//   --out THƯ_MỤC         nơi lưu ảnh + report.json (mặc định $KIROCREW_SCRATCH hoặc thư mục tạm / ui-check-<giờ>)
//   --width 1366 --height 860 --mobile (thêm lượt 390x844)  --full (ảnh cả trang)  --no-shots
//   --wait 400            chờ thêm sau khi trang hết tải (ms)   --require-react (trang còn giao diện cũ = lỗi)
//   --flow a.js,b.js      kịch bản tương tác (gõ, bấm, kiểm tra), xem scripts/ui-flows/auth.js. Dùng --users none nếu chỉ chạy kịch bản.
//   --keep                giữ dữ liệu tạm và máy chủ log
// Mã thoát: 0 = ổn; 1 = có trang lỗi; 2 = lỗi dựng/khởi động.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const net = require('node:net');
const crypto = require('node:crypto');
const { spawn, spawnSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..');
const A = parseArgs(process.argv.slice(2));
const PW = process.env.DEMO_PASSWORD || 'Demo@12345';
const DEFAULT_USERS = ['chu_pk', 'admin_kv1', 'quanly_kv1', 'bacsi_kv1', 'dieuduong_kv1', 'ktv_kv1', 'tieptan_kv1', 'duocsi_kv1',
  'thungan_kv1', 'ketoan_kv1', 'nhansu_kv1', 'giaohang_kv1', 'doitac_nhathuoc', 'doitac_vanchuyen', 'doitac_cdha', 'bsdoc_cdha'];
const list = (v) => (v && v !== true ? String(v).split(',').map((s) => s.trim()).filter(Boolean) : null);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const stamp = () => new Date().toISOString().replace(/[-:]/g, '').replace(/\..*/, '').replace('T', '-');

function parseArgs(a) {
  const o = {};
  for (let i = 0; i < a.length; i++) {
    if (!a[i].startsWith('--')) continue;
    const k = a[i].slice(2);
    if (a[i + 1] !== undefined && !a[i + 1].startsWith('--')) o[k] = a[++i]; else o[k] = true;
  }
  return o;
}

function findChrome() {
  const c = [process.env.CHROME_PATH, 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
    '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'];
  return c.find((p) => p && fs.existsSync(p));
}

const freePort = () => new Promise((ok, no) => { const s = net.createServer(); s.on('error', no); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => ok(p)); }); });

async function main() {
  const out = path.resolve(A.out && A.out !== true ? A.out : path.join(process.env.KIROCREW_SCRATCH || os.tmpdir(), 'ui-check-' + stamp()));
  fs.mkdirSync(out, { recursive: true });
  const shotDir = path.join(out, 'shots');
  if (!A['no-shots']) fs.mkdirSync(shotDir, { recursive: true });
  const log = (...m) => console.log(...m);
  const cleanup = [];
  let base = A.base && A.base !== true ? String(A.base).replace(/\/$/, '') : null;

  try {
    // ---- 1. Dựng giao diện
    let dist = process.env.WEB_DIST ? path.resolve(process.env.WEB_DIST) : path.join(ROOT, 'web', 'dist');
    if (A.build) {
      dist = path.join(out, 'dist');
      const env = { ...process.env, WEB_OUT: dist };
      for (const [opt, name] of [['pages', 'WEB_PAGES'], ['platform-pages', 'WEB_PLATFORM_PAGES'], ['entries', 'WEB_ENTRIES']]) {
        if (A[opt] && A[opt] !== true) env[name] = String(A[opt]); else delete env[name];
      }
      // Chỉ kiểm tra trang app (--pages) mà không nêu --entries: chỉ dựng index (+ platform khi --platform/--platform-pages),
      // để trang HTML khác đang viết dở không làm hỏng bản dựng.
      if (!env.WEB_ENTRIES && A.pages && A.pages !== true) env.WEB_ENTRIES = ['index', ...(A.platform || A['platform-pages'] ? ['platform'] : [])].join(',');
      const t0 = Date.now();
      // --bypass-lock: mỗi lần kiểm tra dựng vào thư mục riêng, nên nhiều lần dựng song song không đè nhau.
      const r = spawnSync(process.execPath, [path.join(ROOT, 'web', 'node_modules', 'vite', 'bin', 'vite.js'), 'build', '--logLevel', 'warn', '--bypass-lock'], { cwd: path.join(ROOT, 'web'), env, encoding: 'utf8' });
      if (r.status !== 0) { console.error('LỖI DỰNG GIAO DIỆN\n' + r.stdout + r.stderr); process.exitCode = 2; return; }
      if ((r.stdout + r.stderr).trim()) log((r.stdout + r.stderr).trim());
      log(`Dựng giao diện: ${dist} (${Date.now() - t0} ms)`);
    }

    // ---- 2. Máy chủ tạm với dữ liệu mẫu
    if (!base) {
      const dataDir = path.join(out, 'data');
      fs.rmSync(dataDir, { recursive: true, force: true });
      fs.mkdirSync(dataDir, { recursive: true });
      // PUSH_ALLOW_LOCAL: máy chủ tạm nhận đăng ký đẩy giả http://127.0.0.1 (kịch bản mwp); máy chủ thật không bao giờ bật.
      // SCHED_OFF: kịch bản không phụ thuộc giờ chạy của bộ định kỳ (platform/modules/sched.js). CLINIC_BACKUP_KEY: khóa sao lưu tạm, khác CLINIC_KEY.
      const env = { ...process.env, DATA_DIR: dataDir, CLINIC_KEY: crypto.randomBytes(32).toString('hex'), NODE_ENV: 'development', DEV_OTP: '1', WEB_DIST: dist, DEMO_PASSWORD: PW, PUSH_ALLOW_LOCAL: '1',
        SCHED_OFF: process.env.SCHED_OFF ?? '1', CLINIC_BACKUP_KEY: process.env.CLINIC_BACKUP_KEY || crypto.randomBytes(32).toString('hex') };
      delete env.HTTPS;
      const s = spawnSync(process.execPath, ['--no-warnings', path.join(ROOT, 'scripts', 'seed-platform-demo.js')], { cwd: ROOT, env, encoding: 'utf8' });
      if (s.status !== 0) { console.error('LỖI TẠO DỮ LIỆU MẪU\n' + s.stdout + s.stderr); process.exitCode = 2; return; }
      const port = await freePort();
      const logFile = path.join(out, 'server.log');
      const fd = fs.openSync(logFile, 'w');
      const srv = spawn(process.execPath, ['--no-warnings', path.join(ROOT, 'server.js')], { cwd: ROOT, env: { ...env, PORT: String(port), HOST: '127.0.0.1' }, stdio: ['ignore', fd, fd] });
      cleanup.push(() => { try { srv.kill(); } catch { /* đã dừng */ } });
      if (!A.keep) cleanup.push(() => setTimeout(() => { try { fs.rmSync(dataDir, { recursive: true, force: true }); } catch { /* tệp còn mở */ } }, 500));
      base = `http://127.0.0.1:${port}`;
      let up = false;
      for (let i = 0; i < 100 && !up; i++) { await sleep(150); try { up = (await fetch(base + '/favicon.svg')).ok; } catch { /* chưa lên */ } }
      if (!up) { console.error('Máy chủ tạm không chạy được. Xem ' + logFile + '\n' + fs.readFileSync(logFile, 'utf8').slice(-2000)); process.exitCode = 2; return; }
      log(`Máy chủ tạm: ${base} (dữ liệu: ${dataDir})`);
    }

    // ---- 3. Dữ liệu thêm cho trang (tùy chọn)
    const extraUrls = list(A.urls) || [];
    let camera = A.camera && A.camera !== true ? path.resolve(A.camera) : null;
    // Dữ liệu mẫu chung (scripts/ui-seed/*.js, chỉ khi tự dựng máy chủ tạm; bỏ bằng --no-seed) rồi --seed của nhóm.
    const seedDir = path.join(ROOT, 'scripts', 'ui-seed');
    const common = !A.base && !A['no-seed'] && fs.existsSync(seedDir) ? fs.readdirSync(seedDir).filter((f) => f.endsWith('.js')).sort().map((f) => path.join(seedDir, f)) : [];
    for (const file of [...common, ...(list(A.seed) || [])]) {
      const own = !common.includes(file);
      try {
        const fn = require(path.resolve(file));
        const r = await (typeof fn === 'function' ? fn : fn.default)({ base, pw: PW, log, login: (u, code) => apiClient(base, u, code || 'PK001'), platformLogin: () => apiClient(base, 'sysadmin', null, true) });
        if (r && Array.isArray(r.urls)) extraUrls.push(...r.urls);
        if (r && r.camera) camera = path.resolve(String(r.camera));   // seed tạo video camera giả (vd. mã QR để thử quét)
        log('Đã chạy seed ' + path.relative(ROOT, file));
      } catch (e) {
        if (own) throw e;
        log(`CẢNH BÁO: seed chung ${path.relative(ROOT, file)} lỗi: ${e.message}`);
      }
    }

    // ---- 4. Trình duyệt
    const chromePath = findChrome();
    if (!chromePath) { console.error('Không tìm thấy Chrome/Edge (đặt CHROME_PATH)'); process.exitCode = 2; return; }
    const prof = fs.mkdtempSync(path.join(out, 'chrome-'));
    const ch = spawn(chromePath, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${prof}`, '--hide-scrollbars', '--no-first-run',
      '--no-default-browser-check', '--disable-extensions', '--mute-audio', '--disable-gpu', '--lang=vi-VN',
      // Camera giả: getUserMedia đọc tệp video (Y4M/MJPEG, lặp lại), tự cho phép quyền camera.
      ...(camera ? ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--use-file-for-fake-video-capture=' + camera] : []),
      'about:blank'], { stdio: 'ignore' });
    cleanup.push(() => { try { ch.kill(); } catch { /* đã đóng */ } }, () => setTimeout(() => { try { fs.rmSync(prof, { recursive: true, force: true }); } catch { /* chrome còn giữ tệp */ } }, 800));
    let dport;
    for (let i = 0; i < 150 && !dport; i++) { await sleep(100); try { dport = fs.readFileSync(path.join(prof, 'DevToolsActivePort'), 'utf8').split('\n')[0]; } catch { /* chưa có */ } }
    if (!dport) { console.error('Chrome không mở cổng DevTools'); process.exitCode = 2; return; }
    const tgt = await (await fetch(`http://127.0.0.1:${dport}/json/new?about:blank`, { method: 'PUT' })).json();
    const B = await browser(tgt.webSocketDebuggerUrl);
    cleanup.unshift(() => B.close());

    const W = Number(A.width) || 1366, H = Number(A.height) || 860;
    const results = [];
    const passes = [{ w: W, h: H, mobile: W < 600 }];
    if (A.mobile) passes.push({ w: 390, h: 844, mobile: true });
    const onlyKeys = list(A.keys) || list(A.pages);
    const users = A.users === 'none' ? [] : (list(A.users) || DEFAULT_USERS);

    for (const pass of passes) {
      await B.viewport(pass);
      const sfx = passes.length > 1 ? '_' + pass.w : '';
      // ---- 4a. Tài khoản phòng khám
      for (const spec of users) {
        const [code, user] = spec.includes(':') ? spec.split(':') : ['PK001', spec];
        const me = await B.loginClinic(base, code, user, PW);
        if (!me.ok) { results.push({ user, key: '(đăng nhập)', kind: 'none', problems: ['đăng nhập: ' + me.error] }); continue; }
        let keys = me.menu.map((m) => m.key);
        if (onlyKeys) keys = keys.filter((k) => onlyKeys.includes(k));
        let first = true;
        for (const key of keys) {
          const r = await B.visit(first ? `${base}/quan-ly?ui=${encodeURIComponent(user)}#${key}` : null, key, { wait: Number(A.wait) || 400 });
          first = false;
          r.user = (code === 'PK001' ? '' : code + ':') + user;
          if (!A['no-shots']) r.shot = await B.shot(path.join(shotDir, `${r.user.replace(':', '_')}__${key}${sfx}.png`), !!A.full);
          judge(r);
          results.push(r);
          log(line(r));
        }
      }
      // ---- 4b. Cổng nền tảng
      if (A.platform) {
        const ok = await B.loginPlatform(base, PW);
        if (!ok.ok) results.push({ user: 'sysadmin', key: '(đăng nhập)', kind: 'none', problems: ['đăng nhập nền tảng: ' + ok.error] });
        else {
          let keys = ok.keys;
          const pk = list(A['platform-keys']);
          if (pk) keys = keys.filter((k) => pk.includes(k));
          let first = true;
          for (const key of keys) {
            const r = await B.visit(first ? `${base}/platform#${key}` : null, key, { wait: Number(A.wait) || 400 });
            first = false;
            r.user = 'sysadmin';
            if (!A['no-shots']) r.shot = await B.shot(path.join(shotDir, `platform__${key}${sfx}.png`), !!A.full);
            judge(r);
            results.push(r);
            log(line(r));
          }
        }
      }
      // ---- 4c. Trang công khai
      for (const u of extraUrls) {
        await B.reset();
        const r = await B.visit(base + u, null, { wait: Number(A.wait) || 800, public: true });
        r.user = '(công khai)';
        r.key = u;
        if (!A['no-shots']) r.shot = await B.shot(path.join(shotDir, `public__${u.replace(/[^a-z0-9]+/gi, '_').slice(0, 60)}${sfx}.png`), !!A.full);
        judge(r, true);
        results.push(r);
        log(line(r));
      }
    }

    // ---- 4d. Kịch bản tương tác: --flow scripts/ui-flows/a.js,b.js
    //   module.exports = async ({ B, base, pw, step, shot, login }) => {
    //     await login('tieptan_kv1');                         // đăng nhập + mở app
    //     await step('mở trang', async () => { await B.goto(base + '/quan-ly#patients'); return B.exists('[data-page="patients"]'); });
    //   };  step trả false hoặc ném lỗi = thất bại; trả chuỗi = ghi chú. Lỗi console / API 5xx trong bước cũng là thất bại.
    for (const f of list(A.flow) || []) {
      const name = path.basename(f, '.js');
      const fn = require(path.resolve(f));
      await B.viewport(passes[0]);
      const step = async (label, run) => {
        B.clearIssues();
        const t0 = Date.now();
        let ok = true, note = '';
        try { const r = await run(); if (r === false || r === null) ok = false; else if (typeof r === 'string') note = r; } catch (e) { ok = false; note = e.message; }
        await sleep(200);
        const iss = B.issues();
        const r = { user: 'flow:' + name, key: label, kind: 'flow', ms: Date.now() - t0, title: note, errors: iss.errors, api: iss.api };
        r.problems = [...(ok ? [] : ['bước thất bại' + (note ? ': ' + note : '')]), ...iss.errors.map((e) => 'console: ' + e),
          ...iss.api.filter((a) => a.status >= 500).map((a) => `API ${a.method} ${a.path} -> ${a.status}${a.error ? ' (' + a.error + ')' : ''}`)];
        r.warnings = iss.api.filter((a) => a.status < 500).map((a) => `API ${a.method} ${a.path} -> ${a.status}${a.error ? ' (' + a.error + ')' : ''}`);
        results.push(r);
        log(line(r));
        return ok;
      };
      const login = async (user, code = 'PK001') => {
        const me = await B.loginClinic(base, code, user, PW);
        if (!me.ok) throw new Error('đăng nhập ' + user + ': ' + me.error);
        await B.goto(base + '/quan-ly');   // phần mềm nhân viên (gốc / là trang giới thiệu)
        return me;
      };
      try {
        await fn({ B, base, pw: PW, step, login, sleep, log, shot: (n) => (A['no-shots'] ? null : B.shot(path.join(shotDir, `flow_${name}__${n}.png`), !!A.full)) });
      } catch (e) {
        const r = { user: 'flow:' + name, key: '(kịch bản)', kind: 'flow', ms: 0, errors: [], api: [], problems: ['kịch bản dừng: ' + e.message], warnings: [] };
        results.push(r);
        log(line(r));
      }
    }

    fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify({ base, at: new Date().toISOString(), results }, null, 2));
    const bad = results.filter((r) => r.problems.length);
    const legacy = results.filter((r) => r.kind === 'legacy');
    log(`\nTổng: ${results.length} trang, ${bad.length} có lỗi, ${legacy.length} còn giao diện cũ, ${results.filter((r) => r.kind === 'react').length} React.`);
    if (bad.length) { log('\nLỖI:'); for (const r of bad) log(`  ${r.user} ${r.key}: ${r.problems.join(' | ')}`); }
    log(`\nBáo cáo: ${path.join(out, 'report.json')}${A['no-shots'] ? '' : '\nẢnh: ' + shotDir}`);
    process.exitCode = bad.length ? 1 : 0;
  } finally {
    for (const f of cleanup) { try { await f(); } catch { /* bỏ qua */ } }
  }

  function judge(r, isPublic = false) {
    const p = [];
    if (!isPublic && r.kind === 'none') p.push(r.login ? 'bị đẩy về đăng nhập' : 'trang không hiện (không thấy data-page / data-legacy)');
    if (A['require-react'] && r.kind === 'legacy') p.push('còn giao diện cũ');
    if (r.crash) p.push('trang hỏng: ' + r.crash.slice(0, 200));
    for (const e of r.errors) p.push('console: ' + e);
    // 404 "Không có API này" = gọi sai đường dẫn (lỗi). 404 có lý do khác (vd. chưa liên kết hồ sơ) = chú ý.
    const isBad = (a) => a.status >= 500 || a.status === 400 || (a.status === 404 && (!a.error || a.error === 'Không có API này'));
    for (const a of r.api) if (isBad(a)) p.push(`API ${a.method} ${a.path} -> ${a.status}${a.error ? ' (' + a.error + ')' : ''}`);
    for (const t of r.toasts || []) p.push('thông báo lỗi: ' + t);
    if (r.slow) p.push('tải quá 15 giây');
    r.problems = p;
    r.warnings = r.api.filter((a) => !isBad(a)).map((a) => `API ${a.method} ${a.path} -> ${a.status}${a.error ? ' (' + a.error + ')' : ''}`);
  }
}

function line(r) {
  const flag = r.problems.length ? 'LỖI' : r.warnings.length ? 'chú ý' : 'ổn';
  return `${flag.padEnd(5)} ${String(r.user).padEnd(16)} ${String(r.key).padEnd(22)} ${String(r.kind).padEnd(6)} ${String(r.ms).padStart(5)} ms  ${r.title || ''}${r.problems.length ? '\n        ' + r.problems.join('\n        ') : ''}${r.warnings.length ? '\n        (' + r.warnings.join('; ') + ')' : ''}`;
}

// Gọi API bằng Node (cho --seed)
async function apiClient(base, username, code, platform = false) {
  let cookie = '';
  const call = async (method, url, body) => {
    const h = { 'Content-Type': 'application/json', 'X-Requested-With': 'clinic', cookie };
    if (code) h['X-Clinic'] = code;
    const res = await fetch(base + url, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
    const sc = res.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
    const type = res.headers.get('content-type') || '';
    return { status: res.status, data: type.includes('json') ? await res.json() : await res.text() };
  };
  const c = { call, get: (u) => call('GET', u), post: (u, b = {}) => call('POST', u, b), put: (u, b = {}) => call('PUT', u, b), del: (u) => call('DELETE', u) };
  const r = platform ? await c.post('/api/platform/login', { username, password: PW }) : await c.post('/api/auth/login?clinic=' + code, { username, password: PW });
  if (r.status !== 200) throw new Error(`Đăng nhập ${username}: ${r.status} ${JSON.stringify(r.data)}`);
  return c;
}

// ---- Điều khiển Chrome qua CDP
async function browser(wsUrl) {
  const ws = new WebSocket(wsUrl);
  await new Promise((ok, no) => { ws.addEventListener('open', ok, { once: true }); ws.addEventListener('error', no, { once: true }); });
  let id = 0;
  const pend = new Map();
  const handlers = {};
  ws.addEventListener('message', (m) => {
    const d = JSON.parse(m.data);
    if (d.id && pend.has(d.id)) { pend.get(d.id)(d); pend.delete(d.id); return; }
    (handlers[d.method] || []).forEach((f) => f(d.params));
  });
  const on = (ev, f) => (handlers[ev] = handlers[ev] || []).push(f);
  const cdp = (method, params = {}) => new Promise((ok) => { const i = ++id; pend.set(i, ok); ws.send(JSON.stringify({ id: i, method, params })); });
  const ev = async (expression) => {
    const r = await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text);
    return r.result?.result?.value;
  };

  // Ghi nhận theo trang đang xem
  let cur = { errors: [], api: [] };
  const reqs = new Map();
  // Yêu cầu đang chạy -> lúc bắt đầu. Yêu cầu kéo dài (của service worker, luồng dữ liệu...) chỉ tính là 'bận' trong LONG_REQ_MS đầu:
  // trang /m có service worker, vài yêu cầu không bao giờ báo xong trên trang nên settle() từng chờ hết thời gian ở mỗi bước.
  const inflight = new Map();
  const LONG_REQ_MS = 4000;
  let lastNet = Date.now();
  on('Runtime.exceptionThrown', (p) => cur.errors.push('EXC ' + (p.exceptionDetails.exception?.description || p.exceptionDetails.text || '').split('\n')[0].slice(0, 240)));
  on('Runtime.consoleAPICalled', (p) => { if (p.type === 'error' || p.type === 'assert') cur.errors.push('ERR ' + p.args.map((a) => a.value ?? a.description ?? '').join(' ').split('\n')[0].slice(0, 240)); });
  on('Log.entryAdded', (p) => {
    const e = p.entry;
    if (e.level !== 'error') return;
    if (e.source === 'network' && e.url && new URL(e.url).pathname.startsWith('/api/')) return;   // lỗi API ghi riêng
    if (e.source === 'network' && /favicon/.test(e.url || '')) return;
    cur.errors.push('LOG ' + (e.text || '').slice(0, 200) + (e.url ? ' ' + e.url.replace(/^https?:\/\/[^/]+/, '') : ''));
  });
  on('Network.requestWillBeSent', (p) => { reqs.set(p.requestId, { method: p.request.method, url: p.request.url }); if (!p.request.url.startsWith('data:')) inflight.set(p.requestId, Date.now()); lastNet = Date.now(); });
  const done = (p) => { inflight.delete(p.requestId); lastNet = Date.now(); };
  on('Network.loadingFinished', done);
  on('Network.loadingFailed', (p) => { done(p); const r = reqs.get(p.requestId); if (r && !p.canceled && /^https?:/.test(r.url)) cur.errors.push(`NET ${r.method} ${r.url.replace(/^https?:\/\/[^/]+/, '')} ${p.errorText}`); });
  on('Network.responseReceived', async (p) => {
    const st = p.response.status, u = new URL(p.response.url);
    if (st < 400 || !u.pathname.startsWith('/api/')) return;
    const r = reqs.get(p.requestId) || {};
    const item = { method: r.method || 'GET', path: u.pathname + u.search, status: st };
    cur.api.push(item);
    setTimeout(async () => {
      try { const b = await cdp('Network.getResponseBody', { requestId: p.requestId }); item.error = (JSON.parse(b.result?.body || '{}').error || '').slice(0, 160) || undefined; } catch { /* không có thân */ }
    }, 150);
  });
  await cdp('Page.enable'); await cdp('Runtime.enable'); await cdp('Network.enable'); await cdp('Log.enable');
  // Ghi lại MỌI thông báo lỗi (#toast.err) hiện ra, kể cả khi đã tắt trước lúc đọc trang; mỗi trang chỉ tính thông báo của nó.
  await cdp('Page.addScriptToEvaluateOnNewDocument', { source: `(() => {
    window.__toasts = []; let last = null;
    new MutationObserver(() => {
      const t = document.getElementById('toast');
      const on = t && t.classList.contains('err') && getComputedStyle(t).display !== 'none';
      const s = on ? t.innerText.trim() : null;
      if (s && s !== last) window.__toasts.push(s);
      last = s;
    }).observe(document, { subtree: true, childList: true, attributes: true, characterData: true });
  })();` });

  async function settle(maxMs = 15000) {
    const t0 = Date.now();
    await sleep(250);
    while (Date.now() - t0 < maxMs) {
      const now = Date.now();
      let pending = false;
      for (const at of inflight.values()) if (now - at < LONG_REQ_MS) { pending = true; break; }
      const busy = pending || now - lastNet < 450;
      let loading = false;
      try { loading = await ev("!!document.querySelector('#main .loading, #root > .loading') || document.readyState !== 'complete'"); } catch { loading = true; }
      if (!busy && !loading) return false;
      await sleep(120);
    }
    return true;
  }

  return {
    close: () => { try { ws.close(); } catch { /* đã đóng */ } },
    async viewport({ w, h, mobile }) {
      await cdp('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: !!mobile });
      await cdp('Emulation.setTouchEmulationEnabled', { enabled: !!mobile });
    },
    async reset() { await cdp('Network.clearBrowserCookies'); await cdp('Page.navigate', { url: 'about:blank' }); await sleep(150); },
    async loginClinic(base, code, user, pw) {
      await this.reset();
      await cdp('Page.navigate', { url: base + '/favicon.svg' });
      await sleep(250);
      const r = await ev(`(async () => {
        try { localStorage.clear(); localStorage.setItem('clinic', ${JSON.stringify(code)}); } catch (e) {}
        const h = { 'Content-Type': 'application/json', 'X-Requested-With': 'clinic', 'X-Clinic': ${JSON.stringify(code)} };
        const r = await fetch('/api/auth/login?clinic=' + ${JSON.stringify(code)}, { method: 'POST', headers: h, body: JSON.stringify({ username: ${JSON.stringify(user)}, password: ${JSON.stringify(pw)} }) });
        const d = await r.json().catch(() => ({}));
        if (!r.ok) return { ok: false, error: r.status + ' ' + (d.error || '') };
        if (d.need_otp) return { ok: false, error: 'tài khoản bật 2FA' };
        if (d.must_change_password) return { ok: false, error: 'tài khoản phải đổi mật khẩu' };
        const me = await (await fetch('/api/me', { headers: h })).json();
        if (me.must_setup_2fa) return { ok: false, error: 'tài khoản bắt buộc bật 2FA' };
        return { ok: true, menu: me.menu || [] };
      })()`);
      return r;
    },
    async loginPlatform(base, pw) {
      await this.reset();
      await cdp('Page.navigate', { url: base + '/favicon.svg' });
      await sleep(250);
      const r = await ev(`(async () => {
        const r = await fetch('/api/platform/login', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'clinic' }, body: JSON.stringify({ username: 'sysadmin', password: ${JSON.stringify(pw)} }) });
        const d = await r.json().catch(() => ({}));
        return r.ok && !d.need_otp ? { ok: true } : { ok: false, error: r.status + ' ' + (d.error || (d.need_otp ? 'bật 2FA' : '')) };
      })()`);
      if (!r.ok) return r;
      cur = { errors: [], api: [] };
      await cdp('Page.navigate', { url: base + '/platform' });
      await settle();
      const keys = await ev("[...document.querySelectorAll('#nav button[data-k]')].map(b => b.dataset.k)");
      return { ok: true, keys: keys || [] };
    },
    async visit(url, key, { wait = 400, public: pub = false } = {}) {
      cur = { errors: [], api: [] };
      const t0 = Date.now();
      let n0 = 0;
      if (url) await cdp('Page.navigate', { url });
      else { n0 = (await ev('(window.__toasts || []).length').catch(() => 0)) || 0; await ev(`location.hash = ${JSON.stringify('#' + key)}`); }
      const slow = await settle();
      await sleep(wait);
      const toasts = (await ev(`(window.__toasts || []).slice(${n0})`).catch(() => [])) || [];
      const info = await ev(`(() => {
        const k = ${JSON.stringify(key || '')}, m = document.querySelector('#main') || document.body;
        return {
          kind: k && document.querySelector('[data-page="' + k + '"]') ? 'react' : k && document.querySelector('[data-legacy="' + k + '"]') ? 'legacy' : ${pub ? "document.querySelector('#root > *') ? 'react' : 'static'" : "'none'"},
          title: (document.querySelector('#pagehead h2') || {}).textContent || document.title,
          crash: (document.querySelector('.page-crash') || {}).innerText || null,
          toastErr: (document.querySelector('#toast.err') || {}).innerText || null,
          login: !!document.querySelector('#lf'),
          text: (m.innerText || '').length,
        };
      })()`).catch((e) => ({ kind: 'none', title: '', crash: 'không đọc được trang: ' + e.message, text: 0 }));
      await sleep(160);   // chờ đọc thân lỗi API
      return { key, ...info, toasts: [...new Set(toasts)], ms: Date.now() - t0, slow, errors: [...new Set(cur.errors)], api: cur.api.slice() };
    },
    // ---- Thao tác cho --flow (thử tương tác thật: gõ, bấm, chờ)
    cdp, ev, settle,
    async waitFor(expr, ms = 8000) {
      const t0 = Date.now();
      // Biểu thức trả phần tử DOM thì coi là true (CDP không trả được giá trị DOM)
      const wrapped = `(() => { const v = (${expr}); return (typeof Node !== 'undefined' && v instanceof Node) ? true : v; })()`;
      while (Date.now() - t0 < ms) { try { const v = await ev(wrapped); if (v) return v; } catch { /* trang đang đổi */ } await sleep(120); }
      return null;
    },
    async click(sel) {
      const ok = await ev(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) return false; el.scrollIntoView({ block: 'center' }); el.click(); return true; })()`);
      if (!ok) throw new Error('Không thấy phần tử để bấm: ' + sel);
      await settle(8000);
    },
    // Gõ như người dùng (React nhận sự kiện input). clear = xóa nội dung cũ trước.
    async type(sel, text, { clear = true } = {}) {
      const ok = await ev(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) return false; el.scrollIntoView({ block: 'center' }); el.focus(); if (${clear} && el.select) el.select(); return true; })()`);
      if (!ok) throw new Error('Không thấy ô nhập: ' + sel);
      if (clear) {
        await cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8 });
        await cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8 });
      }
      if (text) await cdp('Input.insertText', { text: String(text) });
    },
    async press(key = 'Enter') {
      const codes = { Enter: 13, Escape: 27, Tab: 9 };
      await cdp('Input.dispatchKeyEvent', { type: 'keyDown', key, code: key, windowsVirtualKeyCode: codes[key] || 0, text: key === 'Enter' ? '\r' : undefined });
      await cdp('Input.dispatchKeyEvent', { type: 'keyUp', key, code: key, windowsVirtualKeyCode: codes[key] || 0 });
      await settle(8000);
    },
    async select(sel, value) {
      const ok = await ev(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) return false;
        const set = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set; set.call(el, ${JSON.stringify(String(value))});
        el.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
      if (!ok) throw new Error('Không thấy ô chọn: ' + sel);
      await settle(8000);
    },
    text: (sel) => ev(`(document.querySelector(${JSON.stringify(sel)}) || {}).innerText || ''`),
    exists: (sel) => ev(`!!document.querySelector(${JSON.stringify(sel)})`),
    async goto(url) { cur = { errors: [], api: [] }; await cdp('Page.navigate', { url }); await settle(); },
    issues: () => ({ errors: [...new Set(cur.errors)], api: cur.api.slice() }),
    clearIssues: () => { cur = { errors: [], api: [] }; },
    async shot(file, full) {
      let params = { format: 'png' };
      if (full) {
        const m = await cdp('Page.getLayoutMetrics');
        const s = m.result.cssContentSize || m.result.contentSize;
        params = { format: 'png', captureBeyondViewport: true, clip: { x: 0, y: 0, width: s.width, height: Math.min(s.height, 6000), scale: 1 } };
      }
      const r = await cdp('Page.captureScreenshot', params);
      if (r.result?.data) { fs.writeFileSync(file, Buffer.from(r.result.data, 'base64')); return file; }
      return null;
    },
  };
}

main().catch((e) => { console.error(e); process.exitCode = 2; });
