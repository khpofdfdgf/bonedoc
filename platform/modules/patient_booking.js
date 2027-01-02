// Mô-đun nền tảng "patient_booking": danh bạ phòng khám, đặt khám, lịch hẹn, hủy, .ics, số thứ tự, tái khám cho app bệnh nhân (/app).
// Bệnh án và lịch hẹn nằm ở CSDL phòng khám (dịch vụ ctx.services.pa_booking, modules/pa_booking.js); nền tảng chỉ giữ pa_bookings để biết
// phòng khám nào cần hỏi khi hồ sơ người CHƯA liên kết. SĐT đặt lịch luôn là SĐT tài khoản đã xác minh OTP; id hồ sơ bệnh nhân luôn lấy từ pa_links.
// Xem docs/modules/pa_booking.md, docs/wave3/DK.md.
const legalFile = require('../../core/legal');
const { rateLimiter } = require('../../core/app');

const LG = (k, d) => { try { const v = legalFile.get().patient_app_booking?.[k]; return v === undefined ? d : v; } catch { return d; } };
const CODE_RE = /^[A-Za-z0-9_-]{2,20}$/;

function migrate(pdb) {
  pdb.exec(`
  CREATE TABLE IF NOT EXISTS pa_bookings(
    id INTEGER PRIMARY KEY, account_id INTEGER NOT NULL, profile_id INTEGER NOT NULL, tenant_code TEXT NOT NULL,
    appointment_code TEXT NOT NULL, start_at TEXT, created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(tenant_code, appointment_code));
  CREATE INDEX IF NOT EXISTS ix_pa_bookings_acc ON pa_bookings(account_id, profile_id);
  `);
}

