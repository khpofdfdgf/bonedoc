// Dựng máy chủ Bonedoc cho Linux x86_64:
//   release/bonedoc-server_<ver>_amd64.deb              gói Debian / Ubuntu (không cần dpkg để dựng)
//   release/bonedoc-server-<ver>-linux-x64.tar.gz       cùng nội dung + install.sh cho bản Linux khác có systemd
//   node scripts/build-linux.js [--url https://phongkham.vn]    (--url điền sẵn PUBLIC_URL trong bonedoc.env)
// Dùng lại deploy/bonedoc.service và deploy/.env.example (sửa đúng chỗ cần, có kiểm: lệch mẫu thì dừng). Xem docs/packaging/linux.md.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const common = require('./pkg/common');
const mtree = require('../packaging/unix/mtree');

const SRC = path.join(common.ROOT, 'packaging', 'linux');
const ENV_CONF = '/etc/bonedoc/bonedoc.env';

const lf = (s) => s.replace(/\r\n/g, '\n');
const modeFor = (rel, dir) => (dir || /\.sh$/.test(rel) ? 0o755 : 0o644);

// Thay đúng một dòng, không thấy thì dừng (mẫu deploy/ đổi thì phải xem lại, không được lặng lẽ bỏ qua).
function replaceLine(text, from, to) {
  const lines = text.split('\n'), i = lines.indexOf(from);
  if (i < 0 || lines.lastIndexOf(from) !== i) throw new Error(`Mẫu deploy/ đã đổi: không thấy đúng một dòng "${from}"`);
  lines.splice(i, 1, ...(Array.isArray(to) ? to : [to]));
  return lines.join('\n');
}

function serviceText() {
  let t = lf(fs.readFileSync(path.join(common.ROOT, 'deploy', 'bonedoc.service'), 'utf8'));
  t = t.split('\n').filter((l, i, a) => !(l.startsWith('#') && a.slice(0, i).every((x) => x.startsWith('#')))).join('\n');   // bỏ đoạn chú thích đầu (hướng dẫn cài tay)
  t = replaceLine(t, 'ExecStart=/usr/bin/node --no-warnings /opt/bonedoc/server.js', 'ExecStart=/opt/bonedoc/node/bin/node --no-warnings /opt/bonedoc/server.js');
  t = replaceLine(t, 'EnvironmentFile=/etc/bonedoc/bonedoc.env', ['EnvironmentFile=/etc/bonedoc/bonedoc.env', 'EnvironmentFile=-/etc/bonedoc/secrets.env']);
  return '# Bonedoc: tạo từ deploy/bonedoc.service (Node đi kèm ở /opt/bonedoc/node, khóa sao lưu ở /etc/bonedoc/secrets.env). Đừng sửa ở đây; đổi cấu hình trong /etc/bonedoc/bonedoc.env\n' + t;
}

function envText(url) {
  let t = lf(fs.readFileSync(path.join(common.ROOT, 'deploy', '.env.example'), 'utf8'));
  t = replaceLine(t, 'PUBLIC_URL=https://bonedoc.example.vn', 'PUBLIC_URL=' + (url || ''));
  t = replaceLine(t, 'PUSH_SUBJECT=mailto:quantri@bonedoc.example.vn', 'PUSH_SUBJECT=');
  t = replaceLine(t, 'CLINIC_KEY_FILE=', 'CLINIC_KEY_FILE=/etc/bonedoc/clinic.key');
  t = replaceLine(t, 'CLINIC_BACKUP_KEY=', '# CLINIC_BACKUP_KEY nằm ở /etc/bonedoc/secrets.env (tạo lúc cài, chủ bonedoc, quyền 600). Không đặt ở đây.');
  return [
    '# Cấu hình Bonedoc trên máy này (/etc/bonedoc/bonedoc.env). Gói .deb giữ nguyên tệp này khi nâng cấp nếu bạn đã sửa.',
    '# Việc cần làm: đặt PUBLIC_URL (địa chỉ https thật) và PUSH_SUBJECT (mailto: email thật), rồi: sudo systemctl restart bonedoc',
    '# Khóa mã hóa do bộ cài tạo: /etc/bonedoc/clinic.key (khóa chủ) và /etc/bonedoc/secrets.env (khóa sao lưu). Sao lưu cả hai ở nơi riêng.',
    '# Máy chủ chỉ nghe 127.0.0.1:3000; muốn truy cập từ ngoài phải đặt Caddy / nginx (mẫu trong /opt/bonedoc/deploy/).',
    '',
  ].join('\n') + t;
}

