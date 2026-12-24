// Ví voucher điện tử trên app người bệnh (platform/modules/patient_voucher.js, modules/crm/wallet.js) và quẹt mã ở quầy thu ngân:
// liệt kê ví, nhập mã (gắn mã dùng một lần cho khách), từ chối mã của khách khác, giới hạn nhập sai (đếm trong CSDL), đổi điểm lấy voucher,
// mã quét ra đi qua đúng luật kiểm tra voucher thông thường.
const test = require('node:test');
const assert = require('node:assert');
const { startPA } = require('./pa_helper');

let seq = 0;
const mkPatient = (s, code, name, phone = null) => s.inClinic(code, (sv, db) => db.run('INSERT INTO patients(code, full_name, dob, gender, phone) VALUES (?,?,?,?,?)', `VV${++seq}${Date.now() % 100000}`, name, '1990-05-01', 'male', phone).id);
const link = (s, profileId, tenant, patientId) => s.p.pdb.run("INSERT INTO pa_links(profile_id, tenant_code, patient_id, patient_code, method, level) VALUES (?,?,?,?, 'staff', 'M1')", profileId, tenant, patientId, 'BN' + patientId);
const dayPlus = (n) => new Date(Date.now() + n * 864e5 + 7 * 36e5).toISOString().slice(0, 10);
const NOCODE = /Mã không đúng/;

async function setup() {
  const s = await startPA();
  const an = await s.patient('0901000011', { full_name: 'Nguyễn Văn An', dob: '1990-05-01', gender: 'male' });
  const binh = await s.patient('0901000022', { full_name: 'Trần Thị Bình', dob: '1992-03-02', gender: 'female' });
  const meAn = await an.me(), meBinh = await binh.me();
  const pAn = mkPatient(s, 'PKA', 'Nguyễn Văn An'), pBinh = mkPatient(s, 'PKA', 'Trần Thị Bình');
  link(s, meAn.self_profile_id, 'PKA', pAn);
  link(s, meBinh.self_profile_id, 'PKA', pBinh);
  const mgr = await s.staff('PKA', 'quanly');
  return { s, an, binh, meAn, meBinh, pAn, pBinh, mgr };
}
async function promo(mgr, o = {}) {
  const r = await mgr.post('/api/crm/promotions', { name: 'Giảm 50 nghìn', kind: 'amount', value: 50000, ...o });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  return r.data.id;
}
async function issue(mgr, promotion_id, o = {}) {
  const r = await mgr.post('/api/crm/vouchers', { promotion_id, count: 1, ...o });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  return r.data.codes[0];
}
const wallet = async (bn) => (await bn.get('/api/patient/vouchers')).data;
const mine = (w, code) => w.clinics[0]?.vouchers.find((v) => v.code === code);

