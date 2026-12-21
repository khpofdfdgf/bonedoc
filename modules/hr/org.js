// Hồ sơ mở rộng, tổ chức, chứng chỉ, hợp đồng (NS-01 nhập/đính kèm, NS-02, NS-03 báo cáo, NS-04 phụ lục/in).
const HEAD_VI = { 'mã nv': 'code', 'họ tên': 'full_name', 'họ và tên': 'full_name', 'ngày sinh': 'dob', 'giới tính': 'gender', 'cccd': 'national_id',
  'mã số thuế': 'tax_code', 'mst': 'tax_code', 'số bhxh': 'si_no', 'sđt': 'phone', 'điện thoại': 'phone', 'email': 'email', 'địa chỉ': 'address',
  'số tài khoản': 'bank_account', 'ngân hàng': 'bank_name', 'chức danh': 'position', 'phòng ban': 'department', 'ngày vào làm': 'join_date', 'vùng': 'region' };
const IMPORT_FIELDS = ['full_name', 'dob', 'gender', 'national_id', 'tax_code', 'si_no', 'phone', 'email', 'address', 'bank_account', 'bank_name', 'position', 'department', 'join_date', 'region'];

// Đọc CSV (dấu phẩy hoặc chấm phẩy, có ngoặc kép). Trả mảng đối tượng theo tiêu đề.
function parseCsv(text) {
  const s = String(text || '').replace(/^\uFEFF/, '');
  const first = s.split(/\r?\n/, 1)[0] || '';
  const sep = (first.match(/;/g) || []).length > (first.match(/,/g) || []).length ? ';' : ',';
  const rows = []; let row = [], cell = '', q = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) { if (c === '"') { if (s[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
    else if (c === '"') q = true;
    else if (c === sep) { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && s[i + 1] === '\n') i++; row.push(cell); cell = ''; if (row.some(x => x !== '')) rows.push(row); row = []; }
    else cell += c;
  }
  row.push(cell); if (row.some(x => x !== '')) rows.push(row);
  if (!rows.length) return [];
  const head = rows[0].map(h => { const k = h.trim().toLowerCase(); return HEAD_VI[k] || k; });
  return rows.slice(1).map(r => Object.fromEntries(head.map((h, i) => [h, (r[i] ?? '').trim()])));
}

module.exports = {
  parseCsv,
  migrate(db) {
    db.exec(`
    CREATE TABLE IF NOT EXISTS hr_departments(
      id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE, parent_id INTEGER REFERENCES hr_departments(id), head_employee_id INTEGER, active INTEGER DEFAULT 1,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE IF NOT EXISTS hr_positions(id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE, active INTEGER DEFAULT 1);
    CREATE TABLE IF NOT EXISTS hr_transfers(
      id INTEGER PRIMARY KEY, employee_id INTEGER NOT NULL REFERENCES hr_employees(id), from_department TEXT, to_department TEXT,
      from_position TEXT, to_position TEXT, effective_date TEXT NOT NULL, reason TEXT, applied INTEGER DEFAULT 0, by_user INTEGER,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE IF NOT EXISTS hr_attachments(
      id INTEGER PRIMARY KEY, employee_id INTEGER NOT NULL REFERENCES hr_employees(id), kind TEXT, filename TEXT NOT NULL, mime TEXT,
      size INTEGER, data TEXT NOT NULL, by_user INTEGER, created_at TEXT DEFAULT CURRENT_TIMESTAMP);   -- data: base64, tối đa 10 MB; lõi tự mã hóa (core/db.js ENCRYPTED)
    CREATE TABLE IF NOT EXISTS hr_license_alerts(
      id INTEGER PRIMARY KEY, license_id INTEGER NOT NULL REFERENCES hr_licenses(id), tier INTEGER NOT NULL, days_left INTEGER,
      raised_at TEXT DEFAULT CURRENT_TIMESTAMP, UNIQUE(license_id, tier));
    CREATE TABLE IF NOT EXISTS hr_contract_appendices(
      id INTEGER PRIMARY KEY, contract_id INTEGER NOT NULL REFERENCES hr_contracts(id), number TEXT, effective_from TEXT NOT NULL,
      base_salary INTEGER NOT NULL, insurance_salary INTEGER, reason TEXT, created_by INTEGER, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
    `);
  },

  routes(r, ctx, H) {
    const { db, fail } = ctx;
    const { HR, VIEW, PAY, empOf, canSee, priv, today, addDays, daysBetween, isDate, esc, money, csvCell, lk } = H;
    const csv = (rows, name, q) => q.file('\uFEFF' + rows.map(x => x.map(csvCell).join(',')).join('\r\n') + '\r\n', 'text/csv; charset=utf-8', name);

    // ---------- NS-01: nhập hàng loạt, xuất, đính kèm ----------
    // Nhập từ CSV UTF-8 (Excel: Lưu thành CSV UTF-8) hoặc mảng rows. Trả lỗi theo dòng và tệp lỗi CSV.
    r.post('/api/hr/employees/import', HR, (q) => {
      const rows = Array.isArray(q.body.rows) ? q.body.rows : parseCsv(q.body.csv);
      if (!rows.length) fail(400, 'Không có dòng dữ liệu');
      if (rows.length > 2000) fail(400, 'Tối đa 2000 dòng mỗi lần nhập');
      const errors = []; let created = 0;
      db.tx(() => rows.forEach((row, i) => {
        try { H.createEmployee({ ...row, national_id: String(row.national_id ?? '').replace(/\s/g, '') }, q, true); created++; }
        catch (e) { errors.push({ row: i + 2, name: row.full_name || '', error: e.message }); }   // dòng 1 là tiêu đề
      }));
      q.audit('import', 'hr_employee', null, { created, errors: errors.length });
      const error_csv = errors.length ? '\uFEFF' + [['Dòng', 'Họ tên', 'Lỗi'], ...errors.map(e => [e.row, e.name, e.error])].map(x => x.map(csvCell).join(',')).join('\r\n') + '\r\n' : null;
      return { created, failed: errors.length, errors, error_csv };
    });
    r.get('/api/hr/employees-import-template', HR, (q) => csv([['Họ tên', 'Ngày sinh', 'CCCD', 'Ngày vào làm', 'Chức danh', 'Phòng ban', 'Mã số thuế', 'SĐT', 'Số tài khoản', 'Ngân hàng'],
      ['Nguyễn Văn A', '1990-01-31', '012345678901', '2026-01-02', 'Điều dưỡng', 'Khám bệnh', '', '0900000000', '', '']], 'mau-nhap-nhan-vien.csv', q));
    r.get('/api/hr/employees-export', VIEW, (q) => {
      const sc = q.scope.sql('branch_id', 'staff');
      const list = db.all(`SELECT * FROM hr_employees WHERE ${sc.sql} ORDER BY id`, ...sc.params);
      q.audit('export', 'hr_employee', null, { rows: list.length });
      return csv([['Mã', 'Họ tên', 'Chức danh', 'Phòng ban', 'Trạng thái', 'Ngày vào làm', 'SĐT', 'Email'],
        ...list.map(e => [e.code, e.full_name, e.position, e.department, e.status, e.join_date, e.phone, e.email])], 'nhan-vien.csv', q);
    });
    r.get('/api/hr/employees/:id/attachments', r.ANY, (q) => {
      const e = empOf(Number(q.params.id)); if (!canSee(q, e)) fail(403, 'Không có quyền');
      return db.all('SELECT id, kind, filename, mime, size, created_at FROM hr_attachments WHERE employee_id = ? ORDER BY id DESC', e.id);
    });
    r.post('/api/hr/employees/:id/attachments', HR, (q) => {
      const e = empOf(Number(q.params.id)), b = q.body;
      if (!b.filename || !b.data) fail(400, 'Thiếu tên tệp hoặc nội dung (base64)');
      if (!['id_scan', 'degree', 'cv', 'health', 'certificate', 'other'].includes(b.kind || 'other')) fail(400, 'Loại tệp không hợp lệ');
      const size = Math.floor(String(b.data).length * 3 / 4);
      if (size > 10 * 1024 * 1024) fail(400, 'Tệp tối đa 10 MB');
      const { id } = db.run('INSERT INTO hr_attachments(employee_id, kind, filename, mime, size, data, by_user) VALUES (?,?,?,?,?,?,?)', e.id, b.kind || 'other', String(b.filename).slice(0, 200), b.mime || null, size, String(b.data), q.user.id);
      q.audit('create', 'hr_attachment', id, { employee_id: e.id }); return { id };
    }, { maxBody: 15e6 });
    r.get('/api/hr/attachments/:id', r.ANY, (q) => {
      const a = db.get('SELECT * FROM hr_attachments WHERE id = ?', Number(q.params.id)) || fail(404, 'Không thấy tệp');
      const e = empOf(a.employee_id); if (!canSee(q, e, HR)) fail(403, 'Không có quyền');
      q.audit('view', 'hr_attachment', a.id);
      return q.file(Buffer.from(a.data, 'base64'), a.mime || 'application/octet-stream', a.filename);
    });

    // ---------- NS-02: phòng ban, chức danh, điều chuyển, sơ đồ tổ chức ----------
    const deptHasStaff = (name) => db.get(`SELECT COUNT(*) n FROM hr_employees WHERE department = ? AND status <> 'resigned'`, name).n;
    r.get('/api/hr/departments', r.ANY, () => db.all('SELECT d.*, (SELECT COUNT(*) FROM hr_employees e WHERE e.department = d.name AND e.status <> \'resigned\') staff FROM hr_departments d ORDER BY d.name'));
    r.post('/api/hr/departments', HR, (q) => {
      const b = q.body; if (!String(b.name || '').trim()) fail(400, 'Thiếu tên phòng ban');
      if (db.get('SELECT 1 FROM hr_departments WHERE name = ?', b.name.trim())) fail(409, 'Phòng ban đã tồn tại');
      if (b.parent_id && !db.get('SELECT 1 FROM hr_departments WHERE id = ?', Number(b.parent_id))) fail(400, 'Phòng ban cha không tồn tại');
      const { id } = db.run('INSERT INTO hr_departments(name, parent_id, head_employee_id) VALUES (?,?,?)', b.name.trim(), b.parent_id || null, b.head_employee_id || null);
      q.audit('create', 'hr_department', id); return { id };
    });
    r.put('/api/hr/departments/:id', HR, (q) => {
      const d = db.get('SELECT * FROM hr_departments WHERE id = ?', Number(q.params.id)) || fail(404, 'Không thấy phòng ban'), b = q.body;
      if (b.active === 0 || b.active === false) {
        const n = deptHasStaff(d.name);
        if (n) fail(409, `Phòng ban còn ${n} nhân viên đang làm, hãy điều chuyển trước khi ngừng sử dụng`);
        if (db.get('SELECT 1 FROM hr_departments WHERE parent_id = ? AND active = 1', d.id)) fail(409, 'Phòng ban còn phòng ban con đang hoạt động');
      }
      if (b.parent_id != null) {   // không tạo vòng
        let p = Number(b.parent_id) || null;
        while (p) { if (p === d.id) fail(400, 'Phòng ban cha không hợp lệ (tạo vòng)'); p = db.get('SELECT parent_id FROM hr_departments WHERE id = ?', p)?.parent_id; }
      }
      db.run('UPDATE hr_departments SET parent_id = ?, head_employee_id = ?, active = ? WHERE id = ?', b.parent_id === undefined ? d.parent_id : (b.parent_id || null),
        b.head_employee_id === undefined ? d.head_employee_id : (b.head_employee_id || null), b.active === undefined ? d.active : (b.active ? 1 : 0), d.id);
      if (b.name && b.name.trim() !== d.name) {
        if (db.get('SELECT 1 FROM hr_departments WHERE name = ? AND id <> ?', b.name.trim(), d.id)) fail(409, 'Tên phòng ban đã tồn tại');
        db.tx(() => { db.run('UPDATE hr_departments SET name = ? WHERE id = ?', b.name.trim(), d.id); db.run('UPDATE hr_employees SET department = ? WHERE department = ?', b.name.trim(), d.name); });
      }
      q.audit('update', 'hr_department', d.id, b); return { ok: true };
    });
    r.get('/api/hr/positions', r.ANY, () => db.all('SELECT p.*, (SELECT COUNT(*) FROM hr_employees e WHERE e.position = p.name AND e.status <> \'resigned\') staff FROM hr_positions p ORDER BY p.name'));
    r.post('/api/hr/positions', HR, (q) => {
      const name = String(q.body.name || '').trim(); if (!name) fail(400, 'Thiếu tên chức danh');
      if (db.get('SELECT 1 FROM hr_positions WHERE name = ?', name)) fail(409, 'Chức danh đã tồn tại');
      const { id } = db.run('INSERT INTO hr_positions(name) VALUES (?)', name); q.audit('create', 'hr_position', id); return { id };
    });
    r.put('/api/hr/positions/:id', HR, (q) => {
      const p = db.get('SELECT * FROM hr_positions WHERE id = ?', Number(q.params.id)) || fail(404, 'Không thấy chức danh');
      if (q.body.active === 0 || q.body.active === false) {
        const n = db.get(`SELECT COUNT(*) n FROM hr_employees WHERE position = ? AND status <> 'resigned'`, p.name).n;
        if (n) fail(409, `Chức danh còn ${n} nhân viên đang giữ`);
      }
      db.run('UPDATE hr_positions SET active = ? WHERE id = ?', q.body.active === undefined ? p.active : (q.body.active ? 1 : 0), p.id);
      q.audit('update', 'hr_position', p.id, q.body); return { ok: true };
    });
    // Điều chuyển: lưu lịch sử với ngày hiệu lực; có hiệu lực từ ngày đó (áp dụng ngay nếu ngày <= hôm nay).
    const applyTransfers = () => {
      for (const t of db.all(`SELECT * FROM hr_transfers WHERE applied = 0 AND effective_date <= ? ORDER BY effective_date, id`, today())) {
        const e = db.get('SELECT * FROM hr_employees WHERE id = ?', t.employee_id); if (!e) continue;
        for (const [k, v] of [['department', t.to_department], ['position', t.to_position]]) if (v && v !== e[k]) {
          db.run(`UPDATE hr_employees SET ${k} = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`, v, e.id);
          db.run('INSERT INTO hr_employee_history(employee_id, field, old_value, new_value, by_user) VALUES (?,?,?,?,?)', e.id, k, e[k], v, t.by_user);
        }
        db.run('UPDATE hr_transfers SET applied = 1 WHERE id = ?', t.id);
      }
    };
    H.applyTransfers = applyTransfers;
    r.post('/api/hr/employees/:id/transfer', HR, (q) => {
      const e = empOf(Number(q.params.id)), b = q.body;
      if (!b.department && !b.position) fail(400, 'Cần phòng ban hoặc chức danh mới');
      if (!isDate(b.effective_date)) fail(400, 'Cần ngày hiệu lực (YYYY-MM-DD)');
      if (b.department && db.get('SELECT 1 FROM hr_departments LIMIT 1') && !db.get('SELECT 1 FROM hr_departments WHERE name = ? AND active = 1', b.department)) fail(400, 'Phòng ban không có trong danh mục hoặc đã ngừng sử dụng');
      if (b.position && db.get('SELECT 1 FROM hr_positions LIMIT 1') && !db.get('SELECT 1 FROM hr_positions WHERE name = ? AND active = 1', b.position)) fail(400, 'Chức danh không có trong danh mục hoặc đã ngừng sử dụng');
      const { id } = db.run('INSERT INTO hr_transfers(employee_id, from_department, to_department, from_position, to_position, effective_date, reason, by_user) VALUES (?,?,?,?,?,?,?,?)',
        e.id, e.department, b.department || null, e.position, b.position || null, b.effective_date, b.reason || null, q.user.id);
      applyTransfers(); q.audit('transfer', 'hr_employee', e.id, { to: b.department, position: b.position, effective_date: b.effective_date }); return { id };
    });
    r.get('/api/hr/employees/:id/transfers', r.ANY, (q) => {
      const e = empOf(Number(q.params.id)); if (!canSee(q, e)) fail(403, 'Không có quyền');
      return db.all('SELECT * FROM hr_transfers WHERE employee_id = ? ORDER BY effective_date DESC, id DESC', e.id);
    });
    r.get('/api/hr/org', r.ANY, (q) => {
      applyTransfers();
      const ds = db.all('SELECT * FROM hr_departments WHERE active = 1 ORDER BY name');
      const sc = q.scope.sql('branch_id', 'staff');
      const emps = db.all(`SELECT id, code, full_name, position, department FROM hr_employees WHERE status <> 'resigned' AND ${sc.sql} ORDER BY full_name`, ...sc.params);
      const node = (d) => ({ id: d.id, name: d.name, head: emps.find(e => e.id === d.head_employee_id)?.full_name ?? null,
        staff: emps.filter(e => e.department === d.name).map(e => ({ id: e.id, code: e.code, name: e.full_name, position: e.position })),
        children: ds.filter(c => c.parent_id === d.id).map(node) });
      const known = new Set(ds.map(d => d.name));
      return { tree: ds.filter(d => !d.parent_id || !ds.some(p => p.id === d.parent_id)).map(node),
        unassigned: emps.filter(e => !e.department || !known.has(e.department)).map(e => ({ id: e.id, code: e.code, name: e.full_name, position: e.position, department: e.department })) };
    });

    // ---------- NS-03: mốc cảnh báo, xuất Excel ----------
    // Ghi cảnh báo đúng mốc (90/60/30/7 ngày, 0 = hết hạn), mỗi mốc một lần cho mỗi chứng chỉ.
    const raiseLicenseAlerts = () => {
      const t = today(); let n = 0;
      for (const l of db.all(`SELECT l.* FROM hr_licenses l JOIN hr_employees e ON e.id = l.employee_id WHERE l.status = 'active' AND l.expires_at IS NOT NULL AND e.status <> 'resigned'`)) {
        const d = daysBetween(t, l.expires_at.slice(0, 10));
        const tier = d < 0 ? 0 : [7, 30, 60, 90].find(x => d <= x);
        if (tier == null) continue;
        n += db.run('INSERT OR IGNORE INTO hr_license_alerts(license_id, tier, days_left) VALUES (?,?,?)', l.id, tier, d).changes || 0;
      }
      return n;
    };
    r.post('/api/hr/licenses/alerts/run', HR, (q) => ({ raised: raiseLicenseAlerts() }));
    r.get('/api/hr/licenses/alerts', VIEW, () => { raiseLicenseAlerts();
      return db.all(`SELECT a.*, l.type, l.number, l.expires_at, e.full_name, e.code FROM hr_license_alerts a JOIN hr_licenses l ON l.id = a.license_id
        JOIN hr_employees e ON e.id = l.employee_id ORDER BY a.id DESC LIMIT 300`); });
    r.get('/api/hr/licenses/expiring-export', VIEW, (q) => {
      const n = Math.min(Number(q.query.days) || 90, 3650), t = today(), lim = addDays(t, n);
      const scx = q.scope.sql('e.branch_id', 'staff');
      const rows = db.all(`SELECT l.*, e.full_name, e.code FROM hr_licenses l JOIN hr_employees e ON e.id = l.employee_id
        WHERE l.status = 'active' AND l.expires_at IS NOT NULL AND substr(l.expires_at,1,10) <= ? AND e.status <> 'resigned' AND ${scx.sql} ORDER BY l.expires_at`, lim, ...scx.params);
      q.audit('export', 'hr_license', null, { rows: rows.length });
      return csv([['Mã NV', 'Họ tên', 'Loại', 'Số chứng chỉ', 'Ngày hết hạn', 'Số ngày còn lại', 'Trạng thái'],
        ...rows.map(l => { const d = daysBetween(t, l.expires_at.slice(0, 10)); return [l.code, l.full_name, l.type, l.number, l.expires_at.slice(0, 10), d, d < 0 ? 'Hết hạn' : 'Còn hiệu lực']; })], 'chung-chi-sap-het-han.csv', q);
    });

    // ---------- NS-04: phụ lục hợp đồng, in hợp đồng ----------
    // Lương hiệu lực tại một ngày: hợp đồng gốc, ghi đè bởi phụ lục có effective_from lớn nhất <= ngày.
    const salaryAt = (c, apps, date) => {
      let best = { base: c.base_salary, ins: c.insurance_salary ?? c.base_salary, from: c.start_date };
      for (const a of apps) if (a.effective_from <= date && a.effective_from >= best.from) best = { base: a.base_salary, ins: a.insurance_salary ?? a.base_salary, from: a.effective_from };
      return best;
    };
    H.salaryAt = salaryAt;
    r.get('/api/hr/contracts/:id/appendices', PAY, (q) => db.all('SELECT * FROM hr_contract_appendices WHERE contract_id = ? ORDER BY effective_from, id', Number(q.params.id)));
    r.post('/api/hr/contracts/:id/appendices', HR.concat([]), (q) => {
      if (!q.user.can('hr.salary.view')) fail(403, 'Cần quyền xem và tính lương để đổi mức lương');
      const c = db.get('SELECT * FROM hr_contracts WHERE id = ?', Number(q.params.id)) || fail(404, 'Không thấy hợp đồng'), b = q.body, e = empOf(c.employee_id);
      if (c.status !== 'active') fail(409, 'Hợp đồng không còn hiệu lực');
      if (!isDate(b.effective_from) || b.effective_from < c.start_date) fail(400, 'Ngày hiệu lực phụ lục không hợp lệ (không trước ngày bắt đầu hợp đồng)');
      if (c.end_date && b.effective_from > c.end_date) fail(400, 'Ngày hiệu lực sau ngày hết hạn hợp đồng');
      const base = Number(b.base_salary); if (!Number.isInteger(base) || base <= 0) fail(400, 'Lương cơ bản phải là số nguyên dương (VND)');
      if (c.type !== 'service') {
        const mw = Number((q.legal.minimum_wage_monthly || {})[e.region]);
        if (mw && base < mw) fail(400, `Lương (${money(base)}) thấp hơn lương tối thiểu vùng ${e.region} (${money(mw)})`);
      }
      const ins = b.insurance_salary == null ? base : Number(b.insurance_salary);
      if (!Number.isInteger(ins) || ins < 0) fail(400, 'Lương đóng BHXH không hợp lệ');
      if (!b.reason) fail(400, 'Cần ghi lý do thay đổi');
      const locked = db.all(`SELECT month FROM hr_pay_periods WHERE status = 'locked' AND to_date >= ?`, b.effective_from).map(x => x.month);
      const n = db.get('SELECT COUNT(*) n FROM hr_contract_appendices WHERE contract_id = ?', c.id).n + 1;
      const { id } = db.run('INSERT INTO hr_contract_appendices(contract_id, number, effective_from, base_salary, insurance_salary, reason, created_by) VALUES (?,?,?,?,?,?,?)',
        c.id, `${c.number}/PL${String(n).padStart(2, '0')}`, b.effective_from, base, ins, b.reason, q.user.id);
      q.audit('create', 'hr_contract_appendix', id, { contract_id: c.id, base_salary: base, effective_from: b.effective_from });
      // Kỳ lương đã khóa không bị sửa (trigger DB); khoản chênh lệch xử lý bằng khoản điều chỉnh ở kỳ sau.
      return { id, locked_periods_unchanged: locked };
    });
    r.get('/api/hr/employees/:id/salary-history', PAY, (q) => {
      const e = empOf(Number(q.params.id)); q.audit('view', 'hr_salary_history', e.id);
      const contracts = db.all('SELECT id, number, type, start_date, end_date, base_salary, insurance_salary, status FROM hr_contracts WHERE employee_id = ? ORDER BY start_date', e.id);
      const apps = db.all(`SELECT a.*, c.number contract_number FROM hr_contract_appendices a JOIN hr_contracts c ON c.id = a.contract_id WHERE c.employee_id = ? ORDER BY a.effective_from, a.id`, e.id);
      const comps = db.all(`SELECT ec.*, pc.name, pc.code FROM hr_emp_components ec JOIN hr_pay_components pc ON pc.id = ec.component_id WHERE ec.employee_id = ? ORDER BY ec.from_date, ec.id`, e.id);
      return { contracts, appendices: apps, components: comps };
    });
    const nameOfType = { probation: 'HỢP ĐỒNG THỬ VIỆC', fixed: 'HỢP ĐỒNG LAO ĐỘNG XÁC ĐỊNH THỜI HẠN', indefinite: 'HỢP ĐỒNG LAO ĐỘNG KHÔNG XÁC ĐỊNH THỜI HẠN', service: 'HỢP ĐỒNG CỘNG TÁC VIÊN / DỊCH VỤ' };
    r.get('/api/hr/contracts/:id/print', r.ANY, (q) => {
      const c = db.get('SELECT * FROM hr_contracts WHERE id = ?', Number(q.params.id)) || fail(404, 'Không thấy hợp đồng'), e = empOf(c.employee_id);
      if (!priv(q, HR.concat('accountant')) && e.user_id !== q.user.id) fail(403, 'Không có quyền');   // nhân viên tải hợp đồng của chính mình (cổng nhân viên)
      const canSal = q.user.can('hr.salary.view') || e.user_id === q.user.id;
      const apps = canSal ? db.all('SELECT * FROM hr_contract_appendices WHERE contract_id = ? ORDER BY effective_from', c.id) : [];
      const br = db.get('SELECT name FROM branches WHERE id = ?', e.branch_id || 1);
      const al = JSON.parse(c.allowances_json || '[]');
      q.audit('print', 'hr_contract', c.id);
      const html = `<!doctype html><meta charset="utf-8"><title>${esc(c.number)}</title>
<style>body{font-family:"Times New Roman",serif;max-width:760px;margin:24px auto;line-height:1.5}h2,h3{text-align:center}.sig{display:flex;justify-content:space-between;margin-top:48px;text-align:center}
td{padding:2px 8px;vertical-align:top}@media print{.noprint{display:none}}</style>
<p class="noprint"><button onclick="print()">In / Lưu PDF</button></p>
<p style="text-align:center"><b>CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM</b><br>Độc lập - Tự do - Hạnh phúc</p>
<h2>${esc(nameOfType[c.type] || 'HỢP ĐỒNG')}</h2><p style="text-align:center">Số: ${esc(c.number)}</p>
<p><b>Bên A (Người sử dụng lao động):</b> ${esc(br?.name || 'Phòng khám')}</p>
<p><b>Bên B (Người lao động):</b> ${esc(e.full_name)} (${esc(e.code)}), sinh ngày ${esc(e.dob)}</p>
<h3>Điều 1. Thời hạn và công việc</h3><p>Loại hợp đồng: ${esc(nameOfType[c.type] || c.type)}. Từ ngày ${esc(c.start_date)}${c.end_date ? ' đến ngày ' + esc(c.end_date) : ', không xác định thời hạn'}. Chức danh: ${esc(c.position || e.position)}.</p>
<h3>Điều 2. Tiền lương</h3>${canSal ? `<p>Lương cơ bản: <b>${esc(money(c.base_salary))} đồng/tháng</b>. Mức lương đóng BHXH: ${esc(money(c.insurance_salary ?? c.base_salary))} đồng.</p>
${al.length ? '<p>Phụ cấp: ' + al.map(a => esc(a.name) + ' ' + esc(money(a.amount))).join('; ') + '.</p>' : ''}
${apps.length ? '<p>Phụ lục điều chỉnh lương: ' + apps.map(a => esc(a.number) + ' (từ ' + esc(a.effective_from) + ': ' + esc(money(a.base_salary)) + ')').join('; ') + '.</p>' : ''}` : '<p>(Nội dung lương ẩn theo phân quyền)</p>'}
<h3>Điều 3. Bảo hiểm và chế độ</h3><p>Hai bên thực hiện đóng BHXH, BHYT, BHTN và các chế độ theo Bộ luật Lao động 2019 và quy định hiện hành.</p>
<div class="sig"><div><b>NGƯỜI LAO ĐỘNG</b><br>(Ký, ghi rõ họ tên)</div><div><b>NGƯỜI SỬ DỤNG LAO ĐỘNG</b><br>(Ký, đóng dấu)</div></div>`;
      return q.file(html, 'text/html; charset=utf-8');
    });
  },
};
