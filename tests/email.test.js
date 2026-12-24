// Cổng email dùng chung (platform/modules/email.js + email/lib.js + email/smtp.js): địa chỉ, mẫu thư, dựng thư MIME UTF-8,
// SMTP (máy chủ thư giả: AUTH PLAIN, dot-stuffing, lỗi 4xx/5xx), cổng HTTP riêng có chữ ký, nhật ký không lưu địa chỉ rõ / nội dung,
// giới hạn, mã OTP qua email, API admin hệ thống.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');
const http = require('node:http');
const crypto = require('node:crypto');

process.env.CLINIC_KEY = 'a'.repeat(64);
process.env.PLATFORM_ADMIN_PASSWORD = 'SysAdmin2026x';
process.env.DEV_OTP = '1';
const L = require('../platform/modules/email/lib');
const { smtpSend } = require('../platform/modules/email/smtp');
const { createPlatform } = require('../core/platform');

const ENV = ['EMAIL_PROVIDER', 'EMAIL_FROM', 'EMAIL_FROM_NAME', 'EMAIL_CLINIC_FROM_NAME', 'SMTP_HOST', 'SMTP_PORT', 'SMTP_SECURE', 'SMTP_USER', 'SMTP_PASS', 'EMAIL_HTTP_URL', 'EMAIL_HTTP_SECRET',
  'EMAIL_ALLOW_LOCAL', 'EMAIL_RETRY_MS', 'EMAIL_ADDR_10MIN_MAX', 'EMAIL_OTP_DAILY_MAX'];
const saved = Object.fromEntries(ENV.map((k) => [k, process.env[k]]));
const resetEnv = () => { for (const k of ENV) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; } };
const tmp = (p) => fs.mkdtempSync(path.join(process.env.KIROCREW_SCRATCH || os.tmpdir(), p));

// Máy chủ thư giả: ghi lại lệnh và thư; rcptFail: địa chỉ nhận bị từ chối (550) ; tempFail: số lần trả 451 ở MAIL FROM
function fakeSmtp({ rcptFail = null, tempFail = 0, auth = 'PLAIN LOGIN' } = {}) {
  const got = { cmds: [], mails: [], auth: [] };
  let temp = tempFail;
  const srv = net.createServer((s) => {
    let buf = '', data = false, cur = null, loginStep = 0;
    s.write('220 fake.smtp ESMTP\r\n');
    s.on('data', (c) => {
      buf += c.toString('utf8');
      for (;;) {
        if (data) {
          const i = buf.indexOf('\r\n.\r\n');
          if (i < 0) return;
          cur.data = buf.slice(0, i + 2); buf = buf.slice(i + 5); data = false; got.mails.push(cur);
          s.write('250 2.0.0 Ok: queued as Q' + got.mails.length + '\r\n'); continue;
        }
        const i = buf.indexOf('\r\n'); if (i < 0) return;
        const line = buf.slice(0, i); buf = buf.slice(i + 2);
        if (loginStep === 1) { got.auth.push(Buffer.from(line, 'base64').toString('utf8')); loginStep = 2; s.write('334 UGFzc3dvcmQ6\r\n'); continue; }
        if (loginStep === 2) { loginStep = 0; s.write('235 2.7.0 ok\r\n'); continue; }
        got.cmds.push(line.startsWith('AUTH PLAIN') ? 'AUTH PLAIN ***' : line);
        if (/^AUTH LOGIN$/i.test(line)) { loginStep = 1; s.write('334 VXNlcm5hbWU6\r\n'); continue; }
        if (/^EHLO /i.test(line)) s.write(`250-fake.smtp\r\n250-SIZE 1000000\r\n${auth ? '250-AUTH ' + auth + '\r\n' : ''}250 8BITMIME\r\n`);
        else if (/^AUTH PLAIN /i.test(line)) { got.auth.push(Buffer.from(line.slice(11), 'base64').toString('utf8')); s.write('235 2.7.0 ok\r\n'); }
        else if (/^MAIL FROM:/i.test(line)) { if (temp > 0) { temp--; s.write('451 4.3.0 try later\r\n'); } else { cur = { from: line.slice(10) }; s.write('250 ok\r\n'); } }
        else if (/^RCPT TO:/i.test(line)) { cur.to = line.slice(8); s.write(rcptFail && line.includes(rcptFail) ? '550 5.1.1 no such user\r\n' : '250 ok\r\n'); }
        else if (/^DATA$/i.test(line)) { data = true; s.write('354 go\r\n'); }
        else if (/^QUIT$/i.test(line)) { s.write('221 bye\r\n'); s.end(); }
        else if (/^RSET$/i.test(line)) s.write('250 ok\r\n');
        else s.write('502 unknown\r\n');
      }
    });
    s.on('error', () => {});
  });
  return new Promise((r) => srv.listen(0, '127.0.0.1', () => r({ got, port: srv.address().port, close: () => new Promise((x) => srv.close(x)) })));
}
const b64body = (mail) => Buffer.from(mail.data.split('\r\n\r\n').slice(1).join('').replace(/\r\n/g, ''), 'base64').toString('utf8');

