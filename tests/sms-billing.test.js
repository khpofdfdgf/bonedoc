// Hóa đơn dịch vụ SMS theo tháng (platform/modules/billing.js): số đoạn từ sms.usage x đơn giá, dòng taxable, một lần cho mỗi phòng khám + tháng.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

process.env.CLINIC_KEY = 'a'.repeat(64);
process.env.PLATFORM_ADMIN_PASSWORD = 'SysAdmin2026x';
const { createPlatform } = require('../core/platform');
const L = require('../platform/modules/billing/lib');
const { vnParts } = require('../platform/modules/sms/lib');

const tmp = (p) => fs.mkdtempSync(path.join(process.env.KIROCREW_SCRATCH || os.tmpdir(), p));
// Tháng (giờ VN) hiện tại và tháng trước: không phụ thuộc giờ trong ngày.
const cur = vnParts().day.slice(0, 7), prev = L.addMonths(cur + '-01', -1).slice(0, 7), prev2 = L.addMonths(cur + '-01', -2).slice(0, 7);

async function start() {
  const p = createPlatform({ dataDir: tmp('smsb-data-'), webDir: tmp('smsb-web-'), publicDir: '', modulesDir: tmp('smsb-mods-'), log: () => {} });
  await new Promise((r) => p.server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${p.server.address().port}`;
  for (const [code, name] of [['PKA', 'PK A'], ['PKB', 'PK B'], ['PKC', 'PK C']]) p.createTenant({ code, name, plan_code: 'standard', owner_username: 'chu_' + code.toLowerCase() }, null, '127.0.0.1');
  const jar = {};
  const call = async (method, url, body) => {
    const res = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'clinic', cookie: jar.c || '' }, body: body === undefined ? undefined : JSON.stringify(body) });
    const sc = res.headers.getSetCookie?.()[0]; if (sc) jar.c = sc.split(';')[0];
    return { status: res.status, data: res.headers.get('content-type')?.includes('json') ? await res.json() : await res.text() };
  };
  const stop = () => new Promise((r) => { p.server.close(() => { p.close(); r(); }); p.server.closeAllConnections?.(); });
  const log = (code, month, status, segments, day = '15T05:00:00.000Z') => p.pdb.run("INSERT INTO sms_log(created_at, tenant_code, kind, phone_hash, phone_mask, segments, provider, status) VALUES (?,?,'notice','h','x',?,'esms',?)", `${month}-${day}`, code, segments, status);
  return { p, call, stop, log };
}
const login = async (s) => assert.equal((await s.call('POST', '/api/platform/login', { username: 'sysadmin', password: process.env.PLATFORM_ADMIN_PASSWORD })).status, 200);

test('hóa đơn SMS: số đoạn đúng (bỏ mô phỏng / lỗi), thành tiền, thuế theo ngày lập, không lập hai lần, 0 đoạn không lập, tháng chưa kết thúc bị từ chối', async () => {
  const s = await start();
  try {
    assert.equal((await s.call('GET', '/api/platform/billing/sms')).status, 401);
    assert.equal((await s.call('POST', '/api/platform/billing/sms/invoice', { month: prev })).status, 401);
    await login(s);
    // PKA: 3 + 2 (sent, delivered) tính; mock, failed, queued, tháng khác không tính. Tin lúc 00:30 ngày 1 giờ VN (17:30Z hôm trước) thuộc tháng này.
    s.log('PKA', prev, 'sent', 3); s.log('PKA', prev, 'delivered', 2); s.log('PKA', prev, 'mock', 9); s.log('PKA', prev, 'failed', 7); s.log('PKA', prev, 'queued', 4);
    s.log('PKA', prev2, 'sent', 50); s.log('PKA', cur, 'sent', 60);
    s.p.pdb.run("INSERT INTO sms_log(created_at, tenant_code, kind, phone_hash, phone_mask, segments, provider, status) VALUES (?, 'PKA', 'notice', 'h', 'x', 1, 'esms', 'sent')", new Date(Date.parse(prev + '-01T00:30:00+07:00')).toISOString());
    s.log('PKB', prev, 'sent', 4); s.log('PKC', prev, 'mock', 5);
    await s.call('PUT', '/api/platform/billing/config', { sms_segment_price: 400, vat_reduction_end_date: '2099-12-31' });

    const pv = (await s.call('GET', '/api/platform/billing/sms?month=' + prev)).data;
    assert.equal(pv.ended, true); assert.equal(pv.unit_price, 400);
    const a = pv.items.find((x) => x.tenant_code === 'PKA');
    assert.deepEqual([a.segments, a.amount, a.reason], [6, 2400, null]);
    assert.equal(pv.items.find((x) => x.tenant_code === 'PKC').reason, 'zero');

    // tháng chưa kết thúc / sai định dạng bị từ chối
    for (const m of [cur, L.addMonths(cur + '-01', 1).slice(0, 7), '2026-13', 'abc']) assert.equal((await s.call('POST', '/api/platform/billing/sms/invoice', { month: m })).status, 400, m);

    // một phòng khám, thuế 8% (ngày lập <= ngày hết giảm thuế)
    const r = await s.call('POST', '/api/platform/billing/sms/invoice', { month: prev, tenant: 'pka' });
    assert.equal(r.status, 200, JSON.stringify(r.data));
    assert.equal(r.data.issued.length, 1); assert.equal(r.data.issued[0].segments, 6); assert.equal(r.data.issued[0].amount, 2400);
    const inv = (await s.call('GET', '/api/platform/invoices/' + r.data.issued[0].invoice_id)).data;
    const [y, m] = prev.split('-');
    assert.equal(inv.kind, 'sms'); assert.equal(inv.tenant_code, 'PKA'); assert.equal(inv.period_start, prev + '-01');
    assert.equal(inv.lines.length, 1); assert.equal(inv.lines[0].desc, `Dịch vụ SMS tháng ${m}/${y}: 6 đoạn tin`);
    assert.deepEqual([inv.lines[0].vat_rate, inv.subtotal, inv.vat_amount, inv.total], [8, 2400, 192, 2592]);
    assert.equal(inv.status, 'unpaid');

    // không lập lần hai
    const again = await s.call('POST', '/api/platform/billing/sms/invoice', { month: prev, tenant: 'PKA' });
    assert.deepEqual([again.data.issued.length, again.data.skipped[0].skipped], [0, 'already']);

    // mọi phòng khám: chỉ PKB (PKA đã lập, PKC 0 đoạn); sau ngày hết giảm thuế dùng vat_rate_after
    await s.call('PUT', '/api/platform/billing/config', { vat_reduction_end_date: '2000-01-01', vat_rate_after: 10 });
    const all = (await s.call('POST', '/api/platform/billing/sms/invoice', { month: prev })).data;
    assert.deepEqual(all.issued.map((x) => x.tenant_code), ['PKB']);
    assert.deepEqual(all.skipped.map((x) => [x.tenant_code, x.skipped]).sort(), [['PKA', 'already'], ['PKC', 'zero']]);
    const b = (await s.call('GET', '/api/platform/invoices/' + all.issued[0].invoice_id)).data;
    assert.deepEqual([b.lines[0].desc.endsWith('4 đoạn tin'), b.subtotal, b.vat_amount, b.total], [true, 1600, 160, 1760]);
    assert.equal(s.p.pdb.get("SELECT COUNT(*) n FROM bill_invoices WHERE kind = 'sms'").n, 2);
    assert.equal(s.p.pdb.get("SELECT COUNT(*) n FROM bill_invoices WHERE tenant_code = 'PKC'").n, 0, '0 đoạn không lập');

    // audit
    assert.equal(s.p.pdb.all("SELECT action FROM platform_audit WHERE action = 'sms_invoice_issue'").length, 3);

    // đóng hóa đơn SMS không đổi gói / hạn thuê bao
    const before = s.p.pdb.get("SELECT plan_code, period_end FROM tenants WHERE code = 'PKB'");
    assert.equal((await s.call('POST', `/api/platform/invoices/${all.issued[0].invoice_id}/pay`, { reference: 'CK-001' })).status, 200);
    assert.deepEqual(s.p.pdb.get("SELECT plan_code, period_end FROM tenants WHERE code = 'PKB'"), before);
  } finally { await s.stop(); }
});

test('hóa đơn SMS: tác vụ hằng ngày tự lập tháng trước, chạy lại không lập thêm; không có cổng SMS thì bỏ qua; giá 0 không lập', async () => {
  const s = await start();
  try {
    await login(s);
    s.log('PKA', prev, 'delivered', 1234);
    const run1 = (await s.call('POST', '/api/platform/billing/run', {})).data;
    assert.equal(run1.sms_invoices.length, 1);
    const inv = s.p.pdb.get("SELECT * FROM bill_invoices WHERE kind = 'sms'");
    assert.match(JSON.parse(inv.lines)[0].desc, /: 1\.234 đoạn tin$/);
    assert.equal(inv.subtotal, 1234 * 500, 'đơn giá mặc định 500');
    assert.equal((await s.call('POST', '/api/platform/billing/run', {})).data.sms_invoices.length, 0);
    assert.equal(s.p.pdb.get("SELECT COUNT(*) n FROM bill_invoices WHERE kind = 'sms'").n, 1);
    assert.equal(s.p.pdb.all("SELECT 1 FROM platform_audit WHERE action = 'sms_invoice_auto'").length, 1);
    // giá 0: không lập
    s.log('PKB', prev, 'sent', 2);
    await s.call('PUT', '/api/platform/billing/config', { sms_segment_price: 0 });
    assert.equal((await s.call('POST', '/api/platform/billing/sms/invoice', { month: prev, tenant: 'PKB' })).data.skipped[0].skipped, 'no_price');
    // không có cổng SMS: bỏ qua
    await s.call('PUT', '/api/platform/billing/config', { sms_segment_price: 500 });
    delete s.p.tenants.open('PKA').app.ctx.platform.services.sms;   // cùng đối tượng với pctx.services
    assert.equal((await s.call('POST', '/api/platform/billing/sms/invoice', { month: prev, tenant: 'PKB' })).data.skipped[0].skipped, 'no_sms');
    assert.equal((await s.call('GET', '/api/platform/billing/sms')).data.enabled, false);
    assert.equal((await s.call('POST', '/api/platform/billing/run', {})).data.sms_invoices.length, 0);
  } finally { await s.stop(); }
});