// Mã khôi phục khóa chủ (Đợt 10). Máy chủ cất một bản KHÓA CHỦ ĐÃ MÃ HÓA trong platform.db (bảng key_escrow, cùng thư mục dữ liệu),
// mở bằng mã khôi phục 32 ký tự do admin hệ thống giữ NGOÀI máy (in giấy, USB). Mất tệp khóa chủ thì chạy scripts/recover-key.js và nhập mã:
// máy cấp lại ĐÚNG khóa cũ, nên mọi dữ liệu đã mã hóa, mã băm SĐT / email, khóa thông báo đẩy suy ra từ khóa chủ vẫn dùng được.
// Máy chủ không giữ mã: người lấy được thư mục dữ liệu mà không có mã thì vẫn không mở được khóa.
//   newCode()                -> 'ABCD-EFGH-....' (8 nhóm 4 ký tự, Crockford base32, 160 bit ngẫu nhiên)
//   normCode(s)              -> 32 ký tự đã chuẩn hóa (bỏ dấu cách / gạch, chữ thường -> hoa, O -> 0, I / L -> 1) hoặc null
//   seal(kek, code)          -> 'r1.<salt>.<iv>.<tag>.<bản mã>'   (scrypt từ mã -> AES-256-GCM bọc khóa chủ)
//   open(blob, code)         -> Buffer 32 byte; sai mã: Error có .recovery = 'wrong_code'
//   fingerprint(kek)         -> 16 ký tự hex để biết bản cất giữ có khớp khóa đang dùng không (không suy ngược ra khóa)
const crypto = require('node:crypto');

const ALPHA = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const AAD = Buffer.from('bonedoc/kek-escrow/v1');
const SCRYPT = { N: 1 << 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

const err = (message, code) => Object.assign(new Error(message), { recovery: code });

function newCode() {
  let out = '', val = 0, bits = 0;
  for (const x of crypto.randomBytes(20)) {
    val = ((val << 8) | x) & 0xffff; bits += 8;
    while (bits >= 5) { out += ALPHA[(val >>> (bits - 5)) & 31]; bits -= 5; }
  }
  return out.match(/.{4}/g).join('-');
}

function normCode(s) {
  const t = String(s ?? '').toUpperCase().replace(/[\s-]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
  return t.length === 32 && [...t].every((c) => ALPHA.includes(c)) ? t : null;
}

const derive = (code32, salt) => crypto.scryptSync(code32, salt, 32, SCRYPT);

function seal(kek, code) {
  const c32 = normCode(code);
  if (!c32) throw err('Mã khôi phục không đúng dạng', 'bad_format');
  if (!Buffer.isBuffer(kek) || kek.length !== 32) throw err('Khóa chủ phải là 32 byte', 'bad_key');
  const salt = crypto.randomBytes(16), iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', derive(c32, salt), iv);
  c.setAAD(AAD);
  const ct = Buffer.concat([c.update(kek), c.final()]);
  return 'r1.' + [salt, iv, c.getAuthTag(), ct].map((b) => b.toString('base64')).join('.');
}

function open(blob, code) {
  const c32 = normCode(code);
  if (!c32) throw err('Mã khôi phục không đúng dạng: cần 32 ký tự (vd. ABCD-EFGH-...)', 'bad_format');
  const [v, salt, iv, tag, ct] = String(blob || '').split('.');
  if (v !== 'r1' || !salt || !iv || !tag || !ct) throw err('Bản cất giữ khóa trong máy không hợp lệ', 'bad_blob');
  const d = crypto.createDecipheriv('aes-256-gcm', derive(c32, Buffer.from(salt, 'base64')), Buffer.from(iv, 'base64'));
  d.setAAD(AAD); d.setAuthTag(Buffer.from(tag, 'base64'));
  let kek;
  try { kek = Buffer.concat([d.update(Buffer.from(ct, 'base64')), d.final()]); } catch { throw err('Mã khôi phục không đúng', 'wrong_code'); }
  if (kek.length !== 32) throw err('Bản cất giữ khóa trong máy không hợp lệ', 'bad_blob');
  return kek;
}

const fingerprint = (kek) => crypto.createHash('sha256')
  .update(Buffer.from(crypto.hkdfSync('sha256', kek, Buffer.alloc(0), 'bonedoc/kek-fingerprint/v1', 32))).digest('hex').slice(0, 16);

const TABLE = `CREATE TABLE IF NOT EXISTS key_escrow(id INTEGER PRIMARY KEY CHECK (id = 1), blob TEXT NOT NULL, fp TEXT NOT NULL,
  created_at TEXT NOT NULL, created_by TEXT)`;

module.exports = { newCode, normCode, seal, open, fingerprint, TABLE, ALPHA };
