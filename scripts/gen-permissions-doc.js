#!/usr/bin/env node
// Sinh docs/phan-quyen.md từ khai báo route/menu trong code (không mở cổng, CSDL tạm).
// Chạy: node scripts/gen-permissions-doc.js   (chạy lại mỗi khi module đổi vai trò route/menu)
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

process.env.ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'Admin12345!';
process.env.CLINIC_KEY = process.env.CLINIC_KEY || 'a'.repeat(64);

const { createApp, ROLES, ROLE_SCOPE, ANY, PUBLIC } = require('../core/app');

const dir = fs.mkdtempSync(path.join(process.env.KIROCREW_SCRATCH || os.tmpdir(), 'perm-doc-'));
const app = createApp({ dbFile: path.join(dir, 'doc.db'), log: () => {} });   // server không listen: không mở cổng

const roleKeys = Object.keys(ROLES);
// 'perm:<key>' -> vai trò mặc định của quyền hạn đó (tài khoản có thể được cấp thêm/thu hồi riêng).
const rolesOf = (x) => x === ANY ? ['*'] : x === PUBLIC ? ['public'] : [].concat(x).flatMap(r => String(r).startsWith('perm:') ? (app.perms[r.slice(5)]?.roles || []) : [r]);
const permNote = (x) => Array.isArray(x) ? x.filter(r => String(r).startsWith('perm:')).map(r => '`' + r.slice(5) + '`').join(', ') : '';
const cell = (list, key) => (list.includes('*') || list.includes('public') || list.includes(key)) ? '[x]' : '';
const note = (list, raw) => list.includes('*') ? 'mọi người dùng đăng nhập' : list.includes('public') ? 'công khai (không cần đăng nhập)' : permNote(raw) ? 'quyền hạn ' + permNote(raw) : '';
const esc = (s) => String(s ?? '').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
const head = (first) => `| ${first.join(' | ')} | ${roleKeys.join(' | ')} | Ghi chú |\n|${'---|'.repeat(first.length + roleKeys.length + 1)}`;

const out = [];
out.push('# Phân quyền theo vai trò', '',
  'Tệp sinh tự động bởi `scripts/gen-permissions-doc.js` từ khai báo route và menu trong code. Không sửa tay; chạy lại script khi module đổi vai trò.', '',
  'Nguyên tắc: admin là quản trị hệ thống và không tự có quyền chuyên môn (bệnh án, kê đơn, thu tiền, phát thuốc, lương chi tiết). Người cần cả hai được gán thêm vai trò tương ứng.', '',
  '## Vai trò và phạm vi', '', '| Mã | Tên | Phạm vi |', '|---|---|---|');
for (const k of roleKeys) out.push(`| ${k} | ${esc(ROLES[k])} | ${esc(ROLE_SCOPE[k] || '')} |`);

out.push('', '## Quyền hạn riêng', '', 'Mỗi tài khoản có nhiều vai trò và nhiều quyền hạn. Quyền hạn mặc định theo vai trò bên dưới; admin cấp thêm hoặc thu hồi cho từng người (có thể đặt hạn) ở Quản trị > Người dùng, API `PUT /api/users/:id/permissions`. Admin không tự đổi quyền của chính mình.', '', '| Mã | Mô tả | Mô-đun | Mặc định cho vai trò |', '|---|---|---|---|');
for (const [k, p] of Object.entries(app.perms).sort()) out.push(`| \`${k}\` | ${esc(p.label)} | ${esc(p.module)} | ${p.roles.join(', ') || '(chỉ cấp riêng)'} |`);

out.push('', '## Ma trận menu x vai trò', '', head(['Menu', 'Mô-đun']));
for (const m of app.menus) {
  const rs = rolesOf(m.roles);
  out.push(`| ${esc(m.label)} (\`${m.key}\`) | ${esc(m.module)} | ${roleKeys.map(k => cell(rs, k)).join(' | ')} | ${note(rs, m.roles)} |`);
}

out.push('', '## Ma trận route x vai trò (theo tiền tố /api/<x>/)', '');
const groups = new Map();
for (const rt of app.routes) {
  const m = /^\/api\/([^/]+)/.exec(rt.path), g = m ? `/api/${m[1]}/` : rt.path;
  if (!groups.has(g)) groups.set(g, []);
  groups.get(g).push(rt);
}
for (const g of [...groups.keys()].sort()) {
  out.push(`### ${g}`, '', head(['Method', 'Đường dẫn']));
  for (const rt of groups.get(g).sort((a, b) => a.path.localeCompare(b.path) || a.method.localeCompare(b.method))) {
    const rs = rolesOf(rt.roles);
    out.push(`| ${rt.method} | \`${esc(rt.path)}\` | ${roleKeys.map(k => cell(rs, k)).join(' | ')} | ${note(rs, rt.roles)} |`);
  }
  out.push('');
}

const file = path.join(__dirname, '..', 'docs', 'phan-quyen.md');
fs.writeFileSync(file, out.join('\n') + '\n');
console.log(`Đã ghi ${file}: ${roleKeys.length} vai trò, ${app.menus.length} menu, ${app.routes.length} route, ${groups.size} nhóm.`);
try { app.db.close?.(); } catch { /* bỏ qua */ }
try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* bỏ qua */ }
process.exit(0);
