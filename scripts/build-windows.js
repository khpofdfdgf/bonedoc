// Dựng bản Windows. Công cụ có sẵn của Windows (csc.exe .NET Framework 4, iexpress.exe, tar.exe) + Microsoft.Web.WebView2 (NuGet,
// tải một lần vào release/.cache, kiểm SHA-256 cố định bên dưới). Không thư viện npm.
//   node scripts/build-windows.js [--url https://phongkham.vn]
// Ra release/:
//   Bonedoc-<ver>-Windows-Portable.zip     app khách mang đi: Bonedoc.exe + WebView2 + giao diện đóng sẵn (web\), giải nén là chạy
//   Bonedoc-<ver>-Windows-Setup.exe        bộ cài app khách (người dùng hiện tại, không cần quyền quản trị)
//   Bonedoc-Server-<ver>-Windows-Setup.exe bộ cài máy chủ (Node + mã + dịch vụ; cần quyền quản trị)
// Mã nguồn đóng gói: packaging/windows/. Tài liệu: docs/packaging/windows.md.
const fs = require('node:fs');
const path = require('node:path');
const C = require('./pkg/common.js');

const SRC = path.join(C.ROOT, 'packaging', 'windows');
const WIN = process.env.SystemRoot || 'C:\\Windows';
const CSC = path.join(WIN, 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe');
const IEXPRESS = path.join(WIN, 'System32', 'iexpress.exe');
const TAR = path.join(WIN, 'System32', 'tar.exe');
// WebView2 SDK (Microsoft, giấy phép BSD-3: kèm WebView2-LICENSE.txt trong gói). Đổi bản thì sửa cả hai dòng.
const WEBVIEW2 = { version: '1.0.4402.50', sha256: 'ce932a5fc2e49a050839434eec3d31f8ff0b7cb8e2ffcc79cb541b256f4b1f2b' };
const LOADER_ARCH = ['win-x64', 'win-x86', 'win-arm64'];

// Tải gói NuGet WebView2 (zip), kiểm mã băm, giải nén vào release/.cache/webview2-<bản>/.
async function webview2Sdk() {
  const dir = path.join(C.CACHE, `webview2-${WEBVIEW2.version}`), pkg = path.join(C.CACHE, `microsoft.web.webview2.${WEBVIEW2.version}.nupkg`);
  const core = path.join(dir, 'lib', 'net462', 'Microsoft.Web.WebView2.Core.dll'), winforms = path.join(dir, 'lib', 'net462', 'Microsoft.Web.WebView2.WinForms.dll');
  if (fs.existsSync(core) && fs.existsSync(winforms)) return { dir, core, winforms };
  C.mkdirp(C.CACHE);
  if (!fs.existsSync(pkg) || C.sha256(pkg) !== WEBVIEW2.sha256) await C.download(`https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/${WEBVIEW2.version}/microsoft.web.webview2.${WEBVIEW2.version}.nupkg`, pkg);
  if (C.sha256(pkg) !== WEBVIEW2.sha256) { C.rmrf(pkg); throw new Error('Sai mã băm gói WebView2 ' + WEBVIEW2.version); }
  C.rmrf(dir); C.mkdirp(dir);
  C.sh(TAR, ['-xf', pkg, '-C', dir]);
  if (!fs.existsSync(core) || !fs.existsSync(winforms)) throw new Error('Gói WebView2 thiếu thư viện .NET (lib/net462)');
  return { dir, core, winforms };
}

// Tệp .ico chứa các ảnh PNG 16, 32, 48, 256 (định dạng ICO cho phép PNG từ Windows Vista), vẽ bằng scripts/gen-app-icons.js.
function buildIco(sizes = [16, 32, 48, 256]) {
  const { render } = require('./gen-app-icons.js');
  const pngs = sizes.map((s) => render(s, { maskable: false }));
  const head = Buffer.alloc(6 + 16 * sizes.length);
  head.writeUInt16LE(1, 2); head.writeUInt16LE(sizes.length, 4);
  let off = head.length;
  sizes.forEach((s, i) => {
    const o = 6 + 16 * i;
    head[o] = s >= 256 ? 0 : s; head[o + 1] = s >= 256 ? 0 : s;
    head.writeUInt16LE(1, o + 4); head.writeUInt16LE(32, o + 6);
    head.writeUInt32LE(pngs[i].length, o + 8); head.writeUInt32LE(off, o + 12);
    off += pngs[i].length;
  });
  return Buffer.concat([head, ...pngs]);
}

const csEsc = (s) => String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"');

function buildClientExe(work, v, url, wv) {
  const ico = path.join(work, 'bonedoc.ico');
  fs.writeFileSync(ico, buildIco());
  const v4 = `${v.semver.split(/[-+]/)[0]}.${Math.min(v.code, 65535)}`;
  const gen = path.join(work, 'Generated.cs');
  fs.writeFileSync(gen, '\ufeff' + [
    'using System.Reflection;',
    '[assembly: AssemblyTitle("Bonedoc")]',
    '[assembly: AssemblyProduct("Bonedoc")]',
    '[assembly: AssemblyCompany("Bonedoc")]',
    '[assembly: AssemblyDescription("App Bonedoc cho Windows (giao diện đóng sẵn, WebView2)")]',
    `[assembly: AssemblyVersion("${v4}")]`,
    `[assembly: AssemblyFileVersion("${v4}")]`,
    `[assembly: AssemblyInformationalVersion("${csEsc(v.full)}")]`,
    'namespace Bonedoc { internal static class DefaultUrl { internal const string Value = "' + csEsc(url || '') + '"; } }',
    '',
  ].join('\r\n'));
  const exe = path.join(work, 'Bonedoc.exe');
  C.sh(CSC, ['/nologo', '/target:winexe', '/optimize+', '/langversion:5', '/codepage:65001', '/platform:anycpu', `/out:${exe}`, `/win32icon:${ico}`,
    '/reference:System.Windows.Forms.dll', '/reference:System.Drawing.dll', '/reference:System.Web.Extensions.dll',
    `/reference:${wv.core}`, `/reference:${wv.winforms}`, path.join(SRC, 'Bonedoc.cs'), gen], { cwd: work });
  if (!fs.existsSync(exe)) throw new Error('csc không tạo ra Bonedoc.exe');
  return { exe, ico };
}

// IExpress: tệp .sed (ANSI, chỉ ký tự ASCII) -> một exe tự giải nén rồi chạy `cmd /c <cai.cmd>`.
// IExpress làm phẳng thư mục nên mỗi tệp trong `files` nằm ngang hàng nhau.
function iexpress({ target, files, launch, friendly }) {
  fs.rmSync(target, { force: true });
  const dir = path.dirname(files[0]);
  const strings = [
    ['InstallPrompt', ''], ['DisplayLicense', ''], ['FinishMessage', ''], ['TargetName', target], ['FriendlyName', friendly],
    ['AppLaunched', launch], ['PostInstallCmd', '<None>'], ['AdminQuietInstCmd', ''], ['UserQuietInstCmd', ''],
  ];
  files.forEach((f, i) => strings.push([`FILE${i}`, path.basename(f)]));
  const sed = [
    '[Version]', 'Class=IEXPRESS', 'SEDVersion=3',
    '[Options]', 'PackagePurpose=InstallApp', 'ShowInstallProgramWindow=1', 'HideExtractAnimation=1', 'UseLongFileName=1', 'InsideCompressed=0',
    'CAB_FixedSize=0', 'CAB_ResvCodeSigning=0', 'RebootMode=N', 'InstallPrompt=%InstallPrompt%', 'DisplayLicense=%DisplayLicense%',
    'FinishMessage=%FinishMessage%', 'TargetName=%TargetName%', 'FriendlyName=%FriendlyName%', 'AppLaunched=%AppLaunched%',
    'PostInstallCmd=%PostInstallCmd%', 'AdminQuietInstCmd=%AdminQuietInstCmd%', 'UserQuietInstCmd=%UserQuietInstCmd%', 'SourceFiles=SourceFiles',
    '[Strings]', ...strings.map(([k, val]) => `${k}="${val}"`),
    '[SourceFiles]', `SourceFiles0=${dir}\\`,
    '[SourceFiles0]', ...files.map((f, i) => `%FILE${i}%=`),
    '',
  ].join('\r\n');
  const sedFile = path.join(dir, 'bonedoc.sed');
  fs.writeFileSync(sedFile, sed, 'latin1');
  C.sh(IEXPRESS, ['/N', '/Q', sedFile]);
  // iexpress.exe có thể trả về trước khi ghi xong: chờ tệp ra ổn định kích thước.
  let last = -1;
  for (let i = 0; i < 240; i++) {
    const sz = fs.existsSync(target) ? fs.statSync(target).size : 0;
    if (sz > 0 && sz === last) return target;
    last = sz;
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 500);
  }
  throw new Error('IExpress không tạo ra ' + target);
}

