// Mô-đun nền tảng "patient_voucher": ví voucher trên app người bệnh (xem docs/modules/crm.md, docs/guide/app-nguoi-benh/vi-voucher.md).
// Dữ liệu voucher do từng phòng khám giữ (dịch vụ ctx.services.crm.wallet, modules/crm/wallet.js); nền tảng chỉ:
//   - chọn đúng hồ sơ phòng khám từ pa_links (patient_id KHÔNG BAO GIỜ nhận từ trình duyệt);
//   - giới hạn nhập mã sai (chống dò mã): theo tài khoản và theo IP, đếm trong CSDL nền tảng nên nhiều tiến trình máy chủ dùng chung;
//   - vẽ mã QR của voucher (nội dung = chính mã voucher, để máy quét hoặc gõ tay đều dùng được).
const QR = require('../../core/qr');
const { ipBucket } = require('../../core/ipbucket');

const WINDOW_MS = 3600e3;       // cửa sổ đếm: 1 giờ
const MAX_ACCOUNT = 10;         // nhập sai tối đa / tài khoản / giờ
const MAX_IP = 30;              // nhập sai tối đa / IP / giờ (nhiều người có thể chung một mạng)

function migrate(pdb) {
  pdb.exec(`
  -- Lần nhập mã voucher không thành công (chỉ lần sai mới ghi). Không lưu mã người dùng gõ.
  CREATE TABLE IF NOT EXISTS pa_voucher_tries(
    id INTEGER PRIMARY KEY, account_id INTEGER NOT NULL, ip TEXT, tenant_code TEXT, at TEXT NOT NULL);
  CREATE INDEX IF NOT EXISTS ix_pa_voucher_tries_acc ON pa_voucher_tries(account_id, at);
  CREATE INDEX IF NOT EXISTS ix_pa_voucher_tries_ip ON pa_voucher_tries(ip, at);
  `);
}

