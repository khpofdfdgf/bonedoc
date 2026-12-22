const { test, before, after } = require('node:test');
const assert = require('node:assert');
const { start } = require('./helper');
const { calcPayslip, progressiveTax, overtimePay, commission, insurance, pickPit, overtimeBreakdown } = require('../modules/hr/calc');

// Tham số pháp lý CỐ ĐỊNH cho test thuần (không phụ thuộc config/legal-params.json).
const BR = [{ up_to: 10e6, rate: 0.05 }, { up_to: 30e6, rate: 0.10 }, { up_to: 60e6, rate: 0.20 }, { up_to: 100e6, rate: 0.30 }, { up_to: null, rate: 0.35 }];
const L = {
  minimum_wage_monthly: { I: 3000000, II: 2800000 }, base_salary: 2340000,
  social_insurance: {
    employee: { bhxh: 0.08, bhyt: 0.015, bhtn: 0.01 }, employer: { bhxh: 0.175, bhyt: 0.03, bhtn: 0.01, union_fee: 0.02 },
    cap_bhxh_bhyt_times_base_salary: 20, cap_bhtn_times_regional_min_wage: 20,
  },
  personal_income_tax: { self_deduction: 11000000, dependant_deduction: 4400000, brackets: BR, non_resident_or_short_contract_rate: 0.1, short_contract_threshold: 2000000 },
  overtime: { weekday: 1.5, weekly_off: 2.0, holiday: 3.0, night_extra: 0.3, night_extra_ot_pct: 0.2, max_hours_month: 40, max_hours_year: 200, max_total_hours_day: 12 },
};

test('thuế lũy tiến từng phần', () => {
  assert.equal(progressiveTax(0, BR), 0);
  assert.equal(progressiveTax(5500000, BR), 275000);
  assert.equal(progressiveTax(45000000, BR), 500000 + 2000000 + 3000000);   // 10tr*5% + 20tr*10% + 15tr*20%
  assert.equal(progressiveTax(120000000, BR), 500000 + 2000000 + 6000000 + 12000000 + 7000000);
});

test('bảo hiểm: sàn, trần BHXH/BHYT theo lương cơ sở, trần BHTN theo lương tối thiểu vùng', () => {
  let i = insurance(20e6, L, 'I');
  assert.deepEqual([i.employee.bhxh, i.employee.bhyt, i.employee.bhtn, i.employee.total], [1600000, 300000, 200000, 2100000]);
  assert.deepEqual([i.employer.bhxh, i.employer.bhyt, i.employer.bhtn, i.employer.union_fee, i.employer.total], [3500000, 600000, 200000, 400000, 4700000]);
  i = insurance(80e6, L, 'I');     // trần BHXH/BHYT 46.8tr; trần BHTN 60tr
  assert.deepEqual([i.employee.bhxh, i.employee.bhyt, i.employee.bhtn], [3744000, 702000, 600000]);
  i = insurance(2e6, L, 'I');      // sàn 3tr
  assert.equal(i.employee.bhxh, 240000);
});

test('phiếu lương: có người phụ thuộc, phụ cấp miễn thuế, hoa hồng', () => {
  const s = calcPayslip({ baseSalary: 20e6, workDays: 26, standardDays: 26, dependants: 1, commission: 2e6,
    allowances: [{ name: 'Ăn trưa', amount: 730000, taxable: false }, { name: 'Trách nhiệm', amount: 1e6 }], periodDate: '2026-11-30' }, L);
  assert.equal(s.gross, 23730000);
  assert.equal(s.insurance.employee.total, 2100000);
  assert.equal(s.taxableIncome, 23730000 - 730000 - 2100000 - 11000000 - 4400000);   // 5.500.000
  assert.equal(s.tax, 275000);
  assert.equal(s.net, 23730000 - 2100000 - 275000);
});

test('thu nhập thấp dưới ngưỡng không chịu thuế; lương theo ngày công; tạm ứng; không phạt tiền vào lương', () => {
  // penalty (tên cũ) = mức trừ chuyên cần; không có thưởng chuyên cần thì không trừ gì vào lương (BLLĐ 2019 Điều 127)
  const s = calcPayslip({ baseSalary: 10e6, workDays: 13, standardDays: 26, advance: 1e6, penalty: 100000, periodDate: '2026-11-30' }, L);
  assert.equal(s.salaryByDays, 5000000);
  assert.equal(s.tax, 0);
  // BH tính trên lương đóng BHXH 10tr (không theo ngày công): 10,5% = 1.050.000
  assert.equal(s.insurance.employee.total, 1050000);
  assert.equal(s.net, 5000000 - 1050000 - 1000000);
  assert.equal(s.penalty, 0); assert.equal(s.attendanceCut, 0); assert.equal(s.attendanceCutUnapplied, 100000);
  const neg = calcPayslip({ baseSalary: 3e6, workDays: 26, standardDays: 26, advance: 5e6, periodDate: '2026-11-30' }, L);
  assert.equal(neg.negative, true);
});

test('chuyên cần: vi phạm chỉ trừ vào thưởng chuyên cần, tối đa bằng mức thưởng; lương, phụ cấp, BHXH giữ nguyên', () => {
  const base = { baseSalary: 12e6, insuranceSalary: 12e6, workDays: 26, standardDays: 26, allowances: [{ name: 'Trách nhiệm', amount: 1e6 }], periodDate: '2026-11-30' };
  const none = calcPayslip(base, L);
  const full = calcPayslip({ ...base, attendanceBonus: 500000 }, L);
  const cut = calcPayslip({ ...base, attendanceBonus: 500000, attendanceCut: 200000 }, L);
  const over = calcPayslip({ ...base, attendanceBonus: 500000, attendanceCut: 800000 }, L);
  assert.equal(full.gross, none.gross + 500000);
  assert.equal(cut.attendancePaid, 300000); assert.equal(cut.attendanceCut, 200000); assert.equal(cut.gross, none.gross + 300000);
  assert.equal(over.attendancePaid, 0); assert.equal(over.attendanceCut, 500000); assert.equal(over.attendanceCutUnapplied, 300000);
  for (const s of [full, cut, over]) {
    assert.equal(s.salaryByDays, none.salaryByDays, 'không trừ lương theo ngày công');
    assert.deepEqual(s.allowances, none.allowances, 'không trừ phụ cấp');
    assert.equal(s.insurance.employee.total, none.insurance.employee.total, 'không đổi tiền đóng BHXH');
    assert.equal(s.penalty, 0);
  }
  assert.equal(over.gross, none.gross, 'trừ vượt mức thưởng không ăn vào lương');
  assert.ok(over.net >= none.net - 1, 'thực lĩnh không thấp hơn khi không có thưởng chuyên cần');
});

test('thuế khấu trừ 10% cho HĐ dưới 3 tháng khi đạt ngưỡng', () => {
  const hi = calcPayslip({ baseSalary: 5e6, workDays: 26, standardDays: 26, flatTax: true, insured: false, periodDate: '2026-11-30' }, L);
  assert.equal(hi.tax, 500000); assert.equal(hi.insurance.employee.total, 0); assert.equal(hi.net, 4500000);
  const lo = calcPayslip({ baseSalary: 1.5e6, workDays: 26, standardDays: 26, flatTax: true, insured: false, periodDate: '2026-11-30' }, L);
  assert.equal(lo.tax, 0);
});

test('chọn biểu thuế theo ngày kỳ lương khi có brackets_history', () => {
  const A = [{ up_to: 5e6, rate: 0.05 }, { up_to: null, rate: 0.10 }];
  const B = [{ up_to: 10e6, rate: 0.05 }, { up_to: null, rate: 0.20 }];
  const H = { ...L, personal_income_tax: { ...L.personal_income_tax, brackets_history: [
    { effective_from: '2020-01-01', brackets: A }, { effective_from: '2026-07-01', brackets: B, self_deduction: 15500000 }] } };
  assert.equal(pickPit(H, '2026-03-31').brackets, A);
  assert.equal(pickPit(H, '2026-03-31').self, 11000000);
  assert.equal(pickPit(H, '2026-12-31').brackets, B);
  assert.equal(pickPit(H, '2026-12-31').self, 15500000);
  assert.equal(pickPit(L, '2026-12-31').brackets, BR);   // không có lịch sử
  const inp = { baseSalary: 30e6, insured: false, workDays: 1, standardDays: 1, periodDate: '' };
  assert.equal(calcPayslip({ ...inp, periodDate: '2026-03-31' }, H).tax, 250000 + 0.10 * (30e6 - 11e6 - 5e6));
  assert.equal(calcPayslip({ ...inp, periodDate: '2026-12-31' }, H).tax, 500000 + 0.20 * (30e6 - 15.5e6 - 10e6));
});

test('tăng ca và hoa hồng', () => {
  // giờ = 26tr/26/8 = 125.000; 2h thường x1,5 = 375.000; 1h lễ đêm: x3 + 20% x3 = x3,6 = 450.000 (NĐ 145/2020 Đ55)
  assert.equal(overtimePay(26e6, 26, [{ hours: 2, day_type: 'weekday' }, { hours: 1, day_type: 'holiday', night: true }], L), 825000);
  const nb = overtimeBreakdown(26e6, 26, [{ hours: 1, day_type: 'weekday', night: true }], { overtime: { weekday: 1.5, night_extra_ot_pct: 0.2 } });
  assert.equal(nb.total, 125000 * (1.5 + 0.3)); assert.equal(nb.nightExtra, 37500);   // thêm 20% x hệ số 150%
  const nb1 = overtimeBreakdown(26e6, 26, [{ hours: 1, day_type: 'weekday', night: true }], { overtime: { weekday: 1.5, night_extra_ot_pct: 0.2, night_extra_ot_multiplies_coef: false } });
  assert.equal(nb1.total, 125000 * 1.7);   // cách hiểu 20% đơn giá ngày thường, không nhân hệ số
  assert.equal(overtimeBreakdown(26e6, 26, [{ hours: 1, day_type: 'weekday', night: true }], { overtime: { weekday: 1.5 } }).total, 125000 * 1.8);   // thiếu khóa: mặc định 20%
  assert.equal(commission([{ category: 'lab', amount: 1e6 }, { category: 'exam', amount: 2e6 }], [{ category: 'lab', rate: 0.1 }, { category: null, rate: 0.05 }]), 200000);
});

// ---------------- Tích hợp ----------------
let t, admin, hrU;
before(async () => {
  t = await start(); admin = t.admin; hrU = await t.login('hr');
  // Các test cũ chốt kỳ bằng một tài khoản kế toán: tắt duyệt hai cấp (mặc định BẬT); test "duyệt hai cấp" bật lại.
  assert.equal((await (await t.login('accountant')).put('/api/hr/payroll/settings', { two_level: false })).status, 200);
});
after(() => t.stop());

let seq = 0;
async function mkEmp(extra = {}) {
  const n = ++seq;
  const r = await hrU.post('/api/hr/employees', { full_name: 'NV ' + n, dob: '1990-01-01', national_id: String(100000000000 + n * 7919), join_date: '2020-01-01',
    position: 'Điều dưỡng', bank_account: '0011223344' + n, bank_name: 'VCB', ...extra });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  return r.data.id;
}

test('hồ sơ: bắt buộc trường, chặn trùng CCCD/MST, CCCD mã hóa, lịch sử sửa', async () => {
  assert.equal((await hrU.post('/api/hr/employees', { full_name: 'x' })).status, 400);
  const id = await mkEmp({ tax_code: '8000000001' });
  const dupId = await hrU.post('/api/hr/employees', { full_name: 'Trùng', dob: '1990-01-01', national_id: String(100000000000 + seq * 7919), join_date: '2020-01-01', position: 'x' });
  assert.equal(dupId.status, 409);
  const dupTax = await hrU.post('/api/hr/employees', { full_name: 'Trùng MST', dob: '1990-01-01', national_id: '999999999999', join_date: '2020-01-01', position: 'x', tax_code: '8000000001' });
  assert.equal(dupTax.status, 409);
  const raw = t.db.get('SELECT national_id_enc FROM hr_employees WHERE id = ?', id).national_id_enc;
  assert.ok(!raw.includes(String(100000000000 + seq * 7919)));
  assert.equal((await hrU.put('/api/hr/employees/' + id, { phone: '0900000000' })).status, 200);
  const g = await hrU.get('/api/hr/employees/' + id);
  assert.equal(g.data.history[0].field, 'phone');
  assert.ok(t.db.get(`SELECT 1 FROM audit_log WHERE entity = 'hr_employee' AND action = 'create'`));
  // Đợt 9: SĐT, email, tài khoản ngân hàng, MST lưu bản mã; tìm theo SĐT đầy đủ (băm); lịch sử sửa cũng mã hóa
  assert.equal((await hrU.put('/api/hr/employees/' + id, { email: 'nv.ma.hoa@pk.vn', address: '12 Lê Lợi' })).status, 200);
  const enc = t.db.raw.prepare('SELECT phone, email, address, bank_account, tax_code, phone_hash, email_hash, tax_code_hash FROM hr_employees WHERE id = ?').get(id);
  for (const k of ['phone', 'email', 'address', 'bank_account', 'tax_code']) assert.ok(String(enc[k]).startsWith('enc1:'), k + ' phải mã hóa');
  for (const k of ['phone_hash', 'email_hash', 'tax_code_hash']) assert.match(enc[k], /^[0-9a-f]{64}$/, k);
  assert.ok(!JSON.stringify(enc).includes('0900000000') && !JSON.stringify(enc).includes('8000000001'));
  assert.equal(g.data.phone, '0900000000', 'API trả giá trị đã giải mã');
  assert.ok((await hrU.get('/api/hr/employees?q=0900000000')).data.some((e) => e.id === id), 'tìm theo SĐT đầy đủ');
  const hist = t.db.raw.prepare("SELECT old_value, new_value FROM hr_employee_history WHERE employee_id = ? AND field = 'phone'").get(id);
  assert.ok(String(hist.new_value).startsWith('enc1:'), 'lịch sử sửa mã hóa');
});

test('phân quyền: vai trò sai bị 403; nhân viên chỉ xem hồ sơ/phiếu của mình', async () => {
  const nurse = await t.login('nurse'), recep = await t.login('receptionist'), acc = await t.login('accountant');
  const mine = await mkEmp({ user_id: nurse.userId }), other = await mkEmp();
  assert.equal((await recep.get('/api/hr/employees')).status, 403);
  assert.equal((await nurse.get('/api/hr/employees')).status, 403);
  assert.equal((await nurse.get('/api/hr/payroll/periods')).status, 403);
  assert.equal((await recep.get('/api/hr/payroll/periods')).status, 403);
  assert.equal((await nurse.post('/api/hr/employees', {})).status, 403);
  assert.equal((await nurse.get('/api/hr/employees/' + mine)).status, 200);
  assert.equal((await nurse.get('/api/hr/employees/' + other)).status, 403);
  assert.equal((await acc.get('/api/hr/payroll/periods')).status, 200);
  assert.equal((await acc.post('/api/hr/employees', {})).status, 403);
  const me = await nurse.get('/api/hr/me');
  assert.match(me.data.employee.national_id, /^\*+\d{4}$/ );
});

test('hợp đồng: lương tối thiểu vùng, thử việc, tối đa 2 HĐ xác định thời hạn', async () => {
  const id = await mkEmp();
  const mw = t.app.db && require('../core/legal').get().minimum_wage_monthly.I;
  const c = (o) => hrU.post('/api/hr/contracts', { employee_id: id, base_salary: 20000000, start_date: '2026-01-01', ...o });
  assert.equal((await c({ type: 'indefinite', base_salary: mw - 1 })).status, 400);
  assert.equal((await c({ type: 'indefinite', end_date: '2027-01-01' })).status, 400);
  assert.equal((await c({ type: 'probation', end_date: '2026-06-30' })).status, 400);       // > 60 ngày
  assert.equal((await c({ type: 'probation', end_date: '2026-02-15' })).status, 200);
  assert.equal((await c({ type: 'fixed', start_date: '2026-03-01', end_date: '2027-02-28' })).status, 200);
  assert.equal((await c({ type: 'fixed', start_date: '2027-03-01', end_date: '2028-02-28' })).status, 200);
  const third = await c({ type: 'fixed', start_date: '2028-03-01', end_date: '2029-02-28' });
  assert.equal(third.status, 409);
  assert.equal((await c({ type: 'indefinite', start_date: '2028-03-01' })).status, 200);
});

test('chứng chỉ hành nghề: sắp hết hạn, bác sĩ hết hạn bị chặn xếp lịch, trùng ca bị chặn', async () => {
  const doc = await mkEmp({ position: 'Bác sĩ' });
  const s = (o) => hrU.post('/api/hr/shifts', { employee_id: doc, work_date: '2026-12-21', start_time: '08:00', end_time: '12:00', kind: 'doctor', ...o });
  assert.equal((await s()).status, 409);   // chưa có chứng chỉ
  const soon = new Date(Date.now() + 20 * 864e5).toLocaleDateString('sv-SE');
  await hrU.post(`/api/hr/employees/${doc}/licenses`, { type: 'CCHN', number: 'X1', expires_at: '2020-01-01' });
  assert.equal((await s()).status, 409);   // hết hạn
  const lic = await hrU.post(`/api/hr/employees/${doc}/licenses`, { type: 'CCHN', number: 'X2', expires_at: soon });
  assert.equal(lic.status, 200);
  assert.equal((await s()).status, 200);
  assert.equal((await s({ start_time: '11:00', end_time: '13:00' })).status, 409);       // trùng ca
  const exp = await hrU.get('/api/hr/licenses/expiring?days=30');
  const mine = exp.data.filter(x => x.employee_id === doc);
  assert.ok(mine.some(x => x.state === 'expired') && mine.some(x => x.tier === 30));
});

