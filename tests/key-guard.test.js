// Khóa chủ không khớp dữ liệu (tệp khóa bị xóa / thư mục nhà đổi, máy tự tạo khóa mới): createPlatform phải DỪNG với lời rõ,
// không chạy tiếp mô-đun nào (không ghi gì bằng khóa sai). Khóa đúng thì chạy bình thường.
// Chạy trong tiến trình con vì khóa chủ được nhớ trong bộ nhớ của tiến trình (core/crypto.js).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..');
const run = (code, env) => spawnSync(process.execPath, ['--no-warnings', '-e', code], { cwd: ROOT, encoding: 'utf8', timeout: 60000,
  env: { ...process.env, CLINIC_KEY: '', CLINIC_KEY_FILE: '', DATA_DIR: '', NODE_ENV: '', ...env } });

test('khóa chủ sai: createPlatform dừng trước khi ghi; khóa đúng: chạy được; tạo khóa mới thì báo rõ', () => {
  const dir = fs.mkdtempSync(path.join(process.env.KIROCREW_SCRATCH || os.tmpdir(), 'keyguard-'));
  try {
    const A = crypto.randomBytes(32).toString('hex'), B = crypto.randomBytes(32).toString('hex');
    const P = JSON.stringify(path.join(ROOT, 'core', 'platform.js')), Cr = JSON.stringify(path.join(ROOT, 'core', 'crypto.js')), D = JSON.stringify(dir);
    // 1) khóa A: tạo một phòng khám có khóa dữ liệu bọc bằng A
    const mk = run(`const P = require(${P}), C = require(${Cr}), path = require('path');
      const pdb = P.openPlatformDb(path.join(${D}, 'platform.db'));
      pdb.run("INSERT INTO tenants(code, name, status, plan_code, db_path, dek_wrapped) VALUES ('PKX', 'PK thử khóa', 'active', ?, 'tenants/PKX/clinic.db', ?)", P.DEFAULT_PLANS[0].code, C.wrapKey(C.newKey()));`, { CLINIC_KEY: A });
    assert.equal(mk.status, 0, mk.stderr);
    const before = fs.readFileSync(path.join(dir, 'platform.db')).length;
    // 2) khóa B: dừng, lời nêu phòng khám và nguồn khóa, không nêu giá trị khóa
    const bad = run(`require(${P}).createPlatform({ dataDir: ${D}, log: () => {} }); console.log('KHONG_DUNG'); process.exit(0);`, { CLINIC_KEY: B });
    assert.notEqual(bad.status, 0, 'phải dừng');
    assert.doesNotMatch(bad.stdout, /KHONG_DUNG/);
    assert.match(bad.stderr, /Khóa chủ không khớp dữ liệu/);
    assert.match(bad.stderr, /PKX/);
    assert.match(bad.stderr, /Khóa đang dùng: CLINIC_KEY/);
    assert.ok(!bad.stderr.includes(B) && !bad.stderr.includes(A), 'không in giá trị khóa');
    assert.ok(!fs.existsSync(path.join(dir, 'tenants', 'PKX', 'clinic.db')), 'không tạo CSDL phòng khám');
    // 3) không có khóa, tệp khóa chưa có (thư mục riêng): tạo khóa mới, báo đường dẫn, rồi dừng vì không khớp
    const keyFile = path.join(dir, 'home', '.clinic', 'secret.key');
    const fresh = run(`require(${P}).createPlatform({ dataDir: ${D}, log: () => {} }); process.exit(0);`, { CLINIC_KEY_FILE: keyFile });
    assert.notEqual(fresh.status, 0);
    assert.match(fresh.stderr, /đã tạo khóa MỚI/);
    assert.ok(fresh.stderr.includes(keyFile), 'báo đường dẫn tệp khóa mới');
    assert.match(fresh.stderr, /Khóa chủ không khớp dữ liệu/);
    // 4) khóa A: chạy được
    const ok = run(`require(${P}).createPlatform({ dataDir: ${D}, log: () => {} }); console.log('CHAY_DUOC'); process.exit(0);`, { CLINIC_KEY: A });
    assert.equal(ok.status, 0, ok.stderr);
    assert.match(ok.stdout, /CHAY_DUOC/);
    assert.ok(before > 0);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
