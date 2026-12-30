// Completion event/credit cho các transition lâm sàng (I2). Append-only, ghi cùng transaction với nghiệp vụ.
// Không chứa trạng thái theo tenant ở cấp module; mọi hàm nhận db. Dùng core/time cho ngày Việt Nam.
const { vnDay } = require('../../core/time');

const EVENT_TYPES = new Set(['service_completed', 'exam_completed', 'visit_closed', 'service_corrected', 'service_reversed']);
const nowIso = () => new Date().toISOString();
const int = (v) => (Number.isFinite(Number(v)) ? Math.round(Number(v)) : 0);
const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);

function migrate(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS completion_events(
      id INTEGER PRIMARY KEY,
      event_key TEXT NOT NULL UNIQUE,
      event_type TEXT NOT NULL,
      subject_type TEXT NOT NULL,
      subject_id INTEGER NOT NULL,
      source_type TEXT NOT NULL,
      source_id INTEGER,
      source_version INTEGER NOT NULL DEFAULT 1,
      transition TEXT NOT NULL,
      actor_user_id INTEGER,
      branch_id INTEGER NOT NULL DEFAULT 1,
      patient_id INTEGER,
      visit_id INTEGER,
      visit_service_id INTEGER,
      reverses_event_id INTEGER REFERENCES completion_events(id),
      reversal_kind TEXT,
      reason TEXT,
      occurred_at TEXT NOT NULL,
      recorded_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      payload_json TEXT NOT NULL DEFAULT '{}',
      UNIQUE(subject_type, subject_id, event_type, source_version)
    );
    CREATE INDEX IF NOT EXISTS ix_completion_events_visit ON completion_events(visit_id, occurred_at);
    CREATE INDEX IF NOT EXISTS ix_completion_events_branch_day ON completion_events(branch_id, occurred_at);
    CREATE INDEX IF NOT EXISTS ix_completion_events_reverse ON completion_events(reverses_event_id);
    CREATE TABLE IF NOT EXISTS completion_credits(
      id INTEGER PRIMARY KEY,
      event_id INTEGER NOT NULL REFERENCES completion_events(id),
      user_id INTEGER NOT NULL REFERENCES users(id),
      credit_role TEXT NOT NULL,
      work_qty REAL NOT NULL DEFAULT 0,
      pay_eligible INTEGER NOT NULL DEFAULT 0,
      amount INTEGER NOT NULL DEFAULT 0,
      visit_service_id INTEGER,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(event_id, user_id, credit_role, visit_service_id)
    );
    CREATE INDEX IF NOT EXISTS ix_completion_credits_user ON completion_credits(user_id, event_id);
    CREATE INDEX IF NOT EXISTS ix_completion_credits_vs ON completion_credits(visit_service_id, event_id);
    CREATE TABLE IF NOT EXISTS completion_credit_allocations(
      id INTEGER PRIMARY KEY,
      credit_id INTEGER NOT NULL REFERENCES completion_credits(id),
      source_type TEXT NOT NULL,              -- fin_receipt_item cho refund nhiều dòng
      source_id INTEGER NOT NULL,
      work_qty REAL NOT NULL DEFAULT 0,
      amount INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(credit_id, source_type, source_id)
    );
    CREATE INDEX IF NOT EXISTS ix_completion_credit_allocations_credit ON completion_credit_allocations(credit_id, id);
    CREATE TRIGGER IF NOT EXISTS completion_events_no_update BEFORE UPDATE ON completion_events
      BEGIN SELECT RAISE(ABORT, 'completion_events is append-only'); END;
    CREATE TRIGGER IF NOT EXISTS completion_events_no_delete BEFORE DELETE ON completion_events
      BEGIN SELECT RAISE(ABORT, 'completion_events is append-only'); END;
    CREATE TRIGGER IF NOT EXISTS completion_credits_no_update BEFORE UPDATE ON completion_credits
      BEGIN SELECT RAISE(ABORT, 'completion_credits is append-only'); END;
    CREATE TRIGGER IF NOT EXISTS completion_credits_no_delete BEFORE DELETE ON completion_credits
      BEGIN SELECT RAISE(ABORT, 'completion_credits is append-only'); END;
    CREATE TRIGGER IF NOT EXISTS completion_credit_allocations_no_update BEFORE UPDATE ON completion_credit_allocations
      BEGIN SELECT RAISE(ABORT, 'completion_credit_allocations is append-only'); END;
    CREATE TRIGGER IF NOT EXISTS completion_credit_allocations_no_delete BEFORE DELETE ON completion_credit_allocations
      BEGIN SELECT RAISE(ABORT, 'completion_credit_allocations is append-only'); END;
  `);
  db.run("INSERT OR IGNORE INTO settings(key, value) VALUES ('completion.go_live_at', ?)", nowIso());
}

function contextOf(db, type, id) {
  if (type === 'visit_service') {
    return db.get(`SELECT vs.id, vs.visit_id, vs.service_id, vs.quantity, vs.unit_price, vs.ordered_by,
        v.patient_id, v.branch_id, v.doctor_id, s.category
      FROM visit_services vs JOIN visits v ON v.id = vs.visit_id JOIN services s ON s.id = vs.service_id
      WHERE vs.id = ?`, Number(id));
  }
  if (type === 'encounter') {
    return db.get(`SELECT e.id, e.visit_id, e.patient_id, e.doctor_id, v.branch_id
      FROM clinical_encounters e JOIN visits v ON v.id = e.visit_id WHERE e.id = ?`, Number(id));
  }
  if (type === 'visit') {
    return db.get('SELECT id AS visit_id, patient_id, branch_id, doctor_id, status FROM visits WHERE id = ?', Number(id));
  }
  return null;
}

// Gom credit cùng event/user/vai trò/dịch vụ thành một dòng (giữ unique bốn cột),
// nhưng cộng đủ work_qty/amount và giữ chi tiết từng dòng nguồn để đối chiếu refund.
function addCredits(db, eventId, credits, defaultVsId) {
  const merged = new Map();
  for (const c of credits || []) {
    const userId = Number(c.user_id);
    const role = String(c.credit_role || '').trim();
    if (!Number.isInteger(userId) || userId <= 0 || !role) continue;
    const vsId = c.visit_service_id ?? defaultVsId ?? null;
    const key = `${userId}|${role}|${vsId ?? ''}`;
    const cur = merged.get(key) || {
      user_id: userId, credit_role: role, visit_service_id: vsId,
      work_qty: 0, pay_eligible: 0, amount: 0, allocations: [],
    };
    cur.work_qty += num(c.work_qty);
    cur.amount += int(c.amount);
    if (c.pay_eligible) cur.pay_eligible = 1;
    const sourceId = c.source_line_id ?? c.receipt_item_id ?? null;
    if (sourceId != null && Number.isInteger(Number(sourceId))) {
      cur.allocations.push({
        source_type: String(c.source_type || 'fin_receipt_item'), source_id: Number(sourceId),
        work_qty: num(c.work_qty), amount: int(c.amount),
      });
    }
    merged.set(key, cur);
  }
  for (const c of merged.values()) {
    const res = db.run(`INSERT OR IGNORE INTO completion_credits
        (event_id, user_id, credit_role, work_qty, pay_eligible, amount, visit_service_id)
      VALUES (?,?,?,?,?,?,?)`,
    eventId, c.user_id, c.credit_role, c.work_qty, c.pay_eligible, c.amount, c.visit_service_id);
    if (!res.changes) continue;
    for (const a of c.allocations) {
      db.run(`INSERT OR IGNORE INTO completion_credit_allocations
          (credit_id, source_type, source_id, work_qty, amount) VALUES (?,?,?,?,?)`,
      res.id, a.source_type, a.source_id, a.work_qty, a.amount);
    }
  }
}

// record: idempotent theo event_key và UNIQUE(subject_type, subject_id, event_type, source_version).
// Phải được gọi trong cùng transaction với thay đổi nghiệp vụ.
function record(db, q, input) {
  if (!input || !EVENT_TYPES.has(input.event_type)) throw new Error('event_type không hợp lệ');
  const occurredAt = input.occurred_at || nowIso();
  const eventKey = String(input.event_key || '').trim();
  if (!eventKey) throw new Error('Thiếu event_key');
  const sourceVersion = int(input.source_version ?? 1);
  const payload = JSON.stringify(input.payload_json ?? input.payload ?? {});
  const existing = db.get('SELECT * FROM completion_events WHERE event_key = ?', eventKey);
  if (existing) return existing;
  const res = db.run(`INSERT OR IGNORE INTO completion_events(
      event_key, event_type, subject_type, subject_id, source_type, source_id, source_version,
      transition, actor_user_id, branch_id, patient_id, visit_id, visit_service_id,
      reverses_event_id, reversal_kind, reason, occurred_at, payload_json)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
  eventKey, input.event_type, input.subject_type, Number(input.subject_id), input.source_type,
  input.source_id ?? null, sourceVersion, input.transition, input.actor_user_id ?? null,
  input.branch_id ?? 1, input.patient_id ?? null, input.visit_id ?? null, input.visit_service_id ?? null,
  input.reverses_event_id ?? null, input.reversal_kind ?? null, input.reason ?? null, occurredAt, payload);
  let event = res.changes ? db.get('SELECT * FROM completion_events WHERE id = ?', res.id) : null;
  if (!event) {
    // Cùng chủ thể/loại/version nhưng khác event_key: giữ bản đầu, không merge credit.
    event = db.get(`SELECT * FROM completion_events
      WHERE subject_type = ? AND subject_id = ? AND event_type = ? AND source_version = ?`,
    input.subject_type, Number(input.subject_id), input.event_type, sourceVersion);
    if (event && q?.audit) {
      try { q.audit('completion_conflict', 'completion_event', event.id, { event_key: eventKey, kept: event.event_key }); } catch { /* audit không được làm hỏng nghiệp vụ */ }
    }
  }
  if (!event) throw new Error('Không ghi được completion event');
  if (res.changes) addCredits(db, event.id, input.credits, input.visit_service_id);
  return event;
}

