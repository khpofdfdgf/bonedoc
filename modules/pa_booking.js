// Module phòng khám "pa_booking": đặt khám, lịch hẹn, số thứ tự, tái khám cho APP BỆNH NHÂN (xem docs/modules/pa_booking.md, docs/wave3/DK.md).
// Không có route HTTP riêng: nền tảng (platform/modules/patient_booking.js) gọi dịch vụ ctx.services.pa_booking qua pctx.patient.callTenant.
// Mọi dịch vụ nhận id hồ sơ bệnh nhân (patientId) từ NỀN TẢNG (lấy từ pa_links), không bao giờ từ trình duyệt; tự giải gộp hồ sơ.
// Tin nhắn/nhắc hẹn không chứa lý do khám: lý do + triệu chứng chỉ lưu ở cột appointments.reason (tối đa 300 ký tự).
const { HttpError } = require('../core/app');
const { setting, resolvePatient, patientIds, appAudit, clinicName } = require('./pa/common');

const fail = (status, msg, extra) => { throw new HttpError(status, msg, extra); };
const ACTIVE = ['pending', 'confirmed'];
const pad = (n) => String(n).padStart(2, '0');
const stamp = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
const nowLocal = () => stamp(new Date());
const today = () => nowLocal().slice(0, 10);
const addMin = (s, m) => stamp(new Date(new Date(s + ':00').getTime() + m * 60e3));
const addDays = (d, n) => stamp(new Date(new Date(d + 'T00:00:00').getTime() + n * 864e5)).slice(0, 10);
const ids = (a) => [...new Set([].concat(a ?? []).map(Number).filter(Boolean))];

function migrate(db) {
  db.exec(`
  CREATE TABLE IF NOT EXISTS pa_app_appointments(
    appointment_id INTEGER PRIMARY KEY REFERENCES appointments(id),
    account_id INTEGER NOT NULL, profile_id INTEGER NOT NULL, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
  CREATE INDEX IF NOT EXISTS ix_pa_app_appt_acc ON pa_app_appointments(account_id, profile_id);
  `);
}

