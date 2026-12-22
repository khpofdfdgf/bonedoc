// Đợt 8 (FX-AUTH): sửa phát hiện rà soát bảo mật AU1-AU10, NF1, NF3 (nền tảng), NF5, NF11 cho app người bệnh và cổng email.
// Không phụ thuộc giờ trong ngày; IP giả lập qua X-Forwarded-For (TRUST_PROXY=1, trả lại sau test).
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('node:crypto');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { startPA } = require('./pa_helper');
const { ipBucket } = require('../core/ipbucket');
const EL = require('../platform/modules/email/lib');

const SELF = { full_name: 'Nguyễn Văn An', dob: '1990-05-01', gender: 'male' };
let seq = 0;
const newPhone = () => '0914' + String(500000 + ++seq).slice(-6);
const newMail = () => `sec${++seq}.${crypto.randomBytes(3).toString('hex')}@example.vn`;
const ip = (a) => ({ 'X-Forwarded-For': a });
const saved = { TRUST_PROXY: process.env.TRUST_PROXY };
const proxyOn = () => { process.env.TRUST_PROXY = '1'; };
const proxyOff = () => { if (saved.TRUST_PROXY === undefined) delete process.env.TRUST_PROXY; else process.env.TRUST_PROXY = saved.TRUST_PROXY; };
// Đẩy mốc tạo mã lùi 2 phút (qua giới hạn gửi lại 60 giây nhưng vẫn trong cửa sổ 10 phút / 1 giờ)
const age = (s, ms = 120e3) => { const t = new Date(Date.now() - ms).toISOString(); s.p.pdb.run('UPDATE pa_otps SET created_at = ?', t); s.p.pdb.run('UPDATE email_otp SET created_at = ?', t); };
const ageLog = (s) => s.p.pdb.run('UPDATE email_log SET created_at = ?', new Date(Date.now() - 3 * 3600e3).toISOString());   // qua giới hạn 5 thư / 10 phút / địa chỉ
const patientsSvc = (s, code = 'PKA') => s.p.tenants.open(code).app.ctx.platform.services.patients;
const wrong = (code) => (code === '000000' ? '111111' : '000000');
const outboxTo = (s, to, tpl) => s.emailSvc().mockOutbox().filter((m) => m.to === to && (!tpl || m.template === tpl));

test('ipBucket: IPv4 giữ nguyên, IPv6 gộp /64, ::ffff:a.b.c.d là IPv4', () => {
  assert.equal(ipBucket('1.2.3.4'), '1.2.3.4');
  assert.equal(ipBucket('::ffff:1.2.3.4'), '1.2.3.4');
  assert.equal(ipBucket('::ffff:0102:0304'), '1.2.3.4');
  assert.equal(ipBucket('2001:db8:1:2::a'), ipBucket('2001:db8:1:2:ffff:ffff:ffff:ffff'));
  assert.equal(ipBucket('2001:DB8:1:2::a'), ipBucket('2001:db8:1:2:0:0:0:b'));
  assert.notEqual(ipBucket('2001:db8:1:2::a'), ipBucket('2001:db8:1:3::a'));
  assert.equal(ipBucket('fe80::1%eth0'), ipBucket('fe80::2'));
  assert.equal(ipBucket(''), null); assert.equal(ipBucket('không phải ip'), null); assert.equal(ipBucket(null), null);
});

