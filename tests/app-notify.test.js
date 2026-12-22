// Nhóm NT (Đợt 8): phòng khám báo cho người bệnh qua app trước (hộp thư trong app + thông báo đẩy), người chưa có app mới dùng SMS.
// Dựng nền tảng thật + app người bệnh (tests/pa_helper.js). Cổng SMS ở chế độ mô phỏng; mọi lần gọi sms.send được đếm để chứng minh
// tin đi qua app thì KHÔNG qua SMS. Không phụ thuộc giờ trong ngày: khung yên tĩnh đặt rỗng, chỗ cần giờ cụ thể dùng đồng hồ giả (chỉ Date).
const test = require('node:test');
const assert = require('node:assert');
const { mock } = require('node:test');

const ENV_KEYS = ['CLINIC_KEY', 'DEV_OTP', 'PLATFORM_ADMIN_PASSWORD', 'ADMIN_PASSWORD', 'SMS_PROVIDER'];
const savedEnv = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));
const restoreEnv = () => { for (const k of ENV_KEYS) { if (savedEnv[k] === undefined) delete process.env[k]; else process.env[k] = savedEnv[k]; } };
delete process.env.SMS_PROVIDER;   // cổng SMS mô phỏng
const { startPA, PW } = require('./pa_helper');
const C = require('../core/crypto');

const JPEG = 'data:image/jpeg;base64,' + Buffer.concat([Buffer.from([0xFF, 0xD8, 0xFF, 0xE0]), Buffer.alloc(2000, 7)]).toString('base64');
const PNG = 'data:image/png;base64,' + Buffer.concat([Buffer.from([0x89, 0x50, 0x4E, 0x47]), Buffer.alloc(300, 1)]).toString('base64');
const deliverBody = (otp) => ({ photo: JPEG, signature: PNG, recipient_name: 'Nguyen Thi B', relation: 'Vợ/chồng', otp, notice_ack: true, lat: 10.77, lng: 106.7 });
// Thời điểm kế tiếp mà đồng hồ Việt Nam chỉ h:m (không phụ thuộc múi giờ máy).
const vnInstant = (h, m = 0) => {
  const now = Date.now(), v = new Date(now + 7 * 3600e3);
  let t = Date.UTC(v.getUTCFullYear(), v.getUTCMonth(), v.getUTCDate(), h, m) - 7 * 3600e3;
  if (t < now + 60e3) t += 86400e3;
  return new Date(t);
};

let s, mgr, rec, disp, ship, calls, linkN = 0;
const TC = 'PKA';
const tdb = (fn) => s.inClinic(TC, (sv, db) => fn(db));
const settingSet = (k, v) => tdb((db) => db.run('INSERT INTO settings(key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', k, v));
const channelMode = async (v) => assert.equal((await mgr.put('/api/reception/notify-config', { patient_channel: v })).status, 200);
const newPatient = (name, phone, o = {}) => tdb((db) => db.run('INSERT INTO patients(code, full_name, phone, marketing_consent, dob, gender) VALUES (?,?,?,?,?,?)',
  'NT' + (++linkN) + Math.floor(Math.random() * 1e4), name, phone, o.consent ? 1 : 0, '1990-01-01', 'female').id);
// Liên kết hồ sơ bệnh nhân với một tài khoản app (đăng nhập thật bằng OTP thử).
async function appPatient(name, phone) {
  const bn = await s.patient(phone, { full_name: name, dob: '1990-01-15', gender: 'female' });
  const me = await bn.me();
  const pid = newPatient(name, '09' + String(70000000 + (++linkN)), { consent: true });
  s.p.pdb.run("INSERT INTO pa_links(profile_id, tenant_code, patient_id, patient_code, method, level) VALUES (?, ?, ?, 'NTX', 'staff', 'M1')", me.self_profile_id, TC, pid);
  return { bn, pid };
}
const inbox = async (bn) => (await bn.get('/api/patient/notifications')).data.items;
const smsTo = () => calls.length;
const addAppt = (pid, code, start, status = 'confirmed', source = 'staff') => tdb((db) => db.run(`INSERT INTO appointments(code, branch_id, patient_id, guest_name, guest_phone, doctor_id, start_at, end_at, duration_min, status, source)
  VALUES (?, 1, ?, 'Khach', (SELECT phone FROM patients WHERE id = ?), (SELECT id FROM users LIMIT 1), ?, ?, 30, ?, ?)`, code, pid, pid, start, start.slice(0, 11) + '23:30', status, source).id);
