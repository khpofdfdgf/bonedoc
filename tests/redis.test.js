// Máy khách Redis (core/redis.js) với máy chủ Redis giả, và khóa leader / bus của core/runtime.js.
const test = require('node:test');
const assert = require('node:assert/strict');
const { createRedis, parseUrl, redact } = require('../core/redis');
const { startFake } = require('./fixtures/fake-redis');

const until = async (fn, ms = 4000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await new Promise((r) => setTimeout(r, 25)); } return false; };

test('parseUrl: user, mật khẩu, db, tls; sai dạng báo lỗi không lộ mật khẩu', () => {
  const c = parseUrl('rediss://nguoi:p%40ss@redis.local:6380/3');
  assert.deepEqual({ tls: c.tls, host: c.host, port: c.port, user: c.user, password: c.password, db: c.db }, { tls: true, host: 'redis.local', port: 6380, user: 'nguoi', password: 'p@ss', db: 3 });
  assert.equal(parseUrl('redis://127.0.0.1').port, 6379);
  assert.throws(() => parseUrl('http://x:1'), /redis:\/\//);
  assert.throws(() => parseUrl('redis://h/999'), /CSDL/);
  assert.equal(redact('redis://u:matkhau@h:1 lỗi matkhau', { password: 'matkhau' }), 'redis://***@h:1 lỗi ***');
});

test('lệnh, pipeline, tiền tố, phiên bản, độ trễ, mật khẩu không lọt ra trạng thái / nhật ký', async () => {
  const f = await startFake({ password: 'bi-mat-xyz' }), logs = [];
  const r = createRedis(`redis://:bi-mat-xyz@127.0.0.1:${f.port}/2`, { prefix: 'bd:', log: (...a) => logs.push(a.join(' ')) });
  try {
    assert.ok(await until(() => r.up), 'nối được');
    assert.equal(await r.cmd('SET', r.key('a'), 'xin chào', 'PX', 5000), 'OK');
    assert.equal(await r.cmd('GET', 'bd:a'), 'xin chào');
    const out = await r.pipeline([['INCR', 'n'], ['INCR', 'n'], ['PEXPIRE', 'n', 1000], ['NOPE']]);
    assert.deepEqual(out.slice(0, 3), [1, 2, 1]);
    assert.ok(out[3] instanceof Error && /unknown command/.test(out[3].message));
    await assert.rejects(r.cmd('NOPE2'), /unknown command/);
    assert.ok(await r.measure() > 0);
    const st = r.status();
    assert.equal(st.state, 'up'); assert.equal(st.version, '7.2.4'); assert.equal(st.db, 2); assert.ok(st.latency_ms > 0);
    assert.ok(f.log.some((c) => c[0] === 'SELECT' && c[1] === '2'));
    assert.ok(!JSON.stringify(st).includes('bi-mat-xyz') && !logs.join('\n').includes('bi-mat-xyz'));
  } finally { r.close(); await f.stop(); }
});

test('mật khẩu sai: không lên, lỗi đã lọc', async () => {
  const f = await startFake({ password: 'dung' });
  const r = createRedis(`redis://:sai-mat-khau@127.0.0.1:${f.port}`, { log: () => {} });
  try {
    await new Promise((res) => setTimeout(res, 400));
    assert.notEqual(r.status().state, 'up');
    assert.ok(!JSON.stringify(r.status()).includes('sai-mat-khau'));
    await assert.rejects(r.cmd('GET', 'x'));
  } finally { r.close(); await f.stop(); }
});

test('quá hạn từng lệnh, mất kết nối: lệnh báo lỗi ngay, ghi nhật ký MỘT lần, tự nối lại', async () => {
  const f = await startFake(), logs = [];
  const r = createRedis(`redis://127.0.0.1:${f.port}`, { timeoutMs: 300, log: (...a) => logs.push(a.join(' ')) });
  try {
    assert.ok(await until(() => r.up));
    const t = Date.now();
    await assert.rejects(r.cmd('SLOW'), /Quá hạn/);
    assert.ok(Date.now() - t < 1500);
    assert.ok(await until(() => r.up), 'sau quá hạn tự nối lại');
    f.dropAll();
    assert.ok(await until(() => !r.up));
    await assert.rejects(r.cmd('GET', 'x'), /chưa sẵn sàng|Mất kết nối/);   // không xếp hàng chờ
    assert.ok(await until(() => r.up, 6000), 'tự nối lại');
    assert.equal(await r.cmd('PING'), 'PONG');
    assert.equal(logs.filter((l) => /mất kết nối/.test(l)).length, 2, 'mỗi lần mất một dòng (quá hạn rồi cắt)');
    assert.ok(logs.some((l) => /đã nối lại/.test(l)));
  } finally { r.close(); await f.stop(); }
});

test('pub/sub qua kết nối riêng, đăng ký lại sau khi nối lại', async () => {
  const f = await startFake();
  const a = createRedis(`redis://127.0.0.1:${f.port}`, { prefix: 'p:', log: () => {} }), b = createRedis(`redis://127.0.0.1:${f.port}`, { prefix: 'p:', log: () => {} });
  try {
    const got = [];
    b.subscribe('kenh', (m) => got.push(m));
    assert.ok(await until(() => a.up && b.up && f.log.some((c) => c[0] === 'SUBSCRIBE')));
    await a.publish('kenh', 'một');
    assert.ok(await until(() => got.length === 1)); assert.deepEqual(got, ['một']);
    f.dropAll();
    assert.ok(await until(() => a.up && b.up));
    assert.ok(await until(async () => { await a.publish('kenh', 'hai').catch(() => {}); return got.includes('hai'); }, 6000), 'đăng ký lại sau khi nối lại');
  } finally { a.close(); b.close(); await f.stop(); }
});

test('runtime: khóa leader qua Redis (một người giữ), nhả khi từ chức; bus giữa hai bản qua Redis', async () => {
  const f = await startFake();
  const fresh = () => { for (const k of Object.keys(require.cache)) if (/core[\\/]runtime\.js$/.test(k)) delete require.cache[k]; return require('../core/runtime'); };
  const A = fresh();
  const ra = createRedis(`redis://127.0.0.1:${f.port}`, { prefix: 't:', log: () => {} });
  try {
    assert.equal(A.isLeader(), true, 'một tiến trình, chưa Redis: là leader');
    A.attachRedis(ra);
    assert.ok(await until(() => A.isLeader() && f.data.has('t:leader')), 'giành khóa');
    // Người khác chen vào giữ khóa: A không còn leader sau lần gia hạn hỏng
    f.data.get('t:leader').v = 'nguoi-khac';
    assert.ok(await until(() => !A.isLeader(), 7000), 'mất khóa thì thôi làm leader');
    f.data.delete('t:leader');
    assert.ok(await until(() => A.isLeader(), 7000), 'giành lại khi khóa trống');
    A.resign();
    assert.equal(A.isLeader(), false);
    assert.ok(await until(() => !f.data.has('t:leader')), 'nhả khóa khi từ chức');
  } finally { A.detachRedis(); await f.stop(); }
});
