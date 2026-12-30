// Module quản trị & quản lý: dashboard điều hành, người dùng, nhật ký, chi nhánh, cấu hình,
// bảo vệ dữ liệu cá nhân (NĐ 13/2023/NĐ-CP, Luật BVDLCN 2025), sao lưu.
// Bảng riêng: adm_*. Xem docs/modules/admin.md.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { vnDay } = require('../core/time');
const ext = require('./admin/ext');
const reports = require('./admin/reports');
const integrations = require('./admin/integrations');
const liveIntegrations = require('./integrations/live');

const MGR = ['admin', 'manager'];
const CONFIG_KEYS = {
  clinic_name: 'Tên phòng khám', clinic_address: 'Địa chỉ', clinic_phone: 'Điện thoại', clinic_email: 'Email',
  kcb_code: 'Mã cơ sở KCB (BHYT)', timezone: 'Múi giờ', currency: 'Tiền tệ', rounding: 'Quy tắc làm tròn',
  lock_period_days: 'Số ngày khóa sổ', print_header: 'Đầu trang mẫu in', print_footer: 'Chân trang mẫu in',
  alert_email: 'Email nhận cảnh báo sao lưu', alert_zalo_phone: 'SĐT Zalo nhận cảnh báo', backup_rpo_hours: 'Mục tiêu RPO (giờ)', backup_rto_hours: 'Mục tiêu RTO (giờ)', expiry_warn_days: 'Cảnh báo lô thuốc sắp hết hạn (ngày)',
  // Đợt 9 (nhóm CH): khóa thêm, giữ nguyên các khóa cũ ở trên. Kiểu và giới hạn từng khóa: modules/setup/config-schema.js
  clinic_website: 'Trang web phòng khám', clinic_open_time: 'Giờ mở cửa', clinic_close_time: 'Giờ đóng cửa',
  clinic_lunch_start: 'Nghỉ trưa từ', clinic_lunch_end: 'Nghỉ trưa đến',
};
const CONFIG_SCHEMA = require('./setup/config-schema');
const DSR_TYPES = { view: 'Xem dữ liệu', export: 'Sao chép/xuất dữ liệu', rectify: 'Chỉnh sửa', withdraw_consent: 'Rút đồng ý tiếp thị', delete: 'Xóa dữ liệu' };
const RECTIFY_FIELDS = ['full_name', 'dob', 'gender', 'phone', 'email', 'address', 'ethnicity', 'nationality', 'occupation',
  'guardian_name', 'guardian_phone', 'guardian_relation'];
const DEFAULT_DSR_HOURS = 72, DEFAULT_BREACH_HOURS = 72, DEFAULT_RETENTION_YEARS = 10, DEFAULT_NARCOTIC_YEARS = 2;

const DEFAULT_DPIA_REVIEW_MONTHS = 12, DEFAULT_EXPORT_REASON_MIN = 10;   // chưa có khóa trong legal-params: xem docs/legal-keys/admin.json
const BACKUP_MAGIC = Buffer.from('CLBK1\n');   // định dạng: magic | iv(12) | tag(16) | ciphertext (AES-256-GCM, AAD = magic)
const EXTRA_EXPORT_TABLES = ['clinical_encounters', 'clinical_documents', 'clinical_addenda', 'clinical_order_results', 'appointments', 'fin_receipts', 'fin_receipt_items', 'fin_payments', 'fin_refunds', 'fin_invoices', 'fin_advances'];

