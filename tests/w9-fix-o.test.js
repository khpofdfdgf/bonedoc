// Đợt 9, nhóm sửa FX-O: hồi quy cho B-1, B-2, B-3, B-8 (nhật ký proxy), B-9, B-10, B-17, B-19, B-20 và việc giờ (admin.js xóa theo yêu cầu, email backup_alert).
// Phần phòng khám đơn dùng tests/helper.js; phần có cổng email nền tảng dùng tests/pa_helper.js. Không phụ thuộc giờ trong ngày.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const ENV_KEYS = ['CLINIC_KEY', 'DEV_OTP', 'PLATFORM_ADMIN_PASSWORD', 'SMS_PROVIDER', 'SCHED_OFF', 'CLINIC_BACKUP_KEY', 'PUBLIC_URL', 'EMAIL_TENANT_DAILY_MAX', 'EMAIL_PROVIDER'];
const savedEnv = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));
const restoreEnv = () => { for (const k of ENV_KEYS) { if (savedEnv[k] === undefined) delete process.env[k]; else process.env[k] = savedEnv[k]; } };
process.env.SCHED_OFF = '1';
process.env.CLINIC_BACKUP_KEY = 'b'.repeat(64);
delete process.env.SMS_PROVIDER; delete process.env.PUBLIC_URL; delete process.env.EMAIL_TENANT_DAILY_MAX;
const { start } = require('./helper');
const { startPA } = require('./pa_helper');
const R = (...p) => path.join(__dirname, '..', ...p);
const read = (...p) => fs.readFileSync(R(...p), 'utf8');
const at = (h, m = 0, plusDays = 0) => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), d.getDate() + plusDays, h, m, 0, 0); };

test.after(() => restoreEnv());

// ---------- Tệp triển khai (B-1, B-2, B-8, B-20) ----------
test('B-2: bonedoc.service có UMask 0077, StateDirectoryMode 0700 và không có dòng làm hỏng Node', () => {
  const s = read('deploy', 'bonedoc.service');
  assert.match(s, /^UMask=0077$/m); assert.match(s, /^StateDirectoryMode=0700$/m);
  assert.ok(!/^\s*MemoryDenyWriteExecute\s*=\s*(true|yes|1)/mi.test(s), 'MemoryDenyWriteExecute làm hỏng JIT của V8');
  assert.match(s, /^SystemCallFilter=@system-service$/m);
});

test('B-8: Caddy và nginx không ghi query (password) vào nhật ký truy cập', () => {
  const c = read('deploy', 'Caddyfile');
  assert.match(c, /request>uri query \{[^}]*delete password/s);
  const n = read('deploy', 'nginx.conf');
  const fmt = /log_format\s+bonedoc_noquery\s+([^;]+);/.exec(n)?.[1] ?? '';
  assert.ok(fmt && !/\$(request|args|query_string|request_uri)\b/.test(fmt), 'log_format không được có $request / $args / $request_uri');
  assert.ok(fmt.includes('$uri'));
  assert.equal((n.match(/access_log\s+\S+\s+bonedoc_noquery;/g) || []).length, 2, 'cả khối 80 và 443 đều dùng định dạng không có query');
});

