// Đợt 2 của module clinical: giao thuốc tận nơi, sơ đồ răng + hình vẽ (KB-07), báo cáo CĐHA + PACS (KB-22), chứng thư số + ký hàng loạt (KB-27),
// báo cáo chuyên môn (KB-29), ngoại tuyến/đồng bộ (KB-30). Được nạp từ modules/clinical.js. KHÔNG giữ biến cấp module chứa db hay dữ liệu.
const crypto = require('node:crypto');
const C = require('../../core/crypto');
const ext = require('./ext');
const D = require('./wave2_data');
const SIG = require('../imaging/sig');
const { vnStamp } = require('../../core/time');

const BLOCKED_DEFAULT = ['narcotic', 'psychotropic', 'precursor', 'radioactive', 'toxic', 'special_control'];
const PHONE_RE = /^(\+84|0)\d{9,10}$/;
const DICOM_UID = /^[0-9]+(\.[0-9]+){0,30}$/;
const csvCell = (v) => { let s = String(v ?? ''); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return `"${s.replace(/"/g, '""')}"`; };
const DRAFT_FIELDS = ['reason', 'history', 'exam', 'extra_allergy', 'conclusion', 'disposition', 'followup_date', 'dx_primary_icd', 'dx_primary_text', 'dx_secondary'];
// Trường bản ghi sửa đổi (clinical_revisions.fields) mà một trường nháp chạm tới.
const TOUCH = { dx_primary_icd: ['dx_primary_icd', 'dx_primary_text'] };

function toothInfo(t) {
  t = String(t ?? '');
  if (!/^[1-8][1-8]$/.test(t)) return null;
  const qd = Number(t[0]), n = Number(t[1]);
  if (qd <= 4 && n <= 8) return { dentition: 'permanent', quadrant: qd, n, posterior: n >= 4 };
  if (qd >= 5 && n <= 5) return { dentition: 'primary', quadrant: qd - 4, n, posterior: n >= 4 };
  return null;
}
const COND = Object.fromEntries(D.CONDITIONS.map(c => [c.key, c]));

