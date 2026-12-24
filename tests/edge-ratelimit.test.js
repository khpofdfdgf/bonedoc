// Giới hạn tốc độ ở cổng vào (core/ratelimit.js + core/platform.js): 429, tiêu đề, danh sách cho phép, miễn tệp tĩnh / webhook,
// Redis làm bộ đếm và mở cửa khi Redis lỗi, tắt mặc định khi không chạy thật.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

process.env.CLINIC_KEY = 'b'.repeat(64);
process.env.PLATFORM_ADMIN_PASSWORD = 'SysAdmin2026x';
process.env.TRUST_PROXY = '1';        // mỗi ca kiểm thử dùng một IP riêng qua X-Forwarded-For nên bộ đếm không lẫn nhau
process.env.SCHED_OFF = '1';
const { createPlatform } = require('../core/platform');
const runtime = require('../core/runtime');
const { createRedis } = require('../core/redis');
const { classify, parseCidr, inList, parseAllow } = require('../core/ratelimit');
const { startFake } = require('./fixtures/fake-redis');

const tmp = (p) => fs.mkdtempSync(path.join(process.env.KIROCREW_SCRATCH || os.tmpdir(), p));
let ipSeq = 10;
const nextIp = () => `198.51.100.${++ipSeq}`;
// Cửa sổ đếm là từng phút: tránh chạy một ca vắt qua ranh giới phút.
const align = async () => { const r = 60000 - (Date.now() % 60000); if (r < 8000) await new Promise((x) => setTimeout(x, r + 50)); };

