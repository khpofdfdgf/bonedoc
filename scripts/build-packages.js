#!/usr/bin/env node
// Dựng mọi bản cài cho thiết bị vào release/ (xem docs/PACKAGING.md):
//   node scripts/build-packages.js [--url https://phongkham.vn] [--only android,windows,macos,linux] [--dev]
// --url (hoặc PUBLIC_URL): địa chỉ máy chủ mặc định của app khách. Không có thì app Windows / macOS hỏi ở lần mở đầu,
// còn Android dựng bản THỬ (--dev, mở http://10.0.2.2:3000 trên máy ảo) vì app Android cần địa chỉ https cố định lúc dựng.
// Xong thì ghi release/SHA256SUMS.txt và release/README.txt. Một đích lỗi không chặn đích khác; mã thoát 1 nếu có đích lỗi.
const fs = require('node:fs');
const path = require('node:path');
const C = require('./pkg/common');

const TARGETS = ['windows', 'macos', 'linux', 'android'];

function readme(files, url, ver) {
  const has = (re) => files.filter((f) => re.test(path.basename(f))).map((f) => path.basename(f));
  const line = (label, names, how) => (names.length ? [`${label}:`, ...names.map((n) => `  - ${n}`), `  ${how}`, ''] : []);
  return [
    `Bonedoc ${ver.full}: bản cài cho thiết bị`,
    `Máy chủ mặc định của app: ${url || '(chưa đặt: app hỏi địa chỉ ở lần mở đầu)'}`,
    'Kiểm tệp tải về: so mã SHA-256 với SHA256SUMS.txt.',
    '',
    ...line('Android (điện thoại, máy tính bảng)', has(/\.apk$/i), 'Mở tệp .apk trên máy để cài (cho phép "Cài ứng dụng không rõ nguồn"). Tệp .aab chỉ để đưa lên Google Play.'),
    ...line('Windows (máy tính nhân viên)', has(/^Bonedoc-\d.*Windows-Setup\.exe$/i), 'Chạy tệp cài. SmartScreen cảnh báo vì chưa ký số: bấm "Thông tin thêm" > "Vẫn chạy". Giao diện nằm sẵn trong app (WebView2, có sẵn trên Windows 10/11).'),
    ...line('Windows (bản mang đi, không cài)', has(/Windows-Portable\.zip$/i), 'Giải nén vào một thư mục rồi chạy Bonedoc.exe.'),
    ...line('Windows (máy chủ của phòng khám)', has(/^Bonedoc-Server-.*\.exe$/i), 'Chạy bằng tài khoản quản trị. Sao lưu thư mục C:\\Bonedoc\\secrets ngay sau khi cài.'),
    ...line('macOS', has(/macOS\.(dmg|zip)$/i), 'Mở .dmg, kéo Bonedoc vào Applications. Lần đầu: Cài đặt hệ thống > Quyền riêng tư & Bảo mật > "Vẫn mở".'),
    ...line('Linux (máy chủ)', has(/\.(deb|tar\.gz)$/i), 'sudo apt install ./bonedoc-server_*.deb, rồi đặt proxy HTTPS (docs/VAN_HANH.md).'),
    'iPhone, iPad: chưa có bản cài (cần máy Mac + tài khoản Apple Developer). Mở Safari > Chia sẻ > Thêm vào MH chính.',
    'Chi tiết: docs/PACKAGING.md và docs/packaging/*.md trong mã nguồn.',
    '',
  ].join('\n');
}

async function main() {
  const argv = process.argv.slice(2);
  const only = (C.arg(argv, 'only') || TARGETS.join(',')).split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
  const bad = only.filter((t) => !TARGETS.includes(t));
  if (bad.length) throw new Error(`Đích không có: ${bad.join(', ')} (chọn trong ${TARGETS.join(', ')})`);
  const url = C.appUrl(['node', 'x', ...argv]), version = C.version(), release = C.releaseDir();
  console.log(`Bonedoc ${version.full} -> ${release}${url ? ` (máy chủ ${url})` : ' (chưa có --url)'}`);
  const done = [], failed = [];
  for (const t of TARGETS.filter((x) => only.includes(x))) {
    const args = t === 'android' && !url && !argv.includes('--dev') ? [...argv, '--dev'] : argv;
    if (args !== argv) console.log('Android: chưa có --url https://..., dựng bản THỬ (--dev).');
    const t0 = Date.now();
    try {
      const out = await require(`./build-${t}.js`).build({ url, version, release, argv: args });
      done.push({ t, out, s: ((Date.now() - t0) / 1000).toFixed(0) });
    } catch (e) { failed.push({ t, error: e.message }); console.error(`LỖI ${t}: ${e.message}`); }
  }
  // Mã băm cho MỌI tệp ở release/ (gồm bản dựng trước đó vẫn còn), sắp theo tên.
  const files = fs.readdirSync(release).filter((n) => !n.startsWith('.') && !['SHA256SUMS.txt', 'README.txt'].includes(n) && fs.statSync(path.join(release, n)).isFile()).sort();
  fs.writeFileSync(path.join(release, 'SHA256SUMS.txt'), files.map((n) => `${C.sha256(path.join(release, n))}  ${n}`).join('\n') + '\n');
  fs.writeFileSync(path.join(release, 'README.txt'), readme(files.map((n) => path.join(release, n)), url, version));
  console.log('\nKẾT QUẢ');
  for (const d of done) for (const f of d.out) console.log(`  ĐẠT  ${d.t.padEnd(8)} ${path.basename(f).padEnd(48)} ${(fs.statSync(f).size / 1048576).toFixed(1).padStart(6)} MB`);
  for (const f of failed) console.log(`  LỖI  ${f.t.padEnd(8)} ${f.error}`);
  console.log(`Mã băm: ${path.join(release, 'SHA256SUMS.txt')}`);
  if (failed.length) process.exitCode = 1;
}

main().catch((e) => { console.error('LỖI:', e.message); process.exit(1); });
