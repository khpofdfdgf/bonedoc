#!/usr/bin/env node
// Dựng hai app Android cho Bonedoc: Nhân viên (trang /m/) và Bệnh nhân (trang /app).
// Mặc định: giao diện (bản React đã dựng) nằm sẵn trong app (packaging/android, assets/web/), app chỉ gọi máy chủ để lấy dữ liệu.
//   node scripts/build-android.js --url https://phongkham.vn     bản phát hành (APK + AAB ký bằng khóa phát hành)
//   node scripts/build-android.js --dev                           bản thử: máy chủ http://10.0.2.2:3000 (máy ảo Android -> máy này), KHÔNG dùng phát hành
//   thêm --twa                                                    cách cũ: mở trang web bằng Chrome (Trusted Web Activity, packaging/android-twa),
//                                                                 có thông báo đẩy khi app đóng; giao diện tải từ máy chủ
// Ra: release/Bonedoc-NhanVien-<ver>[-dev].apk, release/Bonedoc-BenhNhan-<ver>[-dev].apk, (+ .aab khi có --url).
// Khóa ký: %USERPROFILE%\.bonedoc-signing\android-release.jks (+ .pass cạnh nó), tạo lần đầu. Dấu vân tay công khai ghi vào config/android-assetlinks.json.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');
const C = require('./pkg/common');

const GRADLE_VERSION = '9.6.0';
const SRC = path.join(C.ROOT, 'packaging', 'android');          // app có sẵn giao diện (mặc định)
const SRC_TWA = path.join(C.ROOT, 'packaging', 'android-twa');  // --twa
const ASSETLINKS = path.join(C.ROOT, 'config', 'android-assetlinks.json');
const DEV_URL = 'http://10.0.2.2:3000';
const KEY_ALIAS = 'bonedoc';

const APPS = [
  { id: 'staff', file: 'NhanVien', applicationId: 'vn.bonedoc.staff', name: 'Bonedoc Nhân viên', devName: 'Bonedoc Nhân viên (thử)', pathPrefix: '/m/', startPath: '/m/',
    icon: 'm-icon', primary: '#0b6e4f', background: '#eef2f8' },
  { id: 'patient', file: 'BenhNhan', applicationId: 'vn.bonedoc.patient', name: 'Bonedoc', devName: 'Bonedoc (thử)', pathPrefix: '/app', startPath: '/app',
    icon: 'app-icon', primary: '#0b6e4f', background: '#f2f5f4' },
];