// ---------- .ics (RFC 5545): CRLF, gấp dòng 75 octet, UID, DTSTAMP, 2 nhắc (trước 1 ngày, trước 2 giờ). Chỉ ghi "Lịch khám tại <phòng khám>", không ghi lý do/bác sĩ.
const esc = (s) => String(s ?? '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
function fold(line) {
  const out = []; let cur = '', bytes = 0, limit = 75;
  for (const ch of line) {
    const n = Buffer.byteLength(ch);
    if (bytes + n > limit) { out.push(cur); cur = ' '; bytes = 1; limit = 75; }
    cur += ch; bytes += n;
  }
  out.push(cur);
  return out.join('\r\n');
}
const utc = (local, offsetMin) => {
  const [d, t] = local.split('T'), [y, m, dd] = d.split('-').map(Number), [h, mi] = t.split(':').map(Number);
  return new Date(Date.UTC(y, m - 1, dd, h, mi) - offsetMin * 60e3).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
};
function buildIcs(a, tenantCode) {
  const off = Number(LG('ics_tz_offset_minutes', 420)), alarms = [].concat(LG('ics_alarm_minutes', [1440, 120])).map(Number).filter(n => n > 0 && n <= 20160);
  const title = `Lịch khám tại ${a.clinic_name || tenantCode}`;
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Bonedoc//App benh nhan//VI', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'BEGIN:VEVENT',
    `UID:${a.code}.${String(tenantCode).toLowerCase()}@bonedoc.local`, `DTSTAMP:${new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '')}`,
    `DTSTART:${utc(a.start_at, off)}`, `DTEND:${utc(a.end_at || a.start_at, off)}`, `SUMMARY:${esc(title)}`,
    ...(a.branch_address ? [`LOCATION:${esc([a.branch_name, a.branch_address].filter(Boolean).join(', '))}`] : []),
    `DESCRIPTION:${esc(`Mã lịch hẹn: ${a.code}. Đến sớm 10 phút, mang theo giấy tờ tùy thân.`)}`,
    `STATUS:${a.status === 'pending' ? 'TENTATIVE' : 'CONFIRMED'}`];
  for (const m of alarms) lines.push('BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${esc(title)}`, `TRIGGER:-PT${m}M`, 'END:VALARM');
  lines.push('END:VEVENT', 'END:VCALENDAR');
  return lines.map(fold).join('\r\n') + '\r\n';
}

function routes(pr, pctx) {
  const { pdb, fail, QR } = pctx;
  const bookRl = rateLimiter({ windowMs: 10 * 60e3 });
  const P = () => pctx.patient;
  const upper = (s) => String(s ?? '').trim().toUpperCase();
  const clinicCode = (s) => { const c = String(s ?? '').trim(); if (!CODE_RE.test(c)) fail(404, 'Không thấy phòng khám'); return c.toUpperCase(); };
  const bookedCodes = (accountId, profileId) => pdb.all('SELECT DISTINCT tenant_code FROM pa_bookings WHERE account_id = ? AND profile_id = ?', accountId, profileId).map(r => r.tenant_code);
  const withQr = (a) => (a.qr_text ? { ...a, qr_svg: QR.svg(a.qr_text, 4) } : a);
  const tag = (x, code) => ({ ...x, tenant_code: code, tenant_name: P().tenantName(code) });

  // Danh bạ phòng khám dùng được app; phòng khám của tôi (đã liên kết hoặc đã đặt) lên trước.
  pr.get('/api/patient/clinics', 'patient', (q) => {
    const pt = P(), mine = new Set([...pt.links({ accountId: q.patient.id }).map(l => l.tenant_code), ...pdb.all('SELECT DISTINCT tenant_code FROM pa_bookings WHERE account_id = ?', q.patient.id).map(r => r.tenant_code)]);
    const kw = String(q.query.q ?? '').trim().toLowerCase().slice(0, 60);
    const items = [];
    for (const c of pt.clinics()) {
      if (kw && !`${c.name} ${c.address ?? ''}`.toLowerCase().includes(kw)) continue;
      let booking_enabled = false;
      try { booking_enabled = pt.callTenant(c.code, (s) => s.pa_booking?.info?.().booking_enabled === true); } catch { /* phòng khám lỗi: coi như chưa nhận đặt */ }
      items.push({ code: c.code, name: c.name, address: c.address ?? null, mine: mine.has(c.code), booking_enabled });
    }
    items.sort((a, b) => Number(b.mine) - Number(a.mine) || a.name.localeCompare(b.name, 'vi'));
    return { items };
  });
  pr.get('/api/patient/clinics/:code', 'patient', (q) => {
    const pt = P(), code = clinicCode(q.params.code), c = pt.clinic(code);
    if (!c) fail(404, 'Không thấy phòng khám');
    const info = pt.callTenant(code, (s) => s.pa_booking.info());
    const prof = q.query.profile_id ? pt.ownProfile(q, q.query.profile_id) : null;
    return { code: c.code, address: c.address ?? null, ...info, linked: prof ? !!pt.linkFor(prof.id, code) : null };
  });
  // ?date=YYYY-MM-DD[&doctor_id=][&branch_id=]. Không chọn bác sĩ: giờ còn bác sĩ trống (phòng khám tự xếp bác sĩ khi đặt).
  pr.get('/api/patient/clinics/:code/slots', 'patient', (q) => {
    const code = clinicCode(q.params.code), doctor = Number(q.query.doctor_id) || null, date = String(q.query.date ?? '');
    const branch = q.query.branch_id ? Number(q.query.branch_id) || null : null;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) fail(400, 'Cần chọn ngày hợp lệ');
    return P().callTenant(code, (s) => s.pa_booking.slotsFor({ doctor_id: doctor, date, branch_id: branch }));
  });

  pr.post('/api/patient/clinics/:code/book', 'patient', (q) => {
    const pt = P(), code = clinicCode(q.params.code), b = q.body, prof = pt.profileFromQ(q);   // profile_id phải thuộc tài khoản (ownProfile)
    const rk = 'book:' + q.patient.id, maxN = Number(LG('book_rate_limit', 10)) || 10;
    if (bookRl.count(rk) >= maxN) fail(429, 'Bạn đặt lịch quá nhiều lần trong thời gian ngắn. Vui lòng thử lại sau ít phút.');
    bookRl.note(rk);
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(String(b.start_at ?? ''))) fail(400, 'Cần chọn giờ khám', { field: 'start_at' });
    if (!q.patient.phone && !q.patient.email) fail(422, 'Thêm số điện thoại hoặc email trong Tài khoản để đặt khám.', { need_contact: true });
    const link = pt.linkFor(prof.id, code);   // id hồ sơ phòng khám chỉ lấy từ liên kết đang hiệu lực
    const appt = pt.callTenant(code, (s) => s.pa_booking.book({ accountId: q.patient.id, profileId: prof.id, profile: { full_name: prof.full_name, dob: prof.dob }, phone: q.patient.phone || null, email: q.patient.email || null,
      patientId: link?.patient_id ?? null, doctor_id: Number(b.doctor_id) || null, start_at: b.start_at, branch_id: b.branch_id ?? null, reason: String(b.reason ?? '').slice(0, 200), symptoms: String(b.symptoms ?? '').slice(0, 200),
      followupId: b.followup_id ?? null, consent_version: b.consent_version, ip: q.ip }), { write: true });
    pdb.run('INSERT OR IGNORE INTO pa_bookings(account_id, profile_id, tenant_code, appointment_code, start_at) VALUES (?,?,?,?,?)', q.patient.id, prof.id, code, appt.code, appt.start_at);
    pt.audit(q, 'patient_booking_create', { profile_id: prof.id, code: appt.code }, q.patient.id, code);
    pt.notify({ account_id: q.patient.id, profile_id: prof.id, tenant_code: code, kind: 'appointment', title: `Lịch khám tại ${pt.tenantName(code)}`,
      body: `${appt.status === 'pending' ? 'Đang chờ phòng khám xác nhận' : 'Đã đặt'}: ${String(appt.start_at).replace('T', ' lúc ')}. Mã lịch ${appt.code}.`, ref: `#appointment?tenant=${code}&code=${appt.code}` });
    return { ...tag(appt, code), linked: !!link };
  });

  // Lịch hẹn của hồ sơ: ở phòng khám đã liên kết và phòng khám đã đặt qua app.
  pr.get('/api/patient/appointments', 'patient', (q) => {
    const pt = P(), prof = pt.profileFromQ(q), items = [], errors = [];
    const byTenant = new Map(pt.links({ profileId: prof.id }).map(l => [l.tenant_code, l.patient_id]));
    for (const c of bookedCodes(q.patient.id, prof.id)) if (!byTenant.has(c)) byTenant.set(c, null);
    for (const [code, patientId] of byTenant) {
      try { items.push(...pt.callTenant(code, (s) => s.pa_booking.appointments({ accountId: q.patient.id, profileId: prof.id, patientId })).map(a => tag(withQr(a), code))); }
      catch (e) { errors.push({ tenant_code: code, tenant_name: pt.tenantName(code), status: e.status ?? 500, error: e.status ? e.message : 'Lỗi khi lấy lịch từ phòng khám' }); }
    }
    items.sort((a, b) => a.start_at.localeCompare(b.start_at));
    return { items, errors };
  });
  // Chi tiết một lịch hẹn: ?tenant_code=&profile_id=
  pr.get('/api/patient/appointments/:code', 'patient', (q) => {
    const pt = P(), tc = clinicCode(q.query.tenant_code), prof = pt.profileFromQ(q), link = pt.linkFor(prof.id, tc);
    return tag(withQr(pt.callTenant(tc, (s) => s.pa_booking.appointment({ code: q.params.code, accountId: q.patient.id, profileId: prof.id, patientId: link?.patient_id ?? null }))), tc);
  });
  pr.post('/api/patient/appointments/:code/cancel', 'patient', (q) => {
    const pt = P(), tc = clinicCode(q.body.tenant_code), prof = pt.profileFromQ(q), link = pt.linkFor(prof.id, tc);
    const res = pt.callTenant(tc, (s) => s.pa_booking.cancel({ code: q.params.code, accountId: q.patient.id, profileId: prof.id, patientId: link?.patient_id ?? null, ip: q.ip }));
    pt.audit(q, 'patient_booking_cancel', { profile_id: prof.id, code: upper(q.params.code) }, q.patient.id, tc);
    return res;
  });
  pr.get('/api/patient/appointments/:code/ics', 'patient', (q) => {
    const pt = P(), tc = clinicCode(q.query.tenant_code), prof = pt.profileFromQ(q), link = pt.linkFor(prof.id, tc);
    const a = pt.callTenant(tc, (s) => s.pa_booking.appointment({ code: q.params.code, accountId: q.patient.id, profileId: prof.id, patientId: link?.patient_id ?? null }));
    return q.file(buildIcs(a, tc), 'text/calendar; charset=utf-8', `lich-hen-${a.code}.ics`, { inline: false });
  });

  // Số thứ tự hôm nay ở mọi phòng khám đã liên kết (chỉ hồ sơ đã liên kết mới có lượt khám).
  pr.get('/api/patient/queue', 'patient', (q) => {
    const pt = P(), prof = pt.profileFromQ(q);
    return pt.gather(prof.id, (s, l) => s.pa_booking.queue({ patientId: l.patient_id }));
  });
  pr.get('/api/patient/followups', 'patient', (q) => {
    const pt = P(), prof = pt.profileFromQ(q);
    return pt.gather(prof.id, (s, l) => s.pa_booking.followups({ patientId: l.patient_id }));
  });
}

module.exports = { name: 'patient_booking', migrate, routes, buildIcs };
