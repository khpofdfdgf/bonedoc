const test = require('node:test');
const assert = require('node:assert');
const { start } = require('./helper');

const ymd = (off = 0) => new Date(Date.now() + off * 86400e3).toLocaleDateString('sv-SE');
const utc = (minAgo) => new Date(Date.now() - minAgo * 60e3).toISOString().replace('T', ' ').slice(0, 19);
let seq = 0;
const num = () => ++seq;

function patient(t, over = {}) {
  return t.db.run('INSERT INTO patients(code, full_name, gender, dob, branch_id) VALUES (?,?,?,?,?)', 'BNR' + num(), over.name || 'Bệnh nhân ' + seq, over.gender ?? 'male', over.dob ?? '1990-01-01', over.branch ?? 1).id;
}
function visit(t, o) {
  const day = o.day ?? ymd(0);
  return t.db.run('INSERT INTO visits(code, branch_id, patient_id, doctor_id, status, visit_type, registered_at, started_at, finished_at) VALUES (?,?,?,?,?,?,?,?,?)',
    'VR' + num(), o.branch ?? 1, o.patient ?? patient(t, o), o.doctor ?? null, o.status ?? 'done', o.type ?? 'new', `${day} 08:00:00`, `${day}T08:00`, `${day}T${o.end ?? '08:20'}`).id;
}
function rx(t, v, icd, doctor, status = 'issued') {
  const vv = t.db.get('SELECT patient_id FROM visits WHERE id = ?', v);
  return t.db.run('INSERT INTO prescriptions(code, visit_id, patient_id, doctor_id, diagnosis_icd, diagnosis_text, status) VALUES (?,?,?,?,?,?,?)', 'RXR' + num(), v, vv.patient_id, doctor ?? 1, icd, 'Dx ' + icd, status).id;
}
// Tạo tài khoản theo chi nhánh/vai trò và đăng nhập (đổi mật khẩu lần đầu).
async function mk(t, roles, branch = 1, email = null) {
  const username = `rp${num()}_${roles.join('_')}`, password = 'Passw0rd123';
  const res = await t.admin.post('/api/users', { username, full_name: username, password, roles, branch_id: branch, email });
  assert.equal(res.status, 200, JSON.stringify(res.data));
  const c = t.client(); await c.post('/api/auth/login', { username, password });
  await c.post('/api/auth/password', { old_password: password, new_password: password + 'x' });
  c.userId = res.data.id; return c;
}
function region2(t) {
  t.db.run("INSERT OR IGNORE INTO regions(id, code, name) VALUES (2, 'KV2', 'Khu vực 2')");
  t.db.run("INSERT OR IGNORE INTO branches(id, code, name, region_id) VALUES (2, 'CN02', 'Chi nhánh 2', 2)");
}
const link = (t, scopes) => {
  const id = t.db.run('INSERT INTO region_links(name, scopes, active) VALUES (?,?,1)', 'Nhóm KV1-KV2', scopes).id;
  t.db.run('INSERT INTO region_link_members(link_id, region_id) VALUES (?,1)', id); t.db.run('INSERT INTO region_link_members(link_id, region_id) VALUES (?,2)', id);
};

