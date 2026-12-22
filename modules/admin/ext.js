// Phần mở rộng module admin (phase ≤ 4): báo cáo doanh thu, báo cáo tồn kho và hạn dùng, cấu hình theo chi nhánh + xem trước mẫu in,
// danh mục dùng chung, diễn tập phục hồi, cảnh báo sao lưu. Xem docs/modules/admin.md.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const reportPdf = require('../_lib/report-pdf');
const { vnStamp } = require('../../core/time');

const DEFAULT_EXPIRY_WARN_DAYS = 90;    // cảnh báo lô sắp hết hạn trước 90 ngày (mặc định kinh doanh; adm_config.expiry_warn_days)
const DEFAULT_RPO_HOURS = 1, DEFAULT_RTO_HOURS = 4;   // mục tiêu RPO/RTO theo đặc tả QL-24
const CAT_RE = /^[a-z][a-z0-9_]{1,29}$/;
const CODE_RE = /^[A-Za-z0-9._\-/]{1,40}$/;
const csvCell = (v) => { let s = String(v ?? ''); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
const toCsv = (head, rows) => '\uFEFF' + [head.map(csvCell).join(','), ...rows.map(r => r.map(csvCell).join(','))].join('\r\n') + '\r\n';
const pad = (n) => String(n).padStart(2, '0');
const localDate = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const quarterOf = (d = new Date()) => `${d.getFullYear()}-Q${Math.floor(d.getMonth() / 3) + 1}`;
const tableExists = (db, n) => !!db.get("SELECT 1 FROM sqlite_master WHERE type IN ('table','view') AND name = ?", n);

function migrate(db) {
  db.exec(`
  CREATE TABLE IF NOT EXISTS adm_config_branch(branch_id INTEGER NOT NULL, key TEXT NOT NULL, value TEXT, updated_by INTEGER, updated_at TEXT DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY(branch_id, key));
  CREATE TABLE IF NOT EXISTS adm_catalog_items(
    id INTEGER PRIMARY KEY, catalog TEXT NOT NULL, code TEXT NOT NULL, name TEXT NOT NULL, extra TEXT, active INTEGER NOT NULL DEFAULT 1,
    deactivated_at TEXT, deactivated_reason TEXT, created_by INTEGER, created_at TEXT DEFAULT CURRENT_TIMESTAMP, UNIQUE(catalog, code));
  CREATE TABLE IF NOT EXISTS adm_catalog_versions(
    id INTEGER PRIMARY KEY, item_id INTEGER NOT NULL REFERENCES adm_catalog_items(id), name TEXT NOT NULL, extra TEXT, valid_from TEXT NOT NULL, created_by INTEGER, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
  CREATE INDEX IF NOT EXISTS ix_adm_catver ON adm_catalog_versions(item_id, valid_from);
  CREATE TRIGGER IF NOT EXISTS adm_catver_no_update BEFORE UPDATE ON adm_catalog_versions BEGIN SELECT RAISE(ABORT, 'adm_catalog_versions is append-only'); END;
  CREATE TRIGGER IF NOT EXISTS adm_catver_no_delete BEFORE DELETE ON adm_catalog_versions BEGIN SELECT RAISE(ABORT, 'adm_catalog_versions is append-only'); END;
  CREATE TABLE IF NOT EXISTS adm_restore_drills(
    id INTEGER PRIMARY KEY, quarter TEXT NOT NULL, backup_id INTEGER, filename TEXT, ok INTEGER NOT NULL, elapsed_ms INTEGER, integrity TEXT, patients INTEGER, audit_rows INTEGER,
    note TEXT, performed_by INTEGER, performed_at TEXT DEFAULT CURRENT_TIMESTAMP);
  CREATE TABLE IF NOT EXISTS adm_alerts(
    id INTEGER PRIMARY KEY, kind TEXT NOT NULL, severity TEXT NOT NULL DEFAULT 'high', message TEXT NOT NULL, channels TEXT, delivery TEXT,
    dedupe_key TEXT UNIQUE, created_at TEXT DEFAULT CURRENT_TIMESTAMP, acked_at TEXT, acked_by INTEGER);
  -- Lịch sao lưu tự động (QL-24, Đợt 9): một dòng; mặc định TẮT (dòng chưa có = tắt).
  CREATE TABLE IF NOT EXISTS adm_backup_schedule(
    id INTEGER PRIMARY KEY CHECK(id = 1), enabled INTEGER NOT NULL DEFAULT 0, mode TEXT NOT NULL DEFAULT 'daily', hour INTEGER NOT NULL DEFAULT 2, keep_n INTEGER NOT NULL DEFAULT 7,
    updated_by INTEGER, updated_at TEXT, last_key TEXT, last_run_at TEXT, last_ok_at TEXT, last_error TEXT);
  `);
  if (!db.all('PRAGMA table_info(adm_backups)').some(c => c.name === 'auto')) db.exec('ALTER TABLE adm_backups ADD COLUMN auto INTEGER NOT NULL DEFAULT 0');   // 1 = sao lưu theo lịch (được xóa khi quá số bản giữ)
}

function routes(r, ctx, H) {
  const { db, fail } = ctx;
  const { MGR, CONFIG_KEYS, CONFIG_SCHEMA, backupDir, backupKey, BACKUP_MAGIC, sha256File, prepBackupDir } = H;
  const cfgNum = (k, d) => Number(db.get('SELECT value FROM adm_config WHERE key = ?', k)?.value) || d;
  try { prepBackupDir(backupDir(), false); } catch { /* CSDL trong bộ nhớ hoặc thư mục chưa có: không có gì để dọn */ }   // B-2: khởi động thì dọn *.plain.tmp cũ

  // ================= Cảnh báo cho quản trị (mock email/Zalo; cần đăng ký nhà cung cấp thật) =================
  // B-10: alert_email nhận thư thật (mẫu backup_alert) qua cổng email nền tảng cho các loại cảnh báo sao lưu; chưa có cổng / gửi lỗi thì ghi rõ trong cột delivery.
  // delivery: 'email-sent' | 'mock-sent' (cổng mô phỏng) | 'email-failed' | 'not-sent' (chưa có cổng email, hoặc loại cảnh báo không gửi thư; chỉ có trong phần mềm) | 'no-recipient'.
  // shortcut: alert_zalo_phone chỉ được ghi nhận, chưa có cổng Zalo nên không gửi; nối cổng thật thì thêm ở đây.
  const MAIL_PROBLEM = { rpo_breach: 'quá hạn sao lưu', backup_overdue: 'quá hạn sao lưu', backup_failed: 'sao lưu lỗi', backup_verify_failed: 'kiểm tra bản sao lưu lỗi',
    drill_failed: 'diễn tập phục hồi lỗi', drill_due: 'chưa diễn tập phục hồi' };
  function alert(kind, message, { severity = 'high', dedupe, skipEmails = [] } = {}) {
    const to = ['alert_email', 'alert_zalo_phone'].map(k => db.get('SELECT value FROM adm_config WHERE key = ?', k)?.value).filter(Boolean);
    const channels = JSON.stringify(to.length ? to : ['(chưa cấu hình alert_email/alert_zalo_phone)']);
    const res = db.run('INSERT OR IGNORE INTO adm_alerts(kind, severity, message, channels, delivery, dedupe_key) VALUES (?,?,?,?,?,?)', kind, severity, String(message).slice(0, 500), channels, to.length ? 'not-sent' : 'no-recipient', dedupe ?? null);
    if (!res.changes) return null;
    const addr = String(db.get("SELECT value FROM adm_config WHERE key = 'alert_email'")?.value || '').trim().toLowerCase(), mail = ctx.platform?.services?.email;
    if (addr && MAIL_PROBLEM[kind] && mail && !skipEmails.includes(addr)) {
      let delivery = 'email-failed';
      try { const m = mail.send({ to: addr, template: 'backup_alert', vars: { clinic: clinicLabel(), problem: MAIL_PROBLEM[kind], time: vnTime(new Date()) } }, { tenant: ctx.tenant?.code ?? ctx.platform?.code, ref: `alert:${kind}` }); delivery = m.mock ? 'mock-sent' : 'email-sent'; }
      catch { /* cổng chưa cấu hình / địa chỉ sai: giữ 'email-failed', cảnh báo vẫn nằm trong phần mềm */ }
      db.run('UPDATE adm_alerts SET delivery = ? WHERE id = ?', delivery, res.id);
    }
    return res.id;
  }
  r.get('/api/adm/alerts', ['admin'], (q) => db.all('SELECT * FROM adm_alerts WHERE (? IS NULL OR acked_at IS NULL) ORDER BY id DESC LIMIT 200', q.query.open ? 1 : null));
  r.post('/api/adm/alerts/:id/ack', ['admin'], (q) => {
    if (!db.run('UPDATE adm_alerts SET acked_at = CURRENT_TIMESTAMP, acked_by = ? WHERE id = ? AND acked_at IS NULL', q.user.id, Number(q.params.id)).changes) fail(404, 'Không thấy cảnh báo chưa xử lý');
    q.audit('update', 'adm_alert', q.params.id); return { ok: true };
  });

  // ================= Sao lưu: trạng thái RPO/RTO, diễn tập phục hồi theo quý =================
  r.get('/api/adm/backups/status', ['owner'], () => {
    const last = db.get('SELECT created_at FROM adm_backups ORDER BY id DESC LIMIT 1');
    const rpo = cfgNum('backup_rpo_hours', DEFAULT_RPO_HOURS), rto = cfgNum('backup_rto_hours', DEFAULT_RTO_HOURS);
    const ageH = last ? Math.round((Date.now() - Date.parse(last.created_at.replace(' ', 'T') + 'Z')) / 3600e3 * 10) / 10 : null;
    const q = quarterOf(), drill = db.get('SELECT * FROM adm_restore_drills WHERE quarter = ? AND ok = 1 ORDER BY id DESC LIMIT 1', q);
    return { rpo_target_hours: rpo, rto_target_hours: rto, last_backup_at: last?.created_at ?? null, last_backup_age_hours: ageH, rpo_ok: ageH !== null && ageH <= rpo,
      quarter: q, drill_done: !!drill, last_drill: db.get('SELECT * FROM adm_restore_drills ORDER BY id DESC LIMIT 1') ?? null, open_alerts: db.get('SELECT COUNT(*) AS n FROM adm_alerts WHERE acked_at IS NULL').n,
      note: 'RPO ≤ 1 giờ cần bật lịch sao lưu mỗi giờ (mục Lịch sao lưu tự động) và bản sao ngoài site; chưa có PITR.' };
  });
  // Gọi theo lịch (mỗi giờ): quá hạn RPO thì tạo cảnh báo (mỗi giờ một lần), quá quý chưa diễn tập thì cảnh báo.
  r.post('/api/adm/backups/check', ['owner'], (q) => {
    const st = statusOf(), out = { rpo_ok: st.rpo_ok, alerts: [] };
    const hourKey = new Date().toISOString().slice(0, 13);
    if (!st.rpo_ok) { const id = alert('rpo_breach', `Bản sao lưu gần nhất ${st.last_backup_at ?? 'chưa có'} vượt mục tiêu RPO ${st.rpo_target_hours} giờ`, { dedupe: `rpo:${hourKey}` }); if (id) out.alerts.push(id); }
    if (!st.drill_done && new Date().getMonth() % 3 === 2) { const id = alert('drill_due', `Chưa có báo cáo diễn tập phục hồi quý ${st.quarter}`, { severity: 'medium', dedupe: `drill:${st.quarter}` }); if (id) out.alerts.push(id); }
    q.audit('backup_check', 'database', null, out); return out;
  });
  const statusOf = () => {
    const last = db.get('SELECT created_at FROM adm_backups ORDER BY id DESC LIMIT 1'), rpo = cfgNum('backup_rpo_hours', DEFAULT_RPO_HOURS);
    const ageH = last ? (Date.now() - Date.parse(last.created_at.replace(' ', 'T') + 'Z')) / 3600e3 : null;
    return { rpo_ok: ageH !== null && ageH <= rpo, last_backup_at: last?.created_at ?? null, rpo_target_hours: rpo, quarter: quarterOf(), drill_done: !!db.get('SELECT 1 FROM adm_restore_drills WHERE quarter = ? AND ok = 1', quarterOf()) };
  };
  // Diễn tập phục hồi: giải mã bản sao vào tệp tạm 0600, mở bằng SQLite, kiểm integrity_check và đếm bản ghi, đo thời gian, xóa tệp tạm.
  r.post('/api/adm/backups/:id/drill', ['owner'], (q) => {
    const row = db.get('SELECT * FROM adm_backups WHERE id = ?', Number(q.params.id)) || fail(404, 'Không thấy bản sao lưu');
    const t0 = Date.now(), rec = { ok: 0, integrity: null, patients: null, audit_rows: null, note: null };
    let tmp = null;
    try {
      const key = backupKey(), file = path.join(backupDir(), row.filename);
      if (!fs.existsSync(file)) throw new Error('Tệp sao lưu không còn trên đĩa');
      const buf = fs.readFileSync(file);
      if (row.sha256 && sha256File(buf) !== row.sha256) throw new Error('SHA-256 không khớp');
      if (!buf.subarray(0, BACKUP_MAGIC.length).equals(BACKUP_MAGIC)) throw new Error('Sai định dạng');
      const o = BACKUP_MAGIC.length, d = crypto.createDecipheriv('aes-256-gcm', key, buf.subarray(o, o + 12));
      d.setAAD(BACKUP_MAGIC); d.setAuthTag(buf.subarray(o + 12, o + 28));
      const plain = Buffer.concat([d.update(buf.subarray(o + 28)), d.final()]);
      tmp = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'clinic-drill-')), 'restore.db');
      fs.writeFileSync(tmp, plain, { mode: 0o600 });
      const { DatabaseSync } = require('node:sqlite'), x = new DatabaseSync(tmp, { readOnly: true });
      try {
        rec.integrity = x.prepare('PRAGMA integrity_check').get().integrity_check;
        rec.patients = x.prepare('SELECT COUNT(*) AS n FROM patients').get().n;
        rec.audit_rows = x.prepare('SELECT COUNT(*) AS n FROM audit_log').get().n;
      } finally { x.close(); }
      rec.ok = rec.integrity === 'ok' ? 1 : 0;
      if (!rec.ok) rec.note = 'integrity_check không đạt';
    } catch (e) { rec.note = String(e.message || e).slice(0, 300); }
    finally { if (tmp) { try { fs.rmSync(path.dirname(tmp), { recursive: true, force: true }); } catch { rec.note = (rec.note ? rec.note + '; ' : '') + 'không xóa được tệp tạm'; } } }
    const elapsed = Date.now() - t0;
    const { id } = db.run('INSERT INTO adm_restore_drills(quarter, backup_id, filename, ok, elapsed_ms, integrity, patients, audit_rows, note, performed_by) VALUES (?,?,?,?,?,?,?,?,?,?)',
      quarterOf(), row.id, row.filename, rec.ok, elapsed, rec.integrity, rec.patients, rec.audit_rows, rec.note, q.user.id);
    if (!rec.ok) alert('drill_failed', `Diễn tập phục hồi thất bại (${row.filename}): ${rec.note}`);
    q.audit('restore_drill', 'database', row.filename, { ok: !!rec.ok, elapsed_ms: elapsed });
    return { id, ok: !!rec.ok, quarter: quarterOf(), elapsed_ms: elapsed, rto_target_hours: cfgNum('backup_rto_hours', DEFAULT_RTO_HOURS), integrity: rec.integrity, patients: rec.patients, audit_rows: rec.audit_rows, note: rec.note };
  });
  r.get('/api/adm/backups/drills', ['owner'], () => db.all('SELECT * FROM adm_restore_drills ORDER BY id DESC LIMIT 100'));

  // ================= Sao lưu theo lịch (QL-24, Đợt 9) =================
  // Phòng khám chỉ được mở khi có yêu cầu, nên nền tảng gọi ctx.services.backup.runDue() định kỳ (platform/modules/sched.js).
  // Mặc định TẮT (kể cả dữ liệu cũ). Mỗi giờ / mỗi ngày lúc giờ chọn; giữ N bản tự động gần nhất (bản tay không bị xóa).
  // Dùng cùng định dạng và khóa với sao lưu tay (admin.js createBackup): CLINIC_BACKUP_KEY, AES-256-GCM.
  const MODES = ['hourly', 'daily'];
  const sched = () => { db.run('INSERT OR IGNORE INTO adm_backup_schedule(id) VALUES (1)'); return db.get('SELECT * FROM adm_backup_schedule WHERE id = 1'); };
  const sysAudit = (action, entity, id, detail) => { try { db.run('INSERT INTO audit_log(action, entity, entity_id, detail) VALUES (?,?,?,?)', action, entity, id == null ? null : String(id), JSON.stringify(detail ?? null)); } catch { /* nhật ký lỗi không được làm hỏng sao lưu */ } };
  const stamp = (d = new Date()) => `${localDate(d).replace(/-/g, '')}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
  const dbMs = (s) => Date.parse(String(s).replace(' ', 'T') + 'Z');
  const fileOk = (name, sha, key) => {   // đọc lại tệp: băm khớp, giải mã được, đúng tiêu đề SQLite
    const buf = fs.readFileSync(path.join(backupDir(), name));
    if (sha && crypto.createHash('sha256').update(buf).digest('hex') !== sha) return false;
    if (!buf.subarray(0, BACKUP_MAGIC.length).equals(BACKUP_MAGIC)) return false;
    const o = BACKUP_MAGIC.length, d = crypto.createDecipheriv('aes-256-gcm', key, buf.subarray(o, o + 12));
    d.setAAD(BACKUP_MAGIC); d.setAuthTag(buf.subarray(o + 12, o + 28));
    return Buffer.concat([d.update(buf.subarray(o + 28)), d.final()]).subarray(0, 15).toString('latin1') === 'SQLite format 3';
  };
  function makeAutoBackup() {
    const key = backupKey(), dir = backupDir();
    prepBackupDir(dir);
    const base = `backup-${stamp()}-${crypto.randomBytes(3).toString('hex')}`, filename = `${base}.enc`, full = path.join(dir, filename), tmp = path.join(dir, `${base}.plain.tmp`);
    let enc;
    try {
      db.run('VACUUM INTO ?', tmp);
      const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', key, iv);
      c.setAAD(BACKUP_MAGIC);
      const ct = Buffer.concat([c.update(fs.readFileSync(tmp)), c.final()]);
      enc = Buffer.concat([BACKUP_MAGIC, iv, c.getAuthTag(), ct]);
      fs.writeFileSync(full, enc, { mode: 0o600 });
    } finally { try { fs.rmSync(tmp, { force: true }); } catch { /* kiểm ở dưới */ } }
    if (fs.existsSync(tmp)) { try { fs.rmSync(full, { force: true }); } catch { /* */ } throw new Error('Không xóa được tệp tạm không mã hóa; đã hủy bản sao lưu'); }
    const sha = crypto.createHash('sha256').update(enc).digest('hex');
    const { id } = db.run('INSERT INTO adm_backups(filename, size_bytes, created_by, sha256, encrypted, auto) VALUES (?,?,NULL,?,1,1)', filename, enc.length, sha);
    sysAudit('backup', 'database', filename, { size: enc.length, sha256: sha, encrypted: true, auto: true });
    return { id, filename, sha, key };
  }
  const prune = (keep) => {
    let n = 0;
    for (const b of db.all('SELECT id, filename FROM adm_backups WHERE auto = 1 ORDER BY id DESC LIMIT -1 OFFSET ?', keep)) {
      if (/^backup-[0-9-]+-[0-9a-f]{6}\.enc$/.test(b.filename)) { try { fs.rmSync(path.join(backupDir(), b.filename), { force: true }); } catch { continue; } }
      db.run('DELETE FROM adm_backups WHERE id = ?', b.id); n++;
    }
    return n;
  };
  const clinicLabel = () => db.get("SELECT value FROM settings WHERE key = 'clinic_name'")?.value || ctx.tenant?.name || 'Phòng khám';
  const vnTime = (d) => { const s = vnStamp(d.toISOString()); return `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)} ${s.slice(11, 16)}`; };   // dd/mm/yyyy HH:MM giờ Việt Nam (core/time.js)
  // Báo sự cố sao lưu: cảnh báo trong phần mềm + email backup_alert cho chủ + thông báo đẩy trung tính. Mỗi loại sự cố một lần mỗi ngày (khóa dedupe).
  function notifyProblem(kind, problem, message, now) {
    const owners = db.all("SELECT id, email FROM users WHERE kind = 'owner' AND active = 1");
    const id = alert(kind, message, { dedupe: `sched:${kind}:${localDate(now)}`, skipEmails: owners.map(o => String(o.email || '').trim().toLowerCase()).filter(Boolean) });   // chủ đã nhận thư ở dưới: không gửi hai lần
    if (!id) return null;
    const mail = ctx.platform?.services?.email, sent = [];
    for (const o of owners) {
      if (!mail || !o.email) continue;
      try { mail.send({ to: o.email, template: 'backup_alert', vars: { clinic: clinicLabel(), problem, time: vnTime(now) } }, { tenant: ctx.tenant?.code ?? ctx.platform?.code, ref: `backup:${kind}:${localDate(now)}` }); sent.push(o.id); }
      catch { /* cổng email chưa có / quá hạn mức: không làm hỏng sao lưu; kết quả ghi ở cột delivery bên dưới */ }
    }
    if (owners.some(o => o.email)) db.run('UPDATE adm_alerts SET delivery = ? WHERE id = ?', !mail ? 'not-sent' : sent.length ? 'email-sent' : 'email-failed', id);   // B-9: gửi hỏng thì còn dấu vết trong phần mềm
    try { Promise.resolve(ctx.services.push?.toUsers(owners.map(o => o.id), { kind: 'backup', title: 'Sao lưu', body: 'Có cảnh báo về sao lưu. Mở phần mềm để xem.', ref: '#adm_backup' })).catch(() => {}); } catch { /* chưa bật thông báo đẩy */ }
    sysAudit('backup_alert', 'database', kind, { problem, emailed: sent.length });
    return id;
  }
  // Giờ chạy: mỗi giờ -> mỗi giờ một lần; mỗi ngày -> một lần sau giờ chọn (chạy bù nếu máy chủ tắt đúng giờ). Mỗi mốc chỉ thử MỘT lần (lỗi thì cảnh báo, thử lại ở mốc sau).
  function backupRunDue(now = new Date()) {
    const s = sched(), out = { enabled: !!s.enabled, ran: false, ok: null, pruned: 0, alerts: [] };
    if (!s.enabled) return out;
    const key = s.mode === 'hourly' ? `h:${localDate(now)}T${pad(now.getHours())}` : `d:${localDate(now)}`;
    if ((s.mode === 'hourly' || now.getHours() >= s.hour) && s.last_key !== key
      && db.run('UPDATE adm_backup_schedule SET last_key = ?, last_run_at = ? WHERE id = 1 AND last_key IS ?', key, now.toISOString(), s.last_key).changes) {
      out.ran = true;
      try {
        const b = makeAutoBackup();
        let verified = false;
        try { verified = fileOk(b.filename, b.sha, b.key); } catch { verified = false; }   // giải mã lỗi cũng là bản hỏng
        if (!verified) {
          // B-3: bản hỏng bị xóa và KHÔNG dọn bản cũ (nếu không, mỗi lần lỗi sẽ đẩy dần các bản tốt ra ngoài)
          try { fs.rmSync(path.join(backupDir(), b.filename), { force: true }); } catch { /* tệp còn lại cũng không bị prune xóa nhầm bản tốt */ }
          db.run('DELETE FROM adm_backups WHERE id = ?', b.id);
          out.ok = false; db.run('UPDATE adm_backup_schedule SET last_error = ? WHERE id = 1', 'kiểm tra bản sao lưu lỗi'); const a = notifyProblem('backup_verify_failed', 'kiểm tra bản sao lưu lỗi', `Bản sao lưu tự động ${b.filename} không giải mã / đối chiếu được; đã bỏ bản này và giữ nguyên các bản cũ`, now); if (a) out.alerts.push(a);
        } else {
          out.ok = true; db.run('UPDATE adm_backup_schedule SET last_ok_at = ?, last_error = NULL WHERE id = 1', now.toISOString());
          out.pruned = prune(s.keep_n);   // chỉ dọn sau khi bản mới đã được xác minh
        }
      } catch (e) {
        out.ok = false; const msg = String(e?.message || e).slice(0, 200);
        db.run('UPDATE adm_backup_schedule SET last_error = ? WHERE id = 1', msg);
        const a = notifyProblem('backup_failed', 'sao lưu lỗi', `Sao lưu tự động thất bại: ${msg}`, now); if (a) out.alerts.push(a);
      }
    }
    // Quá hạn: bản gần nhất (hoặc lúc bật lịch, nếu chưa có bản nào) cũ hơn 2 giờ (mỗi giờ) / 26 giờ (mỗi ngày).
    const last = db.get('SELECT created_at FROM adm_backups ORDER BY id DESC LIMIT 1')?.created_at, since = Math.max(last ? dbMs(last) : 0, s.updated_at ? dbMs(s.updated_at) : 0);
    if (since && now.getTime() - since > (s.mode === 'hourly' ? 2 : 26) * 3600e3) {
      const a = notifyProblem('backup_overdue', 'quá hạn sao lưu', `Chưa có bản sao lưu mới từ ${last ?? 'lúc bật lịch'} (lịch ${s.mode === 'hourly' ? 'mỗi giờ' : `mỗi ngày lúc ${s.hour} giờ`})`, now);
      if (a) out.alerts.push(a);
    }
    return out;
  }
  ctx.services.backup = { runDue: backupRunDue };
  const schedView = () => {
    const s = sched(), auto = db.all('SELECT filename FROM adm_backups WHERE auto = 1 ORDER BY id DESC LIMIT 100').map(x => x.filename);
    return { enabled: !!s.enabled, mode: s.mode, hour: s.hour, keep_n: s.keep_n, last_run_at: s.last_run_at, last_ok_at: s.last_ok_at, last_error: s.last_error, updated_at: s.updated_at, auto_files: auto,
      key_configured: /^[0-9a-fA-F]{64}$/.test(process.env.CLINIC_BACKUP_KEY || ''),
      owner_email: !!db.get("SELECT 1 FROM users WHERE kind = 'owner' AND active = 1 AND email IS NOT NULL AND email <> ''"), email_gate: !!ctx.platform?.services?.email,
      note: 'Máy chủ tự sao lưu theo lịch (không cần Task Scheduler). Máy chủ phải đang chạy; quá hạn hoặc lỗi sẽ có cảnh báo và email cho chủ phòng khám.' };
  };
  r.get('/api/adm/backups/schedule', ['owner'], () => schedView());
  r.put('/api/adm/backups/schedule', ['owner'], (q) => {
    const b = q.body || {}, old = sched();
    const enabled = b.enabled === undefined ? old.enabled : (b.enabled ? 1 : 0), mode = b.mode ?? old.mode, hour = Number(b.hour ?? old.hour), keep = Number(b.keep_n ?? old.keep_n);
    if (!MODES.includes(mode)) fail(400, 'Chu kỳ phải là mỗi giờ (hourly) hoặc mỗi ngày (daily)', { field: 'mode' });
    if (!Number.isInteger(hour) || hour < 0 || hour > 23) fail(400, 'Giờ sao lưu phải từ 0 đến 23', { field: 'hour' });
    if (!Number.isInteger(keep) || keep < 1 || keep > 90) fail(400, 'Số bản giữ lại phải từ 1 đến 90', { field: 'keep_n' });
    if (enabled) backupKey();   // bật lịch mà chưa có khóa sao lưu: từ chối ngay, không đợi tới giờ mới báo lỗi
    // Đổi lịch hoặc bật lại thì tính lại mốc (updated_at dùng để xét quá hạn) và cho phép chạy mốc hiện tại.
    db.run("UPDATE adm_backup_schedule SET enabled = ?, mode = ?, hour = ?, keep_n = ?, updated_by = ?, updated_at = datetime('now'), last_key = CASE WHEN ? = 1 AND enabled = 0 THEN NULL ELSE last_key END WHERE id = 1", enabled, mode, hour, keep, q.user.id, enabled);
    q.audit('backup_schedule', 'database', null, { enabled: !!enabled, mode, hour, keep_n: keep }); return schedView();
  });

  // ================= Cấu hình theo chi nhánh + xem trước mẫu in (QL-25) =================
  const branchOf = (q) => { const id = q.query.branch_id ?? q.body?.branch_id; if (id == null || id === '') return null; const b = db.get('SELECT * FROM branches WHERE id = ?', Number(id)); if (!b) fail(404, 'Không thấy chi nhánh'); return b; };
  const effective = (branchId) => {
    const g = Object.fromEntries(db.all('SELECT key, value FROM adm_config').map(x => [x.key, x.value]));
    const o = branchId ? Object.fromEntries(db.all('SELECT key, value FROM adm_config_branch WHERE branch_id = ?', branchId).map(x => [x.key, x.value])) : {};
    return Object.fromEntries(Object.keys(CONFIG_KEYS).map(k => [k, { value: o[k] ?? g[k] ?? '', source: k in o ? 'branch' : (k in g ? 'global' : 'default') }]));
  };
  r.get('/api/adm/config/effective', MGR, (q) => { const b = branchOf(q); return { branch_id: b?.id ?? null, values: effective(b?.id) }; });
  r.put('/api/adm/config/branch/:id', ['admin'], (q) => {   // ghi đè cấu hình cho một chi nhánh; value = null/'' để bỏ ghi đè
    const b = db.get('SELECT id FROM branches WHERE id = ?', Number(q.params.id)) || fail(404, 'Không thấy chi nhánh');
    if (!q.scope.canAdminBranch(b.id)) fail(403, 'Chi nhánh này không thuộc khu vực bạn quản trị');
    const before = {}, after = {}, next = {};
    // Kiểm hết các ô trước khi ghi (cùng bộ kiểm kiểu với PUT /api/adm/config, modules/setup/config-schema.js); '' = bỏ ghi đè
    for (const [k, v] of Object.entries(q.body || {})) {
      if (!CONFIG_KEYS[k]) fail(400, `Khóa cấu hình không hợp lệ: ${k}`);
      try { next[k] = v == null ? '' : CONFIG_SCHEMA.validate(k, v, CONFIG_KEYS[k]); } catch (e) { if (e.isConfigError) fail(400, e.message, { field: k }); throw e; }
    }
    for (const [k, s] of Object.entries(next)) {
      before[k] = db.get('SELECT value FROM adm_config_branch WHERE branch_id = ? AND key = ?', b.id, k)?.value ?? null;
      if (s === '') db.run('DELETE FROM adm_config_branch WHERE branch_id = ? AND key = ?', b.id, k);
      else db.run(`INSERT INTO adm_config_branch(branch_id, key, value, updated_by, updated_at) VALUES (?,?,?,?,CURRENT_TIMESTAMP)
        ON CONFLICT(branch_id, key) DO UPDATE SET value = excluded.value, updated_by = excluded.updated_by, updated_at = CURRENT_TIMESTAMP`, b.id, k, s, q.user.id);
      after[k] = s || null;
    }
    q.audit('update', 'config_branch', b.id, { before, after }); return { ok: true, values: effective(b.id) };
  });
  const TAGS = ['clinic_name', 'clinic_address', 'clinic_phone', 'clinic_email', 'kcb_code'];
  r.post('/api/adm/config/preview', ['admin', 'manager'], (q) => {   // trả văn bản thuần (UI phải escape khi hiển thị); không lưu gì
    const b = branchOf(q), cfg = effective(b?.id), pick = (k) => (q.body[k] !== undefined ? String(q.body[k]) : cfg[k].value);
    const ctxv = { ...Object.fromEntries(TAGS.map(k => [k, cfg[k].value])), branch_name: b?.name ?? '', date: localDate() };
    const fill = (t) => String(t).slice(0, 2000).replace(/\{(\w+)\}/g, (m, k) => (k in ctxv ? ctxv[k] : m));
    return { branch_id: b?.id ?? null, header: fill(pick('print_header')), footer: fill(pick('print_footer')), tags: Object.keys(ctxv) };
  });

  // ================= Danh mục dùng chung (QL-26) =================
  const item = (id) => db.get('SELECT * FROM adm_catalog_items WHERE id = ?', Number(id)) || fail(404, 'Không thấy mục danh mục');
  const asOf = (it, d) => { const v = db.get('SELECT name, extra, valid_from FROM adm_catalog_versions WHERE item_id = ? AND valid_from <= ? ORDER BY valid_from DESC, id DESC LIMIT 1', it.id, d); return v ? { ...it, name: v.name, extra: v.extra, version_from: v.valid_from } : null; };
  const dateOk = (d) => /^\d{4}-\d{2}-\d{2}$/.test(d || '') && !Number.isNaN(Date.parse(d));
  const view = (it, d) => { const x = d ? asOf(it, d) : { ...it }; return x && { ...x, extra: x.extra ? JSON.parse(x.extra) : null }; };
  function upsert(q, cat, row, { allowCreate = true } = {}) {   // dùng chung cho thêm tay và nhập hàng loạt; ném lỗi tiếng Việt
    const code = String(row.code ?? '').trim(), name = String(row.name ?? '').trim();
    if (!CODE_RE.test(code)) throw new Error('Mã không hợp lệ (1-40 ký tự chữ, số, . _ - /)');
    if (!name || name.length > 200) throw new Error('Thiếu tên hoặc tên quá dài (tối đa 200)');
    const extra = row.extra == null || row.extra === '' ? null : JSON.stringify(row.extra);
    if (extra && extra.length > 2000) throw new Error('Dữ liệu bổ sung quá dài');
    const from = row.effective_from || localDate();
    if (!dateOk(from)) throw new Error('Ngày hiệu lực phải có dạng YYYY-MM-DD');
    const ex = db.get('SELECT * FROM adm_catalog_items WHERE catalog = ? AND code = ?', cat, code);
    if (!ex) {
      if (!allowCreate) throw new Error('Mã chưa tồn tại');
      const { id } = db.run('INSERT INTO adm_catalog_items(catalog, code, name, extra, created_by) VALUES (?,?,?,?,?)', cat, code, name, extra, q.user.id);
      db.run('INSERT INTO adm_catalog_versions(item_id, name, extra, valid_from, created_by) VALUES (?,?,?,?,?)', id, name, extra, from, q.user.id);
      return { id, created: true };
    }
    if (ex.name === name && (ex.extra ?? null) === extra) return { id: ex.id, created: false, unchanged: true };
    // Sửa không ghi đè lịch sử: thêm phiên bản có hiệu lực từ ngày chỉ định; dữ liệu cũ tra theo as_of vẫn đúng tên cũ.
    db.run('INSERT INTO adm_catalog_versions(item_id, name, extra, valid_from, created_by) VALUES (?,?,?,?,?)', ex.id, name, extra, from, q.user.id);
    if (from <= localDate()) db.run('UPDATE adm_catalog_items SET name = ?, extra = ? WHERE id = ?', name, extra, ex.id);
    return { id: ex.id, created: false };
  }
  const catOf = (q) => CAT_RE.test(q.params.cat) ? q.params.cat : fail(400, 'Tên danh mục không hợp lệ (chữ thường, số, _)');
  r.get('/api/adm/catalogs', MGR, () => db.all('SELECT catalog, COUNT(*) AS items, SUM(active) AS active FROM adm_catalog_items GROUP BY catalog ORDER BY catalog'));
  r.get('/api/adm/catalogs/:cat/items', MGR, (q) => {
    const cat = catOf(q), d = q.query.as_of;
    if (d && !dateOk(d)) fail(400, 'as_of phải có dạng YYYY-MM-DD');
    const like = q.query.q ? `%${String(q.query.q).replace(/[%_]/g, '')}%` : null;
    return db.all('SELECT * FROM adm_catalog_items WHERE catalog = ? AND (? IS NULL OR active = ?) AND (? IS NULL OR code LIKE ? OR name LIKE ?) ORDER BY code LIMIT 1000',
      cat, q.query.active ?? null, q.query.active ?? null, like, like, like).map(i => view(i, d)).filter(Boolean);
  });
  r.post('/api/adm/catalogs/:cat/items', ['owner'], (q) => {
    const cat = catOf(q);
    try {
      const res = upsert(q, cat, q.body);
      if (!res.created) fail(409, 'Mã đã tồn tại; dùng PUT để sửa');
      q.audit('create', 'catalog_item', res.id, { catalog: cat, code: q.body.code }); return { id: res.id };
    } catch (e) { if (e.status) throw e; fail(400, e.message); }
  });
  r.put('/api/adm/catalogs/:cat/items/:id', ['owner'], (q) => {
    const cat = catOf(q), it = item(q.params.id);
    if (it.catalog !== cat) fail(404, 'Không thấy mục danh mục');
    try { upsert(q, cat, { code: it.code, name: q.body.name ?? it.name, extra: q.body.extra !== undefined ? q.body.extra : (it.extra ? JSON.parse(it.extra) : null), effective_from: q.body.effective_from }); }
    catch (e) { fail(400, e.message); }
    q.audit('update', 'catalog_item', it.id, { catalog: cat, effective_from: q.body.effective_from ?? null }); return { ok: true };
  });
  r.post('/api/adm/catalogs/:cat/items/:id/deactivate', ['owner'], (q) => {   // ngừng dùng, không xóa (mục đã dùng ở dữ liệu cũ vẫn tra cứu được)
    const it = item(q.params.id);
    if (!String(q.body.reason || '').trim()) fail(400, 'Cần lý do ngừng dùng');
    db.run('UPDATE adm_catalog_items SET active = 0, deactivated_at = CURRENT_TIMESTAMP, deactivated_reason = ? WHERE id = ?', String(q.body.reason).slice(0, 300), it.id);
    q.audit('deactivate', 'catalog_item', it.id, { reason: q.body.reason }); return { ok: true };
  });
  r.post('/api/adm/catalogs/:cat/items/:id/activate', ['owner'], (q) => {
    const it = item(q.params.id); db.run('UPDATE adm_catalog_items SET active = 1, deactivated_at = NULL, deactivated_reason = NULL WHERE id = ?', it.id);
    q.audit('activate', 'catalog_item', it.id); return { ok: true };
  });
  r.del('/api/adm/catalogs/:cat/items/:id', ['owner'], () => fail(409, 'Không xóa mục danh mục; chỉ ngừng dùng (POST .../deactivate)'));
  r.get('/api/adm/catalogs/:cat/items/:id/versions', MGR, (q) => { const it = item(q.params.id); return db.all('SELECT name, extra, valid_from, created_at FROM adm_catalog_versions WHERE item_id = ? ORDER BY valid_from DESC, id DESC', it.id); });
  // Nhập hàng loạt từ CSV (xuất từ Excel: UTF-8, dấu phẩy hoặc chấm phẩy): cột code,name[,extra_json]. Báo lỗi từng dòng; dòng đúng vẫn được nhập, trừ khi dry_run.
  function parseCsv(text) {
    const rows = []; let row = [], cell = '', inQ = false;
    const s = String(text).replace(/^\uFEFF/, '');
    const delim = (s.split('\n')[0].match(/;/g) || []).length > (s.split('\n')[0].match(/,/g) || []).length ? ';' : ',';
    for (let i = 0; i < s.length; i++) {
      const c = s[i];
      if (inQ) { if (c === '"') { if (s[i + 1] === '"') { cell += '"'; i++; } else inQ = false; } else cell += c; }
      else if (c === '"') inQ = true;
      else if (c === delim) { row.push(cell); cell = ''; }
      else if (c === '\n') { row.push(cell.replace(/\r$/, '')); rows.push(row); row = []; cell = ''; }
      else cell += c;
    }
    if (cell !== '' || row.length) { row.push(cell.replace(/\r$/, '')); rows.push(row); }
    return rows.filter(x => x.some(v => String(v).trim() !== ''));
  }
  r.post('/api/adm/catalogs/:cat/import', ['owner'], (q) => {
    const cat = catOf(q);
    if (typeof q.body.csv !== 'string' || !q.body.csv.trim()) fail(400, 'Thiếu nội dung csv');
    if (q.body.csv.length > 2e6) fail(413, 'Tệp quá lớn (tối đa 2 MB)');
    const rows = parseCsv(q.body.csv), head = rows.shift()?.map(h => h.trim().toLowerCase()) ?? [];
    if (!head.includes('code') || !head.includes('name')) fail(400, 'Dòng tiêu đề phải có cột code và name');
    const ci = (n) => head.indexOf(n), errors = [], seen = new Set(), dry = q.body.dry_run === true;
    let created = 0, updated = 0, unchanged = 0;
    const doImport = () => rows.forEach((cells, i) => {
      const line = i + 2, code = (cells[ci('code')] ?? '').trim();
      try {
        if (seen.has(code)) throw new Error('Mã trùng trong tệp');
        seen.add(code);
        let extra = null;
        if (ci('extra') >= 0 && (cells[ci('extra')] ?? '').trim()) { try { extra = JSON.parse(cells[ci('extra')]); } catch { throw new Error('Cột extra không phải JSON hợp lệ'); } }
        const row = { code, name: cells[ci('name')], extra, effective_from: ci('effective_from') >= 0 ? (cells[ci('effective_from')] || '').trim() || undefined : undefined };
        if (dry) { if (!CODE_RE.test(code)) throw new Error('Mã không hợp lệ'); if (!String(row.name ?? '').trim()) throw new Error('Thiếu tên'); return; }
        const res = upsert(q, cat, row);
        if (res.created) created++; else if (res.unchanged) unchanged++; else updated++;
      } catch (e) { errors.push({ line, code, error: e.message }); }
    });
    if (dry) doImport(); else db.tx(doImport);
    q.audit('import', 'catalog', cat, { created, updated, unchanged, errors: errors.length, dry_run: dry });
    return { dry_run: dry, rows: rows.length, created, updated, unchanged, errors };
  });
  r.get('/api/adm/catalogs/:cat/export', MGR, (q) => {
    const cat = catOf(q), rows = db.all('SELECT * FROM adm_catalog_items WHERE catalog = ? ORDER BY code', cat);
    q.audit('export', 'catalog', cat, { rows: rows.length });
    return q.file(toCsv(['code', 'name', 'extra', 'active'], rows.map(i => [i.code, i.name, i.extra ?? '', i.active])), 'text/csv; charset=utf-8', `danh-muc-${cat}.csv`);
  });

  // ================= Báo cáo doanh thu (QL-15) =================
  const dOk = (d) => /^\d{4}-\d{2}-\d{2}$/.test(d || '');
  const span = (q) => {
    const to = q.query.to || localDate(), from = q.query.from || to.slice(0, 8) + '01';
    if (!dOk(from) || !dOk(to) || from > to) fail(400, 'Khoảng ngày không hợp lệ (YYYY-MM-DD, từ ≤ đến)');
    return { from, to };
  };
  // Phạm vi khu vực (phần 'reports'): chỉ tính phiếu thu của chi nhánh người xem được cấp quyền. Chủ: tất cả.
  const scopedSrc = (q, base) => {
    if (q.scope.isOwner) return base;
    const ids = q.scope.branches('reports').map(Number).filter(Number.isInteger);   // số nguyên đã ép kiểu, nhúng thẳng vào SQL an toàn
    return `(SELECT * FROM ${base} WHERE receipt_id IN (SELECT id FROM fin_receipts WHERE COALESCE(branch_id, 1) IN (${ids.length ? ids.join(',') : 'NULL'})))`;
  };
  function revenueReport(from, to, q) {
    if (!tableExists(db, 'fin_payments')) return { available: false, from, to };
    const src = scopedSrc(q, tableExists(db, 'fin_payments_effective') ? 'fin_payments_effective' : 'fin_payments');
    const where = "kind IN ('pay','refund') AND substr(created_at,1,10) >= ? AND substr(created_at,1,10) <= ?";
    const net = "COALESCE(SUM(CASE WHEN kind = 'refund' THEN -amount ELSE amount END),0)";
    const by = (col, label) => db.all(`SELECT ${col} AS k, ${net} AS amount, COUNT(*) AS n FROM ${src} WHERE ${where} GROUP BY ${col} ORDER BY amount DESC`, from, to).map(x => ({ [label]: x.k, amount: x.amount, count: x.n }));
    const total = db.get(`SELECT ${net} AS s, COUNT(*) AS n FROM ${src} WHERE ${where}`, from, to);
    const shifts = db.all(`SELECT p.shift_id, p.cashier_id, u.full_name AS cashier, ${net.replace(/kind/g, 'p.kind').replace(/amount/g, 'p.amount')} AS amount,
        SUM(CASE WHEN p.method = 'cash' AND p.kind = 'pay' THEN p.amount WHEN p.method = 'cash' AND p.kind = 'refund' THEN -p.amount ELSE 0 END) AS cash,
        s.opened_at, s.closed_at, s.expected_cash, s.counted_cash, s.diff
      FROM ${src} p LEFT JOIN users u ON u.id = p.cashier_id LEFT JOIN fin_shifts s ON s.id = p.shift_id
      WHERE p.kind IN ('pay','refund') AND substr(p.created_at,1,10) >= ? AND substr(p.created_at,1,10) <= ? GROUP BY p.shift_id, p.cashier_id ORDER BY p.shift_id`, from, to);
    const rc = tableExists(db, 'fin_receipts') ? db.get(`SELECT COALESCE(SUM(patient_due),0) AS s FROM fin_receipts WHERE status = 'active' AND ${q.scope.sql('branch_id', 'reports').sql} AND substr(created_at,1,10) >= ? AND substr(created_at,1,10) <= ?`, ...q.scope.sql('branch_id', 'reports').params, from, to).s : null;
    return { available: true, from, to, source: src, total: total.s, payments: total.n, by_day: by('substr(created_at,1,10)', 'date').sort((a, b) => a.date.localeCompare(b.date)), by_method: by('method', 'method'), by_shift: shifts,
      // Đối chiếu: tiền thực thu so với tổng phiếu thu còn hiệu lực cùng kỳ (chênh lệch là công nợ/hoàn tiền/thu khác kỳ, cần xem chi tiết).
      reconcile: { receipts_due_total: rc, diff_vs_payments: rc === null ? null : total.s - rc } };
  }
  r.get('/api/adm/reports/revenue', ['manager'], (q) => { const { from, to } = span(q); q.audit('read', 'report_revenue', null, { from, to }); return revenueReport(from, to, q); });
  r.get('/api/adm/reports/revenue/export', ['manager'], (q) => {
    const { from, to } = span(q), rep = revenueReport(from, to, q);
    if (!rep.available) fail(409, 'Chưa có dữ liệu tài chính (fin_payments)');
    q.audit('export', 'report_revenue', null, { from, to });
    const rows = [...rep.by_day.map(x => ['Theo ngày', x.date, x.count, x.amount]), ...rep.by_method.map(x => ['Theo hình thức', x.method, x.count, x.amount]),
      ...rep.by_shift.map(x => ['Theo ca thu', `Ca ${x.shift_id ?? '-'} / ${x.cashier ?? ''}`, '', x.amount]), ['Tổng', `${from} → ${to}`, rep.payments, rep.total]];
    return q.file(toCsv(['Mục', 'Chỉ tiêu', 'Số giao dịch', 'Số tiền (VND)'], rows), 'text/csv; charset=utf-8', `doanh-thu-${from}-${to}.csv`);
  });

  // ================= Báo cáo tồn kho và hạn dùng (QL-18) =================
  function inventoryReport(q) {
    if (!tableExists(db, 'ph_stock_ledger') || !tableExists(db, 'ph_batches')) return { available: false };
    const { from, to } = span(q), branch = q.query.branch_id ? Number(q.query.branch_id) : null,
      brIds = (q.scope.isOwner ? db.all('SELECT id FROM branches').map(b => b.id) : q.scope.branches('pharmacy')).map(Number).filter(Number.isInteger).concat([-1]).join(','), warn = cfgNum('expiry_warn_days', DEFAULT_EXPIRY_WARN_DAYS), today = localDate();
    const rows = db.all(`SELECT d.id AS drug_id, d.code, d.name, d.unit,
        COALESCE(SUM(CASE WHEN substr(l.at,1,10) < ? THEN l.qty_change ELSE 0 END),0) AS opening,
        COALESCE(SUM(CASE WHEN substr(l.at,1,10) >= ? AND substr(l.at,1,10) <= ? AND l.qty_change > 0 THEN l.qty_change ELSE 0 END),0) AS qty_in,
        COALESCE(SUM(CASE WHEN substr(l.at,1,10) >= ? AND substr(l.at,1,10) <= ? AND l.qty_change < 0 THEN -l.qty_change ELSE 0 END),0) AS qty_out
      FROM drugs d JOIN ph_stock_ledger l ON l.drug_id = d.id AND (? IS NULL OR l.branch_id = ?) AND COALESCE(l.branch_id, 1) IN (${brIds}) GROUP BY d.id ORDER BY d.name`, from, from, to, from, to, branch, branch)
      .map(x => ({ ...x, closing: x.opening + x.qty_in - x.qty_out }));
    const onHand = new Map(db.all(`SELECT drug_id, SUM(qty_on_hand) AS q FROM ph_batches WHERE (? IS NULL OR branch_id = ?) AND COALESCE(branch_id, 1) IN (${brIds}) GROUP BY drug_id`, branch, branch).map(x => [x.drug_id, x.q]));
    const limit = localDate(new Date(Date.now() + warn * 86400e3));
    const batches = db.all(`SELECT b.id, b.drug_id, d.name AS drug, b.batch_no, b.expiry_date, b.qty_on_hand, b.status FROM ph_batches b JOIN drugs d ON d.id = b.drug_id
      WHERE b.qty_on_hand > 0 AND substr(b.expiry_date,1,10) <= ? AND (? IS NULL OR b.branch_id = ?) AND COALESCE(b.branch_id, 1) IN (${brIds}) ORDER BY b.expiry_date`, limit, branch, branch)
      .map(b => ({ ...b, flag: b.expiry_date.slice(0, 10) < today ? 'expired' : 'near_expiry', days_left: Math.round((Date.parse(b.expiry_date.slice(0, 10)) - Date.parse(today)) / 86400e3) }));
    // Khi kỳ báo cáo kết thúc từ hôm nay trở đi, tồn cuối kỳ phải bằng tồn thực tế các lô.
    const atEnd = to >= today;
    return { available: true, from, to, warn_days: warn, rows: rows.map(x => ({ ...x, on_hand_now: onHand.get(x.drug_id) ?? 0, matches_batches: atEnd ? Math.abs(x.closing - (onHand.get(x.drug_id) ?? 0)) < 1e-6 : null })), expiring: batches };
  }
  r.get('/api/adm/reports/inventory', ['manager'], (q) => { q.audit('read', 'report_inventory', null); return inventoryReport(q); });
  r.get('/api/adm/reports/inventory/export', ['manager'], (q) => {   // sổ kho tóm tắt theo mặt hàng (tồn đầu, nhập, xuất, tồn cuối); mẫu chính thức cần đối chiếu quy định
    const rep = inventoryReport(q);
    if (!rep.available) fail(409, 'Chưa có dữ liệu kho (ph_stock_ledger)');
    if (q.query.format === 'pdf') {   // cùng dữ liệu và phạm vi với CSV, thêm danh sách lô hết hạn / sắp hết hạn
      const branch = q.query.branch_id ? db.get('SELECT name FROM branches WHERE id = ?', Number(q.query.branch_id))?.name ?? `#${q.query.branch_id}` : null;
      const flag = { expired: 'Đã hết hạn', near_expiry: 'Sắp hết hạn' };
      const buf = reportPdf.make(fail, { title: 'Báo cáo tồn kho và hạn dùng', clinic: clinicLabel(), user: q.user,
        filters: [['Từ ngày', rep.from], ['Đến ngày', rep.to], ['Chi nhánh', branch], ['Cảnh báo hạn dùng trước', `${rep.warn_days} ngày`]],
        sections: [
          { title: 'Nhập - xuất - tồn theo mặt hàng', columns: [{ key: 'code', label: 'Mã thuốc', width: 2 }, { key: 'name', label: 'Tên', width: 5 }, { key: 'unit', label: 'ĐVT', width: 1.5 },
            { key: 'opening', label: 'Tồn đầu kỳ', type: 'num', width: 2 }, { key: 'qty_in', label: 'Nhập', type: 'num', width: 2 }, { key: 'qty_out', label: 'Xuất', type: 'num', width: 2 }, { key: 'closing', label: 'Tồn cuối kỳ', type: 'num', width: 2 }], rows: rep.rows },
          { title: 'Lô đã hết hạn hoặc sắp hết hạn', columns: [{ key: 'drug', label: 'Thuốc', width: 5 }, { key: 'batch_no', label: 'Số lô', type: 'text', width: 2.5 }, { key: 'expiry_date', label: 'Hạn dùng', type: 'date', width: 2.5 },
            { key: 'days_left', label: 'Còn (ngày)', type: 'num', width: 2 }, { key: 'qty_on_hand', label: 'Tồn', type: 'num', width: 2 }, { key: 'flag_text', label: 'Tình trạng', width: 2.5 }],
          rows: rep.expiring.map(b => ({ ...b, flag_text: flag[b.flag] ?? b.flag })) }],
        note: 'Sổ kho tóm tắt theo mặt hàng; mẫu sổ chính thức cần đối chiếu quy định hiện hành.' });
      q.audit('export', 'report_inventory', null, { from: rep.from, to: rep.to, format: 'pdf', rows: rep.rows.length + rep.expiring.length });
      return q.file(buf, 'application/pdf', `so-kho-${rep.from}-${rep.to}.pdf`);
    }
    q.audit('export', 'report_inventory', null, { from: rep.from, to: rep.to });
    return q.file(toCsv(['Mã thuốc', 'Tên', 'ĐVT', 'Tồn đầu kỳ', 'Nhập', 'Xuất', 'Tồn cuối kỳ'], rep.rows.map(x => [x.code, x.name, x.unit, x.opening, x.qty_in, x.qty_out, x.closing])), 'text/csv; charset=utf-8', `so-kho-${rep.from}-${rep.to}.csv`);
  });

  return { alert };
}

module.exports = { migrate, routes };
