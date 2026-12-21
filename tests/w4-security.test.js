// Đợt 4: các sửa sau rà soát bảo mật độc lập (thông báo đẩy, hộp thư đi khi mất mạng). Xem docs/wave4/REVIEW.md.
process.env.PUSH_ALLOW_LOCAL = '1';   // máy chủ đẩy giả 127.0.0.1 trong tệp này (test đầu tự đổi rồi khôi phục)
const { test } = require('node:test');
const assert = require('node:assert');
const crypto = require('node:crypto');
const http = require('node:http');
const { start } = require('./helper');
const W = require('../modules/push/webpush');

test('W4: máy chủ đẩy giả 127.0.0.1 chỉ khi bật PUSH_ALLOW_LOCAL=1 và không chạy thật', () => {
  const saved = { a: process.env.PUSH_ALLOW_LOCAL, n: process.env.NODE_ENV, h: process.env.HTTPS };
  try {
    delete process.env.HTTPS; process.env.NODE_ENV = 'development';
    delete process.env.PUSH_ALLOW_LOCAL;
    assert.equal(W.allowLocal(), false, 'mặc định tắt: triển khai thật quên NODE_ENV cũng không mở');
    assert.equal(W.canonEndpoint('http://127.0.0.1:8080/x'), null);
    process.env.PUSH_ALLOW_LOCAL = '1';
    assert.equal(W.allowLocal(), true);
    assert.equal(W.canonEndpoint('http://127.0.0.1:8080/x'), 'http://127.0.0.1:8080/x');
    process.env.NODE_ENV = 'production';
    assert.equal(W.allowLocal(), false, 'chạy thật: không bao giờ, kể cả khi đặt cờ');
  } finally {
    for (const [k, v] of [['PUSH_ALLOW_LOCAL', saved.a], ['NODE_ENV', saved.n], ['HTTPS', saved.h]]) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  }
});

test('W4: endpoint dạng chuẩn: cùng một địa chỉ viết khác nhau ra cùng một khóa', () => {
  assert.equal(W.canonEndpoint('https://FCM.googleapis.com:443/fcm/send/abc'), 'https://fcm.googleapis.com/fcm/send/abc');
  assert.equal(W.canonEndpoint('https://fcm.googleapis.com/fcm/send/abc'), 'https://fcm.googleapis.com/fcm/send/abc');
  assert.equal(W.canonEndpoint('https://evil.example/x'), null);
  assert.equal(W.canonEndpoint(null), null);
});

test('W4: lỗi tính vào đăng ký: chỉ lỗi của chính thiết bị (không tính mất mạng, 5xx, 401/403, 429)', () => {
  for (const s of [400, 413]) assert.equal(W.deviceFault({ status: s }), true, String(s));
  for (const s of [0, 500, 502, 503, 401, 403, 429]) assert.equal(W.deviceFault({ status: s }), false, String(s));
});

test('W4: gửi song song có giới hạn số kết nối', async () => {
  let cur = 0, max = 0;
  const xs = [...Array(40).keys()];
  const out = await W.mapLimit(xs, 5, async (x) => { cur++; max = Math.max(max, cur); await new Promise((r) => setTimeout(r, 2)); cur--; return x * 2; });
  assert.ok(max <= 5, 'tối đa 5 cùng lúc: ' + max);
  assert.deepEqual(out, xs.map((x) => x * 2), 'giữ thứ tự');
  assert.deepEqual(await W.mapLimit([], 5, async () => 1), []);
});

test('W4: hộp thư đi: chỉ xếp hàng thao tác gửi lại an toàn; việc lỗi/quá hạn bỏ thân yêu cầu; quá hạn của mọi người trên máy', async () => {
  const core = await import('../web/src/lib/outbox-core.js');
  assert.equal(core.replaySafe('POST', null), false, 'POST không key: gửi lại có thể tạo bản trùng');
  assert.equal(core.replaySafe('POST', 'ack:1'), true);
  assert.equal(core.replaySafe('PUT', null), true);
  assert.equal(core.replaySafe('DELETE', null), true);
  assert.equal(core.expirePatch().body, null);
  assert.equal(core.applyOutcome({ attempts: 0 }, 'fail', 1).patch.body, null);
  const now = Date.now(), old = now - core.EXPIRE_MS - 1;
  const items = [
    { id: 1, userId: 1, clinic: 'A', status: 'pending', createdAt: old }, { id: 2, userId: 2, clinic: 'A', status: 'pending', createdAt: old },
    { id: 3, userId: 1, clinic: 'A', status: 'pending', createdAt: now }, { id: 4, userId: 2, clinic: 'A', status: 'failed', createdAt: old }];
  assert.deepEqual(core.expiredAll(items, now).map((x) => x.id), [1, 2], 'cả việc của người khác (máy dùng chung)');
});

// Máy chủ đẩy giả: đếm tin theo đường dẫn
async function pushServer() {
  const got = [];
  const srv = http.createServer((req, res) => { req.resume(); req.on('end', () => { got.push(req.url); res.writeHead(201).end(); }); });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  const device = (name) => {
    const e = crypto.createECDH('prime256v1'); e.generateKeys();
    return { name, count: () => got.filter((p) => p === '/' + name).length,
      body: { endpoint: `${base}/${name}`, keys: { p256dh: W.b64u(e.getPublicKey()), auth: W.b64u(crypto.randomBytes(16)) } } };
  };
  return { device, stop: () => { srv.close(); srv.closeAllConnections?.(); } };
}

test('W4: tin theo vai trò: nhân viên tác nghiệp chỉ nhận việc của CHI NHÁNH mình; quản lý theo phạm vi khu vực', async () => {
  const t = await start(), ps = await pushServer();
  try {
    t.db.run("INSERT INTO branches(id, code, name, region_id) VALUES (3, 'CN03', 'Chi nhánh 3', (SELECT region_id FROM branches WHERE id = 1))");   // cùng khu vực
    const n1 = await t.login('nurse'), n3 = await t.login('nurse'), mg = await t.login('manager');
    t.db.run('UPDATE users SET branch_id = 3 WHERE id = ?', n3.userId);
    const d1 = ps.device('n1'), d3 = ps.device('n3'), dm = ps.device('mg');
    for (const [c, d] of [[n1, d1], [n3, d3], [mg, dm]]) assert.equal((await c.post('/api/push/subscribe', d.body)).status, 200);
    const svc = t.app.ctx.services.push;
    assert.equal(await svc.toRoles(['nurse'], { kind: 'k1', title: 'Có bệnh nhân chờ', body: 'Có việc' }, { branchId: 3 }), 1);
    assert.equal(d3.count(), 1, 'điều dưỡng chi nhánh 3 nhận');
    assert.equal(d1.count(), 0, 'điều dưỡng chi nhánh 1 (cùng khu vực) KHÔNG nhận việc chi nhánh 3');
    assert.equal(await svc.toRoles(['manager'], { kind: 'k2', title: 'Có việc chờ duyệt', body: 'Có việc' }, { branchId: 3 }), 1);
    assert.equal(dm.count(), 1, 'quản lý chi nhánh 1 nhận việc chi nhánh 3 trong phạm vi khu vực');
    // endpoint viết khác (chữ hoa ở host không áp dụng cho 127.0.0.1: thử dạng chuẩn) vẫn là một đăng ký
    assert.equal(t.db.get('SELECT COUNT(*) AS n FROM push_subs WHERE user_id = ?', n1.userId).n, 1);
  } finally { ps.stop(); await t.stop(); }
});