const pad = (n) => String(n).padStart(2, '0');
const localDate = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const stamp = (d = new Date()) => `${localDate(d).replace(/-/g, '')}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
const addHours = (iso, h) => new Date(new Date(iso).getTime() + h * 3600e3).toISOString();
const tableExists = (db, name) => !!db.get("SELECT 1 FROM sqlite_master WHERE type='table' AND name = ?", name);

module.exports = {
  name: 'admin',

  migrate(db) {
    db.exec(`
    CREATE TABLE IF NOT EXISTS adm_config(key TEXT PRIMARY KEY, value TEXT, updated_by INTEGER, updated_at TEXT DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE IF NOT EXISTS adm_dsr_requests(
      id INTEGER PRIMARY KEY, code TEXT UNIQUE, patient_id INTEGER NOT NULL REFERENCES patients(id),
      type TEXT NOT NULL, detail TEXT, changes TEXT,
      status TEXT NOT NULL DEFAULT 'new',          -- new | done | partial | rejected
      received_at TEXT NOT NULL, due_at TEXT NOT NULL, assignee_id INTEGER,
      result TEXT, legal_basis TEXT, closed_at TEXT, created_by INTEGER);
    CREATE INDEX IF NOT EXISTS ix_adm_dsr_status ON adm_dsr_requests(status, due_at);
    CREATE TABLE IF NOT EXISTS adm_breaches(
      id INTEGER PRIMARY KEY, code TEXT UNIQUE, detected_at TEXT NOT NULL, notify_due_at TEXT NOT NULL,
      description TEXT NOT NULL, affected_count INTEGER DEFAULT 0, data_types TEXT, severity TEXT DEFAULT 'medium',
      measures TEXT, status TEXT NOT NULL DEFAULT 'open',      -- open | notified | closed
      notified_authority_at TEXT, notified_subjects_at TEXT, created_by INTEGER, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE IF NOT EXISTS adm_backups(
      id INTEGER PRIMARY KEY, filename TEXT UNIQUE NOT NULL, size_bytes INTEGER, created_by INTEGER, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
    -- Người phụ trách bảo vệ dữ liệu cá nhân (BVDLCN): chỉ thêm, dòng mới nhất là người đương nhiệm.
    CREATE TABLE IF NOT EXISTS adm_dpo(
      id INTEGER PRIMARY KEY, full_name TEXT NOT NULL, title TEXT, department TEXT, email TEXT, phone TEXT,
      appointed_at TEXT, created_by INTEGER, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
    -- Hồ sơ đánh giá tác động xử lý dữ liệu cá nhân (DPIA).
    CREATE TABLE IF NOT EXISTS adm_dpia(
      id INTEGER PRIMARY KEY, code TEXT UNIQUE, title TEXT NOT NULL, scope TEXT, purpose TEXT, data_categories TEXT, risks TEXT, measures TEXT,
      status TEXT NOT NULL DEFAULT 'draft',        -- draft | completed | archived
      assessed_by INTEGER, assessed_at TEXT, next_review_at TEXT, created_by INTEGER, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
    -- Lưu trữ/chuyển dữ liệu ra nước ngoài hoặc lên đám mây.
    CREATE TABLE IF NOT EXISTS adm_data_transfers(
      id INTEGER PRIMARY KEY, destination TEXT NOT NULL, provider TEXT, country TEXT NOT NULL, storage_type TEXT NOT NULL,   -- cloud | transfer | backup
      data_categories TEXT, purpose TEXT, encrypted_at_rest INTEGER NOT NULL DEFAULT 0, encrypted_in_transit INTEGER NOT NULL DEFAULT 0,
      dpia_id INTEGER REFERENCES adm_dpia(id), abroad INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'pending',      -- pending | approved | rejected
      decided_by INTEGER, decided_at TEXT, decision_note TEXT, created_by INTEGER, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
    `);
    const addCol = (table, col, type) => { if (!db.all(`PRAGMA table_info(${table})`).some(c => c.name === col)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${type}`); };
    addCol('adm_backups', 'sha256', 'TEXT');
    addCol('adm_backups', 'encrypted', 'INTEGER DEFAULT 0');
    addCol('adm_backups', 'verified_at', 'TEXT');
    addCol('adm_dsr_requests', 'identity_verified_by', 'INTEGER');
    addCol('adm_dsr_requests', 'identity_verified_at', 'TEXT');
    addCol('adm_dsr_requests', 'identity_method', 'TEXT');
    addCol('adm_dsr_requests', 'identity_note', 'TEXT');
    ext.migrate(db);
    reports.migrate(db);
    integrations.migrate(db);
    liveIntegrations.migrate(db);
  },

  menu: [
    { key: 'adm_dashboard', label: 'Tổng quan', roles: MGR, icon: 'dashboard', group: 'admin', order: 1 },
    { key: 'adm_regions', label: 'Khu vực', roles: ['admin'], icon: 'map-pin', group: 'admin', order: 2 },
    { key: 'adm_links', label: 'Liên khu vực', roles: ['owner'], feature: 'region_links', icon: 'link', group: 'admin', order: 3 },
    { key: 'adm_users', label: 'Người dùng', roles: ['admin'], icon: 'users', group: 'admin', order: 4 },
    { key: 'adm_permissions', label: 'Phân quyền', roles: MGR, icon: 'key', group: 'admin', order: 5 },
    { key: 'adm_branches', label: 'Chi nhánh', roles: MGR, icon: 'building', group: 'admin', order: 6 },
    { key: 'adm_audit', label: 'Nhật ký', roles: MGR, icon: 'log', group: 'admin', order: 7 },
    { key: 'adm_reports', label: 'Báo cáo quản trị', roles: MGR, icon: 'chart', group: 'admin', order: 8 },
    { key: 'adm_security', label: 'An ninh', roles: ['admin'], icon: 'shield', group: 'admin', order: 9 },
    { key: 'adm_privacy', label: 'Dữ liệu cá nhân', roles: ['admin', 'manager', 'receptionist'], icon: 'lock', group: 'admin', order: 10 },
    { key: 'adm_integrations', label: 'Tích hợp', roles: ['owner'], icon: 'handshake', group: 'admin', order: 11 },
    { key: 'adm_settings', label: 'Cấu hình', roles: ['owner'], icon: 'settings', group: 'admin', order: 12 },
    { key: 'adm_backup', label: 'Sao lưu', roles: ['owner'], icon: 'database', group: 'admin', order: 13 },
  ],
  routes(r, ctx) {
    const { db, fail } = ctx;
    ctx.liveIntegrations = liveIntegrations.createService(ctx);
    let X;   // phần mở rộng (modules/admin/ext.js), gán ở cuối routes()
    const legalOf = (q) => q.legal || ctx.legal.get();
    const dsrHours = (q) => Number(legalOf(q).data_protection?.dsr_hours) || DEFAULT_DSR_HOURS;   // chưa có khóa: mặc định 72h (đề xuất thêm vào legal-params)
    const retentionYears = (q, key = 'outpatient_medical_record', dflt = DEFAULT_RETENTION_YEARS) =>
      Number(legalOf(q).records_retention_years?.[key]) || dflt;
    const yearsAgo = (n) => { const d = new Date(); d.setFullYear(d.getFullYear() - n); return d.toISOString(); };

    // ================= Dashboard =================
    function revenue(from, to, q) {
      // Đọc bảng fin_* nếu module tài chính đã tạo; dò cột để không phụ thuộc cấu trúc.
      // Ưu tiên fin_payments (tiền thực thu, trừ hoàn tiền): doanh thu không phụ thuộc việc đã phát hành hóa đơn hay chưa.
      if (tableExists(db, 'fin_payments')) {
        // Bỏ khoản chuyển khoản/QR chưa đối soát (view của finance) nếu có.
        let src = db.get("SELECT 1 FROM sqlite_master WHERE type='view' AND name='fin_payments_effective'") ? 'fin_payments_effective' : 'fin_payments';
        if (q && !q.user.isOwner) { const ids = q.scope.branches('reports').map(Number).filter(Number.isInteger); src = `(SELECT * FROM ${src} WHERE receipt_id IN (SELECT id FROM fin_receipts WHERE COALESCE(branch_id, 1) IN (${ids.length ? ids.join(',') : 'NULL'})))`; }   // phạm vi khu vực
        const row = db.get(`SELECT COALESCE(SUM(CASE WHEN kind = 'refund' THEN -amount ELSE amount END),0) AS s, COUNT(*) AS n FROM ${src}
          WHERE kind IN ('pay','refund') AND substr(created_at,1,10) >= ? AND substr(created_at,1,10) <= ?`, from, to);
        return { available: true, source: 'fin_payments', amount: row.s, count: row.n };
      }
      const t = ['fin_invoices'].find(n => tableExists(db, n));
      if (!t) return { available: false };
      const cols = db.all(`PRAGMA table_info(${t})`).map(c => c.name);
      const amt = ['paid_amount', 'amount', 'total'].find(c => cols.includes(c));
      const dt = ['paid_at', 'issued_at', 'created_at'].find(c => cols.includes(c));
      if (!amt || !dt) return { available: false };
      const st = cols.includes('status') ? " AND status NOT IN ('cancelled','void','draft','deleted')" : '';
      const row = db.get(`SELECT COALESCE(SUM(${amt}),0) AS s, COUNT(*) AS n FROM ${t} WHERE substr(${dt},1,10) >= ? AND substr(${dt},1,10) <= ?${st}`, from, to);
      return { available: true, source: t, amount: row.s, count: row.n };
    }
    // Số liệu hệ thống (không có dữ liệu lâm sàng/tài chính): admin xem được. Quản trị khu vực chỉ thấy số liệu các khu vực mình quản trị.
    function systemStats(q) {
      const nowIso = new Date().toISOString(), owner = q.user.isOwner, mine = new Set(q.scope.adminRegions());
      const regionOf = Object.fromEntries(db.all('SELECT id, region_id FROM branches').map(b => [b.id, b.region_id ?? 1]));
      const users = db.all('SELECT id, roles, active, locked_until, branch_id FROM users').filter(u => owner || mine.has(regionOf[u.branch_id || 1] ?? 1));
      const brs = db.all('SELECT id, active FROM branches').filter(b => owner || mine.has(regionOf[b.id] ?? 1));
      const ids = new Set(users.map(u => u.id));
      const since = new Date(Date.now() - 86400e3).toISOString().replace('T', ' ').slice(0, 19);
      return {
        users_active: users.filter(u => u.active).length,
        users_disabled: users.filter(u => !u.active).length,
        users_locked: users.filter(u => u.locked_until && u.locked_until > nowIso).length,
        admins_active: users.filter(u => u.active && u.roles.split(',').includes('admin')).length,
        branches_active: brs.filter(b => b.active).length,
        backups: owner ? db.get('SELECT COUNT(*) AS n, MAX(created_at) AS last_at FROM adm_backups') : null,   // sao lưu: chỉ chủ
        audit_24h: db.all('SELECT user_id FROM audit_log WHERE at >= ?', since).filter(x => owner || ids.has(x.user_id)).length,
        dsr_open: db.get("SELECT COUNT(*) AS n FROM adm_dsr_requests WHERE status = 'new'").n,
        dsr_overdue: db.get("SELECT COUNT(*) AS n FROM adm_dsr_requests WHERE status = 'new' AND due_at < ?", nowIso).n,
        breaches_open: db.get("SELECT COUNT(*) AS n FROM adm_breaches WHERE status = 'open'").n,
        alerts_open: owner ? db.get('SELECT COUNT(*) AS n FROM adm_alerts WHERE acked_at IS NULL').n : null,
      };
    }
    // Bảng tổng quan theo khu vực: chi nhánh, tài khoản, admin, lượt khám hôm nay (theo phạm vi 'reports'; người không có quyền xem báo cáo của khu vực thì không có số lượt khám).
    function regionOverview(q, today) {
      const canRep = new Set(q.scope.regions('reports'));
      const rows = db.all('SELECT id, code, name, active FROM regions ORDER BY id').filter(rg => q.user.isOwner || q.scope.canAdminRegion(rg.id) || canRep.has(rg.id));
      const br = db.all('SELECT id, region_id, active FROM branches'), us = db.all("SELECT id, roles, branch_id, active, kind FROM users WHERE kind <> 'partner'");
      const extraAdmin = db.all('SELECT user_id, region_id FROM user_regions WHERE is_admin = 1');
      const visitsBy = tableExists(db, 'visits') ? db.all("SELECT branch_id, COUNT(*) AS n FROM visits WHERE substr(registered_at,1,10) = ? AND status <> 'cancelled' GROUP BY branch_id", today) : [];
      return rows.map(rg => {
        const bids = br.filter(b => (b.region_id ?? 1) === rg.id).map(b => b.id);
        const inRegion = us.filter(u => bids.includes(u.branch_id || 1));
        return { id: rg.id, code: rg.code, name: rg.name, active: rg.active, can_admin: q.scope.canAdminRegion(rg.id),
          branches: br.filter(b => (b.region_id ?? 1) === rg.id && b.active).length, users: inRegion.filter(u => u.active).length,
          admins: us.filter(u => u.active && u.roles.split(',').includes('admin') && (bids.includes(u.branch_id || 1) || extraAdmin.some(x => x.user_id === u.id && x.region_id === rg.id))).length,
          visits_today: (q.user.isOwner || (q.user.roles.includes('manager') && canRep.has(rg.id))) ? visitsBy.filter(v => bids.includes(v.branch_id || 1)).reduce((s, v) => s + v.n, 0) : null };
      });
    }    r.get('/api/adm/dashboard', MGR, (q) => {
      const today = localDate(), now = new Date();
      // Admin chỉ thấy số liệu hệ thống; doanh thu, lượt khám, bệnh phổ biến, hiệu suất bác sĩ chỉ cho vai trò manager.
      if (!q.user.roles.includes('manager')) return { scope: 'system', date: today, system: systemStats(q), by_region: regionOverview(q, today) };
      const monthStart = today.slice(0, 8) + '01';
      const days = Math.min(Math.max(Number(q.query.days) || 30, 1), 365);
      const since = localDate(new Date(now.getTime() - days * 86400e3));
      const vs = q.scope.sql('v.branch_id', 'reports'), vs0 = q.scope.sql('branch_id', 'reports');
      const byStatus = db.all(`SELECT status, COUNT(*) AS n FROM visits v WHERE substr(registered_at,1,10) = ? AND ${vs.sql} GROUP BY status`, today, ...vs.params);
      const visitsToday = byStatus.reduce((s, x) => s + x.n, 0);
      const diseases = db.all(`SELECT diagnosis_icd AS icd, MAX(diagnosis_text) AS text, COUNT(*) AS n FROM prescriptions
        WHERE diagnosis_icd IS NOT NULL AND diagnosis_icd <> '' AND status <> 'cancelled' AND substr(issued_at,1,10) >= ?
        AND visit_id IN (SELECT id FROM visits WHERE ${vs0.sql}) GROUP BY diagnosis_icd ORDER BY n DESC, icd LIMIT 10`, since, ...vs0.params);
      const doctors = db.all(`SELECT u.id, u.full_name, COUNT(v.id) AS visits,
          SUM(v.status = 'done') AS done,
          ROUND(AVG(CASE WHEN v.started_at IS NOT NULL AND v.finished_at IS NOT NULL
            THEN (julianday(v.finished_at) - julianday(v.started_at)) * 1440 END), 1) AS avg_minutes,
          (SELECT COUNT(*) FROM prescriptions p WHERE p.doctor_id = u.id AND p.status <> 'cancelled' AND substr(p.issued_at,1,10) >= ?) AS prescriptions
        FROM users u JOIN visits v ON v.doctor_id = u.id AND v.status <> 'cancelled' AND substr(v.registered_at,1,10) >= ? AND ${vs.sql}
        GROUP BY u.id ORDER BY visits DESC`, since, since, ...vs.params);
      return {
        scope: 'management', system: systemStats(q), by_region: regionOverview(q, today), date: today, days,
        visits_today: visitsToday, visits_by_status: byStatus,
        waiting_now: db.get(`SELECT COUNT(*) AS n FROM visits v WHERE status = 'waiting' AND substr(registered_at,1,10) = ? AND ${vs.sql}`, today, ...vs.params).n,
        revenue_today: revenue(today, today, q), revenue_month: revenue(monthStart, today, q),
        common_diseases: diseases, doctor_performance: doctors,
      };
    });

    // ================= Người dùng =================
    // Danh sách theo phạm vi: chủ phòng khám thấy mọi tài khoản; quản trị khu vực thấy tài khoản thuộc khu vực mình quản trị.
    // Mỗi dòng có can_manage (UI ẩn nút khi không quản lý được), khu vực chính (theo chi nhánh), khu vực thêm; lọc ?region_id= (khu vực chính hoặc thêm), ?kind=staff|partner.
    r.get('/api/adm/users', ['admin'], (q) => {
      const regionOf = Object.fromEntries(db.all('SELECT id, region_id FROM branches').map(b => [b.id, b.region_id ?? 1]));
      const extra = {};
      for (const x of db.all('SELECT user_id, region_id, is_admin FROM user_regions ORDER BY region_id')) (extra[x.user_id] ??= []).push({ region_id: x.region_id, is_admin: x.is_admin });
      const fr = q.query.region_id ? Number(q.query.region_id) : null, fk = ['staff', 'partner', 'owner'].includes(q.query.kind) ? q.query.kind : null;
      const nowIso = new Date().toISOString(), live = ctx.sessions.countByUser();   // số phiên đăng nhập còn sống của từng tài khoản
      return db.all(`SELECT id, username, full_name, roles, branch_id, kind, partner_type, partner_id, partner_role, expires_at, totp_enabled, practice_license_no, license_expires_at, active, failed_logins, locked_until, created_at FROM users ORDER BY id`)
        .filter(u => q.user.isOwner || u.id === q.user.id || q.scope.canAdminBranch(u.branch_id || 1))
        .map(u => ({ ...u, region_id: regionOf[u.branch_id || 1] ?? 1, extra_regions: extra[u.id] || [] }))
        .filter(u => (fr == null || u.region_id === fr || u.extra_regions.some(x => x.region_id === fr)) && (!fk || u.kind === fk))
        .map(u => ({ ...u, sessions: live[u.id] || 0, can_manage: u.id !== q.user.id && ctx.accounts.canManage(q, u), expired: !!(u.expires_at && u.expires_at <= nowIso),
          locked: !!(u.locked_until && u.locked_until > nowIso), warnings: roleWarnings(u.roles.split(',').filter(Boolean), u.practice_license_no) }));
    });
    // Hồ sơ đối tác để gắn vào tài khoản đối tác (ph_partners của module dược; chưa có bảng thì UI cho nhập id).
    r.get('/api/adm/partner-profiles', ['admin'], (q) => {
      if (!tableExists(db, 'ph_partners')) return { available: false, items: [] };
      const t = String(q.query.type || '');
      const items = db.all('SELECT id, code, name, types, tax_code, active FROM ph_partners WHERE active = 1 ORDER BY name').filter(p => !t || String(p.types).split(',').includes(t));
      return { available: true, items };
    });
    // Vai trò chuyên môn cần chứng chỉ hành nghề (Luật Khám bệnh, chữa bệnh 2023); thiếu thì cảnh báo, không chặn.
    const LICENSED = ['doctor', 'technician', 'pharmacist'];
    const SPECIALIST = ['doctor', 'nurse', 'technician', 'pharmacist', 'cashier', 'accountant'];
    const roleWarnings = (roles, license) => {
      const w = [];
      const miss = LICENSED.filter(x => roles.includes(x));
      if (miss.length && !String(license || '').trim()) w.push({ code: 'missing_license', message: `Vai trò ${miss.map(x => ctx.ROLES[x]).join(', ')} cần số chứng chỉ hành nghề; tài khoản chưa có.` });
      if (roles.includes('admin') && roles.some(x => SPECIALIST.includes(x))) w.push({ code: 'admin_plus_specialist', message: 'Tài khoản vừa là quản trị hệ thống vừa có vai trò chuyên môn: nên dùng tài khoản riêng để tách nhiệm vụ.' });
      return w;
    };
    const ADMIN_SQL = "active = 1 AND (',' || roles || ',') LIKE '%,admin,%'";
    const adminCount = () => db.get(`SELECT COUNT(*) AS n FROM users WHERE ${ADMIN_SQL}`).n;
    // Gán vai trò (UI dùng route này thay cho PUT /api/users/:id của core): không gỡ admin cuối cùng; trả về cảnh báo.
    r.put('/api/adm/users/:id/roles', ['admin'], (q) => {
      const id = Number(q.params.id), u = db.get('SELECT * FROM users WHERE id = ?', id);
      if (!u) fail(404, 'Không thấy người dùng');
      // Chủ phòng khám tự thêm/bớt vai trò chuyên môn của mình (quyền quản trị luôn giữ); người khác không tự đổi vai trò.
      if (id === q.user.id) { if (u.kind !== 'owner') fail(403, 'Không tự đổi vai trò của chính mình; cần chủ phòng khám hoặc quản trị viên khác'); }
      else ctx.accounts.assertManage(q, u);   // chủ phòng khám chỉ do nền tảng đổi; quản trị khu vực chỉ quản lý khu vực mình
      if (!Array.isArray(q.body.roles)) fail(400, 'roles phải là mảng');
      const bad = q.body.roles.filter(x => !ctx.ROLES[x]);
      if (bad.length) fail(400, `Vai trò không hợp lệ: ${bad.join(', ')}`);
      const roles = ctx.accounts.ownerRoles(u, ctx.accounts.cleanRoles(q, [...new Set(q.body.roles)], u.kind));   // không cấp owner/partner; quản trị khu vực không cấp admin
      const before = u.roles.split(',').filter(Boolean);
      if (before.includes('admin') && !roles.includes('admin') && u.active && adminCount() <= 1)
        fail(409, id === q.user.id ? 'Bạn là quản trị viên cuối cùng, không thể tự gỡ vai trò quản trị' : 'Đây là quản trị viên cuối cùng, không thể gỡ vai trò quản trị');
      db.run('UPDATE users SET roles = ? WHERE id = ?', roles.join(','), id);
      // Người khác đổi vai trò: đăng xuất người đó để đăng nhập lại với vai trò mới.
      const loggedOut = id !== q.user.id && [...before].sort().join(',') !== [...roles].sort().join(',');
      if (loggedOut) db.run('DELETE FROM sessions WHERE user_id = ?', id);
      const warnings = roleWarnings(roles, u.practice_license_no);
      q.audit('update_roles', 'user', id, { before, after: roles, warnings: warnings.map(x => x.code), logged_out: loggedOut || undefined });
      return { ok: true, roles, warnings, logged_out: loggedOut };
    });
    r.post('/api/adm/users/:id/status', ['admin'], (q) => {
      const id = Number(q.params.id), active = q.body.active ? 1 : 0;
      const target = db.get('SELECT * FROM users WHERE id = ?', id);
      if (!target) fail(404, 'Không thấy người dùng');
      if (id === q.user.id && !active) fail(400, 'Không thể tự khóa tài khoản của mình');
      if (id !== q.user.id) ctx.accounts.assertManage(q, target);
      // bật lại tài khoản đối tác = cho xem lại ca của mọi chi nhánh: chỉ admin toàn phòng khám (khóa thì admin khu vực vẫn làm được)
      if (active && target.kind === 'partner') ctx.accounts.needGlobalAdmin(q);
      if (!active && adminCount() <= 1 && db.get(`SELECT 1 FROM users WHERE id = ? AND ${ADMIN_SQL}`, id)) fail(409, 'Đây là quản trị viên cuối cùng, không thể khóa');
      db.run('UPDATE users SET active = ? WHERE id = ?', active, id);
      if (!active) db.run('DELETE FROM sessions WHERE user_id = ?', id);   // không xóa vật lý, chỉ vô hiệu hóa
      q.audit(active ? 'unlock_account' : 'disable_account', 'user', id, { reason: String(q.body.reason || '').slice(0, 300) });
      return { ok: true };
    });
    // Đăng xuất mọi thiết bị của một tài khoản (nghi lộ mật khẩu, mất máy, nhân viên nghỉ việc). Cùng quyền quản lý như khóa / đặt lại mật khẩu.
    r.post('/api/adm/users/:id/logout-all', ['admin'], (q) => {
      const id = Number(q.params.id), target = db.get('SELECT * FROM users WHERE id = ?', id);
      if (!target) fail(404, 'Không thấy người dùng');
      if (id === q.user.id) fail(400, 'Muốn đăng xuất thiết bị của chính mình, dùng mục Phiên đăng nhập ở góc trên');
      ctx.accounts.assertManage(q, target);
      const n = db.run('DELETE FROM sessions WHERE user_id = ?', id).changes;
      q.audit('logout_all', 'user', id, { count: n, reason: String(q.body.reason || '').slice(0, 300) || undefined });
      return { ok: true, count: n };
    });
    r.post('/api/adm/users/:id/unlock', ['admin'], (q) => {
      const id = Number(q.params.id), target = db.get('SELECT * FROM users WHERE id = ?', id);
      if (!target) fail(404, 'Không thấy người dùng');
      if (id !== q.user.id) ctx.accounts.assertManage(q, target);
      db.run('UPDATE users SET failed_logins = 0, locked_until = NULL WHERE id = ?', id);
      q.audit('unlock_login', 'user', id); return { ok: true };
    });

    // ================= Chi nhánh =================
    const validBranch = (b, creating) => {
      if (creating && !/^[A-Za-z0-9_-]{2,20}$/.test(b.code || '')) fail(400, 'Mã chi nhánh 2-20 ký tự chữ/số');
      if (creating && !String(b.name || '').trim()) fail(400, 'Thiếu tên chi nhánh');
      if (b.tax_code && !/^\d{10}(-?\d{3})?$/.test(String(b.tax_code))) fail(400, 'Mã số thuế phải gồm 10 hoặc 13 chữ số');
      if (b.license_no !== undefined && b.license_no !== null && String(b.license_no).length > 60) fail(400, 'Số giấy phép quá dài');
    };
    // Chi nhánh theo khu vực: chủ thấy và sửa mọi chi nhánh; quản trị khu vực chỉ chi nhánh thuộc khu vực mình quản trị; người xem khác thấy chi nhánh trong phạm vi 'reports'.
    const regionName = () => Object.fromEntries(db.all('SELECT id, code, name FROM regions').map(x => [x.id, x]));
    r.get('/api/adm/branches', MGR, (q) => {
      const rg = regionName(), ok = new Set([...q.scope.regions('reports'), ...q.scope.adminRegions()]);
      return db.all(`SELECT b.*, COALESCE(b.region_id, 1) AS region_id, (SELECT COUNT(*) FROM users u WHERE u.branch_id = b.id AND u.active = 1) AS users FROM branches b ORDER BY id`)
        .filter(b => q.user.isOwner || ok.has(b.region_id))
        .map(b => ({ ...b, missing_license: !b.license_no, region_code: rg[b.region_id]?.code ?? null, region_name: rg[b.region_id]?.name ?? null, can_edit: q.scope.canAdminRegion(b.region_id) }));
    });
    const regionForBranch = (q, rid) => {
      const reg = db.get('SELECT id FROM regions WHERE id = ? AND active = 1', Number(rid));
      if (!reg) fail(400, 'Khu vực không tồn tại hoặc đã ngừng', { field: 'region_id' });
      if (!q.scope.canAdminRegion(reg.id)) fail(403, 'Khu vực này không thuộc quyền quản trị của bạn', { field: 'region_id' });
      return reg.id;
    };
    r.post('/api/adm/branches', ['admin'], (q) => {
      const b = q.body; validBranch(b, true);
      const rid = regionForBranch(q, b.region_id ?? q.scope.home());
      const { id } = db.run('INSERT INTO branches(code, name, address, phone, license_no, tax_code, region_id) VALUES (?,?,?,?,?,?,?)',
        b.code, b.name, b.address ?? null, b.phone ?? null, b.license_no ?? null, b.tax_code ?? null, rid);
      q.audit('create', 'branch', id, { code: b.code, region_id: rid }); return { id };
    });
    r.put('/api/adm/branches/:id', ['admin'], (q) => {
      const id = Number(q.params.id), b = q.body, old = db.get('SELECT * FROM branches WHERE id = ?', id);
      if (!old) fail(404, 'Không thấy chi nhánh');
      if (!q.scope.canAdminBranch(id)) fail(403, 'Chi nhánh này không thuộc khu vực bạn quản trị');
      validBranch(b, false);
      if (b.active !== undefined && !b.active && db.get('SELECT 1 FROM users WHERE branch_id = ? AND active = 1', id)) fail(409, 'Chi nhánh còn người dùng đang hoạt động');
      const before = {}, after = {};
      if (b.region_id !== undefined && Number(b.region_id) !== (old.region_id ?? 1)) {
        if (!q.user.isOwner) fail(403, 'Chỉ chủ phòng khám chuyển chi nhánh sang khu vực khác', { field: 'region_id' });
        const rid = regionForBranch(q, b.region_id);
        before.region_id = old.region_id ?? 1; after.region_id = rid; db.run('UPDATE branches SET region_id = ? WHERE id = ?', rid, id);
      }
      for (const k of ['name', 'address', 'phone', 'license_no', 'tax_code']) if (b[k] !== undefined) { before[k] = old[k]; after[k] = b[k]; db.run(`UPDATE branches SET ${k} = ? WHERE id = ?`, b[k], id); }
      if (b.active !== undefined) { before.active = old.active; after.active = b.active ? 1 : 0; db.run('UPDATE branches SET active = ? WHERE id = ?', after.active, id); }
      q.audit('update', 'branch', id, { before, after }); return { ok: true };
    });
    // ================= Nhật ký theo khu vực =================
    // Chủ thấy mọi thao tác. Quản trị khu vực và quản lý chỉ thấy thao tác của người có chi nhánh chính thuộc khu vực họ quản trị hoặc làm việc, và của chính mình.
    // (Route /api/audit của lõi chưa lọc theo khu vực: giao diện dùng route này.)
    r.get('/api/adm/audit', MGR, (q) => {
      const { user, entity, entity_id, action, from, to } = q.query;
      const regionOf = Object.fromEntries(db.all('SELECT id, region_id FROM branches').map(b => [b.id, b.region_id ?? 1]));
      const see = new Set([...q.scope.adminRegions(), ...q.scope.own()]);
      const fr = q.query.region_id ? Number(q.query.region_id) : null;
      const users = db.all('SELECT id, branch_id FROM users').filter(u => u.id === q.user.id || (q.user.isOwner || see.has(regionOf[u.branch_id || 1] ?? 1)) && (fr == null || (regionOf[u.branch_id || 1] ?? 1) === fr));
      if (!users.length) return [];
      const regionByUser = Object.fromEntries(users.map(u => [u.id, regionOf[u.branch_id || 1] ?? 1]));
      const owner = q.user.isOwner && fr == null;
      const rows = db.all(`SELECT * FROM audit_log WHERE (? IS NULL OR username = ?) AND (? IS NULL OR entity = ?) AND (? IS NULL OR entity_id = ?) AND (? IS NULL OR action = ?)
        AND at >= COALESCE(?, '0000') AND at < COALESCE(?, '9999')
        ${owner ? '' : `AND user_id IN (${users.map(() => '?').join(',')})`} ORDER BY id DESC LIMIT 500`,
        user ?? null, user ?? null, entity ?? null, entity ?? null, entity_id ?? null, entity_id ?? null, action ?? null, action ?? null, from ?? null, to ?? null, ...(owner ? [] : users.map(u => u.id)));
      q.audit('read', 'audit_log', null, { region_id: fr, rows: rows.length });
      return rows.map(x => ({ ...x, region_id: regionByUser[x.user_id] ?? (x.user_id ? (regionOf[db.get('SELECT branch_id FROM users WHERE id = ?', x.user_id)?.branch_id || 1] ?? 1) : null) }));
    });

    // ================= Cấu hình =================
    r.get('/api/adm/config', ['admin', 'manager'], () => {
      const rows = Object.fromEntries(db.all('SELECT key, value FROM adm_config').map(x => [x.key, x.value]));
      return { keys: CONFIG_KEYS, values: rows, fields: CONFIG_SCHEMA.describe(CONFIG_KEYS) };
    });
    r.put('/api/adm/config', ['owner'], (q) => {
      // Kiểm TẤT CẢ trước, rồi mới ghi (một ô sai thì không ghi ô nào). Ô không đổi so với giá trị đang lưu thì không kiểm lại (giữ giá trị cũ).
      const stored = Object.fromEntries(db.all('SELECT key, value FROM adm_config').map(x => [x.key, x.value]));
      const next = {};
      for (const [k, v] of Object.entries(q.body)) {
        if (!CONFIG_KEYS[k]) fail(400, `Khóa cấu hình không hợp lệ: ${k}`, { field: k });
        const raw = v == null ? '' : v;
        if (String(raw) === (stored[k] ?? '')) { next[k] = stored[k] ?? ''; continue; }
        try { next[k] = CONFIG_SCHEMA.validate(k, raw, CONFIG_KEYS[k]); } catch (e) { if (e.isConfigError) fail(400, e.message, { field: k }); throw e; }
      }
      const cc = CONFIG_SCHEMA.crossCheck((k) => (k in next ? next[k] : stored[k] ?? ''));
      if (cc && cc.field in next) fail(400, cc.message, { field: cc.field });
      const before = {}, after = {};
      for (const [k, s] of Object.entries(next)) {
        before[k] = stored[k] ?? null; after[k] = s;
        db.run(`INSERT INTO adm_config(key, value, updated_by, updated_at) VALUES (?,?,?,CURRENT_TIMESTAMP)
          ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_by = excluded.updated_by, updated_at = CURRENT_TIMESTAMP`, k, s, q.user.id);
      }
      q.audit('update', 'config', null, { before, after }); return { ok: true };
    });

    // ================= Tên email gửi khách của phòng khám =================
    // Mọi phòng khám gửi từ cùng địa chỉ EMAIL_FROM của hệ thống; tên người gửi là tên phòng khám (hoặc tên riêng ở đây).
    // Lưu ở nền tảng (bảng tenants) nên đổi tên phòng khám là thư sau dùng tên mới, không cần sửa ở từng phòng khám.
    const emailSenderSvc = () => {
      const e = ctx.platform?.services?.email;
      if (!e?.sender || !e?.setSender) fail(503, 'Chưa có cổng email. Liên hệ quản trị hệ thống.');
      const code = ctx.tenant?.code;
      if (!code) fail(409, 'Chỉ dùng được ở chế độ nhiều phòng khám.');
      return { e, code };
    };
    r.get('/api/adm/email-sender', MGR, () => {
      const { e, code } = emailSenderSvc();
      return e.sender(code);
    });
    r.put('/api/adm/email-sender', ['owner', 'admin'], (q) => {
      const { e, code } = emailSenderSvc();
      const b = q.body || {};
      const out = e.setSender(code, { from_name: b.from_name, reply_to: b.reply_to });
      if (Object.keys(out.changed).length) {
        const detail = { from_name: out.view.custom_name };
        if (out.changed.email_reply_to !== undefined) detail.reply_to = out.view.reply_to;
        q.audit('update', 'email_sender', code, detail);
      }
      return out.view;
    });

    // ================= Bảo vệ dữ liệu cá nhân =================
    const patientBrief = (id) => db.get('SELECT id, code, full_name FROM patients WHERE id = ?', id);
    const cancelMarketing = (patientId) => {
      let n = 0;
      if (tableExists(db, 'crm_outbox')) n = db.run("UPDATE crm_outbox SET status = 'cancelled', error = 'rút đồng ý' WHERE patient_id = ? AND category = 'marketing' AND status = 'queued'", patientId).changes;
      return n;
    };
    r.post('/api/adm/privacy/requests', ['admin', 'manager', 'receptionist'], (q) => {
      const b = q.body;
      if (!DSR_TYPES[b.type]) fail(400, 'Loại yêu cầu không hợp lệ');
      if (!patientBrief(Number(b.patient_id))) fail(404, 'Không thấy bệnh nhân');
      if (b.type === 'rectify') {
        const ch = b.changes || {};
        const bad = Object.keys(ch).filter(k => !RECTIFY_FIELDS.includes(k));
        if (!Object.keys(ch).length || bad.length) fail(400, bad.length ? `Không được sửa trường: ${bad.join(', ')} (thông tin chuyên môn chỉ điều chỉnh bằng bản bổ sung của bác sĩ)` : 'Thiếu nội dung cần chỉnh sửa');
      }
      const received = new Date().toISOString();
      const { id } = db.run('INSERT INTO adm_dsr_requests(code, patient_id, type, detail, changes, received_at, due_at, assignee_id, created_by) VALUES (?,?,?,?,?,?,?,?,?)',
        'TMP' + crypto.randomUUID(), b.patient_id, b.type, b.detail ?? null, b.changes ? JSON.stringify(b.changes) : null,
        received, addHours(received, dsrHours(q)), b.assignee_id ?? q.user.id, q.user.id);
      db.run('UPDATE adm_dsr_requests SET code = ? WHERE id = ?', 'YC' + String(id).padStart(6, '0'), id);
      q.audit('create', 'dsr_request', id, { type: b.type, patient_id: b.patient_id });
      return { id, due_at: addHours(received, dsrHours(q)) };
    });
    r.get('/api/adm/privacy/requests', ['admin', 'manager', 'receptionist'], (q) => {
      const now = new Date().toISOString();
      return db.all(`SELECT d.*, p.full_name AS patient_name, p.code AS patient_code FROM adm_dsr_requests d JOIN patients p ON p.id = d.patient_id
        WHERE (? IS NULL OR d.status = ?) ORDER BY d.id DESC LIMIT 500`, q.query.status ?? null, q.query.status ?? null)
        .map(d => ({ ...d, overdue: ['new'].includes(d.status) && d.due_at < now }));
    });
    r.post('/api/adm/privacy/requests/:id/verify-identity', ['admin', 'manager', 'receptionist'], (q) => {
      const d = db.get('SELECT * FROM adm_dsr_requests WHERE id = ?', Number(q.params.id));
      if (!d) fail(404, 'Không thấy yêu cầu');
      if (d.status !== 'new') fail(409, 'Yêu cầu đã được xử lý');
      const method = String(q.body.method || '').trim();
      if (!method) fail(400, 'Cần nêu cách xác minh danh tính (ví dụ: xuất trình CCCD trực tiếp, OTP số điện thoại đã đăng ký)');
      db.run('UPDATE adm_dsr_requests SET identity_verified_by = ?, identity_verified_at = ?, identity_method = ?, identity_note = ? WHERE id = ?',
        q.user.id, new Date().toISOString(), method.slice(0, 200), q.body.note ? String(q.body.note).slice(0, 300) : null, d.id);
      q.audit('verify_identity', 'dsr_request', d.id, { method: method.slice(0, 200) });
      return { ok: true };
    });
    r.post('/api/adm/privacy/requests/:id/process', MGR, (q) => {
      const d = db.get('SELECT * FROM adm_dsr_requests WHERE id = ?', Number(q.params.id));
      if (!d) fail(404, 'Không thấy yêu cầu');
      if (d.status !== 'new') fail(409, 'Yêu cầu đã được xử lý');
      if (d.created_by === q.user.id) fail(403, 'Người xử lý yêu cầu phải khác người tạo yêu cầu (tách nhiệm vụ)');
      if (!d.identity_verified_at && q.body.action !== 'reject') fail(409, 'Cần xác minh danh tính chủ thể dữ liệu trước khi xử lý (POST .../verify-identity)');
      const { action = 'execute', note } = q.body;
      const close = (status, result, legal) => {
        db.run("UPDATE adm_dsr_requests SET status = ?, result = ?, legal_basis = ?, closed_at = ?, assignee_id = COALESCE(assignee_id, ?) WHERE id = ?",
          status, result, legal ?? null, new Date().toISOString(), q.user.id, d.id);
        q.audit('process', 'dsr_request', d.id, { type: d.type, status, patient_id: d.patient_id });
        return { ok: true, status, result, legal_basis: legal ?? null };
      };
      if (action === 'reject') {
        if (!String(note || '').trim()) fail(400, 'Từ chối phải nêu lý do/căn cứ');
        return close('rejected', String(note), q.body.legal_basis);
      }
      const p = db.get('SELECT * FROM patients WHERE id = ?', d.patient_id);
      return db.tx(() => {
        switch (d.type) {
          case 'view': case 'export':
            q.audit('read', 'patient', p.id, { dsr: d.code });
            return close('done', d.type === 'view' ? 'Đã cung cấp thông tin cho chủ thể dữ liệu' : `Bản sao JSON tải tại /api/adm/privacy/requests/${d.id}/export`);
          case 'rectify': {
            const ch = JSON.parse(d.changes || '{}'), before = {}, after = {};
            for (const k of Object.keys(ch)) {
              if (!RECTIFY_FIELDS.includes(k)) continue;
              before[k] = p[k]; after[k] = ch[k];
              db.run(`UPDATE patients SET ${k} = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`, ch[k], p.id);
            }
            q.audit('update', 'patient', p.id, { dsr: d.code, before, after });
            return close('done', `Đã chỉnh sửa: ${Object.keys(after).join(', ')}`);
          }
          case 'withdraw_consent': {
            db.run('UPDATE patients SET marketing_consent = 0, updated_at = CURRENT_TIMESTAMP WHERE id = ?', p.id);
            const n = cancelMarketing(p.id);
            if (tableExists(db, 'crm_optout')) db.run("INSERT INTO crm_optout(patient_id, channel, source, note) VALUES (?, 'all', 'dsr', ?)", p.id, d.code);
            q.audit('withdraw_consent', 'patient', p.id, { dsr: d.code, cancelled_messages: n });
            return close('done', `Đã rút đồng ý tiếp thị, hủy ${n} tin chờ gửi. Dữ liệu phục vụ khám chữa bệnh vẫn xử lý theo căn cứ pháp luật.`);
          }
          case 'delete': {
            const last = db.get('SELECT MAX(registered_at) AS t, COUNT(*) AS n FROM visits WHERE patient_id = ?', p.id);
            const years = retentionYears(q);
            // registered_at là giờ UTC 'YYYY-MM-DD HH:MM:SS': đổi sang ngày giờ Việt Nam (core/time.js) rồi cộng số năm lưu
            const holdUntil = last.n ? (() => { const d = new Date(vnDay(last.t) + 'T00:00:00Z'); d.setUTCFullYear(d.getUTCFullYear() + years); return d.toISOString().slice(0, 10); })() : null;
            db.run('UPDATE patients SET marketing_consent = 0 WHERE id = ?', p.id);
            const n = cancelMarketing(p.id);
            if (last.n && holdUntil > localDate()) {   // còn trong thời hạn lưu bệnh án: không xóa/ẩn danh phần hồ sơ y tế
              const basis = `Luật Khám bệnh, chữa bệnh 2023 và Thông tư 46/2018/TT-BYT: hồ sơ bệnh án lưu tối thiểu ${years} năm; Nghị định 13/2023/NĐ-CP cho phép giữ dữ liệu khi luật yêu cầu lưu trữ. (Số năm lấy từ legal-params, cần pháp chế xác nhận.)`;
              q.audit('delete_refused_retention', 'patient', p.id, { dsr: d.code, hold_until: holdUntil });
              return close('partial', `Đã dừng xử lý tiếp thị và hủy ${n} tin chờ gửi. Hồ sơ bệnh án được giữ đến ${holdUntil}; từ chối xóa phần này.`, basis);
            }
            // Hết hạn lưu: đánh dấu xóa và ẩn danh dữ liệu cá nhân (giữ dòng để không gãy khóa ngoại, không xóa vật lý).
            db.run(`UPDATE patients SET deleted_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP, full_name = '[Đã xóa theo yêu cầu]', dob = NULL, phone = NULL, email = NULL,
              address = NULL, ethnicity = NULL, occupation = NULL, national_id_enc = NULL, national_id_hash = NULL, insurance_no = NULL, insurance_from = NULL,
              insurance_to = NULL, insurance_place = NULL, guardian_name = NULL, guardian_phone = NULL, guardian_relation = NULL, allergy = NULL, medical_history = NULL,
              marketing_consent = 0 WHERE id = ?`, p.id);
            if (tableExists(db, 'crm_outbox')) db.run('UPDATE crm_outbox SET to_addr = NULL WHERE patient_id = ?', p.id);
            q.audit('delete', 'patient', p.id, { dsr: d.code, soft: true, anonymized: true });
            return close('done', 'Hết thời hạn lưu trữ hoặc không có hồ sơ bệnh án: đã đánh dấu xóa (deleted_at) và ẩn danh dữ liệu cá nhân; không xóa vật lý dòng dữ liệu.');
          }
        }
        fail(400, 'Loại yêu cầu không hỗ trợ');
      });
    });
    r.get('/api/adm/privacy/requests/:id/export', MGR, (q) => {
      const d = db.get('SELECT * FROM adm_dsr_requests WHERE id = ?', Number(q.params.id));
      if (!d) fail(404, 'Không thấy yêu cầu');
      if (!['export', 'view'].includes(d.type) || d.status === 'rejected') fail(409, 'Yêu cầu này không dùng để xuất dữ liệu');
      if (!d.identity_verified_at) fail(409, 'Cần xác minh danh tính chủ thể dữ liệu trước khi xuất');
      const p = db.get('SELECT * FROM patients WHERE id = ?', d.patient_id);
      const { national_id_enc, national_id_hash, ...profile } = p;
      // CCCD đầy đủ chỉ xuất khi có lý do (ghi nhật ký); mặc định che.
      const reason = String(q.query.reason || '').trim(), minReason = Number(legalOf(q).data_protection?.export_reason_min_length) || DEFAULT_EXPORT_REASON_MIN;
      if (q.query.reason !== undefined && reason.length < minReason) fail(400, `Lý do xuất CCCD đầy đủ tối thiểu ${minReason} ký tự`);
      const nid = national_id_enc ? ctx.crypto.decrypt(national_id_enc) : null;
      const out = {
        exported_at: new Date().toISOString(), request: d.code, format_version: 2,
        patient: { ...profile, national_id: nid && reason ? nid : ctx.crypto.mask(nid, 4), national_id_masked: !(nid && reason) },
        visits: db.all('SELECT * FROM visits WHERE patient_id = ? ORDER BY id', p.id),
        prescriptions: db.all('SELECT * FROM prescriptions WHERE patient_id = ? ORDER BY id', p.id).map(rx => ({
          ...rx, items: db.all(`SELECT i.*, dr.name AS drug_name FROM prescription_items i JOIN drugs dr ON dr.id = i.drug_id WHERE i.prescription_id = ?`, rx.id) })),
        services: db.all(`SELECT vs.*, s.name AS service_name FROM visit_services vs JOIN visits v ON v.id = vs.visit_id JOIN services s ON s.id = vs.service_id WHERE v.patient_id = ?`, p.id),
        crm: {},
      };
      for (const t of ['crm_members', 'crm_points_ledger', 'crm_outbox', 'crm_feedback', 'crm_optout']) {
        if (tableExists(db, t)) out.crm[t] = db.all(`SELECT * FROM ${t} WHERE patient_id = ?`, p.id);
      }
      out.other = {};
      for (const t of EXTRA_EXPORT_TABLES) {   // tên bảng lấy từ danh sách cố định; bảng chỉ tồn tại khi module tương ứng đã nạp
        if (!tableExists(db, t)) continue;
        const cols = db.all(`PRAGMA table_info(${t})`).map(c => c.name);
        if (cols.includes('patient_id')) out.other[t] = db.all(`SELECT * FROM ${t} WHERE patient_id = ?`, p.id);
        else if (cols.includes('visit_id')) out.other[t] = db.all(`SELECT * FROM ${t} WHERE visit_id IN (SELECT id FROM visits WHERE patient_id = ?)`, p.id);
        else if (cols.includes('receipt_id') && tableExists(db, 'fin_receipts')) out.other[t] = db.all(`SELECT * FROM ${t} WHERE receipt_id IN (SELECT id FROM fin_receipts WHERE patient_id = ?)`, p.id);
        else if (cols.includes('invoice_id') && tableExists(db, 'fin_invoices')) out.other[t] = db.all(`SELECT * FROM ${t} WHERE invoice_id IN (SELECT id FROM fin_invoices WHERE patient_id = ?)`, p.id);
      }
      // Admin được xuất vì đây là quy trình yêu cầu chủ thể dữ liệu (NĐ 13/2023/NĐ-CP, Luật BVDLCN), không phải quyền xem bệnh án: luôn gắn mã yêu cầu, vai trò người xuất và lý do.
      q.audit('export', 'patient', p.id, { dsr: d.code, basis: 'yeu_cau_chu_the_du_lieu', actor_roles: q.user.roles, national_id_unmasked: !!(nid && reason), reason: reason || null });
      return q.file(JSON.stringify(out, null, 2), 'application/json; charset=utf-8', `du-lieu-benh-nhan-${p.id}.json`);
    });

    // Sổ sự cố vi phạm dữ liệu
    r.get('/api/adm/privacy/breaches', MGR, (q) => {
      const now = new Date().toISOString();
      return db.all('SELECT * FROM adm_breaches ORDER BY id DESC LIMIT 200').map(x => ({ ...x, overdue: !x.notified_authority_at && x.notify_due_at < now }));
    });
    r.post('/api/adm/privacy/breaches', MGR, (q) => {
      const b = q.body;
      if (!String(b.description || '').trim()) fail(400, 'Thiếu mô tả sự cố');
      const detected = b.detected_at ? new Date(b.detected_at) : new Date();
      if (isNaN(detected)) fail(400, 'Thời điểm phát hiện không hợp lệ');
      const hours = Number(legalOf(q).data_protection?.breach_notify_hours) || DEFAULT_BREACH_HOURS;
      const det = detected.toISOString();
      const { id } = db.run('INSERT INTO adm_breaches(code, detected_at, notify_due_at, description, affected_count, data_types, severity, measures, created_by) VALUES (?,?,?,?,?,?,?,?,?)',
        'TMP' + crypto.randomUUID(), det, addHours(det, hours), b.description, Number(b.affected_count) || 0, b.data_types ?? null,
        ['low', 'medium', 'high'].includes(b.severity) ? b.severity : 'medium', b.measures ?? null, q.user.id);
      db.run('UPDATE adm_breaches SET code = ? WHERE id = ?', 'SC' + String(id).padStart(5, '0'), id);
      q.audit('create', 'breach', id, { severity: b.severity }); return { id, notify_due_at: addHours(det, hours), hours };
    });
    r.put('/api/adm/privacy/breaches/:id', MGR, (q) => {
      const id = Number(q.params.id), b = q.body, old = db.get('SELECT * FROM adm_breaches WHERE id = ?', id);
      if (!old) fail(404, 'Không thấy sự cố');
      for (const k of ['notified_authority_at', 'notified_subjects_at']) {
        if (b[k]) { const t = new Date(b[k]); if (isNaN(t)) fail(400, 'Thời điểm không hợp lệ'); if (t < new Date(old.detected_at)) fail(400, 'Thời điểm thông báo không thể trước thời điểm phát hiện'); }
      }
      for (const k of ['notified_authority_at', 'notified_subjects_at', 'measures', 'affected_count', 'data_types']) {
        if (b[k] !== undefined) db.run(`UPDATE adm_breaches SET ${k} = ? WHERE id = ?`, k.endsWith('_at') && b[k] ? new Date(b[k]).toISOString() : b[k], id);
      }
      if (b.status && ['open', 'notified', 'closed'].includes(b.status)) {
        const cur = db.get('SELECT notified_authority_at FROM adm_breaches WHERE id = ?', id);
        if (b.status !== 'open' && !cur.notified_authority_at) fail(400, 'Cần ghi nhận thời điểm thông báo cơ quan có thẩm quyền trước khi đóng/chuyển trạng thái');
        db.run('UPDATE adm_breaches SET status = ? WHERE id = ?', b.status, id);
      }
      q.audit('update', 'breach', id, b); return { ok: true };
    });

    // Hồ sơ quá thời hạn lưu trữ: chỉ báo, không tự xóa.
    r.get('/api/adm/privacy/retention', MGR, (q) => {
      const years = retentionYears(q), nYears = retentionYears(q, 'narcotic_psychotropic_rx', DEFAULT_NARCOTIC_YEARS);
      const cutoff = yearsAgo(years).slice(0, 10), nCut = yearsAgo(nYears).slice(0, 10);
      q.audit('read', 'retention_report', null);
      return {
        note: 'Chỉ báo cáo. Hệ thống không tự xóa; việc hủy hồ sơ cần quyết định của người có thẩm quyền và lập biên bản.',
        outpatient_years: years, cutoff,
        medical_records: db.all(`SELECT p.id, p.code, p.full_name, MAX(v.registered_at) AS last_visit FROM patients p JOIN visits v ON v.patient_id = p.id
          WHERE p.deleted_at IS NULL GROUP BY p.id HAVING substr(MAX(v.registered_at),1,10) < ? ORDER BY last_visit LIMIT 500`, cutoff),
        narcotic_years: nYears, narcotic_cutoff: nCut,
        narcotic_prescriptions: db.all(`SELECT id, code, patient_id, rx_type, issued_at FROM prescriptions
          WHERE rx_type IN ('narcotic','psychotropic') AND substr(issued_at,1,10) < ? ORDER BY issued_at LIMIT 500`, nCut),
      };
    });

    // ================= Báo cáo vi phạm, DPIA, người phụ trách, chuyển dữ liệu ra nước ngoài (T-10) =================
    const clinicConf = () => Object.fromEntries(db.all('SELECT key, value FROM adm_config').map(x => [x.key, x.value]));
    const dpoNow = () => db.get('SELECT * FROM adm_dpo ORDER BY id DESC LIMIT 1') || null;
    // Mẫu báo cáo vi phạm dữ liệu cá nhân (72 giờ). Chỉ chuẩn bị mẫu để người phụ trách rà soát và nộp; không gửi tự động.
    r.get('/api/adm/privacy/breaches/:id/report', MGR, (q) => {
      const b = db.get('SELECT * FROM adm_breaches WHERE id = ?', Number(q.params.id)) || fail(404, 'Không thấy sự cố');
      const c = clinicConf(), dpo = dpoNow(), v = (x) => (x === null || x === undefined || x === '' ? '(chưa ghi nhận)' : String(x));
      const lines = [
        'BÁO CÁO VI PHẠM QUY ĐỊNH VỀ BẢO VỆ DỮ LIỆU CÁ NHÂN (MẪU CHUẨN BỊ)',
        'Lưu ý: đây là bản chuẩn bị từ phần mềm; cần đối chiếu mẫu chính thức của cơ quan chuyên trách và được người có thẩm quyền rà soát trước khi nộp.',
        '',
        `Mã sự cố: ${b.code}`,
        '1. Bên kiểm soát/xử lý dữ liệu',
        `   Tên: ${v(c.clinic_name)}`, `   Địa chỉ: ${v(c.clinic_address)}`, `   Điện thoại: ${v(c.clinic_phone)}   Email: ${v(c.clinic_email)}`,
        `   Người phụ trách bảo vệ dữ liệu: ${dpo ? `${dpo.full_name}${dpo.title ? ' - ' + dpo.title : ''}; ĐT ${v(dpo.phone)}; email ${v(dpo.email)}` : '(CHƯA CHỈ ĐỊNH)'}`,
        '2. Thời điểm',
        `   Phát hiện: ${b.detected_at}`, `   Hạn thông báo cơ quan chuyên trách: ${b.notify_due_at}`,
        `   Đã thông báo cơ quan: ${v(b.notified_authority_at)}   Đã thông báo chủ thể: ${v(b.notified_subjects_at)}`,
        '3. Mô tả vi phạm', `   ${b.description}`,
        '4. Loại dữ liệu bị ảnh hưởng', `   ${v(b.data_types)}`,
        '5. Số lượng chủ thể bị ảnh hưởng (ước tính)', `   ${b.affected_count}`,
        `6. Mức độ nghiêm trọng: ${b.severity}`,
        '7. Hậu quả, thiệt hại có thể xảy ra', '   (cần người phụ trách đánh giá và điền)',
        '8. Biện pháp đã/sẽ áp dụng', `   ${v(b.measures)}`,
        '', 'Người lập báo cáo: ______________________   Ngày: ____/____/______', 'Người đại diện theo pháp luật: ______________________',
      ];
      q.audit('export', 'breach_report', b.id, { code: b.code });
      return q.file(lines.join('\r\n'), 'text/plain; charset=utf-8', `bao-cao-su-co-${b.code}.txt`);
    });

    r.get('/api/adm/privacy/dpo', MGR, () => ({ current: dpoNow(), history: db.all('SELECT * FROM adm_dpo ORDER BY id DESC LIMIT 20') }));
    r.put('/api/adm/privacy/dpo', ['admin'], (q) => {
      const b = q.body;
      if (!String(b.full_name || '').trim()) fail(400, 'Thiếu họ tên người phụ trách');
      if (!String(b.email || '').trim() && !String(b.phone || '').trim()) fail(400, 'Cần ít nhất email hoặc điện thoại liên hệ');
      const before = dpoNow();
      const { id } = db.run('INSERT INTO adm_dpo(full_name, title, department, email, phone, appointed_at, created_by) VALUES (?,?,?,?,?,?,?)',
        String(b.full_name).trim(), b.title ?? null, b.department ?? null, b.email ?? null, b.phone ?? null, b.appointed_at ?? localDate(), q.user.id);
      q.audit('appoint', 'dpo', id, { before: before && { full_name: before.full_name }, after: { full_name: String(b.full_name).trim() } });
      return { id };
    });

    const reviewMonths = (q) => Number(legalOf(q).data_protection?.dpia_review_months) || DEFAULT_DPIA_REVIEW_MONTHS;
    const addMonths = (iso, m) => { const d = new Date(iso); d.setMonth(d.getMonth() + m); return d.toISOString(); };
    const dpiaView = (x) => ({ ...x, review_overdue: x.status === 'completed' && !!x.next_review_at && x.next_review_at < new Date().toISOString() });
    r.get('/api/adm/privacy/dpia', MGR, () => db.all('SELECT * FROM adm_dpia ORDER BY id DESC LIMIT 200').map(dpiaView));
    r.post('/api/adm/privacy/dpia', MGR, (q) => {
      const b = q.body;
      if (!String(b.title || '').trim()) fail(400, 'Thiếu tiêu đề hồ sơ đánh giá tác động');
      const { id } = db.run('INSERT INTO adm_dpia(code, title, scope, purpose, data_categories, risks, measures, created_by) VALUES (?,?,?,?,?,?,?,?)',
        'TMP' + crypto.randomUUID(), String(b.title).trim(), b.scope ?? null, b.purpose ?? null, b.data_categories ?? null, b.risks ?? null, b.measures ?? null, q.user.id);
      db.run('UPDATE adm_dpia SET code = ? WHERE id = ?', 'DPIA' + String(id).padStart(4, '0'), id);
      q.audit('create', 'dpia', id, { title: b.title }); return { id };
    });
    r.put('/api/adm/privacy/dpia/:id', MGR, (q) => {
      const id = Number(q.params.id), b = q.body, old = db.get('SELECT * FROM adm_dpia WHERE id = ?', id) || fail(404, 'Không thấy hồ sơ');
      if (old.status === 'archived') fail(409, 'Hồ sơ đã lưu trữ');
      for (const k of ['title', 'scope', 'purpose', 'data_categories', 'risks', 'measures']) if (b[k] !== undefined) db.run(`UPDATE adm_dpia SET ${k} = ? WHERE id = ?`, b[k], id);
      if (b.status) {
        if (!['draft', 'completed', 'archived'].includes(b.status)) fail(400, 'Trạng thái không hợp lệ');
        const cur = db.get('SELECT * FROM adm_dpia WHERE id = ?', id);
        if (b.status === 'completed') {
          if (!String(cur.risks || '').trim() || !String(cur.measures || '').trim()) fail(400, 'Hồ sơ cần mô tả rủi ro và biện pháp trước khi hoàn tất');
          if (!dpoNow()) fail(409, 'Cần chỉ định người phụ trách bảo vệ dữ liệu trước khi hoàn tất đánh giá');
          const at = new Date().toISOString();
          db.run('UPDATE adm_dpia SET status = ?, assessed_by = ?, assessed_at = ?, next_review_at = ? WHERE id = ?', 'completed', q.user.id, at, addMonths(at, reviewMonths(q)), id);
        } else db.run('UPDATE adm_dpia SET status = ? WHERE id = ?', b.status, id);
      }
      q.audit('update', 'dpia', id, { fields: Object.keys(b) }); return { ok: true };
    });

    const transferView = (x) => {
      const warnings = [];
      if (x.abroad) warnings.push('Lưu trữ/chuyển dữ liệu ra nước ngoài: cần đánh giá tác động và thực hiện thủ tục theo Luật BVDLCN trước khi chuyển (cần pháp chế xác nhận).');
      if (!x.encrypted_at_rest || !x.encrypted_in_transit) warnings.push('Dữ liệu phải được mã hóa khi lưu và khi truyền.');
      if (!x.dpia_id || db.get('SELECT status FROM adm_dpia WHERE id = ?', x.dpia_id)?.status !== 'completed') warnings.push('Chưa có hồ sơ đánh giá tác động đã hoàn tất.');
      return { ...x, warnings };
    };
    const isVN = (c) => ['vn', 'vnm', 'viet nam', 'việt nam', 'vietnam'].includes(String(c).trim().toLowerCase());
    r.get('/api/adm/privacy/transfers', MGR, () => db.all('SELECT * FROM adm_data_transfers ORDER BY id DESC LIMIT 200').map(transferView));
    r.post('/api/adm/privacy/transfers', MGR, (q) => {
      const b = q.body;
      if (!String(b.destination || '').trim()) fail(400, 'Thiếu nơi lưu trữ/đích chuyển');
      if (!String(b.country || '').trim()) fail(400, 'Thiếu quốc gia đặt máy chủ');
      if (!['cloud', 'transfer', 'backup'].includes(b.storage_type)) fail(400, 'Loại phải là cloud, transfer hoặc backup');
      if (b.dpia_id != null && !db.get('SELECT 1 FROM adm_dpia WHERE id = ?', Number(b.dpia_id))) fail(404, 'Không thấy hồ sơ đánh giá tác động');
      const { id } = db.run(`INSERT INTO adm_data_transfers(destination, provider, country, storage_type, data_categories, purpose, encrypted_at_rest, encrypted_in_transit, dpia_id, abroad, created_by)
        VALUES (?,?,?,?,?,?,?,?,?,?,?)`, String(b.destination).trim(), b.provider ?? null, String(b.country).trim(), b.storage_type, b.data_categories ?? null, b.purpose ?? null,
        b.encrypted_at_rest ? 1 : 0, b.encrypted_in_transit ? 1 : 0, b.dpia_id ?? null, isVN(b.country) ? 0 : 1, q.user.id);
      q.audit('create', 'data_transfer', id, { country: b.country, storage_type: b.storage_type });
      return transferView(db.get('SELECT * FROM adm_data_transfers WHERE id = ?', id));
    });
    r.post('/api/adm/privacy/transfers/:id/decision', ['admin'], (q) => {
      const id = Number(q.params.id), x = db.get('SELECT * FROM adm_data_transfers WHERE id = ?', id) || fail(404, 'Không thấy mục');
      if (x.status !== 'pending') fail(409, 'Đã có quyết định');
      if (!['approved', 'rejected'].includes(q.body.decision)) fail(400, 'decision phải là approved hoặc rejected');
      if (!String(q.body.note || '').trim()) fail(400, 'Cần ghi chú căn cứ quyết định');
      if (q.body.decision === 'approved') {
        if (!x.encrypted_at_rest || !x.encrypted_in_transit) fail(409, 'Chỉ duyệt khi dữ liệu mã hóa khi lưu và khi truyền');
        if (x.abroad && db.get('SELECT status FROM adm_dpia WHERE id = ?', x.dpia_id ?? 0)?.status !== 'completed') fail(409, 'Chuyển/lưu dữ liệu ra nước ngoài cần hồ sơ đánh giá tác động đã hoàn tất trước khi duyệt');
      }
      db.run('UPDATE adm_data_transfers SET status = ?, decided_by = ?, decided_at = ?, decision_note = ? WHERE id = ?', q.body.decision, q.user.id, new Date().toISOString(), String(q.body.note), id);
      q.audit('decide', 'data_transfer', id, { decision: q.body.decision }); return { ok: true };
    });
    // ================= Sao lưu =================
    const backupDir = () => {
      const f = db.all('PRAGMA database_list').find(x => x.name === 'main')?.file;
      if (!f) fail(400, 'CSDL tạm trong bộ nhớ, không sao lưu được');
      return path.join(path.dirname(f), 'backups');
    };
    // C-6 (admin): sao lưu luôn mã hóa AES-256-GCM bằng khóa riêng CLINIC_BACKUP_KEY (64 hex, khác khóa dữ liệu CLINIC_KEY, không nằm trong thư mục dữ liệu).
    // Thiếu khóa thì từ chối, không tạo bản sao thô. Khôi phục: node scripts/restore-backup.js.
    const backupKey = () => {
      const k = process.env.CLINIC_BACKUP_KEY || '';
      if (!/^[0-9a-fA-F]{64}$/.test(k)) fail(409, 'Chưa cấu hình khóa sao lưu: đặt biến môi trường CLINIC_BACKUP_KEY gồm 64 ký tự hex (khóa riêng, lưu tách khỏi máy chủ dữ liệu). Từ chối sao lưu để không tạo bản sao không mã hóa.');
      if (process.env.CLINIC_KEY && k.toLowerCase() === process.env.CLINIC_KEY.toLowerCase()) fail(409, 'CLINIC_BACKUP_KEY phải khác khóa dữ liệu CLINIC_KEY');
      return Buffer.from(k, 'hex');
    };
    const sha256File = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
    // B-2: thư mục sao lưu quyền 0700 (bỏ qua trên Windows) và dọn tệp tạm không mã hóa (*.plain.tmp) còn sót từ lần tiến trình bị dừng giữa chừng.
    // Chỉ xóa tệp cũ hơn 60 giây để không đụng một bản sao lưu đang chạy ở tiến trình khác.
    const prepBackupDir = (dir, create = true) => {
      if (!fs.existsSync(dir)) { if (!create) return; fs.mkdirSync(dir, { recursive: true, mode: 0o700 }); }
      if (process.platform !== 'win32') { try { fs.chmodSync(dir, 0o700); } catch { /* không đổi được quyền: systemd UMask/StateDirectoryMode vẫn che */ } }
      for (const n of fs.readdirSync(dir)) {
        if (!/^backup-[0-9-]+-[0-9a-f]{6}\.plain\.tmp$/.test(n)) continue;
        try { const f = path.join(dir, n); if (Date.now() - fs.statSync(f).mtimeMs > 60e3) fs.rmSync(f, { force: true }); } catch { /* thử lại lần sau */ }
      }
    };
    const createBackup = (q) => {
      const key = backupKey();
      const dir = backupDir();
      prepBackupDir(dir);
      const base = `backup-${stamp()}-${crypto.randomBytes(3).toString('hex')}`;   // tên do server sinh
      const filename = `${base}.enc`, full = path.join(dir, filename), tmp = path.join(dir, `${base}.plain.tmp`);
      let enc;
      try {
        db.run('VACUUM INTO ?', tmp);
        const plain = fs.readFileSync(tmp);
        const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', key, iv);
        c.setAAD(BACKUP_MAGIC);
        const ct = Buffer.concat([c.update(plain), c.final()]);
        enc = Buffer.concat([BACKUP_MAGIC, iv, c.getAuthTag(), ct]);
        fs.writeFileSync(full, enc, { mode: 0o600 });
      } finally {
        try { fs.rmSync(tmp, { force: true }); } catch { /* không xóa được thì báo ở dưới */ }
      }
      if (fs.existsSync(tmp)) { try { fs.rmSync(full, { force: true }); } catch { /* */ } fail(500, 'Không xóa được tệp tạm không mã hóa; đã hủy bản sao lưu'); }
      const sha = sha256File(enc), size = enc.length;
      db.run('INSERT INTO adm_backups(filename, size_bytes, created_by, sha256, encrypted) VALUES (?,?,?,?,1)', filename, size, q.user.id, sha);
      q.audit('backup', 'database', filename, { size, sha256: sha, encrypted: true });
      return { filename, size_bytes: size, sha256: sha, encrypted: true, algorithm: 'AES-256-GCM',
        note: 'Bản sao lưu được mã hóa AES-256-GCM bằng khóa riêng CLINIC_BACKUP_KEY. Lưu khóa tách riêng và chép bản sao ra ngoài site. Khôi phục: node scripts/restore-backup.js <tệp.enc> <đầu ra.db> --sha256 <mã băm>.' };
    };
    r.post('/api/adm/backups', ['owner'], (q) => {
      try { return createBackup(q); }
      catch (e) { X?.alert('backup_failed', `Sao lưu thất bại: ${String(e.message || e).slice(0, 200)}`, { dedupe: `bk:${new Date().toISOString().slice(0, 13)}` }); throw e; }   // cảnh báo email/Zalo (mock) cho quản trị
    });
    // Thử khôi phục trong bộ nhớ: kiểm SHA-256, giải mã, kiểm tiêu đề SQLite. Không ghi tệp nào.
    r.post('/api/adm/backups/:id/verify', ['owner'], (q) => {
      const row = db.get('SELECT * FROM adm_backups WHERE id = ?', Number(q.params.id)) || fail(404, 'Không thấy bản sao lưu');
      const key = backupKey();
      const file = path.join(backupDir(), row.filename);
      if (!fs.existsSync(file)) fail(404, 'Tệp sao lưu không còn trên đĩa');
      const buf = fs.readFileSync(file), sha = sha256File(buf);
      const out = { id: row.id, filename: row.filename, sha256_ok: !row.sha256 || sha === row.sha256, decrypt_ok: false, sqlite_ok: false };
      try {
        if (!buf.subarray(0, BACKUP_MAGIC.length).equals(BACKUP_MAGIC)) throw new Error('magic');
        const o = BACKUP_MAGIC.length, d = crypto.createDecipheriv('aes-256-gcm', key, buf.subarray(o, o + 12));
        d.setAAD(BACKUP_MAGIC); d.setAuthTag(buf.subarray(o + 12, o + 28));
        const plain = Buffer.concat([d.update(buf.subarray(o + 28)), d.final()]);
        out.decrypt_ok = true; out.sqlite_ok = plain.subarray(0, 15).toString('latin1') === 'SQLite format 3';
      } catch { /* decrypt_ok giữ false */ }
      out.ok = out.sha256_ok && out.decrypt_ok && out.sqlite_ok;
      if (out.ok) db.run('UPDATE adm_backups SET verified_at = ? WHERE id = ?', new Date().toISOString(), row.id);
      q.audit('verify_backup', 'database', row.filename, out); return out;
    });    r.get('/api/adm/backups', ['owner'], (q) => {
      const dir = backupDir();
      const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter(n => /^backup-[0-9-]+-[0-9a-f]{6}\.(enc|db)$/.test(n)) : [];
      q.audit('read', 'backups', null);
      return files.map(n => { const st = fs.statSync(path.join(dir, n)), m = db.get('SELECT id, sha256, verified_at FROM adm_backups WHERE filename = ?', n);
        return { id: m?.id ?? null, filename: n, size_bytes: st.size, modified_at: st.mtime.toISOString(), encrypted: n.endsWith('.enc'), sha256: m?.sha256 ?? null, verified_at: m?.verified_at ?? null }; })
        .sort((a, b) => b.filename.localeCompare(a.filename));
    });

    X = ext.routes(r, ctx, { MGR, CONFIG_KEYS, CONFIG_SCHEMA, backupDir, backupKey, BACKUP_MAGIC, sha256File, prepBackupDir });
    const H2 = { MGR, alert: X.alert };
    reports.routes(r, ctx, H2);
    integrations.routes(r, ctx, H2);
    ctx.liveIntegrations.routes(r, ctx, H2);
  },
};