async function boot(env = {}) {
  for (const k of ['RL_MODE', 'RL_AUTH', 'RL_FORM', 'RL_API', 'RL_ALLOW']) delete process.env[k];
  Object.assign(process.env, env);
  const p = createPlatform({ dataDir: tmp('edge-'), log: () => {} });
  await new Promise((r) => p.server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${p.server.address().port}`;
  const req = (method, url, ip, body) => fetch(base + url, { method, redirect: 'manual', headers: { 'X-Forwarded-For': ip, 'Content-Type': 'application/json', 'X-Requested-With': 'clinic' }, body: body ? JSON.stringify(body) : undefined });
  const stop = () => new Promise((r) => { p.server.close(() => { p.close(); r(); }); p.server.closeAllConnections?.(); });
  return { p, req, stop };
}
let userSeq = 0;
// Mỗi lần một tên đăng nhập khác nhau: tránh khóa tạm theo cặp IP + tên của chính tính năng đăng nhập (khác với giới hạn ở cổng vào).
const login = (s, ip, user = 'u' + ++userSeq) => s.req('POST', '/api/platform/login', ip, { username: user, password: 'sai-mat-khau-1' });
const edged = (r) => r.headers.has('ratelimit-limit');   // có tiêu đề RateLimit-* = đã qua bộ đếm ở cổng vào

test('phân loại yêu cầu và danh sách IP / CIDR', () => {
  assert.equal(classify('POST', '/api/auth/login'), 'auth');
  assert.equal(classify('POST', '/api/auth/login/otp'), 'auth');
  assert.equal(classify('GET', '/api/auth/me'), 'api');
  assert.equal(classify('POST', '/api/auth/logout'), 'api');
  assert.equal(classify('POST', '/api/platform/login'), 'auth');
  assert.equal(classify('POST', '/api/platform/login/otp'), 'auth');
  assert.equal(classify('POST', '/api/patient/auth/otp'), 'auth');
  assert.equal(classify('POST', '/api/platform/public/trial'), 'auth');
  assert.equal(classify('PUT', '/api/platform/sms/config'), 'auth');
  assert.equal(classify('POST', '/api/public/booking/book'), 'form');
  assert.equal(classify('GET', '/api/public/booking/slots'), 'api');
  assert.equal(classify('GET', '/api/patients'), 'api');
  assert.equal(classify('GET', '/healthz'), null);
  assert.equal(classify('GET', '/assets/index-abc.js'), null);
  assert.equal(classify('GET', '/logo.png'), null);
  assert.equal(classify('GET', '/phan-mem'), 'api');
  assert.equal(classify('POST', '/api/platform/public/sms/dlr/x/y'), null);
  assert.equal(classify('POST', '/api/zalobot/webhook'), null);
  assert.equal(classify('POST', '/api/crm/zalo/callback'), null);
  const { list, bad } = parseAllow('203.0.113.5, 10.0.0.0/8\n2001:db8::/32, khong-phai-ip, 1.2.3.4/40');
  assert.equal(list.length, 3); assert.deepEqual(bad, ['khong-phai-ip', '1.2.3.4/40']);
  assert.ok(inList('203.0.113.5', list) && inList('10.200.1.1', list) && inList('2001:db8:1::9', list) && inList('::ffff:10.1.1.1', list));
  assert.ok(!inList('203.0.113.6', list) && !inList('11.0.0.1', list) && !inList('2001:db9::1', list) && !inList('hong', list));
  assert.ok(parseCidr('0.0.0.0/0') && inList('8.8.8.8', [parseCidr('0.0.0.0/0')]));
});

test('mặc định (không chạy thật, chưa cấu hình): KHÔNG giới hạn', async () => {
  const s = await boot();
  try {
    const ip = nextIp();
    for (let i = 0; i < 25; i++) { const r = await login(s, ip); assert.equal(r.status, 401); assert.ok(!edged(r)); }
  } finally { await s.stop(); }
});

test('nhóm đăng nhập: vượt hạn -> 429 JSON tiếng Việt, tiêu đề Retry-After / RateLimit-*; IP khác không bị ảnh hưởng', async () => {
  await align();
  const s = await boot({ RL_MODE: 'on', RL_AUTH: '3', RL_API: '5', RL_FORM: '2' });
  try {
    const ip = nextIp();
    const r1 = await login(s, ip);
    assert.equal(r1.status, 401);
    assert.equal(r1.headers.get('ratelimit-limit'), '3'); assert.equal(r1.headers.get('ratelimit-remaining'), '2');
    assert.ok(Number(r1.headers.get('ratelimit-reset')) >= 1);
    assert.equal((await login(s, ip)).status, 401); assert.equal((await login(s, ip)).status, 401);
    const r4 = await login(s, ip);
    assert.equal(r4.status, 429);
    const j = await r4.json();
    assert.match(j.error, /^Bạn thao tác quá nhanh\. Thử lại sau \d+ giây\.$/);
    assert.ok(Number.isInteger(j.retry_after) && j.retry_after >= 1 && j.retry_after <= 60);
    assert.equal(r4.headers.get('retry-after'), String(j.retry_after));
    assert.equal(r4.headers.get('ratelimit-remaining'), '0');
    assert.equal((await login(s, nextIp())).status, 401, 'IP khác vẫn vào được');
    // IPv6 cùng /64 dùng chung một bộ đếm
    const a = '2001:db8:aa:bb::1', b = '2001:db8:aa:bb::2';
    for (let i = 0; i < 3; i++) await login(s, a);
    assert.equal((await login(s, b)).status, 429);
    const snap = s.p.edge.snapshot();
    assert.ok(snap.blocked_last_hour.auth >= 2);
    assert.ok(snap.top.some((t) => t.bucket === '198.51.100.' + (ipSeq - 1) || t.bucket.endsWith('::/64')));
  } finally { await s.stop(); }
});

test('trang động bị chặn trả HTML tiếng Việt; tệp tĩnh, /healthz, /readyz và webhook được miễn; biểu mẫu công khai có hạn riêng', async () => {
  await align();
  const s = await boot({ RL_MODE: 'on', RL_AUTH: '3', RL_API: '5', RL_FORM: '2' });
  try {
    const ip = nextIp();
    for (let i = 0; i < 5; i++) assert.notEqual((await s.req('GET', '/phan-mem', ip)).status, 429);
    const blocked = await s.req('GET', '/phan-mem', ip);
    assert.equal(blocked.status, 429);
    assert.match(blocked.headers.get('content-type'), /text\/html/);
    assert.match(await blocked.text(), /Thao tác quá nhanh[\s\S]*Thử lại sau \d+ giây/);
    // cùng IP đã hết hạn nhóm api: tệp tĩnh, healthz, webhook vẫn qua
    for (let i = 0; i < 15; i++) {
      assert.ok(!edged(await s.req('GET', '/assets/index-abc123.js', ip)));
      const h = await s.req('GET', '/healthz', ip); assert.equal(h.status, 200); assert.ok(!edged(h));
      assert.ok(!edged(await s.req('POST', '/api/platform/public/sms/dlr/viettel/token-sai', ip, {})));
      assert.ok(!edged(await s.req('POST', '/api/zalobot/webhook?clinic=ZZZ', ip, {})));
    }
    const rz = await s.req('GET', '/readyz', ip);
    assert.equal(rz.status, 200); assert.deepEqual(await rz.json(), { ready: true, db: 'ok', redis: 'tat', draining: false });
    // biểu mẫu công khai: hạn riêng 2/phút
    const ip2 = nextIp();
    assert.equal((await s.req('POST', '/api/public/booking/book?clinic=ZZZ', ip2, {})).status, 404);
    assert.equal((await s.req('POST', '/api/public/booking/book?clinic=ZZZ', ip2, {})).status, 404);
    assert.equal((await s.req('POST', '/api/public/booking/book?clinic=ZZZ', ip2, {})).status, 429);
  } finally { await s.stop(); }
});

test('danh sách cho phép bỏ qua giới hạn; cấu hình đổi có hiệu lực sau khi đọc lại', async () => {
  await align();
  const ip = nextIp();
  const s = await boot({ RL_MODE: 'on', RL_AUTH: '2', RL_ALLOW: `${ip}` });
  try {
    for (let i = 0; i < 10; i++) { const r = await login(s, ip); assert.equal(r.status, 401, 'IP trong danh sách'); assert.ok(!edged(r)); }
    const other = nextIp();
    await login(s, other); await login(s, other);
    assert.equal((await login(s, other)).status, 429);
    process.env.RL_ALLOW = '198.51.100.0/24'; s.p.edge.reset();
    assert.equal((await login(s, other)).status, 401, 'CIDR /24 chứa IP này');
    process.env.RL_MODE = 'off'; s.p.edge.reset();
    for (let i = 0; i < 5; i++) assert.ok(!edged(await login(s, '203.0.113.9')));
  } finally { await s.stop(); }
});

test('Redis là bộ đếm khi cấu hình; Redis lỗi -> mở cửa khi lỗi (đếm bằng bộ nhớ, không ném lỗi, readyz vẫn 200)', async () => {
  await align();
  const f = await startFake();
  const s = await boot({ RL_MODE: 'on', RL_AUTH: '3' });
  const r = createRedis(`redis://127.0.0.1:${f.port}`, { prefix: 'te:', log: () => {} });
  runtime.attachRedis(r, () => {});
  try {
    const t0 = Date.now(); while (!r.up && Date.now() - t0 < 3000) await new Promise((x) => setTimeout(x, 25));
    assert.ok(r.up);
    const ip = nextIp();
    for (let i = 0; i < 3; i++) assert.equal((await login(s, ip)).status, 401);
    assert.equal((await login(s, ip)).status, 429);
    const keys = [...f.data.keys()].filter((k) => k.startsWith('te:rl:auth:' + ip));
    assert.equal(keys.length, 1, 'bộ đếm nằm ở Redis'); assert.equal(f.data.get(keys[0]).v, '4');
    const ready = await (await s.req('GET', '/readyz', ip)).json();
    assert.equal(ready.redis, 'ok');
    // Redis chết: vẫn phục vụ, đếm bằng bộ nhớ, giới hạn vẫn đúng
    await f.stop();
    const t1 = Date.now(); while (r.up && Date.now() - t1 < 3000) await new Promise((x) => setTimeout(x, 25));
    const ip2 = nextIp();
    for (let i = 0; i < 3; i++) assert.equal((await login(s, ip2)).status, 401);
    assert.equal((await login(s, ip2)).status, 429);
    const rz = await s.req('GET', '/readyz', ip2);
    assert.equal(rz.status, 200); assert.equal((await rz.json()).redis, 'loi');
    assert.equal((await s.req('GET', '/readyz?strict=1', ip2)).status, 503);
  } finally { runtime.detachRedis(); await s.stop(); }
});
