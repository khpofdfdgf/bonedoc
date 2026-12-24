// Hàm tính lương THUẦN: không đọc CSDL, không đọc config. Mọi tham số pháp lý truyền qua `legal`.
// Tiền: số nguyên VND (làm tròn từng khoản bằng Math.round).
const R = Math.round;
const num = (v) => Number(v) || 0;
const hasNum = (v) => v != null && v !== '' && Number.isFinite(Number(v));

// Chọn bản ghi lịch sử theo ngày: bản có effective_from (hoặc from/valid_from) lớn nhất <= ngày.
// Dùng chung cho mọi tham số theo kỳ lương. Không có lịch sử/ngày/bản ghi nào hiệu lực: trả null
// (nơi gọi dùng giá trị hiện hành).
const effOf = (e) => String((e && !Array.isArray(e) && (e.effective_from || e.from || e.valid_from)) || '0000-00-00').slice(0, 10);
function pickAt(history, date) {
  if (!Array.isArray(history) || !history.length || !date) return null;
  const d = String(date).slice(0, 10);
  let best = null;
  for (const x of history) if (effOf(x) <= d && (!best || effOf(x) >= effOf(best))) best = x;
  return best;
}

// Chọn biểu thuế, giảm trừ, ngưỡng khấu trừ 10% theo ngày kỳ lương.
// brackets_history: [{ effective_from, brackets, self_deduction?, dependant_deduction? }] (hoặc mục là mảng bậc thuế).
// Giảm trừ: deduction_history > brackets_history[].self_deduction > giá trị hiện hành.
// Ngưỡng: short_contract_threshold_history > short_contract_threshold hiện hành.
function pickPit(legal, date) {
  const pit = legal.personal_income_tax || {};
  const out = { brackets: pit.brackets || [], self: num(pit.self_deduction), dep: num(pit.dependant_deduction),
    threshold: num(pit.short_contract_threshold), nonResidentRate: hasNum(pit.non_resident_rate) ? num(pit.non_resident_rate) : 0.2 };
  const e = pickAt(pit.brackets_history, date);
  if (e) {
    out.brackets = Array.isArray(e) ? e : (e.brackets || out.brackets);
    if (!Array.isArray(e)) {
      if (hasNum(e.self_deduction)) out.self = num(e.self_deduction);
      if (hasNum(e.dependant_deduction)) out.dep = num(e.dependant_deduction);
    }
  }
  const d = pickAt(pit.deduction_history, date);
  if (d) {
    if (hasNum(d.self_deduction)) out.self = num(d.self_deduction);
    if (hasNum(d.dependant_deduction)) out.dep = num(d.dependant_deduction);
  }
  const t = pickAt(pit.short_contract_threshold_history, date);
  if (t && hasNum(t.value)) out.threshold = num(t.value);
  return out;
}

// Tham số bảo hiểm theo ngày kỳ lương: sàn (lương tối thiểu vùng), trần BHXH/BHYT, trần BHTN.
//  - lương tối thiểu vùng: minimum_wage_history[{effective_from, value:{I,II,III,IV}}], thiếu thì minimum_wage_monthly
//  - trần BHXH/BHYT: cap_bhxh_bhyt_amount_history, hoặc N × base_salary_history, hoặc N × base_salary
//  - trần BHTN: N × lương tối thiểu vùng tại ngày đó
function pickInsParams(legal, region, date) {
  const si = legal.social_insurance || {};
  const cur = legal.minimum_wage_monthly || {};
  const mw = pickAt(legal.minimum_wage_history, date);
  const table = (mw && (mw.value || mw.values)) || cur;
  const minWage = num(table[region] ?? cur[region]);
  let capSi = Infinity;
  const capH = pickAt(si.cap_bhxh_bhyt_amount_history, date);
  if (capH && hasNum(capH.value)) capSi = num(capH.value);
  else if (si.cap_bhxh_bhyt_times_base_salary) {
    const bh = pickAt(legal.base_salary_history, date);
    const base = bh && hasNum(bh.value) ? num(bh.value) : num(legal.base_salary);
    if (base) capSi = si.cap_bhxh_bhyt_times_base_salary * base;
  } else if (hasNum(si.cap_bhxh_bhyt_amount)) capSi = num(si.cap_bhxh_bhyt_amount);
  const capUi = si.cap_bhtn_times_regional_min_wage && minWage ? si.cap_bhtn_times_regional_min_wage * minWage : Infinity;
  return { minWage, capSi, capUi };
}

// Biểu lũy tiến từng phần. brackets: [{up_to: số|null, rate}], up_to là cận trên của bậc (null = vô hạn).
function progressiveTax(taxable, brackets) {
  let prev = 0, tax = 0;
  for (const b of brackets) {
    const top = b.up_to == null ? Infinity : b.up_to;
    if (taxable > prev) tax += (Math.min(taxable, top) - prev) * b.rate;
    prev = top;
    if (taxable <= top) break;
  }
  return R(tax);
}