const addRem = (pid, kind, ref, extra = {}) => tdb((db) => db.run('INSERT INTO reminders(kind, ref_id, patient_id, phone, channel, message, slot_at) VALUES (?,?,?,(SELECT phone FROM patients WHERE id = ?), ?, ?, ?)',
  kind, ref, pid, pid, extra.channel ?? 'sms', 'nội dung cũ 2020-01-01 01:01', extra.slot_at ?? null).id);
const remRow = (id) => tdb((db) => db.get('SELECT * FROM reminders WHERE id = ?', id));
const dispatchRem = async () => { const r = await mgr.post('/api/reception/reminders/dispatch'); assert.equal(r.status, 200, JSON.stringify(r.data)); await s.sms.drain?.(); return r.data; };
// Chạy fn khi đồng hồ giả chỉ date (làm mới phiên đăng nhập theo giờ giả rồi trả giờ thật).
const at = async (date, fn) => {
  const setSessions = (seen) => tdb((db) => db.run('UPDATE sessions SET last_seen = ?, expires_at = ?', seen.toISOString(), new Date(seen.getTime() + 12 * 3600e3).toISOString()));
  setSessions(date);
  mock.timers.enable({ apis: ['Date'], now: date });
  try { return await fn(); } finally { mock.timers.reset(); setSessions(new Date()); }
};

test.before(async () => {
  s = await startPA({ clinics: [TC] });
  mgr = await s.staff(TC, 'quanly'); rec = await s.staff(TC, 'tieptan'); disp = await s.staff(TC, 'duocsi');
  const HASH = C.hashPassword(PW);
  tdb((db) => db.run("INSERT INTO users(username, full_name, password_hash, roles, branch_id, must_change_password) VALUES ('giaohang', 'Giao hàng Mẫu', ?, 'shipper', 1, 0)", HASH));
  ship = await s.staff(TC, 'giaohang');
  settingSet('reception.quiet_hours', ''); settingSet('clinic_name', 'PK Sao Mai');
  // đếm mọi tin đi qua cổng SMS (vẫn gửi thật vào cổng mô phỏng)
  const sms = s.inClinic(TC, (sv, db, e) => e.app.ctx.platform.services.sms);
  calls = [];
  const real = sms.send.bind(sms);
  sms.send = (msg, o) => { calls.push(msg); return real(msg, o); };
  s.sms = sms;
});
test.after(async () => { mock.timers.reset(); await s?.stop(); restoreEnv(); });
test.beforeEach(async () => { calls.length = 0; await channelMode('app_then_sms'); });

test('app-notify: cài đặt kênh thông báo (mặc định app_then_sms, chỉ quản lý đổi, giá trị lạ bị từ chối)', async () => {
  assert.equal((await mgr.get('/api/reception/notify-config')).data.patient_channel, 'app_then_sms');
  assert.equal((await rec.put('/api/reception/notify-config', { patient_channel: 'sms_only' })).status, 403);
  assert.equal((await mgr.put('/api/reception/notify-config', { patient_channel: 'zalo' })).status, 400);
  await channelMode('sms_only');
  assert.equal((await mgr.get('/api/reception/notify-config')).data.patient_channel, 'sms_only');
});

