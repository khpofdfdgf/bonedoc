// Gốc / của nền tảng luôn là trang giới thiệu phần mềm (kể cả khi đã đăng nhập); phần mềm nhân viên ở /quan-ly.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

process.env.CLINIC_KEY = process.env.CLINIC_KEY || 'a'.repeat(64);
process.env.PLATFORM_ADMIN_PASSWORD = process.env.PLATFORM_ADMIN_PASSWORD || 'SysAdmin2026x';
const { createPlatform } = require('../core/platform');

const tmp = (p) => fs.mkdtempSync(path.join(process.env.KIROCREW_SCRATCH || os.tmpdir(), p));

test('gốc / là trang giới thiệu; /quan-ly là phần mềm nhân viên; /dang-nhap, /quan-ly/, /phan-mem chuyển đúng chỗ', async () => {
  const web = tmp('root-web-');
  fs.writeFileSync(path.join(web, 'site.html'), '<!doctype html><html><head><meta charset="utf-8">\n<!--SITE_HEAD-->\n</head><body><div id="root"></div></body></html>');
  fs.writeFileSync(path.join(web, 'index.html'), '<!doctype html><title>PHAN MEM NHAN VIEN</title><div id="root"></div>');
  const p = createPlatform({ dataDir: tmp('root-data-'), modulesDir: tmp('root-mods-'), webDir: web, log: () => {} });
  await new Promise((r) => p.server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${p.server.address().port}`;
  const get = (u, o = {}) => fetch(base + u, { redirect: 'manual', ...o });
  try {
    const home = await get('/');
    assert.equal(home.status, 200);
    const h = await home.text();
    assert.match(h, /<title>Bonedoc - Phần mềm quản lý phòng khám/);
    assert.match(h, new RegExp(`<link rel="canonical" href="${base}/">`));
    assert.ok(!h.includes('PHAN MEM NHAN VIEN'));
    // đã đăng nhập (có cookie phiên) vẫn là trang giới thiệu
    const logged = await get('/', { headers: { cookie: 'sid=PK001.abcdef' } });
    assert.ok(!(await logged.text()).includes('PHAN MEM NHAN VIEN'));
    const staff = await get('/quan-ly');
    assert.equal(staff.status, 200);
    assert.match(await staff.text(), /PHAN MEM NHAN VIEN/);
    assert.equal(staff.headers.get('x-robots-tag'), 'noindex, nofollow', 'phần mềm nhân viên không cho máy tìm kiếm lập chỉ mục');
    for (const [u, code, to] of [['/dang-nhap', 302, '/quan-ly'], ['/dang-nhap?clinic=PK001', 302, '/quan-ly?clinic=PK001'], ['/quan-ly/', 302, '/quan-ly'], ['/phan-mem', 301, '/'], ['/phan-mem/', 301, '/']]) {
      const r = await get(u);
      assert.equal(r.status, code, u); assert.equal(r.headers.get('location'), to, u);
    }
    assert.equal((await get('/phan-mem/bang-gia')).status, 200, 'trang con giữ nguyên địa chỉ');
    const rb = await (await get('/robots.txt')).text();
    assert.ok(rb.split('\n').includes('Allow: /$') && rb.split('\n').includes('Disallow: /'), rb);
  } finally {
    await new Promise((r) => { p.server.close(() => { p.close(); r(); }); p.server.closeAllConnections?.(); });
  }
});
