// KB (Đợt 9b): KB-26 nhắc người bệnh mạn tính sắp hết thuốc (modules/clinical/refill.js) và AB-16 đẩy đúng giờ uống thuốc (platform/modules/patient_meds.js runDue).
// Dựng nền tảng thật + app người bệnh (tests/pa_helper.js). Không phụ thuộc giờ trong ngày: mọi lần chạy truyền `now` (KB-26: giờ máy địa phương của Date; AB-16: giờ Việt Nam tính từ mili giây).
const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const crypto = require('node:crypto');

const ENV_KEYS = ['CLINIC_KEY', 'DEV_OTP', 'PLATFORM_ADMIN_PASSWORD', 'ADMIN_PASSWORD', 'SMS_PROVIDER', 'PUSH_ALLOW_LOCAL', 'SCHED_OFF'];
const savedEnv = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));
const restoreEnv = () => { for (const k of ENV_KEYS) { if (savedEnv[k] === undefined) delete process.env[k]; else process.env[k] = savedEnv[k]; } };
delete process.env.SMS_PROVIDER;   // cổng SMS mô phỏng
process.env.PUSH_ALLOW_LOCAL = '1';   // máy chủ đẩy giả 127.0.0.1
process.env.SCHED_OFF = '1';          // không để bộ chạy nền chen vào
const { startPA } = require('./pa_helper');
const W = require('../modules/push/webpush');
const refill = require('../modules/clinical/refill');
const sched = require('../platform/modules/sched');
const sms = require('../platform/modules/sms/lib');

const TC = 'PKA';
const DRUG = 'ZZThuocThu', DISEASE = 'ZZBenhManTinh';   // chuỗi lạ: chứng minh tin không chứa tên thuốc, tên bệnh
let s, mgr, rec, doc, calls, seq = 0;
const tdb = (fn) => s.inClinic(TC, (sv, db) => fn(db));
const setting = (k, v) => tdb((db) => db.run('INSERT INTO settings(key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', k, v));
const run = (now) => s.inClinic(TC, (sv) => sv.refill.runDue({ now }));
const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const NOW = new Date(2026, 5, 10, 10, 0, 0);   // 10/06/2026 10:00 giờ máy
const newPatient = (name, phone) => tdb((db) => db.run('INSERT INTO patients(code, full_name, phone, dob, gender) VALUES (?,?,?,?,?)', 'KB' + (++seq) + Math.floor(Math.random() * 1e4), name, phone, '1960-01-01', 'male').id);
async function appPatient(name, phone) {
  const bn = await s.patient(phone, { full_name: name, dob: '1990-01-15', gender: 'female' });
  const me = await bn.me();
  const pid = newPatient(name, '09' + String(60000000 + (++seq)));
  s.p.pdb.run("INSERT INTO pa_links(profile_id, tenant_code, patient_id, patient_code, method, level) VALUES (?, ?, ?, 'KBX', 'staff', 'M1')", me.self_profile_id, TC, pid);
  return { bn, pid };
}
const chronic = (pid) => tdb((db) => db.run("INSERT INTO clinical_chronic(patient_id, icd, name, targets) VALUES (?, 'I10', ?, '[]')", pid, DISEASE).id);
// Đơn thuốc: issued 'YYYY-MM-DD', days = số ngày dùng. Trả { rx, visit }.
function addRx(pid, { issued = '2026-05-12', days = 30, status = 'issued', n = ++seq } = {}) {
  return tdb((db) => {
    const drug = db.get('SELECT id FROM drugs WHERE name = ?', DRUG)?.id ?? db.run("INSERT INTO drugs(code, name, active_ingredient, unit) VALUES ('ZZ1', ?, 'zz', 'vien')", DRUG).id;
    const doctor = db.get("SELECT id FROM users WHERE username = 'bacsi'").id;
    const visit = db.run("INSERT INTO visits(code, patient_id, doctor_id, status, registered_at) VALUES (?,?,?,'examining',?)", 'KV' + n, pid, doctor, issued + ' 08:00:00').id;
    const rx = db.run('INSERT INTO prescriptions(code, visit_id, patient_id, doctor_id, status, issued_at) VALUES (?,?,?,?,?,?)', 'KR' + n, visit, pid, doctor, status, issued + ' 08:00:00').id;
    db.run('INSERT INTO prescription_items(prescription_id, drug_id, quantity, unit, days) VALUES (?,?,30,?,?)', rx, drug, 'vien', days);
    return { rx, visit };
  });
}
const notice = (rx) => tdb((db) => db.get('SELECT * FROM clinical_refill_notices WHERE prescription_id = ?', rx));
const inbox = async (bn) => (await bn.get('/api/patient/notifications')).data.items;
const channel = async (v) => assert.equal((await mgr.put('/api/reception/notify-config', { patient_channel: v })).status, 200);

