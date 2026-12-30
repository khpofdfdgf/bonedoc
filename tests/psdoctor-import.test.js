// Web import PsDoctor3: quyền, upload/TAPE/tên tệp, job lỗi, preview/mapping và import qua openDb/crypto.
// Dữ liệu hoàn toàn giả lập; không cần SQL Server hay .bak thật.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { start } = require('./helper');
const { _test } = require('../modules/psdoctor_import');

let t, owner, admin, manager, anon;
const base = '/api/psdoctor-import';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const col = (name, type = 'nvarchar') => ({ name, type, position: 0 });
const fixture = () => ({
  tables: [
    { schema: 'dbo', name: 'Patients', rows: 3, columns: [col('RowID', 'int'), col('Patient Code'), col('Patient Name'), col('Patient Mobile'), col('Patient Gender'), col('Patient Birthday'), col('Patient Birthyear'), col('Join Year', 'datetime')] },
    { schema: 'dbo', name: 'Medical Record', rows: 3, columns: [col('RowID', 'int'), col('Medical Record Code'), col('Patient Code'), col('Posting Date', 'datetime'), col('Lydokham'), col('Symptoms Name'), col('Diagnosis Name'), col('Advice Name'), col('Mach')] },
    { schema: 'dbo', name: 'Banks Receipt Detail', rows: 3, columns: [col('RowID', 'int'), col('Receipt Code'), col('Patient Code'), col('Service Code'), col('Quantity', 'decimal'), col('Amount', 'money'), col('Posting Date', 'datetime')] },
    { schema: 'dbo', name: 'Services', rows: 2, columns: [col('Service Code'), col('Service Name')] },
  ],
  data: {
    Patients: [
      { RowID: 1, 'Patient Code': 'BN001', 'Patient Name': 'Nguyen Van A', 'Patient Mobile': '0900000001', 'Patient Gender': 'Nam', 'Patient Birthday': '01/02/1990', 'Join Year': '2020-01-01T00:00:00' },
      { RowID: 2, 'Patient Code': 'BN002', 'Patient Name': 'Tran Thi B', 'Patient Gender': 'Nữ', 'Patient Birthyear': '1985' },
      { RowID: 3, 'Patient Code': '', 'Patient Name': 'No code' },
    ],
    'Medical Record': [
      { RowID: 10, 'Medical Record Code': 'MR001', 'Patient Code': 'BN001', 'Posting Date': '2024-01-02T08:30:00', Lydokham: 'Dau dau', 'Symptoms Name': 'Trieu chung', 'Diagnosis Name': 'Chan doan', 'Advice Name': 'Loi khuyen', Mach: '80' },
      { RowID: 11, 'Medical Record Code': 'MR002', 'Patient Code': 'UNKNOWN', 'Posting Date': '2024-01-03T08:30:00' },
      { RowID: 12, 'Medical Record Code': 'MR003', 'Patient Code': 'BN002', 'Posting Date': '2024-01-04T08:30:00' },
    ],
    'Banks Receipt Detail': [
      { RowID: 20, 'Receipt Code': 'R001', 'Patient Code': 'BN001', 'Service Code': 'S1', Quantity: 2, Amount: 100000, 'Posting Date': '2024-01-02T09:00:00' },
      { RowID: 21, 'Receipt Code': 'R001', 'Patient Code': 'BN001', 'Service Code': 'S2', Quantity: 1, Amount: 50000, 'Posting Date': '2024-01-02T09:00:00' },
      { RowID: 22, 'Receipt Code': 'R002', 'Patient Code': 'NOBODY', 'Service Code': 'S1', Quantity: 1, Amount: 30000, 'Posting Date': '2024-01-05T09:00:00' },
    ],
    Services: [
      { 'Service Code': 'S1', 'Service Name': 'Kham benh' },
      { 'Service Code': 'S2', 'Service Name': 'Xet nghiem' },
    ],
  },
});

before(async () => {
  t = await start();
  owner = t.admin;
  admin = await t.login('admin');
  manager = await t.login('manager');
  anon = t.client();
});
after(async () => { await t.stop(); });

