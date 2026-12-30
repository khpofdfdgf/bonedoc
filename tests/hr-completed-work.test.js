const test = require('node:test');
const assert = require('node:assert/strict');
const { start } = require('./helper');

let seq = 0;
const pad = (n) => String(n).padStart(2, '0');
const localMonth = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; };

async function setup() {
  const t = await start();
  const hr = await t.login('hr'), acc = await t.login('accountant'), mgr = await t.login('manager'), cashier = await t.login('cashier');
  const doc = await t.login('doctor'), tech = await t.login('technician'), tech2 = await t.login('technician');
  await t.admin.put(`/api/users/${doc.userId}`, { practice_license_no: 'CCHN-I3-1' });
  await t.admin.put(`/api/users/${tech.userId}`, { practice_license_no: 'KTV-I3-1' });
  await t.admin.put(`/api/users/${tech2.userId}`, { practice_license_no: 'KTV-I3-2' });
  const db = t.db;
  db.run("UPDATE settings SET value = '2020-01-01T00:00:00.000Z' WHERE key = 'completion.go_live_at'");
  const mkEmp = async (user, position = 'KTV') => {
    const n = ++seq;
    const r = await hr.post('/api/hr/employees', { full_name: `NV I3 ${n}`, dob: '1990-01-01', national_id: String(500000000000 + n), join_date: '2020-01-01', position, user_id: user.userId, branch_id: 1 });
    assert.equal(r.status, 200, JSON.stringify(r.data));
    return r.data.id;
  };
  const mkService = (category, price) => db.run('INSERT INTO services(code, name, category, price) VALUES (?,?,?,?)', `I3S${++seq}`, `DV ${category}`, category, price).id;
  const mkPatientVisit = (doctorId) => {
    const pid = db.run('INSERT INTO patients(code, full_name) VALUES (?,?)', `I3P${++seq}`, 'BN I3').id;
    return db.run("INSERT INTO visits(code, patient_id, doctor_id, status, registered_at) VALUES (?,?,?, 'done', '2026-12-15T08:00')", `I3V${++seq}`, pid, doctorId).id;
  };
  const mkVs = (visitId, serviceId, price, orderedBy, status = 'done') => db.run(
    "INSERT INTO visit_services(visit_id, service_id, quantity, unit_price, ordered_by, status, result_at) VALUES (?,?,?,?,?,?, '2026-12-15T10:00')",
    visitId, serviceId, 1, price, orderedBy, status).id;
  const addResult = (vsId, userId) => db.run('INSERT INTO clinical_order_results(visit_service_id, result_by) VALUES (?,?)', vsId, userId).id;
  const comp = () => t.app.ctx.services.completions;
  const directEvent = (vsId, performer, occurredAt = '2026-12-15T03:00:00.000Z') => comp().completeService(null, {
    visit_service_id: vsId, source_type: 'direct_result', source_id: vsId, transition: 'direct_result',
    actor_user_id: performer, occurred_at: occurredAt, credits: [{ user_id: performer, credit_role: 'performer', work_qty: 1 }],
  });
  const mkPeriod = (month = '2026-12') => db.run("INSERT INTO hr_pay_periods(month, from_date, to_date, standard_days, status, created_by) VALUES (?,?,?,26,'draft',1)",
    month, `${month}-01`, `${month}-31`).id;
  return { t, db, hr, acc, mgr, cashier, doc, tech, tech2, mkEmp, mkService, mkPatientVisit, mkVs, addResult, comp, directEvent, mkPeriod };
}

const kpiSetup = async (s, user, position = 'KTV') => {
  const empId = await s.mkEmp(user, position);
  const tpl = await s.hr.post('/api/hr/kpi/templates', { position, name: `KPI ${position}`, items: [
    { name: 'Việc hoàn thành', weight: 60, target: 2, source: 'completed_work' },
    { name: 'Lượt được gán', weight: 40, target: 10, source: 'visits' },
  ] });
  assert.equal(tpl.status, 200, JSON.stringify(tpl.data));
  const cy = await s.hr.post('/api/hr/kpi/cycles', { name: `Kỳ ${position}`, kind: 'month', from_date: '2026-12-01', to_date: '2026-12-31' });
  assert.equal(cy.status, 200, JSON.stringify(cy.data));
  const opened = await s.hr.post(`/api/hr/kpi/cycles/${cy.data.id}/open-reviews`, { employee_ids: [empId], template_id: tpl.data.id });
  assert.equal(opened.data.created, 1, JSON.stringify(opened.data));
  const rv = s.db.get('SELECT * FROM hr_kpi_reviews WHERE cycle_id = ? AND employee_id = ?', cy.data.id, empId);
  return { empId, tpl, cy, rv };
};