// ---------- phần thuần (test dùng) ----------
const xmlEscape = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '\\"').replace(/'/g, "\\'");
// Android resource: ' cần \' ; @ ở đầu cần \@. xmlEscape đã lo dấu '; chuỗi có thể bắt đầu bằng @ hoặc ?.
const resString = (s) => xmlEscape(s).replace(/^([@?])/, '\\$1');

function parseFingerprint(keytoolOutput) {
  const m = /SHA-?256:\s*((?:[0-9A-F]{2}:){31}[0-9A-F]{2})/i.exec(keytoolOutput);
  if (!m) throw new Error('Không đọc được dấu vân tay SHA-256 từ keytool');
  return m[1].toUpperCase();
}

function targetFor(app, url, dev) {
  const u = new URL(dev ? DEV_URL : url);
  return {
    applicationId: dev ? app.applicationId + '.dev' : app.applicationId,
    appName: dev ? app.devName : app.name,
    scheme: u.protocol.replace(':', ''), host: u.hostname,
    origin: u.origin, defaultUrl: u.origin + app.startPath, pathPrefix: app.pathPrefix,
  };
}

function twaProperties(t, ver) {
  return [`applicationId=${t.applicationId}`, `versionCode=${ver.code}`, `versionName=${ver.semver}`, `scheme=${t.scheme}`, `host=${t.host}`, `pathPrefix=${t.pathPrefix}`, ''].join('\n');
}

function valuesXml(app, t) {
  const statements = JSON.stringify([{ relation: ['delegate_permission/common.handle_all_urls'], target: { namespace: 'web', site: t.origin } }]);
  return `<?xml version="1.0" encoding="utf-8"?>
<!-- Do scripts/build-android.js sinh ra, không sửa tay. -->
<resources>
    <string name="app_name">${resString(t.appName)}</string>
    <string name="default_url">${resString(t.defaultUrl)}</string>
    <string name="asset_statements">${resString(statements)}</string>
    <color name="colorPrimary">${app.primary}</color>
    <color name="navigationColor">${app.primary}</color>
    <color name="backgroundColor">${app.background}</color>
</resources>
`;
}

// app có sẵn giao diện: tên, địa chỉ máy chủ, trang mở đầu, phiên bản (gửi trong User-Agent "BonedocApp/<bản>"), màu
function appValuesXml(app, t, ver) {
  return `<?xml version="1.0" encoding="utf-8"?>
<!-- Do scripts/build-android.js sinh ra, không sửa tay. -->
<resources>
    <string name="app_name">${resString(t.appName)}</string>
    <string name="server_origin">${resString(t.origin)}</string>
    <string name="start_path">${resString(app.startPath)}</string>
    <string name="app_version">${resString(ver.full || ver.semver)}</string>
    <color name="colorPrimary">${app.primary}</color>
    <color name="navigationColor">${app.primary}</color>
    <color name="backgroundColor">${app.background}</color>
</resources>
`;
}

// Chỉ https. Bản thử (--dev) cho phép http tới máy chủ thử trên máy này (10.0.2.2 = máy chạy máy ảo).
function networkConfigXml(t, dev) {
  const local = dev ? `\n    <domain-config cleartextTrafficPermitted="true">\n        <domain includeSubdomains="false">${t.host}</domain>\n        <domain includeSubdomains="false">localhost</domain>\n    </domain-config>` : '';
  return `<?xml version="1.0" encoding="utf-8"?>
<!-- Do scripts/build-android.js sinh ra, không sửa tay. -->
<network-security-config>
    <base-config cleartextTrafficPermitted="false" />${local}
</network-security-config>
`;
}

const adaptiveIcon = `<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@color/colorPrimary" />
    <foreground android:drawable="@drawable/ic_launcher_foreground" />
</adaptive-icon>
`;

function assetlinksJson(entries) {
  return JSON.stringify(entries.map((e) => ({
    relation: ['delegate_permission/common.handle_all_urls'],
    target: { namespace: 'android_app', package_name: e.package_name, sha256_cert_fingerprints: e.sha256_cert_fingerprints },
  })), null, 2) + '\n';
}

// ---------- công cụ ----------
const exe = (n) => (process.platform === 'win32' ? n + '.exe' : n);
const bat = (n) => (process.platform === 'win32' ? n + '.bat' : n);

function findJdk() {
  const cands = [process.env.JAVA_HOME, 'C:\\Program Files\\Android\\Android Studio\\jbr', 'C:\\Program Files\\Java'].filter(Boolean);
  for (let c of cands) {
    if (!fs.existsSync(path.join(c, 'bin', exe('keytool')))) {
      // thư mục cha chứa nhiều JDK (C:\Program Files\Java\jdk-25...)
      const sub = fs.existsSync(c) ? fs.readdirSync(c).map((n) => path.join(c, n)).find((p) => fs.existsSync(path.join(p, 'bin', exe('keytool')))) : null;
      if (!sub) continue; c = sub;
    }
    return c;
  }
  throw new Error('Không tìm thấy JDK (cần JDK 17 trở lên; đặt JAVA_HOME).');
}

function findSdk() {
  const sdk = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT || path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), '.local', 'share'), 'Android', 'Sdk');
  if (!fs.existsSync(path.join(sdk, 'platforms'))) throw new Error(`Không thấy Android SDK ở ${sdk} (đặt ANDROID_HOME).`);
  return sdk;
}