function routes(r, ctx) {
  const { db } = ctx;
  const LG = (k, d) => { try { return ctx.legal.get().patient_app_booking?.[k] ?? d; } catch { return d; } };
  const booking = () => ctx.services.booking || fail(503, 'Dịch vụ đặt lịch chưa sẵn sàng');
  const cfgOn = (k) => setting(db, k) !== '0';
  const daysAhead = () => Math.max(1, Math.min(365, Number(setting(db, 'patientapp.booking_days_ahead')) || 30));
  const doctorName = (id) => db.get('SELECT full_name FROM users WHERE id = ?', id)?.full_name ?? null;
  const branchOf = (id) => db.get('SELECT id, name, address, phone FROM branches WHERE id = ?', id ?? 1);
  // id hồ sơ (gồm hồ sơ phụ đã gộp) từ patientId của nền tảng; hồ sơ đã xóa/không có -> []
  const idsOf = (o = {}) => {
    const main = o.patientId != null ? resolvePatient(db, o.patientId) : null;
    return main ? patientIds(db, main.id) : ids(o.patientIds);
  };

  // Lịch hẹn dạng hiển thị cho app
  function view(a, own) {
    const br = branchOf(a.branch_id), active = ACTIVE.includes(a.status), upcoming = active && a.start_at >= addMin(nowLocal(), -30);
    return {
      code: a.code, start_at: a.start_at, end_at: a.end_at, status: a.status, source: a.source, doctor_id: a.doctor_id, doctor_name: a.doctor_name ?? doctorName(a.doctor_id),
      branch_id: a.branch_id ?? 1, branch_name: br?.name ?? null, branch_address: br?.address ?? null, branch_phone: br?.phone ?? null, room: a.room ?? null,
      reason: a.reason ?? null, followup: !!a.followup_id, checked_in: !!a.visit_id, late_cancel: !!a.late_cancel,
      can_cancel: active && a.start_at > nowLocal(), upcoming, for_profile_id: own?.profile_id ?? null,
      qr_text: upcoming ? 'APPT:' + a.code : null, clinic_name: clinicName(db, ctx.tenant),
    };
  }

  const svc = {
    // Thông tin để đặt khám: tên, chi nhánh, bác sĩ, cho đặt không, số ngày đặt trước, nội dung đồng ý.
    info() {
      const b = booking(), on = cfgOn('patientapp.booking_enabled');
      const choose = !!b.chooseDoctor?.();
      return { name: clinicName(db, ctx.tenant), booking_enabled: on, reason: on ? null : 'Phòng khám tạm ngừng nhận đặt lịch qua app. Vui lòng gọi điện cho phòng khám.',
        days_ahead: daysAhead(), auto_confirm: cfgOn('patientapp.booking_auto_confirm'), branches: b.branches(), choose_doctor: choose, doctors: on && choose ? b.doctors() : [], consent: b.consent() };
    },
    slots(doctorId, date) {
      if (!cfgOn('patientapp.booking_enabled')) fail(403, 'Phòng khám tạm ngừng nhận đặt lịch qua app');
      return booking().slots(doctorId, date, { max_days_ahead: daysAhead() });
    },
    // Giờ trống cho app. Cho chọn bác sĩ và có doctor_id: { slots } của bác sĩ đó.
    // Không: { slots } còn bác sĩ trống; khi cho chọn bác sĩ kèm doctors: [{ id, free }] để app báo bác sĩ bận và gợi ý người khác.
    slotsFor(o = {}) {
      if (!cfgOn('patientapp.booking_enabled')) fail(403, 'Phòng khám tạm ngừng nhận đặt lịch qua app');
      const b = booking(), choose = !!b.chooseDoctor?.();
      if (choose && Number(o.doctor_id)) return { slots: b.slots(Number(o.doctor_id), o.date, { max_days_ahead: daysAhead() }) };
      const av = b.availability(o.date, { branch_id: o.branch_id ?? null, max_days_ahead: daysAhead() });
      return choose ? av : { slots: av.slots };
    },
    // { accountId, profileId, profile: { full_name, dob }, phone? (SĐT tài khoản), email? (email tài khoản), patientId? (từ pa_links), doctor_id, start_at, branch_id, reason, symptoms, followupId?, consent_version, ip }
    book(o = {}) {
      if (!cfgOn('patientapp.booking_enabled')) fail(403, 'Phòng khám tạm ngừng nhận đặt lịch qua app. Vui lòng gọi điện cho phòng khám.');
      if (!o.accountId || !o.profileId || !o.profile || (!o.phone && !o.email)) fail(400, 'Thiếu thông tin tài khoản');
      const main = o.patientId != null ? resolvePatient(db, o.patientId) : null, pids = main ? patientIds(db, main.id) : [];
      const start = String(o.start_at ?? ''), end = addMin(start, 15);
      if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(start)) {   // hồ sơ này đã có lịch chồng giờ (kể cả khác bác sĩ)
        const clash = db.get(`SELECT a.code FROM pa_app_appointments x JOIN appointments a ON a.id = x.appointment_id WHERE x.account_id = ? AND x.profile_id = ? AND a.status IN ('pending','confirmed') AND a.start_at < ? AND a.end_at > ?`,
          o.accountId, o.profileId, end, start);
        if (clash) fail(409, 'Bạn đã có một lịch khám trùng giờ này. Hãy chọn giờ khác hoặc hủy lịch cũ.', { field: 'start_at' });
      }
      let fu = null;
      if (o.followupId != null && o.followupId !== '') {
        fu = pids.length ? db.get(`SELECT * FROM followups WHERE id = ? AND status = 'pending' AND patient_id IN (${pids.map(() => '?').join(',')})`, Number(o.followupId), ...pids) : null;
        if (!fu) fail(404, 'Không thấy lịch tái khám cần đặt (đã đặt hoặc đã hủy)', { field: 'followup_id' });
      }
      const note = [String(o.reason ?? '').trim(), String(o.symptoms ?? '').trim() && 'Triệu chứng: ' + String(o.symptoms).trim()].filter(Boolean).join(' · ') || (fu ? 'Tái khám' : '');
      const appt = booking().book({ doctor_id: o.doctor_id, start_at: start, branch_id: o.branch_id, reason: note.slice(0, 300), full_name: o.profile.full_name, phone: o.phone || null, dob: o.profile.dob,
        patient_id: main?.id ?? null, consent_version: o.consent_version },
      { source: 'app', ip: o.ip ?? null, auto_confirm: cfgOn('patientapp.booking_auto_confirm'), max_days_ahead: daysAhead(), audit: { account_id: o.accountId, profile_id: o.profileId } });
      db.run('INSERT INTO pa_app_appointments(appointment_id, account_id, profile_id) VALUES (?,?,?)', appt.id, o.accountId, o.profileId);
      if (fu) {
        db.run('UPDATE appointments SET followup_id = ? WHERE id = ?', fu.id, appt.id);
        db.run("UPDATE followups SET status = 'booked', appointment_id = ? WHERE id = ?", appt.id, fu.id);
      }
      return { ...view({ ...appt, followup_id: fu?.id ?? null }, { profile_id: o.profileId }), qr_svg: appt.qr_svg, flag: appt.flag ?? null, needs_confirm: appt.status === 'pending' };
    },
    // Lịch của hồ sơ: lịch theo hồ sơ đã liên kết (patientId) + lịch hồ sơ này đã đặt qua app (kể cả chưa liên kết). Từ 30 ngày trước.
    appointments(o = {}) {
      const b = booking(), from = addDays(today(), -30) + 'T00:00', byCode = new Map(), own = new Map();
      for (const x of db.all('SELECT appointment_id, profile_id FROM pa_app_appointments WHERE account_id = ? AND profile_id = ?', o.accountId ?? 0, o.profileId ?? 0)) own.set(x.appointment_id, x);
      for (const a of ids([...own.keys()]).length ? db.all(`SELECT * FROM appointments WHERE id IN (${[...own.keys()].map(() => '?').join(',')}) AND start_at >= ?`, ...own.keys(), from) : []) byCode.set(a.code, { a, own: own.get(a.id) });
      const pids = idsOf(o);
      if (pids.length) for (const a of b.listByPatient(pids, { from, limit: 100 })) if (!byCode.has(a.code)) byCode.set(a.code, { a: db.get('SELECT * FROM appointments WHERE id = ?', a.id), own: null });
      return [...byCode.values()].map(({ a, own: ow }) => view(a, ow)).sort((x, y) => x.start_at.localeCompare(y.start_at));
    },
    // Một lịch của đúng hồ sơ (cho .ics, màn hình chi tiết). Không phải của hồ sơ này -> 404.
    appointment(o = {}) {
      const a = db.get('SELECT * FROM appointments WHERE code = ?', String(o.code ?? '').trim().toUpperCase());
      if (!a || !owns(a, o)) fail(404, 'Không tìm thấy lịch hẹn');
      return view(a, db.get('SELECT profile_id FROM pa_app_appointments WHERE appointment_id = ?', a.id));
    },
    // Chỉ hủy lịch của đúng hồ sơ (đặt qua app bởi hồ sơ này, hoặc thuộc hồ sơ bệnh nhân đã liên kết với hồ sơ này).
    cancel(o = {}) {
      const a = db.get('SELECT * FROM appointments WHERE code = ?', String(o.code ?? '').trim().toUpperCase());
      if (!a || !owns(a, o)) fail(404, 'Không tìm thấy lịch hẹn');
      if (!ACTIVE.includes(a.status)) fail(409, 'Lịch này không hủy được (đã khám, đã hủy hoặc đã đến)');
      if (a.start_at <= nowLocal()) fail(409, 'Lịch hẹn đã qua giờ, không hủy được. Vui lòng gọi điện cho phòng khám.');
      const res = booking().cancel(a.code, { by: 'app', note: 'Bệnh nhân hủy trên app', ip: o.ip ?? null, audit: { account_id: o.accountId, profile_id: o.profileId } });
      appAudit(db, 'patient_app_cancel_booking', 'appointment', a.id, { account_id: o.accountId, profile_id: o.profileId, code: a.code });
      return { ok: true, late_cancel: !!res.late_cancel };
    },
    // Lượt khám hôm nay của hồ sơ + số đang gọi trong phòng.
    queue(o = {}) {
      const pids = idsOf(o);
      if (!pids.length) return [];
      return booking().queueFor(pids).map(({ track_token, ...x }) => {
        const v = db.get('SELECT doctor_id, status FROM visits WHERE id = ?', x.visit_id);
        let current = null;
        try {
          current = db.get(`SELECT rq.display_no FROM reception_queue rq JOIN visits v ON v.id = rq.visit_id WHERE v.room = ? AND substr(v.registered_at,1,10) = ? AND v.status NOT IN ('done','cancelled')
            AND (v.status = 'examining' OR rq.state = 'called') ORDER BY rq.seq DESC LIMIT 1`, x.room, today())?.display_no ?? null;
        } catch { /* bảng hàng chờ chưa có: bỏ qua số đang gọi */ }
        return { ...x, doctor_name: v?.doctor_id ? doctorName(v.doctor_id) : null, branch_name: branchOf(x.branch_id)?.name ?? null, current_no: current, clinic_name: clinicName(db, ctx.tenant), updated_at: nowLocal() };
      });
    },
    // Lịch tái khám đang chờ đặt/đã đặt. Không trả ghi chú của bác sĩ (có thể chứa chẩn đoán).
    followups(o = {}) {
      const pids = idsOf(o);
      if (!pids.length) return [];
      const t = today();
      return db.all(`SELECT f.id, f.due_date, f.doctor_id, f.status, f.severe, f.appointment_id FROM followups f WHERE f.patient_id IN (${pids.map(() => '?').join(',')}) AND f.status IN ('pending','booked')
        AND (f.status = 'pending' OR f.appointment_id IS NOT NULL) ORDER BY f.due_date LIMIT 50`, ...pids).map(f => {
        const a = f.appointment_id ? db.get('SELECT code, start_at, status FROM appointments WHERE id = ?', f.appointment_id) : null;
        return { id: f.id, due_date: f.due_date, doctor_id: f.doctor_id, doctor_name: f.doctor_id ? doctorName(f.doctor_id) : null, status: f.status, severe: !!f.severe,
          overdue: f.status === 'pending' && f.due_date < t, days_left: Math.round((new Date(f.due_date + 'T00:00:00') - new Date(t + 'T00:00:00')) / 864e5),
          appointment: a && ACTIVE.includes(a.status) ? { code: a.code, start_at: a.start_at, status: a.status } : null,
          clinic_name: clinicName(db, ctx.tenant), can_book: cfgOn('patientapp.booking_enabled') };
      }).filter(f => f.status === 'pending' || f.appointment);
    },
    // Móc check-in (modules/reception.js doCheckin): lịch đặt từ app -> liên kết hồ sơ với tài khoản app (cách C). Trả { linked, reason?, level?, message }.
    onCheckin({ appointment, patientId, visitId, user, idChecked } = {}) {
      if (!appointment || appointment.source !== 'app') return undefined;
      const own = db.get('SELECT account_id, profile_id FROM pa_app_appointments WHERE appointment_id = ?', appointment.id);
      if (!own) return undefined;
      const links = ctx.platform?.services?.patients?.links;
      if (!links?.fromBooking) return { linked: false, reason: 'unavailable', message: 'Chưa liên kết: chức năng liên kết tài khoản app chưa sẵn sàng. Có thể liên kết sau ở trang bệnh nhân.' };
      const p = resolvePatient(db, patientId);
      if (!p) return { linked: false, reason: 'profile_missing', message: 'Chưa liên kết: không thấy hồ sơ bệnh nhân.' };
      let res;
      try {
        res = links.fromBooking({ tenantCode: ctx.platform.code, accountId: own.account_id, profileId: own.profile_id, patient: { id: p.id, code: p.code, full_name: p.full_name, dob: p.dob },
          staff: { id: user?.id ?? null, name: user?.full_name ?? user?.username ?? null }, idChecked: !!idChecked, appointmentCode: appointment.code });
      } catch (e) { return { linked: false, reason: 'error', message: 'Chưa liên kết: ' + (e.message || 'lỗi liên kết tài khoản app') }; }
      appAudit(db, 'patient_app_booking_checkin', 'appointment', appointment.id, { account_id: own.account_id, visit_id: visitId ?? null, linked: !!res?.linked, reason: res?.reason ?? null });
      if (res?.linked) return { linked: true, level: res.level ?? null, link_id: res.link_id ?? null, message: `Đã liên kết hồ sơ với tài khoản app${res.level === 'M1' ? ' (đã đối chiếu giấy tờ)' : ' (chưa đối chiếu giấy tờ)'}.` };
      const why = { dob_mismatch: 'Chưa liên kết: ngày sinh trên hồ sơ không khớp ngày sinh khai trên app. Kiểm tra lại giấy tờ.', already_linked: 'Hồ sơ này đã liên kết với một tài khoản app.',
        profile_missing: 'Chưa liên kết: không thấy hồ sơ người trên tài khoản app.' };
      return { linked: false, reason: res?.reason ?? 'unknown', message: why[res?.reason] || 'Chưa liên kết tài khoản app.' };
    },
  };

  // Lịch thuộc đúng hồ sơ: do hồ sơ này đặt qua app, hoặc thuộc bệnh nhân đã liên kết với hồ sơ này.
  function owns(a, o) {
    const x = db.get('SELECT account_id, profile_id FROM pa_app_appointments WHERE appointment_id = ?', a.id);
    if (x && x.account_id === o.accountId && x.profile_id === o.profileId) return true;
    return !!a.patient_id && idsOf(o).includes(a.patient_id);
  }

  ctx.services.pa_booking = svc;
}

module.exports = { name: 'pa_booking', feature: 'patient_app', migrate, routes };
