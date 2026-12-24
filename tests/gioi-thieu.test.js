// Người giới thiệu (modules/crm/referral.js): chỉ khách hàng (không bác sĩ / nhân viên); khách mới trả đủ thì người giới thiệu
// được thưởng n% (voucher tự tạo hoặc tiền mặt chờ chi); hoàn tiền thì gỡ thưởng chưa dùng / chưa chi, đã dùng thì đánh dấu.
const test = require('node:test');
const assert = require('node:assert');
const { start } = require('./helper');

let seq = 0;
const patient = (db, phone = null) => db.run('INSERT INTO patients(code, full_name, dob, gender, phone) VALUES (?,?,?,?,?)', 'GT' + (++seq), 'Khách Giới Thiệu ' + seq, '1990-01-01', 'female', phone).id;
function visit(db, pid, price, code) {
  const u = db.get("SELECT id FROM users WHERE username = 'admin'").id;
  const vid = db.run('INSERT INTO visits(code, patient_id, doctor_id, payer, registered_at) VALUES (?,?,?,?,?)', 'LGT' + (++seq), pid, u, 'self', '2026-12-19T08:00').id;
  const sid = db.get('SELECT id FROM services WHERE code = ?', code)?.id ?? db.run('INSERT INTO services(code,name,category,price) VALUES (?,?,?,?)', code, 'Khám ' + code, 'exam', price).id;
  db.run('INSERT INTO visit_services(visit_id, service_id, quantity, unit_price, status) VALUES (?,?,?,?,?)', vid, sid, 1, price, 'ordered');
  return vid;
}
const cash = (amount) => [{ method: 'cash', amount, tendered: amount }];
const refOf = (db, pid) => db.get('SELECT * FROM crm_referrals WHERE referee_id = ?', pid);
async function refund(cashier, mgr, receiptId, amount) {
  const rq = await cashier.post('/api/finance/refunds', { receipt_id: receiptId, amount, reason: 'Hoàn dịch vụ chưa làm', method: 'cash' });
  assert.equal(rq.status, 200, JSON.stringify(rq.data));
  assert.equal((await mgr.post(`/api/finance/refunds/${rq.data.id}/approve`, { note: 'đồng ý' })).status, 200);
  const p = await cashier.post(`/api/finance/refunds/${rq.data.id}/pay`);
  assert.equal(p.status, 200, JSON.stringify(p.data));
}

