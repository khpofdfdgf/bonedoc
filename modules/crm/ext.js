// Phần mở rộng module CRM (phase 4): nhóm khách động, hồ sơ chăm sóc, khuyến mãi/voucher, điểm hết hạn,
// đồng ý tiếp thị, Zalo OA/ZNS (adapter mock). Xem docs/modules/crm.md.
const runtime = require('../../core/runtime');
const crypto = require('node:crypto');
const { ipBucket } = require('../../core/ipbucket');

const INTERACTION_TYPES = ['call', 'sms', 'zalo', 'email', 'meeting', 'visit_note', 'note'];
const COND_FIELDS = {   // trường điều kiện nhóm động -> kiểu
  age: 'num', gender: 'text', area: 'text', service: 'text', visits: 'num', spend: 'num', chronic: 'text', last_visit_days: 'num', tier: 'text', marketing: 'num',
};
const COND_CMP = ['eq', 'ne', 'gt', 'gte', 'lt', 'lte', 'contains', 'notcontains'];
// Chi phí tin nhắn là mặc định kinh doanh cho adapter mock (VND/tin), thay bằng bảng giá nhà cung cấp khi đăng ký thật.
const COST_PER_MSG = { app: 0, sms: 350, zalo: 250, email: 0 };
const POINT_EXPIRE_MONTHS = 12;      // điểm hết hạn sau 12 tháng kể từ ngày tích (mặc định kinh doanh; q.legal.loyalty.points_expire_months nếu có)
const POINT_NOTICE_DAYS = 30;        // báo trước 30 ngày (QL-07)
const VOUCHER_DEFAULT_DAYS = 30;
const ZALO_TOKEN_HOURS = 25;         // access token Zalo OA sống khoảng 25 giờ; refresh token ~3 tháng (mock)
const ZALO_REFRESH_DAYS = 90;
const WINDOW_MS = 300e3;             // callback Zalo: lệch thời gian tối đa 5 phút