test('báo cáo bệnh phổ biến: top theo chẩn đoán lượt hoàn tất, ẩn ô nhỏ, xu hướng, CSV, phân quyền, audit', async () => {
  const t = await start();
  try {
    const mgr = await t.login('manager'), doc = await t.login('doctor'), rec = await t.login('receptionist');
    for (let i = 0; i < 4; i++) rx(t, visit(t, { doctor: doc.userId, gender: i < 3 ? 'male' : 'female', dob: '2000-01-01' }), 'J00', doc.userId);   // J00: 4 ca (3 nam, 1 nữ)
    for (let i = 0; i < 3; i++) rx(t, visit(t, { doctor: doc.userId, dob: '1950-01-01' }), 'I10', doc.userId);                                    // I10: 3 ca, đủ ngưỡng
    rx(t, visit(t, { doctor: doc.userId }), 'A09', doc.userId);                                                                                   // A09: 1 ca, ô nhỏ
    for (let i = 0; i < 5; i++) rx(t, visit(t, { doctor: doc.userId, status: 'cancelled' }), 'Z99', doc.userId);                                 // lượt hủy: không tính
    for (let i = 0; i < 3; i++) {   // chẩn đoán chính trong bệnh án (ưu tiên hơn đơn thuốc)
      const v = visit(t, { doctor: doc.userId }); rx(t, v, 'J00', doc.userId);
      t.db.run("INSERT INTO clinical_encounters(visit_id, patient_id, doctor_id, status, dx_primary_icd) VALUES (?,?,?,?,?)", v, t.db.get('SELECT patient_id FROM visits WHERE id = ?', v).patient_id, doc.userId, 'completed', 'E11');
    }
    for (let i = 0; i < 3; i++) rx(t, visit(t, { doctor: doc.userId, day: ymd(-10) }), 'J00', doc.userId);   // kỳ trước: 3 ca J00
    const qs = `from=${ymd(-6)}&to=${ymd(0)}`;
    const rep = (await mgr.get(`/api/adm/reports/diseases?${qs}`)).data;
    const by = Object.fromEntries(rep.top.map(x => [x.icd, x]));
    assert.equal(rep.top[0].icd, 'J00'); assert.equal(by.J00.count, 4);
    assert.equal(by.I10.count, 3); assert.equal(by.E11.count, 3);
    assert.equal(by.A09.count, '<3', 'ô nhỏ bị ẩn'); assert.equal(by.A09.by_gender, null);
    assert.equal(by.Z99, undefined, 'không tính lượt hủy');
    assert.equal(by.J00.by_gender.male, 3); assert.equal(by.J00.by_gender.female, '<3'); assert.equal(by.J00.by_age['18-39'], 4);
    assert.equal(by.I10.by_age['60+'], 3);
    assert.equal(by.J00.prev_count, 3); assert.equal(by.J00.trend, 'up'); assert.equal(by.J00.change_pct, 33.3);
    assert.ok(by.J00.by_region.length === 1 && by.J00.by_month.length >= 1);
    assert.ok(!JSON.stringify(rep).match(/Bệnh nhân|BNR/), 'không lộ tên/mã bệnh nhân');
    // CSV theo cột cấu hình
    t.db.run("INSERT INTO adm_config(key, value) VALUES ('report_icd_columns', 'icd,count')");
    const csv = await mgr.get(`/api/adm/reports/diseases?${qs}&format=csv`);
    assert.equal(csv.status, 200); assert.match(csv.data, /^\uFEFF?Mã ICD-10,Số ca/); assert.match(csv.data, /A09,<3/);
    assert.ok(t.db.get("SELECT 1 FROM audit_log WHERE action = 'export' AND entity = 'report_diseases'"));
    assert.ok(t.db.get("SELECT 1 FROM audit_log WHERE action = 'read' AND entity = 'report_diseases'"));
    assert.equal((await doc.get('/api/adm/reports/diseases')).status, 403);
    assert.equal((await rec.get('/api/adm/reports/diseases')).status, 403);
    assert.equal((await mgr.get('/api/adm/reports/diseases?from=2026-13-40&to=x')).status, 400);
  } finally { await t.stop(); }
});

