// KT-24: công ty bảo hiểm, gói bảo hiểm, tách phần bảo hiểm chi trả và phần bệnh nhân tự trả, hồ sơ thanh toán theo kỳ, công nợ phải thu.
// Chưa gửi hồ sơ điện tử cho công ty bảo hiểm (cần đăng ký với từng công ty): bảng kê xuất CSV mở bằng Excel.
const U = require('./util');
const pdf = require('../../core/pdf');
const { today, nowIso, isDate, nextCode, inScope } = U;
const ST = { draft: 'Nháp', sent: 'Đã gửi', approved: 'Đã duyệt', rejected: 'Bị từ chối', paid: 'Đã thanh toán' };

function routes(r, ctx) {
  const { db } = ctx;
  const RD = ['accountant', 'cashier', 'receptionist', 'manager'], WR = ['accountant', 'manager'];

  const planCheck = (q, b, cur = {}) => {
    const o = { ...cur, ...b };
    const p = db.get('SELECT * FROM ph_partners WHERE id = ?', o.partner_id);
    if (!p || !p.types.split(',').includes('insurance')) q.fail(400, 'Đối tác phải thuộc loại bảo hiểm');
    if (!String(o.name || '').trim()) q.fail(400, 'Thiếu tên gói bảo hiểm');
    if (!(o.insurer_pct >= 0 && o.insurer_pct <= 100)) q.fail(400, 'Tỷ lệ bảo hiểm chi trả phải trong 0..100');
    if (!(Number.isInteger(o.limit_amount) && o.limit_amount >= 0)) q.fail(400, 'Hạn mức phải là số nguyên >= 0 (0 = không giới hạn)');
    const cov = typeof o.coverage === 'string' ? JSON.parse(o.coverage || '{}') : (o.coverage || {});
    if (typeof cov !== 'object' || Array.isArray(cov)) q.fail(400, 'coverage phải là đối tượng');
    return { ...o, coverage: JSON.stringify(cov) };
  };
  const planOut = (p) => ({ ...p, coverage: JSON.parse(p.coverage || '{}'), patient_pct: 100 - p.insurer_pct });
  r.get('/api/ph/insurance/plans', RD, () => db.all('SELECT p.*, t.name AS partner_name FROM ph_ins_plans p JOIN ph_partners t ON t.id = p.partner_id ORDER BY t.name, p.name').map(planOut));
  r.post('/api/ph/insurance/plans', WR, (q) => {
    const o = planCheck(q, { limit_amount: 0, coverage: {}, ...q.body });
    const { id } = db.run('INSERT INTO ph_ins_plans(partner_id, name, insurer_pct, limit_amount, coverage, exclusions) VALUES (?,?,?,?,?,?)', o.partner_id, String(o.name).trim(), o.insurer_pct, o.limit_amount, o.coverage, o.exclusions ?? null);
    q.audit('create', 'ph_ins_plan', id, { name: o.name, pct: o.insurer_pct, limit: o.limit_amount }); return { id };
  });
  r.put('/api/ph/insurance/plans/:id', WR, (q) => {
    const id = Number(q.params.id), cur = db.get('SELECT * FROM ph_ins_plans WHERE id = ?', id);
    if (!cur) q.fail(404, 'Không thấy gói bảo hiểm');
    const o = planCheck(q, q.body, cur);
    db.run('UPDATE ph_ins_plans SET name = ?, insurer_pct = ?, limit_amount = ?, coverage = ?, exclusions = ?, active = ? WHERE id = ?', o.name, o.insurer_pct, o.limit_amount, o.coverage, o.exclusions ?? null, q.body.active === undefined ? cur.active : +!!q.body.active, id);
    q.audit('update', 'ph_ins_plan', id, { old: { pct: cur.insurer_pct, limit: cur.limit_amount }, new: { pct: o.insurer_pct, limit: o.limit_amount } }); return { ok: true };
  });

  r.get('/api/ph/insurance/policies', RD, (q) => {
    const pid = Number(q.query.patient_id);
    if (!pid) q.fail(400, 'Cần patient_id');
    const pt = db.get('SELECT branch_id FROM patients WHERE id = ?', pid);
    if (!pt) q.fail(404, 'Không thấy bệnh nhân');
    inScope(q, pt.branch_id, 'patients');
    q.audit('read', 'ph_ins_policies', pid);
    return db.all('SELECT x.*, p.name AS plan_name, p.insurer_pct FROM ph_ins_policies x JOIN ph_ins_plans p ON p.id = x.plan_id WHERE x.patient_id = ? ORDER BY x.id DESC', pid);
  });
  r.post('/api/ph/insurance/policies', RD, (q) => {
    const b = q.body, pt = db.get('SELECT * FROM patients WHERE id = ?', b.patient_id), plan = db.get('SELECT * FROM ph_ins_plans WHERE id = ? AND active = 1', b.plan_id);
    if (!pt) q.fail(404, 'Không thấy bệnh nhân');
    inScope(q, pt.branch_id, 'patients');
    if (!plan) q.fail(404, 'Không thấy gói bảo hiểm');
    if (!String(b.policy_no || '').trim()) q.fail(400, 'Thiếu số hợp đồng bảo hiểm');
    if (!isDate(b.valid_from) || !isDate(b.valid_to) || b.valid_to < b.valid_from) q.fail(400, 'Thời hạn hợp đồng bảo hiểm không hợp lệ');
    const { id } = db.run('INSERT INTO ph_ins_policies(patient_id, plan_id, policy_no, valid_from, valid_to) VALUES (?,?,?,?,?)', pt.id, plan.id, String(b.policy_no).trim(), b.valid_from, b.valid_to);
    q.audit('create', 'ph_ins_policy', id, { patient_id: pt.id, plan_id: plan.id }); return { id };
  });

  // ---------- Tính phần bảo hiểm / phần bệnh nhân của một lượt khám
  function split(q, { visit_id, policy_id }) {
    const visit = db.get('SELECT * FROM visits WHERE id = ?', visit_id);
    if (!visit) q.fail(404, 'Không thấy lượt khám');
    inScope(q, visit.branch_id, 'patients');
    const pol = db.get('SELECT * FROM ph_ins_policies WHERE id = ? AND active = 1', policy_id);
    if (!pol) q.fail(404, 'Không thấy hợp đồng bảo hiểm của bệnh nhân');
    if (pol.patient_id !== visit.patient_id) q.fail(409, 'Hợp đồng bảo hiểm không thuộc bệnh nhân của lượt khám');
    const date = String(visit.registered_at || '').slice(0, 10) || today();
    if (date < pol.valid_from || date > pol.valid_to) q.fail(409, 'Lượt khám nằm ngoài thời hạn hợp đồng bảo hiểm');
    const plan = db.get('SELECT * FROM ph_ins_plans WHERE id = ?', pol.plan_id);
    if (!plan.active) q.fail(409, 'Gói bảo hiểm đã ngừng');
    const cov = JSON.parse(plan.coverage || '{}'), svcCats = cov.services ?? '*';
    const raw = [];
    for (const s of db.all(`SELECT vs.service_id, vs.quantity, vs.unit_price, s.name, s.category FROM visit_services vs JOIN services s ON s.id = vs.service_id WHERE vs.visit_id = ? AND vs.status <> 'cancelled'`, visit.id))
      raw.push({ kind: 'service', ref_id: s.service_id, name: s.name, amount: Math.round(s.quantity * s.unit_price),
        covered: (svcCats === '*' || [].concat(svcCats).includes(s.category)) && !(cov.excluded_service_ids || []).includes(s.service_id) });
    const drugs = new Map();
    for (const di of db.all(`SELECT di.id, di.drug_id, di.qty, di.unit_price, d.name FROM ph_dispense_items di JOIN ph_dispenses x ON x.id = di.dispense_id JOIN prescriptions p ON p.id = x.prescription_id JOIN drugs d ON d.id = di.drug_id WHERE p.visit_id = ?`, visit.id)) {
      const ret = db.get('SELECT COALESCE(SUM(qty),0) AS s FROM ph_return_items WHERE dispense_item_id = ?', di.id).s, amt = Math.round((di.qty - ret) * di.unit_price);
      const x = drugs.get(di.drug_id) ?? { kind: 'drug', ref_id: di.drug_id, name: di.name, amount: 0, covered: cov.drugs !== false && !(cov.excluded_drug_ids || []).includes(di.drug_id) };
      x.amount += amt; drugs.set(di.drug_id, x);
    }
    raw.push(...[...drugs.values()].filter(x => x.amount !== 0));
    const used = db.get('SELECT COALESCE(SUM(insurer_amount),0) AS s FROM ph_ins_lines WHERE policy_id = ? AND voided = 0 AND visit_id <> ? AND visit_date >= ? AND visit_date <= ?', pol.id, visit.id, pol.valid_from, pol.valid_to).s;
    let room = plan.limit_amount > 0 ? Math.max(0, plan.limit_amount - used) : Infinity, capped = false;
    const lines = raw.map(x => {
      let ins = x.covered ? Math.round(x.amount * plan.insurer_pct / 100) : 0;
      if (ins > room) { ins = room; capped = true; }
      room -= ins;
      return { ...x, insurer: ins, patient: x.amount - ins };
    });
    const total = lines.reduce((s, x) => s + x.amount, 0), ins = lines.reduce((s, x) => s + x.insurer, 0);
    return { visit_id: visit.id, patient_id: visit.patient_id, branch_id: visit.branch_id, visit_date: date, policy_id: pol.id, plan_id: plan.id, partner_id: plan.partner_id, plan_name: plan.name,
      insurer_pct: plan.insurer_pct, lines, total, insurer_amount: ins, patient_amount: total - ins, limit: { limit: plan.limit_amount, used, remaining: plan.limit_amount > 0 ? Math.max(0, plan.limit_amount - used - ins) : null, capped } };
  }
  ctx.services.insurance = { split: (q, o) => split(q, o) };
  r.post('/api/ph/insurance/calc', RD, (q) => { q.audit('read', 'ph_ins_calc', q.body.visit_id); return split(q, q.body); });
  r.post('/api/ph/insurance/lines', RD, (q) => {
    const s = split(q, q.body);
    if (db.get('SELECT 1 AS x FROM ph_ins_lines WHERE visit_id = ? AND voided = 0', s.visit_id)) q.fail(409, 'Lượt khám này đã được ghi nhận bảo hiểm');
    if (s.total <= 0) q.fail(409, 'Lượt khám chưa có khoản nào để tính bảo hiểm');
    const { id } = db.run(`INSERT INTO ph_ins_lines(visit_id, patient_id, policy_id, plan_id, partner_id, branch_id, visit_date, total, insurer_amount, patient_amount, detail, created_by, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      s.visit_id, s.patient_id, s.policy_id, s.plan_id, s.partner_id, s.branch_id, s.visit_date, s.total, s.insurer_amount, s.patient_amount, JSON.stringify(s.lines), q.user.id, nowIso());
    q.audit('create', 'ph_ins_line', id, { visit_id: s.visit_id, insurer: s.insurer_amount, patient: s.patient_amount }); return { id, total: s.total, insurer_amount: s.insurer_amount, patient_amount: s.patient_amount };
  });
  r.post('/api/ph/insurance/lines/:id/void', WR, (q) => {
    const l = db.get('SELECT * FROM ph_ins_lines WHERE id = ?', Number(q.params.id));
    if (!l) q.fail(404, 'Không thấy dòng bảo hiểm');
    if (l.claim_id) q.fail(409, 'Dòng đã nằm trong hồ sơ thanh toán');
    if (!String(q.body.reason || '').trim()) q.fail(400, 'Phải có lý do');
    db.run('UPDATE ph_ins_lines SET voided = 1 WHERE id = ?', l.id);
    q.audit('void', 'ph_ins_line', l.id, { reason: q.body.reason }); return { ok: true };
  });
  r.get('/api/ph/insurance/lines', WR, (q) => {
    const sc = q.scope.sql('l.branch_id', 'reports');
    return db.all(`SELECT l.id, l.visit_id, l.visit_date, l.total, l.insurer_amount, l.patient_amount, l.claim_id, l.voided, p.name AS partner_name, pol.policy_no FROM ph_ins_lines l
      JOIN ph_partners p ON p.id = l.partner_id JOIN ph_ins_policies pol ON pol.id = l.policy_id WHERE ${sc.sql} AND (? IS NULL OR l.partner_id = ?) ORDER BY l.id DESC LIMIT 300`, ...sc.params, q.query.partner_id ?? null, q.query.partner_id ?? null);
  });

  // ---------- Hồ sơ thanh toán theo kỳ
  const claimOut = (c) => ({ ...c, lines: db.all(`SELECT l.id, l.visit_date, l.total, l.insurer_amount, l.patient_amount, pol.policy_no, pt.code AS patient_code FROM ph_ins_lines l JOIN ph_ins_policies pol ON pol.id = l.policy_id
    JOIN patients pt ON pt.id = l.patient_id WHERE l.claim_id = ? ORDER BY l.visit_date, l.id`, c.id) });
  const loadClaim = (q) => { const c = db.get('SELECT c.*, p.name AS partner_name FROM ph_ins_claims c JOIN ph_partners p ON p.id = c.partner_id WHERE c.id = ?', Number(q.params.id)); if (!c) q.fail(404, 'Không thấy hồ sơ'); return c; };
  r.post('/api/ph/insurance/claims', WR, (q) => {
    const { partner_id, from, to } = q.body;
    if (!db.get('SELECT 1 AS x FROM ph_partners WHERE id = ?', partner_id)) q.fail(404, 'Không thấy công ty bảo hiểm');
    if (!isDate(from) || !isDate(to) || to < from) q.fail(400, 'Kỳ thanh toán không hợp lệ');
    const sc = q.scope.sql('branch_id', 'reports');
    const lines = db.all(`SELECT id, insurer_amount FROM ph_ins_lines WHERE partner_id = ? AND claim_id IS NULL AND voided = 0 AND visit_date >= ? AND visit_date <= ? AND ${sc.sql}`, partner_id, from, to, ...sc.params);
    if (!lines.length) q.fail(409, 'Không có dòng bảo hiểm nào chưa vào hồ sơ trong kỳ này');
    return db.tx(() => {
      const total = lines.reduce((s, l) => s + l.insurer_amount, 0), code = nextCode(db, 'BH', 'ph_ins_claims');
      const id = db.run('INSERT INTO ph_ins_claims(code, partner_id, period_from, period_to, total_requested, created_by, created_at) VALUES (?,?,?,?,?,?,?)', code, partner_id, from, to, total, q.user.id, nowIso()).id;
      for (const l of lines) db.run('UPDATE ph_ins_lines SET claim_id = ? WHERE id = ?', id, l.id);
      q.audit('create', 'ph_ins_claim', id, { code, total, lines: lines.length }); return { id, code, total_requested: total, lines: lines.length };
    });
  });
  r.get('/api/ph/insurance/claims', WR, (q) => db.all('SELECT c.*, p.name AS partner_name FROM ph_ins_claims c JOIN ph_partners p ON p.id = c.partner_id WHERE (? IS NULL OR c.status = ?) ORDER BY c.id DESC LIMIT 200', q.query.status ?? null, q.query.status ?? null));
  r.get('/api/ph/insurance/claims/:id', WR, (q) => { q.audit('read', 'ph_ins_claim', q.params.id); return claimOut(loadClaim(q)); });
  r.post('/api/ph/insurance/claims/:id/send', WR, (q) => {
    const c = loadClaim(q);
    if (c.status !== 'draft') q.fail(409, 'Chỉ gửi hồ sơ nháp');
    db.run("UPDATE ph_ins_claims SET status = 'sent', sent_at = ? WHERE id = ?", nowIso(), c.id);
    q.audit('send', 'ph_ins_claim', c.id, { total: c.total_requested }); return { status: 'sent' };
  });
  r.post('/api/ph/insurance/claims/:id/decide', WR, (q) => {
    const c = loadClaim(q), d = q.body.decision;
    if (c.status !== 'sent') q.fail(409, 'Chỉ ghi kết quả cho hồ sơ đã gửi');
    if (d === 'rejected') {
      if (!String(q.body.reason || '').trim()) q.fail(400, 'Hồ sơ bị từ chối phải ghi lý do');
      db.run("UPDATE ph_ins_claims SET status = 'rejected', reject_reason = ?, decided_at = ? WHERE id = ?", q.body.reason, nowIso(), c.id);
    } else if (d === 'approved') {
      const ap = q.body.total_approved ?? c.total_requested;
      if (!(Number.isInteger(ap) && ap > 0 && ap <= c.total_requested)) q.fail(400, 'Số tiền được duyệt phải là số nguyên trong (0, số đề nghị]');
      db.run("UPDATE ph_ins_claims SET status = 'approved', total_approved = ?, decided_at = ? WHERE id = ?", ap, nowIso(), c.id);
    } else q.fail(400, 'decision phải là approved | rejected');
    q.audit(d, 'ph_ins_claim', c.id, { reason: q.body.reason ?? null, total_approved: q.body.total_approved ?? null }); return { status: d };
  });
  r.post('/api/ph/insurance/claims/:id/pay', WR, (q) => {
    const c = loadClaim(q);
    if (c.status !== 'approved') q.fail(409, 'Chỉ ghi thanh toán cho hồ sơ đã duyệt');
    db.run("UPDATE ph_ins_claims SET status = 'paid', paid_at = ?, paid_amount = total_approved WHERE id = ?", nowIso(), c.id);
    q.audit('pay', 'ph_ins_claim', c.id, { amount: c.total_approved }); return { status: 'paid', paid_amount: c.total_approved };
  });
  // Hồ sơ bị từ chối: gửi lại bằng hồ sơ mới mang các dòng cũ
  r.post('/api/ph/insurance/claims/:id/resubmit', WR, (q) => {
    const c = loadClaim(q);
    if (c.status !== 'rejected' || c.resubmitted_to) q.fail(409, 'Chỉ gửi lại hồ sơ bị từ chối và chưa gửi lại');
    return db.tx(() => {
      const code = nextCode(db, 'BH', 'ph_ins_claims');
      const id = db.run('INSERT INTO ph_ins_claims(code, partner_id, period_from, period_to, total_requested, resubmit_of, created_by, created_at) VALUES (?,?,?,?,?,?,?,?)', code, c.partner_id, c.period_from, c.period_to, c.total_requested, c.id, q.user.id, nowIso()).id;
      db.run('UPDATE ph_ins_lines SET claim_id = ? WHERE claim_id = ?', id, c.id);
      db.run('UPDATE ph_ins_claims SET resubmitted_to = ? WHERE id = ?', id, c.id);
      q.audit('resubmit', 'ph_ins_claim', c.id, { new_claim: code }); return { id, code, status: 'draft' };
    });
  });
  r.get('/api/ph/insurance/claims/:id/export', WR, (q) => {
    const c = claimOut(loadClaim(q));
    q.audit('export', 'ph_ins_claim', c.id);
    return q.file(U.toCsv(['Hồ sơ', 'Số hợp đồng BH', 'Mã bệnh nhân', 'Ngày khám', 'Tổng chi phí', 'BH chi trả', 'Bệnh nhân tự trả'],
      c.lines.map(l => [c.code, l.policy_no, l.patient_code, l.visit_date, l.total, l.insurer_amount, l.patient_amount])), 'text/csv; charset=utf-8', `ho-so-bao-hiem-${c.code}.csv`);
  });
  // PDF hồ sơ đề nghị thanh toán gửi công ty bảo hiểm: mỗi lượt một dòng (BH chi trả / người bệnh trả), có tổng. Chỉ mã bệnh nhân, không tên (như bản CSV).
  const vnd = (n) => String(Math.round(Number(n) || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const dmy = (d) => String(d || '').slice(0, 10).split('-').reverse().join('/');
  r.get('/api/ph/insurance/claims/:id/pdf', WR, (q) => {
    const c = claimOut(loadClaim(q));
    if (c.lines.length > 5000) q.fail(409, 'Hồ sơ quá 5.000 dòng, hãy xuất CSV');
    const org = db.get('SELECT name FROM branches ORDER BY id LIMIT 1')?.name || ctx.tenant?.name || 'Phòng khám';
    const now = new Date(), p2 = (n) => String(n).padStart(2, '0'), at = `${p2(now.getDate())}/${p2(now.getMonth() + 1)}/${now.getFullYear()} ${p2(now.getHours())}:${p2(now.getMinutes())}`;
    let buf;
    try {
      const doc = pdf.create({ title: `Hồ sơ đề nghị thanh toán ${c.code}`, author: org });
      doc.header(() => ({ left: org, right: `Hồ sơ ${c.code}` })).footer();
      doc.heading('HỒ SƠ ĐỀ NGHỊ THANH TOÁN BẢO HIỂM', 1);
      doc.text(`Kính gửi: ${c.partner_name}`, { bold: true, gap: 2 });
      doc.text(`Mã hồ sơ: ${c.code}   Kỳ thanh toán: ${dmy(c.period_from)} - ${dmy(c.period_to)}   Trạng thái: ${(ST[c.status] || c.status)}`, { gap: 2 });
      doc.text(`Người xuất: ${q.user.full_name || q.user.username}   Giờ xuất: ${at}`, { size: 9, color: '#555555', gap: 8 });
      const tot = c.lines.reduce((a, l) => ({ t: a.t + l.total, i: a.i + l.insurer_amount, p: a.p + l.patient_amount }), { t: 0, i: 0, p: 0 });
      doc.table({ size: 9, zebra: true, columns: [{ label: 'STT', width: 0.7, align: 'right' }, { label: 'Ngày khám', width: 1.5 }, { label: 'Số hợp đồng BH', width: 2.2 }, { label: 'Mã bệnh nhân', width: 1.8 },
        { label: 'Tổng chi phí', width: 1.8, align: 'right' }, { label: 'BH chi trả', width: 1.8, align: 'right' }, { label: 'Người bệnh trả', width: 1.8, align: 'right' }],
      rows: [...c.lines.map((l, i) => [String(i + 1), dmy(l.visit_date), l.policy_no, l.patient_code, vnd(l.total), vnd(l.insurer_amount), vnd(l.patient_amount)]),
        ['', 'TỔNG', `${c.lines.length} lượt`, '', vnd(tot.t), vnd(tot.i), vnd(tot.p)]] });
      doc.space(8);
      doc.text(`Số tiền đề nghị thanh toán: ${vnd(c.total_requested)} đồng`, { bold: true, gap: 2 });
      doc.text('Đơn vị: đồng. Phần "BH chi trả" là số đề nghị công ty bảo hiểm thanh toán; phần "Người bệnh trả" do người bệnh thanh toán tại phòng khám.', { size: 8.5, color: '#555555' });
      buf = doc.end();
    } catch (e) { q.fail(500, 'Không tạo được PDF: ' + e.message); }
    q.audit('export_pdf', 'ph_ins_claim', c.id, { lines: c.lines.length });
    return q.file(buf, 'application/pdf', `ho-so-bao-hiem-${c.code}.pdf`);
  });
  // Công nợ phải thu = hồ sơ đã gửi (số đề nghị) + đã duyệt (số được duyệt), chưa thanh toán. Hồ sơ nháp, bị từ chối, dòng chưa vào hồ sơ báo riêng.
  r.get('/api/ph/insurance/receivable', WR, () => {
    const rows = db.all(`SELECT c.partner_id, p.name AS partner_name,
      COALESCE(SUM(CASE WHEN c.status = 'sent' THEN c.total_requested WHEN c.status = 'approved' THEN c.total_approved END),0) AS receivable,
      COALESCE(SUM(CASE WHEN c.status = 'draft' THEN c.total_requested END),0) AS draft,
      COALESCE(SUM(CASE WHEN c.status = 'rejected' AND c.resubmitted_to IS NULL THEN c.total_requested END),0) AS rejected,
      COALESCE(SUM(CASE WHEN c.status = 'paid' THEN c.paid_amount END),0) AS paid
      FROM ph_ins_claims c JOIN ph_partners p ON p.id = c.partner_id GROUP BY c.partner_id ORDER BY p.name`);
    return { rows, receivable: rows.reduce((s, x) => s + x.receivable, 0), unclaimed: db.get('SELECT COALESCE(SUM(insurer_amount),0) AS s FROM ph_ins_lines WHERE claim_id IS NULL AND voided = 0').s };
  });
}

module.exports = { routes };
