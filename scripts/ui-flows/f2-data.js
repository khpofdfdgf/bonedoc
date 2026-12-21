// Dữ liệu cho kịch bản f2 (sổ cái, BHYT, hóa đơn, báo cáo): tạo hoàn toàn bằng API, không ghi thẳng CSDL.
// Chuỗi: tiếp tân tạo bệnh nhân + thẻ BHYT + lượt khám -> bác sĩ bắt đầu khám, chỉ định dịch vụ, kê đơn có mã ICD-10
// -> thu ngân mở ca, thu tiền (BHYT + tự chi trả) -> kế toán ghi sổ tự động.
// Dùng: const { makeVisit } = require('./f2-data'); await makeVisit({ login, tag: 'a' })
'use strict';

const NOTE = (r, what) => { if (r.status >= 300) throw new Error(`${what}: ${r.status} ${JSON.stringify(r.data).slice(0, 220)}`); return r.data; };

// login(user, code?) -> client { get, post, put, del } (cùng kiểu --seed của ui-check)
async function makeVisit({ login, tag = 'a', icd = 'J00', bhyt = true }) {
  const rec = await login('tieptan_kv1'), doc = await login('bacsi_kv1'), cash = await login('thungan_kv1'), acc = await login('ketoan_kv1');
  // thông tin người bán (hóa đơn điện tử) và mã cơ sở KCB (hồ sơ BHYT): cấu hình như tests/finance.test.js
  NOTE(await acc.put('/api/finance/settings', { seller_tax_code: '0101234567', seller_name: 'Phòng khám Kiểm Tra F2', seller_address: 'Hà Nội', facility_code: '01001' }), 'cấu hình tài chính');
  const n = String(Date.now()).slice(-7) + tag;
  const p = NOTE(await rec.post('/api/reception/patients', {
    full_name: 'nguyen van f2 ' + n, dob: '1990-03-05', gender: 'male', phone: '09' + String(Date.now()).slice(-8), address: 'Hà Nội', consent: true, confirm_new: true,
  }), 'tạo bệnh nhân');
  const pid = p.id ?? p.patient?.id;
  if (bhyt) {
    NOTE(await rec.post(`/api/reception/patients/${pid}/insurance`, { card_no: 'HC40100' + String(Date.now()).slice(-8), valid_from: '2026-01-01', valid_to: '2099-12-31', facility_code: '01001' }), 'thẻ BHYT');
  }
  const v = NOTE(await rec.post('/api/reception/visits', { patient_id: pid, payer: bhyt ? 'bhyt' : 'self', reason: 'Ho, sổ mũi', doctor_id: undefined }), 'tạo lượt khám');
  const vid = v.id ?? v.visit?.id ?? v.visit_id;
  const st = NOTE(await doc.post(`/api/clinical/visits/${vid}/start`, {}), 'bắt đầu khám');
  const eid = st.encounter_id;
  // dịch vụ có mã BHYT (kế toán gán mã nếu bảng giá mẫu chưa có), chỉ định, chẩn đoán ICD-10, kê một thuốc
  let svc = NOTE(await acc.get('/api/finance/services'), 'bảng giá').services.find((s) => s.bhyt_price > 0);
  if (!svc.bhyt_code) { NOTE(await acc.put('/api/finance/services/' + svc.id, { bhyt_code: 'KB.' + svc.code }), 'mã BHYT dịch vụ'); }
  NOTE(await doc.post('/api/clinical/encounters/' + eid + '/orders', { service_id: svc.id, quantity: 1, confirm_duplicate: true, confirm_warnings: true }), 'chỉ định');
  NOTE(await doc.put('/api/clinical/encounters/' + eid, { dx_primary_icd: icd, reason: 'Ho, sổ mũi' }), 'chẩn đoán');
  const drug = (NOTE(await doc.get('/api/clinical/drugs'), 'thuốc').drugs || [])[0] || NOTE(await doc.get('/api/clinical/drugs'), 'thuốc')[0];
  NOTE(await doc.post('/api/clinical/encounters/' + eid + '/prescribe', { items: [{ drug_id: drug.id, quantity: 10, dose: '1 viên', frequency: '2 lần/ngày', days: 5 }] }), 'kê đơn');
  return { pid, vid, encounter_id: eid, rec, doc, cash, acc, n, icd, service: svc };
}

// Thu ngân mở ca (nếu chưa mở) và thu đủ phần người bệnh trả bằng tiền mặt. Trả về phiếu thu.
async function payVisit(d) {
  const shift = await d.cash.post('/api/finance/shifts/open', { counter: 'Q1' });
  if (shift.status >= 300 && shift.status !== 409) NOTE(shift, 'mở ca');
  const prev = NOTE(await d.cash.get('/api/finance/visits/' + d.vid + '/billing'), 'xem phiếu thu').totals;
  const due = prev.patient_due ?? prev.patient_gross;
  const body = { visit_id: d.vid };
  if (due > 0) body.payments = [{ method: 'cash', amount: due }];
  const rc = NOTE(await d.cash.post('/api/finance/receipts', body), 'lập phiếu thu');
  return { ...rc, due };
}

// Kế toán ghi sổ tự động các chứng từ chưa lên sổ
const postLedger = async (d) => NOTE(await d.acc.post('/api/finance/gl/post', {}), 'ghi sổ tự động');

// Máy khách API bằng Node (đăng nhập PK001, giữ cookie): để kịch bản tạo dữ liệu trước khi mở trình duyệt.
function clients(base, code = 'PK001', pw = 'Demo@12345') {
  const cache = {};
  const make = async (username) => {
    let cookie = '';
    const call = async (method, url, body) => {
      const res = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'clinic', 'X-Clinic': code, cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
      const sc = res.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
      const type = res.headers.get('content-type') || '';
      return { status: res.status, data: type.includes('json') ? await res.json() : await res.text() };
    };
    const c = { get: (u) => call('GET', u), post: (u, b = {}) => call('POST', u, b), put: (u, b = {}) => call('PUT', u, b) };
    NOTE(await c.post('/api/auth/login?clinic=' + code, { username, password: pw }), 'đăng nhập ' + username);
    return c;
  };
  return async (u) => (cache[u] ||= await make(u));
}

module.exports = { makeVisit, payVisit, postLedger, clients, NOTE };
