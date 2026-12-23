// Dùng chung cho các bản đóng gói (scripts/build-*.js, docs/PACKAGING.md). Không thư viện ngoài.
//   version()                 -> { semver: '0.1.0', build: 'ee0b6a9', full: '0.1.0+ee0b6a9', code: 31 }  (code = số commit: versionCode của Android)
//   releaseDir(), workDir(n)  -> thư mục ra (release/, không đưa lên git) và thư mục tạm của một bản (release/.work/<n>, xóa sạch mỗi lần)
//   sh(cmd, args, opts)       -> chạy lệnh, ném lỗi khi mã thoát khác 0 (opts.capture: trả stdout)
//   buildAppBundle(dir)       -> giao diện đóng sẵn trong app Windows / Android (dir + bundle.json, mã bản giống máy chủ)
//   stageServer(dst)          -> chép bộ chạy máy chủ (không gồm data/, tests/, mã nguồn giao diện) + dựng giao diện vào dst/web/dist
//   appUrl(argv)              -> địa chỉ máy chủ cho app (--url hoặc PUBLIC_URL), dạng https://host[:port] hoặc null
//   nodeDist({ platform, arch }) -> tải bản Node chính thức cùng phiên bản đang chạy (nodejs.org), kiểm SHA-256 theo SHASUMS256.txt, giữ ở release/.cache
//   sha256(file), copyTree(src, dst, filter), rmrf(p), arg(argv, name)
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..', '..');
const RELEASE = path.join(ROOT, 'release');
const CACHE = path.join(RELEASE, '.cache');

