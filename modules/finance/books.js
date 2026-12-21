// Sổ quỹ tiền mặt / tiền gửi, phiếu thu - chi nội bộ.
module.exports = function (r, ctx, H) {
  const { db, L, CASH, BOOK, CATEGORIES } = H;
  const { isMgr, posInt } = L;
  const P = '/api/finance';

  r.get(`${P}/cashbook/categories`, CASH, () => CATEGORIES);
  r.post(`${P}/cashbook`, CASH, (q) => {   // phiếu thu / chi nội bộ
    const b = q.body, kind = b.kind, fund = b.fund || 'cash';
    if (!['thu', 'chi'].includes(kind) || !['cash', 'bank'].includes(fund)) q.fail(400, 'Loại phiếu hoặc quỹ không hợp lệ');
    if (!CATEGORIES[kind][b.category]) q.fail(400, 'Bắt buộc chọn danh mục thu chi hợp lệ');
    if (['kiem_ke_thua', 'kiem_ke_thieu', 'dieu_chinh_ca', 'ban_goi', 'hoan_goi', 'phi_pos', 'thu_ho_cod', 'thu_doi_tac', 'thu_bao_hiem'].includes(b.category)) q.fail(400, 'Danh mục này do hệ thống tạo (chốt ca/điều chỉnh có duyệt)');
    const amount = posInt(q.fail, b.amount, 'Số tiền');
    if (String(b.memo || '').trim().length < 3) q.fail(400, 'Cần diễn giải');
    const shift = fund === 'cash' ? H.needShift(q) : db.get("SELECT * FROM fin_shifts WHERE cashier_id = ? AND status = 'open'", q.user.id);
    if (fund === 'bank' && !(q.user.roles.includes('accountant') || isMgr(q.user))) q.fail(403, 'Chỉ kế toán/quản lý ghi sổ tiền gửi');
    return db.tx(() => {
      let apId = null;
      if (kind === 'chi' && amount > L.limits(q.legal).expenseApproval && !isMgr(q.user)) apId = L.useApproval(db, q.fail, q.user, b.approval_id, 'expense', amount).id;
      if (kind === 'chi' && fund === 'bank' && L.bankBalance(db) < amount) q.fail(409, 'Số dư tiền gửi không đủ');
      const cc = b.cost_center == null || b.cost_center === '' ? null : String(b.cost_center).trim().slice(0, 40);   // trung tâm chi phí/khoa (TC-25)
      const e = L.cbEntry(db, q.fail, { kind, fund, counter: shift?.counter || 'Q1', category: b.category, amount, shift_id: shift?.id ?? null, memo: b.memo, approval_id: apId, user_id: q.user.id,
        ref_type: 'manual', cost_center: cc });
      q.audit('create', 'cashbook', e.id, { kind, fund, category: b.category, amount, code: e.code }); return e;
    });
  });

  const book = (q) => {
    const from = q.query.from || L.today().slice(0, 8) + '01', to = q.query.to || L.today(), fund = q.query.fund === 'bank' ? 'bank' : 'cash', counter = q.query.counter || null;
    if (!L.isDate(from) || !L.isDate(to)) q.fail(400, 'from/to phải là ngày dạng YYYY-MM-DD');   // TH-3
    const sc = L.opScope(db, q, 'c.branch_id');   // sổ quỹ chỉ gồm chi nhánh trong phạm vi người dùng
    const flt = ` AND ${sc.sql}` + (fund === 'cash' && counter ? ' AND c.counter = ?' : ''), extra = [...sc.params, ...(fund === 'cash' && counter ? [counter] : [])];
    const opening = db.get(`SELECT COALESCE(SUM(CASE c.kind WHEN 'thu' THEN c.amount ELSE -c.amount END),0) n FROM fin_cashbook c WHERE c.fund = ? AND substr(c.occurred_at,1,10) < ?${flt}`, fund, from, ...extra).n;
    const rows = db.all(`SELECT c.*, u.full_name by_name FROM fin_cashbook c LEFT JOIN users u ON u.id = c.created_by WHERE c.fund = ? AND substr(c.occurred_at,1,10) >= ? AND substr(c.occurred_at,1,10) <= ?${flt} ORDER BY c.id`, fund, from, to, ...extra);
    let bal = opening, thu = 0, chi = 0;
    const lines = rows.map(x => { if (x.kind === 'thu') { thu += x.amount; bal += x.amount; } else { chi += x.amount; bal -= x.amount; } return { ...x, balance: bal }; });
    return { from, to, fund, opening, thu, chi, closing: opening + thu - chi, rows: lines };
  };
  r.get(`${P}/cashbook`, CASH, (q) => { q.audit('view', 'cashbook', null, q.query); return book(q); });
  r.get(`${P}/cashbook/export`, BOOK, (q) => {   // Sổ quỹ tiền mặt mẫu S07-DN (rút gọn), CSV
    const b = book(q);
    const rows = [{ d: '', no: '', memo: 'Số dư đầu kỳ', thu: '', chi: '', bal: b.opening }, ...b.rows.map(x => ({ d: x.occurred_at.slice(0, 10), no: x.code, memo: `${x.memo || ''} [${x.category}]`, thu: x.kind === 'thu' ? x.amount : '', chi: x.kind === 'chi' ? x.amount : '', bal: x.balance })),
      { d: '', no: '', memo: 'Cộng phát sinh / Số dư cuối kỳ', thu: b.thu, chi: b.chi, bal: b.closing }];
    q.audit('export', 'cashbook', null, q.query);
    const title = `Sổ quỹ ${b.fund === 'cash' ? 'tiền mặt' : 'tiền gửi ngân hàng'} (mẫu S07-DN rút gọn) từ ${b.from} đến ${b.to}\r\n`;
    return q.file('\uFEFF' + title + L.toCsv(rows, [{ key: 'd', label: 'Ngày tháng ghi sổ' }, { key: 'no', label: 'Số hiệu chứng từ' }, { key: 'memo', label: 'Diễn giải' }, { key: 'thu', label: 'Thu (Nợ)' }, { key: 'chi', label: 'Chi (Có)' }, { key: 'bal', label: 'Tồn' }]).slice(1),
      'text/csv; charset=utf-8', `so-quy-${L.safeName(b.fund)}-${L.safeName(b.from)}-${L.safeName(b.to)}.csv`);
  });
};

