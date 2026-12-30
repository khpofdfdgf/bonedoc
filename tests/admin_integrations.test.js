// Kiểm thử tích hợp quản trị: BHYT (QL-31), máy xét nghiệm (QL-32), API mở + webhook (QL-33), đa ngôn ngữ (QL-27).
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const { start } = require('./helper');
const I = require('../modules/admin/integrations');

let t, admin, seq = 0;
const CARD = 'DN4' + '79' + '0123456789';   // 15 ký tự
before(async () => { t = await start(); admin = t.admin; t.db.run("INSERT OR REPLACE INTO adm_config(key, value) VALUES ('kcb_code', '79001')"); });
after(() => t.stop());

const raw = async (url, headers = {}) => { const r = await fetch(t.base + url, { headers }); return { status: r.status, data: await r.json().catch(() => null), headers: r.headers }; };
const rawPost = async (url, body, headers = {}) => { const r = await fetch(t.base + url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) }); return { status: r.status, data: await r.json().catch(() => null) }; };

function mkPatient(extra = {}) {
  const n = ++seq, p = { code: `BN-I${n}`, full_name: `Nguyễn Văn ${n}`, dob: '1990-05-01', gender: 'male', phone: `09000${String(n).padStart(5, '0')}`, insurance_no: CARD, insurance_from: '2026-01-01', insurance_to: '2027-12-31', ...extra };
  const id = t.db.run('INSERT INTO patients(code, full_name, dob, gender, phone, insurance_no, insurance_from, insurance_to) VALUES (?,?,?,?,?,?,?,?)', p.code, p.full_name, p.dob, p.gender, p.phone, p.insurance_no, p.insurance_from, p.insurance_to).id;
  return { id, ...p };
}
function mkVisit(pid, { payer = 'bhyt', icd = 'J06.9', withItems = true } = {}) {
  const n = ++seq;
  const vid = t.db.run("INSERT INTO visits(code, patient_id, payer, status, registered_at, finished_at) VALUES (?,?,?,?,?,?)", `LK-I${n}`, pid, payer, 'done', '2026-12-10T09:00', '2026-12-10T10:00').id;
  if (withItems) {
    const rx = t.db.run('INSERT INTO prescriptions(code, visit_id, patient_id, doctor_id, diagnosis_icd) VALUES (?,?,?,?,?)', `DT-I${n}`, vid, pid, 1, icd).id;
    const d = t.db.run('INSERT INTO drugs(code, name, active_ingredient, unit, sale_price) VALUES (?,?,?,?,?)', `T${n}`, `Paracetamol ${n}`, 'paracetamol', 'viên', 1000).id;
    t.db.run('INSERT INTO prescription_items(prescription_id, drug_id, quantity, unit) VALUES (?,?,?,?)', rx, d, 10, 'viên');
    const s = t.db.run("INSERT INTO services(code, name, category, price) VALUES (?,?,?,?)", `DV${n}`, `Khám ${n}`, 'exam', 150000).id;
    t.db.run('INSERT INTO visit_services(visit_id, service_id, quantity, unit_price, ordered_by) VALUES (?,?,?,?,?)', vid, s, 1, 150000, 1);
  }
  return vid;
}

test('hàm bỏ dấu tiếng Việt', async () => {
  assert.equal(I.fold('Nguyễn Đức Thắng - Đường Lê Lợi'), 'Nguyen Duc Thang - Duong Le Loi');
  assert.equal(I.fold(null), '');
  const r = await admin.get('/api/i18n/fold?text=' + encodeURIComponent('Hà Nội đẹp'));
  assert.equal(r.data.text, 'Ha Noi dep');
});

