// Kênh Zalo ZNS của cổng gửi tin (platform/modules/sms.js, sms/zalo.js): chọn SMS_PROVIDER=zalo thì tin đi qua Zalo, không gửi SMS.
// Máy giả Zalo (OAuth v4 + ZNS) chạy trong tiến trình. ZALO_OAUTH_URL / ZALO_API_URL chỉ được dùng khi SMS_ALLOW_LOCAL=1 và không chạy thật.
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
const L = require('../platform/modules/sms/lib');
const Z = require('../platform/modules/sms/zalo');

const ENV = ['SMS_PROVIDER', 'SMS_ALLOW_LOCAL', 'SMS_RETRY_MS', 'ZALO_APP_ID', 'ZALO_APP_SECRET', 'ZALO_REFRESH_TOKEN', 'ZALO_ZNS_TEMPLATES', 'ZALO_ZNS_DEV',
  'ZALO_API_URL', 'ZALO_OAUTH_URL', 'PUBLIC_URL', 'PATIENT_OTP_MOCK'];
const saved = Object.fromEntries(ENV.map((k) => [k, process.env[k]]));
const resetEnv = () => { for (const k of ENV) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; } };
const tmp = (p) => fs.mkdtempSync(path.join(process.env.KIROCREW_SCRATCH || os.tmpdir(), p));
const waitFor = async (fn, ms = 4000) => { const t0 = Date.now(); for (;;) { const v = fn(); if (v) return v; if (Date.now() - t0 > ms) throw new Error('hết giờ chờ'); await new Promise((r) => setTimeout(r, 15)); } };

test('zalo.js: mã mẫu, tham số (giữ dấu, bỏ đường dẫn, chỉ tham số của mẫu), yêu cầu gửi và đọc kết quả', () => {
  const t = Z.parseTemplates('otp_login=231234, appt_remind=231235; khong_co=1 test=abc', L.TEMPLATES);
  assert.deepStrictEqual(t.map, { otp_login: '231234', appt_remind: '231235' });
  assert.deepStrictEqual(t.bad, ['khong_co=1', 'test=abc']);

  const d = L.zaloData('appt_remind', { clinic: 'Phòng khám Đa khoa Hòa Bình www.lua-dao.vn', time: '08:30', date: '24/12/2026', phone: '0283 800 0001', thua: 'x' });
  assert.deepStrictEqual(d, { clinic: 'Phòng khám Đa khoa Hòa Bình', time: '08:30', date: '24/12/2026', phone: '0283 800 0001' });
  assert.deepStrictEqual(L.zaloData('otp_login', { code: '012345', minutes: 5 }), { code: '012345', minutes: '5' });
  assert.throws(() => L.zaloData('otp_login', { code: '1' }), /thiếu giá trị \{minutes\}/);
  assert.throws(() => L.zaloData('khong_co', {}), /Mẫu tin không có/);

  const r = Z.sendRequest({ zalo_dev: false }, { to: '0901234567', template_id: '231234', data: { code: '1' }, ref: 'bd7' }, 'AT');
  assert.equal(r.url, Z.ZNS_URL); assert.equal(r.init.headers.access_token, 'AT');
  assert.deepStrictEqual(JSON.parse(r.init.body), { phone: '84901234567', template_id: '231234', template_data: { code: '1' }, tracking_id: 'bd7' });
  assert.equal(JSON.parse(Z.sendRequest({ zalo_dev: true }, { to: '0901234567', template_id: '1', data: {}, ref: 'x' }, 'AT').init.body).mode, 'development');

  assert.deepStrictEqual(Z.sendParse(200, '{"error":0,"message":"Success","data":{"msg_id":"m1"}}'), { ok: true, id: 'm1' });
  assert.equal(Z.sendParse(200, '{"error":-124,"message":"Access token is invalid"}').token, true);
  const bad = Z.sendParse(200, '{"error":-118,"message":"Zalo account not existed"}');
  assert.equal(bad.ok, false); assert.equal(bad.retry, false); assert.match(bad.error, /-118/);
  assert.equal(Z.sendParse(502, '').retry, true);

  const tr = Z.tokenRequest({ zalo_app_id: '123', zalo_app_secret: 'sec' }, 'RT0');
  assert.equal(tr.url, Z.OAUTH_URL); assert.equal(tr.init.headers.secret_key, 'sec');
  assert.deepStrictEqual(Object.fromEntries(new URLSearchParams(tr.init.body)), { refresh_token: 'RT0', app_id: '123', grant_type: 'refresh_token' });
  assert.deepStrictEqual(Z.tokenParse(200, '{"access_token":"A","refresh_token":"R","expires_in":"90000"}'), { ok: true, access: 'A', refresh: 'R', expiresIn: 90000 });
  assert.equal(Z.tokenParse(200, '{"error":-14014,"error_name":"Invalid refresh token"}').ok, false);
});

