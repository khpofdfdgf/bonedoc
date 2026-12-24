// Khuyến mãi có điều kiện (CRM, modules/crm/ext.js) áp ở thu tiền lượt khám và bán gói (modules/finance), và hoa hồng
// cho người thực hiện (KTV) có ngưỡng, quy tắc riêng từng dịch vụ / gói (modules/hr/pay.js, modules/hr/calc.js).
const test = require('node:test');
const assert = require('node:assert');
const { start } = require('./helper');
const { commissionDetail } = require('../modules/hr/calc');

let seq = 0;
function seed(db) {
  const u = db.get('SELECT id FROM users WHERE username = ?', 'admin').id, n = ++seq;
  const pid = db.run('INSERT INTO patients(code, full_name, dob, gender) VALUES (?,?,?,?)', 'KM' + n, 'Khách Khuyến Mãi ' + n, '1990-01-01', 'female').id;
  const vid = db.run('INSERT INTO visits(code, patient_id, doctor_id, payer, registered_at) VALUES (?,?,?,?,?)', 'LKM' + n, pid, u, 'self', '2026-12-19T08:00').id;
  const sv = (code, price, category = 'exam') => {
    const sid = db.get('SELECT id FROM services WHERE code = ?', code)?.id ?? db.run('INSERT INTO services(code,name,category,price) VALUES (?,?,?,?)', code, 'Dịch vụ ' + code, category, price).id;
    return db.run('INSERT INTO visit_services(visit_id, service_id, quantity, unit_price, status) VALUES (?,?,?,?,?)', vid, sid, 1, price, 'ordered').id;
  };
  return { pid, vid, sv };
}
const openShift = async (c) => { const r = await c.post('/api/finance/shifts/open', { counter: 'Q1', opening_cash: 0 }); assert.ok([200, 409].includes(r.status), JSON.stringify(r.data)); };

