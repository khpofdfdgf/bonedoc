// Chữ ký mô phỏng báo cáo CĐHA (dùng chung cho CĐHA đối tác và CĐHA nội bộ). Khóa suy ra bằng HKDF-SHA256 từ khóa chủ
// (core/crypto.defaultKey()) như khóa VAPID: không có khóa dự phòng cố định. Chữ ký thật cần nhà cung cấp chữ ký số.
const crypto = require('node:crypto');
const C = require('../../core/crypto');

const HASH_VER = 2;   // 1 = chuỗi băm cũ (thiếu critical_note/partner/read_at/tệp); báo cáo đã ký trước đây giữ hash_ver NULL/1
const sigKey = () => Buffer.from(crypto.hkdfSync('sha256', C.defaultKey(), Buffer.alloc(0), 'bonedoc/imaging/mock-sig/v1', 32));
const mockSign = (hash) => 'MOCK-SIG-' + crypto.createHmac('sha256', sigKey()).update(hash).digest('hex').slice(0, 32).toUpperCase();
// Băm v2: JSON của mảng các trường (không nhập nhằng ký tự phân cách)
const hashV2 = (fields) => crypto.createHash('sha256').update(JSON.stringify(['imgsig2', ...fields])).digest('hex');

module.exports = { HASH_VER, mockSign, hashV2 };
