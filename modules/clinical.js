// Module Khám & Điều trị (clinical): bệnh án điện tử, ICD-10, kê đơn ngoại trú, chỉ định CLS, giấy nghỉ ốm/chuyển tuyến.
const crypto = require('node:crypto');
const { ICD10, INTERACTIONS } = require('./clinical/data');
const adapter = require('./clinical/adapter');
const C = require('../core/crypto');
const ext = require('./clinical/ext');
const w2 = require('./clinical/wave2');
const completions = require('./clinical/completions');
const assignments = require('./clinical/assignments');

const MED = ['doctor', 'nurse'];
const norm = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[đĐ]/g, 'd').toLowerCase().trim();
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = (n, w = 2) => String(n).padStart(w, '0');
const nowLocal = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const today = () => nowLocal().slice(0, 10);
const isDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(Date.parse(s));
const ICD_RE = /^[A-Z]\d{2}(\.\d{1,2})?$/;
const json = (s, d) => { try { return s ? JSON.parse(s) : d; } catch { return d; } };
const LOCKED = ['completed', 'signed'];
// Danh mục bệnh mạn tính mặc định (tiền tố ICD-10) cho phép kê đơn tối đa 90 ngày (TH-10).
// ĐỀ XUẤT, CẦN ĐỐI CHIẾU với danh mục bệnh mạn tính do Bộ Y tế ban hành (TT 52/2017/TT-BYT và văn bản thay thế).
// Khóa ghi đè: legal-params.json -> prescription.chronic_icd_prefixes (xem docs/legal-keys/clinical.json).
const CHRONIC_ICD_DEFAULT = ['E10', 'E11', 'E12', 'E13', 'E14', 'E03', 'E78', 'I10', 'I11', 'I12', 'I13', 'I15', 'I20', 'I25', 'I50', 'J44', 'J45', 'N18', 'G40'];
// Trường bắt buộc khi hoàn tất khám (T-2b). Mặc định tối thiểu; nên bổ sung 'history', 'exam' qua clinical.required_fields_on_finish.
const REQUIRED_DEFAULT = ['dx_primary_icd', 'reason'];
const FIELD_VI = { dx_primary_icd: 'chẩn đoán chính (ICD-10)', reason: 'lý do khám', history: 'bệnh sử', exam: 'khám lâm sàng', conclusion: 'kết luận', disposition: 'hướng xử trí' };

const ALLERGY_CLASSES = [
  { aliases: ['penicillin', 'penicilin'], members: ['penicillin', 'amoxicillin', 'ampicillin', 'cloxacillin', 'oxacillin', 'piperacillin', 'benzathine'] },
  { aliases: ['beta-lactam', 'beta lactam', 'betalactam'], members: ['penicillin', 'amoxicillin', 'ampicillin', 'cloxacillin', 'oxacillin', 'piperacillin', 'cef', 'cepha', 'meropenem', 'imipenem', 'ertapenem'] },
  { aliases: ['cephalosporin', 'cefalosporin'], members: ['cef', 'cepha'] },
  { aliases: ['sulfa', 'sulfonamid'], members: ['sulfa', 'sulfonamid', 'co-trimoxazol', 'cotrimoxazol'] },
  { aliases: ['nsaid', 'khang viem khong steroid'], members: ['ibuprofen', 'diclofenac', 'naproxen', 'meloxicam', 'piroxicam', 'celecoxib', 'etoricoxib', 'indomethacin', 'ketoprofen', 'aspirin', 'acetylsalicylic'] },
  { aliases: ['aspirin'], members: ['aspirin', 'acetylsalicylic'] },
  { aliases: ['macrolid'], members: ['azithromycin', 'clarithromycin', 'erythromycin', 'roxithromycin'] },
  { aliases: ['quinolon'], members: ['floxacin'] },
];
const ingredients = (s) => String(s || '').split(/[+,;/]/).map(norm).filter(Boolean);

function allergyHit(allergyText, drug) {
  const a = norm(allergyText);
  if (!a) return null;
  const ings = ingredients(drug.active_ingredient);
  const tokens = a.split(/[,;/\n]| va /).map(x => x.trim()).filter(x => x.length >= 3);
  for (const ing of ings) for (const t of tokens) if (t.includes(ing) && ing.length >= 4 || (ing.includes(t) && t.length >= 5)) return `trùng hoạt chất "${ing}"`;
  for (const c of ALLERGY_CLASSES) {
    const alias = c.aliases.find(x => a.includes(x));
    if (alias && ings.some(ing => c.members.some(m => ing.includes(m)))) return `cùng nhóm "${alias}"`;
  }
  return null;
}

const GENDER_VI = { male: 'Nam', female: 'Nữ', other: 'Khác' };

function ageMonths(dob, ref = new Date()) {
  // reception cho phép dob chỉ có năm (YYYY) hoặc năm-tháng: lấy ngày muộn nhất có thể (tuổi nhỏ nhất) để quy tắc trẻ em không bị bỏ sót.
  let s = String(dob || '').trim();
  if (/^\d{4}$/.test(s)) s += '-12-31'; else if (/^\d{4}-\d{2}$/.test(s)) s += '-28';
  if (!isDate(s.slice(0, 10))) return null;
  const d = new Date(s.slice(0, 10));
  return (ref.getFullYear() - d.getFullYear()) * 12 + ref.getMonth() - d.getMonth() - (ref.getDate() < d.getDate() ? 1 : 0);
}

function checkVitals(v) {
  const R = { temp: [30, 45, '°C'], pulse: [20, 250, 'lần/phút'], bp_sys: [50, 300, 'mmHg'], bp_dia: [20, 200, 'mmHg'], resp: [5, 80, 'lần/phút'],
    spo2: [50, 100, '%'], weight: [0.3, 500, 'kg'], height: [20, 250, 'cm'], waist: [20, 250, 'cm'], glucose: [0.5, 60, 'mmol/L'] };
  const issues = [];
  for (const [k, [lo, hi, u]] of Object.entries(R)) {
    if (v[k] == null) continue;
    if (typeof v[k] !== 'number' || !isFinite(v[k])) issues.push(`${k}: không phải số`);
    else if (v[k] < lo || v[k] > hi) issues.push(`${k}=${v[k]} ngoài khoảng hợp lý ${lo}-${hi} ${u}`);
  }
  if (v.bp_sys != null && v.bp_dia != null && v.bp_dia >= v.bp_sys) issues.push('huyết áp tâm trương không thể ≥ tâm thu');
  return issues;
}
function derive(v) {
  const o = { ...v };
  if (o.weight > 0 && o.height > 0) o.bmi = Math.round(o.weight / ((o.height / 100) ** 2) * 10) / 10;
  if (o.weight > 0 && o.height > 0) o.bsa = Math.round(Math.sqrt(o.weight * o.height / 3600) * 100) / 100;
  if (o.bp_sys != null && o.bp_dia != null)
    o.bp_class = (o.bp_sys >= 180 || o.bp_dia >= 120) ? 'crisis' : (o.bp_sys >= 140 || o.bp_dia >= 90) ? 'high' : (o.bp_sys >= 120 || o.bp_dia >= 80) ? 'elevated' : 'normal';
  const flags = [];
  if (o.temp != null && (o.temp >= 37.5 || o.temp < 35.5)) flags.push('temp');
  if (o.spo2 != null && o.spo2 < 94) flags.push('spo2');
  if (o.pulse != null && (o.pulse > 100 || o.pulse < 50)) flags.push('pulse');
  if (o.bp_class === 'high' || o.bp_class === 'crisis') flags.push('bp');
  o.flags = flags;
  return o;
}

