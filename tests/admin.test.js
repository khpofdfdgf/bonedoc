const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { start } = require('./helper');
process.env.CLINIC_BACKUP_KEY = 'b'.repeat(64);   // khóa sao lưu riêng cho test (khác CLINIC_KEY)

const today = () => new Date().toLocaleDateString('sv-SE');
const vid = (c, id) => c.post(`/api/adm/privacy/requests/${id}/verify-identity`, { method: 'Xuất trình CCCD trực tiếp' });
function seedPatient(t, over = {}) {
  const n = Math.floor(Math.random() * 1e9);
  return t.db.run('INSERT INTO patients(code, full_name, phone, email, marketing_consent, dob, national_id_enc) VALUES (?,?,?,?,?,?,?)',
    'BN' + n, over.name || 'Nguyễn Văn A', over.phone || '09' + String(n).padStart(8, '0').slice(0, 8), over.email ?? null,
    over.mk ?? 0, over.dob || '1990-05-05', t.app ? require('../core/crypto').encrypt('012345678901') : null).id;
}
function seedVisit(t, pid, doctorId, over = {}) {
  return t.db.run("INSERT INTO visits(code, patient_id, doctor_id, status, registered_at, started_at, finished_at) VALUES (?,?,?,?,?,?,?)",
    'V' + Math.random(), pid, doctorId, over.status || 'done', over.at || today() + ' 08:00:00', today() + 'T08:00', today() + 'T08:20').id;
}
function seedRx(t, vid, pid, doc, icd) {
  return t.db.run("INSERT INTO prescriptions(code, visit_id, patient_id, doctor_id, diagnosis_icd, diagnosis_text) VALUES (?,?,?,?,?,?)", 'RX' + Math.random(), vid, pid, doc, icd, 'Dx ' + icd).id;
}

test('admin: phân quyền các API', async () => {
  const t = await start();
  try {
    const doc = await t.login('doctor'), rec = await t.login('receptionist'), mgr = await t.login('manager');
    for (const u of ['/api/adm/dashboard', '/api/adm/privacy/breaches', '/api/adm/privacy/retention']) {
      assert.equal((await doc.get(u)).status, 403, u);
      assert.equal((await mgr.get(u)).status, 200, u);
    }
    assert.equal((await rec.get('/api/adm/dashboard')).status, 403);
    assert.equal((await mgr.get('/api/adm/backups')).status, 403);
    assert.equal((await mgr.post('/api/adm/backups')).status, 403);
    assert.equal((await mgr.get('/api/adm/users')).status, 403);
    assert.equal((await mgr.put('/api/adm/config', { clinic_name: 'x' })).status, 403);
    assert.equal((await mgr.post('/api/adm/branches', { code: 'CN9', name: 'x' })).status, 403);
    assert.equal((await rec.post('/api/adm/privacy/requests/1/process', {})).status, 403);
  } finally { await t.stop(); }
});

test('admin: dashboard, bệnh phổ biến, hiệu suất bác sĩ, doanh thu fin_*', async () => {
  const t = await start();
  try {
    const doc = await t.login('doctor'), mgr = await t.login('manager');
    const p = seedPatient(t);
    for (const icd of ['J00', 'J00', 'I10']) { const v = seedVisit(t, p, doc.userId); seedRx(t, v, p, doc.userId, icd); }
    let d = (await mgr.get('/api/adm/dashboard')).data;
    assert.equal(d.visits_today, 3);
    assert.equal(d.common_diseases[0].icd, 'J00'); assert.equal(d.common_diseases[0].n, 2);
    assert.equal(d.doctor_performance[0].visits, 3); assert.equal(d.doctor_performance[0].avg_minutes, 20);
    if (!t.db.get("SELECT 1 FROM sqlite_master WHERE name = 'fin_invoices'")) {   // module tài chính chưa nạp: tự dựng bảng giả lập
      t.db.exec('CREATE TABLE fin_invoices(id INTEGER PRIMARY KEY, total INTEGER, status TEXT, paid_at TEXT)');
      t.db.run('INSERT INTO fin_invoices(total, status, paid_at) VALUES (?,?,?)', 500000, 'paid', today() + 'T09:00');
      t.db.run('INSERT INTO fin_invoices(total, status, paid_at) VALUES (?,?,?)', 900000, 'cancelled', today() + 'T09:00');
      d = (await mgr.get('/api/adm/dashboard')).data;
      assert.equal(d.revenue_today.available, true); assert.equal(d.revenue_today.amount, 500000);
    } else assert.equal(typeof (await mgr.get('/api/adm/dashboard')).data.revenue_today.available, 'boolean');
  } finally { await t.stop(); }
});

test('admin: người dùng, chi nhánh, cấu hình, có audit', async () => {
  const t = await start();
  try {
    const nurse = await t.login('nurse');
    const list = (await t.admin.get('/api/adm/users')).data;
    assert.ok(list.find(u => u.id === nurse.userId));
    assert.equal((await t.admin.post(`/api/adm/users/${nurse.userId}/status`, { active: false })).status, 200);
    assert.equal((await nurse.get('/api/me')).status, 401, 'khóa tài khoản hủy phiên');
    assert.equal((await t.admin.post('/api/adm/users/1/status', { active: false })).status, 400, 'không tự khóa');
    assert.equal(t.db.get('SELECT COUNT(*) n FROM users WHERE id = ?', nurse.userId).n, 1, 'không xóa vật lý');

    assert.equal((await t.admin.post('/api/adm/branches', { code: 'CN02', name: 'Chi nhánh 2', tax_code: '12ab' })).status, 400);
    const b = await t.admin.post('/api/adm/branches', { code: 'CN02', name: 'Chi nhánh 2', license_no: '123/GP-SYT', tax_code: '0312345678' });
    assert.equal(b.status, 200);
    assert.equal((await t.admin.put(`/api/adm/branches/${b.data.id}`, { tax_code: '0312345678-001' })).status, 200);
    assert.equal((await t.admin.post('/api/adm/branches', { code: 'CN02', name: 'trùng' })).status, 409);
    assert.equal((await t.admin.put('/api/adm/config', { bogus: 1 })).status, 400);
    assert.equal((await t.admin.put('/api/adm/config', { clinic_name: 'PK An Tâm' })).status, 200);
    assert.equal((await t.admin.get('/api/adm/config')).data.values.clinic_name, 'PK An Tâm');
    const au = (await t.admin.get('/api/audit?entity=config')).data;
    assert.ok(au.length >= 1 && /PK An/.test(au[0].detail));
    assert.ok((await t.admin.get('/api/audit?entity=branch')).data.length >= 2);
  } finally { await t.stop(); }
});

