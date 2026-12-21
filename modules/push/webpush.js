// Web Push không thư viện (RFC 8030 gửi, RFC 8291 + RFC 8188 mã hóa aes128gcm, RFC 8292 VAPID ES256).
// Hàm thuần: dùng chung cho module phòng khám (modules/push.js) và nền tảng (platform/modules/patient_push.js). Không giữ dữ liệu của phòng khám nào.
// Chỉ dùng node:crypto, node:https, node:http.
const crypto = require('node:crypto');
const https = require('node:https');
const http = require('node:http');

const b64u = (buf) => Buffer.from(buf).toString('base64url');
const unb64u = (s) => Buffer.from(String(s ?? ''), 'base64url');
const CURVE = 'prime256v1';
// Bậc của nhóm điểm P-256 (n): khóa riêng hợp lệ khi 0 < d < n.
const ORDER = BigInt('0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551');

// ---------- VAPID ----------
// Khóa riêng: env PUSH_VAPID_PRIVATE (base64url 32 byte) nếu có; không có thì SUY RA cố định bằng HKDF-SHA256 từ khóa chủ
// (core/crypto.defaultKey()), không lưu ra đĩa: mọi phòng khám và nền tảng ra cùng một khóa (một đăng ký đẩy cho mỗi máy).
// Đổi khóa chủ hoặc PUSH_VAPID_PRIVATE thì mọi đăng ký đẩy cũ mất hiệu lực (máy phải bật lại thông báo).
function privateOk(d) { const n = BigInt('0x' + d.toString('hex')); return d.length === 32 && n > 0n && n < ORDER; }
function deriveVapidPrivate(master) {
  for (let i = 0; i < 16; i++) {
    const d = Buffer.from(crypto.hkdfSync('sha256', master, Buffer.alloc(0), `bonedoc/web-push/vapid/v1/${i}`, 32));
    if (privateOk(d)) return d;
  }
  throw new Error('Không suy ra được khóa VAPID');
}
function vapidFromPrivate(d) {
  if (!privateOk(d)) throw new Error('Khóa VAPID riêng không hợp lệ (cần 32 byte, 0 < d < n)');
  const ecdh = crypto.createECDH(CURVE); ecdh.setPrivateKey(d);
  const pub = ecdh.getPublicKey();   // 65 byte không nén
  const key = crypto.createPrivateKey({ key: { kty: 'EC', crv: 'P-256', d: b64u(d), x: b64u(pub.subarray(1, 33)), y: b64u(pub.subarray(33, 65)) }, format: 'jwk' });
  return { privateKey: key, publicKey: pub, publicKeyB64: b64u(pub) };
}
let cached = null;
function vapidKeys() {
  const env = process.env.PUSH_VAPID_PRIVATE;
  const src = env ? 'env:' + env : 'master';
  if (cached && cached.src === src && (env || cached.master === require('../../core/crypto').defaultKey().toString('hex'))) return cached.keys;
  const master = env ? null : require('../../core/crypto').defaultKey();
  const keys = vapidFromPrivate(env ? unb64u(env) : deriveVapidPrivate(master));
  cached = { src, keys, master: master ? master.toString('hex') : null };
  return keys;
}
const vapidSubject = () => process.env.PUSH_SUBJECT || 'mailto:admin@example.invalid';   // chạy thật: đặt PUSH_SUBJECT = email thật của quản trị

// JWT ES256: aud = origin của endpoint, exp <= 12 giờ (RFC 8292 mục 2).
function vapidJwt(aud, { keys = vapidKeys(), subject = vapidSubject(), now = Date.now(), ttlSec = 12 * 3600 } = {}) {
  const exp = Math.floor(now / 1000) + Math.min(ttlSec, 12 * 3600);
  const head = b64u(JSON.stringify({ typ: 'JWT', alg: 'ES256' }));
  const body = b64u(JSON.stringify({ aud, exp, sub: subject }));
  const sig = crypto.sign('sha256', Buffer.from(head + '.' + body), { key: keys.privateKey, dsaEncoding: 'ieee-p1363' });
  return head + '.' + body + '.' + b64u(sig);
}
const vapidHeader = (endpoint, o = {}) => {
  const keys = o.keys || vapidKeys();
  return `vapid t=${vapidJwt(new URL(endpoint).origin, { ...o, keys })}, k=${keys.publicKeyB64}`;
};
// Kiểm chữ ký JWT bằng khóa công khai (65 byte) -> payload | null. Dùng trong kiểm thử và máy chủ đẩy giả.
function verifyVapid(jwt, publicKey) {
  const [h, p, s] = String(jwt).split('.');
  if (!h || !p || !s) return null;
  const pub = Buffer.from(publicKey);
  const key = crypto.createPublicKey({ key: { kty: 'EC', crv: 'P-256', x: b64u(pub.subarray(1, 33)), y: b64u(pub.subarray(33, 65)) }, format: 'jwk' });
  const ok = crypto.verify('sha256', Buffer.from(h + '.' + p), { key, dsaEncoding: 'ieee-p1363' }, unb64u(s));
  if (!ok) return null;
  try { return JSON.parse(unb64u(p).toString('utf8')); } catch { return null; }
}

