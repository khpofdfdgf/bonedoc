// WP: Web Push không thư viện (modules/push/webpush.js): véc-tơ RFC 8291, VAPID, chống SSRF, gửi tới máy chủ đẩy giả.
process.env.CLINIC_KEY = process.env.CLINIC_KEY || 'a'.repeat(64);
const { test } = require('node:test');
const assert = require('node:assert');
const crypto = require('node:crypto');
const http = require('node:http');
const W = require('../modules/push/webpush');

// RFC 8291 mục 5 + Phụ lục A
const RFC = {
  plain: 'When I grow up, I want to be a watermelon',
  auth: 'BTBZMqHH6r4Tts7J_aSIgg',
  uaPriv: 'q1dXpw3UpT5VOmu_cf_v6ih07Aems3njxI-JWgLcM94',
  uaPub: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
  asPriv: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw',
  asPub: 'BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8',
  salt: 'DGv6ra1nlYgDCS1FRnbzlw',
  body: 'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN',
};
const newSub = () => {
  const e = crypto.createECDH('prime256v1'); e.generateKeys();
  const auth = crypto.randomBytes(16);
  return { priv: e.getPrivateKey(), pub: e.getPublicKey(), auth, sub: { p256dh: W.b64u(e.getPublicKey()), auth: W.b64u(auth) } };
};

test('WP: mã hóa đúng véc-tơ mẫu RFC 8291 (từng byte) và giải mã lại được', () => {
  const body = W.encrypt(RFC.plain, { p256dh: RFC.uaPub, auth: RFC.auth }, { salt: W.unb64u(RFC.salt), asKeys: { privateKey: W.unb64u(RFC.asPriv) } });
  assert.equal(body.length, 144);   // 86 tiêu đề + 41 + 1 đệm + 16 thẻ (RFC ghi Content-Length 145: sai số đã biết của ví dụ)
  assert.equal(W.b64u(body), RFC.body);
  const plain = W.decrypt(Buffer.from(RFC.body, 'base64url'), { privateKey: W.unb64u(RFC.uaPriv), publicKey: W.unb64u(RFC.uaPub) }, RFC.auth);
  assert.equal(plain.toString('utf8'), RFC.plain);
  // khóa công khai của người gửi trong tiêu đề đúng như RFC
  assert.equal(W.b64u(body.subarray(21, 86)), RFC.asPub);
});

test('WP: mã hóa ngẫu nhiên khứ hồi, có đệm, từ chối khóa sai và nội dung quá dài', () => {
  const r = newSub();
  const m = JSON.stringify({ title: 'Có việc mới', body: 'Tiếng Việt có dấu ✓', url: '/m/#me', tag: 'x' });
  const a = W.encrypt(m, r.sub), b = W.encrypt(m, r.sub, { pad: 100 });
  assert.notDeepEqual(a, W.encrypt(m, r.sub), 'salt và khóa tạm khác nhau mỗi lần');
  assert.equal(W.decrypt(a, { privateKey: r.priv, publicKey: r.pub }, r.sub.auth).toString('utf8'), m);
  assert.equal(W.decrypt(b, { privateKey: r.priv, publicKey: r.pub }, r.sub.auth).toString('utf8'), m);
  assert.equal(b.length, a.length + 100);
  assert.throws(() => W.decrypt(a, { privateKey: r.priv, publicKey: r.pub }, W.b64u(crypto.randomBytes(16))));   // sai auth
  assert.throws(() => W.encrypt('x', { p256dh: W.b64u(Buffer.alloc(65, 4)), auth: r.sub.auth }), 'điểm không nằm trên đường cong');
  assert.throws(() => W.encrypt('x', { p256dh: 'abc', auth: r.sub.auth }));
  assert.throws(() => W.encrypt('x', { p256dh: r.sub.p256dh, auth: 'abc' }));
  assert.throws(() => W.encrypt('x'.repeat(W.MAX_PLAIN + 1), r.sub));
});

