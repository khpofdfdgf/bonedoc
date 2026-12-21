// WP: module phòng khám modules/push.js (đăng ký thiết bị, tin trung tính, bộ quét nguồn tin) với máy chủ đẩy giả 127.0.0.1.
// Máy chủ đẩy giả 127.0.0.1 chỉ được dùng khi bật rõ ràng (modules/push/webpush.js allowLocal)
process.env.PUSH_ALLOW_LOCAL = '1';
const { test } = require('node:test');
const assert = require('node:assert');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { start } = require('./helper');
const W = require('../modules/push/webpush');
const { loadSources } = require('../modules/push/loader');
const SAMPLE = require('./fixtures/push-source-sample');

// Máy chủ đẩy giả: ghi mọi yêu cầu; /gone/* trả 410, /busy/* trả 500, /bad/* trả 400, /vapid/* trả 403, còn lại 201.
async function pushServer() {
  const got = [];
  const srv = http.createServer((req, res) => {
    const chunks = []; req.on('data', (c) => chunks.push(c));
    req.on('end', () => { got.push({ path: req.url, headers: req.headers, body: Buffer.concat(chunks) }); res.writeHead(req.url.startsWith('/gone') ? 410 : req.url.startsWith('/busy') ? 500 : req.url.startsWith('/bad') ? 400 : req.url.startsWith('/vapid') ? 403 : 201).end(); });
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  const devices = new Map();
  // Thiết bị giả: có khóa p256dh/auth thật để giải mã tin
  const device = (name) => {
    const e = crypto.createECDH('prime256v1'); e.generateKeys();
    const auth = crypto.randomBytes(16);
    const d = { name, endpoint: `${base}/${name}`, priv: e.getPrivateKey(), pub: e.getPublicKey(), auth,
      body: { endpoint: `${base}/${name}`, keys: { p256dh: W.b64u(e.getPublicKey()), auth: W.b64u(auth) } },
      messages: () => got.filter((g) => g.path === '/' + name).map((g) => JSON.parse(W.decrypt(g.body, { privateKey: d.priv, publicKey: d.pub }, auth).toString('utf8'))) };
    devices.set(name, d);
    return d;
  };
  return { got, base, device, stop: () => { srv.close(); srv.closeAllConnections?.(); } };
}
const subscribe = async (c, d) => { const r = await c.post('/api/push/subscribe', d.body); assert.equal(r.status, 200, JSON.stringify(r.data)); };

test('WP: route đăng ký: khóa công khai, endpoint lạ bị chặn, chuyển chủ, hủy, cột mã hóa, audit', async () => {
  const t = await start();
  try {
    assert.equal((await t.client().get('/api/push/key')).status, 401, 'chưa đăng nhập');
    const a = await t.login('nurse'), b = await t.login('doctor');
    const k = await a.get('/api/push/key');
    assert.equal(k.status, 200);
    assert.equal(k.data.publicKey, W.vapidKeys().publicKeyB64);
    assert.equal(W.unb64u(k.data.publicKey).length, 65);
    const ps = await pushServer();
    try {
      const d = ps.device('ep-1');
      for (const endpoint of ['https://evil.example/x', 'http://169.254.169.254/latest', 'http://127.0.0.1/x', 'file:///etc/passwd', '', null, 5, 'http://localhost:1234/x'])
        assert.equal((await a.post('/api/push/subscribe', { endpoint, keys: d.body.keys })).status, 400, String(endpoint));
      assert.equal((await a.post('/api/push/subscribe', { endpoint: d.endpoint })).status, 400, 'thiếu keys');
      assert.equal((await a.post('/api/push/subscribe', { endpoint: d.endpoint, keys: { p256dh: 'abc', auth: d.body.keys.auth } })).status, 400);
      assert.equal((await a.post('/api/push/subscribe', { endpoint: d.endpoint, keys: { p256dh: W.b64u(Buffer.alloc(65, 4)), auth: d.body.keys.auth } })).status, 400, 'điểm ngoài đường cong');
      assert.equal((await a.post('/api/push/subscribe', { endpoint: d.endpoint, keys: { p256dh: d.body.keys.p256dh, auth: 'abc' } })).status, 400);
      assert.equal(t.db.get('SELECT COUNT(*) n FROM push_subs').n, 0);

      await subscribe(a, d);
      // cột mã hóa: không có endpoint/khóa dạng rõ trong CSDL
      const raw = JSON.stringify(t.db.all('SELECT * FROM push_subs'));
      assert.ok(!raw.includes(d.endpoint) && !raw.includes('ep-1') && !raw.includes(d.body.keys.p256dh) && !raw.includes(d.body.keys.auth), 'không lưu rõ');
      const row = t.db.get('SELECT * FROM push_subs');
      assert.equal(t.app.ctx.crypto.decrypt(row.endpoint_enc), d.endpoint);
      assert.equal(t.app.ctx.crypto.decrypt(row.p256dh_enc), d.body.keys.p256dh);
      assert.equal(t.app.ctx.crypto.decrypt(row.auth_enc), d.body.keys.auth);
      assert.equal(row.user_id, a.userId);
      assert.deepEqual((await a.post('/api/push/check', { endpoint: d.endpoint })).data, { known: true });
      assert.deepEqual((await b.post('/api/push/check', { endpoint: d.endpoint })).data, { known: false });
      assert.deepEqual((await a.post('/api/push/check', {})).data, { known: false });
      // đăng ký lại cùng người: không trùng dòng
      await subscribe(a, d);
      assert.equal(t.db.get('SELECT COUNT(*) n FROM push_subs').n, 1);
      // người khác đăng ký cùng thiết bị: chuyển chủ
      await subscribe(b, d);
      assert.equal(t.db.get('SELECT COUNT(*) n FROM push_subs').n, 1);
      assert.equal(t.db.get('SELECT user_id FROM push_subs').user_id, b.userId);
      assert.deepEqual((await a.post('/api/push/check', { endpoint: d.endpoint })).data, { known: false });
      // a hủy thiết bị của b: không xóa được
      await a.post('/api/push/unsubscribe', { endpoint: d.endpoint });
      assert.equal(t.db.get('SELECT COUNT(*) n FROM push_subs').n, 1);
      assert.equal((await b.post('/api/push/unsubscribe', { endpoint: d.endpoint })).status, 200);
      assert.equal(t.db.get('SELECT COUNT(*) n FROM push_subs').n, 0);
      const acts = t.db.all("SELECT action, detail FROM audit_log WHERE action LIKE 'push_%'").map((x) => x.action);
      for (const x of ['push_subscribe', 'push_transfer', 'push_unsubscribe']) assert.ok(acts.includes(x), x);
      assert.ok(!JSON.stringify(t.db.all("SELECT * FROM audit_log WHERE action LIKE 'push_%'")).includes('ep-1'), 'nhật ký không có endpoint');
      // tối đa 10 thiết bị mỗi người (giữ cái mới nhất)
      for (let i = 0; i < 12; i++) await subscribe(a, ps.device('many-' + i));
      assert.equal(t.db.get('SELECT COUNT(*) n FROM push_subs WHERE user_id = ?', a.userId).n, 10);
    } finally { ps.stop(); }
  } finally { await t.stop(); }
});

test('WP: gửi thử: máy chủ đẩy giả nhận tin đã mã hóa, giải mã được, TRUNG TÍNH; không có thiết bị -> 404; gửi dồn -> 429', async () => {
  const t = await start(), ps = await pushServer();
  try {
    const c = await t.login('doctor');
    assert.equal((await c.post('/api/push/test', {})).status, 404);
    const d = ps.device('me-1');
    await subscribe(c, d);
    const r = await c.post('/api/push/test', {});
    assert.equal(r.status, 200, JSON.stringify(r.data));
    assert.deepEqual(r.data, { ok: true, sent: 1 });
    assert.equal(ps.got.length, 1);
    const g = ps.got[0];
    assert.equal(g.headers['content-encoding'], 'aes128gcm');
    assert.equal(g.headers.urgency, 'normal');
    const claims = W.verifyVapid(/t=([^,]+)/.exec(g.headers.authorization)[1], W.vapidKeys().publicKey);
    assert.equal(claims.aud, ps.base);
    const msg = d.messages()[0];
    assert.deepEqual(Object.keys(msg).sort(), ['body', 'tag', 'title', 'url']);
    assert.equal(msg.url, '/m/#me');
    assert.equal(t.db.get('SELECT last_ok_at FROM push_subs').last_ok_at != null, true);
    assert.deepEqual(t.db.all('SELECT kind, status FROM push_log').map((x) => [x.kind, x.status]), [['test', 201]]);
    assert.equal((await c.post('/api/push/test', {})).status, 429);
    // không đưa nội dung vào log
    assert.ok(!JSON.stringify(t.db.all('SELECT * FROM push_log')).includes('Thông báo thử'));
  } finally { ps.stop(); await t.stop(); }
});

test('WP: ctx.services.push: toUsers/toRoles gửi đúng người; bỏ qua tài khoản khóa; ref lạ không thành đường dẫn; 410 xóa đăng ký; lỗi liên tiếp 5 lần thì tắt', async () => {
  const t = await start(), ps = await pushServer();
  try {
    t.db.run("INSERT INTO regions(id, code, name) VALUES (2, 'KV2', 'Khu vực 2')");
    t.db.run("INSERT INTO branches(id, code, name, region_id) VALUES (2, 'CN02', 'Chi nhánh 2', 2)");
    const svc = t.app.ctx.services.push;
    assert.equal(typeof svc.publicKey(), 'string');
    const n1 = await t.login('nurse'), n2 = await t.login('nurse'), dr = await t.login('doctor'), off = await t.login('nurse');
    const dn1 = ps.device('n1'), dn2 = ps.device('n2'), ddr = ps.device('dr'), doff = ps.device('off');
    await subscribe(n1, dn1); await subscribe(n2, dn2); await subscribe(dr, ddr); await subscribe(off, doff);
    t.db.run('UPDATE users SET active = 0 WHERE id = ?', off.userId);
    t.db.run('UPDATE users SET branch_id = 2 WHERE id = ?', n2.userId);   // n2 ở chi nhánh 2 (khu vực 2)

    assert.equal(await svc.toUsers([n1.userId, off.userId], { kind: 'critical', title: 'Kết quả nguy kịch', body: 'Có kết quả cần xem ngay', ref: '#bs_results', urgent: true }), 1);
    assert.equal(dn1.messages().length, 1); assert.equal(doff.messages().length, 0, 'tài khoản đã khóa');
    assert.deepEqual(dn1.messages()[0], { title: 'Kết quả nguy kịch', body: 'Có kết quả cần xem ngay', url: '/m/#bs_results', tag: 'critical' });
    assert.equal(ps.got.at(-1).headers.urgency, 'high');
    assert.equal(ps.got.at(-1).headers.topic, 'critical');
    assert.equal(await svc.toUsers([n1.userId], { kind: 'x', title: 'A', body: 'B', ref: 'javascript:alert(1)' }), 1);
    assert.equal(dn1.messages().at(-1).url, '/m/');
    assert.equal(await svc.toUsers([], { kind: 'x' }), 0);
    assert.equal(await svc.toUsers(['abc', -1, null], { kind: 'x' }), 0);

    // theo vai trò + phạm vi chi nhánh: chi nhánh 1 chỉ n1 (n2 ở khu vực khác), chi nhánh 2 thì n2 (và không n1)
    assert.equal(await svc.toRoles(['nurse'], { kind: 'role', title: 'T', body: 'B' }, { branchId: 1 }), 1);
    assert.equal(dn1.messages().filter((m) => m.tag === 'role').length, 1);
    assert.equal(dn2.messages().filter((m) => m.tag === 'role').length, 0);
    assert.equal(await svc.toRoles(['nurse'], { kind: 'role2', title: 'T', body: 'B' }, { branchId: 2 }), 1);
    assert.equal(dn2.messages().filter((m) => m.tag === 'role2').length, 1);
    assert.equal(await svc.toRoles(['nurse', 'doctor'], { kind: 'role3', title: 'T', body: 'B' }, { branchId: 1, except: [n1.userId] }), 1, 'doctor ở chi nhánh 1; loại n1');
    assert.equal(ddr.messages().filter((m) => m.tag === 'role3').length, 1);
    assert.equal(await svc.toRoles(['technician'], { kind: 'r', title: 'T', body: 'B' }), 0);
    assert.equal(await svc.toRoles([], { kind: 'r', title: 'T', body: 'B' }), 0);

    // 410: xóa đăng ký ngay; 400 (lỗi của chính đăng ký): đếm lỗi, đến lần thứ 5 thì tắt;
    // 500 và 403 (lỗi tạm thời / khóa VAPID của máy chủ): KHÔNG đếm, giữ đăng ký (sự cố dịch vụ không xóa hàng loạt thiết bị)
    const gone = await t.login('nurse'), bad = await t.login('nurse'), busy = await t.login('nurse'), vap = await t.login('nurse');
    await subscribe(gone, ps.device('gone-1')); await subscribe(bad, ps.device('bad-1')); await subscribe(busy, ps.device('busy-1')); await subscribe(vap, ps.device('vapid-1'));
    await svc.toUsers([gone.userId], { kind: 'x' });
    assert.equal(t.db.get('SELECT COUNT(*) n FROM push_subs WHERE user_id = ?', gone.userId).n, 0, '410 xóa đăng ký');
    for (let i = 1; i <= 4; i++) {
      await svc.toUsers([bad.userId], { kind: 'x' });
      assert.equal(t.db.get('SELECT fail_count FROM push_subs WHERE user_id = ?', bad.userId).fail_count, i);
    }
    await svc.toUsers([bad.userId], { kind: 'x' });
    assert.equal(t.db.get('SELECT COUNT(*) n FROM push_subs WHERE user_id = ?', bad.userId).n, 0, '400 liên tiếp 5 lần thì tắt');
    for (let i = 1; i <= 6; i++) { await svc.toUsers([busy.userId], { kind: 'x' }); await svc.toUsers([vap.userId], { kind: 'x' }); }
    assert.equal(t.db.get('SELECT fail_count FROM push_subs WHERE user_id = ?', busy.userId).fail_count, 0, '500 là lỗi tạm thời: giữ đăng ký');
    assert.equal(t.db.get('SELECT fail_count FROM push_subs WHERE user_id = ?', vap.userId).fail_count, 0, '403 (khóa VAPID): giữ đăng ký, chỉ cảnh báo');
  } finally { ps.stop(); await t.stop(); }
});

test('WP: bộ quét: nguồn mẫu -> đúng người, đúng chi nhánh, loại người gây ra việc, gộp tin theo quiet, không đẩy việc cũ', async () => {
  const t = await start(), ps = await pushServer();
  try {
    t.db.run("INSERT INTO regions(id, code, name) VALUES (2, 'KV2', 'Khu vực 2')");
    t.db.run("INSERT INTO branches(id, code, name, region_id) VALUES (2, 'CN02', 'Chi nhánh 2', 2)");
    t.db.exec('CREATE TABLE wp_sample_events(id INTEGER PRIMARY KEY, user_id INTEGER, role TEXT, branch_id INTEGER, except_id INTEGER)');
    const ev = (o) => t.db.run('INSERT INTO wp_sample_events(user_id, role, branch_id, except_id) VALUES (?,?,?,?)', o.user ?? null, o.role ?? null, o.branch ?? null, o.except ?? null).id;
    ev({ user: 1 });   // việc CŨ trước khi có bộ quét: không được đẩy
    const svc = t.app.ctx.services.push;
    svc._useSources(SAMPLE);
    const a = await t.login('nurse'), b = await t.login('nurse'), dr = await t.login('doctor'), off = await t.login('nurse');
    const da = ps.device('a'), db_ = ps.device('b'), ddr = ps.device('dr'), doff = ps.device('off');
    for (const [c, d] of [[a, da], [b, db_], [dr, ddr], [off, doff]]) await subscribe(c, d);
    t.db.run('UPDATE users SET branch_id = 2 WHERE id = ?', b.userId);
    t.db.run('UPDATE users SET active = 0 WHERE id = ?', off.userId);
    const T0 = Date.now() + 1000;
    const all = () => [da, db_, ddr, doff].map((d) => d.messages().length);

    await svc._tick(T0);   // lần đầu: đặt mốc, không đẩy việc cũ
    assert.deepEqual(all(), [0, 0, 0, 0]);
    assert.equal(t.db.get("SELECT mark FROM push_marks WHERE key = 'wp_sample'").mark, 1);

    ev({ user: a.userId });
    await svc._tick(T0 + 5e3);   // chưa tới 15 giây từ lần quét trước: bỏ qua
    assert.deepEqual(all(), [0, 0, 0, 0]);
    await svc._tick(T0 + 16e3);
    assert.deepEqual(all(), [1, 0, 0, 0], 'đúng người');
    assert.deepEqual(da.messages()[0], { title: 'Có việc mới', body: 'Có việc cần xem', url: '/m/#me', tag: 'sample' });
    assert.equal(ps.got.at(-1).headers.urgency, 'high');

    // gộp: 2 việc nữa trong thời gian yên lặng 60 giây -> một tin có số đếm, thay tin cũ bằng cùng tag
    ev({ user: a.userId }); ev({ user: a.userId });
    await svc._tick(T0 + 32e3);
    assert.deepEqual(all(), [1, 0, 0, 0], 'đang gộp');
    await svc._tick(T0 + 48e3);
    assert.deepEqual(all(), [1, 0, 0, 0]);
    await svc._tick(T0 + 80e3);
    assert.deepEqual(all(), [2, 0, 0, 0]);
    assert.equal(da.messages()[1].body, 'Có 2 việc cần xem');
    assert.equal(da.messages()[1].tag, 'sample');
    await svc._tick(T0 + 100e3);
    assert.deepEqual(all(), [2, 0, 0, 0], 'không gửi lặp');

    // theo vai trò + chi nhánh + loại người gây ra việc + tài khoản khóa
    ev({ role: 'nurse', branch: 1, except: a.userId });   // nurse ở chi nhánh 1 trừ a: không còn ai (b ở chi nhánh 2, off đã khóa)
    ev({ role: 'doctor', branch: 1 });
    ev({ role: 'nurse', branch: 2 });
    ev({ user: off.userId });
    await svc._tick(T0 + 120e3);
    assert.deepEqual(all(), [2, 1, 1, 0], 'b nhận việc chi nhánh 2; bác sĩ nhận việc chi nhánh 1; a bị loại; tài khoản khóa không nhận');
    assert.equal(db_.messages()[0].body, 'Có việc cần xem');

    // mốc cũ hơn 10 phút (máy chủ nghỉ): đặt lại, không đẩy việc cũ
    ev({ user: a.userId });
    await svc._tick(T0 + 120e3 + 11 * 60e3);
    assert.deepEqual(all(), [2, 1, 1, 0], 'việc cũ bỏ qua');
    ev({ user: a.userId });
    await svc._tick(T0 + 120e3 + 11 * 60e3 + 16e3);
    assert.deepEqual(all(), [3, 1, 1, 0], 'việc mới sau khi đặt lại vẫn đẩy');

    // chưa ai bật đẩy -> không quét (mốc không đổi)
    t.db.run('DELETE FROM push_subs');
    const before = t.db.get("SELECT mark, at FROM push_marks WHERE key = 'wp_sample'");
    ev({ user: a.userId });
    assert.equal(await svc._tick(T0 + 20 * 60e3), 0);
    assert.deepEqual(t.db.get("SELECT mark, at FROM push_marks WHERE key = 'wp_sample'"), before);
    // không lưu nội dung tin vào log
    assert.ok(t.db.all('SELECT * FROM push_log').every((x) => Object.keys(x).sort().join() === 'at,id,kind,status,user_id'));
  } finally { ps.stop(); await t.stop(); }
});

test('WP: bộ quét: bảng thiếu -> bỏ qua nguồn; nguồn lỗi không làm hỏng nguồn khác; CSDL lỗi -> êm', async () => {
  const t = await start(), ps = await pushServer();
  try {
    t.db.exec('CREATE TABLE wp_sample_events(id INTEGER PRIMARY KEY, user_id INTEGER, role TEXT, branch_id INTEGER, except_id INTEGER)');
    const svc = t.app.ctx.services.push;
    const bad = { key: 'wp_bad', tables: ['wp_sample_events'], start: () => 0, scan: () => { throw new Error('Nguyễn Văn A lỗi'); }, kind: 'bad', title: 'x', body: () => 'x' };
    const missing = { key: 'wp_missing', tables: ['khong_co_bang'], start: () => { throw new Error('không được gọi'); }, scan: () => [], kind: 'miss', title: 'x', body: () => 'x' };
    svc._useSources([bad, missing, ...SAMPLE]);
    const a = await t.login('nurse'), d = ps.device('a');
    await subscribe(a, d);
    const T0 = Date.now() + 1000;
    const errs = []; const orig = console.error; console.error = (...x) => errs.push(x.join(' '));
    try {
      await svc._tick(T0);
      t.db.run('INSERT INTO wp_sample_events(user_id) VALUES (?)', a.userId);
      await svc._tick(T0 + 16e3);
      await svc._tick(T0 + 32e3);
    } finally { console.error = orig; }
    assert.equal(d.messages().length, 1, 'nguồn mẫu vẫn chạy');
    assert.equal(t.db.get("SELECT COUNT(*) n FROM push_marks WHERE key = 'wp_missing'").n, 0);
    assert.equal(errs.filter((e) => e.includes('wp_bad')).length, 1, 'log một lần');
    assert.ok(!errs.join('\n').includes('Nguyễn'), 'log không chứa dữ liệu');
    // CSDL lỗi (bảng đăng ký bị xóa): không ném lỗi
    t.db.exec('DROP TABLE push_subs');
    assert.equal(await svc._tick(T0 + 5 * 60e3), 0);
  } finally { ps.stop(); await t.stop(); }
});

test('WP: nạp nguồn từ thư mục: kiểm hợp đồng, bỏ tệp lỗi/trùng key, every tối thiểu 15 giây', () => {
  const dir = fs.mkdtempSync(path.join(process.env.KIROCREW_SCRATCH || os.tmpdir(), 'wp-src-'));
  const ok = (key, extra = '') => `{ key: '${key}', tables: ['t'], ${extra} start: () => 0, scan: () => [], kind: 'k', title: 'T', body: () => 'B' }`;
  fs.writeFileSync(path.join(dir, 'a.js'), `module.exports = [${ok('a_one', 'every: 1,')}, ${ok('Bad Key')}, { key: 'a_nofn', tables: [], kind: 'k', title: 'T' }];`);
  fs.writeFileSync(path.join(dir, 'b.js'), `module.exports = ${ok('b_one', 'every: 90, quiet: 5,')};`);   // một nguồn không bọc mảng cũng nhận
  fs.writeFileSync(path.join(dir, 'c.js'), 'module.exports = [' + ok('a_one') + '];');   // trùng key
  fs.writeFileSync(path.join(dir, 'd.js'), 'throw new Error("tệp nửa chừng");');
  fs.writeFileSync(path.join(dir, 'e.txt'), 'bỏ qua');
  const { sources, errors } = loadSources(dir);
  assert.deepEqual(sources.map((s) => s.key), ['a_one', 'b_one']);
  assert.equal(sources[0].every, 15);
  assert.equal(sources[1].every, 90); assert.equal(sources[1].quiet, 5);
  assert.equal(errors.length, 4);
  assert.deepEqual(loadSources(path.join(dir, 'khong-co')), { sources: [], errors: [] });
  // thư mục thật của dự án nạp được (nguồn của nhóm khác nếu đã có phải đúng hợp đồng)
  const real = loadSources();
  assert.deepEqual(real.errors, [], 'nguồn trong modules/push/sources/ vi phạm hợp đồng: ' + JSON.stringify(real.errors));
  assert.deepEqual(SAMPLE.map((s) => s.key), ['wp_sample']);
});