test('đa ngôn ngữ: từ điển gói sẵn, ghi đè, CSV, quyền chủ', async () => {
  const en = await admin.get('/api/i18n/en');
  assert.equal(en.data.dictionary['menu.adm_users'], 'Users');
  assert.equal(en.data.formats.date, 'dd/MM/yyyy');
  assert.equal(en.data.formats.currency, 'VND');
  assert.equal((await admin.get('/api/i18n/xx_bad')).status, 400);
  assert.equal((await admin.put('/api/adm/i18n/en', { entries: { 'menu.adm_users': 'Staff accounts' } })).status, 200);
  assert.equal((await admin.get('/api/i18n/en')).data.dictionary['menu.adm_users'], 'Staff accounts');
  assert.equal((await admin.put('/api/adm/i18n/fr', { csv: 'key,text\ncommon.save,"Enregistrer, vite"\ncommon.cancel,Annuler' })).data.count, 2);
  assert.equal((await admin.get('/api/i18n/fr')).data.dictionary['common.save'], 'Enregistrer, vite');
  assert.equal((await admin.put('/api/adm/i18n/en', { entries: { 'bad key!': 'x' } })).status, 400);
  const cashier = await t.login('cashier');
  assert.equal((await cashier.put('/api/adm/i18n/en', { entries: { 'common.save': 'x' } })).status, 403);
  assert.equal((await cashier.get('/api/i18n/en')).status, 200);
});

test('BHYT: thẻ hợp lệ / hết hạn / sai định dạng, quyền', async () => {
  const cashier = await t.login('cashier');
  const bad = await cashier.post('/api/adm/bhyt/check-card', { card_no: 'ABC123' });
  assert.equal(bad.data.status, 'invalid_format'); assert.equal(bad.data.valid, false);
  assert.equal((await cashier.post('/api/adm/bhyt/check-card', { card_no: 'DN9790123456789' })).data.status, 'invalid_format', 'mức hưởng 9 không hợp lệ');
  const free = await cashier.post('/api/adm/bhyt/check-card', { card_no: 'GD4790000000001' });
  assert.equal(free.data.valid, true); assert.equal(free.data.verified, false); assert.equal(free.data.benefit_pct, 80);
  const p = mkPatient({ insurance_no: 'HC3790000000002' });
  const mkv = mkVisit(p.id, { withItems: false });
  const ok = await cashier.post('/api/adm/bhyt/check-card', { card_no: 'hc3 79 0000000002', full_name: p.full_name });
  assert.equal(ok.data.status, 'valid'); assert.equal(ok.data.benefit_pct, 95); assert.equal(ok.data.patient_code, p.code);
  assert.equal(ok.data.history.length, 1); assert.ok(mkv);
  assert.equal((await cashier.post('/api/adm/bhyt/check-card', { card_no: 'HC3790000000002', full_name: 'Người Khác' })).data.status, 'mismatch');
  const e = mkPatient({ insurance_no: 'CN2790000000003', insurance_to: '2020-01-01' });
  const ex = await cashier.post('/api/adm/bhyt/check-card', { card_no: 'CN2790000000003' });
  assert.equal(ex.data.status, 'expired'); assert.equal(ex.data.valid, false); assert.ok(e.id);
  assert.equal((await (await t.login('technician')).post('/api/adm/bhyt/check-card', { card_no: CARD })).status, 403);
  const log = t.db.all("SELECT detail FROM audit_log WHERE action = 'bhyt_check'");
  assert.ok(log.length >= 3); assert.ok(log.every(x => !x.detail.includes('0000000002')), 'thẻ chỉ ghi dạng che');
});

test('BHYT: hồ sơ giám định thiếu trường báo lỗi theo dòng', async () => {
  const cashier = await t.login('cashier');
  const p = mkPatient({ insurance_no: 'DN4790000000011' });
  const vid = mkVisit(p.id, { icd: '' });
  const b = await cashier.post('/api/adm/bhyt/claims/build', { visit_id: vid });
  assert.equal(b.status, 200); assert.equal(b.data.ok, false);
  assert.ok(b.data.errors.some(e => e.section === 'XML1' && e.field === 'MA_BENH'));
  const sub = await cashier.post(`/api/adm/bhyt/claims/${b.data.id}/submit`);
  assert.equal(sub.status, 422); assert.ok(sub.data.errors.length >= 1);
  const p2 = mkPatient({ insurance_no: 'DN4790000000012' });
  const v2 = mkVisit(p2.id); t.db.run("INSERT INTO drugs(code, name, active_ingredient, unit) VALUES ('', 'Thuốc không mã', 'x', 'viên')");
  const dno = t.db.get("SELECT id FROM drugs WHERE name = 'Thuốc không mã'").id, rxid = t.db.get('SELECT id FROM prescriptions WHERE visit_id = ?', v2).id;
  t.db.run('INSERT INTO prescription_items(prescription_id, drug_id, quantity, unit) VALUES (?,?,?,?)', rxid, dno, 2, 'viên');
  const b2 = await cashier.post('/api/adm/bhyt/claims/build', { visit_id: v2 });
  assert.ok(b2.data.errors.some(e => e.section === 'XML2' && e.row === 2 && e.field === 'MA_THUOC'), 'lỗi nêu số dòng');
  assert.equal((await (await t.login('receptionist')).post('/api/adm/bhyt/claims/build', { visit_id: v2 })).status, 403);
});