test('app-notify: nhắc lịch / xác nhận đặt lịch / tái khám / danh sách chờ: có app thì vào hộp thư app (kênh app), không có app thì SMS', async () => {
  const { bn, pid } = await appPatient('Có App', '0911000001');
  const noApp = newPatient('Không App', '0911000002');
  const aA = addAppt(pid, 'NTA1', '2099-01-05T09:30'), aN = addAppt(noApp, 'NTN1', '2099-01-05T10:30');
  const fA = tdb((db) => db.run("INSERT INTO followups(patient_id, due_date, status) VALUES (?, '2099-02-01', 'pending')", pid).id);
  const wA = tdb((db) => db.run("INSERT INTO waitlist(patient_id, status) VALUES (?, 'notified')", pid).id);
  const r = {
    ap: addRem(pid, 'appointment', aA), bc: addRem(pid, 'booking_confirm', aA), fu: addRem(pid, 'followup', fA), wl: addRem(pid, 'waitlist', wA, { slot_at: '2099-01-08T08:00', channel: 'zalo' }),
    apN: addRem(noApp, 'appointment', aN),
  };
  const d = await dispatchRem();
  assert.deepEqual([d.sent, d.skipped, d.failed], [5, 0, 0], JSON.stringify(d));
  for (const k of ['ap', 'bc', 'fu', 'wl']) { const x = remRow(r[k]); assert.equal(x.status, 'sent', k); assert.equal(x.channel, 'app', k); assert.equal(x.mode, 'app', k); }
  assert.equal(remRow(r.apN).status, 'sent'); assert.notEqual(remRow(r.apN).channel, 'app');
  assert.equal(calls.length, 1, 'chỉ người chưa có app nhận SMS: ' + JSON.stringify(calls));
  assert.equal(calls[0].template, 'appt_remind');
  const items = await inbox(bn), text = items.map((n) => `${n.title} ${n.body}`).join(' | ');
  assert.equal(items.length, 4, text);
  assert.match(text, /09:30 ngày 05\/01\/2099/); assert.match(text, /tại Phòng khám PKA/); assert.match(text, /01\/02\/2099/); assert.match(text, /08:00 ngày 08\/01\/2099/);
  assert.doesNotMatch(text, /2020|nội dung cũ/, 'ngày giờ lấy từ cột, không từ nội dung cũ');
  // thông báo đẩy trung tính: dòng hộp thư mã hóa, không có chữ rõ
  assert.ok(!s.p.pdb.all('SELECT title_enc, body_enc FROM pa_notifications').some((n) => /09:30|Nhắc lịch/.test(n.title_enc + n.body_enc)));
});

test('app-notify: lịch đã hủy / quá hạn vẫn bị bỏ trước khi gửi qua app; booking_confirm lịch online chờ xác nhận được giữ lại', async () => {
  const { bn, pid } = await appPatient('Có App 2', '0911000003');
  const aC = addAppt(pid, 'NTC1', '2099-01-06T09:30', 'cancelled'), aO = addAppt(pid, 'NTO1', '2099-01-07T09:30', 'pending', 'online');
  const rC = addRem(pid, 'appointment', aC), rO = addRem(pid, 'booking_confirm', aO);
  const before = (await inbox(bn)).length;
  const d = await dispatchRem();
  assert.equal(remRow(rC).status, 'skipped'); assert.match(remRow(rC).error, /huỷ/);
  assert.equal(remRow(rO).status, 'queued'); assert.equal(d.sent, 0);
  assert.equal((await inbox(bn)).length, before); assert.equal(calls.length, 0);
});

test('app-notify: app_only không gửi SMS (bỏ qua, ghi lý do); sms_only luôn SMS kể cả người có app', async () => {
  const { bn, pid } = await appPatient('Có App 3', '0911000004');
  const noApp = newPatient('Không App 3', '0911000005');
  const aA = addAppt(pid, 'NTA3', '2099-03-05T09:30'), aN = addAppt(noApp, 'NTN3', '2099-03-05T10:30');
  await channelMode('app_only');
  const rA = addRem(pid, 'appointment', aA), rN = addRem(noApp, 'appointment', aN);
  const n0 = (await inbox(bn)).length;
  const d = await dispatchRem();
  assert.deepEqual([d.sent, d.skipped], [1, 1], JSON.stringify(d));
  assert.equal(remRow(rA).channel, 'app'); assert.equal(remRow(rN).status, 'skipped'); assert.match(remRow(rN).error, /chưa dùng app/);
  assert.equal(calls.length, 0, 'app_only: không SMS'); assert.equal((await inbox(bn)).length, n0 + 1);
  await channelMode('sms_only');
  const aB = addAppt(pid, 'NTB3', '2099-03-06T09:30'), rB = addRem(pid, 'appointment', aB);
  const n1 = (await inbox(bn)).length;
  await dispatchRem();
  assert.equal(remRow(rB).status, 'sent'); assert.notEqual(remRow(rB).channel, 'app');
  assert.equal(calls.length, 1); assert.equal((await inbox(bn)).length, n1, 'sms_only: không vào app');
});

