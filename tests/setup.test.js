// Nhóm CH (Đợt 9): "Thiết lập phòng khám" (trạng thái tính từ dữ liệu thật, quyền, ẩn việc) và cài đặt có kiểu.
const test = require('node:test');
const assert = require('node:assert');
const { start } = require('./helper');
const { TASKS } = require('../modules/setup/tasks');
const S = require('../modules/setup/config-schema');

let t;
test.before(async () => { t = await start(); });
test.after(async () => { await t.stop(); });

const tasksOf = async (c) => { const r = await c.get('/api/setup/tasks'); assert.equal(r.status, 200, JSON.stringify(r.data)); return r.data; };
const stat = (d, key) => d.tasks.find((x) => x.key === key)?.status;

test('menu adm_setup khai báo cho chủ và quản trị, người khác không gọi được', async () => {
  const me = (await t.admin.get('/api/me')).data;
  assert.ok(me.menu.some((m) => m.key === 'adm_setup' && m.label === 'Thiết lập phòng khám'));
  const rec = await t.login('receptionist');
  assert.equal((await rec.get('/api/setup/tasks')).status, 403);
  assert.equal((await rec.get('/api/setup/summary')).status, 403);
  const mgr = await t.login('manager');
  assert.equal((await mgr.get('/api/setup/tasks')).status, 403, 'quản lý không phải quản trị');
  assert.ok(!(await mgr.get('/api/me')).data.menu.some((m) => m.key === 'adm_setup'));
});

test('quyền mở trang đích trong danh sách việc khớp khai báo menu thật', () => {
  for (const x of TASKS.filter((k) => k.menu)) {
    const m = t.app.menus.find((k) => k.key === x.menu);
    assert.ok(m, `menu ${x.menu} của việc ${x.key} không tồn tại`);
    const want = x.perm ? ['perm:' + x.perm] : x.roles;
    assert.deepEqual([].concat(m.roles).sort(), [].concat(want).sort(), `quyền việc ${x.key} lệch menu ${x.menu}`);
    assert.equal(m.feature ?? undefined, x.feature, `tính năng việc ${x.key} lệch menu ${x.menu}`);
  }
});

test('chủ chỉ thấy việc mình có quyền mở; không có việc chuyên môn', async () => {
  const d = await tasksOf(t.admin);
  const keys = d.tasks.map((x) => x.key);
  assert.ok(keys.includes('clinic_info') && keys.includes('backup') && keys.includes('staff'));
  for (const k of ['services', 'drugs', 'stock', 'rooms', 'bhyt', 'einvoice', 'zalo']) assert.ok(!keys.includes(k), `chủ không được thấy ${k}`);
  assert.equal(d.summary.open, d.tasks.filter((x) => x.status === 'todo').length);
});

test('trạng thái đổi theo dữ liệu thật (thông tin phòng khám, giờ, mẫu in)', async () => {
  let d = await tasksOf(t.admin);
  assert.equal(stat(d, 'clinic_info'), 'todo');
  assert.match(d.tasks.find((x) => x.key === 'clinic_info').detail, /thiếu/i);
  const open0 = d.summary.open;
  assert.equal((await t.admin.put('/api/adm/config', { clinic_name: 'PK An Tâm', clinic_address: '1 Lê Lợi', clinic_phone: '0912 345 678' })).status, 200);
  d = await tasksOf(t.admin);
  assert.equal(stat(d, 'clinic_info'), 'done');
  assert.equal(d.summary.open, open0 - 1);
  assert.equal(stat(d, 'hours'), 'todo');
  await t.admin.put('/api/adm/config', { clinic_open_time: '07:30', clinic_close_time: '17:00', print_header: '{clinic_name}', print_footer: 'Hotline {clinic_phone}' });
  d = await tasksOf(t.admin);
  assert.equal(stat(d, 'hours'), 'done');
  assert.equal(stat(d, 'print'), 'done');
});