test('WP: khóa VAPID suy ra cố định từ khóa chủ, 65 byte; JWT ES256 kiểm chữ ký được, aud/exp/sub đúng', () => {
  const k = W.vapidKeys();
  assert.equal(k.publicKey.length, 65);
  assert.equal(k.publicKey[0], 4);
  assert.equal(W.vapidKeys().publicKeyB64, k.publicKeyB64, 'ổn định');
  const d = W.deriveVapidPrivate(Buffer.from('a'.repeat(64), 'hex'));
  assert.equal(W.vapidFromPrivate(d).publicKeyB64, k.publicKeyB64);
  assert.notEqual(W.vapidFromPrivate(W.deriveVapidPrivate(Buffer.from('b'.repeat(64), 'hex'))).publicKeyB64, k.publicKeyB64, 'khóa chủ khác -> khóa VAPID khác');
  const now = Date.UTC(2026, 11, 21, 12, 0, 0);
  const jwt = W.vapidJwt('https://fcm.googleapis.com', { now, subject: 'mailto:a@b.vn' });
  const [h] = jwt.split('.');
  assert.deepEqual(JSON.parse(W.unb64u(h).toString()), { typ: 'JWT', alg: 'ES256' });
  const p = W.verifyVapid(jwt, k.publicKey);
  assert.deepEqual(p, { aud: 'https://fcm.googleapis.com', exp: now / 1000 + 12 * 3600, sub: 'mailto:a@b.vn' });
  assert.equal(W.unb64u(jwt.split('.')[2]).length, 64, 'chữ ký ieee-p1363 64 byte');
  // sửa nội dung hoặc khóa khác -> không qua
  const [h2, p2, s2] = jwt.split('.');
  assert.equal(W.verifyVapid(`${h2}.${W.b64u(JSON.stringify({ aud: 'https://evil.example', exp: p.exp, sub: p.sub }))}.${s2}`, k.publicKey), null);
  const other = W.vapidFromPrivate(crypto.randomBytes(32));
  assert.equal(W.verifyVapid(jwt, other.publicKey), null);
  // exp không quá 12 giờ dù xin dài hơn
  assert.equal(W.verifyVapid(W.vapidJwt('https://x', { now, ttlSec: 999999 }), k.publicKey).exp, now / 1000 + 43200);
  assert.match(W.vapidHeader('https://fcm.googleapis.com/fcm/send/abc'), /^vapid t=[\w-]+\.[\w-]+\.[\w-]+, k=[\w-]{87}$/);
});

test('WP: PUSH_VAPID_PRIVATE đặt khóa riêng; giá trị sai bị từ chối', () => {
  const d = crypto.randomBytes(32);
  process.env.PUSH_VAPID_PRIVATE = W.b64u(d);
  try {
    assert.equal(W.vapidKeys().publicKeyB64, W.vapidFromPrivate(d).publicKeyB64);
    process.env.PUSH_VAPID_PRIVATE = W.b64u(Buffer.alloc(32));
    assert.throws(() => W.vapidKeys());
  } finally { delete process.env.PUSH_VAPID_PRIVATE; }
  assert.equal(W.vapidKeys().publicKey.length, 65);
});

