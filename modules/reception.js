'use strict';
// Module Tiếp đón & Lịch (reception): hồ sơ bệnh nhân, đăng ký khám, lịch hẹn, hàng chờ, tái khám.
// Sở hữu bảng dùng chung: patients, visits. Bảng riêng: patient_ext, patient_insurance, patient_consents,
// patient_merges, reception_rooms, reception_queue, queue_calls, doctor_schedules, doctor_leaves,
// appointments, waitlist, followups, reminders.
// Tích hợp ngoài (cổng BHYT, SMS/Zalo) chỉ là adapter `mock`: cần đăng ký với nhà cung cấp/cơ quan trước khi dùng thật.
const runtime = require('../core/runtime');
const crypto = require('node:crypto');
const { svg: qrSvg } = require('../core/qr');
const PA = require('./pa/common');
const { patientIds } = PA;
const rooms = require('./reception/rooms');
const extras = require('./reception/extras');
const ROOM_KINDS = rooms.ROOM_KINDS;

const RW = ['receptionist', 'nurse', 'manager'];                 // ghi hồ sơ/đăng ký (admin KHÔNG có quyền ngoại lệ)
const READ_FULL = ['receptionist', 'nurse', 'manager', 'doctor'];                  // đọc đầy đủ hồ sơ tiếp đón
const READ = [...READ_FULL, 'cashier'];                                         // cashier chỉ đọc thông tin cơ bản (T-4)
// Chỉ vai trò lâm sàng được ĐỌC chi tiết dị ứng/tiền sử (T-4). Tiếp tân chỉ ghi dị ứng bệnh nhân khai và thấy cờ has_allergy để nhắc bác sĩ.
const HEALTH_ROLES = ['doctor', 'nurse'];
const LAB_ROOM_RE = /^(XN|LAB|CDHA|CLS|IMG)/i;                    // phòng xét nghiệm/CĐHA (quy ước mã phòng) mà technician được thấy/gọi số
const SENSITIVE_FIELDS = ['full_name', 'dob', 'gender', 'phone', 'email', 'address', 'ethnicity', 'nationality', 'occupation', 'guardian_name', 'guardian_phone', 'guardian_relation', 'allergy', 'medical_history', 'national_id'];
const DEFAULT_CONSENT_TEXT = (clinic) => `Tôi đồng ý để ${clinic} thu thập và xử lý họ tên, số điện thoại, năm sinh và lý do khám của tôi chỉ để đặt, nhắc và quản lý lịch khám theo quy định về bảo vệ dữ liệu cá nhân. Tôi có thể rút lại đồng ý bằng cách liên hệ phòng khám.`;
const MAX_LEN = { full_name: 120, phone: 20, email: 120, address: 300, reason: 300, note: 300, dob: 10 };   // TH-5
const QUEUE_ROLES = ['receptionist', 'nurse', 'doctor', 'manager'];
const QUEUE_CALL_ROLES = [...QUEUE_ROLES, 'technician'];   // technician: chỉ đọc/gọi số hàng chờ phòng XN/CĐHA
const ACTIVE = ['pending', 'confirmed', 'arrived', 'in_progress'];
const ACTIVE_SQL = ACTIVE.map(s => `'${s}'`).join(',');
const CANCEL_REASONS = { patient_busy: 'Bệnh nhân bận', doctor_off: 'Bác sĩ nghỉ', other: 'Khác' };
// Nguồn lịch do người bệnh tự đặt (lưu đồng ý xử lý dữ liệu, cờ vắng nhiều lần thì chờ xác nhận): online công khai, app bệnh nhân, Zalo.
const SELF_SOURCES = new Set(['online', 'app', 'zalo']);
const PRIORITY_REASONS = { emergency: 'Cấp cứu', pregnant: 'Phụ nữ có thai', disabled: 'Người khuyết tật', veteran: 'Người có công', vip: 'Khách VIP', on_time_appointment: 'Đặt hẹn đúng giờ', child_under_age: 'Trẻ nhỏ', elderly: 'Người cao tuổi' };
const MERGE_FIELDS = ['full_name', 'dob', 'gender', 'phone', 'email', 'address', 'ethnicity', 'nationality', 'occupation',
  'national_id_enc', 'national_id_hash', 'insurance_no', 'insurance_from', 'insurance_to', 'insurance_place',
  'guardian_name', 'guardian_phone', 'guardian_relation', 'allergy', 'medical_history'];
// Mã tỉnh/thành trên CCCD (3 số đầu). CẦN pháp chế/BCA xác nhận danh mục hiện hành.
const PROVINCE_CODES = new Set('001 002 004 006 008 010 011 012 014 015 017 019 020 022 024 025 026 027 030 031 033 034 035 036 037 038 040 042 044 045 046 048 049 051 052 054 056 058 060 062 064 066 067 068 070 072 074 075 077 079 080 082 083 084 086 087 089 091 092 093 094 095 096'.split(' '));