test('nghỉ phép & tăng ca: quỹ phép, giới hạn giờ, không tự duyệt', async () => {
  const u = await t.login('nurse'), hr = await t.login('hr');
  await mkEmp({ user_id: u.userId });
  const leave = (o) => u.post('/api/hr/leaves', { type: 'annual', from_date: '2026-12-01', to_date: '2026-12-02', ...o });
  const l1 = await leave(); assert.equal(l1.status, 200);
  assert.equal((await leave({ from_date: '2026-12-10', to_date: '2026-12-31' })).status, 400);   // vượt quỹ
  assert.equal((await u.post(`/api/hr/leaves/${l1.data.id}/decide`, {})).status, 403);          // không phải HR
  assert.equal((await hr.post(`/api/hr/leaves/${l1.data.id}/decide`, {})).status, 200);
  let day = 9;
  const ot = (h, extra = {}) => u.post('/api/hr/overtime', { work_date: `2026-11-${String(++day).padStart(2, '0')}`, hours: h, day_type: 'weekday', consent: true, ...extra });
  assert.equal((await u.post('/api/hr/overtime', { work_date: '2026-11-09', hours: 2, day_type: 'weekday' })).status, 400);   // thiếu đồng ý
  assert.equal((await ot(10)).status, 200);
  assert.equal((await ot(10)).status, 200);
  assert.equal((await ot(10)).status, 200);
  const o4 = await ot(10); assert.equal(o4.status, 200); assert.ok(o4.data.warning);
  assert.equal((await ot(1)).status, 400);                                                       // > 40 giờ/tháng
});

test('kỳ lương: tính, hoa hồng từ visit_services, khóa, phiếu lương, CSV ngân hàng', async () => {
  const doc = await t.login('doctor'), other = await t.login('nurse'), acc = await t.login('accountant'), hr = await t.login('hr');
  const eDoc = await mkEmp({ user_id: doc.userId, tax_code: '8111111111' }), eOther = await mkEmp({ user_id: other.userId });
  for (const id of [eDoc, eOther]) {
    const r = await hrU.post('/api/hr/contracts', { employee_id: id, type: 'indefinite', start_date: '2026-01-01', base_salary: 26000000,
      allowances: [{ name: 'Ăn trưa', amount: 730000, taxable: false }] });
    assert.equal(r.status, 200, JSON.stringify(r.data));
    for (let d = 1; d <= 5; d++) await hrU.post('/api/hr/attendance', { employee_id: id, work_date: `2026-11-0${d}`, note: 'test' });
  }
  await hrU.post(`/api/hr/employees/${eDoc}/dependants`, { name: 'Con', tax_code: '8999000001', from_month: '2026-01' });
  // dữ liệu dịch vụ do bác sĩ chỉ định
  const p = t.db.run(`INSERT INTO patients(full_name) VALUES ('BN')`).id;
  const v = t.db.run(`INSERT INTO visits(patient_id, doctor_id) VALUES (?, ?)`, p, doc.userId).id;
  const sv = t.db.run(`INSERT INTO services(code, name, category, price) VALUES ('HRS1','XN','lab',500000)`).id;
  t.db.run(`INSERT INTO visit_services(visit_id, service_id, quantity, unit_price, ordered_by, status, result_at) VALUES (?,?,2,500000,?, 'done','2026-11-03T10:00')`, v, sv, doc.userId);
  t.db.run(`INSERT INTO visit_services(visit_id, service_id, quantity, unit_price, ordered_by, status, result_at) VALUES (?,?,1,500000,?, 'cancelled','2026-11-03T10:00')`, v, sv, doc.userId);
  assert.equal((await acc.post('/api/hr/commission-rules', { category: null, rate: 0.1 })).status, 200);
  // Không có thưởng chuyên cần thì không lập được khoản trừ (không phạt tiền vào lương)
  const noBonus = await hr.post('/api/hr/adjustments', { employee_id: eOther, month: '2026-11', kind: 'attendance_cut', amount: 100000, reason: 'đi trễ' });
  assert.equal(noBonus.status, 409); assert.match(noBonus.data.error, /Điều 127/);
  const cc = await acc.post('/api/hr/pay-components', { code: 'CC_KYLUONG', name: 'Thưởng chuyên cần', kind: 'attendance_bonus' });
  assert.equal(cc.status, 200, JSON.stringify(cc.data));
  assert.equal((await acc.post(`/api/hr/employees/${eOther}/components`, { component_id: cc.data.id, amount: 300000, from_date: '2026-01-01' })).status, 200);
  const adjR = await hr.post('/api/hr/adjustments', { employee_id: eOther, month: '2026-11', kind: 'penalty', amount: 100000, reason: 'đi trễ' });   // tên cũ vẫn nhận, lưu là trừ chuyên cần
  assert.equal(adjR.status, 200); assert.equal(adjR.data.status, 'pending');
  assert.equal(t.db.get('SELECT kind FROM hr_adjustments WHERE id = ?', adjR.data.id).kind, 'attendance_cut');
  assert.equal((await hr.post(`/api/hr/adjustments/${adjR.data.id}/decide`, {})).status, 403);   // hr không có quyền duyệt
  assert.equal((await acc.post(`/api/hr/adjustments/${adjR.data.id}/decide`, {})).status, 200);

  const per = await acc.post('/api/hr/payroll/periods', { month: '2026-11', standard_days: 5 });
  assert.equal(per.status, 200, JSON.stringify(per.data));
  const calcR = await acc.post(`/api/hr/payroll/periods/${per.data.id}/calculate`, {});
  assert.equal(calcR.status, 200, JSON.stringify(calcR.data));
  const again = await acc.post(`/api/hr/payroll/periods/${per.data.id}/calculate`, {});
  assert.deepEqual(again.data.slips.map(s => s.net), calcR.data.slips.map(s => s.net));   // chạy lại cho cùng kết quả

  const slips = (await acc.get(`/api/hr/payroll/periods/${per.data.id}/slips`)).data.slips;
  const sDoc = slips.find(s => s.employee.id === eDoc), sOther = slips.find(s => s.employee.id === eOther);
  assert.equal(sDoc.commission, 100000);              // 2 x 500.000 x 10% (dòng huỷ không tính)
  assert.equal(sDoc.salaryByDays, 26000000);
  assert.equal(sOther.penalty, 0);
  assert.equal(sOther.attendanceBonus, 300000); assert.equal(sOther.attendanceCut, 100000); assert.equal(sOther.attendancePaid, 200000);
  assert.equal(sOther.salaryByDays, 26000000, 'không trừ vào lương cứng');
  assert.equal(sOther.net, sOther.gross - sOther.insurance.employee.total - sOther.tax, 'không có khoản phạt trừ sau thuế');
  assert.equal(sOther.gross, sDoc.gross - sDoc.commission + 200000, 'chỉ thưởng chuyên cần giảm');

  // nhân viên chưa xem được khi chưa chốt
  assert.equal((await doc.get(`/api/hr/payslips/${sDoc.id}`)).status, 403);
  assert.equal((await hr.post(`/api/hr/payroll/periods/${per.data.id}/lock`, {})).status, 403);   // hr không chốt
  assert.equal((await acc.post(`/api/hr/payroll/periods/${per.data.id}/lock`, {})).status, 200);
  assert.equal((await acc.post(`/api/hr/payroll/periods/${per.data.id}/calculate`, {})).status, 409);
  assert.equal((await hr.post('/api/hr/adjustments', { employee_id: eOther, month: '2026-11', kind: 'bonus', amount: 1, reason: 'x' })).status, 409);
  assert.throws(() => t.db.run(`UPDATE hr_payslips SET net = 0 WHERE id = ?`, sDoc.id), /khóa/);

  assert.equal((await doc.get(`/api/hr/payslips/${sDoc.id}`)).status, 200);
  assert.equal((await doc.get(`/api/hr/payslips/${sOther.id}`)).status, 403);
  const mine = await doc.get('/api/hr/payslips/mine');
  assert.equal(mine.data.length, 1); assert.equal(mine.data[0].net, sDoc.net);
  const html = await doc.get(`/api/hr/payslips/${sDoc.id}/print`);
  assert.equal(html.status, 200); assert.match(html.data, /THỰC LĨNH/);

  const csv = await acc.get(`/api/hr/payroll/periods/${per.data.id}/bank-csv`);
  assert.equal(csv.status, 200);
  const sum = csv.data.trim().split(/\r\n/).slice(1).reduce((a, l) => a + Number(l.split(',')[4]), 0);
  assert.equal(sum, sDoc.net + sOther.net);
  assert.equal((await doc.get(`/api/hr/payroll/periods/${per.data.id}/bank-csv`)).status, 403);
  assert.ok(t.db.get(`SELECT 1 FROM audit_log WHERE action = 'lock' AND entity = 'hr_pay_period'`));
  assert.ok(t.db.get(`SELECT 1 FROM audit_log WHERE action = 'view' AND entity = 'hr_payslip'`));
});

// ---------------- NT-3 / C-5: tham số theo NGÀY KỲ LƯƠNG (tham số cố định trong test) ----------------
const BR7 = [{ up_to: 5e6, rate: 0.05 }, { up_to: 10e6, rate: 0.10 }, { up_to: 18e6, rate: 0.15 }, { up_to: 32e6, rate: 0.20 },
  { up_to: 52e6, rate: 0.25 }, { up_to: 80e6, rate: 0.30 }, { up_to: null, rate: 0.35 }];
const LH = {
  minimum_wage_monthly: { I: 5310000, II: 4730000 }, base_salary: 2530000,
  minimum_wage_history: [
    { effective_from: '2024-07-01', value: { I: 4960000, II: 4410000 } },
    { effective_from: '2026-01-01', value: { I: 5310000, II: 4730000 } }],
  base_salary_history: [{ effective_from: '2024-07-01', value: 2340000 }, { effective_from: '2026-07-01', value: 2530000 }],
  social_insurance: { employee: { bhxh: 0.08, bhyt: 0.015, bhtn: 0.01 }, employer: { bhxh: 0.175, bhyt: 0.03, bhtn: 0.01, union_fee: 0.02 },
    cap_bhxh_bhyt_times_base_salary: 20, cap_bhtn_times_regional_min_wage: 20, cap_bhxh_bhyt_amount: 50600000,
    cap_bhxh_bhyt_amount_history: [{ effective_from: '2024-07-01', value: 46800000 }, { effective_from: '2026-07-01', value: 50600000 }] },
  personal_income_tax: { self_deduction: 15500000, dependant_deduction: 6200000, brackets: BR, non_resident_rate: 0.2,
    non_resident_or_short_contract_rate: 0.1, short_contract_threshold: 5000000,
    brackets_history: [{ effective_from: '2020-07-01', brackets: BR7 }, { effective_from: '2026-01-01', brackets: BR }],
    deduction_history: [{ effective_from: '2020-07-01', self_deduction: 11000000, dependant_deduction: 4400000 },
      { effective_from: '2026-01-01', self_deduction: 15500000, dependant_deduction: 6200000 }],
    short_contract_threshold_history: [{ effective_from: '2009-01-01', value: 2000000 }, { effective_from: '2026-07-01', value: 5000000 }] },
  overtime: L.overtime,
};

test('NT-3: trần BHXH/BHYT theo kỳ lương (46,8tr trước 2026-07, 50,6tr từ 2026-07)', () => {
  const pick = (d) => { const i = insurance(60e6, LH, 'I', d); return [i.employee.bhxh, i.employee.bhyt, i.employee.bhtn, i.employer.bhxh]; };
  assert.deepEqual(pick('2025-12-31'), [3744000, 702000, 600000, 8190000]);
  assert.deepEqual(pick('2026-01-31'), [3744000, 702000, 600000, 8190000]);
  assert.deepEqual(pick('2026-06-30'), [3744000, 702000, 600000, 8190000]);   // lương đóng 60tr: trước đây tính 50,6tr
  assert.deepEqual(pick('2026-07-31'), [4048000, 759000, 600000, 8855000]);
  assert.deepEqual(pick(null), [4048000, 759000, 600000, 8855000]);          // không có ngày: giá trị hiện hành
});

test('NT-3: sàn đóng và trần BHTN theo lương tối thiểu vùng tại ngày kỳ lương', () => {
  assert.equal(insurance(1e6, LH, 'I', '2025-12-31').employee.bhxh, 396800);   // sàn 4.960.000
  assert.equal(insurance(1e6, LH, 'I', '2026-01-31').employee.bhxh, 424800);   // sàn 5.310.000
  assert.equal(insurance(1e6, LH, 'II', '2025-12-31').employee.bhxh, 352800);  // vùng II 4.410.000
  assert.equal(insurance(200e6, LH, 'I', '2025-12-31').employee.bhtn, 992000);  // trần 20 x 4.960.000
  assert.equal(insurance(200e6, LH, 'I', '2026-06-30').employee.bhtn, 1062000); // trần 20 x 5.310.000
  const noHist = { ...LH, minimum_wage_history: undefined, base_salary_history: undefined, social_insurance: { ...LH.social_insurance, cap_bhxh_bhyt_amount_history: undefined } };
  assert.equal(insurance(200e6, noHist, 'I', '2025-12-31').employee.bhxh, 4048000);   // thiếu lịch sử: dùng 20 x lương cơ sở hiện hành
  assert.equal(insurance(1e6, noHist, 'I', '2025-12-31').employee.bhxh, 424800);
});

test('C-5: giảm trừ gia cảnh theo kỳ lương (2025-12, 2026-01, 2026-06, 2026-07)', () => {
  const run = (d, deps = 0) => calcPayslip({ baseSalary: 20e6, workDays: 1, standardDays: 1, insured: false, dependants: deps, periodDate: d }, LH);
  const a = run('2025-12-31'); assert.equal(a.familyDeduction, 11e6); assert.equal(a.taxableIncome, 9e6); assert.equal(a.tax, 250000 + 400000);   // biểu 7 bậc
  const b = run('2026-01-31'); assert.equal(b.familyDeduction, 15.5e6); assert.equal(b.tax, 225000);
  assert.equal(run('2026-06-30', 1).familyDeduction, 15.5e6 + 6.2e6);
  assert.equal(run('2025-12-31', 1).familyDeduction, 11e6 + 4.4e6);
  assert.equal(run('2026-07-31').tax, 225000);
  assert.equal(pickPit(LH, '2025-12-31').self, 11e6);
  assert.equal(pickPit(LH, '2026-01-01').self, 15.5e6);
});

test('C-5: ngưỡng khấu trừ 10% theo kỳ (2tr đến trước 2026-07, 5tr từ 2026-07)', () => {
  const run = (d) => calcPayslip({ baseSalary: 3e6, workDays: 1, standardDays: 1, insured: false, flatTax: true, periodDate: d }, LH);
  assert.equal(run('2025-12-31').tax, 300000);
  assert.equal(run('2026-06-30').tax, 300000);
  assert.equal(run('2026-07-31').tax, 0);
  assert.equal(pickPit(LH, '2026-06-30').threshold, 2e6);
  assert.equal(pickPit(LH, '2026-07-01').threshold, 5e6);
  assert.equal(pickPit({ personal_income_tax: { short_contract_threshold: 5e6 } }, '2020-01-01').threshold, 5e6);   // thiếu lịch sử
});

test('C-5: không cư trú chịu non_resident_rate, không giảm trừ', () => {
  const s = calcPayslip({ baseSalary: 20e6, workDays: 1, standardDays: 1, insured: false, resident: false, dependants: 2, periodDate: '2026-07-31' }, LH);
  assert.equal(s.taxMethod, 'non_resident'); assert.equal(s.tax, 4000000); assert.equal(s.familyDeduction, 0);
  const r = calcPayslip({ baseSalary: 20e6, workDays: 1, standardDays: 1, insured: false, periodDate: '2026-07-31' }, LH);
  assert.equal(r.taxMethod, 'progressive');
});

test('T-16: tiền làm thêm được miễn thuế = phần chênh lệch so với lương giờ thường', () => {
  const e = [{ hours: 2, day_type: 'weekday' }, { hours: 1, day_type: 'holiday', night: true }];
  const b = overtimeBreakdown(26e6, 26, e, LH);
  assert.equal(b.total, 825000); assert.equal(b.exempt, 125000 * 2 * 0.5 + 125000 * 2.6);   // 125.000 + 325.000
  const s = calcPayslip({ baseSalary: 20e6, workDays: 1, standardDays: 1, insured: false, overtimePay: b.total, overtimeExempt: b.exempt, periodDate: '2026-07-31' }, LH);
  assert.equal(s.taxExempt, 450000); assert.equal(s.taxableIncome, 20e6 + 825000 - 450000 - 15.5e6);
  const over = calcPayslip({ baseSalary: 0, workDays: 1, standardDays: 1, insured: false, overtimePay: 100, overtimeExempt: 999, periodDate: '2026-07-31' }, LH);
  assert.equal(over.taxExempt, 100);   // miễn không vượt quá tiền làm thêm
});

