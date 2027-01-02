// Đợt 8, nhóm PA: app người bệnh đăng nhập bằng SĐT hoặc email, mật khẩu, mã qua SMS / email, thêm / đổi SĐT và email.
// Chuyển đổi bảng pa_accounts cũ, đăng ký + đăng nhập bằng email, mật khẩu (khóa tạm, không lộ tài khoản), xác nhận lại,
// thêm / đổi / bỏ SĐT-email, tài khoản chỉ có email dùng hồ sơ / nhận hồ sơ / đặt khám, gửi thật qua cổng HTTP giả (không có dev_code).
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('node:crypto');
const http = require('node:http');
const { DatabaseSync } = require('node:sqlite');
const { startPA, localDate } = require('./pa_helper');
const { migrate } = require('../platform/modules/patient');

const SELF = { full_name: 'Nguyễn Văn An', dob: '1990-05-01', gender: 'male' };
let seq = 0;
const newPhone = () => '0913' + String(400000 + ++seq).slice(-6);
const newMail = () => `bn${++seq}.${crypto.randomBytes(3).toString('hex')}@example.vn`;
const PW1 = 'MatKhau2026', PW2 = 'KhauMat2027x';
const ENV = ['EMAIL_PROVIDER', 'EMAIL_FROM', 'EMAIL_HTTP_URL', 'EMAIL_HTTP_SECRET', 'EMAIL_ALLOW_LOCAL', 'EMAIL_RETRY_MS'];
const saved = Object.fromEntries(ENV.map((k) => [k, process.env[k]]));
const resetEnv = () => { for (const k of ENV) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; } };
const login = (c, body) => c.post('/api/patient/auth/password', body);
// Bỏ giới hạn gửi lại / số mã trong 10 phút (kiểm thử gửi nhiều mã liên tiếp tới cùng địa chỉ).
const unthrottle = (s) => { s.p.pdb.run("UPDATE email_otp SET created_at = '2000-01-01T00:00:00.000Z'"); s.p.pdb.run("UPDATE pa_otps SET created_at = '2000-01-01T00:00:00.000Z'"); };
const elevPhone = async (c) => { const e = await c.post('/api/patient/auth/elevate/otp', {}); assert.equal(e.status, 200); assert.equal((await c.post('/api/patient/auth/elevate', { code: e.data.dev_code })).status, 200); };

