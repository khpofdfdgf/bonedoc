// Cổng SMS dùng chung (platform/modules/sms.js + sms/lib.js): chuẩn hóa số, bỏ dấu, đếm đoạn, mẫu tin, luật tin quảng cáo,
// cách gọi eSMS / SpeedSMS / cổng HTTP riêng, gửi ngầm có thử lại, nhật ký không lưu số rõ / nội dung, trạng thái từ nhà cung cấp (DLR),
// giới hạn chống lạm dụng, mã OTP dùng chung, API admin hệ thống.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const crypto = require('node:crypto');

process.env.CLINIC_KEY = 'a'.repeat(64);
process.env.DEV_OTP = '1';
process.env.PLATFORM_ADMIN_PASSWORD = 'SysAdmin2026x';
const L = require('../platform/modules/sms/lib');
const { createPlatform } = require('../core/platform');

const SMS_ENV = ['SMS_PROVIDER', 'SMS_HTTP_URL', 'SMS_HTTP_SECRET', 'SMS_ALLOW_LOCAL', 'SMS_RETRY_MS', 'SMS_BRANDNAME', 'SMS_ESMS_API_KEY', 'SMS_ESMS_SECRET_KEY',
  'SMS_SPEEDSMS_TOKEN', 'SMS_PHONE_10MIN_MAX', 'SMS_PHONE_DAY_MAX', 'SMS_DAILY_MAX', 'SMS_TENANT_DAILY_MAX', 'PUBLIC_URL', 'SMS_ADS_OPTOUT', 'SMS_OTP_DAILY_MAX'];
const saved = Object.fromEntries(SMS_ENV.map((k) => [k, process.env[k]]));
const resetEnv = () => { for (const k of SMS_ENV) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; } };
const tmp = (p) => fs.mkdtempSync(path.join(process.env.KIROCREW_SCRATCH || os.tmpdir(), p));

