// Nhập dữ liệu PsDoctor3 từ bản sao lưu SQL Server (.bak).
// Luồng: tải .bak theo phần -> kiểm TAPE -> lưu trong thư mục của tenant -> restore DB staging
// tên duy nhất -> xem trước/lỗi -> xác nhận -> sao lưu CSDL đích -> ghi qua openDb/crypto.
// Không có đường dẫn do người dùng ghép vào tên tệp/thư mục; mọi lời gọi sqlcmd dùng mảng tham số,
// không shell, không nối chuỗi SQL với dữ liệu bệnh nhân. Bảng riêng: psd_*.
const fs = require('node:fs');
const fsp = fs.promises;
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');
const { openDb } = require('../core/db');

const NAME = 'psdoctor_import';
const ROLES = ['owner', 'admin'];
const MAX_BAK_BYTES = 256 * 1024 * 1024;
const PART_BYTES = 4 * 1024 * 1024;
// shortcut: job async chạy trong tiến trình; chuyển sang hàng đợi/worker bền vững khi cần sống qua restart và chạy nhiều tiến trình.
const MAX_SQL_OUTPUT = 512 * 1024 * 1024;
const JSON_SENTINEL = '__PSD_JSON_END_9f31__';
const RAW_PREFIX = 'src_';
const nowIso = () => new Date().toISOString();
const qident = (s) => '"' + String(s).replace(/"/g, '""') + '"';
const clean = (v, n = 1000) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, n);
const int = (v) => { if (v === null || v === '' || v === undefined) return null; const n = Number(v); return Number.isFinite(n) ? Math.round(n) : null; };
const float = (v) => { if (v === null || v === '' || v === undefined) return null; const n = Number(v); return Number.isFinite(n) ? n : null; };
const text = (v) => (v === null || v === undefined ? null : String(v));
const tableExists = (db, name) => !!db.get("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?", name);
const columnsOf = (db, table) => db.all(`PRAGMA table_info(${qident(table)})`).map((c) => c.name);
const normKey = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
const normRow = (row) => { const o = {}; for (const [k, v] of Object.entries(row || {})) o[normKey(k)] = v; return o; };
const sha256 = (b) => crypto.createHash('sha256').update(b).digest('hex');
const utf16Hex = (s) => '0x' + Buffer.from(String(s), 'utf16le').toString('hex').toUpperCase();
const safeJobCode = (s) => /^psd-[0-9]{8}-[a-f0-9]{12}$/.test(String(s || ''));
const safeStagingDb = (s) => /^BonedocPsd_[0-9]+_[a-f0-9]{8}$/.test(String(s || ''));
const safeTenant = (code) => { if (code === null || code === undefined || code === '') return 'single'; return /^[A-Z0-9]{3,12}$/.test(String(code)) ? String(code) : 'tenant-' + sha256(String(code)).slice(0, 16); };
const safeRawName = (s) => (RAW_PREFIX + String(s).replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '')).slice(0, 55) || 'src_table';
const safeColumnName = (s, used) => {
  let base = String(s ?? '').replace(/\u0000/g, '').trim().slice(0, 120) || 'column';
  if (['rowid', '_rowid_', 'oid'].includes(base.toLowerCase())) base = 'src_' + base;
  let name = base, i = 2;
  while (used.has(name.toLowerCase())) name = `${base}_${i++}`;
  used.add(name.toLowerCase());
  return name;
};
const parseDate = (v) => {
  if (v === null || v === undefined || v === '') return null;
  if (v instanceof Date && !isNaN(v)) return v.toISOString().slice(0, 10);
  const s = String(v).trim();
  let m = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(s);
  if (m) { const d = new Date(Date.UTC(+m[3], +m[2] - 1, +m[1])); return !isNaN(d) && d.getUTCMonth() === +m[2] - 1 ? d.toISOString().slice(0, 10) : null; }
  m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s);
  if (m) { const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])); return !isNaN(d) && d.getUTCMonth() === +m[2] - 1 ? d.toISOString().slice(0, 10) : null; }
  return null;
};
const parseYear = (v) => { const m = /\d{4}/.exec(String(v ?? '')); if (!m) return null; const y = +m[0]; return y >= 1900 && y <= new Date().getFullYear() ? `${y}-01-01` : null; };
const parseDateTime = (v) => {
  if (v === null || v === undefined || v === '') return null;
  if (v instanceof Date && !isNaN(v)) return v.toISOString().slice(0, 19).replace('T', ' ');
  const s = String(v).trim();
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/.test(s)) return s.slice(0, 19).replace('T', ' ');
  const d = parseDate(s); return d ? d + ' 00:00:00' : null;
};
const gender = (v) => { const s = String(v ?? '').trim().toLowerCase(); if (['nam', 'male', 'm'].includes(s)) return 'male'; if (['nữ', 'nu', 'n?', 'female', 'f'].includes(s)) return 'female'; return clean(v, 30) || null; };
const sqlValue = (v, type) => {
  if (v === null || v === undefined) return null;
  if (/INT|BIT/.test(type)) { if (typeof v === 'boolean') return v ? 1 : 0; return int(v); }
  if (/REAL|FLOA|DOUB|NUMERIC|DECIMAL|MONEY/.test(type)) return float(v);
  if (/BINARY|IMAGE/.test(type)) return typeof v === 'string' ? Buffer.from(v, 'base64') : Buffer.from(v);
  if (typeof v === 'object') return JSON.stringify(v);
  return String(v);
};
const sqlTypeOf = (t) => {
  t = String(t || '').toLowerCase();
  if (['int', 'bigint', 'smallint', 'tinyint', 'bit'].includes(t)) return 'INTEGER';
  if (['decimal', 'numeric', 'money', 'smallmoney', 'float', 'real'].includes(t)) return 'REAL';
  if (['binary', 'varbinary', 'image', 'timestamp', 'rowversion'].includes(t)) return 'BLOB';
  return 'TEXT';
};
const publicError = (e) => {
  if (e?.code === 'ENOENT') return 'Không tìm thấy sqlcmd. Cài SQL Server command-line tools hoặc đặt PSDOCTOR_SQLCMD.';
  let s = String(e?.message || e || 'Lỗi không xác định').replace(/[\r\n]+/g, ' ').replace(/0x[0-9a-f]+/gi, '0x…');
  s = s.replace(/N?'[^']*'/g, "N'…'").replace(/\s+/g, ' ').trim();
  return s.slice(0, 500) || 'Lỗi không xác định';
};
const bump = (o, k, n = 1) => { o[k] = (o[k] || 0) + n; };

// sqlcmd in mỗi mảnh FOR JSON (tối đa 2033 ký tự) trên một dòng CRLF. Nối đúng các mảnh;
// giữ newline thật trong chuỗi để bước sau escape thành \n, không nối nhầm thành dữ liệu khác.
function joinSqlcmdRows(out) {
  const lines = String(out).split(/\r\n|\n/);
  let s = '';
  for (let i = 0; i < lines.length; i++) {
    s += lines[i];
    if (i < lines.length - 1 && lines[i].length !== 2033) s += '\n';
  }
  return s;
}

