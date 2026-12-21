// Phát thuốc theo đơn: FEFO, không xuất lô hết hạn/khóa, phát một phần, thuốc kiểm soát đặc biệt cần 2 người xác nhận.
const U = require('./util');
const { today, nowIso, r3, isCtrl, checkQty, nextCode, branchOf, needLicense, legalKey, daysBetween } = U;
const { move, batchState } = require('./stock');

function routes(r, ctx) {
  const { db } = ctx;
  const PH = ['pharmacist'];

  const sellableBatches = (drug_id, branch) => db.all(`SELECT * FROM ph_batches WHERE drug_id = ? AND branch_id = ? AND status = 'ok' AND expiry_date >= ? AND qty_on_hand > 0
    ORDER BY expiry_date, id`, drug_id, branch, today());

  // Hàng đợi đơn thuốc chờ phát (đơn đã kê, chưa phát đủ) kèm tồn bán được
  r.get('/api/ph/dispense/queue', PH.concat('manager'), (q) => {
    const branch = branchOf(q);
    q.audit('read', 'ph_dispense_queue', branch);
    const rxs = db.all(`SELECT p.*, pt.full_name AS patient_name, u.full_name AS doctor_name FROM prescriptions p JOIN visits v ON v.id = p.visit_id
      JOIN patients pt ON pt.id = p.patient_id JOIN users u ON u.id = p.doctor_id
      WHERE p.status IN ('issued','partially_dispensed') AND v.branch_id = ?
      AND EXISTS (SELECT 1 FROM prescription_items x WHERE x.prescription_id = p.id) ORDER BY p.issued_at, p.id LIMIT 200`, branch);
    return rxs.map(p => ({ ...p, items: db.all(`SELECT pi.*, d.name AS drug_name, d.control_class, d.unit AS drug_unit, pi.quantity - pi.dispensed_qty AS remaining
      FROM prescription_items pi JOIN drugs d ON d.id = pi.drug_id WHERE prescription_id = ?`, p.id)
      .map(i => ({ ...i, in_stock: r3(sellableBatches(i.drug_id, branch).reduce((s, b) => s + b.qty_on_hand, 0)) })) }));
  });

  // inTx(kết quả): gọi trong cùng giao dịch sau khi trừ kho (đóng gói đơn giao tận nơi cần phát thuốc và tạo đơn giao nguyên tử).
  const dispenseRx = (q, inTx) => {
    const b = q.body, branch = branchOf(q), db_ = db;
    if (U.isWholesale(db, branch)) q.fail(409, 'Kho bán buôn không dùng để phát thuốc cho bệnh nhân (tách tồn bán lẻ/cấp phát khỏi bán buôn)');
    U.sharedFor(db).applyDuePrices?.();   // giá hiệu lực đến ngày thì áp trước khi tính tiền (KT-04)
    const rx = db_.get('SELECT * FROM prescriptions WHERE id = ?', b.prescription_id);
    if (!rx) q.fail(404, 'Không thấy đơn thuốc');
    if (!['issued', 'partially_dispensed'].includes(rx.status)) q.fail(409, rx.status === 'cancelled' ? 'Đơn thuốc đã hủy' : 'Đơn thuốc đã phát đủ');
    // T-13: đơn phải của chi nhánh kho này và còn hạn
    const visit = db_.get('SELECT branch_id FROM visits WHERE id = ?', rx.visit_id);
    if (!visit || Number(visit.branch_id) !== Number(branch)) q.fail(403, 'Đơn thuốc thuộc chi nhánh khác, không phát tại kho này');
    const validDays = Number(legalKey(q.legal, 'prescription.valid_days'));
    const age = daysBetween(String(rx.issued_at).slice(0, 10), today());
    if (age > validDays) q.fail(409, `Đơn thuốc đã quá hạn (kê ngày ${String(rx.issued_at).slice(0, 10)}, giá trị ${validDays} ngày)`);
    const items = db_.all(`SELECT pi.*, d.name AS drug_name, d.control_class, d.unit AS drug_unit, d.sale_price FROM prescription_items pi JOIN drugs d ON d.id = pi.drug_id WHERE prescription_id = ?`, rx.id);
    if (!items.length) q.fail(409, 'Đơn không có thuốc (chỉ mang ngày hẹn tái khám), không cần phát');
    const sel = new Map((b.items || []).map(x => [Number(x.item_id), x]));
    for (const id of sel.keys()) if (!items.some(i => i.id === id)) q.fail(400, `Dòng đơn ${id} không thuộc đơn này`);
    const lines = items.filter(i => (!sel.size || sel.has(i.id)) && r3(i.quantity - i.dispensed_qty) > 0);
    if (!lines.length) q.fail(409, 'Không còn dòng nào cần phát');

    // Thuốc kiểm soát đặc biệt
    let ctrl = null;
    if (lines.some(l => isCtrl(l.control_class))) {
      needLicense(q);
      const doc = db_.get('SELECT active FROM users WHERE id = ?', rx.doctor_id);
      if (!doc?.active || !ctx.checkLicense(rx.doctor_id).ok) q.fail(409, 'Bác sĩ kê đơn chưa có số chứng chỉ hành nghề: không đủ thẩm quyền kê thuốc kiểm soát đặc biệt');
      for (const l of lines.filter(x => isCtrl(x.control_class))) {
        const ok = l.control_class === 'narcotic' ? rx.rx_type === 'narcotic' : ['narcotic', 'psychotropic'].includes(rx.rx_type);
        if (!ok) q.fail(409, `Thuốc ${l.drug_name} (${l.control_class}) cần đơn đúng mẫu (rx_type ${l.control_class === 'narcotic' ? 'narcotic' : 'psychotropic/narcotic'}), đơn này là "${rx.rx_type}"`);
      }
      const rc = b.recipient || {};
      if (!rc.name || !rc.id_doc || !rc.address) q.fail(400, 'Thiếu thông tin người nhận (họ tên, giấy tờ, địa chỉ)');
      const s = b.second_user;
      if (!s?.username || !s?.password) q.fail(400, 'Cần người thứ hai xác nhận (second_user: username, password)');
      // C-7: giới hạn thử mật khẩu theo người gọi (đếm từ audit_log nên bền qua khởi động lại)
      const maxFail = Number(legalKey(q.legal, 'pharmacy.second_user_max_failures')), win = Number(legalKey(q.legal, 'pharmacy.second_user_window_minutes'));
      const fails = db_.get("SELECT COUNT(*) AS n FROM audit_log WHERE user_id = ? AND action = 'second_user_failed' AND at >= datetime('now', ?)", q.user.id, `-${win} minutes`).n;
      if (fails >= maxFail) q.fail(429, `Xác nhận người thứ hai sai quá ${maxFail} lần. Thử lại sau ${win} phút.`);
      const su = db_.get('SELECT * FROM users WHERE username = ? AND active = 1', String(s.username));
      if (!su || !q.crypto.verifyPassword(String(s.password), su.password_hash)) {
        q.audit('second_user_failed', 'prescription', rx.id, { username: String(s.username).slice(0, 64), reason: su ? 'bad_password' : 'unknown_user' });
        q.fail(403, 'Xác nhận của người thứ hai không hợp lệ');
      }
      if (su.id === q.user.id) q.fail(403, 'Người xác nhận thứ hai phải khác người xuất');
      // Căn cứ docs/phap-ly.md (pharmacy): xác nhận 2 người (dược sĩ + bác sĩ). Người xuất đã là dược sĩ nên người thứ hai là bác sĩ hoặc dược sĩ khác, có giấy phép hợp lệ.
      const sRoles = String(su.roles || '').split(',').map(x => x.trim()), allowed = legalKey(q.legal, 'pharmacy.second_user_roles');
      if (!sRoles.some(x => allowed.includes(x))) { q.audit('second_user_rejected', 'prescription', rx.id, { user_id: su.id, reason: 'role' }); q.fail(403, 'Người xác nhận thứ hai phải là bác sĩ hoặc dược sĩ khác'); }
      const sl = ctx.checkLicense(su.id);
      if (!sl.ok) { q.audit('second_user_rejected', 'prescription', rx.id, { user_id: su.id, reason: 'license' }); q.fail(403, 'Người xác nhận thứ hai: ' + sl.reason); }
      ctrl = { rx_code: rx.code, recipient_name: rc.name, recipient_doc: rc.id_doc, recipient_address: rc.address, second_user_id: su.id };
    }

    return db_.tx(() => {
      const code = nextCode(db_, 'PX', 'ph_dispenses');
      const did = db_.run(`INSERT INTO ph_dispenses(code, branch_id, prescription_id, patient_id, at, dispensed_by, second_user_id, recipient_name, recipient_doc, recipient_address, note)
        VALUES (?,?,?,?,?,?,?,?,?,?,?)`, code, branch, rx.id, rx.patient_id, nowIso(), q.user.id, ctrl?.second_user_id ?? null,
        ctrl?.recipient_name ?? null, ctrl?.recipient_doc ?? null, ctrl?.recipient_address ?? null, b.note ?? null).id;
      let total = 0; const shortages = [], out = [];
      for (const l of lines) {
        const remaining = r3(l.quantity - l.dispensed_qty), s = sel.get(l.id);
        const want = s?.qty ?? remaining;
        checkQty(q.fail, l.drug_unit, want, `Thuốc ${l.drug_name}: số lượng`);
        if (want > remaining) q.fail(400, `Thuốc ${l.drug_name}: phát quá số còn lại (${remaining})`);
        let need = want; const order = [];
        if (s?.batch_id) {   // đổi lô thủ công: phải có lý do, vẫn kiểm tra khóa/hết hạn
          if (!s.reason) q.fail(400, `Thuốc ${l.drug_name}: đổi lô thủ công phải có lý do`);
          const mb = db_.get('SELECT * FROM ph_batches WHERE id = ? AND drug_id = ? AND branch_id = ?', s.batch_id, l.drug_id, branch);
          if (!mb) q.fail(404, 'Lô chọn không thuộc thuốc/chi nhánh này');
          if (batchState(mb) !== 'ok') q.fail(409, `Lô ${mb.batch_no} ${mb.status === 'locked' ? 'đang bị khóa' : 'đã hết hạn'}, không được phát`);
          order.push(mb);
        }
        for (const bt of sellableBatches(l.drug_id, branch)) if (!order.some(x => x.id === bt.id)) order.push(bt);
        let got = 0;
        for (const bt of order) {
          if (need <= 0) break;
          const cur = db_.get('SELECT qty_on_hand FROM ph_batches WHERE id = ?', bt.id).qty_on_hand;
          const take = Math.min(need, cur); if (take <= 0) continue;
          move(db_, q.fail, { batch_id: bt.id, delta: -take, type: 'dispense', doc_type: 'dispense', doc_id: did, user_id: q.user.id, ctrl: ctrl ?? undefined,
            note: s?.batch_id === bt.id ? `đổi lô thủ công: ${s.reason}` : null });
          db_.run('INSERT INTO ph_dispense_items(dispense_id, rx_item_id, drug_id, batch_id, batch_no, qty, unit_price, manual_reason) VALUES (?,?,?,?,?,?,?,?)',
            did, l.id, l.drug_id, bt.id, bt.batch_no, take, l.sale_price, s?.batch_id === bt.id ? s.reason : null);
          total += Math.round(take * l.sale_price); need = r3(need - take); got = r3(got + take);
          out.push({ item_id: l.id, drug: l.drug_name, batch_no: bt.batch_no, expiry_date: bt.expiry_date, qty: take });
        }
        if (got > 0) db_.run('UPDATE prescription_items SET dispensed_qty = ? WHERE id = ?', r3(l.dispensed_qty + got), l.id);
        if (got < want) shortages.push({ item_id: l.id, drug: l.drug_name, requested: want, dispensed: got, missing: r3(want - got) });
      }
      if (!out.length) q.fail(409, 'Không có tồn khả dụng (lô còn hạn, không khóa) để phát: ' + shortages.map(s => s.drug).join(', '));
      const left = db_.get('SELECT COUNT(*) AS n FROM prescription_items WHERE prescription_id = ? AND dispensed_qty < quantity', rx.id).n;
      const status = left ? 'partially_dispensed' : 'dispensed';
      db_.run('UPDATE prescriptions SET status = ? WHERE id = ?', status, rx.id);
      q.audit('dispense', 'prescription', rx.id, { code, status, shortages: shortages.length, controlled: !!ctrl, manual: lines.some(l => sel.get(l.id)?.batch_id) });
      const res = { id: did, code, total, status, dispensed: out, shortages };
      inTx?.(res);
      return res;
    });
  };
  r.post('/api/ph/dispense', PH, (q) => dispenseRx(q));
  U.sharedFor(db).dispenseRx = dispenseRx;

  r.get('/api/ph/dispenses', PH.concat('manager', 'accountant'), (q) => {
    const branch = branchOf(q), { prescription_id, patient_id } = q.query;
    q.audit('read', 'ph_dispenses', prescription_id ?? patient_id ?? 'list');
    return db.all(`SELECT x.*, (SELECT COALESCE(SUM(ROUND(qty*unit_price)),0) FROM ph_dispense_items WHERE dispense_id = x.id) AS amount FROM ph_dispenses x
      WHERE x.branch_id = ? AND (? IS NULL OR x.prescription_id = ?) AND (? IS NULL OR x.patient_id = ?) ORDER BY x.id DESC LIMIT 300`,
    branch, prescription_id ?? null, prescription_id ?? null, patient_id ?? null, patient_id ?? null)
      .map(x => ({ ...x, items: db.all('SELECT i.*, d.name AS drug_name FROM ph_dispense_items i JOIN drugs d ON d.id = i.drug_id WHERE dispense_id = ?', x.id) }));
  });

  // Truy vết theo số lô (phục vụ thông báo thu hồi): bệnh nhân/đơn đã nhận lô đó
  r.get('/api/ph/trace', ['pharmacist', 'manager'], (q) => {
    const { batch_no, drug_id } = q.query;
    if (!batch_no) q.fail(400, 'Thiếu số lô');
    q.audit('read', 'ph_trace', batch_no);
    return db.all(`SELECT x.code AS dispense_code, substr(x.at,1,10) AS date, p.code AS rx_code, x.patient_id, pt.full_name AS patient_name, i.qty, i.batch_no
      FROM ph_dispense_items i JOIN ph_dispenses x ON x.id = i.dispense_id JOIN prescriptions p ON p.id = x.prescription_id JOIN patients pt ON pt.id = x.patient_id
      WHERE i.batch_no = ? AND (? IS NULL OR i.drug_id = ?) ORDER BY x.id`, batch_no, drug_id ?? null, drug_id ?? null)
      .concat(db.all(`SELECT s.code AS dispense_code, substr(s.at,1,10) AS date, NULL AS rx_code, NULL AS patient_id, COALESCE(s.customer_name, 'Khách lẻ') AS patient_name, i.qty, i.batch_no
        FROM ph_sale_items i JOIN ph_sales s ON s.id = i.sale_id WHERE i.batch_no = ? AND (? IS NULL OR i.drug_id = ?) ORDER BY s.id`, batch_no, drug_id ?? null, drug_id ?? null));
  });
}

module.exports = { routes };