// Chỉ lấy bin/node và LICENSE từ tarball Node chính thức (không cần npm, include, share: nhẹ hơn ~100 MB).
function extractNode(work, tgz) {
  const top = path.basename(tgz).replace(/\.tar\.gz$/, '');
  common.sh('tar', ['-xzf', tgz, '-C', work, `${top}/bin/node`, `${top}/LICENSE`], { capture: true });
  const node = path.join(work, top, 'bin', 'node');
  if (!fs.existsSync(node) || fs.statSync(node).size < 10e6) throw new Error('Giải nén Node không ra bin/node');
  return { node, license: path.join(work, top, 'LICENSE') };
}

// ar: "!<arch>\n" + với mỗi thành viên: tên(16) mtime(12) uid(6) gid(6) mode(8) size(10) "`\n" + dữ liệu (đệm tới số chẵn bằng "\n")
function writeAr(file, members, mtime) {
  const parts = [Buffer.from('!<arch>\n')];
  for (const [name, data] of members) {
    const hdr = [name.padEnd(16), String(mtime).padEnd(12), '0'.padEnd(6), '0'.padEnd(6), '100644'.padEnd(8), String(data.length).padEnd(10), '`\n'].join('');
    if (hdr.length !== 60) throw new Error('Đầu ar sai độ dài: ' + name);
    parts.push(Buffer.from(hdr, 'latin1'), data);
    if (data.length % 2) parts.push(Buffer.from('\n'));
  }
  fs.writeFileSync(file, Buffer.concat(parts));
}

const md5 = (f) => crypto.createHash('md5').update(fs.readFileSync(f)).digest('hex');

function readme(v, url) {
  return [
    `Bonedoc máy chủ ${v.semver} cho Linux x86_64 (cần systemd; Node đã đi kèm, không cần cài thêm)`,
    '',
    'CÀI / NÂNG CẤP (cài lại = nâng cấp, giữ dữ liệu, khóa, cấu hình):',
    '  tar -xzpf bonedoc-server-*-linux-x64.tar.gz',
    '  cd bonedoc-server-*-linux-x64 && sudo ./install.sh',
    '',
    'Bộ cài tạo người dùng "bonedoc", khóa mã hóa (/etc/bonedoc), dịch vụ systemd và khởi động máy chủ ở 127.0.0.1:3000.',
    'Sau đó: sửa /etc/bonedoc/bonedoc.env' + (url ? ' (PUBLIC_URL đã điền ' + url + ')' : ' (PUBLIC_URL, PUSH_SUBJECT)') + ', đặt HTTPS bằng Caddy / nginx (mẫu ở /opt/bonedoc/deploy/), sudo systemctl restart bonedoc.',
    'CHÉP /etc/bonedoc/clinic.key và /etc/bonedoc/secrets.env sang nơi riêng: mất khóa là mất dữ liệu.',
    'GỠ: sudo ./uninstall.sh (không xóa dữ liệu ở /var/lib/bonedoc và khóa ở /etc/bonedoc).',
    ''].join('\n');
}