test('PA-auth: chuyển đổi pa_accounts kiểu cũ (có dữ liệu) giữ id, dữ liệu, khóa ngoại; chạy lại không đổi gì', () => {
  const raw = new DatabaseSync(':memory:');
  raw.exec('PRAGMA foreign_keys = ON');
  const pdb = { exec: (s) => raw.exec(s), get: (s, ...a) => raw.prepare(s).get(...a), all: (s, ...a) => raw.prepare(s).all(...a), run: (s, ...a) => { const r = raw.prepare(s).run(...a); return { changes: Number(r.changes), id: Number(r.lastInsertRowid) }; } };
  raw.exec(`CREATE TABLE pa_accounts(id INTEGER PRIMARY KEY, phone_hash TEXT UNIQUE NOT NULL, phone_enc TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'active',
      terms_version TEXT, terms_at TEXT, created_at TEXT DEFAULT CURRENT_TIMESTAMP, last_login_at TEXT, deleted_at TEXT);
    CREATE TABLE pa_profiles(id INTEGER PRIMARY KEY, account_id INTEGER NOT NULL REFERENCES pa_accounts(id), relation TEXT NOT NULL DEFAULT 'self', full_name_enc TEXT NOT NULL, dob_enc TEXT, gender TEXT,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP, updated_at TEXT, deleted_at TEXT);
    CREATE TABLE pa_sessions(token_hash TEXT PRIMARY KEY, account_id INTEGER NOT NULL REFERENCES pa_accounts(id), created_at TEXT NOT NULL, expires_at TEXT NOT NULL, last_seen TEXT, ip TEXT, device TEXT, elevated_until TEXT);`);
  raw.exec(`INSERT INTO pa_accounts(id, phone_hash, phone_enc, status, terms_version, terms_at, created_at, last_login_at) VALUES
    (3, 'h-a', 'enc-a', 'active', '1.0', '2026-01-02T00:00:00.000Z', '2026-01-01T00:00:00.000Z', '2026-02-01T00:00:00.000Z'),
    (7, 'h-b', 'enc-b', 'locked', NULL, NULL, '2026-03-01T00:00:00.000Z', NULL),
    (9, 'deleted:9:ab', 'enc-del', 'deleted', NULL, NULL, '2026-04-01T00:00:00.000Z', NULL);
    INSERT INTO pa_profiles(id, account_id, full_name_enc) VALUES (1, 3, 'ten-a'), (2, 7, 'ten-b');
    INSERT INTO pa_sessions(token_hash, account_id, created_at, expires_at) VALUES ('tok', 3, '2026-02-01', '2099-01-01');`);
  migrate(pdb);
  const cols = pdb.all('PRAGMA table_info(pa_accounts)').map((c) => c.name);
  for (const k of ['email_hash', 'email_enc', 'password_hash', 'password_set_at', 'phone_verified_at', 'email_verified_at']) assert.ok(cols.includes(k), 'thiếu cột ' + k);
  const rows = pdb.all('SELECT * FROM pa_accounts ORDER BY id');
  assert.deepEqual(rows.map((r) => [r.id, r.phone_hash, r.phone_enc, r.status, r.terms_version]), [[3, 'h-a', 'enc-a', 'active', '1.0'], [7, 'h-b', 'enc-b', 'locked', null], [9, 'deleted:9:ab', 'enc-del', 'deleted', null]]);
  assert.equal(rows[0].phone_verified_at, '2026-01-01T00:00:00.000Z'); assert.equal(rows[1].phone_verified_at, '2026-03-01T00:00:00.000Z'); assert.equal(rows[2].phone_verified_at, null);
  assert.equal(rows[0].last_login_at, '2026-02-01T00:00:00.000Z'); assert.equal(rows[0].email_hash, null); assert.equal(rows[0].password_hash, null);
  // dữ liệu bảng con còn nguyên và khóa ngoại vẫn trỏ đúng
  assert.equal(pdb.get('SELECT COUNT(*) n FROM pa_profiles').n, 2); assert.equal(pdb.get("SELECT account_id FROM pa_sessions WHERE token_hash = 'tok'").account_id, 3);
  assert.equal(pdb.all('PRAGMA foreign_key_check').length, 0);
  assert.equal(pdb.get('PRAGMA foreign_keys').foreign_keys, 1, 'bật lại khóa ngoại');
  assert.throws(() => pdb.run("INSERT INTO pa_profiles(account_id, full_name_enc) VALUES (999, 'x')"), /FOREIGN KEY/);
  // SĐT không còn bắt buộc; email duy nhất; nhiều tài khoản không SĐT được phép
  pdb.run("INSERT INTO pa_accounts(email_hash, email_enc) VALUES ('e1', 'x')"); pdb.run("INSERT INTO pa_accounts(email_hash, email_enc) VALUES ('e2', 'y')");
  assert.throws(() => pdb.run("INSERT INTO pa_accounts(email_hash, email_enc) VALUES ('e1', 'z')"), /UNIQUE/);
  assert.throws(() => pdb.run("INSERT INTO pa_accounts(phone_hash, phone_enc) VALUES ('h-a', 'z')"), /UNIQUE/);
  // chạy lại: không dựng lại bảng, không mất dữ liệu
  migrate(pdb);
  assert.equal(pdb.get('SELECT COUNT(*) n FROM pa_accounts').n, 5);
  assert.equal(pdb.get("SELECT COUNT(*) n FROM sqlite_master WHERE name = 'pa_accounts_new'").n, 0);
});