// Thư mục app: Bonedoc.exe, WebView2 (.dll + runtimes\<kiến trúc>\native\WebView2Loader.dll), giao diện web\ (+ bundle.json).
function stageClient(work, v, exe, ico, wv) {
  const d = C.mkdirp(path.join(work, 'client-stage'));
  fs.copyFileSync(exe, path.join(d, 'Bonedoc.exe'));
  fs.copyFileSync(ico, path.join(d, 'bonedoc.ico'));
  for (const f of [wv.core, wv.winforms]) fs.copyFileSync(f, path.join(d, path.basename(f)));
  for (const a of LOADER_ARCH) {
    const src = path.join(wv.dir, 'runtimes', a, 'native', 'WebView2Loader.dll');
    if (!fs.existsSync(src)) throw new Error('Gói WebView2 thiếu ' + src);
    fs.copyFileSync(src, path.join(C.mkdirp(path.join(d, 'runtimes', a, 'native')), 'WebView2Loader.dll'));
  }
  const lic = path.join(wv.dir, 'LICENSE.txt');
  if (fs.existsSync(lic)) fs.copyFileSync(lic, path.join(d, 'WebView2-LICENSE.txt'));
  const { id } = C.buildAppBundle(path.join(d, 'web'));
  fs.writeFileSync(path.join(d, 'VERSION.txt'), v.full + '\n');
  return { dir: d, id };
}

