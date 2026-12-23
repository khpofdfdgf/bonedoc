// Đợt 9, nhóm QL: bộ chạy định kỳ của nền tảng (platform/modules/sched.js), sao lưu theo lịch (QL-24), báo cáo theo lịch gửi email (QL-20 / KT-28).
// Dựng nền tảng thật (tests/pa_helper.js). Không phụ thuộc giờ trong ngày: giờ chạy truyền vào bằng Date dựng sẵn (ngày hôm nay, giờ cố định)
// và dùng dịch vụ ctx.services.backup / ctx.services.reports của phòng khám trực tiếp.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const ENV_KEYS = ['CLINIC_KEY', 'DEV_OTP', 'PLATFORM_ADMIN_PASSWORD', 'SMS_PROVIDER', 'SCHED_OFF', 'CLINIC_BACKUP_KEY', 'PUBLIC_URL'];
const savedEnv = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));
const restoreEnv = () => { for (const k of ENV_KEYS) { if (savedEnv[k] === undefined) delete process.env[k]; else process.env[k] = savedEnv[k]; } };
process.env.SCHED_OFF = '1';   // không chạy bộ đếm giờ thật trong test; gọi runOnce / dịch vụ trực tiếp
process.env.CLINIC_BACKUP_KEY = 'b'.repeat(64);
delete process.env.SMS_PROVIDER; delete process.env.PUBLIC_URL;
const { startPA } = require('./pa_helper');
const sched = require('../platform/modules/sched');

let s, chu;
const TC = 'PKA';
const tdb = (fn, code = TC) => s.inClinic(code, (sv, db) => fn(db, sv));
const at = (h, m = 0, plusDays = 0) => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), d.getDate() + plusDays, h, m, 0, 0); };
const backupFiles = () => tdb((db) => db.all('SELECT * FROM adm_backups ORDER BY id'));
const mails = (tpl) => s.emailSvc(TC).mockOutbox().filter((x) => x.template === tpl);

test.before(async () => {
  s = await startPA({ clinics: [TC, 'PKB'] });
  chu = await s.staff(TC, 'chu');
  tdb((db) => db.run("UPDATE users SET email = 'chu@pka.vn' WHERE username = 'chu'"));
});
test.after(async () => { await s?.stop(); restoreEnv(); });

test('bộ chạy nền tảng: lỗi một phòng khám không chặn phòng khám khác; phòng khám đã đóng bị bỏ qua', async () => {
  const seen = [];
  const orig = {};
  const spy = (code, name, boom) => s.inClinic(code, (sv) => { orig[code + name] = sv[name]; sv[name] = { runDue: () => { seen.push(code + ':' + name); if (boom) throw new Error('hỏng ' + code); } }; });
  spy('PKA', 'backup', true); spy('PKA', 'reports', false); spy('PKB', 'backup', false); spy('PKB', 'reports', false);
  const out = sched.runOnce(s.p.tenants);
  assert.equal(out.tenants, 2);
  assert.deepEqual(out.errors.map((e) => [e.code, e.job]), [['PKA', 'backup']], 'chỉ một lỗi, ghi rõ phòng khám + việc');
  assert.match(out.errors[0].error, /hỏng PKA/);
  assert.deepEqual(seen.sort(), ['PKA:backup', 'PKA:reports', 'PKB:backup', 'PKB:reports'], 'việc báo cáo của PKA và cả PKB vẫn chạy');
  seen.length = 0;
  s.p.pdb.run("UPDATE tenants SET status = 'closed' WHERE code = 'PKB'");
  assert.equal(sched.runOnce(s.p.tenants).tenants, 1);
  assert.ok(!seen.some((x) => x.startsWith('PKB')), 'phòng khám đóng không bị gọi');
  s.p.pdb.run("UPDATE tenants SET status = 'active' WHERE code = 'PKB'");
  for (const c of ['PKA', 'PKB']) for (const n of ['backup', 'reports']) s.inClinic(c, (sv) => { sv[n] = orig[c + n]; });   // trả dịv vụ thật cho các test sau
});