test.before(async () => {
  s = await startPA({ clinics: [TC] });
  mgr = await s.staff(TC, 'quanly'); rec = await s.staff(TC, 'tieptan'); doc = await s.staff(TC, 'bacsi');
  setting('reception.quiet_hours', '21:00-07:00'); setting('clinic_name', 'PK Sao Mai'); setting('clinic_phone', '0281234567');
  const gw = s.inClinic(TC, (sv, db, e) => e.app.ctx.platform.services.sms);
  calls = [];
  const real = gw.send.bind(gw);
  gw.send = (msg, o) => { calls.push(msg); return real(msg, o); };
});
test.after(async () => { await s?.stop(); restoreEnv(); });
test.beforeEach(async () => { calls.length = 0; await channel('app_then_sms'); tdb((db) => { db.run('DELETE FROM clinical_refill_notices'); db.run("UPDATE prescriptions SET status = 'cancelled'"); db.run('DELETE FROM clinical_chronic'); db.run('DELETE FROM clinical_rx_longterm'); }); setting('clinical.refill_days', '5'); setting('clinical.refill_enabled', '1'); });

test('KB-26: mẫu SMS refill_remind: loại chăm sóc, không tên thuốc / bệnh, điền được', () => {
  assert.equal(sms.TEMPLATES.refill_remind.kind, 'notice');
  const t = sms.render('refill_remind', { clinic: 'PK Sao Mai', phone: '0281234567' });
  assert.equal(t.text, 'PK Sao Mai nhac ban den tai kham, lay thuoc theo hen cua bac si. Can dat lich vui long goi 0281234567.');
  assert.ok(t.text.length <= sms.MAX_CHARS);
  assert.ok(refill.TITLE && !/thuốc[a-z]* [A-Z]/.test(refill.bodyOf('PK')), 'nội dung app chung chung');
  assert.equal(refill.inQuiet('22:00', ['21:00', '07:00']), true); assert.equal(refill.inQuiet('07:00', ['21:00', '07:00']), false); assert.equal(refill.inQuiet('12:00', null), false);
});

test('KB-26: sched.js có dòng refill trong JOBS (chạy qua bộ chạy định kỳ thật)', () => {
  setting('reception.quiet_hours', '');
  const pid = newPatient('Bệnh Mạn Sched', '0911000011'); chronic(pid);
  const t = new Date(), issued = new Date(t.getFullYear(), t.getMonth(), t.getDate() - 29);   // 30 ngày: hết thuốc hôm nay
  const { rx } = addRx(pid, { issued: ymd(issued), days: 30 });
  const out = sched.runOnce(s.p.tenants);
  assert.deepEqual(out.errors, [], JSON.stringify(out));
  assert.ok(notice(rx), 'bộ chạy định kỳ đã gọi refill.runDue');
  setting('reception.quiet_hours', '21:00-07:00');
});

