// Nhóm CH (Đợt 9): trang "Cấu hình hệ thống" của /platform (Đạt / Thiếu / Cảnh báo theo biến môi trường, không lộ giá trị)
// và thông tin công ty (GET / PUT, kiểm dạng, dịch vụ pctx.services.company).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

process.env.CLINIC_KEY = process.env.CLINIC_KEY || 'a'.repeat(64);
process.env.PLATFORM_ADMIN_PASSWORD = 'SysAdmin2026x';
const { createPlatform } = require('../core/platform');
const R = require('../platform/modules/readiness');

const tmp = (p) => fs.mkdtempSync(path.join(process.env.KIROCREW_SCRATCH || os.tmpdir(), p));
function client(base) {
  const jar = {};
  const call = async (method, url, body) => {
    const cookie = Object.entries(jar).filter(([, v]) => v).map(([k, v]) => `${k}=${v}`).join('; ');
    const res = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'clinic', ...(cookie ? { cookie } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
    for (const c of res.headers.getSetCookie()) { const kv = c.split(';')[0], i = kv.indexOf('='); jar[kv.slice(0, i)] = kv.slice(i + 1); }
    const type = res.headers.get('content-type') || '';
    return { status: res.status, data: type.includes('json') ? await res.json() : await res.text() };
  };
  return { get: (u) => call('GET', u), post: (u, b = {}) => call('POST', u, b), put: (u, b = {}) => call('PUT', u, b) };
}

let p, base, sys;
test.before(async () => {
  p = createPlatform({ dataDir: tmp('rd-data-'), modulesDir: tmp('rd-mods-'), log: () => {} });
  await new Promise((r) => p.server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${p.server.address().port}`;
  sys = client(base);
  assert.equal((await sys.post('/api/platform/login', { username: 'sysadmin', password: process.env.PLATFORM_ADMIN_PASSWORD })).status, 200);
});
test.after(async () => { await new Promise((r) => { p.server.close(() => { p.close(); r(); }); p.server.closeAllConnections?.(); }); });

// ---------- Đạt / Thiếu / Cảnh báo theo biến môi trường giả (không đụng process.env) ----------
const noService = { status: () => ({ live: false, missing: ['X'] }) };
const liveService = { status: () => ({ live: true, missing: [], ads_blocked: false }) };
const company = (o = {}) => ({ get: () => ({ name: '', tax_code: '', address: '', phone: '', email: '', ecommerce_notice: '', ...o }) });
const deps = (o = {}) => ({ keySource: () => 'CLINIC_KEY', sms: noService, email: noService, company: company(), dataDir: null, legalDir: path.join(__dirname, '..', 'docs', 'legal-keys'),
  demo: () => ({ users: 0, files: [], sysadminTemp: false }), ...o });
const by = (res, key) => res.rows.find((r) => r.key === key);

const GOOD = { NODE_ENV: 'production', HTTPS: '1', TRUST_PROXY: '1', CLINIC_KEY: 'k'.repeat(64), CLINIC_BACKUP_KEY: 'b'.repeat(64), PUBLIC_URL: 'https://bonedoc.example',
  PUSH_SUBJECT: 'mailto:quantri@bonedoc.vn', FINANCE_PAYGATE_SECRET: 's1', FINANCE_PAYGATE_MODE: 'live', FINANCE_BANK_WEBHOOK_SECRET: 's2', ZALO_OA_TOKEN_PK001: 't', ZALO_OA_SECRET_PK001: 's' };

test('môi trường trống: các dòng chính Thiếu, có cách sửa và tên biến', () => {
  const res = R.evaluate({}, deps());
  for (const k of ['node_env', 'backup_key', 'public_url', 'push_subject', 'sms', 'email', 'payment', 'zalo', 'company']) assert.equal(by(res, k).status, 'missing', k);
  assert.equal(by(res, 'https').status, 'warn');
  assert.equal(by(res, 'dev_otp').status, 'ok');
  assert.equal(res.ready, false);
  assert.match(by(res, 'node_env').fix, /NODE_ENV=production/);
  assert.deepEqual(by(res, 'backup_key').env, ['CLINIC_BACKUP_KEY']);
  assert.equal(res.summary.ok + res.summary.missing + res.summary.warn, res.rows.length);
});

test('môi trường đủ: các dòng cấu hình Đạt', () => {
  const res = R.evaluate(GOOD, deps({ sms: liveService, email: liveService, company: company({ name: 'Cty', tax_code: '0312345678', address: 'HN', phone: '0912345678', email: 'a@b.vn', ecommerce_notice: '123/TB' }) }));
  for (const k of ['node_env', 'https', 'trust_proxy', 'key_source', 'backup_key', 'public_url', 'push_subject', 'sms', 'email', 'payment', 'zalo', 'company', 'demo_accounts', 'dev_otp'])
    assert.equal(by(res, k).status, 'ok', `${k}: ${by(res, k).detail}`);
  assert.equal(by(res, 'legal').status, 'warn', 'luật sư chưa duyệt thì cảnh báo');
  assert.equal(res.summary.missing, 0);
  assert.equal(res.ready, true);
});

test('từng dòng: Cảnh báo ở các trường hợp nửa vời', () => {
  const s = (env, d, k) => by(R.evaluate({ ...GOOD, ...env }, deps(d)), k).status;
  assert.equal(s({ TRUST_PROXY: undefined }, {}, 'trust_proxy'), 'warn', 'sau HTTPS mà chưa TRUST_PROXY');
  assert.equal(s({ PUBLIC_URL: 'http://bonedoc.example' }, {}, 'public_url'), 'warn');
  assert.equal(s({ PUBLIC_URL: 'ten-mien' }, {}, 'public_url'), 'missing');
  assert.equal(s({ PUSH_SUBJECT: 'mailto:admin@example.invalid' }, {}, 'push_subject'), 'warn');
  assert.equal(s({ CLINIC_BACKUP_KEY: 'xyz' }, {}, 'backup_key'), 'warn');
  assert.equal(s({ CLINIC_BACKUP_KEY: GOOD.CLINIC_KEY }, {}, 'backup_key'), 'warn', 'trùng khóa chủ');
  assert.equal(s({ FINANCE_PAYGATE_MODE: undefined }, {}, 'payment'), 'warn');
  assert.equal(s({ ZALO_OA_SECRET_PK001: undefined }, {}, 'zalo'), 'warn');
  assert.equal(s({ DEV_OTP: '1' }, {}, 'dev_otp'), 'warn');
  assert.equal(s({ PATIENT_OTP_MOCK: '1' }, {}, 'dev_otp'), 'warn');
  assert.equal(s({}, { company: company({ name: 'Cty', tax_code: '0312345678', address: 'HN', phone: '0912345678', email: 'a@b.vn' }) }, 'company'), 'warn', 'thiếu số thông báo Bộ Công Thương');
  assert.equal(s({}, { company: company({ name: 'Cty' }) }, 'company'), 'missing');
  assert.equal(s({}, { sms: { status: () => ({ live: true, ads_blocked: true }) } }, 'sms'), 'warn');
  assert.equal(s({}, { demo: () => ({ users: 3, files: [], sysadminTemp: false }) }, 'demo_accounts'), 'missing');
  assert.equal(s({}, { demo: () => ({ users: 0, files: ['admin-initial-password.txt'], sysadminTemp: false }) }, 'demo_accounts'), 'missing');
  assert.equal(s({}, { demo: () => ({ users: 0, files: [], sysadminTemp: true }) }, 'demo_accounts'), 'missing');
  assert.equal(s({ NODE_ENV: 'development', HTTPS: undefined, PUBLIC_URL: undefined }, {}, 'https'), 'warn');
  assert.equal(s({ NODE_ENV: 'production', HTTPS: undefined, PUBLIC_URL: undefined }, {}, 'https'), 'missing');
});

test('nguồn khóa chủ: biến môi trường, tệp ở thư mục nhà (cảnh báo), tệp riêng, tệp trong thư mục dữ liệu', () => {
  const k = (env, src, dataDir) => by(R.evaluate({ ...GOOD, ...env }, deps({ keySource: () => src, dataDir })), 'key_source');
  assert.equal(k({}, 'CLINIC_KEY').status, 'ok');
  const home = k({ CLINIC_KEY_FILE: undefined }, path.join(os.homedir(), '.clinic', 'secret.key'));
  assert.equal(home.status, 'warn');
  assert.match(home.detail, /Thùng rác|bị xóa/);
  assert.match(home.fix, /nơi riêng/);
  assert.equal(k({ CLINIC_KEY_FILE: 'D:\\khoa\\secret.key' }, 'D:\\khoa\\secret.key', 'D:\\bonedoc\\data').status, 'ok');
  const dd = path.join(os.tmpdir(), 'dd-x');
  assert.equal(k({ CLINIC_KEY_FILE: path.join(dd, 'secret.key') }, path.join(dd, 'secret.key'), dd).status, 'warn');
  assert.equal(R.evaluate({}, deps({ keySource: () => { throw new Error('x'); } })).rows.find((r) => r.key === 'key_source').status, 'missing');
  for (const x of [home, k({}, 'CLINIC_KEY')]) assert.ok(!JSON.stringify(x).includes(os.homedir()), 'không trả đường dẫn thư mục nhà');
});

test('không lộ giá trị bí mật của biến môi trường', () => {
  const secrets = { CLINIC_KEY: 'KHOA-CHU-BI-MAT', CLINIC_BACKUP_KEY: 'KHOA-SAO-LUU-BI-MAT', FINANCE_PAYGATE_SECRET: 'CONG-TT-BI-MAT', FINANCE_BANK_WEBHOOK_SECRET: 'NGAN-HANG-BI-MAT',
    ZALO_OA_TOKEN_PK001: 'ZALO-TOKEN-BI-MAT', ZALO_OA_SECRET_PK001: 'ZALO-KHOA-BI-MAT', ZALO_WEBHOOK_SECRET: 'ZALO-HOOK-BI-MAT', SMS_ESMS_SECRET_KEY: 'SMS-BI-MAT', SMTP_PASS: 'SMTP-BI-MAT',
    PUBLIC_URL: 'https://ten-mien-rieng.example', PUSH_SUBJECT: 'mailto:rieng@ten-mien-rieng.example' };
  const out = JSON.stringify(R.evaluate({ ...GOOD, ...secrets }, deps()));
  for (const v of Object.values(secrets)) assert.ok(!out.includes(v), `lộ giá trị ${v}`);
});

test('đếm khóa pháp lý chờ luật sư từ docs/legal-keys', () => {
  const dir = tmp('lk-');
  fs.writeFileSync(path.join(dir, 'a.json'), JSON.stringify({ keys: [{ key: 'x', status: 'cần luật sư xác nhận' }, { key: 'y', status: 'không cần luật sư' }, { key: 'z', status: 'đã xác nhận' }], texts_pending_lawyer: ['t1', 't2'] }));
  fs.writeFileSync(path.join(dir, 'b.json'), JSON.stringify([{ status: 'CẦN LUẬT SƯ duyệt' }]));
  fs.writeFileSync(path.join(dir, 'hong.json'), '{ không phải json');
  assert.deepEqual(R.legalPending(dir), { files: 2, keys: 2, texts: 2 });
  assert.ok(R.legalPending(path.join(dir, 'khong-co')).unreadable);
  const real = R.legalPending(path.join(__dirname, '..', 'docs', 'legal-keys'));
  assert.ok(real.files >= 10 && real.keys > 0, JSON.stringify(real));
});

// ---------- API ----------
test('chỉ admin hệ thống gọi được readiness và company', async () => {
  const anon = client(base);
  for (const [m, u] of [['get', '/api/platform/readiness'], ['get', '/api/platform/company']]) assert.equal((await anon[m](u)).status, 401, u);
  assert.equal((await anon.put('/api/platform/company', { name: 'x' })).status, 401);
  const r = await sys.get('/api/platform/readiness');
  assert.equal(r.status, 200);
  assert.ok(Array.isArray(r.data.rows) && r.data.rows.length >= 14);
  for (const x of r.data.rows) assert.ok(['ok', 'missing', 'warn'].includes(x.status) && x.label && x.detail !== undefined, JSON.stringify(x));
  assert.equal(r.data.rows.find((x) => x.key === 'sms').status, 'missing', 'SMS đang mô phỏng');
  assert.ok(!JSON.stringify(r.data).includes(process.env.CLINIC_KEY), 'không lộ khóa chủ');
  assert.equal(r.data.rows.find((x) => x.key === 'key_source').status, 'ok');
});

test('thông tin công ty: GET / PUT, kiểm dạng, nhật ký nền tảng, dịch vụ company.get()', async () => {
  const g0 = (await sys.get('/api/platform/company')).data;
  assert.equal(g0.complete, false);
  assert.deepEqual(Object.keys(g0.values).sort(), ['address', 'ecommerce_notice', 'email', 'name', 'phone', 'tax_code']);
  const bad = async (body, field) => { const r = await sys.put('/api/platform/company', body); assert.equal(r.status, 400, JSON.stringify(body)); assert.equal(r.data.field, field); };
  await bad({ tax_code: '12345' }, 'tax_code');
  await bad({ tax_code: '03123456789' }, 'tax_code');
  await bad({ tax_code: 'ABCDEFGHIJ' }, 'tax_code');
  await bad({ email: 'sai' }, 'email');
  await bad({ phone: '123' }, 'phone');
  await bad({ name: 'x'.repeat(201) }, 'name');
  await bad({ website: 'x' }, 'website');
  await bad({ name: 5 }, 'name');
  const ok = await sys.put('/api/platform/company', { name: ' Công ty TNHH Bonedoc ', tax_code: '0312345678', address: '1 Lê Lợi, Quận 1', phone: '+84 912 345 678', email: 'lienhe@bonedoc.vn', ecommerce_notice: '' });
  assert.equal(ok.status, 200, JSON.stringify(ok.data));
  assert.deepEqual(ok.data.changed.sort(), ['address', 'email', 'name', 'phone', 'tax_code']);
  assert.equal(ok.data.values.name, 'Công ty TNHH Bonedoc');
  assert.equal(ok.data.values.phone, '0912345678');
  assert.equal(ok.data.complete, true);
  assert.equal((await sys.put('/api/platform/company', { tax_code: '0312345678-001' })).data.values.tax_code, '0312345678001', 'MST 13 số có gạch');
  assert.equal((await sys.put('/api/platform/company', { phone: '1900 1234' })).status, 200, 'tổng đài 1900');
  const rd = (await sys.get('/api/platform/readiness')).data;
  assert.equal(rd.rows.find((x) => x.key === 'company').status, 'warn', 'đủ thông tin chính, thiếu số thông báo');
  await sys.put('/api/platform/company', { ecommerce_notice: 'Đã thông báo số 123/TB-BCT' });
  assert.equal((await sys.get('/api/platform/readiness')).data.rows.find((x) => x.key === 'company').status, 'ok');
  // nhật ký nền tảng
  const au = p.pdb.all("SELECT * FROM platform_audit WHERE action = 'update_company' ORDER BY id");
  assert.ok(au.length >= 3);
  assert.equal(JSON.parse(au[0].detail).after.tax_code, '0312345678');
  assert.equal(au[0].username, 'sysadmin');
  // đổi thành rỗng thì quay về khóa pháp lý (không có) -> trống
  await sys.put('/api/platform/company', { phone: '' });
  assert.equal((await sys.get('/api/platform/company')).data.values.phone, '');
});

test('pctx.services.company.get() có trong nền tảng và đọc đúng giá trị đã lưu', async () => {
  // dịch vụ đăng ký ở pservices; phòng khám đọc qua ctx.platform.services. Mở một phòng khám để kiểm.
  p.createTenant({ code: 'PKR', name: 'Phòng khám R', plan_code: 'pro', owner_username: 'chu', owner_password: 'Demo@12345' });
  const svc = p.tenants.open('PKR').app.ctx.platform.services.company;
  assert.equal(typeof svc.get, 'function');
  const c = svc.get();
  assert.equal(c.name, 'Công ty TNHH Bonedoc');
  assert.equal(c.tax_code, '0312345678001');
  assert.equal(c.phone, '');
  assert.deepEqual(Object.keys(c).sort(), ['address', 'ecommerce_notice', 'email', 'name', 'phone', 'tax_code']);
});

test('tài khoản mẫu: phát hiện tên đăng nhập mẫu và tệp mật khẩu ban đầu', async () => {
  const d = (await sys.get('/api/platform/readiness')).data.rows.find((x) => x.key === 'demo_accounts');
  assert.equal(d.status, 'ok', d.detail);   // PKR có chủ tên 'chu' (không phải tên mẫu), chưa có tệp mật khẩu
  p.createTenant({ code: 'PKD', name: 'Phòng khám D', plan_code: 'pro', owner_username: 'chu_pk', owner_password: 'Demo@12345' });
  const d2 = (await sys.get('/api/platform/readiness')).data.rows.find((x) => x.key === 'demo_accounts');
  assert.equal(d2.status, 'missing');
  assert.match(d2.detail, /1 tài khoản mẫu/);
  assert.ok(!JSON.stringify(d2).includes('Demo@12345'));
});

test('DEV_OTP và PATIENT_OTP_MOCK qua API: đọc biến thật, trả có / không', async () => {
  const saved = { DEV_OTP: process.env.DEV_OTP, PATIENT_OTP_MOCK: process.env.PATIENT_OTP_MOCK };
  try {
    process.env.DEV_OTP = '1';
    assert.equal((await sys.get('/api/platform/readiness')).data.rows.find((x) => x.key === 'dev_otp').status, 'warn');
    delete process.env.DEV_OTP; delete process.env.PATIENT_OTP_MOCK;
    assert.equal((await sys.get('/api/platform/readiness')).data.rows.find((x) => x.key === 'dev_otp').status, 'ok');
  } finally { for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } }
});
