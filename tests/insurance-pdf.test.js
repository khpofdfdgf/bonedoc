// KT-24: PDF hồ sơ đề nghị thanh toán bảo hiểm + phiếu thu in có phần bảo hiểm chi trả / người bệnh trả.
const test = require('node:test');
const assert = require('node:assert');
const { start } = require('./helper');
const U = require('../modules/pharmacy/util');

let t, d;
const cookies = new Map();   // helper.js không đưa cookie ra ngoài: đăng nhập lại bằng fetch để tải tệp nhị phân
const cookieOf = async (c) => {
  if (!cookies.has(c)) {
    const u = t.db.get('SELECT username FROM users WHERE id = ?', c.userId).username;
    const r = await fetch(t.base + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'clinic' }, body: JSON.stringify({ username: u, password: 'Passw0rd123x' }) });
    assert.equal(r.status, 200); cookies.set(c, r.headers.get('set-cookie').split(';')[0]);
  }
  return cookies.get(c);
};
const raw = async (c, url) => { const r = await fetch(t.base + url, { headers: { cookie: await cookieOf(c), 'X-Requested-With': 'clinic' } }); return { status: r.status, type: r.headers.get('content-type'), disp: r.headers.get('content-disposition'), buf: Buffer.from(await r.arrayBuffer()) }; };

test.before(async () => {
  t = await start();
  t.acc = await t.login('accountant'); t.mgr = await t.login('manager'); t.rec = await t.login('receptionist'); t.cash = await t.login('cashier');
  const ins = (await t.mgr.post('/api/ph/partners', { name: 'Bảo hiểm PDF', types: ['insurance'] })).data.id;
  const plan = (await t.acc.post('/api/ph/insurance/plans', { partner_id: ins, name: 'Gói PDF', insurer_pct: 80, limit_amount: 0, coverage: { services: '*', drugs: true } })).data.id;
  const pid = t.db.run('INSERT INTO patients(code, full_name) VALUES (?,?)', 'BNPDF1', 'Nguyễn Văn PDF').id;
  const vid = t.db.run('INSERT INTO visits(code, patient_id, branch_id, registered_at) VALUES (?,?,1,?)', 'LKPDF1', pid, U.today() + 'T08:00').id;
  const sid = t.db.run('INSERT INTO services(code, name, category, price) VALUES (?,?,?,?)', 'DVPDF', 'Khám PDF', 'exam', 250000).id;
  t.db.run('INSERT INTO visit_services(visit_id, service_id, quantity, unit_price) VALUES (?,?,1,?)', vid, sid, 250000);
  const pol = (await t.acc.post('/api/ph/insurance/policies', { patient_id: pid, plan_id: plan, policy_no: 'HD-PDF-1', valid_from: U.addDays(U.today(), -30), valid_to: U.addDays(U.today(), 300) })).data.id;
  assert.equal((await t.acc.post('/api/ph/insurance/lines', { visit_id: vid, policy_id: pol })).status, 200);
  const cl = (await t.acc.post('/api/ph/insurance/claims', { partner_id: ins, from: U.addDays(U.today(), -2), to: U.addDays(U.today(), 2) })).data;
  d = { ins, plan, pid, vid, pol, claim: cl };
});
test.after(() => t.stop());

test('PDF hồ sơ bảo hiểm tải được, đúng loại tệp, chỉ kế toán / quản lý, có ghi nhật ký', async () => {
  const r = await raw(t.acc, `/api/ph/insurance/claims/${d.claim.id}/pdf`);
  assert.equal(r.status, 200); assert.match(r.type, /application\/pdf/); assert.match(r.disp, new RegExp(`ho-so-bao-hiem-${d.claim.code}\\.pdf`));
  assert.equal(r.buf.subarray(0, 5).toString(), '%PDF-'); assert.match(r.buf.subarray(-8).toString(), /%%EOF/);
  assert.ok(r.buf.length > 1500);
  assert.equal((await raw(t.mgr, `/api/ph/insurance/claims/${d.claim.id}/pdf`)).status, 200);
  assert.equal((await raw(t.rec, `/api/ph/insurance/claims/${d.claim.id}/pdf`)).status, 403);
  assert.equal((await raw(t.acc, '/api/ph/insurance/claims/99999/pdf')).status, 404);
  assert.ok(t.db.get("SELECT 1 x FROM audit_log WHERE action = 'export_pdf' AND entity = 'ph_ins_claim' AND entity_id = ?", String(d.claim.id)));
});