test('KPI-01: cùng user nhiều vai trò trên một event tính một việc, by_role tách riêng', async () => {
  const s = await setup();
  try {
    const svc = s.mkService('lab', 100000), v = s.mkPatientVisit(s.doc.userId), vs = s.mkVs(v, svc, 100000, s.doc.userId);
    s.db.run("UPDATE visit_services SET status = 'ordered' WHERE id = ?", vs);
    s.comp().completeService(null, {
      visit_service_id: vs, source_type: 'lab_order', source_id: vs, transition: 'lab_release', actor_user_id: s.tech.userId,
      occurred_at: '2026-12-15T03:00:00.000Z',
      credits: [
        { user_id: s.tech.userId, credit_role: 'collector', work_qty: 1 },
        { user_id: s.tech.userId, credit_role: 'starter', work_qty: 1 },
        { user_id: s.tech.userId, credit_role: 'performer', work_qty: 1 },
        { user_id: s.tech.userId, credit_role: 'approver', work_qty: 1 },
      ],
    });
    const r = await s.hr.get(`/api/hr/completed-work?from=2026-12-01&to=2026-12-31&user_id=${s.tech.userId}`);
    assert.equal(r.status, 200, JSON.stringify(r.data));
    const row = r.data.items.find(x => x.user_id === s.tech.userId);
    assert.equal(row.work_count, 1);
    assert.equal(row.work_qty, 1);
    assert.deepEqual(row.by_role, { collector: 1, starter: 1, performer: 1, approver: 1 });
    assert.equal(r.data.pre_contract, false);
  } finally { await s.t.stop(); }
});

test('KPI-02: kỳ trước go-live trả pre_contract; kỳ cắt ngang có partial và chỉ tính phần sau', async () => {
  const s = await setup();
  try {
    s.db.run("UPDATE settings SET value = '2027-01-01T00:00:00.000Z' WHERE key = 'completion.go_live_at'");
    const { rv } = await kpiSetup(s, s.tech, 'KTV KPI 2');
    const pre = await s.hr.get(`/api/hr/kpi/reviews/${rv.id}/auto`);
    const item = Object.values(pre.data).find(x => x.source === 'completed_work');
    assert.deepEqual(item, { value: null, score: null, source: 'completed_work', from: '2026-12-01', to: '2026-12-31', pre_contract: true });

    s.db.run("UPDATE settings SET value = '2026-12-20T00:00:00.000Z' WHERE key = 'completion.go_live_at'");
    const svc = s.mkService('lab', 100000), v = s.mkPatientVisit(s.doc.userId), vs = s.mkVs(v, svc, 100000, s.doc.userId);
    s.directEvent(vs, s.tech.userId, '2026-12-21T03:00:00.000Z');
    const partial = await s.hr.get(`/api/hr/kpi/reviews/${rv.id}/auto`);
    const pItem = Object.values(partial.data).find(x => x.source === 'completed_work');
    assert.equal(pItem.pre_contract, false);
    assert.equal(pItem.partial, true);
    assert.equal(pItem.value, 1);
  } finally { await s.t.stop(); }
});

test('KPI-03: template source completed_work trả value/score; source visits giữ nguyên', async () => {
  const s = await setup();
  try {
    const { rv } = await kpiSetup(s, s.tech, 'KTV KPI 3');
    const svc = s.mkService('lab', 100000), v = s.mkPatientVisit(s.doc.userId), vs = s.mkVs(v, svc, 100000, s.doc.userId);
    s.directEvent(vs, s.tech.userId);
    const auto = await s.hr.get(`/api/hr/kpi/reviews/${rv.id}/auto`);
    const cw = Object.values(auto.data).find(x => x.source === 'completed_work');
    assert.equal(cw.value, 1);
    assert.equal(cw.score, 50);
    const visits = Object.values(auto.data).find(x => !x.source);
    assert.deepEqual(visits, { value: 0, score: 0 });
  } finally { await s.t.stop(); }
});