test('hiệu suất bác sĩ: chỉ số, so sánh kỳ trước, bác sĩ chỉ thấy mình, vai trò khác 403', async () => {
  const t = await start();
  try {
    const mgr = await t.login('manager'), d1 = await t.login('doctor'), d2 = await t.login('doctor'), rec = await t.login('receptionist');
    t.db.run("INSERT INTO drugs(code, name, active_ingredient, unit, control_class) VALUES ('ABX1','Amox','amoxicillin','viên','antibiotic')");
    t.db.run("INSERT INTO drugs(code, name, active_ingredient, unit) VALUES ('PAR1','Para','paracetamol','viên')");
    const abx = t.db.get("SELECT id FROM drugs WHERE code = 'ABX1'").id, par = t.db.get("SELECT id FROM drugs WHERE code = 'PAR1'").id;
    t.db.run("INSERT INTO services(code, name, category, price) VALUES ('XN1','Công thức máu','lab',100000)");
    const sv = t.db.get("SELECT id FROM services WHERE code = 'XN1'").id;
    const pat = patient(t);
    const v1 = visit(t, { doctor: d1.userId, patient: pat, end: '08:30' }), v2 = visit(t, { doctor: d1.userId, end: '08:10' });
    const v3 = visit(t, { doctor: d1.userId, patient: pat, day: ymd(-3), type: 'new' });                       // cùng bệnh nhân + cùng bác sĩ trong 30 ngày: v1 là tái khám
    const v4 = visit(t, { doctor: d2.userId });
    const r1 = rx(t, v1, 'J00', d1.userId), r2 = rx(t, v2, 'J00', d1.userId);
    t.db.run('INSERT INTO prescription_items(prescription_id, drug_id, quantity) VALUES (?,?,1)', r1, abx);
    t.db.run('INSERT INTO prescription_items(prescription_id, drug_id, quantity) VALUES (?,?,1)', r2, par);
    t.db.run('INSERT INTO visit_services(visit_id, service_id, unit_price, status) VALUES (?,?,100000,?)', v1, sv, 'ordered');
    t.db.run('INSERT INTO visit_services(visit_id, service_id, unit_price, status) VALUES (?,?,100000,?)', v1, sv, 'cancelled');
    t.db.run("INSERT INTO crm_feedback(code, kind, patient_id, visit_id, nps) VALUES ('FB1','survey',?,?,9)", pat, v1);
    t.db.run("INSERT INTO crm_feedback(code, kind, patient_id, visit_id, nps) VALUES ('FB2','survey',?,?,7)", t.db.get('SELECT patient_id FROM visits WHERE id = ?', v2).patient_id, v2);
    const fr = t.db.run("INSERT INTO fin_receipts(code, visit_id, patient_id, cashier_id, subtotal, patient_gross, patient_due, created_at) VALUES ('PT-R1',?,?,1,500000,500000,500000,?)", v1, pat, `${ymd(0)}T09:00:00`).id;
    t.db.run("INSERT INTO fin_payments(voucher_no, receipt_id, kind, method, amount, created_at) VALUES ('V-R1',?,'pay','cash',500000,?)", fr, `${ymd(0)}T09:05:00`);
    t.db.run("INSERT INTO fin_payments(voucher_no, receipt_id, kind, method, amount, created_at) VALUES ('V-R2',?,'refund','cash',100000,?)", fr, `${ymd(0)}T09:10:00`);
    const qs = `from=${ymd(-6)}&to=${ymd(0)}&compare=1`;
    const all = (await mgr.get(`/api/adm/reports/doctors?${qs}`)).data;
    assert.equal(all.own_only, false); assert.ok(all.definitions.revisit_rate && all.definitions.antibiotic_rate);
    const a = all.rows.find(x => x.doctor_id === d1.userId), b = all.rows.find(x => x.doctor_id === d2.userId);
    assert.equal(a.visits, 3); assert.equal(b.visits, 1);
    assert.equal(a.revenue, 400000); assert.equal(all.available.revenue, true);
    assert.equal(a.avg_minutes, Math.round((30 + 10 + 20) / 3 * 10) / 10);
    assert.equal(a.revisit_rate, round1(1 / 3 * 100)); assert.equal(a.nps_avg, 8); assert.equal(a.antibiotic_rate, 50); assert.equal(a.lab_orders, 1);
    assert.ok(a.previous && a.delta, 'có so sánh kỳ trước');
    assert.equal(a.previous.visits, 0);
    // bác sĩ chỉ thấy dòng của mình
    const own = (await d1.get(`/api/adm/reports/doctors?${qs}`)).data;
    assert.equal(own.own_only, true); assert.deepEqual(own.rows.map(x => x.doctor_id), [d1.userId]);
    const own2 = (await d2.get('/api/adm/reports/doctors')).data;
    assert.deepEqual(own2.rows.map(x => x.doctor_id), [d2.userId]);
    assert.equal((await rec.get('/api/adm/reports/doctors')).status, 403);
    assert.ok(t.db.get("SELECT 1 FROM audit_log WHERE action = 'read' AND entity = 'report_doctors'"));
  } finally { await t.stop(); }
});
const round1 = (x) => Math.round(x * 10) / 10;