test('email lib: địa chỉ, mẫu thư, tiêu đề có dấu, thư MIME', () => {
  assert.ok(L.isEmail('An.Nguyen+1@Phongkham.vn') && !L.isEmail('a?b@x.vn') && !L.isEmail('khong-phai'));
  assert.equal(L.normEmail('  An@X.VN '), 'an@x.vn');
  assert.equal(L.maskEmail('nguyenvanan@gmail.com'), 'ng***@gmail.com');
  const r = L.render('otp_login', { code: '12a3456', minutes: 5 });
  assert.equal(r.subject, 'Mã đăng nhập Bonedoc: 123456');
  assert.match(r.text, /^Mã đăng nhập app Bonedoc của bạn là 123456\./);
  assert.throws(() => L.render('otp_login', { code: '1' }), /minutes/);
  assert.throws(() => L.render('constructor', {}), /Mẫu thư không có/);
  assert.equal(L.encodeHeader('Hello'), 'Hello');
  assert.match(L.encodeHeader('Mã đăng nhập'), /^=\?UTF-8\?B\?/);
  const m = L.buildMessage({ from: 'noreply@bonedoc.vn', fromName: 'Bonedoc', to: 'an@x.vn', subject: 'Mã đăng nhập\r\nBcc: evil@x.vn', text: 'Dòng 1\n.dòng chấm' });
  assert.ok(!/\r\nBcc:/i.test(m.data), 'không chèn được tiêu đề bằng xuống dòng');
  assert.match(m.data, /^From: Bonedoc <noreply@bonedoc\.vn>\r\nTo: <an@x\.vn>\r\nSubject: =\?UTF-8\?B\?/);
  assert.match(m.data, /Content-Type: text\/plain; charset=UTF-8\r\nContent-Transfer-Encoding: base64/);
  assert.throws(() => L.buildMessage({ from: 'x', to: 'an@x.vn', subject: 's', text: 't' }), /không hợp lệ/);
  assert.equal(L.config({}).provider, 'mock');
  assert.deepEqual(L.config({ EMAIL_PROVIDER: 'smtp' }).missing, ['SMTP_HOST', 'EMAIL_FROM']);
  assert.equal(L.config({ EMAIL_PROVIDER: 'smtp', SMTP_HOST: 'smtp.x.vn', EMAIL_FROM: 'a@x.vn' }).smtp.secure, 'tls');
  assert.equal(L.config({ EMAIL_PROVIDER: 'smtp', SMTP_HOST: 'smtp.x.vn', SMTP_PORT: '587', EMAIL_FROM: 'a@x.vn' }).smtp.secure, 'starttls');
  assert.ok(!L.smtpOk({ host: 'smtp.x.vn', secure: 'none' }, { allowLocal: true, prod: false }), 'không mã hóa chỉ với máy cục bộ');
  assert.ok(L.smtpOk({ host: '127.0.0.1', secure: 'none' }, { allowLocal: true, prod: false }));
  assert.ok(!L.smtpOk({ host: '127.0.0.1', secure: 'none' }, { allowLocal: true, prod: true }));
  // Tên người gửi theo phòng khám: bỏ ký tự dễ giả địa chỉ, tên có dấu / có dấu phẩy vẫn đúng cú pháp; Reply-To.
  assert.equal(L.senderName('{clinic} qua Bonedoc', 'Nha khoa E'), 'Nha khoa E qua Bonedoc');
  assert.equal(L.senderName('{clinic}', 'Nha khoa E'), 'Nha khoa E');
  assert.equal(L.senderName('khong-co-cho-dien', 'Nha khoa E'), 'Nha khoa E', 'mẫu sai quay về {clinic}');
  assert.equal(L.displayName(' A <x@y> "B"\\\r\nBcc: z@y '), 'A xy B Bcc: zy');
  const mm = L.buildMessage({ from: 'noreply@bonedoc.vn', fromName: 'Nha khoa E, Ánh Dương', to: 'an@x.vn', replyTo: 'lienhe@pke.vn', replyName: 'Nha khoa E', subject: 's', text: 't' });
  assert.match(mm.data, /^From: =\?UTF-8\?B\?/, 'tên có dấu được mã hóa');
  assert.match(mm.data, /\r\nReply-To: Nha khoa E <lienhe@pke\.vn>\r\n/);
  const mc = L.buildMessage({ from: 'a@x.vn', fromName: 'PK A, B', to: 'b@x.vn', subject: 's', text: 't' });
  assert.match(mc.data, /^From: "PK A, B" <a@x\.vn>/, 'tên có dấu phẩy phải đặt trong ngoặc kép');
});

