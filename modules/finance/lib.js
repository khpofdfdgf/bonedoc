// Hàm dùng chung của module finance: thời gian, số chứng từ liên tục, tính tiền, sổ quỹ, phê duyệt.
const nowLocal = () => {
  const d = new Date(), p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
};
const today = () => nowLocal().slice(0, 10);
const esc = (s) => String(s ?? '').replace(/[<>&"']/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' }[c]));
const isMgr = (u) => u.roles.includes('manager');

function posInt(fail, v, label, { allowZero = false } = {}) {
  const n = Number(v);
  if (!Number.isInteger(n) || n < 0 || (!allowZero && n === 0)) fail(400, `${label} phải là số nguyên VND ${allowZero ? '≥ 0' : '> 0'}`);
  return n;
}

// Số chứng từ liên tục theo (loại, quầy, năm). Gọi trong giao dịch.
function nextVoucher(db, prefix, counter, year = today().slice(0, 4)) {
  const key = `${prefix}:${counter}:${year}`;
  db.run('INSERT INTO fin_seq(name, value) VALUES (?, 1) ON CONFLICT(name) DO UPDATE SET value = value + 1', key);
  const { value } = db.get('SELECT value FROM fin_seq WHERE name = ?', key);
  return `${prefix}-${counter}-${year}-${String(value).padStart(6, '0')}`;
}
function nextNumber(db, name) {
  db.run('INSERT INTO fin_seq(name, value) VALUES (?, 1) ON CONFLICT(name) DO UPDATE SET value = value + 1', name);
  return db.get('SELECT value FROM fin_seq WHERE name = ?', name).value;
}

// Đọc khóa cấu hình pháp lý theo đường dẫn "a.b.c"; thiếu khóa thì dùng mặc định và cảnh báo MỘT lần (T-17).
// Các khóa cần thêm vào config/legal-params.json được liệt kê ở docs/legal-keys/finance.json.
const _warned = new Set();
function cfg(legal, path, def) {
  let v = legal;
  for (const k of path.split('.')) v = v == null ? undefined : v[k];
  if (v === undefined || v === null) {
    if (!_warned.has(path)) { _warned.add(path); console.warn(`[finance] thiếu khóa legal-params "${path}", dùng mặc định ${JSON.stringify(def)}`); }
    return def;
  }
  return v;
}
const limits = (legal) => ({
  cashierDiscountPct: cfg(legal, 'finance.cashier_discount_max_pct', 5),     // % tối đa thu ngân tự giảm (chính sách nội bộ)
  expenseApproval: cfg(legal, 'finance.expense_approval_limit', 5000000),     // phiếu chi vượt mức cần duyệt
  advanceLow: cfg(legal, 'finance.advance_low_threshold', 500000),
  discountAlertPct: cfg(legal, 'finance.alert_discount_pct', 20),
  refundAlertCount: cfg(legal, 'finance.alert_refund_count', 3),
  shiftDiffAlert: cfg(legal, 'finance.alert_shift_diff', 100000),
});
const isDate = (s) => {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(s + 'T00:00:00Z');
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
};
// Điều kiện SQL: thanh toán/tạm ứng chỉ tính khi không có bản ghi đối soát, hoặc đã được xác nhận (NT-2).
const PAY_OK = "NOT EXISTS (SELECT 1 FROM fin_recon rcn WHERE rcn.kind = 'payment' AND rcn.ref_id = fin_payments.id AND rcn.status <> 'confirmed')";
const ADV_OK = "NOT EXISTS (SELECT 1 FROM fin_recon rcn WHERE rcn.kind = 'advance' AND rcn.ref_id = fin_advances.id AND rcn.status <> 'confirmed')";

// ---- BHYT
const DEFAULT_CARD_PATTERN = '^[A-Z]{2}\\d{13}$';
const DEFAULT_SYMBOL_PATTERN = '^[CK]\\d{2}[TDLM][A-Z]{2}$';   // ký hiệu theo mẫu TT 78/2021; CHƯA đối chiếu TT 91/2026 (xem docs/modules/finance.md)
const DEFAULT_TAX_PATTERN = '^\\d{10}(-?\\d{3})?$';
const DEFAULT_XML_VERSION = '2.0.0';
function cardStatus(patient, visitDate, pattern = DEFAULT_CARD_PATTERN) {
  const w = [];
  if (!patient.insurance_no) w.push('Chưa có số thẻ BHYT');
  if (patient.insurance_no && patient.insurance_to && patient.insurance_to < visitDate) w.push('Thẻ BHYT đã hết hạn ' + patient.insurance_to);
  if (patient.insurance_no && patient.insurance_from && patient.insurance_from > visitDate) w.push('Thẻ BHYT chưa có hiệu lực (từ ' + patient.insurance_from + ')');
  if (patient.insurance_no && !new RegExp(pattern, 'i').test(String(patient.insurance_no).replace(/[\s-]/g, ''))) w.push('Số thẻ BHYT sai định dạng (2 chữ + 13 số)');
  return { valid: w.length === 0, warnings: w };
}
// Adapter tra cứu thẻ: chỉ có chế độ mock, KHÔNG gọi Cổng giám định BHYT thật.
const bhytAdapter = {
  mode: 'mock',
  lookup(patient, visitDate, pattern) {
    const st = cardStatus(patient, visitDate, pattern);
    return { ...st, mock: true, lookup_code: 'MOCK-' + require('node:crypto').createHash('sha1').update(String(patient.insurance_no || '') + visitDate).digest('hex').slice(0, 10).toUpperCase(),
      note: 'Bản mô phỏng. Cần đăng ký với BHXH Việt Nam để tra cứu thật.' };
  },
};

// ---- Tính tiền một lượt khám
function billedQty(db, kind, ref) {
  const n = db.get('SELECT COALESCE(SUM(qty),0) n FROM fin_receipt_items WHERE kind = ? AND ref_id = ? AND active = 1', kind, ref).n;
  // Dịch vụ đã trừ vào gói khám (TC-11) coi như đã thanh toán.
  return kind === 'service' ? n + db.get('SELECT COALESCE(SUM(qty),0) n FROM fin_package_redeems WHERE visit_service_id = ?', ref).n : n;
}
// C-2: tỷ lệ đồng chi trả theo MỨC HƯỞNG của thẻ BHYT còn hiệu lực tại ngày khám (bảng patient_insurance do module reception lưu),
// tra qua legal.bhyt_copay.patient_share_by_benefit_level. Không nhận tỷ lệ từ người dùng; chỉ manager ghi đè (kèm lý do, có audit).
const normCard = (s) => String(s || '').replace(/[\s-]/g, '').toUpperCase();
function copayFor(db, legal, patient, vdate) {
  const def = cfg(legal, 'bhyt_copay.default_patient_share', 0.2);
  const table = legal.bhyt_copay?.patient_share_by_benefit_level || {};
  let rows = [];
  try {
    rows = db.all('SELECT * FROM patient_insurance WHERE patient_id = ? AND valid_from <= ? AND valid_to >= ? ORDER BY valid_to DESC, id DESC', patient.id, vdate, vdate);
  } catch { rows = []; }   // chưa có bảng của reception
  const card = rows.find(c => normCard(c.card_no) === normCard(patient.insurance_no));
  if (!card) return { share: def, source: 'default', note: 'Không có thẻ BHYT còn hiệu lực trong hồ sơ tiếp đón: tạm tính theo mức mặc định' };
  if (card.benefit_rate == null) return { share: def, source: 'default', note: 'Thẻ chưa ghi mức hưởng: tạm tính theo mức mặc định' };
  const s = table[String(card.benefit_rate)];
  if (typeof s !== 'number' || s < 0 || s > 1) return { share: def, source: 'default', note: `Mức hưởng ${card.benefit_rate}% chưa có trong bảng tham số: tạm tính theo mức mặc định` };
  return { share: s, source: 'card', benefit_rate: card.benefit_rate, note: null };
}
function calcVisit(db, legal, fail, visitId, { selection, override } = {}) {
  const visit = db.get('SELECT * FROM visits WHERE id = ?', visitId);
  if (!visit) fail(404, 'Không thấy lượt khám');
  const patient = db.get('SELECT * FROM patients WHERE id = ?', visit.patient_id);
  const vdate = (visit.registered_at || today()).slice(0, 10);
  const cp = copayFor(db, legal, patient, vdate);
  let share = cp.share, copaySource = cp.source;
  if (override) {
    if (typeof override.share !== 'number' || override.share < 0 || override.share > 1) fail(400, 'Tỷ lệ đồng chi trả ghi đè phải trong khoảng 0..1');
    share = override.share; copaySource = 'override';
  }
  const card = visit.payer === 'bhyt' ? bhytAdapter.lookup(patient, vdate, cfg(legal, 'bhyt.card_no_pattern', DEFAULT_CARD_PATTERN)) : null;
  const bhytOn = !!card && card.valid;
  const medVat = legal.vat?.medical_services ?? null, drugVat = cfg(legal, 'vat.drugs', 0.05);

  const cand = [];
  for (const vs of db.all(`SELECT vs.*, s.code, s.name, s.category, s.bhyt_price, s.bhyt_code, s.vat_rate FROM visit_services vs
      JOIN services s ON s.id = vs.service_id WHERE vs.visit_id = ? AND vs.status <> 'cancelled' ORDER BY vs.id`, visitId)) {
    const avail = vs.quantity - billedQty(db, 'service', vs.id);
    const bp = vs.bhyt_price > 0 ? Math.min(vs.bhyt_price, vs.unit_price) : 0;
    cand.push({ kind: 'service', ref_id: vs.id, code: vs.code, name: vs.name, unit: 'lần', avail, unit_price: vs.unit_price, bhyt_unit: bp,
      bhyt_code: vs.bhyt_code, vat_rate: vs.vat_rate > 0 ? vs.vat_rate : medVat, svc_status: vs.status, service_id: vs.service_id, category: vs.category });   // service_id, category: cho voucher "Áp dụng cho"
  }
  for (const pi of db.all(`SELECT pi.*, d.code, d.name, d.unit du, d.sale_price, d.bhyt_covered, d.bhyt_code FROM prescription_items pi
      JOIN prescriptions p ON p.id = pi.prescription_id JOIN drugs d ON d.id = pi.drug_id
      WHERE p.visit_id = ? AND p.status <> 'cancelled' ORDER BY pi.id`, visitId)) {
    const avail = (pi.dispensed_qty || 0) - billedQty(db, 'drug', pi.id);
    cand.push({ kind: 'drug', ref_id: pi.id, code: pi.code, name: pi.name, unit: pi.du, avail, unit_price: pi.sale_price,
      bhyt_unit: pi.bhyt_covered ? pi.sale_price : 0, bhyt_code: pi.bhyt_code, vat_rate: drugVat });
  }
  let chosen = cand.filter(c => c.avail > 0);
  if (selection) {
    chosen = [];
    for (const s of selection) {
      const c = cand.find(x => x.kind === s.kind && x.ref_id === Number(s.ref_id));
      if (!c) fail(400, `Dòng ${s.kind}#${s.ref_id} không thuộc lượt khám này`);
      const qty = s.qty == null ? c.avail : Number(s.qty);
      if (!(qty > 0) || qty > c.avail + 1e-9) fail(409, `"${c.name}" đã thu hoặc vượt số lượng còn có thể thu (${c.avail})`);
      chosen.push({ ...c, avail: qty });
    }
  }
  const lines = chosen.map(c => {
    const qty = c.avail, amount = Math.round(qty * c.unit_price);
    const bhytBase = bhytOn ? Math.round(qty * c.bhyt_unit) : 0;
    const bhyt_pay = Math.round(bhytBase * (1 - share));
    return { kind: c.kind, ref_id: c.ref_id, code: c.code, name: c.name, unit: c.unit, qty, unit_price: c.unit_price, amount, bhyt_pay, bhyt_base: bhytBase,
      patient_amount: amount - bhyt_pay, vat_rate: c.vat_rate, bhyt_code: c.bhyt_code, svc_status: c.svc_status,
      ...(c.kind === 'service' ? { service_id: c.service_id, category: c.category } : {}) };
  });
  const sum = (k) => lines.reduce((a, l) => a + l[k], 0);
  return { visit, patient, card, bhyt_applied: bhytOn, copay_share: share, copay_source: copaySource, copay_note: cp.note, copay_benefit_rate: cp.benefit_rate ?? null, lines,
    totals: { subtotal: sum('amount'), bhyt_pay: sum('bhyt_pay'), patient_gross: sum('patient_amount') } };
}

// ---- Trạng thái phiếu thu (tính từ bảng thanh toán, không lưu trùng)
function receiptState(db, id) {
  const r = db.get('SELECT * FROM fin_receipts WHERE id = ?', id);
  if (!r) return null;
  // paid = chỉ tiền đã xác nhận (tiền mặt/thẻ/tạm ứng, hoặc CK/QR đã đối soát). Khoản CK/QR nhập tay chờ đối soát nằm ở `pending_recon`.
  const paid = db.get(`SELECT COALESCE(SUM(amount),0) n FROM fin_payments WHERE receipt_id = ? AND kind = 'pay' AND ${PAY_OK}`, id).n;
  const pending = db.get("SELECT COALESCE(SUM(p.amount),0) n FROM fin_payments p JOIN fin_recon x ON x.kind = 'payment' AND x.ref_id = p.id WHERE p.receipt_id = ? AND p.kind = 'pay' AND x.status = 'pending'", id).n;
  const refunded = -db.get("SELECT COALESCE(SUM(amount),0) n FROM fin_payments WHERE receipt_id = ? AND kind = 'refund'", id).n;
  const waived = db.get('SELECT COALESCE(SUM(amount),0) n FROM fin_debt_waivers WHERE receipt_id = ?', id).n;
  const outstanding = Math.max(0, r.patient_due - paid - waived);
  let status = 'unpaid';
  if (r.status === 'cancelled') status = 'cancelled';
  else if (r.patient_due > 0 && refunded >= r.patient_due) status = 'refunded';
  else if (outstanding === 0) status = 'paid';
  else if (paid > 0) status = 'partial';
  return { ...r, paid, pending_recon: pending, refunded, waived, outstanding, collectable: Math.max(0, outstanding - pending), state: status };
}

// ---- Sổ quỹ
const cashBalance = (db, counter) => {
  const x = db.get("SELECT COALESCE(SUM(CASE kind WHEN 'thu' THEN amount ELSE -amount END),0) n FROM fin_cashbook WHERE fund = 'cash' AND counter = ?", counter);
  return x.n;
};
const bankBalance = (db) => db.get("SELECT COALESCE(SUM(CASE kind WHEN 'thu' THEN amount ELSE -amount END),0) n FROM fin_cashbook WHERE fund = 'bank'").n;

function cbEntry(db, fail, e) {
  if (e.kind === 'chi' && e.fund === 'cash' && !e.force && cashBalance(db, e.counter) < e.amount) fail(409, 'Quỹ tiền mặt không đủ để chi (quỹ không được âm)');
  const code = e.code || nextVoucher(db, e.kind === 'thu' ? 'PT' : 'PC', e.counter || 'Q1');
  // Chi nhánh của bút toán: theo ca (nếu có), không thì theo người lập, mặc định chi nhánh 1.
  const branch = e.branch_id ?? (e.shift_id ? db.get('SELECT branch_id FROM fin_shifts WHERE id = ?', e.shift_id)?.branch_id : null)
    ?? (e.user_id ? db.get('SELECT branch_id FROM users WHERE id = ?', e.user_id)?.branch_id : null) ?? 1;
  const id = db.run(`INSERT INTO fin_cashbook(code, kind, fund, counter, category, amount, ref_type, ref_id, shift_id, occurred_at, memo, approval_id, created_by, branch_id, cost_center)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, code, e.kind, e.fund, e.fund === 'cash' ? e.counter : null, e.category, e.amount, e.ref_type ?? null, e.ref_id ?? null,
    e.shift_id ?? null, nowLocal(), e.memo ?? null, e.approval_id ?? null, e.user_id, branch, e.cost_center ?? null).id;
  return { id, code, branch_id: branch };
}

// ---- Phê duyệt
function useApproval(db, fail, user, id, type, amount) {
  const a = id ? db.get('SELECT * FROM fin_approvals WHERE id = ?', Number(id)) : null;
  if (!a || a.type !== type) fail(403, 'Cần mã phê duyệt hợp lệ của quản lý');
  if (a.status !== 'approved') fail(403, 'Yêu cầu phê duyệt chưa được duyệt');
  if (a.used_at) fail(409, 'Mã phê duyệt đã được dùng');
  if (a.requested_by !== user.id) fail(403, 'Mã phê duyệt do người khác yêu cầu');
  if (amount > a.amount) fail(403, 'Số tiền vượt mức đã được phê duyệt');
  db.run('UPDATE fin_approvals SET used_at = ? WHERE id = ?', nowLocal(), a.id);
  return a;
}

// ---- Đọc số thành chữ (tiếng Việt) cho hóa đơn
function readVND(n) {
  n = Math.round(Math.abs(n));
  if (n === 0) return 'Không đồng';
  const d = ['không', 'một', 'hai', 'ba', 'bốn', 'năm', 'sáu', 'bảy', 'tám', 'chín'];
  const three = (x, full) => {
    const h = Math.floor(x / 100), t = Math.floor((x % 100) / 10), u = x % 10; const o = [];
    if (h || full) o.push(d[h] + ' trăm');
    if (t > 1) o.push(d[t] + ' mươi'); else if (t === 1) o.push('mười'); else if ((h || full) && u) o.push('lẻ');
    if (u) o.push(u === 1 && t > 1 ? 'mốt' : u === 5 && t >= 1 ? 'lăm' : d[u]);
    return o.join(' ');
  };
  const ty = Math.floor(n / 1e9); n %= 1e9;
  const g = [Math.floor(n / 1e6) % 1000, Math.floor(n / 1e3) % 1000, n % 1000], names = ['triệu', 'nghìn', ''];
  const parts = []; let higher = ty > 0;
  if (ty) parts.push(readVND(ty).replace(/ đồng$/, '').toLowerCase() + ' tỷ');
  g.forEach((x, i) => { if (x) { parts.push(three(x, higher) + (names[i] ? ' ' + names[i] : '')); higher = true; } });
  const s = parts.join(' ').replace(/\s+/g, ' ').trim() + ' đồng';
  return s[0].toUpperCase() + s.slice(1);
}

// Kiểu number (kể cả âm) ghi nguyên; chỉ chuỗi bắt đầu bằng = + - @ \t \r mới bị thêm dấu ' chống CSV injection (TH-2).
const csvCell = (v) => {
  let s = typeof v === 'number' && Number.isFinite(v) ? String(v) : String(v ?? '');
  if (typeof v !== 'number' && /^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return /[",\r\n;]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
};
// Làm sạch một đoạn tên tệp tải về (TH-3): chỉ chữ, số, . _ -
const safeName = (s) => String(s ?? '').replace(/[^A-Za-z0-9._-]/g, '_');
const toCsv = (rows, cols) => '\uFEFF' + [cols.map(c => csvCell(c.label)).join(','), ...rows.map(r => cols.map(c => csvCell(r[c.key])).join(','))].join('\r\n');

// ---- Phạm vi khu vực (WAVE2 mục 3). col do code truyền vào, không phải dữ liệu người dùng.
const sqlIn = (ids) => `(${ids.map(() => '?').join(',')})`;
const branchesOfRegion = (db, rid) => db.all('SELECT id FROM branches WHERE COALESCE(region_id, 1) = ?', Number(rid)).map(x => x.id);
// Chi nhánh người dùng được thao tác nghiệp vụ hằng ngày (phiếu thu, ca, sổ quỹ): thu ngân chỉ chi nhánh của mình;
// kế toán/quản lý/admin: mọi chi nhánh thuộc khu vực của mình (không gồm khu vực liên kết); chủ: tất cả.
function opBranches(db, q) {
  if (q.user.isOwner) return null;   // null = không giới hạn
  const roles = q.user.roles || [];
  if (!(roles.includes('manager') || roles.includes('accountant') || roles.includes('admin'))) return [q.user.branch_id || 1];
  const rs = q.scope.own();
  return rs.length ? db.all(`SELECT id FROM branches WHERE COALESCE(region_id, 1) IN ${sqlIn(rs)}`, ...rs).map(x => x.id) : [];
}
function opScope(db, q, col) {
  if (!/^[A-Za-z_][\w.]*$/.test(col)) throw new Error('Tên cột không hợp lệ');
  const b = opBranches(db, q);
  if (b === null) return { sql: '1=1', params: [] };
  return b.length ? { sql: `COALESCE(${col}, 1) IN ${sqlIn(b)}`, params: b } : { sql: '0=1', params: [] };
}
const opHas = (db, q, branchId) => { const b = opBranches(db, q); return b === null || b.includes(Number(branchId) || 1); };
// Phạm vi báo cáo: phần 'reports' của lõi (khu vực mình + khu vực liên kết phần báo cáo; chủ thấy tất cả),
// kèm bộ lọc tùy chọn ?region_id= / ?branch_id= (phải nằm trong phạm vi, ngược lại 403).
function reportScope(db, q, col) {
  const base = q.scope.sql(col, 'reports'), sql = [base.sql], params = [...base.params];
  if (q.query.branch_id != null && q.query.branch_id !== '') {
    const b = Number(q.query.branch_id);
    if (!Number.isInteger(b) || !q.scope.has(b, 'reports')) q.fail(403, 'Chi nhánh nằm ngoài phạm vi báo cáo của bạn');
    sql.push(`COALESCE(${col}, 1) = ?`); params.push(b);
  }
  if (q.query.region_id != null && q.query.region_id !== '') {
    const rg = Number(q.query.region_id);
    if (!Number.isInteger(rg) || !q.scope.regions('reports').includes(rg)) q.fail(403, 'Khu vực nằm ngoài phạm vi báo cáo của bạn');
    const bs = branchesOfRegion(db, rg);
    sql.push(bs.length ? `COALESCE(${col}, 1) IN ${sqlIn(bs)}` : '0=1'); params.push(...bs);
  }
  return { sql: sql.join(' AND '), params };
}
// Khu vực + chi nhánh người dùng chọn được ở bộ lọc báo cáo.
function reportChoices(db, q) {
  const bs = q.scope.branches('reports'), rs = q.scope.regions('reports');
  return {
    regions: rs.length ? db.all(`SELECT id, code, name FROM regions WHERE id IN ${sqlIn(rs)} ORDER BY id`, ...rs) : [],
    branches: bs.length ? db.all(`SELECT id, code, name, COALESCE(region_id, 1) region_id FROM branches WHERE id IN ${sqlIn(bs)} ORDER BY id`, ...bs) : [],
  };
}
// Chi nhánh của thanh toán: theo phiếu thu, không thì theo ca, mặc định 1 (dùng khi thanh toán không có cột riêng).
const PAY_BRANCH = 'COALESCE((SELECT rc.branch_id FROM fin_receipts rc WHERE rc.id = fin_payments.receipt_id), (SELECT s.branch_id FROM fin_shifts s WHERE s.id = fin_payments.shift_id), 1)';

module.exports = { opBranches, opScope, opHas, reportScope, reportChoices, sqlIn, PAY_BRANCH, billedQty, nowLocal, today, esc, isMgr, posInt, nextVoucher, nextNumber, limits, cfg, isDate, safeName, PAY_OK, ADV_OK, DEFAULT_CARD_PATTERN, DEFAULT_SYMBOL_PATTERN, DEFAULT_TAX_PATTERN, DEFAULT_XML_VERSION, cardStatus, bhytAdapter, calcVisit, receiptState,
  cashBalance, bankBalance, cbEntry, useApproval, readVND, toCsv };