// ---------------- Tích hợp: T-15, T-16, TH-9 ----------------
test('T-15: danh sách che CCCD; xem đầy đủ cần lý do và ghi audit', async () => {
  const id = await mkEmp(), nid = String(100000000000 + seq * 7919);
  const list = await hrU.get('/api/hr/employees');
  assert.ok(!JSON.stringify(list.data).includes(nid));
  assert.match(list.data.find(x => x.id === id).national_id, /^\*+\d{4}$/);
  assert.ok(!JSON.stringify((await hrU.get('/api/hr/employees/' + id)).data).includes(nid));
  assert.equal((await hrU.post(`/api/hr/employees/${id}/reveal-national-id`, {})).status, 400);
  assert.equal((await hrU.post(`/api/hr/employees/${id}/reveal-national-id`, { reason: 'ab' })).status, 400);
  const ok = await hrU.post(`/api/hr/employees/${id}/reveal-national-id`, { reason: 'Đối chiếu hồ sơ BHXH' });
  assert.equal(ok.status, 200); assert.equal(ok.data.national_id, nid);
  const a = t.db.all(`SELECT detail FROM audit_log WHERE action = 'reveal_national_id' AND entity = 'hr_employee'`);
  assert.ok(a.some(x => String(x.detail).includes('Đối chiếu hồ sơ BHXH')));
  const nurse = await t.login('nurse'), other = await t.login('nurse');
  await mkEmp({ user_id: nurse.userId });
  assert.equal((await other.post(`/api/hr/employees/${id}/reveal-national-id`, { reason: 'tò mò quá' })).status, 403);
});

test('TH-9: PUT nhân viên kiểm tra vùng, ngày, tài khoản; cờ cư trú', async () => {
  const a = await mkEmp(), b = await mkEmp();
  const u = await t.login('nurse'), v = await t.login('nurse');
  assert.equal((await hrU.put('/api/hr/employees/' + a, { region: 'ZZ' })).status, 400);
  assert.equal((await hrU.put('/api/hr/employees/' + a, { join_date: 'abc' })).status, 400);
  assert.equal((await hrU.put('/api/hr/employees/' + a, { dob: '2020-13-45x' })).status, 400);
  assert.equal((await hrU.put('/api/hr/employees/' + a, { user_id: 99999 })).status, 400);
  assert.equal((await hrU.put('/api/hr/employees/' + a, { user_id: u.userId })).status, 200);
  assert.equal((await hrU.put('/api/hr/employees/' + b, { user_id: u.userId })).status, 409);   // đã gán nhân viên khác
  assert.equal((await hrU.put('/api/hr/employees/' + b, { user_id: v.userId, region: 'II' })).status, 200);
  assert.equal((await hrU.get('/api/hr/employees/' + a)).data.resident, 1);
  assert.equal((await hrU.put('/api/hr/employees/' + a, { resident: 0 })).status, 200);
  assert.equal((await hrU.get('/api/hr/employees/' + a)).data.resident, 0);
});

test('T-16: giờ/ngày, giờ/năm 200 theo file, lưu đồng ý, không duyệt khi thiếu đồng ý', async () => {
  const u = await t.login('nurse'), hr = await t.login('hr');
  const id = await mkEmp({ user_id: u.userId });
  const ot = (date, h, extra = {}) => u.post('/api/hr/overtime', { work_date: date, hours: h, day_type: 'weekly_off', consent: true, ...extra });
  assert.equal((await ot('2027-01-03', 2, { consent: false })).status, 400);
  const r = await ot('2027-01-03', 8); assert.equal(r.status, 200);
  const row = t.db.get('SELECT consent_at, consent_by FROM hr_overtime WHERE id = ?', r.data.id);
  assert.ok(row.consent_at); assert.equal(row.consent_by, u.userId);
  assert.equal((await ot('2027-01-03', 5)).status, 400);            // 8 + 5 > 12 giờ/ngày
  assert.equal((await ot('2027-01-03', 4)).status, 200);
  // ca ngày thường 8 giờ + tăng ca
  t.db.run(`INSERT INTO hr_shifts(employee_id, work_date, start_time, end_time) VALUES (?,?,?,?)`, id, '2027-02-02', '08:00', '16:00');
  assert.equal((await ot('2027-02-02', 5, { day_type: 'weekday' })).status, 400);   // 8 + 5 > 12
  assert.equal((await ot('2027-02-02', 4, { day_type: 'weekday' })).status, 200);
  // giới hạn 200 giờ/năm theo legal.overtime.max_hours_year
  const max = require('../core/legal').get().overtime.max_hours_year; assert.equal(max, 200);
  const e2 = await mkEmp(); const u2 = await t.login('nurse'); t.db.run('UPDATE hr_employees SET user_id = ? WHERE id = ?', u2.userId, e2);
  const months = ['01', '02', '03', '04', '05'];
  for (const m of months) t.db.run(`INSERT INTO hr_overtime(employee_id, work_date, hours, day_type, status, consent_at) VALUES (?,?,?,?,?,CURRENT_TIMESTAMP)`, e2, `2028-${m}-10`, 39, 'weekly_off', 'approved');
  const y = (d, h) => u2.post('/api/hr/overtime', { work_date: d, hours: h, day_type: 'weekly_off', consent: true });
  assert.equal((await y('2028-06-10', 6)).status, 400);   // 195 + 6 > 200
  assert.equal((await y('2028-06-10', 5)).status, 200);
  // đơn cũ không có đồng ý không được duyệt
  const old = t.db.run(`INSERT INTO hr_overtime(employee_id, work_date, hours, day_type) VALUES (?,?,?,?)`, id, '2026-10-10', 1, 'weekday').id;
  assert.equal((await hr.post(`/api/hr/overtime/${old}/decide`, {})).status, 409);
  assert.equal((await hr.post(`/api/hr/overtime/${r.data.id}/decide`, {})).status, 200);
  assert.ok(t.db.get(`SELECT 1 FROM audit_log WHERE entity = 'hr_overtime' AND action = 'create'`));
});

test('NT-3/C-5: phiếu lương dùng ngày kỳ lương và cờ cư trú của nhân viên', async () => {
  const acc = await t.login('accountant');
  const eRes = await mkEmp(), eNon = await mkEmp({ resident: 0 });
  for (const id of [eRes, eNon]) {
    assert.equal((await hrU.post('/api/hr/contracts', { employee_id: id, type: 'indefinite', start_date: '2026-01-01', base_salary: 30000000 })).status, 200);
    await hrU.post('/api/hr/attendance', { employee_id: id, work_date: '2027-03-02', note: 't' });
  }
  const per = await acc.post('/api/hr/payroll/periods', { month: '2027-03', standard_days: 1 });
  const calcR = await acc.post(`/api/hr/payroll/periods/${per.data.id}/calculate`, {});
  assert.equal(calcR.status, 200, JSON.stringify(calcR.data));
  const slips = (await acc.get(`/api/hr/payroll/periods/${per.data.id}/slips`)).data.slips;
  const sNon = slips.find(s => s.employee.id === eNon), sRes = slips.find(s => s.employee.id === eRes);
  assert.equal(sNon.taxMethod, 'non_resident');
  assert.equal(sRes.taxMethod, 'progressive');
  assert.equal(sNon.tax, Math.round(sNon.taxableIncome * 0.2));
});

test('admin (quản trị hệ thống) bị chặn ở route nhân sự/lương chuyên môn', async () => {
  const id = await mkEmp();
  assert.equal((await admin.get('/api/hr/employees')).status, 403);
  assert.equal((await admin.get('/api/hr/employees/' + id)).status, 403);
  assert.equal((await admin.post('/api/hr/employees/' + id + '/reveal-national-id', { reason: 'xem thử CCCD' })).status, 403);
  assert.equal((await admin.get('/api/hr/payroll/periods')).status, 403);
  assert.equal((await admin.get('/api/hr/contracts')).status, 403);
  assert.equal((await admin.post('/api/hr/attendance', { employee_id: id, work_date: '2026-11-01', note: 'x' })).status, 403);
});

test('kỹ thuật viên: cần chứng chỉ hành nghề còn hạn mới được xếp lịch thực hiện CLS', async () => {
  const tech = await mkEmp({ position: 'Kỹ thuật viên xét nghiệm' });
  const s = () => hrU.post('/api/hr/shifts', { employee_id: tech, work_date: '2026-12-22', start_time: '08:00', end_time: '12:00', kind: 'technician' });
  assert.equal((await s()).status, 409);
  await hrU.post('/api/hr/employees/' + tech + '/licenses', { type: 'CCHN', number: 'KTV1', expires_at: '2099-01-01' });
  assert.equal((await s()).status, 200);
  const tu = await t.login('technician');
  assert.equal((await tu.get('/api/hr/shifts')).status, 200);
  assert.equal((await tu.get('/api/hr/employees')).status, 403);
});

// ================= Đợt hoàn thiện giai đoạn 4 =================
const nodeCrypto = require('node:crypto');
const { annualSettlement, commissionDetail } = require('../modules/hr/calc');
const sign = (p) => nodeCrypto.createHmac('sha256', t.db.get("SELECT value FROM hr_kv WHERE key = 'qr_secret'").value).update(p).digest('hex').slice(0, 32);
const mkContract = (id, o = {}) => hrU.post('/api/hr/contracts', { employee_id: id, type: 'indefinite', start_date: '2026-01-01', base_salary: 26000000, ...o });

test('NS-01: nhập CSV 200 dòng dưới 30 giây, trả lỗi theo dòng và tệp lỗi', async () => {
  const lines = ['Họ tên,Ngày sinh,CCCD,Ngày vào làm,Chức danh,Phòng ban,Mã số thuế'];
  for (let i = 0; i < 200; i++) lines.push(`Import ${i},1990-01-01,${String(700000000000 + i * 31).padStart(12, '0')},2026-01-01,Điều dưỡng,Khám bệnh,`);
  lines[5] = 'Thiếu CCCD,1990-01-01,,2026-01-01,Điều dưỡng,,';
  lines[9] = `Trùng,1990-01-01,${String(700000000000).padStart(12, '0')},2026-01-01,Điều dưỡng,,`;   // trùng dòng 1
  const t0 = Date.now();
  const r = await hrU.post('/api/hr/employees/import', { csv: lines.join('\n') });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.ok(Date.now() - t0 < 30000);
  assert.equal(r.data.created, 198); assert.equal(r.data.failed, 2);
  assert.deepEqual(r.data.errors.map(e => e.row), [6, 10]);
  assert.match(r.data.error_csv, /Dòng,Họ tên,Lỗi/);
  assert.equal((await t.login('nurse').then(u => u.post('/api/hr/employees/import', { csv: 'a' }))).status, 403);
});

test('NS-01: đính kèm tệp, tối đa dung lượng; nhân viên chỉ xem tệp của mình', async () => {
  const u = await t.login('nurse'), id = await mkEmp({ user_id: u.userId }), other = await mkEmp();
  const a = await hrU.post(`/api/hr/employees/${id}/attachments`, { filename: 'cccd.png', kind: 'id_scan', mime: 'image/png', data: Buffer.from('xyz').toString('base64') });
  assert.equal(a.status, 200);
  assert.equal((await u.get(`/api/hr/employees/${id}/attachments`)).data.length, 1);
  assert.equal((await u.get(`/api/hr/employees/${other}/attachments`)).status, 403);
  assert.equal((await hrU.post(`/api/hr/employees/${id}/attachments`, { filename: 'big', data: 'A'.repeat(14e6) })).status, 400, 'vượt 10 MB bị từ chối');
  assert.match(t.db.raw.prepare('SELECT data FROM hr_attachments WHERE id = ?').get(a.data.id).data, /^enc1:/, 'giấy tờ nhân viên lưu bản mã');
});

test('NS-02: phòng ban cha-con, không ngừng khi còn nhân viên, điều chuyển có lịch sử, sơ đồ tổ chức', async () => {
  const d1 = (await hrU.post('/api/hr/departments', { name: 'Khối khám' })).data.id;
  const d2 = (await hrU.post('/api/hr/departments', { name: 'Xét nghiệm', parent_id: d1 })).data.id;
  assert.equal((await hrU.post('/api/hr/departments', { name: 'Khối khám' })).status, 409);
  const e = await mkEmp({ department: 'Khối khám' });
  assert.equal((await hrU.put('/api/hr/departments/' + d1, { active: 0 })).status, 409);   // còn nhân viên
  assert.equal((await hrU.put('/api/hr/departments/' + d1, { parent_id: d2 })).status, 400);   // vòng
  const tr = await hrU.post(`/api/hr/employees/${e}/transfer`, { department: 'Xét nghiệm', effective_date: '2026-01-01', reason: 'luân chuyển' });
  assert.equal(tr.status, 200, JSON.stringify(tr.data));
  assert.equal((await hrU.get('/api/hr/employees/' + e)).data.department, 'Xét nghiệm');
  const hist = (await hrU.get(`/api/hr/employees/${e}/transfers`)).data;
  assert.equal(hist[0].from_department, 'Khối khám'); assert.equal(hist[0].to_department, 'Xét nghiệm');
  const fut = await hrU.post(`/api/hr/employees/${e}/transfer`, { department: 'Khối khám', effective_date: '2099-01-01' });   // chưa tới ngày
  assert.equal(fut.status, 200); assert.equal((await hrU.get('/api/hr/employees/' + e)).data.department, 'Xét nghiệm');
  const org = (await hrU.get('/api/hr/org')).data;
  const root = org.tree.find(x => x.name === 'Khối khám');
  assert.equal(root.children[0].name, 'Xét nghiệm'); assert.ok(root.children[0].staff.some(s => s.id === e));
});

test('NS-03: cảnh báo đúng mốc (mỗi mốc một lần) và xuất CSV', async () => {
  const e = await mkEmp();
  const in25 = new Date(Date.now() + 25 * 864e5).toLocaleDateString('sv-SE');
  const lic = await hrU.post(`/api/hr/employees/${e}/licenses`, { type: 'CCHN', number: 'AL1', expires_at: in25 });
  await hrU.post('/api/hr/licenses/alerts/run', {}); await hrU.post('/api/hr/licenses/alerts/run', {});
  const al = (await hrU.get('/api/hr/licenses/alerts')).data.filter(x => x.license_id === lic.data.id);
  assert.deepEqual(al.map(x => x.tier), [30]);
  const csv = await hrU.get('/api/hr/licenses/expiring-export?days=30');
  assert.equal(csv.status, 200); assert.match(csv.data, /AL1/);
});

test('NS-04/13: phụ lục đổi lương giữa kỳ tính theo tỷ lệ ngày, không đụng kỳ đã khóa', async () => {
  const acc = await t.login('accountant');
  const e = await mkEmp();
  const c = await mkContract(e, { base_salary: 20000000, start_date: '2026-04-01' });
  const ap = await hrU.post(`/api/hr/contracts/${c.data.id}/appendices`, { effective_from: '2026-04-16', base_salary: 30000000, reason: 'Tăng lương' });
  assert.equal(ap.status, 200, JSON.stringify(ap.data));
  assert.equal((await hrU.post(`/api/hr/contracts/${c.data.id}/appendices`, { effective_from: '2026-04-16', base_salary: 100, reason: 'x' })).status, 400);
  for (let d = 1; d <= 30; d++) await hrU.post('/api/hr/attendance', { employee_id: e, work_date: `2026-04-${String(d).padStart(2, '0')}`, note: 'x' });
  const per = await acc.post('/api/hr/payroll/periods', { month: '2026-04', standard_days: 26 });
  await acc.post(`/api/hr/payroll/periods/${per.data.id}/calculate`, {});
  const slip = (await acc.get(`/api/hr/payroll/periods/${per.data.id}/slips`)).data.slips.find(s => s.employee.id === e);
  assert.equal(slip.input.baseSalary, 25000000);      // 15 ngày x 20tr + 15 ngày x 30tr, chia 30
  assert.equal(slip.salaryByDays, 25000000); assert.equal(slip.salary_segments.length, 2);
  assert.equal((await acc.get(`/api/hr/employees/${e}/salary-history`)).data.appendices.length, 1);
  await acc.post(`/api/hr/payroll/periods/${per.data.id}/lock`, {});
  const late = await hrU.post(`/api/hr/contracts/${c.data.id}/appendices`, { effective_from: '2026-04-20', base_salary: 40000000, reason: 'Điều chỉnh muộn' });
  assert.equal(late.status, 200); assert.ok(late.data.locked_periods_unchanged.includes('2026-04'));
  const after = (await acc.get(`/api/hr/payroll/periods/${per.data.id}/slips`)).data.slips.find(s => s.employee.id === e);
  assert.equal(after.salaryByDays, 25000000);
  const pr = await hrU.get(`/api/hr/contracts/${c.data.id}/print`); assert.equal(pr.status, 200); assert.match(pr.data, /HỢP ĐỒNG/);
});

