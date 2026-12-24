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
      const url = pg ? '/phan-mem/' + pg : '/';   // trang giới thiệu ở gốc
      const r = await t.pub.get(url);
      assert.equal(r.status, 200, url);
      assert.match(r.data, new RegExp('<title>[^<]*' + title), url);
      assert.ok(r.data.includes(`rel="canonical" href="${t.base}${url}"`), url + ' canonical');
      assert.match(r.data, /name="description"/);
    }
    const homeHtml = (await t.pub.get('/')).data;
    assert.match(homeHtml, /application\/ld\+json/);
    // nội dung dựng sẵn có lối đăng nhập cho phòng khám và cho bệnh nhân
    assert.ok(homeHtml.includes('<a href="/quan-ly">Phòng khám đăng nhập</a>') && homeHtml.includes('<a href="/app">Bệnh nhân đăng nhập</a>'));
    // địa chỉ cũ /phan-mem chuyển hẳn (301) về gốc, giữ tham số
    const old = await fetch(t.base + '/phan-mem?utm=x', { redirect: 'manual' });
    assert.equal(old.status, 301); assert.equal(old.headers.get('location'), '/?utm=x');
    assert.equal((await fetch(t.base + '/phan-mem/', { redirect: 'manual' })).status, 301);
    for (const bad of ['/phan-mem/khong-co', '/phan-mem/gioi-thieu', '/phan-mem/bang-gia/x']) {
      const r = await t.pub.get(bad);
      assert.equal(r.status, 404, bad);
      assert.ok(!String(r.data).includes('rel="canonical"'), bad);
    }
    const sm = (await t.pub.get('/sitemap.xml')).data;
    for (const pg of Object.keys(ok)) assert.ok(sm.includes(`<loc>${t.base}${pg ? '/phan-mem/' + pg : '/'}</loc>`), 'sitemap thiếu ' + pg);
    assert.ok(!sm.includes(`<loc>${t.base}/phan-mem</loc>`), 'sitemap không ghi địa chỉ đã chuyển');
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
// ---------- Đợt 9, nhóm PM: trang tính năng, giải pháp, hỏi đáp; body dựng sẵn; JSON-LD ----------
const spec = require('../platform/modules/marketing/spec');
const SOLUTIONS = require('../platform/modules/marketing/solutions').map((s) => s.slug);
const lds = (html) => [...String(html).matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]));
const flat = (html) => lds(html).flat();
const rootBody = (html) => /<div id="root">([\s\S]*?)<\/div><\/body>/.exec(html)?.[1] ?? '';
const words = (html) => rootBody(html).replace(/<[^>]+>/g, ' ').split(/\s+/).filter(Boolean).length;
const GROUP_URLS = spec.GROUPS.map((g) => '/phan-mem/tinh-nang/' + g.slug);
const SOL_URLS = SOLUTIONS.map((s) => '/phan-mem/giai-phap/' + s);
const ALL = ['/', '/phan-mem/bang-gia', '/phan-mem/dung-thu', '/phan-mem/bao-mat', '/phan-mem/dieu-khoan', '/phan-mem/tinh-nang', '/phan-mem/giai-phap', '/phan-mem/hoi-dap', '/phan-mem/bai-viet', ...GROUP_URLS, ...SOL_URLS];

