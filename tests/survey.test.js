// Đợt 9, nhóm QL (QL-08): phiếu khảo sát công khai /khao-sat/<MÃ>/<mã phiếu>. Dựng nền tảng thật (tests/pa_helper.js), cổng SMS mô phỏng
// (đếm mọi lần gọi sms.send). Không phụ thuộc giờ trong ngày: khung yên tĩnh đặt rỗng.
const test = require('node:test');
const assert = require('node:assert');

const ENV_KEYS = ['CLINIC_KEY', 'DEV_OTP', 'PLATFORM_ADMIN_PASSWORD', 'SMS_PROVIDER', 'SCHED_OFF', 'PUBLIC_URL'];
const savedEnv = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));
const restoreEnv = () => { for (const k of ENV_KEYS) { if (savedEnv[k] === undefined) delete process.env[k]; else process.env[k] = savedEnv[k]; } };
process.env.SCHED_OFF = '1';
delete process.env.SMS_PROVIDER; delete process.env.PUBLIC_URL;
const { startPA } = require('./pa_helper');

const TC = 'PKA', SECRET = 'Trần Thị Bí Mật', PHONE = '0912000111';
let s, mgr, pub, calls, n = 0;
const tdb = (fn) => s.inClinic(TC, (sv, db) => fn(db, sv));
const settingSet = (k, v) => tdb((db) => db.run('INSERT INTO settings(key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', k, v));
const newPatient = (name, phone) => tdb((db) => db.run('INSERT INTO patients(code, full_name, phone, dob, gender) VALUES (?,?,?,?,?)', 'KS' + (++n) + Math.floor(Math.random() * 1e4), name, phone, '1990-01-01', 'female').id);
const newVisit = (pid) => tdb((db) => db.run("INSERT INTO visits(patient_id, status) VALUES (?, 'done')", pid).id);
const outbox = (vid) => tdb((db) => db.all("SELECT * FROM crm_outbox WHERE dedupe_key LIKE ? ORDER BY id", `survey:${vid}%`));
const dispatch = async () => { const r = await mgr.post('/api/crm/outbox/dispatch'); assert.equal(r.status, 200, JSON.stringify(r.data)); await s.sms.drain?.(); return r.data; };
const tokenOf = (body) => body.match(/\/khao-sat\/PKA\/([A-Za-z0-9_-]{16,128})/)[1];
const api = (tok, c = pub) => c.get(`/api/public/survey/${tok}?clinic=${TC}`);
const send = (tok, answers, c = pub) => c.post(`/api/public/survey/${tok}?clinic=${TC}`, { answers });
const page = (tok) => fetch(`${s.base}/khao-sat/${TC}/${tok}`);
// Tạo phiếu cho một lượt khám mới và trả mã phiếu (đọc từ hàng đợi tin, kênh tự chọn).
async function issue(name = SECRET, phone = PHONE) {
  const pid = newPatient(name, phone), vid = newVisit(pid);
  const r = await mgr.post('/api/crm/surveys/send', { visit_id: vid });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  return { pid, vid, tok: tokenOf(outbox(vid)[0].body) };
}

test.before(async () => {
  s = await startPA({ clinics: [TC] });
  mgr = await s.staff(TC, 'quanly'); pub = s.client();
  settingSet('reception.quiet_hours', ''); settingSet('clinic_name', 'PK Sao Mai'); settingSet('reception.public_url', 'https://pk.example.vn');
  const sms = s.inClinic(TC, (sv, db, e) => e.app.ctx.platform.services.sms);
  calls = [];
  const real = sms.send.bind(sms);
  sms.send = (msg, o) => { calls.push(msg); return real(msg, o); };
  s.sms = sms;
});
test.after(async () => { await s?.stop(); restoreEnv(); });
test.beforeEach(() => { calls.length = 0; });

test('QL-08: mời qua app trước (mặc định app_then_sms); chưa có app thì SMS mẫu survey_invite; thông báo trung tính', async () => {
  const { pid, vid, tok } = await issue();
  const o = outbox(vid)[0];
  assert.match(tok, /^[A-Za-z0-9_-]{32}$/, '24 byte ngẫu nhiên, base64url');
  assert.deepEqual([o.channel, o.category, o.tpl], ['app', 'care', 'survey_invite']);
  assert.equal(JSON.parse(o.tpl_vars).link, `https://pk.example.vn/khao-sat/${TC}/${tok}`);
  assert.ok(!o.body.includes(SECRET) && !o.body.includes(PHONE) && !/khám/i.test(o.body.replace(/PK Sao Mai/, '')), 'nội dung trung tính: không tên, không SĐT, không nói đã khám');
  // chưa có app: tin app bị hủy, SMS mẫu survey_invite thay thế
  await dispatch();
  const rows = outbox(vid);
  assert.equal(rows[0].status, 'cancelled'); assert.equal(rows.length, 2);
  assert.deepEqual([rows[1].channel, rows[1].tpl, rows[1].to_addr], ['sms', 'survey_invite', PHONE]);
  await dispatch();
  assert.equal(calls.length, 1); assert.equal(calls[0].template, 'survey_invite'); assert.equal(calls[0].to, PHONE);
  assert.equal(calls[0].vars.link, `https://pk.example.vn/khao-sat/${TC}/${tok}`);
  assert.equal(tdb((db) => db.get('SELECT status FROM crm_outbox WHERE id = ?', rows[1].id).status), 'sent');
  assert.equal(pid > 0, true);
});

