// Tiện ích dùng chung của module pharmacy.
const today = () => new Date().toLocaleDateString('sv-SE');
const nowIso = () => new Date().toLocaleString('sv-SE').slice(0, 16).replace(' ', 'T');
const isDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(Date.parse(s));
const addDays = (d, n) => { const t = new Date(d + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
const addMonths = (d, n) => { const t = new Date(d + 'T00:00:00Z'); t.setUTCMonth(t.getUTCMonth() + n); return t.toISOString().slice(0, 10); };
const daysBetween = (a, b) => Math.round((Date.parse(String(b).slice(0, 10)) - Date.parse(String(a).slice(0, 10))) / 864e5);
const r3 = (x) => Math.round(x * 1000) / 1000;
const CONTROLLED = ['narcotic', 'psychotropic', 'precursor'];
const isCtrl = (c) => CONTROLLED.includes(c);
// Nhóm thuốc kiểm soát đặc biệt bị chặn khỏi bán buôn đối tác và giao tận nơi (docs/legal-keys/partner_sales.json, delivery.json): hợp của mặc định và khóa pháp lý nếu có.
const BLOCKED_CONTROL = ['narcotic', 'psychotropic', 'precursor', 'radioactive', 'toxic', 'special_control'];
const blockedControl = (legal) => new Set([...BLOCKED_CONTROL, ...[].concat(legal?.partner_sales?.blocked_control_classes ?? []), ...[].concat(legal?.delivery?.blocked_control_classes ?? [])]);
const BUYER_TYPES = ['wholesaler', 'retail_pharmacy', 'retail_counter', 'medical_facility'];
const buyerTypes = (legal) => [].concat(legal?.partner_sales?.allowed_buyer_types ?? BUYER_TYPES);
const isWholesale = (db, branch) => !!db.get("SELECT 1 AS x FROM ph_warehouses WHERE branch_id = ? AND type = 'wholesale' AND active = 1", Number(branch) || 1);
// Đơn vị đo lường cho phép số thập phân; đơn vị đếm (viên, ống...) chỉ nhận số nguyên.
const DECIMAL_UNITS = ['ml', 'g', 'mg', 'l', 'lít', 'lit', 'cc', 'kg'];

const DEFAULTS = {
  near_expiry_days: [180, 90, 30],      // mốc cận date (ngày)
  min_shelf_months: 6,                  // hạn dùng còn lại tối thiểu khi nhập kho
  po_approval_limit: 20000000,          // đơn đặt hàng vượt mức này cần quản lý duyệt (VND)
  stocktake_diff_pct: 5,                // chênh lệch kiểm kê trên % này bắt buộc giải trình
  lock_during_stocktake: 0,             // 1 = khóa giao dịch kho khi đang kiểm kê
  supplier_due_warn_days: 7,            // cảnh báo công nợ trước hạn (ngày)
  supplier_license_warn_days: 60,       // cảnh báo giấy phép NCC sắp hết hạn
  contract_warn_days: [60, 30, 7],      // cảnh báo hợp đồng đối tác sắp hết hạn
  retail_discount_pct: 10,              // giảm giá bán lẻ vượt % này cần quản lý duyệt (KT-09)
  near_expiry_by_group: {},             // mốc cận date riêng theo nhóm thuốc, vd { "Kháng sinh": [90, 30] } (KT-13)
  adjust_approval_value: 500000,        // điều chỉnh tăng tồn có giá trị (SL x giá vốn) trên mức này cần quản lý duyệt (VND); mọi điều chỉnh giảm đều cần duyệt
};

// Khóa pháp lý/chính sách chưa có trong config/legal-params.json: dùng mặc định có căn cứ, cảnh báo một lần (T-17).
// Khóa đề xuất ghi ở docs/legal-keys/pharmacy.json.
const LEGAL_DEFAULTS = {
  'prescription.valid_days': 5,                           // TT 52/2017/TT-BYT: đơn thuốc có giá trị mua/lĩnh thuốc tối đa 5 ngày kể từ ngày kê [C: chưa đối chiếu văn bản thay thế sau Luật Dược 2024]
  'pharmacy.second_user_max_failures': 5,                 // số lần xác nhận người thứ hai sai tối đa của mỗi người gọi trong cửa sổ
  'pharmacy.second_user_window_minutes': 15,              // cửa sổ đếm (phút)
  'pharmacy.second_user_roles': ['doctor', 'pharmacist'], // vai trò được làm người xác nhận thứ hai khi phát thuốc kiểm soát đặc biệt
};
const warned = new Set();
function legalKey(legal, key) {
  let v = legal; for (const part of key.split('.')) v = v?.[part];
  if (v !== undefined && v !== null) return v;
  if (!warned.has(key)) { warned.add(key); console.warn(`[pharmacy] legal-params.json thiếu khóa "${key}", dùng mặc định ${JSON.stringify(LEGAL_DEFAULTS[key])} (xem docs/legal-keys/pharmacy.json)`); }
  return LEGAL_DEFAULTS[key];
}

function config(db, legal) {
  const cfg = { ...DEFAULTS };
  const lp = legal?.pharmacy;     // nếu pháp chế bổ sung khóa "pharmacy" trong legal-params.json thì ưu tiên làm mặc định
  if (lp) for (const k of Object.keys(DEFAULTS)) if (lp[k] !== undefined) cfg[k] = lp[k];
  for (const row of db.all('SELECT key, value FROM ph_config')) { try { cfg[row.key] = JSON.parse(row.value); } catch { /* bỏ qua */ } }
  return cfg;
}

function checkQty(fail, unit, qty, label = 'Số lượng') {
  if (typeof qty !== 'number' || !isFinite(qty) || qty <= 0) fail(400, `${label} phải là số dương`);
  if (!DECIMAL_UNITS.includes(String(unit || '').toLowerCase()) && !Number.isInteger(qty)) fail(400, `${label} đơn vị "${unit}" chỉ nhận số nguyên`);
}

function nextCode(db, prefix, table) {
  const ym = today().slice(0, 7).replace('-', '');
  const n = db.get(`SELECT COUNT(*) AS n FROM ${table}`).n + 1;
  return `${prefix}${ym}-${String(n).padStart(4, '0')}`;
}

const has = (q, ...roles) => roles.some(r => q.user.roles.includes(r));
const WIDE = ['manager', 'accountant'];   // được xem mọi chi nhánh (admin không có quyền chuyên môn)

// Chi nhánh thao tác: mặc định chi nhánh của người dùng; chỉ quản lý/kế toán được chọn chi nhánh khác.
// Chi nhánh khác phải nằm trong phạm vi khu vực phần 'pharmacy' (q.scope; không bắc cầu giữa các nhóm liên kết).
// explicit: chi nhánh của một bản ghi đang mở (thay cho body/query).
function branchOf(q, explicit) {
  const own = Number(q.user.branch_id || 1);
  const b = Number(explicit ?? q.body?.branch_id ?? q.query?.branch_id ?? own);
  if (b !== own) {
    if (!WIDE.some(r => q.user.roles.includes(r))) q.fail(403, 'Không có quyền với chi nhánh này');
    if (q.scope && !q.scope.has(b, 'pharmacy')) q.fail(403, 'Chi nhánh nằm ngoài phạm vi khu vực của bạn');
  }
  return b;
}
// Mở một bản ghi theo chi nhánh của nó: chi nhánh của mình hoặc chi nhánh trong phạm vi 'pharmacy'.
function inScope(q, branch, kind = 'pharmacy') {
  if (Number(branch || 1) === Number(q.user.branch_id || 1)) return;
  if (q.scope && !q.scope.has(branch, kind)) q.fail(403, 'Dữ liệu thuộc chi nhánh ngoài phạm vi khu vực của bạn');
}
// Điều chuyển kho chỉ giữa chi nhánh cùng khu vực hoặc hai khu vực CÙNG nằm trong một nhóm liên kết đang hoạt động có phần 'pharmacy'.
// Không bắc cầu: 1-2 và 2-3 không cho 1-3. Áp cho mọi người dùng, kể cả chủ phòng khám.
function canTransfer(db, fromBranch, toBranch) {
  const reg = (b) => db.get('SELECT region_id FROM branches WHERE id = ?', Number(b))?.region_id ?? 1;
  const a = reg(fromBranch), z = reg(toBranch);
  if (a === z) return true;
  return db.all('SELECT id, scopes FROM region_links WHERE active = 1').some(l => String(l.scopes).split(',').includes('pharmacy')
    && db.get('SELECT 1 AS x FROM region_link_members WHERE link_id = ? AND region_id = ?', l.id, a)
    && db.get('SELECT 1 AS x FROM region_link_members WHERE link_id = ? AND region_id = ?', l.id, z));
}

// Thuốc kiểm soát đặc biệt: chỉ dược sĩ có số chứng chỉ hành nghề được thao tác xuất/nhập/điều chỉnh.
// T-3: dùng core/license.js (q.checkLicense): có số CCHN và, nếu hồ sơ hr có giấy phép, còn hạn/không bị thu hồi.
function needLicense(q) {
  if (!q.user.roles.includes('pharmacist')) q.fail(403, 'Thuốc kiểm soát đặc biệt: chỉ dược sĩ có chứng chỉ hành nghề được thực hiện');
  const lic = q.checkLicense(q.user.id);
  if (!lic.ok) q.fail(403, 'Thuốc kiểm soát đặc biệt: ' + lic.reason);
}

// CSV mở được bằng Excel (BOM UTF-8). Ô chuỗi bắt đầu bằng = + - @ bị thêm dấu ' để chống CSV injection.
const csvCell = (v) => {
  let s = v === null || v === undefined ? '' : String(v);
  if (typeof v !== 'number' && /^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
};
const toCsv = (header, rows) => '\uFEFF' + [header, ...rows].map(r => r.map(csvCell).join(',')).join('\r\n') + '\r\n';

// Người phụ trách kho của chi nhánh (dược sĩ/quản lý) để gửi thông báo.
const stewards = (db, branch) => db.all("SELECT id, roles, branch_id FROM users WHERE active = 1").filter(u =>
  Number(u.branch_id || 1) === Number(branch) && /(^|,)\s*(pharmacist|manager)\s*(,|$)/.test(u.roles));

// Hàm dùng chung giữa các tệp route của module (stock.js đăng ký, suppliers.js dùng), RIÊNG cho từng CSDL:
// một tiến trình chạy nhiều phòng khám, không được để hàm của phòng khám này ghi đè phòng khám khác.
const _shared = new WeakMap();
const sharedFor = (db) => { let s = _shared.get(db); if (!s) _shared.set(db, (s = {})); return s; };
// Đọc CSV (dấu , hoặc ;), hỗ trợ ô trong ngoặc kép. Trả về mảng các dòng; bỏ dòng trống.
function parseCsv(text) {
  const src = String(text || '').replace(/^\uFEFF/, ''), first = src.split(/\r?\n/, 1)[0] || '';
  const sep = (first.match(/;/g) || []).length > (first.match(/,/g) || []).length ? ';' : ',';
  const rows = []; let row = [], cell = '', inQ = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (inQ) { if (c === '"') { if (src[i + 1] === '"') { cell += '"'; i++; } else inQ = false; } else cell += c; }
    else if (c === '"') inQ = true;
    else if (c === sep) { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && src[i + 1] === '\n') i++; row.push(cell); cell = ''; if (row.some(x => x.trim() !== '')) rows.push(row); row = []; }
    else cell += c;
  }
  row.push(cell); if (row.some(x => x.trim() !== '')) rows.push(row);
  return rows;
}

module.exports = { parseCsv, sharedFor, toCsv, stewards, today, nowIso, isDate, addDays, addMonths, daysBetween, r3, CONTROLLED, isCtrl, blockedControl, buyerTypes, BUYER_TYPES, isWholesale, DECIMAL_UNITS, DEFAULTS, config, checkQty, nextCode, has, branchOf, inScope, canTransfer, needLicense, legalKey, LEGAL_DEFAULTS };