test('phạm vi khu vực: người KV1 không thấy KV2, thấy phần reports khi có liên kết đúng', async () => {
  const t = await start();
  try {
    region2(t);
    const m1 = await mk(t, ['manager'], 1), doc = await t.login('doctor');
    for (let i = 0; i < 3; i++) rx(t, visit(t, { doctor: doc.userId, branch: 1 }), 'J00', doc.userId);
    for (let i = 0; i < 4; i++) rx(t, visit(t, { doctor: doc.userId, branch: 2, patient: patient(t, { branch: 2 }) }), 'J00', doc.userId);
    const qs = `from=${ymd(-6)}&to=${ymd(0)}`;
    let d = (await m1.get(`/api/adm/reports/diseases?${qs}`)).data;
    assert.equal(d.top[0].count, 3, 'KV1 chỉ thấy 3 ca');
    assert.equal((await m1.get(`/api/adm/reports/diseases?${qs}&branch_id=2`)).status, 403);
    assert.equal((await m1.get(`/api/adm/reports/diseases?${qs}&region_id=2`)).status, 403);
    let c = (await m1.get(`/api/adm/reports/consolidated?${qs}`)).data;
    assert.deepEqual(c.branches.map(x => x.branch_id), [1]);
    assert.equal((await m1.get(`/api/adm/reports/doctors?${qs}`)).data.rows[0].visits, 3);
    link(t, 'patients');   // liên kết phần khác (không phải reports): vẫn không thấy
    assert.equal((await m1.get(`/api/adm/reports/diseases?${qs}`)).data.top[0].count, 3);
    t.db.run("UPDATE region_links SET scopes = 'patients,reports'");
    d = (await m1.get(`/api/adm/reports/diseases?${qs}`)).data;
    assert.equal(d.top[0].count, 7); assert.equal(d.top[0].by_region.length, 2);
    assert.equal((await m1.get(`/api/adm/reports/diseases?${qs}&region_id=2`)).data.top[0].count, 4);
    c = (await m1.get(`/api/adm/reports/consolidated?${qs}`)).data;
    assert.deepEqual(c.branches.map(x => x.branch_id), [1, 2]);
    assert.equal(c.totals.visits, 7); assert.equal(c.regions.length, 2);
    assert.equal(c.sources.transfers.note.includes('ph_transfers') || c.sources.transfers.available === false, true);
    assert.equal(c.branches.find(x => x.branch_id === 2).new_patients, 4);
    // chủ phòng khám thấy tất cả
    assert.equal((await t.admin.get(`/api/adm/reports/diseases?${qs}`)).data.top[0].count, 7);
  } finally { await t.stop(); }
});

