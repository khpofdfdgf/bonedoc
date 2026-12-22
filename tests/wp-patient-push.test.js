// WP: thông báo đẩy cho app bệnh nhân (platform/modules/patient_push.js): đăng ký, notifyHooks -> tin trung tính, giờ yên tĩnh, xóa tài khoản.
// Máy chủ đẩy giả 127.0.0.1 chỉ được dùng khi bật rõ ràng (modules/push/webpush.js allowLocal)
process.env.PUSH_ALLOW_LOCAL = '1';
const { test } = require('node:test');
const assert = require('node:assert');
const crypto = require('node:crypto');
const http = require('node:http');
const { startPA } = require('./pa_helper');
const W = require('../modules/push/webpush');
const PP = require('../platform/modules/patient_push');

async function pushServer() {
  const got = [];
  const srv = http.createServer((req, res) => {
    const chunks = []; req.on('data', (c) => chunks.push(c));
    req.on('end', () => { got.push({ path: req.url, headers: req.headers, body: Buffer.concat(chunks) }); res.writeHead(req.url.startsWith('/gone') ? 410 : 201).end(); });
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  const device = (name) => {
    const e = crypto.createECDH('prime256v1'); e.generateKeys();
    const auth = crypto.randomBytes(16);
    const d = { endpoint: `${base}/${name}`, body: { endpoint: `${base}/${name}`, keys: { p256dh: W.b64u(e.getPublicKey()), auth: W.b64u(auth) } },
      messages: () => got.filter((g) => g.path === '/' + name).map((g) => JSON.parse(W.decrypt(g.body, { privateKey: e.getPrivateKey(), publicKey: e.getPublicKey() }, auth).toString('utf8'))) };
    return d;
  };
  const until = async (fn, ms = 3000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (fn()) return true; await new Promise((r) => setTimeout(r, 25)); } return fn(); };
  return { got, base, device, until, stop: () => { srv.close(); srv.closeAllConnections?.(); } };
}
const accountId = (s, bn) => s.p.pdb.get('SELECT id FROM pa_accounts WHERE phone_hash = ?', s.p.pdb && require('../core/crypto').forKey(require('../core/crypto').defaultKey()).phoneHash(bn.phone)).id;
// Đợt 8 (NF1): notify gọi từ phòng khám bắt buộc có tenant_code (thiếu thì bỏ qua); các ca ở đây đều là tin của PKA.
const notify = (s, n) => s.inClinic('PKA', (sv, db, e) => e.app.ctx.platform.services.patients.notify({ tenant_code: 'PKA', ...n }));
const clock = (s, t) => s.inClinic('PKA', (sv, db, e) => e.app.ctx.platform.services.patients.push._setClock(t == null ? null : () => t));
const flush = (s, t) => s.inClinic('PKA', (sv, db, e) => e.app.ctx.platform.services.patients.push.flush(t));
// 21/12/2026 theo giờ Việt Nam (UTC+7)
const vn = (h, m, day = 21) => Date.UTC(2026, 11, day, h - 7, m, 0);

test('WP: giờ yên tĩnh 22:00-06:30 (giờ Việt Nam) và thời điểm hết giờ yên tĩnh', () => {
  const q = (h, m) => PP._inQuiet(vn(h, m), 22 * 60, 6 * 60 + 30);
  assert.deepEqual([q(21, 59), q(22, 0), q(23, 59), q(0, 0), q(6, 29), q(6, 30), q(12, 0)], [false, true, true, true, true, false, false]);
  assert.equal(PP._inQuiet(vn(10, 0), 9 * 60, 9 * 60), false, 'đầu = cuối: tắt giờ yên tĩnh');
  assert.equal(PP._inQuiet(vn(10, 0), 9 * 60, 11 * 60), true, 'khoảng không qua nửa đêm');
  const end = 6 * 60 + 30;
  assert.equal(PP._quietEnd(vn(23, 30), end), vn(6, 30, 22), 'đêm: sáng hôm sau');
  assert.equal(PP._quietEnd(vn(2, 0), end), vn(6, 30), 'sau nửa đêm: sáng hôm nay');
});

test('WP: app bệnh nhân: đăng ký thiết bị, endpoint lạ bị chặn, chuyển chủ, hủy, cột mã hóa', async () => {
  const s = await startPA({ clinics: ['PKA'] }), ps = await pushServer();
  try {
    assert.equal((await s.client().get('/api/patient/push/key')).status, 401, 'chưa đăng nhập');
    const a = await s.patient('0901234567'), b = await s.patient('0912345678');
    const k = await a.get('/api/patient/push/key');
    assert.equal(k.data.publicKey, W.vapidKeys().publicKeyB64, 'cùng khóa VAPID với phòng khám');
    const d = ps.device('p1');
    for (const endpoint of ['https://evil.example/x', 'http://169.254.169.254/x', '', null, 'http://localhost:1/x'])
      assert.equal((await a.post('/api/patient/push/subscribe', { endpoint, keys: d.body.keys })).status, 400, String(endpoint));
    assert.equal((await a.post('/api/patient/push/subscribe', { endpoint: d.endpoint, keys: { p256dh: 'x', auth: 'y' } })).status, 400);
    assert.equal(s.p.pdb.get('SELECT COUNT(*) n FROM pa_push_subs').n, 0);
    assert.equal((await a.post('/api/patient/push/subscribe', d.body)).status, 200);
    const raw = JSON.stringify(s.p.pdb.all('SELECT * FROM pa_push_subs'));
    assert.ok(!raw.includes('p1') && !raw.includes(d.body.keys.p256dh) && !raw.includes(d.body.keys.auth) && !raw.includes('127.0.0.1'), 'cột mã hóa');
    const C = require('../core/crypto');
    assert.equal(C.forKey(C.defaultKey()).decrypt(s.p.pdb.get('SELECT endpoint_enc e FROM pa_push_subs').e), d.endpoint);
    assert.deepEqual((await a.post('/api/patient/push/check', { endpoint: d.endpoint })).data, { known: true });
    assert.deepEqual((await b.post('/api/patient/push/check', { endpoint: d.endpoint })).data, { known: false });
    // b đăng ký cùng thiết bị: chuyển chủ; a hủy thì không xóa của b
    assert.equal((await b.post('/api/patient/push/subscribe', d.body)).status, 200);
    assert.equal(s.p.pdb.get('SELECT COUNT(*) n FROM pa_push_subs').n, 1);
    await a.post('/api/patient/push/unsubscribe', { endpoint: d.endpoint });
    assert.equal(s.p.pdb.get('SELECT COUNT(*) n FROM pa_push_subs').n, 1);
    await b.post('/api/patient/push/unsubscribe', { endpoint: d.endpoint });
    assert.equal(s.p.pdb.get('SELECT COUNT(*) n FROM pa_push_subs').n, 0);
    // gửi thử
    assert.equal((await a.post('/api/patient/push/test', {})).status, 404);
    await a.post('/api/patient/push/subscribe', d.body);
    const t = await a.post('/api/patient/push/test', {});
    assert.deepEqual(t.data, { ok: true, sent: 1 });
    assert.equal(d.messages()[0].title, 'Thông báo thử');
    assert.equal((await a.post('/api/patient/push/test', {})).status, 429);
  } finally { ps.stop(); await s.stop(); }
});

test('WP: notifyHooks -> MỘT tin đẩy trung tính (không tên, kết quả, phòng khám); quiet: hoãn tới 06:30 và gộp; 410 xóa thiết bị', async () => {
  const s = await startPA({ clinics: ['PKA'] }), ps = await pushServer();
  try {
    const a = await s.patient('0901234567'), other = await s.patient('0912345678');
    const d = ps.device('p1'), d2 = ps.device('other1');
    await a.post('/api/patient/push/subscribe', d.body); await other.post('/api/patient/push/subscribe', d2.body);
    const acc = accountId(s, a);
    // ban ngày: gửi ngay
    await clock(s, vn(10, 0));
    const id = await notify(s, { account_id: acc, kind: 'result', title: 'Kết quả xét nghiệm máu của Bệnh Nhân Thử', body: 'Glucose 9.2 mmol/L tại Phòng khám PKA', tenant_code: 'PKA', ref: '#results' });
    assert.ok(id);
    assert.ok(await ps.until(() => d.messages().length === 1));
    assert.deepEqual(d.messages()[0], { title: 'Bạn có thông báo mới', body: 'Mở app để xem.', url: '/app#results', tag: 'patient-notify' });
    const plain = JSON.stringify(d.messages());
    for (const bad of ['Kết quả', 'Glucose', 'Bệnh Nhân', 'PKA', 'Phòng khám', 'xét nghiệm']) assert.ok(!plain.includes(bad), 'tin có "' + bad + '"');
    assert.equal(d2.messages().length, 0, 'người khác không nhận');
    assert.equal(ps.got[0].headers.topic, 'pa');
    // ref lạ không thành đường dẫn
    await notify(s, { account_id: acc, kind: 'x', title: 'T', ref: 'javascript:alert(1)' });
    assert.ok(await ps.until(() => d.messages().length === 2));
    assert.equal(d.messages()[1].url, '/app');
    // người chưa bật đẩy: không lỗi
    const c = await s.patient('0923456789');
    await notify(s, { account_id: accountId(s, c), kind: 'x', title: 'T' });
    assert.equal(ps.got.length, 2);

    // đêm: hoãn, gộp, gửi sau 06:30
    await clock(s, vn(23, 30));
    await notify(s, { account_id: acc, kind: 'result', title: 'A', ref: '#records' });
    await notify(s, { account_id: acc, kind: 'result', title: 'B', ref: '#results' });
    await new Promise((r) => setTimeout(r, 150));
    assert.equal(d.messages().length, 2, 'chưa gửi ban đêm');
    const q = s.p.pdb.get('SELECT * FROM pa_push_queue');
    assert.equal(q.n, 2);
    assert.equal(q.due_at, new Date(vn(6, 30, 22)).toISOString());
    assert.ok(!q.ref_enc.includes('results'), 'ref mã hóa');
    assert.equal(await flush(s, vn(5, 0, 22)), 0, 'chưa tới hạn');
    assert.equal(await flush(s, vn(6, 31, 22)), 1);
    assert.ok(await ps.until(() => d.messages().length === 3));
    assert.equal(d.messages()[2].url, '/app#results');
    assert.equal(s.p.pdb.get('SELECT COUNT(*) n FROM pa_push_queue').n, 0);
    assert.equal(await flush(s, vn(7, 0, 22)), 0, 'không gửi lặp');
    // sau 06:30: gửi ngay
    await clock(s, vn(6, 31, 22));
    await notify(s, { account_id: acc, kind: 'result', title: 'C' });
    assert.ok(await ps.until(() => d.messages().length === 4));

    // 410: thiết bị đã hủy -> xóa
    const g = ps.device('gone-1');
    await other.post('/api/patient/push/unsubscribe', { endpoint: d2.endpoint });
    await other.post('/api/patient/push/subscribe', g.body);
    await notify(s, { account_id: accountId(s, other), kind: 'x', title: 'T' });
    assert.ok(await ps.until(() => s.p.pdb.get('SELECT COUNT(*) n FROM pa_push_subs WHERE account_id = ?', accountId(s, other)).n === 0));
    // ngoài giờ yên tĩnh cấu hình lại được (pa_config)
    s.p.pdb.run("INSERT OR REPLACE INTO pa_config(key, value) VALUES ('push_quiet_start', '12:00'), ('push_quiet_end', '13:00')");
    await clock(s, vn(12, 30));
    await notify(s, { account_id: acc, kind: 'result', title: 'D' });
    await new Promise((r) => setTimeout(r, 150));
    assert.equal(d.messages().length, 4);
    assert.equal(s.p.pdb.get('SELECT n FROM pa_push_queue').n, 1);
    assert.equal(s.p.pdb.get('SELECT due_at FROM pa_push_queue').due_at, new Date(vn(13, 0)).toISOString());
  } finally { await clock(s, null); ps.stop(); await s.stop(); }
});

test('WP: xóa tài khoản app: xóa đăng ký đẩy và tin chờ, không còn gửi', async () => {
  const s = await startPA({ clinics: ['PKA'] }), ps = await pushServer();
  try {
    const a = await s.patient('0901234567');
    const d = ps.device('p1');
    await a.post('/api/patient/push/subscribe', d.body);
    const acc = accountId(s, a);
    await clock(s, vn(23, 0));
    await notify(s, { account_id: acc, kind: 'x', title: 'T' });
    assert.equal(s.p.pdb.get('SELECT COUNT(*) n FROM pa_push_queue').n, 1);
    await a.elevate();
    assert.equal((await a.post('/api/patient/account/delete', { confirm: 'XOA' })).status, 200);
    assert.equal(s.p.pdb.get('SELECT COUNT(*) n FROM pa_push_subs').n, 0);
    assert.equal(s.p.pdb.get('SELECT COUNT(*) n FROM pa_push_queue').n, 0);
    await flush(s, vn(7, 0, 22));
    await clock(s, vn(10, 0, 22));
    await notify(s, { account_id: acc, kind: 'x', title: 'T' });
    await new Promise((r) => setTimeout(r, 150));
    assert.equal(ps.got.length, 0);
  } finally { await clock(s, null); ps.stop(); await s.stop(); }
});
