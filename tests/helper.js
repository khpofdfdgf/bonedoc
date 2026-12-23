// Tiện ích kiểm thử: dựng app với CSDL tạm, đăng nhập, gọi API.
// Dùng: const { start } = require('./helper'); const t = await start(); const c = await t.login('admin');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

process.env.ADMIN_PASSWORD = 'Admin12345!';
process.env.CLINIC_KEY = 'a'.repeat(64);

async function start() {
  const { createApp } = require('../core/app');
  const dir = fs.mkdtempSync(path.join(process.env.KIROCREW_SCRATCH || os.tmpdir(), 'clinic-test-'));
  const app = createApp({ dbFile: path.join(dir, 'test.db'), log: () => {} });
  await new Promise(r => app.server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${app.server.address().port}`;

  const client = (cookie = '') => {
    const call = async (method, url, body) => {
      const res = await fetch(base + url, {
        method, headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'clinic', cookie },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const sc = res.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
      const type = res.headers.get('content-type') || '';
      const data = type.includes('json') ? await res.json() : await res.text();
      return { status: res.status, data };
    };
    return { call, get: (u) => call('GET', u), post: (u, b = {}) => call('POST', u, b), put: (u, b = {}) => call('PUT', u, b), del: (u) => call('DELETE', u) };
  };

  // Tạo người dùng với vai trò cho trước và trả về client đã đăng nhập.
  const admin = client();
  await admin.post('/api/auth/login', { username: 'admin', password: process.env.ADMIN_PASSWORD });
  let n = 0;
  async function login(...roles) {
    if (roles[0] === 'admin' && roles.length === 1) return admin;
    const username = `u${++n}_${roles.join('_')}`, password = 'Passw0rd123';
    const r = await admin.post('/api/users', { username, full_name: username, password, roles });
    if (r.status !== 200) throw new Error('create user: ' + JSON.stringify(r.data));
    const c = client();
    await c.post('/api/auth/login', { username, password });
    await c.post('/api/auth/password', { old_password: password, new_password: password + 'x' });
    c.userId = r.data.id;
    return relogging(c, username, password + 'x');
  }
  // Quản trị sửa tài khoản thì phiên của người đó bị hủy (core/accounts.js). Kiểm thử dựng người dùng rồi sửa (CCHN, vai trò...)
  // nên client tự đăng nhập lại MỘT lần khi gặp 401 "Chưa đăng nhập" (mật khẩu đã đổi / tài khoản bị khóa thì vẫn 401).
  function relogging(c, username, password) {
    const raw = c.call;
    const call = async (method, url, body) => {
      const r = await raw(method, url, body);
      if (r.status !== 401 || c.noRelogin || url.startsWith('/api/auth/')) return r;
      const l = await raw('POST', '/api/auth/login', { username, password });
      return l.status === 200 && !l.data?.need_otp ? raw(method, url, body) : r;
    };
    return Object.assign(c, { call, get: (u) => call('GET', u), post: (u, b = {}) => call('POST', u, b), put: (u, b = {}) => call('PUT', u, b), del: (u) => call('DELETE', u) });
  }
  const stop = () => new Promise(r => { app.server.close(r); app.server.closeAllConnections?.(); });
  return { base, app, db: app.db, client, login, admin, stop, relogging };
}

module.exports = { start };