test('smtp: gửi thư qua máy chủ giả (EHLO, AUTH PLAIN, dot-stuffing), lỗi 5xx không thử lại, lỗi 4xx thử lại được, lời lỗi không có mật khẩu', async () => {
  const fs1 = await fakeSmtp({ rcptFail: 'bad@x.vn', tempFail: 1 });
  try {
    const m = L.buildMessage({ from: 'noreply@bonedoc.vn', to: 'an@x.vn', subject: 's', text: 'a\n.b' });
    await assert.rejects(smtpSend({ host: '127.0.0.1', port: fs1.port, secure: 'none', user: 'u', pass: 'p', from: 'noreply@bonedoc.vn', to: 'an@x.vn', data: m.data }),
      (e) => e.retry === true && e.code === 451);
    const r = await smtpSend({ host: '127.0.0.1', port: fs1.port, secure: 'none', user: 'u@x.vn', pass: 'BiMat123', from: 'noreply@bonedoc.vn', to: 'an@x.vn', data: m.data });
    assert.match(r.id, /queued as Q1/);
    assert.deepEqual(fs1.got.auth.at(-1), '\0u@x.vn\0BiMat123');
    assert.equal(fs1.got.mails[0].to, '<an@x.vn>');
    assert.ok(fs1.got.mails[0].data.includes('\r\n'), 'CRLF');
    await assert.rejects(smtpSend({ host: '127.0.0.1', port: fs1.port, secure: 'none', user: 'u', pass: 'BiMat123', from: 'noreply@bonedoc.vn', to: 'bad@x.vn', data: m.data }),
      (e) => e.retry === false && e.code === 550 && !e.message.includes('BiMat123'));
    await assert.rejects(smtpSend({ host: '127.0.0.1', port: 1, secure: 'none', from: 'a@x.vn', to: 'b@x.vn', data: 'x', timeoutMs: 3000 }), (e) => e.retry === true);
  } finally { await fs1.close(); }
  const fs2 = await fakeSmtp({ auth: 'LOGIN' });
  try {
    const m = L.buildMessage({ from: 'a@x.vn', to: 'b@x.vn', subject: 's', text: 't' });
    await smtpSend({ host: '127.0.0.1', port: fs2.port, secure: 'none', user: 'u', pass: 'p', from: 'a@x.vn', to: 'b@x.vn', data: m.data });
    assert.ok(fs2.got.cmds.includes('AUTH LOGIN')); assert.deepEqual(fs2.got.auth, ['u']);
    assert.match(fs2.got.mails[0].data, /\r\n\r\n/, 'có phần đầu và thân thư');
    await assert.rejects(smtpSend({ host: '127.0.0.1', port: fs2.port, secure: 'starttls', from: 'a@x.vn', to: 'b@x.vn', data: m.data }), /STARTTLS/);
  } finally { await fs2.close(); }
});

