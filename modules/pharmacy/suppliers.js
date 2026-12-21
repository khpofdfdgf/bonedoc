// Nhà cung cấp, đơn đặt hàng (PO), công nợ NCC.
const U = require('./util');
const { today, nowIso, isDate, r3, checkQty, nextCode, has } = U;
const { move } = require('./stock');

function routes(r, ctx) {
  const { db } = ctx;
  const SUP_R = ['pharmacist', 'manager', 'accountant'];

  // ---------- Giá thỏa thuận theo nhà cung cấp (lịch sử chỉ thêm) và gợi ý NCC giá thấp nhất (KT-18/19)
  const latestPrice = (supplier_id, drug_id) => db.get('SELECT price FROM ph_supplier_prices WHERE supplier_id = ? AND drug_id = ? AND effective_at <= ? ORDER BY effective_at DESC, id DESC LIMIT 1',
    supplier_id, drug_id, today())?.price ?? null;
  const suggestSuppliers = (drug_id) => db.all('SELECT DISTINCT p.supplier_id, s.name, s.license_expiry FROM ph_supplier_prices p JOIN ph_suppliers s ON s.id = p.supplier_id WHERE p.drug_id = ? AND s.active = 1', drug_id)
    .map(x => ({ supplier_id: x.supplier_id, name: x.name, price: latestPrice(x.supplier_id, drug_id), license_ok: !!x.license_expiry && x.license_expiry >= today() }))
    .filter(x => x.price !== null).sort((a, b) => a.price - b.price);
  r.get('/api/ph/suppliers/suggest', SUP_R, (q) => {
    if (!q.query.drug_id) q.fail(400, 'Thiếu drug_id');
    return suggestSuppliers(Number(q.query.drug_id));
  });
  r.get('/api/ph/suppliers/:id/prices', SUP_R, (q) => {
    const sid = Number(q.params.id);
    const history = db.all(`SELECT p.*, d.name AS drug_name, u.full_name AS changed_by_name FROM ph_supplier_prices p JOIN drugs d ON d.id = p.drug_id LEFT JOIN users u ON u.id = p.changed_by
      WHERE p.supplier_id = ? ORDER BY p.id DESC LIMIT 500`, sid);
    const seen = new Set(), current = [];
    for (const h of history) if (!seen.has(h.drug_id)) { seen.add(h.drug_id); current.push({ drug_id: h.drug_id, drug_name: h.drug_name, price: latestPrice(sid, h.drug_id), effective_at: h.effective_at }); }
    return { current, history };
  });
  r.post('/api/ph/suppliers/:id/prices', ['manager', 'accountant', 'pharmacist'], (q) => {
    const sid = Number(q.params.id), b = q.body;
    if (!db.get('SELECT 1 AS x FROM ph_suppliers WHERE id = ?', sid)) q.fail(404, 'Không thấy nhà cung cấp');
    if (!db.get('SELECT 1 AS x FROM drugs WHERE id = ?', b.drug_id ?? null)) q.fail(400, 'Không thấy thuốc');
    if (!(Number.isFinite(b.price) && b.price >= 0)) q.fail(400, 'Giá không hợp lệ');
    const eff = b.effective_at ?? today();
    if (!isDate(eff)) q.fail(400, 'Ngày hiệu lực sai định dạng');
    const old = latestPrice(sid, b.drug_id);
    const id = db.run('INSERT INTO ph_supplier_prices(supplier_id, drug_id, price, effective_at, changed_by) VALUES (?,?,?,?,?)', sid, b.drug_id, Math.round(b.price), eff, q.user.id).id;
    q.audit('create', 'ph_supplier_price', id, { supplier_id: sid, drug_id: b.drug_id, old, new: Math.round(b.price) }); return { id, old_price: old };
  });
  // Đánh giá NCC: giao đúng hạn (theo đơn đặt hàng) và tỷ lệ trả hàng
  r.get('/api/ph/suppliers/:id/performance', SUP_R, (q) => {
    const sid = Number(q.params.id);
    const rc = db.all('SELECT r.received_at, p.expected_at, r.total FROM ph_receipts r LEFT JOIN ph_po p ON p.id = r.po_id WHERE r.supplier_id = ?', sid);
    const withPo = rc.filter(x => x.expected_at), onTime = withPo.filter(x => x.received_at <= x.expected_at).length;
    const bought = rc.reduce((s, x) => s + x.total, 0), returned = db.get("SELECT COALESCE(SUM(total),0) AS s FROM ph_supplier_returns WHERE supplier_id = ? AND status = 'approved'", sid).s;
    return { receipts: rc.length, po_receipts: withPo.length, on_time_rate: withPo.length ? Math.round(onTime / withPo.length * 100) : null,
      purchased: bought, returned, return_rate: bought ? Math.round(returned / bought * 1000) / 10 : 0 };
  });

  // ---------- Nhà cung cấp
  const SF = ['name', 'tax_code', 'address', 'contact', 'phone', 'email', 'payment_days', 'license_no', 'license_expiry', 'rating', 'active'];
  r.get('/api/ph/suppliers', SUP_R, () => db.all('SELECT * FROM ph_suppliers ORDER BY name'));
  r.post('/api/ph/suppliers', ['manager', 'accountant', 'pharmacist'], (q) => {
    const b = q.body;
    if (!b.name) q.fail(400, 'Thiếu tên nhà cung cấp');
    if (b.license_expiry && !isDate(b.license_expiry)) q.fail(400, 'Hạn giấy phép sai định dạng');
    if (b.tax_code && db.get('SELECT 1 AS x FROM ph_suppliers WHERE tax_code = ?', b.tax_code)) q.fail(409, 'Mã số thuế đã tồn tại');
    const code = b.code || 'NCC' + String(db.get('SELECT COALESCE(MAX(id),0)+1 AS n FROM ph_suppliers').n).padStart(4, '0');
    const { id } = db.run(`INSERT INTO ph_suppliers(code, name, tax_code, address, contact, phone, email, payment_days, license_no, license_expiry) VALUES (?,?,?,?,?,?,?,?,?,?)`,
      code, b.name, b.tax_code || null, b.address ?? null, b.contact ?? null, b.phone ?? null, b.email ?? null, b.payment_days ?? 30, b.license_no ?? null, b.license_expiry ?? null);
    q.audit('create', 'ph_supplier', id, { code }); return { id, code };
  });
  r.put('/api/ph/suppliers/:id', ['manager', 'accountant', 'pharmacist'], (q) => {
    const id = Number(q.params.id), cur = db.get('SELECT * FROM ph_suppliers WHERE id = ?', id);
    if (!cur) q.fail(404, 'Không thấy nhà cung cấp');
    if (q.body.tax_code && db.get('SELECT 1 AS x FROM ph_suppliers WHERE tax_code = ? AND id <> ?', q.body.tax_code, id)) q.fail(409, 'Mã số thuế đã tồn tại');
    if (q.body.license_expiry && !isDate(q.body.license_expiry)) q.fail(400, 'Hạn giấy phép sai định dạng');
    const sets = SF.filter(k => q.body[k] !== undefined);
    for (const k of sets) db.run(`UPDATE ph_suppliers SET ${k} = ? WHERE id = ?`, typeof q.body[k] === 'boolean' ? +q.body[k] : (q.body[k] === '' ? null : q.body[k]), id);
    q.audit('update', 'ph_supplier', id, Object.fromEntries(sets.map(k => [k, { old: cur[k], new: q.body[k] }]))); return { ok: true };
  });   // không có DELETE: chỉ ngừng hợp tác (active = 0), giữ lịch sử

  // ---------- Đơn đặt hàng
  const loadPO = (q) => { const p = db.get('SELECT * FROM ph_po WHERE id = ?', Number(q.params.id)); if (!p) q.fail(404, 'Không thấy đơn đặt hàng'); U.inScope(q, p.branch_id); return p; };
  const poTotal = (id) => db.get('SELECT COALESCE(SUM(ROUND(qty * unit_price)),0) AS s FROM ph_po_items WHERE po_id = ?', id).s;
  const validItems = (q, items) => {
    if (!Array.isArray(items) || !items.length) q.fail(400, 'Đơn đặt hàng không có dòng nào');
    if (new Set(items.map(x => x.drug_id)).size !== items.length) q.fail(400, 'Một thuốc chỉ xuất hiện một dòng trong đơn đặt hàng');
    return items.map((it, i) => {
      const d = db.get('SELECT * FROM drugs WHERE id = ?', it.drug_id);
      if (!d) q.fail(400, `Dòng ${i + 1}: không thấy thuốc`);
      checkQty(q.fail, d.unit, it.qty, `Dòng ${i + 1}: số lượng`);
      if (!(it.unit_price >= 0)) q.fail(400, `Dòng ${i + 1}: đơn giá không hợp lệ`);
      return it;
    });
  };
  r.post('/api/ph/po', ['pharmacist', 'manager'], (q) => {
    const b = q.body, sup = db.get('SELECT * FROM ph_suppliers WHERE id = ?', b.supplier_id);
    if (!sup) q.fail(400, 'Không thấy nhà cung cấp');
    if (!sup.active) q.fail(409, 'Nhà cung cấp đã ngừng hợp tác');
    return createPO(q, sup, validItems(q, b.items), b);
  });
  function createPO(q, sup, items, b) {
    let exception = null;
    if (!sup.license_expiry || sup.license_expiry < today()) {
      if (!b.override_license) q.fail(409, 'Giấy phép kinh doanh/GDP của nhà cung cấp đã hết hạn hoặc chưa khai báo');
      if (!has(q, 'manager')) q.fail(403, 'Ngoại lệ giấy phép NCC cần quản lý');
      exception = q.user.id; q.audit('license_exception', 'ph_supplier', sup.id, { reason: b.override_reason ?? null });
    }
    if (b.expected_at && !isDate(b.expected_at)) q.fail(400, 'Ngày giao dự kiến sai định dạng');
    return db.tx(() => {
      const code = nextCode(db, 'PO', 'ph_po');
      const id = db.run('INSERT INTO ph_po(code, supplier_id, branch_id, ordered_at, expected_at, created_by, exception_by, note) VALUES (?,?,?,?,?,?,?,?)',
        code, sup.id, q.user.branch_id || 1, today(), b.expected_at ?? null, q.user.id, exception, b.note ?? null).id;
      for (const it of items) db.run('INSERT INTO ph_po_items(po_id, drug_id, qty, unit_price) VALUES (?,?,?,?)', id, it.drug_id, it.qty, Math.round(it.unit_price));
      db.run('UPDATE ph_po SET total = ? WHERE id = ?', poTotal(id), id);
      q.audit('create', 'ph_po', id, { code }); return { id, code, total: poTotal(id) };
    });
  }

  // Tạo nhanh đơn nháp từ cảnh báo tồn thấp, gom theo nhà cung cấp mặc định (hoặc NCC có giá thỏa thuận thấp nhất) (KT-12).
  r.post('/api/ph/po/from-alerts', ['pharmacist', 'manager'], (q) => {
    const branch = U.branchOf(q), want = Array.isArray(q.body.drug_ids) ? q.body.drug_ids.map(Number) : null;
    const created = [], skipped = [], groups = new Map(), t = today();
    for (const l of U.sharedFor(db).lowStock(branch)) {
      if (want && !want.includes(l.drug_id)) continue;
      if (l.suggested_order <= 0) { skipped.push({ drug: l.name, reason: 'Đề xuất đặt bằng 0' }); continue; }
      const open = db.get(`SELECT p.code FROM ph_po_items i JOIN ph_po p ON p.id = i.po_id WHERE i.drug_id = ? AND p.branch_id = ? AND p.status IN ('draft','pending','approved','sent','partial') AND i.received_qty < i.qty LIMIT 1`, l.drug_id, branch);
      if (open) { skipped.push({ drug: l.name, reason: `Đã có đơn đang mở ${open.code}` }); continue; }
      const def = db.get('SELECT default_supplier_id AS s FROM ph_drug_ext WHERE drug_id = ?', l.drug_id)?.s;
      const best = suggestSuppliers(l.drug_id)[0];
      const sid = def || best?.supplier_id;
      if (!sid) { skipped.push({ drug: l.name, reason: 'Chưa có nhà cung cấp mặc định hoặc giá thỏa thuận' }); continue; }
      const price = latestPrice(sid, l.drug_id) ?? db.get('SELECT unit_cost FROM ph_receipt_items WHERE drug_id = ? ORDER BY id DESC LIMIT 1', l.drug_id)?.unit_cost ?? 0;
      if (!groups.has(sid)) groups.set(sid, []);
      groups.get(sid).push({ drug_id: l.drug_id, qty: l.suggested_order, unit_price: Math.round(price), name: l.name });
    }
    for (const [sid, items] of groups) {
      const sup = db.get('SELECT * FROM ph_suppliers WHERE id = ?', sid);
      if (!sup?.active || !sup.license_expiry || sup.license_expiry < t) { for (const i of items) skipped.push({ drug: i.name, reason: `NCC ${sup?.name ?? sid}: ngừng hợp tác hoặc giấy phép hết hạn/chưa khai báo` }); continue; }
      const po = createPO(q, sup, items, { note: 'Tạo từ cảnh báo tồn thấp' });
      created.push({ ...po, supplier: sup.name, items: items.map(i => ({ drug: i.name, qty: i.qty, unit_price: i.unit_price })) });
    }
    return { created, skipped };
  });
  r.put('/api/ph/po/:id', ['pharmacist', 'manager'], (q) => {   // chỉ sửa khi còn nháp
    const p = loadPO(q);
    if (p.status !== 'draft') q.fail(409, 'Đơn đã chuyển duyệt/đã gửi: không sửa được');
    const items = validItems(q, q.body.items);
    return db.tx(() => {
      db.run('DELETE FROM ph_po_items WHERE po_id = ?', p.id);
      for (const it of items) db.run('INSERT INTO ph_po_items(po_id, drug_id, qty, unit_price) VALUES (?,?,?,?)', p.id, it.drug_id, it.qty, Math.round(it.unit_price));
      db.run('UPDATE ph_po SET total = ?, expected_at = COALESCE(?, expected_at) WHERE id = ?', poTotal(p.id), q.body.expected_at ?? null, p.id);
      q.audit('update', 'ph_po', p.id, { items: items.length }); return { total: poTotal(p.id) };
    });
  });
  r.get('/api/ph/po', SUP_R, (q) => { const sc = q.scope.sql('p.branch_id', 'pharmacy'); return db.all(`SELECT p.*, s.name AS supplier_name, (p.status IN ('sent','partial') AND p.expected_at IS NOT NULL AND p.expected_at < ?) AS overdue
    FROM ph_po p JOIN ph_suppliers s ON s.id = p.supplier_id WHERE (? IS NULL OR p.status = ?) AND ${sc.sql} ORDER BY p.id DESC LIMIT 300`, today(), q.query.status ?? null, q.query.status ?? null, ...sc.params); });
  r.get('/api/ph/po/:id', SUP_R, (q) => {
    const p = loadPO(q);
    return { ...p, items: db.all('SELECT i.*, d.name AS drug_name, d.unit FROM ph_po_items i JOIN drugs d ON d.id = i.drug_id WHERE po_id = ?', p.id),
      revisions: db.all('SELECT r.id, r.revision, r.reason, r.changed_at, u.full_name AS changed_by_name, r.snapshot FROM ph_po_revisions r LEFT JOIN users u ON u.id = r.changed_by WHERE po_id = ? ORDER BY revision', p.id)
        .map(x => ({ ...x, snapshot: JSON.parse(x.snapshot) })) };
  });
  // Xuất đơn đặt hàng để gửi NCC (CSV mở bằng Excel; chưa có PDF).
  r.get('/api/ph/po/:id/export', SUP_R, (q) => {
    const p = loadPO(q), sup = db.get('SELECT * FROM ph_suppliers WHERE id = ?', p.supplier_id);
    const items = db.all('SELECT i.*, d.name AS drug_name, d.unit FROM ph_po_items i JOIN drugs d ON d.id = i.drug_id WHERE po_id = ?', p.id);
    q.audit('export', 'ph_po', p.id);
    const rows = [['Số đơn', p.code, '', '', ''], ['Nhà cung cấp', sup.name, '', '', ''], ['Ngày đặt', p.ordered_at, 'Dự kiến giao', p.expected_at ?? '', ''], [], ...items.map(i => [i.drug_name, i.unit, i.qty, i.unit_price, Math.round(i.qty * i.unit_price)]), ['Tổng', '', '', '', p.total]];
    return q.file(U.toCsv(['Thuốc', 'Đơn vị', 'Số lượng', 'Đơn giá', 'Thành tiền'], rows), 'text/csv; charset=utf-8', `${p.code}.csv`);
  });
  // Đơn đã chuyển duyệt/đã gửi không sửa trực tiếp: tạo phiên bản điều chỉnh có lý do, lưu bản cũ (KT-19).
  r.post('/api/ph/po/:id/revise', ['pharmacist', 'manager'], (q) => {
    const p = loadPO(q), b = q.body;
    if (!['pending', 'approved', 'sent', 'partial'].includes(p.status)) q.fail(409, p.status === 'draft' ? 'Đơn nháp sửa trực tiếp (PUT)' : 'Đơn đã đóng, không điều chỉnh được');
    if (!b.reason || String(b.reason).trim().length < 3) q.fail(400, 'Phải có lý do điều chỉnh');
    const items = validItems(q, b.items), old = db.all('SELECT * FROM ph_po_items WHERE po_id = ?', p.id);
    for (const o of old) {
      const n = items.find(x => x.drug_id === o.drug_id);
      if (o.received_qty > 0 && (!n || n.qty < o.received_qty)) q.fail(409, `Thuốc mã ${o.drug_id} đã nhận ${o.received_qty}: không giảm dưới số đã nhận hoặc bỏ dòng`);
    }
    if (b.expected_at && !isDate(b.expected_at)) q.fail(400, 'Ngày giao dự kiến sai định dạng');
    const newTotal = items.reduce((s, x) => s + Math.round(x.qty * Math.round(x.unit_price)), 0);
    if (newTotal > cfgLimit(q) && !q.user.can('pharmacy.po_approve')) q.fail(403, 'Điều chỉnh làm đơn vượt hạn mức, cần người có quyền duyệt đơn (pharmacy.po_approve)');
    return db.tx(() => {
      const rev = db.get('SELECT COUNT(*) AS n FROM ph_po_revisions WHERE po_id = ?', p.id).n + 1;
      db.run('INSERT INTO ph_po_revisions(po_id, revision, snapshot, reason, changed_by) VALUES (?,?,?,?,?)', p.id, rev,
        JSON.stringify({ status: p.status, total: p.total, expected_at: p.expected_at, items: old.map(o => ({ drug_id: o.drug_id, qty: o.qty, unit_price: o.unit_price, received_qty: o.received_qty })) }), String(b.reason).trim(), q.user.id);
      for (const o of old) if (!items.some(x => x.drug_id === o.drug_id)) db.run('DELETE FROM ph_po_items WHERE id = ?', o.id);
      for (const it of items) {
        const o = old.find(x => x.drug_id === it.drug_id);
        if (o) db.run('UPDATE ph_po_items SET qty = ?, unit_price = ? WHERE id = ?', it.qty, Math.round(it.unit_price), o.id);
        else db.run('INSERT INTO ph_po_items(po_id, drug_id, qty, unit_price) VALUES (?,?,?,?)', p.id, it.drug_id, it.qty, Math.round(it.unit_price));
      }
      db.run('UPDATE ph_po SET total = ?, expected_at = COALESCE(?, expected_at) WHERE id = ?', poTotal(p.id), b.expected_at ?? null, p.id);
      if (['sent', 'partial'].includes(p.status)) {   // số đã nhận có thể đã đủ sau điều chỉnh
        const openN = db.get('SELECT COUNT(*) AS n FROM ph_po_items WHERE po_id = ? AND received_qty < qty', p.id).n, got = db.get('SELECT COUNT(*) AS n FROM ph_po_items WHERE po_id = ? AND received_qty > 0', p.id).n;
        db.run('UPDATE ph_po SET status = ? WHERE id = ?', !openN ? 'done' : got ? 'partial' : 'sent', p.id);
      }
      q.audit('revise', 'ph_po', p.id, { revision: rev, reason: b.reason, old_total: p.total, new_total: poTotal(p.id) });
      return { revision: rev, total: poTotal(p.id) };
    });
  });
  const cfgLimit = (q) => U.config(db, q.legal).po_approval_limit;
  r.post('/api/ph/po/:id/submit', ['pharmacist', 'manager'], (q) => {
    const p = loadPO(q);
    if (p.status !== 'draft') q.fail(409, 'Đơn không ở trạng thái nháp');
    const st = p.total > cfgLimit(q) ? 'pending' : 'approved';
    db.run('UPDATE ph_po SET status = ?, approved_by = ? WHERE id = ?', st, st === 'approved' ? q.user.id : null, p.id);
    q.audit('submit', 'ph_po', p.id, { status: st }); return { status: st };
  });
  r.post('/api/ph/po/:id/approve', ['perm:pharmacy.po_approve'], (q) => {
    const p = loadPO(q);
    if (p.status !== 'pending') q.fail(409, 'Đơn không chờ duyệt');
    db.run("UPDATE ph_po SET status = 'approved', approved_by = ? WHERE id = ?", q.user.id, p.id);
    q.audit('approve', 'ph_po', p.id, { total: p.total }); return { status: 'approved' };
  });
  r.post('/api/ph/po/:id/send', ['pharmacist', 'manager'], (q) => {
    const p = loadPO(q);
    if (p.status !== 'approved') q.fail(409, p.status === 'pending' ? 'Đơn vượt hạn mức, cần cấp trên duyệt trước' : 'Đơn chưa được duyệt');
    db.run("UPDATE ph_po SET status = 'sent' WHERE id = ?", p.id);
    q.audit('send', 'ph_po', p.id); return { status: 'sent' };
  });
  r.post('/api/ph/po/:id/cancel', ['pharmacist', 'manager'], (q) => {
    const p = loadPO(q);
    if (['done', 'cancelled'].includes(p.status) || db.get('SELECT 1 AS x FROM ph_po_items WHERE po_id = ? AND received_qty > 0', p.id)) q.fail(409, 'Đơn đã nhận hàng hoặc đã đóng, không hủy được');
    if (!q.body.reason) q.fail(400, 'Phải có lý do hủy');
    db.run("UPDATE ph_po SET status = 'cancelled', note = COALESCE(note,'') || ? WHERE id = ?", ` [Hủy: ${q.body.reason}]`, p.id);
    q.audit('cancel', 'ph_po', p.id, { reason: q.body.reason }); return { status: 'cancelled' };
  });

  // ---------- Công nợ NCC: = hóa đơn nhập − thanh toán (phân bổ vào từng hóa đơn)
  const outstanding = (supplier_id) => db.all(`SELECT r.id, r.code, r.invoice_no, r.received_at, r.due_date, r.total,
    r.total - COALESCE((SELECT SUM(amount) FROM ph_payment_alloc WHERE receipt_id = r.id),0)
      - COALESCE((SELECT SUM(total) FROM ph_supplier_returns WHERE receipt_id = r.id AND status = 'approved'),0) AS owed FROM ph_receipts r WHERE r.supplier_id = ? ORDER BY r.received_at, r.id`, supplier_id)
    .filter(x => x.owed > 0);
  // Số dư = tổng hóa đơn nhập − thanh toán − trả hàng đã duyệt (KT-21)
  const balance = (supplier_id) => db.get('SELECT COALESCE(SUM(total),0) AS s FROM ph_receipts WHERE supplier_id = ?', supplier_id).s
    - db.get('SELECT COALESCE(SUM(amount),0) AS s FROM ph_payments WHERE supplier_id = ?', supplier_id).s
    - db.get("SELECT COALESCE(SUM(total),0) AS s FROM ph_supplier_returns WHERE supplier_id = ? AND status = 'approved'", supplier_id).s;

  r.get('/api/ph/payables', ['accountant', 'manager'], (q) => {
    const t = today(), warn = U.config(db, q.legal).supplier_due_warn_days;
    return db.all('SELECT id, code, name FROM ph_suppliers ORDER BY name').map(s => {
      const open = outstanding(s.id);
      return { ...s, balance: balance(s.id), overdue: open.filter(x => x.due_date < t).reduce((a, x) => a + x.owed, 0),
        due_soon: open.filter(x => x.due_date >= t && x.due_date <= U.addDays(t, warn)).reduce((a, x) => a + x.owed, 0), open };
    }).filter(s => s.balance !== 0);
  });
  r.get('/api/ph/payables/aging', ['accountant', 'manager'], () => {
    const t = today(), buckets = { '0-30': 0, '31-60': 0, '61-90': 0, '>90': 0 };
    const rows = db.all('SELECT id, name FROM ph_suppliers ORDER BY name').map(s => {
      const b = { '0-30': 0, '31-60': 0, '61-90': 0, '>90': 0 };
      for (const x of outstanding(s.id)) { const d = U.daysBetween(x.received_at, t); b[d <= 30 ? '0-30' : d <= 60 ? '31-60' : d <= 90 ? '61-90' : '>90'] += x.owed; }
      return { supplier_id: s.id, name: s.name, ...b, total: Object.values(b).reduce((a, v) => a + v, 0) };
    }).filter(x => x.total > 0);
    for (const x of rows) for (const k of Object.keys(buckets)) buckets[k] += x[k];
    return { rows, totals: buckets, total: Object.values(buckets).reduce((a, v) => a + v, 0) };
  });
  // Sổ chi tiết công nợ theo NCC
  r.get('/api/ph/payables/:id/ledger', ['accountant', 'manager'], (q) => {
    const sid = Number(q.params.id);
    const rows = [
      ...db.all("SELECT received_at AS date, id, 'invoice' AS type, code, total AS debit, 0 AS credit FROM ph_receipts WHERE supplier_id = ?", sid),
      ...db.all("SELECT paid_at AS date, id, 'payment' AS type, code, 0 AS debit, amount AS credit FROM ph_payments WHERE supplier_id = ?", sid),
      ...db.all("SELECT substr(approved_at,1,10) AS date, id, 'return' AS type, code, 0 AS debit, total AS credit FROM ph_supplier_returns WHERE supplier_id = ? AND status = 'approved'", sid),
    ].sort((a, b) => a.date.localeCompare(b.date) || (a.type === 'invoice' ? -1 : 1) || a.id - b.id);
    let bal = 0; for (const x of rows) { bal += x.debit - x.credit; x.balance = bal; }
    return { supplier_id: sid, rows, balance: bal };
  });
  r.post('/api/ph/payments', ['accountant', 'manager'], (q) => {
    const b = q.body, sup = db.get('SELECT * FROM ph_suppliers WHERE id = ?', b.supplier_id);
    if (!sup) q.fail(404, 'Không thấy nhà cung cấp');
    const amount = Math.round(b.amount);
    if (!(amount > 0)) q.fail(400, 'Số tiền thanh toán phải dương');
    const open = outstanding(sup.id), openMap = new Map(open.map(x => [x.id, x.owed]));
    if (amount > open.reduce((a, x) => a + x.owed, 0)) q.fail(400, 'Số tiền vượt công nợ còn phải trả');
    let alloc = [];
    if (Array.isArray(b.allocations) && b.allocations.length) {
      alloc = b.allocations.map(a => ({ receipt_id: a.receipt_id, amount: Math.round(a.amount) }));
      for (const a of alloc) if (!openMap.has(a.receipt_id) || !(a.amount > 0) || a.amount > openMap.get(a.receipt_id)) q.fail(400, `Phân bổ không hợp lệ cho hóa đơn ${a.receipt_id}`);
      if (alloc.reduce((s, a) => s + a.amount, 0) !== amount) q.fail(400, 'Tổng phân bổ phải bằng số tiền thanh toán');
    } else {   // mặc định: trả hóa đơn cũ nhất trước
      let left = amount;
      for (const x of open) { if (left <= 0) break; const a = Math.min(left, x.owed); alloc.push({ receipt_id: x.id, amount: a }); left -= a; }
    }
    return db.tx(() => {
      const code = nextCode(db, 'PC', 'ph_payments');
      const id = db.run('INSERT INTO ph_payments(code, supplier_id, paid_at, method, amount, note, created_by) VALUES (?,?,?,?,?,?,?)', code, sup.id, b.paid_at ?? today(), b.method ?? null, amount, b.note ?? null, q.user.id).id;
      for (const a of alloc) db.run('INSERT INTO ph_payment_alloc(payment_id, receipt_id, amount) VALUES (?,?,?)', id, a.receipt_id, a.amount);
      q.audit('create', 'ph_payment', id, { code, amount, supplier_id: sup.id }); return { id, code, balance: balance(sup.id), allocations: alloc };
    });
  });

  // ---------- Trả hàng nhà cung cấp (KT-20): tham chiếu phiếu nhập gốc; duyệt mới trừ tồn và giảm công nợ.
  const SR = ['pharmacist', 'manager'];
  const srItems = (id) => db.all('SELECT i.*, d.name AS drug_name, d.unit, b.batch_no FROM ph_supplier_return_items i JOIN drugs d ON d.id = i.drug_id JOIN ph_batches b ON b.id = i.batch_id WHERE return_id = ?', id);
  r.post('/api/ph/supplier-returns', SR, (q) => {
    const b = q.body, branch = U.branchOf(q), rc = db.get('SELECT * FROM ph_receipts WHERE id = ?', b.receipt_id ?? null);
    if (!rc) q.fail(404, 'Phiếu trả phải tham chiếu phiếu nhập gốc (receipt_id)');
    if (Number(rc.branch_id) !== Number(branch)) q.fail(403, 'Phiếu nhập thuộc chi nhánh khác');
    if (!b.reason || String(b.reason).trim().length < 3) q.fail(400, 'Phải có lý do trả hàng');
    if (!Array.isArray(b.items) || !b.items.length) q.fail(400, 'Phiếu trả không có dòng nào');
    const lines = b.items.map((it, i) => {
      const n = `Dòng ${i + 1}`, ri = db.get('SELECT * FROM ph_receipt_items WHERE id = ? AND receipt_id = ?', it.receipt_item_id ?? null, rc.id);
      if (!ri) q.fail(400, `${n}: không thuộc phiếu nhập gốc`);
      const d = db.get('SELECT * FROM drugs WHERE id = ?', ri.drug_id);
      checkQty(q.fail, d.unit, it.qty, `${n}: số lượng trả`);
      const used = db.get(`SELECT COALESCE(SUM(i.qty),0) AS s FROM ph_supplier_return_items i JOIN ph_supplier_returns x ON x.id = i.return_id WHERE i.receipt_item_id = ? AND x.status <> 'rejected'`, ri.id).s;
      if (it.qty > r3(ri.qty - used)) q.fail(409, `${n}: ${d.name} trả quá số đã nhập (còn được trả ${r3(ri.qty - used)})`);
      const bt = db.get('SELECT * FROM ph_batches WHERE id = ?', ri.batch_id);
      if (it.qty > bt.qty_on_hand) q.fail(409, `${n}: ${d.name} lô ${bt.batch_no} chỉ còn tồn ${bt.qty_on_hand}, không trả quá số tồn của lô`);
      return { ri, d, qty: it.qty, value: Math.round(ri.line_total * it.qty / ri.qty) };
    });
    if (lines.some(l => U.isCtrl(l.d.control_class))) U.needLicense(q);
    return db.tx(() => {
      const code = nextCode(db, 'TH', 'ph_supplier_returns'), total = lines.reduce((s, l) => s + l.value, 0);
      const id = db.run('INSERT INTO ph_supplier_returns(code, receipt_id, supplier_id, branch_id, at, reason, total, created_by) VALUES (?,?,?,?,?,?,?,?)',
        code, rc.id, rc.supplier_id, branch, nowIso(), String(b.reason).trim(), total, q.user.id).id;
      for (const l of lines) db.run('INSERT INTO ph_supplier_return_items(return_id, receipt_item_id, batch_id, drug_id, qty, unit_cost, line_total) VALUES (?,?,?,?,?,?,?)',
        id, l.ri.id, l.ri.batch_id, l.ri.drug_id, l.qty, l.ri.unit_cost, l.value);
      q.audit('create', 'ph_supplier_return', id, { code, total }); return { id, code, total, status: 'pending' };
    });
  });
  r.get('/api/ph/supplier-returns', ['pharmacist', 'manager', 'accountant'], (q) => db.all(`SELECT x.*, s.name AS supplier_name, r.code AS receipt_code FROM ph_supplier_returns x
    JOIN ph_suppliers s ON s.id = x.supplier_id JOIN ph_receipts r ON r.id = x.receipt_id WHERE x.branch_id = ? ORDER BY x.id DESC LIMIT 200`, U.branchOf(q)).map(x => ({ ...x, items: srItems(x.id) })));
  r.post('/api/ph/supplier-returns/:id/approve', ['manager'], (q) => {
    const x = db.get('SELECT * FROM ph_supplier_returns WHERE id = ?', Number(q.params.id));
    if (!x) q.fail(404, 'Không thấy phiếu trả');
    U.branchOf(q, x.branch_id);
    if (x.status !== 'pending') q.fail(409, 'Phiếu không ở trạng thái chờ duyệt');
    if (x.created_by === q.user.id) q.fail(403, 'Người duyệt phải khác người lập phiếu');
    const its = db.all('SELECT * FROM ph_supplier_return_items WHERE return_id = ?', x.id);
    if (its.some(i => U.isCtrl(db.get('SELECT control_class FROM drugs WHERE id = ?', i.drug_id).control_class))) U.needLicense(q);
    return db.tx(() => {
      for (const i of its) move(db, q.fail, { batch_id: i.batch_id, delta: -i.qty, type: 'supplier_return', doc_type: 'supplier_return', doc_id: x.id, user_id: q.user.id, ctrl: { recipient_name: 'Trả nhà cung cấp' } });
      db.run("UPDATE ph_supplier_returns SET status = 'approved', approved_by = ?, approved_at = ? WHERE id = ?", q.user.id, nowIso(), x.id);
      q.audit('approve', 'ph_supplier_return', x.id, { total: x.total }); return { status: 'approved', balance: balance(x.supplier_id) };
    });
  });
  r.post('/api/ph/supplier-returns/:id/reject', ['manager'], (q) => {
    const x = db.get('SELECT * FROM ph_supplier_returns WHERE id = ?', Number(q.params.id));
    if (!x || x.status !== 'pending') q.fail(409, 'Phiếu không ở trạng thái chờ duyệt');
    db.run("UPDATE ph_supplier_returns SET status = 'rejected', approved_by = ?, approved_at = ? WHERE id = ?", q.user.id, nowIso(), x.id);
    q.audit('reject', 'ph_supplier_return', x.id); return { status: 'rejected' };
  });
  // Theo dõi phản hồi của NCC: chờ xác nhận -> đã đổi hàng / đã hoàn tiền
  r.post('/api/ph/supplier-returns/:id/supplier-status', ['pharmacist', 'manager', 'accountant'], (q) => {
    const x = db.get('SELECT * FROM ph_supplier_returns WHERE id = ?', Number(q.params.id));
    if (!x || x.status !== 'approved') q.fail(409, 'Chỉ cập nhật cho phiếu đã duyệt');
    if (!['waiting', 'exchanged', 'refunded'].includes(q.body.status)) q.fail(400, 'Trạng thái phải là waiting | exchanged | refunded');
    db.run('UPDATE ph_supplier_returns SET supplier_status = ? WHERE id = ?', q.body.status, x.id);
    q.audit('update', 'ph_supplier_return', x.id, { supplier_status: q.body.status }); return { ok: true };
  });
}

module.exports = { routes };
