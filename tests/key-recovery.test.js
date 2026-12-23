// Đợt 10: mã khôi phục khóa chủ (core/keyrecovery.js, platform/modules/keyrecovery.js, scripts/recover-key.js).
// Mất tệp khóa chủ -> máy chủ dừng -> recover-key.js + mã khôi phục cấp lại ĐÚNG khóa cũ -> dữ liệu cũ mở được, không xóa gì.
// Phần đầu cuối chạy trong tiến trình con vì khóa chủ được nhớ trong bộ nhớ tiến trình (core/crypto.js).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');

process.env.CLINIC_KEY = 'a'.repeat(64);
process.env.PLATFORM_ADMIN_PASSWORD = 'SysAdmin2026x';
process.env.SCHED_OFF = '1';
delete process.env.PUBLIC_URL;
const KR = require('../core/keyrecovery');
const { createPlatform } = require('../core/platform');

const ROOT = path.join(__dirname, '..');
const tmp = (p) => fs.mkdtempSync(path.join(process.env.KIROCREW_SCRATCH || os.tmpdir(), p));
const CODE_RE = /^[0-9A-HJKMNP-TV-Z]{4}(-[0-9A-HJKMNP-TV-Z]{4}){7}$/;

test('mã khôi phục: dạng mã, chuẩn hóa, bọc / mở khóa, sai mã, bản cất giữ bị sửa', () => {
  const codes = new Set(Array.from({ length: 50 }, () => KR.newCode()));
  assert.equal(codes.size, 50);
  for (const c of codes) assert.match(c, CODE_RE);
  const code = KR.newCode();
  assert.equal(KR.normCode(code.toLowerCase().replace(/-/g, ' ')), code.replace(/-/g, ''));
  assert.equal(KR.normCode('O'.repeat(32)), '0'.repeat(32), 'O đọc là 0');
  assert.equal(KR.normCode('il'.repeat(16)), '1'.repeat(32), 'I, L đọc là 1');
  for (const bad of ['', 'ABC', 'U'.repeat(32), 'A'.repeat(33), null]) assert.equal(KR.normCode(bad), null, String(bad));
  const kek = crypto.randomBytes(32), blob = KR.seal(kek, code);
  assert.match(blob, /^r1\./);
  assert.ok(!blob.includes(kek.toString('hex')) && !blob.includes(kek.toString('base64')), 'bản cất giữ không chứa khóa rõ');
  assert.deepEqual(KR.open(blob, code), kek);
  assert.deepEqual(KR.open(blob, code.toLowerCase().replace(/-/g, '')), kek, 'gõ chữ thường, không gạch vẫn được');
  assert.throws(() => KR.open(blob, KR.newCode()), (e) => e.recovery === 'wrong_code' && /không đúng/.test(e.message));
  assert.throws(() => KR.open(blob, 'abc'), (e) => e.recovery === 'bad_format');
  const parts = blob.split('.'); parts[4] = Buffer.from('x'.repeat(48)).toString('base64');
  assert.throws(() => KR.open(parts.join('.'), code), (e) => e.recovery === 'wrong_code');
  assert.throws(() => KR.open('w1.a.b.c', code), (e) => e.recovery === 'bad_blob');
  assert.match(KR.fingerprint(kek), /^[0-9a-f]{16}$/);
  assert.equal(KR.fingerprint(kek), KR.fingerprint(Buffer.from(kek)));
  assert.notEqual(KR.fingerprint(kek), KR.fingerprint(crypto.randomBytes(32)));
});

function client(base) {
  const jar = {};
  const call = async (method, url, body) => {
    const cookie = Object.entries(jar).filter(([, v]) => v).map(([k, v]) => `${k}=${v}`).join('; ');
    const res = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'clinic', ...(cookie ? { cookie } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body) });
    for (const c of res.headers.getSetCookie()) { const kv = c.split(';')[0], i = kv.indexOf('='); jar[kv.slice(0, i)] = kv.slice(i + 1); }
    return { status: res.status, headers: res.headers, data: (res.headers.get('content-type') || '').includes('json') ? await res.json() : await res.text() };
  };
  return { get: (u) => call('GET', u), post: (u, b = {}) => call('POST', u, b) };
}

