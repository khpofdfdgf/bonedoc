// Danh mục thuốc (bảng chung `drugs`, pharmacy quản lý) + nạp mẫu khi bảng trống.
const U = require('./util');
const { CONTROLLED, today, nowIso, isDate, has, r3, checkQty } = U;
const { move } = require('./stock');

// [tên, hoạt chất, hàm lượng, dạng bào chế, đường dùng, đơn vị, nhóm kiểm soát, kê đơn, giá bán]
// Số đăng ký là SỐ MẪU (MAU-...), phải thay bằng số đăng ký lưu hành thực tế trước khi dùng.
const SEED = [
  ['Paracetamol 500mg', 'paracetamol', '500mg', 'Viên nén', 'uống', 'viên', 'normal', 0, 1000],
  ['Ibuprofen 400mg', 'ibuprofen', '400mg', 'Viên nén bao phim', 'uống', 'viên', 'normal', 1, 1500],
  ['Diclofenac 50mg', 'diclofenac', '50mg', 'Viên nén bao phim', 'uống', 'viên', 'normal', 1, 1200],
  ['Meloxicam 7,5mg', 'meloxicam', '7,5mg', 'Viên nén', 'uống', 'viên', 'normal', 1, 1800],
  ['Amoxicillin 500mg', 'amoxicillin', '500mg', 'Viên nang', 'uống', 'viên', 'antibiotic', 1, 1500],
  ['Amoxicillin/Acid clavulanic 625mg', 'amoxicillin + acid clavulanic', '500mg/125mg', 'Viên nén bao phim', 'uống', 'viên', 'antibiotic', 1, 9000],
  ['Cefuroxim 500mg', 'cefuroxim', '500mg', 'Viên nén bao phim', 'uống', 'viên', 'antibiotic', 1, 8500],
  ['Cefixim 200mg', 'cefixim', '200mg', 'Viên nang', 'uống', 'viên', 'antibiotic', 1, 7000],
  ['Azithromycin 500mg', 'azithromycin', '500mg', 'Viên nén bao phim', 'uống', 'viên', 'antibiotic', 1, 15000],
  ['Ciprofloxacin 500mg', 'ciprofloxacin', '500mg', 'Viên nén bao phim', 'uống', 'viên', 'antibiotic', 1, 3000],
  ['Metronidazol 250mg', 'metronidazol', '250mg', 'Viên nén', 'uống', 'viên', 'antibiotic', 1, 700],
  ['Cotrimoxazol 480mg', 'sulfamethoxazol + trimethoprim', '400mg/80mg', 'Viên nén', 'uống', 'viên', 'antibiotic', 1, 600],
  ['Doxycyclin 100mg', 'doxycyclin', '100mg', 'Viên nang', 'uống', 'viên', 'antibiotic', 1, 1200],
  ['Cetirizin 10mg', 'cetirizin', '10mg', 'Viên nén', 'uống', 'viên', 'normal', 0, 1000],
  ['Loratadin 10mg', 'loratadin', '10mg', 'Viên nén', 'uống', 'viên', 'normal', 0, 1000],
  ['Fexofenadin 120mg', 'fexofenadin', '120mg', 'Viên nén bao phim', 'uống', 'viên', 'normal', 0, 3500],
  ['Salbutamol 2mg', 'salbutamol', '2mg', 'Viên nén', 'uống', 'viên', 'normal', 1, 400],
  ['Bromhexin 8mg', 'bromhexin', '8mg', 'Viên nén', 'uống', 'viên', 'normal', 0, 500],
  ['Acetylcystein 200mg', 'acetylcystein', '200mg', 'Thuốc bột/cốm', 'uống', 'gói', 'normal', 0, 2500],
  ['Dextromethorphan 15mg', 'dextromethorphan', '15mg', 'Viên nén', 'uống', 'viên', 'normal', 0, 600],
  ['Omeprazol 20mg', 'omeprazol', '20mg', 'Viên nang', 'uống', 'viên', 'normal', 1, 1500],
  ['Esomeprazol 40mg', 'esomeprazol', '40mg', 'Viên nén bao tan trong ruột', 'uống', 'viên', 'normal', 1, 9000],
  ['Domperidon 10mg', 'domperidon', '10mg', 'Viên nén', 'uống', 'viên', 'normal', 1, 700],
  ['Diosmectit 3g', 'diosmectit', '3g', 'Thuốc bột', 'uống', 'gói', 'normal', 0, 3500],
  ['Oresol', 'glucose + natri clorid + kali clorid + natri citrat', '27,9g', 'Thuốc bột', 'uống', 'gói', 'normal', 0, 3000],
  ['Loperamid 2mg', 'loperamid', '2mg', 'Viên nang', 'uống', 'viên', 'normal', 0, 600],
  ['Metformin 500mg', 'metformin', '500mg', 'Viên nén bao phim', 'uống', 'viên', 'normal', 1, 700],
  ['Gliclazid 80mg', 'gliclazid', '80mg', 'Viên nén', 'uống', 'viên', 'normal', 1, 1500],
  ['Amlodipin 5mg', 'amlodipin', '5mg', 'Viên nén', 'uống', 'viên', 'normal', 1, 600],
  ['Losartan 50mg', 'losartan', '50mg', 'Viên nén bao phim', 'uống', 'viên', 'normal', 1, 1200],
  ['Atorvastatin 20mg', 'atorvastatin', '20mg', 'Viên nén bao phim', 'uống', 'viên', 'normal', 1, 2500],
  ['Aspirin 81mg', 'acid acetylsalicylic', '81mg', 'Viên nén bao tan trong ruột', 'uống', 'viên', 'normal', 0, 500],
  ['Prednisolon 5mg', 'prednisolon', '5mg', 'Viên nén', 'uống', 'viên', 'normal', 1, 300],
  ['Methylprednisolon 16mg', 'methylprednisolon', '16mg', 'Viên nén', 'uống', 'viên', 'normal', 1, 2500],
  ['Vitamin C 500mg', 'acid ascorbic', '500mg', 'Viên nén', 'uống', 'viên', 'normal', 0, 500],
  ['Vitamin B1-B6-B12', 'thiamin + pyridoxin + cyanocobalamin', '125mg/125mg/125mcg', 'Viên nén bao phim', 'uống', 'viên', 'normal', 0, 800],
  ['Calci + Vitamin D3', 'calci carbonat + cholecalciferol', '500mg/200IU', 'Viên nén', 'uống', 'viên', 'normal', 0, 1500],
  ['Sắt fumarat + Acid folic', 'sắt fumarat + acid folic', '162mg/0,75mg', 'Viên nang', 'uống', 'viên', 'normal', 0, 1800],
  ['Diazepam 5mg', 'diazepam', '5mg', 'Viên nén', 'uống', 'viên', 'psychotropic', 1, 1000],
  ['Alprazolam 0,5mg', 'alprazolam', '0,5mg', 'Viên nén', 'uống', 'viên', 'psychotropic', 1, 2500],
  ['Pseudoephedrin 60mg', 'pseudoephedrin', '60mg', 'Viên nén', 'uống', 'viên', 'precursor', 1, 1500],
  ['Morphin sulfat 10mg/ml', 'morphin sulfat', '10mg/ml', 'Dung dịch tiêm', 'tiêm', 'ống', 'narcotic', 1, 12000],
  ['Natri clorid 0,9% 500ml', 'natri clorid', '0,9%', 'Dung dịch truyền', 'tiêm truyền', 'chai', 'normal', 1, 12000],
];

