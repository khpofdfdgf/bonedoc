// Thời gian làm việc: ca, lịch bác sĩ, chấm công (máy, QR), bảng công, nghỉ phép, tăng ca (NS-05 đến NS-12).
const nodeCrypto = require('node:crypto');

const SHIFT_ROLES = ['hr', 'manager', 'doctor', 'nurse', 'technician', 'receptionist', 'accountant', 'shipper'];
const PAID_LEAVE = ['annual', 'wedding', 'funeral', 'comp'];   // nghỉ có lương (nghỉ bù: giờ đã tích lũy từ tăng ca không trả tiền)
const hhmm = (s) => /^\d{2}:\d{2}$/.test(s || '') && Number(s.slice(0, 2)) < 24 && Number(s.slice(3)) < 60;

module.exports = {
  migrate(db) {
    db.exec(`
    CREATE TABLE IF NOT EXISTS hr_shift_defs(
      id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE, start_time TEXT NOT NULL, end_time TEXT NOT NULL, kind TEXT DEFAULT 'office',
      late_grace_min INTEGER, early_grace_min INTEGER, active INTEGER DEFAULT 1);   -- grace NULL = lấy khóa hr.late_grace_min (mặc định 5)
    CREATE TABLE IF NOT EXISTS hr_holidays(id INTEGER PRIMARY KEY, date TEXT NOT NULL UNIQUE, name TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS hr_shift_swaps(
      id INTEGER PRIMARY KEY, shift_id INTEGER NOT NULL REFERENCES hr_shifts(id), from_employee_id INTEGER NOT NULL, to_employee_id INTEGER NOT NULL,
      target_shift_id INTEGER, reason TEXT, status TEXT DEFAULT 'pending', decided_by INTEGER, decided_at TEXT, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE IF NOT EXISTS hr_devices(
      id INTEGER PRIMARY KEY, name TEXT NOT NULL, kind TEXT DEFAULT 'fingerprint', location TEXT, last_seen TEXT, active INTEGER DEFAULT 1,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE IF NOT EXISTS hr_device_logs(
      id INTEGER PRIMARY KEY, device_id INTEGER NOT NULL REFERENCES hr_devices(id), employee_id INTEGER, code TEXT, ts TEXT NOT NULL,
      status TEXT NOT NULL,   -- accepted | duplicate | unknown | locked
      backfill INTEGER DEFAULT 0, received_at TEXT DEFAULT CURRENT_TIMESTAMP);
    CREATE INDEX IF NOT EXISTS ix_hr_dlog ON hr_device_logs(employee_id, ts);
    CREATE TABLE IF NOT EXISTS hr_trusted_devices(
      id INTEGER PRIMARY KEY, employee_id INTEGER NOT NULL REFERENCES hr_employees(id), fingerprint TEXT NOT NULL, label TEXT,
      status TEXT DEFAULT 'pending', decided_by INTEGER, created_at TEXT DEFAULT CURRENT_TIMESTAMP, UNIQUE(employee_id, fingerprint));
    CREATE TABLE IF NOT EXISTS hr_checkins(
      id INTEGER PRIMARY KEY, employee_id INTEGER NOT NULL REFERENCES hr_employees(id), ts TEXT NOT NULL,   -- giờ MÁY CHỦ (YYYY-MM-DDTHH:mm:ss)
      source TEXT DEFAULT 'qr', lat REAL, lng REAL, distance_m INTEGER, device_fp TEXT, flags TEXT,
      status TEXT DEFAULT 'ok',   -- ok | pending | approved | rejected
      reviewed_by INTEGER, review_note TEXT, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE IF NOT EXISTS hr_kv(key TEXT PRIMARY KEY, value TEXT);
    CREATE TABLE IF NOT EXISTS hr_attendance_history(
      id INTEGER PRIMARY KEY, employee_id INTEGER NOT NULL, work_date TEXT NOT NULL, old_json TEXT, new_json TEXT, note TEXT, by_user INTEGER,
      at TEXT DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE IF NOT EXISTS hr_timesheets(
      month TEXT PRIMARY KEY, status TEXT NOT NULL DEFAULT 'open', by_user INTEGER, at TEXT, note TEXT);   -- open | locked
    `);
    const addCol = (t, c, def) => { if (!db.all(`PRAGMA table_info(${t})`).some(x => x.name === c)) db.exec(`ALTER TABLE ${t} ADD COLUMN ${c} ${def}`); };
    addCol('hr_shifts', 'published', 'INTEGER DEFAULT 1');
    addCol('hr_shifts', 'def_id', 'INTEGER');
    addCol('hr_shifts', 'branch_id', 'INTEGER');          // địa điểm làm việc (khu vực): NULL = chi nhánh của nhân viên
    addCol('hr_attendance', 'late_min', 'INTEGER DEFAULT 0');
    addCol('hr_attendance', 'early_min', 'INTEGER DEFAULT 0');
    addCol('hr_overtime', 'settle', "TEXT DEFAULT 'pay'");     // pay | comp (nghỉ bù, không tính tiền)
    addCol('hr_leaves', 'note', 'TEXT');
  },

  routes(r, ctx, H) {
    const { db, fail } = ctx;
    const { HR, VIEW, empOf, myEmp, priv, canSee, today, addDays, daysBetween, eachDay, isDate, isSunday, toMin, shiftHours, lk, csvCell, esc } = H;
    const hasTable = (n) => !!db.get("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?", n);
    const nowParts = () => { const d = new Date(); return { date: d.toLocaleDateString('sv-SE'), time: d.toLocaleTimeString('sv-SE'), at: d.toLocaleDateString('sv-SE') + 'T' + d.toLocaleTimeString('sv-SE') }; };
    const csv = (rows, name, q) => q.file('\uFEFF' + rows.map(x => x.map(csvCell).join(',')).join('\r\n') + '\r\n', 'text/csv; charset=utf-8', name);
    const overlap = (a1, b1, a2, b2) => a1 < b2 && a2 < b1;
    const span = (s) => { const a = toMin(s.start_time); let b = toMin(s.end_time); if (b <= a) b += 1440; return [a, b]; };

    // ================= Khóa bảng công, lịch sử =================
    const tsStatus = (date) => db.get('SELECT status FROM hr_timesheets WHERE month = ?', String(date).slice(0, 7))?.status ?? 'open';
    H.checkTimesheetOpen = (date) => { if (tsStatus(date) === 'locked') fail(409, `Bảng công tháng ${String(date).slice(0, 7)} đã khóa, cần mở khóa mới sửa được`); };
    H.logAttendance = (empId, date, oldRow, newRow, note, userId) =>
      db.run('INSERT INTO hr_attendance_history(employee_id, work_date, old_json, new_json, note, by_user) VALUES (?,?,?,?,?,?)', empId, date,
        oldRow ? JSON.stringify({ check_in: oldRow.check_in, check_out: oldRow.check_out, day_value: oldRow.day_value, source: oldRow.source }) : null,
        JSON.stringify({ check_in: newRow.check_in ?? null, check_out: newRow.check_out ?? null, day_value: newRow.day_value ?? 1, source: newRow.source }), note || null, userId);

    // Ca của nhân viên trong ngày làm việc (giờ vào sớm nhất), dùng tính trễ/sớm.
    const shiftOf = (empId, date) => db.get(`SELECT s.*, d.late_grace_min dl, d.early_grace_min de FROM hr_shifts s LEFT JOIN hr_shift_defs d ON d.id = s.def_id
      WHERE s.employee_id = ? AND s.work_date = ? AND s.status = 'active' AND s.published = 1 ORDER BY s.start_time LIMIT 1`, empId, date);
    const lateOf = (legal, sh, t) => {
      if (!sh) return 0;
      const grace = sh.dl ?? lk(legal, 'hr.late_grace_min', 5), d = toMin(t) - toMin(sh.start_time);
      return d > grace ? d : 0;
    };
    const earlyOf = (legal, sh, t) => {
      if (!sh) return 0;
      const grace = sh.de ?? lk(legal, 'hr.late_grace_min', 5);
      let end = toMin(sh.end_time), tt = toMin(t); const overnight = end <= toMin(sh.start_time);
      if (overnight) { end += 1440; if (tt < toMin(sh.start_time)) tt += 1440; }
      const d = end - tt; return d > grace ? d : 0;
    };
    // Ghi một lượt chấm (giờ máy chủ hoặc từ máy chấm công). Ca qua đêm: lượt ra sáng hôm sau tính vào ngày công của ca.
    H.applyPunch = (e, atLocal, source, userId, legal) => {
      const date = atLocal.slice(0, 10), t = atLocal.slice(11, 16);
      H.checkTimesheetOpen(date);
      const per = db.get(`SELECT status FROM hr_pay_periods WHERE from_date <= ? AND to_date >= ?`, date, date);
      if (per?.status === 'locked') fail(409, 'Kỳ lương đã khóa, không ghi công');
      const prev = addDays(date, -1), prow = db.get('SELECT * FROM hr_attendance WHERE employee_id = ? AND work_date = ?', e.id, prev);
      const psh = prow && prow.check_in && !prow.check_out ? shiftOf(e.id, prev) : null;
      if (psh && toMin(psh.end_time) <= toMin(psh.start_time) && toMin(t) <= toMin(psh.end_time) + 180) {   // ca qua đêm
        db.run('UPDATE hr_attendance SET check_out = ?, early_min = ? WHERE id = ?', t, earlyOf(legal, psh, t), prow.id);
        H.logAttendance(e.id, prev, prow, { ...prow, check_out: t, source }, 'Chấm ra ca qua đêm', userId);
        return { date: prev, time: t, type: 'out' };
      }
      const row = db.get('SELECT * FROM hr_attendance WHERE employee_id = ? AND work_date = ?', e.id, date);
      const sh = shiftOf(e.id, date);
      if (!row) {
        db.run(`INSERT INTO hr_attendance(employee_id, work_date, check_in, source, by_user, late_min) VALUES (?,?,?,?,?,?)`, e.id, date, t, source, userId, lateOf(legal, sh, t));
        return { date, time: t, type: 'in' };
      }
      db.run('UPDATE hr_attendance SET check_out = ?, early_min = ? WHERE id = ?', t, earlyOf(legal, sh, t), row.id);
      return { date, time: t, type: 'out' };
    };
    H.setLate = (empId, date, checkIn, legal) => lateOf(legal, shiftOf(empId, date), checkIn || '00:00') * (checkIn ? 1 : 0);

    // ================= NS-05 Cấu hình ca, ngày lễ =================
    r.get('/api/hr/shift-defs', SHIFT_ROLES, () => db.all('SELECT * FROM hr_shift_defs ORDER BY start_time, id').map(d => ({ ...d, overnight: toMin(d.end_time) <= toMin(d.start_time) })));
    r.post('/api/hr/shift-defs', HR, (q) => {
      const b = q.body;
      if (!String(b.name || '').trim() || !hhmm(b.start_time) || !hhmm(b.end_time)) fail(400, 'Cần tên ca và giờ bắt đầu/kết thúc (HH:mm)');
      if (shiftHours({ start_time: b.start_time, end_time: b.end_time }) > 12) fail(400, 'Một ca tối đa 12 giờ');
      if (db.get('SELECT 1 FROM hr_shift_defs WHERE name = ?', b.name.trim())) fail(409, 'Tên ca đã tồn tại');
      for (const k of ['late_grace_min', 'early_grace_min']) if (b[k] != null && !(Number.isInteger(Number(b[k])) && Number(b[k]) >= 0 && Number(b[k]) <= 120)) fail(400, 'Ngưỡng trễ/sớm 0-120 phút');
      const { id } = db.run('INSERT INTO hr_shift_defs(name, start_time, end_time, kind, late_grace_min, early_grace_min) VALUES (?,?,?,?,?,?)',
        b.name.trim(), b.start_time, b.end_time, ['doctor', 'technician'].includes(b.kind) ? b.kind : 'office', b.late_grace_min ?? null, b.early_grace_min ?? null);
      q.audit('create', 'hr_shift_def', id); return { id };
    });
    r.put('/api/hr/shift-defs/:id', HR, (q) => {
      const d = db.get('SELECT * FROM hr_shift_defs WHERE id = ?', Number(q.params.id)) || fail(404, 'Không thấy ca');
      const b = { ...d, ...q.body };
      if (!hhmm(b.start_time) || !hhmm(b.end_time)) fail(400, 'Giờ không hợp lệ');
      db.run('UPDATE hr_shift_defs SET start_time = ?, end_time = ?, late_grace_min = ?, early_grace_min = ?, active = ? WHERE id = ?', b.start_time, b.end_time, b.late_grace_min ?? null, b.early_grace_min ?? null, b.active ? 1 : 0, d.id);
      q.audit('update', 'hr_shift_def', d.id, q.body); return { ok: true };
    });
    r.get('/api/hr/holidays', r.ANY, (q) => db.all('SELECT * FROM hr_holidays WHERE (? IS NULL OR substr(date,1,4) = ?) ORDER BY date', q.query.year ?? null, q.query.year ?? null));
    r.post('/api/hr/holidays', HR, (q) => {
      const b = q.body; if (!isDate(b.date) || !String(b.name || '').trim()) fail(400, 'Cần ngày và tên ngày lễ');
      if (db.get('SELECT 1 FROM hr_holidays WHERE date = ?', b.date.slice(0, 10))) fail(409, 'Ngày lễ đã có');
      const { id } = db.run('INSERT INTO hr_holidays(date, name) VALUES (?,?)', b.date.slice(0, 10), b.name.trim()); q.audit('create', 'hr_holiday', id); return { id };
    });
    r.del('/api/hr/holidays/:id', HR, (q) => { db.run('DELETE FROM hr_holidays WHERE id = ?', Number(q.params.id)); q.audit('delete', 'hr_holiday', q.params.id); return { ok: true }; });
    // Ngày lễ cố định theo dương lịch (BLLĐ 2019 Đ112); Tết âm lịch và Giỗ Tổ phải nhập tay hằng năm.
    r.post('/api/hr/holidays/seed', HR, (q) => {
      const y = Number(q.body.year); if (!(y >= 2020 && y <= 2100)) fail(400, 'Năm không hợp lệ');
      let n = 0;
      for (const [md, name] of [['01-01', 'Tết Dương lịch'], ['04-30', 'Ngày Giải phóng miền Nam'], ['05-01', 'Quốc tế Lao động'], ['09-02', 'Quốc khánh'], ['09-03', 'Quốc khánh (liền kề)']])
        n += db.run('INSERT OR IGNORE INTO hr_holidays(date, name) VALUES (?,?)', `${y}-${md}`, name).changes || 0;
      return { added: n, note: 'Tết Nguyên đán và Giỗ Tổ Hùng Vương (âm lịch) cần nhập thủ công' };
    });
    H.isHoliday = (date) => !!db.get('SELECT 1 FROM hr_holidays WHERE date = ?', String(date).slice(0, 10));

    // ================= NS-06 Xếp ca hàng loạt, xung đột, xuất bản, đổi ca =================
    const conflictsOf = (from, to, legal) => {
      const rows = db.all(`SELECT s.*, e.full_name FROM hr_shifts s JOIN hr_employees e ON e.id = s.employee_id WHERE s.status = 'active' AND s.work_date >= ? AND s.work_date <= ? ORDER BY s.work_date, s.start_time`, from, to).filter(s => H.empInScope(s.employee_id));
      const out = [], maxWeek = lk(legal, 'labor.max_weekly_hours', 48);
      const byEmpDay = new Map(), byRoom = new Map(), week = new Map();
      for (const s of rows) {
        const k = s.employee_id + '|' + s.work_date;
        for (const x of byEmpDay.get(k) || []) { const [a1, b1] = span(s), [a2, b2] = span(x); if (overlap(a1, b1, a2, b2)) out.push({ type: 'overlap', shift_ids: [x.id, s.id], employee: s.full_name, date: s.work_date, message: `${s.full_name}: trùng ca ${x.start_time}-${x.end_time} và ${s.start_time}-${s.end_time} ngày ${s.work_date}` }); }
        byEmpDay.set(k, [...(byEmpDay.get(k) || []), s]);
        if (s.kind === 'doctor' && s.room) {
          const rk = s.room + '|' + s.work_date;
          for (const x of byRoom.get(rk) || []) { const [a1, b1] = span(s), [a2, b2] = span(x); if (overlap(a1, b1, a2, b2)) out.push({ type: 'room', shift_ids: [x.id, s.id], employee: s.full_name, date: s.work_date, message: `Phòng ${s.room} trùng lịch ${x.start_time}-${x.end_time} ngày ${s.work_date}` }); }
          byRoom.set(rk, [...(byRoom.get(rk) || []), s]);
        }
        if (db.get(`SELECT 1 FROM hr_leaves WHERE employee_id = ? AND status = 'approved' AND from_date <= ? AND to_date >= ?`, s.employee_id, s.work_date, s.work_date))
          out.push({ type: 'leave', shift_ids: [s.id], employee: s.full_name, date: s.work_date, message: `${s.full_name} đang nghỉ phép ngày ${s.work_date}` });
        if (s.kind !== 'office' && !H.hasValidLicense(s.employee_id, s.work_date))
          out.push({ type: 'license', shift_ids: [s.id], employee: s.full_name, date: s.work_date, message: `${s.full_name}: không có chứng chỉ hành nghề còn hiệu lực ngày ${s.work_date}` });
        const wd = new Date(Date.parse(s.work_date + 'T00:00:00Z')).getUTCDay(), mon = addDays(s.work_date, -((wd + 6) % 7)), wk = s.employee_id + '|' + mon;
        week.set(wk, { h: (week.get(wk)?.h || 0) + shiftHours(s), name: s.full_name, mon });
      }
      for (const w of week.values()) if (w.h > maxWeek) out.push({ type: 'weekly_hours', shift_ids: [], employee: w.name, date: w.mon, message: `${w.name}: ${w.h} giờ trong tuần ${w.mon} (tối đa ${maxWeek})` });
      return out;
    };
    r.get('/api/hr/shifts/conflicts', HR, (q) => {
      const { from = '0000-00-00', to = '9999-12-31' } = q.query;
      return { conflicts: conflictsOf(from, to, q.legal) };
    });
    // Sao chép ca từ khoảng nguồn sang khoảng đích (bản nháp, chưa xuất bản).
    r.post('/api/hr/shifts/copy', HR, (q) => {
      const b = q.body; if (!isDate(b.from_start) || !isDate(b.to_start)) fail(400, 'Cần from_start và to_start (YYYY-MM-DD)');
      const fromEnd = isDate(b.from_end) ? b.from_end : addDays(b.from_start, 6), off = daysBetween(b.from_start, b.to_start);
      if (!off) fail(400, 'Khoảng đích trùng khoảng nguồn');
      if (daysBetween(b.from_start, fromEnd) > 62) fail(400, 'Khoảng nguồn tối đa 62 ngày');
      const ids = Array.isArray(b.employee_ids) && b.employee_ids.length ? b.employee_ids.map(Number) : null;
      let n = 0, skipped = 0;
      db.tx(() => {
        for (const s of db.all(`SELECT * FROM hr_shifts WHERE status = 'active' AND work_date >= ? AND work_date <= ? ORDER BY id`, b.from_start, fromEnd)) {
          if (ids && !ids.includes(s.employee_id)) continue;
          if (!H.empInScope(s.employee_id)) { skipped++; continue; }
          const e = db.get('SELECT status FROM hr_employees WHERE id = ?', s.employee_id); if (!e || e.status === 'resigned') { skipped++; continue; }
          const d = addDays(s.work_date, off);
          if (db.get(`SELECT 1 FROM hr_shifts WHERE employee_id = ? AND work_date = ? AND start_time = ? AND end_time = ? AND status = 'active'`, s.employee_id, d, s.start_time, s.end_time)) { skipped++; continue; }
          db.run('INSERT INTO hr_shifts(employee_id, work_date, start_time, end_time, name, kind, room, max_patients, created_by, published, def_id, branch_id) VALUES (?,?,?,?,?,?,?,?,?,0,?,?)',
            s.employee_id, d, s.start_time, s.end_time, s.name, s.kind, s.room, s.max_patients, q.user.id, s.def_id, s.branch_id); n++;
        }
      });
      q.audit('copy', 'hr_shift', null, { created: n, offset_days: off }); return { created: n, skipped, conflicts: conflictsOf(addDays(b.from_start, off), addDays(fromEnd, off), q.legal) };
    });
    // Xếp một ca cho nhiều nhân viên/nhiều ngày (bản nháp): { employee_ids, dates|from,to, start_time,end_time | def_id, skip_sunday }
    r.post('/api/hr/shifts/bulk', HR, (q) => {
      const b = q.body, def = b.def_id ? db.get('SELECT * FROM hr_shift_defs WHERE id = ?', Number(b.def_id)) : null;
      if (b.def_id && !def) fail(404, 'Không thấy ca mẫu');
      const st = def?.start_time ?? b.start_time, en = def?.end_time ?? b.end_time;
      if (!hhmm(st) || !hhmm(en)) fail(400, 'Giờ ca không hợp lệ');
      const emps = [].concat(b.employee_ids || []).map(Number); if (!emps.length) fail(400, 'Chưa chọn nhân viên');
      const dates = Array.isArray(b.dates) ? b.dates : (isDate(b.from) && isDate(b.to) ? eachDay(b.from, b.to) : fail(400, 'Cần dates hoặc from/to'));
      if (emps.length * dates.length > 5000) fail(400, 'Tối đa 5000 ca mỗi lần');
      let n = 0, skipped = 0;
      db.tx(() => { for (const id of emps) { const e = empOf(id); if (e.status === 'resigned') continue;
        for (const d of dates) {
          if (!isDate(d) || (b.skip_sunday && isSunday(d))) { skipped++; continue; }
          if (db.get(`SELECT 1 FROM hr_shifts WHERE employee_id = ? AND work_date = ? AND start_time = ? AND end_time = ? AND status = 'active'`, id, d.slice(0, 10), st, en)) { skipped++; continue; }
          db.run('INSERT INTO hr_shifts(employee_id, work_date, start_time, end_time, name, kind, room, max_patients, created_by, published, def_id, branch_id) VALUES (?,?,?,?,?,?,?,?,?,0,?,?)',
            id, d.slice(0, 10), st, en, def?.name ?? b.name ?? null, def?.kind ?? (['doctor', 'technician', 'delivery'].includes(b.kind) ? b.kind : 'office'), b.room || null, b.max_patients ?? null, q.user.id, def?.id ?? null, e.branch_id); n++;
        } } });
      q.audit('bulk', 'hr_shift', null, { created: n }); return { created: n, skipped };
    });
    r.put('/api/hr/shifts/:id', HR, (q) => {
      const s = db.get(`SELECT * FROM hr_shifts WHERE id = ? AND status = 'active'`, Number(q.params.id)) || fail(404, 'Không thấy ca');
      empOf(s.employee_id);
      const b = { ...s, ...q.body };
      if (!hhmm(b.start_time) || !hhmm(b.end_time)) fail(400, 'Giờ ca không hợp lệ');
      if (shiftHours(b) > 12) fail(400, 'Một ca tối đa 12 giờ');
      db.run('UPDATE hr_shifts SET start_time = ?, end_time = ?, room = ?, max_patients = ?, name = ? WHERE id = ?', b.start_time, b.end_time, b.room || null, b.max_patients ?? null, b.name || null, s.id);
      const changed = b.start_time !== s.start_time || b.end_time !== s.end_time || (b.room || null) !== (s.room || null);
      q.audit('update', 'hr_shift', s.id, q.body);
      return { ok: true, affected: changed && s.kind === 'doctor' ? H.affectedBy(s) : { visits: [], appointments: [] } };
    });
    // Xuất bản: chặn khi còn xung đột (cảnh báo đỏ), trừ khi force (ghi nhật ký).
    r.post('/api/hr/shifts/publish', HR, (q) => {
      const { from, to } = q.body; if (!isDate(from) || !isDate(to)) fail(400, 'Cần from và to');
      const cf = conflictsOf(from, to, q.legal);
      if (cf.length && q.body.force !== true) fail(409, `Còn ${cf.length} xung đột, hãy xử lý trước khi xuất bản`, { conflicts: cf });
      const sc = q.scope.sql('branch_id', 'staff');   // chỉ xuất bản ca của nhân viên trong phạm vi
      const n = db.run(`UPDATE hr_shifts SET published = 1 WHERE status = 'active' AND published = 0 AND work_date >= ? AND work_date <= ?
        AND employee_id IN (SELECT id FROM hr_employees WHERE ${sc.sql})`, from, to, ...sc.params).changes;
      q.audit('publish', 'hr_shift', null, { from, to, shifts: n, forced: !!cf.length }); return { published: n, conflicts: cf };
    });
    // Danh sách ca: nhân viên thường chỉ thấy ca đã xuất bản (ghi đè GET cũ nhờ đăng ký trước: xem hr.js)
    r.post('/api/hr/shift-swaps', r.ANY, (q) => {
      const me = myEmp(q) || fail(404, 'Tài khoản chưa liên kết hồ sơ nhân viên'), b = q.body;
      const s = db.get(`SELECT * FROM hr_shifts WHERE id = ? AND status = 'active'`, Number(b.shift_id)) || fail(404, 'Không thấy ca');
      if (s.employee_id !== me.id && !priv(q, HR)) fail(403, 'Chỉ đổi ca của chính mình');
      const to = empOf(Number(b.to_employee_id));
      if (to.id === s.employee_id) fail(400, 'Người nhận ca trùng người đổi');
      if (b.target_shift_id && db.get('SELECT 1 FROM hr_shifts WHERE id = ? AND employee_id <> ?', Number(b.target_shift_id), to.id)) fail(400, 'Ca đối ứng không thuộc người nhận');
      const { id } = db.run('INSERT INTO hr_shift_swaps(shift_id, from_employee_id, to_employee_id, target_shift_id, reason) VALUES (?,?,?,?,?)', s.id, s.employee_id, to.id, b.target_shift_id || null, b.reason || null);
      q.audit('create', 'hr_shift_swap', id); return { id };
    });
    r.get('/api/hr/shift-swaps', r.ANY, (q) => {
      const me = myEmp(q);
      const base = `SELECT w.*, s.work_date, s.start_time, s.end_time, a.full_name from_name, b.full_name to_name FROM hr_shift_swaps w JOIN hr_shifts s ON s.id = w.shift_id
        JOIN hr_employees a ON a.id = w.from_employee_id JOIN hr_employees b ON b.id = w.to_employee_id`;
      return priv(q, HR) ? db.all(base + ' ORDER BY w.id DESC LIMIT 200') : (me ? db.all(base + ' WHERE w.from_employee_id = ? OR w.to_employee_id = ? ORDER BY w.id DESC LIMIT 100', me.id, me.id) : []);
    });
    r.post('/api/hr/shift-swaps/:id/decide', HR, (q) => {
      const w = db.get('SELECT * FROM hr_shift_swaps WHERE id = ?', Number(q.params.id)) || fail(404, 'Không thấy yêu cầu');
      if (w.status !== 'pending') fail(409, 'Yêu cầu đã được xử lý');
      const st = q.body.approve === false ? 'rejected' : 'approved';
      if (st === 'approved') db.tx(() => {
        const s = db.get('SELECT * FROM hr_shifts WHERE id = ?', w.shift_id), t = w.target_shift_id ? db.get('SELECT * FROM hr_shifts WHERE id = ?', w.target_shift_id) : null;
        if (!s || s.status !== 'active' || s.employee_id !== w.from_employee_id) fail(409, 'Ca đã thay đổi, hãy tạo yêu cầu mới');
        db.run('UPDATE hr_shifts SET employee_id = ? WHERE id = ?', w.to_employee_id, s.id);
        if (t) db.run('UPDATE hr_shifts SET employee_id = ? WHERE id = ?', w.from_employee_id, t.id);
        const lo = [s.work_date, t?.work_date].filter(Boolean).sort();
        const cf = conflictsOf(lo[0], lo[lo.length - 1], q.legal).filter(c => c.type !== 'weekly_hours' && c.shift_ids.some(i => i === s.id || i === t?.id));
        if (cf.length) fail(409, 'Đổi ca gây xung đột: ' + cf.map(c => c.message).join('; '), { conflicts: cf });
      });
      db.run('UPDATE hr_shift_swaps SET status = ?, decided_by = ?, decided_at = CURRENT_TIMESTAMP WHERE id = ?', st, q.user.id, w.id);
      q.audit(st, 'hr_shift_swap', w.id); return { ok: true, status: st };
    });

    // ================= NS-07 Lịch bác sĩ & đặt hẹn =================
    // Lượt khám và lịch hẹn bị ảnh hưởng bởi một ca bác sĩ (huỷ/đổi giờ/nghỉ phép).
    H.affectedBy = (s) => {
      const e = db.get('SELECT * FROM hr_employees WHERE id = ?', s.employee_id);
      if (!e?.user_id) return { visits: [], appointments: [] };
      const [a, b] = span(s), endDate = b > 1440 ? addDays(s.work_date, 1) : s.work_date;
      const visits = db.all(`SELECT id, code, patient_id, registered_at FROM visits WHERE doctor_id = ? AND substr(registered_at,1,10) = ? AND status IN ('waiting','examining')`, e.user_id, s.work_date);
      const appointments = hasTable('appointments') ? db.all(`SELECT id, code, patient_id, guest_name, start_at, end_at, status FROM appointments WHERE doctor_id = ?
        AND status IN ('pending','confirmed','arrived') AND start_at >= ? AND start_at < ? ORDER BY start_at`, e.user_id, s.work_date + 'T00:00', addDays(endDate, 1) + 'T00:00')
        .filter(x => { const m = toMin(x.start_at.slice(11, 16)) + (x.start_at.slice(0, 10) > s.work_date ? 1440 : 0); return m >= a && m < b; }) : [];
      return { visits, appointments };
    };
    H.affectedByLeave = (e, from, to) => {
      if (!e.user_id) return { visits: [], appointments: [] };
      return { visits: db.all(`SELECT id, code, patient_id, registered_at FROM visits WHERE doctor_id = ? AND status IN ('waiting','examining') AND substr(registered_at,1,10) >= ? AND substr(registered_at,1,10) <= ?`, e.user_id, from, to),
        appointments: hasTable('appointments') ? db.all(`SELECT id, code, patient_id, guest_name, start_at, status FROM appointments WHERE doctor_id = ? AND status IN ('pending','confirmed','arrived')
          AND substr(start_at,1,10) >= ? AND substr(start_at,1,10) <= ? ORDER BY start_at`, e.user_id, from, to) : [] };
    };
    const bookedIn = (userId, s) => hasTable('appointments') ? db.all(`SELECT start_at FROM appointments WHERE doctor_id = ? AND status NOT IN ('cancelled','no_show') AND start_at >= ? AND start_at < ?`, userId, s.work_date + 'T00:00', addDays(s.work_date, 2) + 'T00:00')
      .filter(x => { const m = toMin(x.start_at.slice(11, 16)) + (x.start_at.slice(0, 10) > s.work_date ? 1440 : 0); const [a, b] = span(s); return m >= a && m < b; }).length : 0;
    // Lịch bác sĩ đã xuất bản theo ngày: nguồn cho màn đặt hẹn.
    r.get('/api/hr/doctors/schedule', r.ANY, (q) => {
      const date = isDate(q.query.date) ? q.query.date.slice(0, 10) : today();
      return db.all(`SELECT s.id, s.work_date, s.start_time, s.end_time, s.room, s.max_patients, e.user_id doctor_id, e.full_name FROM hr_shifts s JOIN hr_employees e ON e.id = s.employee_id
        WHERE s.kind = 'doctor' AND s.status = 'active' AND s.published = 1 AND s.work_date = ? AND e.status <> 'resigned' AND (? IS NULL OR e.user_id = ?) ORDER BY s.start_time`, date, q.query.doctor_id ?? null, q.query.doctor_id ?? null)
        .filter(s => H.hasValidLicense(db.get('SELECT id FROM hr_employees WHERE user_id = ?', s.doctor_id)?.id, date))
        .map(s => { const booked = s.doctor_id ? bookedIn(s.doctor_id, s) : 0; return { ...s, booked, remaining: s.max_patients == null ? null : Math.max(0, s.max_patients - booked) }; });
    });
    // Kiểm tra một giờ hẹn: trong khung giờ đã xuất bản, còn lượt. start_at: YYYY-MM-DDTHH:mm
    // Dịch vụ cho module đặt hẹn: canBook(doctorUserId, startAt, endAt?) -> { ok, reason }
    H.canBook = (doctorId, start_at, end_at) => {
      end_at = end_at || start_at;
      const d = start_at.slice(0, 10), m = toMin(start_at.slice(11, 16)), m2 = toMin(String(end_at).slice(11, 16)) || m;
      const emp = db.get('SELECT * FROM hr_employees WHERE user_id = ?', Number(doctorId));
      if (!emp || !H.hasValidLicense(emp.id, d)) return { ok: false, reason: 'Bác sĩ không có chứng chỉ hành nghề còn hiệu lực' };
      if (emp.status === 'resigned' && (!emp.resigned_at || emp.resigned_at.slice(0, 10) <= d)) return { ok: false, reason: 'Bác sĩ đã nghỉ việc' };
      const shifts = db.all(`SELECT s.* FROM hr_shifts s WHERE s.employee_id = ? AND s.kind = 'doctor' AND s.status = 'active' AND s.published = 1 AND s.work_date = ?`, emp.id, d);
      if (db.get(`SELECT 1 FROM hr_leaves WHERE employee_id = ? AND status = 'approved' AND from_date <= ? AND to_date >= ?`, emp.id, d, d)) return { ok: false, reason: 'Bác sĩ đang nghỉ phép' };
      const sh = shifts.find(s => { const [a, b] = span(s); return m >= a && Math.max(m2, m) <= b; });
      if (!sh) return { ok: false, reason: 'Ngoài khung giờ làm việc của bác sĩ' };
      const booked = bookedIn(Number(doctorId), sh);
      if (sh.max_patients != null && booked >= sh.max_patients) return { ok: false, reason: `Đã đủ ${sh.max_patients} lượt trong ca`, shift_id: sh.id };
      return { ok: true, shift_id: sh.id, room: sh.room, remaining: sh.max_patients == null ? null : sh.max_patients - booked };
    };
    r.get('/api/hr/doctors/can-book', r.ANY, (q) => {
      const { doctor_id, start_at } = q.query;
      if (!doctor_id || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(start_at || '')) fail(400, 'Cần doctor_id và start_at');
      return H.canBook(doctor_id, start_at, q.query.end_at);
    });
    // ================= NS-08 Máy chấm công vân tay/khuôn mặt (adapter mock: đồng bộ log qua API) =================
    // Cần đăng ký với nhà cung cấp máy/phần mềm đọc log (ZKTeco, Hikvision...) để đẩy log thật; ở đây nhận log qua /sync.
    const offlineMin = (legal) => Number(lk(legal, 'hr.device_offline_min', 15));
    r.get('/api/hr/devices', HR, (q) => db.all('SELECT * FROM hr_devices ORDER BY id').map(d => {
      const mins = d.last_seen ? Math.round((Date.now() - Date.parse(d.last_seen.replace(' ', 'T') + (d.last_seen.endsWith('Z') ? '' : 'Z'))) / 60000) : null;
      return { ...d, minutes_since_seen: mins, offline: !!d.active && (mins == null || mins > offlineMin(q.legal)) };
    }));
    r.post('/api/hr/devices', HR, (q) => {
      const b = q.body; if (!String(b.name || '').trim()) fail(400, 'Thiếu tên thiết bị');
      const { id } = db.run('INSERT INTO hr_devices(name, kind, location) VALUES (?,?,?)', b.name.trim(), b.kind === 'face' ? 'face' : 'fingerprint', b.location || null);
      q.audit('create', 'hr_device', id); return { id };
    });
    r.post('/api/hr/devices/:id/sync', HR, (q) => {
      const dev = db.get('SELECT * FROM hr_devices WHERE id = ?', Number(q.params.id)) || fail(404, 'Không thấy thiết bị');
      const logs = Array.isArray(q.body.logs) ? q.body.logs : []; if (logs.length > 5000) fail(400, 'Tối đa 5000 log mỗi lần');
      const res = { accepted: 0, duplicate: 0, unknown: 0, locked: 0, backfill: 0 }, now = nowParts();
      db.tx(() => {
        db.run(`UPDATE hr_devices SET last_seen = CURRENT_TIMESTAMP WHERE id = ?`, dev.id);
        for (const l of logs.slice().sort((a, b) => String(a.ts).localeCompare(String(b.ts)))) {
          const ts = String(l.ts || '').replace(' ', 'T');
          if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(ts)) { res.unknown++; continue; }
          const e = db.get('SELECT * FROM hr_employees WHERE code = ? OR id = ?', String(l.code ?? ''), Number(l.code) || 0);
          const back = Date.now() - Date.parse(ts.slice(0, 16) + ':00') > 10 * 60000 ? 1 : 0;
          const rec = (status) => db.run('INSERT INTO hr_device_logs(device_id, employee_id, code, ts, status, backfill) VALUES (?,?,?,?,?,?)', dev.id, e?.id ?? null, String(l.code ?? ''), ts, status, back);
          if (!e) { rec('unknown'); res.unknown++; continue; }
          const t0 = Date.parse(ts.length === 16 ? ts + ':00' : ts.slice(0, 19));
          const dup = db.all(`SELECT ts FROM hr_device_logs WHERE employee_id = ? AND status = 'accepted' AND substr(ts,1,10) = ?`, e.id, ts.slice(0, 10))
            .some(x => Math.abs(Date.parse(x.ts.length === 16 ? x.ts + ':00' : x.ts.slice(0, 19)) - t0) < 60000);
          if (dup) { rec('duplicate'); res.duplicate++; continue; }
          try { H.applyPunch(e, ts, 'device:' + dev.id, q.user.id, q.legal); rec('accepted'); res.accepted++; if (back) res.backfill++; }
          catch (err) { rec('locked'); res.locked++; }
        }
      });
      q.audit('sync', 'hr_device', dev.id, res); return { ...res, synced_at: now.at };
    });
    r.get('/api/hr/device-logs', VIEW, (q) => db.all(`SELECT l.*, d.name device, e.full_name FROM hr_device_logs l JOIN hr_devices d ON d.id = l.device_id LEFT JOIN hr_employees e ON e.id = l.employee_id
      WHERE substr(l.ts,1,10) >= ? AND substr(l.ts,1,10) <= ? ORDER BY l.ts DESC LIMIT 500`, q.query.from || '0000-00-00', q.query.to || '9999-12-31'));

    // ================= NS-09 QR + ứng dụng di động =================
    const kv = (k) => db.get('SELECT value FROM hr_kv WHERE key = ?', k)?.value;
    const secret = () => { let s = kv('qr_secret'); if (!s) { s = nodeCrypto.randomBytes(32).toString('hex'); db.run('INSERT INTO hr_kv(key, value) VALUES (?,?)', 'qr_secret', s); } return s; };
    const sign = (p) => nodeCrypto.createHmac('sha256', secret()).update(p).digest('hex').slice(0, 32);
    const ttlSec = (legal) => Number(lk(legal, 'hr.qr_ttl_sec', 60));
    r.get('/api/hr/qr/current', ['hr', 'manager', 'receptionist'], (q) => {
      const exp = Date.now() + ttlSec(q.legal) * 1000, p = `${exp}.${nodeCrypto.randomBytes(4).toString('hex')}`;
      return { token: `${p}.${sign(p)}`, expires_at: new Date(exp).toISOString(), ttl_sec: ttlSec(q.legal) };
    });
    const dist = (la1, lo1, la2, lo2) => { const R = 6371000, rad = (x) => x * Math.PI / 180, dLa = rad(la2 - la1), dLo = rad(lo2 - lo1);
      const a = Math.sin(dLa / 2) ** 2 + Math.cos(rad(la1)) * Math.cos(rad(la2)) * Math.sin(dLo / 2) ** 2; return Math.round(2 * R * Math.asin(Math.sqrt(a))); };
    r.get('/api/hr/geofence', HR, () => JSON.parse(kv('geofence') || 'null'));
    r.put('/api/hr/geofence', HR, (q) => {
      const b = q.body, lat = Number(b.lat), lng = Number(b.lng), radius = Number(b.radius_m);
      if (b.clear === true) { db.run('DELETE FROM hr_kv WHERE key = ?', 'geofence'); return { ok: true }; }
      if (!(lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180 && radius > 0 && radius <= 5000)) fail(400, 'Tọa độ hoặc bán kính (1-5000 m) không hợp lệ');
      db.run('INSERT INTO hr_kv(key, value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', 'geofence', JSON.stringify({ lat, lng, radius_m: radius }));
      q.audit('update', 'hr_geofence', null, { radius }); return { ok: true };
    });
    r.get('/api/hr/trusted-devices', r.ANY, (q) => {
      const me = myEmp(q);
      const base = 'SELECT t.*, e.full_name FROM hr_trusted_devices t JOIN hr_employees e ON e.id = t.employee_id';
      return priv(q, HR) ? db.all(base + ' ORDER BY t.id DESC LIMIT 300') : (me ? db.all(base + ' WHERE t.employee_id = ?', me.id) : []);
    });
    r.post('/api/hr/trusted-devices', r.ANY, (q) => {      // nhân viên đăng ký thiết bị của mình; HR duyệt
      const me = myEmp(q) || fail(404, 'Tài khoản chưa liên kết hồ sơ nhân viên'), fp = String(q.body.fingerprint || '').slice(0, 120);
      if (fp.length < 8) fail(400, 'Mã thiết bị không hợp lệ');
      const ex = db.get('SELECT id, status FROM hr_trusted_devices WHERE employee_id = ? AND fingerprint = ?', me.id, fp);
      if (ex) return { id: ex.id, status: ex.status };
      const { id } = db.run('INSERT INTO hr_trusted_devices(employee_id, fingerprint, label) VALUES (?,?,?)', me.id, fp, q.body.label || null);
      q.audit('create', 'hr_trusted_device', id); return { id, status: 'pending' };
    });
    r.post('/api/hr/trusted-devices/:id/decide', HR, (q) => {
      const t = db.get('SELECT * FROM hr_trusted_devices WHERE id = ?', Number(q.params.id)) || fail(404, 'Không thấy thiết bị');
      const st = q.body.approve === false ? 'rejected' : 'approved';
      db.run('UPDATE hr_trusted_devices SET status = ?, decided_by = ? WHERE id = ?', st, q.user.id, t.id); q.audit(st, 'hr_trusted_device', t.id); return { ok: true, status: st };
    });
    r.post('/api/hr/attendance/qr', r.ANY, (q) => {
      const e = myEmp(q) || fail(404, 'Tài khoản chưa liên kết hồ sơ nhân viên'), b = q.body;
      const [exp, rnd, sig] = String(b.token || '').split('.');
      const ok = exp && rnd && sig && sig.length === 32 && nodeCrypto.timingSafeEqual(Buffer.from(sig), Buffer.from(sign(`${exp}.${rnd}`)));
      if (!ok) fail(400, 'Mã QR không hợp lệ');
      if (Number(exp) < Date.now()) fail(400, 'Mã QR đã hết hạn, hãy quét lại mã đang hiển thị');
      const flags = [], fence = JSON.parse(kv('geofence') || 'null'); let distance = null;
      if (!db.get(`SELECT 1 FROM hr_trusted_devices WHERE employee_id = ? AND fingerprint = ? AND status = 'approved'`, e.id, String(b.device_id || ''))) flags.push('Thiết bị chưa đăng ký');
      if (fence) {
        if (b.lat == null || b.lng == null || !Number.isFinite(Number(b.lat)) || !Number.isFinite(Number(b.lng))) flags.push('Không có vị trí');
        else { distance = dist(fence.lat, fence.lng, Number(b.lat), Number(b.lng)); if (distance > fence.radius_m) flags.push(`Ngoài bán kính (${distance} m > ${fence.radius_m} m)`); }
      }
      const at = nowParts().at;   // luôn dùng giờ máy chủ
      if (flags.length && lk(q.legal, 'hr.qr_flag_action', 'pending') === 'reject') { q.audit('qr_reject', 'hr_attendance', e.id, { flags }); fail(403, 'Chấm công bị từ chối: ' + flags.join('; ')); }
      if (flags.length) {
        const { id } = db.run('INSERT INTO hr_checkins(employee_id, ts, lat, lng, distance_m, device_fp, flags, status) VALUES (?,?,?,?,?,?,?,?)', e.id, at, b.lat ?? null, b.lng ?? null, distance, String(b.device_id || '').slice(0, 120), JSON.stringify(flags), 'pending');
        q.audit('qr_pending', 'hr_attendance', e.id, { flags }); return { status: 'pending', flags, id, message: 'Đã ghi nhận, chờ nhân sự duyệt' };
      }
      const res = H.applyPunch(e, at, 'qr', q.user.id, q.legal);
      db.run('INSERT INTO hr_checkins(employee_id, ts, lat, lng, distance_m, device_fp, status) VALUES (?,?,?,?,?,?,?)', e.id, at, b.lat ?? null, b.lng ?? null, distance, String(b.device_id || '').slice(0, 120), 'ok');
      q.audit('qr_check', 'hr_attendance', e.id); return { status: 'ok', ...res, server_time: at };
    });
    r.get('/api/hr/checkins', HR, (q) => db.all(`SELECT c.*, e.full_name FROM hr_checkins c JOIN hr_employees e ON e.id = c.employee_id WHERE (? IS NULL OR c.status = ?) ORDER BY c.id DESC LIMIT 300`, q.query.status ?? null, q.query.status ?? null)
      .map(c => ({ ...c, flags: c.flags ? JSON.parse(c.flags) : [] })));
    r.post('/api/hr/checkins/:id/review', HR, (q) => {
      const c = db.get('SELECT * FROM hr_checkins WHERE id = ?', Number(q.params.id)) || fail(404, 'Không thấy bản ghi');
      if (c.status !== 'pending') fail(409, 'Bản ghi đã được xử lý');
      const approve = q.body.approve !== false;
      if (approve) H.applyPunch(empOf(c.employee_id), c.ts.slice(0, 16), 'qr-approved', q.user.id, q.legal);
      db.run('UPDATE hr_checkins SET status = ?, reviewed_by = ?, review_note = ? WHERE id = ?', approve ? 'approved' : 'rejected', q.user.id, q.body.note || null, c.id);
      q.audit(approve ? 'approve' : 'reject', 'hr_checkin', c.id); return { ok: true };
    });

    // ================= NS-10 Bảng công tháng =================
    const monthRange = (m) => { if (!/^\d{4}-\d{2}$/.test(m || '')) fail(400, 'Tháng không hợp lệ (YYYY-MM)'); const from = m + '-01', to = addDays(H.addMonths(from, 1), -1); return { from, to }; };
    const leaveDaysIn = (l, from, to) => eachDay(l.from_date > from ? l.from_date : from, l.to_date < to ? l.to_date : to).filter(d => !isSunday(d)).length;
    const buildTimesheet = (m, legal, onlyEmp) => {
      const { from, to } = monthRange(m), t = today();
      const emps = db.all(`SELECT * FROM hr_employees WHERE (status <> 'resigned' OR substr(resigned_at,1,7) >= ?) AND substr(join_date,1,7) <= ? ${onlyEmp ? 'AND id = ?' : ''} ORDER BY id`, ...[m, m].concat(onlyEmp ? [onlyEmp] : []));
      const att = db.all('SELECT * FROM hr_attendance WHERE work_date >= ? AND work_date <= ?', from, to);
      const shifts = db.all(`SELECT * FROM hr_shifts WHERE status = 'active' AND published = 1 AND work_date >= ? AND work_date <= ?`, from, to);
      const leaves = db.all(`SELECT * FROM hr_leaves WHERE status = 'approved' AND from_date <= ? AND to_date >= ?`, to, from);
      const ots = db.all(`SELECT * FROM hr_overtime WHERE status = 'approved' AND work_date >= ? AND work_date <= ?`, from, to);
      const rows = emps.map(e => {
        const a = att.filter(x => x.employee_id === e.id), ls = leaves.filter(x => x.employee_id === e.id), sh = shifts.filter(x => x.employee_id === e.id);
        const flags = [];
        const lateRows = a.filter(x => x.late_min > 0), earlyRows = a.filter(x => x.early_min > 0);
        const missingOut = a.filter(x => x.check_in && !x.check_out && x.work_date < t);
        if (lateRows.length) flags.push(`Đi trễ ${lateRows.length} lần (${lateRows.reduce((s, x) => s + x.late_min, 0)} phút)`);
        if (earlyRows.length) flags.push(`Về sớm ${earlyRows.length} lần`);
        if (missingOut.length) flags.push(`Thiếu giờ ra ${missingOut.length} ngày`);
        const absent = sh.filter(s => s.work_date < t && !a.some(x => x.work_date === s.work_date) && !ls.some(l => l.from_date <= s.work_date && l.to_date >= s.work_date));
        if (absent.length) flags.push(`Có ca nhưng không chấm công ${absent.length} ngày`);
        const manual = a.filter(x => x.source === 'manual'); if (manual.length) flags.push(`Công điều chỉnh tay ${manual.length} ngày`);
        const both = a.filter(x => ls.some(l => l.from_date <= x.work_date && l.to_date >= x.work_date)); if (both.length) flags.push(`Vừa chấm công vừa nghỉ phép ${both.length} ngày`);
        const paid = ls.filter(l => PAID_LEAVE.includes(l.type)).reduce((s, l) => s + (l.from_date === l.to_date ? Math.min(l.days, 1) : leaveDaysIn(l, from, to)), 0);
        const unpaid = ls.filter(l => !PAID_LEAVE.includes(l.type)).reduce((s, l) => s + (l.from_date === l.to_date ? Math.min(l.days, 1) : leaveDaysIn(l, from, to)), 0);
        return { employee_id: e.id, code: e.code, name: e.full_name, department: e.department, work_days: a.reduce((s, x) => s + (x.day_value ?? 1), 0),
          late_count: lateRows.length, late_min: lateRows.reduce((s, x) => s + x.late_min, 0), early_count: earlyRows.length, missing_out: missingOut.length,
          leave_paid: paid, leave_unpaid: unpaid, absent_days: absent.length, ot_hours: ots.filter(o => o.employee_id === e.id).reduce((s, o) => s + o.hours, 0), flags, abnormal: flags.length > 0 };
      });
      return { month: m, from, to, locked: tsStatus(from) === 'locked', rows };
    };
    r.get('/api/hr/timesheet', r.ANY, (q) => {
      const m = q.query.month || today().slice(0, 7), full = priv(q, VIEW);
      const me = myEmp(q); if (!full && !me) return { month: m, rows: [], locked: tsStatus(m + '-01') === 'locked' };
      const ts = buildTimesheet(m, q.legal, full ? null : me.id);
      if (q.query.department) ts.rows = ts.rows.filter(x => x.department === q.query.department);
      if (q.query.abnormal === '1') ts.rows = ts.rows.filter(x => x.abnormal);
      q.audit('view', 'hr_timesheet', null, { month: m });
      if (q.query.format === 'csv') return csv([['Mã', 'Họ tên', 'Phòng ban', 'Ngày công', 'Nghỉ có lương', 'Nghỉ không lương', 'Đi trễ (lần)', 'Phút trễ', 'Giờ tăng ca', 'Bất thường'],
        ...ts.rows.map(x => [x.code, x.name, x.department, x.work_days, x.leave_paid, x.leave_unpaid, x.late_count, x.late_min, x.ot_hours, x.flags.join('; ')])], `bang-cong-${m}.csv`, q);
      return ts;
    });
    r.get('/api/hr/timesheet/:employee_id', r.ANY, (q) => {
      const e = empOf(Number(q.params.employee_id)); if (!canSee(q, e)) fail(403, 'Không có quyền');
      const m = q.query.month || today().slice(0, 7), { from, to } = monthRange(m);
      const att = db.all('SELECT * FROM hr_attendance WHERE employee_id = ? AND work_date >= ? AND work_date <= ? ORDER BY work_date', e.id, from, to);
      const leaves = db.all(`SELECT * FROM hr_leaves WHERE employee_id = ? AND status = 'approved' AND from_date <= ? AND to_date >= ?`, e.id, to, from);
      const history = db.all('SELECT * FROM hr_attendance_history WHERE employee_id = ? AND work_date >= ? AND work_date <= ? ORDER BY id DESC LIMIT 200', e.id, from, to);
      return { month: m, locked: tsStatus(from) === 'locked', days: eachDay(from, to).map(d => { const a = att.find(x => x.work_date === d), l = leaves.find(x => x.from_date <= d && x.to_date >= d);
        return { date: d, sunday: isSunday(d), holiday: H.isHoliday(d), ...(a || {}), leave: l ? l.type : null }; }), history };
    });
    r.post('/api/hr/timesheet/:month/lock', HR, (q) => {
      monthRange(q.params.month);
      if (tsStatus(q.params.month + '-01') === 'locked') fail(409, 'Bảng công đã khóa');
      db.run(`INSERT INTO hr_timesheets(month, status, by_user, at) VALUES (?, 'locked', ?, CURRENT_TIMESTAMP) ON CONFLICT(month) DO UPDATE SET status = 'locked', by_user = excluded.by_user, at = excluded.at, note = NULL`, q.params.month, q.user.id);
      q.audit('lock', 'hr_timesheet', null, { month: q.params.month }); return { ok: true };
    });
    r.post('/api/hr/timesheet/:month/unlock', HR, (q) => {
      monthRange(q.params.month);
      if (tsStatus(q.params.month + '-01') !== 'locked') fail(409, 'Bảng công chưa khóa');
      if (String(q.body.reason || '').trim().length < 5) fail(400, 'Cần ghi lý do mở khóa (tối thiểu 5 ký tự)');
      if (db.get(`SELECT 1 FROM hr_pay_periods WHERE month = ? AND status = 'locked'`, q.params.month)) fail(409, 'Kỳ lương tháng này đã chốt, không mở khóa bảng công');
      db.run(`UPDATE hr_timesheets SET status = 'open', by_user = ?, at = CURRENT_TIMESTAMP, note = ? WHERE month = ?`, q.user.id, q.body.reason, q.params.month);
      q.audit('unlock', 'hr_timesheet', null, { month: q.params.month, reason: q.body.reason }); return { ok: true };
    });

    // ================= NS-11/12 Phép, nghỉ bù, tăng ca =================
    const compEarned = (empId) => db.get(`SELECT COALESCE(SUM(hours),0) h FROM hr_overtime WHERE employee_id = ? AND status = 'approved' AND settle = 'comp'`, empId).h;
    const compUsed = (empId, exceptId = 0) => db.get(`SELECT COALESCE(SUM(days),0) d FROM hr_leaves WHERE employee_id = ? AND type = 'comp' AND status IN ('approved','pending') AND id <> ?`, empId, exceptId).d * 8;
    H.compBalance = (empId, exceptId = 0) => compEarned(empId) - compUsed(empId, exceptId);
    r.get('/api/hr/overtime/comp-balance', r.ANY, (q) => {
      const e = q.query.employee_id && priv(q, VIEW) ? empOf(Number(q.query.employee_id)) : (myEmp(q) || fail(404, 'Chưa liên kết hồ sơ nhân viên'));
      const earned = compEarned(e.id), used = compUsed(e.id); return { earned_hours: earned, used_hours: used, remaining_hours: earned - used, remaining_days: (earned - used) / 8 };
    });
    r.get('/api/hr/overtime/summary', HR, (q) => {
      const m = q.query.month || today().slice(0, 7), maxM = Number(lk(q.legal, 'overtime.max_hours_month', 40)), y = m.slice(0, 4), maxY = Number(lk(q.legal, 'overtime.max_hours_year', 200));
      return { month: m, max_month: maxM, max_year: maxY, rows: db.all(`SELECT e.id employee_id, e.code, e.full_name,
        COALESCE(SUM(CASE WHEN substr(o.work_date,1,7) = ? THEN o.hours END),0) month_hours, COALESCE(SUM(o.hours),0) year_hours
        FROM hr_overtime o JOIN hr_employees e ON e.id = o.employee_id WHERE o.status IN ('pending','approved') AND substr(o.work_date,1,4) = ? GROUP BY e.id ORDER BY month_hours DESC`, m, y)
        .map(x => ({ ...x, near_limit: x.month_hours >= 0.9 * maxM || x.year_hours >= 0.9 * maxY })) };
    });
    r.post('/api/hr/leaves/:id/cancel', r.ANY, (q) => {
      const l = db.get('SELECT * FROM hr_leaves WHERE id = ?', Number(q.params.id)) || fail(404, 'Không thấy đơn');
      const e = empOf(l.employee_id), own = e.user_id === q.user.id;
      if (!own && !priv(q, HR)) fail(403, 'Không có quyền');
      if (!['pending', 'approved'].includes(l.status)) fail(409, 'Đơn không còn hiệu lực');
      if (l.status === 'approved' && !priv(q, HR)) fail(403, 'Đơn đã duyệt chỉ nhân sự được hủy');
      if (l.status === 'approved') {
        if (!String(q.body.reason || '').trim()) fail(400, 'Cần ghi lý do hủy đơn đã duyệt');
        const per = db.get(`SELECT status FROM hr_pay_periods WHERE from_date <= ? AND to_date >= ?`, l.from_date, l.from_date);
        if (per?.status === 'locked') fail(409, 'Kỳ lương đã khóa');
      }
      db.run(`UPDATE hr_leaves SET status = 'cancelled', note = ? WHERE id = ?`, q.body.reason || null, l.id);
      q.audit('cancel', 'hr_leave', l.id); return { ok: true };
    });
  },
};