const csvCell = (v) => { let s = String(v ?? ''); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
const money = (n) => Math.round(Number(n) || 0);

function migrate(db) {
  const addCol = (t, c, type) => { if (!db.all(`PRAGMA table_info(${t})`).some(x => x.name === c)) db.exec(`ALTER TABLE ${t} ADD COLUMN ${c} ${type}`); };
  db.exec(`
  CREATE TABLE IF NOT EXISTS crm_segment_members(segment_id INTEGER NOT NULL, patient_id INTEGER NOT NULL, added_at TEXT DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY(segment_id, patient_id));
  CREATE TABLE IF NOT EXISTS crm_interactions(
    id INTEGER PRIMARY KEY, patient_id INTEGER NOT NULL REFERENCES patients(id), type TEXT NOT NULL, channel TEXT, direction TEXT DEFAULT 'out',
    content TEXT NOT NULL, outcome TEXT, created_by INTEGER NOT NULL, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
  CREATE INDEX IF NOT EXISTS ix_crm_inter_patient ON crm_interactions(patient_id, id);
  CREATE TRIGGER IF NOT EXISTS crm_inter_no_update BEFORE UPDATE ON crm_interactions BEGIN SELECT RAISE(ABORT, 'crm_interactions is append-only'); END;
  CREATE TRIGGER IF NOT EXISTS crm_inter_no_delete BEFORE DELETE ON crm_interactions BEGIN SELECT RAISE(ABORT, 'crm_interactions is append-only'); END;
  CREATE TABLE IF NOT EXISTS crm_promotions(
    id INTEGER PRIMARY KEY, name TEXT NOT NULL, kind TEXT NOT NULL,           -- percent | amount
    value INTEGER NOT NULL, min_amount INTEGER NOT NULL DEFAULT 0, max_discount INTEGER,
    start_date TEXT, end_date TEXT, status TEXT NOT NULL DEFAULT 'active',    -- active | paused
    created_by INTEGER, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
  CREATE TABLE IF NOT EXISTS crm_vouchers(
    id INTEGER PRIMARY KEY, code TEXT UNIQUE NOT NULL, promotion_id INTEGER NOT NULL REFERENCES crm_promotions(id), patient_id INTEGER,
    expires_at TEXT, max_uses INTEGER NOT NULL DEFAULT 1, status TEXT NOT NULL DEFAULT 'active',   -- active | cancelled
    source TEXT DEFAULT 'manual', source_key TEXT UNIQUE, created_by INTEGER, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
  CREATE TABLE IF NOT EXISTS crm_voucher_uses(
    id INTEGER PRIMARY KEY, voucher_id INTEGER NOT NULL REFERENCES crm_vouchers(id), patient_id INTEGER, ref TEXT,
    base_amount INTEGER NOT NULL, discount_vnd INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'used',   -- used | void
    void_reason TEXT, created_by INTEGER, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
  CREATE UNIQUE INDEX IF NOT EXISTS ux_crm_voucher_ref ON crm_voucher_uses(voucher_id, ref) WHERE ref IS NOT NULL;
  CREATE TABLE IF NOT EXISTS crm_consent_log(
    id INTEGER PRIMARY KEY, patient_id INTEGER NOT NULL, action TEXT NOT NULL, channel TEXT DEFAULT 'all', source TEXT, note TEXT, created_by INTEGER, at TEXT DEFAULT CURRENT_TIMESTAMP);
  CREATE INDEX IF NOT EXISTS ix_crm_consent_patient ON crm_consent_log(patient_id, id);
  CREATE TRIGGER IF NOT EXISTS crm_consent_no_update BEFORE UPDATE ON crm_consent_log BEGIN SELECT RAISE(ABORT, 'crm_consent_log is append-only'); END;
  CREATE TRIGGER IF NOT EXISTS crm_consent_no_delete BEFORE DELETE ON crm_consent_log BEGIN SELECT RAISE(ABORT, 'crm_consent_log is append-only'); END;
  CREATE TABLE IF NOT EXISTS crm_inbox(
    id INTEGER PRIMARY KEY, patient_id INTEGER, channel TEXT NOT NULL DEFAULT 'zalo', from_addr TEXT, body TEXT NOT NULL, provider_id TEXT UNIQUE,
    received_at TEXT DEFAULT CURRENT_TIMESTAMP, handled_at TEXT, handled_by INTEGER);
  CREATE TABLE IF NOT EXISTS crm_zalo_token(
    id INTEGER PRIMARY KEY CHECK(id = 1), status TEXT NOT NULL DEFAULT 'ok', access_hint TEXT, expires_at TEXT, refresh_expires_at TEXT, refreshed_at TEXT, last_error TEXT);
  `);
  db.exec(`
  CREATE TABLE IF NOT EXISTS crm_survey_forms(id INTEGER PRIMARY KEY, title TEXT NOT NULL, questions TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1, created_by INTEGER, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
  CREATE TABLE IF NOT EXISTS crm_survey_tokens(token_hash TEXT PRIMARY KEY, visit_id INTEGER NOT NULL, patient_id INTEGER NOT NULL, form_id INTEGER, expires_at TEXT NOT NULL, used_at TEXT, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
  `);
  addCol('crm_feedback', 'answers', 'TEXT');
  addCol('crm_segments', 'kind', "TEXT DEFAULT 'rule'");     // rule (bộ lọc cũ) | dynamic (điều kiện AND/OR) | static (chọn tay)
  addCol('crm_segments', 'refreshed_at', 'TEXT');
  addCol('crm_campaigns', 'promotion_id', 'INTEGER');
  addCol('crm_campaigns', 'voucher_days', 'INTEGER');
  addCol('crm_outbox', 'cost_vnd', 'INTEGER DEFAULT 0');
  addCol('crm_outbox', 'delivery_status', 'TEXT');          // delivered | read | failed (theo callback nhà cung cấp)
  addCol('crm_outbox', 'delivery_at', 'TEXT');
  addCol('crm_outbox', 'tpl', 'TEXT');                       // mẫu tin của cổng SMS cho tin chăm sóc (recall_remind | survey_invite)
  addCol('crm_outbox', 'tpl_vars', 'TEXT');                  // giá trị điền mẫu (JSON), ngoài clinic / phone do cổng lấy từ cài đặt
  addCol('crm_consent_log', 'evidence', 'TEXT');             // bằng chứng đồng ý tiếp thị (số phiếu, ...)
  // Điều kiện chương trình khuyến mãi: áp dụng cho khoản nào, mua bao nhiêu giảm bấy nhiêu, lượt mỗi khách, chỉ khách mới, tự áp dụng.
  addCol('crm_promotions', 'scope_json', 'TEXT');            // {categories:[], services:[id], packages:[id]}; NULL = mọi khoản
  addCol('crm_promotions', 'tiers_json', 'TEXT');            // [{min, value}]: khoản áp dụng từ min đồng thì giảm value (% hoặc đ theo kind)
  addCol('crm_promotions', 'per_patient_max', 'INTEGER');    // mỗi khách dùng tối đa N lần trong chương trình
  addCol('crm_promotions', 'new_patient_only', 'INTEGER DEFAULT 0');   // chỉ khách chưa từng thanh toán
  addCol('crm_promotions', 'auto', 'INTEGER DEFAULT 0');     // tự áp dụng: thu ngân thấy gợi ý, không cần phát mã (mã hệ thống TD<id>)
  addCol('crm_promotions', 'system', 'TEXT');                // chương trình do hệ thống tạo: 'referral' (Thưởng giới thiệu, modules/crm/referral.js)
  addCol('crm_vouchers', 'amount_vnd', 'INTEGER');           // voucher giảm số tiền cố định riêng mã này (thưởng giới thiệu); NULL = theo chương trình
}

function routes(r, ctx, H) {
  const { db, fail } = ctx;
  const { STAFF, CAMPAIGN_ROLES, localDate, localIso, addDays, getPatient, balance, tableExists, CHANNELS, normPhone, optedOut, isDnc, windowOf, adPrefix, nextWindow, smsGw, setting, clinicName, SOURCES, OPTOUT_HINT } = H;
  const MGR = ['manager'];
  const nowIso = () => new Date().toISOString();

  // ================= Nhóm khách hàng (QL-01) =================
  const isNew = (rule) => rule && Array.isArray(rule.conds);
  function validateRule(rule) {
    if (!['and', 'or'].includes(rule.op)) fail(400, 'op phải là and hoặc or');
    if (!rule.conds.length || rule.conds.length > 20) fail(400, 'Cần 1-20 điều kiện');
    return {
      op: rule.op, conds: rule.conds.map((c) => {
        if (!COND_FIELDS[c?.field]) fail(400, `Trường điều kiện không hợp lệ: ${c?.field}`);
        if (!COND_CMP.includes(c.cmp)) fail(400, `Phép so sánh không hợp lệ: ${c.cmp}`);
        if (c.value === undefined || c.value === null || c.value === '') fail(400, `Thiếu giá trị cho điều kiện ${c.field}`);
        if (COND_FIELDS[c.field] === 'num' && !Number.isFinite(Number(c.value))) fail(400, `Giá trị của ${c.field} phải là số`);
        return { field: c.field, cmp: c.cmp, value: COND_FIELDS[c.field] === 'num' ? Number(c.value) : String(c.value) };
      }),
    };
  }
  const fold = (s) => String(s ?? '').toLowerCase().normalize('NFC');
  function factsMap() {   // dữ liệu tổng hợp theo bệnh nhân (một lượt, không N+1)
    const m = new Map();
    const get = (id) => { let f = m.get(id); if (!f) { f = { visits: 0, last_visit: null, services: [], spend: 0 }; m.set(id, f); } return f; };
    for (const v of db.all("SELECT patient_id, COUNT(*) AS n, MAX(substr(registered_at,1,10)) AS last FROM visits WHERE status <> 'cancelled' GROUP BY patient_id")) { const f = get(v.patient_id); f.visits = v.n; f.last_visit = v.last; }
    for (const s of db.all(`SELECT v.patient_id, s.name, s.code FROM visit_services vs JOIN visits v ON v.id = vs.visit_id JOIN services s ON s.id = vs.service_id
      WHERE vs.status <> 'cancelled' AND v.status <> 'cancelled' GROUP BY v.patient_id, s.id`)) get(s.patient_id).services.push(fold(s.name), fold(s.code));
    if (tableExists('fin_receipts') && tableExists('fin_payments')) {
      for (const s of db.all(`SELECT rc.patient_id, COALESCE(SUM(CASE WHEN p.kind = 'refund' THEN -p.amount ELSE p.amount END),0) AS s
        FROM fin_payments p JOIN fin_receipts rc ON rc.id = p.receipt_id WHERE rc.status = 'active' GROUP BY rc.patient_id`)) get(s.patient_id).spend = s.s;
    } else {
      for (const s of db.all(`SELECT v.patient_id, COALESCE(SUM(vs.unit_price * vs.quantity),0) AS s FROM visit_services vs JOIN visits v ON v.id = vs.visit_id
        WHERE vs.status <> 'cancelled' AND v.status <> 'cancelled' GROUP BY v.patient_id`)) get(s.patient_id).spend = s.s;
    }
    return m;
  }
  function valueOf(p, f, field, today) {
    switch (field) {
      case 'age': return p.dob && /^\d{4}/.test(p.dob) ? Number(today.slice(0, 4)) - Number(p.dob.slice(0, 4)) : null;
      case 'gender': return p.gender ?? '';
      case 'area': return fold(p.address);
      case 'service': return f.services;
      case 'visits': return f.visits;
      case 'spend': return f.spend;
      case 'chronic': return fold(p.medical_history);
      case 'last_visit_days': return f.last_visit ? Math.floor((Date.parse(today) - Date.parse(f.last_visit)) / 86400e3) : null;
      case 'tier': return db.get('SELECT tier FROM crm_members WHERE patient_id = ?', p.id)?.tier ?? 'none';
      case 'marketing': return p.marketing_consent === 1 ? 1 : 0;
    }
  }
  function matchCond(val, c) {
    if (c.field === 'service') {
      const hit = (val || []).some(x => x && x.includes(fold(c.value)));
      return c.cmp === 'notcontains' || c.cmp === 'ne' ? !hit : hit;
    }
    if (val === null || val === undefined) return false;   // thiếu dữ liệu: không thỏa điều kiện
    if (COND_FIELDS[c.field] === 'text') {
      const a = fold(val), b = fold(c.value);
      switch (c.cmp) { case 'eq': return a === b; case 'ne': return a !== b; case 'contains': return a.includes(b); case 'notcontains': return !a.includes(b); default: return false; }
    }
    switch (c.cmp) { case 'eq': return val === c.value; case 'ne': return val !== c.value; case 'gt': return val > c.value; case 'gte': return val >= c.value; case 'lt': return val < c.value; case 'lte': return val <= c.value; default: return false; }
  }
  function evalRule(rule) {
    const today = localDate(), fm = factsMap(), out = [];
    const empty = { visits: 0, last_visit: null, services: [], spend: 0 };
    for (const p of db.all('SELECT * FROM patients WHERE deleted_at IS NULL AND merged_into IS NULL ORDER BY id')) {
      const f = fm.get(p.id) || empty;
      const res = rule.conds.map(c => matchCond(valueOf(p, f, c.field, today), c));
      if (rule.op === 'and' ? res.every(Boolean) : res.some(Boolean)) out.push(p.id);
    }
    return out;
  }
  function refreshSegment(seg) {
    if (seg.kind === 'static') return;
    const rule = JSON.parse(seg.rule);
    if (!isNew(rule)) return;
    const ids = evalRule(rule);
    db.tx(() => {
      db.run('DELETE FROM crm_segment_members WHERE segment_id = ?', seg.id);
      for (const id of ids) db.run('INSERT INTO crm_segment_members(segment_id, patient_id) VALUES (?,?)', seg.id, id);
      db.run('UPDATE crm_segments SET refreshed_at = ? WHERE id = ?', nowIso(), seg.id);
    });
  }
  const dueRefresh = (seg) => seg.kind === 'dynamic' && (!seg.refreshed_at || localDate(new Date(seg.refreshed_at)) < localDate());   // cập nhật mỗi ngày khi có truy cập đầu tiên (hoặc gọi /refresh bằng lịch đêm)
  const segmentRows = (seg, limit = 5000, q = null) => {   // danh sách khách của nhóm: dòng bệnh nhân đầy đủ, lọc theo phạm vi khu vực của người gọi (q)
    const rule = JSON.parse(seg.rule);
    if (seg.kind === 'rule' || !seg.kind) return H.queryCustomers(rule, limit, q).map(c => db.get('SELECT * FROM patients WHERE id = ?', c.id));
    if (dueRefresh(seg)) { refreshSegment(seg); seg = db.get('SELECT * FROM crm_segments WHERE id = ?', seg.id); }
    const sc = q ? q.scope.sql('p.branch_id', 'patients') : { sql: '1=1', params: [] };
    return db.all(`SELECT p.* FROM crm_segment_members m JOIN patients p ON p.id = m.patient_id WHERE m.segment_id = ? AND p.deleted_at IS NULL AND p.merged_into IS NULL AND ${sc.sql} ORDER BY p.id LIMIT ?`, seg.id, ...sc.params, limit);
  };
  const segView = (s, q) => { const sc = q ? q.scope.sql('p.branch_id', 'patients') : { sql: '1=1', params: [] };
    return { ...s, kind: s.kind || 'rule', rule: JSON.parse(s.rule), members: s.kind === 'rule' || !s.kind ? null : db.get(`SELECT COUNT(*) AS n FROM crm_segment_members m JOIN patients p ON p.id = m.patient_id WHERE m.segment_id = ? AND ${sc.sql}`, s.id, ...sc.params).n }; };
  const SEG_KEYS = ['q', 'tier', 'gender', 'age_min', 'age_max', 'min_visits', 'max_visits', 'inactive_days', 'marketing'];
  const getSeg = (id) => db.get('SELECT * FROM crm_segments WHERE id = ?', Number(id)) || fail(404, 'Không thấy nhóm');

  r.get('/api/crm/segments', STAFF, (q) => db.all('SELECT * FROM crm_segments ORDER BY id DESC').map(s => segView(s, q)));
  r.post('/api/crm/segments', ['manager', 'receptionist'], (q) => {
    const b = q.body;
    if (!String(b.name || '').trim()) fail(400, 'Thiếu tên nhóm');
    let kind = 'rule', rule;
    if (b.kind === 'static') { kind = 'static'; rule = {}; }
    else if (isNew(b.rule)) { kind = 'dynamic'; rule = validateRule(b.rule); }
    else rule = Object.fromEntries(Object.entries(b.rule || {}).filter(([k, v]) => SEG_KEYS.includes(k) && v !== '' && v != null));
    const { id } = db.run('INSERT INTO crm_segments(name, rule, kind, created_by) VALUES (?,?,?,?)', b.name, JSON.stringify(rule), kind, q.user.id);
    if (kind === 'static') for (const pid of [...new Set(b.patient_ids || [])]) db.run('INSERT OR IGNORE INTO crm_segment_members(segment_id, patient_id) VALUES (?,?)', id, getPatient(pid, q).id);
    if (kind === 'dynamic') refreshSegment(getSeg(id));
    q.audit('create', 'crm_segment', id, { kind, rule }); return { id, kind };
  });
  r.put('/api/crm/segments/:id/members', ['manager', 'receptionist'], (q) => {   // nhóm tĩnh: thêm/bớt thành viên chọn tay
    const s = getSeg(q.params.id);
    if (s.kind !== 'static') fail(409, 'Chỉ nhóm tĩnh mới chọn thành viên bằng tay');
    for (const pid of q.body.add || []) db.run('INSERT OR IGNORE INTO crm_segment_members(segment_id, patient_id) VALUES (?,?)', s.id, getPatient(pid, q).id);
    for (const pid of q.body.remove || []) db.run('DELETE FROM crm_segment_members WHERE segment_id = ? AND patient_id = ?', s.id, Number(pid));
    q.audit('update', 'crm_segment', s.id, { add: (q.body.add || []).length, remove: (q.body.remove || []).length });
    return { members: db.get('SELECT COUNT(*) AS n FROM crm_segment_members WHERE segment_id = ?', s.id).n };
  });
  r.post('/api/crm/segments/refresh', MGR, (q) => {   // gọi theo lịch hằng đêm (cron hệ thống) hoặc bằng tay
    const segs = db.all("SELECT * FROM crm_segments WHERE kind = 'dynamic'");
    for (const s of segs) refreshSegment(s);
    q.audit('segments_refresh', 'crm_segment', null, { n: segs.length }); return { refreshed: segs.length };
  });
  r.get('/api/crm/segments/:id/members', STAFF, (q) => {
    const s = getSeg(q.params.id);
    q.audit('read', 'crm_segment', s.id);
    const rows = segmentRows(s, 1000, q);
    if (s.kind === 'rule' || !s.kind) return H.queryCustomers(JSON.parse(s.rule), 1000, q).map(H.maskPhone);
    const fm = factsMap();
    return rows.map(p => ({ id: p.id, code: p.code, full_name: p.full_name, phone: ctx.crypto.mask(p.phone, 3), gender: p.gender, dob: p.dob, visits: fm.get(p.id)?.visits ?? 0, last_visit: fm.get(p.id)?.last_visit ?? null, marketing_consent: p.marketing_consent }));
  });
  r.get('/api/crm/segments/:id/export', CAMPAIGN_ROLES, (q) => {   // CSV UTF-8 (mở bằng Excel): Mã KH, Họ tên, SĐT, Nhóm
    const s = getSeg(q.params.id), rows = segmentRows(s, 20000, q);
    q.audit('export', 'crm_segment', s.id, { rows: rows.length });
    const body = '\uFEFF' + ['Mã KH,Họ tên,SĐT,Nhóm', ...rows.map(p => [p.code, p.full_name, p.phone, s.name].map(csvCell).join(','))].join('\r\n') + '\r\n';
    return q.file(body, 'text/csv; charset=utf-8', `nhom-${s.id}.csv`);
  });

  // ================= Hồ sơ chăm sóc (QL-02) =================
  r.post('/api/crm/interactions', STAFF, (q) => {
    const b = q.body, p = getPatient(b.patient_id, q);
    if (!INTERACTION_TYPES.includes(b.type)) fail(400, 'Loại tương tác không hợp lệ');
    if (!String(b.content || '').trim()) fail(400, 'Thiếu nội dung tương tác');
    if (String(b.content).length > 2000) fail(400, 'Nội dung quá dài');
    return db.tx(() => {
      const { id } = db.run('INSERT INTO crm_interactions(patient_id, type, channel, direction, content, outcome, created_by) VALUES (?,?,?,?,?,?,?)',
        p.id, b.type, b.channel ?? null, b.direction === 'in' ? 'in' : 'out', String(b.content), b.outcome ?? null, q.user.id);
      let task_id = null;
      if (b.task?.title) task_id = db.run("INSERT INTO crm_tasks(patient_id, title, due_at, source, ref_id, assignee_id) VALUES (?,?,?, 'interaction', ?, ?)", p.id, String(b.task.title), b.task.due_at || localIso(addDays(new Date(), 1)), id, b.task.assignee_id ?? q.user.id).id;
      q.audit('create', 'crm_interaction', id, { patient_id: p.id, type: b.type }); return { id, task_id };
    });
  });
  r.post('/api/crm/tasks', CAMPAIGN_ROLES, (q) => {
    const b = q.body;
    if (!String(b.title || '').trim()) fail(400, 'Thiếu tiêu đề nhiệm vụ');
    if (b.patient_id != null) getPatient(b.patient_id, q);
    const { id } = db.run("INSERT INTO crm_tasks(patient_id, title, due_at, source, assignee_id) VALUES (?,?,?, 'manual', ?)", b.patient_id ?? null, String(b.title), b.due_at || localIso(addDays(new Date(), 1)), b.assignee_id ?? q.user.id);
    q.audit('create', 'crm_task', id); return { id };
  });
  r.get('/api/crm/customers/:id/timeline', STAFF, (q) => {
    const p = getPatient(q.params.id, q), type = q.query.type || null, now = localIso();
    q.audit('read', 'patient', p.id, { module: 'crm', view: 'timeline' });
    const items = [];
    for (const i of db.all('SELECT i.*, u.full_name AS actor FROM crm_interactions i LEFT JOIN users u ON u.id = i.created_by WHERE i.patient_id = ?', p.id))
      items.push({ type: i.type, at: i.created_at, channel: i.channel, actor: i.actor, text: i.content, outcome: i.outcome, id: i.id, source: 'interaction' });
    for (const m of db.all("SELECT id, channel, category, status, delivery_status, COALESCE(sent_at, scheduled_at) AS at, substr(body,1,120) AS body FROM crm_outbox WHERE patient_id = ?", p.id))
      items.push({ type: 'message', at: m.at, channel: m.channel, actor: 'Hệ thống', text: m.body, outcome: m.delivery_status || m.status, id: m.id, source: 'outbox' });
    for (const f of db.all('SELECT f.id, f.kind, f.code, f.nps, f.status, f.category, f.created_at, u.full_name AS actor FROM crm_feedback f LEFT JOIN users u ON u.id = f.created_by WHERE f.patient_id = ?', p.id))
      items.push({ type: f.kind === 'complaint' ? 'complaint' : 'survey', at: f.created_at, actor: f.actor, text: f.kind === 'complaint' ? `Khiếu nại ${f.code} (${f.category})` : `Khảo sát NPS ${f.nps}`, outcome: f.status, id: f.id, source: 'feedback' });
    for (const v of db.all("SELECT id, code, status, registered_at FROM visits WHERE patient_id = ? AND status <> 'cancelled'", p.id))
      items.push({ type: 'visit', at: v.registered_at, actor: null, text: `Lượt khám ${v.code}`, outcome: v.status, id: v.id, source: 'visit' });
    for (const l of db.all('SELECT id, kind, delta, reason, created_at FROM crm_points_ledger WHERE patient_id = ?', p.id))
      items.push({ type: 'points', at: l.created_at, actor: null, text: `${l.delta > 0 ? '+' : ''}${l.delta} điểm (${l.kind}) ${l.reason || ''}`.trim(), id: l.id, source: 'points' });
    const tasks = db.all("SELECT t.*, u.full_name AS assignee FROM crm_tasks t LEFT JOIN users u ON u.id = t.assignee_id WHERE t.patient_id = ?", p.id)
      .map(t => ({ ...t, overdue: t.status === 'open' && !!t.due_at && t.due_at < now }));
    for (const t of tasks) items.push({ type: 'task', at: t.created_at, actor: t.assignee, text: t.title, outcome: t.status, due_at: t.due_at, overdue: t.overdue, id: t.id, source: 'task' });
    items.sort((a, b) => String(b.at).localeCompare(String(a.at)));
    return { items: type ? items.filter(i => i.type === type) : items, types: [...new Set(items.map(i => i.type))], tasks, overdue_tasks: tasks.filter(t => t.overdue).length };
  });

  // ================= Khuyến mãi và voucher (QL-05) =================
  // Điều kiện: "Áp dụng cho" (nhóm dịch vụ, dịch vụ / gói cụ thể; trống = mọi khoản), bậc "mua bao nhiêu giảm bấy nhiêu",
  // đơn tối thiểu, giảm tối đa, ngày hiệu lực, lượt mỗi khách, chỉ khách mới, tự áp dụng (không cần phát mã).
  // Khoản (item) do nơi thu tiền gửi: { kind: service|drug|package, service_id?, package_id?, category, amount }.
  const SCOPE_CATS = { exam: 'Khám', lab: 'Xét nghiệm', imaging: 'Chẩn đoán hình ảnh', procedure: 'Thủ thuật', package: 'Gói khám', drug: 'Thuốc' };
  const parseJ = (s, d) => { try { return s ? JSON.parse(s) ?? d : d; } catch { return d; } };
  const scopeOf = (p) => {
    const s = parseJ(p.scope_json, null);
    return s && (s.categories?.length || s.services?.length || s.packages?.length) ? { categories: s.categories || [], services: (s.services || []).map(Number), packages: (s.packages || []).map(Number) } : null;
  };
  const tiersOf = (p) => parseJ(p.tiers_json, []);
  const itemIn = (sc, it) => !sc || (it.category && sc.categories.includes(it.category)) || (it.service_id != null && sc.services.includes(Number(it.service_id)))
    || (it.package_id != null && sc.packages.includes(Number(it.package_id)));
  const codesOf = (table, ids) => (ids.length && tableExists(table) ? db.all(`SELECT id, code, name FROM ${table} WHERE id IN (${ids.map(() => '?').join(',')})`, ...ids) : []);
  const scopeLabel = (sc) => {
    if (!sc) return 'mọi khoản';
    const parts = [];
    if (sc.categories.length) parts.push('nhóm ' + sc.categories.map((c) => SCOPE_CATS[c] || c).join(', '));
    const named = [...codesOf('services', sc.services), ...codesOf('fin_packages', sc.packages)];
    if (named.length) parts.push(named.map((x) => `${x.code} ${x.name}`).join(', '));
    return parts.join('; ') || 'mọi khoản';
  };
  // Khách mới = chưa có phiếu thu / gói đã bán còn hiệu lực (trừ chính giao dịch đang tạo: ref = mã phiếu hoặc mã bán gói).
  const isNewPatient = (pid, ref) => !(tableExists('fin_receipts') && db.get("SELECT 1 FROM fin_receipts WHERE patient_id = ? AND status = 'active' AND code IS NOT ? LIMIT 1", pid, ref ?? null))
    && !(tableExists('fin_package_sales') && db.get("SELECT 1 FROM fin_package_sales WHERE patient_id = ? AND status <> 'refunded' AND voucher_no IS NOT ? LIMIT 1", pid, ref ?? null));
  const autoCode = (id) => 'TD' + String(id).padStart(4, '0');
  const promoView = (p) => {
    const u = db.get(`SELECT COUNT(*) AS uses, COALESCE(SUM(discount_vnd),0) AS discount, COALESCE(SUM(base_amount - discount_vnd),0) AS revenue
      FROM crm_voucher_uses x JOIN crm_vouchers v ON v.id = x.voucher_id WHERE v.promotion_id = ? AND x.status = 'used'`, p.id);
    const sc = scopeOf(p);
    return { ...p, scope: sc, scope_label: scopeLabel(sc), tiers: tiersOf(p), auto: !!p.auto, new_patient_only: !!p.new_patient_only,
      auto_code: p.auto ? db.get("SELECT code FROM crm_vouchers WHERE promotion_id = ? AND source = 'auto'", p.id)?.code ?? null : null,
      uses: u.uses, discount_total: u.discount, revenue_after_discount: u.revenue, vouchers: db.get("SELECT COUNT(*) AS n FROM crm_vouchers WHERE promotion_id = ? AND source <> 'auto'", p.id).n };
  };
  const intIn = (v, lo, hi, what) => { if (!Number.isInteger(v) || v < lo || v > hi) fail(400, `${what} phải là số nguyên ${lo}-${hi}`); return v; };
  // b.scope: { categories: ['lab', ...], codes: 'GK01, GOI-RANG' } -> mã tra trong bảng giá dịch vụ (services) và gói trọn gói (fin_packages)
  function parseScope(sc) {
    if (sc == null) return null;
    if (typeof sc !== 'object') fail(400, 'Áp dụng cho không hợp lệ', { field: 'scope' });
    const cats = [...new Set([].concat(sc.categories || []).map(String))];
    const bad = cats.filter((c) => !SCOPE_CATS[c]);
    if (bad.length) fail(400, `Nhóm không hợp lệ: ${bad.join(', ')}`, { field: 'scope' });
    const codes = [...new Set((Array.isArray(sc.codes) ? sc.codes : String(sc.codes || '').split(/[\s,;]+/)).map((c) => String(c).trim().toUpperCase()).filter(Boolean))];
    if (codes.length > 50) fail(400, 'Tối đa 50 mã dịch vụ / gói', { field: 'scope' });
    const services = [], packages = [], unknown = [];
    for (const c of codes) {
      const s = db.get('SELECT id FROM services WHERE upper(code) = ?', c), pk = tableExists('fin_packages') ? db.get('SELECT id FROM fin_packages WHERE upper(code) = ?', c) : null;
      if (s) services.push(s.id); if (pk) packages.push(pk.id); if (!s && !pk) unknown.push(c);
    }
    if (unknown.length) fail(400, `Không thấy dịch vụ / gói mã: ${unknown.join(', ')}`, { field: 'scope' });
    return cats.length || services.length || packages.length ? { categories: cats, services, packages } : null;
  }
  // b.tiers: [{ min, value }] hoặc chuỗi "1000000:5, 3000000:10" (từ 1 triệu giảm 5, từ 3 triệu giảm 10)
  function parseTiers(t, kind) {
    if (t == null || t === '' || (Array.isArray(t) && !t.length)) return null;
    const list = Array.isArray(t) ? t : String(t).split(/[,;\n]+/).filter((x) => x.trim()).map((x) => { const [min, value] = x.split(':').map((y) => Number(String(y).replace(/[.\s]/g, ''))); return { min, value }; });
    if (list.length > 10) fail(400, 'Tối đa 10 bậc', { field: 'tiers' });
    const out = list.map((x) => ({ min: Number(x.min), value: Number(x.value) }));
    for (const x of out) {
      if (!Number.isInteger(x.min) || x.min < 0) fail(400, 'Bậc: số tiền từ phải là số nguyên không âm', { field: 'tiers' });
      if (!Number.isInteger(x.value) || x.value < 1 || x.value > (kind === 'percent' ? 100 : 1e9)) fail(400, `Bậc: mức giảm phải từ 1 đến ${kind === 'percent' ? '100 (%)' : '1.000.000.000 (đ)'}`, { field: 'tiers' });
    }
    out.sort((a, b) => a.min - b.min);
    if (new Set(out.map((x) => x.min)).size !== out.length) fail(400, 'Bậc bị trùng số tiền', { field: 'tiers' });
    return out;
  }
  r.post('/api/crm/promotions', MGR, (q) => {
    const b = q.body;
    if (!String(b.name || '').trim()) fail(400, 'Thiếu tên chương trình');
    if (!['percent', 'amount'].includes(b.kind)) fail(400, 'Loại giảm giá phải là percent hoặc amount');
    const tiers = parseTiers(b.tiers, b.kind);
    // có bậc thì mức giảm lấy theo bậc; value để trống dùng mức của bậc cao nhất (chỉ để hiển thị)
    const value = tiers && (b.value == null || b.value === '') ? tiers[tiers.length - 1].value : intIn(b.value, 1, b.kind === 'percent' ? 100 : 1e9, 'Mức giảm');
    const dOk = (d) => d == null || /^\d{4}-\d{2}-\d{2}$/.test(d);
    if (!dOk(b.start_date) || !dOk(b.end_date)) fail(400, 'Ngày phải có dạng YYYY-MM-DD');
    if (b.start_date && b.end_date && b.end_date < b.start_date) fail(400, 'Ngày kết thúc trước ngày bắt đầu');
    const scope = parseScope(b.scope);
    const perPatient = b.per_patient_max == null || b.per_patient_max === '' ? null : intIn(Number(b.per_patient_max), 1, 1000, 'Số lượt mỗi khách');
    const auto = b.auto === true || b.auto === 1 || b.auto === '1';
    const id = db.tx(() => {
      const { id } = db.run(`INSERT INTO crm_promotions(name, kind, value, min_amount, max_discount, start_date, end_date, created_by, scope_json, tiers_json, per_patient_max, new_patient_only, auto)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      b.name, b.kind, value, b.min_amount == null || b.min_amount === '' ? 0 : intIn(Number(b.min_amount), 0, 1e10, 'Giá trị tối thiểu'),
      b.max_discount == null || b.max_discount === '' ? null : intIn(Number(b.max_discount), 1, 1e10, 'Mức giảm tối đa'),
      b.start_date ?? null, b.end_date ?? null, q.user.id, scope ? JSON.stringify(scope) : null, tiers ? JSON.stringify(tiers) : null, perPatient,
      b.new_patient_only === true || b.new_patient_only === 1 || b.new_patient_only === '1' ? 1 : 0, auto ? 1 : 0);
      // Tự áp dụng: một mã hệ thống dùng chung, không giới hạn lượt (hạn và điều kiện theo chương trình)
      if (auto) db.run("INSERT INTO crm_vouchers(code, promotion_id, patient_id, expires_at, max_uses, source, source_key, created_by) VALUES (?,?,NULL,NULL,1000000000,'auto',?,?)", autoCode(id), id, 'auto:' + id, q.user.id);
      return id;
    });
    q.audit('create', 'crm_promotion', id, { kind: b.kind, value, scope, tiers, auto }); return promoView(db.get('SELECT * FROM crm_promotions WHERE id = ?', id));
  });
  r.get('/api/crm/promotions', STAFF, () => db.all('SELECT * FROM crm_promotions ORDER BY id DESC').map(promoView));
  r.put('/api/crm/promotions/:id', MGR, (q) => {
    if (!['active', 'paused'].includes(q.body.status)) fail(400, 'Trạng thái không hợp lệ');
    const sys = db.get('SELECT system FROM crm_promotions WHERE id = ?', Number(q.params.id))?.system;
    if (sys) fail(409, sys === 'points' ? 'Chương trình do hệ thống tạo: bật / tắt ở mục "Đổi điểm lấy voucher" (tab Khuyến mãi và voucher)' : 'Chương trình do hệ thống tạo: bật / tắt ở tab Người giới thiệu');
    if (!db.run('UPDATE crm_promotions SET status = ? WHERE id = ?', q.body.status, Number(q.params.id)).changes) fail(404, 'Không thấy chương trình');
    q.audit('update', 'crm_promotion', q.params.id, { status: q.body.status }); return { ok: true };
  });
  const newCode = () => 'VC' + crypto.randomBytes(5).toString('hex').toUpperCase();
  r.post('/api/crm/vouchers', MGR, (q) => {
    const b = q.body, promo = db.get('SELECT * FROM crm_promotions WHERE id = ?', Number(b.promotion_id)) || fail(404, 'Không thấy chương trình');
    if (promo.system) fail(409, 'Chương trình do hệ thống tạo: voucher tự sinh, không phát tay');
    const count = b.count == null ? 1 : intIn(b.count, 1, 500, 'Số lượng'), maxUses = b.max_uses == null ? 1 : intIn(b.max_uses, 1, 100000, 'Số lượt dùng');
    const pid = b.patient_id == null ? null : getPatient(b.patient_id, q).id;
    const exp = b.expires_at || localDate(addDays(new Date(), VOUCHER_DEFAULT_DAYS));
    if (!/^\d{4}-\d{2}-\d{2}/.test(exp)) fail(400, 'Hạn dùng phải có dạng YYYY-MM-DD');
    const codes = [];
    db.tx(() => { for (let i = 0; i < count; i++) { const code = newCode(); db.run('INSERT INTO crm_vouchers(code, promotion_id, patient_id, expires_at, max_uses, created_by) VALUES (?,?,?,?,?,?)', code, promo.id, pid, exp, maxUses, q.user.id); codes.push(code); } });
    q.audit('create', 'crm_voucher', null, { promotion_id: promo.id, count }); return { codes, expires_at: exp };
  });
  r.get('/api/crm/vouchers', STAFF, (q) => db.all(`SELECT v.*, pr.name AS promotion_name, (SELECT COUNT(*) FROM crm_voucher_uses x WHERE x.voucher_id = v.id AND x.status = 'used') AS used_count
    FROM crm_vouchers v JOIN crm_promotions pr ON pr.id = v.promotion_id WHERE (? IS NULL OR v.promotion_id = ?) ORDER BY v.id DESC LIMIT 300`, q.query.promotion_id ?? null, q.query.promotion_id ?? null));
  // items: các khoản của đơn (xem trên). Không có items: cả số tiền amount được coi là khoản áp dụng (gọi kiểu cũ).
  // ref: mã giao dịch đang tạo (để điều kiện "khách mới" không tính chính giao dịch này).
  function checkVoucher(code, amount, patientId, items = null, ref = null) {
    const v = db.get('SELECT * FROM crm_vouchers WHERE code = ?', String(code || '').trim().toUpperCase());
    if (!v) fail(404, 'Mã không đúng: không có voucher này trong hệ thống. Kiểm tra lại mã hoặc quẹt lại.');
    const pr = db.get('SELECT * FROM crm_promotions WHERE id = ?', v.promotion_id), today = localDate();
    if (v.status !== 'active') fail(409, 'Voucher đã bị hủy');
    if (v.expires_at && today > v.expires_at.slice(0, 10)) fail(409, `Voucher đã hết hạn (${v.expires_at.slice(0, 10)})`);
    if (pr.status !== 'active') fail(409, 'Chương trình khuyến mãi đang tạm dừng');
    if (pr.start_date && today < pr.start_date) fail(409, `Chương trình chưa bắt đầu (${pr.start_date})`);
    if (pr.end_date && today > pr.end_date) fail(409, `Chương trình đã kết thúc (${pr.end_date})`);
    const used = db.get("SELECT COUNT(*) AS n FROM crm_voucher_uses WHERE voucher_id = ? AND status = 'used'", v.id).n;
    if (used >= v.max_uses) fail(409, 'Voucher đã hết lượt sử dụng');
    if (v.patient_id && patientId != null && Number(patientId) !== v.patient_id) fail(409, 'Voucher dành cho khách hàng khác');
    if (v.patient_id && patientId == null) fail(409, 'Voucher dành riêng cho một khách hàng; cần chọn khách');
    if (!Number.isInteger(amount) || amount <= 0) fail(400, 'Số tiền không hợp lệ');
    const vnd = (n) => n.toLocaleString('vi-VN') + 'đ';
    // Áp dụng cho: chỉ tính các khoản trong phạm vi chương trình
    const sc = scopeOf(pr);
    let base = amount;
    if (Array.isArray(items) && items.length) {
      base = Math.min(amount, items.filter((it) => itemIn(sc, it)).reduce((s, it) => s + Math.max(0, Math.round(Number(it.amount) || 0)), 0));
      if (base <= 0) fail(409, `Voucher chỉ áp dụng cho ${scopeLabel(sc)}; đơn này không có khoản nào phù hợp`);
    }
    // Điều kiện theo khách
    if (pr.per_patient_max || pr.new_patient_only) {
      if (patientId == null) fail(409, 'Chương trình có điều kiện theo khách hàng; cần chọn khách');
      if (pr.per_patient_max) {
        const n = db.get("SELECT COUNT(*) n FROM crm_voucher_uses x JOIN crm_vouchers v2 ON v2.id = x.voucher_id WHERE v2.promotion_id = ? AND x.patient_id = ? AND x.status = 'used'", pr.id, Number(patientId)).n;
        if (n >= pr.per_patient_max) fail(409, `Khách đã dùng hết ${pr.per_patient_max} lượt của chương trình này`);
      }
      if (pr.new_patient_only && !isNewPatient(Number(patientId), ref)) fail(409, 'Chương trình chỉ dành cho khách mới (chưa từng thanh toán ở phòng khám)');
    }
    if (base < pr.min_amount) fail(409, `${sc ? 'Khoản áp dụng' : 'Đơn'} chưa đạt giá trị tối thiểu ${vnd(pr.min_amount)}`);
    // Mua bao nhiêu giảm bấy nhiêu: bậc cao nhất mà khoản áp dụng đạt tới
    const tiers = tiersOf(pr);
    let rate = pr.value, tier = null;
    if (tiers.length) {
      tier = [...tiers].reverse().find((t) => base >= t.min) || null;
      if (!tier) fail(409, `Chưa đạt mức giảm thấp nhất (từ ${vnd(tiers[0].min)})`);
      rate = tier.value;
    }
    // voucher có số tiền riêng (thưởng giới thiệu): giảm đúng số đó, tối đa bằng khoản áp dụng
    let d = v.amount_vnd != null ? v.amount_vnd : pr.kind === 'percent' ? Math.floor(base * rate / 100) : rate;
    if (pr.max_discount) d = Math.min(d, pr.max_discount);
    d = Math.min(d, base);
    return { voucher: v, promotion: pr, discount_vnd: d, final_amount: amount - d, eligible: base, tier };
  }
  const checkOut = (c) => ({ valid: true, code: c.voucher.code, promotion: c.promotion.name, discount_vnd: c.discount_vnd, final_amount: c.final_amount, eligible: c.eligible, tier: c.tier ?? null,
    auto: c.voucher.source === 'auto', label: `${c.voucher.source === 'auto' ? 'Khuyến mãi' : 'Voucher ' + c.voucher.code} - ${c.promotion.name}: giảm ${c.discount_vnd.toLocaleString('vi-VN')}đ` });
  // Khuyến mãi tự áp dụng giảm nhiều nhất cho đơn (không đạt điều kiện nào: null). Không ghi gì.
  // Gồm cả voucher thưởng giới thiệu của chính khách (hệ thống tự tạo, thu ngân thấy gợi ý "Áp dụng").
  function bestAuto(amount, patientId, items) {
    let best = null;
    for (const v of db.all(`SELECT v.code FROM crm_vouchers v JOIN crm_promotions p ON p.id = v.promotion_id WHERE v.status = 'active' AND p.status = 'active'
      AND ((v.source = 'auto' AND p.auto = 1) OR (v.source = 'referral' AND v.patient_id = ?)) ORDER BY v.id`, patientId == null ? -1 : Number(patientId))) {
      try { const c = checkVoucher(v.code, amount, patientId ?? null, items ?? null); if (!best || c.discount_vnd > best.discount_vnd) best = c; } catch { /* không đạt điều kiện */ }
    }
    return best ? checkOut(best) : null;
  }
  r.post('/api/crm/vouchers/validate', STAFF, (q) => checkOut(checkVoucher(q.body.code, q.body.amount, q.body.patient_id, Array.isArray(q.body.items) ? q.body.items : null)));
  // Ghi nhận dùng voucher: lõi dùng chung cho route và cho dịch vụ ctx.services.vouchers (module tài chính gọi). Cùng (voucher, ref) gọi lại thì trả lượt cũ (không trừ hai lần).
  function redeemCore(q, { code, amount, patientId = null, ref = null, items = null }) {
    return db.tx(() => {
      if (ref) {   // gọi lại cùng (voucher, ref): trả lượt cũ, kể cả khi voucher đã hết lượt do chính lượt này
        const v0 = db.get('SELECT * FROM crm_vouchers WHERE code = ?', String(code || '').trim().toUpperCase());
        const ex = v0 && db.get('SELECT * FROM crm_voucher_uses WHERE voucher_id = ? AND ref = ?', v0.id, ref);
        if (ex && ex.status === 'used') { const pr = db.get('SELECT * FROM crm_promotions WHERE id = ?', v0.promotion_id); return { ...checkOut({ voucher: v0, promotion: pr, discount_vnd: ex.discount_vnd, final_amount: ex.base_amount - ex.discount_vnd }), use_id: ex.id, duplicate: true }; }
      }
      const c = checkVoucher(code, amount, patientId, items, ref);
      const { id } = db.run('INSERT INTO crm_voucher_uses(voucher_id, patient_id, ref, base_amount, discount_vnd, created_by) VALUES (?,?,?,?,?,?)', c.voucher.id, patientId, ref, amount, c.discount_vnd, q.user.id);
      q.audit('voucher_redeem', 'crm_voucher', c.voucher.id, { ref, discount: c.discount_vnd }); return { ...checkOut(c), use_id: id };
    });
  }
  function voidUse(q, useId, reason) {
    if (!String(reason || '').trim()) fail(400, 'Cần lý do');
    if (!db.run("UPDATE crm_voucher_uses SET status = 'void', void_reason = ? WHERE id = ? AND status = 'used'", String(reason), Number(useId)).changes) fail(404, 'Không thấy lượt dùng hợp lệ');
    q.audit('voucher_void', 'crm_voucher_use', useId, { reason }); return { ok: true };
  }
  // Dịch vụ cho module khác (CRM là nguồn voucher duy nhất). Các hàm ném lỗi qua fail() (có status + message) khi voucher không hợp lệ.
  //   check(code, amount, patientId) -> { valid, code, promotion, discount_vnd, final_amount, label }
  //   redeem(q, { code, amount, patient_id, ref }) -> như check + use_id (và duplicate = true nếu ref đã dùng)
  //   void(q, useId, reason) -> { ok }   (hoàn/hủy hóa đơn trả lại lượt dùng)
  //   items (không bắt buộc): khoản của đơn để tính "Áp dụng cho"; auto(amount, patientId, items) -> khuyến mãi tự áp dụng tốt nhất hoặc null
  ctx.services.vouchers = {
    check: (code, amount, patientId, items) => checkOut(checkVoucher(code, amount, patientId ?? null, items ?? null)),
    redeem: (q, o = {}) => redeemCore(q, { code: o.code, amount: o.amount, patientId: o.patient_id ?? null, ref: o.ref ?? null, items: o.items ?? null }),
    void: (q, useId, reason) => voidUse(q, useId, reason),
    auto: (amount, patientId, items) => bestAuto(amount, patientId, items),
    // Tra mã vừa quét ở quầy (chưa biết đơn): voucher thuộc khách nào, chương trình nào, còn dùng được không. Không ghi gì.
    lookup: (code) => {
      const v = db.get('SELECT * FROM crm_vouchers WHERE code = ?', String(code || '').trim().toUpperCase()) || fail(404, 'Mã không đúng: không có voucher này trong hệ thống');
      const pr = db.get('SELECT * FROM crm_promotions WHERE id = ?', v.promotion_id);
      return { code: v.code, promotion: pr.name, source: v.source, auto: v.source === 'auto', patient_id: v.patient_id ?? null };
    },
  };
  // Khoản của một phiếu thu (để tính "Áp dụng cho" khi ghi nhận theo receipt_id)
  const receiptItems = (rid) => db.all(`SELECT i.kind, i.patient_amount AS amount, vs.service_id, s.category FROM fin_receipt_items i
    LEFT JOIN visit_services vs ON i.kind = 'service' AND vs.id = i.ref_id LEFT JOIN services s ON s.id = vs.service_id WHERE i.receipt_id = ?`, rid)
    .map((x) => ({ ...x, category: x.kind === 'drug' ? 'drug' : x.category }));
  // Có receipt_id: số tiền lấy từ phiếu thu (không tin client); discount_reason làm nhãn hiển thị trên hóa đơn.
  r.post('/api/crm/vouchers/redeem', ['cashier', 'manager'], (q) => {
    let amount = q.body.amount, patientId = q.body.patient_id ?? null, ref = q.body.ref ?? null, items = null;
    if (q.body.receipt_id != null) {
      if (!tableExists('fin_receipts')) fail(409, 'Chưa có dữ liệu thu tiền (fin_receipts)');
      const rc = db.get('SELECT * FROM fin_receipts WHERE id = ?', Number(q.body.receipt_id)) || fail(404, 'Không thấy phiếu thu');
      if (rc.status !== 'active') fail(409, 'Phiếu thu đã hủy');
      amount = rc.patient_gross; patientId = rc.patient_id; ref = 'RC' + rc.id;
      if (tableExists('fin_receipt_items')) items = receiptItems(rc.id);
    }
    return redeemCore(q, { code: q.body.code, amount, patientId, ref, items });
  });
  r.post('/api/crm/vouchers/uses/:id/void', MGR, (q) => voidUse(q, q.params.id, q.body.reason));   // hoàn hóa đơn: trả lại lượt dùng
  r.get('/api/crm/promotions/report', MGR, (q) => {
    const from = q.query.from || '0000-01-01', to = q.query.to || '9999-12-31';
    q.audit('read', 'crm_promotion_report', null);
    return db.all(`SELECT pr.id, pr.name, COUNT(x.id) AS uses, COALESCE(SUM(x.discount_vnd),0) AS discount_total, COALESCE(SUM(x.base_amount - x.discount_vnd),0) AS revenue
      FROM crm_promotions pr LEFT JOIN crm_vouchers v ON v.promotion_id = pr.id
      LEFT JOIN crm_voucher_uses x ON x.voucher_id = v.id AND x.status = 'used' AND substr(x.created_at,1,10) >= ? AND substr(x.created_at,1,10) <= ?
      GROUP BY pr.id ORDER BY pr.id DESC`, from, to);
  });
  // Mã ưu đãi sinh nhật: sinh một lần cho mỗi khách mỗi năm (mã tất định từ khóa nguồn nên chạy lại không tạo mã mới).
  function issueBirthdayVoucher(c, p, year) {
    if (!c.promotion_id) return null;
    const key = `bday:${c.promotion_id}:${p.id}:${year}`;
    const code = 'SN' + crypto.createHash('sha256').update(key).digest('hex').slice(0, 8).toUpperCase();
    const exp = localDate(addDays(new Date(), c.voucher_days > 0 ? c.voucher_days : VOUCHER_DEFAULT_DAYS));
    db.run("INSERT OR IGNORE INTO crm_vouchers(code, promotion_id, patient_id, expires_at, max_uses, source, source_key) VALUES (?,?,?,?,1,'birthday',?)", code, c.promotion_id, p.id, exp, key);
    return db.get('SELECT code, expires_at FROM crm_vouchers WHERE source_key = ?', key);
  }

  // ================= Điểm hết hạn (QL-07) =================
  const expireMonths = (q) => Number(q?.legal?.loyalty?.points_expire_months) || POINT_EXPIRE_MONTHS;
  const cutoffAt = (months, plusDays = 0) => { const d = new Date(); d.setMonth(d.getMonth() - months); d.setDate(d.getDate() + plusDays); return d.toISOString().replace('T', ' ').slice(0, 19); };
  // FIFO: các khoản trừ (đổi, thu hồi, hết hạn) trừ vào điểm cũ nhất trước; phần điểm cũ còn lại sau khi trừ là điểm hết hạn.
  function expirable(pid, cutoff) {
    const row = db.get(`SELECT COALESCE(SUM(CASE WHEN delta > 0 AND created_at < ? THEN delta ELSE 0 END),0) AS old_pos, COALESCE(SUM(CASE WHEN delta < 0 THEN -delta ELSE 0 END),0) AS neg
      FROM crm_points_ledger WHERE patient_id = ?`, cutoff, pid);
    return Math.max(0, Math.min(row.old_pos - row.neg, balance(pid)));
  }
  const patientsWithPoints = () => db.all('SELECT DISTINCT patient_id FROM crm_points_ledger').map(x => x.patient_id);
  r.get('/api/crm/points/expiring', STAFF, (q) => {
    const days = Number.isInteger(Number(q.query.days)) && Number(q.query.days) > 0 ? Number(q.query.days) : POINT_NOTICE_DAYS;
    const c0 = cutoffAt(expireMonths(q)), c1 = cutoffAt(expireMonths(q), days);
    return patientsWithPoints().filter(pid => q.scope.has(db.get('SELECT branch_id FROM patients WHERE id = ?', pid)?.branch_id, 'patients')).map(pid => ({ pid, now: expirable(pid, c0), soon: expirable(pid, c1) })).filter(x => x.soon > x.now).map(x => {
      const p = db.get('SELECT id, code, full_name FROM patients WHERE id = ?', x.pid);
      return { patient_id: x.pid, code: p?.code, full_name: p?.full_name, points_expiring: x.soon - x.now, balance: balance(x.pid) };
    });
  });
  r.post('/api/crm/points/expire', MGR, (q) => {
    const cutoff = cutoffAt(expireMonths(q)), ref = 'EXP' + localDate();
    let patients = 0, points = 0;
    db.tx(() => {
      for (const pid of patientsWithPoints()) {
        if (db.get("SELECT 1 FROM crm_points_ledger WHERE patient_id = ? AND kind = 'expire' AND ref = ?", pid, ref)) continue;
        const n = expirable(pid, cutoff);
        if (n > 0) { db.run("INSERT INTO crm_points_ledger(patient_id, delta, kind, ref, reason, created_by) VALUES (?,?,'expire',?,?,?)", pid, -n, ref, `Điểm hết hạn sau ${expireMonths(q)} tháng`, q.user.id); patients++; points += n; }
      }
    });
    q.audit('points_expire', 'crm_member', null, { patients, points }); return { patients, points, ref };
  });
  // Nhắc điểm sắp hết hạn (trước 30 ngày) coi là khuyến mãi: chỉ gửi người đã đồng ý nhận tiếp thị, chưa từ chối, không nằm trong DNC;
  // đi theo đường quảng cáo (nhãn QC, khung 7:00-22:00, tối đa 3 tin/ngày, cổng kind 'ads').
  r.post('/api/crm/points/expiry-notice', MGR, (q) => {
    const c0 = cutoffAt(expireMonths(q)), c1 = cutoffAt(expireMonths(q), POINT_NOTICE_DAYS), month = localDate().slice(0, 7);
    const when = nextWindow(new Date(), windowOf(q));
    let queued = 0, skipped = 0, no_consent = 0;
    for (const pid of patientsWithPoints()) {
      const n = expirable(pid, c1) - expirable(pid, c0);
      if (n <= 0) continue;
      const p = db.get('SELECT * FROM patients WHERE id = ?', pid);
      if (!p?.phone || p.deleted_at) { skipped++; continue; }
      if (p.marketing_consent !== 1 || optedOut(pid, 'sms') || isDnc(p)) { no_consent++; continue; }
      const body = `${adPrefix(q)} ${p.full_name} có ${n} điểm thành viên sẽ hết hạn trong ${POINT_NOTICE_DAYS} ngày tới. Vui lòng sử dụng trước hạn.${smsGw() ? '' : OPTOUT_HINT}`;
      const res = db.run(`INSERT OR IGNORE INTO crm_outbox(patient_id, channel, category, to_addr, body, ref_type, scheduled_at, dedupe_key) VALUES (?,?,?,?,?,?,?,?)`,
        pid, 'sms', 'marketing', p.phone, body, 'points_expiry', localIso(when), `pexp:${pid}:${month}`);
      if (res.changes) queued++; else skipped++;
    }
    q.audit('points_expiry_notice', 'crm_member', null, { queued, no_consent }); return { queued, skipped, no_consent };
  });
  // ================= Đồng ý tiếp thị (QL-11) =================
  r.post('/api/crm/consent', STAFF, (q) => {
    const p = getPatient(q.body.patient_id, q), action = q.body.action;
    if (!['grant', 'withdraw'].includes(action)) fail(400, 'action phải là grant hoặc withdraw');
    if (action === 'withdraw') { H.optOut(q, p.id, q.body.channel || 'all', 'staff', q.body.note); return { ok: true, marketing_consent: 0 }; }
    // Ghi nhận đồng ý phải có nguồn (danh sách cố định) và bằng chứng (vd. số phiếu giấy); lưu kèm thời điểm và người ghi (cột at, created_by).
    const source = String(q.body.source ?? '').trim(), evidence = String(q.body.evidence ?? '').trim();
    if (!SOURCES.includes(source)) fail(400, `Cần chọn nguồn đồng ý: ${SOURCES.join(', ')}`, { field: 'source' });
    if (!evidence) fail(400, 'Cần ghi bằng chứng đồng ý (ví dụ số phiếu)', { field: 'evidence' });
    if (evidence.length > 200) fail(400, 'Bằng chứng tối đa 200 ký tự', { field: 'evidence' });
    db.tx(() => {
      db.run('UPDATE patients SET marketing_consent = 1, updated_at = CURRENT_TIMESTAMP WHERE id = ?', p.id);
      db.run("INSERT INTO crm_consent_log(patient_id, action, channel, source, evidence, note, created_by) VALUES (?, 'grant', 'all', ?, ?, ?, ?)", p.id, source, evidence, q.body.note ? String(q.body.note).slice(0, 300) : null, q.user.id);
    });
    q.audit('consent_grant', 'patient', p.id, { source, evidence }); return { ok: true, marketing_consent: 1 };
  });
  r.get('/api/crm/consent/:patientId/history', CAMPAIGN_ROLES, (q) => {
    const p = getPatient(q.params.patientId, q);
    q.audit('read', 'patient', p.id, { module: 'crm', view: 'consent' });
    return db.all('SELECT id, action, channel, source, evidence, note, created_by, at FROM crm_consent_log WHERE patient_id = ? ORDER BY id DESC', p.id);
  });
  r.get('/api/crm/consent/report', CAMPAIGN_ROLES, (q) => {
    const st = q.query.status, sc = q.scope.sql('p.branch_id', 'patients');
    const rows = db.all(`SELECT p.id, p.code, p.full_name, p.marketing_consent, p.consent_at,
        (SELECT action FROM crm_consent_log l WHERE l.patient_id = p.id ORDER BY l.id DESC LIMIT 1) AS last_action,
        (SELECT at FROM crm_consent_log l WHERE l.patient_id = p.id ORDER BY l.id DESC LIMIT 1) AS last_at,
        (SELECT COUNT(*) FROM crm_optout o WHERE o.patient_id = p.id) AS optouts,
        EXISTS(SELECT 1 FROM crm_dnc d WHERE d.patient_id = p.id AND d.removed_at IS NULL) AS in_dnc
      FROM patients p WHERE p.deleted_at IS NULL AND p.merged_into IS NULL AND ${sc.sql} ORDER BY p.id DESC LIMIT 2000`, ...sc.params)
      .filter(x => st === 'granted' ? x.marketing_consent === 1 : st === 'none' ? x.marketing_consent !== 1 : true);
    return { summary: { total: rows.length, granted: rows.filter(x => x.marketing_consent === 1).length, in_dnc: rows.filter(x => x.in_dnc).length }, rows };
  });


  // ================= Khảo sát mức độ hài lòng (QL-08) =================
  // Bộ câu hỏi tùy chỉnh (đúng 1 câu NPS 0-10; câu CSAT 1-5 theo chủ đề doctor|reception|wait|facility|other; câu ý kiến tự do). Gửi tự động sau lượt khám; khách trả lời bằng liên kết một lần.
  const DEFAULT_FORM = { title: 'Khảo sát sau khám', questions: [
    { id: 'nps', type: 'nps', text: 'Bạn có sẵn lòng giới thiệu phòng khám cho người thân, bạn bè? (0-10)' },
    { id: 'doctor', type: 'csat', topic: 'doctor', text: 'Bác sĩ' }, { id: 'reception', type: 'csat', topic: 'reception', text: 'Lễ tân' },
    { id: 'wait', type: 'csat', topic: 'wait', text: 'Thời gian chờ' }, { id: 'facility', type: 'csat', topic: 'facility', text: 'Cơ sở vật chất' },
    { id: 'comment', type: 'text', text: 'Ý kiến khác' }] };
  const activeForm = () => { const f = db.get('SELECT * FROM crm_survey_forms WHERE active = 1 ORDER BY id DESC LIMIT 1'); return f ? { id: f.id, title: f.title, questions: JSON.parse(f.questions) } : { id: null, ...DEFAULT_FORM }; };
  const SURVEY_DELAY_MIN = 15, SURVEY_SLA_HOURS = 2, SURVEY_TOKEN_DAYS = 14;   // phiếu hết hạn sau 14 ngày
  r.get('/api/crm/survey-forms', CAMPAIGN_ROLES, () => ({ active: activeForm(), default: DEFAULT_FORM, history: db.all('SELECT id, title, active, created_at FROM crm_survey_forms ORDER BY id DESC LIMIT 20') }));
  r.put('/api/crm/survey-forms', MGR, (q) => {
    const b = q.body, qs = b.questions;
    if (!String(b.title || '').trim()) fail(400, 'Thiếu tiêu đề bộ câu hỏi', { field: 'title' });
    if (!Array.isArray(qs) || qs.length < 1 || qs.length > 20) fail(400, 'Cần 1-20 câu hỏi', { field: 'questions' });
    const ids = new Set();
    const clean = qs.map((x) => {
      const id = String(x?.id || '').trim();
      if (!/^[a-z0-9_]{1,20}$/.test(id) || ids.has(id)) fail(400, `Mã câu hỏi không hợp lệ hoặc trùng: ${id}`, { field: 'questions' });
      ids.add(id);
      if (!['nps', 'csat', 'text'].includes(x.type)) fail(400, `Loại câu hỏi không hợp lệ: ${x.type}`, { field: 'questions' });
      if (!String(x.text || '').trim() || String(x.text).length > 300) fail(400, 'Nội dung câu hỏi 1-300 ký tự', { field: 'questions' });
      return { id, type: x.type, text: String(x.text).trim(), ...(x.type === 'csat' ? { topic: ['doctor', 'reception', 'wait', 'facility', 'other'].includes(x.topic) ? x.topic : 'other' } : {}) };
    });
    if (clean.filter(x => x.type === 'nps').length !== 1) fail(400, 'Bộ câu hỏi cần đúng 1 câu NPS (0-10)', { field: 'questions' });
    const id = db.tx(() => { db.run('UPDATE crm_survey_forms SET active = 0'); return db.run('INSERT INTO crm_survey_forms(title, questions, created_by) VALUES (?,?,?)', String(b.title).trim(), JSON.stringify(clean), q.user.id).id; });
    q.audit('save', 'crm_survey_form', id, { questions: clean.length }); return { id };
  });
  // Lưu một khảo sát. Điểm NPS ≤ 6: tạo nhiệm vụ gọi lại cho quản lý (cảnh báo điểm thấp). Mỗi lượt khám chỉ một khảo sát (chỉ mục duy nhất).
  function saveSurvey({ visit, answers, userId, form: formIn }) {
    const form = formIn ?? activeForm(), nps = answers.nps;
    if (!Number.isInteger(nps) || nps < 0 || nps > 10) fail(400, 'Điểm NPS phải là số nguyên 0-10', { field: 'nps' });
    const csat = {}, extra = {};
    for (const x of form.questions) {
      const v = answers[x.id];
      if (x.type === 'csat' && v != null) { if (!Number.isInteger(v) || v < 1 || v > 5) fail(400, `Điểm ${x.text} phải là số nguyên 1-5`, { field: x.id }); csat[x.topic === 'other' ? x.id : x.topic] = v; }
      if (x.type === 'text' && v != null && x.id !== 'comment') extra[x.id] = String(v).slice(0, 1000);
    }
    if (db.get("SELECT 1 FROM crm_feedback WHERE kind = 'survey' AND visit_id = ?", visit.id)) fail(409, 'Lượt khám này đã có khảo sát');
    return db.tx(() => {
      const { id } = db.run("INSERT INTO crm_feedback(kind, patient_id, visit_id, nps, csat, comment, answers, created_by) VALUES ('survey',?,?,?,?,?,?,?)",
        visit.patient_id, visit.id, nps, JSON.stringify(csat), answers.comment ? db.crypto.encField(String(answers.comment).slice(0, 2000)) : null, db.crypto.encField(JSON.stringify(extra)), userId ?? null);   // câu trả lời tự do có thể chứa chuyện sức khỏe: mã hóa khi lưu (db.get / db.all tự giải mã)
      let alert = false;
      if (nps <= 6) { alert = true; db.run("INSERT INTO crm_tasks(patient_id, title, due_at, source, ref_id) VALUES (?,?,?, 'survey_low', ?)", visit.patient_id, `Gọi lại khách điểm hài lòng thấp (NPS ${nps})`, localIso(addDays(new Date(), 1)), id); }
      return { id, alert };
    });
  }
  const hashTok = (t) => crypto.createHash('sha256').update(t).digest('hex');
  // Xếp một tin khảo sát vào hàng đợi kèm liên kết một lần. Trả về { ok, reason } để báo cáo; không gửi nếu khách có khiếu nại đang xử lý (trừ khi quản lý cho phép).
  // Kênh 'auto' (mặc định): theo kênh thông báo của phòng khám (reception.patient_channel): app_then_sms -> app trước, chưa có app thì SMS mẫu survey_invite
  // (chuyển lúc gửi, xem surveyFallback); app_only -> app; sms_only -> SMS.
  const PATIENT_CHANNELS = ['app_then_sms', 'app_only', 'sms_only'];
  const patientChannel = () => { const v = setting('reception.patient_channel'); return PATIENT_CHANNELS.includes(v) ? v : 'app_then_sms'; };
  const surveyFallback = (m) => (m.channel === 'app' && m.tpl === 'survey_invite' && /^survey:/.test(m.dedupe_key || '') && patientChannel() === 'app_then_sms' ? 'sms' : null);
  const originOf = () => [setting('reception.public_url'), process.env.PUBLIC_URL].map(x => String(x || '').trim().replace(/\/+$/, '')).find(x => /^https?:\/\/[A-Za-z0-9.-]+(:\d{1,5})?$/.test(x)) ?? '';
  function queueSurvey(v, p, channel, { allowOpenComplaint = false } = {}) {
    if (!allowOpenComplaint && db.get("SELECT 1 FROM crm_feedback WHERE kind = 'complaint' AND patient_id = ? AND status IN ('new','processing')", p.id)) return { ok: false, reason: 'complaint_open' };
    const pc = patientChannel();
    if (channel === 'auto') channel = pc === 'sms_only' ? 'sms' : 'app';
    const addr = (channel === 'app' ? 'app:' + p.id : channel === 'email' ? p.email : p.phone) || null;   // app: không cần SĐT (cùng addrOf của crm.js)
    if (!addr) return { ok: false, reason: 'no_contact' };
    if (db.get('SELECT 1 FROM crm_outbox WHERE dedupe_key = ?', `survey:${v.id}`)) return { ok: false, reason: 'duplicate' };
    // Mã phiếu: 24 byte ngẫu nhiên (192 bit) dạng base64url (32 ký tự); chỉ lưu băm SHA-256.
    const token = crypto.randomBytes(24).toString('base64url'), form = activeForm();
    // Liên kết khảo sát: địa chỉ công khai (cài đặt reception.public_url hoặc PUBLIC_URL) + /khao-sat/<MÃ phòng khám>/<mã phiếu>. Qua cổng SMS thì phải là liên kết http(s) hợp lệ
    // (mẫu survey_invite, không tên người, không nói đã khám); không dựng được thì không gửi SMS, các kênh khác vẫn gửi.
    const origin = originOf();
    const code = ctx.tenant?.code ?? ctx.platform?.code;
    const link = `${origin}/khao-sat/${code ? code + '/' : ''}${token}`;
    const viaGate = channel === 'sms' && !!smsGw();
    // Hàng app của kênh app_then_sms mang sẵn mẫu SMS (tpl, tpl_vars) để chuyển sang SMS khi người bệnh chưa dùng app; cần liên kết tuyệt đối.
    const appFb = channel === 'app' && pc === 'app_then_sms' && !!origin && link.length <= 120;
    // Kênh app dùng liên kết tương đối (mở cùng gốc với app); SMS qua cổng thì phải có địa chỉ công khai (liên kết tương đối vô dụng trong tin SMS).
    // shortcut: SMS không qua cổng (mô phỏng, không có nền tảng) vẫn nhận liên kết tương đối như cũ; siết khi có nhà cung cấp SMS thật không qua cổng.
    if (viaGate && (!origin || link.length > 120)) return { ok: false, reason: 'no_link' };
    db.run('INSERT INTO crm_survey_tokens(token_hash, visit_id, patient_id, form_id, expires_at) VALUES (?,?,?,?,?)', hashTok(token), v.id, p.id, form.id, new Date(Date.now() + SURVEY_TOKEN_DAYS * 86400e3).toISOString());
    // Nội dung trung tính: không tên người bệnh, không nói đã khám hay khám gì (thông báo hiện trên màn hình khóa / SMS).
    const body = channel === 'sms' ? `${clinicName()} mời bạn đánh giá chất lượng dịch vụ tại: ${link}` : `${clinicName()} mời bạn đánh giá mức hài lòng (0-10): ${link}`;
    db.run(`INSERT INTO crm_outbox(patient_id, channel, category, to_addr, body, ref_type, ref_id, scheduled_at, dedupe_key, tpl, tpl_vars) VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
      p.id, channel, 'care', addr, body, 'visit', v.id, localIso(), `survey:${v.id}`, viaGate || appFb ? 'survey_invite' : null, viaGate || appFb ? JSON.stringify({ link }) : null);
    return { ok: true, token };
  }
  // Quét lượt khám đã kết thúc và chưa có khảo sát: gửi sau SURVEY_DELAY_MIN phút (gọi bằng lịch hoặc bằng tay). Đánh dấu within_sla nếu gửi trong 2 giờ sau khi kết thúc.
  r.post('/api/crm/surveys/auto', CAMPAIGN_ROLES, (q) => {
    const now = new Date(), delay = Number.isInteger(q.body.delay_minutes) && q.body.delay_minutes >= 0 ? q.body.delay_minutes : SURVEY_DELAY_MIN;
    const channel = q.body.channel === 'auto' || CHANNELS.includes(q.body.channel) ? q.body.channel : 'auto';
    const sc = q.scope.sql('v.branch_id', 'patients');
    const rows = db.all(`SELECT v.* FROM visits v WHERE v.status = 'done' AND COALESCE(v.finished_at, v.registered_at) <= ? AND COALESCE(v.finished_at, v.registered_at) >= ? AND ${sc.sql}
      AND NOT EXISTS (SELECT 1 FROM crm_feedback f WHERE f.kind = 'survey' AND f.visit_id = v.id) ORDER BY v.id LIMIT 500`,
      localIso(new Date(now.getTime() - delay * 60e3)), localIso(addDays(now, -2)), ...sc.params);
    const out = { queued: 0, skipped: { complaint_open: 0, no_contact: 0, duplicate: 0, no_link: 0 }, within_sla: 0, late: 0 };
    for (const v of rows) {
      const p = db.get('SELECT * FROM patients WHERE id = ? AND deleted_at IS NULL', v.patient_id);
      if (!p) continue;
      const res = queueSurvey(v, p, channel);
      if (!res.ok) { out.skipped[res.reason]++; continue; }
      out.queued++;
      const fin = Date.parse(String(v.finished_at || v.registered_at).replace(' ', 'T'));
      if (Number.isNaN(fin) || now.getTime() - fin <= SURVEY_SLA_HOURS * 3600e3) out.within_sla++; else out.late++;
    }
    q.audit('surveys_auto', 'crm_survey', null, out); return out;
  });
  // Khách trả lời bằng liên kết (công khai, một lần, hết hạn sau 14 ngày). Trang điền: web/src/site/survey (/khao-sat/<MÃ>/<mã phiếu>); API công khai
  // /api/public/survey/:token?clinic=<MÃ> (đường cũ /api/crm/survey/:token giữ nguyên, cùng xử lý). Lời đáp không có tên / SĐT người bệnh.
  // q.ip đã xử lý TRUST_PROXY ở core/app.js; IPv6 gộp /64 (rà soát Đợt 9, A-3, A-11)
  const ipOf = (q) => ipBucket(q.ip) || String(q.ip || '?');
  const hits = new Map();   // giới hạn tần suất theo IP (trong bộ nhớ, cửa sổ 10 phút)
  const rlScope = runtime.scope;
  const hit = (key, max, peek = false) => {
    if (runtime.shared) {   // nhiều tiến trình: đếm chung (core/shared.js)
      const ns = `rate|${rlScope}|crm-public|600000`;
      if (runtime.shared.count(ns, key, 600e3) >= max) return false;
      if (!peek) runtime.shared.note(ns, key, 600e3);
      return true;
    }
    const t = Date.now(), arr = (hits.get(key) || []).filter((x) => t - x < 600e3);
    if (arr.length >= max) { hits.set(key, arr); return false; }
    if (!peek) arr.push(t);
    hits.set(key, arr); return true;
  };
  setInterval(() => { const t = Date.now(); for (const [k, a] of hits) { const f = a.filter((x) => t - x < 600e3); if (f.length) hits.set(k, f); else hits.delete(k); } }, 5 * 60e3).unref?.();
  const TOKEN_RE = /^[A-Za-z0-9_-]{16,128}$/;
  // Tra mã phiếu. Sai / hết hạn -> 404 (cùng một lời, không phân biệt); đã dùng -> 409. Đoán mã bị chặn sau 20 lần sai / 10 phút / IP.
  const tokenRow = (t, q) => {
    const ip = q ? ipOf(q) : 'internal';
    if (!hit('svbad:' + ip, 20, true)) fail(429, 'Bạn thao tác quá nhanh, vui lòng thử lại sau');
    const row = TOKEN_RE.test(String(t || '')) && db.get('SELECT * FROM crm_survey_tokens WHERE token_hash = ?', hashTok(String(t)));
    if (!row || row.expires_at < new Date().toISOString()) { hit('svbad:' + ip, 20); fail(404, 'Liên kết khảo sát không hợp lệ hoặc đã hết hạn'); }
    if (row.used_at) fail(409, 'Liên kết này đã được dùng');
    return row;
  };
  const formOf = (row) => { const f = row.form_id ? db.get('SELECT * FROM crm_survey_forms WHERE id = ?', row.form_id) : null; return f ? { id: f.id, title: f.title, questions: JSON.parse(f.questions) } : { id: null, ...DEFAULT_FORM }; };
  const surveyGet = (q) => {
    if (!hit('svget:' + ipOf(q), 120)) fail(429, 'Bạn thao tác quá nhanh, vui lòng thử lại sau');
    const f = formOf(tokenRow(q.params.token, q));
    return { title: f.title, questions: f.questions.map(({ id, type, text }) => ({ id, type, text })) };   // chỉ câu hỏi: không có người bệnh, lượt khám, chủ đề CSAT
  };
  const surveyPost = (q) => {
    if (!hit('svpost:' + ipOf(q), 30)) fail(429, 'Bạn thao tác quá nhanh, vui lòng thử lại sau');
    const row = tokenRow(q.params.token, q), visit = db.get('SELECT * FROM visits WHERE id = ?', row.visit_id) || fail(404, 'Liên kết khảo sát không hợp lệ hoặc đã hết hạn');
    const a = q.body?.answers;
    if (!a || typeof a !== 'object' || Array.isArray(a)) fail(400, 'Thiếu câu trả lời', { field: 'answers' });
    // Dùng một lần, an toàn khi gửi đồng thời: chiếm mã bằng một lệnh UPDATE có điều kiện; lỗi nhập (400) thì giao dịch hoàn tác, mã còn dùng được.
    const res = db.tx(() => {
      if (!db.run('UPDATE crm_survey_tokens SET used_at = ? WHERE token_hash = ? AND used_at IS NULL AND expires_at >= ?', new Date().toISOString(), row.token_hash, new Date().toISOString()).changes) fail(409, 'Liên kết này đã được dùng');
      return saveSurvey({ visit, answers: a, userId: null, form: formOf(row) });
    });
    return { ok: true };   // không trả mã phiếu khảo sát / người bệnh
  };
  r.get('/api/public/survey/:token', r.PUBLIC, surveyGet);
  r.post('/api/public/survey/:token', r.PUBLIC, surveyPost);
  r.get('/api/crm/survey/:token', r.PUBLIC, (q) => ({ ...surveyGet(q) }));
  r.post('/api/crm/survey/:token', r.PUBLIC, (q) => ({ ...surveyPost(q) }));
  // Cho core/site-html.js (trang /khao-sat/<MÃ>/<mã phiếu>): { title } khi phiếu còn dùng được, null khi sai mã / hết hạn / đã dùng (trang 404).
  ctx.services.survey = {
    publicMeta({ token } = {}) {
      if (!TOKEN_RE.test(String(token || ''))) return null;
      const row = db.get('SELECT * FROM crm_survey_tokens WHERE token_hash = ?', hashTok(String(token)));
      if (!row || row.used_at || row.expires_at < new Date().toISOString()) return null;
      return { title: formOf(row).title };
    },
  };
  // Báo cáo NPS/CSAT theo chi nhánh, bác sĩ, kỳ (tháng) trong phạm vi khu vực của người xem.
  r.get('/api/crm/surveys/report', CAMPAIGN_ROLES, (q) => {
    const from = q.query.from || '0000-01-01', to = q.query.to || '9999-12-31', sc = q.scope.sql('v.branch_id', 'patients');
    q.audit('read', 'crm_survey_report', null);
    const rows = db.all(`SELECT f.nps, f.csat, f.created_at, v.branch_id, v.doctor_id, b.name AS branch, u.full_name AS doctor
      FROM crm_feedback f JOIN visits v ON v.id = f.visit_id LEFT JOIN branches b ON b.id = v.branch_id LEFT JOIN users u ON u.id = v.doctor_id
      WHERE f.kind = 'survey' AND substr(f.created_at,1,10) >= ? AND substr(f.created_at,1,10) <= ? AND ${sc.sql}`, from, to, ...sc.params);
    const nps = (a) => { const n = a.length; if (!n) return { n: 0, nps: null, csat: {} }; const csat = {}, cnt = {};
      for (const x of a) for (const [k, v] of Object.entries(JSON.parse(x.csat || '{}'))) { csat[k] = (csat[k] || 0) + v; cnt[k] = (cnt[k] || 0) + 1; }
      for (const k of Object.keys(csat)) csat[k] = Math.round(csat[k] / cnt[k] * 10) / 10;
      return { n, nps: Math.round((a.filter(x => x.nps >= 9).length - a.filter(x => x.nps <= 6).length) * 100 / n), csat }; };
    const group = (key, label) => Object.entries(rows.reduce((m, x) => { (m[x[key] ?? '-'] ||= []).push(x); return m; }, {})).map(([k, a]) => ({ key: k, name: a[0][label] ?? k, ...nps(a) }));
    const sent = db.get(`SELECT COUNT(*) AS n FROM crm_outbox o JOIN patients p ON p.id = o.patient_id WHERE o.dedupe_key LIKE 'survey:%' AND substr(o.scheduled_at,1,10) >= ? AND substr(o.scheduled_at,1,10) <= ? AND ${q.scope.sql('p.branch_id', 'patients').sql}`, from, to, ...q.scope.sql('p.branch_id', 'patients').params).n;
    return { from, to, overall: nps(rows), by_branch: group('branch_id', 'branch'), by_doctor: group('doctor_id', 'doctor'),
      by_month: Object.entries(rows.reduce((m, x) => { (m[String(x.created_at).slice(0, 7)] ||= []).push(x); return m; }, {})).sort().map(([k, a]) => ({ key: k, name: k, ...nps(a) })),
      invitations_sent: sent, response_rate: sent ? Math.round(rows.length * 100 / sent) : null,
      formula: 'NPS = %điểm 9-10 − %điểm 0-6; CSAT = điểm trung bình 1-5 theo chủ đề' };
  });
  // ================= Trạng thái gửi và chi phí (QL-03, QL-10) =================
  r.post('/api/crm/outbox/:id/delivery', MGR, (q) => {   // callback nhà cung cấp SMS/Zalo (cần đăng ký thật): delivered | read | failed
    if (!['delivered', 'read', 'failed'].includes(q.body.status)) fail(400, 'status phải là delivered, read hoặc failed');
    if (!db.run('UPDATE crm_outbox SET delivery_status = ?, delivery_at = ? WHERE id = ? AND status = \'sent\'', q.body.status, localIso(), Number(q.params.id)).changes) fail(404, 'Không thấy tin đã gửi');
    q.audit('delivery', 'crm_outbox', q.params.id, { status: q.body.status }); return { ok: true };
  });
  const campaignSummary = (id) => {
    const rows = db.all('SELECT status, delivery_status, COUNT(*) AS n, COALESCE(SUM(cost_vnd),0) AS cost FROM crm_outbox WHERE campaign_id = ? GROUP BY status, delivery_status', id);
    const sum = (f) => rows.filter(f).reduce((s, x) => s + x.n, 0);
    const sent = sum(x => x.status === 'sent'), failed = sum(x => x.status === 'failed' || x.delivery_status === 'failed');
    return { total: sum(() => true), sent, failed, cancelled: sum(x => x.status === 'cancelled'), queued: sum(x => x.status === 'queued'), delivered: sum(x => ['delivered', 'read'].includes(x.delivery_status)), read: sum(x => x.delivery_status === 'read'),
      success: sent - sum(x => x.status === 'sent' && x.delivery_status === 'failed'), cost_vnd: rows.reduce((s, x) => s + x.cost, 0) };
  };

  // ================= Zalo OA / ZNS (QL-28) — adapter mock, cần đăng ký Zalo OA/ZNS và OAuth thật =================
  function zaloToken() {
    let t = db.get('SELECT * FROM crm_zalo_token WHERE id = 1');
    if (!t) { zaloRefresh('khởi tạo (mock)'); t = db.get('SELECT * FROM crm_zalo_token WHERE id = 1'); }
    return t;
  }
  function zaloRefresh(why) {
    const prev = db.get('SELECT * FROM crm_zalo_token WHERE id = 1');
    if (prev && prev.refresh_expires_at && prev.refresh_expires_at < nowIso()) {
      db.run("UPDATE crm_zalo_token SET status = 'expired', last_error = 'refresh token hết hạn, cần cấp quyền lại cho Zalo OA' WHERE id = 1");
      return false;
    }
    const exp = new Date(Date.now() + ZALO_TOKEN_HOURS * 3600e3).toISOString(), rexp = prev?.refresh_expires_at && prev.status !== 'expired' ? prev.refresh_expires_at : new Date(Date.now() + ZALO_REFRESH_DAYS * 86400e3).toISOString();
    db.run(`INSERT INTO crm_zalo_token(id, status, access_hint, expires_at, refresh_expires_at, refreshed_at, last_error) VALUES (1,'ok',?,?,?,?,NULL)
      ON CONFLICT(id) DO UPDATE SET status='ok', access_hint=excluded.access_hint, expires_at=excluded.expires_at, refresh_expires_at=excluded.refresh_expires_at, refreshed_at=excluded.refreshed_at, last_error=NULL`,
      crypto.randomBytes(3).toString('hex'), exp, rexp, nowIso());
    return true;
  }
  // Tự làm mới khi sắp hết hạn (< 1 giờ); lỗi thì trả cảnh báo để chặn gửi.
  function zaloEnsure() {
    const t = zaloToken();
    if (t.status === 'expired') return { ok: false, error: t.last_error };
    if (t.expires_at < new Date(Date.now() + 3600e3).toISOString() && !zaloRefresh('tự làm mới')) return { ok: false, error: 'Token Zalo hết hạn và không làm mới được' };
    return { ok: true };
  }
  const zaloStatus = () => {
    const t = zaloToken(), left = Math.round((Date.parse(t.expires_at) - Date.now()) / 3600e3 * 10) / 10;
    return { mode: 'mock', connected: t.status === 'ok', status: t.status, expires_at: t.expires_at, hours_left: left, refresh_expires_at: t.refresh_expires_at, last_error: t.last_error,
      warning: t.status !== 'ok' ? 'Token Zalo OA hết hạn, cần cấp quyền lại' : left < 3 ? 'Token Zalo OA sắp hết hạn' : null,
      note: 'Cần đăng ký Zalo OA/ZNS và OAuth với Zalo; hiện là mô phỏng, không gọi mạng.' };
  };
  r.get('/api/crm/zalo/status', CAMPAIGN_ROLES, () => zaloStatus());
  r.post('/api/crm/zalo/token/refresh', MGR, (q) => {
    const ok = zaloRefresh('thủ công'); q.audit('zalo_token_refresh', 'crm_zalo', 1, { ok });
    if (!ok) fail(409, 'Refresh token đã hết hạn, cần cấp quyền lại cho Zalo OA');
    return zaloStatus();
  });
  r.post('/api/crm/zalo/token/expire', MGR, (q) => {   // mô phỏng thu hồi/hết hạn để kiểm thử cảnh báo (mock)
    zaloToken(); db.run("UPDATE crm_zalo_token SET status = 'expired', last_error = 'Token bị thu hồi (mô phỏng)' WHERE id = 1"); q.audit('zalo_token_expire', 'crm_zalo', 1); return zaloStatus();
  });
  // Gửi ZNS giao dịch (thông báo lịch hẹn, kết quả...): tin chăm sóc, không phải quảng cáo.
  r.post('/api/crm/zalo/zns/send', CAMPAIGN_ROLES, (q) => {
    const p = getPatient(q.body.patient_id, q), tpl = String(q.body.template_id || '').trim();
    if (!/^[A-Za-z0-9_-]{1,40}$/.test(tpl)) fail(400, 'template_id không hợp lệ');
    if (!p.phone) fail(400, 'Khách không có số điện thoại');
    const tok = zaloEnsure();
    if (!tok.ok) fail(409, tok.error);
    const params = q.body.params && typeof q.body.params === 'object' ? q.body.params : {};
    const body = `[ZNS ${tpl}] ` + Object.entries(params).map(([k, v]) => `${k}=${String(v).slice(0, 60)}`).join('; ');
    const key = q.body.idempotency_key ? `zns:${q.body.idempotency_key}` : `zns:${crypto.randomUUID()}`;
    const pid = 'zns-' + crypto.randomBytes(5).toString('hex');
    const res = db.run(`INSERT OR IGNORE INTO crm_outbox(patient_id, channel, category, to_addr, body, ref_type, status, scheduled_at, sent_at, provider_id, cost_vnd, dedupe_key)
      VALUES (?,?,?,?,?,?, 'sent', ?, ?, ?, ?, ?)`, p.id, 'zalo', 'care', p.phone, body, 'zns', localIso(), localIso(), pid, COST_PER_MSG.zalo, key);
    if (!res.changes) fail(409, 'Yêu cầu ZNS trùng (idempotency_key đã dùng)');
    q.audit('zns_send', 'patient', p.id, { template: tpl, outbox_id: res.id }); return { id: res.id, provider_id: pid, status: 'sent', mode: 'mock' };
  });
  // Callback Zalo (webhook): PUBLIC nhưng bắt buộc chữ ký HMAC-SHA256 trên "timestamp.event_name.msg_id.sender" bằng ZALO_WEBHOOK_SECRET; chống phát lại 5 phút.
  const sigOf = (b, secret) => crypto.createHmac('sha256', secret).update([b.timestamp, b.event_name, b.msg_id || '', b.sender || ''].join('.')).digest('hex');
  r.post('/api/crm/zalo/callback', r.PUBLIC, (q) => {
    const secret = process.env.ZALO_WEBHOOK_SECRET;
    if (!secret) fail(503, 'Webhook Zalo chưa được cấu hình (thiếu ZALO_WEBHOOK_SECRET)');
    const b = q.body || {}, sig = Buffer.from(String(b.signature || '').toLowerCase()), want = Buffer.from(sigOf(b, secret));
    if (sig.length !== want.length || !crypto.timingSafeEqual(sig, want)) { q.audit('zalo_callback_rejected', 'crm_zalo', null, { ip: q.ip }); fail(401, 'Chữ ký không hợp lệ'); }
    if (!Number.isFinite(Number(b.timestamp)) || Math.abs(Date.now() - Number(b.timestamp)) > WINDOW_MS) fail(400, 'Dấu thời gian lệch quá 5 phút');
    if (b.event_name === 'zns_status') {   // trạng thái ZNS: delivered | read | failed
      if (!['delivered', 'read', 'failed'].includes(b.status)) fail(400, 'status không hợp lệ');
      const n = db.run("UPDATE crm_outbox SET delivery_status = ?, delivery_at = ? WHERE provider_id = ? AND channel = 'zalo'", b.status, localIso(), String(b.msg_id)).changes;
      q.audit('zalo_delivery', 'crm_outbox', String(b.msg_id), { status: b.status, matched: n }); return { ok: true, matched: n };
    }
    if (b.event_name === 'user_send_text') {   // tin khách nhắn về: gắn hồ sơ theo SĐT
      const phone = normPhone(b.sender), ps = phone ? db.all('SELECT id FROM patients WHERE phone_hash = ph_hash(?) AND deleted_at IS NULL', phone) : [];
      const pid = ps.length === 1 ? ps[0].id : null;   // trùng nhiều hồ sơ: không tự gắn, để nhân viên xử lý
      const res = db.run('INSERT OR IGNORE INTO crm_inbox(patient_id, channel, from_addr, body, provider_id) VALUES (?,?,?,?,?)', pid, 'zalo', phone || null, String(b.text || '').slice(0, 1000), String(b.msg_id || crypto.randomUUID()));
      if (pid && /^\s*(HUY|STOP|TU CHOI)\b/i.test(String(b.text || ''))) H.optOut({ audit: q.audit, user: null }, pid, 'all', 'inbound', 'tin HUY qua Zalo');
      q.audit('zalo_inbound', 'crm_inbox', res.id, { linked: !!pid }); return { ok: true, linked: !!pid, duplicate: !res.changes };
    }
    fail(400, 'event_name không được hỗ trợ');
  });
  r.get('/api/crm/inbox', CAMPAIGN_ROLES, (q) => {
    q.audit('read', 'crm_inbox', null);
    const sc = q.scope.sql('p.branch_id', 'patients');
    return db.all(`SELECT i.id, i.patient_id, p.full_name AS patient_name, p.code AS patient_code, i.channel, i.body, i.received_at, i.handled_at FROM crm_inbox i LEFT JOIN patients p ON p.id = i.patient_id
      WHERE (? IS NULL OR i.handled_at IS NULL) AND (i.patient_id IS NULL OR ${sc.sql}) ORDER BY i.id DESC LIMIT 200`, q.query.open ? 1 : null, ...sc.params);
  });
  r.post('/api/crm/inbox/:id/handled', CAMPAIGN_ROLES, (q) => {
    if (!db.run('UPDATE crm_inbox SET handled_at = ?, handled_by = ? WHERE id = ? AND handled_at IS NULL', localIso(), q.user.id, Number(q.params.id)).changes) fail(404, 'Không thấy tin chờ xử lý');
    q.audit('update', 'crm_inbox', q.params.id); return { ok: true };
  });

  return {
    segmentRows, issueBirthdayVoucher, campaignSummary, saveSurvey, queueSurvey, surveyFallback,
    costOf: (channel) => COST_PER_MSG[channel] ?? 0,
    zaloEnsure,
    refreshSegment,
    // Cho ví voucher của người bệnh (modules/crm/wallet.js): đọc điều kiện chương trình, không đổi luật kiểm tra voucher.
    voucherKit: { scopeOf, tiersOf, scopeLabel, isNewPatient },
  };
}

module.exports = { migrate, routes, COST_PER_MSG, INTERACTION_TYPES, CHANNELS_NOTE: 'app|sms|zalo|email' };