test('KPI-04: refund không đổi A/B; void trừ đúng kỳ', async () => {
  const s = await setup();
  try {
    const svc = s.mkService('lab', 100000), v = s.mkPatientVisit(s.doc.userId), vs = s.mkVs(v, svc, 100000, s.doc.userId);
    s.directEvent(vs, s.tech.userId, '2026-12-15T03:00:00.000Z');
    const before = s.comp().summary({ from: '2026-12-01', to: '2026-12-31', userId: s.tech.userId }).items[0];
    assert.equal(before.work_count, 1);
    s.db.tx(() => s.comp().reverse(null, { kind: 'refund', refund_id: 991, actor_user_id: s.acc.userId, occurred_at: '2026-12-16T03:00:00.000Z', allocations: [{ visit_service_id: vs, credits: [{ user_id: s.tech.userId, credit_role: 'performer', pay_eligible: 1, amount: -50000 }] }] }));
    const afterRefund = s.comp().summary({ from: '2026-12-01', to: '2026-12-31', userId: s.tech.userId }).items[0];
    assert.equal(afterRefund.work_count, 1);
    const original = s.db.get("SELECT id FROM completion_events WHERE event_type = 'service_completed' AND visit_service_id = ?", vs);
    s.db.tx(() => s.comp().reverse(null, { kind: 'void', event_id: original.id, actor_user_id: s.acc.userId, reason: 'Ghi nhầm', occurred_at: '2026-12-17T03:00:00.000Z' }));
    const afterVoid = s.comp().summary({ from: '2026-12-01', to: '2026-12-31', userId: s.tech.userId }).items[0];
    assert.equal(afterVoid.work_count, 0);
  } finally { await s.t.stop(); }
});

test('KPI-05: /auto không tự review/finalize và không tạo adjustment', async () => {
  const s = await setup();
  try {
    const { rv } = await kpiSetup(s, s.tech, 'KTV KPI 5');
    const svc = s.mkService('lab', 100000), v = s.mkPatientVisit(s.doc.userId), vs = s.mkVs(v, svc, 100000, s.doc.userId);
    s.directEvent(vs, s.tech.userId);
    assert.equal((await s.hr.get(`/api/hr/kpi/reviews/${rv.id}/auto`)).status, 200);
    assert.equal(s.db.get('SELECT status FROM hr_kpi_reviews WHERE id = ?', rv.id).status, 'draft');
    assert.equal(s.db.get('SELECT COUNT(*) n FROM hr_adjustments').n, 0);
  } finally { await s.t.stop(); }
});

async function commissionFixture(s) {
  const { db, doc, tech, tech2, acc } = s;
  const eDoc = await s.mkEmp(doc, 'Bác sĩ'), eTech = await s.mkEmp(tech, 'KTV'), eTech2 = await s.mkEmp(tech2, 'KTV2');
  const v = s.mkPatientVisit(doc.userId);
  const directSvc = s.mkService('lab', 1000000), splitSvc = s.mkService('pt', 4000000), partnerSvc = s.mkService('sa', 500000);
  const directVs = s.mkVs(v, directSvc, 1000000, doc.userId);
  const splitVs = s.mkVs(v, splitSvc, 4000000, doc.userId);
  const partnerVs = s.mkVs(v, partnerSvc, 500000, doc.userId);
  s.addResult(directVs, tech.userId);
  s.addResult(splitVs, tech.userId);
  s.directEvent(directVs, tech.userId);
  s.comp().completeService(null, {
    visit_service_id: splitVs, source_type: 'lab_order', source_id: splitVs, transition: 'lab_release', actor_user_id: tech.userId,
    occurred_at: '2026-12-15T03:00:00.000Z', credits: [{ user_id: tech.userId, credit_role: 'performer', work_qty: 1 }],
  });
  s.comp().completeService(null, {
    visit_service_id: partnerVs, source_type: 'partner_accept', source_id: partnerVs, transition: 'partner_accept', actor_user_id: tech.userId,
    occurred_at: '2026-12-15T03:00:00.000Z', external: true, credits: [],
  });
  assert.equal((await acc.post('/api/hr/commission-rules', { name: 'Direct orderer', category: 'lab', type: 'fixed', fixed_amount: 50000 })).status, 200);
  assert.equal((await acc.post('/api/hr/commission-rules', { name: 'Performer KTV', category: 'lab', role: 'performer', staff_role: 'technician', rate: 0.1 })).status, 200);
  assert.equal((await acc.post('/api/hr/commission-rules', { name: 'PT tiered', category: 'pt', type: 'tiered', tiers: [{ from: 0, rate: 0.05 }, { from: 3000000, rate: 0.1 }] })).status, 200);
  assert.equal((await acc.post('/api/hr/commission-rules', { name: 'Partner', category: 'sa', rate: 0.1, min_total: 100000 })).status, 200);
  assert.equal((await acc.post('/api/hr/commission-splits', { visit_service_id: splitVs, shares: [{ user_id: doc.userId, pct: 60 }, { user_id: tech2.userId, pct: 40 }] })).status, 200);
  // refund trực tiếp cho dịch vụ direct, có đủ fin_refunds/receipt item để legacy và shadow cùng nhìn thấy.
  const rc = db.run(`INSERT INTO fin_receipts(code, visit_id, patient_id, cashier_id, subtotal, patient_gross, patient_due, created_at) VALUES ('PT-I3', ?, (SELECT patient_id FROM visits WHERE id = ?), 1, 1000000, 1000000, 1000000, '2026-12-15T11:00')`, v, v).id;
  const item = db.run(`INSERT INTO fin_receipt_items(receipt_id, kind, ref_id, name, qty, unit_price, amount, patient_amount) VALUES (?, 'service', ?, 'DV', 1, 1000000, 1000000, 1000000)`, rc, directVs).id;
  const rf = db.run(`INSERT INTO fin_refunds(receipt_id, amount, method, reason, item_ids, status, requested_by, paid_at) VALUES (?, 400000, 'cash', 'hoàn một phần', ?, 'paid', 1, '2026-12-20T09:00')`, rc, JSON.stringify([item])).id;
  db.tx(() => s.comp().reverse(null, {
    kind: 'refund', refund_id: rf, actor_user_id: acc.userId, occurred_at: '2026-12-20T03:00:00.000Z', reason: 'hoàn một phần',
    allocations: [{ visit_service_id: directVs, credits: [
      { user_id: doc.userId, credit_role: 'orderer', pay_eligible: 1, amount: -400000 },
      { user_id: tech.userId, credit_role: 'performer', pay_eligible: 1, amount: -400000 },
    ] }],
  }));
  const periodId = s.mkPeriod();
  return { eDoc, eTech, eTech2, directVs, splitVs, partnerVs, periodId, rf };
}

