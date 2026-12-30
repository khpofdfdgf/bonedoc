// Regression đi qua đường SQL thật: tạo DB PsDoctor giả, BACKUP .bak, upload/prepare bằng module,
// rồi kiểm preview đọc đúng staging. Không dùng fixture sourceSnapshot và không ghi CSDL phòng khám thật.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { start } = require('./helper');

const ROOT = path.join(__dirname, '..');
const SQL_DIR = process.env.PSDOCTOR_TEST_SQL_DIR || path.join(ROOT, 'data', 'imports');
const server = process.env.PSDOCTOR_SQL_SERVER || 'localhost\\SQLEXPRESS';
const command = process.env.PSDOCTOR_SQLCMD || 'sqlcmd';
const suffix = `${process.pid}_${crypto.randomBytes(4).toString('hex')}`;
const sourceDb = `BonedocPsdTest_${suffix}`;
const backupFile = path.join(SQL_DIR, `psdoctor-regression-${suffix}.bak`);
const testRoot = path.join(SQL_DIR, `sql-regression-app-${suffix}`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const sqlLiteral = (s) => "N'" + String(s).replace(/'/g, "''") + "'";

function sqlArgs(extra = []) {
  const args = ['-S', server, '-b', '-r', '1', '-y', '0', '-s', '|'];
  const env = { ...process.env };
  if (process.env.PSDOCTOR_SQL_USER) { args.push('-U', process.env.PSDOCTOR_SQL_USER); env.SQLCMDPASSWORD = process.env.PSDOCTOR_SQL_PASSWORD || ''; }
  else args.push('-E');
  return { args: [...args, ...extra], env };
}
function sql(query, db = null) {
  const a = sqlArgs(['-Q', query]);
  if (db) a.args.unshift('-d', db);
  const r = spawnSync(command, a.args, { encoding: 'utf8', env: a.env, timeout: 120000, maxBuffer: 16 * 1024 * 1024 });
  return { ok: r.status === 0, status: r.status, out: r.stdout || '', err: r.stderr || '', error: r.error };
}
const probe = sql('SELECT 1');
const canSql = probe.ok;
const skipReason = canSql ? false : `sqlcmd/SQL Server không sẵn sàng: ${String(probe.err || probe.error || '').slice(0, 160)}`;

async function poll(client, id, wanted, ms = 120000) {
  const until = Date.now() + ms;
  let last;
  while (Date.now() < until) {
    last = (await client.get(`/api/psdoctor-import/jobs/${id}`)).data;
    if (wanted.includes(last.status)) return last;
    await sleep(100);
  }
  throw new Error(`job ${id} không tới ${wanted.join('/')}: ${JSON.stringify(last)}`);
}

function dropDb(name) {
  if (!/^[A-Za-z0-9_]+$/.test(name)) return;
  sql(`IF DB_ID(${sqlLiteral(name)}) IS NOT NULL BEGIN ALTER DATABASE [${name}] SET SINGLE_USER WITH ROLLBACK IMMEDIATE; DROP DATABASE [${name}]; END;`);
}

test('SQL thật: snapshot/preview đọc staging, không đọc master', { skip: skipReason, timeout: 240000 }, async () => {
  let t = null, targetDir = null, stagingDb = null;
  try {
    fs.mkdirSync(SQL_DIR, { recursive: true });
    let r = sql(`CREATE DATABASE [${sourceDb}]`);
    assert.ok(r.ok, `không tạo được DB test: ${r.err}`);
    const schema = `
CREATE TABLE dbo.Patients(
  RowID int NOT NULL, [Patient Code] nvarchar(50), [Patient Name] nvarchar(200),
  [Patient Mobile] nvarchar(50), [Patient Gender] nvarchar(20),
  [Patient Birthday] nvarchar(20), [Patient Birthyear] nvarchar(20), [Join Year] datetime);
INSERT INTO dbo.Patients VALUES
 (1,N'P001',N'Nguyen Test A',N'0900000001',N'Nam',N'01/02/1990',NULL,'2020-01-01'),
 (2,N'P002',N'Tran Test B',N'0900000002',N'Nu',NULL,N'1985',NULL);
CREATE TABLE dbo.[Medical Record](
  RowID int NOT NULL, [Medical Record Code] nvarchar(50), [Patient Code] nvarchar(50),
  [Posting Date] datetime, Lydokham nvarchar(200), [Symptoms Name] nvarchar(200),
  [Diagnosis Name] nvarchar(200), [Advice Name] nvarchar(200), Mach nvarchar(20));
INSERT INTO dbo.[Medical Record] VALUES
 (10,N'M001',N'P001','2024-01-02',N'Ly do 1',N'Trieu chung',N'Chan doan',N'Loi khuyen',N'80'),
 (11,N'M002',N'P002','2024-01-03',N'Ly do 2',N'Trieu chung 2',N'Chan doan 2',N'Loi khuyen 2',N'82');
CREATE TABLE dbo.Services([Service Code] nvarchar(50), [Service Name] nvarchar(200));
INSERT INTO dbo.Services VALUES (N'S1',N'Kham test'),(N'S2',N'Xet nghiem test');
CREATE TABLE dbo.[Banks Receipt Detail](
  RowID int NOT NULL, [Receipt Code] nvarchar(50), [Patient Code] nvarchar(50),
  [Service Code] nvarchar(50), Quantity decimal(18,2), Amount money, [Posting Date] datetime);
INSERT INTO dbo.[Banks Receipt Detail] VALUES
 (20,N'R001',N'P001',N'S1',1,10000,'2024-01-02'),
 (21,N'R001',N'P001',N'S2',1,5000,'2024-01-02');
CREATE TABLE dbo.SourceOnly(id int NOT NULL, note nvarchar(100));
INSERT INTO dbo.SourceOnly VALUES (1,N'chi co trong staging');`;
    r = sql(schema, sourceDb);
    assert.ok(r.ok, `không tạo schema test: ${r.err}`);
    r = sql(`BACKUP DATABASE [${sourceDb}] TO DISK=${sqlLiteral(backupFile)} WITH INIT, CHECKSUM`);
    assert.ok(r.ok, `không backup DB test: ${r.err}`);
    assert.ok(fs.statSync(backupFile).size > 0);

    process.env.KIROCREW_SCRATCH = testRoot;
    fs.mkdirSync(testRoot, { recursive: true });
    t = await start();
    targetDir = path.dirname(t.db.all('PRAGMA database_list').find((x) => x.name === 'main').file);
    const init = await t.admin.post('/api/psdoctor-import/jobs', { name: 'synthetic.bak', size: fs.statSync(backupFile).size });
    assert.equal(init.status, 200, JSON.stringify(init.data));
    const buf = fs.readFileSync(backupFile);
    for (let n = 0; n < init.data.parts; n++) {
      const part = buf.subarray(n * init.data.part_size, Math.min(buf.length, (n + 1) * init.data.part_size));
      const up = await t.admin.put(`/api/psdoctor-import/jobs/${init.data.id}/parts/${n}`, { data: part.toString('base64') });
      assert.equal(up.status, 200, JSON.stringify(up.data));
    }
    const done = await t.admin.post(`/api/psdoctor-import/jobs/${init.data.id}/complete`, {});
    assert.equal(done.status, 200, JSON.stringify(done.data));
    const prep = await t.admin.post(`/api/psdoctor-import/jobs/${init.data.id}/prepare`, {});
    assert.equal(prep.status, 200, JSON.stringify(prep.data));
    stagingDb = prep.data.staging_db;
    const job = await poll(t.admin, init.data.id, ['preview_ready', 'failed']);
    assert.equal(job.status, 'preview_ready', job.error || JSON.stringify(job));
    assert.equal(job.preview.source_counts.Patients, 2);
    assert.equal(job.preview.source_counts.SourceOnly, 1, 'phải đọc bảng chỉ có trong staging');
    assert.equal(job.preview.source_counts.MSreplication_options, undefined, 'không được đọc master');
    assert.deepEqual(job.preview.imported_estimate, { patients: 2, visits: 2, clinical_encounters: 2, fin_invoices: 1, fin_invoice_lines: 2 });
    assert.equal(job.preview.errors.total, 0);
  } finally {
    if (stagingDb) dropDb(stagingDb);
    dropDb(sourceDb);
    try { fs.rmSync(backupFile, { force: true }); } catch { /* file có thể chưa tạo */ }
    if (t) { await t.stop(); try { t.db.raw.close(); } catch { /* đã đóng */ } }
    if (targetDir) { try { fs.rmSync(testRoot, { recursive: true, force: true }); } catch { /* dọn sau */ } }
  }
});