test('email lib: limitKey bỏ +tag và dấu chấm gmail; mẫu security_notice / report_ready / payslip_ready / backup_alert lọc biến', () => {
  assert.equal(EL.limitKey('A.B+x@Gmail.com'), 'ab@gmail.com');
  assert.equal(EL.limitKey('a.b+y@googlemail.com'), 'ab@gmail.com');
  assert.equal(EL.limitKey('a.b+y@x.vn'), 'a.b@x.vn');   // dấu chấm chỉ gộp với gmail
  // security_notice: chỉ nhận thay đổi trong danh sách cố định
  for (const ch of EL.SECURITY_CHANGES) { const r = EL.render('security_notice', { change: ch, time: '13:34 22/12/2026' }); assert.equal(r.subject, 'Tài khoản app người bệnh vừa thay đổi'); assert.ok(r.text.includes(ch)); assert.ok(r.text.includes('Nếu không phải bạn, hãy đăng nhập và đổi mật khẩu, hoặc liên hệ phòng khám.')); }
  assert.throws(() => EL.render('security_notice', { change: 'đổi email thành x@y.vn', time: '1' }), /danh sách/);
  assert.throws(() => EL.render('security_notice', { time: '1' }), /thiếu/);
  // report_ready
  const rr = EL.render('report_ready', { report: 'Doanh thu tháng 11', clinic: 'PK Mẫu', link: '/reports?id=3' });
  assert.ok(rr.subject.includes('Doanh thu tháng 11') && rr.text.includes('/reports?id=3'));
  assert.ok(EL.render('report_ready', { report: 'a', clinic: 'b', link: 'https://pk.example.vn/app#reports' }).text.includes('https://pk.example.vn/app#reports'));
  for (const bad of ['http://x.vn/a', 'javascript:alert(1)', '//evil.vn/x', 'reports/1', '/a b', '/a\r\nBcc: x@y.vn', 'https://x.vn/<s>']) assert.throws(() => EL.render('report_ready', { report: 'a', clinic: 'b', link: bad }), /không hợp lệ/, bad);
  const long = EL.render('report_ready', { report: 'x'.repeat(200), clinic: 'b', link: '/r' });
  assert.ok(long.subject.length <= 'Báo cáo "" đã sẵn sàng'.length + 80);
  assert.ok(!EL.render('report_ready', { report: 'a\r\nBcc: x@y.vn<>', clinic: 'b', link: '/r' }).subject.includes('\n'));
  // payslip_ready
  assert.ok(EL.render('payslip_ready', { period: '11/2026', clinic: 'PK', link: '/hr' }).subject.includes('11/2026'));
  for (const bad of ['13/2026', '2026-11', '1/2026', '11/26', '11/2026 x']) assert.throws(() => EL.render('payslip_ready', { period: bad, clinic: 'PK', link: '/hr' }), /không hợp lệ/, bad);
  // backup_alert
  for (const pr of EL.BACKUP_PROBLEMS) assert.ok(EL.render('backup_alert', { clinic: 'PK', problem: pr, time: '13:34 22/12/2026' }).text.includes(pr));
  assert.throws(() => EL.render('backup_alert', { clinic: 'PK', problem: 'ổ đĩa đầy', time: '1' }), /danh sách/);
  // không có số liệu / dữ liệu sức khỏe: các mẫu mới chỉ có biến đã khai báo
  for (const k of ['security_notice', 'report_ready', 'payslip_ready', 'backup_alert']) assert.equal(EL.TEMPLATES[k].kind, 'notice');
});

test('AU1: contact/otp không phân biệt định danh đã có chủ; 409 lời chung chỉ ở verify sau khi mã đúng; giới hạn 5 mã / giờ / tài khoản', async () => {
  const s = await startPA();
  try {
    const owner = await s.patient(newPhone(), SELF);
    const c = await s.patientEmail(newMail());
    const free = await c.post('/api/patient/account/contact/otp', { kind: 'phone', value: newPhone() });
    const taken = await c.post('/api/patient/account/contact/otp', { kind: 'phone', value: owner.phone });
    assert.equal(free.status, 200); assert.equal(taken.status, 200);
    assert.deepEqual(Object.keys(free.data).sort(), Object.keys(taken.data).sort());
    assert.equal(free.data.channel, taken.data.channel);
    assert.equal(s.p.pdb.get('SELECT COUNT(*) n FROM pa_otps WHERE purpose = ?', 'contact').n, 2, 'cùng đường gửi mã, cùng bộ đếm');
    const v = await c.post('/api/patient/account/contact/verify', { kind: 'phone', value: owner.phone, code: taken.data.dev_code });
    assert.equal(v.status, 409); assert.equal(v.data.error, 'Không dùng được số điện thoại này cho tài khoản của bạn. Nếu đây là tài khoản cũ của bạn, hãy đăng nhập bằng nó.');
    assert.equal((await c.me()).account.phone_masked, null, 'chưa thêm gì');
    // dò hàng loạt: tới lần thứ 6 trong giờ thì 429, cả định danh có chủ lẫn chưa có
    const r = [];
    for (let i = 0; i < 4; i++) r.push((await c.post('/api/patient/account/contact/otp', { kind: 'phone', value: newPhone() })).status);
    assert.deepEqual(r, [200, 200, 200, 429], 'đã 2 mã, thêm 3 mã nữa thì mã thứ 6 bị chặn');
  } finally { await s.stop(); }
});

