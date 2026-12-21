#!/usr/bin/env node
// Dữ liệu MẪU cho app bệnh nhân, chạy với máy chủ ĐANG CHẠY (gọi API như người dùng thật). KHÔNG dùng khi chạy thật.
//   node scripts/seed-patient-demo.js                    (mặc định http://127.0.0.1:3000)
//   node scripts/seed-patient-demo.js --base http://127.0.0.1:3000
// Cần chạy trước: node scripts/seed-platform-demo.js (tài khoản mẫu, mật khẩu Demo@12345). Máy chủ không chạy production (OTP mô phỏng).
// Tạo (chạy lại không tạo trùng; bệnh nhân đã có thì bỏ qua phần khám):
//   - PK001: bệnh nhân "Nguyễn Văn Demo" (SĐT 0912345678, sinh 01/05/1990): lượt khám đã xong (chẩn đoán tăng huyết áp, đơn 2 thuốc,
//     hẹn tái khám 14 ngày), kết quả đường huyết, chỉ định CT sọ não đã gửi trung tâm CĐHA đối tác (doitac_cdha thấy ca để tải ảnh).
//   - PK002: cùng người, có ghi dị ứng + tiền sử; lượt khám đang chờ hôm nay (bacsi_pk2 vào khám sẽ thấy khung "Từ phòng khám khác").
//   - Tài khoản app SĐT 0912345678: hồ sơ bản thân + con; liên kết cả hai phòng khám bằng mã nhận hồ sơ; bật chia sẻ tóm tắt; một lịch khám sắp tới.
if (process.env.NODE_ENV === 'production') { console.error('Không tạo dữ liệu mẫu khi NODE_ENV=production'); process.exit(1); }
const i = process.argv.indexOf('--base');
const BASE = (i > 0 ? process.argv[i + 1] : 'http://127.0.0.1:3000').replace(/\/+$/, '');
const PW = process.env.DEMO_PASSWORD || 'Demo@12345';
const PHONE = '0912345678', NAME = 'Nguyễn Văn Demo', DOB = '1990-05-01';
const notes = [];
const log = (s) => { console.log(s); notes.push(s); };

function client(extra = {}) {
  const jar = {};
  const call = async (method, url, body) => {
    const cookie = Object.entries(jar).filter(([, v]) => v).map(([k, v]) => `${k}=${v}`).join('; ');
    const r = await fetch(BASE + url, { method, headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'clinic', ...extra, ...(cookie ? { cookie } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body) });
    for (const c of r.headers.getSetCookie()) { const kv = c.split(';')[0], k = kv.indexOf('='); jar[kv.slice(0, k)] = kv.slice(k + 1); }
    const data = (r.headers.get('content-type') || '').includes('json') ? await r.json().catch(() => ({})) : await r.text();
    return { status: r.status, data };
  };
  return { get: (u) => call('GET', u), post: (u, b = {}) => call('POST', u, b), put: (u, b = {}) => call('PUT', u, b) };
}
const ok = (r, what) => { if (r.status !== 200) throw new Error(`${what}: ${r.status} ${JSON.stringify(r.data).slice(0, 300)}`); return r.data; };
async function staff(code, username) {
  const c = client({ 'X-Clinic': code });
  ok(await c.post(`/api/auth/login?clinic=${code}`, { username, password: PW }), `đăng nhập ${code}/${username}`);
  return c;
}
const localDate = (d) => new Date(d.getTime() - d.getTimezoneOffset() * 60e3).toISOString().slice(0, 10);
const addDays = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return d; };

async function findOrCreatePatient(rec, code, extra) {
  const list = ok(await rec.get('/api/reception/patients?q=' + PHONE), `tìm bệnh nhân ${code}`);
  const rows = Array.isArray(list) ? list : (list.items || list.rows || []);
  const hit = rows.find((p) => p.full_name === NAME);
  if (hit) return { id: hit.id, code: hit.code, created: false };
  const p = ok(await rec.post('/api/reception/patients', { full_name: NAME, dob: DOB, gender: 'male', phone: PHONE, address: '12 Trần Phú, Hà Đông, Hà Nội', consent: true, ...extra }), `tạo bệnh nhân ${code}`);
  return { id: p.id ?? p.patient?.id, code: p.code ?? p.patient?.code, created: true };
}

