// Lõi "Hồ sơ & kết quả trên app bệnh nhân" của phòng khám (module pa_records). Mỗi phòng khám một bản (make(ctx)).
//  - Gom kết quả từ 4 nguồn thành "mục kết quả" (kind): lab, imaging (xét nghiệm / CĐHA của phòng khám),
//    ext_lab (xét nghiệm gửi ngoài, ph_lab_orders), ext_imaging (ca CĐHA đối tác, ctx.services.imagingExt).
//  - Chính sách phát hành (stateOf): kết quả chỉ hiện cho bệnh nhân khi state = 'visible'.
//  - Dịch vụ cho nền tảng (ctx.services.pa_records) và tác vụ nền báo "Có kết quả mới" đúng một lần.
// Bệnh nhân chỉ thấy dữ liệu của chính mình: patientId do NỀN TẢNG lấy từ pa_links, ở đây tự giải gộp hồ sơ và kiểm tra từng bản ghi.
const P = require('../pa/common');
const T = require('../../core/time');

const HOUR = 3600e3;
const DAY = 864e5;
const KINDS = ['lab', 'imaging', 'ext_lab', 'ext_imaging'];
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const LOCAL_MINUTE_RE = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}$/;
const LOCAL_SECOND_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?$/;
const VN_SECOND_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/;

function validDay(s) {
  if (!DAY_RE.test(String(s ?? ''))) return false;
  const ms = Date.parse(s + 'T00:00:00Z');
  return !Number.isNaN(ms) && new Date(ms).toISOString().slice(0, 10) === s;
}
const addDays = (day, n) => new Date(Date.parse(day + 'T00:00:00Z') + n * DAY).toISOString().slice(0, 10);

// Mốc API luôn là giờ Việt Nam có offset. Chuỗi local không múi giờ coi là giờ VN;
// chuỗi UTC/có Z hoặc 'YYYY-MM-DD HH:MM:SS' đổi qua core/time.
function clock(value, fallback) {
  const raw = String(value ?? '').trim();
  let out = null;
  if (validDay(raw)) out = { at: raw, sort_at: `${raw}T00:00:00+07:00`, time_precision: 'date' };
  else if (raw) {
    let v = '';
    if (LOCAL_MINUTE_RE.test(raw)) v = raw.replace(' ', 'T') + ':00';
    else if (LOCAL_SECOND_RE.test(raw)) v = raw.replace(/\.\d+$/, '');
    else if (T.isUtc(raw)) v = T.toVn(raw);
    if (VN_SECOND_RE.test(v) && validDay(v.slice(0, 10)) && +v.slice(11, 13) <= 23 && +v.slice(14, 16) <= 59 && +v.slice(17, 19) <= 59)
      out = { at: `${v}+07:00`, sort_at: `${v}+07:00`, time_precision: 'minute' };
  }
  if (out) return out;
  if (fallback !== undefined && fallback !== value) {
    const f = clock(fallback);
    if (f) return { ...f, time_precision: 'unknown' };
  }
  return null;
}

function journeyWindow(o, fail) {
  const today = T.vnDay(new Date().toISOString());
  const from = o.from == null || o.from === '' ? addDays(today, -180) : String(o.from);
  const to = o.to == null || o.to === '' ? addDays(today, 180) : String(o.to);
  if (!validDay(from) || !validDay(to) || to < from || Date.parse(to + 'T00:00:00Z') - Date.parse(from + 'T00:00:00Z') > 400 * DAY)
    fail(400, 'Khoảng ngày không hợp lệ (tối đa 400 ngày)');
  const limit = o.limit == null || o.limit === '' ? 50 : Number(o.limit);
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) fail(400, 'limit không hợp lệ');
  return { from, to, limit };
}