test('BHYT: bị từ chối lưu lý do, sửa rồi gửi lại, tỷ lệ lỗi, xuất XML', async () => {
  const cashier = await t.login('cashier');
  const p = mkPatient({ insurance_no: 'DN4790000000021', insurance_to: '2026-06-30' });   // hết hạn trước ngày khám 2026-12-10
  const vid = mkVisit(p.id);
  const b = await cashier.post('/api/adm/bhyt/claims/build', { visit_id: vid });
  assert.equal(b.data.ok, true);
  const s = await cashier.post(`/api/adm/bhyt/claims/${b.data.id}/submit`);
  assert.equal(s.data.status, 'rejected'); assert.match(s.data.reject_reason, /hết hạn/);
  const g = (await cashier.get(`/api/adm/bhyt/claims/${b.data.id}`)).data;
  assert.equal(g.status, 'rejected'); assert.match(g.reject_reason, /hết hạn/); assert.ok(g.history.some(h => h.action === 'rejected'));
  assert.equal((await cashier.post(`/api/adm/bhyt/claims/${b.data.id}/submit`)).status, 409, 'đã bị từ chối thì phải gửi lại');
  t.db.run('UPDATE patients SET insurance_to = ? WHERE id = ?', '2027-12-31', p.id);
  const re = await cashier.post(`/api/adm/bhyt/claims/${b.data.id}/resubmit`);
  assert.equal(re.data.status, 'accepted');
  const list = (await cashier.get('/api/adm/bhyt/claims')).data;
  assert.ok(list.stats.total >= 1); assert.equal(typeof list.stats.reject_rate, 'number');
  const xml = await cashier.get(`/api/adm/bhyt/claims/${b.data.id}/xml`);
  assert.equal(xml.status, 200); assert.match(xml.data, /<XML1>.*<MA_BENH>J06\.9<\/MA_BENH>/s); assert.match(xml.data, /<CHI_TIET_THUOC>/);
});

// ----------------------------------------------------------------------
function mkSample(code, { ordered_by = 1 } = {}) {
  const p = mkPatient({ insurance_no: null }), vid = mkVisit(p.id, { payer: 'self', withItems: false });
  const s = t.db.run("INSERT INTO services(code, name, category, price) VALUES (?,?,?,?)", `XN${++seq}`, 'Công thức máu', 'lab', 80000).id;
  const vs = t.db.run('INSERT INTO visit_services(visit_id, service_id, quantity, unit_price, ordered_by) VALUES (?,?,?,?,?)', vid, s, 1, 80000, ordered_by).id;
  const lab = t.db.run("INSERT INTO clinical_lab_orders(visit_service_id, stage, sample_code) VALUES (?, 'collected', ?)", vs, code).id;
  return { vs, lab };
}
const hl7 = (ctrl, sample, wbc, extra = '') => ['MSH|^~\\&|ANALYZER|LAB|CLINIC|LAB|20261220101500||ORU^R01|' + ctrl + '|P|2.5', 'PID|1||X', `OBR|1||${sample}|CBC^Công thức máu`,
  `OBX|1|NM|WBC^Bạch cầu||${wbc}|10^9/L|4-10|N|||F`, 'OBX|2|NM|HGB^Hemoglobin||130|g/L|120-160|N|||F' + extra].join('\r');

