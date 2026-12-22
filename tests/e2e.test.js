// Kiểm thử đầu-cuối: một luồng khám thật đi qua mọi module CHỈ bằng API.
// Ngoại lệ duy nhất ngoài API nghiệp vụ: cấp practice_license_no qua PUT /api/users/:id (admin).
const test = require('node:test');
const assert = require('node:assert');
const { start } = require('./helper');

const pad = (n) => String(n).padStart(2, '0');
const fmt = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const dayPlus = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return fmt(d); };
const ok = (r, label = '') => { assert.equal(r.status, 200, `${label} -> ${r.status} ${JSON.stringify(r.data)}`); return r.data; };
const FAR = '2099-12-31';

async function team(t) {
  const doc = await t.login('doctor');
  ok(await t.admin.put(`/api/users/${doc.userId}`, { practice_license_no: 'CCHN-E2E-01' }), 'cấp CCHN');
  return {
    doc, rec: await t.login('receptionist'), nurse: await t.login('nurse'), ph: await t.login('pharmacist'),
    cash: await t.login('cashier'), acc: await t.login('accountant'), mgr: await t.login('manager'), hr: await t.login('hr'),
  };
}

// Thời điểm hẹn hôm nay, làm tròn 5 phút, sau hiện tại ~10 phút.
function todaySlot() {
  const d = new Date(Date.now() + 10 * 60e3);
  d.setMinutes(Math.ceil(d.getMinutes() / 5) * 5, 0, 0);
  return `${fmt(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

test('e2e: luồng khám tự chi trả từ đặt lịch tới hoa hồng', async () => {
  const t = await start();
  try {
    const { doc, rec, nurse, ph, cash, acc, mgr, hr } = await team(t);
    const today = dayPlus(0);

    // --- Danh mục nạp sẵn: dịch vụ (finance) và thuốc (pharmacy)
    const svcList = ok(await acc.get('/api/finance/services'), 'dịch vụ').services;
    const svc = svcList.find(s => s.active && s.price > 0 && s.category !== 'package');
    assert.ok(svc, 'có dịch vụ mẫu');
    ok(await ph.post('/api/ph/drugs/seed'), 'nạp thuốc');
    const drugs = ok(await ph.get('/api/ph/drugs'), 'danh mục thuốc');
    const pick = (re) => drugs.find(d => re.test(d.active_ingredient) && d.control_class === 'normal' && d.strength && d.sale_price > 0);
    const d1 = pick(/paracetamol/i), d2 = pick(/loratadin|cetirizin|ambroxol|omeprazol|vitamin/i) || drugs.find(d => d.id !== d1.id && d.control_class === 'normal' && d.strength && d.sale_price > 0 && !/paracetamol|aspirin|ibuprofen|warfarin/i.test(d.active_ingredient));
    assert.ok(d1 && d2 && d1.id !== d2.id, 'có 2 thuốc thường');

    // --- Quản lý mở ca làm việc cả ngày cho bác sĩ (để test không phụ thuộc giờ chạy)
    ok(await mgr.post('/api/reception/schedules', { doctor_id: doc.userId, weekday: new Date().getDay(), start_time: '00:00', end_time: '23:59', slot_min: 5 }), 'lịch bác sĩ');

    // --- Lễ tân: bệnh nhân, lịch hẹn, check-in
    const pt = ok(await rec.post('/api/reception/patients', { full_name: 'nguyễn văn e2e', dob: '1985-05-05', gender: 'Nam', phone: '0901234567',
      address: '12 Lê Lợi, Hà Nội', consent: true, marketing_consent: true }), 'tạo BN');
    assert.equal(pt.created, true);
    const appt = ok(await rec.post('/api/reception/appointments', { patient_id: pt.id, doctor_id: doc.userId, start_at: todaySlot(), room: 'P1', reason: 'Ho, sốt' }), 'đặt lịch');
    const visit = ok(await rec.post(`/api/reception/appointments/${appt.id}/checkin`, { room: 'P1' }), 'check-in');
    assert.ok(visit.id && visit.display_no);

    // --- Bác sĩ khám
    const q = ok(await doc.get('/api/clinical/queue'), 'hàng chờ bác sĩ');
    assert.ok(q.some(x => x.id === visit.id), 'lượt khám có trong hàng chờ bác sĩ');
    const enc = ok(await doc.post(`/api/clinical/visits/${visit.id}/start`), 'gọi khám').encounter_id;
    ok(await doc.put(`/api/clinical/encounters/${enc}/vitals`, { temp: 37.8, weight: 70, height: 170, bp_sys: 120, bp_dia: 80, pulse: 82 }), 'sinh hiệu');
    ok(await doc.put(`/api/clinical/encounters/${enc}`, { dx_primary_icd: 'J06.9', reason: 'Ho, sốt 2 ngày', conclusion: 'Viêm hô hấp trên', disposition: 'followup' }), 'chẩn đoán');
    const order = ok(await doc.post(`/api/clinical/encounters/${enc}/orders`, { service_id: svc.id }), 'chỉ định');
    ok(await nurse.post(`/api/clinical/orders/${order.id}/result`, { result: 'Bình thường' }), 'kết quả CLS');
    const item = (d) => ({ drug_id: d.id, per_dose: 1, times_per_day: 2, days: 5, route: 'uống' });
    const rx = ok(await doc.post(`/api/clinical/encounters/${enc}/prescribe`, { items: [item(d1), item(d2)] }), 'kê đơn');
    assert.equal(rx.ok, true, JSON.stringify(rx));
    const followup = dayPlus(3);
    ok(await doc.post(`/api/clinical/encounters/${enc}/finish`, { followup_date: followup }), 'kết thúc khám');
    assert.equal(t.db.get('SELECT status FROM visits WHERE id = ?', visit.id).status, 'done');
    const rxRows = t.db.all('SELECT * FROM prescriptions WHERE visit_id = ?', visit.id);
    assert.equal(rxRows.length, 1, 'chỉ một đơn (không có đơn rỗng khi đã có đơn thật)');
    const rxId = rxRows[0].id;

    // --- Dược sĩ: nhập kho rồi phát thuốc
    const sup = ok(await ph.post('/api/ph/suppliers', { name: 'NCC E2E', tax_code: 'MSTE2E01', license_expiry: FAR, payment_days: 30 }), 'NCC').id;
    ok(await ph.post('/api/ph/receipts', { supplier_id: sup, invoice_no: 'HDE2E1', items: [
      { drug_id: d1.id, batch_no: 'L1', expiry_date: FAR, qty: 100, unit_cost: 500 },
      { drug_id: d2.id, batch_no: 'L2', expiry_date: FAR, qty: 100, unit_cost: 700 }] }), 'nhập kho');
    const dq = ok(await ph.get('/api/ph/dispense/queue'), 'hàng chờ phát thuốc');
    assert.ok(JSON.stringify(dq).includes(`"${rxId}"`) || dq.some(x => x.id === rxId || x.prescription_id === rxId), 'đơn có trong hàng chờ phát');
    ok(await ph.post('/api/ph/dispense', { prescription_id: rxId }), 'phát thuốc');
    assert.equal(t.db.get('SELECT status FROM prescriptions WHERE id = ?', rxId).status, 'dispensed');

    // --- Thu ngân: ca, phiếu thu, thanh toán, hóa đơn điện tử
    ok(await acc.put('/api/finance/settings', { seller_tax_code: '0101234567', seller_name: 'Phòng khám E2E', seller_address: 'Hà Nội', facility_code: '01001' }), 'cấu hình bán hàng');
    ok(await cash.post('/api/finance/shifts/open', { counter: 'Q1' }), 'mở ca');
    const bill = ok(await cash.get(`/api/finance/visits/${visit.id}/billing`), 'xem phí');
    const kinds = JSON.stringify(bill.lines);
    assert.ok(bill.lines.some(l => /service/.test(l.kind)) && bill.lines.some(l => /drug|medicine|thuoc/.test(l.kind)), 'phiếu thu gồm dịch vụ + thuốc: ' + kinds);
    const expected = svc.price + 10 * d1.sale_price + 10 * d2.sale_price;
    assert.equal(bill.totals.subtotal, expected, 'tổng = dịch vụ + thuốc đã phát');
    const receipt = ok(await cash.post('/api/finance/receipts', { visit_id: visit.id, payments: [{ method: 'cash', amount: bill.totals.patient_gross, tendered: bill.totals.patient_gross }] }), 'lập phiếu thu');
    const rd = ok(await cash.get(`/api/finance/receipts/${receipt.id}`), 'chi tiết phiếu');
    assert.ok(rd.status === 'paid' || rd.state === 'paid', 'đã thanh toán: ' + JSON.stringify(rd).slice(0, 300));
    const inv = ok(await cash.post('/api/finance/invoices', { receipt_id: receipt.id }), 'hóa đơn');
    const invd = ok(await cash.get(`/api/finance/invoices/${inv.id}`), 'chi tiết HĐ');
    assert.equal(invd.state, 'issued'); assert.equal(invd.provider_status, 'accepted'); assert.equal(invd.total, expected);

    // --- Lịch tái khám ở reception
    ok(await rec.post('/api/reception/followups/sync', {}), 'đồng bộ tái khám từ đơn (GET không còn ghi, TH-1)');
    const fu = ok(await rec.get('/api/reception/followups'), 'tái khám').find(x => x.visit_id === visit.id);
    assert.ok(fu, 'tái khám của lượt khám xuất hiện ở reception');
    assert.equal(fu.patient_id, pt.id);

    // --- Dashboard admin
    const dash = ok(await mgr.get('/api/adm/dashboard'), 'dashboard');
    assert.equal(dash.revenue_today.available, true, 'admin đọc được doanh thu: ' + JSON.stringify(dash.revenue_today));
    assert.ok(dash.revenue_today.amount > 0, 'doanh thu > 0');
    assert.ok(dash.common_diseases.some(x => x.icd === 'J06.9'), 'bệnh phổ biến có J06.9');
    assert.ok(dash.visits_today >= 1);

    // --- CRM: nhắc tái khám
    const camp = ok(await rec.post('/api/crm/campaigns', { name: 'Tái khám E2E', kind: 'recall', channel: 'zalo', template: 'Chào {ten}, hẹn tái khám {ngay_kham} tại {chi_nhanh}', lead_days: [3] }), 'chiến dịch');
    const run = ok(await rec.post(`/api/crm/campaigns/${camp.id}/run`, {}), 'chạy chiến dịch');
    assert.ok(run.queued >= 1, 'nhắc tái khám được xếp hàng: ' + JSON.stringify(run));
    const outbox = ok(await rec.get('/api/crm/outbox'), 'outbox');
    assert.ok(JSON.stringify(outbox).includes(followup), 'tin nhắc chứa ngày tái khám');

    // --- HR: hoa hồng bác sĩ từ visit_services
    const month = today.slice(0, 7);
    const emp = ok(await hr.post('/api/hr/employees', { full_name: 'BS E2E', dob: '1985-01-01', national_id: '079085123456', join_date: '2020-01-01', position: 'Bác sĩ', user_id: doc.userId, bank_account: '0011223344', bank_name: 'VCB' }), 'nhân viên').id;
    ok(await hr.post('/api/hr/contracts', { employee_id: emp, type: 'indefinite', start_date: '2020-01-01', base_salary: 20000000 }), 'hợp đồng');
    ok(await acc.post('/api/hr/commission-rules', { category: null, rate: 0.1 }), 'quy tắc hoa hồng');
    const per = ok(await acc.post('/api/hr/payroll/periods', { month, standard_days: 26 }), 'kỳ lương');
    ok(await acc.post(`/api/hr/payroll/periods/${per.id}/calculate`, {}), 'tính lương');
    const slip = ok(await acc.get(`/api/hr/payroll/periods/${per.id}/slips`), 'phiếu lương').slips.find(s => s.employee.id === emp);
    assert.equal(slip.commission, Math.round(svc.price * 0.1), 'hoa hồng = 10% dịch vụ đã làm');
  } finally { await t.stop(); }
});

test('e2e: luồng BHYT - phần BHYT chi trả > 0', async () => {
  const t = await start();
  try {
    const { doc, rec, cash, acc, mgr } = await team(t);
    const svc = ok(await acc.get('/api/finance/services'), 'dịch vụ').services.find(s => s.active && s.bhyt_price > 0);
    assert.ok(svc, 'có dịch vụ có giá BHYT');
    const pt = ok(await rec.post('/api/reception/patients', { full_name: 'Trần Thị Bảo Hiểm', dob: '1980-03-03', gender: 'female', phone: '0912223334', consent: true }), 'BN');
    const card = ok(await rec.post(`/api/reception/patients/${pt.id}/insurance`, { card_no: 'DN4010000000009', benefit_rate: 80, valid_from: dayPlus(-200), valid_to: dayPlus(300) }), 'thẻ BHYT');
    assert.equal(card.status, 'valid');
    const v = ok(await rec.post('/api/reception/visits', { patient_id: pt.id, doctor_id: doc.userId, room: 'P2', payer: 'bhyt', reason: 'Đau họng' }), 'đăng ký khám');
    const enc = ok(await doc.post(`/api/clinical/visits/${v.id}/start`), 'gọi khám').encounter_id;
    ok(await doc.put(`/api/clinical/encounters/${enc}`, { dx_primary_icd: 'J02.9', reason: 'Đau họng' }), 'chẩn đoán');
    ok(await doc.post(`/api/clinical/encounters/${enc}/orders`, { service_id: svc.id }), 'chỉ định');
    // Khám xong chỉ hẹn tái khám, không kê thuốc -> clinical tạo đơn rỗng "Hẹn tái khám".
    ok(await doc.post(`/api/clinical/encounters/${enc}/finish`, { followup_date: dayPlus(7) }), 'kết thúc');
    const emptyRx = t.db.get('SELECT * FROM prescriptions WHERE visit_id = ?', v.id);
    assert.ok(emptyRx, 'có đơn rỗng mang ngày tái khám');
    assert.equal(t.db.get('SELECT COUNT(*) n FROM prescription_items WHERE prescription_id = ?', emptyRx.id).n, 0);
    // Đơn rỗng không được coi là đơn cần phát
    const ph = await t.login('pharmacist');
    assert.equal((await ph.post('/api/ph/dispense', { prescription_id: emptyRx.id })).status, 409, 'không phát được đơn rỗng');
    const dq = ok(await ph.get('/api/ph/dispense/queue'), 'hàng chờ phát');
    assert.ok(!JSON.stringify(dq).includes(emptyRx.code), 'đơn rỗng không nằm trong hàng chờ phát');

    ok(await cash.post('/api/finance/shifts/open', { counter: 'Q2' }), 'mở ca');
    const bill = ok(await cash.get(`/api/finance/visits/${v.id}/billing`), 'xem phí');
    assert.equal(bill.bhyt.valid, true, JSON.stringify(bill.bhyt));
    assert.ok(bill.totals.bhyt_pay > 0, 'phần BHYT chi trả > 0: ' + JSON.stringify(bill.totals));
    assert.ok(bill.totals.patient_gross < bill.totals.subtotal);
    const rc = ok(await cash.post('/api/finance/receipts', { visit_id: v.id, payments: [{ method: 'cash', amount: bill.totals.patient_gross, tendered: bill.totals.patient_gross }] }), 'phiếu thu BHYT');
    assert.ok(rc.id);
    // Doanh thu dashboard tính theo tiền thực thu, không cần đã phát hành hóa đơn
    const dash = ok(await mgr.get('/api/adm/dashboard'), 'dashboard');
    assert.equal(dash.revenue_today.available, true);
    assert.equal(dash.revenue_today.amount, bill.totals.patient_gross, 'doanh thu = tiền BN đã trả (phần BHYT không phải tiền thu tại quầy)');
    assert.ok(dash.common_diseases.some(x => x.icd === 'J02.9'), 'đơn rỗng vẫn mang chẩn đoán cho thống kê bệnh');
  } finally { await t.stop(); }
});

test('e2e: bệnh nhân nhi khai năm sinh (dob "YYYY"), giới tính nhập "Nam" in đúng trên đơn', async () => {
  const t = await start();
  try {
    const { doc, rec, ph } = await team(t);
    ok(await ph.post('/api/ph/drugs/seed'), 'nạp thuốc');
    const d = ok(await ph.get('/api/ph/drugs'), 'thuốc').find(x => x.control_class === 'normal' && x.strength && /paracetamol/i.test(x.active_ingredient));
    const pt = ok(await rec.post('/api/reception/patients', { full_name: 'Bé E2E', dob: String(new Date().getFullYear() - 2), gender: 'Nam', phone: '0933000111',
      consent: true, guardian_name: 'Mẹ Bé', guardian_phone: '0933000222', guardian_relation: 'mẹ' }), 'BN nhi');
    const v = ok(await rec.post('/api/reception/visits', { patient_id: pt.id, doctor_id: doc.userId, room: 'P3' }), 'đăng ký');
    const enc = ok(await doc.post(`/api/clinical/visits/${v.id}/start`), 'gọi khám').encounter_id;
    ok(await doc.put(`/api/clinical/encounters/${enc}`, { dx_primary_icd: 'J06.9', reason: 'Sốt' }), 'chẩn đoán');
    ok(await doc.put(`/api/clinical/encounters/${enc}/vitals`, { weight: 12 }), 'cân nặng');
    // Liều người lớn cho trẻ 12 kg: vượt liều tối đa theo mg/kg -> phải ghi lý do mới kê được.
    const over = await doc.post(`/api/clinical/encounters/${enc}/prescribe`, { items: [{ drug_id: d.id, per_dose: 1, times_per_day: 2, days: 3, route: 'uống' }] });
    assert.equal(over.data.needs_confirmation, true, 'vượt liều trẻ em phải bị chặn chờ xác nhận: ' + JSON.stringify(over.data));
    assert.ok(over.data.required_keys.includes(`maxdose:${d.id}`));
    // Kê theo mg/kg: 10 mg/kg/lần x 3 lần/ngày, hệ thống tự quy ra số viên.
    ok(await doc.post(`/api/clinical/encounters/${enc}/prescribe`, { items: [{ drug_id: d.id, mg_per_kg: 10, times_per_day: 3, days: 3, route: 'uống' }] }), 'kê đơn');
    const rxId = t.db.get('SELECT id FROM prescriptions WHERE visit_id = ?', v.id).id;
    const html = ok(await doc.get(`/api/clinical/prescriptions/${rxId}/print`), 'in đơn');
    assert.match(html, /Giới: Nam/); assert.match(html, /tháng tuổi/); assert.match(html, /Cân nặng: 12 kg/); assert.match(html, /Mẹ Bé/);
  } finally { await t.stop(); }
});
test('e2e: bác sĩ chỉ định xét nghiệm → kỹ thuật viên nhận mẫu, trả kết quả → bác sĩ thấy kết quả', async () => {
  const t = await start();
  try {
    const { doc, rec, acc } = await team(t);
    const tech = await t.login('technician');
    ok(await t.admin.put(`/api/users/${tech.userId}`, { practice_license_no: 'KTV-E2E-01' }), 'cấp giấy phép KTV');
    const svc = ok(await acc.get('/api/finance/services'), 'dịch vụ').services.find(s => s.active && s.category === 'lab' && s.price > 0);
    assert.ok(svc, 'có dịch vụ xét nghiệm mẫu');
    const pt = ok(await rec.post('/api/reception/patients', { full_name: 'Phạm Thị Xét Nghiệm', dob: '1975-07-07', gender: 'female', phone: '0933334444', consent: true }), 'BN');
    const v = ok(await rec.post('/api/reception/visits', { patient_id: pt.id, doctor_id: doc.userId, room: 'P3', payer: 'self', reason: 'Mệt mỏi' }), 'đăng ký khám');
    const enc = ok(await doc.post(`/api/clinical/visits/${v.id}/start`), 'gọi khám').encounter_id;
    const od = ok(await doc.post(`/api/clinical/encounters/${enc}/orders`, { service_id: svc.id, note: 'Nhịn đói 8 giờ', dx_hint: 'Nghi đái tháo đường' }), 'chỉ định xét nghiệm');
    // KTV thấy chỉ định, không thấy bệnh án
    const wl = ok(await tech.get('/api/clinical/lab/worklist'), 'danh sách KTV');
    const row = wl.find(x => x.id === od.id);
    assert.ok(row && row.stage === 'ordered' && row.order_note === 'Nhịn đói 8 giờ');
    assert.equal((await tech.get(`/api/clinical/encounters/${enc}`)).status, 403);
    const col = ok(await tech.post(`/api/clinical/lab/${od.id}/collect`), 'nhận mẫu');
    assert.ok(col.sample_code);
    ok(await tech.post(`/api/clinical/lab/${od.id}/result`, { values: [{ name: 'Glucose', value: '8.9', unit: 'mmol/L', ref_low: 3.9, ref_high: 6.4 }] }), 'trả kết quả');
    // Bác sĩ thấy kết quả (chi tiết và trong bệnh án)
    const det = ok(await doc.get(`/api/clinical/lab/${od.id}`), 'bác sĩ xem kết quả');
    assert.equal(det.stage, 'approved'); assert.equal(det.values[0].flag, 'H');
    const full = ok(await doc.get(`/api/clinical/encounters/${enc}`), 'bệnh án');
    assert.ok(full.orders.find(o => o.id === od.id).result.includes('Glucose'));
  } finally { await t.stop(); }
});
