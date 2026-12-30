// Nhân sự giai đoạn 6-7: tuyển dụng (NS-22), đào tạo (NS-23), cổng nhân viên (NS-24), nghỉ việc (NS-25), KPI (NS-28).
const runtime = require('../../core/runtime');
const DAYS = 86400000;
const STAGES = ['new', 'screening', 'interview', 'offer', 'hired', 'rejected'];
const STAGE_LABEL = { new: 'Mới', screening: 'Sàng lọc', interview: 'Phỏng vấn', offer: 'Đề nghị', hired: 'Nhận việc', rejected: 'Từ chối' };
const COURSE_KINDS = ['internal', 'external', 'cme', 'infection_control', 'fire_safety', 'radiation_safety'];
const SELF_FIELDS = ['phone', 'email', 'address', 'emergency_contact'];          // nhân viên tự cập nhật ngay
const SENSITIVE_FIELDS = ['full_name', 'dob', 'bank_account', 'bank_name', 'tax_code', 'si_no', 'education'];   // cần nhân sự duyệt
const DEFAULT_OFFBOARD = [
  ['asset', 'Trả tài sản được cấp (thiết bị, đồng phục, chìa khóa)', 1], ['access', 'Thu hồi thẻ ra vào', 1], ['account', 'Thu hồi quyền truy cập, khóa tài khoản hệ thống', 1],
  ['records', 'Bàn giao hồ sơ bệnh án và công việc đang phụ trách', 1], ['finance', 'Chốt công và lương cuối kỳ (phép năm chưa nghỉ, khấu trừ tạm ứng)', 1],
  ['insurance', 'Chốt sổ BHXH, trả sổ', 1], ['other', 'Cấp giấy xác nhận làm việc và chứng từ khấu trừ thuế', 1]];
const GRADES = [['A', 90], ['B', 70], ['C', 0]];

