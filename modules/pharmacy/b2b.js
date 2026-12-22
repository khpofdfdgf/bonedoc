// Đối tác mua thuốc (B2B): bảng giá theo nhóm, chiết khấu theo số lượng, hạn mức công nợ, duyệt đơn, đóng gói FEFO, giao hàng, hóa đơn, thanh toán.
// Tính năng gói 'partner_sales'. Cổng đối tác (vai trò 'partner', partner_type 'buyer') luôn lọc theo q.user.partner_id.
const crypto = require('node:crypto');
const U = require('./util');
const reportPdf = require('../_lib/report-pdf');
const { move, batchState } = require('./stock');
const PHONE = /^\+?\d[\d\s.\-]{7,14}$/;
const { today, nowIso, r3, isCtrl, nextCode, branchOf, inScope, checkQty, addDays, daysBetween } = U;

const F = { feature: 'partner_sales' };
const PAY_DAYS = [7, 15, 30];
const isCold = (s) => /lạnh|2\s*[-–~]\s*8\s*°?c|cold|refriger/i.test(String(s || ''));
const sealCode = () => crypto.randomBytes(4).toString('hex').toUpperCase();

function routes(r, ctx) {
  const { db } = ctx;
  const STAFF = ['pharmacist', 'manager', 'accountant'], PK = ['pharmacist'], MG = ['manager'];

  // ---------- Kho bán buôn (điều kiện pháp lý: partner_sales.* trong docs/legal-keys/partner_sales.json)
  // Giấy phép bán buôn thuộc pháp nhân + địa điểm kho; phòng khám, khoa dược, nhà thuốc nội bộ KHÔNG được bán buôn bằng tồn bán lẻ/cấp phát.
  // Vì vậy đơn đối tác chỉ xuất từ kho loại 'wholesale' (một điểm tồn riêng trong branches, khai báo ở ph_warehouses).
  const requireGdp = (q) => (q?.legal?.partner_sales?.require_gdp ?? true) !== false;
  const whProblem = (w, q) => {
    if (!w.active) return 'Kho bán buôn đã ngừng';
    if (w.type !== 'wholesale' || !/b[aá]n\s*bu[oô]n|wholesale/i.test(String(w.license_scope || ''))) return 'Giấy chứng nhận của kho không có phạm vi bán buôn';
    if (!w.license_no || !w.license_expiry) return 'Kho bán buôn chưa có số giấy chứng nhận đủ điều kiện kinh doanh dược';
    if (w.license_expiry < today()) return `Giấy chứng nhận kho bán buôn hết hạn từ ${w.license_expiry}`;
    if (!String(w.responsible_license || '').trim()) return 'Kho bán buôn chưa có người chịu trách nhiệm chuyên môn (số chứng chỉ hành nghề dược)';
    if (requireGdp(q) && (!w.gdp_no || (w.gdp_expiry && w.gdp_expiry < today()))) return 'Kho bán buôn chưa có hoặc hết hạn chứng nhận GDP';
    return null;
  };
  const validWarehouses = (q) => db.all("SELECT * FROM ph_warehouses WHERE type = 'wholesale' AND active = 1 ORDER BY id").filter(w => !whProblem(w, q));
  const WH_FIELDS = ['address', 'license_no', 'license_scope', 'license_expiry', 'gdp_no', 'gdp_expiry', 'responsible_name', 'responsible_license'];
  const whCheck = (q, o) => {
    if (!String(o.address || '').trim() || !String(o.license_no || '').trim()) q.fail(400, 'Cần địa chỉ kho và số giấy chứng nhận đủ điều kiện kinh doanh dược');
    if (!/b[aá]n\s*bu[oô]n|wholesale/i.test(String(o.license_scope || ''))) q.fail(400, "Phạm vi giấy chứng nhận phải là bán buôn (license_scope: 'wholesale')");
    if (!U.isDate(o.license_expiry)) q.fail(400, 'Hạn giấy chứng nhận không hợp lệ (YYYY-MM-DD)');
    if (o.gdp_expiry && !U.isDate(o.gdp_expiry)) q.fail(400, 'Hạn GDP không hợp lệ (YYYY-MM-DD)');
  };
  r.get('/api/ph/warehouses', STAFF, (q) => db.all('SELECT w.*, b.name AS branch_name FROM ph_warehouses w JOIN branches b ON b.id = w.branch_id ORDER BY w.id').map(w => ({ ...w, problem: whProblem(w, q) })), F);
  r.post('/api/ph/warehouses', MG, (q) => {
    const b = q.body, bid = Number(b.branch_id);
    if (!db.get('SELECT 1 AS x FROM branches WHERE id = ?', bid)) q.fail(404, 'Không thấy chi nhánh/điểm tồn');
    if (q.scope && !q.scope.has(bid, 'pharmacy')) q.fail(403, 'Chi nhánh nằm ngoài phạm vi khu vực của bạn');
    whCheck(q, b);
    if (db.get('SELECT 1 AS x FROM ph_warehouses WHERE branch_id = ?', bid)) q.fail(409, 'Chi nhánh này đã khai báo kho');
    if (db.get('SELECT 1 AS x FROM ph_stock_ledger WHERE branch_id = ? LIMIT 1', bid) && !b.confirm_empty_history)
      q.fail(409, 'Chi nhánh này đã có giao dịch kho bán lẻ/cấp phát; dùng điểm tồn mới cho kho bán buôn (không trộn tồn)');
    const { id } = db.run(`INSERT INTO ph_warehouses(branch_id, type, address, license_no, license_scope, license_expiry, gdp_no, gdp_expiry, responsible_name, responsible_license, updated_by, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
      bid, 'wholesale', b.address, b.license_no, b.license_scope, b.license_expiry, b.gdp_no ?? null, b.gdp_expiry ?? null, b.responsible_name ?? null, b.responsible_license ?? null, q.user.id, nowIso());
    q.audit('create', 'ph_warehouse', id, { branch_id: bid, license_no: b.license_no, license_expiry: b.license_expiry }); return { id };
  }, F);
  r.put('/api/ph/warehouses/:id', MG, (q) => {
    const id = Number(q.params.id), cur = db.get('SELECT * FROM ph_warehouses WHERE id = ?', id);
    if (!cur) q.fail(404, 'Không thấy kho');
    if (q.scope && !q.scope.has(cur.branch_id, 'pharmacy')) q.fail(403, 'Kho nằm ngoài phạm vi khu vực của bạn');
    const o = { ...cur, ...Object.fromEntries(WH_FIELDS.filter(k => q.body[k] !== undefined).map(k => [k, q.body[k]])) };
    whCheck(q, o);
    db.run(`UPDATE ph_warehouses SET address = ?, license_no = ?, license_scope = ?, license_expiry = ?, gdp_no = ?, gdp_expiry = ?, responsible_name = ?, responsible_license = ?, active = ?, updated_by = ?, updated_at = ? WHERE id = ?`,
      o.address, o.license_no, o.license_scope, o.license_expiry, o.gdp_no, o.gdp_expiry, o.responsible_name, o.responsible_license, q.body.active === undefined ? cur.active : +!!q.body.active, q.user.id, nowIso(), id);
    q.audit('update', 'ph_warehouse', id, { old: Object.fromEntries(WH_FIELDS.map(k => [k, cur[k]])), new: Object.fromEntries(WH_FIELDS.map(k => [k, o[k]])) }); return { ok: true };
  }, F);

  // ---------- Cấu hình bán buôn: công tắc bật + điều kiện kho
  const cfg = () => {
    const o = {};
    for (const x of db.all('SELECT key, value FROM ph_b2b_config')) { try { o[x.key] = JSON.parse(x.value); } catch { /* bỏ qua */ } }
    return { enabled: !!o.enabled };
  };
  const clinicGate = (q) => {
    if (!cfg().enabled) return { ok: false, reason: 'Cổng bán buôn chưa bật.' };
    if (!validWarehouses(q).length) return { ok: false, reason: 'Chưa đủ điều kiện bán buôn: chưa khai báo kho bán buôn có giấy chứng nhận (và GDP) còn hạn.' };
    return { ok: true };
  };
  r.get('/api/ph/b2b/config', STAFF, (q) => ({ ...cfg(), ...clinicGate(q), warehouses: validWarehouses(q).length }), F);
  r.put('/api/ph/b2b/config', MG, (q) => {
    const old = cfg();
    if (typeof q.body.enabled !== 'boolean') q.fail(400, 'enabled phải là true/false');
    if (q.body.enabled && !validWarehouses(q).length) q.fail(409, 'Chỉ bật được khi có kho bán buôn (loại wholesale) với giấy chứng nhận phạm vi bán buôn còn hạn');
    db.run('INSERT INTO ph_b2b_config(key, value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', 'enabled', JSON.stringify(q.body.enabled));
    q.audit('update', 'ph_b2b_config', null, { old, new: { enabled: q.body.enabled } });
    return { ...cfg(), ...clinicGate(q) };
  }, F);
  // ---------- Hồ sơ đối tác mua: giấy chứng nhận, nhóm giá, hạn mức, kỳ hạn
  const partnerOf = (id) => db.get('SELECT * FROM ph_partners WHERE id = ?', id);
  // Kiểm tra bên mua mỗi lần bán: loại cơ sở hợp lệ, số và hạn giấy chứng nhận, địa chỉ theo giấy phép, bản sao giấy phép.
  const partnerGate = (p, q) => {
    if (!p.active) return 'Đối tác đã ngừng hợp tác';
    if (!String(p.types).split(',').includes('buyer')) return 'Đối tác không phải đối tác mua thuốc';
    if (!U.buyerTypes(q?.legal).includes(p.facility_type)) return 'Hồ sơ chưa ghi loại cơ sở mua hợp lệ (nhà thuốc, quầy thuốc, cơ sở bán buôn, cơ sở khám chữa bệnh)';
    if (!p.license_no || !p.license_expiry) return 'Hồ sơ chưa có giấy chứng nhận đủ điều kiện kinh doanh dược';
    if (p.license_expiry < today()) return `Giấy chứng nhận đủ điều kiện kinh doanh dược hết hạn từ ${p.license_expiry}`;
    if (!String(p.license_address || '').trim()) return 'Hồ sơ chưa có địa chỉ kinh doanh theo giấy phép';
    if (!String(p.license_copy_ref || '').trim()) return 'Hồ sơ chưa lưu bản sao giấy phép';
    return null;
  };
  // Kho xuất cho đối tác: kho bán buôn hợp lệ (ưu tiên kho đã gán cho đối tác).
  const whBranch = (q, p) => { const v = validWarehouses(q); return (v.find(w => w.branch_id === p.branch_id) ?? v[0])?.branch_id ?? null; };
  const minExpiry = (q) => U.addMonths(today(), Number(U.config(db, q.legal).min_shelf_months) || 0);

  // ---------- Bảng giá
  r.get('/api/ph/b2b/price-groups', STAFF, () => db.all('SELECT * FROM ph_price_groups ORDER BY name').map(g => ({
    ...g, items: db.all('SELECT i.drug_id, i.price, d.name AS drug_name, d.sale_price FROM ph_price_group_items i JOIN drugs d ON d.id = i.drug_id WHERE group_id = ? ORDER BY d.name', g.id),
  })), F);
  r.post('/api/ph/b2b/price-groups', MG, (q) => {
    const b = q.body, pct = Number(b.default_discount_pct ?? 0);
    if (!String(b.name || '').trim()) q.fail(400, 'Thiếu tên nhóm giá');
    if (!(pct >= 0 && pct <= 100)) q.fail(400, 'Chiết khấu mặc định phải trong 0..100');
    const { id } = db.run('INSERT INTO ph_price_groups(name, default_discount_pct) VALUES (?,?)', String(b.name).trim(), pct);
    q.audit('create', 'ph_price_group', id, { name: b.name, pct }); return { id };
  }, F);
  r.put('/api/ph/b2b/price-groups/:id', MG, (q) => {
    const id = Number(q.params.id), g = db.get('SELECT * FROM ph_price_groups WHERE id = ?', id);
    if (!g) q.fail(404, 'Không thấy nhóm giá');
    const b = q.body;
    if (b.default_discount_pct !== undefined && !(b.default_discount_pct >= 0 && b.default_discount_pct <= 100)) q.fail(400, 'Chiết khấu mặc định phải trong 0..100');
    if (b.items !== undefined && (!Array.isArray(b.items) || b.items.some(i => !db.get('SELECT 1 AS x FROM drugs WHERE id = ?', i.drug_id) || !(Number.isInteger(i.price) && i.price >= 0)))) q.fail(400, 'Dòng giá không hợp lệ (drug_id, price nguyên >= 0)');
    return db.tx(() => {
      db.run('UPDATE ph_price_groups SET name = ?, default_discount_pct = ?, active = ? WHERE id = ?', b.name ?? g.name, b.default_discount_pct ?? g.default_discount_pct, b.active === undefined ? g.active : +!!b.active, id);
      const old = db.all('SELECT drug_id, price FROM ph_price_group_items WHERE group_id = ?', id);
      if (b.items) { db.run('DELETE FROM ph_price_group_items WHERE group_id = ?', id); for (const i of b.items) db.run('INSERT INTO ph_price_group_items(group_id, drug_id, price) VALUES (?,?,?)', id, i.drug_id, i.price); }
      q.audit('update', 'ph_price_group', id, { old: { name: g.name, pct: g.default_discount_pct, items: old }, new: { name: b.name, pct: b.default_discount_pct, items: b.items } });
      return { ok: true };
    });
  }, F);
  r.get('/api/ph/b2b/volume-discounts', STAFF, () => db.all('SELECT * FROM ph_volume_discounts ORDER BY drug_id, min_qty'), F);
  r.put('/api/ph/b2b/volume-discounts', MG, (q) => {
    const rules = q.body.rules;
    if (!Array.isArray(rules) || rules.some(x => !(x.min_qty > 0) || !(x.discount_pct >= 0 && x.discount_pct <= 100)
      || (x.drug_id != null && !db.get('SELECT 1 AS x FROM drugs WHERE id = ?', x.drug_id)) || (x.group_id != null && !db.get('SELECT 1 AS x FROM ph_price_groups WHERE id = ?', x.group_id)))) q.fail(400, 'Mức chiết khấu không hợp lệ (min_qty > 0, discount_pct 0..100)');
    return db.tx(() => {
      const old = db.all('SELECT group_id, drug_id, min_qty, discount_pct FROM ph_volume_discounts');
      db.run('DELETE FROM ph_volume_discounts');
      for (const x of rules) db.run('INSERT INTO ph_volume_discounts(group_id, drug_id, min_qty, discount_pct) VALUES (?,?,?,?)', x.group_id ?? null, x.drug_id ?? null, x.min_qty, x.discount_pct);
      q.audit('update', 'ph_volume_discounts', null, { old, new: rules }); return { n: rules.length };
    });
  }, F);

  function priceFor(partner, drug, qty) {
    const list = Number(drug.sale_price) || 0;
    let base = list;
    const g = partner.group_id ? db.get('SELECT * FROM ph_price_groups WHERE id = ? AND active = 1', partner.group_id) : null;
    if (g) { const it = db.get('SELECT price FROM ph_price_group_items WHERE group_id = ? AND drug_id = ?', g.id, drug.id); base = it ? it.price : Math.round(list * (1 - g.default_discount_pct / 100)); }
    const tiers = db.all('SELECT min_qty, discount_pct FROM ph_volume_discounts WHERE min_qty <= ? AND (group_id IS NULL OR group_id = ?) AND (drug_id IS NULL OR drug_id = ?)', qty, partner.group_id ?? -1, drug.id);
    const pct = Math.max(0, ...tiers.map(t => t.discount_pct));
    const unit = Math.round(base * (1 - pct / 100));
    return { list, base, pct, unit, line: Math.round(unit * qty) };
  }
  const tiersOf = (partner, drugId) => db.all('SELECT min_qty, discount_pct FROM ph_volume_discounts WHERE (group_id IS NULL OR group_id = ?) AND (drug_id IS NULL OR drug_id = ?) ORDER BY min_qty',
    partner.group_id ?? -1, drugId);

  // ---------- Tồn khả dụng cho đối tác = bán được - đã giữ cho đơn thuốc - đã giữ cho đơn đối tác chưa đóng gói
  const available = (q, drug_id, branch, excludeOrder = 0) => {
    if (!branch) return 0;
    const sell = db.get(`SELECT COALESCE(SUM(qty_on_hand),0) AS s FROM ph_batches WHERE drug_id = ? AND branch_id = ? AND status = 'ok' AND expiry_date >= ?`, drug_id, branch, minExpiry(q)).s;
    const rx = db.get(`SELECT COALESCE(SUM(pi.quantity - pi.dispensed_qty),0) AS s FROM prescription_items pi JOIN prescriptions p ON p.id = pi.prescription_id JOIN visits v ON v.id = p.visit_id
      WHERE pi.drug_id = ? AND v.branch_id = ? AND p.status IN ('issued','partially_dispensed')`, drug_id, branch).s;
    const b2b = db.get(`SELECT COALESCE(SUM(i.qty),0) AS s FROM ph_b2b_order_items i JOIN ph_b2b_orders o ON o.id = i.order_id
      WHERE i.drug_id = ? AND o.branch_id = ? AND o.status IN ('pending','approved') AND o.id <> ?`, drug_id, branch, excludeOrder).s;
    return Math.max(0, r3(sell - rx - b2b));
  };

  // ---------- Công nợ: thanh toán trừ dần vào đơn cũ nhất (theo hạn); nợ phát sinh khi đơn được đóng gói/xuất kho
  function ledger(partner_id) {
    const orders = db.all("SELECT id, code, total, due_date, packed_at, invoice_status, invoice_no FROM ph_b2b_orders WHERE partner_id = ? AND status = 'packed' AND payment_method = 'credit' ORDER BY due_date, id", partner_id);
    let paid = db.get('SELECT COALESCE(SUM(amount),0) AS s FROM ph_b2b_payments WHERE partner_id = ?', partner_id).s;
    const t = today(); let outstanding = 0, overdue = 0;
    const rows = orders.map(o => {
      const pay = Math.min(paid, o.total); paid -= pay;
      const unpaid = o.total - pay, od = unpaid > 0 && o.due_date < t ? daysBetween(o.due_date, t) : 0;
      outstanding += unpaid; if (od) overdue += unpaid;
      return { ...o, paid: pay, unpaid, overdue_days: od };
    });
    const open = db.get("SELECT COALESCE(SUM(total),0) AS s FROM ph_b2b_orders WHERE partner_id = ? AND status IN ('pending','approved') AND payment_method = 'credit'", partner_id).s;
    return { orders: rows, outstanding, overdue, open_orders: open, credit_credit: paid };
  }
  const aging = (rows) => {
    const b = { current: 0, d1_30: 0, d31_60: 0, d61_plus: 0 };
    for (const o of rows) if (o.unpaid > 0) { if (!o.overdue_days) b.current += o.unpaid; else if (o.overdue_days <= 30) b.d1_30 += o.unpaid; else if (o.overdue_days <= 60) b.d31_60 += o.unpaid; else b.d61_plus += o.unpaid; }
    return b;
  };
  // Chặn đặt/duyệt: giấy chứng nhận, nợ quá hạn, hạn mức. extra = giá trị đơn đang xét (đơn ghi nợ).
  function creditGate(q, partner, { total = 0, method = 'credit', excludeOpen = 0 } = {}) {
    const bad = partnerGate(partner, q);
    if (bad) q.fail(409, bad, { code: 'partner_license' });
    const l = ledger(partner.id);
    if (l.overdue > 0) q.fail(409, `Đối tác có công nợ quá hạn ${l.overdue.toLocaleString('vi-VN')} ₫, không nhận đơn mới cho đến khi thanh toán`, { code: 'overdue' });
    if (method === 'credit' && l.outstanding + l.open_orders - excludeOpen + total > (partner.credit_limit || 0))
      q.fail(409, `Vượt hạn mức công nợ ${(partner.credit_limit || 0).toLocaleString('vi-VN')} ₫ (nợ ${l.outstanding.toLocaleString('vi-VN')} ₫ + đơn đang xử lý ${(l.open_orders - excludeOpen).toLocaleString('vi-VN')} ₫ + đơn này ${total.toLocaleString('vi-VN')} ₫)`, { code: 'credit_limit' });
    return l;
  }

  // ---------- Dòng hàng của đơn (dùng cho giỏ và đặt hàng)
  function buildLines(q, partner, items, excludeOrder = 0) {
    if (!Array.isArray(items) || !items.length) q.fail(400, 'Đơn không có dòng hàng');
    const seen = new Set(), blocked = U.blockedControl(q.legal), branch = whBranch(q, partner);
    if (!branch) q.fail(409, clinicGate(q).reason || 'Chưa có kho bán buôn hợp lệ', { code: 'wholesale_off' });
    return items.map((it, i) => {
      const n = `Dòng ${i + 1}`, drug = db.get(`SELECT d.*, e.kind, e.supply_scope, e.storage FROM drugs d LEFT JOIN ph_drug_ext e ON e.drug_id = d.id WHERE d.id = ?`, it.drug_id);
      if (!drug || !drug.active) q.fail(404, `${n}: không thấy thuốc`);
      if (seen.has(drug.id)) q.fail(400, `${n}: ${drug.name} bị lặp`); seen.add(drug.id);
      if (blocked.has(drug.control_class)) q.fail(409, `${drug.name}: thuốc kiểm soát đặc biệt (${drug.control_class}) không bán cho đối tác`, { code: 'controlled' });
      if (!String(drug.registration_no || '').trim()) q.fail(409, `${drug.name}: chưa có số đăng ký lưu hành, không bán`, { code: 'no_registration' });
      if (drug.kind === 'supply' && drug.supply_scope === 'internal') q.fail(409, `${drug.name}: vật tư dùng nội bộ không bán`);
      checkQty(q.fail, drug.unit, it.qty, `${n} (${drug.name}): số lượng`);
      if (!(drug.sale_price > 0)) q.fail(409, `${drug.name}: chưa có giá bán`);
      const av = available(q, drug.id, branch, excludeOrder);
      if (it.qty > av) q.fail(409, `${drug.name}: tồn khả dụng chỉ còn ${av} ${drug.unit}`, { code: 'stock' });
      return { drug, qty: it.qty, ...priceFor(partner, drug, it.qty) };
    });
  }
  const totals = (lines) => { const subtotal = lines.reduce((s, l) => s + Math.round(l.list * l.qty), 0), total = lines.reduce((s, l) => s + l.line, 0); return { subtotal, total, discount: subtotal - total }; };

  function createOrder(q, partner, items, b) {
    // Giới hạn dữ liệu đối tác nhập (ghi chú, tên và số điện thoại người nhận sẽ tới người giao).
    if (b.note != null && String(b.note).length > 500) q.fail(400, 'Ghi chú tối đa 500 ký tự', { field: 'note' });
    if (b.recipient_name != null && String(b.recipient_name).length > 120) q.fail(400, 'Tên người nhận tối đa 120 ký tự', { field: 'recipient_name' });
    if (b.recipient_phone != null && b.recipient_phone !== '' && !PHONE.test(String(b.recipient_phone).trim())) q.fail(400, 'Số điện thoại người nhận không hợp lệ', { field: 'recipient_phone' });
    if (!clinicGate(q).ok) q.fail(409, clinicGate(q).reason, { code: 'wholesale_off' });
    const method = b.payment_method === 'cod' ? 'cod' : 'credit';
    if (b.payment_method && !['credit', 'cod'].includes(b.payment_method)) q.fail(400, 'Hình thức thanh toán: credit | cod');
    const lines = buildLines(q, partner, items), t = totals(lines);
    creditGate(q, partner, { total: t.total, method });
    return db.tx(() => {
      const code = nextCode(db, 'DH', 'ph_b2b_orders');
      const id = db.run(`INSERT INTO ph_b2b_orders(code, partner_id, branch_id, status, payment_method, subtotal, discount, total, cod_amount, note, recipient_name, recipient_phone, address, created_at, created_by)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, code, partner.id, whBranch(q, partner), 'pending', method, t.subtotal, t.discount, t.total, method === 'cod' ? t.total : 0, b.note ?? null,
      b.recipient_name || partner.contact || partner.name, (b.recipient_phone ? String(b.recipient_phone).trim() : null) || partner.phone || null, partner.license_address, nowIso(), q.user.id).id;
      for (const l of lines) db.run('INSERT INTO ph_b2b_order_items(order_id, drug_id, qty, list_price, unit_price, discount_pct, line_total) VALUES (?,?,?,?,?,?,?)', id, l.drug.id, l.qty, l.list, l.unit, l.pct, l.line);
      q.audit('create', 'ph_b2b_order', id, { code, partner_id: partner.id, total: t.total, method });
      return { id, code, total: t.total, status: 'pending' };
    });
  }

  // ================= CỔNG ĐỐI TÁC (vai trò partner, chỉ partner_type buyer) =================
  const me = (q) => {
    if (q.user.partner_type !== 'buyer') q.fail(403, 'Cổng này chỉ dành cho đối tác mua thuốc');
    const p = partnerOf(Number(q.user.partner_id));
    if (!p) q.fail(404, 'Tài khoản chưa gắn hồ sơ đối tác');
    return p;
  };
  const orderView = (o) => {
    const dl = o.delivery_id ? db.get('SELECT code, status, scheduled_at, picked_at, delivered_at, attempts FROM deliveries WHERE id = ? AND partner_id = ?', o.delivery_id, o.partner_id) : null;
    return { id: o.id, code: o.code, status: o.status, payment_method: o.payment_method, subtotal: o.subtotal, discount: o.discount, total: o.total, cod_amount: o.cod_amount, note: o.note,
      created_at: o.created_at, approved_at: o.approved_at, packed_at: o.packed_at, due_date: o.due_date, reject_reason: o.reject_reason, cancel_reason: o.cancel_reason,
      invoice_status: o.invoice_status, invoice_no: o.invoice_no, delivery: dl };
  };
  const itemsOf = (id) => db.all('SELECT i.drug_id, d.name AS drug_name, d.unit, i.qty, i.unit_price, i.discount_pct, i.line_total FROM ph_b2b_order_items i JOIN drugs d ON d.id = i.drug_id WHERE order_id = ?', id);

  r.get('/api/ph/portal/overview', ['partner'], (q) => {
    const p = me(q), cg = clinicGate(q), pg = partnerGate(p, q), l = ledger(p.id);
    return { enabled: cg.ok, reason: cg.ok ? null : cg.reason, partner: { name: p.name, code: p.code, license_no: p.license_no, license_expiry: p.license_expiry, license_valid: !pg,
      license_problem: pg, credit_limit: p.credit_limit || 0, payment_days: p.payment_days || 30 },
    debt: { outstanding: l.outstanding, overdue: l.overdue, open_orders: l.open_orders, available_credit: Math.max(0, (p.credit_limit || 0) - l.outstanding - l.open_orders) },
    blocked: cg.ok ? (pg || (l.overdue > 0 ? 'Có công nợ quá hạn' : null)) : cg.reason,
    cart_count: db.get('SELECT COUNT(*) AS n FROM ph_b2b_cart WHERE partner_id = ?', p.id).n };
  }, F);
  r.get('/api/ph/portal/catalog', ['partner'], (q) => {
    const p = me(q), cg = clinicGate(q), wb = whBranch(q, p), blocked = [...U.blockedControl(q.legal)];
    if (!cg.ok) return { enabled: false, reason: cg.reason, items: [] };
    const like = q.query.search ? `%${String(q.query.search).toLowerCase()}%` : null;
    const rows = db.all(`SELECT d.id, d.code, d.name, d.active_ingredient, d.strength, d.dosage_form, d.unit, d.sale_price, e.storage, e.manufacturer FROM drugs d LEFT JOIN ph_drug_ext e ON e.drug_id = d.id
      WHERE d.active = 1 AND d.sale_price > 0 AND COALESCE(d.registration_no,'') <> '' AND d.control_class NOT IN (${blocked.map(() => '?').join(',')}) AND NOT (COALESCE(e.kind,'drug') = 'supply' AND COALESCE(e.supply_scope,'sale') = 'internal')
      AND (? IS NULL OR lower(d.name) LIKE ? OR lower(d.active_ingredient) LIKE ? OR lower(COALESCE(d.code,'')) LIKE ?) ORDER BY d.name LIMIT 300`, ...blocked, like, like, like, like);
    return { enabled: true, items: rows.map(d => ({ drug_id: d.id, code: d.code, name: d.name, active_ingredient: d.active_ingredient, strength: d.strength, dosage_form: d.dosage_form, unit: d.unit,
      manufacturer: d.manufacturer, cold: isCold(d.storage), price: priceFor(p, d, 1).unit, tiers: tiersOf(p, d.id).map(t => ({ min_qty: t.min_qty, price: Math.round(priceFor(p, d, 1).base * (1 - t.discount_pct / 100)), discount_pct: t.discount_pct })),
      available: available(q, d.id, wb) })) };
  }, F);
  const cartRows = (q, p) => db.all('SELECT c.drug_id, c.qty, d.name, d.unit, d.sale_price, d.id, d.control_class FROM ph_b2b_cart c JOIN drugs d ON d.id = c.drug_id WHERE c.partner_id = ? ORDER BY c.id', p.id)
    .map(c => ({ drug_id: c.drug_id, name: c.name, unit: c.unit, qty: c.qty, available: available(q, c.drug_id, whBranch(q, p)), ...(({ unit: u, line, pct, list }) => ({ unit_price: u, line_total: line, discount_pct: pct, list_price: list }))(priceFor(p, c, c.qty)) }));
  r.get('/api/ph/portal/cart', ['partner'], (q) => { const p = me(q), items = cartRows(q, p); return { items, total: items.reduce((s, i) => s + i.line_total, 0) }; }, F);
  r.put('/api/ph/portal/cart', ['partner'], (q) => {
    const p = me(q), { drug_id, qty } = q.body;
    if (!clinicGate(q).ok) q.fail(409, clinicGate(q).reason);
    if (Number(qty) === 0) db.run('DELETE FROM ph_b2b_cart WHERE partner_id = ? AND drug_id = ?', p.id, Number(drug_id));
    else { buildLines(q, p, [{ drug_id, qty }]); db.run('INSERT INTO ph_b2b_cart(partner_id, drug_id, qty) VALUES (?,?,?) ON CONFLICT(partner_id, drug_id) DO UPDATE SET qty = excluded.qty', p.id, drug_id, qty); }
    const items = cartRows(q, p); return { items, total: items.reduce((s, i) => s + i.line_total, 0) };
  }, F);
  r.post('/api/ph/portal/orders', ['partner'], (q) => {
    const p = me(q), items = Array.isArray(q.body.items) ? q.body.items : db.all('SELECT drug_id, qty FROM ph_b2b_cart WHERE partner_id = ? ORDER BY id', p.id);
    if (!items.length) q.fail(400, 'Giỏ hàng trống');
    const res = createOrder(q, p, items, q.body);
    db.run('DELETE FROM ph_b2b_cart WHERE partner_id = ?', p.id);
    return res;
  }, F);
  r.get('/api/ph/portal/orders', ['partner'], (q) => {
    const p = me(q);
    return db.all('SELECT * FROM ph_b2b_orders WHERE partner_id = ? ORDER BY id DESC LIMIT 200', p.id).map(orderView);
  }, F);
  r.get('/api/ph/portal/orders/:id', ['partner'], (q) => {
    const p = me(q), o = db.get('SELECT * FROM ph_b2b_orders WHERE id = ? AND partner_id = ?', Number(q.params.id), p.id);
    if (!o) q.fail(404, 'Không thấy đơn hàng');
    return { ...orderView(o), items: itemsOf(o.id) };
  }, F);
  r.post('/api/ph/portal/orders/:id/cancel', ['partner'], (q) => {
    if (String(q.body.reason ?? '').length > 500) q.fail(400, 'Lý do hủy tối đa 500 ký tự', { field: 'reason' });
    const p = me(q), o = db.get('SELECT * FROM ph_b2b_orders WHERE id = ? AND partner_id = ?', Number(q.params.id), p.id);
    if (!o) q.fail(404, 'Không thấy đơn hàng');
    if (o.status !== 'pending') q.fail(409, 'Chỉ hủy được đơn đang chờ duyệt');
    db.run("UPDATE ph_b2b_orders SET status = 'cancelled', cancel_reason = ? WHERE id = ?", String(q.body.reason || 'Đối tác hủy'), o.id);
    q.audit('cancel', 'ph_b2b_order', o.id, { by: 'partner' }); return { ok: true };
  }, F);
  r.get('/api/ph/portal/debt', ['partner'], (q) => {
    const p = me(q), l = ledger(p.id);
    return { credit_limit: p.credit_limit || 0, payment_days: p.payment_days || 30, outstanding: l.outstanding, overdue: l.overdue, open_orders: l.open_orders, aging: aging(l.orders),
      orders: l.orders.filter(o => o.unpaid > 0), payments: db.all('SELECT code, amount, method, paid_at, note FROM ph_b2b_payments WHERE partner_id = ? ORDER BY id DESC LIMIT 100', p.id) };
  }, F);
  r.get('/api/ph/portal/invoices', ['partner'], (q) => {
    const p = me(q);
    return db.all("SELECT code, total, packed_at, invoice_status, invoice_no FROM ph_b2b_orders WHERE partner_id = ? AND status IN ('packed','returned') ORDER BY id DESC LIMIT 200", p.id)
      .map(o => ({ ...o, has_file: invoiceOf(p.id, o.code)?.xml ? 1 : 0 }));
  }, F);
  // Tệp hóa đơn điện tử (XML) của đơn: chỉ đối tác của đơn tải được. Đơn của đối tác khác, đơn không có: 404 (không phân biệt được hai trường hợp).
  const invoiceOf = (partnerId, code) => {
    try {
      return db.get(`SELECT i.id, i.symbol, i.number, i.xml FROM ph_b2b_orders o JOIN fin_invoices i ON i.source = 'partner_order' AND i.source_id = o.id AND i.kind = 'original' AND i.state = 'issued'
        WHERE o.partner_id = ? AND o.code = ? ORDER BY i.id DESC LIMIT 1`, partnerId, String(code));
    } catch { return null; }   // chưa có module tài chính
  };
  r.get('/api/ph/portal/invoices/:code/file', ['partner'], (q) => {
    const p = me(q), inv = invoiceOf(p.id, q.params.code);
    if (!inv?.xml) q.fail(404, 'Không thấy tệp hóa đơn');
    q.audit('invoice_download', 'ph_b2b_order', null, { code: String(q.params.code).slice(0, 40), invoice: inv.id });
    return q.file(inv.xml, 'application/xml; charset=utf-8', `HD-${String(inv.symbol).replace(/[^\w-]/g, '')}-${String(inv.number).replace(/[^\w-]/g, '')}.xml`);
  }, F);

  // ================= PHÍA NHÂN VIÊN =================
  const loadOrder = (q) => {
    const o = db.get('SELECT o.*, p.name AS partner_name FROM ph_b2b_orders o JOIN ph_partners p ON p.id = o.partner_id WHERE o.id = ?', Number(q.params.id));
    if (!o) q.fail(404, 'Không thấy đơn hàng');
    inScope(q, o.branch_id);
    return o;
  };
  r.get('/api/ph/b2b/orders', STAFF, (q) => {
    const sc = q.scope.sql('o.branch_id', 'pharmacy'), { status, partner_id } = q.query;
    return db.all(`SELECT o.*, p.name AS partner_name FROM ph_b2b_orders o JOIN ph_partners p ON p.id = o.partner_id WHERE ${sc.sql} AND (? IS NULL OR o.status = ?) AND (? IS NULL OR o.partner_id = ?)
      ORDER BY o.id DESC LIMIT 300`, ...sc.params, status ?? null, status ?? null, partner_id ?? null, partner_id ?? null);
  }, F);
  r.get('/api/ph/b2b/orders/:id', STAFF, (q) => {
    const o = loadOrder(q);
    return { ...o, items: itemsOf(o.id), alloc: db.all('SELECT a.*, d.name AS drug_name FROM ph_b2b_alloc a JOIN drugs d ON d.id = a.drug_id WHERE order_id = ?', o.id),
      delivery: o.delivery_id ? db.get('SELECT id, code, status, cod_amount, requires_cold, seal_code, delivered_at FROM deliveries WHERE id = ?', o.delivery_id) : null };
  }, F);
  r.post('/api/ph/b2b/orders/:id/approve', ['perm:pharmacy.b2b_approve'], (q) => {
    const o = loadOrder(q);
    if (o.status !== 'pending') q.fail(409, 'Đơn không ở trạng thái chờ duyệt');
    const p = partnerOf(o.partner_id);
    if (!clinicGate(q).ok) q.fail(409, clinicGate(q).reason);
    const items = db.all('SELECT drug_id, qty FROM ph_b2b_order_items WHERE order_id = ?', o.id);
    buildLines(q, p, items, o.id);       // tồn, thuốc KSĐB
    creditGate(q, p, { total: o.total, method: o.payment_method, excludeOpen: o.payment_method === 'credit' ? o.total : 0 });
    db.run("UPDATE ph_b2b_orders SET status = 'approved', approved_by = ?, approved_at = ? WHERE id = ?", q.user.id, nowIso(), o.id);
    q.audit('approve', 'ph_b2b_order', o.id, { code: o.code, total: o.total }); return { status: 'approved' };
  }, F);
  r.post('/api/ph/b2b/orders/:id/reject', ['perm:pharmacy.b2b_approve'], (q) => {
    const o = loadOrder(q);
    if (o.status !== 'pending') q.fail(409, 'Đơn không ở trạng thái chờ duyệt');
    if (!String(q.body.reason || '').trim()) q.fail(400, 'Phải có lý do từ chối');
    db.run("UPDATE ph_b2b_orders SET status = 'rejected', reject_reason = ?, approved_by = ?, approved_at = ? WHERE id = ?", q.body.reason, q.user.id, nowIso(), o.id);
    q.audit('reject', 'ph_b2b_order', o.id, { reason: q.body.reason }); return { status: 'rejected' };
  }, F);
  r.post('/api/ph/b2b/orders/:id/cancel', ['pharmacist', 'manager'], (q) => {
    const o = loadOrder(q);
    if (!['pending', 'approved'].includes(o.status)) q.fail(409, 'Đơn đã đóng gói hoặc đã đóng, không hủy được (hàng hoàn xử lý qua màn hình nhận hàng hoàn)');
    if (!String(q.body.reason || '').trim()) q.fail(400, 'Phải có lý do hủy');
    db.run("UPDATE ph_b2b_orders SET status = 'cancelled', cancel_reason = ? WHERE id = ?", q.body.reason, o.id);
    q.audit('cancel', 'ph_b2b_order', o.id, { reason: q.body.reason }); return { status: 'cancelled' };
  }, F);

  // Hóa đơn điện tử: dịch vụ do module tài chính đăng ký. Chưa có dịch vụ hoặc lỗi thì giữ 'chờ xuất hóa đơn' để thử lại.
  async function tryInvoice(q, o) {
    const svc = ctx.services.einvoice;
    if (!svc?.issueExternal) { db.run("UPDATE ph_b2b_orders SET invoice_status = 'pending' WHERE id = ? AND invoice_status IN ('none','pending')", o.id); return 'pending'; }
    const p = partnerOf(o.partner_id);
    try {
      const res = await svc.issueExternal(q, { source: 'partner_order', source_id: o.id,
        buyer: { name: p.name, tax_code: p.tax_code, address: o.address || p.address, email: p.email, phone: p.phone },
        lines: db.all('SELECT d.name, d.unit, i.qty, i.unit_price, i.line_total AS amount, COALESCE(e.vat, 0) AS vat_rate FROM ph_b2b_order_items i JOIN drugs d ON d.id = i.drug_id LEFT JOIN ph_drug_ext e ON e.drug_id = d.id WHERE i.order_id = ?', o.id)
          .map(l => ({ name: l.name, unit: l.unit, qty: l.qty, unit_price: l.unit_price, amount: l.amount, vat_rate: l.vat_rate })) });
      const no = res?.invoice_no ?? res?.number ?? res?.code ?? res?.id ?? null;
      if (no == null) { db.run("UPDATE ph_b2b_orders SET invoice_status = 'pending' WHERE id = ?", o.id); return 'pending'; }
      db.run("UPDATE ph_b2b_orders SET invoice_status = 'issued', invoice_no = ?, invoice_error = NULL WHERE id = ?", String(no), o.id); return 'issued';
    } catch (e) {
      db.run("UPDATE ph_b2b_orders SET invoice_status = 'pending', invoice_error = ? WHERE id = ?", String(e.message || e).slice(0, 200), o.id); return 'pending';
    }
  }
  r.post('/api/ph/b2b/orders/:id/invoice', ['accountant', 'manager', 'pharmacist'], async (q) => {
    const o = loadOrder(q);
    if (o.status !== 'packed') q.fail(409, 'Chỉ xuất hóa đơn cho đơn đã đóng gói');
    if (o.invoice_status === 'issued') q.fail(409, 'Đơn đã có hóa đơn ' + o.invoice_no);
    const st = await tryInvoice(q, o);
    q.audit('invoice', 'ph_b2b_order', o.id, { status: st });
    return { invoice_status: st, invoice_no: db.get('SELECT invoice_no FROM ph_b2b_orders WHERE id = ?', o.id).invoice_no };
  }, F);

  // Đóng gói: xuất kho theo lô, lô gần hết hạn xuất trước (FEFO); lô khóa/hết hạn bị bỏ qua. Tạo dòng deliveries.
  r.post('/api/ph/b2b/orders/:id/pack', PK, async (q) => {
    const o = loadOrder(q);
    if (o.status !== 'approved') q.fail(409, 'Chỉ đóng gói đơn đã duyệt');
    const p = partnerOf(o.partner_id), bad = partnerGate(p, q);
    if (bad) q.fail(409, bad, { code: 'partner_license' });
    branchOf(q, o.branch_id);
    if (!clinicGate(q).ok) q.fail(409, clinicGate(q).reason, { code: 'wholesale_off' });
    const wh = db.get("SELECT * FROM ph_warehouses WHERE branch_id = ? AND type = 'wholesale'", o.branch_id);
    if (!wh) q.fail(409, 'Đơn đối tác chỉ xuất từ kho bán buôn; kho của đơn không phải kho bán buôn', { code: 'not_wholesale' });
    const wp = whProblem(wh, q);
    if (wp) q.fail(409, wp, { code: 'wholesale_off' });
    const items = db.all('SELECT i.*, d.name AS drug_name, d.unit, d.control_class, e.storage FROM ph_b2b_order_items i JOIN drugs d ON d.id = i.drug_id LEFT JOIN ph_drug_ext e ON e.drug_id = i.drug_id WHERE order_id = ?', o.id);
    const blocked = U.blockedControl(q.legal);
    if (items.some(i => blocked.has(i.control_class))) q.fail(409, 'Đơn có thuốc kiểm soát đặc biệt, không đóng gói', { code: 'controlled' });
    const t = today(), me_ = minExpiry(q), plan = [];
    for (const i of items) {
      let need = i.qty;
      for (const b of db.all(`SELECT * FROM ph_batches WHERE drug_id = ? AND branch_id = ? AND status = 'ok' AND expiry_date >= ? AND qty_on_hand > 0 ORDER BY expiry_date, id`, i.drug_id, o.branch_id, me_)) {
        if (need <= 0) break;
        const take = Math.min(need, b.qty_on_hand); plan.push({ item: i, batch: b, qty: take }); need = r3(need - take);
      }
      if (need > 0) q.fail(409, `${i.drug_name}: không đủ tồn bán được (lô còn hạn, không khóa) để đóng gói, thiếu ${need}`);
    }
    const seal = sealCode(), cold = items.some(i => isCold(i.storage)) ? 1 : 0;
    const out = db.tx(() => {
      for (const x of plan) {
        move(db, q.fail, { batch_id: x.batch.id, delta: -x.qty, type: 'b2b_out', doc_type: 'b2b_order', doc_id: o.id, user_id: q.user.id, note: `đơn đối tác ${o.code}` });
        db.run('INSERT INTO ph_b2b_alloc(order_id, order_item_id, drug_id, batch_id, batch_no, expiry_date, qty) VALUES (?,?,?,?,?,?,?)', o.id, x.item.id, x.item.drug_id, x.batch.id, x.batch.batch_no, x.batch.expiry_date, x.qty);
      }
      const due = addDays(t, p.payment_days || 30);
      const did = db.run(`INSERT INTO deliveries(code, branch_id, source_type, source_id, partner_id, recipient_name, recipient_phone, address, note, cod_amount, status, requires_cold, seal_code, created_by, updated_at)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, 'GHD-' + o.code, o.branch_id, 'partner_order', o.id, p.id, o.recipient_name, o.recipient_phone, p.license_address, `Đơn đối tác ${o.code}`,
      o.payment_method === 'cod' ? o.total : 0, 'packed', cold, seal, q.user.id, nowIso()).id;
      db.run(`UPDATE ph_b2b_orders SET status = 'packed', packed_by = ?, packed_at = ?, seal_code = ?, delivery_id = ?, due_date = ?, invoice_status = 'pending', address = ?,
        buyer_facility_type = ?, buyer_license_no = ?, buyer_license_expiry = ?, buyer_license_address = ?, buyer_license_copy = ?,
        seller_warehouse_id = ?, seller_license_no = ?, seller_license_expiry = ?, seller_gdp_no = ? WHERE id = ?`, q.user.id, nowIso(), seal, did, due, p.license_address,
      p.facility_type, p.license_no, p.license_expiry, p.license_address, p.license_copy_ref, wh.id, wh.license_no, wh.license_expiry, wh.gdp_no ?? null, o.id);
      q.audit('pack', 'ph_b2b_order', o.id, { code: o.code, seal, delivery_id: did, lots: plan.map(x => `${x.batch.batch_no}:${x.qty}`) });
      return { delivery_id: did, seal_code: seal, due_date: due, lots: plan.map(x => ({ drug: x.item.drug_name, batch_no: x.batch.batch_no, expiry_date: x.batch.expiry_date, qty: x.qty })) };
    });
    const inv = await tryInvoice(q, { ...o, id: o.id });
    return { ...out, status: 'packed', invoice_status: inv };
  }, F);

  // Phiếu xuất kho ghi theo lô (số lô, hạn dùng, số lượng) để truy vết thu hồi; kèm bản chụp giấy phép bên mua/bên bán tại thời điểm bán.
  const deliveryNote = (o) => {
    if (o.status !== 'packed' && o.status !== 'returned') return null;
    return { order_code: o.code, packed_at: o.packed_at, seal_code: o.seal_code,
      buyer: { name: o.partner_name, facility_type: o.buyer_facility_type, license_no: o.buyer_license_no, license_expiry: o.buyer_license_expiry, license_address: o.buyer_license_address, license_copy: o.buyer_license_copy },
      seller: { warehouse_id: o.seller_warehouse_id, license_no: o.seller_license_no, license_expiry: o.seller_license_expiry, gdp_no: o.seller_gdp_no }, deliver_to: o.address,
      lines: db.all(`SELECT d.name AS drug_name, d.registration_no, d.unit, a.batch_no, a.expiry_date, a.qty, i.unit_price, ROUND(a.qty * i.unit_price) AS amount FROM ph_b2b_alloc a
        JOIN ph_b2b_order_items i ON i.id = a.order_item_id JOIN drugs d ON d.id = a.drug_id WHERE a.order_id = ? ORDER BY d.name, a.expiry_date`, o.id) };
  };
  r.get('/api/ph/b2b/orders/:id/delivery-note', STAFF, (q) => { const o = loadOrder(q), n = deliveryNote(o); if (!n) q.fail(409, 'Đơn chưa xuất kho'); q.audit('read', 'ph_b2b_delivery_note', o.id); return n; }, F);
  r.get('/api/ph/portal/orders/:id/delivery-note', ['partner'], (q) => {
    const p = me(q), o = db.get('SELECT o.*, p.name AS partner_name FROM ph_b2b_orders o JOIN ph_partners p ON p.id = o.partner_id WHERE o.id = ? AND o.partner_id = ?', Number(q.params.id), p.id);
    if (!o) q.fail(404, 'Không thấy đơn hàng');
    const n = deliveryNote(o); if (!n) q.fail(409, 'Đơn chưa xuất kho'); return n;
  }, F);

  // ---------- Thanh toán và công nợ (phía nhân viên)
  r.post('/api/ph/b2b/payments', ['accountant', 'manager'], (q) => {
    const b = q.body, p = partnerOf(b.partner_id);
    if (!p) q.fail(404, 'Không thấy đối tác');
    if (!(Number.isInteger(b.amount) && b.amount > 0)) q.fail(400, 'Số tiền phải là số nguyên dương');
    const l = ledger(p.id);
    if (b.amount > l.outstanding) q.fail(400, `Số tiền vượt công nợ hiện tại (${l.outstanding})`);
    return db.tx(() => {
      const code = nextCode(db, 'TT', 'ph_b2b_payments');
      const id = db.run('INSERT INTO ph_b2b_payments(code, partner_id, amount, method, paid_at, note, created_by) VALUES (?,?,?,?,?,?,?)', code, p.id, b.amount, b.method ?? null, nowIso(), b.note ?? null, q.user.id).id;
      q.audit('payment', 'ph_b2b_payment', id, { code, partner_id: p.id, amount: b.amount });
      const n = ledger(p.id); return { id, code, outstanding: n.outstanding, overdue: n.overdue };
    });
  }, F);
  r.get('/api/ph/b2b/partners/:id/debt', ['accountant', 'manager'], (q) => {
    const p = partnerOf(Number(q.params.id));
    if (!p) q.fail(404, 'Không thấy đối tác');
    const l = ledger(p.id);
    return { partner: { id: p.id, name: p.name, credit_limit: p.credit_limit || 0, payment_days: p.payment_days || 30 }, outstanding: l.outstanding, overdue: l.overdue, open_orders: l.open_orders,
      aging: aging(l.orders), orders: l.orders, payments: db.all('SELECT * FROM ph_b2b_payments WHERE partner_id = ? ORDER BY id DESC LIMIT 200', p.id) };
  }, F);
  r.get('/api/ph/b2b/aging', ['accountant', 'manager'], (q) => {
    const rows = db.all("SELECT * FROM ph_partners WHERE types LIKE '%buyer%' ORDER BY name").map(p => { const l = ledger(p.id); return { partner_id: p.id, name: p.name, credit_limit: p.credit_limit || 0,
      outstanding: l.outstanding, overdue: l.overdue, aging: aging(l.orders) }; });
    const total = { outstanding: rows.reduce((s, x) => s + x.outstanding, 0), overdue: rows.reduce((s, x) => s + x.overdue, 0) };
    if (q.query.format === 'pdf') {   // PDF công nợ đối tác theo tuổi nợ (cùng quyền với JSON)
      const m = (key, label) => ({ key, label, type: 'money', width: 2 }), flat = rows.map(x => ({ ...x, ...x.aging }));
      const sum = (k) => flat.reduce((s, x) => s + (x[k] || 0), 0);
      return reportPdf.respond(q, db, ctx, { title: 'Công nợ đối tác mua thuốc theo tuổi nợ', filters: [['Tính đến ngày', today()]],
        sections: [{ columns: [{ key: 'name', label: 'Đối tác', width: 4 }, m('credit_limit', 'Hạn mức'), m('outstanding', 'Còn nợ'), m('overdue', 'Quá hạn'), m('current', 'Chưa đến hạn'), m('d1_30', 'Quá 1-30 ngày'), m('d31_60', 'Quá 31-60 ngày'), m('d61_plus', 'Quá trên 60 ngày')],
          rows: flat, total: { name: 'Tổng', outstanding: total.outstanding, overdue: total.overdue, current: sum('current'), d1_30: sum('d1_30'), d31_60: sum('d31_60'), d61_plus: sum('d61_plus') } }] },
      `cong-no-doi-tac-${today()}.pdf`, ['export', 'ph_b2b_aging', today(), { format: 'pdf', rows: rows.length }]);
    }
    return { partners: rows, total };
  }, F);
  r.get('/api/ph/b2b/pending-invoices', ['accountant', 'manager', 'pharmacist'], (q) => {
    const sc = q.scope.sql('branch_id', 'pharmacy');
    return db.all(`SELECT id, code, partner_id, total, packed_at, invoice_error FROM ph_b2b_orders WHERE status = 'packed' AND invoice_status = 'pending' AND ${sc.sql} ORDER BY id`, ...sc.params);
  }, F);

  // Doanh thu đơn đối tác theo kỳ (báo cáo KT-28)
  r.get('/api/ph/reports/b2b', ['manager', 'accountant'], (q) => {
    const { from, to } = q.query;
    if (!U.isDate(from) || !U.isDate(to)) q.fail(400, 'Cần from, to (YYYY-MM-DD)');
    const sc = q.scope.sql('o.branch_id', 'reports');
    const rows = db.all(`SELECT o.partner_id, p.name, COUNT(*) AS orders, SUM(o.total) AS revenue, SUM(o.discount) AS discount FROM ph_b2b_orders o JOIN ph_partners p ON p.id = o.partner_id
      WHERE o.status = 'packed' AND substr(o.packed_at,1,10) >= ? AND substr(o.packed_at,1,10) <= ? AND ${sc.sql} GROUP BY o.partner_id ORDER BY revenue DESC`, from, to, ...sc.params);
    const total = rows.reduce((s, x) => s + x.revenue, 0);
    if (q.query.format === 'pdf') {
      return reportPdf.respond(q, db, ctx, { title: 'Doanh thu bán buôn theo đối tác', filters: [['Từ ngày', from], ['Đến ngày', to]],
        sections: [{ columns: [{ key: 'name', label: 'Đối tác', width: 4 }, { key: 'orders', label: 'Số đơn', type: 'num', width: 1.5 }, { key: 'revenue', label: 'Doanh thu', type: 'money', width: 2.5 }, { key: 'discount', label: 'Chiết khấu', type: 'money', width: 2.5 }],
          rows, total: { name: 'Tổng', orders: rows.reduce((s, x) => s + x.orders, 0), revenue: total, discount: rows.reduce((s, x) => s + (x.discount || 0), 0) } }] },
      `doanh-thu-ban-buon-${from}-${to}.pdf`, ['export', 'ph_report_b2b', `${from}..${to}`, { format: 'pdf', rows: rows.length }]);
    }
    return { rows, total };
  }, F);

  // Dịch vụ cho module khác: đơn đối tác chưa/đã đóng gói theo id giao hàng
  ctx.services.b2b = { orderOfDelivery: (deliveryId) => db.get('SELECT id, code, status FROM ph_b2b_orders WHERE delivery_id = ?', deliveryId) };
  U.sharedFor(db).b2bLedger = ledger;
}

module.exports = { routes, PAY_DAYS };
