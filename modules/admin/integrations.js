// Phần mở rộng module admin: tích hợp BHYT (QL-31), máy xét nghiệm (QL-32), API mở + webhook (QL-33), đa ngôn ngữ (QL-27).
// Mọi tích hợp bên ngoài là adapter MOCK (không gọi mạng): cần đăng ký với nhà cung cấp/cơ quan trước khi chạy thật.
// Bí mật (khóa API, khóa thiết bị) chỉ lưu băm SHA-256; secret webhook lưu mã hóa (ctx.crypto). Không ghi log giá trị bí mật.
// Hạn chế lõi: q chưa có q.headers, nên khóa đọc từ header (Authorization: Bearer, X-Device-Key) nếu lõi cung cấp q.headers,
// nếu không thì đọc từ query (?access_token=, ?device_key=). Xem docs/modules/admin.md, mục đề xuất sửa lõi.
const runtime = require('../../core/runtime');
const crypto = require('node:crypto');

const sha = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
const safeEq = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };
const pad = (n) => String(n).padStart(2, '0');
const nowLocal = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
const isoAfterMin = (m) => new Date(Date.now() + m * 60e3).toISOString();
const tableExists = (db, n) => !!db.get("SELECT 1 FROM sqlite_master WHERE type IN ('table','view') AND name = ?", n);
const json = (s, d) => { try { return JSON.parse(s); } catch { return d; } };
const xe = (v) => String(v ?? '').replace(/[<>&"']/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' }[c]));

// ---------- QL-27: bỏ dấu, từ điển ----------
// Dùng chung: tìm kiếm không phân biệt dấu tiếng Việt.
function fold(text) {
  return String(text ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').normalize('NFC');
}
const FORMATS = { date: 'dd/MM/yyyy', datetime: 'dd/MM/yyyy HH:mm', decimal_separator: ',', thousands_separator: '.', currency: 'VND', currency_symbol: '₫', currency_decimals: 0, example_number: '1.234.567,89' };
// Từ điển tiếng Anh gói sẵn: nhãn menu và nhãn phổ biến. Bản ghi đè lưu ở adm_i18n.
const EN = {
  'menu.adm_dashboard': 'Overview', 'menu.adm_regions': 'Regions', 'menu.adm_links': 'Region links', 'menu.adm_users': 'Users',
  'menu.adm_permissions': 'Permissions', 'menu.adm_branches': 'Branches', 'menu.adm_audit': 'Audit log', 'menu.adm_reports': 'Admin reports',
  'menu.adm_security': 'Security', 'menu.adm_privacy': 'Personal data', 'menu.adm_integrations': 'Integrations', 'menu.adm_settings': 'Settings',
  'menu.adm_backup': 'Backup', 'menu.patients': 'Patients', 'menu.register': 'Registration', 'menu.appointments': 'Appointments', 'menu.queue': 'Queue',
  'menu.followups': 'Follow-ups', 'menu.clin_exam': 'Examination', 'menu.clin_lab': 'Laboratory', 'menu.clin_records': 'Medical records',
  'menu.ph_stock': 'Pharmacy stock', 'menu.ph_dispense': 'Dispensing', 'menu.fin_billing': 'Billing', 'menu.fin_invoices': 'Invoices',
  'menu.crm_customers': 'Customers', 'menu.crm_campaigns': 'Campaigns', 'menu.hr_employees': 'Employees', 'menu.hr_payroll': 'Payroll',
  'common.save': 'Save', 'common.cancel': 'Cancel', 'common.delete': 'Delete', 'common.edit': 'Edit', 'common.add': 'Add', 'common.search': 'Search',
  'common.close': 'Close', 'common.confirm': 'Confirm', 'common.print': 'Print', 'common.export': 'Export', 'common.status': 'Status', 'common.date': 'Date',
  'common.name': 'Name', 'common.phone': 'Phone', 'common.address': 'Address', 'common.total': 'Total', 'common.amount': 'Amount', 'common.note': 'Note',
  'common.yes': 'Yes', 'common.no': 'No', 'common.active': 'Active', 'common.inactive': 'Inactive', 'common.loading': 'Loading...', 'common.empty': 'No data',
  'patient.full_name': 'Full name', 'patient.dob': 'Date of birth', 'patient.gender': 'Gender', 'patient.code': 'Patient code', 'patient.insurance': 'Health insurance',
  'visit.reason': 'Reason for visit', 'visit.doctor': 'Doctor', 'visit.diagnosis': 'Diagnosis', 'visit.prescription': 'Prescription',
};
const LANG_RE = /^[a-z]{2,3}(-[A-Za-z]{2,4})?$/;
const KEY_RE = /^[\w.\-]{1,80}$/;

function parseCsv(text) {   // key,text ; hỗ trợ ngoặc kép
  const rows = []; let row = [], cell = '', inQ = false;
  const s = String(text).replace(/^\uFEFF/, '');
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (inQ) { if (c === '"') { if (s[i + 1] === '"') { cell += '"'; i++; } else inQ = false; } else cell += c; }
    else if (c === '"') inQ = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && s[i + 1] === '\n') i++; row.push(cell); cell = ''; if (row.some(x => x !== '')) rows.push(row); row = []; }
    else cell += c;
  }
  row.push(cell); if (row.some(x => x !== '')) rows.push(row);
  return rows;
}

// ---------- QL-31: thẻ BHYT ----------
// Cấu trúc 15 ký tự theo Quyết định 1666/QĐ-BHXH (cần pháp chế/BHXH đối chiếu, CHƯA xác minh): 2 chữ mã đối tượng + 1 số mức hưởng (1-5)
// + 2 số mã tỉnh cấp thẻ + 10 số mã số BHXH. Bảng mức hưởng mặc định bên dưới; ghi đè bằng q.legal.bhyt.benefit_levels (docs/legal-keys/admin.json).
const CARD_RE = /^([A-Z]{2})([1-5])(\d{2})(\d{10})$/;
const DEFAULT_BENEFIT = { 1: 100, 2: 100, 3: 95, 4: 80, 5: 100 };
const ICD_RE = /^[A-Z]\d{2}(\.\d{1,2})?$/;
const normCard = (s) => String(s ?? '').toUpperCase().replace(/[\s\-]/g, '');
const ymdhm = (iso) => String(iso ?? '').replace(/[-T: ]/g, '').slice(0, 12);
const ymd = (iso) => String(iso ?? '').replace(/-/g, '').slice(0, 8);

// ---------- QL-32: HL7 / ASTM ----------
function unescHl7(s) { return String(s ?? '').replace(/\\F\\/g, '|').replace(/\\S\\/g, '^').replace(/\\T\\/g, '&').replace(/\\R\\/g, '~').replace(/\\E\\/g, '\\'); }
const numOf = (x) => { if (x === null || x === undefined || x === '') return null; const n = Number(String(x).trim().replace(',', '.')); return Number.isFinite(n) ? n : null; };
function flagOf(value, m, given) {
  const n = numOf(value);
  if (n === null) return ['A', 'L', 'H', 'LL', 'HH'].includes(String(given).toUpperCase()) ? String(given).toUpperCase() : 'N';
  if (m.crit_low != null && n < m.crit_low) return 'LL';
  if (m.crit_high != null && n > m.crit_high) return 'HH';
  if (m.ref_low != null && n < m.ref_low) return 'L';
  if (m.ref_high != null && n > m.ref_high) return 'H';
  return 'N';
}
function rangeOf(s) { const m = /^\s*(-?[\d.,]+)\s*-\s*(-?[\d.,]+)\s*$/.exec(String(s ?? '')); return m ? { low: numOf(m[1]), high: numOf(m[2]) } : { low: null, high: null }; }
// Trả { protocol, control_id, sample_code, obx: [{code, name, value, unit, ref_low, ref_high, flag}] } hoặc ném Error.
function parseLabMessage(raw) {
  const text = String(raw ?? '').trim();
  const lines = text.split(/\r\n|\r|\n/).map(l => l.trim()).filter(Boolean);
  if (!lines.length) throw new Error('Thông điệp rỗng');
  if (lines[0].startsWith('MSH|')) {
    const out = { protocol: 'hl7', control_id: null, sample_code: null, obx: [] };
    for (const l of lines) {
      const f = l.split('|'), seg = f[0];
      if (seg === 'MSH') {
        if (!/^ORU/.test(f[8] || '')) throw new Error('Chỉ nhận ORU^R01');
        out.control_id = f[9] || null;
      } else if (seg === 'OBR') out.sample_code = unescHl7((f[3] || '').split('^')[0] || (f[2] || '').split('^')[0]) || out.sample_code;
      else if (seg === 'OBX') {
        const id = (f[3] || '').split('^');
        out.obx.push({ code: unescHl7(id[0]), name: unescHl7(id[1] || id[0]), value: unescHl7(f[5]), unit: unescHl7((f[6] || '').split('^')[0]) || null,
          range: rangeOf(f[7]), given: f[8] || '' });
      }
    }
    if (!out.obx.length) throw new Error('Thiếu đoạn OBX');
    return out;
  }
  if (lines[0].startsWith('H|')) {
    const out = { protocol: 'astm', control_id: null, sample_code: null, obx: [] };
    for (const l of lines) {
      const f = l.split('|'), t = f[0];
      if (t === 'H') out.control_id = f[2] ? String(f[2]) : null;
      else if (t === 'O') out.sample_code = (f[2] || f[3] || '').split('^')[0] || out.sample_code;
      else if (t === 'R') {
        const parts = (f[2] || '').split('^').filter(Boolean), code = parts[parts.length - 1];
        if (code) out.obx.push({ code, name: code, value: f[3] ?? '', unit: f[4] || null, range: rangeOf(f[5]), given: f[6] || '' });
      }
    }
    if (!out.obx.length) throw new Error('Thiếu bản ghi R');
    return out;
  }
  throw new Error('Không nhận dạng được HL7/ASTM');
}
// Thông điệp chỉ định gửi máy (ORM^O01, mock). Không tự gửi qua mạng.
function buildOrm({ sample_code, patient_code, full_name, dob, gender, tests = [], control_id }) {
  const e = (s) => String(s ?? '').replace(/\\/g, '\\E\\').replace(/\|/g, '\\F\\').replace(/\^/g, '\\S\\').replace(/&/g, '\\T\\');
  const ts = ymdhm(nowLocal()) + '00';
  const seg = [`MSH|^~\\&|CLINIC|LAB|DEVICE|LAB|${ts}||ORM^O01|${e(control_id || crypto.randomUUID().slice(0, 12))}|P|2.5`,
    `PID|1||${e(patient_code)}||${e(full_name)}||${ymd(dob)}|${gender === 'male' ? 'M' : gender === 'female' ? 'F' : 'O'}`];
  tests.forEach((t, i) => seg.push(`ORC|NW|${e(sample_code)}`, `OBR|${i + 1}|${e(sample_code)}||${e(t.code)}^${e(t.name)}`));
  return seg.join('\r');
}

