#!/usr/bin/env node
// Khôi phục bản sao lưu mã hóa (AES-256-GCM) do POST /api/adm/backups tạo.
// Dùng: CLINIC_BACKUP_KEY=<64 hex> node scripts/restore-backup.js <backup.enc> <đầu-ra.db> [--sha256 <mã băm>] [--force]
// Không ghi đè tệp đầu ra đang có (trừ khi --force). Không bao giờ ghi thẳng lên data/clinic.db đang chạy: khôi phục ra tệp mới,
// dừng dịch vụ, rồi thay tệp CSDL thủ công.
const fs = require('node:fs');
const crypto = require('node:crypto');

const MAGIC = Buffer.from('CLBK1\n');   // phải khớp modules/admin.js

function decryptBackup(buf, keyHex) {
  if (!/^[0-9a-fA-F]{64}$/.test(keyHex || '')) throw new Error('CLINIC_BACKUP_KEY phải gồm 64 ký tự hex');
  if (buf.length < MAGIC.length + 28 || !buf.subarray(0, MAGIC.length).equals(MAGIC)) throw new Error('Không phải tệp sao lưu hợp lệ (sai tiêu đề)');
  const o = MAGIC.length;
  const d = crypto.createDecipheriv('aes-256-gcm', Buffer.from(keyHex, 'hex'), buf.subarray(o, o + 12));
  d.setAAD(MAGIC); d.setAuthTag(buf.subarray(o + 12, o + 28));
  let plain;
  try { plain = Buffer.concat([d.update(buf.subarray(o + 28)), d.final()]); } catch { throw new Error('Giải mã thất bại: sai khóa hoặc tệp bị sửa/hỏng'); }
  if (plain.subarray(0, 15).toString('latin1') !== 'SQLite format 3') throw new Error('Dữ liệu giải mã không phải CSDL SQLite');
  return plain;
}

function main(argv, env) {
  const args = argv.filter(a => !a.startsWith('--') && argv[argv.indexOf(a) - 1] !== '--sha256');
  const shaIdx = argv.indexOf('--sha256'), sha = shaIdx >= 0 ? argv[shaIdx + 1] : null, force = argv.includes('--force');
  if (args.length !== 2) throw new Error('Cú pháp: node scripts/restore-backup.js <backup.enc> <đầu-ra.db> [--sha256 <mã băm>] [--force]');
  const [src, out] = args;
  const buf = fs.readFileSync(src);
  const actual = crypto.createHash('sha256').update(buf).digest('hex');
  if (sha && actual !== String(sha).toLowerCase()) throw new Error(`SHA-256 không khớp (tệp: ${actual}); từ chối khôi phục`);
  const plain = decryptBackup(buf, env.CLINIC_BACKUP_KEY);
  if (fs.existsSync(out) && !force) throw new Error(`Tệp đầu ra đã tồn tại: ${out} (dùng --force để ghi đè)`);
  fs.writeFileSync(out, plain, { mode: 0o600 });
  return { out, bytes: plain.length, sha256_of_backup: actual, sha_checked: !!sha };
}

if (require.main === module) {
  try {
    const r = main(process.argv.slice(2), process.env);
    console.log(`Đã khôi phục ${r.bytes} byte ra ${r.out}. SHA-256 bản sao lưu: ${r.sha256_of_backup}${r.sha_checked ? ' (khớp)' : ' (chưa đối chiếu: nên dùng --sha256)'}`);
  } catch (e) { console.error('Lỗi: ' + e.message); process.exit(1); }
}
module.exports = { decryptBackup, main };