test('KB-26: người bệnh mạn tính có app: nhắc qua app một lần, trung tính (không tên thuốc, tên bệnh), không SMS', async () => {
  const { bn, pid } = await appPatient('Ông A', '0911000021'); chronic(pid);
  const { rx } = addRx(pid);   // kê 12/05, 30 ngày -> hết 10/06 (còn 0 ngày)
  const r1 = await run(NOW);
  assert.deepEqual([r1.checked, r1.sent_app, r1.sent_sms, r1.skipped], [1, 1, 0, 0], JSON.stringify(r1));
  assert.equal(calls.length, 0, 'có app thì không SMS');
  const items = await inbox(bn), text = items.map((n) => `${n.title} ${n.body}`).join(' | ');
  assert.equal(items.length, 1, text);
  assert.match(text, /tái khám hoặc lấy thuốc/); assert.ok(!text.includes(DRUG) && !text.includes(DISEASE) && !/tăng huyết áp|I10/i.test(text), text);
  assert.deepEqual([notice(rx).status, notice(rx).channel], ['sent', 'app']);
  const r2 = await run(NOW);   // mỗi đơn một lần
  assert.deepEqual([r2.checked, r2.sent_app], [0, 0]);
  assert.equal((await inbox(bn)).length, 1);
});

test('KB-26: điều kiện: chưa tới hạn, đơn ngắn, đã hủy, đã tái khám, không mạn tính đều không nhắc; đánh dấu đơn dài ngày thì nhắc', async () => {
  const { bn, pid } = await appPatient('Bà B', '0911000022'); chronic(pid);
  const far = addRx(pid, { issued: '2026-06-05', days: 30 });                       // hết 05/07: còn 25 ngày
  const short = addRx(pid, { issued: '2026-06-08', days: 4 });                      // tổng 4 ngày <= 5: không nhắc ngay khi kê
  const cancelled = addRx(pid, { issued: '2026-05-12', days: 30, status: 'cancelled' });
  const old = addRx(pid, { issued: '2026-03-01', days: 30 });                       // hết 30/03: quá hạn nhắc từ lâu
  let r = await run(NOW);
  assert.equal(r.checked, 0, JSON.stringify(r)); assert.equal((await inbox(bn)).length, 0);
  // đã có lượt khám mới sau ngày kê: không nhắc
  const seen = addRx(pid, { issued: '2026-05-12', days: 30 });
  tdb((db) => db.run("INSERT INTO visits(code, patient_id, status, registered_at) VALUES ('KVNEW', ?, 'done', '2026-06-02 09:00:00')", pid));
  r = await run(NOW);
  assert.equal(r.checked, 0, 'đã tái khám');
  assert.ok([far, short, cancelled, old, seen].every((x) => !notice(x.rx)));
  // người không có bệnh mạn tính: chỉ nhắc khi bác sĩ đánh dấu
  const { bn: bn2, pid: pid2 } = await appPatient('Ông C', '0911000023');
  const plain = addRx(pid2);
  assert.equal((await run(NOW)).checked, 0);
  assert.equal((await rec.post(`/api/clinical/prescriptions/${plain.rx}/long-term`, {})).status, 403, 'tiếp tân không đánh dấu');
  assert.equal((await doc.post(`/api/clinical/prescriptions/${plain.rx}/long-term`, {})).data.long_term, true);
  assert.deepEqual((await doc.get(`/api/clinical/refills/marks?ids=${plain.rx},999999,abc`)).data.ids, [plain.rx], 'bác sĩ xem được đơn nào đã đánh dấu');
  assert.equal((await rec.get(`/api/clinical/refills/marks?ids=${plain.rx}`)).status, 403, 'tiếp tân không dùng');
  assert.deepEqual([(await run(NOW)).sent_app, (await inbox(bn2)).length], [1, 1]);
  // bỏ đánh dấu (chưa nhắc) -> không nhắc nữa
  const p3 = addRx(pid2, { issued: '2026-05-11', days: 31 });
  assert.equal((await doc.post(`/api/clinical/prescriptions/${p3.rx}/long-term`, { on: true })).status, 200);
  assert.equal((await doc.post(`/api/clinical/prescriptions/${p3.rx}/long-term`, { on: false })).data.long_term, false);
  assert.equal((await run(NOW)).checked, 0);
  assert.equal((await doc.post('/api/clinical/prescriptions/999999/long-term', {})).status, 404);
});

