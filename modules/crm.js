// Module CRM: khách hàng/thẻ thành viên/điểm thưởng, chiến dịch nhắn tin (adapter mock), khảo sát và khiếu nại.
// Bảng riêng: crm_*. Xem docs/modules/crm.md.
const crypto = require('node:crypto');
const { patientIds, resolvePatient, appAudit } = require('./pa/common');
const ext = require('./crm/ext');
const referral = require('./crm/referral');
const wallet = require('./crm/wallet');

const STAFF = ['manager', 'receptionist', 'cashier'];
const CAMPAIGN_ROLES = ['manager', 'receptionist'];
// Hạng thành viên: ngưỡng điểm tích lũy 12 tháng và hệ số điểm là mặc định kinh doanh (không phải tham số pháp lý), quản lý có thể đổi sau.
const TIERS = [
  { key: 'standard', name: 'Thường', min: 0, mult: 1 },
  { key: 'silver', name: 'Bạc', min: 500, mult: 1.1 },
  { key: 'gold', name: 'Vàng', min: 2000, mult: 1.2 },
  { key: 'diamond', name: 'Kim cương', min: 5000, mult: 1.5 },
];
const VND_PER_POINT = 10000;
const CHANNELS = ['app', 'sms', 'zalo', 'email'];   // app = hộp thư trong app người bệnh (miễn cước)
const KINDS = ['recall', 'birthday', 'promo'];
const COMPLAINT_CATEGORIES = ['chuyên môn', 'thái độ', 'chi phí', 'chờ đợi', 'khác'];
const DEFAULT_WINDOW = { from: '07:00', to: '22:00' };   // khung giờ quảng cáo 7h-22h (NĐ 91/2020/NĐ-CP, docs/phap-ly.md); ưu tiên q.legal.messaging.marketing_window
const DEFAULT_MAX_PER_DAY = 3;                           // tối đa tin quảng cáo/ngày/khách; q.legal.messaging.max_per_day
const DEFAULT_AD_PREFIX = '[QC]';                        // nhãn quảng cáo bắt buộc; q.legal.messaging.ad_prefix
const DEFAULT_FORBIDDEN = ['khỏi 100%', 'khỏi hoàn toàn', 'cam kết khỏi', 'đảm bảo khỏi', 'chữa khỏi hẳn', 'không tái phát', 'tốt nhất', 'hiệu quả nhất', 'số 1', 'số một', 'rẻ nhất', 'duy nhất', 'hàng đầu'];   // q.legal.messaging.forbidden_terms
const DEFAULT_SLA = { first_response_hours: 24, resolve_days: 5 };
const OPTOUT_HINT = ' Soạn HUY để từ chối nhận tin.';
const AD_WARNING = 'Nội dung quảng cáo dịch vụ khám chữa bệnh phải phù hợp quy định pháp luật về quảng cáo và khám chữa bệnh (không cam kết kết quả, không so sánh hơn kém, không dùng chứng thực của người bệnh); người có thẩm quyền cần xác nhận nội dung trước khi gửi.';

// Giờ trong CRM (khung giờ quảng cáo, khung yên tĩnh, ngày gửi) tính theo giờ Việt Nam, không theo múi giờ máy chủ: xem crm/lib.js.
const { localDate, localIso, hhmm, addDays, atVn, inWindow, nextWindow, parseQuiet, inQuiet, afterQuiet, noAccent, adTooLong, adTerms, SMS_AD_MAX } = require('./crm/lib');
const SOURCES = ['phieu_giay', 'truc_tiep', 'app', 'website', 'khac'];   // nguồn ghi nhận đồng ý tiếp thị
const hash = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
const tierOf = (pts) => [...TIERS].reverse().find(t => pts >= t.min);