async function waitJob(client, id, wanted, ms = 15000) {
  const until = Date.now() + ms;
  let last;
  while (Date.now() < until) {
    last = (await client.get(`${base}/jobs/${id}`)).data;
    if (wanted.includes(last.status)) return last;
    await sleep(50);
  }
  throw new Error(`job ${id} không tới ${wanted.join('/')}: ${JSON.stringify(last)}`);
}
async function uploadTape(client, name, buf) {
  const init = await client.post(`${base}/jobs`, { name, size: buf.length });
  assert.equal(init.status, 200, JSON.stringify(init.data));
  for (let n = 0; n < init.data.parts; n++) {
    const part = buf.subarray(n * init.data.part_size, Math.min(buf.length, (n + 1) * init.data.part_size));
    const r = await client.put(`${base}/jobs/${init.data.id}/parts/${n}`, { data: part.toString('base64') });
    assert.equal(r.status, 200, JSON.stringify(r.data));
  }
  return init.data;
}
const tape = () => Buffer.concat([Buffer.from('TAPE', 'latin1'), Buffer.alloc(60, 7)]);

test('parser nối mảnh sqlcmd 2033 ký tự ngay giữa số, vẫn giữ newline trong chuỗi', () => {
  const pre = '[{"pad":"';
  const mid = '","amount":';
  const amount = '578000.00';
  const post = ',"text":"line1\\nline2"}]';
  const amountStart = 2030; // cắt sau "578" để CRLF nằm giữa số
  const padLen = amountStart - (pre + mid).length;
  const json = pre + 'x'.repeat(padLen) + mid + amount + post;
  assert.equal(json.indexOf(amount), 2030);
  const out = json.slice(0, 2033) + '\r\n' + json.slice(2033) + '\r\n__PSD_JSON_END_9f31__\r\n';
  const parsed = _test.parseJsonOutput(out);
  assert.equal(parsed[0].amount, 578000);
  assert.equal(parsed[0].text, 'line1\nline2');

  // Newline thật trong chuỗi (không phải mảnh 2033) phải được escape, không bị xóa.
  const raw = '[{"text":"a' + String.fromCharCode(10) + 'b"}]\n__PSD_JSON_END_9f31__';
  assert.deepEqual(_test.parseJsonOutput(raw), [{ text: 'a\nb' }]);
});

test('sqlcmd JSON parser bỏ header result set, giữ chuỗi có newline escape', () => {
  const out = '(No column name)\n------------------------------\n[{"a":"line1\\nline2","b":2}]\n(No column name)\n------------------------------\n__PSD_JSON_END_9f31__\n';
  assert.deepEqual(_test.parseJsonOutput(out), [{ a: 'line1\nline2', b: 2 }]);
  assert.deepEqual(_test.parseJsonOutput('[{"a":"raw\nnewline"}]\n__PSD_JSON_END_9f31__'), [{ a: 'raw\nnewline' }]);
  assert.deepEqual(_test.parseJsonOutput('(No column name)\n__PSD_JSON_END_9f31__'), []);
  assert.equal(_test.safeRawName('Banks Receipt Detail'), 'src_Banks_Receipt_Detail');
  assert.equal(_test.safeJobCode('psd-20261228-abcdef123456'), true);
  assert.equal(_test.safeStagingDb('BonedocPsd_1_abcdef12'), true);
});

test('quyền: owner/admin được, manager/ẩn danh không; tên đường dẫn bị chặn', async () => {
  assert.equal((await owner.get(`${base}/jobs`)).status, 200);
  assert.equal((await admin.get(`${base}/jobs`)).status, 200);
  assert.equal((await manager.get(`${base}/jobs`)).status, 403);
  assert.equal((await anon.get(`${base}/jobs`)).status, 401);
  for (const name of ['../../evil.bak', '..\\..\\evil.bak', 'C:\\tmp\\evil.bak', 'evil.txt', 'evil.bak/../x.bak']) {
    const r = await admin.post(`${base}/jobs`, { name, size: 100 });
    assert.equal(r.status, 400, name);
  }
  const bad = await admin.post(`${base}/jobs`, { name: 'ok.bak', size: 0 });
  assert.equal(bad.status, 400);
});