test('báo cáo tùy biến và lịch gửi: mẫu chia sẻ, đúng giờ, phạm vi người nhận, không trùng', async () => {
  const t = await start();
  try {
    region2(t);
    const m1 = await mk(t, ['manager'], 1, 'm1@example.vn'), m2 = await mk(t, ['manager'], 2), m3 = await mk(t, ['manager'], 1), doc = await mk(t, ['doctor'], 1);
    const v1 = visit(t, { branch: 1, doctor: doc.userId }), v2 = visit(t, { branch: 2, doctor: doc.userId, patient: patient(t, { branch: 2 }) });
    const code = (id) => t.db.get('SELECT code FROM visits WHERE id = ?', id).code;
    // mẫu: tạo, kiểm tra hợp lệ, chia sẻ, chỉ người tạo sửa
    assert.equal((await t.admin.post('/api/adm/report-templates', { name: 'x', dataset: 'khong_co' })).status, 400);
    assert.equal((await t.admin.post('/api/adm/report-templates', { name: 'x', dataset: 'visits', columns: ['patient_name'] })).status, 400);
    assert.equal((await t.admin.post('/api/adm/report-templates', { name: 'x', dataset: 'visits', group_by: ['code'] })).status, 400);
    assert.equal((await doc.post('/api/adm/report-templates', { name: 'x', dataset: 'visits' })).status, 403, 'bác sĩ không dùng mẫu');
    const tpl = (await m1.post('/api/adm/report-templates', { name: 'Lượt khám theo trạng thái', dataset: 'visits', group_by: ['status'], filters: { period: 'last_7d' } })).data.id;
    const flat = (await m1.post('/api/adm/report-templates', { name: 'Danh sách lượt khám', dataset: 'visits', columns: ['date', 'code', 'branch'], filters: { period: 'last_7d' }, shared: 1 })).data.id;
    assert.equal((await m3.post(`/api/adm/report-templates/${tpl}/run`)).status, 404, 'mẫu riêng của người khác');
    assert.ok((await m3.get('/api/adm/report-templates')).data.some(x => x.id === flat), 'mẫu chia sẻ thấy được');
    assert.equal((await m3.put(`/api/adm/report-templates/${flat}`, { name: 'đổi' })).status, 403);
    assert.equal((await m1.put(`/api/adm/report-templates/${flat}`, { name: 'Danh sách (đã đổi tên)' })).status, 200);
    const grp = (await m1.post(`/api/adm/report-templates/${tpl}/run`)).data;
    assert.equal(grp.rows.length, 1); assert.equal(grp.rows[0].status, 'done'); assert.equal(grp.rows[0].n, 1, 'chỉ KV1: 1 lượt');
    const run3 = (await m3.post(`/api/adm/report-templates/${flat}/run`)).data;
    assert.deepEqual(run3.rows.map(x => x.code), [code(v1)]);
    const csv = await m3.post(`/api/adm/report-templates/${flat}/run?format=csv`);
    assert.match(csv.data, /Mã lượt khám/); assert.ok(csv.data.includes(code(v1)) && !csv.data.includes(code(v2)));
    assert.ok(t.db.get("SELECT 1 FROM audit_log WHERE action = 'export' AND entity = 'report_template'"));
    // lịch: kiểm tra đầu vào
    const bad = (b) => t.admin.post('/api/adm/report-schedules', { template_id: flat, frequency: 'daily', hour: 8, recipients: [m1.userId], format: 'csv', ...b });
    assert.equal((await bad({ hour: 25 })).status, 400); assert.equal((await bad({ frequency: 'weekly' })).status, 400);
    assert.equal((await bad({ recipients: [] })).status, 400); assert.equal((await bad({ format: 'xlsx' })).status, 400);
    assert.equal((await bad({ recipients: [99999] })).status, 400);
    const sid = (await bad({ recipients: [m1.userId, m2.userId, doc.userId], format: 'html' })).data.id;
    const wk = (await bad({ frequency: 'weekly', weekday: new Date().getDay(), recipients: [m1.userId] })).data.id;
    t.db.run("UPDATE adm_report_schedules SET created_at = '2000-01-01 00:00:00'");
    assert.equal((await m3.put(`/api/adm/report-schedules/${sid}`, { hour: 9 })).status, 403);
    assert.equal((await m1.post('/api/adm/report-schedules/run-due', { now: `${ymd(0)}T08:30` })).status, 403, 'now chỉ cho chủ');
    const runAt = (now) => t.admin.post('/api/adm/report-schedules/run-due', { now });
    assert.equal((await runAt(`${ymd(0)}T07:00`)).data.due, 0, 'chưa đến giờ');
    assert.equal((await runAt('bad')).status, 400);
    const r1 = (await runAt(`${ymd(0)}T08:30`)).data;
    assert.equal(r1.due, 2, 'lịch ngày và lịch tuần đến hạn');
    const out = t.db.all('SELECT * FROM adm_report_outbox ORDER BY id');
    const toM1 = out.filter(o => o.to_user_id === m1.userId), toM2 = out.find(o => o.to_user_id === m2.userId);
    assert.equal(toM1.length, 2); assert.equal(toM1[0].to_email, 'm1@example.vn'); assert.equal(toM1[0].status, 'queued'); assert.equal(toM2.status, 'no_address');
    assert.ok(toM1[0].body.includes(code(v1)) && !toM1[0].body.includes(code(v2)), 'người nhận KV1 chỉ thấy KV1');
    assert.ok(toM2.body.includes(code(v2)) && !toM2.body.includes(code(v1)), 'người nhận KV2 chỉ thấy KV2');
    assert.match(toM2.body, /<table>/);
    const skipped = t.db.get("SELECT * FROM adm_report_runs WHERE schedule_id = ? AND recipient_id = ?", sid, doc.userId);
    assert.equal(skipped.status, 'skipped'); assert.ok(skipped.reason);
    assert.equal(t.db.get('SELECT COUNT(*) n FROM adm_report_outbox').n, 3, 'doctor bị bỏ qua nên không có thư');
    assert.equal((await runAt(`${ymd(0)}T09:15`)).data.due, 0, 'không gửi trùng cùng kỳ');
    assert.equal((await runAt(`${ymd(1)}T08:10`)).data.due, 1, 'ngày kế: lịch ngày chạy lại, lịch tuần chưa');
    assert.equal(t.db.get('SELECT COUNT(*) n FROM adm_report_outbox').n, 5);
    assert.equal((await t.admin.get(`/api/adm/report-schedules/${sid}/runs`)).data.length, 6);
    // ngừng lịch
    assert.equal((await t.admin.del(`/api/adm/report-schedules/${sid}`)).status, 200); assert.equal((await t.admin.del(`/api/adm/report-schedules/${wk}`)).status, 200);
    assert.equal((await runAt(`${ymd(2)}T08:10`)).data.due, 0);
    assert.equal((await t.admin.get('/api/adm/report-schedules')).status, 200);
  } finally { await t.stop(); }
});

