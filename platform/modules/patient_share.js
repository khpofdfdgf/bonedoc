// Mô-đun nền tảng "patient_share": chia sẻ tóm tắt sức khỏe giữa các phòng khám qua tài khoản app bệnh nhân (xem docs/modules/pa_share.md).
//
// - Mặc định TẮT. Bệnh nhân bật "đồng ý tóm tắt tự động" (có phiên bản văn bản, cần OTP xác nhận lại); rút lại không cần OTP.
// - Mức 1 (tóm tắt): chỉ khi lượt khám ở phòng khám xem còn mở. Mức 2 (hồ sơ đầy đủ): bác sĩ xin, bệnh nhân duyệt (OTP), hiệu lực 4 giờ.
//   Mức 3 (khẩn cấp): bác sĩ có quyền clinical.break_glass + lý do; báo ngay cho bệnh nhân.
// - Mỗi lần xem: pa_access_log (đây) + audit_log phòng khám NGUỒN (qua dịch vụ pa_share.logExternal) + thông báo cho bệnh nhân (gộp theo lượt khám).
// - Nền tảng KHÔNG chép dữ liệu sức khỏe: đọc từ phòng khám nguồn mỗi lần (callTenant). Chỉ lưu đồng ý, yêu cầu, nhật ký (cột nhạy cảm mã hóa bằng khóa chủ).
const legalFile = require('../../core/legal');
const T = require('./patient_share/text');

const LG = (k, d) => { try { const v = legalFile.get().patient_share?.[k]; return v === undefined || v === null ? d : v; } catch { return d; } };
const SCOPE_KEYS = T.SCOPES.map(s => s.key);
const WHAT_LABEL = { summary: 'Tóm tắt sức khỏe', full: 'Hồ sơ đầy đủ', emergency: 'Truy cập khẩn cấp', import: 'Nhập vào bệnh án' };
const up = (s) => String(s ?? '').toUpperCase();

function migrate(pdb) {
  pdb.exec(`
  -- Đồng ý chia sẻ. kind 'summary_auto': target '*' = "phòng khám tôi đang khám" hoặc mã một phòng khám; sources '*' hoặc JSON mã phòng khám nguồn;
  -- scopes JSON (allergy, history, chronic, meds, vaccines). Rút đồng ý: status 'withdrawn' (không xóa dòng, để chứng minh lịch sử).
  CREATE TABLE IF NOT EXISTS pa_consents(
    id INTEGER PRIMARY KEY, profile_id INTEGER NOT NULL REFERENCES pa_profiles(id), kind TEXT NOT NULL DEFAULT 'summary_auto',
    target TEXT NOT NULL DEFAULT '*', sources TEXT NOT NULL DEFAULT '*', scopes TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'active',
    text_version TEXT NOT NULL, granted_at TEXT NOT NULL, withdrawn_at TEXT, via TEXT);
  CREATE INDEX IF NOT EXISTS ix_pa_consents_profile ON pa_consents(profile_id, status);
  -- Yêu cầu của phòng khám xem. scope summary: xin bệnh nhân đồng ý xem tóm tắt; full: xin xem hồ sơ đầy đủ một lần. reason mã hóa.
  CREATE TABLE IF NOT EXISTS pa_share_requests(
    id INTEGER PRIMARY KEY, profile_id INTEGER NOT NULL REFERENCES pa_profiles(id), viewer_tenant TEXT NOT NULL, viewer_user TEXT, viewer_name TEXT, viewer_role TEXT,
    viewer_patient_id INTEGER, viewer_visit_id INTEGER, viewer_visit_code TEXT, source_tenant TEXT, scope TEXT NOT NULL, reason TEXT,
    status TEXT NOT NULL DEFAULT 'pending', created_at TEXT NOT NULL, decided_at TEXT, expires_at TEXT NOT NULL, used_count INTEGER NOT NULL DEFAULT 0);
  CREATE INDEX IF NOT EXISTS ix_pa_sharereq_profile ON pa_share_requests(profile_id, status);
  CREATE INDEX IF NOT EXISTS ix_pa_sharereq_viewer ON pa_share_requests(viewer_tenant, viewer_visit_id);
  -- Nhật ký truy cập (chỉ thêm): ai xem gì của ai, ở phòng khám nào, căn cứ gì. items: JSON số mục theo loại (không có nội dung sức khỏe).
  CREATE TABLE IF NOT EXISTS pa_access_log(
    id INTEGER PRIMARY KEY, at TEXT NOT NULL, profile_id INTEGER NOT NULL, viewer_tenant TEXT NOT NULL, viewer_user TEXT, viewer_name TEXT, viewer_role TEXT,
    source_tenant TEXT, what TEXT NOT NULL, basis TEXT NOT NULL, visit_ref TEXT, reason TEXT, items TEXT);
  CREATE INDEX IF NOT EXISTS ix_pa_accesslog_profile ON pa_access_log(profile_id, id);
  CREATE TRIGGER IF NOT EXISTS pa_access_log_no_update BEFORE UPDATE ON pa_access_log BEGIN SELECT RAISE(ABORT, 'pa_access_log is append-only'); END;
  CREATE TRIGGER IF NOT EXISTS pa_access_log_no_delete BEFORE DELETE ON pa_access_log BEGIN SELECT RAISE(ABORT, 'pa_access_log is append-only'); END;
  -- Gộp thông báo: mỗi (hồ sơ, phòng khám xem, lượt khám, mức) báo một lần.
  CREATE TABLE IF NOT EXISTS pa_share_notices(
    profile_id INTEGER NOT NULL, viewer_tenant TEXT NOT NULL, visit_ref TEXT NOT NULL, what TEXT NOT NULL, notified_at TEXT NOT NULL,
    PRIMARY KEY(profile_id, viewer_tenant, visit_ref, what));
  `);
}

