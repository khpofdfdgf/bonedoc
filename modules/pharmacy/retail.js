// Bán lẻ tại quầy (KT-09) và trả thuốc về kho (KT-10).
const U = require('./util');
const { today, nowIso, isDate, r3, isCtrl, checkQty, nextCode, branchOf, has, needLicense, legalKey, daysBetween } = U;
const { move } = require('./stock');

function routes(r, ctx) {
  const { db } = ctx;
  const PH = ['pharmacist', 'manager'];

  // Quản lý duyệt giảm giá vượt ngưỡng: chính người bán là quản lý, hoặc quản lý khác xác nhận bằng tài khoản + mật khẩu.
  function approver(q, b) {
    if (has(q, 'manager')) return q.user.id;
    const a = b.approver;
    if (!a?.username || !a?.password) q.fail(403, 'Giảm giá vượt ngưỡng cần quản lý duyệt (approver: username, password)', { needs_manager: true });
    const u = db.get('SELECT * FROM users WHERE username = ? AND active = 1', String(a.username));
    if (!u || !q.crypto.verifyPassword(String(a.password), u.password_hash)) {
      q.audit('approver_failed', 'ph_sale', null, { username: String(a.username).slice(0, 64) });
      q.fail(403, 'Xác nhận của quản lý không hợp lệ');
    }
    if (!String(u.roles || '').split(',').map(x => x.trim()).includes('manager')) q.fail(403, 'Người duyệt phải là quản lý');
    if (u.id === q.user.id) q.fail(403, 'Người duyệt phải khác người bán');
    return u.id;
  }

  r.post('/api/ph/sales', PH, (q) => {
    const b = q.body, branch = branchOf(q), cfg = U.config(db, q.legal);
    if (U.isWholesale(db, branch)) q.fail(409, 'Kho bán buôn không dùng để bán lẻ (tách tồn bán lẻ khỏi bán buôn)');
    U.sharedFor(db).applyDuePrices?.();
    if (!Array.isArray(b.items) || !b.items.length) q.fail(400, 'Hóa đơn không có dòng nào');
    const rx = b.prescription_id ? db.get('SELECT * FROM prescriptions WHERE id = ?', b.prescription_id) : null;
    if (b.prescription_id && !rx) q.fail(404, 'Không thấy đơn thuốc');
    let rxItems = [];
    if (rx) {
      if (!['issued', 'partially_dispensed'].includes(rx.status)) q.fail(409, 'Đơn thuốc đã phát đủ hoặc đã hủy');
      const visit = db.get('SELECT branch_id FROM visits WHERE id = ?', rx.visit_id);
      if (!visit || Number(visit.branch_id) !== Number(branch)) q.fail(403, 'Đơn thuốc thuộc chi nhánh khác');
      const validDays = Number(legalKey(q.legal, 'prescription.valid_days'));
      if (daysBetween(String(rx.issued_at).slice(0, 10), today()) > validDays) q.fail(409, `Đơn thuốc đã quá hạn (giá trị ${validDays} ngày)`);
      rxItems = db.all('SELECT * FROM prescription_items WHERE prescription_id = ?', rx.id);
    }
    const lines = b.items.map((it, i) => {
      const n = `Dòng ${i + 1}`, d = db.get(`SELECT d.*, COALESCE(e.kind,'drug') AS kind, COALESCE(e.supply_scope,'sale') AS scope FROM drugs d LEFT JOIN ph_drug_ext e ON e.drug_id = d.id WHERE d.id = ?`, it.drug_id ?? null);
      if (!d) q.fail(400, `${n}: không thấy thuốc`);
      if (!d.active) q.fail(409, `${n}: ${d.name} đã ngừng sử dụng`);
      if (d.kind === 'supply' && d.scope === 'internal') q.fail(409, `${n}: ${d.name} là vật tư dùng nội bộ, không bán`);
      if (isCtrl(d.control_class)) q.fail(409, `${n}: ${d.name} là thuốc kiểm soát đặc biệt, chỉ phát theo đơn tại màn Phát thuốc`);
      let factor = 1;
      if (it.unit && it.unit !== d.unit) {
        const u = db.get('SELECT factor FROM ph_drug_units WHERE drug_id = ? AND unit = ?', d.id, String(it.unit));
        if (!u) q.fail(400, `${n}: đơn vị "${it.unit}" chưa khai báo quy đổi`);
        factor = u.factor;
      }
      checkQty(q.fail, factor > 1 ? it.unit : d.unit, it.qty, `${n}: số lượng`);
      const qty = r3(it.qty * factor);
      let rxi = null;
      if (d.rx_required) {
        if (!rx) q.fail(409, `${n}: ${d.name} là thuốc kê đơn, cần đơn thuốc đính kèm (prescription_id)`);
        rxi = rxItems.find(x => x.drug_id === d.id);
        if (!rxi) q.fail(409, `${n}: ${d.name} không có trong đơn thuốc`);
        if (qty > r3(rxi.quantity - rxi.dispensed_qty)) q.fail(409, `${n}: ${d.name} vượt số còn lại của đơn (${r3(rxi.quantity - rxi.dispensed_qty)})`);
      }
      return { d, qty, rxi, price: d.sale_price };
    });
    // Gộp cùng một thuốc xuất hiện nhiều dòng để kiểm tồn đúng
    const subtotal = lines.reduce((s, l) => s + Math.round(l.qty * l.price), 0);
    let discount = 0;
    if (b.discount_pct !== undefined && b.discount_pct !== null) {
      if (!(b.discount_pct >= 0 && b.discount_pct <= 100)) q.fail(400, 'Phần trăm giảm giá không hợp lệ');
      discount = Math.round(subtotal * b.discount_pct / 100);
    } else if (b.discount) discount = Math.round(b.discount);
    if (!(discount >= 0) || discount > subtotal) q.fail(400, 'Số tiền giảm giá không hợp lệ');
    let approvedBy = null;
    if (discount > 0) {
      if (!b.discount_reason || String(b.discount_reason).trim().length < 3) q.fail(400, 'Giảm giá phải có lý do');
      if (subtotal > 0 && discount * 100 / subtotal > cfg.retail_discount_pct) approvedBy = approver(q, b);
    }
    return db.tx(() => {
      const code = nextCode(db, 'BL', 'ph_sales');
      const sid = db.run(`INSERT INTO ph_sales(code, branch_id, at, customer_name, prescription_id, subtotal, discount, total, discount_reason, approved_by, payment_method, created_by)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`, code, branch, nowIso(), b.customer_name ?? null, rx?.id ?? null, subtotal, discount, subtotal - discount,
        discount > 0 ? String(b.discount_reason).trim() : null, approvedBy, b.payment_method ?? 'cash', q.user.id).id;
      const out = [];
      for (const l of lines) {
        let need = l.qty;
        for (const bt of db.all(`SELECT * FROM ph_batches WHERE drug_id = ? AND branch_id = ? AND status = 'ok' AND expiry_date >= ? AND qty_on_hand > 0 ORDER BY expiry_date, id`, l.d.id, branch, today())) {
          if (need <= 0) break;
          const take = Math.min(need, bt.qty_on_hand);
          move(db, q.fail, { batch_id: bt.id, delta: -take, type: 'sale', doc_type: 'sale', doc_id: sid, user_id: q.user.id });
          db.run('INSERT INTO ph_sale_items(sale_id, drug_id, batch_id, batch_no, qty, unit_price, line_total) VALUES (?,?,?,?,?,?,?)', sid, l.d.id, bt.id, bt.batch_no, take, l.price, Math.round(take * l.price));
          out.push({ drug: l.d.name, batch_no: bt.batch_no, expiry_date: bt.expiry_date, qty: take }); need = r3(need - take);
        }
        if (need > 0) q.fail(409, `${l.d.name}: không đủ tồn bán được (lô còn hạn, không khóa), thiếu ${need} ${l.d.unit}`);
        if (l.rxi) db.run('UPDATE prescription_items SET dispensed_qty = ? WHERE id = ?', r3(l.rxi.dispensed_qty + l.qty), l.rxi.id);
      }
      if (rx) {
        const left = db.get('SELECT COUNT(*) AS n FROM prescription_items WHERE prescription_id = ? AND dispensed_qty < quantity', rx.id).n;
        db.run('UPDATE prescriptions SET status = ? WHERE id = ?', left ? 'partially_dispensed' : 'dispensed', rx.id);
      }
      q.audit('sale', 'ph_sale', sid, { code, total: subtotal - discount, discount, approved_by: approvedBy, prescription_id: rx?.id ?? null });
      return { id: sid, code, subtotal, discount, total: subtotal - discount, items: out };
    });
  });
  r.get('/api/ph/sales', PH.concat('accountant'), (q) => {
    const branch = branchOf(q), { from, to } = q.query;
    return db.all(`SELECT s.*, u.full_name AS seller FROM ph_sales s LEFT JOIN users u ON u.id = s.created_by WHERE s.branch_id = ?
      AND substr(s.at,1,10) >= COALESCE(?, '0000') AND substr(s.at,1,10) <= COALESCE(?, '9999') ORDER BY s.id DESC LIMIT 300`, branch, from ?? null, to ?? null)
      .map(s => ({ ...s, items: db.all(`SELECT i.*, d.name AS drug_name, d.unit,
        i.qty - COALESCE((SELECT SUM(qty) FROM ph_return_items WHERE sale_item_id = i.id),0) AS returnable FROM ph_sale_items i JOIN drugs d ON d.id = i.drug_id WHERE sale_id = ?`, s.id) }));
  });
  // Doanh thu quầy thuốc, tách khỏi doanh thu khám (hóa đơn lẻ nằm riêng ở ph_sales).
  r.get('/api/ph/reports/retail', ['manager', 'accountant', 'pharmacist'], (q) => {
    const branch = branchOf(q), { from, to } = q.query;
    if (!isDate(from) || !isDate(to)) q.fail(400, 'Cần from, to (YYYY-MM-DD)');
    const sales = db.get(`SELECT COUNT(*) AS n, COALESCE(SUM(subtotal),0) AS gross, COALESCE(SUM(discount),0) AS discount, COALESCE(SUM(total),0) AS revenue
      FROM ph_sales WHERE branch_id = ? AND substr(at,1,10) >= ? AND substr(at,1,10) <= ?`, branch, from, to);
    const refunds = db.get(`SELECT COALESCE(SUM(refund),0) AS s FROM ph_returns WHERE branch_id = ? AND sale_id IS NOT NULL AND substr(at,1,10) >= ? AND substr(at,1,10) <= ?`, branch, from, to).s;
    const byDay = db.all(`SELECT substr(at,1,10) AS day, COUNT(*) AS n, SUM(total) AS revenue FROM ph_sales WHERE branch_id = ? AND substr(at,1,10) >= ? AND substr(at,1,10) <= ? GROUP BY day ORDER BY day`, branch, from, to);
    const out = { from, to, source: 'ph_sales (bán lẻ quầy thuốc)', invoices: sales.n, gross: sales.gross, discount: sales.discount, revenue: sales.revenue, refunds, net_revenue: sales.revenue - refunds, by_day: byDay };
    if (q.query.format === 'csv') {
      q.audit('export', 'ph_retail_report', `${from}..${to}`);
      return q.file(U.toCsv(['Ngày', 'Số hóa đơn', 'Doanh thu'], byDay.map(x => [x.day, x.n, x.revenue])), 'text/csv; charset=utf-8', `doanh-thu-quay-${from}-${to}.csv`);
    }
    return out;
  });

  // ---------- Trả thuốc về kho (KT-10)
  r.post('/api/ph/returns', PH, (q) => {
    const b = q.body, branch = branchOf(q), t = today();
    if (!!b.dispense_id === !!b.sale_id) q.fail(400, 'Phiếu trả phải tham chiếu đúng một phiếu phát (dispense_id) hoặc hóa đơn bán lẻ (sale_id) gốc');
    if (!b.reason || String(b.reason).trim().length < 3) q.fail(400, 'Phải có lý do trả');
    const src = b.dispense_id ? db.get('SELECT * FROM ph_dispenses WHERE id = ?', b.dispense_id) : db.get('SELECT * FROM ph_sales WHERE id = ?', b.sale_id);
    if (!src) q.fail(404, 'Không thấy chứng từ gốc');
    if (Number(src.branch_id) !== Number(branch)) q.fail(403, 'Chứng từ gốc thuộc chi nhánh khác');
    if (!Array.isArray(b.items) || !b.items.length) q.fail(400, 'Phiếu trả không có dòng nào');
    const table = b.dispense_id ? 'ph_dispense_items' : 'ph_sale_items', col = b.dispense_id ? 'dispense_id' : 'sale_id', rcol = b.dispense_id ? 'dispense_item_id' : 'sale_item_id';
    const lines = b.items.map((it, i) => {
      const n = `Dòng ${i + 1}`, oi = db.get(`SELECT * FROM ${table} WHERE id = ? AND ${col} = ?`, it.item_id ?? null, src.id);
      if (!oi) q.fail(400, `${n}: không thuộc chứng từ gốc`);
      const d = db.get('SELECT * FROM drugs WHERE id = ?', oi.drug_id);
      checkQty(q.fail, d.unit, it.qty, `${n}: số lượng trả`);
      const returned = db.get(`SELECT COALESCE(SUM(qty),0) AS s FROM ph_return_items WHERE ${rcol} = ?`, oi.id).s;
      if (it.qty > r3(oi.qty - returned)) q.fail(409, `${n}: ${d.name} trả quá số đã xuất (còn được trả ${r3(oi.qty - returned)})`);
      if (!['intact', 'opened', 'damaged'].includes(it.condition)) q.fail(400, `${n}: cần nêu tình trạng (intact | opened | damaged)`);
      const bt = db.get('SELECT * FROM ph_batches WHERE id = ?', oi.batch_id);
      // Chỉ nhập lại khi còn nguyên bao bì, đúng lô gốc, chưa hết hạn và lô không bị khóa; ngược lại chờ hủy, không cộng tồn.
      const restock = it.condition === 'intact' && bt.expiry_date >= t && bt.status === 'ok';
      return { oi, d, qty: it.qty, restock };
    });
    if (lines.some(l => isCtrl(l.d.control_class))) needLicense(q);
    return db.tx(() => {
      const code = nextCode(db, 'TR', 'ph_returns');
      const price = (l) => l.oi.unit_price || 0;
      const refund = lines.reduce((s, l) => s + Math.round(l.qty * price(l)), 0);
      const rid = db.run('INSERT INTO ph_returns(code, branch_id, at, dispense_id, sale_id, reason, refund, created_by) VALUES (?,?,?,?,?,?,?,?)',
        code, branch, nowIso(), b.dispense_id ?? null, b.sale_id ?? null, String(b.reason).trim(), refund, q.user.id).id;
      for (const l of lines) {
        db.run(`INSERT INTO ph_return_items(return_id, ${rcol}, drug_id, batch_id, qty, disposition, unit_price) VALUES (?,?,?,?,?,?,?)`,
          rid, l.oi.id, l.oi.drug_id, l.oi.batch_id, l.qty, l.restock ? 'restock' : 'pending_destroy', price(l));
        if (l.restock) move(db, q.fail, { batch_id: l.oi.batch_id, delta: l.qty, type: 'return', doc_type: 'return', doc_id: rid, user_id: q.user.id,
          note: `trả thuốc: ${b.reason}`, ctrl: { rx_code: null, recipient_name: b.recipient_name ?? null } });
      }
      q.audit('return', 'ph_return', rid, { code, refund, dispense_id: b.dispense_id ?? null, sale_id: b.sale_id ?? null, restocked: lines.filter(l => l.restock).length });
      return { id: rid, code, refund, items: lines.map(l => ({ drug: l.d.name, qty: l.qty, disposition: l.restock ? 'restock' : 'pending_destroy' })) };
    });
  });
  r.get('/api/ph/returns', PH.concat('accountant'), (q) => db.all(`SELECT r.*, u.full_name AS created_by_name FROM ph_returns r LEFT JOIN users u ON u.id = r.created_by WHERE r.branch_id = ? ORDER BY r.id DESC LIMIT 300`, branchOf(q))
    .map(x => ({ ...x, items: db.all('SELECT i.*, d.name AS drug_name, d.unit, b.batch_no FROM ph_return_items i JOIN drugs d ON d.id = i.drug_id JOIN ph_batches b ON b.id = i.batch_id WHERE return_id = ?', x.id) })));
  // Hàng trả không đủ điều kiện nhập lại: chờ hủy, không nằm trong tồn khả dụng.
  r.get('/api/ph/returns/pending-destroy', PH, (q) => db.all(`SELECT i.*, d.name AS drug_name, d.unit, b.batch_no, b.expiry_date, r.code AS return_code, r.reason FROM ph_return_items i
    JOIN ph_returns r ON r.id = i.return_id JOIN drugs d ON d.id = i.drug_id JOIN ph_batches b ON b.id = i.batch_id
    WHERE i.disposition = 'pending_destroy' AND i.destroyed = 0 AND r.branch_id = ? ORDER BY i.id`, branchOf(q)));
  r.post('/api/ph/returns/items/:id/destroy', ['manager'], (q) => {
    const it = db.get('SELECT * FROM ph_return_items WHERE id = ? AND disposition = ?', Number(q.params.id), 'pending_destroy');
    if (!it) q.fail(404, 'Không thấy dòng chờ hủy');
    if (it.destroyed) q.fail(409, 'Dòng này đã hủy');
    db.run('UPDATE ph_return_items SET destroyed = 1 WHERE id = ?', it.id);
    q.audit('destroy', 'ph_return_item', it.id, { qty: it.qty, note: q.body.note ?? null }); return { ok: true };
  });
}

module.exports = { routes };
