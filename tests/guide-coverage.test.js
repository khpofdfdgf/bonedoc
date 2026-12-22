// Đợt 9b, nhóm HD-D: bài hướng dẫn phủ hết menu phần mềm nhân viên, app /m, cổng /platform và app người bệnh.
// Đọc docs/guide thật (platform/modules/guide/lib.js). Menu lấy từ sổ menu của máy chủ (cách scripts/gen-permissions-doc.js),
// app /m lấy từ khóa `key:` của web/src/staff/apps.js. Thiếu bài nào, lỗi liệt kê đủ mã còn thiếu.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const KEEP = { CLINIC_KEY: process.env.CLINIC_KEY, ADMIN_PASSWORD: process.env.ADMIN_PASSWORD };
process.env.CLINIC_KEY = 'a'.repeat(64);
process.env.ADMIN_PASSWORD = 'Admin12345!';
const { createApp } = require('../core/app');
const { create } = require('../platform/modules/guide/lib');

const restore = () => { for (const [k, v] of Object.entries(KEEP)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } };

let MENUS = null;
function menuKeys() {
  if (MENUS) return MENUS;
  const dir = fs.mkdtempSync(path.join(process.env.KIROCREW_SCRATCH || os.tmpdir(), 'guide-cov-'));
  try {
    const app = createApp({ dbFile: path.join(dir, 'cov.db'), log: () => {} });   // không listen: không mở cổng
    MENUS = app.menus.map((m) => m.key);
    return MENUS;
  } finally { try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* Windows: tệp CSDL còn mở tới khi tiến trình thoát */ } }
}

// Khóa app trong APPS: dòng `  { key: 'tt', label: ...` (bỏ ME và các tab, tab có `key: 'tt_checkin'` nằm sau `tabs:`).
function mobileApps() {
  const src = fs.readFileSync(path.join(ROOT, 'web', 'src', 'staff', 'apps.js'), 'utf8');
  return [...src.matchAll(/^\s*\{\s*key:\s*'([a-z0-9]+)',\s*label:/gm)].map((m) => m[1]);
}

test('mọi menu, app /m, /platform và app người bệnh có ít nhất một bài hướng dẫn', () => {
  const menus = menuKeys(), apps = mobileApps();
  restore();
  assert.ok(menus.length > 20, 'đọc được sổ menu của máy chủ');
  assert.ok(apps.length >= 8, 'đọc được danh sách app /m: ' + apps.join(','));
  const pages = create({ dir: path.join(ROOT, 'docs', 'guide') }).pages();
  assert.ok(pages.length > 0, 'docs/guide có bài');
  const haveMenu = new Set(pages.flatMap((p) => p.menus)), haveApp = new Set(pages.flatMap((p) => p.apps));
  const missMenus = menus.filter((k) => !haveMenu.has(k));
  const missApps = apps.filter((k) => !haveApp.has('m:' + k)).map((k) => 'm:' + k);
  const missScreens = ['platform', 'patient'].filter((k) => !haveApp.has(k));
  const msg = [];
  if (missMenus.length) msg.push(`Menu chưa có bài (${missMenus.length}): ${missMenus.join(', ')}`);
  if (missApps.length) msg.push(`App /m chưa có bài (${missApps.length}): ${missApps.join(', ')}`);
  if (missScreens.length) msg.push(`Cổng chưa có bài: ${missScreens.join(', ')}`);
  assert.strictEqual(msg.length, 0, '\n' + msg.join('\n'));
});

test('menu và app ghi trong bài đều tồn tại (không gõ sai mã)', () => {
  const menus = new Set(menuKeys()), apps = new Set(mobileApps().map((k) => 'm:' + k).concat(['platform', 'patient']));
  restore();
  const pages = create({ dir: path.join(ROOT, 'docs', 'guide') }).pages();
  const bad = [];
  for (const p of pages) {
    for (const m of p.menus) if (!menus.has(m)) bad.push(`${p.group}/${p.slug}: menu "${m}"`);
    for (const a of p.apps) if (!apps.has(a)) bad.push(`${p.group}/${p.slug}: app "${a}"`);
  }
  assert.deepStrictEqual(bad, []);
});
