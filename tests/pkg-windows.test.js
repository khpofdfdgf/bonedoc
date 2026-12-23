// Kiểm bản đóng gói Windows (packaging/windows, scripts/build-windows.js). Không tải mạng, không mở cửa sổ, không đăng ký dịch vụ.
// Phần cần tệp đã dựng (release/*.exe, *-Portable.zip) tự bỏ qua nếu chưa chạy: node scripts/build-windows.js
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const net = require('node:net');
const { spawn, spawnSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const SRC = path.join(ROOT, 'packaging', 'windows');
const REL = path.join(ROOT, 'release');
const WIN = process.platform === 'win32';
const VER = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;
const PORTABLE = path.join(REL, `Bonedoc-${VER}-Windows-Portable.zip`);
const CLIENT = path.join(REL, `Bonedoc-${VER}-Windows-Setup.exe`);
const SERVER = path.join(REL, `Bonedoc-Server-${VER}-Windows-Setup.exe`);
const PS = ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File'];
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bonedoc-wi-'));
test.after(() => fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }));

const free = () => new Promise((res) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); });
function extract(setup, name) {
  const d = path.join(tmp, name); fs.mkdirSync(d, { recursive: true });
  const r = spawnSync(setup, ['/Q', '/C', `/T:${d}`], { timeout: 120000 });
  assert.equal(r.status, 0, 'IExpress giải nén lỗi');
  return d;
}
const ps = (file, args, env) => spawnSync('powershell.exe', [...PS, file, ...args], { encoding: 'utf8', timeout: 180000, env: { ...process.env, ...env } });

