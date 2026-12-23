// Tiện ích kiểm thử app bệnh nhân (chế độ nền tảng, nhiều phòng khám):
//   const { startPA } = require('./pa_helper');
//   const s = await startPA();                         // 2 phòng khám PKA, PKB (gói Chuyên nghiệp, đã chấp nhận DPA)
//   const bs = await s.staff('PKA', 'bacsi');           // nhân viên mẫu: chu, bacsi, tieptan, ktv, dieuduong, duocsi, thungan, quanly, ketoan, admin
//   const bn = await s.patient('0901234567', { full_name: 'Nguyễn Văn An', dob: '1990-05-01', gender: 'male' });  // đăng nhập OTP + hoàn tất đăng ký
//   const be = await s.patientEmail('an@example.vn');     // như trên nhưng đăng nhập bằng email (tài khoản chỉ có email)
//   await bn.get('/api/patient/me');  ...  await s.stop();
// Mã OTP lấy từ dev_code (nhà cung cấp 'mock', không chạy thật). Mỗi lần startPA là một thư mục dữ liệu tạm riêng.
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

process.env.CLINIC_KEY = process.env.CLINIC_KEY || 'a'.repeat(64);
process.env.DEV_OTP = '1';   // mã OTP thử (dev_code) chỉ trả khi bật rõ DEV_OTP=1 và không chạy thật
process.env.PLATFORM_ADMIN_PASSWORD = process.env.PLATFORM_ADMIN_PASSWORD || 'SysAdmin2026x';
const C = require('../core/crypto');
const { createPlatform } = require('../core/platform');

const PW = 'Demo@12345';
const tmp = (p) => fs.mkdtempSync(path.join(process.env.KIROCREW_SCRATCH || os.tmpdir(), p));

// Client HTTP có hộp cookie; headers mặc định giống giao diện (X-Requested-With: clinic).
function client(base, defaults = {}) {
  const jar = {};
  const call = async (method, url, body, headers = {}) => {
    const cookie = Object.entries(jar).filter(([, v]) => v).map(([k, v]) => `${k}=${v}`).join('; ');
    const res = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'clinic', ...defaults, ...(cookie ? { cookie } : {}), ...headers },
      body: body === undefined ? undefined : JSON.stringify(body) });
    for (const c of res.headers.getSetCookie()) { const kv = c.split(';')[0], i = kv.indexOf('='); jar[kv.slice(0, i)] = kv.slice(i + 1); }
    const type = res.headers.get('content-type') || '';
    const data = type.includes('json') ? await res.json() : (/text|xml|calendar|html|csv/.test(type) ? await res.text() : Buffer.from(await res.arrayBuffer()));
    return { status: res.status, data, headers: res.headers };
  };
  return { jar, call, get: (u, h) => call('GET', u, undefined, h), post: (u, b = {}, h) => call('POST', u, b, h), put: (u, b = {}, h) => call('PUT', u, b, h), del: (u, h) => call('DELETE', u, undefined, h) };
}

const STAFF = [
  ['bacsi', 'BS. Mẫu', 'doctor', 'CCHN-BS-1'], ['bacsi2', 'BS. Mẫu 2', 'doctor', 'CCHN-BS-2'], ['tieptan', 'Tiếp tân Mẫu', 'receptionist'], ['ktv', 'KTV. Mẫu', 'technician', 'CCHN-KTV-1'],
  ['dieuduong', 'ĐD. Mẫu', 'nurse', 'CCHN-DD-1'], ['duocsi', 'DS. Mẫu', 'pharmacist', 'CCHN-DS-1'], ['thungan', 'Thu ngân Mẫu', 'cashier'], ['quanly', 'Quản lý Mẫu', 'manager'],
  ['ketoan', 'Kế toán Mẫu', 'accountant'], ['admin', 'Quản trị Mẫu', 'admin'],
];