async function start() {
  const p = createPlatform({ dataDir: tmp('email-data-'), webDir: tmp('email-web-'), publicDir: '', modulesDir: tmp('email-mods-'), log: () => {} });
  await new Promise((r) => p.server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${p.server.address().port}`;
  p.createTenant({ code: 'PKE', name: 'PK E', plan_code: 'standard', owner_username: 'chu_e' }, null, '127.0.0.1');
  const email = p.tenants.open('PKE').app.ctx.platform.services.email;
  const jar = {};
  const call = async (method, url, body) => {
    const res = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'clinic', cookie: jar.c || '' }, body: body === undefined ? undefined : JSON.stringify(body) });
    const sc = res.headers.getSetCookie?.()[0]; if (sc) jar.c = sc.split(';')[0];
    return { status: res.status, data: (res.headers.get('content-type') || '').includes('json') ? await res.json() : await res.text() };
  };
  const stop = () => new Promise((r) => { p.server.close(() => { p.close(); r(); }); p.server.closeAllConnections?.(); });
  return { p, email, call, stop };
}

test('email: mô phỏng (nhật ký không có địa chỉ rõ / nội dung), chỉ theo mẫu, giới hạn theo địa chỉ', async () => {
  resetEnv(); process.env.EMAIL_ADDR_10MIN_MAX = '2';
  const s = await start();
  try {
    const r = s.email.send({ to: 'An@X.vn', template: 'otp_verify', vars: { code: '654321', minutes: 5 } }, { tenant: 'pke' });
    assert.equal(r.mock, true);
    const ob = s.email.mockOutbox().at(-1);
    assert.equal(ob.to, 'an@x.vn'); assert.match(ob.text, /654321/); assert.equal(ob.tenant, 'PKE');
    const row = s.p.pdb.get('SELECT * FROM email_log WHERE id = ?', r.id);
    assert.deepEqual([row.status, row.addr_mask, row.payload_enc, row.kind], ['mock', 'a*@x.vn', null, 'otp']);
    assert.ok(!JSON.stringify(row).includes('an@x.vn') && !JSON.stringify(row).includes('654321'));
    assert.throws(() => s.email.send({ to: 'an@x.vn', text: 'tự soạn' }), (e) => e.status === 400);
    assert.throws(() => s.email.send({ to: 'khong-phai', template: 'test', vars: { time: '1' } }), (e) => e.status === 400);
    s.email.send({ to: 'an@x.vn', template: 'test', vars: { time: '1' } });
    assert.throws(() => s.email.send({ to: 'an@x.vn', template: 'test', vars: { time: '1' } }), (e) => e.status === 429);
  } finally { await s.stop(); resetEnv(); }
});

test('email: gửi thật qua SMTP (máy giả) và cổng HTTP riêng có chữ ký; 5xx thì thất bại, nội dung luôn bị xóa', async () => {
  resetEnv();
  const smtp = await fakeSmtp({ rcptFail: 'bad@x.vn' });
  Object.assign(process.env, { EMAIL_PROVIDER: 'smtp', SMTP_HOST: '127.0.0.1', SMTP_PORT: String(smtp.port), SMTP_SECURE: 'none', SMTP_USER: 'u', SMTP_PASS: 'p',
    EMAIL_FROM: 'noreply@bonedoc.vn', EMAIL_ALLOW_LOCAL: '1', EMAIL_RETRY_MS: '5,5' });
  const s = await start();
  try {
    assert.equal(s.email.live(), true);
    const r = s.email.send({ to: 'an@x.vn', template: 'otp_login', vars: { code: '111222', minutes: 5 } });
    await s.email.drain();
    let row = s.p.pdb.get('SELECT * FROM email_log WHERE id = ?', r.id);
    assert.equal(row.status, 'sent', JSON.stringify(row)); assert.equal(row.payload_enc, null);
    assert.match(b64body(smtp.got.mails[0]), /111222/);
    const bad = s.email.send({ to: 'bad@x.vn', template: 'test', vars: { time: '1' } });
    await s.email.drain();
    row = s.p.pdb.get('SELECT * FROM email_log WHERE id = ?', bad.id);
    assert.deepEqual([row.status, row.attempts, row.payload_enc], ['failed', 1, null]);
    assert.ok(!row.error.includes('bad@x.vn'), 'che địa chỉ trong lỗi');
  } finally { await s.stop(); await smtp.close(); resetEnv(); }
  const got = [];
  const hs = http.createServer((req, res) => { let b = ''; req.on('data', (c) => { b += c; }); req.on('end', () => { got.push({ h: req.headers, b }); res.writeHead(200, { 'Content-Type': 'application/json' }); res.end('{"ok":true,"id":"H1"}'); }); });
  await new Promise((r) => hs.listen(0, '127.0.0.1', r));
  Object.assign(process.env, { EMAIL_PROVIDER: 'http', EMAIL_HTTP_URL: `http://127.0.0.1:${hs.address().port}/send`, EMAIL_HTTP_SECRET: 'sec', EMAIL_FROM: 'noreply@bonedoc.vn', EMAIL_ALLOW_LOCAL: '1' });
  const s2 = await start();
  try {
    const r = s2.email.send({ to: 'an@x.vn', template: 'test', vars: { time: '1' } });
    await s2.email.drain();
    assert.equal(s2.p.pdb.get('SELECT status FROM email_log WHERE id = ?', r.id).status, 'sent');
    const g = got[0];
    assert.equal(g.h['x-bonedoc-signature'], crypto.createHmac('sha256', 'sec').update(g.h['x-bonedoc-timestamp'] + '.' + g.b).digest('hex'));
    assert.equal(JSON.parse(g.b).to, 'an@x.vn');
  } finally { await s2.stop(); await new Promise((r) => hs.close(r)); resetEnv(); }
});