test('sms lib: số điện thoại, bỏ dấu, đếm đoạn, mẫu tin, tin quảng cáo, cấu hình', () => {
  assert.equal(L.normPhone('+84 901 234 567'), '0901234567');
  assert.equal(L.normPhone('84901234567'), '0901234567');
  assert.ok(L.PHONE_RE.test('0901234567') && !L.PHONE_RE.test('0201234567') && !L.PHONE_RE.test('090123456'));
  assert.equal(L.maskPhone('0901234567'), '090****567');
  assert.equal(L.noAccent('Phòng khám Đa khoa Hòa Bình'), 'Phong kham Da khoa Hoa Binh');
  assert.deepEqual(L.segments('a'.repeat(160)), { unicode: false, length: 160, segments: 1 });
  assert.equal(L.segments('a'.repeat(161)).segments, 2);
  assert.equal(L.segments('Phòng khám').unicode, true);
  assert.equal(L.segments('ơ'.repeat(71)).segments, 2);
  assert.equal(L.segments('{}').length, 4, 'ký tự mở rộng GSM tính 2');
  const r = L.render('delivery_otp', { clinic: 'Phòng khám Hòa Bình\n<b>', code: '123456' });
  assert.equal(r.kind, 'otp');
  assert.equal(r.text, 'Ma nhan hang Phong kham Hoa Binh b: 123456. Chi doc ma nay cho nguoi giao khi da nhan du hang.');
  assert.throws(() => L.render('otp_login', { code: '1' }), /minutes/);
  assert.throws(() => L.render('constructor', {}), /Mẫu tin không có/);
  // giá trị điền mẫu đúng loại ký tự: tên phòng khám không chèn được đường dẫn / "%" / số lạ vào tin OTP
  assert.equal(L.render('delivery_otp', { clinic: 'PK Sao www.khuyenmai.vn GIAM 50% https://x.y/z', code: '12ab34' }).text,
    'Ma nhan hang PK Sao GIAM 50: 1234. Chi doc ma nay cho nguoi giao khi da nhan du hang.');
  assert.match(L.render('appt_remind', { clinic: 'PK', time: '08:30', date: '22/12/2026', phone: 'chưa có' }).text, /vui long goi phong kham\.$/);
  assert.match(L.render('appt_remind', { clinic: 'PK', time: '08:30', date: '22/12/2026', phone: '0243 111 222 (gio hanh chinh)' }).text, /goi 0243 111 222\.$/);
  assert.equal(L.render('survey_invite', { clinic: 'PK', link: 'https://bonedoc.vn/ks/ab12?t=9' }).text, 'PK moi ban danh gia chat luong dich vu tai: https://bonedoc.vn/ks/ab12?t=9');
  for (const bad of ['javascript:alert(1)', 'https://x.vn/ a', 'ftp://x.vn/a', 'https://' + 'a'.repeat(130) + '.vn/']) assert.throws(() => L.render('survey_invite', { clinic: 'PK', link: bad }), /link/, bad);
  assert.throws(() => L.render('delivery_otp', { clinic: '%%%', code: '1' }), /clinic/);
  assert.equal(L.adsText('[QC] Giam 20%', { now: new Date('2026-12-22T05:00:00Z'), consent: true }), '[QC] Giam 20%', 'nhãn [QC] đã có thì không thêm lần hai');
  for (const t of Object.values(L.TEMPLATES)) { assert.ok(L.KINDS.includes(t.kind)); assert.equal(L.segments(t.text).unicode, false, 'mẫu không dấu: ' + t.text); }
  // tin quảng cáo
  const noon = new Date('2026-12-22T05:00:00Z'), night = new Date('2026-12-22T15:30:00Z');   // 12:00 và 22:30 giờ VN
  assert.equal(L.adsText('Uu dai kham suc khoe', { now: noon, consent: true }), 'QC Uu dai kham suc khoe');
  assert.equal(L.adsText('QC Uu dai', { now: noon, consent: true }), 'QC Uu dai');
  assert.throws(() => L.adsText('x', { now: noon }), /đồng ý/);
  assert.throws(() => L.adsText('x', { now: night, consent: true }), /7:00 đến 22:00/);
  assert.equal(L.vnParts(new Date('2026-12-21T17:30:00Z')).day, '2026-12-22', 'ngày theo giờ VN');
  // cấu hình
  assert.deepEqual(L.config({}).provider, 'mock');
  assert.equal(L.config({ SMS_PROVIDER: 'esms' }).live, false, 'thiếu khóa thì chưa chạy thật');
  assert.deepEqual(L.config({ SMS_PROVIDER: 'esms' }).missing, ['SMS_ESMS_API_KEY', 'SMS_ESMS_SECRET_KEY', 'SMS_BRANDNAME']);
  assert.equal(L.config({ SMS_PROVIDER: 'constructor' }).provider, 'mock');
  assert.equal(L.config({ SMS_PROVIDER: 'speedsms', SMS_SPEEDSMS_TOKEN: 't' }).live, true);
  assert.ok(L.httpUrlOk('https://sms.example.vn/send', {}));
  assert.ok(!L.httpUrlOk('http://sms.example.vn/send', { allowLocal: true }));
  assert.ok(L.httpUrlOk('http://127.0.0.1:9/x', { allowLocal: true, prod: false }));
  assert.ok(!L.httpUrlOk('http://127.0.0.1:9/x', { allowLocal: true, prod: true }));
  assert.ok(!L.httpUrlOk('https://u:p@sms.example.vn/', {}));
});