// ---------- SVG ----------
const escX = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// Sơ đồ răng (FDI). current: [{tooth, surface, condition}]. Mỗi mặt là một đa giác có data-t, data-s để giao diện gắn sự kiện bấm.
function dentalSvg(current, dentition = 'permanent') {
  const arches = D.ARCHES[dentition] || D.ARCHES.permanent;
  const mark = new Map(current.map(m => [`${m.tooth}|${m.surface}`, m.condition]));
  const CW = 38, GAP = 14, TOP = 18;
  const seq = (pairs) => pairs.flatMap(([a, b]) => { const out = []; const step = a <= b ? 1 : -1; for (let t = a; t !== b + step; t += step) out.push(t); return out; });
  const rows = [['upper', seq(arches.upper)], ['lower', seq(arches.lower)]];
  const per = rows[0][1].length, W = per * CW + GAP, H = 2 * (CW + 34) + 10;
  let out = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Sơ đồ răng ${dentition === 'permanent' ? 'người lớn' : 'trẻ em'} theo FDI" class="dental-chart" style="width:100%;max-width:${W * 1.6}px;font:10px sans-serif">`;
  rows.forEach(([arch, teeth], ri) => {
    const y0 = 4 + ri * (CW + 34);
    teeth.forEach((t, i) => {
      const half = per / 2, x = i * CW + (i >= half ? GAP : 0) + 3, info = toothInfo(t), y = y0 + 12;
      const whole = mark.get(`${t}|W`), wc = whole && COND[whole];
      const mesialRight = info.quadrant === 1 || info.quadrant === 4;   // vùng 1,4 hiển thị bên trái đường giữa: mặt gần quay sang phải
      const fillOf = (s) => { const c = COND[mark.get(`${t}|${s}`)]; return (c && c.color) || (wc && wc.color) || 'var(--surface,#fff)'; };
      const poly = (s, pts, label) => `<polygon data-t="${t}" data-s="${s}" points="${pts.map(([px, py]) => `${x + px},${y + py}`).join(' ')}" style="fill:${fillOf(s)};stroke:var(--muted,#5f6b73);stroke-width:.8;cursor:pointer"><title>${t} ${label}</title></polygon>`;
      const sz = 28, a = 8, b = sz - 8;
      const top = [[0, 0], [sz, 0], [b, a], [a, a]], bot = [[0, sz], [sz, sz], [b, b], [a, b]], left = [[0, 0], [a, a], [a, b], [0, sz]], right = [[sz, 0], [b, a], [b, b], [sz, sz]];
      const bSide = arch === 'upper' ? top : bot, lSide = arch === 'upper' ? bot : top;
      const mSide = mesialRight ? right : left, dSide = mesialRight ? left : right;
      out += `<text x="${x + sz / 2}" y="${arch === 'upper' ? y0 + 8 : y0 + 12 + sz + 11}" text-anchor="middle" style="fill:var(--text,#1c2429);font-weight:600">${t}</text>`;
      out += poly('B', bSide, 'mặt má/môi') + poly('L', lSide, 'mặt lưỡi/khẩu cái') + poly('M', mSide, 'mặt gần') + poly('D', dSide, 'mặt xa');
      out += poly(info.posterior ? 'O' : 'I', [[a, a], [b, a], [b, b], [a, b]], info.posterior ? 'mặt nhai' : 'rìa cắn');
      if (wc) {
        out += `<rect data-t="${t}" data-s="W" x="${x}" y="${y}" width="${sz}" height="${sz}" style="fill:none;stroke:${wc.color};stroke-width:2;cursor:pointer"><title>${t} ${escX(wc.label)}</title></rect>`;
        if (whole === 'missing' || whole === 'extracted') out += `<path d="M${x} ${y}L${x + sz} ${y + sz}M${x + sz} ${y}L${x} ${y + sz}" style="stroke:${wc.color};stroke-width:2;pointer-events:none"/>`;
        out += `<text x="${x + sz / 2}" y="${arch === 'upper' ? y + sz + 10 : y - 3}" text-anchor="middle" style="fill:${wc.color};font-weight:700">${wc.code}</text>`;
      }
    });
  });
  return out + '</svg>';
}
function drawingSvg(baseKey, strokes, labels) {
  const base = D.BASES.find(b => b.key === baseKey);
  let s = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 140" role="img" aria-label="${escX(base?.label || 'Hình vẽ')}" style="width:100%;max-width:320px;color:var(--muted,#5f6b73)">${base?.svg || ''}`;
  for (const st of strokes || []) s += `<polyline fill="none" stroke="${D.STROKE_COLORS[st.color] || D.STROKE_COLORS.red}" stroke-width="${Number(st.w) || 1.2}" stroke-linecap="round" stroke-linejoin="round" points="${st.pts.map(p => `${p[0]},${p[1]}`).join(' ')}"/>`;
  for (const l of labels || []) s += `<text x="${l.x}" y="${l.y}" font-size="4.5" font-family="sans-serif" style="fill:var(--text,#1c2429)">${escX(l.text)}</text>`;
  return s + '</svg>';
}

module.exports = {
  migrate(db) {
    db.exec(`
    -- Giao thuốc tận nơi (bảng riêng; lõi tự mã hóa cột address, phone). Một đơn thuốc tối đa một yêu cầu giao.
    CREATE TABLE IF NOT EXISTS clinical_rx_delivery(
      prescription_id INTEGER PRIMARY KEY REFERENCES prescriptions(id), recipient_name TEXT NOT NULL, address TEXT NOT NULL, phone TEXT NOT NULL, note TEXT,
      requested_by INTEGER NOT NULL, at TEXT DEFAULT CURRENT_TIMESTAMP);
    -- KB-07: nhật ký tình trạng răng (chỉ thêm, không sửa; đánh dấu sai thì vô hiệu có lý do). Tình trạng hiện tại = bản ghi mới nhất theo (răng, mặt).
    CREATE TABLE IF NOT EXISTS clinical_dental_marks(
      id INTEGER PRIMARY KEY, patient_id INTEGER NOT NULL, encounter_id INTEGER, dentition TEXT NOT NULL, tooth TEXT NOT NULL, surface TEXT NOT NULL DEFAULT 'W',
      condition TEXT NOT NULL, procedure_note TEXT, note TEXT, by_user INTEGER NOT NULL, at TEXT DEFAULT CURRENT_TIMESTAMP, voided_at TEXT, void_reason TEXT, void_by INTEGER);
    CREATE INDEX IF NOT EXISTS ix_clin_dental_pt ON clinical_dental_marks(patient_id, tooth);
    CREATE TABLE IF NOT EXISTS clinical_drawings(
      id INTEGER PRIMARY KEY, encounter_id INTEGER NOT NULL, patient_id INTEGER NOT NULL, base TEXT NOT NULL, title TEXT, strokes TEXT NOT NULL, labels TEXT,
      by_user INTEGER NOT NULL, at TEXT DEFAULT CURRENT_TIMESTAMP, deleted_at TEXT, delete_reason TEXT);
    CREATE INDEX IF NOT EXISTS ix_clin_draw_enc ON clinical_drawings(encounter_id);
    -- KB-22
    CREATE TABLE IF NOT EXISTS clinical_imaging_reports(
      id INTEGER PRIMARY KEY, visit_service_id INTEGER NOT NULL UNIQUE, template_key TEXT, description TEXT, conclusion TEXT,
      status TEXT NOT NULL DEFAULT 'draft',                 -- draft | approved
      reported_by INTEGER NOT NULL, reported_at TEXT DEFAULT CURRENT_TIMESTAMP, approved_by INTEGER, approved_at TEXT, hash TEXT, signature TEXT, cert_serial TEXT);
    CREATE TABLE IF NOT EXISTS clinical_imaging_studies(
      id INTEGER PRIMARY KEY, visit_service_id INTEGER NOT NULL, kind TEXT NOT NULL,       -- pacs | attachment
      study_uid TEXT, accession TEXT, modality TEXT, attachment_id INTEGER, linked_by INTEGER NOT NULL, at TEXT DEFAULT CURRENT_TIMESTAMP);
    CREATE INDEX IF NOT EXISTS ix_clin_img_st ON clinical_imaging_studies(visit_service_id);
    -- KB-27: chứng thư số của người ký (nhập tay/đồng bộ từ CA). Chưa có dòng nào của người ký: dùng chứng thư giả lập (mock).
    CREATE TABLE IF NOT EXISTS clinical_certs(
      id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, serial TEXT NOT NULL, subject TEXT, issuer TEXT, not_before TEXT NOT NULL, not_after TEXT NOT NULL,
      revoked_at TEXT, revoke_reason TEXT, created_by INTEGER, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
    -- KB-30: nhật ký đồng bộ ngoại tuyến (idempotent theo client_id của từng người dùng). payload là dữ liệu bệnh án đang chờ giải quyết xung đột (mã hóa), xóa khi xong.
    CREATE TABLE IF NOT EXISTS clinical_sync_log(
      user_id INTEGER NOT NULL, client_id TEXT NOT NULL, encounter_id INTEGER, type TEXT NOT NULL, status TEXT NOT NULL,   -- applied | conflict | resolved_local | resolved_server
      payload TEXT, base_rev INTEGER, at TEXT DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY(user_id, client_id));
    `);
    // Đợt 5: kết quả CĐHA nội bộ nguy kịch (critical_note: đã báo cho ai, lúc nào); khi duyệt thì báo bác sĩ chỉ định (clinical_alerts '[NGUY KỊCH]').
    for (const [col, ddl] of [['critical', 'INTEGER NOT NULL DEFAULT 0'], ['critical_note', 'TEXT'], ['hash_ver', 'INTEGER']])
      if (!db.hasColumn('clinical_imaging_reports', col)) db.exec(`ALTER TABLE clinical_imaging_reports ADD COLUMN ${col} ${ddl}`);
  },

  // ---------- Giao thuốc tận nơi ----------
  checkDelivery(h, q, b, drugs) {
    const { must, legalGet } = h;
    // Nhóm kiểm soát đặc biệt không được giao tận nơi (rà soát pháp lý 2026-12-20); khóa q.legal.delivery.blocked_control_classes bổ sung thêm nhóm.
    const blocked = [...new Set([...BLOCKED_DEFAULT, ...(legalGet(q, 'delivery.blocked_control_classes', []) || [])])];
    const bad = drugs.filter(d => blocked.includes(d.control_class));
    must(q, !bad.length, `Không giao thuốc tận nơi với đơn có thuốc gây nghiện, hướng thần hoặc tiền chất (${bad.map(d => d.name).join(', ')}); người bệnh phải nhận trực tiếp tại cơ sở theo quy định`);
    const name = String(b.recipient_name ?? '').trim(), address = String(b.address ?? '').trim(), phone = String(b.phone ?? '').replace(/[\s.\-]/g, ''), note = String(b.note ?? '').trim();
    must(q, name.length >= 2 && name.length <= 120, 'Cần ghi tên người nhận (2-120 ký tự)');
    must(q, address.length >= 8 && address.length <= 300, 'Cần ghi địa chỉ giao đầy đủ (8-300 ký tự)');
    must(q, PHONE_RE.test(phone), 'Số điện thoại người nhận không hợp lệ');
    must(q, note.length <= 300, 'Ghi chú giao hàng tối đa 300 ký tự');
    return { recipient_name: name, address, phone, note: note || null };
  },
  saveDelivery(h, q, rxId, d) {
    h.db.run(`INSERT INTO clinical_rx_delivery(prescription_id, recipient_name, address, phone, note, requested_by) VALUES (?,?,?,?,?,?)
      ON CONFLICT(prescription_id) DO UPDATE SET recipient_name = excluded.recipient_name, address = excluded.address, phone = excluded.phone, note = excluded.note, requested_by = excluded.requested_by, at = CURRENT_TIMESTAMP`,
    rxId, d.recipient_name, d.address, d.phone, d.note, q.user.id);
    q.audit('rx_delivery_request', 'prescription', rxId, { recipient: d.recipient_name });
  },
  getDelivery(h, rxId) { return h.db.get('SELECT prescription_id, recipient_name, address, phone, note, requested_by, at FROM clinical_rx_delivery WHERE prescription_id = ?', rxId) ?? null; },

  // Phần hiển thị kèm bệnh án: kết luận CĐHA đã duyệt + ảnh, tình trạng răng hiện tại, hình vẽ.
  encounterExtras(h, q, e) {
    const { db } = h;
    const reporter = canReport(q);
    const imaging = db.all(`SELECT vs.id, s.name AS service_name, vs.status FROM visit_services vs JOIN services s ON s.id = vs.service_id
      WHERE vs.visit_id = ? AND s.category = 'imaging' AND vs.status <> 'cancelled' ORDER BY vs.id`, e.visit_id).map(o => {
      const rep = db.get('SELECT * FROM clinical_imaging_reports WHERE visit_service_id = ?', o.id);
      const shown = rep && (rep.status === 'approved' || reporter) ? repView(db, rep) : null;
      return { visit_service_id: o.id, service_name: o.service_name, report_status: rep ? rep.status : 'pending', report: shown, studies: studiesOf(h, o.id) };
    });
    return { imaging, dental: { current: dentalCurrent(db, e.patient_id) }, drawings: drawingsOf(db, e.id) };
  },

  routes(r, ctx, h) {
    const { db, must, json, norm, esc, isDate, today, MED, PAGE, GENDER_VI, needLicense, needCert, accessReason, visitOf, requireAccess, getEnc, ownerOnly, unlocked, seal, unseal, legalGet, BG_HINT, pad } = h;
    const E = module.exports;
    const nowIso = () => new Date().toISOString();

    // ===== Dịch vụ cho module khác (đăng ký theo từng phòng khám) =====
    const pendingSql = `SELECT d.prescription_id, p.code AS prescription_code, p.patient_id, p.status AS prescription_status, p.issued_at, COALESCE(v.branch_id, 1) AS branch_id,
        d.recipient_name, d.address, d.phone, d.note, d.requested_by, d.at AS requested_at
      FROM clinical_rx_delivery d JOIN prescriptions p ON p.id = d.prescription_id JOIN visits v ON v.id = p.visit_id
      WHERE p.status IN ('issued','partially_dispensed')
        AND EXISTS (SELECT 1 FROM clinical_encounters ce WHERE ce.visit_id = p.visit_id AND ce.status IN ('completed','signed'))
        AND NOT EXISTS (SELECT 1 FROM deliveries x WHERE x.source_type = 'prescription' AND x.source_id = p.id AND x.status <> 'cancelled')`;
    ctx.services.rxDelivery = {
      get: (prescriptionId) => E.getDelivery(h, Number(prescriptionId)),
      // Đơn có yêu cầu giao, chưa bị hủy, chưa có đơn giao tương ứng. opts.branchIds (tùy chọn): chỉ các chi nhánh này.
      listPending: (opts = {}) => {
        const ids = Array.isArray(opts.branchIds) ? opts.branchIds.map(Number).filter(Number.isInteger) : null;
        if (ids && !ids.length) return [];
        return db.all(pendingSql + (ids ? ` AND COALESCE(v.branch_id, 1) IN (${ids.map(() => '?').join(',')})` : '') + ' ORDER BY d.at, d.prescription_id LIMIT 500', ...(ids || []));
      },
    };
    // Cổng bệnh nhân/đối tác chỉ được thấy báo cáo CĐHA đã duyệt.
    ctx.services.clinicalImaging = {
      approvedReports: (patientId) => db.all(`SELECT r.visit_service_id FROM clinical_imaging_reports r JOIN visit_services vs ON vs.id = r.visit_service_id JOIN visits v ON v.id = vs.visit_id
        WHERE v.patient_id = ? AND r.status = 'approved' ORDER BY r.id`, Number(patientId)).map(x => repView(db, db.get('SELECT * FROM clinical_imaging_reports WHERE visit_service_id = ?', x.visit_service_id))),
    };

    // Trạng thái ký của đơn thuốc (chỉ đọc), cho module Giao thuốc (GT-24). Đơn thuốc được ký cùng bệnh án của lượt khám (chữ ký nội bộ, xem signEncounter):
    // đơn "đã ký" khi bệnh án của lượt khám đã ký. Chỉ trả cờ và mốc ký, không trả nội dung bệnh án.
    ctx.services.clinicalSign = {
      isSigned: ({ kind, id } = {}) => {
        if (kind !== 'prescription') return { signed: false, reason: 'unsupported_kind' };
        const rx = db.get('SELECT id, visit_id FROM prescriptions WHERE id = ?', Number(id));
        if (!rx) return { signed: false, reason: 'not_found' };
        const e = db.get("SELECT id, signed_at, signed_by FROM clinical_encounters WHERE visit_id = ? AND status = 'signed' ORDER BY id DESC LIMIT 1", rx.visit_id);
        const sig = e && db.get('SELECT id FROM clinical_signatures WHERE encounter_id = ? LIMIT 1', e.id);
        return sig ? { signed: true, signed_at: e.signed_at, signed_by: e.signed_by, encounter_id: e.id } : { signed: false, reason: 'unsigned' };
      },
    };

    r.get('/api/clinical/rx-delivery/pending', ['pharmacist', 'manager'], (q) => {
      const rows = ctx.services.rxDelivery.listPending({ branchIds: q.scope.branches('pharmacy') });
      q.audit('list', 'rx_delivery', null, { count: rows.length });
      return rows;
    });
    r.get('/api/clinical/prescriptions/:id/delivery', ['doctor', 'nurse', 'pharmacist'], (q) => {
      const rx = db.get('SELECT * FROM prescriptions WHERE id = ?', Number(q.params.id));
      must(q, rx, 'Không thấy đơn thuốc', 404);
      if (!q.user.roles.includes('pharmacist')) requireAccess(q, visitOf(rx.visit_id), false);
      q.audit('view', 'rx_delivery', rx.id);
      return { delivery: E.getDelivery(h, rx.id) };
    });
    // Thêm/sửa/bỏ yêu cầu giao sau khi kê đơn (khi đơn chưa phát thuốc).
    r.post('/api/clinical/prescriptions/:id/delivery', ['doctor'], (q) => {
      const rx = db.get('SELECT * FROM prescriptions WHERE id = ?', Number(q.params.id));
      must(q, rx, 'Không thấy đơn thuốc', 404);
      must(q, rx.doctor_id === q.user.id, 'Chỉ bác sĩ kê đơn được đổi yêu cầu giao thuốc', 403);
      must(q, rx.status === 'issued', 'Chỉ đổi được yêu cầu giao khi đơn chưa phát thuốc', 409);
      if (q.body.requested === false) {
        db.run('DELETE FROM clinical_rx_delivery WHERE prescription_id = ?', rx.id);
        q.audit('rx_delivery_cancel', 'prescription', rx.id, { reason: q.body.reason ?? null });
        return { ok: true, delivery: null };
      }
      const drugs = db.all('SELECT d.* FROM prescription_items i JOIN drugs d ON d.id = i.drug_id WHERE i.prescription_id = ?', rx.id);
      E.saveDelivery(h, q, rx.id, E.checkDelivery(h, q, q.body, drugs));
      return { ok: true, delivery: E.getDelivery(h, rx.id) };
    });

    // ===== KB-07 sơ đồ răng =====
    const anyAccess = (q, pid) => {
      must(q, db.get('SELECT 1 FROM patients WHERE id = ?', pid), 'Không thấy bệnh nhân', 404);
      const vs = db.all('SELECT id, doctor_id, status, branch_id, patient_id FROM visits WHERE patient_id = ?', pid);
      const reasons = vs.map(v => ({ v, why: accessReason(q, v) })).filter(x => x.why);
      if (!reasons.length) q.fail(403, BG_HINT);
      return reasons;
    };
    r.get('/api/clinical/dental/meta', MED, () => ({ surfaces: D.SURFACES, conditions: D.CONDITIONS.map(({ key, label, whole, code }) => ({ key, label, whole, code })),
      dentitions: { permanent: D.ARCHES.permanent, primary: D.ARCHES.primary }, bases: D.BASES.map(b => ({ key: b.key, label: b.label, svg: b.svg })), colors: Object.keys(D.STROKE_COLORS) }));
    r.get('/api/clinical/patients/:pid/dental', MED, (q) => {
      const pid = Number(q.params.pid);
      const access = anyAccess(q, pid);
      const dentition = q.query.dentition === 'primary' ? 'primary' : 'permanent';
      const current = dentalCurrent(db, pid);
      const history = db.all(`SELECT m.id, m.tooth, m.surface, m.condition, m.procedure_note, m.note, m.at, m.voided_at, m.void_reason, u.full_name AS by_name, m.encounter_id
        FROM clinical_dental_marks m LEFT JOIN users u ON u.id = m.by_user WHERE m.patient_id = ? AND (? IS NULL OR m.tooth = ?) ORDER BY m.id DESC LIMIT 500`, pid, q.query.tooth ?? null, q.query.tooth ?? null);
      const linked = access.filter(x => x.why === 'linked');
      q.audit('view', 'patient_record', pid, { via: 'dental', ...(linked.length ? { access: 'linked', source_regions: [...new Set(linked.map(x => h.regionOf(q, x.v.branch_id)))] } : {}) });
      return { dentition, current, history, svg: dentalSvg(current, dentition) };
    });
    r.post('/api/clinical/encounters/:id/dental', ['doctor'], (q) => {
      const e = getEnc(q, q.params.id); ownerOnly(q, e); unlocked(q, e);
      const marks = Array.isArray(q.body.marks) ? q.body.marks : [];
      must(q, marks.length >= 1 && marks.length <= 60, 'Cần 1-60 dấu đánh dấu răng mỗi lần');
      const rows = marks.map((m, i) => {
        const info = toothInfo(m.tooth);
        must(q, info, `Dòng ${i + 1}: mã răng FDI không hợp lệ (${m.tooth})`);
        const surface = String(m.surface ?? 'W').toUpperCase();
        must(q, D.SURFACES[surface], `Dòng ${i + 1}: mặt răng không hợp lệ (${m.surface})`);
        must(q, !(surface === 'O' && !info.posterior) && !(surface === 'I' && info.posterior), `Dòng ${i + 1}: răng ${m.tooth} ${info.posterior ? 'không có rìa cắn (dùng mặt nhai O)' : 'không có mặt nhai (dùng rìa cắn I)'}`);
        const cond = COND[m.condition];
        must(q, cond, `Dòng ${i + 1}: tình trạng không hợp lệ (${m.condition})`);
        must(q, !cond.whole || surface === 'W', `Dòng ${i + 1}: "${cond.label}" áp dụng cho cả răng (mặt W)`);
        return { ...info, tooth: String(m.tooth), surface, condition: cond.key, procedure: m.procedure ? String(m.procedure).slice(0, 200) : null, note: m.note ? String(m.note).slice(0, 300) : null };
      });
      db.tx(() => { for (const m of rows) db.run('INSERT INTO clinical_dental_marks(patient_id, encounter_id, dentition, tooth, surface, condition, procedure_note, note, by_user) VALUES (?,?,?,?,?,?,?,?,?)',
        e.patient_id, e.id, m.dentition, m.tooth, m.surface, m.condition, m.procedure, m.note, q.user.id); });
      q.audit('dental_mark', 'encounter', e.id, { count: rows.length, teeth: [...new Set(rows.map(m => m.tooth))] });
      return { ok: true, saved: rows.length, current: dentalCurrent(db, e.patient_id) };
    });
    r.post('/api/clinical/dental/:id/void', ['doctor'], (q) => {
      const m = db.get('SELECT * FROM clinical_dental_marks WHERE id = ?', Number(q.params.id));
      must(q, m && !m.voided_at, 'Không thấy dấu răng hoặc đã vô hiệu', 404);
      must(q, m.by_user === q.user.id, 'Chỉ người ghi được vô hiệu dấu răng', 403);
      must(q, q.body.reason && String(q.body.reason).trim(), 'Cần nêu lý do vô hiệu');
      db.run('UPDATE clinical_dental_marks SET voided_at = ?, void_reason = ?, void_by = ? WHERE id = ?', nowIso(), String(q.body.reason).trim(), q.user.id, m.id);
      q.audit('dental_void', 'patient_record', m.patient_id, { mark_id: m.id, reason: q.body.reason });
      return { ok: true };
    });

    // ===== KB-07 hình vẽ minh họa =====
    r.get('/api/clinical/encounters/:id/drawings', MED, (q) => {
      const e = getEnc(q, q.params.id); requireAccess(q, visitOf(e.visit_id), false, e);
      q.audit('view', 'patient_record', e.patient_id, { encounter_id: e.id, via: 'drawings' });
      return drawingsOf(db, e.id);
    });
    r.post('/api/clinical/encounters/:id/drawings', ['doctor'], (q) => {
      const e = getEnc(q, q.params.id); ownerOnly(q, e); unlocked(q, e);
      const { base, title } = q.body;
      must(q, D.BASES.some(b => b.key === base), 'Hình nền không hợp lệ');
      const strokes = Array.isArray(q.body.strokes) ? q.body.strokes : [], labels = Array.isArray(q.body.labels) ? q.body.labels : [];
      must(q, strokes.length + labels.length >= 1, 'Hình vẽ trống');
      must(q, strokes.length <= 200 && labels.length <= 30, 'Quá nhiều nét vẽ hoặc chú thích');
      const num = (v, lo, hi) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;
      const cleanStrokes = strokes.map((s, i) => {
        must(q, Array.isArray(s?.pts) && s.pts.length >= 2 && s.pts.length <= 500 && s.pts.every(p => Array.isArray(p) && num(p[0], 0, 100) && num(p[1], 0, 140)), `Nét vẽ #${i + 1} không hợp lệ (tọa độ 0-100 x 0-140)`);
        return { color: D.STROKE_COLORS[s.color] ? s.color : 'red', w: num(s.w, 0.3, 6) ? s.w : 1.2, pts: s.pts.map(p => [Math.round(p[0] * 10) / 10, Math.round(p[1] * 10) / 10]) };
      });
      const cleanLabels = labels.map((l, i) => {
        must(q, num(l?.x, 0, 100) && num(l?.y, 0, 140) && String(l.text ?? '').trim(), `Chú thích #${i + 1} không hợp lệ`);
        return { x: l.x, y: l.y, text: String(l.text).trim().slice(0, 60) };
      });
      const id = db.run('INSERT INTO clinical_drawings(encounter_id, patient_id, base, title, strokes, labels, by_user) VALUES (?,?,?,?,?,?,?)',
        e.id, e.patient_id, base, title ? String(title).slice(0, 100) : null, JSON.stringify(cleanStrokes), JSON.stringify(cleanLabels), q.user.id).id;
      q.audit('drawing_add', 'encounter', e.id, { drawing_id: id, base });
      return { ok: true, id };
    });
    r.post('/api/clinical/drawings/:id/delete', ['doctor'], (q) => {
      const d = db.get('SELECT * FROM clinical_drawings WHERE id = ? AND deleted_at IS NULL', Number(q.params.id));
      must(q, d, 'Không thấy hình vẽ', 404);
      must(q, d.by_user === q.user.id, 'Chỉ người vẽ được xóa', 403);
      must(q, q.body.reason && String(q.body.reason).trim(), 'Cần nêu lý do xóa');
      db.run('UPDATE clinical_drawings SET deleted_at = ?, delete_reason = ? WHERE id = ?', nowIso(), String(q.body.reason).trim(), d.id);   // xóa mềm: giữ trong nhật ký
      q.audit('drawing_delete', 'encounter', d.encounter_id, { drawing_id: d.id, reason: q.body.reason });
      return { ok: true };
    });
    // In sơ đồ răng + hình vẽ của một bệnh án.
    r.get('/api/clinical/encounters/:id/dental/print', ['doctor', 'nurse'], (q) => {
      const e = getEnc(q, q.params.id); requireAccess(q, visitOf(e.visit_id), false, e);
      const p = db.get('SELECT code, full_name, dob, gender FROM patients WHERE id = ?', e.patient_id);
      const cur = dentalCurrent(db, e.patient_id), dr = drawingsOf(db, e.id);
      const hasPrimary = cur.some(m => toothInfo(m.tooth)?.dentition === 'primary');
      const encMarks = db.all('SELECT tooth, surface, condition, procedure_note, note, at FROM clinical_dental_marks WHERE encounter_id = ? AND voided_at IS NULL ORDER BY id', e.id);
      q.audit('print', 'encounter', e.id, { via: 'dental' });
      q.audit('view', 'patient_record', e.patient_id, { encounter_id: e.id, via: 'dental_print' });
      const rows = encMarks.map(m => `<tr><td>${esc(m.tooth)}</td><td>${esc(D.SURFACES[m.surface])}</td><td>${esc(COND[m.condition]?.label)}</td><td>${esc(m.procedure_note)}${m.note ? '<br>' + esc(m.note) : ''}</td></tr>`).join('');
      return q.file(PAGE(`Sơ đồ răng ${p.code}`, `<h1>SƠ ĐỒ RĂNG VÀ HÌNH VẼ MINH HỌA</h1>
<div>Họ tên: <b>${esc(p.full_name)}</b> (${esc(p.code)}) &nbsp; Ngày sinh: ${esc(p.dob)} &nbsp; Giới: ${esc(GENDER_VI[p.gender] || p.gender || '')}</div>
<h2>Tình trạng răng hiện tại (FDI)</h2>${dentalSvg(cur, 'permanent')}${hasPrimary ? dentalSvg(cur, 'primary') : ''}
${rows ? `<h2>Ghi nhận trong lượt khám này</h2><table><tr><th>Răng</th><th>Mặt</th><th>Tình trạng</th><th>Thủ thuật/ghi chú</th></tr>${rows}</table>` : ''}
${dr.map(d => `<h2>${esc(d.title || d.base_label)}</h2><div style="max-width:320px">${d.svg}</div>`).join('')}
<p class="muted">In lúc ${esc(vnStamp(new Date().toISOString()))}</p>`), 'text/html; charset=utf-8');
    });

    // ===== KB-22 báo cáo CĐHA + PACS =====
    const IMG_SQL = `SELECT vs.id, vs.visit_id, vs.status AS vs_status, vs.created_at, s.name AS service_name, s.code AS service_code, v.patient_id, COALESCE(v.branch_id, 1) AS branch_id,
        p.code AS patient_code, p.full_name, p.dob, p.gender, n.dx_hint, n.note AS order_note, oc.code AS accession
      FROM visit_services vs JOIN services s ON s.id = vs.service_id AND s.category = 'imaging' JOIN visits v ON v.id = vs.visit_id JOIN patients p ON p.id = v.patient_id
      LEFT JOIN clinical_order_notes n ON n.visit_service_id = vs.id LEFT JOIN clinical_order_codes oc ON oc.visit_service_id = vs.id`;
    const imgOrder = (q, id) => {
      const o = db.get(IMG_SQL + ' WHERE vs.id = ?', Number(id));
      must(q, o, 'Không thấy chỉ định chẩn đoán hình ảnh', 404);
      return o;
    };
    // Bác sĩ đọc kết quả phải có quyền riêng; chỉ thấy chỉ định thuộc phần 'records' của khu vực mình.
    const reporterOrder = (q, id) => {
      const o = imgOrder(q, id);
      must(q, q.scope.has(o.branch_id, 'records'), 'Chỉ định thuộc khu vực ngoài phạm vi bệnh án của bạn', 403);
      return o;
    };
    r.get('/api/clinical/imaging/templates', ['doctor', 'technician'], () => D.IMAGING_TEMPLATES);
    r.get('/api/clinical/imaging/reports', ['perm:clinical.imaging_report'], (q) => {
      const st = q.query.status;
      must(q, !st || ['pending', 'draft', 'approved'].includes(st), 'Trạng thái không hợp lệ');
      const sc = q.scope.sql('v.branch_id', 'records');
      const s = norm(q.query.q);
      const rows = db.all(IMG_SQL + ` WHERE vs.status <> 'cancelled' AND ${sc.sql} ORDER BY vs.id DESC LIMIT 300`, ...sc.params).map(o => {
        const rep = db.get('SELECT status, approved_by, hash, critical FROM clinical_imaging_reports WHERE visit_service_id = ?', o.id);
        return { approved_by_id: rep?.approved_by ?? null, hash: rep?.hash ? String(rep.hash).slice(0, 12) : null, critical: !!rep?.critical, id: o.id, service_name: o.service_name, patient_code: o.patient_code, full_name: o.full_name, birth_year: o.dob ? String(o.dob).slice(0, 4) : null, gender: o.gender,
          accession: o.accession, created_at: o.created_at, branch_id: o.branch_id, region_id: h.regionOf(q, o.branch_id), report_status: rep?.status ?? 'pending',
          studies: db.get('SELECT COUNT(*) AS n FROM clinical_imaging_studies WHERE visit_service_id = ?', o.id).n };
      }).filter(x => (!st || x.report_status === st) && (!s || norm(x.full_name).includes(s) || norm(x.patient_code).includes(s) || norm(x.service_name).includes(s)));
      q.audit('view', 'imaging_reports', null, { count: rows.length });
      return rows;
    });
    r.get('/api/clinical/imaging/:id/report', MED, (q) => {
      const reporter = canReport(q);
      const o = reporter ? reporterOrder(q, q.params.id) : imgOrder(q, q.params.id);
      let why = null;
      if (!reporter) why = requireAccess(q, visitOf(o.visit_id), false);
      const rep = db.get('SELECT * FROM clinical_imaging_reports WHERE visit_service_id = ?', o.id);
      const visible = rep && (rep.status === 'approved' || reporter);
      q.audit('view', 'patient_record', o.patient_id, { via: 'imaging_report', visit_service_id: o.id, ...(why === 'linked' ? h.srcDetail(q, why, o.branch_id) : {}) });
      return { order: { id: o.id, service_name: o.service_name, patient_code: o.patient_code, full_name: o.full_name, dx_hint: o.dx_hint, order_note: o.order_note, accession: o.accession,
          birth_year: o.dob ? String(o.dob).slice(0, 4) : null, dob: o.dob ?? null, gender: o.gender ?? null },   // nhận diện 2 yếu tố trước khi đọc/ký
        report_status: rep ? rep.status : 'pending', report: visible ? repView(db, rep) : null, studies: studiesOf(h, o.id), can_report: reporter, templates: reporter ? D.IMAGING_TEMPLATES : undefined };
    });
    r.post('/api/clinical/imaging/:id/report', ['perm:clinical.imaging_report'], (q) => {
      const o = reporterOrder(q, q.params.id);
      needLicense(q);
      const cur = db.get('SELECT * FROM clinical_imaging_reports WHERE visit_service_id = ?', o.id);
      must(q, !cur || cur.status === 'draft', 'Báo cáo đã duyệt và ký, không sửa trực tiếp; ghi bổ sung vào bệnh án', 409);
      const tpl = q.body.template_key ? D.IMAGING_TEMPLATES.find(t => t.key === q.body.template_key) : null;
      must(q, !q.body.template_key || tpl, 'Mẫu báo cáo không tồn tại', 404);
      const description = String(q.body.description ?? tpl?.description ?? '').trim(), conclusion = String(q.body.conclusion ?? tpl?.conclusion ?? '').trim();
      must(q, description.length >= 5 && description.length <= 4000, 'Cần nhập mô tả hình ảnh (5-4000 ký tự)');
      must(q, conclusion.length >= 3 && conclusion.length <= 2000, 'Cần nhập kết luận (3-2000 ký tự)');
      // Nguy kịch: bắt buộc ghi đã báo cho ai, lúc nào (critical_note); giữ nguyên giá trị cũ khi không gửi
      const critical = q.body.critical !== undefined ? (q.body.critical === true || q.body.critical === 1 ? 1 : 0) : (cur?.critical ? 1 : 0);
      const criticalNote = critical ? String(q.body.critical_note ?? cur?.critical_note ?? '').trim().slice(0, 500) : null;
      must(q, !critical || criticalNote.length >= 3, 'Kết quả nguy kịch: phải ghi đã báo cho ai, lúc nào (critical_note)');
      if (cur) db.run('UPDATE clinical_imaging_reports SET template_key = ?, description = ?, conclusion = ?, critical = ?, critical_note = ?, reported_by = ?, reported_at = ? WHERE id = ?', q.body.template_key ?? cur.template_key, description, conclusion, critical, criticalNote, q.user.id, nowIso(), cur.id);
      else db.run('INSERT INTO clinical_imaging_reports(visit_service_id, template_key, description, conclusion, critical, critical_note, reported_by, reported_at) VALUES (?,?,?,?,?,?,?,?)', o.id, q.body.template_key ?? null, description, conclusion, critical, criticalNote, q.user.id, nowIso());
      q.audit('imaging_report_save', 'visit_service', o.id, { template: q.body.template_key ?? null });
      return { ok: true, status: 'draft' };
    });
    function approveImaging(q, id) {
      const o = reporterOrder(q, id);
      const rep = db.get('SELECT * FROM clinical_imaging_reports WHERE visit_service_id = ?', o.id);
      must(q, rep, 'Chưa có báo cáo để duyệt', 409);
      must(q, rep.status === 'draft', 'Báo cáo đã được duyệt', 409);
      const lic = needLicense(q);
      const cert = needCert(q);
      // Băm v2 (hash_ver = 2): thêm critical, critical_note, CCHN người duyệt và giờ duyệt. Báo cáo cũ giữ hash_ver NULL (băm v1) nên không bị báo sai.
      const at = nowIso();
      const hash = SIG.hashV2([o.id, o.patient_code, rep.description, rep.conclusion, rep.critical ? 1 : 0, rep.critical ? (rep.critical_note ?? '') : '', q.user.id, lic, at]);
      const signature = SIG.mockSign(hash);
      db.tx(() => {
        db.run("UPDATE clinical_imaging_reports SET status = 'approved', approved_by = ?, approved_at = ?, hash = ?, signature = ?, cert_serial = ?, hash_ver = ? WHERE id = ?", q.user.id, at, hash, signature, cert.serial, SIG.HASH_VER, rep.id);
        const credits = [];
        if (rep.reported_by) credits.push({ user_id: rep.reported_by, credit_role: 'reporter', work_qty: 1 });
        credits.push({ user_id: q.user.id, credit_role: 'approver', work_qty: 1 });
        ctx.services.completions?.completeService(q, {
          visit_service_id: o.id, source_type: 'imaging_report', source_id: rep.id,
          transition: 'imaging_approve', actor_user_id: q.user.id, occurred_at: at, credits,
        });
      });
      q.audit('imaging_report_approve', 'visit_service', o.id, { hash, cert: cert.serial, note: 'chữ ký mô phỏng; cần nhà cung cấp chữ ký số để có giá trị pháp lý', ...(rep.critical ? { critical: 1, level: 'high' } : {}) });
      // Nguy kịch: báo bác sĩ chỉ định (tiền tố '[NGUY KỊCH]': nguồn tin đẩy bs_critical gửi tin khẩn). Chỉ định không ghi bác sĩ (lễ tân / dịch vụ tự thêm):
      // báo bác sĩ của lượt khám. Đã có người chỉ định thì không báo bác sĩ lượt khám. Người duyệt chính là người nhận thì không báo.
      // Không có ai: vẫn tạo dòng cảnh báo (gắn người duyệt, không tiền tố) để chưa xác nhận quá 30 phút thì quản lý thấy (m_ql/alerts, ql_critical_unacked) + audit mức cao.
      if (rep.critical) {
        const orderedBy = db.get('SELECT ordered_by FROM visit_services WHERE id = ?', o.id)?.ordered_by;
        const target = orderedBy ?? db.get('SELECT doctor_id FROM visits WHERE id = ?', o.visit_id)?.doctor_id ?? null;
        const text = `Kết quả chẩn đoán hình ảnh: ${o.patient_code} ${o.full_name} - ${o.service_name}: ${rep.conclusion}`;
        if (target) {
          if (target !== q.user.id) db.run('INSERT INTO clinical_alerts(kind, doctor_id, visit_service_id, patient_id, message) VALUES (?,?,?,?,?)', 'imaging_critical', target, o.id, o.patient_id, '[NGUY KỊCH] ' + text);
        } else {
          db.run('INSERT INTO clinical_alerts(kind, doctor_id, visit_service_id, patient_id, message) VALUES (?,?,?,?,?)', 'imaging_critical', q.user.id, o.id, o.patient_id,
            'Kết quả nguy kịch chưa có người nhận (chỉ định và lượt khám không ghi bác sĩ). ' + text);
          q.audit('imaging_critical_unrouted', 'visit_service', o.id, { level: 'high' });
        }
      }
      return { ok: true, status: 'approved', hash, signature };
    }
    r.post('/api/clinical/imaging/:id/approve', ['perm:clinical.imaging_report'], (q) => approveImaging(q, q.params.id));
    // Liên kết ảnh: study PACS (UID DICOM) hoặc tệp đính kèm bệnh án (.dcm/.jpg/.png) của đúng bệnh nhân.
    r.post('/api/clinical/imaging/:id/studies', ['perm:clinical.imaging_report', 'doctor'], (q) => {
      const o = canReport(q) ? reporterOrder(q, q.params.id) : imgOrder(q, q.params.id);
      if (!canReport(q)) requireAccess(q, visitOf(o.visit_id), true);
      if (q.body.kind === 'attachment') {
        const a = db.get("SELECT id, patient_id, ext FROM clinical_attachments WHERE id = ? AND status = 'ready' AND deleted_at IS NULL", Number(q.body.attachment_id));
        must(q, a && a.patient_id === o.patient_id, 'Tệp đính kèm không tồn tại hoặc không thuộc bệnh nhân này', 404);
        must(q, ['dcm', 'jpg', 'jpeg', 'png', 'webp'].includes(a.ext), 'Chỉ liên kết được ảnh DICOM/JPG/PNG');
        must(q, !db.get('SELECT 1 FROM clinical_imaging_studies WHERE visit_service_id = ? AND attachment_id = ?', o.id, a.id), 'Ảnh đã được liên kết', 409);
        const id = db.run('INSERT INTO clinical_imaging_studies(visit_service_id, kind, attachment_id, accession, modality, linked_by) VALUES (?,?,?,?,?,?)', o.id, 'attachment', a.id, o.accession, q.body.modality ? String(q.body.modality).slice(0, 8) : null, q.user.id).id;
        q.audit('imaging_study_link', 'visit_service', o.id, { kind: 'attachment', attachment_id: a.id });
        return { ok: true, id };
      }
      must(q, q.body.kind === 'pacs', 'kind phải là pacs hoặc attachment');
      const uid = String(q.body.study_uid ?? '').trim();
      must(q, DICOM_UID.test(uid) && uid.length <= 64, 'Study Instance UID không hợp lệ (chỉ số và dấu chấm, tối đa 64 ký tự)');
      const id = db.run('INSERT INTO clinical_imaging_studies(visit_service_id, kind, study_uid, accession, modality, linked_by) VALUES (?,?,?,?,?,?)', o.id, 'pacs', uid, o.accession, q.body.modality ? String(q.body.modality).slice(0, 8) : null, q.user.id).id;
      q.audit('imaging_study_link', 'visit_service', o.id, { kind: 'pacs', study_uid: uid });
      return { ok: true, id };
    });
    // Cấu hình PACS: khuôn URL có {study_uid}; cần đăng ký/cấu hình với nhà cung cấp PACS. Chưa cấu hình thì chỉ xem ảnh đính kèm bằng trình xem tích hợp.
    r.get('/api/clinical/imaging/config', ['admin', 'manager'], () => ({ pacs_url_template: db.get("SELECT value FROM settings WHERE key = 'clinical.pacs_url_template'")?.value ?? '' }));
    r.post('/api/clinical/imaging/config', ['admin'], (q) => {
      const t = String(q.body.pacs_url_template ?? '').trim();
      must(q, t === '' || (/^https?:\/\/[^\s]+$/.test(t) && t.includes('{study_uid}')), 'Khuôn URL phải bắt đầu http(s):// và chứa {study_uid}');
      db.run("INSERT INTO settings(key, value) VALUES ('clinical.pacs_url_template', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", t);
      q.audit('imaging_config', 'settings', 'clinical.pacs_url_template', { set: !!t });
      return { ok: true };
    });

    // ===== KB-27 chứng thư số và ký hàng loạt =====
    r.get('/api/clinical/certs', ['doctor', 'admin'], (q) => {
      const own = !q.user.roles.includes('admin');
      const rows = db.all(`SELECT c.*, u.full_name AS user_name FROM clinical_certs c JOIN users u ON u.id = c.user_id WHERE (? = 0 OR c.user_id = ?) ORDER BY c.id DESC LIMIT 200`, own ? 1 : 0, q.user.id);
      const now = nowIso();
      return rows.map(c => ({ ...c, state: c.revoked_at ? 'revoked' : c.not_after < now ? 'expired' : c.not_before > now ? 'not_yet' : 'valid' }));
    });
    r.post('/api/clinical/certs', ['admin'], (q) => {
      const u = db.get('SELECT * FROM users WHERE id = ?', Number(q.body.user_id));
      must(q, u, 'Không thấy người dùng', 404);
      ctx.accounts?.assertManage?.(q, u);
      const serial = String(q.body.serial ?? '').trim();
      must(q, /^[A-Za-z0-9:\-]{4,64}$/.test(serial), 'Số serial chứng thư không hợp lệ');
      must(q, q.body.not_before && q.body.not_after && !isNaN(Date.parse(q.body.not_before)) && !isNaN(Date.parse(q.body.not_after)) && Date.parse(q.body.not_after) > Date.parse(q.body.not_before), 'Thời hạn chứng thư không hợp lệ');
      const id = db.run('INSERT INTO clinical_certs(user_id, serial, subject, issuer, not_before, not_after, created_by) VALUES (?,?,?,?,?,?,?)', u.id, serial,
        q.body.subject ? String(q.body.subject).slice(0, 200) : null, q.body.issuer ? String(q.body.issuer).slice(0, 200) : null, new Date(q.body.not_before).toISOString(), new Date(q.body.not_after).toISOString(), q.user.id).id;
      q.audit('cert_add', 'clinical_cert', id, { user_id: u.id, serial });
      return { ok: true, id };
    });
    r.post('/api/clinical/certs/:id/revoke', ['admin'], (q) => {
      const c = db.get('SELECT * FROM clinical_certs WHERE id = ?', Number(q.params.id));
      must(q, c && !c.revoked_at, 'Không thấy chứng thư hoặc đã thu hồi', 404);
      ctx.accounts?.assertManage?.(q, db.get('SELECT * FROM users WHERE id = ?', c.user_id));
      must(q, q.body.reason && String(q.body.reason).trim(), 'Cần nêu lý do thu hồi');
      db.run('UPDATE clinical_certs SET revoked_at = ?, revoke_reason = ? WHERE id = ?', nowIso(), String(q.body.reason).trim(), c.id);
      q.audit('cert_revoke', 'clinical_cert', c.id, { reason: q.body.reason });
      return { ok: true };
    });
    // Ký hàng loạt cuối buổi: một lần xác nhận (mã PIN của token/HSM do nhà cung cấp CA kiểm tra, ở chế độ mock chỉ đòi có mã) cho cả lô.
    // Từng tài liệu độc lập: tài liệu lỗi không làm mất tài liệu hoặc chặn các tài liệu còn lại.
    r.post('/api/clinical/sign-batch', ['doctor'], (q) => {
      const enc = Array.isArray(q.body.encounters) ? q.body.encounters : [], docs = Array.isArray(q.body.documents) ? q.body.documents : [], img = Array.isArray(q.body.imaging) ? q.body.imaging : [];
      must(q, enc.length + docs.length + img.length >= 1, 'Chưa chọn tài liệu để ký');
      must(q, enc.length + docs.length + img.length <= 100, 'Mỗi lô tối đa 100 tài liệu');
      if (db.get("SELECT value FROM settings WHERE key = 'clinical.sign_require_pin'")?.value === '1')
        must(q, /^[\x20-\x7e]{4,32}$/.test(String(q.body.pin ?? '')), 'Cần nhập mã PIN chữ ký số một lần cho cả lô');
      needLicense(q); needCert(q);   // chặn cả lô ngay khi chứng thư hết hạn/bị thu hồi
      const out = [];
      const one = (kind, id, fn) => {
        try { const res = fn(); out.push({ kind, id, ok: true, ...(typeof res === 'string' ? { hash: res } : res && res.hash ? { hash: res.hash } : {}) }); }
        catch (err) { out.push({ kind, id, ok: false, status: err.status ?? 500, error: err.status ? err.message : 'Lỗi hệ thống khi ký' }); }
      };
      for (const id of enc) one('encounter', id, () => h.signEncounter(q, getEnc(q, id)));
      for (const id of docs) one('document', id, () => ext.signDoc(h, q, db.get('SELECT * FROM clinical_documents WHERE id = ?', Number(id))));
      for (const id of img) one('imaging', id, () => approveImaging(q, id));
      q.audit('sign_batch', 'encounter', null, { total: out.length, ok: out.filter(x => x.ok).length, failed: out.filter(x => !x.ok).length });
      return { ok: true, total: out.length, signed: out.filter(x => x.ok).length, failed: out.filter(x => !x.ok).length, pin_prompts: 1, results: out };
    });
    // Danh sách việc chờ ký của người dùng (để chọn ký hàng loạt).
    r.get('/api/clinical/sign-queue', ['doctor'], (q) => {
      const encounters = db.all(`SELECT e.id, v.code AS visit_code, p.code AS patient_code, p.full_name, e.dx_primary_icd, e.completed_at FROM clinical_encounters e JOIN visits v ON v.id = e.visit_id JOIN patients p ON p.id = e.patient_id
        WHERE e.doctor_id = ? AND e.status = 'completed' ORDER BY e.completed_at DESC LIMIT 200`, q.user.id);
      const documents = db.all(`SELECT d.id, d.code, d.doc_type, d.issued_at, p.code AS patient_code, p.full_name FROM clinical_documents d JOIN patients p ON p.id = d.patient_id
        WHERE d.issued_by = ? AND d.status = 'issued' AND NOT EXISTS (SELECT 1 FROM clinical_doc_signatures s WHERE s.document_id = d.id) ORDER BY d.id DESC LIMIT 200`, q.user.id);
      const imaging = db.all(`SELECT r.visit_service_id AS id, s.name AS service_name, p.code AS patient_code, p.full_name FROM clinical_imaging_reports r JOIN visit_services vs ON vs.id = r.visit_service_id
        JOIN services s ON s.id = vs.service_id JOIN visits v ON v.id = vs.visit_id JOIN patients p ON p.id = v.patient_id WHERE r.reported_by = ? AND r.status = 'draft' ORDER BY r.id DESC LIMIT 200`, q.user.id);
      return { encounters, documents, imaging };
    });

    // ===== KB-29 báo cáo chuyên môn =====
    const ICD_CHAPTERS = [['A00', 'B99', 'I. Bệnh nhiễm trùng và ký sinh trùng'], ['C00', 'D48', 'II. U tân sinh'], ['D50', 'D89', 'III. Bệnh máu và cơ quan tạo máu'], ['E00', 'E90', 'IV. Bệnh nội tiết, dinh dưỡng, chuyển hóa'],
      ['F00', 'F99', 'V. Rối loạn tâm thần và hành vi'], ['G00', 'G99', 'VI. Bệnh hệ thần kinh'], ['H00', 'H59', 'VII. Bệnh mắt'], ['H60', 'H95', 'VIII. Bệnh tai'], ['I00', 'I99', 'IX. Bệnh hệ tuần hoàn'],
      ['J00', 'J99', 'X. Bệnh hệ hô hấp'], ['K00', 'K93', 'XI. Bệnh hệ tiêu hóa'], ['L00', 'L99', 'XII. Bệnh da và mô dưới da'], ['M00', 'M99', 'XIII. Bệnh cơ, xương, khớp'], ['N00', 'N99', 'XIV. Bệnh hệ sinh dục - tiết niệu'],
      ['O00', 'O99', 'XV. Thai nghén, sinh đẻ'], ['P00', 'P96', 'XVI. Bệnh lý chu sinh'], ['Q00', 'Q99', 'XVII. Dị tật bẩm sinh'], ['R00', 'R99', 'XVIII. Triệu chứng, dấu hiệu bất thường'], ['S00', 'T98', 'XIX. Chấn thương, ngộ độc'],
      ['V01', 'Y98', 'XX. Nguyên nhân bên ngoài'], ['Z00', 'Z99', 'XXI. Yếu tố ảnh hưởng sức khỏe']];
    const chapterOf = (icd) => { const c = String(icd || '').slice(0, 3).toUpperCase(); return ICD_CHAPTERS.find(x => c >= x[0] && c <= x[1])?.[2] ?? 'Chưa phân loại'; };
    const round1 = (n) => Math.round(n * 10) / 10;
    function buildReport(q) {
      const from = q.query.from || today().slice(0, 8) + '01', to = q.query.to || today();
      must(q, isDate(from) && isDate(to) && from <= to, 'Khoảng ngày không hợp lệ (YYYY-MM-DD, từ ≤ đến)');
      const manager = q.user.roles.includes('manager');
      const doctorId = manager ? (q.query.doctor_id ? Number(q.query.doctor_id) : null) : q.user.id;   // bác sĩ chỉ xem số liệu của mình
      must(q, doctorId === null || Number.isInteger(doctorId), 'Mã bác sĩ không hợp lệ');
      const rs = h.reportScope(q, 'v.branch_id');
      const dateE = "substr(COALESCE(e.completed_at, v.registered_at), 1, 10)";
      const baseE = `FROM clinical_encounters e JOIN visits v ON v.id = e.visit_id WHERE e.status IN ('completed','signed') AND ${dateE} >= ? AND ${dateE} <= ? AND ${rs.sql} AND (? IS NULL OR e.doctor_id = ?)`;
      const pE = [from, to, ...rs.params, doctorId, doctorId];
      const baseP = `FROM prescriptions p JOIN visits v ON v.id = p.visit_id WHERE p.status <> 'cancelled' AND substr(p.issued_at, 1, 10) >= ? AND substr(p.issued_at, 1, 10) <= ? AND ${rs.sql} AND (? IS NULL OR p.doctor_id = ?)`;
      const pP = [from, to, ...rs.params, doctorId, doctorId];
      const tot = db.get(`SELECT COUNT(*) AS encounters, COUNT(DISTINCT e.patient_id) AS patients,
          AVG(CASE WHEN v.started_at IS NOT NULL AND v.finished_at IS NOT NULL AND julianday(v.finished_at) >= julianday(v.started_at) THEN (julianday(v.finished_at) - julianday(v.started_at)) * 1440 END) AS avg_min,
          SUM(CASE WHEN v.started_at IS NOT NULL AND v.finished_at IS NOT NULL AND julianday(v.finished_at) >= julianday(v.started_at) THEN 1 ELSE 0 END) AS timed ${baseE}`, ...pE);
      const byDoctor = db.all(`SELECT e.doctor_id, COALESCE(u.full_name, '(chưa gán)') AS name, COUNT(*) AS n ${baseE.replace('JOIN visits v', 'LEFT JOIN users u ON u.id = e.doctor_id JOIN visits v')} GROUP BY e.doctor_id ORDER BY n DESC LIMIT 100`, ...pE);
      const bySpec = db.all(`SELECT COALESCE(json_extract(e.form_template, '$.specialty'), '(chưa phân loại)') AS specialty, COUNT(*) AS n ${baseE} GROUP BY 1 ORDER BY n DESC LIMIT 50`, ...pE);
      const icdRows = db.all(`SELECT COALESCE(NULLIF(e.dx_primary_icd, ''), '(chưa có)') AS icd, COUNT(*) AS n ${baseE} GROUP BY 1 ORDER BY n DESC`, ...pE);
      const names = Object.fromEntries(db.all('SELECT code, name FROM clinical_icd10').map(x => [x.code, x.name]));
      const chapters = {};
      for (const x of icdRows) chapters[chapterOf(x.icd)] = (chapters[chapterOf(x.icd)] || 0) + x.n;
      const topDrugs = db.all(`SELECT d.id, d.name, d.active_ingredient, COUNT(DISTINCT p.id) AS rx, SUM(i.quantity) AS qty FROM prescription_items i JOIN drugs d ON d.id = i.drug_id
        JOIN prescriptions p ON p.id = i.prescription_id JOIN visits v ON v.id = p.visit_id
        WHERE p.status <> 'cancelled' AND substr(p.issued_at, 1, 10) >= ? AND substr(p.issued_at, 1, 10) <= ? AND ${rs.sql} AND (? IS NULL OR p.doctor_id = ?) GROUP BY d.id ORDER BY rx DESC, qty DESC LIMIT 10`, ...pP);
      const rxTotal = db.get(`SELECT COUNT(*) AS n ${baseP}`, ...pP).n;
      const rxAbx = db.get(`SELECT COUNT(*) AS n ${baseP} AND EXISTS (SELECT 1 FROM prescription_items i JOIN drugs d ON d.id = i.drug_id WHERE i.prescription_id = p.id AND d.control_class = 'antibiotic')`, ...pP).n;
      const ov = db.get(`SELECT COUNT(*) AS n, COUNT(DISTINCT o.prescription_id) AS rx FROM clinical_alert_overrides o JOIN prescriptions p ON p.id = o.prescription_id JOIN visits v ON v.id = p.visit_id
        WHERE p.status <> 'cancelled' AND substr(p.issued_at, 1, 10) >= ? AND substr(p.issued_at, 1, 10) <= ? AND ${rs.sql} AND (? IS NULL OR p.doctor_id = ?)`, ...pP);
      const chronic = db.all(`SELECT c.* FROM clinical_chronic c WHERE c.status = 'active' AND EXISTS (SELECT 1 FROM clinical_encounters e JOIN visits v ON v.id = e.visit_id WHERE e.patient_id = c.patient_id AND ${rs.sql} AND (? IS NULL OR e.doctor_id = ?)) LIMIT 2000`, ...rs.params, doctorId, doctorId);
      const offGoal = chronic.filter(c => ext.chronicSeries(h, c).some(s => s.not_at_goal)).length;
      const pct = (a, b) => b ? round1(a / b * 100) : null;
      return {
        range: { from, to }, filters: { branch_id: q.query.branch_id ? Number(q.query.branch_id) : null, doctor_id: doctorId }, scope_branches: q.scope.branches('reports'),
        totals: { encounters: tot.encounters, patients: tot.patients, prescriptions: rxTotal, avg_exam_minutes: tot.avg_min == null ? null : round1(tot.avg_min), timed_encounters: tot.timed ?? 0 },
        by_doctor: byDoctor, by_specialty: bySpec,
        top_icd: icdRows.slice(0, 10).map(x => ({ ...x, name: names[x.icd] ?? null, pct: pct(x.n, tot.encounters) })),
        icd_chapters: Object.entries(chapters).map(([chapter, n]) => ({ chapter, n })).sort((a, b) => b.n - a.n),
        top_drugs: topDrugs, antibiotic: { prescriptions: rxTotal, with_antibiotic: rxAbx, rate: pct(rxAbx, rxTotal) },
        ignored_alerts: { overrides: ov.n, prescriptions_with_override: ov.rx, rate: pct(ov.rx, rxTotal) },
        chronic: { active: chronic.length, off_goal: offGoal, at_goal_rate: chronic.length ? pct(chronic.length - offGoal, chronic.length) : null },
        note: 'Phân nhóm theo chương ICD-10 chỉ để tham khảo; biểu mẫu thống kê của Bộ Y tế cần đối chiếu với mẫu hiện hành trước khi nộp.',
      };
    }
    const MAX_DETAIL = 50000;
    function detailRows(q) {
      const from = q.query.from || today().slice(0, 8) + '01', to = q.query.to || today();
      const manager = q.user.roles.includes('manager');
      const doctorId = manager ? (q.query.doctor_id ? Number(q.query.doctor_id) : null) : q.user.id;
      const rs = h.reportScope(q, 'v.branch_id');
      return db.all(`SELECT substr(COALESCE(e.completed_at, v.registered_at), 1, 10) AS day, v.code AS visit_code, p.code AS patient_code, COALESCE(v.branch_id, 1) AS branch_id, COALESCE(u.full_name, '') AS doctor,
          COALESCE(e.dx_primary_icd, '') AS icd, (SELECT COUNT(*) FROM prescriptions x WHERE x.visit_id = v.id AND x.status <> 'cancelled') AS rx
        FROM clinical_encounters e JOIN visits v ON v.id = e.visit_id JOIN patients p ON p.id = e.patient_id LEFT JOIN users u ON u.id = e.doctor_id
        WHERE e.status IN ('completed','signed') AND substr(COALESCE(e.completed_at, v.registered_at), 1, 10) >= ? AND substr(COALESCE(e.completed_at, v.registered_at), 1, 10) <= ? AND ${rs.sql} AND (? IS NULL OR e.doctor_id = ?)
        ORDER BY day, e.id LIMIT ${MAX_DETAIL}`, from, to, ...rs.params, doctorId, doctorId);
    }
    r.get('/api/clinical/reports/summary', ['doctor', 'manager'], (q) => {
      must(q, !q.query.format || ['json', 'csv', 'html'].includes(q.query.format), 'Định dạng không hợp lệ (json, csv, html)');
      if (q.query.format === 'csv' && q.query.detail === '1') {
        const rows = detailRows(q);
        q.audit('export', 'clinical_report', null, { kind: 'detail', rows: rows.length, from: q.query.from ?? null, to: q.query.to ?? null });
        const head = ['Ngày', 'Mã lượt khám', 'Mã bệnh nhân', 'Chi nhánh', 'Bác sĩ', 'ICD-10 chính', 'Số đơn thuốc'];
        return q.file('\uFEFF' + [head, ...rows.map(x => [x.day, x.visit_code, x.patient_code, x.branch_id, x.doctor, x.icd, x.rx])].map(l => l.map(csvCell).join(',')).join('\r\n'), 'text/csv; charset=utf-8', 'bao-cao-chi-tiet-kham.csv');
      }
      const rep = buildReport(q);
      q.audit(q.query.format && q.query.format !== 'json' ? 'export' : 'report', 'clinical_report', null, { kind: 'summary', from: rep.range.from, to: rep.range.to, format: q.query.format ?? 'json' });
      if (q.query.format === 'csv') {
        const L = [['Mục', 'Chỉ tiêu', 'Giá trị', 'Giá trị 2'], ['Khoảng ngày', rep.range.from, rep.range.to, ''],
          ['Tổng', 'Lượt khám hoàn tất', rep.totals.encounters, ''], ['Tổng', 'Bệnh nhân', rep.totals.patients, ''], ['Tổng', 'Đơn thuốc', rep.totals.prescriptions, ''], ['Tổng', 'Thời gian khám trung bình (phút)', rep.totals.avg_exam_minutes ?? '', ''],
          ...rep.by_doctor.map(x => ['Theo bác sĩ', x.name, x.n, '']), ...rep.by_specialty.map(x => ['Theo chuyên khoa', x.specialty, x.n, '']),
          ...rep.top_icd.map(x => ['Top bệnh ICD-10', `${x.icd} ${x.name ?? ''}`.trim(), x.n, x.pct ?? '']), ...rep.icd_chapters.map(x => ['Chương ICD-10', x.chapter, x.n, '']),
          ...rep.top_drugs.map(x => ['Thuốc kê nhiều', `${x.name} (${x.active_ingredient})`, x.rx, x.qty]),
          ['Kháng sinh', 'Đơn có kháng sinh / tổng đơn', rep.antibiotic.with_antibiotic, rep.antibiotic.prescriptions], ['Kháng sinh', 'Tỷ lệ (%)', rep.antibiotic.rate ?? '', ''],
          ['Cảnh báo', 'Đơn có cảnh báo bị bỏ qua / tổng đơn', rep.ignored_alerts.prescriptions_with_override, rep.totals.prescriptions], ['Cảnh báo', 'Tỷ lệ (%)', rep.ignored_alerts.rate ?? '', ''],
          ['Bệnh mạn tính', 'Đang theo dõi / đạt mục tiêu (%)', rep.chronic.active, rep.chronic.at_goal_rate ?? '']];
        return q.file('\uFEFF' + L.map(l => l.map(csvCell).join(',')).join('\r\n'), 'text/csv; charset=utf-8', 'bao-cao-chuyen-mon.csv');
      }
      if (q.query.format === 'html') {
        const T = (head, rows) => `<table><tr>${head.map(x => `<th>${esc(x)}</th>`).join('')}</tr>${rows.map(r2 => `<tr>${r2.map(x => `<td>${esc(x)}</td>`).join('')}</tr>`).join('')}</table>`;
        return q.file(PAGE('Báo cáo chuyên môn khám và điều trị', `<h1>BÁO CÁO CHUYÊN MÔN KHÁM VÀ ĐIỀU TRỊ</h1><div>Từ ${esc(rep.range.from)} đến ${esc(rep.range.to)}</div>
<h2>Tổng quan</h2>${T(['Chỉ tiêu', 'Giá trị'], [['Lượt khám hoàn tất', rep.totals.encounters], ['Bệnh nhân', rep.totals.patients], ['Đơn thuốc', rep.totals.prescriptions], ['Thời gian khám trung bình (phút)', rep.totals.avg_exam_minutes ?? '—'],
          ['Tỷ lệ đơn có kháng sinh (%)', rep.antibiotic.rate ?? '—'], ['Tỷ lệ đơn có cảnh báo bị bỏ qua (%)', rep.ignored_alerts.rate ?? '—'], ['Bệnh mạn tính đạt mục tiêu (%)', rep.chronic.at_goal_rate ?? '—']])}
<h2>Theo bác sĩ</h2>${T(['Bác sĩ', 'Lượt khám'], rep.by_doctor.map(x => [x.name, x.n]))}<h2>Theo chuyên khoa</h2>${T(['Chuyên khoa', 'Lượt khám'], rep.by_specialty.map(x => [x.specialty, x.n]))}
<h2>Top bệnh ICD-10</h2>${T(['Mã', 'Tên', 'Lượt', '%'], rep.top_icd.map(x => [x.icd, x.name ?? '', x.n, x.pct ?? '']))}<h2>Thuốc kê nhiều nhất</h2>${T(['Thuốc', 'Hoạt chất', 'Số đơn', 'Số lượng'], rep.top_drugs.map(x => [x.name, x.active_ingredient, x.rx, x.qty]))}
<p class="muted">${esc(rep.note)}</p>`), 'text/html; charset=utf-8');
      }
      return rep;
    });

    // ===== KB-30 ngoại tuyến và đồng bộ =====
    const revOf = (encId) => db.get('SELECT COALESCE(MAX(id), 0) AS m FROM clinical_revisions WHERE encounter_id = ?', encId).m;
    // Gói tải về trước khi mất mạng: các bệnh án đang mở của ca chờ/khám ở chi nhánh người dùng mà họ được ghi.
    r.get('/api/clinical/offline/pack', MED, (q) => {
      const vs = db.all(`SELECT v.id, v.doctor_id, v.status, v.branch_id, v.patient_id, v.code FROM visits v WHERE v.status IN ('waiting','examining') AND COALESCE(v.branch_id, 1) = ? LIMIT 200`, h.userBranch(q));
      const items = [];
      for (const v of vs) {
        const e = db.get('SELECT * FROM clinical_encounters WHERE visit_id = ?', v.id);
        if (!e || ['completed', 'signed'].includes(e.status)) continue;
        const why = accessReason(q, v, e);
        if (why !== 'treating' && why !== 'queue') continue;
        const p = db.get('SELECT code, full_name, dob, gender, allergy FROM patients WHERE id = ?', v.patient_id);
        items.push({ encounter_id: e.id, visit_code: v.code, patient: p, can_edit_draft: e.doctor_id === q.user.id && q.user.roles.includes('doctor'), base_rev: revOf(e.id), updated_at: e.updated_at,
          vitals: json(e.vitals, {}), draft: Object.fromEntries(['reason', 'history', 'exam', 'conclusion'].map(k => [k, e[k] ?? ''])) });
      }
      q.audit('offline_pack', 'patient_record', null, { count: items.length });
      return { generated_at: nowIso(), items };
    });
    function serverValues(e, touched) { return Object.fromEntries(touched.map(k => [k, k === 'vitals' ? json(e.vitals, {}) : e[k] ?? null])); }
    function applyOp(q, op, force) {
      const e = getEnc(q, op.encounter_id);
      let touched;
      if (op.type === 'vitals') { requireAccess(q, visitOf(e.visit_id), true, e); unlocked(q, e); touched = ['vitals']; }
      else {
        must(q, q.user.roles.includes('doctor'), 'Chỉ bác sĩ đồng bộ phần bệnh án nháp', 403);
        ownerOnly(q, e); unlocked(q, e);
        const keys = Object.keys(op.data).filter(k => DRAFT_FIELDS.includes(k));
        must(q, keys.length >= 1, 'Không có trường bệnh án hợp lệ để đồng bộ');
        touched = [...new Set(keys.flatMap(k => TOUCH[k] || [k]))];
      }
      const base = Number(op.base_rev);
      if (!force) {
        const conflicting = db.all('SELECT id, fields, user_id, at FROM clinical_revisions WHERE encounter_id = ? AND id > ?', e.id, Number.isFinite(base) ? base : 0)
          .filter(rv => String(rv.fields).split(',').some(f => touched.includes(f)));
        if (conflicting.length) return { status: 'conflict', fields: touched, server: serverValues(e, touched), server_updated_at: e.updated_at, changed_by: [...new Set(conflicting.map(x => x.user_id))].length };
      }
      const res = op.type === 'vitals' ? h.applyVitals(q, e, op.data) : h.applyDraft(q, e, op.data);
      if (res.needs_confirmation) return { status: 'needs_review', issues: res.issues };
      return { status: 'applied', rev: revOf(e.id) };
    }
    function validOp(q, op) {
      must(q, op && typeof op.client_id === 'string' && /^[\w\-.:]{6,80}$/.test(op.client_id), 'client_id không hợp lệ');
      must(q, ['vitals', 'draft'].includes(op.type), 'Loại thao tác không hợp lệ');
      must(q, Number.isInteger(Number(op.encounter_id)) && op.data && typeof op.data === 'object' && !Array.isArray(op.data), 'Thiếu encounter_id hoặc data');
      op.encounter_id = Number(op.encounter_id);
    }
    r.post('/api/clinical/sync', MED, (q) => {
      const ops = Array.isArray(q.body.ops) ? q.body.ops : [];
      must(q, ops.length >= 1 && ops.length <= 200, 'Mỗi lần đồng bộ 1-200 thao tác');
      const results = [];
      for (const op of ops) {
        try {
          validOp(q, op);
          const prev = db.get('SELECT * FROM clinical_sync_log WHERE user_id = ? AND client_id = ?', q.user.id, op.client_id);
          if (prev) { results.push({ client_id: op.client_id, status: prev.status === 'conflict' ? 'conflict' : prev.status.startsWith('resolved') ? prev.status : 'applied', duplicate: true }); continue; }
          const res = db.tx(() => {
            const x = applyOp(q, op, false);
            if (x.status === 'applied' || x.status === 'conflict')
              db.run('INSERT INTO clinical_sync_log(user_id, client_id, encounter_id, type, status, payload, base_rev) VALUES (?,?,?,?,?,?,?)', q.user.id, op.client_id, op.encounter_id, op.type, x.status,
                x.status === 'conflict' ? seal(op.data) : null, Number(op.base_rev) || 0);
            return x;
          });
          q.audit('sync_' + res.status, 'encounter', op.encounter_id, { client_id: op.client_id, type: op.type, client_at: op.client_at ?? null });
          results.push({ client_id: op.client_id, encounter_id: op.encounter_id, ...res });
        } catch (err) {
          results.push({ client_id: op?.client_id ?? null, status: 'error', http: err.status ?? 500, error: err.status ? err.message : 'Lỗi hệ thống khi đồng bộ' });
        }
      }
      return { ok: true, applied: results.filter(x => x.status === 'applied').length, conflicts: results.filter(x => x.status === 'conflict').length, results };
    });
    // Người dùng chọn bản giữ cho một xung đột: 'local' ghi đè bằng dữ liệu ngoại tuyến (có lịch sử sửa), 'server' bỏ dữ liệu ngoại tuyến.
    r.post('/api/clinical/sync/resolve', MED, (q) => {
      must(q, ['local', 'server'].includes(q.body.keep), 'keep phải là local hoặc server');
      const row = db.get("SELECT * FROM clinical_sync_log WHERE user_id = ? AND client_id = ? AND status = 'conflict'", q.user.id, String(q.body.client_id ?? ''));
      must(q, row, 'Không thấy xung đột cần giải quyết', 404);
      if (q.body.keep === 'server') {
        db.run("UPDATE clinical_sync_log SET status = 'resolved_server', payload = NULL WHERE user_id = ? AND client_id = ?", q.user.id, row.client_id);
        q.audit('sync_resolve', 'encounter', row.encounter_id, { client_id: row.client_id, keep: 'server' });
        return { ok: true, status: 'resolved_server' };
      }
      const data = JSON.parse(unseal(row.payload));
      const res = db.tx(() => {
        const x = applyOp(q, { client_id: row.client_id, type: row.type, encounter_id: row.encounter_id, data, base_rev: row.base_rev }, true);
        if (x.status === 'applied') db.run("UPDATE clinical_sync_log SET status = 'resolved_local', payload = NULL WHERE user_id = ? AND client_id = ?", q.user.id, row.client_id);
        return x;
      });
      q.audit('sync_resolve', 'encounter', row.encounter_id, { client_id: row.client_id, keep: 'local', result: res.status });
      return { ok: res.status === 'applied', ...res, status: res.status === 'applied' ? 'resolved_local' : res.status };
    });
  },
};

// ---------- helpers dùng chung ----------
function canReport(q) { return q.user.roles.includes('doctor') && q.user.can('clinical.imaging_report'); }
function dentalCurrent(db, pid) {
  const m = new Map();
  for (const x of db.all('SELECT tooth, surface, condition, at FROM clinical_dental_marks WHERE patient_id = ? AND voided_at IS NULL ORDER BY id', pid)) m.set(`${x.tooth}|${x.surface}`, x);
  return [...m.values()].filter(x => x.condition !== 'healthy').sort((a, b) => a.tooth.localeCompare(b.tooth) || a.surface.localeCompare(b.surface));
}
function drawingsOf(db, encId) {
  return db.all('SELECT d.*, u.full_name AS by_name FROM clinical_drawings d LEFT JOIN users u ON u.id = d.by_user WHERE d.encounter_id = ? AND d.deleted_at IS NULL ORDER BY d.id', encId).map(d => {
    const strokes = JSON.parse(d.strokes), labels = JSON.parse(d.labels || '[]');
    return { id: d.id, base: d.base, base_label: D.BASES.find(b => b.key === d.base)?.label ?? d.base, title: d.title, at: d.at, by_name: d.by_name, strokes, labels, svg: drawingSvg(d.base, strokes, labels) };
  });
}
function repView(db, rep) {
  const by = rep.approved_by ? db.get('SELECT full_name FROM users WHERE id = ?', rep.approved_by)?.full_name : null;
  const rb = db.get('SELECT full_name FROM users WHERE id = ?', rep.reported_by)?.full_name;
  return { visit_service_id: rep.visit_service_id, status: rep.status, template_key: rep.template_key, description: rep.description, conclusion: rep.conclusion, reported_by: rb ?? null, reported_at: rep.reported_at,
    approved_by: by, approved_by_id: rep.approved_by ?? null, approved_at: rep.approved_at, signature: rep.signature, cert_serial: rep.cert_serial, signature_mode: rep.signature ? 'mock' : null,
    hash: rep.hash ?? null, critical: !!rep.critical, critical_note: rep.critical_note ?? null };
}
function studiesOf(h, vsId) {
  const tpl = h.db.get("SELECT value FROM settings WHERE key = 'clinical.pacs_url_template'")?.value || '';
  return h.db.all('SELECT * FROM clinical_imaging_studies WHERE visit_service_id = ? ORDER BY id', vsId).map(s => ({
    id: s.id, kind: s.kind, study_uid: s.study_uid, accession: s.accession, modality: s.modality, attachment_id: s.attachment_id,
    open_url: s.kind === 'pacs' && tpl ? tpl.replace('{study_uid}', encodeURIComponent(s.study_uid)).replace('{accession}', encodeURIComponent(s.accession ?? '')) : null,
    viewer_url: s.kind === 'attachment' ? `/api/clinical/attachments/${s.attachment_id}/download` : null,
    pacs_configured: !!tpl,
    ...(s.kind === 'partner' ? partnerStudy(h.db, s) : {}) }));
}
// Ca chụp của đối tác CĐHA (nhóm HA, modules/imaging.js): study.accession = mã ca; trang xem ảnh gọi /api/imaging/orders/:id/series.
function partnerStudy(db, s) {
  let o = null;
  try { o = db.get('SELECT o.id, o.code, o.status, o.critical, pa.name AS partner_name FROM img_ext_orders o JOIN ph_partners pa ON pa.id = o.partner_id WHERE o.code = ?', s.accession); } catch { /* chưa có bảng CĐHA đối tác */ }
  return o ? { ext_order_id: o.id, partner_name: o.partner_name, ext_status: o.status, critical: !!o.critical, viewer_url: `/api/imaging/orders/${o.id}/series` } : {};
}