test('ví: voucher gắn với khách (phát riêng, thưởng giới thiệu, sinh nhật), trạng thái, điều kiện bằng lời; không lộ voucher của khách khác', async () => {
  const { s, an, binh, pAn, pBinh, mgr } = await setup();
  try {
    const p1 = await promo(mgr, { name: 'Giảm răng', kind: 'percent', value: 10, min_amount: 300000, max_discount: 100000, per_patient_max: 2, new_patient_only: true, scope: { categories: ['procedure'] } });
    const p2 = await promo(mgr, { name: 'Tạm dừng thử' });
    const cA = await issue(mgr, p1, { patient_id: pAn, expires_at: dayPlus(10) });
    const cB = await issue(mgr, p1, { patient_id: pBinh, expires_at: dayPlus(10) });
    const cExpired = await issue(mgr, p2, { patient_id: pAn, expires_at: dayPlus(10) });
    const cPaused = await issue(mgr, p2, { patient_id: pAn, expires_at: dayPlus(10) });
    s.inClinic('PKA', (sv, db) => {
      db.run("UPDATE crm_vouchers SET expires_at = ? WHERE code = ?", dayPlus(-3), cExpired);
      db.run("INSERT INTO crm_promotions(name, kind, value, status, system) VALUES ('Thưởng giới thiệu','amount',1,'active','referral-test')");
      const pid = db.get("SELECT id FROM crm_promotions WHERE system = 'referral-test'").id;
      db.run("INSERT INTO crm_vouchers(code, promotion_id, patient_id, expires_at, max_uses, source, source_key, amount_vnd) VALUES ('GT00AA11BB', ?, ?, ?, 1, 'referral', 'k1', 120000)", pid, pAn, dayPlus(20));
      db.run("INSERT INTO crm_vouchers(code, promotion_id, patient_id, expires_at, max_uses, source, source_key) VALUES ('SN11223344', ?, ?, ?, 1, 'birthday', 'k2')", p2, pAn, dayPlus(5));
    });
    await mgr.put(`/api/crm/promotions/${p2}`, { status: 'paused' });
    // chương trình tự áp dụng hiện ở "Khuyến mãi đang có"
    await promo(mgr, { name: 'Mừng khai trương', kind: 'percent', value: 5, auto: true });

    const w = await wallet(an);
    assert.equal(w.linked, 1);
    assert.equal(w.clinics.length, 1); assert.equal(w.clinics[0].tenant_code, 'PKA');
    const codes = w.clinics[0].vouchers.map((v) => v.code);
    assert.ok(codes.includes(cA) && codes.includes('GT00AA11BB') && codes.includes('SN11223344'));
    assert.ok(!codes.includes(cB), 'không thấy voucher của khách khác');
    assert.ok(!JSON.stringify(w).includes(cB));
    const a = mine(w, cA);
    assert.deepEqual([a.state, a.state_label, a.program, a.percent, a.expires_at], ['active', 'Còn dùng', 'Giảm răng', 10, dayPlus(10)]);
    const cond = a.conditions.join(' | ');
    assert.match(cond, /Thủ thuật/); assert.match(cond, /Đơn tối thiểu 300\.000đ/); assert.match(cond, /tối đa 100\.000đ/); assert.match(cond, /tối đa 2 lần/); assert.match(cond, /khách mới/); assert.match(cond, /Dùng một lần/);
    assert.equal(mine(w, 'GT00AA11BB').source_label, 'Thưởng giới thiệu'); assert.equal(mine(w, 'GT00AA11BB').amount_vnd, 120000);
    assert.equal(mine(w, 'SN11223344').source_label, 'Quà sinh nhật');
    assert.equal(mine(w, cExpired).state_label, 'Hết hạn');
    assert.equal(mine(w, cPaused).state_label, 'Tạm dừng');
    assert.equal(mine(w, 'SN11223344').state_label, 'Tạm dừng');
    assert.ok(w.clinics[0].promotions.some((x) => x.program === 'Mừng khai trương' && /5%/.test(x.discount_text)));
    assert.ok(!codes.some((c) => /^TD/.test(c)), 'mã tự áp dụng không nằm trong ví');
    // Bình chỉ thấy của mình
    const wb = await wallet(binh);
    assert.deepEqual(wb.clinics[0].vouchers.map((v) => v.code), [cB]);
    // dùng rồi: Đã dùng
    s.inClinic('PKA', (sv, db) => db.run("INSERT INTO crm_voucher_uses(voucher_id, patient_id, ref, base_amount, discount_vnd) VALUES ((SELECT id FROM crm_vouchers WHERE code = ?), ?, 'RCX', 500000, 50000)", cA, pAn));
    assert.equal(mine(await wallet(an), cA).state_label, 'Đã dùng');
    // xem một voucher để hiện mã: có QR; voucher khách khác là 404
    const one = await an.get(`/api/patient/vouchers/PKA/${cA}`);
    assert.equal(one.status, 200, JSON.stringify(one.data));
    assert.match(one.data.qr_svg, /^<svg/); assert.equal(one.data.code, cA);
    assert.equal((await an.get(`/api/patient/vouchers/PKA/${cB}`)).status, 404);
    assert.equal((await an.get('/api/patient/vouchers/PKB/' + cA)).status, 404, 'chưa liên kết PKB');
  } finally { await s.stop(); }
});