module.exports = {
  migrate(db) {
    db.exec(`
    CREATE TABLE IF NOT EXISTS hr_notifications(
      id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, title TEXT NOT NULL, body TEXT, tab TEXT, created_at TEXT DEFAULT CURRENT_TIMESTAMP, read_at TEXT);
    CREATE INDEX IF NOT EXISTS ix_hr_notif ON hr_notifications(user_id, read_at);
    CREATE TABLE IF NOT EXISTS hr_requisitions(
      id INTEGER PRIMARY KEY, title TEXT NOT NULL, position TEXT NOT NULL, department TEXT, headcount INTEGER NOT NULL DEFAULT 1, requirements TEXT,
      license_required INTEGER DEFAULT 0, salary_min INTEGER, salary_max INTEGER, deadline TEXT, status TEXT DEFAULT 'open',   -- open | closed | filled
      branch_id INTEGER DEFAULT 1, created_by INTEGER, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE IF NOT EXISTS hr_candidates(
      id INTEGER PRIMARY KEY, requisition_id INTEGER REFERENCES hr_requisitions(id), full_name TEXT NOT NULL, phone_enc TEXT, phone_hash TEXT, email TEXT, email_hash TEXT,
      source TEXT, stage TEXT NOT NULL DEFAULT 'new', cv_name TEXT, cv_enc TEXT, license_no TEXT, license_expires TEXT, notes TEXT, employee_id INTEGER,
      created_by INTEGER, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
    CREATE INDEX IF NOT EXISTS ix_hr_cand_phone ON hr_candidates(phone_hash);
    CREATE TABLE IF NOT EXISTS hr_candidate_events(
      id INTEGER PRIMARY KEY, candidate_id INTEGER NOT NULL REFERENCES hr_candidates(id), from_stage TEXT, to_stage TEXT NOT NULL, note TEXT, by_user INTEGER, at TEXT DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE IF NOT EXISTS hr_interviews(
      id INTEGER PRIMARY KEY, candidate_id INTEGER NOT NULL REFERENCES hr_candidates(id), at TEXT NOT NULL, interviewer_user_id INTEGER, location TEXT,
      score REAL, comment TEXT, status TEXT DEFAULT 'scheduled', created_by INTEGER, created_at TEXT DEFAULT CURRENT_TIMESTAMP);   -- scheduled | done | cancelled
    CREATE TABLE IF NOT EXISTS hr_courses(
      id INTEGER PRIMARY KEY, title TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'internal', hours REAL DEFAULT 0, cme_hours REAL DEFAULT 0, provider TEXT, cost INTEGER DEFAULT 0,
      bond_months INTEGER DEFAULT 0, mandatory INTEGER DEFAULT 0, mandatory_positions TEXT, start_date TEXT, end_date TEXT, location TEXT, status TEXT DEFAULT 'planned',   -- planned | done | cancelled
      created_by INTEGER, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE IF NOT EXISTS hr_course_enrollments(
      id INTEGER PRIMARY KEY, course_id INTEGER NOT NULL REFERENCES hr_courses(id), employee_id INTEGER NOT NULL REFERENCES hr_employees(id),
      status TEXT DEFAULT 'registered',   -- registered | attended | absent | completed | failed
      score REAL, cme_awarded REAL DEFAULT 0, cert_name TEXT, cert_enc TEXT, completed_at TEXT, by_user INTEGER, UNIQUE(course_id, employee_id));
    CREATE TABLE IF NOT EXISTS hr_profile_changes(
      id INTEGER PRIMARY KEY, employee_id INTEGER NOT NULL REFERENCES hr_employees(id), field TEXT NOT NULL, old_value TEXT, new_value TEXT, status TEXT DEFAULT 'pending',
      requested_by INTEGER, decided_by INTEGER, decided_at TEXT, note TEXT, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE IF NOT EXISTS hr_offboardings(
      id INTEGER PRIMARY KEY, employee_id INTEGER NOT NULL REFERENCES hr_employees(id), kind TEXT DEFAULT 'resignation', notice_date TEXT NOT NULL, last_day TEXT NOT NULL, reason TEXT,
      status TEXT DEFAULT 'open', short_notice INTEGER DEFAULT 0, required_notice_days INTEGER, completed_by INTEGER, completed_at TEXT, locked_at TEXT,   -- open | completed | cancelled
      created_by INTEGER, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE IF NOT EXISTS hr_offboard_items(
      id INTEGER PRIMARY KEY, offboarding_id INTEGER NOT NULL REFERENCES hr_offboardings(id), category TEXT, label TEXT NOT NULL, required INTEGER DEFAULT 1, done INTEGER DEFAULT 0, note TEXT, done_by INTEGER, done_at TEXT);
    CREATE TABLE IF NOT EXISTS hr_kpi_templates(id INTEGER PRIMARY KEY, position TEXT NOT NULL, name TEXT NOT NULL, active INTEGER DEFAULT 1, created_by INTEGER, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE IF NOT EXISTS hr_kpi_items(
      id INTEGER PRIMARY KEY, template_id INTEGER NOT NULL REFERENCES hr_kpi_templates(id), name TEXT NOT NULL, weight REAL NOT NULL, target REAL, source TEXT DEFAULT 'manual');   -- manual | visits | attendance | completed_work
    CREATE TABLE IF NOT EXISTS hr_kpi_cycles(id INTEGER PRIMARY KEY, name TEXT NOT NULL, kind TEXT DEFAULT 'month', from_date TEXT NOT NULL, to_date TEXT NOT NULL, status TEXT DEFAULT 'open', created_by INTEGER);
    CREATE TABLE IF NOT EXISTS hr_kpi_reviews(
      id INTEGER PRIMARY KEY, cycle_id INTEGER NOT NULL REFERENCES hr_kpi_cycles(id), employee_id INTEGER NOT NULL REFERENCES hr_employees(id), template_id INTEGER NOT NULL REFERENCES hr_kpi_templates(id),
      status TEXT DEFAULT 'draft',   -- draft | self_done | reviewed | final
      self_json TEXT, mgr_json TEXT, self_total REAL, mgr_total REAL, grade TEXT, reviewer_id INTEGER, comment TEXT, adjustment_id INTEGER, final_at TEXT, UNIQUE(cycle_id, employee_id));
    `);
    const addCol = (t, c, def) => { if (!db.all(`PRAGMA table_info(${t})`).some(x => x.name === c)) db.exec(`ALTER TABLE ${t} ADD COLUMN ${c} ${def}`); };
    addCol('hr_offboardings', 'locked_at', 'TEXT');
  },

  routes(r, ctx, H) {
    const { db, fail, crypto: C } = ctx;
    const { HR, VIEW, PAY, priv, empOf, myEmp, today, addDays, addMonths, daysBetween, isDate, esc, money, csvCell, lk } = H;
    const csv = (rows, name, q) => q.file('\uFEFF' + rows.map(x => x.map(csvCell).join(',')).join('\r\n') + '\r\n', 'text/csv; charset=utf-8', name);
    const sum = (a, f) => a.reduce((t, x) => t + (Number(f(x)) || 0), 0);
    const must = (cond, msg, field) => { if (!cond) fail(400, msg, field ? { field } : undefined); };
    const normPhone = (s) => String(s || '').replace(/[\s.\-()]/g, '');
    const num = (v) => (v === '' || v == null ? null : Number(v));
    const inScopeRows = (q, rows, key = 'employee_id') => rows.filter(x => H.empInScope(x[key]));

    // ---------- Thông báo trong hệ thống (NS-24: thay cho thông báo đẩy; giao diện tự làm mới) ----------
    H.notify = (userId, title, body = null, tab = null) => { if (userId) db.run('INSERT INTO hr_notifications(user_id, title, body, tab) VALUES (?,?,?,?)', userId, title, body, tab); };
    r.get('/api/hr/notifications', r.ANY, (q) => db.all(`SELECT * FROM hr_notifications WHERE user_id = ? AND (? = 0 OR read_at IS NULL) ORDER BY id DESC LIMIT 100`, q.user.id, q.query.unread === '1' ? 1 : 0));
    r.post('/api/hr/notifications/read', r.ANY, (q) => {
      const ids = [].concat(q.body.ids || []).map(Number).filter(Boolean);
      const n = ids.length ? db.run(`UPDATE hr_notifications SET read_at = CURRENT_TIMESTAMP WHERE user_id = ? AND read_at IS NULL AND id IN (${ids.map(() => '?').join(',')})`, q.user.id, ...ids).changes
        : db.run('UPDATE hr_notifications SET read_at = CURRENT_TIMESTAMP WHERE user_id = ? AND read_at IS NULL', q.user.id).changes;
      return { read: n };
    });

    // ================= NS-22 Tuyển dụng =================
    const reqOf = (id) => db.get('SELECT * FROM hr_requisitions WHERE id = ?', id) || fail(404, 'Không thấy nhu cầu tuyển dụng');
    const candOf = (id) => db.get('SELECT * FROM hr_candidates WHERE id = ?', id) || fail(404, 'Không thấy ứng viên');
    const candView = (c) => { const { phone_enc, phone_hash, email_hash, cv_enc, ...x } = c; return { ...x, phone: phone_enc ? C.mask(C.decrypt(phone_enc)) : null, has_cv: !!cv_enc, stage_label: STAGE_LABEL[c.stage] }; };
    r.get('/api/hr/requisitions', HR, (q) => {
      const sc = q.scope.sql('branch_id', 'staff');
      return db.all(`SELECT r.*, (SELECT COUNT(*) FROM hr_candidates c WHERE c.requisition_id = r.id) candidates, (SELECT COUNT(*) FROM hr_candidates c WHERE c.requisition_id = r.id AND c.stage = 'hired') hired
        FROM hr_requisitions r WHERE ${sc.sql.replace(/\bbranch_id\b/, 'r.branch_id')} AND (? IS NULL OR r.status = ?) ORDER BY r.id DESC`, ...sc.params, q.query.status ?? null, q.query.status ?? null);
    });
    r.post('/api/hr/requisitions', HR, (q) => {
      const b = q.body; must(String(b.title || '').trim() && String(b.position || '').trim(), 'Cần tiêu đề và vị trí tuyển', 'title');
      const n = Number(b.headcount ?? 1); must(Number.isInteger(n) && n >= 1 && n <= 500, 'Số lượng không hợp lệ', 'headcount');
      if (b.deadline) must(isDate(b.deadline), 'Hạn tuyển không hợp lệ', 'deadline');
      const lo = num(b.salary_min), hi = num(b.salary_max); must(lo == null || hi == null || hi >= lo, 'Mức lương dự kiến: tối đa phải >= tối thiểu', 'salary_max');
      const branch = Number(b.branch_id) || q.user.branch_id || 1; if (!q.scope.has(branch, 'staff')) fail(403, 'Chi nhánh ngoài phạm vi của bạn');
      const { id } = db.run(`INSERT INTO hr_requisitions(title, position, department, headcount, requirements, license_required, salary_min, salary_max, deadline, branch_id, created_by) VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
        b.title.trim(), b.position.trim(), b.department || null, n, b.requirements || null, b.license_required ? 1 : 0, lo, hi, b.deadline || null, branch, q.user.id);
      q.audit('create', 'hr_requisition', id); return { id };
    });
    r.put('/api/hr/requisitions/:id', HR, (q) => {
      const x = reqOf(Number(q.params.id)); if (!q.scope.has(x.branch_id, 'staff')) fail(403, 'Ngoài phạm vi của bạn');
      if (q.body.status !== undefined) { must(['open', 'closed', 'filled'].includes(q.body.status), 'Trạng thái không hợp lệ', 'status'); db.run('UPDATE hr_requisitions SET status = ? WHERE id = ?', q.body.status, x.id); }
      if (q.body.deadline !== undefined) db.run('UPDATE hr_requisitions SET deadline = ? WHERE id = ?', q.body.deadline || null, x.id);
      q.audit('update', 'hr_requisition', x.id, q.body); return { ok: true };
    });
    r.get('/api/hr/candidates', HR, (q) => {
      const rows = db.all(`SELECT c.*, r.title req_title, r.position req_position, r.branch_id FROM hr_candidates c LEFT JOIN hr_requisitions r ON r.id = c.requisition_id
        WHERE (? IS NULL OR c.requisition_id = ?) AND (? IS NULL OR c.stage = ?) ORDER BY c.id DESC LIMIT 500`, q.query.requisition_id ?? null, q.query.requisition_id ?? null, q.query.stage ?? null, q.query.stage ?? null)
        .filter(c => c.branch_id == null || q.scope.has(c.branch_id, 'staff'));
      q.audit('list', 'hr_candidate', null); return rows.map(candView);
    });
    r.post('/api/hr/candidates', HR, (q) => {
      const b = q.body; must(String(b.full_name || '').trim(), 'Cần họ tên ứng viên', 'full_name');
      const phone = normPhone(b.phone), email = String(b.email || '').trim().toLowerCase();
      must(phone || email, 'Cần số điện thoại hoặc email để chặn trùng', 'phone');
      if (phone) must(/^\+?\d{8,15}$/.test(phone), 'Số điện thoại không hợp lệ', 'phone');
      if (email) must(/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email), 'Email không hợp lệ', 'email');
      if (b.requisition_id) { const rq = reqOf(Number(b.requisition_id)); if (!q.scope.has(rq.branch_id, 'staff')) fail(403, 'Ngoài phạm vi của bạn'); }
      const ph = phone ? C.blindHash(phone) : null, eh = email ? C.blindHash(email) : null;
      const dup = (ph && db.get('SELECT id, full_name FROM hr_candidates WHERE phone_hash = ?', ph)) || (eh && db.get('SELECT id, full_name FROM hr_candidates WHERE email_hash = ?', eh));
      if (dup && b.allow_duplicate !== true) fail(409, `Ứng viên trùng số điện thoại/email với hồ sơ #${dup.id} (${dup.full_name})`, { duplicate_of: dup.id });
      let cv = null;
      if (b.cv_data) { must(typeof b.cv_data === 'string' && b.cv_data.length <= 1.4e6, 'CV tối đa khoảng 1 MB', 'cv_data'); cv = C.encrypt(b.cv_data); }
      if (b.license_expires) must(isDate(b.license_expires), 'Hạn chứng chỉ không hợp lệ', 'license_expires');
      const { id } = db.tx(() => {
        const x = db.run(`INSERT INTO hr_candidates(requisition_id, full_name, phone_enc, phone_hash, email, email_hash, source, cv_name, cv_enc, license_no, license_expires, notes, created_by) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
          b.requisition_id ? Number(b.requisition_id) : null, b.full_name.trim(), phone ? C.encrypt(phone) : null, ph, email || null, eh, b.source || null, b.cv_name || null, cv, b.license_no || null, b.license_expires || null, b.notes || null, q.user.id);
        db.run('INSERT INTO hr_candidate_events(candidate_id, from_stage, to_stage, note, by_user) VALUES (?,?,?,?,?)', x.id, null, 'new', 'Tạo hồ sơ', q.user.id); return x;
      });
      q.audit('create', 'hr_candidate', id, { duplicate: !!dup }); return { id, warning: dup ? `Trùng với ứng viên #${dup.id}` : null };
    });
    r.get('/api/hr/candidates/:id', HR, (q) => {
      const c = candOf(Number(q.params.id)); q.audit('view', 'hr_candidate', c.id);
      return { ...candView(c), events: db.all('SELECT * FROM hr_candidate_events WHERE candidate_id = ? ORDER BY id', c.id), interviews: db.all('SELECT * FROM hr_interviews WHERE candidate_id = ? ORDER BY at', c.id) };
    });
    r.get('/api/hr/candidates/:id/cv', HR, (q) => {
      const c = candOf(Number(q.params.id)); if (!c.cv_enc) fail(404, 'Ứng viên chưa có CV'); q.audit('download', 'hr_candidate_cv', c.id);
      return { name: c.cv_name, data: C.decrypt(c.cv_enc) };
    });
    // Chuyển bước: tiến theo thứ tự (new > screening > interview > offer > hired), từ chối từ bất kỳ bước nào. Vị trí y tế cần chứng chỉ hành nghề còn hạn từ bước đề nghị.
    r.post('/api/hr/candidates/:id/stage', HR, (q) => {
      const c = candOf(Number(q.params.id)), to = q.body.stage;
      must(STAGES.includes(to), 'Bước không hợp lệ', 'stage');
      if (['hired', 'rejected'].includes(c.stage)) fail(409, 'Ứng viên đã kết thúc quy trình');
      if (to === 'rejected') must(String(q.body.note || '').trim().length >= 3, 'Cần ghi lý do từ chối', 'note');
      else if (STAGES.indexOf(to) !== STAGES.indexOf(c.stage) + 1) fail(409, `Không chuyển trực tiếp từ "${STAGE_LABEL[c.stage]}" sang "${STAGE_LABEL[to]}"`);
      const rq = c.requisition_id ? reqOf(c.requisition_id) : null;
      if (rq?.license_required && ['offer', 'hired'].includes(to)) {
        if (!c.license_no || !c.license_expires) fail(409, 'Vị trí y tế: cần số và hạn chứng chỉ hành nghề của ứng viên');
        if (c.license_expires.slice(0, 10) < today()) fail(409, 'Chứng chỉ hành nghề của ứng viên đã hết hạn');
      }
      db.tx(() => { db.run('UPDATE hr_candidates SET stage = ? WHERE id = ?', to, c.id); db.run('INSERT INTO hr_candidate_events(candidate_id, from_stage, to_stage, note, by_user) VALUES (?,?,?,?,?)', c.id, c.stage, to, q.body.note || null, q.user.id); });
      q.audit('stage', 'hr_candidate', c.id, { from: c.stage, to }); return { ok: true, stage: to };
    });
    r.put('/api/hr/candidates/:id/license', HR, (q) => {
      const c = candOf(Number(q.params.id)); must(String(q.body.license_no || '').trim() && isDate(q.body.license_expires), 'Cần số và hạn chứng chỉ (YYYY-MM-DD)', 'license_no');
      db.run('UPDATE hr_candidates SET license_no = ?, license_expires = ? WHERE id = ?', q.body.license_no, q.body.license_expires, c.id); q.audit('update', 'hr_candidate', c.id, { license: true }); return { ok: true };
    });
    r.post('/api/hr/candidates/:id/interviews', HR, (q) => {
      const c = candOf(Number(q.params.id)), b = q.body; must(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(b.at || ''), 'Cần giờ phỏng vấn (YYYY-MM-DDTHH:mm)', 'at');
      if (b.interviewer_user_id) must(db.get('SELECT 1 FROM users WHERE id = ? AND active = 1', Number(b.interviewer_user_id)), 'Người phỏng vấn không tồn tại', 'interviewer_user_id');
      const { id } = db.run('INSERT INTO hr_interviews(candidate_id, at, interviewer_user_id, location, created_by) VALUES (?,?,?,?,?)', c.id, b.at, b.interviewer_user_id ? Number(b.interviewer_user_id) : null, b.location || null, q.user.id);
      H.notify(b.interviewer_user_id ? Number(b.interviewer_user_id) : null, `Lịch phỏng vấn ${c.full_name} lúc ${b.at.replace('T', ' ')}`, b.location || null, 'hr_recruit');
      q.audit('create', 'hr_interview', id, { candidate_id: c.id }); return { id };
    });
    r.post('/api/hr/interviews/:id/result', HR, (q) => {
      const i = db.get('SELECT * FROM hr_interviews WHERE id = ?', Number(q.params.id)) || fail(404, 'Không thấy lịch phỏng vấn');
      const sc = num(q.body.score); must(sc != null && sc >= 0 && sc <= 10, 'Điểm từ 0 đến 10', 'score');
      db.run(`UPDATE hr_interviews SET score = ?, comment = ?, status = 'done' WHERE id = ?`, sc, q.body.comment || null, i.id); q.audit('result', 'hr_interview', i.id); return { ok: true };
    });
    // Nhắc người phỏng vấn: lịch trong N giờ tới (mặc định 24); ghi thông báo cho người phỏng vấn.
    r.get('/api/hr/interviews/upcoming', HR, (q) => {
      const hours = Math.min(Number(q.query.hours) || 24, 24 * 30), now = new Date(), toIso = (d) => d.toLocaleDateString('sv-SE') + 'T' + d.toLocaleTimeString('sv-SE').slice(0, 5);
      return db.all(`SELECT i.*, c.full_name candidate FROM hr_interviews i JOIN hr_candidates c ON c.id = i.candidate_id WHERE i.status = 'scheduled' AND i.at >= ? AND i.at <= ? ORDER BY i.at`, toIso(now), toIso(new Date(now.getTime() + hours * 3600e3)));
    });
    // Chuyển ứng viên nhận việc thành nhân viên: điền sẵn họ tên, SĐT, email, vị trí, phòng ban; tạo hợp đồng thử việc nếu có lương.
    r.post('/api/hr/candidates/:id/convert', HR, (q) => {
      const c = candOf(Number(q.params.id)), b = q.body;
      if (c.employee_id) fail(409, 'Ứng viên đã được chuyển thành nhân viên');
      if (!['offer', 'hired'].includes(c.stage)) fail(409, 'Chỉ chuyển ứng viên ở bước Đề nghị hoặc Nhận việc');
      const rq = c.requisition_id ? reqOf(c.requisition_id) : null;
      const emp = { full_name: c.full_name, phone: c.phone_enc ? C.decrypt(c.phone_enc) : undefined, email: c.email || undefined, position: rq?.position, department: rq?.department, branch_id: rq?.branch_id, ...b };
      for (const k of ['dob', 'national_id', 'join_date']) must(emp[k], `Còn thiếu ${{ dob: 'ngày sinh', national_id: 'CCCD', join_date: 'ngày vào làm' }[k]}`, k);
      must(emp.position, 'Cần chức danh (không có nhu cầu tuyển liên kết)', 'position');
      const out = db.tx(() => {
        const e = H.createEmployee(emp, q, true);
        let contract = null;
        if (b.base_salary) {
          const days = Number(b.probation_days ?? 60), end = addDays(emp.join_date, days - 1);
          const q2 = Object.create(q, { body: { value: { employee_id: e.id, type: 'probation', start_date: emp.join_date, end_date: end, base_salary: Number(b.base_salary), probation_level: b.probation_level || 'university' } } });
          contract = H.createContract(q2).id;
        }
        db.run(`UPDATE hr_candidates SET employee_id = ?, stage = 'hired' WHERE id = ?`, e.id, c.id);
        if (c.stage !== 'hired') db.run('INSERT INTO hr_candidate_events(candidate_id, from_stage, to_stage, note, by_user) VALUES (?,?,?,?,?)', c.id, c.stage, 'hired', 'Chuyển thành nhân viên', q.user.id);
        return { employee_id: e.id, code: e.code, contract_id: contract };
      });
      q.audit('convert', 'hr_candidate', c.id, out); return out;
    });
    r.get('/api/hr/recruit/report', HR, (q) => {
      const rows = db.all(`SELECT c.source, c.stage, r.position FROM hr_candidates c LEFT JOIN hr_requisitions r ON r.id = c.requisition_id`);
      const by = (k) => { const m = new Map(); for (const x of rows) { const key = x[k] || '(không rõ)', o = m.get(key) ?? { key, total: 0, ...Object.fromEntries(STAGES.map(s => [s, 0])) }; o.total++; o[x.stage]++; m.set(key, o); } return [...m.values()].sort((a, b) => b.total - a.total); };
      return { total: rows.length, by_source: by('source'), by_position: by('position') };
    });

    // ================= NS-23 Đào tạo =================
    const courseOf = (id) => db.get('SELECT * FROM hr_courses WHERE id = ?', id) || fail(404, 'Không thấy khóa đào tạo');
    const cmeOf = (empId, year) => db.get(`SELECT COALESCE(SUM(en.cme_awarded),0) h FROM hr_course_enrollments en WHERE en.employee_id = ? AND en.status = 'completed' AND (? IS NULL OR substr(en.completed_at,1,4) = ?)`, empId, year ?? null, year ?? null).h;
    r.get('/api/hr/courses', r.ANY, (q) => db.all(`SELECT c.*, (SELECT COUNT(*) FROM hr_course_enrollments e WHERE e.course_id = c.id) enrolled, (SELECT COUNT(*) FROM hr_course_enrollments e WHERE e.course_id = c.id AND e.status = 'completed') completed
      FROM hr_courses c WHERE (? IS NULL OR c.status = ?) ORDER BY c.start_date DESC, c.id DESC`, q.query.status ?? null, q.query.status ?? null));
    r.post('/api/hr/courses', HR, (q) => {
      const b = q.body; must(String(b.title || '').trim(), 'Cần tên khóa', 'title'); must(COURSE_KINDS.includes(b.kind || 'internal'), 'Loại khóa không hợp lệ', 'kind');
      for (const k of ['start_date', 'end_date']) if (b[k]) must(isDate(b[k]), 'Ngày không hợp lệ', k);
      const cme = Number(b.cme_hours ?? (b.kind === 'cme' ? b.hours : 0)) || 0, hours = Number(b.hours) || 0, cost = Number(b.cost) || 0, bond = Number(b.bond_months) || 0;
      must(hours >= 0 && cme >= 0 && cost >= 0 && bond >= 0 && Number.isInteger(cost) && Number.isInteger(bond), 'Số giờ, tiết CME, chi phí, tháng cam kết phải không âm (chi phí, tháng là số nguyên)', 'hours');
      const { id } = db.run(`INSERT INTO hr_courses(title, kind, hours, cme_hours, provider, cost, bond_months, mandatory, mandatory_positions, start_date, end_date, location, created_by) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        b.title.trim(), b.kind || 'internal', hours, cme, b.provider || null, cost, bond, b.mandatory ? 1 : 0, [].concat(b.mandatory_positions || []).join(',') || null, b.start_date || null, b.end_date || null, b.location || null, q.user.id);
      q.audit('create', 'hr_course', id); return { id };
    });
    r.post('/api/hr/courses/:id/enroll', r.ANY, (q) => {
      const c = courseOf(Number(q.params.id)); if (c.status === 'cancelled') fail(409, 'Khóa đã hủy');
      const ids = priv(q, HR) && q.body.employee_ids ? [].concat(q.body.employee_ids).map(Number) : [(myEmp(q) || fail(404, 'Tài khoản chưa liên kết hồ sơ nhân viên')).id];
      let n = 0; for (const id of ids) { const e = empOf(id); n += db.run('INSERT OR IGNORE INTO hr_course_enrollments(course_id, employee_id, by_user) VALUES (?,?,?)', c.id, e.id, q.user.id).changes; H.notify(e.user_id, `Bạn được đăng ký khóa: ${c.title}`, c.start_date, 'hr_training'); }
      q.audit('enroll', 'hr_course', c.id, { count: n }); return { enrolled: n };
    });
    r.get('/api/hr/courses/:id/enrollments', HR, (q) => inScopeRows(q, db.all(`SELECT en.*, e.full_name, e.code, e.position, en.cert_name FROM hr_course_enrollments en JOIN hr_employees e ON e.id = en.employee_id WHERE en.course_id = ? ORDER BY e.full_name`, Number(q.params.id)).map(({ cert_enc, ...x }) => x)));
    // Điểm danh/kết quả: completed cộng tiết CME của khóa vào hồ sơ nhân viên (cme_awarded).
    r.post('/api/hr/courses/:id/attendance', HR, (q) => {
      const c = courseOf(Number(q.params.id)), list = [].concat(q.body.results || []); must(list.length, 'Cần danh sách kết quả', 'results');
      let n = 0;
      db.tx(() => { for (const x of list) {
        const e = empOf(Number(x.employee_id)); must(['attended', 'absent', 'completed', 'failed'].includes(x.status), 'Trạng thái không hợp lệ', 'status');
        if (x.score != null) must(Number(x.score) >= 0 && Number(x.score) <= 100, 'Điểm từ 0 đến 100', 'score');
        db.run(`INSERT OR IGNORE INTO hr_course_enrollments(course_id, employee_id, by_user) VALUES (?,?,?)`, c.id, e.id, q.user.id);
        db.run(`UPDATE hr_course_enrollments SET status = ?, score = ?, cme_awarded = ?, completed_at = ?, by_user = ? WHERE course_id = ? AND employee_id = ?`, x.status, x.score ?? null, x.status === 'completed' ? c.cme_hours : 0, x.status === 'completed' ? today() : null, q.user.id, c.id, e.id);
        n++;
      } });
      q.audit('attendance', 'hr_course', c.id, { count: n }); return { updated: n };
    });
    r.post('/api/hr/courses/:id/certificate', HR, (q) => {
      const c = courseOf(Number(q.params.id)), e = empOf(Number(q.body.employee_id)); must(typeof q.body.data === 'string' && q.body.data.length > 0 && q.body.data.length <= 1.4e6, 'Chứng nhận tối đa khoảng 1 MB', 'data');
      const en = db.get('SELECT * FROM hr_course_enrollments WHERE course_id = ? AND employee_id = ?', c.id, e.id) || fail(404, 'Nhân viên chưa đăng ký khóa này');
      db.run('UPDATE hr_course_enrollments SET cert_name = ?, cert_enc = ? WHERE id = ?', q.body.name || 'chung-nhan', C.encrypt(q.body.data), en.id); q.audit('attach', 'hr_course_certificate', en.id); return { ok: true };
    });
    r.get('/api/hr/enrollments/:id/certificate', r.ANY, (q) => {
      const en = db.get('SELECT * FROM hr_course_enrollments WHERE id = ?', Number(q.params.id)) || fail(404, 'Không thấy'), e = empOf(en.employee_id);
      if (!priv(q, HR) && e.user_id !== q.user.id) fail(403, 'Không có quyền'); if (!en.cert_enc) fail(404, 'Chưa có chứng nhận'); q.audit('download', 'hr_course_certificate', en.id);
      return { name: en.cert_name, data: C.decrypt(en.cert_enc) };
    });
    r.get('/api/hr/employees/:id/training', r.ANY, (q) => {
      const e = empOf(Number(q.params.id)); if (!H.canSee(q, e)) fail(403, 'Không có quyền');
      const rows = db.all(`SELECT en.id, en.status, en.score, en.cme_awarded, en.completed_at, en.cert_name, c.title, c.kind, c.hours, c.cme_hours, c.cost, c.bond_months FROM hr_course_enrollments en JOIN hr_courses c ON c.id = en.course_id WHERE en.employee_id = ? ORDER BY en.id DESC`, e.id);
      return { employee_id: e.id, cme_total: cmeOf(e.id), cme_year: cmeOf(e.id, String(new Date().getFullYear())), enrollments: rows };
    });
    // Nhân viên chưa hoàn thành khóa bắt buộc (theo chức danh nếu khóa khai báo mandatory_positions).
    r.get('/api/hr/training/overdue', HR, (q) => {
      const sc = q.scope.sql('branch_id', 'staff'), emps = db.all(`SELECT * FROM hr_employees WHERE status <> 'resigned' AND ${sc.sql}`, ...sc.params), out = [];
      for (const c of db.all(`SELECT * FROM hr_courses WHERE mandatory = 1 AND status <> 'cancelled' AND (? IS NULL OR id = ?)`, q.query.course_id ?? null, q.query.course_id ?? null)) {
        const pos = c.mandatory_positions ? c.mandatory_positions.split(',') : null;
        for (const e of emps) {
          if (pos && !pos.includes(e.position)) continue;
          if (db.get(`SELECT 1 FROM hr_course_enrollments WHERE course_id = ? AND employee_id = ? AND status = 'completed'`, c.id, e.id)) continue;
          out.push({ course_id: c.id, course: c.title, employee_id: e.id, code: e.code, full_name: e.full_name, position: e.position, end_date: c.end_date });
        }
      }
      return out;
    });
    r.post('/api/hr/training/remind', HR, (q) => {
      const sc = q.scope.sql('branch_id', 'staff'), emps = db.all(`SELECT * FROM hr_employees WHERE status <> 'resigned' AND user_id IS NOT NULL AND ${sc.sql}`, ...sc.params); let n = 0;
      for (const c of db.all(`SELECT * FROM hr_courses WHERE mandatory = 1 AND status <> 'cancelled'`)) for (const e of emps) {
        const pos = c.mandatory_positions ? c.mandatory_positions.split(',') : null; if (pos && !pos.includes(e.position)) continue;
        if (db.get(`SELECT 1 FROM hr_course_enrollments WHERE course_id = ? AND employee_id = ? AND status = 'completed'`, c.id, e.id)) continue;
        H.notify(e.user_id, `Nhắc hoàn thành khóa bắt buộc: ${c.title}`, c.end_date, 'hr_training'); n++;
      }
      q.audit('remind', 'hr_training', null, { count: n }); return { reminded: n };
    });

    // ================= NS-24 Cổng nhân viên =================
    // Một lời gọi tổng hợp dữ liệu của chính người dùng (không nhận employee_id: không truy cập dữ liệu người khác).
    r.get('/api/hr/portal', r.ANY, (q) => {
      const e = myEmp(q); const unread = db.get('SELECT COUNT(*) n FROM hr_notifications WHERE user_id = ? AND read_at IS NULL', q.user.id).n;
      if (!e) return { employee: null, unread };
      const t = today(), y = new Date().getFullYear(), c = db.get(`SELECT id, number, type, start_date, end_date, base_salary FROM hr_contracts WHERE employee_id = ? AND status = 'active' ORDER BY start_date DESC LIMIT 1`, e.id);
      const quota = H.leaveQuota(e, y, q.legal), used = H.leaveUsed(e.id, y), pct = Number(lk(q.legal, 'hr.advance_max_pct', 0.5));
      const owed = db.get(`SELECT COALESCE(SUM(amount - repaid),0) n FROM hr_advances WHERE employee_id = ? AND status IN ('pending','approved','paid')`, e.id).n;
      q.audit('view', 'hr_portal', e.id);
      return { employee: H.present(q, e), unread, contract: c, leave: { year: y, quota, used, remaining: quota - used, comp_hours: H.compBalance(e.id) },
        advance: { outstanding: owed, limit: c ? Math.round(c.base_salary * pct) : 0 },
        shifts: db.all(`SELECT work_date, start_time, end_time, name, room, branch_id FROM hr_shifts WHERE employee_id = ? AND status = 'active' AND published = 1 AND work_date >= ? AND work_date <= ? ORDER BY work_date, start_time`, e.id, t, addDays(t, 14)),
        today_attendance: db.get('SELECT check_in, check_out, late_min FROM hr_attendance WHERE employee_id = ? AND work_date = ?', e.id, t) ?? null,
        pending: { leaves: db.get(`SELECT COUNT(*) n FROM hr_leaves WHERE employee_id = ? AND status = 'pending'`, e.id).n, overtime: db.get(`SELECT COUNT(*) n FROM hr_overtime WHERE employee_id = ? AND status = 'pending'`, e.id).n,
          advances: db.get(`SELECT COUNT(*) n FROM hr_advances WHERE employee_id = ? AND status = 'pending'`, e.id).n, profile_changes: db.get(`SELECT COUNT(*) n FROM hr_profile_changes WHERE employee_id = ? AND status = 'pending'`, e.id).n },
        payslips: db.all(`SELECT s.id, p.month, s.net FROM hr_payslips s JOIN hr_pay_periods p ON p.id = s.period_id WHERE s.employee_id = ? AND p.status = 'locked' ORDER BY p.month DESC LIMIT 12`, e.id),
        contracts: db.all('SELECT id, number, type, start_date, end_date, status FROM hr_contracts WHERE employee_id = ? ORDER BY start_date DESC', e.id),
        training: { cme_total: cmeOf(e.id), cme_year: cmeOf(e.id, String(y)) } };
    });
    // Cập nhật thông tin cá nhân: trường thường (SĐT, email, địa chỉ, liên hệ khẩn) áp dụng ngay; trường nhạy cảm chờ nhân sự duyệt.
    r.post('/api/hr/portal/profile', r.ANY, (q) => {
      const e = myEmp(q) || fail(404, 'Tài khoản chưa liên kết hồ sơ nhân viên'), b = q.body, applied = [], pending = [];
      for (const k of Object.keys(b)) {
        if (!SELF_FIELDS.includes(k) && !SENSITIVE_FIELDS.includes(k)) fail(400, `Trường "${k}" không được tự cập nhật`, { field: k });
        const v = String(b[k] ?? '').trim(); if (v === String(e[k] ?? '')) continue;
        if (k === 'email' && v) must(/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v), 'Email không hợp lệ', k);
        if (k === 'dob') must(isDate(v), 'Ngày sinh không hợp lệ', k);
        if (k === 'full_name') must(v.length >= 2, 'Họ tên không hợp lệ', k);
        if (SELF_FIELDS.includes(k)) {
          db.run(`UPDATE hr_employees SET ${k} = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`, v || null, e.id);
          db.run('INSERT INTO hr_employee_history(employee_id, field, old_value, new_value, by_user) VALUES (?,?,?,?,?)', e.id, k, e[k] ?? null, v || null, q.user.id); applied.push(k);
        } else {
          if (db.get(`SELECT 1 FROM hr_profile_changes WHERE employee_id = ? AND field = ? AND status = 'pending'`, e.id, k)) fail(409, `Đã có yêu cầu đổi "${k}" đang chờ duyệt`, { field: k });
          db.run('INSERT INTO hr_profile_changes(employee_id, field, old_value, new_value, requested_by) VALUES (?,?,?,?,?)', e.id, k, e[k] ?? null, v || null, q.user.id); pending.push(k);
        }
      }
      q.audit('update_profile', 'hr_employee', e.id, { applied, pending }); return { applied, pending };
    });
    r.get('/api/hr/profile-changes', r.ANY, (q) => {
      const base = `SELECT p.*, e.full_name, e.code FROM hr_profile_changes p JOIN hr_employees e ON e.id = p.employee_id`, st = q.query.status ?? null;
      if (priv(q, HR)) return db.all(base + ' WHERE (? IS NULL OR p.status = ?) ORDER BY p.id DESC LIMIT 200', st, st);
      const me = myEmp(q); return me ? db.all(base + ' WHERE p.employee_id = ? ORDER BY p.id DESC', me.id) : [];
    });
    r.post('/api/hr/profile-changes/:id/decide', HR, (q) => {
      const p = db.get('SELECT * FROM hr_profile_changes WHERE id = ?', Number(q.params.id)) || fail(404, 'Không thấy yêu cầu'), e = empOf(p.employee_id);
      if (p.status !== 'pending') fail(409, 'Yêu cầu đã được xử lý');
      if (e.user_id === q.user.id) fail(403, 'Không tự duyệt thay đổi hồ sơ của chính mình');
      const ok = q.body.approve !== false;
      if (ok && p.field === 'tax_code' && p.new_value && db.get('SELECT 1 FROM hr_employees WHERE tax_code_hash = bl_hash(?) AND id <> ?', p.new_value, e.id)) fail(409, 'Mã số thuế đã tồn tại');
      db.tx(() => {
        db.run('UPDATE hr_profile_changes SET status = ?, decided_by = ?, decided_at = CURRENT_TIMESTAMP, note = ? WHERE id = ?', ok ? 'approved' : 'rejected', q.user.id, q.body.note || null, p.id);
        if (ok) { db.run(`UPDATE hr_employees SET ${p.field} = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`, p.new_value, e.id);
          db.run('INSERT INTO hr_employee_history(employee_id, field, old_value, new_value, by_user) VALUES (?,?,?,?,?)', e.id, p.field, p.old_value, p.new_value, q.user.id); }
      });
      H.notify(e.user_id, `Yêu cầu đổi ${p.field} đã ${ok ? 'được duyệt' : 'bị từ chối'}`, q.body.note || null, 'hr_portal');
      q.audit(ok ? 'approve' : 'reject', 'hr_profile_change', p.id); return { ok: true };
    });

    // ================= NS-25 Nghỉ việc và bàn giao =================
    const obOf = (id) => { const o = db.get('SELECT * FROM hr_offboardings WHERE id = ?', id) || fail(404, 'Không thấy hồ sơ nghỉ việc'); empOf(o.employee_id); return o; };
    // Hiệu lực ngày nghỉ: đặt trạng thái Đã nghỉ việc, khóa tài khoản đăng nhập, hủy các ca sau ngày nghỉ. Gọi định kỳ (10 phút) và khi có yêu cầu liên quan.
    // Ghi tài khoản (users.active, sessions) trực tiếp vì lõi chưa có hàm vô hiệu hóa tài khoản: xem đề xuất sửa core.
    H.sweepResign = () => {
      let n = 0;
      for (const o of db.all(`SELECT * FROM hr_offboardings WHERE status = 'completed' AND locked_at IS NULL AND last_day <= ?`, today())) {
        const e = db.get('SELECT * FROM hr_employees WHERE id = ?', o.employee_id); if (!e) continue;
        db.tx(() => {
          if (e.status !== 'resigned') { db.run(`UPDATE hr_employees SET status = 'resigned', resigned_at = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`, o.last_day, e.id);
            db.run('INSERT INTO hr_employee_history(employee_id, field, old_value, new_value, by_user) VALUES (?,?,?,?,?)', e.id, 'status', e.status, 'resigned', o.completed_by); }
          if (e.user_id) { db.run(`UPDATE users SET active = 0 WHERE id = ? AND COALESCE(kind, 'staff') = 'staff'`, e.user_id); db.run('DELETE FROM sessions WHERE user_id = ?', e.user_id); }
          db.run(`UPDATE hr_shifts SET status = 'cancelled' WHERE employee_id = ? AND work_date > ? AND status = 'active'`, e.id, o.last_day);
          db.run('UPDATE hr_offboardings SET locked_at = CURRENT_TIMESTAMP WHERE id = ?', o.id);
          H.enqueue?.('employee_status', `emp:${e.id}`, { employee_id: e.id, user_id: e.user_id, status: 'resigned', effective: o.last_day });
        }); n++;
      }
      return n;
    };
    { const t = setInterval(runtime.leaderOnly(() => { try { H.sweepResign(); } catch { /* CSDL đã đóng */ } }), 600000); t.unref?.(); }
    r.get('/api/hr/offboardings', VIEW, (q) => {
      H.sweepResign();
      return db.all(`SELECT o.*, e.full_name, e.code, e.position, (SELECT COUNT(*) FROM hr_offboard_items i WHERE i.offboarding_id = o.id AND i.required = 1 AND i.done = 0) pending_items FROM hr_offboardings o JOIN hr_employees e ON e.id = o.employee_id
        WHERE (? IS NULL OR o.status = ?) ORDER BY o.id DESC LIMIT 300`, q.query.status ?? null, q.query.status ?? null);
    });
    r.post('/api/hr/offboardings', HR, (q) => {
      const b = q.body, e = empOf(Number(b.employee_id)); must(isDate(b.notice_date) && isDate(b.last_day), 'Cần ngày báo nghỉ và ngày nghỉ cuối (YYYY-MM-DD)', 'last_day');
      must(b.last_day >= b.notice_date, 'Ngày nghỉ cuối phải sau ngày báo nghỉ', 'last_day');
      if (e.status === 'resigned') fail(409, 'Nhân viên đã nghỉ việc');
      if (db.get(`SELECT 1 FROM hr_offboardings WHERE employee_id = ? AND status = 'open'`, e.id)) fail(409, 'Nhân viên đã có hồ sơ nghỉ việc đang mở');
      const c = db.get(`SELECT type FROM hr_contracts WHERE employee_id = ? AND status = 'active' ORDER BY start_date DESC LIMIT 1`, e.id);
      // Báo trước tối thiểu (BLLĐ 2019 Đ35, khóa labor.resign_notice_days): không xác định thời hạn 45, xác định thời hạn 30, thử việc/ngắn hạn 3 ngày.
      const rule = { indefinite: 45, fixed: 30, probation: 3, service: 3, ...(lk(q.legal, 'labor.resign_notice_days', {}) || {}) };
      const need = b.kind === 'termination' ? 0 : Number(rule[c?.type] ?? 45), given = daysBetween(b.notice_date, b.last_day), short = given < need ? 1 : 0;
      const isMed = /bác sĩ|điều dưỡng|kỹ thuật viên|dược/i.test(e.position);
      const id = db.tx(() => {
        const o = db.run(`INSERT INTO hr_offboardings(employee_id, kind, notice_date, last_day, reason, short_notice, required_notice_days, created_by) VALUES (?,?,?,?,?,?,?,?)`, e.id, b.kind || 'resignation', b.notice_date, b.last_day, b.reason || null, short, need, q.user.id).id;
        for (const [cat, label, req] of DEFAULT_OFFBOARD) db.run('INSERT INTO hr_offboard_items(offboarding_id, category, label, required) VALUES (?,?,?,?)', o, cat, label, cat === 'records' && !isMed && !e.user_id ? 0 : req);
        return o;
      });
      q.audit('create', 'hr_offboarding', id, { employee_id: e.id });
      return { id, short_notice: !!short, required_notice_days: need, given_notice_days: given, warning: short ? `Báo trước ${given} ngày, ít hơn quy định ${need} ngày` : null };
    });
    r.get('/api/hr/offboardings/:id', VIEW, (q) => {
      const o = obOf(Number(q.params.id)), e = db.get('SELECT * FROM hr_employees WHERE id = ?', o.employee_id);
      const aff = e.user_id ? H.affectedByLeave(e, o.last_day, '9999-12-31') : { visits: [], appointments: [] };
      return { ...o, employee: { id: e.id, code: e.code, full_name: e.full_name, position: e.position }, items: db.all('SELECT * FROM hr_offboard_items WHERE offboarding_id = ? ORDER BY id', o.id), affected_appointments: aff.appointments, affected_visits: aff.visits };
    });
    r.post('/api/hr/offboard-items/:id', HR, (q) => {
      const i = db.get('SELECT * FROM hr_offboard_items WHERE id = ?', Number(q.params.id)) || fail(404, 'Không thấy mục'); const o = obOf(i.offboarding_id);
      if (o.status !== 'open') fail(409, 'Hồ sơ nghỉ việc đã đóng');
      const done = q.body.done !== false; db.run('UPDATE hr_offboard_items SET done = ?, note = ?, done_by = ?, done_at = ? WHERE id = ?', done ? 1 : 0, q.body.note || null, done ? q.user.id : null, done ? new Date().toISOString() : null, i.id);
      q.audit('check', 'hr_offboard_item', i.id, { done }); return { ok: true };
    });
    // Số liệu chốt lương cuối: phép năm chưa nghỉ (quy ra tiền theo lương/ngày công chuẩn), trợ cấp thôi việc ước tính; tạm ứng còn nợ tự trừ ở kỳ lương cuối.
    // [C: trợ cấp thôi việc = 1/2 tháng lương mỗi năm làm việc chưa tham gia BHTN (BLLĐ 2019 Đ46), cần kế toán/pháp chế xác nhận]
    const settlement = (q, o) => {
      const e = db.get('SELECT * FROM hr_employees WHERE id = ?', o.employee_id), y = Number(o.last_day.slice(0, 4));
      const c = db.get(`SELECT * FROM hr_contracts WHERE employee_id = ? AND status <> 'terminated' ORDER BY start_date DESC LIMIT 1`, e.id), base = c?.base_salary ?? 0;
      const std = Number(lk(q.legal, 'hr.standard_days', 26)), quota = H.leaveQuota(e, y, q.legal), monthsDone = Math.min(12, Number(o.last_day.slice(5, 7)) - (e.join_date.slice(0, 4) === String(y) ? Number(e.join_date.slice(5, 7)) - 1 : 0) - (Number(o.last_day.slice(8, 10)) < 15 ? 1 : 0));
      const earned = Math.round(quota * Math.max(0, monthsDone) / 12 * 10) / 10, unused = Math.max(0, Math.round((earned - H.leaveUsed(e.id, y)) * 10) / 10);
      const uninsuredMonths = sum(db.all(`SELECT type, start_date, COALESCE(end_date, ?) end_date FROM hr_contracts WHERE employee_id = ? AND type IN ('probation','service')`, o.last_day, e.id), x => Math.max(0, daysBetween(x.start_date, x.end_date) / 30));
      const mult = Number(lk(q.legal, 'labor.severance_months_per_year', 0.5));
      const severance = o.kind === 'termination' ? 0 : Math.round(base * mult * Math.max(0, uninsuredMonths / 12));   // shortcut: chỉ tính thời gian thử việc/cộng tác (chưa đóng BHTN); thời gian đóng BHTN không có trợ cấp
      const adv = db.get(`SELECT COALESCE(SUM(amount - repaid),0) n FROM hr_advances WHERE employee_id = ? AND status = 'paid'`, e.id).n;
      return { employee_id: e.id, last_day: o.last_day, base_salary: base, leave_quota: quota, leave_earned: earned, leave_unused_days: unused, leave_payout: Math.round(base / std * unused), severance_estimate: severance,
        advance_outstanding: adv, note: 'Phép năm tính theo tháng đã làm trong năm; trợ cấp thôi việc ước tính [C: cần kế toán/pháp chế xác nhận]; dư nợ tạm ứng tự trừ vào lương kỳ cuối.' };
    };
    r.get('/api/hr/offboardings/:id/settlement', PAY, (q) => settlement(q, obOf(Number(q.params.id))));
    // Tạo khoản thưởng chờ duyệt cho phần phép năm/trợ cấp vào tháng nghỉ (hoặc tháng gần nhất chưa khóa); phải được duyệt như thưởng thường.
    r.post('/api/hr/offboardings/:id/apply-settlement', PAY, (q) => {
      const o = obOf(Number(q.params.id)), s = settlement(q, o); let month = o.last_day.slice(0, 7);
      while (db.get(`SELECT 1 FROM hr_pay_periods WHERE month = ? AND status = 'locked'`, month)) month = addMonths(month + '-01', 1).slice(0, 7);
      if (db.get(`SELECT 1 FROM hr_adjustments WHERE employee_id = ? AND reason LIKE 'Quyết toán nghỉ việc%' AND status IN ('pending','approved')`, o.employee_id)) fail(409, 'Đã tạo khoản quyết toán nghỉ việc cho nhân viên này');
      const ids = [];
      if (s.leave_payout > 0) ids.push(db.run(`INSERT INTO hr_adjustments(employee_id, month, kind, amount, reason, status, created_by) VALUES (?,?,?,?,?,'pending',?)`, o.employee_id, month, 'bonus', s.leave_payout, `Quyết toán nghỉ việc: phép năm chưa nghỉ ${s.leave_unused_days} ngày`, q.user.id).id);
      if (s.severance_estimate > 0) ids.push(db.run(`INSERT INTO hr_adjustments(employee_id, month, kind, amount, reason, status, created_by) VALUES (?,?,?,?,?,'pending',?)`, o.employee_id, month, 'bonus', s.severance_estimate, 'Quyết toán nghỉ việc: trợ cấp thôi việc', q.user.id).id);
      q.audit('apply_settlement', 'hr_offboarding', o.id, { month, adjustments: ids }); return { month, adjustment_ids: ids, settlement: s };
    });
    r.post('/api/hr/offboardings/:id/complete', HR, (q) => {
      const o = obOf(Number(q.params.id)); if (o.status !== 'open') fail(409, 'Hồ sơ nghỉ việc đã đóng');
      const missing = db.all('SELECT id, label FROM hr_offboard_items WHERE offboarding_id = ? AND required = 1 AND done = 0', o.id);
      if (missing.length) fail(409, `Còn ${missing.length} mục bàn giao chưa hoàn tất`, { missing });
      db.run(`UPDATE hr_offboardings SET status = 'completed', completed_by = ?, completed_at = CURRENT_TIMESTAMP WHERE id = ?`, q.user.id, o.id);
      const e = db.get('SELECT * FROM hr_employees WHERE id = ?', o.employee_id);
      const aff = e.user_id ? H.affectedByLeave(e, o.last_day, '9999-12-31') : { visits: [], appointments: [] };
      const locked = H.sweepResign() > 0;   // ngày nghỉ đã tới: hiệu lực ngay
      q.audit('complete', 'hr_offboarding', o.id, { last_day: o.last_day }); return { ok: true, effective_now: locked, last_day: o.last_day, affected_appointments: aff.appointments, affected_visits: aff.visits };
    });
    r.post('/api/hr/offboardings/:id/cancel', HR, (q) => {
      const o = obOf(Number(q.params.id)); if (o.status !== 'open') fail(409, 'Hồ sơ nghỉ việc đã đóng'); must(String(q.body.reason || '').trim().length >= 5, 'Cần ghi lý do hủy', 'reason');
      db.run(`UPDATE hr_offboardings SET status = 'cancelled' WHERE id = ?`, o.id); q.audit('cancel', 'hr_offboarding', o.id, { reason: q.body.reason }); return { ok: true };
    });
    r.get('/api/hr/offboardings/:id/certificate', HR.concat('accountant'), (q) => {
      const o = obOf(Number(q.params.id)), e = db.get('SELECT * FROM hr_employees WHERE id = ?', o.employee_id); if (o.status !== 'completed') fail(409, 'Chỉ cấp giấy xác nhận khi đã hoàn tất bàn giao');
      q.audit('export', 'hr_work_certificate', o.id);
      return q.file(`<!doctype html><html lang="vi"><meta charset="utf-8"><title>Giấy xác nhận làm việc</title><body style="font-family:Arial;max-width:640px;margin:30px auto"><h2 style="text-align:center">GIẤY XÁC NHẬN LÀM VIỆC</h2>
<p>Xác nhận ông/bà <b>${esc(e.full_name)}</b> (mã ${esc(e.code)}) đã làm việc tại đơn vị với chức danh <b>${esc(e.position)}</b> từ ngày ${esc(e.join_date)} đến hết ngày ${esc(o.last_day)}.</p>
<p>Hợp đồng lao động chấm dứt theo ${o.kind === 'termination' ? 'quyết định của người sử dụng lao động' : 'đề nghị của người lao động'}. Đơn vị đã chốt sổ bảo hiểm xã hội và cấp chứng từ khấu trừ thuế TNCN theo quy định.</p></body></html>`, 'text/html; charset=utf-8');
    });

    // ================= NS-28 Đánh giá hiệu suất và KPI =================
    const gradeOf = (score, q) => { const cfg = lk(q.legal, 'hr.kpi_grades', null) || Object.fromEntries(GRADES); return Object.entries(cfg).sort((a, b) => b[1] - a[1]).find(([, min]) => score >= min)?.[0] ?? 'C'; };
    const tplOf = (id) => { const t = db.get('SELECT * FROM hr_kpi_templates WHERE id = ?', id) || fail(404, 'Không thấy mẫu KPI'); return { ...t, items: db.all('SELECT * FROM hr_kpi_items WHERE template_id = ? ORDER BY id', t.id) }; };
    const total = (items, scores) => { const w = sum(items, i => i.weight) || 1; return Math.round(sum(items, i => i.weight * Math.min(100, Math.max(0, Number(scores?.[i.id]) || 0))) / w * 10) / 10; };
    // A — đếm việc hoàn thành từ completion_credits, lọc theo phạm vi staff.
    r.get('/api/hr/completed-work', HR, (q) => {
      const from = q.query.from || today().slice(0, 8) + '01', to = q.query.to || today();
      must(isDate(from) && isDate(to) && to >= from, 'Khoảng ngày không hợp lệ (YYYY-MM-DD)');
      if (q.query.group_by && q.query.group_by !== 'user') fail(400, 'group_by chỉ hỗ trợ user');
      const userId = q.query.user_id != null && q.query.user_id !== '' ? Number(q.query.user_id) : null;
      if (userId != null && !Number.isInteger(userId)) fail(400, 'user_id không hợp lệ');
      const branchId = q.query.branch_id != null && q.query.branch_id !== '' ? Number(q.query.branch_id) : null;
      if (branchId != null && (!Number.isInteger(branchId) || !q.scope.has(branchId, 'staff'))) fail(403, 'Chi nhánh ngoài phạm vi nhân sự');
      const branches = branchId != null ? [branchId] : q.scope.branches('staff');
      const svc = ctx.services.completions;
      let preContract = false, partial = false;
      const byUser = new Map();
      for (const b of branches) {
        const s = svc ? svc.summary({ from, to, branchId: b, userId: userId ?? undefined }) : { items: [], pre_contract: false, partial: false };
        preContract = preContract || !!s.pre_contract;
        partial = partial || !!s.partial;
        for (const x of s.items) {
          const cur = byUser.get(x.user_id) || { user_id: x.user_id, full_name: x.full_name, work_count: 0, work_qty: 0, by_role: {} };
          cur.work_count += x.work_count || 0;
          cur.work_qty += x.work_qty || 0;
          for (const [role, qty] of Object.entries(x.by_role || {})) cur.by_role[role] = (cur.by_role[role] || 0) + qty;
          byUser.set(x.user_id, cur);
        }
      }
      return { from, to, timezone: 'Asia/Ho_Chi_Minh', source: 'completion_credits', pre_contract: preContract, partial,
        items: [...byUser.values()], generated_at: new Date().toISOString() };
    });
    r.get('/api/hr/kpi/templates', r.ANY, () => db.all('SELECT * FROM hr_kpi_templates WHERE active = 1 ORDER BY position, id').map(t => tplOf(t.id)));
    r.post('/api/hr/kpi/templates', HR, (q) => {
      const b = q.body; must(String(b.position || '').trim() && String(b.name || '').trim(), 'Cần chức danh và tên mẫu', 'position');
      const items = [].concat(b.items || []); must(items.length > 0, 'Cần ít nhất một tiêu chí', 'items');
      for (const i of items) { must(String(i.name || '').trim() && Number(i.weight) > 0, 'Mỗi tiêu chí cần tên và trọng số > 0', 'items'); must(['manual', 'visits', 'attendance', 'completed_work'].includes(i.source || 'manual'), 'Nguồn tiêu chí không hợp lệ', 'items'); }
      must(Math.abs(sum(items, i => i.weight) - 100) < 0.001, `Tổng trọng số phải bằng 100 (hiện ${sum(items, i => i.weight)})`, 'items');
      const id = db.tx(() => { const t = db.run('INSERT INTO hr_kpi_templates(position, name, created_by) VALUES (?,?,?)', b.position.trim(), b.name.trim(), q.user.id).id;
        for (const i of items) db.run('INSERT INTO hr_kpi_items(template_id, name, weight, target, source) VALUES (?,?,?,?,?)', t, String(i.name).trim(), Number(i.weight), num(i.target), i.source || 'manual'); return t; });
      q.audit('create', 'hr_kpi_template', id); return { id };
    });
    r.get('/api/hr/kpi/cycles', r.ANY, () => db.all('SELECT * FROM hr_kpi_cycles ORDER BY from_date DESC, id DESC'));
    r.post('/api/hr/kpi/cycles', HR, (q) => {
      const b = q.body; must(String(b.name || '').trim() && isDate(b.from_date) && isDate(b.to_date) && b.to_date >= b.from_date, 'Cần tên và khoảng ngày chu kỳ hợp lệ', 'from_date');
      must(['month', 'quarter'].includes(b.kind || 'month'), 'Chu kỳ là month hoặc quarter', 'kind');
      const { id } = db.run('INSERT INTO hr_kpi_cycles(name, kind, from_date, to_date, created_by) VALUES (?,?,?,?,?)', b.name.trim(), b.kind || 'month', b.from_date, b.to_date, q.user.id); q.audit('create', 'hr_kpi_cycle', id); return { id };
    });
    // Mở phiếu đánh giá cho nhân viên theo mẫu của chức danh (hoặc template_id).
    r.post('/api/hr/kpi/cycles/:id/open-reviews', HR, (q) => {
      const cy = db.get('SELECT * FROM hr_kpi_cycles WHERE id = ?', Number(q.params.id)) || fail(404, 'Không thấy chu kỳ'); if (cy.status !== 'open') fail(409, 'Chu kỳ đã đóng');
      const sc = q.scope.sql('branch_id', 'staff'); let n = 0, skipped = 0;
      for (const e of db.all(`SELECT * FROM hr_employees WHERE status <> 'resigned' AND ${sc.sql} AND (? IS NULL OR id IN (${[].concat(q.body.employee_ids || [0]).map(() => '?').join(',')}))`, ...sc.params, q.body.employee_ids ? 1 : null, ...[].concat(q.body.employee_ids || [0]).map(Number))) {
        const t = q.body.template_id ? db.get('SELECT * FROM hr_kpi_templates WHERE id = ?', Number(q.body.template_id)) : db.get('SELECT * FROM hr_kpi_templates WHERE position = ? AND active = 1 ORDER BY id DESC LIMIT 1', e.position);
        if (!t) { skipped++; continue; } n += db.run('INSERT OR IGNORE INTO hr_kpi_reviews(cycle_id, employee_id, template_id) VALUES (?,?,?)', cy.id, e.id, t.id).changes;
      }
      q.audit('open', 'hr_kpi_cycle', cy.id, { created: n }); return { created: n, skipped_no_template: skipped };
    });
    const reviewRow = (rv) => { const t = tplOf(rv.template_id), cy = db.get('SELECT * FROM hr_kpi_cycles WHERE id = ?', rv.cycle_id), e = db.get('SELECT id, code, full_name, position, user_id FROM hr_employees WHERE id = ?', rv.employee_id);
      return { ...rv, self_json: undefined, mgr_json: undefined, self_scores: rv.self_json ? JSON.parse(rv.self_json) : {}, mgr_scores: rv.mgr_json ? JSON.parse(rv.mgr_json) : {}, template: t, cycle: cy, employee: e }; };
    r.get('/api/hr/kpi/reviews', r.ANY, (q) => {
      const me = myEmp(q), base = 'SELECT * FROM hr_kpi_reviews WHERE (? IS NULL OR cycle_id = ?)', cy = q.query.cycle_id ?? null;
      const rows = priv(q, HR) ? db.all(base + ' ORDER BY id DESC LIMIT 500', cy, cy) : me ? db.all(base + ' AND employee_id = ? ORDER BY id DESC', cy, cy, me.id) : [];
      return rows.filter(x => H.empInScope(x.employee_id)).map(reviewRow);
    });
    const rvOf = (q) => { const rv = db.get('SELECT * FROM hr_kpi_reviews WHERE id = ?', Number(q.params.id)) || fail(404, 'Không thấy phiếu đánh giá'), e = empOf(rv.employee_id); return { rv, e }; };
    // Giá trị tự động theo nguồn: visits (số lượt khám của bác sĩ trong chu kỳ), attendance (tỷ lệ ngày đúng giờ),
    // completed_work (số event hoàn thành theo completion_credits).
    r.get('/api/hr/kpi/reviews/:id/auto', r.ANY, (q) => {
      const { rv, e } = rvOf(q); if (!priv(q, HR) && e.user_id !== q.user.id) fail(403, 'Không có quyền');
      const cy = db.get('SELECT * FROM hr_kpi_cycles WHERE id = ?', rv.cycle_id), out = {};
      for (const i of tplOf(rv.template_id).items) {
        if (i.source === 'visits' && e.user_id) { const v = db.get(`SELECT COUNT(*) n FROM visits WHERE doctor_id = ? AND substr(registered_at,1,10) >= ? AND substr(registered_at,1,10) <= ?`, e.user_id, cy.from_date, cy.to_date).n; out[i.id] = { value: v, score: i.target ? Math.min(100, Math.round(v * 1000 / i.target) / 10) : null }; }
        if (i.source === 'attendance') { const a = db.all('SELECT late_min FROM hr_attendance WHERE employee_id = ? AND work_date >= ? AND work_date <= ?', e.id, cy.from_date, cy.to_date), late = a.filter(x => x.late_min > 0).length;
          out[i.id] = { value: a.length - late, total: a.length, score: a.length ? Math.round((a.length - late) * 1000 / a.length) / 10 : null }; }
        if (i.source === 'completed_work') {
          const s = ctx.services.completions?.summary({ from: cy.from_date, to: cy.to_date, userId: e.user_id ?? undefined });
          if (s?.pre_contract) {
            out[i.id] = { value: null, score: null, source: 'completed_work', from: cy.from_date, to: cy.to_date, pre_contract: true };
          } else {
            const value = e.user_id ? (s?.items[0]?.work_count ?? 0) : null;
            out[i.id] = { value, score: value != null && i.target ? Math.min(100, Math.round(value * 1000 / i.target) / 10) : null,
              source: 'completed_work', from: cy.from_date, to: cy.to_date, pre_contract: false, ...(s?.partial ? { partial: true } : {}) };
          }
        }
      }
      return out;
    });
    r.post('/api/hr/kpi/reviews/:id/self', r.ANY, (q) => {
      const { rv, e } = rvOf(q); if (e.user_id !== q.user.id) fail(403, 'Chỉ nhân viên tự đánh giá phiếu của mình'); if (!['draft', 'self_done'].includes(rv.status)) fail(409, 'Phiếu đã được quản lý chấm');
      const items = tplOf(rv.template_id).items, sc = q.body.scores || {}; for (const i of items) must(sc[i.id] != null && Number(sc[i.id]) >= 0 && Number(sc[i.id]) <= 100, `Điểm tiêu chí "${i.name}" từ 0 đến 100`, 'scores');
      db.run(`UPDATE hr_kpi_reviews SET self_json = ?, self_total = ?, status = 'self_done' WHERE id = ?`, JSON.stringify(sc), total(items, sc), rv.id); q.audit('self_review', 'hr_kpi_review', rv.id); return { self_total: total(items, sc) };
    });
    r.post('/api/hr/kpi/reviews/:id/review', HR, (q) => {
      const { rv, e } = rvOf(q); if (e.user_id === q.user.id) fail(403, 'Không tự chấm điểm của chính mình'); if (rv.status === 'final') fail(409, 'Phiếu đã chốt');
      const items = tplOf(rv.template_id).items, sc = q.body.scores || {}; for (const i of items) must(sc[i.id] != null && Number(sc[i.id]) >= 0 && Number(sc[i.id]) <= 100, `Điểm tiêu chí "${i.name}" từ 0 đến 100`, 'scores');
      const t = total(items, sc); db.run(`UPDATE hr_kpi_reviews SET mgr_json = ?, mgr_total = ?, grade = ?, reviewer_id = ?, comment = ?, status = 'reviewed' WHERE id = ?`, JSON.stringify(sc), t, gradeOf(t, q), q.user.id, q.body.comment || null, rv.id);
      q.audit('review', 'hr_kpi_review', rv.id, { total: t }); return { mgr_total: t, grade: gradeOf(t, q) };
    });
    r.get('/api/hr/kpi/bonus-config', PAY, (q) => ({ amounts: JSON.parse(db.get(`SELECT value FROM hr_kv WHERE key = 'kpi_bonus'`)?.value || '{"A":0,"B":0,"C":0}'), grades: lk(q.legal, 'hr.kpi_grades', Object.fromEntries(GRADES)) }));
    r.put('/api/hr/kpi/bonus-config', PAY, (q) => {
      const a = {}; for (const g of ['A', 'B', 'C']) { const v = Number(q.body[g] ?? 0); must(Number.isInteger(v) && v >= 0, `Mức thưởng hạng ${g} phải là số nguyên VND không âm`, g); a[g] = v; }
      db.run(`INSERT INTO hr_kv(key, value) VALUES ('kpi_bonus', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`, JSON.stringify(a)); q.audit('update', 'hr_kpi_bonus', null, a); return { amounts: a };
    });
    // Chốt xếp loại: sinh khoản thưởng KPI CHỜ DUYỆT (hr_adjustments) vào tháng của chu kỳ hoặc tháng gần nhất chưa khóa kỳ lương.
    r.post('/api/hr/kpi/reviews/:id/finalize', PAY, (q) => {
      const { rv, e } = rvOf(q); if (rv.status !== 'reviewed') fail(409, 'Cần quản lý chấm điểm trước khi chốt'); if (e.user_id === q.user.id) fail(403, 'Không tự chốt xếp loại của chính mình');
      const cy = db.get('SELECT * FROM hr_kpi_cycles WHERE id = ?', rv.cycle_id), amounts = JSON.parse(db.get(`SELECT value FROM hr_kv WHERE key = 'kpi_bonus'`)?.value || '{"A":0,"B":0,"C":0}'), amount = amounts[rv.grade] || 0;
      let month = cy.to_date.slice(0, 7); while (db.get(`SELECT 1 FROM hr_pay_periods WHERE month = ? AND status = 'locked'`, month)) month = addMonths(month + '-01', 1).slice(0, 7);
      const adj = db.tx(() => { const id = amount > 0 ? db.run(`INSERT INTO hr_adjustments(employee_id, month, kind, amount, reason, status, created_by) VALUES (?,?,?,?,?,'pending',?)`, e.id, month, 'bonus', amount, `Thưởng KPI hạng ${rv.grade} (${cy.name}, ${rv.mgr_total} điểm)`, q.user.id).id : null;
        db.run(`UPDATE hr_kpi_reviews SET status = 'final', adjustment_id = ?, final_at = CURRENT_TIMESTAMP WHERE id = ?`, id, rv.id); return id; });
      H.notify(e.user_id, `Kết quả KPI ${cy.name}: hạng ${rv.grade} (${rv.mgr_total} điểm)`, null, 'hr_kpi'); q.audit('finalize', 'hr_kpi_review', rv.id, { grade: rv.grade, adjustment_id: adj });
      return { ok: true, grade: rv.grade, adjustment_id: adj, month, bonus: amount };
    });
    void DAYS; void csv; void money;
  },
};