test('NS-26: người không có quyền hr.salary.view không thấy cột lương hợp đồng', async () => {
  const u = await t.login('hr'), e = await mkEmp();
  await mkContract(e, { start_date: '2026-02-01' });
  t.db.run(`INSERT INTO user_permissions(user_id, perm, effect) VALUES (?, 'hr.salary.view', 'deny')`, u.userId);
  const rows = (await u.get('/api/hr/contracts?employee_id=' + e)).data;
  assert.equal(rows[0].base_salary, null); assert.equal(rows[0].salary_hidden, true);
  assert.equal((await u.get('/api/hr/adjustments')).status, 403);
  assert.equal((await u.get(`/api/hr/employees/${e}/salary-history`)).status, 403);
});

test('NS-05/06: ca qua đêm, xếp ca nháp, xung đột chặn xuất bản, nhân viên thấy sau xuất bản, sao chép, đổi ca', async () => {
  const nu = await t.login('nurse'), e1 = await mkEmp({ user_id: nu.userId }), e2 = await mkEmp();
  const def = await hrU.post('/api/hr/shift-defs', { name: 'Đêm', start_time: '22:00', end_time: '06:00' });
  assert.equal(def.status, 200);
  assert.equal((await hrU.get('/api/hr/shift-defs')).data.find(d => d.name === 'Đêm').overnight, true);
  assert.equal((await hrU.post('/api/hr/shift-defs', { name: 'Dài', start_time: '06:00', end_time: '20:00' })).status, 400);
  const bulk = await hrU.post('/api/hr/shifts/bulk', { employee_ids: [e1, e2], def_id: def.data.id, from: '2027-03-01', to: '2027-03-05' });
  assert.equal(bulk.data.created, 10);
  assert.equal((await nu.get('/api/hr/shifts?from=2027-03-01&to=2027-03-31')).data.length, 0);   // chưa xuất bản
  await hrU.post('/api/hr/shifts/bulk', { employee_ids: [e1], start_time: '23:00', end_time: '23:30', dates: ['2027-03-02'] });   // trùng ca đêm
  const cf = (await hrU.get('/api/hr/shifts/conflicts?from=2027-03-01&to=2027-03-31')).data.conflicts;
  assert.ok(cf.some(c => c.type === 'overlap'));
  const pub = await hrU.post('/api/hr/shifts/publish', { from: '2027-03-01', to: '2027-03-31' });
  assert.equal(pub.status, 409); assert.ok(pub.data.conflicts.length);
  const bad = (await hrU.get('/api/hr/shifts?from=2027-03-01&to=2027-03-31')).data.find(s => s.start_time === '23:00');
  await hrU.del('/api/hr/shifts/' + bad.id);
  const ok = await hrU.post('/api/hr/shifts/publish', { from: '2027-03-01', to: '2027-03-31' });
  assert.equal(ok.status, 200, JSON.stringify(ok.data)); assert.equal(ok.data.published, 10);
  const mine = (await nu.get('/api/hr/shifts?from=2027-03-01&to=2027-03-31')).data;
  assert.ok(mine.length >= 5);
  const cp = await hrU.post('/api/hr/shifts/copy', { from_start: '2027-03-01', to_start: '2027-03-08' });
  assert.equal(cp.data.created, 10);
  assert.equal((await nu.get('/api/hr/shifts?from=2027-03-08&to=2027-03-14')).data.length, 0);
  const mineShift = mine.find(s => s.work_date === '2027-03-03' && s.employee_id === e1);
  const sw = await nu.post('/api/hr/shift-swaps', { shift_id: mineShift.id, to_employee_id: e2 });
  assert.equal(sw.status, 200);
  assert.equal((await hrU.post(`/api/hr/shift-swaps/${sw.data.id}/decide`, {})).status, 409);   // e2 đã có ca cùng ngày: xung đột
  assert.equal((await hrU.post(`/api/hr/shift-swaps/${sw.data.id}/decide`, { approve: false })).status, 200);
});

test('NS-05/08/10: máy chấm công: log trùng 1 phút bị loại, đồng bộ bù, trễ theo ngưỡng, khóa bảng công', async () => {
  const e = await mkEmp();
  const cd = (await hrU.get('/api/hr/employees/' + e)).data.code;
  assert.equal((await hrU.post('/api/hr/shifts', { employee_id: e, work_date: '2026-05-04', start_time: '08:00', end_time: '17:00' })).status, 200);
  const dev = await hrU.post('/api/hr/devices', { name: 'Máy vân tay cửa chính' });
  assert.equal((await hrU.get('/api/hr/devices')).data.find(d => d.id === dev.data.id).offline, true);
  const sync = await hrU.post(`/api/hr/devices/${dev.data.id}/sync`, { logs: [
    { code: cd, ts: '2026-05-04T08:05:00' }, { code: cd, ts: '2026-05-04T08:05:30' }, { code: cd, ts: '2026-05-04T17:02:00' }, { code: 'NV99999', ts: '2026-05-04T08:00:00' }] });
  assert.deepEqual([sync.data.accepted, sync.data.duplicate, sync.data.unknown], [2, 1, 1]);
  assert.equal(sync.data.backfill, 2);
  assert.equal((await hrU.get('/api/hr/devices')).data.find(d => d.id === dev.data.id).offline, false);
  let a = (await hrU.get(`/api/hr/attendance?employee_id=${e}&from=2026-05-01&to=2026-05-31`)).data[0];
  assert.equal(a.late_min, 0); assert.equal(a.check_in, '08:05');   // 5 phút nằm trong ngưỡng
  const e2 = await mkEmp(); const cd2 = (await hrU.get('/api/hr/employees/' + e2)).data.code;
  await hrU.post('/api/hr/shifts', { employee_id: e2, work_date: '2026-05-04', start_time: '08:00', end_time: '17:00' });
  await hrU.post(`/api/hr/devices/${dev.data.id}/sync`, { logs: [{ code: cd2, ts: '2026-05-04T08:20:00' }] });
  a = (await hrU.get(`/api/hr/attendance?employee_id=${e2}&from=2026-05-01&to=2026-05-31`)).data[0];
  assert.equal(a.late_min, 20);
  const ts = (await hrU.get('/api/hr/timesheet?month=2026-05&abnormal=1')).data.rows.find(r => r.employee_id === e2);
  assert.equal(ts.late_count, 1); assert.ok(ts.flags.some(f => /trễ/.test(f)));
  assert.equal((await hrU.post('/api/hr/attendance', { employee_id: e2, work_date: '2026-05-04', check_in: '08:00', check_out: '17:00', note: 'Quên chấm' })).status, 200);
  assert.ok((await hrU.get(`/api/hr/timesheet/${e2}?month=2026-05`)).data.history.length >= 1);
  assert.equal((await hrU.post('/api/hr/timesheet/2026-05/lock', {})).status, 200);
  assert.equal((await hrU.post('/api/hr/attendance', { employee_id: e2, work_date: '2026-05-04', note: 'sửa' })).status, 409);
  assert.equal((await hrU.post('/api/hr/timesheet/2026-05/unlock', { reason: 'ab' })).status, 400);
  assert.equal((await hrU.post('/api/hr/timesheet/2026-05/unlock', { reason: 'Sửa công quên chấm' })).status, 200);
  assert.equal((await hrU.post('/api/hr/attendance', { employee_id: e2, work_date: '2026-05-04', note: 'sửa' })).status, 200);
});

test('NS-05: ca qua đêm tính vào ngày công của ca (ra sáng hôm sau)', async () => {
  const e = await mkEmp(); const cd = (await hrU.get('/api/hr/employees/' + e)).data.code;
  await hrU.post('/api/hr/shifts', { employee_id: e, work_date: '2026-06-10', start_time: '22:00', end_time: '06:00' });
  const dev = (await hrU.post('/api/hr/devices', { name: 'M2' })).data.id;
  await hrU.post(`/api/hr/devices/${dev}/sync`, { logs: [{ code: cd, ts: '2026-06-10T21:58:00' }, { code: cd, ts: '2026-06-11T06:03:00' }] });
  const rows = (await hrU.get(`/api/hr/attendance?employee_id=${e}&from=2026-06-01&to=2026-06-30`)).data;
  assert.equal(rows.length, 1); assert.equal(rows[0].work_date, '2026-06-10'); assert.equal(rows[0].check_out, '06:03');
});

test('NS-07: đặt hẹn chỉ trong khung giờ/lượt của lịch bác sĩ; huỷ ca liệt kê lịch hẹn bị ảnh hưởng', async () => {
  const doc = await t.login('doctor'), recep = await t.login('receptionist');
  const e = await mkEmp({ user_id: doc.userId, position: 'Bác sĩ' });
  await hrU.post(`/api/hr/employees/${e}/licenses`, { type: 'CCHN', number: 'BS7', expires_at: '2099-01-01' });
  const s = await hrU.post('/api/hr/shifts', { employee_id: e, work_date: '2027-04-05', start_time: '08:00', end_time: '12:00', kind: 'doctor', room: 'P1', max_patients: 1 });
  assert.equal(s.status, 200, JSON.stringify(s.data));
  const q = (at) => recep.get(`/api/hr/doctors/can-book?doctor_id=${doc.userId}&start_at=${at}`);
  assert.equal((await q('2027-04-05T09:00')).data.ok, true);
  assert.equal((await q('2027-04-05T14:00')).data.ok, false);
  t.db.run(`INSERT INTO appointments(code, doctor_id, start_at, end_at, duration_min, status, guest_name) VALUES ('AP-T1', ?, '2027-04-05T09:00', '2027-04-05T09:30', 30, 'confirmed', 'Khách')`, doc.userId);
  const full = await q('2027-04-05T10:00'); assert.equal(full.data.ok, false); assert.match(full.data.reason, /lượt/);
  assert.equal((await recep.get('/api/hr/doctors/schedule?date=2027-04-05')).data[0].remaining, 0);
  assert.equal((await hrU.post('/api/hr/shifts', { employee_id: e, work_date: '2027-04-05', start_time: '09:00', end_time: '11:00', kind: 'doctor', room: 'P2' })).status, 409);
  const del = await hrU.del('/api/hr/shifts/' + s.data.id);
  assert.equal(del.data.affected_appointments.length, 1); assert.equal(del.data.affected_appointments[0].code, 'AP-T1');
});

test('NS-09: QR hết hạn/giả mạo bị từ chối; thiết bị lạ và ngoài bán kính chờ duyệt; giờ máy chủ', async () => {
  const u = await t.login('nurse'), e = await mkEmp({ user_id: u.userId });
  const qr = await hrU.get('/api/hr/qr/current'); assert.equal(qr.status, 200);
  assert.equal((await u.get('/api/hr/qr/current')).status, 403);
  const bad = qr.data.token.slice(0, -1) + (qr.data.token.endsWith('a') ? 'b' : 'a');
  assert.equal((await u.post('/api/hr/attendance/qr', { token: bad, device_id: 'dev-12345678' })).status, 400);
  const old = `${Date.now() - 1000}.abcd1234`; const expired = await u.post('/api/hr/attendance/qr', { token: `${old}.${sign(old)}`, device_id: 'dev-12345678' });
  assert.equal(expired.status, 400); assert.match(expired.data.error, /hết hạn/);
  const p1 = await u.post('/api/hr/attendance/qr', { token: qr.data.token, device_id: 'dev-12345678' });
  assert.equal(p1.data.status, 'pending'); assert.ok(p1.data.flags[0].includes('Thiết bị'));
  assert.equal((await u.get('/api/hr/attendance')).data.length, 0);
  const pend = (await hrU.get('/api/hr/checkins?status=pending')).data.find(c => c.employee_id === e);
  assert.equal((await hrU.post(`/api/hr/checkins/${pend.id}/review`, { approve: true })).status, 200);
  assert.equal((await u.get('/api/hr/attendance')).data.length, 1);
  const td = await u.post('/api/hr/trusted-devices', { fingerprint: 'dev-12345678', label: 'Điện thoại' });
  await hrU.post(`/api/hr/trusted-devices/${td.data.id}/decide`, { approve: true });
  await hrU.put('/api/hr/geofence', { lat: 10.7769, lng: 106.7009, radius_m: 100 });
  const far = await u.post('/api/hr/attendance/qr', { token: (await hrU.get('/api/hr/qr/current')).data.token, device_id: 'dev-12345678', lat: 10.80, lng: 106.70 });
  assert.equal(far.data.status, 'pending'); assert.match(far.data.flags[0], /Ngoài bán kính/);
  const near = await u.post('/api/hr/attendance/qr', { token: (await hrU.get('/api/hr/qr/current')).data.token, device_id: 'dev-12345678', lat: 10.7770, lng: 106.7010 });
  assert.equal(near.data.status, 'ok'); assert.equal(near.data.server_time.slice(0, 10), new Date().toLocaleDateString('sv-SE'));
  await hrU.put('/api/hr/geofence', { clear: true });
});

test('NS-11/12: vượt quỹ phép chuyển nghỉ không lương; nghỉ bù cộng quỹ; ngày lễ đổi hệ số', async () => {
  const u = await t.login('nurse'), hr = await t.login('hr'), e = await mkEmp({ user_id: u.userId });
  const l = await u.post('/api/hr/leaves', { type: 'annual', from_date: '2027-05-03', to_date: '2027-05-31', convert_unpaid: true });
  assert.equal(l.status, 200, JSON.stringify(l.data)); assert.ok(l.data.converted_unpaid_days > 0);
  const list = (await hr.get('/api/hr/leaves')).data.filter(x => x.employee_id === e);
  assert.ok(list.some(x => x.type === 'unpaid') && list.some(x => x.type === 'annual'));
  assert.equal((await u.post(`/api/hr/leaves/${l.data.id}/cancel`, {})).status, 200);
  await hr.post('/api/hr/holidays', { date: '2027-01-01', name: 'Tết Dương lịch' });
  const ot = await u.post('/api/hr/overtime', { work_date: '2027-01-01', hours: 8, day_type: 'weekday', consent: true, settle: 'comp' });
  assert.equal(ot.status, 200, JSON.stringify(ot.data));
  assert.equal((await hr.get('/api/hr/overtime')).data.find(o => o.id === ot.data.id).day_type, 'holiday');
  assert.equal((await hr.post(`/api/hr/overtime/${ot.data.id}/decide`, {})).status, 200);
  assert.equal((await u.get('/api/hr/overtime/comp-balance')).data.remaining_hours, 8);
  assert.equal((await u.post('/api/hr/leaves', { type: 'comp', from_date: '2027-06-01', to_date: '2027-06-02' })).status, 400);   // cần 16 giờ
  assert.equal((await u.post('/api/hr/leaves', { type: 'comp', from_date: '2027-06-01', to_date: '2027-06-01' })).status, 200);
  assert.equal((await u.get('/api/hr/overtime/comp-balance')).data.remaining_hours, 0);
});

test('NS-12/19: tăng ca ban đêm có phụ cấp 20% trong phiếu lương; khóa đề xuất hiện ở legal-missing', async () => {
  const u = await t.login('nurse'), acc = await t.login('accountant'), e = await mkEmp({ user_id: u.userId });
  await mkContract(e, { base_salary: 26000000, start_date: '2026-07-01' });
  const ot = await u.post('/api/hr/overtime', { work_date: '2026-07-08', hours: 2, day_type: 'weekday', night: true, consent: true });
  assert.equal(ot.status, 200, JSON.stringify(ot.data)); await hrU.post(`/api/hr/overtime/${ot.data.id}/decide`, {});
  await hrU.post('/api/hr/attendance', { employee_id: e, work_date: '2026-07-01', note: 'x' });
  const per = await acc.post('/api/hr/payroll/periods', { month: '2026-07', standard_days: 26 });
  await acc.post(`/api/hr/payroll/periods/${per.data.id}/calculate`, {});
  const s = (await acc.get(`/api/hr/payroll/periods/${per.data.id}/slips`)).data.slips.find(x => x.employee.id === e);
  assert.equal(s.overtimePay, 2 * 125000 * (1.5 + 0.2 * 1.5));   // 450.000
  assert.equal(s.night_extra_pay, 75000);
  // Khóa đề xuất: chưa có trong config thì hiện ở legal-missing; đã ghép vào config thì phải nằm trong danh sách chờ pháp chế xác nhận.
  const cfg = JSON.parse(require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'config', 'legal-params.json'), 'utf8'));
  const pendingNight = (cfg._pending_review || []).some(p => p.path === 'overtime.night_extra_ot_pct');
  assert.ok((await hrU.get('/api/hr/legal-missing')).data.missing.includes('overtime.night_extra_ot_pct') || pendingNight);
  const pr = await acc.get(`/api/hr/payslips/${s.id}/print`); assert.match(pr.data, /phụ cấp ban đêm/);
});

