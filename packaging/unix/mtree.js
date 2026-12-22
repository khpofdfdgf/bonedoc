// Dựng tệp nén / ảnh đĩa có quyền, chủ sở hữu và liên kết kiểu Unix ngay trên Windows (NTFS không có các thứ này).
// Cách làm: viết danh sách mtree (đặt mode, uid, gid, uname, gname, liên kết), rồi nhờ tar.exe (bsdtar / libarchive) đọc `@danh-sách.mtree`.
//   entries: [{ path: 'opt/bonedoc/server.js', type: 'file'|'dir'|'link', mode: 0o644, src: <tệp thật>, link: <đích liên kết> }]
//   pack(outFile, entries, { format: 'gnutar'|'ustar'|'pax'|'zip'|'iso9660', gzip, options, mtime, owner })  (path '.' = thư mục gốc; mọi tên có tiền tố ./ vì mtree hiểu tên không có / là tương đối với thư mục trước đó)
// Dùng chung cho scripts/build-macos.js và scripts/build-linux.js.
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

// mtree ghi ký tự đặc biệt dạng \ooo (bát phân)
const esc = (s) => Buffer.from(s, 'utf8').reduce((o, b) => o + (b <= 0x20 || b >= 0x7f || b === 0x5c || b === 0x23 || b === 0x3d ? '\\' + b.toString(8).padStart(3, '0') : String.fromCharCode(b)), '');

// Duyệt thư mục thật, đặt quyền theo hàm modeFor(đường dẫn tương đối, là thư mục) -> số bát phân.
function walk(dir, prefix, modeFor, out = []) {
  for (const name of fs.readdirSync(dir).sort()) {
    const full = path.join(dir, name), rel = (prefix ? prefix + '/' : '') + name, st = fs.statSync(full);
    if (st.isDirectory()) { out.push({ path: rel, type: 'dir', mode: modeFor(rel, true) }); walk(full, rel, modeFor, out); }
    else if (st.isFile()) out.push({ path: rel, type: 'file', mode: modeFor(rel, false), src: full });
  }
  return out;
}

function toMtree(entries, { mtime = Math.floor(Date.now() / 1000), owner = { uid: 0, gid: 0, uname: 'root', gname: 'root' } } = {}) {
  const D = './';
  const lines = ['#mtree', `/set uid=${owner.uid} gid=${owner.gid} uname=${owner.uname} gname=${owner.gname} time=${mtime}.0`];
  const seen = new Set();
  const addDirs = (p) => { const parts = p.split('/'); parts.pop(); let cur = ''; for (const s of parts) { cur += (cur ? '/' : '') + s; if (!seen.has(cur)) { seen.add(cur); lines.push(`${D}${esc(cur)} type=dir mode=0755`); } } };
  for (const e of entries) {
    if (e.path === '.') { lines.push(`. type=dir mode=${(e.mode ?? 0o755).toString(8).padStart(4, '0')}`); continue; }
    if (e.type === 'dir') { if (seen.has(e.path)) continue; addDirs(e.path); seen.add(e.path); lines.push(`${D}${esc(e.path)} type=dir mode=${(e.mode ?? 0o755).toString(8).padStart(4, '0')}`); continue; }
    addDirs(e.path);
    if (e.type === 'link') lines.push(`${D}${esc(e.path)} type=link mode=0755 link=${esc(e.link)}`);
    else {
      if (!fs.existsSync(e.src)) throw new Error('Thiếu tệp nguồn: ' + e.src);
      lines.push(`${D}${esc(e.path)} type=file mode=${(e.mode ?? 0o644).toString(8).padStart(4, '0')} size=${fs.statSync(e.src).size} contents=${esc(path.resolve(e.src))}`);
    }
  }
  return lines.join('\n') + '\n';
}

function pack(outFile, entries, { format = 'gnutar', gzip = false, options = '', mtime, owner } = {}) {
  const spec = outFile + '.mtree';
  fs.writeFileSync(spec, toMtree(entries, { mtime, owner }));
  const args = ['-c', ...(gzip ? ['-z'] : []), '--format', format, ...(options ? ['--options', options] : []), '-f', outFile, '@' + spec];
  const r = spawnSync('tar', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  fs.rmSync(spec, { force: true });
  if (r.error) throw r.error;
  if (r.status !== 0) throw new Error(`tar lỗi (${r.status}): ${r.stderr || r.stdout}`);
  return outFile;
}

module.exports = { walk, toMtree, pack };
