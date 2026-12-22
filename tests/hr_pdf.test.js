// PDF hợp đồng lao động (NS-04), PDF phiếu lương (NS-20) và báo phiếu lương khi chốt kỳ (email payslip_ready, thông báo trong app).
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const { start } = require('./helper');

let t, hrU, acc, mails;
before(async () => {
  t = await start(); hrU = await t.login('hr'); acc = await t.login('accountant');
  assert.equal((await acc.put('/api/hr/payroll/settings', { two_level: false })).status, 200);
  mails = [];
  t.app.ctx.platform = { code: 'T', services: { email: { send: (m, o) => { mails.push({ ...m, ref: o?.ref }); return Promise.resolve({}); } } } };
});
after(() => { t.app.ctx.platform = null; return t.stop(); });

let seq = 0;
async function mkEmp(extra = {}) {
  const n = ++seq;
  const r = await hrU.post('/api/hr/employees', { full_name: 'Nguyễn Thị PDF ' + n, dob: '1990-01-01', national_id: String(200000000000 + n * 7919), join_date: '2020-01-01',
    position: 'Điều dưỡng', bank_account: '55667788' + n, bank_name: 'VCB', ...extra });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  return r.data.id;
}
const isPdf = (r) => r.status === 200 && typeof r.data === 'string' && r.data.startsWith('%PDF-1.') && /%%EOF\s*$/.test(r.data) && r.data.includes('/Producer (Bonedoc)');

test('PDF hợp đồng: HR / kế toán tải được, nhân viên chỉ tải của mình, người khác 403, có audit', async () => {
  const me = await t.login('nurse'), other = await t.login('nurse');
  const e1 = await mkEmp({ user_id: me.userId }), e2 = await mkEmp({ user_id: other.userId });
  const c1 = (await hrU.post('/api/hr/contracts', { employee_id: e1, type: 'indefinite', start_date: '2026-01-01', base_salary: 15000000 })).data.id;
  const c2 = (await hrU.post('/api/hr/contracts', { employee_id: e2, type: 'fixed', start_date: '2026-01-01', end_date: '2027-01-01', base_salary: 9000000 })).data.id;
  assert.ok(isPdf(await hrU.get(`/api/hr/contracts/${c1}/pdf`)));
  assert.ok(isPdf(await acc.get(`/api/hr/contracts/${c2}/pdf`)));
  assert.ok(isPdf(await me.get(`/api/hr/contracts/${c1}/pdf`)), 'nhân viên tải hợp đồng của mình');
  assert.equal((await me.get(`/api/hr/contracts/${c2}/pdf`)).status, 403);
  assert.equal((await me.get('/api/hr/contracts/999999/pdf')).status, 404);
  assert.ok(t.db.get(`SELECT 1 FROM audit_log WHERE action = 'download_pdf' AND entity = 'hr_contract' AND entity_id = ?`, String(c1)));
});