test('app-notify: khung yên tĩnh vẫn giữ (không gửi trong khung, kể cả qua app)', async () => {
  const { bn, pid } = await appPatient('Có App 4', '0911000006');
  const a = addAppt(pid, 'NTQ1', '2099-04-05T09:30'), r = addRem(pid, 'appointment', a);
  settingSet('reception.quiet_hours', '21:00-07:00');
  try {
    const n0 = (await inbox(bn)).length;
    await at(vnInstant(23), async () => { const x = await mgr.post('/api/reception/reminders/dispatch'); assert.equal(x.data.quiet_hours, true); assert.equal(x.data.sent, 0); });
    assert.equal(remRow(r).status, 'queued'); assert.equal((await inbox(bn)).length, n0);
    await at(vnInstant(10), async () => { const x = await mgr.post('/api/reception/reminders/dispatch'); assert.equal(x.data.sent, 1, JSON.stringify(x.data)); });
    assert.equal(remRow(r).channel, 'app');
  } finally { settingSet('reception.quiet_hours', ''); }
});

test('app-notify: sắp đến lượt: có app thì vào app (kênh app), không có thì SMS; đúng một lần', async () => {
  const { bn, pid } = await appPatient('Có App 5', '0911000007');
  const noApp = newPatient('Không App 5', '0911000008');
  settingSet('reception.reminder_channel', 'sms');
  for (const id of [pid, noApp]) {
    const v = await rec.post('/api/reception/visits', { patient_id: id, room: 'P1' });
    assert.equal(v.status, 200, JSON.stringify(v.data));
  }
  const rows = tdb((db) => db.all("SELECT * FROM reminders WHERE kind = 'queue_ahead' AND patient_id IN (?, ?)", pid, noApp));
  const own = rows.find((x) => x.patient_id === pid), other = rows.find((x) => x.patient_id === noApp);
  assert.ok(own && other, JSON.stringify(rows));
  assert.deepEqual([own.status, own.channel, own.mode], ['sent', 'app', 'app']);
  assert.equal(other.status, 'sent'); assert.notEqual(other.channel, 'app');
  assert.equal(calls.filter((c) => c.template === 'queue_near').length, 1);
  settingSet('reception.reminder_channel', 'zalo');
  const items = await inbox(bn);
  assert.ok(items.some((n) => /Sắp đến lượt/.test(n.title) && /số/.test(n.body)), JSON.stringify(items));
});

// ---- mã nhận hàng
const mkDelivery = (pid, code, phone) => tdb((db) => db.run(`INSERT INTO deliveries(code, branch_id, source_type, patient_id, recipient_name, recipient_phone, address, cod_amount, fee, status)
  VALUES (?,1,'other',?,'Nguyen Van A',?, '12 Le Loi', 0, 15000, 'packed')`, code, pid, phone).id);
const shipperId = () => tdb((db) => db.get("SELECT id FROM users WHERE username = 'giaohang'").id);
const codeOf = (id) => /^Ma nhan thuoc (\d{6}) /.exec(s.inClinic(TC, (sv, db, e) => e.app.ctx.services.delivery.mockOutbox().filter((x) => x.delivery_id === id).pop()?.text ?? ''))?.[1];

