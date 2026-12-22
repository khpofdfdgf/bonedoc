// Đợt 6, nhóm PM: trang web phần mềm /phan-mem (meta, sitemap), API công khai (gói, thông tin đơn vị, đăng ký dùng thử),
// API admin hệ thống xử lý đăng ký (platform/modules/marketing.js).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

process.env.CLINIC_KEY = 'a'.repeat(64);
process.env.PLATFORM_ADMIN_PASSWORD = 'SysAdmin2026x';
delete process.env.PUBLIC_URL;
const { createPlatform } = require('../core/platform');

const tmp = (p) => fs.mkdtempSync(path.join(process.env.KIROCREW_SCRATCH || os.tmpdir(), p));
function client(base) {
  const jar = {};
  const call = async (method, url, body) => {
    const cookie = Object.entries(jar).filter(([, v]) => v).map(([k, v]) => `${k}=${v}`).join('; ');
    const res = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'clinic', ...(cookie ? { cookie } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body) });
    for (const c of res.headers.getSetCookie()) { const kv = c.split(';')[0], i = kv.indexOf('='); jar[kv.slice(0, i)] = kv.slice(i + 1); }
    const type = res.headers.get('content-type') || '';
    return { status: res.status, data: type.includes('json') ? await res.json() : await res.text() };
  };
  return { get: (u) => call('GET', u), post: (u, b = {}) => call('POST', u, b), put: (u, b = {}) => call('PUT', u, b), del: (u) => call('DELETE', u) };
}
async function start() {
  const web = tmp('sw-web-');
  fs.writeFileSync(path.join(web, 'site.html'), '<!doctype html><html><head><meta charset="utf-8">\n<!--SITE_HEAD-->\n</head><body><div id="root"></div></body></html>');
  const p = createPlatform({ dataDir: tmp('sw-data-'), modulesDir: tmp('sw-mods-'), webDir: web, log: () => {} });
  await new Promise((r) => p.server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${p.server.address().port}`;
  const pub = client(base), sys = client(base);
  assert.equal((await sys.post('/api/platform/login', { username: 'sysadmin', password: process.env.PLATFORM_ADMIN_PASSWORD })).status, 200);
  const stop = () => new Promise((r) => { p.server.close(() => { p.close(); r(); }); p.server.closeAllConnections?.(); });
  return { p, base, pub, sys, stop };
}
const company = async (c) => (await c.get('/api/platform/public/company')).data;
const form = (o = {}, cv) => ({ full_name: 'Nguyễn Văn An', clinic_name: 'Phòng khám Hòa Bình', phone: '0901234567', email: 'An@Example.com', province: 'Đà Nẵng', branches: 2,
  message: 'Cần xem thử phần đặt lịch', consent: true, consent_version: cv, website: '', ...o });

test('gói công khai: chỉ gói đang bán, có nhãn tính năng, không có gói dùng thử và không lộ mã nội bộ', async () => {
  const t = await start();
  try {
    let r = await t.pub.get('/api/platform/public/plans');
    assert.equal(r.status, 200);
    assert.deepEqual(r.data.plans.map((x) => x.code), ['basic', 'standard', 'pro']);
    assert.ok(r.data.plans[0].features.some((f) => f.key === 'einvoice' && f.label === 'Hóa đơn điện tử'));
    assert.equal(r.data.plans[1].price_month, 1990000);
    assert.equal(r.data.trial_days, 30);
    const pro = r.data.plans[2];
    assert.equal(pro.max_partners, null);
    // Ngừng bán gói Chuẩn: biến mất khỏi danh sách công khai
    t.p.pdb.run("UPDATE plans SET active = 0 WHERE code = 'standard'");
    r = await t.pub.get('/api/platform/public/plans');
    assert.deepEqual(r.data.plans.map((x) => x.code), ['basic', 'pro']);
    assert.ok(!JSON.stringify(r.data).includes('standard'));
    const c = await company(t.pub);
    assert.ok(c.name && c.tax_code && c.consent_version);
  } finally { await t.stop(); }
});

test('thông tin đơn vị: thiếu thì "Đang cập nhật", không lỗi', async () => {
  const t = await start();
  try {
    const r = await t.pub.get('/api/platform/public/company');
    assert.equal(r.status, 200);
    for (const k of ['name', 'tax_code', 'address', 'phone', 'email']) assert.ok(typeof r.data[k] === 'string' && r.data[k].length > 0, k);
    if (!r.data.complete) assert.equal(r.data.name, 'Đang cập nhật');
  } finally { await t.stop(); }
});

test('đăng ký dùng thử: kiểm tra đầu vào, bẫy bot, đồng ý có phiên bản, dữ liệu lưu dạng mã hóa, chống trùng SĐT', async () => {
  const t = await start();
  try {
    const cv = (await company(t.pub)).consent_version;
    const post = (o) => t.pub.post('/api/platform/public/trial', form(o, cv));
    const count = () => t.p.pdb.get('SELECT COUNT(*) n FROM mk_trials').n;
    // thiếu / sai phiên bản đồng ý
    let r = await post({ consent: false }); assert.equal(r.status, 400); assert.equal(r.data.field, 'consent');
    r = await post({ consent: undefined }); assert.equal(r.status, 400);
    r = await post({ consent: 'true' }); assert.equal(r.status, 400, 'phải là boolean true');
    r = await t.pub.post('/api/platform/public/trial', form({}, 'cu')); assert.equal(r.status, 400); assert.equal(r.data.field, 'consent');
    // bot
    r = await post({ website: 'http://spam.example' }); assert.equal(r.status, 400);
    // sai SĐT / email / thiếu trường / số cơ sở
    r = await post({ phone: '12345' }); assert.equal(r.status, 400); assert.equal(r.data.field, 'phone');
    r = await post({ phone: '0201234567' }); assert.equal(r.status, 400);
    r = await post({ email: 'khong-phai-email' }); assert.equal(r.status, 400); assert.equal(r.data.field, 'email');
    r = await post({ email: 'a?subject=x&body=y@b.vn' }); assert.equal(r.status, 400); assert.equal(r.data.field, 'email');
    r = await post({ full_name: '' }); assert.equal(r.status, 400); assert.equal(r.data.field, 'full_name');
    r = await post({ clinic_name: 'x'.repeat(200) }); assert.equal(r.status, 400);
    r = await post({ province: '' }); assert.equal(r.status, 400);
    r = await post({ branches: 0 }); assert.equal(r.status, 400);
    r = await post({ branches: 1.5 }); assert.equal(r.status, 400);
    r = await post({ message: 'y'.repeat(1001) }); assert.equal(r.status, 400);
    r = await post({ full_name: { a: 1 } }); assert.equal(r.status, 400);
    assert.equal(count(), 0, 'đăng ký sai không được lưu');
    // biểu mẫu gửi chéo từ trang khác (không có header X-Requested-With, kể cả dạng text/plain) bị từ chối
    for (const type of ['application/json', 'text/plain']) {
      const x = await fetch(t.base + '/api/platform/public/trial', { method: 'POST', headers: { 'Content-Type': type }, body: JSON.stringify(form({}, cv)) });
      assert.equal(x.status, 403, type);
    }
    assert.equal(count(), 0);
    // hợp lệ (SĐT dạng +84 có dấu cách được chuẩn hóa)
    r = await post({ phone: '+84 901 234 567' }); assert.equal(r.status, 200, JSON.stringify(r.data)); assert.equal(r.data.ok, true); assert.ok(!r.data.duplicate);
    assert.equal(count(), 1);
    const raw = t.p.pdb.get('SELECT * FROM mk_trials');
    assert.equal(raw.status, 'new'); assert.equal(raw.consent_version, cv); assert.ok(raw.consent_at);
    for (const k of ['full_name_enc', 'phone_enc', 'email_enc', 'message_enc']) assert.ok(raw[k] && raw[k].length > 20, k);
    const dump = JSON.stringify(raw);
    for (const s of ['0901234567', 'example.com', 'Nguyễn Văn An', 'đặt lịch']) assert.ok(!dump.includes(s), 'bản rõ trong CSDL: ' + s);
    // trùng SĐT trong 24 giờ (cùng số, viết khác): không thêm bản ghi, cùng kết quả, không lộ gì
    r = await post({ phone: '0901 234 567', clinic_name: 'Phòng khám khác' }); assert.equal(r.status, 200);
    assert.deepEqual(r.data, { ok: true }, 'trùng SĐT trả y hệt lần đầu (không lộ SĐT đã đăng ký)');
    assert.equal(count(), 1);
    // quá 24 giờ thì nhận đăng ký mới
    t.p.pdb.run('UPDATE mk_trials SET created_at = ?', new Date(Date.now() - 25 * 3600e3).toISOString());
    r = await post({ phone: '0901234567' }); assert.equal(r.status, 200); assert.ok(!r.data.duplicate);
    assert.equal(count(), 2);
    // phản hồi công khai không có dữ liệu cá nhân
    assert.deepEqual(Object.keys(r.data), ['ok']);
  } finally { await t.stop(); }
});

test('đăng ký dùng thử: quá nhiều lần từ một IP -> 429', async () => {
  const t = await start();
  try {
    const cv = (await company(t.pub)).consent_version;
    const codes = [];
    for (let i = 0; i < 10; i++) codes.push((await t.pub.post('/api/platform/public/trial', form({ phone: '09012345' + String(10 + i) }, cv))).status);
    assert.deepEqual(codes.slice(0, 8), Array(8).fill(200));
    assert.deepEqual(codes.slice(8), [429, 429]);
    assert.equal(t.p.pdb.get('SELECT COUNT(*) n FROM mk_trials').n, 8);
  } finally { await t.stop(); }
});

test('API admin: cần admin hệ thống (401 khi chưa đăng nhập), danh sách giải mã, đổi trạng thái + ghi chú, xóa, có audit', async () => {
  const t = await start();
  try {
    const cv = (await company(t.pub)).consent_version;
    await t.pub.post('/api/platform/public/trial', form({}, cv));
    const anon = client(t.base);
    assert.equal((await anon.get('/api/platform/trials')).status, 401);
    assert.equal((await anon.put('/api/platform/trials/1', { status: 'contacted' })).status, 401);
    assert.equal((await anon.post('/api/platform/trials/1/create-tenant', { code: 'ABC' })).status, 401);
    assert.equal((await anon.del('/api/platform/trials/1')).status, 401);
    assert.equal((await anon.post('/api/platform/trials/purge')).status, 401);
    let r = await t.sys.get('/api/platform/trials');
    assert.equal(r.status, 200);
    assert.equal(r.data.items.length, 1);
    const it = r.data.items[0];
    assert.equal(it.phone, '0901234567'); assert.equal(it.email, 'an@example.com'); assert.equal(it.full_name, 'Nguyễn Văn An'); assert.equal(it.status, 'new');
    assert.equal(r.data.counts.new, 1);
    r = await t.sys.put('/api/platform/trials/' + it.id, { status: 'contacted', note: 'Gọi lúc 9h, hẹn demo thứ 5' });
    assert.equal(r.status, 200); assert.equal(r.data.status, 'contacted'); assert.equal(r.data.note, 'Gọi lúc 9h, hẹn demo thứ 5'); assert.equal(r.data.handled_by, 'sysadmin');
    assert.equal((await t.sys.put('/api/platform/trials/' + it.id, { status: 'created' })).status, 400, '"đã tạo" chỉ đặt qua tạo phòng khám');
    assert.equal((await t.sys.put('/api/platform/trials/' + it.id, { status: 'bậy' })).status, 400);
    assert.equal((await t.sys.put('/api/platform/trials/999', { status: 'rejected' })).status, 404);
    assert.equal((await t.sys.get('/api/platform/trials?status=contacted')).data.items.length, 1);
    assert.equal((await t.sys.get('/api/platform/trials?status=new')).data.items.length, 0);
    assert.equal((await t.sys.del('/api/platform/trials/' + it.id)).status, 200);
    assert.equal((await t.sys.get('/api/platform/trials')).data.items.length, 0);
    const acts = t.p.pdb.all('SELECT action, detail FROM platform_audit').map((a) => a.action);
    for (const a of ['trial_submit', 'trial_update', 'trial_delete']) assert.ok(acts.includes(a), a);
    const detail = t.p.pdb.all('SELECT detail FROM platform_audit').map((a) => a.detail).join('');
    assert.ok(!detail.includes('0901234567') && !detail.includes('example.com'), 'audit không chứa SĐT/email');
  } finally { await t.stop(); }
});

test('tạo phòng khám dùng thử từ đăng ký: gói trial, mật khẩu tạm một lần, không tạo lần hai', async () => {
  const t = await start();
  try {
    const cv = (await company(t.pub)).consent_version;
    await t.pub.post('/api/platform/public/trial', form({}, cv));
    const id = (await t.sys.get('/api/platform/trials')).data.items[0].id;
    let r = await t.sys.post(`/api/platform/trials/${id}/create-tenant`, { code: 'khong hop le' });
    assert.equal(r.status, 400);
    assert.equal(t.p.pdb.get('SELECT status FROM mk_trials').status, 'new', 'lỗi thì giữ nguyên');
    r = await t.sys.post(`/api/platform/trials/${id}/create-tenant`, { code: 'HOABINH', owner_username: 'chu_hb' });
    assert.equal(r.status, 200, JSON.stringify(r.data));
    assert.equal(r.data.code, 'HOABINH'); assert.equal(r.data.owner.username, 'chu_hb'); assert.ok(r.data.owner.temp_password.length >= 10);
    const tn = t.p.pdb.get("SELECT * FROM tenants WHERE code = 'HOABINH'");
    assert.equal(tn.plan_code, 'trial'); assert.equal(tn.status, 'trial'); assert.equal(tn.name, 'Phòng khám Hòa Bình'); assert.ok(tn.trial_ends_at);
    const row = (await t.sys.get('/api/platform/trials')).data.items[0];
    assert.equal(row.status, 'created'); assert.equal(row.tenant_code, 'HOABINH');
    assert.ok(!JSON.stringify(row).includes(r.data.owner.temp_password), 'không lưu mật khẩu tạm');
    // đã thành khách: đăng ký không giữ họ tên / SĐT / email / lời nhắn (đã chuyển sang hồ sơ phòng khám), chỉ còn bằng chứng đồng ý
    assert.equal(row.phone, ''); assert.equal(row.email, ''); assert.equal(row.full_name, ''); assert.equal(row.message, '');
    const raw = t.p.pdb.get('SELECT * FROM mk_trials WHERE id = ?', id);
    assert.deepEqual([raw.full_name_enc, raw.phone_enc, raw.phone_hash, raw.email_enc, raw.message_enc, raw.ip_hash], ['', '', '', '', null, null]);
    assert.ok(raw.consent_version && raw.consent_at, 'giữ phiên bản + thời điểm đồng ý');
    // chủ đăng nhập được bằng mật khẩu tạm
    const owner = client(t.base);
    assert.equal((await owner.post('/api/auth/login?clinic=HOABINH', { username: 'chu_hb', password: r.data.owner.temp_password })).status, 200);
    // tạo lần hai / đổi trạng thái bị chặn
    assert.equal((await t.sys.post(`/api/platform/trials/${id}/create-tenant`, { code: 'HOABINH2' })).status, 409);
    assert.equal((await t.sys.put('/api/platform/trials/' + id, { status: 'rejected' })).status, 409);
    assert.ok(t.p.pdb.all('SELECT action FROM platform_audit').some((a) => a.action === 'trial_create_tenant'));
  } finally { await t.stop(); }
});

test('tự xóa đăng ký không thành khách sau thời hạn; đã tạo phòng khám thì giữ', async () => {
  const t = await start();
  try {
    const cv = (await company(t.pub)).consent_version;
    for (let i = 0; i < 3; i++) await t.pub.post('/api/platform/public/trial', form({ phone: '09055500' + (10 + i) }, cv));
    const ids = (await t.sys.get('/api/platform/trials')).data.items.map((x) => x.id).sort((a, b) => a - b);
    const old = new Date(Date.now() - 100 * 86400e3).toISOString();
    const days = (await t.sys.get('/api/platform/trials')).data.retention_days;
    assert.ok(days >= 1 && days < 100);
    t.p.pdb.run('UPDATE mk_trials SET created_at = ? WHERE id IN (?, ?)', old, ids[0], ids[1]);
    t.p.pdb.run("UPDATE mk_trials SET status = 'created', tenant_code = 'XYZ' WHERE id = ?", ids[1]);
    const r = await t.sys.post('/api/platform/trials/purge');
    assert.equal(r.status, 200); assert.equal(r.data.deleted, 1);
    assert.deepEqual(t.p.pdb.all('SELECT id FROM mk_trials ORDER BY id').map((x) => x.id), [ids[1], ids[2]]);
    assert.equal((await t.sys.post('/api/platform/trials/purge')).data.deleted, 0);
  } finally { await t.stop(); }
});

test('trang /phan-mem/*: meta qua máy chủ, 404 cho trang không có, sitemap đủ trang', async () => {
  const t = await start();
  try {
    const ok = { '': 'Phần mềm quản lý phòng khám nhiều cơ sở', 'bang-gia': 'Bảng giá', 'dung-thu': 'Đăng ký dùng thử', 'bao-mat': 'Chính sách xử lý dữ liệu cá nhân', 'dieu-khoan': 'Điều khoản sử dụng' };
    for (const [pg, title] of Object.entries(ok)) {
      const url = '/phan-mem' + (pg ? '/' + pg : '');
      const r = await t.pub.get(url);
      assert.equal(r.status, 200, url);
      assert.match(r.data, new RegExp('<title>[^<]*' + title), url);
      assert.ok(r.data.includes(`rel="canonical" href="${t.base}${url}"`), url + ' canonical');
      assert.match(r.data, /name="description"/);
    }
    assert.match((await t.pub.get('/phan-mem')).data, /application\/ld\+json/);
    for (const bad of ['/phan-mem/khong-co', '/phan-mem/gioi-thieu', '/phan-mem/bang-gia/x']) {
      const r = await t.pub.get(bad);
      assert.equal(r.status, 404, bad);
      assert.ok(!String(r.data).includes('rel="canonical"'), bad);
    }
    const sm = (await t.pub.get('/sitemap.xml')).data;
    for (const pg of Object.keys(ok)) assert.ok(sm.includes(`<loc>${t.base}/phan-mem${pg ? '/' + pg : ''}</loc>`), 'sitemap thiếu ' + pg);
  } finally { await t.stop(); }
});

test('trần chung: quá số đăng ký mỗi 24 giờ của cả hệ thống -> 429 (nhiều IP không làm đầy bảng)', async () => {
  const t = await start();
  try {
    const cv = (await company(t.pub)).consent_version;
    const now = new Date().toISOString();
    for (let i = 0; i < 200; i++) t.p.pdb.run("INSERT INTO mk_trials(full_name_enc, clinic_name, phone_enc, phone_hash, email_enc, province, consent_version, consent_at, created_at, updated_at) VALUES ('x','PK','x',?,'x','HN','v',?,?,?)", 'h' + i, now, now, now);
    const r = await t.pub.post('/api/platform/public/trial', form({}, cv));
    assert.equal(r.status, 429, JSON.stringify(r.data));
    assert.equal(t.p.pdb.get('SELECT COUNT(*) n FROM mk_trials').n, 200);
    // đăng ký cũ hơn 24 giờ không tính vào trần
    t.p.pdb.run('UPDATE mk_trials SET created_at = ?', new Date(Date.now() - 25 * 3600e3).toISOString());
    assert.equal((await t.pub.post('/api/platform/public/trial', form({}, cv))).status, 200);
  } finally { await t.stop(); }
});