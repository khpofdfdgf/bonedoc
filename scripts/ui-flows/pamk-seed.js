// Dữ liệu cho kịch bản pamk.js (Đợt 8, NF5): bệnh nhân PK001 đã đồng ý nhận tin khuyến mãi (có bằng chứng), tài khoản app đã liên kết hồ sơ đó,
// và một chiến dịch khuyến mãi kênh app (đã xác nhận nội dung). Trong khung giờ quảng cáo 7:00-22:00 tin vào hộp thư app ngay;
// ngoài khung giờ tin được hẹn sang sáng hôm sau (kịch bản bỏ qua bước nút dưới tin khuyến mãi).
//   node scripts/ui-check.js --build --entries patient,index --users none --seed scripts/ui-flows/pamk-seed.js --flow scripts/ui-flows/pamk.js --out "$env:KIROCREW_SCRATCH\pamk"
// Kết quả cho kịch bản nằm ở global.__mk. Liên kết (pa_links) chèn thẳng vào platform.db của máy chủ tạm (chỉ trong thư mục --out).
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const PHONE = '0909000300';

module.exports = async ({ base, login, log }) => {
  const i = process.argv.indexOf('--out');
  if (i < 0) throw new Error('pamk-seed cần --out để tìm platform.db của máy chủ tạm');
  const dbFile = path.join(path.resolve(process.argv[i + 1]), 'data', 'platform.db');
  const rec = await login('tieptan_kv1'), mgr = await login('quanly_kv1');
  const must = (r, what) => { if (r.status !== 200) throw new Error(`${what}: ${r.status} ${JSON.stringify(r.data)}`); return r.data; };

  const p = must(await rec.post('/api/reception/patients', { full_name: 'Phạm Thị Khuyến Mãi', dob: '1988-08-08', gender: 'female', phone: '0912000300', consent: true }), 'tạo bệnh nhân');
  const patientId = p.id ?? p.patient?.id;
  must(await rec.post('/api/crm/consent', { patient_id: patientId, action: 'grant', source: 'phieu_giay', evidence: 'Phiếu đồng ý số PAMK-1' }), 'ghi đồng ý tiếp thị');

  // Tài khoản app (OTP mô phỏng) rồi liên kết hồ sơ
  let cookie = '';
  const call = async (method, url, body) => {
    const r = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'clinic', ...(cookie ? { cookie } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
    for (const c of r.headers.getSetCookie()) { const kv = c.split(';')[0]; if (kv.startsWith('pt=')) cookie = kv; }
    return { status: r.status, data: await r.json().catch(() => ({})) };
  };
  const o = must(await call('POST', '/api/patient/auth/otp', { phone: PHONE }), 'gửi OTP');
  must(await call('POST', '/api/patient/auth/verify', { phone: PHONE, code: o.dev_code }), 'xác minh OTP');
  const terms = must(await call('GET', '/api/patient/terms'), 'điều khoản');
  must(await call('POST', '/api/patient/onboard', { full_name: 'Phạm Thị Khuyến Mãi', dob: '1988-08-08', gender: 'female', accept_terms: true, terms_version: terms.version }), 'hoàn tất đăng ký');
  const me = must(await call('GET', '/api/patient/me'), 'me');
  const db = new DatabaseSync(dbFile);
  db.exec('PRAGMA busy_timeout = 5000');
  db.prepare("INSERT INTO pa_links(profile_id, tenant_code, patient_id, patient_code, method, level) VALUES (?, 'PK001', ?, ?, 'staff', 'M1')").run(me.self_profile_id, patientId, p.code ?? 'BN');
  db.prepare('UPDATE pa_otps SET created_at = ?').run(new Date(Date.now() - 3 * 3600e3).toISOString());   // để kịch bản đăng nhập lại được ngay (giới hạn gửi lại mã)
  db.close();

  // Chiến dịch khuyến mãi qua app: quản lý xác nhận nội dung, chạy, gửi hộp thư đi
  const c = must(await mgr.post('/api/crm/campaigns', { name: 'Ưu đãi kịch bản pamk', kind: 'promo', channel: 'app', template: 'Ưu đãi khám sức khỏe tổng quát trong tháng này cho {ten}.' }), 'tạo chiến dịch');
  must(await mgr.post(`/api/crm/campaigns/${c.id}/confirm-ad`, { confirm: true, ref: 'KB-PAMK' }), 'xác nhận nội dung quảng cáo');
  const run = must(await mgr.post(`/api/crm/campaigns/${c.id}/run`, {}), 'chạy chiến dịch');
  const d = must(await mgr.post('/api/crm/outbox/dispatch', {}), 'gửi hộp thư đi');
  global.__mk = { phone: PHONE, patientId };
  log(`  (pamk-seed) bệnh nhân #${patientId}, chiến dịch #${c.id}: xếp ${run.queued ?? '?'} tin, gửi ${d.sent ?? 0}`);
};