// ---------- QL-33: API mở ----------
const SCOPES = { 'appointments.read': 'Đọc lịch hẹn (không kèm họ tên)', 'invoices.read': 'Đọc hóa đơn đã phát hành (không kèm người mua)', 'results.read': 'Đọc trạng thái kết quả cận lâm sàng (không kèm nội dung)', 'patients.lookup': 'Tra cứu bệnh nhân theo SĐT (dữ liệu tối thiểu)' };
const EVENTS = ['appointment.created', 'payment.received', 'result.ready'];
const maskName = (n) => String(n ?? '').split(/\s+/).filter(Boolean).map(w => w[0] + '***').join(' ');

function openapi(base = '') {
  const sec = [{ bearerAuth: [] }];
  const common = { 401: { description: 'Thiếu/sai/hết hạn/bị thu hồi khóa' }, 402: { description: 'Gói thuê bao chưa có tính năng api' }, 403: { description: 'Khóa thiếu phạm vi' }, 429: { description: 'Vượt giới hạn tốc độ; xem retry_after (giây)' } };
  const q = (name, desc, req = false) => ({ name, in: 'query', required: req, description: desc, schema: { type: 'string' } });
  return {
    openapi: '3.0.3', info: { title: 'API mở của phòng khám', version: 'v1', description: 'Dữ liệu tối thiểu cho đối tác. Xác thực: Authorization: Bearer ck_... (hoặc ?access_token= khi hệ thống chưa chuyển tiếp header). Giới hạn tốc độ theo từng khóa trong cửa sổ 60 giây.' },
    servers: [{ url: base || '/' }],
    components: { securitySchemes: { bearerAuth: { type: 'http', scheme: 'bearer', description: 'Khóa dạng ck_<ngẫu nhiên>, cấp một lần bởi chủ phòng khám' } },
      schemas: {
        Error: { type: 'object', properties: { error: { type: 'string' } } },
        Appointment: { type: 'object', properties: { code: { type: 'string' }, start_at: { type: 'string' }, end_at: { type: 'string' }, status: { type: 'string' }, branch_id: { type: 'integer' } } },
        Invoice: { type: 'object', properties: { symbol: { type: 'string' }, number: { type: 'integer' }, total: { type: 'integer', description: 'VND' }, state: { type: 'string' }, issued_at: { type: 'string' } } },
        Result: { type: 'object', properties: { visit_code: { type: 'string' }, service_code: { type: 'string' }, service_name: { type: 'string' }, status: { type: 'string' }, result_at: { type: 'string' } } },
        PatientLookup: { type: 'object', properties: { found: { type: 'boolean' }, patient_code: { type: 'string' }, display_name: { type: 'string', description: 'Đã che' } } },
        WebhookEvent: { type: 'object', properties: { id: { type: 'string' }, event: { type: 'string', enum: EVENTS }, created_at: { type: 'string' }, data: { type: 'object' } } },
      } },
    paths: {
      '/api/open/v1/openapi.json': { get: { summary: 'Tài liệu OpenAPI', responses: { 200: { description: 'OpenAPI 3' } } } },
      '/api/open/v1/appointments': { get: { summary: 'Danh sách lịch hẹn', security: sec, 'x-scope': 'appointments.read', parameters: [q('from', 'Từ ngày YYYY-MM-DD'), q('to', 'Đến ngày YYYY-MM-DD'), q('status', 'Trạng thái'), q('limit', 'Tối đa 200')],
        responses: { 200: { description: 'OK', content: { 'application/json': { schema: { type: 'array', items: { $ref: '#/components/schemas/Appointment' } } } } }, ...common } } },
      '/api/open/v1/patients/lookup': { get: { summary: 'Tra cứu theo SĐT', security: sec, 'x-scope': 'patients.lookup', parameters: [q('phone', 'Số điện thoại', true)],
        responses: { 200: { description: 'OK', content: { 'application/json': { schema: { $ref: '#/components/schemas/PatientLookup' } } } }, ...common } } },
      '/api/open/v1/invoices': { get: { summary: 'Hóa đơn đã phát hành', security: sec, 'x-scope': 'invoices.read', parameters: [q('from', 'Từ ngày'), q('to', 'Đến ngày'), q('limit', 'Tối đa 200')],
        responses: { 200: { description: 'OK', content: { 'application/json': { schema: { type: 'array', items: { $ref: '#/components/schemas/Invoice' } } } } }, ...common } } },
      '/api/open/v1/results': { get: { summary: 'Trạng thái kết quả cận lâm sàng', security: sec, 'x-scope': 'results.read', parameters: [q('visit_code', 'Mã lượt khám', true)],
        responses: { 200: { description: 'OK', content: { 'application/json': { schema: { type: 'array', items: { $ref: '#/components/schemas/Result' } } } } }, ...common } } },
    },
    webhooks: Object.fromEntries(EVENTS.map(ev => [ev, { post: { summary: `Sự kiện ${ev}`, description: 'Header X-Clinic-Signature: t=<unix>,v1=<hex HMAC-SHA256 của "<t>.<thân>" bằng secret webhook>. Thử lại có backoff 1,2,4,8 phút, tối đa 5 lần.', requestBody: { content: { 'application/json': { schema: { $ref: '#/components/schemas/WebhookEvent' } } } }, responses: { 200: { description: 'Đối tác trả 2xx' } } } }])),
  };
}

function migrate(db) {
  db.exec(`
  CREATE TABLE IF NOT EXISTS adm_bhyt_claims(
    id INTEGER PRIMARY KEY, visit_id INTEGER NOT NULL UNIQUE REFERENCES visits(id),
    status TEXT NOT NULL DEFAULT 'draft',      -- draft | submitted | accepted | rejected | resubmitted
    xml TEXT, errors TEXT, reject_reason TEXT, history TEXT, total INTEGER DEFAULT 0,
    created_by INTEGER, created_at TEXT DEFAULT CURRENT_TIMESTAMP, updated_at TEXT);
  CREATE TABLE IF NOT EXISTS adm_lis_devices(
    id INTEGER PRIMARY KEY, name TEXT NOT NULL, protocol TEXT NOT NULL, key_hash TEXT NOT NULL UNIQUE, key_prefix TEXT,
    branch_id INTEGER DEFAULT 1, active INTEGER NOT NULL DEFAULT 1, last_seen TEXT, offline_alerted_at TEXT, created_by INTEGER, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
  CREATE TABLE IF NOT EXISTS adm_lis_mapping(
    id INTEGER PRIMARY KEY, device_id INTEGER NOT NULL REFERENCES adm_lis_devices(id), device_code TEXT NOT NULL, test_code TEXT, test_name TEXT, unit TEXT,
    ref_low REAL, ref_high REAL, crit_low REAL, crit_high REAL, UNIQUE(device_id, device_code));
  CREATE TABLE IF NOT EXISTS adm_lis_messages(
    id INTEGER PRIMARY KEY, device_id INTEGER NOT NULL REFERENCES adm_lis_devices(id), direction TEXT NOT NULL DEFAULT 'in',   -- in | out
    protocol TEXT, status TEXT NOT NULL,       -- in: received | matched | unmatched | approved | error ; out: queued | mock-sent | error
    control_id TEXT, sample_code TEXT, lab_id INTEGER, raw TEXT, attempts INTEGER NOT NULL DEFAULT 0, next_attempt_at TEXT, error TEXT,
    approved_by INTEGER, approved_at TEXT, handoff TEXT, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
  CREATE UNIQUE INDEX IF NOT EXISTS ux_adm_lis_ctrl ON adm_lis_messages(device_id, control_id) WHERE control_id IS NOT NULL AND direction = 'in';
  CREATE TABLE IF NOT EXISTS adm_lis_results(
    id INTEGER PRIMARY KEY, message_id INTEGER NOT NULL REFERENCES adm_lis_messages(id), device_code TEXT, test_code TEXT, name TEXT, value TEXT, unit TEXT,
    ref_low REAL, ref_high REAL, crit_low REAL, crit_high REAL, flag TEXT DEFAULT 'N', approved INTEGER NOT NULL DEFAULT 0);
  CREATE TABLE IF NOT EXISTS adm_lis_alerts(
    id INTEGER PRIMARY KEY, kind TEXT NOT NULL, message_id INTEGER, device_id INTEGER, doctor_id INTEGER, message TEXT NOT NULL,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP, ack_at TEXT, ack_by INTEGER);
  CREATE TABLE IF NOT EXISTS adm_api_keys(
    id INTEGER PRIMARY KEY, name TEXT NOT NULL, prefix TEXT NOT NULL, key_hash TEXT NOT NULL UNIQUE, scopes TEXT NOT NULL, rate_limit INTEGER NOT NULL DEFAULT 60,
    expires_at TEXT, revoked_at TEXT, partner_id INTEGER, last_used_at TEXT, created_by INTEGER, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
  CREATE TABLE IF NOT EXISTS adm_api_calls(
    id INTEGER PRIMARY KEY, key_id INTEGER, method TEXT, path TEXT, status INTEGER, ms INTEGER, ip TEXT, at TEXT DEFAULT CURRENT_TIMESTAMP);
  CREATE INDEX IF NOT EXISTS ix_adm_api_calls ON adm_api_calls(key_id, at);
  CREATE TABLE IF NOT EXISTS adm_webhooks(
    id INTEGER PRIMARY KEY, url TEXT NOT NULL, secret TEXT NOT NULL, events TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1, created_by INTEGER, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
  CREATE TABLE IF NOT EXISTS adm_webhook_deliveries(
    id INTEGER PRIMARY KEY, webhook_id INTEGER NOT NULL REFERENCES adm_webhooks(id), event TEXT NOT NULL, body TEXT NOT NULL, ts INTEGER NOT NULL, signature TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',     -- pending | mock-sent | failed
    attempts INTEGER NOT NULL DEFAULT 0, next_attempt_at TEXT, last_error TEXT, created_at TEXT DEFAULT CURRENT_TIMESTAMP, sent_at TEXT);
  CREATE TABLE IF NOT EXISTS adm_i18n(lang TEXT NOT NULL, key TEXT NOT NULL, text TEXT NOT NULL, updated_by INTEGER, updated_at TEXT DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY(lang, key));
  `);
}