function seed(db) {
  if (db.get('SELECT 1 AS x FROM drugs LIMIT 1')) return 0;
  let n = 0;
  for (const d of SEED) {
    n++;
    db.run(`INSERT INTO drugs(code, name, active_ingredient, strength, dosage_form, route, unit, registration_no, control_class, rx_required, sale_price)
            VALUES (?,?,?,?,?,?,?,?,?,?,?)`, 'T' + String(n).padStart(4, '0'), d[0], d[1], d[2], d[3], d[4], d[5],
      'MAU-VD-' + String(10000 + n), d[6], d[7], d[8]);
  }
  return n;
}

const EXT = ['kind', 'supply_scope', 'manufacturer', 'country', 'barcode', 'storage', 'group_name', 'default_supplier_id', 'vat', 'requires_expiry'];
// Cột bảng drugs sửa trực tiếp được. sale_price đi qua lịch sử giá (KT-04), không sửa thẳng.
const FIELDS = ['code', 'name', 'active_ingredient', 'strength', 'dosage_form', 'route', 'unit', 'registration_no', 'control_class',
  'rx_required', 'bhyt_covered', 'bhyt_code', 'active'];
const SELECT = `SELECT d.*, COALESCE(e.kind,'drug') AS kind, COALESCE(e.supply_scope,'sale') AS supply_scope, e.manufacturer, e.country, e.barcode, e.storage,
  e.group_name, e.default_supplier_id, COALESCE(e.vat,0) AS vat, COALESCE(e.requires_expiry,1) AS requires_expiry
  FROM drugs d LEFT JOIN ph_drug_ext e ON e.drug_id = d.id`;