async function pk001() {
  const rec = await staff('PK001', 'tieptan_kv1'), doc = await staff('PK001', 'bacsi_kv1'), ktv = await staff('PK001', 'ktv_kv1');
  const p = await findOrCreatePatient(rec, 'PK001');
  if (!p.created) { log(`PK001: bệnh nhân đã có (#${p.id}), bỏ qua phần khám`); return p; }
  const v = ok(await rec.post('/api/reception/visits', { patient_id: p.id, payer: 'self', reason: 'Đau đầu, chóng mặt 1 tuần' }), 'đăng ký khám PK001');
  const vid = v.id ?? v.visit_id;
  const st = ok(await doc.post(`/api/clinical/visits/${vid}/start`), 'bác sĩ vào khám');
  const enc = st.encounter_id;
  ok(await doc.put(`/api/clinical/encounters/${enc}`, { dx_primary_icd: 'I10', dx_primary_text: 'Tăng huyết áp vô căn', reason: 'Đau đầu, chóng mặt',
    history: 'Đau đầu vùng chẩm 1 tuần, huyết áp đo tại nhà 150/95', vitals: { bp_sys: 152, bp_dia: 96, pulse: 82, weight: 68, height: 168 } }), 'chẩn đoán');
  const services = ok(await doc.get('/api/clinical/services'), 'danh mục dịch vụ');
  const lab = services.find((s) => s.code === 'XN02') || services.find((s) => s.category === 'lab');
  const ct = services.find((s) => s.code === 'CT01') || services.find((s) => s.category === 'imaging');
  const oLab = ok(await doc.post(`/api/clinical/encounters/${enc}/orders`, { service_id: lab.id, confirm_warnings: true, confirm_duplicate: true }), 'chỉ định xét nghiệm');
  const oCt = ok(await doc.post(`/api/clinical/encounters/${enc}/orders`, { service_id: ct.id, confirm_warnings: true, confirm_duplicate: true }), 'chỉ định CT');
  // Ưu tiên thuốc hợp với ca mẫu (hạ áp + giảm đau đầu); thiếu thì lấy thuốc thường đầu danh mục.
  const all = ok(await doc.get('/api/clinical/drugs?q='), 'danh mục thuốc').filter((d) => d.strength && d.control_class === 'normal' && d.active !== 0);
  const pickDrug = (re) => all.find((d) => re.test(`${d.name} ${d.active_ingredient}`));
  const drugs = [pickDrug(/amlodipin|losartan|perindopril|captopril/i), pickDrug(/paracetamol|acetaminophen/i)].filter(Boolean);
  for (const d of all) if (drugs.length < 2 && !drugs.includes(d)) drugs.push(d);
  if (drugs.length >= 2) {
    const rx = await doc.post(`/api/clinical/encounters/${enc}/prescribe`, { advice: 'Ăn nhạt, đo huyết áp sáng tối, tái khám sau 2 tuần',
      items: [{ drug_id: drugs[0].id, per_dose: 1, times_per_day: 1, days: 14, route: drugs[0].route || 'uống', instructions: 'Uống buổi sáng sau ăn' },
        { drug_id: drugs[1].id, per_dose: 1, times_per_day: 2, days: 7, route: drugs[1].route || 'uống', instructions: 'Uống sau ăn' }] });
    if (rx.status === 200) log(`PK001: đơn thuốc ${(rx.data.prescriptions || []).map((x) => x.code).join(', ')} (${drugs.map((d) => d.name).join(', ')})`);
    else log(`PK001: chưa kê được đơn (${rx.status} ${JSON.stringify(rx.data).slice(0, 160)})`);
  }
  ok(await ktv.post(`/api/clinical/lab/${oLab.id}/collect`), 'nhận mẫu');
  ok(await ktv.post(`/api/clinical/lab/${oLab.id}/result`, { values: [{ name: 'Glucose', value: '6.8', unit: 'mmol/L', ref_low: 3.9, ref_high: 6.1, crit_low: 2.2, crit_high: 25 }], conclusion: 'Đường huyết tăng nhẹ' }), 'trả kết quả');
  const partner = (ok(await doc.get('/api/imaging/partners'), 'đối tác CĐHA') || []).find((x) => x.code === 'DT-CDHA');
  if (partner) {
    const io = await doc.post('/api/imaging/orders', { visit_service_id: oCt.id, partner_id: partner.id, consent: true, priority: 'routine', note: 'CT sọ não không cản quang, loại trừ tổn thương', clinical_info: 'Đau đầu kéo dài, tăng huyết áp' });
    log(io.status === 200 ? `PK001: đã gửi ca CT cho ${partner.name} (mã ${io.data.code})` : `PK001: chưa gửi được ca CT (${io.status} ${JSON.stringify(io.data).slice(0, 160)})`);
  }
  const fin = await doc.post(`/api/clinical/encounters/${enc}/finish`, { followup_date: localDate(addDays(14)) });
  log(fin.status === 200 ? 'PK001: lượt khám đã xong, hẹn tái khám sau 14 ngày' : `PK001: chưa hoàn tất khám (${fin.status} ${JSON.stringify(fin.data).slice(0, 160)})`);
  return p;
}

