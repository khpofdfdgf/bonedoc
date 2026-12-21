// Kiểm thử hàm dùng chung của giao diện React (web/src/lib, web/src/shell/organize.js). Không cần trình duyệt.
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const imp = (rel) => import(pathToFileURL(path.join(__dirname, '..', 'web', 'src', rel)).href);

test('format: tiền, ngày, chuỗi truy vấn, thoát HTML', async () => {
  const F = await imp('lib/format.js');
  assert.equal(F.money(1234567), (1234567).toLocaleString('vi-VN') + ' ₫');
  assert.equal(F.money('x'), '0 ₫');
  assert.equal(F.date('2026-12-21T09:30:00'), '2026-12-21 09:30');
  assert.equal(F.day('2026-12-21T09:30:00'), '2026-12-21');
  assert.equal(F.dmy('2026-12-21'), '21/12/2026');
  assert.equal(F.addDays('2026-12-30', 3), '2027-01-02');
  assert.equal(F.qs({ a: 1, b: '', c: null, d: false, e: true, f: 'x y' }), '?a=1&e=1&f=x+y');
  assert.equal(F.qs({}), '');
  assert.equal(F.esc(`<img src=x onerror="a('b')">&`), '&lt;img src=x onerror=&quot;a(&#39;b&#39;)&quot;&gt;&amp;');
  assert.equal(F.cx('a', false, null, ['b', '']), 'a b');
});

test('organize: menu xếp theo nhóm; mục lạ theo group/module, icon lạ dùng mặc định', async () => {
  const { organize } = await imp('shell/organize.js');
  const g = organize([
    { key: 'adm_users', label: 'Người dùng', module: 'admin' },
    { key: 'patients', label: 'Bệnh nhân', module: 'reception' },
    { key: 'x_new', label: 'Mới', module: 'reception', icon: 'khong-co', order: 5 },
    { key: 'y_misc', label: 'Lạ', module: 'nope' },
  ]);
  assert.deepEqual(g.map((x) => x.id), ['reception', 'admin', 'other']);
  assert.deepEqual(g[0].items.map((m) => m.key), ['patients', 'x_new']);
  assert.equal(g[0].items[1].icon, 'file-medical');
  assert.equal(g[2].items[0].key, 'y_misc');
});

test('api: gửi header chống CSRF + mã phòng khám, 401 phát sự kiện đăng nhập, lỗi ném ApiError', async () => {
  const store = new Map([['clinic', 'PK009']]);
  globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
  const calls = [];
  const reply = { status: 200, body: { ok: 1 } };
  globalThis.fetch = async (url, o) => {
    calls.push({ url, o });
    return { status: reply.status, ok: reply.status < 400, headers: new Map([['content-type', 'application/json']]), json: async () => reply.body, text: async () => '' };
  };
  const A = await imp('lib/api.js');
  assert.deepEqual(await A.api('/api/x', 'POST', { a: 1 }), { ok: 1 });
  assert.equal(calls[0].o.headers['X-Requested-With'], 'clinic');
  assert.equal(calls[0].o.headers['X-Clinic'], 'PK009');
  assert.equal(calls[0].o.body, '{"a":1}');
  const seen = [];
  const off = A.onAuthEvent((e) => seen.push(e.type));
  reply.status = 401; reply.body = { error: 'Chưa đăng nhập' };
  await assert.rejects(A.api('/api/y', 'GET', undefined, { quiet: true }), (e) => e instanceof A.ApiError && e.status === 401);
  reply.status = 403; reply.body = { error: 'Đổi mật khẩu', must_change_password: true };
  await assert.rejects(A.api('/api/y', 'GET', undefined, { quiet: true }));
  reply.status = 409; reply.body = { error: 'Trùng' };
  await assert.rejects(A.api('/api/y', 'GET', undefined, { quiet: true }), /Trùng/);
  assert.deepEqual(seen, ['login', 'password']);
  off();
  A.configureApi({ clinicHeader: false });
  reply.status = 200; reply.body = {};
  await A.api('/api/platform/me');
  assert.equal(calls.at(-1).o.headers['X-Clinic'], undefined, 'cổng nền tảng không gửi X-Clinic');
});
