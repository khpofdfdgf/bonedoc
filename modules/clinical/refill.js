// KB-26 (Đợt 9b): nhắc người bệnh mạn tính sắp hết thuốc để tái khám / lấy thuốc. Nạp từ modules/clinical/ext.js (migrate + routes).
// Đơn được theo dõi = đơn của người bệnh đang có bệnh mạn tính theo dõi (clinical_chronic.status = 'active') HOẶC bác sĩ đánh dấu "đơn dài ngày".
// Ngày hết thuốc = ngày kê + số ngày dùng lớn nhất của các dòng thuốc - 1 (cùng cách tính với app người bệnh, modules/pa_meds.js).
// Nhắc trước N ngày (settings 'clinical.refill_days', mặc định 5), mỗi đơn đúng một lần (bảng clinical_refill_notices). Người bệnh đã có lượt khám mới sau ngày kê thì không nhắc.
// Kênh theo 'reception.patient_channel': app_then_sms (mặc định) | app_only | sms_only. Tôn trọng từ chối nhận tin (crm_optout), DNC (crm_dnc), giờ yên tĩnh ('reception.quiet_hours').
// Nội dung CHỈ là lời nhắc chung: không tên thuốc, tên bệnh, chẩn đoán. SMS chỉ theo mẫu 'refill_remind' của cổng SMS (mẫu chờ luật sư và nhà mạng, xem docs/legal-keys/wave9b_kb.json).
// shortcut: đơn có tổng số ngày <= N không nhắc (nhắc ngay khi kê là vô nghĩa); hồ sơ đã gộp chỉ xét id của đơn, không xét bệnh mạn tính ghi ở hồ sơ trước khi gộp. Nâng khi có yêu cầu.
const { patientIds } = require('../pa/common');
const { vnDay } = require('../../core/time');   // issued_at lưu UTC: lấy ngày theo giờ Việt Nam

const pad = (n) => String(n).padStart(2, '0');
const localDate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const addDays = (ymd, n) => { const d = new Date(ymd + 'T00:00:00'); d.setDate(d.getDate() + n); return localDate(d); };
const diffDays = (a, b) => Math.round((Date.parse(b + 'T00:00:00') - Date.parse(a + 'T00:00:00')) / 864e5);
const hhmm = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
const DEF_DAYS = 5, MIN_DAYS = 1, MAX_DAYS = 30, OVERDUE_GRACE = 7;   // quá hạn tối đa 7 ngày vẫn nhắc (nếu chưa nhắc được vì cổng SMS chưa sẵn sàng)
const TITLE = 'Nhắc tái khám, lấy thuốc';
const bodyOf = (clinic) => `${clinic}: sắp đến lúc tái khám hoặc lấy thuốc theo hẹn của bác sĩ. Mở lịch hẹn trong app hoặc liên hệ phòng khám để đặt lịch.`;
const CHANNELS = ['app_then_sms', 'app_only', 'sms_only'];

const parseQuiet = (v) => { const m = /^(\d{2}:\d{2})-(\d{2}:\d{2})$/.exec(String(v ?? '')); return m ? [m[1], m[2]] : null; };
const inQuiet = (t, w) => !!w && (w[0] > w[1] ? (t >= w[0] || t < w[1]) : (t >= w[0] && t < w[1]));

function migrate(db) {
  db.exec(`
  CREATE TABLE IF NOT EXISTS clinical_rx_longterm(          -- bác sĩ đánh dấu "đơn dài ngày" (KB-26)
    prescription_id INTEGER PRIMARY KEY, marked_by INTEGER, marked_at TEXT DEFAULT CURRENT_TIMESTAMP);
  CREATE TABLE IF NOT EXISTS clinical_refill_notices(       -- mỗi đơn nhắc một lần; không có nội dung tin, không có dữ liệu sức khỏe
    prescription_id INTEGER PRIMARY KEY, patient_id INTEGER NOT NULL, status TEXT NOT NULL,   -- sent | skipped | failed
    channel TEXT, reason TEXT, end_date TEXT, at TEXT DEFAULT CURRENT_TIMESTAMP);`);
}

