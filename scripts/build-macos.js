// Dựng app khách macOS: release/Bonedoc-<ver>-macOS.dmg (ảnh ISO 9660 + Rock Ridge đặt đuôi .dmg) và release/Bonedoc-<ver>-macOS.zip.
//   node scripts/build-macos.js [--url https://phongkham.vn]
// Không cần máy Mac: tar.exe (bsdtar) dựng ISO từ danh sách mtree để đặt quyền chạy 0755 và lối tắt Applications. Xem docs/packaging/macos.md.
const fs = require('node:fs');
const path = require('node:path');
const common = require('./pkg/common');
const mtree = require('../packaging/unix/mtree');
const { render } = require('./gen-app-icons');

const SRC = path.join(common.ROOT, 'packaging', 'macos');
const ICNS = [['icp4', 16], ['icp5', 32], ['icp6', 64], ['ic07', 128], ['ic08', 256], ['ic09', 512], ['ic10', 1024], ['ic11', 32], ['ic12', 64], ['ic13', 256], ['ic14', 512]];

// .icns = 'icns' + tổng độ dài (4 byte, big-endian) + các mục [loại 4 chữ][độ dài mục][ảnh PNG]
function buildIcns() {
  const cache = new Map();
  const parts = ICNS.map(([type, size]) => {
    if (!cache.has(size)) cache.set(size, render(size, { maskable: false }));
    const png = cache.get(size), h = Buffer.alloc(8);
    h.write(type, 0, 'ascii'); h.writeUInt32BE(png.length + 8, 4);
    return Buffer.concat([h, png]);
  });
  const body = Buffer.concat(parts), head = Buffer.alloc(8);
  head.write('icns', 0, 'ascii'); head.writeUInt32BE(body.length + 8, 4);
  return Buffer.concat([head, body]);
}

function readme(v, url) {
  return [
    `Bonedoc ${v.semver} cho macOS`,
    '',
    'CÀI ĐẶT',
    '1. Kéo biểu tượng Bonedoc vào thư mục Applications (Ứng dụng) bên cạnh.',
    '2. Mở Bonedoc lần đầu: macOS sẽ chặn vì app chưa được Apple công chứng (bản này chưa có chứng thư nhà phát triển).',
    '   Vào Cài đặt hệ thống > Quyền riêng tư & Bảo mật, kéo xuống mục Bảo mật, bấm "Vẫn mở" cạnh dòng nói về Bonedoc, rồi nhập mật khẩu máy.',
    '   (macOS cũ hơn 13: bấm chuột phải vào Bonedoc > Mở > Mở.)',
    '   Nếu vẫn bị chặn, mở Terminal và chạy: xattr -dr com.apple.quarantine /Applications/Bonedoc.app',
    '3. Lần đầu app hỏi địa chỉ máy chủ của phòng khám' + (url ? ` (đã điền sẵn ${url})` : ' (ví dụ https://phongkham.vn)') + '. Hỏi lại: mở Terminal, chạy /Applications/Bonedoc.app/Contents/MacOS/Bonedoc --cai-dat',
    '',
    'App mở máy chủ bằng Google Chrome, Microsoft Edge hoặc Brave ở chế độ cửa sổ riêng; máy không có thì dùng trình duyệt mặc định.',
    'GỠ: kéo Bonedoc.app ra Thùng rác. Địa chỉ đã lưu nằm ở ~/Library/Application Support/Bonedoc (xóa nếu muốn).',
    ''].join('\n');
}

async function build({ url, version, release, argv } = {}) {
  argv = argv || process.argv.slice(2);
  const v = version || common.version();
  url = url === undefined ? common.appUrl(argv) : url;
  release = release || common.releaseDir();
  const work = common.workDir('macos'), app = path.join(work, 'Bonedoc.app', 'Contents');
  fs.mkdirSync(path.join(app, 'MacOS'), { recursive: true }); fs.mkdirSync(path.join(app, 'Resources'), { recursive: true });
  fs.writeFileSync(path.join(app, 'Info.plist'), fs.readFileSync(path.join(SRC, 'Info.plist.in'), 'utf8').replace('@SEMVER@', v.semver).replace('@CODE@', String(v.code)));
  fs.writeFileSync(path.join(app, 'PkgInfo'), 'APPL????');
  fs.writeFileSync(path.join(app, 'MacOS', 'Bonedoc'), fs.readFileSync(path.join(SRC, 'Bonedoc.sh'), 'utf8').replace(/\r\n/g, '\n'));
  fs.writeFileSync(path.join(app, 'Resources', 'Bonedoc.icns'), buildIcns());
  if (url) fs.writeFileSync(path.join(app, 'Resources', 'default-url.txt'), url + '\n');
  fs.writeFileSync(path.join(work, 'Doc-truoc.txt'), readme(v, url));

  const mode = (rel, dir) => (dir || rel === 'Bonedoc.app/Contents/MacOS/Bonedoc' ? 0o755 : 0o644);
  const appEntries = mtree.walk(path.join(work, 'Bonedoc.app'), 'Bonedoc.app', mode);
  const readmeEntry = { path: 'Doc-truoc.txt', type: 'file', mode: 0o644, src: path.join(work, 'Doc-truoc.txt') };
  const mtime = Math.floor(Date.now() / 1000);
  const dmg = path.join(release, `Bonedoc-${v.semver}-macOS.dmg`), zip = path.join(release, `Bonedoc-${v.semver}-macOS.zip`);
  for (const f of [dmg, zip]) common.rmrf(f);
  mtree.pack(dmg, [...appEntries, { path: 'Applications', type: 'link', link: '/Applications' }, readmeEntry], { format: 'iso9660', options: 'volume-id=Bonedoc,rockridge=strict,joliet', mtime });
  mtree.pack(zip, [...appEntries, readmeEntry], { format: 'zip', mtime });
  common.rmrf(work);
  return [dmg, zip];
}

module.exports = { build, buildIcns };
if (require.main === module) {
  build().then((files) => { for (const f of files) console.log(`${f}  ${fs.statSync(f).size} bytes  sha256=${common.sha256(f)}`); }).catch((e) => { console.error(e.message); process.exit(1); });
}
