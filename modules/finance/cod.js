// Thu hộ (COD): thu ngân nhận tiền người giao nộp cuối ca (bảng dùng chung cod_handovers do module delivery tạo, trạng thái 'submitted').
// Đối chiếu từng đơn (deliveries.cod_amount, status 'delivered'); đủ -> 'received' + ghi sổ quỹ; lệch -> 'disputed' + ghi chú.
// COD không phải doanh thu của phòng khám: là tiền thu hộ khách hàng nên ghi sổ quỹ danh mục `thu_ho_cod`.
module.exports = function (r, ctx, H) {
  const { db, L, CASH } = H;
  const P = '/api/finance/cod';
  const { nowLocal, posInt } = L;

  const idsOf = (h) => { try { const a = JSON.parse(h.delivery_ids || '[]'); return Array.isArray(a) ? [...new Set(a.map(Number).filter(Number.isInteger))] : []; } catch { return []; } };
  const getH = (q, id) => {
    const h = db.get('SELECT * FROM cod_handovers WHERE id = ?', Number(id)) || q.fail(404, 'Không thấy phiếu nộp tiền thu hộ');
    if (!L.opHas(db, q, h.branch_id)) q.fail(403, 'Phiếu nộp tiền thuộc chi nhánh/khu vực khác');
    return h;
  };
  // Đối chiếu từng đơn của một phiếu nộp. flag: ok | missing (không có đơn) | not_delivered (chưa 'delivered') | no_cod (đơn không thu hộ) | duplicate (đã nhận ở phiếu khác)
  function reconcile(h) {
    const lines = idsOf(h).map(id => {
      const d = db.get('SELECT id, code, recipient_name, cod_amount, status, assigned_to, delivered_at FROM deliveries WHERE id = ?', id);
      if (!d) return { delivery_id: id, code: null, recipient_name: null, status: null, cod_amount: 0, expected: 0, flag: 'missing' };
      let flag = 'ok';
      if (d.status !== 'delivered') flag = 'not_delivered';
      else if (!(d.cod_amount > 0)) flag = 'no_cod';
      else if (db.get("SELECT 1 FROM cod_handovers x WHERE x.id <> ? AND x.status = 'received' AND EXISTS (SELECT 1 FROM json_each(x.delivery_ids) j WHERE CAST(j.value AS INTEGER) = ?)", h.id, id)) flag = 'duplicate';
      return { delivery_id: id, code: d.code, recipient_name: d.recipient_name, status: d.status, cod_amount: d.cod_amount || 0, delivered_at: d.delivered_at, expected: flag === 'ok' ? d.cod_amount : 0, flag };
    });
    const expected = lines.reduce((a, l) => a + l.expected, 0);
    return { lines, expected, diff: h.amount - expected, ok: lines.length > 0 && lines.every(l => l.flag === 'ok') && h.amount === expected };
  }

  r.get(`${P}/handovers`, CASH, (q) => {
    const sc = L.opScope(db, q, 'h.branch_id'), st = q.query.status ?? 'submitted';
    if (!['submitted', 'received', 'disputed', 'all'].includes(st)) q.fail(400, 'status: submitted | received | disputed | all');
    q.audit('view', 'cod_handover_list', null, { status: st });
    const rows = db.all(`SELECT h.*, u.full_name shipper_name, rb.full_name received_by_name FROM cod_handovers h JOIN users u ON u.id = h.shipper_id LEFT JOIN users rb ON rb.id = h.received_by
      WHERE ${sc.sql} AND (? = 'all' OR h.status = ?) AND (? IS NULL OR h.shipper_id = ?) ORDER BY h.id DESC LIMIT 300`, ...sc.params, st, st, q.query.shipper_id ?? null, q.query.shipper_id == null ? null : Number(q.query.shipper_id));
    return rows.map(h => { const x = reconcile(h); return { ...h, delivery_count: x.lines.length, expected: x.expected, diff: x.diff, reconciled: x.ok }; });
  });
  r.get(`${P}/handovers/:id`, CASH, (q) => {
    const h = getH(q, q.params.id);
    q.audit('view', 'cod_handover', h.id);
    const x = reconcile(h);
    const shipper = db.get('SELECT full_name FROM users WHERE id = ?', h.shipper_id);
    return { handover: { ...h, shipper_name: shipper?.full_name }, ...x, saved: db.all('SELECT * FROM fin_cod_items WHERE handover_id = ? ORDER BY id', h.id) };
  });

  // Ghi sổ quỹ tiền mặt cho số tiền thực nhận (cần ca đang mở của thu ngân).
  function book(q, h, amount, memo) {
    const shift = H.needShift(q);
    return L.cbEntry(db, q.fail, { kind: 'thu', fund: 'cash', counter: shift.counter, category: 'thu_ho_cod', amount, ref_type: 'cod_handover', ref_id: h.id, shift_id: shift.id,
      memo, user_id: q.user.id, branch_id: h.branch_id });
  }
  function saveItems(h, lines, received) {
    for (const l of lines) db.run('INSERT OR REPLACE INTO fin_cod_items(handover_id, delivery_id, expected, received, flag) VALUES (?,?,?,?,?)', h.id, l.delivery_id, l.expected, received?.[l.delivery_id] ?? (l.flag === 'ok' ? l.expected : null), l.flag);
  }

  r.post(`${P}/handovers/:id/receive`, CASH, (q) => {   // xác nhận ĐỦ: chỉ khi từng đơn khớp và tổng khớp số người giao nộp
    const h = getH(q, q.params.id);
    if (h.status !== 'submitted') q.fail(409, 'Phiếu này đã được xử lý');
    return db.tx(() => {
      const x = reconcile(h);
      if (!x.ok) q.fail(409, 'Phiếu nộp tiền lệch so với các đơn đã giao (hoặc có đơn chưa giao/trùng/không thu hộ): hãy ghi nhận lệch', { diff: x.diff, lines: x.lines.filter(l => l.flag !== 'ok') });
      if (q.body.received_amount != null && Number(q.body.received_amount) !== h.amount) q.fail(409, 'Số tiền thực nhận khác số người giao nộp: hãy ghi nhận lệch', { diff: Number(q.body.received_amount) - h.amount });
      const e = book(q, h, h.amount, `Thu hộ COD ${h.code || '#' + h.id} từ người giao #${h.shipper_id}`);
      const up = db.run("UPDATE cod_handovers SET status='received', received_by=?, received_at=?, received_amount=?, cashbook_ref=?, note=COALESCE(?, note) WHERE id = ? AND status = 'submitted'",
        q.user.id, nowLocal(), h.amount, e.code, q.body.note ? String(q.body.note).trim() : null, h.id);
      if (!up.changes) q.fail(409, 'Phiếu này vừa được xử lý bởi người khác');
      saveItems(h, x.lines);
      q.audit('cod_receive', 'cod_handover', h.id, { amount: h.amount, cashbook: e.code, deliveries: x.lines.length });
      return { id: h.id, status: 'received', received_amount: h.amount, cashbook_ref: e.code };
    });
  });
  r.post(`${P}/handovers/:id/dispute`, CASH, (q) => {   // ghi nhận LỆCH: bắt buộc ghi chú; tiền thực nhận (nếu có) vẫn vào sổ quỹ
    const h = getH(q, q.params.id);
    if (h.status !== 'submitted') q.fail(409, 'Phiếu này đã được xử lý');
    const note = String(q.body.note || '').trim();
    if (note.length < 5) q.fail(400, 'Ghi nhận lệch cần ghi chú (≥ 5 ký tự)');
    const got = posInt(q.fail, q.body.received_amount ?? 0, 'Số tiền thực nhận', { allowZero: true });
    const per = {};
    for (const l of q.body.lines || []) per[Number(l.delivery_id)] = posInt(q.fail, l.received, 'Số tiền đơn', { allowZero: true });
    return db.tx(() => {
      const x = reconcile(h);
      if (x.ok && got === h.amount) q.fail(409, 'Phiếu khớp hoàn toàn: dùng xác nhận đủ');
      let cb = null;
      if (got > 0) cb = book(q, h, got, `Thu hộ COD ${h.code || '#' + h.id} (lệch, thực nhận ${got}/${h.amount}): ${note}`.slice(0, 300)).code;
      const up = db.run("UPDATE cod_handovers SET status='disputed', received_by=?, received_at=?, received_amount=?, cashbook_ref=?, note=? WHERE id = ? AND status = 'submitted'", q.user.id, nowLocal(), got, cb, note, h.id);
      if (!up.changes) q.fail(409, 'Phiếu này vừa được xử lý bởi người khác');
      saveItems(h, x.lines, per);
      q.audit('cod_dispute', 'cod_handover', h.id, { submitted: h.amount, received: got, expected: x.expected, diff: got - h.amount, cashbook: cb, note });
      return { id: h.id, status: 'disputed', received_amount: got, submitted: h.amount, expected: x.expected, cashbook_ref: cb };
    });
  });

  // Báo cáo COD theo người giao / ngày (phạm vi báo cáo của lõi) + đơn đã giao thu hộ nhưng chưa nộp.
  r.get(`${P}/report`, H.REPORT, (q) => {
    const from = q.query.from || L.today().slice(0, 8) + '01', to = q.query.to || L.today(), group = q.query.group === 'day' ? 'day' : 'shipper';
    if (!L.isDate(from) || !L.isDate(to)) q.fail(400, 'from/to phải là ngày dạng YYYY-MM-DD');
    q.audit('report', 'cod', null, { from, to, group, region_id: q.query.region_id ?? null, branch_id: q.query.branch_id ?? null });
    const sc = L.reportScope(db, q, 'h.branch_id');
    const key = group === 'day' ? 'substr(h.created_at,1,10)' : 'u.full_name';
    const rows = db.all(`SELECT ${key} grp, COUNT(*) handovers,
        SUM(CASE WHEN h.status = 'submitted' THEN 1 ELSE 0 END) submitted_n, SUM(CASE WHEN h.status = 'received' THEN 1 ELSE 0 END) received_n, SUM(CASE WHEN h.status = 'disputed' THEN 1 ELSE 0 END) disputed_n,
        SUM(h.amount) amount, COALESCE(SUM(CASE WHEN h.status <> 'submitted' THEN h.received_amount END),0) received, COALESCE(SUM(CASE WHEN h.status = 'submitted' THEN h.amount END),0) pending
      FROM cod_handovers h JOIN users u ON u.id = h.shipper_id WHERE substr(h.created_at,1,10) BETWEEN ? AND ? AND ${sc.sql} GROUP BY grp ORDER BY grp`, from, to, ...sc.params)
      .map(x => ({ ...x, diff: x.received - (x.amount - x.pending) }));
    // Đơn đã giao có thu hộ nhưng chưa có trong phiếu nộp nào (theo người giao).
    const dsc = L.reportScope(db, q, 'd.branch_id');
    const inHandover = new Set(db.all('SELECT delivery_ids FROM cod_handovers').flatMap(h => idsOf(h)));
    const open = db.all(`SELECT d.id, d.code, d.cod_amount, d.assigned_to, u.full_name shipper_name, d.delivered_at FROM deliveries d LEFT JOIN users u ON u.id = d.assigned_to
      WHERE d.status = 'delivered' AND d.cod_amount > 0 AND ${dsc.sql} ORDER BY d.id`, ...dsc.params).filter(d => !inHandover.has(d.id));
    const unsub = {};
    for (const d of open) { const k = d.shipper_name || '(chưa gán)'; (unsub[k] ||= { shipper: k, orders: 0, amount: 0 }); unsub[k].orders++; unsub[k].amount += d.cod_amount; }
    const columns = [{ key: 'grp', label: group === 'day' ? 'Ngày' : 'Người giao' }, { key: 'handovers', label: 'Số phiếu nộp' }, { key: 'received_n', label: 'Đã nhận đủ' }, { key: 'disputed_n', label: 'Lệch' },
      { key: 'submitted_n', label: 'Chờ nhận' }, { key: 'amount', label: 'Tiền người giao nộp' }, { key: 'received', label: 'Thực nhận' }, { key: 'pending', label: 'Đang chờ nhận' }, { key: 'diff', label: 'Chênh lệch' }];
    if (q.query.format === 'csv') return q.file(L.toCsv(rows, columns), 'text/csv; charset=utf-8', `cod-${L.safeName(group)}-${L.safeName(from)}-${L.safeName(to)}.csv`);
    return { from, to, group, columns, rows, unsubmitted: Object.values(unsub), unsubmitted_total: open.reduce((a, d) => a + d.cod_amount, 0),
      note: 'Chênh lệch = tiền thực nhận − tiền người giao khai nộp (chỉ phiếu đã xử lý). "Chưa nộp" = đơn đã giao có thu hộ nhưng chưa nằm trong phiếu nộp nào.' };
  }, { feature: 'reports' });
};
