// Phần mở rộng giai đoạn 3-4: voucher/giảm giá (TC-10), gói khám (TC-11), hợp đồng công ty (TC-12),
// bảo hiểm tư nhân (TC-15), chứng từ đính kèm (TC-19), đối soát (TC-22), báo cáo giảm giá.
const crypto = require('node:crypto');

function migrate(db) {
  db.exec(`
  CREATE TABLE IF NOT EXISTS fin_vouchers(
    id INTEGER PRIMARY KEY, code TEXT UNIQUE NOT NULL, name TEXT NOT NULL, kind TEXT NOT NULL CHECK(kind IN ('pct','amount')), value INTEGER NOT NULL,
    valid_from TEXT, valid_to TEXT, max_uses INTEGER NOT NULL DEFAULT 1, used_count INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1,
    created_by INTEGER, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
  CREATE TABLE IF NOT EXISTS fin_voucher_uses(
    id INTEGER PRIMARY KEY, voucher_id INTEGER NOT NULL REFERENCES fin_vouchers(id), receipt_id INTEGER NOT NULL, amount INTEGER NOT NULL, used_by INTEGER, used_at TEXT);

  CREATE TABLE IF NOT EXISTS fin_packages(
    id INTEGER PRIMARY KEY, code TEXT UNIQUE NOT NULL, name TEXT NOT NULL, price INTEGER NOT NULL, valid_days INTEGER NOT NULL DEFAULT 365,
    active INTEGER NOT NULL DEFAULT 1, created_by INTEGER, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
  CREATE TABLE IF NOT EXISTS fin_package_items(
    package_id INTEGER NOT NULL REFERENCES fin_packages(id), service_id INTEGER NOT NULL REFERENCES services(id), qty INTEGER NOT NULL DEFAULT 1, PRIMARY KEY(package_id, service_id));
  CREATE TABLE IF NOT EXISTS fin_package_sales(
    id INTEGER PRIMARY KEY, voucher_no TEXT UNIQUE NOT NULL, package_id INTEGER NOT NULL REFERENCES fin_packages(id), patient_id INTEGER NOT NULL REFERENCES patients(id),
    price INTEGER NOT NULL, method TEXT NOT NULL, ref_code TEXT, shift_id INTEGER, sold_at TEXT NOT NULL, expires_at TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'active', refund_amount INTEGER, refund_reason TEXT, refunded_at TEXT, sold_by INTEGER);
  CREATE TABLE IF NOT EXISTS fin_package_redeems(
    id INTEGER PRIMARY KEY, sale_id INTEGER NOT NULL REFERENCES fin_package_sales(id), service_id INTEGER NOT NULL, visit_service_id INTEGER UNIQUE NOT NULL,
    qty INTEGER NOT NULL DEFAULT 1, at TEXT NOT NULL, by_user INTEGER);

  CREATE TABLE IF NOT EXISTS fin_contracts(
    id INTEGER PRIMARY KEY, code TEXT UNIQUE NOT NULL, company_name TEXT NOT NULL, tax_code TEXT, address TEXT, contact TEXT,
    valid_from TEXT, valid_to TEXT, max_heads INTEGER NOT NULL DEFAULT 0, price_per_head INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'active', note TEXT, created_by INTEGER, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
  CREATE TABLE IF NOT EXISTS fin_contract_members(
    id INTEGER PRIMARY KEY, contract_id INTEGER NOT NULL REFERENCES fin_contracts(id), patient_id INTEGER NOT NULL REFERENCES patients(id), UNIQUE(contract_id, patient_id));
  CREATE TABLE IF NOT EXISTS fin_contract_visits(
    id INTEGER PRIMARY KEY, contract_id INTEGER NOT NULL REFERENCES fin_contracts(id), visit_id INTEGER UNIQUE NOT NULL, patient_id INTEGER NOT NULL);

  CREATE TABLE IF NOT EXISTS fin_policies(
    id INTEGER PRIMARY KEY, patient_id INTEGER NOT NULL REFERENCES patients(id), insurer_name TEXT NOT NULL, policy_no TEXT NOT NULL, card_no TEXT,
    valid_from TEXT, valid_to TEXT, limit_total INTEGER NOT NULL, copay_pct REAL NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'active',
    created_by INTEGER, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
  -- Phần do bên thứ ba (công ty / bảo hiểm tư nhân) chi trả trên một phiếu thu.
  CREATE TABLE IF NOT EXISTS fin_third_party(
    id INTEGER PRIMARY KEY, receipt_id INTEGER UNIQUE NOT NULL REFERENCES fin_receipts(id), payer_type TEXT NOT NULL CHECK(payer_type IN ('company','private')),
    ref_id INTEGER NOT NULL, amount INTEGER NOT NULL, excess INTEGER NOT NULL DEFAULT 0, invoice_id INTEGER, created_at TEXT);

  CREATE TABLE IF NOT EXISTS fin_attachments(
    id INTEGER PRIMARY KEY, ref_type TEXT NOT NULL, ref_id INTEGER NOT NULL, filename TEXT NOT NULL, mime TEXT NOT NULL, size INTEGER NOT NULL,
    sha256 TEXT NOT NULL, data BLOB NOT NULL, uploaded_by INTEGER, uploaded_at TEXT NOT NULL);
  CREATE INDEX IF NOT EXISTS ix_fin_att_ref ON fin_attachments(ref_type, ref_id);
  CREATE TRIGGER IF NOT EXISTS fin_att_no_update BEFORE UPDATE ON fin_attachments BEGIN SELECT RAISE(ABORT, 'fin_attachments: chỉ thêm'); END;
  CREATE TRIGGER IF NOT EXISTS fin_att_no_delete BEFORE DELETE ON fin_attachments BEGIN SELECT RAISE(ABORT, 'fin_attachments: chỉ thêm'); END;

  -- Đã đối soát thì khóa (TC-22).
  CREATE TRIGGER IF NOT EXISTS fin_recon_lock BEFORE UPDATE ON fin_recon WHEN OLD.status <> 'pending'
    BEGIN SELECT RAISE(ABORT, 'fin_recon: bản ghi đã đối soát bị khóa'); END;
  CREATE TRIGGER IF NOT EXISTS fin_recon_no_delete BEFORE DELETE ON fin_recon BEGIN SELECT RAISE(ABORT, 'fin_recon: không xóa'); END;
  CREATE TRIGGER IF NOT EXISTS fin_banktx_lock BEFORE UPDATE ON fin_bank_tx WHEN OLD.status = 'matched'
    BEGIN SELECT RAISE(ABORT, 'fin_bank_tx: giao dịch đã khớp bị khóa'); END;
  CREATE TRIGGER IF NOT EXISTS fin_banktx_no_delete BEFORE DELETE ON fin_bank_tx BEGIN SELECT RAISE(ABORT, 'fin_bank_tx: không xóa'); END;
  CREATE TABLE IF NOT EXISTS fin_pos_settled(payment_id INTEGER PRIMARY KEY, cashbook_code TEXT, at TEXT);
  `);
  const addCol = (table, col, ddl) => { if (!db.all(`PRAGMA table_info(${table})`).some(c => c.name === col)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${ddl}`); };
  addCol('fin_receipts', 'third_pay', 'INTEGER NOT NULL DEFAULT 0');
  addCol('fin_receipts', 'third_type', 'TEXT');
  addCol('fin_receipts', 'voucher_id', 'INTEGER');
  addCol('fin_receipt_items', 'third_pay', 'INTEGER NOT NULL DEFAULT 0');
  // Bán gói có voucher / khuyến mãi: giá niêm yết, số tiền giảm, mã (price là số tiền thực thu)
  addCol('fin_package_sales', 'list_price', 'INTEGER');
  addCol('fin_package_sales', 'discount', 'INTEGER NOT NULL DEFAULT 0');
  addCol('fin_package_sales', 'discount_code', 'TEXT');
}

const MIME = { pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg' };
const MAGIC = { pdf: (b) => b.subarray(0, 4).toString('latin1') === '%PDF', png: (b) => b.subarray(1, 4).toString('latin1') === 'PNG', jpg: (b) => b[0] === 0xFF && b[1] === 0xD8, jpeg: (b) => b[0] === 0xFF && b[1] === 0xD8 };
const ATT_REFS = ['cashbook', 'receipt', 'policy', 'contract', 'refund', 'package_sale', 'claim'];

function routes(r, ctx, H) {
  const { db, L, CASH, BOOK } = H;
  const { nowLocal, today, isMgr, posInt } = L;
  const P = '/api/finance';
  const dateOk = (q, v, label) => { if (v != null && v !== '' && !L.isDate(v)) q.fail(400, `${label} phải dạng YYYY-MM-DD`); return v || null; };
  const sendCsv = (q, rows, cols, name) => q.file(L.toCsv(rows, cols), 'text/csv; charset=utf-8', name);
  const period = (q) => {
    const from = q.query.from || today().slice(0, 8) + '01', to = q.query.to || today();
    if (!L.isDate(from) || !L.isDate(to)) q.fail(400, 'from/to phải là ngày dạng YYYY-MM-DD');
    return { from, to };
  };

  // ================= TC-10: voucher =================
  function voucherAmount(v, base) { return Math.min(base, v.kind === 'pct' ? Math.round(base * v.value / 100) : v.value); }
  // CRM là nguồn voucher duy nhất: ctx.services.vouchers = { check(code, amount, patientId), redeem(q, { code, amount, patient_id, ref }), void(q, useId, reason) }.
  // Kết quả check: { discount_vnd | amount | discount (VND được giảm), valid?: false, reason?, promotion?, code? }; lỗi thì ném (có status). Mã CRM không dùng được thì thử mã cũ trong fin_vouchers.
  // redeem/void chạy TRONG giao dịch của finance; SQLite không cho BEGIN lồng nên gọi qua flat() (db.tx tạm thời chạy thẳng, cùng một giao dịch ngoài).
  const flat = (fn) => {
    if (!db.raw?.isTransaction) return fn();
    const orig = db.tx; db.tx = (f) => f();
    try { return fn(); } finally { db.tx = orig; }
  };
  H.flatTx = flat;
  // Người giới thiệu (CRM): xét thưởng khi khách mới thanh toán / gỡ khi hoàn tiền. Gọi SAU khi giao dịch tài chính đã ghi xong;
  // lỗi ở CRM không làm hỏng việc thu chi (danh sách giới thiệu tự xét bù khi mở).
  H.referralSync = (q, patientId) => { try { if (patientId != null) ctx.services.referrals?.sync?.(q, patientId); } catch { /* bỏ qua */ } };
  H.referralSyncReceipt = (q, receiptId) => H.referralSync(q, db.get('SELECT patient_id FROM fin_receipts WHERE id = ?', Number(receiptId))?.patient_id);
  // items: khoản của đơn (H.voucherItems) để CRM tính "Áp dụng cho" (nhóm dịch vụ, dịch vụ / gói cụ thể)
  function checkVoucher(q, code, base, vdate = today(), patientId = null, items = null) {
    const raw = String(code || '').trim();
    let crmWhy = null, crmStatus = 404;
    const svc = ctx.services.vouchers;
    if (svc?.check) {
      try {
        const res = items ? svc.check(raw, base, patientId, items) : svc.check(raw, base, patientId);
        const amt = Math.round(Number(res?.discount_vnd ?? res?.amount ?? res?.discount ?? 0));
        if (res && res.valid !== false && res.ok !== false && Number.isFinite(amt) && amt > 0) return { source: 'crm', id: null, code: res.code ?? raw, name: res.promotion ?? res.name ?? null, amount: Math.min(base, amt), base, items, auto: !!res.auto };
        crmWhy = res?.reason || res?.error || res?.message || null;
      } catch (e) { crmWhy = e?.message || null; if (Number.isInteger(e?.status)) crmStatus = e.status; }
    }
    const v = db.get('SELECT * FROM fin_vouchers WHERE code = ?', raw.toUpperCase());   // mã cũ (trước khi chuyển sang CRM) vẫn dùng được
    if (!v || !v.active) q.fail(crmWhy ? crmStatus : 404, crmWhy || 'Mã giảm giá không tồn tại hoặc đã ngừng');
    if (v.valid_from && vdate < v.valid_from) q.fail(409, 'Mã giảm giá chưa có hiệu lực');
    if (v.valid_to && vdate > v.valid_to) q.fail(409, 'Mã giảm giá đã hết hạn');
    if (v.used_count >= v.max_uses) q.fail(409, 'Mã giảm giá đã được dùng hết lượt');
    return { source: 'legacy', id: v.id, code: v.code, name: v.name, amount: voucherAmount(v, base) };
  }
  H.applyVoucher = (q, code, base, patientId, items) => checkVoucher(q, code, base, today(), patientId, items ?? null);
  // Khoản của phiếu (dòng tính tiền lượt khám) cho voucher: nhóm dịch vụ, dịch vụ, số tiền người bệnh trả. scale: phần còn lại sau giảm tay.
  H.voucherItems = (lines, scale = 1) => (lines || []).map((l) => ({ kind: l.kind, service_id: l.service_id ?? null, category: l.kind === 'drug' ? 'drug' : l.category ?? null,
    amount: Math.round((l.patient_amount ?? l.amount ?? 0) * scale) }));
  // Khuyến mãi tự áp dụng tốt nhất (CRM) cho các khoản; không có dịch vụ CRM hoặc không đạt: null
  H.autoPromotion = (amount, patientId, items) => {
    try { return amount > 0 ? ctx.services.vouchers?.auto?.(amount, patientId, items) ?? null : null; } catch { return null; }
  };
  H.useVoucher = (q, v, receiptId) => {   // trong giao dịch tạo phiếu; UPDATE có điều kiện chống dùng đồng thời
    if (v.source === 'crm') {
      const rc = db.get('SELECT code, patient_id FROM fin_receipts WHERE id = ?', receiptId);
      const res = flat(() => ctx.services.vouchers.redeem(q, { code: v.code, amount: v.base, patient_id: rc.patient_id, ref: rc.code, ...(v.items ? { items: v.items } : {}) }));
      const useId = res?.use_id ?? res?.id ?? null;
      db.run('INSERT INTO fin_voucher_redeems(receipt_id, source, code, use_id, amount) VALUES (?,?,?,?,?)', receiptId, 'crm', v.code, useId, v.amount);
      return;
    }
    const x = db.run('UPDATE fin_vouchers SET used_count = used_count + 1 WHERE id = ? AND used_count < max_uses', v.id);
    if (!x.changes) q.fail(409, 'Mã giảm giá đã được dùng hết lượt');
    db.run('INSERT INTO fin_voucher_uses(voucher_id, receipt_id, amount, used_by, used_at) VALUES (?,?,?,?,?)', v.id, receiptId, v.amount, q.user.id, nowLocal());
    db.run('UPDATE fin_receipts SET voucher_id = ? WHERE id = ?', v.id, receiptId);
  };
  r.get(`${P}/vouchers`, CASH, () => db.all('SELECT * FROM fin_vouchers ORDER BY id DESC LIMIT 300'));
  // Không tạo voucher mới ở tài chính: CRM (trang Khuyến mãi) là nguồn voucher duy nhất. Mã cũ vẫn xem/ngưng được.
  r.post(`${P}/vouchers`, BOOK, (q) => q.fail(410, 'Tài chính không còn tạo voucher: dùng trang Khuyến mãi của CRM. Mã cũ vẫn áp dụng được ở thu ngân.', { redirect: 'crm' }));
  r.put(`${P}/vouchers/:id`, BOOK, (q) => {
    const id = Number(q.params.id); if (!db.get('SELECT 1 FROM fin_vouchers WHERE id = ?', id)) q.fail(404, 'Không thấy mã');
    if (q.body.active !== undefined) db.run('UPDATE fin_vouchers SET active = ? WHERE id = ?', q.body.active ? 1 : 0, id);
    if (q.body.valid_to !== undefined) db.run('UPDATE fin_vouchers SET valid_to = ? WHERE id = ?', dateOk(q, q.body.valid_to, 'Ngày kết thúc'), id);
    q.audit('update', 'voucher', id, q.body); return { ok: true };
  });
  // ?code=&amount=&patient_id=[&visit_id=&sel=kind:ref_id:qty,...]: có lượt khám thì tính "Áp dụng cho" theo đúng các khoản đang chọn
  r.get(`${P}/vouchers/check`, CASH, (q) => {
    const base = posInt(q.fail, q.query.amount, 'Số tiền', { allowZero: true });
    let items = null;
    if (q.query.visit_id) {
      const selection = String(q.query.sel || '').split(',').filter(Boolean).map((x) => { const [kind, ref, qty] = x.split(':'); return { kind, ref_id: Number(ref), qty: qty ? Number(qty) : undefined }; });
      const c = L.calcVisit(db, q.legal, q.fail, Number(q.query.visit_id), selection.length ? { selection } : {});
      if (!L.opHas(db, q, c.visit.branch_id)) q.fail(403, 'Lượt khám thuộc chi nhánh/khu vực khác');
      const gross = c.totals.patient_gross;
      items = H.voucherItems(c.lines, gross ? Math.min(1, base / gross) : 1);
    }
    return checkVoucher(q, q.query.code, base, today(), q.query.patient_id ? Number(q.query.patient_id) : null, items);
  });
  // Quét mã ở quầy khi chưa mở hóa đơn nào: mã thuộc khách nào, khách đó có đúng một lượt khám hôm nay chưa thu thì mở luôn. Không ghi gì (việc giảm giá vẫn qua /vouchers/check).
  r.get(`${P}/vouchers/lookup`, CASH, (q) => {
    const svc = ctx.services.vouchers;
    if (!svc?.lookup) q.fail(404, 'Mã không đúng: chưa có kho voucher');
    const l = svc.lookup(q.query.code);
    const patient = l.patient_id ? db.get('SELECT id, code, full_name FROM patients WHERE id = ? AND deleted_at IS NULL', l.patient_id) ?? null : null;
    let visits = [];
    if (patient) {
      const sc = L.opScope(db, q, 'v.branch_id');
      visits = db.all(`SELECT v.id, v.code FROM visits v WHERE v.patient_id = ? AND v.status <> 'cancelled' AND substr(v.registered_at,1,10) = ? AND ${sc.sql}
        AND NOT EXISTS (SELECT 1 FROM fin_receipts x WHERE x.visit_id = v.id AND x.status = 'active') ORDER BY v.id`, patient.id, today(), ...sc.params);
    }
    q.audit('view', 'voucher_scan', l.code, { patient_id: patient?.id ?? null });
    return { code: l.code, promotion: l.promotion, auto: l.auto, patient, visits };
  });
  r.get(`${P}/reports/discounts`, H.REPORT, (q) => {   // giảm giá theo lý do và người áp dụng (phạm vi báo cáo khu vực)
    const { from, to } = period(q); q.audit('report', 'discounts', null, { from, to, region_id: q.query.region_id ?? null, branch_id: q.query.branch_id ?? null });
    const rs = L.reportScope(db, q, 'r.branch_id');
    const rows = db.all(`SELECT COALESCE(r.discount_reason,'') reason, u.full_name applied_by, COUNT(*) receipts, SUM(r.discount) total
      FROM fin_receipts r LEFT JOIN users u ON u.id = r.cashier_id WHERE r.status = 'active' AND r.discount > 0 AND substr(r.created_at,1,10) BETWEEN ? AND ? AND ${rs.sql}
      GROUP BY reason, applied_by ORDER BY total DESC`, from, to, ...rs.params);
    const cols = [{ key: 'reason', label: 'Lý do' }, { key: 'applied_by', label: 'Người áp dụng' }, { key: 'receipts', label: 'Số phiếu' }, { key: 'total', label: 'Tổng giảm' }];
    if (q.query.format === 'csv') return sendCsv(q, rows, cols, `giam-gia-${L.safeName(from)}-${L.safeName(to)}.csv`);
    return { from, to, columns: cols, rows, total: rows.reduce((a, x) => a + x.total, 0) };
  }, { feature: 'reports' });

  // ================= bên thứ ba: công ty (TC-12) / bảo hiểm tư nhân (TC-15) =================
  const policyUsed = (id) => db.get(`SELECT COALESCE(SUM(t.amount),0) n FROM fin_third_party t JOIN fin_receipts r ON r.id = t.receipt_id
    WHERE t.payer_type = 'private' AND t.ref_id = ? AND r.status = 'active'`, id).n;
  const policyView = (p) => { const used = policyUsed(p.id); return { ...p, used, remaining: Math.max(0, p.limit_total - used) }; };
  function allocate(c, total) {
    const gross = c.totals.patient_gross; let left = total;
    const ls = c.lines.filter(l => l.patient_amount > 0);
    for (const l of c.lines) l.third_pay = 0;
    ls.forEach((l, i) => { const s = Math.min(l.patient_amount, left, i === ls.length - 1 ? left : Math.floor(total * l.patient_amount / gross)); l.third_pay = s; l.patient_amount -= s; left -= s; });
    for (const l of ls) { if (!left) break; const s = Math.min(l.patient_amount, left); l.third_pay += s; l.patient_amount -= s; left -= s; }
    c.totals.third_pay = total; c.totals.patient_gross = gross - total;
  }
  // Tính phần bên thứ ba chi trả và trừ khỏi phần người bệnh (sửa c tại chỗ). Trả null nếu không có.
  H.applyThird = (q, c, policyId) => {
    for (const l of c.lines) l.third_pay = 0;
    c.totals.third_pay = 0;
    const gross = c.totals.patient_gross; if (!(gross > 0)) return null;
    const vdate = (c.visit.registered_at || today()).slice(0, 10);
    const k = db.get(`SELECT k.* FROM fin_contract_visits cv JOIN fin_contracts k ON k.id = cv.contract_id WHERE cv.visit_id = ?`, c.visit.id);
    if (k) {
      if (k.status !== 'active') q.fail(409, `Hợp đồng ${k.code} đã đóng`);
      allocate(c, gross);
      return { type: 'company', ref_id: k.id, amount: gross, label: `Công ty ${k.company_name} (HĐ ${k.code}) chi trả`, excess: 0 };
    }
    if (policyId == null || policyId === '') return null;
    const p = db.get('SELECT * FROM fin_policies WHERE id = ?', Number(policyId));
    if (!p || p.patient_id !== c.patient.id) q.fail(404, 'Không thấy hợp đồng bảo hiểm của bệnh nhân này');
    if (p.status !== 'active') q.fail(409, 'Hợp đồng bảo hiểm không còn hiệu lực');
    if ((p.valid_from && vdate < p.valid_from) || (p.valid_to && vdate > p.valid_to)) q.fail(409, `Thẻ bảo hiểm ${p.policy_no} ngoài thời hạn hiệu lực`);
    const v = policyView(p); if (v.remaining <= 0) q.fail(409, 'Hạn mức bảo hiểm đã hết');
    const eligible = Math.round(gross * (1 - p.copay_pct)), pay = Math.min(v.remaining, eligible);
    if (pay <= 0) return null;
    allocate(c, pay);
    return { type: 'private', ref_id: p.id, amount: pay, label: `${p.insurer_name} (thẻ ${p.policy_no}) chi trả`, excess: eligible - pay, remaining_before: v.remaining, copay_pct: p.copay_pct };
  };
  H.saveThird = (receiptId, info) => {
    if (!info) return;
    db.run('INSERT INTO fin_third_party(receipt_id, payer_type, ref_id, amount, excess, created_at) VALUES (?,?,?,?,?,?)', receiptId, info.type, info.ref_id, info.amount, info.excess || 0, nowLocal());
    db.run('UPDATE fin_receipts SET third_pay = ?, third_type = ? WHERE id = ?', info.amount, info.type, receiptId);
  };

  r.get(`${P}/policies`, CASH, (q) => {
    const pid = Number(q.query.patient_id); if (!pid) q.fail(400, 'Cần patient_id');
    q.audit('view', 'policy', pid); return db.all('SELECT * FROM fin_policies WHERE patient_id = ? ORDER BY id DESC', pid).map(policyView);
  });
  r.post(`${P}/policies`, CASH, (q) => {
    const b = q.body;
    if (!db.get('SELECT 1 FROM patients WHERE id = ?', Number(b.patient_id))) q.fail(404, 'Không thấy bệnh nhân');
    if (!String(b.insurer_name || '').trim() || !String(b.policy_no || '').trim()) q.fail(400, 'Cần tên hãng bảo hiểm và số hợp đồng/thẻ');
    const limit = posInt(q.fail, b.limit_total, 'Hạn mức', { allowZero: false });
    const copay = b.copay_pct == null ? 0 : Number(b.copay_pct);
    if (!(copay >= 0 && copay <= 1)) q.fail(400, 'Tỷ lệ đồng chi trả trong khoảng 0..1');
    const from = dateOk(q, b.valid_from, 'Hiệu lực từ'), to = dateOk(q, b.valid_to, 'Hiệu lực đến');
    if (from && to && to < from) q.fail(400, 'Ngày hết hạn trước ngày bắt đầu');
    const id = db.run('INSERT INTO fin_policies(patient_id,insurer_name,policy_no,card_no,valid_from,valid_to,limit_total,copay_pct,created_by) VALUES (?,?,?,?,?,?,?,?,?)',
      Number(b.patient_id), String(b.insurer_name).trim(), String(b.policy_no).trim(), b.card_no ? String(b.card_no) : null, from, to, limit, copay, q.user.id).id;
    q.audit('create', 'policy', id, { patient: b.patient_id, insurer: b.insurer_name, limit }); return { id };
  });
  r.put(`${P}/policies/:id`, BOOK, (q) => {
    const id = Number(q.params.id); if (!db.get('SELECT 1 FROM fin_policies WHERE id = ?', id)) q.fail(404, 'Không thấy hợp đồng bảo hiểm');
    if (q.body.status !== undefined) { if (!['active', 'closed'].includes(q.body.status)) q.fail(400, 'status: active | closed'); db.run('UPDATE fin_policies SET status = ? WHERE id = ?', q.body.status, id); }
    if (q.body.limit_total !== undefined) db.run('UPDATE fin_policies SET limit_total = ? WHERE id = ?', posInt(q.fail, q.body.limit_total, 'Hạn mức'), id);
    q.audit('update', 'policy', id, q.body); return { ok: true };
  });
  // Bảng kê + hồ sơ gửi hãng bảo hiểm (kèm danh sách chứng từ đính kèm)
  r.get(`${P}/policies/:id/claim`, BOOK, (q) => {
    const p = db.get('SELECT * FROM fin_policies WHERE id = ?', Number(q.params.id)); if (!p) q.fail(404, 'Không thấy hợp đồng bảo hiểm');
    const { from, to } = period(q);
    const pt = db.get('SELECT full_name, code, dob FROM patients WHERE id = ?', p.patient_id);
    const rcs = db.all(`SELECT r.id, r.code, r.created_at, r.subtotal, t.amount, t.excess, r.patient_due FROM fin_third_party t JOIN fin_receipts r ON r.id = t.receipt_id
      WHERE t.payer_type = 'private' AND t.ref_id = ? AND r.status = 'active' AND substr(r.created_at,1,10) BETWEEN ? AND ? ORDER BY r.id`, p.id, from, to);
    const items = rcs.flatMap(x => db.all('SELECT name, qty, unit_price, amount, third_pay FROM fin_receipt_items WHERE receipt_id = ? AND active = 1 AND third_pay > 0', x.id).map(i => ({ receipt: x.code, date: x.created_at.slice(0, 10), ...i })));
    const docs = db.all(`SELECT id, ref_type, ref_id, filename, size FROM fin_attachments WHERE (ref_type = 'policy' AND ref_id = ?) OR (ref_type = 'receipt' AND ref_id IN (${rcs.map(() => '?').join(',') || 'NULL'}))`, p.id, ...rcs.map(x => x.id));
    q.audit('export', 'insurance_claim', p.id, { from, to, receipts: rcs.length });
    if (q.query.format === 'csv') return sendCsv(q, items, [{ key: 'receipt', label: 'Phiếu thu' }, { key: 'date', label: 'Ngày' }, { key: 'name', label: 'Dịch vụ/thuốc' }, { key: 'qty', label: 'SL' },
      { key: 'unit_price', label: 'Đơn giá' }, { key: 'amount', label: 'Thành tiền' }, { key: 'third_pay', label: 'Hãng BH chi trả' }], `bang-ke-bh-${p.id}-${L.safeName(from)}-${L.safeName(to)}.csv`);
    return { policy: policyView(p), patient: { full_name: pt.full_name, code: pt.code, dob: pt.dob }, from, to, receipts: rcs, items, documents: docs,
      total_claim: rcs.reduce((a, x) => a + x.amount, 0), patient_excess: rcs.reduce((a, x) => a + x.excess, 0),
      note: 'Hồ sơ yêu cầu bồi thường: chưa kết nối cổng hãng bảo hiểm; cần đăng ký và đối chiếu mẫu hồ sơ của từng hãng.' };
  });

  // ---- Hợp đồng khám sức khỏe công ty
  const contractView = (k) => {
    const members = db.get('SELECT COUNT(*) n FROM fin_contract_members WHERE contract_id = ?', k.id).n;
    const visits = db.get('SELECT COUNT(DISTINCT patient_id) n FROM fin_contract_visits WHERE contract_id = ?', k.id).n;
    const amt = db.get(`SELECT COALESCE(SUM(t.amount),0) total, COALESCE(SUM(CASE WHEN t.invoice_id IS NULL THEN t.amount END),0) uninvoiced, COUNT(*) receipts
      FROM fin_third_party t JOIN fin_receipts r ON r.id = t.receipt_id WHERE t.payer_type = 'company' AND t.ref_id = ? AND r.status = 'active'`, k.id);
    return { ...k, members, examined: visits, remaining_heads: Math.max(0, (k.max_heads || members) - visits), receipts: amt.receipts, billed_total: amt.total, uninvoiced: amt.uninvoiced,
      expected_total: k.price_per_head * (k.max_heads || members) };
  };
  r.get(`${P}/contracts`, CASH, () => db.all('SELECT * FROM fin_contracts ORDER BY id DESC LIMIT 200').map(contractView));
  r.post(`${P}/contracts`, BOOK, (q) => {
    const b = q.body, code = String(b.code || '').trim().toUpperCase();
    if (!/^[A-Z0-9._-]{2,30}$/.test(code)) q.fail(400, 'Mã hợp đồng 2-30 ký tự chữ/số/._-');
    if (!String(b.company_name || '').trim()) q.fail(400, 'Thiếu tên công ty');
    if (b.tax_code && !new RegExp(L.cfg(q.legal, 'e_invoice.tax_code_pattern', L.DEFAULT_TAX_PATTERN)).test(String(b.tax_code))) q.fail(400, 'Mã số thuế phải gồm 10 hoặc 13 số');
    const from = dateOk(q, b.valid_from, 'Hiệu lực từ'), to = dateOk(q, b.valid_to, 'Hiệu lực đến');
    if (from && to && to < from) q.fail(400, 'Ngày hết hạn trước ngày bắt đầu');
    if (db.get('SELECT 1 FROM fin_contracts WHERE code = ?', code)) q.fail(409, 'Mã hợp đồng đã tồn tại');
    const id = db.run('INSERT INTO fin_contracts(code,company_name,tax_code,address,contact,valid_from,valid_to,max_heads,price_per_head,note,created_by) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
      code, String(b.company_name).trim(), b.tax_code || null, b.address || null, b.contact || null, from, to, posInt(q.fail, b.max_heads ?? 0, 'Số người', { allowZero: true }),
      posInt(q.fail, b.price_per_head ?? 0, 'Đơn giá/người', { allowZero: true }), b.note || null, q.user.id).id;
    q.audit('create', 'contract', id, { code }); return { id };
  });
  r.put(`${P}/contracts/:id`, BOOK, (q) => {
    const id = Number(q.params.id); if (!db.get('SELECT 1 FROM fin_contracts WHERE id = ?', id)) q.fail(404, 'Không thấy hợp đồng');
    if (q.body.status !== undefined) { if (!['active', 'closed'].includes(q.body.status)) q.fail(400, 'status: active | closed'); db.run('UPDATE fin_contracts SET status = ? WHERE id = ?', q.body.status, id); }
    q.audit('update', 'contract', id, q.body); return { ok: true };
  });
  r.post(`${P}/contracts/:id/members`, CASH, (q) => {
    const k = db.get('SELECT * FROM fin_contracts WHERE id = ?', Number(q.params.id)); if (!k) q.fail(404, 'Không thấy hợp đồng');
    const ids = (q.body.patient_ids || []).map(Number); if (!ids.length || ids.length > 1000) q.fail(400, 'Cần 1..1000 bệnh nhân');
    return db.tx(() => {
      let added = 0;
      for (const pid of ids) {
        if (!db.get('SELECT 1 FROM patients WHERE id = ?', pid)) q.fail(404, `Không thấy bệnh nhân #${pid}`);
        if (db.run('INSERT OR IGNORE INTO fin_contract_members(contract_id, patient_id) VALUES (?,?)', k.id, pid).changes) added++;
      }
      const n = db.get('SELECT COUNT(*) n FROM fin_contract_members WHERE contract_id = ?', k.id).n;
      if (k.max_heads && n > k.max_heads) q.fail(409, `Vượt số người trong hợp đồng (${k.max_heads})`);
      q.audit('add_members', 'contract', k.id, { added }); return { added, members: n };
    });
  });
  r.post(`${P}/contracts/:id/visits`, CASH, (q) => {   // gắn lượt khám của người lao động vào hợp đồng: phần người bệnh do công ty trả
    const k = db.get('SELECT * FROM fin_contracts WHERE id = ?', Number(q.params.id)); if (!k) q.fail(404, 'Không thấy hợp đồng');
    if (k.status !== 'active') q.fail(409, 'Hợp đồng đã đóng');
    const v = db.get('SELECT * FROM visits WHERE id = ?', Number(q.body.visit_id)); if (!v) q.fail(404, 'Không thấy lượt khám');
    const vd = (v.registered_at || today()).slice(0, 10);
    if ((k.valid_from && vd < k.valid_from) || (k.valid_to && vd > k.valid_to)) q.fail(409, 'Lượt khám ngoài thời hạn hợp đồng');
    if (!db.get('SELECT 1 FROM fin_contract_members WHERE contract_id = ? AND patient_id = ?', k.id, v.patient_id)) q.fail(409, 'Người này không có trong danh sách hợp đồng');
    if (db.get('SELECT 1 FROM fin_contract_visits WHERE visit_id = ?', v.id)) q.fail(409, 'Lượt khám đã gắn hợp đồng');
    if (db.get("SELECT 1 FROM fin_receipts WHERE visit_id = ? AND status = 'active'", v.id)) q.fail(409, 'Lượt khám đã có phiếu thu: không gắn hợp đồng sau khi thu');
    db.run('INSERT INTO fin_contract_visits(contract_id, visit_id, patient_id) VALUES (?,?,?)', k.id, v.id, v.patient_id);
    q.audit('link_visit', 'contract', k.id, { visit: v.id }); return { ok: true };
  });
  r.get(`${P}/contracts/:id/summary`, CASH, (q) => {
    const k = db.get('SELECT * FROM fin_contracts WHERE id = ?', Number(q.params.id)); if (!k) q.fail(404, 'Không thấy hợp đồng');
    q.audit('view', 'contract', k.id);
    const members = db.all(`SELECT m.patient_id, p.full_name, p.code, (SELECT COUNT(*) FROM fin_contract_visits cv WHERE cv.contract_id = m.contract_id AND cv.patient_id = m.patient_id) visits
      FROM fin_contract_members m JOIN patients p ON p.id = m.patient_id WHERE m.contract_id = ? ORDER BY p.full_name`, k.id);
    return { contract: contractView(k), members };
  });
  r.get(`${P}/contracts/:id/statement`, BOOK, (q) => {   // bảng kê chi phí khám theo hợp đồng
    const k = db.get('SELECT * FROM fin_contracts WHERE id = ?', Number(q.params.id)); if (!k) q.fail(404, 'Không thấy hợp đồng');
    const rows = db.all(`SELECT r.code receipt, substr(r.created_at,1,10) date, p.full_name patient, i.name service, i.qty, i.third_pay amount
      FROM fin_third_party t JOIN fin_receipts r ON r.id = t.receipt_id JOIN patients p ON p.id = r.patient_id JOIN fin_receipt_items i ON i.receipt_id = r.id AND i.active = 1 AND i.third_pay > 0
      WHERE t.payer_type = 'company' AND t.ref_id = ? AND r.status = 'active' ORDER BY r.id, i.id`, k.id);
    q.audit('export', 'contract_statement', k.id, { rows: rows.length });
    if (q.query.format === 'csv') return sendCsv(q, rows, [{ key: 'receipt', label: 'Phiếu thu' }, { key: 'date', label: 'Ngày' }, { key: 'patient', label: 'Người lao động' }, { key: 'service', label: 'Dịch vụ' }, { key: 'qty', label: 'SL' }, { key: 'amount', label: 'Thành tiền' }], `bang-ke-hd-${L.safeName(k.code)}.csv`);
    return { contract: contractView(k), rows, total: rows.reduce((a, x) => a + x.amount, 0) };
  });
  r.post(`${P}/contracts/:id/invoice`, BOOK, (q) => {   // hóa đơn gửi công ty cho các phiếu chưa xuất
    const k = db.get('SELECT * FROM fin_contracts WHERE id = ?', Number(q.params.id)); if (!k) q.fail(404, 'Không thấy hợp đồng');
    return db.tx(() => {
      const ts = db.all(`SELECT t.id, t.receipt_id FROM fin_third_party t JOIN fin_receipts r ON r.id = t.receipt_id WHERE t.payer_type = 'company' AND t.ref_id = ? AND t.invoice_id IS NULL AND r.status = 'active'`, k.id);
      if (!ts.length) q.fail(409, 'Không có khoản nào chưa xuất hóa đơn');
      const agg = new Map();
      for (const t of ts) for (const i of db.all('SELECT name, unit, qty, third_pay, vat_rate FROM fin_receipt_items WHERE receipt_id = ? AND active = 1 AND third_pay > 0', t.receipt_id)) {
        const key = i.name + '|' + (i.vat_rate ?? ''); const a = agg.get(key) || { name: i.name, unit: i.unit, qty: 0, amount: 0, vat_rate: i.vat_rate };
        a.qty += i.qty; a.amount += i.third_pay; agg.set(key, a);
      }
      const lines = [...agg.values()].map(a => ({ ...a, unit_price: a.amount / a.qty }));
      const A = H.invoiceApi;
      const id = A.createDraft(q, { receipt_id: null, buyer_name: k.company_name, buyer_org: k.company_name, buyer_tax_code: k.tax_code, buyer_address: k.address, payment_method: 'transfer', lines });
      const number = A.issue(q, id);
      for (const t of ts) db.run('UPDATE fin_third_party SET invoice_id = ? WHERE id = ?', id, t.id);
      q.audit('invoice', 'contract', k.id, { invoice: id, receipts: ts.length }); return { id, number, receipts: ts.length };
    });
  });

  // ================= TC-11: gói khám =================
  const pkgItems = (id) => db.all('SELECT i.service_id, i.qty, s.code, s.name, s.price FROM fin_package_items i JOIN services s ON s.id = i.service_id WHERE i.package_id = ? ORDER BY s.code', id);
  r.get(`${P}/packages`, CASH, (q) => db.all('SELECT * FROM fin_packages WHERE (? IS NULL OR active = ?) ORDER BY id DESC', q.query.active ?? null, q.query.active == null ? null : Number(q.query.active))
    .map(p => { const items = pkgItems(p.id); return { ...p, items, list_value: items.reduce((a, i) => a + i.qty * i.price, 0) }; }));
  r.post(`${P}/packages`, BOOK, (q) => {
    const b = q.body, code = String(b.code || '').trim().toUpperCase();
    if (!/^[A-Z0-9._-]{2,30}$/.test(code)) q.fail(400, 'Mã gói 2-30 ký tự chữ/số/._-');
    if (!String(b.name || '').trim()) q.fail(400, 'Thiếu tên gói');
    const items = b.items; if (!Array.isArray(items) || !items.length) q.fail(400, 'Gói cần ít nhất một dịch vụ');
    if (db.get('SELECT 1 FROM fin_packages WHERE code = ?', code)) q.fail(409, 'Mã gói đã tồn tại');
    return db.tx(() => {
      const id = db.run('INSERT INTO fin_packages(code,name,price,valid_days,created_by) VALUES (?,?,?,?,?)', code, String(b.name).trim(), posInt(q.fail, b.price, 'Giá gói'), posInt(q.fail, b.valid_days ?? 365, 'Số ngày hiệu lực'), q.user.id).id;
      for (const it of items) {
        if (!db.get('SELECT 1 FROM services WHERE id = ?', Number(it.service_id))) q.fail(404, `Không thấy dịch vụ #${it.service_id}`);
        db.run('INSERT OR REPLACE INTO fin_package_items(package_id, service_id, qty) VALUES (?,?,?)', id, Number(it.service_id), posInt(q.fail, it.qty ?? 1, 'Số lượt'));
      }
      q.audit('create', 'package', id, { code }); return { id };
    });
  });
  r.put(`${P}/packages/:id`, BOOK, (q) => {
    const id = Number(q.params.id); if (!db.get('SELECT 1 FROM fin_packages WHERE id = ?', id)) q.fail(404, 'Không thấy gói');
    if (q.body.active !== undefined) db.run('UPDATE fin_packages SET active = ? WHERE id = ?', q.body.active ? 1 : 0, id);
    if (q.body.price !== undefined) db.run('UPDATE fin_packages SET price = ? WHERE id = ?', posInt(q.fail, q.body.price, 'Giá gói'), id);   // gói đã bán giữ giá bán (fin_package_sales.price)
    q.audit('update', 'package', id, q.body); return { ok: true };
  });
  const saleView = (s) => {
    const items = pkgItems(s.package_id).map(i => { const used = db.get('SELECT COALESCE(SUM(qty),0) n FROM fin_package_redeems WHERE sale_id = ? AND service_id = ?', s.id, i.service_id).n; return { ...i, used, left: i.qty - used }; });
    const expired = s.status === 'active' && s.expires_at < today();
    const pk = db.get('SELECT code, name FROM fin_packages WHERE id = ?', s.package_id);
    return { ...s, package_code: pk.code, package_name: pk.name, status: expired ? 'expired' : s.status, items };
  };
  // Voucher / khuyến mãi tự áp dụng cho bán gói (CRM). Khoản = cả gói (nhóm "Gói khám", mã gói).
  const pkgItems1 = (pk) => [{ kind: 'package', package_id: pk.id, category: 'package', amount: pk.price }];
  r.get(`${P}/packages/:id/quote`, CASH, (q) => {   // giá sau voucher (nếu nhập) + gợi ý khuyến mãi tự áp dụng
    const pk = db.get('SELECT * FROM fin_packages WHERE id = ?', Number(q.params.id)); if (!pk) q.fail(404, 'Không thấy gói');
    const pid = q.query.patient_id ? Number(q.query.patient_id) : null, items = pkgItems1(pk);
    const v = q.query.code ? checkVoucher(q, q.query.code, pk.price, today(), pid, items) : null;
    if (v && v.source !== 'crm') q.fail(409, 'Mã cũ (trước khi chuyển sang CRM) chỉ dùng khi thu tiền lượt khám');
    const auto = H.autoPromotion(pk.price, pid, items);
    return { list_price: pk.price, discount: v?.amount ?? 0, price: pk.price - (v?.amount ?? 0), code: v?.code ?? null, name: v?.name ?? null, auto };
  });
  r.post(`${P}/packages/:id/sell`, CASH, (q) => {   // bán gói: một phiếu thu duy nhất
    const pk = db.get('SELECT * FROM fin_packages WHERE id = ?', Number(q.params.id)); if (!pk) q.fail(404, 'Không thấy gói');
    if (!pk.active) q.fail(409, 'Gói đã ngừng bán');
    const b = q.body, method = b.method || 'cash';
    if (!db.get('SELECT 1 FROM patients WHERE id = ?', Number(b.patient_id))) q.fail(404, 'Không thấy bệnh nhân');
    const vch = b.voucher_code ? checkVoucher(q, b.voucher_code, pk.price, today(), Number(b.patient_id), pkgItems1(pk)) : null;
    if (vch && vch.source !== 'crm') q.fail(409, 'Mã cũ (trước khi chuyển sang CRM) chỉ dùng khi thu tiền lượt khám');
    const price = pk.price - (vch?.amount ?? 0);
    if (!['cash', 'card', 'transfer', 'qr'].includes(method)) q.fail(400, 'Phương thức không hợp lệ');
    const bank = method === 'transfer' || method === 'qr';
    if (bank && !(q.user.roles.includes('accountant') || isMgr(q.user))) q.fail(403, 'Chuyển khoản/QR chỉ kế toán hoặc quản lý ghi nhận (chống ghi khống)');
    if (bank && !String(b.ref_code || '').trim()) q.fail(400, 'Cần mã giao dịch ngân hàng');
    if (method === 'card') {
      if (!/^\d{4}$/.test(String(b.card_last4 || ''))) q.fail(400, 'Chỉ nhập 4 số cuối của thẻ');
      if (!String(b.card_auth || '').trim()) q.fail(400, 'Bắt buộc nhập mã chuẩn chi');
    }
    for (const k of Object.keys(b)) if (/^(pan|cvv|cvc|card_number|card_no)$/i.test(k)) q.fail(400, 'Không được gửi/lưu số thẻ đầy đủ hoặc CVV');
    const shift = H.needShift(q);
    const out = db.tx(() => {
      if (bank && (db.get('SELECT 1 FROM fin_package_sales WHERE ref_code = ?', String(b.ref_code)) || db.get('SELECT 1 FROM fin_payments WHERE ref_code = ?', String(b.ref_code)))) q.fail(409, 'Mã giao dịch ngân hàng này đã được ghi nhận');
      const voucher = L.nextVoucher(db, 'PT', shift.counter);
      const exp = new Date(today() + 'T00:00:00Z'); exp.setUTCDate(exp.getUTCDate() + pk.valid_days);
      const id = db.run('INSERT INTO fin_package_sales(voucher_no, package_id, patient_id, price, method, ref_code, shift_id, sold_at, expires_at, sold_by, list_price, discount, discount_code) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)',
        voucher, pk.id, Number(b.patient_id), price, method, b.ref_code ?? (method === 'card' ? b.card_auth : null), shift.id, nowLocal(), exp.toISOString().slice(0, 10), q.user.id,
        pk.price, vch?.amount ?? 0, vch?.code ?? null).id;
      // ghi nhận lượt dùng voucher ở CRM (lỗi: hoàn tác cả lần bán)
      if (vch) flat(() => ctx.services.vouchers.redeem(q, { code: vch.code, amount: pk.price, patient_id: Number(b.patient_id), ref: voucher, items: pkgItems1(pk) }));
      L.cbEntry(db, q.fail, { code: voucher, kind: 'thu', fund: method === 'cash' ? 'cash' : 'bank', counter: shift.counter, category: 'ban_goi', amount: price, ref_type: 'package_sale', ref_id: id, shift_id: shift.id, memo: `Bán gói ${pk.code}${vch ? ` (giảm ${vch.amount} theo ${vch.code})` : ''}`, user_id: q.user.id });
      q.audit('sell', 'package', id, { package: pk.code, patient: b.patient_id, amount: price, list_price: pk.price, discount: vch?.amount ?? 0, voucher: vch?.code ?? null, method });
      return { id, voucher_no: voucher, expires_at: exp.toISOString().slice(0, 10), price, discount: vch?.amount ?? 0 };
    });
    H.referralSync(q, Number(b.patient_id));
    return out;
  });
  r.get(`${P}/package-sales`, [...CASH, 'doctor', 'nurse'], (q) => {
    const pid = Number(q.query.patient_id); if (!pid) q.fail(400, 'Cần patient_id');
    q.audit('view', 'package_sale', pid);
    return db.all('SELECT * FROM fin_package_sales WHERE patient_id = ? ORDER BY id DESC', pid).map(saleView);
  });
  r.post(`${P}/package-sales/:id/redeem`, [...CASH, 'doctor', 'nurse'], (q) => {   // trừ lượt khi thực hiện dịch vụ
    const s = db.get('SELECT * FROM fin_package_sales WHERE id = ?', Number(q.params.id)); if (!s) q.fail(404, 'Không thấy gói đã bán');
    const v = saleView(s);
    if (v.status === 'expired') q.fail(409, `Gói đã hết hạn ngày ${s.expires_at}: đã khóa`);
    if (v.status !== 'active') q.fail(409, 'Gói đã hoàn tiền');
    const vs = db.get(`SELECT vs.*, vv.patient_id FROM visit_services vs JOIN visits vv ON vv.id = vs.visit_id WHERE vs.id = ?`, Number(q.body.visit_service_id));
    if (!vs) q.fail(404, 'Không thấy dịch vụ chỉ định');
    if (vs.patient_id !== s.patient_id) q.fail(409, 'Dịch vụ không thuộc bệnh nhân đã mua gói');
    if (vs.status === 'cancelled') q.fail(409, 'Dịch vụ đã hủy');
    const item = v.items.find(i => i.service_id === vs.service_id);
    if (!item) q.fail(409, 'Dịch vụ không nằm trong gói');
    if (item.left < vs.quantity) q.fail(409, `Gói chỉ còn ${item.left} lượt dịch vụ này`);
    return db.tx(() => {
      if (L.billedQty(db, 'service', vs.id) > 0) q.fail(409, 'Dịch vụ đã được thu tiền hoặc đã trừ gói');
      db.run('INSERT INTO fin_package_redeems(sale_id, service_id, visit_service_id, qty, at, by_user) VALUES (?,?,?,?,?,?)', s.id, vs.service_id, vs.id, vs.quantity, nowLocal(), q.user.id);
      q.audit('redeem', 'package_sale', s.id, { visit_service: vs.id, qty: vs.quantity }); return { ok: true, left: item.left - vs.quantity };
    });
  });
  r.post(`${P}/package-sales/:id/refund`, ['manager'], (q) => {   // hoàn gói theo tỷ lệ giá trị dịch vụ chưa dùng
    const s = db.get('SELECT * FROM fin_package_sales WHERE id = ?', Number(q.params.id)); if (!s) q.fail(404, 'Không thấy gói đã bán');
    if (s.status !== 'active') q.fail(409, 'Gói đã hoàn tiền');
    const why = String(q.body.reason || '').trim(); if (why.length < 5) q.fail(400, 'Cần lý do hoàn gói');
    const v = saleView(s), total = v.items.reduce((a, i) => a + i.qty * i.price, 0), unused = v.items.reduce((a, i) => a + i.left * i.price, 0);
    if (!total || unused <= 0) q.fail(409, 'Gói đã dùng hết: không còn gì để hoàn');
    const amount = Math.floor(s.price * unused / total), shift = H.needShift(q);
    const out = db.tx(() => {
      const e = L.cbEntry(db, q.fail, { kind: 'chi', fund: s.method === 'cash' ? 'cash' : 'bank', counter: shift.counter, category: 'hoan_goi', amount, ref_type: 'package_sale', ref_id: s.id, shift_id: shift.id, memo: `Hoàn gói: ${why}`, user_id: q.user.id });
      db.run("UPDATE fin_package_sales SET status = 'refunded', refund_amount = ?, refund_reason = ?, refunded_at = ? WHERE id = ?", amount, why, nowLocal(), s.id);
      q.audit('refund', 'package_sale', s.id, { amount, ratio: unused / total, voucher: e.code }); return { amount, voucher_no: e.code, ratio: unused / total };
    });
    H.referralSync(q, s.patient_id);
    return out;
  });

  // ================= Thưởng giới thiệu (CRM, chỉ khách hàng): chi tiền mặt cho người giới thiệu =================
  // Danh sách thưởng tiền chờ chi; chi = phiếu chi sổ quỹ (danh mục marketing) + đánh dấu đã chi ở CRM, cùng một giao dịch.
  r.get(`${P}/referral-rewards`, CASH, (q) => ctx.services.referrals?.cashDue?.(q) ?? []);
  r.post(`${P}/referral-rewards/:id/pay`, CASH, (q) => {
    const svc = ctx.services.referrals; if (!svc) q.fail(404, 'Chưa có chương trình giới thiệu (CRM)');
    const x = svc.cashDueOne(q, Number(q.params.id));
    const limit = L.limits(q.legal).expenseApproval;
    if (x.reward_vnd > limit && !isMgr(q.user)) q.fail(403, `Thưởng trên ${limit.toLocaleString('vi-VN')}đ: quản lý chi`);
    const shift = H.needShift(q);
    return db.tx(() => {
      const e = L.cbEntry(db, q.fail, { kind: 'chi', fund: 'cash', counter: shift.counter, category: 'marketing', amount: x.reward_vnd, ref_type: 'referral', ref_id: x.id, shift_id: shift.id,
        memo: `Thưởng giới thiệu cho khách ${x.referrer_code} (khách mới ${x.referee_code}, ${x.source_ref})`, user_id: q.user.id });
      flat(() => svc.markPaid(q, x.id, e.code));
      q.audit('referral_pay', 'crm_referral', x.id, { amount: x.reward_vnd, voucher: e.code });
      return { ok: true, voucher_no: e.code, amount: x.reward_vnd };
    });
  });

  // ================= TC-19: chứng từ đính kèm =================
  r.post(`${P}/attachments`, CASH, (q) => {
    const b = q.body;
    if (!ATT_REFS.includes(b.ref_type)) q.fail(400, 'ref_type không hợp lệ'); const refId = Number(b.ref_id); if (!Number.isInteger(refId) || refId <= 0) q.fail(400, 'Cần ref_id');
    const name = L.safeName(String(b.filename || '').split(/[\\/]/).pop()), ext = (name.split('.').pop() || '').toLowerCase();
    if (!MIME[ext]) q.fail(400, 'Chỉ nhận tệp PDF, PNG, JPG');
    const raw = String(b.content_base64 || ''); if (!raw) q.fail(400, 'Thiếu nội dung tệp');
    const max = L.cfg(q.legal, 'finance.attachment_max_bytes', 10 * 1024 * 1024);
    if (raw.length > Math.ceil(max * 4 / 3) + 8) q.fail(413, `Tệp vượt ${Math.round(max / 1048576)}MB`);
    const buf = Buffer.from(raw, 'base64');
    if (!buf.length) q.fail(400, 'Tệp rỗng'); if (buf.length > max) q.fail(413, `Tệp vượt ${Math.round(max / 1048576)}MB`);
    if (!MAGIC[ext](buf)) q.fail(400, 'Nội dung tệp không khớp định dạng khai báo');
    const id = db.run('INSERT INTO fin_attachments(ref_type, ref_id, filename, mime, size, sha256, data, uploaded_by, uploaded_at) VALUES (?,?,?,?,?,?,?,?,?)',
      b.ref_type, refId, name, MIME[ext], buf.length, crypto.createHash('sha256').update(buf).digest('hex'), buf, q.user.id, nowLocal()).id;
    q.audit('attach', b.ref_type, refId, { attachment: id, size: buf.length }); return { id, size: buf.length };
  }, { maxBody: 15e6 });   // tệp 10 MB ~ 13,4 MB base64
  r.get(`${P}/attachments`, CASH, (q) => db.all('SELECT id, ref_type, ref_id, filename, mime, size, sha256, uploaded_at FROM fin_attachments WHERE ref_type = ? AND ref_id = ? ORDER BY id', String(q.query.ref_type), Number(q.query.ref_id)));
  r.get(`${P}/attachments/:id`, CASH, (q) => {
    const a = db.get('SELECT * FROM fin_attachments WHERE id = ?', Number(q.params.id)); if (!a) q.fail(404, 'Không thấy tệp');
    q.audit('download', 'attachment', a.id); return q.file(Buffer.from(a.data), a.mime, a.filename);
  });

  // ================= TC-22: đối soát =================
  r.get(`${P}/reconciliation/summary`, BOOK, (q) => {
    const { from, to } = period(q); q.audit('view', 'reconciliation_summary', null, { from, to });
    const tx = db.all('SELECT * FROM fin_bank_tx WHERE substr(COALESCE(occurred_at, created_at),1,10) BETWEEN ? AND ? ORDER BY id DESC', from, to);
    const matched = tx.filter(x => x.status === 'matched'), unmatched = tx.filter(x => x.status === 'unmatched');
    const missing = db.all(`SELECT p.id, p.voucher_no, p.method, p.amount, p.ref_code, p.created_at, rc.code receipt_code FROM fin_payments p JOIN fin_receipts rc ON rc.id = p.receipt_id
      WHERE p.kind = 'pay' AND p.method IN ('transfer','qr') AND substr(p.created_at,1,10) BETWEEN ? AND ?
      AND NOT EXISTS (SELECT 1 FROM fin_bank_tx b WHERE b.tx_ref = p.ref_code) AND NOT EXISTS (SELECT 1 FROM fin_recon x WHERE x.kind = 'payment' AND x.ref_id = p.id AND x.status = 'rejected') ORDER BY p.id DESC`, from, to);
    const recon = db.get(`SELECT COUNT(*) n, COALESCE(SUM(CASE WHEN status = 'confirmed' THEN 1 END),0) confirmed, COALESCE(SUM(CASE WHEN status = 'pending' THEN 1 END),0) pending,
      COALESCE(SUM(CASE WHEN status = 'rejected' THEN 1 END),0) rejected FROM fin_recon WHERE substr(entered_at,1,10) BETWEEN ? AND ?`, from, to);
    const pos = db.get(`SELECT COUNT(*) n, COALESCE(SUM(pos_fee),0) fee FROM fin_payments p WHERE method = 'card' AND kind = 'pay' AND pos_fee > 0 AND substr(created_at,1,10) BETWEEN ? AND ?
      AND NOT EXISTS (SELECT 1 FROM fin_pos_settled s WHERE s.payment_id = p.id)`, from, to);
    return { from, to, bank_tx: tx.length, matched: matched.length, auto_match_rate: tx.length ? Math.round(matched.length * 1000 / tx.length) / 10 : null,
      matched_amount: matched.reduce((a, x) => a + x.amount, 0), unmatched, excess_amount: unmatched.reduce((a, x) => a + x.amount, 0), missing, missing_amount: missing.reduce((a, x) => a + x.amount, 0),
      recon, pos_fee_unsettled: pos };
  });
  r.post(`${P}/reconciliation/bank-tx/:id/link`, BOOK, (q) => {   // khớp tay giao dịch ngân hàng chưa khớp: tạo khoản chờ xác nhận bởi người khác
    const t = db.get('SELECT * FROM fin_bank_tx WHERE id = ?', Number(q.params.id)); if (!t) q.fail(404, 'Không thấy giao dịch');
    if (t.status !== 'unmatched') q.fail(409, 'Giao dịch đã khớp (bị khóa)');
    const rc = L.receiptState(db, Number(q.body.receipt_id)); if (!rc) q.fail(404, 'Không thấy phiếu thu');
    if (t.amount > rc.collectable) q.fail(400, `Số tiền vượt số còn phải thu (${rc.collectable})`);
    return db.tx(() => {
      const shift = db.get("SELECT * FROM fin_shifts WHERE cashier_id = ? AND status = 'open'", q.user.id) || null;
      const p = H.addPayment(q, shift, rc.id, { method: 'qr', amount: t.amount, ref_code: t.tx_ref }, { trusted: false });
      db.run("UPDATE fin_bank_tx SET status = 'matched', receipt_id = ?, payment_id = ? WHERE id = ?", rc.id, p.id, t.id);
      q.audit('bank_tx_link', 'bank_transaction', t.tx_ref, { receipt: rc.code }); return { ok: true, payment_id: p.id, pending_recon: p.pending_recon };
    });
  });
  r.post(`${P}/reconciliation/pos-settle`, BOOK, (q) => {   // ghi nhận phí POS thành chi phí khi đối soát (TC-06)
    const { from, to } = { from: q.body.from, to: q.body.to };
    if (!L.isDate(from) || !L.isDate(to)) q.fail(400, 'from/to phải là ngày dạng YYYY-MM-DD');
    return db.tx(() => {
      const ps = db.all(`SELECT p.id, p.pos_fee FROM fin_payments p WHERE method = 'card' AND kind = 'pay' AND pos_fee > 0 AND substr(created_at,1,10) BETWEEN ? AND ?
        AND NOT EXISTS (SELECT 1 FROM fin_pos_settled s WHERE s.payment_id = p.id)`, from, to);
      const total = ps.reduce((a, x) => a + x.pos_fee, 0); if (!total) q.fail(409, 'Không có phí POS chưa ghi nhận trong kỳ');
      const e = L.cbEntry(db, q.fail, { kind: 'chi', fund: 'bank', counter: 'Q1', category: 'phi_pos', amount: total, ref_type: 'pos_settle', memo: `Phí POS ${from}..${to} (${ps.length} giao dịch)`, user_id: q.user.id });
      for (const x of ps) db.run('INSERT INTO fin_pos_settled(payment_id, cashbook_code, at) VALUES (?,?,?)', x.id, e.code, nowLocal());
      q.audit('pos_settle', 'cashbook', e.id, { total, n: ps.length }); return { total, n: ps.length, voucher_no: e.code };
    });
  });
  r.get(`${P}/reconciliation/minutes`, BOOK, (q) => {   // biên bản đối soát theo kỳ (CSV)
    const { from, to } = period(q);
    const rows = db.all(`SELECT 'Khớp' kind, tx_ref, amount, content, occurred_at at FROM fin_bank_tx WHERE status = 'matched' AND substr(COALESCE(occurred_at, created_at),1,10) BETWEEN ? AND ?
      UNION ALL SELECT 'Thừa (chưa khớp phiếu)', tx_ref, amount, content, occurred_at FROM fin_bank_tx WHERE status = 'unmatched' AND substr(COALESCE(occurred_at, created_at),1,10) BETWEEN ? AND ?
      UNION ALL SELECT 'Thiếu (chưa có giao dịch NH)', ref_code, amount, voucher_no, created_at FROM fin_payments p WHERE kind = 'pay' AND method IN ('transfer','qr') AND substr(created_at,1,10) BETWEEN ? AND ?
        AND NOT EXISTS (SELECT 1 FROM fin_bank_tx b WHERE b.tx_ref = p.ref_code) AND NOT EXISTS (SELECT 1 FROM fin_recon x WHERE x.kind = 'payment' AND x.ref_id = p.id AND x.status = 'rejected')`, from, to, from, to, from, to);
    q.audit('export', 'reconciliation_minutes', null, { from, to, rows: rows.length });
    const head = `Biên bản đối soát giao dịch từ ${from} đến ${to}. Người lập: ${q.user.full_name || q.user.username || ''}. Ký xác nhận: Kế toán ............  Quản lý ............\r\n`;
    return q.file('\uFEFF' + head + L.toCsv(rows, [{ key: 'kind', label: 'Loại' }, { key: 'tx_ref', label: 'Mã giao dịch' }, { key: 'amount', label: 'Số tiền' }, { key: 'content', label: 'Nội dung/Chứng từ' }, { key: 'at', label: 'Thời điểm' }]).slice(1),
      'text/csv; charset=utf-8', `bien-ban-doi-soat-${L.safeName(from)}-${L.safeName(to)}.csv`);
  });
}

module.exports = { migrate, routes };