async function startPA({ clinics = ['PKA', 'PKB'], plan = 'pro' } = {}) {
  const dataDir = tmp('pa-');
  const p = createPlatform({ dataDir, log: () => {} });
  await new Promise(r => p.server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${p.server.address().port}`;
  const HASH = C.hashPassword(PW);
  for (const code of clinics) {
    p.createTenant({ code, name: 'Phòng khám ' + code, plan_code: plan, owner_username: 'chu', owner_password: PW });
    p.tenants.withTenantDb(code, (db) => {
      for (const [u, name, roles, lic] of STAFF)
        db.run('INSERT INTO users(username, full_name, password_hash, roles, branch_id, practice_license_no, must_change_password) VALUES (?,?,?,?,1,?,0)', u, name, HASH, roles, lic || null);
    });
    // Chấp nhận Thỏa thuận xử lý dữ liệu như chủ phòng khám đã làm (bắt buộc trước khi nhập dữ liệu).
    const doc = JSON.parse(p.pdb.get("SELECT value FROM bill_config WHERE key = 'dpa_doc'")?.value || 'null');
    if (doc) p.pdb.run('INSERT INTO platform_dpa_acceptances(tenant_code, version, doc_hash, accepted_by, accepted_by_name) VALUES (?,?,?,?,?)', code, doc.version, doc.hash, 'chu', 'Kiểm thử');
  }
  // Đăng nhập nhân viên của một phòng khám (chu = chủ phòng khám).
  async function staff(code, username) {
    const c = client(base, { 'X-Clinic': code });
    const r = await c.post(`/api/auth/login?clinic=${code}`, { username, password: PW });
    assert.equal(r.status, 200, `${code}/${username}: ${JSON.stringify(r.data)}`);
    c.code = code; c.username = username;
    // Quản trị sửa tài khoản thì phiên bị hủy (core/accounts.js): tự đăng nhập lại MỘT lần khi gặp 401.
    const raw = c.call;
    c.call = async (method, url, body, headers) => {
      const x = await raw(method, url, body, headers);
      if (x.status !== 401 || c.noRelogin || url.startsWith('/api/auth/')) return x;
      const l = await raw('POST', `/api/auth/login?clinic=${code}`, { username, password: PW });
      return l.status === 200 && !l.data?.need_otp ? raw(method, url, body, headers) : x;
    };
    Object.assign(c, { get: (u, h) => c.call('GET', u, undefined, h), post: (u, b = {}, h) => c.call('POST', u, b, h), put: (u, b = {}, h) => c.call('PUT', u, b, h), del: (u, h) => c.call('DELETE', u, undefined, h) });
    c.me = (await c.get('/api/me')).data.user;
    return c;
  }
  // Đăng nhập bệnh nhân bằng OTP (mã thử dev_code); person: hoàn tất đăng ký (hồ sơ bản thân + đồng ý điều khoản). person = false: dừng sau đăng nhập.
  async function patient(phone, person = { full_name: 'Bệnh Nhân Thử', dob: '1990-01-15', gender: 'female' }) {
    const c = client(base);
    const o = await c.post('/api/patient/auth/otp', { phone });
    assert.equal(o.status, 200, 'gửi OTP: ' + JSON.stringify(o.data));
    assert.match(String(o.data.dev_code), /^\d{6}$/);
    const v = await c.post('/api/patient/auth/verify', { phone, code: o.data.dev_code });
    assert.equal(v.status, 200, 'xác minh OTP: ' + JSON.stringify(v.data));
    if (person) {
      const t = (await c.get('/api/patient/terms')).data;
      const ob = await c.post('/api/patient/onboard', { ...person, accept_terms: true, terms_version: t.version });
      assert.equal(ob.status, 200, 'hoàn tất đăng ký: ' + JSON.stringify(ob.data));
    }
    c.phone = phone;
    c.me = async () => (await c.get('/api/patient/me')).data;
    // Xác nhận lại bằng OTP (việc nhạy cảm)
    c.elevate = async () => {
      const e = await c.post('/api/patient/auth/elevate/otp');
      assert.equal(e.status, 200, 'OTP xác nhận lại: ' + JSON.stringify(e.data));
      const r = await c.post('/api/patient/auth/elevate', { code: e.data.dev_code });
      assert.equal(r.status, 200, 'xác nhận lại: ' + JSON.stringify(r.data));
    };
    return c;
  }
  // Đăng nhập bệnh nhân bằng EMAIL + mã gửi qua cổng email (mã thử dev_code, hoặc lấy từ hộp thư mô phỏng). person = false: dừng sau đăng nhập.
  async function patientEmail(email, person = { full_name: 'Bệnh Nhân Email', dob: '1991-02-03', gender: 'male' }) {
    const c = client(base);
    const o = await c.post('/api/patient/auth/otp', { email });
    assert.equal(o.status, 200, 'gửi mã email: ' + JSON.stringify(o.data));
    assert.equal(o.data.channel, 'email');
    assert.match(String(o.data.dev_code), /^\d{6}$/);
    const v = await c.post('/api/patient/auth/verify', { email, code: o.data.dev_code });
    assert.equal(v.status, 200, 'xác minh mã email: ' + JSON.stringify(v.data));
    if (person) {
      const t = (await c.get('/api/patient/terms')).data;
      const ob = await c.post('/api/patient/onboard', { ...person, accept_terms: true, terms_version: t.version });
      assert.equal(ob.status, 200, 'hoàn tất đăng ký: ' + JSON.stringify(ob.data));
    }
    c.email = email;
    c.me = async () => (await c.get('/api/patient/me')).data;
    c.elevate = async () => {
      const e = await c.post('/api/patient/auth/elevate/otp', { channel: 'email' });
      assert.equal(e.status, 200, 'mã xác nhận lại: ' + JSON.stringify(e.data));
      const r = await c.post('/api/patient/auth/elevate', { channel: 'email', code: e.data.dev_code });
      assert.equal(r.status, 200, 'xác nhận lại: ' + JSON.stringify(r.data));
    };
    return c;
  }
  // Dịch vụ email nền tảng (mockOutbox, drain...) lấy qua một phòng khám.
  const emailSvc = (code = clinics[0]) => p.tenants.open(code).app.ctx.platform.services.email;
  // Chạy fn(services, db, e) trong CSDL phòng khám (đúng khóa), vd. tạo dữ liệu nhanh cho kiểm thử.
  const inClinic = (code, fn) => p.tenants.call(code, fn);
  const stop = () => new Promise(r => { p.server.close(() => { p.close(); r(); }); p.server.closeAllConnections?.(); });
  return { p, base, dataDir, staff, patient, patientEmail, emailSvc, client: (h) => client(base, h), inClinic, stop, PW };
}

// Ngày giờ địa phương 'YYYY-MM-DDTHH:mm' (lịch hẹn dùng giờ địa phương)
const localStamp = (d) => { const z = new Date(d.getTime() - d.getTimezoneOffset() * 60e3); return z.toISOString().slice(0, 16); };
const localDate = (d) => localStamp(d).slice(0, 10);

module.exports = { startPA, client, PW, localStamp, localDate };
