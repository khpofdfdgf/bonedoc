// Mã bản giao diện (core/webbuild.js) và GET /api/platform/public/build: app Windows / Android so mã này với giao diện đóng sẵn.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

process.env.CLINIC_KEY = process.env.CLINIC_KEY || 'a'.repeat(64);
process.env.PLATFORM_ADMIN_PASSWORD = process.env.PLATFORM_ADMIN_PASSWORD || 'SysAdmin2026x';
const { buildId, list } = require('../core/webbuild');
const { createPlatform } = require('../core/platform');

const tmp = (p) => fs.mkdtempSync(path.join(process.env.KIROCREW_SCRATCH || os.tmpdir(), p));
function dist() {
  const d = tmp('wb-');
  fs.mkdirSync(path.join(d, 'assets'));
  fs.writeFileSync(path.join(d, 'index.html'), '<!doctype html><script src="/assets/a-1.js"></script>');
  fs.writeFileSync(path.join(d, 'assets', 'a-1.js'), 'x()');
  return d;
}

test('buildId: cùng nội dung = cùng mã ở hai thư mục; đổi một tệp thì đổi mã; bỏ qua bundle.json và tệp ẩn; chưa dựng = null', () => {
  const a = dist(), b = dist();
  const id = buildId(a, { maxAgeMs: 0 });
  assert.match(id, /^[0-9a-f]{16}$/);
  assert.equal(buildId(b, { maxAgeMs: 0 }), id);
  fs.writeFileSync(path.join(b, 'bundle.json'), '{"id":"khac"}');
  fs.writeFileSync(path.join(b, '.ghi-chu'), 'x');
  assert.equal(buildId(b, { maxAgeMs: 0 }), id, 'bundle.json của app và tệp ẩn không tính');
  assert.deepEqual(list(b), ['assets/a-1.js', 'index.html']);
  fs.writeFileSync(path.join(b, 'assets', 'a-1.js'), 'y()');
  assert.notEqual(buildId(b, { maxAgeMs: 0 }), id);
  assert.equal(buildId(tmp('wb-trong-'), { maxAgeMs: 0 }), null);
});

test('GET /api/platform/public/build: không cần đăng nhập, trả mã bản giao diện máy chủ đang phục vụ', async () => {
  const web = dist();
  const p = createPlatform({ dataDir: tmp('wb-data-'), modulesDir: tmp('wb-mods-'), webDir: web, log: () => {} });
  await new Promise((r) => p.server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${p.server.address().port}`;
  try {
    const r = await fetch(base + '/api/platform/public/build');
    assert.equal(r.status, 200);
    assert.deepEqual(await r.json(), { web: buildId(web, { maxAgeMs: 0 }) });
  } finally {
    await new Promise((r) => { p.server.close(() => { p.close(); r(); }); p.server.closeAllConnections?.(); });
  }
});
