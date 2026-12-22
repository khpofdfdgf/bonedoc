// Đợt 9, nhóm sửa FX-H: B-4 (số tài khoản trong phiếu lương), B-5 (báo phiếu lương khi gửi thư lỗi), B-8 (mật khẩu phiếu lương),
// B-15 (MST người phụ thuộc mã hóa), B-18 (liên kết trong thư), B-21 (JPEG cụt trong PDF), hàng đợi bút toán lương (xem thêm finance-accounting.test.js).
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const { start } = require('./helper');
const pdf = require('../core/pdf');
const hrModule = require('../modules/hr');

let t, hrU, acc, mails, mailMode, prevUrl;
before(async () => {
  prevUrl = process.env.PUBLIC_URL; process.env.PUBLIC_URL = 'https://phongkham.example.vn';
  t = await start(); hrU = await t.login('hr'); acc = await t.login('accountant');
  assert.equal((await acc.put('/api/hr/payroll/settings', { two_level: false })).status, 200);
  mails = []; mailMode = 'throw';
  t.app.ctx.platform = { code: 'T', services: { email: { send: (m) => {
    if (mailMode === 'throw') throw Object.assign(new Error('Chưa cấu hình email'), { status: 503 });
    if (mailMode === 'reject') return Promise.reject(new Error('quá hạn mức'));
    mails.push(m); return Promise.resolve({});
  } } } };
});
after(() => { t.app.ctx.platform = null; if (prevUrl === undefined) delete process.env.PUBLIC_URL; else process.env.PUBLIC_URL = prevUrl; return t.stop(); });

const ACCOUNT = '9988776655443';
let slipId, empId, userC, perId;
const notices = () => t.db.all("SELECT * FROM hr_payslip_notices WHERE channel = 'email'");

test('chuẩn bị: một kỳ lương đã chốt, chốt khi email lỗi', async () => {
  userC = await t.login('nurse');
  const r = await hrU.post('/api/hr/employees', { full_name: 'Lê Văn Sửa Lỗi', dob: '1990-01-01', national_id: '200000123456', join_date: '2020-01-01', position: 'Điều dưỡng',
    bank_account: ACCOUNT, bank_name: 'VCB', email: 'sualoi@example.com', user_id: userC.userId });
  assert.equal(r.status, 200, JSON.stringify(r.data)); empId = r.data.id;
  assert.equal((await hrU.post('/api/hr/contracts', { employee_id: empId, type: 'indefinite', start_date: '2026-01-01', base_salary: 20000000 })).status, 200);
  for (let d = 1; d <= 3; d++) await hrU.post('/api/hr/attendance', { employee_id: empId, work_date: `2029-01-0${d}`, note: 'test' });
  const per = await acc.post('/api/hr/payroll/periods', { month: '2029-01', standard_days: 3 }); perId = per.data.id;
  assert.equal((await acc.post(`/api/hr/payroll/periods/${perId}/calculate`, {})).status, 200);
  slipId = t.db.get('SELECT id FROM hr_payslips WHERE period_id = ? AND employee_id = ?', perId, empId).id;
  assert.equal((await acc.post(`/api/hr/payroll/periods/${perId}/lock`, {})).status, 200);
});

test('B-4: data_json chỉ giữ số tài khoản che; tệp chuyển lương vẫn có số đầy đủ (đọc từ hồ sơ nhân viên)', async () => {
  const raw = t.db.get('SELECT data_json FROM hr_payslips WHERE id = ?', slipId).data_json;
  assert.ok(!raw.includes(ACCOUNT), 'không có số tài khoản đầy đủ trong phiếu');
  assert.equal(JSON.parse(raw).employee.bank_account, '****' + ACCOUNT.slice(-4));
  assert.ok(!JSON.stringify((await acc.get(`/api/hr/payslips/${slipId}`)).data).includes(ACCOUNT));
  assert.ok(!(await acc.get(`/api/hr/payslips/${slipId}/print`)).data.includes(ACCOUNT));
  assert.ok((await acc.get(`/api/hr/payroll/periods/${perId}/bank-csv`)).data.includes(ACCOUNT), 'bank-csv có số đầy đủ');
  for (const b of ['vcb', 'bidv', 'tcb']) assert.ok(String((await acc.get(`/api/hr/payroll/periods/${perId}/bank-file?bank=${b}`)).data).includes(ACCOUNT), 'bank-file ' + b);
});

test('B-4: bước chuyển dữ liệu cũ che số tài khoản trong phiếu đã có (kể cả kỳ đã chốt), chạy lại an toàn', () => {
  t.db.exec('DROP TRIGGER hr_payslips_locked_upd');
  const d = JSON.parse(t.db.get('SELECT data_json FROM hr_payslips WHERE id = ?', slipId).data_json); d.employee.bank_account = ACCOUNT;
  t.db.run('UPDATE hr_payslips SET data_json = ? WHERE id = ?', JSON.stringify(d), slipId);
  assert.ok(t.db.get('SELECT data_json FROM hr_payslips WHERE id = ?', slipId).data_json.includes(ACCOUNT));
  hrModule.migrate(t.db);
  const after1 = t.db.get('SELECT data_json FROM hr_payslips WHERE id = ?', slipId).data_json;
  assert.ok(!after1.includes(ACCOUNT)); assert.equal(JSON.parse(after1).employee.bank_account, '****' + ACCOUNT.slice(-4));
  hrModule.migrate(t.db);
  assert.equal(t.db.get('SELECT data_json FROM hr_payslips WHERE id = ?', slipId).data_json, after1, 'chạy lại không đổi');
  assert.throws(() => t.db.run('UPDATE hr_payslips SET net = 0 WHERE id = ?', slipId), /khóa/, 'trigger khóa kỳ đã chốt được dựng lại');
});