test('PA-auth: đăng ký + đăng nhập bằng email (mã qua cổng email), mã trong hộp thư mô phỏng, tài khoản chỉ có email', async () => {
  const s = await startPA();
  try {
    const mail = newMail(), c = s.client();
    assert.equal((await c.post('/api/patient/auth/otp', { email: 'khong-phai-email' })).status, 400);
    assert.equal((await c.post('/api/patient/auth/otp', { id: 'abc@' })).status, 400);
    const o = await c.post('/api/patient/auth/otp', { id: mail.toUpperCase() });   // không phân biệt hoa thường
    assert.equal(o.status, 200, JSON.stringify(o.data));
    assert.equal(o.data.channel, 'email'); assert.equal(o.data.kind, 'email'); assert.ok(o.data.email_masked.includes('***'));
    assert.ok(!JSON.stringify(o.data).includes(mail.split('@')[0]), 'địa chỉ được che');
    const sent = s.emailSvc().mockOutbox().filter((m) => m.to === mail).pop();
    assert.ok(sent, 'có thư trong hộp thư mô phỏng'); assert.equal(sent.template, 'otp_login');
    const code = (sent.text.match(/\d{6}/) || [])[0];
    assert.equal(code, o.data.dev_code);
    // sai mã
    const bad = await c.post('/api/patient/auth/verify', { id: mail, code: code === '000000' ? '111111' : '000000' });
    assert.equal(bad.status, 400); assert.equal(bad.data.tries_left, 4);
    const v = await c.post('/api/patient/auth/verify', { email: mail, code });
    assert.equal(v.status, 200, JSON.stringify(v.data)); assert.equal(v.data.new_account, true); assert.equal(v.data.need_onboarding, true);
    const row = s.p.pdb.get('SELECT * FROM pa_accounts WHERE id = 1');
    assert.equal(row.phone_hash, null); assert.ok(row.email_hash && row.email_enc && row.email_verified_at); assert.ok(!String(row.email_enc).includes(mail));
    const t = (await c.get('/api/patient/terms')).data;
    assert.equal((await c.post('/api/patient/onboard', { ...SELF, accept_terms: true, terms_version: t.version })).status, 200);
    const me = await c.get('/api/patient/me');
    assert.equal(me.data.account.phone_masked, null); assert.ok(me.data.account.email_masked.includes('***')); assert.equal(me.data.account.email_verified, true); assert.equal(me.data.account.has_password, false);
    // đăng nhập lại bằng email khác kiểu chữ: vào đúng tài khoản cũ
    const c2 = s.client(); unthrottle(s);
    const o2 = await c2.post('/api/patient/auth/otp', { email: mail.toUpperCase() });
    const v2 = await c2.post('/api/patient/auth/verify', { id: mail.toUpperCase(), code: o2.data.dev_code });
    assert.equal(v2.data.new_account, false); assert.equal(v2.data.need_onboarding, false);
    assert.equal(s.p.pdb.get('SELECT COUNT(*) n FROM pa_accounts').n, 1);
    // thông báo thiết bị mới vẫn như cũ (cùng UA 'node' nên không báo; đổi UA thì báo)
    const c3 = s.client({ 'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit Safari/604.1' });
    unthrottle(s);
    const o3 = await c3.post('/api/patient/auth/otp', { email: mail });
    assert.equal((await c3.post('/api/patient/auth/verify', { email: mail, code: o3.data.dev_code })).status, 200);
    assert.ok((await c.get('/api/patient/notifications')).data.items.some((n) => n.title === 'Đăng nhập trên thiết bị mới'));
  } finally { await s.stop(); }
});

test('PA-auth: đăng nhập bằng SĐT như cũ (API cũ phone/code), tài khoản cũ đã xác minh SĐT', async () => {
  const s = await startPA();
  try {
    const phone = newPhone(), c = await s.patient(phone, SELF);
    const me = await c.me();
    assert.equal(me.account.phone_masked, phone.slice(0, 3) + '****' + phone.slice(-3)); assert.equal(me.account.phone_verified, true); assert.equal(me.account.email_masked, null);
    unthrottle(s);
    const c2 = s.client(), o = await c2.post('/api/patient/auth/otp', { id: phone });
    assert.equal(o.data.channel, 'mock'); assert.equal(o.data.kind, 'phone');
    assert.equal((await c2.post('/api/patient/auth/verify', { id: phone, code: o.data.dev_code })).status, 200);
  } finally { await s.stop(); }
});