test('khuyến mãi: "Áp dụng cho" nhóm / gói, mua bao nhiêu giảm bấy nhiêu, lượt mỗi khách, khách mới, tự áp dụng; bán gói có voucher', async () => {
  const t = await start();
  try {
    const mgr = await t.login('manager'), cashier = await t.login('cashier'), acc = await t.login('accountant');
    await openShift(cashier);
    // kiểm giá trị đầu vào
    const bad = await mgr.post('/api/crm/promotions', { name: 'x', kind: 'percent', value: 5, scope: { codes: 'KHONGCO' } });
    assert.equal(bad.status, 400); assert.match(bad.data.error, /KHONGCO/);
    assert.equal((await mgr.post('/api/crm/promotions', { name: 'x', kind: 'percent', value: 5, scope: { categories: ['abc'] } })).status, 400);
    assert.equal((await mgr.post('/api/crm/promotions', { name: 'x', kind: 'percent', tiers: '1000000:150' })).status, 400, '% bậc quá 100');

    // 1) Chỉ nhóm Xét nghiệm, bậc: từ 300k giảm 10%, từ 1 triệu giảm 20%
    const lab = await mgr.post('/api/crm/promotions', { name: 'XN bậc', kind: 'percent', scope: { categories: ['lab'] }, tiers: '300000:10, 1000000:20' });
    assert.equal(lab.status, 200, JSON.stringify(lab.data));
    assert.deepEqual(lab.data.tiers, [{ min: 300000, value: 10 }, { min: 1000000, value: 20 }]); assert.match(lab.data.scope_label, /Xét nghiệm/);
    const code = (await mgr.post('/api/crm/vouchers', { promotion_id: lab.data.id, count: 1, max_uses: 5 })).data.codes[0];
    const s = seed(t.db); s.sv('KMKB', 200000, 'exam'); s.sv('KMXN', 500000, 'lab');
    const chk = await cashier.get(`/api/finance/vouchers/check?code=${code}&amount=700000&patient_id=${s.pid}&visit_id=${s.vid}`);
    assert.equal(chk.status, 200, JSON.stringify(chk.data)); assert.equal(chk.data.amount, 50000, '10% của 500k xét nghiệm, không tính tiền khám');
    const rc = await cashier.post('/api/finance/receipts', { visit_id: s.vid, voucher_code: code });
    assert.equal(rc.status, 200, JSON.stringify(rc.data)); assert.equal(rc.data.discount, 50000); assert.equal(rc.data.patient_due, 650000);
    // đơn chỉ có tiền khám: không có khoản áp dụng
    const s2 = seed(t.db); s2.sv('KMKB', 200000, 'exam');
    const none = await cashier.post('/api/finance/receipts', { visit_id: s2.vid, voucher_code: code });
    assert.equal(none.status, 409); assert.match(none.data.error, /không có khoản nào phù hợp/);
    // xét nghiệm 1,2 triệu: lên bậc 20%
    const s3 = seed(t.db); s3.sv('KMXN2', 1200000, 'lab');
    assert.equal((await cashier.post('/api/finance/receipts', { visit_id: s3.vid, voucher_code: code })).data.discount, 240000);
    // dưới bậc thấp nhất
    const s4 = seed(t.db); s4.sv('KMXN3', 100000, 'lab');
    const low = await cashier.post('/api/finance/receipts', { visit_id: s4.vid, voucher_code: code });
    assert.equal(low.status, 409); assert.match(low.data.error, /Chưa đạt mức giảm thấp nhất/);

    // 2) Tự áp dụng, chỉ khách mới, mỗi khách 1 lần: giảm 50k cho đơn từ 100k
    const auto = await mgr.post('/api/crm/promotions', { name: 'Khách mới', kind: 'amount', value: 50000, min_amount: 100000, new_patient_only: true, per_patient_max: 1, auto: true });
    assert.equal(auto.status, 200, JSON.stringify(auto.data)); assert.match(auto.data.auto_code, /^TD\d{4}$/);
    const n1 = seed(t.db); n1.sv('KMKB', 200000, 'exam');
    const bill = (await cashier.get(`/api/finance/visits/${n1.vid}/billing`)).data;
    assert.equal(bill.auto_promotion?.code, auto.data.auto_code, 'gợi ý khuyến mãi tự áp dụng'); assert.equal(bill.auto_promotion.discount_vnd, 50000);
    const r1 = await cashier.post('/api/finance/receipts', { visit_id: n1.vid, voucher_code: bill.auto_promotion.code });
    assert.equal(r1.status, 200, JSON.stringify(r1.data)); assert.equal(r1.data.discount, 50000);
    // cùng khách, lượt sau: không còn là khách mới, không gợi ý nữa
    const n2 = { ...seed(t.db) }; t.db.run('UPDATE visits SET patient_id = ? WHERE id = ?', n1.pid, n2.vid); n2.sv('KMKB', 200000, 'exam');
    assert.equal((await cashier.get(`/api/finance/visits/${n2.vid}/billing`)).data.auto_promotion, null);
    const again = await cashier.post('/api/finance/receipts', { visit_id: n2.vid, voucher_code: auto.data.auto_code });
    assert.equal(again.status, 409); assert.match(again.data.error, /hết 1 lượt|khách mới/);
    // tạm dừng chương trình: mã tự áp dụng hết dùng được
    assert.equal((await mgr.put(`/api/crm/promotions/${auto.data.id}`, { status: 'paused' })).status, 200);
    const n3 = seed(t.db); n3.sv('KMKB', 200000, 'exam');
    assert.equal((await cashier.get(`/api/finance/visits/${n3.vid}/billing`)).data.auto_promotion, null);

    // 3) Bán gói: voucher chỉ cho một gói cụ thể (mã gói), bậc theo số tiền đăng ký
    const svcId = t.db.get("SELECT id FROM services WHERE code = 'KMKB'").id;
    const g1 = await acc.post('/api/finance/packages', { code: 'GOIRANG', name: 'Gói răng sứ', price: 20000000, items: [{ service_id: svcId, qty: 5 }] });
    const g2 = await acc.post('/api/finance/packages', { code: 'GOIKHAM', name: 'Gói khám', price: 3000000, items: [{ service_id: svcId, qty: 2 }] });
    assert.equal(g1.status, 200, JSON.stringify(g1.data)); assert.equal(g2.status, 200);
    const pg = await mgr.post('/api/crm/promotions', { name: 'Răng sứ', kind: 'percent', scope: { codes: 'GOIRANG' }, tiers: '10000000:5, 20000000:10', auto: true });
    assert.equal(pg.status, 200, JSON.stringify(pg.data)); assert.match(pg.data.scope_label, /GOIRANG/);
    const buyer = seed(t.db);
    const qt = (await cashier.get(`/api/finance/packages/${g1.data.id}/quote?patient_id=${buyer.pid}`)).data;
    assert.equal(qt.auto?.discount_vnd, 2000000, '20 triệu đạt bậc 10%');
    assert.equal((await cashier.get(`/api/finance/packages/${g2.data.id}/quote?patient_id=${buyer.pid}`)).data.auto, null, 'gói khác không áp dụng');
    const sold = await cashier.post(`/api/finance/packages/${g1.data.id}/sell`, { patient_id: buyer.pid, method: 'cash', voucher_code: qt.auto.code });
    assert.equal(sold.status, 200, JSON.stringify(sold.data)); assert.equal(sold.data.price, 18000000); assert.equal(sold.data.discount, 2000000);
    const row = t.db.get('SELECT price, list_price, discount, discount_code FROM fin_package_sales WHERE id = ?', sold.data.id);
    assert.deepEqual(row, { price: 18000000, list_price: 20000000, discount: 2000000, discount_code: qt.auto.code });
    assert.equal(t.db.get("SELECT amount FROM fin_cashbook WHERE ref_type = 'package_sale' AND ref_id = ?", sold.data.id).amount, 18000000, 'sổ quỹ ghi số thực thu');
    assert.ok(t.db.get('SELECT 1 FROM crm_voucher_uses WHERE ref = ? AND discount_vnd = 2000000', sold.data.voucher_no), 'CRM ghi lượt dùng');
    const wrong = await cashier.post(`/api/finance/packages/${g2.data.id}/sell`, { patient_id: buyer.pid, method: 'cash', voucher_code: qt.auto.code });
    assert.equal(wrong.status, 409, 'mã gói răng sứ không dùng cho gói khác');
  } finally { await t.stop(); }
});

