// Mô-đun nền tảng "marketing" (Đợt 6, nhóm PM; mở rộng Đợt 9): trang web phần mềm /phan-mem (giới thiệu, tính năng, giải pháp, hỏi đáp, bảng giá,
// bài viết, dùng thử, bảo mật, điều khoản; nội dung ở marketing/*, bài viết do blog.js),
// API công khai (gói đang bán, thông tin đơn vị, đăng ký dùng thử) và API admin hệ thống xử lý đăng ký. Xem docs/modules/marketing.md.
// Bảng ở data/platform.db, tiền tố mk_. SĐT, email, họ tên, lời nhắn mã hóa bằng khóa chủ (pctx.PC).
const runtime = require('../../core/runtime');
const { rateLimiter } = require('../../core/app');
const { ipBucket } = require('../../core/ipbucket');
const legalFile = require('../../core/legal');
// Khóa pháp lý platform.* (xem docs/legal-keys/wave6_marketing.json); thiếu thì dùng mặc định.
const LG = (k, d) => { try { const v = legalFile.get().platform?.[k]; return v === undefined || v === null ? d : v; } catch { return d; } };

const STATUSES = { new: 'Mới', contacted: 'Đã liên hệ', created: 'Đã tạo phòng khám', rejected: 'Từ chối' };
const SETTABLE = ['new', 'contacted', 'rejected'];   // 'created' chỉ đặt qua tạo phòng khám dùng thử
const PHONE_RE = /^0(3|5|7|8|9)\d{8}$/;               // di động Việt Nam 10 số
// Phần trước @ chỉ chữ, số, . _ + - (không ? & = để liên kết mailto: không mang sẵn tiêu đề / nội dung thư)
const EMAIL_RE = /^[A-Za-z0-9._+-]{1,64}@[A-Za-z0-9.-]{1,190}\.[A-Za-z]{2,}$/;
const { createPages } = require('./marketing/pages');
const UPDATING = 'Đang cập nhật';

function migrate(pdb) {
  pdb.exec(`
  CREATE TABLE IF NOT EXISTS mk_trials(
    id INTEGER PRIMARY KEY, status TEXT NOT NULL DEFAULT 'new',
    full_name_enc TEXT NOT NULL, clinic_name TEXT NOT NULL, phone_enc TEXT NOT NULL, phone_hash TEXT NOT NULL, email_enc TEXT NOT NULL,
    province TEXT NOT NULL, branches INTEGER NOT NULL DEFAULT 1, message_enc TEXT,
    consent_version TEXT NOT NULL, consent_at TEXT NOT NULL, ip_hash TEXT,
    note TEXT, tenant_code TEXT, handled_by TEXT, handled_at TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
  CREATE INDEX IF NOT EXISTS mk_trials_phone ON mk_trials(phone_hash, created_at);
  CREATE INDEX IF NOT EXISTS mk_trials_status ON mk_trials(status, created_at);
  `);
  // Cột thêm sau: 1 = SĐT đã xác minh bằng mã SMS lúc đăng ký (ALTER an toàn khi chạy lại)
  if (!pdb.all('PRAGMA table_info(mk_trials)').some((c) => c.name === 'phone_verified')) pdb.exec('ALTER TABLE mk_trials ADD COLUMN phone_verified INTEGER NOT NULL DEFAULT 0');
}