function buildTools(sdk) {
  const dir = path.join(sdk, 'build-tools');
  const vs = fs.readdirSync(dir).filter((v) => /^\d+(\.\d+)*$/.test(v)).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  if (!vs.length) throw new Error('Android SDK chưa có build-tools.');
  return path.join(dir, vs[vs.length - 1]);
}

async function findGradle() {
  const dists = path.join(os.homedir(), '.gradle', 'wrapper', 'dists', `gradle-${GRADLE_VERSION}-bin`);
  if (fs.existsSync(dists)) {
    for (const h of fs.readdirSync(dists)) {
      const b = path.join(dists, h, `gradle-${GRADLE_VERSION}`, 'bin', bat('gradle'));
      if (fs.existsSync(b)) return b;
    }
  }
  const home = path.join(C.CACHE, `gradle-${GRADLE_VERSION}`);
  const b = path.join(home, 'bin', bat('gradle'));
  if (fs.existsSync(b)) return b;
  // Tải bản chính thức, kiểm SHA-256 công bố tại services.gradle.org.
  const base = `https://services.gradle.org/distributions/gradle-${GRADLE_VERSION}-bin.zip`;
  C.mkdirp(C.CACHE);
  const zip = path.join(C.CACHE, `gradle-${GRADLE_VERSION}-bin.zip`);
  const want = (await (await fetch(base + '.sha256')).text()).trim().split(/\s+/)[0].toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(want)) throw new Error('Không đọc được SHA-256 của Gradle');
  if (!fs.existsSync(zip) || C.sha256(zip) !== want) await C.download(base, zip);
  if (C.sha256(zip) !== want) { C.rmrf(zip); throw new Error('Sai mã băm Gradle'); }
  C.rmrf(home);
  C.sh('tar', ['-xf', zip, '-C', C.CACHE]);
  if (!fs.existsSync(b)) throw new Error('Giải nén Gradle không ra ' + b);
  return b;
}

// .bat không chạy trực tiếp được trên Windows (Node 24): đi qua cmd.exe /c, không dùng shell:true.
const runBat = (file, args, opts = {}) => (process.platform === 'win32' ? C.sh('cmd.exe', ['/d', '/c', file, ...args], opts) : C.sh(file, args, opts));

// ---------- khóa ký ----------
const signingDir = () => path.join(os.homedir(), '.bonedoc-signing');

function ensureKeystore(jdk) {
  const dir = signingDir(), jks = path.join(dir, 'android-release.jks'), passFile = path.join(dir, 'android-release.pass');
  const keytool = path.join(jdk, 'bin', exe('keytool'));
  let created = false;
  if (!fs.existsSync(jks)) {
    if (fs.existsSync(passFile)) throw new Error(`Có ${passFile} nhưng thiếu ${jks}. Không tự tạo khóa mới để khỏi ghi đè; kiểm tra bản sao lưu.`);
    fs.mkdirSync(dir, { recursive: true });
    const pass = crypto.randomBytes(24).toString('base64url');
    fs.writeFileSync(passFile, pass + '\n', { mode: 0o600 });
    const r = spawnSync(keytool, ['-genkeypair', '-v', '-keystore', jks, '-alias', KEY_ALIAS, '-keyalg', 'RSA', '-keysize', '4096', '-validity', '10000',
      '-storetype', 'PKCS12', '-dname', 'CN=Bonedoc, O=Bonedoc, C=VN', '-storepass', pass, '-keypass', pass], { encoding: 'utf8' });
    if (r.status !== 0) { fs.rmSync(passFile, { force: true }); throw new Error('keytool tạo khóa lỗi: ' + (r.stderr || r.stdout)); }
    if (process.platform === 'win32') {
      for (const f of [jks, passFile]) spawnSync('icacls', [f, '/inheritance:r', '/grant:r', `${process.env.USERNAME}:F`], { stdio: 'ignore' });
    } else { fs.chmodSync(jks, 0o600); fs.chmodSync(passFile, 0o600); }
    created = true;
  }
  if (!fs.existsSync(passFile)) throw new Error(`Thiếu tệp mật khẩu ${passFile}`);
  const pass = fs.readFileSync(passFile, 'utf8').trim();
  const out = spawnSync(keytool, ['-list', '-v', '-keystore', jks, '-alias', KEY_ALIAS, '-storepass', pass], { encoding: 'utf8', env: { ...process.env, JAVA_TOOL_OPTIONS: '-Duser.language=en -Duser.country=US' } });
  if (out.status !== 0) throw new Error('keytool đọc khóa lỗi: ' + (out.stderr || out.stdout));
  return { jks, pass, created, fingerprint: parseFingerprint(out.stdout) };
}