test('admin: yêu cầu chủ thể dữ liệu - hạn, rút đồng ý, chỉnh sửa, xóa vs lưu trữ, xuất JSON', async () => {
  const t = await start();
  try {
    const rec = await t.login('receptionist'), doc = await t.login('doctor');
    const p = seedPatient(t, { mk: 1, phone: '0901112223' });
    const v = seedVisit(t, p, doc.userId); seedRx(t, v, p, doc.userId, 'J00');

    // hạn xử lý
    const c = await rec.post('/api/adm/privacy/requests', { patient_id: p, type: 'withdraw_consent' });
    assert.equal(c.status, 200);
    const hours = (new Date(c.data.due_at) - Date.now()) / 3600e3;
    assert.ok(hours > 71 && hours <= 72);
    assert.equal((await t.admin.post(`/api/adm/privacy/requests/${c.data.id}/process`, {})).status, 409, 'chưa xác minh danh tính');
    assert.equal((await rec.post(`/api/adm/privacy/requests/${c.data.id}/verify-identity`, {})).status, 400, 'cần nêu cách xác minh');
    assert.equal((await rec.post(`/api/adm/privacy/requests/${c.data.id}/verify-identity`, { method: 'Xuất trình CCCD' })).status, 200);
    assert.equal((await rec.post('/api/adm/privacy/requests', { patient_id: p, type: 'xyz' })).status, 400);
    assert.equal((await rec.post('/api/adm/privacy/requests', { patient_id: p, type: 'rectify', changes: { allergy: 'x' } })).status, 400, 'không sửa dữ liệu chuyên môn');

    // rút đồng ý áp dụng ngay
    assert.equal((await t.admin.post(`/api/adm/privacy/requests/${c.data.id}/process`, {})).data.status, 'done');
    assert.equal(t.db.get('SELECT marketing_consent m FROM patients WHERE id = ?', p).m, 0);
    assert.equal((await t.admin.post(`/api/adm/privacy/requests/${c.data.id}/process`, {})).status, 409);

    // chỉnh sửa
    const rq = await rec.post('/api/adm/privacy/requests', { patient_id: p, type: 'rectify', changes: { phone: '0988777666' } });
    await vid(rec, rq.data.id);
    await t.admin.post(`/api/adm/privacy/requests/${rq.data.id}/process`, {});
    assert.equal(t.db.get('SELECT phone FROM patients WHERE id = ?', p).phone, '0988777666');
    assert.ok(t.db.get("SELECT 1 FROM audit_log WHERE entity = 'patient' AND action = 'update' AND detail LIKE '%0901112223%'"));

    // xóa: bệnh án trong thời hạn lưu trữ bị từ chối có căn cứ
    const del = await rec.post('/api/adm/privacy/requests', { patient_id: p, type: 'delete' });
    await vid(rec, del.data.id);
    const res = (await t.admin.post(`/api/adm/privacy/requests/${del.data.id}/process`, {})).data;
    assert.equal(res.status, 'partial'); assert.match(res.legal_basis, /46\/2018/);
    assert.equal(t.db.get('SELECT deleted_at d FROM patients WHERE id = ?', p).d, null);
    // không có bệnh án: xóa mềm
    const p2 = seedPatient(t);
    const d2 = await rec.post('/api/adm/privacy/requests', { patient_id: p2, type: 'delete' });
    await vid(rec, d2.data.id);
    assert.equal((await t.admin.post(`/api/adm/privacy/requests/${d2.data.id}/process`, {})).data.status, 'done');
    assert.ok(t.db.get('SELECT deleted_at d FROM patients WHERE id = ?', p2).d);

    // quá hạn
    t.db.run("UPDATE adm_dsr_requests SET due_at = '2000-01-01T00:00:00.000Z' WHERE id = ?", (await rec.post('/api/adm/privacy/requests', { patient_id: p, type: 'view' })).data.id);
    assert.ok((await t.admin.get('/api/adm/privacy/requests?status=new')).data.some(x => x.overdue));

    // xuất JSON
    const ex = await rec.post('/api/adm/privacy/requests', { patient_id: p, type: 'export' });
    assert.equal((await t.admin.get(`/api/adm/privacy/requests/${ex.data.id}/export`)).status, 409, 'chưa xác minh danh tính');
    await vid(rec, ex.data.id);
    const out = await t.admin.get(`/api/adm/privacy/requests/${ex.data.id}/export?reason=Chu%20the%20yeu%20cau%20ban%20sao`);
    assert.equal((await t.admin.get(`/api/adm/privacy/requests/${ex.data.id}/export?reason=ngan`)).status, 400);
    const masked = (r) => (typeof r.data === 'string' ? JSON.parse(r.data) : r.data);
    const mk = masked(await t.admin.get(`/api/adm/privacy/requests/${ex.data.id}/export`));
    assert.equal(mk.patient.national_id, '********8901', 'mặc định che CCCD'); assert.equal(mk.patient.national_id_masked, true);
    const json = typeof out.data === 'string' ? JSON.parse(out.data) : out.data;
    assert.equal(json.patient.national_id, '012345678901'); assert.equal(json.visits.length, 1); assert.equal(json.prescriptions.length, 1);
    assert.equal(json.patient.national_id_hash, undefined);
    assert.ok(json.other && 'fin_receipts' in json.other && 'appointments' in json.other, 'xuất đủ các bảng tài chính/lịch hẹn/lâm sàng');
    assert.ok(t.db.get("SELECT 1 FROM audit_log WHERE action = 'export' AND entity = 'patient' AND detail LIKE '%national_id_unmasked%'"));
    assert.equal((await t.admin.get(`/api/adm/privacy/requests/${c.data.id}/export`)).status, 409);
    assert.ok(t.db.get("SELECT 1 FROM audit_log WHERE action = 'export' AND entity = 'patient'"));
  } finally { await t.stop(); }
});

