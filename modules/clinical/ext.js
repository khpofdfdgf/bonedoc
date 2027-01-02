// Phần mở rộng của module clinical (giai đoạn 2-4): mẫu bệnh án theo chuyên khoa, khám theo hệ cơ quan, gợi ý triệu chứng,
// sao chép có rà soát, tệp đính kèm, liều theo cân nặng / liều tối đa, thư viện dặn dò, đơn mẫu/kê lại, bệnh mạn tính,
// hàng đợi liên thông đơn thuốc quốc gia, QR đơn thuốc, ký số giấy (mock), báo cáo tái khám đúng hẹn, kiểm tra CĐHA.
// Được nạp từ modules/clinical.js (trình nạp chỉ đọc tệp .js ở cấp đầu của thư mục modules).
const runtime = require('../../core/runtime');
const crypto = require('node:crypto');
const C = require('../../core/crypto');
const D = require('./ext_data');
const adapter = require('./adapter');
const qr = require('./qr');
const refill = require('./refill');   // KB-26 (Đợt 9b): nhắc người bệnh mạn tính sắp hết thuốc
const voiceScribe = require('./voice_scribe');

const MAX_ATTEMPTS = 5;
const nationalInFlight = new Set();
const ALLOWED_EXT = { pdf: 'application/pdf', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif',
  dcm: 'application/dicom', txt: 'text/plain; charset=utf-8', csv: 'text/csv; charset=utf-8',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' };
const MAGIC = { pdf: (b) => b.subarray(0, 4).toString('latin1') === '%PDF', jpg: (b) => b[0] === 0xFF && b[1] === 0xD8 && b[2] === 0xFF, jpeg: (b) => b[0] === 0xFF && b[1] === 0xD8 && b[2] === 0xFF,
  png: (b) => b[0] === 0x89 && b.subarray(1, 4).toString('latin1') === 'PNG', gif: (b) => b.subarray(0, 3).toString('latin1') === 'GIF',
  webp: (b) => b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP',
  dcm: (b) => b.length > 132 && b.subarray(128, 132).toString('latin1') === 'DICM',
  docx: (b) => b[0] === 0x50 && b[1] === 0x4B, xlsx: (b) => b[0] === 0x50 && b[1] === 0x4B,
  txt: (b) => !b.includes(0), csv: (b) => !b.includes(0) };
const PART_MAX = 1_000_000;   // byte thô tối đa mỗi phần tải lên (lõi giới hạn thân yêu cầu 2 MB)

const nowIso = () => new Date().toISOString();
const csvCell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
const FIELD_KEY = /^[a-z][a-z0-9_]{0,39}$/;

module.exports = {
  migrate(db, h) {
    db.exec(`
    CREATE TABLE IF NOT EXISTS clinical_enc_templates(
      id INTEGER PRIMARY KEY, name TEXT NOT NULL, specialty TEXT, fields TEXT NOT NULL,      -- fields: JSON [{key,label,type,options?}]
      version INTEGER DEFAULT 1, builtin INTEGER DEFAULT 0, active INTEGER DEFAULT 1, created_by INTEGER, created_at TEXT DEFAULT CURRENT_TIMESTAMP, updated_at TEXT);
    CREATE TABLE IF NOT EXISTS clinical_advice(
      id INTEGER PRIMARY KEY, text TEXT NOT NULL UNIQUE, builtin INTEGER DEFAULT 0, active INTEGER DEFAULT 1, created_by INTEGER);
    CREATE TABLE IF NOT EXISTS clinical_dosing(
      ingredient TEXT PRIMARY KEY, max_mg_day_adult REAL, child_mg_kg_day REAL, child_mg_kg_dose REAL, note TEXT);
    CREATE TABLE IF NOT EXISTS clinical_lab_refs(
      id INTEGER PRIMARY KEY, name TEXT NOT NULL, unit TEXT, gender TEXT, age_from REAL DEFAULT 0, age_to REAL DEFAULT 200,
      ref_low REAL, ref_high REAL, crit_low REAL, crit_high REAL);
    CREATE TABLE IF NOT EXISTS clinical_attachments(
      id INTEGER PRIMARY KEY, encounter_id INTEGER NOT NULL, patient_id INTEGER NOT NULL, name TEXT NOT NULL, ext TEXT NOT NULL, mime TEXT, size INTEGER NOT NULL,
      parts INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'uploading', sha256 TEXT, uploaded_by INTEGER NOT NULL, created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      deleted_at TEXT, delete_reason TEXT);
    CREATE TABLE IF NOT EXISTS clinical_attachment_parts(
      attachment_id INTEGER NOT NULL, n INTEGER NOT NULL, data_enc TEXT NOT NULL, raw_size INTEGER NOT NULL, PRIMARY KEY(attachment_id, n));   -- nội dung đã mã hóa AES-256-GCM
    CREATE TABLE IF NOT EXISTS clinical_order_codes(
      visit_service_id INTEGER PRIMARY KEY, code TEXT UNIQUE NOT NULL);                                              -- mã vạch phiếu chỉ định
    CREATE TABLE IF NOT EXISTS clinical_national_queue(
      id INTEGER PRIMARY KEY, prescription_id INTEGER NOT NULL UNIQUE, status TEXT NOT NULL DEFAULT 'pending',        -- pending | sent | error | failed
      attempts INTEGER DEFAULT 0, last_error TEXT, next_try_at TEXT, national_rx_code TEXT, created_at TEXT DEFAULT CURRENT_TIMESTAMP, sent_at TEXT);
    CREATE TABLE IF NOT EXISTS clinical_chronic(
      id INTEGER PRIMARY KEY, patient_id INTEGER NOT NULL, icd TEXT NOT NULL, name TEXT, targets TEXT NOT NULL,       -- targets: JSON [{metric,label,unit,low?,high?,source?}]
      status TEXT DEFAULT 'active', started_at TEXT, created_by INTEGER, created_at TEXT DEFAULT CURRENT_TIMESTAMP, closed_at TEXT, close_reason TEXT);
    CREATE INDEX IF NOT EXISTS ix_clin_chronic_pt ON clinical_chronic(patient_id);
    CREATE TABLE IF NOT EXISTS clinical_doc_signatures(
      id INTEGER PRIMARY KEY, document_id INTEGER NOT NULL, signed_by INTEGER NOT NULL, hash TEXT NOT NULL, signature TEXT NOT NULL, provider TEXT, mode TEXT,
      at TEXT DEFAULT CURRENT_TIMESTAMP);
    `);
    for (const [col, ddl] of [['exam_json', 'TEXT'], ['form_template', 'TEXT'], ['form_data', 'TEXT'], ['pregnancy', 'TEXT'], ['copied_from', 'TEXT']])
      if (!db.hasColumn('clinical_encounters', col)) db.exec(`ALTER TABLE clinical_encounters ADD COLUMN ${col} ${ddl}`);
    for (const [col, ddl] of [['year_no', 'INTEGER'], ['doc_year', 'INTEGER'], ['facility_code', 'TEXT']])
      if (!db.hasColumn('clinical_documents', col)) db.exec(`ALTER TABLE clinical_documents ADD COLUMN ${col} ${ddl}`);
    db.exec('CREATE UNIQUE INDEX IF NOT EXISTS ux_clin_doc_year_no ON clinical_documents(doc_type, doc_year, year_no) WHERE year_no IS NOT NULL');
    db.tx(() => {
      if (!db.get('SELECT 1 FROM clinical_enc_templates LIMIT 1'))
        for (const t of D.ENC_TEMPLATES) db.run('INSERT INTO clinical_enc_templates(name, specialty, fields, builtin) VALUES (?,?,?,1)', t.name, t.specialty, JSON.stringify(t.fields));
      if (!db.get('SELECT 1 FROM clinical_advice LIMIT 1'))
        for (const a of D.ADVICE) db.run('INSERT OR IGNORE INTO clinical_advice(text, builtin) VALUES (?,1)', a);
      if (!db.get('SELECT 1 FROM clinical_dosing LIMIT 1'))
        for (const [ing, max, kgDay, kgDose, note] of D.DOSING) db.run('INSERT OR IGNORE INTO clinical_dosing(ingredient, max_mg_day_adult, child_mg_kg_day, child_mg_kg_dose, note) VALUES (?,?,?,?,?)', ing, max, kgDay, kgDose, note);
      if (!db.get('SELECT 1 FROM clinical_lab_refs LIMIT 1'))
        for (const r of D.LAB_REFS) db.run('INSERT INTO clinical_lab_refs(name, unit, gender, age_from, age_to, ref_low, ref_high, crit_low, crit_high) VALUES (?,?,?,?,?,?,?,?,?)', ...r);
    });
    refill.migrate(db);
  },

  // ---- Hàm dùng chung cho clinical.js ----
  strengthMg(strength) {
    const m = String(strength || '').match(/([\d]+(?:[.,]\d+)?)\s*(mg|g|mcg|µg|ug)\b/i);
    if (!m) return null;
    const n = Number(m[1].replace(',', '.')), u = m[2].toLowerCase();
    return u === 'g' ? n * 1000 : (u === 'mg' ? n : n / 1000);
  },
  // Cảnh báo liều tối đa/ngày. items: [{drug, per_dose_units, times_per_day}]. Trẻ em (< 18 tuổi) dùng mg/kg/ngày nếu có.
  doseWarnings(h, enc, patient, items) {
    const { db, norm, ageMonths } = h;
    const out = [], vit = h.json(enc?.vitals, {}), weight = Number(vit.weight) || null, months = ageMonths(patient?.dob);
    const child = months != null && months < 216;
    for (const it of items) {
      if (it.per_dose_units == null || it.times_per_day == null) continue;
      const ai = norm(it.drug.active_ingredient);
      if (/[+,;/]/.test(ai)) continue;
      const ref = db.all('SELECT * FROM clinical_dosing').find(x => ai.includes(x.ingredient));
      const mg = module.exports.strengthMg(it.drug.strength);
      if (!ref || !mg) continue;
      const daily = it.per_dose_units * mg * it.times_per_day;
      let limit = ref.max_mg_day_adult, basis = 'liều tối đa người lớn';
      if (child && ref.child_mg_kg_day) {
        if (!weight) { out.push({ key: `maxdose:${it.drug.id}`, kind: 'max_dose', severity: 'moderate', blocking: false, drug_ids: [it.drug.id], message: `${it.drug.name}: bệnh nhân dưới 18 tuổi nhưng chưa ghi cân nặng nên chưa kiểm tra được liều theo mg/kg` }); continue; }
        limit = Math.min(ref.max_mg_day_adult ?? Infinity, ref.child_mg_kg_day * weight); basis = `${ref.child_mg_kg_day} mg/kg/ngày × ${weight} kg`;
      }
      if (limit != null && daily > limit + 1e-9)
        out.push({ key: `maxdose:${it.drug.id}`, kind: 'max_dose', severity: 'severe', blocking: true,   // vượt liều tối đa: bác sĩ vẫn kê được nhưng phải ghi lý do (override_reasons), như dị ứng/tương tác nặng
           drug_ids: [it.drug.id],
          message: `${it.drug.name} (${it.drug.active_ingredient}): liều ${Math.round(daily)} mg/ngày vượt mức tối đa ${Math.round(limit)} mg/ngày (${basis}). ${ref.note || ''}`.trim() });
    }
    return out;
  },
  // Cảnh báo trước khi chỉ định CT/X-quang: dị ứng cản quang, thai kỳ.
  imagingWarnings(h, enc, service) {
    const { db, norm, ageMonths } = h;
    if (service.category !== 'imaging') return [];
    const n = norm(service.name), p = db.get('SELECT dob, gender, allergy, medical_history FROM patients WHERE id = ?', enc.patient_id);
    const ct = /\bct\b|cat lop|can quang/.test(n) && !/khong can quang/.test(n);
    const xray = /x[- ]?quang|xquang|\bxq\b|\bct\b|cat lop|chup/.test(n) && !/sieu am|mri|cong huong/.test(n);
    const out = [];
    const hx = norm([p.allergy, enc.extra_allergy].filter(Boolean).join('; '));
    if (ct && /can quang|iod|contrast|thuoc can quang/.test(hx)) out.push({ key: 'contrast_allergy', message: 'Bệnh nhân có tiền sử dị ứng thuốc cản quang/iod; cân nhắc trước khi chỉ định chụp có cản quang' });
    const months = ageMonths(p.dob), fertile = p.gender === 'female' && months != null && months >= 10 * 12 && months <= 55 * 12;
    if (xray && (enc.pregnancy === 'yes' || /\bthai\b|mang thai/.test(norm(p.medical_history))))
      out.push({ key: 'pregnancy', message: 'Bệnh nhân đang mang thai hoặc có ghi nhận thai kỳ; tia X/CT có nguy cơ cho thai nhi, cân nhắc phương pháp khác' });
    else if (xray && fertile && enc.pregnancy !== 'no')
      out.push({ key: 'pregnancy_unknown', message: 'Chưa xác nhận tình trạng thai kỳ của bệnh nhân nữ trong độ tuổi sinh sản; hỏi và ghi vào bệnh án trước khi chụp' });
    return out;
  },
  stockOf(h, drugId, branchId) {
    try {
      return h.db.get("SELECT COALESCE(SUM(qty_on_hand), 0) AS n FROM ph_batches WHERE drug_id = ? AND branch_id = ? AND status = 'ok' AND expiry_date >= ? AND qty_on_hand > 0", drugId, branchId, h.today()).n;
    } catch { return null; }   // module kho chưa nạp
  },
  newOrderCode(h, visitServiceId) {
    const { db } = h, prefix = `CD${h.dayKey()}-`;
    for (let i = 0; i < 5; i++) {
      const n = db.get('SELECT COALESCE(MAX(CAST(substr(code, ?) AS INTEGER)), 0) AS n FROM clinical_order_codes WHERE code LIKE ?', prefix.length + 1, prefix + '%').n + 1;
      try { db.run('INSERT INTO clinical_order_codes(visit_service_id, code) VALUES (?,?)', visitServiceId, prefix + h.pad(n, 4)); return prefix + h.pad(n, 4); } catch { /* trùng: thử lại */ }
    }
    return null;
  },
  labRefFor(h, name, gender, ageYears) {
    const n = h.norm(name), g = /^(m|nam)/i.test(String(gender ?? '').trim()) ? 'M' : /^(f|nu)/i.test(h.norm(gender)) ? 'F' : null;
    const rows = h.db.all('SELECT * FROM clinical_lab_refs').filter(r => new RegExp(`(^|[^a-z0-9])${r.name}([^a-z0-9]|$)`).test(n) && (ageYears == null || (ageYears >= r.age_from && ageYears < r.age_to)));
    return rows.find(r => r.gender && r.gender === g) || rows.find(r => !r.gender) || null;
  },
  qrSvg: qr.svg,

  // Gửi đơn lên hệ thống quốc gia (adapter mock), ghi hàng đợi; lỗi thì thử lại tối đa 5 lần.
  submitNational(h, rx, userId) {
    const { db } = h;
    const bundle = h.rxBundle(rx);
    const payload = adapter.buildPayload(bundle);
    const mode = db.get("SELECT value FROM settings WHERE key = 'clinical.national_rx_mode'")?.value || 'mock';
    let row = db.get('SELECT * FROM clinical_national_queue WHERE prescription_id = ?', rx.id);
    if (!row) { db.run("INSERT INTO clinical_national_queue(prescription_id, status, attempts) VALUES (?, 'pending', 0)", rx.id); row = db.get('SELECT * FROM clinical_national_queue WHERE prescription_id = ?', rx.id); }
    if (row.status === 'failed') db.run("UPDATE clinical_national_queue SET status = 'pending', attempts = 0 WHERE id = ?", row.id);   // gửi thủ công lại sau khi quá số lần tự động
    try {
      const live = h.liveIntegrations?.();
      let liveOn = false;
      try { liveOn = !!live?.get(db, 'national_rx')?.enabled; } catch { /* chưa có bảng cấu hình */ }
      if (liveOn) {
        if (nationalInFlight.has(rx.id)) return { ok: true, queued: true, queue_status: 'sending', mode: 'live' };
        nationalInFlight.add(rx.id);
        setImmediate(async () => {
          const qrow = db.get('SELECT status FROM clinical_national_queue WHERE prescription_id = ?', rx.id);
          if (qrow?.status === 'sent') { nationalInFlight.delete(rx.id); return; }
          try {
            const out = await live.execute(db, 'national_rx', 'submit', payload, { headers: { 'Idempotency-Key': `rx-${rx.id}-${rx.code}` } });
            const d = out.data || {}, m = out.mapped || {};
            const code = m.national_rx_code ?? d.national_rx_code ?? d.code ?? null;
            if (!code) throw new Error('Cổng không trả mã đơn thuốc');
            db.run('UPDATE prescriptions SET national_rx_code = ? WHERE id = ?', code, rx.id);
            db.run("UPDATE clinical_national_queue SET status = 'sent', attempts = attempts + 1, last_error = NULL, national_rx_code = ?, sent_at = ?, next_try_at = NULL WHERE prescription_id = ?", code, nowIso(), rx.id);
          } catch (e) {
            const attempts = (db.get('SELECT attempts FROM clinical_national_queue WHERE prescription_id = ?', rx.id)?.attempts ?? 0) + 1;
            const failed = attempts >= MAX_ATTEMPTS;
            db.run('UPDATE clinical_national_queue SET status = ?, attempts = ?, last_error = ?, next_try_at = ? WHERE prescription_id = ?',
              failed ? 'failed' : 'error', attempts, String(e.message || e).slice(0, 300), failed ? null : new Date(Date.now() + 2 ** attempts * 60000).toISOString(), rx.id);
          } finally { nationalInFlight.delete(rx.id); }
        });
        return { ok: true, queued: true, queue_status: 'sending', mode: 'live' };
      }
      if (mode === 'mock') {   // thử nghiệm lỗi mạng: settings clinical.national_rx_mock_fail = số lần lỗi còn lại
        const left = Number(db.get("SELECT value FROM settings WHERE key = 'clinical.national_rx_mock_fail'")?.value || 0);
        if (left > 0) { db.run("INSERT INTO settings(key, value) VALUES ('clinical.national_rx_mock_fail', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", String(left - 1)); throw new Error('Mô phỏng: hệ thống quốc gia không phản hồi'); }
      }
      const res = adapter.submit(payload, mode);
      db.run('UPDATE prescriptions SET national_rx_code = ? WHERE id = ?', res.national_rx_code, rx.id);
      db.run("UPDATE clinical_national_queue SET status = 'sent', attempts = attempts + 1, last_error = NULL, national_rx_code = ?, sent_at = ?, next_try_at = NULL WHERE prescription_id = ?", res.national_rx_code, nowIso(), rx.id);
      return { ok: true, ...res, payload: adapter.buildPayload({ ...bundle, rx: { ...rx, national_rx_code: res.national_rx_code } }), queue_status: 'sent' };
    } catch (err) {
      const attempts = (db.get('SELECT attempts FROM clinical_national_queue WHERE prescription_id = ?', rx.id)?.attempts ?? 0) + 1;
      const failed = attempts >= MAX_ATTEMPTS;
      db.run('UPDATE clinical_national_queue SET status = ?, attempts = ?, last_error = ?, next_try_at = ? WHERE prescription_id = ?',
        failed ? 'failed' : 'error', attempts, String(err.message).slice(0, 300), failed ? null : new Date(Date.now() + 2 ** attempts * 60000).toISOString(), rx.id);
      return { ok: false, queued: true, queue_status: failed ? 'failed' : 'error', attempts, error: err.message, mode };
    }
  },
  processNationalQueue(h) {
    const due = h.db.all("SELECT prescription_id FROM clinical_national_queue WHERE status = 'error' AND attempts < ? AND (next_try_at IS NULL OR next_try_at <= ?) ORDER BY id LIMIT 50", MAX_ATTEMPTS, nowIso());
    let sent = 0;
    for (const d of due) {
      const rx = h.db.get('SELECT * FROM prescriptions WHERE id = ?', d.prescription_id);
      if (rx && rx.status !== 'cancelled' && module.exports.submitNational(h, rx, null).ok) sent++;
    }
    return { processed: due.length, sent };
  },

  // Ký giấy chuyển tuyến / nghỉ ốm (mock CA). Dùng cho route đơn lẻ và ký hàng loạt.
  signDoc(h, q, d) {
    const { db, must, needLicense } = h;
    must(q, d, 'Không thấy giấy', 404);
    must(q, d.issued_by === q.user.id, 'Chỉ người cấp được ký', 403);
    must(q, d.status === 'issued', 'Giấy đã hủy', 409);
    needLicense(q);
    const cert = h.needCert(q);
    const mode = db.get("SELECT value FROM settings WHERE key = 'clinical.sign_mode'")?.value || 'mock';
    must(q, mode === 'mock', 'Chỉ hỗ trợ chế độ mock; cần đăng ký nhà cung cấp chữ ký số để ký thật', 501);
    const hash = crypto.createHash('sha256').update(`${d.code}|${d.doc_type}|${d.content}|${d.patient_id}|${d.issued_by}`).digest('hex');
    const signature = 'MOCK-SIG-' + crypto.createHmac('sha256', C.sha256('docsig:' + (process.env.CLINIC_KEY || 'k'))).update(hash).digest('hex').slice(0, 32).toUpperCase();
    db.run('INSERT INTO clinical_doc_signatures(document_id, signed_by, hash, signature, provider, mode) VALUES (?,?,?,?,?,?)', d.id, q.user.id, hash, signature, 'MOCK CA', mode);
    q.audit('sign_document', 'clinical_document', d.id, { mode, cert: cert.serial, note: 'chữ ký mô phỏng; cần nhà cung cấp chữ ký số để có giá trị pháp lý' });
    return { ok: true, mode, hash, signature, note: 'Chữ ký mô phỏng, chưa có giá trị pháp lý' };
  },

  // Chuỗi chỉ số theo mục tiêu của một bệnh mạn tính (dùng cho biểu đồ và báo cáo KB-29).
  chronicSeries(h, c) {
    const { db, json, norm } = h;
    const encs = db.all("SELECT e.id, e.vitals, COALESCE(e.completed_at, v.started_at, v.registered_at) AS at FROM clinical_encounters e JOIN visits v ON v.id = e.visit_id WHERE e.patient_id = ? ORDER BY v.registered_at, e.id", c.patient_id);
    const labs = db.all(`SELECT lv.name, lv.value, COALESCE(lo.approved_at, lo.entered_at, vs.created_at) AS at FROM clinical_lab_values lv JOIN clinical_lab_orders lo ON lo.id = lv.lab_id
      JOIN visit_services vs ON vs.id = lo.visit_service_id JOIN visits v ON v.id = vs.visit_id WHERE v.patient_id = ? AND lo.stage = 'approved' ORDER BY at`, c.patient_id);
    const num = (x) => { const n = Number(String(x).replace(',', '.')); return Number.isFinite(n) ? n : null; };
    const series = json(c.targets, []).map(t => {
      const pts = (t.source === 'lab'
        ? labs.filter(l => norm(l.name).includes(norm(t.metric))).map(l => ({ at: l.at, value: num(l.value) }))
        : encs.map(en => ({ at: en.at, value: num(json(en.vitals, {})[t.metric]) }))).filter(p => p.value != null)
        .map(p => ({ ...p, in_target: !((t.high != null && p.value > t.high) || (t.low != null && p.value < t.low)) }));
      const last2 = pts.slice(-2);
      return { ...t, points: pts, not_at_goal: last2.length === 2 && last2.every(p => !p.in_target) };   // 2 lần liên tiếp ngoài mục tiêu
    });
    return series;
  },

  routes(r, ctx, h) {
    const { db, must, getEnc, ownerOnly, unlocked, requireAccess, visitOf, accessReason, json, norm, esc, isDate, today, MED, PAGE, GENDER_VI, ageMonths, userBranch, needLicense, legalGet } = h;
    const E = module.exports;
    const seal = h.seal, unseal = h.unseal;

    // Tự thử lại hàng đợi liên thông mỗi phút (chế độ mock: không gọi mạng).
    const timer = setInterval(runtime.leaderOnly(() => { try { E.processNationalQueue(h); } catch { /* bỏ qua; lần sau thử lại */ } }), 60000);   // chỉ tiến trình chủ gửi liên thông
    timer.unref?.();

    // ---------- KB-03 gợi ý triệu chứng; KB-04 hệ cơ quan; KB-13 dặn dò ----------
    r.get('/api/clinical/symptoms', MED, (q) => {
      const s = norm(q.query.q);
      if (s.length < 2) return [];
      return D.SYMPTOMS.filter(x => norm(x).includes(s)).sort((a, b) => (norm(b).startsWith(s) ? 1 : 0) - (norm(a).startsWith(s) ? 1 : 0)).slice(0, 10);
    });
    r.get('/api/clinical/exam-systems', MED, () => D.EXAM_SYSTEMS);
    r.get('/api/clinical/advice', ['doctor'], () => db.all('SELECT id, text FROM clinical_advice WHERE active = 1 ORDER BY builtin DESC, id'));
    r.post('/api/clinical/advice', ['doctor'], (q) => {
      const t = String(q.body.text ?? '').trim();
      must(q, t.length >= 3 && t.length <= 300, 'Câu dặn dò cần 3-300 ký tự');
      db.run('INSERT OR IGNORE INTO clinical_advice(text, created_by) VALUES (?,?)', t, q.user.id);
      q.audit('create', 'clinical_advice', null); return { ok: true };
    });

    // ---------- KB-06 mẫu bệnh án theo chuyên khoa ----------
    const parseFields = (q, fields) => {
      must(q, Array.isArray(fields) && fields.length >= 1 && fields.length <= 60, 'Mẫu cần 1-60 trường');
      const seen = new Set();
      return fields.map((f, i) => {
        const key = String(f.key ?? '').trim(), label = String(f.label ?? '').trim(), type = f.type || 'text';
        must(q, FIELD_KEY.test(key), `Trường #${i + 1}: mã trường chỉ gồm chữ thường, số, gạch dưới (bắt đầu bằng chữ)`);
        must(q, label && label.length <= 120, `Trường "${key}": thiếu nhãn`);
        must(q, ['text', 'textarea', 'number', 'select', 'date'].includes(type), `Trường "${key}": kiểu không hợp lệ`);
        must(q, !seen.has(key), `Trường "${key}" bị lặp`); seen.add(key);
        const o = { key, label, type };
        if (type === 'select') { must(q, Array.isArray(f.options) && f.options.length >= 2 && f.options.length <= 20, `Trường "${key}": cần 2-20 lựa chọn`); o.options = f.options.map(x => String(x).slice(0, 60)); }
        return o;
      });
    };
    const shapeTpl = (t) => ({ ...t, fields: json(t.fields, []) });
    r.get('/api/clinical/enc-templates', ['doctor', 'nurse', 'manager'], (q) =>
      db.all(`SELECT * FROM clinical_enc_templates WHERE (? = 1 OR active = 1) ORDER BY specialty, name`, q.query.all === '1' ? 1 : 0).map(shapeTpl));
    r.post('/api/clinical/enc-templates', ['doctor', 'manager'], (q) => {
      const name = String(q.body.name ?? '').trim();
      must(q, name && name.length <= 80, 'Thiếu tên mẫu');
      const fields = parseFields(q, q.body.fields);
      const id = db.run('INSERT INTO clinical_enc_templates(name, specialty, fields, created_by) VALUES (?,?,?,?)', name, String(q.body.specialty ?? '').slice(0, 40) || null, JSON.stringify(fields), q.user.id).id;
      q.audit('create', 'enc_template', id); return { id };
    });
    r.put('/api/clinical/enc-templates/:id', ['doctor', 'manager'], (q) => {
      const t = db.get('SELECT * FROM clinical_enc_templates WHERE id = ?', Number(q.params.id));
      must(q, t, 'Không thấy mẫu', 404);
      const name = q.body.name !== undefined ? String(q.body.name).trim() : t.name;
      must(q, name && name.length <= 80, 'Thiếu tên mẫu');
      const fields = q.body.fields !== undefined ? parseFields(q, q.body.fields) : json(t.fields, []);
      // Bệnh án đã lưu giữ bản chụp mẫu lúc áp dụng (form_template) nên sửa mẫu không đổi bệnh án cũ.
      db.run('UPDATE clinical_enc_templates SET name = ?, specialty = ?, fields = ?, version = version + 1, active = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
        name, q.body.specialty !== undefined ? String(q.body.specialty).slice(0, 40) : t.specialty, JSON.stringify(fields), q.body.active === false ? 0 : 1, t.id);
      q.audit('update', 'enc_template', t.id); return { ok: true, version: t.version + 1 };
    });
    r.del('/api/clinical/enc-templates/:id', ['doctor', 'manager'], (q) => {
      const t = db.get('SELECT * FROM clinical_enc_templates WHERE id = ? AND active = 1', Number(q.params.id));
      must(q, t, 'Không thấy mẫu', 404);
      db.run('UPDATE clinical_enc_templates SET active = 0, updated_at = CURRENT_TIMESTAMP WHERE id = ?', t.id);
      q.audit('delete', 'enc_template', t.id); return { ok: true };
    });

    // Lưu phần có cấu trúc: khám theo hệ cơ quan, mẫu bệnh án + dữ liệu mẫu, tình trạng thai kỳ, xác nhận đã rà soát nội dung sao chép.
    r.put('/api/clinical/encounters/:id/structured', ['doctor'], (q) => {
      const e = getEnc(q, q.params.id); ownerOnly(q, e); unlocked(q, e);
      const b = q.body, sets = {}, before = {};
      if (b.exam_json !== undefined) {
        must(q, b.exam_json && typeof b.exam_json === 'object' && !Array.isArray(b.exam_json), 'Khám theo hệ cơ quan không hợp lệ');
        const out = {};
        for (const sys of D.EXAM_SYSTEMS) {
          const x = b.exam_json[sys.key]; if (!x) continue;
          const normal = x.normal !== false, text = String(x.text ?? (normal ? sys.normal : '')).slice(0, 1000);
          must(q, normal || text.trim(), `Hệ "${sys.name}" khác thường cần mô tả`);
          out[sys.key] = { normal: normal && text === sys.normal, text };   // chỉ phần sửa đổi so với mẫu chuẩn được đánh dấu khác biệt
        }
        sets.exam_json = JSON.stringify(out);
        const lines = D.EXAM_SYSTEMS.filter(s => out[s.key]).map(s => `${s.name}: ${out[s.key].text}${out[s.key].normal ? '' : ' [khác chuẩn]'}`);
        if (b.exam_note) lines.push(`Khác: ${String(b.exam_note).slice(0, 1000)}`);
        sets.exam = lines.join('\n');
      }
      if (b.pregnancy !== undefined) { must(q, [null, '', 'yes', 'no', 'unknown'].includes(b.pregnancy), 'Tình trạng thai kỳ không hợp lệ'); sets.pregnancy = b.pregnancy || null; }
      if (b.template_id !== undefined) {
        if (b.template_id === null) sets.form_template = null;
        else {
          const t = db.get('SELECT * FROM clinical_enc_templates WHERE id = ? AND active = 1', Number(b.template_id));
          must(q, t, 'Không thấy mẫu bệnh án', 404);
          sets.form_template = JSON.stringify({ id: t.id, name: t.name, specialty: t.specialty, version: t.version, fields: json(t.fields, []) });
        }
      }
      if (b.form_data !== undefined) {
        must(q, b.form_data && typeof b.form_data === 'object' && !Array.isArray(b.form_data), 'Dữ liệu mẫu không hợp lệ');
        const cur = json(e.form_data, {});
        for (const [k, v] of Object.entries(b.form_data)) {
          must(q, FIELD_KEY.test(k), `Mã trường không hợp lệ: ${k}`);
          if (v === null || v === '') delete cur[k]; else cur[k] = typeof v === 'number' ? v : String(v).slice(0, 2000);
        }
        sets.form_data = JSON.stringify(cur);   // gộp, không thay thế: đổi mẫu không làm mất dữ liệu của trường trùng
      }
      if (b.reviewed_copy) {
        const c = json(e.copied_from, null);
        if (c) { c.reviewed = true; c.reviewed_at = new Date().toISOString(); c.reviewed_by = q.user.id; sets.copied_from = JSON.stringify(c); }
      }
      const cols = Object.keys(sets);
      if (!cols.length) return { ok: true, changed: 0 };
      for (const c of cols) before[c] = e[c];
      db.run('INSERT INTO clinical_revisions(encounter_id, user_id, fields, before_json) VALUES (?,?,?,?)', e.id, q.user.id, cols.join(','), seal(before));
      db.run(`UPDATE clinical_encounters SET ${cols.map(c => `${c} = ?`).join(', ')}, updated_at = CURRENT_TIMESTAMP WHERE id = ?`, ...cols.map(c => sets[c]), e.id);
      q.audit('update', 'encounter', e.id, { fields: cols });
      return { ok: true, changed: cols.length };
    });

    // ---------- KB-08 sao chép từ lượt khám trước (đánh dấu để rà soát) ----------
    r.post('/api/clinical/encounters/:id/copy-from', ['doctor'], (q) => {
      const e = getEnc(q, q.params.id); ownerOnly(q, e); unlocked(q, e);
      const src = db.get('SELECT * FROM clinical_encounters WHERE id = ?', Number(q.body.source_id));
      must(q, src && src.patient_id === e.patient_id && src.id !== e.id, 'Chỉ sao chép từ lượt khám khác của cùng bệnh nhân', 404);
      requireAccess(q, visitOf(src.visit_id), false, src);
      const fields = (Array.isArray(q.body.fields) && q.body.fields.length ? q.body.fields : ['history', 'exam']).filter(f => ['reason', 'history', 'exam', 'exam_json', 'form_data'].includes(f));
      must(q, fields.length, 'Chọn ít nhất một mục để sao chép');
      const before = Object.fromEntries(fields.map(f => [f, e[f]]));
      const exam = fields.includes('exam') && !fields.includes('exam_json') ? [...fields, 'exam_json'] : fields;
      db.run('INSERT INTO clinical_revisions(encounter_id, user_id, fields, before_json) VALUES (?,?,?,?)', e.id, q.user.id, 'copy:' + exam.join(','), seal(before));
      db.run(`UPDATE clinical_encounters SET ${exam.map(f => `${f} = ?`).join(', ')}, copied_from = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
        ...exam.map(f => src[f] ?? null), JSON.stringify({ source_id: src.id, source_visit_id: src.visit_id, fields, at: new Date().toISOString(), by: q.user.id, reviewed: false }), e.id);
      q.audit('copy_forward', 'encounter', e.id, { source: src.id, fields });
      return { ok: true, copied: fields, needs_review: true };
    });

    // ---------- KB-04, KB-10 in bệnh án; phiên bản; nhật ký ----------
    r.get('/api/clinical/encounters/:id/print', ['doctor', 'nurse'], (q) => {
      const e = getEnc(q, q.params.id);
      requireAccess(q, visitOf(e.visit_id), false, e);
      const p = db.get('SELECT * FROM patients WHERE id = ?', e.patient_id);
      const doc = db.get('SELECT full_name, practice_license_no, branch_id FROM users WHERE id = ?', e.doctor_id);
      const br = db.get('SELECT * FROM branches WHERE id = ?', doc?.branch_id || 1);
      const v = json(e.vitals, {}), ex = json(e.exam_json, {}), tpl = json(e.form_template, null), fd = json(e.form_data, {}), cp = json(e.copied_from, null);
      const rxs = db.all("SELECT id, code FROM prescriptions WHERE visit_id = ? AND status <> 'cancelled' ORDER BY id", e.visit_id).map(rx => ({ ...rx,
        items: db.all('SELECT d.active_ingredient, d.strength, i.quantity, i.unit, i.dose, i.frequency, i.days FROM prescription_items i JOIN drugs d ON d.id = i.drug_id WHERE i.prescription_id = ?', rx.id) }));
      q.audit('print', 'encounter', e.id);
      q.audit('view', 'patient_record', e.patient_id, { encounter_id: e.id, via: 'print_encounter' });
      const sec = (t, body) => body ? `<h2>${esc(t)}</h2>${body}` : '';
      const examHtml = D.EXAM_SYSTEMS.filter(s => ex[s.key]).map(s => `<tr><td>${esc(s.name)}</td><td>${ex[s.key].normal ? '' : '<b>'}${esc(ex[s.key].text)}${ex[s.key].normal ? '' : ' (khác chuẩn)</b>'}</td></tr>`).join('');
      const tplHtml = tpl ? `<table>${tpl.fields.filter(f => fd[f.key] != null).map(f => `<tr><td>${esc(f.label)}</td><td>${esc(fd[f.key])}</td></tr>`).join('')}</table>` : '';
      const vit = ['temp:Nhiệt độ (°C)', 'pulse:Mạch', 'bp_sys:HA tâm thu', 'bp_dia:HA tâm trương', 'resp:Nhịp thở', 'spo2:SpO2 (%)', 'weight:Cân nặng (kg)', 'height:Chiều cao (cm)', 'bmi:BMI'].filter(x => v[x.split(':')[0]] != null)
        .map(x => `${esc(x.split(':')[1])}: <b>${esc(v[x.split(':')[0]])}</b>`).join(' &nbsp; ');
      return q.file(PAGE(`Bệnh án ${p.code}`, `
<div class="hd"><div><h2>${esc(br?.name)}</h2><div>${esc(br?.address)}</div></div><div style="text-align:right">Mã BN: <b>${esc(p.code)}</b><br>Trạng thái: ${esc(e.status)}</div></div>
<h1>BỆNH ÁN NGOẠI TRÚ</h1>
<div>Họ tên: <b>${esc(p.full_name)}</b> &nbsp; Ngày sinh: ${esc(p.dob)} &nbsp; Giới: ${esc(GENDER_VI[p.gender] || p.gender || '')}</div><div>Địa chỉ: ${esc(p.address)}</div>
${p.allergy || e.extra_allergy ? `<div><b>Dị ứng:</b> ${esc([p.allergy, e.extra_allergy].filter(Boolean).join('; '))}</div>` : ''}
${cp && !cp.reviewed ? '<p class="copy">CÓ NỘI DUNG SAO CHÉP CHƯA RÀ SOÁT</p>' : ''}${cp ? `<p class="muted">Nội dung (${esc(cp.fields.join(', '))}) được sao chép từ lượt khám trước${cp.reviewed ? ' và đã rà soát' : ''}.</p>` : ''}
${sec('Sinh hiệu', vit ? `<div>${vit}</div>` : '')}${sec('Lý do khám', `<div>${esc(e.reason)}</div>`)}${sec('Bệnh sử', `<div>${esc(e.history)}</div>`)}
${tpl ? sec(`Theo mẫu: ${tpl.name}`, tplHtml) : ''}${sec('Khám lâm sàng', examHtml ? `<table>${examHtml}</table>` : `<div>${esc(e.exam)}</div>`)}
${sec('Chẩn đoán', `<div>Chính: <b>${esc(e.dx_primary_text)}</b> (${esc(e.dx_primary_icd)})</div>${json(e.dx_secondary, []).map(x => `<div>Kèm theo: ${esc(x.text)} (${esc(x.icd)})</div>`).join('')}`)}
${sec('Kết luận, hướng xử trí', `<div>${esc(e.conclusion)} ${esc(e.disposition)}</div>${e.followup_date ? `<div>Tái khám: ${esc(e.followup_date)}</div>` : ''}`)}
${rxs.length ? sec('Đơn thuốc', rxs.map(rx => `<div><b>${esc(rx.code)}</b>: ${rx.items.map(i => esc(`${i.active_ingredient} ${i.strength} x${i.quantity} ${i.unit || ''} (${i.dose}, ${i.frequency}, ${i.days} ngày)`)).join('; ')}</div>`).join('')) : ''}
<div class="sign">Ngày ${esc(String(e.completed_at || e.created_at).slice(0, 10))}<br>Bác sĩ điều trị<br><br><br><b>${esc(doc?.full_name)}</b><br>Số CCHN: ${esc(doc?.practice_license_no)}${e.signed_at ? `<br><span class="muted">Đã ký lúc ${esc(e.signed_at)}</span>` : ''}</div>`), 'text/html; charset=utf-8');
    });
    r.get('/api/clinical/encounters/:id/revisions', MED, (q) => {
      const e = getEnc(q, q.params.id);
      const why = requireAccess(q, visitOf(e.visit_id), false, e);
      q.audit('view', 'patient_record', e.patient_id, { encounter_id: e.id, via: 'revisions', access: why });
      const rows = db.all('SELECT v.id, v.at, v.user_id, u.full_name AS by_name, v.fields, v.before_json FROM clinical_revisions v LEFT JOIN users u ON u.id = v.user_id WHERE v.encounter_id = ? ORDER BY v.id', e.id);
      const addenda = db.all('SELECT id, at, by_name, reason, content FROM clinical_addenda WHERE encounter_id = ? ORDER BY id', e.id);
      return { current_status: e.status, revisions: rows.map(x => ({ id: x.id, at: x.at, by_user_id: x.user_id, by_name: x.by_name, fields: x.fields, before: json(unseal(x.before_json), {}) })), addenda };
    });
    r.get('/api/clinical/encounters/:id/audit-log', ['admin', 'manager'], (q) => {
      const e = getEnc(q, q.params.id);
      q.audit('export_access_log', 'encounter', e.id);
      const rows = db.all(`SELECT id, at, user_id, username, action, entity, entity_id, detail FROM audit_log
        WHERE (entity = 'encounter' AND entity_id = ?) OR (entity = 'patient_record' AND entity_id = ? AND detail LIKE ?) ORDER BY id DESC LIMIT 2000`,
        String(e.id), String(e.patient_id), `%"encounter_id":${e.id}%`);
      if (q.query.format === 'csv')
        return q.file('\ufeffid,at,user,action,entity,entity_id,detail\n' + rows.map(x => [x.id, x.at, x.username, x.action, x.entity, x.entity_id, x.detail].map(csvCell).join(',')).join('\n'), 'text/csv; charset=utf-8', `nhat-ky-benh-an-${e.id}.csv`);
      return rows;
    });

    // ---------- KB-09 tệp đính kèm (tải theo phần, mã hóa khi lưu) ----------
    const maxMb = (q) => Number(legalGet(q, 'clinical.attachment_max_mb', 20));
    const attOf = (q, id) => { const a = db.get('SELECT * FROM clinical_attachments WHERE id = ?', Number(id)); if (!a || a.deleted_at) q.fail(404, 'Không thấy tệp'); return a; };
    r.post('/api/clinical/encounters/:id/attachments', MED, (q) => {
      const e = getEnc(q, q.params.id); requireAccess(q, visitOf(e.visit_id), true, e);
      const name = String(q.body.name ?? '').trim().replace(/[\\/\0]/g, '_').slice(0, 150);
      const ext = (name.split('.').pop() || '').toLowerCase();
      const allowed = legalGet(q, 'clinical.attachment_allowed_ext', Object.keys(ALLOWED_EXT));
      must(q, name && allowed.includes(ext) && ALLOWED_EXT[ext], `Định dạng không được phép (cho phép: ${allowed.join(', ')})`);
      const size = Number(q.body.size);
      must(q, Number.isInteger(size) && size > 0, 'Thiếu kích thước tệp');
      must(q, size <= maxMb(q) * 1024 * 1024, `Tệp vượt quá ${maxMb(q)} MB`, 413);
      const parts = Math.ceil(size / PART_MAX);
      const id = db.run('INSERT INTO clinical_attachments(encounter_id, patient_id, name, ext, mime, size, parts, uploaded_by) VALUES (?,?,?,?,?,?,?,?)', e.id, e.patient_id, name, ext, ALLOWED_EXT[ext], size, parts, q.user.id).id;
      q.audit('attachment_init', 'clinical_attachment', id, { encounter_id: e.id, name, size });
      return { id, parts, part_size: PART_MAX };
    });
    r.put('/api/clinical/attachments/:id/parts/:n', MED, (q) => {
      const a = attOf(q, q.params.id); must(q, a.status === 'uploading', 'Tệp đã tải xong', 409);
      must(q, a.uploaded_by === q.user.id, 'Chỉ người tải lên được gửi tiếp', 403);
      const n = Number(q.params.n);
      must(q, Number.isInteger(n) && n >= 0 && n < a.parts, 'Số thứ tự phần không hợp lệ');
      const data = String(q.body.data ?? '');
      must(q, /^[A-Za-z0-9+/]*={0,2}$/.test(data) && data.length > 0, 'Dữ liệu phải là base64');
      const buf = Buffer.from(data, 'base64');
      must(q, buf.length > 0 && buf.length <= PART_MAX, `Mỗi phần tối đa ${PART_MAX} byte`, 413);
      db.run('INSERT OR REPLACE INTO clinical_attachment_parts(attachment_id, n, data_enc, raw_size) VALUES (?,?,?,?)', a.id, n, C.encrypt(data), buf.length);
      return { ok: true, n, received: buf.length };
    });
    const assemble = (a) => Buffer.concat(db.all('SELECT data_enc FROM clinical_attachment_parts WHERE attachment_id = ? ORDER BY n', a.id).map(x => Buffer.from(C.decrypt(x.data_enc), 'base64')));
    r.post('/api/clinical/attachments/:id/complete', MED, (q) => {
      const a = attOf(q, q.params.id); must(q, a.status === 'uploading', 'Tệp đã tải xong', 409);
      must(q, a.uploaded_by === q.user.id, 'Chỉ người tải lên được hoàn tất', 403);
      const cnt = db.get('SELECT COUNT(*) AS n, COALESCE(SUM(raw_size), 0) AS s FROM clinical_attachment_parts WHERE attachment_id = ?', a.id);
      const bad = (msg) => { db.run('DELETE FROM clinical_attachment_parts WHERE attachment_id = ?', a.id); db.run("UPDATE clinical_attachments SET deleted_at = CURRENT_TIMESTAMP, delete_reason = ? WHERE id = ?", msg, a.id); q.fail(400, msg); };
      if (cnt.n !== a.parts || cnt.s !== a.size) bad('Thiếu phần hoặc sai kích thước tệp; hãy tải lại');
      const buf = assemble(a);
      if (!MAGIC[a.ext](buf)) bad('Nội dung tệp không khớp định dạng khai báo');
      db.run("UPDATE clinical_attachments SET status = 'ready', sha256 = ? WHERE id = ?", crypto.createHash('sha256').update(buf).digest('hex'), a.id);
      q.audit('attachment_upload', 'clinical_attachment', a.id, { encounter_id: a.encounter_id, size: a.size });
      return { ok: true, id: a.id };
    });
    r.get('/api/clinical/encounters/:id/attachments', MED, (q) => {
      const e = getEnc(q, q.params.id); const why = requireAccess(q, visitOf(e.visit_id), false, e);
      q.audit('view', 'patient_record', e.patient_id, { encounter_id: e.id, via: 'attachments', access: why });
      return db.all("SELECT id, name, ext, size, sha256, uploaded_by, created_at FROM clinical_attachments WHERE encounter_id = ? AND status = 'ready' AND deleted_at IS NULL ORDER BY id", e.id);
    });
    r.get('/api/clinical/attachments/:id/download', MED, (q) => {
      const a = attOf(q, q.params.id); must(q, a.status === 'ready', 'Tệp chưa tải xong', 409);
      const e = db.get('SELECT * FROM clinical_encounters WHERE id = ?', a.encounter_id);
      const why = requireAccess(q, visitOf(e.visit_id), false, e);
      q.audit('attachment_download', 'clinical_attachment', a.id, { encounter_id: a.encounter_id, access: why, ...(why === 'break_glass' ? { level: 'high' } : {}) });
      q.audit('view', 'patient_record', a.patient_id, { attachment_id: a.id, via: 'attachment', access: why });
      return q.file(assemble(a), a.mime, a.name);
    });
    r.post('/api/clinical/attachments/:id/delete', MED, (q) => {
      const a = attOf(q, q.params.id);
      const e = db.get('SELECT * FROM clinical_encounters WHERE id = ?', a.encounter_id);
      requireAccess(q, visitOf(e.visit_id), true, e);
      must(q, a.uploaded_by === q.user.id || e.doctor_id === q.user.id, 'Chỉ người tải lên hoặc bác sĩ phụ trách được xóa', 403);
      must(q, q.body.reason && String(q.body.reason).trim(), 'Cần nêu lý do xóa');
      db.run('UPDATE clinical_attachments SET deleted_at = CURRENT_TIMESTAMP, delete_reason = ? WHERE id = ?', String(q.body.reason), a.id);
      q.audit('attachment_delete', 'clinical_attachment', a.id, { reason: q.body.reason }); return { ok: true };
    });

    // ---------- KB-12 liều theo cân nặng ----------
    r.post('/api/clinical/encounters/:id/dose-calc', ['doctor'], (q) => {
      const e = getEnc(q, q.params.id); requireAccess(q, visitOf(e.visit_id), true, e);
      const d = db.get('SELECT * FROM drugs WHERE id = ?', Number(q.body.drug_id));
      must(q, d, 'Không thấy thuốc', 404);
      const weight = Number(json(e.vitals, {}).weight);
      must(q, weight > 0, 'Chưa ghi cân nặng trong sinh hiệu');
      const mgKg = Number(q.body.mg_per_kg), times = Number(q.body.times_per_day), days = Number(q.body.days);
      must(q, mgKg > 0 && times > 0 && Number.isInteger(days) && days >= 1, 'Cần mg/kg mỗi lần, số lần/ngày, số ngày');
      const mg = E.strengthMg(d.strength);
      must(q, mg, `Thuốc "${d.name}" chưa có hàm lượng dạng mg trong danh mục`);
      const perDoseMg = mgKg * weight, perDoseUnits = Math.round(perDoseMg / mg * 4) / 4 || 0.25;   // làm tròn 1/4 đơn vị
      const w = E.doseWarnings(h, e, db.get('SELECT dob FROM patients WHERE id = ?', e.patient_id), [{ drug: d, per_dose_units: perDoseUnits, times_per_day: times }]);
      return { weight, per_dose_mg: Math.round(perDoseMg * 10) / 10, per_dose_units: perDoseUnits, strength_mg: mg, daily_mg: Math.round(perDoseUnits * mg * times * 10) / 10,
        quantity: Math.ceil(perDoseUnits * times * days), warnings: w };
    });
    r.get('/api/clinical/dosing', ['doctor'], (q) => {
      const d = db.get('SELECT active_ingredient FROM drugs WHERE id = ?', Number(q.query.drug_id));
      must(q, d, 'Không thấy thuốc', 404);
      const ai = norm(d.active_ingredient);
      return db.all('SELECT * FROM clinical_dosing').find(x => ai.includes(x.ingredient)) || null;
    });

    // ---------- KB-14 dị ứng mới vào hồ sơ có hiệu lực ngay ----------
    r.post('/api/clinical/encounters/:id/allergy', MED, (q) => {
      const e = getEnc(q, q.params.id); requireAccess(q, visitOf(e.visit_id), true, e);
      const text = String(q.body.text ?? '').trim();
      must(q, text.length >= 2 && text.length <= 200, 'Nhập tên thuốc/chất gây dị ứng (2-200 ký tự)');
      const p = db.get('SELECT allergy FROM patients WHERE id = ?', e.patient_id);
      const list = String(p.allergy || '').split(/[;\n]/).map(x => x.trim()).filter(Boolean);
      if (!list.some(x => norm(x) === norm(text))) list.push(text);
      db.run('UPDATE patients SET allergy = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?', list.join('; '), e.patient_id);
      q.audit('add_allergy', 'patient_record', e.patient_id, { encounter_id: e.id });
      return { ok: true, allergy: list.join('; ') };
    });

    // ---------- KB-16 đơn mẫu / kê lại: mở rộng kèm cờ thuốc ngừng/hết hàng ----------
    const flagItems = (items, branch) => items.map(it => {
      const d = db.get('SELECT id, name, active_ingredient, strength, unit, active FROM drugs WHERE id = ?', Number(it.drug_id));
      const stock = d ? E.stockOf(h, d.id, branch) : null;
      return { ...it, drug_name: d?.name ?? null, active_ingredient: d?.active_ingredient ?? null, strength: d?.strength ?? null, stock,
        inactive: !d || !d.active, out_of_stock: !!d && !!d.active && stock != null && stock <= 0 };
    });
    r.get('/api/clinical/templates/:id/expand', ['doctor'], (q) => {
      const t = db.get('SELECT * FROM rx_templates WHERE id = ? AND deleted_at IS NULL AND (owner_id = ? OR shared = 1)', Number(q.params.id), q.user.id);
      must(q, t, 'Không thấy mẫu', 404);
      return { name: t.name, advice: t.advice, items: flagItems(json(t.items, []), userBranch(q)) };
    });
    r.get('/api/clinical/prescriptions/:id/expand', ['doctor'], (q) => {
      const rx = db.get('SELECT * FROM prescriptions WHERE id = ?', Number(q.params.id));
      must(q, rx, 'Không thấy đơn thuốc', 404);
      requireAccess(q, visitOf(rx.visit_id), false);
      const items = db.all('SELECT drug_id, quantity, dose, frequency, route, days, instructions FROM prescription_items WHERE prescription_id = ? ORDER BY id', rx.id);
      q.audit('view', 'patient_record', rx.patient_id, { prescription_id: rx.id, via: 'represcribe' });
      return { code: rx.code, advice: rx.advice, items: flagItems(items, userBranch(q)) };
    });

    // ---------- KB-17 QR đơn thuốc ----------
    const rxToken = (rx) => crypto.createHmac('sha256', C.sha256('rxqr:' + (process.env.CLINIC_KEY || 'k'))).update(rx.code).digest('hex').slice(0, 10);
    E.rxQrText = (rx) => `RX|${rx.code}|${rxToken(rx)}`;
    r.get('/api/clinical/prescriptions/:id/qr', ['doctor', 'nurse', 'pharmacist'], (q) => {
      const rx = db.get('SELECT * FROM prescriptions WHERE id = ?', Number(q.params.id));
      must(q, rx, 'Không thấy đơn thuốc', 404);
      if (!q.user.roles.includes('pharmacist')) requireAccess(q, visitOf(rx.visit_id), false);
      return q.file(qr.svg(E.rxQrText(rx), 4), 'image/svg+xml');
    });
    r.get('/api/clinical/verify-rx', ['doctor', 'nurse', 'pharmacist'], (q) => {
      const m = String(q.query.code ?? '').match(/^RX\|([A-Z0-9-]+)\|([a-f0-9]{10})$/);
      must(q, m, 'Mã QR không đúng định dạng');
      const rx = db.get('SELECT * FROM prescriptions WHERE code = ?', m[1]);
      must(q, rx && rxToken(rx) === m[2], 'Mã QR không khớp đơn thuốc nào', 404);
      if (!q.user.roles.includes('pharmacist')) requireAccess(q, visitOf(rx.visit_id), false);
      q.audit('verify_rx', 'prescription', rx.id);
      return { id: rx.id, code: rx.code, status: rx.status, rx_type: rx.rx_type, issued_at: rx.issued_at };
    });

    // ---------- KB-18 hàng đợi liên thông đơn thuốc quốc gia ----------
    r.get('/api/clinical/national/queue', ['doctor', 'manager'], (q) => {
      const rows = db.all(`SELECT n.id, n.prescription_id, n.status, n.attempts, n.last_error, n.next_try_at, n.national_rx_code, n.created_at, n.sent_at,
          p.code AS rx_code, p.issued_at, pt.full_name AS patient_name, u.full_name AS doctor_name, COALESCE(v.branch_id, 1) AS branch_id
        FROM clinical_national_queue n JOIN prescriptions p ON p.id = n.prescription_id JOIN patients pt ON pt.id = p.patient_id
        JOIN visits v ON v.id = p.visit_id LEFT JOIN users u ON u.id = p.doctor_id
        WHERE (? IS NULL OR n.status = ?) ORDER BY n.id DESC LIMIT 300`, q.query.status ?? null, q.query.status ?? null).filter(x => x.branch_id === userBranch(q));
      const count = (s) => rows.filter(x => x.status === s).length;
      return { mode: db.get("SELECT value FROM settings WHERE key = 'clinical.national_rx_mode'")?.value || 'mock', max_attempts: MAX_ATTEMPTS,
        summary: { pending: count('pending'), sent: count('sent'), error: count('error'), failed: count('failed') }, items: rows };
    });
    r.post('/api/clinical/national/retry', ['doctor', 'manager'], (q) => {
      const res = E.processNationalQueue(h);
      q.audit('national_rx_retry', 'prescription', null, res); return res;
    });
    r.post('/api/clinical/national/:id/resend', ['doctor', 'manager'], (q) => {
      const n = db.get('SELECT * FROM clinical_national_queue WHERE id = ?', Number(q.params.id));
      must(q, n, 'Không thấy bản ghi', 404);
      const rx = db.get('SELECT * FROM prescriptions WHERE id = ?', n.prescription_id);
      must(q, rx.status !== 'cancelled', 'Đơn đã hủy', 409);
      const res = E.submitNational(h, rx, q.user.id);
      q.audit('national_rx_submit', 'prescription', rx.id, { mode: res.mode, code: res.national_rx_code, ok: res.ok });
      return res;
    });

    // ---------- KB-21 danh sách chờ chụp (DICOM Modality Worklist, adapter mock) ----------
    // Cần đăng ký/cấu hình với nhà cung cấp máy chụp (AE Title, cổng DICOM); chế độ mock chỉ trả cấu trúc dữ liệu MWL.
    r.get('/api/clinical/imaging/mwl', ['technician', 'doctor'], (q) => {
      const tech = q.user.roles.includes('technician');
      const rows = db.all(`SELECT vs.id, vs.created_at, s.name AS service_name, s.code AS service_code, p.code AS patient_code, p.full_name, p.dob, p.gender,
          n.dx_hint, n.note, oc.code AS accession, COALESCE(v.branch_id, 1) AS branch_id, vs.ordered_by
        FROM visit_services vs JOIN services s ON s.id = vs.service_id AND s.category = 'imaging' JOIN visits v ON v.id = vs.visit_id JOIN patients p ON p.id = v.patient_id
        LEFT JOIN clinical_order_notes n ON n.visit_service_id = vs.id LEFT JOIN clinical_order_codes oc ON oc.visit_service_id = vs.id
        WHERE vs.status = 'ordered' ORDER BY vs.id LIMIT 200`).filter(x => tech ? x.branch_id === userBranch(q) : x.ordered_by === q.user.id);
      const modality = (n) => { const x = norm(n); return /\bct\b|cat lop/.test(x) ? 'CT' : /mri|cong huong/.test(x) ? 'MR' : /sieu am/.test(x) ? 'US' : 'CR'; };
      q.audit('view', 'imaging_worklist', null, { count: rows.length });
      return { mode: 'mock', note: 'Mô phỏng DICOM Modality Worklist; cần cấu hình với nhà cung cấp thiết bị chụp để dùng thật.',
        items: rows.map(x => ({ AccessionNumber: x.accession, PatientID: x.patient_code, PatientName: x.full_name, PatientBirthDate: String(x.dob ?? '').replace(/-/g, ''), PatientSex: x.gender === 'male' ? 'M' : x.gender === 'female' ? 'F' : 'O',
          Modality: modality(x.service_name), RequestedProcedureID: x.service_code, RequestedProcedureDescription: x.service_name, ReasonForTheRequestedProcedure: x.dx_hint ?? null,
          RequestedProcedureComments: x.note ?? null, ScheduledProcedureStepStartDateTime: String(x.created_at).replace(/[-: ]/g, '').slice(0, 12) })) };
    });

    // ---------- KB-23/24 ký số giấy chuyển tuyến, giấy nghỉ ốm (adapter mock) ----------
    // Cần đăng ký với nhà cung cấp chữ ký số (CA) để ký thật; chế độ mock ghi chữ ký giả lập gắn với băm nội dung.
    r.post('/api/clinical/documents/:id/sign', ['doctor'], (q) => E.signDoc(h, q, db.get('SELECT * FROM clinical_documents WHERE id = ?', Number(q.params.id))));

    // ---------- KB-25 theo dõi bệnh mạn tính ----------
    const anyAccess = (q, pid) => {
      const vs = db.all('SELECT id, doctor_id, status, branch_id, patient_id FROM visits WHERE patient_id = ?', pid);
      const reasons = vs.map(v => accessReason(q, v)).filter(Boolean);
      if (!reasons.length) q.fail(403, h.BG_HINT);
      return reasons;
    };
    r.get('/api/clinical/patients/:pid/chronic', MED, (q) => {
      const pid = Number(q.params.pid); anyAccess(q, pid);
      q.audit('view', 'patient_record', pid, { via: 'chronic' });
      return db.all('SELECT * FROM clinical_chronic WHERE patient_id = ? ORDER BY status, id', pid).map(c => ({ ...c, targets: json(c.targets, []) }));
    });
    r.get('/api/clinical/chronic/defaults', ['doctor'], () => D.CHRONIC_TARGETS.map(([icd, name, targets]) => ({ icd, name, targets })));
    r.post('/api/clinical/patients/:pid/chronic', ['doctor'], (q) => {
      const pid = Number(q.params.pid);
      must(q, db.get('SELECT 1 FROM patients WHERE id = ?', pid), 'Không thấy bệnh nhân', 404);
      const reasons = anyAccess(q, pid);
      must(q, reasons.some(x => x === 'treating' || x === 'queue' || x === 'prior'), 'Cần là bác sĩ điều trị hoặc từng khám bệnh nhân để thêm bệnh mạn tính', 403);
      const icd = String(q.body.icd ?? '').toUpperCase();
      must(q, /^[A-Z]\d{2}(\.\d{1,2})?$/.test(icd), 'Mã ICD-10 không hợp lệ');
      must(q, !db.get("SELECT 1 FROM clinical_chronic WHERE patient_id = ? AND icd = ? AND status = 'active'", pid, icd), 'Bệnh nhân đã được theo dõi bệnh này', 409);
      const def = D.CHRONIC_TARGETS.find(x => icd.startsWith(x[0]));
      let targets = q.body.targets ?? def?.[2];
      must(q, Array.isArray(targets) && targets.length >= 1 && targets.length <= 6, 'Cần mục tiêu điều trị (ít nhất một chỉ số)');
      targets = targets.map((t, i) => {
        must(q, t && String(t.metric ?? '').trim(), `Mục tiêu #${i + 1}: thiếu chỉ số`);
        const o = { metric: String(t.metric).trim().slice(0, 40), label: String(t.label || t.metric).slice(0, 60), unit: t.unit ? String(t.unit).slice(0, 20) : null, source: t.source === 'lab' ? 'lab' : 'vitals' };
        for (const k of ['low', 'high']) if (t[k] != null && t[k] !== '') { must(q, Number.isFinite(Number(t[k])), `Mục tiêu #${i + 1}: ${k} phải là số`); o[k] = Number(t[k]); }
        return o;
      });
      const name = q.body.name || db.get('SELECT name FROM clinical_icd10 WHERE code = ?', icd)?.name || def?.[1] || icd;
      const id = db.run('INSERT INTO clinical_chronic(patient_id, icd, name, targets, started_at, created_by) VALUES (?,?,?,?,?,?)', pid, icd, name, JSON.stringify(targets), today(), q.user.id).id;
      q.audit('create', 'clinical_chronic', id, { patient_id: pid, icd }); return { id };
    });
    r.post('/api/clinical/chronic/:id/close', ['doctor'], (q) => {
      const c = db.get('SELECT * FROM clinical_chronic WHERE id = ?', Number(q.params.id));
      must(q, c && c.status === 'active', 'Không thấy bệnh mạn tính đang theo dõi', 404);
      anyAccess(q, c.patient_id);
      must(q, q.body.reason && String(q.body.reason).trim(), 'Cần nêu lý do kết thúc theo dõi');
      db.run("UPDATE clinical_chronic SET status = 'closed', closed_at = CURRENT_TIMESTAMP, close_reason = ? WHERE id = ?", String(q.body.reason), c.id);
      q.audit('close', 'clinical_chronic', c.id); return { ok: true };
    });
    r.get('/api/clinical/chronic/:id/chart', MED, (q) => {
      const c = db.get('SELECT * FROM clinical_chronic WHERE id = ?', Number(q.params.id));
      must(q, c, 'Không thấy bệnh mạn tính', 404);
      anyAccess(q, c.patient_id);
      const series = E.chronicSeries(h, c);
      q.audit('view', 'patient_record', c.patient_id, { via: 'chronic_chart', chronic_id: c.id });
      return { id: c.id, icd: c.icd, name: c.name, status: c.status, not_at_goal: series.some(s => s.not_at_goal), series };
    });

    // ---------- KB-26 báo cáo tỷ lệ tái khám đúng hẹn theo bệnh ----------
    // Nhắc tái khám: lịch/nhắc nhắn do module lễ tân tạo từ prescriptions.followup_date (và bỏ qua người từ chối nhận tin); ở đây chỉ báo cáo kết quả.
    r.get('/api/clinical/reports/followup-adherence', ['doctor', 'manager'], (q) => {
      const from = q.query.from || '0000-01-01', to = q.query.to || '9999-12-31';
      must(q, (from === '0000-01-01' || isDate(from)) && (to === '9999-12-31' || isDate(to)), 'Khoảng ngày không hợp lệ');
      const grace = Number(legalGet(q, 'clinical.followup_grace_days', 3));
      const rs = h.reportScope(q, 'v.branch_id');   // phần 'reports' của phạm vi khu vực (+ lọc chi nhánh nếu có)
      const rows = db.all(`SELECT e.id, e.patient_id, e.dx_primary_icd AS icd, e.followup_date, substr(COALESCE(e.completed_at, v.registered_at), 1, 10) AS done_date, v.id AS visit_id
        FROM clinical_encounters e JOIN visits v ON v.id = e.visit_id
        WHERE e.status IN ('completed','signed') AND e.followup_date IS NOT NULL AND e.followup_date <> '' AND ${rs.sql}
          AND substr(COALESCE(e.completed_at, v.registered_at), 1, 10) >= ? AND substr(COALESCE(e.completed_at, v.registered_at), 1, 10) <= ?`, ...rs.params, from, to);
      const addDays = (d, n) => new Date(Date.parse(d) + n * 86400e3).toISOString().slice(0, 10);
      const byIcd = {};
      for (const x of rows) {
        const key = x.icd || '(chưa có)';
        const next = db.get(`SELECT MIN(substr(registered_at, 1, 10)) AS d FROM visits WHERE patient_id = ? AND id <> ? AND status <> 'cancelled' AND substr(registered_at, 1, 10) >= ?`, x.patient_id, x.visit_id, x.done_date)?.d;
        const st = next && next <= addDays(x.followup_date, grace) ? 'on_time' : next ? 'late' : (addDays(x.followup_date, grace) < today() ? 'missed' : 'pending');
        (byIcd[key] ||= { icd: key, name: db.get('SELECT name FROM clinical_icd10 WHERE code = ?', key)?.name ?? null, total: 0, on_time: 0, late: 0, missed: 0, pending: 0 })[st]++;
        byIcd[key].total++;
      }
      const list = Object.values(byIcd).map(x => ({ ...x, rate: (x.total - x.pending) ? Math.round(x.on_time / (x.total - x.pending) * 1000) / 10 : null })).sort((a, b) => b.total - a.total);
      const sum = list.reduce((s, x) => ({ total: s.total + x.total, on_time: s.on_time + x.on_time, pending: s.pending + x.pending }), { total: 0, on_time: 0, pending: 0 });
      q.audit('report', 'followup_adherence', null, { from, to });
      return { grace_days: grace, total: sum.total, on_time: sum.on_time, rate: (sum.total - sum.pending) ? Math.round(sum.on_time / (sum.total - sum.pending) * 1000) / 10 : null, by_disease: list };
    });

    // ---------- Khoảng tham chiếu xét nghiệm theo giới và tuổi ----------
    r.get('/api/clinical/lab-refs', ['technician', 'doctor'], (q) => {
      const ref = q.query.name ? E.labRefFor(h, q.query.name, q.query.gender, q.query.age != null ? Number(q.query.age) : null) : null;
      return q.query.name ? ref : db.all('SELECT * FROM clinical_lab_refs ORDER BY name, gender');
    });

    // ---------- KB-30 Tích hợp lâm sàng với hóa đơn điện tử ----------
    // Tạo hóa đơn cho lượt khám đã thanh toán đủ
    r.post('/api/clinical/encounters/:id/invoice', ['doctor', 'manager', 'accountant'], async (q) => {
      const e = getEnc(q, q.params.id);
      requireAccess(q, visitOf(e.visit_id), false, e);

      // Kiểm tra lượt khám đã hoàn thành
      const v = db.get('SELECT * FROM visits WHERE id = ?', e.visit_id);
      must(q, v && v.status === 'completed', 'Chỉ tạo hóa đơn cho lượt khám đã hoàn thành');

      // Kiểm tra đã có hóa đơn chưa
      const existingInv = db.get("SELECT 1 FROM fin_invoices WHERE receipt_id IN (SELECT id FROM fin_receipts WHERE visit_id = ?) AND kind = 'original' AND state IN ('draft','issued')", e.visit_id);
      if (existingInv) q.fail(409, 'Lượt khám đã có hóa đơn');

      // Tìm phiếu thu của lượt khám
      const rc = db.get("SELECT * FROM fin_receipts WHERE visit_id = ? AND status = 'active' ORDER BY id DESC LIMIT 1", e.visit_id);
      must(q, rc, 'Không tìm thấy phiếu thu cho lượt khám này');

      // Kiểm tra phiếu thu đã thanh toán đủ
      const rcState = h.db.get(`SELECT
        patient_due - COALESCE(SUM(p.amount),0) AS outstanding,
        CASE WHEN patient_due - COALESCE(SUM(p.amount),0) <= 0 THEN 'paid' ELSE 'partial' END AS state
        FROM fin_receipts r LEFT JOIN fin_payments p ON p.receipt_id = r.id
        WHERE r.id = ? AND p.kind = 'pay' AND (p.pending_recon = 0 OR p.pending_recon IS NULL)
        GROUP BY r.id`, rc.id);

      must(q, rcState && rcState.state === 'paid', 'Phiếu thu chưa thanh toán đủ');

      // Lấy thông tin bệnh nhân
      const p = db.get('SELECT full_name, tax_code, address, phone, email FROM patients WHERE id = ?', e.patient_id);

      // Lấy danh sách dịch vụ trong lượt khám
      const services = db.all(`
        SELECT vs.id, s.name, s.category, vs.quantity, s.price, COALESCE(s.vat_rate, 0) AS vat_rate
        FROM visit_services vs
        JOIN services s ON s.id = vs.service_id
        WHERE vs.visit_id = ? AND vs.voided = 0
      `, e.visit_id);

      // Tạo hóa đơn qua service e-invoice
      const svc = ctx.services.einvoice;
      must(q, svc?.issueExternal, 'Dịch vụ hóa đơn chưa sẵn sàng');

      try {
        const lines = services.map(svc => ({
          name: svc.name,
          unit: 'lần',
          qty: svc.quantity || 1,
          unit_price: svc.price,
          amount: svc.price * (svc.quantity || 1),
          vat_rate: svc.vat_rate || 0
        }));

        const total = lines.reduce((sum, l) => sum + l.amount, 0);
        const vatAmount = lines.reduce((sum, l) => sum + (l.amount * l.vat_rate / 100), 0);

        const res = await svc.issueExternal(q, {
          source: 'clinical_encounter',
          source_id: e.id,
          buyer: {
            name: p.full_name,
            tax_code: p.tax_code || '0000000000', // MST mặc định nếu không có
            address: p.address || 'Chưa cập nhật',
            phone: p.phone || null,
            email: p.email || null
          },
          lines: lines
        });

        const invoiceNo = res?.invoice_no ?? res?.number ?? res?.code ?? res?.id ?? null;
        must(q, invoiceNo, 'Không nhận được số hóa đơn từ dịch vụ');

        q.audit('clinical_invoice', 'encounter', e.id, {
          invoice_no: invoiceNo,
          receipt_id: rc.id,
          total: total,
          vat_amount: vatAmount
        });

        return {
          ok: true,
          invoice_no: invoiceNo,
          total: total,
          vat_amount: vatAmount,
          encounter_id: e.id,
          receipt_id: rc.id
        };
      } catch (err) {
        q.audit('clinical_invoice_error', 'encounter', e.id, {
          error: String(err.message || err).slice(0, 200)
        });
        throw err;
      }
    });

    // ---------- KB-31 Báo cáo y tế tích hợp ----------
    // Báo cáo thống kê y tế theo Quyết định 23/2026/QĐ-BYT
    r.get('/api/clinical/medical-stats', ['manager', 'accountant', 'doctor'], (q) => {
      const { from, to, branch_id } = q.query;
      must(q, isDate(from) && isDate(to), 'Cần ngày bắt đầu và kết thúc (YYYY-MM-DD)');

      const branchScope = q.scope.sql('branch_id', 'clinical');
      const params = [...branchScope.params, from, to];

      // Thống kê lượt khám theo chuyên khoa
      const bySpecialty = db.all(`
        SELECT e.specialty, COUNT(*) as count
        FROM clinical_encounters e
        JOIN visits v ON v.id = e.visit_id
        WHERE ${branchScope.sql} AND DATE(v.registered_at) BETWEEN ? AND ?
        GROUP BY e.specialty
        ORDER BY count DESC
      `, ...params);

      // Thống kê bệnh phổ biến (ICD-10)
      const commonDiseases = db.all(`
        SELECT e.dx_primary_icd, COUNT(*) as count
        FROM clinical_encounters e
        JOIN visits v ON v.id = e.visit_id
        WHERE ${branchScope.sql} AND DATE(v.registered_at) BETWEEN ? AND ?
          AND e.dx_primary_icd IS NOT NULL
        GROUP BY e.dx_primary_icd
        ORDER BY count DESC
        LIMIT 20
      `, ...params);

      // Thống kê thuốc kê đơn
      const topDrugs = db.all(`
        SELECT d.name, SUM(pr.quantity) as total_qty, COUNT(DISTINCT pr.prescription_id) as rx_count
        FROM prescription_items pr
        JOIN drugs d ON d.id = pr.drug_id
        JOIN prescriptions p ON p.id = pr.prescription_id
        JOIN clinical_encounters e ON e.id = p.encounter_id
        JOIN visits v ON v.id = e.visit_id
        WHERE ${branchScope.sql} AND DATE(v.registered_at) BETWEEN ? AND ?
        GROUP BY d.id
        ORDER BY total_qty DESC
        LIMIT 15
      `, ...params);

      // Thống kê xét nghiệm, chẩn đoán hình ảnh
      const diagnostics = db.all(`
        SELECT s.category, COUNT(*) as count, SUM(s.price * vs.quantity) as revenue
        FROM visit_services vs
        JOIN services s ON s.id = vs.service_id
        JOIN visits v ON v.id = vs.visit_id
        WHERE ${branchScope.sql} AND DATE(v.registered_at) BETWEEN ? AND ?
          AND s.category IN ('lab', 'imaging')
        GROUP BY s.category
      `, ...params);

      q.audit('report', 'medical_statistics', null, { from, to });

      return {
        period: { from, to },
        summary: {
          total_encounters: bySpecialty.reduce((sum, s) => sum + s.count, 0),
          specialties: bySpecialty,
          common_diseases: commonDiseases,
          top_drugs: topDrugs,
          diagnostics: diagnostics
        }
      };
    });

    refill.routes(r, ctx, h);
    voiceScribe.routes(r, ctx, h);
  },
};