test('QL-08: người bệnh có app nhận trong app (kind care), không qua SMS', async () => {
  const bn = await s.patient('0988777666', { full_name: 'Người Dùng App', dob: '1990-01-15', gender: 'female' });
  const me = await bn.me();
  const pid = newPatient('Người Dùng App', '0988111222');
  s.p.pdb.run("INSERT INTO pa_links(profile_id, tenant_code, patient_id, patient_code, method, level) VALUES (?, ?, ?, 'KSX', 'staff', 'M1')", me.self_profile_id, TC, pid);
  const vid = newVisit(pid);
  assert.equal((await mgr.post('/api/crm/surveys/send', { visit_id: vid, channel: 'auto' })).status, 200);
  await dispatch();
  assert.equal(calls.length, 0, 'đã vào app thì không gửi SMS');
  const it = (await bn.get('/api/patient/notifications')).data.items.find((x) => /khao-sat/.test(x.body));
  assert.ok(it, 'có thông báo trong app'); assert.equal(it.kind, 'care'); assert.ok(!it.body.includes('Người Dùng App'));
  assert.match(it.body, /https:\/\/pk\.example\.vn\/khao-sat\/PKA\/[A-Za-z0-9_-]+/);
  assert.equal(outbox(vid).length, 1);
});

test('QL-08: tôn trọng từ chối nhận tin / DNC như tin chăm sóc; kênh app_only / sms_only', async () => {
  const a = await issue('Khách Từ Chối', '0912000222');
  assert.equal((await mgr.post('/api/crm/optout', { patient_id: a.pid, channel: 'all' })).status, 200);
  await dispatch(); await dispatch();
  assert.equal(calls.length, 0);
  assert.ok(outbox(a.vid).every((x) => x.status === 'cancelled'), 'đã từ chối thì không gửi');
  // DNC
  const b = await issue('Khách DNC', '0912000333');
  tdb((db) => db.run("INSERT INTO crm_dnc(patient_id, phone, phone_hash, reason) VALUES (?, ?, ph_hash(?), 'test')", b.pid, '0912000333', '0912000333'));
  await dispatch(); await dispatch();
  assert.equal(calls.length, 0); assert.ok(outbox(b.vid).every((x) => x.status === 'cancelled'));
  // app_only: chưa có app thì không chuyển SMS
  assert.equal((await mgr.put('/api/reception/notify-config', { patient_channel: 'app_only' })).status, 200);
  const c = await issue('Khách App Only', '0912000444');
  assert.equal(outbox(c.vid)[0].tpl, null, 'app_only không mang mẫu SMS dự phòng');
  await dispatch(); await dispatch();
  assert.equal(calls.length, 0); assert.equal(outbox(c.vid).length, 1);
  // sms_only: SMS ngay
  assert.equal((await mgr.put('/api/reception/notify-config', { patient_channel: 'sms_only' })).status, 200);
  const d = await issue('Khách SMS Only', '0912000555');
  assert.deepEqual([outbox(d.vid)[0].channel, outbox(d.vid)[0].tpl], ['sms', 'survey_invite']);
  await dispatch();
  assert.equal(calls.length, 1); assert.equal(calls[0].to, '0912000555');
  assert.equal((await mgr.put('/api/reception/notify-config', { patient_channel: 'app_then_sms' })).status, 200);
});

