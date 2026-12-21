// Module "Liên kết app bệnh nhân" (nhóm LK, Đợt 3): phía PHÒNG KHÁM của việc liên kết hồ sơ với tài khoản app.
// Nền tảng giữ liên kết (platform/modules/patient_link.js); module này: mã nhận hồ sơ dùng một lần (phiếu, đơn thuốc), tra trạng thái,
// gửi yêu cầu liên kết cho nhân viên, hủy liên kết, và dịch vụ ctx.services.pa_link cho nền tảng gọi. Xem docs/modules/pa_link.md.
// Chế độ một phòng khám (không có nền tảng): các route trả 503 "Cần chạy chế độ nền tảng".
const crypto = require('node:crypto');
const { svg: qrSvg } = require('../core/qr');
const PA = require('./pa/common');

const READ = ['receptionist', 'manager', 'cashier'];   // xem trạng thái, in phiếu nhận hồ sơ
const REQ = ['receptionist', 'manager'];               // gửi yêu cầu liên kết
const UNLINK = ['manager'];                            // hủy liên kết
const AL = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';        // không có I, O, 0, 1
const PHONE_RE = /^0(3|5|7|8|9)\d{8}$/;
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const isoNow = () => new Date().toISOString();
const isoLater = (ms) => new Date(Date.now() + ms).toISOString();
const dmy = (iso) => { const d = new Date(iso); return isNaN(d) ? '' : `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`; };
const normPhone = (s) => { const d = String(s ?? '').replace(/\D/g, ''); return d.startsWith('84') && d.length >= 11 ? '0' + d.slice(2) : d; };
const HOST_RE = /^[A-Za-z0-9.\-]+(:\d{1,5})?$/;

