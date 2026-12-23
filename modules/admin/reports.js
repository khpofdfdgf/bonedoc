// Phần mở rộng module admin: báo cáo (QL-13, 16, 17, 20) và giám sát an ninh (QL-35, báo cáo 2FA). Xem docs/modules/admin.md.
// Mọi báo cáo áp phạm vi khu vực 'reports' của người xem (q.scope). Báo cáo bệnh phổ biến chỉ trả số liệu tổng hợp, ẩn ô nhỏ.
const reportPdf = require('../_lib/report-pdf');
const DEFAULT_MIN_CELL = 3;               // đề xuất khóa pháp lý statistics.min_cell (docs/legal-keys/admin.json)
const MAX_ROWS = 5000;                    // giới hạn dòng một lần chạy báo cáo tùy biến (shortcut: cắt cứng, cần phân trang/xuất nền nếu dữ liệu lớn hơn)
const FILE_KEEP_DAYS = 30;                // tệp báo cáo tạo sẵn lưu trong phần mềm 30 ngày (QL-20 / KT-28)
const SCHEDULE_GRACE_MS = 12 * 3600e3;    // lịch chỉ chạy trong 12 giờ sau giờ hẹn (không chạy bù lịch cũ)
const AGE_GROUPS = [['0-5', 0, 5], ['6-17', 6, 17], ['18-39', 18, 39], ['40-59', 40, 59], ['60+', 60, 200]];
const GENDERS = ['male', 'female', 'other', 'unknown'];
const ICD_COLS = {   // cột xuất CSV bệnh phổ biến
  icd: ['Mã ICD-10', (x) => x.icd], name: ['Tên bệnh', (x) => x.name ?? ''], count: ['Số ca', (x) => x.count], prev_count: ['Số ca kỳ trước', (x) => x.prev_count],
  change_pct: ['Thay đổi (%)', (x) => x.change_pct ?? ''], trend: ['Xu hướng', (x) => x.trend ?? ''],
  male: ['Nam', (x) => x.by_gender?.male ?? ''], female: ['Nữ', (x) => x.by_gender?.female ?? ''], other: ['Giới khác', (x) => x.by_gender?.other ?? ''], unknown: ['Không rõ giới', (x) => x.by_gender?.unknown ?? ''],
  ...Object.fromEntries(AGE_GROUPS.map(([k]) => ['age_' + k.replace('+', 'plus').replace('-', '_'), ['Tuổi ' + k, (x) => x.by_age?.[k] ?? '']])),
};
const DEFAULT_ICD_COLS = ['icd', 'name', 'count', 'prev_count', 'change_pct', 'trend', 'male', 'female', ...AGE_GROUPS.map(([k]) => 'age_' + k.replace('+', 'plus').replace('-', '_'))];

const csvCell = (v) => { let s = String(v ?? ''); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
const toCsv = (head, rows) => '\uFEFF' + [head.map(csvCell).join(','), ...rows.map(r => r.map(csvCell).join(','))].join('\r\n') + '\r\n';
const escHtml = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const pad = (n) => String(n).padStart(2, '0');
const localDate = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const dOk = (d) => /^\d{4}-\d{2}-\d{2}$/.test(d || '') && !Number.isNaN(Date.parse(d));
const addDays = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 86400e3).toISOString().slice(0, 10);
const daysBetween = (a, b) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400e3);
const tableExists = (db, n) => !!db.get("SELECT 1 FROM sqlite_master WHERE type IN ('table','view') AND name = ?", n);
const utcStamp = (ms) => new Date(ms).toISOString().replace('T', ' ').slice(0, 19);        // dạng audit_log.at (UTC)
const parseUtc = (s) => Date.parse(String(s).replace(' ', 'T') + 'Z');
const round1 = (x) => (x == null ? null : Math.round(x * 10) / 10);
const rolesOf = (u) => (Array.isArray(u.roles) ? u.roles : String(u.roles || '').split(',').filter(Boolean));
const ageGroupOf = (dob, on) => {
  if (!/^\d{4}-\d{2}-\d{2}/.test(dob || '')) return null;
  let a = Number(on.slice(0, 4)) - Number(dob.slice(0, 4));
  if (on.slice(5, 10) < dob.slice(5, 10)) a--;
  if (a < 0) return null;
  return AGE_GROUPS.find(([, lo, hi]) => a >= lo && a <= hi)?.[0] ?? null;
};

function migrate(db) {
  db.exec(`
  CREATE TABLE IF NOT EXISTS adm_report_templates(
    id INTEGER PRIMARY KEY, name TEXT NOT NULL, dataset TEXT NOT NULL, columns TEXT, group_by TEXT, filters TEXT,
    shared INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1, owner_id INTEGER NOT NULL,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP, updated_at TEXT);
  CREATE TABLE IF NOT EXISTS adm_report_schedules(
    id INTEGER PRIMARY KEY, template_id INTEGER NOT NULL REFERENCES adm_report_templates(id), frequency TEXT NOT NULL,   -- daily | weekly | monthly
    hour INTEGER NOT NULL, weekday INTEGER, day INTEGER, recipients TEXT NOT NULL, format TEXT NOT NULL DEFAULT 'csv',   -- weekday 0=Chủ nhật..6; day 1..28
    active INTEGER NOT NULL DEFAULT 1, created_by INTEGER NOT NULL, created_at TEXT DEFAULT CURRENT_TIMESTAMP, last_run_key TEXT, last_run_at TEXT);
  CREATE TABLE IF NOT EXISTS adm_report_runs(
    id INTEGER PRIMARY KEY, schedule_id INTEGER NOT NULL, template_id INTEGER NOT NULL, period_key TEXT NOT NULL, recipient_id INTEGER NOT NULL,
    status TEXT NOT NULL, reason TEXT, rows INTEGER, format TEXT, created_at TEXT DEFAULT CURRENT_TIMESTAMP,   -- status: ok | skipped | error
    UNIQUE(schedule_id, period_key, recipient_id));
  -- Hàng đợi email giả lập: chưa gửi thật. Cần đăng ký SMTP/nhà cung cấp email; tệp là CSV, HTML in được hoặc PDF (PDF lưu base64).
  CREATE TABLE IF NOT EXISTS adm_report_outbox(
    id INTEGER PRIMARY KEY, run_id INTEGER NOT NULL REFERENCES adm_report_runs(id), to_user_id INTEGER NOT NULL, to_email TEXT, subject TEXT NOT NULL,
    format TEXT NOT NULL, filename TEXT NOT NULL, body TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'queued',   -- queued | no_address
    provider TEXT NOT NULL DEFAULT 'mock', created_at TEXT DEFAULT CURRENT_TIMESTAMP);
  CREATE TABLE IF NOT EXISTS adm_security_events(
    id INTEGER PRIMARY KEY, kind TEXT NOT NULL, severity TEXT NOT NULL DEFAULT 'high', user_id INTEGER, username TEXT, ip TEXT,
    window_start TEXT, window_end TEXT, count INTEGER, message TEXT NOT NULL, detail TEXT, dedupe_key TEXT UNIQUE,
    status TEXT NOT NULL DEFAULT 'open', created_at TEXT DEFAULT CURRENT_TIMESTAMP, resolved_by INTEGER, resolved_at TEXT, resolve_note TEXT);
  CREATE INDEX IF NOT EXISTS ix_adm_secev_status ON adm_security_events(status, id);
  CREATE TABLE IF NOT EXISTS adm_security_scans(id INTEGER PRIMARY KEY, at TEXT DEFAULT CURRENT_TIMESTAMP, created INTEGER);
  `);
  // Đợt 9 (QL-20 / KT-28): tệp tạo sẵn lưu trong phần mềm 30 ngày (body mã hóa khi lưu; hết hạn thì xóa nội dung, giữ dòng lịch sử).
  if (!db.all('PRAGMA table_info(adm_report_outbox)').some(c => c.name === 'expires_at')) db.exec('ALTER TABLE adm_report_outbox ADD COLUMN expires_at TEXT');
}

