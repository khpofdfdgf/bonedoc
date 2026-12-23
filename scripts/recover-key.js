#!/usr/bin/env node
// Cấp lại khóa chủ khi tệp khóa bị mất / bị thay (máy chủ dừng, báo "Khóa chủ không khớp dữ liệu"), bằng mã khôi phục
// tạo ở /platform > Cấu hình hệ thống (core/keyrecovery.js). Chạy trên máy chủ, khi dịch vụ ĐÃ DỪNG:
//   node scripts/recover-key.js [--data <thư mục dữ liệu>] [--ra <tệp khóa>]
// - Mã nhập từ bàn phím (thử tối đa 3 lần), hoặc dòng đầu của stdin khi chạy không có màn hình. KHÔNG nhận mã trên dòng lệnh (lộ trong lịch sử lệnh).
// - Tệp khóa ghi ra: --ra, hoặc CLINIC_KEY_FILE, hoặc ~/.clinic/secret.key (như máy chủ). Tệp đang có mà khác khóa: đổi tên <tệp>.sai-<giờ>, không xóa.
// - Kiểm khóa mở được khóa dữ liệu của phòng khám TRƯỚC khi ghi. Không in giá trị khóa. Không sửa CSDL (mở chỉ đọc).
// Mã thoát: 0 xong (hoặc tệp đã đúng), 1 lỗi, 2 máy chưa có mã khôi phục, 3 khóa không khớp dữ liệu, 4 sai mã.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const readline = require('node:readline');
const { DatabaseSync } = require('node:sqlite');
const KR = require('../core/keyrecovery');
const C = require('../core/crypto');

const ROOT = path.join(__dirname, '..');
const arg = (n) => { const i = process.argv.indexOf('--' + n); return i > 0 && process.argv[i + 1] && !process.argv[i + 1].startsWith('--') ? process.argv[i + 1] : null; };
const say = (s) => process.stdout.write(s + '\n');
const stop = (code, msg) => { process.stderr.write(msg + '\n'); process.exit(code); };
const stamp = () => new Date().toISOString().replace(/[-:]/g, '').replace(/\..*$/, '');

let piped = null;   // dòng đầu của stdin khi không có màn hình
async function readCode() {
  if (!process.stdin.isTTY) {
    if (piped === null) { const parts = []; for await (const c of process.stdin) parts.push(c); piped = Buffer.concat(parts).toString('utf8'); }
    return (piped.split(/\r?\n/).find((l) => l.trim()) || '').trim();
  }
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const a = await new Promise((res) => rl.question('Mã khôi phục (32 ký tự, gõ cả dấu gạch cũng được): ', res));
  rl.close();
  return a.trim();
}

function envNotes(target) {
  if (process.env.CLINIC_KEY) say('Chú ý: máy đang đặt biến CLINIC_KEY, biến này được dùng TRƯỚC tệp khóa. Bỏ CLINIC_KEY và đặt CLINIC_KEY_FILE=' + target);
  else if (process.env.CLINIC_KEY_FILE && path.resolve(process.env.CLINIC_KEY_FILE) !== target) say('Chú ý: CLINIC_KEY_FILE đang trỏ nơi khác. Đặt CLINIC_KEY_FILE=' + target);
}

async function main() {
  const dataDir = path.resolve(arg('data') || process.env.DATA_DIR || path.join(ROOT, 'data'));
  const pfile = path.join(dataDir, 'platform.db');
  if (!fs.existsSync(pfile)) stop(1, `Không thấy ${pfile}. Chỉ đúng thư mục dữ liệu bằng --data <thư mục>.`);
  let row = null, probe = null;
  const db = new DatabaseSync(pfile, { readOnly: true });
  try {
    if (db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'key_escrow'").get()) row = db.prepare('SELECT blob, fp, created_at FROM key_escrow WHERE id = 1').get() || null;
    probe = db.prepare("SELECT code, dek_wrapped FROM tenants WHERE dek_wrapped LIKE 'w1.%' ORDER BY rowid LIMIT 1").get() || null;
  } finally { db.close(); }
  if (!row) stop(2, 'Máy này chưa tạo mã khôi phục, nên không cấp lại được khóa. Tìm lại tệp khóa cũ (Thùng rác, USB, máy khác).');
  say(`Có mã khôi phục (tạo ${String(row.created_at).slice(0, 10)}). Thư mục dữ liệu: ${dataDir}`);

  const tries = process.stdin.isTTY ? 3 : 1;
  let kek = null;
  for (let i = 1; i <= tries && !kek; i++) {
    try { kek = KR.open(row.blob, await readCode()); }
    catch (e) { if (e.recovery === 'bad_blob') stop(1, e.message); process.stderr.write(e.message + (i < tries ? '. Thử lại.' : '') + '\n'); }
  }
  if (!kek) process.exit(4);
  if (KR.fingerprint(kek) !== row.fp) stop(1, 'Bản cất giữ khóa trong máy bị hỏng (dấu vân tay không khớp).');
  if (probe) {
    try { C.unwrapKey(probe.dek_wrapped, kek); }
    catch { stop(3, `Mã đúng nhưng khóa này không mở được dữ liệu của phòng khám ${probe.code} ở ${dataDir}. Thư mục dữ liệu có thể đã bị thay bằng bản khác.`); }
  }

  const target = path.resolve(arg('ra') || process.env.CLINIC_KEY_FILE || path.join(os.homedir(), '.clinic', 'secret.key'));
  const hex = kek.toString('hex');
  if (fs.existsSync(target)) {
    if (fs.readFileSync(target, 'utf8').trim().toLowerCase() === hex) { say(`Tệp khóa ${target} đã đúng, không cần làm gì.`); envNotes(target); return; }
    const moved = `${target}.sai-${stamp()}`;
    fs.renameSync(target, moved);
    say(`Tệp khóa đang có không khớp dữ liệu. Đã đổi tên thành ${moved} (không xóa).`);
  }
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, hex, { mode: 0o600, flag: 'wx' });
  say(`Đã cấp lại khóa chủ vào ${target}.`);
  envNotes(target);
  say('Việc tiếp theo: khởi động lại máy chủ, rồi chép tệp khóa này ra USB hoặc nơi riêng. Mã khôi phục vẫn dùng được.');
}

main().catch((e) => stop(1, 'LỖI: ' + e.message));