test('AU2 + AU3: kẻ xin mã (IP A) không khóa nạn nhân (IP B), mã nạn nhân đã nhận vẫn dùng được; IPv6 cùng /64 chung bộ đếm', async () => {
  proxyOn();
  const s = await startPA();
  try {
    const victim = newPhone(), vc = s.client();
    const mine = await vc.post('/api/patient/auth/otp', { phone: victim }, ip('9.9.9.9'));   // nạn nhân xin mã trước
    assert.equal(mine.status, 200);
    const atk = s.client(), got = [];
    for (let i = 0; i < 4; i++) { age(s); got.push((await atk.post('/api/patient/auth/otp', { phone: victim }, ip('6.6.6.6'))).status); }
    assert.deepEqual(got, [200, 200, 200, 429], 'kẻ tấn công bị giới hạn 3 mã / 10 phút theo IP');
    assert.equal(s.p.pdb.get("SELECT COUNT(*) n FROM pa_otps WHERE used_at IS NULL AND phone_hash = (SELECT phone_hash FROM pa_otps LIMIT 1)").n, 3, 'giữ tối đa 3 mã còn hạn');
    // mã nạn nhân nhận trước đó đã bị thay (quá 3 mã còn hạn)? Mã mới nhất của nạn nhân + 2 mã sau: kiểm riêng bằng ca dưới
    age(s);
    const again = await s.client().post('/api/patient/auth/otp', { phone: victim }, ip('9.9.9.9'));
    assert.equal(again.status, 200, 'nạn nhân (IP B) vẫn xin được mã');
    assert.equal((await s.client().post('/api/patient/auth/verify', { phone: victim, code: again.data.dev_code }, ip('9.9.9.9'))).status, 200);
    // ca 2: mã nạn nhân nhận TRƯỚC vẫn dùng được sau khi kẻ tấn công xin 2 mã mới (tổng 3 mã còn hạn)
    const v2 = newPhone(), mine2 = await s.client().post('/api/patient/auth/otp', { phone: v2 }, ip('9.9.9.9'));
    for (let i = 0; i < 2; i++) { age(s); assert.equal((await atk.post('/api/patient/auth/otp', { phone: v2 }, ip('6.6.6.6'))).status, 200); }
    assert.equal((await s.client().post('/api/patient/auth/verify', { phone: v2, code: mine2.data.dev_code }, ip('9.9.9.9'))).status, 200, 'mã nạn nhân nhận trước vẫn dùng được');
    assert.equal(s.p.pdb.get('SELECT COUNT(*) n FROM pa_otps WHERE used_at IS NULL AND phone_hash = (SELECT phone_hash FROM pa_otps WHERE id = (SELECT MAX(id) FROM pa_otps))').n, 0, 'dùng một mã thì các mã còn lại hết hiệu lực');
    // IPv6: hai địa chỉ cùng /64 dùng chung bộ đếm
    const v3 = newPhone(), a6 = s.client(), res = [];
    for (const addr of ['2001:db8:aa:bb::1', '2001:db8:aa:bb::2', '2001:db8:aa:bb:1:2:3:4', '2001:db8:aa:bb::ffff']) { age(s); res.push((await a6.post('/api/patient/auth/otp', { phone: v3 }, ip(addr))).status); }
    assert.deepEqual(res, [200, 200, 200, 429], 'cùng /64 là một IP');
    age(s); assert.equal((await a6.post('/api/patient/auth/otp', { phone: v3 }, ip('2001:db8:aa:cc::1'))).status, 200, 'khác /64 thì khác bộ đếm');
    // ::ffff:1.2.3.4 coi là IPv4 1.2.3.4
    const v4 = newPhone(), r4 = [];
    for (const addr of ['1.2.3.4', '::ffff:1.2.3.4', '1.2.3.4', '::ffff:1.2.3.4']) { age(s); r4.push((await s.client().post('/api/patient/auth/otp', { phone: v4 }, ip(addr))).status); }
    assert.deepEqual(r4, [200, 200, 200, 429]);
    // 8 mã / giờ / (mục đích, SĐT) từ mọi IP
    const v5 = newPhone(), r5 = [];
    for (let i = 0; i < 9; i++) { age(s); r5.push((await s.client().post('/api/patient/auth/otp', { phone: v5 }, ip('7.7.7.' + i))).status); }
    assert.equal(r5[8], 429);
  } finally { proxyOff(); await s.stop(); }
});

test('AU2 (email): giới hạn theo (mục đích, địa chỉ, dải IP); mã mới không vô hiệu mã cũ; AU3: +tag / dấu chấm gmail đếm chung', async () => {
  proxyOn();
  const s = await startPA();
  try {
    const victim = newMail(), vc = s.client();
    const mine = await vc.post('/api/patient/auth/otp', { email: victim }, ip('9.9.9.9'));
    assert.equal(mine.status, 200);
    const atk = s.client(), got = [];
    for (let i = 0; i < 4; i++) { age(s); got.push((await atk.post('/api/patient/auth/otp', { email: victim }, ip('6.6.6.6'))).status); }
    assert.deepEqual(got, [200, 200, 200, 429], 'kẻ tấn công (một IP) bị giới hạn 3 mã / 10 phút');
    age(s);
    assert.equal((await s.client().post('/api/patient/auth/otp', { email: victim }, ip('9.9.9.9'))).status, 200, 'nạn nhân vẫn xin được');
    // mã nạn nhân nhận đầu tiên vẫn dùng được (chưa quá 3 mã còn hạn)
    const v2 = newMail(), m2 = await s.client().post('/api/patient/auth/otp', { email: v2 }, ip('9.9.9.9'));
    age(s); assert.equal((await atk.post('/api/patient/auth/otp', { email: v2 }, ip('6.6.6.6'))).status, 200);
    assert.equal((await s.client().post('/api/patient/auth/verify', { email: v2, code: m2.data.dev_code }, ip('9.9.9.9'))).status, 200);
    // gmail: a+1, a+2, a.b... cùng một hộp thư thì đếm chung (10 mã / ngày / hộp thư)
    const base = 'tai.khoan' + crypto.randomBytes(2).toString('hex'), codes = [];
    const forms = (i) => [`${base}+${i}@gmail.com`, `${base.replace('.', '')}+z${i}@googlemail.com`, `${base}@gmail.com`.replace('.', i % 2 ? '.' : '')][i % 3];
    let blocked = 0;
    for (let i = 0; i < 14; i++) { age(s); const r = await s.client().post('/api/patient/auth/otp', { email: forms(i) }, ip('5.5.5.' + (i + 1))); codes.push(r.status); if (r.status === 429) blocked++; }
    assert.ok(blocked >= 4, 'sau 10 mã / ngày tới một hộp thư gmail thì chặn: ' + codes.join());
    assert.ok(codes.filter((x) => x === 200).length <= 10);
    // hai IPv6 cùng /64 chung bộ đếm email
    const v3 = newMail(), r6 = [];
    for (const addr of ['2001:db8:11:22::1', '2001:db8:11:22::2', '2001:db8:11:22::3']) { age(s); r6.push((await s.client().post('/api/patient/auth/otp', { email: v3 }, ip(addr))).status); }
    assert.deepEqual(r6, [200, 200, 200]);
    age(s); assert.equal((await s.client().post('/api/patient/auth/otp', { email: v3 }, ip('2001:db8:11:22::4'))).status, 429);
  } finally { proxyOff(); await s.stop(); }
});

