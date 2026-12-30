// Route nhân viên của module pa_records (/api/pa-records/...) + dịch vụ ctx.services.pa_records + tác vụ nền.
const runtime = require('../../core/runtime');
const P = require('../pa/common');
const { make, KINDS } = require('./core');

const STAFF = ['doctor', 'technician', 'manager'];
const BOOL = (v) => v === '0' || v === '1';
const INT = (min, max) => (v) => /^\d+$/.test(v) && +v >= min && +v <= max;
// Kiểm tra từng khóa cài đặt (giá trị luôn là chuỗi)
const RULES = {
  'patientapp.enabled': [BOOL, 'Chỉ nhận 0 (tắt) hoặc 1 (bật)'],
  'patientapp.booking_enabled': [BOOL, 'Chỉ nhận 0 (tắt) hoặc 1 (bật)'],
  'patientapp.booking_auto_confirm': [BOOL, 'Chỉ nhận 0 (tắt) hoặc 1 (bật)'],
  'patientapp.booking_days_ahead': [INT(1, 365), 'Số ngày đặt trước từ 1 đến 365'],
  'patientapp.booking_choose_doctor': [BOOL, 'Chỉ nhận 0 (tắt) hoặc 1 (bật)'],
  'patientapp.results_policy': [(v) => v === 'after_approval' || v === 'manual', 'Chính sách kết quả chỉ nhận after_approval hoặc manual'],
  'patientapp.results_delay_hours': [INT(0, 168), 'Độ trễ hiện kết quả từ 0 đến 168 giờ'],
  'patientapp.critical_hold': [BOOL, 'Chỉ nhận 0 (tắt) hoặc 1 (bật)'],
  'patientapp.show_diagnosis': [BOOL, 'Chỉ nhận 0 (tắt) hoặc 1 (bật)'],
  'patientapp.show_invoices': [BOOL, 'Chỉ nhận 0 (tắt) hoặc 1 (bật)'],
  'patientapp.share_enabled': [BOOL, 'Chỉ nhận 0 (tắt) hoặc 1 (bật)'],
  'patientapp.show_prescriptions': [BOOL, 'Chỉ nhận 0 (tắt) hoặc 1 (bật)'],
  'patientapp.claim_days': [INT(1, 365), 'Số ngày hiệu lực mã nhận hồ sơ từ 1 đến 365'],
  'patientapp.claim_on_prescription': [BOOL, 'Chỉ nhận 0 (tắt) hoặc 1 (bật)'],
};