// Bảo hiểm bắt buộc theo NGÀY KỲ LƯƠNG (date). Lương đóng bị kẹp giữa sàn và trần tại ngày đó (xem pickInsParams).
// Mỗi loại trong legal.social_insurance.employee/employer đều được tính (loại tên bhtn dùng trần BHTN, loại còn lại dùng trần BHXH/BHYT).
function insurance(insSalary, legal, region = 'I', date = null) {
  const si = legal.social_insurance || {};
  const { minWage, capSi, capUi } = pickInsParams(legal, region, date);
  const side = (rates = {}) => {
    const o = {}; let total = 0;
    for (const [k, rate] of Object.entries(rates)) {
      const base = Math.min(Math.max(insSalary, minWage), k === 'bhtn' ? capUi : capSi);
      o[k] = R(base * rate); total += o[k];
    }
    o.total = total; return o;
  };
  return { employee: side(si.employee), employer: side(si.employer) };
}

// Tiền tăng ca, kèm phần được miễn thuế TNCN. entries: [{hours, day_type: weekday|weekly_off|holiday, night: bool}]
// Đơn giá giờ = lương cơ bản / ngày công chuẩn / 8; hệ số = hệ số loại ngày (ngày thường/nghỉ tuần/lễ).
// Làm thêm BAN ĐÊM: trả thêm night_extra_ot_pct (mặc định 20%, BLLĐ 2019 Đ98.3, NĐ 145/2020 Đ55) trên đơn giá giờ ban ngày;
// nếu night_extra_ot_multiplies_coef (mặc định true) thì nhân thêm hệ số loại ngày (150%/200%/300%) [C: kế toán cần xác nhận cách nhân].
// Phần miễn thuế = phần chênh lệch so với tiền lương giờ làm việc bình thường (hệ số 1), gồm cả phụ cấp đêm
// [C: kế toán cần xác nhận, TT 111/2013/TT-BTC điểm i khoản 1 điều 3].
function overtimeBreakdown(baseSalary, standardDays, entries, legal) {
  const ot = legal.overtime || {};
  const hourly = num(baseSalary) / (num(standardDays) || 1) / 8;
  const nightPct = hasNum(ot.night_extra_ot_pct) ? num(ot.night_extra_ot_pct) : 0.2;
  const mult = ot.night_extra_ot_multiplies_coef !== false;
  let sum = 0, exempt = 0, nightExtra = 0;
  for (const e of entries || []) {
    const coef = num(ot[e.day_type] ?? ot.weekday);
    const extra = e.night ? nightPct * (mult ? coef : 1) : 0;
    sum += num(e.hours) * hourly * (coef + extra);
    exempt += num(e.hours) * hourly * Math.max(0, coef + extra - 1);
    nightExtra += num(e.hours) * hourly * extra;
  }
  return { total: R(sum), exempt: Math.min(R(exempt), R(sum)), nightExtra: R(nightExtra) };
}const overtimePay = (baseSalary, standardDays, entries, legal) => overtimeBreakdown(baseSalary, standardDays, entries, legal).total;

// Hoa hồng. rows: [{category, amount}]; rules: [{category|null, rate}] (quy tắc theo nhóm ưu tiên hơn quy tắc chung category=null).
function commission(rows, rules) {
  let sum = 0;
  for (const r of rows || []) {
    const rule = (rules || []).find(x => x.category && x.category === r.category) || (rules || []).find(x => !x.category);
    if (rule) sum += num(r.amount) * num(rule.rate);
  }
  return R(sum);
}