test('LIS: khóa thiết bị chỉ hiện một lần, HL7 gắn mẫu qua mã vạch, cờ bất thường, nguy kịch, không tự duyệt', async () => {
  const dev = await admin.post('/api/adm/lis/devices', { name: 'Máy huyết học', protocol: 'hl7' });
  assert.equal(dev.status, 200); assert.match(dev.data.key, /^lk_/);
  const rows = JSON.stringify(t.db.all('SELECT * FROM adm_lis_devices'));
  assert.ok(!rows.includes(dev.data.key), 'DB không chứa khóa thô');
  assert.equal(t.db.get('SELECT key_hash FROM adm_lis_devices WHERE id = ?', dev.data.id).key_hash, crypto.createHash('sha256').update(dev.data.key).digest('hex'));
  assert.equal((await admin.get('/api/adm/lis/devices')).data[0].key, undefined);
  await admin.put(`/api/adm/lis/devices/${dev.data.id}/mapping`, { mapping: [{ device_code: 'WBC', test_code: 'WBC', test_name: 'Bạch cầu', unit: '10^9/L', ref_low: 4, ref_high: 10, crit_low: 2, crit_high: 30 }] });
  const s = mkSample('BC-100');
  const H = { 'X-Device-Key': dev.data.key };   // lõi hiện chưa chuyển header vào q: dùng ?device_key= (xem ghi chú đề xuất sửa lõi)
  const url = (k) => `/api/adm/lis/ingest?device_key=${encodeURIComponent(k)}`;
  assert.equal((await rawPost(url('lk_sai'), { message: hl7('C1', 'BC-100', 7) })).status, 401, 'khóa sai');
  assert.equal((await rawPost('/api/adm/lis/ingest', { message: hl7('C1', 'BC-100', 7) })).status, 401, 'thiếu khóa');
  assert.ok(H);
  const r1 = await rawPost(url(dev.data.key), { message: hl7('C2', 'BC-100', 45) });
  assert.equal(r1.status, 200); assert.equal(r1.data.status, 'matched'); assert.equal(r1.data.critical, 1); assert.equal(r1.data.awaiting_approval, true);
  const m = (await (await t.login('technician')).get(`/api/adm/lis/messages/${r1.data.id}`)).data;
  const wbc = m.results.find(x => x.device_code === 'WBC');
  assert.equal(wbc.flag, 'HH'); assert.equal(wbc.critical, true); assert.equal(wbc.abnormal, true);
  assert.equal(m.results.find(x => x.device_code === 'HGB').flag, 'N');
  assert.equal(t.db.get('SELECT stage FROM clinical_lab_orders WHERE id = ?', s.lab).stage, 'collected', 'chưa duyệt thì chưa ghi vào clinical');
  assert.equal(t.db.get('SELECT COUNT(*) AS n FROM clinical_lab_values WHERE lab_id = ?', s.lab).n, 0);
  const al = t.db.all("SELECT * FROM adm_lis_alerts WHERE kind = 'critical'"); assert.equal(al.length, 1); assert.equal(al[0].doctor_id, 1);
  assert.ok(t.db.get("SELECT 1 FROM adm_alerts WHERE kind = 'lis_critical'"));
  // trùng mã thông điệp: idempotent
  const dup = await rawPost(url(dev.data.key), { message: hl7('C2', 'BC-100', 45) });
  assert.equal(dup.data.duplicate, true);
  // không tự duyệt: vai trò sai / người không phải kỹ thuật viên
  assert.equal((await (await t.login('cashier')).post(`/api/adm/lis/messages/${r1.data.id}/approve`)).status, 403);
  // mẫu lạ: không gắn được, không duyệt được, không nhập tay
  const un = await rawPost(url(dev.data.key), { message: hl7('C3', 'KHONG-CO', 7) });
  assert.equal(un.data.status, 'unmatched');
  const tech = await t.login('technician');
  assert.equal((await tech.post(`/api/adm/lis/messages/${un.data.id}/approve`)).status, 409);
  // duyệt do kỹ thuật viên: chuyển sang clinical ở stage 'resulted', chưa phải 'approved'
  const ap = await tech.post(`/api/adm/lis/messages/${r1.data.id}/approve`);
  assert.equal(ap.status, 200); assert.equal(ap.data.handoff, 'clinical_resulted');
  assert.equal(t.db.get('SELECT stage FROM clinical_lab_orders WHERE id = ?', s.lab).stage, 'resulted');
  const vals = t.db.all('SELECT name, flag FROM clinical_lab_values WHERE lab_id = ?', s.lab); assert.equal(vals.length, 2);
  // CE-05: LIS handoff chỉ đặt resulted, không ghi completion; clinical approve mới ghi event.
  assert.equal(t.db.get('SELECT COUNT(*) AS n FROM completion_events WHERE visit_service_id = ?', s.vs).n, 0);
  const tech2 = await t.login('technician');
  await admin.put(`/api/users/${tech2.userId}`, { practice_license_no: 'KTV-LIS-2' });
  assert.equal((await tech2.post(`/api/clinical/lab/${s.vs}/approve`)).status, 200);
  const ce = t.db.get("SELECT * FROM completion_events WHERE visit_service_id = ? AND event_type = 'service_completed'", s.vs);
  assert.ok(ce); assert.equal(ce.source_type, 'lab_order');
  assert.equal(t.db.get("SELECT result_by FROM clinical_order_results WHERE visit_service_id = ?", s.vs).result_by, tech.userId);
  assert.equal((await tech.post(`/api/adm/lis/messages/${r1.data.id}/approve`)).status, 409, 'không duyệt hai lần');
  const bad = await rawPost(url(dev.data.key), { message: 'rác' }); assert.equal(bad.status, 400);
  const astm = await admin.post('/api/adm/lis/devices', { name: 'Máy sinh hóa', protocol: 'astm' });
  const mix = await rawPost(url(astm.data.key), { message: hl7('C9', 'BC-100', 7) }); assert.equal(mix.status, 400, 'sai giao thức');
  const as = await rawPost(url(astm.data.key), { message: ['H|\\^&|||CHEM', 'P|1', 'O|1|BC-100||^^^GLU', 'R|1|^^^GLU|9.9|mmol/L|3.9-6.1|H||F', 'L|1|N'].join('\r') });
  assert.equal(as.data.status, 'matched'); assert.equal(as.data.results, 1);
  assert.equal(t.db.get("SELECT flag FROM adm_lis_results WHERE device_code = 'GLU'").flag, 'H');
});