const IMPORT_COLS = ['code', 'name', 'active_ingredient', 'strength', 'dosage_form', 'route', 'unit', 'registration_no', 'control_class', 'rx_required',
  'sale_price', 'manufacturer', 'country', 'barcode', 'storage', 'group_name', 'kind', 'supply_scope'];

// Áp các mức giá có ngày hiệu lực đã đến hạn vào drugs.sale_price. Gọi ngoài transaction.
function applyDuePrices(db) {
  for (const p of db.all('SELECT * FROM ph_price_history WHERE applied = 0 AND effective_from <= ? ORDER BY effective_from, id', today())) {
    db.run('UPDATE drugs SET sale_price = ? WHERE id = ?', p.new_price, p.drug_id);
    db.run('UPDATE ph_price_history SET applied = 1 WHERE id = ?', p.id);
  }
}
// Giá vốn bình quân gia quyền theo tồn hiện có (mọi chi nhánh); chưa có tồn thì lấy giá nhập gần nhất.
function avgCost(db, drugId) {
  const x = db.get('SELECT SUM(qty_on_hand * unit_cost) AS v, SUM(qty_on_hand) AS q FROM ph_batches WHERE drug_id = ? AND qty_on_hand > 0', drugId);
  if (x.q > 0) return x.v / x.q;
  return db.get('SELECT unit_cost FROM ph_receipt_items WHERE drug_id = ? ORDER BY id DESC LIMIT 1', drugId)?.unit_cost ?? null;
}

// KT-02: trừ kho theo định mức vật tư của dịch vụ đã hoàn thành (idempotent theo visit_services.id).
function syncNorms(db, fail, userId) {
  const rows = db.all(`SELECT vs.id, vs.service_id, vs.quantity, v.branch_id FROM visit_services vs JOIN visits v ON v.id = vs.visit_id
    WHERE vs.status = 'done' AND vs.id NOT IN (SELECT visit_service_id FROM ph_norm_consumed)
    AND EXISTS (SELECT 1 FROM ph_service_norms n WHERE n.service_id = vs.service_id) ORDER BY vs.id LIMIT 200`);
  let done = 0;
  for (const vs of rows) {
    try {
      db.tx(() => {
        const shortage = [];
        for (const norm of db.all('SELECT n.*, d.name FROM ph_service_norms n JOIN drugs d ON d.id = n.drug_id WHERE n.service_id = ?', vs.service_id)) {
          let need = r3(norm.qty * (vs.quantity || 1));
          for (const b of db.all(`SELECT * FROM ph_batches WHERE drug_id = ? AND branch_id = ? AND status = 'ok' AND expiry_date >= ? AND qty_on_hand > 0 ORDER BY expiry_date, id`,
            norm.drug_id, vs.branch_id || 1, today())) {
            if (need <= 0) break;
            const take = Math.min(need, b.qty_on_hand);
            move(db, fail, { batch_id: b.id, delta: -take, type: 'consume', doc_type: 'visit_service', doc_id: vs.id, user_id: userId, note: 'Định mức vật tư theo dịch vụ' });
            need = r3(need - take);
          }
          if (need > 0) shortage.push(`${norm.name} thiếu ${need}`);
        }
        db.run('INSERT INTO ph_norm_consumed(visit_service_id, at, branch_id, shortage) VALUES (?,?,?,?)', vs.id, nowIso(), vs.branch_id ?? null, shortage.join('; ') || null);
        done++;
      });
    } catch { /* ví dụ kho đang kiểm kê: thử lại lần sau */ }
  }
  return done;
}

