// TC-25 (chi phí, kết quả kinh doanh, ngân sách) và TC-26 (thuế GTGT/TNDN) của sổ cái. Dùng chung với ledger.js.
// Mọi số liệu tạm tính kèm note 'Tham khảo, kế toán xác nhận'. Không gửi gì cho cơ quan thuế: chỉ xuất bảng kê CSV.
const L = require('../lib');

const NOTE = 'Tham khảo, kế toán xác nhận';
const CLASS = { luong: 'nhan_su', mua_hang: 'vat_tu_thuoc', thue_mat_bang: 'mat_bang', dien_nuoc: 'mat_bang', marketing: 'marketing', khau_hao: 'khau_hao' };
const CLASS_LABEL = { nhan_su: 'Nhân sự', vat_tu_thuoc: 'Vật tư, thuốc', mat_bang: 'Mặt bằng, điện nước', marketing: 'Marketing', khau_hao: 'Khấu hao', khac: 'Chi phí khác' };
const classOf = (cat) => CLASS[cat] || 'khac';
const OTHER_INCOME = ['thu_khac', 'kiem_ke_thua', 'dieu_chinh_ca'];
const addDays = (d, n) => { const x = new Date(d + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const nDays = (a, b) => Math.round((new Date(b + 'T00:00:00Z') - new Date(a + 'T00:00:00Z')) / 864e5) + 1;
const shiftYear = (d, n) => { const y = Number(d.slice(0, 4)) + n, md = d.slice(5); return `${y}-${md === '02-29' ? '02-28' : md}`; };
const monthsIn = (from, to) => { const out = []; let y = Number(from.slice(0, 4)), m = Number(from.slice(5, 7)); const end = to.slice(0, 7);
  for (let i = 0; i < 600; i++) { const p = `${y}-${String(m).padStart(2, '0')}`; if (p > end) break; out.push(p); if (++m > 12) { m = 1; y++; } } return out; };
const hasTable = (db, t) => !!db.get("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?", t);

function migrate(db) {
  db.exec(`
  CREATE TABLE IF NOT EXISTS fin_cost_centers(code TEXT PRIMARY KEY, name TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1);
  INSERT OR IGNORE INTO fin_cost_centers(code, name) VALUES ('CHUNG','Chung / quản lý'),('KHAM','Khám bệnh'),('XN','Xét nghiệm'),('CDHA','Chẩn đoán hình ảnh'),('DUOC','Nhà thuốc');
  CREATE TABLE IF NOT EXISTS fin_budgets(
    id INTEGER PRIMARY KEY, month TEXT NOT NULL, category TEXT NOT NULL, cost_center TEXT NOT NULL DEFAULT '', branch_id INTEGER NOT NULL DEFAULT 1,
    amount INTEGER NOT NULL CHECK(amount >= 0), created_by INTEGER, updated_at TEXT, UNIQUE(month, category, cost_center, branch_id));
  CREATE TABLE IF NOT EXISTS fin_tax_rates(
    id INTEGER PRIMARY KEY, service_id INTEGER NOT NULL REFERENCES services(id), rate REAL CHECK(rate IS NULL OR (rate >= 0 AND rate <= 1)),
    valid_from TEXT NOT NULL, valid_to TEXT, note TEXT, created_by INTEGER, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
  CREATE INDEX IF NOT EXISTS ix_fin_tax_rates_svc ON fin_tax_rates(service_id, valid_from);
  CREATE TRIGGER IF NOT EXISTS fin_taxr_no_update BEFORE UPDATE ON fin_tax_rates BEGIN SELECT RAISE(ABORT, 'fin_tax_rates: chỉ thêm, đổi thuế suất bằng bản ghi mới'); END;
  CREATE TRIGGER IF NOT EXISTS fin_taxr_no_delete BEFORE DELETE ON fin_tax_rates BEGIN SELECT RAISE(ABORT, 'fin_tax_rates: không xóa'); END;
  CREATE TABLE IF NOT EXISTS fin_input_invoices(
    id INTEGER PRIMARY KEY, supplier_name TEXT NOT NULL, supplier_tax_code TEXT, invoice_symbol TEXT, invoice_no TEXT NOT NULL, invoice_date TEXT NOT NULL,
    net INTEGER NOT NULL, vat_rate REAL, vat INTEGER NOT NULL DEFAULT 0, deductible INTEGER NOT NULL DEFAULT 0, memo TEXT, branch_id INTEGER NOT NULL DEFAULT 1,
    created_by INTEGER, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
  CREATE UNIQUE INDEX IF NOT EXISTS ux_fin_input_inv ON fin_input_invoices(COALESCE(supplier_tax_code,''), COALESCE(invoice_symbol,''), invoice_no);
  CREATE TRIGGER IF NOT EXISTS fin_inpinv_no_update BEFORE UPDATE ON fin_input_invoices BEGIN SELECT RAISE(ABORT, 'fin_input_invoices: chỉ thêm, sửa sai bằng dòng điều chỉnh âm'); END;
  CREATE TRIGGER IF NOT EXISTS fin_inpinv_no_delete BEFORE DELETE ON fin_input_invoices BEGIN SELECT RAISE(ABORT, 'fin_input_invoices: không xóa'); END;
  `);
}

// ---------------------------------------------------------------- thuế suất theo ngày (TC-26)
// Ưu tiên: fin_tax_rates hiệu lực (valid_from mới nhất) > services.vat_rate (> 0) > legal.vat.medical_services (mặc định null = không chịu thuế).
// Khám chữa bệnh không chịu thuế GTGT theo Luật Thuế GTGT 48/2024/QH15, Điều 5. rate null + exempt:true = không chịu thuế (KCT).
function taxRateFor(db, serviceId, date, legal) {
  const d = String(date || L.today()).slice(0, 10);
  const t = db.get(`SELECT * FROM fin_tax_rates WHERE service_id = ? AND valid_from <= ? AND (valid_to IS NULL OR valid_to >= ?) ORDER BY valid_from DESC, id DESC LIMIT 1`, Number(serviceId), d, d);
  if (t) return { rate: t.rate, exempt: t.rate == null, source: 'fin_tax_rates', rate_id: t.id, date: d };
  const s = db.get('SELECT vat_rate FROM services WHERE id = ?', Number(serviceId));
  if (s && s.vat_rate > 0) return { rate: s.vat_rate, exempt: false, source: 'services.vat_rate', rate_id: null, date: d };
  let lg = legal; if (!lg) { try { lg = require('../../../core/legal').get(); } catch { lg = {}; } }
  const med = lg?.vat?.medical_services ?? null;
  return { rate: med, exempt: med == null, source: 'legal.vat.medical_services', rate_id: null, date: d };
}

// VAT trong một phiếu thu: giá bán đã gồm VAT, phân bổ theo tỷ lệ giảm giá (gross = patient_due + bhyt_pay + third_pay).
function receiptVat(db, rc) {
  const gross = rc.patient_due + rc.bhyt_pay + (rc.third_pay || 0);
  const vat0 = db.get('SELECT COALESCE(SUM(ROUND(amount * vat_rate / (1 + vat_rate))),0) n FROM fin_receipt_items WHERE receipt_id = ? AND active = 1 AND vat_rate > 0', rc.id).n;
  const vat = rc.subtotal > 0 ? Math.min(gross, Math.round(vat0 * gross / rc.subtotal)) : 0;
  return { gross, vat, net: gross - vat };
}

// ---------------------------------------------------------------- giá vốn thuốc
// Giả định: giá vốn bình quân = bình quân gia quyền giá nhập (ph_receipt_items), thiếu thì bình quân unit_cost của ph_batches.
// Số lượng = min(số lượng đã thu trên phiếu, prescription_items.dispensed_qty) của các dòng thuốc trên phiếu thu hiệu lực trong kỳ.
// shortcut: chưa trừ thuốc hoàn trả và chưa tính giá vốn vật tư/dịch vụ; nâng cấp khi dược có sổ xuất kho theo lô.
function cogsOf(db, rs, from, to) {
  if (!hasTable(db, 'ph_receipt_items') && !hasTable(db, 'ph_batches')) return { amount: 0, source: 'unavailable', warnings: ['Chưa có dữ liệu giá vốn: không thấy bảng của module dược, giá vốn tạm tính 0'], drugs: [] };
  const warnings = [], byDrug = new Map();
  try {
    for (const x of db.all(`SELECT i.qty, pi.dispensed_qty dq, pi.drug_id, d.name FROM fin_receipt_items i JOIN fin_receipts r ON r.id = i.receipt_id JOIN prescription_items pi ON pi.id = i.ref_id
        LEFT JOIN drugs d ON d.id = pi.drug_id WHERE i.kind = 'drug' AND i.active = 1 AND r.status = 'active' AND substr(r.created_at,1,10) BETWEEN ? AND ? AND ${rs.sql}`, from, to, ...rs.params)) {
      const e = byDrug.get(x.drug_id) || { drug_id: x.drug_id, name: x.name, qty: 0 };
      e.qty += Math.min(x.qty, x.dq ?? x.qty); byDrug.set(x.drug_id, e);
    }
  } catch (e) { return { amount: 0, source: 'unavailable', warnings: ['Không đọc được dữ liệu thuốc đã bán: ' + e.message], drugs: [] }; }
  let amount = 0; const drugs = [];
  for (const e of byDrug.values()) {
    let c = null;
    try {
      if (hasTable(db, 'ph_receipt_items')) c = db.get('SELECT SUM(qty * unit_cost) / NULLIF(SUM(qty), 0) c FROM ph_receipt_items WHERE drug_id = ?', e.drug_id)?.c ?? null;
      if (c == null && hasTable(db, 'ph_batches')) c = db.get('SELECT AVG(unit_cost) c FROM ph_batches WHERE drug_id = ? AND unit_cost > 0', e.drug_id)?.c ?? null;
    } catch { c = null; }
    if (c == null) { warnings.push(`Thuốc "${e.name}" chưa có giá nhập: giá vốn tính 0`); continue; }
    const cost = Math.round(e.qty * c); amount += cost; drugs.push({ drug_id: e.drug_id, name: e.name, qty: e.qty, avg_cost: Math.round(c), cost });
  }
  return { amount, source: 'pharmacy', warnings, drugs };
}

// ---------------------------------------------------------------- kết quả kinh doanh
// sc(col) -> { sql, params } (phạm vi báo cáo). cc = trung tâm chi phí (chỉ lọc chi phí).
function pnlSummary(db, H, sc, from, to, cc = null) {
  const rs = sc('r.branch_id'), cb = sc('c.branch_id'), is = sc('i.branch_id'), ps = sc('fin_payments.branch_id'), es = sc('e.branch_id');
  let rcNet = 0, rcVat = 0;
  for (const rc of db.all(`SELECT r.* FROM fin_receipts r WHERE r.status = 'active' AND substr(r.created_at,1,10) BETWEEN ? AND ? AND ${rs.sql}`, from, to, ...rs.params)) { const v = receiptVat(db, rc); rcNet += v.net; rcVat += v.vat; }
  const inv = db.get(`SELECT COALESCE(SUM(i.total - i.vat_amount),0) net, COALESCE(SUM(i.vat_amount),0) vat FROM fin_invoices i WHERE i.source IS NOT NULL AND i.number IS NOT NULL AND i.state = 'issued'
    AND substr(i.issued_at,1,10) BETWEEN ? AND ? AND ${is.sql}`, from, to, ...is.params);
  const pk = db.get(`SELECT COALESCE(SUM(CASE WHEN c.kind = 'thu' AND c.category = 'ban_goi' THEN c.amount END),0) thu, COALESCE(SUM(CASE WHEN c.kind = 'chi' AND c.category = 'hoan_goi' THEN c.amount END),0) chi
    FROM fin_cashbook c WHERE substr(c.occurred_at,1,10) BETWEEN ? AND ? AND ${cb.sql}`, from, to, ...cb.params);
  let refunds = 0;
  for (const p of db.all(`SELECT fin_payments.* FROM fin_payments WHERE kind = 'refund' AND substr(created_at,1,10) BETWEEN ? AND ? AND ${ps.sql}`, from, to, ...ps.params)) {
    const amt = -p.amount, rc = db.get('SELECT * FROM fin_receipts WHERE id = ?', p.receipt_id), v = rc ? receiptVat(db, rc) : { gross: 0, vat: 0 };
    refunds += amt - (v.gross > 0 ? Math.round(amt * v.vat / v.gross) : 0);
  }
  const revenuePackages = pk.thu - pk.chi, netRevenue = rcNet + inv.net + revenuePackages - refunds;
  const cogs = cogsOf(db, rs, from, to);
  const skip = [...H.NON_EXPENSE, ...(cogs.source === 'pharmacy' ? ['mua_hang'] : [])];
  const exp = db.all(`SELECT c.category, SUM(c.amount) total, COUNT(*) n FROM fin_cashbook c WHERE c.kind = 'chi' AND substr(c.occurred_at,1,10) BETWEEN ? AND ? AND ${cb.sql}
    AND c.category NOT IN (${skip.map(() => '?').join(',')}) AND (? IS NULL OR c.cost_center = ?) GROUP BY c.category ORDER BY total DESC`, from, to, ...cb.params, ...skip, cc, cc)
    .map(x => ({ category: x.category, label: H.CATEGORIES.chi[x.category] || x.category, class: classOf(x.category), total: x.total, n: x.n }));
  let depreciation = 0;
  if (cc == null) {   // khấu hao nhập bằng bút toán thủ công (Nợ 642x / Có 214), không gắn trung tâm chi phí
    depreciation = db.get(`SELECT COALESCE(SUM(l.credit - l.debit),0) n FROM fin_journal_lines l JOIN fin_journal e ON e.id = l.entry_id WHERE (l.account = '214' OR l.account LIKE '214%')
      AND e.entry_date BETWEEN ? AND ? AND ${es.sql}`, from, to, ...es.params).n;
    if (depreciation) exp.push({ category: 'khau_hao', label: 'Khấu hao TSCĐ (bút toán thủ công, TK 214)', class: 'khau_hao', total: depreciation, n: null });
  }
  const totalExpense = exp.reduce((a, x) => a + x.total, 0);
  const byClass = Object.entries(exp.reduce((o, x) => { o[x.class] = (o[x.class] || 0) + x.total; return o; }, {})).map(([k, v]) => ({ class: k, label: CLASS_LABEL[k], total: v }));
  const otherIncome = db.get(`SELECT COALESCE(SUM(c.amount),0) n FROM fin_cashbook c WHERE c.kind = 'thu' AND c.category IN (${OTHER_INCOME.map(() => '?').join(',')}) AND substr(c.occurred_at,1,10) BETWEEN ? AND ? AND ${cb.sql}`,
    ...OTHER_INCOME, from, to, ...cb.params).n;
  const gross = netRevenue - cogs.amount;
  return { from, to, revenue_receipts: rcNet, revenue_partner: inv.net, revenue_packages: revenuePackages, refunds, net_revenue: netRevenue, vat_excluded: rcVat + inv.vat,
    cogs: cogs.amount, cogs_source: cogs.source, cogs_drugs: cogs.drugs, cogs_warnings: cogs.warnings, gross_profit: gross, expenses: exp, expenses_by_class: byClass, total_expense: totalExpense,
    other_income: otherIncome, profit: gross - totalExpense + otherIncome };
}
const PNL_ROWS = [['revenue_receipts', 'Doanh thu phiếu thu (chưa VAT)'], ['revenue_partner', 'Doanh thu hóa đơn đối tác (chưa VAT)'], ['revenue_packages', 'Bán gói khám (ghi nhận khi thu)'], ['refunds', 'Hoàn tiền/giảm trừ'],
  ['net_revenue', 'Doanh thu thuần'], ['cogs', 'Giá vốn'], ['gross_profit', 'Lợi nhuận gộp'], ['total_expense', 'Chi phí'], ['other_income', 'Thu nhập khác'], ['profit', 'Lợi nhuận']];
const compareRows = (cur, prev) => PNL_ROWS.map(([key, label]) => ({ key, label, current: cur[key], previous: prev ? prev[key] : null, diff: prev ? cur[key] - prev[key] : null,
  pct: prev && prev[key] ? Math.round((cur[key] - prev[key]) * 1000 / Math.abs(prev[key])) / 10 : null }));

// ---------------------------------------------------------------- routes
function routes(r0, ctx, H) {
  const { db, BOOK, REPORT, CASH } = H;
  const P = '/api/finance', RF = { feature: 'reports' };
  const r = { get: (p, ro, fn, o) => r0.get(p, ro, fn, o), post: (p, ro, fn) => r0.post(p, ro, fn), put: (p, ro, fn) => r0.put(p, ro, fn) };
  const range = (q) => {
    const from = q.query.from || L.today().slice(0, 8) + '01', to = q.query.to || L.today();
    if (!L.isDate(from) || !L.isDate(to)) q.fail(400, 'from/to phải là ngày dạng YYYY-MM-DD');
    if (to < from) q.fail(400, 'to phải sau from');
    return { from, to };
  };
  const scopeFn = (q) => (col) => L.reportScope(db, q, col);
  const csv = (q, rows, cols, name) => q.file(L.toCsv(rows, cols.map(([key, label]) => ({ key, label }))), 'text/csv; charset=utf-8', name);
  const warnPct = (q) => Number(L.cfg(q.legal, 'finance.budget_warn_pct', 90));
  const budgetCats = () => [...Object.keys(H.CATEGORIES.chi), 'khau_hao'];

  // ---- trung tâm chi phí
  r.get(`${P}/cost-centers`, CASH, () => db.all('SELECT * FROM fin_cost_centers ORDER BY code'));
  r.post(`${P}/cost-centers`, BOOK, (q) => {
    const b = q.body;
    if (!/^[A-Za-z0-9._-]{1,20}$/.test(String(b.code || ''))) q.fail(400, 'Mã trung tâm chi phí 1-20 ký tự chữ/số/._-');
    if (!String(b.name || '').trim()) q.fail(400, 'Thiếu tên');
    const old = db.get('SELECT * FROM fin_cost_centers WHERE code = ?', b.code);
    if (old) { db.run('UPDATE fin_cost_centers SET name = ?, active = ? WHERE code = ?', String(b.name).trim(), b.active === undefined ? old.active : (b.active ? 1 : 0), b.code); }
    else db.run('INSERT INTO fin_cost_centers(code, name) VALUES (?,?)', b.code, String(b.name).trim());
    q.audit(old ? 'update' : 'create', 'cost_center', null, { code: b.code }); return { code: b.code };
  });

  // ---- ngân sách tháng
  r.put(`${P}/budgets`, BOOK, (q) => {
    const b = q.body;
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(String(b.month || ''))) q.fail(400, 'month phải dạng YYYY-MM');
    if (!Array.isArray(b.items) || !b.items.length || b.items.length > 200) q.fail(400, 'Cần 1..200 dòng ngân sách');
    const cats = budgetCats();
    db.tx(() => {
      for (const it of b.items) {
        if (!cats.includes(it.category)) q.fail(400, `Danh mục ngân sách không hợp lệ: ${it.category}`);
        const amount = L.posInt(q.fail, it.amount, 'Ngân sách', { allowZero: true }), cc = it.cost_center ? String(it.cost_center).trim().slice(0, 40) : '';
        const branch = it.branch_id != null ? Number(it.branch_id) : (q.user.branch_id || 1);
        if (!L.opHas(db, q, branch)) q.fail(403, 'Chi nhánh nằm ngoài phạm vi của bạn');
        db.run(`INSERT INTO fin_budgets(month, category, cost_center, branch_id, amount, created_by, updated_at) VALUES (?,?,?,?,?,?,?)
          ON CONFLICT(month, category, cost_center, branch_id) DO UPDATE SET amount = excluded.amount, created_by = excluded.created_by, updated_at = excluded.updated_at`, b.month, it.category, cc, branch, amount, q.user.id, L.nowLocal());
      }
    });
    q.audit('update', 'budget', null, { month: b.month, n: b.items.length }); return { ok: true, month: b.month, n: b.items.length };
  });
  r.get(`${P}/budgets`, BOOK, (q) => {
    const month = q.query.month || L.today().slice(0, 7); if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) q.fail(400, 'month phải dạng YYYY-MM');
    const sc = L.reportScope(db, q, 'b.branch_id');
    return { month, items: db.all(`SELECT b.* FROM fin_budgets b WHERE b.month = ? AND ${sc.sql} ORDER BY b.category, b.cost_center`, month, ...sc.params), categories: budgetCats() };
  });

  function actualsByMonth(q, month) {
    const cb = L.reportScope(db, q, 'c.branch_id'), es = L.reportScope(db, q, 'e.branch_id');
    const rows = db.all(`SELECT c.category, COALESCE(c.cost_center,'') cc, SUM(c.amount) total FROM fin_cashbook c WHERE c.kind = 'chi' AND substr(c.occurred_at,1,7) = ? AND ${cb.sql}
      AND c.category NOT IN (${H.NON_EXPENSE.map(() => '?').join(',')}) GROUP BY c.category, cc`, month, ...cb.params, ...H.NON_EXPENSE);
    const dep = db.get(`SELECT COALESCE(SUM(l.credit - l.debit),0) n FROM fin_journal_lines l JOIN fin_journal e ON e.id = l.entry_id WHERE l.account LIKE '214%' AND e.period = ? AND ${es.sql}`, month, ...es.params).n;
    if (dep) rows.push({ category: 'khau_hao', cc: '', total: dep });
    return rows;
  }
  function budgetReport(q, month) {
    const bs = L.reportScope(db, q, 'b.branch_id'), warn = warnPct(q);
    const budgets = db.all(`SELECT b.category, b.cost_center cc, SUM(b.amount) amount FROM fin_budgets b WHERE b.month = ? AND ${bs.sql} GROUP BY b.category, b.cost_center ORDER BY b.category, b.cost_center`, month, ...bs.params);
    const act = actualsByMonth(q, month), actOf = (cat, cc) => act.filter(a => a.category === cat && (cc === '' || a.cc === cc)).reduce((s, a) => s + a.total, 0);
    const rows = budgets.map(b => ({ category: b.category, label: H.CATEGORIES.chi[b.category] || (b.category === 'khau_hao' ? 'Khấu hao' : b.category), cost_center: b.cc, budget: b.amount, actual: actOf(b.category, b.cc) }));
    for (const cat of new Set(act.map(a => a.category))) if (!budgets.some(b => b.category === cat)) rows.push({ category: cat, label: H.CATEGORIES.chi[cat] || (cat === 'khau_hao' ? 'Khấu hao' : cat), cost_center: '', budget: null, actual: actOf(cat, '') });
    for (const x of rows) {
      x.used_pct = x.budget ? Math.round(x.actual * 1000 / x.budget) / 10 : null;
      x.remaining = x.budget == null ? null : x.budget - x.actual;
      x.status = x.budget == null ? 'none' : x.actual > x.budget ? 'over' : (x.used_pct != null && x.used_pct >= warn) ? 'warn' : 'ok';
    }
    const budgeted = rows.filter(x => x.budget != null);
    const total = { budget: budgeted.reduce((a, x) => a + x.budget, 0), actual: budgeted.reduce((a, x) => a + x.actual, 0) };
    total.used_pct = total.budget ? Math.round(total.actual * 1000 / total.budget) / 10 : null;
    return { month, warn_pct: warn, rows, total, alerts: rows.filter(x => x.status === 'over' || x.status === 'warn').map(x => ({ category: x.category, cost_center: x.cost_center, status: x.status, message:
      x.status === 'over' ? `${x.label}${x.cost_center ? ' / ' + x.cost_center : ''}: vượt ngân sách ${x.actual - x.budget} ₫ (${x.used_pct}%)` : `${x.label}${x.cost_center ? ' / ' + x.cost_center : ''}: đã dùng ${x.used_pct}% ngân sách (ngưỡng cảnh báo ${warn}%)` })),
    note: 'Thực chi lấy từ sổ quỹ (phiếu chi) và khấu hao nhập bằng bút toán thủ công. Ngân sách cấp (danh mục, trung tâm chi phí) trống = áp cho mọi trung tâm của danh mục đó.' };
  }
  r.get(`${P}/reports/budget`, REPORT, (q) => {
    const month = q.query.month || L.today().slice(0, 7); if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) q.fail(400, 'month phải dạng YYYY-MM');
    q.audit('report', 'budget', null, { month }); const res = budgetReport(q, month);
    if (q.query.format === 'csv') return csv(q, res.rows, [['category', 'Danh mục'], ['label', 'Tên'], ['cost_center', 'Trung tâm chi phí'], ['budget', 'Ngân sách'], ['actual', 'Thực chi'], ['used_pct', '% dùng'], ['status', 'Trạng thái']], `ngan-sach-${L.safeName(month)}.csv`);
    return res;
  }, RF);

  // ---- chi phí truy ngược chứng từ
  r.get(`${P}/reports/expenses`, REPORT, (q) => {
    const { from, to } = range(q), cb = L.reportScope(db, q, 'c.branch_id'); q.audit('report', 'expenses', null, { from, to });
    const cat = q.query.category || null, cc = q.query.cost_center || null;
    const rows = db.all(`SELECT c.id, c.code, c.category, c.amount, c.memo, c.occurred_at, c.cost_center, c.fund, c.branch_id FROM fin_cashbook c WHERE c.kind = 'chi' AND substr(c.occurred_at,1,10) BETWEEN ? AND ? AND ${cb.sql}
      AND c.category NOT IN (${H.NON_EXPENSE.map(() => '?').join(',')}) AND (? IS NULL OR c.category = ?) AND (? IS NULL OR c.cost_center = ?) ORDER BY c.occurred_at, c.id LIMIT 1000`, from, to, ...cb.params, ...H.NON_EXPENSE, cat, cat, cc, cc)
      .map(x => ({ ...x, label: H.CATEGORIES.chi[x.category] || x.category, class: classOf(x.category), attachments: db.all("SELECT id, filename, size FROM fin_attachments WHERE ref_type = 'cashbook' AND ref_id = ?", x.id) }));
    if (q.query.format === 'csv') return csv(q, rows.map(x => ({ ...x, n_att: x.attachments.length })), [['code', 'Số phiếu chi'], ['occurred_at', 'Ngày'], ['category', 'Danh mục'], ['class', 'Nhóm chi phí'], ['cost_center', 'Trung tâm chi phí'], ['amount', 'Số tiền'], ['memo', 'Diễn giải'], ['n_att', 'Số chứng từ đính kèm']], `chi-phi-${L.safeName(from)}-${L.safeName(to)}.csv`);
    return { from, to, rows, total: rows.reduce((a, x) => a + x.amount, 0) };
  }, RF);

  // ---- kết quả kinh doanh
  r.get(`${P}/reports/pnl`, REPORT, (q) => {
    const { from, to } = range(q), cc = q.query.cost_center || null, mode = q.query.compare || null;
    if (mode && !['prev', 'yoy'].includes(mode)) q.fail(400, 'compare: prev | yoy');
    q.audit('report', 'pnl', null, { from, to, compare: mode, cost_center: cc, region_id: q.query.region_id ?? null, branch_id: q.query.branch_id ?? null });
    const sc = scopeFn(q), cur = pnlSummary(db, H, sc, from, to, cc);
    let prev = null;
    if (mode === 'prev') { const n = nDays(from, to); prev = pnlSummary(db, H, sc, addDays(from, -n), addDays(from, -1), cc); }
    else if (mode === 'yoy') prev = pnlSummary(db, H, sc, shiftYear(from, -1), shiftYear(to, -1), cc);
    // so với ngân sách: các tháng giao với kỳ, chỉ các danh mục có ngân sách
    const months = monthsIn(from, to), bs = sc('b.branch_id');
    const bud = db.all(`SELECT b.category, b.cost_center cc, SUM(b.amount) amount FROM fin_budgets b WHERE b.month IN (${months.map(() => '?').join(',') || "''"}) AND ${bs.sql}
      AND (? IS NULL OR b.cost_center = ? OR b.cost_center = '') GROUP BY b.category, b.cost_center`, ...months, ...bs.params, cc, cc);
    const cats = new Set(bud.map(b => b.category)), warn = warnPct(q), budget = bud.reduce((a, b) => a + b.amount, 0);
    const actual = cur.expenses.filter(e => cats.has(e.category)).reduce((a, e) => a + e.total, 0);
    const used = budget ? Math.round(actual * 1000 / budget) / 10 : null;
    const notes = [NOTE, 'Giá bán đã gồm VAT: doanh thu ghi chưa VAT. Chi phí theo sổ quỹ (cơ sở tiền), khấu hao theo bút toán thủ công TK 214.',
      cur.cogs_source === 'pharmacy' ? 'Giá vốn thuốc = số lượng thuốc đã thu và đã phát (prescription_items.dispensed_qty) x giá nhập bình quân (ph_receipt_items, thiếu thì ph_batches.unit_cost); mua_hang không tính chi phí để tránh trùng giá vốn.'
        : 'Chưa có dữ liệu giá vốn từ module dược: giá vốn 0 và chi phí mua hàng (mua_hang) được tính vào chi phí.', ...cur.cogs_warnings];
    if (cc) notes.push('Đang lọc trung tâm chi phí: chỉ chi phí được lọc, doanh thu và giá vốn vẫn của toàn phạm vi.');
    const res = { ...cur, formula: 'Lợi nhuận = doanh thu thuần − giá vốn − chi phí + thu nhập khác', compare: mode, previous: prev, comparison: compareRows(cur, prev),
      budget: { months, amount: budget, actual, diff: budget - actual, used_pct: used, over: actual > budget, warn: used != null && used >= warn, warn_pct: warn }, note: NOTE, notes };
    if (q.query.format === 'csv') return csv(q, res.comparison, [['label', 'Khoản mục'], ['current', 'Kỳ này'], ['previous', 'Kỳ so sánh'], ['diff', 'Chênh lệch'], ['pct', '% chênh']], `ket-qua-kinh-doanh-${L.safeName(from)}-${L.safeName(to)}.csv`);
    return res;
  }, RF);

  // ================= TC-26 thuế =================
  r.get(`${P}/tax/rates`, BOOK, (q) => db.all(`SELECT t.*, s.code service_code, s.name service_name FROM fin_tax_rates t JOIN services s ON s.id = t.service_id WHERE (? IS NULL OR t.service_id = ?) ORDER BY t.service_id, t.valid_from DESC, t.id DESC LIMIT 500`,
    q.query.service_id ?? null, q.query.service_id == null ? null : Number(q.query.service_id)));
  r.post(`${P}/tax/rates`, BOOK, (q) => {
    const b = q.body, sid = Number(b.service_id);
    if (!db.get('SELECT 1 FROM services WHERE id = ?', sid)) q.fail(404, 'Không thấy dịch vụ');
    const rate = b.rate == null ? null : Number(b.rate);
    if (rate != null && !(rate >= 0 && rate <= 1)) q.fail(400, 'Thuế suất trong khoảng 0..1 (null = không chịu thuế)');
    if (!L.isDate(b.valid_from)) q.fail(400, 'valid_from phải dạng YYYY-MM-DD');
    if (b.valid_to != null && (!L.isDate(b.valid_to) || b.valid_to < b.valid_from)) q.fail(400, 'valid_to không hợp lệ');
    const id = db.run('INSERT INTO fin_tax_rates(service_id, rate, valid_from, valid_to, note, created_by) VALUES (?,?,?,?,?,?)', sid, rate, b.valid_from, b.valid_to ?? null, b.note ?? null, q.user.id).id;
    q.audit('create', 'tax_rate', id, { service_id: sid, rate, valid_from: b.valid_from }); return { id };
  });
  r.get(`${P}/tax/rate`, CASH, (q) => {
    const sid = Number(q.query.service_id), date = q.query.date || L.today();
    if (!Number.isInteger(sid) || !db.get('SELECT 1 FROM services WHERE id = ?', sid)) q.fail(404, 'Không thấy dịch vụ');
    if (!L.isDate(date)) q.fail(400, 'date phải dạng YYYY-MM-DD');
    return { service_id: sid, ...taxRateFor(db, sid, date, q.legal), note: 'Khám chữa bệnh không chịu thuế GTGT (Luật Thuế GTGT 48/2024/QH15, Điều 5); kế toán xác nhận theo từng dịch vụ.' };
  });

  // bảng kê đầu ra: từng hóa đơn đã phát hành (state issued, gồm hóa đơn điều chỉnh ±; loại hóa đơn hủy/bị thay thế), đối chiếu dòng với tiêu đề
  function outputInvoices(q, from, to) {
    const is = L.reportScope(db, q, 'i.branch_id');
    const invs = db.all(`SELECT i.id, i.receipt_id, i.form_no, i.symbol, i.number, i.kind, i.state, i.total, i.vat_amount, i.buyer_name, i.buyer_org, i.buyer_tax_code, i.issued_at, i.cqt_code, i.lookup_code,
      i.provider_status, i.ref_symbol, i.ref_number, i.source, i.branch_id FROM fin_invoices i WHERE i.state = 'issued' AND i.number IS NOT NULL AND substr(i.issued_at,1,10) BETWEEN ? AND ? AND ${is.sql}
      ORDER BY i.issued_at, i.id`, from, to, ...is.params);
    const mismatches = [];
    for (const i of invs) {
      i.net = i.total - i.vat_amount;
      i.by_rate = db.all('SELECT vat_rate, COUNT(*) n, SUM(amount) gross, SUM(vat_amount) vat FROM fin_invoice_lines WHERE invoice_id = ? GROUP BY vat_rate ORDER BY vat_rate', i.id)
        .map(x => ({ vat_rate: x.vat_rate, label: x.vat_rate == null ? 'KCT' : `${Math.round(x.vat_rate * 1000) / 10}%`, net: x.gross - x.vat, vat: x.vat, gross: x.gross }));
      const g = i.by_rate.reduce((a, x) => a + x.gross, 0), v = i.by_rate.reduce((a, x) => a + x.vat, 0);
      i.consistent = g === i.total && v === i.vat_amount;
      if (!i.consistent) mismatches.push({ id: i.id, invoice: `${i.symbol}-${i.number}`, header_total: i.total, lines_total: g, header_vat: i.vat_amount, lines_vat: v });
    }
    const excl = db.all(`SELECT i.state, COUNT(*) n FROM fin_invoices i WHERE i.state IN ('cancelled','replaced') AND i.number IS NOT NULL AND substr(i.issued_at,1,10) BETWEEN ? AND ? AND ${is.sql} GROUP BY i.state`, from, to, ...is.params);
    return { invoices: invs, totals: { count: invs.length, total: invs.reduce((a, x) => a + x.total, 0), vat: invs.reduce((a, x) => a + x.vat_amount, 0), net: invs.reduce((a, x) => a + x.net, 0) },
      excluded: Object.fromEntries(excl.map(x => [x.state, x.n])), mismatches };
  }
  const KIND = { original: 'Gốc', replacement: 'Thay thế', adjustment: 'Điều chỉnh' };
  r.get(`${P}/tax/output`, BOOK, (q) => {
    const { from, to } = range(q); q.audit('report', 'tax_output', null, { from, to });
    const o = outputInvoices(q, from, to);
    if (q.query.format === 'csv') {
      const rows = o.invoices.flatMap(i => i.by_rate.map(x => ({ form: i.form_no, symbol: i.symbol, number: i.number, date: (i.issued_at || '').slice(0, 10), buyer: i.buyer_org || i.buyer_name, tax: i.buyer_tax_code || '',
        net: x.net, rate: x.label, vat: x.vat, kind: KIND[i.kind] || i.kind, ref: i.ref_number ? `${i.ref_symbol}-${i.ref_number}` : '' })));
      return csv(q, rows, [['form', 'Mẫu số'], ['symbol', 'Ký hiệu hóa đơn'], ['number', 'Số hóa đơn'], ['date', 'Ngày lập'], ['buyer', 'Tên người mua'], ['tax', 'MST người mua'], ['net', 'Doanh số chưa thuế'], ['rate', 'Thuế suất'], ['vat', 'Thuế GTGT'], ['kind', 'Loại'], ['ref', 'Hóa đơn được điều chỉnh/thay thế']], `bang-ke-dau-ra-${L.safeName(from)}-${L.safeName(to)}.csv`);
    }
    return { from, to, ...o, note: NOTE, notes: ['Bảng kê lấy từ hóa đơn điện tử đã phát hành (mock, chưa kết nối nhà cung cấp thật). Hóa đơn bị hủy/bị thay thế không nằm trong bảng kê.', 'Xuất CSV để nhập phần mềm kê khai thuế (HTKK/iHTKK); hệ thống không tự gửi cơ quan thuế.'] };
  });

  r.post(`${P}/tax/input`, BOOK, (q) => {
    const b = q.body;
    if (!String(b.supplier_name || '').trim()) q.fail(400, 'Thiếu tên nhà cung cấp');
    if (b.supplier_tax_code && !new RegExp(L.cfg(q.legal, 'e_invoice.tax_code_pattern', L.DEFAULT_TAX_PATTERN)).test(String(b.supplier_tax_code))) q.fail(400, 'Mã số thuế nhà cung cấp phải gồm 10 hoặc 13 số');
    if (!String(b.invoice_no || '').trim()) q.fail(400, 'Thiếu số hóa đơn');
    if (!L.isDate(b.invoice_date)) q.fail(400, 'invoice_date phải dạng YYYY-MM-DD');
    const net = Number(b.net); if (!Number.isInteger(net)) q.fail(400, 'net phải là số nguyên VND (âm = điều chỉnh giảm)');
    const rate = b.vat_rate == null ? null : Number(b.vat_rate); if (rate != null && !(rate >= 0 && rate <= 1)) q.fail(400, 'Thuế suất trong khoảng 0..1');
    const vat = b.vat == null ? (rate ? Math.round(net * rate) : 0) : Number(b.vat); if (!Number.isInteger(vat)) q.fail(400, 'vat phải là số nguyên VND');
    if ((net < 0) !== (vat < 0) && vat !== 0) q.fail(400, 'net và vat phải cùng dấu');
    const ded = b.deductible ? 1 : 0;
    if (ded && !b.supplier_tax_code) q.fail(400, 'Hóa đơn khấu trừ cần mã số thuế nhà cung cấp');
    if (net < 0 && String(b.memo || '').trim().length < 5) q.fail(400, 'Dòng điều chỉnh âm cần diễn giải');
    const branch = b.branch_id != null ? Number(b.branch_id) : (q.user.branch_id || 1);
    if (!L.opHas(db, q, branch)) q.fail(403, 'Chi nhánh nằm ngoài phạm vi của bạn');
    const id = db.run(`INSERT INTO fin_input_invoices(supplier_name, supplier_tax_code, invoice_symbol, invoice_no, invoice_date, net, vat_rate, vat, deductible, memo, branch_id, created_by) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
      String(b.supplier_name).trim(), b.supplier_tax_code || null, b.invoice_symbol || null, String(b.invoice_no).trim(), b.invoice_date, net, rate, vat, ded, b.memo ?? null, branch, q.user.id).id;
    q.audit('create', 'tax_input_invoice', id, { supplier: b.supplier_name, no: b.invoice_no, net, vat, deductible: ded }); return { id, vat };
  });
  r.get(`${P}/tax/input`, BOOK, (q) => {
    const { from, to } = range(q), sc = L.reportScope(db, q, 'branch_id'); q.audit('report', 'tax_input', null, { from, to });
    const rows = db.all(`SELECT * FROM fin_input_invoices WHERE invoice_date BETWEEN ? AND ? AND ${sc.sql} ORDER BY invoice_date, id`, from, to, ...sc.params);
    if (q.query.format === 'csv') return csv(q, rows.map(x => ({ ...x, ded: x.deductible ? 'Có' : 'Không', rate: x.vat_rate == null ? 'KCT' : `${Math.round(x.vat_rate * 1000) / 10}%` })),
      [['invoice_symbol', 'Ký hiệu'], ['invoice_no', 'Số hóa đơn'], ['invoice_date', 'Ngày'], ['supplier_name', 'Người bán'], ['supplier_tax_code', 'MST người bán'], ['net', 'Giá trị chưa thuế'], ['rate', 'Thuế suất'], ['vat', 'Thuế GTGT'], ['ded', 'Được khấu trừ']], `bang-ke-dau-vao-${L.safeName(from)}-${L.safeName(to)}.csv`);
    const sum = (f) => rows.filter(f).reduce((a, x) => a + x.vat, 0);
    return { from, to, rows, totals: { count: rows.length, net: rows.reduce((a, x) => a + x.net, 0), vat: sum(() => true), deductible_vat: sum(x => x.deductible), non_deductible_vat: sum(x => !x.deductible) }, note: NOTE };
  });

  const taxPeriod = (q, p) => {
    let m = String(p || '').match(/^(\d{4})-(0[1-9]|1[0-2])$/);
    if (m) { const to = new Date(Date.UTC(Number(m[1]), Number(m[2]), 0)).toISOString().slice(0, 10); return { from: `${m[1]}-${m[2]}-01`, to, label: `Tháng ${m[2]}/${m[1]}` }; }
    m = String(p || '').match(/^(\d{4})-Q([1-4])$/i);
    if (m) { const s = (Number(m[2]) - 1) * 3 + 1, e = s + 2; return { from: `${m[1]}-${String(s).padStart(2, '0')}-01`, to: new Date(Date.UTC(Number(m[1]), e, 0)).toISOString().slice(0, 10), label: `Quý ${m[2]}/${m[1]}` }; }
    return q.fail(400, 'period phải dạng YYYY-MM hoặc YYYY-Qn');
  };
  r.get(`${P}/tax/vat-return`, BOOK, (q) => {
    const pr = taxPeriod(q, q.query.period), { from, to } = pr; q.audit('report', 'vat_return', null, { period: q.query.period });
    const is = L.reportScope(db, q, 'i.branch_id'), ns = L.reportScope(db, q, 'branch_id');
    const out = db.all(`SELECT l.vat_rate, COALESCE(SUM(l.amount - l.vat_amount),0) net, COALESCE(SUM(l.vat_amount),0) vat FROM fin_invoice_lines l JOIN fin_invoices i ON i.id = l.invoice_id
      WHERE i.state = 'issued' AND i.number IS NOT NULL AND substr(i.issued_at,1,10) BETWEEN ? AND ? AND ${is.sql} GROUP BY l.vat_rate ORDER BY l.vat_rate`, from, to, ...is.params)
      .map(x => ({ vat_rate: x.vat_rate, label: x.vat_rate == null ? 'Không chịu thuế (KCT)' : `${Math.round(x.vat_rate * 1000) / 10}%`, net: x.net, vat: x.vat }));
    const inp = db.get(`SELECT COALESCE(SUM(CASE WHEN deductible = 1 THEN net END),0) ded_net, COALESCE(SUM(CASE WHEN deductible = 1 THEN vat END),0) ded_vat, COALESCE(SUM(CASE WHEN deductible = 0 THEN vat END),0) non_vat, COUNT(*) n
      FROM fin_input_invoices WHERE invoice_date BETWEEN ? AND ? AND ${ns.sql}`, from, to, ...ns.params);
    const outVat = out.reduce((a, x) => a + x.vat, 0), diff = outVat - inp.ded_vat;
    const res = { period: q.query.period, label: pr.label, from, to, output: { rows: out, net: out.reduce((a, x) => a + x.net, 0), vat: outVat, exempt_net: out.filter(x => x.vat_rate == null).reduce((a, x) => a + x.net, 0) },
      input: { count: inp.n, deductible_net: inp.ded_net, deductible_vat: inp.ded_vat, non_deductible_vat: inp.non_vat }, payable: Math.max(0, diff), carry_forward: Math.max(0, -diff), note: NOTE,
      notes: ['Tờ khai GTGT tạm tính: thuế đầu ra từ hóa đơn điện tử đã phát hành, thuế đầu vào chỉ tính hóa đơn đánh dấu được khấu trừ.', 'Chưa tính số thuế còn được khấu trừ kỳ trước chuyển sang; điều kiện khấu trừ (thanh toán không dùng tiền mặt...) do kế toán kiểm tra.', 'Doanh thu không xuất hóa đơn (nếu có) không nằm trong số liệu này.'] };
    if (q.query.format === 'csv') return csv(q, [...out.map(x => ({ k: `Đầu ra ${x.label}`, net: x.net, vat: x.vat })), { k: 'Đầu vào được khấu trừ', net: inp.ded_net, vat: inp.ded_vat }, { k: 'Thuế GTGT phải nộp', net: '', vat: res.payable }, { k: 'Thuế GTGT còn được khấu trừ', net: '', vat: res.carry_forward }],
      [['k', 'Chỉ tiêu'], ['net', 'Giá trị chưa thuế'], ['vat', 'Thuế GTGT']], `to-khai-gtgt-tam-tinh-${L.safeName(q.query.period)}.csv`);
    return res;
  });

  r.get(`${P}/tax/cit-estimate`, BOOK, (q) => {
    const year = Number(q.query.year || L.today().slice(0, 4)), quarter = q.query.quarter == null || q.query.quarter === '' ? null : Number(q.query.quarter);
    if (!Number.isInteger(year) || year < 2000 || year > 2100) q.fail(400, 'year không hợp lệ');
    if (quarter != null && !(Number.isInteger(quarter) && quarter >= 1 && quarter <= 4)) q.fail(400, 'quarter 1..4');
    const s = quarter ? (quarter - 1) * 3 + 1 : 1, e = quarter ? s + 2 : 12, from = `${year}-${String(s).padStart(2, '0')}-01`, to = new Date(Date.UTC(year, e, 0)).toISOString().slice(0, 10);
    q.audit('report', 'cit_estimate', null, { year, quarter });
    const rate = Number(L.cfg(q.legal, 'tax.cit_rate', 0.2)), sc = scopeFn(q);
    const cur = pnlSummary(db, H, sc, from, to), ytd = quarter ? pnlSummary(db, H, sc, `${year}-01-01`, to) : cur;
    const tax = (p) => Math.max(0, Math.round(p * rate));
    return { year, quarter, from, to, rate, profit_before_tax: cur.profit, cit_estimate: tax(cur.profit), ytd: { from: `${year}-01-01`, to, profit_before_tax: ytd.profit, cit_estimate: tax(ytd.profit) }, loss_note: cur.profit < 0 ? 'Quý lỗ: thuế tạm tính 0, chưa chuyển lỗ.' : null, note: NOTE,
      notes: ['Lợi nhuận trước thuế lấy từ báo cáo kết quả kinh doanh (cơ sở tiền, giá vốn thuốc bình quân), chưa điều chỉnh chi phí không được trừ.', `Thuế suất ${rate * 100}% theo tham số tax.cit_rate (Luật Thuế TNDN 67/2025/QH15 và nghị định hướng dẫn); CHƯA đối chiếu mức ưu đãi cho doanh nghiệp nhỏ và vừa.`] };
  });
}

module.exports = { migrate, routes, taxRateFor, receiptVat, pnlSummary, NOTE };