test('app-notify: mã nhận hàng gửi trong app cho đơn của người đã liên kết; không có app thì SMS; dùng mã để giao được', async () => {
  const { bn, pid } = await appPatient('Có App 6', '0911000009');
  const noApp = newPatient('Không App 6', '0911000010');
  const d1 = mkDelivery(pid, 'GHN1', '0912000001'), d2 = mkDelivery(noApp, 'GHN2', '0912000002');
  for (const id of [d1, d2]) assert.equal((await disp.post(`/api/delivery/${id}/assign`, { user_id: shipperId() })).status, 200);
  const n0 = (await inbox(bn)).length;
  const pk = await ship.post(`/api/delivery/${d1}/pickup`, {});
  assert.equal(pk.status, 200, JSON.stringify(pk.data)); assert.equal(pk.data.otp_sent, undefined);
  assert.equal(calls.length, 0, 'mã đi qua app, không qua SMS');
  const items = await inbox(bn), n = items.find((x) => /Mã nhận thuốc/.test(x.title));
  assert.equal(items.length, n0 + 1);
  const m = /Mã nhận thuốc của đơn GHN1: (\d{6})\. Chỉ đọc mã này cho người giao khi đã nhận đủ hàng\./.exec(n.body);
  assert.ok(m, JSON.stringify(n));
  const otp = tdb((db) => db.get('SELECT channel, sends, to_masked FROM delivery_otp WHERE delivery_id = ?', d1));
  assert.deepEqual([otp.channel, otp.sends], ['app', 1]); assert.doesNotMatch(otp.to_masked, /\d{4}/);
  assert.equal(codeOf(d1), m[1], 'hộp tin thử vẫn có mã để kịch bản lấy mã');
  // mã không lộ cho người giao / điều phối qua chi tiết đơn
  for (const c of [ship, disp]) assert.ok(!JSON.stringify((await c.get(`/api/delivery/${d1}`)).data).includes(m[1]));
  assert.equal((await ship.post(`/api/delivery/${d1}/deliver`, deliverBody('000000'))).status >= 400, true, 'mã sai không giao được');
  assert.equal((await ship.post(`/api/delivery/${d1}/deliver`, deliverBody(m[1]))).status, 200, 'đúng mã trong app thì giao được');
  // gửi lại: vẫn giới hạn 60 giây
  const again = await ship.post(`/api/delivery/${d2}/pickup`, {});
  assert.equal(again.status, 200); assert.equal(calls.length, 1); assert.equal(calls[0].template, 'delivery_otp');
  const re = await disp.post(`/api/delivery/${d2}/otp`, {});
  assert.equal(re.status, 429, 'chờ 60 giây giữa hai lần gửi');
});

test('app-notify: mã nhận hàng với app_only (không có app: vẫn SMS, vì thiếu mã thì không giao được) và sms_only (người có app vẫn nhận SMS)', async () => {
  const { bn, pid } = await appPatient('Có App 7', '0911000011');
  const noApp = newPatient('Không App 7', '0911000012');
  const d1 = mkDelivery(noApp, 'GHN3', '0912000003'), d2 = mkDelivery(pid, 'GHN4', '0912000004');
  for (const id of [d1, d2]) assert.equal((await disp.post(`/api/delivery/${id}/assign`, { user_id: shipperId() })).status, 200);
  await channelMode('app_only');
  const pk = await ship.post(`/api/delivery/${d1}/pickup`, {});
  assert.equal(pk.status, 200, JSON.stringify(pk.data));
  assert.equal(calls.length, 1); assert.equal(calls[0].template, 'delivery_otp', 'mã nhận hàng: SMS dự phòng kể cả app_only');
  assert.equal(tdb((db) => db.get('SELECT channel FROM delivery_otp WHERE delivery_id = ?', d1)).channel, 'sms');
  await channelMode('sms_only');
  const n0 = (await inbox(bn)).length;
  assert.equal((await ship.post(`/api/delivery/${d2}/pickup`, {})).status, 200);
  assert.equal(calls.length, 2); assert.equal((await inbox(bn)).length, n0);
});

// ---- CRM
const addOut = (pid, { channel = 'app', category = 'care', body, key, tpl = null, campaign = null }) => tdb((db) => db.run(`INSERT INTO crm_outbox(campaign_id, patient_id, channel, category, to_addr, body, scheduled_at, dedupe_key, tpl)
  VALUES (?,?,?,?, ?, ?, '2000-01-01T00:00:00', ?, ?)`, campaign, pid, channel, category, channel === 'app' ? 'app:' + pid : '0970000000', body, key, tpl).id);
const outRow = (id) => tdb((db) => db.get('SELECT * FROM crm_outbox WHERE id = ?', id));
const crmDispatch = () => at(vnInstant(10), async () => { const x = await mgr.post('/api/crm/outbox/dispatch'); assert.equal(x.status, 200, JSON.stringify(x.data)); return x.data; });

