// Mô-đun nền tảng "patient_meds": thuốc đang dùng, thuốc tự khai, lời nhắc uống thuốc, đánh dấu đã uống, lịch .ics (Đợt 3, nhóm TH).
// Đơn thuốc do phòng khám giữ (dịch vụ ctx.services.pa_meds); nền tảng chỉ lưu thuốc tự khai và lời nhắc của chính người dùng, MÃ HÓA bằng khóa chủ (pctx.patient.enc).
// Id hồ sơ bệnh nhân ở phòng khám luôn lấy từ pa_links (pctx.patient.linkFor), không nhận từ trình duyệt. Xem docs/modules/pa_meds.md.
const runtime = require('../../core/runtime');
const legalFile = require('../../core/legal');
const W = require('../../modules/push/webpush');

const LG = (k, d) => { try { const v = legalFile.get().patient_app_meds?.[k]; return v === undefined || v === null ? d : v; } catch { return d; } };
const SAFETY = 'Không tự ý đổi liều. Hỏi bác sĩ, dược sĩ khi có thắc mắc.';
const RX_NOTICE = 'Ứng dụng chỉ hiển thị đơn đã kê và nhắc giờ uống; không bán thuốc kê đơn qua app.';
const SUGGEST = { 1: ['08:00'], 2: ['08:00', '20:00'], 3: ['07:00', '12:00', '19:00'], 4: ['07:00', '11:00', '15:00', '21:00'] };
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/, TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const pad = (n) => String(n).padStart(2, '0');
const localDate = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const addDays = (ymd, n) => { const d = new Date(ymd + 'T00:00:00'); d.setDate(d.getDate() + n); return localDate(d); };
const diffDays = (a, b) => Math.round((Date.parse(b + 'T00:00:00') - Date.parse(a + 'T00:00:00')) / 864e5);
const validDate = (s) => DATE_RE.test(String(s ?? '')) && localDate(new Date(s + 'T00:00:00')) === s;

// Gợi ý giờ uống theo số lần/ngày (người dùng sửa được). 5 lần trở lên: chia đều từ 07:00 đến 22:00.
function suggestTimes(n) {
  n = Math.round(Number(n)) || 1;
  if (SUGGEST[n]) return [...SUGGEST[n]];
  n = Math.min(8, Math.max(1, n));
  if (SUGGEST[n]) return [...SUGGEST[n]];
  const out = [];
  for (let i = 0; i < n; i++) { const m = Math.round(7 * 60 + (i * 15 * 60) / (n - 1)); out.push(`${pad(Math.floor(m / 60))}:${pad(m % 60)}`); }
  return out;
}