test('trạng thái theo bảng dữ liệu của mô-đun khác; việc cần nhà cung cấp', async () => {
  const c = await t.login('admin', 'manager', 'pharmacist', 'accountant');
  let d = await tasksOf(c);
  for (const k of ['services', 'drugs', 'stock', 'rooms', 'notify', 'website', 'branches']) assert.ok(d.tasks.some((x) => x.key === k), `thiếu việc ${k}`);
  // máy mới có sẵn dữ liệu mẫu: tắt hết để thử từ trạng thái trống
  t.db.run('UPDATE services SET active = 0'); t.db.run('UPDATE drugs SET active = 0'); t.db.run('UPDATE ph_batches SET qty_on_hand = 0'); t.db.run('UPDATE reception_rooms SET active = 0');
  d = await tasksOf(c);
  assert.equal(stat(d, 'services'), 'todo');
  assert.equal(stat(d, 'drugs'), 'todo');
  assert.equal(stat(d, 'stock'), 'todo');
  assert.equal(stat(d, 'rooms'), 'todo');
  assert.equal(stat(d, 'backup'), undefined, 'backup chỉ của chủ');
  // vendor
  for (const k of ['einvoice', 'bhyt', 'sms', 'email', 'zalo']) assert.equal(stat(d, k), 'vendor', k);
  const before = d.summary.open;
  // dữ liệu thật
  t.db.run("INSERT INTO services(code, name, category, price) VALUES ('CHT-01', 'Khám', 'exam', 150000)");
  const drug = t.db.run("INSERT INTO drugs(code, name, active_ingredient, unit) VALUES ('CHT1', 'Para', 'paracetamol', 'viên')").id;
  t.db.run("INSERT INTO ph_batches(drug_id, branch_id, batch_no, expiry_date, qty_on_hand) VALUES (?, 1, 'L1', '2030-01-01', 10)", drug);
  t.db.run("INSERT INTO reception_rooms(code, name, prefix) VALUES ('CHP1', 'Phòng 1', 'ZZ')");
  t.db.run("INSERT INTO settings(key, value) VALUES ('reception.patient_channel', 'app_only')");
  d = await tasksOf(c);
  for (const k of ['services', 'drugs', 'stock', 'rooms', 'notify']) assert.equal(stat(d, k), 'done', k);
  assert.equal(d.summary.open, before - 5);
  // dịch vụ có giá 0 hoặc ngừng dùng thì không tính
  t.db.run('UPDATE services SET active = 0');
  assert.equal(stat(await tasksOf(c), 'services'), 'todo');
  // bhyt: có mã KCB vẫn cần nhà cung cấp
  await t.admin.put('/api/adm/config', { kcb_code: '79001' });
  const b = (await tasksOf(c)).tasks.find((x) => x.key === 'bhyt');
  assert.equal(b.status, 'vendor');
  assert.match(b.detail, /mã cơ sở KCB/);
});

test('sao lưu, người phụ trách, 2FA tính từ bảng thật', async () => {
  let d = await tasksOf(t.admin);
  assert.equal(stat(d, 'backup'), 'todo');
  assert.equal(stat(d, 'dpo'), 'todo');
  assert.equal(stat(d, 'owner_2fa'), 'todo');
  t.db.run("INSERT INTO adm_backups(filename, size_bytes) VALUES ('backup-20260101-000000-abcdef.enc', 10)");
  t.db.run("INSERT INTO adm_dpo(full_name) VALUES ('Nguyễn Văn A')");
  t.db.run("UPDATE users SET totp_enabled = 1 WHERE kind = 'owner'");
  d = await tasksOf(t.admin);
  assert.equal(stat(d, 'backup'), 'done');
  assert.equal(stat(d, 'dpo'), 'done');
  assert.equal(stat(d, 'owner_2fa'), 'done');
  t.db.run("UPDATE users SET totp_enabled = 0 WHERE kind = 'owner'");
});