test('LIS: mất kết nối sinh cảnh báo, hàng đợi chỉ định gửi lại tăng dần; ORM^O01', async () => {
  const dev = await admin.post('/api/adm/lis/devices', { name: 'Máy nước tiểu', protocol: 'hl7' });
  mkSample('BC-200');
  const off = await admin.post(`/api/adm/lis/devices/${dev.data.id}/heartbeat-check`);
  assert.equal(off.data.offline, true); assert.equal(off.data.alerted, true);
  assert.ok(t.db.get("SELECT 1 FROM adm_lis_alerts WHERE kind = 'offline' AND device_id = ?", dev.data.id));
  assert.equal((await admin.post(`/api/adm/lis/devices/${dev.data.id}/heartbeat-check`)).data.alerted, false, 'không báo trùng');
  const tech = await t.login('technician');
  const so = await tech.post(`/api/adm/lis/devices/${dev.data.id}/send-order`, { sample_code: 'BC-200' });
  assert.equal(so.status, 200); assert.match(so.data.message, /ORM\^O01/); assert.match(so.data.message, /BC-200/);
  const run1 = await admin.post('/api/adm/lis/queue/run'); assert.equal(run1.data.retry, 1, 'máy offline: hẹn thử lại');
  const row = t.db.get("SELECT attempts, next_attempt_at FROM adm_lis_messages WHERE id = ?", so.data.id);
  assert.equal(row.attempts, 1); assert.ok(row.next_attempt_at > new Date().toISOString());
  t.db.run('UPDATE adm_lis_devices SET last_seen = ? WHERE id = ?', new Date().toISOString(), dev.data.id);
  t.db.run("UPDATE adm_lis_messages SET next_attempt_at = '2000-01-01T00:00:00.000Z' WHERE id = ?", so.data.id);
  assert.equal((await admin.post('/api/adm/lis/queue/run')).data.sent, 1);
  assert.equal(t.db.get('SELECT status FROM adm_lis_messages WHERE id = ?', so.data.id).status, 'mock-sent');
  assert.equal((await (await t.login('cashier')).post('/api/adm/lis/devices', { name: 'x', protocol: 'hl7' })).status, 403);
});