test('upload sai TAPE bị từ chối, không tạo .bak', async () => {
  const init = await uploadTape(admin, 'fake.bak', Buffer.from('NOT A SQL BACKUP'));
  const done = await admin.post(`${base}/jobs/${init.id}/complete`, {});
  assert.equal(done.status, 400);
  assert.match(done.data.error, /TAPE/);
  const row = t.db.get('SELECT status,error FROM psd_import_jobs WHERE id=?', init.id);
  assert.equal(row.status, 'rejected');
  const dir = path.join(path.dirname(t.db.all('PRAGMA database_list').find((x) => x.name === 'main').file), 'psdoctor-import', 'single', (await admin.get(`${base}/jobs/${init.id}`)).data.code);
  assert.ok(!fs.readdirSync(dir).some((n) => n.endsWith('.bak')));
});

test('preview, xác nhận, sao lưu rồi import mapping qua openDb/crypto; audit không lộ dữ liệu', async () => {
  const fx = fixture();
  t.app.ctx.services.psdoctorImport = { sourceSnapshot: async () => fx };
  const init = await uploadTape(admin, 'PsDoctor3_Full.bak', tape());
  const done = await admin.post(`${base}/jobs/${init.id}/complete`, {});
  assert.equal(done.status, 200, JSON.stringify(done.data));
  assert.equal(done.data.tape, true);
  const prep = await admin.post(`${base}/jobs/${init.id}/prepare`, {});
  assert.equal(prep.status, 200, JSON.stringify(prep.data));
  const preview = await waitJob(admin, init.id, ['preview_ready', 'failed']);
  assert.equal(preview.status, 'preview_ready', JSON.stringify(preview));
  assert.equal(preview.preview.source.tape, true);
  assert.deepEqual(preview.preview.imported_estimate, { patients: 2, visits: 2, clinical_encounters: 2, fin_invoices: 2, fin_invoice_lines: 3 });
  assert.equal(preview.preview.errors.total, 2);
  assert.equal(preview.preview.skipped.medical_record_orphan_patient, 1);
  assert.equal(preview.preview.skipped.dob_year_only, 1);
  assert.equal(preview.preview.skipped.orphan_receipt_patients, 1);
  assert.ok(preview.preview.errors.sample.every((e) => !JSON.stringify(e).includes('Nguyen Van A')));
  assert.equal((await admin.post(`${base}/jobs/${init.id}/confirm`, {})).status, 400);
  const confirmed = await admin.post(`${base}/jobs/${init.id}/confirm`, { confirm: true });
  assert.equal(confirmed.status, 200, JSON.stringify(confirmed.data));
  const finished = await waitJob(admin, init.id, ['done', 'failed']);
  assert.equal(finished.status, 'done', JSON.stringify(finished));
  assert.deepEqual(finished.result.imported, { patients: 2, visits: 2, clinical_encounters: 2, fin_invoices: 2, fin_invoice_lines: 3 });

  const p1 = t.db.get("SELECT * FROM patients WHERE code='BN001'");
  assert.ok(p1);
  assert.equal(p1.phone, '0900000001', 'đọc qua lớp crypto của openDb');
  assert.equal(t.db.get("SELECT COUNT(*) n FROM visits WHERE code IN ('MR001','MR003')").n, 2);
  assert.equal(t.db.get("SELECT COUNT(*) n FROM clinical_encounters").n, 2);
  assert.equal(t.db.get("SELECT COUNT(*) n FROM fin_invoices WHERE symbol='PSDOCTOR'").n, 2);
  assert.equal(t.db.get("SELECT COUNT(*) n FROM fin_invoice_lines").n, 3);
  assert.equal(t.db.get("SELECT total FROM fin_invoices WHERE number=1 AND symbol='PSDOCTOR'").total, 150000);
  assert.equal(t.db.get("SELECT COUNT(*) n FROM psd_import_map WHERE job_id=?", init.id).n, 2 + 4 + 2 + 3);
  assert.equal(t.db.get("SELECT COUNT(*) n FROM src_Patients").n, 3);
  assert.equal(t.db.get("SELECT COUNT(*) n FROM src_Medical_Record").n, 3);
  assert.equal(t.db.get("SELECT COUNT(*) n FROM psd_import_table_map WHERE job_id=?", init.id).n, 4);

  const dbFile = t.db.all('PRAGMA database_list').find((x) => x.name === 'main').file;
  const backup = path.join(path.dirname(dbFile), 'backups', finished.backup_file);
  assert.ok(fs.existsSync(backup), backup);
  assert.equal(fs.readFileSync(backup).subarray(0, 2).toString('latin1'), 'B1');
  assert.ok(!fs.readdirSync(path.dirname(backup)).some((n) => n.endsWith('.plain.tmp')));

  const audit = t.db.all("SELECT action,detail FROM audit_log WHERE entity='psd_import_job' AND entity_id=?", String(init.id));
  assert.ok(audit.some((a) => a.action === 'import_done'));
  assert.ok(audit.some((a) => a.action === 'backup_before_import'));
  for (const a of audit) {
    assert.ok(!String(a.detail).includes('Nguyen Van A'));
    assert.ok(!String(a.detail).includes('0900000001'));
    assert.ok(!String(a.detail).includes('BN001'));
  }
});

