// Kho: nhập theo lô, thẻ kho, điều chỉnh, chuyển kho, kiểm kê, hủy, khóa lô, thuốc kiểm soát đặc biệt, cảnh báo.
const U = require('./util');
const reportPdf = require('../_lib/report-pdf');
const { today, nowIso, isDate, r3, isCtrl, checkQty, nextCode, has, branchOf, needLicense } = U;

// Mọi biến động tồn đi qua move(): cập nhật lô + ghi thẻ kho (+ sổ thuốc kiểm soát đặc biệt). Gọi trong db.tx.
function move(db, fail, m) {
  const b = db.get('SELECT * FROM ph_batches WHERE id = ?', m.batch_id);
  if (!b) fail(404, 'Không thấy lô');
  if (m.type !== 'stocktake' && Number(db.get('SELECT value FROM ph_config WHERE key = ?', 'lock_during_stocktake')?.value) === 1
    && db.get("SELECT 1 AS x FROM ph_stocktakes WHERE branch_id = ? AND status = 'open'", b.branch_id)) fail(409, 'Kho đang kiểm kê, tạm khóa giao dịch');
  const nq = r3(b.qty_on_hand + m.delta);
  if (nq < 0) fail(409, `Tồn lô ${b.batch_no} không đủ (còn ${b.qty_on_hand}, cần ${-m.delta})`);
  db.run('UPDATE ph_batches SET qty_on_hand = ? WHERE id = ?', nq, b.id);
  const at = nowIso();
  db.run(`INSERT INTO ph_stock_ledger(at, branch_id, drug_id, batch_id, type, qty_change, balance_after, doc_type, doc_id, user_id, note)
    VALUES (?,?,?,?,?,?,?,?,?,?,?)`, at, b.branch_id, b.drug_id, b.id, m.type, m.delta, nq, m.doc_type ?? null, m.doc_id ?? null, m.user_id ?? null, m.note ?? null);
  const drug = db.get('SELECT control_class FROM drugs WHERE id = ?', b.drug_id);
  if (isCtrl(drug.control_class)) {
    const bal = db.get('SELECT COALESCE(SUM(qty_on_hand),0) AS s FROM ph_batches WHERE drug_id = ? AND branch_id = ?', b.drug_id, b.branch_id).s;
    const c = m.ctrl || {};
    db.run(`INSERT INTO ph_controlled_log(at, branch_id, drug_id, batch_id, batch_no, expiry_date, type, doc_type, doc_id, rx_code, recipient_name, recipient_doc,
      recipient_address, qty_in, qty_out, balance, user_id, second_user_id, note) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    at, b.branch_id, b.drug_id, b.id, b.batch_no, b.expiry_date, m.type, m.doc_type ?? null, m.doc_id ?? null, c.rx_code ?? null, c.recipient_name ?? null,
    c.recipient_doc ?? null, c.recipient_address ?? null, m.delta > 0 ? m.delta : 0, m.delta < 0 ? -m.delta : 0, bal, m.user_id ?? null, c.second_user_id ?? null, m.note ?? null);
  }
  return { batch: b, balance: nq };
}

const batchState = (b, t = today()) => b.status === 'locked' ? 'locked' : b.expiry_date < t ? 'expired' : 'ok';

// Lô cùng (thuốc, chi nhánh, số lô): cộng dồn, giá vốn bình quân gia quyền. Hạn dùng phải trùng.
function upsertBatch(db, fail, { drug_id, branch_id, batch_no, mfg_date, expiry_date, qty, unit_cost, receipt_id }) {
  const ex = db.get('SELECT * FROM ph_batches WHERE drug_id = ? AND branch_id = ? AND batch_no = ?', drug_id, branch_id, batch_no);
  if (!ex) return db.run(`INSERT INTO ph_batches(drug_id, branch_id, batch_no, mfg_date, expiry_date, qty_on_hand, unit_cost, receipt_id) VALUES (?,?,?,?,?,0,?,?)`,
    drug_id, branch_id, batch_no, mfg_date ?? null, expiry_date, unit_cost, receipt_id ?? null).id;
  if (ex.expiry_date !== expiry_date) fail(400, `Số lô ${batch_no} đã có với hạn dùng khác (${ex.expiry_date})`);
  const tot = ex.qty_on_hand + qty;
  if (tot > 0) db.run('UPDATE ph_batches SET unit_cost = ? WHERE id = ?', Math.round((ex.qty_on_hand * ex.unit_cost + qty * unit_cost) / tot * 100) / 100, ex.id);
  return ex.id;
}

function routes(r, ctx) {
  const { db } = ctx;
  const WH = ['pharmacist', 'manager'];        // thao tác kho
  const READ = ['pharmacist', 'manager', 'accountant'];

  // ---------- Cấu hình
  r.get('/api/ph/config', READ, (q) => U.config(db, q.legal));
  r.put('/api/ph/config', ['manager'], (q) => {
    const bad = Object.keys(q.body).filter(k => !(k in U.DEFAULTS));
    if (bad.length) q.fail(400, 'Khóa cấu hình không hợp lệ: ' + bad.join(', '));
    const old = U.config(db, q.legal);
    for (const [k, v] of Object.entries(q.body)) {
      const okArr = (a) => Array.isArray(a) && a.every(x => Number.isInteger(x) && x > 0);
      const bad = k === 'near_expiry_by_group' ? !(v && typeof v === 'object' && !Array.isArray(v) && Object.values(v).every(okArr))
        : Array.isArray(U.DEFAULTS[k]) ? !okArr(v) : typeof v !== 'number' || v < 0;
      if (bad) q.fail(400, `Giá trị không hợp lệ: ${k}`);
      db.run('INSERT INTO ph_config(key, value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', k, JSON.stringify(v));
    }
    q.audit('update', 'ph_config', null, { old: Object.fromEntries(Object.keys(q.body).map(k => [k, old[k]])), new: q.body });
    return U.config(db, q.legal);
  });

  r.get('/api/ph/branches', READ, () => db.all('SELECT id, code, name FROM branches WHERE active = 1 ORDER BY id'));   // chọn chi nhánh nhận khi chuyển kho

  // ---------- Mức tồn tối thiểu
  r.put('/api/ph/levels', WH, (q) => {
    const b = q.body, branch = branchOf(q);
    if (!db.get('SELECT 1 AS x FROM drugs WHERE id = ?', b.drug_id)) q.fail(404, 'Không thấy thuốc');
    if (!(b.min_qty >= 0) || !(b.reorder_qty >= 0 || b.reorder_qty === undefined)) q.fail(400, 'Mức tồn không hợp lệ');
    db.run(`INSERT INTO ph_stock_levels(drug_id, branch_id, min_qty, reorder_qty) VALUES (?,?,?,?)
      ON CONFLICT(drug_id, branch_id) DO UPDATE SET min_qty = excluded.min_qty, reorder_qty = excluded.reorder_qty`, b.drug_id, branch, b.min_qty, b.reorder_qty ?? 0);
    q.audit('update', 'ph_stock_levels', `${b.drug_id}@${branch}`, { min_qty: b.min_qty, reorder_qty: b.reorder_qty });
    return { ok: true };
  });
  r.get('/api/ph/levels', READ, (q) => db.all('SELECT l.*, d.name FROM ph_stock_levels l JOIN drugs d ON d.id = l.drug_id WHERE l.branch_id = ?', branchOf(q)));

  // Tồn khả dụng = tồn bán được (lô ok, chưa hết hạn) trừ số đã giữ cho đơn chưa phát.
  const reservedQty = (drug_id, branch) => db.get(`SELECT COALESCE(SUM(pi.quantity - pi.dispensed_qty),0) AS s FROM prescription_items pi
    JOIN prescriptions p ON p.id = pi.prescription_id JOIN visits v ON v.id = p.visit_id
    WHERE pi.drug_id = ? AND v.branch_id = ? AND p.status IN ('issued','partially_dispensed')`, drug_id, branch).s;
  const sellable = (drug_id, branch) => db.get(`SELECT COALESCE(SUM(qty_on_hand),0) AS s FROM ph_batches
    WHERE drug_id = ? AND branch_id = ? AND status = 'ok' AND expiry_date >= ?`, drug_id, branch, today()).s;

  // ---------- Tồn kho
  r.get('/api/ph/stock', READ, (q) => {
    if (has(q, 'pharmacist', 'manager')) U.sharedFor(db).syncNorms?.(q);   // trừ kho theo định mức dịch vụ đã hoàn thành
    const branch = branchOf(q), t = today(), did = q.query.drug_id ? Number(q.query.drug_id) : null;
    const batches = db.all(`SELECT b.*, d.name AS drug_name, d.unit, d.control_class FROM ph_batches b JOIN drugs d ON d.id = b.drug_id
      WHERE b.branch_id = ? AND (? IS NULL OR b.drug_id = ?) AND (b.qty_on_hand > 0 OR ? = '1') ORDER BY d.name, b.expiry_date, b.id`, branch, did, did, q.query.all ?? '0')
      .map(b => ({ ...b, state: batchState(b, t), value: Math.round(b.qty_on_hand * b.unit_cost) }));
    const totals = {};
    for (const b of batches) {
      const x = totals[b.drug_id] ??= { drug_id: b.drug_id, drug_name: b.drug_name, unit: b.unit, on_hand: 0, sellable: 0, value: 0 };
      x.on_hand = r3(x.on_hand + b.qty_on_hand); x.value += b.value; if (b.state === 'ok') x.sellable = r3(x.sellable + b.qty_on_hand);
    }
    for (const x of Object.values(totals)) { x.reserved = reservedQty(x.drug_id, branch); x.available = r3(x.sellable - x.reserved); }
    return { branch_id: branch, batches, totals: Object.values(totals) };
  });
  // Tồn khả dụng theo thuốc cho bác sĩ kê đơn: chỉ số lượng, không lộ lô/giá vốn.
  r.get('/api/ph/availability', ['doctor', 'pharmacist', 'manager'], (q) => {
    const branch = Number(q.user.branch_id || 1);
    // Vật tư dùng nội bộ không xuất hiện trong màn kê đơn/bán (KT-02).
    return db.all(`SELECT d.id, d.code, d.name, d.unit FROM drugs d LEFT JOIN ph_drug_ext e ON e.drug_id = d.id
      WHERE d.active = 1 AND NOT (COALESCE(e.kind,'drug') = 'supply' AND COALESCE(e.supply_scope,'sale') = 'internal') ORDER BY d.name`).map(d => ({ drug_id: d.id, code: d.code, name: d.name, unit: d.unit, available: r3(sellable(d.id, branch) - reservedQty(d.id, branch)) }));
  });
  // Thẻ kho
  r.get('/api/ph/ledger', READ, (q) => {
    const branch = branchOf(q), { drug_id, batch_id, from, to } = q.query;
    return db.all(`SELECT l.*, b.batch_no, d.name AS drug_name FROM ph_stock_ledger l JOIN ph_batches b ON b.id = l.batch_id JOIN drugs d ON d.id = l.drug_id
      WHERE l.branch_id = ? AND (? IS NULL OR l.drug_id = ?) AND (? IS NULL OR l.batch_id = ?) AND substr(l.at,1,10) >= COALESCE(?, '0000') AND substr(l.at,1,10) <= COALESCE(?, '9999')
      ORDER BY l.id DESC LIMIT 1000`, branch, drug_id ?? null, drug_id ?? null, batch_id ?? null, batch_id ?? null, from ?? null, to ?? null);
  });
  // Báo cáo nhập-xuất-tồn theo kỳ (số lượng) từ thẻ kho
  r.get('/api/ph/reports/nxt', READ, (q) => {
    const branch = branchOf(q), from = q.query.from, to = q.query.to;
    if (!isDate(from) || !isDate(to)) q.fail(400, 'Cần from, to (YYYY-MM-DD)');
    const rows = db.all(`SELECT l.drug_id, d.name,
      COALESCE(SUM(CASE WHEN substr(l.at,1,10) < ? THEN l.qty_change END),0) AS opening,
      COALESCE(SUM(CASE WHEN substr(l.at,1,10) >= ? AND substr(l.at,1,10) <= ? AND l.qty_change > 0 THEN l.qty_change END),0) AS qty_in,
      COALESCE(SUM(CASE WHEN substr(l.at,1,10) >= ? AND substr(l.at,1,10) <= ? AND l.qty_change < 0 THEN -l.qty_change END),0) AS qty_out
      FROM ph_stock_ledger l JOIN drugs d ON d.id = l.drug_id WHERE l.branch_id = ? AND substr(l.at,1,10) <= ? GROUP BY l.drug_id ORDER BY d.name`, from, from, to, from, to, branch, to);
    const out = rows.map(x => ({ ...x, closing: r3(x.opening + x.qty_in - x.qty_out) }));
    if (q.query.format === 'pdf') {   // cùng dữ liệu, quyền và chi nhánh với CSV
      const n = (key, label) => ({ key, label, type: 'num', width: 2 });
      return reportPdf.respond(q, db, ctx, { title: 'Báo cáo nhập - xuất - tồn', filters: [['Từ ngày', from], ['Đến ngày', to], ['Chi nhánh', db.get('SELECT name FROM branches WHERE id = ?', branch)?.name ?? `#${branch}`]],
        sections: [{ columns: [{ key: 'drug_id', label: 'Mã thuốc', type: 'text', width: 1.5 }, { key: 'name', label: 'Tên thuốc', width: 5 }, n('opening', 'Tồn đầu kỳ'), n('qty_in', 'Nhập'), n('qty_out', 'Xuất'), n('closing', 'Tồn cuối kỳ')], rows: out }] },
      `nhap-xuat-ton-${from}-${to}.pdf`, ['export', 'ph_nxt', `${from}..${to}`, { format: 'pdf', rows: out.length }]);
    }
    if (q.query.format === 'csv') {   // Excel mở được (CSV UTF-8)
      q.audit('export', 'ph_nxt', `${from}..${to}`);
      return q.file(U.toCsv(['Mã thuốc', 'Tên thuốc', 'Tồn đầu kỳ', 'Nhập', 'Xuất', 'Tồn cuối kỳ'], out.map(x => [x.drug_id, x.name, x.opening, x.qty_in, x.qty_out, x.closing])),
        'text/csv; charset=utf-8', `nhap-xuat-ton-${from}-${to}.csv`);
    }
    return out;
  });
  r.get('/api/ph/stock/export', READ, (q) => {   // tồn theo lô ra CSV (hoặc PDF với ?format=pdf)
    const branch = branchOf(q), t = today();
    const rows = db.all(`SELECT b.*, d.name AS drug_name, d.unit FROM ph_batches b JOIN drugs d ON d.id = b.drug_id WHERE b.branch_id = ? AND b.qty_on_hand > 0 ORDER BY d.name, b.expiry_date`, branch);
    if (q.query.format === 'pdf') {
      const STATE = { ok: 'Còn hạn', expired: 'Hết hạn', locked: 'Đã khóa' }, list = rows.map(b => ({ ...b, value: Math.round(b.qty_on_hand * b.unit_cost), state_text: STATE[batchState(b, t)] ?? batchState(b, t) }));
      return reportPdf.respond(q, db, ctx, { title: 'Tồn kho theo lô', filters: [['Tính đến ngày', t], ['Chi nhánh', db.get('SELECT name FROM branches WHERE id = ?', branch)?.name ?? `#${branch}`]],
        sections: [{ columns: [{ key: 'drug_name', label: 'Thuốc', width: 5 }, { key: 'unit', label: 'Đơn vị', width: 1.5 }, { key: 'batch_no', label: 'Số lô', width: 2.5 }, { key: 'expiry_date', label: 'Hạn dùng', type: 'date', width: 2.2 },
          { key: 'qty_on_hand', label: 'Tồn', type: 'num', width: 1.5 }, { key: 'unit_cost', label: 'Giá vốn', type: 'money', width: 2 }, { key: 'value', label: 'Giá trị', type: 'money', width: 2.2 }, { key: 'state_text', label: 'Trạng thái', width: 2 }],
          rows: list, total: { drug_name: 'Tổng giá trị tồn', value: list.reduce((s, x) => s + x.value, 0) } }] },
      `ton-kho-${t}.pdf`, ['export', 'ph_stock', branch, { format: 'pdf', rows: list.length }]);
    }
    q.audit('export', 'ph_stock', branch);
    return q.file(U.toCsv(['Thuốc', 'Đơn vị', 'Số lô', 'Hạn dùng', 'Tồn', 'Giá vốn', 'Giá trị', 'Trạng thái'],
      rows.map(b => [b.drug_name, b.unit, b.batch_no, b.expiry_date, b.qty_on_hand, b.unit_cost, Math.round(b.qty_on_hand * b.unit_cost), batchState(b, t)])),
    'text/csv; charset=utf-8', `ton-kho-${t}.csv`);
  });

  // ---------- Nhập kho
  r.post('/api/ph/receipts', WH, (q) => {
    const b = q.body, branch = branchOf(q), cfg = U.config(db, q.legal), t = today();
    const po = b.po_id ? db.get('SELECT * FROM ph_po WHERE id = ?', b.po_id) : null;
    if (b.po_id && !po) q.fail(404, 'Không thấy đơn đặt hàng');
    if (po && !['sent', 'partial'].includes(po.status)) q.fail(409, 'Đơn đặt hàng chưa gửi hoặc đã đóng');
    const sup = db.get('SELECT * FROM ph_suppliers WHERE id = ?', po ? po.supplier_id : b.supplier_id);
    if (!sup) q.fail(400, 'Thiếu nhà cung cấp');
    if (!sup.active) q.fail(409, 'Nhà cung cấp đã ngừng hợp tác');
    if (!Array.isArray(b.items) || !b.items.length) q.fail(400, 'Phiếu nhập không có dòng nào');
    const received_at = b.received_at ?? t;
    if (!isDate(received_at)) q.fail(400, 'Ngày nhập không hợp lệ');
    const minExpiry = U.addMonths(received_at, cfg.min_shelf_months);
    let shortDated = false;
    const lines = b.items.map((it, i) => {
      const n = `Dòng ${i + 1}`, d = db.get('SELECT * FROM drugs WHERE id = ?', it.drug_id);
      if (!d) q.fail(400, `${n}: không thấy thuốc`);
      if (!d.active) q.fail(409, `${n}: thuốc đã ngừng sử dụng`);
      if (!it.batch_no || !String(it.batch_no).trim()) q.fail(400, `${n}: thiếu số lô`);
      // Vật tư khai báo "không bắt buộc hạn dùng" (KT-02) được nhập không có hạn; thuốc luôn bắt buộc.
      if (!it.expiry_date && db.get('SELECT 1 AS x FROM ph_drug_ext WHERE drug_id = ? AND requires_expiry = 0', d.id)) it = { ...it, expiry_date: '2999-12-31' };
      if (!isDate(it.expiry_date)) q.fail(400, `${n}: thiếu hoặc sai hạn dùng (YYYY-MM-DD)`);
      if (it.mfg_date && !isDate(it.mfg_date)) q.fail(400, `${n}: ngày sản xuất sai`);
      if (it.expiry_date < t) q.fail(400, `${n}: lô đã hết hạn, không được nhập`);
      if (it.expiry_date < minExpiry) shortDated = true;
      // KT-03: nhập theo đơn vị quy đổi (hộp, vỉ...) -> lưu theo đơn vị cơ bản.
      let factor = 1;
      if (it.unit && it.unit !== d.unit) {
        const u = db.get('SELECT factor FROM ph_drug_units WHERE drug_id = ? AND unit = ?', d.id, String(it.unit));
        if (!u) q.fail(400, `${n}: đơn vị "${it.unit}" chưa khai báo quy đổi cho thuốc này`);
        factor = u.factor;
      }
      checkQty(q.fail, factor > 1 ? it.unit : d.unit, it.qty, `${n}: số lượng`);
      if (!(it.unit_cost >= 0)) q.fail(400, `${n}: đơn giá không hợp lệ`);
      const discount = Math.round(it.discount || 0), vat = it.vat ?? 0;
      if (!(vat >= 0 && vat < 1)) q.fail(400, `${n}: VAT là tỉ lệ 0..1`);
      return { ...it, qty: r3(it.qty * factor), unit_cost: it.unit_cost / factor, batch_no: String(it.batch_no).trim(), drug: d, discount, vat,
        line_total: Math.round((Math.round(it.qty * it.unit_cost) - discount) * (1 + vat)) };
    });
    if (shortDated) {
      if (b.allow_short_dated && !q.user.can('pharmacy.short_dated')) q.fail(403, 'Cần quyền ngoại lệ nhập lô cận date (pharmacy.short_dated)');
      if (!b.allow_short_dated) q.fail(409, `Có lô hạn dùng còn dưới ${cfg.min_shelf_months} tháng. Cần quyền ngoại lệ (allow_short_dated)`);
      if (!has(q, 'manager')) q.fail(403, 'Nhập lô cận date cần quản lý duyệt ngoại lệ');
    }
    if (lines.some(l => isCtrl(l.drug.control_class))) needLicense(q);
    return db.tx(() => {
      const code = nextCode(db, 'PN', 'ph_receipts');
      const total = lines.reduce((s, l) => s + l.line_total, 0);
      const due = U.addDays(received_at, sup.payment_days ?? 0);
      const rid = db.run(`INSERT INTO ph_receipts(code, branch_id, supplier_id, po_id, invoice_no, received_at, due_date, total, note, created_by) VALUES (?,?,?,?,?,?,?,?,?,?)`,
        code, branch, sup.id, po?.id ?? null, b.invoice_no ?? null, received_at, due, total, b.note ?? null, q.user.id).id;
      for (const l of lines) {
        const bid = upsertBatch(db, q.fail, { drug_id: l.drug.id, branch_id: branch, batch_no: l.batch_no, mfg_date: l.mfg_date, expiry_date: l.expiry_date, qty: l.qty, unit_cost: l.unit_cost, receipt_id: rid });
        db.run(`INSERT INTO ph_receipt_items(receipt_id, drug_id, batch_id, batch_no, mfg_date, expiry_date, qty, unit_cost, discount, vat, line_total) VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
          rid, l.drug.id, bid, l.batch_no, l.mfg_date ?? null, l.expiry_date, l.qty, l.unit_cost, l.discount, l.vat, l.line_total);
        move(db, q.fail, { batch_id: bid, delta: l.qty, type: 'receipt', doc_type: 'receipt', doc_id: rid, user_id: q.user.id, ctrl: { rx_code: null, recipient_name: sup.name } });
        if (po) {   // cập nhật số đã nhận trên PO
          let left = l.qty;
          for (const pi of db.all('SELECT * FROM ph_po_items WHERE po_id = ? AND drug_id = ? ORDER BY id', po.id, l.drug.id)) {
            const take = Math.min(left, pi.qty - pi.received_qty); if (take <= 0) continue;
            db.run('UPDATE ph_po_items SET received_qty = ? WHERE id = ?', r3(pi.received_qty + take), pi.id); left = r3(left - take);
          }
          if (left > 0) q.fail(400, `Thuốc ${l.drug.name}: nhập vượt số lượng đặt trên đơn`);
        }
      }
      if (po) {
        const open = db.get('SELECT COUNT(*) AS n FROM ph_po_items WHERE po_id = ? AND received_qty < qty', po.id).n;
        db.run('UPDATE ph_po SET status = ? WHERE id = ?', open ? 'partial' : 'done', po.id);
      }
      q.audit('create', 'ph_receipt', rid, { code, total, supplier_id: sup.id, short_dated: shortDated });
      return { id: rid, code, total, due_date: due };
    });
  });
  r.get('/api/ph/receipts', READ, (q) => db.all(`SELECT r.*, s.name AS supplier_name FROM ph_receipts r JOIN ph_suppliers s ON s.id = r.supplier_id
    WHERE r.branch_id = ? ORDER BY r.id DESC LIMIT 300`, branchOf(q)));
  r.get('/api/ph/receipts/:id', READ, (q) => {
    const rc = db.get('SELECT * FROM ph_receipts WHERE id = ?', Number(q.params.id));
    if (!rc) q.fail(404, 'Không thấy phiếu nhập');
    U.inScope(q, rc.branch_id);
    return { ...rc, items: db.all('SELECT i.*, d.name AS drug_name FROM ph_receipt_items i JOIN drugs d ON d.id = i.drug_id WHERE receipt_id = ?', rc.id) };
  });

  // ---------- Điều chỉnh tồn (đính chính chứng từ) - có lý do, ghi nhật ký
  r.post('/api/ph/adjustments', WH, (q) => {
    const b = q.body, batch = db.get('SELECT * FROM ph_batches WHERE id = ?', b.batch_id);
    if (!batch) q.fail(404, 'Không thấy lô');
    branchOf(q, batch.branch_id);
    if (!b.reason || String(b.reason).trim().length < 3) q.fail(400, 'Phải có lý do điều chỉnh');
    if (typeof b.qty_delta !== 'number' || !b.qty_delta) q.fail(400, 'Số lượng điều chỉnh phải khác 0');
    const drug = db.get('SELECT * FROM drugs WHERE id = ?', batch.drug_id);
    const ctrl = isCtrl(drug.control_class);
    if (ctrl) needLicense(q);
    // T-14: giảm tồn, tăng vượt ngưỡng giá trị hoặc thuốc KSĐB cần người khác (quản lý) duyệt; chỉ tăng nhỏ thuốc thường được áp dụng ngay.
    const value = Math.round(Math.abs(b.qty_delta) * batch.unit_cost), limit = Number(U.config(db, q.legal).adjust_approval_value);
    const needApproval = b.qty_delta < 0 || value > limit || ctrl;
    if (!needApproval) return db.tx(() => applyAdjustment(q, batch, b.qty_delta, b.reason, q.user.id));
    return db.tx(() => {
      const code = nextCode(db, 'YC', 'ph_adjustment_requests');
      const id = db.run(`INSERT INTO ph_adjustment_requests(code, at, branch_id, batch_id, drug_id, qty_delta, value, reason, controlled, created_by) VALUES (?,?,?,?,?,?,?,?,?,?)`,
        code, nowIso(), batch.branch_id, batch.id, batch.drug_id, b.qty_delta, value, b.reason, ctrl ? 1 : 0, q.user.id).id;
      q.audit('adjust_request', 'ph_batch', batch.id, { code, qty_delta: b.qty_delta, value, reason: b.reason });
      return { id, code, status: 'pending' };
    });
  });
  function applyAdjustment(q, batch, delta, reason, userId, extra = {}) {   // gọi trong db.tx
    {
      const code = nextCode(db, 'DC', 'ph_adjustments');
      const id = db.run('INSERT INTO ph_adjustments(code, at, branch_id, batch_id, drug_id, qty_delta, reason, user_id) VALUES (?,?,?,?,?,?,?,?)',
        code, nowIso(), batch.branch_id, batch.id, batch.drug_id, delta, reason, userId).id;
      move(db, q.fail, { batch_id: batch.id, delta, type: 'adjust', doc_type: 'adjustment', doc_id: id, user_id: userId, note: reason });
      q.audit('adjust', 'ph_batch', batch.id, { code, qty_delta: delta, reason, ...extra });
      return { id, code, status: 'approved' };
    }
  }
  r.get('/api/ph/adjustments/requests', WH, (q) => {
    const branch = branchOf(q);
    return db.all(`SELECT x.*, d.name AS drug_name, d.unit, b.batch_no, b.expiry_date, u.full_name AS created_by_name FROM ph_adjustment_requests x
      JOIN drugs d ON d.id = x.drug_id JOIN ph_batches b ON b.id = x.batch_id LEFT JOIN users u ON u.id = x.created_by
      WHERE x.branch_id = ? ORDER BY x.id DESC LIMIT 200`, branch);
  });
  const loadReq = (q) => {
    const x = db.get('SELECT * FROM ph_adjustment_requests WHERE id = ?', Number(q.params.id));
    if (!x) q.fail(404, 'Không thấy yêu cầu điều chỉnh');
    branchOf(q, x.branch_id);
    if (x.status !== 'pending') q.fail(409, 'Yêu cầu đã được xử lý');
    if (x.created_by === q.user.id) q.fail(403, 'Người duyệt phải khác người lập yêu cầu');
    return x;
  };
  r.post('/api/ph/adjustments/requests/:id/approve', ['manager'], (q) => {
    const x = loadReq(q);
    if (x.controlled) needLicense(q);   // thuốc KSĐB: người lập (dược sĩ có giấy phép) + người duyệt (dược sĩ quản lý có giấy phép)
    const batch = db.get('SELECT * FROM ph_batches WHERE id = ?', x.batch_id);
    return db.tx(() => {
      const res = applyAdjustment(q, batch, x.qty_delta, x.reason, x.created_by, { request: x.code, approved_by: q.user.id });
      db.run("UPDATE ph_adjustment_requests SET status = 'approved', decided_by = ?, decided_at = ?, adjustment_id = ? WHERE id = ?", q.user.id, nowIso(), res.id, x.id);
      return res;
    });
  });
  r.post('/api/ph/adjustments/requests/:id/reject', ['manager'], (q) => {
    const x = loadReq(q);
    if (!String(q.body.note || '').trim()) q.fail(400, 'Phải có lý do từ chối');
    db.run("UPDATE ph_adjustment_requests SET status = 'rejected', decided_by = ?, decided_at = ?, decision_note = ? WHERE id = ?", q.user.id, nowIso(), q.body.note, x.id);
    q.audit('adjust_reject', 'ph_batch', x.batch_id, { code: x.code, note: q.body.note });
    return { ok: true };
  });

  // ---------- Khóa/mở khóa lô
  r.post('/api/ph/batches/:id/lock', WH, (q) => {
    const b = db.get('SELECT * FROM ph_batches WHERE id = ?', Number(q.params.id));
    if (!b) q.fail(404, 'Không thấy lô');
    branchOf(q, b.branch_id);
    if (!q.body.reason) q.fail(400, 'Phải có lý do khóa lô');
    db.run("UPDATE ph_batches SET status = 'locked', lock_reason = ? WHERE id = ?", q.body.reason, b.id);
    q.audit('lock', 'ph_batch', b.id, { reason: q.body.reason }); return { ok: true };
  });
  r.post('/api/ph/batches/:id/unlock', ['manager'], (q) => {
    const b = db.get('SELECT * FROM ph_batches WHERE id = ?', Number(q.params.id));
    if (!b) q.fail(404, 'Không thấy lô');
    branchOf(q, b.branch_id);
    if (!q.body.reason) q.fail(400, 'Phải có lý do mở khóa');
    db.run("UPDATE ph_batches SET status = 'ok', lock_reason = NULL WHERE id = ?", b.id);
    q.audit('unlock', 'ph_batch', b.id, { reason: q.body.reason }); return { ok: true };
  });

  // ---------- Chuyển kho giữa chi nhánh: xuất -> đang vận chuyển -> nhận
  r.post('/api/ph/transfers', WH, (q) => {
    const b = q.body, from = branchOf(q, b.from_branch_id ?? q.user.branch_id), to = Number(b.to_branch_id);
    if (!db.get('SELECT 1 AS x FROM branches WHERE id = ?', to)) q.fail(400, 'Chi nhánh nhận không tồn tại');
    if (to === from) q.fail(400, 'Chi nhánh gửi và nhận phải khác nhau');
    if (!U.canTransfer(db, from, to)) q.fail(403, 'Chỉ chuyển kho giữa chi nhánh cùng khu vực hoặc khu vực liên kết phần kho thuốc (không bắc cầu)');
    if (!Array.isArray(b.items) || !b.items.length) q.fail(400, 'Phiếu chuyển không có dòng nào');
    const t = today();
    const lines = b.items.map((it) => {
      const bt = db.get('SELECT b.*, d.unit, d.control_class FROM ph_batches b JOIN drugs d ON d.id = b.drug_id WHERE b.id = ? AND b.branch_id = ?', it.batch_id, from);
      if (!bt) q.fail(404, 'Lô không thuộc chi nhánh gửi');
      if (batchState(bt, t) !== 'ok') q.fail(409, `Lô ${bt.batch_no} bị khóa hoặc hết hạn, không chuyển được`);
      checkQty(q.fail, bt.unit, it.qty, `Lô ${bt.batch_no}: số lượng`);
      return { bt, qty: it.qty };
    });
    if (lines.some(l => isCtrl(l.bt.control_class))) needLicense(q);
    return db.tx(() => {
      const code = nextCode(db, 'CK', 'ph_transfers');
      const id = db.run('INSERT INTO ph_transfers(code, from_branch_id, to_branch_id, sent_by, sent_at, note) VALUES (?,?,?,?,?,?)', code, from, to, q.user.id, nowIso(), b.note ?? null).id;
      for (const { bt, qty } of lines) {
        db.run(`INSERT INTO ph_transfer_items(transfer_id, drug_id, batch_id, batch_no, expiry_date, mfg_date, unit_cost, qty) VALUES (?,?,?,?,?,?,?,?)`,
          id, bt.drug_id, bt.id, bt.batch_no, bt.expiry_date, bt.mfg_date, bt.unit_cost, qty);
        move(db, q.fail, { batch_id: bt.id, delta: -qty, type: 'transfer_out', doc_type: 'transfer', doc_id: id, user_id: q.user.id, note: `đến CN ${to}`, ctrl: { recipient_name: `Chuyển kho CN ${to}` } });
      }
      q.audit('create', 'ph_transfer', id, { code, from, to }); return { id, code };
    });
  });
  r.get('/api/ph/transfers', READ, (q) => {
    const br = branchOf(q);
    return db.all('SELECT * FROM ph_transfers WHERE from_branch_id = ? OR to_branch_id = ? ORDER BY id DESC LIMIT 200', br, br)
      .map(t => ({ ...t, items: db.all('SELECT i.*, d.name AS drug_name FROM ph_transfer_items i JOIN drugs d ON d.id = i.drug_id WHERE transfer_id = ?', t.id) }));
  });
  // Hàng đang vận chuyển (không tính vào tồn của cả hai kho)
  r.get('/api/ph/transfers/in-transit', READ, (q) => {
    const a = q.scope.sql('t.from_branch_id', 'pharmacy'), b = q.scope.sql('t.to_branch_id', 'pharmacy');
    return db.all(`SELECT t.code, t.from_branch_id, t.to_branch_id, i.drug_id, d.name AS drug_name, i.batch_no, i.qty
      FROM ph_transfers t JOIN ph_transfer_items i ON i.transfer_id = t.id JOIN drugs d ON d.id = i.drug_id WHERE t.status = 'in_transit' AND (${a.sql} OR ${b.sql})`, ...a.params, ...b.params);
  });  r.post('/api/ph/transfers/:id/receive', WH, (q) => {
    const t = db.get('SELECT * FROM ph_transfers WHERE id = ?', Number(q.params.id));
    if (!t) q.fail(404, 'Không thấy phiếu chuyển');
    if (t.status !== 'in_transit') q.fail(409, 'Phiếu không ở trạng thái đang vận chuyển');
    if (Number(q.user.branch_id || 1) !== t.to_branch_id) q.fail(403, 'Chỉ chi nhánh nhận được xác nhận');
    const items = db.all('SELECT * FROM ph_transfer_items WHERE transfer_id = ?', t.id);
    const rec = new Map((q.body.items || []).map(x => [Number(x.item_id), x.received_qty]));
    if (items.some(i => rec.has(i.id) && (!(rec.get(i.id) >= 0) || rec.get(i.id) > i.qty))) q.fail(400, 'Số nhận không hợp lệ (0..số gửi)');
    const ctrl = items.some(i => isCtrl(db.get('SELECT control_class FROM drugs WHERE id = ?', i.drug_id).control_class));
    if (ctrl) needLicense(q);
    return db.tx(() => {
      let diff = false;
      for (const i of items) {
        const got = rec.has(i.id) ? rec.get(i.id) : i.qty;
        db.run('UPDATE ph_transfer_items SET received_qty = ? WHERE id = ?', got, i.id);
        if (got < i.qty) diff = true;
        if (got > 0) {
          const bid = upsertBatch(db, q.fail, { drug_id: i.drug_id, branch_id: t.to_branch_id, batch_no: i.batch_no, mfg_date: i.mfg_date, expiry_date: i.expiry_date, qty: got, unit_cost: i.unit_cost });
          move(db, q.fail, { batch_id: bid, delta: got, type: 'transfer_in', doc_type: 'transfer', doc_id: t.id, user_id: q.user.id, ctrl: { recipient_name: `Nhận từ CN ${t.from_branch_id}` } });
        }
      }
      db.run('UPDATE ph_transfers SET status = ?, received_by = ?, received_at = ?, note = COALESCE(?, note) WHERE id = ?', diff ? 'discrepancy' : 'received', q.user.id, nowIso(), q.body.note ?? null, t.id);
      q.audit('receive', 'ph_transfer', t.id, { discrepancy: diff }); return { status: diff ? 'discrepancy' : 'received' };
    });
  });
  // Xử lý chênh lệch: hoàn về kho gửi hoặc ghi nhận hao hụt
  r.post('/api/ph/transfers/:id/resolve', ['manager'], (q) => {
    const t = db.get('SELECT * FROM ph_transfers WHERE id = ?', Number(q.params.id));
    if (!t) q.fail(404, 'Không thấy phiếu chuyển');
    if (t.status !== 'discrepancy') q.fail(409, 'Phiếu không có chênh lệch chờ xử lý');
    const action = q.body.action;
    if (!['return', 'writeoff'].includes(action) || !q.body.note) q.fail(400, 'Cần action (return|writeoff) và ghi chú');
    return db.tx(() => {
      if (action === 'return') for (const i of db.all('SELECT * FROM ph_transfer_items WHERE transfer_id = ? AND received_qty < qty', t.id)) {
        move(db, q.fail, { batch_id: i.batch_id, delta: r3(i.qty - i.received_qty), type: 'transfer_return', doc_type: 'transfer', doc_id: t.id, user_id: q.user.id, note: q.body.note });
      }
      db.run("UPDATE ph_transfers SET status = 'resolved', resolution = ? WHERE id = ?", `${action}: ${q.body.note}`, t.id);
      q.audit('resolve', 'ph_transfer', t.id, { action, note: q.body.note }); return { ok: true };
    });
  });

  // ---------- Kiểm kê
  r.post('/api/ph/stocktakes', WH, (q) => {
    const branch = branchOf(q), kind = q.body.kind || 'periodic';
    if (!['periodic', 'adhoc', 'blind'].includes(kind)) q.fail(400, 'Loại kiểm kê không hợp lệ');
    if (db.get("SELECT 1 AS x FROM ph_stocktakes WHERE branch_id = ? AND status = 'open'", branch)) q.fail(409, 'Chi nhánh đang có đợt kiểm kê chưa chốt');
    return db.tx(() => {
      const code = nextCode(db, 'KK', 'ph_stocktakes');
      const id = db.run('INSERT INTO ph_stocktakes(code, branch_id, kind, started_at, created_by, note) VALUES (?,?,?,?,?,?)', code, branch, kind, nowIso(), q.user.id, q.body.note ?? null).id;
      for (const b of db.all('SELECT * FROM ph_batches WHERE branch_id = ? AND qty_on_hand > 0', branch))   // chốt tồn hệ thống tại thời điểm bắt đầu
        db.run('INSERT INTO ph_stocktake_items(stocktake_id, batch_id, drug_id, system_qty) VALUES (?,?,?,?)', id, b.id, b.drug_id, b.qty_on_hand);
      q.audit('create', 'ph_stocktake', id, { code, kind }); return { id, code };
    });
  });
  const loadST = (q) => { const s = db.get('SELECT * FROM ph_stocktakes WHERE id = ?', Number(q.params.id)); if (!s) q.fail(404, 'Không thấy đợt kiểm kê'); branchOf(q, s.branch_id); return s; };
  r.get('/api/ph/stocktakes', READ, (q) => db.all('SELECT * FROM ph_stocktakes WHERE branch_id = ? ORDER BY id DESC LIMIT 100', branchOf(q)));
  r.get('/api/ph/stocktakes/:id', READ, (q) => {
    const s = loadST(q), blind = s.kind === 'blind' && s.status === 'open';
    const items = db.all(`SELECT i.*, b.batch_no, b.expiry_date, d.name AS drug_name, d.unit FROM ph_stocktake_items i JOIN ph_batches b ON b.id = i.batch_id JOIN drugs d ON d.id = i.drug_id
      WHERE stocktake_id = ?`, s.id).map(i => blind ? { ...i, system_qty: undefined, diff: undefined } : i);   // kiểm kê mù: ẩn tồn hệ thống
    return { ...s, items };
  });
  r.put('/api/ph/stocktakes/:id/count', WH, (q) => {
    const s = loadST(q);
    if (s.status !== 'open') q.fail(409, 'Đợt kiểm kê đã chốt');
    for (const x of q.body.items || []) {
      const it = db.get('SELECT * FROM ph_stocktake_items WHERE id = ? AND stocktake_id = ?', x.item_id, s.id);
      if (!it) q.fail(404, `Không thấy dòng kiểm kê ${x.item_id}`);
      if (!(x.counted_qty >= 0)) q.fail(400, 'Số thực tế không hợp lệ');
      db.run('UPDATE ph_stocktake_items SET counted_qty = ?, diff = ?, reason = COALESCE(?, reason) WHERE id = ?', x.counted_qty, r3(x.counted_qty - it.system_qty), x.reason ?? null, it.id);
    }
    return { ok: true };
  });
  // Duyệt: chênh lệch trên ngưỡng phải có giải trình; tạo điều chỉnh tăng/giảm theo lô
  r.post('/api/ph/stocktakes/:id/approve', ['manager'], (q) => {
    const s = loadST(q), cfg = U.config(db, q.legal);
    if (s.status !== 'open') q.fail(409, 'Đợt kiểm kê đã chốt');
    if (s.created_by === q.user.id) q.fail(403, 'Người duyệt kiểm kê phải khác người lập đợt kiểm kê');
    const items = db.all('SELECT i.*, d.control_class FROM ph_stocktake_items i JOIN drugs d ON d.id = i.drug_id WHERE stocktake_id = ?', s.id);
    if (items.some(i => i.counted_qty == null)) q.fail(400, 'Còn lô chưa nhập số thực tế');
    for (const i of items) {
      const pct = i.system_qty ? Math.abs(i.diff) / i.system_qty * 100 : (i.diff ? 100 : 0);
      if (i.diff && pct > cfg.stocktake_diff_pct && !String(i.reason || '').trim()) q.fail(400, `Lô #${i.batch_id}: chênh lệch ${i.diff} vượt ngưỡng ${cfg.stocktake_diff_pct}%, cần giải trình`);
    }
    if (items.some(i => i.diff && isCtrl(i.control_class))) needLicense(q);
    return db.tx(() => {
      let adjusted = 0;
      for (const i of items) if (i.diff) { move(db, q.fail, { batch_id: i.batch_id, delta: i.diff, type: 'stocktake', doc_type: 'stocktake', doc_id: s.id, user_id: q.user.id, note: i.reason }); adjusted++; }
      db.run("UPDATE ph_stocktakes SET status = 'approved', approved_by = ?, approved_at = ? WHERE id = ?", q.user.id, nowIso(), s.id);
      q.audit('approve', 'ph_stocktake', s.id, { adjusted }); return { adjusted };
    });
  });

  // ---------- Hủy thuốc (biên bản; duyệt mới trừ tồn)
  r.post('/api/ph/destructions', WH, (q) => {
    const b = q.body, branch = branchOf(q);
    if (!b.reason) q.fail(400, 'Phải có lý do hủy');
    if (!Array.isArray(b.items) || !b.items.length) q.fail(400, 'Phiếu hủy không có dòng nào');
    const council = [...new Set([].concat(b.council || []).map(x => String(x).trim()).filter(Boolean))];
    let value = 0, hasCtrl = 0;
    const lines = b.items.map((it) => {
      const bt = db.get('SELECT b.*, d.unit, d.control_class FROM ph_batches b JOIN drugs d ON d.id = b.drug_id WHERE b.id = ? AND b.branch_id = ?', it.batch_id, branch);
      if (!bt) q.fail(404, 'Lô không thuộc chi nhánh');
      checkQty(q.fail, bt.unit, it.qty, `Lô ${bt.batch_no}: số lượng hủy`);
      if (it.qty > bt.qty_on_hand) q.fail(400, `Lô ${bt.batch_no}: hủy quá số tồn (${bt.qty_on_hand})`);
      if (isCtrl(bt.control_class)) hasCtrl = 1;
      const v = Math.round(it.qty * bt.unit_cost); value += v; return { bt, qty: it.qty, v };
    });
    if (hasCtrl) {
      needLicense(q);
      if (council.length < 2 || !String(b.witness || '').trim()) q.fail(400, 'Hủy thuốc kiểm soát đặc biệt: biên bản cần tối thiểu hai thành viên hội đồng và người chứng kiến');
    }
    return db.tx(() => {
      const code = nextCode(db, 'PH', 'ph_destructions');
      const id = db.run(`INSERT INTO ph_destructions(code, branch_id, reason, method, council, witness, total_value, has_controlled, created_by, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)`,
        code, branch, b.reason, b.method ?? null, JSON.stringify(council), b.witness ?? null, value, hasCtrl, q.user.id, nowIso()).id;
      for (const l of lines) db.run('INSERT INTO ph_destruction_items(destruction_id, batch_id, drug_id, qty, value) VALUES (?,?,?,?,?)', id, l.bt.id, l.bt.drug_id, l.qty, l.v);
      q.audit('create', 'ph_destruction', id, { code, value }); return { id, code, total_value: value };
    });
  });
  r.post('/api/ph/destructions/:id/approve', ['manager'], (q) => {
    const d = db.get('SELECT * FROM ph_destructions WHERE id = ?', Number(q.params.id));
    if (!d) q.fail(404, 'Không thấy phiếu hủy');
    branchOf(q, d.branch_id);
    if (d.status !== 'pending') q.fail(409, 'Phiếu hủy đã duyệt');
    if (d.created_by === q.user.id) q.fail(403, 'Người duyệt phiếu hủy phải khác người lập phiếu');   // thuốc KSĐB: lập + duyệt = 2 người, cộng hội đồng ≥ 2 và người chứng kiến
    if (d.has_controlled) needLicense(q);
    return db.tx(() => {
      for (const i of db.all('SELECT * FROM ph_destruction_items WHERE destruction_id = ?', d.id))
        move(db, q.fail, { batch_id: i.batch_id, delta: -i.qty, type: 'destroy', doc_type: 'destruction', doc_id: d.id, user_id: q.user.id, note: d.reason,
          ctrl: { recipient_name: `Hội đồng hủy: ${JSON.parse(d.council).join(', ')}`, recipient_doc: d.witness } });
      db.run("UPDATE ph_destructions SET status = 'approved', approved_by = ?, approved_at = ? WHERE id = ?", q.user.id, nowIso(), d.id);
      q.audit('approve', 'ph_destruction', d.id, { value: d.total_value }); return { ok: true };
    });
  });
  r.get('/api/ph/destructions', READ, (q) => db.all('SELECT * FROM ph_destructions WHERE branch_id = ? ORDER BY id DESC LIMIT 200', branchOf(q)));
  r.get('/api/ph/reports/destructions', READ, (q) => { const sc = q.scope.sql('branch_id', 'reports'); return db.all(`SELECT reason, COUNT(*) AS n, SUM(total_value) AS value FROM ph_destructions WHERE status = 'approved' AND ${sc.sql}
    AND substr(created_at,1,10) >= COALESCE(?, '0000') AND substr(created_at,1,10) <= COALESCE(?, '9999') GROUP BY reason`, ...sc.params, q.query.from ?? null, q.query.to ?? null); });

  // ---------- Sổ thuốc kiểm soát đặc biệt
  const CT = ['perm:pharmacy.controlled'];
  r.get('/api/ph/controlled/ledger', CT, (q) => {
    const branch = branchOf(q), { drug_id, from, to } = q.query;
    q.audit('read', 'ph_controlled_log', drug_id ?? 'all');
    return db.all(`SELECT l.*, d.name AS drug_name, d.control_class FROM ph_controlled_log l JOIN drugs d ON d.id = l.drug_id
      WHERE l.branch_id = ? AND (? IS NULL OR l.drug_id = ?) AND substr(l.at,1,10) >= COALESCE(?, '0000') AND substr(l.at,1,10) <= COALESCE(?, '9999') ORDER BY l.id`,
    branch, drug_id ?? null, drug_id ?? null, from ?? null, to ?? null);
  });
  // Báo cáo kỳ: tồn đầu, nhập, xuất, tồn cuối từng thuốc. Biểu mẫu chính thức theo TT 20/2017/TT-BYT (và văn bản sửa đổi) cần đối chiếu bản hiện hành.
  r.get('/api/ph/controlled/report', CT, (q) => {
    const branch = branchOf(q), { from, to } = q.query;
    if (!isDate(from) || !isDate(to)) q.fail(400, 'Cần from, to (YYYY-MM-DD)');
    q.audit('read', 'ph_controlled_report', `${from}..${to}`);
    const drugs = db.all("SELECT DISTINCT d.id, d.name, d.control_class, d.unit FROM drugs d JOIN ph_controlled_log l ON l.drug_id = d.id WHERE l.branch_id = ? ORDER BY d.name", branch);
    const rows = drugs.map(d => {
      const open = db.get('SELECT balance FROM ph_controlled_log WHERE branch_id = ? AND drug_id = ? AND substr(at,1,10) < ? ORDER BY id DESC LIMIT 1', branch, d.id, from)?.balance ?? 0;
      const s = db.get(`SELECT COALESCE(SUM(qty_in),0) AS qin, COALESCE(SUM(qty_out),0) AS qout FROM ph_controlled_log WHERE branch_id = ? AND drug_id = ? AND substr(at,1,10) >= ? AND substr(at,1,10) <= ?`, branch, d.id, from, to);
      const close = db.get('SELECT balance FROM ph_controlled_log WHERE branch_id = ? AND drug_id = ? AND substr(at,1,10) <= ? ORDER BY id DESC LIMIT 1', branch, d.id, to)?.balance ?? 0;
      return { drug_id: d.id, name: d.name, control_class: d.control_class, unit: d.unit, opening: open, qty_in: s.qin, qty_out: s.qout, closing: close };
    });
    return { branch_id: branch, from, to, rows, retention_years: q.legal.records_retention_years?.narcotic_psychotropic_rx ?? 2,
      note: 'Biểu mẫu báo cáo theo Thông tư 20/2017/TT-BYT và văn bản sửa đổi; cần đối chiếu mẫu hiện hành trước khi nộp.' };
  });
  // Kiểm kê cuối ngày: đối chiếu số thực tế với sổ
  r.post('/api/ph/controlled/daily-check', CT, (q) => {
    needLicense(q);
    const branch = branchOf(q), counts = q.body.counts;
    if (!Array.isArray(counts) || !counts.length) q.fail(400, 'Thiếu số liệu kiểm kê');
    return db.tx(() => {
      const out = counts.map(c => {
        const d = db.get('SELECT * FROM drugs WHERE id = ?', c.drug_id);
        if (!d || !isCtrl(d.control_class)) q.fail(400, 'Không phải thuốc kiểm soát đặc biệt');
        if (!(c.counted >= 0)) q.fail(400, 'Số thực tế không hợp lệ');
        const book = db.get('SELECT COALESCE(SUM(qty_on_hand),0) AS s FROM ph_batches WHERE drug_id = ? AND branch_id = ?', d.id, branch).s;
        const diff = r3(c.counted - book);
        db.run('INSERT INTO ph_controlled_checks(at, check_date, branch_id, drug_id, book_balance, counted, diff, user_id, note) VALUES (?,?,?,?,?,?,?,?,?)',
          nowIso(), today(), branch, d.id, book, c.counted, diff, q.user.id, c.note ?? null);
        return { drug_id: d.id, name: d.name, book_balance: book, counted: c.counted, diff, ok: diff === 0 };
      });
      q.audit('daily_check', 'ph_controlled_checks', branch, { mismatches: out.filter(x => !x.ok).length }); return out;
    });
  });

  // ---------- Cảnh báo
  // Cảnh báo tồn thấp tính trực tiếp từ tồn khả dụng mỗi lần gọi: xuất hiện ngay khi tồn xuống dưới mức tối thiểu và tự tắt khi tồn phục hồi (KT-12).
  const lowStock = (branch) => {
    return db.all('SELECT l.*, d.name, d.unit FROM ph_stock_levels l JOIN drugs d ON d.id = l.drug_id WHERE l.branch_id = ? AND l.min_qty > 0 AND d.active = 1', branch)
      .map(l => {
        const avail = r3(sellable(l.drug_id, branch) - reservedQty(l.drug_id, branch));
        const out30 = db.get(`SELECT COALESCE(-SUM(qty_change),0) AS s FROM ph_stock_ledger WHERE branch_id = ? AND drug_id = ? AND type IN ('dispense','sale','consume') AND substr(at,1,10) >= ?`, branch, l.drug_id, U.addDays(today(), -30)).s;
        const daily = out30 / 30;
        const suggested = Math.max(0, Math.ceil(Math.max(l.reorder_qty, daily * 30) - avail));
        return { drug_id: l.drug_id, name: l.name, unit: l.unit, available: avail, min_qty: l.min_qty, reorder_qty: l.reorder_qty, avg_daily_30d: r3(daily), suggested_order: suggested,
          formula: `đề xuất = max(mức đặt lại ${l.reorder_qty}, TB 30 ngày ${r3(daily)} × 30) − tồn khả dụng ${avail}` };
      }).filter(x => x.available < x.min_qty);
  };
  U.sharedFor(db).lowStock = lowStock;
  r.get('/api/ph/alerts', READ, (q) => {
    if (has(q, 'pharmacist', 'manager')) U.sharedFor(db).syncNorms?.(q);
    const branch = branchOf(q), cfg = U.config(db, q.legal), t = today();
    const low = lowStock(branch);
    const near = [], expired = [], byGroup = cfg.near_expiry_by_group || {};
    for (const b of db.all(`SELECT b.*, d.name AS drug_name, e.group_name FROM ph_batches b JOIN drugs d ON d.id = b.drug_id LEFT JOIN ph_drug_ext e ON e.drug_id = b.drug_id
      WHERE b.branch_id = ? AND b.qty_on_hand > 0 ORDER BY b.expiry_date`, branch)) {
      const days = U.daysBetween(t, b.expiry_date), value = Math.round(b.qty_on_hand * b.unit_cost);
      const tiers = [...(byGroup[b.group_name] || cfg.near_expiry_days)].sort((a, c) => a - c);   // mốc theo nhóm thuốc, mặc định mốc chung
      if (days < 0) expired.push({ batch_id: b.id, drug_id: b.drug_id, drug_name: b.drug_name, batch_no: b.batch_no, expiry_date: b.expiry_date, qty: b.qty_on_hand, value, state: 'Hết hạn - khóa' });
      else { const tier = tiers.find(x => days <= x); if (tier !== undefined) near.push({ batch_id: b.id, drug_id: b.drug_id, drug_name: b.drug_name, group: b.group_name ?? null, batch_no: b.batch_no, expiry_date: b.expiry_date, days_left: days, tier, qty: b.qty_on_hand, value, advice: days <= 30 ? 'Ưu tiên xuất / trả NCC / hủy' : 'Ưu tiên xuất, cân nhắc giảm giá' }); }
    }
    const tiers = [...cfg.near_expiry_days].sort((a, b) => a - b);
    near.sort((a, b) => a.expiry_date.localeCompare(b.expiry_date) || b.value - a.value);
    const licenses = db.all('SELECT id, name, license_expiry FROM ph_suppliers WHERE active = 1 AND license_expiry IS NOT NULL AND license_expiry <= ?', U.addDays(t, cfg.supplier_license_warn_days));
    const poLate = db.all("SELECT id, code, expected_at FROM ph_po WHERE status IN ('sent','partial') AND expected_at IS NOT NULL AND expected_at < ?", t);
    const contracts = db.all('SELECT c.id, c.contract_no, c.end_date, p.name AS partner FROM ph_contracts c JOIN ph_partners p ON p.id = c.partner_id WHERE c.terminated = 0 AND c.end_date >= ? AND c.end_date <= ?',
      t, U.addDays(t, Math.max(...cfg.contract_warn_days))).map(c => ({ ...c, days_left: U.daysBetween(t, c.end_date) }));
    return { low_stock: low, near_expiry: near, expired, supplier_license: licenses, po_overdue: poLate, contracts_expiring: contracts, near_expiry_days: tiers };
  });

  // Gửi thông báo tổng hợp tới người phụ trách kho (dược sĩ + quản lý của chi nhánh). Mỗi người/loại/ngày chỉ một thông báo.
  r.post('/api/ph/alerts/notify', WH, (q) => {
    const branch = branchOf(q), t = today();
    const cfg = U.config(db, q.legal), byGroup = cfg.near_expiry_by_group || {};
    const low = lowStock(branch);
    let near = 0, expired = 0;
    for (const b of db.all(`SELECT b.expiry_date, e.group_name FROM ph_batches b LEFT JOIN ph_drug_ext e ON e.drug_id = b.drug_id WHERE b.branch_id = ? AND b.qty_on_hand > 0`, branch)) {
      const days = U.daysBetween(t, b.expiry_date), tiers = byGroup[b.group_name] || cfg.near_expiry_days;
      if (days < 0) expired++; else if (days <= Math.max(...tiers)) near++;
    }
    const items = [[low.length, 'low_stock', `${low.length} thuốc dưới mức tồn tối thiểu`], [near, 'near_expiry', `${near} lô cận date`], [expired, 'expired', `${expired} lô đã hết hạn (đã khóa, chờ xử lý)`]].filter(x => x[0] > 0);
    let sent = 0;
    for (const u of U.stewards(db, branch)) for (const [, kind, msg] of items)
      sent += db.run('INSERT OR IGNORE INTO ph_notifications(at, branch_id, user_id, kind, message, ref) VALUES (?,?,?,?,?,?)', nowIso(), branch, u.id, kind, msg, t).changes;
    q.audit('notify', 'ph_alerts', branch, { sent });
    return { sent, summary: items.map(x => x[2]) };
  });
  r.get('/api/ph/notifications', WH, (q) => db.all('SELECT * FROM ph_notifications WHERE user_id = ? ORDER BY id DESC LIMIT 100', q.user.id));
  r.post('/api/ph/notifications/read', WH, (q) => { db.run('UPDATE ph_notifications SET read = 1 WHERE user_id = ?', q.user.id); return { ok: true }; });
}

module.exports = { routes, move, upsertBatch, batchState };