test('PA-auth: đặt mật khẩu rồi đăng nhập bằng mật khẩu (SĐT và email), quy tắc mật khẩu, đổi / bỏ mật khẩu', async () => {
  const s = await startPA();
  try {
    const phone = newPhone(), c = await s.patient(phone, SELF);
    // mật khẩu yếu
    for (const bad of ['ngan1', 'chuhoanchinh', '1234567890', '']) assert.equal((await c.post('/api/patient/account/password', { new_password: bad })).status, 400, bad);
    // phiên mới đăng nhập: đặt mật khẩu đầu tiên được
    const set = await c.post('/api/patient/account/password', { new_password: PW1 });
    assert.equal(set.status, 200, JSON.stringify(set.data)); assert.equal(set.data.has_password, true);
    const raw = s.p.pdb.get('SELECT password_hash, password_set_at FROM pa_accounts WHERE id = 1');
    assert.match(raw.password_hash, /^scrypt\$/); assert.ok(!raw.password_hash.includes(PW1)); assert.ok(raw.password_set_at);
    assert.equal((await c.me()).account.has_password, true);
    // đăng nhập bằng mật khẩu, nhiều cách viết SĐT
    for (const id of [phone, phone.replace(/^0/, '+84'), phone.slice(0, 4) + ' ' + phone.slice(4)]) {
      const c2 = s.client(); const r = await login(c2, { id, password: PW1 });
      assert.equal(r.status, 200, id + JSON.stringify(r.data)); assert.equal(r.data.new_account, false); assert.ok(c2.jar.pt);
      assert.equal((await c2.get('/api/patient/me')).status, 200);
    }
    // thêm email (phiên mới), rồi đăng nhập bằng email + mật khẩu
    const mail = newMail();
    const co = await c.post('/api/patient/account/contact/otp', { kind: 'email', value: mail });
    assert.equal(co.status, 200, JSON.stringify(co.data));
    assert.equal((await c.post('/api/patient/account/contact/verify', { kind: 'email', value: mail, code: co.data.dev_code })).status, 200);
    const c3 = s.client(); assert.equal((await login(c3, { id: mail.toUpperCase(), password: PW1 })).status, 200);
    // đổi mật khẩu: cần mật khẩu cũ (phiên chưa xác nhận lại)
    assert.equal((await c.post('/api/patient/account/password', { new_password: PW2 })).status, 403);
    const wrongOld = await c.post('/api/patient/account/password', { old_password: 'SaiMatKhau1', new_password: PW2 });
    assert.equal(wrongOld.status, 400);
    const ch = await c.post('/api/patient/account/password', { old_password: PW1, new_password: PW2 });
    assert.equal(ch.status, 200, JSON.stringify(ch.data));
    assert.equal((await login(s.client(), { id: phone, password: PW1 })).status, 400, 'mật khẩu cũ hết dùng');
    assert.equal((await login(s.client(), { id: phone, password: PW2 })).status, 200);
    // đăng xuất các thiết bị khác khi đổi mật khẩu: phiên của c3 mất, phiên của c còn
    assert.equal((await c3.get('/api/patient/me')).status, 401); assert.equal((await c.get('/api/patient/me')).status, 200);
    // đổi bằng phiên đã xác nhận lại (không cần mật khẩu cũ)
    await c.elevate();
    assert.equal((await c.post('/api/patient/account/password', { new_password: PW1 })).status, 200);
    // bỏ mật khẩu: sai mật khẩu 400; đúng thì thôi; sau đó không đăng nhập bằng mật khẩu nữa
    assert.equal((await c.post('/api/patient/account/password/remove', { password: 'SaiMatKhau1' })).status, 400);
    assert.equal((await c.post('/api/patient/account/password/remove', { password: PW1 })).status, 200);
    assert.equal((await c.post('/api/patient/account/password/remove', { password: PW1 })).status, 409);
    assert.equal((await login(s.client(), { id: phone, password: PW1 })).status, 400);
    assert.equal((await c.me()).account.has_password, false);
    // nhật ký không có SĐT / email rõ
    const au = JSON.stringify(s.p.pdb.all('SELECT action, detail FROM pa_audit'));
    assert.ok(au.includes('password_set') && au.includes('password_change') && au.includes('contact_add'));
    assert.ok(!au.includes(phone) && !au.includes(mail) && !au.includes(PW1));
  } finally { await s.stop(); }
});

test('PA-auth: sai mật khẩu trả lời chung, không lộ tài khoản có tồn tại, khóa tạm 5 lần / định danh', async () => {
  const s = await startPA();
  try {
    const phone = newPhone(), mail = newMail();
    const c = await s.patient(phone, SELF);
    assert.equal((await c.post('/api/patient/account/password', { new_password: PW1 })).status, 200);
    const ghost = newPhone(), ghostMail = newMail();
    const a = await login(s.client(), { id: phone, password: 'SaiMatKhau1' });
    const b = await login(s.client(), { id: ghost, password: 'SaiMatKhau1' });
    const d = await login(s.client(), { id: ghostMail, password: 'SaiMatKhau1' });
    const e = await login(s.client(), { id: 'khong phai dinh danh', password: 'SaiMatKhau1' });
    for (const r of [a, b, d, e]) { assert.equal(r.status, 400); assert.equal(r.data.error, 'Sai thông tin đăng nhập'); }
    // tài khoản có mật khẩu và không có mật khẩu (chỉ mã) cũng trả lời giống nhau
    const noPw = newPhone(); await s.patient(noPw, SELF);
    assert.deepEqual((await login(s.client(), { id: noPw, password: PW1 })).data, a.data);
    // khóa tạm: 5 lần sai (đã sai 1 lần) -> lần thứ 6 bị 429 kể cả khi đúng mật khẩu; định danh giả cũng bị khóa y hệt
    for (let i = 0; i < 4; i++) assert.equal((await login(s.client(), { id: phone, password: 'SaiMatKhau' + i })).status, 400);
    const locked = await login(s.client(), { id: phone, password: PW1 });
    assert.equal(locked.status, 429);
    for (let i = 0; i < 4; i++) await login(s.client(), { id: ghost, password: 'SaiMatKhau' + i });
    assert.equal((await login(s.client(), { id: ghost, password: 'SaiMatKhau9' })).status, 429, 'định danh không có thật cũng khóa y hệt');
    // định danh khác không bị ảnh hưởng; hết hạn khóa (lùi thời gian) thì đăng nhập lại được
    assert.equal((await login(s.client(), { id: noPw, password: 'x' })).status, 400);
    s.p.pdb.run("UPDATE pa_pw_fails SET at = '2000-01-01T00:00:00.000Z'");
    assert.equal((await login(s.client(), { id: phone, password: PW1 })).status, 200);
    // mật khẩu cũ có độ dài lạ không làm hỏng
    assert.equal((await login(s.client(), { id: phone, password: 'a'.repeat(5000) })).status, 400);
    assert.equal((await login(s.client(), { id: phone })).status, 400);
    // tài khoản bị khóa không đăng nhập được bằng mật khẩu, lời chung
    s.p.pdb.run("UPDATE pa_accounts SET status = 'locked' WHERE id = 1");
    const lk = await login(s.client(), { id: phone, password: PW1 }); assert.equal(lk.status, 400); assert.equal(lk.data.error, 'Sai thông tin đăng nhập');
    void mail;
  } finally { await s.stop(); }
});