test('hoa hồng: quy tắc riêng gói thắng quy tắc nhóm và chung; người thực hiện (KTV); ngưỡng tổng giá trị', () => {
  const rules = [
    { id: 1, role: 'performer', category: null, service_id: null, type: 'percent', rate: 0.01 },
    { id: 2, role: 'performer', category: 'package', service_id: null, type: 'percent', rate: 0.03 },
    { id: 3, role: 'performer', category: null, service_id: 77, type: 'percent', rate: 0.05, min_total: 20000000 },
    { id: 4, role: 'orderer', category: null, service_id: null, type: 'percent', rate: 0.1 },
  ];
  const L = (o) => ({ role: 'performer', share: 1, ...o, base: o.amount });
  const d = commissionDetail([L({ id: 'a', category: 'lab', amount: 1000000 }), L({ id: 'b', category: 'package', service_id: 50, amount: 2000000 }),
    L({ id: 'c', category: 'package', service_id: 77, amount: 15000000 }), { id: 'd', category: 'lab', amount: 1000000, base: 1000000 }], rules);
  const by = Object.fromEntries(d.lines.map((l) => [l.id, l]));
  assert.equal(by.a.rule_id, 1); assert.equal(by.a.commission, 10000, 'quy tắc chung 1%');
  assert.equal(by.b.rule_id, 2); assert.equal(by.b.commission, 60000, 'nhóm Gói 3%');
  assert.equal(by.c.rule_id, 3); assert.equal(by.c.commission, 0, 'gói riêng 5% nhưng chưa đạt ngưỡng 20 triệu'); assert.equal(by.c.below_min, true);
  assert.equal(by.d.rule_id, 4, 'dòng người chỉ định chỉ dùng quy tắc người chỉ định'); assert.equal(by.d.commission, 100000);
  assert.deepEqual(d.thresholds, [{ rule_id: 3, name: null, min_total: 20000000, total: 15000000, reached: false }]);
  const d2 = commissionDetail([L({ id: 'c', category: 'package', service_id: 77, amount: 15000000 }), L({ id: 'e', category: 'package', service_id: 77, amount: 6000000 })], rules);
  assert.equal(d2.total, 1050000, 'đạt ngưỡng 21 triệu: 5% cả hai dòng'); assert.equal(d2.thresholds[0].reached, true);
});