function completeService(db, q, input) {
  const vs = contextOf(db, 'visit_service', input.visit_service_id);
  if (!vs) throw new Error('Không thấy visit_service để ghi completion');
  const sourceType = input.source_type;
  const paySource = ['direct_result', 'lab_order', 'partner_accept'].includes(sourceType);
  const amount = int(vs.quantity * vs.unit_price);
  const credits = [];
  for (const c of input.credits || []) {
    const role = c.credit_role;
    const eligible = (role === 'orderer' && paySource) || (role === 'performer' && ['direct_result', 'lab_order'].includes(sourceType));
    credits.push({ ...c, pay_eligible: eligible ? 1 : 0, amount: eligible ? amount : 0 });
  }
  if (vs.ordered_by && !credits.some(c => c.credit_role === 'orderer')) {
    credits.push({ user_id: vs.ordered_by, credit_role: 'orderer', work_qty: 0, pay_eligible: paySource ? 1 : 0, amount: paySource ? amount : 0 });
  }
  const payload = {
    service_id: vs.service_id,
    category: vs.category,
    quantity: vs.quantity,
    unit_price: vs.unit_price,
    amount,
    legacy_vs_status: sourceType === 'imaging_report' ? 'ordered' : 'done',
    external: !!input.external,
    ...(input.payload || {}),
  };
  return record(db, q, {
    event_key: `svc:${vs.id}:completed:v1`,
    event_type: 'service_completed',
    subject_type: 'visit_service',
    subject_id: vs.id,
    source_type: sourceType,
    source_id: input.source_id ?? null,
    source_version: 1,
    transition: input.transition,
    actor_user_id: input.actor_user_id ?? null,
    branch_id: vs.branch_id ?? 1,
    patient_id: vs.patient_id ?? null,
    visit_id: vs.visit_id ?? null,
    visit_service_id: vs.id,
    occurred_at: input.occurred_at || nowIso(),
    payload_json: payload,
    credits,
  });
}

