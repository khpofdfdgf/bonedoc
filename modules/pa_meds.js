// Module phòng khám "pa_meds": thuốc đang dùng của bệnh nhân cho app bệnh nhân (Đợt 3, nhóm TH). Chỉ cung cấp dịch vụ, không có route riêng:
//   ctx.services.pa_meds.current({ patientId, accountId?, profileId?, today? }) -> { enabled, as_of, prescriptions: [...], items: [...] }
//   ctx.services.pa_meds.prescription({ patientId, id, accountId?, profileId?, today? }) -> đơn (404 khi không thuộc bệnh nhân hoặc đã hủy)
// Nền tảng (platform/modules/patient_meds.js) gọi qua pctx.patient.gather/callTenant; patientId luôn lấy từ pa_links, không từ trình duyệt.
// Tôn trọng cài đặt patientapp.show_prescriptions (0 = ẩn, không trả đơn). Mỗi lần xem ghi audit_log (appAudit). Xem docs/modules/pa_meds.md.
const { setting, resolvePatient, patientIds, appAudit } = require('./pa/common');
const { vnDay } = require('../core/time');

const DEFAULT_LOOKBACK_DAYS = 180;   // đơn đã kê trong N ngày gần đây (q.legal.patient_app_meds.rx_lookback_days)
const pad = (n) => String(n).padStart(2, '0');
const localDate = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const addDays = (ymd, n) => { const d = new Date(ymd + 'T00:00:00'); d.setDate(d.getDate() + n); return localDate(d); };

// "3 lần/ngày", "2 lần mỗi ngày", "sáng 1, tối 1", "mỗi 8 giờ" -> số lần mỗi ngày (null nếu không đọc được).
function timesPerDay(freq) {
  const s = String(freq ?? '').toLowerCase();
  let m = s.match(/(\d+)\s*(?:lần|l\b|x\b|viên\/ngày|\/\s*ngày)/);
  if (m) return Math.min(8, Math.max(1, Number(m[1])));
  m = s.match(/mỗi\s*(\d+)\s*(?:giờ|h\b|tiếng)/);
  if (m && Number(m[1]) > 0) return Math.min(8, Math.max(1, Math.floor(24 / Number(m[1]))));
  const parts = ['sáng', 'trưa', 'chiều', 'tối', 'đêm'].filter(w => s.includes(w)).length;
  return parts || null;
}

module.exports = {
  name: 'pa_meds',
  feature: 'patient_app',
  routes(r, ctx) {
    const db = ctx.db, fail = ctx.fail;
    const lookback = () => { try { const v = Number(ctx.legal.get().patient_app_meds?.rx_lookback_days); return v > 0 ? Math.min(v, 3650) : DEFAULT_LOOKBACK_DAYS; } catch { return DEFAULT_LOOKBACK_DAYS; } };

    const dispenseOf = (it) => {
      const got = Number(it.dispensed_qty) || 0;
      return got <= 0 ? 'none' : got >= Number(it.quantity) ? 'full' : 'partial';
    };
    const itemView = (rx, it, today) => {
      const start = vnDay(rx.issued_at);   // issued_at lưu UTC: ngày theo giờ Việt Nam
      const days = Math.max(1, Number(it.days) || 1);
      const end = addDays(start, days - 1);
      return {
        id: it.id, prescription_id: rx.id, prescription_code: rx.code,
        name: it.drug_name, active_ingredient: it.active_ingredient, strength: it.strength ?? null, dosage_form: it.dosage_form ?? null,
        dose: it.dose ?? null, frequency: it.frequency ?? null, times_per_day: timesPerDay(it.frequency), route: it.route ?? null, days,
        instructions: it.instructions ?? null, quantity: it.quantity, unit: it.unit ?? null,
        start_date: start, end_date: end, active: today <= end && today >= start, days_left: today > end ? 0 : Math.round((Date.parse(end + 'T00:00:00') - Date.parse(today + 'T00:00:00')) / 864e5) + 1,
        dispense_status: dispenseOf(it), doctor_name: rx.doctor_name ?? null,
      };
    };
    const rxView = (rx, items, today) => {
      const views = items.map(it => itemView(rx, it, today));
      return {
        id: rx.id, code: rx.code, national_rx_code: rx.national_rx_code ?? null, issued_at: rx.issued_at, doctor_name: rx.doctor_name ?? null,
        status: rx.status, advice: rx.advice ?? null, followup_date: rx.followup_date ?? null,
        active: views.some(v => v.active), items: views,
      };
    };
    function load(ids, { id, today }) {
      const ph = ids.map(() => '?').join(',');
      const from = addDays(today, -lookback());
      const rows = db.all(`SELECT p.*, u.full_name AS doctor_name FROM prescriptions p LEFT JOIN users u ON u.id = p.doctor_id
        WHERE p.patient_id IN (${ph}) AND p.status <> 'cancelled' AND substr(p.issued_at, 1, 10) >= ? ${id != null ? 'AND p.id = ?' : ''} ORDER BY p.issued_at DESC, p.id DESC`,
      ...ids, from, ...(id != null ? [Number(id)] : []));
      return rows.map(rx => rxView(rx, db.all(`SELECT i.*, d.name AS drug_name, d.active_ingredient, d.strength, d.dosage_form FROM prescription_items i
        JOIN drugs d ON d.id = i.drug_id WHERE i.prescription_id = ? ORDER BY i.id`, rx.id), today));
    }
    const ctxIds = (o) => {
      const p = resolvePatient(db, o.patientId);
      return p ? { patient: p, ids: patientIds(db, p.id) } : null;
    };

    ctx.services.pa_meds = {
      current(o = {}) {
        const today = /^\d{4}-\d{2}-\d{2}$/.test(o.today || '') ? o.today : localDate();
        if (setting(db, 'patientapp.show_prescriptions') === '0') return { enabled: false, as_of: today, prescriptions: [], items: [] };
        const c = ctxIds(o);
        if (!c) return { enabled: true, as_of: today, prescriptions: [], items: [] };
        const prescriptions = load(c.ids, { today });
        appAudit(db, 'patient_app_view', 'prescription', null, { account_id: o.accountId ?? null, profile_id: o.profileId ?? null, patient_id: c.patient.id, what: 'meds_current', count: prescriptions.length });
        const items = prescriptions.flatMap(rx => rx.items.filter(i => i.active).map(i => ({ ...i, prescription_issued_at: rx.issued_at })));
        return { enabled: true, as_of: today, prescriptions, items };
      },
      prescription(o = {}) {
        const today = /^\d{4}-\d{2}-\d{2}$/.test(o.today || '') ? o.today : localDate();
        if (setting(db, 'patientapp.show_prescriptions') === '0') fail(403, 'Phòng khám không hiển thị đơn thuốc trên app. Vui lòng hỏi nhân viên phòng khám.');
        const c = ctxIds(o);
        const id = Number(o.id);
        const rx = c && Number.isInteger(id) ? load(c.ids, { id, today })[0] : null;
        if (!rx) fail(404, 'Không thấy đơn thuốc');
        appAudit(db, 'patient_app_view', 'prescription', rx.id, { account_id: o.accountId ?? null, profile_id: o.profileId ?? null, patient_id: c.patient.id, what: 'meds_prescription' });
        return rx;
      },
    };
  },
  timesPerDay,
};