test('admin: sự cố vi phạm dữ liệu (hạn thông báo) và hồ sơ quá hạn lưu trữ', async () => {
  const t = await start();
  try {
    const hours = t.app && require('../core/legal').get().data_protection.breach_notify_hours;
    const b = await t.admin.post('/api/adm/privacy/breaches', { description: 'Mất laptop', affected_count: 10, severity: 'high' });
    assert.equal(b.data.hours, hours);
    const due = (new Date(b.data.notify_due_at) - Date.now()) / 3600e3;
    assert.ok(Math.abs(due - hours) < 0.1);
    assert.equal((await t.admin.post('/api/adm/privacy/breaches', {})).status, 400);
    assert.equal((await t.admin.put(`/api/adm/privacy/breaches/${b.data.id}`, { status: 'notified' })).status, 400, 'cần ghi thời điểm báo cáo');
    t.db.run("UPDATE adm_breaches SET detected_at = '2020-01-01T00:00:00.000Z', notify_due_at = '2020-01-04T00:00:00.000Z' WHERE id = ?", b.data.id);
    assert.equal((await t.admin.get('/api/adm/privacy/breaches')).data[0].overdue, true);
    assert.equal((await t.admin.put(`/api/adm/privacy/breaches/${b.data.id}`, { notified_authority_at: '2020-01-02T00:00:00Z', status: 'notified' })).status, 200);
    assert.equal((await t.admin.get('/api/adm/privacy/breaches')).data[0].overdue, false);

    const doc = await t.login('doctor');
    const old = seedPatient(t, { name: 'Cũ' }), fresh = seedPatient(t, { name: 'Mới' });
    seedVisit(t, old, doc.userId, { at: '2005-01-01 08:00:00' }); seedVisit(t, fresh, doc.userId);
    const rep = (await t.admin.get('/api/adm/privacy/retention')).data;
    assert.deepEqual(rep.medical_records.map(x => x.id), [old]);
    assert.equal(t.db.get('SELECT deleted_at d FROM patients WHERE id = ?', old).d, null, 'chỉ báo, không tự xóa');
  } finally { await t.stop(); }
});

const BKEY = 'b'.repeat(64);
test('admin C-6: sao lưu mã hóa AES-256-GCM, lưu SHA-256, xóa tệp tạm, từ chối khi thiếu khóa', async () => {
  const t = await start();
  const saved = process.env.CLINIC_BACKUP_KEY;
  try {
    const dbFile = t.db.all('PRAGMA database_list').find(x => x.name === 'main').file, dir = path.join(path.dirname(dbFile), 'backups');
    // thiếu khóa: từ chối, không tạo tệp nào
    delete process.env.CLINIC_BACKUP_KEY;
    const no = await t.admin.post('/api/adm/backups');
    assert.equal(no.status, 409); assert.match(no.data.error || JSON.stringify(no.data), /CLINIC_BACKUP_KEY/);
    assert.ok(!fs.existsSync(dir) || fs.readdirSync(dir).length === 0, 'không tạo bản sao thô');
    process.env.CLINIC_BACKUP_KEY = 'zz';
    assert.equal((await t.admin.post('/api/adm/backups')).status, 409, 'khóa sai định dạng');
    process.env.CLINIC_BACKUP_KEY = process.env.CLINIC_KEY;
    assert.equal((await t.admin.post('/api/adm/backups')).status, 409, 'phải khác khóa dữ liệu');

    process.env.CLINIC_BACKUP_KEY = BKEY;
    const b = await t.admin.post('/api/adm/backups', { filename: '../../evil.db' });
    assert.equal(b.status, 200);
    assert.match(b.data.filename, /^backup-\d{8}-\d{6}-[0-9a-f]{6}\.enc$/);
    assert.equal(b.data.encrypted, true); assert.doesNotMatch(b.data.note, /trường nhạy cảm đã mã hóa/);
    const full = path.join(dir, b.data.filename);
    const raw = fs.readFileSync(full);
    assert.equal(b.data.sha256, require('node:crypto').createHash('sha256').update(raw).digest('hex'));
    assert.notEqual(raw.subarray(0, 15).toString('latin1'), 'SQLite format 3', 'tệp không phải SQLite thô');
    assert.deepEqual(fs.readdirSync(dir).filter(n => !n.endsWith('.enc')), [], 'không còn tệp tạm không mã hóa');
    assert.ok(!fs.existsSync(path.join(path.dirname(dbFile), '..', 'evil.db')));
    assert.equal(t.db.get('SELECT sha256 FROM adm_backups WHERE filename = ?', b.data.filename).sha256, b.data.sha256);
    const l = (await t.admin.get('/api/adm/backups')).data;
    assert.equal(l[0].filename, b.data.filename); assert.equal(l[0].encrypted, true);
    assert.ok(t.db.get("SELECT 1 FROM audit_log WHERE action = 'backup'"));

    // thử khôi phục trong bộ nhớ
    const v = (await t.admin.post(`/api/adm/backups/${l[0].id}/verify`)).data;
    assert.equal(v.ok, true);
    // khôi phục bằng script
    const { execFileSync, spawnSync } = require('node:child_process');
    const script = path.join(__dirname, '..', 'scripts', 'restore-backup.js'), out = path.join(dir, 'restored.db');
    const env = { ...process.env, CLINIC_BACKUP_KEY: BKEY };
    execFileSync(process.execPath, [script, full, out, '--sha256', b.data.sha256], { env });
    const { DatabaseSync } = require('node:sqlite');
    const copy = new DatabaseSync(out, { readOnly: true });
    assert.ok(copy.prepare('SELECT COUNT(*) n FROM users').get().n >= 1); copy.close();
    // sai khóa, sai mã băm, ghi đè: từ chối
    assert.notEqual(spawnSync(process.execPath, [script, full, out + '2'], { env: { ...env, CLINIC_BACKUP_KEY: 'c'.repeat(64) } }).status, 0);
    assert.notEqual(spawnSync(process.execPath, [script, full, out + '3', '--sha256', 'f'.repeat(64)], { env }).status, 0);
    assert.notEqual(spawnSync(process.execPath, [script, full, out], { env }).status, 0, 'không ghi đè');
    assert.ok(!fs.existsSync(out + '2') && !fs.existsSync(out + '3'));
    // tệp bị sửa: verify báo lỗi
    const bad = Buffer.from(raw); bad[bad.length - 1] ^= 1; fs.writeFileSync(full, bad);
    const v2 = (await t.admin.post(`/api/adm/backups/${l[0].id}/verify`)).data;
    assert.equal(v2.ok, false); assert.equal(v2.sha256_ok, false);
    assert.equal((await t.client().post('/api/adm/backups')).status, 401);
  } finally { if (saved === undefined) delete process.env.CLINIC_BACKUP_KEY; else process.env.CLINIC_BACKUP_KEY = saved; await t.stop(); }
});



