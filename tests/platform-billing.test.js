// Thuê bao nền tảng: giá, hóa đơn, VietQR, thanh toán, nâng gói giữa kỳ, trạng thái quá hạn, nhắc thanh toán,
// báo cáo/CSV, truy cập hỗ trợ, trang chủ phòng khám (modules/subscription.js).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

process.env.CLINIC_KEY = 'a'.repeat(64);
process.env.PLATFORM_ADMIN_PASSWORD = 'SysAdmin2026x';
process.env.ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'Admin12345!';
const { createPlatform } = require('../core/platform');
const L = require('../platform/modules/billing/lib');
const { createApp } = require('../core/app');

const tmp = (p) => fs.mkdtempSync(path.join(process.env.KIROCREW_SCRATCH || os.tmpdir(), p));
function client(base) {
  const jar = {};
  const call = async (method, url, body, headers = {}) => {
    const cookie = Object.entries(jar).filter(([, v]) => v).map(([k, v]) => `${k}=${v}`).join('; ');
    const res = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'clinic', ...(cookie ? { cookie } : {}), ...headers },
      body: body === undefined ? undefined : JSON.stringify(body) });
    for (const c of res.headers.getSetCookie()) { const kv = c.split(';')[0], i = kv.indexOf('='); jar[kv.slice(0, i)] = kv.slice(i + 1); }
    const type = res.headers.get('content-type') || '';
    return { status: res.status, data: type.includes('json') ? await res.json() : await res.text() };
  };
  return { call, get: (u, h) => call('GET', u, undefined, h), post: (u, b = {}, h) => call('POST', u, b, h), put: (u, b = {}, h) => call('PUT', u, b, h) };
}
// Chỉ nạp module subscription (cô lập khỏi module khác đang sửa); 1 lần chạy toàn bộ module ở tests/platform.test.js và e2e.
function onlyMine() {
  const dir = tmp('mods-bill-');
  fs.writeFileSync(path.join(dir, 'subscription.js'), 'module.exports = require(' + JSON.stringify(path.join(__dirname, '..', 'modules', 'subscription.js')) + ');');
  return dir;
}
async function startPlatform() {
  const dataDir = tmp('plat-bill-'), p = createPlatform({ dataDir, modulesDir: onlyMine(), log: () => {} });
  await new Promise(r => p.server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${p.server.address().port}`;
  const sys = client(base);
  assert.equal((await sys.post('/api/platform/login', { username: 'sysadmin', password: process.env.PLATFORM_ADMIN_PASSWORD })).status, 200);
  async function mk(code, plan, extra = {}) {
    const r = await sys.post('/api/platform/tenants', { code, name: 'PK ' + code, plan_code: plan, owner_username: 'chu_' + code.toLowerCase(), ...extra });
    assert.equal(r.status, 200, JSON.stringify(r.data));
    const c = client(base);
    assert.equal((await c.post(`/api/auth/login?clinic=${code}`, { username: 'chu_' + code.toLowerCase(), password: r.data.owner.temp_password })).status, 200);
    const np = 'MatKhau2026own';
    assert.equal((await c.post('/api/auth/password', { old_password: r.data.owner.temp_password, new_password: np })).status, 200);
    return c;
  }
  const stop = () => new Promise(r => { p.server.close(() => { p.close(); r(); }); p.server.closeAllConnections?.(); });
  return { p, dataDir, base, sys, mk, stop, client: () => client(base) };
}
const today = L.today();

test('VietQR: chuỗi EMVCo có CRC đúng, đúng số tiền; giá năm giảm 2 tháng', () => {
  const s = L.vietqr({ bin: '970436', account: '0123456789', amount: 790000, info: 'PKA TB2026000001' });
  assert.ok(L.qrValid(s));
  const t = L.parseTlv(s.slice(0, -8));
  assert.equal(t['00'], '01'); assert.equal(t['01'], '12'); assert.equal(t['53'], '704'); assert.equal(t['54'], '790000'); assert.equal(t['58'], 'VN');
  assert.equal(L.parseTlv(t['38'])['00'], 'A000000727');
  assert.equal(L.parseTlv(L.parseTlv(t['38'])['01'])['00'], '970436');
  assert.equal(L.parseTlv(t['62'])['08'], 'PKA TB2026000001');
  assert.ok(!L.qrValid(s.replace('790000', '790001')));
  assert.throws(() => L.vietqr({ bin: '12', account: '0123456789', amount: 1 }));
  assert.equal(L.csv(['a'], [['=1+1'], ['x,y']]), '\uFEFFa\r\n\'=1+1\r\n"x,y"\r\n');
  assert.equal(L.periodEnd('2026-01-31', 'month'), '2026-02-27');
  assert.equal(L.periodEnd('2026-12-01', 'year'), '2027-11-30');
});

test('thuê bao: hóa đơn kỳ đầu theo tháng/năm + mua thêm, VAT cấu hình, QR, thanh toán tay có tham chiếu và áp gói', async () => {
  const s = await startPlatform();
  try {
    const own = await s.mk('PKB', 'trial');
    // Gói dùng thử: hóa đơn không có "nâng giữa kỳ", tính đủ giá kỳ mới
    const q1 = (await s.sys.get('/api/platform/subscriptions/PKB/quote?plan_code=basic&cycle=year&extra_regions=1&extra_users=10')).data;
    assert.equal(q1.mode, 'new');
    assert.deepEqual(q1.lines.map(l => l.amount), [7900000, 3900000, 1900000], 'năm = 10 tháng cho gói và mua thêm');
    assert.equal(q1.subtotal, 13700000);
    const ch = await s.sys.post('/api/platform/subscriptions/PKB/change', { plan_code: 'basic', cycle: 'month', extra_regions: 1 });
    assert.equal(ch.status, 200, JSON.stringify(ch.data));
    const inv = ch.data.invoice;
    assert.match(inv.number, /^TB\d{4}-\d{6}$/); assert.equal(inv.subtotal, 790000 + 390000);
    assert.equal(inv.vat_rate, 0); assert.equal(inv.vat_amount, 0); assert.equal(inv.vat_status, 'not_subject'); assert.match(inv.vat_label, /Không chịu thuế GTGT/); assert.match(inv.vat_note, /KẾ TOÁN/); assert.equal(inv.total, 1180000);
    assert.ok(L.qrValid(inv.qr_text)); assert.equal(L.parseTlv(inv.qr_text.slice(0, -8))['54'], '1180000');
    assert.match(inv.qr_svg, /^<svg/);
    // Chưa trả: vẫn gói dùng thử
    assert.equal((await own.get('/api/me')).data.tenant.plan_code, 'trial');
    // Thu tay phải ghi tham chiếu
    assert.equal((await s.sys.post(`/api/platform/invoices/${inv.id}/pay`, {})).status, 400);
    const pay = await s.sys.post(`/api/platform/invoices/${inv.id}/pay`, { reference: 'FT26123456', note: 'CK VCB' });
    assert.equal(pay.status, 200, JSON.stringify(pay.data));
    assert.equal((await s.sys.post(`/api/platform/invoices/${inv.id}/pay`, { reference: 'FT26123456' })).status, 409, 'không thu hai lần');
    const me = (await own.get('/api/me')).data.tenant;
    assert.equal(me.plan_code, 'basic'); assert.equal(me.status, 'active'); assert.equal(s.p.tenants.rowOf('PKB').period_end, L.periodEnd(today, 'month'));
    assert.equal(me.limits.regions, 2);
    const pa = (await s.sys.get('/api/platform/audit?tenant=PKB')).data.map(a => a.action);
    assert.ok(pa.includes('invoice_paid') && pa.includes('subscription_change'));
    assert.ok(s.p.tenants.withTenantDb('PKB', (db) => db.get("SELECT 1 x FROM audit_log WHERE action = 'subscription_invoice_paid'")), 'nhật ký phía phòng khám');
    // VAT cấu hình
    assert.equal((await s.sys.put('/api/platform/billing/config', { vat_software_status: 'rate', vat_rate: 8 })).status, 200);
    const r2 = (await s.sys.post('/api/platform/subscriptions/PKB/renew')).data;
    assert.equal(r2.vat_amount, Math.round(r2.subtotal * 0.08)); assert.equal(r2.total, r2.subtotal + r2.vat_amount); assert.match(r2.vat_note, /KẾ TOÁN/);
    assert.equal(r2.period_start, L.addDays(L.periodEnd(today, 'month'), 1));
    assert.equal((await s.sys.post('/api/platform/subscriptions/PKB/renew')).status, 409, 'một hóa đơn gia hạn mỗi kỳ');
    assert.equal((await s.sys.put('/api/platform/billing/config', { vat_rate: 150 })).status, 400);
    assert.equal((await s.sys.put('/api/platform/billing/config', { grace_days: 70 })).status, 400);
    // Chuyển khoản mô phỏng: khớp theo nội dung và số tiền
    assert.equal((await s.sys.post('/api/platform/billing/bank-notify', { content: `CK ${'PKB'} ${r2.number.replace(/-/g, '')}`, amount: r2.total + 1 })).status, 409);
    assert.equal((await s.sys.post('/api/platform/billing/bank-notify', { content: `PKB ${r2.number.replace(/-/g, '')}`, amount: r2.total })).status, 200);
    assert.equal((await s.sys.get(`/api/platform/invoices/${r2.id}`)).data.status, 'paid');
    assert.equal(s.p.tenants.rowOf('PKB').period_end, r2.period_end);
  } finally { await s.stop(); }
});

test('thuê bao: nâng gói giữa kỳ tính theo ngày còn lại, áp khi trả; hạ gói áp ngay không hoàn tiền', async () => {
  const s = await startPlatform();
  try {
    await s.mk('PKU', 'basic');
    const due = L.addDays(today, 9);
    assert.equal((await s.sys.put('/api/platform/subscriptions/PKU', { cycle: 'month', end_date: due })).status, 200);
    const pStart = L.addMonths(L.addDays(due, 1), -1), total = L.diffDays(due, pStart) + 1, rem = L.diffDays(due, today) + 1;
    const qt = (await s.sys.get('/api/platform/subscriptions/PKU/quote?plan_code=standard&extra_users=10')).data;
    assert.equal(qt.mode, 'prorate'); assert.equal(qt.remaining_days, rem); assert.equal(qt.period_days, total);
    assert.equal(qt.subtotal, Math.round((1990000 - 790000) * rem / total) + Math.round(190000 * rem / total));
    assert.equal((await s.sys.post('/api/platform/subscriptions/PKU/change', { plan_code: 'standard', cycle: 'year' })).status, 400, 'không đổi chu kỳ giữa kỳ');
    const ch = (await s.sys.post('/api/platform/subscriptions/PKU/change', { plan_code: 'standard' })).data;
    assert.equal(ch.invoice.kind, 'upgrade'); assert.equal(s.p.tenants.rowOf('PKU').plan_code, 'basic', 'chưa trả thì chưa nâng');
    await s.sys.post(`/api/platform/invoices/${ch.invoice.id}/pay`, { reference: 'CK-UP-1' });
    const t = s.p.tenants.rowOf('PKU');
    assert.equal(t.plan_code, 'standard'); assert.equal(t.period_end, due, 'nâng gói không đổi ngày hết kỳ');
    const dn = (await s.sys.post('/api/platform/subscriptions/PKU/change', { plan_code: 'basic' })).data;
    assert.equal(dn.invoice, null); assert.equal(s.p.tenants.rowOf('PKU').plan_code, 'basic');
  } finally { await s.stop(); }
});

test('thuê bao: trạng thái hằng ngày trial -> grace -> restricted -> read_only -> thanh toán -> active; khóa tính năng; nhắc 7/3/1', async () => {
  const s = await startPlatform();
  try {
    const own = await s.mk('PKT', 'trial');
    const end = L.addDays(today, 5);
    assert.equal((await s.sys.put('/api/platform/tenants/PKT', { trial_ends_at: end })).status, 200);
    const run = async (d) => (await s.sys.post('/api/platform/billing/run', { today: d })).data;
    // Nhắc hết dùng thử: còn 5 ngày -> mốc 7; chạy lại cùng ngày không nhắc nữa; còn 1 ngày -> mốc 1
    assert.deepEqual((await run(today)).reminders.map(x => x.days_before), [7]);
    assert.equal((await run(today)).reminders.length, 0);
    assert.deepEqual((await run(L.addDays(end, -3))).reminders.map(x => x.days_before), [3]);
    assert.deepEqual((await run(L.addDays(end, -1))).reminders.map(x => x.days_before), [1]);
    assert.equal(s.p.tenants.rowOf('PKT').status, 'trial');
    assert.equal((await run(L.addDays(end, 1))).status_changes[0].to, 'grace');
    assert.equal((await own.get('/api/me')).data.tenant.status, 'grace', 'phòng khám thấy trạng thái mới ngay (refresh)');
    assert.equal((await run(L.addDays(end, 15))).status_changes.length, 0, 'ngày thứ 15 vẫn ân hạn');
    assert.equal((await run(L.addDays(end, 16))).status_changes[0].to, 'restricted');
    assert.equal((await run(L.addDays(end, 30))).reminders.length, 1, 'báo trước 30 ngày khi còn 30 ngày nữa đến mốc chỉ đọc');
    assert.equal((await run(L.addDays(end, 60))).status_changes.length, 0);
    assert.equal((await run(L.addDays(end, 61))).status_changes[0].to, 'read_only');
    // Chỉ đọc: chủ vẫn xem hóa đơn, gửi yêu cầu nâng gói được
    assert.equal((await own.get('/api/sub/overview')).status, 200);
    assert.equal((await own.post('/api/sub/requests', { kind: 'upgrade', plan_code: 'standard', note: 'cần nâng' })).status, 200);
    assert.equal((await own.post('/api/users', { username: 'xuser1', full_name: 'X', password: 'Passw0rd123', roles: ['receptionist'] })).status, 402, 'chỉ đọc chặn ghi khác');
    // Trả tiền -> hoạt động trở lại
    const rq = (await s.sys.get('/api/platform/billing/requests?status=open')).data;
    assert.equal(rq.length, 1); assert.equal(rq[0].payload.plan_code, 'standard');
    const rs = (await s.sys.post(`/api/platform/billing/requests/${rq[0].id}/resolve`, { action: 'approve', note: 'ok' })).data;
    assert.ok(rs.invoice);
    assert.equal((await s.sys.post(`/api/platform/invoices/${rs.invoice.id}/pay`, { reference: 'CK-LATE-1' })).status, 200);
    const t = s.p.tenants.rowOf('PKT');
    assert.equal(t.status, 'active'); assert.equal(t.plan_code, 'standard');
    assert.equal((await own.post('/api/users', { username: 'xuser1', full_name: 'X', password: 'Passw0rd123', roles: ['receptionist'] })).status, 200);
    assert.equal((await run(today)).status_changes.length, 0);
  } finally { await s.stop(); }
});

test('thuê bao: tự lập hóa đơn gia hạn trước hạn, nhắc hóa đơn 7/3/1, đã thu thì gia hạn kỳ', async () => {
  const s = await startPlatform();
  try {
    await s.mk('PKG', 'standard');
    const end = L.addDays(today, 8);
    await s.sys.put('/api/platform/subscriptions/PKG', { cycle: 'month', end_date: end });
    const run = async (d) => (await s.sys.post('/api/platform/billing/run', { today: d })).data;
    const r1 = await run(today);
    assert.equal(r1.invoices.length, 1);
    assert.equal((await run(today)).invoices.length, 0, 'không lập trùng');
    const inv = (await s.sys.get('/api/platform/invoices?tenant=PKG')).data[0];
    assert.equal(inv.kind, 'renewal'); assert.equal(inv.period_start, L.addDays(end, 1)); assert.equal(inv.total, 1990000);
    const due = inv.due_date, left = L.diffDays(due, today);
    assert.ok(left >= 0);
    const rem = (await s.sys.get('/api/platform/billing/reminders')).data.filter(x => x.ref === inv.number);
    assert.equal(rem.length, 1, 'còn ' + left + ' ngày -> một nhắc');
    assert.equal((await run(L.addDays(due, -1))).reminders.filter(x => x.ref === inv.number).length, 1);
    // Quá hạn thanh toán: báo cáo liệt kê
    const rep = (await s.sys.get(`/api/platform/billing/report?date=${L.addDays(due, 3)}`)).data;
    assert.equal(rep.overdue.count, 1); assert.equal(rep.overdue.items[0].days, 3); assert.equal(rep.overdue.total, 1990000);
    await s.sys.post(`/api/platform/invoices/${inv.id}/pay`, { reference: 'CK-RN-1' });
    assert.equal(s.p.tenants.rowOf('PKG').period_end, L.periodEnd(inv.period_start, 'month'));
    const bad = await s.sys.post(`/api/platform/invoices/${inv.id}/void`, { reason: 'nhầm lẫn' });
    assert.equal(bad.status, 409, 'hóa đơn đã trả không hủy được');
  } finally { await s.stop(); }
});

test('báo cáo doanh thu: MRR/ARR theo gói, mua thêm, trả năm; xuất CSV', async () => {
  const s = await startPlatform();
  try {
    await s.mk('RR1', 'standard'); await s.mk('RR2', 'pro'); await s.mk('RR3', 'trial');
    await s.sys.put('/api/platform/tenants/RR1', { extra_regions: 1, extra_users: 10 });
    await s.sys.put('/api/platform/subscriptions/RR2', { cycle: 'year' });
    const rep = (await s.sys.get('/api/platform/billing/report')).data;
    const expect = (1990000 + 390000 + 190000) + Math.round(49900000 / 12);
    assert.equal(rep.mrr, expect); assert.equal(rep.arr, expect * 12);
    assert.equal(rep.by_plan.find(x => x.plan_code === 'trial').mrr, 0);
    assert.equal(rep.by_plan.find(x => x.plan_code === 'standard').tenants, 1);
    assert.equal(rep.vat.rate, 0);
    for (const type of ['invoices', 'payments', 'subscriptions', 'revenue']) {
      const e = (await s.sys.get('/api/platform/billing/export?type=' + type)).data;
      assert.match(e.filename, /\.csv$/); assert.ok(e.csv.startsWith('\uFEFF'));
    }
    const sub = (await s.sys.get('/api/platform/billing/export?type=subscriptions')).data.csv;
    assert.ok(sub.includes('RR1') && sub.includes('2570000'));
    assert.equal((await s.sys.get('/api/platform/billing/export?type=zzz')).status, 400);
    assert.equal((await client(s.base).get('/api/platform/billing/report')).status, 401, 'cần đăng nhập admin hệ thống');
  } finally { await s.stop(); }
});

// Lỗi đã gặp: xóa trống ô giá ở Gói cước rồi lưu thì gói Chuyên nghiệp thành 0 ₫, báo cáo doanh thu tính phòng khám trả phí là 0.
test('báo cáo doanh thu: ô giá để trống không thành 0 ₫; gói trả phí bị để giá 0 thì báo cáo cảnh báo (zero_price)', async () => {
  const s = await startPlatform();
  try {
    let rep = (await s.sys.get('/api/platform/billing/report')).data;
    assert.deepStrictEqual([rep.mrr, rep.by_plan, rep.by_status, rep.zero_price], [0, [], {}, []], 'chưa có phòng khám: báo cáo trống, không lỗi');
    await s.mk('ZP1', 'pro');
    for (const v of ['', null, '  ']) {
      const r = await s.sys.put('/api/platform/plans/pro', { price_month: v });
      assert.equal(r.status, 400, JSON.stringify(v)); assert.equal(r.data.field, 'price_month');
    }
    assert.equal((await s.sys.put('/api/platform/plans/pro', { price_year: '' })).status, 400);
    const plan = (await s.sys.get('/api/platform/plans')).data.find((p) => p.code === 'pro');
    assert.ok(plan.price_month > 0 && plan.price_year > 0, 'giá giữ nguyên');
    rep = (await s.sys.get('/api/platform/billing/report')).data;
    assert.equal(rep.mrr, plan.price_month); assert.deepStrictEqual(rep.zero_price, []);
    // Gõ rõ 0 (miễn phí) vẫn được, nhưng báo cáo cảnh báo phòng khám trả phí tính ra 0 ₫.
    assert.equal((await s.sys.put('/api/platform/plans/pro', { price_month: 0, price_year: 0 })).status, 200);
    rep = (await s.sys.get('/api/platform/billing/report')).data;
    assert.equal(rep.mrr, 0); assert.deepStrictEqual(rep.zero_price, [{ plan_code: 'pro', plan_name: plan.name, tenants: 1 }]);
  } finally { await s.stop(); }
});

test('truy cập hỗ trợ: chỉ khi chủ cấp quyền còn hạn; chỉ cấu hình; ghi nhật ký hai phía; thu hồi', async () => {
  const s = await startPlatform();
  try {
    const own = await s.mk('PKS', 'standard');
    s.p.tenants.withTenantDb('PKS', (db) => {
      db.run("INSERT INTO settings(key, value) VALUES ('adapter.api_key', 'sk-bi-mat'), ('clinic.phone', '0281234567')");
      db.run("INSERT INTO audit_log(action, entity, entity_id, detail) VALUES ('view', 'patient', '77', 'chẩn đoán: bí mật bệnh án')");
    });
    const v0 = await s.sys.get('/api/platform/tenants/PKS/support/view');
    assert.equal(v0.status, 403, 'chưa cấp quyền');
    assert.equal((await own.post('/api/sub/support', { hours: 2, reason: '' })).status, 400);
    assert.equal((await own.post('/api/sub/support', { hours: 100, reason: 'cần hỗ trợ cấu hình' })).status, 400);
    const g = (await own.post('/api/sub/support', { hours: 2, reason: 'Cần hỗ trợ cấu hình hóa đơn' })).data;
    const v = await s.sys.get('/api/platform/tenants/PKS/support/view');
    assert.equal(v.status, 200, JSON.stringify(v.data));
    const j = JSON.stringify(v.data);
    assert.equal(v.data.settings.find(x => x.key === 'adapter.api_key').value, '***');
    assert.equal(v.data.settings.find(x => x.key === 'clinic.phone').value, '0281234567');
    assert.ok(v.data.users.length >= 1 && v.data.regions.length >= 1 && v.data.branches.length >= 1);
    assert.ok(!/password_hash|totp|backup_codes|bí mật bệnh án|sk-bi-mat/.test(j), 'không lộ mật khẩu, 2FA, nội dung bệnh án, khóa');
    assert.ok(v.data.audit.every(a => !('detail' in a) && !('entity_id' in a)));
    assert.ok((await s.sys.get('/api/platform/audit?tenant=PKS')).data.some(a => a.action === 'support_view'));
    assert.ok(s.p.tenants.withTenantDb('PKS', (db) => db.get("SELECT 1 x FROM audit_log WHERE action = 'platform_support_view'")));
    assert.ok(s.p.tenants.withTenantDb('PKS', (db) => db.get("SELECT 1 x FROM audit_log WHERE action = 'support_grant'")));
    assert.equal((await own.post(`/api/sub/support/${g.id}/revoke`)).status, 200);
    assert.equal((await s.sys.get('/api/platform/tenants/PKS/support/view')).status, 403, 'thu hồi là mất quyền');
    // Hết hạn
    const g2 = (await own.post('/api/sub/support', { hours: 1, reason: 'Lần hai nhờ xem' })).data;
    s.p.pdb.run("UPDATE support_grants SET expires_at = '2020-01-01T00:00:00.000Z' WHERE id = ?", g2.id);
    assert.equal((await s.sys.get('/api/platform/tenants/PKS/support/view')).status, 403, 'hết hạn');
    assert.equal((await s.sys.get('/api/platform/tenants/PKS/support')).data.filter(x => x.active).length, 0);
  } finally { await s.stop(); }
});

test('module subscription (phòng khám): chỉ chủ; thấy đúng hóa đơn của mình + QR; yêu cầu nâng gói; chế độ một phòng khám báo không chạy trên nền tảng', async () => {
  const s = await startPlatform();
  try {
    const a = await s.mk('PKX', 'basic'), b = await s.mk('PKY', 'basic');
    const ia = (await s.sys.post('/api/platform/subscriptions/PKX/change', { plan_code: 'standard', cycle: 'month' })).data.invoice;
    const ov = (await a.get('/api/sub/overview')).data;
    assert.equal(ov.invoices.length, 1); assert.equal(ov.limits.users, 10); assert.equal(ov.usage.users, 1); assert.equal(ov.tenant.code, 'PKX');
    assert.ok(ov.plans.some(p => p.code === 'pro'));
    assert.equal((await b.get('/api/sub/overview')).data.invoices.length, 0, 'phòng khám khác không thấy');
    const d = (await a.get(`/api/sub/invoices/${ia.id}`)).data;
    assert.match(d.qr_svg, /^<svg/); assert.ok(L.qrValid(d.qr_text)); assert.equal(d.bank.mode, 'mock');
    assert.equal((await b.get(`/api/sub/invoices/${ia.id}`)).status, 404, 'không mở hóa đơn của phòng khám khác');
    assert.equal((await a.post('/api/sub/requests', { kind: 'upgrade', plan_code: 'trial' })).status, 400);
    assert.equal((await a.post('/api/sub/requests', { kind: 'addon', extra_users: -1 })).status, 400);
    assert.equal((await a.post('/api/sub/requests', { kind: 'addon', extra_regions: 1, note: 'thêm khu vực' })).status, 200);
    // Chỉ vai trò owner
    const mk = await a.post('/api/users', { username: 'tt_x', full_name: 'Tiếp tân', password: 'Passw0rd123', roles: ['receptionist'] });
    assert.equal(mk.status, 200);
    const tt = s.client();
    await tt.post('/api/auth/login?clinic=PKX', { username: 'tt_x', password: 'Passw0rd123' });
    await tt.post('/api/auth/password?clinic=PKX', { old_password: 'Passw0rd123', new_password: 'Passw0rd123x' });
    assert.equal((await tt.get('/api/sub/overview')).status, 403);
    const menu = (await a.get('/api/me')).data.menu;
    assert.ok(menu.some(m => m.key === 'sub_billing'));
    assert.ok(!(await tt.get('/api/me')).data.menu.some(m => m.key === 'sub_billing'));
  } finally { await s.stop(); }
  const dir = tmp('single-bill-'), app = createApp({ dbFile: path.join(dir, 't.db'), modulesDir: onlyMine(), log: () => {} });
  await new Promise(r => app.server.listen(0, '127.0.0.1', r));
  try {
    const c = client(`http://127.0.0.1:${app.server.address().port}`);
    assert.equal((await c.post('/api/auth/login', { username: 'admin', password: process.env.ADMIN_PASSWORD })).status, 200);
    const r = await c.get('/api/sub/overview'); assert.equal(r.status, 200); assert.equal(r.data.standalone, true); assert.match(r.data.message, /Không chạy trên nền tảng/);
  } finally { await new Promise(r => { app.server.close(r); app.server.closeAllConnections?.(); }); }
});