test('KB-26: ngày hết thuốc tính theo giờ Việt Nam (issued_at lưu UTC): kê 23:30 và 01:30 giờ VN', async () => {
  const pid = newPatient('Ông E', '0911000099'); chronic(pid);
  const cand = () => s.inClinic(TC, (sv) => sv.refill.candidates('2026-06-10', 5));
  const setIssued = (rx, v) => tdb((db) => db.run('UPDATE prescriptions SET issued_at = ? WHERE id = ?', v, rx));
  const a = addRx(pid, { issued: '2026-05-12', days: 30 }), b = addRx(pid, { issued: '2026-05-12', days: 30 });
  setIssued(a.rx, '2026-05-12 16:30:00');   // 23:30 ngày 12/05 giờ VN: hết 10/06
  setIssued(b.rx, '2026-05-11 18:30:00');   // 01:30 ngày 12/05 giờ VN (UTC còn là 11/05): cũng hết 10/06, không lệch sang 09/06
  const c = cand();
  assert.equal(c.find((x) => x.rx_id === a.rx)?.end_date, '2026-06-10');
  assert.equal(c.find((x) => x.rx_id === b.rx)?.end_date, '2026-06-10');
});

test('KB-26: số ngày nhắc trước cấu hình được (1-30), tắt được, chỉ quản lý đổi', async () => {
  const { pid } = await appPatient('Ông D', '0911000024'); chronic(pid);
  const { rx } = addRx(pid, { issued: '2026-05-20', days: 30 });   // hết 18/06: còn 8 ngày
  assert.equal((await run(NOW)).checked, 0, 'mặc định 5 ngày: chưa tới');
  assert.equal((await rec.put('/api/clinical/refills/config', { days: 10 })).status, 403);
  for (const bad of [0, 31, 2.5, 'x']) assert.equal((await mgr.put('/api/clinical/refills/config', { days: bad })).status, 400, String(bad));
  assert.deepEqual((await mgr.put('/api/clinical/refills/config', { days: 10 })).data, { enabled: true, days: 10 });
  assert.equal((await run(NOW)).sent_app, 1);
  assert.equal(notice(rx).status, 'sent');
  tdb((db) => db.run('DELETE FROM clinical_refill_notices'));
  await mgr.put('/api/clinical/refills/config', { enabled: false });
  const off = await run(NOW); assert.equal(off.disabled, true); assert.equal(notice(rx), undefined);
});

test('KB-26: chưa có app: SMS theo mẫu refill_remind (không tên thuốc / bệnh); đúng kênh app_only, sms_only', async () => {
  const noApp = newPatient('Ông E', '0912000001'); chronic(noApp);
  const { rx } = addRx(noApp);
  const r = await run(NOW);
  assert.deepEqual([r.sent_app, r.sent_sms], [0, 1], JSON.stringify(r));
  assert.equal(calls.length, 1);
  assert.deepEqual([calls[0].template, calls[0].to, calls[0].vars.clinic, calls[0].vars.phone], ['refill_remind', '0912000001', 'PK Sao Mai', '0281234567']);
  assert.ok(!JSON.stringify(calls[0]).includes(DRUG) && !JSON.stringify(calls[0]).includes(DISEASE));
  assert.deepEqual([notice(rx).status, notice(rx).channel], ['sent', 'sms']);
  // app_only: người chưa dùng app -> bỏ qua, không SMS
  tdb((db) => db.run('DELETE FROM clinical_refill_notices')); calls.length = 0; await channel('app_only');
  const r2 = await run(NOW);
  assert.deepEqual([r2.skipped, r2.sent_sms, calls.length], [1, 0, 0], JSON.stringify(r2));
  assert.equal(notice(rx).status, 'skipped');
  // sms_only: người có app vẫn chỉ nhận SMS
  const { bn, pid } = await appPatient('Bà F', '0911000025'); chronic(pid);
  const b = addRx(pid, { n: 900 });
  tdb((db) => db.run('DELETE FROM clinical_refill_notices')); calls.length = 0; await channel('sms_only');
  tdb((db) => db.run('UPDATE patients SET phone = ? WHERE id = ?', '0912000002', pid));
  const r3 = await run(NOW);
  assert.equal(r3.sent_app, 0); assert.equal((await inbox(bn)).length, 0);
  assert.ok(r3.sent_sms >= 1 && calls.some((c) => c.to === '0912000002'));
  assert.equal(notice(b.rx).channel, 'sms');
});

