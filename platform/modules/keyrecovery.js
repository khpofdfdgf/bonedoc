// Mô-đun nền tảng "keyrecovery" (Đợt 10): mã khôi phục khóa chủ (core/keyrecovery.js). Chỉ admin hệ thống.
//   GET  /api/platform/key-recovery              -> { has, matches, created_at, created_by }  (matches: bản cất giữ khớp khóa chủ đang dùng)
//   POST /api/platform/key-recovery { password } -> { code, created_at, replaced }  mã chỉ trả MỘT lần, máy chủ không lưu mã;
//                                                  tạo lại thì mã cũ hết dùng; ghi nhật ký nền tảng (không ghi mã).
// pctx.services.keyRecovery.status() cho trang Cấu hình hệ thống. Mất tệp khóa chủ: node scripts/recover-key.js (docs/VAN_HANH.md mục 4).
const KR = require('../../core/keyrecovery');
const { rateLimiter } = require('../../core/app');

function migrate(pdb) { pdb.exec(KR.TABLE); }

function routes(pr, pctx) {
  const { pdb, fail, audit, C, services } = pctx;
  const status = () => {
    const r = pdb.get('SELECT fp, created_at, created_by FROM key_escrow WHERE id = 1');
    if (!r) return { has: false, matches: false, created_at: null, created_by: null };
    return { has: true, matches: r.fp === KR.fingerprint(C.defaultKey()), created_at: r.created_at, created_by: r.created_by };
  };
  services.keyRecovery = { status };
  const rl = rateLimiter({ windowMs: 15 * 60e3 });

  pr.get('/api/platform/key-recovery', 'sysadmin', () => status());
  // Cần nhập lại mật khẩu: người mượn phiên đang mở không tạo được mã mới (mã mới làm mã cũ hết dùng).
  pr.post('/api/platform/key-recovery', 'sysadmin', (q) => {
    const k = 'kr:' + q.admin.id;
    if (rl.count(k) >= 5) fail(429, 'Nhập sai mật khẩu quá nhiều lần. Thử lại sau 15 phút.');
    const a = pdb.get('SELECT password_hash FROM platform_admins WHERE id = ?', q.admin.id);
    if (!a || !C.verifyPassword(String(q.body?.password || ''), a.password_hash)) { rl.note(k); fail(400, 'Mật khẩu không đúng', { field: 'password' }); }
    const before = status(), code = KR.newCode(), kek = C.defaultKey(), at = new Date().toISOString();
    pdb.run(`INSERT INTO key_escrow(id, blob, fp, created_at, created_by) VALUES (1,?,?,?,?)
      ON CONFLICT(id) DO UPDATE SET blob = excluded.blob, fp = excluded.fp, created_at = excluded.created_at, created_by = excluded.created_by`,
    KR.seal(kek, code), KR.fingerprint(kek), at, q.admin.username);
    audit(q.admin, q.ip, 'key_recovery_create', null, { replaced: before.has });
    return { code, created_at: at, replaced: before.has };
  }, { super: true });   // chỉ tài khoản toàn quyền
}

module.exports = { name: 'keyrecovery', migrate, routes };