function parseSqlJson(out) {
  const s = joinSqlcmdRows(out);
  const at = s.lastIndexOf(JSON_SENTINEL);
  if (at < 0) throw new Error('sqlcmd không trả đủ dữ liệu JSON');
  const head = s.slice(0, at);
  const start = head.search(/[\[{]/);
  if (start < 0) return [];
  // sqlcmd có header cho từng result set; lấy đúng một mảng/đối tượng JSON, bỏ header phía sau.
  let depth = 0, inString = false, escaped = false, end = -1;
  for (let i = start; i < head.length; i++) {
    const c = head[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (c === '\\') escaped = true;
      else if (c === '"') inString = false;
      continue;
    }
    if (c === '"') inString = true;
    else if (c === '[' || c === '{') depth++;
    else if (c === ']' || c === '}') { depth--; if (depth === 0) { end = i + 1; break; } }
  }
  if (end < 0) throw new Error('JSON từ sqlcmd không trọn vẹn');
  const raw = head.slice(start, end);
  // sqlcmd/SQL Server có thể trả ký tự điều khiển thật trong chuỗi (dữ liệu cũ); JSON.parse cần escape.
  let clean = '', inStr = false, esc = false;
  for (let i = 0; i < raw.length; i++) {
    const c = raw[i], code = raw.charCodeAt(i);
    if (inStr && code < 0x20) {
      clean += code === 8 ? '\\b' : code === 9 ? '\\t' : code === 10 ? '\\n' : code === 12 ? '\\f' : code === 13 ? '\\r' : '\\u' + code.toString(16).padStart(4, '0');
      continue;
    }
    clean += c;
    if (inStr) {
      if (esc) esc = false;
      else if (c === '\\') esc = true;
      else if (c === '"') inStr = false;
    } else if (c === '"') inStr = true;
  }
  return JSON.parse(clean);
}

function migrate(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS psd_import_jobs(
      id INTEGER PRIMARY KEY,
      code TEXT UNIQUE NOT NULL,
      original_name TEXT NOT NULL,
      source_name TEXT,
      size_bytes INTEGER NOT NULL,
      received_bytes INTEGER NOT NULL DEFAULT 0,
      sha256 TEXT,
      status TEXT NOT NULL DEFAULT 'uploading',
      stage TEXT NOT NULL DEFAULT 'upload',
      progress INTEGER NOT NULL DEFAULT 0,
      error TEXT,
      preview_json TEXT,
      result_json TEXT,
      staging_db TEXT,
      backup_file TEXT,
      backup_sha256 TEXT,
      target_path TEXT,
      created_by INTEGER,
      confirmed_by INTEGER,
      confirmed_at TEXT,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
      finished_at TEXT);
    CREATE INDEX IF NOT EXISTS ix_psd_jobs_status ON psd_import_jobs(status, id);
    CREATE TABLE IF NOT EXISTS psd_import_job_parts(
      job_id INTEGER NOT NULL REFERENCES psd_import_jobs(id),
      n INTEGER NOT NULL,
      size INTEGER NOT NULL,
      sha256 TEXT NOT NULL,
      PRIMARY KEY(job_id, n));
    CREATE TABLE IF NOT EXISTS psd_import_errors(
      id INTEGER PRIMARY KEY,
      job_id INTEGER NOT NULL REFERENCES psd_import_jobs(id),
      phase TEXT NOT NULL,
      source_table TEXT,
      source_pk TEXT,
      source_code TEXT,
      reason TEXT NOT NULL,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP);
    CREATE INDEX IF NOT EXISTS ix_psd_errors_job ON psd_import_errors(job_id, phase, id);
    CREATE TABLE IF NOT EXISTS psd_import_map(
      id INTEGER PRIMARY KEY,
      job_id INTEGER NOT NULL REFERENCES psd_import_jobs(id),
      source_table TEXT NOT NULL,
      source_pk TEXT,
      source_code TEXT,
      target_table TEXT NOT NULL,
      target_id INTEGER,
      note TEXT,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP);
    CREATE INDEX IF NOT EXISTS ix_psd_map_source ON psd_import_map(source_table, source_pk, target_table);
    CREATE INDEX IF NOT EXISTS ix_psd_map_code ON psd_import_map(source_table, source_code, target_table);
    CREATE TABLE IF NOT EXISTS psd_import_table_map(
      id INTEGER PRIMARY KEY,
      job_id INTEGER NOT NULL REFERENCES psd_import_jobs(id),
      source_schema TEXT,
      source_table TEXT NOT NULL,
      source_rows INTEGER NOT NULL,
      raw_table TEXT,
      raw_rows INTEGER NOT NULL DEFAULT 0);
    CREATE INDEX IF NOT EXISTS ix_psd_table_map_job ON psd_import_table_map(job_id, id);
  `);
}

// Pure helpers được test dùng trực tiếp; không chứa dữ liệu thật.
const _test = { migrate, safeRawName, safeColumnName, normRow, parseDate, parseYear, parseDateTime, gender, sqlTypeOf, sqlValue, safeStagingDb, safeJobCode };

module.exports = {
  name: NAME,
  migrate,
  _test,
  menu: [{ key: 'psdoctor_import', label: 'Nhập PsDoctor', roles: ROLES, icon: 'upload', group: 'admin', order: 14 }],

  routes(r, ctx) {
    const { db, crypto: tenantCrypto } = ctx;
    const hooks = () => ctx.services.psdoctorImport || {};
    const snapshotCache = new Map();

    function targetPath() {
      const f = db.all('PRAGMA database_list').find((x) => x.name === 'main')?.file;
      if (!f || f === ':memory:') ctx.fail(409, 'CSDL đích không có tệp trên đĩa nên không sao lưu/import được');
      return path.resolve(f);
    }
    function tenantRoot() {
      const root = path.join(path.dirname(targetPath()), 'psdoctor-import', safeTenant(ctx.tenant?.code));
      fs.mkdirSync(root, { recursive: true, mode: 0o700 });
      return root;
    }
    function jobDir(job, create = false) {
      if (!safeJobCode(job.code)) throw new Error('Mã job không hợp lệ');
      const root = tenantRoot();
      const dir = path.join(root, job.code);
      if (dir !== path.join(root, path.basename(dir)) || path.dirname(dir) !== root) throw new Error('Đường dẫn job không hợp lệ');
      if (create) {
        fs.mkdirSync(dir, { mode: 0o700 });
        if (process.platform !== 'win32') { try { fs.chmodSync(dir, 0o700); } catch { /* umask vẫn che */ } }
      }
      return dir;
    }
    function jobCode() {
      const d = new Date();
      const day = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
      return `psd-${day}-${crypto.randomBytes(6).toString('hex')}`;
    }
    function actorOf(q) { return { id: q.user.id, username: q.user.username, ip: q.ip }; }
    function auditAs(actor, action, id, detail) {
      db.run('INSERT INTO audit_log(user_id, username, ip, action, entity, entity_id, detail) VALUES (?,?,?,?,?,?,?)',
        actor?.id ?? null, actor?.username ?? null, actor?.ip ?? null, action, 'psd_import_job', String(id), JSON.stringify(detail || {}));
    }
    function getJob(q, id) {
      const n = Number(id);
      if (!Number.isInteger(n) || n < 1) q.fail(400, 'Job không hợp lệ');
      const job = db.get('SELECT * FROM psd_import_jobs WHERE id=?', n);
      if (!job) q.fail(404, 'Không thấy job nhập PsDoctor');
      return job;
    }
    function patchJob(id, fields) {
      const allowed = ['source_name', 'sha256', 'status', 'stage', 'progress', 'error', 'preview_json', 'result_json', 'staging_db', 'backup_file', 'backup_sha256', 'target_path', 'received_bytes', 'finished_at'];
      const keys = Object.keys(fields).filter((k) => allowed.includes(k));
      if (!keys.length) return;
      keys.push('updated_at');
      const vals = keys.map((k) => k === 'updated_at' ? nowIso() : fields[k]);
      db.run(`UPDATE psd_import_jobs SET ${keys.map((k) => `${qident(k)}=?`).join(',')} WHERE id=?`, ...vals, id);
    }
    function jobView(j) {
      let preview = null, result = null;
      try { preview = j.preview_json ? JSON.parse(j.preview_json) : null; } catch { /* hỏng thì không trả */ }
      try { result = j.result_json ? JSON.parse(j.result_json) : null; } catch { /* hỏng thì không trả */ }
      return {
        id: j.id, code: j.code, name: j.original_name, size_bytes: j.size_bytes, received_bytes: j.received_bytes,
        sha256: j.sha256, status: j.status, stage: j.stage, progress: j.progress, error: j.error,
        preview, result, backup_file: j.backup_file, backup_sha256: j.backup_sha256,
        created_by: j.created_by, confirmed_by: j.confirmed_by, confirmed_at: j.confirmed_at,
        created_at: j.created_at, updated_at: j.updated_at, finished_at: j.finished_at,
      };
    }
    function validateUploadName(q, name) {
      const raw = String(name ?? '');
      const base = raw.trim();
      if (!base || base.length > 180 || base !== path.basename(base) || /[\\/:*?"<>|\u0000-\u001f]/.test(base) || base === '.' || base === '..' || /^\.+$/.test(base))
        q.fail(400, 'Tên tệp không hợp lệ: chỉ nhận tên .bak, không chứa đường dẫn', { field: 'name' });
      if (!/\.bak$/i.test(base)) q.fail(400, 'Chỉ nhận tệp .bak', { field: 'name' });
      return base;
    }

    // ---- sqlcmd: execFile/spawn với mảng tham số, shell=false. Giá trị động đi qua biến -v dạng hex UTF-16.
    function sqlArgs(vars = {}, database = null) {
      const server = process.env.PSDOCTOR_SQL_SERVER || 'localhost\\SQLEXPRESS';
      const args = ['-S', server, '-b', '-r', '1', '-y', '0', '-s', '|'];
      const env = { ...process.env };
      if (database) args.push('-d', database);
      if (process.env.PSDOCTOR_SQL_USER) { args.push('-U', process.env.PSDOCTOR_SQL_USER); env.SQLCMDPASSWORD = process.env.PSDOCTOR_SQL_PASSWORD || ''; }
      else args.push('-E');
      for (const [k, v] of Object.entries(vars)) args.push('-v', `${k}=${v}`);
      return { command: process.env.PSDOCTOR_SQLCMD || 'sqlcmd', args, env };
    }
    function runSqlcmd(query, vars = {}, database = null) {
      if (hooks().sqlText) return Promise.resolve(hooks().sqlText(query, vars, database));
      return new Promise((resolve, reject) => {
        const { command, args, env } = sqlArgs(vars, database);
        const child = spawn(command, [...args, '-Q', query], { shell: false, windowsHide: true, env });
        const out = [], err = [];
        let size = 0, done = false;
        const timer = setTimeout(() => { if (!done) { done = true; try { child.kill(); } catch { /* đã thoát */ } reject(new Error('sqlcmd quá thời gian chờ')); } }, 30 * 60e3);
        timer.unref?.();
        child.stdout.on('data', (b) => { size += b.length; if (size > MAX_SQL_OUTPUT) { try { child.kill(); } catch { /* */ } if (!done) { done = true; reject(new Error('Kết quả sqlcmd vượt giới hạn bộ nhớ')); } return; } out.push(b); });
        child.stderr.on('data', (b) => err.push(b));
        child.on('error', (e) => { if (done) return; done = true; clearTimeout(timer); reject(e); });
        child.on('close', (code) => {
          if (done) return;
          done = true; clearTimeout(timer);
          if (code !== 0) { const e = new Error(clean(Buffer.concat(err).toString('utf8'), 700) || `sqlcmd thoát mã ${code}`); e.exitCode = code; return reject(e); }
          resolve(Buffer.concat(out).toString('utf8'));
        });
      });
    }
    function parseJsonOutput(out) { return parseSqlJson(out); }
    async function sqlJson(query, vars = {}, database = null) {
      if (hooks().sqlJson) return hooks().sqlJson(query, vars, database);
      return parseJsonOutput(await runSqlcmd(query.replace(/;?\s*$/, ';') + ` SELECT N'${JSON_SENTINEL}';`, vars, database));
    }
    async function sqlText(query, vars = {}, database = null) { return runSqlcmd(query, vars, database); }
    async function sqlExec(query, vars = {}, database = null) { await runSqlcmd(query, vars, database); }
    function hexVar(name) { return `CONVERT(nvarchar(max), CONVERT(varbinary(max), N'$(${name})', 1))`; }

    async function restoreDatabase(job) {
      if (hooks().restoreDatabase) return hooks().restoreDatabase(job);
      const backup = path.join(jobDir(job), job.source_name);
      const stagingDir = path.join(jobDir(job), 'staging');
      fs.mkdirSync(stagingDir, { recursive: true, mode: 0o700 });
      const listRaw = await sqlText(`SET NOCOUNT ON; DECLARE @p nvarchar(4000)=${hexVar('BackupHex')}; RESTORE FILELISTONLY FROM DISK=@p;`, { BackupHex: utf16Hex(backup) });
      const files = [];
      for (const line of listRaw.replace(/\r/g, '').split('\n')) {
        const p = line.split('|');
        if (p.length < 4) continue;
        const type = p[2].trim();
        if ((type === 'D' || type === 'L') && p[0].trim()) files.push({ logical: p[0].trim(), type });
      }
      if (!files.some((f) => f.type === 'D') || !files.some((f) => f.type === 'L')) throw new Error('Không đọc được danh sách data/log trong tệp .bak');
      if (files.some((f) => f.type !== 'D' && f.type !== 'L')) throw new Error('Bản sao lưu có loại tệp chưa hỗ trợ');
      const vars = { DbHex: utf16Hex(job.staging_db), BackupHex: utf16Hex(backup) };
      const params = ['@p_backup nvarchar(4000)'];
      const execParams = ['@p_backup=@backup'];
      let moves = '';
      files.forEach((f, i) => {
        const file = path.join(stagingDir, `f${i}.${f.type === 'L' ? 'ldf' : 'mdf'}`);
        vars[`Logical${i}Hex`] = utf16Hex(f.logical);
        vars[`File${i}Hex`] = utf16Hex(file);
        params.push(`@p_file${i} nvarchar(4000)`);
        execParams.push(`@p_file${i}=@file${i}`);
        moves += `SET @sql = @sql + N'MOVE ' + QUOTENAME(@logical${i}, '''') + N' TO @p_file${i}, ';
`;
      });
      const declarations = files.map((_, i) => `DECLARE @logical${i} nvarchar(128)=${hexVar(`Logical${i}Hex`)}; DECLARE @file${i} nvarchar(4000)=${hexVar(`File${i}Hex`)};`).join('\n');
      const sql = `
SET NOCOUNT ON;
DECLARE @db sysname=${hexVar('DbHex')};
IF DB_ID(@db) IS NOT NULL THROW 51001, 'Staging database already exists', 1;
DECLARE @backup nvarchar(4000)=${hexVar('BackupHex')};
${declarations}
DECLARE @sql nvarchar(max)=N'RESTORE DATABASE '+QUOTENAME(@db)+N' FROM DISK=@p_backup WITH ';
${moves}
SET @sql = @sql + N'RECOVERY, CHECKSUM, STATS=10';
DECLARE @params nvarchar(max)=N'${params.join(', ')}';
EXEC sys.sp_executesql @sql, @params, ${execParams.join(', ')};
`;
      await sqlExec(sql, vars);
      return { staging_db: job.staging_db, files: files.length };
    }
    async function dropStaging(job) {
      if (!job.staging_db || !safeStagingDb(job.staging_db)) return;
      if (hooks().dropStaging) return hooks().dropStaging(job);
      const sql = `
SET NOCOUNT ON;
DECLARE @db sysname=${hexVar('DbHex')};
IF DB_ID(@db) IS NOT NULL BEGIN
  DECLARE @sql nvarchar(max)=N'ALTER DATABASE '+QUOTENAME(@db)+N' SET SINGLE_USER WITH ROLLBACK IMMEDIATE; DROP DATABASE '+QUOTENAME(@db);
  EXEC sys.sp_executesql @sql;
END;`;
      await sqlExec(sql, { DbHex: utf16Hex(job.staging_db) });
    }
    async function readSourceSnapshot(job) {
      await restoreDatabase(job);
      const database = job.staging_db;
      if (!safeStagingDb(database)) throw new Error('Tên staging DB không hợp lệ');
      // Mỗi sqlcmd là một phiên mới: phải chọn staging bằng -d, nếu không sys.tables/INFORMATION_SCHEMA đọc master.
      const tables = await sqlJson(`
SELECT s.name AS [schema], t.name AS [name], SUM(p.rows) AS [rows]
FROM sys.tables t JOIN sys.schemas s ON s.schema_id=t.schema_id
LEFT JOIN sys.partitions p ON p.object_id=t.object_id AND p.index_id IN (0,1)
WHERE s.name=N'dbo' GROUP BY s.name,t.name ORDER BY t.name FOR JSON PATH, INCLUDE_NULL_VALUES`, {}, database);
      const cols = await sqlJson(`
SELECT TABLE_SCHEMA AS [schema], TABLE_NAME AS [table], COLUMN_NAME AS [column], DATA_TYPE AS [type], ORDINAL_POSITION AS [position]
FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA=N'dbo' ORDER BY TABLE_NAME, ORDINAL_POSITION FOR JSON PATH, INCLUDE_NULL_VALUES`, {}, database);
      const byTable = new Map();
      for (const c of cols) {
        const k = `${c.schema}\u0000${c.table}`;
        if (!byTable.has(k)) byTable.set(k, []);
        byTable.get(k).push({ name: c.column, type: c.type, position: c.position });
      }
      const cacheDir = path.join(jobDir(job), 'cache');
      fs.rmSync(cacheDir, { recursive: true, force: true });
      fs.mkdirSync(cacheDir, { mode: 0o700 });
      const meta = { tables: [] };
      for (let i = 0; i < tables.length; i++) {
        const t = tables[i];
        const key = `${t.schema}\u0000${t.name}`;
        const columns = byTable.get(key) || [];
        const rows = await sqlJson(`SET NOCOUNT ON; DECLARE @t sysname=${hexVar('TableHex')}; DECLARE @sql nvarchar(max)=N'SELECT * FROM [dbo].'+QUOTENAME(@t)+N' FOR JSON PATH, INCLUDE_NULL_VALUES'; EXEC sys.sp_executesql @sql;`, { TableHex: utf16Hex(t.name) }, database);
        const file = `t${i}.json.enc`;
        const plain = Buffer.from(JSON.stringify(rows), 'utf8');
        fs.writeFileSync(path.join(cacheDir, file), tenantCrypto.encryptBuffer(plain), { mode: 0o600, flag: 'wx' });
        meta.tables.push({ schema: t.schema, name: t.name, rows: Number(t.rows) || rows.length, columns, file, index: i });
        if (i % 10 === 0) patchJob(job.id, { stage: 'export', progress: Math.min(65, 15 + Math.round(i / Math.max(1, tables.length) * 50)) });
      }
      fs.writeFileSync(path.join(jobDir(job), 'snapshot.json'), JSON.stringify(meta), { mode: 0o600, flag: 'w' });
      return { ...meta, cacheDir };
    }
    function snapshotMeta(job) {
      const cached = snapshotCache.get(job.id);
      if (cached) return cached;
      const f = path.join(jobDir(job), 'snapshot.json');
      if (!fs.existsSync(f)) throw new Error('Không còn dữ liệu xem trước; hãy tải/khôi phục lại');
      const meta = JSON.parse(fs.readFileSync(f, 'utf8'));
      return { ...meta, jobCode: job.code, cacheDir: path.join(jobDir(job), 'cache') };
    }
    function tableRows(snapshot, table) {
      if (!table) return [];
      if (snapshot.data) return snapshot.data[table.name] || [];
      if (!table.file) return [];
      const file = path.join(snapshot.cacheDir || path.join(jobDir({ code: snapshot.jobCode }), 'cache'), table.file);
      const enc = fs.readFileSync(file);
      return JSON.parse(tenantCrypto.decryptBuffer(enc).toString('utf8'));
    }
    function rowsNamed(snapshot, name) {
      const t = snapshot.tables.find((x) => x.name.toLowerCase() === name.toLowerCase());
      return tableRows(snapshot, t).map(normRow);
    }
    function sourceCounts(snapshot) {
      const out = {};
      for (const t of snapshot.tables) out[t.name] = Number(t.rows) || 0;
      return out;
    }

    // ---- Mapping thuần: không ghi CSDL. Chạy ở preview và trước khi import.
    function buildPlan(snapshot, targetDb, jobId, actorId) {
      const data = {
        patients: rowsNamed(snapshot, 'Patients'),
        visits: rowsNamed(snapshot, 'Medical Record'),
        receipts: rowsNamed(snapshot, 'Banks Receipt Detail'),
        services: rowsNamed(snapshot, 'Services'),
      };
      const errors = [];
      let errorCount = 0;
      const skipped = {}, imported = { patients: 0, visits: 0, clinical_encounters: 0, fin_invoices: 0, fin_invoice_lines: 0 };
      const addError = (source_table, source_pk, source_code, reason) => {
        errorCount++;
        if (errors.length < 1000) errors.push({ phase: 'preview', source_table, source_pk: source_pk == null ? null : String(source_pk), source_code: source_code == null ? null : String(source_code), reason });
      };
      const targetCount = (t) => tableExists(targetDb, t) ? targetDb.get(`SELECT COUNT(*) n FROM ${qident(t)}`).n : 0;
      const target_counts = { patients: targetCount('patients'), visits: targetCount('visits'), clinical_encounters: targetCount('clinical_encounters'), fin_invoices: targetCount('fin_invoices') };
      const patientCodes = new Set(targetDb.all('SELECT code FROM patients WHERE code IS NOT NULL').map((x) => String(x.code)));
      const visitCodes = new Set(targetDb.all('SELECT code FROM visits WHERE code IS NOT NULL').map((x) => String(x.code)));
      const oldMap = new Map();
      for (const m of targetDb.all('SELECT * FROM psd_import_map')) oldMap.set(`${m.source_table}\u0000${m.source_pk}\u0000${m.target_table}`, m);
      const patients = [], visits = [], invoices = [], existingPatients = [];
      const patientByCode = new Map(), patientNameByCode = new Map(), sourcePatientCodes = new Set();
      const now = nowIso();
      const seenPatientCodes = new Set();
      for (let i = 0; i < data.patients.length; i++) {
        const r = data.patients[i];
        const pk = clean(r.rowid, 100) || String(i + 1);
        const code = clean(r.patientcode, 100);
        if (!code) { addError('Patients', pk, code, 'empty Patient Code'); continue; }
        sourcePatientCodes.add(code);
        if (seenPatientCodes.has(code)) { addError('Patients', pk, code, 'duplicate Patient Code'); continue; }
        seenPatientCodes.add(code);
        const old = oldMap.get(`Patients\u0000${pk}\u0000patients`);
        if (old && targetDb.get('SELECT 1 x FROM patients WHERE id=?', old.target_id)) {
          patientByCode.set(code, old.target_id);
          existingPatients.push({ code, id: old.target_id });
          const p = targetDb.get('SELECT full_name FROM patients WHERE id=?', old.target_id);
          if (p) patientNameByCode.set(code, p.full_name);
          bump(skipped, 'already_imported_patients'); continue;
        }
        if (patientCodes.has(code)) { addError('Patients', pk, code, 'target patient code already exists'); bump(skipped, 'patient_target_conflict'); continue; }
        const full = clean(r.patientname, 300) || '(không tên)';
        const dob = parseDate(r.patientbirthday), yearDob = dob ? null : parseYear(r.patientbirthyear);
        if (yearDob) bump(skipped, 'dob_year_only');
        const values = {
          code, full_name: full, dob: dob || yearDob, gender: gender(r.patientgender),
          phone: clean(r.patientmobile, 50) || null, email: clean(r.patientemail, 200) || null,
          address: clean(r.patientaddress, 1000) || null, allergy: clean(r.drallergy, 2000) || null,
          medical_history: clean(r.patientmedicalhistory, 4000) || null,
          created_at: parseDateTime(r.joinyear) || now,
        };
        patients.push({ source_pk: pk, source_code: code, note: yearDob ? 'dob=YYYY-01-01: source only has birth year' : null, values });
        patientCodes.add(code); patientByCode.set(code, null); patientNameByCode.set(code, full); imported.patients++;
      }
      const seenVisitCodes = new Set();
      for (let i = 0; i < data.visits.length; i++) {
        const r = data.visits[i];
        const pk = clean(r.rowid, 100) || String(i + 1);
        const code = clean(r.medicalrecordcode, 100), pcode = clean(r.patientcode, 100);
        if (seenVisitCodes.has(code)) { addError('Medical Record', pk, code, 'duplicate Medical Record Code'); continue; }
        if (code) seenVisitCodes.add(code);
        const old = oldMap.get(`Medical Record\u0000${pk}\u0000visits`);
        if (old && targetDb.get('SELECT 1 x FROM visits WHERE id=?', old.target_id)) { bump(skipped, 'already_imported_visits'); continue; }
        if (code && visitCodes.has(code)) { addError('Medical Record', pk, code, 'target visit code already exists'); bump(skipped, 'visit_target_conflict'); continue; }
        if (!patientByCode.has(pcode)) {
          const reason = sourcePatientCodes.has(pcode) ? 'patient was not imported (code conflict)' : 'patient not found';
          addError('Medical Record', pk, code, reason); bump(skipped, 'medical_record_orphan_patient'); continue;
        }
        const at = parseDateTime(r.postingdate) || now;
        const reason = clean(r.lydokham, 1000) || clean(r.symptomsname, 1000) || null;
        visits.push({
          source_pk: pk, source_code: code, patient_code: pcode,
          values: { code: code || null, patient_id: null, reason, status: 'done', visit_type: 'new', registered_at: at },
          encounter: {
            status: 'completed', reason, history: clean(r.symptomsname, 4000) || null,
            dx_primary_text: clean(r.diagnosisname, 2000) || null, conclusion: clean(r.advicename, 4000) || null,
            vitals: (() => { const v = {}; for (const k of ['mach', 'nhietdo', 'huyetap', 'huyetap2', 'chieucao', 'nangcao', 'bmi']) if (r[k] !== null && r[k] !== undefined && r[k] !== '') v[{ mach: 'Mach', nhietdo: 'Nhietdo', huyetap: 'Huyetap', huyetap2: 'Huyetap2', chieucao: 'Chieucao', nangcao: 'Nangcao', bmi: 'BMI' }[k]] = r[k]; return Object.keys(v).length ? JSON.stringify(v) : null; })(),
            created_at: at, completed_at: at,
          },
        });
        if (code) visitCodes.add(code); imported.visits++; imported.clinical_encounters++;
      }
      const serviceNames = new Map();
      for (const s of data.services) { const c = clean(s.servicecode, 100); if (c) serviceNames.set(c, clean(s.servicename, 500)); }
      const receipts = new Map();
      for (let i = 0; i < data.receipts.length; i++) {
        const r = data.receipts[i], pk = clean(r.rowid, 100) || String(i + 1), rc = clean(r.receiptcode, 100);
        if (!rc) { addError('Banks Receipt Detail', pk, rc, 'empty Receipt Code'); continue; }
        if (!receipts.has(rc)) receipts.set(rc, { patient: clean(r.patientcode, 100), date: parseDateTime(r.postingdate), lines: [] });
        const g = receipts.get(rc); if (!g.date && r.postingdate) g.date = parseDateTime(r.postingdate);
        g.lines.push({ pk, row: r });
      }
      let nextNumber = tableExists(targetDb, 'fin_invoices') ? (targetDb.get("SELECT COALESCE(MAX(number),0) n FROM fin_invoices WHERE symbol='PSDOCTOR'").n || 0) + 1 : 1;
      const usedNumbers = new Set(tableExists(targetDb, 'fin_invoices') ? targetDb.all("SELECT number FROM fin_invoices WHERE symbol='PSDOCTOR' AND number IS NOT NULL").map((x) => Number(x.number)) : []);
      const orphanReceiptPatients = new Set();
      for (const rc of [...receipts.keys()].sort()) {
        const g = receipts.get(rc);
        const old = oldMap.get(`Banks Receipt Detail\u0000receipt:${rc}\u0000fin_invoices`);
        if (old && targetDb.get('SELECT 1 x FROM fin_invoices WHERE id=?', old.target_id)) { bump(skipped, 'already_imported_invoices'); continue; }
        while (usedNumbers.has(nextNumber)) nextNumber++;
        let buyer = null;
        if (patientByCode.has(g.patient)) buyer = patientNameByCode.get(g.patient) || null;
        else if (g.patient) { buyer = `[${g.patient}]`; orphanReceiptPatients.add(g.patient); }
        const lines = g.lines.map(({ pk, row }, i) => {
          const sc = clean(row.servicecode, 100), qty = float(row.quantity) || 0, amount = int(row.amount) || 0;
          return { source_pk: `${rc}#${i + 1}`, values: { stt: i + 1, line_type: 'goods', name: serviceNames.get(sc) || sc || '(không mã)', unit: 'lần', qty, unit_price: qty ? Math.round(amount / qty) : amount, amount, vat_amount: 0 } };
        });
        const total = lines.reduce((s, x) => s + x.values.amount, 0);
        invoices.push({
          source_pk: `receipt:${rc}`, source_code: rc, note: g.patient ? `patient=${g.patient}` : null,
          values: { form_no: '1', symbol: 'PSDOCTOR', number: nextNumber, state: 'draft', buyer_name: buyer, payment_method: 'cash', total, vat_amount: 0, issued_at: g.date, created_at: g.date || now },
          lines,
        });
        usedNumbers.add(nextNumber); nextNumber++; imported.fin_invoices++; imported.fin_invoice_lines += lines.length;
      }
      skipped.orphan_receipt_patients = orphanReceiptPatients.size;
      return { errors, errorCount, skipped, imported, target_counts, patients, existingPatients, visits, invoices, data, snapshot, jobId, actorId };
    }
    function previewOf(job, snapshot, plan) {
      const byReason = {};
      for (const e of plan.errors) bump(byReason, e.reason);
      return {
        source: { name: job.original_name, size_bytes: job.size_bytes, sha256: job.sha256, tape: true },
        source_tables: snapshot.tables.length,
        source_counts: sourceCounts(snapshot),
        imported_estimate: plan.imported,
        skipped: plan.skipped,
        target_counts: plan.target_counts,
        errors: { total: plan.errorCount, by_reason: byReason, sample: plan.errors.slice(0, 100) },
        raw_tables: snapshot.tables.length,
        note: 'Chưa ghi vào CSDL đích. Xác nhận sẽ sao lưu CSDL đích rồi mới thêm dữ liệu; không cập nhật hoặc xóa dòng hiện có.',
      };
    }

    function insertDyn(targetDb, table, values, required = []) {
      const cols = columnsOf(targetDb, table);
      if (!cols.length) throw new Error(`Thiếu bảng đích ${table}`);
      for (const k of required) if (!cols.includes(k)) throw new Error(`Bảng ${table} thiếu cột ${k}`);
      const use = Object.keys(values).filter((k) => cols.includes(k));
      return targetDb.run(`INSERT INTO ${qident(table)}(${use.map(qident).join(',')}) VALUES (${use.map(() => '?').join(',')})`, ...use.map((k) => values[k])).id;
    }
    function rawTablePlan(snapshot, targetDb, jobId) {
      const existing = new Set(targetDb.all("SELECT name FROM sqlite_master WHERE type='table'").map((x) => String(x.name).toLowerCase()));
      return snapshot.tables.map((t, i) => {
        let base = safeRawName(t.name);
        if (base.length > 50) base = base.slice(0, 40) + '_' + sha256(t.name).slice(0, 8);
        let name = base;
        if (existing.has(name.toLowerCase())) name = `psd_${jobId}_${base}`.slice(0, 60);
        let n = 2;
        while (existing.has(name.toLowerCase())) name = `psd_${jobId}_${base}_${n++}`.slice(0, 60);
        existing.add(name.toLowerCase());
        const used = new Set();
        const columns = (t.columns || []).map((c) => ({ source: c.name, name: safeColumnName(c.name, used), type: sqlTypeOf(c.type), sqlType: c.type }));
        return { ...t, rawTable: name, columns, index: i };
      });
    }
    function applyPlan(targetDb, plan, snapshot, actorId) {
      if (!tableExists(targetDb, 'patients') || !tableExists(targetDb, 'visits') || !tableExists(targetDb, 'clinical_encounters')) throw new Error('CSDL đích thiếu bảng bệnh nhân/lượt khám');
      const errors = [...plan.errors];
      let errorCount = plan.errorCount;
      const addError = (source_table, source_pk, source_code, reason) => { errorCount++; if (errors.length < 1000) errors.push({ phase: 'import', source_table, source_pk, source_code, reason }); };
      const patientIds = new Map((plan.existingPatients || []).map((p) => [p.code, p.id]));
      for (const p of plan.patients) {
        try {
          const id = insertDyn(targetDb, 'patients', p.values, ['code', 'full_name']);
          patientIds.set(p.source_code, id);
          targetDb.run('INSERT INTO psd_import_map(job_id,source_table,source_pk,source_code,target_table,target_id,note) VALUES (?,?,?,?,?,?,?)', plan.jobId, 'Patients', p.source_pk, p.source_code, 'patients', id, p.note);
        } catch (e) {
          if (!/UNIQUE constraint/.test(e.message)) throw e;
          addError('Patients', p.source_pk, p.source_code, 'target patient code already exists');
        }
      }
      const visitIds = new Map();
      for (const v of plan.visits) {
        const pid = patientIds.get(v.patient_code);
        if (!pid) { addError('Medical Record', v.source_pk, v.source_code, 'patient was not imported'); continue; }
        try {
          const id = insertDyn(targetDb, 'visits', { ...v.values, patient_id: pid, created_by: actorId }, ['patient_id']);
          visitIds.set(v.source_code, id);
          targetDb.run('INSERT INTO psd_import_map(job_id,source_table,source_pk,source_code,target_table,target_id) VALUES (?,?,?,?,?,?)', plan.jobId, 'Medical Record', v.source_pk, v.source_code, 'visits', id);
          const enc = v.encounter;
          const eid = insertDyn(targetDb, 'clinical_encounters', { ...enc, visit_id: id, patient_id: pid }, ['visit_id', 'patient_id']);
          targetDb.run('INSERT INTO psd_import_map(job_id,source_table,source_pk,source_code,target_table,target_id) VALUES (?,?,?,?,?,?)', plan.jobId, 'Medical Record', v.source_pk, v.source_code, 'clinical_encounters', eid);
        } catch (e) {
          if (!/UNIQUE constraint/.test(e.message)) throw e;
          addError('Medical Record', v.source_pk, v.source_code, 'target visit code already exists');
        }
      }
      if (tableExists(targetDb, 'fin_invoices') && tableExists(targetDb, 'fin_invoice_lines')) {
        for (const inv of plan.invoices) {
          let id = null, number = inv.values.number;
          for (let attempt = 0; attempt < 10000; attempt++) {
            try { id = insertDyn(targetDb, 'fin_invoices', { ...inv.values, number, created_by: actorId }, ['symbol', 'total']); break; }
            catch (e) { if (!/UNIQUE constraint/.test(e.message)) throw e; number++; }
          }
          if (!id) { addError('Banks Receipt Detail', inv.source_pk, inv.source_code, 'cannot allocate invoice number'); continue; }
          targetDb.run('INSERT INTO psd_import_map(job_id,source_table,source_pk,source_code,target_table,target_id,note) VALUES (?,?,?,?,?,?,?)', plan.jobId, 'Banks Receipt Detail', inv.source_pk, inv.source_code, 'fin_invoices', id, inv.note);
          for (const line of inv.lines) {
            const lid = insertDyn(targetDb, 'fin_invoice_lines', { ...line.values, invoice_id: id }, ['invoice_id', 'name', 'amount']);
            targetDb.run('INSERT INTO psd_import_map(job_id,source_table,source_pk,source_code,target_table,target_id) VALUES (?,?,?,?,?,?)', plan.jobId, 'Banks Receipt Detail', line.source_pk, inv.source_code, 'fin_invoice_lines', lid);
          }
        }
      } else if (plan.invoices.length) addError('Banks Receipt Detail', null, null, 'target invoice tables are missing');
      // Giữ toàn bộ bảng nguồn dưới tên src_* (hoặc psd_<job>_* nếu đã có), không ghi đè bảng cũ.
      // shortcut: lỗi raw chỉ ghi vào psd_import_errors để không chặn mapping chính; đổi thành lỗi toàn job nếu cần all-or-nothing cả raw.
      const rawPlan = rawTablePlan(snapshot, targetDb, plan.jobId);
      for (const t of rawPlan) {
        let rows = [];
        try {
          rows = tableRows(snapshot, t);
          const cols = t.columns;
          if (!cols.length) { addError(t.name, null, null, 'source table has no columns'); continue; }
          targetDb.exec(`CREATE TABLE ${qident(t.rawTable)}(${cols.map((c) => `${qident(c.name)} ${c.type}`).join(',')})`);
          const stmt = targetDb.raw.prepare(`INSERT INTO ${qident(t.rawTable)}(${cols.map((c) => qident(c.name)).join(',')}) VALUES (${cols.map(() => '?').join(',')})`);
          for (const row of rows) stmt.run(...cols.map((c) => sqlValue(row[c.source], c.sqlType)));
          targetDb.run('INSERT INTO psd_import_table_map(job_id,source_schema,source_table,source_rows,raw_table,raw_rows) VALUES (?,?,?,?,?,?)', plan.jobId, t.schema || 'dbo', t.name, t.rows, t.rawTable, rows.length);
        } catch (e) {
          addError(t.name, null, null, 'raw copy failed: ' + publicError(e));
        }
      }
      for (const e of errors) targetDb.run('INSERT INTO psd_import_errors(job_id,phase,source_table,source_pk,source_code,reason) VALUES (?,?,?,?,?,?)', plan.jobId, e.phase || 'preview', e.source_table, e.source_pk, e.source_code, e.reason);
      return { imported: plan.imported, errors: errorCount, raw_tables: rawPlan.length };
    }

    async function createBackup(job, targetFile) {
      if (hooks().createBackup) return hooks().createBackup(job, targetFile);
      const dir = path.join(path.dirname(targetFile), 'backups');
      fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
      const base = `psdoctor-pre-import-${job.code}-${crypto.randomBytes(4).toString('hex')}`;
      const tmp = path.join(dir, `.${base}.plain.tmp`), out = path.join(dir, `${base}.db.enc`);
      try {
        db.run('VACUUM INTO ?', tmp);
        const plain = fs.readFileSync(tmp);
        if (plain.subarray(0, 15).toString('latin1') !== 'SQLite format 3') throw new Error('Bản sao lưu đích không phải SQLite hợp lệ');
        // shortcut: bản sao dùng khóa tenant (B1/AES-256-GCM) để không cần cấu hình mới; bổ sung khóa backup tách riêng khi có luồng khôi phục độc lập.
        const enc = tenantCrypto.encryptBuffer(plain);
        fs.writeFileSync(out, enc, { mode: 0o600, flag: 'wx' });
        return { filename: path.basename(out), sha256: sha256(enc), size_bytes: enc.length };
      } finally {
        try { fs.rmSync(tmp, { force: true }); } catch { /* dọn lần sau */ }
      }
    }

    async function runPrepare(jobId, stagingDb, actor) {
      const job0 = db.get('SELECT * FROM psd_import_jobs WHERE id=?', jobId);
      try {
        patchJob(jobId, { status: 'restoring', stage: 'restore', progress: 5, error: null });
        auditAs(actor, 'restore_start', jobId, { job: job0.code });
        const job = { ...job0, staging_db: stagingDb };
        const snapshot = hooks().sourceSnapshot ? await hooks().sourceSnapshot(job) : await readSourceSnapshot(job);
        snapshot.jobCode = job.code;
        snapshotCache.set(jobId, snapshot);
        if (!snapshot.data) fs.writeFileSync(path.join(jobDir(job), 'snapshot.json'), JSON.stringify({ tables: snapshot.tables, jobCode: job.code }), { mode: 0o600 });
        patchJob(jobId, { stage: 'preview', progress: 80 });
        const plan = buildPlan(snapshot, db, jobId, actor.id);
        const preview = previewOf(job, snapshot, plan);
        db.run('DELETE FROM psd_import_errors WHERE job_id=?', jobId);
        for (const e of plan.errors) db.run('INSERT INTO psd_import_errors(job_id,phase,source_table,source_pk,source_code,reason) VALUES (?,?,?,?,?,?)', jobId, 'preview', e.source_table, e.source_pk, e.source_code, e.reason);
        patchJob(jobId, { status: 'preview_ready', stage: 'preview_ready', progress: 100, preview_json: JSON.stringify(preview), error: null });
        auditAs(actor, 'preview_ready', jobId, { job: job.code, tables: snapshot.tables.length, errors: plan.errorCount, imported: plan.imported });
      } catch (e) {
        const msg = publicError(e);
        patchJob(jobId, { status: 'failed', stage: db.get('SELECT stage FROM psd_import_jobs WHERE id=?', jobId)?.stage || 'restore', error: msg, finished_at: nowIso() });
        auditAs(actor, 'job_failed', jobId, { job: job0.code, stage: 'prepare' });
      }
    }

    async function runImport(jobId, actor) {
      const job = db.get('SELECT * FROM psd_import_jobs WHERE id=?', jobId);
      let committed = false;
      try {
        const target = targetPath();
        if (job.target_path && path.resolve(job.target_path) !== target) throw new Error('CSDL đích đã đổi sau khi xem trước; hãy tạo job mới');
        patchJob(jobId, { status: 'importing', stage: 'backup', progress: 10, error: null });
        auditAs(actor, 'import_start', jobId, { job: job.code });
        const backup = await createBackup(job, target);
        patchJob(jobId, { backup_file: backup.filename, backup_sha256: backup.sha256, stage: 'import', progress: 35 });
        auditAs(actor, 'backup_before_import', jobId, { job: job.code, file: backup.filename, sha256: backup.sha256, size: backup.size_bytes });
        const snapshot = snapshotMeta(job);
        const targetDb = openDb(target, { crypto: tenantCrypto });
        let result;
        try {
          migrate(targetDb);
          targetDb.protectColumns();
          const plan = buildPlan(snapshot, targetDb, jobId, actor.id);
          targetDb.tx(() => {
            result = applyPlan(targetDb, plan, snapshot, actor.id);
            const done = targetDb.run("UPDATE psd_import_jobs SET status='done',stage='done',progress=100,result_json=?,finished_at=?,updated_at=? WHERE id=? AND status='importing'",
              JSON.stringify({ ...result, backup_file: backup.filename, backup_sha256: backup.sha256, imported_at: nowIso() }), nowIso(), nowIso(), jobId);
            if (done.changes !== 1) throw new Error('Job đổi trạng thái trong lúc import; đã hoàn tác');
          });
        } finally { try { targetDb.raw.close(); } catch { /* đã đóng */ } }
        committed = true;
        try { auditAs(actor, 'import_done', jobId, { job: job.code, imported: result.imported, errors: result.errors, raw_tables: result.raw_tables }); } catch { /* không làm sai trạng thái đã commit */ }
        snapshotCache.delete(jobId);
        try { fs.rmSync(path.join(jobDir(job), 'cache'), { recursive: true, force: true }); } catch { /* giữ cache nếu không xóa được */ }
        try { await dropStaging({ ...job, staging_db: job.staging_db }); } catch { try { auditAs(actor, 'staging_cleanup_failed', jobId, { job: job.code }); } catch { /* bỏ qua */ } }
      } catch (e) {
        if (committed) return; // dữ liệu đã vào đích; không báo failed giả
        const msg = publicError(e);
        patchJob(jobId, { status: 'failed', stage: 'import', error: msg, finished_at: nowIso() });
        auditAs(actor, 'job_failed', jobId, { job: job.code, stage: 'import' });
      }
    }

    // ---- Upload .bak theo phần. Tên thật do server sinh; tên người dùng chỉ để hiển thị.
    r.post('/api/psdoctor-import/jobs', ROLES, (q) => {
      const name = validateUploadName(q, q.body.name);
      const size = Number(q.body.size);
      if (!Number.isInteger(size) || size < 1) q.fail(400, 'Kích thước tệp không hợp lệ', { field: 'size' });
      if (size > MAX_BAK_BYTES) q.fail(413, `Tệp quá lớn (tối đa ${Math.round(MAX_BAK_BYTES / 1048576)} MB)`, { field: 'size' });
      const code = jobCode();
      const id = db.run('INSERT INTO psd_import_jobs(code,original_name,size_bytes,created_by) VALUES (?,?,?,?)', code, name, size, q.user.id).id;
      const job = db.get('SELECT * FROM psd_import_jobs WHERE id=?', id);
      try { jobDir(job, true); } catch (e) { db.run('DELETE FROM psd_import_jobs WHERE id=?', id); q.fail(500, 'Không tạo được thư mục lưu tệp'); }
      q.audit('create', 'psd_import_job', id, { job: code, size });
      return { id, code, parts: Math.ceil(size / PART_BYTES), part_size: PART_BYTES, max_bytes: MAX_BAK_BYTES, status: 'uploading' };
    });

    r.put('/api/psdoctor-import/jobs/:id/parts/:n', ROLES, (q) => {
      const job = getJob(q, q.params.id);
      if (job.status !== 'uploading') q.fail(409, 'Job không còn nhận phần tải lên');
      const n = Number(q.params.n);
      const parts = Math.ceil(job.size_bytes / PART_BYTES);
      if (!Number.isInteger(n) || n < 0 || n >= parts) q.fail(400, 'Số thứ tự phần không hợp lệ');
      const want = n < parts - 1 ? PART_BYTES : job.size_bytes - PART_BYTES * (parts - 1);
      const s = q.body.data;
      if (typeof s !== 'string' || !s.length || s.length % 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(s)) q.fail(400, 'Dữ liệu phần phải là base64');
      const buf = Buffer.from(s, 'base64');
      if (buf.length !== want || buf.toString('base64') !== s) q.fail(400, `Phần ${n} phải dài đúng ${want} byte`);
      const dir = path.join(jobDir(job), 'parts');
      fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
      fs.writeFileSync(path.join(dir, String(n).padStart(6, '0')), buf, { mode: 0o600 });
      db.run('INSERT OR REPLACE INTO psd_import_job_parts(job_id,n,size,sha256) VALUES (?,?,?,?)', job.id, n, buf.length, sha256(buf));
      const received = db.get('SELECT COALESCE(SUM(size),0) n FROM psd_import_job_parts WHERE job_id=?', job.id).n;
      patchJob(job.id, { received_bytes: received, progress: Math.min(99, Math.round(received / job.size_bytes * 100)) });
      return { ok: true, n, size: buf.length, received_bytes: received };
    }, { maxBody: 8e6 });

    r.post('/api/psdoctor-import/jobs/:id/complete', ROLES, async (q) => {
      const job = getJob(q, q.params.id);
      if (job.status !== 'uploading') q.fail(409, 'Job đã hoàn tất hoặc không còn nhận tải lên');
      const parts = Math.ceil(job.size_bytes / PART_BYTES);
      const rows = db.all('SELECT n,size FROM psd_import_job_parts WHERE job_id=? ORDER BY n', job.id);
      const have = new Set(rows.map((x) => x.n));
      const missing = Array.from({ length: parts }, (_, i) => i).filter((i) => !have.has(i));
      if (missing.length) q.fail(409, `Còn thiếu phần (${rows.length}/${parts})`, { missing });
      if (rows.reduce((s, x) => s + x.size, 0) !== job.size_bytes) q.fail(409, 'Tổng kích thước các phần không khớp');
      const dir = jobDir(job), tmp = path.join(dir, `upload-${crypto.randomBytes(6).toString('hex')}.tmp`);
      const sourceName = `source-${crypto.randomBytes(8).toString('hex')}.bak`;
      const sourcePath = path.join(dir, sourceName);
      const hash = crypto.createHash('sha256');
      let first = Buffer.alloc(0), total = 0, fh;
      try {
        fh = await fsp.open(tmp, 'wx', 0o600);
        for (let n = 0; n < parts; n++) {
          const b = await fsp.readFile(path.join(dir, 'parts', String(n).padStart(6, '0')));
          const expected = n < parts - 1 ? PART_BYTES : job.size_bytes - PART_BYTES * (parts - 1);
          if (b.length !== expected) throw new Error(`Phần ${n} sai kích thước`);
          if (!first.length) first = b.subarray(0, 4);
          hash.update(b); total += b.length; await fh.write(b);
        }
        await fh.sync(); await fh.close(); fh = null;
        if (total !== job.size_bytes) throw new Error('Tệp ghép sai kích thước');
        if (first.toString('latin1') !== 'TAPE') {
          fs.rmSync(tmp, { force: true });
          patchJob(job.id, { status: 'rejected', stage: 'validate', error: 'Tệp không có chữ ký TAPE của SQL Server backup', finished_at: nowIso() });
          q.audit('reject', 'psd_import_job', job.id, { job: job.code, reason: 'not_tape' });
          q.fail(400, 'Tệp không phải SQL Server backup (thiếu chữ ký TAPE)', { field: 'file' });
        }
        fs.renameSync(tmp, sourcePath);
        const digest = hash.digest('hex');
        db.run("UPDATE psd_import_jobs SET status='uploaded',stage='uploaded',progress=100,source_name=?,sha256=?,received_bytes=?,updated_at=? WHERE id=? AND status='uploading'",
          sourceName, digest, total, nowIso(), job.id);
        fs.rmSync(path.join(dir, 'parts'), { recursive: true, force: true });
        q.audit('upload', 'psd_import_job', job.id, { job: job.code, size: total, sha256: digest, tape: true });
        return { id: job.id, status: 'uploaded', sha256: digest, size_bytes: total, tape: true };
      } catch (e) {
        if (fh) try { await fh.close(); } catch { /* đã đóng */ }
        try { fs.rmSync(tmp, { force: true }); } catch { /* đã xóa */ }
        if (e?.status) throw e;
        q.fail(400, publicError(e));
      }
    });

    r.post('/api/psdoctor-import/jobs/:id/prepare', ROLES, (q) => {
      const job = getJob(q, q.params.id);
      if (!['uploaded', 'failed'].includes(job.status) || job.confirmed_at) q.fail(409, 'Job chưa sẵn sàng khôi phục/xem trước');
      const active = db.get("SELECT id FROM psd_import_jobs WHERE status IN ('restoring','importing') AND id<>?", job.id);
      if (active) q.fail(409, 'Đang có một job khôi phục/import khác; hãy chờ job đó xong');
      const stagingDb = `BonedocPsd_${job.id}_${crypto.randomBytes(4).toString('hex')}`;
      const changed = db.run("UPDATE psd_import_jobs SET status='restoring',stage='restore',progress=1,staging_db=?,target_path=?,error=NULL,updated_at=? WHERE id=? AND status IN ('uploaded','failed') AND confirmed_at IS NULL",
        stagingDb, targetPath(), nowIso(), job.id).changes;
      if (!changed) q.fail(409, 'Job đã được xử lý bởi yêu cầu khác');
      const actor = actorOf(q);
      setImmediate(() => { runPrepare(job.id, stagingDb, actor); });
      return { id: job.id, status: 'restoring', staging_db: stagingDb };
    });

    r.get('/api/psdoctor-import/jobs', ROLES, (q) => {
      const limit = Math.min(100, Math.max(1, Number(q.query.limit) || 50));
      return db.all('SELECT * FROM psd_import_jobs ORDER BY id DESC LIMIT ?', limit).map(jobView);
    });
    r.get('/api/psdoctor-import/jobs/:id', ROLES, (q) => jobView(getJob(q, q.params.id)));
    r.get('/api/psdoctor-import/jobs/:id/errors', ROLES, (q) => {
      const job = getJob(q, q.params.id);
      const limit = Math.min(500, Math.max(1, Number(q.query.limit) || 100));
      return db.all('SELECT id,phase,source_table,source_pk,source_code,reason,created_at FROM psd_import_errors WHERE job_id=? ORDER BY id LIMIT ?', job.id, limit);
    });

    r.post('/api/psdoctor-import/jobs/:id/confirm', ROLES, (q) => {
      const job = getJob(q, q.params.id);
      if (job.status !== 'preview_ready') q.fail(409, 'Chỉ xác nhận được job đã xem trước');
      if (q.body.confirm !== true) q.fail(400, 'Phải xác nhận rõ trước khi import', { field: 'confirm' });
      const active = db.get("SELECT id FROM psd_import_jobs WHERE status='importing' AND id<>?", job.id);
      if (active) q.fail(409, 'Đang có một job import khác');
      const changed = db.run("UPDATE psd_import_jobs SET status='importing',stage='backup',progress=1,confirmed_by=?,confirmed_at=?,updated_at=? WHERE id=? AND status='preview_ready'",
        q.user.id, nowIso(), nowIso(), job.id).changes;
      if (!changed) q.fail(409, 'Job đã được xác nhận bởi yêu cầu khác');
      const actor = actorOf(q);
      auditAs(actor, 'confirm_import', job.id, { job: job.code });
      setImmediate(() => { runImport(job.id, actor); });
      return { id: job.id, status: 'importing' };
    });
  },
};

_test.safeRawName = safeRawName;
_test.buildPlan = null; // buildPlan là closure theo tenant; mapping được kiểm qua API/job fixture.
_test.parseJsonOutput = parseSqlJson;