function routes(pr, pctx) {
  const { pdb, fail } = pctx;
  const P = pctx.patient;
  const now = () => new Date().toISOString();
  const ago = (ms) => new Date(Date.now() - ms).toISOString();
  const ipKey = (q) => ipBucket(q.ip) || 'unknown';

  // Xóa dữ liệu khi người dùng xóa tài khoản.
  P.dsrHooks?.delete?.push?.((accountId) => { pdb.run('DELETE FROM pa_voucher_tries WHERE account_id = ?', Number(accountId)); });

  const tooMany = (q) => {
    const since = ago(WINDOW_MS);
    if (pdb.get('SELECT COUNT(*) n FROM pa_voucher_tries WHERE account_id = ? AND at > ?', q.patient.id, since).n >= MAX_ACCOUNT
      || pdb.get('SELECT COUNT(*) n FROM pa_voucher_tries WHERE ip = ? AND at > ?', ipKey(q), since).n >= MAX_IP) {
      P.audit(q, 'voucher_claim_blocked', {}, q.patient.id, null);
      fail(429, 'Bạn đã nhập sai mã quá nhiều lần. Vui lòng thử lại sau 1 giờ hoặc hỏi phòng khám.');
    }
  };
  const noteFail = (q, tenantCodes) => {
    pdb.run('DELETE FROM pa_voucher_tries WHERE at < ?', ago(2 * WINDOW_MS));
    pdb.run('INSERT INTO pa_voucher_tries(account_id, ip, tenant_code, at) VALUES (?,?,?,?)', q.patient.id, ipKey(q), tenantCodes.join(',').slice(0, 200), now());
    P.audit(q, 'voucher_claim_fail', { clinics: tenantCodes }, q.patient.id, tenantCodes[0] ?? null);
  };

  const linksOf = (q, profile, tenantCode) => P.links({ profileId: profile.id }).filter((l) => !tenantCode || l.tenant_code === String(tenantCode).toUpperCase());
  const NO_LINK = 'Bạn chưa liên kết phòng khám nào. Vào Tài khoản, chọn "Nhận hồ sơ" hoặc "Mã của tôi" để liên kết hồ sơ trước, rồi nhập mã lại.';

  // Ví voucher của hồ sơ đang chọn: mỗi phòng khám đã liên kết một mục.
  pr.get('/api/patient/vouchers', 'patient', (q) => {
    const profile = P.profileFromQ(q);
    const { items, errors } = P.gather(profile.id, (s, l) => (s.crm?.wallet ? s.crm.wallet.list({ patientId: l.patient_id }) : null));
    const linked = P.links({ profileId: profile.id }).length;
    return { profile_id: profile.id, linked, clinics: items, errors, notice: linked ? null : NO_LINK };
  });

  // Nhập mã: thử ở phòng khám được chọn, hoặc lần lượt mọi phòng khám đã liên kết.
  pr.post('/api/patient/vouchers/claim', 'patient', (q) => {
    const profile = P.profileFromQ(q);
    const code = String(q.body.code ?? '').slice(0, 64);
    if (!code.trim()) fail(400, 'Nhập mã voucher', { field: 'code' });
    const links = linksOf(q, profile, q.body.tenant_code);
    if (!links.length) fail(409, q.body.tenant_code ? 'Bạn chưa liên kết phòng khám này.' : NO_LINK, { need_link: true });
    tooMany(q);
    const errs = [];
    for (const l of links) {
      try {
        const res = P.callTenant(l.tenant_code, (s) => {
          if (!s.crm?.wallet) fail(404, 'Phòng khám chưa dùng voucher');
          return s.crm.wallet.claim({ patientId: l.patient_id, accountId: q.patient.id, code });
        }, { write: true });
        return { ...res, tenant_code: l.tenant_code, tenant_name: l.tenant_name };
      } catch (e) { errs.push({ status: e.status ?? 500, message: e.status ? e.message : 'Lỗi khi kiểm tra mã', clinic: l.tenant_code }); }
    }
    noteFail(q, links.map((l) => l.tenant_code));
    // Có phòng khám báo lỗi cụ thể (hết hạn, đã dùng...) thì nói rõ; còn lại "mã không đúng".
    const specific = errs.find((e) => e.status === 409 || e.status === 400);
    const e = specific || errs[0];
    fail(e.status === 500 ? 502 : e.status, e.message, { field: 'code', clinic: e.clinic });
  });

  // Một voucher để hiện mã: kèm mã QR (nội dung là chính mã). Chỉ voucher của hồ sơ này.
  pr.get('/api/patient/vouchers/:tenant/:code', 'patient', (q) => {
    const profile = P.profileFromQ(q);
    const l = linksOf(q, profile, q.params.tenant)[0] || fail(404, 'Không thấy voucher');
    const v = P.callTenant(l.tenant_code, (s) => (s.crm?.wallet ? s.crm.wallet.get({ patientId: l.patient_id, code: q.params.code }) : fail(404, 'Không thấy voucher')));
    return { ...v, tenant_code: l.tenant_code, tenant_name: l.tenant_name, qr_svg: QR.svg(v.code, 6) };
  });

  // Đổi điểm lấy voucher (chỉ khi phòng khám bật).
  pr.post('/api/patient/vouchers/points', 'patient', (q) => {
    const profile = P.profileFromQ(q);
    const l = linksOf(q, profile, q.body.tenant_code)[0] || fail(409, NO_LINK);
    const res = P.callTenant(l.tenant_code, (s) => (s.crm?.wallet ? s.crm.wallet.convertPoints({ patientId: l.patient_id, accountId: q.patient.id, points: q.body.points }) : fail(409, 'Phòng khám chưa dùng đổi điểm')), { write: true });
    P.audit(q, 'voucher_points_convert', { points: res.points, amount_vnd: res.amount_vnd }, q.patient.id, l.tenant_code);
    return { ...res, tenant_code: l.tenant_code, tenant_name: l.tenant_name };
  });
}

module.exports = { name: 'patient_voucher', migrate, routes, MAX_ACCOUNT, MAX_IP };