module.exports = {
  name: 'crm',
  feature: 'crm',   // gói thuê bao có CRM mới dùng được
  // Quyền của người bệnh với tin tiếp thị: luôn chạy dù gói không có CRM (Nghị định 13/2023, Luật BVDLCN; Nghị định 91/2020 về tin rác).
  featureExempt: ['/api/crm/dnc', '/api/crm/dnc/:id/remove', '/api/crm/optout', '/api/crm/consent', '/api/crm/consent/:patientId/history'],

  migrate(db) {
    db.exec(`
    CREATE TABLE IF NOT EXISTS crm_members(
      patient_id INTEGER PRIMARY KEY REFERENCES patients(id), card_no TEXT UNIQUE NOT NULL, tier TEXT NOT NULL DEFAULT 'standard',
      status TEXT DEFAULT 'active', issued_at TEXT DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE IF NOT EXISTS crm_tier_history(
      id INTEGER PRIMARY KEY, patient_id INTEGER NOT NULL, from_tier TEXT, to_tier TEXT NOT NULL, reason TEXT, at TEXT DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE IF NOT EXISTS crm_points_ledger(
      id INTEGER PRIMARY KEY, patient_id INTEGER NOT NULL REFERENCES patients(id), delta INTEGER NOT NULL,
      kind TEXT NOT NULL,                 -- earn | redeem | revoke | adjust
      ref TEXT, reason TEXT, created_by INTEGER, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
    CREATE UNIQUE INDEX IF NOT EXISTS ux_crm_points_ref ON crm_points_ledger(patient_id, kind, ref) WHERE ref IS NOT NULL AND kind IN ('earn','revoke');
    CREATE TRIGGER IF NOT EXISTS crm_points_no_update BEFORE UPDATE ON crm_points_ledger BEGIN SELECT RAISE(ABORT, 'crm_points_ledger is append-only'); END;
    CREATE TRIGGER IF NOT EXISTS crm_points_no_delete BEFORE DELETE ON crm_points_ledger BEGIN SELECT RAISE(ABORT, 'crm_points_ledger is append-only'); END;
    CREATE TABLE IF NOT EXISTS crm_segments(id INTEGER PRIMARY KEY, name TEXT NOT NULL, rule TEXT NOT NULL, created_by INTEGER, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE IF NOT EXISTS crm_campaigns(
      id INTEGER PRIMARY KEY, name TEXT NOT NULL, kind TEXT NOT NULL, channel TEXT NOT NULL, fallback_channel TEXT,
      template TEXT NOT NULL, segment_id INTEGER, lead_days TEXT DEFAULT '[3,1]',
      status TEXT DEFAULT 'draft',        -- draft | active | cancelled
      ad_confirmed_by INTEGER, ad_confirmed_at TEXT, ad_content_hash TEXT, ad_ref TEXT,
      created_by INTEGER, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE IF NOT EXISTS crm_outbox(
      id INTEGER PRIMARY KEY, campaign_id INTEGER, patient_id INTEGER NOT NULL, channel TEXT NOT NULL,
      category TEXT NOT NULL,             -- care (nhắc lịch, khảo sát: tin chăm sóc) | marketing
      to_addr TEXT, body TEXT NOT NULL, ref_type TEXT, ref_id INTEGER,
      status TEXT NOT NULL DEFAULT 'queued',   -- queued | sent | failed | cancelled
      scheduled_at TEXT NOT NULL, sent_at TEXT, error TEXT, provider_id TEXT,
      dedupe_key TEXT UNIQUE, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
    CREATE INDEX IF NOT EXISTS ix_crm_outbox_q ON crm_outbox(status, scheduled_at);
    CREATE TABLE IF NOT EXISTS crm_optout(
      id INTEGER PRIMARY KEY, patient_id INTEGER NOT NULL, channel TEXT NOT NULL DEFAULT 'all', source TEXT, note TEXT, at TEXT DEFAULT CURRENT_TIMESTAMP);
    CREATE TRIGGER IF NOT EXISTS crm_optout_no_update BEFORE UPDATE ON crm_optout BEGIN SELECT RAISE(ABORT, 'crm_optout is append-only'); END;
    CREATE TRIGGER IF NOT EXISTS crm_optout_no_delete BEFORE DELETE ON crm_optout BEGIN SELECT RAISE(ABORT, 'crm_optout is append-only'); END;
    CREATE TABLE IF NOT EXISTS crm_dnc(
      id INTEGER PRIMARY KEY, patient_id INTEGER, phone TEXT, reason TEXT, source TEXT DEFAULT 'staff',
      added_by INTEGER, created_at TEXT DEFAULT CURRENT_TIMESTAMP, removed_at TEXT, removed_by INTEGER, remove_reason TEXT);
    CREATE INDEX IF NOT EXISTS ix_crm_dnc_phone ON crm_dnc(phone);
    CREATE INDEX IF NOT EXISTS ix_crm_dnc_patient ON crm_dnc(patient_id);
    CREATE TABLE IF NOT EXISTS crm_feedback(
      id INTEGER PRIMARY KEY, code TEXT UNIQUE, kind TEXT NOT NULL,       -- survey | complaint
      patient_id INTEGER NOT NULL REFERENCES patients(id), visit_id INTEGER,
      nps INTEGER, csat TEXT, comment TEXT,
      category TEXT, severity TEXT DEFAULT 'medium', status TEXT DEFAULT 'new',   -- new | processing | resolved | closed
      assignee_id INTEGER, due_first_response_at TEXT, due_resolve_at TEXT, first_response_at TEXT,
      resolution TEXT, satisfaction_after INTEGER, escalated_level INTEGER DEFAULT 0, escalated_at TEXT,
      created_by INTEGER, created_at TEXT DEFAULT CURRENT_TIMESTAMP, closed_at TEXT);
    CREATE UNIQUE INDEX IF NOT EXISTS ux_crm_survey_visit ON crm_feedback(visit_id) WHERE kind = 'survey' AND visit_id IS NOT NULL;
    CREATE TABLE IF NOT EXISTS crm_tasks(
      id INTEGER PRIMARY KEY, patient_id INTEGER, title TEXT NOT NULL, due_at TEXT, status TEXT DEFAULT 'open', source TEXT, ref_id INTEGER,
      assignee_id INTEGER, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
    `);
    ext.migrate(db);
    referral.migrate(db);
    wallet.migrate(db);
  },

  menu: [
    { key: 'crm_customers', label: 'Khách hàng', roles: STAFF, icon: 'heart', group: 'crm', order: 1 },
    { key: 'crm_campaigns', label: 'Chiến dịch', roles: CAMPAIGN_ROLES, icon: 'megaphone', group: 'crm', order: 2 },
    { key: 'crm_feedback', label: 'Phản hồi', roles: CAMPAIGN_ROLES, icon: 'message', group: 'crm', order: 3 },
  ],

  routes(r, ctx) {
    const { db, fail } = ctx;
    let X;   // phần mở rộng (modules/crm/ext.js), gán ở cuối routes()
    const windowOf = (q) => ({ ...DEFAULT_WINDOW, ...(q.legal?.messaging?.marketing_window || {}) });
    const msgOf = (q) => q?.legal?.messaging || {};
    const maxPerDay = (q) => (Number.isInteger(msgOf(q).max_per_day) && msgOf(q).max_per_day > 0 ? msgOf(q).max_per_day : DEFAULT_MAX_PER_DAY);
    const adPrefix = (q) => String(msgOf(q).ad_prefix || DEFAULT_AD_PREFIX);
    const forbiddenTerms = (q) => (Array.isArray(msgOf(q).forbidden_terms) && msgOf(q).forbidden_terms.length ? msgOf(q).forbidden_terms : DEFAULT_FORBIDDEN).map(String);
    const squash = (s) => String(s).toLowerCase().normalize('NFC').replace(/\s+/g, '');
    const forbiddenIn = (q, text) => { const t = squash(text); return forbiddenTerms(q).filter(x => x && t.includes(squash(x))); };
    const normPhone = (s) => { const d = String(s ?? '').replace(/\D/g, ''); return d.startsWith('84') && d.length > 9 ? '0' + d.slice(2) : d; };
    const isDnc = (p) => { const ph = normPhone(p.phone); return !!db.get('SELECT 1 FROM crm_dnc WHERE removed_at IS NULL AND (patient_id = ? OR (? <> \'\' AND phone_hash = ph_hash(?)))', p.id, ph, ph); };
    const marketingCountOn = (pid, day) => db.get(`SELECT COUNT(*) AS n FROM crm_outbox WHERE patient_id = ? AND category = 'marketing' AND status IN ('sent','queued')
      AND substr(CASE WHEN status = 'sent' THEN COALESCE(sent_at, scheduled_at) ELSE scheduled_at END, 1, 10) = ?`, pid, day).n;
    const slaOf = (q) => ({ ...DEFAULT_SLA, ...(q.legal?.complaint_sla || {}) });
    const tableExists = (n) => !!db.get('SELECT 1 FROM sqlite_master WHERE type = \'table\' AND name = ?', n);
    // Có q: kiểm tra phạm vi khu vực (phần 'patients'): khách ở khu vực chưa được liên kết thì 403 (không bắc cầu).
    const getPatient = (id, q) => {
      const p = db.get('SELECT * FROM patients WHERE id = ? AND deleted_at IS NULL', Number(id)) || fail(404, 'Không thấy bệnh nhân');
      if (q && !q.scope.has(p.branch_id, 'patients')) fail(403, 'Khách hàng thuộc khu vực bạn chưa được cấp quyền xem');
      return p;
    };
    const balance = (pid) => db.get('SELECT COALESCE(SUM(delta),0) AS b FROM crm_points_ledger WHERE patient_id = ?', pid).b;
    const addrOf = (p, channel) => (channel === 'app' ? 'app:' + p.id : channel === 'email' ? p.email : p.phone) || null;   // app: không cần SĐT, có app hay không xét lúc gửi
    const optedOut = (pid, channel) => !!db.get("SELECT 1 FROM crm_optout WHERE patient_id = ? AND channel IN ('all', ?)", pid, channel);

    // Dịch vụ cho nền tảng gọi (app người bệnh, qua callTenant): đồng ý tiếp thị hiện tại và tự rút đồng ý. Xét cả hồ sơ đã gộp.
    ctx.services.crm = {
      // -> { consent: boolean }
      patientMarketing: ({ patientId } = {}) => {
        const p = resolvePatient(db, patientId);
        return { consent: !!p && p.marketing_consent === 1 };
      },
      // Rút đồng ý tiếp thị (không chặn tin chăm sóc, không vào DNC). -> { ok: true, cancelled }
      patientOptout: ({ patientId, source } = {}) => {
        const p = resolvePatient(db, patientId);
        if (!p) fail(404, 'Không thấy bệnh nhân');
        const ids = patientIds(db, p.id), src = String(source || 'app').slice(0, 40), ph = ids.map(() => '?').join(',');
        return db.tx(() => {
          db.run(`UPDATE patients SET marketing_consent = 0, updated_at = CURRENT_TIMESTAMP WHERE id IN (${ph})`, ...ids);
          db.run("INSERT INTO crm_consent_log(patient_id, action, channel, source, evidence, note) VALUES (?, 'withdraw', 'all', ?, ?, ?)",
            p.id, src, 'Tự rút đồng ý trong app người bệnh', 'Rút đồng ý nhận tin tiếp thị (tin chăm sóc vẫn gửi)');
          const cancelled = db.run(`UPDATE crm_outbox SET status = 'cancelled', error = 'người bệnh tự rút đồng ý tiếp thị trong app' WHERE patient_id IN (${ph}) AND status = 'queued' AND category = 'marketing'`, ...ids).changes;
          appAudit(db, 'marketing_optout', 'patient', p.id, { source: src, cancelled });
          return { ok: true, cancelled };
        });
      },
    };

    // ================= Khách hàng =================
    // q (tùy chọn): lọc theo phạm vi khu vực phần 'patients' của người gọi.
    function queryCustomers(f, limit = 300, q = null) {
      const sc = q ? q.scope.sql('p.branch_id', 'patients') : { sql: '1=1', params: [] };
      const like = f.q ? `%${String(f.q).replace(/[%_]/g, '')}%` : null;
      const n = (v) => (v === undefined || v === null || v === '' ? null : Number(v));
      const s = (v) => (v === undefined || v === null || v === '' ? null : String(v));
      const cutoff = n(f.inactive_days) == null ? null : localDate(addDays(new Date(), -n(f.inactive_days)));
      const mk = f.marketing === undefined || f.marketing === '' ? null : (Number(f.marketing) ? 1 : 0);
      const p2 = (v) => [v, v];
      return db.all(`WITH c AS (SELECT p.id, p.code, p.full_name, p.dob, p.gender, p.phone, p.marketing_consent,
          CASE WHEN length(p.dob) >= 4 THEN CAST(strftime('%Y','now') AS INTEGER) - CAST(substr(p.dob,1,4) AS INTEGER) END AS age,
          COALESCE(m.tier,'none') AS tier, m.card_no,
          (SELECT COALESCE(SUM(delta),0) FROM crm_points_ledger l WHERE l.patient_id = p.id) AS points,
          (SELECT COUNT(*) FROM visits v WHERE v.patient_id = p.id AND v.status <> 'cancelled') AS visits,
          (SELECT MAX(substr(registered_at,1,10)) FROM visits v WHERE v.patient_id = p.id AND v.status <> 'cancelled') AS last_visit
        FROM patients p LEFT JOIN crm_members m ON m.patient_id = p.id WHERE p.deleted_at IS NULL AND p.merged_into IS NULL AND ${sc.sql})
        SELECT * FROM c WHERE (? IS NULL OR full_name LIKE ? OR id IN (SELECT id FROM patients WHERE phone_hash = ph_hash(?)) OR code LIKE ?) AND (? IS NULL OR tier = ?) AND (? IS NULL OR gender = ?)
          AND (? IS NULL OR age >= ?) AND (? IS NULL OR age <= ?) AND (? IS NULL OR visits >= ?) AND (? IS NULL OR visits <= ?)
          AND (? IS NULL OR (last_visit IS NOT NULL AND last_visit <= ?)) AND (? IS NULL OR marketing_consent = ?)
        ORDER BY id DESC LIMIT ?`,
        ...sc.params, like, like, like, like, ...p2(s(f.tier)), ...p2(s(f.gender)), ...p2(n(f.age_min)), ...p2(n(f.age_max)),
        ...p2(n(f.min_visits)), ...p2(n(f.max_visits)), cutoff, cutoff, ...p2(mk), limit)
        .map(c => ({ ...c, group: c.visits === 0 ? 'Chưa khám' : (c.last_visit && c.last_visit <= localDate(addDays(new Date(), -180))) ? 'Ngủ đông' : c.visits >= 5 ? 'Thân thiết' : c.visits === 1 ? 'Mới' : 'Thường xuyên' }));
    }
    const maskPhone = (c) => ({ ...c, phone: ctx.crypto.mask(c.phone, 3) });
    r.get('/api/crm/tiers', STAFF, () => TIERS.map(({ key, name, min, mult }) => ({ key, name, min_points: min, multiplier: mult, vnd_per_point: VND_PER_POINT })));
    r.get('/api/crm/customers', STAFF, (q) => queryCustomers(q.query, 300, q).map(maskPhone));
    r.get('/api/crm/customers/:id', STAFF, (q) => {
      const p = getPatient(q.params.id, q);
      q.audit('read', 'patient', p.id, { module: 'crm' });
      return {
        patient: { id: p.id, code: p.code, full_name: p.full_name, dob: p.dob, gender: p.gender, phone: p.phone, email: p.email, marketing_consent: p.marketing_consent },
        member: db.get('SELECT * FROM crm_members WHERE patient_id = ?', p.id) || null, points: balance(p.id),
        ledger: db.all('SELECT * FROM crm_points_ledger WHERE patient_id = ? ORDER BY id DESC LIMIT 50', p.id),
        tier_history: db.all('SELECT * FROM crm_tier_history WHERE patient_id = ? ORDER BY id DESC LIMIT 20', p.id),
        messages: db.all('SELECT id, channel, category, status, scheduled_at, sent_at, substr(body,1,80) AS body FROM crm_outbox WHERE patient_id = ? ORDER BY id DESC LIMIT 20', p.id),
        optouts: db.all('SELECT * FROM crm_optout WHERE patient_id = ? ORDER BY id DESC', p.id),
        feedback: db.all('SELECT id, code, kind, nps, category, status, created_at FROM crm_feedback WHERE patient_id = ? ORDER BY id DESC LIMIT 20', p.id),
      };
    });

    // Nhóm khách (tĩnh, bộ lọc, động AND/OR): modules/crm/ext.js

    // Thẻ thành viên và điểm
    function ensureMember(pid) {
      let m = db.get('SELECT * FROM crm_members WHERE patient_id = ?', pid);
      if (!m) {
        const card = 'TV' + String(pid).padStart(6, '0');
        db.run('INSERT INTO crm_members(patient_id, card_no) VALUES (?,?)', pid, card);
        db.run("INSERT INTO crm_tier_history(patient_id, from_tier, to_tier, reason) VALUES (?, NULL, 'standard', 'cấp thẻ')", pid);
        m = db.get('SELECT * FROM crm_members WHERE patient_id = ?', pid);
      }
      return m;
    }
    const earned12m = (pid) => db.get("SELECT COALESCE(SUM(delta),0) AS s FROM crm_points_ledger WHERE patient_id = ? AND kind IN ('earn','revoke') AND created_at >= datetime('now','-12 months')", pid).s;
    function reviewTier(pid, { allowDown }) {
      const m = ensureMember(pid), want = tierOf(earned12m(pid)).key;
      const idx = (k) => TIERS.findIndex(t => t.key === k);
      if (idx(want) > idx(m.tier) || (allowDown && idx(want) < idx(m.tier))) {
        db.run('UPDATE crm_members SET tier = ? WHERE patient_id = ?', want, pid);
        db.run('INSERT INTO crm_tier_history(patient_id, from_tier, to_tier, reason) VALUES (?,?,?,?)', pid, m.tier, want, allowDown ? 'xét hạng định kỳ' : 'đạt ngưỡng');
        return want;
      }
      return m.tier;
    }
    r.post('/api/crm/members', STAFF, (q) => {
      const p = getPatient(q.body.patient_id, q), m = ensureMember(p.id);
      q.audit('create', 'crm_member', p.id); return m;
    });
    r.get('/api/crm/members/lookup/:card', STAFF, (q) => {
      const m = db.get('SELECT * FROM crm_members WHERE card_no = ?', q.params.card) || fail(404, 'Không thấy thẻ');
      getPatient(m.patient_id, q);   // thẻ của khách ở khu vực chưa được cấp quyền: 403
      q.audit('read', 'crm_member', m.patient_id);
      return { ...m, points: balance(m.patient_id), patient: db.get('SELECT id, code, full_name FROM patients WHERE id = ?', m.patient_id) };
    });
    // C-3: điểm chỉ từ phiếu thu thật của module tài chính (chỉ đọc fin_receipts/fin_payments); không tin số tiền/trạng thái do client gửi.
    r.post('/api/crm/points/earn', ['cashier', 'manager'], (q) => {
      const { patient_id, receipt_id } = q.body;
      if (q.body.amount_vnd !== undefined || q.body.paid !== undefined || q.body.invoice_ref !== undefined) fail(400, 'Không nhận số tiền/trạng thái từ client; chỉ truyền receipt_id (phiếu thu)');
      if (!Number.isInteger(receipt_id) || receipt_id <= 0) fail(400, 'Thiếu receipt_id (mã phiếu thu)');
      if (!tableExists('fin_receipts') || !tableExists('fin_payments')) fail(409, 'Chưa có dữ liệu thu tiền (fin_receipts/fin_payments); không thể tích điểm');
      const rc = db.get('SELECT * FROM fin_receipts WHERE id = ?', receipt_id) || fail(404, 'Không thấy phiếu thu');
      if (patient_id !== undefined && Number(patient_id) !== rc.patient_id) fail(400, 'Phiếu thu không thuộc bệnh nhân này');
      const p = getPatient(rc.patient_id, q);
      if (rc.status !== 'active') fail(409, 'Phiếu thu đã hủy');
      const pay = db.get(`SELECT COALESCE(SUM(CASE WHEN kind = 'pay' THEN amount ELSE 0 END),0) AS paid, COALESCE(SUM(CASE WHEN kind = 'refund' THEN amount ELSE 0 END),0) AS refunded
        FROM ${db.get("SELECT 1 FROM sqlite_master WHERE type='view' AND name='fin_payments_effective'") ? 'fin_payments_effective' : 'fin_payments'} WHERE receipt_id = ?`, rc.id);
      if (pay.refunded > 0) fail(409, 'Phiếu thu đã có hoàn tiền; không tích điểm');
      if (!(rc.patient_due > 0) || pay.paid < rc.patient_due) fail(409, 'Phiếu thu chưa thanh toán đủ');
      const ref = 'RC' + rc.id, amount = rc.patient_due;
      return db.tx(() => {
        if (db.get("SELECT 1 FROM crm_points_ledger WHERE kind = 'earn' AND ref = ?", ref)) fail(409, 'Phiếu thu này đã tích điểm');
        const m = ensureMember(p.id), mult = TIERS.find(t => t.key === m.tier).mult;
        const pts = Math.floor(amount / VND_PER_POINT * mult);
        db.run("INSERT INTO crm_points_ledger(patient_id, delta, kind, ref, reason, created_by) VALUES (?,?,'earn',?,?,?)", p.id, pts, ref, `Phiếu thu ${rc.code} ${amount}đ`, q.user.id);
        const tier = reviewTier(p.id, { allowDown: false });
        q.audit('points_earn', 'crm_member', p.id, { receipt_id: rc.id, amount, pts });
        return { points_added: pts, balance: balance(p.id), tier, receipt_id: rc.id, amount_vnd: amount };
      });
    });
    r.post('/api/crm/points/redeem', STAFF, (q) => {
      const pts = q.body.points, p = getPatient(q.body.patient_id, q);
      if (!Number.isInteger(pts) || pts <= 0) fail(400, 'Số điểm không hợp lệ');
      return db.tx(() => {
        if (balance(p.id) < pts) fail(400, 'Không đủ điểm để đổi');
        db.run("INSERT INTO crm_points_ledger(patient_id, delta, kind, ref, reason, created_by) VALUES (?,?,'redeem',?,?,?)", p.id, -pts, q.body.ref ?? null, q.body.reason ?? 'Đổi điểm', q.user.id);
        q.audit('points_redeem', 'crm_member', p.id, { pts }); return { balance: balance(p.id) };
      });
    });
    r.post('/api/crm/points/revoke', ['manager', 'cashier'], (q) => {   // hoàn/hủy hóa đơn
      const p = getPatient(q.body.patient_id, q), ref = Number.isInteger(q.body.receipt_id) ? 'RC' + q.body.receipt_id : String(q.body.invoice_ref || '');
      return db.tx(() => {
        const e = db.get("SELECT * FROM crm_points_ledger WHERE patient_id = ? AND kind = 'earn' AND ref = ?", p.id, ref) || fail(404, 'Hóa đơn chưa tích điểm');
        if (db.get("SELECT 1 FROM crm_points_ledger WHERE patient_id = ? AND kind = 'revoke' AND ref = ?", p.id, ref)) fail(409, 'Điểm của hóa đơn này đã thu hồi');
        const take = Math.min(e.delta, balance(p.id));   // điểm không được âm
        db.run("INSERT INTO crm_points_ledger(patient_id, delta, kind, ref, reason, created_by) VALUES (?,?,'revoke',?,?,?)", p.id, -take, ref,
          take < e.delta ? `Hoàn hóa đơn; thiếu ${e.delta - take} điểm đã đổi` : 'Hoàn hóa đơn', q.user.id);
        q.audit('points_revoke', 'crm_member', p.id, { ref, take, shortfall: e.delta - take });
        return { revoked: take, shortfall: e.delta - take, balance: balance(p.id) };
      });
    });
    r.post('/api/crm/members/review', ['manager'], (q) => {   // xét lại hạng cuối tháng (có hạ hạng)
      const ids = db.all('SELECT patient_id FROM crm_members').map(x => x.patient_id);
      let changed = 0;
      for (const id of ids) { const before = db.get('SELECT tier FROM crm_members WHERE patient_id = ?', id).tier; if (reviewTier(id, { allowDown: true }) !== before) changed++; }
      q.audit('tier_review', 'crm_member', null, { changed }); return { reviewed: ids.length, changed };
    });

    // ================= Chiến dịch =================
    const adHash = (c) => hash(`${c.id}|${c.channel}|${c.template}`);
    const campaignView = (c, q) => ({
      ...c, lead_days: JSON.parse(c.lead_days || '[]'),
      needs_ad_confirmation: c.kind !== 'recall', ad_confirmed: !!c.ad_confirmed_at && c.ad_content_hash === adHash(c),
      warnings: c.kind !== 'recall' ? [AD_WARNING, ...(forbiddenIn(q, c.template).length ? [`Nội dung chứa từ bị cấm: ${forbiddenIn(q, c.template).join(', ')}`] : []), 'Tin tiếp thị chỉ gửi cho bệnh nhân đã đồng ý nhận tin (marketing_consent = 1), trong khung giờ cho phép, kèm cú pháp từ chối.'] : [],
      stats: Object.fromEntries(db.all('SELECT status, COUNT(*) AS n FROM crm_outbox WHERE campaign_id = ? GROUP BY status', c.id).map(x => [x.status, x.n])),
      summary: X.campaignSummary(c.id),
    });
    const AD_WORDS_MSG = 'Nội dung có dấu hiệu quảng cáo, hãy tạo chiến dịch loại khuyến mãi';
    // cur: chiến dịch hiện có (khi sửa); quy tắc nội dung xét trên giá trị sau khi sửa.
    const validateCampaign = (b, partial, cur = {}) => {
      if (!partial || b.kind !== undefined) if (!KINDS.includes(b.kind)) fail(400, 'Loại chiến dịch không hợp lệ');
      if (!partial || b.channel !== undefined) if (!CHANNELS.includes(b.channel)) fail(400, 'Kênh không hợp lệ');
      if (b.fallback_channel && !CHANNELS.includes(b.fallback_channel)) fail(400, 'Kênh dự phòng không hợp lệ');
      if (!partial && !String(b.template || '').trim()) fail(400, 'Thiếu nội dung mẫu');
      if (b.template && String(b.template).length > 600) fail(400, 'Nội dung quá dài');
      const e = { kind: b.kind ?? cur.kind, channel: b.channel ?? cur.channel, fallback_channel: b.fallback_channel !== undefined ? b.fallback_channel : cur.fallback_channel, template: b.template ?? cur.template };
      // Nhắc khám lại là tin chăm sóc: SMS dùng mẫu cố định của cổng; kênh khác (Zalo / email) tự soạn nhưng không được có nội dung quảng cáo.
      if (e.kind === 'recall' && e.channel !== 'sms' && adTerms(e.template).length) fail(400, AD_WORDS_MSG);
      // Quảng cáo qua SMS: cổng thêm "QC" và dòng từ chối, nên nội dung soạn tối đa SMS_AD_MAX ký tự sau khi bỏ dấu.
      if (e.kind !== 'recall' && (e.channel === 'sms' || e.fallback_channel === 'sms') && adTooLong(e.template)) fail(400, `Tin quảng cáo SMS tối đa ${SMS_AD_MAX} ký tự sau khi bỏ dấu (còn chỗ cho chữ QC và dòng từ chối do cổng thêm)`);
    };
    r.get('/api/crm/campaigns', CAMPAIGN_ROLES, (q) => db.all('SELECT * FROM crm_campaigns ORDER BY id DESC').map(c => campaignView(c, q)));
    r.post('/api/crm/campaigns', CAMPAIGN_ROLES, (q) => {
      const b = q.body; validateCampaign(b, false);
      const leads = Array.isArray(b.lead_days) && b.lead_days.every(n => Number.isInteger(n) && n >= 0 && n <= 60) ? b.lead_days : [3, 1];
      const { id } = db.run('INSERT INTO crm_campaigns(name, kind, channel, fallback_channel, template, segment_id, lead_days, promotion_id, voucher_days, created_by) VALUES (?,?,?,?,?,?,?,?,?,?)',
        String(b.name || 'Chiến dịch'), b.kind, b.channel, b.fallback_channel ?? null, b.template, b.segment_id ?? null, JSON.stringify(leads),
        b.promotion_id == null ? null : (db.get('SELECT id FROM crm_promotions WHERE id = ?', Number(b.promotion_id)) || fail(400, 'Không thấy chương trình khuyến mãi')).id, Number.isInteger(b.voucher_days) && b.voucher_days > 0 ? b.voucher_days : null, q.user.id);
      q.audit('create', 'crm_campaign', id, { kind: b.kind });
      return campaignView(db.get('SELECT * FROM crm_campaigns WHERE id = ?', id), q);
    });
    r.put('/api/crm/campaigns/:id', CAMPAIGN_ROLES, (q) => {   // đổi nội dung làm mất xác nhận quảng cáo (băm nội dung)
      const id = Number(q.params.id), c = db.get('SELECT * FROM crm_campaigns WHERE id = ?', id) || fail(404, 'Không thấy chiến dịch');
      validateCampaign(q.body, true, c);
      for (const k of ['name', 'channel', 'fallback_channel', 'template', 'segment_id', 'status', 'promotion_id', 'voucher_days']) if (q.body[k] !== undefined) db.run(`UPDATE crm_campaigns SET ${k} = ? WHERE id = ?`, q.body[k], id);
      q.audit('update', 'crm_campaign', id, { fields: Object.keys(q.body) });
      return campaignView(db.get('SELECT * FROM crm_campaigns WHERE id = ?', id), q);
    });
    r.post('/api/crm/campaigns/:id/confirm-ad', ['manager'], (q) => {
      const c = db.get('SELECT * FROM crm_campaigns WHERE id = ?', Number(q.params.id)) || fail(404, 'Không thấy chiến dịch');
      if (c.kind === 'recall') fail(400, 'Tin nhắc lịch không cần xác nhận quảng cáo');
      if (q.body.confirm !== true) fail(400, 'Cần xác nhận rõ ràng nội dung quảng cáo');
      const bad = forbiddenIn(q, c.template);
      if (bad.length) fail(400, `Nội dung quảng cáo dịch vụ y tế chứa từ bị cấm: ${bad.join(', ')}`);
      db.run('UPDATE crm_campaigns SET ad_confirmed_by = ?, ad_confirmed_at = ?, ad_content_hash = ?, ad_ref = ? WHERE id = ?', q.user.id, new Date().toISOString(), adHash(c), q.body.ref ?? null, c.id);
      q.audit('confirm_ad', 'crm_campaign', c.id, { ref: q.body.ref ?? null }); return { ok: true };
    });

    function enqueue(c, p, body, category, key, ref, when, tpl = null) {
      const addr = addrOf(p, c.channel);
      if (!addr) return 'no_contact';
      const res = db.run(`INSERT OR IGNORE INTO crm_outbox(campaign_id, patient_id, channel, category, to_addr, body, ref_type, ref_id, scheduled_at, dedupe_key, tpl)
        VALUES (?,?,?,?,?,?,?,?,?,?,?)`, c.id, p.id, c.channel, category, addr, body, ref?.type ?? null, ref?.id ?? null, localIso(when), key, tpl);
      return res.changes ? 'queued' : 'duplicate';
    }
    const setting = (k) => db.get('SELECT value FROM settings WHERE key = ?', k)?.value || '';
    const clinicName = () => setting('clinic_name') || 'Phòng khám', clinicPhone = () => setting('clinic_phone') || 'phòng khám';
    // Tin nhắc khám lại qua SMS: chỉ dùng mẫu recall_remind của cổng (nội dung cố định); đây là bản hiển thị có dấu của mẫu đó.
    const recallSmsText = () => `${clinicName()} nhắc bạn đến khám lại theo hẹn của bác sĩ. Cần đặt lịch vui lòng gọi ${clinicPhone()}.`;
    const render = (tpl, p, extra = {}) => String(tpl).replace(/\{(\w+)\}/g, (_, k) => ({
      ten: p.full_name, ngay_kham: extra.ngay_kham ?? '', ma_uu_dai: extra.ma_uu_dai ?? '', han_dung: extra.han_dung ?? '', chi_nhanh: db.get('SELECT name FROM branches WHERE id = ?', p.branch_id)?.name ?? '' }[k] ?? ''));
    const cancelVisitedRecalls = () => db.run(`UPDATE crm_outbox SET status = 'cancelled', error = 'khách đã khám trước hạn'
      WHERE status = 'queued' AND ref_type = 'rx' AND EXISTS (SELECT 1 FROM prescriptions rx JOIN visits v ON v.patient_id = rx.patient_id AND v.id > rx.visit_id AND v.status <> 'cancelled'
        WHERE rx.id = crm_outbox.ref_id)`).changes;

    r.post('/api/crm/campaigns/:id/run', CAMPAIGN_ROLES, (q) => {
      const c = db.get('SELECT * FROM crm_campaigns WHERE id = ?', Number(q.params.id)) || fail(404, 'Không thấy chiến dịch');
      if (c.status === 'cancelled') fail(409, 'Chiến dịch đã hủy');
      const dry = q.body.dry_run === true, limit = Number.isInteger(q.body.limit) && q.body.limit > 0 ? q.body.limit : null;   // limit=1: gửi thử 1 khách
      const marketing = c.kind !== 'recall';
      if (marketing && !dry && !campaignView(c).ad_confirmed) fail(409, 'Cần quản lý xác nhận nội dung quảng cáo (và xác nhận lại sau khi sửa nội dung) trước khi gửi');
      if (marketing) { const bad = forbiddenIn(q, c.template); if (bad.length) fail(409, `Nội dung quảng cáo chứa từ bị cấm: ${bad.join(', ')}`); }
      else if (c.channel !== 'sms' && adTerms(c.template).length) fail(400, AD_WORDS_MSG);   // chiến dịch cũ tạo trước khi có bộ lọc
      const w = windowOf(q), now = new Date(), when = marketing ? nextWindow(now, w) : now, whenDay = localDate(when), maxDay = maxPerDay(q);
      const ex = { no_consent: 0, opted_out: 0, dnc: 0, daily_limit: 0, no_contact: 0, duplicate: 0, visited: 0 };
      let queued = 0, seen = 0;
      const today = localDate(now);
      const candidates = [];   // { p, key, ref, extra }
      const sc = q.scope.sql('p.branch_id', 'patients'), inScope = (p) => q.scope.has(p.branch_id, 'patients');   // chỉ gửi cho khách trong phạm vi khu vực của người chạy
      if (c.kind === 'recall') {
        for (const lead of JSON.parse(c.lead_days || '[3,1]')) {
          const rows = db.all(`SELECT rx.id AS rx_id, rx.followup_date, rx.visit_id, p.* FROM prescriptions rx JOIN patients p ON p.id = rx.patient_id
            WHERE rx.followup_date = ? AND rx.status <> 'cancelled' AND p.deleted_at IS NULL AND ${sc.sql}`, localDate(addDays(now, lead)), ...sc.params);
          for (const x of rows) {
            if (db.get("SELECT 1 FROM visits WHERE patient_id = ? AND id > ? AND status <> 'cancelled'", x.id, x.visit_id)) { ex.visited++; continue; }
            candidates.push({ p: x, key: `recall:${x.rx_id}:${lead}:${c.channel}`, ref: { type: 'rx', id: x.rx_id }, extra: { ngay_kham: x.followup_date } });
          }
        }
      } else if (c.kind === 'birthday') {
        for (const p of db.all("SELECT * FROM patients WHERE deleted_at IS NULL AND merged_into IS NULL AND substr(dob,6,5) = ?", today.slice(5)).filter(inScope))
          candidates.push({ p, key: `bday:${p.id}:${today.slice(0, 4)}`, extra: {} });
      } else {
        const seg = c.segment_id ? db.get('SELECT * FROM crm_segments WHERE id = ?', c.segment_id) : null;
        const members = seg ? X.segmentRows(seg, 5000, q) : db.all('SELECT * FROM patients WHERE deleted_at IS NULL AND merged_into IS NULL').filter(inScope);
        for (const p of members) candidates.push({ p, key: `camp:${c.id}:${p.id}`, extra: {} });
      }
      const doRun = () => {
        for (const cand of candidates) {
          if (limit && seen >= limit) break;
          const p = cand.p;
          if (marketing) {
            if (p.marketing_consent !== 1) { ex.no_consent++; continue; }
            if (optedOut(p.id, c.channel)) { ex.opted_out++; continue; }
            if (isDnc(p)) { ex.dnc++; continue; }
            if (marketingCountOn(p.id, whenDay) >= maxDay) { ex.daily_limit++; continue; }
          } else {   // tin chăm sóc không cần đồng ý tiếp thị, nhưng khách đã từ chối nhận tin / nằm trong DNC thì không gửi
            if (optedOut(p.id, c.channel)) { ex.opted_out++; continue; }
            if (isDnc(p)) { ex.dnc++; continue; }
          }
          if (!addrOf(p, c.channel)) { ex.no_contact++; continue; }
          if (db.get('SELECT 1 FROM crm_outbox WHERE dedupe_key = ?', cand.key)) { ex.duplicate++; continue; }
          seen++;
          if (dry) { queued++; continue; }
          if (c.kind === 'birthday' && c.promotion_id) { const v = X.issueBirthdayVoucher(c, p, today.slice(0, 4)); if (v) cand.extra = { ...cand.extra, ma_uu_dai: v.code, han_dung: v.expires_at }; }
          const smsRecall = !marketing && c.channel === 'sms';   // tin chăm sóc SMS: mẫu cố định, không dùng nội dung tự soạn
          // Qua cổng SMS thì cổng tự thêm dòng từ chối; không có cổng (mô phỏng cũ) thì giữ dòng nhắc "HUY" như trước.
          const body = smsRecall ? recallSmsText() : render(c.template, p, cand.extra) + (marketing && c.channel !== 'app' && !(c.channel === 'sms' && smsGw()) ? OPTOUT_HINT : '');
          const bodyFinal = marketing ? `${adPrefix(q)} ${body}` : body;
          const st = enqueue(c, p, bodyFinal, marketing ? 'marketing' : 'care', cand.key, cand.ref, when, smsRecall ? 'recall_remind' : null);
          if (st === 'queued') queued++; else ex[st]++;
        }
        if (!dry && c.status === 'draft') db.run("UPDATE crm_campaigns SET status = 'active' WHERE id = ?", c.id);
      };
      if (dry) doRun(); else db.tx(doRun);
      const cancelled = dry ? 0 : cancelVisitedRecalls();
      if (!dry) q.audit('run', 'crm_campaign', c.id, { queued, excluded: ex });
      return { dry_run: dry, queued, excluded: ex, cancelled_visited: cancelled, scheduled_at: localIso(when), marketing };
    });

    // Danh sách không liên hệ (DNC): chặn tin tiếp thị theo bệnh nhân hoặc số điện thoại. Chỉ thêm; gỡ là đánh dấu removed_at có lý do.
    r.get('/api/crm/dnc', CAMPAIGN_ROLES, (q) => {
      q.audit('read', 'crm_dnc', null);
      const sc = q.scope.sql('p.branch_id', 'patients');
      return db.all(`SELECT d.*, p.full_name AS patient_name FROM crm_dnc d LEFT JOIN patients p ON p.id = d.patient_id WHERE d.removed_at IS NULL AND (d.patient_id IS NULL OR ${sc.sql}) ORDER BY d.id DESC LIMIT 500`, ...sc.params)
        .map(d => ({ ...d, phone: d.phone ? ctx.crypto.mask(d.phone, 3) : null }));
    });
    r.post('/api/crm/dnc', STAFF, (q) => {
      const pid = q.body.patient_id == null ? null : getPatient(q.body.patient_id, q).id;
      const ph = q.body.phone ? normPhone(q.body.phone) : (pid ? normPhone(db.get('SELECT phone FROM patients WHERE id = ?', pid).phone) : '');
      if (!pid && !ph) fail(400, 'Cần patient_id hoặc phone');
      const { id } = db.run('INSERT INTO crm_dnc(patient_id, phone, reason, source, added_by) VALUES (?,?,?,?,?)', pid, ph || null, String(q.body.reason || '').slice(0, 300) || null, 'staff', q.user.id);
      const n = pid ? db.run("UPDATE crm_outbox SET status = 'cancelled', error = 'DNC' WHERE patient_id = ? AND status = 'queued'", pid).changes : 0;
      q.audit('dnc_add', 'crm_dnc', id, { patient_id: pid, cancelled: n }); return { id, cancelled: n };
    });
    r.post('/api/crm/dnc/:id/remove', ['manager'], (q) => {
      if (!String(q.body.reason || '').trim()) fail(400, 'Cần lý do gỡ khỏi danh sách DNC (ví dụ khách yêu cầu nhận lại)');
      const n = db.run('UPDATE crm_dnc SET removed_at = CURRENT_TIMESTAMP, removed_by = ?, remove_reason = ? WHERE id = ? AND removed_at IS NULL', q.user.id, String(q.body.reason), Number(q.params.id)).changes;
      if (!n) fail(404, 'Không thấy mục DNC đang hiệu lực');
      q.audit('dnc_remove', 'crm_dnc', Number(q.params.id), { reason: q.body.reason }); return { ok: true };
    });

    // Hủy nhận tin
    function optOut(q, patientId, channel, source, note) {
      return db.tx(() => {
        const ch = channel === 'all' || CHANNELS.includes(channel) ? channel : fail(400, 'Kênh không hợp lệ');
        db.run('INSERT INTO crm_optout(patient_id, channel, source, note) VALUES (?,?,?,?)', patientId, ch, source, note ?? null);
        db.run("INSERT INTO crm_consent_log(patient_id, action, channel, source, note, created_by) VALUES (?, 'withdraw', ?, ?, ?, ?)", patientId, ch, source, note ?? null, q.user?.id ?? null);
        if (ch === 'all') {
          db.run('UPDATE patients SET marketing_consent = 0, updated_at = CURRENT_TIMESTAMP WHERE id = ?', patientId);
          if (!db.get('SELECT 1 FROM crm_dnc WHERE patient_id = ? AND removed_at IS NULL', patientId))
            db.run("INSERT INTO crm_dnc(patient_id, phone, reason, source, added_by) VALUES (?,?,?,?,?)", patientId, normPhone(db.get('SELECT phone FROM patients WHERE id = ?', patientId)?.phone) || null, 'Từ chối nhận tin', source, q.user?.id ?? null);
        }
        const n = db.run("UPDATE crm_outbox SET status = 'cancelled', error = 'hủy nhận tin' WHERE patient_id = ? AND status = 'queued' AND (? = 'all' OR channel = ?)", patientId, ch, ch).changes;
        q.audit('optout', 'patient', patientId, { channel: ch, source, cancelled: n });
        return n;
      });
    }
    r.post('/api/crm/optout', STAFF, (q) => {
      getPatient(q.body.patient_id, q);
      return { ok: true, cancelled: optOut(q, Number(q.body.patient_id), q.body.channel || 'all', 'staff', q.body.note) };
    });
    // Tin nhắn đến từ khách (nhà cung cấp SMS/Zalo chuyển tiếp, cần đăng ký và xác thực chữ ký khi tích hợp thật).
    r.post('/api/crm/inbound', STAFF, (q) => {
      const { phone, text } = q.body;
      if (!/^\s*(HUY|STOP|TU CHOI)\b/i.test(String(text || ''))) return { handled: false };
      const ps = phone ? db.all('SELECT id FROM patients WHERE phone_hash = ph_hash(?) AND deleted_at IS NULL', String(phone)) : [];
      let n = 0; for (const p of ps) n += optOut(q, p.id, 'all', 'inbound', 'tin HUY');
      return { handled: true, patients: ps.length, cancelled: n };
    });

    // Hàng đợi + adapter mock
    const adapters = {   // CẦN ĐĂNG KÝ với nhà cung cấp SMS (brandname), Zalo OA/ZNS, email; chưa gọi mạng thật.
      mock: { send(m) { return !m.to_addr || /fail/i.test(m.to_addr) ? { ok: false, error: 'địa chỉ nhận không hợp lệ (mock)' } : { ok: true, provider_id: 'mock-' + crypto.randomBytes(4).toString('hex') }; } },
    };
    // Kênh sms đi qua cổng SMS dùng chung (ctx.platform.services.sms) khi có nền tảng; zalo / email vẫn mô phỏng.
    // Quảng cáo (và nhắc điểm sắp hết hạn, coi là khuyến mãi): kind 'ads', consent: true (dispatch đã kiểm đồng ý / từ chối / DNC trước khi tới đây).
    // Chăm sóc (nhắc khám lại, mời khảo sát): CHỈ theo mẫu của cổng (cột tpl, tpl_vars); cổng không nhận tin chăm sóc tự soạn.
    const smsGw = () => ctx.platform?.services?.sms ?? null;
    const nextSeven = (now) => atVn(now, 7, 0, hhmm(now) >= '07:00' ? 1 : 0);
    // Kênh app: ghi vào hộp thư trong app người bệnh (thông báo đẩy luôn trung tính). 0 tài khoản = người bệnh chưa liên kết app.
    const APP_MAX = 600;
    const appTries = new Map();   // số lần gửi app lỗi tạm theo tin (trong bộ nhớ)
    function sendApp(m) {
      const np = ctx.platform?.services?.patients?.notifyPatient;
      if (!np) return { noApp: true, error: 'người bệnh chưa dùng app' };
      const ads = m.category === 'marketing';
      // App có nút ngừng nhận dưới tin khuyến mãi và mục Tài khoản > Tin khuyến mãi (Đợt 8, NF5).
      const body = String(m.body).slice(0, APP_MAX) + (ads ? ' Muốn ngừng nhận tin khuyến mãi: bấm nút bên dưới hoặc vào Tài khoản > Tin khuyến mãi.' : '');
      let n = 0;
      try { n = np({ tenantCode: ctx.tenant?.code ?? ctx.platform?.code, patientId: m.patient_id, patientIds: patientIds(db, m.patient_id), kind: ads ? 'promo' : 'care', title: ads ? `Ưu đãi từ ${clinicName()}` : `Tin từ ${clinicName()}`, body, ref: `crm:${m.id}` }); }
      catch (e) { return { ok: false, retry: true, error: String(e.message).slice(0, 200) }; }   // lỗi tạm: dời 5 phút, tối đa 3 lần (xem dispatch)
      return n > 0 ? { ok: true, provider_id: `app:${m.id}` } : { noApp: true, error: 'người bệnh chưa dùng app' };
    }
    function sendOut(m, now) {
      if (m.channel === 'app') return sendApp(m);
      const gw = smsGw();
      if (m.channel !== 'sms' || !gw) return adapters.mock.send(m);
      const ads = m.category === 'marketing';
      let msg;
      if (ads) msg = { to: m.to_addr, kind: 'ads', text: m.body, consent: true };
      else {
        if (!m.tpl) return { ok: false, error: 'Tin chăm sóc qua SMS chỉ gửi theo mẫu tin của cổng, không gửi nội dung tự soạn' };
        let extra = {}; try { extra = JSON.parse(m.tpl_vars || '{}'); } catch { /* bỏ qua */ }
        msg = { to: m.to_addr, template: m.tpl, vars: { clinic: clinicName(), phone: setting('clinic_phone') || 'phong kham', ...extra } };
      }
      try {
        const res = gw.send(msg, { tenant: ctx.tenant?.code ?? ctx.platform?.code, ref: `crm:${m.id}` });
        return { ok: true, provider_id: String(res.id) };
      } catch (e) {
        if (e.status === 409) return { defer: nextSeven(now), error: e.message };   // quảng cáo ngoài 7:00-22:00: dời sang 7:00
        if (e.status === 429) return { defer: ads ? nextSeven(now) : new Date(now.getTime() + 30 * 60e3), error: e.message };
        if (e.status === 503) return { ok: false, error: 'Chưa cấu hình SMS: ' + e.message };
        return { ok: false, error: e.message };
      }
    }
    // Tin lỗi / không gửi được qua kênh chính: xếp một tin dự phòng của chiến dịch (nếu có). Tin chăm sóc qua SMS vẫn phải theo mẫu.
    function queueFallback(m, now) {
      const fb = (m.campaign_id && db.get('SELECT fallback_channel FROM crm_campaigns WHERE id = ?', m.campaign_id)?.fallback_channel) || X.surveyFallback(m);   // phiếu khảo sát: chưa có app thì SMS mẫu survey_invite
      if (!fb || fb === m.channel || optedOut(m.patient_id, fb)) return;
      const p = db.get('SELECT * FROM patients WHERE id = ?', m.patient_id), addr = addrOf(p, fb);
      const tpl = fb === 'sms' ? (m.tpl ?? (m.ref_type === 'rx' ? 'recall_remind' : null)) : null;
      // Tin tiếp thị đổi sang kênh không phải app / SMS có cổng (cổng tự thêm dòng từ chối): phải có dòng hướng dẫn từ chối.
      const body = m.category === 'marketing' && fb !== 'app' && !(fb === 'sms' && smsGw()) && !String(m.body).includes(OPTOUT_HINT) ? m.body + OPTOUT_HINT : m.body;
      if (addr) db.run(`INSERT OR IGNORE INTO crm_outbox(campaign_id, patient_id, channel, category, to_addr, body, ref_type, ref_id, scheduled_at, dedupe_key, tpl, tpl_vars)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`, m.campaign_id, m.patient_id, fb, m.category, addr, body, m.ref_type, m.ref_id, localIso(now), `${m.dedupe_key}:fb:${fb}`, tpl, tpl ? m.tpl_vars : null);
    }
    const quietWin = () => parseQuiet(db.get("SELECT value FROM settings WHERE key = 'reception.quiet_hours'")?.value ?? '21:00-07:00');   // cùng khung yên tĩnh với nhắc lịch
    r.post('/api/crm/outbox/dispatch', ['manager'], (q) => {
      const now = new Date(), w = windowOf(q), quiet = quietWin();
      const rows = db.all("SELECT * FROM crm_outbox WHERE status = 'queued' AND scheduled_at <= ? ORDER BY id LIMIT 500", localIso(now))
        .filter(m => q.scope.has(db.get('SELECT branch_id FROM patients WHERE id = ?', m.patient_id)?.branch_id, 'patients'));   // chỉ gửi tin của khách trong phạm vi khu vực của người chạy
      const out = { sent: 0, failed: 0, cancelled: 0, deferred: 0 };
      const cancel = (m, why) => { db.run("UPDATE crm_outbox SET status = 'cancelled', error = ? WHERE id = ?", why, m.id); out.cancelled++; };
      for (const m of rows) {
        const pp = db.get('SELECT * FROM patients WHERE id = ?', m.patient_id);
        if (m.category === 'marketing') {
          if (!pp || pp.marketing_consent !== 1 || optedOut(m.patient_id, m.channel)) { cancel(m, 'không còn đồng ý'); continue; }
          if (isDnc(pp)) { cancel(m, 'danh sách không liên hệ (DNC)'); continue; }
          if (forbiddenIn(q, m.body).length) { cancel(m, 'chứa từ cấm quảng cáo'); continue; }
          if (!inWindow(now, w)) { db.run('UPDATE crm_outbox SET scheduled_at = ? WHERE id = ?', localIso(nextWindow(now, w)), m.id); out.deferred++; continue; }
          const sentToday = db.get("SELECT COUNT(*) AS n FROM crm_outbox WHERE patient_id = ? AND category = 'marketing' AND status = 'sent' AND substr(sent_at,1,10) = ?", m.patient_id, localDate(now)).n;
          if (sentToday >= maxPerDay(q)) { const nx = atVn(now, Number(w.from.slice(0, 2)), Number(w.from.slice(3, 5)), 1); db.run('UPDATE crm_outbox SET scheduled_at = ? WHERE id = ?', localIso(nx), m.id); out.deferred++; continue; }
        } else {   // tin chăm sóc: tôn trọng từ chối nhận / DNC ở mọi kênh, và tránh khung yên tĩnh (giờ Việt Nam)
          if (optedOut(m.patient_id, m.channel)) { cancel(m, 'hủy nhận tin'); continue; }
          if (pp && isDnc(pp)) { cancel(m, 'danh sách không liên hệ (DNC)'); continue; }
          if (inQuiet(now, quiet)) { db.run('UPDATE crm_outbox SET scheduled_at = ? WHERE id = ?', localIso(afterQuiet(now, quiet)), m.id); out.deferred++; continue; }
        }
        const tok = m.channel === 'zalo' ? X.zaloEnsure() : { ok: true };
        const res = tok.ok ? sendOut(m, now) : { ok: false, error: tok.error };
        if (res.retry && appTries.set(m.id, (appTries.get(m.id) || 0) + 1).get(m.id) < 3) { db.run('UPDATE crm_outbox SET scheduled_at = ?, error = ? WHERE id = ?', localIso(new Date(now.getTime() + 5 * 60e3)), String(res.error).slice(0, 200), m.id); out.deferred++; continue; }
        if (res.defer) { db.run('UPDATE crm_outbox SET scheduled_at = ?, error = ? WHERE id = ?', localIso(res.defer), String(res.error).slice(0, 200), m.id); out.deferred++; continue; }   // cổng SMS: 409 ngoài giờ / 429 quá giới hạn
        if (res.noApp) { cancel(m, res.error); queueFallback(m, now); continue; }   // chưa có app: chuyển kênh dự phòng (nếu chiến dịch có) hoặc hủy, ghi rõ lý do
        if (res.ok) { db.run("UPDATE crm_outbox SET status = 'sent', sent_at = ?, provider_id = ?, cost_vnd = ?, error = NULL WHERE id = ?", localIso(now), res.provider_id, X.costOf(m.channel), m.id); out.sent++; }
        else {
          db.run("UPDATE crm_outbox SET status = 'failed', error = ? WHERE id = ?", String(res.error).slice(0, 200), m.id); out.failed++;
          queueFallback(m, now);
        }
      }
      q.audit('dispatch', 'crm_outbox', null, out); return { ...out, adapter: smsGw()?.live() ? 'sms' : 'mock' };
    });    // Ô "Tin SMS tháng này" cho chủ / quản lý: số tin, số đoạn, đã nhận của riêng phòng khám này (từ cổng SMS). Không có nền tảng: trả rỗng.
    r.get('/api/crm/sms-usage', ['manager', 'owner'], (q) => {
      const gw = smsGw(), month = /^\d{4}-(0[1-9]|1[0-2])$/.test(String(q.query.month || '')) ? q.query.month : undefined;
      if (!gw) return { available: false, live: false, messages: 0, segments: 0, delivered: 0, failed: 0, mock: 0, billable_segments: 0 };
      return { available: true, live: gw.live(), ...gw.usage({ tenant: ctx.tenant?.code ?? ctx.platform?.code, month }) };
    });
    // Cho màn xem trước chiến dịch SMS: dòng từ chối nhận quảng cáo mà cổng sẽ thêm vào cuối tin (biến SMS_ADS_OPTOUT); chưa đặt thì gửi thật sẽ bị chặn.
    r.get('/api/crm/sms-info', CAMPAIGN_ROLES, () => {
      const gw = smsGw();
      if (!gw) return { gateway: false, live: false, ads_optout: null, ads_blocked: false, ad_max_chars: SMS_AD_MAX };
      const st = gw.status();
      return { gateway: true, live: gw.live(), ads_optout: st.ads_optout ?? null, ads_blocked: !!st.ads_blocked, ad_max_chars: SMS_AD_MAX };
    });
    r.get('/api/crm/outbox', CAMPAIGN_ROLES, (q) => {
      const sc = q.scope.sql('p.branch_id', 'patients');
      return db.all(`SELECT o.id, o.campaign_id, o.patient_id, p.full_name AS patient_name, o.channel, o.category, o.status, o.scheduled_at, o.sent_at, o.error, substr(o.body,1,120) AS body
        FROM crm_outbox o JOIN patients p ON p.id = o.patient_id WHERE (? IS NULL OR o.status = ?) AND (? IS NULL OR o.campaign_id = ?) AND ${sc.sql} ORDER BY o.id DESC LIMIT 300`,
        q.query.status ?? null, q.query.status ?? null, q.query.campaign_id ?? null, q.query.campaign_id ?? null, ...sc.params);
    });

    // ================= Phản hồi: khảo sát, khiếu nại =================
    const openComplaint = (pid) => !!db.get("SELECT 1 FROM crm_feedback WHERE kind = 'complaint' AND patient_id = ? AND status IN ('new','processing')", pid);
    r.post('/api/crm/surveys/send', CAMPAIGN_ROLES, (q) => {
      const v = db.get('SELECT * FROM visits WHERE id = ?', Number(q.body.visit_id)) || fail(404, 'Không thấy lượt khám');
      if (v.status !== 'done') fail(409, 'Chỉ gửi khảo sát sau khi lượt khám kết thúc');
      const p = getPatient(v.patient_id, q);
      const allow = !!(q.body.allow_open_complaint && q.user.roles.includes('manager'));
      const channel = q.body.channel === 'auto' || CHANNELS.includes(q.body.channel) ? q.body.channel : 'auto';   // auto: theo kênh thông báo của phòng khám (app trước, SMS nếu chưa có app)
      const res = X.queueSurvey(v, p, channel, { allowOpenComplaint: allow });
      if (!res.ok) fail(res.reason === 'no_contact' ? 400 : 409, { complaint_open: 'Khách đang có khiếu nại chưa xử lý xong; cần quản lý cho phép', no_contact: 'Khách không có thông tin liên lạc cho kênh này', duplicate: 'Đã gửi khảo sát cho lượt khám này', no_link: 'Chưa có địa chỉ công khai hợp lệ (cài đặt reception.public_url hoặc biến PUBLIC_URL) nên không gửi được SMS khảo sát. Hãy chọn kênh khác hoặc cấu hình địa chỉ' }[res.reason]);
      q.audit('survey_send', 'visit', v.id); return { ok: true };
    });
    const intIn = (v, lo, hi, what) => { if (!Number.isInteger(v) || v < lo || v > hi) fail(400, `${what} phải là số nguyên ${lo}-${hi}`); return v; };
    // Nhân viên nhập hộ kết quả khảo sát của một lượt khám (khách trả lời qua liên kết thì dùng POST /api/crm/survey/:token).
    r.post('/api/crm/feedback/survey', CAMPAIGN_ROLES, (q) => {
      const b = q.body, v = db.get('SELECT * FROM visits WHERE id = ?', Number(b.visit_id)) || fail(404, 'Không thấy lượt khám');
      getPatient(v.patient_id, q);
      const answers = { nps: intIn(b.nps, 0, 10, 'Điểm NPS'), comment: b.comment };
      for (const k of ['doctor', 'reception', 'wait', 'facility']) if (b.csat?.[k] != null) answers[k] = intIn(b.csat[k], 1, 5, `CSAT ${k}`);
      const res = X.saveSurvey({ visit: v, answers, userId: q.user.id });
      q.audit('create', 'crm_feedback', res.id, { kind: 'survey', nps: answers.nps }); return res;
    });    r.post('/api/crm/complaints', CAMPAIGN_ROLES, (q) => {
      const b = q.body, p = getPatient(b.patient_id, q);
      if (!String(b.comment || '').trim()) fail(400, 'Thiếu nội dung khiếu nại');
      const cat = COMPLAINT_CATEGORIES.includes(b.category) ? b.category : 'khác', sla = slaOf(q), now = new Date();
      const { id } = db.run("INSERT INTO crm_feedback(code, kind, patient_id, visit_id, comment, category, severity, assignee_id, due_first_response_at, due_resolve_at, created_by) VALUES (?, 'complaint',?,?,?,?,?,?,?,?,?)",
        'TMP' + crypto.randomUUID(), p.id, b.visit_id ?? null, b.comment, cat, ['low', 'medium', 'high'].includes(b.severity) ? b.severity : 'medium', b.assignee_id ?? null,
        new Date(now.getTime() + sla.first_response_hours * 3600e3).toISOString(), new Date(now.getTime() + sla.resolve_days * 86400e3).toISOString(), q.user.id);
      db.run('UPDATE crm_feedback SET code = ? WHERE id = ?', 'KN' + String(id).padStart(6, '0'), id);
      q.audit('create', 'crm_feedback', id, { kind: 'complaint', category: cat });
      return { id, code: 'KN' + String(id).padStart(6, '0') };
    });
    r.get('/api/crm/complaints', CAMPAIGN_ROLES, (q) => {
      const now = new Date().toISOString(), sc = q.scope.sql('p.branch_id', 'patients');
      return db.all(`SELECT f.*, p.full_name AS patient_name FROM crm_feedback f JOIN patients p ON p.id = f.patient_id WHERE f.kind = 'complaint' AND (? IS NULL OR f.status = ?) AND ${sc.sql} ORDER BY f.id DESC LIMIT 300`,
        q.query.status ?? null, q.query.status ?? null, ...sc.params).map(f => ({
        ...f, overdue_response: !f.first_response_at && f.status === 'new' && f.due_first_response_at < now,
        overdue_resolve: ['new', 'processing'].includes(f.status) && f.due_resolve_at < now }));
    });
    const NEXT = { new: ['processing', 'resolved'], processing: ['resolved'], resolved: ['closed', 'processing'], closed: [] };
    r.put('/api/crm/complaints/:id', CAMPAIGN_ROLES, (q) => {
      const f = db.get("SELECT * FROM crm_feedback WHERE id = ? AND kind = 'complaint'", Number(q.params.id)) || fail(404, 'Không thấy khiếu nại');
      const b = q.body;
      if (b.assignee_id !== undefined) db.run('UPDATE crm_feedback SET assignee_id = ? WHERE id = ?', b.assignee_id, f.id);
      if (b.first_response === true && !f.first_response_at) db.run('UPDATE crm_feedback SET first_response_at = ? WHERE id = ?', new Date().toISOString(), f.id);
      if (b.status && b.status !== f.status) {
        if (!NEXT[f.status].includes(b.status)) fail(409, `Không thể chuyển từ ${f.status} sang ${b.status}`);
        if (b.status === 'resolved' && !String(b.resolution || f.resolution || '').trim()) fail(400, 'Cần ghi biện pháp khắc phục/kết quả');
        db.run('UPDATE crm_feedback SET status = ?, closed_at = CASE WHEN ? = \'closed\' THEN ? ELSE closed_at END WHERE id = ?', b.status, b.status, new Date().toISOString(), f.id);
        if (!f.first_response_at) db.run('UPDATE crm_feedback SET first_response_at = ? WHERE id = ?', new Date().toISOString(), f.id);
      }
      if (b.resolution !== undefined) db.run('UPDATE crm_feedback SET resolution = ? WHERE id = ?', b.resolution, f.id);
      if (b.satisfaction_after !== undefined) db.run('UPDATE crm_feedback SET satisfaction_after = ? WHERE id = ?', intIn(b.satisfaction_after, 1, 5, 'Mức hài lòng sau xử lý'), f.id);
      q.audit('update', 'crm_feedback', f.id, { status: b.status }); return { ok: true };
    });
    r.post('/api/crm/complaints/escalate', ['manager'], (q) => {   // gọi định kỳ hoặc bằng tay: quá SLA thì leo thang (1 quản lý chi nhánh, 2 giám đốc)
      const nowD = new Date(), now = nowD.toISOString(), gap = new Date(nowD.getTime() - 24 * 3600e3).toISOString();
      const rows = db.all(`SELECT * FROM crm_feedback WHERE kind = 'complaint' AND status IN ('new','processing') AND escalated_level < 2
        AND ((first_response_at IS NULL AND due_first_response_at < ?) OR due_resolve_at < ?) AND (escalated_at IS NULL OR escalated_at < ?)`, now, now, gap);
      for (const f of rows) { db.run('UPDATE crm_feedback SET escalated_level = escalated_level + 1, escalated_at = ? WHERE id = ?', now, f.id); q.audit('escalate', 'crm_feedback', f.id, { level: f.escalated_level + 1 }); }
      return { escalated: rows.length };
    });
    r.get('/api/crm/tasks', CAMPAIGN_ROLES, (q) => {
      const now = localIso(), sc = q.scope.sql('p.branch_id', 'patients');
      return db.all(`SELECT t.*, p.full_name AS patient_name FROM crm_tasks t LEFT JOIN patients p ON p.id = t.patient_id WHERE t.status = 'open' AND (t.patient_id IS NULL OR ${sc.sql}) ORDER BY t.due_at LIMIT 200`, ...sc.params).map(t => ({ ...t, overdue: t.due_at < now }));
    });
    r.post('/api/crm/tasks/:id/done', CAMPAIGN_ROLES, (q) => {
      if (!db.run("UPDATE crm_tasks SET status = 'done' WHERE id = ?", Number(q.params.id)).changes) fail(404, 'Không thấy nhiệm vụ');
      q.audit('update', 'crm_task', q.params.id); return { ok: true };
    });
    r.get('/api/crm/feedback/summary', CAMPAIGN_ROLES, (q) => {
      const nps = (rows) => { const n = rows.length; if (!n) return { n: 0, nps: null }; const pro = rows.filter(x => x.nps >= 9).length, det = rows.filter(x => x.nps <= 6).length; return { n, nps: Math.round((pro - det) * 100 / n) }; };
      const sc = q.scope.sql('p.branch_id', 'patients');
      const surveys = db.all(`SELECT f.nps, f.csat, v.doctor_id FROM crm_feedback f JOIN patients p ON p.id = f.patient_id LEFT JOIN visits v ON v.id = f.visit_id WHERE f.kind = 'survey' AND ${sc.sql}`, ...sc.params);
      const byDoctor = {};
      for (const s of surveys) if (s.doctor_id) (byDoctor[s.doctor_id] ||= []).push(s);
      const csatAvg = {}, cnt = {};
      for (const s of surveys) for (const [k, v] of Object.entries(JSON.parse(s.csat || '{}'))) { csatAvg[k] = (csatAvg[k] || 0) + v; cnt[k] = (cnt[k] || 0) + 1; }
      for (const k of Object.keys(csatAvg)) csatAvg[k] = Math.round(csatAvg[k] / cnt[k] * 10) / 10;
      return {
        overall: nps(surveys), csat_avg: csatAvg,
        by_doctor: Object.entries(byDoctor).map(([id, rows]) => ({ doctor_id: Number(id), name: db.get('SELECT full_name FROM users WHERE id = ?', Number(id))?.full_name, ...nps(rows) })),
        complaints_by_category: db.all(`SELECT f.category, COUNT(*) AS n FROM crm_feedback f JOIN patients p ON p.id = f.patient_id WHERE f.kind = 'complaint' AND ${sc.sql} GROUP BY f.category`, ...sc.params),
      };
    });

    X = ext.routes(r, ctx, { STAFF, CAMPAIGN_ROLES, localDate, localIso, addDays, getPatient, balance, tableExists, CHANNELS, normPhone, optedOut, optOut, queryCustomers, maskPhone, isDnc, windowOf, adPrefix, nextWindow, smsGw, setting, clinicName, SOURCES, OPTOUT_HINT });
    wallet.routes(r, ctx, { STAFF, getPatient, tableExists, localDate, addDays, balance }, X.voucherKit);   // ví voucher của người bệnh (app) và đổi điểm lấy voucher
    referral.routes(r, ctx, { STAFF, getPatient, tableExists, localDate, addDays });   // người giới thiệu (chỉ khách hàng, không cho bác sĩ / nhân viên)
  },
};
