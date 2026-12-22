// Rà soát an ninh Đợt 9 (docs/wave9/REVIEW.md): test hồi quy cho các lỗi đã sửa ở trang công khai.
//   A-2  trang HTML công khai có giới hạn theo IP;  A-3  IPv6 cùng dải /64 dùng chung bộ đếm; mã dùng thử có trần riêng
//   A-5  không có mã SMS thì trần đăng ký dùng thử nhỏ hơn;  A-10  robots.txt cho tải ảnh chia sẻ
// Chạy: node --test --no-warnings tests/w9-review.test.js
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

process.env.CLINIC_KEY = 'a'.repeat(64);
process.env.DEV_OTP = '1';
process.env.PLATFORM_ADMIN_PASSWORD = 'SysAdmin2026x';
const ENV = ['PUBLIC_URL', 'TRUST_PROXY', 'SMS_TRIAL_OTP_DAILY_MAX', 'TRIAL_REQUIRE_OTP', 'SMS_PROVIDER'];
const saved = Object.fromEntries(ENV.map((k) => [k, process.env[k]]));
const resetEnv = () => { for (const k of ENV) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; } };
resetEnv(); delete process.env.PUBLIC_URL; delete process.env.SMS_PROVIDER; delete process.env.TRIAL_REQUIRE_OTP;
const { createPlatform } = require('../core/platform');

const tmp = (p) => fs.mkdtempSync(path.join(process.env.KIROCREW_SCRATCH || os.tmpdir(), p));
async function start() {
  const web = tmp('rv-web-');
  fs.writeFileSync(path.join(web, 'site.html'), '<!doctype html><html><head><meta charset="utf-8">\n<!--SITE_HEAD-->\n</head><body><div id="root"></div></body></html>');
  const p = createPlatform({ dataDir: tmp('rv-data-'), modulesDir: tmp('rv-mods-'), webDir: web, log: () => {} });
  await new Promise((r) => p.server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${p.server.address().port}`;
  const req = async (method, url, { ip, body } = {}) => {
    const r = await fetch(base + url, { method, redirect: 'manual', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'clinic', ...(ip ? { 'X-Forwarded-For': ip } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body) });
    const type = r.headers.get('content-type') || '';
    return { status: r.status, headers: r.headers, data: type.includes('json') ? await r.json() : await r.text() };
  };
  const stop = () => new Promise((r) => { p.server.close(() => { p.close(); r(); }); p.server.closeAllConnections?.(); });
  return { p, base, req, stop };
}

test('A-2 / A-3: trang HTML công khai giới hạn 240 lượt / phút theo IP; IPv6 cùng /64 tính chung, dải khác không bị chặn', async () => {
  process.env.TRUST_PROXY = '1';
  const s = await start();
  try {
    for (let i = 1; i <= 240; i++) {
      const r = await s.req('GET', '/pk/KHONGCO', { ip: `2001:db8:1:2::${i.toString(16)}` });
      assert.equal(r.status, 404, `lượt ${i}`);
    }
    const over = await s.req('GET', '/pk/KHONGCO', { ip: '2001:db8:1:2:abcd::1' });
    assert.equal(over.status, 429, 'địa chỉ khác nhưng cùng dải /64');
    assert.equal(over.headers.get('retry-after'), '60');
    assert.equal((await s.req('GET', '/pk/KHONGCO', { ip: '2001:db8:1:3::1' })).status, 404, 'dải /64 khác');
    assert.equal((await s.req('GET', '/pk/KHONGCO', { ip: '203.0.113.7' })).status, 404, 'IPv4 khác');
  } finally { await s.stop(); resetEnv(); }
});

test('A-3: mã đăng ký dùng thử: IPv6 cùng /64 chung giới hạn 10 / giờ; trần riêng trong ngày không chặn mã đăng nhập của người bệnh', async () => {
  process.env.TRUST_PROXY = '1';
  let s = await start();
  try {
    const codes = [];
    for (let i = 0; i < 11; i++) codes.push((await s.req('POST', '/api/platform/public/trial/otp', { ip: `2001:db8:9:9::${i + 1}`, body: { phone: '09123400' + String(10 + i) } })).status);
    assert.deepEqual(codes.slice(0, 10), Array(10).fill(200), JSON.stringify(codes));
    assert.equal(codes[10], 429, 'lượt 11 cùng dải /64');
  } finally { await s.stop(); }
  process.env.SMS_TRIAL_OTP_DAILY_MAX = '2';
  s = await start();
  try {
    const st = [];
    for (let i = 0; i < 3; i++) st.push(await s.req('POST', '/api/platform/public/trial/otp', { ip: `198.51.100.${i + 1}`, body: { phone: '09234500' + String(10 + i) } }));
    assert.deepEqual(st.map((r) => r.status), [200, 200, 429], JSON.stringify(st.map((r) => r.data)));
    assert.match(st[2].data.error, /đăng ký dùng thử/);
    const pt = await s.req('POST', '/api/patient/auth/otp', { ip: '198.51.100.50', body: { id: '0934567812' } });
    assert.equal(pt.status, 200, 'mã đăng nhập của người bệnh vẫn gửi được: ' + JSON.stringify(pt.data));
  } finally { await s.stop(); resetEnv(); }
});

test('A-5: chưa có mã SMS xác nhận thì trần đăng ký dùng thử là 30 / 24 giờ (thay cho 200)', async () => {
  const s = await start();
  try {
    const cv = (await s.req('GET', '/api/platform/public/company')).data.consent_version;
    const form = { full_name: 'Nguyễn Văn An', clinic_name: 'Phòng khám Hòa Bình', phone: '0901234567', email: 'an@example.com', province: 'Đà Nẵng', branches: 1,
      message: '', consent: true, consent_version: cv, website: '' };
    const now = new Date().toISOString();
    for (let i = 0; i < 29; i++) s.p.pdb.run("INSERT INTO mk_trials(full_name_enc, clinic_name, phone_enc, phone_hash, email_enc, province, consent_version, consent_at, created_at, updated_at) VALUES ('x','PK','x',?,'x','HN','v',?,?,?)", 'h' + i, now, now, now);
    assert.equal((await s.req('POST', '/api/platform/public/trial', { body: form })).status, 200, 'lượt thứ 30 còn nhận');
    const r = await s.req('POST', '/api/platform/public/trial', { body: { ...form, phone: '0901234568' } });
    assert.equal(r.status, 429, JSON.stringify(r.data));
  } finally { await s.stop(); resetEnv(); }
});

test('A-10: robots.txt cho tải ảnh chia sẻ dưới /api/.../media/', async () => {
  const s = await start();
  try {
    const lines = (await s.req('GET', '/robots.txt')).data.split('\n');
    for (const l of ['Allow: /api/public/site/media/', 'Allow: /api/platform/public/posts/media/', 'Disallow: /']) assert.ok(lines.includes(l), l);
  } finally { await s.stop(); }
});
