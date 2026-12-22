// Mô-đun nền tảng "patient_link" (nhóm LK, Đợt 3): liên kết hồ sơ người của tài khoản app với hồ sơ bệnh nhân ở từng phòng khám,
// "Mã của tôi", yêu cầu liên kết từ nhân viên, hồ sơ nhận bằng QR, xuất/xóa dữ liệu tài khoản.
// Hợp đồng: docs/WAVE3_BRIEF.md mục 5.1 và 6.1; mô tả: docs/modules/pa_link.md, docs/wave3/LK.md.
//
// BA CÁCH LIÊN KẾT (mọi cách đều ghi pa_links + pa_audit + thông báo cho bệnh nhân):
//   A. claim   : bệnh nhân tự nhận bằng mã/QR in ở phòng khám + OTP gửi tới SĐT phòng khám đang lưu + ngày sinh (mức M0)
//   B. staff   : nhân viên gửi yêu cầu theo "Mã của tôi" hoặc SĐT; bệnh nhân bấm đồng ý trên app (M1 nếu đã đối chiếu giấy tờ)
//   C. booking : links.fromBooking do module DK gọi lúc check-in lịch đặt từ app
// An toàn: patient_id KHÔNG BAO GIỜ nhận từ trình duyệt bệnh nhân; mọi cột nhạy cảm mã hóa bằng khóa chủ (PC); mã chỉ lưu băm.
const crypto = require('node:crypto');
const legalFile = require('../../core/legal');
const { rateLimiter } = require('../../core/app');
const { ipBucket } = require('../../core/ipbucket');

const LG = (k, d) => { try { const v = legalFile.get().patient_app_link?.[k]; return v === undefined || v === null ? d : v; } catch { return d; } };
const MY_CODE_MIN = () => Number(LG('my_code_minutes', 10));            // hạn "Mã của tôi"
const REQUEST_MIN = () => Number(LG('staff_request_minutes', 30));      // hạn yêu cầu nhân viên gửi
const CLAIM_MIN = () => Number(LG('claim_session_minutes', 15));        // hạn một phiên nhận hồ sơ
const CLAIM_MAX = () => Number(LG('claim_max_attempts', 5));            // số lần nhập sai trước khi hủy mã
const PENDING_CAP = () => Number(LG('request_pending_cap', 3));         // số yêu cầu chờ tối đa từ một phòng khám tới một tài khoản
const AL = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';                           // không có I, O, 0, 1
const METHOD_LABEL = { claim: 'Tự nhận bằng mã', staff: 'Nhân viên đồng bộ', booking: 'Từ lịch đặt trên app' };

function migrate(pdb) {
  pdb.exec(`
  -- "Mã của tôi": mã 6 ký tự bệnh nhân đưa cho nhân viên. Lưu băm (tra cứu) + bản mã hóa (để app hiện lại cùng mã trong hạn).
  CREATE TABLE IF NOT EXISTS pa_link_codes(
    id INTEGER PRIMARY KEY, profile_id INTEGER NOT NULL REFERENCES pa_profiles(id), code_hash TEXT NOT NULL UNIQUE, code_enc TEXT NOT NULL,
    created_at TEXT NOT NULL, expires_at TEXT NOT NULL, used_at TEXT);
  CREATE INDEX IF NOT EXISTS ix_pa_link_codes_profile ON pa_link_codes(profile_id, id);
  -- Yêu cầu liên kết do nhân viên gửi, chờ bệnh nhân đồng ý trên app.
  CREATE TABLE IF NOT EXISTS pa_link_requests(
    id INTEGER PRIMARY KEY, tenant_code TEXT NOT NULL, kind TEXT NOT NULL,          -- code | phone
    account_id INTEGER NOT NULL, profile_id INTEGER,                                 -- yêu cầu theo SĐT: bệnh nhân chọn hồ sơ khi đồng ý
    patient_id INTEGER NOT NULL, patient_code TEXT, patient_name_enc TEXT, patient_dob_enc TEXT,
    id_checked INTEGER NOT NULL DEFAULT 0, staff_id INTEGER, staff_name TEXT,
    status TEXT NOT NULL DEFAULT 'pending',                                          -- pending | approved | rejected | expired | cancelled
    created_at TEXT NOT NULL, expires_at TEXT NOT NULL, decided_at TEXT, link_id INTEGER);
  CREATE INDEX IF NOT EXISTS ix_pa_link_req_acc ON pa_link_requests(account_id, status);
  CREATE INDEX IF NOT EXISTS ix_pa_link_req_tenant ON pa_link_requests(tenant_code, patient_id, status);
  -- Phiên nhận hồ sơ cách A (đếm lần thử).
  CREATE TABLE IF NOT EXISTS pa_claims(
    id INTEGER PRIMARY KEY, tenant_code TEXT NOT NULL, token_id INTEGER NOT NULL, patient_id INTEGER NOT NULL,
    account_id INTEGER NOT NULL, profile_id INTEGER NOT NULL, need_otp INTEGER NOT NULL DEFAULT 1, phone_hash TEXT,
    attempts INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'open',      -- open | done | cancelled | locked
    created_at TEXT NOT NULL, expires_at TEXT NOT NULL);
  CREATE INDEX IF NOT EXISTS ix_pa_claims_acc ON pa_claims(account_id, status);
  -- Yêu cầu của chủ thể dữ liệu: xuất / xóa tài khoản.
  CREATE TABLE IF NOT EXISTS pa_dsr(
    id INTEGER PRIMARY KEY, account_id INTEGER NOT NULL, kind TEXT NOT NULL,       -- export | delete
    status TEXT NOT NULL DEFAULT 'done', created_at TEXT NOT NULL, done_at TEXT, detail TEXT);
  CREATE INDEX IF NOT EXISTS ix_pa_dsr_acc ON pa_dsr(account_id, id);
  `);
}

