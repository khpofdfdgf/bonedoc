// Xác thực 2 lớp TOTP (RFC 6238, tương thích Google Authenticator / Microsoft Authenticator) và mã dự phòng.
const crypto = require('node:crypto');

const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
function base32Encode(buf) {
  let bits = 0, value = 0, out = '';
  for (const b of buf) { value = (value << 8) | b; bits += 8; while (bits >= 5) { out += B32[(value >>> (bits - 5)) & 31]; bits -= 5; } }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
}
function base32Decode(s) {
  const clean = String(s || '').toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0, value = 0; const out = [];
  for (const ch of clean) { value = (value << 5) | B32.indexOf(ch); bits += 5; if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8; } }
  return Buffer.from(out);
}
const newSecret = () => base32Encode(crypto.randomBytes(20));

function hotp(secret, counter) {
  const buf = Buffer.alloc(8); buf.writeBigUInt64BE(BigInt(counter));
  const h = crypto.createHmac('sha1', base32Decode(secret)).update(buf).digest();
  const o = h[h.length - 1] & 15;
  return String(((h.readUInt32BE(o) & 0x7fffffff) % 1e6)).padStart(6, '0');
}
const STEP = 30;
const totp = (secret, at = Date.now()) => hotp(secret, Math.floor(at / 1000 / STEP));
// Chấp nhận lệch ±1 bước (30 giây). Trả về bước khớp (để chống dùng lại cùng một mã) hoặc null.
function verifyTotp(secret, code, at = Date.now(), window = 1) {
  const c = String(code || '').replace(/\s/g, '');
  if (!/^\d{6}$/.test(c) || !secret) return null;
  const now = Math.floor(at / 1000 / STEP);
  for (let w = -window; w <= window; w++) {
    const a = Buffer.from(hotp(secret, now + w)), b = Buffer.from(c);
    if (crypto.timingSafeEqual(a, b)) return now + w;
  }
  return null;
}
const otpauthUri = (secret, account, issuer = 'Phong kham') =>
  `otpauth://totp/${encodeURIComponent(issuer)}:${encodeURIComponent(account)}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=${STEP}`;

// Mã dự phòng: 10 mã 10 ký tự, chỉ lưu băm, mỗi mã dùng một lần.
const sha = (s) => crypto.createHash('sha256').update(String(s).toUpperCase().replace(/[^A-Z0-9]/g, '')).digest('hex');
function newBackupCodes(n = 10) {
  const codes = Array.from({ length: n }, () => base32Encode(crypto.randomBytes(7)).slice(0, 10).replace(/(.{5})/, '$1-'));
  return { codes, hashes: codes.map(sha) };
}
// Trả về danh sách băm còn lại nếu mã đúng, null nếu sai.
function useBackupCode(hashesJson, code) {
  let list; try { list = JSON.parse(hashesJson || '[]'); } catch { list = []; }
  const h = sha(code), i = list.indexOf(h);
  if (i < 0) return null;
  list.splice(i, 1); return JSON.stringify(list);
}

module.exports = { newSecret, totp, verifyTotp, otpauthUri, newBackupCodes, useBackupCode, base32Encode, base32Decode };