function journeyCursor(value, fail) {
  if (value == null || value === '') return null;
  try {
    const parts = Buffer.from(String(value), 'base64url').toString('utf8').split('|');
    if (parts.length < 3 || !parts[0] || !parts[1] || !parts.slice(2).join('|')) throw new Error('cursor');
    return { sort_at: parts[0], kind: parts[1], id: parts.slice(2).join('|') };
  } catch { fail(400, 'Con trỏ không hợp lệ'); }
}
const encodeCursor = (x) => Buffer.from(`${x.sort_at}|${x.kind}|${x.id}`).toString('base64url');
const compareMilestone = (a, b) => String(a.sort_at).localeCompare(String(b.sort_at)) || String(a.kind).localeCompare(String(b.kind)) || String(a.id).localeCompare(String(b.id));
const STATE_LABEL = {
  visible: 'Đã hiện trên app', delay: 'Chờ đủ giờ', held: 'Đang giữ', critical_wait: 'Nguy kịch, chờ báo bệnh nhân',
  wait_manual: 'Chờ phát hành', pending: 'Chưa duyệt',
};
const FLAG_LABEL = { L: 'Thấp', H: 'Cao', LL: 'Rất thấp', HH: 'Rất cao', A: 'Bất thường' };
const DOC_LABEL = { sick_leave: 'Giấy nghỉ việc hưởng BHXH', referral: 'Giấy chuyển tuyến' };
const EXT_MIME = { pdf: 'application/pdf', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', dcm: 'application/dicom' };
const IMG_EXT = new Set(['jpg', 'jpeg', 'png', 'webp', 'gif']);

const ts = (s) => (s ? new Date(String(s).replace(' ', 'T')).getTime() : NaN);
const nowIso = () => new Date().toISOString();
const ymd = (ms) => { const d = new Date(ms), p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };
const inList = (a) => a.map(() => '?').join(',');
const legalNum = (k, d) => { try { const v = require('../../core/legal').get().patient_app_records?.[k]; return Number.isFinite(Number(v)) && v != null ? Number(v) : d; } catch { return d; } };

function make(ctx) {
  const { db } = ctx;
  const S = (k) => P.setting(db, k);
  const tenantCode = () => ctx.platform?.code ?? ctx.tenant?.code ?? null;
  const clinicName = () => P.clinicName(db, ctx.tenant);

  function policy() {
    const maxDelay = legalNum('max_delay_hours', 168);
    const delay = Math.min(Math.max(Number(S('patientapp.results_delay_hours')) || 0, 0), maxDelay);
    return { mode: S('patientapp.results_policy') === 'manual' ? 'manual' : 'after_approval', delay, hold: S('patientapp.critical_hold') !== '0' };
  }

  // ---------- Bệnh nhân ----------
  // Id hồ sơ gốc + hồ sơ phụ đã gộp. Hồ sơ đã xóa/không có: 404.
  function idsOf(patientId) {
    const main = P.resolvePatient(db, patientId);
    if (!main) ctx.fail(404, 'Không thấy hồ sơ bệnh nhân');
    return { main, ids: P.patientIds(db, main.id) };
  }

  // ---------- Mục kết quả ----------
  // Xét nghiệm + CĐHA của phòng khám. o: { ids?, id?, since? (YYYY-MM-DD) }
  function clinicItems(o = {}) {
    const w = [], a = [];
    if (o.ids) { w.push(`v.patient_id IN (${inList(o.ids)})`); a.push(...o.ids); }
    if (o.id != null) { w.push('vs.id = ?'); a.push(Number(o.id)); }
    if (o.since) { w.push('substr(COALESCE(r.approved_at, l.approved_at, vs.result_at, v.registered_at), 1, 10) >= ?'); a.push(o.since); }
    const rows = db.all(`SELECT vs.id, vs.visit_id, vs.status AS vs_status, vs.result AS vs_result, vs.result_at, s.name AS service_name, s.category,
        v.code AS visit_code, v.patient_id, v.branch_id, v.registered_at, p.code AS patient_code, p.full_name AS patient_name,
        l.id AS lab_id, l.stage, l.approved_at AS lab_approved_at, l.description AS lab_desc, l.conclusion AS lab_concl, l.critical AS lab_critical,
        (SELECT COUNT(*) FROM clinical_lab_values x WHERE x.lab_id = l.id AND x.flag IN ('LL','HH')) AS crit_n,
        (SELECT COUNT(*) FROM clinical_lab_values x WHERE x.lab_id = l.id AND x.flag <> 'N') AS abn_n,
        r.id AS rep_id, r.status AS rep_status, r.approved_at AS rep_approved_at, r.description AS rep_desc, r.conclusion AS rep_concl
      FROM visit_services vs JOIN services s ON s.id = vs.service_id JOIN visits v ON v.id = vs.visit_id JOIN patients p ON p.id = v.patient_id
      LEFT JOIN clinical_lab_orders l ON l.visit_service_id = vs.id LEFT JOIN clinical_imaging_reports r ON r.visit_service_id = vs.id
      WHERE s.category IN ('lab','imaging') AND vs.status <> 'cancelled' AND v.status <> 'cancelled'
        AND NOT EXISTS (SELECT 1 FROM clinical_imaging_studies st WHERE st.visit_service_id = vs.id AND st.kind = 'partner')
        ${w.length ? 'AND ' + w.join(' AND ') : ''}
      ORDER BY vs.id DESC LIMIT 2000`, ...a);
    const out = [];
    for (const x of rows) {
      const img = x.category === 'imaging';
      let approved, entered, at, desc, concl;
      if (img && x.rep_id) {
        approved = x.rep_status === 'approved'; entered = x.rep_status === 'draft'; at = x.rep_approved_at; desc = x.rep_desc; concl = x.rep_concl;
      } else {
        const stage = x.stage ?? (x.vs_status === 'done' ? 'approved' : null);
        approved = stage === 'approved'; entered = stage === 'resulted'; at = x.lab_approved_at ?? x.result_at ?? x.registered_at; desc = x.lab_desc; concl = x.lab_concl;
      }
      if (!approved && !entered) continue;
      out.push({ kind: img ? 'imaging' : 'lab', id: x.id, title: x.service_name, category: x.category, visit_id: x.visit_id, visit_code: x.visit_code,
        patient_id: x.patient_id, patient_code: x.patient_code, patient_name: x.patient_name, branch_id: x.branch_id ?? 1,
        approved, approved_at: approved ? at : null, critical: !!(x.lab_critical || x.crit_n), abnormal: x.abn_n > 0,
        _x: { lab_id: x.lab_id, rep_id: x.rep_id, desc, concl, vs_result: x.vs_result } });
    }
    return out;
  }

  const extLabSql = (w) => `SELECT o.id, o.sample_code, o.patient_id, o.visit_id, o.branch_id, o.result_at, o.sent_at, o.collected_at, o.result_text, o.result_file_name,
      (o.result_file IS NOT NULL AND o.result_file <> '') AS has_file, v.code AS visit_code, p.code AS patient_code, p.full_name AS patient_name,
      (SELECT group_concat(i.name, ', ') FROM ph_lab_order_items i WHERE i.order_id = o.id) AS names
    FROM ph_lab_orders o JOIN patients p ON p.id = o.patient_id LEFT JOIN visits v ON v.id = o.visit_id
    WHERE o.status = 'resulted' ${w}`;
  function extLabItems(o = {}) {
    const w = [], a = [];
    if (o.ids) { w.push(`o.patient_id IN (${inList(o.ids)})`); a.push(...o.ids); }
    if (o.id != null) { w.push('o.id = ?'); a.push(Number(o.id)); }
    if (o.since) { w.push('substr(COALESCE(o.result_at, o.sent_at, o.collected_at), 1, 10) >= ?'); a.push(o.since); }
    let rows;
    try { rows = db.all(extLabSql(w.length ? 'AND ' + w.join(' AND ') : '') + ' ORDER BY o.id DESC LIMIT 1000', ...a); } catch { return []; }   // kho thuốc chưa có bảng
    return rows.map(x => ({ kind: 'ext_lab', id: x.id, title: 'Xét nghiệm gửi ngoài' + (x.names ? ': ' + x.names : ` (mẫu ${x.sample_code})`), category: 'lab', visit_id: x.visit_id ?? null,
      visit_code: x.visit_code ?? null, patient_id: x.patient_id, patient_code: x.patient_code, patient_name: x.patient_name, branch_id: x.branch_id ?? 1,
      approved: true, approved_at: x.result_at ?? x.sent_at ?? x.collected_at, critical: false, abnormal: false, _x: { result_text: x.result_text, has_file: !!x.has_file, file_name: x.result_file_name, sample_code: x.sample_code } }));
  }

  // Ca CĐHA đối tác đã nhận (nhóm HA). Gọi bằng ?. vì dịch vụ có thể chưa có.
  function extImagingItems(ids, mainPatient) {
    let rs = [];
    try { rs = ctx.services.imagingExt?.resultsForPatient?.({ patientIds: ids }) ?? []; } catch { rs = []; }
    return rs.map(r => ({ kind: 'ext_imaging', id: r.id, title: `${r.modality ?? 'CĐHA'}${r.body_part ? ' ' + r.body_part : ''} (đối tác)`.trim(), category: 'imaging',
      visit_id: r.visit_id ?? null, visit_code: r.visit_code ?? null, patient_id: mainPatient.id, patient_code: mainPatient.code, patient_name: mainPatient.full_name,
      branch_id: mainPatient.branch_id ?? 1, approved: true, approved_at: r.completed_at ?? r.submitted_at ?? null, critical: !!r.critical, abnormal: false, _x: { r } }));
  }

  // Mọi mục kết quả của một bệnh nhân (đã giải gộp).
  function itemsFor(patientId, o = {}) {
    const { main, ids } = idsOf(patientId);
    return { main, ids, items: [...clinicItems({ ids, since: o.since }), ...extLabItems({ ids, since: o.since }), ...extImagingItems(ids, main)] };
  }
  const pubGet = (kind, id) => db.get('SELECT * FROM pa_publications WHERE kind = ? AND ref_id = ?', kind, Number(id)) ?? null;

  // Trạng thái hiển thị với bệnh nhân (xem docs/modules/pa_records.md)
  function stateOf(it, pub, pol, now = Date.now()) {
    if (!it.approved) return 'pending';
    if (pub?.status === 'held') return 'held';
    if (pub?.status === 'released') return 'visible';            // bác sĩ đã báo bệnh nhân, cho hiện
    if (it.critical && pol.hold) return 'critical_wait';
    if (pub?.status === 'published') return 'visible';           // nhân viên phát hành
    if (pol.mode === 'manual') return 'wait_manual';
    const at = ts(it.approved_at);
    return Number.isNaN(at) || now >= at + pol.delay * HOUR ? 'visible' : 'delay';
  }
  const visibleAt = (it, pol) => (ts(it.approved_at) + pol.delay * HOUR) || null;
  const decorate = (it, pol) => { const pub = pubGet(it.kind, it.id); return { ...it, pub, state: stateOf(it, pub, pol) }; };

  // ---------- Dịch vụ cho nền tảng ----------
  const audit = (o, entity, id, what, extra) => P.appAudit(db, 'patient_app_view', entity, id, { account_id: o.accountId ?? null, profile_id: o.profileId ?? null, what, ...extra });

  function visits(o) {
    const { main, ids } = idsOf(o.patientId), pol = policy();
    const showDx = S('patientapp.show_diagnosis') !== '0';
    const vis = {};
    for (const it of itemsFor(o.patientId).items) if (it.visit_id && decorate(it, pol).state === 'visible') vis[it.visit_id] = (vis[it.visit_id] ?? 0) + 1;
    const rows = db.all(`SELECT v.id, v.code, v.registered_at, v.status, v.reason, v.visit_type, u.full_name AS doctor_name, e.status AS enc_status, e.dx_primary_text, e.dx_primary_icd
      FROM visits v LEFT JOIN users u ON u.id = v.doctor_id LEFT JOIN clinical_encounters e ON e.visit_id = v.id
      WHERE v.patient_id IN (${inList(ids)}) AND v.status <> 'cancelled' ORDER BY v.registered_at DESC, v.id DESC LIMIT 200`, ...ids);
    audit(o, 'patient', main.id, 'visits');
    return rows.map(v => ({ id: v.id, code: v.code, date: v.registered_at, status: v.status, reason: v.reason ?? null, visit_type: v.visit_type, doctor_name: v.doctor_name ?? null,
      diagnosis: showDx && ['completed', 'signed'].includes(v.enc_status) ? (v.dx_primary_text ?? null) : null, results_count: vis[v.id] ?? 0 }));
  }

  function visit(o) {
    const { main, ids } = idsOf(o.patientId), pol = policy();
    const v = db.get(`SELECT v.*, u.full_name AS doctor_name FROM visits v LEFT JOIN users u ON u.id = v.doctor_id WHERE v.id = ?`, Number(o.visitId));
    if (!v || !ids.includes(v.patient_id) || v.status === 'cancelled') ctx.fail(404, 'Không thấy lượt khám');
    const enc = db.get('SELECT * FROM clinical_encounters WHERE visit_id = ?', v.id);
    const done = enc && ['completed', 'signed'].includes(enc.status);
    const out = { id: v.id, code: v.code, date: v.registered_at, status: v.status, reason: v.reason ?? null, visit_type: v.visit_type, doctor_name: v.doctor_name ?? null, followup_date: null };
    if (done && S('patientapp.show_diagnosis') !== '0') {
      let secondary = [];
      try { secondary = JSON.parse(enc.dx_secondary || '[]').map(d => ({ icd: d.icd ?? null, text: d.text ?? '' })); } catch { secondary = []; }
      out.diagnosis = { primary_icd: enc.dx_primary_icd ?? null, primary_text: enc.dx_primary_text ?? null, secondary, conclusion: enc.conclusion ?? null };
    }
    const rxs = db.all("SELECT * FROM prescriptions WHERE visit_id = ? AND status <> 'cancelled' ORDER BY id", v.id);
    out.followup_date = (done ? enc.followup_date : null) ?? rxs.find(r => r.followup_date)?.followup_date ?? null;
    out.advice = rxs.map(r => r.advice).filter(Boolean);
    if (S('patientapp.show_prescriptions') !== '0') {
      out.prescriptions = rxs.map(r => ({ id: r.id, code: r.code, issued_at: r.issued_at, status: r.status,
        items: db.all(`SELECT d.name AS drug_name, d.strength, i.quantity, i.unit, i.dose, i.frequency, i.route, i.days, i.instructions
          FROM prescription_items i JOIN drugs d ON d.id = i.drug_id WHERE i.prescription_id = ? ORDER BY i.id`, r.id) })).filter(r => r.items.length);
    }
    // Dịch vụ đã làm + trạng thái kết quả (không nói rõ lý do khi kết quả chưa hiện: giữ, nguy kịch)
    const results = itemsFor(o.patientId).items.filter(it => it.visit_id === v.id).map(it => decorate(it, pol));
    const byVs = new Map(results.filter(r => r.kind === 'lab' || r.kind === 'imaging').map(r => [r.id, r]));
    out.services = db.all(`SELECT vs.id, vs.status, vs.quantity, s.name, s.category FROM visit_services vs JOIN services s ON s.id = vs.service_id
      WHERE vs.visit_id = ? AND vs.status <> 'cancelled' ORDER BY vs.id`, v.id).map(s => {
      const r = byVs.get(s.id), canSee = r?.state === 'visible';
      const lab = ['lab', 'imaging'].includes(s.category);
      return { id: s.id, name: s.name, category: s.category, status: s.status, quantity: s.quantity,
        result: !lab ? null : canSee ? { kind: r.kind, id: r.id } : null,
        result_status: !lab ? null : canSee ? 'ready' : (s.status === 'done' || r) ? 'processing' : 'waiting' };
    });
    out.results = results.filter(r => r.state === 'visible').map(r => ({ kind: r.kind, id: r.id, title: r.title, category: r.category, approved_at: r.approved_at, abnormal: !!r.abnormal }));
    out.documents = db.all("SELECT code, doc_type, issued_at FROM clinical_documents WHERE visit_id = ? AND status = 'issued' ORDER BY id", v.id)
      .map(d => ({ code: d.code, type: d.doc_type, label: DOC_LABEL[d.doc_type] ?? d.doc_type, issued_at: d.issued_at }));
    if (S('patientapp.show_invoices') !== '0') {
      try {
        const L = require('../finance/lib');
        out.receipts = db.all("SELECT id FROM fin_receipts WHERE visit_id = ? AND status = 'active' ORDER BY id", v.id).map(x => {
          const r = L.receiptState(db, x.id);
          return { code: r.code, created_at: r.created_at, subtotal: r.subtotal, discount: r.discount, patient_due: r.patient_due, paid: r.paid, outstanding: r.outstanding, state: r.state,
            items: db.all('SELECT name, qty, patient_amount AS amount FROM fin_receipt_items WHERE receipt_id = ? AND active = 1 ORDER BY id', r.id) };
        });
      } catch { out.receipts = []; }
    }
    audit(o, 'visit', v.id, 'visit');
    return out;
  }

  function results(o) {
    const pol = policy();
    const { main, items } = itemsFor(o.patientId);
    const list = items.map(it => decorate(it, pol)).filter(it => it.state === 'visible')
      .sort((a, b) => String(b.approved_at ?? '').localeCompare(String(a.approved_at ?? '')) || b.id - a.id)
      .map(it => ({ kind: it.kind, id: it.id, title: it.title, category: it.category, visit_id: it.visit_id, visit_code: it.visit_code, approved_at: it.approved_at, abnormal: !!it.abnormal,
        external: it.kind.startsWith('ext_') }));
    audit(o, 'patient', main.id, 'results');
    return list;
  }

  // Tệp (ảnh, PDF) gắn với một mục kết quả: [{ id, name, ext, mime, kind: dicom|image|pdf }]
  function filesOf(it, ids) {
    if (it.kind === 'imaging') {
      return db.all(`SELECT a.id, a.name, a.ext FROM clinical_imaging_studies s JOIN clinical_attachments a ON a.id = s.attachment_id
        WHERE s.visit_service_id = ? AND s.kind = 'attachment' AND a.status = 'ready' AND a.deleted_at IS NULL AND a.patient_id IN (${inList(ids)}) ORDER BY s.id`, it.id, ...ids)
        .map(f => ({ id: f.id, name: f.name, mime: EXT_MIME[String(f.ext).toLowerCase()] ?? 'application/octet-stream',
          kind: String(f.ext).toLowerCase() === 'pdf' ? 'pdf' : String(f.ext).toLowerCase() === 'dcm' ? 'dicom' : IMG_EXT.has(String(f.ext).toLowerCase()) ? 'image' : 'other' }))
        .filter(f => f.kind !== 'other');
    }
    if (it.kind === 'ext_lab') return it._x.has_file ? [{ id: 1, name: it._x.file_name || `ket-qua-${it._x.sample_code}.pdf`, mime: 'application/pdf', kind: 'pdf' }] : [];
    if (it.kind === 'ext_imaging') {
      const r = it._x.r, out = [];
      for (const s of r.series ?? []) for (const f of s.files ?? []) out.push({ id: f.id, name: f.name, kind: f.kind === 'dicom' ? 'dicom' : 'image', mime: f.kind === 'dicom' ? 'application/dicom' : 'image/*' });
      if (r.report_pdf_file_id != null) out.push({ id: r.report_pdf_file_id, name: 'bao-cao-cdha.pdf', mime: 'application/pdf', kind: 'pdf' });
      return out;
    }
    return [];
  }

  function visibleItem(patientId, kind, id) {
    if (!KINDS.includes(kind)) ctx.fail(404, 'Không thấy kết quả');
    const { main, ids } = idsOf(patientId), pol = policy();
    let it;
    if (kind === 'lab' || kind === 'imaging') it = clinicItems({ ids, id }).find(x => x.kind === kind);
    else if (kind === 'ext_lab') it = extLabItems({ ids, id })[0];
    else it = extImagingItems(ids, main).find(x => Number(x.id) === Number(id));
    if (!it || decorate(it, pol).state !== 'visible') ctx.fail(404, 'Không thấy kết quả');
    return { main, ids, it };
  }

  function result(o) {
    const { main, ids, it } = visibleItem(o.patientId, o.kind, o.id);
    const out = { kind: it.kind, id: it.id, title: it.title, category: it.category, visit_id: it.visit_id, visit_code: it.visit_code, approved_at: it.approved_at,
      external: it.kind.startsWith('ext_'), values: [], description: null, conclusion: null, result_text: null, report: null, series: [], documents: [] };
    if (it.kind === 'lab' || it.kind === 'imaging') {
      const x = it._x;
      if (x.lab_id && it.kind === 'lab') out.values = db.all('SELECT name, value, unit, ref_low, ref_high, flag FROM clinical_lab_values WHERE lab_id = ? ORDER BY pos, id', x.lab_id)
        .map(v => ({ ...v, flag_label: FLAG_LABEL[v.flag] ?? null }));
      out.description = x.desc ?? null; out.conclusion = x.concl ?? null;
      if (!x.lab_id && !x.rep_id) out.result_text = x.vs_result ?? null;
      if (x.rep_id) {
        const rep = db.get('SELECT r.*, a.full_name AS approved_name, b.full_name AS reported_name FROM clinical_imaging_reports r LEFT JOIN users a ON a.id = r.approved_by LEFT JOIN users b ON b.id = r.reported_by WHERE r.id = ?', x.rep_id);
        out.report = { description: rep.description ?? null, conclusion: rep.conclusion ?? null, doctor_name: rep.approved_name ?? rep.reported_name ?? null, approved_at: rep.approved_at };
      }
    } else if (it.kind === 'ext_lab') {
      out.result_text = it._x.result_text ?? null;
    } else {
      const r = it._x.r;
      out.report = { description: r.findings ?? null, conclusion: r.conclusion ?? null, doctor_name: r.radiologist_name ?? null, approved_at: r.completed_at ?? null, partner_name: r.partner_name ?? null };
    }
    const files = filesOf(it, ids);
    const ext = it.kind === 'ext_imaging' ? (it._x.r.series ?? []) : null;
    if (ext) out.series = ext.map(s => ({ key: String(s.key), label: s.label ?? s.modality ?? 'Loạt ảnh', modality: s.modality ?? null,
      files: (s.files ?? []).map((f, i) => ({ id: f.id, name: f.name, instance_no: f.instance_no ?? i + 1, kind: f.kind === 'dicom' ? 'dicom' : 'image' })) }));
    else {
      const d = files.filter(f => f.kind === 'dicom'), im = files.filter(f => f.kind === 'image');
      if (d.length) out.series.push({ key: 'dicom', label: 'Ảnh DICOM', modality: null, files: d.map((f, i) => ({ id: f.id, name: f.name, instance_no: i + 1, kind: 'dicom' })) });
      if (im.length) out.series.push({ key: 'image', label: 'Ảnh', modality: null, files: im.map((f, i) => ({ id: f.id, name: f.name, instance_no: i + 1, kind: 'image' })) });
    }
    out.documents = files.filter(f => f.kind === 'pdf').map(f => ({ id: f.id, name: f.name }));
    audit(o, 'result', `${it.kind}:${it.id}`, 'result', { kind: it.kind, id: it.id, patient_id: main.id });
    return out;
  }

  const assemble = (id) => Buffer.concat(db.all('SELECT data_enc FROM clinical_attachment_parts WHERE attachment_id = ? ORDER BY n', Number(id))
    .map(x => Buffer.from(ctx.crypto.decrypt(x.data_enc), 'base64')));

  function file(o) {
    const { main, ids, it } = visibleItem(o.patientId, o.kind, o.id);
    const f = filesOf(it, ids).find(x => String(x.id) === String(o.fileId));
    if (!f) ctx.fail(404, 'Không thấy tệp');
    let out;
    if (it.kind === 'imaging') out = { buffer: assemble(f.id), mime: f.mime, name: f.name };
    else if (it.kind === 'ext_lab') {
      const row = db.get('SELECT result_file, result_file_name FROM ph_lab_orders WHERE id = ?', it.id);
      const m = /^data:application\/pdf;base64,(.+)$/s.exec(row?.result_file ?? '');
      if (!m) ctx.fail(404, 'Không thấy tệp');
      out = { buffer: Buffer.from(m[1], 'base64'), mime: 'application/pdf', name: f.name };
    } else {
      const r = ctx.services.imagingExt?.fileForPatient?.({ patientIds: ids, fileId: f.id });
      if (!r) ctx.fail(404, 'Không thấy tệp');
      out = { buffer: r.buffer, mime: r.mime || f.mime, name: r.name || f.name };
    }
    if (!Object.values(EXT_MIME).includes(out.mime)) out.mime = 'application/octet-stream';
    audit(o, 'result_file', `${it.kind}:${it.id}`, 'result_file', { kind: it.kind, id: it.id, file_id: f.id, patient_id: main.id });
    return out;
  }

  // ---------- Lộ trình bệnh nhân (I1): dựng từ bảng nguồn, không đọc completion_events ----------
  function journey(o = {}) {
    const { main, ids } = idsOf(o.patientId);
    const { from, to, limit } = journeyWindow(o, ctx.fail);
    const cursor = journeyCursor(o.cursor, ctx.fail);
    const today = T.vnDay(nowIso());
    const inIds = inList(ids);
    const pol = policy(), showDx = S('patientapp.show_diagnosis') !== '0', showRx = S('patientapp.show_prescriptions') !== '0';
    const items = [], seen = new Set();
    const add = (m) => {
      let id = m.id;
      if (seen.has(id)) { let n = 2; while (seen.has(`${id}:${n}`)) n++; id = `${id}:${n}`; }
      seen.add(id);
      items.push({ ...m, id });
    };
    const put = (id, kind, at, fallback, extra = {}) => {
      const s = clock(at, fallback);
      if (s) add({ id, kind, at: s.at, sort_at: s.sort_at, time_precision: s.time_precision, planned: false, ...extra });
    };

    // Lượt khám và bệnh án.
    const visits = db.all(`SELECT v.id, v.code, v.status, v.registered_at, v.started_at, v.finished_at,
        e.id AS enc_id, e.status AS enc_status, e.completed_at, e.dx_primary_icd, e.dx_primary_text, e.dx_secondary, e.conclusion
      FROM visits v LEFT JOIN clinical_encounters e ON e.visit_id = v.id
      WHERE v.patient_id IN (${inIds}) AND v.status <> 'cancelled'`, ...ids);
    for (const v of visits) {
      const b = { visit_id: v.id, visit_code: v.code };
      put(`visit:${v.id}:registered`, 'visit_registered', v.registered_at, null,
        { ...b, status: v.status, title: 'Đã tiếp nhận lượt khám', ref: { kind: 'visit', id: v.id } });
      if (v.started_at) put(`visit:${v.id}:started`, 'visit_started', v.started_at, v.registered_at,
        { ...b, status: v.status, title: 'Bắt đầu khám', ref: { kind: 'visit', id: v.id } });
      if (v.enc_id && ['completed', 'signed'].includes(v.enc_status) && v.completed_at) {
        const extra = { ...b, status: v.enc_status, title: 'Hoàn tất khám', ref: { kind: 'encounter', id: v.enc_id } };
        if (showDx) {
          let secondary = [];
          try { secondary = JSON.parse(v.dx_secondary || '[]').map(d => ({ icd: d.icd ?? null, text: d.text ?? '' })); } catch { secondary = []; }
          extra.diagnosis = { primary_icd: v.dx_primary_icd ?? null, primary_text: v.dx_primary_text ?? null, secondary, conclusion: v.conclusion ?? null };
        }
        put(`encounter:${v.enc_id}:completed`, 'exam_completed', v.completed_at, v.registered_at, extra);
      }
      if (v.finished_at) put(`visit:${v.id}:closed`, 'visit_closed', v.finished_at, v.registered_at,
        { ...b, status: v.status, title: 'Kết thúc lượt khám', ref: { kind: 'visit', id: v.id } });
    }

    // Lịch hẹn: không trả thông tin khách vãng lai, ghi chú hay lý do hủy.
    const appointments = db.all(`SELECT a.id, a.start_at, a.status, a.visit_id, u.full_name AS doctor_name, v.code AS visit_code
      FROM appointments a LEFT JOIN users u ON u.id = a.doctor_id LEFT JOIN visits v ON v.id = a.visit_id
      WHERE a.patient_id IN (${inIds})`, ...ids);
    for (const a of appointments) {
      const s = clock(a.start_at);
      const planned = ['pending', 'confirmed'].includes(a.status) && !!s && Date.parse(s.sort_at) > Date.now();
      put(`appointment:${a.id}`, 'appointment', a.start_at, null,
        { visit_id: a.visit_id ?? null, visit_code: a.visit_code ?? null, status: a.status, planned, title: 'Lịch hẹn khám',
          doctor_name: a.doctor_name ?? null, ref: { kind: 'appointment', id: a.id } });
    }

    // Kết quả đã decorate để quyết định visible; không lộ trạng thái publication cho bệnh nhân.
    const resultItems = itemsFor(main.id).items.map(it => decorate(it, pol));
    const resultByVs = new Map();
    for (const it of resultItems) if ((it.kind === 'lab' || it.kind === 'imaging') && !resultByVs.has(it.id)) resultByVs.set(it.id, it);

    // Chỉ định và các mốc vận hành của xét nghiệm.
    const services = db.all(`SELECT vs.id, vs.visit_id, vs.status, vs.quantity, vs.created_at, s.name, s.category, v.code AS visit_code,
        l.stage, l.collected_at, l.started_at
      FROM visit_services vs JOIN services s ON s.id = vs.service_id JOIN visits v ON v.id = vs.visit_id
      LEFT JOIN clinical_lab_orders l ON l.visit_service_id = vs.id
      WHERE v.patient_id IN (${inIds}) AND v.status <> 'cancelled'`, ...ids);
    const serviceById = new Map(services.map(s => [s.id, s]));
    for (const s of services) {
      const b = { visit_id: s.visit_id, visit_code: s.visit_code };
      const r = resultByVs.get(s.id), canSee = r?.state === 'visible', lab = ['lab', 'imaging'].includes(s.category);
      put(`service:${s.id}:ordered`, 'service_ordered', s.created_at, null,
        { ...b, status: s.status, title: s.name, service: { id: s.id, category: s.category, quantity: s.quantity },
          result_status: !lab ? null : canSee ? 'ready' : (s.status === 'done' || r) ? 'processing' : 'waiting',
          result: lab && canSee ? { kind: r.kind, id: r.id } : null, ref: { kind: 'visit_service', id: s.id } });
      if (s.collected_at) put(`service:${s.id}:sample_collected`, 'sample_collected', s.collected_at, s.created_at,
        { ...b, status: s.stage, title: `Đã lấy mẫu: ${s.name}`, service: { id: s.id, category: s.category, quantity: s.quantity }, ref: { kind: 'visit_service', id: s.id } });
      if (s.started_at) put(`service:${s.id}:in_progress`, 'service_in_progress', s.started_at, s.created_at,
        { ...b, status: s.stage, title: `Đang thực hiện: ${s.name}`, service: { id: s.id, category: s.category, quantity: s.quantity }, ref: { kind: 'visit_service', id: s.id } });
    }

    // Kết quả chỉ thành mốc service_completed khi đã visible.
    for (const it of resultItems) {
      if (it.state !== 'visible') continue;
      if (it.kind === 'ext_imaging' && !it._x?.r?.completed_at) continue;   // đối tác chỉ nhận ca completed
      const clinic = it.kind === 'lab' || it.kind === 'imaging';
      const sv = clinic ? serviceById.get(it.id) : null;
      const extra = {
        visit_id: it.visit_id ?? null, visit_code: it.visit_code ?? null,
        status: it.kind === 'ext_lab' ? 'resulted' : it.kind === 'ext_imaging' ? 'completed' : it.kind === 'imaging' ? 'approved' : 'done',
        title: it.title, result_status: 'ready', result: { kind: it.kind, id: it.id },
        ref: clinic ? { kind: 'visit_service', id: it.id } : { kind: it.kind, id: it.id },
      };
      if (clinic) extra.service = { id: it.id, category: it.category, quantity: sv?.quantity ?? 1 };
      put(clinic ? `service:${it.id}:completed` : `result:${it.kind}:${it.id}:completed`, 'service_completed', it.approved_at, null, extra);
    }

    // Đơn thuốc và thuốc đã giao.
    const rxRows = db.all(`SELECT rx.id, rx.code, rx.visit_id, rx.status, rx.issued_at, rx.followup_date, v.code AS visit_code
      FROM prescriptions rx LEFT JOIN visits v ON v.id = rx.visit_id
      WHERE rx.patient_id IN (${inIds}) AND rx.status <> 'cancelled'`, ...ids);
    for (const rx of rxRows) {
      const rxOut = { id: rx.id, code: rx.code ?? null, status: rx.status };
      if (showRx) rxOut.items = db.all(`SELECT d.name AS drug_name, d.strength, i.quantity, i.unit, i.dose, i.frequency, i.route, i.days, i.instructions
        FROM prescription_items i JOIN drugs d ON d.id = i.drug_id WHERE i.prescription_id = ? ORDER BY i.id`, rx.id);
      put(`prescription:${rx.id}:issued`, 'prescription_issued', rx.issued_at, null,
        { visit_id: rx.visit_id, visit_code: rx.visit_code ?? null, status: rx.status, title: 'Đơn thuốc', prescription: rxOut, ref: { kind: 'prescription', id: rx.id } });
    }
    const deliveries = db.all(`SELECT d.id, d.status, d.delivered_at, rx.id AS prescription_id, rx.visit_id, v.code AS visit_code
      FROM deliveries d JOIN prescriptions rx ON d.source_type = 'prescription' AND d.source_id = rx.id
      LEFT JOIN visits v ON v.id = rx.visit_id
      WHERE rx.patient_id IN (${inIds}) AND d.delivered_at IS NOT NULL`, ...ids);
    for (const d of deliveries) put(`delivery:${d.id}:delivered`, 'medication_delivered', d.delivered_at, null,
      { visit_id: d.visit_id ?? null, visit_code: d.visit_code ?? null, status: d.status, title: 'Đã giao thuốc',
        prescription_id: d.prescription_id, ref: { kind: 'delivery', id: d.id } });

    // Tái khám: bảng followups thắng; chỉ fallback sang prescriptions.followup_date khi visit chưa có followup.
    const followups = db.all(`SELECT f.id, f.visit_id, f.due_date, f.status, v.code AS visit_code
      FROM followups f LEFT JOIN visits v ON v.id = f.visit_id WHERE f.patient_id IN (${inIds})`, ...ids);
    const followupVisits = new Set(followups.map(f => f.visit_id).filter(x => x != null));
    const followup = (id, due, extra) => {
      if (!validDay(due)) return;
      put(`followup:${id}:${due}`, 'followup_due', due, null,
        { ...extra, status: extra.status ?? 'pending', planned: !['attended', 'cancelled'].includes(extra.status) && due >= today,
          title: 'Hẹn tái khám', ref: extra.ref });
    };
    for (const f of followups) {
      const due = String(f.due_date ?? '').slice(0, 10);
      followup(f.visit_id ?? f.id, due, { visit_id: f.visit_id ?? null, visit_code: f.visit_code ?? null, status: f.status, ref: { kind: 'followup', id: f.id } });
    }
    for (const rx of rxRows) {
      if (!rx.followup_date || followupVisits.has(rx.visit_id)) continue;
      followup(rx.visit_id ?? rx.id, String(rx.followup_date).slice(0, 10),
        { visit_id: rx.visit_id, visit_code: rx.visit_code ?? null, status: 'pending', ref: { kind: 'prescription', id: rx.id } });
    }

    const sorted = items.filter(x => x.sort_at.slice(0, 10) >= from && x.sort_at.slice(0, 10) <= to).sort(compareMilestone);
    let start = 0;
    if (cursor) while (start < sorted.length && compareMilestone(sorted[start], cursor) <= 0) start++;
    const page = sorted.slice(start, start + limit);
    const next_cursor = start + page.length < sorted.length && page.length ? encodeCursor(page[page.length - 1]) : null;
    audit(o, 'patient', main.id, 'journey', { patient_id: main.id });
    return { items: page, next_cursor, from, to, timezone: 'Asia/Ho_Chi_Minh' };
  }

  // ---------- Nhân viên ----------
  function linkedSet() {
    const pl = ctx.platform?.services?.patients, code = tenantCode(), set = new Set();
    if (!pl?.linkedPatientIds || !code) return set;
    for (const pid of pl.linkedPatientIds(code)) { const m = P.resolvePatient(db, pid); if (m) P.patientIds(db, m.id).forEach(x => set.add(x)); }
    return set;
  }
  // Danh sách kết quả gần đây cho nhân viên (kèm trạng thái). days: số ngày gần đây.
  function staffList({ days = 30, status, q, scope }) {
    const pol = policy(), since = ymd(Date.now() - days * 864e5), linked = linkedSet();
    let items = [...clinicItems({ since }), ...extLabItems({ since })];
    for (const pid of linkedPatientMainIds()) {
      const main = db.get('SELECT * FROM patients WHERE id = ?', pid);
      if (main) items.push(...extImagingItems(P.patientIds(db, pid), main).filter(x => !x.approved_at || ymd(ts(x.approved_at) || 0) >= since));
    }
    if (scope) items = items.filter(x => scope(x.branch_id));
    const needle = String(q ?? '').trim().toLowerCase();
    if (needle) items = items.filter(x => [x.patient_name, x.patient_code, x.title, x.visit_code].some(s => String(s ?? '').toLowerCase().includes(needle)));
    const rows = items.map(x => decorate(x, pol)).filter(x => !status || x.state === status)
      .sort((a, b) => String(b.approved_at ?? '9').localeCompare(String(a.approved_at ?? '9')) || b.id - a.id).slice(0, 300)
      .map(x => ({ kind: x.kind, id: x.id, title: x.title, category: x.category, patient_id: x.patient_id, patient_code: x.patient_code, patient_name: x.patient_name,
        visit_code: x.visit_code, approved_at: x.approved_at, critical: x.critical, state: x.state, state_label: STATE_LABEL[x.state], visible_at: x.state === 'delay' ? visibleAt(x, pol) && new Date(visibleAt(x, pol)).toISOString() : null,
        has_app: linked.has(x.patient_id), notified_at: x.pub?.notified_at ?? null,
        publication: x.pub && x.pub.status !== 'auto' ? { status: x.pub.status, by_name: x.pub.by_name, at: x.pub.at, reason: x.pub.reason } : null }));
    return { policy: pol, items: rows };
  }
  function linkedPatientMainIds() {
    const pl = ctx.platform?.services?.patients, code = tenantCode();
    if (!pl?.linkedPatientIds || !code) return [];
    return [...new Set(pl.linkedPatientIds(code).map(pid => P.resolvePatient(db, pid)?.id).filter(Boolean))];
  }

  // Tìm một mục theo (kind, id) không cần biết bệnh nhân (nhân viên thao tác).
  function findAny(kind, id) {
    if (!KINDS.includes(kind)) return null;
    if (kind === 'lab' || kind === 'imaging') return clinicItems({ id }).find(x => x.kind === kind) ?? null;
    if (kind === 'ext_lab') return extLabItems({ id })[0] ?? null;
    for (const pid of linkedPatientMainIds()) {
      const main = db.get('SELECT * FROM patients WHERE id = ?', pid);
      const it = main && extImagingItems(P.patientIds(db, pid), main).find(x => Number(x.id) === Number(id));
      if (it) return it;
    }
    return null;
  }
  function setPub(kind, id, status, user, reason) {
    db.run(`INSERT INTO pa_publications(kind, ref_id, status, by_user, by_name, at, reason) VALUES (?,?,?,?,?,?,?)
      ON CONFLICT(kind, ref_id) DO UPDATE SET status = excluded.status, by_user = excluded.by_user, by_name = excluded.by_name, at = excluded.at, reason = excluded.reason`,
    kind, Number(id), status, user?.id ?? null, user?.full_name ?? user?.username ?? null, nowIso(), reason ?? null);
  }

  // ---------- Tác vụ nền: báo "Có kết quả mới" đúng một lần ----------
  // Chỉ bệnh nhân có liên kết app. Chỉ kết quả hiện trong N ngày gần đây (không báo dồn kết quả cũ khi mới bật). Tiêu đề trung tính.
  function sweep() {
    const pl = ctx.platform?.services?.patients, code = tenantCode();
    if (!pl?.linkedPatientIds || !pl.notifyPatient || !code || S('patientapp.enabled') === '0') return 0;
    const pol = policy(), win = legalNum('notify_window_days', 7), since = ymd(Date.now() - (win + 1) * 864e5), minAt = Date.now() - win * 864e5;
    let sent = 0;
    for (const pid of pl.linkedPatientIds(code)) {
      let bundle;
      try { bundle = itemsFor(pid, { since }); } catch { continue; }
      const fresh = [];
      for (const it of bundle.items) {
        const d = decorate(it, pol);
        if (d.state !== 'visible' || d.pub?.notified_at) continue;
        const shownAt = Math.max(ts(it.approved_at) || 0, d.pub && d.pub.status !== 'auto' ? ts(d.pub.at) || 0 : 0);
        if (shownAt >= minAt) fresh.push(d);
      }
      if (!fresh.length) continue;
      const ref = fresh.length === 1 ? `#result?clinic=${code}&kind=${fresh[0].kind}&id=${fresh[0].id}` : '#results';
      const n = pl.notifyPatient({ tenantCode: code, patientId: pid, kind: 'result', title: `Có kết quả mới tại ${clinicName()}`, body: 'Mở app để xem kết quả.', ref });
      if (!n) continue;
      sent += n;
      for (const d of fresh) db.run(`INSERT INTO pa_publications(kind, ref_id, status, at, notified_at) VALUES (?,?,'auto',?,?)
        ON CONFLICT(kind, ref_id) DO UPDATE SET notified_at = excluded.notified_at`, d.kind, d.id, nowIso(), nowIso());
    }
    return sent;
  }

  return { policy, visits, visit, results, result, file, journey, staffList, findAny, setPub, pubGet, stateOf, decorate, sweep, STATE_LABEL, KINDS, linkedSet };
}

module.exports = { make, KINDS, STATE_LABEL };
