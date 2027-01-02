// Module màn hình code độc lập (/ide) — sandbox riêng cho từng phòng khám, giao diện kiểu VS Code.
// Bảo mật:
//  - Chỉ owner, admin, tech_admin (hoặc tài khoản được cấp riêng quyền ide.access) mới được truy cập.
//  - Mọi thao tác tệp bị khóa chặt trong <dataDir>/sandbox/ của đúng phòng khám (chặn .., đường dẫn tuyệt đối, symlink).
//  - Chạy lệnh qua bộ thông dịch ảo PowerShell/CMD/POSIX an toàn (modules/ide/shell.js) — KHÔNG bao giờ mở shell HĐH thật.
const fs = require('node:fs');
const path = require('node:path');
const { detectToolchain } = require('./firmware/builder');
const { createSandboxShell } = require('./ide/shell');
const { getKioskCodeLimits, kioskCodeLimitError } = require('../core/kiosk-limits');

const PERM = ['perm:ide.access'];
const MAX_FILE_BYTES = 1024 * 1024; // 1 MB mặc định / tệp văn bản (theo gói cước)
const MAX_BODY_BYTES = 24e6; // ~16 MB JSON cho phép lưu tệp mã nguồn lớn theo gói
const MAX_TOTAL_BYTES = 20 * 1024 * 1024; // 20 MB / sandbox phòng khám
const MAX_FILES = 500;
const MAX_DEPTH = 10;
const CMD_TIMEOUT_MS = 15000;