test('AU3: cổng email báo status otp_today / otp_daily_max / near_limit và cảnh báo một lần khi đạt 80% hạn mức mã trong ngày', async () => {
  const keep = process.env.EMAIL_OTP_DAILY_MAX;
  process.env.EMAIL_OTP_DAILY_MAX = '10';
  const s = await startPA();
  try {
    const em = s.emailSvc();
    assert.deepEqual([em.status().otp_today, em.status().otp_daily_max, em.status().near_limit], [0, 10, false]);
    for (let i = 0; i < 7; i++) em.otp.send({ email: newMail(), purpose: 'login', ip: '3.3.3.' + i });
    assert.equal(em.status().near_limit, false, '7 / 10 chưa tới 80%');
    for (let i = 7; i < 9; i++) em.otp.send({ email: newMail(), purpose: 'login', ip: '3.3.3.' + i });
    assert.equal(em.status().otp_today, 9); assert.equal(em.status().near_limit, true);
    const st = em.status(); assert.ok('otp_today' in st && 'otp_daily_max' in st && 'near_limit' in st);
  } finally { if (keep === undefined) delete process.env.EMAIL_OTP_DAILY_MAX; else process.env.EMAIL_OTP_DAILY_MAX = keep; await s.stop(); }
});

test('AU7: sai mật khẩu bằng email rồi bằng SĐT của cùng tài khoản dùng chung khóa theo tài khoản; chỉ khóa tài khoản thì trả lỗi chung (400), không 429', async () => {
  const s = await startPA();
  try {
    const phone = newPhone(), c = await s.patient(phone, SELF), mail = newMail();
    const co = await c.post('/api/patient/account/contact/otp', { kind: 'email', value: mail });
    assert.equal((await c.post('/api/patient/account/contact/verify', { kind: 'email', value: mail, code: co.data.dev_code })).status, 200);
    assert.equal((await c.post('/api/patient/account/password', { new_password: 'CuaToi2026xyz' })).status, 200);
    const login = (id, password) => s.client().post('/api/patient/auth/password', { id, password });
    for (let i = 0; i < 5; i++) assert.equal((await login(mail, 'sai-mat-khau-1')).status, 400);
    assert.equal((await login(mail, 'sai-mat-khau-1')).status, 429, 'khóa theo định danh email');
    const r = await login(phone, 'CuaToi2026xyz');   // mật khẩu đúng nhưng tài khoản đã bị khóa
    assert.equal(r.status, 400); assert.equal(r.data.error, 'Sai thông tin đăng nhập');
    const unknown = await login(newPhone(), 'sai-mat-khau-1');
    assert.equal(unknown.status, 400); assert.equal(unknown.data.error, r.data.error);
    // lỗi tính vào khóa theo định danh SĐT: 4 lần nữa (đã 1) thì 429 như mọi định danh
    for (let i = 0; i < 4; i++) assert.equal((await login(phone, 'sai-mat-khau-1')).status, 400);
    assert.equal((await login(phone, 'sai-mat-khau-1')).status, 429);
  } finally { await s.stop(); }
});