test('API: chỉ admin hệ thống, cần mật khẩu, mã trả một lần, tạo lại thì mã cũ hết dùng, trang Cấu hình hệ thống có dòng mã khôi phục', async () => {
  const web = tmp('kr-web-');
  fs.writeFileSync(path.join(web, 'site.html'), '<!doctype html><html><head></head><body><div id="root"></div></body></html>');
  const p = createPlatform({ dataDir: tmp('kr-data-'), modulesDir: tmp('kr-mods-'), webDir: web, log: () => {} });
  await new Promise((r) => p.server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${p.server.address().port}`;
  try {
    assert.equal((await client(base).get('/api/platform/key-recovery')).status, 401);
    const sys = client(base);
    assert.equal((await sys.post('/api/platform/login', { username: 'sysadmin', password: process.env.PLATFORM_ADMIN_PASSWORD })).status, 200);
    let st = await sys.get('/api/platform/key-recovery');
    assert.deepEqual([st.status, st.data.has], [200, false]);
    const rowOf = async () => (await sys.get('/api/platform/readiness')).data.rows.find((r) => r.key === 'key_recovery');
    assert.equal((await rowOf()).status, 'missing');
    const bad = await sys.post('/api/platform/key-recovery', { password: 'SaiMatKhau1' });
    assert.equal(bad.status, 400); assert.equal(bad.data.field, 'password');
    assert.equal(p.pdb.get('SELECT COUNT(*) n FROM key_escrow').n, 0);
    const r1 = await sys.post('/api/platform/key-recovery', { password: process.env.PLATFORM_ADMIN_PASSWORD });
    assert.equal(r1.status, 200, JSON.stringify(r1.data));
    assert.match(r1.data.code, CODE_RE);
    assert.equal(r1.data.replaced, false);
    assert.match(r1.headers.get('cache-control') || '', /no-store/);
    st = await sys.get('/api/platform/key-recovery');
    assert.deepEqual([st.data.has, st.data.matches, st.data.created_by], [true, true, 'sysadmin']);
    assert.ok(!JSON.stringify(st.data).includes(r1.data.code), 'trạng thái không trả lại mã');
    assert.equal((await rowOf()).status, 'ok');
    const blob1 = p.pdb.get('SELECT blob FROM key_escrow WHERE id = 1').blob;
    assert.ok(!blob1.includes(process.env.CLINIC_KEY), 'không lưu khóa rõ');
    assert.deepEqual(KR.open(blob1, r1.data.code), Buffer.from(process.env.CLINIC_KEY, 'hex'));
    const r2 = await sys.post('/api/platform/key-recovery', { password: process.env.PLATFORM_ADMIN_PASSWORD });
    assert.equal(r2.data.replaced, true);
    assert.notEqual(r2.data.code, r1.data.code);
    const blob2 = p.pdb.get('SELECT blob FROM key_escrow WHERE id = 1').blob;
    assert.throws(() => KR.open(blob2, r1.data.code), (e) => e.recovery === 'wrong_code', 'mã cũ hết dùng');
    assert.deepEqual(KR.open(blob2, r2.data.code), Buffer.from(process.env.CLINIC_KEY, 'hex'));
    const logs = p.pdb.all("SELECT detail FROM platform_audit WHERE action = 'key_recovery_create'");
    assert.equal(logs.length, 2);
    assert.ok(logs.every((l) => !String(l.detail).includes(r1.data.code.slice(0, 9)) && !String(l.detail).includes(r2.data.code.slice(0, 9))), 'nhật ký không có mã');
    // bản cất giữ của khóa khác: Cảnh báo
    p.pdb.run("UPDATE key_escrow SET fp = '0000000000000000'");
    assert.equal((await rowOf()).status, 'warn');
  } finally { await new Promise((r) => { p.server.close(() => { p.close(); r(); }); p.server.closeAllConnections?.(); }); }
});

test('đầu cuối: mất tệp khóa -> máy dừng và chỉ cách khôi phục -> sai mã không ghi gì -> đúng mã cấp lại khóa cũ -> dữ liệu cũ đọc được', () => {
  const dir = tmp('kr-e2e-'), dataDir = path.join(dir, 'data'), keyFile = path.join(dir, 'home', '.clinic', 'secret.key');
  const A = crypto.randomBytes(32).toString('hex'), code = KR.newCode();
  const env = { ...process.env, CLINIC_KEY: '', CLINIC_KEY_FILE: keyFile, DATA_DIR: '', NODE_ENV: '', SCHED_OFF: '1', RCODE: code };
  const P = JSON.stringify(path.join(ROOT, 'core', 'platform.js')), K = JSON.stringify(path.join(ROOT, 'core', 'keyrecovery.js'));
  const Cr = JSON.stringify(path.join(ROOT, 'core', 'crypto.js')), D = JSON.stringify(dataDir);
  const node = (code2) => spawnSync(process.execPath, ['--no-warnings', '-e', code2], { cwd: ROOT, encoding: 'utf8', timeout: 90000, env });
  const recover = (input, extra = []) => spawnSync(process.execPath, ['--no-warnings', path.join(ROOT, 'scripts', 'recover-key.js'), '--data', dataDir, ...extra],
    { cwd: ROOT, encoding: 'utf8', timeout: 60000, input, env });
  try {
    fs.mkdirSync(path.dirname(keyFile), { recursive: true });
    fs.writeFileSync(keyFile, A);
    // 1) khóa A: tạo phòng khám, một bệnh nhân có SĐT (cột mã hóa), cất khóa bằng mã khôi phục
    const mk = node(`const p = require(${P}).createPlatform({ dataDir: ${D}, log: () => {} }); const KR = require(${K}), C = require(${Cr});
      p.createTenant({ code: 'PKR', name: 'PK khôi phục', plan_code: 'standard', owner_username: 'chu_r' }, null, '127.0.0.1');
      p.tenants.withTenantDb('PKR', (db) => db.run("INSERT INTO patients(code, full_name, phone) VALUES ('BN-R1', 'Nguyễn Văn R', '0912345678')"));
      p.pdb.run('INSERT INTO key_escrow(id, blob, fp, created_at, created_by) VALUES (1,?,?,?,?)', KR.seal(C.defaultKey(), process.env.RCODE), KR.fingerprint(C.defaultKey()), new Date().toISOString(), 'test');
      p.close(); process.exit(0);`);
    assert.equal(mk.status, 0, mk.stderr);
    // 2) mất tệp khóa: máy tự tạo khóa mới rồi DỪNG, lời nhắc có recover-key
    fs.rmSync(keyFile);
    const stopped = node(`require(${P}).createPlatform({ dataDir: ${D}, log: () => {} }); console.log('KHONG_DUNG'); process.exit(0);`);
    assert.notEqual(stopped.status, 0);
    assert.doesNotMatch(stopped.stdout, /KHONG_DUNG/);
    assert.match(stopped.stderr, /Khóa chủ không khớp dữ liệu/);
    assert.match(stopped.stderr, /recover-key\.js/);
    const wrongKey = fs.readFileSync(keyFile, 'utf8').trim();
    assert.notEqual(wrongKey, A);
    // 3) sai mã: mã thoát 4, không đổi tệp khóa
    const w = recover(KR.newCode() + '\n');
    assert.equal(w.status, 4, w.stdout + w.stderr);
    assert.match(w.stderr, /không đúng/);
    assert.equal(fs.readFileSync(keyFile, 'utf8').trim(), wrongKey);
    // 4) đúng mã (gõ chữ thường, dấu cách): cấp lại khóa A, tệp khóa sai được đổi tên (không xóa), không in khóa
    const ok = recover(code.toLowerCase().replace(/-/g, ' ') + '\n');
    assert.equal(ok.status, 0, ok.stdout + ok.stderr);
    assert.match(ok.stdout, /Đã cấp lại khóa chủ/);
    assert.ok(!ok.stdout.includes(A) && !ok.stderr.includes(A), 'không in khóa');
    assert.equal(fs.readFileSync(keyFile, 'utf8').trim(), A);
    const moved = fs.readdirSync(path.dirname(keyFile)).filter((f) => f.startsWith('secret.key.sai-'));
    assert.equal(moved.length, 1);
    assert.equal(fs.readFileSync(path.join(path.dirname(keyFile), moved[0]), 'utf8').trim(), wrongKey, 'khóa sai được giữ lại');
    // 5) máy chạy lại, dữ liệu cũ đọc được
    const back = node(`const p = require(${P}).createPlatform({ dataDir: ${D}, log: () => {} });
      console.log('SDT=' + p.tenants.withTenantDb('PKR', (db) => db.get("SELECT phone FROM patients WHERE code = 'BN-R1'").phone)); p.close(); process.exit(0);`);
    assert.equal(back.status, 0, back.stderr);
    assert.match(back.stdout, /SDT=0912345678/);
    // 6) chạy lại khi tệp đã đúng: không đổi gì
    const again = recover(code + '\n');
    assert.equal(again.status, 0);
    assert.match(again.stdout, /đã đúng/);
    // 7) thư mục chưa có mã khôi phục: mã thoát 2
    const empty = path.join(dir, 'data2');
    fs.mkdirSync(empty);
    const mk2 = node(`require(${P}).createPlatform({ dataDir: ${JSON.stringify(empty)}, log: () => {} }).close(); process.exit(0);`);
    assert.equal(mk2.status, 0, mk2.stderr);
    const none = spawnSync(process.execPath, ['--no-warnings', path.join(ROOT, 'scripts', 'recover-key.js'), '--data', empty], { cwd: ROOT, encoding: 'utf8', input: code + '\n', env });
    assert.equal(none.status, 2);
    assert.match(none.stderr, /chưa tạo mã khôi phục/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