test('B-5: thư lỗi (chưa cấu hình / quá hạn mức) không đánh dấu "đã báo"; gọi lại khi thư ổn thì gửi', async () => {
  assert.equal(notices().length, 0, 'chốt kỳ khi email lỗi: chưa đánh dấu');
  mailMode = 'reject';
  t.app.ctx.services.hrPayslipAnnounce({ id: perId, month: '2029-01' });
  await new Promise(r => setTimeout(r, 30));
  assert.equal(notices().length, 0, 'lỗi bất đồng bộ: dòng đánh dấu bị gỡ');
  mailMode = 'ok';
  t.app.ctx.services.hrPayslipAnnounce({ id: perId, month: '2029-01' });
  await new Promise(r => setTimeout(r, 30));
  assert.equal(mails.length, 1); assert.equal(mails[0].to, 'sualoi@example.com'); assert.equal(notices().length, 1);
  t.app.ctx.services.hrPayslipAnnounce({ id: perId, month: '2029-01' });
  await new Promise(r => setTimeout(r, 30));
  assert.equal(mails.length, 1, 'đã gửi thành công thì gọi lại không báo lặp');
});

test('B-18: thư phiếu lương có liên kết https đầy đủ khi có PUBLIC_URL', () => {
  assert.equal(mails[0].vars.link, 'https://phongkham.example.vn/m/#me_payslips');
});

test('B-8: không còn mật khẩu mặc định, mật khẩu không đi trên URL, POST với mật khẩu hợp lệ trả tệp', async () => {
  for (const u of ['pdf?protected=1', 'pdf?password=Mat-khau-9', 'protected', 'protected?password=Mat-khau-9']) assert.equal((await userC.get(`/api/hr/payslips/${slipId}/${u}`)).status, 400, u);
  for (const bad of [undefined, '', 'abc1', '12345678', 'abcdefgh', '200123456', 12345678]) {
    assert.equal((await userC.post(`/api/hr/payslips/${slipId}/pdf`, bad === undefined ? {} : { password: bad })).status, 400, 'pdf ' + bad);
    assert.equal((await userC.post(`/api/hr/payslips/${slipId}/protected`, bad === undefined ? {} : { password: bad })).status, 400, 'html ' + bad);
  }
  const ok = await userC.post(`/api/hr/payslips/${slipId}/pdf`, { password: 'Mat-khau-9' });
  assert.equal(ok.status, 200); assert.equal(String(ok.data).slice(0, 8), '%PDF-2.0');
  assert.equal((await userC.post(`/api/hr/payslips/${slipId}/protected`, { password: 'Mat-khau-9' })).status, 200);
  assert.equal((await (await t.login('nurse')).post(`/api/hr/payslips/${slipId}/pdf`, { password: 'Mat-khau-9' })).status, 403, 'quyền không đổi');
  assert.equal((await userC.get(`/api/hr/payslips/${slipId}/pdf`)).status, 200, 'GET không mật khẩu vẫn tải PDF thường');
  assert.ok(!JSON.stringify(t.db.all("SELECT detail FROM audit_log WHERE entity = 'hr_payslip'")).includes('Mat-khau-9'), 'mật khẩu không vào nhật ký');
});

test('B-15: MST người phụ thuộc mã hóa trong CSDL, API vẫn trả bản rõ, dữ liệu cũ được mã hóa khi chuyển', async () => {
  const r = await hrU.post(`/api/hr/employees/${empId}/dependants`, { name: 'Con A', tax_code: '8999000777', from_month: '2026-01' });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const rawTax = () => t.db.raw.prepare('SELECT tax_code FROM hr_dependants WHERE id = ?').get(r.data.id).tax_code;
  assert.ok(String(rawTax()).startsWith('enc1:'));
  assert.ok((await hrU.get(`/api/hr/employees/${empId}/dependants`)).data.some(x => x.tax_code === '8999000777'));
  // dữ liệu cũ còn bản rõ: bỏ trigger, ghi bản rõ, chạy bước chuyển như lúc khởi động
  t.db.exec('DROP TRIGGER enc_hr_dependants_upd');
  t.db.raw.prepare('UPDATE hr_dependants SET tax_code = ? WHERE id = ?').run('8999000888', r.data.id);
  assert.equal(rawTax(), '8999000888');
  t.db.protectColumns();
  assert.ok(String(rawTax()).startsWith('enc1:'));
  assert.ok((await hrU.get(`/api/hr/employees/${empId}/dependants`)).data.some(x => x.tax_code === '8999000888'));
});

test('B-21: JPEG cụt trong đoạn SOF báo lỗi tiếng Việt, không phải RangeError', () => {
  const trunc = Buffer.from([0xFF, 0xD8, 0xFF, 0xC0, 0x00, 0x11, 0x08, 0x00]);
  assert.throws(() => pdf._internal.jpegInfo(trunc), (e) => !(e instanceof RangeError) && /JPEG hỏng/.test(e.message));
});