test('nhập mã: mã dùng một lần chưa gắn ai được gắn cho khách; mã dùng chung chỉ lưu ví; mã của khách khác trả thông báo như mã không có', async () => {
  const { s, an, binh, pAn, pBinh, mgr } = await setup();
  try {
    const pr = await promo(mgr);
    const single = await issue(mgr, pr, { expires_at: dayPlus(30) });                     // dùng một lần, chưa gắn ai
    const multi = await issue(mgr, pr, { max_uses: 100, expires_at: dayPlus(30) });       // chiến dịch dùng chung
    const bound = await issue(mgr, pr, { patient_id: pBinh, expires_at: dayPlus(30) });   // của Bình
    // Bình chưa nhập: Vân không dùng được mã gắn riêng
    const r1 = await an.post('/api/patient/vouchers/claim', { code: bound });
    const r0 = await an.post('/api/patient/vouchers/claim', { code: 'VCKHONGCOTHAT' });
    assert.equal(r1.status, 404); assert.equal(r0.status, 404);
    assert.match(r1.data.error, NOCODE); assert.equal(r1.data.error, r0.data.error, 'mã của khách khác và mã không có: cùng thông báo');
    // An nhập mã dùng một lần (gõ thường, có khoảng trắng): được gắn
    const c1 = await an.post('/api/patient/vouchers/claim', { code: ' ' + single.toLowerCase().slice(0, 4) + ' ' + single.slice(4).toLowerCase() });
    assert.equal(c1.status, 200, JSON.stringify(c1.data));
    assert.deepEqual([c1.data.bound, c1.data.already, c1.data.tenant_code, c1.data.voucher.code], [true, false, 'PKA', single]);
    assert.equal(s.inClinic('PKA', (sv, db) => db.get('SELECT patient_id FROM crm_vouchers WHERE code = ?', single).patient_id), pAn);
    assert.ok(mine(await wallet(an), single));
    // nhập lại: đã có trong ví, không lỗi, không ghi nhật ký thêm
    const again = await an.post('/api/patient/vouchers/claim', { code: single });
    assert.equal(again.status, 200); assert.equal(again.data.already, true);
    // Bình nhập mã đã gắn cho An: không dùng được
    const steal = await binh.post('/api/patient/vouchers/claim', { code: single });
    assert.equal(steal.status, 404); assert.match(steal.data.error, NOCODE);
    assert.ok(!mine(await wallet(binh), single));
    // thu ngân: mã đã gắn An mà chọn Bình thì bị từ chối ở bước kiểm tra thông thường
    const cashier = await s.staff('PKA', 'thungan');
    const ck = await cashier.get(`/api/finance/vouchers/check?code=${single}&amount=500000&patient_id=${pBinh}`);
    assert.equal(ck.status, 409); assert.match(ck.data.error, /khách hàng khác/);
    // mã dùng chung: lưu ví cả hai người, vẫn không gắn ai
    for (const bn of [an, binh]) {
      const r = await bn.post('/api/patient/vouchers/claim', { code: multi });
      assert.equal(r.status, 200, JSON.stringify(r.data)); assert.equal(r.data.bound, false);
      assert.ok(mine(await wallet(bn), multi));
    }
    assert.equal(s.inClinic('PKA', (sv, db) => db.get('SELECT patient_id FROM crm_vouchers WHERE code = ?', multi).patient_id), null);
    assert.equal(s.inClinic('PKA', (sv, db) => db.get('SELECT COUNT(*) n FROM crm_wallet').n), 2);
    // nhật ký của phòng khám
    const logs = s.inClinic('PKA', (sv, db) => db.all("SELECT * FROM audit_log WHERE username = 'patient_app' AND action = 'voucher_claim'"));
    assert.equal(logs.length, 3, 'An (gắn), An/Bình (mã chung)');
    assert.ok(logs.every((x) => !JSON.stringify(x).includes(single)), 'nhật ký không ghi mã');
    assert.ok(s.p.pdb.get("SELECT 1 x FROM pa_audit WHERE action = 'voucher_claim_fail'"), 'nhập sai có ghi nhật ký nền tảng');
    // hết hạn / hết lượt / chương trình tạm dừng: nói rõ
    const old = await issue(mgr, pr, { expires_at: dayPlus(30) });
    s.inClinic('PKA', (sv, db) => db.run('UPDATE crm_vouchers SET expires_at = ? WHERE code = ?', dayPlus(-1), old));
    const e1 = await an.post('/api/patient/vouchers/claim', { code: old });
    assert.equal(e1.status, 409); assert.match(e1.data.error, /hết hạn/);
    const pr2 = await promo(mgr, { name: 'Sắp dừng' }), cp = await issue(mgr, pr2, { expires_at: dayPlus(5) });
    await mgr.put(`/api/crm/promotions/${pr2}`, { status: 'paused' });
    assert.match((await an.post('/api/patient/vouchers/claim', { code: cp })).data.error, /tạm dừng/);
    // mã tự áp dụng: không cần nhập
    const au = await promo(mgr, { name: 'Tự động', auto: true });
    const autoCode = s.inClinic('PKA', (sv, db) => db.get("SELECT code FROM crm_vouchers WHERE source = 'auto' AND promotion_id = ?", au).code);
    assert.match((await an.post('/api/patient/vouchers/claim', { code: autoCode })).data.error, /tự áp dụng/);
    // khách mới: An đã có thanh toán thì không nhận mã "chỉ khách mới"
    const pn = await promo(mgr, { name: 'Chỉ khách mới', new_patient_only: true }), cn = await issue(mgr, pn, { expires_at: dayPlus(9), max_uses: 5 });
    s.inClinic('PKA', (sv, db) => {
      const u = db.get("SELECT id FROM users WHERE username = 'admin'").id;
      const v = db.run('INSERT INTO visits(code, patient_id, doctor_id, payer, registered_at) VALUES (?,?,?,?,?)', 'LVV' + (++seq), pAn, u, 'self', '2026-12-01T08:00').id;
      db.run("INSERT INTO fin_receipts(code, visit_id, patient_id, status, subtotal, patient_gross, patient_due, branch_id, cashier_id, created_at) VALUES (?,?,?,'active',100000,100000,100000,1,?,'2026-12-01 09:00:00')", 'RCVV' + seq, v, pAn, u);
    });
    assert.match((await an.post('/api/patient/vouchers/claim', { code: cn })).data.error, /khách mới/);
    assert.equal((await binh.post('/api/patient/vouchers/claim', { code: cn })).status, 200, 'Bình chưa thanh toán lần nào');
  } finally { await s.stop(); }
});

