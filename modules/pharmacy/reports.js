// KT-28: báo cáo kho và đối tác (lọc theo phạm vi khu vực phần 'reports'). KT-29: tra cứu nhật ký thao tác nhạy cảm của kho.
// Chưa làm: xuất PDF (không dùng thư viện ngoài), đặt lịch gửi email (cần nhà cung cấp email).
const U = require('./util');
const { isDate, today } = U;

function routes(r, ctx) {
  const { db } = ctx;
  const RP = ['manager', 'accountant'], RPW = ['manager', 'accountant', 'pharmacist'];
  const period = (q) => { const from = q.query.from, to = q.query.to; if (!isDate(from) || !isDate(to)) q.fail(400, 'Cần from, to (YYYY-MM-DD)'); return { from, to }; };
  const branchesIn = (q) => q.scope.sql('b.id', 'reports');

  // Giá trị tồn kho theo chi nhánh trong phạm vi báo cáo
  r.get('/api/ph/reports/inventory-value', RPW, (q) => {
    const sc = branchesIn(q), t = today();
    const rows = db.all(`SELECT b.id AS branch_id, b.name AS branch_name, COALESCE(SUM(x.qty_on_hand * x.unit_cost),0) AS value,
      COALESCE(SUM(CASE WHEN x.expiry_date < ? THEN x.qty_on_hand * x.unit_cost END),0) AS expired_value, COUNT(x.id) AS lots
      FROM branches b LEFT JOIN ph_batches x ON x.branch_id = b.id AND x.qty_on_hand > 0 WHERE ${sc.sql} GROUP BY b.id ORDER BY b.id`, t, ...sc.params)
      .map(x => ({ ...x, value: Math.round(x.value), expired_value: Math.round(x.expired_value) }));
    return { rows, total: rows.reduce((s, x) => s + x.value, 0) };
  });
  // Bán chạy / tồn chậm: lượng xuất (phát, bán lẻ, bán buôn) trong kỳ
  r.get('/api/ph/reports/movers', RPW, (q) => {
    const { from, to } = period(q), sc = q.scope.sql('l.branch_id', 'reports'), sc2 = q.scope.sql('x.branch_id', 'reports');
    const out = db.all(`SELECT l.drug_id, d.name, SUM(-l.qty_change) AS qty FROM ph_stock_ledger l JOIN drugs d ON d.id = l.drug_id WHERE l.type IN ('dispense','sale','b2b_out')
      AND substr(l.at,1,10) >= ? AND substr(l.at,1,10) <= ? AND ${sc.sql} GROUP BY l.drug_id ORDER BY qty DESC`, from, to, ...sc.params);
    const slow = db.all(`SELECT x.drug_id, d.name, SUM(x.qty_on_hand) AS on_hand FROM ph_batches x JOIN drugs d ON d.id = x.drug_id WHERE x.qty_on_hand > 0 AND ${sc2.sql}
      AND x.drug_id NOT IN (SELECT l.drug_id FROM ph_stock_ledger l WHERE l.type IN ('dispense','sale','b2b_out') AND substr(l.at,1,10) >= ? AND substr(l.at,1,10) <= ?) GROUP BY x.drug_id ORDER BY on_hand DESC`, ...sc2.params, from, to);
    return { top: out.slice(0, 20), slow };
  });
  // Báo cáo gộp theo chi nhánh trong phạm vi 'reports' (khu vực mình + khu vực liên kết phần báo cáo)
  r.get('/api/ph/reports/consolidated', RP, (q) => {
    const { from, to } = period(q), sc = branchesIn(q), inP = (col) => `substr(${col},1,10) >= ? AND substr(${col},1,10) <= ?`;
    const rows = db.all(`SELECT b.id AS branch_id, b.name AS branch_name,
      (SELECT COALESCE(SUM(qty_on_hand * unit_cost),0) FROM ph_batches WHERE branch_id = b.id) AS stock_value,
      (SELECT COALESCE(SUM(total),0) FROM ph_sales WHERE branch_id = b.id AND ${inP('at')}) AS retail_revenue,
      (SELECT COALESCE(SUM(total),0) FROM ph_b2b_orders WHERE branch_id = b.id AND status = 'packed' AND ${inP('packed_at')}) AS b2b_revenue,
      (SELECT COALESCE(SUM(total),0) FROM ph_receipts WHERE branch_id = b.id AND ${inP('received_at')}) AS purchases,
      (SELECT COALESCE(SUM(total_value),0) FROM ph_destructions WHERE branch_id = b.id AND status = 'approved' AND ${inP('created_at')}) AS destroyed
      FROM branches b WHERE ${sc.sql} ORDER BY b.id`, from, to, from, to, from, to, from, to, ...sc.params).map(x => ({ ...x, stock_value: Math.round(x.stock_value) }));
    const total = Object.fromEntries(['stock_value', 'retail_revenue', 'b2b_revenue', 'purchases', 'destroyed'].map(k => [k, rows.reduce((s, x) => s + x[k], 0)]));
    q.audit('read', 'ph_report_consolidated', `${from}..${to}`);
    if (q.query.format === 'csv') return q.file(U.toCsv(['Chi nhánh', 'Giá trị tồn', 'Doanh thu bán lẻ', 'Doanh thu bán buôn', 'Nhập hàng', 'Hủy'],
      rows.map(x => [x.branch_name, x.stock_value, x.retail_revenue, x.b2b_revenue, x.purchases, x.destroyed])), 'text/csv; charset=utf-8', `bao-cao-gop-${from}-${to}.csv`);
    return { rows, total };
  });
  // Đối tác: hoa hồng, chuyển tuyến, xét nghiệm gửi ngoài, doanh thu bảo hiểm
  r.get('/api/ph/reports/partners', RP, (q) => {
    const { from, to } = period(q), s1 = q.scope.sql('branch_id', 'reports'), s2 = q.scope.sql('branch_id', 'reports');
    return {
      commission: db.all(`SELECT s.partner_id, p.name AS partner_name, s.status, SUM(s.total_pay) AS total_pay, SUM(s.total_receive) AS total_receive, SUM(s.net) AS net FROM ph_comm_statements s JOIN ph_partners p ON p.id = s.partner_id
        WHERE s.period_to >= ? AND s.period_from <= ? GROUP BY s.partner_id, s.status ORDER BY p.name`, from, to),
      referrals: db.all(`SELECT x.partner_id, p.name AS partner_name, COUNT(*) AS cases FROM ph_referrals x JOIN ph_partners p ON p.id = x.partner_id WHERE x.status = 'active' AND ${s1.sql}
        AND substr(x.referred_at,1,10) >= ? AND substr(x.referred_at,1,10) <= ? GROUP BY x.partner_id`, ...s1.params, from, to),
      lab: db.all(`SELECT x.partner_id, p.name AS partner_name, COUNT(*) AS samples, SUM(x.cost_total) AS cost, SUM(x.price_total) AS price FROM ph_lab_orders x JOIN ph_partners p ON p.id = x.partner_id
        WHERE x.status IN ('sent','resulted') AND ${s2.sql} AND substr(x.collected_at,1,10) >= ? AND substr(x.collected_at,1,10) <= ? GROUP BY x.partner_id`, ...s2.params, from, to),
      insurance: db.all(`SELECT c.partner_id, p.name AS partner_name, SUM(c.paid_amount) AS paid, COUNT(*) AS claims FROM ph_ins_claims c JOIN ph_partners p ON p.id = c.partner_id
        WHERE c.status = 'paid' AND substr(c.paid_at,1,10) >= ? AND substr(c.paid_at,1,10) <= ? GROUP BY c.partner_id`, from, to),
    };
  });

  // ---------- KT-29: nhật ký thao tác của kho và đối tác (audit_log chỉ thêm, không sửa/xóa)
  r.get('/api/ph/audit', ['perm:pharmacy.audit'], (q) => {
    const { user_id, entity, action, from, to } = q.query, lim = Math.min(Number(q.query.limit) || 200, 1000);
    if ((from && !isDate(from)) || (to && !isDate(to))) q.fail(400, 'Ngày không hợp lệ (YYYY-MM-DD)');
    q.audit('read', 'ph_audit', null);
    return db.all(`SELECT id, at, user_id, username, ip, action, entity, entity_id, detail FROM audit_log
      WHERE (entity LIKE 'ph\\_%' ESCAPE '\\' OR entity IN ('prescription','drugs','drug')) AND (? IS NULL OR user_id = ?) AND (? IS NULL OR entity = ?) AND (? IS NULL OR action = ?)
      AND substr(at,1,10) >= COALESCE(?, '0000') AND substr(at,1,10) <= COALESCE(?, '9999') ORDER BY id DESC LIMIT ?`,
    user_id ?? null, user_id ?? null, entity ?? null, entity ?? null, action ?? null, action ?? null, from ?? null, to ?? null, lim);
  });
}

module.exports = { routes };
