// KT-27: quy tắc hoa hồng theo hợp đồng, bảng đối soát theo kỳ, công nợ phải trả/phải thu, điều chỉnh sang kỳ sau.
// Nguồn giao dịch: xét nghiệm gửi ngoài (lab), chuyển tuyến (referral), hồ sơ bảo hiểm đã được duyệt (insurance). Giao dịch hủy/hoàn/hồ sơ bị từ chối bị loại.
// Hợp đồng áp dụng là hợp đồng đang hiệu lực tại NGÀY GIAO DỊCH. Bậc doanh số: mức bậc xác định theo tổng cơ sở tính của đối tác theo loại dịch vụ trong kỳ.
const U = require('./util');
const { nowIso, isDate, nextCode } = U;

const TYPES = ['lab', 'referral', 'insurance'];

function routes(r, ctx) {
  const { db } = ctx;
  const P = ['perm:pharmacy.commission'];

  // ---------- Quy tắc
  r.get('/api/ph/commission/rules', P, (q) => db.all(`SELECT x.*, c.contract_no, p.name AS partner_name FROM ph_comm_rules x JOIN ph_contracts c ON c.id = x.contract_id JOIN ph_partners p ON p.id = c.partner_id
    WHERE (? IS NULL OR c.partner_id = ?) ORDER BY x.id DESC`, q.query.partner_id ?? null, q.query.partner_id ?? null).map(x => ({ ...x, tiers: x.tiers ? JSON.parse(x.tiers) : null })));
  r.post('/api/ph/commission/rules', P, (q) => {
    const b = q.body, c = db.get('SELECT * FROM ph_contracts WHERE id = ?', b.contract_id);
    if (!c) q.fail(404, 'Không thấy hợp đồng');
    if (c.terminated) q.fail(409, 'Hợp đồng đã chấm dứt');
    const st = b.service_type ?? '*';
    if (st !== '*' && !TYPES.includes(st)) q.fail(400, 'service_type phải là * hoặc ' + TYPES.join(' | '));
    if (!['percent', 'fixed', 'tiered'].includes(b.kind)) q.fail(400, 'kind phải là percent | fixed | tiered');
    const dir = b.direction ?? 'pay';
    if (!['pay', 'receive'].includes(dir)) q.fail(400, 'direction phải là pay | receive');
    let value = Number(b.value ?? 0), tiers = null;
    if (b.kind === 'percent' && !(value >= 0 && value <= 100)) q.fail(400, 'Tỷ lệ phải trong 0..100');
    if (b.kind === 'fixed' && !(Number.isInteger(value) && value >= 0)) q.fail(400, 'Số tiền cố định phải là số nguyên >= 0');
    if (b.kind === 'tiered') {
      if (!Array.isArray(b.tiers) || !b.tiers.length || b.tiers.some(t => !(t.from >= 0) || !(t.rate >= 0 && t.rate <= 100))) q.fail(400, 'Bậc doanh số: [{ from >= 0, rate 0..100 }]');
      tiers = JSON.stringify([...b.tiers].sort((a, z) => a.from - z.from)); value = 0;
    }
    if ((b.valid_from && !isDate(b.valid_from)) || (b.valid_to && !isDate(b.valid_to))) q.fail(400, 'Ngày hiệu lực không hợp lệ');
    const { id } = db.run('INSERT INTO ph_comm_rules(contract_id, service_type, kind, value, tiers, direction, valid_from, valid_to, created_by, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)',
      c.id, st, b.kind, value, tiers, dir, b.valid_from ?? null, b.valid_to ?? null, q.user.id, nowIso());
    q.audit('create', 'ph_comm_rule', id, { contract: c.contract_no, service_type: st, kind: b.kind, value, tiers, direction: dir }); return { id };
  });
  r.post('/api/ph/commission/rules/:id/deactivate', P, (q) => {
    const x = db.get('SELECT * FROM ph_comm_rules WHERE id = ?', Number(q.params.id));
    if (!x) q.fail(404, 'Không thấy quy tắc');
    db.run('UPDATE ph_comm_rules SET active = 0 WHERE id = ?', x.id);
    q.audit('deactivate', 'ph_comm_rule', x.id, { kind: x.kind, value: x.value }); return { ok: true };
  });

  // ---------- Giao dịch phát sinh trong kỳ, chưa nằm trong bảng đối soát nào
  function txns(q, partner_id, from, to) {
    const sc = q.scope.sql('branch_id', 'reports'), taken = (t) => `NOT EXISTS (SELECT 1 FROM ph_comm_lines cl WHERE cl.source_type = '${t}' AND cl.source_id = x.id)`;
    const lab = db.all(`SELECT x.id, substr(x.collected_at,1,10) AS date, x.price_total AS base FROM ph_lab_orders x WHERE x.partner_id = ? AND x.status IN ('sent','resulted') AND substr(x.collected_at,1,10) >= ? AND substr(x.collected_at,1,10) <= ? AND ${sc.sql} AND ${taken('lab')}`, partner_id, from, to, ...sc.params)
      .map(x => ({ ...x, type: 'lab' }));
    const ref = db.all(`SELECT x.id, substr(x.referred_at,1,10) AS date, 0 AS base FROM ph_referrals x WHERE x.partner_id = ? AND x.status = 'active' AND substr(x.referred_at,1,10) >= ? AND substr(x.referred_at,1,10) <= ? AND ${sc.sql} AND ${taken('referral')}`, partner_id, from, to, ...sc.params)
      .map(x => ({ ...x, type: 'referral' }));
    const ins = db.all(`SELECT x.id, x.visit_date AS date, x.insurer_amount AS base FROM ph_ins_lines x JOIN ph_ins_claims c ON c.id = x.claim_id WHERE x.partner_id = ? AND x.voided = 0 AND c.status IN ('approved','paid')
      AND x.visit_date >= ? AND x.visit_date <= ? AND ${sc.sql} AND ${taken('insurance')}`, partner_id, from, to, ...sc.params).map(x => ({ ...x, type: 'insurance' }));
    return [...lab, ...ref, ...ins];
  }
  function ruleFor(partner_id, type, date) {
    const cs = db.all('SELECT * FROM ph_contracts WHERE partner_id = ? AND terminated = 0 AND start_date <= ? AND end_date >= ? ORDER BY start_date DESC, id DESC', partner_id, date, date);
    if (!cs.length) return null;
    for (const c of cs) {
      const rule = db.get(`SELECT * FROM ph_comm_rules WHERE contract_id = ? AND active = 1 AND (valid_from IS NULL OR valid_from <= ?) AND (valid_to IS NULL OR valid_to >= ?) AND service_type IN (?, '*')
        ORDER BY (service_type = ?) DESC, id DESC`, c.id, date, date, type, type);
      if (rule) return { contract: c, rule };
    }
    const c = cs.find(x => x.commission_pct > 0);   // dự phòng: tỷ lệ hoa hồng ghi trên hợp đồng (phía phòng khám trả đối tác)
    return c ? { contract: c, rule: { id: null, kind: 'percent', value: c.commission_pct, tiers: null, direction: 'pay' } } : { contract: cs[0], rule: null };
  }
  const rateOf = (rule, total) => { const t = JSON.parse(rule.tiers || '[]'); let rate = 0; for (const x of t) if (total >= x.from) rate = x.rate; return rate; };

  r.post('/api/ph/commission/statements', P, (q) => {
    const { partner_id, from, to } = q.body;
    if (!db.get('SELECT 1 AS x FROM ph_partners WHERE id = ?', partner_id)) q.fail(404, 'Không thấy đối tác');
    if (!isDate(from) || !isDate(to) || to < from) q.fail(400, 'Kỳ đối soát không hợp lệ');
    if (db.get("SELECT 1 AS x FROM ph_comm_statements WHERE partner_id = ? AND status = 'draft'", partner_id)) q.fail(409, 'Đối tác đang có bảng đối soát nháp: chốt hoặc hủy nháp trước');
    const list = txns(q, partner_id, from, to), totalBy = {};
    for (const t of list) totalBy[t.type] = (totalBy[t.type] ?? 0) + t.base;
    const adj = db.all('SELECT * FROM ph_comm_adjust WHERE partner_id = ? AND statement_id IS NULL ORDER BY id', partner_id), skipped = [], rows = [];
    for (const t of list) {
      const m = ruleFor(partner_id, t.type, t.date);
      if (!m) { skipped.push({ type: t.type, id: t.id, date: t.date, reason: 'Không có hợp đồng hiệu lực tại ngày giao dịch' }); continue; }
      if (!m.rule) { skipped.push({ type: t.type, id: t.id, date: t.date, reason: 'Hợp đồng không có quy tắc hoa hồng' }); continue; }
      const k = m.rule.kind, amount = k === 'fixed' ? Math.round(m.rule.value) : Math.round(t.base * (k === 'tiered' ? rateOf(m.rule, totalBy[t.type]) : m.rule.value) / 100);
      rows.push({ source_type: t.type, source_id: t.id, txn_date: t.date, service_type: t.type, base_amount: t.base, contract_id: m.contract.id, rule_id: m.rule.id, direction: m.rule.direction, amount });
    }
    if (!rows.length && !adj.length) q.fail(409, 'Không có giao dịch hoặc điều chỉnh nào để đối soát trong kỳ này', { skipped });
    return db.tx(() => {
      const code = nextCode(db, 'HH', 'ph_comm_statements');
      const id = db.run('INSERT INTO ph_comm_statements(code, partner_id, period_from, period_to, created_by, created_at) VALUES (?,?,?,?,?,?)', code, partner_id, from, to, q.user.id, nowIso()).id;
      for (const x of rows) db.run('INSERT INTO ph_comm_lines(statement_id, source_type, source_id, txn_date, service_type, base_amount, contract_id, rule_id, direction, amount) VALUES (?,?,?,?,?,?,?,?,?,?)',
        id, x.source_type, x.source_id, x.txn_date, x.service_type, x.base_amount, x.contract_id, x.rule_id, x.direction, x.amount);
      for (const a of adj) {
        db.run('INSERT INTO ph_comm_lines(statement_id, source_type, source_id, txn_date, service_type, base_amount, direction, amount, note) VALUES (?,?,?,?,?,?,?,?,?)', id, 'adjustment', a.id, to, 'adjustment', 0, a.direction, a.amount, a.reason);
        db.run('UPDATE ph_comm_adjust SET statement_id = ? WHERE id = ?', id, a.id);
      }
      const sum = (d) => db.get('SELECT COALESCE(SUM(amount),0) AS s FROM ph_comm_lines WHERE statement_id = ? AND direction = ?', id, d).s, pay = sum('pay'), rec = sum('receive');
      db.run('UPDATE ph_comm_statements SET total_pay = ?, total_receive = ?, net = ? WHERE id = ?', pay, rec, pay - rec, id);
      q.audit('create', 'ph_comm_statement', id, { code, partner_id, from, to, lines: rows.length, adjustments: adj.length, net: pay - rec });
      return { id, code, lines: rows.length, adjustments: adj.length, total_pay: pay, total_receive: rec, net: pay - rec, skipped };
    });
  });
  const load = (q) => { const s = db.get('SELECT s.*, p.name AS partner_name FROM ph_comm_statements s JOIN ph_partners p ON p.id = s.partner_id WHERE s.id = ?', Number(q.params.id)); if (!s) q.fail(404, 'Không thấy bảng đối soát'); return s; };
  r.get('/api/ph/commission/statements', P, (q) => db.all('SELECT s.*, p.name AS partner_name FROM ph_comm_statements s JOIN ph_partners p ON p.id = s.partner_id WHERE (? IS NULL OR s.partner_id = ?) ORDER BY s.id DESC LIMIT 200', q.query.partner_id ?? null, q.query.partner_id ?? null));
  r.get('/api/ph/commission/statements/:id', P, (q) => {
    const s = load(q);
    return { ...s, lines: db.all('SELECT * FROM ph_comm_lines WHERE statement_id = ? ORDER BY txn_date, id', s.id) };
  });
  r.get('/api/ph/commission/statements/:id/export', P, (q) => {
    const s = load(q), lines = db.all('SELECT * FROM ph_comm_lines WHERE statement_id = ? ORDER BY txn_date, id', s.id);
    q.audit('export', 'ph_comm_statement', s.id);
    return q.file(U.toCsv(['Bảng', 'Ngày', 'Loại', 'Mã giao dịch', 'Cơ sở tính', 'Chiều', 'Hoa hồng', 'Ghi chú'], lines.map(l => [s.code, l.txn_date, l.service_type, l.source_id, l.base_amount, l.direction === 'pay' ? 'Phòng khám trả' : 'Đối tác trả', l.amount, l.note ?? ''])), 'text/csv; charset=utf-8', `doi-soat-${s.code}.csv`);
  });
  r.post('/api/ph/commission/statements/:id/partner-ack', P, (q) => {
    const s = load(q);
    if (s.status !== 'draft') q.fail(409, 'Bảng đã chốt');
    if (!String(q.body.name || '').trim()) q.fail(400, 'Cần ghi tên người đại diện đối tác xác nhận');
    db.run('UPDATE ph_comm_statements SET partner_ack = ?, partner_ack_at = ? WHERE id = ?', String(q.body.name).trim(), nowIso(), s.id);
    q.audit('partner_ack', 'ph_comm_statement', s.id, { by: q.body.name }); return { ok: true };
  });
  r.post('/api/ph/commission/statements/:id/confirm', P, (q) => {
    const s = load(q);
    if (s.status !== 'draft') q.fail(409, 'Bảng đã chốt');
    if (!s.partner_ack) q.fail(409, 'Cần đối tác xác nhận bảng đối soát trước khi chốt');
    db.run("UPDATE ph_comm_statements SET status = 'confirmed', confirmed_by = ?, confirmed_at = ? WHERE id = ?", q.user.id, nowIso(), s.id);
    q.audit('confirm', 'ph_comm_statement', s.id, { net: s.net }); return { status: 'confirmed', net: s.net, payable: Math.max(0, s.net), receivable: Math.max(0, -s.net) };
  });
  r.post('/api/ph/commission/statements/:id/pay', P, (q) => {
    const s = load(q);
    if (s.status !== 'confirmed') q.fail(409, 'Chỉ thanh toán bảng đã chốt');
    db.run("UPDATE ph_comm_statements SET status = 'paid', paid_at = ?, pay_method = ?, pay_ref = ? WHERE id = ?", nowIso(), q.body.method ?? null, q.body.ref ?? null, s.id);
    q.audit('pay', 'ph_comm_statement', s.id, { net: s.net, method: q.body.method ?? null }); return { status: 'paid' };
  });
  r.post('/api/ph/commission/statements/:id/discard', P, (q) => {
    const s = load(q);
    if (s.status !== 'draft') q.fail(409, 'Bảng đã chốt, không hủy được (điều chỉnh ở kỳ sau)');
    db.tx(() => { db.run('UPDATE ph_comm_adjust SET statement_id = NULL WHERE statement_id = ?', s.id); db.run('DELETE FROM ph_comm_lines WHERE statement_id = ?', s.id); db.run('DELETE FROM ph_comm_statements WHERE id = ?', s.id); });
    q.audit('discard', 'ph_comm_statement', s.id, {}); return { ok: true };
  });
  // Điều chỉnh: kỳ đã chốt không sửa; sai sót được ghi ở đây và vào bảng đối soát kỳ kế tiếp.
  r.post('/api/ph/commission/adjustments', P, (q) => {
    const b = q.body;
    if (!db.get('SELECT 1 AS x FROM ph_partners WHERE id = ?', b.partner_id)) q.fail(404, 'Không thấy đối tác');
    if (!Number.isInteger(b.amount) || !b.amount) q.fail(400, 'Số tiền điều chỉnh phải là số nguyên khác 0 (âm = giảm)');
    if (!['pay', 'receive'].includes(b.direction ?? 'pay')) q.fail(400, 'direction phải là pay | receive');
    if (String(b.reason || '').trim().length < 3) q.fail(400, 'Phải có lý do điều chỉnh');
    const { id } = db.run('INSERT INTO ph_comm_adjust(partner_id, amount, direction, reason, ref_statement_id, created_by, created_at) VALUES (?,?,?,?,?,?,?)', b.partner_id, b.amount, b.direction ?? 'pay', b.reason, b.ref_statement_id ?? null, q.user.id, nowIso());
    q.audit('create', 'ph_comm_adjust', id, { partner_id: b.partner_id, amount: b.amount, reason: b.reason }); return { id };
  });
  r.get('/api/ph/commission/adjustments', P, (q) => db.all('SELECT * FROM ph_comm_adjust WHERE (? IS NULL OR partner_id = ?) ORDER BY id DESC LIMIT 200', q.query.partner_id ?? null, q.query.partner_id ?? null));
  // Công nợ hoa hồng: net > 0 phòng khám phải trả đối tác; net < 0 phải thu từ đối tác. Chỉ tính bảng đã chốt, chưa thanh toán.
  r.get('/api/ph/commission/balances', P, () => {
    const rows = db.all("SELECT s.partner_id, p.name AS partner_name, SUM(s.net) AS net, SUM(MAX(s.net, 0)) AS payable, SUM(MAX(-s.net, 0)) AS receivable FROM ph_comm_statements s JOIN ph_partners p ON p.id = s.partner_id WHERE s.status = 'confirmed' GROUP BY s.partner_id ORDER BY p.name");
    return { rows, payable: rows.reduce((s, x) => s + x.payable, 0), receivable: rows.reduce((s, x) => s + x.receivable, 0) };
  });
}

module.exports = { routes };