function completeExam(db, q, input) {
  const e = contextOf(db, 'encounter', input.encounter_id);
  if (!e) throw new Error('Không thấy encounter để ghi completion');
  const doctor = e.doctor_id ?? input.actor_user_id;
  return record(db, q, {
    event_key: `enc:${e.id}:completed:v1`,
    event_type: 'exam_completed',
    subject_type: 'encounter',
    subject_id: e.id,
    source_type: 'encounter_finish',
    source_id: e.id,
    source_version: 1,
    transition: input.transition || 'finish',
    actor_user_id: input.actor_user_id ?? null,
    branch_id: e.branch_id ?? 1,
    patient_id: e.patient_id ?? null,
    visit_id: e.visit_id ?? null,
    occurred_at: input.occurred_at || nowIso(),
    payload_json: { status: 'completed' },
    credits: doctor ? [{ user_id: doctor, credit_role: 'doctor', work_qty: 1 }] : [],
  });
}

function closeVisit(db, q, input) {
  const v = contextOf(db, 'visit', input.visit_id);
  if (!v) return null;
  return record(db, q, {
    event_key: `visit:${v.visit_id}:closed:v1`,
    event_type: 'visit_closed',
    subject_type: 'visit',
    subject_id: v.visit_id,
    source_type: input.source_type,
    source_id: input.source_id ?? null,
    source_version: 1,
    transition: input.transition,
    actor_user_id: input.actor_user_id ?? null,
    branch_id: v.branch_id ?? 1,
    patient_id: v.patient_id ?? null,
    visit_id: v.visit_id,
    occurred_at: input.occurred_at || nowIso(),
    payload_json: { status: v.status, via: input.transition },
    credits: [],
  });
}