const IGNORED_DIRS = new Set(['.pio', 'node_modules', '.git']);
const TEXT_EXTS = new Set([
  '.js', '.mjs', '.cjs', '.jsx', '.ts', '.tsx', '.py', '.json', '.md', '.txt',
  '.h', '.hpp', '.c', '.cpp', '.cc', '.ino', '.ini', '.cfg', '.conf',
  '.css', '.html', '.htm', '.xml', '.svg', '.yml', '.yaml', '.csv', '.sql', '.log',
]);
const ALLOWED_NAME_RE = /^[^<>:"|?*\x00-\x1f]+$/;
const RESERVED_WIN_RE = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i;

const STARTER_FILES = {
  'README.md': `# BoneDoc Clinic Sandbox

Không gian lập trình độc lập và cô lập riêng cho phòng khám của bạn.

## Lệnh an toàn được hỗ trợ trong Terminal
- \`ls\` hoặc \`ls <thư-mục>\` — Liệt kê tệp trong sandbox
- \`node --test\` hoặc \`node --test tests/sample.test.js\` — Chạy kiểm thử trong sandbox
- \`node --check scripts/hello.js\` — Kiểm tra cú pháp JavaScript
- \`node scripts/hello.js\` — Chạy tệp JS (khóa quyền đọc/ghi ngoài sandbox)
- \`pio run\` hoặc \`pio run <thư-mục>\` — Biên dịch PlatformIO (không cho phép extra_scripts)
- \`help\` — Xem danh sách lệnh

## Bảo mật
- Mọi tệp nằm hoàn toàn trong sandbox riêng của phòng khám.
- Không thể truy cập tệp ngoài sandbox, cơ sở dữ liệu hay biến môi trường bí mật.
- Mọi lệnh shell nguy hiểm (\`rm\`, \`powershell\`, \`cmd\`, \`curl\`, \`&&\`, \`|\`...) đều bị chặn và ghi nhật ký.
`,
  'scripts/hello.js': `// Thử chạy: node scripts/hello.js hoặc node --check scripts/hello.js
console.log('Xin chào từ BoneDoc Sandbox!');
console.log('Thời gian:', new Date().toISOString());
`,
  'tests/sample.test.js': `// Thử chạy: node --test tests/sample.test.js
const test = require('node:test');
const assert = require('node:assert');

test('kiểm tra logic cơ bản trong sandbox', () => {
  const rooms = ['KB1', 'KB2', 'KB3'];
  assert.equal(rooms.length, 3);
  assert.ok(rooms.includes('KB1'));
});
`,
  'kiosk/config.h': `// Mẫu cấu hình Kiosk (chỉnh sửa trực tiếp hoặc dùng Kiosk Studio trong /quan-ly#adm_firmware)
#pragma once

#define KIOSK_DEVICE_NAME "KIOSK-01"
#define KIOSK_SERVER_URL  "http://192.168.1.100:3000"
#define WIFI_SSID         "TenWiFi"
#define WIFI_PASSWORD     "MatKhauWiFi"
#define KIOSK_TOKEN       ""
`,
};

function sanitizeRelPath(raw, { allowEmpty = false } = {}) {
  if (raw == null) return allowEmpty ? '' : null;
  let s = String(raw).trim().replace(/\\/g, '/');
  if (s.includes('\0')) return null;
  if (s.startsWith('/')) return null;
  s = s.replace(/\/+$/, '');
  if (!s) return allowEmpty ? '' : null;
  if (/^[A-Za-z]:/.test(s)) return null;
  const parts = s.split('/');
  if (parts.length > MAX_DEPTH) return null;
  for (const part of parts) {
    if (!part || part === '.' || part === '..') return null;
    if (!ALLOWED_NAME_RE.test(part)) return null;
    if (RESERVED_WIN_RE.test(part)) return null;
    if (part.endsWith('.') || part.endsWith(' ')) return null;
    if (IGNORED_DIRS.has(part)) return null;
  }
  return parts.join('/');
}

function resolveInsideSandbox(rootReal, relPath, { mustExist = false } = {}) {
  if (!relPath) return rootReal;
  const target = path.resolve(rootReal, ...relPath.split('/'));
  if (!target.startsWith(rootReal + path.sep)) return null;

  // Kiểm tra từng cấp thư mục có phải symlink không
  let cur = rootReal;
  const parts = relPath.split('/');
  for (let i = 0; i < parts.length; i++) {
    cur = path.join(cur, parts[i]);
    try {
      const st = fs.lstatSync(cur);
      if (st.isSymbolicLink()) return null;
    } catch {
      if (mustExist) return null;
      // Kiểm tra thư mục cha cuối cùng tồn tại và nằm trong sandbox
      break;
    }
  }

  if (fs.existsSync(target)) {
    try {
      const real = fs.realpathSync(target);
      if (real !== rootReal && !real.startsWith(rootReal + path.sep)) return null;
    } catch {
      return null;
    }
  } else if (mustExist) {
    return null;
  }
  return target;
}

function isTextFile(relPath) {
  const ext = path.extname(relPath).toLowerCase();
  if (TEXT_EXTS.has(ext)) return true;
  const base = path.basename(relPath).toLowerCase();
  return base === 'readme' || base === 'license' || base === 'makefile' || base === '.env.example';
}

function measureSandbox(rootDir) {
  let fileCount = 0;
  let totalBytes = 0;
  const walk = (dir, depth) => {
    if (depth > MAX_DEPTH) return;
    let ents = [];
    try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const ent of ents) {
      if (IGNORED_DIRS.has(ent.name)) continue;
      const full = path.join(dir, ent.name);
      try {
        const st = fs.lstatSync(full);
        if (st.isSymbolicLink()) continue;
        if (st.isDirectory()) walk(full, depth + 1);
        else if (st.isFile()) { fileCount++; totalBytes += st.size; }
      } catch { /* bỏ qua */ }
    }
  };
  walk(rootDir, 0);
  return { fileCount, totalBytes };
}

