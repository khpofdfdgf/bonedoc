// Cảnh báo cho người quản lý (app Quản lý, /m): chỉ gom những gì route gốc đã cho người này xem, cùng vai trò và phạm vi khu vực.
// Không đưa tên/mã/kết quả của bệnh nhân vào cảnh báo (kết quả nguy kịch: chỉ nêu bác sĩ phụ trách và thời gian chờ).
// Bảng của module khác chưa có thì bỏ qua loại đó.
const U = require('./lib');
const PU = require('../pharmacy/util');
const approvals = require('./approvals');

const CRITICAL_MIN = 30;   // kết quả nguy kịch chưa ai xác nhận quá số phút này thì báo cho quản lý
const LICENSE_DAYS = 30;   // chứng chỉ hành nghề còn tối đa số ngày này thì báo
const SEV = { high: 0, warn: 1, info: 2 };
const dmy = (s) => { const d = String(s || '').slice(0, 10); return /^\d{4}-\d{2}-\d{2}$/.test(d) ? d.split('-').reverse().join('/') : d; };
const daysBetween = (a, b) => Math.round((Date.parse(String(b).slice(0, 10)) - Date.parse(String(a).slice(0, 10))) / 864e5);
const A = (key, kind, severity, title, sub, at, extra = {}) => ({ key, kind, severity, title, sub: sub || '', at: U.isoOf(at), ...extra });