function recordCorrection(db, q, input) {
  const vs = contextOf(db, 'visit_service', input.visit_service_id);
  if (!vs) throw new Error('Không thấy visit_service để ghi correction');
  const version = int(input.corrected_count);
  return record(db, q, {
    event_key: `svc:${vs.id}:corrected:v${version}`,
    event_type: 'service_corrected',
    subject_type: 'visit_service',
    subject_id: vs.id,
    source_type: 'lab_correct',
    source_id: input.lab_id ?? null,
    source_version: version,
    transition: 'correct',
    actor_user_id: input.actor_user_id ?? null,
    branch_id: vs.branch_id ?? 1,
    patient_id: vs.patient_id ?? null,
    visit_id: vs.visit_id ?? null,
    visit_service_id: vs.id,
    reason: input.reason ?? null,
    occurred_at: input.occurred_at || nowIso(),
    payload_json: { corrected_count: version, ...(input.payload || {}) },
    credits: [],
  });
}

// reverse: void một completion hoặc ghi reversal cho một refund. Cả hai append-only/idempotent.
function reverse(db, q, input) {
  const kind = input.kind || 'void';
  if (kind === 'void') {
    const original = db.get('SELECT * FROM completion_events WHERE id = ?', Number(input.event_id));
    if (!original) return null;
    if (original.event_type !== 'service_completed') return { error: 'not_completion', event: original };
    const eventKey = `svc:${original.subject_id}:void:v1`;
    const existing = db.get('SELECT * FROM completion_events WHERE event_key = ?', eventKey);
    if (existing) return { event: existing, created: false };
    const oldCredits = db.all('SELECT * FROM completion_credits WHERE event_id = ?', original.id);
    const credits = [];
    for (const c of oldCredits) {
      const allocations = db.all('SELECT * FROM completion_credit_allocations WHERE credit_id = ? ORDER BY id', c.id);
      if (!allocations.length) {
        credits.push({
          user_id: c.user_id, credit_role: c.credit_role, work_qty: -num(c.work_qty),
          pay_eligible: c.pay_eligible, amount: -int(c.amount), visit_service_id: c.visit_service_id,
        });
      } else {
        for (const a of allocations) credits.push({
          user_id: c.user_id, credit_role: c.credit_role, work_qty: -num(a.work_qty),
          pay_eligible: c.pay_eligible, amount: -int(a.amount), visit_service_id: c.visit_service_id,
          source_type: a.source_type, source_line_id: a.source_id,
        });
      }
    }
    const event = record(db, q, {
      event_key: eventKey,
      event_type: 'service_reversed',
      subject_type: 'visit_service',
      subject_id: original.subject_id,
      source_type: 'manual_void',
      source_id: original.id,
      source_version: 1,
      transition: 'void',
      actor_user_id: input.actor_user_id ?? null,
      branch_id: original.branch_id ?? 1,
      patient_id: original.patient_id ?? null,
      visit_id: original.visit_id ?? null,
      visit_service_id: original.visit_service_id ?? original.subject_id,
      reverses_event_id: original.id,
      reversal_kind: 'void',
      reason: input.reason ?? null,
      occurred_at: input.occurred_at || nowIso(),
      payload_json: { original_event_key: original.event_key },
      credits,
    });
    return { event, created: true };
  }
  if (kind === 'refund') {
    const refundId = Number(input.refund_id);
    if (!Number.isInteger(refundId) || refundId <= 0) throw new Error('refund_id không hợp lệ');
    const eventKey = `refund:${refundId}:reversal:v1`;
    const existing = db.get('SELECT * FROM completion_events WHERE event_key = ?', eventKey);
    if (existing) return { event: existing, created: false };
    const allocations = Array.isArray(input.allocations) ? input.allocations : [];
    const credits = [];
    const reverses = [];
    let branchId = 1, patientId = null, visitId = null;
    for (const a of allocations) {
      const vs = contextOf(db, 'visit_service', a.visit_service_id);
      if (!vs) continue;
      if (!patientId) { branchId = vs.branch_id ?? 1; patientId = vs.patient_id ?? null; visitId = vs.visit_id ?? null; }
      const original = db.get(`SELECT id FROM completion_events
        WHERE subject_type = 'visit_service' AND subject_id = ? AND event_type = 'service_completed'`, vs.id);
      if (original) reverses.push(original.id);
      for (const c of a.credits || []) {
        credits.push({
          user_id: c.user_id, credit_role: c.credit_role, work_qty: 0,
          pay_eligible: c.pay_eligible ? 1 : 0, amount: -Math.abs(int(c.amount)), visit_service_id: vs.id,
          source_type: a.source_type ?? c.source_type ?? 'fin_receipt_item',
          source_line_id: a.source_line_id ?? c.source_line_id ?? null,
        });
      }
    }
    const event = record(db, q, {
      event_key: eventKey,
      event_type: 'service_reversed',
      subject_type: 'refund',
      subject_id: refundId,
      source_type: 'fin_refund',
      source_id: refundId,
      source_version: refundId,
      transition: 'refund_paid',
      actor_user_id: input.actor_user_id ?? null,
      branch_id: branchId,
      patient_id: patientId,
      visit_id: visitId,
      reverses_event_id: reverses.length === 1 ? reverses[0] : null,
      reversal_kind: 'refund',
      reason: input.reason ?? null,
      occurred_at: input.occurred_at || nowIso(),
      payload_json: { reverses, refund_id: refundId },
      credits,
    });
    return { event, created: true };
  }
  throw new Error('Loại reversal không hợp lệ');
}