// ---------- Mã hóa nội dung (RFC 8291 + RFC 8188, aes128gcm, một bản ghi) ----------
const hkdf = (ikm, salt, info, len) => Buffer.from(crypto.hkdfSync('sha256', ikm, salt, info, len));
const MAX_PLAIN = 3993;   // 4096 - 86 (tiêu đề) - 1 (đệm tối thiểu) - 16 (thẻ GCM)
// sub: { p256dh (b64u, 65 byte), auth (b64u, 16 byte) }; o: { salt, asKeys: { privateKey, publicKey } (chỉ cho kiểm thử), pad: số byte 0 đệm thêm }
function encrypt(plaintext, sub, o = {}) {
  const uaPub = unb64u(sub.p256dh), auth = unb64u(sub.auth);
  if (uaPub.length !== 65 || uaPub[0] !== 4) throw new Error('p256dh không hợp lệ');
  if (auth.length !== 16) throw new Error('auth không hợp lệ');
  const msg = Buffer.isBuffer(plaintext) ? plaintext : Buffer.from(String(plaintext), 'utf8');
  const pad = Math.max(0, o.pad | 0);
  if (msg.length + pad > MAX_PLAIN) throw new Error('Nội dung đẩy quá dài');
  const salt = o.salt ? Buffer.from(o.salt) : crypto.randomBytes(16);
  const as = crypto.createECDH(CURVE);
  if (o.asKeys) as.setPrivateKey(o.asKeys.privateKey); else as.generateKeys();
  const asPub = as.getPublicKey();
  const secret = as.computeSecret(uaPub);   // ném lỗi nếu điểm không nằm trên đường cong
  const keyInfo = Buffer.concat([Buffer.from('WebPush: info\0'), uaPub, asPub]);
  const ikm = hkdf(secret, auth, keyInfo, 32);
  const cek = hkdf(ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16);
  const nonce = hkdf(ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12);
  const rs = 4096;
  const c = crypto.createCipheriv('aes-128-gcm', cek, nonce);
  const body = Buffer.concat([c.update(Buffer.concat([msg, Buffer.from([2]), Buffer.alloc(pad)])), c.final(), c.getAuthTag()]);
  const head = Buffer.alloc(21); salt.copy(head, 0); head.writeUInt32BE(rs, 16); head[20] = asPub.length;
  return Buffer.concat([head, asPub, body]);
}
// Giải mã (phía trình duyệt/máy chủ đẩy giả trong kiểm thử): ua = { privateKey (32 byte), publicKey (65 byte) }, auth (b64u hoặc Buffer)
function decrypt(body, ua, authSecret) {
  const b = Buffer.from(body), auth = Buffer.isBuffer(authSecret) ? authSecret : unb64u(authSecret);
  if (b.length < 21 + 65 + 17) throw new Error('Thân yêu cầu quá ngắn');
  const salt = b.subarray(0, 16), idlen = b[20], asPub = b.subarray(21, 21 + idlen), data = b.subarray(21 + idlen);
  const ecdh = crypto.createECDH(CURVE); ecdh.setPrivateKey(Buffer.from(ua.privateKey));
  const secret = ecdh.computeSecret(asPub);
  const uaPub = Buffer.from(ua.publicKey);
  const ikm = hkdf(secret, auth, Buffer.concat([Buffer.from('WebPush: info\0'), uaPub, asPub]), 32);
  const cek = hkdf(ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16);
  const nonce = hkdf(ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12);
  const d = crypto.createDecipheriv('aes-128-gcm', cek, nonce);
  d.setAuthTag(data.subarray(data.length - 16));
  const plain = Buffer.concat([d.update(data.subarray(0, data.length - 16)), d.final()]);
  let i = plain.length - 1;
  while (i >= 0 && plain[i] === 0) i--;
  if (i < 0 || plain[i] !== 2) throw new Error('Bản ghi thiếu dấu kết thúc');
  return plain.subarray(0, i);
}