test('admin T-9: tách người tạo/người xử lý, ẩn danh khi xóa, xuất đủ dữ liệu tài chính/lịch hẹn', async () => {
  const t = await start();
  try {
    const rec = await t.login('receptionist'), mgr = await t.login('manager');
    const p = seedPatient(t, { name: 'Trần Thị B', phone: '0933444555', email: 'b@x.vn' });
    t.db.run("UPDATE patients SET address = '1 Lê Lợi', allergy = 'penicillin', insurance_no = 'DN123' WHERE id = ?", p);
    const v = t.db.run("INSERT INTO visits(code, patient_id, status, registered_at) VALUES (?,?,?,?)", 'VX' + p, p, 'done', '2005-01-01 08:00:00').id;
    t.db.run("INSERT INTO fin_receipts(code, visit_id, patient_id, cashier_id, subtotal, patient_gross, patient_due, created_at) VALUES ('PTX', ?, ?, 1, 100, 100, 100, '2005-01-01T08:00')", v, p);
    // người tạo không được tự xử lý
    const d = await mgr.post('/api/adm/privacy/requests', { patient_id: p, type: 'export' });
    await vid(mgr, d.data.id);
    assert.equal((await mgr.post(`/api/adm/privacy/requests/${d.data.id}/process`, {})).status, 403);
    const ok = await t.admin.post(`/api/adm/privacy/requests/${d.data.id}/process`, {});
    assert.equal(ok.status, 200);
    assert.ok(t.db.get('SELECT identity_verified_by, identity_method FROM adm_dsr_requests WHERE id = ? AND identity_verified_by IS NOT NULL', d.data.id));
    const ex = await t.admin.get(`/api/adm/privacy/requests/${d.data.id}/export`);
    const json = typeof ex.data === 'string' ? JSON.parse(ex.data) : ex.data;
    assert.equal(json.other.fin_receipts.length, 1, 'có phiếu thu');
    // xóa khi hết hạn lưu trữ: ẩn danh dữ liệu cá nhân, giữ dòng
    const del = await rec.post('/api/adm/privacy/requests', { patient_id: p, type: 'delete' });
    assert.equal((await t.admin.post(`/api/adm/privacy/requests/${del.data.id}/process`, {})).status, 409, 'cần xác minh danh tính');
    await vid(rec, del.data.id);
    const res = (await t.admin.post(`/api/adm/privacy/requests/${del.data.id}/process`, {})).data;
    assert.equal(res.status, 'done');
    const row = t.db.get('SELECT * FROM patients WHERE id = ?', p);
    assert.ok(row.deleted_at); assert.equal(row.phone, null); assert.equal(row.email, null); assert.equal(row.address, null);
    assert.equal(row.allergy, null); assert.equal(row.national_id_enc, null); assert.equal(row.insurance_no, null); assert.notEqual(row.full_name, 'Trần Thị B');
    // từ chối không cần xác minh danh tính nhưng phải có lý do
    const rj = await rec.post('/api/adm/privacy/requests', { patient_id: seedPatient(t), type: 'view' });
    assert.equal((await t.admin.post(`/api/adm/privacy/requests/${rj.data.id}/process`, { action: 'reject' })).status, 400);
    assert.equal((await t.admin.post(`/api/adm/privacy/requests/${rj.data.id}/process`, { action: 'reject', note: 'Không xác minh được' })).data.status, 'rejected');
  } finally { await t.stop(); }
});

