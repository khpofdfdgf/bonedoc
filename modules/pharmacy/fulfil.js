// Đơn thuốc giao tận nơi (soạn, đóng gói, niêm phong, tạo dòng deliveries) và hàng hoàn về kho đúng lô.
// Dữ liệu yêu cầu giao do module khám bệnh cung cấp qua ctx.services.rxDelivery (listPending / get). Vòng đời giao hàng do module delivery quản lý.
const crypto = require('node:crypto');
const U = require('./util');
const { move, batchState } = require('./stock');
const { today, nowIso, r3, isCtrl, nextCode, branchOf, daysBetween, legalKey } = U;

const isCold = (s) => /lạnh|2\s*[-–~]\s*8\s*°?c|cold|refriger/i.test(String(s || ''));
const PHONE = /^\+?\d[\d\s.\-]{7,14}$/;

function routes(r, ctx) {
  const { db } = ctx;
  const PH = ['pharmacist'], RD = ['pharmacist', 'manager'];
  const svc = () => ctx.services.rxDelivery;
  const reqOf = async (id) => (await svc()?.get?.(id)) || null;

  // Một yêu cầu giao + đơn thuốc tương ứng, kèm cảnh báo cho dược sĩ.
  // Đơn đã ký: bác sĩ kê còn giấy phép hợp lệ và (nếu có bệnh án điện tử của lượt khám) bệnh án đã ký số.
  function signedState(rx) {
    let enc = null; try { enc = db.get("SELECT status FROM clinical_encounters WHERE visit_id = ?", rx.visit_id); } catch { /* chưa có module khám bệnh */ }
    if (enc) return enc.status === 'signed';
    return ctx.checkLicense(rx.doctor_id).ok;
  }
  function view(q, rx, req, branch) {
    const blocked = U.blockedControl(q.legal);
    const items = db.all(`SELECT pi.id, pi.drug_id, d.name AS drug_name, d.unit, d.control_class, pi.quantity, pi.dispensed_qty, e.storage FROM prescription_items pi JOIN drugs d ON d.id = pi.drug_id
      LEFT JOIN ph_drug_ext e ON e.drug_id = d.id WHERE pi.prescription_id = ?`, rx.id).map(i => {
      const need = r3(i.quantity - i.dispensed_qty);
      const have = db.get(`SELECT COALESCE(SUM(qty_on_hand),0) AS s FROM ph_batches WHERE drug_id = ? AND branch_id = ? AND status = 'ok' AND expiry_date >= ?`, i.drug_id, branch, today()).s;
      return { id: i.id, drug_name: i.drug_name, unit: i.unit, quantity: i.quantity, remaining: need, in_stock: r3(have), controlled: blocked.has(i.control_class), cold: isCold(i.storage) };
    });
    const age = daysBetween(String(rx.issued_at).slice(0, 10), today()), validDays = Number(legalKey(q.legal, 'prescription.valid_days'));
    return { prescription_id: rx.id, code: rx.code, status: rx.status, patient_id: rx.patient_id, patient_name: rx.patient_name, issued_at: rx.issued_at, doctor_name: rx.doctor_name,
      request: req ? { address: req.address ?? null, phone: req.phone ?? null, recipient_name: req.recipient_name ?? null, note: req.note ?? null } : null, items,
      signed: signedState(rx), has_controlled: items.some(i => i.controlled), has_cold: items.some(i => i.cold), short: items.some(i => i.remaining > 0 && i.in_stock < i.remaining), expired: age > validDays };
  }
  const rxRow = (id) => db.get(`SELECT p.*, pt.full_name AS patient_name, u.full_name AS doctor_name, v.branch_id FROM prescriptions p JOIN visits v ON v.id = p.visit_id
    JOIN patients pt ON pt.id = p.patient_id JOIN users u ON u.id = p.doctor_id WHERE p.id = ?`, id);

  r.get('/api/ph/rx-delivery/pending', RD, async (q) => {
    const branch = branchOf(q), s = svc();
    q.audit('read', 'ph_rx_delivery', branch);
    if (!s?.listPending) return { available: false, items: [], packs: [] };
    const list = (await s.listPending()) || [];
    const items = [];
    for (const x of list) {
      const id = Number(x.prescription_id ?? x.id), rx = rxRow(id);
      if (!rx || Number(rx.branch_id) !== Number(branch)) continue;
      if (!['issued', 'partially_dispensed'].includes(rx.status)) continue;
      if (db.get("SELECT 1 AS x FROM ph_rx_packs WHERE prescription_id = ? AND status = 'packed'", id)) continue;
      items.push(view(q, rx, x, branch));
    }
    const packs = db.all(`SELECT k.*, d.status AS delivery_status, d.cod_amount, d.requires_cold, d.delivered_at, p.code AS rx_code, pt.full_name AS patient_name FROM ph_rx_packs k
      JOIN deliveries d ON d.id = k.delivery_id JOIN prescriptions p ON p.id = k.prescription_id JOIN patients pt ON pt.id = p.patient_id WHERE k.branch_id = ? ORDER BY k.id DESC LIMIT 100`, branch);
    return { available: true, items, packs };
  });

  // Đóng gói: phát thuốc theo FEFO (trừ kho), tạo mã niêm phong và dòng deliveries status 'packed' trong cùng một giao dịch.
  r.post('/api/ph/rx-delivery/:id/pack', PH, async (q) => {
    const id = Number(q.params.id), b = q.body, branch = branchOf(q);
    const courierNote = String(b.courier_note ?? '').trim();   // ghi chú tới người giao: ngắn, không ghi bệnh hay tên thuốc
    if (courierNote.length > 200) q.fail(400, 'Ghi chú cho người giao tối đa 200 ký tự', { field: 'courier_note' });
    const req = await reqOf(id);
    if (!req) q.fail(404, 'Đơn thuốc này chưa có yêu cầu giao tận nơi');
    const rx = rxRow(id);
    if (!rx) q.fail(404, 'Không thấy đơn thuốc');
    if (Number(rx.branch_id) !== Number(branch)) q.fail(403, 'Đơn thuốc thuộc chi nhánh khác');
    if (!['issued', 'partially_dispensed'].includes(rx.status)) q.fail(409, 'Đơn thuốc không còn ở trạng thái chờ phát');
    if (db.get("SELECT 1 AS x FROM ph_rx_packs WHERE prescription_id = ? AND status = 'packed'", id)) q.fail(409, 'Đơn này đã đóng gói');
    const v = view(q, rx, req, branch);
    if (v.has_controlled) q.fail(409, 'Đơn có thuốc kiểm soát đặc biệt (gây nghiện, hướng thần, tiền chất): không đóng gói giao tận nơi', { code: 'controlled' });
    if (!v.signed) q.fail(409, 'Đơn thuốc chưa được bác sĩ ký, không đóng gói giao tận nơi', { code: 'unsigned' });
    if (v.expired) q.fail(409, 'Đơn thuốc đã quá hạn, không đóng gói');
    if (v.short) q.fail(409, 'Thiếu tồn bán được cho đơn này, không đóng gói giao thiếu', { code: 'stock' });
    if (!v.items.some(i => i.remaining > 0)) q.fail(409, 'Đơn không có dòng nào cần phát');
    const pt = db.get('SELECT full_name, phone, address FROM patients WHERE id = ?', rx.patient_id);
    const name = String(b.recipient_name || req.recipient_name || pt.full_name || '').trim(), phone = String(b.recipient_phone || req.phone || pt.phone || '').trim(), address = String(b.address || req.address || pt.address || '').trim();
    if (!name || !address) q.fail(400, 'Thiếu tên người nhận hoặc địa chỉ giao');
    if (!PHONE.test(phone)) q.fail(400, 'Số điện thoại người nhận không hợp lệ');
    const cod = b.cod_amount === undefined ? 0 : b.cod_amount;
    if (!(Number.isInteger(cod) && cod >= 0)) q.fail(400, 'Tiền thu hộ phải là số nguyên >= 0');
    const dispenseRx = U.sharedFor(db).dispenseRx;
    const q2 = Object.create(q); q2.body = { prescription_id: id };
    const seal = crypto.randomBytes(4).toString('hex').toUpperCase();
    const out = dispenseRx(q2, (disp) => {
      if (disp.shortages.length) q.fail(409, 'Thiếu tồn khi phát, hủy đóng gói', { code: 'stock' });
      const code = nextCode(db, 'GT', 'ph_rx_packs');
      const did = db.run(`INSERT INTO deliveries(code, branch_id, source_type, source_id, patient_id, recipient_name, recipient_phone, address, note, courier_note, cod_amount, status, requires_cold, seal_code, created_by, updated_at)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, 'GHT-' + code, branch, 'prescription', id, rx.patient_id, name, phone, address, b.note ?? req.note ?? null, courierNote || null, cod, 'packed', +v.has_cold, seal, q.user.id, nowIso()).id;
      db.run('INSERT INTO ph_rx_packs(code, prescription_id, dispense_id, delivery_id, branch_id, seal_code, packed_by, packed_at) VALUES (?,?,?,?,?,?,?,?)', code, id, disp.id, did, branch, seal, q.user.id, nowIso());
      disp.pack = { code, delivery_id: did };
    });
    q.audit('pack', 'ph_rx_delivery', id, { pack: out.pack.code, delivery_id: out.pack.delivery_id, seal, cod, cold: v.has_cold });
    return { pack_code: out.pack.code, delivery_id: out.pack.delivery_id, seal_code: seal, dispense_code: out.code, requires_cold: v.has_cold, cod_amount: cod };
  });

  // ---------- Hàng hoàn về kho
  const linesOf = (d) => {
    if (d.source_type === 'prescription') {
      const k = db.get('SELECT * FROM ph_rx_packs WHERE delivery_id = ?', d.id);
      if (!k) return [];
      return db.all('SELECT i.drug_id, i.batch_id, i.qty, i.rx_item_id FROM ph_dispense_items i WHERE dispense_id = ?', k.dispense_id);
    }
    return db.all('SELECT drug_id, batch_id, qty, NULL AS rx_item_id FROM ph_b2b_alloc WHERE order_id = ?', d.source_id);
  };
  function returnDelivery(q, deliveryId, opts = {}) {
    const d = db.get('SELECT * FROM deliveries WHERE id = ?', Number(deliveryId));
    if (!d) q.fail(404, 'Không thấy đơn giao');
    if (!['prescription', 'partner_order'].includes(d.source_type)) q.fail(409, 'Đơn giao này không thuộc kho thuốc');
    if (d.status !== 'returned') q.fail(409, 'Đơn giao chưa ở trạng thái hoàn về');
    branchOf(q, d.branch_id);
    if (db.get('SELECT 1 AS x FROM ph_delivery_returns WHERE delivery_id = ?', d.id)) q.fail(409, 'Đã nhận hàng hoàn của đơn giao này');
    const lines = linesOf(d);
    if (!lines.length) q.fail(409, 'Không tìm thấy lô đã xuất cho đơn giao này');
    const cond = new Map((opts.items || []).map(x => [Number(x.batch_id), x.condition]));
    for (const [, c] of cond) if (!['intact', 'opened', 'damaged'].includes(c)) q.fail(400, 'Tình trạng hàng hoàn: intact | opened | damaged');
    return db.tx(() => {
      const rid = db.run('INSERT INTO ph_delivery_returns(delivery_id, source_type, source_id, branch_id, at, received_by, note) VALUES (?,?,?,?,?,?,?)', d.id, d.source_type, d.source_id, d.branch_id, nowIso(), q.user.id, opts.note ?? null).id;
      let restocked = 0, pending = 0;
      for (const l of lines) {
        const bt = db.get('SELECT * FROM ph_batches WHERE id = ?', l.batch_id), c = cond.get(l.batch_id) ?? 'intact';
        // Chỉ nhập lại đúng lô gốc khi còn nguyên bao bì, lô không khóa/hết hạn và (hàng lạnh) chuỗi lạnh được xác nhận; ngược lại chờ hủy, không cộng tồn.
        const restock = c === 'intact' && batchState(bt) === 'ok' && (!d.requires_cold || opts.cold_ok === true);
        db.run('INSERT INTO ph_delivery_return_items(return_id, drug_id, batch_id, qty, disposition, condition) VALUES (?,?,?,?,?,?)', rid, l.drug_id, l.batch_id, l.qty, restock ? 'restock' : 'pending_destroy', c);
        if (restock) { move(db, q.fail, { batch_id: l.batch_id, delta: l.qty, type: 'delivery_return', doc_type: 'delivery_return', doc_id: rid, user_id: q.user.id, note: `hàng hoàn ${d.code}` }); restocked++; } else pending++;
        if (l.rx_item_id) db.run('UPDATE prescription_items SET dispensed_qty = MAX(0, dispensed_qty - ?) WHERE id = ?', l.qty, l.rx_item_id);
      }
      if (d.source_type === 'prescription') {
        const k = db.get('SELECT * FROM ph_rx_packs WHERE delivery_id = ?', d.id);
        db.run("UPDATE ph_rx_packs SET status = 'returned' WHERE id = ?", k.id);
        const any = db.get('SELECT COUNT(*) AS n FROM prescription_items WHERE prescription_id = ? AND dispensed_qty > 0', k.prescription_id).n;
        db.run("UPDATE prescriptions SET status = ? WHERE id = ? AND status IN ('dispensed','partially_dispensed')", any ? 'partially_dispensed' : 'issued', k.prescription_id);
      } else {
        db.run("UPDATE ph_b2b_orders SET status = 'returned', returned_at = ?, invoice_status = CASE invoice_status WHEN 'issued' THEN 'adjust_needed' ELSE 'none' END WHERE id = ?", nowIso(), d.source_id);
      }
      q.audit('delivery_return', 'ph_delivery_return', rid, { delivery: d.code, source: d.source_type, restocked, pending_destroy: pending });
      return { id: rid, restocked, pending_destroy: pending };
    });
  }
  // GT-23 (Đợt 9): nhóm kiểm soát của thuốc trong đơn giao từ bán lẻ (ph_sales). Trả mảng (rỗng = biết là không có thuốc kiểm soát)
  // hoặc undefined (không biết: giao thuốc chặn an toàn). Đơn kê và đơn đối tác do mô-đun giao thuốc tự đọc.
  function deliveryControlClasses(q, d) {
    if (d?.source_type !== 'retail' || !d.source_id) return undefined;
    const rows = db.all('SELECT DISTINCT dr.control_class AS c FROM ph_sale_items i JOIN drugs dr ON dr.id = i.drug_id WHERE i.sale_id = ?', Number(d.source_id));
    return rows.length ? rows.map((x) => x.c) : undefined;
  }
  ctx.services.pharmacy = { returnDelivery, deliveryControlClasses };

  r.get('/api/ph/delivery-returns/pending', RD, (q) => {
    const sc = q.scope.sql('d.branch_id', 'pharmacy');
    q.audit('read', 'ph_delivery_returns', 'pending');
    return db.all(`SELECT d.id, d.code, d.source_type, d.source_id, d.branch_id, d.recipient_name, d.requires_cold, d.updated_at FROM deliveries d
      WHERE d.status = 'returned' AND d.source_type IN ('prescription','partner_order') AND ${sc.sql} AND NOT EXISTS (SELECT 1 FROM ph_delivery_returns x WHERE x.delivery_id = d.id) ORDER BY d.id`, ...sc.params)
      .map(d => ({ ...d, lines: linesOf(d).map(l => ({ ...l, drug_name: db.get('SELECT name FROM drugs WHERE id = ?', l.drug_id).name, ...db.get('SELECT batch_no, expiry_date, status FROM ph_batches WHERE id = ?', l.batch_id) })) }));
  });
  r.post('/api/ph/delivery-returns/:id/receive', PH, (q) => returnDelivery(q, Number(q.params.id), { items: q.body.items, cold_ok: q.body.cold_ok === true, note: q.body.note }));
  r.get('/api/ph/delivery-returns', RD, (q) => {
    const sc = q.scope.sql('x.branch_id', 'pharmacy');
    return db.all(`SELECT x.*, d.code AS delivery_code, u.full_name AS received_by_name FROM ph_delivery_returns x JOIN deliveries d ON d.id = x.delivery_id LEFT JOIN users u ON u.id = x.received_by
      WHERE ${sc.sql} ORDER BY x.id DESC LIMIT 200`, ...sc.params).map(x => ({ ...x, items: db.all('SELECT i.*, d.name AS drug_name, b.batch_no FROM ph_delivery_return_items i JOIN drugs d ON d.id = i.drug_id JOIN ph_batches b ON b.id = i.batch_id WHERE return_id = ?', x.id) }));
  });
  r.post('/api/ph/delivery-returns/items/:id/destroy', ['manager'], (q) => {
    const it = db.get("SELECT i.*, x.branch_id FROM ph_delivery_return_items i JOIN ph_delivery_returns x ON x.id = i.return_id WHERE i.id = ? AND i.disposition = 'pending_destroy'", Number(q.params.id));
    if (!it) q.fail(404, 'Không thấy dòng chờ hủy');
    branchOf(q, it.branch_id);
    if (it.destroyed) q.fail(409, 'Dòng này đã hủy');
    db.run('UPDATE ph_delivery_return_items SET destroyed = 1 WHERE id = ?', it.id);
    q.audit('destroy', 'ph_delivery_return_item', it.id, { qty: it.qty, note: q.body.note ?? null }); return { ok: true };
  });
}

module.exports = { routes };