function buildTree(rootDir, relBase = '', depth = 0) {
  if (depth > MAX_DEPTH) return [];
  let ents = [];
  try { ents = fs.readdirSync(relBase ? path.join(rootDir, ...relBase.split('/')) : rootDir, { withFileTypes: true }); } catch { return []; }
  const out = [];
  for (const ent of ents) {
    if (IGNORED_DIRS.has(ent.name)) continue;
    const rel = relBase ? `${relBase}/${ent.name}` : ent.name;
    const full = path.join(rootDir, ...rel.split('/'));
    try {
      const st = fs.lstatSync(full);
      if (st.isSymbolicLink()) continue;
      if (st.isDirectory()) {
        out.push({ name: ent.name, path: rel, type: 'folder', children: buildTree(rootDir, rel, depth + 1) });
      } else if (st.isFile()) {
        out.push({ name: ent.name, path: rel, type: 'file', size: st.size, mtime: st.mtime.toISOString(), editable: isTextFile(rel) && st.size <= MAX_FILE_BYTES });
      }
    } catch { /* bỏ qua */ }
  }
  out.sort((a, b) => (a.type === b.type ? a.name.localeCompare(b.name) : a.type === 'folder' ? -1 : 1));
  return out;
}

function listFlat(dir, relBase = '', depth = 0) {
  if (depth > MAX_DEPTH) return [];
  let ents = [];
  try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return []; }
  const out = [];
  for (const ent of ents) {
    if (IGNORED_DIRS.has(ent.name)) continue;
    const rel = relBase ? `${relBase}/${ent.name}` : ent.name;
    const full = path.join(dir, ent.name);
    try {
      const st = fs.lstatSync(full);
      if (st.isSymbolicLink()) continue;
      if (st.isDirectory()) out.push(`${rel}/`);
      else if (st.isFile()) out.push(`${rel} (${st.size} B)`);
    } catch { /* bỏ qua */ }
  }
  return out.sort();
}

function searchFiles(rootDir, query, limit = 80) {
  const needle = String(query || '').trim().toLowerCase();
  if (!needle) return [];
  const results = [];
  const walk = (dir, relBase, depth) => {
    if (depth > MAX_DEPTH || results.length >= limit) return;
    let ents = [];
    try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const ent of ents) {
      if (results.length >= limit) return;
      if (IGNORED_DIRS.has(ent.name)) continue;
      const rel = relBase ? `${relBase}/${ent.name}` : ent.name;
      const full = path.join(dir, ent.name);
      try {
        const st = fs.lstatSync(full);
        if (st.isSymbolicLink()) continue;
        if (st.isDirectory()) walk(full, rel, depth + 1);
        else if (st.isFile() && isTextFile(rel) && st.size <= MAX_FILE_BYTES) {
          const text = fs.readFileSync(full, 'utf8');
          const lines = text.split('\n');
          for (let i = 0; i < lines.length && results.length < limit; i++) {
            if (lines[i].toLowerCase().includes(needle)) {
              results.push({ path: rel, line: i + 1, text: lines[i].trim().slice(0, 180) });
            }
          }
        }
      } catch { /* bỏ qua */ }
    }
  };
  walk(rootDir, '', 0);
  return results;
}

function checkSafePlatformioIni(iniPath) {
  if (!fs.existsSync(iniPath)) return { ok: false, reason: 'Không tìm thấy platformio.ini trong thư mục này' };
  const text = fs.readFileSync(iniPath, 'utf8');
  if (/^\s*(extra_scripts|custom_.*|upload_command|build_src_filter\s*=.*\.\.)/im.test(text)) {
    return { ok: false, reason: 'platformio.ini chứa chỉ thị không an toàn (extra_scripts / upload_command / custom_*)' };
  }
  if (/(\.\.[/\\]|file:\/\/|symlink:\/\/)/i.test(text)) {
    return { ok: false, reason: 'platformio.ini không được tham chiếu đường dẫn ra ngoài sandbox' };
  }
  return { ok: true };
}