test('email: mã OTP (gửi, chờ gửi lại, sai còn lượt, đúng dùng một lần, khác mục đích không dùng được); mã thử chỉ khi DEV_OTP=1', async () => {
  resetEnv();
  const s = await start();
  try {
    const r = s.email.otp.send({ email: 'An@X.vn', purpose: 'login', ip: '1.2.3.4' });
    assert.match(r.dev_code, /^\d{6}$/); assert.equal(r.email_masked, 'a*@x.vn');
    assert.throws(() => s.email.otp.send({ email: 'an@x.vn', purpose: 'login', ip: '1.2.3.4' }), (e) => e.status === 429 && e.extra?.resend_in > 0);
    assert.throws(() => s.email.otp.verify({ email: 'an@x.vn', purpose: 'login', code: r.dev_code === '000000' ? '111111' : '000000' }), (e) => e.status === 400 && e.extra?.tries_left === 4);
    assert.throws(() => s.email.otp.verify({ email: 'an@x.vn', purpose: 'reset', code: r.dev_code }), (e) => e.status === 400);
    assert.equal(s.email.otp.verify({ email: ' AN@x.vn', purpose: 'login', code: r.dev_code }), true);
    assert.throws(() => s.email.otp.verify({ email: 'an@x.vn', purpose: 'login', code: r.dev_code }), (e) => e.status === 400);
    delete process.env.DEV_OTP;
    assert.equal(s.email.otp.send({ email: 'binh@x.vn', purpose: 'login' }).dev_code, undefined);
  } finally { process.env.DEV_OTP = '1'; await s.stop(); resetEnv(); }
});