test('nhập mã: chưa liên kết phòng khám thì hướng dẫn liên kết; chọn phòng khám; nhiều phòng khám thử lần lượt', async () => {
  const s = await startPA();
  try {
    const nam = await s.patient('0901000033', { full_name: 'Lê Văn Nam', dob: '1985-01-01', gender: 'male' });
    const me = await nam.me();
    const w0 = await wallet(nam);
    assert.deepEqual([w0.linked, w0.clinics.length], [0, 0]); assert.match(w0.notice, /chưa liên kết/);
    const r0 = await nam.post('/api/patient/vouchers/claim', { code: 'VC1234567890' });
    assert.equal(r0.status, 409); assert.equal(r0.data.need_link, true); assert.match(r0.data.error, /Nhận hồ sơ|Mã của tôi/);
    assert.equal(s.p.pdb.get('SELECT COUNT(*) n FROM pa_voucher_tries').n, 0, 'chưa liên kết: không tính là nhập sai');
    // liên kết cả hai phòng khám; mã của PKB nhập không chọn phòng khám vẫn tìm ra
    const pa = mkPatient(s, 'PKA', 'Lê Văn Nam'), pb = mkPatient(s, 'PKB', 'Lê Văn Nam');
    link(s, me.self_profile_id, 'PKA', pa); link(s, me.self_profile_id, 'PKB', pb);
    const mgrB = await s.staff('PKB', 'quanly');
    const cb = await issue(mgrB, await promo(mgrB), { expires_at: dayPlus(9) });
    const r1 = await nam.post('/api/patient/vouchers/claim', { code: cb });
    assert.equal(r1.status, 200, JSON.stringify(r1.data)); assert.equal(r1.data.tenant_code, 'PKB');
    assert.equal((await wallet(nam)).clinics.length, 2);
    // chọn phòng khám sai: không thấy
    const cb2 = await issue(mgrB, await promo(mgrB), { expires_at: dayPlus(9) });
    assert.equal((await nam.post('/api/patient/vouchers/claim', { code: cb2, tenant_code: 'PKA' })).status, 404);
    assert.equal((await nam.post('/api/patient/vouchers/claim', { code: cb2, tenant_code: 'PKB' })).status, 200);
    assert.equal((await nam.post('/api/patient/vouchers/claim', { code: '' })).status, 400);
  } finally { await s.stop(); }
});