// ---------- tiện ích thời gian (giờ địa phương, chuỗi ISO YYYY-MM-DDTHH:mm)
const pad2 = (n) => String(n).padStart(2, '0');
const fmtDate = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
const fmtLocal = (d) => `${fmtDate(d)}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
const nowLocal = () => fmtLocal(new Date());
const today = () => fmtDate(new Date());
const isDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && fmtDate(new Date(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10))) === s;
const isLocal = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(s) && isDate(s.slice(0, 10)) && +s.slice(11, 13) < 24 && +s.slice(14) < 60;
const addDays = (s, n) => fmtDate(new Date(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10) + n));
const addMinutes = (s, n) => fmtLocal(new Date(new Date(s).getTime() + n * 60000));
const parseTs = (s) => !s ? NaN : (s.includes(' ') ? new Date(s.replace(' ', 'T') + 'Z') : new Date(s)).getTime();   // CURRENT_TIMESTAMP là UTC
const toMin = (hhmm) => +hhmm.slice(0, 2) * 60 + +hhmm.slice(3, 5);
const fromMin = (m) => `${pad2(Math.floor(m / 60))}:${pad2(m % 60)}`;
const weekday = (date) => new Date(+date.slice(0, 4), +date.slice(5, 7) - 1, +date.slice(8, 10)).getDay();

// ---------- tiện ích chuỗi
const norm = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase().trim().replace(/\s+/g, ' ');
const titleCase = (s) => String(s ?? '').trim().replace(/\s+/g, ' ').toLocaleLowerCase('vi').split(' ').map(w => w.charAt(0).toLocaleUpperCase('vi') + w.slice(1)).join(' ');
const likeEsc = (s) => s.replace(/[\\%_]/g, c => '\\' + c);
const digits = (s) => String(s ?? '').replace(/\D/g, '');
const normPhone = (s) => { const t = String(s ?? '').replace(/[\s.\-()]/g, ''); return /^(0|\+84)\d{9,10}$/.test(t) ? (t.startsWith('+84') ? '0' + t.slice(3) : t) : null; };
const maskId = (s) => !s ? s : (s.length >= 9 ? s.slice(0, 3) + '*'.repeat(s.length - 6) + s.slice(-3) : '*'.repeat(Math.max(0, s.length - 2)) + s.slice(-2));
const genderOf = (g) => { const n = norm(g); return ['male', 'nam'].includes(n) ? 'male' : ['female', 'nu'].includes(n) ? 'female' : ['other', 'khac'].includes(n) ? 'other' : null; };

function dobInfo(dob) {   // 'YYYY' hoặc 'YYYY-MM-DD'
  if (typeof dob !== 'string') return null;
  const y = +dob.slice(0, 4), cur = new Date().getFullYear();
  if (/^\d{4}$/.test(dob)) return y >= 1900 && y <= cur ? { year: y } : null;
  if (isDate(dob) && y >= 1900 && dob <= today()) return { year: y, date: dob };
  return null;
}
function ageOn(dob, ref = today()) {
  const d = dobInfo(dob); if (!d) return null;
  const ry = +ref.slice(0, 4);
  if (!d.date) return ry - d.year;
  let a = ry - d.year; if (ref.slice(5) < d.date.slice(5)) a--; return a;
}

// ---------- kiểm tra giấy tờ định danh
function checkId(type, number, gender, dob) {
  const warnings = []; let err = null;
  const n = String(number).replace(/\s/g, '');
  if (type === 'cccd') {
    if (!/^\d{12}$/.test(n)) err = 'CCCD phải đủ 12 chữ số';
    else if (!PROVINCE_CODES.has(n.slice(0, 3))) err = 'Mã tỉnh/thành (3 số đầu) của CCCD không hợp lệ';
    else {
      const g = +n[3], century = 20 + Math.floor(g / 2), yy = +n.slice(4, 6), g2 = g % 2 === 0 ? 'male' : 'female';
      if (g > 9) err = 'Số thứ 4 của CCCD không hợp lệ';
      else {
        if (gender && gender !== 'other' && gender !== g2) warnings.push('Giới tính không khớp với CCCD');
        const di = dobInfo(dob);
        if (di && ((century - 1) * 100 + yy) !== di.year) warnings.push('Năm sinh không khớp với CCCD');
      }
    }
  } else if (type === 'cmnd') { if (!/^\d{9}$/.test(n)) err = 'CMND phải đủ 9 chữ số'; }
  else if (type === 'passport') { if (!/^[A-Za-z0-9]{6,9}$/.test(n)) err = 'Số hộ chiếu không hợp lệ'; }
  else err = 'Loại giấy tờ không hợp lệ (cccd | cmnd | passport)';
  return { err, warnings, number: n };
}

// ---------- adapter tích hợp ngoài (mock). Cần đăng ký với BHXH / nhà mạng / Zalo OA để dùng thật.
const adapters = {
  bhytGateway: {
    mode: 'mock', note: 'Cần đăng ký tài khoản Cổng giám định BHXH để tra cứu thật',
    check(card, onDate) {   // chỉ đối chiếu dữ liệu đã lưu, không gọi mạng
      return { mode: 'mock', checked_at: nowLocal(), status: cardStatus(card, onDate) };
    },
  },
  notifier: {
    mode: 'mock', note: 'Cần đăng ký SMS brandname / Zalo OA (ZNS) để gửi thật',
    send() { return { ok: true, mode: 'mock' }; },
  },
};
function cardStatus(c, onDate = today(), warnDays = 30) {
  if (!c) return 'none';
  if (c.valid_from && onDate < c.valid_from) return 'not_yet';
  if (c.valid_to && onDate > c.valid_to) return 'expired';
  if (c.valid_to && addDays(onDate, warnDays) >= c.valid_to) return 'expiring';
  return 'valid';
}

function randomCode(n = 8) {
  const al = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789', b = crypto.randomBytes(n);
  return [...b].map(x => al[x % al.length]).join('');
}

function randomAppointmentCode(digits = 9) {
  const min = 10 ** (digits - 1);
  return String(crypto.randomInt(min, min * 10)); // luôn đúng 9 chữ số, không bắt đầu bằng 0
}

function migrate(db) {
  db.exec(`
  CREATE TABLE IF NOT EXISTS patient_ext(
    patient_id INTEGER PRIMARY KEY REFERENCES patients(id),
    name_norm TEXT, address_norm TEXT,
    id_type TEXT, id_issued_date TEXT, id_issued_place TEXT);
  CREATE INDEX IF NOT EXISTS ix_pext_name ON patient_ext(name_norm);
  CREATE TABLE IF NOT EXISTS patient_photos(   -- TD-01: ảnh chân dung (webcam), data URL JPEG/PNG đã giới hạn dung lượng
    patient_id INTEGER PRIMARY KEY REFERENCES patients(id), data_url TEXT NOT NULL,
    by_user INTEGER, at TEXT DEFAULT CURRENT_TIMESTAMP);
  CREATE TABLE IF NOT EXISTS patient_insurance(
    id INTEGER PRIMARY KEY, patient_id INTEGER NOT NULL REFERENCES patients(id),
    card_no TEXT NOT NULL, benefit_rate INTEGER, subject_code TEXT, registered_place TEXT,
    valid_from TEXT, valid_to TEXT, five_year_from TEXT,
    verified_at TEXT, verify_status TEXT, verify_mode TEXT, note TEXT,
    created_by INTEGER, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
  CREATE INDEX IF NOT EXISTS ix_pins_patient ON patient_insurance(patient_id);
  CREATE TABLE IF NOT EXISTS patient_consents(
    id INTEGER PRIMARY KEY, patient_id INTEGER NOT NULL REFERENCES patients(id),
    kind TEXT NOT NULL, granted INTEGER NOT NULL, version TEXT, given_by TEXT, note TEXT,
    at TEXT DEFAULT CURRENT_TIMESTAMP, recorded_by INTEGER);
  CREATE TABLE IF NOT EXISTS patient_merges(
    id INTEGER PRIMARY KEY, primary_id INTEGER NOT NULL, secondary_id INTEGER NOT NULL,
    snapshot TEXT NOT NULL, moved TEXT NOT NULL,
    at TEXT DEFAULT CURRENT_TIMESTAMP, by_user INTEGER, undone_at TEXT, undone_by INTEGER, reason TEXT, approved_by INTEGER);
  CREATE TABLE IF NOT EXISTS patient_merge_approvals(     -- T-7: bác sĩ xác nhận gộp hồ sơ đã có bệnh án
    id INTEGER PRIMARY KEY, primary_id INTEGER NOT NULL, secondary_id INTEGER NOT NULL, doctor_id INTEGER NOT NULL,
    reason TEXT, at TEXT DEFAULT CURRENT_TIMESTAMP, used_at TEXT);
  CREATE TABLE IF NOT EXISTS patient_history(              -- T-5: lịch sử giá trị trường nhạy cảm (mã hóa); audit_log chỉ ghi tên trường
    id INTEGER PRIMARY KEY, patient_id INTEGER NOT NULL, field TEXT NOT NULL, old_enc TEXT, new_enc TEXT,
    at TEXT DEFAULT CURRENT_TIMESTAMP, by_user INTEGER);

  CREATE TABLE IF NOT EXISTS reception_rooms(
    code TEXT PRIMARY KEY, name TEXT, prefix TEXT UNIQUE NOT NULL, active INTEGER DEFAULT 1);
  CREATE TABLE IF NOT EXISTS reception_queue(
    visit_id INTEGER PRIMARY KEY REFERENCES visits(id),
    display_no TEXT, seq REAL NOT NULL, cls INTEGER DEFAULT 0,       -- cls: 2 cấp cứu, 1 ưu tiên, 0 thường
    priority_reason TEXT, priority_note TEXT,
    state TEXT DEFAULT 'waiting',            -- waiting | called | lab_wait
    calls INTEGER DEFAULT 0, absent_count INTEGER DEFAULT 0, boost REAL DEFAULT 0);
  CREATE TABLE IF NOT EXISTS queue_calls(
    id INTEGER PRIMARY KEY, visit_id INTEGER NOT NULL, room TEXT, day TEXT, cls INTEGER,
    kind TEXT, speech TEXT, at TEXT DEFAULT CURRENT_TIMESTAMP, by_user INTEGER);
  CREATE INDEX IF NOT EXISTS ix_qcalls_day ON queue_calls(day, room);

  CREATE TABLE IF NOT EXISTS doctor_schedules(
    id INTEGER PRIMARY KEY, doctor_id INTEGER NOT NULL REFERENCES users(id), weekday INTEGER NOT NULL,
    start_time TEXT NOT NULL, end_time TEXT NOT NULL, room TEXT, slot_min INTEGER DEFAULT 15, active INTEGER DEFAULT 1);
  CREATE TABLE IF NOT EXISTS doctor_leaves(
    id INTEGER PRIMARY KEY, doctor_id INTEGER, date TEXT NOT NULL, reason TEXT,   -- doctor_id NULL = nghỉ lễ cả phòng khám
    created_by INTEGER, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
  -- Giờ bận bác sĩ tự xếp (họp, phẫu thuật, việc riêng...): không nhận lịch hẹn trong khoảng này. Giờ địa phương YYYY-MM-DDTHH:mm.
  CREATE TABLE IF NOT EXISTS doctor_busy(
    id INTEGER PRIMARY KEY, doctor_id INTEGER NOT NULL REFERENCES users(id), start_at TEXT NOT NULL, end_at TEXT NOT NULL, note TEXT,
    created_by INTEGER, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
  CREATE INDEX IF NOT EXISTS ix_doctor_busy ON doctor_busy(doctor_id, start_at);
  -- Giờ nghỉ trưa theo bộ phận (hr_departments.name). Không có dòng = dùng giờ nghỉ trưa chung.
  CREATE TABLE IF NOT EXISTS booking_department_hours(
    id INTEGER PRIMARY KEY, department TEXT NOT NULL UNIQUE, lunch_start TEXT, lunch_end TEXT,
    active INTEGER NOT NULL DEFAULT 1, updated_at TEXT);

  CREATE TABLE IF NOT EXISTS appointments(
    id INTEGER PRIMARY KEY, code TEXT UNIQUE NOT NULL, branch_id INTEGER DEFAULT 1,
    patient_id INTEGER REFERENCES patients(id),
    guest_name TEXT, guest_phone TEXT, guest_dob TEXT,        -- đặt online: chưa có hồ sơ, lễ tân gắn khi check-in
    doctor_id INTEGER NOT NULL REFERENCES users(id), room TEXT,
    start_at TEXT NOT NULL, end_at TEXT NOT NULL, duration_min INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',   -- pending | confirmed | arrived | in_progress | done | cancelled | no_show
    reason TEXT, notes TEXT, source TEXT DEFAULT 'staff', followup_id INTEGER, visit_id INTEGER,
    cancel_reason TEXT, cancel_note TEXT, cancelled_at TEXT, cancelled_by TEXT, late_cancel INTEGER DEFAULT 0,
    consent_version TEXT, consent_at TEXT,    -- đồng ý xử lý dữ liệu khi đặt online (T-8)
    history TEXT DEFAULT '[]', created_by INTEGER, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
  CREATE INDEX IF NOT EXISTS ix_appt_doctor ON appointments(doctor_id, start_at);
  CREATE INDEX IF NOT EXISTS ix_appt_patient ON appointments(patient_id, start_at);
  CREATE UNIQUE INDEX IF NOT EXISTS ux_appt_doctor_slot ON appointments(doctor_id, start_at)
    WHERE status IN (${ACTIVE_SQL});
  CREATE TABLE IF NOT EXISTS waitlist(
    id INTEGER PRIMARY KEY, patient_id INTEGER NOT NULL REFERENCES patients(id), doctor_id INTEGER,
    note TEXT, status TEXT DEFAULT 'waiting', created_at TEXT DEFAULT CURRENT_TIMESTAMP, notified_at TEXT);

  CREATE TABLE IF NOT EXISTS followups(
    id INTEGER PRIMARY KEY, patient_id INTEGER NOT NULL REFERENCES patients(id), visit_id INTEGER, doctor_id INTEGER,
    due_date TEXT NOT NULL, note TEXT, source TEXT DEFAULT 'manual',   -- prescription | api | manual | series
    status TEXT DEFAULT 'pending',            -- pending | booked | attended | cancelled
    appointment_id INTEGER, series_key TEXT, created_by INTEGER, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
  CREATE UNIQUE INDEX IF NOT EXISTS ux_followup_rx ON followups(visit_id) WHERE source = 'prescription';
  CREATE TABLE IF NOT EXISTS reminders(
    id INTEGER PRIMARY KEY, kind TEXT NOT NULL, ref_id INTEGER NOT NULL, patient_id INTEGER, phone TEXT,
    channel TEXT DEFAULT 'zalo', message TEXT, status TEXT DEFAULT 'queued', mode TEXT DEFAULT 'mock',
    created_at TEXT DEFAULT CURRENT_TIMESTAMP, sent_at TEXT, UNIQUE(kind, ref_id));
  `);
  // CSDL cũ: bổ sung cột
  rooms.migrate(db);
  extras.migrate(db);
  if (!db.hasColumn('appointments', 'service_id')) db.exec('ALTER TABLE appointments ADD COLUMN service_id INTEGER');   // TD-16: dịch vụ cần thiết bị riêng
  if (!db.hasColumn('followups', 'severe')) db.exec('ALTER TABLE followups ADD COLUMN severe INTEGER DEFAULT 0');       // TD-22: bệnh nặng, ưu tiên gọi lại
  if (!db.hasColumn('reminders', 'send_after')) db.exec('ALTER TABLE reminders ADD COLUMN send_after TEXT');   // TD-19: giờ được phép gửi (đã dời khỏi khung 21:00-07:00)
  if (!db.hasColumn('reminders', 'attempts')) db.exec('ALTER TABLE reminders ADD COLUMN attempts INTEGER DEFAULT 0');
  if (!db.hasColumn('reminders', 'reply')) db.exec('ALTER TABLE reminders ADD COLUMN reply TEXT');
  if (!db.hasColumn('reminders', 'slot_at')) db.exec('ALTER TABLE reminders ADD COLUMN slot_at TEXT');       // giờ khám của khung trống (tin waitlist): lấy từ lịch bị huỷ, không dò trong nội dung tin
  if (!db.hasColumn('reminders', 'planned_at')) db.exec('ALTER TABLE reminders ADD COLUMN planned_at TEXT');   // giờ gửi dự kiến ban đầu (giữ nguyên khi dời lại) để bỏ tin dời quá 24 giờ
  if (!db.hasColumn('reminders', 'error')) db.exec('ALTER TABLE reminders ADD COLUMN error TEXT');   // lý do lỗi / dời lại khi gửi qua cổng SMS
  if (!db.hasColumn('appointments', 'consent_version')) db.exec('ALTER TABLE appointments ADD COLUMN consent_version TEXT');
  if (!db.hasColumn('appointments', 'consent_at')) db.exec('ALTER TABLE appointments ADD COLUMN consent_at TEXT');
  if (!db.hasColumn('patient_merges', 'reason')) db.exec('ALTER TABLE patient_merges ADD COLUMN reason TEXT');
  if (!db.hasColumn('patient_merges', 'approved_by')) db.exec('ALTER TABLE patient_merges ADD COLUMN approved_by INTEGER');
  // C-10: tin nhắc đang chờ gửi không được mang ghi chú sức khỏe
  db.exec(`UPDATE reminders SET message = substr(message, 1, instr(message, ' Lưu ý: ') - 1) WHERE status = 'queued' AND instr(message, ' Lưu ý: ') > 0;
    UPDATE reminders SET message = substr(message, 1, instr(message, ' Chuẩn bị: ') - 1) || ' Vui lòng liên hệ phòng khám để biết thêm.' WHERE status = 'queued' AND instr(message, ' Chuẩn bị: ') > 0;`);
}

// ======================================================================
function routes(r, ctx) {
  const { db, fail } = ctx;
  const C = ctx.crypto;
  // Phòng khám 'read_only' (quá hạn thanh toán) vẫn phải tiếp nhận cấp cứu và gọi số/hàng chờ của lượt đã có: các route này khai báo allowReadOnly.
  const READ_ONLY_OK = new Set(['/api/reception/visits', '/api/reception/queue/call-next', '/api/reception/queue/:id/recall', '/api/reception/queue/:id/restore',
    '/api/reception/queue/:id/state', '/api/reception/queue/:id/transfer', '/api/reception/queue/:id/reorder']);
  const rawR = r;
  r = { ...rawR, post: (p, roles, fn, o = {}) => rawR.post(p, roles, fn, READ_ONLY_OK.has(p) ? { allowReadOnly: true, ...o } : o) };
  const limiter = new Map();   // key -> { arr: [thời điểm], win }
  const rlScope = runtime.scope;
  const rate = (key, max, windowMs = 10 * 60e3) => {
    if (runtime.shared) {   // nhiều tiến trình: đếm chung (core/shared.js)
      const ns = `rate|${rlScope}|reception|${windowMs}`;
      if (runtime.shared.count(ns, key, windowMs) >= max) return false;
      runtime.shared.note(ns, key, windowMs); return true;
    }
    const t = Date.now(), e = limiter.get(key) || { arr: [], win: windowMs };
    e.win = Math.max(e.win, windowMs); e.arr = e.arr.filter(x => t - x < windowMs);
    if (e.arr.length >= max) { limiter.set(key, e); return false; }
    e.arr.push(t); limiter.set(key, e); return true;
  };
  const sweepLimiter = () => { const t = Date.now(); for (const [k, e] of limiter) { e.arr = e.arr.filter(x => t - x < e.win); if (!e.arr.length) limiter.delete(k); } };   // TH-5
  const sweepTimer = setInterval(sweepLimiter, 5 * 60e3); sweepTimer.unref?.();
  // TH-5: chỉ tin X-Forwarded-For khi TRUST_PROXY=1 (phần tử cuối do proxy tin cậy thêm vào). q.headers cần core cung cấp (đề xuất sửa core).
  const clientIp = (q) => {
    if (process.env.TRUST_PROXY === '1') {
      const xff = q.headers?.['x-forwarded-for'];
      if (xff) { const last = String(xff).split(',').map(s => s.trim()).filter(Boolean).pop(); if (last) return last; }
    }
    return q.ip;
  };
  const hasRole = (q, roles) => !!q.user && roles.some(x => q.user.roles.includes(x));
  const canSeeHealth = (q) => hasRole(q, HEALTH_ROLES);
  const isBasicOnly = (q) => !hasRole(q, READ_FULL);   // cashier
  const lenErr = (b, keys) => keys.filter(k => b[k] != null && String(b[k]).length > (MAX_LEN[k] ?? 300)).map(k => `${k}: quá dài (tối đa ${MAX_LEN[k] ?? 300} ký tự)`);
  const RM = rooms.make(db);   // phòng, thiết bị, bảo trì (TD-16)
  const hasTable = (name) => !!db.get("SELECT 1 FROM sqlite_master WHERE type='table' AND name = ?", name);
  const clinicName = () => db.get("SELECT value FROM settings WHERE key = 'clinic_name'")?.value || 'Phòng khám';
  // C-10: tin nhắn chỉ gồm mã lịch, giờ, tên phòng khám. Không đưa ghi chú/lý do/mẫu tái khám vào.
  const msgBooking = (code, start) => `${clinicName()}: đã đặt lịch khám mã ${code} lúc ${start.replace('T', ' ')}.`;
  const msgAppt = (code, start) => `${clinicName()}: nhắc lịch khám mã ${code} lúc ${start.replace('T', ' ')}. Vui lòng chuẩn bị theo hướng dẫn của phòng khám.`;
  const msgFollowup = (due) => `${clinicName()}: nhắc lịch tái khám ngày ${due}. Vui lòng liên hệ phòng khám để biết thêm.`;

  // ---- Gửi tin qua cổng SMS dùng chung (ctx.platform.services.sms). Không có nền tảng: giữ adapter mô phỏng cũ.
  // Chỉ kênh 'sms' đi qua cổng; kênh 'zalo' vẫn mô phỏng. Tin dùng mẫu của cổng (không dấu, không lý do khám).
  const smsGw = () => ctx.platform?.services?.sms ?? null;
  const notifierMode = () => (smsGw() ? (smsGw().live() ? 'sms' : 'mock') : adapters.notifier.mode);
  const notifierNote = () => (smsGw() ? (smsGw().live() ? 'Kênh SMS gửi qua cổng SMS dùng chung; kênh Zalo vẫn mô phỏng' : 'Cổng SMS đang mô phỏng (chưa cấu hình nhà cung cấp); kênh Zalo vẫn mô phỏng') : adapters.notifier.note);
  const smsClinicPhone = () => db.get("SELECT value FROM settings WHERE key = 'clinic_phone'")?.value || 'phong kham';
  const viDate = (s) => `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}`;
  // Nội dung mẫu cho một tin nhắc. Ngày giờ lấy từ CỘT của bản ghi gốc (appointments.start_at, followups.due_date, reminders.slot_at), không dò trong nội dung tin.
  function smsPayload(m) {
    const clinic = clinicName(), phone = smsClinicPhone();
    const appt = ['appointment', 'appointment_2h', 'booking_confirm'].includes(m.kind) ? db.get('SELECT start_at FROM appointments WHERE id = ?', m.ref_id) : null;
    const at = (s) => (isLocal(s) ? { time: s.slice(11, 16), date: viDate(s.slice(0, 10)) } : null);
    if (appt) { const t = at(appt.start_at); return t && { template: m.kind === 'booking_confirm' ? 'booking_confirm' : 'appt_remind', vars: { clinic, ...t, phone } }; }
    if (m.kind === 'waitlist') { const t = at(m.slot_at); return t && { template: 'waitlist_open', vars: { clinic, ...t, phone } }; }
    if (m.kind === 'followup') { const f = db.get('SELECT due_date FROM followups WHERE id = ?', m.ref_id); return f && isDate(String(f.due_date).slice(0, 10)) ? { template: 'followup_remind', vars: { clinic, date: viDate(String(f.due_date).slice(0, 10)), phone } } : null; }
    return null;
  }  // Trả { ok, mode } | { ok: false, defer, error } (429 / 409: dời lại) | { ok: false, fatal, error } (400 / 503: đánh dấu lỗi) | { ok: false, error } (lỗi khác: thử lại).
  // Kênh thông báo cho người bệnh (settings 'reception.patient_channel'): app_then_sms (mặc định) | app_only | sms_only.
  const PATIENT_CHANNELS = ['app_then_sms', 'app_only', 'sms_only'];
  const patientChannel = () => { const v = db.get("SELECT value FROM settings WHERE key = 'reception.patient_channel'")?.value; return PATIENT_CHANNELS.includes(v) ? v : 'app_then_sms'; };
  // Nội dung tin trong app: tiêu đề ngắn + giờ, ngày, chi nhánh. Không có chẩn đoán / kết quả / lý do khám. Ngày giờ lấy từ cột của bản ghi gốc.
  function appPayload(m) {
    const clinic = clinicName(), branchOf = (id) => db.get('SELECT name FROM branches WHERE id = ?', id)?.name || '';
    const at = (s) => (isLocal(s) ? `${s.slice(11, 16)} ngày ${viDate(s.slice(0, 10))}` : null);
    if (SOURCE_KINDS.includes(m.kind)) {
      const a = db.get('SELECT code, start_at, branch_id FROM appointments WHERE id = ?', m.ref_id), t = a && at(a.start_at);
      if (t) return { title: { appointment: 'Nhắc lịch khám', appointment_2h: 'Sắp đến giờ khám', booking_confirm: 'Đã đặt lịch khám' }[m.kind], body: `${clinic}: lịch khám lúc ${t}${branchOf(a.branch_id) ? ' tại ' + branchOf(a.branch_id) : ''}. Mã lịch ${a.code}.` };
    } else if (m.kind === 'waitlist') {
      const t = at(m.slot_at); if (t) return { title: 'Có khung giờ trống', body: `${clinic}: có khung giờ trống lúc ${t}. Mở lịch hẹn trong app hoặc liên hệ phòng khám để đặt.` };
    } else if (m.kind === 'followup') {
      const f = db.get('SELECT due_date FROM followups WHERE id = ?', m.ref_id), d = f && String(f.due_date).slice(0, 10);
      if (d && isDate(d)) return { title: 'Nhắc tái khám', body: `${clinic}: đến hạn tái khám ngày ${viDate(d)}${branchOf(getPatient(m.patient_id)?.branch_id) ? ' tại ' + branchOf(getPatient(m.patient_id)?.branch_id) : ''}. Mở lịch hẹn trong app hoặc liên hệ phòng khám để đặt lịch.` };
    } else if (m.kind === 'queue_ahead') return { title: 'Sắp đến lượt khám', body: m.message };
    return { title: 'Tin từ phòng khám', body: m.message };
  }
  // Thử gửi trong app. Trả { ok, mode: 'app', channel: 'app' } | { skip } | null (chưa có app: để SMS / zalo như cũ). Lỗi tạm thời thì trả { ok: false, error }.
  function notifyApp(m) {
    const np = ctx.platform?.services?.patients?.notifyPatient, pc = patientChannel();
    if (pc === 'sms_only') return null;
    if (!m.patient_id) return pc === 'app_only' ? { skip: 'Khách chưa có hồ sơ (đặt online lần đầu), không gửi được qua app' } : null;
    if (!np) return pc === 'app_only' ? { skip: 'Người bệnh chưa dùng app' } : null;
    const pl = appPayload(m);
    try {
      const n = np({ tenantCode: ctx.tenant?.code ?? ctx.platform?.code, patientId: m.patient_id, patientIds: patientIds(db, m.patient_id), kind: m.kind === 'queue_ahead' ? 'queue' : m.kind.startsWith('appointment') || m.kind === 'booking_confirm' ? 'appointment' : m.kind,
        title: pl.title, body: pl.body, ref: m.id ? `reminder:${m.id}` : `queue:${m.ref_id ?? ''}` });
      if (n > 0) return { ok: true, mode: 'app', channel: 'app' };
    } catch (e) { return { ok: false, transient: true, error: String(e.message).slice(0, 200) }; }
    return pc === 'app_only' ? { skip: 'Người bệnh chưa dùng app' } : null;
  }
  function notifyRem(m, payload) {
    const viaApp = notifyApp(m);   // app trước; chưa có app mới dùng SMS / zalo (trừ app_only)
    if (viaApp) return viaApp;
    if (!m.phone) return { ok: false, skip: 'Không có số điện thoại' };
    const gw = smsGw();
    if (m.channel !== 'sms' || !gw) return adapters.notifier.send(m);
    payload = payload ?? smsPayload(m);
    if (!payload) return { ok: false, fatal: true, error: 'Không dựng được nội dung tin SMS' };
    try {
      const res = gw.send({ to: m.phone, ...payload }, { tenant: ctx.tenant?.code ?? ctx.platform?.code, ref: m.id ? `reminder:${m.id}` : `queue:${m.ref_id ?? ''}` });
      return { ok: true, mode: res.mock ? 'mock' : 'sms' };
    } catch (e) {
      if (e.status === 429 || e.status === 409) return { ok: false, defer: true, error: e.message };
      if (e.status === 503) return { ok: false, fatal: true, error: 'Chưa cấu hình SMS: ' + e.message };
      if (e.status === 400) return { ok: false, fatal: true, error: e.message };
      return { ok: false, error: e.message };
    }
  }

  // ---------- bệnh nhân: truy vấn & trình bày
  const getPatient = (id) => db.get('SELECT * FROM patients WHERE id = ? AND deleted_at IS NULL', id);
  const resolve = (p) => { for (let i = 0; p && p.merged_into && i < 10; i++) p = getPatient(p.merged_into); return p; };
  // ---------- phạm vi khu vực (WAVE2 mục 3). q không có scope (tác vụ nền, kiosk) = không lọc: tác vụ nền tự giới hạn.
  const scopeSql = (q, col, kind = 'patients') => (q?.scope ? q.scope.sql(col, kind) : { sql: '1=1', params: [] });
  const inScope = (q, branchId, kind = 'patients') => !q?.scope || q.scope.has(branchId, kind);
  const OUT_OF_SCOPE = 'Hồ sơ thuộc khu vực ngoài phạm vi của bạn';
  const ownPatient = (q, id) => { const p = getPatient(Number(id)); if (p && !inScope(q, p.branch_id)) fail(403, OUT_OF_SCOPE); return p; };
  const ownAppt = (q, id) => {
    const a = db.get('SELECT * FROM appointments WHERE id = ?', Number(id)); if (!a) fail(404, 'Không thấy lịch hẹn');
    if (!inScope(q, a.branch_id)) fail(403, 'Lịch hẹn thuộc khu vực ngoài phạm vi của bạn');
    return a;
  };
  // Bác sĩ chọn được = bác sĩ thuộc chi nhánh trong phạm vi của người dùng.
  const doctorInScope = (q, doctorId) => {
    if (!q?.scope) return true;
    const u = db.get('SELECT branch_id FROM users WHERE id = ?', Number(doctorId));
    return !!u && q.scope.has(u.branch_id || 1, 'patients');
  };
  const hrCanBook = (q, doctorId, startAt) => {   // lịch làm việc do module nhân sự giữ (nếu có)
    const hs = ctx.services?.hrSchedule;
    if (!hs?.canBook) return;
    let res; try { res = hs.canBook(doctorId, startAt); } catch { return; }   // lỗi dịch vụ ngoài không chặn đặt lịch
    if (res && res.ok === false) fail(409, res.reason || 'Bác sĩ không có lịch làm việc ở khung giờ này (theo lịch nhân sự)');
  };
  function present(p, q) {
    if (!p) return p;
    const { national_id_enc, national_id_hash, ...o } = p;
    o.has_allergy = !!o.allergy;   // cờ nhắc bác sĩ, không lộ nội dung
    if (q && !canSeeHealth(q)) { delete o.allergy; delete o.medical_history; }   // T-4
    let masked = null; try { masked = maskId(C.decrypt(national_id_enc)); } catch { masked = '******'; }
    const ext = db.get('SELECT id_type, id_issued_date, id_issued_place FROM patient_ext WHERE patient_id = ?', p.id) || {};
    return { ...o, ...ext, national_id_masked: masked, has_national_id: !!national_id_enc };
  }
  const basicView = (p) => ({ id: p.id, code: p.code, full_name: p.full_name, dob: p.dob, gender: p.gender });
  function setExt(id, eff) {
    db.run(`INSERT INTO patient_ext(patient_id, name_norm, address_norm, id_type, id_issued_date, id_issued_place) VALUES (?,?,?,?,?,?)
      ON CONFLICT(patient_id) DO UPDATE SET name_norm=excluded.name_norm, address_norm=excluded.address_norm,
      id_type=COALESCE(excluded.id_type, id_type), id_issued_date=COALESCE(excluded.id_issued_date, id_issued_date),
      id_issued_place=COALESCE(excluded.id_issued_place, id_issued_place)`,
      id, norm(eff.full_name), norm(eff.address), eff.id_type ?? null, eff.id_issued_date ?? null, eff.id_issued_place ?? null);
  }
  const consentVersion = (q) => q.legal.data_protection?.consent_version ?? '1.0';
  const minorAge = (q) => q.legal.minor_guardian_age ?? 16;

  function validatePatient(q, e, opt = {}) {
    const err = [];
    if (!e.full_name) err.push('full_name: thiếu họ tên');
    const di = dobInfo(e.dob);
    if (!e.dob) err.push('dob: thiếu năm sinh'); else if (!di) err.push('dob: ngày/năm sinh không hợp lệ');
    if (!e.gender) err.push('gender: thiếu hoặc sai giới tính (male|female|other)');
    const age = di ? ageOn(e.dob) : null;
    const phoneOk = !!normPhone(e.phone), gPhoneOk = !!normPhone(e.guardian_phone);
    if (e.phone && !phoneOk) err.push('phone: số điện thoại không hợp lệ');
    if (e.guardian_phone && !gPhoneOk) err.push('guardian_phone: số điện thoại người giám hộ không hợp lệ');
    const hasId = !!(opt.hasId || e.has_national_id);
    if (!e.phone && !hasId && !(age != null && age < (q.legal.child_phone_age ?? 14) && gPhoneOk)) err.push('phone: cần nhập số điện thoại hoặc số giấy tờ (CCCD/CMND/Hộ chiếu)');
    if (age != null && age < minorAge(q) && (!e.guardian_name || !gPhoneOk)) err.push(`guardian_name: trẻ dưới ${minorAge(q)} tuổi bắt buộc có người giám hộ (họ tên và SĐT)`);
    return { err, age };
  }
  function findDuplicates(eff, excludeId, nidHash) {
    const found = new Map(); const base = 'merged_into IS NULL AND deleted_at IS NULL AND id <> ?';
    const add = (p, score, why) => { const o = found.get(p.id); if (!o || o.score < score) found.set(p.id, { id: p.id, code: p.code, full_name: p.full_name, dob: p.dob, phone: p.phone, score, reason: why }); };
    if (nidHash) for (const p of db.all(`SELECT * FROM patients WHERE national_id_hash = ? AND ${base}`, nidHash, excludeId ?? 0)) add(p, 100, 'Trùng số giấy tờ');
    const nn = norm(eff.full_name), ph = normPhone(eff.phone);
    if (nn) {
      if (ph) for (const p of db.all(`SELECT p.* FROM patients p JOIN patient_ext e ON e.patient_id = p.id WHERE e.name_norm = ? AND p.phone_hash = ph_hash(?) AND p.merged_into IS NULL AND p.deleted_at IS NULL AND p.id <> ?`, nn, ph, excludeId ?? 0)) add(p, 80, 'Trùng họ tên + SĐT');
      if (eff.dob && eff.address) for (const p of db.all(`SELECT p.*, e.address_norm FROM patients p JOIN patient_ext e ON e.patient_id = p.id WHERE e.name_norm = ? AND p.dob = ? AND p.merged_into IS NULL AND p.deleted_at IS NULL AND p.id <> ?`, nn, eff.dob, excludeId ?? 0))
        if (p.address_norm && p.address_norm === norm(eff.address)) add(p, 70, 'Trùng họ tên + ngày sinh + địa chỉ');
    }
    return [...found.values()].sort((a, b) => b.score - a.score);
  }
  function nextPatientCode() {
    const cur = Number(db.get("SELECT value FROM settings WHERE key = 'reception.patient_seq'")?.value ?? 0);
    let n = cur;
    for (;;) { n++; const code = 'BN' + String(n).padStart(6, '0'); if (!db.get('SELECT 1 FROM patients WHERE code = ?', code)) {
      db.run("INSERT INTO settings(key, value) VALUES ('reception.patient_seq', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", String(n)); return code; } }
  }

  // ---------- TẠO / SỬA / TÌM BỆNH NHÂN
  // opt.noConsent: nhập hồ sơ cũ (chưa có đồng ý: hồ sơ hiện cảnh báo thiếu đồng ý). opt.source: nguồn tạo (counter | kiosk | import).
  function createPatient(q, b, opt = {}) {
    const eff = {
      full_name: titleCase(b.full_name), dob: b.dob ? String(b.dob) : null, gender: genderOf(b.gender),
      phone: b.phone ? normPhone(b.phone) ?? String(b.phone) : null, email: b.email || null, address: b.address || null,
      ethnicity: b.ethnicity || null, nationality: b.nationality || 'Việt Nam', occupation: b.occupation || null,
      guardian_name: b.guardian_name ? titleCase(b.guardian_name) : null,
      guardian_phone: b.guardian_phone ? normPhone(b.guardian_phone) ?? String(b.guardian_phone) : null,
      guardian_relation: b.guardian_relation || null, allergy: b.allergy || null, medical_history: canSeeHealth(q) ? (b.medical_history || null) : null,   // tiếp tân ghi dị ứng khai lúc đăng ký, không nhập tiền sử bệnh
    };
    let idCheck = null, nid = null;
    const idErr = [];
    if (b.id_number) {
      const type = b.id_type || 'cccd';
      idCheck = checkId(type, b.id_number, eff.gender, eff.dob);
      if (idCheck.err) idErr.push('id_number: ' + idCheck.err); else nid = idCheck.number;
      eff.id_type = type; eff.id_issued_date = b.id_issued_date || null; eff.id_issued_place = b.id_issued_place || null;
    }
    const { err, age } = validatePatient(q, eff, { hasId: !!nid });
    err.push(...lenErr(b, ['full_name', 'phone', 'email', 'address', 'dob']), ...idErr);
    if (!b.consent && !opt.noConsent) err.push('consent: cần ghi nhận đồng ý xử lý dữ liệu cá nhân');
    if (err.length) fail(400, 'Dữ liệu chưa hợp lệ: ' + err.join('; '));
    const hash = nid ? C.blindHash(nid) : null;
    const dups = findDuplicates(eff, null, hash);
    const exact = dups.find(d => d.score >= 100);
    if (exact) fail(409, `Số giấy tờ đã có ở hồ sơ ${exact.code} (${exact.full_name})`);
    const threshold = q.legal.dedupe?.threshold ?? 60;
    if (dups.some(d => d.score >= threshold) && !b.confirm_new) return { created: false, duplicates: dups.filter(d => d.score >= threshold) };
    const id = (opt.inTx ? (f) => f() : (f) => db.tx(f))(() => {
      const code = nextPatientCode();
      const { id } = db.run(`INSERT INTO patients(code, branch_id, full_name, dob, gender, phone, email, address, ethnicity, nationality, occupation,
        national_id_enc, national_id_hash, guardian_name, guardian_phone, guardian_relation, allergy, medical_history,
        consent_at, consent_version, marketing_consent, created_by) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        code, opt.branch_id ?? q.user.branch_id ?? 1, eff.full_name, eff.dob, eff.gender, eff.phone, eff.email, eff.address, eff.ethnicity, eff.nationality, eff.occupation,
        nid ? C.encrypt(nid) : null, hash, eff.guardian_name, eff.guardian_phone, eff.guardian_relation, eff.allergy, eff.medical_history,
        b.consent ? new Date().toISOString() : null, b.consent ? consentVersion(q) : null, b.marketing_consent ? 1 : 0, q.user.id ?? null);
      setExt(id, eff);
      if (b.consent) db.run('INSERT INTO patient_consents(patient_id, kind, granted, version, given_by, recorded_by) VALUES (?,?,?,?,?,?)',
        id, 'data_processing', 1, consentVersion(q), b.consent_given_by || (age != null && age < minorAge(q) ? eff.guardian_name : eff.full_name), q.user.id ?? null);
      // đồng ý nhận tin tiếp thị lúc đăng ký: lưu phiên bản nội dung, người đồng ý, người ghi, thời điểm và nguồn làm bằng chứng
      if (b.marketing_consent) db.run('INSERT INTO patient_consents(patient_id, kind, granted, version, given_by, note, recorded_by) VALUES (?,?,?,?,?,?,?)',
        id, 'marketing', 1, consentVersion(q), eff.full_name, 'nguồn: ' + (opt.source && opt.source !== 'counter' ? String(opt.source).slice(0, 30) : 'quầy tiếp đón'), q.user.id ?? null);
      return id;
    });
    q.audit('create', 'patient', id, opt.source && opt.source !== 'counter' ? { source: opt.source } : undefined);
    const p = getPatient(id);
    return { created: true, id, code: p.code, warnings: idCheck?.warnings ?? [] };
  }
  r.post('/api/reception/patients', RW, (q) => createPatient(q, q.body));

  r.get('/api/reception/patients', READ, (q) => {
    const t = String(q.query.q ?? '').trim().slice(0, 100), basic = isBasicOnly(q);
    // T-4: không có từ khóa thì chỉ trả ít bản ghi và không kèm dị ứng/BHYT/SĐT
    const limit = Math.min(Number(q.query.limit) || 20, t ? (basic ? 20 : 100) : 10);
    let rows;
    const sc = scopeSql(q, 'p.branch_id');
    if (!t) rows = db.all(`SELECT p.* FROM patients p WHERE p.deleted_at IS NULL AND p.merged_into IS NULL AND ${sc.sql} ORDER BY p.id DESC LIMIT ?`, ...sc.params, limit);
    else {
      const conds = ['p.code = ?', "p.code LIKE ? ESCAPE '\\'", 'p.insurance_no = ?', "p.full_name LIKE ? ESCAPE '\\'", "e.name_norm LIKE ? ESCAPE '\\'"];
      const ps = [t.toUpperCase(), likeEsc(t.toUpperCase()) + '%', t.toUpperCase(), '%' + likeEsc(t) + '%', '%' + likeEsc(norm(t)) + '%'];
      const dg = digits(t);
      if (dg.length >= 3 && /^[\d\s.+\-]+$/.test(t)) { conds.push('p.phone_hash = ph_hash(?)'); ps.push(dg); }
      if (dg.length >= 9 && /^\d+$/.test(t.replace(/\s/g, ''))) { conds.push('p.national_id_hash = ?'); ps.push(C.blindHash(dg)); }
      const hits = db.all(`SELECT DISTINCT p.* FROM patients p LEFT JOIN patient_ext e ON e.patient_id = p.id
        WHERE p.deleted_at IS NULL AND (${conds.join(' OR ')}) AND ${sc.sql} ORDER BY p.id DESC LIMIT ?`, ...ps, ...sc.params, limit);
      const seen = new Set(); rows = [];
      for (const h of hits) { const p = resolve(h); if (p && !seen.has(p.id) && inScope(q, p.branch_id)) { seen.add(p.id); rows.push(p); } }   // mã cũ đã gộp tự chuyển sang hồ sơ chính
    }
    q.audit(t ? 'search' : 'list', 'patient', null, { has_query: !!t, query_len: t.length, results: rows.length });   // không ghi nội dung tìm (có thể là SĐT/CCCD)
    return rows.map(p => {
      const o = present(p, q);
      if (!t || basic) return { id: o.id, code: o.code, full_name: o.full_name, dob: o.dob, gender: o.gender };
      return { id: o.id, code: o.code, full_name: o.full_name, dob: o.dob, gender: o.gender, phone: o.phone, insurance_no: o.insurance_no, national_id_masked: o.national_id_masked, has_allergy: o.has_allergy, ...(canSeeHealth(q) ? { allergy: o.allergy } : {}) };
    });
  });

  // phải đăng ký trước các route /:id
  r.get('/api/reception/patients/duplicates', ['manager'], (q) => {
    const sc = scopeSql(q, 'p.branch_id');
    const rows = db.all(`SELECT p.*, e.name_norm, e.address_norm FROM patients p LEFT JOIN patient_ext e ON e.patient_id = p.id WHERE p.merged_into IS NULL AND p.deleted_at IS NULL AND ${sc.sql}`, ...sc.params);
    const pairs = new Map(); const key = (a, b) => a < b ? a + '-' + b : b + '-' + a;
    const put = (a, b, score, reason) => { const k = key(a.id, b.id), o = pairs.get(k); if (!o || o.score < score) pairs.set(k, { a: { id: a.id, code: a.code, full_name: a.full_name }, b: { id: b.id, code: b.code, full_name: b.full_name }, score, reason }); };
    const group = (fn, score, reason) => {
      const m = new Map();
      for (const p of rows) { const k = fn(p); if (k) (m.get(k) || m.set(k, []).get(k)).push(p); }
      for (const g of m.values()) for (let i = 0; i < g.length; i++) for (let j = i + 1; j < g.length; j++) put(g[i], g[j], score, reason);
    };
    group(p => p.national_id_hash, 100, 'Trùng số giấy tờ');
    group(p => p.name_norm && p.phone ? p.name_norm + '|' + p.phone : null, 80, 'Trùng họ tên + SĐT');
    group(p => p.name_norm && p.dob && p.address_norm ? [p.name_norm, p.dob, p.address_norm].join('|') : null, 70, 'Trùng họ tên + ngày sinh + địa chỉ');
    q.audit('scan_duplicates', 'patient', null);
    return [...pairs.values()].sort((x, y) => y.score - x.score);
  });
  r.get('/api/reception/patients/merges', ['manager'], (q) => {
    const sc = scopeSql(q, 'p.branch_id');
    return db.all(`SELECT m.id, m.primary_id, m.secondary_id, m.at, m.by_user, m.undone_at FROM patient_merges m JOIN patients p ON p.id = m.primary_id WHERE ${sc.sql} ORDER BY m.id DESC LIMIT 100`, ...sc.params);
  });

  const hasEncounters = (pid) => hasTable('clinical_encounters') && !!db.get('SELECT 1 FROM clinical_encounters WHERE patient_id = ?', pid);
  r.post('/api/reception/patients/merge/approve', ['doctor'], (q) => {   // bác sĩ xác nhận lần gộp (khác người sẽ gộp)
    if (!q.user.roles.includes('doctor')) fail(403, 'Chỉ bác sĩ được xác nhận gộp hồ sơ có bệnh án');
    const pid = Number(q.body.primary_id), sid = Number(q.body.secondary_id), reason = String(q.body.reason ?? '').trim();
    if (!pid || !sid || pid === sid) fail(400, 'Cần hai hồ sơ khác nhau (primary_id, secondary_id)');
    if (reason.length < 3) fail(400, 'reason: bắt buộc nêu lý do');
    if (!ownPatient(q, pid) || !ownPatient(q, sid)) fail(404, 'Không thấy hồ sơ');
    const { id } = db.run('INSERT INTO patient_merge_approvals(primary_id, secondary_id, doctor_id, reason) VALUES (?,?,?,?)', pid, sid, q.user.id, reason.slice(0, 500));
    q.audit('merge_approve', 'patient', pid, { approval_id: id, secondary_id: sid, reason: reason.slice(0, 500) });
    return { approval_id: id };
  });
  r.post('/api/reception/patients/merge', ['perm:reception.merge_patients'], (q) => {
    const b = q.body, pid = Number(b.primary_id), sid = Number(b.secondary_id);
    if (!pid || !sid || pid === sid) fail(400, 'Cần hai hồ sơ khác nhau (primary_id, secondary_id)');
    const P = ownPatient(q, pid), S = ownPatient(q, sid);
    if (!P || !S) fail(404, 'Không thấy hồ sơ');
    if (P.merged_into || S.merged_into) fail(409, 'Hồ sơ đã được gộp trước đó');
    const reason = String(b.reason ?? '').trim();
    if (reason.length < 3) fail(400, 'reason: bắt buộc nêu lý do gộp hồ sơ');
    if (reason.length > 500) fail(400, 'reason: quá dài (tối đa 500 ký tự)');
    // T-7: cả hai hồ sơ đều đã có bệnh án thì cần bác sĩ khác người gộp xác nhận (POST /patients/merge/approve)
    let approval = null;
    if (hasEncounters(pid) && hasEncounters(sid)) {
      const ttl = (q.legal.merge_approval_hours ?? 24) * 3600e3;
      approval = db.all('SELECT * FROM patient_merge_approvals WHERE primary_id = ? AND secondary_id = ? AND used_at IS NULL AND doctor_id <> ? ORDER BY id DESC', pid, sid, q.user.id)
        .find(a => Date.now() - parseTs(a.at) <= ttl);
      if (!approval) fail(409, 'Cả hai hồ sơ đều đã có bệnh án: cần một bác sĩ khác người gộp xác nhận trước (POST /patients/merge/approve)');
    }
    const choices = b.field_choices || {};
    const moved = {};
    const mergeId = db.tx(() => {
      if (approval) db.run('UPDATE patient_merge_approvals SET used_at = CURRENT_TIMESTAMP WHERE id = ?', approval.id);
      const upd = {};
      for (const f of MERGE_FIELDS) {
        const pick = choices[f] ?? (choices[f === 'national_id_enc' || f === 'national_id_hash' ? 'national_id' : f]);
        if (pick === 'secondary' || ((P[f] == null || P[f] === '') && S[f] != null && S[f] !== '' && pick !== 'primary')) upd[f] = S[f];
      }
      if (choices.allergy !== 'primary' && choices.allergy !== 'secondary' && P.allergy && S.allergy && norm(P.allergy) !== norm(S.allergy)) upd.allergy = P.allergy + '; ' + S.allergy;   // dị ứng: hợp nhất, không bỏ sót
      const tables = db.all("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").map(t => t.name)
        .filter(n => /^[A-Za-z_]\w*$/.test(n) && !['patients', 'patient_ext', 'patient_merges'].includes(n) && db.hasColumn(n, 'patient_id'));
      for (const t of tables) {
        const ids = db.all(`SELECT rowid AS rid FROM ${t} WHERE patient_id = ?`, sid).map(x => x.rid);
        if (ids.length) { moved[t] = ids; db.run(`UPDATE ${t} SET patient_id = ? WHERE patient_id = ?`, pid, sid); }
      }
      const keys = Object.keys(upd);
      if (keys.length) db.run(`UPDATE patients SET ${keys.map(k => k + ' = ?').join(', ')}, updated_at = CURRENT_TIMESTAMP WHERE id = ?`, ...keys.map(k => upd[k]), pid);
      db.run('UPDATE patients SET merged_into = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?', pid, sid);
      const np = getPatient(pid); setExt(pid, { ...np, id_type: null });
      return db.run('INSERT INTO patient_merges(primary_id, secondary_id, snapshot, moved, by_user, reason, approved_by) VALUES (?,?,?,?,?,?,?)',
        pid, sid, JSON.stringify({ primary: P, secondary: S }), JSON.stringify(moved), q.user.id, reason, approval?.doctor_id ?? null).id;
    });
    q.audit('merge', 'patient', pid, { merge_id: mergeId, secondary_id: sid, secondary_code: S.code, reason, approved_by: approval?.doctor_id ?? null, moved: Object.fromEntries(Object.entries(moved).map(([k, v]) => [k, v.length])) });
    return { merge_id: mergeId, primary_id: pid, moved: Object.fromEntries(Object.entries(moved).map(([k, v]) => [k, v.length])) };
  });
  r.post('/api/reception/patients/merges/:id/undo', ['perm:reception.merge_patients'], (q) => {
    const m = db.get('SELECT * FROM patient_merges WHERE id = ?', Number(q.params.id));
    if (!m) fail(404, 'Không thấy lần gộp');
    ownPatient(q, m.primary_id);
    if (m.undone_at) fail(409, 'Lần gộp này đã hoàn tác');
    const days = q.legal.merge_undo_days ?? 30;
    if (Date.now() - parseTs(m.at) > days * 86400e3) fail(409, `Quá ${days} ngày, không hoàn tác được`);
    const snap = JSON.parse(m.snapshot), moved = JSON.parse(m.moved);
    db.tx(() => {
      for (const [t, ids] of Object.entries(moved)) {
        if (!/^[A-Za-z_]\w*$/.test(t)) continue;
        for (const rid of ids) db.run(`UPDATE ${t} SET patient_id = ? WHERE rowid = ? AND patient_id = ?`, m.secondary_id, rid, m.primary_id);
      }
      db.run(`UPDATE patients SET ${MERGE_FIELDS.map(f => f + ' = ?').join(', ')}, updated_at = CURRENT_TIMESTAMP WHERE id = ?`, ...MERGE_FIELDS.map(f => snap.primary[f] ?? null), m.primary_id);
      db.run('UPDATE patients SET merged_into = NULL, updated_at = CURRENT_TIMESTAMP WHERE id = ?', m.secondary_id);
      db.run('UPDATE patient_merges SET undone_at = CURRENT_TIMESTAMP, undone_by = ? WHERE id = ?', q.user.id, m.id);
      setExt(m.primary_id, { ...snap.primary }); setExt(m.secondary_id, { ...snap.secondary });
    });
    q.audit('merge_undo', 'patient', m.primary_id, { merge_id: m.id, secondary_id: m.secondary_id });
    return { ok: true };
  });

  r.get('/api/reception/patients/by-code/:code', READ, (q) => {
    const p = db.get('SELECT * FROM patients WHERE code = ? AND deleted_at IS NULL', q.params.code.toUpperCase());
    if (!p) fail(404, 'Không thấy mã bệnh nhân');
    const main = resolve(p); if (!main) fail(404, 'Không thấy hồ sơ');
    if (!inScope(q, main.branch_id)) fail(403, OUT_OF_SCOPE);
    q.audit('view', 'patient', main.id, main.id !== p.id ? { via_old_code: p.code } : undefined);
    if (isBasicOnly(q)) return basicView(main);
    return { ...present(main, q), redirected_from: main.id !== p.id ? p.code : null };
  });

  r.get('/api/reception/patients/:id', READ, (q) => {
    const p = db.get('SELECT * FROM patients WHERE id = ? AND deleted_at IS NULL', Number(q.params.id));
    if (!p) fail(404, 'Không thấy bệnh nhân');
    if (!inScope(q, p.branch_id)) fail(403, OUT_OF_SCOPE);
    if (p.merged_into) return { merged_into: p.merged_into, code: p.code, message: 'Hồ sơ đã gộp vào hồ sơ chính' };
    q.audit('view', 'patient', p.id, isBasicOnly(q) ? { basic: true } : undefined);
    if (isBasicOnly(q)) return { patient: basicView(p) };   // T-4: thu ngân chỉ thấy thông tin cơ bản
    const warnDays = q.legal.insurance_expiry_warning_days ?? 30;
    const cards = db.all('SELECT * FROM patient_insurance WHERE patient_id = ? ORDER BY valid_to DESC, id DESC', p.id).map(c => ({ ...c, status: cardStatus(c, today(), warnDays) }));
    const age = ageOn(p.dob), alerts = [];
    if (p.allergy) alerts.push({ type: 'allergy', level: 'bad', text: canSeeHealth(q) ? 'Dị ứng: ' + p.allergy : 'Bệnh nhân có khai dị ứng: báo bác sĩ/điều dưỡng' });
    const act = cards.find(c => ['valid', 'expiring'].includes(c.status));
    if (!cards.length) alerts.push({ type: 'insurance', level: 'info', text: 'Chưa có thẻ BHYT' });
    else if (!act) alerts.push({ type: 'insurance', level: 'bad', text: 'Thẻ BHYT hết hạn hoặc chưa hiệu lực' });
    else if (act.status === 'expiring') alerts.push({ type: 'insurance', level: 'warn', text: `Thẻ BHYT sắp hết hạn (${act.valid_to})` });
    if (age != null && age < minorAge(q) && !p.guardian_name) alerts.push({ type: 'guardian', level: 'bad', text: 'Thiếu người giám hộ' });
    if (!p.consent_at) alerts.push({ type: 'consent', level: 'warn', text: 'Chưa có đồng ý xử lý dữ liệu cá nhân' });
    const noShows = db.get("SELECT COUNT(*) n FROM appointments WHERE patient_id = ? AND status = 'no_show'", p.id).n;
    if (noShows) alerts.push({ type: 'no_show', level: 'warn', text: `Đã vắng ${noShows} lịch hẹn` });
    const cns = consecutiveNoShows(p.id);
    if (cns >= noShowFlagAt(q)) alerts.push({ type: 'no_show_flag', level: 'bad', text: `Vắng ${cns} lần liên tiếp: yêu cầu đặt cọc hoặc xác nhận qua điện thoại` });
    return {
      patient: present(p, q), age, alerts, insurance: cards,
      consents: db.all('SELECT kind, granted, version, given_by, at FROM patient_consents WHERE patient_id = ? ORDER BY id DESC', p.id),
      visits: db.all('SELECT id, code, room, queue_no, status, payer, reason, registered_at FROM visits WHERE patient_id = ? ORDER BY id DESC LIMIT 20', p.id),
    };
  });

  r.put('/api/reception/patients/:id', RW, (q) => {
    const id = Number(q.params.id), p = ownPatient(q, id);
    if (!p) fail(404, 'Không thấy bệnh nhân');
    if (p.merged_into) fail(409, 'Hồ sơ đã gộp, hãy sửa hồ sơ chính');
    const b = q.body, upd = {}, diff = {};
    const set = (k, v) => { if ((p[k] ?? null) !== (v ?? null)) { upd[k] = v ?? null; diff[k] = { old: p[k] ?? null, new: v ?? null }; } };
    const eff = { ...p };
    for (const k of ['email', 'address', 'ethnicity', 'nationality', 'occupation', 'guardian_relation']) if (b[k] !== undefined) eff[k] = b[k] || null;
    if (canSeeHealth(q)) { for (const k of ['allergy', 'medical_history']) if (b[k] !== undefined) eff[k] = b[k] || null; }
    else if (b.allergy) {   // ghi không đọc lại: bổ sung vào dị ứng đã có, không ghi đè nội dung bác sĩ đã nhập
      const cur = p.allergy || '';
      if (!norm(cur).includes(norm(String(b.allergy)))) eff.allergy = cur ? cur + '; ' + String(b.allergy).slice(0, 300) : String(b.allergy).slice(0, 300);
    }
    if (b.full_name !== undefined) eff.full_name = titleCase(b.full_name);
    if (b.dob !== undefined) eff.dob = b.dob ? String(b.dob) : null;
    if (b.gender !== undefined) eff.gender = genderOf(b.gender);
    if (b.phone !== undefined) eff.phone = b.phone ? normPhone(b.phone) ?? String(b.phone) : null;
    if (b.guardian_name !== undefined) eff.guardian_name = b.guardian_name ? titleCase(b.guardian_name) : null;
    if (b.guardian_phone !== undefined) eff.guardian_phone = b.guardian_phone ? normPhone(b.guardian_phone) ?? String(b.guardian_phone) : null;
    let nid = null, idCheck = null;
    const idErr = [];
    if (b.id_number) {
      const type = b.id_type || db.get('SELECT id_type FROM patient_ext WHERE patient_id = ?', id)?.id_type || 'cccd';
      idCheck = checkId(type, b.id_number, eff.gender, eff.dob);
      if (idCheck.err) idErr.push('id_number: ' + idCheck.err); else { nid = idCheck.number; eff.id_type = type; }
    }
    const { err } = validatePatient(q, eff, { hasId: !!(nid || p.national_id_enc) });
    err.push(...lenErr(b, ['full_name', 'phone', 'email', 'address', 'dob']), ...idErr);
    if (err.length) fail(400, 'Dữ liệu chưa hợp lệ: ' + err.join('; '));
    for (const k of ['full_name', 'dob', 'gender', 'phone', 'email', 'address', 'ethnicity', 'nationality', 'occupation', 'guardian_name', 'guardian_phone', 'guardian_relation', 'allergy', 'medical_history']) set(k, eff[k]);
    if (nid) {
      const h = C.blindHash(nid);
      if (h !== p.national_id_hash) {
        const dup = db.get('SELECT code FROM patients WHERE national_id_hash = ? AND id <> ? AND merged_into IS NULL AND deleted_at IS NULL', h, id);
        if (dup) fail(409, `Số giấy tờ đã có ở hồ sơ ${dup.code}`);
        upd.national_id_enc = C.encrypt(nid); upd.national_id_hash = h; diff.national_id = { old: p.national_id_enc ? '(đã có)' : null, new: maskId(nid) };
      }
    }
    if (b.marketing_consent !== undefined && !!b.marketing_consent !== !!p.marketing_consent) fail(400, 'Đổi đồng ý tiếp thị qua POST /consents để lưu lịch sử');
    db.tx(() => {
      const keys = Object.keys(upd);
      if (keys.length) db.run(`UPDATE patients SET ${keys.map(k => k + ' = ?').join(', ')}, updated_at = CURRENT_TIMESTAMP WHERE id = ?`, ...keys.map(k => upd[k]), id);
      setExt(id, { ...eff, id_issued_date: b.id_issued_date, id_issued_place: b.id_issued_place });
      // T-5: giá trị cũ/mới của trường nhạy cảm chỉ nằm trong bảng lịch sử mã hóa, không vào audit_log (chỉ thêm, không xóa được)
      for (const [k, d] of Object.entries(diff)) {
        if (k === 'national_id') continue;
        db.run('INSERT INTO patient_history(patient_id, field, old_enc, new_enc, by_user) VALUES (?,?,?,?,?)', id, k,
          d.old == null ? null : C.encrypt(String(d.old)), d.new == null ? null : C.encrypt(String(d.new)), q.user.id);
      }
    });
    if (Object.keys(diff).length) q.audit('update', 'patient', id, { fields: Object.keys(diff) });
    return { ok: true, changed: Object.keys(diff), warnings: idCheck?.warnings ?? [] };
  });

  // CCCD đầy đủ: chỉ quản lý, bắt buộc ghi lý do, luôn ghi audit.
  r.post('/api/reception/patients/:id/national-id', ['perm:reception.view_national_id'], (q) => {
    const reason = String(q.body.reason ?? '').trim();
    if (reason.length < 3) fail(400, 'Cần nêu lý do xem số giấy tờ đầy đủ');
    const p = ownPatient(q, q.params.id);
    if (!p || !p.national_id_enc) fail(404, 'Không có số giấy tờ');
    q.audit('view_national_id', 'patient', p.id, { reason });
    return { national_id: C.decrypt(p.national_id_enc) };
  });

  // TD-01: ảnh chân dung chụp bằng webcam (≤ 300KB, chỉ jpeg/png). Xem ảnh = đọc dữ liệu cá nhân nên có audit.
  // shortcut: lưu thẳng trong SQLite; nếu ảnh nhiều/lớn thì chuyển ra kho tệp.
  r.put('/api/reception/patients/:id/photo', RW, (q) => {
    const p = ownPatient(q, q.params.id); if (!p) fail(404, 'Không thấy bệnh nhân');
    const d = String(q.body.data_url ?? '');
    if (!/^data:image\/(jpeg|png);base64,[A-Za-z0-9+/=]+$/.test(d)) fail(400, 'Ảnh phải là JPEG/PNG (data URL)', { field: 'data_url' });
    if (d.length > 400000) fail(400, 'Ảnh quá lớn (tối đa ~300KB)', { field: 'data_url' });
    db.run('INSERT INTO patient_photos(patient_id, data_url, by_user) VALUES(?,?,?) ON CONFLICT(patient_id) DO UPDATE SET data_url = excluded.data_url, by_user = excluded.by_user, at = CURRENT_TIMESTAMP', p.id, d, q.user.id);
    q.audit('update_photo', 'patient', p.id);
    return { ok: true };
  });
  r.get('/api/reception/patients/:id/photo', RW, (q) => {
    const p = ownPatient(q, q.params.id); if (!p) fail(404, 'Không thấy bệnh nhân');
    const ph = db.get('SELECT data_url, at FROM patient_photos WHERE patient_id = ?', p.id);
    q.audit('view_photo', 'patient', p.id);
    return { data_url: ph?.data_url ?? null, at: ph?.at ?? null };
  });

  r.post('/api/reception/patients/:id/consents', RW, (q) => {
    const p = ownPatient(q, q.params.id); if (!p) fail(404, 'Không thấy bệnh nhân');
    const kind = q.body.kind, granted = q.body.granted ? 1 : 0;
    if (!['data_processing', 'marketing'].includes(kind)) fail(400, 'kind: data_processing | marketing');
    // Ghi đồng ý nhận tin tiếp thị phải chứng minh được (Luật Bảo vệ dữ liệu cá nhân): người đồng ý + bằng chứng (số phiếu, kênh...)
    if (kind === 'marketing' && granted) {
      const ev = String(q.body.note ?? '').trim();
      if (!String(q.body.given_by ?? '').trim() || ev.length < 2 || ev.length > 200)
        fail(400, 'Ghi đồng ý nhận tin tiếp thị cần tên người đồng ý (given_by) và bằng chứng (note, vd. số phiếu đồng ý), tối đa 200 ký tự', { field: 'note' });
    }
    const v = consentVersion(q);
    db.tx(() => {
      db.run('INSERT INTO patient_consents(patient_id, kind, granted, version, given_by, note, recorded_by) VALUES (?,?,?,?,?,?,?)', p.id, kind, granted, v, q.body.given_by ?? null, q.body.note ?? null, q.user.id);
      if (kind === 'data_processing') db.run('UPDATE patients SET consent_at = ?, consent_version = ? WHERE id = ?', granted ? new Date().toISOString() : null, granted ? v : null, p.id);
      else db.run('UPDATE patients SET marketing_consent = ? WHERE id = ?', granted, p.id);
    });
    q.audit('consent', 'patient', p.id, { kind, granted: !!granted, version: v });
    return { ok: true, version: v };
  });

  // ---------- BHYT
  r.post('/api/reception/patients/:id/insurance', RW, (q) => {
    const p = ownPatient(q, q.params.id); if (!p) fail(404, 'Không thấy bệnh nhân');
    const b = q.body, card = String(b.card_no ?? '').replace(/\s/g, '').toUpperCase();
    if (!/^[A-Z]{2}\d{13}$/.test(card)) fail(400, 'card_no: mã thẻ BHYT phải đủ 15 ký tự (2 chữ + 13 số)');
    if (!isDate(b.valid_from) || !isDate(b.valid_to) || b.valid_to < b.valid_from) fail(400, 'valid_from/valid_to: ngày hiệu lực không hợp lệ');
    const rates = q.legal.bhyt_benefit_rates ?? [80, 95, 100];
    if (b.benefit_rate != null && !rates.includes(Number(b.benefit_rate))) fail(400, `benefit_rate: mức hưởng phải thuộc ${rates.join('/')}`);
    const row = { card_no: card, benefit_rate: b.benefit_rate ?? null, subject_code: b.subject_code ?? null, registered_place: b.registered_place ?? null, valid_from: b.valid_from, valid_to: b.valid_to, five_year_from: b.five_year_from ?? null };
    const chk = adapters.bhytGateway.check(row, today());
    const { id } = db.run(`INSERT INTO patient_insurance(patient_id, card_no, benefit_rate, subject_code, registered_place, valid_from, valid_to, five_year_from, verified_at, verify_status, verify_mode, note, created_by)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`, p.id, card, row.benefit_rate, row.subject_code, row.registered_place, row.valid_from, row.valid_to, row.five_year_from, chk.checked_at, chk.status, chk.mode, b.note ?? null, q.user.id);
    db.run('UPDATE patients SET insurance_no = ?, insurance_from = ?, insurance_to = ?, insurance_place = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?', card, row.valid_from, row.valid_to, row.registered_place, p.id);
    q.audit('create', 'patient_insurance', id, { patient_id: p.id, card: maskId(card) });
    return { id, status: chk.status, verified_at: chk.checked_at, mode: chk.mode };
  });
  r.post('/api/reception/patients/:id/insurance/verify', RW, (q) => {   // tra lại thẻ (mock)
    const p = ownPatient(q, q.params.id); if (!p) fail(404, 'Không thấy bệnh nhân');
    const c = db.get('SELECT * FROM patient_insurance WHERE patient_id = ? ORDER BY valid_to DESC, id DESC LIMIT 1', p.id);
    if (!c) fail(404, 'Chưa có thẻ BHYT');
    const chk = adapters.bhytGateway.check(c, today());
    db.run('UPDATE patient_insurance SET verified_at = ?, verify_status = ?, verify_mode = ? WHERE id = ?', chk.checked_at, chk.status, chk.mode, c.id);
    q.audit('verify', 'patient_insurance', c.id, { status: chk.status });
    return chk;
  });

  // ---------- PHÒNG, LỊCH LÀM VIỆC
  function roomOf(code) {
    let rm = db.get('SELECT * FROM reception_rooms WHERE code = ?', code);
    if (rm) return rm;
    const used = new Set(db.all('SELECT prefix FROM reception_rooms').map(x => x.prefix));
    const prefix = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').find(c => !used.has(c));
    if (!prefix) fail(400, 'Hết ký hiệu phòng (tối đa 26 phòng)');
    db.run('INSERT INTO reception_rooms(code, name, prefix) VALUES (?,?,?)', code, code, prefix);
    return db.get('SELECT * FROM reception_rooms WHERE code = ?', code);
  }
  r.get('/api/reception/rooms', [...READ, 'technician'], (q) => db.all('SELECT * FROM reception_rooms ORDER BY prefix').filter(x => !labOnly(q) || LAB_ROOM_RE.test(x.code)));
  r.post('/api/reception/rooms', ['manager'], (q) => {
    const code = String(q.body.code ?? '').trim(); if (!code) fail(400, 'Thiếu mã phòng');
    const rm = roomOf(code), b = q.body;
    if (b.name) db.run('UPDATE reception_rooms SET name = ? WHERE code = ?', String(b.name).slice(0, 120), code);
    if (b.active != null) db.run('UPDATE reception_rooms SET active = ? WHERE code = ?', b.active ? 1 : 0, code);   // TD-16: tắt = không đặt, không đăng ký được
    if (b.status != null) { if (!['active', 'maintenance'].includes(b.status)) fail(400, 'status: active | maintenance'); db.run('UPDATE reception_rooms SET status = ? WHERE code = ?', b.status, code); }
    if (b.capacity != null) { const c = Math.floor(Number(b.capacity)); if (!(c >= 1 && c <= 500)) fail(400, 'capacity: 1-500'); db.run('UPDATE reception_rooms SET capacity = ? WHERE code = ?', c, code); }
    if (b.kind != null) { if (!ROOM_KINDS.includes(b.kind)) fail(400, 'kind: ' + ROOM_KINDS.join(' | ')); db.run('UPDATE reception_rooms SET kind = ? WHERE code = ?', b.kind, code); }
    q.audit('upsert', 'room', code, { status: b.status, active: b.active }); return db.get('SELECT * FROM reception_rooms WHERE code = ?', rm.code);
  });

  r.get('/api/reception/schedules', READ, (q) =>
    db.all('SELECT * FROM doctor_schedules WHERE active = 1 AND (? IS NULL OR doctor_id = ?) ORDER BY doctor_id, weekday, start_time', q.query.doctor_id ?? null, q.query.doctor_id ?? null));
  r.post('/api/reception/schedules', ['manager'], (q) => {
    const b = q.body;
    if (!b.doctor_id || !(b.weekday >= 0 && b.weekday <= 6) || !/^\d{2}:\d{2}$/.test(b.start_time ?? '') || !/^\d{2}:\d{2}$/.test(b.end_time ?? '') || b.end_time <= b.start_time) fail(400, 'Ca làm việc không hợp lệ (doctor_id, weekday 0-6, start_time, end_time HH:mm)');
    const slot = Number(b.slot_min ?? 15); if (![5, 10, 15, 20, 30, 45, 60].includes(slot)) fail(400, 'slot_min không hợp lệ');
    const { id } = db.run('INSERT INTO doctor_schedules(doctor_id, weekday, start_time, end_time, room, slot_min) VALUES (?,?,?,?,?,?)', Number(b.doctor_id), b.weekday, b.start_time, b.end_time, b.room ?? null, slot);
    q.audit('create', 'doctor_schedule', id, b); return { id };
  });
  r.del('/api/reception/schedules/:id', ['manager'], (q) => {
    db.run('UPDATE doctor_schedules SET active = 0 WHERE id = ?', Number(q.params.id)); q.audit('deactivate', 'doctor_schedule', q.params.id); return { ok: true };
  });

  // ---------- Giờ đặt lịch: mở/đóng cửa + nghỉ trưa chung và theo bộ phận ----------
  const hhmm = (v) => /^([01]\d|2[0-3]):[0-5]\d$/.test(String(v || ''));
  const validRange = (s, e) => (!s && !e) || (hhmm(s) && hhmm(e) && e > s);
  r.get('/api/reception/booking-hours', ['manager', 'admin', 'owner'], () => {
    const h = clinicHoursFor(null);
    const depts = hasTable('hr_departments') ? db.all('SELECT name FROM hr_departments WHERE active = 1 ORDER BY name') : [];
    const rows = db.all('SELECT * FROM booking_department_hours WHERE active = 1 ORDER BY department');
    return { open_time: h.open, close_time: h.close, lunch_start: h.lunchStart, lunch_end: h.lunchEnd,
      departments: rows.map((r) => ({ name: r.department, lunch_start: r.lunch_start || '', lunch_end: r.lunch_end || '' })),
      available: depts.map((d) => d.name) };
  });
  r.put('/api/reception/booking-hours', ['manager', 'admin', 'owner'], (q) => {
    const b = q.body || {};
    const open = String(b.open_time ?? '').trim(), close = String(b.close_time ?? '').trim();
    const lunchStart = String(b.lunch_start ?? '').trim(), lunchEnd = String(b.lunch_end ?? '').trim();
    if ((open && !hhmm(open)) || (close && !hhmm(close)) || (open && !close) || (!open && close)) fail(400, 'Giờ mở/đóng cửa cần dạng HH:MM và đủ cả hai ô', { field: 'open_time' });
    if (open && close && close <= open) fail(400, 'Giờ đóng cửa phải sau giờ mở cửa', { field: 'close_time' });
    if (!validRange(lunchStart, lunchEnd)) fail(400, 'Giờ nghỉ trưa phải đủ hai ô và giờ kết thúc sau giờ bắt đầu', { field: 'lunch_start' });
    if (!hasTable('adm_config')) fail(503, 'Chưa có bảng cấu hình phòng khám');
    const putCfg = (key, value) => db.run(`INSERT INTO adm_config(key, value, updated_by, updated_at) VALUES (?,?,?,CURRENT_TIMESTAMP)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_by = excluded.updated_by, updated_at = CURRENT_TIMESTAMP`, key, value, q.user.id);
    const depts = Array.isArray(b.departments) ? b.departments : [];
    const replaceDepts = Array.isArray(b.departments);
    const seen = new Set();
    const clean = [];
    for (const d of depts) {
      const name = String(d?.name ?? '').trim().slice(0, 120);
      if (!name || seen.has(name)) continue;
      seen.add(name);
      const s = String(d?.lunch_start ?? '').trim(), e = String(d?.lunch_end ?? '').trim();
      if (!validRange(s, e)) fail(400, `Giờ nghỉ trưa của bộ phận "${name}" không hợp lệ`, { field: 'departments' });
      if (hasTable('hr_departments') && db.get('SELECT COUNT(*) n FROM hr_departments').n && !db.get('SELECT 1 FROM hr_departments WHERE name = ? AND active = 1', name)) fail(400, `Bộ phận không có: ${name}`, { field: 'departments' });
      clean.push({ name, lunch_start: s || null, lunch_end: e || null });
    }
    db.tx(() => {
      putCfg('clinic_open_time', open); putCfg('clinic_close_time', close);
      putCfg('clinic_lunch_start', lunchStart); putCfg('clinic_lunch_end', lunchEnd);
      if (replaceDepts) {
        db.run('DELETE FROM booking_department_hours');
        for (const d of clean) db.run('INSERT INTO booking_department_hours(department, lunch_start, lunch_end, active, updated_at) VALUES (?,?,?,1,CURRENT_TIMESTAMP)', d.name, d.lunch_start, d.lunch_end);
      }
    });
    q.audit('update', 'booking_hours', null, { open, close, lunch_start: lunchStart, lunch_end: lunchEnd, departments: clean.length });
    return { ok: true };
  });
  r.post('/api/reception/leaves', ['manager'], (q) => {
    const b = q.body; if (!isDate(b.date)) fail(400, 'date: YYYY-MM-DD');
    const docId = b.doctor_id ? Number(b.doctor_id) : null;
    const { id } = db.run('INSERT INTO doctor_leaves(doctor_id, date, reason, created_by) VALUES (?,?,?,?)', docId, b.date, b.reason ?? null, q.user.id);
    const affected = db.all(`SELECT id, code, patient_id, guest_name, doctor_id, start_at, status FROM appointments WHERE start_at LIKE ? AND status IN (${ACTIVE_SQL}) AND (? IS NULL OR doctor_id = ?) ORDER BY start_at`, b.date + '%', docId, docId);
    q.audit('create', 'doctor_leave', id, { date: b.date, doctor_id: docId, affected: affected.length });
    return { id, affected_appointments: affected };   // cần dời lịch hoặc báo bệnh nhân
  });
  r.get('/api/reception/leaves', READ, (q) => db.all("SELECT * FROM doctor_leaves WHERE date >= COALESCE(?, '0000') ORDER BY date", q.query.from ?? null));

  // ---------- khung giờ trống
  const isDoctor = (id) => { const u = db.get('SELECT roles, active FROM users WHERE id = ?', Number(id)); return !!u && u.active && u.roles.split(',').includes('doctor'); };
  // Giờ bận bác sĩ tự xếp: khoảng [from, to) chồng lên giờ bận nào thì không nhận lịch hẹn.
  const busyOf = (doctorId, from, to) => db.all('SELECT id, doctor_id, start_at, end_at, note FROM doctor_busy WHERE doctor_id = ? AND start_at < ? AND end_at > ? ORDER BY start_at', Number(doctorId), to, from);
  const busyAt = (doctorId, start, end) => busyOf(doctorId, start, end)[0] ?? null;
  const BUSY_MSG = 'Bác sĩ bận vào giờ này. Hãy chọn giờ khác hoặc bác sĩ khác.';
  // Giờ mở/đóng cửa và nghỉ trưa chung: adm_config, ghi đè theo chi nhánh. Chưa đặt thì không siết thêm.
  function clinicHoursFor(branchId) {
    const get = (key) => {
      let v;
      if (branchId && hasTable('adm_config_branch')) v = db.get('SELECT value FROM adm_config_branch WHERE branch_id = ? AND key = ?', branchId, key)?.value;
      if (v === undefined && hasTable('adm_config')) v = db.get('SELECT value FROM adm_config WHERE key = ?', key)?.value;
      return v || '';
    };
    return { open: get('clinic_open_time'), close: get('clinic_close_time'), lunchStart: get('clinic_lunch_start'), lunchEnd: get('clinic_lunch_end') };
  }
  function departmentOfDoctor(doctorId) {
    if (!hasTable('hr_employees')) return null;
    return db.get("SELECT department FROM hr_employees WHERE user_id = ? AND status <> 'resigned' ORDER BY id DESC LIMIT 1", doctorId)?.department || null;
  }
  function lunchFor(doctorId, branchId) {
    const dept = departmentOfDoctor(doctorId);
    if (dept && hasTable('booking_department_hours')) {
      const row = db.get('SELECT * FROM booking_department_hours WHERE department = ? AND active = 1', dept);
      if (row) return row.lunch_start && row.lunch_end ? { start: row.lunch_start, end: row.lunch_end, department: dept } : null;
    }
    const h = clinicHoursFor(branchId);
    return h.lunchStart && h.lunchEnd ? { start: h.lunchStart, end: h.lunchEnd, department: null } : null;
  }
  // Lý do không nhận lịch: ngoài giờ mở cửa hoặc trùng giờ nghỉ trưa (chung / bộ phận). null = nhận được.
  function bookingHoursBlock(q, doctorId, start, end) {
    const date = String(start || '').slice(0, 10);
    if (!isLocal(start) || String(end || '').slice(0, 10) !== date) return null;
    const doc = doctorId ? db.get('SELECT COALESCE(branch_id, 1) AS branch_id FROM users WHERE id = ?', Number(doctorId)) : null;
    const h = clinicHoursFor(doc?.branch_id ?? null);
    if (h.open && h.close && h.close > h.open && (start < `${date}T${h.open}` || end > `${date}T${h.close}`))
      return `Phòng khám chỉ nhận lịch từ ${h.open} đến ${h.close}.`;
    const lunch = doctorId ? lunchFor(doctorId, doc?.branch_id ?? null)
      : (h.lunchStart && h.lunchEnd ? { start: h.lunchStart, end: h.lunchEnd } : null);
    if (lunch && start < `${date}T${lunch.end}` && end > `${date}T${lunch.start}`)
      return lunch.department ? `Bộ phận ${lunch.department} nghỉ trưa từ ${lunch.start} đến ${lunch.end}, vui lòng chọn giờ khác.`
        : `Phòng khám nghỉ trưa từ ${lunch.start} đến ${lunch.end}, vui lòng chọn giờ khác.`;
    return null;
  }
  function shiftsFor(q, doctorId, date) {
    if (db.get('SELECT 1 FROM doctor_leaves WHERE date = ? AND (doctor_id IS NULL OR doctor_id = ?)', date, doctorId)) return { shifts: [], leave: true };
    const has = db.get('SELECT 1 FROM doctor_schedules WHERE doctor_id = ? AND active = 1', doctorId);
    if (has) return { shifts: db.all('SELECT start_time s, end_time e, slot_min m, room FROM doctor_schedules WHERE doctor_id = ? AND active = 1 AND weekday = ?', doctorId, weekday(date)).map(x => ({ ...x })) };
    const ch = q.legal.clinic_hours ?? {};
    if ((ch.closed_weekdays ?? [0]).includes(weekday(date))) return { shifts: [] };
    return { shifts: (ch.shifts ?? [['07:30', '11:30'], ['13:30', '17:00']]).map(([s, e]) => ({ s, e, m: null, room: null })) };
  }
  // opt.room / opt.service_id: loại khung giờ mà phòng bảo trì, hoặc dịch vụ cần thiết bị riêng mà không phòng nào có thiết bị rảnh (TD-16).
  // Lịch làm việc do module nhân sự giữ (ctx.services.hrSchedule.canBook) cũng loại khung giờ không được đặt (nếu có).
  function freeSlots(q, doctorId, date, duration = 15, opt = {}) {
    const { shifts } = shiftsFor(q, doctorId, date);
    // lịch hẹn đang hiệu lực + giờ bận bác sĩ tự xếp (có thể kéo dài qua nhiều ngày)
    const busy = [...db.all(`SELECT start_at, end_at FROM appointments WHERE doctor_id = ? AND start_at LIKE ? AND status IN (${ACTIVE_SQL})`, doctorId, date + '%'),
      ...busyOf(doctorId, date + 'T00:00', addDays(date, 1) + 'T00:00')];
    const nowS = nowLocal(), out = [], hs = ctx.services?.hrSchedule;
    for (const sh of shifts) {
      const step = sh.m || duration;
      for (let t = toMin(sh.s); t + duration <= toMin(sh.e); t += step) {
        const start = `${date}T${fromMin(t)}`, end = addMinutes(start, duration);
        if (start <= nowS) continue;
        if (bookingHoursBlock(q, doctorId, start, end)) continue;
        if (busy.some(b => b.start_at < end && b.end_at > start)) continue;
        const room = opt.room || sh.room;
        if (room && RM.roomBlocked(room, start, end)) continue;
        if (opt.service_id && RM.serviceRoom(opt.service_id, opt.room || null, start, end).error) continue;
        if (hs?.canBook) { let ok; try { ok = hs.canBook(doctorId, start); } catch { ok = null; } if (ok && ok.ok === false) continue; }
        out.push(start);
      }
    }
    return out;
  }
  const withinShift = (q, doctorId, start, end) => {
    const date = start.slice(0, 10);
    if (end.slice(0, 10) !== date) return false;
    return shiftsFor(q, doctorId, date).shifts.some(sh => toMin(start.slice(11)) >= toMin(sh.s) && toMin(end.slice(11)) <= toMin(sh.e))
      && !bookingHoursBlock(q, doctorId, start, end);
  };
  const isWorkingDay = (q, doctorId, date) => shiftsFor(q, doctorId ?? 0, date).shifts.length > 0;
  const nextWorkingDay = (q, doctorId, date) => { for (let i = 0; i < 60; i++) { const d = addDays(date, i); if (isWorkingDay(q, doctorId, d)) return d; } return date; };
  function firstFreeSlot(q, doctorId, fromDate, days = 14, duration = 15) {
    for (let i = 0; i < days; i++) { const s = freeSlots(q, doctorId, addDays(fromDate, i), duration); if (s.length) return s[0]; }
    return null;
  }
  // ---------- Đặt lịch của người bệnh (app, web, Zalo): có cho chọn bác sĩ không (cài đặt, mặc định tắt)
  // Tắt: người bệnh chỉ chọn ngày giờ, phòng khám tự xếp bác sĩ còn trống (bác sĩ gửi kèm bị bỏ qua). Bật: chọn bác sĩ, bận thì chọn người khác.
  const chooseDoctorOn = () => PA.setting(db, 'patientapp.booking_choose_doctor') === '1';
  const bookableDoctors = (branchId) => db.all("SELECT id, full_name, roles, COALESCE(branch_id, 1) AS branch_id FROM users WHERE active = 1 AND kind <> 'partner' ORDER BY full_name, id")
    .filter(u => u.roles.split(',').includes('doctor') && (branchId == null || branchId === '' || u.branch_id === Number(branchId))).map(({ roles, ...u }) => u);
  // Giờ còn ít nhất một bác sĩ trống trong ngày; doctors: số giờ trống của từng bác sĩ (0 = bận/nghỉ/kín cả ngày).
  function availability(q, date, branchId, duration = 15) {
    const all = new Set(), doctors = [];
    for (const d of bookableDoctors(branchId)) { const s = freeSlots(q, d.id, date, duration); for (const x of s) all.add(x); doctors.push({ id: d.id, free: s.length }); }
    return { slots: [...all].sort(), doctors };
  }
  // Bác sĩ trống đúng giờ start; ưu tiên người ít lịch nhất trong ngày rồi theo id. Không ai trống: null.
  function pickDoctor(q, branchId, start, duration = 15) {
    if (!isLocal(start)) return null;
    const day = start.slice(0, 10);
    const load = (id) => db.get(`SELECT COUNT(*) n FROM appointments WHERE doctor_id = ? AND start_at LIKE ? AND status IN (${ACTIVE_SQL})`, id, day + '%').n;
    const free = bookableDoctors(branchId).filter(d => freeSlots(q, d.id, day, duration).includes(start)).map(d => ({ d, n: load(d.id) }));
    free.sort((a, b) => a.n - b.n || a.d.id - b.d.id);
    return free[0]?.d ?? null;
  }
  const NO_DOCTOR_MSG = 'Giờ này không còn bác sĩ trống, vui lòng chọn giờ khác';

  r.get('/api/reception/slots', READ, (q) => {
    if (!isDate(q.query.date) || !q.query.doctor_id) fail(400, 'Cần doctor_id và date (YYYY-MM-DD)');
    if (!doctorInScope(q, q.query.doctor_id)) fail(403, 'Bác sĩ thuộc khu vực ngoài phạm vi của bạn');
    return { slots: freeSlots(q, Number(q.query.doctor_id), q.query.date, Number(q.query.duration) || 15, { room: q.query.room || null, service_id: q.query.service_id ? Number(q.query.service_id) : null }) };
  });

  // ---------- BẢNG LỊCH + LỊCH BẬN: bác sĩ tự xếp giờ bận của mình; quản lý xếp giúp bác sĩ trong phạm vi.
  // GET /api/reception/busy?from=YYYY-MM-DD&days=7 : mỗi bác sĩ trong phạm vi, mỗi ngày: ca làm việc, nghỉ, giờ bận, số lịch hẹn.
  const canManageBusy = (q, doctorId) => (hasRole(q, ['manager']) ? doctorInScope(q, doctorId) : Number(doctorId) === q.user.id);
  r.get('/api/reception/busy', READ_FULL, (q) => {
    const from = isDate(q.query.from) ? q.query.from : today(), n = Math.max(1, Math.min(31, Number(q.query.days) || 7));
    const days = Array.from({ length: n }, (_, i) => addDays(from, i)), lo = from + 'T00:00', hi = addDays(from, n) + 'T00:00';
    const sc = scopeSql(q, 'u.branch_id');
    const docs = db.all(`SELECT u.id, u.full_name, u.roles, COALESCE(u.branch_id, 1) AS branch_id FROM users u WHERE u.active = 1 AND u.kind <> 'partner' AND ${sc.sql} ORDER BY u.full_name, u.id`, ...sc.params)
      .filter(u => u.roles.split(',').includes('doctor'));
    const appts = new Map(db.all(`SELECT doctor_id || '|' || substr(start_at, 1, 10) k, COUNT(*) n FROM appointments WHERE start_at >= ? AND start_at < ? AND status IN (${ACTIVE_SQL}) GROUP BY k`, lo, hi).map(x => [x.k, x.n]));
    const leaves = db.all('SELECT doctor_id, date FROM doctor_leaves WHERE date >= ? AND date < ?', from, addDays(from, n));
    return {
      from, days, me: q.user.id, manage_all: hasRole(q, ['manager']),
      doctors: docs.map(d => {
        const blocks = busyOf(d.id, lo, hi);
        return { id: d.id, full_name: d.full_name, branch_id: d.branch_id, can_edit: canManageBusy(q, d.id),
          days: days.map(day => ({ date: day,
            leave: leaves.some(l => l.date === day && (l.doctor_id == null || l.doctor_id === d.id)),
            shifts: shiftsFor(q, d.id, day).shifts.map(s => ({ s: s.s, e: s.e })),
            busy: blocks.filter(b => b.start_at < addDays(day, 1) + 'T00:00' && b.end_at > day + 'T00:00').map(({ doctor_id, ...b }) => b),
            appts: appts.get(d.id + '|' + day) || 0 })) };
      }),
    };
  });
  r.post('/api/reception/busy', ['doctor', 'manager'], (q) => {
    const b = q.body, doctorId = Number(b.doctor_id || q.user.id);
    if (!isDoctor(doctorId)) fail(400, 'Chọn bác sĩ', { field: 'doctor_id' });
    if (!canManageBusy(q, doctorId)) fail(403, 'Bạn chỉ xếp được lịch bận của chính mình');
    if (!isLocal(b.start_at)) fail(400, 'Giờ bắt đầu không hợp lệ', { field: 'start_at' });
    if (!isLocal(b.end_at) || b.end_at <= b.start_at) fail(400, 'Giờ kết thúc phải sau giờ bắt đầu', { field: 'end_at' });
    if (b.end_at <= nowLocal()) fail(400, 'Khoảng giờ này đã qua', { field: 'end_at' });
    if (parseTs(b.end_at) - parseTs(b.start_at) > 31 * 864e5) fail(400, 'Mỗi lần xếp tối đa 31 ngày', { field: 'end_at' });
    const note = String(b.note ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, 200) || null;
    const clash = busyAt(doctorId, b.start_at, b.end_at);
    if (clash) fail(409, `Trùng với giờ bận đã có: ${clash.start_at.replace('T', ' ')} đến ${clash.end_at.replace('T', ' ')}`);
    const { id } = db.run('INSERT INTO doctor_busy(doctor_id, start_at, end_at, note, created_by) VALUES (?,?,?,?,?)', doctorId, b.start_at, b.end_at, note, q.user.id);
    // Lịch hẹn đã có trong giờ bận: không tự hủy, báo để lễ tân dời lịch hoặc báo người bệnh.
    const affected = db.all(`SELECT code, start_at, end_at, status FROM appointments WHERE doctor_id = ? AND status IN (${ACTIVE_SQL}) AND start_at < ? AND end_at > ? ORDER BY start_at`, doctorId, b.end_at, b.start_at);
    q.audit('create', 'doctor_busy', id, { doctor_id: doctorId, start_at: b.start_at, end_at: b.end_at, affected: affected.length });
    return { id, affected_appointments: affected };
  });
  r.del('/api/reception/busy/:id', ['doctor', 'manager'], (q) => {
    const row = db.get('SELECT * FROM doctor_busy WHERE id = ?', Number(q.params.id));
    if (!row) fail(404, 'Không thấy giờ bận');
    if (!canManageBusy(q, row.doctor_id)) fail(403, 'Bạn chỉ xóa được lịch bận của chính mình');
    db.run('DELETE FROM doctor_busy WHERE id = ?', row.id);
    q.audit('delete', 'doctor_busy', row.id, { doctor_id: row.doctor_id, start_at: row.start_at, end_at: row.end_at });
    return { ok: true };
  });

  // ---------- LỊCH HẸN
  const histPush = (a, user, action, detail) => JSON.stringify([...JSON.parse(a.history || '[]'), { at: nowLocal(), by: user?.username ?? 'public', action, ...detail }]);
  // Số lần vắng liên tiếp gần nhất của bệnh nhân (TD-22): đếm từ lịch mới nhất ngược lại, dừng ở lịch đã đến khám.
  function consecutiveNoShows(patientId) {
    if (!patientId) return 0;
    let n = 0;
    for (const a of db.all("SELECT status FROM appointments WHERE patient_id = ? AND status IN ('no_show','arrived','in_progress','done') ORDER BY start_at DESC LIMIT 20", patientId)) { if (a.status === 'no_show') n++; else break; }
    return n;
  }
  const noShowFlagAt = (q) => q.legal.noshow?.flag_after_consecutive ?? 3;
  const shiftRoom = (q, doctorId, start, end) => shiftsFor(q, doctorId, start.slice(0, 10)).shifts.find(sh => toMin(start.slice(11)) >= toMin(sh.s) && toMin(end.slice(11)) <= toMin(sh.e))?.room ?? null;
  function createAppointment(q, b, { source, user, branch_id }) {
    const err = [];
    const duration = Number(b.duration_min ?? q.legal.appointment?.default_minutes ?? 15);
    if (!(duration >= 5 && duration <= 240)) err.push('duration_min không hợp lệ');
    if (!isLocal(b.start_at)) err.push('start_at: định dạng YYYY-MM-DDTHH:mm');
    if (!b.doctor_id || !isDoctor(b.doctor_id)) err.push('doctor_id: không phải bác sĩ đang hoạt động');
    if (err.length) fail(400, err.join('; '));
    const start = b.start_at, end = addMinutes(start, duration), doctorId = Number(b.doctor_id);
    if (start < addMinutes(nowLocal(), -5)) fail(400, 'Không đặt lịch trong quá khứ');
    if (!doctorInScope(q, doctorId)) fail(403, 'Bác sĩ thuộc khu vực ngoài phạm vi của bạn');
    const branch = branch_id ?? user?.branch_id ?? 1;
    const sid = b.service_id ? Number(b.service_id) : null;
    if (sid && !db.get('SELECT 1 FROM services WHERE id = ? AND active = 1', sid)) fail(400, 'service_id: dịch vụ không tồn tại hoặc đã ngưng');
    let room = b.room || null;
    return db.tx(() => {
      if (db.get('SELECT 1 FROM doctor_leaves WHERE date = ? AND (doctor_id IS NULL OR doctor_id = ?)', start.slice(0, 10), doctorId)) fail(409, 'Bác sĩ nghỉ hoặc phòng khám nghỉ ngày này');
      if (busyAt(doctorId, start, end)) fail(409, BUSY_MSG, { busy: true });
      const hoursBlock = bookingHoursBlock(q, doctorId, start, end);
      if (hoursBlock) fail(409, hoursBlock, { hours: true });
      if (!withinShift(q, doctorId, start, end)) fail(409, 'Khung giờ nằm ngoài ca làm việc của bác sĩ');
      hrCanBook(q, doctorId, start);
      // TD-16: phòng bảo trì/tắt bị loại; dịch vụ cần thiết bị riêng chỉ đặt vào phòng có thiết bị rảnh
      if (!room) { const sb = RM.roomBlocked(shiftRoom(q, doctorId, start, end), start, end); if (sb) fail(409, sb); }
      const sr = RM.serviceRoom(sid, room, start, end);
      if (sr.error) fail(409, sr.error);
      room = sr.room ?? room;
      const ov = (col, val) => db.get(`SELECT 1 FROM appointments WHERE ${col} = ? AND status IN (${ACTIVE_SQL}) AND start_at < ? AND end_at > ?`, val, end, start);
      if (ov('doctor_id', doctorId)) fail(409, 'Khung giờ đã đầy: bác sĩ đã có lịch');
      if (room && ov('room', room)) fail(409, 'Khung giờ đã đầy: phòng đã có lịch');
      if (b.patient_id && ov('patient_id', Number(b.patient_id))) fail(409, 'Bệnh nhân đã có lịch hẹn chồng giờ');
      let code; do code = randomAppointmentCode(); while (db.get('SELECT 1 FROM appointments WHERE code = ?', code));
      const hist = JSON.stringify([{ at: nowLocal(), by: user?.username ?? 'public', action: 'create' }]);
      const { id } = db.run(`INSERT INTO appointments(code, branch_id, service_id, patient_id, guest_name, guest_phone, guest_dob, doctor_id, room, start_at, end_at, duration_min, status, reason, notes, source, followup_id, history, created_by, consent_version, consent_at)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, code, branch, sid, b.patient_id ? Number(b.patient_id) : null, b.guest_name ?? null, b.guest_phone ?? null, b.guest_dob ?? null,
        doctorId, room, start, end, duration, b.status ?? (source === 'online' ? 'pending' : 'confirmed'), b.reason ?? null, b.notes ?? null, source, b.followup_id ?? null, hist, user?.id ?? null,
        SELF_SOURCES.has(source) ? b.consent_version ?? null : null, SELF_SOURCES.has(source) && b.consent_version ? new Date().toISOString() : null);
      const phone = b.guest_phone ?? (b.patient_id ? getPatient(Number(b.patient_id))?.phone : null);
      db.run("INSERT OR IGNORE INTO reminders(kind, ref_id, patient_id, phone, channel, message) VALUES ('booking_confirm', ?, ?, ?, ?, ?)", id, b.patient_id ? Number(b.patient_id) : null, phone ?? null,
        db.get("SELECT value FROM settings WHERE key = 'reception.reminder_channel'")?.value ?? 'zalo', msgBooking(code, start));   // C-10: không đưa ghi chú vào tin
      // TD-22: vắng liên tiếp từ N lần thì cần đặt cọc hoặc xác nhận qua điện thoại
      const pid = b.patient_id ? Number(b.patient_id) : (b.guest_phone ? db.get('SELECT id FROM patients WHERE phone_hash = ph_hash(?) AND merged_into IS NULL AND deleted_at IS NULL', b.guest_phone)?.id : null);
      const ns = consecutiveNoShows(pid), flagged = ns >= noShowFlagAt(q);
      if (flagged && SELF_SOURCES.has(source)) db.run("UPDATE appointments SET status = 'pending' WHERE id = ?", id);
      return { id, code, start_at: start, end_at: end, room, branch_id: branch, ...(flagged ? { flag: 'phone_confirm_required', consecutive_no_shows: ns, flag_note: `Vắng ${ns} lần liên tiếp: cần đặt cọc hoặc xác nhận qua điện thoại` } : {}) };
    });
  }
  r.post('/api/reception/appointments', RW, (q) => {
    const b = q.body;
    if (!b.patient_id || !getPatient(Number(b.patient_id))) fail(400, 'patient_id: bệnh nhân không tồn tại');
    ownPatient(q, b.patient_id);
    if (resolve(getPatient(Number(b.patient_id))).id !== Number(b.patient_id)) fail(409, 'Hồ sơ đã gộp, dùng hồ sơ chính');
    const res = createAppointment(q, b, { source: b.source === 'followup' ? 'followup' : 'staff', user: q.user });
    q.audit('create', 'appointment', res.id, { patient_id: b.patient_id, start_at: res.start_at, doctor_id: b.doctor_id });
    return res;
  });
  // Bác sĩ chọn được khi đặt lịch: chỉ bác sĩ thuộc khu vực trong phạm vi (q.scope), kèm chi nhánh.
  r.get('/api/reception/doctors', [...READ, 'technician'], (q) => {
    const sc = scopeSql(q, 'u.branch_id');
    return db.all(`SELECT u.id, u.full_name, u.roles, u.branch_id, COALESCE(b.region_id, 1) AS region_id FROM users u LEFT JOIN branches b ON b.id = u.branch_id WHERE u.active = 1 AND u.kind <> 'partner' AND ${sc.sql} ORDER BY u.full_name`, ...sc.params)
      .filter(u => u.roles.split(',').includes('doctor')).map(({ roles, ...u }) => u);
  });
  const apptView = (a) => ({ ...a, history: JSON.parse(a.history || '[]'), qr_text: 'APPT:' + a.code,
    patient_name: a.patient_id ? db.get('SELECT full_name FROM patients WHERE id = ?', a.patient_id)?.full_name : a.guest_name,
    patient_code: a.patient_id ? db.get('SELECT code FROM patients WHERE id = ?', a.patient_id)?.code : null,
    doctor_name: db.get('SELECT full_name FROM users WHERE id = ?', a.doctor_id)?.full_name });
  r.get('/api/reception/appointments', READ_FULL, (q) => {
    const { date, doctor_id, status, patient_id, from, to } = q.query, sc = scopeSql(q, 'branch_id');
    return db.all(`SELECT * FROM appointments WHERE (? IS NULL OR start_at LIKE ?) AND (? IS NULL OR doctor_id = ?) AND (? IS NULL OR status = ?) AND (? IS NULL OR patient_id = ?)
      AND start_at >= COALESCE(?, '0000') AND start_at < COALESCE(?, '9999') AND ${sc.sql} ORDER BY start_at LIMIT 500`,
      date ?? null, (date ?? '') + '%', doctor_id ?? null, doctor_id ?? null, status ?? null, status ?? null, patient_id ?? null, patient_id ?? null, from ?? null, to ?? null, ...sc.params).map(apptView);
  });
  r.get('/api/reception/appointments/:id', READ_FULL, (q) => apptView(ownAppt(q, q.params.id)));
  r.put('/api/reception/appointments/:id/reschedule', RW, (q) => {
    const a = ownAppt(q, q.params.id);
    if (!['pending', 'confirmed'].includes(a.status)) fail(409, 'Chỉ đổi giờ được lịch chưa đến khám');
    const b = q.body; if (!isLocal(b.start_at)) fail(400, 'start_at: YYYY-MM-DDTHH:mm');
    if (b.start_at < addMinutes(nowLocal(), -5)) fail(400, 'Không đặt lịch trong quá khứ');
    const doctorId = Number(b.doctor_id ?? a.doctor_id), end = addMinutes(b.start_at, a.duration_min);
    db.tx(() => {
      if (!isDoctor(doctorId)) fail(400, 'doctor_id không hợp lệ');
      if (!doctorInScope(q, doctorId)) fail(403, 'Bác sĩ thuộc khu vực ngoài phạm vi của bạn');
      if (db.get('SELECT 1 FROM doctor_leaves WHERE date = ? AND (doctor_id IS NULL OR doctor_id = ?)', b.start_at.slice(0, 10), doctorId)) fail(409, 'Bác sĩ nghỉ ngày này');
      if (busyAt(doctorId, b.start_at, end)) fail(409, BUSY_MSG, { busy: true });
      const hoursBlock = bookingHoursBlock(q, doctorId, b.start_at, end);
      if (hoursBlock) fail(409, hoursBlock, { hours: true });
      if (!withinShift(q, doctorId, b.start_at, end)) fail(409, 'Khung giờ nằm ngoài ca làm việc của bác sĩ');
      hrCanBook(q, doctorId, b.start_at);
      const sr = RM.serviceRoom(a.service_id, a.room, b.start_at, end, a.id); if (sr.error) fail(409, sr.error);
      const ov = (col, val) => val != null && db.get(`SELECT 1 FROM appointments WHERE ${col} = ? AND id <> ? AND status IN (${ACTIVE_SQL}) AND start_at < ? AND end_at > ?`, val, a.id, end, b.start_at);
      if (ov('doctor_id', doctorId)) fail(409, 'Khung giờ đã đầy: bác sĩ đã có lịch');
      if (ov('room', a.room)) fail(409, 'Khung giờ đã đầy: phòng đã có lịch');
      if (ov('patient_id', a.patient_id)) fail(409, 'Bệnh nhân đã có lịch hẹn chồng giờ');
      db.run('UPDATE appointments SET start_at = ?, end_at = ?, doctor_id = ?, history = ? WHERE id = ?', b.start_at, end, doctorId,
        histPush(a, q.user, 'reschedule', { from: a.start_at, to: b.start_at, doctor_from: a.doctor_id, doctor_to: doctorId, reason: b.reason ?? null }), a.id);
    });
    q.audit('reschedule', 'appointment', a.id, { from: a.start_at, to: b.start_at });
    return { ok: true, start_at: b.start_at, end_at: end };
  });
  function cancelAppt(a, reasonCode, note, who, q) {
    const free = q?.legal?.appointment?.free_cancel_hours ?? 2;
    const late = Date.now() > parseTs(a.start_at) - free * 3600e3 ? 1 : 0;
    db.run("UPDATE appointments SET status = 'cancelled', cancel_reason = ?, cancel_note = ?, cancelled_at = ?, cancelled_by = ?, late_cancel = ?, history = ? WHERE id = ?",
      reasonCode, note ?? null, nowLocal(), who, late, histPush(a, q?.user, 'cancel', { reason: reasonCode, note: note ?? null }), a.id);
    if (a.followup_id) db.run("UPDATE followups SET status = 'pending', appointment_id = NULL WHERE id = ? AND status = 'booked'", a.followup_id);
    // waitlist: báo cho người đầu danh sách (theo bác sĩ hoặc bất kỳ)
    const w = db.get("SELECT w.* FROM waitlist w JOIN patients wp ON wp.id = w.patient_id WHERE w.status = 'waiting' AND (w.doctor_id IS NULL OR w.doctor_id = ?) AND COALESCE(wp.branch_id, 1) = COALESCE(?, 1) ORDER BY w.id LIMIT 1", a.doctor_id, a.branch_id);
    let notified = null;
    if (w) {
      const wp = getPatient(w.patient_id);
      db.run('UPDATE waitlist SET status = ?, notified_at = ? WHERE id = ?', 'notified', nowLocal(), w.id);
      db.run("INSERT OR IGNORE INTO reminders(kind, ref_id, patient_id, phone, channel, message, slot_at) VALUES ('waitlist', ?, ?, ?, 'zalo', ?, ?)", w.id, w.patient_id, wp?.phone ?? null, `${clinicName()}: có khung giờ trống ${a.start_at.replace('T', ' ')}. Vui lòng liên hệ phòng khám để đặt.`, a.start_at);
      notified = w.id;
    }
    return { late_cancel: !!late, waitlist_notified: notified };
  }
  r.post('/api/reception/appointments/:id/cancel', RW, (q) => {
    const a = ownAppt(q, q.params.id);
    if (!['pending', 'confirmed'].includes(a.status)) fail(409, 'Chỉ huỷ được lịch chưa đến khám');
    const code = q.body.reason_code; if (!CANCEL_REASONS[code]) fail(400, 'Bắt buộc chọn lý do huỷ: ' + Object.keys(CANCEL_REASONS).join(' | '));
    if (code === 'other' && !String(q.body.note ?? '').trim()) fail(400, 'Lý do "Khác" cần ghi chú');
    const res = db.tx(() => cancelAppt(a, code, q.body.note, q.user.username, q));
    q.audit('cancel', 'appointment', a.id, { reason: code, note: q.body.note ?? null });
    return { ok: true, ...res };
  });
  r.post('/api/reception/appointments/:id/status', RW, (q) => {
    const a = ownAppt(q, q.params.id);
    const to = q.body.status, allowed = { pending: ['confirmed'], confirmed: ['no_show'], pending_noshow: [] };
    if (to === 'no_show') {
      if (!['pending', 'confirmed'].includes(a.status)) fail(409, 'Chỉ đánh dấu vắng với lịch chưa đến khám');
      if (a.start_at > nowLocal()) fail(409, 'Chưa đến giờ hẹn, không đánh dấu vắng được');
    } else if (!(allowed[a.status] || []).includes(to)) fail(409, `Không chuyển được ${a.status} → ${to}`);
    db.run('UPDATE appointments SET status = ?, history = ? WHERE id = ?', to, histPush(a, q.user, 'status', { from: a.status, to }), a.id);
    if (to === 'no_show' && a.followup_id) db.run("UPDATE followups SET status = 'pending', appointment_id = NULL WHERE id = ? AND status = 'booked'", a.followup_id);
    q.audit('status', 'appointment', a.id, { from: a.status, to });
    return { ok: true };
  });

  r.post('/api/reception/waitlist', RW, (q) => {
    const b = q.body; if (!b.patient_id || !getPatient(Number(b.patient_id))) fail(400, 'patient_id không hợp lệ');
    ownPatient(q, b.patient_id);
    const { id } = db.run('INSERT INTO waitlist(patient_id, doctor_id, note) VALUES (?,?,?)', Number(b.patient_id), b.doctor_id ?? null, b.note ?? null);
    q.audit('create', 'waitlist', id); return { id };
  });
  r.get('/api/reception/waitlist', READ_FULL, (q) => {
    const sc = scopeSql(q, 'p.branch_id');
    return db.all(`SELECT w.*, p.full_name, p.code AS patient_code FROM waitlist w JOIN patients p ON p.id = w.patient_id WHERE w.status IN ('waiting','notified') AND ${sc.sql} ORDER BY w.id`, ...sc.params);
  });

  // ---------- ĐĂNG KÝ KHÁM (visits) & HÀNG CHỜ
  function priorityFor(q, p, b) {
    const age = ageOn(p.dob);
    const childAge = q.legal.queue_priority?.child_under_age ?? 6, eldAge = q.legal.queue_priority?.elderly_from_age ?? 75;
    let cls = 0, reason = null, manual = false;
    if (b.priority_reason) {
      if (!PRIORITY_REASONS[b.priority_reason]) fail(400, 'priority_reason không hợp lệ: ' + Object.keys(PRIORITY_REASONS).join(' | '));
      if (!String(b.priority_note ?? '').trim() && b.priority_reason !== 'on_time_appointment') fail(400, 'Cấp ưu tiên cần ghi lý do (priority_note) để kiểm tra lạm dụng');
      cls = b.priority_reason === 'emergency' ? 2 : 1; reason = b.priority_reason; manual = true;
    } else if (age != null && age < childAge) { cls = 1; reason = 'child_under_age'; }
    else if (age != null && age >= eldAge) { cls = 1; reason = 'elderly'; }
    return { cls, reason, manual };
  }
  function activeCard(p, date = today(), warn = 30) {
    const cards = db.all('SELECT * FROM patient_insurance WHERE patient_id = ? ORDER BY valid_to DESC', p.id);
    return cards.find(c => ['valid', 'expiring'].includes(cardStatus(c, date, warn)));
  }
  // Địa chỉ trang theo dõi số thứ tự (QR trên phiếu). origin chỉ nhận http(s)://host[:port] (không đường dẫn) để QR không bị chèn địa chỉ lạ.
  const qrOf = (text, px = 4) => { try { return qrSvg(String(text), px); } catch { return null; } };   // QR dài quá giới hạn thì bỏ ảnh, chuỗi vẫn trả để tạo qua /qr
  const trackPath = (q, token) => `/modules/queue_track.html?t=${token}${q.tenant?.code ? '&clinic=' + encodeURIComponent(q.tenant.code) : ''}`;
  const trackUrl = (q, token, origin) => {
    const o = /^https?:\/\/[A-Za-z0-9.\-]+(:\d{1,5})?$/.test(String(origin ?? '')) ? origin : (db.get("SELECT value FROM settings WHERE key = 'reception.public_url'")?.value ?? '').replace(/\/+$/, '');
    return (/^https?:\/\/[A-Za-z0-9.\-]+(:\d{1,5})?$/.test(o) ? o : '') + trackPath(q, token);
  };
  function registerVisit(q, b, { appointment, source } = {}) {
    const p0 = ownPatient(q, b.patient_id); if (!p0) fail(400, 'patient_id: bệnh nhân không tồn tại');
    if (p0.merged_into) fail(409, 'Hồ sơ đã gộp, dùng hồ sơ chính');
    const p = p0, payer = b.payer ?? 'self';
    if (!['self', 'bhyt', 'private_insurance'].includes(payer)) fail(400, 'payer: self | bhyt | private_insurance');
    const warnDays = q.legal.insurance_expiry_warning_days ?? 30, warnings = [];
    if (payer === 'bhyt') {
      const c = activeCard(p, today(), warnDays);
      if (!c) fail(400, 'Thẻ BHYT hết hạn, chưa hiệu lực hoặc chưa có: không chọn được hình thức khám BHYT');
      if (cardStatus(c, today(), warnDays) === 'expiring') warnings.push(`Thẻ BHYT sắp hết hạn (${c.valid_to})`);
    }
    if (p.allergy) warnings.push(canSeeHealth(q) ? 'Dị ứng: ' + p.allergy : 'Bệnh nhân có khai dị ứng: báo bác sĩ/điều dưỡng');
    const doctorId = b.doctor_id ? Number(b.doctor_id) : null;
    if (doctorId && !isDoctor(doctorId)) fail(400, 'doctor_id không hợp lệ');
    if (doctorId && !doctorInScope(q, doctorId)) fail(403, 'Bác sĩ thuộc khu vực ngoài phạm vi của bạn');
    const sid = b.service_id ? Number(b.service_id) : (appointment?.service_id ?? null);
    const nowT = nowLocal(), nowEnd = addMinutes(nowT, 15);
    let roomCode = String(b.room || appointment?.room || '').trim();
    if (sid && !roomCode) { const sr = RM.serviceRoom(sid, null, nowT, nowEnd, appointment?.id ?? null); if (sr.error) fail(409, sr.error); roomCode = sr.room || ''; }
    if (!roomCode) roomCode = doctorId ? 'BS' + doctorId : 'PK1';
    { const sr = RM.serviceRoom(sid, roomCode, nowT, nowEnd, appointment?.id ?? null); if (sr.error) fail(409, sr.error); }   // TD-16: phòng bảo trì/tắt, thiết bị cần cho dịch vụ
    const pr = priorityFor(q, p, appointment && !b.priority_reason && appointment.onTime ? { priority_reason: 'on_time_appointment' } : b);
    const res = db.tx(() => {
      const day = today();
      const dup = db.get("SELECT v.id, v.code FROM visits v WHERE v.patient_id = ? AND substr(v.registered_at,1,10) = ? AND v.status IN ('waiting','examining') AND (v.room = ? OR (? IS NOT NULL AND v.doctor_id = ?))", p.id, day, roomCode, doctorId, doctorId);
      if (dup && !b.force) fail(409, `Bệnh nhân đã đăng ký khám hôm nay (lượt ${dup.code}). Gửi force=true nếu vẫn cần đăng ký thêm`);
      const rm = roomOf(roomCode);
      const queueNo = (db.get("SELECT COALESCE(MAX(queue_no), 0) n FROM visits WHERE room = ? AND substr(registered_at,1,10) = ?", roomCode, day).n) + 1;
      const display = rm.prefix + String(queueNo).padStart(3, '0');
      const vcode = `V${day.replace(/-/g, '')}-${display}`;
      const { id } = db.run(`INSERT INTO visits(code, branch_id, patient_id, appointment_id, doctor_id, room, queue_no, priority, reason, visit_type, payer, status, registered_at, created_by)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, vcode, q.user.branch_id || 1, p.id, appointment?.id ?? null, doctorId ?? appointment?.doctor_id ?? null, roomCode, queueNo, pr.cls,
        b.reason ?? appointment?.reason ?? null, b.visit_type ?? (appointment?.followup_id ? 'followup' : 'new'), payer, 'waiting', nowLocal(), q.user.id);
      db.run('INSERT INTO reception_queue(visit_id, display_no, seq, cls, priority_reason, priority_note) VALUES (?,?,?,?,?,?)', id, display, queueNo, pr.cls, pr.reason, b.priority_note ?? null);
      // nguồn đăng ký (báo cáo TD-27) và mã theo dõi hết hạn cuối ngày (TD-26)
      db.run('INSERT INTO reception_visit_meta(visit_id, source, created_by, branch_id) VALUES (?,?,?,?)', id, source ?? (appointment ? (SELF_SOURCES.has(appointment.source) ? appointment.source : 'appointment') : 'counter'), q.user.id ?? null, q.user.branch_id || 1);
      const token = randomCode(16);
      db.run('INSERT INTO reception_track(token, visit_id, day) VALUES (?,?,?)', token, id, day);
      return { id, code: vcode, display_no: display, queue_no: queueNo, room: roomCode, track_token: token };
    });
    if (pr.manual) q.audit('priority_grant', 'visit', res.id, { reason: pr.reason, note: b.priority_note ?? null });
    q.audit('create', 'visit', res.id, { patient_id: p.id, room: roomCode, payer });
    const ahead = orderedQueue(q, roomCode, today()).filter(x => x.visit_id !== res.id && x.display_state === 'waiting').length;
    // TD-10/TD-26: QR trên phiếu mở trang theo dõi số thứ tự. qr_svg dựng sẵn ở máy chủ (không cần thư viện ở trình duyệt).
    const url = trackUrl(q, res.track_token, b.origin);
    sweepQueueNotify();
    return { ...res, priority: pr.cls, priority_reason: pr.reason, warnings, qr: `VISIT:${res.code}|BN:${p.code}|${res.display_no}`, qr_url: url, qr_svg: qrOf(url, 4), track_path: trackPath(q, res.track_token), patients_ahead: ahead, patient_code: p.code };
  }
  r.post('/api/reception/visits', RW, (q) => {
    if (q.tenant?.status === 'read_only' && q.body.priority_reason !== 'emergency')
      fail(402, 'Phòng khám đang ở chế độ chỉ đọc do quá hạn thanh toán: chỉ tiếp nhận ca cấp cứu (priority_reason = emergency). Liên hệ chủ phòng khám để gia hạn.', { tenant_status: 'read_only' });
    return registerVisit(q, q.body);
  });
  r.get('/api/reception/visits', READ, (q) => {
    const day = q.query.date ?? today(), sc = scopeSql(q, 'v.branch_id');
    const rows = db.all(`SELECT v.id, v.code, v.patient_id, p.code AS patient_code, p.full_name, v.room, v.queue_no, rq.display_no, v.priority, v.status, v.payer, v.reason, v.registered_at
      FROM visits v JOIN patients p ON p.id = v.patient_id LEFT JOIN reception_queue rq ON rq.visit_id = v.id
      WHERE substr(v.registered_at,1,10) = ? AND (? IS NULL OR v.room = ?) AND (? IS NULL OR v.patient_id = ?) AND ${sc.sql} ORDER BY v.id DESC LIMIT 500`,
      day, q.query.room ?? null, q.query.room ?? null, q.query.patient_id ?? null, q.query.patient_id ?? null, ...sc.params);
    if (isBasicOnly(q)) for (const x of rows) delete x.reason;   // T-4: lý do khám là dữ liệu sức khỏe
    return rows;
  });

  // Check-in lịch hẹn (bằng nút, mã hẹn hoặc QR). Dùng chung cho lễ tân và kiosk (opt.source = 'kiosk').
  function doCheckin(q, a, body, opt = {}) {
    if (!['pending', 'confirmed'].includes(a.status)) fail(409, 'Lịch hẹn không ở trạng thái chờ đến khám');
    if (a.start_at.slice(0, 10) !== today()) fail(409, 'Chỉ check-in trong đúng ngày hẹn');
    let pid = a.patient_id;
    if (!pid) { pid = Number(body.patient_id); if (!pid || !getPatient(pid)) fail(400, 'Lịch đặt online: cần gắn hồ sơ bệnh nhân (patient_id) khi check-in'); }
    if (a.consent_version && !db.get("SELECT 1 FROM patient_consents WHERE patient_id = ? AND kind = 'data_processing' AND version = ? AND note LIKE ?", pid, a.consent_version, '%' + a.code + '%')) {   // T-8: chuyển đồng ý đặt online sang hồ sơ
      const pp = getPatient(pid);
      db.run('INSERT INTO patient_consents(patient_id, kind, granted, version, given_by, note, at, recorded_by) VALUES (?,?,?,?,?,?,?,?)', pid, 'data_processing', 1, a.consent_version, a.guest_name ?? pp.full_name,
        `Đặt lịch online ${a.code}, đồng ý lúc ${a.consent_at}`, a.consent_at ? a.consent_at.replace('T', ' ').slice(0, 19) : null, q.user.id);
      if (!pp.consent_at) db.run('UPDATE patients SET consent_at = ?, consent_version = ? WHERE id = ?', a.consent_at, a.consent_version, pid);
    }
    const grace = q.legal.appointment?.on_time_minutes ?? 15, t = parseTs(a.start_at), nowT = Date.now();
    const onTime = nowT >= t - grace * 60e3 && nowT <= t + grace * 60e3;
    const v = registerVisit(q, { ...body, patient_id: pid, doctor_id: a.doctor_id, room: body.room || a.room, reason: body.reason ?? a.reason }, { appointment: { ...a, onTime }, source: opt.source });
    db.run("UPDATE appointments SET status = 'arrived', patient_id = ?, visit_id = ?, history = ? WHERE id = ?", pid, v.id, histPush(a, q.user, 'checkin', { visit_id: v.id, via: opt.via ?? 'button' }), a.id);
    if (a.followup_id) db.run("UPDATE followups SET status = 'attended' WHERE id = ?", a.followup_id);
    q.audit('checkin', 'appointment', a.id, { visit_id: v.id, via: opt.via ?? 'button' });
    // Lịch đặt trên app bệnh nhân: liên kết hồ sơ với tài khoản app (cách C). Lỗi ở đây không chặn check-in.
    let appLink;
    try { appLink = ctx.services.pa_booking?.onCheckin?.({ appointment: a, patientId: pid, visitId: v.id, user: q.user, idChecked: !!body.id_checked }); }
    catch (e) { appLink = { linked: false, error: e.message }; }
    // TD-11: đến sớm hơn 30 phút hoặc muộn quá 15 phút: cảnh báo để lễ tân xử lý
    const earlyMin = q.legal.appointment?.early_warning_minutes ?? 30, lateMin = q.legal.appointment?.late_warning_minutes ?? 15, diff = (Date.now() - parseTs(a.start_at)) / 60000;
    const timing = diff < -earlyMin ? { timing: 'early', timing_warning: `Đến sớm ${Math.round(-diff)} phút so với giờ hẹn` } : diff > lateMin ? { timing: 'late', timing_warning: `Đến muộn ${Math.round(diff)} phút so với giờ hẹn` } : { timing: 'on_time' };
    return { ...v, on_time: onTime, ...timing, ...(appLink ? { app_link: appLink } : {}) };
  }
  r.post('/api/reception/appointments/:id/checkin', RW, (q) => doCheckin(q, ownAppt(q, q.params.id), q.body));

  // ---------- hàng chờ
  const slidingAvg = (room, day) => {
    const rows = db.all("SELECT started_at, finished_at FROM visits WHERE room = ? AND status = 'done' AND started_at IS NOT NULL AND finished_at IS NOT NULL ORDER BY id DESC LIMIT 10", room);
    const ds = rows.map(x => (parseTs(x.finished_at) - parseTs(x.started_at)) / 60000).filter(x => x > 0 && x < 600);
    return ds.length ? ds.reduce((a, b) => a + b, 0) / ds.length : 15;
  };
  function derive(v) {
    if (v.status === 'examining') return 'examining'; if (v.status === 'done') return 'done'; if (v.status === 'cancelled') return 'left';
    return v.state === 'lab_wait' ? 'lab_wait' : v.state === 'called' ? 'called' : 'waiting';
  }
  // technician (không có vai trò hàng chờ khác): chỉ phòng XN/CĐHA và không thấy lý do khám/lý do ưu tiên
  const labOnly = (q) => !!q?.user && q.user.roles.includes('technician') && !QUEUE_ROLES.some(x => q.user.roles.includes(x));
  function orderedQueue(q, room, day, opt = {}) {
    const sc = opt.noScope ? { sql: '1=1', params: [] } : scopeSql(q, 'v.branch_id');
    const rows = db.all(`SELECT v.id AS visit_id, v.room, v.branch_id, v.patient_id, v.doctor_id, v.queue_no, v.status, v.registered_at, v.started_at, v.finished_at, v.reason, p.full_name, p.code AS patient_code,
      rq.display_no, rq.seq, rq.cls, rq.priority_reason, rq.state, rq.calls, rq.absent_count, rq.boost
      FROM visits v JOIN reception_queue rq ON rq.visit_id = v.id JOIN patients p ON p.id = v.patient_id
      WHERE substr(v.registered_at,1,10) = ? AND (? IS NULL OR v.room = ?) AND ${sc.sql}`, day, room ?? null, room ?? null, ...sc.params).map(x => ({ ...x, display_state: derive(x) }));
    const out = [];
    const rooms = [...new Set(rows.map(x => x.room))].sort();
    const k = q.legal.queue_priority?.normal_per_priority ?? 3, alertMin = q.legal.queue?.wait_alert_minutes ?? 45;
    for (const rm of rooms) {
      const mine = rows.filter(x => x.room === rm);
      const waiting = mine.filter(x => x.display_state === 'waiting');
      const emerg = waiting.filter(x => x.cls === 2).sort((a, b) => a.seq - b.seq);
      const boosted = waiting.filter(x => x.cls !== 2 && x.boost > 0).sort((a, b) => a.boost - b.boost);
      const rest = waiting.filter(x => x.cls !== 2 && !(x.boost > 0));
      const P = rest.filter(x => x.cls === 1).sort((a, b) => a.seq - b.seq), N = rest.filter(x => x.cls === 0).sort((a, b) => a.seq - b.seq);
      // bắt đầu từ số lượt thường đã gọi liên tiếp gần nhất (chưa gọi ai: ưu tiên đi trước)
      const last = db.all("SELECT cls FROM queue_calls WHERE room = ? AND day = ? AND kind = 'call' ORDER BY id DESC LIMIT ?", rm, day, k);
      let consec = last.length ? 0 : k; if (last.length) { for (const c of last) { if (c.cls === 0) consec++; else break; } }
      const ordered = [...emerg, ...boosted];
      const p = [...P], n = [...N];
      while (p.length || n.length) {
        if (p.length && (consec >= k || !n.length)) { ordered.push(p.shift()); consec = 0; }
        else { ordered.push(n.shift()); consec++; }
      }
      const avg = slidingAvg(rm, day), nowT = Date.now();
      ordered.forEach((x, i) => { x.position = i + 1; x.wait_minutes = Math.max(0, Math.round((nowT - parseTs(x.registered_at)) / 60000)); x.est_wait_minutes = Math.round(avg * i); x.wait_alert = x.wait_minutes > alertMin; });
      const others = mine.filter(x => x.display_state !== 'waiting').sort((a, b) => a.seq - b.seq);
      for (const o of others) { o.wait_minutes = Math.max(0, Math.round((nowT - parseTs(o.registered_at)) / 60000)); o.wait_alert = false; }
      out.push(...ordered, ...others);
    }
    if (labOnly(q)) return out.filter(x => LAB_ROOM_RE.test(x.room)).map(({ reason, priority_reason, doctor_id, ...x }) => x);
    return out;
  }
  r.get('/api/reception/queue', QUEUE_CALL_ROLES, (q) => {
    const day = q.query.date ?? today();
    return { date: day, wait_alert_minutes: q.legal.queue?.wait_alert_minutes ?? 45, items: orderedQueue(q, q.query.room, day) };
  });
  const speech = (q, v, withName) => `Mời bệnh nhân số ${v.display_no.split('').join(' ')}${withName ? ', ' + v.full_name : ''}, vào phòng ${v.room}`;
  const logCall = (q, v, kind, sp) => db.run('INSERT INTO queue_calls(visit_id, room, day, cls, kind, speech, by_user) VALUES (?,?,?,?,?,?,?)', v.visit_id, v.room, today(), v.cls, kind, sp, q.user.id);
  r.post('/api/reception/queue/call-next', QUEUE_CALL_ROLES, (q) => {
    const room = String(q.body.room ?? '').trim(); if (!room) fail(400, 'Cần room');
    if (labOnly(q) && !LAB_ROOM_RE.test(room)) fail(403, 'Kỹ thuật viên chỉ gọi số ở phòng xét nghiệm/CĐHA');
    const res = db.tx(() => {
      const next = orderedQueue(q, room, today()).find(x => x.display_state === 'waiting');
      if (!next) return null;
      const sp = speech(q, next, !!q.body.with_name);
      db.run("UPDATE reception_queue SET state = 'called', calls = 1 WHERE visit_id = ?", next.visit_id);
      logCall(q, next, 'call', sp);
      return { visit_id: next.visit_id, display_no: next.display_no, room, speech: sp, patient_code: next.patient_code };
    });
    if (!res) return { empty: true };
    q.audit('call', 'visit', res.visit_id, { room }); sweepQueueNotify(); return res;
  });
  r.post('/api/reception/queue/:id/recall', QUEUE_CALL_ROLES, (q) => {
    const id = Number(q.params.id), v = orderedQueue(q, null, today()).find(x => x.visit_id === id);
    if (!v) fail(404, 'Không thấy lượt khám trong hàng chờ hôm nay');
    if (v.display_state !== 'called') fail(409, 'Lượt khám chưa ở trạng thái đã gọi');
    const max = q.legal.queue?.max_calls ?? 3, back = q.legal.queue?.absent_push_back ?? 5;
    const res = db.tx(() => {
      if (v.calls < max) {
        const sp = speech(q, v, !!q.body.with_name);
        db.run('UPDATE reception_queue SET calls = calls + 1 WHERE visit_id = ?', id); logCall(q, v, 'recall', sp);
        return { absent: false, calls: v.calls + 1, speech: sp };
      }
      // đã gọi đủ số lần: tạm vắng, đẩy xuống sau N người
      const line = orderedQueue(q, v.room, today()).filter(x => x.display_state === 'waiting');
      const target = line[Math.min(back, line.length) - 1];
      const seq = target ? target.seq + 0.5 : v.seq, cls = target ? target.cls : v.cls;
      db.run("UPDATE reception_queue SET state = 'waiting', calls = 0, absent_count = absent_count + 1, seq = ?, cls = ?, boost = 0 WHERE visit_id = ?", seq, cls === 2 ? 1 : cls, id);
      logCall(q, v, 'absent', 'Tạm vắng, đẩy lùi ' + back + ' vị trí');
      return { absent: true, pushed_back: back };
    });
    q.audit(res.absent ? 'queue_absent' : 'recall', 'visit', id); return res;
  });
  r.post('/api/reception/queue/:id/restore', QUEUE_ROLES, (q) => {   // bệnh nhân vắng quay lại: lên đầu hàng thường
    const id = Number(q.params.id);
    const v = orderedQueue(q, null, today()).find(x => x.visit_id === id); if (!v) fail(404, 'Không thấy lượt khám');
    const boost = (db.get('SELECT COALESCE(MAX(boost),0) m FROM reception_queue').m) + 1;
    db.run("UPDATE reception_queue SET state = 'waiting', calls = 0, boost = ? WHERE visit_id = ?", boost, id);
    q.audit('queue_restore', 'visit', id); return { ok: true };
  });
  r.post('/api/reception/queue/:id/state', QUEUE_ROLES, (q) => {
    const id = Number(q.params.id), to = q.body.state;
    const v = orderedQueue(q, null, today()).find(x => x.visit_id === id); if (!v) fail(404, 'Không thấy lượt khám trong hàng chờ hôm nay');
    const from = v.display_state;
    const flow = { examining: ['called', 'waiting'], lab_wait: ['examining'], returned: ['lab_wait'], done: ['examining', 'lab_wait'], left: ['waiting', 'called', 'lab_wait'] };
    if (!flow[to]) fail(400, 'state: examining | lab_wait | returned | done | left');
    if (!flow[to].includes(from)) fail(409, `Không chuyển được ${from} → ${to}`);
    let reason = null;
    if (to === 'done' && !q.user.roles.includes('doctor')) fail(403, 'Chỉ bác sĩ được kết thúc lượt khám (hoàn tất qua clinical/finish)');   // T-6
    if (to === 'left') {
      reason = String(q.body.reason ?? '').trim();
      if (reason.length < 3) fail(400, 'reason: bắt buộc nêu lý do bệnh nhân bỏ về');
      if (reason.length > 300) fail(400, 'reason: quá dài (tối đa 300 ký tự)');
      const used = (hasTable('clinical_encounters') && db.get('SELECT 1 FROM clinical_encounters WHERE visit_id = ?', id))
        || db.get('SELECT 1 FROM visit_services WHERE visit_id = ?', id) || db.get('SELECT 1 FROM prescriptions WHERE visit_id = ?', id);
      if (used) fail(409, 'Lượt khám đã có bệnh án/chỉ định/đơn thuốc, không đặt "bỏ về" được. Bác sĩ cần hoàn tất hoặc hủy qua clinical');
    }
    db.tx(() => {
      if (to === 'examining') { db.run("UPDATE visits SET status = 'examining', started_at = COALESCE(started_at, ?) WHERE id = ?", nowLocal(), id); db.run("UPDATE reception_queue SET state = 'waiting' WHERE visit_id = ?", id);
        if (db.get('SELECT appointment_id FROM visits WHERE id = ?', id)?.appointment_id) db.run("UPDATE appointments SET status = 'in_progress' WHERE id = (SELECT appointment_id FROM visits WHERE id = ?) AND status = 'arrived'", id); }
      else if (to === 'lab_wait') { db.run("UPDATE visits SET status = 'waiting' WHERE id = ?", id); db.run("UPDATE reception_queue SET state = 'lab_wait' WHERE visit_id = ?", id); }
      else if (to === 'returned') { const boost = (db.get('SELECT COALESCE(MAX(boost),0) m FROM reception_queue').m) + 1; db.run("UPDATE reception_queue SET state = 'waiting', boost = ?, calls = 0 WHERE visit_id = ?", boost, id); }
      else if (to === 'done') { db.run("UPDATE visits SET status = 'done', finished_at = ? WHERE id = ?", nowLocal(), id);
        db.run("UPDATE appointments SET status = 'done' WHERE id = (SELECT appointment_id FROM visits WHERE id = ?) AND status IN ('arrived','in_progress')", id);
        // I2: ghi visit_closed cùng transaction; không đổi state/hàng chờ/pickDoctor.
        ctx.services.completions?.closeVisit(q, { visit_id: id, transition: 'queue_done', source_type: 'queue_done', actor_user_id: q.user.id, occurred_at: new Date().toISOString() }); }
      else if (to === 'left') db.run("UPDATE visits SET status = 'cancelled' WHERE id = ?", id);
    });
    q.audit('queue_state', 'visit', id, reason ? { from, to, reason } : { from, to }); sweepQueueNotify(); return { ok: true, state: to === 'returned' ? 'waiting' : to };
  });
  r.post('/api/reception/queue/:id/transfer', QUEUE_ROLES, (q) => {   // chuyển phòng
    const id = Number(q.params.id), room = String(q.body.room ?? '').trim(); if (!room) fail(400, 'Cần room mới');
    if (!String(q.body.reason ?? '').trim()) fail(400, 'Cần lý do chuyển phòng');
    const v = db.get("SELECT v.room FROM visits v WHERE v.id = ? AND v.status = 'waiting'", id); if (!v) fail(404, 'Chỉ chuyển được lượt đang chờ');
    roomOf(room);
    const seq = (db.get("SELECT COALESCE(MAX(rq.seq),0) m FROM reception_queue rq JOIN visits v ON v.id = rq.visit_id WHERE v.room = ? AND substr(v.registered_at,1,10) = ?", room, today()).m) + 1;
    db.run('UPDATE visits SET room = ? WHERE id = ?', room, id); db.run("UPDATE reception_queue SET seq = ?, state = 'waiting', calls = 0 WHERE visit_id = ?", seq, id);
    q.audit('queue_transfer', 'visit', id, { from: v.room, to: room, reason: q.body.reason }); return { ok: true };
  });
  r.post('/api/reception/queue/:id/reorder', ['doctor', 'nurse', 'manager'], (q) => {   // bác sĩ đổi thứ tự (có lý do)
    const id = Number(q.params.id), before = Number(q.body.before_visit_id);
    if (!String(q.body.reason ?? '').trim()) fail(400, 'Cần lý do đổi thứ tự');
    const items = orderedQueue(q, null, today()), me = items.find(x => x.visit_id === id), tg = items.find(x => x.visit_id === before);
    if (!me || !tg || me.room !== tg.room || tg.display_state !== 'waiting') fail(400, 'Hai lượt phải cùng phòng và đang chờ');
    db.run('UPDATE reception_queue SET seq = ?, cls = ?, boost = ? WHERE visit_id = ?', tg.seq - 0.001, tg.cls, tg.boost, id);
    q.audit('queue_reorder', 'visit', id, { before: before, reason: q.body.reason }); return { ok: true };
  });
  r.get('/api/reception/queue/calls', QUEUE_CALL_ROLES, (q) => {
    const sc = scopeSql(q, 'v.branch_id');
    return db.all(`SELECT c.id, c.visit_id, c.room, c.kind, c.speech, c.at, rq.display_no FROM queue_calls c LEFT JOIN reception_queue rq ON rq.visit_id = c.visit_id
      WHERE c.day = ? AND (? IS NULL OR c.room = ?) AND EXISTS (SELECT 1 FROM visits v WHERE v.id = c.visit_id AND ${sc.sql}) ORDER BY c.id DESC LIMIT 50`, today(), q.query.room ?? null, q.query.room ?? null, ...sc.params).filter(c => !labOnly(q) || LAB_ROOM_RE.test(c.room));
  });
  // Màn hình TV công khai: GET /api/public/reception/display (modules/reception/extras.js)
  r.get('/api/reception/stats', ['manager', 'receptionist'], (q) => {
    const day = q.query.date ?? today(), sc = scopeSql(q, 'v.branch_id', 'reports'), sa = scopeSql(q, 'branch_id', 'reports');
    return {
      date: day,
      visits: db.get(`SELECT COUNT(*) n FROM visits v WHERE substr(v.registered_at,1,10) = ? AND ${sc.sql}`, day, ...sc.params).n,
      by_room: db.all(`SELECT v.room, COUNT(*) n FROM visits v WHERE substr(v.registered_at,1,10) = ? AND ${sc.sql} GROUP BY v.room`, day, ...sc.params),
      priority_by_reason: db.all(`SELECT rq.priority_reason reason, COUNT(*) n FROM visits v JOIN reception_queue rq ON rq.visit_id = v.id WHERE substr(v.registered_at,1,10) = ? AND rq.priority_reason IS NOT NULL AND ${sc.sql} GROUP BY rq.priority_reason`, day, ...sc.params),
      appointments: db.all(`SELECT status, COUNT(*) n FROM appointments WHERE start_at LIKE ? AND ${sa.sql} GROUP BY status`, day + '%', ...sa.params),
    };
  });

  // ---------- TÁI KHÁM
  function syncFromPrescriptions(q) {
    const rows = db.all(`SELECT pr.id, pr.visit_id, pr.patient_id, pr.doctor_id, pr.followup_date, pr.advice FROM prescriptions pr JOIN visits v ON v.id = pr.visit_id
      WHERE v.status = 'done' AND pr.status <> 'cancelled' AND pr.followup_date IS NOT NULL AND pr.followup_date <> ''
      AND NOT EXISTS (SELECT 1 FROM followups f WHERE f.visit_id = pr.visit_id AND f.source = 'prescription')`);
    let n = 0;
    for (const x of rows) {
      const d = String(x.followup_date).slice(0, 10); if (!isDate(d)) continue;
      const due = nextWorkingDay(q, x.doctor_id, d);
      db.run("INSERT OR IGNORE INTO followups(patient_id, visit_id, doctor_id, due_date, note, source) VALUES (?,?,?,?,?,'prescription')", x.patient_id, x.visit_id, x.doctor_id, due,
        (x.advice ? x.advice + ' ' : '') + (due !== d ? `(Bác sĩ hẹn ${d}, dời sang ngày làm việc)` : '')); n++;
    }
    return n;
  }
  function addFollowup(q, b, source) {
    const p = getPatient(Number(b.patient_id)); if (!p) fail(400, 'patient_id không hợp lệ');
    ownPatient(q, p.id);
    const doctorId = b.doctor_id ? Number(b.doctor_id) : null;
    if (doctorId && !isDoctor(doctorId)) fail(400, 'doctor_id không hợp lệ');
    if (doctorId && !doctorInScope(q, doctorId)) fail(403, 'Bác sĩ thuộc khu vực ngoài phạm vi của bạn');
    let due = b.due_date;
    const base = b.from_date && isDate(b.from_date) ? b.from_date : today();
    if (!due) {
      const days = (Number(b.after_days) || 0) + 7 * (Number(b.after_weeks) || 0) + 30 * (Number(b.after_months) || 0);
      if (!days) fail(400, 'Cần due_date hoặc after_days/after_weeks/after_months'); due = addDays(base, days);
    }
    if (!isDate(due)) fail(400, 'due_date: YYYY-MM-DD');
    const adjusted = nextWorkingDay(q, doctorId, due);
    const note = [b.note, adjusted !== due ? `(Dời từ ${due} do ngày nghỉ)` : null].filter(Boolean).join(' ') || null;
    const vid = b.visit_id ? Number(b.visit_id) : null;
    if (source === 'api' && vid && db.get("SELECT 1 FROM followups WHERE visit_id = ? AND source = 'api' AND status <> 'cancelled'", vid)) fail(409, 'Lượt khám này đã có lịch tái khám');
    const { id } = db.run('INSERT INTO followups(patient_id, visit_id, doctor_id, due_date, note, source, series_key, created_by, severe) VALUES (?,?,?,?,?,?,?,?,?)', p.id, vid, doctorId, adjusted, note, source, b.series_key ?? null, q.user.id, b.severe ? 1 : 0);
    const suggested = doctorId ? firstFreeSlot(q, doctorId, adjusted) : null;
    let appt = null;
    if (b.auto_book && suggested && doctorId) appt = bookFollowup(q, id, suggested);
    return { id, due_date: adjusted, adjusted: adjusted !== due, suggested_slot: suggested, appointment: appt };
  }
  function bookFollowup(q, fid, start) {
    const f = db.get('SELECT * FROM followups WHERE id = ?', fid);
    if (!f.doctor_id) fail(400, 'Lịch tái khám chưa có bác sĩ');
    const res = createAppointment(q, { patient_id: f.patient_id, doctor_id: f.doctor_id, start_at: start, reason: 'Tái khám', notes: f.note, followup_id: f.id }, { source: 'followup', user: q.user });
    db.run("UPDATE followups SET status = 'booked', appointment_id = ? WHERE id = ?", res.id, fid);
    return res;
  }
  r.post('/api/reception/followups', ['doctor', 'nurse', 'receptionist', 'manager'], (q) => {
    const res = addFollowup(q, q.body, q.body.source === 'manual' ? 'manual' : 'api');
    q.audit('create', 'followup', res.id, { patient_id: q.body.patient_id, due: res.due_date }); return res;
  });
  const SERIES = {
    diabetes: { label: 'Đái tháo đường', steps: [90, 180, 270, 360].map(d => ({ days: d, note: 'Tái khám đái tháo đường (HbA1c, đường huyết). Có thể cần nhịn ăn, mang kết quả xét nghiệm' })) },
    pregnancy: { label: 'Thai kỳ', steps: [12, 20, 24, 28, 32, 36, 38, 40].map(w => ({ days: w * 7, note: `Khám thai tuần ${w} (mốc tính từ ngày đầu kỳ kinh cuối)` })) },
  };
  r.post('/api/reception/followups/series', ['doctor', 'manager'], (q) => {
    const t = SERIES[q.body.template]; if (!t) fail(400, 'template: ' + Object.keys(SERIES).join(' | '));
    const start = q.body.start_date ?? today(); if (!isDate(start)) fail(400, 'start_date: YYYY-MM-DD');
    const key = 'S' + randomCode(6), out = [];
    db.tx(() => { for (const s of t.steps) out.push(addFollowup(q, { ...q.body, from_date: start, after_days: s.days, note: s.note, series_key: key, visit_id: null }, 'series')); });
    q.audit('create_series', 'followup', out[0]?.id, { template: q.body.template, n: out.length }); return { series_key: key, items: out };
  });
  r.post('/api/reception/followups/sync', RW.concat('doctor'), (q) => { const created = syncFromPrescriptions(q); q.audit('sync', 'followup', null, { created }); return { created }; });
  r.get('/api/reception/followups', READ_FULL, (q) => {   // TH-1: GET không ghi; tạo tái khám từ đơn qua POST /followups/sync, khi khởi động và định kỳ
    const lostDays = q.legal.followup?.lost_after_days ?? 30, t = today();
    const sc = scopeSql(q, 'p.branch_id');
    return db.all(`SELECT f.*, p.full_name, p.code AS patient_code, p.phone FROM followups f JOIN patients p ON p.id = f.patient_id
      WHERE (? IS NULL OR f.status = ?) AND f.due_date >= COALESCE(?, '0000') AND f.due_date <= COALESCE(?, '9999') AND (? IS NULL OR f.patient_id = ?) AND ${sc.sql} ORDER BY f.due_date LIMIT 500`,
      q.query.status ?? null, q.query.status ?? null, q.query.from ?? null, q.query.to ?? null, q.query.patient_id ?? null, q.query.patient_id ?? null, ...sc.params)
      .map(f => ({ ...f, overdue: f.status === 'pending' && f.due_date < t, lost: f.status === 'pending' && f.due_date < addDays(t, -lostDays) }));
  });
  r.post('/api/reception/followups/:id/book', RW, (q) => {
    const f = db.get('SELECT * FROM followups WHERE id = ?', Number(q.params.id)); if (!f) fail(404, 'Không thấy lịch tái khám');
    ownPatient(q, f.patient_id);
    if (f.status !== 'pending') fail(409, 'Lịch tái khám không ở trạng thái chờ đặt');
    const start = q.body.start_at ?? (f.doctor_id ? firstFreeSlot(q, f.doctor_id, f.due_date) : null);
    if (!start) fail(409, 'Không có khung giờ trống');
    const res = bookFollowup(q, f.id, start);   // createAppointment tự mở giao dịch
    q.audit('book', 'followup', f.id, { appointment_id: res.id }); return res;
  });
  r.post('/api/reception/followups/:id/cancel', RW.concat('doctor'), (q) => {
    if (!String(q.body.reason ?? '').trim()) fail(400, 'Cần lý do huỷ');
    const f = db.get('SELECT * FROM followups WHERE id = ?', Number(q.params.id)); if (!f) fail(404, 'Không thấy lịch tái khám');
    ownPatient(q, f.patient_id);
    db.run("UPDATE followups SET status = 'cancelled', note = COALESCE(note,'') || ' [Huỷ: ' || ? || ']' WHERE id = ?", String(q.body.reason), f.id);
    q.audit('cancel', 'followup', f.id, { reason: q.body.reason }); return { ok: true };
  });

  // TH-1: đồng bộ tái khám từ đơn thuốc khi khởi động và mỗi 15 phút (không dùng GET để ghi)
  const autoSync = () => {
    try {
      if (!hasTable('prescriptions')) return;
      const n = db.tx(() => syncFromPrescriptions({ legal: ctx.legal.get() }));
      if (n) db.run("INSERT INTO audit_log(action, entity, entity_id, detail) VALUES ('sync_auto','followup',NULL,?)", JSON.stringify({ created: n }));
    } catch { /* CSDL đang đóng hoặc chưa sẵn sàng */ }
  };
  const autoSyncLeader = runtime.leaderOnly(autoSync);   // ghi dữ liệu nền: chỉ tiến trình chủ
  autoSyncLeader();
  const syncTimer = setInterval(autoSyncLeader, 15 * 60e3); syncTimer.unref?.();

  // ---------- NHẮC (SMS/Zalo: mock)
  // TD-19: lịch hẹn nhắc 24 giờ và 2 giờ trước; không gửi trong khung yên tĩnh (mặc định 21:00-07:00, đặt settings 'reception.quiet_hours' = '' để tắt).
  // Chi nhánh của một tin nhắc: theo bệnh nhân, hoặc theo lịch hẹn/lượt khám mà tin gắn vào.
  const remBranch = (m) => (m.patient_id ? getPatient(m.patient_id)?.branch_id : null)
    ?? (m.kind.startsWith('appointment') || m.kind === 'booking_confirm' ? db.get('SELECT branch_id FROM appointments WHERE id = ?', m.ref_id)?.branch_id : null) ?? 1;
  const quietWin = () => { const v = db.get("SELECT value FROM settings WHERE key = 'reception.quiet_hours'")?.value ?? '21:00-07:00'; const m = /^(\d{2}:\d{2})-(\d{2}:\d{2})$/.exec(v); return m ? [m[1], m[2]] : null; };
  const inQuiet = (hhmm, w) => !!w && (w[0] > w[1] ? (hhmm >= w[0] || hhmm < w[1]) : (hhmm >= w[0] && hhmm < w[1]));
  const afterQuiet = (local) => {   // dời giờ gửi ra khỏi khung yên tĩnh: về giờ kết thúc khung (ngày sau nếu đang ở phần trước nửa đêm)
    const w = quietWin(); if (!inQuiet(local.slice(11, 16), w)) return local;
    const day = (w[0] > w[1] && local.slice(11, 16) >= w[0]) ? addDays(local.slice(0, 10), 1) : local.slice(0, 10);
    return `${day}T${w[1]}`;
  };
  r.post('/api/reception/reminders/generate', ['manager', 'receptionist'], (q) => {
    const ch = db.get("SELECT value FROM settings WHERE key = 'reception.reminder_channel'")?.value ?? 'zalo';
    const hours = q.legal.appointment?.reminder_hours ?? 24, near = q.legal.appointment?.reminder_near_hours ?? 2;
    let n = 0;
    for (const a of db.all("SELECT * FROM appointments WHERE status IN ('pending','confirmed') AND start_at > ? AND start_at <= ?", nowLocal(), addMinutes(nowLocal(), (hours + 24) * 60))) {
      if (!inScope(q, a.branch_id)) continue;
      const phone = a.guest_phone ?? getPatient(a.patient_id)?.phone ?? null;
      for (const [kind, h] of [['appointment', hours], ['appointment_2h', near]]) {
        const at = afterQuiet(addMinutes(a.start_at, -h * 60));
        if (at >= a.start_at) continue;   // sau khi dời đã quá giờ hẹn: bỏ
        n += db.run("INSERT OR IGNORE INTO reminders(kind, ref_id, patient_id, phone, channel, message, send_after) VALUES (?, ?, ?, ?, ?, ?, ?)", kind, a.id, a.patient_id, phone, ch,
          msgAppt(a.code, a.start_at), at).changes;
      }
    }
    const soon = addDays(today(), q.legal.followup?.reminder_days ?? 3);
    const sf = scopeSql(q, 'p.branch_id');
    for (const f of db.all(`SELECT f.*, p.phone FROM followups f JOIN patients p ON p.id = f.patient_id WHERE f.status = 'pending' AND f.due_date <= ? AND ${sf.sql}`, soon, ...sf.params))
      n += db.run("INSERT OR IGNORE INTO reminders(kind, ref_id, patient_id, phone, channel, message, send_after) VALUES ('followup', ?, ?, ?, ?, ?, ?)", f.id, f.patient_id, f.phone, ch,
        msgFollowup(f.due_date), afterQuiet(nowLocal())).changes;
    return { queued: n };
  });
  const SOURCE_KINDS = ['appointment', 'appointment_2h', 'booking_confirm'];
  const REMIND_MAX_DELAY_MIN = 24 * 60;   // tin bị cổng dời (429 / 409) quá 24 giờ so với giờ gửi dự kiến thì bỏ
  // Trước khi gửi: null (gửi được) | { skip: lý do } (bỏ, ghi lý do) | { hold: lý do } (giữ trong hàng đợi, chưa gửi).
  function remGuard(m, now) {
    if (SOURCE_KINDS.includes(m.kind)) {
      const a = db.get('SELECT status, source, start_at FROM appointments WHERE id = ?', m.ref_id);
      if (!a || !['pending', 'confirmed'].includes(a.status)) return { skip: 'Lịch hẹn đã huỷ hoặc không còn hiệu lực' };
      if (m.kind === 'booking_confirm') {
        if (a.start_at < now) return { skip: 'Đã quá giờ hẹn, không cần xác nhận đặt lịch' };
        // Lịch người ngoài tự đặt (online / app / Zalo) chưa được nhân viên xác nhận: không gửi tin tới số do người ngoài nhập.
        if (SELF_SOURCES.has(a.source) && a.status !== 'confirmed') return { hold: 'Lịch đặt online chờ nhân viên xác nhận, chưa gửi tin tới số do người đặt nhập' };
      }
    } else if (m.kind === 'followup') {
      if (!['pending', 'booked'].includes(db.get('SELECT status FROM followups WHERE id = ?', m.ref_id)?.status)) return { skip: 'Lịch tái khám đã huỷ hoặc đã hoàn tất' };
    } else if (m.kind === 'waitlist') {
      if (db.get('SELECT status FROM waitlist WHERE id = ?', m.ref_id)?.status !== 'notified') return { skip: 'Người chờ đã huỷ hoặc đã được xếp lịch' };
    }
    if (m.planned_at && addMinutes(m.planned_at, REMIND_MAX_DELAY_MIN) < now) return { skip: 'Bị dời quá 24 giờ so với giờ gửi dự kiến (gửi bị giới hạn), không gửi nữa' };
    return null;
  }
  r.post('/api/reception/reminders/dispatch', ['manager'], (q) => {
    let sent = 0, skipped = 0, deferred = 0, failed = 0;
    const now = nowLocal();
    if (inQuiet(now.slice(11, 16), quietWin())) return { sent, skipped, deferred: db.get("SELECT COUNT(*) n FROM reminders WHERE status = 'queued'").n, failed, quiet_hours: true, mode: notifierMode(), note: notifierNote() };
    for (const m of db.all("SELECT * FROM reminders WHERE status = 'queued'")) {
      if (!inScope(q, remBranch(m))) continue;
      const g = remGuard(m, now);   // kiểm lại bản ghi gốc của tin trước khi gửi (mọi loại tin gắn với lịch hẹn)
      if (g?.skip) { db.run("UPDATE reminders SET status = 'skipped', error = ? WHERE id = ?", g.skip, m.id); skipped++; continue; }
      if (g?.hold) { db.run('UPDATE reminders SET error = ? WHERE id = ?', g.hold, m.id); deferred++; continue; }
      if (m.send_after && m.send_after > now) { deferred++; continue; }
      if (!m.phone && !m.patient_id) { db.run("UPDATE reminders SET status = 'skipped' WHERE id = ?", m.id); skipped++; continue; }
      const res = notifyRem(m);
      if (res.skip) { db.run("UPDATE reminders SET status = 'skipped', error = ? WHERE id = ?", res.skip, m.id); skipped++; continue; }
      if (res.ok) { db.run("UPDATE reminders SET status = 'sent', mode = ?, channel = ?, sent_at = ?, attempts = attempts + 1, error = NULL WHERE id = ?", res.mode, res.channel ?? m.channel, now, m.id); sent++; continue; }
      if (res.defer) { db.run('UPDATE reminders SET send_after = ?, error = ?, planned_at = COALESCE(planned_at, ?) WHERE id = ?', addMinutes(now, 30), String(res.error).slice(0, 200), m.send_after || now, m.id); deferred++; continue; }   // 429 / 409 của cổng SMS: dời lại, không tính lần thử
      if (res.fatal) { db.run("UPDATE reminders SET status = 'failed', attempts = attempts + 1, error = ? WHERE id = ?", String(res.error).slice(0, 200), m.id); failed++; continue; }   // 400 / 503: lỗi rõ, không thử lại
      // lỗi: đổi Zalo sang SMS, thử lại tối đa 3 lần rồi mới đánh dấu failed
      const tries = (m.attempts ?? 0) + 1;
      db.run('UPDATE reminders SET attempts = ?, channel = ?, status = ? WHERE id = ?', tries, m.channel === 'zalo' ? 'sms' : m.channel, tries >= 3 ? 'failed' : 'queued', m.id);
      if (tries >= 3) failed++; else deferred++;
    }
    q.audit('dispatch_reminders', 'reminder', null, { sent, skipped, deferred, failed, mode: notifierMode() });
    return { sent, skipped, deferred, failed, mode: notifierMode(), note: notifierNote() };
  });
  // Bệnh nhân trả lời tin nhắc: 1 = xác nhận, 2 = huỷ lịch. Mock: lễ tân nhập thay; khi có nhà cung cấp thật thì webhook của họ gọi vào đây (cần đăng ký).
  r.post('/api/reception/reminders/:id/reply', RW, (q) => {
    const m = db.get('SELECT * FROM reminders WHERE id = ?', Number(q.params.id)); if (!m) fail(404, 'Không thấy tin nhắc');
    if (!m.kind.startsWith('appointment') && m.kind !== 'booking_confirm') fail(400, 'Tin này không nhận trả lời 1/2');
    const ans = String(q.body.answer ?? '').trim(); if (!['1', '2'].includes(ans)) fail(400, 'Trả lời phải là 1 (xác nhận) hoặc 2 (huỷ)', { field: 'answer' });
    const a = db.get('SELECT * FROM appointments WHERE id = ?', m.ref_id); if (a && !inScope(q, a.branch_id)) fail(403, 'Lịch hẹn thuộc khu vực ngoài phạm vi của bạn');
    if (!a || !['pending', 'confirmed'].includes(a.status)) fail(409, 'Lịch hẹn không còn ở trạng thái xác nhận/huỷ được');
    db.tx(() => {
      if (ans === '1') db.run("UPDATE appointments SET status = 'confirmed', history = ? WHERE id = ?", histPush(a, q.user, 'confirm_by_reply', {}), a.id);
      else cancelAppt(a, 'patient_busy', 'Bệnh nhân trả lời 2 qua tin nhắc', q.user.username, q);
      db.run('UPDATE reminders SET reply = ? WHERE id = ?', ans === '1' ? 'confirm' : 'cancel', m.id);
    });
    q.audit(ans === '1' ? 'confirm_by_reply' : 'cancel_by_reply', 'appointment', a.id);
    return { ok: true, status: ans === '1' ? 'confirmed' : 'cancelled' };
  });
  r.get('/api/reception/reminders', ['manager', 'receptionist'], (q) => db.all('SELECT * FROM reminders ORDER BY id DESC LIMIT 400').filter(m => inScope(q, remBranch(m))).slice(0, 200));
  // Cài đặt "Kênh thông báo cho người bệnh" (cùng quyền với gửi nhắc).
  r.get('/api/reception/notify-config', ['manager'], () => ({ patient_channel: patientChannel(), options: PATIENT_CHANNELS }));
  r.put('/api/reception/notify-config', ['manager'], (q) => {
    // Cài đặt của CẢ phòng khám: chỉ chủ phòng khám, hoặc người có phạm vi mọi khu vực (cùng cách kiểm với trang web phòng khám).
    if (!q.user.isOwner) {
      const n = db.get('SELECT COUNT(*) n FROM regions').n;
      if (n > 1) {
        const mine = new Set([...q.scope.adminRegions(), ...(q.user.roles.includes('manager') ? q.scope.own() : [])]);
        if (mine.size < n) fail(403, 'Kênh thông báo là cài đặt của cả phòng khám nên chỉ chủ phòng khám, hoặc người quản lý mọi khu vực, được đổi.');
      }
    }
    const v = q.body.patient_channel;
    if (!PATIENT_CHANNELS.includes(v)) fail(400, 'Kênh thông báo không hợp lệ (app_then_sms | app_only | sms_only)', { field: 'patient_channel' });
    const old = patientChannel();
    db.run("INSERT INTO settings(key, value) VALUES ('reception.patient_channel', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", v);
    q.audit('update', 'reception_notify_config', null, { from: old, patient_channel: v });
    return { patient_channel: v };
  });
  r.get('/api/reception/integrations', ['manager'], () => ({ bhyt_gateway: { mode: adapters.bhytGateway.mode, note: adapters.bhytGateway.note }, notifier: { mode: notifierMode(), note: notifierNote() } }));

  // ---------- ĐẶT LỊCH ONLINE (PUBLIC): giới hạn tần suất, không lộ dữ liệu bệnh nhân khác
  const publicGuard = (q, max = 30) => { if (!rate('pub:' + clientIp(q), max)) fail(429, 'Bạn thao tác quá nhanh, vui lòng thử lại sau'); };
  r.get('/api/public/booking/doctors', r.PUBLIC, (q) => {
    publicGuard(q, 60);
    const br = q.query.branch_id ? Number(q.query.branch_id) : null;
    return db.all("SELECT id, full_name, roles, COALESCE(branch_id, 1) AS branch_id FROM users WHERE active = 1 AND kind <> 'partner'")
      .filter(u => u.roles.split(',').includes('doctor') && (br == null || u.branch_id === br)).map(u => ({ id: u.id, full_name: u.full_name, branch_id: u.branch_id }));
  });
  // Chi nhánh cho người bệnh chọn khi đặt online (chỉ tên và địa chỉ). Trang đặt lịch nhận ?clinic=MÃ để chọn phòng khám.
  r.get('/api/public/booking/branches', r.PUBLIC, (q) => {
    publicGuard(q, 60);
    return { clinic: clinicName(), choose_doctor: chooseDoctorOn(), branches: db.all('SELECT id, name, address FROM branches WHERE active = 1 ORDER BY id') };
  });
  // Có doctor_id (và phòng khám cho chọn bác sĩ): giờ trống của bác sĩ đó. Không: giờ còn bác sĩ trống (+ doctors: số giờ trống từng bác sĩ khi cho chọn).
  r.get('/api/public/booking/slots', r.PUBLIC, (q) => {
    publicGuard(q, 60);
    if (!isDate(q.query.date)) fail(400, 'Cần ngày hợp lệ');
    const maxDays = q.legal.public_booking?.max_days_ahead ?? 60;
    if (q.query.date > addDays(today(), maxDays)) fail(400, `Chỉ đặt trước tối đa ${maxDays} ngày`);
    const on = chooseDoctorOn();
    if (on && q.query.doctor_id) {
      if (!isDoctor(q.query.doctor_id)) fail(400, 'Bác sĩ không hợp lệ');
      return { slots: freeSlots(q, Number(q.query.doctor_id), q.query.date) };
    }
    const av = availability(q, q.query.date, q.query.branch_id || null);
    return on ? av : { slots: av.slots };
  });
  r.get('/api/public/booking/consent', r.PUBLIC, (q) => {   // T-8: nội dung đồng ý có phiên bản, hiển thị trên trang đặt lịch
    publicGuard(q, 60);
    return { version: consentVersion(q), text: q.legal.data_protection?.consent_text ?? DEFAULT_CONSENT_TEXT(clinicName()) };
  });
  r.post('/api/public/booking/book', r.PUBLIC, (q) => {
    const b = q.body, maxReq = q.legal.public_booking?.max_requests_per_10min ?? 10;
    if (!rate('book:' + clientIp(q), maxReq)) fail(429, 'Bạn thao tác quá nhanh, vui lòng thử lại sau');
    if (b.website) fail(400, 'Yêu cầu không hợp lệ');   // bẫy bot (honeypot); chưa có captcha thật
    const phone = normPhone(b.phone), name = titleCase(b.full_name);
    if (!name || !phone || !dobInfo(String(b.dob ?? ''))) fail(400, 'Cần họ tên, số điện thoại và năm sinh hợp lệ');
    if (!b.consent) fail(400, 'Cần đồng ý xử lý dữ liệu cá nhân để đặt lịch');
    const cv = consentVersion(q);
    if (b.consent_version != null && String(b.consent_version) !== cv) fail(409, 'Nội dung đồng ý đã được cập nhật, vui lòng tải lại trang và đọc lại');   // T-8
    const le = lenErr({ full_name: b.full_name, phone: b.phone, reason: b.reason, dob: b.dob }, ['full_name', 'phone', 'reason', 'dob']);   // TH-5
    if (le.length) fail(400, le.join('; '));
    if (!rate('bookphone:' + phone, maxReq)) fail(429, 'Số điện thoại này thao tác quá nhanh, vui lòng thử lại sau');
    const maxOpen = q.legal.public_booking?.max_open_per_phone ?? 3;
    const open = db.get(`SELECT COUNT(*) n FROM appointments a LEFT JOIN patients p ON p.id = a.patient_id WHERE a.status IN ('pending','confirmed') AND a.start_at >= ? AND (a.guest_phone_hash = ph_hash(?) OR p.phone_hash = ph_hash(?))`, nowLocal(), phone, phone).n;
    if (open >= maxOpen) fail(409, `Mỗi số điện thoại chỉ có tối đa ${maxOpen} lịch chưa khám cùng lúc`);
    const maxDays = q.legal.public_booking?.max_days_ahead ?? 60;
    if (isLocal(b.start_at) && b.start_at.slice(0, 10) > addDays(today(), maxDays)) fail(400, `Chỉ đặt trước tối đa ${maxDays} ngày`);
    let branch = 1;
    const hasBranch = b.branch_id != null && b.branch_id !== '';
    if (hasBranch) {
      branch = Number(b.branch_id);
      if (!db.get('SELECT 1 FROM branches WHERE id = ? AND active = 1', branch)) fail(400, 'branch_id: chi nhánh không tồn tại');
    }
    // Không cho chọn bác sĩ (mặc định) hoặc người bệnh để "bác sĩ nào cũng được": phòng khám xếp bác sĩ còn trống đúng giờ đó.
    let doctorId = chooseDoctorOn() && b.doctor_id ? Number(b.doctor_id) : null;
    if (!doctorId) {
      if (!isLocal(b.start_at)) fail(400, 'start_at: định dạng YYYY-MM-DDTHH:mm');
      const d = pickDoctor(q, hasBranch ? branch : null, b.start_at);
      if (!d) fail(409, NO_DOCTOR_MSG);
      doctorId = d.id;
    }
    const doc = db.get('SELECT COALESCE(branch_id, 1) AS branch_id FROM users WHERE id = ?', doctorId);
    if (hasBranch && doc && doc.branch_id !== branch) fail(400, 'Bác sĩ không làm việc ở chi nhánh đã chọn');
    if (!hasBranch && doc) branch = doc.branch_id;
    let res;
    try { res = createAppointment(q, { doctor_id: doctorId, start_at: b.start_at, reason: b.reason ? String(b.reason).slice(0, 300) : null, guest_name: name, guest_phone: phone, guest_dob: String(b.dob), duration_min: 15, consent_version: cv }, { source: 'online', user: null, branch_id: branch }); }
    catch (e) { if (e.status === 409) fail(409, e.extra?.hours ? e.message : (e.message === BUSY_MSG ? BUSY_MSG : 'Khung giờ này đã đầy hoặc không khả dụng, vui lòng chọn giờ khác'), e.extra?.hours ? { hours: true } : (e.message === BUSY_MSG ? { busy: true } : undefined)); throw e; }
    db.run("INSERT INTO audit_log(action, entity, entity_id, ip, detail) VALUES ('online_booking','appointment',?,?,?)", String(res.id), clientIp(q), JSON.stringify({ code: res.code, branch_id: branch }));
    // TD-11: mã QR của lịch hẹn để check-in nhanh tại quầy hoặc kiosk
    return { code: res.code, start_at: res.start_at, doctor: db.get('SELECT full_name FROM users WHERE id = ?', doctorId).full_name, branch_id: branch, status: 'pending', qr_text: 'APPT:' + res.code, qr_svg: qrOf('APPT:' + res.code, 4) };   // không lộ cờ vắng liên tiếp ra ngoài: lịch online luôn chờ phòng khám xác nhận
  });
  const pubFind = (q) => {
    if (!rate('lookup:' + clientIp(q), 20)) fail(429, 'Bạn thao tác quá nhanh, vui lòng thử lại sau');
    const phone = normPhone(q.body.phone), code = String(q.body.code ?? '').toUpperCase();
    const a = phone && code ? db.get('SELECT a.*, p.phone AS pphone FROM appointments a LEFT JOIN patients p ON p.id = a.patient_id WHERE a.code = ?', code) : null;
    if (!a || (a.guest_phone !== phone && a.pphone !== phone)) fail(404, 'Không tìm thấy lịch hẹn');   // cùng một thông báo cho mọi trường hợp sai
    return a;
  };
  r.post('/api/public/booking/lookup', r.PUBLIC, (q) => { const a = pubFind(q); return { code: a.code, start_at: a.start_at, status: a.status, doctor: db.get('SELECT full_name FROM users WHERE id = ?', a.doctor_id)?.full_name }; });
  r.post('/api/public/booking/cancel', r.PUBLIC, (q) => {
    const a = pubFind(q);
    if (!['pending', 'confirmed'].includes(a.status)) fail(409, 'Không huỷ được lịch này');
    const res = db.tx(() => cancelAppt(a, 'patient_busy', q.body.note ? String(q.body.note).slice(0, 200) : null, 'online', q));
    db.run("INSERT INTO audit_log(action, entity, entity_id, ip) VALUES ('online_cancel','appointment',?,?)", String(a.id), clientIp(q));
    return { ok: true, late_cancel: res.late_cancel };
  });

  // ---------- TD-26: báo số thứ tự sắp đến (Zalo/SMS qua adapter mock), đúng một lần cho mỗi lượt
  const queueTries = new Map();
  function sweepQueueNotify() {
    try {
      const legal = ctx.legal.get(), ahead = legal.queue?.notify_ahead ?? 3, day = today();
      const pending = db.all("SELECT t.visit_id FROM reception_track t JOIN visits v ON v.id = t.visit_id WHERE t.day = ? AND t.notified_at IS NULL AND v.status = 'waiting'", day);
      if (!pending.length) return 0;
      const items = orderedQueue({ legal }, null, day, { noScope: true });
      let n = 0;
      for (const t of pending) {
        const it = items.find(x => x.visit_id === t.visit_id);
        if (!it || it.display_state !== 'waiting' || it.position - 1 > ahead) continue;
        const p = getPatient(it.patient_id), ch = db.get("SELECT value FROM settings WHERE key = 'reception.reminder_channel'")?.value ?? 'zalo';
        const msg = `${clinicName()}: còn ${Math.max(0, it.position - 1)} người trước số ${it.display_no}. Mời bạn có mặt gần khu khám và theo dõi màn hình gọi số.`;   // không đưa lý do khám hay tên phòng (có thể lộ loại khám) vào tin
        const res = p ? notifyRem({ kind: 'queue_ahead', ref_id: t.visit_id, patient_id: p.id, channel: ch, phone: p.phone, message: msg }, { template: 'queue_near', vars: { clinic: clinicName(), no: it.display_no } }) : null;
        if (res?.defer) continue;   // cổng SMS báo quá giới hạn (429 / 409): để lần quét sau, chưa đánh dấu đã báo
        // Lỗi tạm khi gửi app: thử lại ở lần quét sau, tối đa 3 lần cho mỗi lượt (đếm trong bộ nhớ) rồi mới ghi lỗi.
        if (res?.transient && (queueTries.set(t.visit_id, (queueTries.get(t.visit_id) || 0) + 1).get(t.visit_id)) < 3) continue;
        db.run("INSERT OR IGNORE INTO reminders(kind, ref_id, patient_id, phone, channel, message, status, mode, sent_at, error) VALUES ('queue_ahead', ?, ?, ?, ?, ?, ?, ?, ?, ?)",
          t.visit_id, it.patient_id, p?.phone ?? null, res?.channel ?? ch, msg, res?.ok ? 'sent' : res?.fatal ? 'failed' : 'skipped', res?.mode ?? notifierMode(), res?.ok ? nowLocal() : null, res?.ok || !res ? null : String(res.error ?? res.skip).slice(0, 200));
        db.run('UPDATE reception_track SET notified_at = ? WHERE visit_id = ? AND notified_at IS NULL', nowLocal(), t.visit_id);
        n++;
      }
      return n;
    } catch { return 0; /* CSDL đang đóng */ }
  }
  // TD-22: cuối ngày chuyển lịch không đến sang "Vắng mặt". asOf = thời điểm xét (mặc định bây giờ).
  function sweepNoShow(asOf = nowLocal()) {
    // từ 23:59 xét cả hôm nay; trước 23:59 chỉ xét các ngày đã qua
    const rows = db.all("SELECT * FROM appointments WHERE status IN ('pending','confirmed') AND start_at < ?", asOf.slice(11, 16) >= '23:59' ? addDays(asOf.slice(0, 10), 1) : asOf.slice(0, 10));
    for (const a of rows) {
      db.run("UPDATE appointments SET status = 'no_show', history = ? WHERE id = ?", histPush(a, { username: 'system' }, 'status', { from: a.status, to: 'no_show', auto: 'end_of_day' }), a.id);
      if (a.followup_id) db.run("UPDATE followups SET status = 'pending', appointment_id = NULL WHERE id = ? AND status = 'booked'", a.followup_id);
    }
    if (rows.length) db.run("INSERT INTO audit_log(action, entity, entity_id, detail) VALUES ('noshow_auto','appointment',NULL,?)", JSON.stringify({ n: rows.length, as_of: asOf }));
    return rows.length;
  }
  const bgTimer = setInterval(runtime.leaderOnly(() => { try { sweepQueueNotify(); sweepNoShow(); } catch { /* CSDL đang đóng */ } }), 30e3); bgTimer.unref?.();

  // ---------- DỊCH VỤ ĐẶT LỊCH cho app bệnh nhân và Zalo (ctx.services.booking), gọi từ nền tảng hoặc module khác.
  // Không có người dùng nhân viên: giống đặt online công khai (không lọc phạm vi khu vực).
  // Nguồn 'app': SĐT đã xác minh bằng OTP trên nền tảng -> mặc định xác nhận ngay (trừ khi vắng nhiều lần liên tiếp).
  // Nguồn 'zalo': chờ phòng khám xác nhận. Tin nhắn không chứa lý do khám (C-10).
  const svcQ = (meta = {}) => ({ legal: ctx.legal.get(), user: null, ip: meta.ip ?? null, headers: {}, tenant: ctx.tenant });
  const svcAppt = (a) => a && ({ id: a.id, code: a.code, start_at: a.start_at, end_at: a.end_at, status: a.status, source: a.source, branch_id: a.branch_id ?? 1,
    doctor_id: a.doctor_id, doctor_name: db.get('SELECT full_name FROM users WHERE id = ?', a.doctor_id)?.full_name ?? null, room: a.room, service_id: a.service_id ?? null,
    patient_id: a.patient_id ?? null, guest_name: a.guest_name ?? null, guest_dob: a.guest_dob ?? null, reason: a.reason ?? null, visit_id: a.visit_id ?? null,
    followup_id: a.followup_id ?? null, cancel_reason: a.cancel_reason ?? null, late_cancel: !!a.late_cancel, created_at: a.created_at });
  const svcFind = (code) => db.get('SELECT * FROM appointments WHERE code = ?', String(code ?? '').trim().toUpperCase());
  ctx.services.booking = {
    branches: () => db.all('SELECT id, name, address, phone FROM branches WHERE COALESCE(active, 1) = 1 ORDER BY id'),
    doctors: (branchId) => db.all("SELECT id, full_name, roles, COALESCE(branch_id, 1) AS branch_id FROM users WHERE active = 1 AND kind <> 'partner'")
      .filter(u => u.roles.split(',').includes('doctor') && (branchId == null || branchId === '' || u.branch_id === Number(branchId))).map(({ roles, ...u }) => u),
    consent: () => { const q = svcQ(); return { version: consentVersion(q), text: q.legal.data_protection?.consent_text ?? DEFAULT_CONSENT_TEXT(clinicName()) }; },
    // Giờ mở/đóng và nghỉ trưa đang áp dụng (có ghi đè chi nhánh nếu truyền branchId).
    hours: (branchId) => { const h = clinicHoursFor(branchId); return { open_time: h.open, close_time: h.close, lunch_start: h.lunchStart, lunch_end: h.lunchEnd }; },
    // Khung giờ trống của bác sĩ trong ngày: ['YYYY-MM-DDTHH:mm', ...]
    slots: (doctorId, date, o = {}) => {
      const q = svcQ();
      if (!isDate(date) || !isDoctor(doctorId)) fail(400, 'Cần bác sĩ và ngày hợp lệ');
      const maxDays = o.max_days_ahead ?? q.legal.public_booking?.max_days_ahead ?? 60;
      if (date > addDays(today(), maxDays)) fail(400, `Chỉ đặt trước tối đa ${maxDays} ngày`);
      return freeSlots(q, Number(doctorId), date, Number(o.duration) || 15);
    },
    // Người bệnh có được chọn bác sĩ không (cài đặt patientapp.booking_choose_doctor, mặc định tắt)
    chooseDoctor: () => chooseDoctorOn(),
    // Giờ còn bác sĩ trống (không chọn bác sĩ): { slots, doctors: [{ id, free }] }. o: { branch_id, max_days_ahead }
    availability: (date, o = {}) => {
      const q = svcQ();
      if (!isDate(date)) fail(400, 'Cần ngày hợp lệ');
      const maxDays = o.max_days_ahead ?? q.legal.public_booking?.max_days_ahead ?? 60;
      if (date > addDays(today(), maxDays)) fail(400, `Chỉ đặt trước tối đa ${maxDays} ngày`);
      return availability(q, date, o.branch_id ?? null);
    },
    // b: { doctor_id, start_at, branch_id?, service_id?, reason?, full_name, phone, dob, patient_id?, consent_version }
    // meta: { source: 'app'|'zalo', ip, auto_confirm (mặc định true với 'app'), max_days_ahead }
    book: (b, meta = {}) => {
      const source = meta.source === 'zalo' ? 'zalo' : 'app', q = svcQ(meta);
      const hasPhone = b.phone != null && String(b.phone).trim() !== '';
      const phone = hasPhone ? normPhone(b.phone) : null, name = titleCase(b.full_name);
      if (hasPhone && !phone) fail(400, 'Số điện thoại không hợp lệ');
      if (!name || !dobInfo(String(b.dob ?? '')) || (source !== 'app' && !phone)) fail(400, source === 'app' ? 'Cần họ tên và ngày/năm sinh hợp lệ' : 'Cần họ tên, số điện thoại và ngày/năm sinh hợp lệ');
      const cv = consentVersion(q);
      if (String(b.consent_version ?? '') !== cv) fail(409, 'Nội dung đồng ý đã được cập nhật, vui lòng đọc lại và đồng ý', { consent_version: cv });
      const le = lenErr({ full_name: b.full_name, phone: hasPhone ? b.phone : null, reason: b.reason, dob: b.dob }, ['full_name', 'phone', 'reason', 'dob']);
      if (le.length) fail(400, le.join('; '));
      const maxOpen = q.legal.public_booking?.max_open_per_phone ?? 3;
      if (phone) {
        const open = db.get(`SELECT COUNT(*) n FROM appointments a LEFT JOIN patients p ON p.id = a.patient_id WHERE a.status IN ('pending','confirmed') AND a.start_at >= ? AND (a.guest_phone_hash = ph_hash(?) OR p.phone_hash = ph_hash(?))`, nowLocal(), phone, phone).n;
        if (open >= maxOpen) fail(409, `Mỗi số điện thoại chỉ có tối đa ${maxOpen} lịch chưa khám cùng lúc`);
      } else if (source === 'app' && meta.audit?.account_id) {
        const open = db.get(`SELECT COUNT(*) n FROM pa_app_appointments x JOIN appointments a ON a.id = x.appointment_id WHERE x.account_id = ? AND a.status IN ('pending','confirmed') AND a.start_at >= ?`, Number(meta.audit.account_id), nowLocal()).n;
        if (open >= maxOpen) fail(409, `Mỗi tài khoản chỉ có tối đa ${maxOpen} lịch chưa khám cùng lúc`);
      }
      const maxDays = meta.max_days_ahead ?? q.legal.public_booking?.max_days_ahead ?? 60;
      if (isLocal(b.start_at) && b.start_at.slice(0, 10) > addDays(today(), maxDays)) fail(400, `Chỉ đặt trước tối đa ${maxDays} ngày`);
      // Không cho chọn bác sĩ (mặc định) hoặc "bác sĩ nào cũng được": xếp bác sĩ còn trống đúng giờ đó (trong chi nhánh đã chọn nếu có).
      b = { ...b, doctor_id: chooseDoctorOn() && b.doctor_id ? Number(b.doctor_id) : null };
      if (!b.doctor_id) {
        if (!isLocal(b.start_at)) fail(400, 'Giờ khám không hợp lệ', { field: 'start_at' });
        const d = pickDoctor(q, b.branch_id != null && b.branch_id !== '' ? Number(b.branch_id) : null, b.start_at);
        if (!d) fail(409, NO_DOCTOR_MSG, { field: 'start_at' });
        b.doctor_id = d.id;
      }
      const doc = db.get('SELECT COALESCE(branch_id, 1) AS branch_id FROM users WHERE id = ?', Number(b.doctor_id));
      let branch = doc?.branch_id ?? 1;
      if (b.branch_id != null && b.branch_id !== '') {
        branch = Number(b.branch_id);
        if (!db.get('SELECT 1 FROM branches WHERE id = ? AND COALESCE(active, 1) = 1', branch)) fail(400, 'Chi nhánh không tồn tại');
        if (doc && doc.branch_id !== branch) fail(400, 'Bác sĩ không làm việc ở chi nhánh đã chọn');
      }
      let pid = null;
      if (b.patient_id) { const p = resolve(getPatient(Number(b.patient_id))); if (!p) fail(400, 'Hồ sơ bệnh nhân không tồn tại'); pid = p.id; }
      let res;
      try {
        res = createAppointment(q, { doctor_id: b.doctor_id, start_at: b.start_at, service_id: b.service_id ?? null, reason: b.reason ? String(b.reason).slice(0, 300) : null,
          guest_name: name, guest_phone: phone, guest_dob: String(b.dob), patient_id: pid, duration_min: 15, consent_version: cv,
          status: source === 'app' && meta.auto_confirm !== false ? 'confirmed' : 'pending' }, { source, user: null, branch_id: branch });
      } catch (e) {
        if (e.status === 409 && e.message === BUSY_MSG) fail(409, BUSY_MSG, { busy: true, field: 'start_at' });
        if (e.status === 409 && e.extra?.hours) fail(409, e.message, { hours: true, field: 'start_at' });
        if (e.status === 409 && !/tối đa|đồng ý/.test(e.message)) fail(409, 'Khung giờ này đã đầy hoặc không khả dụng, vui lòng chọn giờ khác');
        throw e;
      }
      db.run('INSERT INTO audit_log(action, entity, entity_id, ip, detail) VALUES (?,?,?,?,?)', source + '_booking', 'appointment', String(res.id), meta.ip ?? null, JSON.stringify({ code: res.code, branch_id: branch, ...(meta.audit || {}) }));
      return { ...svcAppt(db.get('SELECT * FROM appointments WHERE id = ?', res.id)), qr_text: 'APPT:' + res.code, qr_svg: qrOf('APPT:' + res.code, 4), flag: res.flag ?? null };
    },
    find: (code) => svcAppt(svcFind(code)),
    // meta: { by: 'app'|'zalo', note, ip, audit }
    cancel: (code, meta = {}) => {
      const a = svcFind(code); if (!a) fail(404, 'Không tìm thấy lịch hẹn');
      if (!['pending', 'confirmed'].includes(a.status)) fail(409, 'Không huỷ được lịch này');
      const res = db.tx(() => cancelAppt(a, 'patient_busy', meta.note ? String(meta.note).slice(0, 200) : null, meta.by || 'app', svcQ(meta)));
      db.run('INSERT INTO audit_log(action, entity, entity_id, ip, detail) VALUES (?,?,?,?,?)', (meta.by || 'app') + '_cancel', 'appointment', String(a.id), meta.ip ?? null, JSON.stringify(meta.audit || {}));
      return { ok: true, late_cancel: res.late_cancel };
    },
    // Lịch hẹn theo SĐT (đặt bằng SĐT đó hoặc hồ sơ có SĐT đó) / theo hồ sơ. o: { from: 'YYYY-MM-DDTHH:mm' (mặc định đầu hôm nay), limit }
    listByPhone: (phone, o = {}) => {
      const p = normPhone(phone); if (!p) return [];
      return db.all(`SELECT a.* FROM appointments a LEFT JOIN patients pt ON pt.id = a.patient_id WHERE (a.guest_phone_hash = ph_hash(?) OR pt.phone_hash = ph_hash(?)) AND a.start_at >= ? ORDER BY a.start_at LIMIT ?`,
        p, p, o.from ?? today() + 'T00:00', Number(o.limit) || 50).map(svcAppt);
    },
    listByPatient: (patientIds, o = {}) => {
      const ids = [...new Set([].concat(patientIds).map(Number).filter(Boolean))]; if (!ids.length) return [];
      return db.all(`SELECT * FROM appointments WHERE patient_id IN (${ids.map(() => '?').join(',')}) AND start_at >= ? ORDER BY start_at LIMIT ?`, ...ids, o.from ?? '0000', Number(o.limit) || 100).map(svcAppt);
    },
    // Lượt khám hôm nay của các hồ sơ, kèm số thứ tự và vị trí trong hàng chờ.
    queueFor: (patientIds) => {
      const ids = new Set([].concat(patientIds).map(Number).filter(Boolean)); if (!ids.size) return [];
      return orderedQueue(svcQ(), null, today(), { noScope: true }).filter(x => ids.has(x.patient_id)).map(x => ({
        visit_id: x.visit_id, patient_id: x.patient_id, display_no: x.display_no, room: x.room, branch_id: x.branch_id ?? 1, status: x.status, state: x.display_state,
        position: x.display_state === 'waiting' ? x.position : null, ahead: x.display_state === 'waiting' ? Math.max(0, x.position - 1) : null,
        est_wait_minutes: x.display_state === 'waiting' ? x.est_wait_minutes : null, registered_at: x.registered_at,
        track_token: db.get('SELECT token FROM reception_track WHERE visit_id = ?', x.visit_id)?.token ?? null }));
    },
  };

  rooms.routes(r, { db, fail, nowLocal });
  extras.routes(r, ctx, {
    db, fail, C, adapters, RM, RW, READ, READ_FULL, QUEUE_ROLES, QUEUE_CALL_ROLES, LAB_ROOM_RE, ACTIVE_SQL,
    today, nowLocal, addDays, addMinutes, parseTs, isDate, isLocal, norm, titleCase, digits, normPhone, maskId, genderOf, checkId, dobInfo, ageOn, randomCode, weekday, toMin, fromMin,
    getPatient, ownPatient, resolve, scopeSql, inScope, hasRole, canSeeHealth, createPatient, findDuplicates, nextPatientCode, setExt, validatePatient,
    orderedQueue, registerVisit, doCheckin, ownAppt, shiftsFor, consecutiveNoShows, noShowFlagAt, sweepNoShow, sweepQueueNotify, clinicName, trackUrl, trackPath, qrOf,
    rate, clientIp, publicGuard, lenErr, histPush, cardStatusOf: cardStatus,
  });
}