test('mọi trang phần mềm có body dựng sẵn: một h1, liên kết nội bộ, BreadcrumbList, JSON-LD không lọt thẻ script', async () => {
  const t = await start();
  try {
    for (const url of ALL) {
      const r = await t.pub.get(url);
      assert.equal(r.status, 200, url);
      const body = rootBody(r.data);
      assert.ok(body.includes('class="sx-ssr"'), url + ': thiếu body dựng sẵn');
      assert.equal((body.match(/<h1[ >]/g) || []).length, 1, url + ': phải có đúng một h1');
      assert.ok((body.match(/href="\/(?:phan-mem|huong-dan)[^"]*"/g) || []).length >= 6, url + ': thiếu liên kết nội bộ');
      const ld = flat(r.data);
      assert.ok(ld.some((x) => x['@type'] === 'BreadcrumbList' && x.itemListElement.length >= 1), url + ': thiếu BreadcrumbList');
      // số thẻ <script> = số khối JSON-LD (không có script nào khác, không có dữ liệu thoát ra ngoài khối)
      assert.equal((r.data.match(/<script/g) || []).length, lds(r.data).length, url);
      assert.ok(!/<script(?![^>]*ld\+json)/.test(body), url + ': body có script');
    }
    // vẫn là trang con lạ -> 404, không có body
    for (const bad of ['/phan-mem/tinh-nang/khong-co', '/phan-mem/giai-phap/khong-co', '/phan-mem/hoi-dap/x', '/phan-mem/bai-viet/khong-co']) {
      const r = await t.pub.get(bad);
      assert.equal(r.status, 404, bad);
      assert.ok(!r.data.includes('sx-ssr') && !r.data.includes('rel="canonical"'), bad);
      assert.match(r.data, /noindex/);
    }
    for (const u of ['/phan-mem/tinh-nang/Tiep-Don', '/phan-mem/giai-phap/da-khoa/x']) assert.equal((await t.pub.get(u)).status, 404, u);   // địa chỉ không hợp lệ: không phải trang công khai
  } finally { await t.stop(); }
});

test('trang tính năng: 14 nhóm, lời giới thiệu đủ dài, tính năng lấy từ spec, phần cần nhà cung cấp ghi rõ', async () => {
  const t = await start();
  try {
    assert.equal(spec.GROUPS.length, 14);
    const seen = new Set();
    for (const g of spec.GROUPS) {
      const r = await t.pub.get('/phan-mem/tinh-nang/' + g.slug);
      assert.equal(r.status, 200, g.slug);
      assert.ok(words(r.data) >= 300, `${g.slug}: ${words(r.data)} chữ`);
      for (const f of spec.featuresOf(g.slug)) { assert.ok(!seen.has(f.id), 'mã trùng giữa hai nhóm: ' + f.id); seen.add(f.id); }
      assert.ok(spec.featuresOf(g.slug).length > 0, g.slug + ' không có tính năng');
      const feat = spec.featuresOf(g.slug)[0];
      assert.ok(r.data.includes(feat.name.replace(/&/g, '&amp;')), g.slug + ' thiếu tên tính năng ' + feat.name);
      assert.match(r.data, new RegExp(`<link rel="canonical" href="${t.base}/phan-mem/tinh-nang/${g.slug}">`));
    }
    // mọi tính năng done/partial trong spec nằm trong đúng một nhóm
    const all = [...spec.load().values()].filter((f) => f.status !== 'other');
    assert.deepEqual(all.map((f) => f.id).filter((id) => !seen.has(id)), [], 'tính năng chưa thuộc nhóm nào');
    // SMS / email: nói rõ cần đăng ký với nhà cung cấp, không hứa gửi thật
    const sms = (await t.pub.get('/phan-mem/tinh-nang/tin-nhan-sms-email')).data;
    assert.match(sms, /đăng ký/);
    assert.match(sms, /brandname/i);
    assert.ok(!/chứng nhận ISO|HIPAA|máy chủ đặt tại/i.test(sms));
    const idx = (await t.pub.get('/phan-mem/tinh-nang')).data;
    for (const u of GROUP_URLS) assert.ok(idx.includes(`href="${u}"`), 'danh sách thiếu ' + u);
  } finally { await t.stop(); }
});

test('trang giải pháp và hỏi đáp: 6 giải pháp, FAQPage 15-25 câu khớp nội dung hiển thị', async () => {
  const t = await start();
  try {
    assert.equal(SOLUTIONS.length, 6);
    for (const u of SOL_URLS) { const r = await t.pub.get(u); assert.equal(r.status, 200, u); assert.ok(words(r.data) >= 200, u); }
    const r = await t.pub.get('/phan-mem/hoi-dap');
    const faq = flat(r.data).find((x) => x['@type'] === 'FAQPage');
    assert.ok(faq && faq.mainEntity.length >= 15 && faq.mainEntity.length <= 25, 'FAQPage');
    for (const q of faq.mainEntity) {
      assert.equal(q['@type'], 'Question'); assert.equal(q.acceptedAnswer['@type'], 'Answer');
      assert.ok(rootBody(r.data).includes(q.name.replace(/&/g, '&amp;')), 'câu hỏi không có trong body: ' + q.name);
    }
    // hỏi đáp không nêu nơi đặt máy chủ, chứng nhận, khách hàng
    assert.ok(!/ISO ?27001|HIPAA|đặt tại|khách hàng (đang|đã) dùng/i.test(JSON.stringify(faq)));
  } finally { await t.stop(); }
});

test('Organization chỉ khi có tên và MST; dịch vụ company của nhóm CH được dùng khi có', async () => {
  const t = await start();
  try {
    const orgs = async () => flat((await t.pub.get('/phan-mem')).data).filter((x) => x['@type'] === 'Organization');
    assert.deepEqual(await orgs(), [], 'chưa có thông tin công ty thì không có Organization');
    t.p.createTenant({ code: 'PKX', name: 'Phòng khám X', plan_code: 'pro', owner_username: 'chu', owner_password: 'Demo@12345' });
    const svc = t.p.tenants.open('PKX').app.ctx.platform.services;
    try {
      svc.company = { get: () => ({ name: 'Công ty Thử Nghiệm', address: '1 Đường Thử, Hà Nội' }) };   // thiếu MST
      assert.deepEqual(await orgs(), []);
      svc.company = { get: () => ({ name: 'Công ty </script><b>Thử</b>', tax_code: '0123456789', phone: '0900000000', email: 'lien-he@example.vn' }) };
      const o = await orgs();
      assert.equal(o.length, 1);
      assert.equal(o[0].taxID, '0123456789');
      const c = (await t.pub.get('/api/platform/public/company')).data;
      assert.equal(c.tax_code, '0123456789');
      assert.equal(c.address, 'Đang cập nhật');
      const html = (await t.pub.get('/phan-mem')).data;
      assert.ok(!html.includes('</script><b>'), 'tên công ty làm hỏng JSON-LD');
      svc.company = { get: () => { throw new Error('hỏng'); } };
      assert.deepEqual(await orgs(), [], 'dịch vụ lỗi thì quay về như cũ');
    } finally { delete svc.company; }
  } finally { await t.stop(); }
});

test('sitemap có trang tính năng, giải pháp, hỏi đáp, danh sách bài viết', async () => {
  const t = await start();
  try {
    const sm = (await t.pub.get('/sitemap.xml')).data;
    for (const u of ['/phan-mem/tinh-nang', '/phan-mem/giai-phap', '/phan-mem/hoi-dap', '/phan-mem/bai-viet', ...GROUP_URLS, ...SOL_URLS]) assert.ok(sm.includes(`<loc>${t.base}${u}</loc>`), 'sitemap thiếu ' + u);
  } finally { await t.stop(); }
});
test('ảnh trang giới thiệu: og:image tuyệt đối 1200x630, twitter card, JSON-LD hợp lệ, sitemap có ảnh', async () => {
  const t = await start();
  try {
    const metaOf = (html, prop) => (new RegExp(`<meta (?:property|name)="${prop}" content="([^"]*)"`).exec(html) || [])[1];
    const pages = { '/': 'trang-chu', '/phan-mem/bang-gia': 'bang-gia', '/phan-mem/tinh-nang': 'tinh-nang', '/phan-mem/tinh-nang/kham-benh': 'tinh-nang', '/phan-mem/giai-phap': 'giai-phap',
      '/phan-mem/dung-thu': 'dung-thu', '/phan-mem/hoi-dap': 'hoi-dap', '/phan-mem/bai-viet': 'bai-viet', '/phan-mem/bao-mat': 'phap-ly', '/phan-mem/dieu-khoan': 'phap-ly' };
    for (const [url, og] of Object.entries(pages)) {
      const html = (await t.pub.get(url)).data;
      assert.equal(metaOf(html, 'og:image'), `${t.base}/site/og/${og}.png`, url + ' og:image');
      assert.equal(metaOf(html, 'twitter:image'), `${t.base}/site/og/${og}.png`, url + ' twitter:image');
      assert.equal(metaOf(html, 'twitter:card'), 'summary_large_image', url);
      assert.equal(metaOf(html, 'og:image:width'), '1200'); assert.equal(metaOf(html, 'og:image:height'), '630');
      // ảnh có thật trong web/public/site/og (dựng bằng scripts/build-site-images.js)
      const f = path.join(__dirname, '..', 'web', 'public', 'site', 'og', og + '.png');
      assert.ok(fs.existsSync(f), 'thiếu ảnh ' + f);
    }
    // JSON-LD của trang chủ: parse được, SoftwareApplication có ảnh, ảnh chụp màn hình và giá từ các gói đang bán
    const home = (await t.pub.get('/')).data;
    const blocks = [...home.matchAll(/<script type="application\/ld\+json">([^<]*)<\/script>/g)].map((m) => JSON.parse(m[1]));
    const app = blocks.flat().find((x) => x['@type'] === 'SoftwareApplication');
    assert.ok(app, 'thiếu SoftwareApplication');
    assert.equal(app.image, `${t.base}/site/og/trang-chu.png`);
    assert.ok(app.screenshot.length >= 3 && app.screenshot.every((s) => s.contentUrl.startsWith(t.base + '/site/img/') && s.caption));
    assert.ok(app.offers.length >= 1 && app.offers.every((o) => o.priceCurrency === 'VND' && Number(o.price) > 0));
    // nội dung dựng sẵn: ảnh có alt, width, height; ảnh đầu trang không tải lười, ảnh chụp màn hình tải lười
    const imgs = [...home.matchAll(/<img [^>]*>/g)].map((m) => m[0]);
    assert.ok(imgs.length >= 6);
    for (const i of imgs) assert.match(i, /alt="[^"]{10,}"/), assert.match(i, /width="\d+"/), assert.match(i, /height="\d+"/);
    assert.match(imgs[0], /fetchpriority="high"/); assert.ok(!/loading="lazy"/.test(imgs[0]));
    assert.ok(imgs.slice(1).every((i) => /loading="lazy"/.test(i)));
    // sitemap có thẻ ảnh
    const sm = (await t.pub.get('/sitemap.xml')).data;
    assert.ok(sm.includes('xmlns:image=') && sm.includes(`<image:loc>${t.base}/site/og/trang-chu.png</image:loc>`));
    // robots cho robot đọc ảnh
    assert.ok((await t.pub.get('/robots.txt')).data.includes('Allow: /site/'));
  } finally { await t.stop(); }
});

test('ảnh tĩnh /site/img và /site/og: đúng content-type, lưu đệm 1 ngày, kích thước ảnh chia sẻ 1200x630, ngân sách ảnh trang chủ', async () => {
  const web = path.join(__dirname, '..', 'web', 'public');
  const p = createPlatform({ dataDir: tmp('sw-data-'), modulesDir: tmp('sw-mods-'), webDir: web, log: () => {} });
  await new Promise((r) => p.server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${p.server.address().port}`;
  try {
    const get = async (u) => { const r = await fetch(base + u); return { r, buf: Buffer.from(await r.arrayBuffer()) }; };
    const og = await get('/site/og/trang-chu.png');
    assert.equal(og.r.status, 200); assert.equal(og.r.headers.get('content-type'), 'image/png');
    assert.equal(og.r.headers.get('cache-control'), 'public, max-age=86400');
    assert.equal(og.buf.readUInt32BE(16), 1200); assert.equal(og.buf.readUInt32BE(20), 630);   // IHDR
    assert.ok(og.buf.length < 300 * 1024, 'ảnh chia sẻ quá nặng (>300 KB)');
    const svg = await get('/site/img/hero.svg');
    assert.equal(svg.r.status, 200); assert.equal(svg.r.headers.get('content-type'), 'image/svg+xml');
    const wp = await get('/site/img/tiep-don-640.webp');
    assert.equal(wp.r.status, 200); assert.equal(wp.r.headers.get('content-type'), 'image/webp');
    assert.equal(wp.buf.subarray(0, 4).toString(), 'RIFF'); assert.equal(wp.buf.subarray(8, 12).toString(), 'WEBP');
    // ngân sách ảnh trang chủ (máy tính, srcset chọn bản 640): hero + 5 ảnh màn hình + ảnh điện thoại <= 500 KB
    const sz = (n) => fs.statSync(path.join(web, 'site', 'img', n)).size;
    const total = sz('hero.svg') + ['tiep-don', 'kham-benh', 'thu-ngan', 'kho-thuoc', 'bao-cao'].reduce((a, id) => a + sz(id + '-640.webp'), 0);
    assert.ok(total < 500 * 1024, 'ảnh trang chủ ' + total + ' byte');
    assert.equal((await fetch(base + '/site/img/khong-co.webp')).status, 404);
  } finally { await new Promise((r) => { p.server.close(() => { p.close(); r(); }); p.server.closeAllConnections?.(); }); }
});