function routes(pr, pctx) {
  const { pdb, fail, tenants } = pctx;
  const P = pctx.patient;
  const { PC } = P;
  const now = () => new Date().toISOString();
  const later = (ms) => new Date(Date.now() + ms).toISOString();
  const enc = (v) => (v == null || v === '' ? null : PC.encrypt(String(v)));
  const dec = (v) => { try { return v ? PC.decrypt(v) : null; } catch { return null; } };
  const json = (s, d) => { try { return s ? JSON.parse(s) : d; } catch { return d; } };

  // ---------- Tham số (khóa pháp lý patient_share.*, mặc định bên dưới) ----------
  const textVersion = () => String(LG('consent_text_version', T.VERSION));
  const textBody = () => String(LG('consent_text', T.TEXT));
  const fullHours = () => Number(LG('full_access_hours', 4));
  const requestHours = () => Number(LG('request_ttl_hours', 24));
  const minReason = () => Number(LG('emergency_min_reason', 10));
  const fullMonths = () => Number(LG('full_record_months', 36));
  const dedupMin = () => Number(LG('summary_log_dedup_minutes', 10));

  const profileAccount = (profileId) => pdb.get('SELECT account_id FROM pa_profiles WHERE id = ?', Number(profileId))?.account_id ?? null;
  const audit = (q, action, detail, profileId) => P.audit(q, action, detail, q?.patient?.id ?? profileAccount(profileId));
  const tname = (code) => P.tenantName(code);
  const scopeList = (arr) => (Array.isArray(arr) ? [...new Set(arr.map(String))].filter(x => SCOPE_KEYS.includes(x)) : []);

  // ---------- Đồng ý ----------
  const consentView = (c) => c && ({ id: c.id, profile_id: c.profile_id, kind: c.kind, target: c.target, target_name: c.target === '*' ? 'Phòng khám tôi đang khám' : tname(c.target),
    sources: c.sources === '*' ? '*' : json(c.sources, []), scopes: json(c.scopes, []), status: c.status, text_version: c.text_version, granted_at: c.granted_at, withdrawn_at: c.withdrawn_at, via: c.via });
  const activeConsents = (profileId) => pdb.all("SELECT * FROM pa_consents WHERE profile_id = ? AND kind = 'summary_auto' AND status = 'active' ORDER BY id", Number(profileId));
  // Đồng ý áp dụng cho phòng khám xem: ưu tiên đồng ý riêng cho phòng khám đó, sau đó '*'.
  const consentFor = (profileId, viewer) => {
    const all = activeConsents(profileId);
    return all.find(c => c.target === viewer) || all.find(c => c.target === '*') || null;
  };
  const withdraw = (profileId, where = '', ...args) => pdb.run(`UPDATE pa_consents SET status = 'withdrawn', withdrawn_at = ? WHERE profile_id = ? AND status = 'active' ${where}`, now(), Number(profileId), ...args).changes;
  function grant({ profileId, target, sources, scopes, via }) {
    withdraw(profileId, 'AND target = ?', target);
    return pdb.run("INSERT INTO pa_consents(profile_id, kind, target, sources, scopes, status, text_version, granted_at, via) VALUES (?, 'summary_auto', ?, ?, ?, 'active', ?, ?, ?)",
      Number(profileId), target, sources === '*' ? '*' : JSON.stringify(sources), JSON.stringify(scopes), textVersion(), now(), via).id;
  }

  // ---------- Dịch vụ cho phòng khám (ctx.platform.services.patients.share) ----------
  const viewerEnabled = (vt) => { const c = P.clinic(vt); return !!c?.enabled; };
  const idsOf = (o) => [...new Set([o.patientId, ...(o.patientIds || [])].map(Number).filter(Boolean))];
  function linkOf(vt, o) {
    for (const id of idsOf(o)) { const l = P.links({ tenantCode: vt, patientId: id })[0]; if (l) return l; }
    return null;
  }
  const otherLinks = (link, vt) => P.links({ profileId: link.profile_id }).filter(l => l.tenant_code !== vt);
  const visitOpen = (v) => !!v && v.status !== 'cancelled' && Date.parse(v.open_until) > Date.now();
  const viewerOf = (u = {}) => ({ id: u.id == null ? null : String(u.id), name: String(u.name ?? '').slice(0, 100), role: u.role ? String(u.role).slice(0, 30) : null });

  // Ghi nhật ký + báo bệnh nhân cho một lần xem. sources: [{ link, items }]
  function recordView({ profileId, vt, user, what, basis, sources, visit, reason, alwaysNotify }) {
    const u = viewerOf(user), ref = String(visit?.code ?? visit?.id ?? '-');
    let logged = 0;
    for (const s of sources) {
      // Tóm tắt: nhiều lần tải màn hình khám trong vài phút chỉ ghi một dòng (tránh làm loãng nhật ký). Mức cao hơn: ghi mọi lần.
      if (what === 'summary' && pdb.get('SELECT 1 FROM pa_access_log WHERE profile_id = ? AND viewer_tenant = ? AND viewer_user IS ? AND visit_ref = ? AND what = ? AND source_tenant = ? AND at > ?',
        profileId, vt, u.id, ref, what, s.link.tenant_code, later(-dedupMin() * 60e3))) continue;
      pdb.run('INSERT INTO pa_access_log(at, profile_id, viewer_tenant, viewer_user, viewer_name, viewer_role, source_tenant, what, basis, visit_ref, reason, items) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)',
        now(), profileId, vt, u.id, u.name, u.role, s.link.tenant_code, what, basis, ref, enc(reason), s.items ? JSON.stringify(s.items) : null);
      logged++;
      try {
        P.callTenant(s.link.tenant_code, (svc) => svc.pa_share?.logExternal?.({ viewerTenant: vt, viewerName: u.name, viewerUser: u.id, viewerRole: u.role, what, basis, reason, patientId: s.link.patient_id, visitRef: ref, items: s.items }));
      } catch { /* phòng khám nguồn tạm không ghi được: nhật ký nền tảng vẫn còn */ }
    }
    if (!logged && !alwaysNotify) return;
    const first = alwaysNotify || pdb.run('INSERT OR IGNORE INTO pa_share_notices(profile_id, viewer_tenant, visit_ref, what, notified_at) VALUES (?,?,?,?,?)', profileId, vt, ref, what, now()).changes > 0;
    if (!first) return;
    const who = `${u.role === 'nurse' ? 'Điều dưỡng' : 'Bác sĩ'} ${u.name}`.trim();
    const T2 = {
      summary: [`${tname(vt)} đã xem tóm tắt sức khỏe của bạn`, `${who} xem trong lượt khám của bạn, theo đồng ý chia sẻ bạn đã bật. Bạn có thể rút lại bất cứ lúc nào.`],
      full: [`${tname(vt)} đã xem hồ sơ đầy đủ của bạn`, `${who} xem theo yêu cầu bạn đã duyệt (hiệu lực ${fullHours()} giờ).`],
      emergency: [`Truy cập khẩn cấp vào hồ sơ của bạn tại ${tname(vt)}`, `${who} dùng quyền khẩn cấp. Lý do ghi nhận: ${reason}. Nếu bạn thấy bất thường, hãy liên hệ phòng khám.`],
    }[what];
    if (T2) P.notify({ profile_id: profileId, tenant_code: vt, kind: what === 'emergency' ? 'share_emergency' : 'share_view', title: T2[0], body: T2[1], ref: '#access_log' });
  }

  // Đọc tóm tắt từ các phòng khám nguồn (mỗi nguồn lỗi/tắt chia sẻ thì bỏ qua).
  function collect(links, scopes) {
    const out = [];
    for (const l of links) {
      try {
        const s = P.callTenant(l.tenant_code, (svc) => svc.pa_share?.summary?.({ patientId: l.patient_id, scopes }));
        if (s) out.push({ link: l, data: { tenant_code: l.tenant_code, ...s } });
      } catch { /* nguồn tắt app/chia sẻ hoặc lỗi: không có dữ liệu từ nguồn này */ }
    }
    return out;
  }
  const countItems = (d) => ({ allergy: d.allergies?.length ?? 0, history: d.history?.length ?? 0, chronic: d.chronic?.length ?? 0, meds: d.meds?.length ?? 0, vaccines: d.vaccines?.length ?? 0 });

  function summaryFor(o = {}) {
    const vt = up(o.viewerTenant);
    if (!viewerEnabled(vt)) return { linked: false, disabled: true };
    const link = linkOf(vt, o);
    if (!link) return { linked: false };
    const others = otherLinks(link, vt);
    if (!visitOpen(o.visit)) return { linked: true, consent: false, can_request: false, visit_closed: true, sources_count: others.length };
    const c = consentFor(link.profile_id, vt);
    if (!c) return { linked: true, consent: false, can_request: true, sources_count: others.length };
    const allow = c.sources === '*' ? null : new Set(json(c.sources, []).map(up));
    const scopes = json(c.scopes, []);
    const got = collect(others.filter(l => !allow || allow.has(l.tenant_code)), scopes);
    recordView({ profileId: link.profile_id, vt, user: o.viewerUser, what: 'summary', basis: 'consent:' + c.id, visit: o.visit, sources: got.map(g => ({ link: g.link, items: countItems(g.data) })) });
    return { linked: true, consent: true, basis: 'consent:' + c.id, consent_id: c.id, scopes, sources_count: others.length, sources: got.map(g => g.data) };
  }

  // Trạng thái hiệu lực của yêu cầu (hết hạn tự đổi).
  function fresh(row) {
    if (row && (row.status === 'pending' || row.status === 'approved') && row.expires_at <= now()) { pdb.run("UPDATE pa_share_requests SET status = 'expired' WHERE id = ?", row.id); row.status = 'expired'; }
    return row;
  }
  const reqLoad = (id) => fresh(pdb.get('SELECT * FROM pa_share_requests WHERE id = ?', Number(id)));

  function requestAccess(o = {}) {
    const vt = up(o.viewerTenant), scope = o.scope === 'full' ? 'full' : 'summary';
    if (!viewerEnabled(vt)) fail(403, 'Phòng khám chưa bật chia sẻ qua app bệnh nhân');
    const link = linkOf(vt, o);
    if (!link) fail(409, 'Bệnh nhân chưa liên kết tài khoản app với phòng khám này nên chưa gửi yêu cầu được');
    if (!visitOpen(o.visit)) fail(409, 'Lượt khám đã đóng, không gửi yêu cầu được');
    const others = otherLinks(link, vt);
    if (!others.length) fail(409, 'Bệnh nhân chưa liên kết phòng khám nào khác để chia sẻ');
    if (scope === 'summary' && consentFor(link.profile_id, vt)) fail(409, 'Bệnh nhân đã đồng ý chia sẻ tóm tắt cho phòng khám này');
    const src = o.sourceTenant ? up(o.sourceTenant) : null;
    if (src && !others.some(l => l.tenant_code === src)) fail(400, 'Phòng khám nguồn không nằm trong các phòng khám bệnh nhân đã liên kết', { field: 'source_tenant' });
    const dup = pdb.get("SELECT * FROM pa_share_requests WHERE profile_id = ? AND viewer_tenant = ? AND viewer_visit_id = ? AND scope = ? AND status IN ('pending','approved') ORDER BY id DESC", link.profile_id, vt, o.visitId ?? null, scope);
    if (dup && fresh(dup).status !== 'expired') return { request_id: dup.id, status: dup.status, existing: true, expires_at: dup.expires_at };
    const u = viewerOf(o.viewerUser);
    const id = pdb.run(`INSERT INTO pa_share_requests(profile_id, viewer_tenant, viewer_user, viewer_name, viewer_role, viewer_patient_id, viewer_visit_id, viewer_visit_code, source_tenant, scope, reason, status, created_at, expires_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?, 'pending', ?, ?)`, link.profile_id, vt, u.id, u.name, u.role, link.patient_id, o.visitId ?? null, o.visitCode ?? null, src, scope, enc(o.reason), now(), later(requestHours() * 3600e3)).id;
    P.notify({ profile_id: link.profile_id, tenant_code: vt, kind: 'share_request',
      title: `${tname(vt)} xin ${scope === 'full' ? 'xem hồ sơ đầy đủ' : 'xem tóm tắt sức khỏe'} của bạn`, body: 'Mở để duyệt hoặc từ chối. Bạn có thể bỏ qua nếu không đúng lúc bạn đang khám.', ref: '#share_requests' });
    audit(null, 'share_request_created', { request_id: id, viewer: vt, scope }, link.profile_id);
    return { request_id: id, status: 'pending', expires_at: later(requestHours() * 3600e3) };
  }
  const reqView = (r) => ({ id: r.id, scope: r.scope, status: r.status, created_at: r.created_at, decided_at: r.decided_at, expires_at: r.expires_at, used_count: r.used_count, viewer_user: r.viewer_user, visit_id: r.viewer_visit_id });
  const requestsFor = ({ viewerTenant, visitId } = {}) => pdb.all('SELECT * FROM pa_share_requests WHERE viewer_tenant = ? AND viewer_visit_id = ? ORDER BY id DESC LIMIT 20', up(viewerTenant), visitId ?? null).map(fresh).map(reqView);
  function requestStatus({ viewerTenant, requestId } = {}) {
    const r = reqLoad(requestId);
    return r && r.viewer_tenant === up(viewerTenant) ? reqView(r) : null;
  }

  function fullRecord(o = {}) {
    const vt = up(o.viewerTenant), r = reqLoad(o.requestId), u = viewerOf(o.viewerUser);
    if (!r || r.viewer_tenant !== vt) fail(404, 'Không thấy yêu cầu');
    if (r.scope !== 'full') fail(400, 'Đây không phải yêu cầu xem hồ sơ đầy đủ');
    if (r.viewer_user !== u.id) fail(403, 'Chỉ người đã gửi yêu cầu được xem hồ sơ này');
    if (r.status === 'pending') fail(409, 'Bệnh nhân chưa duyệt yêu cầu', { status: r.status });
    if (r.status !== 'approved') fail(403, r.status === 'expired' ? 'Quyền xem đã hết hạn' : 'Bệnh nhân đã từ chối hoặc yêu cầu đã hủy', { status: r.status });
    let links = P.links({ profileId: r.profile_id }).filter(l => l.tenant_code !== vt);
    if (r.source_tenant) links = links.filter(l => l.tenant_code === r.source_tenant);
    const since = (() => { const d = new Date(); d.setMonth(d.getMonth() - fullMonths()); return d.toISOString().slice(0, 10); })();
    const got = [];
    for (const l of links) {
      try { const s = P.callTenant(l.tenant_code, (svc) => svc.pa_share?.fullRecord?.({ patientId: l.patient_id, since })); if (s) got.push({ link: l, data: { tenant_code: l.tenant_code, ...s } }); } catch { /* bỏ qua nguồn lỗi */ }
    }
    pdb.run('UPDATE pa_share_requests SET used_count = used_count + 1 WHERE id = ?', r.id);
    recordView({ profileId: r.profile_id, vt, user: o.viewerUser, what: 'full', basis: 'request:' + r.id, visit: { code: r.viewer_visit_code, id: r.viewer_visit_id },
      sources: got.map(g => ({ link: g.link, items: { visits: g.data.visits?.length ?? 0 } })) });
    return { request_id: r.id, expires_at: r.expires_at, sources: got.map(g => ({ ...g.data, clinic: g.data.clinic || tname(g.link.tenant_code) })) };
  }

  function emergency(o = {}) {
    const vt = up(o.viewerTenant), reason = String(o.reason ?? '').trim();
    if (!viewerEnabled(vt)) fail(403, 'Phòng khám chưa bật chia sẻ qua app bệnh nhân');
    if (reason.length < minReason()) fail(400, `Cần ghi lý do khẩn cấp (ít nhất ${minReason()} ký tự)`, { field: 'reason' });
    const link = linkOf(vt, o);
    if (!link) fail(409, 'Chỉ truy cập khẩn cấp được khi bệnh nhân đã liên kết tài khoản app với phòng khám này');
    if (!visitOpen(o.visit)) fail(409, 'Lượt khám đã đóng, không truy cập khẩn cấp được');
    const others = otherLinks(link, vt), got = collect(others, SCOPE_KEYS);
    recordView({ profileId: link.profile_id, vt, user: o.viewerUser, what: 'emergency', basis: 'emergency', visit: o.visit, reason, alwaysNotify: true,
      sources: got.map(g => ({ link: g.link, items: countItems(g.data) })) });
    audit(null, 'share_emergency', { viewer: vt, visit: o.visit?.code ?? null, sources: got.length }, link.profile_id);
    return { linked: true, consent: false, emergency: true, basis: 'emergency', sources_count: others.length, sources: got.map(g => g.data) };
  }

  function logImport(o = {}) {
    const vt = up(o.viewerTenant), link = linkOf(vt, o);
    if (!link) return { ok: false };
    const u = viewerOf(o.viewerUser);
    pdb.run('INSERT INTO pa_access_log(at, profile_id, viewer_tenant, viewer_user, viewer_name, viewer_role, source_tenant, what, basis, visit_ref, reason, items) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)',
      now(), link.profile_id, vt, u.id, u.name, u.role, null, 'import', o.reason === 'emergency' ? 'emergency' : 'import', o.visitRef ?? null, null, o.items ? JSON.stringify(o.items) : null);
    return { ok: true };
  }

  pctx.services.patients = Object.assign(pctx.services.patients || {}, { share: { summaryFor, requestAccess, requestStatus, requestsFor, fullRecord, emergency, logImport } });

  // ---------- Route: đồng ý chia sẻ ----------
  const textView = () => ({ version: textVersion(), title: T.TITLE, text: textBody(), draft: textVersion() === T.VERSION && !LG('consent_text', null) });
  pr.get('/api/patient/sharing', 'patient', (q) => {
    const p = P.profileFromQ(q);
    const links = P.links({ profileId: p.id });
    const clinics = links.map((l) => {
      let share = null;
      try { share = P.callTenant(l.tenant_code, (svc) => svc.pa_share?.enabled?.() ?? null); } catch { share = false; }
      return { code: l.tenant_code, name: l.tenant_name, share_enabled: share !== false };
    });
    const consents = activeConsents(p.id).map(consentView);
    return { profile_id: p.id, text: textView(), scopes: T.SCOPES, default_scopes: SCOPE_KEYS, clinics, consent: consents.find(c => c.target === '*') || null, consents,
      pending_requests: pdb.all("SELECT COUNT(*) n FROM pa_share_requests WHERE profile_id = ? AND status = 'pending' AND expires_at > ?", p.id, now())[0].n,
      full_access_hours: fullHours() };
  });
  // Bật/đổi (cần OTP xác nhận lại) hoặc rút (enabled: false, không cần OTP; consent_id để rút riêng một đồng ý).
  pr.put('/api/patient/sharing', 'patient', (q) => {
    const p = P.profileFromQ(q), b = q.body || {};
    if (b.enabled === false) {
      const n = b.consent_id != null ? withdraw(p.id, 'AND id = ?', Number(b.consent_id)) : withdraw(p.id);
      audit(q, 'share_consent_off', { profile_id: p.id, withdrawn: n });
      return { ok: true, withdrawn: n };
    }
    P.requireElevated(q);
    if (b.accept !== true) fail(400, 'Cần đọc và đồng ý văn bản chia sẻ', { field: 'accept' });
    if (String(b.text_version ?? '') !== textVersion()) fail(409, 'Văn bản đồng ý vừa được cập nhật, vui lòng đọc lại', { text_version: textVersion() });
    const links = P.links({ profileId: p.id }), codes = links.map(l => l.tenant_code);
    if (!links.length) fail(409, 'Hồ sơ này chưa liên kết phòng khám nào');
    const scopes = scopeList(b.scopes ?? SCOPE_KEYS);
    if (!scopes.length) fail(400, 'Chọn ít nhất một mục được chia sẻ', { field: 'scopes' });
    const target = b.target == null || b.target === '*' ? '*' : up(b.target);
    if (target !== '*' && !codes.includes(target)) fail(400, 'Phòng khám nhận không nằm trong các phòng khám đã liên kết', { field: 'target' });
    let sources = '*';
    if (b.sources != null && b.sources !== '*') {
      sources = [...new Set((Array.isArray(b.sources) ? b.sources : []).map(up))];
      if (!sources.length || sources.some(s => !codes.includes(s))) fail(400, 'Phòng khám nguồn không hợp lệ', { field: 'sources' });
    }
    withdraw(p.id, "AND via = 'app'");   // lựa chọn mới thay lựa chọn cũ của chính bệnh nhân; đồng ý riêng do duyệt yêu cầu (via request:N) giữ nguyên
    const id = grant({ profileId: p.id, target, sources, scopes, via: 'app' });
    audit(q, 'share_consent_on', { profile_id: p.id, consent_id: id, target, sources, scopes, text_version: textVersion() });
    return { ok: true, consent: consentView(pdb.get('SELECT * FROM pa_consents WHERE id = ?', id)) };
  });

  // ---------- Route: yêu cầu của phòng khám ----------
  const myProfileIds = (q) => pdb.all('SELECT id FROM pa_profiles WHERE account_id = ? AND deleted_at IS NULL', q.patient.id).map(r => r.id);
  const inList = (ids) => ids.map(() => '?').join(',') || 'NULL';
  const patReqView = (r) => ({ id: r.id, profile_id: r.profile_id, profile_name: P.profile(r.profile_id)?.full_name ?? null, viewer_tenant: r.viewer_tenant, viewer_clinic: tname(r.viewer_tenant),
    viewer_name: r.viewer_name, viewer_role: r.viewer_role, scope: r.scope, scope_label: r.scope === 'full' ? 'Hồ sơ đầy đủ (một lần)' : 'Tóm tắt sức khỏe', reason: dec(r.reason), source_tenant: r.source_tenant,
    source_name: r.source_tenant ? tname(r.source_tenant) : null, status: r.status, created_at: r.created_at, decided_at: r.decided_at, expires_at: r.expires_at, visit_code: r.viewer_visit_code });
  pr.get('/api/patient/share-requests', 'patient', (q) => {
    const ids = q.query.profile_id ? [P.ownProfile(q, q.query.profile_id).id] : myProfileIds(q);
    const rows = pdb.all(`SELECT * FROM pa_share_requests WHERE profile_id IN (${inList(ids)}) ORDER BY id DESC LIMIT 100`, ...ids).map(fresh);
    const items = rows.map(patReqView).filter(r => !q.query.status || r.status === q.query.status);
    return { pending: rows.filter(r => r.status === 'pending').length, items, text: textView(), scopes: T.SCOPES, full_access_hours: fullHours() };
  });
  const ownReq = (q) => {
    const r = reqLoad(q.params.id);
    if (!r || !myProfileIds(q).includes(r.profile_id)) fail(404, 'Không thấy yêu cầu');
    return r;
  };
  pr.post('/api/patient/share-requests/:id/approve', 'patient', (q) => {
    const r = ownReq(q);
    if (r.status !== 'pending') fail(409, r.status === 'expired' ? 'Yêu cầu đã hết hạn' : 'Yêu cầu đã được xử lý', { status: r.status });
    P.requireElevated(q);
    const b = q.body || {};
    if (r.scope === 'summary') {
      if (b.accept !== true) fail(400, 'Cần đọc và đồng ý văn bản chia sẻ', { field: 'accept' });
      if (String(b.text_version ?? '') !== textVersion()) fail(409, 'Văn bản đồng ý vừa được cập nhật, vui lòng đọc lại', { text_version: textVersion() });
      const scopes = scopeList(b.scopes ?? SCOPE_KEYS);
      if (!scopes.length) fail(400, 'Chọn ít nhất một mục được chia sẻ', { field: 'scopes' });
      const cid = grant({ profileId: r.profile_id, target: r.viewer_tenant, sources: '*', scopes, via: 'request:' + r.id });
      pdb.run("UPDATE pa_share_requests SET status = 'approved', decided_at = ? WHERE id = ?", now(), r.id);
      audit(q, 'share_request_approved', { request_id: r.id, scope: 'summary', consent_id: cid }, r.profile_id);
    } else {
      pdb.run("UPDATE pa_share_requests SET status = 'approved', decided_at = ?, expires_at = ? WHERE id = ?", now(), later(fullHours() * 3600e3), r.id);
      audit(q, 'share_request_approved', { request_id: r.id, scope: 'full', hours: fullHours() }, r.profile_id);
    }
    return { ok: true, request: patReqView(reqLoad(r.id)) };
  });
  pr.post('/api/patient/share-requests/:id/deny', 'patient', (q) => {
    const r = ownReq(q);
    if (r.status !== 'pending') fail(409, 'Yêu cầu đã được xử lý', { status: r.status });
    pdb.run("UPDATE pa_share_requests SET status = 'denied', decided_at = ? WHERE id = ?", now(), r.id);
    audit(q, 'share_request_denied', { request_id: r.id }, r.profile_id);
    return { ok: true, request: patReqView(reqLoad(r.id)) };
  });

  // ---------- Route: nhật ký "ai đã xem" ----------
  const BASIS = (b) => (b === 'emergency' ? 'Truy cập khẩn cấp' : String(b).startsWith('consent:') ? 'Theo đồng ý chia sẻ của bạn' : String(b).startsWith('request:') ? 'Bạn đã duyệt yêu cầu' : b === 'import' ? 'Nhập vào bệnh án' : b);
  pr.get('/api/patient/access-log', 'patient', (q) => {
    const ids = q.query.profile_id ? [P.ownProfile(q, q.query.profile_id).id] : myProfileIds(q);
    const lim = Math.min(Math.max(Number(q.query.limit) || 100, 1), 300);
    const rows = pdb.all(`SELECT * FROM pa_access_log WHERE profile_id IN (${inList(ids)}) ORDER BY id DESC LIMIT ?`, ...ids, lim);
    return { items: rows.map(r => ({ id: r.id, at: r.at, profile_id: r.profile_id, viewer_tenant: r.viewer_tenant, viewer_clinic: tname(r.viewer_tenant), viewer_name: r.viewer_name, viewer_role: r.viewer_role,
      source_tenant: r.source_tenant, source_clinic: r.source_tenant ? tname(r.source_tenant) : null, what: r.what, what_label: WHAT_LABEL[r.what] || r.what, basis: r.basis, basis_label: BASIS(r.basis),
      visit_ref: r.visit_ref, reason: dec(r.reason), items: json(r.items, null) })) };
  });

  P.meExtras.push((q) => ({ pending_share_requests: pdb.get(`SELECT COUNT(*) n FROM pa_share_requests WHERE status = 'pending' AND expires_at > ? AND profile_id IN (${inList(myProfileIds(q))})`, now(), ...myProfileIds(q)).n }));
}

module.exports = { name: 'patient_share', migrate, routes };