test('nhập sai quá nhiều lần bị khóa theo tài khoản và theo IP; số đếm nằm trong CSDL nền tảng', async () => {
  const { s, an, binh, mgr } = await setup();
  try {
    const good = await issue(mgr, await promo(mgr), { expires_at: dayPlus(9) });
    for (let i = 0; i < 10; i++) assert.equal((await an.post('/api/patient/vouchers/claim', { code: 'SAI' + String(i).padStart(8, '0') })).status, 404);
    assert.equal(s.p.pdb.get('SELECT COUNT(*) n FROM pa_voucher_tries WHERE account_id = ?', (await an.me()).account.id).n, 10);
    const blocked = await an.post('/api/patient/vouchers/claim', { code: good });
    assert.equal(blocked.status, 429, 'bị khóa kể cả khi mã đúng'); assert.match(blocked.data.error, /thử lại sau 1 giờ/);
    assert.ok(s.p.pdb.get("SELECT 1 x FROM pa_audit WHERE action = 'voucher_claim_blocked'"));
    // tài khoản khác cùng IP vẫn dùng được; xem ví không bị khóa
    assert.equal((await wallet(an)).linked, 1);
    assert.equal((await binh.post('/api/patient/vouchers/claim', { code: good })).status, 200);
    // quá hạn một giờ thì mở lại
    s.p.pdb.run("UPDATE pa_voucher_tries SET at = ?", new Date(Date.now() - 3700e3).toISOString());
    assert.equal((await an.post('/api/patient/vouchers/claim', { code: 'SAI99999999' })).status, 404);
    // giới hạn theo IP: dồn đủ số lần sai từ một IP bằng nhiều tài khoản
    const ip = s.p.pdb.get('SELECT ip FROM pa_voucher_tries ORDER BY id DESC LIMIT 1').ip;
    const { MAX_IP } = require('../platform/modules/patient_voucher');
    for (let i = 0; i < MAX_IP; i++) s.p.pdb.run('INSERT INTO pa_voucher_tries(account_id, ip, tenant_code, at) VALUES (?,?,?,?)', 900000 + i, ip, 'PKA', new Date().toISOString());
    const ipBlocked = await binh.post('/api/patient/vouchers/claim', { code: 'SAI11111111' });
    assert.equal(ipBlocked.status, 429);
  } finally { await s.stop(); }
});