test('AU8: nhập sai mã tích lũy 15 lần / ngày và 40 lần / 7 ngày thì 429, mật khẩu vẫn đăng nhập được', async () => {
  const s = await startPA();
  try {
    const phone = newPhone(), c = await s.patient(phone, SELF);
    assert.equal((await c.post('/api/patient/account/password', { new_password: 'CuaToi2026xyz' })).status, 200);
    const cl = s.client();
    let last;
    for (let round = 0; round < 3; round++) {
      age(s, 700e3);
      const o = await cl.post('/api/patient/auth/otp', { phone });
      assert.equal(o.status, 200, JSON.stringify(o.data)); last = o.data.dev_code;
      for (let i = 0; i < 5; i++) { const r = await cl.post('/api/patient/auth/verify', { phone, code: wrong(last) }); assert.ok([400, 429].includes(r.status)); }
    }
    assert.equal(s.p.pdb.get('SELECT COUNT(*) n FROM pa_otp_fails').n, 15);
    age(s, 700e3);
    const o4 = await cl.post('/api/patient/auth/otp', { phone });
    const ok = await cl.post('/api/patient/auth/verify', { phone, code: o4.data.dev_code });
    assert.equal(ok.status, 429); assert.equal(ok.data.error, 'Nhập sai mã quá nhiều lần. Thử lại sau hoặc đăng nhập bằng mật khẩu.');
    assert.equal((await s.client().post('/api/patient/auth/password', { id: phone, password: 'CuaToi2026xyz' })).status, 200, 'mật khẩu không bị khóa theo bộ đếm này');
    // 40 lần / 7 ngày: dồn 40 dòng ở 3 ngày trước (ngoài cửa sổ 1 ngày)
    const key = s.p.pdb.get('SELECT key_hash FROM pa_otp_fails LIMIT 1').key_hash, d3 = new Date(Date.now() - 3 * 864e5).toISOString();
    s.p.pdb.run('DELETE FROM pa_otp_fails');
    assert.equal((await cl.post('/api/patient/auth/verify', { phone, code: o4.data.dev_code })).status, 200, 'hết bộ đếm ngày thì mã đúng vào được');
    for (let i = 0; i < 40; i++) s.p.pdb.run('INSERT INTO pa_otp_fails(key_hash, purpose, at) VALUES (?,?,?)', key, 'login', d3);
    age(s, 700e3);
    const o5 = await cl.post('/api/patient/auth/otp', { phone });
    assert.equal((await cl.post('/api/patient/auth/verify', { phone, code: o5.data.dev_code })).status, 429);
  } finally { await s.stop(); }
});

test('AU8 (email): 15 lần sai / ngày mỗi (địa chỉ, mục đích) thì 429', async () => {
  const s = await startPA();
  try {
    const em = s.emailSvc(), mail = newMail();
    for (let round = 0; round < 3; round++) {
      age(s, 700e3);
      const o = em.otp.send({ email: mail, purpose: 'login', ip: '4.4.4.4' });
      for (let i = 0; i < 5; i++) assert.throws(() => em.otp.verify({ email: mail, purpose: 'login', code: wrong(o.dev_code) }), (e) => [400, 429].includes(e.status));
    }
    age(s, 700e3);
    const o = em.otp.send({ email: mail, purpose: 'login', ip: '4.4.4.4' });
    assert.throws(() => em.otp.verify({ email: mail, purpose: 'login', code: o.dev_code }), (e) => e.status === 429 && /Thử lại sau hoặc đăng nhập bằng mật khẩu/.test(e.message));
    // mục đích khác không bị ảnh hưởng
    const o2 = em.otp.send({ email: mail, purpose: 'elevate', ip: '4.4.4.5', template: 'otp_elevate' });
    assert.equal(em.otp.verify({ email: mail, purpose: 'elevate', code: o2.dev_code }), true);
  } finally { await s.stop(); }
});

test('AU9: đặt / đổi / bỏ mật khẩu, thêm / đổi / bỏ SĐT và email gửi thư security_notice tới email đã xác minh (email CŨ khi đổi / bỏ), lỗi gửi không hỏng việc đổi', async () => {
  const s = await startPA();
  try {
    const mail = newMail(), c = await s.patientEmail(mail);
    const notices = () => outboxTo(s, mail, 'security_notice').map((m) => m.text);
    ageLog(s);
    assert.equal((await c.post('/api/patient/account/password', { new_password: 'CuaToi2026xyz' })).status, 200);
    assert.ok(notices().some((t) => t.includes('đặt mật khẩu')));
    const phone = newPhone(), po = await c.post('/api/patient/account/contact/otp', { kind: 'phone', value: phone });
    assert.equal((await c.post('/api/patient/account/contact/verify', { kind: 'phone', value: phone, code: po.data.dev_code })).status, 200);
    assert.ok(notices().some((t) => t.includes('thêm số điện thoại')));
    assert.ok(!notices().some((t) => t.includes(phone) || t.includes(phone.slice(1))), 'không chứa SĐT mới');
    age(s); await c.elevate(); ageLog(s);
    assert.equal((await c.post('/api/patient/account/password', { old_password: 'CuaToi2026xyz', new_password: 'DoiMoi2026abc' })).status, 200);
    assert.ok(notices().some((t) => t.includes('đổi mật khẩu')));
    // đổi email: thư tới email CŨ, không chứa email mới
    ageLog(s);
    const mail2 = newMail(), eo = await c.post('/api/patient/account/contact/otp', { kind: 'email', value: mail2 });
    assert.equal((await c.post('/api/patient/account/contact/verify', { kind: 'email', value: mail2, code: eo.data.dev_code })).status, 200);
    assert.ok(notices().some((t) => t.includes('đổi email')));
    assert.ok(!notices().some((t) => t.includes(mail2)));
    assert.equal(outboxTo(s, mail2, 'security_notice').length, 0, 'email mới không nhận thư báo');
    // bỏ SĐT / bỏ mật khẩu: thư tới email hiện tại (mail2)
    age(s); await c.elevate(); ageLog(s);
    assert.equal((await c.post('/api/patient/account/contact/remove', { kind: 'phone' })).status, 200);
    assert.ok(outboxTo(s, mail2, 'security_notice').some((m) => m.text.includes('bỏ số điện thoại')));
    ageLog(s);
    assert.equal((await c.post('/api/patient/account/password/remove', { password: 'DoiMoi2026abc' })).status, 200);
    assert.ok(outboxTo(s, mail2, 'security_notice').some((m) => m.text.includes('bỏ mật khẩu')));
    for (const m of outboxTo(s, mail2, 'security_notice').concat(outboxTo(s, mail, 'security_notice'))) assert.equal(m.subject, 'Tài khoản app người bệnh vừa thay đổi');
    // lỗi gửi thư không làm hỏng việc đổi
    const svc = s.emailSvc(), orig = svc.send;
    svc.send = () => { throw new Error('cổng email hỏng'); };
    try {
      age(s); await c.elevate();
      assert.equal((await c.post('/api/patient/account/password', { new_password: 'LanNua2026qwe' })).status, 200);
    } finally { svc.send = orig; }
    assert.equal((await c.me()).account.has_password, true);
  } finally { await s.stop(); }
});