test('app-notify: CRM kênh app: tạo chiến dịch, lọc từ khóa quảng cáo cho tin chăm sóc, chi phí 0, hộp thư đi hiện kênh app', async () => {
  const camp = (b) => mgr.post('/api/crm/campaigns', { name: 'C', ...b });
  assert.equal((await camp({ kind: 'recall', channel: 'app', template: 'Giảm giá 20% cho bạn' })).status, 400, 'chăm sóc qua app vẫn lọc từ khóa quảng cáo');
  assert.equal((await camp({ kind: 'recall', channel: 'app', template: 'Nhắc bạn {ten} tái khám ngày {ngay_kham}. '.repeat(15).slice(0, 590) })).status, 200, 'app không bị giới hạn mẫu SMS, tối đa 600 ký tự');
  assert.equal((await camp({ kind: 'recall', channel: 'app', template: 'x'.repeat(601) })).status, 400);
  assert.equal((await camp({ kind: 'promo', channel: 'app', template: 'Ưu đãi giảm 30% khám tổng quát, ' + 'rất nhiều nội dung '.repeat(15) })).status, 200, 'khuyến mãi qua app dài hơn giới hạn SMS vẫn được');
  assert.equal((await camp({ kind: 'recall', channel: 'push', template: 'x' })).status, 400);
  const { bn, pid } = await appPatient('Có App 8', '0911000013');
  const n0 = (await inbox(bn)).length;
  const o = addOut(pid, { body: 'Phòng khám nhắc bạn đến khám lại theo hẹn của bác sĩ.', key: 'nt:care:1' });
  const d = await crmDispatch();
  assert.equal(d.sent, 1, JSON.stringify(d));
  assert.deepEqual([outRow(o).status, outRow(o).cost_vnd], ['sent', 0]);
  assert.equal(calls.length, 0);
  const it = (await inbox(bn)).filter((x) => /khám lại/.test(x.body));
  assert.equal(it.length, 1); assert.equal((await inbox(bn)).length, n0 + 1);
  const list = (await mgr.get('/api/crm/outbox')).data;
  assert.equal(list.find((x) => x.id === o).channel, 'app');
});

test('app-notify: CRM tin chăm sóc qua app tôn trọng từ chối / DNC; chưa có app thì chuyển kênh dự phòng (SMS theo mẫu) hoặc hủy có lý do', async () => {
  const { bn, pid } = await appPatient('Có App 9', '0911000014');
  const noApp = newPatient('Không App 9', '0911000015'), noApp2 = newPatient('Không App 9b', '0911000016');
  // từ chối nhận tin qua kênh app -> hủy
  const optPid = (await appPatient('Từ Chối', '0911000017')).pid;
  assert.equal((await mgr.post('/api/crm/optout', { patient_id: optPid, channel: 'app' })).status, 200);
  const oOpt = addOut(optPid, { body: 'Nhắc bạn tái khám', key: 'nt:opt' });
  // DNC
  const dncPid = (await appPatient('Dnc', '0911000018')).pid;
  assert.equal((await mgr.post('/api/crm/dnc', { patient_id: dncPid, reason: 'khách yêu cầu' })).status, 200);
  const oDnc = addOut(dncPid, { body: 'Nhắc bạn tái khám', key: 'nt:dnc' });
  // chưa có app: có kênh dự phòng sms -> tin dự phòng theo mẫu; không có -> hủy
  const fbCamp = (await mgr.post('/api/crm/campaigns', { name: 'FB', kind: 'recall', channel: 'app', fallback_channel: 'sms', template: 'Nhắc bạn {ten} tái khám' })).data.id;
  const nbCamp = (await mgr.post('/api/crm/campaigns', { name: 'NB', kind: 'recall', channel: 'app', template: 'Nhắc bạn {ten} tái khám' })).data.id;
  const oFb = addOut(noApp, { body: 'Nhắc bạn tái khám', key: 'nt:fb', campaign: fbCamp, tpl: 'recall_remind' });
  const oNb = addOut(noApp2, { body: 'Nhắc bạn tái khám', key: 'nt:nb', campaign: nbCamp });
  const oOk = addOut(pid, { body: 'Nhắc bạn tái khám', key: 'nt:ok' });
  const n0 = (await inbox(bn)).length;
  const d = await crmDispatch();
  assert.equal(d.sent, 1, JSON.stringify(d)); assert.equal(d.cancelled, 4, JSON.stringify(d));
  assert.equal(outRow(oOpt).status, 'cancelled'); assert.match(outRow(oOpt).error, /hủy nhận tin/);
  assert.equal(outRow(oDnc).status, 'cancelled'); assert.match(outRow(oDnc).error, /DNC/);
  assert.equal(outRow(oNb).status, 'cancelled'); assert.match(outRow(oNb).error, /chưa dùng app/);
  assert.equal(outRow(oFb).status, 'cancelled'); assert.match(outRow(oFb).error, /chưa dùng app/);
  assert.equal(outRow(oOk).status, 'sent'); assert.equal((await inbox(bn)).length, n0 + 1);
  assert.equal(calls.length, 0, 'chưa gửi SMS dự phòng trong lượt đầu');
  const fb = tdb((db) => db.get("SELECT * FROM crm_outbox WHERE dedupe_key = 'nt:fb:fb:sms'"));
  assert.ok(fb && fb.channel === 'sms' && fb.tpl === 'recall_remind', JSON.stringify(fb));
  assert.equal(tdb((db) => db.get("SELECT COUNT(*) n FROM crm_outbox WHERE dedupe_key = 'nt:nb:fb:sms'")).n, 0);
  const d2 = await crmDispatch();
  assert.equal(d2.sent, 1, JSON.stringify(d2)); assert.equal(calls.length, 1); assert.equal(calls[0].template, 'recall_remind');
});