test('đổi điểm lấy voucher: mặc định tắt; bật rồi đổi theo bậc, trừ điểm cùng giao dịch, voucher gắn khách và dùng được ở quầy', async () => {
  const { s, an, binh, pAn, pBinh, mgr } = await setup();
  try {
    s.inClinic('PKA', (sv, db) => { db.run("INSERT INTO crm_points_ledger(patient_id, delta, kind, ref, reason) VALUES (?, 500, 'earn', 'RCSEED', 'thử')", pAn); });
    const w = await wallet(an);
    assert.deepEqual([w.clinics[0].points.balance, w.clinics[0].points.convert.enabled], [500, false]);
    assert.equal((await an.post('/api/patient/vouchers/points', { points: 100 })).status, 409, 'tắt mặc định');
    // chỉ quản lý chỉnh cài đặt; kiểm giá trị
    const cfgUrl = '/api/crm/points-voucher-config';
    const tt = await s.staff('PKA', 'tieptan');
    assert.equal((await tt.put(cfgUrl, { enabled: true })).status, 403);
    assert.equal((await mgr.put(cfgUrl, { step_points: 0 })).data.field, 'step_points');
    assert.equal((await mgr.put(cfgUrl, { voucher_days: 2 })).data.field, 'voucher_days');
    const on = await mgr.put(cfgUrl, { enabled: true, step_points: 100, step_vnd: 100000, min_points: 200, voucher_days: 30 });
    assert.equal(on.status, 200, JSON.stringify(on.data)); assert.equal(on.data.enabled, true);
    assert.equal((await mgr.get(cfgUrl)).data.min_points, 200);
    // lỗi đầu vào / không đủ điểm: không trừ điểm, không tạo voucher
    for (const [points, status] of [[100, 400], [250, 400], [-100, 400], ['abc', 400], [600, 409]]) {
      const r = await an.post('/api/patient/vouchers/points', { points });
      assert.equal(r.status, status, `${points}: ${JSON.stringify(r.data)}`);
    }
    assert.equal(s.inClinic('PKA', (sv, db) => db.get("SELECT COUNT(*) n FROM crm_vouchers WHERE source = 'points'").n), 0);
    // đổi 300 điểm = 3 bậc x 100.000đ
    const r = await an.post('/api/patient/vouchers/points', { points: 300 });
    assert.equal(r.status, 200, JSON.stringify(r.data));
    assert.deepEqual([r.data.amount_vnd, r.data.points, r.data.balance], [300000, 300, 200]);
    const led = s.inClinic('PKA', (sv, db) => db.get("SELECT * FROM crm_points_ledger WHERE kind = 'redeem'"));
    assert.deepEqual([led.delta, led.ref, led.patient_id], [-300, r.data.code, pAn]);
    const v = mine(await wallet(an), r.data.code);
    assert.deepEqual([v.source_label, v.amount_vnd, v.state_label, v.bound], ['Đổi từ điểm tích lũy', 300000, 'Còn dùng', true]);
    assert.equal(mine(await wallet(binh), r.data.code), undefined);
    assert.equal((await binh.post('/api/patient/vouchers/claim', { code: r.data.code })).status, 404);
    // quầy thu ngân: mã đi qua kiểm tra thông thường, giảm đúng 300.000đ cho An, từ chối cho Bình
    const cashier = await s.staff('PKA', 'thungan');
    const ok = await cashier.get(`/api/finance/vouchers/check?code=${r.data.code}&amount=1000000&patient_id=${pAn}`);
    assert.equal(ok.status, 200, JSON.stringify(ok.data)); assert.equal(ok.data.amount, 300000);
    assert.equal((await cashier.get(`/api/finance/vouchers/check?code=${r.data.code}&amount=1000000&patient_id=${pBinh}`)).status, 409);
    // đổi tiếp bằng điểm còn lại; sau đó hết điểm
    assert.equal((await an.post('/api/patient/vouchers/points', { points: 200 })).status, 200);
    assert.equal((await an.post('/api/patient/vouchers/points', { points: 200 })).status, 409);
    assert.equal(s.inClinic('PKA', (sv, db) => db.get('SELECT SUM(delta) b FROM crm_points_ledger WHERE patient_id = ?', pAn).b), 0);
    // chương trình hệ thống không bật / tắt tay như chương trình thường
    const sys = s.inClinic('PKA', (sv, db) => db.get("SELECT id FROM crm_promotions WHERE system = 'points'").id);
    const pp = await mgr.put(`/api/crm/promotions/${sys}`, { status: 'paused' });
    assert.equal(pp.status, 409); assert.match(pp.data.error, /Đổi điểm lấy voucher/);
    // tắt lại: không đổi được nữa nhưng voucher đã đổi vẫn còn
    await mgr.put(cfgUrl, { enabled: false });
    assert.equal((await an.post('/api/patient/vouchers/points', { points: 200 })).status, 409);
    assert.ok(mine(await wallet(an), r.data.code));
  } finally { await s.stop(); }
});