function get(db, id) {
  const event = db.get('SELECT * FROM completion_events WHERE id = ?', Number(id));
  if (!event) return null;
  return { ...event, payload: JSON.parse(event.payload_json || '{}'), credits: db.all('SELECT * FROM completion_credits WHERE event_id = ? ORDER BY id', event.id) };
}

function listForVisit(db, visitId) {
  return db.all('SELECT * FROM completion_events WHERE visit_id = ? ORDER BY occurred_at, id', Number(visitId))
    .map(e => ({ ...e, payload: JSON.parse(e.payload_json || '{}'), credits: db.all('SELECT * FROM completion_credits WHERE event_id = ? ORDER BY id', e.id) }));
}

function goLiveDay(db) {
  const v = db.get("SELECT value FROM settings WHERE key = 'completion.go_live_at'")?.value;
  return v ? vnDay(v) : null;
}

// A: work_count/work_qty theo event; một người nhiều vai trò trên cùng event chỉ tính một việc.
function summary(db, o = {}) {
  const from = o.from, to = o.to;
  const live = goLiveDay(db);
  const preContract = !!(to && live && to < live);
  const partial = !!(from && live && from < live && (!to || to >= live));
  const out = new Map();
  if (!preContract) {
    const rows = db.all(`SELECT c.*, e.occurred_at, e.branch_id, e.event_type
      FROM completion_credits c JOIN completion_events e ON e.id = c.event_id
      WHERE c.work_qty <> 0`);
    const byEvent = new Map();
    for (const r of rows) {
      const day = vnDay(r.occurred_at);
      if (from && day < from) continue;
      if (to && day > to) continue;
      if (o.branchId != null && (r.branch_id ?? 1) !== Number(o.branchId)) continue;
      if (o.userId != null && r.user_id !== Number(o.userId)) continue;
      const k = `${r.user_id}|${r.event_id}`;
      const cur = byEvent.get(k) || { user_id: r.user_id, event_id: r.event_id, event_qty: r.work_qty, roles: {} };
      cur.event_qty = Math.max(cur.event_qty, r.work_qty);
      cur.roles[r.credit_role] = (cur.roles[r.credit_role] || 0) + num(r.work_qty);
      byEvent.set(k, cur);
    }
    for (const e of byEvent.values()) {
      const u = out.get(e.user_id) || { user_id: e.user_id, work_count: 0, work_qty: 0, by_role: {} };
      u.work_count += e.event_qty > 0 ? 1 : e.event_qty < 0 ? -1 : 0;
      u.work_qty += e.event_qty;
      for (const [role, qty] of Object.entries(e.roles)) u.by_role[role] = (u.by_role[role] || 0) + qty;
      out.set(e.user_id, u);
    }
  }
  const names = new Map(db.all('SELECT id, full_name FROM users').map(u => [u.id, u.full_name]));
  return {
    from, to, timezone: 'Asia/Ho_Chi_Minh', source: 'completion_credits',
    pre_contract: preContract, partial,
    items: [...out.values()].map(x => ({ ...x, full_name: names.get(x.user_id) ?? null })),
  };
}