test('NS-14: hoa hồng cố định, lũy tiến, chia nhiều người, trừ ngược hoàn tiền, xem hóa đơn gốc', async () => {
  const d1 = await t.login('doctor'), d2 = await t.login('doctor'), acc = await t.login('accountant');
  const e1 = await mkEmp({ user_id: d1.userId }), e2 = await mkEmp({ user_id: d2.userId });
  for (const e of [e1, e2]) { await mkContract(e, { start_date: '2026-08-01' }); await hrU.post('/api/hr/attendance', { employee_id: e, work_date: '2026-08-03', note: 'x' }); }
  const pt = t.db.run(`INSERT INTO patients(full_name) VALUES ('BN HH')`).id, v = t.db.run('INSERT INTO visits(patient_id, doctor_id) VALUES (?,?)', pt, d1.userId).id;
  const mk = (cat, price) => t.db.run(`INSERT INTO services(code, name, category, price) VALUES (?,?,?,?)`, 'S' + Math.random().toString(36).slice(2, 8), 'DV ' + cat, cat, price).id;
  const sx = mk('xn', 1000000), sc = mk('sa', 500000), sp = mk('pt', 4000000);
  const vs = (sid, by, qty = 1) => t.db.run(`INSERT INTO visit_services(visit_id, service_id, quantity, unit_price, ordered_by, status, result_at) VALUES (?,?,?,?,?,'done','2026-08-10T10:00')`, v, sid, qty, t.db.get('SELECT price FROM services WHERE id = ?', sid).price, by).id;
  const a = vs(sx, d1.userId); vs(sc, d1.userId, 2); const c = vs(sp, d1.userId);
  await acc.post('/api/hr/commission-rules', { name: 'XN cố định', category: 'xn', type: 'fixed', fixed_amount: 50000 });
  await acc.post('/api/hr/commission-rules', { name: 'Siêu âm 10%', category: 'sa', rate: 0.1 });
  await acc.post('/api/hr/commission-rules', { name: 'Thủ thuật lũy tiến', category: 'pt', type: 'tiered', tiers: [{ from: 0, rate: 0.05 }, { from: 3000000, rate: 0.1 }] });
  assert.equal((await acc.post('/api/hr/commission-splits', { visit_service_id: c, shares: [{ user_id: d1.userId, pct: 60 }, { user_id: d2.userId, pct: 30 }] })).status, 400);
  assert.equal((await acc.post('/api/hr/commission-splits', { visit_service_id: c, shares: [{ user_id: d1.userId, pct: 60 }, { user_id: d2.userId, pct: 40 }] })).status, 200);
  const rc = t.db.run(`INSERT INTO fin_receipts(code, visit_id, patient_id, cashier_id, subtotal, patient_gross, patient_due, created_at) VALUES ('PT-HH1', ?, ?, 1, 1000000, 1000000, 1000000, '2026-08-10T11:00')`, v, pt).id;
  const it = t.db.run(`INSERT INTO fin_receipt_items(receipt_id, kind, ref_id, name, qty, unit_price, amount, patient_amount) VALUES (?, 'service', ?, 'XN', 1, 1000000, 1000000, 1000000)`, rc, a).id;
  t.db.run(`INSERT INTO fin_refunds(receipt_id, amount, method, reason, item_ids, status, requested_by, paid_at) VALUES (?, 1000000, 'cash', 'hoàn', ?, 'paid', 1, '2026-08-20T09:00')`, rc, JSON.stringify([it]));
  const per = await acc.post('/api/hr/payroll/periods', { month: '2026-08', standard_days: 26 });
  await acc.post(`/api/hr/payroll/periods/${per.data.id}/calculate`, {});
  const slips = (await acc.get(`/api/hr/payroll/periods/${per.data.id}/slips`)).data.slips;
  const s1 = slips.find(x => x.employee.id === e1), s2 = slips.find(x => x.employee.id === e2);
  // d1: XN +50.000 rồi hoàn -50.000; siêu âm 2x500.000x10% = 100.000; thủ thuật 60% x 4tr = 2,4tr x 5% = 120.000
  assert.equal(s1.commission, 220000);
  assert.equal(s2.commission, 80000);   // 40% x 4tr = 1,6tr x 5%
  const det = (await acc.get(`/api/hr/payroll/periods/${per.data.id}/commission/${e1}`)).data;
  assert.ok(det.lines.some(l => l.type === 'refund' && l.receipt_code === 'PT-HH1' && l.commission === -50000));
  assert.ok(det.lines.some(l => l.type === 'service' && l.receipt_code === 'PT-HH1'));
  assert.equal(det.lines.reduce((t2, l) => t2 + l.commission, 0), s1.commission);
  assert.equal(commissionDetail([{ id: 1, category: 'x', base: 4e6 }, { id: 2, category: 'x', base: 2e6 }], [{ category: 'x', type: 'tiered', tiers: [{ from: 0, rate: 0.05 }, { from: 3e6, rate: 0.1 }] }]).total, 150000 + 300000);
});