function routes(r, ctx, h) {
  const { db, must } = h;
  const clinicName = () => db.get("SELECT value FROM settings WHERE key = 'clinic_name'")?.value || 'Phòng khám';
  const clinicPhone = () => db.get("SELECT value FROM settings WHERE key = 'clinic_phone'")?.value || 'phong kham';
  const tableExists = (n) => !!db.get("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?", n);
  const cfgDays = () => { const v = Math.round(Number(db.get("SELECT value FROM settings WHERE key = 'clinical.refill_days'")?.value)); return v >= MIN_DAYS && v <= MAX_DAYS ? v : DEF_DAYS; };
  const enabled = () => db.get("SELECT value FROM settings WHERE key = 'clinical.refill_enabled'")?.value !== '0';
  const channel = () => { const v = db.get("SELECT value FROM settings WHERE key = 'reception.patient_channel'")?.value; return CHANNELS.includes(v) ? v : 'app_then_sms'; };
  const optedOut = (pid, ch) => tableExists('crm_optout') && !!db.get("SELECT 1 FROM crm_optout WHERE patient_id = ? AND channel IN ('all', ?)", pid, ch);
  const normPhone = (s) => { const d = String(s ?? '').replace(/\D/g, ''); return d.startsWith('84') && d.length > 9 ? '0' + d.slice(2) : d; };
  const isDnc = (p) => { if (!tableExists('crm_dnc')) return false; const ph = normPhone(p.phone); return !!db.get("SELECT 1 FROM crm_dnc WHERE removed_at IS NULL AND (patient_id = ? OR (? <> '' AND phone_hash = ph_hash(?)))", p.id, ph, ph); };

  // Đơn cần theo dõi còn trong thời hạn nhắc. Trả [{ rx, patient_id, end_date, days_left, total_days, reason }] (chưa lọc đã nhắc / đã tái khám).
  function candidates(today, n) {
    const rows = db.all(`SELECT p.id, p.code, p.patient_id, p.issued_at, MAX(COALESCE(i.days, 1)) AS total_days,
        CASE WHEN l.prescription_id IS NOT NULL THEN 'long_term' ELSE 'chronic' END AS reason
      FROM prescriptions p JOIN prescription_items i ON i.prescription_id = p.id LEFT JOIN clinical_rx_longterm l ON l.prescription_id = p.id
      WHERE p.status <> 'cancelled' AND (l.prescription_id IS NOT NULL OR EXISTS (SELECT 1 FROM clinical_chronic c WHERE c.patient_id = p.patient_id AND c.status = 'active'))
        AND substr(p.issued_at, 1, 10) >= ? GROUP BY p.id`, addDays(today, -400));
    const out = [];
    for (const x of rows) {
      const total = Math.max(1, Number(x.total_days) || 1);
      if (total <= n) continue;
      const issued = vnDay(x.issued_at), end = addDays(issued, total - 1), left = diffDays(today, end);
      if (left > n || left < -OVERDUE_GRACE) continue;
      if (db.get("SELECT 1 FROM visits WHERE patient_id = ? AND status <> 'cancelled' AND substr(registered_at, 1, 10) > ? LIMIT 1", x.patient_id, issued)) continue;   // đã tái khám
      out.push({ rx_id: x.id, rx_code: x.code, patient_id: x.patient_id, issued, end_date: end, days_left: left, total_days: total, reason: x.reason });
    }
    return out;
  }

  const mark = (c, status, ch, reason, now) => db.run('INSERT OR IGNORE INTO clinical_refill_notices(prescription_id, patient_id, status, channel, reason, end_date, at) VALUES (?,?,?,?,?,?,?)',
    c.rx_id, c.patient_id, status, ch ?? null, reason ?? null, c.end_date, now.toISOString());

  // Gửi một đơn. Trả { done: true } (đã ghi kết quả) | { retry: lý do } (để vòng sau thử lại).
  function sendOne(c, p, now) {
    const pc = channel(), np = ctx.platform?.services?.patients?.notifyPatient, gw = ctx.platform?.services?.sms, tenant = ctx.tenant?.code ?? ctx.platform?.code;
    const ref = `refill:${c.rx_id}`;
    if (pc !== 'sms_only' && np && !optedOut(p.id, 'app')) {
      let n = 0;
      try { n = np({ tenantCode: tenant, patientId: p.id, patientIds: patientIds(db, p.id), kind: 'followup', title: TITLE, body: bodyOf(clinicName()), ref }); }
      catch { return { retry: 'Lỗi tạm thời khi gọi app người bệnh' }; }
      if (n > 0) { mark(c, 'sent', 'app', null, now); return { done: true, channel: 'app' }; }
    }
    if (pc === 'app_only') { mark(c, 'skipped', null, 'Người bệnh chưa dùng app hoặc đã từ chối nhận tin qua app (kênh chỉ app)', now); return { done: true, channel: null }; }
    if (optedOut(p.id, 'sms')) { mark(c, 'skipped', null, 'Người bệnh đã từ chối nhận tin', now); return { done: true, channel: null }; }
    if (!normPhone(p.phone)) { mark(c, 'skipped', null, 'Không có số điện thoại và chưa dùng app', now); return { done: true, channel: null }; }
    if (!gw) return { retry: 'Chưa có cổng SMS' };
    try { gw.send({ to: p.phone, template: 'refill_remind', vars: { clinic: clinicName(), phone: clinicPhone() } }, { tenant, ref }); }
    catch (e) {
      if (e.status === 400) { mark(c, 'failed', 'sms', String(e.message).slice(0, 200), now); return { done: true, channel: null }; }
      return { retry: String(e.message).slice(0, 200) };   // 409 / 429 / 503: cổng chưa sẵn sàng hoặc hết hạn mức, thử lại vòng sau
    }
    mark(c, 'sent', 'sms', null, now); return { done: true, channel: 'sms' };
  }

  // Bộ chạy định kỳ (platform/modules/sched.js, JOBS) gọi: runDue({ now }) -> thống kê. now: Date | ms (kiểm thử truyền vào, không phụ thuộc giờ máy).
  function runDue({ now = new Date() } = {}) {
    now = now instanceof Date ? now : new Date(now);
    const out = { checked: 0, sent_app: 0, sent_sms: 0, skipped: 0, retry: 0, quiet: false, disabled: false };
    if (!enabled()) { out.disabled = true; return out; }
    if (inQuiet(hhmm(now), parseQuiet(db.get("SELECT value FROM settings WHERE key = 'reception.quiet_hours'")?.value ?? '21:00-07:00'))) { out.quiet = true; return out; }
    const today = localDate(now);
    for (const c of candidates(today, cfgDays())) {
      if (db.get('SELECT 1 FROM clinical_refill_notices WHERE prescription_id = ?', c.rx_id)) continue;
      out.checked++;
      const p = db.get('SELECT * FROM patients WHERE id = ? AND deleted_at IS NULL', c.patient_id);
      if (!p) { mark(c, 'skipped', null, 'Hồ sơ không còn', now); out.skipped++; continue; }
      if (isDnc(p)) { mark(c, 'skipped', null, 'Danh sách không liên hệ (DNC)', now); out.skipped++; continue; }
      const res = sendOne(c, p, now);
      if (res.retry) out.retry++;
      else if (res.channel === 'app') out.sent_app++;
      else if (res.channel === 'sms') out.sent_sms++;
      else out.skipped++;
    }
    return out;
  }

  // Danh sách cho nhân viên: đơn đã tới hạn nhắc (còn <= N ngày) + trạng thái nhắc. Chỉ người bệnh trong phạm vi khu vực của người xem.
  function list(q, { now = new Date() } = {}) {
    const today = localDate(now instanceof Date ? now : new Date(now)), n = cfgDays();
    const items = [];
    for (const c of candidates(today, n)) {
      const p = db.get('SELECT id, code, full_name, branch_id FROM patients WHERE id = ? AND deleted_at IS NULL', c.patient_id);
      if (!p || (q && !q.scope.has(p.branch_id, 'patients'))) continue;
      const nt = db.get('SELECT status, channel, reason, at FROM clinical_refill_notices WHERE prescription_id = ?', c.rx_id);
      items.push({ prescription_id: c.rx_id, prescription_code: c.rx_code, patient_id: p.id, patient_code: p.code, full_name: p.full_name, end_date: c.end_date, days_left: c.days_left, reason: c.reason,
        notice: nt ? { status: nt.status, channel: nt.channel, reason: nt.reason, at: nt.at } : null });
    }
    items.sort((a, b) => a.days_left - b.days_left || a.prescription_id - b.prescription_id);
    return { as_of: today, remind_days: n, enabled: enabled(), channel: channel(), items };
  }

  ctx.services.refill = { runDue, list: (o = {}) => list(null, o), candidates };

  const VIEW = ['doctor', 'nurse', 'receptionist', 'manager'];
  r.get('/api/clinical/refills', VIEW, (q) => {
    const res = list(q);
    q.audit('view', 'clinical_refills', null, { count: res.items.length });
    return res;
  });
  r.get('/api/clinical/refills/config', VIEW, () => ({ enabled: enabled(), days: cfgDays(), min: MIN_DAYS, max: MAX_DAYS, channel: channel() }));
  r.put('/api/clinical/refills/config', ['manager'], (q) => {
    const b = q.body ?? {}, set = (k, v) => db.run('INSERT INTO settings(key, value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', k, String(v));
    if (b.days !== undefined) { const d = Number(b.days); must(q, Number.isInteger(d) && d >= MIN_DAYS && d <= MAX_DAYS, `Số ngày nhắc trước phải từ ${MIN_DAYS} đến ${MAX_DAYS}`); set('clinical.refill_days', d); }
    if (b.enabled !== undefined) set('clinical.refill_enabled', b.enabled ? '1' : '0');
    q.audit('update', 'clinical_refill_config', null, { days: cfgDays(), enabled: enabled() });
    return { enabled: enabled(), days: cfgDays() };
  });
  // Bác sĩ phụ trách đánh dấu / bỏ đánh dấu "đơn dài ngày" (đơn của người chưa có bệnh mạn tính theo dõi vẫn được nhắc).
  r.post('/api/clinical/prescriptions/:id/long-term', ['doctor'], (q) => {
    const rx = db.get('SELECT * FROM prescriptions WHERE id = ?', Number(q.params.id));
    must(q, rx, 'Không thấy đơn thuốc', 404);
    must(q, rx.status !== 'cancelled', 'Đơn đã hủy', 409);
    h.requireAccess(q, h.visitOf(rx.visit_id), true);
    const on = q.body?.on !== false;
    if (on) db.run('INSERT OR IGNORE INTO clinical_rx_longterm(prescription_id, marked_by) VALUES (?,?)', rx.id, q.user.id);
    else db.run('DELETE FROM clinical_rx_longterm WHERE prescription_id = ?', rx.id);
    q.audit(on ? 'mark_long_term' : 'unmark_long_term', 'prescription', rx.id);
    return { ok: true, long_term: on };
  });
  // Đơn nào trong danh sách ids (tối đa 50) đang được đánh dấu "đơn dài ngày"; đơn ngoài phạm vi của người xem bị bỏ qua.
  r.get('/api/clinical/refills/marks', ['doctor'], (q) => {
    const ids = String(q.query?.ids ?? '').split(',').map(Number).filter((n) => Number.isInteger(n) && n > 0).slice(0, 50), out = [];
    for (const id of ids) {
      const rx = db.get('SELECT visit_id FROM prescriptions WHERE id = ?', id);
      if (!rx || !db.get('SELECT 1 FROM clinical_rx_longterm WHERE prescription_id = ?', id)) continue;
      try { h.requireAccess(q, h.visitOf(rx.visit_id), false); out.push(id); } catch { /* ngoài phạm vi */ }
    }
    return { ids: out };
  });
  r.post('/api/clinical/refills/run', ['manager'], (q) => { const res = runDue(); q.audit('refill_run', 'clinical_refills', null, res); return res; });
}

module.exports = { migrate, routes, inQuiet, parseQuiet, TITLE, bodyOf };