test('admin T-10: người phụ trách BVDLCN, DPIA, chuyển dữ liệu ra nước ngoài, mẫu báo cáo vi phạm', async () => {
  const t = await start();
  try {
    const rec = await t.login('receptionist'), mgr = await t.login('manager');
    assert.equal((await rec.get('/api/adm/privacy/dpia')).status, 403);
    assert.equal((await mgr.put('/api/adm/privacy/dpo', { full_name: 'X', email: 'x@y.vn' })).status, 403, 'chỉ admin chỉ định');
    // DPIA: không hoàn tất khi thiếu rủi ro/biện pháp hoặc chưa có người phụ trách
    const dp = await mgr.post('/api/adm/privacy/dpia', { title: 'Hồ sơ bệnh án điện tử' });
    assert.equal(dp.status, 200);
    assert.equal((await mgr.put(`/api/adm/privacy/dpia/${dp.data.id}`, { status: 'completed' })).status, 400);
    await mgr.put(`/api/adm/privacy/dpia/${dp.data.id}`, { risks: 'Lộ dữ liệu', measures: 'Mã hóa, phân quyền' });
    assert.equal((await mgr.put(`/api/adm/privacy/dpia/${dp.data.id}`, { status: 'completed' })).status, 409, 'chưa có người phụ trách');
    assert.equal((await t.admin.put('/api/adm/privacy/dpo', { full_name: 'Lê Văn C' })).status, 400, 'cần liên hệ');
    assert.equal((await t.admin.put('/api/adm/privacy/dpo', { full_name: 'Lê Văn C', title: 'Trưởng phòng CNTT', email: 'dpo@pk.vn' })).status, 200);
    assert.equal((await mgr.get('/api/adm/privacy/dpo')).data.current.full_name, 'Lê Văn C');
    assert.equal((await mgr.put(`/api/adm/privacy/dpia/${dp.data.id}`, { status: 'completed' })).status, 200);
    const list = (await mgr.get('/api/adm/privacy/dpia')).data;
    assert.equal(list[0].status, 'completed'); assert.ok(list[0].next_review_at > new Date().toISOString()); assert.equal(list[0].review_overdue, false);
    t.db.run("UPDATE adm_dpia SET next_review_at = '2000-01-01T00:00:00.000Z'");
    assert.equal((await mgr.get('/api/adm/privacy/dpia')).data[0].review_overdue, true);

    // chuyển dữ liệu ra nước ngoài: cảnh báo, chỉ duyệt khi đủ điều kiện
    assert.equal((await mgr.post('/api/adm/privacy/transfers', { destination: 'Cloud X', country: 'SG', storage_type: 'x' })).status, 400);
    const tr = (await mgr.post('/api/adm/privacy/transfers', { destination: 'Cloud X', provider: 'X Inc', country: 'SG', storage_type: 'cloud', encrypted_at_rest: true })).data;
    assert.equal(tr.abroad, 1); assert.ok(tr.warnings.length >= 2);
    assert.equal((await mgr.post(`/api/adm/privacy/transfers/${tr.id}/decision`, { decision: 'approved', note: 'ok' })).status, 403);
    assert.equal((await t.admin.post(`/api/adm/privacy/transfers/${tr.id}/decision`, { decision: 'approved', note: 'ok' })).status, 409);
    const tr2 = (await mgr.post('/api/adm/privacy/transfers', { destination: 'Cloud X', country: 'SG', storage_type: 'cloud', encrypted_at_rest: true, encrypted_in_transit: true, dpia_id: dp.data.id })).data;
    t.db.run("UPDATE adm_dpia SET status = 'completed'");
    assert.equal((await t.admin.post(`/api/adm/privacy/transfers/${tr2.id}/decision`, { decision: 'approved' })).status, 400, 'cần ghi chú');
    assert.equal((await t.admin.post(`/api/adm/privacy/transfers/${tr2.id}/decision`, { decision: 'approved', note: 'Đã có DPIA' })).status, 200);
    assert.equal((await mgr.post('/api/adm/privacy/transfers', { destination: 'NAS', country: 'Việt Nam', storage_type: 'backup' })).data.abroad, 0);
    assert.ok(t.db.get("SELECT 1 FROM audit_log WHERE entity = 'data_transfer' AND action = 'decide'"));

    // mẫu báo cáo vi phạm
    const b = await mgr.post('/api/adm/privacy/breaches', { description: 'Mất laptop lễ tân', affected_count: 42, data_types: 'Họ tên, SĐT', severity: 'high' });
    const rep = await mgr.get(`/api/adm/privacy/breaches/${b.data.id}/report`);
    assert.equal(rep.status, 200); assert.equal(typeof rep.data, 'string');
    assert.match(rep.data, /Mất laptop lễ tân/); assert.match(rep.data, /42/); assert.match(rep.data, /Lê Văn C/); assert.match(rep.data, /SC00001/);
    assert.equal((await rec.get(`/api/adm/privacy/breaches/${b.data.id}/report`)).status, 403);
    assert.equal((await mgr.get('/api/adm/privacy/breaches/999/report')).status, 404);
    assert.ok(t.db.get("SELECT 1 FROM audit_log WHERE entity = 'breach_report'"));
  } finally { await t.stop(); }
});
test('admin: dashboard của admin chỉ có số liệu hệ thống, không có doanh thu/bệnh phổ biến', async () => {
  const t = await start();
  try {
    const a = (await t.admin.get('/api/adm/dashboard')).data;
    assert.equal(a.scope, 'system');
    for (const k of ['revenue_today', 'revenue_month', 'common_diseases', 'doctor_performance', 'visits_today']) assert.equal(a[k], undefined, k);
    assert.ok(a.system.users_active >= 1);
    const both = await t.login('admin', 'manager');
    const b = (await both.get('/api/adm/dashboard')).data;
    assert.equal(b.scope, 'management'); assert.ok(Array.isArray(b.common_diseases));
    const mgr = await t.login('manager');
    assert.equal((await mgr.get('/api/adm/dashboard')).data.scope, 'management');
  } finally { await t.stop(); }
});

test('admin: /api/adm/users/:id/roles - không gỡ admin cuối cùng, cảnh báo chứng chỉ, admin + chuyên môn, audit', async () => {
  const t = await start();
  try {
    const me = t.db.get("SELECT id FROM users WHERE username = 'admin'").id;
    // admin cuối cùng không tự gỡ được
    const r1 = await t.admin.put(`/api/adm/users/${me}/roles`, { roles: ['manager'] });
    assert.equal(r1.status, 409);
    assert.match(t.db.get('SELECT roles FROM users WHERE id = ?', me).roles, /admin/);
    assert.equal((await t.admin.put(`/api/adm/users/${me}/roles`, { roles: ['admin', 'bogus'] })).status, 400);
    assert.equal((await t.admin.put(`/api/adm/users/${me}/roles`, { roles: 'admin' })).status, 400);
    assert.equal((await t.admin.post(`/api/adm/users/${me}/status`, { active: false })).status, 400);
    // thêm vai trò chuyên môn cho admin: cho phép nhưng cảnh báo
    const w = await t.admin.put(`/api/adm/users/${me}/roles`, { roles: ['admin', 'doctor'] });
    assert.equal(w.status, 200);
    assert.deepEqual(w.data.warnings.map(x => x.code).sort(), ['admin_plus_specialist', 'missing_license']);
    // có hai admin: gỡ được; admin còn lại lại là cuối cùng
    const other = await t.login('admin', 'technician');
    assert.equal((await t.admin.put(`/api/adm/users/${me}/roles`, { roles: ['admin'] })).status, 200);
    assert.equal((await other.put(`/api/adm/users/${other.userId}/roles`, { roles: ['technician'] })).status, 403, 'quản trị khu vực không tự đổi vai trò');
    assert.equal((await t.admin.put(`/api/adm/users/${other.userId}/roles`, { roles: ['technician'] })).status, 200, 'chủ phòng khám gỡ được quyền quản trị của người khác');
    assert.equal((await t.admin.put(`/api/adm/users/${me}/roles`, { roles: ['manager'] })).status, 409);
    // cảnh báo thiếu chứng chỉ, hết cảnh báo khi có số
    const tech = await t.login('technician');
    let l = (await t.admin.get('/api/adm/users')).data.find(u => u.id === tech.userId);
    assert.deepEqual(l.warnings.map(x => x.code), ['missing_license']);
    await t.admin.put(`/api/users/${tech.userId}`, { practice_license_no: '00123/HNO-CCHN' });
    l = (await t.admin.get('/api/adm/users')).data.find(u => u.id === tech.userId);
    assert.deepEqual(l.warnings, []);
    // chỉ admin gán vai trò
    const mgr = await t.login('manager');
    assert.equal((await mgr.put(`/api/adm/users/${tech.userId}/roles`, { roles: ['nurse'] })).status, 403);
    const au = (await t.admin.get('/api/audit?entity=user')).data.find(x => x.action === 'update_roles');
    assert.ok(au); assert.match(au.detail, /before/);
  } finally { await t.stop(); }
});

