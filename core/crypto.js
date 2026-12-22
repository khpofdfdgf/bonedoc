// Mã hóa dữ liệu nhạy cảm bằng AES-256-GCM, băm có khóa, mật khẩu (scrypt).
//
// KHÓA:
// - Khóa chủ (KEK): biến môi trường CLINIC_KEY (64 hex) hoặc tệp CLINIC_KEY_FILE / ~/.clinic/secret.key (tự tạo lần đầu).
//   Khi chạy thật (NODE_ENV=production) bắt buộc CLINIC_KEY hoặc CLINIC_KEY_FILE.
// - Nhiều phòng khám: mỗi phòng khám một khóa dữ liệu (DEK) riêng, được bọc bằng khóa chủ (wrapKey/unwrapKey) và lưu ở
//   data/platform.db. Mỗi yêu cầu HTTP của một phòng khám chạy trong runWithKey(DEK, ...): mọi hàm ở đây tự dùng đúng khóa.
// MẤT KHÓA CHỦ = MẤT DỮ LIỆU ĐÃ MÃ HÓA: sao lưu khóa riêng, tách khỏi bản sao lưu CSDL.
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { AsyncLocalStorage } = require('node:async_hooks');

const als = new AsyncLocalStorage();
let KEK, KEK_SRC = null;
function defaultKey() {
  if (KEK) return KEK;
  if (process.env.CLINIC_KEY) { KEK = Buffer.from(process.env.CLINIC_KEY, 'hex'); KEK_SRC = 'CLINIC_KEY'; }
  else {
    if (process.env.NODE_ENV === 'production' && !process.env.CLINIC_KEY_FILE) throw new Error('Chạy thật cần CLINIC_KEY hoặc CLINIC_KEY_FILE');
    const f = process.env.CLINIC_KEY_FILE || path.join(os.homedir(), '.clinic', 'secret.key');
    if (!fs.existsSync(f)) {
      fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, crypto.randomBytes(32).toString('hex'), { mode: 0o600 });
      // Báo rõ: tệp khóa bị xóa / đổi thư mục nhà thì máy tạo khóa MỚI, dữ liệu cũ không mở được (core/platform.js kiểm và dừng).
      console.warn(`[khóa] Chưa có tệp khóa chủ nên đã tạo khóa MỚI: ${f}. Sao lưu tệp này ở nơi riêng: mất tệp là mất dữ liệu đã mã hóa.`);
    }
    KEK = Buffer.from(fs.readFileSync(f, 'utf8').trim(), 'hex'); KEK_SRC = f;
  }
  if (KEK.length !== 32) throw new Error('CLINIC_KEY phải là 32 byte (64 hex)');
  return KEK;
}
// Nguồn khóa chủ đang dùng: 'CLINIC_KEY' hoặc đường dẫn tệp khóa (để báo lỗi, trang Cấu hình hệ thống). Không trả giá trị khóa.
const keySource = () => { defaultKey(); return KEK_SRC; };
// Khóa đang dùng: khóa của phòng khám trong ngữ cảnh yêu cầu hiện tại, nếu không có thì khóa chủ (chế độ một phòng khám).
const currentKey = () => als.getStore()?.key || defaultKey();
const runWithKey = (key, fn) => (key ? als.run({ key }, fn) : fn());

const FIELD_PREFIX = 'enc1:';
const isEncField = (v) => typeof v === 'string' && v.startsWith(FIELD_PREFIX);
// Chuẩn hóa SĐT để tìm chính xác: chỉ giữ chữ số, 84xxxxxxxxx -> 0xxxxxxxxx.
const normPhone = (s) => { const d = String(s ?? '').replace(/\D/g, ''); return d.startsWith('84') && d.length >= 11 ? '0' + d.slice(2) : d; };