test('KB-26: từ chối nhận tin, DNC, không có số: không gửi, ghi lý do; cổng SMS lỗi tạm thì thử lại vòng sau', async () => {
  const optout = newPatient('Ông G', '0912000003'); chronic(optout);
  const dnc = newPatient('Ông H', '0912000004'); chronic(dnc);
  const nophone = newPatient('Ông I', ''); chronic(nophone);
  const a = addRx(optout), b = addRx(dnc), c = addRx(nophone);
  tdb((db) => { db.run("INSERT INTO crm_optout(patient_id, channel, source) VALUES (?, 'all', 'test')", optout); db.run("INSERT INTO crm_dnc(patient_id, reason) VALUES (?, 'test')", dnc); });
  const r = await run(NOW);
  assert.deepEqual([r.sent_app, r.sent_sms, r.skipped], [0, 0, 3], JSON.stringify(r));
  assert.equal(calls.length, 0);
  assert.match(notice(a.rx).reason, /từ chối/); assert.match(notice(b.rx).reason, /DNC/); assert.match(notice(c.rx).reason, /số điện thoại/);
  // cổng SMS tạm lỗi (429): không ghi kết quả, vòng sau gửi được
  const rt = newPatient('Ông J', '0912000009'); chronic(rt);
  const d = addRx(rt);
  const gw = s.inClinic(TC, (sv, db, e) => e.app.ctx.platform.services.sms), real = gw.send;
  gw.send = () => { const e = new Error('hết hạn mức'); e.status = 429; throw e; };
  try {
    const bad = await run(NOW);
    assert.ok(bad.retry >= 1 && bad.sent_sms === 0, JSON.stringify(bad));
    assert.equal(notice(d.rx), undefined, 'chưa ghi nhận: thử lại vòng sau');
  } finally { gw.send = real; }
  assert.ok((await run(NOW)).sent_sms >= 1);
  assert.equal(notice(d.rx).status, 'sent');
});
test('KB-26: giờ yên tĩnh (21:00-07:00): không gửi, để vòng sau; tắt khung thì gửi mọi giờ', async () => {
  const { bn, pid } = await appPatient('Ông K', '0911000026'); chronic(pid);
  const { rx } = addRx(pid);
  const night = await run(new Date(2026, 5, 10, 22, 30)), early = await run(new Date(2026, 5, 10, 6, 59));
  assert.deepEqual([night.quiet, early.quiet, night.checked], [true, true, 0]);
  assert.equal(notice(rx), undefined); assert.equal((await inbox(bn)).length, 0);
  assert.equal((await run(new Date(2026, 5, 10, 7, 0))).sent_app, 1, '07:00 hết giờ yên tĩnh');
  tdb((db) => db.run('DELETE FROM clinical_refill_notices')); setting('reception.quiet_hours', '');
  try { assert.equal((await run(new Date(2026, 5, 10, 23, 0))).sent_app, 1); } finally { setting('reception.quiet_hours', '21:00-07:00'); }
});

test('KB-26: danh sách cho nhân viên (quyền, phạm vi, trạng thái nhắc, audit)', async () => {
  const { pid } = await appPatient('Ông L', '0911000027'); chronic(pid);
  const { rx } = addRx(pid, { issued: '2026-05-14', days: 30 });   // hết 12/06
  assert.equal((await s.staff(TC, 'duocsi').then((c) => c.get('/api/clinical/refills'))).status, 403, 'dược sĩ không xem');
  const l = await mgr.get('/api/clinical/refills');
  assert.equal(l.status, 200); assert.equal(l.data.remind_days, 5); assert.equal(l.data.channel, 'app_then_sms');
  assert.ok(Array.isArray(l.data.items));
  // dịch vụ list có truyền now: đúng khoảng thời gian, trạng thái nhắc, không có tên thuốc / bệnh
  const svc = (o) => s.inClinic(TC, (sv) => sv.refill.list(o));
  assert.equal((await svc({ now: NOW })).items.find((x) => x.prescription_id === rx).notice, null);
  await run(NOW);
  const it = (await svc({ now: NOW })).items.find((x) => x.prescription_id === rx);
  assert.deepEqual([it.end_date, it.days_left, it.reason, it.notice.status, it.notice.channel], ['2026-06-12', 2, 'chronic', 'sent', 'app']);
  assert.ok(!JSON.stringify(it).includes(DRUG) && !JSON.stringify(it).includes(DISEASE));
  const aud = tdb((db) => db.get("SELECT COUNT(*) n FROM audit_log WHERE action = 'view' AND entity = 'clinical_refills'")).n;
  assert.ok(aud >= 1, 'có audit khi xem danh sách');
});

