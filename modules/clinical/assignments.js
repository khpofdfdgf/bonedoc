// I4: phân công KTV nội bộ cho dịch vụ lab/imaging. Manual/random có kiểm soát, append-only history,
// idempotent mutation, đóng assignment khi I2 ghi service_completed (không tạo completion).
const crypto = require('node:crypto');
const { vnDay, vnNow, toVn } = require('../../core/time');
const { checkLicense } = require('../../core/license');

const nowIso = () => new Date().toISOString();
const ASSIGNABLE = new Set(['lab', 'imaging']);
const ASSIGNMENT_STATUS = new Set(['active', 'completed', 'cancelled']);
const ASSIGNMENT_COMPLETION_SOURCES = new Set(['direct_result', 'lab_order', 'imaging_report']);
const todayVn = () => vnDay(nowIso());
const isDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));
const hasTable = (db, name) => !!db.get("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?", name);

// API mới: ISO UTC -> giờ Việt Nam có offset; chuỗi local/ngày giữ nguyên.
function apiTime(s) {
  if (!s) return null;
  const v = toVn(s);
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(v)) return `${v}:00+07:00`;
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/.test(v)) return `${v}+07:00`;
  return v || null;
}

function migrate(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS work_assignments(
      id INTEGER PRIMARY KEY,
      visit_service_id INTEGER NOT NULL REFERENCES visit_services(id),
      assignee_user_id INTEGER NOT NULL REFERENCES users(id),
      status TEXT NOT NULL DEFAULT 'active',  -- active | completed | cancelled
      method TEXT NOT NULL,                   -- manual | random
      assigned_by INTEGER NOT NULL REFERENCES users(id),
      assigned_at TEXT NOT NULL,              -- ISO UTC
      reason TEXT,
      candidate_json TEXT NOT NULL DEFAULT '[]',
      ended_at TEXT, ended_by INTEGER, end_reason TEXT,
      version INTEGER NOT NULL DEFAULT 1
    );
    CREATE UNIQUE INDEX IF NOT EXISTS ux_work_assignment_active
      ON work_assignments(visit_service_id) WHERE status = 'active';
    CREATE INDEX IF NOT EXISTS ix_work_assignment_user
      ON work_assignments(assignee_user_id, status, assigned_at);
    CREATE TABLE IF NOT EXISTS work_assignment_events(
      id INTEGER PRIMARY KEY,
      assignment_id INTEGER NOT NULL REFERENCES work_assignments(id),
      visit_service_id INTEGER NOT NULL,
      type TEXT NOT NULL,                     -- created | reassigned | cancelled | completed
      from_user_id INTEGER, to_user_id INTEGER,
      actor_user_id INTEGER NOT NULL,
      method TEXT, reason TEXT, candidate_json TEXT,
      at TEXT NOT NULL,
      event_key TEXT NOT NULL UNIQUE
    );
    CREATE INDEX IF NOT EXISTS ix_work_assignment_events_vs
      ON work_assignment_events(visit_service_id, id);
    CREATE TABLE IF NOT EXISTS work_assignment_requests(
      idempotency_key TEXT PRIMARY KEY,
      request_hash TEXT NOT NULL,
      response_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE TRIGGER IF NOT EXISTS work_assignment_events_no_update BEFORE UPDATE ON work_assignment_events
      BEGIN SELECT RAISE(ABORT, 'work_assignment_events is append-only'); END;
    CREATE TRIGGER IF NOT EXISTS work_assignment_events_no_delete BEFORE DELETE ON work_assignment_events
      BEGIN SELECT RAISE(ABORT, 'work_assignment_events is append-only'); END;
  `);
}

function serviceContext(db, id) {
  return db.get(`SELECT vs.id, vs.visit_id, vs.status, vs.ordered_by, vs.created_at,
      s.code AS service_code, s.name AS service_name, s.category,
      v.code AS visit_code, COALESCE(v.branch_id, 1) AS branch_id,
      p.code AS patient_code, p.full_name, p.dob, p.gender,
      n.note AS order_note, n.dx_hint, oc.code AS order_code, ou.full_name AS ordered_by_name,
      l.stage, l.sample_code, l.collected_at, l.entered_at, l.entered_by, l.approved_at, l.critical, l.corrected_count
    FROM visit_services vs
    JOIN services s ON s.id = vs.service_id
    JOIN visits v ON v.id = vs.visit_id
    JOIN patients p ON p.id = v.patient_id
    LEFT JOIN clinical_order_notes n ON n.visit_service_id = vs.id
    LEFT JOIN clinical_order_codes oc ON oc.visit_service_id = vs.id
    LEFT JOIN users ou ON ou.id = vs.ordered_by
    LEFT JOIN clinical_lab_orders l ON l.visit_service_id = vs.id
    WHERE vs.id = ?`, Number(id));
}

function hasCompletion(db, visitServiceId) {
  if (!hasTable(db, 'completion_events')) return false;
  return !!db.get(`SELECT 1 FROM completion_events
    WHERE subject_type = 'visit_service' AND subject_id = ? AND event_type = 'service_completed'`, Number(visitServiceId));
}

function assertScope(q, branchId) {
  if (!q.scope || !q.scope.has(branchId ?? 1, 'staff')) q.fail(403, 'Ngoài phạm vi nhân sự');
}

function assertAssignable(db, q, id) {
  const x = serviceContext(db, id);
  if (!x) q.fail(409, 'visit_service_not_assignable');
  if (!ASSIGNABLE.has(x.category) || x.status !== 'ordered' || hasCompletion(db, x.id)) q.fail(409, 'visit_service_not_assignable');
  return x;
}

function onLeave(db, userId, day) {
  if (!hasTable(db, 'hr_leaves') || !hasTable(db, 'hr_employees')) return false;
  return !!db.get(`SELECT 1 FROM hr_leaves l JOIN hr_employees e ON e.id = l.employee_id
    WHERE e.user_id = ? AND l.status = 'approved' AND l.from_date <= ? AND l.to_date >= ? LIMIT 1`, userId, day, day);
}

function shiftFor(db, userId, day, hhmm) {
  if (!hasTable(db, 'hr_shifts') || !hasTable(db, 'hr_employees')) return null;
  return db.get(`SELECT s.id FROM hr_shifts s JOIN hr_employees e ON e.id = s.employee_id
    WHERE e.user_id = ? AND s.status = 'active' AND s.work_date = ? AND s.start_time <= ? AND s.end_time >= ?
    ORDER BY s.id LIMIT 1`, userId, day, hhmm, hhmm)?.id ?? null;
}

// Ứng viên đủ điều kiện, sắp theo user_id. Không trả CCHN; active_load chỉ để hiển thị.
function candidatesFor(db, service, day = todayVn()) {
  const branchId = service.branch_id ?? 1;
  const hhmm = vnNow().slice(11, 16);
  const rows = db.all(`SELECT u.id AS user_id, u.full_name, COALESCE(u.branch_id, 1) AS branch_id,
      (SELECT COUNT(*) FROM work_assignments wa WHERE wa.assignee_user_id = u.id AND wa.status = 'active') AS active_load
    FROM users u
    WHERE u.active = 1 AND COALESCE(u.kind, 'staff') <> 'partner' AND COALESCE(u.branch_id, 1) = ?
      AND (',' || REPLACE(COALESCE(u.roles, ''), ' ', '') || ',') LIKE '%,technician,%'
    ORDER BY u.id`, branchId);
  const out = [];
  for (const c of rows) {
    if (!checkLicense(db, c.user_id, day).ok) continue;
    if (onLeave(db, c.user_id, day)) continue;
    out.push({
      user_id: c.user_id,
      full_name: c.full_name,
      branch_id: c.branch_id,
      active_load: c.active_load,
      shift_id: shiftFor(db, c.user_id, day, hhmm),
    });
  }
  return out;
}

function candidateCount(json) {
  try { const a = JSON.parse(json || '[]'); return Array.isArray(a) ? a.length : 0; } catch { return 0; }
}

function assignmentJson(a) {
  if (!a) return null;
  return {
    id: a.id,
    visit_service_id: a.visit_service_id,
    assignee_user_id: a.assignee_user_id,
    status: a.status,
    method: a.method,
    assigned_by: a.assigned_by,
    assigned_at: apiTime(a.assigned_at),
    reason: a.reason ?? null,
    candidate_count: candidateCount(a.candidate_json),
    version: a.version,
    ended_at: apiTime(a.ended_at),
    ended_by: a.ended_by ?? null,
    end_reason: a.end_reason ?? null,
  };
}

const ASSIGN_SELECT = `SELECT a.id AS assignment_id, a.visit_service_id, a.assignee_user_id, a.status AS assignment_status,
    a.method, a.assigned_by, a.assigned_at, a.reason AS assignment_reason, a.candidate_json,
    a.ended_at, a.ended_by, a.end_reason, a.version,
    u.full_name AS assignee_name, ab.full_name AS assigned_by_name,
    vs.visit_id, vs.status AS vs_status, vs.created_at, vs.ordered_by,
    s.code AS service_code, s.name AS service_name, s.category,
    v.code AS visit_code, COALESCE(v.branch_id, 1) AS branch_id,
    p.code AS patient_code, p.full_name, p.dob, p.gender,
    n.note AS order_note, n.dx_hint, oc.code AS order_code, ou.full_name AS ordered_by_name,
    l.stage, l.sample_code, l.collected_at, l.entered_at, l.entered_by, l.approved_at, l.critical, l.corrected_count
  FROM work_assignments a
  JOIN visit_services vs ON vs.id = a.visit_service_id
  JOIN services s ON s.id = vs.service_id
  JOIN visits v ON v.id = vs.visit_id
  JOIN patients p ON p.id = v.patient_id
  LEFT JOIN users u ON u.id = a.assignee_user_id
  LEFT JOIN users ab ON ab.id = a.assigned_by
  LEFT JOIN clinical_order_notes n ON n.visit_service_id = vs.id
  LEFT JOIN clinical_order_codes oc ON oc.visit_service_id = vs.id
  LEFT JOIN users ou ON ou.id = vs.ordered_by
  LEFT JOIN clinical_lab_orders l ON l.visit_service_id = vs.id`;

const stageOf = (x) => (x.vs_status === 'cancelled' ? 'cancelled' : x.stage ?? (x.vs_status === 'done' ? 'approved' : 'ordered'));

// DTO KTV theo allowlist contract §7.2; manager thêm assignee/method/candidate_count.
function assignmentDto(x, { manager = false, me = null } = {}) {
  const stage = stageOf(x);
  const mine = me != null && x.assignee_user_id === me;
  const dto = {
    visit_service_id: x.visit_service_id,
    visit_id: x.visit_id,
    visit_code: x.visit_code,
    patient_code: x.patient_code,
    full_name: x.full_name,
    birth_year: x.dob ? String(x.dob).slice(0, 4) : null,
    gender: x.gender ?? null,
    service_code: x.service_code,
    service_name: x.service_name,
    category: x.category,
    order_note: x.order_note ?? null,
    dx_hint: x.dx_hint ?? null,
    order_barcode: x.order_code ?? null,
    ordered_by_name: x.ordered_by_name ?? null,
    created_at: apiTime(x.created_at),
    stage,
    status: x.vs_status,
    sample_code: x.sample_code ?? null,
    collected_at: apiTime(x.collected_at),
    entered_at: apiTime(x.entered_at),
    approved_at: apiTime(x.approved_at),
    completed_at: x.assignment_status === 'completed' ? apiTime(x.ended_at) : null,
    critical: !!x.critical,
    corrected_count: x.corrected_count ?? 0,
    assigned_to_me: mine,
    assignment_id: x.assignment_id,
    assigned_at: apiTime(x.assigned_at),
    can_collect: mine && x.vs_status === 'ordered' && stage === 'ordered',
    can_start: mine && stage === 'collected',
    can_enter: mine && ['collected', 'in_progress', 'resulted'].includes(stage),
    can_approve: mine && stage === 'resulted' && x.entered_by !== me,
  };
  if (manager) Object.assign(dto, {
    assignee_user_id: x.assignee_user_id,
    assignee_name: x.assignee_name ?? null,
    method: x.method,
    assigned_by: x.assigned_by,
    assigned_by_name: x.assigned_by_name ?? null,
    candidate_count: candidateCount(x.candidate_json),
    assignment_status: x.assignment_status,
    assignment_reason: x.assignment_reason ?? null,
  });
  return dto;
}

function listAssignments(db, q) {
  const manager = q.user.roles.includes('manager');
  const date = q.query.date ?? todayVn();
  if (!isDate(date)) q.fail(400, 'Ngày không hợp lệ (YYYY-MM-DD)');
  const status = q.query.status;
  if (status && !ASSIGNMENT_STATUS.has(status)) q.fail(400, 'Trạng thái assignment không hợp lệ');
  const assignee = q.query.assignee ?? (manager ? 'all' : 'me');
  if (!['me', 'all'].includes(assignee)) q.fail(400, 'assignee không hợp lệ');
  if (!manager && assignee !== 'me') q.fail(403, 'KTV chỉ xem việc của mình');
  let where = ' WHERE 1=1';
  const params = [];
  if (date) { where += " AND date(a.assigned_at, '+7 hours') = ?"; params.push(date); }
  if (status) { where += ' AND a.status = ?'; params.push(status); }
  if (assignee === 'me' || !manager) { where += ' AND a.assignee_user_id = ?'; params.push(q.user.id); }
  if (!manager) {
    where += ' AND COALESCE(v.branch_id, 1) = ?';
    params.push(q.user.branch_id ?? 1);
  } else if (q.query.branch_id) {
    const branchId = Number(q.query.branch_id);
    if (!Number.isInteger(branchId) || branchId <= 0) q.fail(400, 'branch_id không hợp lệ');
    assertScope(q, branchId);
    where += ' AND COALESCE(v.branch_id, 1) = ?';
    params.push(branchId);
  } else {
    const sc = q.scope.sql('v.branch_id', 'staff');
    where += ` AND ${sc.sql}`;
    params.push(...sc.params);
  }
  const rows = db.all(`${ASSIGN_SELECT}${where} ORDER BY a.id DESC LIMIT 500`, ...params);
  return { items: rows.map(x => assignmentDto(x, { manager, me: q.user.id })), date, timezone: 'Asia/Ho_Chi_Minh' };
}

function stable(v) {
  if (Array.isArray(v)) return `[${v.map(stable).join(',')}]`;
  if (v && typeof v === 'object') {
    return `{${Object.keys(v).filter(k => k !== 'idempotency_key').sort()
      .map(k => `${JSON.stringify(k)}:${stable(v[k])}`).join(',')}}`;
  }
  return JSON.stringify(v);
}

function requestHash(method, path, body) {
  return crypto.createHash('sha256').update(`${method}|${path}|${stable(body ?? {})}`).digest('hex');
}

function requestKey(q) {
  const key = q.body?.idempotency_key;
  if (typeof key !== 'string' || !key.trim()) q.fail(400, 'Thiếu idempotency_key');
  return key.trim();
}

// Idempotency: key + hash giống -> replay response; key khác hash -> 409.
function replayOrRun(db, q, { key, hash, run }) {
  const old = db.get('SELECT * FROM work_assignment_requests WHERE idempotency_key = ?', key);
  if (old) {
    if (old.request_hash !== hash) q.fail(409, 'idempotency_key_conflict');
    return JSON.parse(old.response_json);
  }
  try {
    return db.tx(() => {
      const response = run();
      db.run('INSERT INTO work_assignment_requests(idempotency_key, request_hash, response_json, created_at) VALUES (?,?,?,?)',
        key, hash, JSON.stringify(response), nowIso());
      return response;
    });
  } catch (e) {
    if (/UNIQUE constraint failed: work_assignment_requests/.test(e.message)) {
      const again = db.get('SELECT * FROM work_assignment_requests WHERE idempotency_key = ?', key);
      if (again && again.request_hash === hash) return JSON.parse(again.response_json);
      q.fail(409, 'idempotency_key_conflict');
    }
    if (/UNIQUE constraint failed: work_assignments/.test(e.message)) q.fail(409, 'already_assigned');
    throw e;
  }
}

function createAssignment(db, q) {
  const body = q.body ?? {};
  const key = requestKey(q);
  const hash = requestHash('POST', '/api/clinical/assignments', body);
  return replayOrRun(db, q, { key, hash, run: () => {
    const visitServiceId = Number(body.visit_service_id);
    if (!Number.isInteger(visitServiceId) || visitServiceId <= 0) q.fail(400, 'visit_service_id không hợp lệ');
    const method = body.method == null ? 'manual' : String(body.method);
    if (!['manual', 'random'].includes(method)) q.fail(400, 'method không hợp lệ');
    const service = assertAssignable(db, q, visitServiceId);
    assertScope(q, service.branch_id);
    if (db.get("SELECT 1 FROM work_assignments WHERE visit_service_id = ? AND status = 'active'", visitServiceId)) {
      q.fail(409, 'already_assigned');
    }
    const candidates = candidatesFor(db, service);
    let chosen;
    if (method === 'manual') {
      const userId = Number(body.assignee_user_id);
      if (!Number.isInteger(userId) || userId <= 0) q.fail(400, 'assignee_user_id không hợp lệ');
      chosen = candidates.find(c => c.user_id === userId);
      if (!chosen) q.fail(409, 'technician_not_eligible');
    } else {
      if (!candidates.length) q.fail(409, 'no_eligible_technician');
      chosen = candidates[crypto.randomInt(candidates.length)];
    }
    const at = nowIso();
    const reason = body.reason == null ? null : (String(body.reason).trim().slice(0, 500) || null);
    const candidateJson = JSON.stringify(candidates);
    const id = db.run(`INSERT INTO work_assignments(
        visit_service_id, assignee_user_id, status, method, assigned_by, assigned_at, reason, candidate_json, version)
      VALUES (?,?, 'active', ?,?,?,?,?,1)`,
    visitServiceId, chosen.user_id, method, q.user.id, at, reason, candidateJson).id;
    const eventId = db.run(`INSERT INTO work_assignment_events(
        assignment_id, visit_service_id, type, from_user_id, to_user_id, actor_user_id, method, reason, candidate_json, at, event_key)
      VALUES (?,?, 'created', NULL, ?, ?, ?, ?, ?, ?, ?)`,
    id, visitServiceId, chosen.user_id, q.user.id, method, reason, candidateJson, at, `assign:${id}:created:v1`).id;
    q.audit('assignment_create', 'work_assignment', id, {
      actor: q.user.id, from_user_id: null, to_user_id: chosen.user_id, reason,
      method, candidate_count: candidates.length, visit_service_id: visitServiceId,
    });
    return {
      ok: true,
      assignment: assignmentJson(db.get('SELECT * FROM work_assignments WHERE id = ?', id)),
      event_id: eventId,
      method,
      assignee_user_id: chosen.user_id,
      candidate_count: candidates.length,
    };
  } });
}

function reassignAssignment(db, q) {
  const id = Number(q.params.id);
  if (!Number.isInteger(id) || id <= 0) q.fail(400, 'id không hợp lệ');
  const body = q.body ?? {};
  const key = requestKey(q);
  const path = `/api/clinical/assignments/${id}/reassign`;
  const hash = requestHash('POST', path, body);
  return replayOrRun(db, q, { key, hash, run: () => {
    const old = db.get('SELECT * FROM work_assignments WHERE id = ?', id);
    if (!old) q.fail(404, 'Không thấy assignment');
    if (old.status !== 'active') q.fail(409, 'assignment_not_active');
    const service = assertAssignable(db, q, old.visit_service_id);
    assertScope(q, service.branch_id);
    const reason = String(body.reason ?? '').trim();
    if (reason.length < 3) q.fail(400, 'Cần lý do ≥ 3 ký tự');
    const method = body.method == null ? 'manual' : String(body.method);
    if (!['manual', 'random'].includes(method)) q.fail(400, 'method không hợp lệ');
    const candidates = candidatesFor(db, service);
    let chosen;
    if (method === 'manual') {
      const userId = Number(body.assignee_user_id);
      if (!Number.isInteger(userId) || userId <= 0) q.fail(400, 'assignee_user_id không hợp lệ');
      chosen = candidates.find(c => c.user_id === userId);
      if (!chosen) q.fail(409, 'technician_not_eligible');
    } else {
      if (!candidates.length) q.fail(409, 'no_eligible_technician');
      chosen = candidates[crypto.randomInt(candidates.length)];
    }
    const at = nowIso();
    const candidateJson = JSON.stringify(candidates);
    db.run("UPDATE work_assignments SET status = 'cancelled', ended_at = ?, ended_by = ?, end_reason = ? WHERE id = ?",
      at, q.user.id, reason, old.id);
    const newId = db.run(`INSERT INTO work_assignments(
        visit_service_id, assignee_user_id, status, method, assigned_by, assigned_at, reason, candidate_json, version)
      VALUES (?,?, 'active', ?,?,?,?,?,?)`,
    old.visit_service_id, chosen.user_id, method, q.user.id, at, reason, candidateJson, old.version + 1).id;
    const eventId = db.run(`INSERT INTO work_assignment_events(
        assignment_id, visit_service_id, type, from_user_id, to_user_id, actor_user_id, method, reason, candidate_json, at, event_key)
      VALUES (?,?, 'reassigned', ?, ?, ?, ?, ?, ?, ?, ?)`,
    newId, old.visit_service_id, old.assignee_user_id, chosen.user_id, q.user.id, method, reason, candidateJson, at,
    `assign:${newId}:reassigned:v1`).id;
    q.audit('assignment_reassign', 'work_assignment', newId, {
      actor: q.user.id, from_user_id: old.assignee_user_id, to_user_id: chosen.user_id, reason,
      method, candidate_count: candidates.length, visit_service_id: old.visit_service_id,
    });
    return {
      ok: true,
      assignment: assignmentJson(db.get('SELECT * FROM work_assignments WHERE id = ?', newId)),
      event_id: eventId,
      method,
      assignee_user_id: chosen.user_id,
      candidate_count: candidates.length,
    };
  } });
}

function cancelAssignment(db, q) {
  const id = Number(q.params.id);
  if (!Number.isInteger(id) || id <= 0) q.fail(400, 'id không hợp lệ');
  const body = q.body ?? {};
  const key = requestKey(q);
  const path = `/api/clinical/assignments/${id}/cancel`;
  const hash = requestHash('POST', path, body);
  return replayOrRun(db, q, { key, hash, run: () => {
    const old = db.get('SELECT * FROM work_assignments WHERE id = ?', id);
    if (!old) q.fail(404, 'Không thấy assignment');
    if (old.status !== 'active') q.fail(409, 'assignment_not_active');
    const service = serviceContext(db, old.visit_service_id);
    if (!service) q.fail(404, 'Không thấy chỉ định');
    assertScope(q, service.branch_id);
    const reason = String(body.reason ?? '').trim();
    if (reason.length < 3) q.fail(400, 'Cần lý do ≥ 3 ký tự');
    const at = nowIso();
    db.run("UPDATE work_assignments SET status = 'cancelled', ended_at = ?, ended_by = ?, end_reason = ? WHERE id = ?",
      at, q.user.id, reason, old.id);
    const eventId = db.run(`INSERT INTO work_assignment_events(
        assignment_id, visit_service_id, type, from_user_id, to_user_id, actor_user_id, method, reason, candidate_json, at, event_key)
      VALUES (?,?, 'cancelled', ?, NULL, ?, ?, ?, ?, ?, ?)`,
    old.id, old.visit_service_id, old.assignee_user_id, q.user.id, old.method, reason, old.candidate_json, at,
    `assign:${old.id}:cancelled:v1`).id;
    q.audit('assignment_cancel', 'work_assignment', old.id, {
      actor: q.user.id, from_user_id: old.assignee_user_id, to_user_id: null, reason,
      method: old.method, candidate_count: candidateCount(old.candidate_json), visit_service_id: old.visit_service_id,
    });
    return { ok: true, assignment: assignmentJson(db.get('SELECT * FROM work_assignments WHERE id = ?', old.id)), event_id: eventId };
  } });
}

// Đóng assignment active khi I2 ghi service_completed. Không tạo completion/credit; credit thuộc actor thật.
function completeForService(db, q, input) {
  const visitServiceId = Number(input?.visit_service_id);
  if (!Number.isInteger(visitServiceId) || visitServiceId <= 0) return null;
  // Partner accept thuộc realm ngoài (D7): không bao giờ đóng assignment KTV nội bộ.
  if (input?.external === true || input?.source_type === 'partner_accept') return null;
  const a = db.get("SELECT * FROM work_assignments WHERE visit_service_id = ? AND status = 'active'", visitServiceId);
  if (!a) return null;
  const at = input.occurred_at || nowIso();
  const actor = input.actor_user_id ?? q?.user?.id ?? null;
  const upd = db.run(`UPDATE work_assignments SET status = 'completed', ended_at = ?, ended_by = ?, end_reason = 'completed'
    WHERE id = ? AND status = 'active'`, at, actor, a.id);
  if (!upd.changes) return null;
  const eventKey = `assign:${a.id}:completed:v1`;
  const existing = db.get('SELECT id FROM work_assignment_events WHERE event_key = ?', eventKey);
  let eventId;
  if (existing) eventId = existing.id;
  else eventId = db.run(`INSERT INTO work_assignment_events(
      assignment_id, visit_service_id, type, from_user_id, to_user_id, actor_user_id, method, reason, candidate_json, at, event_key)
    VALUES (?,?, 'completed', ?, NULL, ?, ?, NULL, ?, ?, ?)`,
  a.id, a.visit_service_id, a.assignee_user_id, actor, a.method, a.candidate_json, at, eventKey).id;
  if (q?.audit) q.audit('assignment_complete', 'work_assignment', a.id, {
    actor, from_user_id: a.assignee_user_id, to_user_id: null, reason: null,
    method: a.method, candidate_count: candidateCount(a.candidate_json), visit_service_id: a.visit_service_id,
  });
  return { assignment_id: a.id, event_id: eventId };
}

// KTV: assignment active của mình + completed trong ngày (mine=1).
function mineMap(db, userId, day = todayVn()) {
  const rows = db.all(`SELECT id, visit_service_id, assigned_at, status, ended_at FROM work_assignments
    WHERE assignee_user_id = ? AND (status = 'active'
      OR (status = 'completed' AND date(COALESCE(ended_at, assigned_at), '+7 hours') = ?))
    ORDER BY id`, userId, day);
  return new Map(rows.map(r => [r.visit_service_id, r]));
}

// I2 gọi completion qua ctx.services cho CĐHA (wave2.js); direct/lab được clinical.js gọi trực tiếp.
// Bọc service để mọi đường completeService đều đóng assignment trong cùng transaction.
function installCompletionHook(ctx, db) {
  const svc = ctx.services?.completions;
  if (!svc || svc.__i4AssignmentHook || typeof svc.completeService !== 'function') return;
  const original = svc.completeService;
  svc.completeService = function (...args) {
    const event = original.apply(this, args);
    const input = args[args.length - 1];
    const maybeQ = args[args.length - 2];
    const q = maybeQ && maybeQ.user && maybeQ.audit ? maybeQ : null;
    // Partner accept thuộc realm ngoài, không đóng assignment KTV nội bộ (D7).
    if (input?.visit_service_id && !input.external && ASSIGNMENT_COMPLETION_SOURCES.has(input.source_type)) {
      completeForService(db, q, input);
    }
    return event;
  };
  svc.__i4AssignmentHook = true;
}

function routes(r, ctx) {
  const { db } = ctx;
  installCompletionHook(ctx, db);
  ctx.services.assignments = {
    completeForService: (q, input) => completeForService(db, q, input),
    candidates: (q, service) => candidatesFor(db, service),
    list: (q) => listAssignments(db, q),
  };
  r.get('/api/clinical/assignments/candidates', ['manager'], (q) => {
    const id = Number(q.query.visit_service_id);
    if (!Number.isInteger(id) || id <= 0) q.fail(400, 'visit_service_id không hợp lệ');
    const service = assertAssignable(db, q, id);
    assertScope(q, service.branch_id);
    const items = candidatesFor(db, service);
    return { items, eligible_count: items.length };
  });
  r.get('/api/clinical/assignments', ['manager', 'technician'], (q) => listAssignments(db, q));
  r.post('/api/clinical/assignments', ['manager'], (q) => createAssignment(db, q));
  r.post('/api/clinical/assignments/:id/reassign', ['manager'], (q) => reassignAssignment(db, q));
  r.post('/api/clinical/assignments/:id/cancel', ['manager'], (q) => cancelAssignment(db, q));
}

module.exports = {
  migrate, routes, completeForService, candidatesFor, assignmentDto, assignmentJson,
  listAssignments, mineMap, apiTime, todayVn, installCompletionHook,
};