test('admin: tab Phân quyền - menu, ma trận route, admin không có route chuyên môn', async () => {
  const t = await start();
  try {
    const mgr = await t.login('manager'), doc = await t.login('doctor');
    assert.equal((await doc.get('/api/permissions')).status, 403);
    for (const c of [t.admin, mgr]) {
      const me = (await c.get('/api/me')).data;
      assert.ok(me.menu.some(m => m.key === 'adm_permissions'));
      const P = (await c.get('/api/permissions')).data;
      assert.ok(P.roles.every(r => r.scope), 'mọi vai trò có scope');
      assert.ok(P.roles.some(r => r.key === 'technician'));
      const m = P.menus.find(x => x.key === 'adm_permissions');
      assert.deepEqual([...m.roles].sort(), ['admin', 'manager']);
    }
    assert.ok(!(await (await t.login('doctor')).get('/api/me')).data.menu.some(m => m.key === 'adm_permissions'));
    assert.ok(fs.existsSync(path.join(__dirname, '..', 'web', 'src', 'pages', 'adm_permissions.jsx')));
    // admin không có menu/route chuyên môn của admin+crm
    const P = (await t.admin.get('/api/permissions')).data;
    for (const rt of P.routes.filter(x => x.path.startsWith('/api/crm/'))) assert.ok(!rt.roles.includes('admin'), rt.path);
    assert.ok(!P.menus.filter(x => x.key.startsWith('crm_')).some(x => x.roles.includes('admin')));
    // quy trình BVDLCN: admin vẫn xử lý yêu cầu chủ thể dữ liệu
    assert.ok(P.routes.find(x => x.path === '/api/adm/privacy/requests/:id/export').roles.includes('admin'));
  } finally { await t.stop(); }
});


// ===================== Phase ≤ 4: báo cáo, cấu hình chi nhánh, danh mục, diễn tập phục hồi =====================
const isoAt = (n = 0) => { const d = new Date(Date.now() + n * 86400e3); return d.toLocaleDateString('sv-SE') + 'T10:00'; };

test('admin QL-15: báo cáo doanh thu khớp tổng tiền thực thu, đối chiếu theo ca, xuất CSV, chỉ manager', async () => {
  const t = await start();
  try {
    const mgr = await t.login('manager');
    const p = t.db.run("INSERT INTO patients(code, full_name) VALUES ('RV1','A')").id;
    const v = t.db.run("INSERT INTO visits(code, patient_id, status) VALUES ('RVV1', ?, 'done')", p).id;
    const rc = t.db.run("INSERT INTO fin_receipts(code, visit_id, patient_id, cashier_id, subtotal, patient_gross, patient_due, status, created_at) VALUES ('RVP1',?,?,?,?,?,?,?,?)", v, p, 1, 500000, 500000, 500000, 'active', isoAt()).id;
    const shift = t.db.run("INSERT INTO fin_shifts(cashier_id, opened_at) VALUES (1, ?)", isoAt()).id;
    const pay = (no, kind, m, amt) => t.db.run('INSERT INTO fin_payments(voucher_no, receipt_id, kind, method, amount, shift_id, cashier_id, created_at) VALUES (?,?,?,?,?,?,?,?)', no, rc, kind, m, amt, shift, 1, isoAt());
    pay('RVQ1', 'pay', 'cash', 300000); pay('RVQ2', 'pay', 'transfer', 200000); pay('RVQ3', 'refund', 'cash', 50000);
    t.db.run("INSERT INTO fin_payments(voucher_no, receipt_id, kind, method, amount, created_at) VALUES ('RVQ0',?,'pay','cash',999,'2000-01-01T10:00')", rc);
    const d = today(), rep = (await mgr.get(`/api/adm/reports/revenue?from=${d}&to=${d}`)).data;
    assert.equal(rep.total, 450000); assert.equal(rep.by_day[0].amount, 450000);
    assert.equal(rep.by_method.find(x => x.method === 'cash').amount, 250000);
    assert.equal(rep.by_shift[0].shift_id, shift); assert.equal(rep.by_shift[0].cash, 250000); assert.equal(rep.reconcile.receipts_due_total, 500000);
    assert.equal((await t.admin.get('/api/adm/reports/revenue')).status, 403, 'admin hệ thống không xem doanh thu');
    assert.equal((await mgr.get('/api/adm/reports/revenue?from=bad')).status, 400);
    const csv = await mgr.get(`/api/adm/reports/revenue/export?from=${d}&to=${d}`);
    assert.equal(csv.status, 200); assert.match(csv.data, /Tổng,.*,3,450000/);
  } finally { await t.stop(); }
});