// ---------------------------------------------------------------- AB-16
async function pushServer() {
  const got = [];
  const srv = http.createServer((req, res) => { const ch = []; req.on('data', (c) => ch.push(c)); req.on('end', () => { got.push({ path: req.url, body: Buffer.concat(ch) }); res.writeHead(201).end(); }); });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  const device = (name) => {
    const e = crypto.createECDH('prime256v1'); e.generateKeys();
    const auth = crypto.randomBytes(16);
    return { endpoint: `${base}/${name}`, body: { endpoint: `${base}/${name}`, keys: { p256dh: W.b64u(e.getPublicKey()), auth: W.b64u(auth) } },
      messages: () => got.filter((g) => g.path === '/' + name).map((g) => JSON.parse(W.decrypt(g.body, { privateKey: e.getPrivateKey(), publicKey: e.getPublicKey() }, auth).toString('utf8'))) };
  };
  return { got, device, stop: () => { srv.close(); srv.closeAllConnections?.(); } };
}
const vn = (h, m, day = 21) => Date.UTC(2026, 11, day, h - 7, m, 0);   // 21/12/2026 theo giờ Việt Nam (UTC+7)
const meds = (now) => s.inClinic(TC, (sv, db, e) => e.app.ctx.platform.services.patients.meds.runDue({ now }));
async function remind(bn, o = {}) {
  const med = (await bn.post('/api/patient/meds/self', { name: o.name ?? DRUG })).data;
  const r = await bn.post('/api/patient/meds/reminders', { source: 'self', ref: String(med.id), times: o.times ?? ['08:00', '20:00'], start_date: '2026-12-20', end_date: '2026-12-31', ...(o.push === undefined ? {} : { push: o.push }) });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  return r.data;
}