test('PAY-01: direct/lab/partner/refund có split, rule, tier và refund scale khớp legacy', async () => {
  const s = await setup();
  try {
    const { eDoc, eTech, eTech2, periodId } = await commissionFixture(s);
    for (const empId of [eDoc, eTech, eTech2]) {
      const r = await s.acc.get(`/api/hr/payroll/periods/${periodId}/commission/${empId}/reconcile`);
      assert.equal(r.status, 200, JSON.stringify(r.data));
      assert.equal(r.data.diff, 0, JSON.stringify(r.data));
      assert.equal(r.data.legacy_total, r.data.event_shadow_total);
      assert.ok(r.data.lines.every(x => x.diff === 0), JSON.stringify(r.data.lines));
    }
  } finally { await s.t.stop(); }
});

test('PAY-02: chưa có rule performer thì không thêm tiền performer, legacy/shadow vẫn khớp', async () => {
  const s = await setup();
  try {
    const eDoc = await s.mkEmp(s.doc, 'Bác sĩ'), eTech = await s.mkEmp(s.tech, 'KTV');
    const svc = s.mkService('lab', 1000000), v = s.mkPatientVisit(s.doc.userId), vs = s.mkVs(v, svc, 1000000, s.doc.userId);
    s.addResult(vs, s.tech.userId);
    s.directEvent(vs, s.tech.userId);
    await s.acc.post('/api/hr/commission-rules', { name: 'Orderer only', category: 'lab', rate: 0.1 });
    const periodId = s.mkPeriod();
    for (const empId of [eDoc, eTech]) {
      const r = await s.acc.get(`/api/hr/payroll/periods/${periodId}/commission/${empId}/reconcile`);
      assert.equal(r.data.diff, 0, JSON.stringify(r.data));
      assert.ok(r.data.lines.every(x => x.role !== 'performer'), JSON.stringify(r.data.lines));
    }
  } finally { await s.t.stop(); }
});

