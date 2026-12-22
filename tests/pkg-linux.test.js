// Kiểm bản đóng gói Linux (scripts/build-linux.js): đọc lại .deb (ar -> control.tar.gz / data.tar.gz) và .tar.gz.
// Máy này không có dpkg nên tự đọc cấu trúc ar. Không tải mạng: thiếu Node linux-x64 trong release/.cache thì bỏ qua.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const { build, serviceText, envText } = require('../scripts/build-linux');
const BASH = ['C:\\Program Files\\Git\\bin\\bash.exe', '/bin/bash', '/usr/bin/bash'].find((p) => fs.existsSync(p));
const hasTar = spawnSync('tar', ['--version'], { encoding: 'utf8' }).status === 0;
const nodeCache = path.join(ROOT, 'release', '.cache', 'node', process.version, `node-${process.version}-linux-x64.tar.gz`);
const ready = hasTar && fs.existsSync(nodeCache) && fs.existsSync(path.join(ROOT, 'web', 'node_modules', 'vite'));
const URL_BUILT = 'https://phongkham.example.vn';

let tmp, files, members, ctl, data;
const tarOut = (...a) => spawnSync('tar', a, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
const tarBuf = (...a) => spawnSync('tar', a, { maxBuffer: 256 * 1024 * 1024 }).stdout;
const list = (f) => tarOut('-tvf', f).stdout.split(/\r?\n/).filter(Boolean).map((l) => {
  const m = l.match(/^(\S{10})\s+\d+\s+(\S+)\s+(\S+)\s+(\d+)\s+\w{3}\s+\d+\s+[\d:]+\s+(.*?)(?: -> (.*))?$/);
  assert.ok(m, 'dòng tar lạ: ' + l);
  return { mode: m[1], user: m[2], group: m[3], size: Number(m[4]), name: m[5].replace(/^\.\//, '').replace(/\/$/, ''), link: m[6] };
});
const byName = (arr) => Object.fromEntries(arr.map((e) => [e.name, e]));

// ar: "!<arch>\n" rồi các thành viên 60 byte đầu + dữ liệu (đệm chẵn)
function readAr(buf) {
  assert.equal(buf.subarray(0, 8).toString('latin1'), '!<arch>\n');
  const out = []; let o = 8;
  while (o < buf.length) {
    const h = buf.subarray(o, o + 60).toString('latin1');
    assert.equal(h.slice(58), '`\n', 'đầu thành viên ar sai');
    const size = Number(h.slice(48, 58).trim());
    out.push({ name: h.slice(0, 16).trim(), mode: h.slice(40, 48).trim(), uid: h.slice(28, 34).trim(), gid: h.slice(34, 40).trim(), data: buf.subarray(o + 60, o + 60 + size) });
    o += 60 + size + (size % 2);
  }
  assert.equal(o, buf.length, 'dư byte sau thành viên cuối');
  return out;
}

test.before(async () => {
  if (!ready) return;
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pkg-linux-'));
  const out = path.join(tmp, 'release'); fs.mkdirSync(out);
  files = await build({ url: URL_BUILT, release: out, argv: [] });
  members = readAr(fs.readFileSync(files[0]));
  ctl = path.join(tmp, 'control.tar.gz'); data = path.join(tmp, 'data.tar.gz');
  fs.writeFileSync(ctl, members[1].data); fs.writeFileSync(data, members[2].data);
});
test.after(() => { if (tmp) fs.rmSync(tmp, { recursive: true, force: true }); });

test('tên tệp ra', (t) => {
  if (!ready) return t.skip('thiếu tar, Node linux-x64 trong release/.cache hoặc web/node_modules');
  assert.match(path.basename(files[0]), /^bonedoc-server_\d+\.\d+\.\d+_amd64\.deb$/);
  assert.match(path.basename(files[1]), /^bonedoc-server-\d+\.\d+\.\d+-linux-x64\.tar\.gz$/);
});

test('.deb: thứ tự ar debian-binary, control.tar.gz, data.tar.gz', (t) => {
  if (!ready) return t.skip('thiếu công cụ');
  assert.deepEqual(members.map((m) => m.name), ['debian-binary', 'control.tar.gz', 'data.tar.gz']);
  assert.equal(members[0].data.toString(), '2.0\n');
  for (const m of members) { assert.equal(m.mode, '100644'); assert.equal(m.uid, '0'); assert.equal(m.gid, '0'); }
  assert.deepEqual([...members[1].data.subarray(0, 2)], [0x1f, 0x8b]);
  assert.deepEqual([...members[2].data.subarray(0, 2)], [0x1f, 0x8b]);
});

test('.deb: trường control hợp lệ', (t) => {
  if (!ready) return t.skip('thiếu công cụ');
  const text = tarOut('-xOf', ctl, './control').stdout.replace(/\r\n/g, '\n');
  const f = {}; let last;
  for (const line of text.replace(/\n$/, '').split('\n')) {
    if (/^\s/.test(line)) { f[last] += '\n' + line; continue; }
    const m = line.match(/^([A-Za-z][A-Za-z0-9-]*): (.*)$/); assert.ok(m, 'dòng control sai: ' + line); last = m[1]; f[last] = m[2];
  }
  assert.equal(f.Package, 'bonedoc-server');
  assert.match(f.Version, /^\d[A-Za-z0-9.+~-]*$/, 'Version Debian phải bắt đầu bằng chữ số, chỉ gồm [A-Za-z0-9.+~-]');
  assert.match(f.Version, /^\d+\.\d+\.\d+\+git[0-9a-z]+$/);
  assert.equal(f.Architecture, 'amd64');
  assert.match(f['Installed-Size'], /^\d+$/);
  assert.match(f.Maintainer, /^.+ <[^<>@\s]+@[^<>\s]+>$/);
  assert.ok(f.Description.split('\n')[0].length > 5 && f.Description.split('\n').length > 1);
  assert.ok(!f.Depends, 'Node đi kèm nên không cần Depends');
  assert.ok(text.endsWith('\n'));
});

test('.deb: control.tar.gz có kịch bản chạy được, chủ root, conffiles đúng', (t) => {
  if (!ready) return t.skip('thiếu công cụ');
  const e = byName(list(ctl));
  for (const n of ['control', 'md5sums', 'conffiles']) assert.equal(e[n].mode, '-rw-r--r--', n);
  for (const n of ['postinst', 'prerm', 'postrm']) assert.equal(e[n].mode, '-rwxr-xr-x', n);
  for (const x of Object.values(e)) assert.deepEqual([x.user, x.group], ['root', 'root'], x.name);
  assert.equal(tarOut('-xOf', ctl, './conffiles').stdout.replace(/\r/g, ''), '/etc/bonedoc/bonedoc.env\n');
  for (const n of ['postinst', 'prerm', 'postrm']) assert.match(tarOut('-xOf', ctl, './' + n).stdout, /^#!\/bin\/sh\n/, n);
});

test('.deb: data.tar.gz có đúng quyền, chủ root, không bí mật', (t) => {
  if (!ready) return t.skip('thiếu công cụ');
  const all = list(data), e = byName(all);
  for (const x of all) assert.deepEqual([x.user, x.group], ['root', 'root'], x.name);
  assert.equal(e['opt/bonedoc/node/bin/node'].mode, '-rwxr-xr-x');
  assert.ok(e['opt/bonedoc/node/bin/node'].size > 50e6, 'bin/node quá nhỏ');
  assert.equal(e['opt/bonedoc/server.js'].mode, '-rw-r--r--');
  assert.ok(e['opt/bonedoc/web/dist/index.html'] && e['opt/bonedoc/core/app.js'] && e['opt/bonedoc/deploy/Caddyfile']);
  assert.equal(e['opt/bonedoc'].mode, 'drwxr-xr-x');
  assert.equal(e['etc/bonedoc'].mode, 'drwxr-x---');
  assert.equal(e['etc/bonedoc/bonedoc.env'].mode, '-rw-------');
  assert.equal(e['lib/systemd/system/bonedoc.service'].mode, '-rw-r--r--');
  assert.ok(e['usr/share/doc/bonedoc-server/copyright']);
  assert.ok(!all.some((x) => /(^|\/)(data|tests|node_modules)(\/|$)|\.(db|key|pem|pfx)$|initial-password/.test(x.name)), 'có tệp không được đóng gói');
  assert.ok(!all.some((x) => /^opt\/bonedoc\/\.env/.test(x.name)));
  assert.ok(!all.some((x) => x.mode[0] === 'l'), 'không nên có liên kết');
});

test('.deb: md5sums khớp data.tar.gz (trừ conffile)', (t) => {
  if (!ready) return t.skip('thiếu công cụ');
  const sums = tarOut('-xOf', ctl, './md5sums').stdout.replace(/\r/g, '').trim().split('\n');
  assert.ok(sums.length > 50);
  const names = new Set();
  for (const l of sums.filter((x, i) => i % 40 === 0 || /node\/bin\/node|server\.js|bonedoc\.service/.test(x))) {
    const m = l.match(/^([0-9a-f]{32})  (.+)$/); assert.ok(m, l);
    names.add(m[2]);
    assert.equal(crypto.createHash('md5').update(tarBuf('-xOf', data, './' + m[2])).digest('hex'), m[1], m[2]);
  }
  assert.ok(![...sums].some((l) => l.endsWith('etc/bonedoc/bonedoc.env')), 'conffile không có trong md5sums');
  assert.ok([...names].some((n) => n.endsWith('bin/node')));
});

test('dịch vụ systemd: dùng Node đi kèm, giữ nguyên các hạn chế của deploy/', (t) => {
  if (!ready) return t.skip('thiếu công cụ');
  const svc = tarOut('-xOf', data, './lib/systemd/system/bonedoc.service').stdout.replace(/\r/g, '');
  assert.equal(svc, serviceText());
  assert.match(svc, /^ExecStart=\/opt\/bonedoc\/node\/bin\/node --no-warnings \/opt\/bonedoc\/server\.js$/m);
  assert.match(svc, /^EnvironmentFile=\/etc\/bonedoc\/bonedoc\.env$/m);
  assert.match(svc, /^EnvironmentFile=-\/etc\/bonedoc\/secrets\.env$/m);
  const orig = fs.readFileSync(path.join(ROOT, 'deploy', 'bonedoc.service'), 'utf8').replace(/\r/g, '');
  for (const l of orig.split('\n').filter((x) => /^(User|Group|Environment|NoNewPrivileges|ProtectSystem|ReadWritePaths|UMask|StateDirectory\w*|SystemCallFilter|CapabilityBoundingSet|Restart\w*|WorkingDirectory)=/.test(x))) assert.ok(svc.includes(l + '\n'), 'mất dòng ' + l);
  assert.ok(svc.indexOf('[Unit]') >= 0 && svc.indexOf('[Install]') > svc.indexOf('[Service]'));
});

test('bonedoc.env: đường dẫn của gói, không đặt khóa, có PUBLIC_URL đã điền', (t) => {
  if (!ready) return t.skip('thiếu công cụ');
  const env = tarOut('-xOf', data, './etc/bonedoc/bonedoc.env').stdout.replace(/\r/g, '');
  assert.equal(env, envText(URL_BUILT));
  const kv = Object.fromEntries(env.split('\n').filter((l) => /^[A-Z_]+=/.test(l)).map((l) => [l.split('=')[0], l.slice(l.indexOf('=') + 1)]));
  assert.deepEqual([kv.NODE_ENV, kv.HTTPS, kv.HOST, kv.PORT, kv.TZ], ['production', '1', '127.0.0.1', '3000', 'Asia/Ho_Chi_Minh']);
  assert.equal(kv.DATA_DIR, '/var/lib/bonedoc/data');
  assert.equal(kv.CLINIC_KEY_FILE, '/etc/bonedoc/clinic.key');
  assert.equal(kv.PUBLIC_URL, URL_BUILT);
  assert.equal(kv.CLINIC_KEY, '');
  assert.ok(!('CLINIC_BACKUP_KEY' in kv));
  assert.ok(!/example\.vn/.test(env.replace(URL_BUILT, '')), 'còn địa chỉ mẫu');
  assert.ok(!/[0-9a-f]{64}/i.test(env), 'không được có khóa trong tệp cấu hình');
});

test('.tar.gz: install.sh, quyền, Node, không bí mật', (t) => {
  if (!ready) return t.skip('thiếu công cụ');
  const all = list(files[1]), e = byName(all), top = path.basename(files[1]).replace(/\.tar\.gz$/, '');
  for (const x of all) { assert.ok(x.name === top || x.name.startsWith(top + '/'), 'tệp nằm ngoài thư mục gốc: ' + x.name); assert.deepEqual([x.user, x.group], ['root', 'root']); }
  for (const n of ['install.sh', 'uninstall.sh', 'postinst']) assert.equal(e[`${top}/${n}`].mode, '-rwxr-xr-x', n);
  assert.equal(e[`${top}/bonedoc/node/bin/node`].mode, '-rwxr-xr-x');
  assert.equal(e[`${top}/bonedoc/server.js`].mode, '-rw-r--r--');
  assert.ok(e[`${top}/bonedoc.service`] && e[`${top}/bonedoc.env`] && e[`${top}/README.txt`] && e[`${top}/bonedoc/web/dist/index.html`]);
  assert.ok(!all.some((x) => /(^|\/)(data|tests|node_modules)(\/|$)|\.(db|key|pem|pfx)$|initial-password/.test(x.name)));
  assert.deepEqual(tarBuf('-xOf', files[1], `${top}/bonedoc/VERSION.txt`), tarBuf('-xOf', data, './opt/bonedoc/VERSION.txt'));
});

test('kịch bản shell: cú pháp bash -n, LF, nội dung chính', (t) => {
  if (!BASH) return t.skip('không có bash');
  for (const n of ['postinst', 'prerm', 'postrm', 'install.sh', 'uninstall.sh']) {
    const f = path.join(ROOT, 'packaging', 'linux', n), text = fs.readFileSync(f, 'utf8');
    assert.ok(text.startsWith('#!/bin/sh\n'), n);
    assert.ok(!text.includes('\r'), n + ' có CR');
    const r = spawnSync(BASH, ['-n', n], { cwd: path.join(ROOT, 'packaging', 'linux'), encoding: 'utf8' });
    assert.equal(r.status, 0, `${n}: ${r.stderr}`);
  }
  const post = fs.readFileSync(path.join(ROOT, 'packaging', 'linux', 'postinst'), 'utf8');
  assert.match(post, /chmod 0600 "\$tmp"/, 'khóa phải 0600');
  assert.match(post, /chown bonedoc:bonedoc/);
  assert.match(post, /\[ -s "\$KEY" \]/, 'không tạo lại khóa khi đã có');
  assert.match(post, /platform\.db/, 'có dữ liệu mà mất khóa thì không tạo khóa mới');
  assert.match(post, /randomBytes\(32\)/, 'tạo khóa bằng Node đi kèm, không cần openssl');
  assert.ok(!/openssl/.test(post.replace(/không cần openssl/g, '')));
  const prerm = fs.readFileSync(path.join(ROOT, 'packaging', 'linux', 'prerm'), 'utf8') + fs.readFileSync(path.join(ROOT, 'packaging', 'linux', 'postrm'), 'utf8');
  assert.ok(!/rm\s+-rf?\s+\/(var|etc)/.test(prerm.replace(/^\s{2}sudo rm -rf.*$/m, '')), 'prerm / postrm không được xóa dữ liệu');
});