module.exports = {
  name: 'clinical',
  menu: [
    { key: 'clin_exam', label: 'Khám bệnh', roles: ['doctor'], icon: 'stethoscope', group: 'clinical', order: 10 },
    { key: 'clin_records', label: 'Tra cứu bệnh án', roles: MED, icon: 'file-medical', group: 'clinical', order: 20 },
    { key: 'clin_orders', label: 'Chỉ định CLS', roles: MED, icon: 'scan', group: 'clinical', order: 30 },
    { key: 'clin_lab', label: 'Xét nghiệm & CĐHA', roles: ['technician', 'doctor'], icon: 'flask', group: 'clinical', order: 40 },
    { key: 'clin_imaging', label: 'Đọc kết quả CĐHA', roles: ['doctor'], icon: 'camera', group: 'clinical', order: 45 },
    { key: 'clin_dental', label: 'Sơ đồ răng & hình vẽ', roles: ['doctor', 'nurse'], icon: 'clipboard-list', group: 'clinical', order: 50 },
    { key: 'clin_templates', label: 'Mẫu bệnh án', roles: ['doctor', 'manager'], icon: 'layout-template', group: 'clinical', order: 60 },
    { key: 'clin_sign', label: 'Ký số hàng loạt', roles: ['doctor'], icon: 'signature', group: 'clinical', order: 70 },
    { key: 'clin_reports', label: 'Báo cáo chuyên môn', roles: ['doctor', 'manager'], icon: 'chart', group: 'clinical', order: 80 },
    { key: 'clin_offline', label: 'Ngoại tuyến & đồng bộ', roles: MED, icon: 'refresh', group: 'clinical', order: 90 },
    { key: 'clin_national', label: 'Đơn thuốc quốc gia', roles: ['doctor', 'manager'], icon: 'globe', group: 'clinical', order: 100 },
    { key: 'clin_breakglass', label: 'Truy cập khẩn cấp', roles: ['manager'], icon: 'alert-triangle', group: 'clinical', order: 110 },
  ],
  permissions: {
    'clinical.break_glass': { label: 'Truy cập khẩn cấp (phá kính) hồ sơ bệnh án; có hạn, bắt buộc lý do, audit mức cao', roles: MED },
    'clinical.imaging_report': { label: 'Đọc, nhập kết luận và duyệt/ký báo cáo chẩn đoán hình ảnh', roles: ['doctor'] },
  },
  migrate(db) {
    db.exec(`
    CREATE TABLE IF NOT EXISTS clinical_encounters(
      id INTEGER PRIMARY KEY, visit_id INTEGER NOT NULL UNIQUE REFERENCES visits(id),
      patient_id INTEGER NOT NULL REFERENCES patients(id), doctor_id INTEGER REFERENCES users(id),
      status TEXT NOT NULL DEFAULT 'draft',          -- draft | examining | completed | signed
      vitals TEXT, reason TEXT, history TEXT, exam TEXT, extra_allergy TEXT,
      dx_primary_icd TEXT, dx_primary_text TEXT, dx_secondary TEXT,   -- dx_secondary: JSON [{icd,text}]
      conclusion TEXT, disposition TEXT, followup_date TEXT,          -- disposition: discharge | followup | refer | admit
      created_at TEXT DEFAULT CURRENT_TIMESTAMP, updated_at TEXT, completed_at TEXT,
      signed_at TEXT, signed_by INTEGER, content_hash TEXT);
    CREATE INDEX IF NOT EXISTS ix_clin_enc_patient ON clinical_encounters(patient_id);
    CREATE TABLE IF NOT EXISTS clinical_addenda(
      id INTEGER PRIMARY KEY, encounter_id INTEGER NOT NULL REFERENCES clinical_encounters(id),
      at TEXT DEFAULT CURRENT_TIMESTAMP, by_user_id INTEGER NOT NULL, by_name TEXT,
      reason TEXT NOT NULL, content TEXT NOT NULL, before_json TEXT);
    CREATE TABLE IF NOT EXISTS clinical_icd10(
      code TEXT PRIMARY KEY, name TEXT NOT NULL, name_ascii TEXT NOT NULL, active INTEGER DEFAULT 1);
    CREATE TABLE IF NOT EXISTS clinical_interactions(
      id INTEGER PRIMARY KEY, ingredient_a TEXT NOT NULL, ingredient_b TEXT NOT NULL,
      severity TEXT NOT NULL, note TEXT, UNIQUE(ingredient_a, ingredient_b));
    CREATE TABLE IF NOT EXISTS clinical_alert_overrides(
      id INTEGER PRIMARY KEY, encounter_id INTEGER, prescription_id INTEGER, kind TEXT, alert_key TEXT,
      detail TEXT, reason TEXT NOT NULL, user_id INTEGER, at TEXT DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE IF NOT EXISTS clinical_rx_prints(
      id INTEGER PRIMARY KEY, prescription_id INTEGER NOT NULL, user_id INTEGER, at TEXT DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE IF NOT EXISTS rx_templates(
      id INTEGER PRIMARY KEY, name TEXT NOT NULL, owner_id INTEGER NOT NULL, shared INTEGER DEFAULT 0,
      items TEXT NOT NULL, advice TEXT, deleted_at TEXT, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE IF NOT EXISTS clinical_documents(
      id INTEGER PRIMARY KEY, code TEXT UNIQUE, doc_type TEXT NOT NULL,       -- sick_leave | referral
      encounter_id INTEGER NOT NULL REFERENCES clinical_encounters(id), visit_id INTEGER NOT NULL, patient_id INTEGER NOT NULL,
      content TEXT NOT NULL, issued_by INTEGER NOT NULL, issued_at TEXT DEFAULT CURRENT_TIMESTAMP,
      status TEXT DEFAULT 'issued', cancel_reason TEXT);
    CREATE TABLE IF NOT EXISTS clinical_break_glass(
      id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, user_branch_id INTEGER, patient_id INTEGER NOT NULL, patient_branch_id INTEGER,
      reason TEXT NOT NULL, granted_at TEXT NOT NULL, expires_at TEXT NOT NULL, revoked_at TEXT,
      reviewed_by INTEGER, reviewed_at TEXT, review_outcome TEXT, review_note TEXT);        -- review_outcome: justified | violation
    CREATE INDEX IF NOT EXISTS ix_clin_bg_user ON clinical_break_glass(user_id, patient_id);
    CREATE TABLE IF NOT EXISTS clinical_revisions(
      id INTEGER PRIMARY KEY, encounter_id INTEGER NOT NULL, at TEXT DEFAULT CURRENT_TIMESTAMP, user_id INTEGER NOT NULL,
      fields TEXT, before_json TEXT NOT NULL);                                              -- giá trị cũ trước mỗi lần sửa (T-2a)
    CREATE TABLE IF NOT EXISTS clinical_signatures(
      id INTEGER PRIMARY KEY, encounter_id INTEGER NOT NULL, signed_by INTEGER NOT NULL, license_no TEXT, at TEXT DEFAULT CURRENT_TIMESTAMP,
      hash TEXT NOT NULL, max_addendum_id INTEGER DEFAULT 0, algo TEXT DEFAULT 'sha256-v2');
    CREATE TABLE IF NOT EXISTS clinical_order_results(
      id INTEGER PRIMARY KEY, visit_service_id INTEGER NOT NULL, result_by INTEGER NOT NULL, at TEXT DEFAULT CURRENT_TIMESTAMP);   -- người nhập kết quả (T-1)
    -- Quy trình kỹ thuật viên (xét nghiệm / CĐHA). Chưa có dòng = chờ lấy mẫu. stage: collected | in_progress | resulted | approved.
    CREATE TABLE IF NOT EXISTS clinical_lab_orders(
      id INTEGER PRIMARY KEY, visit_service_id INTEGER NOT NULL UNIQUE REFERENCES visit_services(id),
      stage TEXT NOT NULL DEFAULT 'collected', sample_code TEXT UNIQUE,
      collected_by INTEGER, collected_at TEXT, started_by INTEGER, started_at TEXT,
      entered_by INTEGER, entered_at TEXT, approved_by INTEGER, approved_at TEXT,
      description TEXT, conclusion TEXT, critical INTEGER DEFAULT 0, corrected_count INTEGER DEFAULT 0);
    CREATE TABLE IF NOT EXISTS clinical_lab_values(
      id INTEGER PRIMARY KEY, lab_id INTEGER NOT NULL REFERENCES clinical_lab_orders(id), pos INTEGER DEFAULT 0,
      name TEXT NOT NULL, value TEXT NOT NULL, unit TEXT, ref_low REAL, ref_high REAL, crit_low REAL, crit_high REAL,
      flag TEXT DEFAULT 'N');                                   -- N | L | H | LL | HH | A
    CREATE TABLE IF NOT EXISTS clinical_lab_corrections(
      id INTEGER PRIMARY KEY, lab_id INTEGER NOT NULL, at TEXT DEFAULT CURRENT_TIMESTAMP, by_user_id INTEGER NOT NULL,
      reason TEXT NOT NULL, before_json TEXT NOT NULL, after_json TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS clinical_order_notes(
      visit_service_id INTEGER PRIMARY KEY REFERENCES visit_services(id), note TEXT, dx_hint TEXT);   -- ghi chú chỉ định + chẩn đoán sơ bộ do bác sĩ ghi
    CREATE TABLE IF NOT EXISTS clinical_alerts(
      id INTEGER PRIMARY KEY, kind TEXT NOT NULL, doctor_id INTEGER NOT NULL, visit_service_id INTEGER, lab_id INTEGER, patient_id INTEGER,
      message TEXT NOT NULL, created_at TEXT DEFAULT CURRENT_TIMESTAMP, ack_by INTEGER, ack_at TEXT, ack_note TEXT);
    CREATE INDEX IF NOT EXISTS ix_clin_alert_doc ON clinical_alerts(doctor_id, ack_at);
    `);
    if (!db.get('SELECT 1 FROM clinical_icd10 LIMIT 1'))
      db.tx(() => { for (const i of ICD10) db.run('INSERT OR IGNORE INTO clinical_icd10(code, name, name_ascii) VALUES (?,?,?)', i.code, i.name, norm(i.name)); });
    if (!db.get('SELECT 1 FROM clinical_interactions LIMIT 1'))
      db.tx(() => { for (const [a, b, s, n] of INTERACTIONS) db.run('INSERT OR IGNORE INTO clinical_interactions(ingredient_a, ingredient_b, severity, note) VALUES (?,?,?,?)', a, b, s, n); });
    ext.migrate(db);
    w2.migrate(db);
    completions.migrate(db);
    assignments.migrate(db);
  },

  routes(r0, ctx) {
    const { db } = ctx;
    const checkLicense = ctx.checkLicense || ((uid, d) => require('../core/license').checkLicense(db, uid, d));
    // Quyền theo vai trò do core kiểm tra; admin KHÔNG có quyền ngoại lệ ở các route lâm sàng (admin = quản trị hệ thống).
    const r = {};
    ctx.services.completions = completions.createService(db, ctx);
    // Phòng khám 'read_only' (quá hạn thanh toán): lõi chặn mọi ghi trừ route khai báo allowReadOnly. Các route ghi bệnh án của lượt khám ĐANG MỞ
    // (phiếu khám, sinh hiệu, chẩn đoán, kê đơn, kết thúc) được mở, nhưng handler chỉ cho lượt đã ở trạng thái examining (không mở lượt mới,
    // trừ lượt ưu tiên (priority = 1) khi bắt đầu/mở khám).
    const RO_ENC = /^\/api\/clinical\/encounters\/:id(\/(vitals|check-rx|prescribe|finish|structured))?$/, RO_VISIT = /^\/api\/clinical\/visits\/:id\/(start|open)$/;
    const roFail = (q) => q.fail(402, 'Phòng khám đang ở chế độ chỉ đọc do quá hạn thanh toán: chỉ ghi được bệnh án của lượt khám đang mở (đã bắt đầu trước đó)');
    for (const m of ['get', 'post', 'put', 'del']) r[m] = (p, roles, fn) => {
      const enc = m !== 'get' && RO_ENC.test(p), vis = m !== 'get' && RO_VISIT.test(p);
      if (!enc && !vis) return r0[m](p, roles, fn);
      return r0[m](p, roles, (q) => {
        if (q.tenant?.status === 'read_only') {
          if (enc) { const e = db.get('SELECT visit_id FROM clinical_encounters WHERE id = ?', Number(q.params.id)); const v = e && db.get('SELECT status FROM visits WHERE id = ?', e.visit_id); if (!v || v.status !== 'examining') roFail(q); }
          else { const v = db.get('SELECT status, priority FROM visits WHERE id = ?', Number(q.params.id)); if (!v || !(v.status === 'examining' || Number(v.priority) === 1)) roFail(q); }
        }
        return fn(q);
      }, { allowReadOnly: true });
    };
    const must = (q, cond, msg, code = 400) => { if (!cond) q.fail(code, msg); };
    // Đọc khóa pháp lý; khóa thiếu thì dùng mặc định trong module (khóa đề xuất ghi ở docs/legal-keys/clinical.json).
    const legalGet = (q, p, d) => { let v = q.legal; for (const k of p.split('.')) v = v?.[k]; return v ?? d; };

    const getEnc = (q, id) => { const e = db.get('SELECT * FROM clinical_encounters WHERE id = ?', Number(id)); if (!e) q.fail(404, 'Không thấy bệnh án'); return e; };
    const ownerOnly = (q, enc) => { if (enc.doctor_id !== q.user.id) q.fail(403, 'Chỉ bác sĩ phụ trách bệnh án này được thao tác'); };
    const unlocked = (q, enc) => { if (LOCKED.includes(enc.status)) q.fail(409, 'Bệnh án đã khóa, không sửa trực tiếp; hãy thêm bản bổ sung (addendum)'); };
    // T-3: điều kiện hành nghề dùng core/license.js (số CCHN + hr_licenses còn hạn, không bị thu hồi).
    const needLicense = (q) => {
      const c = checkLicense(q.user.id);
      must(q, c.ok, `${c.reason || 'Chưa đủ điều kiện hành nghề'}; không được kê đơn/ký/cấp giấy`, 403);
      return c.license_no;
    };

    // ---------- C-1: quyền xem bệnh án (theo phạm vi khu vực, core/scope.js) ----------
    // treating: bác sĩ điều trị. queue: ca đang chờ/khám ở chi nhánh của người dùng. prior: bác sĩ từng khám bệnh nhân này, bản ghi nằm trong phần 'records' của mình.
    // linked: khu vực KHÁC được liên kết phần 'records' với khu vực của người dùng (chỉ đọc, audit kèm khu vực nguồn). Ngoài ra chỉ còn truy cập khẩn cấp.
    const userBranch = (q) => q.user.branch_id ?? 1;
    const regionOf = (q, branchId) => q.scope.regionOfBranch(branchId ?? 1);
    const isLinkedRecords = (q, branchId) => !q.scope.own().includes(regionOf(q, branchId)) && q.scope.has(branchId ?? 1, 'records');
    const BG_HINT = 'Không thuộc bác sĩ điều trị/ca đang chờ ở chi nhánh của bạn và bản ghi ngoài phạm vi bệnh án của khu vực bạn (chưa liên kết phần bệnh án); nếu khẩn cấp hãy dùng truy cập khẩn cấp POST /api/clinical/break-glass (bắt buộc lý do, có hạn, được ghi nhật ký mức cao)';
    function activeGrant(q, patientId) {
      return db.get('SELECT * FROM clinical_break_glass WHERE user_id = ? AND patient_id = ? AND revoked_at IS NULL AND expires_at > ? ORDER BY id DESC LIMIT 1',
        q.user.id, Number(patientId), new Date().toISOString());
    }
    // v: { id, doctor_id, status, branch_id, patient_id }. Trả về lý do được phép: treating | queue | prior | break_glass | null.
    function accessReason(q, v, enc) {
      const uid = q.user.id;
      if (!q.user.roles.some(x => MED.includes(x))) return null;
      enc = enc === undefined ? db.get('SELECT doctor_id FROM clinical_encounters WHERE visit_id = ?', v.id) : enc;
      if (v.doctor_id === uid || enc?.doctor_id === uid) return 'treating';
      if ((v.branch_id ?? 1) === userBranch(q) && (v.status === 'waiting' || v.status === 'examining')) return 'queue';
      if (q.scope.has(v.branch_id ?? 1, 'records') && q.user.roles.includes('doctor') && db.get('SELECT 1 FROM clinical_encounters WHERE patient_id = ? AND doctor_id = ? LIMIT 1', v.patient_id, uid)) return 'prior';
      if (isLinkedRecords(q, v.branch_id)) return 'linked';
      if (activeGrant(q, v.patient_id)) return 'break_glass';
      return null;
    }
    const visitOf = (id) => db.get('SELECT id, doctor_id, status, branch_id, patient_id FROM visits WHERE id = ?', id);
    // Chi tiết audit khi đọc qua liên kết khu vực: ghi khu vực nguồn của bản ghi.
    const srcDetail = (q, why, branchId) => why === 'linked' ? { access: 'linked', source_region: regionOf(q, branchId), source_branch: branchId ?? 1 } : {};
    // write=true: chỉ bác sĩ điều trị/ca đang chờ cùng chi nhánh được ghi; đọc thêm 'prior' và 'break_glass'.
    function requireAccess(q, v, write = false, enc) {
      const why = accessReason(q, v, enc);
      if (!why || (write && (why === 'prior' || why === 'break_glass' || why === 'linked'))) q.fail(403, BG_HINT);
      return why;
    }
    const seq = (table, prefix) => {
      const n = db.get(`SELECT COUNT(*) AS n FROM ${table} WHERE code LIKE ?`, prefix + '%').n + 1;
      return prefix + pad(n, 4);
    };
    const dayKey = () => today().replace(/-/g, '');

    function loadEncounter(row) {
      return { ...row, vitals: json(row.vitals, {}), dx_secondary: json(row.dx_secondary, []), exam_json: json(row.exam_json, null),
        form_template: json(row.form_template, null), form_data: json(row.form_data, {}), copied_from: json(row.copied_from, null) };
    }
    // Giá trị cũ (có thể chứa bệnh sử, dị ứng đã mã hóa cột) cũng được mã hóa khi lưu ở bảng phiên bản/bổ sung.
    const seal = (o) => C.encField(JSON.stringify(o));
    const unseal = (s) => C.decField(s);

    // ---------- Danh mục tra cứu ----------
    r.get('/api/clinical/icd10', MED, (q) => {
      const s = norm(q.query.q);
      if (!s) return db.all('SELECT code, name FROM clinical_icd10 WHERE active = 1 ORDER BY code LIMIT 20');
      return db.all(`SELECT code, name FROM clinical_icd10 WHERE active = 1 AND (lower(code) LIKE ? OR name_ascii LIKE ?)
        ORDER BY (lower(code) = ?) DESC, (lower(code) LIKE ?) DESC, instr(name_ascii, ?), length(name), code LIMIT 20`,
        s + '%', '%' + s + '%', s, s + '%', s);
    });
    r.post('/api/clinical/icd10', ['admin'], (q) => {
      const { code, name } = q.body;
      must(q, ICD_RE.test(String(code || '')) && name, 'Mã ICD-10 hoặc tên không hợp lệ');
      db.run('INSERT INTO clinical_icd10(code, name, name_ascii) VALUES (?,?,?) ON CONFLICT(code) DO UPDATE SET name = excluded.name, name_ascii = excluded.name_ascii, active = 1', code, name, norm(name));
      q.audit('upsert', 'clinical_icd10', code); return { ok: true };
    });
    r.get('/api/clinical/drugs', ['doctor'], (q) => {
      const s = norm(q.query.q);
      const rows = db.all('SELECT id, code, name, active_ingredient, strength, dosage_form, route, unit, control_class, bhyt_covered FROM drugs WHERE active = 1 ORDER BY name LIMIT 500');
      return rows.filter(d => !s || norm(d.name).includes(s) || norm(d.active_ingredient).includes(s) || norm(d.code).includes(s)).slice(0, 30).map(d => ({ ...d, stock: ext.stockOf(H, d.id, userBranch(q)) }));
    });
    r.get('/api/clinical/services', MED, (q) => {
      const s = norm(q.query.q);
      return db.all("SELECT id, code, name, category, price, bhyt_price FROM services WHERE active = 1 AND category <> 'package' ORDER BY name LIMIT 500")
        .filter(x => !s || norm(x.name).includes(s) || norm(x.code).includes(s)).slice(0, 30);
    });

    // ---------- Hàng chờ & vào khám ----------
    r.get('/api/clinical/queue', MED, (q) => {
      const all = q.query.all === '1' || !q.user.roles.includes('doctor');
      return db.all(`SELECT v.id, v.code, v.queue_no, v.priority, v.reason, v.status, v.room, v.doctor_id, v.registered_at, v.started_at,
          p.id AS patient_id, p.full_name, p.dob, p.gender, (p.allergy IS NOT NULL AND p.allergy <> '') AS has_allergy,
          (SELECT id FROM clinical_encounters e WHERE e.visit_id = v.id) AS encounter_id
        FROM visits v JOIN patients p ON p.id = v.patient_id
        WHERE v.status IN ('waiting','examining') AND COALESCE(v.branch_id, 1) = ? AND (? = 1 OR v.doctor_id IS NULL OR v.doctor_id = ?)
        ORDER BY (v.status = 'examining') DESC, v.priority DESC, v.queue_no, v.id LIMIT 200`, userBranch(q), all ? 1 : 0, q.user.id);
    });

    function openEncounter(q, visit) {
      let e = db.get('SELECT * FROM clinical_encounters WHERE visit_id = ?', visit.id);
      if (!e) {
        const doc = q.user.roles.includes('doctor') ? q.user.id : visit.doctor_id;
        const id = db.run('INSERT INTO clinical_encounters(visit_id, patient_id, doctor_id, status, reason, vitals) VALUES (?,?,?,?,?,?)',
          visit.id, visit.patient_id, doc ?? null, 'draft', visit.reason ?? null, '{}').id;
        q.audit('create', 'encounter', id, { visit_id: visit.id });
        e = db.get('SELECT * FROM clinical_encounters WHERE id = ?', id);
      }
      return e;
    }
    r.post('/api/clinical/visits/:id/open', MED, (q) => {
      const v = db.get('SELECT * FROM visits WHERE id = ?', Number(q.params.id));
      must(q, v, 'Không thấy lượt khám', 404);
      must(q, v.status !== 'cancelled', 'Lượt khám đã hủy', 409);
      requireAccess(q, v, true);
      const e = openEncounter(q, v);
      return { encounter_id: e.id, status: e.status };
    });
    r.post('/api/clinical/visits/:id/start', ['doctor'], (q) => {
      const v = db.get('SELECT * FROM visits WHERE id = ?', Number(q.params.id));
      must(q, v, 'Không thấy lượt khám', 404);
      must(q, v.status === 'waiting' || v.status === 'examining', 'Lượt khám không ở trạng thái chờ/đang khám', 409);
      must(q, !v.doctor_id || v.doctor_id === q.user.id, 'Lượt khám đã giao cho bác sĩ khác', 403);
      must(q, v.doctor_id === q.user.id || (v.branch_id ?? 1) === userBranch(q), 'Lượt khám thuộc chi nhánh khác', 403);
      return db.tx(() => {
        const e = openEncounter(q, v);
        if (e.doctor_id && e.doctor_id !== q.user.id) q.fail(403, 'Bệnh án thuộc bác sĩ khác');
        if (v.status === 'waiting') {
          db.run("UPDATE visits SET status = 'examining', started_at = ?, doctor_id = COALESCE(doctor_id, ?) WHERE id = ?", nowLocal(), q.user.id, v.id);
          db.run("UPDATE clinical_encounters SET status = 'examining', doctor_id = COALESCE(doctor_id, ?), updated_at = CURRENT_TIMESTAMP WHERE id = ? AND status = 'draft'", q.user.id, e.id);
        }
        q.audit('start_exam', 'visit', v.id, { encounter_id: e.id });
        return { encounter_id: e.id };
      });
    });

    // ---------- Bệnh án ----------
    function fullEncounter(q, id, entityNote) {
      const e = loadEncounter(getEnc(q, id));
      const why = requireAccess(q, visitOf(e.visit_id), false, e);
      const p = db.get('SELECT id, code, full_name, dob, gender, phone, address, insurance_no, insurance_from, insurance_to, guardian_name, guardian_phone, guardian_relation, allergy, medical_history, consent_at, consent_version FROM patients WHERE id = ?', e.patient_id);
      const v = db.get('SELECT id, code, status, payer, reason, doctor_id, registered_at, started_at, finished_at FROM visits WHERE id = ?', e.visit_id);
      const prescriptions = db.all('SELECT * FROM prescriptions WHERE visit_id = ? ORDER BY id', e.visit_id).map(rx => ({
        ...rx, items: db.all(`SELECT i.*, d.name AS drug_name, d.active_ingredient, d.strength FROM prescription_items i JOIN drugs d ON d.id = i.drug_id WHERE i.prescription_id = ?`, rx.id) }));
      const orders = db.all(`SELECT vs.*, s.name AS service_name, s.category, oc.code AS barcode FROM visit_services vs JOIN services s ON s.id = vs.service_id LEFT JOIN clinical_order_codes oc ON oc.visit_service_id = vs.id WHERE vs.visit_id = ? ORDER BY vs.id`, e.visit_id);
      const addenda = db.all('SELECT id, at, by_user_id, by_name, reason, content FROM clinical_addenda WHERE encounter_id = ? ORDER BY id', e.id);
      const documents = db.all('SELECT id, code, doc_type, issued_at, status FROM clinical_documents WHERE encounter_id = ? ORDER BY id', e.id);
      q.audit('view', 'patient_record', e.patient_id, { encounter_id: e.id, via: entityNote || 'encounter', access: why, ...srcDetail(q, why, visitOf(e.visit_id)?.branch_id), ...(why === 'break_glass' ? { level: 'high' } : {}) });
      const attachments = db.all("SELECT id, name, ext, size, created_at FROM clinical_attachments WHERE encounter_id = ? AND status = 'ready' AND deleted_at IS NULL ORDER BY id", e.id);
      return { encounter: e, patient: { ...p, age_months: ageMonths(p.dob) }, visit: v, prescriptions: prescriptions.map(rx => ({ ...rx, delivery: w2.getDelivery(H, rx.id) })), orders, addenda, documents, attachments, locked: LOCKED.includes(e.status), ...w2.encounterExtras(H, q, e) };
    }
    r.get('/api/clinical/encounters/:id', MED, (q) => fullEncounter(q, q.params.id));
    r.get('/api/clinical/visits/:id/encounter', MED, (q) => {
      const e = db.get('SELECT id FROM clinical_encounters WHERE visit_id = ?', Number(q.params.id));
      must(q, e, 'Lượt khám chưa có bệnh án', 404);
      return fullEncounter(q, e.id, 'visit');
    });

    r.put('/api/clinical/encounters/:id', ['doctor'], (q) => {
      const e = getEnc(q, q.params.id); ownerOnly(q, e); unlocked(q, e);
      return applyDraft(q, e, q.body);
    });
    // Dùng chung cho PUT trực tiếp và đồng bộ ngoại tuyến (KB-30).
    function applyDraft(q, e, b) {
      const sets = [], vals = [];
      for (const k of ['reason', 'history', 'exam', 'extra_allergy', 'conclusion']) if (b[k] !== undefined) { sets.push(`${k} = ?`); vals.push(b[k] == null ? null : String(b[k])); }
      if (b.disposition !== undefined) {
        must(q, ['discharge', 'followup', 'refer', 'admit', null, ''].includes(b.disposition), 'Hướng xử trí không hợp lệ');
        sets.push('disposition = ?'); vals.push(b.disposition || null);
      }
      if (b.followup_date !== undefined) {
        must(q, !b.followup_date || (isDate(b.followup_date) && b.followup_date >= today()), 'Ngày tái khám không hợp lệ (định dạng YYYY-MM-DD, không trong quá khứ)');
        sets.push('followup_date = ?'); vals.push(b.followup_date || null);
      }
      if (b.dx_primary_icd !== undefined) {
        const icd = b.dx_primary_icd ? String(b.dx_primary_icd).toUpperCase() : null;
        must(q, !icd || ICD_RE.test(icd), 'Mã ICD-10 chính không hợp lệ');
        const name = icd ? (b.dx_primary_text || db.get('SELECT name FROM clinical_icd10 WHERE code = ?', icd)?.name || null) : null;
        sets.push('dx_primary_icd = ?', 'dx_primary_text = ?'); vals.push(icd, name);
      } else if (b.dx_primary_text !== undefined) { sets.push('dx_primary_text = ?'); vals.push(b.dx_primary_text); }
      if (b.dx_secondary !== undefined) {
        must(q, Array.isArray(b.dx_secondary) && b.dx_secondary.length <= 10, 'Chẩn đoán kèm theo phải là danh sách tối đa 10 mục');
        const list = b.dx_secondary.map(x => {
          const icd = String(x.icd || '').toUpperCase();
          must(q, ICD_RE.test(icd), `Mã ICD-10 kèm theo không hợp lệ: ${icd}`);
          return { icd, text: x.text || db.get('SELECT name FROM clinical_icd10 WHERE code = ?', icd)?.name || null };
        });
        must(q, !list.some(x => x.icd === (b.dx_primary_icd ? String(b.dx_primary_icd).toUpperCase() : e.dx_primary_icd)), 'Chẩn đoán kèm theo trùng chẩn đoán chính');
        sets.push('dx_secondary = ?'); vals.push(JSON.stringify(list));
      }
      if (!sets.length) return { ok: true, changed: 0 };
      const cols = sets.map(x => x.split(' = ')[0]);
      db.run('INSERT INTO clinical_revisions(encounter_id, user_id, fields, before_json) VALUES (?,?,?,?)', e.id, q.user.id, cols.join(','), seal(Object.fromEntries(cols.map(c => [c, e[c]]))));
      sets.push('updated_at = CURRENT_TIMESTAMP');
      db.run(`UPDATE clinical_encounters SET ${sets.join(', ')} WHERE id = ?`, ...vals, e.id);
      q.audit('update', 'encounter', e.id, { fields: Object.keys(b) });
      return { ok: true };
    }

    r.put('/api/clinical/encounters/:id/vitals', MED, (q) => {
      const e = getEnc(q, q.params.id); requireAccess(q, visitOf(e.visit_id), true, e); unlocked(q, e);
      return applyVitals(q, e, q.body);
    });
    function applyVitals(q, e, b) {
      const keys = ['temp', 'pulse', 'bp_sys', 'bp_dia', 'resp', 'spo2', 'weight', 'height', 'waist', 'glucose'];
      const merged = { ...json(e.vitals, {}) };
      for (const k of keys) if (b[k] !== undefined) merged[k] = b[k] === null || b[k] === '' ? null : b[k];
      for (const k of ['bmi', 'bsa', 'bp_class', 'flags']) delete merged[k];
      const issues = checkVitals(merged);
      if (issues.length && !b.confirm) return { ok: false, needs_confirmation: true, issues };
      const out = derive(merged);
      db.run('INSERT INTO clinical_revisions(encounter_id, user_id, fields, before_json) VALUES (?,?,?,?)', e.id, q.user.id, 'vitals', seal({ vitals: json(e.vitals, {}) }));
      db.run('UPDATE clinical_encounters SET vitals = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?', JSON.stringify(out), e.id);
      q.audit('update_vitals', 'encounter', e.id, { issues: issues.length ? issues : undefined });
      return { ok: true, vitals: out, issues };
    }

    // ---------- Kê đơn ----------
    function interactionRows() { return db.all('SELECT * FROM clinical_interactions'); }
    function computeWarnings(enc, patient, drugsWithItems, existingDrugs) {
      const warnings = [];
      const allergyText = [patient.allergy, enc.extra_allergy].filter(Boolean).join('; ');
      for (const d of drugsWithItems) {
        const hit = allergyHit(allergyText, d);
        if (hit) warnings.push({ key: `allergy:${d.id}`, kind: 'allergy', severity: 'severe', blocking: true, drug_ids: [d.id],
          message: `Bệnh nhân có tiền sử dị ứng "${allergyText}"; thuốc ${d.name} (${d.active_ingredient}) ${hit}` });
      }
      const all = [...drugsWithItems, ...existingDrugs.filter(x => !drugsWithItems.some(y => y.id === x.id))];
      const rows = interactionRows();
      const seen = new Set();
      for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) {
        const A = all[i], B = all[j];
        if (!drugsWithItems.some(x => x.id === A.id) && !drugsWithItems.some(x => x.id === B.id)) continue;
        const ia = ingredients(A.active_ingredient), ib = ingredients(B.active_ingredient);
        for (const row of rows) {
          const a = norm(row.ingredient_a), b = norm(row.ingredient_b);
          const m = (ia.some(x => x.includes(a)) && ib.some(x => x.includes(b))) || (ia.some(x => x.includes(b)) && ib.some(x => x.includes(a)));
          if (!m) continue;
          const key = `interaction:${Math.min(A.id, B.id)}-${Math.max(A.id, B.id)}:${row.id}`;
          if (seen.has(key)) continue; seen.add(key);
          const blocking = row.severity === 'contraindicated' || row.severity === 'severe';
          warnings.push({ key, kind: 'interaction', severity: row.severity, blocking, drug_ids: [A.id, B.id],
            message: `Tương tác ${row.severity}: ${A.name} + ${B.name}. ${row.note || ''}`.trim() });
        }
        const common = ia.find(x => ib.includes(x));
        if (common) warnings.push({ key: `duplicate:${Math.min(A.id, B.id)}-${Math.max(A.id, B.id)}`, kind: 'duplicate', severity: 'moderate', blocking: false,
          drug_ids: [A.id, B.id], message: `Trùng hoạt chất "${common}": ${A.name} và ${B.name}` });
      }
      return warnings;
    }

    function prepareItems(q, body, enc) {
      must(q, Array.isArray(body.items) && body.items.length > 0, 'Đơn thuốc cần ít nhất một thuốc');
      must(q, body.items.length <= 30, 'Quá nhiều thuốc trong một đơn');
      const L = q.legal.prescription || {};
      const maxNormal = L.max_days_normal ?? 30, maxChronic = L.max_days_chronic ?? 90, maxNarc = L.max_days_narcotic_acute ?? 10;
      if (body.chronic) {   // TH-10: chỉ nâng giới hạn 90 ngày khi chẩn đoán chính thuộc danh mục bệnh mạn tính
        const prefixes = legalGet(q, 'prescription.chronic_icd_prefixes', CHRONIC_ICD_DEFAULT).map(x => String(x).toUpperCase());
        const icd = String(enc?.dx_primary_icd || '').toUpperCase();
        must(q, icd && prefixes.some(p => icd.startsWith(p)), `Chẩn đoán chính ${icd || '(chưa có)'} không thuộc danh mục bệnh mạn tính nên không được kê quá ${maxNormal} ngày`);
      }
      const out = [];
      const ids = new Set();
      for (let it of body.items) {
        const d = db.get('SELECT * FROM drugs WHERE id = ?', Number(it.drug_id));
        must(q, d, `Không thấy thuốc id=${it.drug_id}`, 404);
        must(q, d.active, `Thuốc "${d.name}" đã ngừng sử dụng`);
        must(q, !ids.has(d.id), `Thuốc "${d.name}" bị lặp trong đơn`); ids.add(d.id);
        must(q, d.active_ingredient && d.active_ingredient.trim(), `Thuốc "${d.name}" chưa có hoạt chất`);
        must(q, d.strength && d.strength.trim(), `Thuốc "${d.name}" chưa có hàm lượng trong danh mục; đơn thuốc phải ghi hoạt chất và hàm lượng`);
        const days = Number(it.days);
        must(q, Number.isInteger(days) && days >= 1, `Thuốc "${d.name}": số ngày dùng phải là số nguyên ≥ 1`);
        const cls = d.control_class;
        const limit = cls === 'narcotic' || cls === 'psychotropic' || cls === 'precursor' ? (cls === 'narcotic' ? maxNarc : legalGet(q, 'prescription.max_days_psychotropic', maxNarc)) : (body.chronic ? maxChronic : maxNormal);
        must(q, days <= limit, `Thuốc "${d.name}": tối đa ${limit} ngày theo quy định kê đơn (nhập ${days})`);
        let qty = it.quantity, dose = it.dose, freq = it.frequency;
        // KB-12: liều theo cân nặng: mg_per_kg (mg/kg mỗi lần) x cân nặng trong sinh hiệu -> số đơn vị mỗi lần (làm tròn 1/4).
        if (it.mg_per_kg != null && it.per_dose == null) {
          const w = Number(json(enc?.vitals, {}).weight), mg = ext.strengthMg(d.strength);
          must(q, w > 0, `Thuốc "${d.name}": chưa ghi cân nặng trong sinh hiệu để tính liều theo mg/kg`);
          must(q, mg && Number(it.mg_per_kg) > 0, `Thuốc "${d.name}": không tính được liều theo mg/kg (thiếu hàm lượng mg hoặc mg/kg không hợp lệ)`);
          it = { ...it, per_dose: Math.round(Number(it.mg_per_kg) * w / mg * 4) / 4 || 0.25 };
        }
        if (it.per_dose != null && it.times_per_day != null) {
          must(q, Number(it.per_dose) > 0 && Number(it.times_per_day) > 0, `Thuốc "${d.name}": liều/lần và số lần/ngày phải > 0`);
          if (qty == null) qty = Math.ceil(Number(it.per_dose) * Number(it.times_per_day) * days);
          dose = dose || `${it.per_dose} ${d.unit}`; freq = freq || `${it.times_per_day} lần/ngày`;
        }
        qty = Number(qty);
        must(q, isFinite(qty) && qty > 0, `Thuốc "${d.name}": thiếu số lượng`);
        must(q, dose && String(dose).trim(), `Thuốc "${d.name}": thiếu liều dùng`);
        must(q, freq && String(freq).trim(), `Thuốc "${d.name}": thiếu số lần dùng`);
        const route = it.route || d.route;
        must(q, route && String(route).trim(), `Thuốc "${d.name}": thiếu đường dùng`);
        out.push({ drug: d, quantity: qty, dose: String(dose), frequency: String(freq), route: String(route), days, instructions: it.instructions || null,
          per_dose_units: it.per_dose != null && Number(it.per_dose) > 0 ? Number(it.per_dose) : null, times_per_day: it.times_per_day != null ? Number(it.times_per_day) : null });
      }
      return out;
    }
    const rxTypeOf = (d) => d.control_class === 'narcotic' ? 'narcotic' : (d.control_class === 'psychotropic' || d.control_class === 'precursor') ? 'psychotropic' : 'normal';

    function existingVisitDrugs(visitId) {
      return db.all(`SELECT DISTINCT d.* FROM prescription_items i JOIN prescriptions p ON p.id = i.prescription_id JOIN drugs d ON d.id = i.drug_id
        WHERE p.visit_id = ? AND p.status <> 'cancelled'`, visitId);
    }
    r.post('/api/clinical/encounters/:id/check-rx', ['doctor'], (q) => {
      const e = getEnc(q, q.params.id);
      requireAccess(q, visitOf(e.visit_id), true, e);
      const prepared = prepareItems(q, q.body, e);
      const p = db.get('SELECT * FROM patients WHERE id = ?', e.patient_id);
      return { warnings: [...computeWarnings(e, p, prepared.map(x => x.drug), [...existingVisitDrugs(e.visit_id), ...(() => { try { return ctx.services.pa_share?.externalDrugs?.(p.id) || []; } catch { return []; } })()]), ...ext.doseWarnings(H, e, p, prepared)] };
    });

    r.post('/api/clinical/encounters/:id/prescribe', ['doctor'], (q) => {
      const e = getEnc(q, q.params.id); ownerOnly(q, e); unlocked(q, e);
      needLicense(q);
      must(q, e.dx_primary_icd, 'Cần nhập chẩn đoán chính (ICD-10) trước khi kê đơn');
      const prepared = prepareItems(q, q.body, e);
      const patient = db.get('SELECT * FROM patients WHERE id = ?', e.patient_id);
      const types = new Set(prepared.map(x => rxTypeOf(x.drug)));
      if (types.has('narcotic') || types.has('psychotropic'))
        must(q, patient.address && patient.address.trim(), 'Đơn gây nghiện/hướng thần bắt buộc ghi địa chỉ người bệnh');
      // Giao thuốc tận nơi (lưu bảng riêng clinical_rx_delivery): không áp dụng cho thuốc gây nghiện/hướng thần/tiền chất.
      const dlv = q.body.delivery && q.body.delivery.requested !== false ? w2.checkDelivery(H, q, q.body.delivery, prepared.map(x => x.drug)) : null;
      if (q.body.followup_date !== undefined && q.body.followup_date !== null && q.body.followup_date !== '')
        must(q, isDate(q.body.followup_date) && q.body.followup_date >= today(), 'Ngày tái khám không hợp lệ (YYYY-MM-DD, không trong quá khứ)');

      const warnings = [...computeWarnings(e, patient, prepared.map(x => x.drug), [...existingVisitDrugs(e.visit_id), ...(() => { try { return ctx.services.pa_share?.externalDrugs?.(patient.id) || []; } catch { return []; } })()]), ...ext.doseWarnings(H, e, patient, prepared)];
      const reasons = q.body.override_reasons || {};
      const missing = warnings.filter(w => w.blocking && !(typeof reasons[w.key] === 'string' && reasons[w.key].trim()));
      if (missing.length) return { ok: false, needs_confirmation: true, required_keys: missing.map(w => w.key), warnings };

      return db.tx(() => {
        const groups = {};
        for (const it of prepared) (groups[rxTypeOf(it.drug)] ||= []).push(it);
        const order = ['normal', 'psychotropic', 'narcotic'].filter(t => groups[t]);
        const created = [];
        const followup = q.body.followup_date || null;
        let first = true;
        for (const t of order) {
          const code = seq('prescriptions', `DT${dayKey()}-`);
          const rxId = db.run(`INSERT INTO prescriptions(code, visit_id, patient_id, doctor_id, diagnosis_icd, diagnosis_text, rx_type, advice, followup_date, issued_at)
            VALUES (?,?,?,?,?,?,?,?,?,?)`, code, e.visit_id, e.patient_id, q.user.id, e.dx_primary_icd, e.dx_primary_text, t,
            q.body.advice ?? null, first ? followup : null, nowLocal()).id;
          first = false;
          if (dlv) w2.saveDelivery(H, q, rxId, dlv);
          for (const it of groups[t])
            db.run(`INSERT INTO prescription_items(prescription_id, drug_id, quantity, unit, dose, frequency, route, days, instructions) VALUES (?,?,?,?,?,?,?,?,?)`,
              rxId, it.drug.id, it.quantity, it.drug.unit, it.dose, it.frequency, it.route, it.days, it.instructions);
          for (const w of warnings.filter(w => w.blocking && w.drug_ids.some(id => groups[t].some(i => i.drug.id === id))))
            db.run('INSERT INTO clinical_alert_overrides(encounter_id, prescription_id, kind, alert_key, detail, reason, user_id) VALUES (?,?,?,?,?,?,?)',
              e.id, rxId, w.kind, w.key, w.message, String(reasons[w.key]).trim(), q.user.id);
          q.audit('prescribe', 'prescription', rxId, { code, rx_type: t, items: groups[t].length, overrides: warnings.filter(w => w.blocking).map(w => w.key) });
          created.push({ id: rxId, code, rx_type: t, delivery: !!dlv });
        }
        if (followup) db.run('UPDATE clinical_encounters SET followup_date = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?', followup, e.id);
        // KB-18: tự gửi liên thông đơn thuốc quốc gia (mock); lỗi thì vào hàng đợi gửi lại. Tắt: settings clinical.national_rx_auto = 0.
        if (db.get("SELECT value FROM settings WHERE key = 'clinical.national_rx_auto'")?.value !== '0')
          for (const c of created) { const res = ext.submitNational(H, db.get('SELECT * FROM prescriptions WHERE id = ?', c.id), q.user.id); c.national_rx_code = res.national_rx_code ?? null; c.national_queue_status = res.queue_status; }
        return { ok: true, prescriptions: created, warnings: warnings.filter(w => !w.blocking) };
      });
    });

    r.post('/api/clinical/prescriptions/:id/cancel', ['doctor'], (q) => {
      const rx = db.get('SELECT * FROM prescriptions WHERE id = ?', Number(q.params.id));
      must(q, rx, 'Không thấy đơn thuốc', 404);
      must(q, rx.doctor_id === q.user.id, 'Chỉ bác sĩ kê đơn được hủy đơn', 403);
      must(q, rx.status === 'issued', 'Chỉ hủy được đơn chưa phát thuốc', 409);
      must(q, q.body.reason && String(q.body.reason).trim(), 'Cần nêu lý do hủy đơn');
      db.run("UPDATE prescriptions SET status = 'cancelled' WHERE id = ?", rx.id);
      q.audit('cancel', 'prescription', rx.id, { reason: q.body.reason }); return { ok: true };
    });

    r.post('/api/clinical/prescriptions/:id/national', ['doctor'], (q) => {
      const rx = db.get('SELECT * FROM prescriptions WHERE id = ?', Number(q.params.id));
      must(q, rx, 'Không thấy đơn thuốc', 404);
      must(q, rx.status !== 'cancelled', 'Đơn đã hủy', 409);
      const res = ext.submitNational(H, rx, q.user.id);
      q.audit('national_rx_submit', 'prescription', rx.id, { mode: res.mode, code: res.national_rx_code, ok: res.ok, queue_status: res.queue_status });
      return res;   // lỗi: { ok:false, queued:true } và đơn vào hàng đợi gửi lại tự động (tối đa 5 lần)
    });
    function rxBundle(rx) {
      const items = db.all(`SELECT i.*, d.name AS drug_name, d.active_ingredient, d.strength, d.dosage_form, d.registration_no
        FROM prescription_items i JOIN drugs d ON d.id = i.drug_id WHERE i.prescription_id = ? ORDER BY i.id`, rx.id);
      const patient = db.get('SELECT * FROM patients WHERE id = ?', rx.patient_id);
      const doctor = db.get('SELECT id, full_name, practice_license_no, branch_id FROM users WHERE id = ?', rx.doctor_id);
      const branch = db.get('SELECT * FROM branches WHERE id = ?', doctor?.branch_id || 1) || db.get('SELECT * FROM branches ORDER BY id LIMIT 1');
      const enc = db.get('SELECT vitals FROM clinical_encounters WHERE visit_id = ?', rx.visit_id);
      return { rx, items, patient, doctor, branch, weight: json(enc?.vitals, {}).weight };
    }

    // ---------- In ấn ----------
    const PAGE = (title, body) => `<!doctype html><html lang="vi"><head><meta charset="utf-8"><title>${esc(title)}</title>
<style>body{font:14px/1.45 "Times New Roman",serif;margin:18mm;color:#000}h1{text-align:center;font-size:20px;margin:8px 0}h2{font-size:15px;margin:4px 0}
table{width:100%;border-collapse:collapse;margin:8px 0}td,th{border:1px solid #444;padding:4px 6px;vertical-align:top;text-align:left}
.hd{display:flex;justify-content:space-between}.sign{text-align:right;margin-top:24px}.copy{border:2px solid #000;display:inline-block;padding:2px 10px;font-weight:bold}
.muted{color:#444;font-size:12px}@media print{body{margin:10mm}}</style></head><body>${body}</body></html>`;

    r.get('/api/clinical/prescriptions/:id/print', ['doctor', 'nurse', 'pharmacist'], (q) => {
      const rx = db.get('SELECT * FROM prescriptions WHERE id = ?', Number(q.params.id));
      must(q, rx, 'Không thấy đơn thuốc', 404);
      if (!q.user.roles.includes('pharmacist')) requireAccess(q, visitOf(rx.visit_id), false);   // dược sĩ in đơn để phát thuốc; bác sĩ/điều dưỡng theo quyền xem bệnh án
      const { items, patient: p, doctor, branch, weight } = rxBundle(rx);
      const prior = db.get('SELECT COUNT(*) AS n FROM clinical_rx_prints WHERE prescription_id = ?', rx.id).n;
      db.run('INSERT INTO clinical_rx_prints(prescription_id, user_id) VALUES (?,?)', rx.id, q.user.id);
      q.audit('print', 'prescription', rx.id, { copy: prior > 0 });
      q.audit('view', 'patient_record', rx.patient_id, { prescription_id: rx.id, via: 'print' });
      const months = ageMonths(p.dob);
      const child = months != null && months < 72;
      const typeLabel = { normal: 'ĐƠN THUỐC', narcotic: 'ĐƠN THUỐC "N" (GÂY NGHIỆN)', psychotropic: 'ĐƠN THUỐC "H" (HƯỚNG THẦN)', traditional: 'ĐƠN THUỐC CỔ TRUYỀN' }[rx.rx_type] || 'ĐƠN THUỐC';
      const keep = rx.rx_type === 'narcotic' || rx.rx_type === 'psychotropic' ? `<p class="muted">Đơn lưu tại cơ sở tối thiểu ${esc(q.legal.records_retention_years?.narcotic_psychotropic_rx ?? 2)} năm.</p>` : '';
      const rows = items.map((i, n) => `<tr><td>${n + 1}</td><td><b>${esc(i.active_ingredient)}</b> ${esc(i.strength)}<br><span class="muted">${esc(i.drug_name)}${i.dosage_form ? ', ' + esc(i.dosage_form) : ''}</span></td>
        <td>${esc(i.quantity)} ${esc(i.unit)}</td><td>${esc(i.route)}</td><td>${esc(i.dose)}, ${esc(i.frequency)}, ${esc(i.days)} ngày${i.instructions ? '<br>' + esc(i.instructions) : ''}</td></tr>`).join('');
      return q.file(PAGE(`Đơn thuốc ${rx.code}`, `
<div class="hd"><div><h2>${esc(branch?.name)}</h2><div>${esc(branch?.address)}</div><div>ĐT: ${esc(branch?.phone)}</div><div>Giấy phép KCB: ${esc(branch?.license_no)}</div></div>
<div style="text-align:right">Mã đơn: <b>${esc(rx.code)}</b>${rx.national_rx_code ? `<br>Mã đơn quốc gia: ${esc(rx.national_rx_code)}` : ''}<br>${prior > 0 ? '<span class="copy">BẢN SAO</span>' : ''}</div></div>
<h1>${typeLabel}</h1>
<div>Họ tên: <b>${esc(p.full_name)}</b> &nbsp; Ngày sinh: ${esc(p.dob)} ${child ? `(${esc(months)} tháng tuổi)` : ''} &nbsp; Giới: ${esc(GENDER_VI[p.gender] || p.gender || "")}</div>
${child ? `<div>Cân nặng: ${esc(weight ?? '…')} kg &nbsp; Bố/mẹ/người giám hộ: ${esc(p.guardian_name || '…')}${p.guardian_relation ? ' (' + esc(p.guardian_relation) + ')' : ''}</div>` : ''}
<div>Địa chỉ: ${esc(p.address)}${p.insurance_no ? ` &nbsp; Số thẻ BHYT: ${esc(p.insurance_no)}` : ''}</div>
<div>Chẩn đoán: <b>${esc(rx.diagnosis_text)}</b> (${esc(rx.diagnosis_icd)})</div>
<table><tr><th>#</th><th>Hoạt chất / hàm lượng</th><th>Số lượng</th><th>Đường dùng</th><th>Liều, cách dùng</th></tr>${rows}</table>
<div style="float:right" title="Mã QR tra cứu đơn">${ext.qrSvg(ext.rxQrText(rx), 3)}</div><div>Lời dặn: ${esc(rx.advice)}</div>${rx.followup_date ? `<div>Ngày tái khám: <b>${esc(rx.followup_date)}</b></div>` : ''}
<div class="sign">Ngày ${esc(String(rx.issued_at).slice(0, 10))}<br>Bác sĩ khám bệnh/kê đơn<br><br><br><b>${esc(doctor?.full_name)}</b><br>Số CCHN: ${esc(doctor?.practice_license_no)}</div>${keep}
<p class="muted">Khám lại xin mang theo đơn này. Số lần in: ${prior + 1}.</p>${appClaimBlock(q, rx.patient_id)}`), 'text/html; charset=utf-8');
    });
    // Khối "Nhận hồ sơ trên app bệnh nhân" (mã QR dùng một lần) khi bệnh nhân chưa liên kết app. Module pa_link tạo HTML (đã thoát ký tự).
    function appClaimBlock(q, patientId) {
      try { const h = ctx.services.pa_link?.claimBlock?.({ patientId, user: q.user, headers: q.headers, via: 'prescription' }); return typeof h === 'string' ? h : ''; }
      catch { return ''; }
    }

    // ---------- Chỉ định cận lâm sàng ----------
    r.post('/api/clinical/encounters/:id/orders', ['doctor'], (q) => {
      const e = getEnc(q, q.params.id); ownerOnly(q, e); unlocked(q, e);
      const s = db.get('SELECT * FROM services WHERE id = ?', Number(q.body.service_id));
      must(q, s && s.active, 'Không thấy dịch vụ hoặc dịch vụ đã ngừng', 404);
      const qty = q.body.quantity == null ? 1 : Number(q.body.quantity);
      must(q, Number.isInteger(qty) && qty >= 1 && qty <= 100, 'Số lượng không hợp lệ');
      const dup = db.get(`SELECT vs.id FROM visit_services vs JOIN visits v ON v.id = vs.visit_id WHERE v.patient_id = ? AND vs.service_id = ? AND vs.status <> 'cancelled'
        AND datetime(vs.created_at) >= datetime('now', '-24 hours')`, e.patient_id, s.id);
      if (dup && !q.body.confirm_duplicate) return { ok: false, needs_confirmation: true, warning: `Dịch vụ "${s.name}" đã được chỉ định trong 24 giờ qua`, duplicate_of: dup.id };
      const iw = ext.imagingWarnings(H, e, s);
      if (iw.length && !q.body.confirm_warnings) return { ok: false, needs_confirmation: true, warning: iw.map(x => x.message).join('; '), warnings: iw };
      const visit = db.get('SELECT payer FROM visits WHERE id = ?', e.visit_id);
      const price = visit.payer === 'bhyt' && s.bhyt_price != null ? s.bhyt_price : s.price;
      const id = db.run('INSERT INTO visit_services(visit_id, service_id, quantity, unit_price, ordered_by) VALUES (?,?,?,?,?)', e.visit_id, s.id, qty, price, q.user.id).id;
      if (q.body.note || q.body.dx_hint)
        db.run('INSERT INTO clinical_order_notes(visit_service_id, note, dx_hint) VALUES (?,?,?)', id, q.body.note ? String(q.body.note).slice(0, 500) : null, q.body.dx_hint ? String(q.body.dx_hint).slice(0, 200) : null);
      const barcode = ext.newOrderCode(H, id);   // KB-19: mã vạch phiếu chỉ định duy nhất
      q.audit('order', 'visit_service', id, { visit_id: e.visit_id, service: s.code, duplicate_confirmed: !!dup, barcode, warnings_confirmed: iw.map(x => x.key) });
      return { ok: true, id, unit_price: price, barcode };
    });
    r.post('/api/clinical/orders/:id/cancel', ['doctor'], (q) => {
      const o = db.get('SELECT * FROM visit_services WHERE id = ?', Number(q.params.id));
      must(q, o, 'Không thấy chỉ định', 404);
      must(q, o.ordered_by === q.user.id, 'Chỉ bác sĩ chỉ định được hủy', 403);
      must(q, o.status === 'ordered', 'Chỉ hủy được chỉ định chưa thực hiện', 409);
      must(q, !db.get('SELECT 1 FROM clinical_lab_orders WHERE visit_service_id = ?', o.id), 'Chỉ định đã được kỹ thuật viên tiếp nhận mẫu; không hủy trực tiếp', 409);
      must(q, q.body.reason && String(q.body.reason).trim(), 'Cần nêu lý do hủy');
      db.run("UPDATE visit_services SET status = 'cancelled' WHERE id = ?", o.id);
      q.audit('cancel', 'visit_service', o.id, { reason: q.body.reason }); return { ok: true };
    });
    r.post('/api/clinical/orders/:id/result', MED, (q) => {
      const o = db.get('SELECT * FROM visit_services WHERE id = ?', Number(q.params.id));
      must(q, o, 'Không thấy chỉ định', 404);
      must(q, o.status === 'ordered', 'Kết quả đã ghi hoặc chỉ định đã hủy; không sửa trực tiếp', 409);
      must(q, !db.get('SELECT 1 FROM clinical_lab_orders WHERE visit_service_id = ?', o.id), 'Chỉ định đang theo quy trình kỹ thuật viên (/api/clinical/lab); không ghi kết quả trực tiếp', 409);
      must(q, q.body.result && String(q.body.result).trim(), 'Thiếu nội dung kết quả');
      // T-1: cần quyền trên lượt khám (chi nhánh/ca chờ/bác sĩ điều trị) và bệnh án chưa khóa (đã khóa thì ghi qua addendum).
      const enc = db.get('SELECT * FROM clinical_encounters WHERE visit_id = ?', o.visit_id);
      requireAccess(q, visitOf(o.visit_id), true, enc ?? null);
      if (enc) unlocked(q, enc);
      const eventAt = new Date().toISOString();
      return db.tx(() => {
        db.run("UPDATE visit_services SET status = 'done', result = ?, result_at = ? WHERE id = ?", String(q.body.result), nowLocal(), o.id);
        db.run('INSERT INTO clinical_order_results(visit_service_id, result_by) VALUES (?,?)', o.id, q.user.id);
        completions.completeService(db, q, {
          visit_service_id: o.id, source_type: 'direct_result', source_id: o.id,
          transition: 'direct_result', actor_user_id: q.user.id, occurred_at: eventAt,
          credits: [{ user_id: q.user.id, credit_role: 'performer', work_qty: 1 }],
        });
        assignments.completeForService(db, q, { visit_service_id: o.id, actor_user_id: q.user.id, occurred_at: eventAt });
        const v = db.get('SELECT patient_id FROM visits WHERE id = ?', o.visit_id);
        q.audit('result', 'visit_service', o.id, { visit_id: o.visit_id });
        q.audit('update', 'patient_record', v.patient_id, { visit_service_id: o.id });
        return { ok: true };
      });
    });
    r.get('/api/clinical/orders', MED, (q) => {
      const rows = db.all(`SELECT vs.*, s.name AS service_name, s.category, v.code AS visit_code, v.patient_id, p.full_name, oc.code AS barcode,
          v.doctor_id AS v_doctor_id, v.status AS v_status, v.branch_id AS v_branch_id
        FROM visit_services vs JOIN services s ON s.id = vs.service_id JOIN visits v ON v.id = vs.visit_id JOIN patients p ON p.id = v.patient_id
        LEFT JOIN clinical_order_codes oc ON oc.visit_service_id = vs.id
        WHERE (? IS NULL OR vs.visit_id = ?) AND (? IS NULL OR vs.status = ?) ORDER BY vs.id DESC LIMIT 200`,
        q.query.visit_id ? Number(q.query.visit_id) : null, q.query.visit_id ? Number(q.query.visit_id) : null, q.query.status ?? null, q.query.status ?? null);
      const seen = rows.filter(x => accessReason(q, { id: x.visit_id, doctor_id: x.v_doctor_id, status: x.v_status, branch_id: x.v_branch_id, patient_id: x.patient_id }));
      for (const pid of new Set(seen.map(x => x.patient_id))) q.audit('view', 'patient_record', pid, { via: 'orders' });
      return seen.map(({ v_doctor_id, v_status, v_branch_id, ...x }) => ({ ...x, result_by: db.get('SELECT result_by FROM clinical_order_results WHERE visit_service_id = ? ORDER BY id DESC LIMIT 1', x.id)?.result_by ?? null }));
    });

    // ---------- Kỹ thuật viên: xét nghiệm & chẩn đoán hình ảnh ----------
    // Kỹ thuật viên chỉ thấy: mã BN, họ tên, năm sinh, giới, chỉ định, ghi chú chỉ định, chẩn đoán sơ bộ bác sĩ ghi trong chỉ định.
    // Không có đường nào tới bệnh sử, dị ứng, đơn thuốc, CCCD, BHYT. Bác sĩ chỉ thấy kết quả khi đã duyệt/trả.
    const LAB_ROLES = ['technician', 'doctor'];
    const needApproval = () => db.get("SELECT value FROM settings WHERE key = 'clinical.lab_require_approval'")?.value === '1';
    const numOf = (x) => { if (x === null || x === undefined || x === '') return null; const n = Number(String(x).trim().replace(',', '.')); return Number.isFinite(n) ? n : null; };
    function labFlag(v) {
      const n = numOf(v.value);
      if (n === null) return v.abnormal === true ? 'A' : 'N';
      const cl = numOf(v.crit_low), ch = numOf(v.crit_high), rl = numOf(v.ref_low), rh = numOf(v.ref_high);
      if (cl !== null && n < cl) return 'LL';
      if (ch !== null && n > ch) return 'HH';
      if (rl !== null && n < rl) return 'L';
      if (rh !== null && n > rh) return 'H';
      return 'N';
    }
    const LAB_SQL = `SELECT vs.id, vs.visit_id, vs.status AS vs_status, vs.result AS vs_result, vs.created_at, vs.ordered_by,
        s.code AS service_code, s.name AS service_name, s.category,
        v.code AS visit_code, v.branch_id, v.doctor_id AS v_doctor_id, v.status AS v_status, v.patient_id,
        p.code AS patient_code, p.full_name, p.dob, p.gender,
        n.note AS order_note, n.dx_hint, u.full_name AS ordered_by_name, oc.code AS order_code,
        l.id AS lab_id, l.stage, l.sample_code, l.collected_at, l.collected_by, l.entered_by, l.entered_at, l.approved_by, l.approved_at,
        l.description, l.conclusion, l.critical, l.corrected_count, l.started_by, l.started_at
      FROM visit_services vs JOIN services s ON s.id = vs.service_id JOIN visits v ON v.id = vs.visit_id JOIN patients p ON p.id = v.patient_id
      LEFT JOIN clinical_order_notes n ON n.visit_service_id = vs.id LEFT JOIN users u ON u.id = vs.ordered_by
      LEFT JOIN clinical_lab_orders l ON l.visit_service_id = vs.id LEFT JOIN clinical_order_codes oc ON oc.visit_service_id = vs.id
      WHERE s.category IN ('lab','imaging')`;
    const stageOf = (x) => x.vs_status === 'cancelled' ? 'cancelled' : x.stage ?? (x.vs_status === 'done' ? 'approved' : 'ordered');
    const isTech = (q) => q.user.roles.includes('technician');
    function labVisible(q, x) {
      if (isTech(q) && (x.branch_id ?? 1) === userBranch(q)) return true;
      if (!q.user.roles.includes('doctor')) return false;
      return x.ordered_by === q.user.id || !!accessReason(q, { id: x.visit_id, doctor_id: x.v_doctor_id, status: x.v_status, branch_id: x.branch_id, patient_id: x.patient_id });
    }
    function labShape(x, actor = {}) {
      const stage = stageOf(x);
      const me = actor.me ?? null;
      const isEnterer = me != null && x.entered_by != null && Number(x.entered_by) === Number(me);
      const canApprove = !!actor.technician && !!actor.licensed && stage === 'resulted' && !isEnterer;
      const out = {
        id: x.id, visit_code: x.visit_code, patient_code: x.patient_code, full_name: x.full_name,
        birth_year: x.dob ? String(x.dob).slice(0, 4) : null, gender: x.gender ?? null,
        service_code: x.service_code, service_name: x.service_name, category: x.category,
        order_note: x.order_note ?? null, dx_hint: x.dx_hint ?? null, order_barcode: x.order_code ?? null, ordered_by_name: x.ordered_by_name ?? null, created_at: x.created_at,
        stage, sample_code: x.sample_code ?? null, barcode: x.sample_code ?? null, collected_at: x.collected_at ?? null,
        entered_at: x.entered_at ?? null, approved_at: x.approved_at ?? null, critical: !!x.critical, corrected_count: x.corrected_count ?? 0,
        // Cờ server thay cho ID KTV khác; entered_by chỉ trả khi chính là người đang xem (giữ UI hiện tại).
        is_enterer: isEnterer,
        can_approve: canApprove,
      };
      if (isEnterer) out.entered_by = Number(me);
      return out;
    }
    const labActor = (q) => {
      const technician = isTech(q);
      return { me: q.user.id, technician, licensed: technician && checkLicense(q.user.id).ok };
    };
    function labGet(q, id) {
      const x = db.get(LAB_SQL + ' AND vs.id = ?', Number(id));
      if (!x || !labVisible(q, x)) q.fail(404, 'Không thấy chỉ định xét nghiệm/CĐHA');
      return x;
    }
    const labValues = (labId) => db.all('SELECT name, value, unit, ref_low, ref_high, crit_low, crit_high, flag FROM clinical_lab_values WHERE lab_id = ? ORDER BY pos, id', labId);
    function parseContent(q, cat, b, pt) {
      const out = { values: [], description: b.description ? String(b.description).slice(0, 4000) : null, conclusion: b.conclusion ? String(b.conclusion).slice(0, 2000) : null };
      if (cat === 'imaging') {
        must(q, out.conclusion && out.conclusion.trim(), 'CĐHA cần có kết luận');
        return out;
      }
      must(q, Array.isArray(b.values) && b.values.length >= 1 && b.values.length <= 80, 'Cần nhập ít nhất một chỉ số (tên, giá trị, đơn vị, khoảng tham chiếu)');
      out.values = b.values.map((v, i) => {
        must(q, v && v.name && String(v.name).trim() && v.value !== undefined && String(v.value).trim() !== '', `Chỉ số #${i + 1} thiếu tên hoặc giá trị`);
        for (const k of ['ref_low', 'ref_high', 'crit_low', 'crit_high']) must(q, v[k] == null || v[k] === '' || numOf(v[k]) !== null, `Chỉ số "${v.name}": ${k} phải là số`);
        // KB-20: thiếu khoảng tham chiếu thì lấy mặc định theo giới và tuổi của bệnh nhân (kỹ thuật viên có thể nhập đè).
        const def = (v.ref_low == null || v.ref_low === '') && (v.ref_high == null || v.ref_high === '') && pt ? ext.labRefFor(H, v.name, pt.gender, pt.dob ? ageMonths(pt.dob) / 12 : null) : null;
        const w = { ...v };
        if (def) { w.ref_low = def.ref_low; w.ref_high = def.ref_high; if (w.crit_low == null || w.crit_low === '') w.crit_low = def.crit_low; if (w.crit_high == null || w.crit_high === '') w.crit_high = def.crit_high; if (!w.unit) w.unit = def.unit; }
        return { name: String(w.name).trim().slice(0, 120), value: String(w.value).trim().slice(0, 200), unit: w.unit ? String(w.unit).slice(0, 30) : null,
          ref_low: numOf(w.ref_low), ref_high: numOf(w.ref_high), crit_low: numOf(w.crit_low), crit_high: numOf(w.crit_high), flag: labFlag(w) };
      });
      return out;
    }
    const labSummary = (c) => c.values.length
      ? c.values.map(v => `${v.name}: ${v.value}${v.unit ? ' ' + v.unit : ''}${v.flag !== 'N' ? ` (${v.flag})` : ''}`).join('; ') + (c.conclusion ? `. Kết luận: ${c.conclusion}` : '')
      : `${c.description ? c.description + '. ' : ''}Kết luận: ${c.conclusion}`;
    function storeContent(labId, c) {
      db.run('DELETE FROM clinical_lab_values WHERE lab_id = ?', labId);
      c.values.forEach((v, i) => db.run('INSERT INTO clinical_lab_values(lab_id, pos, name, value, unit, ref_low, ref_high, crit_low, crit_high, flag) VALUES (?,?,?,?,?,?,?,?,?,?)',
        labId, i, v.name, v.value, v.unit, v.ref_low, v.ref_high, v.crit_low, v.crit_high, v.flag));
      const crit = c.values.some(v => v.flag === 'LL' || v.flag === 'HH') ? 1 : 0;
      db.run('UPDATE clinical_lab_orders SET description = ?, conclusion = ?, critical = ? WHERE id = ?', c.description, c.conclusion, crit, labId);
      return crit;
    }
    function raiseCritical(q, x, c, kind = 'trả') {
      const bad = c.values.filter(v => v.flag === 'LL' || v.flag === 'HH').map(v => `${v.name} ${v.value}${v.unit ? ' ' + v.unit : ''}`).join(', ');
      db.run('INSERT INTO clinical_alerts(kind, doctor_id, visit_service_id, lab_id, patient_id, message) VALUES (?,?,?,?,?,?)',
        'lab_critical', x.ordered_by, x.id, x.lab_id, x.patient_id, `Kết quả nguy kịch (${kind}): ${x.patient_code} ${x.full_name} - ${x.service_name}: ${bad}`);
      q.audit('critical_alert', 'visit_service', x.id, { doctor_id: x.ordered_by, level: 'high' });
    }
    function needTechLicense(q) {
      const c = checkLicense(q.user.id);
      must(q, c.ok, `${c.reason || 'Chưa đủ điều kiện hành nghề'}; không được trả/duyệt/đính chính kết quả`, 403);
      return c.license_no;
    }
    function release(q, x, labId) {
      const lic = needTechLicense(q);
      const c = { values: labValues(labId), description: x.description, conclusion: x.conclusion };
      const now = nowLocal(), eventAt = new Date().toISOString();
      db.run("UPDATE clinical_lab_orders SET stage = 'approved', approved_by = ?, approved_at = ? WHERE id = ?", q.user.id, now, labId);
      db.run("UPDATE visit_services SET status = 'done', result = ?, result_at = ? WHERE id = ?", labSummary(c), now, x.id);
      db.run('INSERT INTO clinical_order_results(visit_service_id, result_by) VALUES (?,?)', x.id, x.entered_by ?? q.user.id);
      const credits = [];
      if (x.collected_by) credits.push({ user_id: x.collected_by, credit_role: 'collector', work_qty: 1 });
      if (x.started_by) credits.push({ user_id: x.started_by, credit_role: 'starter', work_qty: 1 });
      credits.push({ user_id: x.entered_by ?? q.user.id, credit_role: 'performer', work_qty: 1 });
      credits.push({ user_id: q.user.id, credit_role: 'approver', work_qty: 1 });
      completions.completeService(db, q, {
        visit_service_id: x.id, source_type: 'lab_order', source_id: labId,
        transition: 'lab_release', actor_user_id: q.user.id, occurred_at: eventAt, credits,
      });
      assignments.completeForService(db, q, { visit_service_id: x.id, actor_user_id: q.user.id, occurred_at: eventAt });
      q.audit('lab_release', 'visit_service', x.id, { lab_id: labId, license_no: lic });
      if (c.values.some(v => v.flag === 'LL' || v.flag === 'HH')) raiseCritical(q, { ...x, lab_id: labId }, c);
    }

    r.get('/api/clinical/lab/worklist', LAB_ROLES, (q) => {
      const { date, stage, category } = q.query;
      must(q, !date || isDate(date), 'Ngày không hợp lệ (YYYY-MM-DD)');
      const branch = q.query.branch_id ? Number(q.query.branch_id) : userBranch(q);
      must(q, branch === userBranch(q), 'Chỉ xem được chỉ định của chi nhánh mình', 403);
      must(q, !stage || ['ordered', 'collected', 'in_progress', 'resulted', 'approved'].includes(stage), 'Trạng thái không hợp lệ');
      must(q, !category || ['lab', 'imaging'].includes(category), 'Nhóm không hợp lệ');
      const mine = q.query.mine === '1';
      const s = norm(q.query.q);
      const actor = labActor(q);
      const rows = db.all(LAB_SQL + ` AND COALESCE(v.branch_id, 1) = ? AND vs.status <> 'cancelled' AND (? IS NULL OR substr(vs.created_at, 1, 10) = ?) AND (? IS NULL OR s.category = ?)
        ORDER BY vs.id DESC LIMIT 500`, branch, date ?? null, date ?? null, category ?? null, category ?? null)
        .filter(x => labVisible(q, x) && (!stage || stageOf(x) === stage) && (!s || norm(x.full_name).includes(s) || norm(x.patient_code).includes(s) || norm(x.service_name).includes(s) || norm(x.sample_code).includes(s)));
      if (mine) {
        const assigned = assignments.mineMap(db, q.user.id);
        const own = rows.filter(x => assigned.has(x.id));
        q.audit('view', 'lab_worklist', null, { count: own.length, mine: 1 });
        return own.map(x => ({
          ...labShape(x, actor), assigned_to_me: true,
          assignment_id: assigned.get(x.id).id, assigned_at: assignments.apiTime(assigned.get(x.id).assigned_at),
        }));
      }
      q.audit('view', 'lab_worklist', null, { count: rows.length });
      return rows.map(x => labShape(x, actor));
    });
    r.get('/api/clinical/lab/alerts', ['doctor'], (q) =>
      db.all(`SELECT a.id, a.kind, a.message, a.created_at, a.visit_service_id, a.ack_at, a.ack_note FROM clinical_alerts a
        WHERE a.doctor_id = ? AND (? = 0 OR a.ack_at IS NULL) ORDER BY a.id DESC LIMIT 200`, q.user.id, q.query.open === '1' ? 1 : 0));
    r.post('/api/clinical/lab/alerts/:id/ack', ['doctor'], (q) => {
      const a = db.get('SELECT * FROM clinical_alerts WHERE id = ?', Number(q.params.id));
      must(q, a && a.doctor_id === q.user.id, 'Không thấy cảnh báo', 404);
      must(q, !a.ack_at, 'Cảnh báo đã được xác nhận', 409);
      db.run('UPDATE clinical_alerts SET ack_by = ?, ack_at = ?, ack_note = ? WHERE id = ?', q.user.id, nowLocal(), q.body.note ? String(q.body.note).slice(0, 500) : null, a.id);
      q.audit('ack_alert', 'clinical_alert', a.id); return { ok: true };
    });
    r.get('/api/clinical/lab/:id', LAB_ROLES, (q) => {
      const x = labGet(q, q.params.id), stage = stageOf(x);
      const out = labShape(x, labActor(q));
      const doctorOnly = !isTech(q) || (x.branch_id ?? 1) !== userBranch(q);
      if (stage === 'approved' || (!doctorOnly && x.lab_id)) {
        out.values = x.lab_id ? labValues(x.lab_id) : []; out.description = x.description ?? null; out.conclusion = x.conclusion ?? null;
        if (!x.lab_id) out.result_text = x.vs_result ?? null;
      }
      if (stage === 'approved' && x.lab_id)
        out.corrections = db.all('SELECT c.at, c.reason, u.full_name AS by_name FROM clinical_lab_corrections c LEFT JOIN users u ON u.id = c.by_user_id WHERE c.lab_id = ? ORDER BY c.id', x.lab_id);
      q.audit('view', 'visit_service', x.id, { via: 'lab' });
      return out;
    });
    r.post('/api/clinical/lab/:id/collect', ['technician'], (q) => {
      const x = labGet(q, q.params.id);
      must(q, x.vs_status === 'ordered', 'Chỉ định đã hủy hoặc đã có kết quả', 409);
      must(q, !x.lab_id, 'Mẫu đã được tiếp nhận', 409);
      const prefix = `MS${dayKey()}-`;
      const code = prefix + pad(db.get('SELECT COUNT(*) AS n FROM clinical_lab_orders WHERE sample_code LIKE ?', prefix + '%').n + 1, 4);
      const at = nowLocal();
      db.run("INSERT INTO clinical_lab_orders(visit_service_id, stage, sample_code, collected_by, collected_at) VALUES (?,?,?,?,?)", x.id, 'collected', code, q.user.id, at);
      q.audit('lab_collect', 'visit_service', x.id, { sample_code: code });
      return { ok: true, sample_code: code, barcode: code, collected_at: at, collected_by: q.user.id };
    });
    r.post('/api/clinical/lab/:id/start', ['technician'], (q) => {
      const x = labGet(q, q.params.id);
      must(q, x.stage === 'collected', 'Chỉ bắt đầu làm khi mẫu đã được tiếp nhận và chưa làm', 409);
      db.run("UPDATE clinical_lab_orders SET stage = 'in_progress', started_by = ?, started_at = ? WHERE id = ?", q.user.id, nowLocal(), x.lab_id);
      q.audit('lab_start', 'visit_service', x.id); return { ok: true };
    });
    r.post('/api/clinical/lab/:id/result', ['technician'], (q) => {
      const x = labGet(q, q.params.id);
      must(q, ['collected', 'in_progress', 'resulted'].includes(x.stage), 'Cần tiếp nhận mẫu trước và không nhập đè kết quả đã trả (dùng bản đính chính)', 409);
      const c = parseContent(q, x.category, q.body, x);
      const direct = !needApproval();
      if (direct) needTechLicense(q);
      return db.tx(() => {
        storeContent(x.lab_id, c);
        db.run("UPDATE clinical_lab_orders SET stage = 'resulted', entered_by = ?, entered_at = ? WHERE id = ?", q.user.id, nowLocal(), x.lab_id);
        q.audit('lab_result', 'visit_service', x.id, { lab_id: x.lab_id, awaiting_approval: !direct });
        if (direct) release(q, { ...x, entered_by: q.user.id, description: c.description, conclusion: c.conclusion }, x.lab_id);
        return { ok: true, stage: direct ? 'approved' : 'resulted' };
      });
    });
    r.post('/api/clinical/lab/:id/approve', ['technician'], (q) => {
      const x = labGet(q, q.params.id);
      must(q, x.stage === 'resulted', 'Chỉ duyệt kết quả đã nhập và chưa duyệt', 409);
      must(q, x.entered_by !== q.user.id, 'Người nhập kết quả không được tự duyệt', 403);
      return db.tx(() => { release(q, x, x.lab_id); return { ok: true, stage: 'approved' }; });
    });
    r.post('/api/clinical/lab/:id/correct', ['technician'], (q) => {
      const x = labGet(q, q.params.id);
      must(q, x.stage === 'approved' && x.lab_id, 'Chỉ đính chính kết quả đã trả', 409);
      const reason = String(q.body.reason ?? '').trim();
      must(q, reason.length >= 5, 'Cần nêu lý do đính chính');
      const c = parseContent(q, x.category, q.body, x);
      needTechLicense(q);
      return db.tx(() => {
        const before = { values: labValues(x.lab_id), description: x.description, conclusion: x.conclusion };
        db.run('INSERT INTO clinical_lab_corrections(lab_id, by_user_id, reason, before_json, after_json) VALUES (?,?,?,?,?)', x.lab_id, q.user.id, reason, JSON.stringify(before), JSON.stringify(c));
        storeContent(x.lab_id, c);
        db.run('UPDATE clinical_lab_orders SET corrected_count = corrected_count + 1 WHERE id = ?', x.lab_id);
        db.run('UPDATE visit_services SET result = ?, result_at = ? WHERE id = ?', `[Đính chính] ${labSummary(c)}`, nowLocal(), x.id);
        completions.recordCorrection(db, q, {
          visit_service_id: x.id, lab_id: x.lab_id, corrected_count: x.corrected_count + 1,
          actor_user_id: q.user.id, reason, occurred_at: new Date().toISOString(),
          payload: { category: x.category },
        });
        q.audit('lab_correct', 'visit_service', x.id, { lab_id: x.lab_id, reason });
        if (c.values.some(v => v.flag === 'LL' || v.flag === 'HH')) raiseCritical(q, x, c, 'đính chính');
        return { ok: true, corrected_count: x.corrected_count + 1 };
      });
    });
    // ---------- Kết thúc khám, ký, bổ sung ----------
    function syncFollowup(enc, followup) {
      if (!followup) return;
      const rxs = db.all("SELECT id, rx_type, followup_date FROM prescriptions WHERE visit_id = ? AND status <> 'cancelled' ORDER BY (rx_type = 'normal') DESC, id", enc.visit_id);
      if (rxs.some(x => x.followup_date === followup)) return;
      if (rxs.length) { db.run('UPDATE prescriptions SET followup_date = ? WHERE id = ?', followup, rxs[0].id); return; }
      // Không có đơn: tạo đơn rỗng chỉ để mang ngày tái khám cho module lễ tân (không có thuốc để phát).
      const code = seq('prescriptions', `DT${dayKey()}-`);
      db.run(`INSERT INTO prescriptions(code, visit_id, patient_id, doctor_id, diagnosis_icd, diagnosis_text, rx_type, advice, followup_date, issued_at)
        VALUES (?,?,?,?,?,?,?,?,?,?)`, code, enc.visit_id, enc.patient_id, enc.doctor_id, enc.dx_primary_icd, enc.dx_primary_text, 'normal', 'Hẹn tái khám', followup, nowLocal());
    }
    r.post('/api/clinical/encounters/:id/finish', ['doctor'], (q) => {
      const e = getEnc(q, q.params.id); ownerOnly(q, e); unlocked(q, e);
      must(q, e.dx_primary_icd, 'Không thể hoàn tất khám khi chưa có chẩn đoán chính');
      const cp = json(e.copied_from, null);
      must(q, !(cp && !cp.reviewed), 'Nội dung sao chép từ lượt khám trước chưa được rà soát; xác nhận đã rà soát trước khi hoàn tất khám', 409);
      const req = legalGet(q, 'clinical.required_fields_on_finish', REQUIRED_DEFAULT);
      const lacking = req.filter(f => !(e[f] != null && String(e[f]).trim()));
      must(q, !lacking.length, `Thiếu thông tin bắt buộc để hoàn tất khám: ${lacking.map(f => FIELD_VI[f] || f).join(', ')}`);
      const fu = q.body.followup_date ?? e.followup_date;
      must(q, !fu || (isDate(fu) && fu >= today()), 'Ngày tái khám không hợp lệ');
      const eventAt = new Date().toISOString();
      return db.tx(() => {
        db.run("UPDATE clinical_encounters SET status = 'completed', completed_at = ?, followup_date = ?, doctor_id = COALESCE(doctor_id, ?), updated_at = CURRENT_TIMESTAMP WHERE id = ?", nowLocal(), fu || null, q.user.id, e.id);
        db.run("UPDATE visits SET status = 'done', finished_at = ? WHERE id = ?", nowLocal(), e.visit_id);
        completions.completeExam(db, q, { encounter_id: e.id, transition: 'finish', actor_user_id: q.user.id, occurred_at: eventAt });
        completions.closeVisit(db, q, { visit_id: e.visit_id, transition: 'finish', source_type: 'encounter_finish', actor_user_id: q.user.id, occurred_at: eventAt });
        syncFollowup({ ...e, doctor_id: e.doctor_id ?? q.user.id }, fu);
        q.audit('finish_exam', 'encounter', e.id, { visit_id: e.visit_id, followup_date: fu || null });
        return { ok: true, status: 'completed' };
      });
    });
    // KB-27: chứng thư số của người ký. Chưa đăng ký chứng thư nào: dùng chứng thư giả lập (mock CA). Đã đăng ký: cần ít nhất một chứng thư còn hiệu lực, chưa thu hồi.
    function needCert(q) {
      const rows = db.all('SELECT * FROM clinical_certs WHERE user_id = ? ORDER BY id DESC', q.user.id);
      if (!rows.length) return { serial: 'MOCK-' + q.user.id, mock: true };
      const now = new Date().toISOString();
      const ok = rows.find(c => !c.revoked_at && c.not_before <= now && c.not_after >= now);
      must(q, ok, rows.every(c => c.revoked_at) ? 'Chứng thư số đã bị thu hồi; không được ký' : 'Chứng thư số đã hết hạn hoặc chưa có hiệu lực; không được ký', 409);
      return ok;
    }
    r.post('/api/clinical/encounters/:id/sign', ['doctor'], (q) => {
      const e = getEnc(q, q.params.id);
      return { ok: true, content_hash: signEncounter(q, e) };
    });
    function signEncounter(q, e) {
      ownerOnly(q, e);
      must(q, e.status === 'completed', 'Chỉ ký được bệnh án đã hoàn tất', 409);
      const lic = needLicense(q);
      const cert = needCert(q);
      const maxAdd = db.get('SELECT COALESCE(MAX(id), 0) AS m FROM clinical_addenda WHERE encounter_id = ?', e.id).m;
      const hash = contentHash(e, maxAdd);
      db.tx(() => {
        db.run("UPDATE clinical_encounters SET status = 'signed', signed_at = ?, signed_by = ?, content_hash = ? WHERE id = ?", nowLocal(), q.user.id, hash, e.id);
        db.run('INSERT INTO clinical_signatures(encounter_id, signed_by, license_no, hash, max_addendum_id) VALUES (?,?,?,?,?)', e.id, q.user.id, lic, hash, maxAdd);
      });
      q.audit('sign', 'encounter', e.id, { hash, cert: cert.serial, note: 'chữ ký nội bộ (băm SHA-256 gồm bệnh án, đơn, chỉ định, kết quả, bổ sung); ký số CA cần tích hợp riêng' });
      return hash;
    }
    // T-2c: băm gồm bệnh án + đơn thuốc + chỉ định/kết quả + bản bổ sung (đến mốc lúc ký) để kiểm tra lại được.
    function contentHash(e, maxAddendumId) {
      const F = ['id', 'visit_id', 'patient_id', 'doctor_id', 'vitals', 'reason', 'history', 'exam', 'extra_allergy', 'dx_primary_icd', 'dx_primary_text', 'dx_secondary', 'conclusion', 'disposition', 'followup_date', 'completed_at'];
      const rxs = db.all('SELECT id, code, rx_type, diagnosis_icd, advice, followup_date, issued_at FROM prescriptions WHERE visit_id = ? ORDER BY id', e.visit_id)
        .map(rx => ({ ...rx, items: db.all('SELECT drug_id, quantity, dose, frequency, route, days, instructions FROM prescription_items WHERE prescription_id = ? ORDER BY id', rx.id) }));
      const orders = db.all('SELECT id, service_id, quantity, result, result_at FROM visit_services WHERE visit_id = ? ORDER BY id', e.visit_id);
      const addenda = db.all('SELECT id, by_user_id, reason, content FROM clinical_addenda WHERE encounter_id = ? AND id <= ? ORDER BY id', e.id, maxAddendumId);
      const enc = Object.fromEntries(F.map(k => [k, e[k] ?? null]));
      for (const k of ['exam_json', 'form_data', 'form_template', 'pregnancy']) if (e[k] != null) enc[k] = e[k];   // chỉ thêm khi có: giữ nguyên băm của bệnh án đã ký trước đây
      const payload = { enc, rxs, orders, addenda };
      return crypto.createHash('sha256').update(JSON.stringify(payload)).digest('hex');
    }
    r.get('/api/clinical/encounters/:id/verify', MED, (q) => {
      const e = getEnc(q, q.params.id);
      const why = requireAccess(q, visitOf(e.visit_id), false, e);
      const sig = db.get('SELECT * FROM clinical_signatures WHERE encounter_id = ? ORDER BY id DESC LIMIT 1', e.id);
      q.audit('verify', 'encounter', e.id, { access: why });
      if (!sig) return { signed: false, valid: false };
      const computed = contentHash(e, sig.max_addendum_id);
      return { signed: true, valid: computed === sig.hash, stored_hash: sig.hash, computed_hash: computed, signed_by: sig.signed_by, signed_at: e.signed_at };
    });
    r.post('/api/clinical/encounters/:id/addendum', ['doctor'], (q) => {
      const e = getEnc(q, q.params.id);
      ownerOnly(q, e);   // T-2d: chỉ bác sĩ phụ trách bổ sung; người khác dùng truy cập khẩn cấp để đọc, không để ghi
      needLicense(q);
      must(q, LOCKED.includes(e.status), 'Bệnh án chưa khóa; hãy sửa trực tiếp', 409);
      must(q, q.body.reason && String(q.body.reason).trim(), 'Cần nêu lý do bổ sung');
      must(q, q.body.content && String(q.body.content).trim(), 'Thiếu nội dung bổ sung');
      const u = db.get('SELECT full_name FROM users WHERE id = ?', q.user.id);
      const id = db.run('INSERT INTO clinical_addenda(encounter_id, by_user_id, by_name, reason, content, before_json) VALUES (?,?,?,?,?,?)',
        e.id, q.user.id, u.full_name, String(q.body.reason), String(q.body.content), seal(e)).id;
      q.audit('addendum', 'encounter', e.id, { addendum_id: id, reason: q.body.reason });
      return { ok: true, id };
    });

    // ---------- Tra cứu bệnh án ----------
    r.get('/api/clinical/records', MED, (q) => {
      const s = String(q.query.q || '').trim();
      must(q, s.length >= 2, 'Nhập ít nhất 2 ký tự để tìm bệnh nhân');
      const like = '%' + s + '%';
      // Tìm bệnh nhân theo phần 'patients' của phạm vi khu vực (khu vực mình + khu vực liên kết phần 'patients') hoặc bệnh nhân mình từng khám.
      // Tìm thấy không có nghĩa xem được bệnh án: bệnh án theo phần 'records'; ngoài phạm vi dùng truy cập khẩn cấp theo mã bệnh nhân.
      const sc = q.scope.sql('branch_id', 'patients');
      const rows = db.all(`SELECT id, code, full_name, dob, gender, phone, COALESCE(branch_id, 1) AS branch_id FROM patients WHERE deleted_at IS NULL AND merged_into IS NULL
        AND (${sc.sql} OR id IN (SELECT patient_id FROM clinical_encounters WHERE doctor_id = ?))
        AND (full_name LIKE ? OR code LIKE ? OR phone_hash = ph_hash(?)) ORDER BY full_name LIMIT 20`, ...sc.params, q.user.id, like, like, s)
        .map(x => ({ ...x, region_id: regionOf(q, x.branch_id), records_visible: q.scope.has(x.branch_id, 'records') }));
      q.audit('search', 'patient_record', null, { q: s, found: rows.length });
      return rows;
    });
    r.get('/api/clinical/records/:patientId', MED, (q) => {
      const pid = Number(q.params.patientId);
      const p = db.get('SELECT id, code, full_name, dob, gender, phone, address, allergy, medical_history, guardian_name FROM patients WHERE id = ?', pid);
      must(q, p, 'Không thấy bệnh nhân', 404);
      const { icd, from, to, doctor_id } = q.query;
      // C-1: chỉ thấy các lượt khám mình có quyền (điều trị / ca chờ cùng chi nhánh / đã từng khám cùng chi nhánh / đang có phá kính).
      const pv = db.all('SELECT id, doctor_id, status, branch_id, patient_id FROM visits WHERE patient_id = ?', pid);
      const reasons = new Map(pv.map(v => [v.id, accessReason(q, v)]));
      must(q, [...reasons.values()].some(Boolean), BG_HINT, 403);
      const enc = db.all(`SELECT e.*, v.code AS visit_code, v.registered_at, u.full_name AS doctor_name FROM clinical_encounters e JOIN visits v ON v.id = e.visit_id LEFT JOIN users u ON u.id = e.doctor_id
        WHERE e.patient_id = ? AND (? IS NULL OR e.dx_primary_icd = ? OR e.dx_secondary LIKE ?) AND (? IS NULL OR substr(v.registered_at,1,10) >= ?)
        AND (? IS NULL OR substr(v.registered_at,1,10) <= ?) AND (? IS NULL OR e.doctor_id = ?) ORDER BY v.registered_at DESC, e.id DESC LIMIT 200`,
        pid, icd ?? null, icd ?? null, `%"${icd ?? ''}"%`, from ?? null, from ?? null, to ?? null, to ?? null, doctor_id ? Number(doctor_id) : null, doctor_id ? Number(doctor_id) : null)
        .filter(e => reasons.get(e.visit_id))
        .map(e => ({ ...loadEncounter(e), prescriptions: db.all('SELECT id, code, rx_type, status, followup_date, issued_at FROM prescriptions WHERE visit_id = ? ORDER BY id', e.visit_id),
          orders: db.all('SELECT vs.id, s.name AS service_name, vs.status, vs.result, vs.result_at FROM visit_services vs JOIN services s ON s.id = vs.service_id WHERE vs.visit_id = ? ORDER BY vs.id', e.visit_id) }));
      const bg = [...reasons.values()].includes('break_glass');
      const srcRegions = [...new Set(pv.filter(v => reasons.get(v.id) === 'linked').map(v => regionOf(q, v.branch_id)))];
      q.audit('view', 'patient_record', pid, { via: 'timeline', filters: { icd, from, to, doctor_id }, ...(srcRegions.length ? { access: 'linked', source_regions: srcRegions } : {}), ...(bg ? { access: 'break_glass', level: 'high' } : {}) });
      return { patient: p, encounters: enc };
    });

    // ---------- Truy cập khẩn cấp ("phá kính") ----------
    // Bác sĩ/điều dưỡng ngoài phạm vi quyền xem bệnh án nhập lý do để được xem hồ sơ trong thời hạn ngắn; quản lý xem lại sau.
    r.post('/api/clinical/break-glass', ['perm:clinical.break_glass'], (q) => {
      const reason = String(q.body.reason ?? '').trim();
      const minLen = legalGet(q, 'clinical.break_glass.min_reason_length', 15);
      must(q, reason.length >= minLen, `Cần nêu lý do truy cập khẩn cấp (tối thiểu ${minLen} ký tự)`);
      const p = q.body.patient_id != null ? db.get('SELECT id, branch_id FROM patients WHERE id = ? AND deleted_at IS NULL', Number(q.body.patient_id))
        : db.get('SELECT id, branch_id FROM patients WHERE code = ? AND deleted_at IS NULL', String(q.body.patient_code ?? ''));
      must(q, p, 'Không thấy bệnh nhân', 404);
      const minutes = Number(legalGet(q, 'clinical.break_glass.minutes', 60));
      const now = new Date(), exp = new Date(now.getTime() + minutes * 60000);
      const id = db.run('INSERT INTO clinical_break_glass(user_id, user_branch_id, patient_id, patient_branch_id, reason, granted_at, expires_at) VALUES (?,?,?,?,?,?,?)',
        q.user.id, userBranch(q), p.id, p.branch_id ?? 1, reason, now.toISOString(), exp.toISOString()).id;
      q.audit('break_glass', 'patient_record', p.id, { level: 'high', grant_id: id, reason, expires_at: exp.toISOString(), source_region: regionOf(q, p.branch_id) });
      return { ok: true, grant_id: id, expires_at: exp.toISOString(), minutes };
    });
    // Danh sách cho quản lý xem lại (quản lý theo chi nhánh của người truy cập hoặc của bệnh nhân).
    r.get('/api/clinical/break-glass', ['manager'], (q) => {
      const all = 0, b = userBranch(q);
      const pending = q.query.pending === '1' ? 1 : 0;
      const rows = db.all(`SELECT g.*, u.full_name AS user_name, p.full_name AS patient_name, p.code AS patient_code FROM clinical_break_glass g
        JOIN users u ON u.id = g.user_id JOIN patients p ON p.id = g.patient_id
        WHERE (? = 1 OR COALESCE(g.user_branch_id, 1) = ? OR COALESCE(g.patient_branch_id, 1) = ?) AND (? = 0 OR g.reviewed_at IS NULL)
        ORDER BY g.id DESC LIMIT 500`, all, b, b, pending);
      q.audit('list_break_glass', 'patient_record', null, { count: rows.length });
      return rows;
    });
    r.post('/api/clinical/break-glass/:id/review', ['manager'], (q) => {
      const g = db.get('SELECT * FROM clinical_break_glass WHERE id = ?', Number(q.params.id));
      must(q, g, 'Không thấy lượt truy cập khẩn cấp', 404);
      must(q, g.user_id !== q.user.id, 'Không tự xem xét lượt truy cập của chính mình', 403);
      must(q, [g.user_branch_id ?? 1, g.patient_branch_id ?? 1].includes(userBranch(q)), 'Lượt truy cập thuộc chi nhánh khác', 403);
      must(q, !g.reviewed_at, 'Đã được xem xét', 409);
      must(q, ['justified', 'violation'].includes(q.body.outcome), 'Kết quả xem xét phải là justified hoặc violation');
      must(q, q.body.note && String(q.body.note).trim(), 'Cần ghi nhận xét');
      db.run("UPDATE clinical_break_glass SET reviewed_by = ?, reviewed_at = ?, review_outcome = ?, review_note = ?, revoked_at = COALESCE(revoked_at, ?) WHERE id = ?",
        q.user.id, new Date().toISOString(), q.body.outcome, String(q.body.note), new Date().toISOString(), g.id);
      q.audit('break_glass_review', 'patient_record', g.patient_id, { level: 'high', grant_id: g.id, outcome: q.body.outcome });
      return { ok: true };
    });
    r.get('/api/clinical/records/:patientId/access-log', ['admin', 'manager'], (q) => {
      const pid = String(Number(q.params.patientId));
      q.audit('export_access_log', 'patient_record', pid);
      return db.all("SELECT id, at, user_id, username, action, detail FROM audit_log WHERE entity = 'patient_record' AND entity_id = ? ORDER BY id DESC LIMIT 1000", pid);
    });

    // ---------- Mẫu đơn ----------
    r.get('/api/clinical/templates', ['doctor'], (q) =>
      db.all('SELECT * FROM rx_templates WHERE deleted_at IS NULL AND (owner_id = ? OR shared = 1) ORDER BY name', q.user.id).map(t => ({ ...t, items: json(t.items, []) })));
    r.post('/api/clinical/templates', ['doctor'], (q) => {
      const b = q.body;
      must(q, b.name && Array.isArray(b.items) && b.items.length, 'Mẫu cần tên và ít nhất một thuốc');
      for (const it of b.items) must(q, db.get('SELECT 1 FROM drugs WHERE id = ?', Number(it.drug_id)), `Không thấy thuốc id=${it.drug_id}`, 404);
      const id = db.run('INSERT INTO rx_templates(name, owner_id, shared, items, advice) VALUES (?,?,?,?,?)', String(b.name), q.user.id, b.shared ? 1 : 0, JSON.stringify(b.items), b.advice ?? null).id;
      q.audit('create', 'rx_template', id); return { id };
    });
    r.del('/api/clinical/templates/:id', ['doctor'], (q) => {
      const t = db.get('SELECT * FROM rx_templates WHERE id = ? AND deleted_at IS NULL', Number(q.params.id));
      must(q, t, 'Không thấy mẫu', 404);
      must(q, t.owner_id === q.user.id, 'Chỉ chủ mẫu được xóa', 403);
      db.run('UPDATE rx_templates SET deleted_at = CURRENT_TIMESTAMP WHERE id = ?', t.id);
      q.audit('delete', 'rx_template', t.id); return { ok: true };
    });

    // ---------- Giấy nghỉ ốm / chuyển tuyến ----------
    r.post('/api/clinical/encounters/:id/documents', ['doctor'], (q) => {
      const e = getEnc(q, q.params.id); ownerOnly(q, e);
      needLicense(q);
      const b = q.body, type = b.doc_type;
      must(q, ['sick_leave', 'referral'].includes(type), 'Loại giấy không hợp lệ (sick_leave | referral)');
      must(q, e.dx_primary_icd, 'Cần có chẩn đoán chính trước khi cấp giấy');
      let content, facilityCode = null;
      if (type === 'sick_leave') {
        const max = q.legal.sick_leave?.max_days_per_certificate ?? 30;   // tham số đề xuất, cần pháp chế xác nhận
        must(q, isDate(b.from_date) && isDate(b.to_date) && b.from_date <= b.to_date, 'Ngày nghỉ không hợp lệ');
        const days = Math.round((Date.parse(b.to_date) - Date.parse(b.from_date)) / 86400e3) + 1;
        must(q, days <= max, `Mỗi giấy nghỉ ốm tối đa ${max} ngày (nhập ${days})`);
        must(q, b.employer && String(b.employer).trim(), 'Thiếu đơn vị nơi người bệnh làm việc');
        // KB-24: cảnh báo khoảng nghỉ chồng với giấy còn hiệu lực của cùng bệnh nhân (cần xác nhận)
        const overlaps = db.all("SELECT id, code, content FROM clinical_documents WHERE patient_id = ? AND doc_type = 'sick_leave' AND status = 'issued'", e.patient_id)
          .filter(d => { const c = json(d.content, {}); return c.from_date <= b.to_date && c.to_date >= b.from_date; });
        if (overlaps.length && !b.confirm_overlap) return { ok: false, needs_confirmation: true, warning: `Khoảng nghỉ chồng với giấy `, overlaps: overlaps.map(d => ({ id: d.id, code: d.code })) };
        content = { from_date: b.from_date, to_date: b.to_date, days, employer: b.employer, note: b.note || null, treatment: b.treatment || 'ngoại trú' };
      } else {
        must(q, b.to_facility && b.reason && String(b.reason).trim(), 'Thiếu nơi chuyển đến hoặc lý do chuyển tuyến');
        const vis = db.get('SELECT payer FROM visits WHERE id = ?', e.visit_id);
        if (vis.payer === 'bhyt' || b.to_facility_code) must(q, /^\d{5}$/.test(String(b.to_facility_code ?? '')), 'Chuyển tuyến BHYT cần mã cơ sở KCB nơi nhận (5 chữ số)');
        facilityCode = b.to_facility_code ? String(b.to_facility_code) : null;
        content = { to_facility: b.to_facility, to_facility_code: facilityCode, reason: b.reason, summary: b.summary || [e.dx_primary_text, e.conclusion].filter(Boolean).join('. ') || null, treatment_given: b.treatment_given || null, transport: b.transport || null };
      }
      content.diagnosis = { icd: e.dx_primary_icd, text: e.dx_primary_text };
      // Số giấy liên tục theo năm và loại giấy (giấy hủy vẫn giữ số).
      const year = Number(today().slice(0, 4));
      return db.tx(() => {
        const yearNo = db.get('SELECT COALESCE(MAX(year_no), 0) + 1 AS n FROM clinical_documents WHERE doc_type = ? AND doc_year = ?', type, year).n;
        const code = `${type === 'sick_leave' ? 'NO' : 'CT'}${year}-${pad(yearNo, 5)}`;
        const id = db.run('INSERT INTO clinical_documents(code, doc_type, encounter_id, visit_id, patient_id, content, issued_by, year_no, doc_year, facility_code) VALUES (?,?,?,?,?,?,?,?,?,?)',
          code, type, e.id, e.visit_id, e.patient_id, JSON.stringify(content), q.user.id, yearNo, year, facilityCode).id;
        q.audit('issue_document', 'clinical_document', id, { type, code });
        return { id, code, year_no: yearNo };
      });
    });
    r.post('/api/clinical/documents/:id/cancel', ['doctor'], (q) => {
      const d = db.get('SELECT * FROM clinical_documents WHERE id = ?', Number(q.params.id));
      must(q, d, 'Không thấy giấy', 404);
      must(q, d.issued_by === q.user.id, 'Chỉ người cấp được hủy', 403);
      must(q, d.status === 'issued', 'Giấy đã hủy', 409);
      must(q, q.body.reason && String(q.body.reason).trim(), 'Cần nêu lý do hủy');
      db.run("UPDATE clinical_documents SET status = 'cancelled', cancel_reason = ? WHERE id = ?", String(q.body.reason), d.id);
      q.audit('cancel', 'clinical_document', d.id, { reason: q.body.reason }); return { ok: true };
    });
    r.get('/api/clinical/documents/:id/print', ['doctor', 'nurse'], (q) => {
      const d = db.get('SELECT * FROM clinical_documents WHERE id = ?', Number(q.params.id));
      must(q, d, 'Không thấy giấy', 404);
      requireAccess(q, visitOf(d.visit_id), false);
      const c = json(d.content, {});
      const p = db.get('SELECT * FROM patients WHERE id = ?', d.patient_id);
      const doc = db.get('SELECT full_name, practice_license_no, branch_id FROM users WHERE id = ?', d.issued_by);
      const br = db.get('SELECT * FROM branches WHERE id = ?', doc.branch_id || 1);
      q.audit('print', 'clinical_document', d.id);
      q.audit('view', 'patient_record', d.patient_id, { document_id: d.id, via: 'print' });
      const head = `<div class="hd"><div><h2>${esc(br?.name)}</h2><div>${esc(br?.address)}</div><div>Giấy phép KCB: ${esc(br?.license_no)}</div></div><div style="text-align:right">Số: <b>${esc(d.code)}</b>${d.year_no ? `<br>Số thứ tự ${esc(d.year_no)}/${esc(d.doc_year)}` : ''}${d.status === 'cancelled' ? '<br><span class="copy">ĐÃ HỦY</span>' : ''}</div></div>`;
      const sign = `<div class="sign">Ngày ${esc(String(d.issued_at).slice(0, 10))}<br>Bác sĩ<br><br><br><b>${esc(doc.full_name)}</b><br>Số CCHN: ${esc(doc.practice_license_no)}</div>`;
      const who = `<div>Họ tên: <b>${esc(p.full_name)}</b> &nbsp; Ngày sinh: ${esc(p.dob)} &nbsp; Giới: ${esc(GENDER_VI[p.gender] || p.gender || "")}</div><div>Địa chỉ: ${esc(p.address)}</div>`;
      const body = d.doc_type === 'sick_leave'
        ? `${head}<h1>GIẤY CHỨNG NHẬN NGHỈ VIỆC HƯỞNG BẢO HIỂM XÃ HỘI</h1>${who}<div>Số thẻ BHYT/sổ BHXH: ${esc(p.insurance_no)}</div><div>Đơn vị làm việc: ${esc(c.employer)}</div>
           <div>Chẩn đoán: <b>${esc(c.diagnosis?.text)}</b> (${esc(c.diagnosis?.icd)})</div><div>Phương pháp điều trị: ${esc(c.treatment)}</div>
           <div>Số ngày nghỉ: <b>${esc(c.days)}</b> ngày, từ ${esc(c.from_date)} đến hết ${esc(c.to_date)}</div>${c.note ? `<div>Ghi chú: ${esc(c.note)}</div>` : ''}${sign}`
        : `${head}<h1>GIẤY CHUYỂN TUYẾN KHÁM BỆNH, CHỮA BỆNH</h1>${who}<div>Chuyển đến: <b>${esc(c.to_facility)}</b>${c.to_facility_code ? `(mã cơ sở KCB ${esc(c.to_facility_code)})` : ''}</div>
           <div>Chẩn đoán: <b>${esc(c.diagnosis?.text)}</b> (${esc(c.diagnosis?.icd)})</div><div>Lý do chuyển tuyến: ${esc(c.reason)}</div>
           <div>Tóm tắt bệnh án: ${esc(c.summary)}</div><div>Thuốc/kỹ thuật đã sử dụng: ${esc(c.treatment_given)}</div><div>Phương tiện vận chuyển: ${esc(c.transport)}</div>${sign}`;
      return q.file(PAGE(d.code, body), 'text/html; charset=utf-8');
    });

    // ---------- Tính năng mở rộng (modules/clinical/ext.js) ----------
    // Báo cáo lâm sàng theo phần 'reports' của phạm vi khu vực; ?branch_id= thu hẹp về một chi nhánh trong phạm vi.
    function reportScope(q, col) {
      const s = q.scope.sql(col, 'reports');
      let sql = s.sql; const params = [...s.params];
      if (q.query.branch_id) {
        const b = Number(q.query.branch_id);
        must(q, Number.isInteger(b) && q.scope.has(b, 'reports'), 'Chi nhánh ngoài phạm vi báo cáo của bạn', 403);
        sql += ` AND COALESCE(${col}, 1) = ?`; params.push(b);
      }
      return { sql: `(${sql})`, params };
    }
    const H = { reportScope, applyDraft, applyVitals, needCert, signEncounter, srcDetail, regionOf, db, must, getEnc, ownerOnly, unlocked, requireAccess, visitOf, accessReason, json, norm, esc, isDate, today, MED, PAGE, GENDER_VI, ageMonths,
      userBranch, needLicense, legalGet, BG_HINT, seal, unseal, dayKey, pad, rxBundle, liveIntegrations: () => ctx.liveIntegrations };
    ext.routes(r, ctx, H);
    w2.routes(r, ctx, H);
    completions.routes(r, ctx);
    assignments.routes(r, ctx);
  },
};
