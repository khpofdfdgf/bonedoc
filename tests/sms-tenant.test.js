// Nhóm T: phòng khám nối cổng SMS dùng chung (mã nhận hàng, nhắc lịch / xác nhận đặt lịch / sắp đến lượt, chiến dịch CRM, ô "Tin SMS tháng này")
// và các sửa theo rà soát bảo mật / pháp lý (FX-T): tin chăm sóc chỉ theo mẫu, quảng cáo cần đồng ý có nguồn + bằng chứng, giờ Việt Nam, khung yên tĩnh...
// Dựng nền tảng thật (mô-đun phòng khám thật) + nhà cung cấp giả (SMS_PROVIDER=http). Không phụ thuộc giờ trong ngày:
// mọi chỗ cần một giờ cụ thể dùng đồng hồ giả (mock.timers, chỉ Date) quanh một lần gọi.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { mock } = require('node:test');

process.env.CLINIC_KEY = 'a'.repeat(64);
process.env.PLATFORM_ADMIN_PASSWORD = 'SysAdmin2026x';
process.env.ADMIN_PASSWORD = 'Admin12345!';
const { createPlatform } = require('../core/platform');
const crmLib = require('../modules/crm/lib');

const SMS_ENV = ['SMS_PROVIDER', 'SMS_HTTP_URL', 'SMS_HTTP_SECRET', 'SMS_ALLOW_LOCAL', 'SMS_RETRY_MS', 'SMS_BRANDNAME', 'PUBLIC_URL', 'SMS_ADS_OPTOUT',
  'SMS_PHONE_10MIN_MAX', 'SMS_PHONE_DAY_MAX', 'SMS_DAILY_MAX', 'SMS_TENANT_DAILY_MAX', 'SMS_ADS_PHONE_DAY_MAX', 'DEV_OTP'];
const saved = Object.fromEntries(SMS_ENV.map((k) => [k, process.env[k]]));
const resetEnv = () => { for (const k of SMS_ENV) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; } };
const tmp = (p) => fs.mkdtempSync(path.join(process.env.KIROCREW_SCRATCH || os.tmpdir(), p));
const httpErr = (status, message) => Object.assign(new Error(message), { status });
const OPTOUT = 'Tu choi QC: soan TC gui 8079';

function fakeProvider() {
  const got = [];
  const srv = http.createServer((req, res) => {
    let b = ''; req.on('data', (c) => { b += c; });
    req.on('end', () => { got.push(JSON.parse(b)); res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ ok: true, id: 'prov-' + got.length })); });
  });
  return new Promise((r) => srv.listen(0, '127.0.0.1', () => r({ got, url: `http://127.0.0.1:${srv.address().port}/send`, close: () => new Promise((x) => srv.close(x)) })));
}

// Thời điểm kế tiếp (trong 24 giờ tới) mà đồng hồ Việt Nam chỉ h:m. Không phụ thuộc múi giờ máy.
const vnInstant = (h, m = 0) => {
  const now = Date.now(), v = new Date(now + 7 * 3600e3);
  let t = Date.UTC(v.getUTCFullYear(), v.getUTCMonth(), v.getUTCDate(), h, m) - 7 * 3600e3;
  if (t < now + 60e3) t += 86400e3;
  return new Date(t);
};
const vnDate = (d, plusDays = 0) => new Date(d.getTime() + 7 * 3600e3 + plusDays * 86400e3).toISOString().slice(0, 10);