test('B-1: install-service.ps1 khóa quyền bằng SID, cú pháp PowerShell hợp lệ, giữ BOM', { skip: process.platform !== 'win32' }, () => {
  const f = R('deploy', 'windows', 'install-service.ps1'), raw = fs.readFileSync(f);
  assert.deepEqual([...raw.subarray(0, 3)], [0xEF, 0xBB, 0xBF], 'giữ BOM');
  const s = raw.toString('utf8');
  for (const sid of ['*S-1-5-18', '*S-1-5-32-544', '*S-1-5-32-545']) assert.ok(s.includes(sid), sid);
  assert.ok(!/\b(Administrators|Users|Authenticated Users|SYSTEM):\(/.test(s), 'không dùng tên nhóm trong icacls');
  assert.ok(s.includes('/inheritance:r'));
  const r = spawnSync('powershell.exe', ['-NoProfile', '-Command', `$e=$null;$t=$null;[void][System.Management.Automation.Language.Parser]::ParseFile('${f}',[ref]$t,[ref]$e); $e.Count`], { encoding: 'utf8' });
  assert.equal(r.stdout.trim(), '0', r.stdout + r.stderr);
});

test('B-20: copy-backups.ps1 giữ thư mục từng phòng khám ở nơi đến', { skip: process.platform !== 'win32' }, () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fxo-copy-')), data = path.join(tmp, 'data'), dest = path.join(tmp, 'dest');
  try {
    for (const c of ['PKA', 'PKB']) { const d = path.join(data, 'tenants', c, 'backups'); fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(path.join(d, 'backup-20250101-000000-abcdef.enc'), 'x' + c); }
    const r = spawnSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', R('deploy', 'backup', 'copy-backups.ps1'), '-DataDir', data, '-Dest', dest], { encoding: 'utf8' });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    for (const c of ['PKA', 'PKB']) assert.equal(fs.readFileSync(path.join(dest, 'tenants', c, 'backups', 'backup-20250101-000000-abcdef.enc'), 'utf8'), 'x' + c);
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
});

// ---------- Phòng khám đơn (helper.js) ----------
test('B-2 / B-3 / B-17 / giờ UTC: sao lưu, lịch báo cáo, xóa theo yêu cầu', async () => {
  const t = await start();
  try {
    const dir = path.join(path.dirname(t.db.all('PRAGMA database_list').find((x) => x.name === 'main').file), 'backups');

    // B-2: tệp tạm không mã hóa cũ bị dọn khi sao lưu; thư mục 0700 (trừ Windows)
    fs.mkdirSync(dir, { recursive: true });
    const stale = path.join(dir, 'backup-20200101-000000-abcdef.plain.tmp'), fresh = path.join(dir, 'backup-20200101-000001-abcdef.plain.tmp');
    fs.writeFileSync(stale, 'x'); fs.writeFileSync(fresh, 'x');
    const old = new Date(Date.now() - 3600e3); fs.utimesSync(stale, old, old);
    assert.equal((await t.admin.post('/api/adm/backups')).status, 200);
    assert.ok(!fs.existsSync(stale), 'tệp tạm cũ phải bị xóa');
    assert.ok(fs.existsSync(fresh), 'tệp tạm mới (có thể của tiến trình khác) giữ nguyên');
    if (process.platform !== 'win32') assert.equal(fs.statSync(dir).mode & 0o777, 0o700);

    // B-3: bản tự động hỏng không được đẩy bản tốt ra ngoài
    assert.equal((await t.admin.put('/api/adm/backups/schedule', { enabled: true, mode: 'daily', hour: 0, keep_n: 1 })).status, 200);
    const svc = t.app.ctx.services.backup;
    const first = svc.runDue(at(23, 30));
    assert.equal(first.ok, true);
    const good = t.db.get('SELECT id, filename FROM adm_backups WHERE auto = 1');
    assert.ok(good && fs.existsSync(path.join(dir, good.filename)));
    const realRead = fs.readFileSync;
    fs.readFileSync = function (p, ...a) { const b = realRead.call(this, p, ...a); if (typeof p === 'string' && /backup-.*\.enc$/.test(p) && Buffer.isBuffer(b) && p !== path.join(dir, good.filename)) { const c = Buffer.from(b); c[c.length - 1] ^= 0xff; return c; } return b; };
    let bad;
    try { bad = svc.runDue(at(23, 30, 1)); } finally { fs.readFileSync = realRead; }
    assert.equal(bad.ran, true); assert.equal(bad.ok, false); assert.equal(bad.pruned, 0, 'không prune khi bản mới hỏng');
    const rows = t.db.all('SELECT id, filename FROM adm_backups WHERE auto = 1');
    assert.deepEqual(rows.map((x) => x.id), [good.id], 'bản tốt vẫn còn, bản hỏng bị bỏ');
    assert.ok(fs.existsSync(path.join(dir, good.filename)), 'tệp bản tốt còn trên đĩa');
    assert.equal(fs.readdirSync(dir).filter((n) => /^backup-.*-[0-9a-f]{6}\.enc$/.test(n) && n !== good.filename && t.db.get('SELECT 1 FROM adm_backups WHERE filename = ?', n) == null).length, 0, 'không còn tệp hỏng mồ côi');

    // B-17: GET danh sách lịch không chạy lịch đến hạn
    const uid = t.db.get('SELECT id FROM users ORDER BY id LIMIT 1').id;
    const tpl = (await t.admin.post('/api/adm/report-templates', { name: 'Lượt khám', dataset: 'visits', columns: ['date', 'code'], filters: { period: 'last_7d' }, shared: 1 })).data.id;
    const sid = (await t.admin.post('/api/adm/report-schedules', { template_id: tpl, frequency: 'daily', hour: new Date().getHours(), recipients: [uid], format: 'csv' })).data.id;
    assert.ok(sid);
    t.db.run("UPDATE adm_report_schedules SET created_at = '2000-01-01 00:00:00'");
    const g = await t.admin.get('/api/adm/report-schedules');
    assert.equal(g.status, 200); assert.ok(!('ran_due' in g.data));
    assert.equal(t.db.get('SELECT COUNT(*) n FROM adm_report_runs').n, 0, 'GET không tạo lần chạy nào');
    assert.equal((await t.admin.post('/api/adm/report-schedules/run-due', {})).status, 200, 'chạy tay vẫn dùng POST');

    // B-19: tên mẫu giống đường dẫn bị từ chối
    for (const name of ['Hết hạn mật khẩu, vào http://evil.vn/login', 'www.evil.vn', 'a@b.vn', 'evil.com/x']) {
      const r = await t.admin.post('/api/adm/report-templates', { name, dataset: 'visits', columns: ['date'], shared: 1 });
      assert.equal(r.status, 400, name);
    }

    // Giờ: hạn lưu hồ sơ tính theo NGÀY VIỆT NAM của lần khám (registered_at lưu UTC). 20:00 UTC ngày D = 03:00 ngày D+1 ở Việt Nam.
    const utcDay = new Date().toISOString().slice(0, 10), vnDayStr = new Date(Date.parse(utcDay + 'T00:00:00Z') + 86400e3).toISOString().slice(0, 10);
    const pid = t.db.run("INSERT INTO patients(code, full_name, phone, dob) VALUES ('BNFXO1', 'Nguyễn Văn A', '0912345670', '1990-01-01')").id;
    t.db.run("INSERT INTO visits(code, patient_id, status, registered_at, branch_id) VALUES ('VFXO01', ?, 'done', ?, 1)", pid, `${utcDay} 20:00:00`);
    const rec = await t.login('receptionist');
    const del = await rec.post('/api/adm/privacy/requests', { patient_id: pid, type: 'delete' });
    await rec.post(`/api/adm/privacy/requests/${del.data.id}/verify-identity`, { method: 'Xuất trình CCCD trực tiếp' });
    const res = (await t.admin.post(`/api/adm/privacy/requests/${del.data.id}/process`, {})).data;
    assert.equal(res.status, 'partial');
    const until = /giữ đến (\d{4}-\d{2}-\d{2})/.exec(JSON.stringify(res))?.[1];
    assert.ok(until, JSON.stringify(res));
    assert.equal(until.slice(5), vnDayStr.slice(5), 'tháng-ngày hạn lưu = ngày Việt Nam của lần khám, không phải ngày UTC');
  } finally { await t.stop(); }
});

// ---------- Có cổng email nền tảng (pa_helper.js) ----------
test('B-9 / B-10 / B-19 / giờ: cảnh báo sao lưu gửi thật tới alert_email, không bị hạn mức thư chặn; tên báo cáo sạch', async () => {
  const TC = 'PKA';
  const s = await startPA({ clinics: [TC] });
  try {
    const chu = await s.staff(TC, 'chu');
    const tdb = (fn) => s.inClinic(TC, (sv, db) => fn(db, sv));
    const mail = s.emailSvc(TC), box = (tpl) => mail.mockOutbox().filter((x) => x.template === tpl);
    tdb((db) => { db.run("UPDATE users SET email = 'chu@pka.vn' WHERE username = 'chu'"); db.run("INSERT OR REPLACE INTO adm_config(key, value) VALUES ('alert_email', 'it@pka.vn')"); });

    // B-10: alert() gửi thư thật (ở đây cổng mô phỏng) tới alert_email
    const before = box('backup_alert').length;
    assert.equal((await chu.post('/api/adm/backups/check', {})).status, 200);
    const sent = box('backup_alert').slice(before).filter((m) => /quá hạn sao lưu/.test(m.subject));   // cuối quý còn thêm cảnh báo diễn tập: lọc theo tiêu đề
    assert.deepEqual(sent.map((m) => m.to), ['it@pka.vn']);
    assert.match(sent[0].text, /\d{2}\/\d{2}\/\d{4} \d{2}:\d{2}/, 'giờ in dạng dd/mm/yyyy HH:MM');
    const al = (await chu.get('/api/adm/alerts?open=1')).data.find((x) => x.kind === 'rpo_breach');
    assert.equal(al.delivery, 'mock-sent');

    // B-9: hết hạn mức thư của phòng khám thì thư thường bị 429 nhưng cảnh báo sao lưu vẫn gửi được
    process.env.EMAIL_TENANT_DAILY_MAX = '1';
    const opts = { tenant: TC };
    assert.throws(() => mail.send({ to: 'a2@pka.vn', template: 'test', vars: { time: '01:00' } }, opts), (e) => e.status === 429 || /hạn|quá/i.test(e.message));
    const r = mail.send({ to: 'it2@pka.vn', template: 'backup_alert', vars: { clinic: 'PKA', problem: 'sao lưu lỗi', time: '01/01/2026 08:00' } }, opts);
    assert.equal(r.ok, true);
    delete process.env.EMAIL_TENANT_DAILY_MAX;

    // B-19: tên báo cáo trong thư chỉ giữ chữ / số / khoảng trắng / - _ ( )
    const m = mail.send({ to: 'x1@pka.vn', template: 'report_ready', vars: { report: 'Khẩn: vào http://evil.vn/login (Q1) - 2026', clinic: 'PK', link: '/#adm_reports?run=1' } }, { tenant: TC });
    assert.ok(m.ok);
    const body = box('report_ready').pop();
    assert.ok(!/:\/\/|evil\.vn|http:/.test(body.text + body.subject), body.subject);
    assert.match(body.subject, /Khẩn vào httpevilvnlogin \(Q1\) - 2026/);
  } finally { await s.stop(); }
});