test('admin QL-18: tồn cuối = tồn đầu + nhập − xuất, lô sắp hết hạn gắn cờ, xuất sổ kho', async () => {
  const t = await start();
  try {
    const mgr = await t.login('manager');
    const dr = t.db.run("INSERT INTO drugs(code, name, active_ingredient, unit) VALUES ('ADMD1','Para','paracetamol','viên')").id;
    const b1 = t.db.run("INSERT INTO ph_batches(drug_id, branch_id, batch_no, expiry_date, qty_on_hand) VALUES (?,1,'L1',?,70)", dr, isoAt(20).slice(0, 10)).id;
    const b2 = t.db.run("INSERT INTO ph_batches(drug_id, branch_id, batch_no, expiry_date, qty_on_hand) VALUES (?,1,'L2',?,10)", dr, '2020-01-01').id;
    const L = (at, b, type, q, bal) => t.db.run('INSERT INTO ph_stock_ledger(at, branch_id, drug_id, batch_id, type, qty_change, balance_after) VALUES (?,?,?,?,?,?,?)', at, 1, dr, b, type, q, bal);
    L('2025-12-31T09:00', b1, 'receipt', 100, 100); L('2025-12-31T09:05', b2, 'receipt', 10, 10);
    L(isoAt(-1), b1, 'receipt', 20, 120); L(isoAt(0), b1, 'dispense', -50, 70);
    const rep = (await mgr.get(`/api/adm/reports/inventory?from=${isoAt(-2).slice(0, 10)}&to=${today()}`)).data;
    const row = rep.rows.find(x => x.drug_id === dr);
    assert.deepEqual([row.opening, row.qty_in, row.qty_out, row.closing], [110, 20, 50, 80]);
    assert.equal(row.on_hand_now, 80); assert.equal(row.matches_batches, true);
    assert.deepEqual(rep.expiring.map(x => [x.batch_no, x.flag]).sort(), [['L1', 'near_expiry'], ['L2', 'expired']]);
    const csv = await mgr.get(`/api/adm/reports/inventory/export?from=${isoAt(-2).slice(0, 10)}&to=${today()}`);
    assert.match(csv.data, /ADMD1,Para,viên,110,20,50,80/);
    assert.equal((await t.login('pharmacist').then(c => c.get('/api/adm/reports/inventory'))).status, 403);
  } finally { await t.stop(); }
});

test('admin QL-25: cấu hình theo chi nhánh ghi đè cấu hình chung, ghi log, xem trước mẫu in không lưu', async () => {
  const t = await start();
  try {
    const mgr = await t.login('manager');
    const br = (await t.admin.post('/api/adm/branches', { code: 'CN2', name: 'Chi nhánh 2' })).data.id;
    await t.admin.put('/api/adm/config', { clinic_name: 'Phòng khám A', print_header: '{clinic_name} - {branch_name} ({date})' });
    let ef = (await mgr.get(`/api/adm/config/effective?branch_id=${br}`)).data.values;
    assert.equal(ef.clinic_name.value, 'Phòng khám A'); assert.equal(ef.clinic_name.source, 'global');
    assert.equal((await mgr.put(`/api/adm/config/branch/${br}`, { clinic_name: 'x' })).status, 403);
    assert.equal((await t.admin.put(`/api/adm/config/branch/${br}`, { clinic_name: 'PK Chi nhánh 2', hack: 1 })).status, 400);
    await t.admin.put(`/api/adm/config/branch/${br}`, { clinic_name: 'PK Chi nhánh 2' });
    ef = (await mgr.get(`/api/adm/config/effective?branch_id=${br}`)).data.values;
    assert.equal(ef.clinic_name.value, 'PK Chi nhánh 2'); assert.equal(ef.clinic_name.source, 'branch');
    assert.equal((await mgr.get('/api/adm/config/effective')).data.values.clinic_name.value, 'Phòng khám A');
    assert.ok(t.db.get("SELECT 1 FROM audit_log WHERE action = 'update' AND entity = 'config_branch'"));
    const pv = (await mgr.post(`/api/adm/config/preview?branch_id=${br}`, { print_footer: 'Hotline {clinic_phone} {khong_co}' })).data;
    assert.equal(pv.header, `PK Chi nhánh 2 - Chi nhánh 2 (${today()})`); assert.equal(pv.footer, 'Hotline  {khong_co}');
    assert.equal(t.db.get("SELECT value FROM adm_config WHERE key = 'print_footer'"), undefined, 'xem trước không lưu');
    await t.admin.put(`/api/adm/config/branch/${br}`, { clinic_name: '' });
    assert.equal((await mgr.get(`/api/adm/config/effective?branch_id=${br}`)).data.values.clinic_name.source, 'global');
  } finally { await t.stop(); }
});