test('PAY-03: refund paid ghi reversal cùng transaction, retry không nhân đôi, scale khớp legacy', async () => {
  const s = await setup();
  try {
    const eDoc = await s.mkEmp(s.doc, 'Bác sĩ'), eTech = await s.mkEmp(s.tech, 'KTV');
    const svc = s.mkService('lab', 1000000), v = s.mkPatientVisit(s.doc.userId), vs = s.mkVs(v, svc, 1000000, s.doc.userId);
    s.addResult(vs, s.tech.userId);
    s.directEvent(vs, s.tech.userId);
    await s.acc.post('/api/hr/commission-rules', { name: 'Orderer', category: 'lab', rate: 0.1 });
    await s.acc.post('/api/hr/commission-rules', { name: 'Performer', category: 'lab', role: 'performer', rate: 0.1 });
    await s.cashier.post('/api/finance/shifts/open', { counter: 'Q1' });
    const rc = await s.cashier.post('/api/finance/receipts', { visit_id: v, items: [{ kind: 'service', ref_id: vs }] });
    assert.equal(rc.status, 200, JSON.stringify(rc.data));
    assert.equal((await s.cashier.post(`/api/finance/receipts/${rc.data.id}/pay`, { method: 'cash', amount: 1000000, tendered: 1000000 })).status, 200);
    const itemId = s.db.get('SELECT id FROM fin_receipt_items WHERE receipt_id = ?', rc.data.id).id;
    const rf = await s.cashier.post('/api/finance/refunds', { receipt_id: rc.data.id, amount: 250000, reason: 'Hoàn một phần', method: 'cash', item_ids: [itemId] });
    assert.equal(rf.status, 200, JSON.stringify(rf.data));
    assert.equal((await s.mgr.post(`/api/finance/refunds/${rf.data.id}/approve`, {})).status, 200);
    assert.equal((await s.cashier.post(`/api/finance/refunds/${rf.data.id}/pay`)).status, 200);
    const events = s.db.all("SELECT * FROM completion_events WHERE event_type = 'service_reversed' AND reversal_kind = 'refund' AND source_id = ?", rf.data.id);
    assert.equal(events.length, 1);
    const credits = s.db.all('SELECT * FROM completion_credits WHERE event_id = ?', events[0].id);
    assert.ok(credits.length >= 2);
    assert.ok(credits.every(x => x.amount < 0 && x.work_qty === 0));
    assert.equal((await s.cashier.post(`/api/finance/refunds/${rf.data.id}/pay`)).status, 409);
    assert.equal(s.db.all("SELECT * FROM completion_events WHERE event_type = 'service_reversed' AND reversal_kind = 'refund' AND source_id = ?", rf.data.id).length, 1);
    const periodId = s.mkPeriod(localMonth());
    for (const empId of [eDoc, eTech]) {
      const r = await s.acc.get(`/api/hr/payroll/periods/${periodId}/commission/${empId}/reconcile`);
      assert.equal(r.data.diff, 0, JSON.stringify(r.data));
    }
  } finally { await s.t.stop(); }
});

test('PAY-04: doctorMetrics và source visits giữ nguyên, không đổi thành completion', async () => {
  const s = await setup();
  try {
    const { rv } = await kpiSetup(s, s.doc, 'Bác sĩ KPI');
    const svc = s.mkService('lab', 100000), v = s.mkPatientVisit(s.doc.userId), vs = s.mkVs(v, svc, 100000, s.doc.userId);
    s.directEvent(vs, s.doc.userId);
    const auto = await s.hr.get(`/api/hr/kpi/reviews/${rv.id}/auto`);
    const visits = Object.values(auto.data).find(x => !x.source);
    assert.equal(visits.value, 1, 'visits vẫn đếm lượt gán, không phải completion');
    const report = await s.mgr.get('/api/adm/reports/doctors?from=2026-12-01&to=2026-12-31');
    assert.equal(report.status, 200, JSON.stringify(report.data));
    const row = report.data.rows.find(x => x.doctor_id === s.doc.userId);
    assert.equal(row.visits, 1);
  } finally { await s.t.stop(); }
});