function createService(db, ctx) {
  // Hỗ trợ cả gọi nội bộ (q, input) và gọi theo contract (db, q, input).
  const bind = (fn) => (first, ...rest) => (first && typeof first.get === 'function' && typeof first.run === 'function')
    ? fn(first, ...rest)
    : fn(db, first, ...rest);
  return {
    record: bind(record),
    completeService: bind(completeService),
    completeExam: bind(completeExam),
    closeVisit: bind(closeVisit),
    recordCorrection: bind(recordCorrection),
    reverse: bind(reverse),
    get: bind(get),
    listForVisit: bind(listForVisit),
    summary: bind(summary),
  };
}

function routes(r, ctx) {
  const { db } = ctx;
  r.post('/api/clinical/completions/:id/reverse', ['manager'], (q) => {
    const original = db.get('SELECT * FROM completion_events WHERE id = ?', Number(q.params.id));
    if (!original) q.fail(404, 'Không thấy completion event');
    if (original.event_type !== 'service_completed') q.fail(409, 'Chỉ đảo được service_completed');
    if (!q.scope.has(original.branch_id ?? 1, 'records')) q.fail(403, 'Ngoài phạm vi');
    const reason = String(q.body?.reason ?? '').trim();
    if (reason.length < 5) q.fail(400, 'Cần lý do ≥ 5 ký tự');
    const out = db.tx(() => reverse(db, q, { kind: 'void', event_id: original.id, reason, actor_user_id: q.user.id }));
    if (out?.error === 'not_completion') q.fail(409, 'Chỉ đảo được service_completed');
    q.audit('completion_reverse', 'completion_event', original.id, { reason, reversal_id: out.event.id });
    return { ok: true, event_id: out.event.id, created: out.created };
  });
}

module.exports = {
  migrate, createService, routes,
  record, completeService, completeExam, closeVisit, recordCorrection, reverse, get, listForVisit, summary,
};