async function pk002() {
  const rec = await staff('PK002', 'tieptan_pk2'), doc = await staff('PK002', 'bacsi_pk2');
  const p = await findOrCreatePatient(rec, 'PK002');
  if (p.created) {
    const up = await doc.put(`/api/reception/patients/${p.id}`, { allergy: 'Penicillin (nổi mẩn đỏ)', medical_history: 'Tăng huyết áp phát hiện 2025' });
    if (up.status !== 200) {
      const up2 = await rec.put(`/api/reception/patients/${p.id}`, { allergy: 'Penicillin (nổi mẩn đỏ)', medical_history: 'Tăng huyết áp phát hiện 2025' });
      log(up2.status === 200 ? 'PK002: đã ghi dị ứng + tiền sử' : `PK002: chưa ghi được dị ứng (${up2.status})`);
    } else log('PK002: đã ghi dị ứng + tiền sử');
  }
  const today = ok(await rec.get(`/api/reception/visits?patient_id=${p.id}`), 'lượt khám hôm nay');
  if (!(Array.isArray(today) ? today : []).some((x) => ['waiting', 'examining'].includes(x.status))) {
    const v = await rec.post('/api/reception/visits', { patient_id: p.id, payer: 'self', reason: 'Khám lại huyết áp' });
    log(v.status === 200 ? `PK002: lượt khám chờ hôm nay ${v.data.display_no || ''}` : `PK002: chưa đăng ký khám được (${v.status} ${JSON.stringify(v.data).slice(0, 160)})`);
  }
  return p;
}