test('AU10: mật khẩu người bệnh chặn mật khẩu phổ biến, chứa 6 số của SĐT, chứa phần đầu email', async () => {
  const s = await startPA();
  try {
    const phone = '0913900077', c = await s.patient(phone, SELF);
    const set = (pw) => c.post('/api/patient/account/password', { new_password: pw });
    for (const bad of ['12345678a', 'MatKhau1', 'ANHYEUEM1', 'abc12345', 'Password1', 'qwerty123']) { const r = await set(bad); assert.equal(r.status, 400, bad); assert.match(r.data.error, /quá phổ biến/, bad); }
    for (const bad of ['0913900077ab', 'xx913900zz1', 'ab390007x7', 'Khoa390007Moi']) { const r = await set(bad); assert.equal(r.status, 400, bad); assert.match(r.data.error, /số điện thoại/, bad); }
    assert.equal((await set('Khoa91390Moi1')).status, 200, 'chỉ 5 số liền nhau thì được');
    // email: phần trước @ (>= 4 ký tự) không được nằm trong mật khẩu
    const mail = 'nguyenvanan.2026@example.vn', c2 = await s.patientEmail(mail);
    for (const bad of ['Nguyenvanan.2026!', 'xxNGUYENVANAN.2026zz1']) { const r = await c2.post('/api/patient/account/password', { new_password: bad }); assert.equal(r.status, 400, bad); assert.match(r.data.error, /email/, bad); }
    assert.equal((await c2.post('/api/patient/account/password', { new_password: 'Nguyen-Khac-77' })).status, 200);
    assert.equal((await c.post('/api/patient/account/password', { old_password: 'Khoa91390Moi1', new_password: 'ab' })).status, 400);
  } finally { await s.stop(); }
});

// ---------- NF1 / NF3 / NF11 / NF5 ----------
function linkRow(s, accountPhone, code, patientId) {
  const acc = s.p.pdb.get('SELECT a.id FROM pa_accounts a WHERE a.phone_hash IS NOT NULL ORDER BY a.id DESC LIMIT 1');
  const prof = s.p.pdb.get("SELECT id FROM pa_profiles WHERE account_id = ? AND relation = 'self'", acc.id);
  s.p.pdb.run("INSERT INTO pa_links(profile_id, tenant_code, patient_id, patient_code, method, level, status) VALUES (?,?,?,?,?,?,?)", prof.id, code, patientId, 'BN' + patientId, 'staff', 'M1', 'active');
  return { accountId: acc.id, profileId: prof.id };
}
const notifCount = (s) => s.p.pdb.get('SELECT COUNT(*) n FROM pa_notifications').n;

test('NF1: notifyPatient / notify thiếu tenantCode trả 0 và không ghi gì; hai phòng khám cùng patient_id không lẫn', async () => {
  const s = await startPA();
  try {
    await s.patient(newPhone(), SELF);
    linkRow(s, null, 'PKB', 77);
    const ps = patientsSvc(s, 'PKA');
    const warn = console.warn; let warned = 0; console.warn = () => { warned++; };
    try {
      assert.equal(ps.notifyPatient({ patientId: 77, kind: 'queue', title: 'Sắp đến lượt' }), 0, 'thiếu tenantCode');
      assert.equal(ps.notifyPatient({ tenantCode: 'PKA', patientId: 77, kind: 'queue', title: 'Sắp đến lượt' }), 0, 'liên kết ở PKB, gọi từ PKA');
      assert.equal(ps.notify({ profile_id: 1, kind: 'x', title: 'y' }), 0, 'notify thiếu tenant_code');
    } finally { console.warn = warn; }
    assert.equal(notifCount(s), 0, 'không ghi gì');
    assert.ok(warned <= 1, 'cảnh báo một lần');
    assert.equal(ps.notifyPatient({ tenantCode: 'PKB', patientId: 77, kind: 'queue', title: 'Sắp đến lượt' }), 1);
    assert.equal(notifCount(s), 1);
  } finally { await s.stop(); }
});