test('NS-15: thưởng/trừ chuyên cần chờ duyệt, người lập không tự duyệt, thu hồi trước khi chốt, đi trễ tự trừ thưởng chuyên cần', async () => {
  const acc = await t.login('accountant'), mgr = await t.login('manager'), u = await t.login('nurse');
  const e = await mkEmp({ user_id: u.userId });
  await mkContract(e, { start_date: '2026-09-01' });
  const cc = await acc.post('/api/hr/pay-components', { code: 'CC_NS15', name: 'Thưởng chuyên cần NS15', kind: 'attendance_bonus' });
  assert.equal((await acc.post(`/api/hr/employees/${e}/components`, { component_id: cc.data.id, amount: 100000, from_date: '2026-09-01' })).status, 200);
  const bonus = await acc.post('/api/hr/adjustments', { employee_id: e, month: '2026-09', kind: 'bonus', amount: 500000, reason: 'Hoàn thành tốt' });
  assert.equal(bonus.data.status, 'pending');
  assert.equal((await acc.post(`/api/hr/adjustments/${bonus.data.id}/decide`, {})).status, 403);   // người lập không tự duyệt
  const rev = await acc.post('/api/hr/adjustments', { employee_id: e, month: '2026-09', kind: 'attendance_cut', amount: 300000, reason: 'Nhầm lẫn' });
  assert.equal(rev.status, 200, JSON.stringify(rev.data));
  assert.equal((await acc.post('/api/hr/attendance-cut-rules', { from_min: 6, to_min: 30, amount: 20000 })).status, 200);
  await acc.post('/api/hr/attendance-cut-rules', { from_min: 31, amount: 50000 });
  assert.equal((await acc.get('/api/hr/penalty-rules')).status, 404, 'không còn API phạt');
  await hrU.post('/api/hr/shifts', { employee_id: e, work_date: '2026-09-07', start_time: '08:00', end_time: '17:00' });
  const dev = (await hrU.post('/api/hr/devices', { name: 'M3' })).data.id, cd = (await hrU.get('/api/hr/employees/' + e)).data.code;
  await hrU.post(`/api/hr/devices/${dev}/sync`, { logs: [{ code: cd, ts: '2026-09-07T08:10:00' }] });   // trễ 10 phút
  await hrU.post('/api/hr/shifts', { employee_id: e, work_date: '2026-09-09', start_time: '08:00', end_time: '17:00' });
  await hrU.post(`/api/hr/devices/${dev}/sync`, { logs: [{ code: cd, ts: '2026-09-09T08:45:00' }] });   // trễ 45 phút
  const per = await acc.post('/api/hr/payroll/periods', { month: '2026-09', standard_days: 26 });
  await acc.post(`/api/hr/payroll/periods/${per.data.id}/calculate`, {});
  let s = (await acc.get(`/api/hr/payroll/periods/${per.data.id}/slips`)).data.slips.find(x => x.employee.id === e);
  assert.equal(s.bonus, 0);   // chưa duyệt thì chưa vào kỳ lương
  assert.equal(s.attendanceCut, 70000);   // trễ 10 phút = 20.000; trễ 45 phút = 50.000, trừ vào thưởng chuyên cần 100.000
  assert.equal(s.attendancePaid, 30000); assert.equal(s.penalty, 0);
  const salary0 = s.salaryByDays;
  assert.equal((await mgr.post(`/api/hr/adjustments/${bonus.data.id}/decide`, { approve: true })).status, 200);
  assert.equal((await mgr.post(`/api/hr/adjustments/${rev.data.id}/decide`, { approve: false })).status, 400);   // từ chối cần lý do
  assert.equal((await mgr.post(`/api/hr/adjustments/${rev.data.id}/decide`, { approve: true })).status, 200);
  await acc.post(`/api/hr/payroll/periods/${per.data.id}/calculate`, {});
  s = (await acc.get(`/api/hr/payroll/periods/${per.data.id}/slips`)).data.slips.find(x => x.employee.id === e);
  // 300.000 + 70.000 vượt mức thưởng 100.000: chỉ trừ hết thưởng chuyên cần, phần vượt không trừ vào lương
  assert.equal(s.attendanceCut, 100000); assert.equal(s.attendanceCutUnapplied, 270000); assert.equal(s.attendancePaid, 0);
  assert.equal(s.salaryByDays, salary0, 'lương theo ngày công không đổi'); assert.ok(s.warnings.some(w => /không trừ vào lương/.test(w)), s.warnings.join('; '));
  assert.equal((await acc.post(`/api/hr/adjustments/${rev.data.id}/revoke`, { reason: 'Lập nhầm' })).status, 200);
  await acc.post(`/api/hr/payroll/periods/${per.data.id}/calculate`, {});
  s = (await acc.get(`/api/hr/payroll/periods/${per.data.id}/slips`)).data.slips.find(x => x.employee.id === e);
  assert.equal(s.bonus, 500000); assert.equal(s.attendanceCut, 70000); assert.equal(s.attendancePaid, 30000);
  await acc.post(`/api/hr/payroll/periods/${per.data.id}/lock`, {});
  assert.equal((await acc.post(`/api/hr/adjustments/${bonus.data.id}/revoke`, { reason: 'x' })).status, 409);   // đã chốt kỳ
  const sl = await u.get(`/api/hr/payslips/${s.id}/print`);
  assert.match(sl.data, /Trừ chuyên cần: đi trễ 2026-09-09/); assert.match(sl.data, /Thưởng: Hoàn thành tốt/); assert.match(sl.data, /Thưởng chuyên cần \(mức/);
  assert.doesNotMatch(sl.data, /Phạt/); assert.doesNotMatch(sl.data, /onclick=/, 'không có script nội tuyến (CSP)');
});

test('NS-16: tạm ứng: vượt hạn mức bị từ chối, duyệt rồi chi, trừ đúng số theo kỳ, lương cuối trừ hết nợ', async () => {
  const acc = await t.login('accountant'), mgr = await t.login('manager'), u = await t.login('nurse');
  const e = await mkEmp({ user_id: u.userId });
  await mkContract(e, { base_salary: 20000000, start_date: '2026-10-01' });
  assert.equal((await u.get('/api/hr/advances/balance')).data.limit, 10000000);
  assert.equal((await u.post('/api/hr/advances', { amount: 12000000 })).status, 400);   // vượt hạn mức 50%
  const ad = await u.post('/api/hr/advances', { amount: 9000000, installments: 3, reason: 'Việc gia đình' });
  assert.equal(ad.status, 200, JSON.stringify(ad.data));
  assert.equal((await u.post('/api/hr/advances', { amount: 2000000 })).status, 400);    // cộng dồn vượt hạn mức
  assert.equal((await u.post(`/api/hr/advances/${ad.data.id}/decide`, {})).status, 403);
  assert.equal((await acc.post(`/api/hr/advances/${ad.data.id}/pay`, {})).status, 409);   // chưa duyệt
  assert.equal((await mgr.post(`/api/hr/advances/${ad.data.id}/decide`, {})).status, 200);
  assert.equal((await acc.post(`/api/hr/advances/${ad.data.id}/pay`, {})).status, 200);
  assert.equal((await u.get('/api/hr/advances/balance')).data.outstanding, 9000000);
  const run = async (month) => { for (let d = 1; d <= 3; d++) await hrU.post('/api/hr/attendance', { employee_id: e, work_date: `${month}-0${d}`, note: 'x' });
    const per = await acc.post('/api/hr/payroll/periods', { month, standard_days: 26 }); await acc.post(`/api/hr/payroll/periods/${per.data.id}/calculate`, {});
    return { per, slip: (await acc.get(`/api/hr/payroll/periods/${per.data.id}/slips`)).data.slips.find(x => x.employee.id === e) }; };
  const cur = new Date().toLocaleDateString('sv-SE').slice(0, 7);
  const r1 = await run(cur);
  assert.equal(r1.slip.advance, 3000000); assert.equal(r1.slip.advance_lines[0].amount, 3000000);
  await acc.post(`/api/hr/payroll/periods/${r1.per.data.id}/lock`, {});
  assert.equal((await u.get('/api/hr/advances/balance')).data.outstanding, 6000000);
  await hrU.put('/api/hr/employees/' + e, { status: 'resigned', resigned_at: '2027-02-10', skip_offboarding_reason: 'Test: nghỉ không qua bàn giao' });
  const r2 = await run('2027-02');
  assert.equal(r2.slip.advance, 6000000); assert.ok(r2.slip.warnings.some(w => /lương cuối/i.test(w)));
});

test('NS-13: thành phần lương thêm không cần sửa mã, đổi mức có lịch sử', async () => {
  const acc = await t.login('accountant'), e = await mkEmp();
  await mkContract(e, { start_date: '2026-10-01' });
  const c = await acc.post('/api/hr/pay-components', { name: 'Phụ cấp độc hại', taxable: true });
  assert.equal(c.status, 200);
  const d = await acc.post('/api/hr/pay-components', { name: 'Trừ quỹ', kind: 'deduction' });
  const asg = (id, amount, from) => acc.post(`/api/hr/employees/${e}/components`, { component_id: id, amount, from_date: from });
  assert.equal((await asg(c.data.id, 1000000, '2026-10-01')).status, 200);
  assert.equal((await asg(c.data.id, 2000000, '2026-10-16')).status, 200);   // đổi mức giữa kỳ
  await asg(d.data.id, 100000, '2026-10-01');
  await hrU.post('/api/hr/attendance', { employee_id: e, work_date: '2026-10-02', note: 'x' });
  const per = await acc.post('/api/hr/payroll/periods', { month: '2026-10', standard_days: 26 });
  await acc.post(`/api/hr/payroll/periods/${per.data.id}/calculate`, {});
  const s = (await acc.get(`/api/hr/payroll/periods/${per.data.id}/slips`)).data.slips.find(x => x.employee.id === e);
  const allow = { amount: s.allowances.filter(a => a.name === 'Phụ cấp độc hại').reduce((x, a) => x + a.amount, 0) };
  assert.equal(allow.amount, Math.round(1000000 * 15 / 31) + Math.round(2000000 * 16 / 31));
  assert.equal(s.otherDeductions, 100000);
  assert.equal(s.net, s.gross - s.insurance.employee.total - s.tax - 100000);
  assert.equal((await acc.get(`/api/hr/employees/${e}/salary-history`)).data.components.length, 3);
});

test('NS-17/18: bảng kê BHXH khớp tổng bảng lương, tăng/giảm; quyết toán thuế năm', async () => {
  const acc = await t.login('accountant'), e = await mkEmp({ tax_code: '8777777777' });
  await mkContract(e, { start_date: '2026-11-01' });
  await hrU.post('/api/hr/attendance', { employee_id: e, work_date: '2026-11-02', note: 'x' });
  const m11 = (await acc.get('/api/hr/payroll/periods')).data.find(p => p.month === '2026-11');
  await acc.post(`/api/hr/payroll/periods/${m11.id}/calculate`, {});
  const st = (await acc.get('/api/hr/insurance/statement?month=2026-11')).data;
  const slips = (await acc.get(`/api/hr/payroll/periods/${m11.id}/slips`)).data.slips.filter(s => s.input.insured);
  assert.equal(st.total.employee, slips.reduce((s, x) => s + x.insurance.employee.total, 0));
  assert.equal(st.total.employer, slips.reduce((s, x) => s + x.insurance.employer.total, 0));
  assert.match((await acc.get('/api/hr/insurance/statement?month=2026-11&format=csv')).data, /Tổng cộng/);
  const ch = (await acc.get('/api/hr/insurance/changes?month=2026-11')).data; assert.ok(Array.isArray(ch.increase) && Array.isArray(ch.decrease));
  assert.equal((await t.login('nurse').then(u => u.get('/api/hr/insurance/statement?month=2026-11'))).status, 403);
  const ann = await acc.get('/api/hr/tax/annual?year=2026'); assert.equal(ann.status, 200);
  assert.ok(ann.data.rows.length > 0);
  assert.match((await acc.get('/api/hr/tax/annual?year=2026&format=csv')).data, /Chênh lệch/);
  assert.equal((await hrU.get('/api/hr/tax/annual?year=1999')).status, 400);
});

test('quyết toán thuế năm: tính thuế trên thu nhập cả năm, chênh lệch nộp thêm/hoàn', () => {
  const Lx = { personal_income_tax: { brackets: BR, self_deduction: 11e6, dependant_deduction: 4.4e6 } };
  const mTax = progressiveTax(30e6 - 2.1e6 - 11e6, BR);
  const months = Array.from({ length: 12 }, (_, i) => ({ month: `2026-${i + 1}`, taxableBeforeDeduction: 30e6, insurance: 2.1e6, familyDeduction: 11e6, tax: mTax }));
  const r = annualSettlement(months, 2026, Lx);
  assert.equal(r.taxable, 12 * 16.9e6);
  assert.equal(r.taxDue, progressiveTax(12 * 16.9e6, BR.map(b => ({ up_to: b.up_to == null ? null : b.up_to * 12, rate: b.rate }))));
  assert.equal(r.diff, r.taxDue - 12 * mTax);
  const low = [{ taxableBeforeDeduction: 40e6, insurance: 0, familyDeduction: 11e6, tax: progressiveTax(29e6, BR) }, { taxableBeforeDeduction: 5e6, insurance: 0, familyDeduction: 11e6, tax: 0 }];
  assert.ok(annualSettlement(low, 2026, Lx).diff < 0);
});

// ================= Đợt 2: giai đoạn 5-7, phạm vi khu vực, giao hàng =================
const { pbkdf2Sync, createDecipheriv } = nodeCrypto;
let seq2 = 0;
async function loginAt(branchId, ...roles) {   // tài khoản thuộc chi nhánh (khu vực) chỉ định
  const username = `s${++seq2}_${roles.join('_')}`, password = 'Passw0rd123';
  const r = await t.admin.post('/api/users', { username, full_name: username, password, roles, branch_id: branchId });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const c = t.client(); await c.post('/api/auth/login', { username, password });
  await c.post('/api/auth/password', { old_password: password, new_password: password + 'x' }); c.userId = r.data.id; return c;
}
const mkPeriod = async (cl, month, std = 26) => { const p = await cl.post('/api/hr/payroll/periods', { month, standard_days: std }); assert.equal(p.status, 200, JSON.stringify(p.data)); return p.data.id; };

test('phạm vi khu vực (staff): nhân viên, ca, công, kỳ lương lọc theo khu vực; liên kết đúng phần staff, không bắc cầu', async () => {
  t.db.run(`INSERT OR IGNORE INTO regions(id, code, name) VALUES (2, 'KV2', 'Khu vực 2'), (3, 'KV3', 'Khu vực 3')`);
  t.db.run(`INSERT OR IGNORE INTO branches(id, code, name, region_id) VALUES (2, 'CN02', 'Chi nhánh 2', 2), (3, 'CN03', 'Chi nhánh 3', 3)`);
  t.db.run(`UPDATE users SET roles = 'hr,accountant' WHERE username = 'admin'`);   // chủ tự mang thêm vai trò nhân sự để thao tác
  const hr1 = await loginAt(1, 'hr'), hr2 = await loginAt(2, 'hr'), acc1 = await loginAt(1, 'accountant'), acc2 = await loginAt(2, 'accountant'), owner = t.admin;
  const mk = async (cl, extra = {}) => { const n = ++seq; const r = await cl.post('/api/hr/employees', { full_name: 'KV NV ' + n, dob: '1990-01-01', national_id: String(300000000000 + n * 7919), join_date: '2020-01-01', position: 'Điều dưỡng', bank_account: '99' + n, bank_name: 'VCB', ...extra }); assert.equal(r.status, 200, JSON.stringify(r.data)); return r.data.id; };
  const e1 = await mk(hr1), e2 = await mk(hr2), e3 = await mk(owner, { branch_id: 3 });
  assert.equal((await hr1.post('/api/hr/employees', { full_name: 'X', dob: '1990-01-01', national_id: '311111111111', join_date: '2020-01-01', position: 'Y', branch_id: 2 })).status, 403);
  const ids = async (cl) => (await cl.get('/api/hr/employees')).data.map(x => x.id);
  assert.ok((await ids(hr1)).includes(e1)); assert.ok(!(await ids(hr1)).includes(e2)); assert.ok(!(await ids(hr1)).includes(e3));
  assert.ok((await ids(hr2)).includes(e2) && !(await ids(hr2)).includes(e1));
  const all = await ids(owner); assert.ok(all.includes(e1) && all.includes(e2) && all.includes(e3));
  assert.equal((await hr1.get('/api/hr/employees/' + e2)).status, 403);
  assert.equal((await hr1.put('/api/hr/employees/' + e2, { phone: '0900000000' })).status, 403);
  assert.equal((await hr1.get('/api/hr/attendance?employee_id=' + e2)).status, 403);
  const sh = (cl, emp, d, extra = {}) => cl.post('/api/hr/shifts', { employee_id: emp, work_date: d, start_time: '08:00', end_time: '12:00', ...extra });
  assert.equal((await sh(hr1, e2, '2027-07-05')).status, 403);
  assert.equal((await sh(hr1, e1, '2027-07-05', { branch_id: 2 })).status, 403);   // ca liên khu vực khi chưa liên kết
  assert.equal((await sh(hr1, e1, '2027-07-05')).status, 200);
  assert.equal((await sh(hr2, e2, '2027-07-05')).status, 200);
  assert.ok(!(await hr1.get('/api/hr/shifts?from=2027-07-01&to=2027-07-31')).data.some(s => s.employee_id === e2));
  assert.ok((await owner.get('/api/hr/shifts?from=2027-07-01&to=2027-07-31')).data.some(s => s.employee_id === e2));
  for (const [cl, id] of [[hr1, e1], [hr2, e2], [owner, e3]]) {
    assert.equal((await cl.post('/api/hr/contracts', { employee_id: id, type: 'indefinite', start_date: '2026-01-01', base_salary: 26000000 })).status, 200);
    await cl.post('/api/hr/attendance', { employee_id: id, work_date: '2027-07-02', note: 'test' });
  }
  assert.ok(!(await hr1.get('/api/hr/contracts')).data.some(c => c.employee_id === e2));
  assert.ok(!(await hr1.get('/api/hr/timesheet?month=2027-07')).data.rows.some(x => x.employee_id === e2));
  const per = await mkPeriod(acc1, '2027-07');
  const c1 = await acc1.post(`/api/hr/payroll/periods/${per}/calculate`, {}); assert.equal(c1.status, 200, JSON.stringify(c1.data));
  assert.ok(c1.data.slips.some(s => s.employee_id === e1) && !c1.data.slips.some(s => s.employee_id === e2));
  assert.equal((await acc2.post(`/api/hr/payroll/periods/${per}/calculate`, {})).status, 200);   // KV2 tính phần của mình, không xóa phần KV1
  const sl = async (cl, q = '') => (await cl.get(`/api/hr/payroll/periods/${per}/slips${q}`)).data.slips.map(s => s.employee.id);
  assert.ok((await sl(acc1)).includes(e1) && !(await sl(acc1)).includes(e2));
  assert.ok((await sl(acc2)).includes(e2) && !(await sl(acc2)).includes(e1));
  assert.equal((await owner.post(`/api/hr/payroll/periods/${per}/calculate`, {})).status, 200);
  const oa = await sl(owner); assert.ok([e1, e2, e3].every(x => oa.includes(x)));
  assert.deepEqual((await sl(owner, '?region_id=2')).filter(x => [e1, e2, e3].includes(x)), [e2]);
  assert.equal((await acc1.get(`/api/hr/payroll/periods/${per}/slips?region_id=2`)).status, 403);
  assert.equal((await acc1.post(`/api/hr/payroll/periods/${per}/lock`, {})).status, 403);   // kỳ có phiếu ngoài phạm vi
  assert.equal((await owner.get(`/api/hr/payroll/periods/${per}/bank-csv`)).status, 409);
  assert.equal((await owner.post(`/api/hr/payroll/periods/${per}/lock`, {})).status, 200);
  const code2 = t.db.get('SELECT code FROM hr_employees WHERE id = ?', e2).code;
  const st = (await acc1.get('/api/hr/insurance/statement?month=2027-07')).data;
  assert.ok(st.rows.length > 0 && st.rows.every(x => x.code !== code2));
  // Liên kết KV1-KV2 phần staff; nhóm 2-3 chỉ kho thuốc: KV3 vẫn không thấy (không bắc cầu)
  const lk = t.db.run(`INSERT INTO region_links(name, scopes) VALUES ('1-2 nhân sự', 'staff')`).id; t.db.run('INSERT INTO region_link_members(link_id, region_id) VALUES (?,1), (?,2)', lk, lk);
  const lk2 = t.db.run(`INSERT INTO region_links(name, scopes) VALUES ('2-3 kho', 'pharmacy')`).id; t.db.run('INSERT INTO region_link_members(link_id, region_id) VALUES (?,2), (?,3)', lk2, lk2);
  assert.ok((await ids(hr1)).includes(e2)); assert.ok(!(await ids(hr1)).includes(e3));
  assert.equal((await hr1.get('/api/hr/employees/' + e2)).status, 200); assert.equal((await hr1.get('/api/hr/employees/' + e3)).status, 403);
  assert.equal((await sh(hr1, e2, '2027-07-06')).status, 200);                       // xếp ca liên khu vực
  assert.equal((await sh(hr1, e1, '2027-07-07', { branch_id: 2 })).status, 200);     // địa điểm ở KV2
  assert.equal((await sh(hr1, e3, '2027-07-06')).status, 403);
  assert.equal((await sh(hr1, e1, '2027-07-08', { branch_id: 3 })).status, 403);
  assert.ok((await hr1.get('/api/hr/shifts?from=2027-07-01&to=2027-07-31')).data.some(s => s.employee_id === e2));
  t.db.run('UPDATE region_links SET active = 0');   // gỡ liên kết: mất quyền ngay
  assert.ok(!(await ids(hr1)).includes(e2));
});

test('hrSchedule.canBook: ca làm, nghỉ phép, chứng chỉ; bác sĩ chưa có hồ sơ nhân sự thì cho qua', async () => {
  const svc = t.app.ctx.services.hrSchedule; assert.equal(typeof svc.canBook, 'function');
  const doc = await t.login('doctor'), e = await mkEmp({ user_id: doc.userId });
  assert.equal(svc.canBook(doc.userId, '2027-08-02T09:00').ok, false);   // chưa có chứng chỉ
  await hrU.post(`/api/hr/employees/${e}/licenses`, { type: 'CCHN', number: 'CC-CB-1', expires_at: '2030-01-01' });
  assert.match(svc.canBook(doc.userId, '2027-08-02T09:00').reason, /khung giờ/);   // chưa có ca
  assert.equal((await hrU.post('/api/hr/shifts', { employee_id: e, work_date: '2027-08-02', start_time: '08:00', end_time: '12:00', kind: 'doctor', max_patients: 1 })).status, 200);
  await hrU.post('/api/hr/shifts/publish', { from: '2027-08-01', to: '2027-08-31', force: true });
  assert.equal(svc.canBook(doc.userId, '2027-08-02T09:00').ok, true);
  assert.equal(svc.canBook(doc.userId, '2027-08-02T13:00').ok, false);
  const lv = await hrU.post('/api/hr/leaves', { employee_id: e, type: 'annual', from_date: '2027-08-02', to_date: '2027-08-02' });
  await (await t.login('hr')).post(`/api/hr/leaves/${lv.data.id}/decide`, {});
  const r = svc.canBook(doc.userId, '2027-08-02T09:00'); assert.equal(r.ok, false); assert.match(r.reason, /nghỉ phép/);
  assert.equal(svc.canBook(999999, '2027-08-02T09:00').ok, true);   // không có hồ sơ nhân sự: không có căn cứ chặn
  assert.equal(svc.canBook(doc.userId, 'sai').ok, false);
  assert.equal(typeof t.app.ctx.services.hrStaff.statusOf, 'function');
});

test('shipper: xếp ca, chấm công; phụ cấp theo số đơn giao thành công trong kỳ, mức cấu hình theo ngày, hiện trên phiếu lương', async () => {
  const ship = await t.login('shipper'), acc = await t.login('accountant'), e = await mkEmp({ user_id: ship.userId, position: 'Giao hàng' });
  await mkContract(e, { base_salary: 10000000 });
  assert.equal((await hrU.post('/api/hr/shifts', { employee_id: e, work_date: '2027-01-04', start_time: '07:00', end_time: '15:00', kind: 'delivery' })).status, 200);
  await hrU.post('/api/hr/shifts/publish', { from: '2027-01-01', to: '2027-01-31', force: true });
  assert.equal((await ship.get('/api/hr/shifts?from=2027-01-01&to=2027-01-31')).data.length, 1);
  assert.ok([200, 409].includes((await ship.post('/api/hr/attendance/check', {})).status));   // 409 nếu bảng công tháng hiện tại đã bị test khác khóa
  assert.equal((await ship.get('/api/hr/payroll/periods')).status, 403);
  const deliv = (status, at, to = ship.userId) => t.db.run(`INSERT INTO deliveries(code, source_type, status, assigned_to, delivered_at) VALUES (?,?,?,?,?)`, 'DG' + Math.random().toString(36).slice(2, 8), 'prescription', status, to, at);
  deliv('delivered', '2027-01-05T10:00'); deliv('delivered', '2027-01-20 09:30:00'); deliv('delivered', '2027-01-31T23:00');
  deliv('failed', '2027-01-06T10:00'); deliv('delivered', '2027-02-01T08:00'); deliv('delivered', '2026-12-31T08:00'); deliv('delivered', '2027-01-07T08:00', 1);   // không tính
  assert.equal((await ship.post('/api/hr/ship-rates', { per_order: 5000, effective_from: '2026-01-01' })).status, 403);
  assert.equal((await acc.post('/api/hr/ship-rates', { per_order: -1, effective_from: '2026-01-01' })).status, 400);
  assert.equal((await acc.post('/api/hr/ship-rates', { per_order: 15000, effective_from: '2026-01-01' })).status, 200);
  assert.equal((await acc.post('/api/hr/ship-rates', { per_order: 99000, effective_from: '2027-03-01' })).status, 200);   // hiệu lực sau kỳ
  const per = await mkPeriod(acc, '2027-01');
  await hrU.post('/api/hr/attendance', { employee_id: e, work_date: '2027-01-04', note: 'x' });
  const cal = await acc.post(`/api/hr/payroll/periods/${per}/calculate`, {}); assert.equal(cal.status, 200, JSON.stringify(cal.data));
  const s = (await acc.get(`/api/hr/payroll/periods/${per}/slips`)).data.slips.find(x => x.employee.id === e);
  assert.equal(s.delivery.orders, 3); assert.equal(s.delivery.rate, 15000); assert.equal(s.delivery.amount, 45000);
  assert.ok(s.allowances.some(a => /giao hàng/.test(a.name) && a.amount === 45000));
  assert.equal(s.gross, s.salaryByDays + 45000);
  assert.equal((await acc.post(`/api/hr/payroll/periods/${per}/lock`, {})).status, 200);
  const slipId = (await ship.get('/api/hr/payslips/mine')).data[0].id;
  assert.match((await ship.get(`/api/hr/payslips/${slipId}/print`)).data, /Phụ cấp giao hàng \(3 đơn/);
  const o = (await ship.get('/api/hr/shipper/orders?month=2027-01')).data; assert.equal(o.orders, 3); assert.equal(o.allowance, 45000);
});

test('NS-19: duyệt hai cấp (người lập, người duyệt cấp 1 không chốt), tắt được bằng cấu hình', async () => {
  const mgr = await t.login('manager'), acc = await t.login('accountant'), acc2 = await t.login('accountant'), e = await mkEmp(); await mkContract(e);
  await hrU.post('/api/hr/attendance', { employee_id: e, work_date: '2028-02-02', note: 'x' });
  assert.equal((await mgr.put('/api/hr/payroll/settings', { two_level: true })).status, 200);
  const per = await mkPeriod(acc, '2028-02'); await acc.post(`/api/hr/payroll/periods/${per}/calculate`, {});
  assert.equal((await acc2.post(`/api/hr/payroll/periods/${per}/lock`, {})).status, 409);
  assert.equal((await acc.post(`/api/hr/payroll/periods/${per}/review`, {})).status, 200);
  assert.equal((await acc.post(`/api/hr/payroll/periods/${per}/lock`, {})).status, 403);
  assert.equal((await hrU.post(`/api/hr/payroll/periods/${per}/lock`, {})).status, 403);
  await acc2.post(`/api/hr/payroll/periods/${per}/calculate`, {});   // tính lại: phải duyệt lại
  assert.equal((await mgr.post(`/api/hr/payroll/periods/${per}/lock`, {})).status, 409);
  assert.equal((await acc2.post(`/api/hr/payroll/periods/${per}/review`, {})).status, 200);
  assert.equal((await mgr.post(`/api/hr/payroll/periods/${per}/lock`, {})).status, 200);
  const p = (await mgr.get('/api/hr/payroll/periods')).data.find(x => x.id === per); assert.equal(p.status, 'locked'); assert.ok(p.locked_by && p.created_by && p.reviewed_by);
  const sum = (await mgr.get(`/api/hr/payroll/periods/${per}/summary`)).data; assert.equal(sum.locked_by.id, mgr.userId); assert.equal(sum.reviewed_by.id, acc2.userId);
  assert.equal((await acc.post(`/api/hr/payroll/periods/${per}/calculate`, {})).status, 409);
  assert.equal((await (await t.login('doctor')).put('/api/hr/payroll/settings', { two_level: false })).status, 403);
  assert.equal((await mgr.put('/api/hr/payroll/settings', { two_level: false })).data.two_level, false);
});

test('NS-18: 11 ca thuế đúng từng đồng', () => {
  const run = (inp) => calcPayslip({ standardDays: 26, workDays: 26, periodDate: '2026-11-30', ...inp }, L);
  assert.equal(run({ baseSalary: 20e6 }).tax, 345000);
  assert.equal(run({ baseSalary: 20e6, dependants: 1 }).tax, 125000);
  assert.equal(run({ baseSalary: 20e6, dependants: 2 }).tax, 0);
  assert.equal(run({ baseSalary: 12e6 }).tax, 0);
  assert.equal(run({ baseSalary: 30e6 }).tax, 500000 + 585000);
  assert.equal(run({ baseSalary: 50e6 }).tax, 3310800);
  const hi = run({ baseSalary: 100e6 }); assert.equal(hi.insurance.employee.total, 5046000);
  assert.equal(hi.tax, 500000 + 2000000 + 6000000 + Math.round(23954000 * 0.3));
  assert.equal(run({ baseSalary: 8e6, flatTax: true, insured: false }).tax, 800000);
  assert.equal(run({ baseSalary: 1.5e6, flatTax: true, insured: false }).tax, 0);
  const nr = run({ baseSalary: 10e6, resident: false, insured: false }); assert.equal(nr.tax, Math.round(10e6 * pickPit(L, '2026-11-30').nonResidentRate)); assert.equal(nr.familyDeduction, 0);
  assert.equal(run({ baseSalary: 20e6, allowances: [{ name: 'Ăn trưa', amount: 730000, taxable: false }] }).tax, 345000);
});

test('NS-18: người phụ thuộc cần MST/CCCD, hết hạn tự ngừng giảm trừ; ủy quyền quyết toán; XML và chứng từ', async () => {
  const acc = await t.login('accountant'), u = await t.login('nurse'), e = await mkEmp({ user_id: u.userId, tax_code: '8555000111' }); await mkContract(e);
  await hrU.post('/api/hr/attendance', { employee_id: e, work_date: '2028-03-02', note: 'x' });
  assert.equal((await hrU.post(`/api/hr/employees/${e}/dependants`, { name: 'Con', from_month: '2028-01' })).status, 400);
  assert.equal((await hrU.post(`/api/hr/employees/${e}/dependants`, { name: 'Con', national_id: '079300000001', from_month: '2028-01', to_month: '2028-03' })).status, 200);
  const dep = async (month) => { const p = await mkPeriod(acc, month); await acc.post(`/api/hr/payroll/periods/${p}/calculate`, {}); return (await acc.get(`/api/hr/payroll/periods/${p}/slips`)).data.slips.find(s => s.employee.id === e); };
  const m3 = await dep('2028-03'); assert.equal(m3.input.dependants, 1);
  const m4 = await dep('2028-04'); assert.equal(m4.input.dependants, 0); assert.ok(m4.familyDeduction < m3.familyDeduction);
  assert.equal((await acc.put('/api/hr/tax/authorizations', { employee_id: e, year: 2028, authorized: true, note: 'Ủy quyền công ty' })).status, 200);
  assert.ok((await acc.get('/api/hr/tax/authorizations?year=2028')).data.find(x => x.employee_id === e).authorized);
  for (const m of ['2028-03', '2028-04']) await acc.post(`/api/hr/payroll/periods/${(await acc.get('/api/hr/payroll/periods')).data.find(p => p.month === m).id}/lock`, {});
  const ann = (await acc.get('/api/hr/tax/annual?year=2028')).data; assert.equal(ann.rows.find(r => r.employee_id === e).authorized, true);
  const xml = await acc.get('/api/hr/tax/annual?year=2028&format=xml'); assert.equal(xml.status, 200); assert.match(xml.data, /<QTT_TNCN mau="05\/QTT-TNCN" nam="2028"/); assert.match(xml.data, /uy_quyen="1"/);
  assert.match((await acc.get('/api/hr/tax/annual?year=2028&format=csv')).data, /Ủy quyền quyết toán/);
  const cert = await u.get('/api/hr/tax/certificate?year=2028'); assert.equal(cert.status, 200); assert.match(cert.data, /CHỨNG TỪ KHẤU TRỪ THUẾ/);
  assert.equal((await (await t.login('nurse')).get('/api/hr/tax/annual?year=2028')).status, 403);
});

test('NS-19: tính 100 nhân viên dưới 2 phút, chạy lại cùng kết quả; file chuyển khoản theo mẫu khớp tổng thực lĩnh; cảnh báo âm', async () => {
  const acc = await t.login('accountant'), ids = [];
  for (let i = 0; i < 100; i++) {
    const e = await mkEmp(); ids.push(e);
    t.db.run(`INSERT INTO hr_contracts(employee_id, number, type, start_date, base_salary, insurance_salary, created_by) VALUES (?,?,?,?,?,?,1)`, e, 'HDP' + e, 'indefinite', '2026-01-01', 8000000 + (i % 7) * 1000000, 8000000 + (i % 7) * 1000000);
    t.db.run('INSERT INTO hr_attendance(employee_id, work_date, day_value, source) VALUES (?,?,1,?)', e, '2027-05-03', 'manual');
  }
  const neg = ids[0]; t.db.run(`INSERT INTO hr_advances(employee_id, amount, installments, status, paid_at) VALUES (?,?,1,'paid','2027-04-01')`, neg, 50000000);
  const per = await mkPeriod(acc, '2027-05'), t0 = Date.now();
  const c1 = await acc.post(`/api/hr/payroll/periods/${per}/calculate`, {}); assert.equal(c1.status, 200, JSON.stringify(c1.data).slice(0, 200));
  assert.ok(Date.now() - t0 < 120000, 'tính lương quá 2 phút'); assert.ok(c1.data.slips.length >= 100);
  assert.ok(c1.data.slips.find(s => s.employee_id === neg).warnings.includes('Thực lĩnh âm'));
  const c2 = await acc.post(`/api/hr/payroll/periods/${per}/calculate`, {}); assert.deepEqual(c2.data.slips.map(s => [s.employee_id, s.net]), c1.data.slips.map(s => [s.employee_id, s.net]));
  assert.equal((await acc.get(`/api/hr/payroll/periods/${per}/bank-file?bank=vcb`)).status, 409);
  await acc.post(`/api/hr/payroll/periods/${per}/lock`, {});
  for (const bank of ['vcb', 'bidv', 'tcb']) {
    const f = (await acc.get(`/api/hr/payroll/periods/${per}/bank-file?bank=${bank}`)).data, lines = f.replace('\uFEFF', '').trim().split('\r\n').slice(1);
    const col = bank === 'vcb' ? 4 : bank === 'bidv' ? 3 : 5, total = lines.reduce((s, l) => s + Number(l.split(',')[col]), 0);
    assert.equal(total, c1.data.slips.filter(s => s.net > 0).reduce((s, x) => s + x.net, 0), bank);
  }
  assert.equal((await acc.get(`/api/hr/payroll/periods/${per}/bank-file?bank=xyz`)).status, 400);
});

test('NS-20: phiếu lương: chỉ gửi khi đã chốt; dòng chi tiết khớp thực lĩnh; tệp mã hóa; khiếu nại có trạng thái', async () => {
  const acc = await t.login('accountant'), u = await t.login('doctor'), other = await t.login('nurse'), e = await mkEmp({ user_id: u.userId, national_id: '079123456789' }); await mkContract(e);
  await mkEmp({ user_id: other.userId }); await hrU.post('/api/hr/attendance', { employee_id: e, work_date: '2027-06-02', note: 'x' });
  const per = await mkPeriod(acc, '2027-06'); await acc.post(`/api/hr/payroll/periods/${per}/calculate`, {});
  assert.equal((await acc.post(`/api/hr/payroll/periods/${per}/send-slips`, {})).status, 409);
  await acc.post(`/api/hr/payroll/periods/${per}/lock`, {});
  const sent = await acc.post(`/api/hr/payroll/periods/${per}/send-slips`, {}); assert.equal(sent.status, 200); assert.ok(sent.data.sent >= 1);
  assert.ok((await u.get('/api/hr/notifications?unread=1')).data.some(n => /Phiếu lương tháng 2027-06/.test(n.title)));
  const sid = (await u.get('/api/hr/payslips/mine')).data[0].id, L1 = (await u.get(`/api/hr/payslips/${sid}/lines`)).data;
  assert.equal(L1.balanced, true); assert.equal(L1.income_total - L1.deduction_total, L1.net);
  assert.equal((await other.get(`/api/hr/payslips/${sid}/lines`)).status, 403);
  assert.equal((await u.get(`/api/hr/payslips/${sid}/protected`)).status, 400, 'B-8: GET không còn mật khẩu mặc định'); assert.equal((await u.get(`/api/hr/payslips/${sid}/protected?password=Mat-khau-9`)).status, 400, 'B-8: mật khẩu không trên URL'); assert.equal((await u.post(`/api/hr/payslips/${sid}/protected`, { password: '456789' })).status, 400, 'B-8: mật khẩu yếu');
  const f = (await u.post(`/api/hr/payslips/${sid}/protected`, { password: 'Mat-khau-9' })).data; assert.match(f, /AES-GCM/);
  const [salt, iv, enc] = [...f.matchAll(/u\('([A-Za-z0-9+/=]+)'\)/g)].map(x => Buffer.from(x[1], 'base64'));
  const dec = (pw) => { const d = createDecipheriv('aes-256-gcm', pbkdf2Sync(pw, salt, 200000, 32, 'sha256'), iv); d.setAuthTag(enc.subarray(enc.length - 16)); return Buffer.concat([d.update(enc.subarray(0, enc.length - 16)), d.final()]).toString('utf8'); };
  assert.match(dec('Mat-khau-9'), /THỰC LĨNH/); assert.throws(() => dec('456789'), /./, '6 số cuối CCCD không còn là mật khẩu');
  assert.throws(() => dec('sai-mat-khau'));
  assert.equal((await other.post(`/api/hr/payslips/${sid}/complaints`, { content: 'Phiếu không phải của tôi nhưng thử khiếu nại' })).status, 403);
  assert.equal((await u.post(`/api/hr/payslips/${sid}/complaints`, { content: 'ngắn' })).status, 400);
  const cp = await u.post(`/api/hr/payslips/${sid}/complaints`, { content: 'Thiếu phụ cấp trách nhiệm tháng này' }); assert.equal(cp.status, 200); assert.equal(cp.data.status, 'open');
  assert.equal((await u.post(`/api/hr/payslips/${sid}/complaints`, { content: 'Khiếu nại lần hai khi chưa xử lý xong' })).status, 409);
  assert.equal((await u.post(`/api/hr/payslip-complaints/${cp.data.id}/respond`, { status: 'resolved', response: 'ok ok ok' })).status, 403);
  assert.equal((await acc.post(`/api/hr/payslip-complaints/${cp.data.id}/respond`, { status: 'resolved' })).status, 400);
  assert.equal((await acc.post(`/api/hr/payslip-complaints/${cp.data.id}/respond`, { status: 'resolved', response: 'Đã bổ sung ở kỳ sau (truy lĩnh)' })).status, 200);
  assert.equal((await u.get('/api/hr/payslip-complaints')).data[0].status, 'resolved');
  assert.ok((await u.get('/api/hr/notifications')).data.some(n => /Khiếu nại phiếu lương/.test(n.title)));
});

test('NS-21: báo cáo lương khớp các kỳ đã chốt; CSV; ẩn báo cáo lương khi thiếu quyền; lọc khu vực', async () => {
  const acc = await t.login('accountant');
  const rep = (await acc.get('/api/hr/reports/payroll?from_month=2027-01&to_month=2027-07&group_by=department')).data;
  const locked = t.db.all(`SELECT id FROM hr_pay_periods WHERE status = 'locked' AND month >= '2027-01' AND month <= '2027-07'`);
  const expectNet = locked.reduce((s, p) => s + t.db.all('SELECT s.net FROM hr_payslips s JOIN hr_employees e ON e.id = s.employee_id WHERE s.period_id = ? AND COALESCE(e.branch_id,1) = 1', p.id).reduce((a, x) => a + x.net, 0), 0);
  assert.equal(rep.total.net, expectNet); assert.ok(rep.rows.length > 0 && rep.periods.every(p => p.status === 'locked'));
  assert.ok((await acc.get('/api/hr/reports/payroll?month=2027-05&group_by=employee')).data.rows.length > 0);
  assert.match((await acc.get('/api/hr/reports/payroll?from_month=2027-01&to_month=2027-07&format=csv')).data, /Thực lĩnh/);
  assert.equal((await acc.get('/api/hr/reports/cost_ratio?from_month=2027-01&to_month=2027-07')).status, 200);
  for (const k of ['commission', 'attendance', 'overtime', 'turnover', 'expiring', 'insurance_tax', 'advances', 'structure']) assert.equal((await acc.get(`/api/hr/reports/${k}?month=2027-05`)).status, 200, k);
  assert.equal((await acc.get('/api/hr/reports/khong-co')).status, 404);
  const noSal = await t.login('hr'); t.db.run(`INSERT INTO user_permissions(user_id, perm, effect) VALUES (?, 'hr.salary.view', 'deny')`, noSal.userId);
  assert.equal((await noSal.get('/api/hr/reports/payroll?month=2027-05')).status, 403);
  assert.equal((await noSal.get('/api/hr/reports/attendance?month=2027-05')).status, 200);
  assert.ok((await noSal.get('/api/hr/reports')).data.types.filter(x => x.salary).every(x => !x.allowed));
  assert.equal((await (await t.login('nurse')).get('/api/hr/reports/structure')).status, 403);
  assert.equal((await (await loginAt(1, 'hr')).get('/api/hr/reports/structure?region_id=2')).status, 403);
});

test('NS-22: tuyển dụng: chặn trùng SĐT/email, các bước có lịch sử, chứng chỉ ứng viên y tế, chuyển thành nhân viên, báo cáo nguồn', async () => {
  const rq = await hrU.post('/api/hr/requisitions', { title: 'Bác sĩ nhi', position: 'Bác sĩ', headcount: 1, license_required: true, salary_max: 50000000, salary_min: 30000000 }); assert.equal(rq.status, 200);
  assert.equal((await hrU.post('/api/hr/requisitions', { title: 'x', position: 'y', salary_min: 5, salary_max: 1 })).status, 400);
  const c = await hrU.post('/api/hr/candidates', { requisition_id: rq.data.id, full_name: 'Trần Ứng Viên', phone: '0988 111 222', email: 'uv@example.com', source: 'Facebook' }); assert.equal(c.status, 200, JSON.stringify(c.data));
  const dup = await hrU.post('/api/hr/candidates', { requisition_id: rq.data.id, full_name: 'Trùng SĐT', phone: '0988111222' }); assert.equal(dup.status, 409); assert.equal(dup.data.duplicate_of, c.data.id);
  assert.equal((await hrU.post('/api/hr/candidates', { full_name: 'Trùng mail', email: 'UV@example.com' })).status, 409);
  assert.equal((await hrU.post('/api/hr/candidates', { full_name: 'Cho phép', phone: '0988111222', allow_duplicate: true })).status, 200);
  assert.equal((await hrU.post('/api/hr/candidates', { full_name: 'Thiếu liên hệ' })).status, 400);
  const stage = (to, note) => hrU.post(`/api/hr/candidates/${c.data.id}/stage`, { stage: to, note });
  assert.equal((await stage('offer')).status, 409);
  assert.equal((await stage('screening')).status, 200); assert.equal((await stage('interview')).status, 200);
  const iv = await hrU.post(`/api/hr/candidates/${c.data.id}/interviews`, { at: '2027-09-01T09:00', interviewer_user_id: (await t.login('manager')).userId, location: 'Phòng họp' }); assert.equal(iv.status, 200);
  assert.equal((await hrU.post(`/api/hr/interviews/${iv.data.id}/result`, { score: 8.5, comment: 'Tốt' })).status, 200);
  assert.equal((await stage('offer')).status, 409);   // thiếu chứng chỉ
  await hrU.put(`/api/hr/candidates/${c.data.id}/license`, { license_no: 'CCHN-UV-1', license_expires: '2020-01-01' }); assert.equal((await stage('offer')).status, 409);
  await hrU.put(`/api/hr/candidates/${c.data.id}/license`, { license_no: 'CCHN-UV-1', license_expires: '2032-01-01' }); assert.equal((await stage('offer')).status, 200);
  const det = (await hrU.get(`/api/hr/candidates/${c.data.id}`)).data; assert.deepEqual(det.events.map(x => x.to_stage), ['new', 'screening', 'interview', 'offer']);
  assert.equal((await hrU.post(`/api/hr/candidates/${c.data.id}/convert`, { dob: '1992-02-02', join_date: '2027-09-15' })).status, 400);
  const conv = await hrU.post(`/api/hr/candidates/${c.data.id}/convert`, { dob: '1992-02-02', national_id: '079777000111', join_date: '2027-09-15', base_salary: 30000000 }); assert.equal(conv.status, 200, JSON.stringify(conv.data));
  const emp = (await hrU.get('/api/hr/employees/' + conv.data.employee_id)).data; assert.equal(emp.full_name, 'Trần Ứng Viên'); assert.equal(emp.position, 'Bác sĩ'); assert.equal(emp.email, 'uv@example.com');
  assert.equal(t.db.get('SELECT type FROM hr_contracts WHERE id = ?', conv.data.contract_id).type, 'probation');
  assert.equal((await hrU.post(`/api/hr/candidates/${c.data.id}/convert`, { dob: '1992-02-02', national_id: '079777000112', join_date: '2027-09-15' })).status, 409);
  const rp = (await hrU.get('/api/hr/recruit/report')).data; assert.equal(rp.by_source.find(x => x.key === 'Facebook').hired, 1); assert.ok(rp.by_position.some(x => x.key === 'Bác sĩ'));
  assert.equal((await (await t.login('nurse')).get('/api/hr/candidates')).status, 403);
});

test('NS-23: đào tạo: điểm danh cộng tiết CME, khóa bắt buộc chưa hoàn thành, chứng nhận đính kèm', async () => {
  const u = await t.login('nurse'), e = await mkEmp({ user_id: u.userId, position: 'Điều dưỡng ĐT' }), e2 = await mkEmp({ position: 'Điều dưỡng ĐT' });
  const cme = (await hrU.post('/api/hr/courses', { title: 'CME Nhi khoa', kind: 'cme', hours: 8, cme_hours: 8, cost: 2000000, bond_months: 12 })).data.id;
  const must = (await hrU.post('/api/hr/courses', { title: 'Kiểm soát nhiễm khuẩn', kind: 'infection_control', hours: 4, mandatory: true, mandatory_positions: ['Điều dưỡng ĐT'] })).data.id;
  assert.equal((await hrU.post('/api/hr/courses', { title: 'x', kind: 'sai' })).status, 400);
  assert.equal((await hrU.post(`/api/hr/courses/${cme}/enroll`, { employee_ids: [e, e2] })).data.enrolled, 2);
  assert.equal((await u.post(`/api/hr/courses/${must}/enroll`, {})).data.enrolled, 1);
  let od = (await hrU.get('/api/hr/training/overdue')).data.filter(x => x.course_id === must); assert.ok(od.some(x => x.employee_id === e) && od.some(x => x.employee_id === e2));
  assert.equal((await hrU.post(`/api/hr/courses/${cme}/attendance`, { results: [{ employee_id: e, status: 'completed', score: 90 }, { employee_id: e2, status: 'absent' }] })).data.updated, 2);
  assert.equal((await hrU.post(`/api/hr/courses/${must}/attendance`, { results: [{ employee_id: e, status: 'completed', score: 80 }] })).status, 200);
  assert.equal((await hrU.get(`/api/hr/employees/${e}/training`)).data.cme_total, 8);
  assert.equal((await hrU.get(`/api/hr/employees/${e2}/training`)).data.cme_total, 0);
  od = (await hrU.get('/api/hr/training/overdue')).data.filter(x => x.course_id === must); assert.ok(!od.some(x => x.employee_id === e) && od.some(x => x.employee_id === e2));
  assert.equal((await hrU.post(`/api/hr/courses/${cme}/attendance`, { results: [{ employee_id: e, status: 'completed', score: 120 }] })).status, 400);
  assert.equal((await hrU.post(`/api/hr/courses/${cme}/certificate`, { employee_id: e, name: 'cme.pdf', data: Buffer.from('CERT').toString('base64') })).status, 200);
  const enId = t.db.get('SELECT id FROM hr_course_enrollments WHERE course_id = ? AND employee_id = ?', cme, e).id;
  assert.equal(Buffer.from((await u.get(`/api/hr/enrollments/${enId}/certificate`)).data.data, 'base64').toString(), 'CERT');
  assert.equal((await (await t.login('nurse')).get(`/api/hr/enrollments/${enId}/certificate`)).status, 403);
  await mkEmp({ user_id: (await t.login('nurse')).userId, position: 'Điều dưỡng ĐT' });
  assert.ok((await hrU.post('/api/hr/training/remind', {})).data.reminded >= 1);
});

test('NS-24: cổng nhân viên: chỉ dữ liệu của mình, đổi thông tin (nhạy cảm cần duyệt), thông báo khi đơn được duyệt, tải hợp đồng của mình', async () => {
  const u = await t.login('doctor'), v = await t.login('nurse'), hr = await t.login('hr'), e = await mkEmp({ user_id: u.userId }); const ev = await mkEmp({ user_id: v.userId }); const c = await mkContract(e); await mkContract(ev);
  const p = (await u.get('/api/hr/portal')).data; assert.equal(p.employee.id, e); assert.ok(p.leave.quota >= 12); assert.equal(p.contract.id, c.data.id);
  assert.equal((await v.get('/api/hr/portal')).data.employee.id, ev);
  const pf = await u.post('/api/hr/portal/profile', { phone: '0911222333', address: 'Hà Nội', bank_account: '000111222' }); assert.deepEqual(pf.data.applied.sort(), ['address', 'phone']); assert.deepEqual(pf.data.pending, ['bank_account']);
  assert.equal(t.db.get('SELECT phone FROM hr_employees WHERE id = ?', e).phone, '0911222333');
  assert.notEqual(t.db.get('SELECT bank_account FROM hr_employees WHERE id = ?', e).bank_account, '000111222');
  assert.equal((await u.post('/api/hr/portal/profile', { code: 'NV99999' })).status, 400);
  const ch = (await hr.get('/api/hr/profile-changes?status=pending')).data.find(x => x.employee_id === e);
  assert.equal((await u.post(`/api/hr/profile-changes/${ch.id}/decide`, {})).status, 403);
  assert.equal((await hr.post(`/api/hr/profile-changes/${ch.id}/decide`, {})).status, 200);
  assert.equal(t.db.get('SELECT bank_account FROM hr_employees WHERE id = ?', e).bank_account, '000111222');
  assert.ok((await u.get('/api/hr/notifications?unread=1')).data.some(n => /đổi bank_account/.test(n.title)));
  const lv = await u.post('/api/hr/leaves', { type: 'annual', from_date: '2027-10-04', to_date: '2027-10-04' }); assert.equal(lv.status, 200);
  assert.equal((await hr.post(`/api/hr/leaves/${lv.data.id}/decide`, {})).status, 200);
  const n = (await u.get('/api/hr/notifications?unread=1')).data.find(x => /nghỉ phép/.test(x.title)); assert.ok(n);
  assert.equal((await v.get('/api/hr/notifications?unread=1')).data.some(x => /nghỉ phép/.test(x.title)), false);
  assert.equal((await u.post('/api/hr/notifications/read', { ids: [n.id] })).data.read, 1);
  assert.equal((await u.get(`/api/hr/contracts/${c.data.id}/print`)).status, 200);
  assert.equal((await v.get(`/api/hr/contracts/${c.data.id}/print`)).status, 403);
});

test('NS-25: nghỉ việc: bàn giao đủ mới chuyển Đã nghỉ việc; khóa tài khoản đúng ngày, liệt kê lịch hẹn, lương cuối', async () => {
  const doc = await t.login('doctor'), e = await mkEmp({ user_id: doc.userId, position: 'Bác sĩ' }); await mkContract(e, { type: 'fixed', end_date: '2030-12-31' });
  await hrU.post(`/api/hr/employees/${e}/licenses`, { type: 'CCHN', number: 'CC-NV-1', expires_at: '2032-01-01' });
  t.db.run(`INSERT INTO patients(full_name) VALUES ('BN nghỉ việc')`); const pid = t.db.get('SELECT MAX(id) id FROM patients').id;
  t.db.run(`INSERT INTO appointments(code, patient_id, doctor_id, start_at, end_at, duration_min, status) VALUES ('APT-HR-1',?,?,?,?, 30, 'confirmed')`, pid, doc.userId, '2099-01-05T09:00', '2099-01-05T09:30');
  assert.equal((await hrU.put('/api/hr/employees/' + e, { status: 'resigned' })).status, 409);
  const ob = await hrU.post('/api/hr/offboardings', { employee_id: e, notice_date: '2026-09-01', last_day: '2026-09-10', reason: 'Chuyển nơi ở' }); assert.equal(ob.status, 200);
  assert.equal(ob.data.short_notice, true); assert.match(ob.data.warning, /ít hơn quy định/);
  assert.equal((await hrU.post('/api/hr/offboardings', { employee_id: e, notice_date: '2026-09-01', last_day: '2026-09-10' })).status, 409);
  assert.equal((await hrU.post(`/api/hr/offboardings/${ob.data.id}/complete`, {})).status, 409);
  const det = (await hrU.get(`/api/hr/offboardings/${ob.data.id}`)).data; assert.ok(det.items.length >= 6); assert.ok(det.affected_appointments.length >= 1);
  for (const i of det.items.slice(0, -1)) await hrU.post(`/api/hr/offboard-items/${i.id}`, { done: true });
  const miss = await hrU.post(`/api/hr/offboardings/${ob.data.id}/complete`, {}); assert.equal(miss.status, 409); assert.equal(miss.data.missing.length, 1);
  await hrU.post(`/api/hr/offboard-items/${det.items.at(-1).id}`, { done: true });
  const acc = await t.login('accountant');
  const st = (await acc.get(`/api/hr/offboardings/${ob.data.id}/settlement`)).data; assert.ok(st.leave_unused_days >= 0); assert.equal(typeof st.leave_payout, 'number');
  const done = await hrU.post(`/api/hr/offboardings/${ob.data.id}/complete`, {}); assert.equal(done.status, 200); assert.equal(done.data.effective_now, true);
  assert.ok(done.data.affected_appointments.some(a => a.start_at.startsWith('2099-01-05')));
  assert.equal(t.db.get('SELECT status FROM hr_employees WHERE id = ?', e).status, 'resigned');
  assert.equal(t.db.get('SELECT active FROM users WHERE id = ?', doc.userId).active, 0);
  assert.equal((await doc.get('/api/me')).status, 401);
  assert.equal(t.app.ctx.services.hrSchedule.canBook(doc.userId, '2099-01-05T09:00').ok, false);
  assert.equal(t.app.ctx.services.hrStaff.statusOf(doc.userId).resigned, true);
  assert.match((await hrU.get(`/api/hr/offboardings/${ob.data.id}/certificate`)).data, /GIẤY XÁC NHẬN LÀM VIỆC/);
  assert.equal((await acc.post(`/api/hr/offboardings/${ob.data.id}/apply-settlement`, {})).status, 200);
  assert.ok(t.db.get('SELECT COUNT(*) n FROM hr_outbox WHERE kind = ?', 'employee_status').n >= 1);
  const u2 = await t.login('nurse'), e2 = await mkEmp({ user_id: u2.userId, position: 'Điều dưỡng' }); await mkContract(e2);
  const ob2 = await hrU.post('/api/hr/offboardings', { employee_id: e2, notice_date: '2027-01-01', last_day: '2099-12-31' });
  for (const i of (await hrU.get(`/api/hr/offboardings/${ob2.data.id}`)).data.items) await hrU.post(`/api/hr/offboard-items/${i.id}`, { done: true });
  assert.equal((await hrU.post(`/api/hr/offboardings/${ob2.data.id}/complete`, {})).data.effective_now, false);   // ngày nghỉ ở tương lai: chưa khóa
  assert.equal(t.db.get('SELECT active FROM users WHERE id = ?', u2.userId).active, 1);
  assert.equal(t.db.get('SELECT status FROM hr_employees WHERE id = ?', e2).status, 'working');
});

test('NS-27: bút toán lương cân Nợ/Có, hàng đợi tích hợp ghi log lỗi và gửi lại, trạng thái nhân viên cho module khác', async () => {
  const acc = await t.login('accountant'), per = t.db.get(`SELECT id FROM hr_pay_periods WHERE month = '2027-06'`).id;
  const j = (await acc.get(`/api/hr/payroll/periods/${per}/journal`)).data; assert.equal(j.balanced, true); assert.equal(j.total_debit, j.total_credit); assert.ok(j.lines.some(l => l.account === '334') && j.lines.some(l => l.account === '6421'));
  assert.equal(j.lines.filter(l => l.account === '112').reduce((s, l) => s + l.credit, 0), (await acc.get(`/api/hr/payroll/periods/${per}/slips`)).data.slips.reduce((s, x) => s + x.net, 0));
  delete t.app.ctx.services.accounting;
  const p1 = await acc.post(`/api/hr/payroll/periods/${per}/journal/post`, {}); assert.equal(p1.status, 200); assert.equal(p1.data.status.status, 'failed'); assert.match(p1.data.status.last_error, /dịch vụ kế toán/);
  const box = (await acc.get('/api/hr/outbox?status=failed')).data; assert.ok(box.length >= 1 && box[0].attempts >= 1);
  assert.equal((await acc.post(`/api/hr/payroll/periods/${per}/journal/post`, {})).status, 409);
  const got = []; t.app.ctx.services.accounting = { postJournal: (x) => got.push(x) };
  t.db.run(`UPDATE hr_outbox SET next_at = '2000-01-01T00:00:00.000Z' WHERE status = 'failed'`);
  const run = await acc.post('/api/hr/outbox/run', {}); assert.ok(run.data.sent >= 1); assert.equal(got[0].balanced, true);
  assert.equal((await acc.get('/api/hr/outbox?status=failed')).data.length, 0);
  assert.equal((await (await t.login('nurse')).get(`/api/hr/payroll/periods/${per}/journal`)).status, 403);
  const seen = []; t.app.ctx.services.hrEvents.subscribe((k, p) => seen.push([k, p.status]));
  t.db.run(`INSERT INTO hr_outbox(kind, ref, payload_json, next_at) VALUES ('employee_status', 'x', '{"status":"resigned"}', '2000-01-01T00:00:00.000Z')`);
  await acc.post('/api/hr/outbox/run', {}); assert.deepEqual(seen.at(-1), ['employee_status', 'resigned']);
});

test('NS-28: KPI: mẫu theo chức danh (trọng số = 100), tự đánh giá + quản lý chấm, xếp loại thành thưởng chờ duyệt', async () => {
  const u = await t.login('doctor'), hr = await t.login('hr'), acc = await t.login('accountant'), e = await mkEmp({ user_id: u.userId, position: 'Bác sĩ KPI' }); await mkContract(e);
  assert.equal((await hr.post('/api/hr/kpi/templates', { position: 'Bác sĩ KPI', name: 'Sai', items: [{ name: 'A', weight: 50 }] })).status, 400);
  const tpl = await hr.post('/api/hr/kpi/templates', { position: 'Bác sĩ KPI', name: 'KPI bác sĩ', items: [{ name: 'Số ca khám', weight: 40, target: 10, source: 'visits' }, { name: 'Đúng giờ', weight: 30, source: 'attendance' }, { name: 'Tuân thủ quy trình', weight: 30 }] });
  assert.equal(tpl.status, 200); const items = t.db.all('SELECT id, name FROM hr_kpi_items WHERE template_id = ? ORDER BY id', tpl.data.id);
  const cy = await hr.post('/api/hr/kpi/cycles', { name: 'Tháng 08/2027', kind: 'month', from_date: '2027-08-01', to_date: '2027-08-31' }); assert.equal(cy.status, 200);
  assert.equal((await hr.post(`/api/hr/kpi/cycles/${cy.data.id}/open-reviews`, { employee_ids: [e] })).data.created, 1);
  const rv = (await u.get('/api/hr/kpi/reviews')).data[0]; assert.equal(rv.employee.id, e); assert.equal(rv.template.items.length, 3);
  t.db.run(`INSERT INTO patients(full_name) VALUES ('BN KPI')`); const pid = t.db.get('SELECT MAX(id) id FROM patients').id;
  for (let i = 0; i < 5; i++) t.db.run(`INSERT INTO visits(patient_id, doctor_id, registered_at) VALUES (?,?,?)`, pid, u.userId, `2027-08-1${i}T08:00`);
  const auto = (await u.get(`/api/hr/kpi/reviews/${rv.id}/auto`)).data; assert.equal(auto[items[0].id].value, 5); assert.equal(auto[items[0].id].score, 50);
  const sc = (a, b, c) => ({ [items[0].id]: a, [items[1].id]: b, [items[2].id]: c });
  assert.equal((await u.post(`/api/hr/kpi/reviews/${rv.id}/self`, { scores: sc(100, 100) })).status, 400);
  assert.equal((await u.post(`/api/hr/kpi/reviews/${rv.id}/self`, { scores: sc(100, 100, 100) })).data.self_total, 100);
  assert.equal((await u.post(`/api/hr/kpi/reviews/${rv.id}/review`, { scores: sc(100, 100, 100) })).status, 403);
  const m = await hr.post(`/api/hr/kpi/reviews/${rv.id}/review`, { scores: sc(80, 90, 100), comment: 'Ổn' }); assert.equal(m.data.mgr_total, 89); assert.equal(m.data.grade, 'B');   // 32 + 27 + 30
  assert.equal((await u.post(`/api/hr/kpi/reviews/${rv.id}/finalize`, {})).status, 403);
  assert.equal((await acc.put('/api/hr/kpi/bonus-config', { A: 2000000, B: 1000000, C: 0 })).status, 200);
  const fin = await acc.post(`/api/hr/kpi/reviews/${rv.id}/finalize`, {}); assert.equal(fin.status, 200, JSON.stringify(fin.data)); assert.equal(fin.data.bonus, 1000000);
  const adj = t.db.get('SELECT * FROM hr_adjustments WHERE id = ?', fin.data.adjustment_id); assert.equal(adj.status, 'pending'); assert.equal(adj.kind, 'bonus'); assert.equal(adj.amount, 1000000); assert.match(adj.reason, /KPI hạng B/);
  assert.equal((await acc.post(`/api/hr/kpi/reviews/${rv.id}/finalize`, {})).status, 409);
});
