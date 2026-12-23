// Đợt 10, nhóm AN: đóng gói Android (TWA). Kiểm phần sinh cấu hình, route /.well-known/assetlinks.json, mẫu dự án Gradle,
// và (nếu release/ đã có APK + có công cụ Android SDK) chữ ký + thông tin gói bằng apksigner / aapt2. Không tải mạng.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

process.env.CLINIC_KEY = 'a'.repeat(64);
process.env.PLATFORM_ADMIN_PASSWORD = 'SysAdmin2026x';
delete process.env.PUBLIC_URL;
const { createPlatform } = require('../core/platform');
const A = require('../scripts/build-android');
const C = require('../scripts/pkg/common');

const ROOT = path.resolve(__dirname, '..');
const tmp = (p) => fs.mkdtempSync(path.join(process.env.KIROCREW_SCRATCH || os.tmpdir(), p));
const FP = Array.from({ length: 32 }, (_, i) => (i * 7 + 3).toString(16).toUpperCase().padStart(2, '0').slice(-2)).join(':');

test('parseFingerprint đọc SHA-256 của keytool (cả "SHA256:" và "SHA-256:")', () => {
  assert.strictEqual(A.parseFingerprint(`Certificate fingerprints:\n\t SHA1: AA\n\t SHA256: ${FP.toLowerCase()}\n`), FP);
  assert.strictEqual(A.parseFingerprint(`SHA-256: ${FP}`), FP);
  assert.throws(() => A.parseFingerprint('không có gì'));
});

test('targetFor: bản phát hành theo --url, bản thử dùng 10.0.2.2 và hậu tố .dev', () => {
  const [staff, patient] = A.APPS;
  const r = A.targetFor(staff, 'https://phongkham.vn', false);
  assert.deepStrictEqual([r.applicationId, r.scheme, r.host, r.origin, r.defaultUrl, r.pathPrefix], ['vn.bonedoc.staff', 'https', 'phongkham.vn', 'https://phongkham.vn', 'https://phongkham.vn/m/', '/m/']);
  const p = A.targetFor(patient, 'https://phongkham.vn:8443', false);
  assert.strictEqual(p.defaultUrl, 'https://phongkham.vn:8443/app');
  assert.strictEqual(p.host, 'phongkham.vn'); // android:host không chứa cổng
  const d = A.targetFor(patient, null, true);
  assert.deepStrictEqual([d.applicationId, d.scheme, d.host, d.defaultUrl], ['vn.bonedoc.patient.dev', 'http', '10.0.2.2', 'http://10.0.2.2:3000/app']);
});