test('quầy thu ngân: mã quét ra tra được khách và lượt khám chưa thu hôm nay; giảm giá vẫn qua kiểm tra thông thường', async () => {
  const { s, an, pAn, pBinh, mgr } = await setup();
  try {
    const pr = await promo(mgr, { name: 'Giảm quẹt', kind: 'percent', value: 10 });
    const code = await issue(mgr, pr, { patient_id: pAn, expires_at: dayPlus(9) });
    const cashier = await s.staff('PKA', 'thungan');
    const none = await cashier.get(`/api/finance/vouchers/lookup?code=${code}`);
    assert.equal(none.status, 200, JSON.stringify(none.data));
    assert.equal(none.data.patient.id, pAn); assert.deepEqual(none.data.visits, [], 'chưa có lượt khám hôm nay');
    const visitOf = (pid, n) => s.inClinic('PKA', (sv, db) => {
      const u = db.get("SELECT id FROM users WHERE username = 'admin'").id;
      return db.run('INSERT INTO visits(code, patient_id, doctor_id, payer, registered_at) VALUES (?,?,?,?,?)', 'LQ' + (++seq) + n, pid, u, 'self', new Date(Date.now() + 7 * 36e5).toISOString().slice(0, 16)).id;
    });
    const v1 = visitOf(pAn, 'a'), v2 = visitOf(pBinh, 'b');
    const one = await cashier.get(`/api/finance/vouchers/lookup?code=${code}`);
    assert.deepEqual(one.data.visits.map((x) => x.id), [v1], 'chỉ lượt khám của đúng khách');
    const gen = await issue(mgr, pr, { max_uses: 10, expires_at: dayPlus(9) });
    const unbound = await cashier.get(`/api/finance/vouchers/lookup?code=${gen}`);
    assert.equal(unbound.data.patient, null);
    assert.equal((await cashier.get('/api/finance/vouchers/lookup?code=KHONGCO123')).status, 404);
    // giảm giá: cùng đường kiểm tra như nhập tay
    const ck = await cashier.get(`/api/finance/vouchers/check?code=${code.toLowerCase()}&amount=800000&patient_id=${pAn}`);
    assert.equal(ck.status, 200, JSON.stringify(ck.data)); assert.equal(ck.data.amount, 80000);
    assert.equal((await cashier.get(`/api/finance/vouchers/check?code=${code}&amount=800000&patient_id=${pBinh}`)).status, 409);
    s.inClinic('PKA', (sv, db) => db.run('UPDATE crm_vouchers SET expires_at = ? WHERE code = ?', dayPlus(-1), code));
    const ex = await cashier.get(`/api/finance/vouchers/check?code=${code}&amount=800000&patient_id=${pAn}`);
    assert.equal(ex.status, 409); assert.match(ex.data.error, /hết hạn/);
    assert.ok(v2);
  } finally { await s.stop(); }
});

test('mã vạch Code 128: bảng mẫu đủ 107 mẫu, tổng độ rộng 11, mã kiểm tra và dãy vạch đúng', async () => {
  const c = await import('../web/src/patient/vc/code128.mjs');
  assert.equal(c.PATTERNS.length, 107);
  for (const [i, p] of c.PATTERNS.entries()) assert.equal(p.split('').reduce((a, x) => a + Number(x), 0), i === 106 ? 13 : 11, 'mẫu ' + i);
  assert.equal(new Set(c.PATTERNS).size, 107);
  // ví dụ chuẩn: "PJJ123C" (Wikipedia, Code Set B): giá trị 104 (start B) + P,J,J,1,2,3,C
  assert.deepEqual(c.encodeValues('PJJ123C'), [104, 48, 42, 42, 17, 18, 19, 35, 55, 106]);
  assert.equal(c.checksum([103, 48, 42, 42, 17, 18, 19, 35]), 54, 'ví dụ Wikipedia (Start A): 54');
  const bars = c.modules('VC1A2B3C4D5E');
  assert.ok(bars.startsWith('11010010000'), 'bắt đầu bằng mẫu Start B');
  assert.ok(bars.endsWith('1100011101011'), 'kết thúc bằng mẫu Stop + vạch cuối');
  assert.ok(/^[01]+$/.test(bars));
  assert.throws(() => c.modules('Mã có dấu'), /không mã hóa/);
  // chữ số liền nhau: dùng Code Set C cho gọn (2 chữ số = 1 ký hiệu)
  assert.ok(c.modules('1234567890').length < c.modules('ABCDEFGHIJ').length);
});