test('giám sát an ninh: quét >50 hồ sơ/10 phút, xuất lớn, đăng nhập sai, IP lạ; phạm vi khu vực; báo cáo 2FA', async () => {
  const t = await start();
  try {
    region2(t);
    const a1 = await mk(t, ['admin'], 1), a2 = await mk(t, ['admin'], 2), n1 = await mk(t, ['nurse'], 1), n2 = await mk(t, ['nurse'], 2), n3 = await mk(t, ['nurse'], 1), ex = await mk(t, ['nurse'], 1), mgr = await t.login('manager');
    const au = (min, uid, ip, action, entity, id, detail) => t.db.run('INSERT INTO audit_log(at, user_id, username, ip, action, entity, entity_id, detail) VALUES (?,?,?,?,?,?,?,?)', utc(min), uid, 'u' + uid, ip, action, entity, id == null ? null : String(id), detail ?? null);
    for (let i = 0; i < 51; i++) au(8 - i * 0.1, n1.userId, '10.0.0.1', 'view', 'patient_record', 1000 + i);   // 51 hồ sơ khác nhau trong ~5 phút
    for (let i = 0; i < 51; i++) au(8 - i * 0.1, n2.userId, '10.0.0.2', 'read', 'patient', 2000 + i);
    for (let i = 0; i < 50; i++) au(8 - i * 0.1, n3.userId, '10.0.0.3', 'view', 'patient_record', 3000 + i);   // đúng 50: chưa vượt ngưỡng
    for (let i = 0; i < 60; i++) au(600 - i * 5, n3.userId, '10.0.0.3', 'view', 'patient_record', 4000 + i);    // rải rộng: không phải cụm 10 phút
    au(3, ex.userId, '10.0.0.4', 'export', 'patient', 7, JSON.stringify({ rows: 1500 }));
    for (let i = 0; i < 6; i++) au(30 - i, n3.userId, '10.0.0.3', 'export', 'catalog', 'x', JSON.stringify({ rows: 5 }));
    for (let i = 0; i < 5; i++) au(20 - i, null, '203.0.113.9', 'login_failed', 'user', n1.userId);
    au(90, 1, '127.0.0.1', 'login', 'user', 1);     // lịch sử: chủ từng đăng nhập từ 127.0.0.1
    au(2, 1, '198.51.100.7', 'login', 'user', 1);   // chủ đăng nhập từ IP lạ
    assert.equal((await mgr.post('/api/adm/security/scan')).status, 403);
    assert.equal((await mgr.get('/api/adm/security/events')).status, 403);
    const sc = (await t.admin.post('/api/adm/security/scan')).data;
    const kinds = (await t.admin.get('/api/adm/security/events')).data.items;
    const has = (k, uid) => kinds.some(e => e.kind === k && (uid == null || e.user_id === uid));
    assert.ok(has('bulk_read', n1.userId) && has('bulk_read', n2.userId), 'đọc 51 hồ sơ sinh sự kiện');
    assert.ok(!has('bulk_read', n3.userId), '50 hồ sơ hoặc rải rộng thì không');
    assert.ok(has('bulk_export', ex.userId), 'xuất 1500 dòng'); assert.ok(has('bulk_export', n3.userId), '6 lần xuất trong 10 phút');
    assert.ok(kinds.some(e => e.kind === 'login_failed' && e.ip === '203.0.113.9'), 'sai mật khẩu 5 lần/IP');
    assert.ok(kinds.some(e => e.kind === 'login_failed' && e.user_id === n1.userId), 'sai mật khẩu 5 lần/tài khoản');
    assert.ok(kinds.some(e => e.kind === 'admin_new_ip' && e.ip === '198.51.100.7'));
    assert.ok(sc.created >= 7);
    const alerts = (await t.admin.get('/api/adm/alerts?open=1')).data;
    assert.ok(alerts.some(a => a.kind === 'security_bulk_read') && alerts.some(a => a.kind === 'security_login_failed'));
    assert.equal((await t.admin.post('/api/adm/security/scan')).data.created, 0, 'không sinh trùng');
    assert.equal(t.db.get("SELECT COUNT(*) n FROM adm_alerts WHERE kind = 'security_bulk_read'").n, 2);
    // phạm vi: quản trị KV1 thấy sự kiện của người KV1, không thấy KV2 và sự kiện theo IP
    const ev1 = (await a1.get('/api/adm/security/events')).data.items, ev2 = (await a2.get('/api/adm/security/events')).data.items;
    assert.ok(ev1.some(e => e.user_id === n1.userId) && !ev1.some(e => e.user_id === n2.userId) && !ev1.some(e => e.user_id == null));
    assert.deepEqual([...new Set(ev2.map(e => e.user_id))], [n2.userId]);
    const e2 = ev2[0], e1 = ev1.find(e => e.kind === 'bulk_read');
    assert.equal((await a1.post(`/api/adm/security/events/${e2.id}/resolve`, { note: 'ok' })).status, 403);
    assert.equal((await a2.post(`/api/adm/security/events/${e2.id}/resolve`, {})).status, 400);
    assert.equal((await a2.post(`/api/adm/security/events/${e2.id}/resolve`, { note: 'Đã hỏi nhân viên, có lý do công việc' })).status, 200);
    assert.equal((await a2.post(`/api/adm/security/events/${e2.id}/resolve`, { note: 'lần 2' })).status, 409);
    assert.equal((await t.admin.get('/api/adm/security/events?status=resolved')).data.items.length, 1);
    assert.equal((await a1.post(`/api/adm/security/events/${e1.id}/resolve`, { note: 'đã xử lý' })).status, 200);
    // báo cáo 2FA
    t.db.run('UPDATE users SET totp_enabled = 1 WHERE id = ?', a1.userId);
    const all = (await t.admin.get('/api/adm/security/2fa-report')).data;
    assert.ok(all.without_2fa.some(u => u.username === 'admin' && u.required));
    assert.ok(!all.without_2fa.some(u => u.id === a1.userId));
    const nurse = all.without_2fa.find(u => u.id === n1.userId); assert.equal(nurse.required, false);
    const doc = await mk(t, ['doctor'], 1);
    const all2 = (await t.admin.get('/api/adm/security/2fa-report')).data;
    assert.equal(all2.without_2fa.find(u => u.id === doc.userId).required, true, 'bác sĩ kê đơn bắt buộc theo QL-21');
    assert.equal(all2.required_without_2fa, all2.without_2fa.filter(u => u.required).length);
    const reg = (await a2.get('/api/adm/security/2fa-report')).data;
    assert.ok(reg.without_2fa.length >= 2 && reg.without_2fa.every(u => u.branch_id === 2), 'quản trị KV2 chỉ thấy tài khoản KV2');
    assert.equal((await mgr.get('/api/adm/security/2fa-report')).status, 403);
  } finally { await t.stop(); }
});