test('valuesXml thoát ký tự đặc biệt; twaProperties đủ khóa', () => {
  const t = { ...A.targetFor(A.APPS[0], 'https://a.vn', false), appName: `Tên "lạ" & <x> 'y'` };
  const x = A.valuesXml(A.APPS[0], t);
  assert.match(x, /<string name="app_name">Tên \\"lạ\\" &amp; &lt;x&gt; \\'y\\'<\/string>/);
  assert.match(x, /<string name="default_url">https:\/\/a\.vn\/m\/<\/string>/);
  assert.match(x, /asset_statements">\[\{\\"relation\\":\[\\"delegate_permission\/common\.handle_all_urls\\"\]/);
  assert.match(x, /colorPrimary">#0b6e4f</);
  const props = A.twaProperties(A.targetFor(A.APPS[1], 'https://a.vn', false), { code: 31, semver: '0.1.0' });
  for (const k of ['applicationId=vn.bonedoc.patient', 'versionCode=31', 'versionName=0.1.0', 'scheme=https', 'host=a.vn', 'pathPrefix=/app']) assert.ok(props.includes(k), k);
});

test('appValuesXml: địa chỉ máy chủ, trang mở đầu, phiên bản; networkConfigXml: chỉ https, bản thử cho phép http tới máy thử', () => {
  const t = A.targetFor(A.APPS[0], 'https://pk.vn', false);
  const x = A.appValuesXml(A.APPS[0], t, { semver: '0.1.0', full: '0.1.0+abc' });
  assert.match(x, /<string name="server_origin">https:\/\/pk\.vn<\/string>/);
  assert.match(x, /<string name="start_path">\/m\/<\/string>/);
  assert.match(x, /<string name="app_version">0\.1\.0\+abc<\/string>/);
  const rel = A.networkConfigXml(t, false);
  assert.match(rel, /<base-config cleartextTrafficPermitted="false" \/>/); assert.ok(!rel.includes('cleartextTrafficPermitted="true"'));
  const dev = A.networkConfigXml(A.targetFor(A.APPS[0], null, true), true);
  assert.match(dev, /<domain-config cleartextTrafficPermitted="true">[\s\S]*10\.0\.2\.2/);
});

test('mẫu app có sẵn giao diện: MainActivity (WebView + assets/web), không thư viện ngoài, không thông báo đẩy; không có khóa / mật khẩu', () => {
  const base = path.join(ROOT, 'packaging/android');
  const man = fs.readFileSync(path.join(base, 'app/src/main/AndroidManifest.xml'), 'utf8');
  for (const s of ['vn.bonedoc.app.MainActivity', 'android.permission.CAMERA', 'networkSecurityConfig', 'android:autoVerify="true"']) assert.ok(man.includes(s), s);
  assert.ok(!/android:allowBackup="true"/.test(man) && !man.includes('androidbrowserhelper'));
  const gradle = fs.readFileSync(path.join(base, 'app/build.gradle'), 'utf8');
  assert.ok(!/\bimplementation\b/.test(gradle), 'không thư viện ngoài');
  const java = fs.readFileSync(path.join(base, 'app/src/main/java/vn/bonedoc/app/MainActivity.java'), 'utf8');
  for (const s of ['shouldInterceptRequest', '/api/platform/public/build', 'BonedocApp/', 'web/bundle.json', 'onShowFileChooser', 'onPermissionRequest', '@JavascriptInterface']) assert.ok(java.includes(s), s);
  // Chỉ mở máy chủ Bonedoc (lỗi đã gặp ở app Windows: lưu nhầm youtube.com thì app mở YouTube).
  for (const s of ['NOT_BONEDOC', 'không phải máy chủ Bonedoc', 'setInstanceFollowRedirects(false)']) assert.ok(java.includes(s), s);
  assert.ok(!java.includes('sameBuild'), 'không còn đường mở thẳng trang của máy chủ khi chưa kiểm');
  const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
  for (const f of walk(base)) {
    assert.ok(!/\.(jks|keystore|pfx|pem|key)$/i.test(f), 'khóa trong dự án: ' + f);
    if (/\.(gradle|properties|xml|java)$/.test(f)) assert.ok(!/storePassword\s+['"]/.test(fs.readFileSync(f, 'utf8')), 'mật khẩu cứng: ' + f);
  }
});

test('mẫu dự án TWA (--twa): có TWA, DelegationService, quyền thông báo; không có khóa / mật khẩu', () => {
  const man = fs.readFileSync(path.join(ROOT, 'packaging/android-twa/app/src/main/AndroidManifest.xml'), 'utf8');
  for (const s of ['com.google.androidbrowserhelper.trusted.LauncherActivity', 'android.support.customtabs.trusted.DEFAULT_URL', 'asset_statements',
    'TRUSTED_WEB_ACTIVITY_SERVICE', 'vn.bonedoc.twa.DelegationService', 'POST_NOTIFICATIONS', 'SPLASH_IMAGE_DRAWABLE', 'STATUS_BAR_COLOR', 'FILE_PROVIDER_AUTHORITY', 'android:autoVerify="true"']) assert.ok(man.includes(s), s);
  assert.ok(!/android:allowBackup="true"/.test(man));
  const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
  const files = walk(path.join(ROOT, 'packaging/android-twa'));
  assert.ok(files.length >= 8);
  for (const f of files) {
    assert.ok(!/\.(jks|keystore|pfx|pem|key)$/i.test(f), 'khóa trong dự án: ' + f);
    if (/\.(gradle|properties|xml|java)$/.test(f)) assert.ok(!/storePassword\s+['"]/.test(fs.readFileSync(f, 'utf8')), 'mật khẩu cứng: ' + f);
    assert.ok(!/gradle-wrapper\.jar$/.test(f), 'không đưa Gradle wrapper jar vào dự án');
  }
});

test('config/android-assetlinks.json: chỉ tên gói + dấu vân tay SHA-256', () => {
  const file = path.join(ROOT, 'config/android-assetlinks.json');
  if (!fs.existsSync(file)) return; // chưa dựng lần nào
  const list = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.deepStrictEqual(list.map((e) => e.target.package_name).sort(), ['vn.bonedoc.patient', 'vn.bonedoc.staff']);
  for (const e of list) {
    assert.deepStrictEqual(Object.keys(e).sort(), ['relation', 'target']);
    assert.deepStrictEqual(Object.keys(e.target).sort(), ['namespace', 'package_name', 'sha256_cert_fingerprints']);
    for (const f of e.target.sha256_cert_fingerprints) assert.match(f, /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/);
  }
});

async function startServer(assetlinksFile) {
  const web = tmp('an-web-');
  fs.writeFileSync(path.join(web, 'site.html'), '<!doctype html><html><head><meta charset="utf-8"></head><body><div id="root"></div></body></html>');
  const p = createPlatform({ dataDir: tmp('an-data-'), webDir: web, publicDir: '', modulesDir: tmp('an-mods-'), assetlinksFile, log: () => {} });
  await new Promise((r) => p.server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${p.server.address().port}`;
  return { get: (u, method = 'GET') => fetch(base + u, { method }), stop: () => new Promise((r) => { p.server.close(() => { p.close(); r(); }); p.server.closeAllConnections?.(); }) };
}

test('route /.well-known/assetlinks.json: 404 khi không có tệp, 200 JSON + cache 1 giờ khi có, không lộ trường khác', async () => {
  const dir = tmp('an-cfg-'), file = path.join(dir, 'android-assetlinks.json');
  const s = await startServer(file);
  try {
    let r = await s.get('/.well-known/assetlinks.json');
    assert.strictEqual(r.status, 404);
    assert.doesNotMatch(await r.text(), /assetlinks|sha256|android/i);

    fs.writeFileSync(file, A.assetlinksJson([{ package_name: 'vn.bonedoc.staff', sha256_cert_fingerprints: [FP] }, { package_name: 'vn.bonedoc.patient', sha256_cert_fingerprints: [FP] }]));
    r = await s.get('/.well-known/assetlinks.json');
    assert.strictEqual(r.status, 200);
    assert.match(r.headers.get('content-type'), /^application\/json/);
    assert.match(r.headers.get('cache-control'), /max-age=3600/);
    const body = await r.json();
    assert.strictEqual(body.length, 2);
    assert.deepStrictEqual(body[0], { relation: ['delegate_permission/common.handle_all_urls'], target: { namespace: 'android_app', package_name: 'vn.bonedoc.staff', sha256_cert_fingerprints: [FP] } });

    // trường lạ (mật khẩu, đường dẫn...) bị bỏ; mục sai định dạng bị loại
    fs.writeFileSync(file, JSON.stringify([
      { relation: ['x'], secret: 'MẬT-KHẨU', target: { namespace: 'android_app', package_name: 'vn.bonedoc.staff', sha256_cert_fingerprints: [FP], storePassword: 'hunter2' } },
      { target: { namespace: 'android_app', package_name: '../../etc/passwd', sha256_cert_fingerprints: [FP] } },
      { target: { namespace: 'android_app', package_name: 'vn.bonedoc.patient', sha256_cert_fingerprints: ['không-phải-dấu-vân-tay'] } },
    ]));
    r = await s.get('/.well-known/assetlinks.json');
    const text = await r.text();
    assert.strictEqual(r.status, 200);
    assert.doesNotMatch(text, /MẬT|hunter2|storePassword|secret|passwd/);
    assert.strictEqual(JSON.parse(text).length, 1);

    // HEAD không có thân; POST không phải route này
    r = await s.get('/.well-known/assetlinks.json', 'HEAD');
    assert.strictEqual(r.status, 200);
    assert.strictEqual((await r.text()).length, 0);
    r = await s.get('/.well-known/assetlinks.json', 'POST');
    assert.notStrictEqual(r.headers.get('cache-control'), 'public, max-age=3600');

    // tệp hỏng: 404
    fs.writeFileSync(file, '{không phải json');
    assert.strictEqual((await s.get('/.well-known/assetlinks.json')).status, 404);
    fs.writeFileSync(file, '[]');
    assert.strictEqual((await s.get('/.well-known/assetlinks.json')).status, 404);
  } finally { await s.stop(); }
});

// ---- tệp ra ----
const sdk = process.env.ANDROID_HOME || path.join(process.env.LOCALAPPDATA || '', 'Android', 'Sdk');
function tool(name) {
  const dir = path.join(sdk, 'build-tools');
  if (!fs.existsSync(dir)) return null;
  const vs = fs.readdirSync(dir).sort((a, b) => a.localeCompare(b, undefined, { numeric: true })).reverse();
  for (const v of vs) { const p = path.join(dir, v, name); if (fs.existsSync(p)) return p; }
  return null;
}
const run = (file, args) => spawnSync(process.platform === 'win32' && /\.bat$/.test(file) ? 'cmd.exe' : file, process.platform === 'win32' && /\.bat$/.test(file) ? ['/d', '/c', file, ...args] : args, { encoding: 'utf8' });

for (const dev of [false, true]) {
  test(`APK ${dev ? 'bản thử (--dev)' : 'bản phát hành'}: chữ ký, gói, phiên bản, quyền`, (t) => {
    const ver = C.version();
    const rel = path.join(ROOT, 'release');
    const apks = A.APPS.map((a) => ({ a, file: path.join(rel, `Bonedoc-${a.file}-${ver.semver}${dev ? '-dev' : ''}.apk`) }));
    if (!apks.every((x) => fs.existsSync(x.file))) return t.skip('chưa dựng: node scripts/build-android.js ' + (dev ? '--dev' : '--url https://...'));
    const apksigner = tool('apksigner.bat') || tool('apksigner'), aapt2 = tool('aapt2.exe') || tool('aapt2');
    if (!apksigner || !aapt2) return t.skip('thiếu apksigner / aapt2');
    const links = JSON.parse(fs.readFileSync(path.join(ROOT, 'config/android-assetlinks.json'), 'utf8'));
    const want = links[0].target.sha256_cert_fingerprints[0].replace(/:/g, '').toLowerCase();
    for (const { a, file } of apks) {
      const v = run(apksigner, ['verify', '--print-certs', file]);
      assert.strictEqual(v.status, 0, v.stdout + v.stderr);
      assert.ok(v.stdout.includes(want), 'dấu vân tay APK khác config/android-assetlinks.json');
      const b = run(aapt2, ['dump', 'badging', file]).stdout;
      const id = a.applicationId + (dev ? '.dev' : '');
      assert.ok(b.includes(`package: name='${id}'`), b.split('\n')[0]);
      // versionCode = số commit lúc dựng: APK dựng ở commit trước vẫn hợp lệ (số nhỏ hơn hoặc bằng số commit hiện tại).
      const vc = Number(/versionCode='(\d+)'/.exec(b)?.[1]);
      assert.ok(Number.isInteger(vc) && vc >= 1 && vc <= ver.code, `versionCode ${vc} (commit hiện tại ${ver.code})`);
      assert.ok(b.includes(`versionName='${ver.semver}'`));
      assert.match(b, /minSdkVersion:'24'/);
      assert.ok(b.includes("uses-permission: name='android.permission.CAMERA'"));
      // giao diện đóng sẵn trong APK (assets/web): trang của app + bundle.json có mã bản
      const list = spawnSync(process.platform === 'win32' ? 'tar.exe' : 'unzip', process.platform === 'win32' ? ['-tf', file] : ['-Z1', file], { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 }).stdout;
      for (const n of ['assets/web/bundle.json', 'assets/web/staff.html', 'assets/web/patient.html', 'assets/web/index.html']) assert.ok(list.split(/\r?\n/).includes(n), n);
      assert.match(b, new RegExp(`application-label:'${(dev ? a.devName : a.name).replace(/[()]/g, '\\$&')}'`));
      assert.ok(!/debuggable/.test(b), 'APK phát hành không được debuggable');
    }
  });
}

test('tệp .aab phát hành có mặt thì là ZIP có BundleConfig.pb', (t) => {
  const ver = C.version(), f = path.join(ROOT, 'release', `Bonedoc-NhanVien-${ver.semver}.aab`);
  if (!fs.existsSync(f)) return t.skip('chưa dựng bản phát hành');
  const b = fs.readFileSync(f);
  assert.strictEqual(b.subarray(0, 2).toString(), 'PK');
  assert.ok(b.includes('BundleConfig.pb') && b.includes('base/manifest/AndroidManifest.xml'));
});