test('PDF nhiều lượt tự sang trang và vẫn hợp lệ', async () => {
  const ins = d.ins; let n = 0;
  for (let i = 0; i < 70; i++) {
    t.db.run("INSERT INTO ph_ins_lines(visit_id, patient_id, policy_id, plan_id, partner_id, branch_id, visit_date, total, insurer_amount, patient_amount, detail, created_by, created_at) VALUES (?,?,?,?,?,1,?,?,?,?,'[]',1,?)",
      d.vid + 1000 + i, d.pid, d.pol, d.plan, ins, U.addDays(U.today(), 20), 100000, 80000, 20000, new Date().toISOString()); n++;
  }
  const cl = (await t.acc.post('/api/ph/insurance/claims', { partner_id: ins, from: U.addDays(U.today(), 19), to: U.addDays(U.today(), 21) })).data;
  assert.equal(cl.lines, n);
  const r = await raw(t.acc, `/api/ph/insurance/claims/${cl.id}/pdf`);
  assert.equal(r.status, 200); const txt = r.buf.toString('latin1');
  assert.ok(/\/Count (\d+)/.test(txt) && Number(txt.match(/\/Count (\d+)/)[1]) >= 2, 'nhiều hơn một trang');
});

test('phiếu in có phần bảo hiểm chi trả / người bệnh trả (gọi insurance.split); không có bảo hiểm thì không có phần này', async () => {
  const mk = (visit, pat, n, sub) => t.db.run(`INSERT INTO fin_receipts(code, visit_id, patient_id, branch_id, counter, cashier_id, subtotal, bhyt_pay, third_pay, patient_gross, patient_due, status, created_at)
    VALUES (?,?,?,1,'Q1',1,?,0,0,?,?,'active',?)`, n, visit, pat, sub, sub, sub, U.today() + 'T09:00').id;
  const rc = mk(d.vid, d.pid, 'BK-PDF-1', 250000);
  t.db.run('INSERT INTO fin_receipt_items(receipt_id, kind, ref_id, name, qty, unit_price, amount, patient_amount) VALUES (?,?,?,?,?,?,?,?)', rc, 'service', 0, 'Khám PDF', 1, 250000, 250000, 250000);
  const p = await t.cash.get(`/api/finance/receipts/${rc}/print`);
  assert.equal(p.status, 200, JSON.stringify(p.data));
  assert.deepEqual({ ...p.data.insurance }, { plan_name: 'Gói PDF', policy_no: 'HD-PDF-1', total: 250000, insurer_amount: 200000, patient_amount: 50000, source: 'calc' });
  // hợp đồng hết hạn: split từ chối (409) -> dùng số đã ghi nhận
  t.db.run("UPDATE ph_ins_policies SET valid_to = ? WHERE id = ?", U.addDays(U.today(), -5), d.pol);
  const q2 = await t.cash.get(`/api/finance/receipts/${rc}/print`);
  assert.equal(q2.data.insurance.source, 'recorded'); assert.equal(q2.data.insurance.insurer_amount, 200000);
  // lượt khám không có bảo hiểm
  const pid2 = t.db.run('INSERT INTO patients(code, full_name) VALUES (?,?)', 'BNPDF2', 'Người bệnh hai').id, vid2 = t.db.run('INSERT INTO visits(code, patient_id, branch_id) VALUES (?,?,1)', 'LKPDF2', pid2).id;
  const rc2 = mk(vid2, pid2, 'BK-PDF-2', 100000);
  assert.equal((await t.cash.get(`/api/finance/receipts/${rc2}/print`)).data.insurance, null);
});
