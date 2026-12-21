// Dịch vụ ctx.services.pa_share. Nền tảng (patient_share) gọi các hàm NGUỒN (summary, fullRecord, logExternal) trong ngữ cảnh khóa
// của phòng khám nguồn; module clinical gọi externalDrugs khi kiểm tra tương tác thuốc ở phòng khám BÊN XEM.
// Dữ liệu đã NHẬP từ phòng khám khác (dòng "[Từ ...]" trong patients.allergy, pa_external_*) bị loại khỏi mọi bản chia sẻ: không bắc cầu.
const crypto = require('node:crypto');
const { setting, patientIds, resolvePatient, clinicName } = require('../pa/common');

const IMPORT_MARK = '[Từ ';
const DAY = 864e5;
const pad = (n) => String(n).padStart(2, '0');
const localDay = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const addDays = (s, n) => { const [y, m, d] = String(s).slice(0, 10).split('-').map(Number); return localDay(new Date(y, m - 1, d + n)); };
const key = (kind, ...parts) => kind + ':' + crypto.createHash('sha1').update(parts.map(x => String(x ?? '').toLowerCase().trim()).join('|')).digest('hex').slice(0, 10);
const SCOPES = ['allergy', 'history', 'chronic', 'meds', 'vaccines'];

// Bỏ các dòng đã nhập từ phòng khám khác khỏi trường văn bản tự do.
const nativeLines = (s) => String(s ?? '').split(/\r?\n/).map(x => x.trim()).filter(x => x && !x.startsWith(IMPORT_MARK));

exports.IMPORT_MARK = IMPORT_MARK;
exports.SCOPES = SCOPES;
exports.addDays = addDays;
exports.localDay = localDay;
exports.key = key;