test('PA-auth: thêm email cho tài khoản SĐT (mã tới email mới), trùng 409, đổi, bỏ, không bỏ định danh cuối', async () => {
  const s = await startPA();
  try {
    const phone = newPhone(), c = await s.patient(phone, SELF), other = await s.patientEmail(newMail());
    const mail = newMail();
    assert.equal((await c.post('/api/patient/account/contact/otp', { kind: 'x', value: mail })).status, 400);
    assert.equal((await c.post('/api/patient/account/contact/otp', { kind: 'email', value: 'abc' })).status, 400);
    assert.equal((await c.post('/api/patient/account/contact/otp', { kind: 'phone', value: mail })).status, 400);
    // email đã thuộc tài khoản khác: bước gửi mã đi đúng đường như địa chỉ trống (200, cùng dạng phản hồi); 409 lời chung chỉ ở bước verify sau khi mã đúng (AU1)
    const taken = await c.post('/api/patient/account/contact/otp', { kind: 'email', value: other.email });
    assert.equal(taken.status, 200, JSON.stringify(taken.data));
    const freeMail = await c.post('/api/patient/account/contact/otp', { kind: 'email', value: newMail() });
    assert.deepEqual(Object.keys(taken.data).sort(), Object.keys(freeMail.data).sort(), 'cùng dạng phản hồi');
    const t409 = await c.post('/api/patient/account/contact/verify', { kind: 'email', value: other.email, code: taken.data.dev_code });
    assert.equal(t409.status, 409); assert.ok(!/đã (được )?(dùng|đăng ký)|của (người|tài khoản) khác/i.test(t409.data.error), t409.data.error); assert.match(t409.data.error, /Nếu đây là tài khoản cũ của bạn, hãy đăng nhập bằng nó/);
    const before = s.emailSvc().mockOutbox().length;
    const co = await c.post('/api/patient/account/contact/otp', { kind: 'email', value: mail });
    assert.equal(co.status, 200); assert.equal(co.data.channel, 'email');
    const mailOut = s.emailSvc().mockOutbox().slice(before).find((m) => m.to === mail);
    assert.ok(mailOut, 'thư mã tới địa chỉ MỚI'); assert.equal(mailOut.template, 'otp_verify');
    // sai mã / mã của địa chỉ khác không dùng được
    assert.equal((await c.post('/api/patient/account/contact/verify', { kind: 'email', value: mail, code: co.data.dev_code === '000000' ? '111111' : '000000' })).status, 400);
    assert.equal((await c.post('/api/patient/account/contact/verify', { kind: 'email', value: newMail(), code: co.data.dev_code })).status, 400);
    const ok = await c.post('/api/patient/account/contact/verify', { kind: 'email', value: mail, code: co.data.dev_code });
    assert.equal(ok.status, 200, JSON.stringify(ok.data));
    let me = await c.me();
    assert.ok(me.account.email_masked && me.account.email_verified && me.account.phone_masked);
    assert.ok((await c.get('/api/patient/notifications')).data.items.some((n) => /thêm email/.test(n.title)));
    // đăng nhập bằng mã gửi tới email mới vào đúng tài khoản này
    const c2 = s.client(), o = await c2.post('/api/patient/auth/otp', { email: mail });
    assert.equal((await c2.post('/api/patient/auth/verify', { email: mail, code: o.data.dev_code })).data.new_account, false);
    assert.equal((await c2.get('/api/patient/me')).data.self_profile_id, me.self_profile_id);
    // đổi email: cần xác nhận lại (đã có email) -> 403, xác nhận bằng mã gửi SĐT rồi đổi được
    const mail2 = newMail();
    const need = await c.post('/api/patient/account/contact/otp', { kind: 'email', value: mail2 });
    assert.equal(need.status, 403); assert.equal(need.data.need_elevation, true);
    await c.elevate();
    const co2 = await c.post('/api/patient/account/contact/otp', { kind: 'email', value: mail2 });
    assert.equal(co2.status, 200);
    assert.equal((await c.post('/api/patient/account/contact/verify', { kind: 'email', value: mail2, code: co2.data.dev_code })).status, 200);
    assert.equal((await s.client().post('/api/patient/auth/verify', { email: mail, code: '123456' })).status, 400);
    assert.equal(s.p.pdb.get('SELECT COUNT(*) n FROM pa_accounts WHERE email_hash IS NOT NULL').n, 2);
    // email cũ giờ dùng được cho tài khoản khác; đổi sang chính email đang dùng -> 400
    assert.equal((await c.post('/api/patient/account/contact/otp', { kind: 'email', value: mail2 })).status, 400);
    assert.equal((await other.post('/api/patient/account/contact/otp', { kind: 'email', value: mail })).status, 403, 'tài khoản kia cũng phải xác nhận lại');
    // thêm SĐT cho tài khoản email: trùng SĐT tài khoản khác -> 409
    const ph409 = await other.post('/api/patient/account/contact/otp', { kind: 'phone', value: phone });
    assert.equal(ph409.status, 200); assert.equal((await other.post('/api/patient/account/contact/verify', { kind: 'phone', value: phone, code: ph409.data.dev_code })).status, 409);
    // bỏ: không bỏ định danh cuối cùng
    assert.equal((await other.post('/api/patient/account/contact/remove', { kind: 'email' })).status, 403);
    await other.elevate();
    const last = await other.post('/api/patient/account/contact/remove', { kind: 'email' });
    assert.equal(last.status, 409, JSON.stringify(last.data));
    assert.equal((await other.post('/api/patient/account/contact/remove', { kind: 'phone' })).status, 409);   // chưa có SĐT
    assert.equal((await c.post('/api/patient/account/contact/remove', { kind: 'email' })).status, 200);
    assert.equal((await c.post('/api/patient/account/contact/remove', { kind: 'phone' })).status, 409);   // đây là định danh cuối
    me = await c.me(); assert.equal(me.account.email_masked, null);
    // nhật ký
    const au = JSON.stringify(s.p.pdb.all('SELECT action, detail FROM pa_audit'));
    assert.ok(au.includes('contact_add') && au.includes('contact_change') && au.includes('contact_remove'));
    assert.ok(!au.includes(mail) && !au.includes(mail2) && !au.includes(phone));
  } finally { await s.stop(); }
});