// ---------- Tệp .ics (RFC 5545) ----------
const icsEscape = (s) => String(s).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
// Gấp dòng: tối đa 75 octet UTF-8 mỗi dòng (không cắt giữa ký tự), dòng nối tiếp bắt đầu bằng một dấu cách.
function icsFold(line) {
  if (Buffer.byteLength(line, 'utf8') <= 75) return line;
  const out = [];
  let cur = '', bytes = 0, limit = 75;
  for (const ch of line) {
    const b = Buffer.byteLength(ch, 'utf8');
    if (bytes + b > limit) { out.push(cur); cur = ' '; bytes = 1; limit = 75; }
    cur += ch; bytes += b;
  }
  out.push(cur);
  return out.join('\r\n');
}
const icsStamp = (d) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
const icsDate = (ymd) => ymd.replace(/-/g, '');
// reminders: [{ id, name, times: ['08:00'], start_date, end_date }], opts: { names, now }
function buildIcs(reminders, { names = false, now = new Date() } = {}) {
  const L = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Phong kham//Nhac uong thuoc//VI', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'X-WR-CALNAME:Nhắc uống thuốc'];
  const stamp = icsStamp(now);
  for (const r of reminders) for (const t of r.times) {
    const hhmm = t.replace(':', '');
    const title = names && r.name ? `Uống thuốc: ${r.name}` : 'Đến giờ uống thuốc';
    L.push('BEGIN:VEVENT', `UID:med-${r.id}-${hhmm}@pa-meds`, `DTSTAMP:${stamp}`,
      `DTSTART:${icsDate(r.start_date)}T${hhmm}00`, 'DURATION:PT15M',   // giờ địa phương của thiết bị (không gắn múi giờ)
      `RRULE:FREQ=DAILY;UNTIL=${icsDate(r.end_date)}T235959`,
      `SUMMARY:${icsEscape(title)}`, `DESCRIPTION:${icsEscape(SAFETY)}`, 'TRANSP:TRANSPARENT',
      'BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${icsEscape('Đến giờ uống thuốc')}`, 'TRIGGER:PT0S', 'END:VALARM', 'END:VEVENT');
  }
  L.push('END:VCALENDAR');
  return L.map(icsFold).join('\r\n') + '\r\n';
}

function migrate(pdb) {
  pdb.exec(`
  -- Thuốc người dùng tự khai (không qua phòng khám). Tên, liều, ghi chú mã hóa bằng khóa chủ.
  CREATE TABLE IF NOT EXISTS pa_self_meds(
    id INTEGER PRIMARY KEY, profile_id INTEGER NOT NULL REFERENCES pa_profiles(id),
    name_enc TEXT NOT NULL, dose_enc TEXT, note_enc TEXT, active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP, updated_at TEXT);
  CREATE INDEX IF NOT EXISTS ix_pa_self_meds_profile ON pa_self_meds(profile_id);
  -- Lời nhắc uống thuốc. source rx: ref = '<MÃ PHÒNG KHÁM>:<id dòng thuốc trong đơn>'; source self: ref = id thuốc tự khai.
  CREATE TABLE IF NOT EXISTS pa_med_reminders(
    id INTEGER PRIMARY KEY, profile_id INTEGER NOT NULL REFERENCES pa_profiles(id),
    source TEXT NOT NULL, ref TEXT NOT NULL, name_enc TEXT NOT NULL, times TEXT NOT NULL,   -- times: JSON ["08:00","20:00"]
    start_date TEXT NOT NULL, end_date TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
  CREATE INDEX IF NOT EXISTS ix_pa_med_rem_profile ON pa_med_reminders(profile_id, active);
  CREATE TABLE IF NOT EXISTS pa_med_doses(
    reminder_id INTEGER NOT NULL REFERENCES pa_med_reminders(id), date TEXT NOT NULL, time TEXT NOT NULL, taken_at TEXT,
    PRIMARY KEY(reminder_id, date, time));
  -- AB-16: mỗi (lời nhắc, ngày, giờ) chỉ đẩy một lần. Không có khóa ngoại và không có dữ liệu cá nhân (xóa tài khoản không bị chặn; runDue dọn dòng cũ).
  CREATE TABLE IF NOT EXISTS pa_med_push(
    reminder_id INTEGER NOT NULL, date TEXT NOT NULL, time TEXT NOT NULL, sent_at TEXT NOT NULL, PRIMARY KEY(reminder_id, date, time));
  `);
  // AB-16: người dùng tắt / bật thông báo đẩy của từng lời nhắc (mặc định bật). Tắt đẩy không làm mất lời nhắc trong app.
  if (!pdb.all('PRAGMA table_info(pa_med_reminders)').some(c => c.name === 'push')) pdb.exec('ALTER TABLE pa_med_reminders ADD COLUMN push INTEGER NOT NULL DEFAULT 1');
}

// ---------- AB-16: đẩy đúng giờ uống ----------
// Giờ uống người dùng đặt là giờ Việt Nam (HH:mm). Tính theo UTC+7 từ mili giây nên không phụ thuộc múi giờ của tiến trình.
const VN_MS = 7 * 3600e3;
const vnNow = (ms) => { const d = new Date(ms + VN_MS); return { date: d.toISOString().slice(0, 10), minute: d.getUTCHours() * 60 + d.getUTCMinutes() }; };
const minuteOf = (hhmm) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
const PUSH_TITLE = 'Đến giờ uống thuốc', PUSH_BODY = 'Mở app để xem.';   // trung tính: không tên thuốc, không tên phòng khám
const PUSH_LATE_MIN = 30;   // shortcut: đến trễ quá 30 phút (máy chủ nghỉ) thì bỏ, không đẩy tin cũ; lời nhắc sát nửa đêm không sang ngày sau.

function routes(pr, pctx) {
  const { pdb, fail } = pctx;
  const P = pctx.patient;
  const { enc, dec } = P;
  const SELF_MAX = () => Math.max(1, Number(LG('self_med_max', 50)) || 50);
  const SPAN_MAX = () => Math.max(1, Number(LG('reminder_max_span_days', 365)) || 365);
  const REM_MAX = () => Math.max(1, Number(LG('reminder_max', 60)) || 60);

  const str = (v, max, field, label, required) => {
    const s = String(v ?? '').trim().replace(/[ \t]+/g, ' ');
    if (required && !s) fail(400, `${label} là bắt buộc`, { field });
    if (s.length > max) fail(400, `${label} tối đa ${max} ký tự`, { field });
    return s;
  };
  const selfView = (r) => ({ id: r.id, profile_id: r.profile_id, name: dec(r.name_enc), dose: dec(r.dose_enc), note: dec(r.note_enc), active: !!r.active, created_at: r.created_at, updated_at: r.updated_at });
  const remView = (r) => ({ id: r.id, profile_id: r.profile_id, source: r.source, ref: r.ref, name: dec(r.name_enc), times: JSON.parse(r.times), start_date: r.start_date, end_date: r.end_date, active: !!r.active, push: r.push !== 0, created_at: r.created_at });
  const ownSelf = (q, id) => {
    const r = pdb.get('SELECT * FROM pa_self_meds WHERE id = ?', Number(id));
    if (!r) fail(404, 'Không thấy thuốc tự khai');
    P.ownProfile(q, r.profile_id);   // 404 khi hồ sơ không thuộc tài khoản
    return r;
  };
  const ownReminder = (q, id) => {
    const r = pdb.get('SELECT * FROM pa_med_reminders WHERE id = ?', Number(id));
    if (!r) fail(404, 'Không thấy lời nhắc');
    P.ownProfile(q, r.profile_id);
    return r;
  };
  const dropReminder = (id) => { pdb.run('DELETE FROM pa_med_doses WHERE reminder_id = ?', id); pdb.run('DELETE FROM pa_med_push WHERE reminder_id = ?', id); pdb.run('DELETE FROM pa_med_reminders WHERE id = ?', id); };
  function cleanTimes(v) {
    if (!Array.isArray(v) || !v.length) fail(400, 'Chọn ít nhất một giờ uống', { field: 'times' });
    const t = [...new Set(v.map(x => String(x).trim()))];
    if (t.length > 8 || t.some(x => !TIME_RE.test(x))) fail(400, 'Giờ uống không hợp lệ (HH:mm, tối đa 8 giờ mỗi ngày)', { field: 'times' });
    return t.sort();
  }
  function cleanRange(start, end, minStart, maxEnd) {
    if (!validDate(start)) fail(400, 'Ngày bắt đầu không hợp lệ (YYYY-MM-DD)', { field: 'start_date' });
    if (!validDate(end)) fail(400, 'Ngày kết thúc không hợp lệ (YYYY-MM-DD)', { field: 'end_date' });
    if (end < start) fail(400, 'Ngày kết thúc phải sau ngày bắt đầu', { field: 'end_date' });
    if (diffDays(start, end) + 1 > SPAN_MAX()) fail(400, `Lời nhắc tối đa ${SPAN_MAX()} ngày`, { field: 'end_date' });
    if (minStart && start < minStart) fail(400, 'Ngày bắt đầu sớm hơn ngày bắt đầu của đơn thuốc', { field: 'start_date' });
    if (maxEnd && end > maxEnd) fail(400, 'Ngày kết thúc muộn hơn ngày hết thuốc theo đơn', { field: 'end_date' });
  }
  const dateQ = (q) => { const d = q.query.date; if (d === undefined || d === '') return localDate(); if (!validDate(d)) fail(400, 'Ngày không hợp lệ (YYYY-MM-DD)', { field: 'date' }); return d; };

  // ---------- AB-16: đẩy đúng giờ uống ----------
  // Gọi mỗi phút (xem cuối routes) hoặc trực tiếp khi kiểm thử: runDue({ now }) -> { due, sent, devices }. Mỗi (lời nhắc, ngày, giờ) đẩy tối đa một lần (khóa chính
  // pa_med_push, ghi TRƯỚC khi gọi nên hai vòng chạy chồng nhau không gửi trùng). Chỉ đẩy khi tài khoản có thiết bị đã bật thông báo, lời nhắc đang bật, đẩy đang bật, chưa đánh dấu đã uống.
  // Không xét giờ yên tĩnh: đây là giờ người dùng tự đặt (giờ yên tĩnh chỉ áp cho tin chăm sóc, patient_push.js). Không ghi hộp thư trong app (tránh tin đẩy thứ hai).
  const dec2 = (v) => { try { return pctx.PC.decrypt(v); } catch { return null; } };
  async function runDue({ now = Date.now() } = {}) {
    const ms = now instanceof Date ? now.getTime() : Number(now), { date, minute } = vnNow(ms);
    const late = Math.max(1, Number(LG('reminder_push_late_min', PUSH_LATE_MIN)) || PUSH_LATE_MIN);
    const out = { due: 0, sent: 0, devices: 0 };
    pdb.run('DELETE FROM pa_med_push WHERE date < ?', vnNow(ms - 3 * 864e5).date);
    pdb.run('DELETE FROM pa_med_push WHERE reminder_id NOT IN (SELECT id FROM pa_med_reminders)');
    const rows = pdb.all(`SELECT r.id, r.times, p.account_id FROM pa_med_reminders r JOIN pa_profiles p ON p.id = r.profile_id AND p.deleted_at IS NULL
      JOIN pa_accounts a ON a.id = p.account_id AND a.status = 'active'
      WHERE r.active = 1 AND r.push = 1 AND r.start_date <= ? AND r.end_date >= ?`, date, date);
    for (const r of rows) for (const t of JSON.parse(r.times)) {
      const m = minuteOf(t);
      if (m > minute || minute - m > late) continue;
      if (pdb.get('SELECT 1 x FROM pa_med_doses WHERE reminder_id = ? AND date = ? AND time = ? AND taken_at IS NOT NULL', r.id, date, t)) continue;
      const subs = pdb.all('SELECT * FROM pa_push_subs WHERE account_id = ?', r.account_id);
      if (!subs.length) continue;
      if (!pdb.run('INSERT OR IGNORE INTO pa_med_push(reminder_id, date, time, sent_at) VALUES (?,?,?,?)', r.id, date, t, new Date(ms).toISOString()).changes) continue;
      out.due++;
      const res = await W.mapLimit(subs, 10, async (row) => {
        const sub = { endpoint: dec2(row.endpoint_enc), p256dh: dec2(row.p256dh_enc), auth: dec2(row.auth_enc) };
        if (!sub.endpoint || !sub.p256dh || !sub.auth) return { ok: false };
        let x;
        try { x = await W.send(sub, { title: PUSH_TITLE, body: PUSH_BODY, url: '/app#med_reminders', tag: `med-${r.id}-${t.replace(':', '')}` }, { topic: `med${r.id}`, ttl: late * 60, local: W.allowLocal() }); }
        catch { return { ok: false }; }
        try { if (x.ok) pdb.run('UPDATE pa_push_subs SET last_ok_at = ?, fail_count = 0 WHERE id = ?', new Date(ms).toISOString(), row.id); else if (x.gone) pdb.run('DELETE FROM pa_push_subs WHERE id = ?', row.id); } catch { /* CSDL đã đóng */ }
        return x;
      });
      const ok = res.filter(x => x.ok).length;
      out.devices += ok; if (ok) out.sent++;
    }
    return out;
  }
  pctx.services.patients = Object.assign(pctx.services.patients || {}, { meds: { runDue } });
  if (process.env.SCHED_OFF !== '1') { let busy = false; const tick = () => { if (busy || !runtime.isLeader()) return; busy = true; runDue().catch(() => {}).finally(() => { busy = false; }); }; setTimeout(tick, 20e3).unref?.(); setInterval(tick, 60e3).unref?.(); }

  // Thuốc từ các phòng khám đã liên kết của hồ sơ (mỗi phòng khám một phần tử { tenant_code, tenant_name, enabled, prescriptions, items }).
  const clinicMeds = (q, profile, today) => P.gather(profile.id, (s, l) => s.pa_meds.current({ patientId: l.patient_id, accountId: q.patient.id, profileId: profile.id, today }));

  // ---------- Tổng hợp ----------
  pr.get('/api/patient/meds', 'patient', (q) => {
    const profile = P.profileFromQ(q), today = dateQ(q);
    const { items: clinics, errors } = clinicMeds(q, profile, today);
    const reminders = pdb.all('SELECT * FROM pa_med_reminders WHERE profile_id = ? ORDER BY active DESC, id', profile.id).map(remView);
    // Lời nhắc theo đơn: đơn bị hủy, dòng thuốc không còn trong đơn đang dùng -> tắt (chỉ khi phòng khám trả lời được và đang hiện đơn).
    for (const rem of reminders) {
      if (rem.source !== 'rx' || !rem.active) continue;
      const code = rem.ref.split(':')[0], c = clinics.find(x => x.tenant_code === code);
      if (!c || !c.enabled) continue;
      const known = c.prescriptions.some(rx => rx.items.some(i => `${code}:${i.id}` === rem.ref));
      if (!known) { pdb.run('UPDATE pa_med_reminders SET active = 0 WHERE id = ?', rem.id); rem.active = false; rem.stopped = 'Đơn thuốc không còn hiệu lực, lời nhắc đã tắt.'; }
    }
    const byRef = new Map(reminders.filter(r => r.source === 'rx').map(r => [r.ref, r]));
    const outClinics = clinics.map(c => ({
      tenant_code: c.tenant_code, tenant_name: c.tenant_name, enabled: c.enabled,
      items: (c.items || []).map(i => ({ ...i, ref: `${c.tenant_code}:${i.id}`, reminder_id: byRef.get(`${c.tenant_code}:${i.id}`)?.id ?? null })),
      prescriptions: c.prescriptions.map(rx => ({ id: rx.id, code: rx.code, issued_at: rx.issued_at, doctor_name: rx.doctor_name, status: rx.status, active: rx.active, items_count: rx.items.length,
        names: rx.items.map(i => i.name) })),
    }));
    const self = pdb.all('SELECT * FROM pa_self_meds WHERE profile_id = ? ORDER BY active DESC, id DESC', profile.id).map(selfView);
    const selfRem = new Map(reminders.filter(r => r.source === 'self').map(r => [r.ref, r]));
    return { profile_id: profile.id, as_of: today, clinics: outClinics, errors, self: self.map(m => ({ ...m, reminder_id: selfRem.get(String(m.id))?.id ?? null })), reminders,
      linked: P.links({ profileId: profile.id }).length, notice: SAFETY, rx_notice: RX_NOTICE };
  });

  pr.get('/api/patient/meds/rx/:code/:id', 'patient', (q) => {
    const profile = P.profileFromQ(q), code = String(q.params.code).toUpperCase();
    const link = P.linkFor(profile.id, code);
    if (!link) fail(404, 'Không thấy đơn thuốc');
    const rx = P.callTenant(code, (s) => s.pa_meds.prescription({ patientId: link.patient_id, id: q.params.id, accountId: q.patient.id, profileId: profile.id }));
    const rems = new Map(pdb.all("SELECT * FROM pa_med_reminders WHERE profile_id = ? AND source = 'rx'", profile.id).map(r => [r.ref, r.id]));
    return { ...rx, tenant_code: code, tenant_name: link.tenant_name, notice: SAFETY, rx_notice: RX_NOTICE,
      items: rx.items.map(i => ({ ...i, ref: `${code}:${i.id}`, reminder_id: rems.get(`${code}:${i.id}`) ?? null, suggested_times: suggestTimes(i.times_per_day || 1) })) };
  });

  // ---------- Thuốc tự khai ----------
  pr.post('/api/patient/meds/self', 'patient', (q) => {
    const profile = P.profileFromQ(q), b = q.body;
    const name = str(b.name, 120, 'name', 'Tên thuốc', true), dose = str(b.dose, 80, 'dose', 'Liều dùng'), note = str(b.note, 500, 'note', 'Ghi chú');
    if (pdb.get('SELECT COUNT(*) n FROM pa_self_meds WHERE profile_id = ?', profile.id).n >= SELF_MAX()) fail(409, `Tối đa ${SELF_MAX()} thuốc tự khai mỗi hồ sơ`);
    const id = pdb.run('INSERT INTO pa_self_meds(profile_id, name_enc, dose_enc, note_enc, active, created_at) VALUES (?,?,?,?,1,?)', profile.id, enc(name), enc(dose), enc(note), P.now()).id;
    P.audit(q, 'med_self_add', { profile_id: profile.id, id });
    return selfView(pdb.get('SELECT * FROM pa_self_meds WHERE id = ?', id));
  });
  pr.put('/api/patient/meds/self/:id', 'patient', (q) => {
    const r = ownSelf(q, q.params.id), b = q.body;
    const name = b.name !== undefined ? str(b.name, 120, 'name', 'Tên thuốc', true) : null;
    const dose = b.dose !== undefined ? str(b.dose, 80, 'dose', 'Liều dùng') : null;
    const note = b.note !== undefined ? str(b.note, 500, 'note', 'Ghi chú') : null;
    const active = b.active === undefined ? null : (b.active ? 1 : 0);
    pdb.run(`UPDATE pa_self_meds SET name_enc = COALESCE(?, name_enc), dose_enc = CASE WHEN ? THEN ? ELSE dose_enc END, note_enc = CASE WHEN ? THEN ? ELSE note_enc END,
      active = COALESCE(?, active), updated_at = ? WHERE id = ?`,
    name === null ? null : enc(name), dose === null ? 0 : 1, dose === null ? null : enc(dose), note === null ? 0 : 1, note === null ? null : enc(note), active, P.now(), r.id);
    if (name !== null) pdb.run("UPDATE pa_med_reminders SET name_enc = ? WHERE profile_id = ? AND source = 'self' AND ref = ?", enc(name), r.profile_id, String(r.id));
    if (active === 0) pdb.run("UPDATE pa_med_reminders SET active = 0 WHERE profile_id = ? AND source = 'self' AND ref = ?", r.profile_id, String(r.id));
    P.audit(q, 'med_self_update', { id: r.id });
    return selfView(pdb.get('SELECT * FROM pa_self_meds WHERE id = ?', r.id));
  });
  pr.post('/api/patient/meds/self/:id/delete', 'patient', (q) => {
    const r = ownSelf(q, q.params.id);
    for (const x of pdb.all("SELECT id FROM pa_med_reminders WHERE profile_id = ? AND source = 'self' AND ref = ?", r.profile_id, String(r.id))) dropReminder(x.id);
    pdb.run('DELETE FROM pa_self_meds WHERE id = ?', r.id);
    P.audit(q, 'med_self_delete', { id: r.id });
    return { ok: true };
  });

  // ---------- Lời nhắc ----------
  pr.post('/api/patient/meds/reminders', 'patient', (q) => {
    const profile = P.profileFromQ(q), b = q.body, today = localDate();
    if (b.source !== 'rx' && b.source !== 'self') fail(400, 'Nguồn thuốc phải là rx hoặc self', { field: 'source' });
    const ref = String(b.ref ?? '').trim();
    if (pdb.get('SELECT COUNT(*) n FROM pa_med_reminders WHERE profile_id = ?', profile.id).n >= REM_MAX()) fail(409, `Tối đa ${REM_MAX()} lời nhắc mỗi hồ sơ. Xóa bớt lời nhắc đã xong.`);
    let name, start, end, times, minStart = null, maxEnd = null;
    if (b.source === 'rx') {
      const m = ref.match(/^([A-Za-z0-9_-]{1,20}):(\d{1,12})$/);
      if (!m) fail(400, 'Mã thuốc theo đơn không hợp lệ', { field: 'ref' });
      const code = m[1].toUpperCase();
      const link = P.linkFor(profile.id, code);
      if (!link) fail(404, 'Không thấy thuốc theo đơn');
      const cur = P.callTenant(code, (s) => s.pa_meds.current({ patientId: link.patient_id, accountId: q.patient.id, profileId: profile.id, today }));
      const it = cur.items.find(i => i.id === Number(m[2]));
      if (!it) fail(404, 'Thuốc này không còn trong đơn đang dùng');
      name = it.strength && !String(it.name).includes(it.strength) ? `${it.name} ${it.strength}` : it.name;
      minStart = it.start_date; maxEnd = it.end_date;
      start = b.start_date ?? (it.start_date > today ? it.start_date : today);
      end = b.end_date ?? it.end_date;
      times = b.times === undefined ? suggestTimes(it.times_per_day || 1) : cleanTimes(b.times);
      b.ref = `${code}:${it.id}`;
    } else {
      const sm = pdb.get('SELECT * FROM pa_self_meds WHERE id = ? AND profile_id = ?', Number(ref), profile.id);
      if (!sm) fail(404, 'Không thấy thuốc tự khai');
      name = dec(sm.name_enc);
      start = b.start_date ?? today;
      end = b.end_date ?? addDays(start, 29);
      times = b.times === undefined ? suggestTimes(1) : cleanTimes(b.times);
      b.ref = String(sm.id);
    }
    if (pdb.get('SELECT 1 FROM pa_med_reminders WHERE profile_id = ? AND source = ? AND ref = ? AND active = 1', profile.id, b.source, b.ref)) fail(409, 'Thuốc này đã có lời nhắc. Hãy sửa lời nhắc hiện có.');
    cleanRange(start, end, minStart, maxEnd);
    const id = pdb.run('INSERT INTO pa_med_reminders(profile_id, source, ref, name_enc, times, start_date, end_date, active, push, created_at) VALUES (?,?,?,?,?,?,?,1,?,?)',
      profile.id, b.source, b.ref, enc(name), JSON.stringify(times), start, end, b.push === false || b.push === 0 ? 0 : 1, P.now()).id;
    P.audit(q, 'med_reminder_add', { profile_id: profile.id, id, source: b.source });
    return remView(pdb.get('SELECT * FROM pa_med_reminders WHERE id = ?', id));
  });
  pr.put('/api/patient/meds/reminders/:id', 'patient', (q) => {
    const r = ownReminder(q, q.params.id), b = q.body;
    const times = b.times === undefined ? JSON.parse(r.times) : cleanTimes(b.times);
    const start = b.start_date ?? r.start_date, end = b.end_date ?? r.end_date;
    cleanRange(start, end);
    pdb.run('UPDATE pa_med_reminders SET times = ?, start_date = ?, end_date = ?, active = ?, push = ? WHERE id = ?', JSON.stringify(times), start, end, b.active === undefined ? r.active : (b.active ? 1 : 0),
      b.push === undefined ? r.push : (b.push ? 1 : 0), r.id);
    pdb.run('DELETE FROM pa_med_doses WHERE reminder_id = ? AND (date < ? OR date > ?)', r.id, start, end);
    P.audit(q, 'med_reminder_update', { id: r.id });
    return remView(pdb.get('SELECT * FROM pa_med_reminders WHERE id = ?', r.id));
  });
  pr.post('/api/patient/meds/reminders/:id/delete', 'patient', (q) => {
    const r = ownReminder(q, q.params.id);
    dropReminder(r.id);
    P.audit(q, 'med_reminder_delete', { id: r.id });
    return { ok: true };
  });

  // ---------- Hôm nay cần uống, đánh dấu đã uống ----------
  pr.get('/api/patient/meds/today', 'patient', (q) => {
    const profile = P.profileFromQ(q), date = dateQ(q);
    const rems = pdb.all('SELECT * FROM pa_med_reminders WHERE profile_id = ? AND active = 1 AND start_date <= ? AND end_date >= ?', profile.id, date, date).map(remView);
    const taken = new Map(pdb.all(`SELECT d.* FROM pa_med_doses d JOIN pa_med_reminders r ON r.id = d.reminder_id WHERE r.profile_id = ? AND d.date = ?`, profile.id, date).map(d => [`${d.reminder_id}|${d.time}`, d.taken_at]));
    const doses = rems.flatMap(r => r.times.map(time => ({ reminder_id: r.id, name: r.name, source: r.source, time, date, taken: !!taken.get(`${r.id}|${time}`), taken_at: taken.get(`${r.id}|${time}`) ?? null })))
      .sort((a, b) => a.time.localeCompare(b.time) || a.name.localeCompare(b.name));
    return { profile_id: profile.id, date, doses, total: doses.length, taken: doses.filter(d => d.taken).length, notice: SAFETY };
  });
  pr.post('/api/patient/meds/doses', 'patient', (q) => {
    const b = q.body, r = ownReminder(q, b.reminder_id);
    if (!validDate(b.date)) fail(400, 'Ngày không hợp lệ (YYYY-MM-DD)', { field: 'date' });
    if (b.date < r.start_date || b.date > r.end_date) fail(400, 'Ngày này nằm ngoài thời gian nhắc', { field: 'date' });
    if (!JSON.parse(r.times).includes(String(b.time))) fail(400, 'Giờ này không có trong lời nhắc', { field: 'time' });
    if (b.taken === false) { pdb.run('DELETE FROM pa_med_doses WHERE reminder_id = ? AND date = ? AND time = ?', r.id, b.date, b.time); return { ok: true, taken: false, taken_at: null }; }
    const at = P.now();
    pdb.run('INSERT INTO pa_med_doses(reminder_id, date, time, taken_at) VALUES (?,?,?,?) ON CONFLICT(reminder_id, date, time) DO UPDATE SET taken_at = excluded.taken_at', r.id, b.date, b.time, at);
    return { ok: true, taken: true, taken_at: at };
  });

  // ---------- Lịch .ics ----------
  // names=1: ghi tên thuốc vào tiêu đề sự kiện (mặc định KHÔNG, vì lịch điện thoại thường đồng bộ lên đám mây/chia sẻ).
  pr.get('/api/patient/meds/reminders.ics', 'patient', (q) => {
    const profile = P.profileFromQ(q), today = localDate();
    const rows = pdb.all('SELECT * FROM pa_med_reminders WHERE profile_id = ? AND active = 1 AND end_date >= ? ORDER BY id', profile.id, today).map(remView)
      .map(r => ({ ...r, start_date: r.start_date < today ? today : r.start_date }));
    if (!rows.length) fail(404, 'Chưa có lời nhắc nào còn hiệu lực để tải về lịch');
    P.audit(q, 'med_ics', { profile_id: profile.id, reminders: rows.length, names: q.query.names === '1' });
    return q.file(buildIcs(rows, { names: q.query.names === '1' }), 'text/calendar; charset=utf-8', 'nhac-uong-thuoc.ics', { inline: false });
  });
}

module.exports = { name: 'patient_meds', migrate, routes, suggestTimes, buildIcs, icsFold };