test('thuế: phí phần mềm không chịu thuế GTGT; dòng dịch vụ chịu thuế 8% đến 31/12/2026 rồi 10% theo ngày lập hóa đơn', async () => {
  const s = await startPlatform();
  try {
    await s.mk('PKV', 'basic');
    const lines = [{ desc: 'SMS nhắc lịch (gói 1000 tin)', amount: 500000, taxable: true }, { desc: 'Đào tạo tại chỗ', amount: 1000000, taxable: true }];
    const a = (await s.sys.post('/api/platform/tenants/PKV/invoice', { lines })).data;
    assert.equal(a.kind, 'service'); assert.equal(a.vat_amount, 120000, '8% khi ngày lập <= 31/12/2026 (hôm nay ' + today + ')');
    assert.equal(a.lines[0].vat_rate, 8);
    // Hết giảm thuế: từ ngày sau mốc áp 10%
    assert.equal((await s.sys.put('/api/platform/billing/config', { vat_reduction_end_date: L.addDays(today, -1) })).status, 200);
    const b = (await s.sys.post('/api/platform/tenants/PKV/invoice', { lines: [...lines, { desc: 'Phí thuê bao tháng', amount: 790000 }] })).data;
    assert.equal(b.vat_amount, 150000, '10% cho dòng chịu thuế, phí phần mềm không chịu thuế');
    assert.equal(b.lines[2].vat_rate, null); assert.equal(b.lines[2].vat, 0); assert.equal(b.total, 500000 + 1000000 + 790000 + 150000);
    assert.match(b.vat_label, /Không chịu thuế GTGT/);
    assert.equal((await s.sys.post('/api/platform/tenants/PKV/invoice', { lines: [{ desc: 'x', amount: -5 }] })).status, 400);
    // Ghi thu hóa đơn dịch vụ (không có cột apply): trước đây lỗi 500 vì JSON.parse(null) = null
    const plan = s.p.tenants.rowOf('PKV').plan_code;
    const paid = await s.sys.post(`/api/platform/invoices/${a.id}/pay`, { reference: 'CK-DV-1' });
    assert.equal(paid.status, 200, JSON.stringify(paid.data));
    assert.equal((await s.sys.get(`/api/platform/invoices/${a.id}`)).data.status, 'paid');
    assert.equal(s.p.tenants.rowOf('PKV').plan_code, plan, 'hóa đơn dịch vụ không đổi gói');
  } finally { await s.stop(); }
});