const SOURCES = [
  // Kết quả nguy kịch chưa ai xác nhận quá 30 phút (route gốc /api/clinical/lab/alerts chỉ bác sĩ nhận thấy; quản lý chỉ thấy tình trạng, không thấy nội dung).
  { kind: 'critical_unacked', tables: ['clinical_alerts', 'users'], need: (q) => q.user.allowed(['manager']),
    list: (q, { db }) => db.all(`SELECT a.id, a.created_at, u.full_name AS doctor, COALESCE(u.branch_id, 1) AS branch_id FROM clinical_alerts a LEFT JOIN users u ON u.id = a.doctor_id
        WHERE a.kind IN ('lab_critical','imaging_critical') AND a.ack_at IS NULL AND a.created_at <= datetime('now', ?) ORDER BY a.id LIMIT 500`, `-${CRITICAL_MIN} minutes`)
      .filter((x) => q.scope.has(x.branch_id, 'records')).slice(0, 50)   // lấy rộng rồi lọc phạm vi: không bỏ sót
      .map((x) => A(`critical:${x.id}`, 'critical_unacked', 'high', 'Kết quả nguy kịch chưa ai xác nhận', `${x.doctor ? 'BS. ' + x.doctor + ' · ' : ''}đã chờ ${U.minutesSince(x.created_at)} phút`, x.created_at,
        { hint: 'Liên hệ bác sĩ phụ trách để xác nhận đã biết kết quả.' })) },

  // Kho thuốc của chi nhánh mình: tồn thấp, cận date, hết hạn (cùng cách tính với /api/ph/alerts).
  { kind: 'pharmacy', tables: ['ph_batches', 'drugs'], need: (q) => q.user.allowed(['pharmacist', 'manager', 'accountant']),
    list: (q, { db }) => {
      const branch = Number(q.user.branch_id || 1), t = U.today(), cfg = PU.config(db, q.legal), out = [];
      const low = (PU.sharedFor(db).lowStock?.(branch)) || [];
      if (low.length) out.push(A('stock:low', 'low_stock', 'warn', `${low.length} thuốc dưới mức tồn tối thiểu`, low.slice(0, 3).map((x) => x.name).join(', ') + (low.length > 3 ? '...' : ''), new Date().toISOString(), { count: low.length, desktop: '#ph_stock' }));
      const near = Math.min(...(cfg.near_expiry_days || [30])), lim = U.addDays(t, near);
      const n = db.get('SELECT COUNT(*) AS n FROM ph_batches WHERE branch_id = ? AND qty_on_hand > 0 AND expiry_date >= ? AND expiry_date <= ?', branch, t, lim).n;
      if (n) out.push(A('stock:near', 'near_expiry', 'warn', `${n} lô thuốc còn dưới ${near} ngày hạn dùng`, 'Ưu tiên xuất, trả nhà cung cấp hoặc hủy', new Date().toISOString(), { count: n, desktop: '#ph_stock' }));
      const e = db.get('SELECT COUNT(*) AS n FROM ph_batches WHERE branch_id = ? AND qty_on_hand > 0 AND expiry_date < ?', branch, t).n;
      if (e) out.push(A('stock:expired', 'expired', 'high', `${e} lô thuốc đã hết hạn còn tồn`, 'Cần lập phiếu hủy', new Date().toISOString(), { count: e, desktop: '#ph_stock' }));
      return out;
    } },

  // Chứng chỉ hành nghề sắp hết hạn (hr/licenses/expiring: hr, manager, accountant; lọc theo phạm vi nhân sự).
  { kind: 'license', tables: ['hr_licenses', 'hr_employees'], need: (q) => q.user.allowed(['hr', 'manager', 'accountant']),
    list: (q, { db }) => {
      const t = U.today(), lim = U.addDays(t, LICENSE_DAYS);
      return db.all(`SELECT l.id, l.type, l.number, l.expires_at, e.full_name, e.branch_id FROM hr_licenses l JOIN hr_employees e ON e.id = l.employee_id
          WHERE l.status = 'active' AND l.expires_at IS NOT NULL AND e.status <> 'resigned' AND substr(l.expires_at, 1, 10) <= ? ORDER BY l.expires_at LIMIT 1000`, lim)
        .filter((x) => q.scope.has(x.branch_id ?? 1, 'staff')).slice(0, 30)
        .map((x) => { const d = daysBetween(t, x.expires_at);
          return A(`license:${x.id}`, 'license', d <= 7 ? 'high' : 'warn', `${x.full_name}: chứng chỉ ${d < 0 ? 'đã hết hạn' : 'sắp hết hạn'}`,
            `${x.type || 'Chứng chỉ'}${x.number ? ' ' + x.number : ''} · ${d < 0 ? 'quá hạn ' + (-d) + ' ngày' : d === 0 ? 'hết hạn hôm nay' : 'còn ' + d + ' ngày'} (${dmy(x.expires_at)})`, x.expires_at, { desktop: '#hr_employees' }); });
    } },

  // Cảnh báo quản trị (sao lưu, an ninh): route gốc chỉ vai trò admin (chủ phòng khám có vai trò này).
  { kind: 'admin', tables: ['adm_alerts'], need: (q) => q.user.allowed(['admin']),
    list: (q, { db }) => db.all('SELECT id, kind, severity, message, created_at FROM adm_alerts WHERE acked_at IS NULL ORDER BY id DESC LIMIT 20')
      .map((x) => A(`adm:${x.id}`, 'admin', x.severity === 'high' ? 'high' : 'warn', U.clip(x.message, 100), 'Cảnh báo quản trị', x.created_at, { desktop: '#adm_security' })) },

  // Kiosk hết giấy / lỗi máy in chưa xử lý (route gốc: quản lý, lọc theo phạm vi chi nhánh của kiosk).
  { kind: 'kiosk', tables: ['reception_kiosk_alerts', 'reception_kiosks'], need: (q) => q.user.allowed(['manager']),
    list: (q, { db }) => db.all(`SELECT a.id, a.kind, a.at, k.name AS kiosk, k.branch_id FROM reception_kiosk_alerts a JOIN reception_kiosks k ON k.id = a.kiosk_id
        WHERE a.resolved_at IS NULL ORDER BY a.id DESC LIMIT 50`)
      .filter((x) => q.scope.has(x.branch_id ?? 1, 'patients'))
      .map((x) => A(`kiosk:${x.id}`, 'kiosk', 'warn', `${x.kiosk}: ${x.kind === 'paper_out' ? 'hết giấy in số thứ tự' : 'lỗi máy in'}`, 'Kiosk lấy số', x.at, { desktop: '#queue_kiosks' })) },

  // Lượt truy cập khẩn cấp ("phá kính") chưa xem lại: gom thành một dòng, duyệt ở tab Chờ duyệt.
  { kind: 'break_glass', tables: ['clinical_break_glass', 'users', 'patients'], need: (q) => q.user.allowed(['manager']),
    list: (q, ctx) => {
      const rows = approvals.collect(q, ctx, { only: 'bg_review' });
      if (!rows.length) return [];
      return [A('bg:pending', 'break_glass', 'warn', `${rows.length} lượt truy cập khẩn cấp chờ xem lại`, 'Ghi nhận hợp lý hoặc vi phạm', rows[0].at, { count: rows.length, app: '#ql_approvals', desktop: '#clin_breakglass' })];
    } },

  // Lịch bảo trì phòng/thiết bị: đã quá giờ kết thúc mà chưa đóng, hoặc sẽ bắt đầu trong 24 giờ tới.
  { kind: 'maintenance', tables: ['reception_maintenance'], need: (q) => q.user.allowed(['manager']),
    list: (q, { db }) => {
      const now = U.nowLocal().slice(0, 16), soon = new Date(Date.now() + 864e5), pad = (n) => String(n).padStart(2, '0');
      const lim = `${soon.getFullYear()}-${pad(soon.getMonth() + 1)}-${pad(soon.getDate())}T${pad(soon.getHours())}:${pad(soon.getMinutes())}`;
      return db.all("SELECT id, target_type, target, from_at, to_at, kind, reason FROM reception_maintenance WHERE status = 'planned' AND (to_at < ? OR from_at <= ?) ORDER BY from_at LIMIT 30", now, lim)
        .map((x) => { const late = x.to_at < now;
          return A(`maint:${x.id}`, 'maintenance', late ? 'warn' : 'info', `${x.kind === 'repair' ? 'Sửa chữa' : 'Bảo trì'} ${x.target_type === 'room' ? 'phòng' : 'thiết bị'} ${x.target}`,
            `${x.from_at.replace('T', ' ')} → ${x.to_at.replace('T', ' ')}${late ? ' · đã quá hạn, chưa đóng lịch' : ''}`, x.from_at, { desktop: '#queue_rooms' }); });
    } },
];

function collect(q, ctx) {
  const out = [];
  for (const S of SOURCES) {
    if (!U.hasTables(ctx.db, S.tables) || !S.need(q, ctx)) continue;
    out.push(...S.list(q, ctx));
  }
  return out.sort((a, b) => (SEV[a.severity] - SEV[b.severity]) || String(b.at || '').localeCompare(String(a.at || '')));
}

module.exports = { collect, CRITICAL_MIN };
