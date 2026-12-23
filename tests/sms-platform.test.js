// Nhóm P (SMS): cổng SMS dùng chung nối vào phần nền tảng: mã OTP app người bệnh (patient.js), xác minh SĐT khi đăng ký dùng thử (marketing.js),
// trang "SMS" của admin hệ thống (chỉ sysadmin). Nhà cung cấp giả: SMS_PROVIDER=http + máy giả (xem tests/sms.test.js).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');

process.env.CLINIC_KEY = 'a'.repeat(64);
process.env.DEV_OTP = '1';
process.env.PLATFORM_ADMIN_PASSWORD = 'SysAdmin2026x';
const { createPlatform } = require('../core/platform');

const ENV = ['SMS_PROVIDER', 'SMS_HTTP_URL', 'SMS_HTTP_SECRET', 'SMS_ALLOW_LOCAL', 'SMS_RETRY_MS', 'SMS_BRANDNAME', 'SMS_PHONE_10MIN_MAX', 'SMS_PHONE_DAY_MAX', 'SMS_DAILY_MAX',
  'SMS_TENANT_DAILY_MAX', 'PUBLIC_URL', 'TRIAL_REQUIRE_OTP', 'PATIENT_OTP_MOCK'];
const saved = Object.fromEntries(ENV.map((k) => [k, process.env[k]]));
const resetEnv = () => { for (const k of ENV) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; } };
const tmp = (p) => fs.mkdtempSync(path.join(process.env.KIROCREW_SCRATCH || os.tmpdir(), p));