module.exports = {
  name: 'pa_link',
  feature: 'patient_app',
  menu: [{ key: 'pa_links', label: 'Liên kết app bệnh nhân', roles: REQ, icon: 'link', group: 'reception', order: 60 }],
  migrate(db) {
    db.exec(`
    -- Mã nhận hồ sơ trên app (cách A). Tra cứu bằng băm; code_enc (mã hóa theo khóa phòng khám) để in lại cùng mã trong hạn.
    CREATE TABLE IF NOT EXISTS pa_claim_tokens(
      id INTEGER PRIMARY KEY, token_hash TEXT NOT NULL UNIQUE, code_enc TEXT, patient_id INTEGER NOT NULL REFERENCES patients(id),
      via TEXT NOT NULL DEFAULT 'slip',                 -- slip | prescription | receipt
      created_by INTEGER, created_by_name TEXT, created_at TEXT NOT NULL, expires_at TEXT NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0, cancelled_at TEXT, used_at TEXT, used_by_account INTEGER);
    CREATE INDEX IF NOT EXISTS ix_pa_claim_tokens_patient ON pa_claim_tokens(patient_id, id);
    `);
  },
  routes(r, ctx) {
    const { db, fail } = ctx;
    const tenantCode = () => ctx.platform?.code ?? ctx.tenant?.code ?? null;
    const links = () => ctx.platform?.services?.patients?.links ?? null;
    const needPlatform = () => { const l = links(); if (!l) fail(503, 'Cần chạy chế độ nền tảng để liên kết với app bệnh nhân'); return l; };
    const lg = (k, d) => { try { const v = ctx.legal.get().patient_app_link?.[k]; return v === undefined || v === null ? d : v; } catch { return d; } };
    const maxAttempts = () => Number(lg('claim_max_attempts', 5));
    const contactPhone = (p) => [p.phone, p.guardian_phone].map(normPhone).find((x) => PHONE_RE.test(x)) ?? null;
    const staffOf = (q) => ({ id: q.user.id, name: q.user.full_name || q.user.username });
    const OUT = 'Hồ sơ thuộc khu vực ngoài phạm vi của bạn';

    // Hồ sơ chính (đã giải gộp) trong phạm vi khu vực của người dùng.
    const ownPatient = (q, id) => {
      const p = PA.resolvePatient(db, id);
      if (!p) fail(404, 'Không thấy bệnh nhân');
      if (q.scope && !q.scope.has(p.branch_id || 1, 'patients')) fail(403, OUT);
      return p;
    };
    const inScope = (q, patientId) => { const p = db.get('SELECT branch_id FROM patients WHERE id = ?', patientId); return !!p && (!q.scope || q.scope.has(p.branch_id || 1, 'patients')); };

    // ---------- Mã nhận hồ sơ ----------
    const hashOf = (full) => ctx.crypto.blindHash('claim:' + full);
    const newCode = () => `${tenantCode()}-${Array.from({ length: 12 }, () => AL[crypto.randomInt(AL.length)]).join('')}`;
    // Mã đang còn hạn của bệnh nhân (dùng lại nếu còn > 1 ngày), hoặc tạo mới. fresh: hủy mã cũ, tạo mã mới.
    function issue({ patientId, user, via, fresh }) {
      const ids = PA.patientIds(db, patientId);
      const ph = ids.map(() => '?').join(',');
      if (!fresh) {
        const t = db.get(`SELECT * FROM pa_claim_tokens WHERE patient_id IN (${ph}) AND used_at IS NULL AND cancelled_at IS NULL AND expires_at > ? AND code_enc IS NOT NULL ORDER BY id DESC LIMIT 1`, ...ids, isoLater(864e5));
        if (t) { const code = ctx.crypto.decrypt(t.code_enc); if (code) return { code, expires_at: t.expires_at }; }
      }
      db.run(`UPDATE pa_claim_tokens SET cancelled_at = ? WHERE patient_id IN (${ph}) AND used_at IS NULL AND cancelled_at IS NULL`, isoNow(), ...ids);
      const days = Math.max(1, Math.min(365, Number(PA.setting(db, 'patientapp.claim_days')) || 30));
      const exp = isoLater(days * 864e5);
      const code = newCode();
      db.run('INSERT INTO pa_claim_tokens(token_hash, code_enc, patient_id, via, created_by, created_by_name, created_at, expires_at) VALUES (?,?,?,?,?,?,?,?)',
        hashOf(code), ctx.crypto.encrypt(code), Number(patientId), via, user?.id ?? null, user ? (user.full_name || user.username) : null, isoNow(), exp);
      return { code, expires_at: exp };
    }
    // URL trong QR: <origin>/app#link_claim?c=<mã>. origin: reception.public_url hoặc Host của yêu cầu (chỉ http(s)://host[:port]).
    function claimUrl(code, headers = {}) {
      let o = String(db.get("SELECT value FROM settings WHERE key = 'reception.public_url'")?.value ?? '').replace(/\/+$/, '');
      if (!/^https?:\/\/[A-Za-z0-9.\-]+(:\d{1,5})?$/.test(o)) {
        const host = String(headers.host ?? '');
        const local = /^(localhost|127\.|\[?::1)/.test(host);
        const proto = headers['x-forwarded-proto'] === 'https' ? 'https' : local ? 'http' : 'https';
        o = HOST_RE.test(host) ? `${proto}://${host}` : '';
      }
      return `${o}/app#link_claim?c=${code}`;
    }
    const sized = (svg, n) => String(svg || '').replace(/width="\d+" height="\d+"/, `width="${n}" height="${n}"`);
    const linkedAny = (patientId) => {
      const l = links(); if (!l) return false;
      return PA.patientIds(db, patientId).some((id) => l.statusFor({ tenantCode: tenantCode(), patientId: id }).linked);
    };

    // ---------- Dịch vụ cho nền tảng và module khác ----------
    ctx.services.pa_link = {
      // Tra mã (hoặc theo id). Trả { state: ok|used|cancelled|expired, token_id, patient_id, full_name, dob, phone } | null. Chỉ nền tảng dùng, không trả ra trình duyệt.
      claimInfo(token, tokenId) {
        let row = null;
        if (tokenId != null) row = db.get('SELECT * FROM pa_claim_tokens WHERE id = ?', Number(tokenId));
        else {
          const full = String(token ?? '').toUpperCase().replace(/\s/g, '');
          if (!new RegExp(`^${tenantCode()}-[A-HJ-NP-Z2-9]{12}$`).test(full)) return null;   // mã của phòng khám khác: không dò
          row = db.get('SELECT * FROM pa_claim_tokens WHERE token_hash = ?', hashOf(full));
        }
        if (!row) return null;
        const p = PA.resolvePatient(db, row.patient_id);
        if (!p) return null;
        const state = row.used_at ? 'used' : row.cancelled_at ? 'cancelled' : row.expires_at <= isoNow() ? 'expired' : 'ok';
        return { state, token_id: row.id, patient_id: p.id, full_name: p.full_name, dob: p.dob, phone: contactPhone(p) };
      },
      // Nhập sai: đếm; đủ số lần thì hủy mã.
      claimAttempt(tokenId) {
        const row = db.get('SELECT * FROM pa_claim_tokens WHERE id = ?', Number(tokenId));
        if (!row) return { attempts: 0, locked: true };
        const n = row.attempts + 1, lock = n >= maxAttempts() || !!row.cancelled_at;
        db.run('UPDATE pa_claim_tokens SET attempts = ?, cancelled_at = COALESCE(cancelled_at, ?) WHERE id = ?', n, lock ? isoNow() : null, row.id);
        PA.appAudit(db, 'patient_app_claim_fail', 'patient', row.patient_id, { token_id: row.id, attempts: n, locked: lock });
        return { attempts: n, locked: lock };
      },
      // Dùng mã (một lần): nguyên tử, thất bại nếu đã dùng/hủy/hết hạn.
      claimConsume(tokenId, { accountId } = {}) {
        const row = db.get('SELECT * FROM pa_claim_tokens WHERE id = ?', Number(tokenId));
        const n = row ? db.run('UPDATE pa_claim_tokens SET used_at = ?, used_by_account = ? WHERE id = ? AND used_at IS NULL AND cancelled_at IS NULL AND expires_at > ?', isoNow(), accountId ?? null, row.id, isoNow()).changes : 0;
        if (!n) return { ok: false };
        PA.appAudit(db, 'patient_app_link', 'patient', row.patient_id, { account_id: accountId, method: 'claim', level: 'M0', via: row.via });
        return { ok: true, patient_id: row.patient_id };
      },
      // Thông tin hồ sơ cho nền tảng (gợi ý tên, so ngày sinh, SĐT gửi OTP). Không trả ra trình duyệt.
      patientCard(patientId) {
        const p = PA.resolvePatient(db, patientId);
        return p ? { id: p.id, code: p.code, full_name: p.full_name, dob: p.dob, phone: contactPhone(p), branch_id: p.branch_id || 1 } : null;
      },
      // Nhật ký của phòng khám cho thao tác liên kết do bệnh nhân làm trên nền tảng.
      noteLink({ patientId, action, detail } = {}) { if (patientId != null) PA.appAudit(db, action || 'patient_app_link', 'patient', patientId, detail ?? null); },
      // Khối HTML "Nhận hồ sơ trên app" cho đơn thuốc/phiếu in. '' khi: không chạy nền tảng, đã liên kết, tắt cài đặt, hồ sơ không có SĐT di động.
      claimBlock({ patientId, user, headers, via = 'prescription' } = {}) {
        try {
          if (!links() || !ctx.hasFeature('patient_app') || PA.setting(db, 'patientapp.enabled') === '0') return '';
          if (via === 'prescription' && PA.setting(db, 'patientapp.claim_on_prescription') === '0') return '';
          const p = PA.resolvePatient(db, patientId);
          if (!p || !contactPhone(p) || linkedAny(p.id)) return '';
          const t = issue({ patientId: p.id, user, via, fresh: false });
          const url = claimUrl(t.code, headers || {});
          let qr = ''; try { qr = sized(qrSvg(url, 3), 96); } catch { /* QR quá dài: chỉ in mã */ }
          return `<div class="pa-claim" style="margin-top:12px;padding:8px;border:1px dashed #666;display:flex;gap:10px;align-items:center;break-inside:avoid">`
            + (qr ? `<div style="width:96px;height:96px;flex:none">${qr}</div>` : '')
            + `<div style="font-size:12px;line-height:1.4"><b>Nhận hồ sơ trên app bệnh nhân</b><br>Quét mã QR hoặc mở app, chọn "Nhận hồ sơ" và nhập mã: <b style="font-family:monospace;font-size:14px">${esc(t.code)}</b>`
            + `<br>Mã dùng một lần, hết hạn ngày ${esc(dmy(t.expires_at))}. Cần ngày sinh và mã xác thực gửi về số điện thoại đã đăng ký tại phòng khám.</div></div>`;
        } catch { return ''; }
      },
    };

    // ---------- Route ----------
    // Trạng thái liên kết của một bệnh nhân (gộp cả hồ sơ phụ đã gộp).
    r.get('/api/pa-link/patients/:id', READ, (q) => {
      const p = ownPatient(q, q.params.id);
      const l = links();
      if (!l) return { platform: false, linked: false, message: 'Cần chạy chế độ nền tảng để liên kết với app bệnh nhân' };
      const all = PA.patientIds(db, p.id).map((id) => l.statusFor({ tenantCode: tenantCode(), patientId: id }));
      const lk = all.flatMap((s) => s.links), pend = all.flatMap((s) => s.pending);
      return { platform: true, patient: { id: p.id, code: p.code, full_name: p.full_name }, linked: lk.length > 0, level: lk[0]?.level ?? null, links: lk, pending: pend,
        has_phone: !!contactPhone(p), claim_days: Number(PA.setting(db, 'patientapp.claim_days')) || 30,
        can_request: REQ.some((x) => q.user.allowed([x])), can_unlink: q.user.allowed(UNLINK) };
    });
    // Tạo (hoặc lấy lại) mã nhận hồ sơ và dữ liệu in phiếu. regenerate: hủy mã cũ, cấp mã mới.
    r.post('/api/pa-link/patients/:id/claim-slip', READ, (q) => {
      needPlatform();
      const p = ownPatient(q, q.params.id);
      if (linkedAny(p.id)) fail(409, 'Hồ sơ này đã liên kết với một tài khoản app');
      if (!contactPhone(p)) fail(422, 'Hồ sơ chưa có số điện thoại di động nên bệnh nhân chưa nhận được mã xác thực. Cập nhật số điện thoại hoặc dùng cách liên kết bằng "Mã của tôi".');
      const t = issue({ patientId: p.id, user: q.user, via: 'slip', fresh: q.body.regenerate === true });
      const url = claimUrl(t.code, q.headers);
      let qr_svg = null; try { qr_svg = qrSvg(url, 5); } catch { /* chỉ in mã gõ tay */ }
      q.audit('pa_link_slip', 'patient', p.id, { regenerate: q.body.regenerate === true });
      return { code: t.code, qr_url: url, qr_svg, expires_at: t.expires_at, claim_days: Number(PA.setting(db, 'patientapp.claim_days')) || 30,
        clinic: { code: tenantCode(), name: PA.clinicName(db, ctx.tenant) }, patient: { code: p.code, full_name: p.full_name } };
    });
    // Gửi yêu cầu liên kết cho bệnh nhân đã có app (cách B): theo "Mã của tôi" hoặc SĐT trong hồ sơ.
    r.post('/api/pa-link/patients/:id/request', REQ, (q) => {
      const l = needPlatform();
      const p = ownPatient(q, q.params.id);
      const idChecked = q.body.id_checked === true;
      const patient = { id: p.id, code: p.code, full_name: p.full_name, dob: p.dob };
      let out;
      if (q.body.code) out = l.requestByCode({ tenantCode: tenantCode(), code: q.body.code, patient, staff: staffOf(q), idChecked });
      else {
        const have = [p.phone, p.guardian_phone].map(normPhone).filter(Boolean);
        const phone = normPhone(q.body.phone || contactPhone(p));
        if (!phone) fail(400, 'Nhập mã của bệnh nhân hoặc chọn tìm theo số điện thoại trong hồ sơ', { field: 'code' });
        if (!have.includes(phone)) fail(422, 'Số điện thoại không trùng với số lưu trong hồ sơ bệnh nhân', { field: 'phone' });
        out = l.requestByPhone({ tenantCode: tenantCode(), phone, patient, staff: staffOf(q), idChecked });
      }
      q.audit('pa_link_request', 'patient', p.id, { kind: q.body.code ? 'code' : 'phone', id_checked: idChecked, status: out.status, request_id: out.request_id ?? null });
      return out;
    });
    // Tổng quan cho trang nhân viên: yêu cầu đã gửi + liên kết gần đây (chỉ hồ sơ trong phạm vi khu vực của người xem).
    r.get('/api/pa-link/overview', REQ, (q) => {
      const l = needPlatform();
      const decorate = (x) => {
        const p = db.get('SELECT id, code, full_name, branch_id FROM patients WHERE id = ?', x.patient_id);
        return p && (!q.scope || q.scope.has(p.branch_id || 1, 'patients')) ? { ...x, patient_code: p.code, patient_name: p.full_name } : null;
      };
      return { requests: l.listRequests({ tenantCode: tenantCode(), limit: 200 }).map(decorate).filter(Boolean).slice(0, 100),
        links: l.recentLinks({ tenantCode: tenantCode(), limit: 200 }).map(decorate).filter(Boolean).slice(0, 100), can_unlink: q.user.allowed(UNLINK) };
    });
    r.get('/api/pa-link/requests', REQ, (q) => {
      const l = needPlatform();
      const p = q.query.patient_id ? ownPatient(q, q.query.patient_id) : null;
      const ids = p ? PA.patientIds(db, p.id) : [null];
      return ids.flatMap((id) => l.listRequests({ tenantCode: tenantCode(), patientId: id ?? undefined, limit: 100 })).filter((x) => p || inScope(q, x.patient_id));
    });
    r.post('/api/pa-link/requests/:id/cancel', REQ, (q) => {
      const l = needPlatform();
      const row = l.listRequests({ tenantCode: tenantCode(), limit: 300 }).find((x) => x.id === Number(q.params.id));
      if (!row) fail(404, 'Không thấy yêu cầu');
      if (!inScope(q, row.patient_id)) fail(403, OUT);
      const out = l.cancelRequest({ tenantCode: tenantCode(), requestId: row.id, staff: staffOf(q) });
      q.audit('pa_link_request_cancel', 'patient', row.patient_id, { request_id: row.id });
      return out;
    });
    // Hủy liên kết (quản lý, bắt buộc lý do). Phòng khám vẫn giữ bệnh án; chỉ ngừng hiện trên app.
    r.post('/api/pa-link/patients/:id/unlink', UNLINK, (q) => {
      const l = needPlatform();
      const p = ownPatient(q, q.params.id);
      const reason = String(q.body.reason ?? '').trim();
      if (!reason) fail(400, 'Cần ghi lý do hủy liên kết', { field: 'reason' });
      let revoked = 0;
      for (const id of PA.patientIds(db, p.id)) revoked += l.unlinkByClinic({ tenantCode: tenantCode(), patientId: id, staff: staffOf(q), reason }).revoked;
      if (!revoked) fail(404, 'Hồ sơ này chưa liên kết với app');
      q.audit('pa_link_unlink', 'patient', p.id, { reason, revoked });
      return { ok: true, revoked };
    });
  },
};