test('hoa hồng KTV: người nhập kết quả nhận theo quy tắc "người thực hiện", chỉ vai trò KTV, tạm tính ngay trong tháng', async () => {
  const t = await start();
  try {
    const hrU = await t.login('hr'), acc = await t.login('accountant'), ktv = await t.login('technician'), nurse = await t.login('nurse');
    for (const [u, n] of [[ktv, 1], [nurse, 2]]) {
      const r = await hrU.post('/api/hr/employees', { user_id: u.userId, full_name: 'NV KTV ' + n, dob: '1990-01-01', national_id: String(200000000000 + n * 7919), join_date: '2020-01-01', position: 'KTV', bank_account: '99' + n, bank_name: 'VCB' });
      assert.equal(r.status, 200, JSON.stringify(r.data));
    }
    const bad = await acc.post('/api/hr/commission-rules', { role: 'performer', service_code: 'KHONGCO', rate: 0.05 });
    assert.equal(bad.status, 400); assert.equal(bad.data.field, 'service_code');
    const rule = await acc.post('/api/hr/commission-rules', { name: 'KTV XN', role: 'performer', staff_role: 'technician', category: 'lab', rate: 0.05, min_total: 1000000 });
    assert.equal(rule.status, 200, JSON.stringify(rule.data));
    const listed = (await acc.get('/api/hr/commission-rules')).data.find((x) => x.id === rule.data.id);
    assert.deepEqual([listed.role, listed.staff_role, listed.min_total, listed.category], ['performer', 'technician', 1000000, 'lab']);
    // hai xét nghiệm tháng này: KTV nhập kết quả một ca 600k, điều dưỡng nhập một ca 600k
    const today = new Date(Date.now() - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 16);
    const s = seed(t.db);
    const mk = (by) => { const vs = s.sv('KMXNK', 600000, 'lab'); t.db.run("UPDATE visit_services SET status = 'done', result_at = ? WHERE id = ?", today, vs); t.db.run('INSERT INTO clinical_order_results(visit_service_id, result_by) VALUES (?,?)', vs, by); return vs; };
    mk(ktv.userId); mk(nurse.userId);
    let my = (await ktv.get('/api/hr/my-commission')).data;
    assert.equal(my.employee, true); assert.equal(my.total, 0, 'mới 600k, chưa đạt ngưỡng 1 triệu');
    assert.deepEqual(my.thresholds.map((x) => [x.min_total, x.total, x.reached]), [[1000000, 600000, false]]);
    mk(ktv.userId);
    my = (await ktv.get('/api/hr/my-commission')).data;
    assert.equal(my.total, 60000, 'đạt 1,2 triệu: 5%'); assert.ok(my.lines.every((l) => l.role === 'performer'));
    assert.equal((await nurse.get('/api/hr/my-commission')).data.total, 0, 'quy tắc chỉ cho vai trò KTV');
  } finally { await t.stop(); }
});