test('PAY-05: refund hai dòng cùng visit_service_id giữ đủ credit, retry idempotent, reconcile từng dòng', async () => {
  const s = await setup();
  try {
    const eDoc = await s.mkEmp(s.doc, 'Bác sĩ'), eTech = await s.mkEmp(s.tech, 'KTV');
    const svc = s.mkService('lab', 1000000), v = s.mkPatientVisit(s.doc.userId), vs = s.mkVs(v, svc, 1000000, s.doc.userId);
    s.addResult(vs, s.tech.userId);
    s.directEvent(vs, s.tech.userId);
    assert.equal((await s.acc.post('/api/hr/commission-rules', {
      name: 'I8 tiered', category: 'lab', type: 'tiered', tiers: [{ from: 0, rate: 0.05 }, { from: 700000, rate: 0.1 }],
    })).status, 200);
    assert.equal((await s.acc.post('/api/hr/commission-rules', {
      name: 'I8 performer fixed', category: 'lab', role: 'performer', type: 'fixed', fixed_amount: 25000,
    })).status, 200);
    const rc = s.db.run(`INSERT INTO fin_receipts(code, visit_id, patient_id, cashier_id, subtotal, patient_gross, patient_due, created_at)
      VALUES ('PT-I8-MULTI', ?, (SELECT patient_id FROM visits WHERE id = ?), 1, 1500000, 1500000, 1500000, '2026-12-15T11:00')`, v, v).id;
    const item1 = s.db.run(`INSERT INTO fin_receipt_items(receipt_id, kind, ref_id, name, qty, unit_price, amount, patient_amount)
      VALUES (?, 'service', ?, 'DV dòng 1', 1, 1000000, 1000000, 1000000)`, rc, vs).id;
    const item2 = s.db.run(`INSERT INTO fin_receipt_items(receipt_id, kind, ref_id, name, qty, unit_price, amount, patient_amount)
      VALUES (?, 'service', ?, 'DV dòng 2', 1, 500000, 500000, 500000)`, rc, vs).id;
    await s.cashier.post('/api/finance/shifts/open', { counter: 'Q1' });
    assert.equal((await s.cashier.post(`/api/finance/receipts/${rc}/pay`, { method: 'cash', amount: 1500000, tendered: 1500000 })).status, 200);
    const rf = await s.cashier.post('/api/finance/refunds', {
      receipt_id: rc, amount: 1500000, reason: 'Hoàn hai dòng', method: 'cash', item_ids: [item1, item2],
    });
    assert.equal(rf.status, 200, JSON.stringify(rf.data));
    assert.equal((await s.mgr.post(`/api/finance/refunds/${rf.data.id}/approve`, {})).status, 200);
    assert.equal((await s.cashier.post(`/api/finance/refunds/${rf.data.id}/pay`)).status, 200);

    const rev = s.db.all("SELECT * FROM completion_events WHERE event_type = 'service_reversed' AND reversal_kind = 'refund' AND source_id = ?", rf.data.id);
    assert.equal(rev.length, 1);
    assert.equal(rev[0].subject_type, 'refund');
    const cr = s.db.all('SELECT * FROM completion_credits WHERE event_id = ?', rev[0].id);
    for (const role of ['orderer', 'performer']) {
      const rows = cr.filter(x => x.credit_role === role);
      assert.equal(rows.length, 1, `${role} giữ một credit tổng cho unique bốn cột`);
      assert.equal(rows[0].amount, -1500000, `${role} không được mất dòng 500000`);
      const alloc = s.db.all(`SELECT * FROM completion_credit_allocations WHERE credit_id = ? ORDER BY source_id`, rows[0].id);
      assert.deepEqual(alloc.map(x => x.source_id), [item1, item2].sort((a, b) => a - b));
      assert.deepEqual(alloc.map(x => x.amount), [-1000000, -500000]);
    }
    assert.equal((await s.cashier.post(`/api/finance/refunds/${rf.data.id}/pay`)).status, 409);
    assert.equal(s.db.get("SELECT COUNT(*) n FROM completion_events WHERE event_type = 'service_reversed' AND reversal_kind = 'refund' AND source_id = ?", rf.data.id).n, 1);

    const periodId = s.mkPeriod(localMonth());
    for (const empId of [eDoc, eTech]) {
      const r = await s.acc.get(`/api/hr/payroll/periods/${periodId}/commission/${empId}/reconcile`);
      assert.equal(r.status, 200, JSON.stringify(r.data));
      assert.equal(r.data.diff, 0, JSON.stringify(r.data));
      const refundLines = r.data.lines.filter(x => x.receipt_item_id);
      assert.deepEqual([...new Set(refundLines.map(x => x.receipt_item_id))].sort((a, b) => a - b), [item1, item2].sort((a, b) => a - b));
      assert.ok(refundLines.every(x => x.diff === 0), JSON.stringify(refundLines));
    }
  } finally { await s.t.stop(); }
});

test('PAY-06: bỏ API commissionShadow trùng nguồn; reconcile vẫn là đường đối chiếu duy nhất', async () => {
  const s = await setup();
  try {
    assert.equal(s.comp().commissionShadow, undefined);
  } finally { await s.t.stop(); }
});