function buildPortable(work, release, v, stage) {
  const target = path.join(release, `Bonedoc-${v.semver}-Windows-Portable.zip`);
  fs.rmSync(target, { force: true });
  C.sh(TAR, ['-a', '-cf', target, '-C', stage, ...fs.readdirSync(stage)]);
  return target;
}

function buildClientSetup(work, release, v, stage) {
  const d = C.mkdirp(path.join(work, 'client-setup'));
  C.sh(TAR, ['-a', '-cf', path.join(d, 'payload.zip'), '-C', stage, ...fs.readdirSync(stage)]);
  fs.copyFileSync(path.join(SRC, 'cai-may-khach.ps1'), path.join(d, 'cai-may-khach.ps1'));
  fs.copyFileSync(path.join(SRC, 'cai-may-khach.cmd'), path.join(d, 'cai-may-khach.cmd'));
  const target = path.join(release, `Bonedoc-${v.semver}-Windows-Setup.exe`);
  const files = ['payload.zip', 'cai-may-khach.ps1', 'cai-may-khach.cmd'].map((f) => path.join(d, f));
  return iexpress({ target, files, launch: 'cmd /c cai-may-khach.cmd', friendly: 'Bonedoc' });
}

async function buildServerSetup(work, release, v) {
  const nodeZip = await C.nodeDist({ platform: 'win', arch: 'x64' });
  const stage = C.mkdirp(path.join(work, 'server-stage'));
  const base = `node-${process.version}-win-x64`;
  const nodeDir = C.mkdirp(path.join(stage, 'node'));
  // Chỉ lấy node.exe và giấy phép (bỏ npm, tài liệu): máy chủ không cần.
  C.sh(TAR, ['-xf', nodeZip, '-C', nodeDir, '--strip-components=1', `${base}/node.exe`, `${base}/LICENSE`]);
  if (!fs.existsSync(path.join(nodeDir, 'node.exe'))) throw new Error('Không giải nén được node.exe từ ' + nodeZip);
  C.stageServer(path.join(stage, 'app'));
  const d = C.mkdirp(path.join(work, 'server-setup'));
  C.sh(TAR, ['-a', '-cf', path.join(d, 'payload.zip'), '-C', stage, 'app', 'node']);
  fs.copyFileSync(path.join(SRC, 'cai-may-chu.ps1'), path.join(d, 'cai-may-chu.ps1'));
  fs.copyFileSync(path.join(SRC, 'cai-may-chu.cmd'), path.join(d, 'cai-may-chu.cmd'));
  const target = path.join(release, `Bonedoc-Server-${v.semver}-Windows-Setup.exe`);
  const files = ['payload.zip', 'cai-may-chu.ps1', 'cai-may-chu.cmd'].map((f) => path.join(d, f));
  return iexpress({ target, files, launch: 'cmd /c cai-may-chu.cmd', friendly: 'Bonedoc Server' });
}

async function build({ url, version, release, argv } = {}) {
  argv = argv || process.argv;
  version = version || C.version();
  release = release || C.releaseDir();
  if (url === undefined) url = C.appUrl(argv);
  if (process.platform !== 'win32') throw new Error('Bản Windows chỉ dựng được trên Windows (csc.exe, iexpress.exe).');
  for (const t of [CSC, IEXPRESS, TAR]) if (!fs.existsSync(t)) throw new Error('Thiếu công cụ: ' + t);
  const work = C.workDir('windows');
  const wv = await webview2Sdk();
  const { exe, ico } = buildClientExe(work, version, url, wv);
  const stage = stageClient(work, version, exe, ico, wv);
  const out = [];
  fs.rmSync(path.join(release, 'Bonedoc.exe'), { force: true });   // bản cũ chỉ mở trình duyệt; nay app cần thư mục đi kèm
  out.push(buildPortable(work, release, version, stage.dir));
  out.push(buildClientSetup(work, release, version, stage.dir));
  out.push(await buildServerSetup(work, release, version));
  C.rmrf(work);
  return out;
}

module.exports = { build, buildIco, WEBVIEW2 };

if (require.main === module) {
  build({ argv: process.argv }).then((files) => {
    for (const f of files) console.log(`${path.basename(f).padEnd(48)} ${String(fs.statSync(f).size).padStart(10)} B  sha256 ${C.sha256(f)}`);
  }).catch((e) => { console.error(e.message || e); process.exit(1); });
}