function routes(r, ctx, H) {
  const { db, fail } = ctx;
  const { MGR, alert } = H;
  const cfg = (k, d) => db.get('SELECT value FROM adm_config WHERE key = ?', k)?.value ?? d;
  const must = (c, status, msg) => { if (!c) fail(status, msg); };
  const hdr = (q, name, queryName) => { const v = q.headers?.[name]; return v ? String(v) : (q.query?.[queryName] ? String(q.query[queryName]) : ''); };
  const API = { feature: 'api' };
  const mask = (s) => (s ? '*'.repeat(Math.max(0, String(s).length - 4)) + String(s).slice(-4) : s);

  // ======================================================================
  // QL-27: Đa ngôn ngữ
  // ======================================================================
  r.get('/api/i18n/fold', r.ANY, (q) => ({ text: fold(q.query.text) }));
  r.get('/api/i18n/:lang', r.ANY, (q) => {
    const lang = q.params.lang;
    must(LANG_RE.test(lang), 400, 'Mã ngôn ngữ không hợp lệ');
    const over = db.all('SELECT key, text FROM adm_i18n WHERE lang = ?', lang);
    const base = lang.startsWith('en') ? EN : {};
    return { lang, source: lang === 'vi' ? 'vi (mặc định, văn bản gốc trong giao diện)' : lang.startsWith('en') ? 'en (gói sẵn)' : 'tệp dịch do chủ nhập', formats: FORMATS,
      dictionary: { ...base, ...Object.fromEntries(over.map(o => [o.key, o.text])) } };
  });
  r.get('/api/adm/i18n/:lang', ['owner'], (q) => {
    const lang = q.params.lang; must(LANG_RE.test(lang), 400, 'Mã ngôn ngữ không hợp lệ');
    const over = Object.fromEntries(db.all('SELECT key, text FROM adm_i18n WHERE lang = ?', lang).map(o => [o.key, o.text]));
    const base = lang.startsWith('en') ? EN : {};
    return [...new Set([...Object.keys(base), ...Object.keys(over)])].sort().map(k => ({ key: k, default: base[k] ?? null, override: over[k] ?? null }));
  });
  r.put('/api/adm/i18n/:lang', ['owner'], (q) => {
    const lang = q.params.lang; must(LANG_RE.test(lang), 400, 'Mã ngôn ngữ không hợp lệ');
    let entries = q.body.entries;
    if (q.body.csv !== undefined) { must(typeof q.body.csv === 'string' && q.body.csv.length <= 200000, 400, 'CSV không hợp lệ'); entries = Object.fromEntries(parseCsv(q.body.csv).filter(x => x.length >= 2 && x[0] !== 'key').map(x => [x[0].trim(), x.slice(1).join(',')])); }
    must(entries && typeof entries === 'object' && !Array.isArray(entries), 400, 'Cần entries (đối tượng khóa -> văn bản) hoặc csv');
    const list = Object.entries(entries); must(list.length <= 2000, 400, 'Tối đa 2000 mục mỗi lần');
    for (const [k, t] of list) { must(KEY_RE.test(k), 400, `Khóa không hợp lệ: ${String(k).slice(0, 40)}`); must(typeof t === 'string' && t.length <= 500, 400, `Văn bản của "${k}" quá dài hoặc sai kiểu`); }
    db.tx(() => { for (const [k, t] of list) {
      if (t === '') db.run('DELETE FROM adm_i18n WHERE lang = ? AND key = ?', lang, k);
      else db.run('INSERT INTO adm_i18n(lang, key, text, updated_by) VALUES (?,?,?,?) ON CONFLICT(lang, key) DO UPDATE SET text = excluded.text, updated_by = excluded.updated_by, updated_at = CURRENT_TIMESTAMP', lang, k, t, q.user.id);
    } });
    q.audit('update', 'adm_i18n', lang, { count: list.length }); return { ok: true, count: list.length };
  });

  // ======================================================================
  // QL-31: BHYT
  // ======================================================================
  const bhytMode = () => cfg('bhyt_mode', 'mock');
  const liveBhyt = () => { try { return ctx.liveIntegrations?.get(db, 'bhyt')?.enabled ? ctx.liveIntegrations : null; } catch { return null; } };
  const benefitTable = (q) => ({ ...DEFAULT_BENEFIT, ...(q.legal?.bhyt?.benefit_levels || {}) });
  const NOTE = 'Adapter mock: chưa gọi Cổng tiếp nhận của BHXH Việt Nam (cần đăng ký với cơ quan BHXH). Chỉ kiểm định dạng và đối chiếu hồ sơ nội bộ.';

  function parseCard(q, cardNo) {
    const card = normCard(cardNo), m = CARD_RE.exec(card);
    if (!m) return { card, ok: false };
    const lv = Number(m[2]);
    return { card, ok: true, object_code: m[1], benefit_level: lv, benefit_pct: benefitTable(q)[lv] ?? null, province_code: m[3] };
  }
  r.post('/api/adm/bhyt/check-card', ['cashier', 'receptionist', 'manager', 'admin'], async (q) => {
    const p = parseCard(q, q.body.card_no);
    const live = liveBhyt();
    q.audit('bhyt_check', 'bhyt_card', null, { card: mask(p.card), mode: live ? 'live' : 'mock' });
    if (live) {
      try {
        const out = await live.execute(db, 'bhyt', 'check_card', { card_no: p.card, full_name: q.body.full_name || null, dob: q.body.dob || null });
        const d = out.data || {}, m = out.mapped || {};
        return { valid: m.valid ?? d.valid ?? true, status: m.status ?? d.status ?? 'gateway', verified: true, card_no: p.card,
          benefit_pct: m.benefit_pct ?? d.benefit_pct ?? null, valid_from: m.valid_from ?? d.valid_from ?? null, valid_to: m.valid_to ?? d.valid_to ?? null,
          message: m.message ?? d.message ?? 'Đã kiểm tra qua cổng BHYT', mode: 'live' };
      } catch (e) { return { valid: false, status: 'gateway_error', card_no: p.card, message: e.message, mode: 'live' }; }
    }
    if (!p.ok) return { valid: false, status: 'invalid_format', card_no: p.card, message: 'Mã thẻ phải gồm 15 ký tự: 2 chữ (mã đối tượng) + 1 số mức hưởng (1-5) + 2 số mã tỉnh + 10 số mã BHXH.', mode: 'mock', note: NOTE };
    const pt = db.get('SELECT id, code, full_name, dob, insurance_from, insurance_to, branch_id FROM patients WHERE insurance_no = ? AND deleted_at IS NULL', p.card);
    const out = { valid: true, status: 'format_ok', verified: false, card_no: p.card, object_code: p.object_code, benefit_level: p.benefit_level, benefit_pct: p.benefit_pct, province_code: p.province_code,
      valid_from: null, valid_to: null, patient_code: null, history: [], mode: 'mock', note: NOTE, source: 'QĐ 1666/QĐ-BHXH (chưa xác minh)' };
    if (!pt || !q.scope.has(pt.branch_id, 'patients')) return out;
    out.patient_code = pt.code; out.valid_from = pt.insurance_from; out.valid_to = pt.insurance_to; out.verified = true; out.status = 'valid';
    const today = nowLocal().slice(0, 10);
    if (q.body.full_name && fold(q.body.full_name).toLowerCase().trim() !== fold(pt.full_name).toLowerCase().trim()) { out.valid = false; out.status = 'mismatch'; out.message = 'Họ tên không khớp hồ sơ.'; }
    else if (q.body.dob && pt.dob && String(q.body.dob).slice(0, 10) !== String(pt.dob).slice(0, 10)) { out.valid = false; out.status = 'mismatch'; out.message = 'Ngày sinh không khớp hồ sơ.'; }
    else if (pt.insurance_to && pt.insurance_to < today) { out.valid = false; out.status = 'expired'; out.message = `Thẻ hết hạn ngày ${pt.insurance_to}.`; }
    else if (pt.insurance_from && pt.insurance_from > today) { out.valid = false; out.status = 'not_yet_valid'; out.message = `Thẻ có hiệu lực từ ${pt.insurance_from}.`; }
    const since = new Date(); since.setFullYear(since.getFullYear() - 5);
    out.history = db.all("SELECT code, substr(registered_at,1,10) AS date, reason, status FROM visits WHERE patient_id = ? AND payer = 'bhyt' AND registered_at >= ? ORDER BY registered_at DESC LIMIT 100", pt.id, since.toISOString().slice(0, 10));
    out.history_note = 'Chỉ gồm các lượt khám BHYT tại phòng khám này (mock); lịch sử toàn quốc cần Cổng BHXH.';
    return out;
  });

  // ---- Hồ sơ giám định (bảng kê XML, đơn giản hóa theo QĐ 130/QĐ-BYT: XML1 tổng hợp, XML2 thuốc, XML3 dịch vụ)
  const CLAIM_ROLES = ['cashier', 'accountant', 'manager'];
  function claimData(q, visitId) {
    const v = db.get(`SELECT v.*, p.code AS patient_code, p.full_name, p.dob, p.gender, p.address, p.insurance_no, p.insurance_from, p.insurance_to
      FROM visits v JOIN patients p ON p.id = v.patient_id WHERE v.id = ?`, Number(visitId));
    must(v, 404, 'Không thấy lượt khám');
    must(q.scope.has(v.branch_id, 'records'), 403, 'Ngoài phạm vi khu vực');
    must(v.payer === 'bhyt', 400, 'Lượt khám không thuộc đối tượng BHYT');
    const rx = db.all('SELECT id, diagnosis_icd, issued_at FROM prescriptions WHERE visit_id = ? AND status <> \'cancelled\' ORDER BY id', v.id);
    const drugs = rx.length ? db.all(`SELECT i.id, d.code, d.name, COALESCE(i.unit, d.unit) AS unit, i.quantity, d.sale_price, rx.issued_at FROM prescription_items i
      JOIN drugs d ON d.id = i.drug_id JOIN prescriptions rx ON rx.id = i.prescription_id WHERE rx.visit_id = ? AND rx.status <> 'cancelled' ORDER BY i.id`, v.id) : [];
    const svcs = db.all(`SELECT vs.id, s.code, s.name, vs.quantity, vs.unit_price, vs.created_at FROM visit_services vs JOIN services s ON s.id = vs.service_id
      WHERE vs.visit_id = ? AND vs.status <> 'cancelled' ORDER BY vs.id`, v.id);
    return { v, icd: rx.map(x => x.diagnosis_icd).find(Boolean) || null, drugs, svcs };
  }
  function buildClaim(q, visitId) {
    const { v, icd, drugs, svcs } = claimData(q, visitId);
    const kcb = cfg('kcb_code', ''), errors = [];
    const err = (section, row, field, message) => errors.push({ section, row, field, message });
    const card = normCard(v.insurance_no);
    if (!kcb) err('XML1', null, 'MA_CSKCB', 'Thiếu mã cơ sở KCB (cấu hình kcb_code)');
    if (!CARD_RE.test(card)) err('XML1', null, 'MA_THE', 'Mã thẻ BHYT thiếu hoặc sai định dạng');
    if (!v.full_name) err('XML1', null, 'HO_TEN', 'Thiếu họ tên');
    if (!v.dob) err('XML1', null, 'NGAY_SINH', 'Thiếu ngày sinh');
    if (!v.insurance_from) err('XML1', null, 'GT_THE_TU', 'Thiếu ngày bắt đầu hiệu lực thẻ');
    if (!icd) err('XML1', null, 'MA_BENH', 'Thiếu mã bệnh ICD-10 (chưa có đơn thuốc có chẩn đoán)');
    else if (!ICD_RE.test(icd)) err('XML1', null, 'MA_BENH', `Mã ICD-10 không hợp lệ: ${icd}`);
    const lines2 = drugs.map((d, i) => {
      if (!d.code) err('XML2', i + 1, 'MA_THUOC', 'Thiếu mã thuốc');
      if (!(Number(d.quantity) > 0)) err('XML2', i + 1, 'SO_LUONG', 'Số lượng phải > 0');
      return { stt: i + 1, ma: d.code, ten: d.name, dvt: d.unit, sl: d.quantity, gia: d.sale_price || 0, tt: Math.round((d.quantity || 0) * (d.sale_price || 0)), ngay: d.issued_at };
    });
    const lines3 = svcs.map((s, i) => {
      if (!s.code) err('XML3', i + 1, 'MA_DICH_VU', 'Thiếu mã dịch vụ');
      if (!(Number(s.quantity) > 0)) err('XML3', i + 1, 'SO_LUONG', 'Số lượng phải > 0');
      return { stt: i + 1, ma: s.code, ten: s.name, sl: s.quantity, gia: s.unit_price, tt: s.quantity * s.unit_price, ngay: s.created_at };
    });
    if (!lines2.length && !lines3.length) err('XML3', null, 'MA_DICH_VU', 'Hồ sơ không có thuốc hoặc dịch vụ');
    const total = [...lines2, ...lines3].reduce((a, x) => a + x.tt, 0);
    const ngayRa = v.finished_at || v.registered_at;
    const x1 = `<XML1><MA_LK>${xe(v.code)}</MA_LK><MA_BN>${xe(v.patient_code)}</MA_BN><HO_TEN>${xe(v.full_name)}</HO_TEN><NGAY_SINH>${ymd(v.dob)}</NGAY_SINH>`
      + `<GIOI_TINH>${v.gender === 'male' ? 1 : v.gender === 'female' ? 2 : 3}</GIOI_TINH><MA_THE>${xe(card)}</MA_THE><MA_CSKCB>${xe(kcb)}</MA_CSKCB>`
      + `<GT_THE_TU>${ymd(v.insurance_from)}</GT_THE_TU><GT_THE_DEN>${ymd(v.insurance_to)}</GT_THE_DEN><MA_BENH>${xe(icd)}</MA_BENH>`
      + `<NGAY_VAO>${ymdhm(v.registered_at)}</NGAY_VAO><NGAY_RA>${ymdhm(ngayRa)}</NGAY_RA><T_TONGCHI>${total}</T_TONGCHI></XML1>`;
    const x2 = lines2.map(l => `<CHI_TIET_THUOC><MA_LK>${xe(v.code)}</MA_LK><STT>${l.stt}</STT><MA_THUOC>${xe(l.ma)}</MA_THUOC><TEN_THUOC>${xe(l.ten)}</TEN_THUOC><DON_VI_TINH>${xe(l.dvt)}</DON_VI_TINH><SO_LUONG>${l.sl}</SO_LUONG><DON_GIA>${l.gia}</DON_GIA><THANH_TIEN>${l.tt}</THANH_TIEN><NGAY_YL>${ymdhm(l.ngay)}</NGAY_YL></CHI_TIET_THUOC>`).join('');
    const x3 = lines3.map(l => `<CHI_TIET_DVKT><MA_LK>${xe(v.code)}</MA_LK><STT>${l.stt}</STT><MA_DICH_VU>${xe(l.ma)}</MA_DICH_VU><TEN_DICH_VU>${xe(l.ten)}</TEN_DICH_VU><SO_LUONG>${l.sl}</SO_LUONG><DON_GIA>${l.gia}</DON_GIA><THANH_TIEN>${l.tt}</THANH_TIEN><NGAY_YL>${ymdhm(l.ngay)}</NGAY_YL></CHI_TIET_DVKT>`).join('');
    const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<GIAMDINHHS><THONGTINHOSO><MACSKCB>${xe(kcb)}</MACSKCB><SOHOSO>1</SOHOSO><NOIDUNG>${x1}<DSACH_CHI_TIET_THUOC>${x2}</DSACH_CHI_TIET_THUOC><DSACH_CHI_TIET_DVKT>${x3}</DSACH_CHI_TIET_DVKT></NOIDUNG></THONGTINHOSO></GIAMDINHHS>\n`;
    return { v, xml, errors, total };
  }
  const claimShape = (c, full = false) => ({ id: c.id, visit_id: c.visit_id, visit_code: c.visit_code, patient_code: c.patient_code, status: c.status, total: c.total, reject_reason: c.reject_reason,
    errors: json(c.errors, []), updated_at: c.updated_at, ...(full ? { xml: c.xml, history: json(c.history, []) } : {}) });
  const CLAIM_SQL = 'SELECT c.*, v.code AS visit_code, v.branch_id, p.code AS patient_code FROM adm_bhyt_claims c JOIN visits v ON v.id = c.visit_id JOIN patients p ON p.id = v.patient_id';
  const claimGet = (q, id) => { const c = db.get(CLAIM_SQL + ' WHERE c.id = ?', Number(id)); must(c, 404, 'Không thấy hồ sơ giám định'); must(q.scope.has(c.branch_id, 'records'), 403, 'Ngoài phạm vi khu vực'); return c; };
  const pushHist = (c, q, action, note) => JSON.stringify([...json(c.history, []), { at: nowLocal(), by: q.user.username, action, note: note ?? null }]);

  r.post('/api/adm/bhyt/claims/build', CLAIM_ROLES, (q) => {
    const b = buildClaim(q, q.body.visit_id);
    const old = db.get('SELECT * FROM adm_bhyt_claims WHERE visit_id = ?', b.v.id);
    must(!old || ['draft', 'rejected'].includes(old.status), 409, 'Hồ sơ đã gửi/được chấp nhận; không dựng lại');
    const history = pushHist(old || {}, q, 'build', b.errors.length ? `${b.errors.length} lỗi lược đồ` : null);
    let id;
    if (old) { db.run("UPDATE adm_bhyt_claims SET xml = ?, errors = ?, total = ?, history = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?", b.xml, JSON.stringify(b.errors), b.total, history, old.id); id = old.id; }
    else id = db.run("INSERT INTO adm_bhyt_claims(visit_id, status, xml, errors, total, history, created_by, updated_at) VALUES (?,?,?,?,?,?,?,CURRENT_TIMESTAMP)", b.v.id, 'draft', b.xml, JSON.stringify(b.errors), b.total, history, q.user.id).id;
    q.audit('bhyt_claim_build', 'adm_bhyt_claim', id, { visit: b.v.code, errors: b.errors.length });
    return { id, status: old?.status ?? 'draft', ok: b.errors.length === 0, errors: b.errors, total: b.total };
  });
  // Cổng giả lập (quy tắc xác định): thẻ hết hạn tại ngày ra, hoặc tổng chi phí <= 0 thì từ chối.
  function mockGateway(v, total) {
    const ngayRa = String(v.finished_at || v.registered_at).slice(0, 10);
    if (!v.insurance_to) return 'Thẻ không có ngày hết hạn';
    if (v.insurance_to < ngayRa) return `Thẻ hết hạn ngày ${v.insurance_to}, trước ngày ra viện ${ngayRa}`;
    if (v.insurance_from > ngayRa) return `Thẻ chưa có hiệu lực tại ngày khám ${ngayRa}`;
    if (!(total > 0)) return 'Tổng chi phí không hợp lệ';
    return null;
  }
  async function sendClaim(q, id, action, from) {
    const c = claimGet(q, id);
    must(from.includes(c.status), 409, `Không thể ${action === 'submit' ? 'gửi' : 'gửi lại'} hồ sơ ở trạng thái ${c.status}`);
    const b = buildClaim(q, c.visit_id);   // dựng lại từ dữ liệu hiện tại (đã sửa lỗi)
    if (b.errors.length) {
      db.run('UPDATE adm_bhyt_claims SET xml = ?, errors = ?, total = ?, history = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?', b.xml, JSON.stringify(b.errors), b.total, pushHist(c, q, action + '_blocked', `${b.errors.length} lỗi lược đồ`), c.id);
      fail(422, 'Hồ sơ còn lỗi lược đồ, chưa gửi', { errors: b.errors });
    }
    const live = liveBhyt();
    let hist = pushHist(c, q, action === 'submit' ? 'submitted' : 'resubmitted');
    let status, reason, mode = 'mock', note = NOTE;
    if (live) {
      mode = 'live';
      let out;
      try {
        out = await live.execute(db, 'bhyt', 'submit', { claim_id: c.id, visit_code: b.v.code, total: b.total, xml: b.xml }, { headers: { 'Idempotency-Key': `bhyt-claim-${c.id}-${action}` } });
      } catch (e) {
        hist = JSON.stringify([...json(hist, []), { at: nowLocal(), by: 'cổng BHYT', action: 'gateway_error', note: String(e.message).slice(0, 300) }]);
        db.run('UPDATE adm_bhyt_claims SET xml = ?, errors = ?, total = ?, history = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?', b.xml, '[]', b.total, hist, c.id);
        fail(502, 'Cổng BHYT: ' + e.message);
      }
      const d = out.data || {}, m = out.mapped || {};
      const remote = String(m.status ?? d.status ?? (d.accepted === false ? 'rejected' : 'accepted')).toLowerCase();
      status = remote === 'accepted' || remote === 'success' ? 'accepted' : remote === 'rejected' || remote === 'error' ? 'rejected' : 'submitted';
      reason = m.message ?? d.message ?? d.reject_reason ?? null;
      note = 'Đã gửi tới cổng BHYT đã cấu hình';
      hist = JSON.stringify([...json(hist, []), { at: nowLocal(), by: 'cổng BHYT', action: status, note: reason }]);
    } else {
      // Cổng giả lập (quy tắc xác định): thẻ hết hạn tại ngày ra, hoặc tổng chi phí <= 0 thì từ chối.
      const ngayRa = String(b.v.finished_at || b.v.registered_at).slice(0, 10);
      reason = !b.v.insurance_to ? 'Thẻ không có ngày hết hạn' : b.v.insurance_to < ngayRa ? `Thẻ hết hạn ngày ${b.v.insurance_to}, trước ngày ra viện ${ngayRa}`
        : b.v.insurance_from > ngayRa ? `Thẻ chưa có hiệu lực tại ngày khám ${ngayRa}` : !(b.total > 0) ? 'Tổng chi phí không hợp lệ' : null;
      status = reason ? 'rejected' : 'accepted';
      hist = JSON.stringify([...json(hist, []), { at: nowLocal(), by: 'cổng giả lập', action: status, note: reason }]);
    }
    db.run('UPDATE adm_bhyt_claims SET xml = ?, errors = ?, total = ?, status = ?, reject_reason = ?, history = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?', b.xml, '[]', b.total, status, reason, hist, c.id);
    q.audit('bhyt_claim_' + action, 'adm_bhyt_claim', c.id, { status, reason, mode });
    return { id: c.id, status, reject_reason: reason, mode, note };
  }
  r.post('/api/adm/bhyt/claims/:id/submit', CLAIM_ROLES, (q) => sendClaim(q, q.params.id, 'submit', ['draft']));
  r.post('/api/adm/bhyt/claims/:id/resubmit', CLAIM_ROLES, (q) => sendClaim(q, q.params.id, 'resubmit', ['rejected']));
  r.get('/api/adm/bhyt/claims', CLAIM_ROLES, (q) => {
    const s = q.scope.sql('v.branch_id', 'records');
    const rows = db.all(CLAIM_SQL + ` WHERE ${s.sql} AND (? IS NULL OR c.status = ?) ORDER BY c.id DESC LIMIT 500`, ...s.params, q.query.status ?? null, q.query.status ?? null);
    const all = db.all(`SELECT c.status, COUNT(*) AS n FROM adm_bhyt_claims c JOIN visits v ON v.id = c.visit_id WHERE ${s.sql} GROUP BY c.status`, ...s.params);
    const n = (k) => all.find(x => x.status === k)?.n ?? 0, total = all.reduce((a, x) => a + x.n, 0), decided = n('accepted') + n('rejected');
    return { claims: rows.map(c => claimShape(c)), stats: { total, rejected: n('rejected'), accepted: n('accepted'), reject_rate: decided ? Math.round(n('rejected') / decided * 1000) / 10 : 0 } };
  });
  r.get('/api/adm/bhyt/claims/:id', CLAIM_ROLES, (q) => claimShape(claimGet(q, q.params.id), true));
  r.get('/api/adm/bhyt/claims/:id/xml', CLAIM_ROLES, (q) => {
    const c = claimGet(q, q.params.id); q.audit('export', 'adm_bhyt_claim', c.id);
    return q.file(c.xml || '', 'application/xml; charset=utf-8', `bangke-${c.visit_code}.xml`);
  });

  // ======================================================================
  // QL-32: Máy xét nghiệm (LIS). RS232/TCP thật và PACS/DICOM: cần thiết bị/đăng ký, chưa làm.
  // ======================================================================
  const LIS_ADMIN = ['admin', 'technician'];
  r.post('/api/adm/lis/devices', ['admin'], (q) => {
    const { name, protocol } = q.body;
    must(name && String(name).trim() && String(name).length <= 80, 400, 'Thiếu tên máy');
    must(['hl7', 'astm'].includes(protocol), 400, 'Giao thức phải là hl7 hoặc astm');
    const branch = Number(q.body.branch_id) || q.user.branch_id || 1;
    must(q.scope.has(branch, 'records'), 403, 'Ngoài phạm vi khu vực');
    const key = 'lk_' + crypto.randomBytes(24).toString('base64url');
    const id = db.run('INSERT INTO adm_lis_devices(name, protocol, key_hash, key_prefix, branch_id, created_by) VALUES (?,?,?,?,?,?)', String(name).trim(), protocol, sha(key), key.slice(0, 7), branch, q.user.id).id;
    q.audit('create', 'adm_lis_device', id, { name, protocol });
    return { id, key, note: 'Khóa chỉ hiện một lần. Cấu hình vào máy/bộ chuyển đổi (header X-Device-Key). Kết nối RS232/TCP thật cần thiết bị và bộ chuyển đổi.' };
  });
  r.get('/api/adm/lis/devices', LIS_ADMIN, (q) => {
    const s = q.scope.sql('branch_id', 'records');
    return db.all(`SELECT id, name, protocol, key_prefix, branch_id, active, last_seen, offline_alerted_at, created_at FROM adm_lis_devices WHERE ${s.sql} ORDER BY id`, ...s.params);
  });
  const device = (q, id) => { const d = db.get('SELECT * FROM adm_lis_devices WHERE id = ?', Number(id)); must(d, 404, 'Không thấy máy'); must(q.scope.has(d.branch_id, 'records'), 403, 'Ngoài phạm vi khu vực'); return d; };
  r.put('/api/adm/lis/devices/:id', ['admin'], (q) => {
    const d = device(q, q.params.id);
    db.run('UPDATE adm_lis_devices SET name = ?, active = ? WHERE id = ?', q.body.name ? String(q.body.name).slice(0, 80) : d.name, q.body.active === undefined ? d.active : (q.body.active ? 1 : 0), d.id);
    q.audit('update', 'adm_lis_device', d.id, { active: q.body.active }); return { ok: true };
  });
  r.put('/api/adm/lis/devices/:id/mapping', ['admin'], (q) => {
    const d = device(q, q.params.id), list = q.body.mapping;
    must(Array.isArray(list) && list.length <= 500, 400, 'mapping phải là mảng (tối đa 500)');
    db.tx(() => { for (const m of list) {
      must(m && m.device_code && String(m.device_code).length <= 40, 400, 'Thiếu device_code');
      for (const k of ['ref_low', 'ref_high', 'crit_low', 'crit_high']) must(m[k] == null || m[k] === '' || numOf(m[k]) !== null, 400, `${k} phải là số`);
      db.run(`INSERT INTO adm_lis_mapping(device_id, device_code, test_code, test_name, unit, ref_low, ref_high, crit_low, crit_high) VALUES (?,?,?,?,?,?,?,?,?)
        ON CONFLICT(device_id, device_code) DO UPDATE SET test_code = excluded.test_code, test_name = excluded.test_name, unit = excluded.unit, ref_low = excluded.ref_low, ref_high = excluded.ref_high, crit_low = excluded.crit_low, crit_high = excluded.crit_high`,
        d.id, String(m.device_code), m.test_code ?? null, m.test_name ?? null, m.unit ?? null, numOf(m.ref_low), numOf(m.ref_high), numOf(m.crit_low), numOf(m.crit_high));
    } });
    q.audit('update', 'adm_lis_mapping', d.id, { count: list.length }); return { ok: true, count: list.length };
  });
  r.get('/api/adm/lis/devices/:id/mapping', LIS_ADMIN, (q) => db.all('SELECT * FROM adm_lis_mapping WHERE device_id = ? ORDER BY device_code', device(q, q.params.id).id));

  const authDevice = (q) => {
    const key = hdr(q, 'x-device-key', 'device_key');
    const d = key ? db.get('SELECT * FROM adm_lis_devices WHERE key_hash = ?', sha(key)) : null;
    if (!d || !d.active) { q.audit('lis_auth_fail', 'adm_lis_device', null, { ip: q.ip }); fail(401, 'Khóa thiết bị không hợp lệ'); }
    return d;
  };
  // PUBLIC: máy/bộ chuyển đổi gửi kết quả. Thân JSON { message: "<HL7 ORU^R01 hoặc ASTM>" } (lõi chỉ nhận JSON, tối đa 32 KB).
  r.post('/api/adm/lis/ingest', r.PUBLIC, (q) => {
    const d = authDevice(q);
    db.run('UPDATE adm_lis_devices SET last_seen = ?, offline_alerted_at = NULL WHERE id = ?', new Date().toISOString(), d.id);
    const raw = q.body.message;
    must(typeof raw === 'string' && raw.length > 0 && raw.length <= 30000, 400, 'Thiếu message hoặc quá dài');
    let p;
    try { p = parseLabMessage(raw); if (p.protocol !== d.protocol) throw new Error(`Máy khai báo ${d.protocol}, nhận ${p.protocol}`); }
    catch (e) {
      const id = db.run("INSERT INTO adm_lis_messages(device_id, direction, protocol, status, raw, error) VALUES (?,?,?,?,?,?)", d.id, 'in', d.protocol, 'error', raw.slice(0, 4000), e.message).id;
      q.audit('lis_ingest_error', 'adm_lis_message', id, { error: e.message }); fail(400, 'Thông điệp không hợp lệ: ' + e.message);
    }
    if (p.control_id) { const dup = db.get("SELECT id, status FROM adm_lis_messages WHERE device_id = ? AND control_id = ? AND direction = 'in'", d.id, p.control_id); if (dup) return { id: dup.id, status: dup.status, duplicate: true }; }
    // Gắn mẫu bằng mã vạch (clinical_lab_orders.sample_code); không nhập tay.
    const lab = p.sample_code && tableExists(db, 'clinical_lab_orders') ? db.get(`SELECT l.id, l.stage, vs.ordered_by, vs.id AS vs_id, v.branch_id FROM clinical_lab_orders l
      JOIN visit_services vs ON vs.id = l.visit_service_id JOIN visits v ON v.id = vs.visit_id WHERE l.sample_code = ?`, p.sample_code) : null;
    const maps = Object.fromEntries(db.all('SELECT * FROM adm_lis_mapping WHERE device_id = ?', d.id).map(m => [m.device_code, m]));
    return db.tx(() => {
      const status = lab ? 'matched' : 'unmatched';
      const mid = db.run('INSERT INTO adm_lis_messages(device_id, direction, protocol, status, control_id, sample_code, lab_id, raw) VALUES (?,?,?,?,?,?,?,?)', d.id, 'in', p.protocol, status, p.control_id, p.sample_code, lab?.id ?? null, raw).id;
      const crit = [];
      for (const o of p.obx) {
        const m = maps[o.code] || {};
        const t = { ref_low: m.ref_low ?? o.range.low, ref_high: m.ref_high ?? o.range.high, crit_low: m.crit_low ?? null, crit_high: m.crit_high ?? null };
        const flag = flagOf(o.value, t, o.given);
        const rid = db.run('INSERT INTO adm_lis_results(message_id, device_code, test_code, name, value, unit, ref_low, ref_high, crit_low, crit_high, flag) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
          mid, o.code, m.test_code ?? null, m.test_name ?? o.name, String(o.value).slice(0, 200), m.unit ?? o.unit, t.ref_low, t.ref_high, t.crit_low, t.crit_high, flag).id;
        if (flag === 'LL' || flag === 'HH') crit.push({ rid, text: `${m.test_name ?? o.name} ${o.value}${o.unit ? ' ' + o.unit : ''}` });
      }
      for (const c of crit) {
        const msg = `Giá trị nguy kịch từ máy ${d.name}, mẫu ${p.sample_code ?? '(không rõ)'}: ${c.text}. Chờ kỹ thuật viên duyệt.`;
        db.run('INSERT INTO adm_lis_alerts(kind, message_id, device_id, doctor_id, message) VALUES (?,?,?,?,?)', 'critical', mid, d.id, lab?.ordered_by ?? null, msg);
        alert('lis_critical', msg, { severity: 'high', dedupe: `lis:${mid}:${c.rid}` });
      }
      q.audit('lis_ingest', 'adm_lis_message', mid, { device: d.id, sample: p.sample_code, status, results: p.obx.length, critical: crit.length });
      return { id: mid, status, results: p.obx.length, critical: crit.length, matched: !!lab, awaiting_approval: true };
    });
  });
  r.post('/api/adm/lis/heartbeat', r.PUBLIC, (q) => { const d = authDevice(q); db.run('UPDATE adm_lis_devices SET last_seen = ?, offline_alerted_at = NULL WHERE id = ?', new Date().toISOString(), d.id); return { ok: true }; });

  const MSG_ROLES = ['technician', 'doctor', 'admin'];
  r.get('/api/adm/lis/messages', MSG_ROLES, (q) => {
    const s = q.scope.sql('d.branch_id', 'records');
    const rows = db.all(`SELECT m.id, m.device_id, d.name AS device_name, m.direction, m.status, m.sample_code, m.attempts, m.next_attempt_at, m.error, m.created_at, m.approved_at, m.handoff
      FROM adm_lis_messages m JOIN adm_lis_devices d ON d.id = m.device_id WHERE ${s.sql} AND (? IS NULL OR m.status = ?) ORDER BY m.id DESC LIMIT 300`, ...s.params, q.query.status ?? null, q.query.status ?? null);
    return rows;
  });
  r.get('/api/adm/lis/messages/:id', MSG_ROLES, (q) => {
    const m = db.get('SELECT m.*, d.name AS device_name, d.branch_id FROM adm_lis_messages m JOIN adm_lis_devices d ON d.id = m.device_id WHERE m.id = ?', Number(q.params.id));
    must(m && q.scope.has(m.branch_id, 'records'), 404, 'Không thấy thông điệp');
    const results = db.all('SELECT * FROM adm_lis_results WHERE message_id = ? ORDER BY id', m.id).map(x => ({ ...x, abnormal: x.flag !== 'N', critical: x.flag === 'LL' || x.flag === 'HH' }));
    q.audit('view', 'adm_lis_message', m.id); return { ...m, results };
  });
  // Duyệt do NGƯỜI (kỹ thuật viên/bác sĩ), không bao giờ do thiết bị. Chuyển sang clinical ở trạng thái 'resulted' (đã nhập, chờ kỹ thuật viên
  // khác của clinical duyệt trả, có kiểm chứng chỉ hành nghề); không ghi thẳng 'approved' vào kết quả trả khách.
  r.post('/api/adm/lis/messages/:id/approve', ['technician', 'doctor'], (q) => {
    const m = db.get('SELECT m.*, d.branch_id FROM adm_lis_messages m JOIN adm_lis_devices d ON d.id = m.device_id WHERE m.id = ?', Number(q.params.id));
    must(m && m.direction === 'in' && q.scope.has(m.branch_id, 'records'), 404, 'Không thấy thông điệp kết quả');
    must(m.status === 'matched', 409, m.status === 'unmatched' ? 'Chưa gắn được mẫu bằng mã vạch; không nhập tay, cần chỉ định có mã mẫu trùng' : 'Thông điệp không ở trạng thái chờ duyệt');
    const results = db.all('SELECT * FROM adm_lis_results WHERE message_id = ? ORDER BY id', m.id);
    return db.tx(() => {
      let handoff = 'kept_in_adm_lis_results';
      const lab = m.lab_id ? db.get('SELECT * FROM clinical_lab_orders WHERE id = ?', m.lab_id) : null;
      if (lab && ['collected', 'in_progress', 'resulted'].includes(lab.stage)) {
        db.run('DELETE FROM clinical_lab_values WHERE lab_id = ?', lab.id);
        results.forEach((x, i) => db.run('INSERT INTO clinical_lab_values(lab_id, pos, name, value, unit, ref_low, ref_high, crit_low, crit_high, flag) VALUES (?,?,?,?,?,?,?,?,?,?)',
          lab.id, i, x.name || x.device_code, x.value, x.unit, x.ref_low, x.ref_high, x.crit_low, x.crit_high, x.flag));
        db.run("UPDATE clinical_lab_orders SET stage = 'resulted', entered_by = ?, entered_at = ?, critical = ? WHERE id = ?", q.user.id, nowLocal(), results.some(x => x.flag === 'LL' || x.flag === 'HH') ? 1 : 0, lab.id);
        handoff = 'clinical_resulted';
      }
      db.run('UPDATE adm_lis_results SET approved = 1 WHERE message_id = ?', m.id);
      db.run("UPDATE adm_lis_messages SET status = 'approved', approved_by = ?, approved_at = CURRENT_TIMESTAMP, handoff = ? WHERE id = ?", q.user.id, handoff, m.id);
      q.audit('lis_approve', 'adm_lis_message', m.id, { handoff, sample: m.sample_code });
      return { ok: true, handoff, note: handoff === 'clinical_resulted' ? 'Đã chuyển sang quy trình kỹ thuật viên của clinical (chờ duyệt trả).' : 'Giữ ở adm_lis_results (mẫu không còn ở trạng thái nhận được); đề xuất liên thông.' };
    });
  });
  r.get('/api/adm/lis/alerts', MSG_ROLES, (q) => {
    const doctorOnly = q.user.roles.includes('doctor') && !q.user.roles.some(x => ['technician', 'admin'].includes(x));
    return db.all(`SELECT * FROM adm_lis_alerts WHERE (? = 0 OR doctor_id = ?) AND (? = 0 OR ack_at IS NULL) ORDER BY id DESC LIMIT 200`, doctorOnly ? 1 : 0, q.user.id, q.query.open === '1' ? 1 : 0);
  });
  r.post('/api/adm/lis/alerts/:id/ack', MSG_ROLES, (q) => {
    must(db.run('UPDATE adm_lis_alerts SET ack_at = CURRENT_TIMESTAMP, ack_by = ? WHERE id = ? AND ack_at IS NULL', q.user.id, Number(q.params.id)).changes, 404, 'Không thấy cảnh báo chưa xử lý');
    q.audit('ack', 'adm_lis_alert', q.params.id); return { ok: true };
  });
  // Mất kết nối: so last_seen với ngưỡng (adm_config.lis_offline_minutes, mặc định 15).
  r.post('/api/adm/lis/devices/:id/heartbeat-check', LIS_ADMIN, (q) => {
    const d = device(q, q.params.id), limit = Number(cfg('lis_offline_minutes', 15)) || 15;
    const ageMin = d.last_seen ? (Date.now() - Date.parse(d.last_seen)) / 60e3 : null;
    const offline = ageMin === null || ageMin > limit;
    const out = { offline, last_seen: d.last_seen, age_minutes: ageMin === null ? null : Math.round(ageMin), threshold_minutes: limit, alerted: false, requeued: 0 };
    if (offline && !d.offline_alerted_at) {
      const msg = `Máy xét nghiệm "${d.name}" mất kết nối${d.last_seen ? ` từ ${d.last_seen}` : ' (chưa từng kết nối)'}; ngưỡng ${limit} phút.`;
      db.run('INSERT INTO adm_lis_alerts(kind, device_id, message) VALUES (?,?,?)', 'offline', d.id, msg);
      alert('lis_offline', msg, { severity: 'high', dedupe: `lisoff:${d.id}:${(d.last_seen || 'never')}` });
      db.run('UPDATE adm_lis_devices SET offline_alerted_at = CURRENT_TIMESTAMP WHERE id = ?', d.id); out.alerted = true;
    }
    if (offline) out.requeued = db.run("UPDATE adm_lis_messages SET status = 'queued', next_attempt_at = ? WHERE device_id = ? AND direction = 'out' AND status = 'mock-sent' AND created_at >= datetime('now', '-1 day')", isoAfterMin(1), d.id).changes;
    q.audit('lis_heartbeat_check', 'adm_lis_device', d.id, out); return out;
  });
  // Gửi chỉ định xuống máy (ORM^O01, mock). Hàng đợi gửi lại tăng dần 1, 2, 4, 8, 16 phút; sau 6 lần thì đánh dấu lỗi.
  r.post('/api/adm/lis/devices/:id/send-order', ['technician', 'admin'], (q) => {
    const d = device(q, q.params.id);
    must(tableExists(db, 'clinical_lab_orders'), 409, 'Chưa có module clinical');
    const l = db.get(`SELECT l.sample_code, s.code AS scode, s.name AS sname, p.code AS pcode, p.full_name, p.dob, p.gender, v.branch_id FROM clinical_lab_orders l JOIN visit_services vs ON vs.id = l.visit_service_id
      JOIN services s ON s.id = vs.service_id JOIN visits v ON v.id = vs.visit_id JOIN patients p ON p.id = v.patient_id WHERE l.sample_code = ?`, String(q.body.sample_code ?? ''));
    must(l && q.scope.has(l.branch_id, 'records'), 404, 'Không thấy mẫu (mã vạch)');
    const raw = buildOrm({ sample_code: l.sample_code, patient_code: l.pcode, full_name: l.full_name, dob: l.dob, gender: l.gender, tests: [{ code: l.scode, name: l.sname }] });
    const id = db.run("INSERT INTO adm_lis_messages(device_id, direction, protocol, status, sample_code, raw, next_attempt_at) VALUES (?,?,?,?,?,?,?)", d.id, 'out', d.protocol, 'queued', l.sample_code, raw, new Date().toISOString()).id;
    q.audit('lis_send_order', 'adm_lis_message', id, { sample: l.sample_code }); return { id, status: 'queued', message: raw.replace(/\r/g, '\n'), note: 'Mock: không truyền qua mạng; cần bộ chuyển đổi RS232/TCP và thiết bị thật.' };
  });
  r.post('/api/adm/lis/queue/run', LIS_ADMIN, (q) => {
    const due = db.all("SELECT m.*, d.last_seen FROM adm_lis_messages m JOIN adm_lis_devices d ON d.id = m.device_id WHERE m.direction = 'out' AND m.status = 'queued' AND m.next_attempt_at <= ? ORDER BY m.id LIMIT 100", new Date().toISOString());
    const limit = Number(cfg('lis_offline_minutes', 15)) || 15; let sent = 0, retry = 0, failed = 0;
    for (const m of due) {
      const online = m.last_seen && (Date.now() - Date.parse(m.last_seen)) / 60e3 <= limit;
      if (online) { db.run("UPDATE adm_lis_messages SET status = 'mock-sent', attempts = attempts + 1, error = NULL WHERE id = ?", m.id); sent++; }
      else if (m.attempts + 1 >= 6) { db.run("UPDATE adm_lis_messages SET status = 'error', attempts = attempts + 1, error = 'Máy không phản hồi sau 6 lần' WHERE id = ?", m.id); failed++; }
      else { db.run("UPDATE adm_lis_messages SET attempts = attempts + 1, next_attempt_at = ?, error = 'Máy mất kết nối' WHERE id = ?", isoAfterMin(2 ** m.attempts), m.id); retry++; }
    }
    q.audit('lis_queue_run', 'adm_lis_message', null, { sent, retry, failed }); return { sent, retry, failed };
  });

  // ======================================================================
  // QL-33: API mở + webhook (gói 'api'). Xác thực khóa tự kiểm trong handler (route PUBLIC của lõi), không cookie, không CSRF.
  // ======================================================================
  const hits = new Map();   // keyId -> [timestamp]; riêng từng phòng khám (tạo trong routes)
  const rlScope = runtime.scope;
  r.post('/api/adm/api-keys', ['owner'], (q) => {
    const { name } = q.body, scopes = q.body.scopes;
    must(name && String(name).trim() && String(name).length <= 80, 400, 'Thiếu tên khóa');
    must(Array.isArray(scopes) && scopes.length && scopes.every(s => SCOPES[s]), 400, `Phạm vi hợp lệ: ${Object.keys(SCOPES).join(', ')}`);
    const rate = q.body.rate_limit === undefined ? 60 : Number(q.body.rate_limit);
    must(Number.isInteger(rate) && rate >= 1 && rate <= 10000, 400, 'Giới hạn tốc độ 1-10000 lần/phút');
    must(!q.body.expires_at || !Number.isNaN(Date.parse(q.body.expires_at)), 400, 'Hạn dùng không hợp lệ');
    const key = 'ck_' + crypto.randomBytes(24).toString('base64url');
    const id = db.run('INSERT INTO adm_api_keys(name, prefix, key_hash, scopes, rate_limit, expires_at, partner_id, created_by) VALUES (?,?,?,?,?,?,?,?)',
      String(name).trim(), key.slice(0, 8), sha(key), JSON.stringify(scopes), rate, q.body.expires_at ?? null, q.body.partner_id ?? null, q.user.id).id;
    q.audit('create', 'adm_api_key', id, { name, scopes, rate });
    return { id, key, prefix: key.slice(0, 8), scopes, rate_limit: rate, note: 'Khóa chỉ hiện MỘT lần; hệ thống chỉ lưu băm SHA-256.' };
  }, API);
  r.get('/api/adm/api-keys', ['owner'], () => db.all('SELECT id, name, prefix, scopes, rate_limit, expires_at, revoked_at, partner_id, last_used_at, created_at FROM adm_api_keys ORDER BY id DESC')
    .map(k => ({ ...k, scopes: json(k.scopes, []) })), API);
  r.post('/api/adm/api-keys/:id/revoke', ['owner'], (q) => {
    must(db.run('UPDATE adm_api_keys SET revoked_at = CURRENT_TIMESTAMP WHERE id = ? AND revoked_at IS NULL', Number(q.params.id)).changes, 404, 'Không thấy khóa còn hiệu lực');
    hits.delete(Number(q.params.id)); q.audit('revoke', 'adm_api_key', q.params.id); return { ok: true };
  }, API);
  r.get('/api/adm/api-calls', ['owner'], (q) => db.all('SELECT c.*, k.name AS key_name FROM adm_api_calls c LEFT JOIN adm_api_keys k ON k.id = c.key_id WHERE (? IS NULL OR c.key_id = ?) ORDER BY c.id DESC LIMIT 200', q.query.key_id ?? null, q.query.key_id ?? null), API);
  r.get('/api/adm/api-scopes', ['owner'], () => ({ scopes: SCOPES, events: EVENTS }), API);

  const logCall = (q, key, path, status, t0) => db.run('INSERT INTO adm_api_calls(key_id, method, path, status, ms, ip) VALUES (?,?,?,?,?,?)', key?.id ?? null, 'GET', path, status, Date.now() - t0, q.ip);
  // Bọc route mở: xác thực khóa, phạm vi, hạn mức, nhật ký.
  const open = (scope, path, fn) => (q) => {
    const t0 = Date.now();
    const auth = hdr(q, 'authorization', 'access_token'), token = /^Bearer\s+(\S+)$/i.exec(auth)?.[1] || (auth && !/\s/.test(auth) ? auth : '');
    const key = token ? db.get('SELECT * FROM adm_api_keys WHERE key_hash = ?', sha(token)) : null;
    const nowIso = new Date().toISOString();
    const reject = (status, msg, extra) => { logCall(q, key, path, status, t0); fail(status, msg, extra); };
    if (!key || key.revoked_at || (key.expires_at && key.expires_at <= nowIso)) reject(401, 'Khóa API không hợp lệ, hết hạn hoặc đã bị thu hồi');
    if (!json(key.scopes, []).includes(scope)) reject(403, `Khóa thiếu phạm vi ${scope}`);
    if (runtime.shared) {   // nhiều tiến trình: đếm chung (core/shared.js)
      const ns = `rate|${rlScope}|api-key|60000`, k = String(key.id);
      if (runtime.shared.count(ns, k, 60e3) >= key.rate_limit) { const o = runtime.shared.oldest(ns, k, 60e3) ?? Date.now(); reject(429, 'Vượt giới hạn tốc độ', { retry_after: Math.max(1, Math.ceil((60e3 - (Date.now() - o)) / 1000)), limit_per_minute: key.rate_limit }); }
      runtime.shared.note(ns, k, 60e3);
    } else {
    const now = Date.now(), arr = (hits.get(key.id) || []).filter(t => now - t < 60e3);
    if (arr.length >= key.rate_limit) { hits.set(key.id, arr); const wait = Math.max(1, Math.ceil((60e3 - (now - arr[0])) / 1000)); reject(429, 'Vượt giới hạn tốc độ', { retry_after: wait, limit_per_minute: key.rate_limit }); }
    arr.push(now); hits.set(key.id, arr);
    }
    try { const out = fn(q, key); db.run('UPDATE adm_api_keys SET last_used_at = ? WHERE id = ?', nowIso, key.id); logCall(q, key, path, 200, t0); return out; }
    catch (e) { logCall(q, key, path, e.status || 500, t0); throw e; }
  };
  const lim = (q) => Math.min(200, Math.max(1, Number(q.query.limit) || 50));
  const dateOk = (s) => !s || /^\d{4}-\d{2}-\d{2}$/.test(s);
  r.get('/api/open/v1/openapi.json', r.PUBLIC, () => openapi(), API);
  r.get('/api/open/v1/appointments', r.PUBLIC, open('appointments.read', '/api/open/v1/appointments', (q) => {
    must(dateOk(q.query.from) && dateOk(q.query.to), 400, 'Ngày phải dạng YYYY-MM-DD');
    return db.all(`SELECT code, start_at, end_at, status, branch_id FROM appointments WHERE (? IS NULL OR substr(start_at,1,10) >= ?) AND (? IS NULL OR substr(start_at,1,10) <= ?)
      AND (? IS NULL OR status = ?) ORDER BY start_at DESC LIMIT ?`, q.query.from ?? null, q.query.from ?? null, q.query.to ?? null, q.query.to ?? null, q.query.status ?? null, q.query.status ?? null, lim(q));
  }), API);
  r.get('/api/open/v1/patients/lookup', r.PUBLIC, open('patients.lookup', '/api/open/v1/patients/lookup', (q) => {
    const phone = String(q.query.phone ?? '').replace(/\D/g, ''); must(phone.length >= 9 && phone.length <= 15, 400, 'Số điện thoại không hợp lệ');
    const p = db.get('SELECT code, full_name FROM patients WHERE phone_hash = ph_hash(?) AND deleted_at IS NULL AND merged_into IS NULL LIMIT 1', phone);
    return p ? { found: true, patient_code: p.code, display_name: maskName(p.full_name) } : { found: false };
  }), API);
  r.get('/api/open/v1/invoices', r.PUBLIC, open('invoices.read', '/api/open/v1/invoices', (q) => {
    must(dateOk(q.query.from) && dateOk(q.query.to), 400, 'Ngày phải dạng YYYY-MM-DD');
    if (!tableExists(db, 'fin_invoices')) return [];
    return db.all(`SELECT symbol, number, total, state, issued_at FROM fin_invoices WHERE state = 'issued' AND (? IS NULL OR substr(issued_at,1,10) >= ?) AND (? IS NULL OR substr(issued_at,1,10) <= ?) ORDER BY id DESC LIMIT ?`,
      q.query.from ?? null, q.query.from ?? null, q.query.to ?? null, q.query.to ?? null, lim(q));
  }), API);
  r.get('/api/open/v1/results', r.PUBLIC, open('results.read', '/api/open/v1/results', (q) => {
    must(q.query.visit_code, 400, 'Cần visit_code');
    return db.all(`SELECT v.code AS visit_code, s.code AS service_code, s.name AS service_name, vs.status, vs.result_at FROM visit_services vs JOIN visits v ON v.id = vs.visit_id
      JOIN services s ON s.id = vs.service_id WHERE v.code = ? AND s.category IN ('lab','imaging') AND vs.status <> 'cancelled'`, String(q.query.visit_code));
  }), API);

  // ---- Webhook
  const secretOf = (w) => ctx.crypto.decField(w.secret);
  const sign = (secret, ts, body) => `t=${ts},v1=${crypto.createHmac('sha256', secret).update(`${ts}.${body}`).digest('hex')}`;
  function emit(event, payload) {
    if (!EVENTS.includes(event) && event !== 'ping') return 0;
    let n = 0;
    for (const w of db.all('SELECT * FROM adm_webhooks WHERE active = 1')) {
      if (event !== 'ping' && !json(w.events, []).includes(event)) continue;
      const ts = Math.floor(Date.now() / 1000), body = JSON.stringify({ id: crypto.randomUUID(), event, created_at: new Date().toISOString(), data: payload ?? {} });
      db.run('INSERT INTO adm_webhook_deliveries(webhook_id, event, body, ts, signature, next_attempt_at) VALUES (?,?,?,?,?,?)', w.id, event, body, ts, sign(secretOf(w), ts, body), new Date().toISOString()); n++;
    }
    return n;
  }
  ctx.services.apiEvents = { emit };   // module khác (đặt lịch, thanh toán, kết quả) có thể gọi ctx.services.apiEvents?.emit(...)
  const webhookShape = (w) => ({ id: w.id, url: w.url, events: json(w.events, []), active: !!w.active, created_at: w.created_at });
  const checkEvents = (q, ev) => { must(Array.isArray(ev) && ev.length && ev.every(x => EVENTS.includes(x)), 400, `Sự kiện hợp lệ: ${EVENTS.join(', ')}`); return ev; };
  const checkUrl = (u) => { must(typeof u === 'string' && /^https?:\/\/[^\s/]+/i.test(u) && u.length <= 500, 400, 'URL phải bắt đầu bằng http:// hoặc https://'); return u; };   // khi chuyển sang gửi thật: chặn IP nội bộ (SSRF)
  r.post('/api/adm/webhooks', ['owner'], (q) => {
    const url = checkUrl(q.body.url), events = checkEvents(q, q.body.events);
    const secret = 'whsec_' + crypto.randomBytes(24).toString('base64url');
    const id = db.run('INSERT INTO adm_webhooks(url, secret, events, created_by) VALUES (?,?,?,?)', url, ctx.crypto.encField(secret), JSON.stringify(events), q.user.id).id;
    q.audit('create', 'adm_webhook', id, { url, events }); return { id, secret, events, note: 'Secret chỉ hiện một lần (lưu mã hóa). Chữ ký: header X-Clinic-Signature = t=<unix>,v1=HMAC-SHA256("<t>.<thân>").' };
  }, API);
  r.get('/api/adm/webhooks', ['owner'], () => db.all('SELECT * FROM adm_webhooks ORDER BY id DESC').map(webhookShape), API);
  r.put('/api/adm/webhooks/:id', ['owner'], (q) => {
    const w = db.get('SELECT * FROM adm_webhooks WHERE id = ?', Number(q.params.id)); must(w, 404, 'Không thấy webhook');
    db.run('UPDATE adm_webhooks SET url = ?, events = ?, active = ? WHERE id = ?', q.body.url ? checkUrl(q.body.url) : w.url, q.body.events ? JSON.stringify(checkEvents(q, q.body.events)) : w.events, q.body.active === undefined ? w.active : (q.body.active ? 1 : 0), w.id);
    q.audit('update', 'adm_webhook', w.id); return { ok: true };
  }, API);
  r.post('/api/adm/webhooks/test', ['owner'], (q) => { q.audit('test', 'adm_webhook', null); return { queued: emit('ping', { message: 'Kiểm tra webhook' }) }; }, API);
  r.get('/api/adm/webhooks/deliveries', ['owner'], () => db.all('SELECT id, webhook_id, event, status, attempts, next_attempt_at, last_error, created_at, sent_at, signature FROM adm_webhook_deliveries ORDER BY id DESC LIMIT 200'), API);
  // Gửi (MOCK, không gọi mạng): ghi 'mock-sent'. URL có host 'fail.invalid' mô phỏng đối tác lỗi để thử backoff 1, 2, 4, 8 phút, tối đa 5 lần.
  r.post('/api/adm/webhooks/dispatch', ['owner'], (q) => {
    const due = db.all("SELECT d.*, w.url, w.active FROM adm_webhook_deliveries d JOIN adm_webhooks w ON w.id = d.webhook_id WHERE d.status = 'pending' AND d.next_attempt_at <= ? ORDER BY d.id LIMIT 200", new Date().toISOString());
    let sent = 0, retry = 0, failed = 0;
    for (const d of due) {
      const bad = !d.active || /^https?:\/\/fail\.invalid/i.test(d.url);
      if (!bad) { db.run("UPDATE adm_webhook_deliveries SET status = 'mock-sent', attempts = attempts + 1, sent_at = CURRENT_TIMESTAMP, last_error = NULL WHERE id = ?", d.id); sent++; }
      else if (d.attempts + 1 >= 5) { db.run("UPDATE adm_webhook_deliveries SET status = 'failed', attempts = attempts + 1, last_error = ? WHERE id = ?", d.active ? 'Đối tác không phản hồi sau 5 lần' : 'Webhook đã tắt', d.id); failed++; }
      else { db.run('UPDATE adm_webhook_deliveries SET attempts = attempts + 1, next_attempt_at = ?, last_error = ? WHERE id = ?', isoAfterMin(2 ** d.attempts), 'Đối tác lỗi (mô phỏng)', d.id); retry++; }
    }
    q.audit('dispatch', 'adm_webhook', null, { sent, retry, failed }); return { sent, retry, failed, mode: 'mock', note: 'Mock: chưa gọi mạng thật.' };
  }, API);
}

module.exports = { migrate, routes, fold, parseLabMessage, buildOrm, openapi, flagOf };