// Hoa hồng nhiều loại quy tắc, có chi tiết từng dòng.
// lines: [{id, category, base}] (base = phần doanh thu của người nhận, đã chia theo tỷ lệ khi chia nhiều người).
// rules: [{id, category|null, type: percent|fixed|tiered, rate, fixed_amount, tiers: [{from, rate}]}]
//  - percent: base × rate; fixed: fixed_amount mỗi dòng (× share = base/amount gốc nếu có `share`); tiered: lũy tiến từng phần theo tổng base của quy tắc trong kỳ.
// lines có `negative: true` (hoàn tiền) trừ ngược (base âm). Trả { total, lines: [{...line, rule_id, commission}] }.
//  - role: dòng và quy tắc có vai trò người nhận: 'orderer' (người chỉ định, mặc định) | 'performer' (người thực hiện, vd. KTV). Chỉ khớp cùng vai trò.
//  - Áp dụng cho: quy tắc riêng một dịch vụ / gói (service_id) > quy tắc nhóm (category) > quy tắc chung. Quy tắc riêng THAY quy tắc chung, không cộng dồn.
//  - min_total: tổng base của các dòng dùng quy tắc trong kỳ chưa đạt ngưỡng thì không có hoa hồng (below_min = true).
// Trả thêm thresholds: [{ rule_id, name, min_total, total, reached }] để hiện tiến độ ngưỡng.
function commissionDetail(lines, rules) {
  const roleOf = (x) => x.role || 'orderer';
  const pick = (l) => {
    const rs = (rules || []).filter(x => roleOf(x) === roleOf(l));
    return (l.service_id != null && rs.find(x => x.service_id != null && Number(x.service_id) === Number(l.service_id)))
      || rs.find(x => x.service_id == null && x.category && x.category === l.category)
      || rs.find(x => x.service_id == null && !x.category) || null;
  };
  const out = (lines || []).map(l => ({ ...l, rule_id: null, commission: 0 }));
  const groups = new Map(), used = new Map();   // used: quy tắc -> các dòng (để xét ngưỡng)
  for (const l of out) {
    const rule = pick(l); if (!rule) continue;
    l.rule_id = rule.id ?? null;
    if (!used.has(rule)) used.set(rule, []); used.get(rule).push(l);
    const t = rule.type || 'percent';
    if (t === 'fixed') l.commission = R(num(rule.fixed_amount) * (l.share == null ? 1 : num(l.share)) * (l.negative ? -1 : 1));
    else if (t === 'tiered') { if (!groups.has(rule)) groups.set(rule, []); groups.get(rule).push(l); }
    else l.commission = R(num(l.base) * num(rule.rate));
  }
  for (const [rule, ls] of groups) {
    const total = ls.reduce((s, l) => s + num(l.base), 0);
    const tiers = [...(rule.tiers || [])].sort((a, b) => num(a.from) - num(b.from));
    let comm = 0;
    for (let i = 0; i < tiers.length; i++) {
      const lo = num(tiers[i].from), hi = i + 1 < tiers.length ? num(tiers[i + 1].from) : Infinity;
      if (total > lo) comm += (Math.min(total, hi) - lo) * num(tiers[i].rate);
    }
    comm = R(comm);
    let rest = comm;   // chia theo tỷ lệ base, dòng cuối nhận phần dư để tổng khớp từng đồng
    ls.forEach((l, i) => { l.commission = i === ls.length - 1 ? rest : R(comm * (total ? num(l.base) / total : 0)); rest -= l.commission; });
  }
  const thresholds = [];
  for (const [rule, ls] of used) {
    const min = num(rule.min_total);
    if (!(min > 0)) continue;
    const total = ls.reduce((s, l) => s + num(l.base), 0), reached = total >= min;
    thresholds.push({ rule_id: rule.id ?? null, name: rule.name ?? null, min_total: min, total, reached });
    if (!reached) for (const l of ls) { l.commission = 0; l.below_min = true; }
  }
  return { total: out.reduce((s, l) => s + l.commission, 0), lines: out, thresholds };
}

// Quyết toán thuế TNCN năm cho một nhân viên cư trú ký HĐ từ 3 tháng (ủy quyền quyết toán).
// months: [{month, taxableBeforeDeduction (thu nhập chịu thuế sau miễn trừ, trước giảm trừ), insurance, familyDeduction, tax (đã khấu trừ)}]
// Biểu năm = biểu tháng × 12 (cận trên ×12) tại ngày cuối năm (pickPit). Giảm trừ lấy tổng các tháng đã tính trong phiếu lương.
function annualSettlement(months, year, legal) {
  const pit = pickPit(legal, `${year}-12-31`);
  const annualBrackets = pit.brackets.map(b => ({ up_to: b.up_to == null ? null : b.up_to * 12, rate: b.rate }));
  const income = months.reduce((s, m) => s + num(m.taxableBeforeDeduction), 0);
  const insurance = months.reduce((s, m) => s + num(m.insurance), 0);
  const deductions = months.reduce((s, m) => s + num(m.familyDeduction), 0);
  const taxable = Math.max(0, income - insurance - deductions);
  const taxDue = progressiveTax(taxable, annualBrackets);
  const withheld = months.reduce((s, m) => s + num(m.tax), 0);
  return { months: months.length, income, insurance, deductions, taxable, taxDue, withheld, diff: taxDue - withheld };   // diff > 0: nộp thêm; < 0: được hoàn
}

