// Dữ liệu cho kịch bản pathuoc.js (nhóm TH): một bệnh nhân ở PK001 có đơn thuốc do bác sĩ kê qua API, và một tài khoản app đã liên kết hồ sơ đó.
//   node scripts/ui-check.js --build --entries patient,index --users none --seed scripts/ui-flows/pathuoc-seed.js --flow scripts/ui-flows/pathuoc.js --out "$env:KIROCREW_SCRATCH\w3-TH\flow"
// Kết quả cho kịch bản nằm ở global.__th. Liên kết (pa_links) chèn thẳng vào platform.db của máy chủ tạm (chỉ trong thư mục --out).
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const PHONE = '0909000200';

module.exports = async ({ base, login, log }) => {
  const i = process.argv.indexOf('--out');
  if (i < 0) throw new Error('pathuoc-seed cần --out để tìm platform.db của máy chủ tạm');
  const dbFile = path.join(path.resolve(process.argv[i + 1]), 'data', 'platform.db');
  const rec = await login('tieptan_kv1'), doc = await login('bacsi_kv1');
  const must = (r, what) => { if (r.status !== 200) throw new Error(`${what}: ${r.status} ${JSON.stringify(r.data)}`); return r.data; };

  const p = must(await rec.post('/api/reception/patients', { full_name: 'Lê Thị Thuốc Thử', dob: '1975-03-09', gender: 'female', phone: '0912000200', consent: true }), 'tạo bệnh nhân');
  const patientId = p.id ?? p.patient?.id;
  const v = must(await rec.post('/api/reception/visits', { patient_id: patientId, reason: 'Tăng huyết áp, đau họng' }), 'đăng ký khám');
  const visitId = v.visit_id ?? v.id ?? v.visit?.id;
  const st = must(await doc.post(`/api/clinical/visits/${visitId}/start`), 'bác sĩ gọi khám');
  must(await doc.put(`/api/clinical/encounters/${st.encounter_id}`, { dx_primary_icd: 'J06.9', reason: 'Đau họng' }), 'chẩn đoán');
  const drugs = must(await doc.get('/api/clinical/drugs?q='), 'danh mục thuốc').filter(d => d.strength && d.control_class === 'normal').slice(0, 2);
  if (drugs.length < 2) throw new Error('danh mục thuốc mẫu không đủ 2 thuốc có hàm lượng');
  const rx = must(await doc.post(`/api/clinical/encounters/${st.encounter_id}/prescribe`, { advice: 'Uống sau ăn, uống đủ nước',
    items: [{ drug_id: drugs[0].id, per_dose: 1, times_per_day: 3, days: 7, route: drugs[0].route || 'uống', instructions: 'Uống sau ăn' },
      { drug_id: drugs[1].id, per_dose: 1, times_per_day: 2, days: 5, route: drugs[1].route || 'uống' }] }), 'kê đơn');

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
  must(await call('POST', '/api/patient/onboard', { full_name: 'Lê Thị Thuốc Thử', dob: '1975-03-09', gender: 'female', accept_terms: true, terms_version: terms.version }), 'hoàn tất đăng ký');
  const me = must(await call('GET', '/api/patient/me'), 'me');
  const db = new DatabaseSync(dbFile);
  db.exec('PRAGMA busy_timeout = 5000');
  db.prepare("INSERT INTO pa_links(profile_id, tenant_code, patient_id, patient_code, method, level) VALUES (?, 'PK001', ?, ?, 'staff', 'M1')").run(me.self_profile_id, patientId, p.code ?? 'BN');
  db.prepare('UPDATE pa_otps SET created_at = ?').run(new Date(Date.now() - 3 * 3600e3).toISOString());   // để kịch bản đăng nhập lại được ngay (giới hạn gửi lại mã)
  db.close();
  global.__th = { phone: PHONE, patientId, drugs: drugs.map(d => d.name), rx: rx.prescriptions.map(x => x.code) };
  log(`  (pathuoc-seed) bệnh nhân #${patientId}, đơn ${global.__th.rx.join(', ')}, thuốc: ${global.__th.drugs.join(' / ')}`);
};