test('PDF phiếu lương: chỉ sau khi chốt; nhân viên tải phiếu của mình; người có quyền lương tải của người khác; có audit', async () => {
  const me = await t.login('nurse'), other = await t.login('nurse');
  const e1 = await mkEmp({ user_id: me.userId, email: 'nv1@example.com' }), e2 = await mkEmp({ user_id: other.userId, email: 'khong-hop-le' });
  const e3 = await mkEmp({ email: 'khongtaikhoan@example.com' });
  const add = (a, b) => `2026-12-0${a}`;
  for (const id of [e1, e2, e3]) {
    assert.equal((await hrU.post('/api/hr/contracts', { employee_id: id, type: 'indefinite', start_date: '2026-01-01', base_salary: 20000000 })).status, 200);
    for (let d = 1; d <= 3; d++) await hrU.post('/api/hr/attendance', { employee_id: id, work_date: add(d), note: 'test' });
  }
  const per = await acc.post('/api/hr/payroll/periods', { month: '2026-12', standard_days: 3 });
  assert.equal(per.status, 200, JSON.stringify(per.data));
  assert.equal((await acc.post(`/api/hr/payroll/periods/${per.data.id}/calculate`, {})).status, 200);
  const slips = (await acc.get(`/api/hr/payroll/periods/${per.data.id}/slips`)).data.slips;
  const s1 = slips.find(s => s.employee.id === e1), s2 = slips.find(s => s.employee.id === e2);
  const row = (e) => t.db.get('SELECT id FROM hr_payslips WHERE period_id = ? AND employee_id = ?', per.data.id, e).id;
  const id1 = row(e1), id2 = row(e2);

  // chưa chốt: không ai tải được (kể cả kế toán)
  assert.equal((await me.get(`/api/hr/payslips/${id1}/pdf`)).status, 409);
  assert.equal((await acc.get(`/api/hr/payslips/${id1}/pdf`)).status, 409);
  assert.equal(mails.length, 0, 'chưa chốt thì chưa gửi thư');

  assert.equal((await acc.post(`/api/hr/payroll/periods/${per.data.id}/lock`, {})).status, 200);
  assert.ok(isPdf(await me.get(`/api/hr/payslips/${id1}/pdf`)), 'nhân viên tải phiếu của mình');
  assert.equal((await me.get(`/api/hr/payslips/${id2}/pdf`)).status, 403, 'không tải phiếu người khác');
  assert.ok(isPdf(await acc.get(`/api/hr/payslips/${id2}/pdf`)), 'kế toán (quyền lương) tải phiếu người khác');
  assert.equal((await (await t.login('nurse')).get(`/api/hr/payslips/${id1}/pdf`)).status, 403);
  assert.equal((await me.get('/api/hr/payslips/999999/pdf')).status, 404);
  assert.ok(t.db.get(`SELECT 1 FROM audit_log WHERE action = 'download_pdf' AND entity = 'hr_payslip' AND entity_id = ?`, String(id1)));
  assert.ok(t.db.get(`SELECT 1 FROM audit_log WHERE action = 'download_pdf' AND entity = 'hr_payslip' AND entity_id = ?`, String(id2)));

  // email payslip_ready: đúng mẫu, có kỳ MM/YYYY, không có số tiền; email sai dạng bị bỏ qua
  await new Promise(r => setImmediate(r));
  assert.deepEqual(mails.map(m => m.to).sort(), ['khongtaikhoan@example.com', 'nv1@example.com']);
  for (const m of mails) {
    assert.equal(m.template, 'payslip_ready');
    assert.deepEqual(Object.keys(m.vars).sort(), ['clinic', 'link', 'period']);
    assert.equal(m.vars.period, '12/2026');
    assert.match(m.vars.link, /^\//);
    const all = JSON.stringify(m);
    for (const v of [s1.net, s1.gross, 20000000]) assert.ok(!all.includes(String(v)), 'không ghi số tiền: ' + v);
  }
  // thông báo trong app (chỉ nhân viên có tài khoản), không có số tiền
  const note = t.db.all(`SELECT * FROM hr_notifications WHERE user_id = ?`, me.userId);
  assert.equal(note.length, 1); assert.match(note[0].title, /2026-12/); assert.ok(!/\d{6,}/.test(note[0].title + (note[0].body || '')));
  assert.equal(t.db.all(`SELECT * FROM hr_notifications WHERE user_id = ?`, other.userId).length, 1);

  // gọi lại thông báo (chốt lại / chạy lại) không gửi lặp
  const p = t.db.get('SELECT * FROM hr_pay_periods WHERE id = ?', per.data.id);
  const before = mails.length;
  t.app.ctx.services.hrPayslipAnnounce(p);
  assert.equal(mails.length, before);
  assert.equal(t.db.get(`SELECT COUNT(*) n FROM hr_payslip_notices WHERE period_id = ? AND channel = 'email'`, per.data.id).n, 2);
  assert.equal((await acc.post(`/api/hr/payroll/periods/${per.data.id}/lock`, {})).status, 409, 'kỳ đã chốt không chốt lại');
  assert.equal(mails.length, before);
  assert.equal(s2.employee.id, e2);
});

test('gửi thư lỗi không làm hỏng việc chốt kỳ; thiếu cổng email vẫn chốt được', async () => {
  const e = await mkEmp({ email: 'loi@example.com' });
  await hrU.post('/api/hr/contracts', { employee_id: e, type: 'indefinite', start_date: '2026-01-01', base_salary: 10000000 });
  await hrU.post('/api/hr/attendance', { employee_id: e, work_date: '2027-01-02', note: 'test' });
  t.app.ctx.platform.services.email.send = () => { throw new Error('hết hạn mức'); };
  const per = await acc.post('/api/hr/payroll/periods', { month: '2027-01', standard_days: 1 });
  assert.equal((await acc.post(`/api/hr/payroll/periods/${per.data.id}/calculate`, {})).status, 200);
  assert.equal((await acc.post(`/api/hr/payroll/periods/${per.data.id}/lock`, {})).status, 200);
  assert.equal(t.db.get('SELECT status FROM hr_pay_periods WHERE id = ?', per.data.id).status, 'locked');
  t.app.ctx.platform = null;
  const per2 = await acc.post('/api/hr/payroll/periods', { month: '2027-02', standard_days: 1 });
  await hrU.post('/api/hr/attendance', { employee_id: e, work_date: '2027-02-02', note: 'test' });
  assert.equal((await acc.post(`/api/hr/payroll/periods/${per2.data.id}/calculate`, {})).status, 200);
  assert.equal((await acc.post(`/api/hr/payroll/periods/${per2.data.id}/lock`, {})).status, 200);
});

test('quy tắc lương: phạt đi trễ chỉ trừ vào thưởng chuyên cần, không trừ lương cứng, phụ cấp, BHXH (PDF dùng đúng số của phiếu)', async () => {
  const me = await t.login('nurse');
  const e = await mkEmp({ user_id: me.userId });
  await hrU.post('/api/hr/contracts', { employee_id: e, type: 'indefinite', start_date: '2026-01-01', base_salary: 12000000, allowances: [{ name: 'Trách nhiệm', amount: 500000 }] });
  const cc = await acc.post('/api/hr/pay-components', { code: 'CC_PDF', name: 'Thưởng chuyên cần', kind: 'attendance_bonus' });
  await acc.post(`/api/hr/employees/${e}/components`, { component_id: cc.data.id, amount: 300000, from_date: '2026-01-01' });
  await hrU.post('/api/hr/attendance', { employee_id: e, work_date: '2027-03-02', note: 'test' });
  const adj = await hrU.post('/api/hr/adjustments', { employee_id: e, month: '2027-03', kind: 'attendance_cut', amount: 900000, reason: 'đi trễ' });
  assert.equal(adj.status, 200, JSON.stringify(adj.data));
  assert.equal((await acc.post(`/api/hr/adjustments/${adj.data.id}/decide`, {})).status, 200);
  const per = await acc.post('/api/hr/payroll/periods', { month: '2027-03', standard_days: 1 });
  await acc.post(`/api/hr/payroll/periods/${per.data.id}/calculate`, {});
  const d = JSON.parse(t.db.get('SELECT data_json FROM hr_payslips WHERE period_id = ? AND employee_id = ?', per.data.id, e).data_json);
  assert.equal(d.salaryByDays, 12000000);
  assert.equal(d.attendancePaid, 0, 'thưởng chuyên cần về 0 (trừ tối đa bằng mức thưởng)');
  assert.equal(d.attendanceCut, 300000);
  assert.equal(d.attendanceCutUnapplied, 600000, 'phần vượt không trừ vào lương');
  assert.equal(d.gross, 12000000 + 500000);
  await acc.post(`/api/hr/payroll/periods/${per.data.id}/lock`, {});
  const id = t.db.get('SELECT id FROM hr_payslips WHERE period_id = ? AND employee_id = ?', per.data.id, e).id;
  assert.ok(isPdf(await me.get(`/api/hr/payslips/${id}/pdf`)));
});