test('DPA: chủ phải chấp nhận (phiên bản, thời điểm, người); dpaAccepted(code) cho lõi; công bố nơi đặt dữ liệu VN và báo sự cố 24 giờ', async () => {
  const s = await startPlatform();
  try {
    const own = await s.mk('PKD', 'standard');
    assert.equal(s.p.tenants.dpaAccepted('PKD'), false);
    const d = (await own.get('/api/sub/dpa')).data;
    assert.equal(d.accepted, false); assert.equal(d.document.data_residency, 'VN'); assert.equal(d.document.breach_notice_hours, 24);
    assert.ok(d.document.terms.some(t => t.key === 'breach_notice' && /24 giờ/.test(t.text)));
    assert.ok(['purpose_scope', 'return_or_delete', 'liability'].every(k => d.document.terms.some(t => t.key === k)));
    assert.equal((await own.post('/api/sub/dpa/accept', { version: 'cu', agree: true })).status, 400);
    assert.equal((await own.post('/api/sub/dpa/accept', { version: d.document.version, agree: false })).status, 400);
    const r = await own.post('/api/sub/dpa/accept', { version: d.document.version, agree: true });
    assert.equal(r.status, 200); assert.equal(r.data.accepted, true);
    assert.equal(s.p.tenants.dpaAccepted('PKD'), true); assert.equal(s.p.tenants.dpaAccepted('pkd'), true);
    const row = s.p.pdb.get('SELECT * FROM platform_dpa_acceptances WHERE tenant_code = ?', 'PKD');
    assert.equal(row.version, d.document.version); assert.equal(row.accepted_by, 'chu_pkd'); assert.ok(row.accepted_at); assert.ok(row.doc_hash);
    assert.equal(require('../platform/modules/billing').dpaAcceptedIn(s.p.pdb, 'PKD'), true);
    assert.equal(s.p.tenants.dpaAccepted('KHAC'), false);
    const g = (await s.sys.get('/api/platform/dpa')).data;
    assert.equal(g.compliance.data_residency, 'VN'); assert.equal(g.tenants.find(x => x.code === 'PKD').accepted, true);
    assert.equal((await s.sys.get('/api/platform/tenants/PKD/dpa')).data.acceptances.length, 1);
    assert.ok(s.p.tenants.withTenantDb('PKD', (db) => db.get("SELECT 1 x FROM audit_log WHERE action = 'dpa_accept'")));
  } finally { await s.stop(); }
});