test('NF3: notifyPatient nhận patientIds (hồ sơ đã gộp), mỗi hồ sơ người chỉ một dòng, cách gọi cũ giữ nguyên', async () => {
  const s = await startPA();
  try {
    await s.patient(newPhone(), SELF);
    linkRow(s, null, 'PKB', 77);   // liên kết ở hồ sơ phụ 77; hồ sơ chính là 88
    const ps = patientsSvc(s, 'PKB');
    assert.equal(ps.notifyPatient({ tenantCode: 'PKB', patientId: 88, kind: 'followup', title: 'Nhắc tái khám' }), 0, 'cách cũ: chỉ id 88, không có liên kết');
    assert.equal(ps.notifyPatient({ tenantCode: 'PKB', patientId: 88, patientIds: [77, 88], kind: 'followup', title: 'Nhắc tái khám' }), 1);
    assert.equal(ps.notifyPatient({ tenantCode: 'PKB', patientId: 77, patientIds: [77, 77, 88], kind: 'followup', title: 'Nhắc tái khám' }), 1, 'không lặp');
    assert.equal(notifCount(s), 2);
    assert.equal(ps.notifyPatient({ tenantCode: 'PKB', patientId: 77, kind: 'followup', title: 'Cũ' }), 1);
    // hai hồ sơ phòng khám (77 và 78) cùng liên kết một hồ sơ người? mỗi (tài khoản, hồ sơ) một dòng
    const acc = s.p.pdb.get('SELECT id FROM pa_accounts ORDER BY id DESC LIMIT 1'), prof = s.p.pdb.get('SELECT id FROM pa_profiles WHERE account_id = ?', acc.id);
    s.p.pdb.run("INSERT INTO pa_links(profile_id, tenant_code, patient_id, method, level, status) VALUES (?,?,?,?,?,?)", prof.id, 'PKB', 78, 'staff', 'M1', 'active');
    const before = notifCount(s);
    assert.equal(ps.notifyPatient({ tenantCode: 'PKB', patientId: 78, patientIds: [77, 78], kind: 'followup', title: 'Hai liên kết' }), 1);
    assert.equal(notifCount(s), before + 1);
  } finally { await s.stop(); }
});

test('NF11: notify bỏ qua tài khoản không active; tin promo vào hộp thư nhưng không gửi thông báo đẩy', async () => {
  const s = await startPA();
  try {
    await s.patient(newPhone(), SELF);
    const { accountId } = linkRow(s, null, 'PKB', 5);
    const ps = patientsSvc(s, 'PKB');
    // móc đẩy đếm số lần được gọi
    const hooks = []; const pt = ps;
    const hk = (n) => hooks.push(n.kind); pt.notifyHooks.push(hk);
    try {
      assert.equal(ps.notifyPatient({ tenantCode: 'PKB', patientId: 5, kind: 'queue', title: 'Sắp đến lượt' }), 1);
      assert.equal(ps.notifyPatient({ tenantCode: 'PKB', patientId: 5, kind: 'promo', title: 'Ưu đãi tháng 12' }), 1);
      assert.deepEqual(hooks, ['queue'], 'promo không đẩy');
      assert.equal(s.p.pdb.get("SELECT COUNT(*) n FROM pa_notifications WHERE kind = 'promo'").n, 1, 'promo có trong hộp thư');
    } finally { pt.notifyHooks.splice(pt.notifyHooks.indexOf(hk), 1); }
    s.p.pdb.run("UPDATE pa_accounts SET status = 'locked' WHERE id = ?", accountId);
    const before = notifCount(s);
    assert.equal(ps.notifyPatient({ tenantCode: 'PKB', patientId: 5, kind: 'queue', title: 'Khi khóa' }), 0);
    assert.equal(ps.notify({ account_id: accountId, tenant_code: 'PKB', kind: 'queue', title: 'Khi khóa' }), 0);
    assert.equal(notifCount(s), before);
  } finally { await s.stop(); }
});