test('email: API admin hệ thống cần đăng nhập; trạng thái không lộ mật khẩu SMTP; nhật ký che địa chỉ', async () => {
  resetEnv(); Object.assign(process.env, { SMTP_PASS: 'MatKhauSMTP' });
  const s = await start();
  try {
    for (const u of ['/api/platform/email/status', '/api/platform/email/log']) assert.equal((await s.call('GET', u)).status, 401, u);
    assert.equal((await s.call('POST', '/api/platform/email/test', { email: 'a@x.vn' })).status, 401);
    assert.equal((await s.call('POST', '/api/platform/login', { username: 'sysadmin', password: process.env.PLATFORM_ADMIN_PASSWORD })).status, 200);
    const st = await s.call('GET', '/api/platform/email/status');
    assert.equal(st.data.provider, 'mock'); assert.ok(st.data.templates.some((t) => t.key === 'otp_reset'));
    assert.ok(!JSON.stringify(st.data).includes('MatKhauSMTP'));
    assert.equal((await s.call('POST', '/api/platform/email/test', { email: 'thu@x.vn' })).data.mock, true);
    const lg = (await s.call('GET', '/api/platform/email/log')).data.items;
    assert.equal(lg.length, 1); assert.equal(lg[0].email, 'th***@x.vn');
  } finally { await s.stop(); resetEnv(); }
});

// Đợt 8 (FX-AUTH): mẫu thư mới cho Đợt 9 và thư báo bảo mật đi qua dịch vụ email (lọc biến, không số liệu, giới hạn +tag gmail).
test('email: mẫu security_notice / report_ready / payslip_ready / backup_alert gửi qua dịch vụ; biến không hợp lệ bị 400; a+N@gmail.com đếm chung một hộp thư', async () => {
  resetEnv(); process.env.EMAIL_ADDR_10MIN_MAX = '3';
  const s = await start();
  try {
    const out = () => s.email.mockOutbox();
    s.email.send({ to: 'nv@x.vn', template: 'report_ready', vars: { report: 'Doanh thu tháng 11', clinic: 'PK Mẫu', link: '/reports?id=3' } });
    s.email.send({ to: 'nv@x.vn', template: 'payslip_ready', vars: { period: '11/2026', clinic: 'PK Mẫu', link: 'https://pk.example.vn/hr' } });
    s.email.send({ to: 'qt@x.vn', template: 'backup_alert', vars: { clinic: 'PK Mẫu', problem: 'quá hạn sao lưu', time: '13:34 22/12/2026' } });
    s.email.send({ to: 'bn@x.vn', template: 'security_notice', vars: { change: 'đổi email', time: '13:34 22/12/2026' } });
    assert.deepEqual(out().map((m) => m.template), ['report_ready', 'payslip_ready', 'backup_alert', 'security_notice']);
    assert.ok(out()[0].text.includes('/reports?id=3') && out()[1].subject.includes('11/2026') && out()[2].text.includes('quá hạn sao lưu'));
    for (const bad of [{ template: 'report_ready', vars: { report: 'a', clinic: 'b', link: 'http://x.vn' } }, { template: 'payslip_ready', vars: { period: '99/2026', clinic: 'b', link: '/x' } },
      { template: 'backup_alert', vars: { clinic: 'b', problem: 'tùy ý', time: '1' } }, { template: 'security_notice', vars: { change: 'đổi email thành a@b.vn', time: '1' } }])
      assert.throws(() => s.email.send({ to: 'nv@x.vn', ...bad }), (e) => e.status === 400, JSON.stringify(bad));
    // +tag và dấu chấm gmail: cùng một hộp thư, tối đa 3 thư / 10 phút
    for (const a of ['an.b+1@gmail.com', 'anb+2@gmail.com', 'a.nb@googlemail.com']) s.email.send({ to: a, template: 'test', vars: { time: '1' } });
    assert.throws(() => s.email.send({ to: 'an.b+9@gmail.com', template: 'test', vars: { time: '1' } }), (e) => e.status === 429);
    s.email.send({ to: 'khac@gmail.com', template: 'test', vars: { time: '1' } });
    assert.equal(s.email.status().near_limit, false);
  } finally { await s.stop(); resetEnv(); }
});