// Tính một phiếu lương.
// inp: { baseSalary, insuranceSalary?, workDays, standardDays, allowances: [{name, amount, taxable?=true, taxExemptMax?}],
//        overtimePay?, overtimeExempt?, otherDeductions? (khấu trừ khác sau thuế) (phần tiền làm thêm được miễn thuế), commission?, bonus?,
//        attendanceBonus? (thưởng chuyên cần đầy đủ của kỳ), attendanceCut? (tổng mức trừ chuyên cần do vi phạm), advance?, dependants?,
//        region?='I', insured?=true, resident?=true (false: không cư trú, thuế non_resident_rate trên toàn bộ thu nhập chịu thuế),
//        flatTax?=false (HĐ dưới 3 tháng/cộng tác viên: khấu trừ cố định), periodDate }
// Mọi tham số BH/thuế được chọn theo inp.periodDate.
// KHÔNG PHẠT TIỀN, CẮT LƯƠNG (BLLĐ 2019 Điều 127): vi phạm (đi trễ...) chỉ làm giảm thưởng chuyên cần, tối đa bằng mức thưởng chuyên cần;
// không bao giờ trừ vào lương theo ngày công, phụ cấp, tiền lương đóng BHXH. inp.penalty (tên cũ) được coi là mức trừ chuyên cần.
function calcPayslip(inp, legal) {
  const std = num(inp.standardDays) || 1;
  const workDays = Math.min(num(inp.workDays), std);
  const salaryByDays = R(num(inp.baseSalary) * workDays / std);
  const allowances = (inp.allowances || []).map(a => {
    const amount = num(a.amount);
    const exempt = a.taxable === false ? amount : (a.taxExemptMax != null ? Math.min(amount, num(a.taxExemptMax)) : 0);
    return { name: a.name, amount, exempt };
  });
  const allowanceTotal = allowances.reduce((s, a) => s + a.amount, 0);
  const ot = num(inp.overtimePay), comm = num(inp.commission), bonus = num(inp.bonus);
  const otExempt = Math.min(Math.max(0, num(inp.overtimeExempt)), ot);
  const exemptTotal = allowances.reduce((s, a) => s + a.exempt, 0) + otExempt;
  // Thưởng chuyên cần: trừ do vi phạm chỉ đến hết mức thưởng, phần vượt bỏ qua (không trừ vào lương).
  const attendanceBonus = Math.max(0, num(inp.attendanceBonus));
  const attendanceCutRequested = Math.max(0, num(inp.attendanceCut)) + Math.max(0, num(inp.penalty));
  const attendanceCut = Math.min(attendanceCutRequested, attendanceBonus);
  const attendancePaid = attendanceBonus - attendanceCut;
  const gross = salaryByDays + allowanceTotal + ot + comm + bonus + attendancePaid;

  const insured = inp.insured !== false;
  const ins = insured ? insurance(num(inp.insuranceSalary ?? inp.baseSalary), legal, inp.region || 'I', inp.periodDate)
    : { employee: { total: 0 }, employer: { total: 0 } };

  const pit = pickPit(legal, inp.periodDate);
  let tax = 0, taxableIncome = 0, deductions = 0, method = 'progressive';
  const incomeBeforeDeduction = gross - exemptTotal;   // thu nhập chịu thuế
  if (inp.resident === false) {
    method = 'non_resident';
    taxableIncome = Math.max(0, incomeBeforeDeduction);
    tax = R(taxableIncome * pit.nonResidentRate);
  } else if (inp.flatTax) {
    method = 'flat';
    const rule = legal.personal_income_tax || {};
    tax = incomeBeforeDeduction >= pit.threshold ? R(incomeBeforeDeduction * num(rule.non_resident_or_short_contract_rate ?? 0.1)) : 0;
    taxableIncome = incomeBeforeDeduction;
  } else {
    deductions = pit.self + num(inp.dependants) * pit.dep;
    taxableIncome = Math.max(0, incomeBeforeDeduction - ins.employee.total - deductions);
    tax = progressiveTax(taxableIncome, pit.brackets);
  }
  const advance = num(inp.advance), otherDeductions = num(inp.otherDeductions);
  const net = gross - ins.employee.total - tax - advance - otherDeductions;
  return { salaryByDays, allowances, gross, overtimePay: ot, overtimeExempt: otExempt, commission: comm, bonus,
    attendanceBonus, attendanceCut, attendanceCutRequested, attendanceCutUnapplied: attendanceCutRequested - attendanceCut, attendancePaid,
    penalty: 0,   // không còn khoản phạt trừ vào lương; giữ trường cho phiếu cũ và báo cáo
    advance, otherDeductions,
    insurance: ins, taxExempt: exemptTotal, familyDeduction: deductions, taxableIncome, tax, taxMethod: method,
    net, negative: net < 0 };
}

module.exports = { calcPayslip, progressiveTax, pickPit, pickAt, pickInsParams, insurance, overtimePay, overtimeBreakdown, commission, commissionDetail, annualSettlement };