test('admin QL-26: danh mục nhập CSV báo lỗi từng dòng, không xóa chỉ ngừng dùng, đổi tên không sai lịch sử', async () => {
  const t = await start();
  try {
    const mgr = await t.login('manager');
    const imp = await t.admin.post('/api/adm/catalogs/bhxh_dvkt/import', { csv: 'code,name,effective_from\r\nA01,Khám nội,2020-01-01\r\n,Thiếu mã,\r\nA02,,\r\nA01,Trùng,\r\nA03,"Khám ""đặc biệt""",\r\n' });
    assert.equal(imp.data.created, 2);
    assert.deepEqual(imp.data.errors.map(e => e.line), [3, 4, 5]);
    assert.equal((await t.admin.post('/api/adm/catalogs/BAD/import', { csv: 'code,name\r\nA,B' })).status, 400);
    assert.equal((await t.admin.post('/api/adm/catalogs/x1/import', { csv: 'ma,ten\r\nA,B' })).status, 400);
    const dry = await t.admin.post('/api/adm/catalogs/bhxh_dvkt/import', { csv: 'code,name\r\nZ1,Mới', dry_run: true });
    assert.equal(dry.data.errors.length, 0); assert.equal((await mgr.get('/api/adm/catalogs/bhxh_dvkt/items')).data.length, 2);
    const items = (await mgr.get('/api/adm/catalogs/bhxh_dvkt/items')).data, a01 = items.find(x => x.code === 'A01');
    assert.equal(items.find(x => x.code === 'A03').name, 'Khám "đặc biệt"');
    // sửa tên có hiệu lực từ ngày 2025-01-01 nhưng tra cứu ngày cũ vẫn ra tên cũ
    assert.equal((await t.admin.put(`/api/adm/catalogs/bhxh_dvkt/items/${a01.id}`, { name: 'Khám nội tổng quát', effective_from: '2025-01-01' })).status, 200);
    assert.equal((await mgr.get('/api/adm/catalogs/bhxh_dvkt/items?as_of=2024-06-01')).data.find(x => x.code === 'A01').name, 'Khám nội');
    assert.equal((await mgr.get('/api/adm/catalogs/bhxh_dvkt/items')).data.find(x => x.code === 'A01').name, 'Khám nội tổng quát');
    assert.equal((await mgr.get(`/api/adm/catalogs/bhxh_dvkt/items/${a01.id}/versions`)).data.length, 2);
    // không xóa, chỉ ngừng dùng
    assert.equal((await t.admin.del(`/api/adm/catalogs/bhxh_dvkt/items/${a01.id}`)).status, 409);
    assert.equal((await t.admin.post(`/api/adm/catalogs/bhxh_dvkt/items/${a01.id}/deactivate`, {})).status, 400);
    assert.equal((await t.admin.post(`/api/adm/catalogs/bhxh_dvkt/items/${a01.id}/deactivate`, { reason: 'Hết hiệu lực' })).status, 200);
    assert.equal((await mgr.get('/api/adm/catalogs/bhxh_dvkt/items?active=1')).data.length, 1);
    assert.equal((await mgr.get('/api/adm/catalogs/bhxh_dvkt/items')).data.length, 2, 'mục ngừng dùng vẫn tra cứu được');
    assert.equal((await mgr.post('/api/adm/catalogs/bhxh_dvkt/items', { code: 'X', name: 'Y' })).status, 403);
    assert.match((await mgr.get('/api/adm/catalogs/bhxh_dvkt/export')).data, /A03,"Khám ""đặc biệt"""/);
  } finally { await t.stop(); }
});

test('admin QL-24: diễn tập phục hồi theo quý, trạng thái RPO, cảnh báo khi sao lưu hỏng', async () => {
  const t = await start();
  try {
    const st0 = (await t.admin.get('/api/adm/backups/status')).data;
    assert.equal(st0.rpo_ok, false); assert.equal(st0.drill_done, false); assert.equal(st0.rpo_target_hours, 1);
    await t.admin.put('/api/adm/config', { alert_email: 'it@pk.vn' });
    const saved = process.env.CLINIC_BACKUP_KEY; delete process.env.CLINIC_BACKUP_KEY;
    assert.equal((await t.admin.post('/api/adm/backups')).status, 409);
    process.env.CLINIC_BACKUP_KEY = saved;
    const al = (await t.admin.get('/api/adm/alerts?open=1')).data;
    assert.equal(al[0].kind, 'backup_failed'); assert.equal(al[0].delivery, 'not-sent', 'B-10: không có cổng email thì ghi rõ chưa gửi thật (không còn "mock-sent")'); assert.match(al[0].channels, /it@pk\.vn/);
    const b = (await t.admin.post('/api/adm/backups')).data;
    const id = t.db.get('SELECT id FROM adm_backups WHERE filename = ?', b.filename).id;
    assert.equal((await t.admin.get('/api/adm/backups/status')).data.rpo_ok, true);
    const dr = await t.admin.post(`/api/adm/backups/${id}/drill`);
    assert.equal(dr.status, 200); assert.equal(dr.data.ok, true); assert.equal(dr.data.integrity, 'ok'); assert.ok(dr.data.patients >= 0);
    const st = (await t.admin.get('/api/adm/backups/status')).data;
    assert.equal(st.drill_done, true); assert.equal(st.last_drill.ok, 1);
    assert.equal((await t.admin.get('/api/adm/backups/drills')).data.length, 1);
    // bản sao hỏng: diễn tập thất bại và có cảnh báo
    const dbFile = t.db.all('PRAGMA database_list').find(x => x.name === 'main').file, file = path.join(path.dirname(dbFile), 'backups', b.filename);
    fs.writeFileSync(file, Buffer.concat([fs.readFileSync(file), Buffer.from('x')]));
    const bad = await t.admin.post(`/api/adm/backups/${id}/drill`);
    assert.equal(bad.data.ok, false);
    assert.ok((await t.admin.get('/api/adm/alerts?open=1')).data.some(x => x.kind === 'drill_failed'));
    const a = (await t.admin.get('/api/adm/alerts?open=1')).data[0];
    assert.equal((await t.admin.post(`/api/adm/alerts/${a.id}/ack`)).status, 200);
    assert.equal((await (await t.login('manager')).get('/api/adm/backups/status')).status, 403);
  } finally { process.env.CLINIC_BACKUP_KEY = 'b'.repeat(64); await t.stop(); }
});

// Nhóm CH (Đợt 9): cài đặt có kiểu của /api/adm/config
test('cấu hình có kiểu: kiểu sai trả 400 kèm đúng ô, hợp lệ thì lưu và chuẩn hóa, khóa cũ còn nguyên', async () => {
  const t = await start();
  try {
    const bad = async (body, field) => { const r = await t.admin.put('/api/adm/config', body); assert.equal(r.status, 400, JSON.stringify(body)); assert.equal(r.data.field, field); };
    await bad({ clinic_email: 'x' }, 'clinic_email');
    await bad({ clinic_phone: '12' }, 'clinic_phone');
    await bad({ backup_rpo_hours: 'abc' }, 'backup_rpo_hours');
    await bad({ clinic_open_time: '99:99' }, 'clinic_open_time');
    await bad({ clinic_website: 'javascript:alert(1)' }, 'clinic_website');
    await bad({ khong_ton_tai: 1 }, 'khong_ton_tai');
    assert.equal((await t.admin.put('/api/adm/config', { clinic_phone: '0912 345 678', backup_rpo_hours: 12 })).status, 200);
    const c = (await t.admin.get('/api/adm/config')).data;
    assert.equal(c.values.clinic_phone, '0912345678');
    assert.equal(c.values.backup_rpo_hours, '12');
    assert.ok(c.keys.clinic_name && c.keys.kcb_code && c.fields.backup_rpo_hours.type === 'int');
  } finally { await t.stop(); }
});