function make(getKey) {
  function encrypt(text) {
    if (text == null || text === '') return null;
    const iv = crypto.randomBytes(12);
    const c = crypto.createCipheriv('aes-256-gcm', getKey(), iv);
    const enc = Buffer.concat([c.update(String(text), 'utf8'), c.final()]);
    return [iv, c.getAuthTag(), enc].map(b => b.toString('base64')).join('.');
  }
  function decrypt(blob) {
    if (!blob) return null;
    const [iv, tag, enc] = blob.split('.').map(s => Buffer.from(s, 'base64'));
    const d = crypto.createDecipheriv('aes-256-gcm', getKey(), iv);
    d.setAuthTag(tag);
    return Buffer.concat([d.update(enc), d.final()]).toString('utf8');
  }
  // Mã hóa TỪNG CỘT (SĐT, dị ứng, bệnh sử...): có tiền tố để tầng CSDL tự nhận ra và tự giải mã khi đọc.
  const encField = (v) => (v == null || v === '' || isEncField(v)) ? v : FIELD_PREFIX + encrypt(String(v));
  const decField = (v) => isEncField(v) ? decrypt(v.slice(FIELD_PREFIX.length)) : v;
  // Băm có khóa của SĐT (đã chuẩn hóa) để tìm kiếm khi SĐT đã mã hóa.
  const phoneHash = (v) => { const p = normPhone(decField(v)); return p ? crypto.createHmac('sha256', getKey()).update('phone:' + p).digest('hex') : null; };
  // Băm có khóa của email (bỏ khoảng trắng, chữ thường) để tìm khi email đã mã hóa (Đợt 9: users.email).
  const emailHash = (v) => { const e = String(decField(v) ?? '').trim().toLowerCase(); return e ? crypto.createHmac('sha256', getKey()).update('email:' + e).digest('hex') : null; };
  // Băm có khóa để tìm trùng mà không lưu số gốc.
  const blindHash = (text) => text ? crypto.createHmac('sha256', getKey()).update(String(text).trim()).digest('hex') : null;
  // Mã hóa dữ liệu NHỊ PHÂN (ảnh DICOM, PDF...) để lưu vào cột BLOB: 'B1' + iv(12) + tag(16) + bản mã. Không phình như base64.
  function encryptBuffer(buf) {
    const iv = crypto.randomBytes(12);
    const c = crypto.createCipheriv('aes-256-gcm', getKey(), iv);
    const enc = Buffer.concat([c.update(buf), c.final()]);
    return Buffer.concat([BUF_MAGIC, iv, c.getAuthTag(), enc]);
  }
  function decryptBuffer(blob) {
    const b = Buffer.isBuffer(blob) ? blob : Buffer.from(blob);
    if (b.length < 30 || !b.subarray(0, 2).equals(BUF_MAGIC)) throw new Error('Dữ liệu mã hóa nhị phân không hợp lệ');
    const d = crypto.createDecipheriv('aes-256-gcm', getKey(), b.subarray(2, 14));
    d.setAuthTag(b.subarray(14, 30));
    return Buffer.concat([d.update(b.subarray(30)), d.final()]);
  }
  return { encrypt, decrypt, encField, decField, phoneHash, emailHash, blindHash, encryptBuffer, decryptBuffer };
}
const BUF_MAGIC = Buffer.from('B1', 'latin1');

// Bọc / mở khóa dữ liệu của phòng khám bằng khóa chủ.
function wrapKey(dek, kek = defaultKey()) {
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', kek, iv);
  const enc = Buffer.concat([c.update(dek), c.final()]);
  return 'w1.' + [iv, c.getAuthTag(), enc].map(b => b.toString('base64')).join('.');
}
function unwrapKey(blob, kek = defaultKey()) {
  const [v, iv, tag, enc] = String(blob).split('.');
  if (v !== 'w1') throw new Error('Định dạng khóa bọc không hợp lệ');
  const d = crypto.createDecipheriv('aes-256-gcm', kek, Buffer.from(iv, 'base64'));
  d.setAuthTag(Buffer.from(tag, 'base64'));
  const k = Buffer.concat([d.update(Buffer.from(enc, 'base64')), d.final()]);
  if (k.length !== 32) throw new Error('Khóa dữ liệu phải là 32 byte');
  return k;
}
const newKey = () => crypto.randomBytes(32);

// Che bớt: 0123456789 -> ******6789
const mask = (s, keep = 4) => s ? '*'.repeat(Math.max(0, s.length - keep)) + s.slice(-keep) : s;

// Mật khẩu: scrypt.
function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  return 'scrypt$' + salt.toString('base64') + '$' + crypto.scryptSync(pw, salt, 64).toString('base64');
}
function verifyPassword(pw, stored) {
  const [alg, salt, hash] = String(stored).split('$');
  if (alg !== 'scrypt') return false;
  const h = crypto.scryptSync(pw, Buffer.from(salt, 'base64'), 64);
  return crypto.timingSafeEqual(h, Buffer.from(hash, 'base64'));
}
const randomToken = () => crypto.randomBytes(32).toString('base64url');
const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');

const common = { normPhone, FIELD_PREFIX, isEncField, mask, hashPassword, verifyPassword, randomToken, sha256,
  runWithKey, currentKey, defaultKey, keySource, wrapKey, unwrapKey, newKey, als };
// Bộ hàm gắn cố định với một khóa (dùng cho kết nối CSDL của một phòng khám).
const forKey = (key) => {
  if (!Buffer.isBuffer(key) || key.length !== 32) throw new Error('Khóa phải là Buffer 32 byte');
  return { ...common, ...make(() => key), key };
};

module.exports = { ...common, ...make(currentKey), forKey };
