// Hóa đơn điện tử (mock). Căn cứ hiện hành: NĐ 254/2026/NĐ-CP và TT 91/2026/TT-BTC (hiệu lực 01/07/2026, thay NĐ 123/2020, NĐ 70/2025, TT 32/2025).
// CẤU TRÚC XML/ký hiệu vẫn theo mẫu cũ (NĐ 123/TT 78): CHƯA đối chiếu được đặc tả XML chính thức của cơ quan thuế theo NĐ 254/TT 91.
// Hóa đơn đã phát hành không sửa; chỉ thay thế / điều chỉnh / hủy kèm lý do và biên bản.
module.exports = function (r0, ctx, H) {
  const { db, L, CASH, BOOK } = H;
  // Mọi route hóa đơn điện tử thuộc tính năng gói "einvoice" (thu tiền, phiếu thu KHÔNG gắn tính năng nào).
  const EF = { feature: 'einvoice' };
  const r = { get: (p, roles, fn) => r0.get(p, roles, fn, EF), post: (p, roles, fn) => r0.post(p, roles, fn, EF), put: (p, roles, fn) => r0.put(p, roles, fn, EF), del: r0.del, ANY: r0.ANY, PUBLIC: r0.PUBLIC };
  const { nowLocal, today, isMgr } = L;
  const X = require('./xml');
  const P = '/api/finance';

  const symbolNow = () => H.getSetting(db, 'invoice_symbol', null) || `C${today().slice(2, 4)}TAA`;
  const seller = () => {
    const b = db.get('SELECT * FROM branches WHERE id = 1') || {};
    return { name: H.getSetting(db, 'seller_name', null) || b.name, tax: H.getSetting(db, 'seller_tax_code', null) || b.tax_code, address: H.getSetting(db, 'seller_address', null) || b.address };
  };
  const vatSplit = (amount, rate) => rate ? Math.round(amount * rate / (1 + rate)) : 0;   // giá đã gồm VAT (giả định, xem tài liệu)
  const linesOf = (id) => db.all('SELECT * FROM fin_invoice_lines WHERE invoice_id = ? ORDER BY stt', id);
  const getInv = (q, id) => {
    const inv = db.get('SELECT * FROM fin_invoices WHERE id = ?', Number(id)) || q.fail(404, 'Không thấy hóa đơn');
    if (!L.opHas(db, q, inv.branch_id)) q.fail(403, 'Hóa đơn thuộc chi nhánh/khu vực khác');
    return inv;
  };

  function payMethodOf(receiptId) {
    const ms = db.all("SELECT DISTINCT method FROM fin_payments WHERE receipt_id = ? AND kind = 'pay'", receiptId).map(x => x.method === 'advance' ? 'cash' : x.method);
    const set = [...new Set(ms.map(m => m === 'cash' ? 'cash' : 'transfer'))];
    return set.length > 1 ? 'mixed' : set[0] || 'cash';
  }
  const validateBuyer = (q, b) => {
    if (b.buyer_tax_code && !new RegExp(L.cfg(q.legal, 'e_invoice.tax_code_pattern', L.DEFAULT_TAX_PATTERN)).test(String(b.buyer_tax_code))) q.fail(400, 'Mã số thuế người mua phải gồm 10 hoặc 13 số');
    if (b.buyer_email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(b.buyer_email)) q.fail(400, 'Email người mua không hợp lệ');
  };

  function createDraft(q, o) {
    const s = seller();
    const id = db.run(`INSERT INTO fin_invoices(receipt_id, form_no, symbol, kind, ref_invoice_id, ref_symbol, ref_number, ref_date, reason, minutes, state,
      seller_name, seller_tax_code, seller_address, buyer_name, buyer_org, buyer_tax_code, buyer_address, buyer_email, payment_method, created_by, branch_id, source, source_id)
      VALUES (?,?,?,?,?,?,?,?,?,?,'draft',?,?,?,?,?,?,?,?,?,?,?,?,?)`, o.receipt_id ?? null, '1', symbolNow(), o.kind || 'original', o.ref?.id ?? null, o.ref?.symbol ?? null, o.ref?.number ?? null,
      o.ref?.issued_at?.slice(0, 10) ?? null, o.reason ?? null, o.minutes ?? null, s.name, s.tax, s.address, o.buyer_name, o.buyer_org ?? null, o.buyer_tax_code ?? null, o.buyer_address ?? null,
      o.buyer_email ?? null, o.payment_method ?? 'cash', q.user.id, o.branch_id ?? q.user.branch_id ?? 1, o.source ?? null, o.source_id ?? null).id;
    setLines(id, o.lines);
    return id;
  }
  function setLines(id, lines) {
    db.run('DELETE FROM fin_invoice_lines WHERE invoice_id = ?', id);
    let total = 0, vat = 0;
    lines.forEach((l, i) => {
      const v = l.vat_amount ?? vatSplit(l.amount, l.vat_rate);
      db.run('INSERT INTO fin_invoice_lines(invoice_id, stt, line_type, name, unit, qty, unit_price, amount, vat_rate, vat_amount) VALUES (?,?,?,?,?,?,?,?,?,?)',
        id, i + 1, l.line_type || 'goods', l.name, l.unit ?? null, l.qty ?? 1, l.unit_price ?? l.amount, l.amount, l.vat_rate ?? null, v);
      total += l.amount; vat += v;
    });
    db.run('UPDATE fin_invoices SET total = ?, vat_amount = ? WHERE id = ?', total, vat, id);
  }
  function runProvider(id) {
    const inv = db.get('SELECT * FROM fin_invoices WHERE id = ?', id), lines = linesOf(id);
    const pban = L.cfg(require('../../core/legal').get(), 'e_invoice.xml_version', L.DEFAULT_XML_VERSION);
    const res = X.invoiceProvider.issue(inv, lines, { fail: !!H.getSetting(db, 'invoice_mock_fail', false), pban });
    if (res.ok) db.run("UPDATE fin_invoices SET provider_status='accepted', provider_attempts = provider_attempts + 1, provider_error = NULL, cqt_code=?, lookup_code=?, xml=? WHERE id=?", res.cqt_code, res.lookup_code, res.xml, id);
    else db.run("UPDATE fin_invoices SET provider_status='pending_retry', provider_attempts = provider_attempts + 1, provider_error=?, xml=? WHERE id=?", res.error, X.invoiceXml(inv, lines, { pban }), id);
    return res.ok;
  }
  function issue(q, id) {
    const inv = getInv(q, id);
    if (inv.number != null) q.fail(409, 'Hóa đơn đã phát hành');
    if (inv.kind === 'original' && inv.receipt_id && L.receiptState(db, inv.receipt_id).state !== 'paid') q.fail(409, 'Phiếu thu chưa thanh toán/đối soát đủ: không phát hành hóa đơn');
    if (!inv.seller_tax_code) q.fail(409, 'Chưa khai báo mã số thuế người bán (Cấu hình hoặc branches.tax_code)');
    if (!inv.buyer_name) q.fail(400, 'Thiếu tên người mua');
    if (!new RegExp(L.cfg(q.legal, 'e_invoice.symbol_pattern', L.DEFAULT_SYMBOL_PATTERN)).test(inv.symbol)) q.fail(400, 'Ký hiệu hóa đơn không hợp lệ');
    const n = L.nextNumber(db, 'HD:' + inv.symbol);   // số liên tục theo ký hiệu
    db.run("UPDATE fin_invoices SET number = ?, issued_at = ?, state = 'issued' WHERE id = ?", n, nowLocal(), id);
    const ok = runProvider(id);
    q.audit('issue', 'invoice', id, { symbol: inv.symbol, number: n, provider_ok: ok });
    return n;
  }
  function originalLines(rc) {
    const lines = db.all('SELECT * FROM fin_receipt_items WHERE receipt_id = ? AND patient_amount > 0 ORDER BY id', rc.id)
      .map(i => ({ name: i.name, unit: i.unit, qty: i.qty, unit_price: i.patient_amount / i.qty, amount: i.patient_amount, vat_rate: i.vat_rate }));
    if (rc.discount > 0) lines.push({ line_type: 'discount', name: `Chiết khấu: ${rc.discount_reason}`, qty: 1, unit_price: -rc.discount, amount: -rc.discount, vat_rate: null, vat_amount: 0 });
    return lines;
  }

  // Tự phát hành hóa đơn cho phiếu đã thanh toán đủ (thanh toán online, TC-28). sys = { user: { id: null, branch_id }, fail, audit, legal }.
  function autoForReceipt(sys, rcId) {
    const rc = L.receiptState(db, rcId);
    if (!rc || rc.state !== 'paid' || rc.pending_recon > 0 || rc.patient_due <= 0) return null;
    if (db.get("SELECT 1 FROM fin_invoices WHERE receipt_id = ? AND kind = 'original' AND state IN ('draft','issued')", rc.id)) return null;
    const pt = db.get('SELECT full_name, address FROM patients WHERE id = ?', rc.patient_id);
    return db.tx(() => {
      const id = createDraft(sys, { receipt_id: rc.id, branch_id: rc.branch_id, buyer_name: pt.full_name, buyer_address: pt.address, payment_method: payMethodOf(rc.id), lines: originalLines(rc) });
      const number = issue(sys, id);
      sys.audit('create', 'invoice', id, { receipt: rc.code, auto: 'online_payment' });
      return { id, number };
    });
  }
  H.invoiceApi = { createDraft, issue, autoForReceipt };   // dùng cho hóa đơn công ty (extras.js) và thanh toán online (online.js)

  // ---- Dịch vụ cho module khác: ctx.services.einvoice.issueExternal (đơn của đối tác mua thuốc, bán lẻ ngoài phiếu thu).
  // Tài chính chỉ xuất hóa đơn và ghi nhận tiền thu; công nợ đối tác do dược quản lý. Dùng adapter hóa đơn điện tử hiện có (mock).
  // Giá `price` coi là ĐÃ GỒM VAT (cùng quy ước giá bán thuốc/dịch vụ của phòng khám); vat_rate null = không chịu thuế.
  // Gọi lặp với cùng (source, source_id) trả lại hóa đơn cũ (idempotent), không phát hành lần hai.
  const inTx = (fn) => (db.raw?.isTransaction ? fn() : db.tx(fn));
  function issueExternal(q, o) {
    if (!ctx.hasFeature('einvoice')) q.fail(402, 'Gói thuê bao hiện tại chưa có tính năng hóa đơn điện tử', { feature: 'einvoice' });
    if (!o || !/^[a-z_]{1,30}$/.test(String(o.source || ''))) q.fail(400, 'Cần source (vd. partner_order)');
    const sid = Number(o.source_id); if (!Number.isInteger(sid) || sid <= 0) q.fail(400, 'Cần source_id là số nguyên dương');
    const b = o.buyer || {};
    if (!String(b.name || '').trim()) q.fail(400, 'Thiếu tên người mua');
    validateBuyer(q, { buyer_tax_code: b.tax_code, buyer_email: b.email });
    if (!Array.isArray(o.lines) || !o.lines.length || o.lines.length > 200) q.fail(400, 'Cần 1..200 dòng hàng');
    const lines = o.lines.map((l, i) => {
      const qty = Number(l.qty), price = Number(l.price ?? l.unit_price), rate = l.vat_rate == null ? null : Number(l.vat_rate);   // price (hoặc unit_price); amount (nếu có) là thành tiền đã trừ chiết khấu
      if (!String(l.name || '').trim()) q.fail(400, `Dòng ${i + 1}: thiếu tên hàng`);
      if (!(qty > 0) || !(price >= 0)) q.fail(400, `Dòng ${i + 1}: số lượng phải > 0 và đơn giá ≥ 0`);
      if (rate != null && !(rate >= 0 && rate <= 1)) q.fail(400, `Dòng ${i + 1}: thuế suất trong khoảng 0..1`);
      const amount = l.amount == null ? Math.round(qty * price) : Math.round(Number(l.amount));
      if (!Number.isFinite(amount) || amount < 0) q.fail(400, `Dòng ${i + 1}: thành tiền không hợp lệ`);
      return { name: String(l.name).trim(), unit: l.unit ?? null, qty, unit_price: price, amount, vat_rate: rate };
    });
    const pay = o.payment || null;
    if (pay) {
      if (!['transfer', 'qr', 'cash'].includes(pay.method)) q.fail(400, 'payment.method: transfer | qr | cash');
      if (!Number.isInteger(pay.amount) || pay.amount <= 0) q.fail(400, 'payment.amount phải là số nguyên VND > 0');
      if (pay.method !== 'cash' && !String(pay.ref || '').trim()) q.fail(400, 'Chuyển khoản cần payment.ref (mã giao dịch ngân hàng)');
    }
    const old = db.get("SELECT id, state, number, symbol, provider_status, lookup_code, total FROM fin_invoices WHERE source = ? AND source_id = ? AND kind = 'original' AND state IN ('draft','issued') ORDER BY id LIMIT 1", o.source, sid);
    if (old) return { invoice_id: old.id, status: old.state, number: old.number, symbol: old.symbol, provider_status: old.provider_status, lookup_code: old.lookup_code, existing: true };
    return inTx(() => {
      const branch = Number(o.branch_id) || q.user.branch_id || 1;
      const id = createDraft(q, { branch_id: branch, source: o.source, source_id: sid, buyer_name: String(b.name).trim(), buyer_tax_code: b.tax_code || null, buyer_address: b.address || null,
        buyer_email: b.email || null, payment_method: pay ? (pay.method === 'cash' ? 'cash' : 'transfer') : 'transfer', lines });
      const number = issue(q, id);
      const inv = db.get('SELECT state, total, provider_status, lookup_code, symbol FROM fin_invoices WHERE id = ?', id);
      let cashbook = null;
      if (pay) {   // ghi nhận tiền thu: chuyển khoản vào sổ tiền gửi; tiền mặt cần ca đang mở của người gọi
        if (pay.amount > inv.total) q.fail(400, 'Số tiền thu vượt tổng hóa đơn');
        const shift = pay.method === 'cash' ? (db.get("SELECT * FROM fin_shifts WHERE cashier_id = ? AND status = 'open'", q.user.id) || q.fail(409, 'Thu tiền mặt cần mở ca thu ngân')) : null;
        const e = L.cbEntry(db, q.fail, { kind: 'thu', fund: pay.method === 'cash' ? 'cash' : 'bank', counter: shift?.counter || 'Q1', category: 'thu_doi_tac', amount: pay.amount,
          ref_type: 'invoice', ref_id: id, shift_id: shift?.id ?? null, memo: `Thu tiền hóa đơn ${inv.symbol}-${number} (${o.source} #${sid}) ${pay.ref || ''}`.trim(), user_id: q.user.id, branch_id: branch });
        cashbook = e.code;
      }
      q.audit('issue_external', 'invoice', id, { source: o.source, source_id: sid, total: inv.total, number, cashbook });
      return { invoice_id: id, status: inv.state, number, symbol: inv.symbol, provider_status: inv.provider_status, lookup_code: inv.lookup_code, total: inv.total, cashbook, existing: false };
    });
  }
  ctx.services.einvoice = { issueExternal };
  r.post(`${P}/invoices`, CASH, (q) => {
    const b = q.body, rc = L.receiptState(db, Number(b.receipt_id)); if (!rc) q.fail(404, 'Không thấy phiếu thu');
    if (!L.opHas(db, q, rc.branch_id)) q.fail(403, 'Phiếu thu thuộc chi nhánh/khu vực khác');
    if (rc.pending_recon > 0) q.fail(409, 'Phiếu còn khoản chuyển khoản/QR chưa đối soát: chưa được xuất hóa đơn "đã thanh toán"');
    if (rc.state !== 'paid') q.fail(409, 'Chỉ xuất hóa đơn cho phiếu thu đã thanh toán đủ');
    if (rc.patient_due <= 0) q.fail(409, 'Phiếu không có phần người bệnh phải trả');
    if (db.get("SELECT 1 FROM fin_invoices WHERE receipt_id = ? AND kind = 'original' AND state IN ('draft','issued')", rc.id)) q.fail(409, 'Phiếu đã có hóa đơn');
    validateBuyer(q, b);
    return db.tx(() => {
      const pt = db.get('SELECT full_name, address FROM patients WHERE id = ?', rc.patient_id);
      const id = createDraft(q, { receipt_id: rc.id, branch_id: rc.branch_id, buyer_name: b.buyer_name || pt.full_name, buyer_org: b.buyer_org, buyer_tax_code: b.buyer_tax_code, buyer_address: b.buyer_address || pt.address,
        buyer_email: b.buyer_email, payment_method: payMethodOf(rc.id), lines: originalLines(rc) });
      q.audit('create', 'invoice', id, { receipt: rc.code });
      const number = b.issue === false ? null : issue(q, id);
      return { id, number, symbol: symbolNow() };
    });
  });
  r.put(`${P}/invoices/:id`, CASH, (q) => {
    const inv = getInv(q, q.params.id); if (inv.number != null) q.fail(409, 'Hóa đơn đã phát hành không được sửa: dùng thay thế/điều chỉnh/hủy');
    validateBuyer(q, q.body);
    for (const k of ['buyer_name', 'buyer_org', 'buyer_tax_code', 'buyer_address', 'buyer_email']) if (q.body[k] !== undefined) db.run(`UPDATE fin_invoices SET ${k} = ? WHERE id = ?`, q.body[k], inv.id);
    q.audit('update', 'invoice', inv.id, q.body); return { ok: true };
  });
  r.post(`${P}/invoices/:id/issue`, CASH, (q) => { const id = Number(q.params.id); return db.tx(() => ({ number: issue(q, id) })); });
  r.post(`${P}/invoices/:id/retry`, CASH, (q) => {
    const inv = getInv(q, q.params.id); if (inv.provider_status !== 'pending_retry') q.fail(409, 'Hóa đơn không ở hàng đợi thử lại');
    const ok = runProvider(inv.id); q.audit('retry', 'invoice', inv.id, { ok }); return { ok, provider_status: db.get('SELECT provider_status FROM fin_invoices WHERE id = ?', inv.id).provider_status };
  });
  r.post(`${P}/invoices/retry-all`, BOOK, (q) => {
    const ids = db.all("SELECT id FROM fin_invoices WHERE provider_status = 'pending_retry'").map(x => x.id);
    const res = ids.map(id => runProvider(id)); q.audit('retry_all', 'invoice', null, { n: ids.length }); return { retried: ids.length, accepted: res.filter(Boolean).length };
  });
  const needDoc = (q) => {
    if (String(q.body.reason || '').trim().length < 5) q.fail(400, 'Cần nêu lý do');
    if (String(q.body.minutes || '').trim().length < 10) q.fail(400, 'Cần nội dung biên bản thỏa thuận giữa hai bên (tối thiểu 10 ký tự)');
  };
  const mustBeIssued = (q, inv) => { if (inv.number == null || inv.state !== 'issued') q.fail(409, 'Chỉ áp dụng cho hóa đơn đã phát hành và còn hiệu lực'); };
  r.post(`${P}/invoices/:id/replace`, BOOK, (q) => {
    const inv = getInv(q, q.params.id); mustBeIssued(q, inv); needDoc(q); validateBuyer(q, q.body);
    if (inv.kind === 'adjustment') q.fail(400, 'Không thay thế hóa đơn điều chỉnh');
    return db.tx(() => {
      const id = createDraft(q, { receipt_id: inv.receipt_id, branch_id: inv.branch_id, source: inv.source, source_id: inv.source_id, kind: 'replacement', ref: inv, reason: q.body.reason, minutes: q.body.minutes,
        buyer_name: q.body.buyer_name ?? inv.buyer_name, buyer_org: q.body.buyer_org ?? inv.buyer_org, buyer_tax_code: q.body.buyer_tax_code ?? inv.buyer_tax_code,
        buyer_address: q.body.buyer_address ?? inv.buyer_address, buyer_email: q.body.buyer_email ?? inv.buyer_email, payment_method: inv.payment_method,
        lines: linesOf(inv.id).map(l => ({ line_type: l.line_type, name: l.name, unit: l.unit, qty: l.qty, unit_price: l.unit_price, amount: l.amount, vat_rate: l.vat_rate, vat_amount: l.vat_amount })) });
      const n = issue(q, id);
      db.run("UPDATE fin_invoices SET state = 'replaced' WHERE id = ?", inv.id);
      db.run('INSERT INTO fin_invoice_events(invoice_id, action, reason, minutes, by_user) VALUES (?,?,?,?,?)', inv.id, 'replaced', q.body.reason, q.body.minutes, q.user.id);
      q.audit('replace', 'invoice', inv.id, { new_invoice: id, reason: q.body.reason }); return { id, number: n };
    });
  });
  function adjust(q, inv, lines, reason, minutes) {
    const id = createDraft(q, { receipt_id: inv.receipt_id, branch_id: inv.branch_id, source: inv.source, source_id: inv.source_id, kind: 'adjustment', ref: inv, reason, minutes, buyer_name: inv.buyer_name, buyer_org: inv.buyer_org,
      buyer_tax_code: inv.buyer_tax_code, buyer_address: inv.buyer_address, buyer_email: inv.buyer_email, payment_method: inv.payment_method, lines });
    const n = issue(q, id);
    db.run('INSERT INTO fin_invoice_events(invoice_id, action, reason, minutes, by_user) VALUES (?,?,?,?,?)', inv.id, 'adjusted', reason, minutes, q.user.id);
    return { id, number: n };
  }
  r.post(`${P}/invoices/:id/adjust`, BOOK, (q) => {
    const inv = getInv(q, q.params.id); mustBeIssued(q, inv); needDoc(q);
    const raw = q.body.lines || (q.body.amount != null ? [{ name: q.body.name || 'Điều chỉnh giá trị hóa đơn', amount: q.body.amount }] : []);
    if (!raw.length || raw.some(l => !Number.isInteger(l.amount) || l.amount === 0 || !l.name)) q.fail(400, 'Dòng điều chỉnh cần tên và số tiền nguyên khác 0 (âm = giảm)');
    return db.tx(() => {
      const res = adjust(q, inv, raw.map(l => ({ name: l.name, amount: l.amount, qty: 1, unit_price: l.amount, vat_rate: null, vat_amount: 0 })), q.body.reason, q.body.minutes);
      q.audit('adjust', 'invoice', inv.id, { new_invoice: res.id }); return res;
    });
  });
  H.autoAdjust = (q, invId, amount, reason) => {   // hoàn tiền -> hóa đơn điều chỉnh giảm tương ứng
    const inv = db.get('SELECT * FROM fin_invoices WHERE id = ?', invId);
    return adjust(q, inv, [{ name: 'Điều chỉnh giảm do hoàn tiền', amount: -amount, qty: 1, unit_price: -amount, vat_rate: null, vat_amount: 0 }], reason, `Biên bản điều chỉnh tự động theo yêu cầu hoàn tiền đã duyệt: ${reason}`).id;
  };
  r.post(`${P}/invoices/:id/cancel`, BOOK, (q) => {
    const inv = getInv(q, q.params.id); mustBeIssued(q, inv); needDoc(q);
    db.run("UPDATE fin_invoices SET state = 'cancelled' WHERE id = ?", inv.id);
    db.run('INSERT INTO fin_invoice_events(invoice_id, action, reason, minutes, by_user) VALUES (?,?,?,?,?)', inv.id, 'cancelled', q.body.reason, q.body.minutes, q.user.id);
    q.audit('cancel', 'invoice', inv.id, { reason: q.body.reason }); return { ok: true };
  });
  r.get(`${P}/invoices`, CASH, (q) => {
    const { from, to, state, receipt_id } = q.query, sc = L.opScope(db, q, 'i.branch_id');
    q.audit('view', 'invoice_list', null, q.query);
    return db.all(`SELECT i.id, i.receipt_id, i.symbol, i.number, i.kind, i.state, i.total, i.vat_amount, i.buyer_name, i.issued_at, i.provider_status, i.cqt_code, i.lookup_code, i.source, i.source_id, i.branch_id
      FROM fin_invoices i WHERE ${sc.sql} AND (? IS NULL OR substr(COALESCE(i.issued_at, i.created_at),1,10) >= ?) AND (? IS NULL OR substr(COALESCE(i.issued_at, i.created_at),1,10) <= ?)
      AND (? IS NULL OR i.state = ?) AND (? IS NULL OR i.receipt_id = ?) ORDER BY i.id DESC LIMIT 300`, ...sc.params, from ?? null, from ?? null, to ?? null, to ?? null, state ?? null, state ?? null,
      receipt_id ?? null, receipt_id == null ? null : Number(receipt_id));
  });
  r.get(`${P}/invoices/:id`, CASH, (q) => {
    const inv = getInv(q, q.params.id); q.audit('view', 'invoice', inv.id);
    const { xml, ...rest } = inv;
    return { ...rest, lines: linesOf(inv.id), events: db.all('SELECT * FROM fin_invoice_events WHERE invoice_id = ? ORDER BY id', inv.id), has_xml: !!xml, total_words: L.readVND(inv.total),
      note: X.INV_NOTE, adjustments: db.all("SELECT id, number, symbol, total FROM fin_invoices WHERE ref_invoice_id = ? AND kind = 'adjustment'", inv.id) };
  });
  r.get(`${P}/invoices/:id/xml`, CASH, (q) => {
    const inv = getInv(q, q.params.id); if (!inv.xml) q.fail(404, 'Hóa đơn chưa có XML (chưa phát hành)');
    q.audit('export', 'invoice_xml', inv.id); return q.file(inv.xml, 'application/xml; charset=utf-8', `HD-${inv.symbol}-${inv.number}.xml`);
  });
};
