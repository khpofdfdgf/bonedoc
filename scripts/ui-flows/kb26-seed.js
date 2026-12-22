// Dữ liệu cho kịch bản kb26.js (nhóm KB, Đợt 9b): một bệnh nhân ở PK001 đang theo dõi bệnh mạn tính, có đơn thuốc 7 ngày (sắp hết theo cấu hình nhắc trước 6 ngày: kê hôm nay 7 ngày thì còn 6 ngày),
// một tài khoản app đã liên kết hồ sơ đó; bộ nhắc KB-26 chạy một lần (qua API quản lý) nên hộp thư app có tin "Nhắc tái khám, lấy thuốc".
//   node scripts/ui-check.js --build --entries patient,index --users none --seed scripts/ui-flows/kb26-seed.js --flow scripts/ui-flows/kb26.js --out "$env:KIROCREW_SCRATCH\kb-kb26"
// Giờ yên tĩnh (21:00-07:00) chặn bộ nhắc theo giờ máy, nên seed tắt khung này trực tiếp trong CSDL phòng khám của máy chủ tạm (chỉ trong thư mục --out).
// Kết quả cho kịch bản ở global.__kb. Liên kết (pa_links) chèn thẳng vào platform.db của máy chủ tạm.
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const PHONE = '0909000260';

// Tìm tệp CSDL phòng khám (có bảng settings + prescriptions) trong thư mục dữ liệu của máy chủ tạm.
function tenantDbFile(dir) {
  const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : /\.(db|sqlite3?)$/.test(e.name) ? [path.join(d, e.name)] : []));
  for (const f of walk(dir)) {
    let db;
    try { db = new DatabaseSync(f); const t = new Set(db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((x) => x.name)); if (t.has('settings') && t.has('prescriptions')) { db.close(); return f; } db.close(); } catch { try { db?.close(); } catch { /* bỏ qua */ } }
  }
  throw new Error('không thấy CSDL phòng khám trong ' + dir);
}

module.exports = async ({ base, login, log }) => {
  const i = process.argv.indexOf('--out');
  if (i < 0) throw new Error('kb26-seed cần --out để tìm CSDL của máy chủ tạm');
  const dataDir = path.join(path.resolve(process.argv[i + 1]), 'data');
  const rec = await login('tieptan_kv1'), doc = await login('bacsi_kv1'), mgr = await login('quanly_kv1');
  const must = (r, what) => { if (r.status !== 200) throw new Error(`${what}: ${r.status} ${JSON.stringify(r.data)}`); return r.data; };

  const p = must(await rec.post('/api/reception/patients', { full_name: 'Trần Văn Mạn Tính', dob: '1960-03-09', gender: 'male', phone: '0912000260', consent: true }), 'tạo bệnh nhân');
  const patientId = p.id ?? p.patient?.id;
  const v = must(await rec.post('/api/reception/visits', { patient_id: patientId, reason: 'Tái khám định kỳ' }), 'đăng ký khám');
  const visitId = v.visit_id ?? v.id ?? v.visit?.id;
  const st = must(await doc.post(`/api/clinical/visits/${visitId}/start`), 'bác sĩ gọi khám');
  must(await doc.put(`/api/clinical/encounters/${st.encounter_id}`, { dx_primary_icd: 'I10', reason: 'Tái khám định kỳ' }), 'chẩn đoán');
  must(await doc.post(`/api/clinical/patients/${patientId}/chronic`, { icd: 'I10' }), 'theo dõi bệnh mạn tính');
  const drug = must(await doc.get('/api/clinical/drugs?q='), 'danh mục thuốc').find((d) => d.strength && d.control_class === 'normal');
  if (!drug) throw new Error('danh mục thuốc mẫu không có thuốc có hàm lượng');
  const rx = must(await doc.post(`/api/clinical/encounters/${st.encounter_id}/prescribe`, { advice: 'Uống đều mỗi ngày', items: [{ drug_id: drug.id, per_dose: 1, times_per_day: 1, days: 7, route: drug.route || 'uống' }] }), 'kê đơn');
  must(await mgr.put('/api/clinical/refills/config', { days: 6 }), 'đặt số ngày nhắc trước');

  // Tắt khung yên tĩnh của máy chủ tạm rồi chạy bộ nhắc một lần
  const tdb = new DatabaseSync(tenantDbFile(dataDir));
  tdb.exec('PRAGMA busy_timeout = 5000');
  tdb.prepare("INSERT INTO settings(key, value) VALUES ('reception.quiet_hours', '') ON CONFLICT(key) DO UPDATE SET value = excluded.value").run();
  tdb.close();

  // Tài khoản app (OTP mô phỏng) rồi liên kết hồ sơ
  let cookie = '';
  const call = async (method, url, body) => {
    const r = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'clinic', ...(cookie ? { cookie } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
    for (const c of r.headers.getSetCookie()) { const kv = c.split(';')[0]; if (kv.startsWith('pt=')) cookie = kv; }
    return { status: r.status, data: await r.json().catch(() => ({})) };
  };
  const o = must(await call('POST', '/api/patient/auth/otp', { phone: PHONE }), 'gọi OTP');
  must(await call('POST', '/api/patient/auth/verify', { phone: PHONE, code: o.dev_code }), 'xác minh OTP');
  const terms = must(await call('GET', '/api/patient/terms'), 'điều khoản');
  must(await call('POST', '/api/patient/onboard', { full_name: 'Trần Văn Mạn Tính', dob: '1960-03-09', gender: 'male', accept_terms: true, terms_version: terms.version }), 'hoàn tất đăng ký');
  const me = must(await call('GET', '/api/patient/me'), 'me');
  const pdb = new DatabaseSync(path.join(dataDir, 'platform.db'));
  pdb.exec('PRAGMA busy_timeout = 5000');
  pdb.prepare("INSERT INTO pa_links(profile_id, tenant_code, patient_id, patient_code, method, level) VALUES (?, 'PK001', ?, ?, 'staff', 'M1')").run(me.self_profile_id, patientId, p.code ?? 'BN');
  pdb.prepare('UPDATE pa_otps SET created_at = ?').run(new Date(Date.now() - 3 * 3600e3).toISOString());   // để kịch bản đăng nhập lại được ngay
  pdb.close();

  const run = must(await mgr.post('/api/clinical/refills/run'), 'chạy bộ nhắc');
  if (run.sent_app !== 1) throw new Error('bộ nhắc không gửi qua app: ' + JSON.stringify(run));
  const list = must(await mgr.get('/api/clinical/refills'), 'danh sách sắp hết thuốc');
  const mine = list.items.find((x) => x.patient_id === patientId);
  if (!mine || mine.notice?.status !== 'sent') throw new Error('danh sách nhân viên thiếu đơn đã nhắc: ' + JSON.stringify(list.items));
  global.__kb = { phone: PHONE, patientId, drug: drug.name, rx: rx.prescriptions.map((x) => x.code), listed: mine };
  log(`  (kb26-seed) bệnh nhân #${patientId}, đơn ${global.__kb.rx.join(', ')} còn ${mine.days_left} ngày, đã nhắc qua ${mine.notice.channel}`);
};