test('sms lib: cách gọi và đọc kết quả eSMS, SpeedSMS, cổng HTTP riêng; trạng thái (DLR)', () => {
  const msg = { to: '0901234567', text: 'Ma xac thuc 123456', unicode: false, ref: 'bd7', callback: 'https://bonedoc.vn/api/platform/public/sms/dlr/esms/t' };
  const e = L.PROVIDERS.esms.request({ esms_api_key: 'K', esms_secret_key: 'S', brandname: 'BONEDOC', sandbox: true }, msg);
  assert.equal(e.url, 'https://rest.esms.vn/MainService.svc/json/SendMultipleMessage_V4_post_json/');
  assert.deepEqual(JSON.parse(e.init.body), { ApiKey: 'K', SecretKey: 'S', Phone: '0901234567', Content: 'Ma xac thuc 123456', Brandname: 'BONEDOC', SmsType: '2', IsUnicode: '0', RequestId: 'bd7', CallbackUrl: msg.callback, Sandbox: '1' });
  assert.deepEqual(L.PROVIDERS.esms.parse(200, '{"CodeResult":"100","SMSID":"abc"}'), { ok: true, id: 'abc' });
  assert.equal(L.PROVIDERS.esms.parse(200, '{"CodeResult":"146","ErrorMessage":"Sai template Brandname CSKH"}').ok, false);
  assert.equal(L.PROVIDERS.esms.parse(200, '{"CodeResult":"146"}').retry, false);
  assert.equal(L.PROVIDERS.esms.parse(503, '').retry, true);
  assert.deepEqual(L.PROVIDERS.esms.dlr({ SMSID: 'abc', SendStatus: '5', SendSuccess: '1', SendFailed: '0', TotalPrice: '350.0000' }), { id: 'abc', status: 'delivered', cost: 350 });
  assert.equal(L.PROVIDERS.esms.dlr({ SMSID: 'abc', SendStatus: '5', SendSuccess: '0', SendFailed: '1' }).status, 'failed');
  assert.equal(L.PROVIDERS.esms.dlr({ SMSID: 'abc', SendStatus: '2' }).status, null, 'chưa có kết quả cuối');
  const s = L.PROVIDERS.speedsms.request({ speedsms_token: 'TOK', brandname: null }, msg);
  assert.equal(s.url, 'https://api.speedsms.vn/index.php/sms/send');
  assert.equal(s.init.headers.Authorization, 'Basic ' + Buffer.from('TOK:x').toString('base64'));
  assert.deepEqual(JSON.parse(s.init.body), { to: ['84901234567'], content: 'Ma xac thuc 123456', sms_type: 4, sender: '' });
  assert.equal(JSON.parse(L.PROVIDERS.speedsms.request({ speedsms_token: 'TOK', brandname: 'BONEDOC' }, msg).init.body).sms_type, 3);
  assert.deepEqual(L.PROVIDERS.speedsms.parse(200, '{"status":"success","code":"00","data":{"tranId":99,"totalSMS":1,"totalPrice":600}}'), { ok: true, id: '99', cost: 600 });
  assert.equal(L.PROVIDERS.speedsms.parse(200, '{"status":"error","code":"007","message":"x"}').ok, false);
  const h = L.PROVIDERS.http.request({ http_url: 'https://sms.example.vn/send', http_secret: 'sec' }, msg, 1700000000000);
  const sig = crypto.createHmac('sha256', 'sec').update('1700000000.' + h.init.body).digest('hex');
  assert.equal(h.init.headers['X-Bonedoc-Signature'], sig);
  assert.equal(h.init.headers['X-Bonedoc-Timestamp'], '1700000000');
  assert.deepEqual(L.PROVIDERS.http.dlr({ id: 'z', status: 'delivered' }), { id: 'z', status: 'delivered', cost: null });
  assert.equal(L.PROVIDERS.http.dlr({ id: 'z', status: 'weird' }), null);
});