test('PA-auth: xác nhận lại bằng mật khẩu, bằng mã tới email hoặc SĐT (chọn), sai mật khẩu tính lượt', async () => {
  const s = await startPA();
  try {
    const phone = newPhone(), mail = newMail(), c = await s.patient(phone, SELF);
    // chưa xác nhận lại: việc nhạy cảm bị chặn
    assert.equal((await c.post('/api/patient/account/export')).status, 403);
    // chưa có email: chọn kênh email -> 400
    assert.equal((await c.post('/api/patient/auth/elevate/otp', { channel: 'email' })).status, 400);
    assert.equal((await c.post('/api/patient/auth/elevate', { password: 'Abc12345' })).status, 400, 'chưa có mật khẩu');
    assert.equal((await c.post('/api/patient/account/password', { new_password: PW1 })).status, 200);
    const co = await c.post('/api/patient/account/contact/otp', { kind: 'email', value: mail });
    await c.post('/api/patient/account/contact/verify', { kind: 'email', value: mail, code: co.data.dev_code });
    assert.equal((await c.post('/api/patient/auth/elevate', { password: 'SaiMatKhau1' })).status, 400);
    assert.equal((await c.post('/api/patient/account/export')).status, 403);
    assert.equal((await c.post('/api/patient/auth/elevate', { password: PW1 })).status, 200);
    assert.equal((await c.post('/api/patient/account/export')).status, 200);
    // mã tới email
    const c2 = s.client(); await login(c2, { id: mail, password: PW1 });
    assert.equal((await c2.get('/api/patient/me')).data.elevated, false);
    const eo = await c2.post('/api/patient/auth/elevate/otp', { channel: 'email' });
    assert.equal(eo.status, 200); assert.equal(eo.data.channel, 'email'); assert.equal(s.emailSvc().mockOutbox().filter((m) => m.to === mail).pop().template, 'otp_elevate');
    assert.equal((await c2.post('/api/patient/auth/elevate', { channel: 'phone', code: eo.data.dev_code })).status, 400, 'mã email không dùng cho kênh SĐT');
    assert.equal((await c2.post('/api/patient/auth/elevate', { channel: 'email', code: eo.data.dev_code })).status, 200);
    assert.equal((await c2.get('/api/patient/me')).data.elevated, true);
    // mã tới SĐT (mặc định)
    const c3 = s.client(); await login(c3, { id: phone, password: PW1 });
    await elevPhone(c3);
    assert.equal((await c3.get('/api/patient/me')).data.elevated, true);
    // 5 lần sai mật khẩu khi xác nhận lại thì khóa tạm
    const c4 = s.client(); await login(c4, { id: phone, password: PW1 });
    for (let i = 0; i < 5; i++) await c4.post('/api/patient/auth/elevate', { password: 'SaiMatKhau' + i });
    assert.equal((await c4.post('/api/patient/auth/elevate', { password: PW1 })).status, 429);
  } finally { await s.stop(); }
});