async function main() {
  const a = await pk001(), b = await pk002();
  // Mã nhận hồ sơ (phiếu) của hai phòng khám — bỏ qua nếu đã liên kết
  const slip = async (code, user, pid) => {
    const c = await staff(code, user), r = await c.post(`/api/pa-link/patients/${pid}/claim-slip`, {});
    return r.status === 200 ? r.data.code : null;
  };
  const codeA = await slip('PK001', 'tieptan_kv1', a.id), codeB = await slip('PK002', 'tieptan_pk2', b.id);
  // Tài khoản app
  const app = client();
  let first = await app.post('/api/patient/auth/otp', { phone: PHONE });
  if (first.status === 429 && first.data.resend_in) {   // chạy lại ngay: chờ hết thời gian gửi lại mã
    console.log(`Chờ ${first.data.resend_in} giây để gửi lại mã OTP...`);
    await new Promise((r) => setTimeout(r, (first.data.resend_in + 1) * 1000));
    first = await app.post('/api/patient/auth/otp', { phone: PHONE });
  }
  const o = ok(first, 'gửi OTP đăng nhập app');
  if (!o.dev_code) throw new Error('Máy chủ không ở chế độ OTP mô phỏng: không lấy được mã để tạo dữ liệu mẫu');
  const v = ok(await app.post('/api/patient/auth/verify', { phone: PHONE, code: o.dev_code }), 'xác minh OTP');
  if (v.need_onboarding) {
    const t = ok(await app.get('/api/patient/terms'), 'điều khoản');
    ok(await app.post('/api/patient/onboard', { full_name: NAME, dob: DOB, gender: 'male', accept_terms: true, terms_version: t.version }), 'hoàn tất đăng ký app');
  }
  let me = ok(await app.get('/api/patient/me'), 'me');
  if (!me.profiles.some((p) => p.relation === 'child'))
    ok(await app.post('/api/patient/profiles', { relation: 'child', full_name: 'Nguyễn Bảo An', dob: '2019-09-12', gender: 'female', confirm_guardian: true }), 'thêm hồ sơ con');
  for (const [code, claim] of [['PK001', codeA], ['PK002', codeB]]) {
    if (!claim) { log(`${code}: hồ sơ đã liên kết app (hoặc không tạo được mã), bỏ qua`); continue; }
    const s = ok(await app.post('/api/patient/links/claim/start', { code: claim, profile_id: me.self_profile_id }), `nhận hồ sơ ${code}`);
    ok(await app.post('/api/patient/links/claim/finish', { claim_id: s.claim_id, dob: DOB, ...(s.need_otp ? { otp: s.dev_code } : {}) }), `xác minh nhận hồ sơ ${code}`);
    log(`${code}: đã liên kết hồ sơ với app`);
  }
  // Bật chia sẻ tóm tắt (cần OTP xác nhận lại)
  const sh = ok(await app.get('/api/patient/sharing?profile_id=' + me.self_profile_id), 'chia sẻ');
  if (!sh.consent) {
    let e = await app.post('/api/patient/auth/elevate/otp');
    if (e.status === 429 && e.data.resend_in) { await new Promise((r) => setTimeout(r, (e.data.resend_in + 1) * 1000)); e = await app.post('/api/patient/auth/elevate/otp'); }
    if (e.status === 200 && e.data.dev_code) {
      ok(await app.post('/api/patient/auth/elevate', { code: e.data.dev_code }), 'xác nhận lại');
      ok(await app.put('/api/patient/sharing', { profile_id: me.self_profile_id, accept: true, text_version: sh.text.version }), 'bật chia sẻ');
      log('App: đã bật chia sẻ tóm tắt khi đang khám');
    } else log(`App: chưa bật chia sẻ (gửi mã xác nhận: ${e.status} ${JSON.stringify(e.data).slice(0, 120)})`);
  }
  // Một lịch khám sắp tới ở PK001 (bỏ Chủ nhật)
  const ap = ok(await app.get('/api/patient/appointments?profile_id=' + me.self_profile_id), 'lịch hẹn');
  const list = Array.isArray(ap) ? ap : (ap.items || ap.upcoming || []);
  if (!list.some((x) => ['pending', 'confirmed'].includes(x.status))) {
    const info = ok(await app.get('/api/patient/clinics/PK001'), 'thông tin phòng khám');
    const doctor = (info.doctors || []).find((d) => /KV ?1|Khu vực 1/i.test(d.full_name)) || (info.doctors || [])[0];
    let booked = null;
    for (let n = 1; n <= 10 && doctor && !booked; n++) {
      const d = addDays(n); if (d.getDay() === 0) continue;
      const sl = await app.get(`/api/patient/clinics/PK001/slots?doctor_id=${doctor.id}&date=${localDate(d)}`);
      const slots = Array.isArray(sl.data) ? sl.data : (sl.data.slots || []);
      const pick = slots.find((x) => String(x).slice(11, 16) >= '08:30') || slots[0];
      if (!pick) continue;
      const r = await app.post('/api/patient/clinics/PK001/book', { profile_id: me.self_profile_id, doctor_id: doctor.id, start_at: pick, reason: 'Tái khám huyết áp', consent_version: info.consent?.version });
      if (r.status === 200) booked = r.data;
    }
    log(booked ? `App: đã đặt lịch ${booked.code} lúc ${String(booked.start_at).replace('T', ' ')}` : 'App: chưa đặt được lịch mẫu (không có giờ trống)');
  }
  me = ok(await app.get('/api/patient/me'), 'me');
  console.log(`\nXong. Mở ${BASE}/app, đăng nhập SĐT ${PHONE}: mã OTP hiện ngay trên màn hình (chế độ thử).`);
  console.log(`Liên kết: ${me.links.map((l) => l.tenant_code).join(', ') || '(chưa có)'}; hồ sơ: ${me.profiles.map((p) => p.full_name).join(', ')}`);
}

main().catch((e) => { console.error('LỖI: ' + e.message); process.exit(1); });