const rmrf = (p) => fs.rmSync(p, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
const mkdirp = (p) => { fs.mkdirSync(p, { recursive: true }); return p; };
const releaseDir = () => mkdirp(RELEASE);
function workDir(name) { const d = path.join(RELEASE, '.work', name); rmrf(d); return mkdirp(d); }
const sha256 = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const arg = (argv, name) => { const i = argv.indexOf('--' + name); return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : null; };

function sh(cmd, args = [], opts = {}) {
  const r = spawnSync(cmd, args, { cwd: opts.cwd || ROOT, env: opts.env || process.env, stdio: opts.capture ? ['ignore', 'pipe', 'pipe'] : 'inherit', encoding: 'utf8', shell: !!opts.shell, maxBuffer: 64 * 1024 * 1024 });
  if (r.error) throw r.error;
  if (r.status !== 0) throw new Error(`Lệnh lỗi (${r.status}): ${cmd} ${args.join(' ')}${opts.capture ? '\n' + (r.stdout || '') + (r.stderr || '') : ''}`);
  return opts.capture ? r.stdout : '';
}

function version() {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  let build = 'local', count = 0;
  try { build = sh('git', ['rev-parse', '--short', 'HEAD'], { capture: true }).trim(); count = Number(sh('git', ['rev-list', '--count', 'HEAD'], { capture: true }).trim()) || 0; } catch { /* không có git: bản "local" */ }
  // code: số commit trên nhánh (luôn tăng khi có bản mới), dùng làm versionCode của Android / số bản của Windows.
  return { semver: pkg.version, build, full: `${pkg.version}+${build}`, code: Math.max(1, count) };
}

function copyTree(src, dst, filter = () => true) {
  const st = fs.statSync(src);
  if (st.isDirectory()) {
    mkdirp(dst);
    for (const n of fs.readdirSync(src)) { const s = path.join(src, n); if (filter(s)) copyTree(s, path.join(dst, n), filter); }
  } else if (st.isFile()) { mkdirp(path.dirname(dst)); fs.copyFileSync(src, dst); }
}

// Bộ chạy máy chủ. Chỉ thứ máy chủ đọc lúc chạy (core/app.js, core/legal.js, core/pdf.js, platform/modules/guide.js, readiness.js, marketing/spec.js)
// + công cụ vận hành (khôi phục sao lưu, đặt lại mật khẩu). KHÔNG chép data/, khóa, tệp môi trường, test, mã nguồn giao diện.
const SERVER_FILES = ['server.js', 'package.json', 'LICENSE', 'README.md'];
const SERVER_DIRS = ['core', 'modules', 'platform', 'config', 'assets', 'deploy', 'docs/guide', 'docs/legal-keys', 'docs/spec'];
const SERVER_SCRIPTS = ['scripts/restore-backup.js', 'scripts/reset-password.js', 'scripts/recover-key.js'];
const SKIP = /(^|[\\/])(\.git|node_modules|data|tests)([\\/]|$)|\.(db|db-wal|db-shm|sqlite|key|pem|pfx|log)$|(^|[\\/])\.env(\.(?!example$)[^\\/]*)?$|-initial-password\.txt$/i;

function buildWeb(outDir) {
  const env = { ...process.env, WEB_OUT: outDir };
  for (const k of ['WEB_ENTRIES', 'WEB_PAGES', 'WEB_PLATFORM_PAGES', 'WEB_STAFF_SCREENS', 'WEB_PATIENT_SCREENS', 'WEB_PATIENT_CARDS', 'WEB_DIST']) delete env[k];
  sh(process.execPath, [path.join(ROOT, 'web', 'node_modules', 'vite', 'bin', 'vite.js'), 'build', '--logLevel', 'error', '--bypass-lock'], { cwd: path.join(ROOT, 'web'), env });
  if (!fs.existsSync(path.join(outDir, 'index.html'))) throw new Error('Dựng giao diện không ra index.html: ' + outDir);
}

// Giao diện đóng sẵn trong app Windows / Android: dựng web vào dir rồi ghi dir/bundle.json:
//   { id, version, entries: { '/quan-ly': 'index.html', '/m/': 'staff.html', ... }, headers: {...}, mime: {...} }
// id = mã bản giao diện (core/webbuild.js), cùng cách tính với máy chủ (/api/platform/public/build).
// App chỉ trả tệp trong dir cho địa chỉ cùng gốc máy chủ (đường dẫn trong entries hoặc tệp có thật); /api/... luôn gửi lên máy chủ.
function buildAppBundle(dir) {
  rmrf(dir);
  buildWeb(dir);
  const { buildId } = require('../../core/webbuild');
  const { SEC, MIME, STAFF_PATH } = require('../../core/app');
  const headers = { ...SEC };
  delete headers['Strict-Transport-Security'];   // chỉ có nghĩa khi đi qua mạng
  const id = buildId(dir, { maxAgeMs: 0 });
  const entries = { [STAFF_PATH]: 'index.html', '/m/': 'staff.html', '/app': 'patient.html', '/app/': 'patient.html', '/platform': 'platform.html' };
  const files = require('../../core/webbuild').list(dir);
  fs.writeFileSync(path.join(dir, 'bundle.json'), JSON.stringify({ id, version: version().full, entries, headers, mime: MIME, files }, null, 1) + '\n');
  return { dir, id };
}

function stageServer(dst) {
  mkdirp(dst);
  for (const f of SERVER_FILES) fs.copyFileSync(path.join(ROOT, f), path.join(dst, f));
  for (const d of SERVER_DIRS) copyTree(path.join(ROOT, d), path.join(dst, d), (p) => !SKIP.test(path.relative(ROOT, p)));
  for (const f of SERVER_SCRIPTS) { mkdirp(path.join(dst, 'scripts')); fs.copyFileSync(path.join(ROOT, f), path.join(dst, f)); }
  buildWeb(path.join(dst, 'web', 'dist'));
  fs.writeFileSync(path.join(dst, 'VERSION.txt'), version().full + '\n');
  return dst;
}

function appUrl(argv = process.argv) {
  const u = String(arg(argv, 'url') || process.env.PUBLIC_URL || '').trim().replace(/\/+$/, '');
  if (!u) return null;
  if (!/^https?:\/\/[A-Za-z0-9.-]+(:\d{1,5})?$/.test(u)) throw new Error(`Địa chỉ máy chủ không hợp lệ: "${u}" (dạng https://ten-mien.vn)`);
  return u;
}

async function download(url, dest) {
  for (let i = 1; i <= 3; i++) {
    try {
      const r = await fetch(url);
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const tmp = dest + '.part';
      fs.writeFileSync(tmp, Buffer.from(await r.arrayBuffer()));
      fs.renameSync(tmp, dest);
      return dest;
    } catch (e) { if (i === 3) throw new Error(`Không tải được ${url}: ${e.message}`); await new Promise((r) => setTimeout(r, 1500 * i)); }
  }
  return dest;
}

// platform: 'linux' | 'darwin' | 'win'; arch: 'x64' | 'arm64'. Trả đường dẫn tệp nén đã kiểm SHA-256.
async function nodeDist({ platform, arch }) {
  const v = process.version, ext = platform === 'win' ? 'zip' : 'tar.gz';
  const name = `node-${v}-${platform}-${arch}.${ext}`, dir = mkdirp(path.join(CACHE, 'node', v)), file = path.join(dir, name);
  const sums = path.join(dir, 'SHASUMS256.txt');
  if (!fs.existsSync(sums)) await download(`https://nodejs.org/dist/${v}/SHASUMS256.txt`, sums);
  const want = fs.readFileSync(sums, 'utf8').split('\n').map((l) => l.trim().split(/\s+/)).find((x) => x[1] === name)?.[0];
  if (!want) throw new Error(`SHASUMS256.txt không có ${name}`);
  if (!fs.existsSync(file) || sha256(file) !== want) { await download(`https://nodejs.org/dist/${v}/${name}`, file); }
  if (sha256(file) !== want) { rmrf(file); throw new Error(`Sai mã băm ${name}`); }
  return file;
}

module.exports = { ROOT, RELEASE, CACHE, rmrf, mkdirp, releaseDir, workDir, sha256, arg, sh, version, copyTree, buildWeb, buildAppBundle, stageServer, appUrl, download, nodeDist, SKIP };
