// Dữ liệu cho kịch bản mhr.js (app /m, nhân viên: chấm công QR, phiếu lương, hợp đồng). Dựa trên hồ sơ liên kết có sẵn (scripts/ui-seed/hr-links.js):
// điều dưỡng (dieuduong_kv1) có hợp đồng, một kỳ lương tháng trước ĐÃ CHỐT (có phiếu), và một kỳ tháng này CHƯA chốt.
module.exports = async ({ login }) => {
  const hr = await login('nhansu_kv1'), acc = await login('ketoan_kv1');
  const must = (r, what) => { if (r.status !== 200) throw new Error(`${what}: ${r.status} ${JSON.stringify(r.data)}`); return r.data; };
  must(await acc.put('/api/hr/payroll/settings', { two_level: false }), 'tắt duyệt hai cấp');
  const emps = must(await hr.get('/api/hr/employees'), 'danh sách nhân viên');
  const e = emps.find((x) => x.position === 'Điều dưỡng') || emps[0];
  must(await hr.post('/api/hr/contracts', { employee_id: e.id, type: 'indefinite', start_date: '2025-01-02', base_salary: 12000000, allowances: [{ name: 'Ăn trưa', amount: 730000, taxable: false }] }), 'hợp đồng');
  const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - 1);
  const month = d.toLocaleDateString('sv-SE').slice(0, 7);
  for (let i = 1; i <= 3; i++) must(await hr.post('/api/hr/attendance', { employee_id: e.id, work_date: `${month}-0${i + 1}`, note: 'kịch bản' }), 'công');
  const per = must(await acc.post('/api/hr/payroll/periods', { month, standard_days: 3 }), 'kỳ lương');
  must(await acc.post(`/api/hr/payroll/periods/${per.id}/calculate`, {}), 'tính lương');
  must(await acc.post(`/api/hr/payroll/periods/${per.id}/lock`, {}), 'chốt kỳ');
  const slip = must(await acc.get(`/api/hr/payroll/periods/${per.id}/slips`), 'phiếu').slips.find((s) => s.employee.id === e.id);
  global.__mhr = { employee_id: e.id, month, period_id: per.id, payslip_id: slip.id };
};
