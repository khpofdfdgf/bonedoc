// Thu ngân: phiếu thu, thanh toán nhiều phương thức, tạm ứng, hoàn tiền, công nợ, QR, đối soát ngân hàng.
const crypto = require('node:crypto');
module.exports = function (r, ctx, H, X) {
  const { db, L, CASH, BOOK } = H;
  const { nowLocal, today, isMgr, posInt } = L;
  const P = '/api/finance';
  const METHODS = ['cash', 'transfer', 'qr', 'card'];

  // ---------- helpers
  function consumeAdvance(patientId, amount, fail) {
    const rows = db.all(`SELECT * FROM fin_advances WHERE patient_id = ? AND amount - used - refunded > 0 AND ${L.ADV_OK} ORDER BY id`, patientId);
    if (rows.reduce((a, x) => a + x.amount - x.used - x.refunded, 0) < amount) fail(409, 'Số dư tạm ứng không đủ');
    let need = amount;
    for (const a of rows) { if (!need) break; const take = Math.min(need, a.amount - a.used - a.refunded); db.run('UPDATE fin_advances SET used = used + ? WHERE id = ?', take, a.id); need -= take; }
  }
  const advanceBalance = (patientId) => db.get(`SELECT COALESCE(SUM(amount - used - refunded),0) n FROM fin_advances WHERE patient_id = ? AND ${L.ADV_OK}`, patientId).n;
  const openShiftOf = (q) => db.get("SELECT * FROM fin_shifts WHERE cashier_id = ? AND status = 'open'", q.user.id) || null;
  const fundOf = (m) => m === 'cash' ? 'cash' : 'bank';

  // I3: phân bổ credit hoàn tiền theo đúng dòng/tỷ lệ mà commissionFor dùng (cùng fin_receipt_items, scale, split, performer).
  function refundAllocations(f) {
    const ids = JSON.parse(f.item_ids || '[]');
    const items = db.all(`SELECT i.* FROM fin_receipt_items i WHERE i.receipt_id = ? AND i.kind = 'service' ${ids.length ? `AND i.id IN (${ids.map(() => '?').join(',')})` : ''} ORDER BY i.id`, f.receipt_id, ...ids);
    const sum = items.reduce((s, i) => s + i.amount, 0), scale = sum ? Math.min(1, f.amount / sum) : 0;
    const hasResults = !!db.get("SELECT 1 FROM sqlite_master WHERE type='table' AND name='clinical_order_results'");
    const hasSplits = !!db.get("SELECT 1 FROM sqlite_master WHERE type='table' AND name='hr_commission_splits'");
    const allocations = [];
    for (const i of items) {
      const vs = db.get(`SELECT vs.id, vs.ordered_by${hasResults ? `, (SELECT cr.result_by FROM clinical_order_results cr WHERE cr.visit_service_id = vs.id ORDER BY cr.id DESC LIMIT 1) AS performer` : ', NULL AS performer'}
        FROM visit_services vs WHERE vs.id = ?`, i.ref_id);
      if (!vs) continue;
      const amount = -Math.round(i.amount * scale), credits = [];
      const splits = hasSplits ? db.all('SELECT user_id, pct FROM hr_commission_splits WHERE visit_service_id = ? ORDER BY id', vs.id) : [];
      if (splits.length) {
        for (const z of splits) if (z.pct > 0) credits.push({ user_id: z.user_id, credit_role: 'orderer', pay_eligible: 1, amount });
      } else if (vs.ordered_by) {
        credits.push({ user_id: vs.ordered_by, credit_role: 'orderer', pay_eligible: 1, amount });
      }
      if (vs.performer) credits.push({ user_id: vs.performer, credit_role: 'performer', pay_eligible: 1, amount });
      allocations.push({ visit_service_id: vs.id, source_type: 'fin_receipt_item', source_line_id: i.id, credits });
    }
    return allocations;
  }

  function checkCard(q, p) {
    for (const k of Object.keys(p)) if (/^(pan|cvv|cvc|card_number|card_no)$/i.test(k)) q.fail(400, 'Không được gửi/lưu số thẻ đầy đủ hoặc CVV');
    if (!/^\d{4}$/.test(String(p.card_last4 || ''))) q.fail(400, 'Chỉ nhập 4 số cuối của thẻ');
    if (!String(p.card_auth || '').trim()) q.fail(400, 'Bắt buộc nhập mã chuẩn chi (approval code)');
    if (!String(p.bank || '').trim()) q.fail(400, 'Nhập ngân hàng/đơn vị chấp nhận thẻ');
  }

  // Ghi một khoản thanh toán cho phiếu thu (trong giao dịch). shift có thể null chỉ với tiền vào ngân hàng.
  // opts.trusted = true chỉ dùng cho webhook ngân hàng đã xác thực HMAC: ghi nhận ngay. Còn lại, CK/QR nhập tay -> chờ đối soát (NT-2).
  function addPayment(q, shift, rcId, p, opts = {}) {
    const rc = L.receiptState(db, rcId);
    if (rc.state === 'cancelled') q.fail(409, 'Phiếu thu đã hủy');
    const method = p.method;
    if (![...METHODS, 'advance'].includes(method)) q.fail(400, 'Phương thức thanh toán không hợp lệ');
    const amount = posInt(q.fail, p.amount, 'Số tiền thanh toán');
    if (amount > rc.collectable) q.fail(400, `Số tiền vượt số còn phải thu (${rc.collectable})${rc.pending_recon ? `; đang có ${rc.pending_recon} chờ đối soát` : ''}`);
    const bankLike = method === 'transfer' || method === 'qr';
    if (bankLike && String(p.ref_code || '').trim() &&
      db.get(`SELECT 1 FROM fin_payments x WHERE x.ref_code = ? AND x.method IN ('transfer','qr') AND x.kind = 'pay'
        AND NOT EXISTS (SELECT 1 FROM fin_recon r WHERE r.kind = 'payment' AND r.ref_id = x.id AND r.status = 'rejected')`, String(p.ref_code).trim())) q.fail(409, 'Mã giao dịch ngân hàng này đã được ghi nhận');
    if (method === 'cash' && !shift) q.fail(409, 'Chưa mở ca thu ngân: không thể thu tiền');
    if (!shift && method !== 'transfer' && method !== 'qr') q.fail(409, 'Chưa mở ca thu ngân');
    let tendered = null, change = null;
    if (method === 'cash') {
      tendered = p.tendered == null ? amount : Number(p.tendered);
      if (!Number.isInteger(tendered) || tendered < amount) q.fail(400, 'Tiền khách đưa nhỏ hơn số thu. Hãy nhập số tiền thu nhỏ hơn để thanh toán một phần');
      change = tendered - amount;
    }
    if ((method === 'transfer' || method === 'qr') && !String(p.ref_code || '').trim()) q.fail(400, 'Cần mã giao dịch ngân hàng');
    if (method === 'card') checkCard(q, p);
    const posFee = method === 'card' ? posInt(q.fail, p.pos_fee ?? 0, 'Phí POS', { allowZero: true }) : 0;
    if (method === 'advance') consumeAdvance(rc.patient_id, amount, q.fail);
    const counter = shift?.counter || rc.counter;
    const voucher = L.nextVoucher(db, 'PT', counter);
    const id = db.run(`INSERT INTO fin_payments(voucher_no, receipt_id, kind, method, amount, tendered, change_amt, ref_code, bank, card_last4, card_auth, pos_fee, shift_id, cashier_id, memo, created_at, branch_id)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, voucher, rcId, 'pay', method, amount, tendered, change, p.ref_code ?? null, p.bank ?? null,
      method === 'card' ? String(p.card_last4) : null, method === 'card' ? String(p.card_auth) : null, posFee, shift?.id ?? null, q.user?.id ?? null, p.memo ?? null, nowLocal(), rc.branch_id ?? 1).id;
    const pending = bankLike && !opts.trusted;
    if (bankLike) db.run('INSERT INTO fin_recon(kind, ref_id, status, source, tx_ref, entered_by, entered_at, decided_at, note) VALUES (?,?,?,?,?,?,?,?,?)',
      'payment', id, pending ? 'pending' : 'confirmed', opts.trusted ? 'webhook' : 'manual', String(p.ref_code ?? '').trim() || null, q.user?.id ?? null, nowLocal(), pending ? null : nowLocal(), pending ? null : 'Webhook ngân hàng có chữ ký HMAC');
    // Sổ quỹ chỉ ghi khi tiền đã hiệu lực; khoản chờ đối soát được ghi sổ lúc xác nhận.
    if (method !== 'advance' && !pending) L.cbEntry(db, q.fail, { code: voucher, kind: 'thu', fund: fundOf(method), counter, category: 'thu_vien_phi', amount,
      ref_type: 'receipt', ref_id: rcId, shift_id: shift?.id ?? null, memo: `Thu ${rc.code}`, user_id: q.user?.id ?? null, branch_id: rc.branch_id ?? 1 });
    q.audit(pending ? 'pay_pending_recon' : 'pay', 'receipt', rcId, { voucher, method, amount, ref_code: p.ref_code ?? null });
    return { id, voucher_no: voucher, method, amount, tendered, change, pending_recon: pending };
  }

  // Xác nhận / từ chối đối soát. Người xác nhận phải khác người nhập (NT-2).
  function decideRecon(q, status) {
    const x = db.get('SELECT * FROM fin_recon WHERE id = ?', Number(q.params.id)); if (!x) q.fail(404, 'Không thấy bản ghi đối soát');
    if (x.status !== 'pending') q.fail(409, 'Bản ghi đã được xử lý');
    { const bid = x.kind === 'payment' ? db.get('SELECT branch_id FROM fin_payments WHERE id = ?', x.ref_id)?.branch_id : db.get('SELECT branch_id FROM fin_advances WHERE id = ?', x.ref_id)?.branch_id;
      if (!L.opHas(db, q, bid ?? 1)) q.fail(403, 'Bản ghi thuộc chi nhánh/khu vực khác'); }
    const note = String(q.body.note || '').trim();
    if (status === 'confirmed' && x.entered_by != null && x.entered_by === q.user.id) q.fail(403, 'Người nhập không được tự xác nhận: cần người khác (kế toán/quản lý)');
    if (status === 'rejected' && note.length < 5) q.fail(400, 'Từ chối đối soát cần lý do');
    const out = db.tx(() => {
      if (status === 'confirmed') {
        if (x.kind === 'payment') {
          const pay = db.get('SELECT * FROM fin_payments WHERE id = ?', x.ref_id), rc = db.get('SELECT * FROM fin_receipts WHERE id = ?', pay.receipt_id);
          if (rc.status === 'cancelled') q.fail(409, 'Phiếu thu đã hủy: hãy từ chối bản ghi này');
          L.cbEntry(db, q.fail, { code: pay.voucher_no, kind: 'thu', fund: 'bank', counter: rc.counter, category: 'thu_vien_phi', amount: pay.amount,
            ref_type: 'receipt', ref_id: rc.id, shift_id: pay.shift_id, memo: `Thu ${rc.code} (đối soát ${x.tx_ref || ''})`.trim(), user_id: q.user.id, branch_id: rc.branch_id ?? 1 });
        } else {
          const a = db.get('SELECT * FROM fin_advances WHERE id = ?', x.ref_id);
          L.cbEntry(db, q.fail, { code: a.voucher_no, kind: 'thu', fund: 'bank', counter: 'Q1', category: 'tam_ung', amount: a.amount,
            ref_type: 'advance', ref_id: a.id, shift_id: a.shift_id, memo: 'Tạm ứng viện phí (đối soát)', user_id: q.user.id, branch_id: a.branch_id ?? 1 });
        }
      }
      db.run('UPDATE fin_recon SET status = ?, decided_by = ?, decided_at = ?, note = ? WHERE id = ?', status, q.user.id, nowLocal(), note || null, x.id);
      q.audit(status === 'confirmed' ? 'recon_confirm' : 'recon_reject', x.kind, x.ref_id, { recon: x.id, tx_ref: x.tx_ref, entered_by: x.entered_by });
      return { ok: true, status };
    });
    if (x.kind === 'payment') {
      const receiptId = db.get('SELECT receipt_id FROM fin_payments WHERE id = ?', x.ref_id)?.receipt_id;
      H.referralSyncReceipt?.(q, receiptId);
      if (receiptId) H.invoiceApi?.maybeAutoForReceipt?.(q, receiptId, { trigger: 'recon_confirm' });
    }
    return out;
  }

  function detail(id) {
    const rc = L.receiptState(db, id); if (!rc) return null;
    const items = db.all('SELECT * FROM fin_receipt_items WHERE receipt_id = ? ORDER BY id', id);
    const payments = db.all('SELECT * FROM fin_payments WHERE receipt_id = ? ORDER BY id', id);
    const p = db.get('SELECT full_name, code, phone FROM patients WHERE id = ?', rc.patient_id);
    const invoices = db.all('SELECT id, symbol, number, kind, state, total, provider_status FROM fin_invoices WHERE receipt_id = ? ORDER BY id', id);
    const third = db.get('SELECT payer_type, ref_id, amount, excess FROM fin_third_party WHERE receipt_id = ?', id) || null;
    return { ...rc, patient: p, items, payments, invoices, third };
  }

  const ownRc = (q, id) => { const b = db.get('SELECT branch_id FROM fin_receipts WHERE id = ?', Number(id)); if (b && !L.opHas(db, q, b.branch_id)) q.fail(403, 'Phiếu thu thuộc chi nhánh/khu vực khác'); };
  // ---------- danh sách lượt khám & xem trước
  r.get(`${P}/visits`, CASH, (q) => {
    const date = q.query.date || today(), s = q.query.q ? `%${q.query.q}%` : null, sc = L.opScope(db, q, 'v.branch_id');
    const rows = db.all(`SELECT v.id, v.code, v.payer, v.status, v.registered_at, v.doctor_id, p.full_name patient_name, p.code patient_code, p.id patient_id
      FROM visits v JOIN patients p ON p.id = v.patient_id WHERE ${sc.sql} AND (? = 'all' OR substr(v.registered_at,1,10) = ?) AND (? IS NULL OR p.full_name LIKE ? OR p.code LIKE ? OR v.code LIKE ?)
      ORDER BY v.id DESC LIMIT 200`, ...sc.params, date, date, s, s, s, s);
    q.audit('view', 'visit_list', null, { date });
    return rows.map(v => ({ ...v, receipts: db.get("SELECT COUNT(*) n FROM fin_receipts WHERE visit_id = ? AND status = 'active'", v.id).n }));
  });
  // C-2: không nhận copay_share từ request. Chỉ quản lý được ghi đè, kèm lý do (xem parseOverride).
  function parseOverride(q, src) {
    if (src.copay_share !== undefined) q.fail(400, 'Không nhận copay_share từ người dùng: tỷ lệ đồng chi trả tính theo mức hưởng của thẻ BHYT. Quản lý dùng copay_override {share, reason}');
    const o = src.copay_override;
    if (o === undefined || o === null) return null;
    if (!isMgr(q.user)) { q.audit('copay_override_denied', 'visit', src.visit_id ?? q.params.id ?? null); q.fail(403, 'Chỉ quản lý được ghi đè tỷ lệ đồng chi trả'); }
    if (typeof o !== 'object') q.fail(400, 'copay_override phải là {share, reason}');
    if (String(o.reason || '').trim().length < 5) q.fail(400, 'Ghi đè đồng chi trả cần lý do (≥ 5 ký tự)');
    return { share: o.share, reason: String(o.reason).trim() };
  }
  r.get(`${P}/visits/:id/billing`, CASH, (q) => {
    if (q.query.copay_share !== undefined) q.fail(400, 'Không nhận copay_share từ người dùng: tỷ lệ đồng chi trả tính theo mức hưởng của thẻ BHYT');
    const c = L.calcVisit(db, q.legal, q.fail, Number(q.params.id));
    if (!L.opHas(db, q, c.visit.branch_id)) q.fail(403, 'Lượt khám thuộc chi nhánh/khu vực khác');
    const third = H.applyThird(q, c, q.query.policy_id);   // công ty / bảo hiểm tư nhân chi trả (TC-12, TC-15)
    q.audit('view', 'visit_billing', q.params.id);
    const receipts = db.all("SELECT id FROM fin_receipts WHERE visit_id = ? AND status = 'active'", c.visit.id).map(x => L.receiptState(db, x.id));
    return { visit: c.visit, patient: { id: c.patient.id, full_name: c.patient.full_name, insurance_no: c.patient.insurance_no, insurance_to: c.patient.insurance_to },
      bhyt: c.card ? { ...c.card, applied: c.bhyt_applied, copay_share: c.copay_share, copay_source: c.copay_source, benefit_rate: c.copay_benefit_rate, copay_note: c.copay_note } : null, lines: c.lines, totals: c.totals, third,
      policies: db.all("SELECT * FROM fin_policies WHERE patient_id = ? AND status = 'active' ORDER BY id DESC", c.patient.id),
      advance_balance: advanceBalance(c.patient.id), receipts, discount_limit_pct: L.limits(q.legal).cashierDiscountPct,
      // khuyến mãi tự áp dụng tốt nhất cho mọi khoản chưa thu (thu ngân bấm "Áp dụng" để dùng)
      auto_promotion: H.autoPromotion?.(c.totals.patient_gross, c.patient.id, H.voucherItems(c.lines)) ?? null };
  });

  // ---------- tạo phiếu thu
  r.post(`${P}/receipts`, CASH, (q) => {
    const b = q.body, shift = H.needShift(q);
    const override = parseOverride(q, b);
    const id = db.tx(() => {
      const c = L.calcVisit(db, q.legal, q.fail, Number(b.visit_id), { selection: b.items, override });
      if (!L.opHas(db, q, c.visit.branch_id)) q.fail(403, 'Lượt khám thuộc chi nhánh/khu vực khác');
      if (!c.lines.length) q.fail(409, 'Không có khoản nào cần thu (đã thu hết, chưa chỉ định hoặc chưa phát thuốc)');
      const third = H.applyThird(q, c, b.policy_id);
      const gross = c.totals.patient_gross;
      let discount = 0;
      if (b.discount_pct != null) { if (!(b.discount_pct > 0 && b.discount_pct <= 100)) q.fail(400, 'Giảm giá % không hợp lệ'); discount = Math.round(gross * b.discount_pct / 100); }
      else if (b.discount_amount != null) discount = posInt(q.fail, b.discount_amount, 'Số tiền giảm', { allowZero: true });
      if (discount > gross) q.fail(400, 'Giảm giá vượt số phải thu');
      let apId = null, vch = null;
      if (b.voucher_code) { vch = H.applyVoucher(q, b.voucher_code, gross - discount, c.patient.id, H.voucherItems(c.lines, gross ? (gross - discount) / gross : 1)); }
      if (discount > 0) {
        if (String(b.discount_reason || '').trim().length < 3) q.fail(400, 'Giảm giá cần có lý do');
        const pct = gross ? discount * 100 / gross : 0;
        if (!isMgr(q.user) && pct > L.limits(q.legal).cashierDiscountPct) apId = L.useApproval(db, q.fail, q.user, b.approval_id, 'discount', discount).id;
      }
      let reason = discount ? b.discount_reason : null;
      if (vch) { discount += vch.amount; reason = [reason, `Voucher ${vch.code}`].filter(Boolean).join('; '); }
      const due = gross - discount;
      const code = L.nextVoucher(db, 'BK', shift.counter);
      const rid = db.run(`INSERT INTO fin_receipts(code, visit_id, patient_id, shift_id, counter, cashier_id, subtotal, bhyt_pay, patient_gross, discount, discount_reason, discount_approval_id,
        patient_due, copay_share, bhyt_note, debt_flag, created_at, copay_source, copay_override_reason, copay_override_by, branch_id) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, code, c.visit.id, c.patient.id, shift.id, shift.counter, q.user.id,
        c.totals.subtotal, c.totals.bhyt_pay, gross, discount, discount ? reason : null, apId, due, c.bhyt_applied ? c.copay_share : null,
        c.card ? JSON.stringify({ warnings: c.card.warnings, mock: true, copay_note: c.copay_note }) : null, b.to_debt ? 1 : 0, nowLocal(),
        c.bhyt_applied ? c.copay_source : null, override ? override.reason : null, override ? q.user.id : null, shift.branch_id ?? 1).id;
      if (override) q.audit('copay_override', 'receipt', rid, { visit: c.visit.id, share: override.share, card_share: L.calcVisit(db, q.legal, q.fail, c.visit.id).copay_share, reason: override.reason });
      for (const l of c.lines) db.run(`INSERT INTO fin_receipt_items(receipt_id, kind, ref_id, code, name, unit, qty, unit_price, amount, bhyt_base, bhyt_pay, patient_amount, vat_rate, bhyt_code, third_pay)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, rid, l.kind, l.ref_id, l.code, l.name, l.unit, l.qty, l.unit_price, l.amount, l.bhyt_base, l.bhyt_pay, l.patient_amount, l.vat_rate, l.bhyt_code, l.third_pay || 0);
      H.saveThird(rid, third);
      if (vch) H.useVoucher(q, vch, rid);
      if (c.card) db.run('INSERT INTO fin_bhyt_checks(visit_id, card_no, valid, warnings, lookup_code, checked_at, checked_by) VALUES (?,?,?,?,?,?,?)',
        c.visit.id, c.patient.insurance_no, c.card.valid ? 1 : 0, JSON.stringify(c.card.warnings), c.card.lookup_code, nowLocal(), q.user.id);
      q.audit('create', 'receipt', rid, { code, visit: c.visit.id, due, discount, bhyt: c.totals.bhyt_pay });
      for (const p of b.payments || []) addPayment(q, shift, rid, p);
      return rid;
    });
    H.referralSyncReceipt?.(q, id);   // khách mới thanh toán đủ: thưởng cho người giới thiệu (CRM)
    H.invoiceApi?.maybeAutoForReceipt?.(q, id, { trigger: 'receipt_paid' });   // sau khi tiền đã commit
    return detail(id);
  });
  r.get(`${P}/receipts`, CASH, (q) => {
    const { from, to, patient_id, status, visit_id } = q.query;
    const sc = L.opScope(db, q, 'r.branch_id');
    const rows = db.all(`SELECT r.id FROM fin_receipts r WHERE ${sc.sql} AND (? IS NULL OR substr(r.created_at,1,10) >= ?) AND (? IS NULL OR substr(r.created_at,1,10) <= ?)
      AND (? IS NULL OR r.patient_id = ?) AND (? IS NULL OR r.visit_id = ?) ORDER BY r.id DESC LIMIT 500`, ...sc.params, from ?? null, from ?? null, to ?? null, to ?? null,
      patient_id ?? null, patient_id == null ? null : Number(patient_id), visit_id ?? null, visit_id == null ? null : Number(visit_id));
    q.audit('view', 'receipt_list', null, q.query);
    return rows.map(x => { const s = L.receiptState(db, x.id); const p = db.get('SELECT full_name FROM patients WHERE id = ?', s.patient_id); return { ...s, patient_name: p?.full_name }; }).filter(s => !status || s.state === status);
  });
  r.get(`${P}/receipts/:id`, CASH, (q) => { ownRc(q, q.params.id); const d = detail(Number(q.params.id)); if (!d) q.fail(404, 'Không thấy phiếu thu'); q.audit('view', 'receipt', d.id); return d; });
  // KT-24: phiếu in ghi phần bảo hiểm chi trả / phần người bệnh trả khi lượt khám đã ghi nhận bảo hiểm (ph_ins_lines). Tính lại bằng
  // ctx.services.insurance.split; không tính được (hết hạn hợp đồng, ngoài phạm vi...) thì dùng số đã ghi nhận. Không có bảo hiểm: null.
  const insuranceOf = (q, visitId) => {
    let ln;
    try { ln = db.get('SELECT l.*, p.name AS plan_name, pol.policy_no FROM ph_ins_lines l JOIN ph_ins_plans p ON p.id = l.plan_id JOIN ph_ins_policies pol ON pol.id = l.policy_id WHERE l.visit_id = ? AND l.voided = 0 ORDER BY l.id DESC', visitId); }
    catch { return null; }   // không có module nhà thuốc
    if (!ln) return null;
    const out = { plan_name: ln.plan_name, policy_no: ln.policy_no, total: ln.total, insurer_amount: ln.insurer_amount, patient_amount: ln.patient_amount, source: 'recorded' };
    try {
      const s = ctx.services.insurance?.split(q, { visit_id: visitId, policy_id: ln.policy_id });
      if (s) Object.assign(out, { total: s.total, insurer_amount: s.insurer_amount, patient_amount: s.patient_amount, source: 'calc' });
    } catch { /* giữ số đã ghi nhận */ }
    return out;
  };
  r.get(`${P}/receipts/:id/print`, CASH, (q) => { ownRc(q, q.params.id);
    const d = detail(Number(q.params.id)); if (!d) q.fail(404, 'Không thấy phiếu thu');
    const copy = d.printed_count > 0;
    db.run('UPDATE fin_receipts SET printed_count = printed_count + 1 WHERE id = ?', d.id);
    q.audit('print', 'receipt', d.id, { copy });
    return { ...d, copy, label: copy ? 'Bản sao' : 'Bản gốc', barcode: d.code, printed_count: d.printed_count + 1, insurance: insuranceOf(q, d.visit_id) };
  });
  r.post(`${P}/receipts/:id/pay`, CASH, (q) => { ownRc(q, q.params.id);
    const id = Number(q.params.id); if (!db.get('SELECT 1 FROM fin_receipts WHERE id = ?', id)) q.fail(404, 'Không thấy phiếu thu');
    const shift = H.needShift(q), list = q.body.payments || [q.body];
    db.tx(() => { for (const p of list) addPayment(q, shift, id, p); });
    H.referralSyncReceipt?.(q, id);
    H.invoiceApi?.maybeAutoForReceipt?.(q, id, { trigger: 'receipt_paid' });
    return detail(id);
  });
  r.post(`${P}/receipts/:id/settle-advance`, CASH, (q) => { ownRc(q, q.params.id);   // quyết toán: trừ tạm ứng vào phần còn phải thu
    const id = Number(q.params.id), rc = L.receiptState(db, id); if (!rc) q.fail(404, 'Không thấy phiếu thu');
    const shift = H.needShift(q), amt = Math.min(advanceBalance(rc.patient_id), rc.outstanding);
    if (amt <= 0) q.fail(409, 'Không có số dư tạm ứng hoặc phiếu đã thanh toán đủ');
    db.tx(() => addPayment(q, shift, id, { method: 'advance', amount: amt }));
    H.referralSyncReceipt?.(q, id);
    return { ...detail(id), advance_left: advanceBalance(rc.patient_id) };
  });
  r.post(`${P}/receipts/:id/cancel`, CASH, (q) => { ownRc(q, q.params.id);
    const id = Number(q.params.id), rc = L.receiptState(db, id); if (!rc) q.fail(404, 'Không thấy phiếu thu');
    if (rc.state === 'cancelled') q.fail(409, 'Phiếu đã hủy');
    if (rc.paid > 0) q.fail(409, 'Phiếu đã có thanh toán: hãy hoàn tiền trước khi hủy');
    if (rc.pending_recon > 0) q.fail(409, 'Phiếu còn khoản CK/QR chờ đối soát: xác nhận hoặc từ chối trước khi hủy');
    if (db.get("SELECT 1 FROM fin_invoices WHERE receipt_id = ? AND state IN ('draft','issued')", id)) q.fail(409, 'Phiếu đã có hóa đơn: hủy/điều chỉnh hóa đơn trước');
    if (String(q.body.reason || '').trim().length < 5) q.fail(400, 'Cần lý do hủy');
    db.tx(() => {
      db.run("UPDATE fin_receipts SET status='cancelled', cancel_reason=?, cancelled_by=? WHERE id=?", q.body.reason, q.user.id, id);
      for (const v of db.all("SELECT * FROM fin_voucher_redeems WHERE receipt_id = ? AND status = 'redeemed'", id)) {   // trả lại mã giảm giá của CRM
        const canVoid = v.source === 'crm' && v.use_id != null && typeof ctx.services.vouchers?.void === 'function';
        if (canVoid) H.flatTx(() => ctx.services.vouchers.void(q, v.use_id, `Hủy phiếu thu ${rc.code}: ${q.body.reason}`));
        db.run('UPDATE fin_voucher_redeems SET status = ?, voided_at = ?, void_reason = ? WHERE id = ?', canVoid ? 'voided' : 'void_pending', nowLocal(), q.body.reason, v.id);
      }
      db.run('UPDATE fin_receipt_items SET active = 0 WHERE receipt_id = ?', id);
    });
    q.audit('cancel', 'receipt', id, { reason: q.body.reason }); return { ok: true };
  });

  // ---------- công nợ
  r.post(`${P}/receipts/:id/to-debt`, CASH, (q) => { ownRc(q, q.params.id);
    const id = Number(q.params.id), rc = L.receiptState(db, id); if (!rc) q.fail(404, 'Không thấy phiếu thu');
    if (rc.outstanding <= 0) q.fail(409, 'Phiếu không còn phần thiếu');
    db.run('UPDATE fin_receipts SET debt_flag = 1 WHERE id = ?', id); q.audit('to_debt', 'receipt', id, { amount: rc.outstanding });
    return { debt: rc.outstanding };
  });
  r.post(`${P}/receipts/:id/waive`, CASH, (q) => { ownRc(q, q.params.id);   // miễn nợ: cần lý do + duyệt
    const id = Number(q.params.id), rc = L.receiptState(db, id); if (!rc) q.fail(404, 'Không thấy phiếu thu');
    const amount = posInt(q.fail, q.body.amount, 'Số tiền miễn'); if (amount > rc.outstanding) q.fail(400, 'Vượt số nợ còn lại');
    if (String(q.body.reason || '').trim().length < 5) q.fail(400, 'Cần lý do miễn nợ');
    db.tx(() => {
      let approver = q.user.id, apId = null;
      if (!isMgr(q.user)) { const a = L.useApproval(db, q.fail, q.user, q.body.approval_id, 'waive', amount); apId = a.id; approver = a.decided_by; }
      db.run('INSERT INTO fin_debt_waivers(receipt_id, amount, reason, approval_id, approved_by, created_by, created_at) VALUES (?,?,?,?,?,?,?)', id, amount, q.body.reason, apId, approver, q.user.id, nowLocal());
    });
    q.audit('waive', 'receipt', id, { amount, reason: q.body.reason }); return { outstanding: L.receiptState(db, id).outstanding };
  });
  const debtsOf = (q, patientId) => {
    const sc = L.opScope(db, q, 'branch_id');
    return db.all("SELECT id FROM fin_receipts WHERE status = 'active' AND debt_flag = 1 AND " + sc.sql + (patientId ? ' AND patient_id = ?' : ''), ...sc.params, ...(patientId ? [patientId] : []))
      .map(x => L.receiptState(db, x.id)).filter(s => s.outstanding > 0);
  };
  r.get(`${P}/patients/:id/debt`, [...CASH, 'receptionist', 'nurse', 'doctor'], (q) => {
    const list = debtsOf(q, Number(q.params.id)); q.audit('view', 'patient_debt', q.params.id);
    if (!q.user.roles.some(x => CASH.includes(x))) return { total: list.reduce((a, s) => a + s.outstanding, 0) };   // vai trò ngoài thu ngân: chỉ tổng số
    return { total: list.reduce((a, s) => a + s.outstanding, 0), receipts: list.map(s => ({ id: s.id, code: s.code, created_at: s.created_at, due: s.patient_due, outstanding: s.outstanding })),
      advance_balance: advanceBalance(Number(q.params.id)) };
  });
  r.get(`${P}/debts`, BOOK, (q) => {
    const now = new Date(today()), out = {};
    for (const s of debtsOf(q, null)) {
      const age = Math.floor((now - new Date(s.created_at.slice(0, 10))) / 864e5), b = age <= 30 ? '0-30' : age <= 60 ? '31-60' : age <= 90 ? '61-90' : '>90';
      const o = out[s.patient_id] ||= { patient_id: s.patient_id, patient_name: db.get('SELECT full_name FROM patients WHERE id = ?', s.patient_id)?.full_name, '0-30': 0, '31-60': 0, '61-90': 0, '>90': 0, total: 0 };
      o[b] += s.outstanding; o.total += s.outstanding;
    }
    q.audit('view', 'debt_report'); return Object.values(out).sort((a, b) => b.total - a.total);
  });

  // ---------- tạm ứng
  r.post(`${P}/advances`, CASH, (q) => {
    const b = q.body, shift = H.needShift(q), amount = posInt(q.fail, b.amount, 'Số tiền tạm ứng');
    if (!METHODS.includes(b.method || 'cash')) q.fail(400, 'Phương thức không hợp lệ');
    const method = b.method || 'cash';
    if (!db.get('SELECT 1 FROM patients WHERE id = ?', Number(b.patient_id))) q.fail(404, 'Không thấy bệnh nhân');
    if (method === 'card') checkCard(q, b);
    if ((method === 'transfer' || method === 'qr') && !b.ref_code) q.fail(400, 'Cần mã giao dịch');
    const id = db.tx(() => {
      const v = L.nextVoucher(db, 'TU', shift.counter);
      const id = db.run('INSERT INTO fin_advances(voucher_no, patient_id, visit_id, amount, method, ref_code, shift_id, note, created_by, created_at, branch_id) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
        v, Number(b.patient_id), b.visit_id ?? null, amount, method, b.ref_code ?? null, shift.id, b.note ?? null, q.user.id, nowLocal(), shift.branch_id ?? 1).id;
      if (method === 'transfer' || method === 'qr') {   // NT-2: chưa vào sổ, chưa dùng được cho đến khi đối soát
        db.run("INSERT INTO fin_recon(kind, ref_id, status, source, tx_ref, entered_by, entered_at) VALUES ('advance',?,'pending','manual',?,?,?)", id, String(b.ref_code), q.user.id, nowLocal());
      } else L.cbEntry(db, q.fail, { code: v, kind: 'thu', fund: fundOf(method), counter: shift.counter, category: 'tam_ung', amount, ref_type: 'advance', ref_id: id, shift_id: shift.id, memo: 'Tạm ứng viện phí', user_id: q.user.id });
      return id;
    });
    const pendingRecon = method === 'transfer' || method === 'qr';
    q.audit(pendingRecon ? 'create_pending_recon' : 'create', 'advance', id, { amount, method, ref_code: b.ref_code ?? null });
    const bal = advanceBalance(Number(b.patient_id));
    return { id, balance: bal, low: bal < L.limits(q.legal).advanceLow, pending_recon: pendingRecon };
  });
  r.get(`${P}/advances`, [...CASH, 'nurse'], (q) => {
    const pid = Number(q.query.patient_id); if (!pid) q.fail(400, 'Cần patient_id');
    q.audit('view', 'advance', pid);
    const bal = advanceBalance(pid);
    return { balance: bal, low: bal < L.limits(q.legal).advanceLow, rows: db.all('SELECT *, amount - used - refunded remaining FROM fin_advances WHERE patient_id = ? ORDER BY id DESC', pid) };
  });
  r.post(`${P}/advances/:id/refund`, CASH, (q) => {
    const a = db.get('SELECT * FROM fin_advances WHERE id = ?', Number(q.params.id)); if (!a) q.fail(404, 'Không thấy phiếu tạm ứng');
    const amount = posInt(q.fail, q.body.amount, 'Số tiền hoàn'), method = q.body.method || 'cash';
    if (!['cash', 'transfer'].includes(method)) q.fail(400, 'Hoàn tạm ứng bằng tiền mặt hoặc chuyển khoản');
    if (db.get("SELECT 1 FROM fin_recon WHERE kind = 'advance' AND ref_id = ? AND status <> 'confirmed'", a.id)) q.fail(409, 'Khoản tạm ứng CK/QR chưa được đối soát');
    if (amount > a.amount - a.used - a.refunded) q.fail(400, 'Vượt số dư tạm ứng còn lại');
    if (String(q.body.reason || '').trim().length < 5) q.fail(400, 'Cần lý do hoàn');
    const shift = H.needShift(q);
    return db.tx(() => {
      let apId = null;
      if (!isMgr(q.user)) apId = L.useApproval(db, q.fail, q.user, q.body.approval_id, 'refund_advance', amount).id;
      db.run('UPDATE fin_advances SET refunded = refunded + ? WHERE id = ?', amount, a.id);
      const e = L.cbEntry(db, q.fail, { kind: 'chi', fund: fundOf(method), counter: shift.counter, category: 'hoan_tam_ung', amount, ref_type: 'advance', ref_id: a.id, shift_id: shift.id, memo: q.body.reason, approval_id: apId, user_id: q.user.id });
      q.audit('refund', 'advance', a.id, { amount, voucher: e.code }); return { voucher_no: e.code, balance: advanceBalance(a.patient_id) };
    });
  });

  // ---------- hoàn tiền (yêu cầu -> duyệt -> chi tiền)
  r.post(`${P}/refunds`, CASH, (q) => {
    const b = q.body, rc = L.receiptState(db, Number(b.receipt_id)); if (!rc) q.fail(404, 'Không thấy phiếu thu');
    ownRc(q, rc.id);
    const amount = posInt(q.fail, b.amount, 'Số tiền hoàn'), method = b.method || 'cash';
    if (!['cash', 'transfer', 'qr', 'card'].includes(method)) q.fail(400, 'Phương thức hoàn không hợp lệ');
    if (String(b.reason || '').trim().length < 5) q.fail(400, 'Hoàn tiền cần lý do');
    const pending = db.get("SELECT COALESCE(SUM(amount),0) n FROM fin_refunds WHERE receipt_id = ? AND status IN ('requested','approved')", rc.id).n;
    if (amount > rc.paid - rc.refunded - pending) q.fail(400, 'Không hoàn quá số đã thu');
    let special = 0; const itemIds = (b.item_ids || []).map(Number);
    for (const iid of itemIds) {
      const it = db.get('SELECT * FROM fin_receipt_items WHERE id = ? AND receipt_id = ?', iid, rc.id); if (!it) q.fail(400, `Dòng #${iid} không thuộc phiếu`);
      if (it.kind === 'service' && db.get("SELECT 1 FROM visit_services WHERE id = ? AND status = 'done'", it.ref_id)) special = 1;
    }
    const id = db.run('INSERT INTO fin_refunds(receipt_id, amount, method, reason, item_ids, needs_special, requested_by) VALUES (?,?,?,?,?,?,?)', rc.id, amount, method, b.reason, JSON.stringify(itemIds), special, q.user.id).id;
    q.audit('request', 'refund', id, { receipt: rc.code, amount, special }); return { id, needs_special: !!special };
  });
  r.get(`${P}/refunds`, CASH, (q) => {
    q.audit('view', 'refund_list');
    const sc = L.opScope(db, q, 'r.branch_id');
    return db.all(`SELECT f.*, r.code receipt_code, u.full_name requester FROM fin_refunds f JOIN fin_receipts r ON r.id = f.receipt_id JOIN users u ON u.id = f.requested_by
      WHERE ${sc.sql} AND (? IS NULL OR f.status = ?) ORDER BY f.id DESC LIMIT 200`, ...sc.params, q.query.status ?? null, q.query.status ?? null);
  });
  const refundDecision = (status) => (q) => {
    const f = db.get('SELECT * FROM fin_refunds WHERE id = ?', Number(q.params.id)); if (!f) q.fail(404, 'Không thấy yêu cầu hoàn');
    ownRc(q, f.receipt_id);
    if (f.status !== 'requested') q.fail(409, 'Yêu cầu đã được xử lý');
    if (f.requested_by === q.user.id) q.fail(403, 'Không tự duyệt yêu cầu của mình');
    if (status === 'approved' && f.needs_special && !q.user.can('finance.refund_done')) q.fail(403, 'Cần quyền duyệt hoàn tiền dịch vụ đã thực hiện (finance.refund_done)');
    if (status === 'approved' && f.needs_special) q.audit('approve_done_service_refund', 'refund', f.id, { amount: f.amount });   // dịch vụ đã thực hiện: ghi nhật ký riêng, chỉ quản lý duyệt (route ['manager'])
    db.run('UPDATE fin_refunds SET status = ?, approved_by = ?, approved_at = ?, decision_note = ? WHERE id = ?', status, q.user.id, nowLocal(), q.body.note ?? null, f.id);
    q.audit(status === 'approved' ? 'approve' : 'reject', 'refund', f.id, { amount: f.amount }); return { ok: true };
  };
  r.post(`${P}/refunds/:id/approve`, ['manager'], refundDecision('approved'));
  r.post(`${P}/refunds/:id/reject`, ['manager'], (q) => refundDecision('rejected')(q));
  r.post(`${P}/refunds/:id/pay`, CASH, (q) => {
    const f = db.get('SELECT * FROM fin_refunds WHERE id = ?', Number(q.params.id)); if (!f) q.fail(404, 'Không thấy yêu cầu hoàn');
    ownRc(q, f.receipt_id);
    if (f.status !== 'approved') q.fail(409, 'Yêu cầu chưa được duyệt hoặc đã chi');
    const shift = H.needShift(q);
    const out = db.tx(() => {
      const rc = L.receiptState(db, f.receipt_id);
      if (f.amount > rc.paid - rc.refunded) q.fail(400, 'Không hoàn quá số đã thu');
      const v = L.nextVoucher(db, 'PC', shift.counter);
      const pid = db.run(`INSERT INTO fin_payments(voucher_no, receipt_id, kind, method, amount, shift_id, cashier_id, memo, created_at, branch_id) VALUES (?,?,?,?,?,?,?,?,?,?)`,
        v, rc.id, 'refund', f.method, -f.amount, shift.id, q.user.id, f.reason, nowLocal(), rc.branch_id ?? 1).id;
      L.cbEntry(db, q.fail, { code: v, kind: 'chi', fund: fundOf(f.method), counter: shift.counter, category: 'hoan_tien', amount: f.amount, ref_type: 'refund', ref_id: f.id, shift_id: shift.id, memo: f.reason, approval_id: null, user_id: q.user.id });
      for (const iid of JSON.parse(f.item_ids || '[]')) db.run('UPDATE fin_receipt_items SET active = 0 WHERE id = ?', iid);
      db.run("UPDATE fin_refunds SET status='paid', paid_by=?, paid_at=?, payment_id=? WHERE id=?", q.user.id, nowLocal(), pid, f.id);
      // I3: reversal cùng transaction với chi hoàn; retry không nhân đôi nhờ unique refund event.
      ctx.services.completions?.reverse(q, { kind: 'refund', refund_id: f.id, actor_user_id: q.user.id,
        occurred_at: new Date().toISOString(), reason: f.reason, allocations: refundAllocations(f) });
      const inv = db.get("SELECT id FROM fin_invoices WHERE receipt_id = ? AND kind = 'original' AND state = 'issued'", rc.id);
      let adj = null;
      if (inv) adj = H.autoAdjust(q, inv.id, f.amount, `Hoàn tiền phiếu ${rc.code}: ${f.reason}`);
      q.audit('pay_refund', 'refund', f.id, { voucher: v, amount: f.amount, adjustment_invoice: adj });
      return { voucher_no: v, adjustment_invoice_id: adj };
    });
    H.referralSyncReceipt?.(q, f.receipt_id);   // hoàn tiền: gỡ thưởng giới thiệu nếu còn gỡ được
    return out;
  });

  // ---------- QR, cấu hình, đối soát ngân hàng
  r.get(`${P}/settings`, CASH, () => ({
    invoice_symbol: H.getSetting(db, 'invoice_symbol', null), seller_name: H.getSetting(db, 'seller_name', null), seller_tax_code: H.getSetting(db, 'seller_tax_code', null),
    seller_address: H.getSetting(db, 'seller_address', null), facility_code: H.getSetting(db, 'facility_code', null), bank_accounts: H.getSetting(db, 'bank_accounts', []),
    invoice_mock_fail: H.getSetting(db, 'invoice_mock_fail', false), online_auto_invoice: H.getSetting(db, 'online_auto_invoice', false),
    auto_einvoice: H.getSetting(db, 'auto_einvoice', false), legal_finance: q_legal(), categories: H.CATEGORIES,
  }));
  const q_legal = () => ({ cashier_discount_max_pct: L.limits(require('../../core/legal').get()).cashierDiscountPct, note: 'Mặc định tạm; khai báo trong config/legal-params.json mục "finance" để thay đổi.' });
  r.put(`${P}/settings`, [...BOOK, 'admin'], (q) => {
    const b = q.body;
    if (b.auto_einvoice !== undefined && !q.user.isOwner) q.fail(403, 'Chỉ chủ phòng khám được bật/tắt tự động phát hành hóa đơn');
    for (const k of ['invoice_symbol', 'seller_name', 'seller_tax_code', 'seller_address', 'facility_code', 'invoice_mock_fail', 'online_auto_invoice', 'auto_einvoice']) if (b[k] !== undefined) H.setSetting(db, k, b[k]);
    if (b.invoice_symbol && !new RegExp(L.cfg(q.legal, 'e_invoice.symbol_pattern', L.DEFAULT_SYMBOL_PATTERN)).test(b.invoice_symbol)) q.fail(400, 'Ký hiệu hóa đơn dạng C26TAA (1 ký tự C/K, 2 số năm, T/D/L/M, 2 chữ)');
    if (b.bank_accounts !== undefined) {
      if (!Array.isArray(b.bank_accounts) || b.bank_accounts.some(a => !/^\d{6}$/.test(String(a.bin || '')) || !/^\d{4,19}$/.test(String(a.account || '')))) q.fail(400, 'Tài khoản ngân hàng cần bin (6 số) và account');
      H.setSetting(db, 'bank_accounts', b.bank_accounts);
    }
    q.audit('update', 'finance_settings', null, { keys: Object.keys(b) }); return { ok: true };
  });
  r.get(`${P}/receipts/:id/qr`, CASH, (q) => { ownRc(q, q.params.id);
    const rc = L.receiptState(db, Number(q.params.id)); if (!rc) q.fail(404, 'Không thấy phiếu thu');
    const banks = H.getSetting(db, 'bank_accounts', []); const bank = banks[Number(q.query.bank ?? 0)];
    if (!bank) q.fail(409, 'Chưa cấu hình tài khoản ngân hàng của phòng khám');
    const amount = q.query.amount ? posInt(q.fail, q.query.amount, 'Số tiền') : rc.outstanding;
    if (amount > rc.outstanding) q.fail(400, 'Số tiền vượt số còn phải thu');
    const content = rc.code.replace(/[^A-Za-z0-9]/g, '');
    return { payload: X.vietQr({ bin: bank.bin, account: bank.account, amount, content }), amount, content, bank: { bin: bank.bin, account: bank.account, name: bank.name }, mock: false };
  });
  // NT-2. Nhận biến động số dư, khớp theo mã phiếu trong nội dung.
  // (1) Webhook ngân hàng: chữ ký HMAC-SHA256 với bí mật từ biến môi trường FINANCE_BANK_WEBHOOK_SECRET -> ghi nhận ngay (nguồn tin cậy).
  // (2) Nhập tay (kế toán/quản lý): tạo khoản CHỜ ĐỐI SOÁT, người khác xác nhận.
  function recordBankTx(q, b, { trusted, source }) {
    const amount = posInt(q.fail, b.amount, 'Số tiền'), txRef = String(b.tx_ref || '').trim();
    if (!txRef) q.fail(400, 'Cần mã giao dịch ngân hàng');
    if (db.get('SELECT 1 FROM fin_bank_tx WHERE tx_ref = ?', txRef)) q.fail(409, 'Giao dịch đã ghi nhận');
    const norm = String(b.content || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    const out = db.tx(() => {
      const cand = db.all("SELECT id, code FROM fin_receipts WHERE status = 'active' ORDER BY id DESC LIMIT 2000").find(x => norm.includes(x.code.replace(/[^A-Za-z0-9]/g, '')));
      const shift = q.user ? openShiftOf(q) : null;
      let status = 'unmatched', rid = null, pid = null, pending = false;
      if (cand) {
        const st = L.receiptState(db, cand.id);
        if (amount <= st.collectable) {
          const p = addPayment(q, shift, cand.id, { method: 'qr', amount, ref_code: txRef }, { trusted });
          status = 'matched'; rid = cand.id; pid = p.id; pending = p.pending_recon;
        }
      }
      db.run('INSERT INTO fin_bank_tx(tx_ref, amount, content, account, occurred_at, status, receipt_id, payment_id, created_by, source) VALUES (?,?,?,?,?,?,?,?,?,?)',
        txRef, amount, b.content ?? null, b.account ?? null, b.occurred_at ?? nowLocal(), status, rid, pid, q.user?.id ?? null, source);
      q.audit('bank_tx', 'bank_transaction', txRef, { amount, status, source, pending_recon: pending });
      return { status, receipt_id: rid, pending_recon: pending };
    });
    if (out.receipt_id) {
      H.referralSyncReceipt?.(q, out.receipt_id);
      H.invoiceApi?.maybeAutoForReceipt?.(q, out.receipt_id, { trigger: 'bank_transaction' });
    }
    return out;
  }
  r.post(`${P}/bank-transactions`, BOOK, (q) => recordBankTx(q, q.body, { trusted: false, source: 'manual' }));
  const webhookCanonical = (b) => [b.tx_ref, b.amount, b.account ?? '', b.occurred_at ?? '', b.content ?? ''].join('|');
  r.post(`${P}/bank-webhook`, r.PUBLIC, (q) => {
    const secret = process.env.FINANCE_BANK_WEBHOOK_SECRET;
    if (!secret) q.fail(503, 'Webhook ngân hàng chưa được cấu hình (thiếu FINANCE_BANK_WEBHOOK_SECRET)');
    const sig = String(q.body.signature || '');
    const expect = crypto.createHmac('sha256', secret).update(webhookCanonical(q.body)).digest('hex');
    const a = Buffer.from(sig.toLowerCase()), e = Buffer.from(expect);
    if (a.length !== e.length || !crypto.timingSafeEqual(a, e)) { q.audit('bank_webhook_rejected', 'bank_transaction', String(q.body.tx_ref ?? ''), { ip: q.ip }); q.fail(401, 'Chữ ký không hợp lệ'); }
    const sys = { user: null, fail: q.fail, audit: q.audit, legal: q.legal, ip: q.ip };
    return recordBankTx(sys, q.body, { trusted: true, source: 'webhook' });
  });
  r.get(`${P}/bank-transactions`, CASH, (q) => {   // giao dịch chưa khớp phiếu nào chưa có chi nhánh: chỉ kế toán/quản lý/chủ thấy
    const sc = L.opScope(db, q, 'rc.branch_id'), wide = q.user.isOwner || q.user.roles.includes('accountant') || q.user.roles.includes('manager');
    return db.all(`SELECT b.* FROM fin_bank_tx b LEFT JOIN fin_receipts rc ON rc.id = b.receipt_id WHERE (? IS NULL OR b.status = ?)
      AND ((b.receipt_id IS NULL AND ?) OR (b.receipt_id IS NOT NULL AND ${sc.sql})) ORDER BY b.id DESC LIMIT 300`, q.query.status ?? null, q.query.status ?? null, wide ? 1 : 0, ...sc.params);
  });

  // ---------- Hàng chờ đối soát: chỉ kế toán/quản lý
  r.get(`${P}/reconciliation`, BOOK, (q) => {
    const st = q.query.status ?? 'pending';
    q.audit('view', 'reconciliation', null, { status: st });
    const sc = L.opScope(db, q, 'z.branch_id');
    return db.all(`SELECT * FROM (SELECT x.*, u.full_name entered_by_name, d.full_name decided_by_name,
        CASE x.kind WHEN 'payment' THEN p.amount ELSE a.amount END amount, p.receipt_id, p.method, rc.code receipt_code, a.patient_id advance_patient_id,
        CASE x.kind WHEN 'payment' THEN COALESCE(p.branch_id, 1) ELSE COALESCE(a.branch_id, 1) END branch_id
      FROM fin_recon x LEFT JOIN users u ON u.id = x.entered_by LEFT JOIN users d ON d.id = x.decided_by
      LEFT JOIN fin_payments p ON x.kind = 'payment' AND p.id = x.ref_id LEFT JOIN fin_receipts rc ON rc.id = p.receipt_id
      LEFT JOIN fin_advances a ON x.kind = 'advance' AND a.id = x.ref_id WHERE (? = 'all' OR x.status = ?)) z WHERE ${sc.sql} ORDER BY z.id DESC LIMIT 300`, st, st, ...sc.params);
  });
  r.post(`${P}/reconciliation/:id/confirm`, BOOK, (q) => decideRecon(q, 'confirmed'));
  r.post(`${P}/reconciliation/:id/reject`, BOOK, (q) => decideRecon(q, 'rejected'));

  H.addPayment = addPayment; H.receiptDetail = detail;
};