module.exports = {
  name: 'reception',
  migrate, routes,
  menu: [
    { key: 'patients', label: 'Bệnh nhân', roles: READ },
    { key: 'register', label: 'Đăng ký khám', roles: RW },
    { key: 'appointments', label: 'Lịch hẹn', roles: READ_FULL },
    { key: 'doctor_busy', label: 'Bảng lịch bác sĩ', roles: READ_FULL, icon: 'calendar-clock' },
    { key: 'queue', label: 'Hàng chờ', roles: QUEUE_CALL_ROLES },
    { key: 'followups', label: 'Tái khám', roles: READ_FULL },
    { key: 'followups_recall', label: 'Gọi lại bỏ hẹn', roles: ['receptionist', 'manager'], icon: 'phone', group: 'reception', order: 10 },
    { key: 'appointments_report', label: 'Báo cáo tiếp đón', roles: ['manager'], icon: 'chart', group: 'reception', order: 20 },
    { key: 'queue_rooms', label: 'Phòng & thiết bị', roles: ['manager'], icon: 'building', group: 'reception', order: 30 },
    { key: 'queue_kiosks', label: 'Kiosk & màn hình TV', roles: ['manager', 'tech_admin'], icon: 'layout-template', group: 'reception', order: 40 },
    { key: 'patients_import', label: 'Nhập/xuất hồ sơ', roles: ['perm:reception.import_patients', 'perm:reception.export_patients'], icon: 'upload', group: 'reception', order: 50 },
  ],
  permissions: { 'reception.import_patients': { label: 'Nhập hồ sơ bệnh nhân hàng loạt từ Excel/CSV', roles: ['manager'] }, 'reception.export_patients': { label: 'Xuất danh sách bệnh nhân (ghi nhật ký, cần mục đích)', roles: ['manager'] },
    'reception.view_national_id': { label: 'Xem đầy đủ số giấy tờ định danh (ghi audit, cần lý do)', roles: ['manager'] }, 'reception.merge_patients': { label: 'Gộp/hoàn tác hồ sơ trùng', roles: ['manager'] } },
  _internal: { adapters, checkId, cardStatus, ageOn, titleCase, norm },
};