exports.make = (ctx) => {
  const { db } = ctx;
  const enabled = () => setting(db, 'patientapp.share_enabled') !== '0';

  // Tóm tắt của MỘT bệnh nhân ở phòng khám này (vai trò nguồn). null: phòng khám tắt chia sẻ hoặc không thấy bệnh nhân.
  function summary({ patientId, scopes } = {}) {
    if (!enabled()) return null;
    const p = resolvePatient(db, patientId);
    if (!p) return null;
    const want = new Set((Array.isArray(scopes) ? scopes : SCOPES).filter(x => SCOPES.includes(x)));
    const ids = patientIds(db, p.id), inIds = ids.map(() => '?').join(',');
    const out = { clinic: clinicName(db, ctx.tenant), as_of: new Date().toISOString() };
    if (want.has('allergy')) {
      const rows = nativeLines(p.allergy);
      // dị ứng ghi thêm trong từng bệnh án (chỉ của phòng khám này)
      const extra = db.all(`SELECT extra_allergy FROM clinical_encounters WHERE patient_id IN (${inIds}) AND extra_allergy IS NOT NULL AND extra_allergy <> '' ORDER BY id DESC LIMIT 10`, ...ids).flatMap(r => nativeLines(r.extra_allergy));
      out.allergies = [...new Set([...rows, ...extra])].map(text => ({ key: key('allergy', text), text }));
    }
    if (want.has('history')) out.history = nativeLines(p.medical_history).map(text => ({ key: key('history', text), text }));
    if (want.has('chronic')) {
      let rows = [];
      try { rows = db.all(`SELECT icd, name FROM clinical_chronic WHERE patient_id IN (${inIds}) AND status = 'active' ORDER BY id`, ...ids); } catch { /* module clinical chưa có bảng */ }
      out.chronic = rows.map(r => ({ key: key('chronic', r.icd), icd: r.icd, name: r.name || r.icd }));
    }
    if (want.has('meds')) {
      // thuốc còn đang dùng: ngày kê + số ngày >= hôm nay (đơn không bị hủy, tìm trong 120 ngày gần nhất)
      const today = localDay(), from = addDays(today, -120);
      const rows = db.all(`SELECT i.dose, i.frequency, i.days, p.issued_at, d.name, d.active_ingredient FROM prescription_items i
        JOIN prescriptions p ON p.id = i.prescription_id JOIN drugs d ON d.id = i.drug_id
        WHERE p.patient_id IN (${inIds}) AND p.status <> 'cancelled' AND substr(p.issued_at, 1, 10) >= ? ORDER BY p.issued_at DESC, i.id`, ...ids, from);
      const seen = new Set();
      out.meds = [];
      for (const r of rows) {
        const since = String(r.issued_at).slice(0, 10), until = addDays(since, Math.max(Number(r.days) || 7, 1));
        if (until < today) continue;
        const k = key('med', r.active_ingredient || r.name);
        if (seen.has(k)) continue; seen.add(k);
        out.meds.push({ key: k, name: r.name, active_ingredient: r.active_ingredient, dose: r.dose ?? null, frequency: r.frequency ?? null, since, until });
      }
    }
    if (want.has('vaccines')) out.vaccines = [];   // shortcut: chưa có sổ tiêm chủng trong phần mềm; thêm khi có bảng tiêm chủng
    return out;
  }

  // Hồ sơ đầy đủ (các lượt khám gần đây) của bệnh nhân ở phòng khám này. since: 'YYYY-MM-DD' (mặc định 36 tháng).
  function fullRecord({ patientId, since } = {}) {
    if (!enabled()) return null;
    const p = resolvePatient(db, patientId);
    if (!p) return null;
    const ids = patientIds(db, p.id), inIds = ids.map(() => '?').join(',');
    const from = since || addDays(localDay(), -1095);
    const visits = db.all(`SELECT v.id, v.code, v.status, v.reason, v.registered_at, v.finished_at, u.full_name AS doctor_name FROM visits v LEFT JOIN users u ON u.id = v.doctor_id
      WHERE v.patient_id IN (${inIds}) AND v.status <> 'cancelled' AND substr(v.registered_at, 1, 10) >= ? ORDER BY v.registered_at DESC, v.id DESC LIMIT 60`, ...ids, from);
    return {
      clinic: clinicName(db, ctx.tenant), as_of: new Date().toISOString(),
      allergy: nativeLines(p.allergy), history: nativeLines(p.medical_history),
      visits: visits.map((v) => {
        const e = db.get('SELECT history, vitals, dx_primary_icd, dx_primary_text, dx_secondary, conclusion, disposition FROM clinical_encounters WHERE visit_id = ?', v.id);
        const rx = db.all("SELECT id, code, issued_at FROM prescriptions WHERE visit_id = ? AND status <> 'cancelled' ORDER BY id", v.id).map(r => ({
          code: r.code, issued_at: r.issued_at,
          items: db.all('SELECT d.name, d.active_ingredient, i.dose, i.frequency, i.days, i.quantity, i.unit, i.instructions FROM prescription_items i JOIN drugs d ON d.id = i.drug_id WHERE i.prescription_id = ?', r.id) }));
        return { code: v.code, date: String(v.registered_at).slice(0, 10), status: v.status, reason: v.reason, doctor_name: v.doctor_name,
          history: e?.history ?? null, diagnosis: e?.dx_primary_icd ? { icd: e.dx_primary_icd, text: e.dx_primary_text } : null, conclusion: e?.conclusion ?? null, disposition: e?.disposition ?? null,
          vitals: (() => { try { return e?.vitals ? JSON.parse(e.vitals) : null; } catch { return null; } })(), prescriptions: rx };
      }),
    };
  }

  // Ghi nhật ký của phòng khám NGUỒN khi bên khác xem dữ liệu. what: summary | full | emergency | import.
  // Không ghi nội dung sức khỏe, chỉ ai xem, mức nào, căn cứ gì.
  function logExternal({ viewerTenant, viewerName, viewerUser, viewerRole, what, basis, reason, patientId, visitRef, items } = {}) {
    db.run('INSERT INTO audit_log(user_id, username, action, entity, entity_id, detail) VALUES (?,?,?,?,?,?)', null, 'external:' + viewerTenant, 'external_view', 'patient_record',
      patientId == null ? null : String(patientId),
      JSON.stringify({ level: what === 'emergency' ? 'high' : 'normal', what, basis, viewer_tenant: viewerTenant, viewer_user: viewerUser ?? null, viewer_name: viewerName ?? null, viewer_role: viewerRole ?? null,
        visit_ref: visitRef ?? null, reason: reason ? String(reason).slice(0, 300) : null, items: items ?? null }));
    return { ok: true };
  }

  // Thuốc ngoài đang dùng (nhập từ phòng khám khác) để kiểm tra tương tác khi kê đơn: phần tử giống bản ghi `drugs` (id âm).
  function externalDrugs(patientId) {
    const ids = patientIds(db, patientId), today = localDay();
    return db.all(`SELECT * FROM pa_external_meds WHERE patient_id IN (${ids.map(() => '?').join(',')}) AND status = 'active' AND (until IS NULL OR until >= ?) ORDER BY id`, ...ids, today)
      .map(m => ({ id: -m.id, name: `${m.name} (đang dùng, kê ở ${m.source_name || m.source_tenant})`, active_ingredient: m.active_ingredient || m.name, external: true }));
  }

  return { summary, fullRecord, logExternal, externalDrugs, enabled };
};