test('PA-auth: tài khoản chỉ có email dùng được hồ sơ người nhà, nhận hồ sơ bằng mã và đặt khám không cần SĐT', async () => {
  const s = await startPA();
  try {
    for (const code of ['PKA']) s.inClinic(code, (sv, db) => {
      const id = db.get('SELECT id FROM users WHERE username = ?', 'bacsi').id;
      for (let wd = 0; wd < 7; wd++) db.run("INSERT INTO doctor_schedules(doctor_id, weekday, start_time, end_time, slot_min) VALUES (?,?,'00:00','23:45',15)", id, wd);
    });
    const c = await s.patientEmail(newMail(), SELF);
    const me = await c.me();
    assert.equal(me.need_onboarding, false); assert.equal(me.profiles.length, 1);
    const kid = await c.post('/api/patient/profiles', { relation: 'child', full_name: 'Nguyễn Bé', dob: '2020-03-04', gender: 'female', confirm_guardian: true });
    assert.equal(kid.status, 200);
    assert.equal((await c.get('/api/patient/clinics')).status, 200);
    // nhận hồ sơ bằng mã in: mã xác thực gửi tới SĐT trên hồ sơ phòng khám (không phải SĐT tài khoản, vì không có)
    const tt = await s.staff('PKA', 'tieptan');
    const created = await tt.post('/api/reception/patients', { full_name: 'Nguyễn Văn An', dob: '1990-05-01', gender: 'male', phone: '0912345699', consent: true });
    assert.equal(created.status, 200, JSON.stringify(created.data));
    const slip = await tt.post(`/api/pa-link/patients/${created.data.id}/claim-slip`);
    const start = await c.post('/api/patient/links/claim/start', { code: slip.data.code });
    assert.equal(start.status, 200, JSON.stringify(start.data)); assert.equal(start.data.need_otp, true); assert.equal(start.data.phone_masked, '091****699');
    const fin = await c.post('/api/patient/links/claim/finish', { claim_id: start.data.claim_id, dob: '1990-05-01', otp: start.data.dev_code });
    assert.equal(fin.status, 200, JSON.stringify(fin.data));
    assert.equal((await c.me()).links.length, 1);
    // đặt khám: chưa có SĐT -> vẫn đặt được bằng tài khoản email
    const date = (() => { const d = new Date(); d.setDate(d.getDate() + 3); return localDate(d); })();
    const doc = s.inClinic('PKA', (sv, db) => db.get('SELECT id FROM users WHERE username = ?', 'bacsi').id);
    const consent = s.inClinic('PKA', (sv) => sv.booking.consent());
    const slots = (await c.get(`/api/patient/clinics/PKA/slots?doctor_id=${doc}&date=${date}`)).data.slots;
    const body = { consent_version: consent.version, doctor_id: doc, start_at: slots[4] };
    const nb = await c.post('/api/patient/clinics/PKA/book', body);
    assert.equal(nb.status, 200, JSON.stringify(nb.data));
    // thêm SĐT (phiên mới) rồi đặt thêm lịch khác vẫn hoạt động
    const phone = newPhone(), po = await c.post('/api/patient/account/contact/otp', { kind: 'phone', value: phone });
    assert.equal(po.status, 200, JSON.stringify(po.data));
    assert.equal((await c.post('/api/patient/account/contact/verify', { kind: 'phone', value: phone, code: po.data.dev_code })).status, 200);
    const ok = await c.post('/api/patient/clinics/PKA/book', { ...body, start_at: slots[5] });
    assert.equal(ok.status, 200, JSON.stringify(ok.data));
    // xóa tài khoản dọn cả email + mật khẩu
    await c.post('/api/patient/account/password', { new_password: PW1 });
    await c.elevate();
    assert.equal((await c.post('/api/patient/account/delete', { confirm: 'XOA' })).status, 200);
    const gone = s.p.pdb.get('SELECT * FROM pa_accounts WHERE id = ?', me.account.id);
    assert.equal(gone.email_hash, null); assert.equal(gone.email_enc, null); assert.equal(gone.password_hash, null); assert.equal(gone.status, 'deleted');
  } finally { await s.stop(); }
});