function client(base) {
  const jar = {};
  const call = async (method, url, body, headers = {}) => {
    const cookie = Object.entries(jar).filter(([, v]) => v).map(([k, v]) => `${k}=${v}`).join('; ');
    const res = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'clinic', ...(cookie ? { cookie } : {}), ...headers },
      body: body === undefined ? undefined : JSON.stringify(body) });
    for (const c of res.headers.getSetCookie()) { const kv = c.split(';')[0], i = kv.indexOf('='); jar[kv.slice(0, i)] = kv.slice(i + 1); }
    const type = res.headers.get('content-type') || '';
    return { status: res.status, data: type.includes('json') ? await res.json() : await res.text() };
  };
  return { get: (u, h) => call('GET', u, undefined, h), post: (u, b = {}, h) => call('POST', u, b, h) };
}
async function start() {
  const web = tmp('smp-web-');
  fs.writeFileSync(path.join(web, 'site.html'), '<!doctype html><html><head><meta charset="utf-8">\n<!--SITE_HEAD-->\n</head><body><div id="root"></div></body></html>');
  const p = createPlatform({ dataDir: tmp('smp-data-'), modulesDir: tmp('smp-mods-'), webDir: web, log: () => {} });
  await new Promise((r) => p.server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${p.server.address().port}`;
  const stop = () => new Promise((r) => { p.server.close(() => { p.close(); r(); }); p.server.closeAllConnections?.(); });
  return { p, base, anon: client(base), stop, sys: async () => { const c = client(base); assert.equal((await c.post('/api/platform/login', { username: 'sysadmin', password: process.env.PLATFORM_ADMIN_PASSWORD })).status, 200); return c; } };
}
function fakeProvider(reply = () => [200, { ok: true, id: 'x' }]) {
  const got = [];
  const srv = http.createServer((req, res) => {
    let b = ''; req.on('data', (c) => { b += c; });
    req.on('end', () => { got.push(JSON.parse(b)); const [st, body] = reply(got.length); res.writeHead(st, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(body)); });
  });
  return new Promise((r) => srv.listen(0, '127.0.0.1', () => r({ got, url: `http://127.0.0.1:${srv.address().port}/send`, close: () => new Promise((x) => srv.close(x)) })));
}
const goLive = (fake) => { process.env.SMS_PROVIDER = 'http'; process.env.SMS_HTTP_URL = fake.url; process.env.SMS_HTTP_SECRET = 's3cret'; process.env.SMS_ALLOW_LOCAL = '1'; process.env.SMS_RETRY_MS = '5,5'; };
const codeOf = (m) => /: (\d{6})\.|la (\d{6})\./.exec(m.text).slice(1).find(Boolean);   // mã trong nội dung tin (không lấy nhầm số điện thoại)

// Đợi tin gửi ngầm tới máy giả.
const waitFor = async (fn, ms = 3000) => { const t0 = Date.now(); for (;;) { const v = fn(); if (v) return v; if (Date.now() - t0 > ms) throw new Error('hết giờ chờ'); await new Promise((r) => setTimeout(r, 15)); } };

test('app người bệnh: mặc định mô phỏng (có dev_code); chạy thật qua nhà cung cấp giả: tin có mã, không trả dev_code, đăng nhập bằng mã đó', async () => {
  resetEnv();
  // 1) chưa cấu hình: như cũ
  let s = await start();
  try {
    const o = await s.anon.post('/api/patient/auth/otp', { phone: '0901111001' });
    assert.equal(o.status, 200); assert.equal(o.data.channel, 'mock'); assert.match(o.data.dev_code, /^\d{6}$/);
    assert.equal((await s.anon.post('/api/patient/auth/verify', { phone: '0901111001', code: o.data.dev_code })).status, 200);
  } finally { await s.stop(); }
  // 2) chạy thật
  const fake = await fakeProvider();
  goLive(fake);
  s = await start();
  try {
    const o = await s.anon.post('/api/patient/auth/otp', { phone: '0901111002' });
    assert.equal(o.status, 200, JSON.stringify(o.data)); assert.equal(o.data.channel, 'sms'); assert.equal(o.data.dev_code, undefined);
    assert.equal(s.p.pdb.get('SELECT channel FROM pa_otps ORDER BY id DESC').channel, 'sms');
    const m = await waitFor(() => fake.got[0]);
    assert.equal(m.to, '0901111002'); assert.match(m.text, /^Ma xac thuc Bonedoc cua ban la \d{6}\./);
    const code = codeOf(m);
    assert.equal((await s.anon.post('/api/patient/auth/verify', { phone: '0901111002', code: code === '000000' ? '111111' : '000000' })).status, 400, 'mã sai bị từ chối');
    const v = await s.anon.post('/api/patient/auth/verify', { phone: '0901111002', code });
    assert.equal(v.status, 200, JSON.stringify(v.data));
    // không ghi mã vào nhật ký app / nhật ký SMS
    const dump = JSON.stringify([s.p.pdb.all('SELECT * FROM pa_audit'), s.p.pdb.all('SELECT * FROM sms_log')]);
    assert.ok(!dump.includes(code) && !dump.includes('0901111002'), 'không có mã / số rõ trong nhật ký');
    const log = s.p.pdb.get('SELECT * FROM sms_log WHERE template = ?', 'otp_login');
    assert.ok(log && log.kind === 'otp' && log.ref === 'otp:patient');
    // xác nhận lại (elevate) dùng mẫu otp_elevate
    const e = await s.anon.post('/api/patient/auth/elevate/otp');
    if (e.status === 200) { const m2 = await waitFor(() => fake.got[1]); assert.match(m2.text, /^Ma xac nhan Bonedoc cua ban la \d{6}\./); assert.equal(e.data.dev_code, undefined); }
    else assert.ok([401, 403].includes(e.status), 'elevate cần phiên đã hoàn tất đăng ký: ' + e.status);
  } finally { await s.stop(); await fake.close(); resetEnv(); }
});

test('app người bệnh: lỗi cổng SMS (429) báo rõ cho người dùng, mã của lần gửi trước vẫn dùng được', async () => {
  resetEnv();
  const fake = await fakeProvider();
  goLive(fake);
  process.env.SMS_PHONE_10MIN_MAX = '1';
  const s = await start();
  try {
    assert.equal((await s.anon.post('/api/patient/auth/otp', { phone: '0901111003' })).status, 200);
    s.p.pdb.run('UPDATE pa_otps SET created_at = ?', new Date(Date.now() - 120e3).toISOString());   // qua thời gian chờ gửi lại của app
    const r = await s.anon.post('/api/patient/auth/otp', { phone: '0901111003' });
    assert.equal(r.status, 429); assert.match(r.data.error, /quá nhiều tin/);
    assert.equal(s.p.pdb.get("SELECT COUNT(*) n FROM pa_otps WHERE used_at IS NULL").n, 1, 'lần gửi lỗi không lưu mã mới, mã cũ còn nguyên');
  } finally { await s.stop(); await fake.close(); resetEnv(); }
});

const company = async (c) => (await c.get('/api/platform/public/company')).data;
const form = (o, cv) => ({ full_name: 'Nguyễn Văn An', clinic_name: 'Phòng khám Hòa Bình', phone: '0902222001', email: 'an@example.com', province: 'Đà Nẵng', branches: 1,
  consent: true, consent_version: cv, website: '', ...o });
const row = (s) => s.p.pdb.get('SELECT * FROM mk_trials ORDER BY id DESC');

test('đăng ký dùng thử: không bắt buộc mã khi mô phỏng (phone_verified = 0); /trial/otp cần header chống CSRF', async () => {
  resetEnv();
  const s = await start();
  try {
    const c = await company(s.anon);
    assert.equal(c.otp_required, false);
    assert.equal((await s.anon.post('/api/platform/public/trial/otp', { phone: '0902222001' }, { 'X-Requested-With': '' })).status, 403);
    assert.equal((await s.anon.post('/api/platform/public/trial/otp', { phone: '123' })).status, 400);
    const r = await s.anon.post('/api/platform/public/trial', form({}, c.consent_version));
    assert.equal(r.status, 200); assert.equal(r.data.ok, true);
    assert.equal(row(s).phone_verified, 0);
    const sys = await s.sys();
    const list = (await sys.get('/api/platform/trials')).data.items;
    assert.equal(list[0].phone_verified, false);
    // gửi mã tự nguyện khi mô phỏng: có dev_code, mã đúng thì được đánh dấu đã xác minh
    const o = await s.anon.post('/api/platform/public/trial/otp', { phone: '0902222002' });
    assert.equal(o.status, 200); assert.match(o.data.dev_code, /^\d{6}$/);
    assert.equal((await s.anon.post('/api/platform/public/trial', form({ phone: '0902222002', otp: o.data.dev_code }, c.consent_version))).status, 200);
    assert.equal(row(s).phone_verified, 1);
  } finally { await s.stop(); resetEnv(); }
});

test('đăng ký dùng thử: TRIAL_REQUIRE_OTP=1 bắt buộc mã (thiếu 400, sai 400, đúng lưu phone_verified = 1, mã dùng một lần)', async () => {
  resetEnv();
  process.env.TRIAL_REQUIRE_OTP = '1';
  const s = await start();
  try {
    const c = await company(s.anon);
    assert.equal(c.otp_required, true);
    const ph = '0902222003';
    let r = await s.anon.post('/api/platform/public/trial', form({ phone: ph }, c.consent_version));
    assert.equal(r.status, 400); assert.equal(r.data.field, 'otp');
    const o = await s.anon.post('/api/platform/public/trial/otp', { phone: ph });
    assert.equal(o.status, 200); assert.match(o.data.dev_code, /^\d{6}$/);
    const bad = o.data.dev_code === '000000' ? '111111' : '000000';
    r = await s.anon.post('/api/platform/public/trial', form({ phone: ph, otp: bad }, c.consent_version));
    assert.equal(r.status, 400); assert.equal(r.data.field, 'otp');
    assert.equal(s.p.pdb.get('SELECT COUNT(*) n FROM mk_trials').n, 0, 'chưa lưu khi mã sai');
    // lỗi ở ô khác không làm cháy mã
    r = await s.anon.post('/api/platform/public/trial', form({ phone: ph, otp: o.data.dev_code, email: 'sai' }, c.consent_version));
    assert.equal(r.status, 400); assert.equal(r.data.field, 'email');
    r = await s.anon.post('/api/platform/public/trial', form({ phone: ph, otp: o.data.dev_code }, c.consent_version));
    assert.equal(r.status, 200, JSON.stringify(r.data));
    assert.equal(row(s).phone_verified, 1);
    const sys = await s.sys();
    assert.equal((await sys.get('/api/platform/trials')).data.items[0].phone_verified, true);
    // mã đã dùng
    r = await s.anon.post('/api/platform/public/trial', form({ phone: ph, otp: o.data.dev_code }, c.consent_version));
    assert.equal(r.status, 400);
    // mã gửi cho số này không dùng được cho số khác
    assert.equal((await s.anon.post('/api/platform/public/trial', form({ phone: '0902222004', otp: o.data.dev_code }, c.consent_version))).status, 400);
  } finally { await s.stop(); resetEnv(); }
});

test('đăng ký dùng thử: cổng SMS chạy thật (nhà cung cấp giả) thì bắt buộc mã, tin tới máy giả, không có dev_code', async () => {
  resetEnv();
  const fake = await fakeProvider();
  goLive(fake);
  const s = await start();
  try {
    const c = await company(s.anon);
    assert.equal(c.otp_required, true);
    const ph = '0902222005';
    assert.equal((await s.anon.post('/api/platform/public/trial', form({ phone: ph }, c.consent_version))).status, 400);
    const o = await s.anon.post('/api/platform/public/trial/otp', { phone: ph });
    assert.equal(o.status, 200, JSON.stringify(o.data)); assert.equal(o.data.dev_code, undefined);
    const m = await waitFor(() => fake.got[0]);
    assert.equal(m.to, ph); assert.match(m.text, /^Ma xac nhan dang ky dung thu Bonedoc: \d{6}\./);
    const r = await s.anon.post('/api/platform/public/trial', form({ phone: ph, otp: codeOf(m) }, c.consent_version));
    assert.equal(r.status, 200, JSON.stringify(r.data));
    assert.equal(row(s).phone_verified, 1);
    // gửi lại ngay bị chặn (60 giây) và số tin bị giới hạn theo IP ở mô-đun
    const again = await s.anon.post('/api/platform/public/trial/otp', { phone: ph });
    assert.equal(again.status, 429);
  } finally { await s.stop(); await fake.close(); resetEnv(); }
});

test('trang SMS của admin hệ thống: chỉ sysadmin; có menu và trang giao diện', async () => {
  resetEnv();
  const s = await start();
  try {
    for (const [m, u, b] of [['get', '/api/platform/sms/status'], ['get', '/api/platform/sms/log'], ['get', '/api/platform/sms/usage?month=2026-12'], ['post', '/api/platform/sms/test', { phone: '0901234567' }]])
      assert.equal((await s.anon[m](u, ...(b ? [b] : []))).status, 401, u);
    const sys = await s.sys();
    const st = (await sys.get('/api/platform/sms/status')).data;
    assert.equal(st.live, false); assert.ok(st.templates.some((t) => t.key === 'otp_trial'));
    const t = await sys.post('/api/platform/sms/test', { phone: '0901234567' });
    assert.equal(t.status, 200); assert.equal(t.data.mock, true);
    const log = (await sys.get('/api/platform/sms/log')).data.items;
    assert.equal(log[0].phone, '090****567'); assert.equal(log[0].template, 'test');
    assert.equal((await sys.get('/api/platform/sms/usage')).status, 200);
  } finally { await s.stop(); resetEnv(); }
  const root = path.join(__dirname, '..', 'web', 'src', 'platform');
  assert.ok(fs.existsSync(path.join(root, 'pages', 'sms.jsx')));
  assert.ok(fs.existsSync(path.join(root, 'pages', 'email.jsx')));
  const nav = fs.readFileSync(path.join(root, 'ctx.js'), 'utf8');
  assert.match(nav, /\['sms', 'Gửi Zalo \/ SMS', /); assert.match(nav, /\['email', 'Gửi email', /);   // hai mục riêng, cấu hình trên giao diện
});