test('người giới thiệu: chỉ khách hàng; khách mới trả đủ -> voucher cho người giới thiệu, thu ngân thấy gợi ý; hoàn tiền sau khi dùng thì đánh dấu', async () => {
  const t = await start();
  try {
    const mgr = await t.login('manager'), rec = await t.login('receptionist'), cashier = await t.login('cashier');
    await cashier.post('/api/finance/shifts/open', { counter: 'Q1' });
    const code = (id) => t.db.get('SELECT code FROM patients WHERE id = ?', id).code;
    const A = patient(t.db, '0911000001'), B = patient(t.db);
    // mặc định tắt: không ghi được
    assert.equal((await rec.get('/api/crm/referral-config')).data.enabled, false);
    assert.equal((await rec.post('/api/crm/referrals', { referee: code(B), referrer: code(A) })).status, 409);
    // cấu hình: chỉ quản lý, kiểm giá trị
    assert.equal((await rec.put('/api/crm/referral-config', { enabled: true })).status, 403);
    assert.equal((await mgr.put('/api/crm/referral-config', { pct: 0 })).data.field, 'pct');
    assert.equal((await mgr.put('/api/crm/referral-config', { mode: 'diem' })).data.field, 'mode');
    assert.equal((await mgr.put('/api/crm/referral-config', { voucher_days: 3 })).data.field, 'voucher_days');
    const cfg = await mgr.put('/api/crm/referral-config', { enabled: true, mode: 'voucher', pct: 10, max_vnd: 500000, voucher_days: 60 });
    assert.equal(cfg.status, 200, JSON.stringify(cfg.data)); assert.deepEqual([cfg.data.enabled, cfg.data.pct, cfg.data.max_vnd], [true, 10, 500000]);

    // ghi người giới thiệu: tìm theo SĐT hoặc mã; mỗi khách mới một người; không tự giới thiệu; không cho nhân viên / bác sĩ
    const link = await rec.post('/api/crm/referrals', { referee: code(B), referrer: '0911 000 001', note: 'Chị gái giới thiệu' });
    assert.equal(link.status, 200, JSON.stringify(link.data));
    assert.deepEqual([link.data.status, link.data.referrer_id, link.data.referrer_code], ['waiting', A, code(A)]);
    assert.equal((await rec.post('/api/crm/referrals', { referee: code(B), referrer: code(A) })).status, 409, 'đã có người giới thiệu');
    const C = patient(t.db);
    assert.equal((await rec.post('/api/crm/referrals', { referee: code(C), referrer: code(C) })).status, 400);
    assert.equal((await rec.post('/api/crm/referrals', { referee: code(C), referrer: 'KHONGCO' })).status, 404);
    const bs = await t.admin.post('/api/users', { username: 'bs_gt', full_name: 'Bác sĩ GT', password: 'Passw0rd123', roles: ['doctor'], phone: '0922000002' });
    assert.equal(bs.status, 200, JSON.stringify(bs.data));
    const S = patient(t.db, '0922000002');
    const staff = await rec.post('/api/crm/referrals', { referee: code(C), referrer: code(S) });
    assert.equal(staff.status, 409); assert.match(staff.data.error, /không áp dụng cho bác sĩ/);
    // khách đã thanh toán từ trước: không phải khách mới
    const D = patient(t.db);
    assert.equal((await cashier.post('/api/finance/receipts', { visit_id: visit(t.db, D, 200000, 'GTK0'), payments: cash(200000) })).status, 200);
    t.db.run("UPDATE fin_receipts SET created_at = '2026-01-05 09:00:00' WHERE patient_id = ?", D);
    const old = await rec.post('/api/crm/referrals', { referee: code(D), referrer: code(A) });
    assert.equal(old.status, 409); assert.match(old.data.error, /khách mới/);

    // B trả một phần: chưa thưởng; trả đủ: voucher 10% (làm tròn xuống nghìn đồng) cho A
    const rc = await cashier.post('/api/finance/receipts', { visit_id: visit(t.db, B, 1234000, 'GTK1'), payments: cash(1000000) });
    assert.equal(rc.status, 200, JSON.stringify(rc.data));
    assert.equal(refOf(t.db, B).status, 'waiting', 'chưa trả đủ');
    assert.equal((await cashier.post(`/api/finance/receipts/${rc.data.id}/pay`, { payments: cash(234000) })).status, 200);
    let ref = refOf(t.db, B);
    assert.deepEqual([ref.status, ref.mode, ref.base_vnd, ref.reward_vnd, ref.source_ref], ['rewarded', 'voucher', 1234000, 123000, rc.data.code]);
    const v = t.db.get('SELECT * FROM crm_vouchers WHERE id = ?', ref.voucher_id);
    assert.match(v.code, /^GT[0-9A-F]{8}$/); assert.deepEqual([v.patient_id, v.amount_vnd, v.max_uses, v.source], [A, 123000, 1, 'referral']);
    // A đến khám: thu ngân thấy gợi ý voucher của A; dùng một lần
    const av = visit(t.db, A, 300000, 'GTK2');
    const bill = (await cashier.get(`/api/finance/visits/${av}/billing`)).data;
    assert.equal(bill.auto_promotion?.code, v.code); assert.equal(bill.auto_promotion.discount_vnd, 123000); assert.equal(bill.auto_promotion.promotion, 'Thưởng giới thiệu');
    const used = await cashier.post('/api/finance/receipts', { visit_id: av, voucher_code: v.code });
    assert.equal(used.status, 200, JSON.stringify(used.data)); assert.equal(used.data.discount, 123000);
    assert.equal((await cashier.post('/api/finance/receipts', { visit_id: visit(t.db, C, 300000, 'GTK2'), voucher_code: v.code })).status, 409, 'voucher riêng của A');
    assert.equal((await cashier.get(`/api/finance/visits/${visit(t.db, A, 300000, 'GTK2')}/billing`)).data.auto_promotion, null, 'đã dùng thì hết gợi ý');
    // chương trình hệ thống "Thưởng giới thiệu": không tạm dừng, không phát tay
    const sys = t.db.get("SELECT id FROM crm_promotions WHERE system = 'referral'").id;
    assert.equal((await mgr.put(`/api/crm/promotions/${sys}`, { status: 'paused' })).status, 409);
    assert.equal((await mgr.post('/api/crm/vouchers', { promotion_id: sys, count: 1 })).status, 409);
    // B được hoàn tiền sau khi A đã dùng voucher: giữ thưởng, đánh dấu cho quản lý xem
    await refund(cashier, mgr, rc.data.id, 100000);
    ref = refOf(t.db, B);
    assert.equal(ref.status, 'rewarded'); assert.match(ref.flag, /đã hoàn \/ hủy sau khi thưởng đã dùng/);
    // danh sách: tên, mã voucher, đã dùng, tổng
    const list = (await rec.get('/api/crm/referrals')).data;
    const row = list.rows.find((x) => x.referee_id === B);
    assert.deepEqual([row.voucher_code, row.voucher_used, row.referrer_code, row.mode_label], [v.code, 1, code(A), 'Voucher giảm giá lần sau']);
    assert.equal(list.totals.voucher_vnd, 123000);
    assert.equal((await rec.get(`/api/crm/referrals?patient_id=${A}`)).data.rows.length, 1);
  } finally { await t.stop(); }
});