test('job lỗi: trạng thái failed và lỗi hiển thị, audit không chứa thông điệp/stack', async () => {
  t.app.ctx.services.psdoctorImport = { sourceSnapshot: async () => { throw new Error('restore failed for BN_SECRET'); } };
  const init = await uploadTape(admin, 'broken.bak', tape());
  assert.equal((await admin.post(`${base}/jobs/${init.id}/complete`, {})).status, 200);
  await admin.post(`${base}/jobs/${init.id}/prepare`, {});
  const failed = await waitJob(admin, init.id, ['failed', 'preview_ready']);
  assert.equal(failed.status, 'failed');
  assert.match(failed.error, /restore failed/);
  const audit = t.db.all("SELECT detail FROM audit_log WHERE entity='psd_import_job' AND entity_id=?", String(init.id));
  assert.ok(audit.every((a) => !String(a.detail).includes('BN_SECRET')));
});

test('không ghi đè bệnh nhân/lượt khám đích đã có; lỗi được báo trước', async () => {
  const fx = fixture();
  fx.tables = fx.tables.filter((x) => ['Patients', 'Medical Record'].includes(x.name));
  fx.data = { Patients: [{ ...fx.data.Patients[0], RowID: 101, 'Patient Code': 'BN009' }], 'Medical Record': [{ ...fx.data['Medical Record'][0], RowID: 110, 'Medical Record Code': 'MR009', 'Patient Code': 'BN009' }] };
  fx.tables[0].rows = 1; fx.tables[1].rows = 1;
  t.app.ctx.services.psdoctorImport = { sourceSnapshot: async () => fx };
  const existing = t.db.run("INSERT INTO patients(code,full_name,phone) VALUES ('BN009','Existing patient','0999999999')").id;
  const init = await uploadTape(admin, 'dupe.bak', tape());
  await admin.post(`${base}/jobs/${init.id}/complete`, {});
  await admin.post(`${base}/jobs/${init.id}/prepare`, {});
  const preview = await waitJob(admin, init.id, ['preview_ready', 'failed']);
  assert.equal(preview.status, 'preview_ready');
  assert.equal(preview.preview.imported_estimate.patients, 0);
  assert.equal(preview.preview.skipped.patient_target_conflict, 1);
  assert.equal(preview.preview.skipped.medical_record_orphan_patient, 1);
  await admin.post(`${base}/jobs/${init.id}/confirm`, { confirm: true });
  const done = await waitJob(admin, init.id, ['done', 'failed']);
  assert.equal(done.status, 'done', JSON.stringify(done));
  const p = t.db.get('SELECT * FROM patients WHERE id=?', existing);
  assert.equal(p.full_name, 'Existing patient');
  assert.equal(p.phone, '0999999999');
  assert.equal(t.db.get("SELECT COUNT(*) n FROM visits WHERE code='MR009'").n, 0);
});