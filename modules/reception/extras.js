'use strict';
// Tiếp đón, phần mở rộng (giai đoạn 5-7 và mã QR): kiosk, màn hình TV, theo dõi số qua QR, đọc QR CCCD,
// gọi lại bỏ hẹn, báo cáo, nhập/xuất hồ sơ. Các hàm dùng chung với reception.js được truyền vào qua `h`.
const runtime = require('../../core/runtime');
const crypto = require('node:crypto');
const { parseCccdQr } = require('./cccd');
const xlsx = require('./xlsx');

const sha256 = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
const KIOSK_SESSION_MS = 120e3;
const SOURCES = { counter: 'Quầy', online: 'Online', appointment: 'Lịch hẹn (quầy)', kiosk: 'Kiosk', app: 'App bệnh nhân', zalo: 'Zalo' };
const CB_RESULTS = { no_answer: 'Không nghe máy', rescheduled: 'Hẹn lại', refused: 'Từ chối' };
// Mã ICD-10 coi là bệnh nặng khi bỏ tái khám. CẦN bác sĩ/chuyên gia xác nhận; đổi bằng khóa pháp lý followup.severe_icd_prefixes.
const SEVERE_ICD = ['C', 'I20', 'I21', 'I22', 'I60', 'I61', 'I63', 'I64', 'J96', 'N17', 'N18', 'K70', 'K74'];

// "Nguyễn Văn An" -> "Nguyễn V. A." (chỉ giữ họ, các chữ sau viết tắt)
function maskName(name) {
  const w = String(name ?? '').trim().split(/\s+/).filter(Boolean);
  if (!w.length) return '';
  if (w.length === 1) return w[0].slice(0, 1) + '***';
  return [w[0], ...w.slice(1).map(x => x.slice(0, 1).toLocaleUpperCase('vi') + '.')].join(' ');
}

function maskPhone(phone) {
  const d = String(phone ?? '').replace(/\D/g, '');
  if (!d) return '';
  if (d.length <= 4) return '*'.repeat(d.length);
  if (d.length <= 7) return d.slice(0, 2) + '*'.repeat(d.length - 4) + d.slice(-2);
  return d.slice(0, 3) + '*'.repeat(d.length - 6) + d.slice(-3);
}

function migrate(db) {
  db.exec(`
  CREATE TABLE IF NOT EXISTS reception_visit_meta(      -- nguồn đăng ký và người tạo (báo cáo TD-27)
    visit_id INTEGER PRIMARY KEY, source TEXT NOT NULL DEFAULT 'counter',   -- counter | online | appointment | kiosk
    created_by INTEGER, branch_id INTEGER DEFAULT 1);
  CREATE TABLE IF NOT EXISTS reception_track(           -- mã theo dõi số thứ tự qua QR (TD-26): hết hạn cuối ngày
    token TEXT PRIMARY KEY, visit_id INTEGER NOT NULL UNIQUE, day TEXT NOT NULL, notified_at TEXT);
  CREATE TABLE IF NOT EXISTS reception_kiosks(
    id INTEGER PRIMARY KEY, name TEXT NOT NULL, token_hash TEXT UNIQUE NOT NULL, branch_id INTEGER DEFAULT 1, active INTEGER DEFAULT 1,
    paper_status TEXT DEFAULT 'ok',                      -- ok | out | error
    last_seen TEXT, created_by INTEGER, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
  CREATE TABLE IF NOT EXISTS reception_kiosk_alerts(    -- cảnh báo từ kiosk (hết giấy, lỗi máy in) hiện ở trang quản trị
    id INTEGER PRIMARY KEY, kiosk_id INTEGER NOT NULL, kind TEXT NOT NULL, note TEXT, at TEXT DEFAULT CURRENT_TIMESTAMP, resolved_at TEXT, resolved_by INTEGER);
  CREATE TABLE IF NOT EXISTS reception_tv_layouts(      -- bố cục màn hình TV theo khu vực (sảnh, tầng 2...)
    id INTEGER PRIMARY KEY, code TEXT UNIQUE NOT NULL, name TEXT NOT NULL, rooms TEXT, branch_id INTEGER,
    marquee TEXT, video_url TEXT, privacy TEXT NOT NULL DEFAULT 'number',   -- number: chỉ số | initials: tên viết tắt
    active INTEGER DEFAULT 1);
  CREATE TABLE IF NOT EXISTS reception_callbacks(       -- kết quả gọi lại bệnh nhân bỏ hẹn (TD-22)
    id INTEGER PRIMARY KEY, kind TEXT NOT NULL, appointment_id INTEGER, followup_id INTEGER, patient_id INTEGER NOT NULL,
    result TEXT NOT NULL, note TEXT, by_user INTEGER, at TEXT DEFAULT CURRENT_TIMESTAMP);
  CREATE INDEX IF NOT EXISTS ix_cb_appt ON reception_callbacks(appointment_id);
  CREATE INDEX IF NOT EXISTS ix_cb_fu ON reception_callbacks(followup_id);
  `);
}