function routes(r, ctx, H) {
  const { db, fail } = ctx;
  const { MGR } = H;
  const canMoney = (u) => rolesOf(u).includes('manager') || u.kind === 'owner';
  const cfg = (k) => db.get('SELECT value FROM adm_config WHERE key = ?', k)?.value;
  const minCell = (legal) => Math.max(1, Number(legal?.statistics?.min_cell) || DEFAULT_MIN_CELL);
  const mask = (n, m) => (n > 0 && n < m ? `<${m}` : n);

  // ---------- Tiện ích chung ----------
  function span(f, today = localDate()) {
    const to = f.to || today, from = f.from || addDays(to, -29);
    if (!dOk(from) || !dOk(to) || from > to) fail(400, 'Khoảng ngày không hợp lệ (YYYY-MM-DD, từ ≤ đến)');
    if (daysBetween(from, to) > 400) fail(400, 'Khoảng ngày tối đa 400 ngày');
    return { from, to };
  }
  const prevSpan = ({ from, to }) => { const len = daysBetween(from, to) + 1, pt = addDays(from, -1); return { from: addDays(pt, -(len - 1)), to: pt }; };
  // Điều kiện phạm vi: q.scope.sql cho cột chi nhánh, thêm lọc branch_id/region_id (chỉ chọn trong phạm vi 'reports').
  function scopeWhere(v, col, f = {}) {
    const s = v.scope.sql(col, 'reports'); let sql = s.sql; const params = [...s.params];
    if (f.branch_id != null && f.branch_id !== '') {
      const b = Number(f.branch_id);
      if (!Number.isInteger(b) || b <= 0 || !v.scope.has(b, 'reports')) fail(403, 'Chi nhánh nằm ngoài phạm vi báo cáo của bạn');
      sql += ` AND COALESCE(${col}, 1) = ?`; params.push(b);
    }
    if (f.region_id != null && f.region_id !== '') {
      const g = Number(f.region_id);
      if (!Number.isInteger(g) || g <= 0 || (!v.user.isOwner && !v.scope.regions('reports').includes(g))) fail(403, 'Khu vực nằm ngoài phạm vi báo cáo của bạn');
      sql += ` AND COALESCE(${col}, 1) IN (SELECT id FROM branches WHERE COALESCE(region_id, 1) = ?)`; params.push(g);
    }
    return { sql, params };
  }
  const viewerOf = (q) => ({ user: q.user, scope: q.scope });
  const send = (q, body, type, filename) => q.file(body, type, filename);

  // ================= QL-16 Bệnh phổ biến =================
  function diseaseVisits(v, f, from, to) {
    const sc = scopeWhere(v, 'v.branch_id', f), hasEnc = tableExists(db, 'clinical_encounters');
    const rx = "(SELECT x.diagnosis_icd FROM prescriptions x WHERE x.visit_id = v.id AND x.status <> 'cancelled' AND COALESCE(TRIM(x.diagnosis_icd), '') <> '' ORDER BY x.id LIMIT 1)";
    const dx = hasEnc ? `COALESCE(NULLIF(TRIM(e.dx_primary_icd), ''), ${rx})` : rx;
    return db.all(`SELECT COALESCE(v.branch_id, 1) AS branch_id, substr(v.registered_at, 1, 10) AS d, p.gender, p.dob, ${dx} AS icd
      FROM visits v JOIN patients p ON p.id = v.patient_id ${hasEnc ? 'LEFT JOIN clinical_encounters e ON e.visit_id = v.id' : ''}
      WHERE v.status = 'done' AND substr(v.registered_at, 1, 10) >= ? AND substr(v.registered_at, 1, 10) <= ? AND ${sc.sql}`, from, to, ...sc.params);
  }
  function diseasesReport(v, f, legal) {
    const { from, to } = span(f), prev = prevSpan({ from, to }), m = minCell(legal);
    const regionOf = new Map(db.all('SELECT id, COALESCE(region_id, 1) AS rid FROM branches').map(b => [b.id, b.rid]));
    const regionName = new Map(db.all('SELECT id, name FROM regions').map(x => [x.id, x.name]));
    const agg = new Map();
    for (const x of diseaseVisits(v, f, from, to)) {
      const icd = String(x.icd || '').trim().toUpperCase(); if (!icd) continue;
      const a = agg.get(icd) ?? { n: 0, g: {}, age: {}, reg: {}, mon: {} };
      a.n++;
      const g = x.gender === 'male' || x.gender === 'female' || x.gender === 'other' ? x.gender : 'unknown'; a.g[g] = (a.g[g] || 0) + 1;
      const ag = ageGroupOf(x.dob, x.d) ?? 'unknown'; a.age[ag] = (a.age[ag] || 0) + 1;
      const rg = regionOf.get(x.branch_id) ?? 1; a.reg[rg] = (a.reg[rg] || 0) + 1;
      const mo = x.d.slice(0, 7); a.mon[mo] = (a.mon[mo] || 0) + 1;
      agg.set(icd, a);
    }
    const prevAgg = new Map();
    for (const x of diseaseVisits(v, f, prev.from, prev.to)) { const icd = String(x.icd || '').trim().toUpperCase(); if (icd) prevAgg.set(icd, (prevAgg.get(icd) || 0) + 1); }
    const names = tableExists(db, 'clinical_icd10') ? new Map(db.all('SELECT code, name FROM clinical_icd10').map(x => [x.code.toUpperCase(), x.name])) : new Map();
    const top = [...agg.entries()].sort((a, b) => b[1].n - a[1].n || a[0].localeCompare(b[0])).slice(0, 10).map(([icd, a]) => {
      const pv = prevAgg.get(icd) || 0, small = a.n < m;
      const row = { icd, name: names.get(icd) ?? null, count: mask(a.n, m), prev_count: mask(pv, m), suppressed: small };
      row.trend = small ? null : (pv === 0 ? 'new' : a.n > pv ? 'up' : a.n < pv ? 'down' : 'flat');
      row.change_pct = small || pv < m ? null : Math.round((a.n - pv) / pv * 1000) / 10;
      if (small) { row.by_gender = null; row.by_age = null; row.by_region = null; row.by_month = null; return row; }   // ô nhỏ: không trả phân tách (tránh suy ngược danh tính)
      row.by_gender = Object.fromEntries(GENDERS.map(k => [k, mask(a.g[k] || 0, m)]));
      row.by_age = Object.fromEntries([...AGE_GROUPS.map(([k]) => k), 'unknown'].map(k => [k, mask(a.age[k] || 0, m)]));
      row.by_region = Object.entries(a.reg).map(([id, n]) => ({ region_id: Number(id), region: regionName.get(Number(id)) ?? null, count: mask(n, m) })).sort((x, y) => x.region_id - y.region_id);
      row.by_month = Object.entries(a.mon).sort().map(([month, n]) => ({ month, count: mask(n, m) }));
      return row;
    });
    return { from, to, previous: prev, min_cell: m, total_cases: [...agg.values()].reduce((s, a) => s + a.n, 0), top,
      source: 'Chẩn đoán chính trong bệnh án (clinical_encounters.dx_primary_icd), nếu thiếu thì mã ICD trên đơn thuốc đầu tiên của lượt khám; chỉ lượt khám đã hoàn tất, không tính lượt hủy',
      note: `Dữ liệu ẩn danh: chỉ số liệu tổng hợp; ô có dưới ${m} ca hiển thị "<${m}". Kèm số liệu trừ nhau vẫn có thể suy ra ô nhỏ (shortcut: chưa che bù ô liền kề).` };
  }
  r.get('/api/adm/reports/diseases', MGR, (q) => {
    const rep = diseasesReport(viewerOf(q), q.query, q.legal);
    if (q.query.format !== 'csv') { q.audit('read', 'report_diseases', null, { from: rep.from, to: rep.to, branch_id: q.query.branch_id ?? null, region_id: q.query.region_id ?? null }); return rep; }
    const keys = String(cfg('report_icd_columns') || '').split(',').map(s => s.trim()).filter(k => ICD_COLS[k]);
    const cols = keys.length ? keys : DEFAULT_ICD_COLS;
    q.audit('export', 'report_diseases', null, { from: rep.from, to: rep.to, rows: rep.top.length, columns: cols });
    return send(q, toCsv(cols.map(k => ICD_COLS[k][0]), rep.top.map(x => cols.map(k => ICD_COLS[k][1](x)))), 'text/csv; charset=utf-8', `benh-pho-bien-${rep.from}-${rep.to}.csv`);
  });

  // ================= QL-17 Hiệu suất bác sĩ =================
  const DOCTOR_DEFS = {
    visits: 'Số lượt khám = số lượt có trạng thái "đã hoàn tất" của bác sĩ trong kỳ (không tính lượt hủy).',
    avg_minutes: 'Thời gian khám TB (phút) = trung bình (giờ kết thúc − giờ bắt đầu) của các lượt hoàn tất có đủ hai mốc.',
    revenue: 'Doanh thu (VND) = tổng tiền thực thu (thu − hoàn) của phiếu thu thuộc các lượt khám của bác sĩ, tính theo ngày thu tiền trong kỳ.',
    revisit_rate: 'Tỷ lệ tái khám (%) = số lượt hoàn tất là tái khám / số lượt hoàn tất. Lượt tái khám: loại lượt = followup, hoặc cùng bệnh nhân đã khám với cùng bác sĩ trong 30 ngày trước đó.',
    nps_avg: 'Điểm hài lòng = điểm NPS (0-10) trung bình của khảo sát (crm_feedback loại survey) gắn với lượt khám của bác sĩ trong kỳ.',
    antibiotic_rate: 'Tỷ lệ đơn có kháng sinh (%) = số đơn (không hủy) có ít nhất một thuốc nhóm kháng sinh / tổng số đơn của bác sĩ, theo lượt khám trong kỳ.',
    lab_orders: 'Số chỉ định cận lâm sàng = số dịch vụ nhóm xét nghiệm và chẩn đoán hình ảnh (không hủy) được chỉ định trong các lượt hoàn tất của bác sĩ.',
  };
  function doctorMetrics(v, from, to, onlyDoc, money) {
    const sc = scopeWhere(v, 'v.branch_id'), day = 'substr(v.registered_at, 1, 10) >= ? AND substr(v.registered_at, 1, 10) <= ?';
    const dc = onlyDoc ? ' AND v.doctor_id = ?' : '', dp = onlyDoc ? [onlyDoc] : [], base = `v.status = 'done' AND v.doctor_id IS NOT NULL AND ${day} AND ${sc.sql}${dc}`;
    const args = [from, to, ...sc.params, ...dp], out = new Map(), avail = { revenue: false, satisfaction: false, antibiotic: true, lab_orders: true };
    const row = (id) => { if (!out.has(id)) out.set(id, { doctor_id: id, visits: 0, avg_minutes: null, revenue: null, revisit_rate: null, nps_avg: null, nps_n: 0, antibiotic_rate: null, prescriptions: 0, lab_orders: 0, lab_resulted: null }); return out.get(id); };
    for (const x of db.all(`SELECT v.doctor_id AS id, COUNT(*) AS n,
        AVG(CASE WHEN v.started_at IS NOT NULL AND v.finished_at IS NOT NULL THEN (julianday(v.finished_at) - julianday(v.started_at)) * 1440 END) AS mins,
        SUM(CASE WHEN v.visit_type = 'followup' OR EXISTS(SELECT 1 FROM visits v0 WHERE v0.patient_id = v.patient_id AND v0.doctor_id = v.doctor_id AND v0.id <> v.id AND v0.status = 'done'
          AND v0.registered_at < v.registered_at AND julianday(v.registered_at) - julianday(v0.registered_at) <= 30) THEN 1 ELSE 0 END) AS rev
      FROM visits v WHERE ${base} GROUP BY v.doctor_id`, ...args)) {
      const o = row(x.id); o.visits = x.n; o.avg_minutes = round1(x.mins); o.revisit_rate = round1(x.rev / x.n * 100);
    }
    const ids = [...out.keys()];
    if (money && tableExists(db, 'fin_payments') && tableExists(db, 'fin_receipts')) {
      avail.revenue = true;
      const src = tableExists(db, 'fin_payments_effective') ? 'fin_payments_effective' : 'fin_payments';
      for (const id of ids) row(id).revenue = 0;
      for (const x of db.all(`SELECT v.doctor_id AS id, COALESCE(SUM(CASE WHEN p.kind = 'refund' THEN -p.amount ELSE p.amount END), 0) AS amt FROM ${src} p
        JOIN fin_receipts fr ON fr.id = p.receipt_id JOIN visits v ON v.id = fr.visit_id
        WHERE p.kind IN ('pay','refund') AND substr(p.created_at, 1, 10) >= ? AND substr(p.created_at, 1, 10) <= ? AND v.doctor_id IS NOT NULL AND ${sc.sql}${dc} GROUP BY v.doctor_id`, from, to, ...sc.params, ...dp)) row(x.id).revenue = x.amt;
    }
    if (tableExists(db, 'crm_feedback')) {
      avail.satisfaction = true;
      for (const x of db.all(`SELECT v.doctor_id AS id, AVG(f.nps) AS a, COUNT(f.nps) AS n FROM crm_feedback f JOIN visits v ON v.id = f.visit_id
        WHERE f.kind = 'survey' AND f.nps IS NOT NULL AND ${base} GROUP BY v.doctor_id`, ...args)) { const o = row(x.id); o.nps_avg = round1(x.a); o.nps_n = x.n; }
    }
    for (const x of db.all(`SELECT v.doctor_id AS id, COUNT(*) AS n, SUM(CASE WHEN EXISTS(SELECT 1 FROM prescription_items i JOIN drugs d ON d.id = i.drug_id
        WHERE i.prescription_id = rx.id AND d.control_class = 'antibiotic') THEN 1 ELSE 0 END) AS abx
      FROM prescriptions rx JOIN visits v ON v.id = rx.visit_id WHERE rx.status <> 'cancelled' AND ${base} GROUP BY v.doctor_id`, ...args)) { const o = row(x.id); o.prescriptions = x.n; o.antibiotic_rate = x.n ? round1(x.abx / x.n * 100) : null; }
    const lo = tableExists(db, 'clinical_lab_orders');
    for (const x of db.all(`SELECT v.doctor_id AS id, COUNT(*) AS n${lo ? ", SUM(CASE WHEN lo.stage IN ('resulted','approved') THEN 1 ELSE 0 END) AS done" : ''}
      FROM visit_services vs JOIN services s ON s.id = vs.service_id JOIN visits v ON v.id = vs.visit_id ${lo ? 'LEFT JOIN clinical_lab_orders lo ON lo.visit_service_id = vs.id' : ''}
      WHERE vs.status <> 'cancelled' AND s.category IN ('lab','imaging') AND ${base} GROUP BY v.doctor_id`, ...args)) { const o = row(x.id); o.lab_orders = x.n; if (lo) o.lab_resulted = x.done; }
    return { rows: out, available: avail };
  }
  const DELTA_KEYS = ['visits', 'avg_minutes', 'revenue', 'revisit_rate', 'nps_avg', 'antibiotic_rate', 'lab_orders'];
  function doctorsReport(v, f) {
    const { from, to } = span(f), compare = f.compare === '1' || f.compare === 1 || f.compare === true;
    const full = rolesOf(v.user).some(x => x === 'manager' || x === 'admin');
    const only = full ? null : v.user.id, money = canMoney(v.user) || !full;
    const cur = doctorMetrics(v, from, to, only, money), prev = prevSpan({ from, to }), pv = compare ? doctorMetrics(v, prev.from, prev.to, only, money) : null;
    const ids = new Set([...cur.rows.keys(), ...(pv ? pv.rows.keys() : [])]);
    if (only) ids.add(only);
    const names = new Map(db.all('SELECT id, full_name FROM users').map(u => [u.id, u.full_name]));
    const empty = (id) => ({ doctor_id: id, visits: 0, avg_minutes: null, revenue: cur.available.revenue ? 0 : null, revisit_rate: null, nps_avg: null, nps_n: 0, antibiotic_rate: null, prescriptions: 0, lab_orders: 0, lab_resulted: null });
    const rows = [...ids].map(id => {
      const x = { ...(cur.rows.get(id) ?? empty(id)), name: names.get(id) ?? `#${id}` };
      if (pv) {
        const p = pv.rows.get(id) ?? empty(id); x.previous = p;
        x.delta = Object.fromEntries(DELTA_KEYS.map(k => [k, x[k] == null || p[k] == null ? null : Math.round((x[k] - p[k]) * 10) / 10]));
      }
      return x;
    }).sort((a, b) => b.visits - a.visits || a.name.localeCompare(b.name));
    return { from, to, previous: pv ? prev : null, compare, own_only: !!only, available: cur.available, definitions: DOCTOR_DEFS, rows,
      note: cur.available.revenue ? null : 'Doanh thu chưa có: thiếu bảng tài chính (fin_payments, fin_receipts) hoặc bạn không có quyền xem doanh thu.' };
  }
  r.get('/api/adm/reports/doctors', ['manager', 'admin', 'doctor'], (q) => {
    const rep = doctorsReport(viewerOf(q), q.query);
    q.audit('read', 'report_doctors', null, { from: rep.from, to: rep.to, own_only: rep.own_only });
    return rep;
  });

  // ================= QL-13 (một phần) Hợp nhất báo cáo nhiều chi nhánh =================
  function consolidatedReport(v, f) {
    const { from, to } = span(f), day = (c) => `substr(${c}, 1, 10) >= ? AND substr(${c}, 1, 10) <= ?`, money = canMoney(v.user);
    const sb = scopeWhere(v, 'b.id'), nowIso = new Date().toISOString();
    const branches = db.all(`SELECT b.id, b.code, b.name, COALESCE(b.region_id, 1) AS region_id, rg.name AS region FROM branches b LEFT JOIN regions rg ON rg.id = COALESCE(b.region_id, 1)
      WHERE b.active = 1 AND ${sb.sql} ORDER BY b.id`, ...sb.params);
    const by = (sql, ...p) => new Map(db.all(sql, ...p).map(x => [x.b, x]));
    const sv = scopeWhere(v, 'v.branch_id'), sp = scopeWhere(v, 'p.branch_id');
    const visits = by(`SELECT COALESCE(v.branch_id, 1) AS b, COUNT(*) AS n, SUM(CASE WHEN v.status = 'done' THEN 1 ELSE 0 END) AS done FROM visits v WHERE v.status <> 'cancelled' AND ${day('v.registered_at')} AND ${sv.sql} GROUP BY b`, from, to, ...sv.params);
    const newPat = by(`SELECT COALESCE(p.branch_id, 1) AS b, COUNT(*) AS n FROM patients p WHERE p.deleted_at IS NULL AND p.merged_into IS NULL AND ${day('p.created_at')} AND ${sp.sql} GROUP BY b`, from, to, ...sp.params);
    const staff = by("SELECT COALESCE(branch_id, 1) AS b, COUNT(*) AS n FROM users WHERE active = 1 AND kind <> 'partner' AND (expires_at IS NULL OR expires_at > ?) GROUP BY b", nowIso);
    let revenue = null;
    const revOk = money && tableExists(db, 'fin_payments') && tableExists(db, 'fin_receipts');
    if (revOk) {
      const src = tableExists(db, 'fin_payments_effective') ? 'fin_payments_effective' : 'fin_payments', sr = scopeWhere(v, 'fr.branch_id');
      revenue = by(`SELECT COALESCE(fr.branch_id, 1) AS b, COALESCE(SUM(CASE WHEN p.kind = 'refund' THEN -p.amount ELSE p.amount END), 0) AS n FROM ${src} p JOIN fin_receipts fr ON fr.id = p.receipt_id
        WHERE p.kind IN ('pay','refund') AND ${day('p.created_at')} AND ${sr.sql} GROUP BY b`, from, to, ...sr.params);
    }
    const rows = branches.map(b => ({ branch_id: b.id, code: b.code, branch: b.name, region_id: b.region_id, region: b.region,
      visits: visits.get(b.id)?.done ?? 0, visits_registered: visits.get(b.id)?.n ?? 0, new_patients: newPat.get(b.id)?.n ?? 0,
      revenue: revOk ? (revenue.get(b.id)?.n ?? 0) : null, active_staff: staff.get(b.id)?.n ?? 0 }));
    const sum = (list, k) => list.reduce((s, x) => s + (x[k] ?? 0), 0);
    const regions = [...new Set(rows.map(x => x.region_id))].sort((a, b) => a - b).map(id => {
      const l = rows.filter(x => x.region_id === id);
      return { region_id: id, region: l[0].region, branches: l.length, visits: sum(l, 'visits'), new_patients: sum(l, 'new_patients'), revenue: revOk ? sum(l, 'revenue') : null, active_staff: sum(l, 'active_staff') };
    });
    const sources = { revenue: { available: revOk, note: revOk ? null : (money ? 'Chưa có bảng tài chính' : 'Chỉ vai trò Quản lý/chủ phòng khám xem doanh thu') } };
    if (tableExists(db, 'ph_transfers')) {   // chỉ ĐỌC tóm tắt: phiếu điều chuyển kho thuộc module pharmacy
      const st = {};
      for (const x of db.all(`SELECT status, from_branch_id AS f, to_branch_id AS t, COUNT(*) AS n FROM ph_transfers WHERE ${day('COALESCE(sent_at, \'\')')} GROUP BY status, f, t`, from, to))
        if (v.scope.has(x.f, 'pharmacy') || v.scope.has(x.t, 'pharmacy')) st[x.status] = (st[x.status] || 0) + x.n;
      sources.transfers = { available: true, by_status: st, total: Object.values(st).reduce((s, n) => s + n, 0), note: 'Chỉ đọc tóm tắt phiếu điều chuyển kho (ph_transfers, module pharmacy); duyệt/xuất/nhận làm ở module Dược.' };
    } else sources.transfers = { available: false, note: 'Chưa có module Dược (ph_transfers)' };
    if (tableExists(db, 'hr_employees') && tableExists(db, 'hr_shifts')) {   // chỉ ĐỌC tóm tắt: lịch làm việc thuộc module hr
      const shifts = db.all(`SELECT COALESCE(e.branch_id, 1) AS b, COUNT(*) AS n FROM hr_shifts s JOIN hr_employees e ON e.id = s.employee_id WHERE s.status = 'active' AND s.work_date >= ? AND s.work_date <= ? GROUP BY b`, from, to)
        .filter(x => v.scope.has(x.b, 'staff'));
      sources.hr = { available: true, shifts_by_branch: shifts.map(x => ({ branch_id: x.b, shifts: x.n })), note: 'Chỉ đọc tóm tắt ca làm việc (hr_shifts, module Nhân sự); gán nhân sự nhiều chi nhánh và kiểm tra trùng lịch làm ở module Nhân sự.' };
    } else sources.hr = { available: false, note: 'Chưa có module Nhân sự (hr_shifts)' };
    return { from, to, branches: rows, regions, totals: { visits: sum(rows, 'visits'), new_patients: sum(rows, 'new_patients'), revenue: revOk ? sum(rows, 'revenue') : null, active_staff: sum(rows, 'active_staff') }, sources,
      note: 'Phần hợp nhất báo cáo nhiều chi nhánh (QL-13). Điều chuyển kho và lịch nhân sự chỉ đọc tóm tắt, thao tác thuộc module Dược và Nhân sự.' };
  }
  r.get('/api/adm/reports/consolidated', MGR, (q) => {
    const rep = consolidatedReport(viewerOf(q), q.query);
    q.audit('read', 'report_consolidated', null, { from: rep.from, to: rep.to });
    return rep;
  });

  // ================= QL-20 Báo cáo tùy biến =================
  const VIS = ['manager', 'admin'];
  const D = (label, measure) => ({ label, ...(measure ? { measure } : {}) });
  const DATASETS = {
    visits: { label: 'Lượt khám', roles: VIS, filters: ['from', 'to', 'branch_id', 'doctor_id', 'status'], groupable: ['date', 'branch', 'doctor', 'status', 'visit_type', 'payer'],
      columns: { date: D('Ngày'), code: D('Mã lượt khám'), branch: D('Chi nhánh'), doctor: D('Bác sĩ'), status: D('Trạng thái'), visit_type: D('Loại lượt'), payer: D('Đối tượng thanh toán'), minutes: D('Số phút khám', 'avg') },
      run(v, f) {
        const { from, to } = span(f), sc = scopeWhere(v, 'v.branch_id', f);
        return db.all(`SELECT substr(v.registered_at, 1, 10) AS date, v.code, b.name AS branch, u.full_name AS doctor, v.status, v.visit_type, v.payer,
          CASE WHEN v.started_at IS NOT NULL AND v.finished_at IS NOT NULL THEN ROUND((julianday(v.finished_at) - julianday(v.started_at)) * 1440, 1) END AS minutes
          FROM visits v LEFT JOIN branches b ON b.id = COALESCE(v.branch_id, 1) LEFT JOIN users u ON u.id = v.doctor_id
          WHERE substr(v.registered_at, 1, 10) >= ? AND substr(v.registered_at, 1, 10) <= ? AND ${sc.sql} AND (? IS NULL OR v.doctor_id = ?) AND (? IS NULL OR v.status = ?)
          ORDER BY v.id LIMIT ${MAX_ROWS + 1}`, from, to, ...sc.params, f.doctor_id ?? null, f.doctor_id ?? null, f.status ?? null, f.status ?? null);
      } },
    patients_new: { label: 'Bệnh nhân mới (ẩn danh)', roles: VIS, filters: ['from', 'to', 'branch_id'], groupable: ['date', 'branch', 'gender', 'age_group'],
      columns: { date: D('Ngày tạo hồ sơ'), branch: D('Chi nhánh'), gender: D('Giới tính'), age_group: D('Nhóm tuổi'), patients: D('Số bệnh nhân', 'sum') },
      run(v, f) {
        const { from, to } = span(f), sc = scopeWhere(v, 'p.branch_id', f);
        return db.all(`SELECT substr(p.created_at, 1, 10) AS date, b.name AS branch, p.gender, p.dob FROM patients p LEFT JOIN branches b ON b.id = COALESCE(p.branch_id, 1)
          WHERE p.deleted_at IS NULL AND p.merged_into IS NULL AND substr(p.created_at, 1, 10) >= ? AND substr(p.created_at, 1, 10) <= ? AND ${sc.sql} ORDER BY p.id LIMIT ${MAX_ROWS + 1}`, from, to, ...sc.params)
          .map(x => ({ date: x.date, branch: x.branch, gender: x.gender ?? 'unknown', age_group: ageGroupOf(x.dob, x.date) ?? 'unknown', patients: 1 }));
      } },
    revenue_by_day: { label: 'Doanh thu theo ngày', roles: ['manager', 'owner'], filters: ['from', 'to', 'branch_id'], groupable: ['date', 'branch', 'method'],
      columns: { date: D('Ngày'), branch: D('Chi nhánh'), method: D('Hình thức'), amount: D('Số tiền (VND)', 'sum'), transactions: D('Số giao dịch', 'sum') },
      run(v, f) {
        if (!tableExists(db, 'fin_payments') || !tableExists(db, 'fin_receipts')) fail(409, 'Chưa có dữ liệu tài chính (fin_payments)');
        const { from, to } = span(f), sc = scopeWhere(v, 'fr.branch_id', f), src = tableExists(db, 'fin_payments_effective') ? 'fin_payments_effective' : 'fin_payments';
        return db.all(`SELECT substr(p.created_at, 1, 10) AS date, b.name AS branch, p.method, COALESCE(SUM(CASE WHEN p.kind = 'refund' THEN -p.amount ELSE p.amount END), 0) AS amount, COUNT(*) AS transactions
          FROM ${src} p JOIN fin_receipts fr ON fr.id = p.receipt_id LEFT JOIN branches b ON b.id = COALESCE(fr.branch_id, 1)
          WHERE p.kind IN ('pay','refund') AND substr(p.created_at, 1, 10) >= ? AND substr(p.created_at, 1, 10) <= ? AND ${sc.sql} GROUP BY date, branch, p.method ORDER BY date LIMIT ${MAX_ROWS + 1}`, from, to, ...sc.params);
      } },
    diseases: { label: 'Bệnh phổ biến (top 10 ICD-10)', roles: VIS, filters: ['from', 'to', 'branch_id', 'region_id'], groupable: [],
      columns: { icd: D('Mã ICD-10'), name: D('Tên bệnh'), count: D('Số ca'), prev_count: D('Số ca kỳ trước'), change_pct: D('Thay đổi (%)'), trend: D('Xu hướng') },
      run(v, f, legal) { return diseasesReport(v, f, legal).top; } },
    doctors: { label: 'Hiệu suất bác sĩ', roles: VIS, filters: ['from', 'to'], groupable: [],
      columns: { name: D('Bác sĩ'), visits: D('Lượt khám'), avg_minutes: D('Phút khám TB'), revenue: D('Doanh thu'), revisit_rate: D('Tái khám (%)'), nps_avg: D('Hài lòng (NPS)'), antibiotic_rate: D('Đơn kháng sinh (%)'), lab_orders: D('Chỉ định CLS') },
      run(v, f) { return doctorsReport(v, f).rows; } },
    consolidated: { label: 'Hợp nhất chi nhánh', roles: VIS, filters: ['from', 'to'], groupable: ['region'],
      columns: { branch: D('Chi nhánh'), region: D('Khu vực'), visits: D('Lượt khám', 'sum'), new_patients: D('Bệnh nhân mới', 'sum'), revenue: D('Doanh thu', 'sum'), active_staff: D('Nhân sự hoạt động', 'sum') },
      run(v, f) { return consolidatedReport(v, f).branches; } },
  };
  const PERIODS = { today: 'Hôm nay', yesterday: 'Hôm qua', last_7d: '7 ngày gần nhất', last_30d: '30 ngày gần nhất', month_to_date: 'Từ đầu tháng', prev_month: 'Tháng trước' };
  const dsAllowed = (user, ds) => rolesOf(user).some(x => ds.roles.includes(x));
  function resolvePeriod(period, today) {
    switch (period) {
      case 'today': return { from: today, to: today };
      case 'yesterday': return { from: addDays(today, -1), to: addDays(today, -1) };
      case 'last_7d': return { from: addDays(today, -6), to: today };
      case 'last_30d': return { from: addDays(today, -29), to: today };
      case 'month_to_date': return { from: today.slice(0, 8) + '01', to: today };
      case 'prev_month': { const first = today.slice(0, 8) + '01', to = addDays(first, -1); return { from: to.slice(0, 8) + '01', to }; }
      default: return {};
    }
  }
  function cleanFilters(ds, f) {
    if (f == null) f = {};
    if (typeof f !== 'object' || Array.isArray(f)) fail(400, 'Bộ lọc phải là đối tượng');
    const out = {};
    for (const [k, val] of Object.entries(f)) {
      if (val === '' || val == null) continue;
      if (k === 'period') { if (!PERIODS[val]) fail(400, 'Kỳ tương đối không hợp lệ'); if (!ds.filters.includes('from')) fail(400, 'Tập dữ liệu không có bộ lọc theo kỳ'); out.period = val; continue; }
      if (!ds.filters.includes(k)) fail(400, `Bộ lọc không hợp lệ cho tập dữ liệu này: ${k}`);
      if (k === 'from' || k === 'to') { if (!dOk(val)) fail(400, `${k} phải có dạng YYYY-MM-DD`); out[k] = String(val); }
      else if (k.endsWith('_id')) { const n = Number(val); if (!Number.isInteger(n) || n <= 0) fail(400, `${k} không hợp lệ`); out[k] = n; }
      else if (k === 'status') { if (!['waiting', 'examining', 'done', 'cancelled'].includes(val)) fail(400, 'Trạng thái lượt khám không hợp lệ'); out[k] = val; }
    }
    return out;
  }
  const strArr = (x, what) => { if (x == null) return []; if (!Array.isArray(x) || x.some(s => typeof s !== 'string')) fail(400, `${what} phải là mảng chuỗi`); return [...new Set(x)]; };
  function cleanTemplate(user, b, old) {
    const dsKey = b.dataset ?? old?.dataset, ds = DATASETS[dsKey] || fail(400, `Tập dữ liệu không hợp lệ. Hợp lệ: ${Object.keys(DATASETS).join(', ')}`);
    if (!dsAllowed(user, ds)) fail(403, 'Vai trò của bạn không được dùng tập dữ liệu này');
    const name = String(b.name ?? old?.name ?? '').trim();
    if (!name || name.length > 100) fail(400, 'Thiếu tên mẫu hoặc tên quá dài (tối đa 100 ký tự)');
    // B-19: tên mẫu được đưa vào email "báo cáo sẵn sàng" gửi người khác: không cho tên giống đường dẫn / địa chỉ thư (dùng để giả mạo thông báo)
    if (/https?:|ftp:|www\.|:\/\/|@|\b[a-z0-9-]+\.(com|net|org|vn|io|info|xyz|top|ru|cn)\b/i.test(name)) fail(400, 'Tên mẫu không được chứa đường dẫn web hoặc địa chỉ email', { field: 'name' });
    const columns = strArr(b.columns ?? (old ? JSON.parse(old.columns || '[]') : []), 'columns'), groupBy = strArr(b.group_by ?? (old ? JSON.parse(old.group_by || '[]') : []), 'group_by');
    const badC = columns.filter(c => !ds.columns[c]); if (badC.length) fail(400, `Cột không hợp lệ: ${badC.join(', ')}`);
    const badG = groupBy.filter(c => !ds.groupable.includes(c)); if (badG.length) fail(400, `Không nhóm được theo: ${badG.join(', ')}`);
    const filters = cleanFilters(ds, b.filters ?? (old ? JSON.parse(old.filters || '{}') : {}));
    return { name, dataset: dsKey, columns, group_by: groupBy, filters, shared: (b.shared ?? old?.shared) ? 1 : 0 };
  }
  // Chạy một tập dữ liệu dưới phạm vi của người xem v; trả cột + dòng. Nhóm: cột nhóm + cột số (sum/avg) + số dòng.
  function runDataset(v, tpl, over = {}, legal) {
    const ds = DATASETS[tpl.dataset] || fail(400, 'Tập dữ liệu không hợp lệ');
    if (!dsAllowed(v.user, ds)) fail(403, 'Không có quyền với tập dữ liệu này');
    const o = cleanFilters(ds, over), f = { ...tpl.filters, ...o };
    if (o.from || o.to) delete f.period;   // khoảng ngày chọn tay thắng kỳ tương đối của mẫu
    if (f.period) { Object.assign(f, resolvePeriod(f.period, localDate())); delete f.period; }
    let rows = ds.run(v, f, legal), truncated = false;
    if (rows.length > MAX_ROWS) { rows = rows.slice(0, MAX_ROWS); truncated = true; }
    const all = Object.keys(ds.columns), sel = tpl.columns?.length ? tpl.columns : all;
    let cols, out;
    if (tpl.group_by?.length) {
      const measures = (tpl.columns?.length ? tpl.columns : all).filter(c => ds.columns[c].measure);
      cols = [...tpl.group_by, ...measures, 'n'];
      const g = new Map();
      for (const x of rows) {
        const key = JSON.stringify(tpl.group_by.map(c => x[c] ?? null));
        const a = g.get(key) ?? { dims: tpl.group_by.map(c => x[c] ?? ''), n: 0, sum: {}, cnt: {} };
        a.n++;
        for (const m of measures) if (typeof x[m] === 'number') { a.sum[m] = (a.sum[m] || 0) + x[m]; a.cnt[m] = (a.cnt[m] || 0) + 1; }
        g.set(key, a);
      }
      out = [...g.values()].map(a => Object.fromEntries([...tpl.group_by.map((c, i) => [c, a.dims[i]]),
        ...measures.map(m => [m, a.cnt[m] ? (ds.columns[m].measure === 'avg' ? round1(a.sum[m] / a.cnt[m]) : Math.round(a.sum[m] * 100) / 100) : null]), ['n', a.n]]));
    } else { cols = sel; out = rows.map(x => Object.fromEntries(sel.map(c => [c, x[c] ?? null]))); }
    const labels = { ...Object.fromEntries(Object.entries(ds.columns).map(([k, c]) => [k, c.label])), n: 'Số dòng' };
    return { dataset: tpl.dataset, columns: cols.map(k => ({ key: k, label: labels[k] })), rows: out, truncated, filters: f };
  }
  // PDF cùng dữ liệu, cùng phạm vi với CSV (res đã chạy dưới quyền và phạm vi của người xem). Tối đa 5.000 dòng, quá thì 413 bảo dùng CSV.
  const MONEY_COLS = new Set(['amount', 'revenue']);
  const pdfOf = (user, tpl, res, by = user) => {
    const f = res.filters || {}, ds = DATASETS[tpl.dataset];
    const branch = f.branch_id ? db.get('SELECT name FROM branches WHERE id = ?', f.branch_id)?.name ?? `#${f.branch_id}` : null;
    const groups = (tpl.group_by || []).map(k => ds.columns[k]?.label ?? k).join(', ');
    return reportPdf.make(fail, { title: tpl.name, clinic: reportPdf.clinicName(db, ctx), user: by, truncated: res.truncated,
      filters: [['Tập dữ liệu', ds.label], ['Từ ngày', f.from], ['Đến ngày', f.to], ['Chi nhánh', branch], ['Khu vực', f.region_id ? `#${f.region_id}` : null], ['Trạng thái', f.status], ['Nhóm theo', groups]],
      sections: [{ columns: res.columns.map(c => ({ key: c.key, label: c.label, type: MONEY_COLS.has(c.key) ? 'money' : undefined })), rows: res.rows }] });
  };
  const csvOf = (res) => toCsv(res.columns.map(c => c.label), res.rows.map(x => res.columns.map(c => x[c.key])));
  const htmlOf = (title, res) => `<!doctype html><html lang="vi"><head><meta charset="utf-8"><title>${escHtml(title)}</title><style>body{font-family:sans-serif}table{border-collapse:collapse}th,td{border:1px solid #999;padding:4px 8px;text-align:left}</style></head><body>
<h2>${escHtml(title)}</h2><p>Kỳ: ${escHtml(res.filters.from ?? '')} → ${escHtml(res.filters.to ?? '')}. Số dòng: ${res.rows.length}${res.truncated ? ` (cắt ở ${MAX_ROWS} dòng)` : ''}.</p>
<table><thead><tr>${res.columns.map(c => `<th>${escHtml(c.label)}</th>`).join('')}</tr></thead><tbody>${res.rows.map(x => `<tr>${res.columns.map(c => `<td>${escHtml(x[c.key])}</td>`).join('')}</tr>`).join('')}</tbody></table></body></html>`;

  const tplView = (t) => ({ id: t.id, name: t.name, dataset: t.dataset, dataset_label: DATASETS[t.dataset]?.label ?? t.dataset, columns: JSON.parse(t.columns || '[]'), group_by: JSON.parse(t.group_by || '[]'),
    filters: JSON.parse(t.filters || '{}'), shared: t.shared, active: t.active, owner_id: t.owner_id, owner: t.owner ?? undefined, created_at: t.created_at, updated_at: t.updated_at });
  const tplFor = (q, id) => {
    const t = db.get('SELECT * FROM adm_report_templates WHERE id = ?', Number(id)) || fail(404, 'Không thấy mẫu báo cáo');
    if (t.owner_id !== q.user.id && !(t.shared && t.active)) fail(404, 'Không thấy mẫu báo cáo');   // mẫu riêng của người khác: coi như không tồn tại
    return t;
  };
  r.get('/api/adm/report-datasets', MGR, (q) => Object.entries(DATASETS).filter(([, d]) => dsAllowed(q.user, d)).map(([key, d]) =>
    ({ key, label: d.label, filters: d.filters, groupable: d.groupable, columns: Object.entries(d.columns).map(([k, c]) => ({ key: k, label: c.label, measure: c.measure ?? null })), periods: PERIODS })));
  r.get('/api/adm/report-templates', MGR, (q) => db.all(`SELECT t.*, u.full_name AS owner FROM adm_report_templates t LEFT JOIN users u ON u.id = t.owner_id
    WHERE t.owner_id = ? OR (t.shared = 1 AND t.active = 1) ORDER BY t.id DESC LIMIT 500`, q.user.id).map(tplView));
  r.post('/api/adm/report-templates', MGR, (q) => {
    const t = cleanTemplate(q.user, q.body);
    const { id } = db.run('INSERT INTO adm_report_templates(name, dataset, columns, group_by, filters, shared, owner_id) VALUES (?,?,?,?,?,?,?)',
      t.name, t.dataset, JSON.stringify(t.columns), JSON.stringify(t.group_by), JSON.stringify(t.filters), t.shared, q.user.id);
    q.audit('create', 'report_template', id, { dataset: t.dataset, shared: t.shared }); return { id };
  });
  r.put('/api/adm/report-templates/:id', MGR, (q) => {
    const old = db.get('SELECT * FROM adm_report_templates WHERE id = ?', Number(q.params.id)) || fail(404, 'Không thấy mẫu báo cáo');
    if (old.owner_id !== q.user.id) fail(old.shared ? 403 : 404, old.shared ? 'Chỉ người tạo mới sửa được mẫu' : 'Không thấy mẫu báo cáo');
    const t = cleanTemplate(q.user, q.body, old), active = q.body.active === undefined ? old.active : (q.body.active ? 1 : 0);
    db.run('UPDATE adm_report_templates SET name = ?, dataset = ?, columns = ?, group_by = ?, filters = ?, shared = ?, active = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
      t.name, t.dataset, JSON.stringify(t.columns), JSON.stringify(t.group_by), JSON.stringify(t.filters), t.shared, active, old.id);
    q.audit('update', 'report_template', old.id, { shared: t.shared, active }); return { ok: true };
  });
  const runTemplate = (q) => {
    const t = tplFor(q, q.params.id), tpl = { ...tplView(t) };
    if (!t.active) fail(409, 'Mẫu đã ngừng dùng');
    const over = {}; for (const k of ['from', 'to', 'period']) { const x = q.body[k] ?? q.query[k]; if (x) over[k] = x; }
    const res = runDataset(viewerOf(q), tpl, over, q.legal), fmt = q.query.format ?? q.body.format, csv = fmt === 'csv', isPdf = fmt === 'pdf';
    const buf = isPdf ? pdfOf(q.user, tpl, res) : null;   // quá 5.000 dòng: lỗi 413, không ghi audit xuất
    q.audit(csv || isPdf ? 'export' : 'read', 'report_template', t.id, { dataset: t.dataset, rows: res.rows.length, format: isPdf ? 'pdf' : csv ? 'csv' : 'json' });
    if (csv) return send(q, csvOf(res), 'text/csv; charset=utf-8', `bao-cao-${t.id}.csv`);
    if (isPdf) return send(q, buf, 'application/pdf', `bao-cao-${t.id}.pdf`);
    return { template: { id: t.id, name: t.name, dataset: t.dataset }, generated_at: new Date().toISOString(), ...res };
  };
  r.post('/api/adm/report-templates/:id/run', MGR, runTemplate);
  r.get('/api/adm/report-templates/:id/run', MGR, runTemplate);   // GET để trình duyệt tải CSV trực tiếp

  // ---------- Lịch gửi báo cáo ----------
  const schedView = (s) => ({ id: s.id, template_id: s.template_id, template: s.template ?? undefined, frequency: s.frequency, hour: s.hour, weekday: s.weekday, day: s.day,
    recipients: JSON.parse(s.recipients), format: s.format, active: s.active, created_by: s.created_by, last_run_key: s.last_run_key, last_run_at: s.last_run_at });
  function cleanSchedule(q, b, old) {
    const o = old ? { ...old, recipients: JSON.parse(old.recipients) } : {};
    const tid = Number(b.template_id ?? o.template_id), tpl = tplFor(q, tid);
    const frequency = b.frequency ?? o.frequency, hour = Number(b.hour ?? o.hour), format = b.format ?? o.format ?? 'csv';
    if (!['daily', 'weekly', 'monthly'].includes(frequency)) fail(400, 'frequency phải là daily, weekly hoặc monthly');
    if (!Number.isInteger(hour) || hour < 0 || hour > 23) fail(400, 'hour phải từ 0 đến 23');
    if (!['csv', 'html', 'pdf'].includes(format)) fail(400, 'format phải là csv, html hoặc pdf');
    let weekday = null, day = null;
    if (frequency === 'weekly') { weekday = Number(b.weekday ?? o.weekday); if (!Number.isInteger(weekday) || weekday < 0 || weekday > 6) fail(400, 'weekday phải từ 0 (Chủ nhật) đến 6'); }
    if (frequency === 'monthly') { day = Number(b.day ?? o.day); if (!Number.isInteger(day) || day < 1 || day > 28) fail(400, 'day phải từ 1 đến 28'); }
    const rec = b.recipients ?? o.recipients;
    if (!Array.isArray(rec) || !rec.length || rec.length > 50) fail(400, 'recipients phải là mảng 1-50 mã người dùng');
    const ids = [...new Set(rec.map(Number))];
    for (const id of ids) { const u = Number.isInteger(id) && db.get("SELECT 1 FROM users WHERE id = ? AND active = 1 AND kind <> 'partner'", id); if (!u) fail(400, `Người nhận không hợp lệ: ${id}`); }
    return { template_id: tpl.id, frequency, hour, weekday, day, recipients: ids, format };
  }
  const canSched = (q, s) => q.user.isOwner || s.created_by === q.user.id;
  function latestSlot(s, now) {
    const at = (y, m, d) => new Date(y, m, d, s.hour, 0, 0, 0), y = now.getFullYear(), m = now.getMonth(), d = now.getDate();
    if (s.frequency === 'daily') { const t = at(y, m, d); return t > now ? at(y, m, d - 1) : t; }
    if (s.frequency === 'weekly') { const back = (now.getDay() - s.weekday + 7) % 7; let t = at(y, m, d - back); if (t > now) t = at(y, m, d - back - 7); return t; }
    const t = at(y, m, s.day); return t > now ? at(y, m - 1, s.day) : t;
  }
  const slotKey = (s, slot) => `${s.frequency[0]}:${localDate(slot)}`;
  function runSchedule(q, s, key, legal) {
    const t = db.get('SELECT * FROM adm_report_templates WHERE id = ?', s.template_id), tpl = t && tplView(t), results = [];
    const rec = (userId, status, reason, rows, body, fname, email, subject) => {
      const res = db.tx(() => {
        const ins = db.run('INSERT OR IGNORE INTO adm_report_runs(schedule_id, template_id, period_key, recipient_id, status, reason, rows, format) VALUES (?,?,?,?,?,?,?,?)', s.id, s.template_id, key, userId, status, reason, rows, s.format);
        if (ins.changes && status === 'ok') db.run('INSERT INTO adm_report_outbox(run_id, to_user_id, to_email, subject, format, filename, body, status, expires_at) VALUES (?,?,?,?,?,?,?,?,?)',
          ins.id, userId, email, subject, s.format, fname, db.crypto.encField(body), email ? 'queued' : 'no_address', new Date(Date.now() + FILE_KEEP_DAYS * 86400e3).toISOString());   // tệp luôn mã hóa khi lưu (có thể chứa dữ liệu cá nhân)
        return ins;
      });
      if (res.changes) results.push({ user_id: userId, status, reason, rows });
      return res;
    };
    for (const uid of JSON.parse(s.recipients)) {
      const u = db.get('SELECT id, username, full_name, roles, branch_id, kind, partner_type, active, expires_at, email FROM users WHERE id = ?', uid);
      if (!t || !t.active) { rec(uid, 'skipped', 'Mẫu báo cáo đã ngừng dùng', null); continue; }
      if (!u || !u.active) { rec(uid, 'skipped', 'Tài khoản không còn hoạt động', null); continue; }
      if (u.kind === 'partner') { rec(uid, 'skipped', 'Tài khoản đối tác không nhận báo cáo nội bộ', null); continue; }
      if (u.expires_at && u.expires_at <= new Date().toISOString()) { rec(uid, 'skipped', 'Tài khoản đã hết hạn', null); continue; }
      let roles = rolesOf(u); if (u.kind === 'owner') roles = [...new Set(['owner', 'admin', ...roles])];
      const viewer = { ...u, roles, isOwner: u.kind === 'owner' }, v = { user: viewer, scope: ctx.scopeOf(viewer) };   // phạm vi dữ liệu của CHÍNH người nhận
      if (!dsAllowed(viewer, DATASETS[t.dataset])) { rec(uid, 'skipped', 'Người nhận không có quyền với tập dữ liệu này', null); continue; }
      try {
        const res = runDataset(v, tpl, {}, legal);
        // PDF lưu dạng base64 trong cùng cột body (mã hóa như CSV/HTML); đọc lại ở /api/adm/report-runs/:id/file
        const body = s.format === 'html' ? htmlOf(t.name, res) : s.format === 'pdf' ? pdfOf(viewer, tpl, res, { full_name: `${u.full_name} (theo lịch)` }).toString('base64') : csvOf(res);
        const r2 = rec(uid, 'ok', null, res.rows.length, body, `bao-cao-${t.id}-${key.replace(':', '-')}.${s.format}`, u.email || null, `[Báo cáo] ${t.name} (${key.slice(2)})`);
        if (r2.changes) { q.audit('export', 'report_run', r2.id, { schedule_id: s.id, recipient_id: uid, dataset: t.dataset, rows: res.rows.length }); notifyReady(r2.id, u, t.name); }
      } catch (e) { rec(uid, 'error', String(e.message || e).slice(0, 300), null); }
    }
    db.run('UPDATE adm_report_schedules SET last_run_key = ?, last_run_at = CURRENT_TIMESTAMP WHERE id = ?', key, s.id);
    return results;
  }
  function runDue(q, now, legal) {
    const out = { now: now.toISOString(), checked: 0, due: 0, schedules: [] };
    for (const s of db.all('SELECT * FROM adm_report_schedules WHERE active = 1 ORDER BY id')) {
      out.checked++;
      const slot = latestSlot(s, now), key = slotKey(s, slot);
      const created = s.created_at ? parseUtc(s.created_at) : 0;
      if (now - slot >= SCHEDULE_GRACE_MS || slot.getTime() <= created || s.last_run_key === key) continue;
      out.due++;
      out.schedules.push({ schedule_id: s.id, period_key: key, recipients: runSchedule(q, s, key, legal) });
    }
    if (out.due) q.audit('run', 'report_schedule', null, { due: out.due });
    return out;
  }
  // ---- Email report_ready (Đợt 9, QL-20 / KT-28): chỉ tên báo cáo + đường dẫn mở trong phần mềm (cần đăng nhập, đúng quyền); KHÔNG kèm số liệu, tên bệnh nhân.
  const sysAudit = (action, entity, id, detail) => { try { db.run('INSERT INTO audit_log(action, entity, entity_id, detail) VALUES (?,?,?,?)', action, entity, id == null ? null : String(id), JSON.stringify(detail ?? null)); } catch { /* nhật ký lỗi không được làm hỏng việc chính */ } };
  const ORIGIN = /^https:\/\/[A-Za-z0-9.-]+(:\d{1,5})?$/;
  const reportLink = (runId) => {
    const origin = [cfgSetting('reception.public_url'), process.env.PUBLIC_URL].map(x => String(x || '').trim().replace(/\/+$/, '')).find(x => ORIGIN.test(x)) ?? '';
    return `${origin}/quan-ly#adm_reports?run=${runId}`;   // không có địa chỉ công khai https thì dùng đường dẫn tương đối (mẫu thư chỉ nhận https:// hoặc /...)
  };
  function cfgSetting(k) { return db.get('SELECT value FROM settings WHERE key = ?', k)?.value; }
  function notifyReady(runId, u, name) {
    const mail = ctx.platform?.services?.email;
    if (!mail || !u.email) return;
    const set = (st) => db.run('UPDATE adm_report_outbox SET status = ? WHERE run_id = ?', st, runId);
    try {
      mail.send({ to: u.email, template: 'report_ready', vars: { report: name, clinic: cfgSetting('clinic_name') || ctx.tenant?.name || 'Phòng khám', link: reportLink(runId) } },
        { tenant: ctx.tenant?.code ?? ctx.platform?.code, ref: `report:${runId}` });
      set('sent');
    } catch { set('failed'); }   // cổng email chưa cấu hình / quá hạn mức: báo cáo vẫn nằm trong phần mềm
  }
  const purgeFiles = () => db.run("UPDATE adm_report_outbox SET body = '' WHERE body <> '' AND expires_at IS NOT NULL AND expires_at < ?", new Date().toISOString()).changes;
  ctx.services.reports = {   // nền tảng gọi định kỳ (platform/modules/sched.js)
    runDue(now = new Date()) {
      const legal = typeof ctx.legal?.get === 'function' ? ctx.legal.get() : ctx.legal;
      const purged = purgeFiles();
      return { ...runDue({ audit: sysAudit, legal }, now, legal), purged };
    },
  };
  const viewerOfUser = (u) => { let roles = rolesOf(u); if (u.isOwner || u.kind === 'owner') roles = [...new Set(['owner', 'admin', ...roles])]; return { ...u, roles }; };
  // Danh sách báo cáo đã tạo sẵn của CHÍNH người dùng (không có số liệu), còn hạn và còn quyền với tập dữ liệu.
  r.get('/api/adm/report-runs/mine', r.ANY, (q) => {
    purgeFiles();
    const me = viewerOfUser(q.user);
    return db.all(`SELECT o.run_id AS id, t.name AS report, t.dataset, ru.period_key, o.format, o.filename, o.created_at, o.expires_at, length(o.body) > 0 AS ready
      FROM adm_report_outbox o JOIN adm_report_runs ru ON ru.id = o.run_id JOIN adm_report_templates t ON t.id = ru.template_id
      WHERE o.to_user_id = ? AND o.expires_at IS NOT NULL AND o.expires_at >= ? ORDER BY o.id DESC LIMIT 100`, q.user.id, new Date().toISOString())
      .filter(x => DATASETS[x.dataset] && dsAllowed(me, DATASETS[x.dataset])).map(({ dataset, ...x }) => ({ ...x, ready: !!x.ready }));
  });
  r.get('/api/adm/report-runs/:id/file', r.ANY, (q) => {
    const id = Number(q.params.id);
    const o = Number.isInteger(id) && db.get('SELECT o.*, ru.template_id FROM adm_report_outbox o JOIN adm_report_runs ru ON ru.id = o.run_id WHERE o.run_id = ?', id);
    if (!o || o.to_user_id !== q.user.id) fail(404, 'Không thấy báo cáo');   // chỉ người nhận; không lộ báo cáo của người khác
    if (!o.body || (o.expires_at && o.expires_at < new Date().toISOString())) fail(410, `Tệp báo cáo đã hết hạn (lưu ${FILE_KEEP_DAYS} ngày). Hãy chạy lại báo cáo từ mục Báo cáo tùy biến.`);
    const t = db.get('SELECT * FROM adm_report_templates WHERE id = ?', o.template_id);
    if (!t || !t.active || !DATASETS[t.dataset] || !dsAllowed(viewerOfUser(q.user), DATASETS[t.dataset])) fail(403, 'Bạn không còn quyền xem báo cáo này');
    q.audit('export', 'report_run', id, { download: true, dataset: t.dataset });
    if (o.format === 'pdf') return q.file(Buffer.from(o.body, 'base64'), 'application/pdf', o.filename);
    return q.file(o.body, o.format === 'html' ? 'text/html; charset=utf-8' : 'text/csv; charset=utf-8', o.filename);
  });
  const parseNow = (x) => {
    if (x == null || x === '') return new Date();
    if (!/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2})?$/.test(String(x))) fail(400, 'now phải có dạng YYYY-MM-DDTHH:mm (giờ địa phương)');
    const d = new Date(String(x).replace(' ', 'T')); if (Number.isNaN(d.getTime())) fail(400, 'now không hợp lệ'); return d;
  };
  r.post('/api/adm/report-schedules', MGR, (q) => {
    const s = cleanSchedule(q, q.body);
    const { id } = db.run('INSERT INTO adm_report_schedules(template_id, frequency, hour, weekday, day, recipients, format, created_by) VALUES (?,?,?,?,?,?,?,?)',
      s.template_id, s.frequency, s.hour, s.weekday, s.day, JSON.stringify(s.recipients), s.format, q.user.id);
    q.audit('create', 'report_schedule', id, { template_id: s.template_id, frequency: s.frequency, recipients: s.recipients.length }); return { id };
  });
  r.get('/api/adm/report-schedules', MGR, (q) => {
    // B-17: GET chỉ đọc. Lịch đến hạn do platform/modules/sched.js chạy mỗi 5 phút; chạy tay dùng POST /api/adm/report-schedules/run-due.
    return { items: db.all(`SELECT s.*, t.name AS template FROM adm_report_schedules s JOIN adm_report_templates t ON t.id = s.template_id
      WHERE (? = 1 OR s.created_by = ?) ORDER BY s.id DESC LIMIT 500`, q.user.isOwner ? 1 : 0, q.user.id).map(schedView),
      note: 'Email là hàng đợi giả lập (adm_report_outbox): cần đăng ký SMTP/nhà cung cấp email. Tệp báo cáo theo lịch (CSV, HTML hoặc PDF) lưu trong phần mềm 30 ngày, chỉ người nhận tải.' };
  });
  r.put('/api/adm/report-schedules/:id', MGR, (q) => {
    const old = db.get('SELECT * FROM adm_report_schedules WHERE id = ?', Number(q.params.id)) || fail(404, 'Không thấy lịch');
    if (!canSched(q, old)) fail(403, 'Chỉ người tạo lịch (hoặc chủ phòng khám) mới sửa được');
    const s = cleanSchedule(q, q.body, old), active = q.body.active === undefined ? old.active : (q.body.active ? 1 : 0);
    db.run('UPDATE adm_report_schedules SET template_id = ?, frequency = ?, hour = ?, weekday = ?, day = ?, recipients = ?, format = ?, active = ? WHERE id = ?',
      s.template_id, s.frequency, s.hour, s.weekday, s.day, JSON.stringify(s.recipients), s.format, active, old.id);
    q.audit('update', 'report_schedule', old.id, { frequency: s.frequency, active }); return { ok: true };
  });
  r.del('/api/adm/report-schedules/:id', MGR, (q) => {   // ngừng lịch, giữ lịch sử chạy
    const old = db.get('SELECT * FROM adm_report_schedules WHERE id = ?', Number(q.params.id)) || fail(404, 'Không thấy lịch');
    if (!canSched(q, old)) fail(403, 'Chỉ người tạo lịch (hoặc chủ phòng khám) mới ngừng được');
    db.run('UPDATE adm_report_schedules SET active = 0 WHERE id = ?', old.id);
    q.audit('deactivate', 'report_schedule', old.id); return { ok: true };
  });
  r.get('/api/adm/report-schedules/:id/runs', MGR, (q) => {
    const s = db.get('SELECT * FROM adm_report_schedules WHERE id = ?', Number(q.params.id)) || fail(404, 'Không thấy lịch');
    if (!canSched(q, s)) fail(403, 'Không có quyền xem lịch này');
    return db.all(`SELECT ru.id, ru.period_key, ru.recipient_id, u.full_name AS recipient, ru.status, ru.reason, ru.rows, ru.format, ru.created_at, o.status AS mail_status, o.to_email
      FROM adm_report_runs ru LEFT JOIN users u ON u.id = ru.recipient_id LEFT JOIN adm_report_outbox o ON o.run_id = ru.id WHERE ru.schedule_id = ? ORDER BY ru.id DESC LIMIT 200`, s.id);
  });
  r.post('/api/adm/report-schedules/run-due', MGR, (q) => {
    const asked = q.body.now ?? q.query.now;
    if (asked && !q.user.isOwner) fail(403, 'Chỉ chủ phòng khám được đặt tham số now (để kiểm thử)');
    return runDue(q, parseNow(asked), q.legal);
  });

  // ================= QL-35 Giám sát an ninh =================
  const SEC = (legal) => ({
    readThreshold: Number(legal?.security?.bulk_read_threshold) || 50,        // đọc NHIỀU HƠN số này hồ sơ khác nhau
    windowMin: Number(legal?.security?.window_minutes) || 10,
    exportRows: Number(legal?.security?.export_rows_threshold) || 1000,
    exportCount: Number(legal?.security?.export_count_threshold) || 5,
    failThreshold: Number(legal?.security?.login_fail_threshold) || 5,
  });
  const READ_ACTIONS = ['read', 'view', 'view_national_id', 'view_photo', 'open'];
  const RECORD_ENTITIES = ['patient', 'patient_record', 'encounter', 'clinical_encounter', 'record', 'medical_record'];
  // Tìm các cụm trong cửa sổ trượt: trả về cụm đầu tiên đủ ngưỡng rồi bắt đầu lại sau cụm (không báo trùng cùng một đợt).
  function bursts(events, windowMs, minCount, keyOf) {
    const out = []; let i = 0, uniq = 0; const cnt = new Map();
    for (let j = 0; j < events.length; j++) {
      const k = keyOf(events[j], j); cnt.set(k, (cnt.get(k) || 0) + 1); if (cnt.get(k) === 1) uniq++;
      while (events[j].t - events[i].t > windowMs) { const ki = keyOf(events[i], i); cnt.set(ki, cnt.get(ki) - 1); if (cnt.get(ki) === 0) { cnt.delete(ki); uniq--; } i++; }
      if (uniq >= minCount) { out.push({ start: events[i].t, end: events[j].t, count: uniq }); cnt.clear(); uniq = 0; i = j + 1; }
    }
    return out;
  }
  const exportRows = (detail) => {
    let d; try { d = JSON.parse(detail); } catch { return 0; }
    if (!d || typeof d !== 'object') return 0;
    return Math.max(0, ...['rows', 'row_count', 'count', 'total', 'n', 'records'].map(k => Number(d[k]) || 0));
  };
  function scan(legal, hours = 24) {
    const c = SEC(legal), win = c.windowMin * 60e3, since = utcStamp(Date.now() - hours * 3600e3), created = [];
    const emit = (kind, subject, who, b, count, message, detail, severity = 'high') => {
      const key = `${kind}:${subject}:${new Date(b.start).toISOString().slice(0, 16)}`;
      const ins = db.run('INSERT OR IGNORE INTO adm_security_events(kind, severity, user_id, username, ip, window_start, window_end, count, message, detail, dedupe_key) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
        kind, severity, who.user_id ?? null, who.username ?? null, who.ip ?? null, new Date(b.start).toISOString(), new Date(b.end).toISOString(), count, message, JSON.stringify(detail), key);
      if (ins.changes) { created.push({ id: ins.id, kind, user_id: who.user_id ?? null, count }); H.alert(`security_${kind}`, message, { severity, dedupe: `sec:${key}` }); }
    };
    const group = (rows, f) => { const m = new Map(); for (const x of rows) { const k = f(x); if (k == null) continue; (m.get(k) ?? m.set(k, []).get(k)).push({ ...x, t: parseUtc(x.at) }); } return m; };
    // (a) đọc hàng loạt hồ sơ bệnh nhân
    const reads = db.all(`SELECT id, at, user_id, username, ip, entity_id FROM audit_log WHERE at >= ? AND user_id IS NOT NULL AND entity_id IS NOT NULL
      AND action IN (${READ_ACTIONS.map(() => '?').join(',')}) AND entity IN (${RECORD_ENTITIES.map(() => '?').join(',')}) ORDER BY at, id`, since, ...READ_ACTIONS, ...RECORD_ENTITIES);
    for (const [uid, ev] of group(reads, x => x.user_id))
      for (const b of bursts(ev, win, c.readThreshold + 1, e => e.entity_id))
        emit('bulk_read', uid, { user_id: uid, username: ev[0].username, ip: ev[0].ip }, b, b.count, `Người dùng ${ev[0].username} đọc ${b.count} hồ sơ bệnh nhân khác nhau trong ${c.windowMin} phút (ngưỡng > ${c.readThreshold})`, { window_minutes: c.windowMin, distinct_records: b.count });
    // (b) xuất dữ liệu lớn hoặc xuất dồn dập
    const exps = db.all("SELECT id, at, user_id, username, ip, entity, detail FROM audit_log WHERE at >= ? AND user_id IS NOT NULL AND action LIKE '%export%' ORDER BY at, id", since);
    for (const [uid, ev] of group(exps, x => x.user_id)) {
      for (const e of ev) { const n = exportRows(e.detail); if (n >= c.exportRows) emit('bulk_export', `${uid}:rows:${e.id}`, { user_id: uid, username: e.username, ip: e.ip }, { start: e.t, end: e.t }, n, `Người dùng ${e.username} xuất ${n} bản ghi (${e.entity}) trong một lần (ngưỡng ≥ ${c.exportRows})`, { entity: e.entity, rows: n }); }
      for (const b of bursts(ev, win, c.exportCount, (_e, i) => i)) emit('bulk_export', `${uid}:freq`, { user_id: uid, username: ev[0].username, ip: ev[0].ip }, b, b.count, `Người dùng ${ev[0].username} xuất dữ liệu ${b.count} lần trong ${c.windowMin} phút (ngưỡng ≥ ${c.exportCount})`, { window_minutes: c.windowMin, exports: b.count });
    }
    // (c) đăng nhập sai nhiều lần theo IP hoặc theo tài khoản
    const fails = db.all("SELECT id, at, ip, entity_id FROM audit_log WHERE at >= ? AND action = 'login_failed' ORDER BY at, id", since);
    for (const [ip, ev] of group(fails, x => x.ip || null))
      for (const b of bursts(ev, win, c.failThreshold, (_e, i) => i)) emit('login_failed', `ip:${ip}`, { ip }, b, b.count, `${b.count} lần đăng nhập sai từ IP ${ip} trong ${c.windowMin} phút`, { by: 'ip', ip, window_minutes: c.windowMin }, 'medium');
    for (const [uid, ev] of group(fails, x => x.entity_id || null)) {
      const u = db.get('SELECT id, username FROM users WHERE id = ?', Number(uid)); if (!u) continue;
      for (const b of bursts(ev, win, c.failThreshold, (_e, i) => i)) emit('login_failed', `user:${uid}`, { user_id: u.id, username: u.username }, b, b.count, `${b.count} lần đăng nhập sai vào tài khoản ${u.username} trong ${c.windowMin} phút`, { by: 'account', window_minutes: c.windowMin }, 'medium');
    }
    // (d) chủ/quản trị đăng nhập từ IP chưa từng thấy (chỉ khi tài khoản đã có lịch sử đăng nhập từ IP khác)
    for (const x of db.all(`SELECT a.id, a.at, a.user_id, a.username, a.ip FROM audit_log a JOIN users u ON u.id = a.user_id
      WHERE a.at >= ? AND a.action = 'login' AND a.ip IS NOT NULL AND (u.kind = 'owner' OR (',' || u.roles || ',') LIKE '%,admin,%') ORDER BY a.at, a.id`, since)) {
      const seen = db.get("SELECT 1 FROM audit_log WHERE action = 'login' AND user_id = ? AND ip = ? AND (at < ? OR (at = ? AND id < ?))", x.user_id, x.ip, x.at, x.at, x.id);
      const any = db.get("SELECT 1 FROM audit_log WHERE action = 'login' AND user_id = ? AND (at < ? OR (at = ? AND id < ?))", x.user_id, x.at, x.at, x.id);
      if (!seen && any) emit('admin_new_ip', `${x.user_id}:${x.ip}`, { user_id: x.user_id, username: x.username, ip: x.ip }, { start: parseUtc(x.at), end: parseUtc(x.at) }, 1, `Tài khoản quản trị ${x.username} đăng nhập từ IP chưa từng thấy: ${x.ip}`, { ip: x.ip }, 'medium');
    }
    db.run('INSERT INTO adm_security_scans(created) VALUES (?)', created.length);
    return created;
  }
  const visibleEvent = (q, e) => q.user.isOwner || (e.user_id != null && q.scope.canAdminBranch(e.user_branch ?? 1));
  const evRows = (q, status) => db.all(`SELECT e.*, u.full_name, u.branch_id AS user_branch FROM adm_security_events e LEFT JOIN users u ON u.id = e.user_id
    WHERE (? IS NULL OR e.status = ?) ORDER BY e.id DESC LIMIT 500`, status, status).filter(e => visibleEvent(q, e)).map(({ user_branch, ...e }) => ({ ...e, detail: e.detail ? JSON.parse(e.detail) : null }));
  r.post('/api/adm/security/scan', ['admin'], (q) => {
    const hours = Math.min(Math.max(Number(q.body.hours) || 24, 1), 168), created = scan(q.legal, hours);
    q.audit('scan', 'security', null, { hours, created: created.length });
    return { created: created.length, events: created, hours };
  });
  r.get('/api/adm/security/events', ['admin'], (q) => {
    const status = ['open', 'resolved'].includes(q.query.status) ? q.query.status : null;
    const last = db.get('SELECT at FROM adm_security_scans ORDER BY id DESC LIMIT 1');
    let scanned = false;
    if (!last || Date.now() - parseUtc(last.at) >= 60e3) { scan(q.legal); scanned = true; }   // quét tự động, không quá 1 lần/phút
    q.audit('read', 'security_events', null, { status });
    return { auto_scanned: scanned, items: evRows(q, status) };
  });
  r.post('/api/adm/security/events/:id/resolve', ['admin'], (q) => {
    const e = db.get('SELECT e.*, u.branch_id AS user_branch FROM adm_security_events e LEFT JOIN users u ON u.id = e.user_id WHERE e.id = ?', Number(q.params.id)) || fail(404, 'Không thấy sự kiện');
    if (!visibleEvent(q, e)) fail(403, 'Sự kiện nằm ngoài khu vực bạn quản trị');
    const note = String(q.body.note || '').trim();
    if (!note) fail(400, 'Cần ghi chú xử lý');
    if (e.status !== 'open') fail(409, 'Sự kiện đã được xử lý');
    db.run("UPDATE adm_security_events SET status = 'resolved', resolved_by = ?, resolved_at = CURRENT_TIMESTAMP, resolve_note = ? WHERE id = ?", q.user.id, note.slice(0, 500), e.id);
    q.audit('resolve', 'security_event', e.id, { kind: e.kind }); return { ok: true };
  });
  r.get('/api/adm/security/2fa-report', ['admin'], (q) => {
    const rows = db.all("SELECT id, username, full_name, roles, branch_id, kind, partner_type, active, totp_enabled FROM users WHERE active = 1 ORDER BY id")
      .filter(u => q.user.isOwner || q.scope.canAdminBranch(u.branch_id || 1)).map(u => {
        const roles = rolesOf(u), reasons = [];
        if (u.kind === 'owner') reasons.push('Chủ phòng khám');
        if (roles.includes('admin')) reasons.push('Quản trị');
        if (u.kind === 'partner' && u.partner_type === 'buyer') reasons.push('Đối tác mua thuốc');
        if (roles.includes('doctor')) reasons.push('Bác sĩ kê đơn');
        return { id: u.id, username: u.username, full_name: u.full_name, roles, kind: u.kind, partner_type: u.partner_type, branch_id: u.branch_id, totp_enabled: u.totp_enabled ? 1 : 0, required: reasons.length > 0, reasons,
          core_enforced: u.kind === 'owner' || roles.includes('admin') || (u.kind === 'partner' && u.partner_type === 'buyer') };
      });
    const without = rows.filter(u => !u.totp_enabled);
    q.audit('read', 'security_2fa_report', null, { without: without.length });
    return { total_accounts: rows.length, enabled: rows.length - without.length, without_2fa: without, required_without_2fa: without.filter(u => u.required).length,
      require_2fa_setting: db.get("SELECT value FROM settings WHERE key = 'security.require_2fa'")?.value === '1',
      note: 'Bắt buộc 2FA theo QL-21: chủ, vai trò quản trị, đối tác mua thuốc, bác sĩ kê đơn. Lõi hiện chỉ cưỡng chế cho chủ, quản trị, đối tác mua thuốc (khi bật security.require_2fa hoặc chạy production); bác sĩ mới là cờ báo cáo.' };
  });
}

module.exports = { migrate, routes };