test('GET chỉ đọc: không ghi nhật ký, không đổi bảng settings', async () => {
  const a = t.db.get('SELECT COUNT(*) n FROM audit_log').n, s = t.db.get('SELECT COUNT(*) n FROM settings').n;
  await tasksOf(t.admin); await t.admin.get('/api/setup/summary');
  assert.equal(t.db.get('SELECT COUNT(*) n FROM audit_log').n, a);
  assert.equal(t.db.get('SELECT COUNT(*) n FROM settings').n, s);
});

test('ẩn và hiện lại việc; thẻ Tổng quan đếm đúng', async () => {
  const d0 = await tasksOf(t.admin);
  assert.equal((await t.admin.put('/api/setup/tasks/hours/hidden', { hidden: 'yes' })).status, 400);
  assert.equal((await t.admin.put('/api/setup/tasks/khong_co/hidden', { hidden: true })).status, 404);
  assert.equal((await t.admin.put('/api/setup/tasks/services/hidden', { hidden: true })).status, 404, 'việc ngoài quyền thì không ẩn được');
  const keyTodo = d0.tasks.find((x) => x.status === 'todo').key;
  assert.equal((await t.admin.put(`/api/setup/tasks/${keyTodo}/hidden`, { hidden: true })).status, 200);
  const d1 = await tasksOf(t.admin);
  assert.equal(d1.tasks.find((x) => x.key === keyTodo).hidden, true);
  assert.equal(d1.summary.open, d0.summary.open - 1);
  assert.equal(d1.summary.hidden, 1);
  assert.equal((await t.admin.get('/api/setup/summary')).data.open, d1.summary.open);
  assert.ok(t.db.get("SELECT 1 FROM audit_log WHERE action = 'hide' AND entity = 'setup_task' AND entity_id = ?", keyTodo));
  assert.equal((await t.admin.put(`/api/setup/tasks/${keyTodo}/hidden`, { hidden: false })).status, 200);
  const d2 = await tasksOf(t.admin);
  assert.equal(d2.summary.open, d0.summary.open);
  assert.equal(d2.summary.hidden, 0);
});

test('cài đặt có kiểu: kiểu sai trả 400 đúng ô, không ghi gì', async () => {
  const bad = async (body, field) => {
    const r = await t.admin.put('/api/adm/config', body);
    assert.equal(r.status, 400, JSON.stringify(body));
    assert.equal(r.data.field, field, JSON.stringify(r.data));
    assert.ok(r.data.error);
  };
  await t.admin.put('/api/adm/config', { clinic_name: 'Gốc' });
  await bad({ clinic_email: 'khong-phai-email' }, 'clinic_email');
  await bad({ clinic_phone: 'abc' }, 'clinic_phone');
  await bad({ alert_zalo_phone: '02838123456' }, 'alert_zalo_phone');
  await bad({ clinic_website: 'ftp://x.vn' }, 'clinic_website');
  await bad({ clinic_website: 'https://u:p@x.vn' }, 'clinic_website');
  await bad({ lock_period_days: 'mười' }, 'lock_period_days');
  await bad({ lock_period_days: -1 }, 'lock_period_days');
  await bad({ backup_rpo_hours: 0 }, 'backup_rpo_hours');
  await bad({ backup_rto_hours: 100000 }, 'backup_rto_hours');
  await bad({ clinic_open_time: '25:00' }, 'clinic_open_time');
  await bad({ clinic_open_time: '08:00', clinic_close_time: '07:00' }, 'clinic_close_time');
  await bad({ timezone: 'Mars/Base' }, 'timezone');
  await bad({ currency: 'dong' }, 'currency');
  await bad({ clinic_name: 'x'.repeat(151) }, 'clinic_name');
  await bad({ print_header: 'x'.repeat(501) }, 'print_header');
  await bad({ bogus: 1 }, 'bogus');
  // một ô sai thì không ghi ô nào
  const r = await t.admin.put('/api/adm/config', { clinic_name: 'Mới', clinic_email: 'sai' });
  assert.equal(r.status, 400);
  assert.equal((await t.admin.get('/api/adm/config')).data.values.clinic_name, 'Gốc');
});