test('WP: chống SSRF: chỉ https tới máy chủ đẩy đã biết; http 127.0.0.1 chỉ khi không chạy thật', () => {
  const ok = ['https://fcm.googleapis.com/fcm/send/abc', 'https://updates.push.services.mozilla.com/wpush/v2/abc', 'https://web.push.apple.com/QAbc',
    'https://wns2-pn1p.notify.windows.com/w/?token=x', 'https://fcm.googleapis.com:443/x'];
  for (const e of ok) assert.ok(W.checkEndpoint(e), e);
  const bad = ['http://fcm.googleapis.com/x', 'https://evil.example/x', 'https://fcm.googleapis.com.evil.example/x', 'https://evilfcm.googleapis.com/x', 'https://evil.com/fcm.googleapis.com',
    'https://user:pw@fcm.googleapis.com/x', 'https://fcm.googleapis.com:8443/x', 'https://127.0.0.1/x', 'https://localhost/x', 'https://169.254.169.254/latest', 'https://[::1]/x',
    'https://push.services.mozilla.com.evil.io/x', 'https://notify.windows.com.evil.io/x', 'ftp://fcm.googleapis.com/x', 'javascript:alert(1)', 'file:///etc/passwd', '', null, 42, 'https://fcm.googleapis.com/x y',
    'http://127.0.0.1:8080/x', 'http://localhost:8080/x', 'http://127.0.0.1/x', 'http://10.0.0.1:80/x', 'http://127.0.0.1.evil.io:80/x'];
  for (const e of bad) assert.equal(W.checkEndpoint(e), null, String(e));
  assert.ok(W.checkEndpoint('http://127.0.0.1:8080/x', { local: true }));
  assert.equal(W.checkEndpoint('http://localhost:8080/x', { local: true }), null);
  assert.equal(W.checkEndpoint('http://10.0.0.1:8080/x', { local: true }), null);
  assert.equal(W.checkEndpoint('http://127.0.0.1:8080/x', { local: false }), null);
});

test('WP: gửi tới máy chủ đẩy giả 127.0.0.1: tiêu đề đúng, giải mã được tin, 410 -> gone, endpoint lạ không gọi mạng', async () => {
  const r = newSub();
  const seen = [];
  const srv = http.createServer((req, res) => {
    const chunks = []; req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      seen.push({ url: req.url, headers: req.headers, body: Buffer.concat(chunks) });
      res.writeHead(req.url.startsWith('/gone') ? 410 : req.url.startsWith('/busy') ? 429 : 201).end();
    });
  });
  await new Promise((s) => srv.listen(0, '127.0.0.1', s));
  const base = `http://127.0.0.1:${srv.address().port}`;
  try {
    const msg = { title: 'Có việc mới', body: 'Bạn có thông báo mới', url: '/m/#me', tag: 'kind1' };
    const a = await W.send({ endpoint: base + '/ok/1', ...r.sub }, msg, { urgent: true, topic: 'kind1', ttl: 120, local: true });
    assert.deepEqual([a.status, a.ok, a.gone], [201, true, false]);
    const h = seen[0].headers;
    assert.equal(h['content-encoding'], 'aes128gcm');
    assert.equal(h.ttl, '120'); assert.equal(h.urgency, 'high'); assert.equal(h.topic, 'kind1');
    const m = /^vapid t=(\S+), k=(\S+)$/.exec(h.authorization);
    assert.ok(m, h.authorization);
    assert.equal(m[2], W.vapidKeys().publicKeyB64);
    const claims = W.verifyVapid(m[1], W.unb64u(m[2]));
    assert.equal(claims.aud, base);
    assert.ok(claims.exp - Date.now() / 1000 <= 12 * 3600 && claims.exp > Date.now() / 1000);
    assert.deepEqual(JSON.parse(W.decrypt(seen[0].body, { privateKey: r.priv, publicKey: r.pub }, r.sub.auth).toString('utf8')), msg);
    const g = await W.send({ endpoint: base + '/gone/1', ...r.sub }, msg, { local: true });
    assert.deepEqual([g.status, g.ok, g.gone], [410, false, true]);
    const b = await W.send({ endpoint: base + '/busy/1', ...r.sub }, msg, { local: true });
    assert.deepEqual([b.status, b.ok, b.gone], [429, false, false]);
    const n = seen.length;
    const x = await W.send({ endpoint: 'https://evil.example/x', ...r.sub }, msg, { local: true });
    const y = await W.send({ endpoint: 'http://127.0.0.1:9/x', ...r.sub }, msg, { local: false });
    assert.equal(x.status, 0); assert.equal(y.status, 0);
    assert.equal(seen.length, n);
    const dead = await W.send({ endpoint: 'http://127.0.0.1:1/x', ...r.sub }, msg, { local: true, timeoutMs: 2000 });
    assert.deepEqual([dead.status, dead.ok, dead.gone], [0, false, false]);
  } finally { srv.close(); srv.closeAllConnections?.(); }
});