test('bộ chạy: SCHED_OFF=1 không đặt bộ đếm giờ; pctx.sched.runOnce có sẵn', () => {
  const timers = [];
  const { setTimeout: st, setInterval: si } = global;
  global.setTimeout = (...a) => { timers.push('t'); return st(...a); };
  global.setInterval = (...a) => { timers.push('i'); return si(...a); };
  try {
    const pctx = { tenants: s.p.tenants, log: () => {} };
    sched.routes({}, pctx);
    assert.equal(timers.length, 0, 'tắt bằng SCHED_OFF');
    assert.equal(typeof pctx.sched.runOnce, 'function');
    process.env.SCHED_OFF = '0';
    sched.routes({}, pctx);
    assert.deepEqual(timers, ['t', 'i'], 'bật: một setTimeout + một setInterval (có unref)');
  } finally { global.setTimeout = st; global.setInterval = si; process.env.SCHED_OFF = '1'; }
});

test('QL-24: lịch sao lưu mặc định tắt; chỉ chủ đổi; kiểm tra đầu vào', async () => {
  const g = (await chu.get('/api/adm/backups/schedule')).data;
  assert.equal(g.enabled, false); assert.equal(g.mode, 'daily'); assert.equal(g.keep_n, 7);
  assert.equal(g.key_configured, true); assert.equal(g.owner_email, true); assert.equal(g.email_gate, true);
  assert.deepEqual(tdb((db, sv) => sv.backup.runDue(at(23, 30))), { enabled: false, ran: false, ok: null, pruned: 0, alerts: [] }, 'tắt thì không chạy');
  const ql = await s.staff(TC, 'quanly'), ad = await s.staff(TC, 'admin');
  assert.equal((await ql.put('/api/adm/backups/schedule', { enabled: true })).status, 403);
  assert.equal((await ad.put('/api/adm/backups/schedule', { enabled: true })).status, 403);
  assert.equal((await ql.get('/api/adm/backups/schedule')).status, 403);
  for (const b of [{ mode: 'weekly' }, { hour: 24 }, { hour: 1.5 }, { keep_n: 0 }, { keep_n: 91 }]) assert.equal((await chu.put('/api/adm/backups/schedule', b)).status, 400, JSON.stringify(b));
  delete process.env.CLINIC_BACKUP_KEY;
  assert.equal((await chu.put('/api/adm/backups/schedule', { enabled: true })).status, 409, 'chưa có khóa sao lưu: từ chối khi bật');
  process.env.CLINIC_BACKUP_KEY = 'b'.repeat(64);
  assert.equal(tdb((db) => db.get('SELECT enabled FROM adm_backup_schedule WHERE id = 1')?.enabled ?? 0), 0);
});

test('QL-24: đến hạn chạy đúng một lần mỗi mốc, giữ N bản tự động, không xóa bản tay', async () => {
  const manual = (await chu.post('/api/adm/backups')).data.filename;
  const put = await chu.put('/api/adm/backups/schedule', { enabled: true, mode: 'daily', hour: 23, keep_n: 2 });
  assert.equal(put.status, 200); assert.equal(put.data.enabled, true);
  assert.ok(tdb((db) => db.get("SELECT 1 FROM audit_log WHERE action = 'backup_schedule'")), 'ghi nhật ký đổi lịch');
  const run = (d) => tdb((db, sv) => sv.backup.runDue(d));
  assert.equal(run(at(10)).ran, false, 'chưa tới giờ trong ngày');
  const r1 = run(at(23, 30));
  assert.equal(r1.ran, true); assert.equal(r1.ok, true);
  assert.equal(run(at(23, 45)).ran, false, 'cùng mốc ngày: không chạy lần hai');
  assert.equal(backupFiles().filter((b) => b.auto === 1).length, 1);
  const auto = backupFiles().find((b) => b.auto === 1);
  assert.equal(auto.encrypted, 1); assert.equal(auto.created_by, null);
  assert.equal((await chu.post(`/api/adm/backups/${auto.id}/verify`)).data.ok, true, 'bản tự động giải mã / đối chiếu được như bản tay');
  assert.equal(run(at(23, 30, 1)).ran, true, 'ngày kế chạy lại');
  const r3 = run(at(23, 30, 2));
  assert.equal(r3.ran, true); assert.equal(r3.pruned, 1, 'giữ 2 bản tự động gần nhất');
  const rows = backupFiles();
  assert.equal(rows.filter((b) => b.auto === 1).length, 2);
  assert.ok(rows.some((b) => b.filename === manual), 'bản sao lưu tay không bị xóa');
  const list = (await chu.get('/api/adm/backups')).data;
  assert.equal(list.filter((f) => f.filename !== manual).length, 2, 'tệp bản cũ nhất đã xóa khỏi đĩa');
  const sch = (await chu.get('/api/adm/backups/schedule')).data;
  assert.equal(sch.auto_files.length, 2); assert.ok(sch.last_ok_at); assert.equal(sch.last_error, null);
  assert.equal((await chu.get('/api/adm/backups/status')).data.rpo_ok, true);
});