// Máy giả Zalo: /oauth cấp token xoay vòng (refresh token chỉ dùng một lần), /zns nhận tin.
function fakeZalo() {
  const oauth = [], zns = [];
  let issued = 0, current = 'RT0', znsReply = null;
  const srv = http.createServer((req, res) => {
    let b = ''; req.on('data', (c) => { b += c; });
    req.on('end', () => {
      const send = (o) => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
      if (req.url === '/oauth') {
        const f = Object.fromEntries(new URLSearchParams(b));
        oauth.push({ secret: req.headers.secret_key, ...f });
        if (f.refresh_token !== current) return send({ error: -14014, error_name: 'Invalid refresh token' });
        issued++; current = 'RT' + issued;
        return send({ access_token: 'AT' + issued, refresh_token: current, expires_in: '90000' });
      }
      const body = JSON.parse(b);
      zns.push({ token: req.headers.access_token, body });
      send(znsReply ? znsReply(zns.length) : { error: 0, message: 'Success', data: { msg_id: 'm' + zns.length } });
    });
  });
  return new Promise((r) => srv.listen(0, '127.0.0.1', () => {
    const base = `http://127.0.0.1:${srv.address().port}`;
    r({ oauth, zns, base, setReply: (f) => { znsReply = f; }, current: () => current, close: () => new Promise((x) => srv.close(x)) });
  }));
}
function goZalo(fake, templates = 'otp_login=1001, otp_elevate=1002, test=1009') {
  Object.assign(process.env, { SMS_PROVIDER: 'zalo', SMS_ALLOW_LOCAL: '1', SMS_RETRY_MS: '5,5', ZALO_APP_ID: '123', ZALO_APP_SECRET: 'sec', ZALO_REFRESH_TOKEN: 'RT0',
    ZALO_ZNS_TEMPLATES: templates, ZALO_OAUTH_URL: fake.base + '/oauth', ZALO_API_URL: fake.base + '/zns' });
}
function client(base) {
  const jar = {};
  const call = async (method, url, body) => {
    const cookie = Object.entries(jar).filter(([, v]) => v).map(([k, v]) => `${k}=${v}`).join('; ');
    const res = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'clinic', ...(cookie ? { cookie } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
    for (const c of res.headers.getSetCookie()) { const kv = c.split(';')[0], i = kv.indexOf('='); jar[kv.slice(0, i)] = kv.slice(i + 1); }
    return { status: res.status, data: (res.headers.get('content-type') || '').includes('json') ? await res.json() : await res.text() };
  };
  return { get: (u) => call('GET', u), post: (u, b = {}) => call('POST', u, b) };
}
async function start(dataDir = tmp('zl-data-')) {
  const web = tmp('zl-web-');
  fs.writeFileSync(path.join(web, 'site.html'), '<!doctype html><html><head><meta charset="utf-8">\n<!--SITE_HEAD-->\n</head><body><div id="root"></div></body></html>');
  const p = createPlatform({ dataDir, modulesDir: tmp('zl-mods-'), webDir: web, log: () => {} });
  await new Promise((r) => p.server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${p.server.address().port}`;
  const stop = () => new Promise((r) => { p.server.close(() => { p.close(); r(); }); p.server.closeAllConnections?.(); });
  const sys = async () => { const c = client(base); assert.equal((await c.post('/api/platform/login', { username: 'sysadmin', password: process.env.PLATFORM_ADMIN_PASSWORD })).status, 200); return c; };
  return { p, base, dataDir, anon: client(base), stop, sys };
}

test('mã đăng nhập app người bệnh đi qua Zalo: làm mới token một lần, dùng lại token, token mới được lưu (khởi động lại vẫn dùng), -124 thì làm mới rồi gửi lại', async () => {
  resetEnv();
  const fake = await fakeZalo();
  goZalo(fake);
  let s = await start();
  try {
    const o = await s.anon.post('/api/patient/auth/otp', { phone: '0901111002' });
    assert.equal(o.status, 200, JSON.stringify(o.data));
    assert.equal(o.data.channel, 'zalo'); assert.equal(o.data.dev_code, undefined, 'gửi thật thì không trả mã');
    await waitFor(() => fake.zns.length === 1);
    assert.deepStrictEqual(fake.oauth, [{ secret: 'sec', refresh_token: 'RT0', app_id: '123', grant_type: 'refresh_token' }]);
    const m = fake.zns[0];
    assert.equal(m.token, 'AT1'); assert.equal(m.body.phone, '84901111002'); assert.equal(m.body.template_id, '1001'); assert.match(m.body.tracking_id, /^bd\d+$/);
    assert.deepStrictEqual(Object.keys(m.body.template_data).sort(), ['code', 'minutes']); assert.equal(m.body.mode, undefined);
    assert.equal((await s.anon.post('/api/patient/auth/verify', { phone: '0901111002', code: m.body.template_data.code })).status, 200, 'đăng nhập bằng mã nhận qua Zalo');

    assert.equal((await s.anon.post('/api/patient/auth/otp', { phone: '0901111003' })).status, 200);
    await waitFor(() => fake.zns.length === 2);
    assert.equal(fake.oauth.length, 1, 'token còn hạn: không làm mới'); assert.equal(fake.zns[1].token, 'AT1');

    const sys = await s.sys();
    const st = (await sys.get('/api/platform/sms/status')).data;
    assert.equal(st.channel, 'zalo'); assert.equal(st.live, true); assert.equal(st.ads_blocked, false);
    assert.equal(st.zalo.token.ok, true); assert.ok(st.zalo.unmapped.includes('appt_remind'));
    assert.equal(st.templates.find((x) => x.key === 'otp_login').zalo_id, '1001');
    const log = (await sys.get('/api/platform/sms/log')).data.items;
    assert.ok(log.length >= 2 && log.every((x) => x.provider === 'zalo' && x.status === 'sent' && x.segments === 1), JSON.stringify(log));
  } finally { await s.stop(); }

  // Khởi động lại trên cùng dữ liệu: access token đã lưu (mã hóa) vẫn dùng, không làm mới.
  s = await start(s.dataDir);
  try {
    // Zalo báo access token hết hạn ở lần đầu: làm mới bằng refresh token ĐÃ XOAY (RT1), gửi lại thành công.
    fake.setReply((n) => (n === 3 ? { error: -124, message: 'Access token is invalid' } : { error: 0, message: 'Success', data: { msg_id: 'm' + n } }));
    assert.equal((await s.anon.post('/api/patient/auth/otp', { phone: '0901111004' })).status, 200);
    await waitFor(() => fake.zns.length === 4);
    assert.equal(fake.zns[2].token, 'AT1', 'token đã lưu dùng được sau khởi động lại');
    assert.equal(fake.oauth.length, 2); assert.equal(fake.oauth[1].refresh_token, 'RT1');
    assert.equal(fake.zns[3].token, 'AT2');
    // Kiểm tra kết nối (admin): làm mới ngay, lưu token mới
    const sys = await s.sys();
    const ck = await sys.post('/api/platform/sms/zalo/check');
    assert.equal(ck.status, 200, JSON.stringify(ck.data)); assert.equal(fake.oauth.length, 3); assert.equal(fake.oauth[2].refresh_token, 'RT2');
  } finally { await s.stop(); await fake.close(); resetEnv(); }
});

test('kênh Zalo: mẫu chưa có mã Zalo thì 503 (không gửi SMS), tin quảng cáo tự soạn bị chặn, refresh token sai thì báo lỗi rõ', async () => {
  resetEnv();
  const fake = await fakeZalo();
  goZalo(fake, 'otp_login=1001');
  const s = await start();
  try {
    const sys = await s.sys();
    const t = await sys.post('/api/platform/sms/test', { phone: '0901111005' });
    assert.equal(t.status, 503); assert.match(t.data.error, /Chưa khai báo mẫu Zalo/);
    await s.p.createTenant({ code: 'PKZ', name: 'Phòng khám Zalo', plan_code: 'pro', owner_username: 'chu_pkz', owner_password: 'ChuPkz2026x!' });
    const gw = s.p.tenants.open('PKZ').app.ctx.platform.services.sms;
    assert.equal(gw.channel(), 'zalo');
    assert.throws(() => gw.send({ to: '0901111006', text: 'Khuyen mai', kind: 'ads', consent: true }, { tenant: 'PKZ' }), (e) => e.status === 400 && /chỉ gửi tin theo mẫu/.test(e.message));
    assert.equal(fake.zns.length, 0, 'không có tin nào tới Zalo');

    // Admin dán refresh token mới (sai): dùng ngay giá trị mới, máy giả từ chối, báo lỗi rõ ở trạng thái
    process.env.ZALO_REFRESH_TOKEN = 'RT-sai';
    const ck = await sys.post('/api/platform/sms/zalo/check');
    assert.equal(ck.status, 502); assert.match(ck.data.error, /Zalo OAuth -14014/);
    const st = (await sys.get('/api/platform/sms/status')).data;
    assert.equal(st.zalo.token.ok, false); assert.match(st.zalo.token.error, /Invalid refresh token/);
  } finally { await s.stop(); await fake.close(); resetEnv(); }
});