function writeAssetlinks(fp) {
  const text = assetlinksJson(APPS.map((a) => ({ package_name: a.applicationId, sha256_cert_fingerprints: [fp] })));
  if (!fs.existsSync(ASSETLINKS) || fs.readFileSync(ASSETLINKS, 'utf8') !== text) fs.writeFileSync(ASSETLINKS, text);
}

// ---------- dựng ----------
function prepareProject(app, t, ver, work, { twa = false, dev = false, bundleDir = null } = {}) {
  C.copyTree(twa ? SRC_TWA : SRC, work, (p) => !/[\\/](build|\.gradle)([\\/]|$)/.test(p));
  const res = path.join(work, 'app', 'src', 'main', 'res'), pub = path.join(C.ROOT, 'web', 'public');
  fs.writeFileSync(path.join(work, twa ? 'twa.properties' : 'app.properties'), twaProperties(t, ver));
  fs.writeFileSync(path.join(res, 'values', 'generated.xml'), twa ? valuesXml(app, t) : appValuesXml(app, t, ver));
  if (!twa) {
    C.mkdirp(path.join(res, 'xml'));
    fs.writeFileSync(path.join(res, 'xml', 'network_security_config.xml'), networkConfigXml(t, dev));
    if (!bundleDir) throw new Error('Thiếu giao diện đóng sẵn');
    C.copyTree(bundleDir, path.join(work, 'app', 'src', 'main', 'assets', 'web'));
  }
  const put = (src, dstDir, name) => { C.mkdirp(path.join(res, dstDir)); fs.copyFileSync(path.join(pub, src), path.join(res, dstDir, name)); };
  put(`${app.icon}-512.png`, 'drawable-nodpi', 'splash.png');
  put(`${app.icon}-maskable-512.png`, 'drawable-nodpi', 'ic_launcher_foreground.png');
  put(`${app.icon}-192.png`, 'mipmap-xxxhdpi', 'ic_launcher.png');
  put(`${app.icon}-192.png`, 'mipmap-xxxhdpi', 'ic_launcher_round.png');
  C.mkdirp(path.join(res, 'mipmap-anydpi-v26'));
  for (const n of ['ic_launcher.xml', 'ic_launcher_round.xml']) fs.writeFileSync(path.join(res, 'mipmap-anydpi-v26', n), adaptiveIcon);
  fs.writeFileSync(path.join(work, 'local.properties'), 'sdk.dir=' + findSdk().replace(/\\/g, '\\\\').replace(/:/g, '\\:') + '\n');
}