test('QL-24: mỗi giờ chạy mỗi giờ một lần', async () => {
  assert.equal((await chu.put('/api/adm/backups/schedule', { mode: 'hourly', keep_n: 5 })).status, 200);
  const run = (d) => tdb((db, sv) => sv.backup.runDue(d));
  const base = new Date(); base.setMinutes(10, 0, 0);
  assert.equal(run(base).ran, true);
  assert.equal(run(new Date(base.getTime() + 20 * 60e3)).ran, false, 'cùng giờ');
  assert.equal(run(new Date(base.getTime() + 61 * 60e3)).ran, true, 'giờ kế');
});

test('QL-24: sao lưu lỗi hoặc quá hạn -> cảnh báo trong phần mềm + email backup_alert cho chủ + đẩy trung tính; không gửi lặp trong ngày', async () => {
  const pushed = [];
  s.inClinic(TC, (sv) => { sv.push = { ...(sv.push || {}), toUsers: async (ids, msg) => { pushed.push({ ids, msg }); return 1; } }; });
  const ownerId = chu.me.id;
  // bản cũ nhất của lịch đã quá 2 giờ + khóa sao lưu biến mất giữa chừng
  tdb((db) => { db.run("UPDATE adm_backups SET created_at = datetime('now', '-5 hours')"); db.run("UPDATE adm_backup_schedule SET updated_at = datetime('now', '-6 hours'), last_key = NULL"); });
  const before = mails('backup_alert').length;
  delete process.env.CLINIC_BACKUP_KEY;
  const day = new Date(); day.setMinutes(30, 0, 0);
  const out = tdb((db, sv) => sv.backup.runDue(day));
  process.env.CLINIC_BACKUP_KEY = 'b'.repeat(64);
  assert.equal(out.ran, true); assert.equal(out.ok, false);
  const today = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`;
  const kinds = tdb((db) => db.all('SELECT kind FROM adm_alerts WHERE dedupe_key LIKE ?', `sched:%:${today}`).map((x) => x.kind)).sort();
  assert.deepEqual(kinds, ['backup_failed', 'backup_overdue']);
  const sent = mails('backup_alert').slice(before);
  assert.deepEqual(sent.map((m) => m.to), ['chu@pka.vn', 'chu@pka.vn']);
  assert.deepEqual(sent.map((m) => m.subject).sort(), ['Cảnh báo sao lưu: quá hạn sao lưu', 'Cảnh báo sao lưu: sao lưu lỗi']);
  for (const m of sent) assert.ok(!/CLINIC_BACKUP_KEY|backup-\d|\.enc/.test(m.text), 'thư không lộ tên tệp / khóa');
  assert.equal(pushed.length, 2); assert.deepEqual(pushed[0].ids, [ownerId]);
  assert.ok(!/BS|Nguyễn|\d{9}/.test(pushed[0].msg.body), 'thông báo đẩy trung tính');
  assert.equal((await chu.get('/api/adm/backups/status')).data.open_alerts >= 2, true, 'hiện trong trang Sao lưu');
  assert.ok((await chu.get('/api/adm/backups/schedule')).data.last_error);
  // lần quét sau trong cùng ngày: sự cố cũ không gửi lại
  tdb((db) => db.run("UPDATE adm_backup_schedule SET last_key = NULL"));
  delete process.env.CLINIC_BACKUP_KEY;
  const again = tdb((db, sv) => sv.backup.runDue(day));
  process.env.CLINIC_BACKUP_KEY = 'b'.repeat(64);
  assert.equal(again.ok, false); assert.deepEqual(again.alerts, []);
  assert.equal(mails('backup_alert').length - before, 2, 'không gửi lặp'); assert.equal(pushed.length, 2);
  // hết sự cố: chạy lại bình thường, xóa lỗi
  tdb((db) => db.run("UPDATE adm_backup_schedule SET last_key = NULL"));
  assert.equal(tdb((db, sv) => sv.backup.runDue(new Date(day.getTime() + 3600e3 * 2))).ok, true);
  assert.equal((await chu.get('/api/adm/backups/schedule')).data.last_error, null);
  // tắt lịch: dừng hẳn
  assert.equal((await chu.put('/api/adm/backups/schedule', { enabled: false })).status, 200);
  assert.equal(tdb((db, sv) => sv.backup.runDue(at(23, 30, 9))).ran, false);
});

// ---------- Báo cáo theo lịch ----------
const SECRET = 'Nguyễn Bí Mật Báo Cáo';
let tplId, schedId, ql, ad, bs;
test('QL-20 / KT-28: báo cáo theo lịch gửi email report_ready (tên báo cáo + đường dẫn, không số liệu), tệp lưu mã hóa 30 ngày', async () => {
  ql = await s.staff(TC, 'quanly'); ad = await s.staff(TC, 'admin'); bs = await s.staff(TC, 'bacsi');
  tdb((db) => {
    db.run("UPDATE users SET email = 'ql@pka.vn' WHERE username = 'quanly'"); db.run("UPDATE users SET email = 'ad@pka.vn' WHERE username = 'admin'");
    const pid = db.run("INSERT INTO patients(code, full_name, phone, dob, gender) VALUES ('BNQL1', ?, '0912345678', '1990-01-01', 'male')", SECRET).id;
    db.run("INSERT INTO visits(code, patient_id, status, registered_at, branch_id) VALUES ('VQL001', ?, 'done', ?, 1)", pid, new Date().toISOString().slice(0, 10) + ' 08:00:00');
  });
  tplId = (await chu.post('/api/adm/report-templates', { name: 'Lượt khám ngày', dataset: 'visits', columns: ['date', 'code', 'branch'], filters: { period: 'last_7d' }, shared: 1 })).data.id;
  assert.ok(tplId);
  const mk = await chu.post('/api/adm/report-schedules', { template_id: tplId, frequency: 'daily', hour: 8, recipients: [ql.me.id, ad.me.id, bs.me.id], format: 'csv' });
  assert.equal(mk.status, 200, JSON.stringify(mk.data)); schedId = mk.data.id;
  tdb((db) => db.run("UPDATE adm_report_schedules SET created_at = '2000-01-01 00:00:00'"));
  process.env.PUBLIC_URL = 'https://pk.example.vn';
  const before = mails('report_ready').length;
  const out = tdb((db, sv) => sv.reports.runDue(at(8, 30)));
  assert.equal(out.due, 1);
  const sent = mails('report_ready').slice(before);
  assert.deepEqual(sent.map((m) => m.to).sort(), ['ad@pka.vn', 'ql@pka.vn'], 'bác sĩ không có quyền xem tập dữ liệu nên bị bỏ');
  for (const m of sent) {
    assert.equal(m.subject, 'Báo cáo "Lượt khám ngày" đã sẵn sàng');
    assert.match(m.text, /https:\/\/pk\.example\.vn\/quan-ly#adm_reports\?run=\d+/);
    assert.ok(!m.text.includes(SECRET) && !m.text.includes('VQL001') && !m.text.includes('0912345678'), 'không kèm số liệu / người bệnh');
    assert.ok(!/Mã lượt khám|<table>/i.test(m.text), 'không đính kèm tệp');
  }
  assert.equal(tdb((db) => db.get("SELECT status FROM adm_report_outbox WHERE to_user_id = ?", ql.me.id).status), 'sent');
  const skipped = tdb((db) => db.get('SELECT status, reason FROM adm_report_runs WHERE recipient_id = ?', bs.me.id));
  assert.equal(skipped.status, 'skipped');
  // tệp lưu mã hóa (đọc thô: có tiền tố mã hóa, không có nội dung rõ), đọc qua db thì giải mã
  const raw = tdb((db) => db.raw.prepare('SELECT body FROM adm_report_outbox WHERE to_user_id = ?').get(ql.me.id).body);
  assert.ok(raw.startsWith('enc1:') && !raw.includes('VQL001'));
  const exp = tdb((db) => db.get('SELECT expires_at FROM adm_report_outbox WHERE to_user_id = ?', ql.me.id).expires_at);
  const days = (Date.parse(exp) - Date.now()) / 86400e3;
  assert.ok(days > 29.9 && days <= 30.01, 'lưu 30 ngày');
  delete process.env.PUBLIC_URL;
});

test('QL-20 / KT-28: người nhận mở tệp trong phần mềm đúng quyền; người khác, hết hạn, mất quyền thì bị chặn', async () => {
  const mine = (await ql.get('/api/adm/report-runs/mine')).data;
  assert.equal(mine.length, 1); assert.equal(mine[0].report, 'Lượt khám ngày'); assert.equal(mine[0].ready, true); assert.ok(!('body' in mine[0]));
  const id = mine[0].id;
  const f = await ql.get(`/api/adm/report-runs/${id}/file`);
  assert.equal(f.status, 200); assert.ok(f.data.includes('VQL001'));
  assert.equal((await ad.get(`/api/adm/report-runs/${id}/file`)).status, 404, 'người khác (kể cả admin) không mở được tệp của người nhận');
  assert.equal((await bs.get(`/api/adm/report-runs/${id}/file`)).status, 404);
  assert.deepEqual((await bs.get('/api/adm/report-runs/mine')).data, []);
  assert.ok(tdb((db) => db.get("SELECT 1 FROM audit_log WHERE action = 'export' AND entity = 'report_run' AND detail LIKE '%download%'")));
  // mất quyền: vai trò đổi sang thu ngân -> không tải được nữa
  tdb((db) => db.run("UPDATE users SET roles = 'cashier' WHERE id = ?", ql.me.id));
  const ql2 = await s.staff(TC, 'quanly');
  assert.equal((await ql2.get(`/api/adm/report-runs/${id}/file`)).status, 403);
  assert.deepEqual((await ql2.get('/api/adm/report-runs/mine')).data, []);
  tdb((db) => db.run("UPDATE users SET roles = 'manager' WHERE id = ?", ql.me.id));
  // hết hạn: 410 và dọn nội dung
  tdb((db) => db.run("UPDATE adm_report_outbox SET expires_at = '2000-01-01T00:00:00.000Z' WHERE run_id = ?", id));
  assert.equal((await ql.get(`/api/adm/report-runs/${id}/file`)).status, 410);
  tdb((db, sv) => sv.reports.runDue(at(7)));
  assert.equal(tdb((db) => db.raw.prepare('SELECT body FROM adm_report_outbox WHERE run_id = ?').get(id).body), '', 'quá hạn thì xóa nội dung');
});

test('QL-20 / KT-28: người nhận mất quyền hoặc khóa tài khoản thì bỏ, không gửi thư; chạy lại cùng kỳ không gửi trùng', async () => {
  tdb((db) => { db.run("UPDATE users SET roles = 'cashier' WHERE id = ?", ql.me.id); db.run('UPDATE users SET active = 0 WHERE id = ?', ad.me.id); });
  const before = mails('report_ready').length;
  const out = tdb((db, sv) => sv.reports.runDue(at(8, 30, 1)));
  assert.equal(out.due, 1);
  assert.equal(mails('report_ready').length, before, 'không còn người nhận hợp lệ: không có thư');
  const runs = tdb((db) => db.all("SELECT recipient_id, status, reason FROM adm_report_runs WHERE period_key = ?", `d:${(() => { const d = at(8, 30, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; })()}`));
  assert.equal(runs.length, 3); assert.ok(runs.every((x) => x.status === 'skipped' && x.reason));
  assert.equal(tdb((db, sv) => sv.reports.runDue(at(9, 0, 1))).due, 0, 'không gửi trùng cùng kỳ');
});