// ---------- Chống SSRF: chỉ gửi tới máy chủ đẩy đã biết ----------
const HOST_OK = [/^fcm\.googleapis\.com$/, /^([a-z0-9-]+\.)+push\.services\.mozilla\.com$/, /^web\.push\.apple\.com$/, /^([a-z0-9-]+\.)+notify\.windows\.com$/];
// Trả URL nếu hợp lệ, ngược lại null. local = true (khi không chạy thật, kiểm thử): thêm http://127.0.0.1:<cổng>.
function checkEndpoint(endpoint, { local = false } = {}) {
  if (typeof endpoint !== 'string' || endpoint.length < 12 || endpoint.length > 2048 || /[\s\0]/.test(endpoint)) return null;
  let u; try { u = new URL(endpoint); } catch { return null; }
  if (u.username || u.password || u.hash) return null;
  if (u.protocol === 'https:') {
    if (u.port && u.port !== '443') return null;
    return HOST_OK.some((re) => re.test(u.hostname)) ? u : null;
  }
  if (local && u.protocol === 'http:' && u.hostname === '127.0.0.1' && /^\d{2,5}$/.test(u.port)) return u;
  return null;
}
const isProd = () => process.env.NODE_ENV === 'production' || !!process.env.HTTPS;
// Máy chủ đẩy giả http://127.0.0.1 chỉ khi bật RÕ RÀNG (kiểm thử đặt PUSH_ALLOW_LOCAL=1) và không chạy thật:
// triển khai thật quên đặt NODE_ENV cũng không mở đường cho máy chủ POST tới cổng nội bộ.
const allowLocal = () => process.env.PUSH_ALLOW_LOCAL === '1' && !isProd();
// Dạng chuẩn của endpoint (dùng để băm tra cứu và lưu): cùng một địa chỉ viết khác nhau ra cùng một khóa. Không hợp lệ -> null.
const canonEndpoint = (endpoint, o = {}) => checkEndpoint(endpoint, { local: o.local ?? allowLocal() })?.href ?? null;
// Lỗi do CHÍNH thiết bị/đăng ký (đếm vào lần hỏng): 4xx trừ 401/403 (khóa VAPID hoặc cấu hình máy chủ) và 429 (giới hạn tần suất).
// Mất mạng (status 0) và 5xx là lỗi tạm thời: không đếm, để sự cố mạng/dịch vụ không xóa hàng loạt đăng ký.
const deviceFault = (res) => res.status >= 400 && res.status < 500 && res.status !== 401 && res.status !== 403 && res.status !== 429;
// Chạy fn trên từng phần tử, tối đa `limit` việc cùng lúc (không mở hàng nghìn kết nối một lúc). -> mảng kết quả theo thứ tự.
async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let i = 0;
  const worker = async () => { while (i < items.length) { const k = i++; out[k] = await fn(items[k], k); } };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

// ---------- Gửi ----------
// msg: { title, body, url, tag } (JSON nhỏ, TRUNG TÍNH). o: { ttl (giây), urgent, topic, local, keys, subject, timeoutMs, salt, asKeys }
// -> { status, ok, gone } ; status 0 = lỗi mạng/endpoint không hợp lệ.
function send(sub, msg, o = {}) {
  return new Promise((resolve) => {
    const done = (r) => resolve(r);
    let u;
    try {
      u = checkEndpoint(sub.endpoint, { local: o.local ?? allowLocal() });
      if (!u) return done({ status: 0, ok: false, gone: false, error: 'endpoint không hợp lệ' });
      const payload = JSON.stringify({ title: msg.title, body: msg.body, url: msg.url, tag: msg.tag });
      const body = encrypt(payload, sub, o);
      const headers = { 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', 'Content-Length': body.length,
        TTL: String(Math.max(0, Math.min(Number(o.ttl ?? 3600) | 0, 86400 * 7))), Urgency: o.urgent ? 'high' : 'normal',
        Authorization: vapidHeader(u.href, o) };
      const topic = String(o.topic || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 32);
      if (topic) headers.Topic = topic;
      const lib = u.protocol === 'https:' ? https : http;
      const req = lib.request(u, { method: 'POST', headers, timeout: o.timeoutMs ?? 10000 }, (res) => {
        res.resume();
        res.on('end', () => done({ status: res.statusCode, ok: res.statusCode === 201 || res.statusCode === 202, gone: res.statusCode === 404 || res.statusCode === 410 }));
        res.on('error', () => done({ status: 0, ok: false, gone: false, error: 'lỗi mạng' }));
      });
      req.on('timeout', () => req.destroy(new Error('quá thời gian')));
      req.on('error', () => done({ status: 0, ok: false, gone: false, error: 'lỗi mạng' }));
      req.end(body);
    } catch (e) { done({ status: 0, ok: false, gone: false, error: e.message }); }
  });
}

// Khóa đăng ký từ trình duyệt: p256dh 65 byte không nén và nằm trên đường cong, auth 16 byte.
function validKeys(k) {
  try {
    const p = unb64u(k?.p256dh), a = unb64u(k?.auth);
    if (p.length !== 65 || p[0] !== 4 || a.length !== 16) return false;
    const e = crypto.createECDH(CURVE); e.generateKeys(); e.computeSecret(p);
    return true;
  } catch { return false; }
}

module.exports = { validKeys, b64u, unb64u, vapidKeys, vapidFromPrivate, deriveVapidPrivate, vapidJwt, vapidHeader, verifyVapid, vapidSubject, encrypt, decrypt, checkEndpoint, send, isProd,
  allowLocal, canonEndpoint, deviceFault, mapLimit, MAX_PLAIN };
