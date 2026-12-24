// TC-28: bảng điều khiển tài chính (số liệu làm mới ≤ 1 phút) và thanh toán trực tuyến qua liên kết thanh toán có hạn.
// Cổng thanh toán là adapter MOCK: webhook có chữ ký HMAC (bí mật lấy từ FINANCE_PAYGATE_SECRET), không gọi mạng thật.
// Cần đăng ký với cổng thanh toán/ví điện tử (VNPay, MoMo, ZaloPay, ngân hàng) để có trang thanh toán thật.
const crypto = require('node:crypto');

module.exports = function (r, ctx, H) {
  const { db, L, CASH } = H;
  const { nowLocal, posInt } = L;
  const P = '/api/finance';
  const hashToken = (t) => crypto.createHash('sha256').update(String(t)).digest('hex');
  const ttlMinutes = (legal) => L.cfg(legal, 'finance.pay_link_ttl_minutes', 30);   // hạn dùng liên kết thanh toán (chính sách nội bộ)
  const minuteStamp = (d = new Date()) => { const p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`; };
  const linkView = (l) => ({ id: l.id, receipt_id: l.receipt_id, amount: l.amount, status: l.status === 'pending' && l.expires_at < nowLocal() ? 'expired' : l.status, provider: l.provider,
    expires_at: l.expires_at, created_at: l.created_at, paid_at: l.paid_at, tx_ref: l.tx_ref, order_ref: 'PL' + l.id, auto_invoice_id: l.auto_invoice_id, note: l.note });
  const ownRc = (q, id) => { const b = db.get('SELECT branch_id FROM fin_receipts WHERE id = ?', Number(id)); if (!b) q.fail(404, 'Không thấy phiếu thu'); if (!L.opHas(db, q, b.branch_id)) q.fail(403, 'Phiếu thu thuộc chi nhánh/khu vực khác'); };

  // ---------- liên kết thanh toán
  r.post(`${P}/receipts/:id/pay-link`, CASH, (q) => {
    const id = Number(q.params.id); ownRc(q, id);
    const rc = L.receiptState(db, id);
    if (rc.state === 'cancelled') q.fail(409, 'Phiếu thu đã hủy');
    if (rc.collectable <= 0) q.fail(409, 'Phiếu không còn khoản nào cần thu');
    const amount = q.body.amount == null ? rc.collectable : posInt(q.fail, q.body.amount, 'Số tiền');
    if (amount > rc.collectable) q.fail(400, `Số tiền vượt số còn phải thu (${rc.collectable})`);
    const ttl = q.body.ttl_minutes == null ? ttlMinutes(q.legal) : Number(q.body.ttl_minutes);
    if (!Number.isInteger(ttl) || ttl < 1 || ttl > 7 * 24 * 60) q.fail(400, 'Hạn dùng liên kết 1..10080 phút');
    const token = crypto.randomBytes(24).toString('base64url');
    const lid = db.run('INSERT INTO fin_pay_links(token_hash, receipt_id, amount, status, provider, expires_at, created_by, created_at) VALUES (?,?,?,?,?,?,?,?)',
      hashToken(token), id, amount, 'pending', 'mock', minuteStamp(new Date(Date.now() + ttl * 60000)), q.user.id, nowLocal()).id;
    q.audit('create', 'pay_link', lid, { receipt: rc.code, amount, ttl });
    // token chỉ hiện một lần (chỉ lưu băm). Trang thanh toán thật do cổng thanh toán dựng; đây trả đường dẫn tra cứu công khai.
    return { id: lid, token, pay_path: `${P}/pay/${token}`, order_ref: 'PL' + lid, amount, expires_at: db.get('SELECT expires_at FROM fin_pay_links WHERE id = ?', lid).expires_at, provider: 'mock' };
  });
  r.get(`${P}/receipts/:id/pay-links`, CASH, (q) => { ownRc(q, q.params.id); return db.all('SELECT * FROM fin_pay_links WHERE receipt_id = ? ORDER BY id DESC', Number(q.params.id)).map(linkView); });
  r.post(`${P}/pay-links/:id/cancel`, CASH, (q) => {
    const l = db.get('SELECT * FROM fin_pay_links WHERE id = ?', Number(q.params.id)) || q.fail(404, 'Không thấy liên kết');
    ownRc(q, l.receipt_id);
    if (l.status !== 'pending') q.fail(409, 'Liên kết không còn ở trạng thái chờ');
    db.run("UPDATE fin_pay_links SET status = 'cancelled' WHERE id = ?", l.id); q.audit('cancel', 'pay_link', l.id); return { ok: true };
  });
  // Người bệnh mở liên kết: chỉ thấy số tiền và mã phiếu, không lộ dữ liệu khác. Token 192 bit, chỉ lưu băm.
  r.get(`${P}/pay/:token`, r.PUBLIC, (q) => {
    const l = db.get('SELECT * FROM fin_pay_links WHERE token_hash = ?', hashToken(q.params.token));
    if (!l) q.fail(404, 'Liên kết không tồn tại');
    const v = linkView(l), rc = db.get('SELECT code FROM fin_receipts WHERE id = ?', l.receipt_id);
    return { status: v.status, amount: l.amount, receipt_code: rc?.code ?? null, expires_at: l.expires_at, order_ref: v.order_ref };
  });

  // Ghi nhận thanh toán thành công của một liên kết (dùng chung cho webhook và giả lập).
  function settle(sys, l, txRef) {
    if (db.get("SELECT 1 FROM fin_pay_links WHERE tx_ref = ? AND status = 'paid'", txRef)) sys.fail(409, 'Mã giao dịch đã được ghi nhận');
    let res;
    db.tx(() => {
      const fresh = db.get('SELECT * FROM fin_pay_links WHERE id = ?', l.id);
      if (fresh.status !== 'pending') sys.fail(409, 'Liên kết đã được xử lý');
      if (fresh.expires_at < nowLocal()) sys.fail(409, 'Liên kết đã hết hạn');
      const rc = L.receiptState(db, fresh.receipt_id);
      if (rc.state === 'cancelled') sys.fail(409, 'Phiếu thu đã hủy');
      if (fresh.amount > rc.collectable) sys.fail(409, 'Phiếu không còn đủ số tiền cần thu');
      const pay = H.addPayment(sys, null, fresh.receipt_id, { method: 'transfer', amount: fresh.amount, ref_code: txRef, bank: 'ONLINE' }, { trusted: true });
      db.run("UPDATE fin_pay_links SET status = 'paid', paid_at = ?, tx_ref = ?, payment_id = ? WHERE id = ?", nowLocal(), txRef, pay.id, fresh.id);
      sys.audit('pay_link_paid', 'receipt', fresh.receipt_id, { link: fresh.id, amount: fresh.amount, tx_ref: txRef });
      res = { link_id: fresh.id, receipt_id: fresh.receipt_id, payment_id: pay.id, voucher_no: pay.voucher_no, amount: fresh.amount };
    });
    H.referralSyncReceipt?.(sys, res.receipt_id);   // người giới thiệu (CRM): khách mới trả đủ qua liên kết
    // Hóa đơn tự động (nếu cấu hình bật và gói có hóa đơn điện tử): làm sau khi tiền đã ghi nhận; lỗi hóa đơn không làm mất khoản thu.
    res.invoice = null;
    if (H.getSetting(db, 'online_auto_invoice', false) && ctx.hasFeature('einvoice')) {
      try {
        const rcRow = db.get('SELECT branch_id FROM fin_receipts WHERE id = ?', res.receipt_id);
        const inv = H.invoiceApi.autoForReceipt({ ...sys, user: { id: null, branch_id: rcRow.branch_id, roles: [] } }, res.receipt_id);
        if (inv) { res.invoice = inv; db.run('UPDATE fin_pay_links SET auto_invoice_id = ? WHERE id = ?', inv.id, res.link_id); }
      } catch (e) { res.invoice_error = e.message; db.run('UPDATE fin_pay_links SET note = ? WHERE id = ?', `Chưa phát hành được hóa đơn tự động: ${e.message}`.slice(0, 300), res.link_id); }
    }
    return res;
  }
  const sysOf = (q) => ({ user: null, fail: q.fail, audit: q.audit, legal: q.legal, ip: q.ip });

  const canonical = (b) => [b.order_ref, b.tx_ref, b.amount, b.status].join('|');
  r.post(`${P}/pay-webhook`, r.PUBLIC, (q) => {   // cổng thanh toán gọi khi giao dịch xong: HMAC-SHA256 trên order_ref|tx_ref|amount|status
    const secret = process.env.FINANCE_PAYGATE_SECRET;
    if (!secret) q.fail(503, 'Cổng thanh toán chưa được cấu hình (thiếu FINANCE_PAYGATE_SECRET)');
    const b = q.body || {}, sig = Buffer.from(String(b.signature || '').toLowerCase()), exp = Buffer.from(crypto.createHmac('sha256', secret).update(canonical(b)).digest('hex'));
    if (sig.length !== exp.length || !crypto.timingSafeEqual(sig, exp)) { q.audit('pay_webhook_rejected', 'pay_link', String(b.order_ref ?? ''), { ip: q.ip }); q.fail(401, 'Chữ ký không hợp lệ'); }
    const m = /^PL(\d+)$/.exec(String(b.order_ref || '')); if (!m) q.fail(400, 'order_ref không hợp lệ');
    const l = db.get('SELECT * FROM fin_pay_links WHERE id = ?', Number(m[1])) || q.fail(404, 'Không thấy liên kết');
    const txRef = String(b.tx_ref || '').trim(); if (!txRef) q.fail(400, 'Thiếu tx_ref');
    if (b.status !== 'success') return { ok: true, ignored: true };
    if (Number(b.amount) !== l.amount) { q.audit('pay_webhook_amount_mismatch', 'pay_link', l.id, { expected: l.amount, got: b.amount }); q.fail(409, 'Số tiền không khớp liên kết'); }
    return { ok: true, ...settle(sysOf(q), l, txRef) };
  });
  // Giả lập thanh toán thành công (chỉ chế độ mock): để kiểm thử/trình diễn khi chưa có cổng thật. Tắt khi FINANCE_PAYGATE_MODE=live.
  r.post(`${P}/pay-links/:id/simulate`, CASH, (q) => {
    if (process.env.FINANCE_PAYGATE_MODE === 'live') q.fail(403, 'Đang ở chế độ cổng thanh toán thật: không giả lập');
    const l = db.get('SELECT * FROM fin_pay_links WHERE id = ?', Number(q.params.id)) || q.fail(404, 'Không thấy liên kết');
    ownRc(q, l.receipt_id);
    return { ok: true, mock: true, ...settle({ user: null, fail: q.fail, audit: q.audit, legal: q.legal, ip: q.ip }, l, `MOCKPAY-${l.id}-${Date.now()}`) };
  });

  // ---------- bảng điều khiển (làm mới tối đa 1 phút: tính trực tiếp mỗi lần gọi, giao diện tự gọi lại sau 30 giây)
  r.get(`${P}/dashboard`, H.REPORT, (q) => {
    const today = L.today();
    const rcs = L.reportScope(db, q, 'branch_id'), rcr = L.reportScope(db, q, 'r.branch_id');
    q.audit('report', 'finance_dashboard', null, { region_id: q.query.region_id ?? null, branch_id: q.query.branch_id ?? null });
    const rev = db.get(`SELECT COUNT(*) n, COALESCE(SUM(patient_due + bhyt_pay + third_pay),0) total, COALESCE(SUM(patient_due),0) patient FROM fin_receipts WHERE status = 'active' AND substr(created_at,1,10) = ? AND ${rcs.sql}`, today, ...rcs.params);
    const byMethod = db.all(`SELECT method, kind, COUNT(*) n, COALESCE(SUM(amount),0) total FROM fin_payments WHERE substr(created_at,1,10) = ? AND ${L.PAY_OK} AND ${rcs.sql} GROUP BY method, kind ORDER BY method`, today, ...rcs.params);
    const collected = byMethod.filter(x => x.kind === 'pay').reduce((a, x) => a + x.total, 0), refunded = -byMethod.filter(x => x.kind === 'refund').reduce((a, x) => a + x.total, 0);
    const shifts = db.all(`SELECT s.id, s.counter, s.opened_at, s.branch_id, u.full_name cashier_name FROM fin_shifts s JOIN users u ON u.id = s.cashier_id WHERE s.status = 'open' AND ${L.reportScope(db, q, 's.branch_id').sql} ORDER BY s.id`, ...L.reportScope(db, q, 's.branch_id').params)
      .map(s => ({ ...s, cash_balance: L.cashBalance(db, s.counter) }));
    const debts = db.all(`SELECT id FROM fin_receipts WHERE status = 'active' AND debt_flag = 1 AND ${rcs.sql}`, ...rcs.params).map(x => L.receiptState(db, x.id)).filter(s => s.outstanding > 0);
    const pendingRecon = db.get(`SELECT COUNT(*) n FROM fin_recon x LEFT JOIN fin_payments p ON x.kind = 'payment' AND p.id = x.ref_id WHERE x.status = 'pending' AND x.kind = 'payment' AND ${L.reportScope(db, q, 'p.branch_id').sql}`, ...L.reportScope(db, q, 'p.branch_id').params).n;
    const cod = db.get(`SELECT COUNT(*) n, COALESCE(SUM(amount),0) total FROM cod_handovers WHERE status = 'submitted' AND ${rcs.sql}`, ...rcs.params);
    const links = db.get(`SELECT COUNT(*) n, COALESCE(SUM(l.amount),0) total FROM fin_pay_links l JOIN fin_receipts r ON r.id = l.receipt_id WHERE l.status = 'pending' AND l.expires_at >= ? AND ${rcr.sql}`, nowLocal(), ...rcr.params);
    const trend = db.all(`SELECT substr(created_at,1,10) day, COALESCE(SUM(patient_due + bhyt_pay + third_pay),0) total FROM fin_receipts WHERE status = 'active' AND substr(created_at,1,10) > date(?, '-7 day') AND ${rcs.sql} GROUP BY day ORDER BY day`, today, ...rcs.params);
    return { generated_at: nowLocal(), refresh_seconds: 30, date: today, revenue_today: rev.total, patient_due_today: rev.patient, receipts_today: rev.n, collected_today: collected, refunded_today: refunded,
      by_method: byMethod, cash_in_drawers: shifts.reduce((a, s) => a + s.cash_balance, 0), open_shifts: shifts, debt_total: debts.reduce((a, s) => a + s.outstanding, 0), debt_count: debts.length,
      pending_recon: pendingRecon, cod_pending: cod, pay_links_pending: links, trend, ...L.reportChoices(db, q) };
  }, { feature: 'reports' });
};