test('cài đặt có kiểu: giá trị đúng được chuẩn hóa; khóa cũ và giá trị cũ giữ nguyên', async () => {
  t.db.run("INSERT OR REPLACE INTO adm_config(key, value) VALUES ('rounding', 'giá trị cũ tự do'), ('lock_period_days', 'cũ-không-phải-số')");
  const ok = await t.admin.put('/api/adm/config', { clinic_phone: '+84 912 345 678', alert_zalo_phone: '0912.345.678', clinic_website: 'https://pk.vn', alert_email: 'it@pk.vn',
    backup_rpo_hours: '24', clinic_open_time: '07:30', clinic_close_time: '17:00', timezone: 'Asia/Ho_Chi_Minh', currency: 'VND', lock_period_days: 'cũ-không-phải-số' });
  assert.equal(ok.status, 200, JSON.stringify(ok.data));
  const c = (await t.admin.get('/api/adm/config')).data;
  assert.equal(c.values.clinic_phone, '0912345678');
  assert.equal(c.values.alert_zalo_phone, '0912345678');
  assert.equal(c.values.backup_rpo_hours, '24');
  assert.equal(c.values.rounding, 'giá trị cũ tự do', 'khóa không gửi lên thì giữ nguyên');
  assert.equal(c.values.lock_period_days, 'cũ-không-phải-số', 'giá trị cũ không đổi thì không kiểm lại');
  for (const k of ['clinic_name', 'clinic_address', 'clinic_phone', 'clinic_email', 'kcb_code', 'timezone', 'currency', 'rounding', 'lock_period_days', 'print_header', 'print_footer',
    'alert_email', 'alert_zalo_phone', 'backup_rpo_hours', 'backup_rto_hours', 'expiry_warn_days']) assert.ok(c.keys[k], `mất khóa cũ ${k}`);
  assert.equal(c.fields.clinic_email.type, 'email');
  assert.equal(c.fields.lock_period_days.type, 'int');
  assert.equal(c.fields.clinic_open_time.type, 'time');
  assert.equal(c.fields.print_header.type, 'textarea');
  assert.equal(c.fields.timezone.type, 'select');
  // xóa trắng một ô hợp lệ
  assert.equal((await t.admin.put('/api/adm/config', { alert_email: '' })).status, 200);
  assert.equal((await t.admin.get('/api/adm/config')).data.values.alert_email, '');
  // người không phải chủ vẫn 403
  assert.equal((await (await t.login('manager')).put('/api/adm/config', { clinic_name: 'x' })).status, 403);
});

test('config-schema: mọi kiểu, kể cả bật / tắt và khóa chưa khai báo', () => {
  assert.equal(S.validate('clinic_phone', '0912 345 678'), '0912345678');
  assert.equal(S.validate('clinic_phone', '028.3812.3456'), '02838123456');
  assert.equal(S.validate('clinic_open_time', '07:05'), '07:05');
  assert.throws(() => S.validate('clinic_open_time', '7:5'), /HH:MM/);
  assert.equal(S.validate('lock_period_days', ' 30 '), '30');
  assert.equal(S.validate('mot_khoa_la', ' abc '), 'abc', 'khóa chưa khai báo là chữ ngắn');
  assert.throws(() => S.validate('mot_khoa_la', 'x'.repeat(501)), /quá dài/);
  assert.throws(() => S.validate('clinic_name', { a: 1 }), /không hợp lệ/);
  // bật / tắt: kiểm bằng khai báo tạm
  S.FIELDS.__bat = { type: 'bool' };
  try {
    assert.equal(S.validate('__bat', true), '1'); assert.equal(S.validate('__bat', 'false'), '0'); assert.equal(S.validate('__bat', ''), '');
    assert.throws(() => S.validate('__bat', 'có'), /bật hoặc tắt/);
  } finally { delete S.FIELDS.__bat; }
  assert.equal(S.crossCheck((k) => ({ clinic_open_time: '08:00', clinic_close_time: '08:00' })[k] ?? '').field, 'clinic_close_time');
  assert.equal(S.crossCheck(() => ''), null);
});