test('người giới thiệu: thưởng tiền mặt (bán gói, phiếu thu từ mức tối thiểu), gỡ khi hoàn tiền chưa chi, thu ngân chi tiền ghi sổ quỹ', async () => {
  const t = await start();
  try {
    const mgr = await t.login('manager'), rec = await t.login('receptionist'), cashier = await t.login('cashier'), acc = await t.login('accountant');
    await cashier.post('/api/finance/shifts/open', { counter: 'Q1' });
    const code = (id) => t.db.get('SELECT code FROM patients WHERE id = ?', id).code;
    assert.equal((await mgr.put('/api/crm/referral-config', { enabled: true, mode: 'cash', pct: 5, min_amount: 500000, max_vnd: '' })).status, 200);

    // 1) Bán gói: E mua gói 2 triệu -> D được 100.000đ chờ chi
    const D = patient(t.db), E = patient(t.db);
    assert.equal((await rec.post('/api/crm/referrals', { referee_id: E, referrer_id: D })).status, 200);
    const sid = t.db.run("INSERT INTO services(code, name, category, price) VALUES ('GTG1', 'Dịch vụ trong gói', 'exam', 500000)").id;
    const pk = await acc.post('/api/finance/packages', { code: 'GOIGT', name: 'Gói giới thiệu', price: 2000000, items: [{ service_id: sid, qty: 4 }] });
    assert.equal(pk.status, 200, JSON.stringify(pk.data));
    assert.equal((await cashier.post(`/api/finance/packages/${pk.data.id}/sell`, { patient_id: E, method: 'cash' })).status, 200);
    let ref = refOf(t.db, E);
    assert.deepEqual([ref.status, ref.mode, ref.reward_vnd, ref.source_kind, ref.voucher_id], ['rewarded', 'cash', 100000, 'package_sale', null]);
    const due = (await cashier.get('/api/finance/referral-rewards')).data;
    assert.deepEqual(due.map((x) => [x.id, x.reward_vnd, x.referrer_code]), [[ref.id, 100000, code(D)]]);
    // chi tiền: phiếu chi sổ quỹ (marketing) + đã chi; không chi hai lần; đã thưởng thì không xóa
    const pay = await cashier.post(`/api/finance/referral-rewards/${ref.id}/pay`);
    assert.equal(pay.status, 200, JSON.stringify(pay.data)); assert.match(pay.data.voucher_no, /^PC/);
    const cb = t.db.get("SELECT kind, category, amount FROM fin_cashbook WHERE ref_type = 'referral' AND ref_id = ?", ref.id);
    assert.deepEqual(cb, { kind: 'chi', category: 'marketing', amount: 100000 });
    ref = refOf(t.db, E);
    assert.deepEqual([ref.status, ref.paid_voucher_no], ['paid', pay.data.voucher_no]);
    assert.equal((await cashier.post(`/api/finance/referral-rewards/${ref.id}/pay`)).status, 409);
    assert.equal((await cashier.get('/api/finance/referral-rewards')).data.length, 0);
    assert.equal((await mgr.del(`/api/crm/referrals/${ref.id}`)).status, 409);

    // 2) Phiếu thu: G trả 400k (dưới mức tối thiểu) -> chưa thưởng; trả 800k -> 40.000đ; hoàn trước khi chi -> gỡ, chờ lần sau
    const F = patient(t.db), G = patient(t.db);
    assert.equal((await rec.post('/api/crm/referrals', { referee: code(G), referrer: code(F) })).status, 200);
    assert.equal((await cashier.post('/api/finance/receipts', { visit_id: visit(t.db, G, 400000, 'GTC1'), payments: cash(400000) })).status, 200);
    assert.equal(refOf(t.db, G).status, 'waiting', 'dưới mức tối thiểu 500.000đ');
    const r2 = await cashier.post('/api/finance/receipts', { visit_id: visit(t.db, G, 800000, 'GTC2'), payments: cash(800000) });
    ref = refOf(t.db, G);
    assert.deepEqual([ref.status, ref.reward_vnd, ref.source_ref], ['rewarded', 40000, r2.data.code]);
    await refund(cashier, mgr, r2.data.id, 800000);
    ref = refOf(t.db, G);
    assert.deepEqual([ref.status, ref.reward_vnd], ['waiting', null]); assert.match(ref.flag, /gỡ thưởng/);
    assert.equal((await cashier.get('/api/finance/referral-rewards')).data.length, 0);
    // xóa liên kết đang chờ: chỉ quản lý
    assert.equal((await rec.del(`/api/crm/referrals/${ref.id}`)).status, 403);
    assert.equal((await mgr.del(`/api/crm/referrals/${ref.id}`)).status, 200);
    assert.equal(refOf(t.db, G), undefined);
  } finally { await t.stop(); }
});
