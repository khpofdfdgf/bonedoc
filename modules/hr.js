// Module Nhân sự & Lương (spec 05). Bảng riêng tiền tố hr_.
const calc = require('./hr/calc');
const org = require('./hr/org');
const timeX = require('./hr/time');
const payX = require('./hr/pay');
const extX = require('./hr/ext');
const peopleX = require('./hr/people');
const docsX = require('./hr/docs');
// B-4: số tài khoản trong phiếu lương (data_json) luôn che, chỉ giữ 4 số cuối.
const maskBank = (s) => (s ? '****' + String(s).replace(/\s+/g, '').slice(-4) : s);
const isMaskedBank = (s) => /^\*{4}\d{0,4}$/.test(String(s));

const HR = ['hr', 'manager'];                       // quản lý nhân sự
const VIEW = ['hr', 'manager', 'accountant'];       // xem hồ sơ/lương
const PAY = ['perm:hr.salary.view'];                 // lương: mặc định hr, manager, accountant (xem permissions)        // lương
const LOCK = ['perm:hr.payroll.lock'];               // chốt kỳ lương: mặc định accountant, manager             // chốt kỳ lương
const SELF = ['manager', 'doctor', 'nurse', 'technician', 'receptionist', 'pharmacist', 'cashier', 'accountant', 'hr', 'shipper'];   // nhân viên tự phục vụ (không gồm admin)
const SHIFT_VIEW = ['hr', 'manager', 'doctor', 'nurse', 'technician', 'receptionist', 'accountant', 'shipper'];   // xem ca (shipper = Giao hàng)
const DAY = 86400000;
const dms = (s) => Date.parse(String(s).slice(0, 10) + 'T00:00:00Z');
const isDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}/.test(s) && !isNaN(dms(s));
const today = () => new Date().toLocaleDateString('sv-SE');
const addDays = (s, n) => new Date(dms(s) + n * DAY).toISOString().slice(0, 10);
const addMonths = (s, n) => { const d = new Date(dms(s)); d.setUTCMonth(d.getUTCMonth() + n); return d.toISOString().slice(0, 10); };
const daysBetween = (a, b) => Math.round((dms(b) - dms(a)) / DAY);
const eachDay = (a, b) => { const o = []; for (let t = dms(a); t <= dms(b); t += DAY) o.push(new Date(t).toISOString().slice(0, 10)); return o; };
const isSunday = (s) => new Date(dms(s)).getUTCDay() === 0;
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const toMin = (t) => { const [h, m] = String(t).split(':').map(Number); return h * 60 + (m || 0); };
const csvCell = (v) => { let s = String(v ?? ''); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
const money = (n) => (Number(n) || 0).toLocaleString('vi-VN');

// Mặc định khi config chưa có khóa (đề xuất khóa: labor.*, hr.standard_days)
const PROBATION_MAX = { manager: 180, university: 60, intermediate: 30, other: 6 };

const EMP_FIELDS = ['full_name', 'dob', 'gender', 'tax_code', 'si_no', 'phone', 'email', 'address', 'bank_account', 'bank_name',
  'position', 'department', 'join_date', 'status', 'resigned_at', 'region', 'resident', 'branch_id', 'user_id', 'education', 'emergency_contact'];
const EMP_STATUS = ['working', 'probation', 'maternity', 'unpaid_leave', 'resigned'];

module.exports = {
  name: 'hr',
  calc,
  menu: [
    { key: 'hr_portal', label: 'Cổng nhân viên', roles: SELF, icon: 'user-check', group: 'hr', order: 5 },
    { key: 'hr_employees', label: 'Nhân sự', roles: VIEW, icon: 'users', group: 'hr', order: 10 },
    { key: 'hr_org', label: 'Tổ chức', roles: VIEW, icon: 'sitemap', group: 'hr', order: 20 },
    { key: 'hr_contracts', label: 'Hợp đồng LĐ', roles: HR, icon: 'file-medical', group: 'hr', order: 30 },
    { key: 'hr_shifts', label: 'Xếp ca', roles: SHIFT_VIEW, icon: 'calendar-clock', group: 'hr', order: 40 },
    { key: 'hr_attendance', label: 'Chấm công/Phép', roles: SELF, icon: 'timer', group: 'hr', order: 50 },
    { key: 'hr_timesheet', label: 'Bảng công', roles: VIEW, icon: 'table', group: 'hr', order: 60 },
    { key: 'hr_adjust', label: 'Thưởng/Chuyên cần/Ứng', roles: VIEW, icon: 'coins', group: 'hr', order: 70 },
    { key: 'hr_payroll', label: 'Lương', roles: SELF, icon: 'banknote', group: 'hr', order: 80 },
    { key: 'hr_reports', label: 'Báo cáo NS-Lương', roles: VIEW, icon: 'chart', group: 'hr', order: 90 },
    { key: 'hr_recruit', label: 'Tuyển dụng', roles: HR, icon: 'user-plus', group: 'hr', order: 100 },
    { key: 'hr_training', label: 'Đào tạo', roles: SELF, icon: 'clipboard-list', group: 'hr', order: 110 },
    { key: 'hr_offboard', label: 'Nghỉ việc', roles: VIEW, icon: 'logout', group: 'hr', order: 120 },
    { key: 'hr_kpi', label: 'KPI', roles: SELF, icon: 'percent', group: 'hr', order: 130 },
  ],
  permissions: { 'hr.salary.view': { label: 'Xem và tính lương', roles: ['hr', 'manager', 'accountant'] }, 'hr.payroll.lock': { label: 'Chốt kỳ lương', roles: ['accountant', 'manager'] },
    'hr.adjust.approve': { label: 'Duyệt thưởng, trừ thưởng chuyên cần và tạm ứng lương', roles: ['accountant', 'manager'] } },

  migrate(db) {
    db.exec(`
    CREATE TABLE IF NOT EXISTS hr_employees(
      id INTEGER PRIMARY KEY, code TEXT UNIQUE, user_id INTEGER UNIQUE REFERENCES users(id), branch_id INTEGER DEFAULT 1,
      full_name TEXT NOT NULL, dob TEXT NOT NULL, gender TEXT,
      national_id_enc TEXT NOT NULL, national_id_hash TEXT NOT NULL UNIQUE,   -- CCCD mã hóa + băm tìm trùng
      tax_code TEXT UNIQUE, si_no TEXT, phone TEXT, email TEXT, address TEXT,
      bank_account TEXT, bank_name TEXT, position TEXT NOT NULL, department TEXT, education TEXT, emergency_contact TEXT,
      join_date TEXT NOT NULL, status TEXT DEFAULT 'working', resigned_at TEXT, region TEXT DEFAULT 'I',
      resident INTEGER DEFAULT 1,           -- 1 = cá nhân cư trú; 0 = không cư trú (thuế TNCN theo non_resident_rate)
      created_at TEXT DEFAULT CURRENT_TIMESTAMP, updated_at TEXT);
    CREATE TABLE IF NOT EXISTS hr_employee_history(
      id INTEGER PRIMARY KEY, employee_id INTEGER NOT NULL REFERENCES hr_employees(id), field TEXT, old_value TEXT, new_value TEXT,
      by_user INTEGER, at TEXT DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE IF NOT EXISTS hr_licenses(
      id INTEGER PRIMARY KEY, employee_id INTEGER NOT NULL REFERENCES hr_employees(id), type TEXT, number TEXT, scope TEXT,
      issuer TEXT, issued_at TEXT, expires_at TEXT, status TEXT DEFAULT 'active',   -- active | revoked
      created_at TEXT DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE IF NOT EXISTS hr_contracts(
      id INTEGER PRIMARY KEY, employee_id INTEGER NOT NULL REFERENCES hr_employees(id), number TEXT UNIQUE,
      type TEXT NOT NULL,                  -- probation | fixed | indefinite | service (cộng tác viên)
      start_date TEXT NOT NULL, end_date TEXT, position TEXT, base_salary INTEGER NOT NULL, insurance_salary INTEGER,
      allowances_json TEXT DEFAULT '[]',   -- [{name, amount, taxable, tax_exempt_max}]
      status TEXT DEFAULT 'active',        -- active | ended | terminated
      terminated_at TEXT, terminated_reason TEXT, created_by INTEGER, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE IF NOT EXISTS hr_dependants(
      id INTEGER PRIMARY KEY, employee_id INTEGER NOT NULL REFERENCES hr_employees(id), name TEXT NOT NULL, relation TEXT,
      tax_code TEXT, national_id_enc TEXT, from_month TEXT NOT NULL, to_month TEXT, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE IF NOT EXISTS hr_shifts(
      id INTEGER PRIMARY KEY, employee_id INTEGER NOT NULL REFERENCES hr_employees(id), work_date TEXT NOT NULL,
      start_time TEXT NOT NULL, end_time TEXT NOT NULL, name TEXT, kind TEXT DEFAULT 'office',   -- office | doctor | technician
      room TEXT, max_patients INTEGER, status TEXT DEFAULT 'active', created_by INTEGER, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
    CREATE INDEX IF NOT EXISTS ix_hr_shifts_day ON hr_shifts(work_date, employee_id);
    CREATE TABLE IF NOT EXISTS hr_attendance(
      id INTEGER PRIMARY KEY, employee_id INTEGER NOT NULL REFERENCES hr_employees(id), work_date TEXT NOT NULL,
      check_in TEXT, check_out TEXT, day_value REAL DEFAULT 1, source TEXT DEFAULT 'manual', note TEXT, by_user INTEGER,
      UNIQUE(employee_id, work_date));
    CREATE TABLE IF NOT EXISTS hr_leaves(
      id INTEGER PRIMARY KEY, employee_id INTEGER NOT NULL REFERENCES hr_employees(id), type TEXT NOT NULL,  -- annual | sick | unpaid | wedding | funeral | other
      from_date TEXT NOT NULL, to_date TEXT NOT NULL, days REAL NOT NULL, reason TEXT,
      status TEXT DEFAULT 'pending', decided_by INTEGER, decided_at TEXT, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE IF NOT EXISTS hr_overtime(
      id INTEGER PRIMARY KEY, employee_id INTEGER NOT NULL REFERENCES hr_employees(id), work_date TEXT NOT NULL, hours REAL NOT NULL,
      day_type TEXT NOT NULL, night INTEGER DEFAULT 0, reason TEXT, status TEXT DEFAULT 'pending', decided_by INTEGER,
      consent_at TEXT, consent_by INTEGER,   -- người lao động đồng ý làm thêm giờ (BLLĐ 2019 Đ107)
      created_at TEXT DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE IF NOT EXISTS hr_adjustments(
      id INTEGER PRIMARY KEY, employee_id INTEGER NOT NULL REFERENCES hr_employees(id), month TEXT NOT NULL,   -- YYYY-MM
      kind TEXT NOT NULL,                  -- bonus | attendance_cut (trừ thưởng chuyên cần; trước đây 'penalty') | advance
      amount INTEGER NOT NULL, reason TEXT NOT NULL, status TEXT DEFAULT 'approved', created_by INTEGER, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE IF NOT EXISTS hr_commission_rules(
      id INTEGER PRIMARY KEY, name TEXT, category TEXT, rate REAL NOT NULL, effective_from TEXT DEFAULT '0000-00-00', active INTEGER DEFAULT 1);
    CREATE TABLE IF NOT EXISTS hr_pay_periods(
      id INTEGER PRIMARY KEY, month TEXT NOT NULL UNIQUE, from_date TEXT NOT NULL, to_date TEXT NOT NULL, standard_days REAL NOT NULL,
      status TEXT DEFAULT 'draft',         -- draft | locked
      params_json TEXT, locked_by INTEGER, locked_at TEXT, created_by INTEGER, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE IF NOT EXISTS hr_payslips(
      id INTEGER PRIMARY KEY, period_id INTEGER NOT NULL REFERENCES hr_pay_periods(id), employee_id INTEGER NOT NULL REFERENCES hr_employees(id),
      data_json TEXT NOT NULL, gross INTEGER, net INTEGER, UNIQUE(period_id, employee_id));
    CREATE TRIGGER IF NOT EXISTS hr_payslips_locked_upd BEFORE UPDATE ON hr_payslips
      WHEN (SELECT status FROM hr_pay_periods WHERE id = OLD.period_id) = 'locked' BEGIN SELECT RAISE(ABORT, 'Kỳ lương đã khóa'); END;
    CREATE TRIGGER IF NOT EXISTS hr_payslips_locked_del BEFORE DELETE ON hr_payslips
      WHEN (SELECT status FROM hr_pay_periods WHERE id = OLD.period_id) = 'locked' BEGIN SELECT RAISE(ABORT, 'Kỳ lương đã khóa'); END;
    `);
    // CSDL cũ: bổ sung cột mới (hr_licenses giữ nguyên employee_id, number, status, expires_at cho core/license.js).
    const addCol = (t, c, def) => { if (!db.all(`PRAGMA table_info(${t})`).some(x => x.name === c)) db.exec(`ALTER TABLE ${t} ADD COLUMN ${c} ${def}`); };
    addCol('hr_employees', 'resident', 'INTEGER DEFAULT 1');
    addCol('hr_overtime', 'consent_at', 'TEXT');
    addCol('hr_overtime', 'consent_by', 'INTEGER');
    org.migrate(db); timeX.migrate(db); payX.migrate(db); extX.migrate(db); peopleX.migrate(db); docsX.migrate(db);
    // B-4: che số tài khoản trong các phiếu lương đã có (chạy mỗi lần khởi động, chỉ đụng phiếu còn số đầy đủ nên chạy lại an toàn).
    // Phiếu của kỳ đã chốt bị trigger chặn sửa: tắt trigger trong chính giao dịch này rồi dựng lại.
    const stale = db.all(`SELECT id, data_json FROM hr_payslips WHERE data_json LIKE '%"bank_account":"%'`).filter(s => { try { const b = JSON.parse(s.data_json).employee?.bank_account; return b && !isMaskedBank(b); } catch { return false; } });
    if (stale.length) db.tx(() => {
      db.exec('DROP TRIGGER IF EXISTS hr_payslips_locked_upd');
      for (const s of stale) { const d = JSON.parse(s.data_json); d.employee.bank_account = maskBank(d.employee.bank_account); db.run('UPDATE hr_payslips SET data_json = ? WHERE id = ?', JSON.stringify(d), s.id); }
      db.exec(`CREATE TRIGGER IF NOT EXISTS hr_payslips_locked_upd BEFORE UPDATE ON hr_payslips
        WHEN (SELECT status FROM hr_pay_periods WHERE id = OLD.period_id) = 'locked' BEGIN SELECT RAISE(ABORT, 'Kỳ lương đã khóa'); END;`);
    });
  },

  routes(r0, ctx) {
    const { db, crypto: C, fail } = ctx;
    // Phạm vi khu vực (phần 'staff'): `cur` = yêu cầu đang xử lý (handler đồng bộ, mỗi phòng khám một bản routes()).
    // Danh sách trả về được lọc theo nhân viên/chi nhánh trong phạm vi; mở một nhân viên (empOf) ngoài phạm vi trả 403.
    let cur = null;
    const SKIP_SCOPE = /^\/api\/hr\/(legal-missing|holidays|shift-defs|departments|positions|attendance-cut-rules|pay-components|commission-rules|ship-rates|org$)/;
    const empBranch = new Map();   // cache ngắn trong một yêu cầu
    const bOfEmp = (id) => { if (!empBranch.has(id)) empBranch.set(id, db.get('SELECT branch_id FROM hr_employees WHERE id = ?', id)?.branch_id ?? 1); return empBranch.get(id); };
    const scopeRows = (q, rows) => rows.filter(x => {
      if (!x || typeof x !== 'object') return true;
      const isEmp = x.employee_id == null && x.employee?.id == null && x.code && x.full_name && x.position !== undefined;   // dòng hồ sơ nhân viên
      const eid = x.employee_id ?? x.employee?.id ?? (isEmp ? x.id : null);
      if (eid == null || eid === myEmpId(q) || q.scope.has(bOfEmp(eid), 'staff')) return true;
      return x.employee_id != null && x.branch_id != null && q.scope.has(x.branch_id, 'staff');   // ca làm việc tại địa điểm trong phạm vi
    });
    const myEmpId = (q) => db.get('SELECT id FROM hr_employees WHERE user_id = ?', q.user.id)?.id;
    const wrap = (add, isGet) => (p, roles, fn, ro) => add(p, roles, (q) => {
      cur = q; empBranch.clear();
      const out = fn(q);
      if (!isGet || !q.scope || SKIP_SCOPE.test(p) || q.scope.isOwner) return out;
      if (Array.isArray(out)) return scopeRows(q, out);
      if (out && typeof out === 'object' && !Buffer.isBuffer(out))
        for (const k of ['slips', 'rows', 'items', 'employees', 'increase', 'decrease', 'salary_changed']) if (Array.isArray(out[k])) out[k] = scopeRows(q, out[k]);
      return out;
    }, ro);
    const r = { ...r0, get: wrap(r0.get, true), post: wrap(r0.post), put: wrap(r0.put), del: wrap(r0.del) };
    const inStaffScope = (q, e) => e.user_id === q.user.id || q.scope.has(e.branch_id, 'staff');
    // Đọc khóa cấu hình pháp lý; thiếu khóa thì dùng mặc định và ghi nhớ để báo (GET /api/hr/legal-missing).
    const missing = new Set();
    const lk = (legal, path, def) => {
      let v = legal; for (const k of path.split('.')) v = v == null ? undefined : v[k];
      if (v == null) { missing.add(path); return def; }
      return v;
    };
    const priv = (q, roles) => q.user.allowed(roles);
    const empOf = (id) => {
      const e = db.get('SELECT * FROM hr_employees WHERE id = ?', id) || fail(404, 'Không thấy nhân viên');
      if (cur?.scope && !inStaffScope(cur, e)) fail(403, 'Nhân viên thuộc khu vực ngoài phạm vi của bạn');
      return e;
    };
    const myEmp = (q) => db.get('SELECT * FROM hr_employees WHERE user_id = ?', q.user.id);
    // Quyền truy cập một nhân viên: vai trò được phép hoặc chính mình.
    const canSee = (q, e, roles = VIEW) => priv(q, roles) || e.user_id === q.user.id;
    const present = (q, e) => {
      const full = priv(q, HR);
      const nid = C.decrypt(e.national_id_enc);
      const { national_id_enc, national_id_hash, ...rest } = e;
      // CCCD luôn che; xem đầy đủ qua POST /api/hr/employees/:id/reveal-national-id (cần lý do, có audit).
      return { ...rest, national_id: C.mask(nid),
        bank_account: (full || priv(q, ['accountant']) || e.user_id === q.user.id) ? e.bank_account : C.mask(e.bank_account) };
    };
    const legalNow = (q) => q.legal;

    // ================= NS-01 Hồ sơ nhân viên =================
    r.get('/api/hr/employees', VIEW, (q) => {
      const s = q.query.q ? `%${q.query.q}%` : null, raw = q.query.q ? String(q.query.q).trim() : null;
      q.audit('list', 'hr_employee', null);
      const sc = q.scope.sql('branch_id', 'staff'), rg = H.regionFilter(q, 'branch_id');
      // SĐT đã mã hóa (Đợt 9): tìm theo băm, chỉ khớp SĐT đầy đủ (như tìm bệnh nhân)
      return db.all(`SELECT * FROM hr_employees WHERE ${sc.sql} AND (? IS NULL OR full_name LIKE ? OR code LIKE ? OR phone_hash = ph_hash(?) OR position LIKE ? OR department LIKE ?)
        ${rg.sql ? 'AND ' + rg.sql : ''} ORDER BY id DESC LIMIT 500`, ...sc.params, s, s, s, raw, s, s, ...rg.params).map(e => present(q, e));
    });
    r.get('/api/hr/me', r.ANY, (q) => {
      const e = myEmp(q); if (!e) return { employee: null };
      q.audit('view', 'hr_employee', e.id); return { employee: present(q, e) };
    });
    r.get('/api/hr/employees/:id', r.ANY, (q) => {
      const e = empOf(Number(q.params.id));
      if (!canSee(q, e)) fail(403, 'Không có quyền');
      q.audit('view', 'hr_employee', e.id);
      return { ...present(q, e), history: priv(q, HR) ? db.all('SELECT * FROM hr_employee_history WHERE employee_id = ? ORDER BY id DESC', e.id) : undefined };
    });
    r.post('/api/hr/employees/:id/reveal-national-id', r.ANY, (q) => {
      const e = empOf(Number(q.params.id));
      if (!canSee(q, e, HR)) fail(403, 'Không có quyền');
      const reason = String(q.body.reason ?? '').trim();
      if (reason.length < 5) fail(400, 'Cần ghi lý do xem CCCD (tối thiểu 5 ký tự)');
      q.audit('reveal_national_id', 'hr_employee', e.id, { reason });
      return { national_id: C.decrypt(e.national_id_enc) };
    });
    r.get('/api/hr/legal-missing', HR, () => ({ missing: [...missing].sort() }));
    r.post('/api/hr/employees', HR, (q) => createEmployee(q.body, q));
    const createEmployee = (b, q, bulk = false) => {
      for (const [k, label] of [['full_name', 'họ tên'], ['dob', 'ngày sinh'], ['national_id', 'CCCD'], ['join_date', 'ngày vào làm'], ['position', 'chức danh']])
        if (!b[k]) fail(400, `Thiếu ${label}`);
      if (!isDate(b.dob) || !isDate(b.join_date)) fail(400, 'Ngày không hợp lệ (YYYY-MM-DD)');
      if (!/^\d{9,12}$/.test(String(b.national_id))) fail(400, 'CCCD phải gồm 9-12 chữ số');
      const hash = C.blindHash(b.national_id);
      if (db.get('SELECT 1 FROM hr_employees WHERE national_id_hash = ?', hash)) fail(409, 'CCCD đã tồn tại trong hồ sơ nhân viên');
      if (b.tax_code && db.get('SELECT 1 FROM hr_employees WHERE tax_code_hash = bl_hash(?)', b.tax_code)) fail(409, 'Mã số thuế đã tồn tại');
      if (b.user_id && !db.get('SELECT 1 FROM users WHERE id = ?', b.user_id)) fail(400, 'Tài khoản người dùng không tồn tại');
      if (b.user_id && db.get('SELECT 1 FROM hr_employees WHERE user_id = ?', b.user_id)) fail(409, 'Tài khoản đã liên kết nhân viên khác');
      if (b.status && !EMP_STATUS.includes(b.status)) fail(400, 'Trạng thái không hợp lệ');
      b = { ...b, branch_id: Number(b.branch_id) || q.user.branch_id || 1 };
      if (!q.scope.has(b.branch_id, 'staff')) fail(403, 'Chi nhánh ngoài phạm vi của bạn');
      if (b.region && !(q.legal.minimum_wage_monthly || {})[b.region]) fail(400, 'Vùng lương không hợp lệ');
      const resident = b.resident === undefined || b.resident === null || b.resident === '' ? 1 : (b.resident === false || b.resident === 0 || b.resident === '0' || b.resident === 'false' ? 0 : 1);
      const { id } = db.run(`INSERT INTO hr_employees(code, user_id, branch_id, full_name, dob, gender, national_id_enc, national_id_hash, tax_code, si_no,
        phone, email, address, bank_account, bank_name, position, department, education, emergency_contact, join_date, status, region, resident)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        null, b.user_id || null, b.branch_id || 1, b.full_name, b.dob, b.gender || null, C.encrypt(b.national_id), hash, b.tax_code || null, b.si_no || null,
        b.phone || null, b.email || null, b.address || null, b.bank_account || null, b.bank_name || null, b.position, b.department || null,
        b.education || null, b.emergency_contact || null, b.join_date, b.status || 'working', b.region || 'I', resident);
      db.run('UPDATE hr_employees SET code = ? WHERE id = ?', 'NV' + String(id).padStart(5, '0'), id);
      if (!bulk) q.audit('create', 'hr_employee', id);
      return { id, code: 'NV' + String(id).padStart(5, '0') };
    };
    r.put('/api/hr/employees/:id', HR, (q) => {
      const e = empOf(Number(q.params.id)), b = { ...q.body };
      if (b.status && !EMP_STATUS.includes(b.status)) fail(400, 'Trạng thái không hợp lệ');
      if (b.branch_id !== undefined && b.branch_id !== '' && !q.scope.has(Number(b.branch_id), 'staff')) fail(403, 'Chi nhánh ngoài phạm vi của bạn');
      // Chuyển sang Đã nghỉ việc phải qua danh mục bàn giao (NS-25); ngoại lệ cần lý do (ghi nhật ký).
      if (b.status === 'resigned' && e.status !== 'resigned' && !db.get(`SELECT 1 FROM hr_offboardings WHERE employee_id = ? AND status = 'completed'`, e.id)
        && String(b.skip_offboarding_reason ?? '').trim().length < 5) fail(409, 'Cần hoàn tất danh mục bàn giao nghỉ việc trước khi chuyển sang Đã nghỉ việc', { field: 'status' });
      if (b.skip_offboarding_reason) q.audit('skip_offboarding', 'hr_employee', e.id, { reason: b.skip_offboarding_reason });
      // Kiểm tra như POST (TH-9)
      if (b.region !== undefined && !(q.legal.minimum_wage_monthly || {})[b.region]) fail(400, 'Vùng lương không hợp lệ');
      if (b.join_date !== undefined && !isDate(b.join_date)) fail(400, 'Ngày vào làm không hợp lệ (YYYY-MM-DD)');
      if (b.dob !== undefined && !isDate(b.dob)) fail(400, 'Ngày sinh không hợp lệ (YYYY-MM-DD)');
      if (b.resigned_at && !isDate(b.resigned_at)) fail(400, 'Ngày nghỉ việc không hợp lệ');
      if (b.user_id === '') b.user_id = null;
      if (b.user_id != null && b.user_id !== e.user_id) {
        if (!Number.isInteger(Number(b.user_id)) || !db.get('SELECT 1 FROM users WHERE id = ?', Number(b.user_id))) fail(400, 'Tài khoản người dùng không tồn tại');
        if (db.get('SELECT 1 FROM hr_employees WHERE user_id = ? AND id <> ?', Number(b.user_id), e.id)) fail(409, 'Tài khoản đã liên kết nhân viên khác');
      }
      if (b.resident !== undefined) b.resident = (b.resident === false || b.resident === 0 || b.resident === '0' || b.resident === 'false') ? 0 : 1;
      if (b.tax_code && b.tax_code !== e.tax_code && db.get('SELECT 1 FROM hr_employees WHERE tax_code_hash = bl_hash(?) AND id <> ?', b.tax_code, e.id)) fail(409, 'Mã số thuế đã tồn tại');
      if (b.national_id !== undefined) {
        if (!/^\d{9,12}$/.test(String(b.national_id))) fail(400, 'CCCD phải gồm 9-12 chữ số');
        const h = C.blindHash(b.national_id);
        if (db.get('SELECT 1 FROM hr_employees WHERE national_id_hash = ? AND id <> ?', h, e.id)) fail(409, 'CCCD đã tồn tại trong hồ sơ nhân viên');
      }
      db.tx(() => {
        for (const k of EMP_FIELDS) if (b[k] !== undefined && String(b[k] ?? '') !== String(e[k] ?? '')) {
          db.run(`UPDATE hr_employees SET ${k} = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`, b[k] === '' ? null : b[k], e.id);
          db.run('INSERT INTO hr_employee_history(employee_id, field, old_value, new_value, by_user) VALUES (?,?,?,?,?)', e.id, k,
            e[k] == null ? null : String(e[k]), b[k] == null ? null : String(b[k]), q.user.id);
        }
        if (b.national_id !== undefined) {
          db.run('UPDATE hr_employees SET national_id_enc = ?, national_id_hash = ? WHERE id = ?', C.encrypt(b.national_id), C.blindHash(b.national_id), e.id);
          db.run('INSERT INTO hr_employee_history(employee_id, field, old_value, new_value, by_user) VALUES (?,?,?,?,?)', e.id, 'national_id', '***', '***', q.user.id);
        }
      });
      q.audit('update', 'hr_employee', e.id, Object.keys(b)); return { ok: true };
    });

    // ---- Người phụ thuộc
    r.get('/api/hr/employees/:id/dependants', r.ANY, (q) => {
      const e = empOf(Number(q.params.id)); if (!canSee(q, e)) fail(403, 'Không có quyền');
      return db.all('SELECT id, employee_id, name, relation, tax_code, from_month, to_month FROM hr_dependants WHERE employee_id = ? ORDER BY id', e.id);
    });
    r.post('/api/hr/employees/:id/dependants', HR.concat('accountant'), (q) => {
      const e = empOf(Number(q.params.id)), b = q.body;
      if (!b.name || !/^\d{4}-\d{2}$/.test(b.from_month || '')) fail(400, 'Cần tên và tháng bắt đầu giảm trừ (YYYY-MM)');
      // Chỉ giảm trừ người phụ thuộc đã đăng ký đủ MST hoặc CCCD (TT 111/2013, quy tắc 05.json); hết hạn (to_month) thì tự ngừng tính.
      if (!String(b.tax_code || '').trim() && !String(b.national_id || '').trim()) fail(400, 'Người phụ thuộc cần mã số thuế hoặc số CCCD để được giảm trừ', { field: 'tax_code' });
      if (b.to_month && b.to_month < b.from_month) fail(400, 'Tháng kết thúc phải sau tháng bắt đầu');
      if (b.to_month && !/^\d{4}-\d{2}$/.test(b.to_month)) fail(400, 'Tháng kết thúc không hợp lệ');
      const { id } = db.run('INSERT INTO hr_dependants(employee_id, name, relation, tax_code, national_id_enc, from_month, to_month) VALUES (?,?,?,?,?,?,?)',
        e.id, b.name, b.relation || null, b.tax_code || null, C.encrypt(b.national_id), b.from_month, b.to_month || null);
      q.audit('create', 'hr_dependant', id, { employee_id: e.id }); return { id };
    });
    r.put('/api/hr/dependants/:id', HR.concat('accountant'), (q) => {
      const d = db.get('SELECT * FROM hr_dependants WHERE id = ?', Number(q.params.id)) || fail(404, 'Không thấy');
      if (q.body.to_month !== undefined) db.run('UPDATE hr_dependants SET to_month = ? WHERE id = ?', q.body.to_month || null, d.id);
      q.audit('update', 'hr_dependant', d.id, q.body); return { ok: true };
    });

    // ---- Chứng chỉ hành nghề (NS-03)
    const licStatus = (l, t = today()) => l.status === 'revoked' ? 'revoked' : (l.expires_at && l.expires_at.slice(0, 10) < t ? 'expired' : 'valid');
    const hasValidLicense = (empId, date = today()) => !!empId && db.all('SELECT * FROM hr_licenses WHERE employee_id = ?', empId).some(l => licStatus(l, date) === 'valid');
    r.get('/api/hr/employees/:id/licenses', r.ANY, (q) => {
      const e = empOf(Number(q.params.id)); if (!canSee(q, e)) fail(403, 'Không có quyền');
      return db.all('SELECT * FROM hr_licenses WHERE employee_id = ? ORDER BY id', e.id).map(l => ({ ...l, state: licStatus(l) }));
    });
    r.post('/api/hr/employees/:id/licenses', HR, (q) => {
      const e = empOf(Number(q.params.id)), b = q.body;
      if (!b.number || !b.type) fail(400, 'Thiếu loại hoặc số chứng chỉ');
      if (b.expires_at && !isDate(b.expires_at)) fail(400, 'Ngày hết hạn không hợp lệ');
      const { id } = db.run('INSERT INTO hr_licenses(employee_id, type, number, scope, issuer, issued_at, expires_at) VALUES (?,?,?,?,?,?,?)',
        e.id, b.type, b.number, b.scope || null, b.issuer || null, b.issued_at || null, b.expires_at || null);
      q.audit('create', 'hr_license', id, { employee_id: e.id }); return { id };
    });
    r.put('/api/hr/licenses/:id', HR, (q) => {
      const l = db.get('SELECT * FROM hr_licenses WHERE id = ?', Number(q.params.id)) || fail(404, 'Không thấy');
      for (const k of ['expires_at', 'status', 'scope', 'issuer']) if (q.body[k] !== undefined) {
        if (k === 'status' && !['active', 'revoked'].includes(q.body[k])) fail(400, 'Trạng thái không hợp lệ');
        db.run(`UPDATE hr_licenses SET ${k} = ? WHERE id = ?`, q.body[k] || null, l.id);
      }
      q.audit('update', 'hr_license', l.id, q.body); return { ok: true };
    });
    // Danh sách sắp hết hạn trong N ngày (mặc định 90); tier = mốc cảnh báo 90/60/30/7 nhỏ nhất còn bao trùm.
    r.get('/api/hr/licenses/expiring', VIEW, (q) => {
      const n = Math.min(Number(q.query.days) || 90, 3650), t = today(), lim = addDays(t, n);
      return db.all(`SELECT l.*, e.full_name, e.code FROM hr_licenses l JOIN hr_employees e ON e.id = l.employee_id
        WHERE l.status = 'active' AND l.expires_at IS NOT NULL AND substr(l.expires_at,1,10) <= ? AND e.status <> 'resigned' ORDER BY l.expires_at`, lim)
        .map(l => { const d = daysBetween(t, l.expires_at.slice(0, 10)); return { ...l, days_left: d, state: d < 0 ? 'expired' : 'valid', tier: d < 0 ? 0 : ([7, 30, 60, 90].find(x => d <= x) ?? null) }; });
    });
    r.get('/api/hr/doctors/available', r.ANY, () => {   // nguồn cho lịch hẹn: chỉ bác sĩ có chứng chỉ còn hiệu lực
      return db.all(`SELECT e.id, e.user_id, e.full_name FROM hr_employees e WHERE e.status <> 'resigned' AND e.user_id IS NOT NULL`)
        .filter(e => hasValidLicense(e.id) && db.get(`SELECT 1 FROM users WHERE id = ? AND active = 1 AND (',' || roles || ',') LIKE '%,doctor,%'`, e.user_id));
    });

    // ================= NS-04 Hợp đồng =================
    r.get('/api/hr/contracts', HR.concat('accountant'), (q) => {
      q.audit('list', 'hr_contract', null);
      return db.all(`SELECT c.*, e.full_name, e.code FROM hr_contracts c JOIN hr_employees e ON e.id = c.employee_id
        WHERE (? IS NULL OR c.employee_id = ?) ORDER BY c.id DESC LIMIT 500`, q.query.employee_id ?? null, q.query.employee_id ?? null)
        .map(c => ({ ...c, days_to_end: c.end_date && c.status === 'active' ? daysBetween(today(), c.end_date.slice(0, 10)) : null }))
        .map(c => q.user.can('hr.salary.view') ? c : { ...c, base_salary: null, insurance_salary: null, allowances_json: null, salary_hidden: true });   // chỉ người có quyền xem lương mới thấy mức lương
    });
    const createContract = (q) => {
      const b = q.body, e = empOf(Number(b.employee_id));
      if (!['probation', 'fixed', 'indefinite', 'service'].includes(b.type)) fail(400, 'Loại hợp đồng không hợp lệ');
      if (!isDate(b.start_date)) fail(400, 'Ngày hiệu lực không hợp lệ');
      const base = Number(b.base_salary);
      if (!Number.isInteger(base) || base <= 0) fail(400, 'Lương cơ bản phải là số nguyên dương (VND)');
      const labor = q.legal.labor || {};
      if (b.type !== 'service') {
        const mw = Number((q.legal.minimum_wage_monthly || {})[e.region]);
        if (!mw) fail(500, 'Thiếu tham số lương tối thiểu vùng trong cấu hình pháp lý');
        if (base < mw) fail(400, `Lương trên hợp đồng (${money(base)}) thấp hơn lương tối thiểu vùng ${e.region} (${money(mw)})`);
      }
      if (b.type === 'indefinite' && b.end_date) fail(400, 'Hợp đồng không xác định thời hạn không có ngày hết hạn');
      if (b.type !== 'indefinite') {
        if (!isDate(b.end_date)) fail(400, 'Cần ngày hết hạn');
        if (b.end_date < b.start_date) fail(400, 'Ngày hết hạn trước ngày hiệu lực');
      }
      if (b.type === 'fixed') {
        const maxM = lk(q.legal, 'labor.fixed_term_max_months', 36);
        if (b.end_date > addMonths(b.start_date, maxM)) fail(400, `Hợp đồng xác định thời hạn tối đa ${maxM} tháng`);
        const maxFixed = lk(q.legal, 'labor.fixed_term_max_count', 2);
        const n = db.get(`SELECT COUNT(*) n FROM hr_contracts WHERE employee_id = ? AND type = 'fixed'`, e.id).n;
        if (n >= maxFixed) fail(409, `Đã ký ${n} hợp đồng xác định thời hạn; lần tiếp theo phải là không xác định thời hạn (Bộ luật Lao động 2019, điều 20)`);
      }
      if (b.type === 'probation') {
        const lvl = b.probation_level || 'university';
        const limits = { ...PROBATION_MAX, ...lk(q.legal, 'labor.probation_max_days', {}) };
        if (!(lvl in limits)) fail(400, 'Mức thử việc không hợp lệ');
        if (daysBetween(b.start_date, b.end_date) + 1 > limits[lvl]) fail(400, `Thử việc tối đa ${limits[lvl]} ngày với nhóm ${lvl}`);
        if (db.get(`SELECT 1 FROM hr_contracts WHERE employee_id = ? AND type = 'probation' AND status <> 'terminated'`, e.id)) fail(409, 'Chỉ được thử việc một lần cho một công việc');
      }
      const ins = b.insurance_salary == null ? base : Number(b.insurance_salary);
      if (!Number.isInteger(ins) || ins < 0) fail(400, 'Lương đóng BHXH không hợp lệ');
      const allowances = JSON.stringify([].concat(b.allowances || []).map(a => ({ name: String(a.name), amount: Math.round(Number(a.amount) || 0),
        taxable: a.taxable !== false, tax_exempt_max: a.tax_exempt_max ?? null })));
      const id = (() => {   // không tự mở giao dịch: route bọc db.tx, chuyển ứng viên thành nhân viên dùng chung
        db.run(`UPDATE hr_contracts SET status = 'ended' WHERE employee_id = ? AND status = 'active' AND (end_date IS NULL OR end_date < ? OR type = 'probation')`, e.id, b.start_date);
        const num = b.number || `HD${new Date().getFullYear()}-${String(e.id).padStart(4, '0')}-${Date.now().toString(36)}`;
        return db.run(`INSERT INTO hr_contracts(employee_id, number, type, start_date, end_date, position, base_salary, insurance_salary, allowances_json, created_by)
          VALUES (?,?,?,?,?,?,?,?,?,?)`, e.id, num, b.type, b.start_date, b.end_date || null, b.position || e.position, base, ins, allowances, q.user.id).id;
      })();
      q.audit('create', 'hr_contract', id, { employee_id: e.id, type: b.type, base_salary: base }); return { id };
    };
    r.post('/api/hr/contracts', HR, (q) => db.tx(() => createContract(q)));
    r.post('/api/hr/contracts/:id/terminate', HR, (q) => {
      const c = db.get('SELECT * FROM hr_contracts WHERE id = ?', Number(q.params.id)) || fail(404, 'Không thấy hợp đồng');
      if (!q.body.reason) fail(400, 'Cần ghi lý do chấm dứt');
      if (c.status !== 'active') fail(409, 'Hợp đồng không còn hiệu lực');
      db.run(`UPDATE hr_contracts SET status = 'terminated', terminated_at = ?, terminated_reason = ? WHERE id = ?`, q.body.date || today(), q.body.reason, c.id);
      q.audit('terminate', 'hr_contract', c.id, { reason: q.body.reason }); return { ok: true };
    });

    // ================= NS-06/07 Xếp ca, lịch bác sĩ =================
    const shiftHours = (s) => { const a = toMin(s.start_time); let b = toMin(s.end_time); if (b <= a) b += 1440; return (b - a) / 60; };
    r.get('/api/hr/shifts', SHIFT_VIEW, (q) => {
      const { from = '0000-00-00', to = '9999-12-31', kind, employee_id } = q.query;
      return db.all(`SELECT s.*, e.full_name FROM hr_shifts s JOIN hr_employees e ON e.id = s.employee_id
        WHERE s.work_date >= ? AND s.work_date <= ? AND s.status = 'active' AND (s.published = 1 OR ?) AND (? IS NULL OR s.kind = ?) AND (? IS NULL OR s.employee_id = ?)
        ORDER BY s.work_date, s.start_time LIMIT 3000`, from, to, priv(q, HR) ? 1 : 0, kind ?? null, kind ?? null, employee_id ?? null, employee_id ?? null);
    });
    r.post('/api/hr/shifts', HR, (q) => {
      const b = { ...q.body }, e = empOf(Number(b.employee_id));
      const def = b.def_id ? db.get('SELECT * FROM hr_shift_defs WHERE id = ? AND active = 1', Number(b.def_id)) || fail(404, 'Không thấy ca mẫu') : null;
      if (def) { b.start_time = def.start_time; b.end_time = def.end_time; b.name = b.name || def.name; b.kind = b.kind || def.kind; }
      if (!isDate(b.work_date) || !/^\d{2}:\d{2}$/.test(b.start_time || '') || !/^\d{2}:\d{2}$/.test(b.end_time || '')) fail(400, 'Ngày/giờ ca không hợp lệ');
      const kind = ['doctor', 'technician'].includes(b.kind) ? b.kind : 'office';   // doctor/technician cần chứng chỉ hành nghề [C: KTV y theo Luật KCB 2023]
      const s = { start_time: b.start_time, end_time: b.end_time };
      if (shiftHours(s) > 12) fail(400, 'Một ca tối đa 12 giờ');
      if (e.status === 'resigned') fail(409, 'Nhân viên đã nghỉ việc');
      // Xếp ca liên khu vực: địa điểm làm việc phải thuộc phạm vi 'staff' (khu vực của mình hoặc khu vực liên kết phần Nhân sự; không bắc cầu).
      const site = Number(b.branch_id) || e.branch_id || 1;
      if (!q.scope.has(site, 'staff')) fail(403, 'Chi nhánh làm việc thuộc khu vực chưa liên kết phần Nhân sự với bạn');
      if (kind !== 'office' && !hasValidLicense(e.id, b.work_date)) fail(409, (kind === 'doctor' ? 'Bác sĩ' : 'Kỹ thuật viên') + ' không có chứng chỉ hành nghề còn hiệu lực, không được xếp lịch');
      const leave = db.get(`SELECT 1 FROM hr_leaves WHERE employee_id = ? AND status = 'approved' AND from_date <= ? AND to_date >= ?`, e.id, b.work_date, b.work_date);
      if (leave) fail(409, 'Nhân viên đang nghỉ phép ngày này');
      const same = db.all(`SELECT * FROM hr_shifts WHERE employee_id = ? AND work_date = ? AND status = 'active'`, e.id, b.work_date);
      const a1 = toMin(b.start_time), b1 = toMin(b.end_time) <= a1 ? toMin(b.end_time) + 1440 : toMin(b.end_time);
      for (const x of same) {
        const a2 = toMin(x.start_time), b2 = toMin(x.end_time) <= a2 ? toMin(x.end_time) + 1440 : toMin(x.end_time);
        if (a1 < b2 && a2 < b1) fail(409, `Trùng ca ${x.start_time}-${x.end_time} của cùng nhân viên`);
      }
      if (kind === 'doctor' && b.room) {
        for (const x of db.all(`SELECT * FROM hr_shifts WHERE room = ? AND work_date = ? AND status = 'active' AND kind = 'doctor'`, b.room, b.work_date)) {
          const a2 = toMin(x.start_time), b2 = toMin(x.end_time);
          if (a1 < b2 && a2 < b1) fail(409, `Phòng ${b.room} đã có lịch ${x.start_time}-${x.end_time}`);
        }
      }
      const wd = new Date(dms(b.work_date)).getUTCDay(), monday = addDays(b.work_date, -((wd + 6) % 7));
      const week = db.all(`SELECT * FROM hr_shifts WHERE employee_id = ? AND work_date >= ? AND work_date <= ? AND status = 'active'`, e.id, monday, addDays(monday, 6));
      const maxWeek = lk(q.legal, 'labor.max_weekly_hours', 48);
      if (week.reduce((t, x) => t + shiftHours(x), 0) + shiftHours(s) > maxWeek) fail(409, `Vượt ${maxWeek} giờ/tuần`);
      const { id } = db.run('INSERT INTO hr_shifts(employee_id, work_date, start_time, end_time, name, kind, room, max_patients, created_by, def_id, branch_id) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
        e.id, b.work_date, b.start_time, b.end_time, b.name || null, kind, b.room || null, b.max_patients ?? null, q.user.id, def?.id ?? null, site);
      q.audit('create', 'hr_shift', id, { employee_id: e.id, work_date: b.work_date });
      // Lịch hẹn bị ảnh hưởng chỉ được liệt kê khi huỷ ca (xem DELETE).
      return { id };
    });
    r.del('/api/hr/shifts/:id', HR, (q) => {
      const s = db.get('SELECT * FROM hr_shifts WHERE id = ?', Number(q.params.id)) || fail(404, 'Không thấy ca');
      empOf(s.employee_id);
      db.run(`UPDATE hr_shifts SET status = 'cancelled' WHERE id = ?`, s.id);
      const aff = s.kind === 'doctor' ? H.affectedBy(s) : { visits: [], appointments: [] };
      q.audit('cancel', 'hr_shift', s.id, { affected_visits: aff.visits.length, affected_appointments: aff.appointments.length });
      return { ok: true, affected_visits: aff.visits, affected_appointments: aff.appointments };
    });

    // ================= NS-10/11/12 Chấm công, nghỉ phép, tăng ca =================
    const targetEmp = (q) => {      // nhân viên tự thao tác cho mình; HR thao tác cho người khác
      if (q.body.employee_id && priv(q, HR) && Number(q.body.employee_id) !== myEmp(q)?.id) return empOf(Number(q.body.employee_id));
      return myEmp(q) || fail(404, 'Tài khoản chưa liên kết hồ sơ nhân viên');
    };
    r.post('/api/hr/attendance/check', r.ANY, (q) => {   // tự chấm công (giờ máy chủ)
      const e = myEmp(q) || fail(404, 'Tài khoản chưa liên kết hồ sơ nhân viên');
      const now = new Date(), res = H.applyPunch(e, now.toLocaleDateString('sv-SE') + 'T' + now.toLocaleTimeString('sv-SE'), 'self', q.user.id, q.legal);
      q.audit(res.type === 'out' ? 'check_out' : 'check_in', 'hr_attendance', e.id); return res;
    });
    r.post('/api/hr/attendance', HR, (q) => {       // ghi/điều chỉnh công thủ công (cần lý do)
      const b = q.body, e = empOf(Number(b.employee_id));
      if (!isDate(b.work_date)) fail(400, 'Ngày không hợp lệ');
      if (!b.note) fail(400, 'Cần ghi lý do');
      const dv = b.day_value == null ? 1 : Number(b.day_value);
      if (![0, 0.5, 1].includes(dv)) fail(400, 'Ngày công chỉ nhận 0, 0.5 hoặc 1');
      const per = db.get(`SELECT status FROM hr_pay_periods WHERE from_date <= ? AND to_date >= ?`, b.work_date, b.work_date);
      if (per?.status === 'locked') fail(409, 'Kỳ lương đã khóa, không sửa công');
      H.checkTimesheetOpen(b.work_date);
      const old = db.get('SELECT * FROM hr_attendance WHERE employee_id = ? AND work_date = ?', e.id, b.work_date);
      db.tx(() => {
        db.run(`INSERT INTO hr_attendance(employee_id, work_date, check_in, check_out, day_value, source, note, by_user, late_min) VALUES (?,?,?,?,?,?,?,?,?)
          ON CONFLICT(employee_id, work_date) DO UPDATE SET check_in = excluded.check_in, check_out = excluded.check_out, day_value = excluded.day_value, note = excluded.note, by_user = excluded.by_user, source = excluded.source, late_min = excluded.late_min`,
          e.id, b.work_date, b.check_in || null, b.check_out || null, dv, 'manual', b.note, q.user.id, H.setLate(e.id, b.work_date, b.check_in, q.legal));
        H.logAttendance(e.id, b.work_date, old, { check_in: b.check_in, check_out: b.check_out, day_value: dv, source: 'manual' }, b.note, q.user.id);
      });
      q.audit('set', 'hr_attendance', e.id, { date: b.work_date, day_value: dv }); return { ok: true };
    });
    r.get('/api/hr/attendance', r.ANY, (q) => {
      const me = myEmp(q);
      let id = q.query.employee_id ? Number(q.query.employee_id) : me?.id;
      if (!id) return [];
      if (id !== me?.id && !priv(q, VIEW)) fail(403, 'Không có quyền');
      if (id !== me?.id) empOf(id);   // ngoài phạm vi khu vực: 403
      const { from = '0000-00-00', to = '9999-12-31' } = q.query;
      return db.all('SELECT * FROM hr_attendance WHERE employee_id = ? AND work_date >= ? AND work_date <= ? ORDER BY work_date', id, from, to);
    });

    const leaveQuota = (e, year, legal) => {
      const L = legal.leave || {};
      const years = Math.floor(daysBetween(e.join_date, `${year}-12-31`) / 365.25);
      return Number(L.annual_days_base ?? 12) + Math.max(0, Math.floor(years / 5)) * Number(L.extra_day_per_5_years ?? 1);
    };
    const leaveUsed = (empId, year, exceptId = 0) => db.get(`SELECT COALESCE(SUM(days),0) d FROM hr_leaves WHERE employee_id = ? AND type = 'annual'
      AND status IN ('approved','pending') AND substr(from_date,1,4) = ? AND id <> ?`, empId, String(year), exceptId).d;
    r.get('/api/hr/leaves/balance', r.ANY, (q) => {
      const e = q.query.employee_id && priv(q, VIEW) ? empOf(Number(q.query.employee_id)) : (myEmp(q) || fail(404, 'Chưa liên kết hồ sơ nhân viên'));
      const y = Number(q.query.year) || new Date().getFullYear(), quota = leaveQuota(e, y, q.legal), used = leaveUsed(e.id, y);
      return { year: y, quota, used, remaining: quota - used };
    });
    r.get('/api/hr/leaves', r.ANY, (q) => {
      const me = myEmp(q);
      if (priv(q, HR)) return db.all(`SELECT l.*, e.full_name FROM hr_leaves l JOIN hr_employees e ON e.id = l.employee_id WHERE (? IS NULL OR l.status = ?) ORDER BY l.id DESC LIMIT 500`, q.query.status ?? null, q.query.status ?? null);
      return me ? db.all('SELECT * FROM hr_leaves WHERE employee_id = ? ORDER BY id DESC', me.id) : [];
    });
    r.post('/api/hr/leaves', r.ANY, (q) => {
      const b = q.body, e = targetEmp(q);
      if (!['annual', 'sick', 'unpaid', 'wedding', 'funeral', 'other', 'comp'].includes(b.type)) fail(400, 'Loại nghỉ không hợp lệ');
      if (!isDate(b.from_date) || !isDate(b.to_date) || b.to_date < b.from_date) fail(400, 'Khoảng ngày nghỉ không hợp lệ');
      const workDates = eachDay(b.from_date, b.to_date).filter(d => !isSunday(d));
      const days = b.days != null ? Number(b.days) : workDates.length;
      if (!(days > 0)) fail(400, 'Số ngày nghỉ không hợp lệ');
      if (db.get(`SELECT 1 FROM hr_leaves WHERE employee_id = ? AND status IN ('pending','approved') AND from_date <= ? AND to_date >= ?`, e.id, b.to_date, b.from_date)) fail(409, 'Trùng đơn nghỉ khác');
      if (b.type === 'comp' && days * 8 > H.compBalance(e.id)) fail(400, `Không đủ giờ nghỉ bù (còn ${H.compBalance(e.id)} giờ)`);
      let converted = null;
      if (b.type === 'annual') {
        const y = Number(b.from_date.slice(0, 4)), left = leaveQuota(e, y, q.legal) - leaveUsed(e.id, y);
        if (days > left) {
          // Cấu hình hr.leave_overflow: 'reject' (mặc định) chặn đơn; 'unpaid' tự chuyển phần vượt quỹ sang nghỉ không lương.
          const policy = lk(q.legal, 'hr.leave_overflow', 'reject');
          if (policy !== 'unpaid' && b.convert_unpaid !== true) fail(400, `Vượt quỹ phép năm (còn ${left} ngày); hãy xin nghỉ không lương hoặc chọn chuyển phần vượt sang nghỉ không lương`, { remaining: left });
          if (b.days == null && left >= 1) {   // tách đơn: phần trong quỹ nghỉ phép năm, phần vượt nghỉ không lương
            const keep = Math.floor(left), a = workDates[keep - 1], rest = workDates[keep];
            const i1 = db.run('INSERT INTO hr_leaves(employee_id, type, from_date, to_date, days, reason) VALUES (?,?,?,?,?,?)', e.id, 'annual', b.from_date, a, keep, b.reason || null).id;
            const i2 = db.run('INSERT INTO hr_leaves(employee_id, type, from_date, to_date, days, reason, note) VALUES (?,?,?,?,?,?,?)', e.id, 'unpaid', rest, b.to_date, days - keep, b.reason || null, 'Phần vượt quỹ phép năm, chuyển nghỉ không lương').id;
            q.audit('create', 'hr_leave', i1, { employee_id: e.id, split: i2 });
            return { id: i1, ids: [i1, i2], converted_unpaid_days: days - keep, warning: `Vượt quỹ phép: ${days - keep} ngày chuyển nghỉ không lương` };
          }
          b.type = 'unpaid'; converted = `Hết quỹ phép năm: đơn chuyển nghỉ không lương`;
        }
      }
      const { id } = db.run('INSERT INTO hr_leaves(employee_id, type, from_date, to_date, days, reason, note) VALUES (?,?,?,?,?,?,?)', e.id, b.type, b.from_date, b.to_date, days, b.reason || null, converted);
      q.audit('create', 'hr_leave', id, { employee_id: e.id }); return converted ? { id, converted_unpaid_days: days, warning: converted } : { id };
    });
    const decide = (table, label) => (q) => {
      const row = db.get(`SELECT * FROM ${table} WHERE id = ?`, Number(q.params.id)) || fail(404, 'Không thấy đơn');
      if (row.status !== 'pending') fail(409, 'Đơn đã được xử lý');
      const st = q.body.approve === false ? 'rejected' : 'approved';
      if (table === 'hr_overtime' && st === 'approved' && !row.consent_at) fail(409, 'Chưa có xác nhận đồng ý làm thêm giờ của người lao động');
      const e = empOf(row.employee_id);
      if (e.user_id === q.user.id) fail(403, 'Không tự duyệt đơn của chính mình');
      db.run(`UPDATE ${table} SET status = ?, decided_by = ? ${table === 'hr_leaves' ? ', decided_at = CURRENT_TIMESTAMP' : ''} WHERE id = ?`, st, q.user.id, row.id);
      let aff = { visits: [], appointments: [] };
      if (table === 'hr_leaves' && st === 'approved') aff = H.affectedByLeave(e, row.from_date, row.to_date);
      H.notify(e.user_id, `Đơn ${table === 'hr_leaves' ? 'nghỉ phép' : 'tăng ca'} ngày ${row.from_date || row.work_date} đã ${st === 'approved' ? 'được duyệt' : 'bị từ chối'}`, null, 'hr_attendance');
      q.audit(st, label, row.id); return { ok: true, status: st, affected_visits: aff.visits, affected_appointments: aff.appointments };
    };
    r.post('/api/hr/leaves/:id/decide', HR, decide('hr_leaves', 'hr_leave'));

    const otUsed = (empId, from, to, exceptId = 0) => db.get(`SELECT COALESCE(SUM(hours),0) h FROM hr_overtime WHERE employee_id = ? AND status IN ('pending','approved')
      AND work_date >= ? AND work_date <= ? AND id <> ?`, empId, from, to, exceptId).h;
    r.post('/api/hr/overtime', r.ANY, (q) => {
      const b = q.body, e = targetEmp(q), ot = q.legal.overtime || {};
      if (!isDate(b.work_date)) fail(400, 'Ngày không hợp lệ');
      const h = Number(b.hours); if (!(h > 0 && h <= 12)) fail(400, 'Số giờ tăng ca không hợp lệ');
      if (!['weekday', 'weekly_off', 'holiday'].includes(b.day_type)) fail(400, 'Loại ngày không hợp lệ');
      if (b.settle !== undefined && !['pay', 'comp'].includes(b.settle)) fail(400, 'Hình thức phải là pay (trả tiền) hoặc comp (nghỉ bù)');
      if (H.isHoliday(b.work_date)) b.day_type = 'holiday';   // danh mục ngày lễ quyết định hệ số
      if (b.night) lk(q.legal, 'overtime.night_extra_ot_pct', 0.2);   // khóa phụ cấp làm thêm ban đêm; thiếu thì hiện ở legal-missing
      const ym = b.work_date.slice(0, 7), y = b.work_date.slice(0, 4);
      // Người lao động phải đồng ý làm thêm giờ (BLLĐ 2019 Đ107 khoản 2 điểm a); lưu thời điểm đồng ý.
      if (b.consent !== true) fail(400, 'Cần xác nhận người lao động đồng ý làm thêm giờ');
      const maxM = Number(lk(q.legal, 'overtime.max_hours_month', 40)), maxY = Number(lk(q.legal, 'overtime.max_hours_year', 200));
      const maxD = Number(lk(q.legal, 'overtime.max_total_hours_day', 12));
      if (otUsed(e.id, ym + '-01', ym + '-31') + h > maxM) fail(400, `Vượt giới hạn tăng ca ${maxM} giờ/tháng`);
      if (otUsed(e.id, y + '-01-01', y + '-12-31') + h > maxY) fail(400, `Vượt giới hạn tăng ca ${maxY} giờ/năm`);
      // Tổng giờ trong ngày = giờ làm việc bình thường (ca đã xếp, chỉ ngày thường) + tăng ca đã đăng ký cùng ngày + giờ này.
      const normalH = b.day_type === 'weekday'
        ? db.all(`SELECT start_time, end_time FROM hr_shifts WHERE employee_id = ? AND work_date = ? AND status = 'active'`, e.id, b.work_date).reduce((t, s) => t + shiftHours(s), 0) : 0;
      const dayTotal = normalH + otUsed(e.id, b.work_date, b.work_date) + h;
      if (dayTotal > maxD) fail(400, `Tổng giờ làm trong ngày (${dayTotal}) vượt ${maxD} giờ`);
      const { id } = db.run('INSERT INTO hr_overtime(employee_id, work_date, hours, day_type, night, reason, consent_at, consent_by, settle) VALUES (?,?,?,?,?,?,CURRENT_TIMESTAMP,?,?)',
        e.id, b.work_date, h, b.day_type, b.night ? 1 : 0, b.reason || null, q.user.id, b.settle || 'pay');
      const used = otUsed(e.id, ym + '-01', ym + '-31');
      q.audit('create', 'hr_overtime', id, { employee_id: e.id, hours: h });
      return { id, month_hours: used, warning: used >= 0.9 * maxM ? 'Gần ngưỡng tăng ca tháng (>=90%)' : null };
    });
    r.get('/api/hr/overtime', r.ANY, (q) => {
      const me = myEmp(q);
      if (priv(q, HR)) return db.all(`SELECT o.*, e.full_name FROM hr_overtime o JOIN hr_employees e ON e.id = o.employee_id ORDER BY o.id DESC LIMIT 500`);
      return me ? db.all('SELECT * FROM hr_overtime WHERE employee_id = ? ORDER BY id DESC', me.id) : [];
    });
    r.post('/api/hr/overtime/:id/decide', HR, decide('hr_overtime', 'hr_overtime'));

    // ================= NS-19/20 Kỳ lương =================
    const period = (id) => db.get('SELECT * FROM hr_pay_periods WHERE id = ?', id) || fail(404, 'Không thấy kỳ lương');
    r.get('/api/hr/payroll/periods', PAY, () => db.all('SELECT * FROM hr_pay_periods ORDER BY month DESC'));
    r.post('/api/hr/payroll/periods', PAY, (q) => {
      const b = q.body;
      if (!/^\d{4}-\d{2}$/.test(b.month || '')) fail(400, 'Tháng không hợp lệ (YYYY-MM)');
      if (db.get('SELECT 1 FROM hr_pay_periods WHERE month = ?', b.month)) fail(409, 'Kỳ lương tháng này đã tồn tại');
      const from = b.from_date || b.month + '-01', to = b.to_date || addDays(addMonths(b.month + '-01', 1), -1);
      if (!isDate(from) || !isDate(to) || to < from) fail(400, 'Khoảng ngày kỳ lương không hợp lệ');
      const std = Number(b.standard_days ?? lk(q.legal, 'hr.standard_days', 26));
      if (!(std > 0 && std <= 31)) fail(400, 'Ngày công chuẩn không hợp lệ');
      const { id } = db.run('INSERT INTO hr_pay_periods(month, from_date, to_date, standard_days, created_by) VALUES (?,?,?,?,?)', b.month, from, to, std, q.user.id);
      q.audit('create', 'hr_pay_period', id, { month: b.month }); return { id };
    });
    // Tính (hoặc tính lại) bản nháp. Cùng dữ liệu cho cùng kết quả.
    r.post('/api/hr/payroll/periods/:id/calculate', PAY, (q) => {
      const p = period(Number(q.params.id));
      if (p.status === 'locked') fail(409, 'Kỳ lương đã khóa');
      const legal = q.legal, skipped = [], out = [];
      // Phạm vi khu vực: chỉ tính (và xóa bản nháp cũ của) nhân viên trong phạm vi 'staff'; chủ/kế toán có thể lọc thêm region_id.
      const sc = q.scope.sql('branch_id', 'staff'), rg = H.regionFilter(q, 'branch_id', q.body.region_id);
      const rgSql = rg.sql ? 'AND ' + rg.sql : '';
      db.tx(() => {
        db.run(`DELETE FROM hr_payslips WHERE period_id = ? AND employee_id IN (SELECT id FROM hr_employees WHERE ${sc.sql} ${rgSql})`, p.id, ...sc.params, ...rg.params);
        db.run('UPDATE hr_pay_periods SET reviewed_by = NULL, reviewed_at = NULL WHERE id = ?', p.id);   // tính lại thì duyệt cấp 1 phải làm lại
        const prev = db.get(`SELECT id FROM hr_pay_periods WHERE month < ? ORDER BY month DESC LIMIT 1`, p.month);
        for (const e of db.all(`SELECT * FROM hr_employees WHERE (status <> 'resigned' OR substr(resigned_at,1,7) >= ?) AND ${sc.sql} ${rgSql} ORDER BY id`, p.month, ...sc.params, ...rg.params)) {
          const bi = H.buildInput(e, p, legal);
          if (bi.skip) { skipped.push({ employee_id: e.id, name: e.full_name, reason: bi.skip }); continue; }
          const slip = calc.calcPayslip(bi.inp, legal);
          const warnings = [...bi.warnings];
          if (slip.negative) warnings.push('Thực lĩnh âm');
          const pv = prev && db.get('SELECT net FROM hr_payslips WHERE period_id = ? AND employee_id = ?', prev.id, e.id);
          if (pv && pv.net > 0 && Math.abs(slip.net - pv.net) / pv.net > 0.3) warnings.push('Lệch trên 30% so với kỳ trước');
          const data = { employee: { id: e.id, code: e.code, name: e.full_name, position: e.position, department: e.department, bank_account: maskBank(e.bank_account), bank_name: e.bank_name },   // B-4: phiếu chỉ giữ số che; số đầy đủ đọc từ hr_employees (H.bankOf)
            month: p.month, contract_id: bi.contract.id, contract_type: bi.contract.type, contract_number: bi.contract.number, input: bi.inp, ...slip, ...bi.extra, commission_base: bi.commissionBase, warnings };
          db.run('INSERT INTO hr_payslips(period_id, employee_id, data_json, gross, net) VALUES (?,?,?,?,?)', p.id, e.id, JSON.stringify(data), slip.gross, slip.net);
          out.push({ employee_id: e.id, name: e.full_name, gross: slip.gross, net: slip.net, warnings });
        }
        db.run('UPDATE hr_pay_periods SET params_json = ? WHERE id = ?', JSON.stringify({ calculated_at: new Date().toISOString(), legal_updated_at: legal.updated_at ?? null, legal_verified: legal.verified ?? null }), p.id);
      });
      q.audit('calculate', 'hr_pay_period', p.id, { count: out.length }); return { slips: out, skipped, total_net: out.reduce((s, x) => s + x.net, 0) };
    });
    // Chốt kỳ (duyệt cấp cuối). Kỳ có phiếu của nhân viên ngoài phạm vi thì người gọi không chốt được (chỉ chủ/người có phạm vi đủ).
    // Hai cấp: kế toán duyệt cấp 1 (POST .../review), người khác (không phải người lập, không phải người duyệt cấp 1) chốt; tắt được bằng PUT /api/hr/payroll/settings.
    r.post('/api/hr/payroll/periods/:id/lock', LOCK, (q) => {
      const p = period(Number(q.params.id));
      if (p.status === 'locked') fail(409, 'Kỳ lương đã khóa');
      const n = db.get('SELECT COUNT(*) n FROM hr_payslips WHERE period_id = ?', p.id).n;
      if (!n) fail(400, 'Chưa tính lương cho kỳ này');
      const sc = q.scope.sql('e.branch_id', 'staff');
      const outside = db.get(`SELECT COUNT(*) n FROM hr_payslips s JOIN hr_employees e ON e.id = s.employee_id WHERE s.period_id = ? AND NOT (${sc.sql})`, p.id, ...sc.params).n;
      if (outside) fail(403, `Kỳ lương có ${outside} phiếu của nhân viên ngoài phạm vi khu vực của bạn, không thể chốt`);
      if (H.twoLevel()) {
        if (!p.reviewed_by) fail(409, 'Cần duyệt cấp 1 (kế toán) trước khi chốt kỳ lương');
        if (p.created_by === q.user.id) fail(403, 'Người lập kỳ lương không được là người duyệt cuối');
        if (p.reviewed_by === q.user.id) fail(403, 'Người duyệt cấp 1 không được là người duyệt cuối');
      }
      db.run(`UPDATE hr_pay_periods SET status = 'locked', locked_by = ?, locked_at = CURRENT_TIMESTAMP WHERE id = ?`, q.user.id, p.id);
      H.onLock(p);
      q.audit('lock', 'hr_pay_period', p.id, { slips: n, reviewed_by: p.reviewed_by, created_by: p.created_by }); return { ok: true };
    });
    r.get('/api/hr/payroll/periods/:id/slips', PAY, (q) => {
      const p = period(Number(q.params.id));
      q.audit('view', 'hr_payroll', p.id);
      return { period: p, slips: H.slipsInScope(q, p.id) };
    });
    // Nhân viên: chỉ phiếu lương của chính mình, chỉ khi kỳ đã khóa/duyệt.
    r.get('/api/hr/payslips/mine', r.ANY, (q) => {
      const me = myEmp(q); if (!me) return [];
      q.audit('view', 'hr_payslip', me.id);
      return db.all(`SELECT s.id, p.month, s.gross, s.net FROM hr_payslips s JOIN hr_pay_periods p ON p.id = s.period_id
        WHERE s.employee_id = ? AND p.status = 'locked' ORDER BY p.month DESC`, me.id);
    });
    const loadSlip = (q) => {
      const s = db.get('SELECT s.*, p.status pstatus FROM hr_payslips s JOIN hr_pay_periods p ON p.id = s.period_id WHERE s.id = ?', Number(q.params.id)) || fail(404, 'Không thấy phiếu lương');
      const e = empOf(s.employee_id);
      if (!priv(q, PAY)) {
        if (e.user_id !== q.user.id) fail(403, 'Không có quyền');
        if (s.pstatus !== 'locked') fail(403, 'Kỳ lương chưa được chốt');
      }
      q.audit('view', 'hr_payslip', s.id); return { s, d: JSON.parse(s.data_json) };
    };
    r.get('/api/hr/payslips/:id', r.ANY, (q) => { const { s, d } = loadSlip(q); return { id: s.id, ...d }; });
    r.get('/api/hr/payslips/:id/print', r.ANY, (q) => {
      const { s, d } = loadSlip(q);
      const I = d.input || {}, ins = d.insurance.employee, row = (a, b, cls = '') => `<tr class="${cls}"><td>${esc(a)}</td><td class="n">${esc(money(b))}</td></tr>`;
      const sec = (t) => `<tr class="sec"><th colspan="2">${esc(t)}</th></tr>`;
      const adjOf = (k) => (d.adjustments || []).filter(x => x.kind === k);
      const daysLabel = d.salary_segments ? ' (đổi lương giữa kỳ: ' + d.salary_segments.map(x => `${x.days} ngày × ${money(x.base)}`).join(' + ') + ')' : '';
      const html = `<!doctype html><html lang="vi"><meta charset="utf-8"><title>Phiếu lương ${esc(d.month)} - ${esc(d.employee.name)}</title>
<style>body{font-family:Arial,sans-serif;max-width:720px;margin:20px auto;color:#111}h2{text-align:center;margin:0 0 4px}.sub{text-align:center;color:#555;margin:0 0 12px}
table{width:100%;border-collapse:collapse}td,th{border-bottom:1px solid #ccc;padding:5px 6px;text-align:left}td.n{text-align:right;white-space:nowrap}
tr.sec th{background:#eee}tr.tot td{font-weight:bold;border-top:2px solid #333}tr.net td{font-weight:bold;font-size:1.15em;background:#f4f4f4}tr.sub td{color:#555;font-size:.92em;padding-left:18px}
.info td{border:0;padding:2px 6px}.sig{display:flex;justify-content:space-between;margin-top:40px;text-align:center}.warn{color:#a40}@media print{.noprint{display:none}}</style>
<p class="noprint">Nhấn Ctrl+P (hoặc menu In của trình duyệt) để in phiếu lương.</p>
<h2>PHIẾU LƯƠNG THÁNG ${esc(d.month)}</h2><p class="sub">Hợp đồng ${esc(d.contract_number || '')} (${esc(d.contract_type)})${s.pstatus !== 'locked' ? ' - BẢN NHÁP' : ''}</p>
<table class="info"><tr><td>Nhân viên: <b>${esc(d.employee.name)}</b> (${esc(d.employee.code)})</td><td>Chức danh: ${esc(d.employee.position)}</td></tr>
<tr><td>Phòng ban: ${esc(d.employee.department || '')}</td><td>Tài khoản: ${esc(d.employee.bank_name || '')} ${esc(d.employee.bank_account || '')}</td></tr></table>
<table>${sec('A. THU NHẬP')}
${row('Lương cơ bản theo ngày công (' + I.workDays + '/' + I.standardDays + ' ngày)' + daysLabel, d.salaryByDays)}
${d.allowances.map(a => row('Phụ cấp: ' + a.name, a.amount)).join('')}
${d.overtimePay ? row('Làm thêm giờ (' + (d.overtime || []).reduce((t, o) => t + o.hours, 0) + ' giờ' + (d.night_extra_pay ? '; gồm phụ cấp ban đêm ' + money(d.night_extra_pay) : '') + ')', d.overtimePay) : ''}
${d.commission ? row('Hoa hồng (' + (d.commission_lines || []).length + ' dòng, doanh thu tính ' + money(d.commission_base) + ')', d.commission) : ''}
${adjOf('bonus').map(x => row('Thưởng: ' + x.reason, x.amount)).join('')}
${d.attendanceBonus || d.attendanceCutRequested ? row('Thưởng chuyên cần (mức ' + money(d.attendanceBonus || 0) + (d.attendanceCut ? ', đã trừ ' + money(d.attendanceCut) : '') + ')', d.attendancePaid || 0) : ''}
${adjOf('attendance_cut').map(x => row('· Trừ chuyên cần: ' + x.reason, -x.amount, 'sub')).join('')}
${(d.attendance_cut_auto || []).map(x => row(`· Trừ chuyên cần: đi trễ ${x.date} (${x.late_min} phút)`, -x.amount, 'sub')).join('')}
${d.attendanceCutUnapplied ? row('· Phần vượt mức thưởng chuyên cần: không trừ vào lương', d.attendanceCutUnapplied, 'sub') : ''}
${row('TỔNG THU NHẬP', d.gross, 'tot')}
${sec('B. KHẤU TRỪ')}
${row('BHXH (người lao động)', ins.bhxh ?? 0)}${row('BHYT (người lao động)', ins.bhyt ?? 0)}${row('BHTN (người lao động)', ins.bhtn ?? 0)}
${row('Thuế TNCN (' + ({ progressive: 'biểu lũy tiến', flat: 'khấu trừ 10%', non_resident: 'không cư trú' }[d.taxMethod] || d.taxMethod) + ')', d.tax)}
${d.penalty ? adjOf('penalty').map(x => row('Phạt (phiếu lương cũ): ' + x.reason, x.amount)).join('') + (d.penalty_auto || []).map(x => row(`Phạt đi trễ ${x.date} (${x.late_min} phút) (phiếu lương cũ)`, x.amount)).join('') : ''}
${adjOf('advance').map(x => row('Tạm ứng: ' + x.reason, x.amount)).join('')}
${(d.advance_lines || []).map(x => row('Trừ tạm ứng #' + x.advance_id + (x.final ? ' (lương cuối kỳ, thu hết nợ)' : ''), x.amount)).join('')}
${(d.components || []).filter(x => x.kind === 'deduction').map(x => row('Khấu trừ: ' + x.name, x.amount)).join('')}
${row('THỰC LĨNH', d.net, 'net')}</table>
<p>Thu nhập chịu thuế sau giảm trừ: ${esc(money(d.taxableIncome))} (giảm trừ gia cảnh ${esc(money(d.familyDeduction))}, miễn thuế ${esc(money(d.taxExempt))}). Phần đơn vị đóng BH: ${esc(money(d.insurance.employer.total))}.</p>
${d.attendanceCutRequested ? '<p>Vi phạm chỉ làm giảm thưởng chuyên cần theo quy chế thưởng, tối đa bằng mức thưởng; không trừ vào lương, phụ cấp, tiền lương đóng BHXH (Bộ luật Lao động 2019, Điều 127).</p>' : ''}
${(d.warnings || []).length ? `<p class="warn noprint">Lưu ý: ${esc(d.warnings.join('; '))}</p>` : ''}
<div class="sig"><div><b>Người lập</b><br>(Ký, ghi rõ họ tên)</div><div><b>Người nhận</b><br>(Ký, ghi rõ họ tên)</div></div></html>`;
      return q.file(html, 'text/html; charset=utf-8');
    });    r.get('/api/hr/payroll/periods/:id/bank-csv', PAY, (q) => {
      const p = period(Number(q.params.id));
      if (p.status !== 'locked') fail(409, 'Chỉ xuất file ngân hàng khi kỳ lương đã chốt');
      const lines = [['STT', 'Ho ten', 'So tai khoan', 'Ngan hang', 'So tien', 'Noi dung'].join(',')];
      let i = 0, total = 0;
      for (const d of H.slipsInScope(q, p.id)) {
        const bk = H.bankOf(d.employee.id);   // số đầy đủ lấy từ hồ sơ nhân viên (đã mã hóa), không từ phiếu
        if (d.net <= 0 || !bk.bank_account) continue;
        lines.push([++i, d.employee.name, bk.bank_account, bk.bank_name || d.employee.bank_name || '', d.net, `Luong thang ${p.month}`].map(csvCell).join(',')); total += d.net;
      }
      q.audit('export', 'hr_bank_csv', p.id, { rows: i, total });
      return q.file('\uFEFF' + lines.join('\r\n') + '\r\n', 'text/csv; charset=utf-8', `luong-${p.month}.csv`);
    });

    // ================= Phần mở rộng: tổ chức, thời gian, lương (modules/hr/*.js) =================
    const H = { HR, VIEW, PAY, LOCK, lk, priv, empOf, myEmp, canSee, present, createEmployee, hasValidLicense, today, addDays, addMonths, daysBetween, eachDay,
      isDate, isSunday, toMin, shiftHours, esc, money, csvCell, createContract, leaveQuota, leaveUsed, SELF, SHIFT_VIEW, curQ: () => cur };
    // Nhân viên nằm trong phạm vi 'staff' của người đang gọi (không có yêu cầu hiện hành: coi như trong phạm vi, vd. tác vụ nội bộ).
    H.empInScope = (empId) => !cur?.scope || cur.scope.has(bOfEmp(empId), 'staff') || empId === myEmpId(cur);
    // Lọc khu vực (kỳ lương, danh sách): region_id phải thuộc phạm vi 'staff' của người gọi; trả mệnh đề SQL theo cột chi nhánh `col`.
    H.regionFilter = (q, col = 'branch_id', rid = q.query?.region_id) => {
      if (rid == null || rid === '') return { sql: '', params: [] };
      rid = Number(rid);
      if (!q.scope.regions('staff').includes(rid)) fail(403, 'Khu vực ngoài phạm vi của bạn');
      return { sql: `COALESCE((SELECT region_id FROM branches WHERE id = ${col}), 1) = ?`, params: [rid] };
    };
    org.routes(r, ctx, H); timeX.routes(r, ctx, H); payX.routes(r, ctx, H); extX.routes(r, ctx, H); peopleX.routes(r, ctx, H); docsX.routes(r, ctx, H);
    // Dịch vụ cho module khác (riêng từng phòng khám): tiếp đón gọi trước khi đặt hẹn với bác sĩ.
    ctx.services.hrSchedule = { canBook: (doctorId, startAt, endAt) => {
      if (!doctorId || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(String(startAt || ''))) return { ok: false, reason: 'Thiếu bác sĩ hoặc giờ hẹn' };
      // Bác sĩ chưa có hồ sơ nhân sự: HR không có căn cứ để chặn, cho qua (unmanaged) thay vì khóa toàn bộ đặt hẹn.
      if (!db.get('SELECT 1 FROM hr_employees WHERE user_id = ?', Number(doctorId))) return { ok: true, unmanaged: true, reason: 'Bác sĩ chưa có hồ sơ nhân sự, bỏ qua kiểm tra lịch làm việc' };
      return H.canBook(doctorId, String(startAt), endAt ? String(endAt) : undefined);
    } };
    ctx.services.hrStaff = { statusOf: (userId) => H.statusOfUser(userId) };
  },
};