function routes(pr, pctx) {
  const { pdb, fail, PC, tenants } = pctx;
  const P = pctx.patient;
  const now = () => new Date().toISOString();
  const later = (ms) => new Date(Date.now() + ms).toISOString();
  const ipRl = rateLimiter({ windowMs: 3600e3 });
  const rnd = (n) => Array.from({ length: n }, () => AL[crypto.randomInt(AL.length)]).join('');

  // ---------- Tiện ích ----------
  const normDob = (s) => {
    const v = String(s ?? '').trim();
    let m = /^(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{4})$/.exec(v);
    const iso = m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : v;
    if (/^\d{4}$/.test(iso)) return +iso >= 1900 && +iso <= new Date().getFullYear() ? iso : null;
    if (!/^\d{4}-\d{2}-\d{2}/.test(iso)) return null;
    const d = iso.slice(0, 10), t = Date.parse(d + 'T00:00:00Z');
    return !isNaN(t) && new Date(t).toISOString().slice(0, 10) === d ? d : null;
  };
  // Người nhập (given) khớp ngày sinh phòng khám lưu (stored)? Phòng khám chỉ có năm: khớp năm. Có đủ ngày: phải nhập đủ ngày.
  const dobMatch = (given, stored) => {
    const g = normDob(given), s = normDob(stored);
    if (!g || !s) return false;
    if (s.length === 4) return g.slice(0, 4) === s;
    return g.length === 10 && g === s;
  };
  // Hai nguồn (hồ sơ app, hồ sơ phòng khám) có vẻ cùng một người? Thiếu dữ liệu = không xác minh được = không khớp.
  const dobCompat = (a, b) => {
    const x = normDob(a), y = normDob(b);
    if (!x || !y) return false;
    return x.length === 4 || y.length === 4 ? x.slice(0, 4) === y.slice(0, 4) : x === y;
  };
  // "Nguyễn Văn An" -> "Ng*** V** A*"
  const maskName = (s) => String(s ?? '').trim().split(/\s+/).filter(Boolean).map((w) => {
    const a = Array.from(w), keep = a.length > 3 ? 2 : 1;
    return a.slice(0, keep).join('') + '*'.repeat(Math.min(a.length - keep, 3));
  }).join(' ') || '***';
  const hintOf = (name, dob) => maskName(name) + (dob ? ' · ' + String(dob).slice(0, 4) : '');
  const profileHint = (profileId) => { const p = P.profile(profileId); return p ? hintOf(p.full_name, p.dob) : null; };
  const audit = (action, detail, accountId, tenantCode, q) => P.audit(q || { ip: null }, action, detail, accountId, tenantCode);
  const tenantCodeOf = (c) => String(c || '').trim().toUpperCase();
  const must = (c, msg = 'Không thấy phòng khám') => { const code = tenantCodeOf(c); const cl = P.clinic(code); if (!cl) fail(404, msg); return cl; };
  const expireOld = () => {
    pdb.run("UPDATE pa_link_requests SET status = 'expired' WHERE status = 'pending' AND expires_at <= ?", now());
    pdb.run("UPDATE pa_claims SET status = 'cancelled' WHERE status = 'open' AND expires_at <= ?", now());
  };
  // Ghi chú best-effort vào nhật ký phòng khám (không làm hỏng luồng chính).
  const clinicNote = (code, payload) => { try { tenants.call(code, (s) => s.pa_link?.noteLink?.(payload)); } catch { /* phòng khám tắt app / lỗi: bỏ qua */ } };
  const activeLinkOfPatient = (tenantCode, patientId) => pdb.get("SELECT id, profile_id FROM pa_links WHERE tenant_code = ? AND patient_id = ? AND status = 'active'", tenantCode, patientId);
  const activeLinkOfProfile = (tenantCode, profileId) => pdb.get("SELECT id, patient_id FROM pa_links WHERE tenant_code = ? AND profile_id = ? AND status = 'active'", tenantCode, profileId);
  const ALREADY = 'Hồ sơ phòng khám này đã liên kết với một tài khoản app. Vui lòng liên hệ phòng khám để được kiểm tra.';
  const PROFILE_HAS = 'Hồ sơ người này đã liên kết với một hồ sơ khác ở phòng khám. Hủy liên kết cũ trước khi liên kết hồ sơ mới.';

  function createLink({ profileId, tenantCode, patientId, patientCode, method, level, byUser, byName }) {
    try {
      return pdb.run('INSERT INTO pa_links(profile_id, tenant_code, patient_id, patient_code, method, level, status, linked_by_user, linked_by_name, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)',
        profileId, tenantCode, patientId, patientCode ?? null, method, level, 'active', byUser ?? null, byName ?? null, now()).id;
    } catch (e) { if (/UNIQUE/.test(e.message)) fail(409, ALREADY); throw e; }
  }
  const accountOfProfile = (profileId) => pdb.get('SELECT account_id FROM pa_profiles WHERE id = ? AND deleted_at IS NULL', Number(profileId))?.account_id ?? null;
  const patientArg = (p) => {
    if (!p || !Number(p.id)) fail(400, 'Thiếu hồ sơ bệnh nhân', { field: 'patient' });
    return { id: Number(p.id), code: p.code ?? null, full_name: String(p.full_name ?? ''), dob: p.dob ?? null };
  };
  const staffArg = (s) => ({ id: s?.id ?? null, name: String(s?.name ?? s?.full_name ?? 'Nhân viên').slice(0, 100) });
  const clinicName = (code) => tenants.rowOf(code)?.name ?? code;

  // ---------- "Mã của tôi" (cách B) ----------
  const codeHash = (c) => PC.blindHash('lkcode:' + c);
  const cleanMyCode = (s) => String(s ?? '').toUpperCase().replace(/^PALINK:/, '').replace(/[^A-Z0-9]/g, '');
  function myCode(profileId) {
    const t = now();
    const cur = pdb.get('SELECT * FROM pa_link_codes WHERE profile_id = ? AND used_at IS NULL AND expires_at > ? ORDER BY id DESC LIMIT 1', profileId, later(120e3));
    if (cur) return { code: PC.decrypt(cur.code_enc), expires_at: cur.expires_at };
    pdb.run('UPDATE pa_link_codes SET used_at = ? WHERE profile_id = ? AND used_at IS NULL', t, profileId);   // mã cũ không dùng nữa
    const acc = accountOfProfile(profileId);
    const day = pdb.get('SELECT COUNT(*) n FROM pa_link_codes c JOIN pa_profiles p ON p.id = c.profile_id WHERE p.account_id = ? AND c.created_at > ?', acc, later(-864e5)).n;
    if (day >= 40) fail(429, 'Đã tạo quá nhiều mã hôm nay. Thử lại vào ngày mai.');
    for (let i = 0; i < 8; i++) {
      const code = rnd(6), exp = later(MY_CODE_MIN() * 60e3);
      try { pdb.run('INSERT INTO pa_link_codes(profile_id, code_hash, code_enc, created_at, expires_at) VALUES (?,?,?,?,?)', profileId, codeHash(code), PC.encrypt(code), t, exp); return { code, expires_at: exp }; }
      catch (e) { if (!/UNIQUE/.test(e.message)) throw e; }
    }
    fail(500, 'Không tạo được mã, thử lại');
  }
  // Đếm lần nhân viên gõ sai mã (chống dò mã): 10 lần / 10 phút / phòng khám.
  const codeFails = (tenantCode) => pdb.get("SELECT COUNT(*) n FROM pa_audit WHERE action = 'link_code_fail' AND tenant_code = ? AND at > ?", tenantCode, later(-600e3).replace('T', ' ').slice(0, 19)).n;

  // ---------- Dịch vụ cho module phòng khám (pctx.services.patients.links) ----------
  const links = {
    // Trạng thái liên kết của một hồ sơ bệnh nhân phòng khám.
    statusFor({ tenantCode, patientId } = {}) {
      expireOld();
      const code = tenantCodeOf(tenantCode), act = P.links({ tenantCode: code, patientId: Number(patientId) });
      const pend = pdb.all("SELECT id, kind, status, created_at, expires_at FROM pa_link_requests WHERE tenant_code = ? AND patient_id = ? AND status = 'pending' ORDER BY id DESC", code, Number(patientId));
      return { platform: true, linked: act.length > 0, links: act.map((l) => ({ id: l.id, level: l.level, method: l.method, created_at: l.created_at, profile_hint: profileHint(l.profile_id) })), pending: pend };
    },
    // Nhân viên nhập "Mã của tôi" của bệnh nhân -> yêu cầu chờ bệnh nhân đồng ý.
    requestByCode({ tenantCode, code, patient, staff, idChecked } = {}) {
      const tc = tenantCodeOf(tenantCode); must(tc);
      const pat = patientArg(patient), st = staffArg(staff);
      if (codeFails(tc) >= 10) fail(429, 'Nhập sai mã quá nhiều lần. Thử lại sau 10 phút.');
      const c = cleanMyCode(code);
      const row = /^[A-Z0-9]{6}$/.test(c) ? pdb.get('SELECT * FROM pa_link_codes WHERE code_hash = ? AND used_at IS NULL AND expires_at > ?', codeHash(c), now()) : null;
      const prof = row && P.profile(row.profile_id);
      if (!row || !prof || prof.deleted) { audit('link_code_fail', { staff: st.id }, null, tc); fail(404, 'Mã không đúng hoặc đã hết hạn. Nhờ bệnh nhân mở lại "Mã của tôi" trên app.'); }
      if (activeLinkOfPatient(tc, pat.id)) fail(409, 'Hồ sơ này đã liên kết với một tài khoản app. Hủy liên kết cũ trước nếu cần đổi.');
      if (activeLinkOfProfile(tc, prof.id)) fail(409, 'Tài khoản app này đã liên kết một hồ sơ khác ở phòng khám.');
      pdb.run("UPDATE pa_link_requests SET status = 'cancelled', decided_at = ? WHERE tenant_code = ? AND patient_id = ? AND status = 'pending'", now(), tc, pat.id);
      const exp = later(REQUEST_MIN() * 60e3);
      const id = pdb.run('INSERT INTO pa_link_requests(tenant_code, kind, account_id, profile_id, patient_id, patient_code, patient_name_enc, patient_dob_enc, id_checked, staff_id, staff_name, status, created_at, expires_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
        tc, 'code', prof.account_id, prof.id, pat.id, pat.code, P.enc(pat.full_name), P.enc(pat.dob), idChecked ? 1 : 0, st.id, st.name, 'pending', now(), exp).id;
      pdb.run('UPDATE pa_link_codes SET used_at = ? WHERE id = ?', now(), row.id);   // mã dùng một lần
      P.notify({ account_id: prof.account_id, profile_id: prof.id, tenant_code: tc, kind: 'link_request', title: `${clinicName(tc)} muốn liên kết hồ sơ`, body: 'Mở để xem và đồng ý nếu đúng là hồ sơ của bạn. Yêu cầu hết hạn sau ' + REQUEST_MIN() + ' phút.', ref: '#link_requests' });
      audit('link_request', { request_id: id, kind: 'code', patient_id: pat.id, staff: st.name, id_checked: !!idChecked }, prof.account_id, tc);
      return { request_id: id, status: 'pending', expires_at: exp, profile_hint: hintOf(prof.full_name, prof.dob), dob_mismatch: !dobCompat(prof.dob, pat.dob) };
    },
    // Nhân viên tìm theo SĐT: chỉ gửi yêu cầu nếu SĐT có tài khoản app; bệnh nhân chọn hồ sơ khi đồng ý.
    requestByPhone({ tenantCode, phone, patient, staff, idChecked } = {}) {
      const tc = tenantCodeOf(tenantCode); must(tc);
      const pat = patientArg(patient), st = staffArg(staff);
      if (!P.PHONE_RE.test(P.normPhone(phone))) fail(400, 'Số điện thoại di động không hợp lệ', { field: 'phone' });
      if (activeLinkOfPatient(tc, pat.id)) fail(409, 'Hồ sơ này đã liên kết với một tài khoản app. Hủy liên kết cũ trước nếu cần đổi.');
      const acc = P.accountByPhone(phone);
      if (!acc || !acc.profiles.length) return { status: 'no_account' };
      expireOld();
      pdb.run("UPDATE pa_link_requests SET status = 'cancelled', decided_at = ? WHERE tenant_code = ? AND patient_id = ? AND status = 'pending'", now(), tc, pat.id);
      if (pdb.get("SELECT COUNT(*) n FROM pa_link_requests WHERE tenant_code = ? AND account_id = ? AND status = 'pending'", tc, acc.id).n >= PENDING_CAP()) fail(429, 'Tài khoản này đang có quá nhiều yêu cầu chờ từ phòng khám. Nhờ bệnh nhân xử lý bớt.');
      const exp = later(REQUEST_MIN() * 60e3);
      const id = pdb.run('INSERT INTO pa_link_requests(tenant_code, kind, account_id, profile_id, patient_id, patient_code, patient_name_enc, patient_dob_enc, id_checked, staff_id, staff_name, status, created_at, expires_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
        tc, 'phone', acc.id, null, pat.id, pat.code, P.enc(pat.full_name), P.enc(pat.dob), idChecked ? 1 : 0, st.id, st.name, 'pending', now(), exp).id;
      P.notify({ account_id: acc.id, tenant_code: tc, kind: 'link_request', title: `${clinicName(tc)} muốn liên kết hồ sơ`, body: 'Mở để xem và chọn hồ sơ của bạn. Yêu cầu hết hạn sau ' + REQUEST_MIN() + ' phút.', ref: '#link_requests' });
      audit('link_request', { request_id: id, kind: 'phone', patient_id: pat.id, staff: st.name, id_checked: !!idChecked }, acc.id, tc);
      return { request_id: id, status: 'pending', expires_at: exp };
    },
    // Cách C: DK gọi lúc check-in lịch đặt từ app. Hồ sơ người đã xác minh SĐT bằng OTP khi đặt lịch.
    fromBooking({ tenantCode, accountId, profileId, patient, staff, idChecked, appointmentCode } = {}) {
      const tc = tenantCodeOf(tenantCode), pat = patientArg(patient), st = staffArg(staff);
      const prof = P.profile(profileId);
      if (!prof || prof.deleted || Number(prof.account_id) !== Number(accountId)) return { linked: false, reason: 'profile_missing' };
      const mine = activeLinkOfPatient(tc, pat.id);
      if (mine) return Number(mine.profile_id) === prof.id ? { linked: true, link_id: mine.id, level: pdb.get('SELECT level FROM pa_links WHERE id = ?', mine.id).level, existing: true } : { linked: false, reason: 'already_linked' };
      if (activeLinkOfProfile(tc, prof.id)) return { linked: false, reason: 'already_linked' };
      if (!dobCompat(prof.dob, pat.dob)) { audit('link_booking_refused', { reason: 'dob_mismatch', patient_id: pat.id, appointment: appointmentCode ?? null }, prof.account_id, tc); return { linked: false, reason: 'dob_mismatch' }; }
      const level = idChecked ? 'M1' : 'M0';
      const id = createLink({ profileId: prof.id, tenantCode: tc, patientId: pat.id, patientCode: pat.code, method: 'booking', level, byUser: st.id, byName: st.name });
      pdb.run("UPDATE pa_link_requests SET status = 'cancelled', decided_at = ? WHERE tenant_code = ? AND patient_id = ? AND status = 'pending'", now(), tc, pat.id);
      P.notify({ account_id: prof.account_id, profile_id: prof.id, tenant_code: tc, kind: 'link', title: `Đã liên kết hồ sơ với ${clinicName(tc)}`, body: 'Hồ sơ khám của bạn tại phòng khám đã hiện trong app.', ref: '#links' });
      audit('link_create', { link_id: id, method: 'booking', level, patient_id: pat.id, appointment: appointmentCode ?? null }, prof.account_id, tc);
      return { linked: true, link_id: id, level };
    },
    // Quản lý phòng khám hủy liên kết (phòng khám vẫn giữ bệnh án, chỉ ngừng hiện trên app).
    unlinkByClinic({ tenantCode, patientId, staff, reason } = {}) {
      const tc = tenantCodeOf(tenantCode), st = staffArg(staff), why = String(reason ?? '').trim().slice(0, 300);
      if (!why) fail(400, 'Cần ghi lý do hủy liên kết', { field: 'reason' });
      const act = P.links({ tenantCode: tc, patientId: Number(patientId) });
      for (const l of act) {
        pdb.run("UPDATE pa_links SET status = 'revoked', revoked_at = ?, revoked_by = ?, revoke_reason = ? WHERE id = ? AND status = 'active'", now(), 'clinic:' + st.name, why, l.id);
        P.notify({ profile_id: l.profile_id, tenant_code: tc, kind: 'link', title: `${clinicName(tc)} đã hủy liên kết hồ sơ`, body: 'Hồ sơ của phòng khám không còn hiện trong app. Liên hệ phòng khám nếu cần liên kết lại.', ref: '#links' });
        audit('link_revoke', { link_id: l.id, by: 'clinic', staff: st.name, reason: why }, accountOfProfile(l.profile_id), tc);
      }
      pdb.run("UPDATE pa_link_requests SET status = 'cancelled', decided_at = ? WHERE tenant_code = ? AND patient_id = ? AND status = 'pending'", now(), tc, Number(patientId));
      return { ok: true, revoked: act.length };
    },
    // Danh sách yêu cầu gửi từ một phòng khám (trang nhân viên). Không trả tên bệnh nhân: phòng khám tự tra theo patient_id.
    listRequests({ tenantCode, patientId, limit = 100 } = {}) {
      expireOld();
      const tc = tenantCodeOf(tenantCode), a = [tc];
      let sql = 'SELECT * FROM pa_link_requests WHERE tenant_code = ?';
      if (patientId != null) { sql += ' AND patient_id = ?'; a.push(Number(patientId)); }
      return pdb.all(sql + ' ORDER BY id DESC LIMIT ?', ...a, Math.min(Number(limit) || 100, 300)).map((r) => ({
        id: r.id, kind: r.kind, patient_id: r.patient_id, patient_code: r.patient_code, status: r.status, id_checked: !!r.id_checked, staff_name: r.staff_name,
        created_at: r.created_at, expires_at: r.expires_at, decided_at: r.decided_at, profile_hint: r.profile_id ? profileHint(r.profile_id) : null }));
    },
    recentLinks({ tenantCode, limit = 100 } = {}) {
      const tc = tenantCodeOf(tenantCode);
      return pdb.all('SELECT * FROM pa_links WHERE tenant_code = ? ORDER BY id DESC LIMIT ?', tc, Math.min(Number(limit) || 100, 300)).map((l) => ({
        id: l.id, patient_id: l.patient_id, patient_code: l.patient_code, method: l.method, method_label: METHOD_LABEL[l.method] || l.method, level: l.level, status: l.status,
        linked_by_name: l.linked_by_name, created_at: l.created_at, revoked_at: l.revoked_at, revoked_by: l.revoked_by, revoke_reason: l.revoke_reason, profile_hint: profileHint(l.profile_id) }));
    },
    cancelRequest({ tenantCode, requestId, staff } = {}) {
      const tc = tenantCodeOf(tenantCode), st = staffArg(staff);
      const n = pdb.run("UPDATE pa_link_requests SET status = 'cancelled', decided_at = ? WHERE id = ? AND tenant_code = ? AND status = 'pending'", now(), Number(requestId), tc).changes;
      if (!n) fail(404, 'Không thấy yêu cầu đang chờ');
      audit('link_request_cancel', { request_id: Number(requestId), staff: st.name }, null, tc);
      return { ok: true };
    },
  };
  pctx.services.patients = Object.assign(pctx.services.patients || {}, { links });
  // Móc cho nhóm khác: hàm thêm dữ liệu vào bản xuất / xóa dữ liệu khi người dùng xóa tài khoản.
  //   P.dsrHooks.export.push((accountId) => ({ tên_bảng: [dòng] }));   P.dsrHooks.delete.push((accountId) => {...})
  P.dsrHooks = P.dsrHooks || { export: [], delete: [] };
  P.meExtras.push((q) => { expireOld(); return { pending_link_requests: pdb.get("SELECT COUNT(*) n FROM pa_link_requests WHERE account_id = ? AND status = 'pending'", q.patient.id).n }; });

  // ---------- App: danh sách và hủy liên kết ----------
  const linkOut = (l) => { const p = P.profile(l.profile_id); const c = P.clinic(l.tenant_code); return { ...l, profile_name: p?.full_name ?? null, method_label: METHOD_LABEL[l.method] || l.method, level_label: l.level === 'M1' ? 'Đã đối chiếu giấy tờ' : 'Đã xác minh SĐT', clinic_enabled: !!c?.enabled }; };
  pr.get('/api/patient/links', 'patient', (q) => {
    const pid = q.query.profile_id;
    return P.links(pid ? { profileId: P.ownProfile(q, pid).id } : { accountId: q.patient.id }).map(linkOut);
  });
  pr.post('/api/patient/links/:id/revoke', 'patient', (q) => {
    const l = P.ownLink(q, q.params.id);
    pdb.run("UPDATE pa_links SET status = 'revoked', revoked_at = ?, revoked_by = ?, revoke_reason = ? WHERE id = ? AND status = 'active'", now(), 'patient', String(q.body.reason ?? 'Bệnh nhân tự hủy').slice(0, 200), l.id);
    audit('link_revoke', { link_id: l.id, by: 'patient' }, q.patient.id, l.tenant_code, q);
    clinicNote(l.tenant_code, { patientId: l.patient_id, action: 'patient_app_unlink', detail: { account_id: q.patient.id, link_id: l.id } });
    return { ok: true };
  });

  // ---------- Cách A: nhận hồ sơ bằng mã in ở phòng khám ----------
  const parseClaim = (s) => {
    // Chấp nhận có/không dấu gạch, có khoảng trắng: 12 ký tự cuối là mã, phần đầu là mã phòng khám.
    const v = String(s ?? '').toUpperCase().replace(/[\s_-]/g, '');
    const m = /^([A-Z0-9]{2,20})([A-HJ-NP-Z2-9]{12})$/.exec(v);
    return m ? { tenant: m[1], full: `${m[1]}-${m[2]}` } : null;
  };
  const NOCODE = 'Mã nhận hồ sơ không đúng hoặc đã hết hạn. Hãy nhờ phòng khám cấp mã mới.';
  const claimOf = (q, id) => {
    expireOld();
    const c = pdb.get('SELECT * FROM pa_claims WHERE id = ? AND account_id = ?', Number(id), q.patient.id);
    if (!c) fail(404, 'Không thấy phiên nhận hồ sơ');
    if (c.status === 'locked') fail(429, 'Mã nhận hồ sơ đã bị hủy do nhập sai quá nhiều lần. Nhờ phòng khám cấp mã mới.', { locked: true });
    if (c.status !== 'open') fail(410, 'Phiên nhận hồ sơ đã hết hạn. Hãy nhập lại mã.', { expired: true });
    return c;
  };
  pr.post('/api/patient/links/claim/start', 'patient', (q) => {
    if (ipRl.count('claim:' + ipBucket(q.ip)) >= 30) fail(429, 'Thao tác quá nhiều lần. Thử lại sau.');
    ipRl.note('claim:' + ipBucket(q.ip));
    const prof = P.profileFromQ(q);
    const pc = parseClaim(q.body.code);
    if (!pc) fail(400, 'Mã nhận hồ sơ gồm mã phòng khám và 12 ký tự, ví dụ PK001-ABCD2345WXYZ', { field: 'code' });
    const cl = P.clinic(pc.tenant);
    if (!cl) fail(404, NOCODE, { field: 'code' });
    const info = P.callTenant(cl.code, (s) => s.pa_link?.claimInfo?.(pc.full), { write: true });
    if (!info) fail(404, NOCODE, { field: 'code' });
    if (info.state === 'expired') fail(410, 'Mã nhận hồ sơ đã hết hạn. Hãy nhờ phòng khám cấp mã mới.', { field: 'code' });
    if (info.state === 'used') fail(410, 'Mã nhận hồ sơ đã được sử dụng. Nếu không phải bạn dùng, hãy báo phòng khám.', { field: 'code' });
    if (info.state === 'cancelled') fail(410, 'Mã nhận hồ sơ đã bị hủy. Hãy nhờ phòng khám cấp mã mới.', { field: 'code' });
    if (info.state !== 'ok') fail(404, NOCODE, { field: 'code' });
    if (activeLinkOfPatient(cl.code, info.patient_id)) fail(409, ALREADY);
    if (activeLinkOfProfile(cl.code, prof.id)) fail(409, PROFILE_HAS);
    const clinicPhone = P.normPhone(info.phone);
    if (!P.PHONE_RE.test(clinicPhone)) fail(422, 'Hồ sơ ở phòng khám chưa có số điện thoại di động hợp lệ nên chưa nhận được mã xác thực. Hãy nhờ phòng khám cập nhật số hoặc dùng "Mã của tôi".');
    const needOtp = clinicPhone !== P.normPhone(q.patient.phone);
    pdb.run("UPDATE pa_claims SET status = 'cancelled' WHERE account_id = ? AND status = 'open'", q.patient.id);
    const id = pdb.run('INSERT INTO pa_claims(tenant_code, token_id, patient_id, account_id, profile_id, need_otp, phone_hash, status, created_at, expires_at) VALUES (?,?,?,?,?,?,?,?,?,?)',
      cl.code, info.token_id, info.patient_id, q.patient.id, prof.id, needOtp ? 1 : 0, P.phoneHash(clinicPhone), 'open', now(), later(CLAIM_MIN() * 60e3)).id;
    let otp = {};
    if (needOtp) otp = P.otp.send({ phone: clinicPhone, purpose: 'claim', ip: q.ip, ref: 'claim:' + id });
    audit('link_claim_start', { claim_id: id, need_otp: needOtp }, q.patient.id, cl.code, q);
    return { claim_id: id, clinic: { code: cl.code, name: cl.name }, patient_hint: maskName(info.full_name), need_otp: needOtp, phone_masked: P.maskPhone(clinicPhone),
      expires_in: CLAIM_MIN() * 60, resend_in: otp.resend_in ?? null, ...(otp.dev_code ? { dev_code: otp.dev_code } : {}) };
  });
  pr.post('/api/patient/links/claim/resend', 'patient', (q) => {
    const c = claimOf(q, q.body.claim_id);
    if (!c.need_otp) return { ok: true, need_otp: false };
    const info = P.callTenant(c.tenant_code, (s) => s.pa_link?.patientCard?.(c.patient_id), { write: true });
    if (!info) fail(404, NOCODE);
    const r = P.otp.send({ phone: info.phone, purpose: 'claim', ip: q.ip, ref: 'claim:' + c.id });
    return { ok: true, need_otp: true, phone_masked: r.phone_masked, resend_in: r.resend_in, ...(r.dev_code ? { dev_code: r.dev_code } : {}) };
  });
  pr.post('/api/patient/links/claim/finish', 'patient', (q) => {
    const c = claimOf(q, q.body.claim_id);
    const info = P.callTenant(c.tenant_code, (s) => ({ card: s.pa_link?.patientCard?.(c.patient_id), tok: s.pa_link?.claimInfo?.(null, c.token_id) }), { write: true });
    if (!info.card || info.tok?.state !== 'ok') { pdb.run("UPDATE pa_claims SET status = 'cancelled' WHERE id = ?", c.id); fail(410, 'Mã nhận hồ sơ không còn hiệu lực. Hãy nhờ phòng khám cấp mã mới.'); }
    // Cần OTP đã gửi và còn hạn: kiểm tra TRƯỚC, độc lập với ngày sinh (không để lộ ngày sinh đúng hay sai).
    if (c.need_otp && !pdb.get('SELECT 1 FROM pa_otps WHERE phone_hash = ? AND purpose = ? AND used_at IS NULL AND expires_at > ?', c.phone_hash, 'claim', now()))
      fail(400, 'Mã xác thực đã hết hạn hoặc chưa được gửi. Bấm "Gửi lại mã".', { expired: true });
    // Mọi sai sót (ngày sinh, OTP) trả CÙNG một thông báo và cùng đếm lượt. Sai ngày sinh thì không đụng tới OTP (OTP đúng vẫn dùng lại được).
    let ok = dobMatch(q.body.dob, info.card.dob);
    if (ok && c.need_otp) { try { P.otp.verify({ phone: info.card.phone, purpose: 'claim', code: q.body.otp }); } catch (e) { if (!e.status) throw e; ok = false; } }
    if (!ok) {
      const at = P.callTenant(c.tenant_code, (s) => s.pa_link?.claimAttempt?.(info.tok.token_id), { write: true }) || { attempts: c.attempts + 1, locked: false };
      const mine = c.attempts + 1;
      pdb.run('UPDATE pa_claims SET attempts = ? WHERE id = ?', mine, c.id);
      audit('link_claim_fail', { claim_id: c.id, attempts: at.attempts }, q.patient.id, c.tenant_code, q);
      if (at.locked || mine >= CLAIM_MAX()) {
        pdb.run("UPDATE pa_claims SET status = 'locked' WHERE id = ?", c.id);
        fail(429, 'Nhập sai quá ' + CLAIM_MAX() + ' lần nên mã nhận hồ sơ đã bị hủy. Hãy nhờ phòng khám cấp mã mới.', { locked: true });
      }
      const left = Math.max(0, Math.min(CLAIM_MAX() - mine, CLAIM_MAX() - at.attempts));
      fail(400, `Thông tin xác minh chưa đúng (còn ${left} lần thử). Kiểm tra ngày sinh${c.need_otp ? ' và mã xác thực' : ''}.`, { tries_left: left });
    }
    if (activeLinkOfPatient(c.tenant_code, c.patient_id)) fail(409, ALREADY);
    if (activeLinkOfProfile(c.tenant_code, c.profile_id)) fail(409, PROFILE_HAS);
    const used = P.callTenant(c.tenant_code, (s) => s.pa_link?.claimConsume?.(info.tok.token_id, { accountId: q.patient.id }), { write: true });
    if (!used?.ok) fail(410, 'Mã nhận hồ sơ đã được sử dụng.');
    const id = createLink({ profileId: c.profile_id, tenantCode: c.tenant_code, patientId: c.patient_id, patientCode: info.card.code, method: 'claim', level: 'M0', byName: 'Bệnh nhân tự nhận' });
    pdb.run("UPDATE pa_claims SET status = 'done' WHERE id = ?", c.id);
    P.notify({ account_id: q.patient.id, profile_id: c.profile_id, tenant_code: c.tenant_code, kind: 'link', title: `Đã liên kết hồ sơ với ${clinicName(c.tenant_code)}`, body: 'Hồ sơ khám của bạn tại phòng khám đã hiện trong app.', ref: '#links' });
    audit('link_create', { link_id: id, method: 'claim', level: 'M0', patient_id: c.patient_id }, q.patient.id, c.tenant_code, q);
    return { ok: true, link_id: id, level: 'M0', clinic: { code: c.tenant_code, name: clinicName(c.tenant_code) } };
  });

  // ---------- Cách B: "Mã của tôi" + yêu cầu của nhân viên ----------
  pr.get('/api/patient/link-codes/my', 'patient', (q) => {
    const prof = P.profileFromQ(q), c = myCode(prof.id);
    const qr_text = 'PALINK:' + c.code;
    let qr_svg = null; try { qr_svg = pctx.QR.svg(qr_text, 6); } catch { /* QR lỗi: vẫn có mã gõ tay */ }
    return { profile_id: prof.id, code: c.code, qr_text, qr_svg, expires_at: c.expires_at, expires_in: Math.max(0, Math.floor((Date.parse(c.expires_at) - Date.now()) / 1000)) };
  });
  const reqOut = (r, profiles) => {
    const name = P.dec(r.patient_name_enc), dob = P.dec(r.patient_dob_enc), prof = r.profile_id ? P.profile(r.profile_id) : null;
    const mismatch = {};
    for (const p of (prof ? [prof] : profiles)) mismatch[p.id] = !dobCompat(p.dob, dob);
    return { id: r.id, kind: r.kind, status: r.status, tenant_code: r.tenant_code, tenant_name: clinicName(r.tenant_code), patient_code: r.patient_code, patient_hint: hintOf(name, dob),
      id_checked: !!r.id_checked, staff_name: r.staff_name, created_at: r.created_at, expires_at: r.expires_at, profile_id: r.profile_id, profile_name: prof?.full_name ?? null, dob_mismatch: mismatch };
  };
  pr.get('/api/patient/link-requests', 'patient', (q) => {
    expireOld();
    const profiles = P.profilesOf(q.patient.id);
    return pdb.all("SELECT * FROM pa_link_requests WHERE account_id = ? AND status = 'pending' ORDER BY id DESC", q.patient.id).map((r) => reqOut(r, profiles));
  });
  const reqOf = (q, id) => {
    expireOld();
    const r = pdb.get('SELECT * FROM pa_link_requests WHERE id = ? AND account_id = ?', Number(id), q.patient.id);
    if (!r) fail(404, 'Không thấy yêu cầu');
    if (r.status !== 'pending') fail(410, r.status === 'expired' ? 'Yêu cầu đã hết hạn. Nhờ phòng khám gửi lại.' : 'Yêu cầu này đã được xử lý.');
    return r;
  };
  pr.post('/api/patient/link-requests/:id/approve', 'patient', (q) => {
    const r = reqOf(q, q.params.id);
    const pid = r.profile_id ?? Number(q.body.profile_id);
    if (!pid) fail(400, 'Chọn hồ sơ người sẽ liên kết với phòng khám', { field: 'profile_id' });
    const prof = P.ownProfile(q, pid);
    if (activeLinkOfPatient(r.tenant_code, r.patient_id)) fail(409, ALREADY);
    if (activeLinkOfProfile(r.tenant_code, prof.id)) fail(409, PROFILE_HAS);
    const dob = P.dec(r.patient_dob_enc);
    if (!dobCompat(prof.dob, dob) && q.body.confirm_mismatch !== true)
      fail(409, 'Ngày sinh của hồ sơ này khác với hồ sơ ở phòng khám. Chỉ đồng ý nếu chắc chắn đúng là hồ sơ của người này.', { need_confirm_mismatch: true });
    const card = P.callTenant(r.tenant_code, (s) => s.pa_link?.patientCard?.(r.patient_id), { write: true });
    if (!card || card.id !== r.patient_id) fail(410, 'Hồ sơ ở phòng khám không còn. Liên hệ phòng khám.');
    const level = r.id_checked ? 'M1' : 'M0';
    const id = createLink({ profileId: prof.id, tenantCode: r.tenant_code, patientId: r.patient_id, patientCode: r.patient_code ?? card.code, method: 'staff', level, byUser: r.staff_id, byName: r.staff_name });
    pdb.run("UPDATE pa_link_requests SET status = 'approved', decided_at = ?, link_id = ?, profile_id = ? WHERE id = ?", now(), id, prof.id, r.id);
    audit('link_create', { link_id: id, method: 'staff', level, request_id: r.id, patient_id: r.patient_id, mismatch_confirmed: q.body.confirm_mismatch === true }, q.patient.id, r.tenant_code, q);
    clinicNote(r.tenant_code, { patientId: r.patient_id, action: 'patient_app_link', detail: { account_id: q.patient.id, method: 'staff', level, request_id: r.id } });
    return { ok: true, link_id: id, level };
  });
  pr.post('/api/patient/link-requests/:id/reject', 'patient', (q) => {
    const r = reqOf(q, q.params.id);
    pdb.run("UPDATE pa_link_requests SET status = 'rejected', decided_at = ? WHERE id = ?", now(), r.id);
    audit('link_reject', { request_id: r.id }, q.patient.id, r.tenant_code, q);
    return { ok: true };
  });

  // ---------- Dữ liệu của tôi: xuất và xóa ----------
  const SKIP_TABLES = new Set(['pa_otps', 'pa_sessions', 'pa_link_codes', 'pa_config']);
  const SECRET_COL = /(hash|token|secret)/i;
  function exportAll(accountId) {
    const profIds = pdb.all('SELECT id FROM pa_profiles WHERE account_id = ?', accountId).map((r) => r.id);
    const out = {};
    for (const { name } of pdb.all("SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'pa\\_%' ESCAPE '\\' ORDER BY name")) {
      if (SKIP_TABLES.has(name)) continue;
      const cols = pdb.all(`PRAGMA table_info(${name})`).map((c) => c.name);
      let rows;
      if (name === 'pa_accounts') rows = pdb.all('SELECT * FROM pa_accounts WHERE id = ?', accountId);
      else if (cols.includes('account_id')) rows = pdb.all(`SELECT * FROM ${name} WHERE account_id = ? LIMIT 5000`, accountId);
      else if (cols.includes('profile_id') && profIds.length) rows = pdb.all(`SELECT * FROM ${name} WHERE profile_id IN (${profIds.map(() => '?').join(',')}) LIMIT 5000`, ...profIds);
      else continue;
      out[name] = rows.map((r) => {
        const o = {};
        for (const [k, v] of Object.entries(r)) {
          if (SECRET_COL.test(k) && !k.endsWith('_enc')) continue;
          if (k.endsWith('_enc')) o[k.slice(0, -4)] = P.dec(v); else o[k] = v;
        }
        return o;
      });
    }
    for (const fn of P.dsrHooks.export) { try { Object.assign(out, fn(accountId) || {}); } catch { /* nhóm khác lỗi: bỏ qua phần đó */ } }
    return out;
  }
  pr.post('/api/patient/account/export', 'patient', (q) => {
    P.requireElevated(q);
    const data = exportAll(q.patient.id);
    pdb.run("INSERT INTO pa_dsr(account_id, kind, status, created_at, done_at, detail) VALUES (?,?,?,?,?,?)", q.patient.id, 'export', 'done', now(), now(), JSON.stringify({ tables: Object.keys(data) }));
    audit('account_export', { tables: Object.keys(data) }, q.patient.id, null, q);
    return { exported_at: now(), format: 'json', notice: 'Bản sao dữ liệu tài khoản app. Hồ sơ bệnh án do từng phòng khám giữ: xin bản sao trực tiếp tại phòng khám.', data };
  });
  pr.get('/api/patient/account/dsr', 'patient', (q) => pdb.all('SELECT id, kind, status, created_at, done_at FROM pa_dsr WHERE account_id = ? ORDER BY id DESC LIMIT 20', q.patient.id));
  pr.post('/api/patient/account/delete', 'patient', (q) => {
    P.requireElevated(q);
    if (q.body.confirm !== 'XOA') fail(400, 'Gõ XOA để xác nhận xóa tài khoản', { field: 'confirm' });
    const acc = q.patient.id, t = now();
    const mine = P.links({ accountId: acc });
    pdb.run("UPDATE pa_links SET status = 'revoked', revoked_at = ?, revoked_by = 'patient', revoke_reason = 'Xóa tài khoản' WHERE status = 'active' AND profile_id IN (SELECT id FROM pa_profiles WHERE account_id = ?)", t, acc);
    for (const l of mine) clinicNote(l.tenant_code, { patientId: l.patient_id, action: 'patient_app_unlink', detail: { link_id: l.id, reason: 'account_deleted' } });
    pdb.run("UPDATE pa_link_requests SET status = 'cancelled', decided_at = ?, patient_name_enc = NULL, patient_dob_enc = NULL WHERE account_id = ?", t, acc);
    pdb.run("UPDATE pa_claims SET status = 'cancelled' WHERE account_id = ? AND status = 'open'", acc);
    pdb.run('DELETE FROM pa_link_codes WHERE profile_id IN (SELECT id FROM pa_profiles WHERE account_id = ?)', acc);
    pdb.run('DELETE FROM pa_notifications WHERE account_id = ?', acc);
    pdb.run('UPDATE pa_profiles SET full_name_enc = ?, dob_enc = NULL, deleted_at = ?, updated_at = ? WHERE account_id = ?', PC.encrypt('Đã xóa'), t, t, acc);
    for (const fn of P.dsrHooks.delete) { try { fn(acc); } catch { /* nhóm khác lỗi: bỏ qua phần đó */ } }
    pdb.run('DELETE FROM pa_sessions WHERE account_id = ?', acc);
    pdb.run("UPDATE pa_accounts SET status = 'deleted', deleted_at = ?, phone_hash = ?, phone_enc = ?, email_hash = NULL, email_enc = NULL, password_hash = NULL, password_set_at = NULL, phone_verified_at = NULL, email_verified_at = NULL WHERE id = ?",
      t, `deleted:${acc}:${crypto.randomBytes(8).toString('hex')}`, PC.encrypt('đã xóa'), acc);
    pdb.run("INSERT INTO pa_dsr(account_id, kind, status, created_at, done_at, detail) VALUES (?,?,?,?,?,?)", acc, 'delete', 'done', t, t, JSON.stringify({ links_revoked: mine.length }));
    audit('account_delete', { links_revoked: mine.length }, acc, null, q);
    q.setCookie('');
    return { ok: true, links_revoked: mine.length, notice: 'Đã xóa tài khoản app. Bệnh án tại phòng khám vẫn được giữ theo quy định lưu trữ.' };
  });
}

module.exports = { name: 'patient_link', migrate, routes };