test('chấm dứt hợp đồng: xuất dữ liệu -> chủ xác nhận -> hết cửa sổ mới xóa + hủy khóa; không xóa khi chưa xác nhận hoặc có hợp đồng lưu trữ', async () => {
  const s = await startPlatform();
  try {
    const own = await s.mk('PKZ', 'standard');
    await own.post('/api/users', { username: 'nv_z', full_name: 'NV', password: 'Passw0rd123', roles: ['receptionist'] });
    assert.equal((await s.sys.post('/api/platform/tenants/PKZ/termination', { reason: 'Chủ đóng cửa', window_days: 30 })).status, 400, 'tối thiểu 60 ngày');
    const tm = (await s.sys.post('/api/platform/tenants/PKZ/termination', { reason: 'Chủ đóng cửa phòng khám' })).data;
    assert.equal(tm.window_days, 90); assert.equal(tm.window_end, L.addDays(today, 90));
    assert.equal(s.p.tenants.rowOf('PKZ').status, 'read_only');
    const run = async (d) => (await s.sys.post('/api/platform/billing/run', { today: d })).data;
    // Chưa xác nhận: không xóa dù quá hạn cửa sổ
    assert.deepEqual((await run(L.addDays(today, 200))).terminations, []);
    assert.equal((await own.post('/api/sub/termination/confirm', { received: true, retention_plan: 'Lưu tại kho hồ sơ của phòng khám' })).status, 409, 'phải xuất trước');
    // Xuất vẫn chạy khi chỉ đọc; không lộ mật khẩu/2FA
    const mf = await own.post('/api/sub/export');
    assert.equal(mf.status, 200, JSON.stringify(mf.data)); assert.ok(mf.data.tables.some(t => t.name === 'users' && t.rows >= 2)); assert.match(mf.data.sha256, /^[0-9a-f]{64}$/);
    const data = await own.get('/api/sub/export/data'); assert.equal(data.status, 200);
    assert.ok(!/password_hash|totp_secret|backup_codes/.test(typeof data.data === 'string' ? data.data : JSON.stringify(data.data)));
    assert.equal((await own.get('/api/sub/termination')).data.termination.status, 'export_ready');
    assert.equal((await own.post('/api/sub/termination/confirm', { received: false, retention_plan: 'Lưu tại kho hồ sơ' })).status, 400);
    assert.equal((await own.post('/api/sub/termination/confirm', { received: true, retention_plan: '' })).status, 400);
    // Hợp đồng lưu trữ riêng chặn xóa
    assert.equal((await own.post('/api/sub/termination/confirm', { received: true, retention_plan: 'Lưu tại kho hồ sơ của phòng khám' })).status, 200);
    await s.sys.put('/api/platform/subscriptions/PKZ', { retention_contract: true });
    assert.deepEqual((await run(L.addDays(today, 91))).terminations, []);
    assert.equal((await s.sys.post('/api/platform/tenants/PKZ/termination/execute', { today: L.addDays(today, 91) })).status, 409);
    await s.sys.put('/api/platform/subscriptions/PKZ', { retention_contract: false });
    assert.deepEqual((await run(L.addDays(today, 89))).terminations, [], 'chưa hết cửa sổ 90 ngày');
    const dbFile = path.resolve(s.dataDir, s.p.tenants.rowOf('PKZ').db_path); assert.ok(fs.existsSync(dbFile));
    assert.deepEqual((await run(L.addDays(today, 90))).terminations, ['PKZ']);
    const t = s.p.tenants.rowOf('PKZ');
    assert.equal(t.status, 'closed'); assert.match(t.dek_wrapped, /^destroyed:/); assert.ok(!fs.existsSync(dbFile));
    assert.ok((await s.sys.get('/api/platform/audit?tenant=PKZ')).data.some(a => a.action === 'tenant_data_deleted'));
    assert.equal((await s.client().post('/api/auth/login?clinic=PKZ', { username: 'chu_pkz', password: 'MatKhau2026own' })).status, 401);
  } finally { await s.stop(); }
});