function routes(r, ctx, h) {
  const { db, fail, C, RM } = h;
  const MGR = ['manager'], KIOSK_ADM = ['manager', 'tech_admin'], STAFF = ['receptionist', 'nurse', 'manager'];
  const sessions = runtime.tempMap('kiosk-session');   // phiên kiosk: token -> { kiosk_id, patient_ids, exp }. Nhiều tiến trình: dùng chung (core/runtime.js)
  const lastCall = () => db.get('SELECT c.id, c.room, c.kind, c.speech, rq.display_no FROM queue_calls c LEFT JOIN reception_queue rq ON rq.visit_id = c.visit_id WHERE c.day = ? ORDER BY c.id DESC LIMIT 1', h.today());
  const nowQ = () => ({ legal: ctx.legal.get(), user: null });   // ngữ cảnh không có người dùng: không lọc khu vực

  // ======================================================================
  // Mã QR (TD-02, TD-10, TD-11)
  r.get('/api/reception/qr', [...h.READ, 'technician'], (q) => {
    const text = String(q.query.text ?? '');
    if (!text || text.length > 200) fail(400, 'text: 1-200 ký tự');
    const svg = h.qrOf(text, Math.min(Math.max(Number(q.query.px) || 4, 2), 10));
    if (!svg) fail(400, 'Nội dung quá dài để tạo mã QR');
    return { text, svg };
  });
  r.get('/api/reception/patients/:id/qr', h.READ, (q) => {   // thẻ bệnh nhân: QR chứa mã BN
    const p = h.ownPatient(q, q.params.id); if (!p) fail(404, 'Không thấy bệnh nhân');
    q.audit('view', 'patient', p.id, { qr: true });
    return { text: 'BN:' + p.code, svg: h.qrOf('BN:' + p.code, 5), code: p.code };
  });
  r.get('/api/reception/appointments/:id/qr', h.READ_FULL, (q) => {
    const a = h.ownAppt(q, q.params.id);
    return { text: 'APPT:' + a.code, svg: h.qrOf('APPT:' + a.code, 5), code: a.code };
  });

  const apptLite = (a) => ({ id: a.id, code: a.code, start_at: a.start_at, status: a.status, patient_id: a.patient_id, source: a.source,
    patient_name: a.patient_id ? db.get('SELECT full_name FROM patients WHERE id = ?', a.patient_id)?.full_name : a.guest_name,
    doctor_name: db.get('SELECT full_name FROM users WHERE id = ?', a.doctor_id)?.full_name });
  const APPT_CODE = /^(\d{9}|[A-Z2-9]{8})$/;
  // Giải nghĩa một chuỗi quét được (QR hoặc đầu đọc mã vạch): lịch hẹn, bệnh nhân, lượt khám, CCCD.
  function resolveScan(q, textRaw) {
    const text = String(textRaw ?? '').trim();
    if (!text || text.length > 600) fail(400, 'Chuỗi quét trống hoặc quá dài');
    if (text.split('|').length >= 7 && /^\d{9,12}\|/.test(text)) {
      const res = cccdParse(q, text);
      return { type: 'cccd', ...res };
    }
    const up = text.toUpperCase();
    const ap = up.startsWith('APPT:') ? up.slice(5) : (APPT_CODE.test(up) ? up : null);
    if (ap) {
      const a = db.get('SELECT * FROM appointments WHERE code = ?', ap);
      if (!a) fail(404, 'Không thấy lịch hẹn với mã này');
      if (!h.inScope(q, a.branch_id)) fail(403, 'Lịch hẹn thuộc khu vực ngoài phạm vi của bạn');
      return { type: 'appointment', appointment: apptLite(a) };
    }
    const bn = up.startsWith('BN:') ? up.slice(3) : (/^BN\d{4,}$/.test(up) ? up : null);
    if (bn) {
      const p = h.getPatient(db.get('SELECT id FROM patients WHERE code = ?', bn)?.id);
      const main = p && h.resolve(p);
      if (!main) fail(404, 'Không thấy mã bệnh nhân');
      h.ownPatient(q, main.id);
      return { type: 'patient', patient: { id: main.id, code: main.code, full_name: main.full_name, dob: main.dob, gender: main.gender } };
    }
    const tok = /[?&]t=([A-Za-z0-9]{8,32})/.exec(text)?.[1];
    const vcode = up.startsWith('VISIT:') ? up.slice(6).split('|')[0] : null;
    if (tok || vcode) {
      const v = tok ? db.get('SELECT v.* FROM reception_track t JOIN visits v ON v.id = t.visit_id WHERE t.token = ?', tok) : db.get('SELECT * FROM visits WHERE code = ?', vcode);
      if (!v) fail(404, 'Không thấy lượt khám');
      if (!h.inScope(q, v.branch_id)) fail(403, 'Lượt khám thuộc khu vực ngoài phạm vi của bạn');
      const p = db.get('SELECT code, full_name FROM patients WHERE id = ?', v.patient_id), rq = db.get('SELECT display_no FROM reception_queue WHERE visit_id = ?', v.id);
      return { type: 'visit', visit: { id: v.id, code: v.code, room: v.room, status: v.status, display_no: rq?.display_no, patient_id: v.patient_id, patient_code: p?.code, full_name: p?.full_name } };
    }
    fail(404, 'Không nhận ra nội dung mã quét');
  }
  r.post('/api/reception/scan', [...STAFF, 'doctor'], (q) => {
    const res = resolveScan(q, q.body.text);
    q.audit('scan', res.type, res.appointment?.id ?? res.patient?.id ?? res.visit?.id ?? null, { type: res.type });   // không ghi nội dung quét (có thể là số CCCD)
    return res;
  });
  // Check-in bằng mã hẹn / QR (TD-11). Lịch đặt online chưa có hồ sơ: gửi kèm patient_id.
  r.post('/api/reception/checkin', h.RW, (q) => {
    const s = resolveScan(q, q.body.text ?? q.body.code);
    if (s.type !== 'appointment') fail(400, 'Mã quét không phải mã lịch hẹn');
    const a = db.get('SELECT * FROM appointments WHERE id = ?', s.appointment.id);
    return h.doCheckin(q, a, q.body, { via: 'qr' });
  });

  // ======================================================================
  // QR CCCD gắn chip (TD-03): "số CCCD|CMND cũ|họ tên|ngày sinh ddmmyyyy|giới tính|địa chỉ|ngày cấp ddmmyyyy"
  function cccdParse(q, text) {
    const res = parseCccdQr(text, { today: h.today(), checkId: h.checkId, genderOf: h.genderOf });
    if (res.ok) {
      const hash = C.blindHash(res.fields.id_number);
      const ex = db.get('SELECT id, code, full_name, dob, branch_id FROM patients WHERE national_id_hash = ? AND merged_into IS NULL AND deleted_at IS NULL', hash);
      res.existing = ex && h.inScope(q, ex.branch_id) ? { id: ex.id, code: ex.code, full_name: ex.full_name, dob: ex.dob } : null;
      res.duplicate_warning = ex ? `Số CCCD đã có ở hồ sơ ${ex.code}` : null;
    }
    return res;
  }
  r.post('/api/reception/cccd/parse', h.RW, (q) => {
    const res = cccdParse(q, q.body.text);
    q.audit('scan_cccd', 'patient', res.existing?.id ?? null, { ok: res.ok });
    return res;
  });

  // ======================================================================
  // TD-26: theo dõi số thứ tự qua QR (công khai, mã hết hạn cuối ngày)
  r.get('/api/public/track/:token', r.PUBLIC, (q) => {
    if (!h.rate('track:' + h.clientIp(q), 600)) fail(429, 'Bạn thao tác quá nhanh, vui lòng thử lại sau');
    const t = db.get('SELECT * FROM reception_track WHERE token = ?', String(q.params.token).slice(0, 40));
    if (!t) fail(404, 'Mã theo dõi không đúng');
    if (t.day !== h.today()) fail(410, 'Mã theo dõi đã hết hạn (chỉ dùng trong ngày khám)');
    const v = db.get('SELECT * FROM visits WHERE id = ?', t.visit_id);
    const items = h.orderedQueue(nowQ(), v.room, t.day, { noScope: true });
    const me = items.find(x => x.visit_id === v.id), room = items.filter(x => x.room === v.room);
    const calling = room.filter(x => x.display_state === 'called').map(x => x.display_no);
    const examining = room.filter(x => x.display_state === 'examining').map(x => x.display_no);
    h.sweepQueueNotify();
    const status = me?.display_state ?? (v.status === 'done' ? 'done' : v.status === 'cancelled' ? 'left' : 'waiting');
    return {
      clinic: h.clinicName(), display_no: me?.display_no ?? db.get('SELECT display_no FROM reception_queue WHERE visit_id = ?', v.id)?.display_no, room: v.room, status,
      current: calling[0] ?? examining[0] ?? null, ahead: status === 'waiting' ? Math.max(0, (me?.position ?? 1) - 1) : 0,
      est_wait_minutes: status === 'waiting' ? me?.est_wait_minutes ?? null : 0, expires_at: t.day + 'T23:59', updated_at: h.nowLocal(),
    };
  });

  // ======================================================================
  // TD-25: màn hình TV (công khai, không tên đầy đủ)
  const layoutView = (l) => ({ id: l.id, code: l.code, name: l.name, rooms: l.rooms ? JSON.parse(l.rooms) : [], branch_id: l.branch_id, marquee: l.marquee, video_url: l.video_url, privacy: l.privacy, active: !!l.active });
  r.get('/api/reception/tv-layouts', MGR, () => db.all('SELECT * FROM reception_tv_layouts ORDER BY code').map(layoutView));
  r.post('/api/reception/tv-layouts', MGR, (q) => {
    const b = q.body, code = String(b.code ?? '').trim().toUpperCase();
    if (!/^[A-Z0-9_-]{2,20}$/.test(code)) fail(400, 'code: 2-20 ký tự chữ/số/gạch', { field: 'code' });
    if (!String(b.name ?? '').trim()) fail(400, 'Thiếu tên bố cục', { field: 'name' });
    const privacy = b.privacy ?? 'number'; if (!['number', 'initials'].includes(privacy)) fail(400, 'privacy: number | initials', { field: 'privacy' });
    const rooms = Array.isArray(b.rooms) ? b.rooms.map(x => String(x).slice(0, 30)).slice(0, 50) : [];
    const video = b.video_url ? String(b.video_url) : null;
    if (video && !/^\/[\w./-]{1,200}$/.test(video)) fail(400, 'video_url: chỉ nhận đường dẫn trong cùng máy chủ (vd. /media/gioi-thieu.mp4)', { field: 'video_url' });
    const marquee = b.marquee ? String(b.marquee).slice(0, 300) : null;
    const branch = b.branch_id ? Number(b.branch_id) : null;
    if (branch && !h.inScope(q, branch)) fail(403, 'Chi nhánh ngoài phạm vi của bạn');
    db.run(`INSERT INTO reception_tv_layouts(code, name, rooms, branch_id, marquee, video_url, privacy, active) VALUES (?,?,?,?,?,?,?,?)
      ON CONFLICT(code) DO UPDATE SET name = excluded.name, rooms = excluded.rooms, branch_id = excluded.branch_id, marquee = excluded.marquee, video_url = excluded.video_url, privacy = excluded.privacy, active = excluded.active`,
      code, String(b.name).slice(0, 80), JSON.stringify(rooms), branch, marquee, video, privacy, b.active === false ? 0 : 1);
    q.audit('upsert', 'tv_layout', code, { privacy, rooms: rooms.length }); return layoutView(db.get('SELECT * FROM reception_tv_layouts WHERE code = ?', code));
  });
  r.get('/api/public/reception/display', r.PUBLIC, (q) => {
    if (!h.rate('display:' + h.clientIp(q), 6000)) fail(429, 'Quá nhiều yêu cầu');   // TV hỏi mỗi giây; nhiều TV sau cùng một IP
    const day = h.today();
    const lay = q.query.layout ? db.get('SELECT * FROM reception_tv_layouts WHERE code = ? AND active = 1', String(q.query.layout).toUpperCase().slice(0, 20)) : null;
    if (q.query.layout && !lay) fail(404, 'Không có bố cục màn hình này');
    const roomsWanted = lay?.rooms ? JSON.parse(lay.rooms) : null;
    let items = h.orderedQueue(nowQ(), q.query.room ?? null, day, { noScope: true });
    if (lay?.branch_id) items = items.filter(x => (x.branch_id ?? 1) === lay.branch_id);
    if (roomsWanted?.length) items = items.filter(x => roomsWanted.includes(x.room));
    const privacy = lay?.privacy ?? 'number', wd = h.weekday(day);
    const shown = (x) => ({ display_no: x.display_no, room: x.room, ...(privacy === 'initials' ? { name: maskName(x.full_name) } : {}) });
    const roomNames = [...new Set(items.map(x => x.room))].sort();
    const doctorOf = (room) => db.get("SELECT u.full_name FROM doctor_schedules s JOIN users u ON u.id = s.doctor_id WHERE s.room = ? AND s.active = 1 AND s.weekday = ? LIMIT 1", room, wd)?.full_name
      ?? db.get("SELECT u.full_name FROM visits v JOIN users u ON u.id = v.doctor_id WHERE v.room = ? AND substr(v.registered_at,1,10) = ? AND v.doctor_id IS NOT NULL ORDER BY v.id DESC LIMIT 1", room, day)?.full_name ?? null;
    const rooms = (roomsWanted?.length ? roomsWanted : roomNames).map(room => {
      const mine = items.filter(x => x.room === room);
      return { room, doctor: doctorOf(room),
        calling: mine.filter(x => x.display_state === 'called').map(shown),
        examining: mine.filter(x => x.display_state === 'examining').slice(0, 2).map(shown),
        next: mine.filter(x => x.display_state === 'waiting').slice(0, 5).map(shown) };
    });
    const calling = items.filter(x => x.display_state === 'called').map(x => ({ display_no: x.display_no, room: x.room, ...(privacy === 'initials' ? { name: maskName(x.full_name) } : {}) }));
    const next = items.filter(x => x.display_state === 'waiting').slice(0, 10).map(x => ({ display_no: x.display_no, room: x.room, ...(privacy === 'initials' ? { name: maskName(x.full_name) } : {}) }));
    const lc = lastCall();
    return { clinic: h.clinicName(), server_time: h.nowLocal(), layout: lay ? { code: lay.code, name: lay.name, marquee: lay.marquee, video_url: lay.video_url, privacy } : { privacy },
      rooms, calling, next, idle: !calling.length && !next.length && !items.some(x => x.display_state === 'examining'),
      latest_call: lc && (!roomsWanted?.length || roomsWanted.includes(lc.room)) ? { id: lc.id, display_no: lc.display_no, room: lc.room, kind: lc.kind } : null };
  });

  // ======================================================================
  // TD-13: kiosk tự lấy số
  const newKioskToken = () => 'K' + crypto.randomBytes(18).toString('base64url');
  const kioskView = (k) => ({ id: k.id, name: k.name, branch_id: k.branch_id, active: !!k.active, paper_status: k.paper_status, last_seen: k.last_seen,
    open_alerts: db.all('SELECT id, kind, note, at FROM reception_kiosk_alerts WHERE kiosk_id = ? AND resolved_at IS NULL ORDER BY id DESC', k.id) });
  r.get('/api/reception/kiosks', KIOSK_ADM, (q) => db.all('SELECT * FROM reception_kiosks ORDER BY id').filter(k => h.inScope(q, k.branch_id)).map(kioskView));
  r.post('/api/reception/kiosks', KIOSK_ADM, (q) => {
    const name = String(q.body.name ?? '').trim(); if (!name || name.length > 60) fail(400, 'name: bắt buộc, tối đa 60 ký tự', { field: 'name' });
    const branch = q.body.branch_id ? Number(q.body.branch_id) : (q.user.branch_id || 1);
    if (!db.get('SELECT 1 FROM branches WHERE id = ?', branch)) fail(400, 'branch_id không tồn tại', { field: 'branch_id' });
    if (!h.inScope(q, branch)) fail(403, 'Chi nhánh ngoài phạm vi của bạn');
    const token = newKioskToken();
    const { id } = db.run('INSERT INTO reception_kiosks(name, token_hash, branch_id, created_by) VALUES (?,?,?,?)', name, sha256(token), branch, q.user.id);
    q.audit('create', 'kiosk', id, { name, branch_id: branch });
    return { id, token, note: 'Mã kiosk chỉ hiện một lần. Mở /modules/queue_kiosk.html?k=<mã> trên máy kiosk.' };
  });
  r.put('/api/reception/kiosks/:id', KIOSK_ADM, (q) => {
    const k = db.get('SELECT * FROM reception_kiosks WHERE id = ?', Number(q.params.id)); if (!k) fail(404, 'Không thấy kiosk');
    if (!h.inScope(q, k.branch_id)) fail(403, 'Kiosk thuộc khu vực ngoài phạm vi của bạn');
    db.run('UPDATE reception_kiosks SET name = ?, active = ? WHERE id = ?', q.body.name ? String(q.body.name).slice(0, 60) : k.name, q.body.active == null ? k.active : (q.body.active ? 1 : 0), k.id);
    q.audit('update', 'kiosk', k.id, { active: q.body.active }); return { ok: true };
  });
  r.post('/api/reception/kiosks/:id/rotate', KIOSK_ADM, (q) => {   // đổi mã (mất máy, lộ mã)
    const k = db.get('SELECT * FROM reception_kiosks WHERE id = ?', Number(q.params.id)); if (!k) fail(404, 'Không thấy kiosk');
    if (!h.inScope(q, k.branch_id)) fail(403, 'Kiosk thuộc khu vực ngoài phạm vi của bạn');
    const token = newKioskToken();
    db.run('UPDATE reception_kiosks SET token_hash = ? WHERE id = ?', sha256(token), k.id);
    q.audit('rotate_token', 'kiosk', k.id); return { id: k.id, token };
  });
  r.get('/api/reception/kiosk-alerts', KIOSK_ADM, (q) => db.all(`SELECT a.*, k.name AS kiosk_name, k.branch_id FROM reception_kiosk_alerts a JOIN reception_kiosks k ON k.id = a.kiosk_id
    WHERE (? IS NULL OR a.resolved_at IS NULL) ORDER BY a.id DESC LIMIT 100`, q.query.open ? 1 : null).filter(a => h.inScope(q, a.branch_id)));
  r.post('/api/reception/kiosk-alerts/:id/resolve', KIOSK_ADM, (q) => {
    const a = db.get('SELECT a.*, k.branch_id FROM reception_kiosk_alerts a JOIN reception_kiosks k ON k.id = a.kiosk_id WHERE a.id = ?', Number(q.params.id)); if (!a) fail(404, 'Không thấy cảnh báo');
    if (!h.inScope(q, a.branch_id)) fail(403, 'Kiosk thuộc khu vực ngoài phạm vi của bạn');
    db.run('UPDATE reception_kiosk_alerts SET resolved_at = ?, resolved_by = ? WHERE id = ? AND resolved_at IS NULL', h.nowLocal(), q.user.id, a.id);
    if (!db.get('SELECT 1 FROM reception_kiosk_alerts WHERE kiosk_id = ? AND resolved_at IS NULL', a.kiosk_id)) db.run("UPDATE reception_kiosks SET paper_status = 'ok' WHERE id = ?", a.kiosk_id);
    q.audit('resolve', 'kiosk_alert', a.id); return { ok: true };
  });

  function parseAlertDetail(note) {
    try { const d = JSON.parse(note || '{}'); return d && typeof d === 'object' ? d : {}; } catch { return {}; }
  }
  function ensureLinkRequiredAlert(k, appt) {
    if (!appt?.id) return null;
    const open = db.all("SELECT id, note FROM reception_kiosk_alerts WHERE kind = 'link_required' AND resolved_at IS NULL");
    for (const row of open) {
      if (Number(parseAlertDetail(row.note).appointment_id) === Number(appt.id)) return row.id;
    }
    const at = h.nowLocal();
    const detail = {
      appointment_id: appt.id,
      appointment_code: appt.code,
      guest_name: appt.guest_name || '',
      guest_dob: appt.guest_dob || null,
      guest_phone_masked: maskPhone(appt.guest_phone),
      kiosk_id: k.id,
      kiosk_name: k.name,
      at,
    };
    const { id } = db.run(
      "INSERT INTO reception_kiosk_alerts(kiosk_id, kind, note, at) VALUES (?, 'link_required', ?, ?)",
      k.id, JSON.stringify(detail), at
    );
    return id;
  }
  function resolveLinkAlertsForAppt(apptId, userId, fallbackAlertId = null) {
    const now = h.nowLocal();
    const open = db.all("SELECT id, note FROM reception_kiosk_alerts WHERE kind = 'link_required' AND resolved_at IS NULL");
    for (const row of open) {
      if (row.id === fallbackAlertId || Number(parseAlertDetail(row.note).appointment_id) === Number(apptId)) {
        db.run('UPDATE reception_kiosk_alerts SET resolved_at = ?, resolved_by = ? WHERE id = ? AND resolved_at IS NULL', now, userId, row.id);
      }
    }
  }
  function suggestPatientsForAppt(q, appt) {
    const seen = new Map();
    const push = (row, reason) => {
      if (!row || seen.has(row.id) || !h.inScope(q, row.branch_id)) return;
      seen.set(row.id, {
        id: row.id,
        code: row.code,
        full_name: row.full_name,
        dob: row.dob,
        gender: row.gender,
        phone: row.phone,
        match_reason: reason,
      });
    };
    const ph = h.normPhone(appt.guest_phone);
    if (ph) {
      for (const p of db.all('SELECT id, code, full_name, dob, gender, phone, branch_id FROM patients WHERE phone_hash = ph_hash(?) AND merged_into IS NULL AND deleted_at IS NULL LIMIT 5', ph)) {
        push(p, 'phone');
      }
    }
    const nn = h.norm(appt.guest_name);
    if (nn) {
      for (const p of db.all('SELECT p.id, p.code, p.full_name, p.dob, p.gender, p.phone, p.branch_id FROM patients p JOIN patient_ext e ON e.patient_id = p.id WHERE e.name_norm = ? AND p.merged_into IS NULL AND p.deleted_at IS NULL LIMIT 5', nn)) {
        push(p, 'name');
      }
    }
    return [...seen.values()];
  }

  r.get('/api/reception/kiosk-link-alerts', h.RW, (q) => {
    const rows = db.all(`SELECT a.id, a.kiosk_id, a.note, a.at, k.name AS kiosk_name, k.branch_id AS kiosk_branch_id
      FROM reception_kiosk_alerts a
      JOIN reception_kiosks k ON k.id = a.kiosk_id
      WHERE a.kind = 'link_required' AND a.resolved_at IS NULL
      ORDER BY a.id DESC LIMIT 50`);
    const out = [];
    for (const row of rows) {
      const detail = parseAlertDetail(row.note);
      const apptId = Number(detail.appointment_id);
      if (!apptId) continue;
      const appt = db.get('SELECT id, code, branch_id, patient_id, guest_name, guest_phone, guest_dob, start_at, room, status FROM appointments WHERE id = ?', apptId);
      if (!appt || appt.patient_id) continue;
      if (!h.inScope(q, appt.branch_id ?? row.kiosk_branch_id)) continue;
      out.push({
        id: row.id,
        kiosk_id: row.kiosk_id,
        kiosk_name: row.kiosk_name,
        appointment_id: appt.id,
        appointment_code: appt.code,
        guest_name: appt.guest_name,
        guest_phone: appt.guest_phone,
        guest_phone_masked: detail.guest_phone_masked ?? maskPhone(appt.guest_phone),
        guest_dob: appt.guest_dob,
        start_at: appt.start_at,
        room: appt.room,
        status: appt.status,
        created_at: row.at,
        suggested_patients: suggestPatientsForAppt(q, appt),
      });
    }
    return out;
  });
  r.post('/api/reception/kiosk-link-alerts/:id/link', h.RW, (q) => {
    const a = db.get("SELECT a.*, k.branch_id AS kiosk_branch_id FROM reception_kiosk_alerts a JOIN reception_kiosks k ON k.id = a.kiosk_id WHERE a.id = ? AND a.kind = 'link_required'", Number(q.params.id));
    if (!a) fail(404, 'Không thấy cảnh báo liên kết');
    const detail = parseAlertDetail(a.note);
    const apptId = Number(detail.appointment_id);
    const appt = apptId ? db.get('SELECT * FROM appointments WHERE id = ?', apptId) : null;
    if (!appt) fail(404, 'Không thấy lịch hẹn');
    if (!h.inScope(q, appt.branch_id ?? a.kiosk_branch_id)) fail(403, 'Lịch hẹn thuộc khu vực ngoài phạm vi của bạn');
    const pid = Number(q.body?.patient_id);
    if (!pid || !Number.isInteger(pid)) fail(400, 'Thiếu patient_id hợp lệ', { field: 'patient_id' });
    const p = db.get('SELECT id, code, branch_id, merged_into, deleted_at FROM patients WHERE id = ?', pid);
    if (!p || p.deleted_at || p.merged_into) fail(404, 'Không thấy hồ sơ bệnh nhân hợp lệ');
    if (!h.inScope(q, p.branch_id)) fail(403, 'Hồ sơ bệnh nhân thuộc khu vực ngoài phạm vi của bạn');
    db.run('UPDATE appointments SET patient_id = ? WHERE id = ?', p.id, appt.id);
    resolveLinkAlertsForAppt(appt.id, q.user.id, a.id);
    q.audit('link_appointment', 'appointment', appt.id, { alert_id: a.id, patient_id: p.id, patient_code: p.code });
    return { ok: true, appointment_id: appt.id, patient_id: p.id, patient_code: p.code };
  });
  r.post('/api/reception/kiosk-link-alerts/:id/dismiss', h.RW, (q) => {
    const a = db.get("SELECT a.*, k.branch_id AS kiosk_branch_id FROM reception_kiosk_alerts a JOIN reception_kiosks k ON k.id = a.kiosk_id WHERE a.id = ? AND a.kind = 'link_required'", Number(q.params.id));
    if (!a) fail(404, 'Không thấy cảnh báo liên kết');
    if (!h.inScope(q, a.kiosk_branch_id)) fail(403, 'Cảnh báo thuộc khu vực ngoài phạm vi của bạn');
    db.run('UPDATE reception_kiosk_alerts SET resolved_at = ?, resolved_by = ? WHERE id = ? AND resolved_at IS NULL', h.nowLocal(), q.user.id, a.id);
    q.audit('dismiss', 'kiosk_link_alert', a.id);
    return { ok: true, id: a.id };
  });

  function kioskOf(q) {
    const k = String(q.body?.k ?? q.query?.k ?? '').slice(0, 60);
    if (!/^K[A-Za-z0-9_-]{20,40}$/.test(k)) fail(403, 'Kiosk chưa được cấp phép');
    const row = db.get('SELECT * FROM reception_kiosks WHERE token_hash = ? AND active = 1', sha256(k));
    if (!row) fail(403, 'Kiosk chưa được cấp phép hoặc đã bị tắt');
    if (!h.rate('kiosk:' + row.id, 600)) fail(429, 'Kiosk thao tác quá nhanh');
    db.run('UPDATE reception_kiosks SET last_seen = ? WHERE id = ?', h.nowLocal(), row.id);
    return row;
  }
  // Ngữ cảnh khi kiosk thao tác: không phải người dùng, gắn chi nhánh của kiosk, không có quyền đọc dữ liệu sức khỏe.
  const kioskCtx = (q, k) => ({ ...q, scope: null, user: { id: null, username: 'kiosk:' + k.name, roles: [], branch_id: k.branch_id || 1, perms: [], can: () => false, allowed: () => false },
    audit: (action, entity, id, detail) => q.audit(action, entity, id, { ...(detail && typeof detail === 'object' ? detail : {}), kiosk: k.id }) });
  const kioskSession = (q, k) => {
    const s = sessions.get(String(q.body.session ?? ''));
    if (!s || s.kiosk_id !== k.id) fail(401, 'Phiên đã hết, vui lòng bắt đầu lại', { expired: true });
    return s;
  };
  r.get('/api/public/kiosk/config', r.PUBLIC, (q) => {
    const k = kioskOf(q), now = h.nowLocal(), end = h.addMinutes(now, 15);
    const rooms = db.all('SELECT code, name, kind FROM reception_rooms WHERE active = 1 ORDER BY prefix').filter(x => !RM.roomBlocked(x.code, now, end));
    return { name: k.name, clinic: h.clinicName(), idle_seconds: 60, rooms, services: db.all("SELECT id, name FROM services WHERE active = 1 AND category = 'exam' ORDER BY name LIMIT 12"), paper_status: k.paper_status };
  });
  r.post('/api/public/kiosk/identify', r.PUBLIC, (q) => {
    const k = kioskOf(q);
    if (!h.rate('kioskid:' + k.id, 40, 10 * 60e3) || !h.rate('kioskidip:' + h.clientIp(q), 60, 10 * 60e3)) fail(429, 'Quá nhiều lần tra cứu, vui lòng ra quầy');
    const b = q.body || {};
    const rawCode = String(b.code ?? '').trim();
    const rawUp = rawCode.toUpperCase();
    const rawDigits = h.digits(rawCode);
    const apptIn = String(b.appointment_code ?? '').trim().toUpperCase().replace(/^APPT:/, '');
    const patIn = String(b.patient_code ?? '').trim().toUpperCase().replace(/^BN:/, '');
    const idn = h.digits(b.id_number), ph = h.normPhone(b.phone);
    const today = h.today();

    const findApptByCode = (code) => {
      if (!code) return null;
      return db.get("SELECT * FROM appointments WHERE code = ? AND status IN ('pending','confirmed')", code);
    };
    const findPatientByCode = (s) => {
      if (!s) return null;
      const up = String(s).trim().toUpperCase().replace(/^BN:/, '');
      const dg = h.digits(up);
      const candidates = [];
      if (/^BN\d{4,}$/.test(up)) candidates.push(up);
      else if (dg && dg.length >= 1 && dg.length <= 8 && dg === up) candidates.push('BN' + dg.padStart(6, '0'));
      for (const c of candidates) {
        const p = db.get('SELECT * FROM patients WHERE code = ? AND merged_into IS NULL AND deleted_at IS NULL', c);
        if (p) return p;
      }
      return null;
    };
    const candidateOfPatient = (p, i, apptRow = null) => {
      const a = apptRow || db.get("SELECT code, start_at, doctor_id FROM appointments WHERE patient_id = ? AND substr(start_at,1,10) = ? AND status IN ('pending','confirmed') ORDER BY start_at LIMIT 1", p.id, today);
      const card = db.all('SELECT * FROM patient_insurance WHERE patient_id = ? ORDER BY valid_to DESC', p.id).find(c => ['valid', 'expiring'].includes(h.cardStatusOf(c)));
      return {
        i, has_patient: true, name_masked: maskName(p.full_name), birth_year: h.dobInfo(p.dob)?.year ?? null, bhyt_valid: !!card,
        appointment: a ? { code: a.code, date: a.start_at.slice(0, 10), time: a.start_at.slice(11), today: a.start_at.slice(0, 10) === today, doctor: db.get('SELECT full_name FROM users WHERE id = ?', a.doctor_id)?.full_name ?? null } : null,
      };
    };

    let mode = null;
    let appt = null;
    let rows = [];

    if (apptIn && APPT_CODE.test(apptIn)) {
      mode = 'appointment'; appt = findApptByCode(apptIn);
    } else if (patIn) {
      mode = 'patient_code'; const p = findPatientByCode(patIn); if (p) rows = [p];
    } else if (rawCode) {
      const strippedUp = rawUp.replace(/^APPT:/, '');
      if (rawUp.startsWith('APPT:') || APPT_CODE.test(strippedUp)) {
        mode = 'appointment'; appt = findApptByCode(strippedUp);
        if (!appt && /^\d{9}$/.test(strippedUp)) {
          // 9 chữ số nhưng không khớp mã hẹn -> thử CMND cũ 9 số
          rows = db.all('SELECT * FROM patients WHERE national_id_hash = ? AND merged_into IS NULL AND deleted_at IS NULL LIMIT 3', C.blindHash(strippedUp));
          if (rows.length) mode = 'id_number';
        }
      } else if (rawUp.startsWith('BN:') || /^BN\d{4,}$/.test(rawUp)) {
        mode = 'patient_code'; const p = findPatientByCode(rawUp); if (p) rows = [p];
      } else if (rawDigits && rawDigits.length === 12) {
        mode = 'id_number'; rows = db.all('SELECT * FROM patients WHERE national_id_hash = ? AND merged_into IS NULL AND deleted_at IS NULL LIMIT 3', C.blindHash(rawDigits));
      } else if (h.normPhone(rawCode)) {
        mode = 'phone'; rows = db.all('SELECT * FROM patients WHERE phone_hash = ph_hash(?) AND merged_into IS NULL AND deleted_at IS NULL LIMIT 5', h.normPhone(rawCode));
      } else if (rawDigits && rawDigits.length >= 6 && rawDigits.length <= 8 && rawDigits === rawCode) {
        mode = 'patient_code'; const p = findPatientByCode(rawDigits); if (p) rows = [p];
      } else {
        fail(400, 'Nhập mã hẹn (9 số), mã bệnh nhân, CCCD hoặc số điện thoại');
      }
    } else if (idn && [9, 12].includes(idn.length)) {
      if (idn.length === 9) {
        appt = findApptByCode(idn);
        if (appt) mode = 'appointment';
      }
      if (!appt) {
        mode = 'id_number'; rows = db.all('SELECT * FROM patients WHERE national_id_hash = ? AND merged_into IS NULL AND deleted_at IS NULL LIMIT 3', C.blindHash(idn));
      }
    } else if (ph) {
      mode = 'phone'; rows = db.all('SELECT * FROM patients WHERE phone_hash = ph_hash(?) AND merged_into IS NULL AND deleted_at IS NULL LIMIT 5', ph);
    } else {
      fail(400, 'Nhập mã hẹn (9 số), mã bệnh nhân, CCCD hoặc số điện thoại');
    }

    if (mode === 'appointment' && appt) {
      const p = appt.patient_id ? db.get('SELECT * FROM patients WHERE id = ? AND merged_into IS NULL AND deleted_at IS NULL', appt.patient_id) : null;
      if (!p) ensureLinkRequiredAlert(k, appt);
      const session = crypto.randomBytes(16).toString('hex');
      sessions.set(session, { kiosk_id: k.id, patient_ids: [p ? p.id : null], appointment_ids: [appt.id], exp: Date.now() + KIOSK_SESSION_MS });
      db.run("INSERT INTO audit_log(action, entity, ip, detail) VALUES ('kiosk_identify','kiosk',?,?)", h.clientIp(q), JSON.stringify({ kiosk: k.id, by: 'appointment', matches: 1 }));
      const cand = p
        ? candidateOfPatient(p, 0, appt)
        : {
          i: 0, has_patient: false, name_masked: maskName(appt.guest_name || ''), birth_year: h.dobInfo(String(appt.guest_dob ?? ''))?.year ?? null, bhyt_valid: false,
          appointment: { code: appt.code, date: appt.start_at.slice(0, 10), time: appt.start_at.slice(11), today: appt.start_at.slice(0, 10) === today, doctor: db.get('SELECT full_name FROM users WHERE id = ?', appt.doctor_id)?.full_name ?? null },
        };
      return { found: true, session, by: 'appointment', expires_in: KIOSK_SESSION_MS / 1000, candidates: [cand] };
    }

    rows = rows.filter(p => !k.branch_id || true);   // kiosk phục vụ bệnh nhân của cả phòng khám; hồ sơ không bị lọc theo chi nhánh kiosk
    if (!rows.length) { db.run("INSERT INTO audit_log(action, entity, ip, detail) VALUES ('kiosk_identify_miss','kiosk',?,?)", h.clientIp(q), JSON.stringify({ kiosk: k.id })); return { found: false, options: ['desk', 'quick_form'] }; }
    const session = crypto.randomBytes(16).toString('hex');
    sessions.set(session, { kiosk_id: k.id, patient_ids: rows.map(p => p.id), exp: Date.now() + KIOSK_SESSION_MS });
    db.run("INSERT INTO audit_log(action, entity, ip, detail) VALUES ('kiosk_identify','kiosk',?,?)", h.clientIp(q), JSON.stringify({ kiosk: k.id, by: mode, matches: rows.length }));
    return { found: true, session, by: mode, expires_in: KIOSK_SESSION_MS / 1000, candidates: rows.map((p, i) => candidateOfPatient(p, i)) };
  });
  r.post('/api/public/kiosk/ticket', r.PUBLIC, (q) => {
    const k = kioskOf(q), s = kioskSession(q, k), kq = kioskCtx(q, k);
    const idx = Number(q.body.choice ?? 0);
    const pid = s.patient_ids?.[idx] ?? null;
    const apptId = s.appointment_ids?.[idx] ?? null;
    if (!pid && !apptId) fail(400, 'Chưa chọn bệnh nhân');
    if (apptId && !pid) {
      const unlinked = db.get('SELECT * FROM appointments WHERE id = ?', apptId);
      if (unlinked) ensureLinkRequiredAlert(k, unlinked);
      fail(409, 'Lịch hẹn chưa liên kết hồ sơ bệnh nhân. Vui lòng đến quầy tiếp đón để đối chiếu giấy tờ và check-in.', { desk: true });
    }
    const p = db.get('SELECT id, code FROM patients WHERE id = ?', pid);
    const room = String(q.body.room ?? '').trim();
    const payer = q.body.payer === 'bhyt' ? 'bhyt' : 'self';
    try {
      let out;
      const appt = q.body.use_appointment
        ? (apptId
          ? db.get("SELECT * FROM appointments WHERE id = ? AND status IN ('pending','confirmed')", apptId)
          : db.get("SELECT * FROM appointments WHERE patient_id = ? AND substr(start_at,1,10) = ? AND status IN ('pending','confirmed') ORDER BY start_at LIMIT 1", pid, h.today()))
        : null;
      if (appt) out = h.doCheckin(kq, appt, { payer }, { via: 'kiosk', source: 'kiosk' });
      else {
        if (!room || !db.get('SELECT 1 FROM reception_rooms WHERE code = ? AND active = 1', room)) fail(400, 'Chọn phòng khám/chuyên khoa');
        out = h.registerVisit(kq, { patient_id: pid, room, payer, service_id: q.body.service_id ?? null, origin: q.body.origin }, { source: 'kiosk' });
      }
      sessions.delete(String(q.body.session));
      // không trả tên, SĐT hay lý do khám: chỉ thông tin phiếu
      return { display_no: out.display_no, room: out.room, patients_ahead: out.patients_ahead, qr_svg: out.qr_svg, qr_url: out.qr_url, code: out.code, patient_code: p.code,
        timing_warning: out.timing_warning ?? null, issued_at: h.nowLocal() };
    } catch (e) {
      if (e.status === 409 && /đã đăng ký khám hôm nay/.test(e.message)) return { duplicate: true, error: 'Bạn đã lấy số hôm nay. Nếu cần hỗ trợ, vui lòng ra quầy.' };
      throw e;
    }
  });
  // Người chưa có hồ sơ: biểu mẫu rút gọn. Nghi trùng hoặc thiếu thông tin thì chuyển sang quầy.
  r.post('/api/public/kiosk/register', r.PUBLIC, (q) => {
    const k = kioskOf(q), kq = kioskCtx(q, k);
    if (!h.rate('kioskreg:' + k.id, 30, 10 * 60e3)) fail(429, 'Quá nhiều hồ sơ mới trong thời gian ngắn, vui lòng ra quầy');
    const b = q.body;
    if (!b.consent) fail(400, 'Cần đồng ý xử lý dữ liệu cá nhân để tạo hồ sơ', { field: 'consent' });
    let res;
    try { res = h.createPatient(kq, { full_name: b.full_name, dob: b.dob, gender: b.gender, phone: b.phone, id_number: b.id_number, id_type: b.id_type, consent: true, guardian_name: b.guardian_name, guardian_phone: b.guardian_phone, consent_given_by: 'Bệnh nhân tại kiosk' }, { source: 'kiosk', branch_id: k.branch_id || 1 }); }
    catch (e) { if (e.status === 400 || e.status === 409) return { created: false, desk: true, error: e.message }; throw e; }
    if (!res.created) return { created: false, desk: true, error: 'Hồ sơ có thể đã tồn tại, vui lòng đến quầy để được hỗ trợ.' };
    const session = crypto.randomBytes(16).toString('hex');
    sessions.set(session, { kiosk_id: k.id, patient_ids: [res.id], exp: Date.now() + KIOSK_SESSION_MS });
    return { created: true, session, expires_in: KIOSK_SESSION_MS / 1000, candidates: [{ i: 0, name_masked: maskName(h.titleCase(b.full_name)), birth_year: h.dobInfo(String(b.dob))?.year ?? null, bhyt_valid: false, appointment: null }] };
  });
  // Kiosk báo trạng thái máy in: hết giấy / lỗi -> cảnh báo ở trang quản trị
  r.post('/api/public/kiosk/report', r.PUBLIC, (q) => {
    const k = kioskOf(q), kind = String(q.body.kind ?? '');
    if (!['paper_out', 'printer_error', 'ok'].includes(kind)) fail(400, 'kind: paper_out | printer_error | ok');
    if (kind === 'ok') { db.run("UPDATE reception_kiosks SET paper_status = 'ok' WHERE id = ?", k.id); return { ok: true }; }
    db.run('UPDATE reception_kiosks SET paper_status = ? WHERE id = ?', kind === 'paper_out' ? 'out' : 'error', k.id);
    if (!db.get('SELECT 1 FROM reception_kiosk_alerts WHERE kiosk_id = ? AND kind = ? AND resolved_at IS NULL', k.id, kind))
      db.run('INSERT INTO reception_kiosk_alerts(kiosk_id, kind, note, at) VALUES (?,?,?,?)', k.id, kind, q.body.note ? String(q.body.note).slice(0, 200) : null, h.nowLocal());
    db.run("INSERT INTO audit_log(action, entity, entity_id, ip, detail) VALUES ('kiosk_alert','kiosk',?,?,?)", String(k.id), h.clientIp(q), JSON.stringify({ kind }));
    return { ok: true };
  });

  // ======================================================================
  // TD-22: bỏ hẹn, danh sách gọi lại, chỉ số
  r.post('/api/reception/noshow/sweep', MGR, (q) => {   // chạy tay (cron nền đã chạy mỗi 30 giây)
    const asOf = q.body.as_of ? String(q.body.as_of) : h.nowLocal();
    if (!h.isLocal(asOf)) fail(400, 'as_of: YYYY-MM-DDTHH:mm');
    const n = h.sweepNoShow(asOf); q.audit('noshow_sweep', 'appointment', null, { n, as_of: asOf }); return { changed: n };
  });
  const severePrefixes = (q) => q.legal.followup?.severe_icd_prefixes ?? SEVERE_ICD;
  const isSevere = (q, patientId, f) => {
    if (f?.severe) return true;
    const pre = severePrefixes(q);
    return db.all('SELECT diagnosis_icd FROM prescriptions WHERE patient_id = ? AND diagnosis_icd IS NOT NULL', patientId).some(x => pre.some(p => String(x.diagnosis_icd).toUpperCase().startsWith(String(p).toUpperCase())));
  };
  const lastCb = (col, id) => db.get(`SELECT result, note, at FROM reception_callbacks WHERE ${col} = ? ORDER BY id DESC LIMIT 1`, id);
  r.get('/api/reception/recall-list', ['receptionist', 'manager'], (q) => {
    const days = Math.min(Math.max(Number(q.query.days) || 30, 1), 365), from = h.addDays(h.today(), -days), sc = h.scopeSql(q, 'p.branch_id'), all = !!q.query.all;
    const lostDays = q.legal.followup?.lost_after_days ?? 30, flagAt = h.noShowFlagAt(q), items = [];
    for (const a of db.all(`SELECT a.*, p.full_name, p.code AS patient_code, p.phone AS ppone FROM appointments a JOIN patients p ON p.id = a.patient_id
        WHERE a.status = 'no_show' AND substr(a.start_at,1,10) >= ? AND ${sc.sql} ORDER BY a.start_at DESC LIMIT 500`, from, ...sc.params)) {
      const cb = lastCb('appointment_id', a.id);
      if (!all && cb && ['rescheduled', 'refused'].includes(cb.result)) continue;
      const ns = h.consecutiveNoShows(a.patient_id);
      items.push({ kind: 'noshow', ref_id: a.id, patient_id: a.patient_id, patient_code: a.patient_code, full_name: a.full_name, phone: db.get('SELECT phone FROM patients WHERE id = ?', a.patient_id)?.phone,
        due: a.start_at, reason: a.reason, reminders_sent: db.get("SELECT COUNT(*) n FROM reminders WHERE kind LIKE 'appointment%' AND ref_id = ? AND status = 'sent'", a.id).n,
        attempts: db.get('SELECT COUNT(*) n FROM reception_callbacks WHERE appointment_id = ?', a.id).n, last_result: cb?.result ?? null, last_note: cb?.note ?? null, last_call_at: cb?.at ?? null,
        consecutive_no_shows: ns, flag: ns >= flagAt ? 'phone_confirm_required' : null, severe: isSevere(q, a.patient_id, null) });
    }
    for (const f of db.all(`SELECT f.*, p.full_name, p.code AS patient_code FROM followups f JOIN patients p ON p.id = f.patient_id
        WHERE f.status = 'pending' AND f.due_date < ? AND f.due_date >= ? AND ${sc.sql} ORDER BY f.due_date LIMIT 500`, h.today(), from, ...sc.params)) {
      const cb = lastCb('followup_id', f.id);
      if (!all && cb && ['rescheduled', 'refused'].includes(cb.result)) continue;
      const ns = h.consecutiveNoShows(f.patient_id);
      items.push({ kind: 'followup', ref_id: f.id, patient_id: f.patient_id, patient_code: f.patient_code, full_name: f.full_name, phone: db.get('SELECT phone FROM patients WHERE id = ?', f.patient_id)?.phone,
        due: f.due_date, reason: f.note, lost: f.due_date < h.addDays(h.today(), -lostDays), reminders_sent: db.get("SELECT COUNT(*) n FROM reminders WHERE kind = 'followup' AND ref_id = ? AND status = 'sent'", f.id).n,
        attempts: db.get('SELECT COUNT(*) n FROM reception_callbacks WHERE followup_id = ?', f.id).n, last_result: cb?.result ?? null, last_note: cb?.note ?? null, last_call_at: cb?.at ?? null,
        consecutive_no_shows: ns, flag: ns >= flagAt ? 'phone_confirm_required' : null, severe: isSevere(q, f.patient_id, f) });
    }
    // bệnh nặng bỏ tái khám lên đầu; rồi bệnh nhân bị gắn cờ; rồi chưa từng gọi; rồi theo hạn cũ nhất
    items.sort((x, y) => (y.severe ? 1 : 0) - (x.severe ? 1 : 0) || (y.flag ? 1 : 0) - (x.flag ? 1 : 0) || (x.attempts ? 1 : 0) - (y.attempts ? 1 : 0) || String(x.due).localeCompare(String(y.due)));
    q.audit('list', 'recall', null, { n: items.length });
    return { results: CB_RESULTS, items };
  });
  r.post('/api/reception/callbacks', ['receptionist', 'manager'], (q) => {
    const b = q.body;
    if (!CB_RESULTS[b.result]) fail(400, 'result: ' + Object.keys(CB_RESULTS).join(' | '), { field: 'result' });
    if (b.note && String(b.note).length > 300) fail(400, 'note: tối đa 300 ký tự', { field: 'note' });
    let pid, kind;
    if (b.appointment_id) { const a = h.ownAppt(q, b.appointment_id); pid = a.patient_id; kind = 'noshow'; if (a.status !== 'no_show') fail(409, 'Lịch hẹn này không ở trạng thái vắng mặt'); }
    else if (b.followup_id) { const f = db.get('SELECT * FROM followups WHERE id = ?', Number(b.followup_id)); if (!f) fail(404, 'Không thấy lịch tái khám'); h.ownPatient(q, f.patient_id); pid = f.patient_id; kind = 'followup'; }
    else fail(400, 'Cần appointment_id hoặc followup_id');
    if (!pid) fail(409, 'Lịch hẹn chưa gắn hồ sơ bệnh nhân');
    const { id } = db.run('INSERT INTO reception_callbacks(kind, appointment_id, followup_id, patient_id, result, note, by_user) VALUES (?,?,?,?,?,?,?)', kind, b.appointment_id ? Number(b.appointment_id) : null, b.followup_id ? Number(b.followup_id) : null, pid, b.result, b.note ? String(b.note) : null, q.user.id);
    q.audit('callback', 'patient', pid, { kind, result: b.result, ref: b.appointment_id ?? b.followup_id }); return { id };
  });

  const rangeOf = (q, defDays = 30) => {
    const to = q.query.to ?? h.today(), from = q.query.from ?? h.addDays(to, -(defDays - 1));
    if (!h.isDate(from) || !h.isDate(to) || to < from) fail(400, 'from/to: YYYY-MM-DD, to không trước from');
    if ((new Date(to) - new Date(from)) / 86400e3 > 366) fail(400, 'Khoảng ngày tối đa 366 ngày');
    return { from, to };
  };
  const sendTable = (q, rows, base) => {
    const f = q.query.format;
    if (f === 'xlsx') return q.file(xlsx.build(rows, base.slice(0, 31)), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', base + '.xlsx');
    if (f === 'csv') return q.file(Buffer.from(xlsx.toCsv(rows), 'utf8'), 'text/csv; charset=utf-8', base + '.csv');
    return null;
  };
  const pct = (a, b) => (b ? Math.round(a * 1000 / b) / 10 : 0);
  r.get('/api/reception/noshow-stats', MGR, (q) => {
    const { from, to } = rangeOf(q), sc = h.scopeSql(q, 'a.branch_id', 'reports'), now = h.nowLocal();
    const rows = db.all(`SELECT a.status, a.doctor_id, a.room, a.source, substr(a.start_at,12,2) AS hr, u.full_name AS doctor FROM appointments a LEFT JOIN users u ON u.id = a.doctor_id
      WHERE substr(a.start_at,1,10) >= ? AND substr(a.start_at,1,10) <= ? AND a.start_at < ? AND a.status IN ('no_show','arrived','in_progress','done') AND ${sc.sql}`, from, to, now, ...sc.params);
    const group = (keyFn, label) => {
      const m = new Map();
      for (const x of rows) { const k = keyFn(x); const e = m.get(k) ?? { key: k, label: label(x, k), total: 0, no_show: 0 }; e.total++; if (x.status === 'no_show') e.no_show++; m.set(k, e); }
      return [...m.values()].map(e => ({ ...e, rate: pct(e.no_show, e.total) })).sort((a, b) => b.rate - a.rate || b.total - a.total);
    };
    const out = { from, to, total: rows.length, no_show: rows.filter(x => x.status === 'no_show').length,
      by_doctor: group(x => x.doctor_id, x => x.doctor ?? '(không rõ)'), by_room: group(x => x.room ?? '', (x, k) => k || '(chưa gán phòng)'),
      by_hour: group(x => x.hr, (x, k) => k + ':00'), by_channel: group(x => x.source ?? 'staff', (x, k) => ({ online: 'Online', staff: 'Quầy', followup: 'Tái khám' }[k] ?? k)) };
    out.rate = pct(out.no_show, out.total);
    const sp = h.scopeSql(q, 'p.branch_id');
    out.flagged = db.all(`SELECT DISTINCT p.id, p.code, p.full_name FROM patients p JOIN appointments a ON a.patient_id = p.id WHERE a.status = 'no_show' AND a.start_at >= ? AND ${sp.sql}`, h.addDays(to, -180), ...sp.params)
      .map(p => ({ ...p, consecutive: h.consecutiveNoShows(p.id) })).filter(p => p.consecutive >= h.noShowFlagAt(q));
    q.audit('view', 'report', 'noshow', { from, to });
    const sec = (title, list) => [[title, 'Tổng lịch', 'Vắng', 'Tỷ lệ bỏ hẹn (%)'], ...list.map(e => [e.label, e.total, e.no_show, e.rate]), []];
    const file = sendTable(q, [['Tỷ lệ bỏ hẹn', from + ' đến ' + to], [], ...sec('Theo bác sĩ', out.by_doctor), ...sec('Theo phòng/chuyên khoa', out.by_room), ...sec('Theo khung giờ', out.by_hour), ...sec('Theo kênh đặt', out.by_channel)], 'bo-hen-' + from + '_' + to);
    return file ?? out;
  });

  // ======================================================================
  // TD-27: báo cáo tiếp đón
  const minutesBetween = (a, b) => (h.parseTs(b) - h.parseTs(a)) / 60000;
  function buildReport(q) {
    const { from, to } = rangeOf(q, 7);
    const branch = q.query.branch_id ? Number(q.query.branch_id) : null, room = q.query.room || null;
    if (branch && !h.inScope(q, branch, 'reports')) fail(403, 'Chi nhánh ngoài phạm vi báo cáo của bạn');
    const sc = h.scopeSql(q, 'v.branch_id', 'reports');
    const V = db.all(`SELECT v.id, v.patient_id, v.registered_at, v.started_at, v.room, v.visit_type, COALESCE(m.source, 'counter') AS source, m.created_by, v.branch_id,
        (SELECT COUNT(*) FROM visits v2 WHERE v2.patient_id = v.patient_id AND v2.id < v.id) AS earlier
      FROM visits v LEFT JOIN reception_visit_meta m ON m.visit_id = v.id
      WHERE substr(v.registered_at,1,10) >= ? AND substr(v.registered_at,1,10) <= ? AND (? IS NULL OR v.branch_id = ?) AND (? IS NULL OR v.room = ?) AND ${sc.sql}`, from, to, branch, branch, room, room, ...sc.params);
    const byHour = Array.from({ length: 24 }, (_, i) => ({ hour: i, n: 0 })), byDay = new Map(), bySource = Object.fromEntries(Object.keys(SOURCES).map(k => [k, 0]));
    const waits = [], rec = new Map();
    for (const v of V) {
      byHour[+v.registered_at.slice(11, 13)].n++;
      const d = v.registered_at.slice(0, 10); byDay.set(d, (byDay.get(d) ?? 0) + 1);
      bySource[v.source] = (bySource[v.source] ?? 0) + 1;
      const w = v.started_at ? minutesBetween(v.registered_at, v.started_at) : null;
      const ok = w != null && w >= 0 && w < 600;
      if (ok) waits.push(w);
      const e = rec.get(v.created_by ?? 0) ?? { user_id: v.created_by, visits: 0, waits: [] }; e.visits++; if (ok) e.waits.push(w); rec.set(v.created_by ?? 0, e);
    }
    const avg = (a) => (a.length ? Math.round(a.reduce((s, x) => s + x, 0) / a.length * 10) / 10 : null);
    // tỷ lệ lấp đầy lịch bác sĩ: phút đã đặt / phút ca làm việc
    const days = []; for (let d = from; d <= to; d = h.addDays(d, 1)) days.push(d);
    const sdoc = h.scopeSql(q, 'u.branch_id');
    const doctors = db.all(`SELECT u.id, u.full_name, u.roles FROM users u WHERE u.active = 1 AND u.kind <> 'partner' AND ${sdoc.sql} AND (? IS NULL OR COALESCE(u.branch_id, 1) = ?)`, ...sdoc.params, branch, branch).filter(u => u.roles.split(',').includes('doctor'));
    const fill = doctors.map(d => {
      let cap = 0; for (const day of days) for (const sh of h.shiftsFor(q, d.id, day).shifts) cap += h.toMin(sh.e) - h.toMin(sh.s);
      const booked = db.get(`SELECT COALESCE(SUM(duration_min), 0) n FROM appointments WHERE doctor_id = ? AND substr(start_at,1,10) >= ? AND substr(start_at,1,10) <= ? AND status IN ('pending','confirmed','arrived','in_progress','done','no_show')`, d.id, from, to).n;
      return { doctor_id: d.id, doctor: d.full_name, booked_minutes: booked, capacity_minutes: cap, rate: pct(booked, cap) };
    });
    const sa = h.scopeSql(q, 'branch_id', 'reports');
    const ap = db.all(`SELECT status FROM appointments WHERE substr(start_at,1,10) >= ? AND substr(start_at,1,10) <= ? AND start_at < ? AND status IN ('no_show','arrived','in_progress','done') AND ${sa.sql}`, from, to, h.nowLocal(), ...sa.params);
    const nsN = ap.filter(x => x.status === 'no_show').length;
    const sp = h.scopeSql(q, 'p.branch_id', 'reports');
    const merges = db.get(`SELECT COUNT(*) n FROM patient_merges m JOIN patients p ON p.id = m.primary_id WHERE substr(m.at,1,10) >= ? AND substr(m.at,1,10) <= ? AND ${sp.sql}`, from, to, ...sp.params).n;
    const users = new Map(db.all('SELECT id, full_name, username FROM users').map(u => [u.id, u]));
    const firstVisits = new Set(V.filter(v => v.earlier === 0).map(v => v.patient_id));
    q.audit('view', 'report', 'reception', { from, to, branch, room });
    return {
      from, to, filters: { branch_id: branch, room }, sources: SOURCES,
      registrations: { total: V.length, by_hour: byHour, by_day: [...byDay].sort().map(([date, n]) => ({ date, n })), by_source: bySource },
      wait: { avg_minutes: avg(waits), samples: waits.length }, schedule_fill: fill,
      no_show: { total: ap.length, no_show: nsN, rate: pct(nsN, ap.length) },
      patients: { new: firstVisits.size, returning: new Set(V.filter(v => v.earlier > 0 && !firstVisits.has(v.patient_id)).map(v => v.patient_id)).size },
      merged_duplicates: merges,
      by_receptionist: [...rec.values()].map(e => ({ user_id: e.user_id, user: users.get(e.user_id)?.full_name ?? (e.user_id ? '#' + e.user_id : '(tự phục vụ/hệ thống)'), visits: e.visits, avg_wait_minutes: avg(e.waits) })).sort((a, b) => b.visits - a.visits),
    };
  }
  r.get('/api/reception/report', MGR, (q) => {
    const rep = buildReport(q);
    const rows = [['Báo cáo tiếp đón', rep.from + ' đến ' + rep.to], [],
      ['Lượt đăng ký', rep.registrations.total], ['Thời gian chờ trung bình (phút)', rep.wait.avg_minutes ?? ''], ['Tỷ lệ bỏ hẹn (%)', rep.no_show.rate],
      ['Bệnh nhân mới', rep.patients.new], ['Bệnh nhân cũ', rep.patients.returning], ['Hồ sơ trùng đã gộp', rep.merged_duplicates], [],
      ['Nguồn đăng ký', 'Số lượt'], ...Object.entries(rep.registrations.by_source).map(([k, n]) => [SOURCES[k] ?? k, n]), [],
      ['Ngày', 'Số lượt'], ...rep.registrations.by_day.map(x => [x.date, x.n]), [],
      ['Giờ', 'Số lượt'], ...rep.registrations.by_hour.filter(x => x.n).map(x => [x.hour + ':00', x.n]), [],
      ['Bác sĩ', 'Phút đã đặt', 'Phút ca làm việc', 'Tỷ lệ lấp đầy (%)'], ...rep.schedule_fill.map(x => [x.doctor, x.booked_minutes, x.capacity_minutes, x.rate]), [],
      ['Lễ tân', 'Số lượt', 'Chờ trung bình (phút)'], ...rep.by_receptionist.map(x => [x.user, x.visits, x.avg_wait_minutes ?? ''])];
    return sendTable(q, rows, 'bao-cao-tiep-don-' + rep.from + '_' + rep.to) ?? rep;
  });

  // ======================================================================
  // TD-28: nhập hồ sơ hàng loạt, xuất danh sách
  const HEAD = {
    full_name: ['ho ten', 'ho va ten', 'hoten', 'ten', 'full name', 'full_name', 'name'], dob: ['ngay sinh', 'nam sinh', 'ngay thang nam sinh', 'dob', 'sinh', 'date of birth'],
    gender: ['gioi tinh', 'gioi', 'gender', 'sex'], phone: ['sdt', 'so dien thoai', 'dien thoai', 'phone', 'mobile', 'so dt'],
    address: ['dia chi', 'address'], id_number: ['cccd', 'cmnd', 'so cccd', 'so giay to', 'cmt', 'id number', 'id_number', 'so cmnd'], id_type: ['loai giay to', 'id type', 'id_type'],
    email: ['email', 'thu dien tu'], guardian_name: ['nguoi giam ho', 'giam ho', 'guardian name', 'guardian_name'], guardian_phone: ['sdt giam ho', 'sdt nguoi giam ho', 'guardian phone', 'guardian_phone'],
    guardian_relation: ['quan he', 'quan he giam ho', 'guardian relation'], allergy: ['di ung', 'allergy'], ethnicity: ['dan toc', 'ethnicity'], occupation: ['nghe nghiep', 'occupation'],
    consent: ['dong y', 'dong y xu ly du lieu', 'consent'],
  };
  const TEMPLATE = [['Họ tên', 'Ngày sinh', 'Giới tính', 'SĐT', 'Địa chỉ', 'Số giấy tờ', 'Loại giấy tờ', 'Dị ứng', 'Người giám hộ', 'SĐT giám hộ', 'Đồng ý'], ['Nguyễn Văn An', '20/05/1990', 'Nam', '0901234567', '12 Lê Lợi, Q1', '', '', '', '', '', 'có']];
  const headIndex = (row) => { const m = {}; row.forEach((c, i) => { const n = h.norm(c).replace(/[^a-z0-9_ ]/g, ''); for (const [k, al] of Object.entries(HEAD)) if (m[k] == null && al.includes(n)) m[k] = i; }); return m; };
  function parseDob(v) {
    const s = String(v ?? '').trim(); if (!s) return null;
    let m;
    if (/^\d{4}$/.test(s)) return s;
    if ((m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s))) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
    if ((m = /^(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{4})$/.exec(s))) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
    if (/^\d{5}(\.\d+)?$/.test(s) && +s > 1000 && +s < 80000) return new Date(Date.UTC(1899, 11, 30) + Math.floor(+s) * 86400e3).toISOString().slice(0, 10);   // số ngày kiểu Excel
    return s;   // để kiểm tra hợp lệ báo lỗi
  }
  const yes = (v) => ['1', 'x', 'co', 'yes', 'true', 'y', 'dong y'].includes(h.norm(v));
  function rowToBody(cells, idx) {
    const g = (k) => (idx[k] == null ? '' : String(cells[idx[k]] ?? '').trim());
    let phone = g('phone').replace(/[\s.\-()]/g, ''); if (/^[35789]\d{8}$/.test(phone)) phone = '0' + phone;   // Excel làm mất số 0 đầu
    let gphone = g('guardian_phone').replace(/[\s.\-()]/g, ''); if (/^[35789]\d{8}$/.test(gphone)) gphone = '0' + gphone;
    let idn = g('id_number').replace(/\s/g, ''); if (/^\d{11}$/.test(idn)) idn = '0' + idn;
    let idType = h.norm(g('id_type')); idType = idType.includes('cmnd') ? 'cmnd' : idType.includes('ho chieu') || idType.includes('passport') ? 'passport' : idType.includes('cccd') ? 'cccd' : (/^\d{12}$/.test(idn) ? 'cccd' : /^\d{9}$/.test(idn) ? 'cmnd' : idn ? 'passport' : '');
    return { full_name: g('full_name'), dob: parseDob(g('dob')), gender: g('gender'), phone, address: g('address'), email: g('email'), id_number: idn, id_type: idType || undefined,
      guardian_name: g('guardian_name'), guardian_phone: gphone, guardian_relation: g('guardian_relation'), allergy: g('allergy'), ethnicity: g('ethnicity'), occupation: g('occupation'), consent: yes(g('consent')) };
  }
  function loadRows(b) {
    if (b.format === 'xlsx') {
      if (typeof b.data !== 'string' || !b.data) fail(400, 'data: nội dung .xlsx dạng base64');
      try { return xlsx.read(Buffer.from(b.data, 'base64')); } catch (e) { fail(400, 'Không đọc được tệp .xlsx: ' + e.message); }
    }
    if (typeof b.data !== 'string' || !b.data.trim()) fail(400, 'data: thiếu nội dung CSV');
    return xlsx.parseCsv(b.data);
  }
  const MAX_IMPORT = 20000;
  r.post('/api/reception/patient-import', ['perm:reception.import_patients'], (q) => {
    const rows = loadRows(q.body);
    if (rows.length < 2) fail(400, 'Tệp cần có dòng tiêu đề và ít nhất một dòng dữ liệu');
    if (rows.length - 1 > MAX_IMPORT) fail(400, `Tối đa ${MAX_IMPORT} dòng mỗi lần nhập`);
    const idx = headIndex(rows[0]);
    if (idx.full_name == null || idx.dob == null) fail(400, 'Thiếu cột bắt buộc: Họ tên, Ngày sinh (xem tệp mẫu)');
    const dry = !!q.body.dry_run, seen = new Set(), results = [], threshold = q.legal.dedupe?.threshold ?? 60;
    const sp = (a) => { db.raw.exec(a); };
    const t0 = Date.now();
    if (!dry) sp('BEGIN IMMEDIATE');
    try {
      rows.slice(1).forEach((cells, n) => {
        const rowNo = n + 2;
        if (!cells.some(c => String(c ?? '').trim())) return;
        const body = rowToBody(cells, idx), data = cells.map(c => String(c ?? ''));
        const err = (message, field) => results.push({ row: rowNo, status: 'error', field, message, data });
        const hash = body.id_number ? C.blindHash(body.id_number.replace(/\s/g, '')) : null, nameKey = h.norm(body.full_name) + '|' + (h.normPhone(body.phone) ?? '');
        if ((hash && seen.has('i' + hash)) || (body.phone && h.normPhone(body.phone) && seen.has('n' + nameKey))) return results.push({ row: rowNo, status: 'duplicate', message: 'Trùng với một dòng trước đó trong tệp', data });
        if (dry) {   // kiểm tra không ghi: cùng luật với tạo hồ sơ
          const eff = { full_name: h.titleCase(body.full_name), dob: body.dob, gender: h.genderOf(body.gender), phone: h.normPhone(body.phone) ?? body.phone, guardian_name: body.guardian_name, guardian_phone: h.normPhone(body.guardian_phone) ?? body.guardian_phone, address: body.address };
          const idCheck = body.id_number ? h.checkId(body.id_type || 'cccd', body.id_number, eff.gender, eff.dob) : null;
          const { err: errs } = h.validatePatient(q, eff, { hasId: !!(idCheck && !idCheck.err) });
          const msgs = [...errs];
          if (idCheck?.err) msgs.push('id_number: ' + idCheck.err);
          msgs.push(...h.lenErr(body, ['full_name', 'phone', 'email', 'address', 'dob']));
          if (msgs.length) return err(msgs.join('; '), msgs[0].split(':')[0]);
          const dups = h.findDuplicates(eff, null, hash).filter(d => d.score >= threshold);
          if (dups.length) return results.push({ row: rowNo, status: 'duplicate', message: `Trùng hồ sơ ${dups[0].code} (${dups[0].reason})`, existing_code: dups[0].code, data });
          if (hash) seen.add('i' + hash); if (body.phone) seen.add('n' + nameKey);
          return results.push({ row: rowNo, status: 'ok', data });
        }
        sp('SAVEPOINT imp_row');
        try {
          const res = h.createPatient(q, body, { noConsent: true, source: 'import', inTx: true });
          if (!res.created) { sp('ROLLBACK TO imp_row'); sp('RELEASE imp_row'); return results.push({ row: rowNo, status: 'duplicate', message: `Trùng hồ sơ ${res.duplicates[0].code} (${res.duplicates[0].reason}), không ghi đè`, existing_code: res.duplicates[0].code, data }); }
          sp('RELEASE imp_row');
          if (hash) seen.add('i' + hash); if (body.phone) seen.add('n' + nameKey);
          results.push({ row: rowNo, status: 'created', code: res.code, data });
        } catch (e) {
          sp('ROLLBACK TO imp_row'); sp('RELEASE imp_row');
          if (!e.status) throw e;
          const m = /^Dữ liệu chưa hợp lệ: /.test(e.message) ? e.message.replace(/^Dữ liệu chưa hợp lệ: /, '') : e.message;
          results.push({ row: rowNo, status: e.status === 409 ? 'duplicate' : 'error', field: m.split(':')[0].length < 25 ? m.split(':')[0] : undefined, message: m, data });
        }
      });
      if (!dry) sp('COMMIT');
    } catch (e) { if (!dry) { try { sp('ROLLBACK'); } catch { /* đã đóng */ } } throw e; }
    const count = (s) => results.filter(x => x.status === s).length;
    const bad = results.filter(x => x.status !== 'created' && x.status !== 'ok');
    const errorCsv = bad.length ? xlsx.toCsv([[...rows[0], 'dong', 'trang_thai', 'ly_do'], ...bad.map(x => [...x.data, x.row, x.status === 'duplicate' ? 'trung' : 'loi', x.message])]) : null;
    q.audit(dry ? 'import_check' : 'import', 'patient', null, { rows: results.length, created: count('created'), duplicates: count('duplicate'), errors: count('error'), elapsed_ms: Date.now() - t0 });
    return { dry_run: dry, total: results.length, created: count('created'), ok: count('ok'), duplicates: count('duplicate'), errors: count('error'), problems: bad.map(({ data, ...x }) => x).slice(0, 500), error_csv: errorCsv, elapsed_ms: Date.now() - t0 };
  }, { maxBody: 15e6 });
  r.get('/api/reception/patient-import/template', ['perm:reception.import_patients'], (q) => sendTable({ ...q, query: { format: q.query.format === 'csv' ? 'csv' : 'xlsx' }, file: q.file }, TEMPLATE, 'mau-nhap-benh-nhan'));

  r.get('/api/reception/patient-export', ['perm:reception.export_patients'], (q) => {
    const purpose = q.query.purpose;
    if (!['care', 'other'].includes(purpose)) fail(400, 'purpose: care (chăm sóc khách hàng) | other', { field: 'purpose' });
    const reason = String(q.query.reason ?? '').trim();
    if (reason.length < 3) fail(400, 'reason: bắt buộc nêu mục đích/lý do xuất danh sách', { field: 'reason' });
    const sc = h.scopeSql(q, 'p.branch_id'), conds = ['p.deleted_at IS NULL', 'p.merged_into IS NULL', sc.sql], ps = [...sc.params];
    if (purpose === 'care') conds.push('p.marketing_consent = 1');   // chăm sóc/tiếp thị: chỉ người đã đồng ý nhận tin
    if (q.query.gender) { conds.push('p.gender = ?'); ps.push(String(q.query.gender)); }
    if (q.query.from) { conds.push('substr(p.created_at,1,10) >= ?'); ps.push(String(q.query.from)); }
    if (q.query.to) { conds.push('substr(p.created_at,1,10) <= ?'); ps.push(String(q.query.to)); }
    if (q.query.q) { conds.push("(p.full_name LIKE ? ESCAPE '\\' OR p.code LIKE ? ESCAPE '\\')"); const t = '%' + String(q.query.q).replace(/[\\%_]/g, c => '\\' + c) + '%'; ps.push(t, t); }
    const list = db.all(`SELECT p.code, p.full_name, p.dob, p.gender, p.phone, p.address, p.created_at, p.marketing_consent FROM patients p WHERE ${conds.join(' AND ')} ORDER BY p.id LIMIT 50001`, ...ps);
    if (list.length > 50000) fail(400, 'Quá 50.000 hồ sơ: thu hẹp bộ lọc');
    q.audit('export_patients', 'patient', null, { count: list.length, purpose, reason: reason.slice(0, 200), filters: { gender: q.query.gender ?? null, from: q.query.from ?? null, to: q.query.to ?? null, has_q: !!q.query.q } });
    const rows = [['Mã BN', 'Họ tên', 'Năm/ngày sinh', 'Giới tính', 'SĐT', 'Địa chỉ', 'Ngày tạo', 'Đồng ý nhận tin'], ...list.map(p => [p.code, p.full_name, p.dob, p.gender, p.phone, p.address, p.created_at, p.marketing_consent ? 'có' : 'không'])];
    return sendTable({ ...q, query: { format: q.query.format === 'csv' ? 'csv' : 'xlsx' }, file: q.file }, rows, 'danh-sach-benh-nhan');
  });
}

module.exports = { migrate, routes, maskName };