test('app-notify: khuyến mãi qua app cần đồng ý tiếp thị + chưa từ chối / DNC; chạy chiến dịch gửi vào app, không qua SMS', async () => {
  const yes = await appPatient('Đồng Ý', '0911000019'), no = await appPatient('Chưa Đồng Ý', '0911000020');
  tdb((db) => { db.run('UPDATE patients SET marketing_consent = 1 WHERE id = ?', yes.pid); db.run('UPDATE patients SET marketing_consent = 0 WHERE id = ?', no.pid); });
  const optPid = (await appPatient('Từ Chối QC', '0911000021')).pid;
  tdb((db) => db.run('UPDATE patients SET marketing_consent = 1 WHERE id = ?', optPid));
  assert.equal((await mgr.post('/api/crm/optout', { patient_id: optPid, channel: 'app' })).status, 200);
  const seg = tdb((db) => db.all('SELECT id FROM patients WHERE id IN (?,?,?)', yes.pid, no.pid, optPid));
  assert.equal(seg.length, 3);
  const c = await mgr.post('/api/crm/campaigns', { name: 'KM app', kind: 'promo', channel: 'app', template: 'Ưu đãi {ten}: giảm 20% khám tổng quát đến hết tháng.' });
  assert.equal(c.status, 200, JSON.stringify(c.data));
  // chưa xác nhận nội dung quảng cáo thì không chạy
  assert.equal((await mgr.post(`/api/crm/campaigns/${c.data.id}/run`, {})).status, 409);
  assert.equal((await mgr.post(`/api/crm/campaigns/${c.data.id}/confirm-ad`, { confirm: true, ref: 'nội bộ' })).status, 200);
  const n0 = (await inbox(yes.bn)).length, n1 = (await inbox(no.bn)).length;
  const run = await at(vnInstant(10), async () => { const x = await mgr.post(`/api/crm/campaigns/${c.data.id}/run`, {}); assert.equal(x.status, 200, JSON.stringify(x.data)); return x.data; });
  assert.ok(run.excluded.no_consent >= 1 && run.excluded.opted_out >= 1, JSON.stringify(run));
  const q = tdb((db) => db.all('SELECT patient_id, channel, to_addr FROM crm_outbox WHERE campaign_id = ?', c.data.id));
  assert.ok(q.some((x) => x.patient_id === yes.pid && x.channel === 'app'));
  assert.ok(!q.some((x) => x.patient_id === no.pid || x.patient_id === optPid), JSON.stringify(q));
  const d = await crmDispatch();
  assert.ok(d.sent >= 1, JSON.stringify(d));
  assert.equal(calls.length, 0, 'khuyến mãi qua app không qua SMS');
  const items = await inbox(yes.bn);
  assert.equal(items.length, n0 + 1);
  assert.ok(items.some((x) => /Ưu đãi từ/.test(x.title) && /giảm 20%/.test(x.body) && !/HUY/.test(x.body)));
  assert.equal((await inbox(no.bn)).length, n1);
  // rút đồng ý sau khi đã xếp hàng: tin bị hủy khi gửi
  const late = addOut(no.pid, { category: 'marketing', body: '[QC] Ưu đãi', key: 'nt:late' });
  await crmDispatch();
  assert.equal(outRow(late).status, 'cancelled'); assert.match(outRow(late).error, /không còn đồng ý/);
  assert.equal((await inbox(no.bn)).length, n1);
});