// ----------------------------------------------------------------------
test('API mở: khóa một lần, chỉ lưu băm, vai trò, phạm vi 403, thu hồi có hiệu lực ngay, dữ liệu tối thiểu', async () => {
  assert.equal((await (await t.login('manager')).post('/api/adm/api-keys', { name: 'x', scopes: ['appointments.read'] })).status, 403, 'chỉ chủ');
  assert.equal((await admin.post('/api/adm/api-keys', { name: 'x', scopes: ['nope'] })).status, 400);
  const k = await admin.post('/api/adm/api-keys', { name: 'Đối tác A', scopes: ['patients.lookup', 'appointments.read'], rate_limit: 100 });
  assert.equal(k.status, 200); assert.match(k.data.key, /^ck_/);
  assert.ok(!JSON.stringify(t.db.all('SELECT * FROM adm_api_keys')).includes(k.data.key));
  assert.equal(t.db.get('SELECT key_hash FROM adm_api_keys WHERE id = ?', k.data.id).key_hash, crypto.createHash('sha256').update(k.data.key).digest('hex'));
  assert.ok(!JSON.stringify((await admin.get('/api/adm/api-keys')).data).includes(k.data.key));
  const A = (u) => raw(u + (u.includes('?') ? '&' : '?') + 'access_token=' + k.data.key);
  const p = mkPatient({ phone: '0911222333' });
  const lk = await A('/api/open/v1/patients/lookup?phone=0911222333');
  assert.equal(lk.status, 200); assert.equal(lk.data.found, true); assert.equal(lk.data.patient_code, p.code); assert.match(lk.data.display_name, /^N\*\*\* V\*\*\* \d\*\*\*$/);
  assert.equal(lk.data.phone, undefined); assert.equal(lk.data.dob, undefined);
  assert.equal((await A('/api/open/v1/patients/lookup?phone=0999999999')).data.found, false);
  assert.equal((await A('/api/open/v1/appointments?limit=5')).status, 200);
  assert.equal((await A('/api/open/v1/invoices')).status, 403, 'thiếu phạm vi');
  assert.equal((await raw('/api/open/v1/appointments')).status, 401);
  assert.equal((await raw('/api/open/v1/appointments?access_token=ck_sai')).status, 401);
  assert.ok(t.db.get("SELECT 1 FROM adm_api_calls WHERE key_id = ? AND status = 403", k.data.id), 'có nhật ký gọi');
  assert.equal((await admin.post(`/api/adm/api-keys/${k.data.id}/revoke`)).status, 200);
  assert.equal((await A('/api/open/v1/patients/lookup?phone=0911222333')).status, 401, 'thu hồi mất hiệu lực ngay');
});

test('API mở: vượt hạn mức 429 kèm retry_after; hết hạn 401; OpenAPI đầy đủ', async () => {
  const k = await admin.post('/api/adm/api-keys', { name: 'Hạn mức', scopes: ['appointments.read'], rate_limit: 2 });
  const A = () => raw('/api/open/v1/appointments?access_token=' + k.data.key);
  assert.equal((await A()).status, 200); assert.equal((await A()).status, 200);
  const over = await A(); assert.equal(over.status, 429); assert.ok(over.data.retry_after >= 1);
  const old = await admin.post('/api/adm/api-keys', { name: 'Hết hạn', scopes: ['appointments.read'], expires_at: '2020-01-01T00:00:00Z' });
  assert.equal((await raw('/api/open/v1/appointments?access_token=' + old.data.key)).status, 401);
  const doc = await raw('/api/open/v1/openapi.json');
  assert.equal(doc.status, 200); assert.match(doc.data.openapi, /^3\./);
  for (const p of ['/api/open/v1/appointments', '/api/open/v1/patients/lookup', '/api/open/v1/invoices', '/api/open/v1/results']) assert.ok(doc.data.paths[p], p);
  assert.ok(doc.data.webhooks['result.ready']); assert.ok(doc.data.components.securitySchemes.bearerAuth);
});

