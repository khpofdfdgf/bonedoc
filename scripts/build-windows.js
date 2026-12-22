// Dựng bản Windows (không thư viện ngoài; chỉ công cụ có sẵn của Windows: csc.exe .NET Framework 4, iexpress.exe, tar.exe).
//   node scripts/build-windows.js [--url https://phongkham.vn]
// Ra release/:
//   Bonedoc.exe                            app khách rời (mở máy chủ bằng Edge / Chrome chế độ app)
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

function buildClientExe(work, v, url) {
  const ico = path.join(work, 'bonedoc.ico');
  fs.writeFileSync(ico, buildIco());
  const v4 = `${v.semver.split(/[-+]/)[0]}.${Math.min(v.code, 65535)}`;
  const gen = path.join(work, 'Generated.cs');
  fs.writeFileSync(gen, '\ufeff' + [
    'using System.Reflection;',
    '[assembly: AssemblyTitle("Bonedoc")]',
    '[assembly: AssemblyProduct("Bonedoc")]',
    '[assembly: AssemblyCompany("Bonedoc")]',
    '[assembly: AssemblyDescription("App khách Bonedoc cho Windows")]',
    `[assembly: AssemblyVersion("${v4}")]`,
    `[assembly: AssemblyFileVersion("${v4}")]`,
    `[assembly: AssemblyInformationalVersion("${csEsc(v.full)}")]`,
    'namespace Bonedoc { internal static class DefaultUrl { internal const string Value = "' + csEsc(url || '') + '"; } }',
    '',
  ].join('\r\n'));
  const exe = path.join(work, 'Bonedoc.exe');
  C.sh(CSC, ['/nologo', '/target:winexe', '/optimize+', '/langversion:5', '/codepage:65001', `/out:${exe}`, `/win32icon:${ico}`,
    '/reference:System.Windows.Forms.dll', '/reference:System.Drawing.dll', path.join(SRC, 'Bonedoc.cs'), gen], { cwd: work });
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

function buildClientSetup(work, release, v, exe, ico) {
  const d = C.mkdirp(path.join(work, 'client-setup'));
  fs.copyFileSync(exe, path.join(d, 'Bonedoc.exe'));
  fs.copyFileSync(ico, path.join(d, 'bonedoc.ico'));
  fs.writeFileSync(path.join(d, 'VERSION.txt'), v.full + '\n');
  fs.copyFileSync(path.join(SRC, 'cai-may-khach.ps1'), path.join(d, 'cai-may-khach.ps1'));
  fs.copyFileSync(path.join(SRC, 'cai-may-khach.cmd'), path.join(d, 'cai-may-khach.cmd'));
  const target = path.join(release, `Bonedoc-${v.semver}-Windows-Setup.exe`);
  const files = ['Bonedoc.exe', 'bonedoc.ico', 'VERSION.txt', 'cai-may-khach.ps1', 'cai-may-khach.cmd'].map((f) => path.join(d, f));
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
  const { exe, ico } = buildClientExe(work, version, url);
  const out = [];
  const bare = path.join(release, 'Bonedoc.exe');
  fs.copyFileSync(exe, bare); out.push(bare);
  out.push(buildClientSetup(work, release, version, exe, ico));
  out.push(await buildServerSetup(work, release, version));
  C.rmrf(work);
  return out;
}

module.exports = { build, buildIco };

if (require.main === module) {
  build({ argv: process.argv }).then((files) => {
    for (const f of files) console.log(`${path.basename(f).padEnd(48)} ${String(fs.statSync(f).size).padStart(10)} B  sha256 ${C.sha256(f)}`);
  }).catch((e) => { console.error(e.message || e); process.exit(1); });
}