async function build({ url, version, release, argv } = {}) {
  argv = argv || process.argv.slice(2);
  const v = version || common.version();
  url = url === undefined ? common.appUrl(argv) : url;
  release = release || common.releaseDir();
  const work = common.workDir('linux');
  let mtime = Math.floor(Date.now() / 1000);
  try { mtime = Number(common.sh('git', ['log', '-1', '--format=%ct'], { capture: true }).trim()) || mtime; } catch { /* không có git */ }

  const nodeTgz = await common.nodeDist({ platform: 'linux', arch: 'x64' });
  const { node, license } = extractNode(work, nodeTgz);
  const stage = path.join(work, 'stage');
  common.stageServer(stage);
  const service = serviceText(), env = envText(url);
  const write = (name, text) => { const f = path.join(work, name); fs.writeFileSync(f, text); return f; };
  const serviceF = write('bonedoc.service', service), envF = write('bonedoc.env', env);
  const scripts = {};
  for (const n of ['postinst', 'prerm', 'postrm', 'install.sh', 'uninstall.sh']) scripts[n] = write('s-' + n, lf(fs.readFileSync(path.join(SRC, n), 'utf8')));

  // Nội dung /opt/bonedoc: bộ chạy máy chủ + Node
  const appEntries = (prefix) => [
    ...mtree.walk(stage, prefix, modeFor),
    { path: `${prefix}/node`, type: 'dir', mode: 0o755 }, { path: `${prefix}/node/bin`, type: 'dir', mode: 0o755 },
    { path: `${prefix}/node/bin/node`, type: 'file', mode: 0o755, src: node },
    { path: `${prefix}/node/LICENSE`, type: 'file', mode: 0o644, src: license },
  ];

  // ---- .deb ----
  const debVersion = `${v.semver}+git${v.build}`;
  const dataEntries = [
    { path: '.', type: 'dir', mode: 0o755 },
    { path: 'etc/bonedoc', type: 'dir', mode: 0o750 },
    { path: 'etc/bonedoc/bonedoc.env', type: 'file', mode: 0o600, src: envF },
    { path: 'lib/systemd/system/bonedoc.service', type: 'file', mode: 0o644, src: serviceF },
    { path: 'usr/share/doc/bonedoc-server/copyright', type: 'file', mode: 0o644, src: path.join(common.ROOT, 'LICENSE') },
    ...appEntries('opt/bonedoc'),
  ];
  const dataTar = path.join(work, 'data.tar.gz');
  mtree.pack(dataTar, dataEntries, { format: 'gnutar', gzip: true, mtime });
  const files = dataEntries.filter((e) => e.type === 'file' && e.path !== 'etc/bonedoc/bonedoc.env');
  const installedKb = Math.ceil(dataEntries.filter((e) => e.type === 'file').reduce((n, e) => n + fs.statSync(e.src).size, 0) / 1024);
  const md5sums = files.map((e) => `${md5(e.src)}  ${e.path}\n`).join('');
  const control = [
    'Package: bonedoc-server', `Version: ${debVersion}`, 'Section: web', 'Priority: optional', 'Architecture: amd64',
    `Installed-Size: ${installedKb}`, 'Maintainer: Bonedoc <bonedoc@localhost>', 'Recommends: caddy | nginx',
    'Description: Bonedoc - phần mềm quản lý phòng khám (máy chủ)',
    ' Máy chủ Bonedoc kèm Node.js, chạy bằng systemd dưới người dùng "bonedoc".',
    ' Chỉ nghe 127.0.0.1:3000; đặt Caddy hoặc nginx phía trước để có HTTPS.',
    ' Dữ liệu ở /var/lib/bonedoc, khóa mã hóa ở /etc/bonedoc; gỡ gói không xóa các thư mục này.', ''].join('\n');
  const ctlEntries = [
    { path: '.', type: 'dir', mode: 0o755 },
    { path: 'control', type: 'file', mode: 0o644, src: write('c-control', control) },
    { path: 'md5sums', type: 'file', mode: 0o644, src: write('c-md5sums', md5sums) },
    { path: 'conffiles', type: 'file', mode: 0o644, src: write('c-conffiles', ENV_CONF + '\n') },
    ...['postinst', 'prerm', 'postrm'].map((n) => ({ path: n, type: 'file', mode: 0o755, src: scripts[n] })),
  ];
  const ctlTar = path.join(work, 'control.tar.gz');
  mtree.pack(ctlTar, ctlEntries, { format: 'gnutar', gzip: true, mtime });
  const deb = path.join(release, `bonedoc-server_${v.semver}_amd64.deb`);
  common.rmrf(deb);
  writeAr(deb, [['debian-binary', Buffer.from('2.0\n')], ['control.tar.gz', fs.readFileSync(ctlTar)], ['data.tar.gz', fs.readFileSync(dataTar)]], mtime);

  // ---- .tar.gz ----
  const top = `bonedoc-server-${v.semver}-linux-x64`;
  const tgz = path.join(release, `${top}.tar.gz`);
  common.rmrf(tgz);
  mtree.pack(tgz, [
    { path: top, type: 'dir', mode: 0o755 },
    { path: `${top}/install.sh`, type: 'file', mode: 0o755, src: scripts['install.sh'] },
    { path: `${top}/uninstall.sh`, type: 'file', mode: 0o755, src: scripts['uninstall.sh'] },
    { path: `${top}/postinst`, type: 'file', mode: 0o755, src: scripts.postinst },
    { path: `${top}/bonedoc.service`, type: 'file', mode: 0o644, src: serviceF },
    { path: `${top}/bonedoc.env`, type: 'file', mode: 0o644, src: envF },
    { path: `${top}/README.txt`, type: 'file', mode: 0o644, src: write('README.txt', readme(v, url)) },
    ...appEntries(`${top}/bonedoc`),
  ], { format: 'gnutar', gzip: true, mtime });

  common.rmrf(work);
  return [deb, tgz];
}

module.exports = { build, serviceText, envText, writeAr };
if (require.main === module) {
  build().then((files) => { for (const f of files) console.log(`${f}  ${fs.statSync(f).size} bytes  sha256=${common.sha256(f)}`); }).catch((e) => { console.error(e.message); process.exit(1); });
}