async function build({ url, version, release, argv = [] } = {}) {
  const dev = argv.includes('--dev'), twa = argv.includes('--twa');
  const ver = version || C.version();
  release = release || C.releaseDir();
  if (!dev && !url) throw new Error('Cần --url https://ten-mien.vn (bản phát hành) hoặc --dev (bản thử, mở http://10.0.2.2:3000).');
  if (!dev && !/^https:\/\//.test(url)) throw new Error('Bản phát hành cần địa chỉ https:// (mật khẩu, dữ liệu sức khỏe đi qua mạng; Chrome chỉ xác minh Digital Asset Links trên https). Dùng --dev cho http.');
  const jdk = findJdk(), sdk = findSdk(), gradle = await findGradle();
  const key = ensureKeystore(jdk);
  writeAssetlinks(key.fingerprint);
  if (key.created) console.log(`ĐÃ TẠO khóa ký mới: ${key.jks}. SAO LƯU thư mục ${signingDir()} ngay (mất khóa là không cập nhật app được).`);
  const env = { ...process.env, JAVA_HOME: jdk, ANDROID_HOME: sdk, ANDROID_SDK_ROOT: sdk, BONEDOC_KS_FILE: key.jks, BONEDOC_KS_PASS: key.pass, BONEDOC_KEY_ALIAS: KEY_ALIAS };
  const out = [];
  // Giao diện đóng sẵn: dựng một lần, chép vào cả hai app (mã bản trong bundle.json trùng mã máy chủ khi cùng mã nguồn).
  const bundle = twa ? null : C.buildAppBundle(path.join(C.workDir('android-web'), 'web'));
  if (bundle) console.log('Giao diện đóng sẵn: bản ' + bundle.id);
  for (const app of APPS) {
    const t = targetFor(app, url, dev), work = C.workDir('android-' + app.id);
    prepareProject(app, t, ver, work, { twa, dev, bundleDir: bundle?.dir });
    const tasks = dev ? [':app:assembleRelease'] : [':app:assembleRelease', ':app:bundleRelease'];
    console.log(`\n== ${t.appName} (${t.applicationId}) -> ${t.defaultUrl}${twa ? ' (TWA)' : ' (giao diện trong app)'}`);
    runBat(gradle, ['--console=plain', '--no-daemon', '-q', ...tasks], { cwd: work, env });
    const sfx = dev ? '-dev' : '', base = `Bonedoc-${app.file}-${ver.semver}${sfx}`;
    const apk = path.join(work, 'app', 'build', 'outputs', 'apk', 'release', 'app-release.apk');
    if (!fs.existsSync(apk)) throw new Error('Gradle không ra ' + apk);
    fs.copyFileSync(apk, path.join(release, base + '.apk')); out.push(path.join(release, base + '.apk'));
    if (!dev) {
      const aab = path.join(work, 'app', 'build', 'outputs', 'bundle', 'release', 'app-release.aab');
      if (!fs.existsSync(aab)) throw new Error('Gradle không ra ' + aab);
      fs.copyFileSync(aab, path.join(release, base + '.aab')); out.push(path.join(release, base + '.aab'));
    }
    // kiểm chữ ký bằng apksigner, đối chiếu dấu vân tay
    const bt = buildTools(sdk);
    const certs = runBat(path.join(bt, bat('apksigner')), ['verify', '--print-certs', path.join(release, base + '.apk')], { capture: true });
    const got = /SHA-256 digest:\s*([0-9a-f]{64})/i.exec(certs)?.[1]?.toUpperCase().match(/../g).join(':');
    if (got !== key.fingerprint) throw new Error(`Dấu vân tay APK (${got}) khác khóa phát hành (${key.fingerprint})`);
    C.rmrf(work);
  }
  if (bundle) C.rmrf(path.dirname(bundle.dir));
  for (const f of out) console.log(`${path.basename(f)}  ${fs.statSync(f).size} byte  sha256 ${C.sha256(f)}`);
  console.log(`Dấu vân tay khóa ký (SHA-256): ${key.fingerprint}`);
  if (dev) console.log('Đây là bản THỬ (mở http://10.0.2.2:3000), không dùng phát hành.');
  return out;
}

module.exports = { build, APPS, targetFor, twaProperties, valuesXml, appValuesXml, networkConfigXml, assetlinksJson, parseFingerprint, resString, ASSETLINKS, DEV_URL, KEY_ALIAS, GRADLE_VERSION, SRC, SRC_TWA };

if (require.main === module) {
  const argv = process.argv.slice(2);
  build({ url: C.appUrl(['node', 'x', ...argv]), argv }).catch((e) => { console.error('LỖI:', e.message); process.exit(1); });
}