test('danh mục tìm cài đặt: mọi mục trỏ đúng menu thật, tìm không dấu, chỉ mục có quyền', async () => {
  const path = require('node:path');
  const { pathToFileURL } = require('node:url');
  const M = await import(pathToFileURL(path.join(__dirname, '..', 'web', 'src', 'pages', 'admin', 'settingsCatalog.js')).href);
  const keys = new Set(t.app.menus.map((m) => m.key));
  const ids = new Set();
  for (const e of M.SETTINGS) {
    assert.ok(keys.has(e.menu), `mục ${e.id} trỏ menu không có: ${e.menu}`);
    assert.ok(e.title && e.desc && e.where, e.id);
    assert.ok(!ids.has(e.id), `trùng mã ${e.id}`); ids.add(e.id);
  }
  // mọi trang cài đặt đã biết đều có mặt
  for (const m of ['adm_settings', 'adm_backup', 'adm_security', 'adm_integrations', 'adm_privacy', 'dl_config', 'pa_settings', 'zalo_bot', 'followups', 'queue_rooms', 'site_editor', 'fin_services'])
    assert.ok(M.SETTINGS.some((e) => e.menu === m), `thiếu ${m}`);
  assert.equal(M.fold('Cấu hình Đặt lịch'), 'cau hinh dat lich');
  const all = new Set(keys);
  assert.ok(M.searchSettings('khoa so', all).some((e) => e.id === 'cfg-lock'), 'tìm không dấu "khoa so"');
  assert.ok(M.searchSettings('KHÓA SỔ', all).some((e) => e.id === 'cfg-lock'));
  assert.ok(M.searchSettings('sao luu', all)[0].menu === 'adm_backup' || M.searchSettings('sao luu', all).some((e) => e.id === 'adm-backup'));
  assert.equal(M.searchSettings('zzzkhongco', all).length, 0);
  // chỉ mục có quyền: người xem chỉ có menu adm_backup
  const only = new Set(['adm_backup']);
  assert.ok(M.searchSettings('', only).every((e) => e.menu === 'adm_backup'));
  assert.equal(M.searchSettings('khoa so', only).length, 0);
  // theo menu thật của chủ phòng khám trong /api/me
  const ownerMenu = new Set((await t.admin.get('/api/me')).data.menu.map((m) => m.key));
  assert.ok(M.searchSettings('thiet lap', ownerMenu).some((e) => e.menu === 'adm_setup'));
  assert.ok(!M.searchSettings('bang gia', ownerMenu).length, 'chủ không có menu Bảng giá nên không thấy');
});
test('FX-I B-16: chỉ chủ phòng khám được ẩn việc nhóm An toàn dữ liệu; quản trị khác nhận 403', async () => {
  const adm = await t.login('admin', 'receptionist');
  assert.equal((await adm.get('/api/me')).data.user.owner, false);
  const d = await tasksOf(adm);
  const safety = d.tasks.filter((x) => x.group === 'safety');
  assert.ok(safety.some((x) => x.key === 'owner_2fa'), 'quản trị thấy việc 2FA của chủ');
  for (const x of safety) {
    const r = await adm.put(`/api/setup/tasks/${x.key}/hidden`, { hidden: true });
    assert.equal(r.status, 403, x.key); assert.match(r.data.error, /chủ phòng khám/);
  }
  assert.equal((await tasksOf(t.admin)).tasks.filter((x) => x.hidden).length, 0, 'không có gì bị ẩn');
  const other = d.tasks.find((x) => x.group !== 'safety');
  assert.equal((await adm.put(`/api/setup/tasks/${other.key}/hidden`, { hidden: true })).status, 200, 'việc khác nhóm vẫn ẩn được');
  assert.equal((await adm.put(`/api/setup/tasks/${other.key}/hidden`, { hidden: false })).status, 200);
  assert.equal((await t.admin.put('/api/setup/tasks/owner_2fa/hidden', { hidden: true })).status, 200, 'chủ ẩn được');
  assert.equal((await t.admin.put('/api/setup/tasks/owner_2fa/hidden', { hidden: false })).status, 200);
});