async function start() {
  const p = createPlatform({ dataDir: tmp('sms-data-'), webDir: tmp('sms-web-'), publicDir: '', modulesDir: tmp('sms-mods-'), log: () => {} });
  await new Promise((r) => p.server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${p.server.address().port}`;
  p.createTenant({ code: 'PKS', name: 'PK Sao', plan_code: 'standard', owner_username: 'chu_s' }, null, '127.0.0.1');
  const sms = p.tenants.open('PKS').app.ctx.platform.services.sms;
  const jar = {};
  const call = async (method, url, body, headers = {}) => {
    const res = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'clinic', cookie: jar.c || '', ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
    const sc = res.headers.getSetCookie?.()[0]; if (sc) jar.c = sc.split(';')[0];
    const type = res.headers.get('content-type') || '';
    return { status: res.status, data: type.includes('json') ? await res.json() : await res.text() };
  };
  const stop = () => new Promise((r) => { p.server.close(() => { p.close(); r(); }); p.server.closeAllConnections?.(); });
  return { p, base, sms, call, stop };
}
function fakeProvider(reply) {
  const got = [];
  const srv = http.createServer((req, res) => {
    let b = ''; req.on('data', (c) => { b += c; });
    req.on('end', () => { got.push({ headers: req.headers, body: b }); const [st, body] = reply(got.length); res.writeHead(st, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(body)); });
  });
  return new Promise((r) => srv.listen(0, '127.0.0.1', () => r({ got, url: `http://127.0.0.1:${srv.address().port}/send`, close: () => new Promise((x) => srv.close(x)) })));
}

test('sms: mô phỏng khi chưa cấu hình (không chạy thật): ghi nhật ký không có số rõ / nội dung, có hộp tin thử', async () => {
  resetEnv();
  const s = await start();
  try {
    const r = s.sms.send({ to: '+84901234567', template: 'delivery_otp', vars: { clinic: 'PK Sao', code: '654321' } }, { tenant: 'pks', ref: 'delivery:1' });
    assert.equal(r.ok, true); assert.equal(r.mock, true); assert.equal(r.segments, 1);
    const ob = s.sms.mockOutbox().at(-1);
    assert.equal(ob.to, '0901234567'); assert.match(ob.text, /654321/); assert.equal(ob.tenant, 'PKS');
    const row = s.p.pdb.get('SELECT * FROM sms_log WHERE id = ?', r.id);
    assert.equal(row.status, 'mock'); assert.equal(row.payload_enc, null); assert.equal(row.phone_mask, '090****567'); assert.equal(row.tenant_code, 'PKS'); assert.equal(row.kind, 'otp');
    assert.ok(!JSON.stringify(row).includes('0901234567') && !JSON.stringify(row).includes('654321'), 'nhật ký không có số rõ / mã');
    // kiểm đầu vào
    for (const bad of [{ to: '12345', template: 'test', vars: { time: '1' } }, { to: '0901234567', template: 'khong_co' }, { to: '0901234567', text: 'x', kind: 'otp' }, { to: '0901234567', kind: 'notice', text: '   ' },
      { to: '0901234567', kind: 'notice', text: 'a'.repeat(500) }, { to: '0901234567', kind: 'ads', text: 'Uu dai' }])
      assert.throws(() => s.sms.send(bad), (e) => e.status === 400 || e.status === 409, JSON.stringify(bad));
    // tin chăm sóc khách hàng tự soạn bị từ chối (chỉ mẫu đã đăng ký): không có quảng cáo trá hình qua loại notice
    assert.throws(() => s.sms.send({ to: '0901234568', kind: 'notice', text: 'Giảm 50% gói khám' }), (e) => e.status === 400 && /mẫu tin/.test(e.message));
    assert.throws(() => s.sms.send({ to: '0901234568', kind: 'otp', text: '123456' }), (e) => e.status === 400);
  } finally { await s.stop(); resetEnv(); }
});

test('sms: giới hạn chống lạm dụng theo số, theo phòng khám, toàn hệ thống', async () => {
  resetEnv();
  process.env.SMS_PHONE_10MIN_MAX = '2'; process.env.SMS_TENANT_DAILY_MAX = '3'; process.env.SMS_DAILY_MAX = '5';
  const s = await start();
  try {
    const one = (to, tenant) => s.sms.send({ to, template: 'test', vars: { time: '10:00' } }, { tenant });
    one('0901000001'); one('0901000001');
    assert.throws(() => one('0901000001'), (e) => e.status === 429 && /10 phút/.test(e.message));
    one('0901000002', 'PKS'); one('0901000003', 'PKS'); one('0901000004', 'PKS');
    assert.throws(() => one('0901000005', 'PKS'), (e) => e.status === 429 && /Phòng khám/.test(e.message));
    assert.throws(() => one('0901000006'), (e) => e.status === 429 && /Hệ thống/.test(e.message));
  } finally { await s.stop(); resetEnv(); }
});

test('sms: nhà cung cấp thật (cổng HTTP riêng, máy giả): gửi ngầm có chữ ký, xóa nội dung sau khi gửi, thử lại khi lỗi mạng / 5xx, trạng thái DLR', async () => {
  resetEnv();
  let mode = 'ok';
  const fp = await fakeProvider((n) => (mode === 'ok' ? [200, { ok: true, id: 'P' + n }] : mode === '500' ? [500, { error: 'tạm lỗi' }] : [400, { ok: false, error: 'sai mẫu cho số 0901234569' }]));
  Object.assign(process.env, { SMS_PROVIDER: 'http', SMS_HTTP_URL: fp.url, SMS_HTTP_SECRET: 'bimat', SMS_ALLOW_LOCAL: '1', SMS_RETRY_MS: '5,5', PUBLIC_URL: 'https://bonedoc.vn' });
  const s = await start();
  try {
    assert.equal(s.sms.live(), true);
    const r = s.sms.send({ to: '0901234567', template: 'otp_trial', vars: { code: '111222', minutes: 5 } });
    assert.equal(r.mock, false);
    assert.equal(s.p.pdb.get('SELECT status FROM sms_log WHERE id = ?', r.id).status, 'queued');
    await s.sms.drain();
    const row = s.p.pdb.get('SELECT * FROM sms_log WHERE id = ?', r.id);
    assert.equal(row.status, 'sent', JSON.stringify(row)); assert.equal(row.provider_id, 'P1'); assert.equal(row.payload_enc, null); assert.equal(row.attempts, 1);
    const g = fp.got[0], body = JSON.parse(g.body);
    assert.deepEqual([body.to, body.id], ['0901234567', 'bd' + r.id]); assert.match(body.text, /111222/);
    assert.equal(g.headers['x-bonedoc-signature'], crypto.createHmac('sha256', 'bimat').update(g.headers['x-bonedoc-timestamp'] + '.' + g.body).digest('hex'));
    assert.match(body.callback, /^https:\/\/bonedoc\.vn\/api\/platform\/public\/sms\/dlr\/http\/[0-9a-f]{40}$/);
    // DLR: đúng khóa thì cập nhật, sai khóa 404
    const dlr = new URL(body.callback).pathname;
    assert.equal((await s.call('POST', dlr.replace(/[0-9a-f]{40}$/, '0'.repeat(40)), { id: 'P1', status: 'delivered' })).status, 404);
    assert.equal((await s.call('POST', dlr, { id: 'P1', status: 'delivered' }, { 'X-Requested-With': '' })).status, 200);
    assert.equal(s.p.pdb.get('SELECT status FROM sms_log WHERE id = ?', r.id).status, 'delivered');
    // 5xx: thử lại 2 lần rồi failed; 400: failed ngay; nội dung luôn bị xóa
    mode = '500';
    const r2 = s.sms.send({ to: '0901234568', template: 'test', vars: { time: '1' } });
    await s.sms.drain();
    let x = s.p.pdb.get('SELECT * FROM sms_log WHERE id = ?', r2.id);
    assert.deepEqual([x.status, x.attempts, x.payload_enc], ['failed', 3, null]);
    mode = '400';
    const r3 = s.sms.send({ to: '0901234569', template: 'test', vars: { time: '1' } });
    await s.sms.drain();
    x = s.p.pdb.get('SELECT * FROM sms_log WHERE id = ?', r3.id);
    assert.deepEqual([x.status, x.attempts, x.payload_enc], ['failed', 1, null]); assert.match(x.error, /sai mẫu/);
    assert.ok(!x.error.includes('0901234569'), 'che dãy số trong lỗi của nhà cung cấp');
    // cổng http thường (không https) bị từ chối khi không cho phép máy cục bộ
    delete process.env.SMS_ALLOW_LOCAL; mode = 'ok';
    const r4 = s.sms.send({ to: '0901234560', template: 'test', vars: { time: '1' } });
    await s.sms.drain();
    assert.match(s.p.pdb.get('SELECT error FROM sms_log WHERE id = ?', r4.id).error, /https/);
  } finally { await s.stop(); await fp.close(); resetEnv(); }
});

test('sms: DLR của eSMS (GET) cập nhật trạng thái và cước', async () => {
  resetEnv();
  Object.assign(process.env, { SMS_PROVIDER: 'esms', SMS_ESMS_API_KEY: 'k', SMS_ESMS_SECRET_KEY: 's', SMS_BRANDNAME: 'BONEDOC', PUBLIC_URL: 'https://bonedoc.vn' });
  const s = await start();
  try {
    const st = s.sms.status();
    assert.equal(st.live, true); assert.equal(st.dlr_method, 'GET');
    const p = new URL(st.callback_url).pathname;
    s.p.pdb.run("INSERT INTO sms_log(created_at, kind, phone_hash, phone_mask, segments, provider, provider_id, status) VALUES (?, 'otp', 'h', '090****567', 1, 'esms', 'E1', 'sent')", new Date().toISOString());
    const r = await s.call('GET', `${p}?SMSID=E1&SendFailed=0&SendStatus=5&SendSuccess=1&TotalPrice=350.0000&TotalReceiver=1&TotalSent=1&TypeId=2`);
    assert.equal(r.status, 200);
    const row = s.p.pdb.get("SELECT status, cost, dlr_at FROM sms_log WHERE provider_id = 'E1'");
    assert.deepEqual([row.status, row.cost], ['delivered', 350]); assert.ok(row.dlr_at);
    assert.equal((await s.call('GET', `${p}?SMSID=KHONGCO&SendStatus=5&SendSuccess=1`)).data.ignored, true);
    await s.call('GET', `${p}?SMSID=E1&SendStatus=5&SendSuccess=1&TotalPrice=999999`);
    assert.equal(s.p.pdb.get("SELECT cost FROM sms_log WHERE provider_id = 'E1'").cost, 350, 'cước chỉ ghi một lần, không bị ghi đè');
  } finally { await s.stop(); resetEnv(); }
});

test('sms: mã OTP dùng chung (gửi, chờ gửi lại, sai còn lượt, đúng dùng một lần)', async () => {
  resetEnv();
  const s = await start();
  try {
    const r = s.sms.otp.send({ phone: '0901234567', purpose: 'trial', ip: '1.2.3.4' });
    assert.equal(r.ok, true); assert.match(r.dev_code, /^\d{6}$/); assert.equal(r.phone_masked, '090****567');
    assert.throws(() => s.sms.otp.send({ phone: '0901234567', purpose: 'trial' }), (e) => e.status === 429 && e.extra?.resend_in > 0);
    assert.throws(() => s.sms.otp.verify({ phone: '0901234567', purpose: 'trial', code: '000000' === r.dev_code ? '111111' : '000000' }), (e) => e.status === 400 && e.extra?.tries_left === 4);
    assert.throws(() => s.sms.otp.verify({ phone: '0901234567', purpose: 'khac', code: r.dev_code }), (e) => e.status === 400, 'mục đích khác không dùng được');
    assert.equal(s.sms.otp.verify({ phone: '+84 901 234 567', purpose: 'trial', code: r.dev_code }), true);
    assert.throws(() => s.sms.otp.verify({ phone: '0901234567', purpose: 'trial', code: r.dev_code }), (e) => e.status === 400, 'mã đã dùng');
    const row = s.p.pdb.get('SELECT * FROM sms_otp ORDER BY id DESC LIMIT 1');
    assert.ok(!JSON.stringify(row).includes(r.dev_code) && !JSON.stringify(row).includes('0901234567'));
    assert.throws(() => s.sms.otp.send({ phone: '0901234567', purpose: 'trial', template: 'test' }), (e) => e.status === 400, 'chỉ mẫu loại otp');
  } finally { await s.stop(); resetEnv(); }
});

test('sms: API admin hệ thống (trạng thái, gửi thử, nhật ký che số, thống kê theo phòng khám) cần đăng nhập', async () => {
  resetEnv();
  const s = await start();
  try {
    for (const u of ['/api/platform/sms/status', '/api/platform/sms/log', '/api/platform/sms/usage']) assert.equal((await s.call('GET', u)).status, 401, u);
    assert.equal((await s.call('POST', '/api/platform/sms/test', { phone: '0901234567' })).status, 401);
    assert.equal((await s.call('POST', '/api/platform/login', { username: 'sysadmin', password: process.env.PLATFORM_ADMIN_PASSWORD })).status, 200);
    const st = (await s.call('GET', '/api/platform/sms/status')).data;
    assert.equal(st.provider, 'mock'); assert.equal(st.live, false); assert.ok(st.templates.some((t) => t.key === 'otp_login'));
    assert.ok(st.providers.some((x) => x.key === 'esms') && st.providers.some((x) => x.key === 'speedsms'));
    const t = await s.call('POST', '/api/platform/sms/test', { phone: '0912345678' });
    assert.equal(t.status, 200); assert.equal(t.data.mock, true);
    s.sms.send({ to: '0901234567', template: 'test', vars: { time: '1' } }, { tenant: 'PKS' });
    const lg = (await s.call('GET', '/api/platform/sms/log')).data.items;
    assert.equal(lg.length, 2); assert.ok(lg.every((x) => /\*{4}/.test(x.phone))); assert.ok(!JSON.stringify(lg).includes('0912345678'));
    assert.equal((await s.call('GET', '/api/platform/sms/log?tenant=pks')).data.items.length, 1);
    const us = (await s.call('GET', '/api/platform/sms/usage')).data;
    assert.match(us.month, /^\d{4}-\d{2}$/);
    assert.deepEqual(us.items.map((x) => [x.tenant_code, x.messages]).sort(), [['PKS', 1], [null, 1]].sort());
    assert.ok(s.p.pdb.all("SELECT action FROM platform_audit WHERE action = 'sms_test'").length === 1);
    // thống kê một phòng khám (cho trang của phòng khám / hóa đơn): tin mô phỏng không tính cước
    const u = s.sms.usage({ tenant: 'pks' });
    assert.deepEqual([u.tenant_code, u.messages, u.segments, u.mock, u.billable_segments], ['PKS', 1, 1, 1, 0]);
    s.p.pdb.run("INSERT INTO sms_log(created_at, tenant_code, kind, phone_hash, phone_mask, segments, provider, status) VALUES (?, 'PKS', 'notice', 'h', 'x', 2, 'esms', 'delivered')", new Date().toISOString());
    assert.equal(s.sms.usage({ tenant: 'PKS' }).billable_segments, 2);
    assert.equal(s.sms.usage({ tenant: 'PKS', month: '2001-01' }).messages, 0);
  } finally { await s.stop(); resetEnv(); }
});

test('sms: trần mã OTP riêng (không chặn tin khác); mã thử dev_code chỉ khi DEV_OTP=1', async () => {
  resetEnv();
  process.env.SMS_OTP_DAILY_MAX = '2';
  const s = await start();
  try {
    s.sms.otp.send({ phone: '0901000011', purpose: 'trial' });
    s.sms.otp.send({ phone: '0901000012', purpose: 'trial' });
    assert.throws(() => s.sms.otp.send({ phone: '0901000013', purpose: 'trial' }), (e) => e.status === 429 && /mã xác thực/.test(e.message));
    assert.equal(s.sms.send({ to: '0901000014', template: 'test', vars: { time: '1' } }).ok, true, 'hết trần OTP vẫn gửi được tin khác');
    assert.equal(s.sms.status().last_24h.otp, 2);
    process.env.SMS_OTP_DAILY_MAX = '100'; delete process.env.DEV_OTP;
    assert.equal(s.sms.otp.send({ phone: '0901000015', purpose: 'trial' }).dev_code, undefined, 'không bật DEV_OTP thì không trả mã thử');
  } finally { process.env.DEV_OTP = '1'; await s.stop(); resetEnv(); }
});

test('sms: quảng cáo gửi thật phải có cách từ chối nhận (SMS_ADS_OPTOUT), tự thêm vào cuối tin', async (t) => {
  resetEnv();
  const fp = await fakeProvider((n) => [200, { ok: true, id: 'A' + n }]);
  Object.assign(process.env, { SMS_PROVIDER: 'http', SMS_HTTP_URL: fp.url, SMS_HTTP_SECRET: 'k', SMS_ALLOW_LOCAL: '1', SMS_RETRY_MS: '5,5' });
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-12-22T05:00:00Z') });   // 12:00 giờ Việt Nam
  const s = await start();
  try {
    assert.throws(() => s.sms.send({ to: '0901000021', kind: 'ads', text: 'Uu dai thang 12', consent: true }), (e) => e.status === 503 && /SMS_ADS_OPTOUT/.test(e.message));
    process.env.SMS_ADS_OPTOUT = 'Từ chối QC: soạn TC gửi 8079';
    s.sms.send({ to: '0901000021', kind: 'ads', text: 'Ưu đãi tháng 12', consent: true });
    await s.sms.drain();
    assert.equal(JSON.parse(fp.got.at(-1).body).text, 'QC Uu dai thang 12 Tu choi QC: soan TC gui 8079');
    assert.equal(s.sms.status().ads_blocked, false);
  } finally { t.mock.timers.reset(); await s.stop(); await fp.close(); resetEnv(); }
});