// Mỗi phòng khám một tên người gửi, cùng địa chỉ gửi của hệ thống; quản trị nền tảng sửa được và nhật ký không ghi rõ email trả lời.
test('email: tên người gửi riêng từng phòng khám (cùng địa chỉ), Reply-To, API nền tảng', async () => {
  resetEnv();
  process.env.EMAIL_CLINIC_FROM_NAME = '{clinic} qua Bonedoc';
  const s = await start();
  try {
    const v0 = s.email.sender('PKE');
    assert.equal(v0.from_name, 'PK E qua Bonedoc');
    assert.equal(v0.custom_name, null);
    assert.equal(v0.format, '{clinic} qua Bonedoc');
    const set = s.email.setSender('PKE', { from_name: 'Nha khoa E', reply_to: ' LienHe@PKE.vn ' });
    assert.deepEqual(set.changed, { email_from_name: 'Nha khoa E', email_reply_to: 'lienhe@pke.vn' });
    assert.equal(set.view.from_name, 'Nha khoa E qua Bonedoc');
    assert.equal(set.view.reply_to, 'lienhe@pke.vn');
    assert.ok(set.view.preview.includes('Nha khoa E qua Bonedoc'));
    s.email.send({ to: 'bn@x.vn', template: 'test', vars: { time: '1' } }, { tenant: 'pke' });
    let ob = s.email.mockOutbox().at(-1);
    assert.equal(ob.from_name, 'Nha khoa E qua Bonedoc');
    assert.equal(ob.reply_to, 'lienhe@pke.vn');
    // Phòng khám khác vẫn dùng tên của họ, không dính tên / email trả lời của PK E.
    s.p.createTenant({ code: 'PKF', name: 'PK F', plan_code: 'standard', owner_username: 'chu_f' }, null, '127.0.0.1');
    s.email.send({ to: 'bn2@x.vn', template: 'test', vars: { time: '1' } }, { tenant: 'PKF' });
    ob = s.email.mockOutbox().at(-1);
    assert.equal(ob.from_name, 'PK F qua Bonedoc');
    assert.equal(ob.reply_to, null);
    // API nền tảng: cần đăng nhập; sửa được; sai ô báo đúng ô; nhật ký che email trả lời.
    assert.equal((await s.call('GET', '/api/platform/tenants/PKE/email-sender')).status, 401);
    assert.equal((await s.call('POST', '/api/platform/login', { username: 'sysadmin', password: process.env.PLATFORM_ADMIN_PASSWORD })).status, 200);
    const g = await s.call('GET', '/api/platform/tenants/PKE/email-sender');
    assert.equal(g.status, 200); assert.equal(g.data.from_name, 'Nha khoa E qua Bonedoc');
    const bad = await s.call('PUT', '/api/platform/tenants/PKE/email-sender', { from_name: 'A <B>' });
    assert.equal(bad.status, 400); assert.equal(bad.data.field, 'from_name');
    const bad2 = await s.call('PUT', '/api/platform/tenants/PKE/email-sender', { reply_to: 'khong-phai' });
    assert.equal(bad2.status, 400); assert.equal(bad2.data.field, 'reply_to');
    const ok = await s.call('PUT', '/api/platform/tenants/PKE/email-sender', { from_name: 'Nha khoa E (mới)', reply_to: 'lienhe2@pke.vn' });
    assert.equal(ok.status, 200); assert.equal(ok.data.reply_to, 'lienhe2@pke.vn');
    const au = s.p.pdb.all("SELECT * FROM platform_audit WHERE action = 'email_sender'");
    assert.ok(au.length >= 1);
    assert.ok(!JSON.stringify(au).includes('lienhe2@pke.vn'), 'nhật ký không ghi rõ email trả lời');
  } finally { await s.stop(); resetEnv(); }
});