test('AB-16: đẩy đúng giờ uống, trung tính, chống gửi trùng, không áp giờ yên tĩnh, tắt từng lời nhắc', async () => {
  const ps = await pushServer();
  try {
    const bn = await s.patient('0901234501'), other = await s.patient('0901234502');
    const d = ps.device('d1'), od = ps.device('d2');
    await bn.post('/api/patient/push/subscribe', d.body); await other.post('/api/patient/push/subscribe', od.body);
    const rem = await remind(bn, { times: ['08:00', '20:00', '23:10'] });
    assert.equal(rem.push, true, 'mặc định có đẩy');
    const mine = await remind(other, { times: ['08:00'], name: 'Thuốc khác' });
    // chưa tới giờ: không gửi
    assert.deepEqual(await meds(vn(7, 59)), { due: 0, sent: 0, devices: 0 });
    // 08:02: tới giờ, trong 5 phút
    const r1 = await meds(vn(8, 2));
    assert.deepEqual([r1.due, r1.sent, r1.devices], [2, 2, 2], JSON.stringify(r1));   // cả hai người
    const m = d.messages();
    assert.equal(m.length, 1); assert.equal(m[0].title, 'Đến giờ uống thuốc'); assert.equal(m[0].body, 'Mở app để xem.'); assert.match(m[0].url, /^\/app#med_reminders$/);
    assert.ok(!JSON.stringify(m).includes(DRUG) && !JSON.stringify(od.messages()).includes('khác'), 'không có tên thuốc');
    assert.equal(od.messages().length, 1, 'người khác nhận lời nhắc của chính họ');
    // chống gửi trùng: chạy lại đúng phút đó và phút sau
    assert.equal((await meds(vn(8, 2))).due, 0); assert.equal((await meds(vn(8, 6))).sent, 0);
    assert.equal(d.messages().length, 1);
    // quá trễ (> 30 phút) thì bỏ, không đẩy tin cũ
    assert.equal((await meds(vn(8, 40))).due, 0);
    // 20:05: lần uống thứ hai
    assert.equal((await meds(vn(20, 5))).sent, 1); assert.equal(d.messages().length, 2);
    // 23:11 nằm trong giờ yên tĩnh 22:00-06:30 nhưng là giờ người dùng tự đặt: vẫn đẩy
    assert.equal((await meds(vn(23, 11))).sent, 1); assert.equal(d.messages().length, 3);
    // ngày hôm sau đẩy lại (khóa theo ngày)
    assert.equal((await meds(vn(8, 1, 22))).sent, 2);
    // đã đánh dấu đã uống: không đẩy
    const day = '2026-12-23';
    assert.equal((await bn.post('/api/patient/meds/doses', { reminder_id: rem.id, date: day, time: '08:00', taken: true })).status, 200);
    assert.equal((await meds(vn(8, 3, 23))).sent, 1, 'chỉ còn người kia (lời nhắc của bn đã đánh dấu uống)');
    // tắt đẩy một lời nhắc: lời nhắc vẫn còn trong app
    const off = await bn.put(`/api/patient/meds/reminders/${rem.id}`, { push: false });
    assert.deepEqual([off.status, off.data.push, off.data.active], [200, false, true]);
    const n0 = d.messages().length;
    assert.equal((await meds(vn(8, 4, 24))).sent, 1); assert.equal(d.messages().length, n0, 'đã tắt đẩy');
    assert.equal((await bn.get('/api/patient/meds')).data.reminders.find((x) => x.id === rem.id).push, false);
    await bn.put(`/api/patient/meds/reminders/${rem.id}`, { push: true });
    assert.equal((await meds(vn(20, 4, 24))).sent >= 1, true); assert.ok(d.messages().length > n0);
    // tắt hẳn lời nhắc (active = false): không đẩy
    await bn.put(`/api/patient/meds/reminders/${rem.id}`, { active: false }); const n1 = d.messages().length;
    await meds(vn(8, 4, 25)); assert.equal(d.messages().length, n1);
    // người khác không sửa được lời nhắc của mình
    assert.equal((await other.put(`/api/patient/meds/reminders/${rem.id}`, { push: false })).status, 404);
    assert.ok(mine.id);
    // ngoài khoảng ngày của lời nhắc (hết 31/12): không đẩy
    assert.equal((await meds(vn(8, 1, 31) + 24 * 3600e3)).due, 0);
  } finally { ps.stop(); }
});

test('AB-16: không có thiết bị bật thông báo thì không đẩy và không ghi nhận; có thiết bị sau đó trong 30 phút vẫn nhận; xóa lời nhắc dọn dấu vết', async () => {
  const ps = await pushServer();
  try {
    const bn = await s.patient('0901234503');
    const rem = await remind(bn, { times: ['09:00'] });
    assert.deepEqual(await meds(vn(9, 1)), { due: 0, sent: 0, devices: 0 });
    const d = ps.device('late'); await bn.post('/api/patient/push/subscribe', d.body);
    assert.equal((await meds(vn(9, 10))).sent, 1); assert.equal(d.messages().length, 1);
    assert.equal(s.p.pdb.get('SELECT COUNT(*) n FROM pa_med_push WHERE reminder_id = ?', rem.id).n, 1);
    assert.equal((await bn.post(`/api/patient/meds/reminders/${rem.id}/delete`, {})).status, 200);
    assert.equal(s.p.pdb.get('SELECT COUNT(*) n FROM pa_med_push WHERE reminder_id = ?', rem.id).n, 0);
    // bảng dấu vết không chứa dữ liệu cá nhân
    assert.deepEqual(s.p.pdb.all("PRAGMA table_info(pa_med_push)").map((c) => c.name), ['reminder_id', 'date', 'time', 'sent_at']);
  } finally { ps.stop(); }
});