test('webhook: ký HMAC-SHA256 đúng, hàng đợi mock, backoff, sự kiện qua ctx.services.apiEvents', async () => {
  assert.equal((await admin.post('/api/adm/webhooks', { url: 'ftp://x', events: ['result.ready'] })).status, 400);
  assert.equal((await admin.post('/api/adm/webhooks', { url: 'https://a.example/hook', events: ['bogus'] })).status, 400);
  const w = await admin.post('/api/adm/webhooks', { url: 'https://partner.example/hook', events: ['payment.received', 'result.ready'] });
  assert.equal(w.status, 200); assert.match(w.data.secret, /^whsec_/);
  const stored = t.db.raw.prepare('SELECT secret FROM adm_webhooks WHERE id = ?').get(w.data.id).secret;
  assert.ok(!stored.includes(w.data.secret), 'secret lưu mã hóa');
  const bad = await admin.post('/api/adm/webhooks', { url: 'https://fail.invalid/x', events: ['payment.received'] });
  const api = t.app.ctx.services.apiEvents; assert.ok(api);
  assert.equal(api.emit('appointment.created', { code: 'LH1' }), 0, 'không ai đăng ký sự kiện này');
  assert.equal(api.emit('payment.received', { receipt: 'PT1', amount: 150000 }), 2);
  const dl = t.db.all("SELECT d.*, w.id AS wid FROM adm_webhook_deliveries d JOIN adm_webhooks w ON w.id = d.webhook_id WHERE d.event = 'payment.received'");
  const good = dl.find(x => x.webhook_id === w.data.id);
  const expect = `t=${good.ts},v1=` + crypto.createHmac('sha256', w.data.secret).update(`${good.ts}.${good.body}`).digest('hex');
  assert.equal(good.signature, expect);
  assert.equal(JSON.parse(good.body).data.amount, 150000);
  const run = await admin.post('/api/adm/webhooks/dispatch');
  assert.equal(run.data.sent, 1); assert.equal(run.data.retry, 1);
  assert.equal(t.db.get('SELECT status FROM adm_webhook_deliveries WHERE id = ?', good.id).status, 'mock-sent');
  const failed = t.db.get('SELECT * FROM adm_webhook_deliveries WHERE webhook_id = ?', bad.data.id);
  assert.equal(failed.status, 'pending'); assert.equal(failed.attempts, 1); assert.ok(failed.next_attempt_at > new Date().toISOString(), 'backoff');
  assert.equal((await (await t.login('manager')).post('/api/adm/webhooks/dispatch')).status, 403);
});

test('gói thuê bao thiếu tính năng api: 402', async () => {
  const { createApp } = require('../core/app');
  const dir = fs.mkdtempSync(path.join(process.env.KIROCREW_SCRATCH || os.tmpdir(), 'clinic-test-'));
  const app = createApp({ dbFile: path.join(dir, 't.db'), key: Buffer.alloc(32, 7), log: () => {}, tenant: { code: 'T1', name: 'T1', status: 'active', plan_code: 'basic', features: ['crm'] } });
  await new Promise(r => app.server.listen(0, '127.0.0.1', r));
  try {
    const base = `http://127.0.0.1:${app.server.address().port}`;
    assert.equal((await fetch(base + '/api/open/v1/openapi.json')).status, 402);
    assert.equal((await fetch(base + '/api/open/v1/appointments?access_token=ck_x')).status, 402);
  } finally { await new Promise(r => { app.server.close(r); app.server.closeAllConnections?.(); }); }
});