function routes(pr, pctx) {
  const { pdb, fail, audit, tenants, PC, planOf, FEATURES } = pctx;
  const iso = () => new Date().toISOString();
  const consentVersion = () => String(LG('trial_consent_version', '2026-12-ban-nhap-1'));
  const retentionDays = () => { const n = Number(LG('trial_retention_days', 90)); return Number.isInteger(n) && n >= 1 ? n : 90; };
  const dedupeHours = () => { const n = Number(LG('trial_dedupe_hours', 24)); return Number.isFinite(n) && n > 0 ? n : 24; };
  const ipMax = () => { const n = Number(LG('trial_ip_max_per_hour', 8)); return Number.isInteger(n) && n >= 1 ? n : 8; };
  const dailyMax = () => { const n = Number(LG('trial_daily_max', 200)); return Number.isInteger(n) && n >= 1 ? n : 200; };
// Không có mã SMS xác nhận (SMS còn mô phỏng): trần nhỏ hơn, vài IP không làm đầy hàng đợi được (rà soát Đợt 9, A-5).
const dailyMaxNoOtp = () => { const n = Number(LG('trial_daily_max_no_otp', 30)); return Math.min(dailyMax(), Number.isInteger(n) && n >= 1 ? n : 30); };
  // Bắt buộc mã SMS khi cổng SMS chạy thật, hoặc TRIAL_REQUIRE_OTP=1 (để thử với mô phỏng). Cổng đọc lúc dùng vì mô-đun sms có thể nạp sau.
  const smsGate = () => pctx.services.sms;
  const otpRequired = () => !!(smsGate()?.live() || process.env.TRIAL_REQUIRE_OTP === '1');
  const enc = (v) => (v == null || v === '' ? null : PC.encrypt(String(v)));
  const dec = (v) => { try { return v ? PC.decrypt(v) : ''; } catch { return ''; } };
  const normPhone = (s) => { let p = String(s ?? '').replace(/[\s.\-()]/g, ''); if (p.startsWith('+84')) p = '0' + p.slice(3); else if (p.startsWith('84') && p.length === 11) p = '0' + p.slice(2); return p; };
  const text = (v, field, label, { min = 0, max, required = true } = {}) => {
    const s = String(v ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim();
    if (!s && !required) return '';
    if (typeof v !== 'string' && v != null) fail(400, `${label} không hợp lệ`, { field });
    if (s.length < Math.max(min, 1)) fail(400, `Vui lòng nhập ${label.toLowerCase()}`, { field });
    if (s.length > max) fail(400, `${label} quá dài (tối đa ${max} ký tự)`, { field });
    return s;
  };

  // ---------- Trang web /phan-mem/* (SEO) ----------
  // Thông tin đơn vị: ưu tiên dịch vụ cấu hình công ty (pctx.services.company.get(), nhóm CH, có thể chưa có), thiếu thì khóa pháp lý platform.company_*.
  // Giá trị rỗng = null (nơi dùng tự ghi "Đang cập nhật").
  const companyInfo = () => {
    let s = null;
    try { s = pctx.services.company?.get?.() || null; } catch { s = null; }
    const pick = (k, ...alt) => {
      for (const n of [k, ...alt]) { const v = s && typeof s[n] === 'string' ? s[n].trim() : ''; if (v && v !== UPDATING) return v; }
      const v = String(LG('company_' + k, '') ?? '').trim();
      return v || null;
    };
    return { name: pick('name'), tax_code: pick('tax_code', 'taxCode', 'mst'), address: pick('address'), phone: pick('phone'), email: pick('email'), ecommerce_notice: pick('ecommerce_notice') };
  };
  const publicPlans = () => {
    const rows = pdb.all("SELECT * FROM plans WHERE active = 1 AND code <> 'trial' ORDER BY sort, code");
    const trial = planOf('trial');
    return {
      plans: rows.map((p) => {
        const f = JSON.parse(p.features || '[]');
        return { code: p.code, name: p.name, price_month: p.price_month, price_year: p.price_year, max_regions: p.max_regions, max_users: p.max_users, max_partners: p.max_partners,
          features: f.filter((k) => FEATURES[k]).map((k) => ({ key: k, label: FEATURES[k] })) };
      }),
      trial: trial?.active ? { name: trial.name, max_regions: trial.max_regions, max_users: trial.max_users, max_partners: trial.max_partners } : null,
      trial_days: 30,
    };
  };
  const pages = createPages({ publicPlans, company: companyInfo, blog: () => pctx.services.blog, consentVersion, retentionDays });
  pctx.site.register('software', { meta: pages.meta, urls: pages.urls });

  // ---------- API công khai ----------
  // Gói đang bán (không gồm gói dùng thử: dùng thử có trang riêng), kèm nhãn tính năng tiếng Việt.
  pr.get('/api/platform/public/plans', pr.PUBLIC, () => publicPlans());
  // Nội dung trang tính năng, giải pháp, hỏi đáp cho giao diện (cùng nguồn với trang dựng sẵn; HTML đã qua core/md.js)
  pr.get('/api/platform/public/software/features', pr.PUBLIC, () => pages.api.features());
  pr.get('/api/platform/public/software/features/:slug', pr.PUBLIC, (q) => pages.api.feature(q.params.slug) || fail(404, 'Không thấy nhóm tính năng'));
  pr.get('/api/platform/public/software/solutions', pr.PUBLIC, () => pages.api.solutions());
  pr.get('/api/platform/public/software/solutions/:slug', pr.PUBLIC, (q) => pages.api.solution(q.params.slug) || fail(404, 'Không thấy giải pháp'));
  pr.get('/api/platform/public/software/faq', pr.PUBLIC, () => pages.api.faq());

  // Thông tin đơn vị cho chân trang (khóa pháp lý platform.company_*). Thiếu thì "Đang cập nhật": cần thông tin doanh nghiệp thật.
  pr.get('/api/platform/public/company', pr.PUBLIC, () => {
    const f = companyInfo();
    return { ...Object.fromEntries(Object.entries(f).map(([k, v]) => [k, v || UPDATING])), complete: Object.values(f).every(Boolean), consent_version: consentVersion(), retention_days: retentionDays(), otp_required: otpRequired() };
  });

  // Đăng ký dùng thử. Thứ tự: bẫy bot -> giới hạn IP (đếm lần hợp lệ) -> dữ liệu -> đồng ý -> trùng SĐT 24 giờ.
  const ipRl = rateLimiter({ windowMs: 3600e3 });
  // Gửi mã xác nhận SMS tới SĐT đăng ký (mẫu otp_trial). Giới hạn theo IP ở đây; giới hạn theo số và theo ngày do cổng SMS lo.
  const otpIpRl = rateLimiter({ windowMs: 3600e3 });
  pr.post('/api/platform/public/trial/otp', pr.PUBLIC, (q) => {
    const phone = normPhone(q.body.phone);
    if (!PHONE_RE.test(phone)) fail(400, 'Số điện thoại không đúng. Nhập số di động 10 số, ví dụ 0901234567.', { field: 'phone' });
    const sms = smsGate();
    if (!sms) fail(503, 'Chưa có cổng SMS. Vui lòng liên hệ trực tiếp với chúng tôi.');
    const rk = 'trialotp:' + (ipBucket(q.ip) || '?');   // IPv6 gộp /64 (rà soát Đợt 9, A-3)
    if (otpIpRl.count(rk) >= 10) fail(429, 'Bạn yêu cầu mã quá nhiều lần. Vui lòng thử lại sau một giờ.');
    otpIpRl.note(rk);
    return sms.otp.send({ phone, purpose: 'trial', ip: q.ip, template: 'otp_trial' });
  }, { csrf: true });
  pr.post('/api/platform/public/trial', pr.PUBLIC, (q) => {
    const b = q.body;
    if (b.website != null && String(b.website) !== '') fail(400, 'Yêu cầu không hợp lệ');
    const rk = 'trial:' + (ipBucket(q.ip) || '?');
    if (ipRl.count(rk) >= ipMax()) fail(429, 'Bạn gửi đăng ký quá nhiều lần. Vui lòng thử lại sau một giờ hoặc liên hệ trực tiếp với chúng tôi.');
    const full_name = text(b.full_name, 'full_name', 'Họ tên', { min: 2, max: 100 });
    const clinic_name = text(b.clinic_name, 'clinic_name', 'Tên phòng khám', { min: 2, max: 150 });
    const phone = normPhone(b.phone);
    if (!PHONE_RE.test(phone)) fail(400, 'Số điện thoại không đúng. Nhập số di động 10 số, ví dụ 0901234567.', { field: 'phone' });
    const email = text(b.email, 'email', 'Email', { max: 254 }).toLowerCase();
    if (!EMAIL_RE.test(email)) fail(400, 'Email không đúng định dạng.', { field: 'email' });
    const province = text(b.province, 'province', 'Tỉnh/thành', { min: 2, max: 60 });
    const branches = b.branches == null || b.branches === '' ? 1 : Number(b.branches);
    if (!Number.isInteger(branches) || branches < 1 || branches > 500) fail(400, 'Số cơ sở phải là số nguyên từ 1 đến 500.', { field: 'branches' });
    const message = text(b.message, 'message', 'Lời nhắn', { max: 1000, required: false });
    if (b.consent !== true) fail(400, 'Bạn cần đồng ý cho chúng tôi xử lý thông tin để liên hệ.', { field: 'consent' });
    if (String(b.consent_version ?? '') !== consentVersion()) fail(400, 'Nội dung chính sách đã thay đổi. Vui lòng tải lại trang và đọc lại trước khi đồng ý.', { field: 'consent' });

    // Trần chung cho cả hệ thống (nhiều IP / IPv6 đổi liên tục không làm đầy bảng): mặc định 200 đăng ký mỗi 24 giờ.
    // Kiểm TRƯỚC khi dùng mã SMS để hết trần thì mã không bị dùng mất. (Trùng SĐT vẫn kiểm SAU mã: không thành chỗ dò số đã đăng ký.)
    if (pdb.get('SELECT COUNT(*) n FROM mk_trials WHERE created_at >= ?', new Date(Date.now() - 864e5).toISOString()).n >= (otpRequired() ? dailyMax() : dailyMaxNoOtp()))
      fail(429, 'Hôm nay chúng tôi nhận quá nhiều đăng ký. Vui lòng thử lại sau hoặc liên hệ trực tiếp với chúng tôi.');
    // Mã SMS: kiểm sau khi dữ liệu hợp lệ (nhập sai ô khác không làm cháy mã), trước khi lưu. Có gửi mã thì kiểm cả khi không bắt buộc.
    let verified = 0;
    const otp = String(b.otp ?? '').trim();
    if (otpRequired() && !otp) fail(400, 'Vui lòng nhập mã xác nhận gửi về điện thoại của bạn.', { field: 'otp' });
    if (otp) { smsGate()?.otp.verify({ phone, purpose: 'trial', code: otp }) ?? fail(503, 'Chưa có cổng SMS.'); verified = 1; }
    ipRl.note(rk);   // chỉ tính lần gửi hợp lệ: nhập sai không làm mất lượt
    const ph = PC.phoneHash(phone), since = new Date(Date.now() - dedupeHours() * 3600e3).toISOString();
    // Trùng SĐT trong 24 giờ: không tạo thêm bản ghi, trả cùng kết quả như thành công (không lộ SĐT đã đăng ký).
    if (pdb.get('SELECT 1 FROM mk_trials WHERE phone_hash = ? AND created_at >= ?', ph, since)) return { ok: true };
    const t = iso();
    const id = pdb.run(`INSERT INTO mk_trials(status, full_name_enc, clinic_name, phone_enc, phone_hash, email_enc, province, branches, message_enc, consent_version, consent_at, ip_hash, phone_verified, created_at, updated_at)
      VALUES ('new',?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, enc(full_name), clinic_name, enc(phone), ph, enc(email), province, branches, enc(message), consentVersion(), t, PC.blindHash('ip:' + (q.ip || '')), verified, t, t).id;
    audit(null, q.ip, 'trial_submit', null, { id });
    return { ok: true };
  }, { csrf: true });   // chỉ nhận từ trang của mình (header X-Requested-With), không nhận biểu mẫu gửi chéo từ trang khác

  // ---------- API admin hệ thống ----------
  const out = (r) => ({ id: r.id, status: r.status, status_label: STATUSES[r.status] || r.status, full_name: dec(r.full_name_enc), clinic_name: r.clinic_name, phone: dec(r.phone_enc), phone_verified: !!r.phone_verified, email: dec(r.email_enc),
    province: r.province, branches: r.branches, message: dec(r.message_enc), consent_version: r.consent_version, consent_at: r.consent_at, note: r.note, tenant_code: r.tenant_code,
    handled_by: r.handled_by, handled_at: r.handled_at, created_at: r.created_at, expires_at: r.status === 'created' ? null : new Date(Date.parse(r.created_at) + retentionDays() * 864e5).toISOString() });
  const rowOf = (id) => pdb.get('SELECT * FROM mk_trials WHERE id = ?', Number(id)) || fail(404, 'Không thấy đăng ký');

  pr.get('/api/platform/trials', 'sysadmin', (q) => {
    const st = q.query.status;
    if (st && !STATUSES[st]) fail(400, 'Trạng thái không hợp lệ', { field: 'status' });
    const rows = pdb.all(`SELECT * FROM mk_trials ${st ? 'WHERE status = ?' : ''} ORDER BY id DESC LIMIT 500`, ...(st ? [st] : []));
    const counts = Object.fromEntries(Object.keys(STATUSES).map((k) => [k, 0]));
    for (const c of pdb.all('SELECT status, COUNT(*) n FROM mk_trials GROUP BY status')) counts[c.status] = c.n;
    return { items: rows.map(out), counts, statuses: STATUSES, retention_days: retentionDays() };
  });
  pr.put('/api/platform/trials/:id', 'sysadmin', (q) => {
    const r = rowOf(q.params.id), b = q.body, set = {};
    if (b.status !== undefined) {
      if (!SETTABLE.includes(b.status)) fail(400, 'Trạng thái phải là new, contacted hoặc rejected. "Đã tạo" chỉ đặt khi tạo phòng khám dùng thử.', { field: 'status' });
      if (r.status === 'created') fail(409, 'Đăng ký đã chuyển thành phòng khám, không đổi trạng thái được');
      set.status = b.status;
    }
    if (b.note !== undefined) { if (typeof b.note !== 'string' || b.note.length > 1000) fail(400, 'Ghi chú tối đa 1000 ký tự', { field: 'note' }); set.note = b.note.trim() || null; }
    const ks = Object.keys(set);
    if (!ks.length) fail(400, 'Không có gì để cập nhật');
    pdb.run(`UPDATE mk_trials SET ${ks.map((k) => k + ' = ?').join(', ')}, handled_by = ?, handled_at = ?, updated_at = ? WHERE id = ?`, ...ks.map((k) => set[k]), q.admin.username, iso(), iso(), r.id);
    audit(q.admin, q.ip, 'trial_update', r.tenant_code, { id: r.id, ...set, note: set.note === undefined ? undefined : '(đã sửa)' });
    return out(rowOf(r.id));
  });
  // Tạo phòng khám dùng thử từ đăng ký: mật khẩu tạm của chủ chỉ trả một lần, giống tạo phòng khám thường.
  pr.post('/api/platform/trials/:id/create-tenant', 'sysadmin', (q) => {
    const r = rowOf(q.params.id);
    if (r.status === 'created') fail(409, 'Đăng ký này đã tạo phòng khám ' + r.tenant_code);
    const b = q.body;
    const res = tenants.createTenant({ code: b.code, name: r.clinic_name, plan_code: 'trial', owner_username: b.owner_username || 'chu_pk', owner_full_name: dec(r.full_name_enc),
      contact_name: dec(r.full_name_enc), contact_email: dec(r.email_enc), contact_phone: dec(r.phone_enc), note: `Từ đăng ký dùng thử #${r.id}` }, q.admin, q.ip);
    // Đã thành khách: thông tin liên hệ chuyển sang hồ sơ phòng khám (tenants.contact_*), đăng ký không giữ thêm bản nào nữa
    // (chỉ còn tên phòng khám, mã phòng khám, phiên bản + thời điểm đồng ý làm bằng chứng).
    pdb.run(`UPDATE mk_trials SET status = 'created', tenant_code = ?, full_name_enc = '', phone_enc = '', phone_hash = '', email_enc = '', message_enc = NULL,
      ip_hash = NULL, handled_by = ?, handled_at = ?, updated_at = ? WHERE id = ?`, res.code, q.admin.username, iso(), iso(), r.id);
    audit(q.admin, q.ip, 'trial_create_tenant', res.code, { id: r.id });
    return res;
  });
  pr.del('/api/platform/trials/:id', 'sysadmin', (q) => {
    const r = rowOf(q.params.id);
    pdb.run('DELETE FROM mk_trials WHERE id = ?', r.id);
    audit(q.admin, q.ip, 'trial_delete', r.tenant_code, { id: r.id, status: r.status });
    return { ok: true };
  });

  // Xóa đăng ký không thành khách (trạng thái khác 'created') sau retention_days kể từ lúc gửi. Chạy mỗi giờ; admin chạy tay được.
  function purge(now = Date.now()) {
    const cutoff = new Date(now - retentionDays() * 864e5).toISOString();
    const n = pdb.run("DELETE FROM mk_trials WHERE status <> 'created' AND created_at < ?", cutoff).changes;
    if (n) audit(null, null, 'trial_purge', null, { deleted: n, retention_days: retentionDays() });
    return n;
  }
  pr.post('/api/platform/trials/purge', 'sysadmin', (q) => {
    const n = purge();
    return { deleted: n };
  });
  const tick = runtime.leaderOnly(() => { try { purge(); } catch { /* CSDL đã đóng: thử lại ở lần sau */ } });
  setTimeout(tick, 90e3).unref(); setInterval(tick, 3600e3).unref();
}

module.exports = { name: 'marketing', migrate, routes };