test('NF5: GET /api/patient/marketing và POST /api/patient/marketing/optout gọi dịch vụ CRM của phòng khám đã liên kết', async () => {
  const s = await startPA();
  try {
    const c = await s.patient(newPhone(), SELF);
    const acc = s.p.pdb.get('SELECT id FROM pa_accounts ORDER BY id DESC LIMIT 1'), prof = s.p.pdb.get('SELECT id FROM pa_profiles WHERE account_id = ?', acc.id);
    const ins = (code, pid) => s.p.pdb.run("INSERT INTO pa_links(profile_id, tenant_code, patient_id, method, level, status) VALUES (?,?,?,?,?,?)", prof.id, code, pid, 'staff', 'M1', 'active');
    ins('PKA', 11); ins('PKA', 12); ins('PKB', 21);
    // PKA có CRM giả (hai hồ sơ cùng liên kết), PKB không có CRM
    const state = { 11: true, 12: false }, calls = [];
    s.inClinic('PKA', (svc) => { svc.crm = { patientMarketing: ({ patientId }) => ({ consent: !!state[patientId] }), patientOptout: ({ patientId, source }) => { calls.push([patientId, source]); state[patientId] = false; return { ok: true, cancelled: 2 }; } }; });
    s.inClinic('PKB', (svc) => { svc.crm = {}; });   // PKB: không có dịch vụ CRM (thiếu hàm)
    const list = await c.get('/api/patient/marketing');
    assert.equal(list.status, 200, JSON.stringify(list.data));
    assert.deepEqual(list.data.items.map((x) => [x.tenant_code, x.tenant_name, x.consent]), [['PKA', 'Phòng khám PKA', true]], 'PKB không có CRM thì bỏ qua');
    assert.equal((await c.post('/api/patient/marketing/optout', { tenant_code: 'PKC' })).status, 404);
    assert.equal((await c.post('/api/patient/marketing/optout', {})).status, 404);
    const r = await c.post('/api/patient/marketing/optout', { tenant_code: 'pka' });
    assert.equal(r.status, 200, JSON.stringify(r.data)); assert.equal(r.data.cancelled, 4); assert.equal(r.data.profiles, 2);
    assert.deepEqual(calls.sort(), [[11, 'patient_app'], [12, 'patient_app']]);
    assert.equal((await c.get('/api/patient/marketing')).data.items[0].consent, false);
    assert.ok(s.p.pdb.get("SELECT 1 x FROM pa_audit WHERE action = 'marketing_optout' AND tenant_code = 'PKA'"), 'có audit phía nền tảng');
    // PKB không có CRM: không lỗi
    const b = await c.post('/api/patient/marketing/optout', { tenant_code: 'PKB' });
    assert.equal(b.status, 200); assert.equal(b.data.profiles, 0);
    // cần phiên
    assert.equal((await s.client().post('/api/patient/marketing/optout', { tenant_code: 'PKA' })).status, 401);
  } finally { await s.stop(); }
});

test('NF11 (giao diện): Svg chỉ vẽ SVG máy chủ tạo, lọc on*, script, foreignObject, javascript:, href ngoài #', async () => {
  const { safeSvg } = await import(pathToFileURL(path.join(__dirname, '..', 'web', 'src', 'patient', 'svgsafe.mjs')).href);
  const good = ['<svg viewBox="0 0 29 29" xmlns="http://www.w3.org/2000/svg"><rect x="0" y="0" width="1" height="1" fill="#000"/><path d="M0 0h1v1z"/></svg>', '<svg><use href="#a"/></svg>', '<svg><g fill="url(#g)"/></svg>'];
  for (const g of good) assert.equal(safeSvg(g), true, g);
  const bad = ['<svg onload=alert(1)></svg>', '<svg onload =alert(1)></svg>', '<svg/onload=alert(1)></svg>', '<svg\nonclick="x()"></svg>', '<svg><rect ONMOUSEOVER = "x"/></svg>',
    '<svg><script>alert(1)</script></svg>', '<svg><SCRIPT src=x></SCRIPT></svg>', '<svg><foreignObject><div/></foreignObject></svg>', '<svg><a href="javascript:alert(1)"><rect/></a></svg>',
    '<svg><a xlink:href="http://evil.vn"><rect/></a></svg>', '<svg><use href=https://evil.vn/x.svg#a /></svg>', '<svg><image href="data:image/png;base64,AA"/></svg>', '<svg><a href="java&#115;cript:x"/></svg>',
    '<svg><rect fill="url(http://evil.vn/x)"/></svg>', '<svg><style>@import url(x)</style></svg>', '<div><svg></svg></div>', '<svg><rect/>', '', null, undefined, 42, { a: 1 }];
  for (const b of bad) assert.equal(safeSvg(b), false, String(b));
  // nơi gọi: chỉ truyền qr_svg do máy chủ tạo
  const fs = require('node:fs'), dir = path.join(__dirname, '..', 'web', 'src', 'patient');
  const users = [];
  (function walk(d) { for (const f of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, f.name); if (f.isDirectory()) walk(p); else if (/\.jsx$/.test(f.name)) { for (const m of fs.readFileSync(p, 'utf8').matchAll(/<Svg\s+html=\{([^}]+)\}/g)) users.push(m[1]); } } })(dir);
  assert.ok(users.length >= 3); for (const u of users) assert.match(u, /qr_svg$/, 'Svg chỉ nhận qr_svg: ' + u);
});