test('mã nguồn đóng gói: BOM cho tệp có chữ Việt, .cmd là CRLF + ASCII, .ps1 không lỗi cú pháp', () => {
  for (const f of ['Bonedoc.cs', 'cai-may-khach.ps1', 'cai-may-chu.ps1']) {
    const b = fs.readFileSync(path.join(SRC, f));
    assert.deepEqual([...b.subarray(0, 3)], [0xef, 0xbb, 0xbf], f + ' thiếu BOM UTF-8');
    assert.ok(!b.includes(Buffer.from('\\"')) || f.endsWith('.cs'), f + ' có \\" trong PowerShell');
  }
  for (const f of ['cai-may-khach.cmd', 'cai-may-chu.cmd']) {
    const t = fs.readFileSync(path.join(SRC, f), 'latin1');
    assert.ok(/^[\x20-\x7e\r\n]*$/.test(t), f + ' có ký tự ngoài ASCII');
    assert.ok(!/[^\r]\n/.test(t), f + ' không phải CRLF');
  }
  if (WIN) for (const f of ['cai-may-khach.ps1', 'cai-may-chu.ps1']) {
    const r = spawnSync('powershell.exe', ['-NoProfile', '-Command', `$e = $null; [void][System.Management.Automation.Language.Parser]::ParseFile('${path.join(SRC, f)}', [ref]$null, [ref]$e); if ($e) { $e | % { $_.Message }; exit 1 }`], { encoding: 'utf8' });
    assert.equal(r.status, 0, f + ': ' + r.stdout);
  }
  const cs = fs.readFileSync(path.join(SRC, 'Bonedoc.cs'), 'utf8');
  assert.match(cs, /--in-lenh/); assert.match(cs, /--cai-dat/); assert.match(cs, /WebView2/); assert.match(cs, /bundle\.json/); assert.match(cs, /BonedocApp\//);
  assert.match(cs, /--kiem-may-chu/); assert.match(cs, /không phải máy chủ Bonedoc/);
  assert.ok(!cs.includes('SameBuild'), 'không còn đường mở thẳng trang của máy chủ khi chưa kiểm');
});

test('biểu tượng .ico: 4 kích thước, ảnh PNG hợp lệ', () => {
  const { buildIco } = require('../scripts/build-windows.js');
  const b = buildIco();
  assert.equal(b.readUInt16LE(2), 1); assert.equal(b.readUInt16LE(4), 4);
  const sizes = [];
  for (let i = 0; i < 4; i++) {
    const o = 6 + 16 * i, len = b.readUInt32LE(o + 8), off = b.readUInt32LE(o + 12);
    assert.equal(b.subarray(off, off + 8).toString('hex'), '89504e470d0a1a0a');
    assert.equal(off + len <= b.length, true);
    sizes.push(b[o] || 256);
  }
  assert.deepEqual(sizes, [16, 32, 48, 256]);
});

test('Bonedoc.exe (bản mang đi): có WebView2 + giao diện đóng sẵn; --in-lenh in địa chỉ, mã bản giao diện, WebView2; không mở cửa sổ', (t) => {
  if (!WIN) return t.skip('chỉ chạy trên Windows');
  if (!fs.existsSync(PORTABLE)) return t.skip('chưa dựng bản mang đi (node scripts/build-windows.js)');
  const dir = path.join(tmp, 'portable'); fs.mkdirSync(dir, { recursive: true });
  assert.equal(spawnSync('tar.exe', ['-xf', PORTABLE, '-C', dir]).status, 0);
  for (const f of ['Bonedoc.exe', 'Microsoft.Web.WebView2.Core.dll', 'Microsoft.Web.WebView2.WinForms.dll', 'VERSION.txt', 'web\\index.html', 'web\\staff.html', 'web\\patient.html', 'web\\bundle.json',
    'runtimes\\win-x64\\native\\WebView2Loader.dll', 'runtimes\\win-x86\\native\\WebView2Loader.dll', 'runtimes\\win-arm64\\native\\WebView2Loader.dll']) assert.ok(fs.existsSync(path.join(dir, f)), f);
  const bundle = JSON.parse(fs.readFileSync(path.join(dir, 'web', 'bundle.json'), 'utf8'));
  assert.match(bundle.id, /^[0-9a-f]{16}$/);
  assert.equal(bundle.id, require('../core/webbuild').buildId(path.join(dir, 'web'), { maxAgeMs: 0 }), 'mã bản = mã máy chủ tính trên cùng thư mục');
  assert.equal(bundle.entries['/quan-ly'], 'index.html'); assert.equal(bundle.entries['/m/'], 'staff.html'); assert.equal(bundle.entries['/app'], 'patient.html');
  assert.match(bundle.headers['Content-Security-Policy'], /default-src 'self'/);
  assert.ok(!('Strict-Transport-Security' in bundle.headers));
  const exe = path.join(dir, 'Bonedoc.exe');
  const cfg = path.join(tmp, 'cfg'), prof = path.join(tmp, 'prof');
  const run = (args) => spawnSync(exe, args, { encoding: 'utf8', timeout: 30000, env: { ...process.env, BONEDOC_CAU_HINH: cfg, BONEDOC_HO_SO: prof } });
  const vi = spawnSync('powershell.exe', ['-NoProfile', '-Command', `$v=(Get-Item '${exe}').VersionInfo; "$($v.ProductName)|$($v.FileVersion)|$($v.ProductVersion)"`], { encoding: 'utf8' }).stdout.trim();
  assert.match(vi, new RegExp(`^Bonedoc\\|${VER.replace(/\./g, '\\.')}\\.\\d+\\|`));
  const r = run(['--in-lenh', '--url', 'http://192.168.1.10:3000/']);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const lines = r.stdout.trim().split(/\r?\n/);
  assert.equal(lines[0], 'DIA-CHI http://192.168.1.10:3000/quan-ly');
  assert.equal(lines[1], 'GIAO-DIEN ' + bundle.id);
  assert.match(lines[2], /^WEBVIEW2 (THIEU|\d+\.\d+\.\d+\.\d+)$/);
  assert.ok(!fs.existsSync(cfg), '--in-lenh không được ghi cấu hình');
  for (const bad of ['ftp://x', 'http://', 'https://a b', 'http://host:99999', 'host.vn', 'https://host/duong-dan']) assert.equal(run(['--in-lenh', '--url', bad]).status, 2, bad);
  // đọc địa chỉ từ settings.json
  fs.mkdirSync(cfg, { recursive: true }); fs.writeFileSync(path.join(cfg, 'settings.json'), '{"url":"https://pk.example.vn"}');
  assert.equal(run(['--in-lenh']).stdout.split(/\r?\n/)[0], 'DIA-CHI https://pk.example.vn/quan-ly');
  // thiếu giao diện đóng sẵn: báo THIEU
  fs.renameSync(path.join(dir, 'web', 'bundle.json'), path.join(dir, 'web', 'bundle.bak'));
  assert.equal(run(['--in-lenh']).stdout.split(/\r?\n/)[1], 'GIAO-DIEN THIEU');
});

// Lỗi đã gặp: lưu nhầm địa chỉ https://youtube.com thì app mở YouTube. App phải chỉ nhận máy chủ Bonedoc.
test('Bonedoc.exe --kiem-may-chu: chỉ nhận máy chủ Bonedoc; trang web khác, 404, chuyển hướng là KHAC; 5xx, không tới được là KHONG-TOI', async (t) => {
  if (!WIN) return t.skip('chỉ chạy trên Windows');
  if (!fs.existsSync(PORTABLE)) return t.skip('chưa dựng bản mang đi (node scripts/build-windows.js)');
  const dir = path.join(tmp, 'portable-kiem'); fs.mkdirSync(dir, { recursive: true });
  assert.equal(spawnSync('tar.exe', ['-xf', PORTABLE, '-C', dir]).status, 0);
  const exe = path.join(dir, 'Bonedoc.exe');
  const json = (body) => (req, res) => { if (req.url !== '/api/platform/public/build') { res.statusCode = 404; return res.end(); } res.setHeader('Content-Type', 'application/json'); res.end(body); };
  const handlers = {
    bonedoc: json('{"web":"0123456789abcdef"}'),
    nobuild: json('{"web":null}'),
    html: (req, res) => { res.setHeader('Content-Type', 'text/html'); res.end('<!doctype html><title>YouTube</title><script>var x={"web":"0123456789abcdef"}</script>'); },
    moved: (req, res) => { res.statusCode = 301; res.setHeader('Location', 'https://www.youtube.com' + req.url); res.end(); },
    notfound: (req, res) => { res.statusCode = 404; res.setHeader('Content-Type', 'application/json'); res.end('{"error":"not found"}'); },
    down: (req, res) => { res.statusCode = 502; res.end('Bad Gateway'); },
  };
  const base = {}, servers = [];
  for (const [k, h] of Object.entries(handlers)) {
    const s = http.createServer(h); servers.push(s);
    await new Promise((r) => s.listen(0, '127.0.0.1', r));
    base[k] = `http://127.0.0.1:${s.address().port}`;
  }
  t.after(() => { for (const s of servers) s.close(); });
  base.closed = `http://127.0.0.1:${await free()}`;
  const cfg = path.join(tmp, 'cfg-kiem');
  // spawn (không dùng spawnSync): máy chủ thử chạy trong chính tiến trình này phải trả lời được trong lúc chờ app.
  const run = (url) => new Promise((resolve) => {
    const p = spawn(exe, ['--kiem-may-chu', '--url', url], { env: { ...process.env, BONEDOC_CAU_HINH: cfg, BONEDOC_HO_SO: path.join(tmp, 'prof-kiem') } });
    let out = ''; p.stdout.on('data', (d) => { out += d; });
    const timer = setTimeout(() => p.kill(), 30000);
    p.on('close', (code) => { clearTimeout(timer); resolve({ code, last: out.trim().split(/\r?\n/).pop() }); });
  });
  const want = { bonedoc: 'MAY-CHU BONEDOC 0123456789abcdef', nobuild: 'MAY-CHU BONEDOC KHONG-CO', html: 'MAY-CHU KHAC', moved: 'MAY-CHU KHAC https://www.youtube.com',
    notfound: 'MAY-CHU KHAC', down: 'MAY-CHU KHONG-TOI', closed: 'MAY-CHU KHONG-TOI' };
  for (const [k, line] of Object.entries(want)) {
    const r = await run(base[k]);
    assert.equal(r.code, 0, k);
    assert.equal(r.last, line, k);
  }
  assert.ok(!fs.existsSync(cfg), '--kiem-may-chu không được ghi cấu hình');
});

test('bộ cài app khách: payload.zip có app + giao diện; cài vào thư mục thử; cài lại thay hẳn bản cũ', (t) => {
  if (!WIN) return t.skip('chỉ chạy trên Windows');
  if (!fs.existsSync(CLIENT)) return t.skip('chưa dựng bộ cài app khách');
  const d = extract(CLIENT, 'client');
  assert.deepEqual(fs.readdirSync(d).sort(), ['cai-may-khach.cmd', 'cai-may-khach.ps1', 'payload.zip']);
  const dest = path.join(tmp, 'client-inst');
  let r = ps(path.join(d, 'cai-may-khach.ps1'), ['-ThuMuc', dest, '-KhongDangKy']);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  for (const f of ['Bonedoc.exe', 'bonedoc.ico', 'VERSION.txt', 'cai-may-khach.ps1', 'Microsoft.Web.WebView2.Core.dll', 'web\\index.html', 'web\\bundle.json', 'runtimes\\win-x64\\native\\WebView2Loader.dll']) assert.ok(fs.existsSync(path.join(dest, f)), f);
  assert.ok(fs.readFileSync(path.join(dest, 'VERSION.txt'), 'utf8').startsWith(VER));
  fs.writeFileSync(path.join(dest, 'web', 'assets-cu.js'), 'cu()');
  r = ps(path.join(d, 'cai-may-khach.ps1'), ['-ThuMuc', dest, '-KhongDangKy']);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.ok(!fs.existsSync(path.join(dest, 'web', 'assets-cu.js')), 'giao diện cũ phải được thay hẳn');
  assert.ok(fs.existsSync(path.join(dest, 'web', 'index.html')) && !fs.existsSync(dest + '.moi'));
});

test('bộ cài máy chủ: giải nén, tạo khóa, chạy máy chủ, GET /platform 200, nâng cấp giữ khóa và dữ liệu', async (t) => {
  if (!WIN) return t.skip('chỉ chạy trên Windows');
  if (!fs.existsSync(SERVER)) return t.skip('chưa dựng bộ cài máy chủ');
  const d = extract(SERVER, 'server');
  assert.deepEqual(fs.readdirSync(d).sort(), ['cai-may-chu.cmd', 'cai-may-chu.ps1', 'payload.zip']);
  const dest = path.join(tmp, 'srv'), port = await free();
  const install = () => ps(path.join(d, 'cai-may-chu.ps1'), ['-ThuMuc', dest, '-KhongDichVu', '-Cong', String(port)]);
  let r = install();
  assert.equal(r.status, 0, r.stdout + r.stderr);
  for (const f of ['node\\node.exe', 'app\\server.js', 'app\\web\\dist\\index.html', 'app\\deploy\\windows\\install-service.ps1', 'app\\VERSION.txt', 'secrets\\clinic.key', 'secrets\\backup.key', 'secrets\\bonedoc.env', 'cai-may-chu.ps1']) assert.ok(fs.existsSync(path.join(dest, f)), f);
  assert.ok(fs.existsSync(path.join(dest, 'data')));
  for (const f of ['data', 'tests', '.env']) assert.ok(!fs.existsSync(path.join(dest, 'app', f)), 'app\\' + f + ' không được có trong gói');
  const key = fs.readFileSync(path.join(dest, 'secrets', 'clinic.key'), 'utf8'), bak = fs.readFileSync(path.join(dest, 'secrets', 'backup.key'), 'utf8');
  assert.match(key, /^[0-9a-f]{64}$/); assert.match(bak, /^[0-9a-f]{64}$/); assert.notEqual(key, bak);
  const envText = fs.readFileSync(path.join(dest, 'secrets', 'bonedoc.env'), 'utf8');
  for (const l of ['NODE_ENV=production', 'HTTPS=1', 'TRUST_PROXY=1', `PORT=${port}`, 'HOST=127.0.0.1', 'TZ=Asia/Ho_Chi_Minh', `DATA_DIR=${path.join(dest, 'data')}`, `CLINIC_KEY_FILE=${path.join(dest, 'secrets', 'clinic.key')}`, `CLINIC_BACKUP_KEY=${bak}`]) assert.ok(envText.split(/\r?\n/).includes(l), l);
  assert.ok(!envText.includes(key), 'khóa chủ không được nằm trong tệp môi trường');

  // Chạy máy chủ đã giải nén với đúng tệp môi trường (cổng khác 3000, dữ liệu tạm).
  const env = { ...process.env };
  for (const k of ['WEB_OUT', 'WEB_ENTRIES', 'DATA_DIR', 'WEB_DIST', 'PUBLIC_URL', 'CLINIC_KEY', 'CLINIC_KEY_FILE']) delete env[k];
  for (const l of envText.split(/\r?\n/)) { const m = /^([A-Z_]+)=(.*)$/.exec(l); if (m) env[m[1]] = m[2]; }
  const child = spawn(path.join(dest, 'node', 'node.exe'), ['--no-warnings', 'server.js'], { cwd: path.join(dest, 'app'), env, stdio: 'ignore', windowsHide: true });
  try {
    let status = 0;
    for (let i = 0; i < 40 && status !== 200; i++) {
      status = await new Promise((res) => { const q = http.get({ host: '127.0.0.1', port, path: '/platform', timeout: 2000 }, (x) => { x.resume(); res(x.statusCode); }); q.on('error', () => res(0)); q.on('timeout', () => { q.destroy(); res(0); }); });
      if (status !== 200) await new Promise((res) => setTimeout(res, 500));
    }
    assert.equal(status, 200, 'GET /platform');
  } finally { const gone = new Promise((res) => child.once('exit', res)); child.kill(); await gone; }

  // Nâng cấp: cài lại giữ khóa, tệp môi trường, dữ liệu, nhật ký.
  fs.writeFileSync(path.join(dest, 'data', 'giu-lai.txt'), 'x');
  fs.writeFileSync(path.join(dest, 'app', 'logs', 'bonedoc.log'), 'nhat ky');
  fs.writeFileSync(path.join(dest, 'secrets', 'bonedoc.env'), envText + '# da sua tay\r\n');
  fs.writeFileSync(path.join(dest, 'app', 'tep-cu.txt'), 'x');
  r = install();
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(fs.readFileSync(path.join(dest, 'secrets', 'clinic.key'), 'utf8'), key);
  assert.equal(fs.readFileSync(path.join(dest, 'secrets', 'backup.key'), 'utf8'), bak);
  assert.ok(fs.readFileSync(path.join(dest, 'secrets', 'bonedoc.env'), 'utf8').endsWith('# da sua tay\r\n'));
  assert.ok(fs.existsSync(path.join(dest, 'data', 'giu-lai.txt')));
  assert.equal(fs.readFileSync(path.join(dest, 'app', 'logs', 'bonedoc.log'), 'utf8'), 'nhat ky');
  assert.ok(!fs.existsSync(path.join(dest, 'app', 'tep-cu.txt')), 'mã cũ phải được thay hẳn');
  assert.ok(fs.existsSync(path.join(dest, 'app', 'server.js')));

  // Có dữ liệu mà mất khóa: dừng, không tạo khóa mới.
  const dest2 = path.join(tmp, 'srv2'); fs.mkdirSync(path.join(dest2, 'data'), { recursive: true }); fs.writeFileSync(path.join(dest2, 'data', 'platform.db'), 'x');
  r = ps(path.join(d, 'cai-may-chu.ps1'), ['-ThuMuc', dest2, '-KhongDichVu']);
  assert.equal(r.status, 1);
  assert.ok(!fs.existsSync(path.join(dest2, 'secrets', 'clinic.key')));
});