test('PA-auth: onboarding cho thêm email / mật khẩu trước khi hoàn tất; chưa onboard thì các việc khác vẫn bị chặn', async () => {
  const s = await startPA();
  try {
    const phone = newPhone(), mail = newMail(), c = s.client();
    const o = await c.post('/api/patient/auth/otp', { phone });
    await c.post('/api/patient/auth/verify', { phone, code: o.data.dev_code });
    assert.equal((await c.get('/api/patient/profiles')).status, 403);
    const co = await c.post('/api/patient/account/contact/otp', { kind: 'email', value: mail });
    assert.equal(co.status, 200, JSON.stringify(co.data));
    assert.equal((await c.post('/api/patient/account/contact/verify', { kind: 'email', value: mail, code: co.data.dev_code })).status, 200);
    assert.equal((await c.post('/api/patient/account/password', { new_password: PW1 })).status, 200);
    assert.equal((await c.post('/api/patient/account/contact/remove', { kind: 'email' })).status, 403);   // việc khác vẫn bị chặn (onboard / xác nhận lại)
    const t = (await c.get('/api/patient/terms')).data;
    assert.equal((await c.post('/api/patient/onboard', { ...SELF, accept_terms: true, terms_version: t.version })).status, 200);
    assert.equal((await login(s.client(), { id: mail, password: PW1 })).status, 200);
  } finally { await s.stop(); }
});

test('PA-auth: chạy thật qua cổng email HTTP giả: có thư thật, KHÔNG có dev_code, mã lấy từ thư', async () => {
  const got = [];
  const hs = http.createServer((req, res) => { let b = ''; req.on('data', (x) => { b += x; }); req.on('end', () => { got.push(JSON.parse(b)); res.writeHead(200, { 'Content-Type': 'application/json' }); res.end('{"ok":true,"id":"H1"}'); }); });
  await new Promise((r) => hs.listen(0, '127.0.0.1', r));
  Object.assign(process.env, { EMAIL_PROVIDER: 'http', EMAIL_HTTP_URL: `http://127.0.0.1:${hs.address().port}/send`, EMAIL_HTTP_SECRET: 'sec', EMAIL_FROM: 'noreply@bonedoc.vn', EMAIL_ALLOW_LOCAL: '1' });
  const s = await startPA();
  try {
    const mail = newMail(), c = s.client();
    const o = await c.post('/api/patient/auth/otp', { email: mail });
    assert.equal(o.status, 200, JSON.stringify(o.data)); assert.equal(o.data.channel, 'email'); assert.equal(o.data.dev_code, undefined, 'chạy thật thì không trả mã');
    await s.emailSvc().drain();
    const m = got.find((x) => x.to === mail);
    assert.ok(m, 'thư đã gửi qua cổng'); assert.match(m.subject, /Mã đăng nhập/);
    const code = m.text.match(/\d{6}/)[0];
    assert.equal(s.emailSvc().mockOutbox().length, 0, 'không dùng hộp thư mô phỏng');
    assert.equal((await c.post('/api/patient/auth/verify', { email: mail, code: code === '000000' ? '111111' : '000000' })).status, 400);
    const v = await c.post('/api/patient/auth/verify', { email: mail, code });
    assert.equal(v.status, 200, JSON.stringify(v.data)); assert.equal(v.data.new_account, true);
    // mã đã dùng không dùng lại; thêm SĐT-email cũng không lộ dev_code
    assert.equal((await c.post('/api/patient/auth/verify', { email: mail, code })).status, 400);
    const t = (await c.get('/api/patient/terms')).data;
    await c.post('/api/patient/onboard', { ...SELF, accept_terms: true, terms_version: t.version });
    // thêm email thứ hai qua đổi email: cần xác nhận lại bằng mã gửi qua email thật
    const eo = await c.post('/api/patient/auth/elevate/otp', { channel: 'email' });
    assert.equal(eo.status, 200); assert.equal(eo.data.dev_code, undefined);
    await s.emailSvc().drain();
    const m2 = got.filter((x) => x.to === mail).pop(); assert.match(m2.subject, /xác nhận|Mã/i);
    assert.equal((await c.post('/api/patient/auth/elevate', { channel: 'email', code: m2.text.match(/\d{6}/)[0] })).status, 200);
  } finally { await s.stop(); await new Promise((r) => hs.close(r)); resetEnv(); }
});
