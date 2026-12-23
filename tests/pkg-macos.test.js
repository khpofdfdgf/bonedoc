// Kiểm bản đóng gói macOS (scripts/build-macos.js): đọc lại ảnh ISO (.dmg) và .zip, Info.plist, .icns, kịch bản khởi chạy.
// Không tải mạng, không mở cửa sổ. Thiếu tar / bash thì bỏ qua phần cần chúng.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const { build } = require('../scripts/build-macos');
const BASH = ['C:\\Program Files\\Git\\bin\\bash.exe', '/bin/bash', '/usr/bin/bash'].find((p) => fs.existsSync(p));
const hasTar = spawnSync('tar', ['--version'], { encoding: 'utf8' }).status === 0;
const URL_BUILT = 'https://phongkham.example.vn';

let out, files, tmp;
const tar = (...a) => spawnSync('tar', a, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
const tarBuf = (...a) => spawnSync('tar', a, { maxBuffer: 64 * 1024 * 1024 }).stdout;
const list = (f) => tar('-tvf', f).stdout.split(/\r?\n/).filter(Boolean).map((l) => { const m = l.match(/^(\S{10})\s+\d+\s+(\S+)\s+(\S+)\s+(\d+)\s+\w{3}\s+\d+\s+[\d:]+\s+(.*)$/); return m ? { mode: m[1], size: Number(m[4]), name: m[5].replace(/^\.\//, '') } : null; }).filter(Boolean);

test.before(async (t) => {
  if (!hasTar) return;
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pkg-macos-'));
  out = path.join(tmp, 'release'); fs.mkdirSync(out);
  files = await build({ url: URL_BUILT, release: out, argv: [] });
});
test.after(() => { if (tmp) fs.rmSync(tmp, { recursive: true, force: true }); });

test('tạo đúng hai tệp: .dmg và .zip', (t) => {
  if (!hasTar) return t.skip('không có tar');
  const names = files.map((f) => path.basename(f));
  assert.match(names[0], /^Bonedoc-\d+\.\d+\.\d+-macOS\.dmg$/);
  assert.match(names[1], /^Bonedoc-\d+\.\d+\.\d+-macOS\.zip$/);
});

test('.dmg là ảnh ISO 9660 + Rock Ridge: quyền, lối tắt Applications', (t) => {
  if (!hasTar) return t.skip('không có tar');
  const b = fs.readFileSync(files[0]);
  assert.equal(b.subarray(32769, 32774).toString('ascii'), 'CD001', 'thiếu dấu hiệu ISO 9660');
  assert.equal(b.subarray(32808, 32814).toString('ascii'), 'BONEDO', 'tên ổ đĩa (ISO viết hoa; Joliet giữ nguyên)');
  const e = Object.fromEntries(list(files[0]).map((x) => [x.name.replace(/ -> .*$/, ''), x]));
  assert.match(e['Bonedoc.app/Contents/MacOS/Bonedoc'].mode, /^-rwxr-xr-x$/);
  assert.match(e['Bonedoc.app/Contents/Info.plist'].mode, /^-rw-r--r--$/);
  assert.match(e['Bonedoc.app/Contents/Resources/Bonedoc.icns'].mode, /^-rw-r--r--$/);
  assert.ok(e['Doc-truoc.txt']);
  assert.match(tar('-tvf', files[0]).stdout, /^l\S+\s+\d+\s+\S+\s+\S+\s+\d+\s+\w+\s+\d+\s+[\d:]+\s+Applications -> \/Applications\r?$/m);
  assert.ok(!Object.keys(e).some((n) => /\.(key|db|env)$/.test(n)), 'không có tệp bí mật');
});

test('.zip có app, kịch bản khởi chạy mang quyền chạy', (t) => {
  if (!hasTar) return t.skip('không có tar');
  const e = Object.fromEntries(list(files[1]).map((x) => [x.name, x]));
  assert.match(e['Bonedoc.app/Contents/MacOS/Bonedoc'].mode, /^-rwxr-xr-x$/);
  assert.ok(e['Bonedoc.app/Contents/Info.plist'] && e['Bonedoc.app/Contents/Resources/Bonedoc.icns']);
  assert.equal(tarBuf('-xOf', files[1], 'Bonedoc.app/Contents/Resources/default-url.txt').toString(), URL_BUILT + '\n');
});

test('Info.plist là XML plist hợp lệ với đủ khóa', (t) => {
  if (!hasTar) return t.skip('không có tar');
  const xml = tarBuf('-xOf', files[0], 'Bonedoc.app/Contents/Info.plist').toString('utf8');
  assert.match(xml, /^<\?xml version="1\.0" encoding="UTF-8"\?>\n<!DOCTYPE plist /);
  // dựng lại từ điển khóa -> giá trị (các khóa của mẫu đều là chuỗi hoặc true/false)
  const dict = {};
  for (const m of xml.matchAll(/<key>([^<]+)<\/key>\s*(?:<string>([^<]*)<\/string>|<(true|false)\/>)/g)) dict[m[1]] = m[2] ?? (m[3] === 'true');
  assert.equal((xml.match(/<key>/g) || []).length, Object.keys(dict).length, 'có khóa không đi kèm giá trị');
  assert.equal(dict.CFBundleIdentifier, 'vn.bonedoc.desktop');
  assert.equal(dict.CFBundleExecutable, 'Bonedoc');
  assert.equal(dict.CFBundleIconFile, 'Bonedoc');
  assert.equal(dict.CFBundlePackageType, 'APPL');
  assert.match(dict.CFBundleShortVersionString, /^\d+\.\d+\.\d+$/);
  assert.match(dict.CFBundleVersion, /^\d+$/);
  assert.equal(dict.NSHighResolutionCapable, true);
  assert.ok(!/@[A-Z]+@/.test(xml), 'còn chỗ giữ chỗ chưa thay');
  for (const tag of ['plist', 'dict']) assert.equal((xml.match(new RegExp('<' + tag + '[ >]', 'g')) || []).length, (xml.match(new RegExp('</' + tag + '>', 'g')) || []).length);
});

test('.icns: đầu tệp đúng, đủ ảnh PNG 16 đến 1024', (t) => {
  if (!hasTar) return t.skip('không có tar');
  const b = tarBuf('-xOf', files[0], 'Bonedoc.app/Contents/Resources/Bonedoc.icns');
  assert.equal(b.subarray(0, 4).toString('ascii'), 'icns');
  assert.equal(b.readUInt32BE(4), b.length);
  const sizes = new Set(), types = [];
  for (let o = 8; o < b.length;) {
    const type = b.subarray(o, o + 4).toString('ascii'), len = b.readUInt32BE(o + 4), png = b.subarray(o + 8, o + len);
    assert.deepEqual([...png.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10], type + ' không phải PNG');
    assert.equal(png.readUInt32BE(16), png.readUInt32BE(20));
    sizes.add(png.readUInt32BE(16)); types.push(type); o += len;
  }
  assert.deepEqual([...sizes].sort((a, c) => a - c), [16, 32, 64, 128, 256, 512, 1024]);
  assert.ok(types.includes('ic10'));
});

test('kịch bản khởi chạy: cú pháp bash và lệnh in ra (--in-lenh)', (t) => {
  if (!hasTar) return t.skip('không có tar');
  if (!BASH) return t.skip('không có bash');
  const dir = path.join(tmp, 'run'), mac = path.join(dir, 'X.app', 'Contents', 'MacOS'), res = path.join(dir, 'X.app', 'Contents', 'Resources');
  fs.mkdirSync(mac, { recursive: true }); fs.mkdirSync(res, { recursive: true });
  const script = tarBuf('-xOf', files[0], 'Bonedoc.app/Contents/MacOS/Bonedoc');
  assert.ok(!script.includes(13), 'kịch bản không được có CR (CRLF làm hỏng #!/bin/bash trên macOS)');
  fs.writeFileSync(path.join(mac, 'Bonedoc'), script);
  fs.writeFileSync(path.join(res, 'default-url.txt'), URL_BUILT + '\n');
  const sh = (args, env = {}) => spawnSync(BASH, ['X.app/Contents/MacOS/Bonedoc', ...args], { cwd: dir, encoding: 'utf8', env: { PATH: process.env.PATH, HOME: 'home', BONEDOC_APPS: 'apps', ...env } });
  assert.equal(spawnSync(BASH, ['-n', 'X.app/Contents/MacOS/Bonedoc'], { cwd: dir, encoding: 'utf8' }).status, 0, 'bash -n lỗi');

  // không có Chrome: trình duyệt mặc định, địa chỉ điền sẵn lúc dựng
  let r = sh(['--in-lenh']);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout.trim(), `open ${URL_BUILT}/quan-ly`);

  // có Chrome: chế độ app, hồ sơ riêng
  fs.mkdirSync(path.join(dir, 'apps', 'Google Chrome.app'), { recursive: true });
  r = sh(['--in-lenh']);
  assert.match(r.stdout, /^open -na Google Chrome --args --app=https:\/\/phongkham\.example\.vn\/quan-ly --user-data-dir=\S*home\/Library\/Application Support\/Bonedoc\/Profile --no-first-run /);
  // Edge ưu tiên sau Chrome: bỏ Chrome, có Edge
  fs.rmSync(path.join(dir, 'apps', 'Google Chrome.app'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'apps', 'Microsoft Edge.app'));
  assert.match(sh(['--in-lenh']).stdout, /^open -na Microsoft Edge --args --app=/);

  // địa chỉ đã lưu thắng địa chỉ dựng sẵn; --cai-dat bỏ qua địa chỉ đã lưu
  const conf = path.join(dir, 'home', 'Library', 'Application Support', 'Bonedoc');
  fs.mkdirSync(conf, { recursive: true });
  fs.writeFileSync(path.join(conf, 'server-url'), 'https://khac.example.vn/\n');
  assert.match(sh(['--in-lenh']).stdout, /--app=https:\/\/khac\.example\.vn\/quan-ly /);
  assert.match(sh(['--in-lenh', '--cai-dat']).stdout, new RegExp('--app=' + URL_BUILT.replace(/\./g, '\\.') + '/quan-ly '));
  // địa chỉ lưu hỏng bị bỏ qua
  fs.writeFileSync(path.join(conf, 'server-url'), 'javascript:alert(1)\n');
  assert.match(sh(['--in-lenh']).stdout, new RegExp('--app=' + URL_BUILT.replace(/\./g, '\\.') + '/quan-ly '));

  // bản dựng không có địa chỉ và chưa lưu gì: báo lỗi, không mở gì
  fs.rmSync(path.join(res, 'default-url.txt')); fs.rmSync(path.join(conf, 'server-url'));
  r = sh(['--in-lenh']);
  assert.equal(r.status, 2);
  assert.equal(r.stdout, '');
});

test('mẫu trong packaging/macos không có CRLF', () => {
  for (const n of ['Bonedoc.sh', 'Info.plist.in']) assert.ok(!fs.readFileSync(path.join(ROOT, 'packaging', 'macos', n)).includes(13), n);
});
