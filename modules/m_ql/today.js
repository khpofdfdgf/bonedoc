// "Hôm nay" cho app Quản lý: một lần gọi gom số liệu đã có ở bản máy tính (admin/dashboard, finance/dashboard).
// Quyền như route gốc: lượt khám + lịch hẹn = quản lý (chủ phòng khám thấy số lượng theo khu vực như bảng tổng quan khu vực); doanh thu = kế toán, quản lý, chủ phòng khám
// (và gói có tính năng 'reports'). Quản trị khu vực (admin) không có vai trò chuyên môn nên chỉ nhận cờ scope = 'system'. Phạm vi: phần 'reports' của khu vực.
const U = require('./lib');

const ZERO = { waiting: 0, examining: 0, done: 0, cancelled: 0 };
const avg = (a) => (a.length ? Math.round(a.reduce((s, x) => s + x, 0) / a.length) : null);

function build(q, ctx) {
  const { db } = ctx, t = U.today(), y = U.addDays(t, -1);
  const mgr = q.user.allowed(['manager']), ops = mgr || q.user.isOwner;
  const pick = q.query.branch_id != null && q.query.branch_id !== '' ? Number(q.query.branch_id) : null;
  if (pick != null && (!Number.isInteger(pick) || !q.scope.has(pick, 'reports'))) q.fail(403, 'Chi nhánh nằm ngoài phạm vi báo cáo của bạn');
  const ids = q.scope.branches('reports');
  const branches = ids.length > 1 ? db.all(`SELECT id, name FROM branches WHERE id IN (${ids.map(() => '?').join(',')}) AND active = 1 ORDER BY id`, ...ids) : [];
  const out = { date: t, generated_at: new Date().toISOString(), scope: ops ? 'management' : 'system', branch_id: pick, branches, visits: null, appointments: null, revenue: null };

  const sc = (col) => { const s = q.scope.sql(col, 'reports'); return pick == null ? s : { sql: `${s.sql} AND COALESCE(${col}, 1) = ?`, params: [...s.params, pick] }; };

  if (ops && U.hasTables(db, ['visits'])) {
    const v = sc('branch_id');
    const by = { ...ZERO };
    for (const r of db.all(`SELECT status, COUNT(*) AS n FROM visits WHERE substr(registered_at,1,10) = ? AND ${v.sql} GROUP BY status`, t, ...v.params)) by[r.status] = r.n;
    const waiting = db.all(`SELECT registered_at FROM visits WHERE status = 'waiting' AND substr(registered_at,1,10) = ? AND ${v.sql}`, t, ...v.params).map((r) => U.minutesSince(r.registered_at)).filter((x) => x != null);
    const served = db.all(`SELECT registered_at, started_at FROM visits WHERE started_at IS NOT NULL AND substr(registered_at,1,10) = ? AND ${v.sql}`, t, ...v.params)
      .map((r) => (U.parseTs(r.started_at) - U.parseTs(r.registered_at)) / 60000).filter((x) => Number.isFinite(x) && x >= 0);
    const total = (o) => o.waiting + o.examining + o.done;
    const yes = { ...ZERO };
    for (const r of db.all(`SELECT status, COUNT(*) AS n FROM visits WHERE substr(registered_at,1,10) = ? AND ${v.sql} GROUP BY status`, y, ...v.params)) yes[r.status] = r.n;
    out.visits = { total: total(by), yesterday: total(yes), by_status: by, waiting_now: by.waiting, wait_avg_min: avg(waiting), wait_max_min: waiting.length ? Math.max(...waiting) : null, served_wait_avg_min: avg(served) };
  }
  if (ops && U.hasTables(db, ['appointments'])) {
    const a = sc('branch_id'), by = {};
    for (const r of db.all(`SELECT status, COUNT(*) AS n FROM appointments WHERE substr(start_at,1,10) = ? AND ${a.sql} GROUP BY status`, t, ...a.params)) by[r.status] = r.n;
    out.appointments = { total: Object.values(by).reduce((s, n) => s + n, 0) - (by.cancelled || 0), pending: by.pending || 0, confirmed: by.confirmed || 0, arrived: (by.arrived || 0) + (by.in_progress || 0),
      done: by.done || 0, no_show: by.no_show || 0, cancelled: by.cancelled || 0 };
  }
  if (q.user.allowed(['accountant', 'manager', 'owner']) && ctx.hasFeature('reports') && U.hasTables(db, ['fin_receipts'])) {
    const L = require('../finance/lib');
    const rc = L.reportScope(db, q, 'branch_id');   // cùng phạm vi + kiểm tra ?branch_id= như finance/dashboard
    const sum = (d) => db.get(`SELECT COUNT(*) AS n, COALESCE(SUM(patient_due + bhyt_pay + third_pay), 0) AS total FROM fin_receipts WHERE status = 'active' AND substr(created_at,1,10) = ? AND ${rc.sql}`, d, ...rc.params);
    const a = sum(t), b = sum(y);
    const trend = db.all(`SELECT substr(created_at,1,10) AS day, COALESCE(SUM(patient_due + bhyt_pay + third_pay), 0) AS total FROM fin_receipts
      WHERE status = 'active' AND substr(created_at,1,10) > ? AND ${rc.sql} GROUP BY day ORDER BY day`, U.addDays(t, -7), ...rc.params);
    out.revenue = { today: a.total, receipts_today: a.n, yesterday: b.total, trend };
    q.audit('report', 'ql_today', null, { branch_id: pick });
  }
  return out;
}

module.exports = { build };