test('QL-08: phiếu công khai: câu hỏi theo mã phiếu, không lộ người bệnh; mã sai -> 404; noindex; tiêu đề qua publicMeta', async () => {
  const { tok } = await issue('Khách Phiếu', '0912000666');
  assert.equal((await mgr.put('/api/crm/survey-forms', { title: 'Đánh giá dịch vụ PK Sao Mai', questions: [{ id: 'nps', type: 'nps', text: 'Giới thiệu?' }, { id: 'doctor', type: 'csat', topic: 'doctor', text: 'Bác sĩ' }, { id: 'comment', type: 'text', text: 'Ý kiến' }] })).status, 200);
  const g = await api(tok);   // phiếu phát hành trước khi đổi bộ câu hỏi: vẫn dùng bộ câu hỏi lúc phát hành hoặc mặc định
  assert.equal(g.status, 200); assert.ok(Array.isArray(g.data.questions) && g.data.questions.length >= 2);
  const json = JSON.stringify(g.data);
  for (const bad of ['Khách Phiếu', '0912000666', 'patient', 'visit']) assert.ok(!json.includes(bad), 'không lộ: ' + bad);
  assert.deepEqual(Object.keys(g.data).sort(), ['questions', 'title']);
  // trang HTML
  const pg = await page(tok), html = await pg.text();
  assert.equal(pg.status, 200);
  assert.match(html, /<meta name="robots" content="noindex">/); assert.equal(pg.headers.get('x-robots-tag'), 'noindex');
  assert.equal(pg.headers.get('referrer-policy'), 'no-referrer'); assert.match(pg.headers.get('cache-control'), /no-store/);
  assert.ok(!html.includes('Khách Phiếu') && !html.includes('0912000666'));
  assert.match(html, new RegExp('<title>[^<]*' + (g.data.title || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')), 'tiêu đề trang lấy từ publicMeta (tên bộ câu hỏi của phiếu)');
  // sai mã
  const fake = 'A'.repeat(32);
  assert.equal((await api(fake)).status, 404); assert.equal((await send(fake, { nps: 9 })).status, 404);
  assert.equal((await page(fake)).status, 404); assert.equal((await page('ngan')).status, 404);
  assert.equal((await pub.get(`/api/public/survey/${tok}`)).status, 404, 'thiếu ?clinic=');
  // mã không lưu rõ
  const hashes = tdb((db) => db.all('SELECT token_hash FROM crm_survey_tokens').map((x) => x.token_hash));
  assert.ok(hashes.every((h) => /^[0-9a-f]{64}$/.test(h)) && !hashes.includes(tok));
});

test('QL-08: gửi một lần; lỗi nhập không đốt mã; câu trả lời tự do mã hóa khi lưu; gửi lần 2 bị từ chối; gửi đồng thời chỉ một lần thắng', async () => {
  const { tok, vid } = await issue('Khách Gửi', '0912000777');
  assert.equal((await send(tok, { nps: 11 })).status, 400, 'NPS ngoài 0-10');
  assert.equal((await send(tok, undefined)).status, 400);
  assert.equal((await api(tok)).status, 200, 'lỗi nhập không làm mất mã');
  const ok = await send(tok, { nps: 4, doctor: 3, comment: 'Đau gối trái, đang uống thuốc huyết áp' });
  assert.equal(ok.status, 200); assert.deepEqual(ok.data, { ok: true }, 'không trả mã phiếu / người bệnh');
  const fb = tdb((db) => db.get("SELECT * FROM crm_feedback WHERE kind = 'survey' AND visit_id = ?", vid));
  assert.equal(fb.comment, 'Đau gối trái, đang uống thuốc huyết áp', 'đọc qua CSDL thì giải mã');
  const raw = tdb((db) => db.raw.prepare("SELECT comment, answers FROM crm_feedback WHERE visit_id = ?").get(vid));
  assert.ok(raw.comment.startsWith('enc1:') && raw.answers.startsWith('enc1:'), 'lưu dạng mã hóa');
  assert.ok(tdb((db) => db.get("SELECT 1 FROM crm_tasks WHERE source = 'survey_low' AND ref_id = ?", fb.id)), 'điểm thấp tạo nhiệm vụ gọi lại');
  assert.equal((await send(tok, { nps: 9 })).status, 409, 'gửi lần 2 bị từ chối');
  assert.equal((await api(tok)).status, 409);
  assert.equal((await page(tok)).status, 404, 'phiếu đã dùng: trang 404');
  assert.equal(tdb((db) => db.get("SELECT COUNT(*) n FROM crm_feedback WHERE visit_id = ?", vid).n), 1);
  // đồng thời
  const t2 = await issue('Khách Song Song', '0912000888');
  const rs = await Promise.all([send(t2.tok, { nps: 10 }), send(t2.tok, { nps: 10 }), send(t2.tok, { nps: 10 })]);
  assert.deepEqual(rs.map((x) => x.status).sort(), [200, 409, 409]);
  assert.equal(tdb((db) => db.get("SELECT COUNT(*) n FROM crm_feedback WHERE visit_id = ?", t2.vid).n), 1);
  // báo cáo của quản lý vẫn tổng hợp được
  const rep = (await mgr.get('/api/crm/surveys/report')).data;
  assert.ok(rep.overall.n >= 2);
});

test('QL-08: phiếu hết hạn (14 ngày) -> 404 cả API và trang', async () => {
  const { tok } = await issue('Khách Hết Hạn', '0912000999');
  const days = (Date.parse(tdb((db) => db.get('SELECT expires_at FROM crm_survey_tokens ORDER BY rowid DESC LIMIT 1').expires_at)) - Date.now()) / 86400e3;
  assert.ok(days > 13.9 && days <= 14.01, 'hết hạn sau 14 ngày');
  assert.equal((await page(tok)).status, 200);
  tdb((db) => db.run("UPDATE crm_survey_tokens SET expires_at = '2000-01-01T00:00:00.000Z'"));
  assert.equal((await api(tok)).status, 404); assert.equal((await send(tok, { nps: 9 })).status, 404); assert.equal((await page(tok)).status, 404);
});

test('QL-08: giới hạn tần suất: đoán mã liên tục bị chặn 429', async () => {
  const c = s.client();
  let blocked = 0;
  for (let i = 0; i < 30; i++) { const r = await api('B' + String(i).padStart(31, '0'), c); if (r.status === 429) blocked++; else assert.equal(r.status, 404); }
  assert.ok(blocked >= 8, 'sau 20 lần sai thì chặn: ' + blocked);
});