function routes(r, ctx) {
  const { db } = ctx;
  const WR = ['pharmacist', 'manager'];
  const norm = (s) => String(s ?? '').trim().toLowerCase();
  const dup = (b, selfId) => db.all(`SELECT d.id, d.name, d.strength, d.dosage_form, e.manufacturer FROM drugs d LEFT JOIN ph_drug_ext e ON e.drug_id = d.id WHERE lower(trim(d.name)) = ?`, norm(b.name))
    .some(d => d.id !== selfId && norm(d.strength) === norm(b.strength) && norm(d.dosage_form) === norm(b.dosage_form) && norm(d.manufacturer) === norm(b.manufacturer));
  const used = (id) => !!(db.get('SELECT 1 AS x FROM prescription_items WHERE drug_id = ?', id) || db.get('SELECT 1 AS x FROM ph_stock_ledger WHERE drug_id = ?', id)
    || db.get('SELECT 1 AS x FROM ph_batches WHERE drug_id = ?', id) || db.get('SELECT 1 AS x FROM ph_po_items WHERE drug_id = ?', id));
  const stockUsed = (id) => !!(db.get('SELECT 1 AS x FROM ph_batches WHERE drug_id = ?', id) || db.get('SELECT 1 AS x FROM ph_stock_ledger WHERE drug_id = ?', id));
  U.sharedFor(db).syncNorms = (q) => syncNorms(db, q.fail, q.user.id);
  U.sharedFor(db).applyDuePrices = () => applyDuePrices(db);

  // Kiểm tra và chuẩn hóa phần mở rộng (KT-01/02). cur = bản ghi hiện có khi sửa.
  function extOf(q, b, cur) {
    const e = {};
    for (const k of EXT) e[k] = b[k] !== undefined ? b[k] : (cur ? cur[k] : null);
    e.kind = e.kind || 'drug'; e.supply_scope = e.supply_scope || 'sale';
    if (!['drug', 'supply'].includes(e.kind)) q.fail(400, 'Loại phải là drug hoặc supply', { field: 'kind' });
    if (!['sale', 'internal'].includes(e.supply_scope)) q.fail(400, 'Phạm vi vật tư phải là sale (bán) hoặc internal (nội bộ)', { field: 'supply_scope' });
    if (e.kind === 'drug') e.supply_scope = 'sale';
    e.vat = Number(e.vat ?? 0);
    if (!(e.vat >= 0 && e.vat < 1)) q.fail(400, 'VAT là tỉ lệ 0..1', { field: 'vat' });
    e.requires_expiry = e.requires_expiry === 0 || e.requires_expiry === false || e.requires_expiry === '0' ? 0 : 1;
    if (e.kind === 'drug') e.requires_expiry = 1;
    for (const k of ['manufacturer', 'country', 'barcode', 'storage', 'group_name']) e[k] = e[k] === undefined || e[k] === null || String(e[k]).trim() === '' ? null : String(e[k]).trim();
    if (e.default_supplier_id !== null && e.default_supplier_id !== undefined && e.default_supplier_id !== '') {
      e.default_supplier_id = Number(e.default_supplier_id);
      if (!db.get('SELECT 1 AS x FROM ph_suppliers WHERE id = ?', e.default_supplier_id)) q.fail(400, 'Nhà cung cấp mặc định không tồn tại', { field: 'default_supplier_id' });
    } else e.default_supplier_id = null;
    return e;
  }
  const saveExt = (id, e) => db.run(`INSERT INTO ph_drug_ext(drug_id, kind, supply_scope, manufacturer, country, barcode, storage, group_name, default_supplier_id, vat, requires_expiry)
    VALUES (?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(drug_id) DO UPDATE SET kind = excluded.kind, supply_scope = excluded.supply_scope, manufacturer = excluded.manufacturer,
    country = excluded.country, barcode = excluded.barcode, storage = excluded.storage, group_name = excluded.group_name, default_supplier_id = excluded.default_supplier_id,
    vat = excluded.vat, requires_expiry = excluded.requires_expiry`, id, e.kind, e.supply_scope, e.manufacturer, e.country, e.barcode, e.storage, e.group_name, e.default_supplier_id, e.vat, e.requires_expiry);
  const barcodeTaken = (bc, selfId) => bc && (db.get('SELECT 1 AS x FROM ph_drug_ext WHERE barcode = ? AND drug_id <> ?', bc, selfId ?? 0) || db.get('SELECT 1 AS x FROM ph_drug_units WHERE barcode = ? AND drug_id <> ?', bc, selfId ?? 0));

  // Giá bán: có ngày hiệu lực; giá thấp hơn giá vốn bình quân cần quản lý + xác nhận (KT-04).
  function setPrice(q, d, price, o = {}) {
    price = Math.round(Number(price));
    if (!(price >= 0)) q.fail(400, 'Giá bán không hợp lệ', { field: 'sale_price' });
    const t = today(), eff = o.effective_from || t;
    if (!isDate(eff)) q.fail(400, 'Ngày hiệu lực sai định dạng (YYYY-MM-DD)', { field: 'effective_from' });
    if (eff < t) q.fail(400, 'Ngày hiệu lực không được ở quá khứ (không đổi giá hồi tố)', { field: 'effective_from' });
    const cost = avgCost(db, d.id), below = cost !== null && price < cost;
    if (below) {
      const info = { below_cost: true, avg_cost: Math.round(cost) };
      if (!has(q, 'manager')) q.fail(403, `Giá bán ${price} thấp hơn giá vốn bình quân ${Math.round(cost)}: cần quản lý đặt giá`, info);
      if (!o.confirm) q.fail(409, `Cảnh báo: giá bán ${price} thấp hơn giá vốn bình quân ${Math.round(cost)}. Gửi confirm_below_cost để xác nhận`, info);
    }
    const pending = db.get('SELECT new_price FROM ph_price_history WHERE drug_id = ? AND applied = 0 ORDER BY effective_from DESC, id DESC LIMIT 1', d.id);
    const old = eff <= t ? d.sale_price : (pending?.new_price ?? d.sale_price), applied = eff <= t ? 1 : 0;
    const id = db.run('INSERT INTO ph_price_history(drug_id, old_price, new_price, effective_from, applied, reason, below_cost, changed_by) VALUES (?,?,?,?,?,?,?,?)',
      d.id, old, price, eff, applied, o.reason ?? null, below ? 1 : 0, q.user.id).id;
    if (applied) db.run('UPDATE drugs SET sale_price = ? WHERE id = ?', price, d.id);
    q.audit('price', 'drug', d.id, { old, new: price, effective_from: eff, below_cost: below });
    return { id, applied: !!applied, effective_from: eff, old_price: old, new_price: price, below_cost: below };
  }

  // Tạo một thuốc/vật tư (dùng cho POST và nhập hàng loạt). Kiểm tra trước khi ghi nên lỗi không để lại dữ liệu dở dang.
  function createDrug(q, b) {
    const name = String(b.name ?? '').trim(), unit = String(b.unit ?? '').trim();
    if (!name || !unit) q.fail(400, 'Thiếu tên hoặc đơn vị', { field: name ? 'unit' : 'name' });
    const e = extOf(q, b, null);
    if (e.kind === 'drug' && !String(b.active_ingredient ?? '').trim()) q.fail(400, 'Thiếu hoạt chất', { field: 'active_ingredient' });
    const ai = String(b.active_ingredient ?? '').trim() || name;
    const cc = e.kind === 'supply' ? 'normal' : (b.control_class || 'normal');
    if (cc !== 'normal' && cc !== 'antibiotic' && !CONTROLLED.includes(cc)) q.fail(400, 'Nhóm kiểm soát không hợp lệ', { field: 'control_class' });
    if (dup({ ...b, name, manufacturer: e.manufacturer }, null)) q.fail(409, 'Trùng bộ tên + hàm lượng + dạng bào chế + nhà sản xuất');
    if (barcodeTaken(e.barcode)) q.fail(409, 'Mã vạch đã dùng cho thuốc khác', { field: 'barcode' });
    let code = String(b.code ?? '').trim();
    if (code) { if (db.get('SELECT 1 AS x FROM drugs WHERE code = ?', code)) q.fail(409, 'Trùng mã thuốc', { field: 'code' }); }
    else {
      let n = db.get('SELECT COALESCE(MAX(id),0)+1 AS n FROM drugs').n;
      do { code = (e.kind === 'supply' ? 'VT' : 'T') + String(n++).padStart(4, '0'); } while (db.get('SELECT 1 AS x FROM drugs WHERE code = ?', code));
    }
    const rxDefault = e.kind === 'supply' ? 0 : 1;
    const rx = b.rx_required === undefined || b.rx_required === null || b.rx_required === '' ? rxDefault : (b.rx_required === 0 || b.rx_required === false || b.rx_required === '0' ? 0 : 1);
    return db.tx(() => {
      const { id } = db.run(`INSERT INTO drugs(code, name, active_ingredient, strength, dosage_form, route, unit, registration_no, control_class, rx_required, bhyt_covered, bhyt_code, sale_price)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`, code, name, ai, b.strength ?? null, b.dosage_form ?? null, b.route ?? null, unit,
        b.registration_no ?? null, cc, rx, b.bhyt_covered ? 1 : 0, b.bhyt_code ?? null, Math.max(0, Math.round(Number(b.sale_price) || 0)));
      saveExt(id, e);
      q.audit('create', 'drug', id, { code, control_class: cc, kind: e.kind });
      return { id, code };
    });
  }

  r.get('/api/ph/drugs', ['pharmacist', 'manager', 'doctor'], (q) => {
    applyDuePrices(db);
    const { search, control_class, active, kind, context } = q.query;
    const like = search ? `%${String(search).toLowerCase().replace(/[%_\\]/g, m => '\\' + m)}%` : null;
    // Bác sĩ (màn kê đơn) và ngữ cảnh bán không thấy vật tư dùng nội bộ.
    const saleOnly = context === 'sale' || context === 'rx' || !has(q, 'pharmacist', 'manager');
    return db.all(`${SELECT} WHERE (? IS NULL OR lower(d.name) LIKE ? ESCAPE '\\' OR lower(d.active_ingredient) LIKE ? ESCAPE '\\' OR lower(d.code) LIKE ? ESCAPE '\\'
        OR e.barcode = ? OR EXISTS (SELECT 1 FROM ph_drug_units u WHERE u.drug_id = d.id AND u.barcode = ?))
      AND (? IS NULL OR d.control_class = ?) AND (? IS NULL OR d.active = ?) AND (? IS NULL OR COALESCE(e.kind,'drug') = ?)
      AND (? = 0 OR NOT (COALESCE(e.kind,'drug') = 'supply' AND COALESCE(e.supply_scope,'sale') = 'internal'))
      ORDER BY d.name LIMIT 1000`,
    like, like, like, like, search ?? null, search ?? null, control_class ?? null, control_class ?? null, active ?? null, active ?? null, kind ?? null, kind ?? null, saleOnly ? 1 : 0);
  });
  r.post('/api/ph/drugs', WR, (q) => createDrug(q, q.body));
  r.put('/api/ph/drugs/:id', WR, (q) => {
    const id = Number(q.params.id), cur = db.get(`${SELECT} WHERE d.id = ?`, id);
    if (!cur) q.fail(404, 'Không thấy thuốc');
    const b = { ...cur, ...q.body };
    const e = extOf(q, q.body, cur);
    if (dup(b, id)) q.fail(409, 'Trùng bộ tên + hàm lượng + dạng bào chế + nhà sản xuất');
    if (q.body.code && q.body.code !== cur.code && db.get('SELECT 1 AS x FROM drugs WHERE code = ? AND id <> ?', q.body.code, id)) q.fail(409, 'Trùng mã thuốc', { field: 'code' });
    if (barcodeTaken(e.barcode, id)) q.fail(409, 'Mã vạch đã dùng cho thuốc khác', { field: 'barcode' });
    if (q.body.control_class && q.body.control_class !== cur.control_class && used(id) && !q.user.roles.includes('manager'))
      q.fail(403, 'Đổi nhóm kiểm soát thuốc đã phát sinh giao dịch cần quản lý');
    if (q.body.unit && q.body.unit !== cur.unit && stockUsed(id)) q.fail(409, 'Thuốc đã có tồn/giao dịch: không đổi đơn vị cơ bản', { field: 'unit' });
    return db.tx(() => {
      const res = {};
      if (q.body.sale_price !== undefined && Math.round(Number(q.body.sale_price)) !== cur.sale_price)
        res.price = setPrice(q, cur, q.body.sale_price, { effective_from: q.body.effective_from, reason: q.body.price_reason, confirm: q.body.confirm_below_cost });
      const sets = FIELDS.filter(k => q.body[k] !== undefined);
      for (const k of sets) db.run(`UPDATE drugs SET ${k} = ? WHERE id = ?`, typeof b[k] === 'boolean' ? +b[k] : b[k], id);
      if (EXT.some(k => q.body[k] !== undefined)) saveExt(id, e);
      q.audit('update', 'drug', id, Object.fromEntries(sets.map(k => [k, { old: cur[k], new: b[k] }])));
      return { ok: true, ...res };
    });
  });
  // Thuốc đã phát sinh giao dịch chỉ được ngừng sử dụng, không xóa.
  r.del('/api/ph/drugs/:id', WR, (q) => {
    const id = Number(q.params.id);
    if (!db.get('SELECT 1 AS x FROM drugs WHERE id = ?', id)) q.fail(404, 'Không thấy thuốc');
    if (used(id)) q.fail(409, 'Thuốc đã phát sinh giao dịch: chỉ được ngừng sử dụng (active = 0)');
    db.tx(() => {
      for (const t of ['ph_drug_ext', 'ph_drug_units', 'ph_price_history', 'ph_service_norms']) db.run(`DELETE FROM ${t} WHERE drug_id = ?`, id);
      db.run('DELETE FROM drugs WHERE id = ?', id);
    });
    q.audit('delete', 'drug', id); return { ok: true };
  });
  r.post('/api/ph/drugs/seed', WR, (q) => {
    const n = seed(db); q.audit('seed', 'drug', null, { n }); return { inserted: n };
  });

  // ---------- Nhập hàng loạt (CSV mở/lưu được từ Excel): báo rõ từng dòng lỗi, dòng hợp lệ vẫn được tạo.
  r.get('/api/ph/drugs/import-template', WR, (q) => q.file(U.toCsv(IMPORT_COLS, [['', 'Paracetamol 500mg', 'paracetamol', '500mg', 'Viên nén', 'uống', 'viên', '', 'normal', 0, 1000, 'Công ty A', 'Việt Nam', '8930000000001', 'Nơi khô, dưới 30°C', 'Giảm đau', 'drug', 'sale']]),
    'text/csv; charset=utf-8', 'mau-nhap-thuoc.csv'));
  r.post('/api/ph/drugs/import', WR, (q) => {
    let rows = q.body.rows;
    if (typeof q.body.csv === 'string') {
      const t = U.parseCsv(q.body.csv);
      if (t.length < 2) q.fail(400, 'Tệp không có dòng dữ liệu');
      const head = t[0].map(h => h.trim());
      const miss = ['name', 'unit'].filter(h => !head.includes(h));
      if (miss.length) q.fail(400, `Thiếu cột bắt buộc: ${miss.join(', ')}. Dùng tệp mẫu (import-template).`);
      rows = t.slice(1).map((c, i) => ({ __line: i + 2, ...Object.fromEntries(head.map((h, j) => [h, (c[j] ?? '').trim()])) }));
    }
    if (!Array.isArray(rows) || !rows.length) q.fail(400, 'Không có dòng nào để nhập');
    if (rows.length > 5000) q.fail(400, 'Tối đa 5000 dòng mỗi lần nhập');
    const errors = []; let created = 0;
    rows.forEach((raw, i) => {
      const line = raw.__line ?? i + 1, b = { ...raw };
      delete b.__line;
      for (const k of Object.keys(b)) if (b[k] === '') delete b[k];
      try {
        if (b.sale_price !== undefined && !(Number(b.sale_price) >= 0)) q.fail(400, 'Giá bán không hợp lệ', { field: 'sale_price' });
        createDrug(q, b); created++;
      } catch (err) { errors.push({ row: line, name: b.name ?? null, error: err.message }); }
    });
    q.audit('import', 'drug', null, { total: rows.length, created, errors: errors.length });
    return { total: rows.length, created, errors };
  });

  // ---------- Giá bán: lịch sử + đổi giá có hiệu lực (KT-04)
  r.post('/api/ph/drugs/:id/price', WR, (q) => {
    const d = db.get('SELECT * FROM drugs WHERE id = ?', Number(q.params.id));
    if (!d) q.fail(404, 'Không thấy thuốc');
    return db.tx(() => setPrice(q, d, q.body.price, { effective_from: q.body.effective_from, reason: q.body.reason, confirm: q.body.confirm_below_cost }));
  });
  r.get('/api/ph/drugs/:id/price-history', WR, (q) => {
    applyDuePrices(db);
    return db.all(`SELECT h.*, u.full_name AS changed_by_name FROM ph_price_history h LEFT JOIN users u ON u.id = h.changed_by WHERE h.drug_id = ? ORDER BY h.id DESC`, Number(q.params.id));
  });

  // ---------- Đơn vị quy đổi (KT-03)
  r.get('/api/ph/drugs/:id/units', WR, (q) => {
    const d = db.get('SELECT unit FROM drugs WHERE id = ?', Number(q.params.id));
    if (!d) q.fail(404, 'Không thấy thuốc');
    return [{ unit: d.unit, factor: 1, base: true }, ...db.all('SELECT unit, factor, barcode FROM ph_drug_units WHERE drug_id = ? ORDER BY factor', Number(q.params.id))];
  });
  r.put('/api/ph/drugs/:id/units', WR, (q) => {
    const id = Number(q.params.id), d = db.get('SELECT * FROM drugs WHERE id = ?', id), b = q.body;
    if (!d) q.fail(404, 'Không thấy thuốc');
    const unit = String(b.unit ?? '').trim();
    if (!unit) q.fail(400, 'Thiếu tên đơn vị', { field: 'unit' });
    if (unit === d.unit) q.fail(400, 'Đây là đơn vị cơ bản (hệ số luôn là 1)', { field: 'unit' });
    if (!Number.isInteger(b.factor) || b.factor <= 0) q.fail(400, 'Hệ số quy đổi phải là số nguyên dương', { field: 'factor' });
    const bc = b.barcode ? String(b.barcode).trim() : null;
    if (barcodeTaken(bc, id)) q.fail(409, 'Mã vạch đã dùng cho thuốc khác', { field: 'barcode' });
    const ex = db.get('SELECT * FROM ph_drug_units WHERE drug_id = ? AND unit = ?', id, unit);
    if (ex && ex.factor !== b.factor && stockUsed(id) && !q.user.can('pharmacy.unit_factor'))
      q.fail(403, 'Thuốc đã phát sinh tồn kho: sửa hệ số quy đổi cần quyền quản trị (pharmacy.unit_factor)');
    db.run(`INSERT INTO ph_drug_units(drug_id, unit, factor, barcode) VALUES (?,?,?,?) ON CONFLICT(drug_id, unit) DO UPDATE SET factor = excluded.factor, barcode = excluded.barcode`, id, unit, b.factor, bc);
    q.audit(ex ? 'update' : 'create', 'ph_drug_unit', id, { unit, old_factor: ex?.factor ?? null, new_factor: b.factor });
    return { ok: true };
  });

  // ---------- Định mức vật tư theo dịch vụ (KT-02)
  r.get('/api/ph/norms', WR, (q) => {
    const sid = q.query.service_id ? Number(q.query.service_id) : null;
    return db.all(`SELECT n.*, s.name AS service_name, d.name AS drug_name, d.unit FROM ph_service_norms n JOIN services s ON s.id = n.service_id JOIN drugs d ON d.id = n.drug_id
      WHERE (? IS NULL OR n.service_id = ?) ORDER BY s.name, d.name`, sid, sid);
  });
  r.put('/api/ph/norms', WR, (q) => {
    const b = q.body;
    if (!db.get('SELECT 1 AS x FROM services WHERE id = ?', b.service_id ?? null)) q.fail(404, 'Không thấy dịch vụ');
    if (!Array.isArray(b.items)) q.fail(400, 'Thiếu danh sách vật tư');
    for (const it of b.items) {
      const d = db.get('SELECT * FROM drugs WHERE id = ?', it.drug_id ?? null);
      if (!d) q.fail(400, 'Không thấy vật tư/thuốc trong định mức');
      if (CONTROLLED.includes(d.control_class)) q.fail(400, `${d.name}: thuốc kiểm soát đặc biệt không đưa vào định mức tự trừ`);
      checkQty(q.fail, d.unit, it.qty, `${d.name}: định mức`);
    }
    db.tx(() => {
      db.run('DELETE FROM ph_service_norms WHERE service_id = ?', b.service_id);
      for (const it of b.items) db.run('INSERT INTO ph_service_norms(service_id, drug_id, qty) VALUES (?,?,?)', b.service_id, it.drug_id, it.qty);
    });
    q.audit('update', 'ph_service_norms', b.service_id, { items: b.items.length });
    return { ok: true };
  });
  r.post('/api/ph/norms/sync', WR, (q) => ({ consumed: syncNorms(db, q.fail, q.user.id) }));
  r.get('/api/ph/norms/consumed', WR, () => db.all(`SELECT c.*, vs.service_id, s.name AS service_name FROM ph_norm_consumed c JOIN visit_services vs ON vs.id = c.visit_service_id
    JOIN services s ON s.id = vs.service_id ORDER BY c.visit_service_id DESC LIMIT 200`));
}

module.exports = { routes, seed, SEED, applyDuePrices, avgCost, syncNorms };