module.exports = {
  name: 'ide',

  menu: [
    { key: 'ide_link', label: 'VS Code Sandbox (/ide)', roles: PERM, icon: 'edit', group: 'admin', order: 15 },
  ],

  permissions: {
    'ide.access': {
      label: 'Truy cập màn hình code độc lập (/ide), sửa tệp & chạy lệnh test an toàn trong sandbox phòng khám',
      roles: ['owner', 'admin', 'tech_admin'],
    },
  },

  routes(r, ctx) {
    const { db, fail } = ctx;
    const runningByTenant = new Map();
    const stateByUser = new Map();
    const shell = createSandboxShell({
      sanitizeRelPath, resolveInsideSandbox, isTextFile, measureSandbox,
      listFlat, searchFiles, checkSafePlatformioIni,
      MAX_FILE_BYTES, MAX_TOTAL_BYTES, MAX_FILES, MAX_DEPTH, IGNORED_DIRS,
    });
    const getState = (q) => {
      const k = `${q.tenant?.code || 'LOCAL'}:${q.user.id}`;
      if (!stateByUser.has(k)) stateByUser.set(k, { cwd: '' });
      return stateByUser.get(k);
    };

    const ensureSandbox = () => {
      const f = db.all('PRAGMA database_list').find((x) => x.name === 'main')?.file;
      if (!f) fail(400, 'CSDL tạm trong bộ nhớ, không tạo sandbox được');
      const dir = path.join(path.dirname(f), 'sandbox');
      const firstTime = !fs.existsSync(dir);
      fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
      const real = fs.realpathSync(dir);
      if (firstTime) {
        for (const [rel, content] of Object.entries(STARTER_FILES)) {
          const full = path.join(real, ...rel.split('/'));
          fs.mkdirSync(path.dirname(full), { recursive: true, mode: 0o700 });
          fs.writeFileSync(full, content, 'utf8');
        }
      }
      return real;
    };

    r.get('/api/ide/info', PERM, (q) => {
      const root = ensureSandbox();
      const stats = measureSandbox(root);
      const tc = detectToolchain();
      const kioskLim = getKioskCodeLimits(q.tenant);
      return {
        clinic_code: q.tenant?.code || 'LOCAL',
        clinic_name: q.tenant?.name || 'Phòng khám',
        user: {
          id: q.user.id,
          username: q.user.username,
          full_name: q.user.full_name,
          roles: q.user.roles,
        },
        limits: {
          max_file_bytes: kioskLim.bytes,
          max_kiosk_code_kb: kioskLim.kb,
          max_total_bytes: MAX_TOTAL_BYTES,
          max_files: MAX_FILES,
          cmd_timeout_ms: CMD_TIMEOUT_MS,
        },
        stats: {
          file_count: stats.fileCount,
          total_bytes: stats.totalBytes,
        },
        toolchain: tc,
        allowed_commands: [
          { cmd: 'cd / Set-Location · pwd / Get-Location · cls / clear', desc: 'Điều hướng bên trong sandbox' },
          { cmd: 'ls / dir / Get-ChildItem · tree · find · Test-Path', desc: 'Liệt kê & kiểm tra tệp' },
          { cmd: 'cat / type / Get-Content · head / tail · wc · sort · uniq', desc: 'Đọc & xử lý văn bản (có pipe |)' },
          { cmd: 'mkdir / md / New-Item · Set-Content / Add-Content · cp / copy · mv / move / ren · rm / del / Remove-Item', desc: 'Quản lý tệp & thư mục (chỉ trong sandbox)' },
          { cmd: 'grep / findstr / Select-String', desc: 'Tìm nội dung trong tệp hoặc đầu ra pipe' },
          { cmd: 'ipconfig / Get-NetIPAddress · nslookup · ping · curl / iwr (GET/HEAD)', desc: 'Mạng cô lập (chỉ đọc, chặn metadata/SSRF, max 64 KB)' },
          { cmd: 'systeminfo / Get-ComputerInfo · ps / tasklist · env · hostname · uptime', desc: 'Quản trị chỉ đọc (không lộ bí mật, không sửa HĐH)' },
          { cmd: 'node --test · node --check · node <file.js> · python <file.py> · pio run · git status/diff/log', desc: 'Chạy test, kiểm tra & biên dịch an toàn' },
          { cmd: ';  &&  ||  |  >  >>', desc: 'Chuỗi lệnh, pipe & ghi tệp (khóa trong sandbox)' },
        ],
      };
    });

    r.get('/api/ide/tree', PERM, () => {
      const root = ensureSandbox();
      const stats = measureSandbox(root);
      return { tree: buildTree(root), stats: { file_count: stats.fileCount, total_bytes: stats.totalBytes } };
    });

    r.get('/api/ide/search', PERM, (q) => {
      const root = ensureSandbox();
      const query = String(q.query.q || '').trim();
      if (query.length < 1 || query.length > 100) return { results: [] };
      return { results: searchFiles(root, query) };
    });

    r.get('/api/ide/file', PERM, (q) => {
      const root = ensureSandbox();
      const rel = sanitizeRelPath(q.query.path);
      if (!rel) fail(400, 'Đường dẫn tệp không hợp lệ');
      const full = resolveInsideSandbox(root, rel, { mustExist: true });
      if (!full) fail(404, 'Không tìm thấy tệp trong sandbox');
      const st = fs.lstatSync(full);
      if (!st.isFile()) fail(400, 'Đường dẫn này là thư mục, không phải tệp');
      const kioskLim = getKioskCodeLimits(q.tenant);
      if (st.size > kioskLim.bytes) fail(413, kioskCodeLimitError('Tệp mã nguồn', st.size, kioskLim));
      if (!isTextFile(rel)) fail(400, 'Chỉ hỗ trợ mở và chỉnh sửa tệp văn bản/mã nguồn');
      const content = fs.readFileSync(full, 'utf8');
      return { path: rel, content, size: st.size, mtime: st.mtime.toISOString() };
    });

    r.post('/api/ide/file', PERM, (q) => {
      const root = ensureSandbox();
      const rel = sanitizeRelPath(q.body.path);
      const type = q.body.type === 'folder' ? 'folder' : 'file';
      if (!rel) fail(400, 'Tên hoặc đường dẫn không hợp lệ (không dùng .., ký tự đặc biệt, .git, node_modules)');
      const full = resolveInsideSandbox(root, rel, { mustExist: false });
      if (!full) fail(400, 'Đường dẫn nằm ngoài sandbox');
      if (fs.existsSync(full)) fail(409, 'Tệp hoặc thư mục đã tồn tại');

      const stats = measureSandbox(root);
      if (type === 'folder') {
        fs.mkdirSync(full, { recursive: true, mode: 0o700 });
        q.audit('ide_mkdir', 'sandbox', rel);
        return { ok: true, path: rel, type: 'folder' };
      }

      if (stats.fileCount >= MAX_FILES) fail(400, `Đã đạt giới hạn ${MAX_FILES} tệp trong sandbox`);
      if (!isTextFile(rel)) fail(400, 'Phần mở rộng tệp không nằm trong danh sách mã nguồn được phép tạo');
      const content = String(q.body.content ?? '');
      const buf = Buffer.from(content, 'utf8');
      const kioskLim = getKioskCodeLimits(q.tenant);
      if (buf.length > kioskLim.bytes) fail(413, kioskCodeLimitError('Tệp mã nguồn', buf.length, kioskLim));
      if (stats.totalBytes + buf.length > Math.max(MAX_TOTAL_BYTES, kioskLim.bytes)) fail(413, 'Sandbox đã vượt giới hạn dung lượng (20 MB)');

      fs.mkdirSync(path.dirname(full), { recursive: true, mode: 0o700 });
      fs.writeFileSync(full, buf, 'utf8');
      q.audit('ide_create', 'sandbox', rel, { size: buf.length });
      return { ok: true, path: rel, type: 'file', size: buf.length };
    }, { maxBody: MAX_BODY_BYTES });

    r.put('/api/ide/file', PERM, (q) => {
      const root = ensureSandbox();
      const rel = sanitizeRelPath(q.body.path);
      if (!rel) fail(400, 'Đường dẫn tệp không hợp lệ');
      const full = resolveInsideSandbox(root, rel, { mustExist: true });
      if (!full) fail(404, 'Không tìm thấy tệp trong sandbox');
      const st = fs.lstatSync(full);
      if (!st.isFile()) fail(400, 'Không thể ghi vào thư mục');
      if (!isTextFile(rel)) fail(400, 'Không hỗ trợ ghi tệp nhị phân');

      const content = String(q.body.content ?? '');
      const buf = Buffer.from(content, 'utf8');
      const kioskLim = getKioskCodeLimits(q.tenant);
      if (buf.length > kioskLim.bytes) fail(413, kioskCodeLimitError('Tệp mã nguồn', buf.length, kioskLim));
      const stats = measureSandbox(root);
      if (stats.totalBytes - st.size + buf.length > Math.max(MAX_TOTAL_BYTES, kioskLim.bytes)) fail(413, 'Sandbox đã vượt giới hạn dung lượng (20 MB)');

      fs.writeFileSync(full, buf, 'utf8');
      q.audit('ide_save', 'sandbox', rel, { size: buf.length });
      return { ok: true, path: rel, size: buf.length, mtime: new Date().toISOString() };
    }, { maxBody: MAX_BODY_BYTES });

    r.post('/api/ide/rename', PERM, (q) => {
      const root = ensureSandbox();
      const fromRel = sanitizeRelPath(q.body.from);
      const toRel = sanitizeRelPath(q.body.to);
      if (!fromRel || !toRel) fail(400, 'Đường dẫn cũ hoặc mới không hợp lệ');
      if (fromRel === toRel) return { ok: true, path: toRel };
      const fromFull = resolveInsideSandbox(root, fromRel, { mustExist: true });
      const toFull = resolveInsideSandbox(root, toRel, { mustExist: false });
      if (!fromFull) fail(404, 'Không tìm thấy tệp/thư mục gốc');
      if (!toFull) fail(400, 'Đường dẫn đích nằm ngoài sandbox');
      if (fs.existsSync(toFull)) fail(409, 'Tên đích đã tồn tại');
      if (toFull.startsWith(fromFull + path.sep)) fail(400, 'Không thể di chuyển thư mục vào chính nó');
      if (fs.lstatSync(fromFull).isFile() && !isTextFile(toRel)) fail(400, 'Phần mở rộng tệp mới không được phép');

      fs.mkdirSync(path.dirname(toFull), { recursive: true, mode: 0o700 });
      fs.renameSync(fromFull, toFull);
      q.audit('ide_rename', 'sandbox', `${fromRel} -> ${toRel}`);
      return { ok: true, path: toRel };
    });

    r.del('/api/ide/file', PERM, (q) => {
      const root = ensureSandbox();
      const rel = sanitizeRelPath(q.query.path);
      if (!rel) fail(400, 'Đường dẫn không hợp lệ');
      const full = resolveInsideSandbox(root, rel, { mustExist: true });
      if (!full || full === root) fail(404, 'Không tìm thấy tệp/thư mục cần xóa');
      fs.rmSync(full, { recursive: true, force: false });
      q.audit('ide_delete', 'sandbox', rel);
      return { ok: true, path: rel };
    });

    r.post('/api/ide/run', PERM, async (q) => {
      const root = ensureSandbox();
      const rawCmd = String(q.body.command || '').trim();
      if (!rawCmd) fail(400, 'Hãy nhập lệnh cần chạy');
      if (rawCmd.length > 600) fail(400, 'Lệnh quá dài (tối đa 600 ký tự)');
      const state = getState(q);
      const lockKey = q.tenant?.code || root;
      return shell.execute(rawCmd, { root, state, q, audit: q.audit, lockKey, runningByTenant });
    });

    // ===== Biên dịch ESP (.bin) trực tiếp từ tệp trong Sandbox & tự động đẩy vào Thư viện Firmware =====
    const findEspSource = (dir) => {
      const pickFirst = (candidates) => {
        for (const rel of candidates) {
          const full = path.join(dir, ...rel.split('/'));
          if (fs.existsSync(full) && fs.lstatSync(full).isFile()) {
            return { rel, content: fs.readFileSync(full, 'utf8') };
          }
        }
        return null;
      };
      const mainFile = pickFirst(['bonedoc_kiosk.ino', 'src/main.cpp', 'main.cpp', 'main.ino', 'src/main.ino', 'bonedoc_kiosk.cpp']);
      const configFile = pickFirst(['config.h', 'src/config.h', 'include/config.h']);
      const iniFile = pickFirst(['platformio.ini']);
      return { mainFile, configFile, iniFile };
    };

    r.get('/api/ide/build-esp/status', PERM, () => {
      const fw = ctx.services.firmware;
      if (!fw) return { toolchain: detectToolchain(), job: null, available: false };
      return { ...fw.getBuildStatus(), available: true };
    });

    r.post('/api/ide/build-esp/cancel', PERM, () => {
      const fw = ctx.services.firmware;
      if (!fw) fail(503, 'Module firmware chưa sẵn sàng');
      return fw.cancelBuild();
    });

    r.get('/api/ide/build-esp/download/:id', PERM, (q) => {
      const fw = ctx.services.firmware;
      if (!fw) fail(503, 'Module firmware chưa sẵn sàng');
      const { row, buf } = fw.getDownload(q.params.id);
      q.audit('firmware_download', 'firmware', row.id, { via: 'ide', filename: row.filename });
      return q.file(buf, 'application/octet-stream', row.filename);
    });

    r.post('/api/ide/build-esp', PERM, (q) => {
      const fw = ctx.services.firmware;
      if (!fw) fail(503, 'Module firmware chưa sẵn sàng');
      const root = ensureSandbox();
      const rawDir = String(q.body.project_dir || '').trim();
      const relDir = rawDir ? sanitizeRelPath(rawDir, { allowEmpty: true }) : '';
      if (rawDir && rawDir !== '.' && rawDir !== '/' && relDir === null) {
        fail(400, 'Thư mục dự án không hợp lệ hoặc vượt ngoài sandbox');
      }
      const projDir = resolveInsideSandbox(root, relDir || '', { mustExist: true });
      if (!projDir || !fs.lstatSync(projDir).isDirectory()) {
        fail(404, 'Không tìm thấy thư mục dự án ESP trong sandbox');
      }

      const { mainFile, configFile, iniFile } = findEspSource(projDir);
      if (!mainFile) {
        fail(400, `Không tìm thấy tệp mã nguồn chính (bonedoc_kiosk.ino / main.cpp / src/main.cpp) trong "${relDir || '/'}"`);
      }

      const name = String(q.body.name || '').trim() || `Sandbox ${relDir || 'Kiosk'}`;
      const version = String(q.body.version || '1.0.0').trim();
      const otaEnabled = !!q.body.ota_enabled;
      const srcNote = `Build từ /ide (${[relDir, mainFile.rel].filter(Boolean).join('/')}${configFile ? ` + ${configFile.rel}` : ''}${iniFile ? ` + ${iniFile.rel}` : ''})`;

      const res = fw.triggerBuild(q, {
        name,
        version,
        notes: srcNote,
        board_id: 'esp32s3_devkit',
        display_id: 'st7789_240x320',
        touch_id: 'none',
        ota_enabled: otaEnabled,
        requireConfigH: false,
        config_h: configFile?.content || '',
        main_cpp: mainFile.content,
        platformio_ini: iniFile?.content || '',
      });
      return {
        ...res,
        sources: {
          project_dir: relDir || '.',
          main: mainFile.rel,
          config: configFile?.rel || null,
          platformio_ini: iniFile?.rel || null,
        },
      };
    });
  },
};