module.exports = function routes(r, ctx) {
  const { db } = ctx;
  const R = make(ctx);
  ctx.services.pa_records = { visits: R.visits, visit: R.visit, results: R.results, result: R.result, file: R.file, journey: R.journey, sweep: R.sweep };

  // Tác vụ nền ~60 giây: không giữ tiến trình sống (unref), lỗi (CSDL đã đóng...) bỏ qua, lần sau thử lại.
  const timer = setInterval(runtime.leaderOnly(() => { try { R.sweep(); } catch { /* bỏ qua */ } }), 60e3);
  timer.unref?.();

  const need = (q, kind, id) => {
    if (!KINDS.includes(kind)) q.fail(404, 'Không thấy kết quả');
    const it = R.findAny(kind, id);
    if (!it) q.fail(404, 'Không thấy kết quả');
    if (!q.scope.has(it.branch_id, 'records')) q.fail(403, 'Kết quả thuộc chi nhánh/khu vực khác');
    return it;
  };
  const reasonOf = (q, min) => {
    const s = String(q.body.reason ?? q.body.note ?? '').trim();
    if (s.length < min) q.fail(400, 'Cần ghi lý do (ít nhất ' + min + ' ký tự)', { field: 'reason' });
    return s.slice(0, 300);
  };
  const done = (it) => ({ ok: true, state: R.decorate(it, R.policy()).state });

  r.get('/api/pa-records/results', STAFF, (q) => {
    const status = q.query.status || undefined;
    if (status && !Object.keys(R.STATE_LABEL).includes(status)) q.fail(400, 'Trạng thái không hợp lệ', { field: 'status' });
    const days = Math.min(Math.max(parseInt(q.query.days, 10) || 30, 1), 365);
    const out = R.staffList({ days, status, q: q.query.q, scope: (b) => q.scope.has(b, 'records') });
    q.audit('view', 'pa_results', null, { count: out.items.length });
    return { ...out, labels: R.STATE_LABEL };
  });

  // Giữ lại: nhân viên chưa muốn bệnh nhân thấy (đang kiểm tra lại, chờ báo trực tiếp...)
  r.post('/api/pa-records/results/:kind/:id/hold', STAFF, (q) => {
    const it = need(q, q.params.kind, q.params.id), reason = reasonOf(q, 3);
    R.setPub(it.kind, it.id, 'held', q.user, reason);
    q.audit('pa_result_hold', 'pa_result', `${it.kind}:${it.id}`, { reason });
    return done(it);
  });
  // Cho hiện: bác sĩ đã báo bệnh nhân (bắt buộc với kết quả nguy kịch khi bật giữ lại)
  r.post('/api/pa-records/results/:kind/:id/release', ['doctor'], (q) => {
    const it = need(q, q.params.kind, q.params.id);
    if (!it.approved) q.fail(409, 'Kết quả chưa được duyệt');
    const note = String(q.body.note ?? q.body.reason ?? '').trim().slice(0, 300) || null;
    R.setPub(it.kind, it.id, 'released', q.user, note);
    q.audit('pa_result_release', 'pa_result', `${it.kind}:${it.id}`, { critical: !!it.critical, note });
    try { R.sweep(); } catch { /* tác vụ nền sẽ báo sau */ }
    return done(it);
  });
  // Phát hành (chính sách "manual", hoặc hiện sớm khi còn chờ độ trễ / bỏ giữ). Kết quả nguy kịch phải qua "cho hiện" của bác sĩ.
  r.post('/api/pa-records/results/:kind/:id/publish', STAFF, (q) => {
    const it = need(q, q.params.kind, q.params.id);
    if (!it.approved) q.fail(409, 'Kết quả chưa được duyệt');
    if (it.critical && R.policy().hold) q.fail(409, 'Kết quả nguy kịch: bác sĩ cần bấm "Đã báo bệnh nhân, cho hiện"');
    R.setPub(it.kind, it.id, 'published', q.user, null);
    q.audit('pa_result_publish', 'pa_result', `${it.kind}:${it.id}`, {});
    try { R.sweep(); } catch { /* tác vụ nền sẽ báo sau */ }
    return done(it);
  });

  // Cài đặt app bệnh nhân (mọi khóa patientapp.*)
  r.get('/api/pa-records/settings', ['admin', 'manager'], () => ({ settings: P.allSettings(db), defaults: P.DEFAULTS }));
  r.put('/api/pa-records/settings', ['admin', 'manager'], (q) => {
    const b = q.body?.settings ?? q.body ?? {};
    const keys = Object.keys(b);
    if (!keys.length) q.fail(400, 'Không có cài đặt nào để lưu');
    const clean = {};
    for (const k of keys) {
      const rule = RULES[k];
      if (!rule) q.fail(400, `Cài đặt không hợp lệ: ${k}`, { field: k });
      const v = typeof b[k] === 'boolean' ? (b[k] ? '1' : '0') : String(b[k] ?? '').trim();
      if (!rule[0](v)) q.fail(400, rule[1], { field: k });
      clean[k] = v;
    }
    const before = P.allSettings(db);
    db.tx(() => { for (const [k, v] of Object.entries(clean)) P.setSetting(db, k, v); });
    const changed = Object.fromEntries(Object.entries(clean).filter(([k, v]) => before[k] !== v).map(([k, v]) => [k, { from: before[k], to: v }]));
    q.audit('pa_settings_update', 'settings', null, changed);
    return { ok: true, settings: P.allSettings(db) };
  });
};