async function start() {
  const web = tmp('smst-web-');
  const p = createPlatform({ dataDir: tmp('smst-data-'), webDir: web, publicDir: '', log: () => {} });
  await new Promise((r) => p.server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${p.server.address().port}`;
  p.createTenant({ code: 'PKS', name: 'PK Sao Mai', plan_code: 'pro', owner_username: 'chu_s', owner_password: 'Passw0rd123' }, null, '127.0.0.1');
  p.createTenant({ code: 'PKT', name: 'PK Thu Hai', plan_code: 'pro', owner_username: 'chu_t', owner_password: 'Passw0rd123' }, null, '127.0.0.1');
  const client = () => {
    const jar = {};
    const call = async (method, url, body) => {
      const res = await fetch(base + url + (url.includes('?') ? '&' : '?') + 'clinic=PKS', { method, headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'clinic', cookie: jar.c || '' }, body: body === undefined ? undefined : JSON.stringify(body) });
      const sc = res.headers.getSetCookie?.()[0]; if (sc) jar.c = sc.split(';')[0];
      const type = res.headers.get('content-type') || '';
      return { status: res.status, data: type.includes('json') ? await res.json() : await res.text() };
    };
    return { call, get: (u) => call('GET', u), post: (u, b = {}) => call('POST', u, b), put: (u, b = {}) => call('PUT', u, b) };
  };
  const owner = client();
  const l = await owner.post('/api/auth/login', { username: 'chu_s', password: 'Passw0rd123' });
  assert.equal(l.status, 200, JSON.stringify(l.data));
  if (l.data.must_change_password) assert.equal((await owner.post('/api/auth/password', { old_password: 'Passw0rd123', new_password: 'MatKhau2026chu' })).status, 200);
  const dpa = (await owner.get('/api/sub/dpa')).data;
  assert.equal((await owner.post('/api/sub/dpa/accept', { version: dpa.document.version, agree: true })).status, 200);
  let n = 0;
  const login = async (...roles) => {
    const username = `u${++n}_${roles.join('_')}`, password = 'Passw0rd123';
    const r = await owner.post('/api/users', { username, full_name: username, password, roles });
    assert.equal(r.status, 200, JSON.stringify(r.data));
    const c = client();
    assert.equal((await c.post('/api/auth/login', { username, password })).status, 200);
    assert.equal((await c.post('/api/auth/password', { old_password: password, new_password: password + 'x' })).status, 200);
    c.userId = r.data.id;
    return c;
  };
  const app = p.tenants.open('PKS').app, tdb = (fn) => p.tenants.withTenantDb('PKS', fn);
  const sms = app.ctx.platform.services.sms;
  const stop = () => new Promise((r) => { p.server.close(() => { p.close(); r(); }); p.server.closeAllConnections?.(); });
  const realSend = sms.send;
  const patch = (fn) => { sms.send = fn; }, unpatch = () => { sms.send = realSend; };
  // Chạy fn khi đồng hồ giả đang ở thời điểm date (kèm làm mới phiên đăng nhập theo giờ giả, rồi trả giờ thật).
  const at = async (date, fn) => {
    const setSessions = (seen) => tdb((db) => db.run('UPDATE sessions SET last_seen = ?, expires_at = ?', seen.toISOString(), new Date(seen.getTime() + 12 * 3600e3).toISOString()));
    setSessions(date);
    mock.timers.enable({ apis: ['Date'], now: date });
    try { return await fn(); } finally { mock.timers.reset(); setSessions(new Date()); }
  };
  return { p, owner, login, app, tdb, sms, stop, patch, unpatch, at };
}

// Chạy một kịch bản với cổng SMS chạy thật qua nhà cung cấp giả.
async function withGateway(fn) {
  const fp = await fakeProvider();
  Object.assign(process.env, { SMS_PROVIDER: 'http', SMS_HTTP_URL: fp.url, SMS_HTTP_SECRET: 'sec', SMS_ALLOW_LOCAL: '1', SMS_RETRY_MS: '5,5', SMS_ADS_OPTOUT: OPTOUT,
    SMS_PHONE_10MIN_MAX: '200', SMS_PHONE_DAY_MAX: '500', SMS_ADS_PHONE_DAY_MAX: '50' });
  delete process.env.PUBLIC_URL;
  const t = await start();
  try {
    assert.equal(t.sms.live(), true);
    t.tdb((db) => db.run("INSERT OR REPLACE INTO settings(key, value) VALUES ('clinic_name', 'PK Sao Mai'), ('clinic_phone', '0243111222'), ('reception.quiet_hours', '')"));
    await fn(t, fp);
  } finally { mock.timers.reset(); t.unpatch?.(); resetEnv(); await t.stop(); await fp.close(); }
}
const texts = (fp, from) => fp.got.slice(from).map((x) => x.text);

// ======================================================= Giao thuốc: mã nhận hàng
const mk = (db, code, phone = '0912345678') => db.run(`INSERT INTO deliveries(code, branch_id, source_type, recipient_name, recipient_phone, address, cod_amount, fee, status)
  VALUES (?,1,'other','Nguyen Van A',?, '12 Le Loi', 0, 15000, 'packed')`, code, phone).id;
const JPEG = 'data:image/jpeg;base64,' + Buffer.concat([Buffer.from([0xFF, 0xD8, 0xFF, 0xE0]), Buffer.alloc(2000, 7)]).toString('base64');
const PNG = 'data:image/png;base64,' + Buffer.concat([Buffer.from([0x89, 0x50, 0x4E, 0x47]), Buffer.alloc(300, 1)]).toString('base64');
const deliverBody = (otp) => ({ photo: JPEG, signature: PNG, recipient_name: 'Nguyen Thi B', relation: 'Vợ/chồng', otp, notice_ack: true, lat: 10.77, lng: 106.7 });

test('sms-tenant: mã nhận hàng qua cổng (mẫu, 503 / 429, sends chỉ tăng khi cổng nhận, 409 số sai, chờ 60 giây, trần gửi, không đặt lại số lần sai)', async () => {
  await withGateway(async (t, fp) => {
    const dispatcher = await t.login('pharmacist'), manager = await t.login('manager'), ship = await t.login('shipper');
    const otpRow = (id) => t.tdb((db) => db.get('SELECT * FROM delivery_otp WHERE delivery_id = ?', id));
    const ungap = (id) => t.tdb((db) => db.run("UPDATE delivery_otp SET last_send_at = '2000-01-01T00:00:00' WHERE delivery_id = ?", id));
    const assign = async (id) => assert.equal((await dispatcher.post(`/api/delivery/${id}/assign`, { user_id: ship.userId })).status, 200);

    const cfg = (await manager.get('/api/delivery/config')).data;
    assert.equal(cfg.mock, false, 'cổng chạy thật thì màn hình không ghi mô phỏng');
    // mã đúng: gửi bằng mẫu delivery_otp, giao thành công
    const d1 = t.tdb((db) => mk(db, 'GHT1'));
    await assign(d1);
    const pk = await ship.post(`/api/delivery/${d1}/pickup`, {});
    assert.equal(pk.status, 200, JSON.stringify(pk.data)); assert.equal(pk.data.otp_sent, undefined);
    await t.sms.drain();
    assert.equal(fp.got.length, 1); assert.equal(fp.got[0].to, '0912345678');
    const m1 = /^Ma nhan hang PK Sao Mai: (\d{6})\. Chi doc ma nay cho nguoi giao khi da nhan du hang\.$/.exec(fp.got[0].text);
    assert.ok(m1, fp.got[0].text);
    assert.equal(t.app.ctx.services.delivery.mockOutbox().length, 0, 'chạy thật: không giữ mã trong bộ nhớ');
    assert.equal(otpRow(d1).sends, 1, 'cổng nhận gửi: sends = 1'); assert.ok(otpRow(d1).last_send_at);
    assert.equal((await ship.post(`/api/delivery/${d1}/deliver`, deliverBody(m1[1]))).status, 200);

    // M2: cổng 503 / 429 lúc nhận hàng: vẫn nhận hàng, báo rõ, không lộ mã, sends KHÔNG tăng
    const d2 = t.tdb((db) => mk(db, 'GHT2'));
    await assign(d2);
    t.patch(() => { throw httpErr(503, 'Chưa cấu hình nhà cung cấp SMS.'); });
    const pk2 = await ship.post(`/api/delivery/${d2}/pickup`, {});
    assert.equal(pk2.status, 200); assert.equal(pk2.data.otp_sent, false); assert.match(pk2.data.otp_error, /Chưa cấu hình SMS/);
    assert.ok(!/\d{6}/.test(JSON.stringify(pk2.data)), 'không lộ mã');
    assert.equal(otpRow(d2).sends, 0, 'gửi lỗi thì không tính lần gửi');
    const rs = await dispatcher.post(`/api/delivery/${d2}/otp`, {});
    assert.equal(rs.status, 503); assert.ok(!/\d{6}/.test(JSON.stringify(rs.data)));
    t.patch(() => { throw httpErr(429, 'Đã gửi quá nhiều tin tới số này.'); });
    assert.equal((await dispatcher.post(`/api/delivery/${d2}/otp`, {})).status, 429);
    assert.equal(otpRow(d2).sends, 0);
    t.unpatch();
    // M3: gửi được thì sends tăng; gửi lại ngay thì 429 (chờ 60 giây, cả điều phối); quá 60 giây thì gửi được
    assert.equal((await dispatcher.post(`/api/delivery/${d2}/otp`, {})).status, 200);
    assert.equal(otpRow(d2).sends, 1);
    const again = await dispatcher.post(`/api/delivery/${d2}/otp`, {});
    assert.equal(again.status, 429); assert.match(again.data.error ?? again.data.message ?? JSON.stringify(again.data), /chờ/);
    assert.equal((await ship.post(`/api/delivery/${d2}/otp`, {})).status, 429, 'người giao cũng phải chờ');
    ungap(d2);
    assert.equal((await dispatcher.post(`/api/delivery/${d2}/otp`, {})).status, 200);
    assert.equal(otpRow(d2).sends, 2);
    // M3: trần cứng 10 lần cho một đơn, tính cả điều phối
    t.tdb((db) => db.run('UPDATE delivery_otp SET sends = 10 WHERE delivery_id = ?', d2)); ungap(d2);
    const cap = await dispatcher.post(`/api/delivery/${d2}/otp`, {});
    assert.equal(cap.status, 429); assert.match(JSON.stringify(cap.data), /10 lần|tối đa|không gửi thêm/);
    await t.sms.drain();
    assert.equal(fp.got.length, 3, 'chỉ 3 tin tới nhà cung cấp: d1, và 2 lần gửi được của d2');

    // M2: số người nhận không hợp lệ: 409 TRƯỚC khi đổi trạng thái
    const d3 = t.tdb((db) => mk(db, 'GHT3', '12345'));
    await assign(d3);
    const bad = await ship.post(`/api/delivery/${d3}/pickup`, {});
    assert.equal(bad.status, 409); assert.match(JSON.stringify(bad.data), /điều phối sửa số/);
    assert.equal(t.tdb((db) => db.get('SELECT status, attempts FROM deliveries WHERE id = ?', d3)).status, 'assigned', 'chưa đổi trạng thái');
    assert.equal(t.tdb((db) => db.get('SELECT COUNT(*) n FROM delivery_otp WHERE delivery_id = ?', d3)).n, 0);
    t.tdb((db) => db.run("UPDATE deliveries SET recipient_phone = '0912345680' WHERE id = ?", d3));   // điều phối sửa số
    assert.equal((await ship.post(`/api/delivery/${d3}/pickup`, {})).status, 200);

    // L8: gửi lại mã không đặt lại số lần nhập sai; điều phối mở khóa chỉ xóa số sai của mã, trần cả lượt giao (10) vẫn giữ
    const d4 = t.tdb((db) => mk(db, 'GHT4', '0912345681'));
    await assign(d4);
    assert.equal((await ship.post(`/api/delivery/${d4}/pickup`, {})).status, 200);
    const wrong = async (n) => { let r; for (let i = 0; i < n; i++) r = await ship.post(`/api/delivery/${d4}/deliver`, deliverBody('000000')); return r; };
    await wrong(2);
    assert.equal(otpRow(d4).wrong, 2);
    ungap(d4);
    assert.equal((await ship.post(`/api/delivery/${d4}/otp`, {})).status, 200, 'người giao gửi lại mã');
    assert.equal(otpRow(d4).wrong, 2, 'gửi lại mã không đặt lại số lần sai'); assert.equal(otpRow(d4).wrong_total, 2);
    await t.sms.drain();
    const lastCode = () => /(\d{6})/.exec(fp.got.filter((x) => x.to === '0912345681').pop().text)[1];
    let last = await wrong(3);
    assert.equal(last.data.locked, true, '5 lần sai: khóa');
    ungap(d4);
    assert.equal((await manager.post(`/api/delivery/${d4}/otp`, {})).status, 200, 'điều phối mở khóa');
    assert.equal(otpRow(d4).wrong, 0); assert.equal(otpRow(d4).wrong_total, 5, 'tổng cả lượt giao không bị xóa');
    last = await wrong(5);
    assert.equal(last.data.locked, true); assert.equal(otpRow(d4).wrong_total, 10);
    await t.sms.drain();
    assert.equal((await ship.post(`/api/delivery/${d4}/deliver`, deliverBody(lastCode()))).status, 423, 'đúng mã nhưng đã hết trần nhập sai cả lượt');
    ungap(d4);
    assert.equal((await manager.post(`/api/delivery/${d4}/otp`, {})).status, 403, 'điều phối không mở khóa thêm được');
    const det = (await manager.get(`/api/delivery/${d4}`)).data;
    assert.equal(det.otp?.locked, true);

    // 13: /api/delivery/mock-outbox: 404 khi cổng SMS chạy thật hoặc PROD (cùng cờ với core/app.js)
    const core = require('../core/app');
    assert.equal((await manager.get('/api/delivery/mock-outbox')).status, 404, 'cổng SMS chạy thật: không có hộp tin thử');
    const live = t.sms.live; t.sms.live = () => false;
    try { assert.equal((await manager.get('/api/delivery/mock-outbox')).status, 200); } finally { t.sms.live = live; }
    core.PROD = true;
    try { assert.equal((await manager.get('/api/delivery/mock-outbox')).status, 404); } finally { core.PROD = false; }
  });
});

test('sms-tenant: cổng mô phỏng giữ cách thử cũ (mã nhận hàng lấy từ hộp thư thử)', async () => {
  await withGateway(async (t) => {
    const dispatcher = await t.login('pharmacist'), manager = await t.login('manager'), ship = await t.login('shipper');
    delete process.env.SMS_PROVIDER;
    assert.equal(t.sms.live(), false);
    assert.equal((await manager.get('/api/delivery/config')).data.mock, true);
    const d3 = t.tdb((db) => mk(db, 'GHT9', '0912345679'));
    assert.equal((await dispatcher.post(`/api/delivery/${d3}/assign`, { user_id: ship.userId })).status, 200);
    assert.equal((await ship.post(`/api/delivery/${d3}/pickup`, {})).status, 200);
    const ob = t.app.ctx.services.delivery.mockOutbox().filter((x) => x.delivery_id === d3).pop();
    assert.ok(ob && /^Ma nhan hang PK Sao Mai: \d{6}\./.test(ob.text), 'mã lấy được khi cổng mô phỏng');
  });
});

// ======================================================= Tiếp đón: nhắc lịch, xác nhận đặt lịch, sắp đến lượt
test('sms-tenant: nhắc lịch (ngày giờ từ cột, booking_confirm chỉ khi nhân viên tạo / xác nhận, bỏ lịch đã hủy, bỏ nhắc dời quá 24 giờ)', async () => {
  await withGateway(async (t, fp) => {
    const manager = await t.login('manager'), rec = await t.login('receptionist');
    const doctor = t.tdb((db) => db.get('SELECT id FROM users LIMIT 1').id);
    const addPatient = (code, phone) => t.tdb((db) => db.run('INSERT INTO patients(code, full_name, phone, dob, gender) VALUES (?,?,?,?,?)', code, 'Khach ' + code, phone, '1990-01-01', 'male').id);
    const addAppt = (code, start, status, source, phone) => t.tdb((db) => db.run(`INSERT INTO appointments(code, branch_id, guest_name, guest_phone, doctor_id, start_at, end_at, duration_min, status, source)
      VALUES (?, 1, 'Khach', ?, ?, ?, ?, 30, ?, ?)`, code, phone, doctor, start, start.slice(0, 11) + '23:30', status, source).id);
    const rem = (kind, ref, phone, msg, extra = '') => t.tdb((db) => db.run(`INSERT INTO reminders(kind, ref_id, phone, channel, message${extra ? ', slot_at' : ''}) VALUES (?,?,?, 'sms', ?${extra ? ', ?' : ''})`, ...[kind, ref, phone, msg, ...(extra ? [extra] : [])]).id);
    const row = (id) => t.tdb((db) => db.get('SELECT * FROM reminders WHERE id = ?', id));
    const DECOY = 'PK Sao Mai: nội dung cũ lúc 2020-01-01 01:01.';   // ngày giờ trong nội dung tin không được dùng

    const a1 = addAppt('LH1', '2099-01-05T09:30', 'confirmed', 'staff', '0933333331');   // nhân viên tạo
    const a2 = addAppt('LH2', '2099-01-06T10:00', 'pending', 'online', '0933333332');     // người ngoài đặt online, chưa xác nhận
    const a3 = addAppt('LH3', '2099-01-07T10:00', 'cancelled', 'staff', '0933333333');    // đã hủy
    const pf = addPatient('F1', '0944444441');
    const f1 = t.tdb((db) => db.run("INSERT INTO followups(patient_id, due_date, status) VALUES (?, '2099-02-01', 'pending')", pf).id);
    const f2 = t.tdb((db) => db.run("INSERT INTO followups(patient_id, due_date, status) VALUES (?, '2099-02-02', 'cancelled')", pf).id);
    const w1 = t.tdb((db) => db.run("INSERT INTO waitlist(patient_id, status) VALUES (?, 'notified')", pf).id);
    const w2 = t.tdb((db) => db.run("INSERT INTO waitlist(patient_id, status) VALUES (?, 'cancelled')", pf).id);
    const r = {
      bc1: rem('booking_confirm', a1, '0933333331', DECOY), bc2: rem('booking_confirm', a2, '0933333332', DECOY), bc3: rem('booking_confirm', a3, '0933333333', DECOY),
      ap1: rem('appointment', a1, '0933333331', DECOY), fu1: rem('followup', f1, '0944444441', DECOY), fu2: rem('followup', f2, '0944444441', DECOY),
      wl1: rem('waitlist', w1, '0955555551', DECOY, '2099-01-08T08:00'), wl2: rem('waitlist', w2, '0955555552', DECOY, '2099-01-08T08:00'),
    };
    const from = fp.got.length;
    const dsp = await manager.post('/api/reception/reminders/dispatch');
    assert.equal(dsp.status, 200, JSON.stringify(dsp.data));
    assert.deepEqual([dsp.data.sent, dsp.data.skipped, dsp.data.deferred, dsp.data.failed], [4, 3, 1, 0], JSON.stringify(dsp.data));
    await t.sms.drain();
    assert.deepEqual(texts(fp, from).sort(), [
      'PK Sao Mai da nhan lich kham luc 09:30 ngay 05/01/2099. Can doi lich vui long goi 0243111222.',
      'PK Sao Mai nhac lich kham luc 09:30 ngay 05/01/2099. Can doi lich vui long goi 0243111222.',
      'PK Sao Mai nhac lich tai kham ngay 01/02/2099. Can doi lich vui long goi 0243111222.',
      'PK Sao Mai: co gio kham trong luc 08:00 ngay 08/01/2099. Vui long goi 0243111222 de dat lich.',
    ].sort(), 'ngày giờ lấy từ cột lịch hẹn / tái khám / khung trống, không từ nội dung tin');
    for (const k of ['bc1', 'ap1', 'fu1', 'wl1']) assert.equal(row(r[k]).status, 'sent', k);
    for (const k of ['bc3', 'fu2', 'wl2']) { assert.equal(row(r[k]).status, 'skipped', k); assert.ok(row(r[k]).error, 'có lý do: ' + k); }
    assert.match(row(r.bc3).error, /huỷ/);
    // M1: lịch online chưa xác nhận: không gửi tin tới số do người ngoài nhập
    assert.equal(row(r.bc2).status, 'queued'); assert.match(row(r.bc2).error, /chờ nhân viên xác nhận/);
    assert.ok(!fp.got.some((x) => x.to === '0933333332'));
    assert.equal((await manager.post('/api/reception/reminders/dispatch')).data.sent, 0, 'vẫn chờ');
    // nhân viên xác nhận lịch rồi thì gửi
    assert.equal((await rec.post(`/api/reception/appointments/${a2}/status`, { status: 'confirmed' })).status, 200);
    const from2 = fp.got.length;
    assert.equal((await manager.post('/api/reception/reminders/dispatch')).data.sent, 1);
    await t.sms.drain();
    assert.deepEqual(texts(fp, from2), ['PK Sao Mai da nhan lich kham luc 10:00 ngay 06/01/2099. Can doi lich vui long goi 0243111222.']);
    // lịch bị hủy sau khi đã xếp hàng: không gửi
    const a4 = addAppt('LH4', '2099-01-09T10:00', 'confirmed', 'staff', '0933333334'), bc4 = rem('booking_confirm', a4, '0933333334', DECOY);
    t.tdb((db) => db.run("UPDATE appointments SET status = 'cancelled' WHERE id = ?", a4));
    await manager.post('/api/reception/reminders/dispatch');
    assert.equal(row(bc4).status, 'skipped');

    // L1: 429 dời lại; quá 24 giờ so với giờ gửi dự kiến thì bỏ (trạng thái + lý do), trong 24 giờ vẫn gửi
    const a5 = addAppt('LH5', '2099-01-10T10:00', 'confirmed', 'staff', '0933333335'), ap5 = rem('appointment', a5, '0933333335', DECOY);
    t.patch(() => { throw httpErr(429, 'Số này đã nhận quá nhiều tin trong ngày.'); });
    await manager.post('/api/reception/reminders/dispatch');
    t.unpatch();
    let x = row(ap5);
    assert.equal(x.status, 'queued'); assert.ok(x.send_after); assert.ok(x.planned_at, 'ghi giờ dự kiến ban đầu'); assert.equal(x.attempts, 0);
    const planned = x.planned_at;
    t.tdb((db) => db.run("UPDATE reminders SET send_after = NULL, planned_at = '2000-01-01T00:00' WHERE id = ?", ap5));   // dời đã quá 24 giờ
    t.patch(() => { throw httpErr(429, 'Số này đã nhận quá nhiều tin trong ngày.'); });
    await manager.post('/api/reception/reminders/dispatch');
    t.unpatch();
    x = row(ap5);
    assert.equal(x.status, 'skipped'); assert.match(x.error, /quá 24 giờ/);
    const ap6 = rem('appointment_2h', a5, '0933333335', DECOY);
    t.tdb((db) => db.run('UPDATE reminders SET planned_at = ? WHERE id = ?', planned, ap6));
    const from3 = fp.got.length;
    assert.equal((await manager.post('/api/reception/reminders/dispatch')).data.sent, 1, 'dời chưa quá 24 giờ thì vẫn gửi');
    await t.sms.drain(); assert.equal(fp.got.length, from3 + 1);

    // 400 / 503: đánh dấu lỗi rõ
    const a7 = addAppt('LH7', '2099-01-11T10:00', 'confirmed', 'staff', '0933333337'), ap7 = rem('appointment', a7, '0933333337', DECOY);
    t.patch(() => { throw httpErr(503, 'Chưa cấu hình nhà cung cấp SMS.'); });
    await manager.post('/api/reception/reminders/dispatch');
    t.unpatch();
    assert.equal(row(ap7).status, 'failed'); assert.match(row(ap7).error, /Chưa cấu hình SMS/);

    // sắp đến lượt (TD-26): kênh sms qua cổng, mẫu queue_near, đúng một lần
    t.tdb((db) => db.run("INSERT OR REPLACE INTO settings(key, value) VALUES ('reception.reminder_channel', 'sms')"));
    const pat = async (name, phone) => { const q = await rec.post('/api/reception/patients', { full_name: name, dob: '1990', gender: 'female', phone, consent: true }); assert.equal(q.status, 200, JSON.stringify(q.data)); return q.data.id; };
    const before2 = fp.got.length;
    for (let i = 0; i < 4; i++) await rec.post('/api/reception/visits', { patient_id: await pat('Xep Hang ' + 'ABCD'[i], '09' + String(20000000 + i)), room: 'P1' });
    const qn = t.tdb((db) => db.all("SELECT * FROM reminders WHERE kind = 'queue_ahead'"));
    assert.ok(qn.length >= 1, 'có tin sắp đến lượt');
    await t.sms.drain();
    const qtexts = texts(fp, before2);
    assert.ok(qtexts.length >= 1 && qtexts.every((y) => /^PK Sao Mai: sap den luot kham cua ban \(so \S+\)\. Vui long co mat tai phong kham\.$/.test(y)), qtexts.join(' | '));
    assert.equal(qn.length, qtexts.length); assert.ok(qn.every((y) => y.status === 'sent' && y.mode === 'sms'));
  });
});

// ======================================================= CRM
const addPatient = (t, code, phone, consent) => t.tdb((db) => db.run('INSERT INTO patients(code, full_name, phone, marketing_consent, dob, gender) VALUES (?,?,?,?,?,?)', code, 'Khach ' + code, phone, consent, '1990-01-01', 'male').id);
const addOut = (t, pid, { channel = 'sms', category = 'care', body, key, tpl = null, vars = null }) => t.tdb((db) => db.run(`INSERT INTO crm_outbox(patient_id, channel, category, to_addr, body, scheduled_at, dedupe_key, tpl, tpl_vars)
  VALUES (?,?,?, (SELECT phone FROM patients WHERE id = ?), ?, '2000-01-01T00:00:00', ?, ?, ?)`, pid, channel, category, pid, body, key, tpl, vars).id);
const outRow = (t, id) => t.tdb((db) => db.get('SELECT * FROM crm_outbox WHERE id = ?', id));

test('sms-tenant: CRM tin chăm sóc chỉ theo mẫu; khảo sát có liên kết; nhắc điểm là quảng cáo cần đồng ý; ngoài giờ / 409 / 429 / 503 / 400', async () => {
  await withGateway(async (t, fp) => {
    const manager = await t.login('manager');
    const doctor = t.tdb((db) => db.get('SELECT id FROM users LIMIT 1').id);
    const noon = vnInstant(10);
    const dispatch = () => t.at(noon, async () => { const x = await manager.post('/api/crm/outbox/dispatch'); await t.sms.drain(); return x; });
    const yes = addPatient(t, 'CRM-Y', '0971111111', 1), no = addPatient(t, 'CRM-N', '0972222222', 0), yes2 = addPatient(t, 'CRM-Y2', '0973333333', 1);

    // --- H1: recall qua SMS dùng mẫu recall_remind, không dùng nội dung tự soạn
    const visit = t.tdb((db) => db.run("INSERT INTO visits(code, patient_id, status, registered_at) VALUES ('VR1', ?, 'done', ?)", yes2, vnDate(new Date()) + ' 08:00:00').id);
    t.tdb((db) => db.run('INSERT INTO prescriptions(code, visit_id, patient_id, doctor_id, followup_date) VALUES (?,?,?,?,?)', 'RXR1', visit, yes2, doctor, vnDate(new Date(), 3)));
    const camp = await manager.post('/api/crm/campaigns', { name: 'Tái khám', kind: 'recall', channel: 'sms', template: 'Ưu đãi giảm 50% cho bạn {ten}' });
    assert.equal(camp.status, 200, JSON.stringify(camp.data));
    const run = await manager.post(`/api/crm/campaigns/${camp.data.id}/run`, {});
    assert.equal(run.data.queued, 1, JSON.stringify(run.data));
    let from = fp.got.length;
    let d = await dispatch();
    assert.equal(d.data.sent, 1, JSON.stringify(d.data));
    assert.deepEqual(texts(fp, from), ['PK Sao Mai nhac ban den kham lai theo hen cua bac si. Can dat lich vui long goi 0243111222.']);

    // --- bộ lọc từ khóa quảng cáo cho kênh khác (zalo / email)
    const recall = (channel, template) => manager.post('/api/crm/campaigns', { name: 'R', kind: 'recall', channel, template });
    for (const bad of ['Giảm giá 20% cho bạn', 'KHUYEN MAI thang nay', 'Tặng quà tri ân', 'Ưu đãi tháng 12', 'Miễn phí khám', 'Combo chăm sóc', 'VOUCHER 100k', 'uu dai dac biet', 'qua tang cuoi nam', 'Nhắc khám, giam 10 phan tram']) {
      const r = await recall('zalo', bad);
      assert.equal(r.status, 400, bad); assert.match(r.data.error ?? r.data.message ?? JSON.stringify(r.data), /dấu hiệu quảng cáo, hãy tạo chiến dịch loại khuyến mãi/);
    }
    for (const okText of ['Nhắc bạn {ten} tái khám ngày {ngay_kham}', 'Tăng cường vận động, hẹn khám với giám đốc chuyên môn', 'Quá giờ hẹn, vui lòng gọi lại']) assert.equal((await recall('email', okText)).status, 200, okText);
    const zc = (await recall('zalo', 'Nhắc tái khám {ten}')).data;
    assert.equal((await manager.put(`/api/crm/campaigns/${zc.id}`, { template: 'Giảm 30% khi tái khám' })).status, 400, 'sửa cũng bị lọc');
    assert.equal((await manager.put(`/api/crm/campaigns/${zc.id}`, { channel: 'sms' })).status, 200, 'sms dùng mẫu cố định nên không cần lọc nội dung');
    assert.ok(crmLib.adTerms('Tặng quà').length && !crmLib.adTerms('Nhắc lịch tái khám').length);

    // --- khảo sát sau khám: mẫu survey_invite + liên kết http(s); không có liên kết thì không gửi SMS, kênh khác vẫn gửi
    const vs = t.tdb((db) => db.run("INSERT INTO visits(code, patient_id, status, registered_at) VALUES ('VS1', ?, 'done', ?)", yes, vnDate(new Date()) + ' 08:00:00').id);
    const nl = await manager.post('/api/crm/surveys/send', { visit_id: vs, channel: 'sms' });
    assert.equal(nl.status, 409); assert.match(JSON.stringify(nl.data), /địa chỉ công khai/);
    assert.equal(t.tdb((db) => db.get("SELECT COUNT(*) n FROM crm_outbox WHERE dedupe_key = ?", 'survey:' + vs)).n, 0, 'không xếp tin SMS');
    assert.equal(t.tdb((db) => db.get('SELECT COUNT(*) n FROM crm_survey_tokens WHERE visit_id = ?', vs)).n, 0);
    assert.equal((await manager.post('/api/crm/surveys/send', { visit_id: vs, channel: 'zalo' })).status, 200, 'kênh khác vẫn gửi');
    t.tdb((db) => db.run("DELETE FROM crm_outbox WHERE dedupe_key = ?", 'survey:' + vs));
    t.tdb((db) => db.run("INSERT OR REPLACE INTO settings(key, value) VALUES ('reception.public_url', 'https://pk.example.vn')"));
    assert.equal((await manager.post('/api/crm/surveys/send', { visit_id: vs, channel: 'sms' })).status, 200);
    const sv = t.tdb((db) => db.get("SELECT * FROM crm_outbox WHERE dedupe_key = ?", 'survey:' + vs));
    assert.equal(sv.tpl, 'survey_invite');
    from = fp.got.length;
    d = await dispatch();
    assert.equal(d.data.sent >= 1, true, JSON.stringify(d.data));
    const st = texts(fp, from).find((x) => /danh gia/.test(x));
    assert.match(st, /^PK Sao Mai moi ban danh gia chat luong dich vu tai: https:\/\/pk\.example\.vn\/khao-sat\/PKS\/[A-Za-z0-9_-]{32}$/);   // Đợt 9: /khao-sat/<MÃ>/<mã phiếu>
    assert.ok(!/Khach|da kham/.test(st), 'không tên người, không nói đã khám');

    // --- M5: tin chăm sóc tôn trọng từ chối nhận / DNC ở mọi kênh
    t.tdb((db) => db.run("DELETE FROM crm_outbox"));
    const opt = addPatient(t, 'CRM-O', '0974444444', 0), dnc = addPatient(t, 'CRM-D', '0975555555', 0), z = addPatient(t, 'CRM-Z', '0976666666', 0);
    const queued = { o1: addOut(t, opt, { body: 'x', key: 'm5a', tpl: 'recall_remind' }), o2: addOut(t, opt, { channel: 'zalo', body: 'x', key: 'm5b' }) };
    assert.equal((await manager.post('/api/crm/optout', { patient_id: opt })).status, 200);
    assert.equal(outRow(t, queued.o1).status, 'cancelled', 'từ chối nhận thì hủy cả tin chăm sóc đang chờ');
    assert.equal((await manager.post('/api/crm/dnc', { patient_id: dnc })).status, 200);
    const c = {
      opt_sms: addOut(t, opt, { body: 'x', key: 'm5c', tpl: 'recall_remind' }), opt_zalo: addOut(t, opt, { channel: 'zalo', body: 'x', key: 'm5d' }),
      dnc_sms: addOut(t, dnc, { body: 'x', key: 'm5e', tpl: 'recall_remind' }), dnc_zalo: addOut(t, dnc, { channel: 'zalo', body: 'x', key: 'm5f' }),
    };
    assert.equal((await manager.post('/api/crm/optout', { patient_id: z, channel: 'zalo' })).status, 200);
    c.z_zalo = addOut(t, z, { channel: 'zalo', body: 'x', key: 'm5g' }); c.z_sms = addOut(t, z, { body: 'x', key: 'm5h', tpl: 'recall_remind' });
    from = fp.got.length;
    d = await dispatch();
    for (const k of ['opt_sms', 'opt_zalo', 'dnc_sms', 'dnc_zalo', 'z_zalo']) assert.equal(outRow(t, c[k]).status, 'cancelled', k);
    assert.equal(outRow(t, c.z_sms).status, 'sent', 'từ chối riêng kênh zalo thì sms vẫn gửi');
    assert.equal(texts(fp, from).length, 1);
    // recall run: người từ chối / DNC không vào hàng
    const rc = addPatient(t, 'CRM-RC', '0977777777', 0);
    const vrc = t.tdb((db) => db.run("INSERT INTO visits(code, patient_id, status, registered_at) VALUES ('VRC', ?, 'done', ?)", rc, vnDate(new Date()) + ' 08:00:00').id);
    t.tdb((db) => db.run('INSERT INTO prescriptions(code, visit_id, patient_id, doctor_id, followup_date) VALUES (?,?,?,?,?)', 'RXRC', vrc, rc, doctor, vnDate(new Date(), 3)));
    await manager.post('/api/crm/optout', { patient_id: rc });
    const camp2 = (await manager.post('/api/crm/campaigns', { name: 'R2', kind: 'recall', channel: 'sms', template: 'x' })).data;
    const run2 = (await manager.post(`/api/crm/campaigns/${camp2.id}/run`, {})).data;
    assert.equal(run2.excluded.opted_out, 1);
    assert.equal(t.tdb((db) => db.get('SELECT COUNT(*) n FROM crm_outbox WHERE patient_id = ?', rc)).n, 0, 'người từ chối nhận không vào hàng');

    // --- tin chăm sóc tự soạn (không có mẫu) không bao giờ ra cổng
    t.tdb((db) => db.run("DELETE FROM crm_outbox"));
    const free = addOut(t, yes, { body: 'Cảm ơn bạn đã khám. Hẹn gặp lại.', key: 'free1' });
    from = fp.got.length;
    d = await dispatch();
    assert.equal(outRow(t, free).status, 'failed'); assert.match(outRow(t, free).error, /theo mẫu tin/); assert.equal(texts(fp, from).length, 0);

    // --- quảng cáo: kind 'ads' + consent, thêm QC và dòng từ chối; người chưa đồng ý bị hủy
    t.tdb((db) => db.run("DELETE FROM crm_outbox"));
    const adsY = addOut(t, yes, { category: 'marketing', body: '[QC] Ưu đãi khám tổng quát tháng này', key: 'ad1' }), adsN = addOut(t, no, { category: 'marketing', body: '[QC] Ưu đãi', key: 'ad2' });
    from = fp.got.length;
    d = await dispatch();
    assert.deepEqual([d.data.sent, d.data.cancelled], [1, 1], JSON.stringify(d.data));
    const ad = texts(fp, from)[0];
    assert.ok(ad.startsWith('[QC] Uu dai kham tong quat thang nay') && ad.endsWith(OPTOUT), ad);
    assert.equal(outRow(t, adsN).status, 'cancelled'); assert.match(outRow(t, adsY).provider_id, /^\d+$/);

    // --- nhắc điểm sắp hết hạn: coi là khuyến mãi, chỉ gửi người đã đồng ý; đi qua kind 'ads', consent: true
    t.tdb((db) => db.run("DELETE FROM crm_outbox"));
    const ago = new Date(Date.now() - 340 * 86400e3).toISOString().replace('T', ' ').slice(0, 19);
    for (const pid of [yes, no]) t.tdb((db) => db.run("INSERT INTO crm_points_ledger(patient_id, delta, kind, created_at) VALUES (?, 100, 'earn', ?)", pid, ago));
    const pn = await manager.post('/api/crm/points/expiry-notice', {});
    assert.deepEqual([pn.data.queued, pn.data.no_consent], [1, 1], JSON.stringify(pn.data));
    const pr = t.tdb((db) => db.get("SELECT * FROM crm_outbox WHERE ref_type = 'points_expiry'"));
    assert.equal(pr.patient_id, yes); assert.equal(pr.category, 'marketing');
    const seen = [];
    t.patch((m) => { seen.push(m); return { ok: true, id: 777, mock: false, segments: 1 }; });
    try { await dispatch(); } finally { t.unpatch(); }
    assert.equal(seen.length, 1); assert.deepEqual([seen[0].kind, seen[0].consent], ['ads', true]);

    // --- L2 + quảng cáo ngoài khung 7:00-22:00 (giờ Việt Nam): dời sang 7:00 sáng hôm sau, không gửi
    t.tdb((db) => db.run("DELETE FROM crm_outbox"));
    const late = vnInstant(23);
    const ad2 = addOut(t, yes, { category: 'marketing', body: '[QC] Uu dai 2', key: 'ad3' });
    from = fp.got.length;
    d = await t.at(late, async () => manager.post('/api/crm/outbox/dispatch'));
    assert.equal(d.data.deferred, 1); assert.equal(outRow(t, ad2).scheduled_at, vnDate(late, 1) + 'T07:00');
    assert.equal(texts(fp, from).length, 0);

    // --- L5: tin chăm sóc tránh khung yên tĩnh 21:00-07:00 (giờ Việt Nam), dời sang 7:00
    t.tdb((db) => db.run("DELETE FROM crm_outbox"));
    t.tdb((db) => db.run("INSERT OR REPLACE INTO settings(key, value) VALUES ('reception.quiet_hours', '21:00-07:00')"));
    const care = addOut(t, yes, { body: 'x', key: 'q1', tpl: 'recall_remind' });
    for (const [h, plus] of [[22, 1], [3, 0]]) {
      t.tdb((db) => db.run("UPDATE crm_outbox SET status = 'queued', scheduled_at = '2000-01-01T00:00' WHERE id = ?", care));
      const when = vnInstant(h);
      from = fp.got.length;
      d = await t.at(when, async () => manager.post('/api/crm/outbox/dispatch'));
      assert.equal(d.data.deferred, 1, `giờ ${h}`); assert.equal(outRow(t, care).status, 'queued');
      assert.equal(outRow(t, care).scheduled_at, vnDate(when, plus) + 'T07:00', `giờ ${h}`);
      assert.equal(texts(fp, from).length, 0);
    }
    t.tdb((db) => db.run("UPDATE crm_outbox SET status = 'queued', scheduled_at = '2000-01-01T00:00' WHERE id = ?", care));
    d = await t.at(vnInstant(8), async () => { const x = await manager.post('/api/crm/outbox/dispatch'); await t.sms.drain(); return x; });
    assert.equal(d.data.sent, 1, 'ngoài khung yên tĩnh thì gửi');
    t.tdb((db) => db.run("INSERT OR REPLACE INTO settings(key, value) VALUES ('reception.quiet_hours', '')"));

    // --- 409 / 429 / 503 / 400 của cổng
    const care2 = addOut(t, yes2, { body: 'x', key: 'k5', tpl: 'recall_remind' });
    const gateCase = async (err, id, ads) => {
      t.tdb((db) => db.run("UPDATE crm_outbox SET status = 'queued', scheduled_at = '2000-01-01T00:00:00', error = NULL WHERE id = ?", id));
      t.tdb((db) => db.run("UPDATE crm_outbox SET status = 'cancelled' WHERE status = 'queued' AND id <> ?", id));
      t.patch(() => { throw err; });
      let r; try { r = await t.at(noon, () => manager.post('/api/crm/outbox/dispatch')); } finally { t.unpatch(); }
      return { r, row: outRow(t, id) };
    };
    let g = await gateCase(httpErr(429, 'Quá giới hạn'), care2);
    assert.equal(g.r.data.deferred, 1); assert.equal(g.row.status, 'queued'); assert.ok(g.row.scheduled_at > '2000-01-02');
    g = await gateCase(httpErr(503, 'Chưa cấu hình nhà cung cấp SMS.'), care2);
    assert.equal(g.r.data.failed, 1); assert.equal(g.row.status, 'failed'); assert.match(g.row.error, /Chưa cấu hình SMS/);
    g = await gateCase(httpErr(400, 'Số điện thoại di động không hợp lệ'), care2);
    assert.equal(g.row.status, 'failed'); assert.match(g.row.error, /không hợp lệ/);
    const ad3 = addOut(t, yes2, { category: 'marketing', body: '[QC] Uu dai', key: 'k6' });
    g = await gateCase(httpErr(409, 'Tin quảng cáo chỉ gửi từ 7:00 đến 22:00'), ad3);
    assert.equal(g.row.status, 'queued'); assert.match(g.row.scheduled_at, /T07:00$/, '409: dời sang 7:00');

    // --- ô "Tin SMS tháng này" và thông tin dòng từ chối cho màn xem trước
    await t.sms.drain();
    const ur = await manager.get('/api/crm/sms-usage'), u = ur.data, want = t.sms.usage({ tenant: 'PKS' });
    assert.equal(ur.status, 200, JSON.stringify(ur.data));
    assert.equal(u.available, true); assert.equal(u.live, true); assert.equal(u.messages, want.messages); assert.equal(u.segments, want.segments);
    assert.ok(u.messages >= 4 && u.segments >= u.messages, JSON.stringify(u));
    assert.equal(t.sms.usage({ tenant: 'PKT' }).messages, 0, 'mỗi phòng khám chỉ thấy tin của mình');
    const rec = await t.login('receptionist');
    assert.equal((await rec.get('/api/crm/sms-usage')).status, 403, 'chỉ chủ / quản lý');
    assert.equal((await t.owner.get('/api/crm/sms-usage')).status, 200);
    const info = (await rec.get('/api/crm/sms-info')).data;
    assert.deepEqual([info.gateway, info.live, info.ads_optout, info.ads_blocked, info.ad_max_chars], [true, true, OPTOUT, false, 370]);
    delete process.env.SMS_ADS_OPTOUT;
    const info2 = (await rec.get('/api/crm/sms-info')).data;
    assert.deepEqual([info2.ads_optout, info2.ads_blocked], [null, true], 'chưa cấu hình: gửi thật sẽ bị chặn');
  });
});

test('sms-tenant: CRM quảng cáo SMS tối đa 370 ký tự sau khi bỏ dấu, đồng ý tiếp thị cần nguồn + bằng chứng, giờ Việt Nam', async () => {
  await withGateway(async (t) => {
    const manager = await t.login('manager'), rec = await t.login('receptionist');
    const promo = (channel, template, fallback_channel) => manager.post('/api/crm/campaigns', { name: 'KM', kind: 'promo', channel, template, fallback_channel });
    // L4
    assert.equal((await promo('sms', 'a'.repeat(371))).status, 400);
    assert.equal((await promo('sms', 'đ'.repeat(371))).status, 400, 'đếm sau khi bỏ dấu');
    assert.equal((await promo('zalo', 'a'.repeat(371), 'sms')).status, 400, 'kênh dự phòng sms cũng bị giới hạn');
    const ok = await promo('sms', 'ư'.repeat(370));
    assert.equal(ok.status, 200, JSON.stringify(ok.data));
    assert.equal((await manager.put(`/api/crm/campaigns/${ok.data.id}`, { template: 'a'.repeat(371) })).status, 400);
    const z = (await promo('zalo', 'a'.repeat(500))).data;
    assert.equal((await manager.put(`/api/crm/campaigns/${z.id}`, { channel: 'sms' })).status, 400, 'đổi sang sms thì xét lại độ dài');
    assert.equal((await manager.put(`/api/crm/campaigns/${z.id}`, { template: 'Ngan' })).status, 200);

    // M6: nguồn + bằng chứng
    const pid = addPatient(t, 'CS-1', '0981111111', 0);
    const grant = (b) => rec.post('/api/crm/consent', { patient_id: pid, action: 'grant', ...b });
    assert.equal((await grant({})).status, 400);
    assert.equal((await grant({ source: 'phieu_giay' })).status, 400, 'thiếu bằng chứng');
    assert.equal((await grant({ evidence: 'Phiếu 12' })).status, 400, 'thiếu nguồn');
    assert.equal((await grant({ source: 'mieng', evidence: 'Phiếu 12' })).status, 400, 'nguồn ngoài danh sách');
    assert.equal((await grant({ source: 'phieu_giay', evidence: 'x'.repeat(201) })).status, 400, 'bằng chứng tối đa 200');
    assert.equal(t.tdb((db) => db.get('SELECT marketing_consent m FROM patients WHERE id = ?', pid)).m, 0);
    assert.equal((await grant({ source: 'phieu_giay', evidence: 'Phiếu số 0456' })).status, 200);
    assert.equal(t.tdb((db) => db.get('SELECT marketing_consent m FROM patients WHERE id = ?', pid)).m, 1);
    const h = (await rec.get(`/api/crm/consent/${pid}/history`)).data[0];
    assert.deepEqual([h.action, h.source, h.evidence], ['grant', 'phieu_giay', 'Phiếu số 0456']);
    assert.ok(h.at && h.created_by === rec.userId, 'có thời điểm và người ghi');
    const au = t.tdb((db) => db.get("SELECT detail FROM audit_log WHERE action = 'consent_grant' ORDER BY id DESC LIMIT 1"));
    assert.match(String(au.detail), /phieu_giay/); assert.match(String(au.detail), /0456/);
    for (const source of ['truc_tiep', 'app', 'website', 'khac']) assert.equal((await grant({ source, evidence: 'x' })).status, 200, source);
    assert.equal((await rec.post('/api/crm/consent', { patient_id: pid, action: 'withdraw' })).status, 200, 'rút đồng ý không cần nguồn');
  });
});

test('sms-tenant: giờ CRM tính theo giờ Việt Nam, không theo múi giờ máy (hàm thuần)', () => {
  const L = crmLib, w = { from: '07:00', to: '22:00' };
  const d = (iso) => new Date(iso);
  assert.equal(L.localIso(d('2030-01-15T17:30:00Z')), '2030-01-16T00:30');
  assert.equal(L.localDate(d('2030-01-15T16:59:00Z')), '2030-01-15'); assert.equal(L.localDate(d('2030-01-15T17:00:00Z')), '2030-01-16');
  assert.equal(L.hhmm(d('2030-01-15T15:00:00Z')), '22:00');
  assert.equal(L.inWindow(d('2030-01-15T14:59:00Z'), w), true); assert.equal(L.inWindow(d('2030-01-15T15:00:00Z'), w), false);
  assert.equal(L.nextWindow(d('2030-01-15T16:00:00Z'), w).toISOString(), '2030-01-16T00:00:00.000Z', '23:00 VN -> 7:00 VN hôm sau');
  assert.equal(L.nextWindow(d('2030-01-15T20:00:00Z'), w).toISOString(), '2030-01-16T00:00:00.000Z', '3:00 VN -> 7:00 VN cùng ngày');
  assert.equal(L.nextWindow(d('2030-01-15T05:00:00Z'), w).toISOString(), '2030-01-15T05:00:00.000Z', 'đang trong khung thì giữ nguyên');
  const q = L.parseQuiet('21:00-07:00');
  assert.equal(L.inQuiet(d('2030-01-15T14:00:00Z'), q), true); assert.equal(L.inQuiet(d('2030-01-15T13:59:00Z'), q), false);
  assert.equal(L.inQuiet(d('2030-01-15T23:59:00Z'), q), true); assert.equal(L.inQuiet(d('2030-01-15T00:00:00Z'), q), false);
  assert.equal(L.afterQuiet(d('2030-01-15T15:00:00Z'), q).toISOString(), '2030-01-16T00:00:00.000Z', '22:00 VN -> 7:00 hôm sau');
  assert.equal(L.afterQuiet(d('2030-01-15T20:00:00Z'), q).toISOString(), '2030-01-16T00:00:00.000Z', '3:00 VN -> 7:00 cùng ngày VN');
  assert.equal(L.parseQuiet(''), null);
  assert.equal(L.adTooLong('a'.repeat(370)), false); assert.equal(L.adTooLong('a'.repeat(371)), true);
});

test('sms-tenant: chạy không có nền tảng thì giữ cách mô phỏng cũ, ô tin SMS trả rỗng', async () => {
  const { start: startPlain } = require('./helper');
  const t = await startPlain();
  try {
    const mgr = await t.login('manager');
    const r = await mgr.get('/api/crm/sms-usage');
    assert.equal(r.status, 200); assert.equal(r.data.available, false); assert.equal(r.data.messages, 0);
    assert.equal((await mgr.get('/api/crm/sms-info')).data.gateway, false);
    assert.equal((await mgr.get('/api/delivery/config')).data.mock, true);
  } finally { await t.stop(); }
});
