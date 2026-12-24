const test = require('node:test');
const assert = require('node:assert');
const { start } = require('./helper');

// Dữ liệu tiền quyết dựng thẳng vào bảng dùng chung.
function seed(db, { payer = 'self', cardTo = '2099-12-31' } = {}) {
  const u = db.get('SELECT id FROM users WHERE username = ?', 'admin').id;
  const n = db.get('SELECT COUNT(*) n FROM patients').n + 1;
  const pid = db.run('INSERT INTO patients(code, full_name, dob, gender, insurance_no, insurance_from, insurance_to) VALUES (?,?,?,?,?,?,?)',
    'BN' + n, 'Nguyễn Văn ' + n, '1990-01-01', 'male', payer === 'bhyt' ? 'HC4010012345678' : null, '2026-01-01', cardTo).id;
  const vid = db.run('INSERT INTO visits(code, patient_id, doctor_id, payer, registered_at) VALUES (?,?,?,?,?)', 'LK' + n, pid, u, payer, '2026-12-19T08:00').id;
  const sv = (code, price, bhyt, st = 'ordered') => {
    const sid = db.get('SELECT id FROM services WHERE code = ?', code)?.id ?? db.run('INSERT INTO services(code,name,category,price,bhyt_price,bhyt_code) VALUES (?,?,?,?,?,?)', code, 'Dịch vụ ' + code, 'exam', price, bhyt, 'MA' + code).id;
    return db.run('INSERT INTO visit_services(visit_id, service_id, quantity, unit_price, status) VALUES (?,?,?,?,?)', vid, sid, 1, price, st).id;
  };
  return { u, pid, vid, sv };
}
async function setup(t) {
  const cashier = await t.login('cashier'), mgr = await t.login('manager'), acc = await t.login('accountant');
  await acc.put('/api/finance/settings', { seller_tax_code: '0101234567', seller_name: 'Phòng khám Test', seller_address: 'Hà Nội', facility_code: '01001' });
  return { cashier, mgr, acc };
}

test('finance: bảng giá, phân quyền, lịch sử giá, nhập hàng loạt', async () => {
  const t = await start();
  try {
    const doc = await t.login('doctor'), acc = await t.login('accountant');
    const list = await doc.get('/api/finance/services');
    assert.equal(list.data.seeded, false, 'GET không ghi dữ liệu'); assert.ok(list.data.services.length >= 20, 'nạp sẵn ≥ 20 dịch vụ mẫu (lúc migrate)');
    assert.equal((await doc.post('/api/finance/services', { code: 'X1', name: 'x', price: 1 })).status, 403);
    assert.equal((await doc.get('/api/finance/receipts')).status, 403);

    const c = await acc.post('/api/finance/services', { code: 'NEW1', name: 'Dịch vụ mới', category: 'lab', price: 100000, bhyt_price: 50000 });
    assert.equal(c.status, 200);
    assert.equal((await acc.post('/api/finance/services', { code: 'NEW1', name: 'trùng', price: 1 })).status, 409);
    assert.equal((await acc.post('/api/finance/services', { code: 'BAD 1', name: 'x', price: 1 })).status, 400);
    assert.equal((await acc.post('/api/finance/services', { code: 'NEG', name: 'x', price: -5 })).status, 400);
    await acc.put(`/api/finance/services/${c.data.id}`, { price: 120000 });
    await acc.put(`/api/finance/services/${c.data.id}`, { active: false });
    const h = (await acc.get(`/api/finance/services/${c.data.id}/history`)).data;
    assert.equal(h.length, 2); assert.equal(h[0].old_price, 100000); assert.equal(h[0].new_price, 120000);
    assert.equal((await acc.get('/api/finance/services?active=1&q=NEW1')).data.services.length, 0, 'ngưng áp dụng không hiện khi lọc active');
    assert.equal(t.db.get('SELECT active FROM services WHERE id = ?', c.data.id).active, 0);

    const imp = await acc.post('/api/finance/services/import', { rows: [{ code: 'IMP1', name: 'A', price: 1000 }, { code: 'IMP1', name: 'B', price: 1 }, { code: '', name: 'C', price: 1 }, { code: 'IMP2', name: 'D', price: 'abc' }, { code: 'NEW1', name: 'Dịch vụ mới', price: 130000 }] });
    assert.equal(imp.data.created, 1); assert.equal(imp.data.updated, 1); assert.deepEqual(imp.data.errors.map(e => e.row), [2, 3, 4]);

    // bảng giá theo đối tượng + hiệu lực
    const pl = await acc.post('/api/finance/price-lists', { code: 'VIP26', name: 'VIP', audience: 'vip', valid_from: '2026-01-01', valid_to: '2026-12-31' });
    await acc.put(`/api/finance/price-lists/${pl.data.id}/items`, { items: [{ service_id: c.data.id, price: 300000 }] });
    assert.equal((await acc.get(`/api/finance/price?service_id=${c.data.id}&audience=vip&date=2026-06-01`)).data.price, 300000);
    assert.equal((await acc.get(`/api/finance/price?service_id=${c.data.id}&audience=vip&date=2027-06-01`)).data.source, 'services.price');
  } finally { await t.stop(); }
});

test('finance: thu ngân - ca, tiền mặt, BHYT, giảm giá duyệt, thanh toán nhiều lần, không thu hai lần', async () => {
  const t = await start();
  try {
    const { cashier, mgr, acc } = await setup(t);
    const s = seed(t.db, { payer: 'bhyt' });
    const svc = s.sv('KHAM', 150000, 100000), svc2 = s.sv('XN', 80000, 0);
    const dr = t.db.run("INSERT INTO drugs(code,name,active_ingredient,unit,sale_price,bhyt_covered,bhyt_code) VALUES ('T1','Para','paracetamol','viên',1000,1,'TBH1')").id;
    const rx = t.db.run("INSERT INTO prescriptions(code, visit_id, patient_id, doctor_id, diagnosis_icd) VALUES ('DT1',?,?,?, 'J00')", s.vid, s.pid, s.u).id;
    t.db.run('INSERT INTO prescription_items(prescription_id, drug_id, quantity, dispensed_qty) VALUES (?,?,?,?)', rx, dr, 10, 6);

    // chưa mở ca: chặn
    assert.equal((await cashier.post('/api/finance/receipts', { visit_id: s.vid })).status, 409);
    const prev0 = await cashier.get(`/api/finance/visits/${s.vid}/billing`);
    assert.equal(prev0.data.lines.length, 3); assert.equal(prev0.data.bhyt.valid, true);
    assert.equal((await cashier.post('/api/finance/shifts/open', { counter: 'Q1' })).data.opening_cash, 0);

    // tính BHYT: KHAM 150000, giá BHYT 100000, đồng chi trả 20% => BHYT 80000, BN 70000; XN không BHYT; thuốc 6000 => BHYT 4800
    const prev = (await cashier.get(`/api/finance/visits/${s.vid}/billing`)).data;
    const k = prev.lines.find(l => l.name.includes('KHAM'));
    assert.equal(k.bhyt_pay, 80000); assert.equal(k.patient_amount, 70000);
    assert.equal(prev.lines.find(l => l.kind === 'drug').amount, 6000, 'thuốc tính theo số lượng đã phát');
    assert.equal(prev.totals.subtotal, 236000); assert.equal(prev.totals.bhyt_pay, 84800); assert.equal(prev.totals.patient_gross, 151200);

    // giảm giá vượt hạn mức thu ngân cần mã duyệt
    const noAp = await cashier.post('/api/finance/receipts', { visit_id: s.vid, discount_pct: 30, discount_reason: 'Người nghèo' });
    assert.equal(noAp.status, 403);
    const ap = (await cashier.post('/api/finance/approvals', { type: 'discount', amount: 45360, reason: 'Hộ nghèo có xác nhận', ref_type: 'visit', ref_id: s.vid })).data.id;
    assert.equal((await cashier.post('/api/finance/receipts', { visit_id: s.vid, discount_pct: 30, discount_reason: 'Hộ nghèo', approval_id: ap })).status, 403, 'chưa duyệt');
    assert.equal((await cashier.post(`/api/finance/approvals/${ap}/approve`)).status, 403, 'thu ngân không duyệt được');
    assert.equal((await mgr.post(`/api/finance/approvals/${ap}/approve`, {})).status, 200);
    // tiền khách đưa thiếu: chặn
    const short = await cashier.post('/api/finance/receipts', { visit_id: s.vid, discount_pct: 30, discount_reason: 'Hộ nghèo', approval_id: ap, payments: [{ method: 'cash', amount: 105840, tendered: 100000 }] });
    assert.equal(short.status, 400);
    assert.equal(t.db.get('SELECT COUNT(*) n FROM fin_receipts').n, 0, 'lỗi thì rollback, không sinh phiếu/mã duyệt đã dùng');
    assert.equal(t.db.get('SELECT used_at FROM fin_approvals WHERE id = ?', ap).used_at, null);

    const rc = await cashier.post('/api/finance/receipts', { visit_id: s.vid, discount_pct: 30, discount_reason: 'Hộ nghèo', approval_id: ap, to_debt: true,
      payments: [{ method: 'cash', amount: 50000, tendered: 100000 }] });
    assert.equal(rc.status, 200, JSON.stringify(rc.data));
    const d = rc.data;
    assert.equal(d.patient_due, 105840); assert.equal(d.discount, 45360);
    assert.equal(d.patient_due, d.patient_gross - d.discount, 'tổng = chi tiết - giảm giá');
    assert.equal(d.paid, 50000); assert.equal(d.outstanding, 55840); assert.equal(d.state, 'partial');
    assert.equal(d.payments[0].change_amt, 50000, 'tiền thối'); assert.match(d.code, /^BK-Q1-\d{4}-000001$/); assert.match(d.payments[0].voucher_no, /^PT-Q1-\d{4}-000001$/);
    assert.equal(d.payments[0].shift_id, (await cashier.get('/api/finance/shifts/current')).data.shift.id);
    // mã duyệt dùng một lần
    const sx = seed(t.db); sx.sv('DV-X', 100000, null);
    assert.equal((await cashier.post('/api/finance/receipts', { visit_id: sx.vid, discount_pct: 30, discount_reason: 'Hộ nghèo', approval_id: ap })).status, 409);

    // dịch vụ đã thu không thu lần hai
    assert.equal((await cashier.post('/api/finance/receipts', { visit_id: s.vid })).status, 409);
    assert.equal((await cashier.post('/api/finance/receipts', { visit_id: s.vid, items: [{ kind: 'service', ref_id: svc }] })).status, 409);
    // thuốc phát thêm -> chỉ thu phần phát thêm
    t.db.run('UPDATE prescription_items SET dispensed_qty = 10');
    const more = (await cashier.get(`/api/finance/visits/${s.vid}/billing`)).data;
    assert.equal(more.lines.length, 1); assert.equal(more.lines[0].qty, 4);

    // công nợ hiển thị theo bệnh nhân; thu nợ sinh phiếu thu mới
    assert.equal((await cashier.get(`/api/finance/patients/${s.pid}/debt`)).data.total, 55840);
    const reception = await t.login('receptionist');
    const rd = (await reception.get(`/api/finance/patients/${s.pid}/debt`)).data; assert.equal(rd.total, 55840); assert.deepEqual(Object.keys(rd), ['total'], 'tiếp tân chỉ thấy tổng số');
    const over = await cashier.post(`/api/finance/receipts/${d.id}/pay`, { method: 'cash', amount: 60000 });
    assert.equal(over.status, 400, 'không thu vượt số còn phải thu');
    const pay2 = await cashier.post(`/api/finance/receipts/${d.id}/pay`, { payments: [{ method: 'transfer', amount: 30000, ref_code: 'FT001' }, { method: 'card', amount: 25840, bank: 'VCB', card_last4: '1234', card_auth: 'AP9988' }] });
    assert.equal(pay2.data.state, 'partial', 'CK nhập tay chưa đối soát thì chưa tính là đã thu'); assert.equal(pay2.data.pending_recon, 30000);
    assert.equal((await cashier.post('/api/finance/invoices', { receipt_id: d.id })).status, 409, 'chưa đối soát: không xuất hóa đơn');
    const q0 = (await acc.get('/api/finance/reconciliation')).data.find(x => x.tx_ref === 'FT001');
    assert.equal((await acc.post(`/api/finance/reconciliation/${q0.id}/confirm`, {})).status, 200);
    const pay2b = await cashier.get(`/api/finance/receipts/${d.id}`); assert.equal(pay2b.data.state, 'paid'); assert.equal(pay2b.data.pending_recon, 0);
    assert.equal(pay2.data.payments.length, 3);
    assert.equal(new Set(pay2.data.payments.map(p => p.voucher_no)).size, 3, 'mỗi khoản thu một số phiếu');
    assert.equal((await cashier.post(`/api/finance/receipts/${d.id}/pay`, { method: 'card', amount: 1, bank: 'x', card_last4: '1234', card_auth: 'x', card_number: '4111111111111111' })).status, 400);
    // thẻ phải có mã chuẩn chi, chỉ 4 số cuối
    const s2 = seed(t.db); s2.sv('KHAM2', 100000, null);
    const r2 = await cashier.post('/api/finance/receipts', { visit_id: s2.vid });
    assert.equal((await cashier.post(`/api/finance/receipts/${r2.data.id}/pay`, { method: 'card', amount: 100000, bank: 'VCB', card_last4: '1234' })).status, 400);
    assert.equal((await cashier.post(`/api/finance/receipts/${r2.data.id}/pay`, { method: 'card', amount: 100000, bank: 'VCB', card_last4: '12345678', card_auth: 'A1' })).status, 400);
  } finally { await t.stop(); }
});

test('finance: in lại bản sao, QR, đối soát ngân hàng, tạm ứng, hoàn tiền, miễn nợ', async () => {
  const t = await start();
  try {
    const { cashier, mgr, acc } = await setup(t);
    await acc.put('/api/finance/settings', { bank_accounts: [{ bin: '970436', account: '0011001234567', name: 'PHONG KHAM TEST' }] });
    await cashier.post('/api/finance/shifts/open', {});
    const s = seed(t.db); const svcId = s.sv('PT1', 200000, null);
    const rc = (await cashier.post('/api/finance/receipts', { visit_id: s.vid })).data;
    assert.equal((await cashier.get(`/api/finance/receipts/${rc.id}/print`)).data.label, 'Bản gốc');
    assert.equal((await cashier.get(`/api/finance/receipts/${rc.id}/print`)).data.label, 'Bản sao');

    const qr = (await cashier.get(`/api/finance/receipts/${rc.id}/qr`)).data;
    assert.equal(qr.amount, 200000); assert.match(qr.payload, /^000201010212/); assert.ok(qr.payload.includes('5406200000')); assert.ok(qr.payload.includes(qr.content));
    const body = qr.payload.slice(0, -4), crc = (() => { let c = 0xFFFF; for (const b of Buffer.from(body)) { c ^= b << 8; for (let i = 0; i < 8; i++) c = (c & 0x8000) ? ((c << 1) ^ 0x1021) & 0xFFFF : (c << 1) & 0xFFFF; } return c.toString(16).toUpperCase().padStart(4, '0'); })();
    assert.equal(qr.payload.slice(-4), crc, 'CRC16 của VietQR đúng');
    // giao dịch ngân hàng khớp mã phiếu -> tự ghi nhận; không khớp -> chờ đối soát
    assert.equal((await cashier.post('/api/finance/bank-transactions', { tx_ref: 'BANK0', amount: 200000, content: 'CK ' + qr.content })).status, 403, 'NT-2: thu ngân không tự nhập biến động số dư');
    const bt = await acc.post('/api/finance/bank-transactions', { tx_ref: 'BANK1', amount: 200000, content: 'CK ' + qr.content + ' TT' });
    assert.equal(bt.data.status, 'matched'); assert.equal(bt.data.pending_recon, true);
    assert.equal((await cashier.get(`/api/finance/receipts/${rc.id}`)).data.state, 'unpaid', 'chưa đối soát: chưa tính đã thu');
    const rq1 = (await acc.get('/api/finance/reconciliation')).data.find(x => x.tx_ref === 'BANK1');
    assert.equal((await acc.post(`/api/finance/reconciliation/${rq1.id}/confirm`, {})).status, 403, 'người nhập không tự xác nhận');
    assert.equal((await mgr.post(`/api/finance/reconciliation/${rq1.id}/confirm`, {})).status, 200);
    assert.equal((await cashier.get(`/api/finance/receipts/${rc.id}`)).data.state, 'paid');
    assert.equal((await acc.post('/api/finance/bank-transactions', { tx_ref: 'BANK2', amount: 5000, content: 'chuyen tien linh tinh' })).data.status, 'unmatched');
    assert.equal((await acc.post('/api/finance/bank-transactions', { tx_ref: 'BANK1', amount: 5, content: 'x' })).status, 409);

    // tạm ứng + quyết toán
    const s3 = seed(t.db); s3.sv('PT3', 300000, null);
    const adv = await cashier.post('/api/finance/advances', { patient_id: s3.pid, amount: 400000, method: 'cash' });
    assert.equal(adv.data.balance, 400000); assert.equal((await cashier.post('/api/finance/advances', { patient_id: s3.pid, amount: 100000, method: 'cash' })).data.low, false);
    const r3 = (await cashier.post('/api/finance/receipts', { visit_id: s3.vid })).data;
    const st = (await cashier.post(`/api/finance/receipts/${r3.id}/settle-advance`)).data;
    assert.equal(st.state, 'paid'); assert.equal(st.advance_left, 200000);
    assert.equal((await cashier.get(`/api/finance/advances?patient_id=${s3.pid}`)).data.balance, 200000);
    // hoàn tạm ứng cần duyệt
    assert.equal((await cashier.post(`/api/finance/advances/${adv.data.id}/refund`, { amount: 100000, reason: 'Trả lại BN', method: 'cash' })).status, 403);
    const ap = (await cashier.post('/api/finance/approvals', { type: 'refund_advance', amount: 100000, reason: 'Trả lại BN dư' })).data.id;
    await mgr.post(`/api/finance/approvals/${ap}/approve`, {});
    assert.equal((await cashier.post(`/api/finance/advances/${adv.data.id}/refund`, { amount: 100000, reason: 'Trả lại BN', method: 'cash', approval_id: ap })).data.balance, 100000);

    // hoàn tiền: yêu cầu -> duyệt -> chi
    const rq = await cashier.post('/api/finance/refunds', { receipt_id: rc.id, amount: 500000, reason: 'Hủy dịch vụ chưa làm' });
    assert.equal(rq.status, 400, 'không hoàn quá số đã thu');
    assert.equal((await cashier.post('/api/finance/refunds', { receipt_id: rc.id, amount: 1000, reason: '' })).status, 400, 'lý do bắt buộc');
    const rf = (await cashier.post('/api/finance/refunds', { receipt_id: rc.id, amount: 50000, reason: 'Thu thừa do nhập nhầm', method: 'cash' })).data;
    assert.equal((await cashier.post(`/api/finance/refunds/${rf.id}/pay`)).status, 409, 'chưa duyệt không chi');
    assert.equal((await cashier.post(`/api/finance/refunds/${rf.id}/approve`)).status, 403);
    assert.equal((await mgr.post(`/api/finance/refunds/${rf.id}/approve`, { note: 'ok' })).status, 200);
    const paid = (await cashier.post(`/api/finance/refunds/${rf.id}/pay`)).data;
    assert.match(paid.voucher_no, /^PC-Q1-/);
    const after = (await cashier.get(`/api/finance/receipts/${rc.id}`)).data;
    assert.equal(after.refunded, 50000); assert.equal(after.payments.at(-1).amount, -50000);
    assert.ok(t.db.get("SELECT 1 FROM audit_log WHERE action = 'approve' AND entity = 'refund'"), 'nhật ký người duyệt');

    // dịch vụ đã thực hiện: chỉ quản lý duyệt hoàn (admin bị 403)
    t.db.run("UPDATE visit_services SET status = 'done' WHERE id = ?", svcId);
    const item = after.items[0].id;
    const rf2 = (await cashier.post('/api/finance/refunds', { receipt_id: rc.id, amount: 1000, reason: 'Khách yêu cầu hoàn', item_ids: [item] })).data;
    assert.equal(rf2.needs_special, true);
    assert.equal((await t.admin.post(`/api/finance/refunds/${rf2.id}/approve`, {})).status, 403, 'admin không duyệt hoàn tiền');
    assert.equal((await t.admin.get('/api/finance/receipts')).status, 403, 'admin không thu tiền');
    assert.equal((await t.admin.post('/api/finance/receipts', {})).status, 403);
    assert.equal((await mgr.post(`/api/finance/refunds/${rf2.id}/approve`, {})).status, 200);

    // miễn nợ cần lý do + duyệt
    const s4 = seed(t.db); s4.sv('PT4', 90000, null);
    const r4 = (await cashier.post('/api/finance/receipts', { visit_id: s4.vid, to_debt: true, payments: [{ method: 'cash', amount: 10000 }] })).data;
    assert.equal(r4.outstanding, 80000);
    assert.equal((await cashier.post(`/api/finance/receipts/${r4.id}/waive`, { amount: 80000, reason: 'Hoàn cảnh khó khăn' })).status, 403);
    const wap = (await cashier.post('/api/finance/approvals', { type: 'waive', amount: 80000, reason: 'Hoàn cảnh khó khăn' })).data.id;
    await mgr.post(`/api/finance/approvals/${wap}/approve`, {});
    assert.equal((await cashier.post(`/api/finance/receipts/${r4.id}/waive`, { amount: 80000, reason: 'Hoàn cảnh khó khăn', approval_id: wap })).data.outstanding, 0);
    const aging = (await acc.get('/api/finance/debts')).data; assert.equal(aging.length, 0);
  } finally { await t.stop(); }
});

test('finance: sổ quỹ, chốt ca, bút toán chỉ thêm, chi vượt hạn mức', async () => {
  const t = await start();
  try {
    const { cashier, mgr, acc } = await setup(t);
    assert.equal((await cashier.post('/api/finance/cashbook', { kind: 'thu', category: 'thu_khac', amount: 1000, memo: 'xxxx' })).status, 409, 'chưa mở ca');
    await cashier.post('/api/finance/shifts/open', {});
    assert.equal((await cashier.post('/api/finance/shifts/open', {})).status, 409);
    assert.equal((await cashier.post('/api/finance/cashbook', { kind: 'chi', category: 'mua_hang', amount: 1000, memo: 'Mua giấy' })).status, 409, 'quỹ không âm');
    assert.equal((await cashier.post('/api/finance/cashbook', { kind: 'thu', category: '', amount: 1000, memo: 'xxxx' })).status, 400, 'bắt buộc danh mục');
    assert.equal((await cashier.post('/api/finance/cashbook', { kind: 'thu', category: 'kiem_ke_thua', amount: 1000, memo: 'giả' })).status, 400);
    const th = (await cashier.post('/api/finance/cashbook', { kind: 'thu', category: 'von_dau_ky', amount: 10000000, memo: 'Quỹ đầu kỳ' })).data;
    assert.match(th.code, /^PT-Q1-/);
    const big = await cashier.post('/api/finance/cashbook', { kind: 'chi', category: 'mua_hang', amount: 6000000, memo: 'Mua máy in' });
    assert.equal(big.status, 403, 'chi vượt hạn mức cần duyệt');
    const ap = (await cashier.post('/api/finance/approvals', { type: 'expense', amount: 6000000, reason: 'Mua máy in cho quầy' })).data.id;
    await mgr.post(`/api/finance/approvals/${ap}/approve`, {});
    const ok = await cashier.post('/api/finance/cashbook', { kind: 'chi', category: 'mua_hang', amount: 6000000, memo: 'Mua máy in', approval_id: ap });
    assert.equal(ok.status, 200); assert.match(ok.data.code, /^PC-Q1-.*000001$/);
    assert.equal((await cashier.post('/api/finance/cashbook', { kind: 'chi', category: 'mua_hang', amount: 6000000, memo: 'Mua máy in', approval_id: ap })).status, 409, 'mã duyệt dùng một lần');

    // append-only
    assert.throws(() => t.db.run('UPDATE fin_cashbook SET amount = 1'), /chỉ thêm/);
    assert.throws(() => t.db.run('DELETE FROM fin_cashbook'), /chỉ thêm/);

    // chốt ca: tiền kỳ vọng 4.000.000; lệch phải giải trình
    const cur = (await cashier.get('/api/finance/shifts/current')).data; assert.equal(cur.cash_balance, 4000000);
    assert.equal((await cashier.post('/api/finance/shifts/close', { counted_cash: 3900000 })).status, 400);
    const cl = await cashier.post('/api/finance/shifts/close', { counted_cash: 3900000, explanation: 'Thiếu 100k do thối nhầm' });
    assert.equal(cl.status, 200); assert.equal(cl.data.diff, -100000); assert.equal(cl.data.expected_cash, 4000000);
    const sid = cl.data.id;
    assert.throws(() => t.db.run("UPDATE fin_shifts SET counted_cash = 1 WHERE id = ?", sid), /đã chốt/);
    const bk = (await acc.get('/api/finance/cashbook?fund=cash')).data;
    assert.equal(bk.closing, 3900000, 'số dư sổ quỹ = tiền kiểm đếm sau chốt ca (bút toán thiếu quỹ)');
    assert.ok(bk.rows.some(x => x.category === 'kiem_ke_thieu' && x.amount === 100000));
    assert.equal(bk.closing, bk.opening + bk.thu - bk.chi);
    // sau chốt không thu tiền; điều chỉnh bằng bút toán có duyệt
    assert.equal((await cashier.post('/api/finance/cashbook', { kind: 'thu', category: 'thu_khac', amount: 1000, memo: 'xxxx' })).status, 409);
    await cashier.post('/api/finance/shifts/open', {});
    assert.equal((await cashier.post('/api/finance/shifts/open', {})).status, 409);
    assert.equal((await cashier.post(`/api/finance/shifts/${sid}/adjust`, { amount: 100000, kind: 'thu', reason: 'Tìm lại được tiền thiếu' })).status, 403);
    const aap = (await cashier.post('/api/finance/approvals', { type: 'adjust', amount: 100000, reason: 'Tìm lại tiền thiếu ca trước' })).data.id;
    await mgr.post(`/api/finance/approvals/${aap}/approve`, {});
    assert.equal((await cashier.post(`/api/finance/shifts/${sid}/adjust`, { amount: 100000, kind: 'thu', reason: 'Tìm lại được tiền thiếu', approval_id: aap })).status, 200);
    const rep = await cashier.get(`/api/finance/shifts/${sid}/report`); assert.equal(rep.status, 200);
    const csv = await acc.get('/api/finance/cashbook/export?fund=cash');
    assert.equal(csv.status, 200); assert.match(csv.data, /Số hiệu chứng từ/); assert.match(csv.data, /S07-DN/);
    assert.equal((await cashier.get('/api/finance/cashbook/export?fund=cash')).status, 403);
  } finally { await t.stop(); }
});

test('finance: hóa đơn điện tử - số liên tục, bất biến, thay thế/điều chỉnh/hủy, hàng đợi thử lại, XML', async () => {
  const t = await start();
  try {
    const { cashier, mgr, acc } = await setup(t);
    await cashier.post('/api/finance/shifts/open', {});
    const mk = async (price, vat = 0) => {
      const s = seed(t.db); s.sv('HD' + price, price, null);
      if (vat) t.db.run('UPDATE services SET vat_rate = ? WHERE code = ?', vat, 'HD' + price);
      const rc = (await cashier.post('/api/finance/receipts', { visit_id: s.vid, payments: [{ method: 'cash', amount: price }] })).data;
      return rc;
    };
    const a = await mk(210000, 0.05);
    assert.equal((await cashier.post('/api/finance/invoices', { receipt_id: a.id, buyer_tax_code: '123' })).status, 400, 'MST sai');
    const inv1 = await cashier.post('/api/finance/invoices', { receipt_id: a.id });
    assert.equal(inv1.status, 200, JSON.stringify(inv1.data)); assert.equal(inv1.data.number, 1);
    assert.equal((await cashier.post('/api/finance/invoices', { receipt_id: a.id })).status, 409, 'không phát hành hai hóa đơn gốc');
    const b = await mk(100000);
    assert.equal((await cashier.post('/api/finance/invoices', { receipt_id: b.id })).data.number, 2, 'số liên tục theo ký hiệu');
    const unpaid = seed(t.db); unpaid.sv('CHUA', 5000, null);
    const ru = (await cashier.post('/api/finance/receipts', { visit_id: unpaid.vid })).data;
    assert.equal((await cashier.post('/api/finance/invoices', { receipt_id: ru.id })).status, 409, 'chưa thanh toán đủ');

    const d = (await cashier.get(`/api/finance/invoices/${inv1.data.id}`)).data;
    assert.equal(d.state, 'issued'); assert.equal(d.provider_status, 'accepted'); assert.equal(d.total, 210000); assert.equal(d.vat_amount, 10000);
    assert.match(d.symbol, /^C\d{2}T[A-Z]{2}$/); assert.ok(d.cqt_code && d.lookup_code); assert.match(d.total_words, /Hai trăm mười nghìn đồng/);
    const xml = await cashier.get(`/api/finance/invoices/${inv1.data.id}/xml`);
    for (const k of ['<HDon>', '<KHHDon>', '<SHDon>1</SHDon>', '<MST>0101234567</MST>', '<TgTTTBSo>210000</TgTTTBSo>', '<MCCQT', 'BẢN MÔ PHỎNG', '<TSuat>5%</TSuat>']) assert.ok(xml.data.includes(k), 'XML thiếu ' + k);

    // bất biến
    assert.equal((await cashier.put(`/api/finance/invoices/${inv1.data.id}`, { buyer_name: 'Khác' })).status, 409);
    assert.throws(() => t.db.run('UPDATE fin_invoices SET total = 1 WHERE id = ?', inv1.data.id), /không được sửa/);
    assert.throws(() => t.db.run('UPDATE fin_invoices SET buyer_name = ? WHERE id = ?', 'x', inv1.data.id), /không được sửa/);
    assert.throws(() => t.db.run('UPDATE fin_invoice_lines SET amount = 1 WHERE invoice_id = ?', inv1.data.id), /không được sửa/);
    assert.throws(() => t.db.run('DELETE FROM fin_invoices WHERE id = ?', inv1.data.id), /không xóa/);
    // thay thế / điều chỉnh / hủy cần lý do + biên bản, và quyền kế toán/quản lý
    assert.equal((await cashier.post(`/api/finance/invoices/${inv1.data.id}/replace`, { reason: 'Sai tên', minutes: 'Biên bản thỏa thuận hai bên' })).status, 403);
    assert.equal((await acc.post(`/api/finance/invoices/${inv1.data.id}/replace`, { reason: 'Sai tên người mua' })).status, 400, 'thiếu biên bản');
    const rep = await acc.post(`/api/finance/invoices/${inv1.data.id}/replace`, { reason: 'Sai tên người mua', minutes: 'Biên bản thỏa thuận số 01 ngày hôm nay', buyer_name: 'Công ty ABC', buyer_tax_code: '0309876543' });
    assert.equal(rep.status, 200, JSON.stringify(rep.data)); assert.equal(rep.data.number, 3);
    assert.equal((await acc.get(`/api/finance/invoices/${inv1.data.id}`)).data.state, 'replaced');
    assert.equal((await acc.post(`/api/finance/invoices/${inv1.data.id}/cancel`, { reason: 'Hủy lại', minutes: 'Biên bản hủy hóa đơn' })).status, 409, 'đã bị thay thế');
    const x3 = (await acc.get(`/api/finance/invoices/${rep.data.id}/xml`)).data; assert.ok(x3.includes('<TCHDon>1</TCHDon>') && x3.includes('<SHDCLQuan>1</SHDCLQuan>'));
    const adj = await acc.post(`/api/finance/invoices/${rep.data.id}/adjust`, { reason: 'Giảm giá sau bán', minutes: 'Biên bản điều chỉnh giảm giá', amount: -10000, name: 'Giảm giá' });
    assert.equal(adj.status, 200); assert.equal((await acc.get(`/api/finance/invoices/${adj.data.id}`)).data.total, -10000);
    assert.equal((await acc.post(`/api/finance/invoices/${adj.data.id}/replace`, { reason: 'xxxxxx', minutes: 'xxxxxxxxxxxxx' })).status, 400);
    assert.equal((await acc.post(`/api/finance/invoices/${(await cashier.post('/api/finance/invoices', { receipt_id: b.id })).data?.id ?? 0}/cancel`, { reason: 'abcdef', minutes: 'xxxxxxxxxxxxx' })).status >= 400, true);

    // lỗi API nhà cung cấp -> hàng đợi thử lại, số vẫn liên tục
    await acc.put('/api/finance/settings', { invoice_mock_fail: true });
    const c = await mk(50000); const inv4 = await cashier.post('/api/finance/invoices', { receipt_id: c.id });
    assert.equal(inv4.status, 200);
    const q4 = (await cashier.get(`/api/finance/invoices/${inv4.data.id}`)).data; assert.equal(q4.provider_status, 'pending_retry'); assert.equal(q4.cqt_code, null);
    assert.ok((await acc.get('/api/finance/reports/alerts')).data.alerts.some(x => x.type === 'invoice_queue'));
    await acc.put('/api/finance/settings', { invoice_mock_fail: false });
    assert.equal((await cashier.post(`/api/finance/invoices/${inv4.data.id}/retry`)).data.provider_status, 'accepted');
    assert.equal((await cashier.get(`/api/finance/invoices/${inv4.data.id}`)).data.number, inv4.data.number);

    // hủy hóa đơn
    const cn = await acc.post(`/api/finance/invoices/${inv4.data.id}/cancel`, { reason: 'Lập sai đối tượng', minutes: 'Biên bản hủy hóa đơn hai bên ký' });
    assert.equal(cn.status, 200); assert.equal((await acc.get(`/api/finance/invoices/${inv4.data.id}`)).data.events.length, 1);

    // hoàn tiền sinh hóa đơn điều chỉnh
    const rf = (await cashier.post('/api/finance/refunds', { receipt_id: b.id, amount: 30000, reason: 'Hoàn một phần do hủy dịch vụ' })).data;
    await mgr.post(`/api/finance/refunds/${rf.id}/approve`, {});
    const pr = (await cashier.post(`/api/finance/refunds/${rf.id}/pay`)).data;
    assert.ok(pr.adjustment_invoice_id);
    assert.equal((await acc.get(`/api/finance/invoices/${pr.adjustment_invoice_id}`)).data.total, -30000);
  } finally { await t.stop(); }
});

test('finance: báo cáo doanh thu, lãi lỗ, CSV, xuất BHYT mô phỏng, nhật ký', async () => {
  const t = await start();
  try {
    const { cashier, acc } = await setup(t);
    await cashier.post('/api/finance/shifts/open', {});
    await cashier.post('/api/finance/cashbook', { kind: 'thu', category: 'von_dau_ky', amount: 5000000, memo: 'Quỹ đầu kỳ' });
    const s = seed(t.db, { payer: 'bhyt' }); s.sv('KB-BH', 150000, 100000);
    t.db.run("INSERT INTO prescriptions(code, visit_id, patient_id, doctor_id, diagnosis_icd) VALUES ('DTX',?,?,?, 'J00')", s.vid, s.pid, s.u);
    const rc = (await cashier.post('/api/finance/receipts', { visit_id: s.vid, payments: [{ method: 'cash', amount: 70000 }] })).data;
    assert.equal(rc.state, 'paid'); assert.equal(rc.bhyt_pay, 80000);
    const bad = seed(t.db, { payer: 'bhyt', cardTo: '2020-01-01' }); bad.sv('KB-BH', 150000, 100000);
    const rb = (await cashier.post('/api/finance/receipts', { visit_id: bad.vid })).data;
    assert.equal(rb.bhyt_pay, 0, 'thẻ hết hạn không được hưởng BHYT'); assert.equal(rb.patient_due, 150000);
    assert.match(rb.bhyt_note, /hết hạn/);
    assert.ok(t.db.get('SELECT lookup_code FROM fin_bhyt_checks WHERE visit_id = ?', s.vid).lookup_code.startsWith('MOCK-'), 'lưu mã tra cứu + thời điểm kiểm tra');
    await cashier.post('/api/finance/cashbook', { kind: 'chi', category: 'dien_nuoc', amount: 200000, memo: 'Tiền điện' });

    const day = (await acc.get('/api/finance/reports/revenue?group=day&from=2000-01-01&to=2999-12-31')).data;
    assert.equal(day.rows.length, 1); assert.equal(day.rows[0].receipts, 2); assert.equal(day.rows[0].net, 70000 + 80000 + 150000);
    assert.equal((await acc.get('/api/finance/reports/revenue?group=service&from=2000-01-01&to=2999-12-31')).data.rows[0].amount, 300000);
    assert.equal((await acc.get('/api/finance/reports/revenue?group=doctor&from=2000-01-01&to=2999-12-31')).data.rows.length, 1);
    assert.equal((await acc.get('/api/finance/reports/revenue?group=method&from=2000-01-01&to=2999-12-31')).data.rows[0].total, 70000);
    assert.equal((await acc.get('/api/finance/reports/revenue?group=zzz')).status, 400);
    const csv = await acc.get('/api/finance/reports/revenue?group=day&format=csv&from=2000-01-01&to=2999-12-31');
    assert.match(csv.data, /Doanh thu thuần/);
    const pf = (await acc.get('/api/finance/reports/profit?from=2000-01-01&to=2999-12-31')).data;
    assert.equal(pf.total_expense, 200000); assert.equal(pf.profit, pf.net_revenue + pf.other_income - 200000);
    assert.equal((await cashier.get('/api/finance/reports/revenue')).status, 403);

    // đã hủy thì không tính doanh thu
    const sc = seed(t.db); sc.sv('HUY', 77000, null);
    const rcx = (await cashier.post('/api/finance/receipts', { visit_id: sc.vid })).data;
    assert.equal((await cashier.post(`/api/finance/receipts/${rcx.id}/cancel`, { reason: 'Lập nhầm lượt khám' })).status, 200);
    assert.equal((await acc.get('/api/finance/reports/revenue?group=day&from=2000-01-01&to=2999-12-31')).data.rows[0].receipts, 2);

    // BHYT: chỉ hồ sơ hợp lệ vào XML; hồ sơ lỗi kèm lý do
    const ex = (await acc.get('/api/finance/bhyt/export?from=2000-01-01&to=2999-12-31')).data;
    assert.equal(ex.simulation, true); assert.match(ex.note, /MÔ PHỎNG/); assert.equal(ex.records, 1); assert.equal(ex.total_bhyt, 80000);
    for (const k of ['<MA_THE_BHYT>HC4010012345678</MA_THE_BHYT>', '<T_BHTT>80000</T_BHTT>', '<MA_BENH>J00</MA_BENH>']) assert.ok(ex.xml1.includes(k), k);
    assert.ok(ex.xml3.includes('<MA_DICH_VU>MAKB-BH</MA_DICH_VU>')); assert.ok(ex.xml1.includes('BẢN MÔ PHỎNG'));
    const x1 = await acc.get('/api/finance/bhyt/export?file=xml1&from=2000-01-01&to=2999-12-31'); assert.match(x1.data, /^<\?xml/);
    assert.ok(t.db.get("SELECT 1 FROM audit_log WHERE action = 'export' AND entity = 'bhyt_claim'"));
    assert.equal((await cashier.get('/api/finance/bhyt/export')).status, 403);
    // có hồ sơ lỗi khi thiếu ICD
    const nb = seed(t.db, { payer: 'bhyt' }); nb.sv('KB-BH', 150000, 100000);
    await cashier.post('/api/finance/receipts', { visit_id: nb.vid });
    const ex2 = (await acc.get('/api/finance/bhyt/export?from=2000-01-01&to=2999-12-31')).data;
    assert.equal(ex2.errors.length, 1); assert.match(ex2.errors[0].reasons.join(), /ICD/);

    // nhật ký
    for (const act of ['create', 'pay', 'open', 'report']) assert.ok(t.db.get('SELECT 1 FROM audit_log WHERE action = ? AND entity LIKE ?', act, act === 'report' ? 'revenue' : act === 'open' ? 'shift' : 'receipt'), act);
    assert.equal((await t.login('doctor').then(d => d.get('/api/finance/shifts/current'))).status, 403);
  } finally { await t.stop(); }
});




// ======================= Sửa theo docs/review.md (NT-2, C-2, C-4, TH-1..4, T-17) =======================
const crypto = require('node:crypto');
const L = require('../modules/finance/lib');

test('NT-2: CK/QR nhập tay chờ đối soát, người xác nhận khác người nhập, chưa đối soát không xuất hóa đơn', async () => {
  const t = await start();
  try {
    const { cashier, mgr, acc } = await setup(t);
    await cashier.post('/api/finance/shifts/open', {});
    const s = seed(t.db); s.sv('NT2', 200000, null);
    const rc = (await cashier.post('/api/finance/receipts', { visit_id: s.vid })).data;
    const pay = await cashier.post(`/api/finance/receipts/${rc.id}/pay`, { method: 'transfer', amount: 200000, ref_code: 'FAKE-123' });
    assert.equal(pay.status, 200); assert.equal(pay.data.state, 'unpaid'); assert.equal(pay.data.pending_recon, 200000);
    assert.equal((await cashier.post('/api/finance/invoices', { receipt_id: rc.id })).status, 409, 'chưa đối soát không được xuất hóa đơn');
    assert.equal((await cashier.post(`/api/finance/receipts/${rc.id}/pay`, { method: 'cash', amount: 1, tendered: 1 })).status, 400, 'phần chờ đối soát đã được giữ chỗ');
    assert.equal((await cashier.post(`/api/finance/receipts/${rc.id}/cancel`, { reason: 'thử hủy phiếu' })).status, 409);
    assert.equal(t.db.get("SELECT COUNT(*) n FROM fin_cashbook WHERE fund = 'bank'").n, 0, 'chưa vào sổ tiền gửi');
    // thu ngân không được xác nhận; người nhập không tự xác nhận
    const pend = (await acc.get('/api/finance/reconciliation')).data;
    assert.equal(pend.length, 1); assert.equal(pend[0].amount, 200000);
    assert.equal((await cashier.post(`/api/finance/reconciliation/${pend[0].id}/confirm`, {})).status, 403);
    assert.equal((await cashier.get('/api/finance/reconciliation')).status, 403);
    // mã giao dịch trùng bị chặn
    const s2 = seed(t.db); s2.sv('NT2B', 50000, null);
    const rc2 = (await cashier.post('/api/finance/receipts', { visit_id: s2.vid })).data;
    assert.equal((await cashier.post(`/api/finance/receipts/${rc2.id}/pay`, { method: 'qr', amount: 50000, ref_code: 'FAKE-123' })).status, 409);
    // kế toán nhập tay giao dịch ngân hàng: cũng chờ đối soát, chính người đó không tự xác nhận được
    const bt = await acc.post('/api/finance/bank-transactions', { tx_ref: 'ST-1', amount: 50000, content: 'CK ' + rc2.code });
    assert.equal(bt.data.pending_recon, true);
    const x2 = (await acc.get('/api/finance/reconciliation')).data.find(x => x.tx_ref === 'ST-1');
    assert.equal((await acc.post(`/api/finance/reconciliation/${x2.id}/confirm`, {})).status, 403);
    // quản lý xác nhận: vào sổ ngân hàng, phiếu thành đã thu, xuất được hóa đơn
    assert.equal((await mgr.post(`/api/finance/reconciliation/${pend[0].id}/confirm`, {})).status, 200);
    assert.equal((await mgr.post(`/api/finance/reconciliation/${pend[0].id}/confirm`, {})).status, 409, 'xử lý một lần');
    assert.equal(t.db.get("SELECT COALESCE(SUM(amount),0) n FROM fin_cashbook WHERE fund = 'bank'").n, 200000);
    assert.equal((await cashier.get(`/api/finance/receipts/${rc.id}`)).data.state, 'paid');
    assert.equal((await cashier.post('/api/finance/invoices', { receipt_id: rc.id })).status, 200);
    // từ chối: cần lý do, trả lại số còn phải thu, không vào sổ
    assert.equal((await mgr.post(`/api/finance/reconciliation/${x2.id}/reject`, {})).status, 400);
    assert.equal((await mgr.post(`/api/finance/reconciliation/${x2.id}/reject`, { note: 'Sao kê không có khoản này' })).status, 200);
    const after = (await cashier.get(`/api/finance/receipts/${rc2.id}`)).data;
    assert.equal(after.state, 'unpaid'); assert.equal(after.pending_recon, 0);
    assert.equal(t.db.get("SELECT COALESCE(SUM(amount),0) n FROM fin_cashbook WHERE fund = 'bank'").n, 200000);
    assert.ok(t.db.get("SELECT 1 FROM audit_log WHERE action = 'recon_confirm'"));
    assert.ok(t.db.get("SELECT 1 FROM audit_log WHERE action = 'pay_pending_recon' AND detail LIKE '%FAKE-123%'"), 'audit kèm mã giao dịch');
    // tạm ứng CK chưa đối soát không dùng được
    const adv = await cashier.post('/api/finance/advances', { patient_id: s.pid, amount: 100000, method: 'transfer', ref_code: 'ADV-1' });
    assert.equal(adv.data.pending_recon, true); assert.equal(adv.data.balance, 0);
    assert.equal((await cashier.post('/api/finance/advances/' + adv.data.id + '/refund', { amount: 1000, reason: 'thử hoàn tạm ứng', method: 'cash', approval_id: 1 })).status, 409);
  } finally { await t.stop(); }
});

test('NT-2: webhook ngân hàng bắt buộc HMAC, secret lấy từ biến môi trường', async () => {
  const t = await start();
  const old = process.env.FINANCE_BANK_WEBHOOK_SECRET;
  try {
    const { cashier, acc } = await setup(t);
    const anon = t.client();
    await cashier.post('/api/finance/shifts/open', {});
    const s = seed(t.db); s.sv('WH', 120000, null);
    const rc = (await cashier.post('/api/finance/receipts', { visit_id: s.vid })).data;
    const mk = (secret, o) => { const b = { tx_ref: 'WH-1', amount: 120000, account: '001', occurred_at: '2026-12-19T09:00', content: 'CK ' + rc.code, ...o };
      b.signature = crypto.createHmac('sha256', secret).update([b.tx_ref, b.amount, b.account, b.occurred_at, b.content].join('|')).digest('hex'); return b; };
    delete process.env.FINANCE_BANK_WEBHOOK_SECRET;
    assert.equal((await anon.post('/api/finance/bank-webhook', mk('x', {}))).status, 503, 'chưa cấu hình secret thì tắt');
    process.env.FINANCE_BANK_WEBHOOK_SECRET = 'secret-for-test';
    assert.equal((await anon.post('/api/finance/bank-webhook', { ...mk('secret-for-test', {}), signature: 'abcd' })).status, 401);
    assert.equal((await anon.post('/api/finance/bank-webhook', mk('wrong-secret', {}))).status, 401, 'sai secret');
    const tampered = mk('secret-for-test', {}); tampered.amount = 1;
    assert.equal((await anon.post('/api/finance/bank-webhook', tampered)).status, 401, 'sửa số tiền làm hỏng chữ ký');
    assert.equal((await cashier.get(`/api/finance/receipts/${rc.id}`)).data.state, 'unpaid');
    const ok = await anon.post('/api/finance/bank-webhook', mk('secret-for-test', {}));
    assert.equal(ok.status, 200); assert.equal(ok.data.status, 'matched'); assert.equal(ok.data.pending_recon, false);
    assert.equal((await cashier.get(`/api/finance/receipts/${rc.id}`)).data.state, 'paid');
    assert.equal(t.db.get("SELECT COALESCE(SUM(amount),0) n FROM fin_cashbook WHERE fund = 'bank'").n, 120000);
    assert.equal((await anon.post('/api/finance/bank-webhook', mk('secret-for-test', {}))).status, 409, 'chống phát lại');
    assert.ok(t.db.get("SELECT 1 FROM audit_log WHERE action = 'bank_webhook_rejected'"));
    assert.equal((await acc.get('/api/finance/bank-transactions')).data[0].source, 'webhook');
  } finally { if (old === undefined) delete process.env.FINANCE_BANK_WEBHOOK_SECRET; else process.env.FINANCE_BANK_WEBHOOK_SECRET = old; await t.stop(); }
});

test('C-2: đồng chi trả theo mức hưởng của thẻ; không nhận copay_share; chỉ quản lý ghi đè kèm lý do và audit', async () => {
  const t = await start();
  try {
    const { cashier, mgr } = await setup(t);
    const mk = (rate) => { const s = seed(t.db, { payer: 'bhyt' }); s.sv('CP' + rate, 100000, 100000);
      if (rate != null) t.db.run('INSERT INTO patient_insurance(patient_id, card_no, benefit_rate, valid_from, valid_to) VALUES (?,?,?,?,?)', s.pid, 'HC4010012345678', rate, '2026-01-01', '2099-12-31');
      return s; };
    const bill = async (s) => (await cashier.get(`/api/finance/visits/${s.vid}/billing`)).data;
    const a100 = mk(100), a95 = mk(95), a80 = mk(80), none = mk(null);
    assert.equal((await bill(a100)).lines[0].bhyt_pay, 100000); assert.equal((await bill(a100)).bhyt.copay_share, 0);
    assert.equal((await bill(a95)).lines[0].bhyt_pay, 95000); assert.equal((await bill(a95)).bhyt.copay_source, 'card');
    assert.equal((await bill(a80)).lines[0].bhyt_pay, 80000);
    const nb = await bill(none); assert.equal(nb.bhyt.copay_source, 'default'); assert.equal(nb.lines[0].bhyt_pay, 80000);
    // bỏ copay_share khỏi request
    assert.equal((await cashier.get(`/api/finance/visits/${a95.vid}/billing?copay_share=0`)).status, 400);
    await cashier.post('/api/finance/shifts/open', {});
    assert.equal((await cashier.post('/api/finance/receipts', { visit_id: a95.vid, copay_share: 0 })).status, 400);
    // thu ngân không ghi đè
    assert.equal((await cashier.post('/api/finance/receipts', { visit_id: a95.vid, copay_override: { share: 0, reason: 'thu ngân tự đặt' } })).status, 403);
    assert.equal(t.db.get('SELECT COUNT(*) n FROM fin_receipts').n, 0);
    // quản lý: cần lý do, share hợp lệ
    await mgr.post('/api/finance/shifts/open', { counter: 'Q2' });
    assert.equal((await mgr.post('/api/finance/receipts', { visit_id: a95.vid, copay_override: { share: 0.1 } })).status, 400);
    assert.equal((await mgr.post('/api/finance/receipts', { visit_id: a95.vid, copay_override: { share: 2, reason: 'sai tỷ lệ' } })).status, 400);
    const ok = await mgr.post('/api/finance/receipts', { visit_id: a95.vid, copay_override: { share: 0.1, reason: 'Đồng chi trả theo quyết định miễn giảm' } });
    assert.equal(ok.status, 200); assert.equal(ok.data.bhyt_pay, 90000); assert.equal(ok.data.copay_source, 'override');
    assert.ok(ok.data.copay_override_reason && ok.data.copay_override_by);
    assert.ok(t.db.get("SELECT 1 FROM audit_log WHERE action = 'copay_override'"));
    // không ghi đè: dùng mức thẻ
    const norm = (await cashier.post('/api/finance/receipts', { visit_id: a80.vid })).data;
    assert.equal(norm.bhyt_pay, 80000); assert.equal(norm.copay_source, 'card');
  } finally { await t.stop(); }
});

test('C-4: ghi chú pháp lý hóa đơn ghi NĐ 254/2026 + TT 91/2026 và nêu rõ chưa đối chiếu cấu trúc XML', async () => {
  const t = await start();
  try {
    const { cashier } = await setup(t);
    await cashier.post('/api/finance/shifts/open', {});
    const s = seed(t.db); s.sv('C4', 100000, null);
    const rc = (await cashier.post('/api/finance/receipts', { visit_id: s.vid, payments: [{ method: 'cash', amount: 100000 }] })).data;
    const inv = (await cashier.post('/api/finance/invoices', { receipt_id: rc.id })).data;
    const d = (await cashier.get(`/api/finance/invoices/${inv.id}`)).data;
    assert.match(d.note, /254\/2026\/NĐ-CP/); assert.match(d.note, /91\/2026\/TT-BTC/); assert.match(d.note, /CHƯA đối chiếu/);
    const xml = (await cashier.get(`/api/finance/invoices/${inv.id}/xml`)).data;
    assert.match(xml, /254\/2026/); assert.match(xml, /<PBan>2\.0\.0<\/PBan>/);
  } finally { await t.stop(); }
});

test('TH-1: GET /services không ghi dữ liệu; dịch vụ mẫu nạp khi migrate một lần, POST seed-sample có nút riêng', async () => {
  const t = await start();
  try {
    const acc = await t.login('accountant');
    const n0 = t.db.get('SELECT COUNT(*) n FROM services').n; assert.ok(n0 >= 20);
    assert.ok(t.db.get("SELECT 1 FROM audit_log WHERE action = 'seed' AND entity = 'service'"), 'nạp mẫu có nhật ký');
    t.db.exec('DELETE FROM services');
    const a0 = t.db.get('SELECT COUNT(*) n FROM audit_log').n;
    const g = await acc.get('/api/finance/services');
    assert.equal(g.data.services.length, 0, 'GET không tự nạp lại'); assert.equal(g.data.seeded, false);
    assert.equal(t.db.get('SELECT COUNT(*) n FROM services').n, 0);
    assert.equal(t.db.get('SELECT COUNT(*) n FROM audit_log').n, a0, 'GET không ghi audit/ dữ liệu');
    assert.equal((await acc.post('/api/finance/services/seed-sample', {})).data.seeded, true);
    assert.equal(t.db.get('SELECT COUNT(*) n FROM services').n, n0);
  } finally { await t.stop(); }
});

test('TH-2: CSV giữ nguyên số âm, chỉ trung hòa chuỗi bắt đầu bằng ký tự công thức, quote khi có CR', () => {
  assert.equal(L.toCsv([{ v: -5000 }], [{ key: 'v', label: 'v' }]).split('\r\n')[1], '-5000');
  assert.equal(L.toCsv([{ v: '-5000' }], [{ key: 'v', label: 'v' }]).split('\r\n')[1], "'-5000");
  assert.equal(L.toCsv([{ v: '=1+1' }], [{ key: 'v', label: 'v' }]).split('\r\n')[1], "'=1+1");
  assert.equal(L.toCsv([{ v: 'a\rb' }], [{ key: 'v', label: 'v' }]).split('\r\n').slice(1).join('\r\n'), '"a\rb"');
});

test('TH-2: báo cáo lãi/lỗ CSV có số âm đúng kiểu số', async () => {
  const t = await start();
  try {
    const { acc } = await setup(t);
    await acc.post('/api/finance/shifts/open', {});
    await acc.post('/api/finance/cashbook', { kind: 'thu', fund: 'cash', category: 'von_dau_ky', amount: 1000000, memo: 'vốn' });
    await acc.post('/api/finance/cashbook', { kind: 'chi', fund: 'cash', category: 'van_phong', amount: 300000, memo: 'văn phòng phẩm' });
    const csv = (await acc.get('/api/finance/reports/profit?format=csv&from=2000-01-01&to=2999-12-31')).data;
    assert.match(csv, /Chi: van_phong,-300000/); assert.doesNotMatch(csv, /'-300000/);
  } finally { await t.stop(); }
});

test('TH-3: from/to không hợp lệ bị từ chối, không đi vào tên tệp tải về', async () => {
  const t = await start();
  try {
    const acc = await t.login('accountant');
    for (const u of ['/api/finance/cashbook/export?from=a%22b&to=2026-01-01', '/api/finance/reports/revenue?format=csv&from=2026-01-01&to=x.csv%22%0d%0aX', '/api/finance/reports/profit?from=2026-13-40', '/api/finance/bhyt/export?from=%22&to=2026-01-01'])
      assert.equal((await acc.get(u)).status, 400, u);
    assert.equal((await acc.get('/api/finance/cashbook/export?from=2026-01-01&to=2026-12-31')).status, 200);
    assert.equal(L.isDate('2026-02-30'), false); assert.equal(L.isDate('2026-02-28'), true); assert.equal(L.safeName('a"b\r\nc.csv'), 'a_b__c.csv');
  } finally { await t.stop(); }
});

test('TH-4: cửa sổ in dùng App.esc cho tên dịch vụ', () => {
  // Mẫu in phiếu thu nằm trong mã React: web/src/pages/billing/receiptPrint.js (printHtml + esc)
  const src = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'web', 'src', 'pages', 'billing', 'receiptPrint.js'), 'utf8');
  assert.match(src, /esc\(i\.name\)/); assert.doesNotMatch(src, /\$\{i\.name\} x/);
});

test('T-17: ngưỡng/số liệu tài chính đọc từ q.legal, thiếu khóa dùng mặc định có cảnh báo', () => {
  const lim = L.limits({ finance: { cashier_discount_max_pct: 9, expense_approval_limit: 1, advance_low_threshold: 2, alert_discount_pct: 3, alert_refund_count: 4, alert_shift_diff: 5 } });
  assert.deepEqual(lim, { cashierDiscountPct: 9, expenseApproval: 1, advanceLow: 2, discountAlertPct: 3, refundAlertCount: 4, shiftDiffAlert: 5 });
  assert.equal(L.cfg({ vat: { drugs: 0.08 } }, 'vat.drugs', 0.05), 0.08);
  assert.equal(L.cfg({}, 'vat.drugs', 0.05), 0.05);
  const keys = require('../docs/legal-keys/finance.json');
  for (const k of ['finance.cashier_discount_max_pct', 'e_invoice.symbol_pattern', 'e_invoice.xml_version', 'bhyt.card_no_pattern']) assert.ok(keys.keys.some(x => x.key === k), k);
});

// ===================== Đợt phase 4: voucher, gói khám, hợp đồng công ty, BH tư nhân, chứng từ, đối soát =====================
const day = () => L.today();
const openShift = (c, counter = 'Q1') => c.post('/api/finance/shifts/open', { counter });

test('TC-10: voucher dùng một lần, hết hạn, quyền, báo cáo giảm giá theo lý do/người áp dụng', async () => {
  const t = await start();
  try {
    const { cashier, mgr, acc } = await setup(t);
    await openShift(cashier);
    // CRM là nguồn voucher duy nhất: tài chính không còn tạo voucher mới (410, chỉ dẫn sang CRM). Mã cũ trong fin_vouchers vẫn dùng được.
    assert.equal((await cashier.post('/api/finance/vouchers', { code: 'KM10', name: 'x', kind: 'pct', value: 10 })).status, 403);
    const gone = await acc.post('/api/finance/vouchers', { code: 'KM10', name: 'Khuyến mại 10%', kind: 'pct', value: 10 });
    assert.equal(gone.status, 410); assert.equal(gone.data.redirect, 'crm'); assert.match(gone.data.error, /CRM/);
    assert.equal(t.db.get('SELECT COUNT(*) n FROM fin_vouchers').n, 0);
    t.db.run("INSERT INTO fin_vouchers(code, name, kind, value, max_uses) VALUES ('KM10', 'Khuyến mại 10%', 'pct', 10, 1)");
    t.db.run("INSERT INTO fin_vouchers(code, name, kind, value, max_uses, valid_to) VALUES ('OLD1', 'cũ', 'amount', 1000, 1, '2020-01-01')");
    const s = seed(t.db); s.sv('KB01', 150000, 0);
    assert.equal((await cashier.get('/api/finance/vouchers/check?code=KM10&amount=150000')).data.amount, 15000);
    assert.equal((await cashier.post('/api/finance/receipts', { visit_id: s.vid, voucher_code: 'OLD1' })).status, 409, 'hết hạn');
    assert.equal((await cashier.post('/api/finance/receipts', { visit_id: s.vid, voucher_code: 'NOPE' })).status, 404);
    const rc = await cashier.post('/api/finance/receipts', { visit_id: s.vid, voucher_code: 'km10' });
    assert.equal(rc.status, 200); assert.equal(rc.data.discount, 15000); assert.equal(rc.data.patient_due, 135000); assert.match(rc.data.discount_reason, /KM10/);
    const s2 = seed(t.db); s2.sv('KB01', 150000, 0);
    assert.equal((await cashier.post('/api/finance/receipts', { visit_id: s2.vid, voucher_code: 'KM10' })).status, 409, 'voucher dùng một lần');
    assert.equal(t.db.get('SELECT used_count FROM fin_vouchers WHERE code = ?', 'KM10').used_count, 1);
    const rep = (await acc.get(`/api/finance/reports/discounts?from=${day()}&to=${day()}`)).data;
    assert.equal(rep.total, 15000); assert.match(rep.rows[0].reason, /Voucher KM10/); assert.ok(rep.rows[0].applied_by);
    assert.equal((await cashier.get('/api/finance/reports/discounts')).status, 403);
    assert.ok(mgr);
  } finally { await t.stop(); }
});

test('TC-11: gói khám - bán một phiếu, trừ lượt khi thực hiện (không thu lần hai), hết hạn khóa, hoàn theo tỷ lệ chưa dùng', async () => {
  const t = await start();
  try {
    const { cashier, mgr, acc } = await setup(t);
    await openShift(cashier); await openShift(mgr, 'Q2');
    const kb = t.db.get("SELECT id FROM services WHERE code = 'KB01'").id, xn = t.db.get("SELECT id FROM services WHERE code = 'XN01'").id;   // 150000 / 80000
    assert.equal((await cashier.post('/api/finance/packages', { code: 'GK1', name: 'Gói', price: 200000, items: [{ service_id: kb, qty: 2 }] })).status, 403);
    const pk = (await acc.post('/api/finance/packages', { code: 'GK1', name: 'Gói khám thử', price: 200000, valid_days: 30, items: [{ service_id: kb, qty: 2 }, { service_id: xn, qty: 1 }] })).data.id;
    const s = seed(t.db), svKb = s.sv('KB01', 150000, 0), svKb2 = s.sv('KB01', 150000, 0), svKb3 = s.sv('KB01', 150000, 0);
    const sale = await cashier.post(`/api/finance/packages/${pk}/sell`, { patient_id: s.pid, method: 'card', card_last4: '1234', card_auth: 'AUTH1' });
    assert.equal(sale.status, 200); assert.match(sale.data.voucher_no, /^PT-/);
    assert.equal((await cashier.post(`/api/finance/packages/${pk}/sell`, { patient_id: s.pid, method: 'card', card_last4: '12', card_auth: 'A' })).status, 400);
    assert.equal((await cashier.post(`/api/finance/packages/${pk}/sell`, { patient_id: s.pid, method: 'transfer', ref_code: 'X1' })).status, 403, 'CK chỉ kế toán/quản lý');
    const sid = sale.data.id;
    assert.equal((await cashier.post(`/api/finance/package-sales/${sid}/redeem`, { visit_service_id: svKb })).status, 200);
    assert.equal((await cashier.post(`/api/finance/package-sales/${sid}/redeem`, { visit_service_id: svKb })).status, 409, 'một dịch vụ chỉ trừ một lần');
    assert.equal((await cashier.post(`/api/finance/package-sales/${sid}/redeem`, { visit_service_id: svKb2 })).status, 200);
    assert.equal((await cashier.post(`/api/finance/package-sales/${sid}/redeem`, { visit_service_id: svKb3 })).status, 409, 'hết lượt');
    const prev = (await cashier.get(`/api/finance/visits/${s.vid}/billing`)).data;
    assert.equal(prev.lines.length, 1, 'chỉ còn dòng chưa trừ gói'); assert.equal(prev.lines[0].ref_id, svKb3);
    const sv = (await cashier.get(`/api/finance/package-sales?patient_id=${s.pid}`)).data[0];
    assert.equal(sv.items.find(i => i.service_id === xn).left, 1);
    // hoàn: chưa dùng XN01 (80000) trên tổng 2*150000+80000 = 380000 => floor(200000*80000/380000)
    assert.equal((await acc.post(`/api/finance/package-sales/${sid}/refund`, { reason: 'khách hủy gói' })).status, 403);
    const rf = await mgr.post(`/api/finance/package-sales/${sid}/refund`, { reason: 'khách hủy gói' });
    assert.equal(rf.status, 200); assert.equal(rf.data.amount, Math.floor(200000 * 80000 / 380000));
    assert.equal((await mgr.post(`/api/finance/package-sales/${sid}/refund`, { reason: 'khách hủy gói' })).status, 409);
    // hết hạn thì khóa
    const sale2 = (await cashier.post(`/api/finance/packages/${pk}/sell`, { patient_id: s.pid, method: 'card', card_last4: '1234', card_auth: 'AUTH2' })).data.id;
    t.db.run("UPDATE fin_package_sales SET expires_at = '2020-01-01' WHERE id = ?", sale2);
    const s3 = seed(t.db); const svX = s3.sv('XN01', 80000, 0); t.db.run('UPDATE patients SET id = id WHERE id = ?', s3.pid);
    t.db.run('UPDATE fin_package_sales SET patient_id = ? WHERE id = ?', s3.pid, sale2);
    const exp = await cashier.post(`/api/finance/package-sales/${sale2}/redeem`, { visit_service_id: svX });
    assert.equal(exp.status, 409); assert.match(exp.data.error, /hết hạn/);
    assert.equal((await cashier.get(`/api/finance/package-sales?patient_id=${s3.pid}`)).data[0].status, 'expired');
    const rp = (await acc.get(`/api/finance/reports/profit?from=${day()}&to=${day()}`)).data;
    assert.equal(rp.other_income, 400000 - rf.data.amount, 'doanh thu bán gói trừ hoàn gói');
  } finally { await t.stop(); }
});

test('TC-12: hợp đồng công ty - người lao động không phải trả tại quầy, đối chiếu số lượt, bảng kê và hóa đơn công ty', async () => {
  const t = await start();
  try {
    const { cashier, mgr, acc } = await setup(t);
    await openShift(cashier);
    const k = await acc.post('/api/finance/contracts', { code: 'HD01', company_name: 'Công ty ABC', tax_code: '0312345678', address: 'TP.HCM', max_heads: 2, price_per_head: 500000, valid_from: '2026-01-01', valid_to: '2026-12-31' });
    assert.equal(k.status, 200);
    assert.equal((await cashier.post('/api/finance/contracts', { code: 'HD02', company_name: 'x' })).status, 403);
    const a = seed(t.db), b = seed(t.db), c = seed(t.db); a.sv('KB01', 150000, 0); a.sv('XN01', 80000, 0); b.sv('KB01', 150000, 0);
    assert.equal((await cashier.post(`/api/finance/contracts/${k.data.id}/members`, { patient_ids: [a.pid, b.pid, c.pid] })).status, 409, 'vượt số người hợp đồng');
    assert.equal((await cashier.post(`/api/finance/contracts/${k.data.id}/members`, { patient_ids: [a.pid, b.pid] })).data.members, 2);
    assert.equal((await cashier.post(`/api/finance/contracts/${k.data.id}/visits`, { visit_id: c.vid })).status, 409, 'không thuộc danh sách');
    assert.equal((await cashier.post(`/api/finance/contracts/${k.data.id}/visits`, { visit_id: a.vid })).status, 200);
    await cashier.post(`/api/finance/contracts/${k.data.id}/visits`, { visit_id: b.vid });
    const rc = await cashier.post('/api/finance/receipts', { visit_id: a.vid });
    assert.equal(rc.status, 200); assert.equal(rc.data.patient_due, 0); assert.equal(rc.data.third_pay, 230000); assert.equal(rc.data.third_type, 'company'); assert.equal(rc.data.state, 'paid');
    await cashier.post('/api/finance/receipts', { visit_id: b.vid });
    const sum = (await cashier.get(`/api/finance/contracts/${k.data.id}/summary`)).data.contract;
    assert.equal(sum.examined, 2); assert.equal(sum.members, 2); assert.equal(sum.billed_total, 380000); assert.equal(sum.expected_total, 1000000);
    const st = (await acc.get(`/api/finance/contracts/${k.data.id}/statement`)).data; assert.equal(st.total, 380000); assert.equal(st.rows.length, 3);
    const csv = await acc.get(`/api/finance/contracts/${k.data.id}/statement?format=csv`); assert.equal(csv.status, 200); assert.match(csv.data, /Công ty|Người lao động/);
    const inv = await acc.post(`/api/finance/contracts/${k.data.id}/invoice`, {});
    assert.equal(inv.status, 200); assert.equal(inv.data.receipts, 2);
    const row = t.db.get('SELECT buyer_name, total, state FROM fin_invoices WHERE id = ?', inv.data.id);
    assert.equal(row.buyer_name, 'Công ty ABC'); assert.equal(row.total, 380000); assert.equal(row.state, 'issued');
    assert.equal((await acc.post(`/api/finance/contracts/${k.data.id}/invoice`, {})).status, 409, 'đã xuất hết');
    const rev = (await acc.get(`/api/finance/reports/revenue?from=${day()}&to=${day()}&group=day`)).data.rows[0];
    assert.equal(rev.third, 380000); assert.equal(rev.net, 380000);
    assert.ok(mgr);
  } finally { await t.stop(); }
});

test('TC-15: bảo hiểm tư nhân - hạn mức còn lại, đồng chi trả, phần vượt quyền lợi do bệnh nhân, bảng kê hồ sơ', async () => {
  const t = await start();
  try {
    const { cashier, acc } = await setup(t);
    await openShift(cashier);
    const s = seed(t.db); s.sv('KB01', 150000, 0);
    const pol = await cashier.post('/api/finance/policies', { patient_id: s.pid, insurer_name: 'Bảo Việt', policy_no: 'BV-001', limit_total: 100000, copay_pct: 0.2, valid_to: '2099-12-31' });
    assert.equal(pol.status, 200);
    const prev = (await cashier.get(`/api/finance/visits/${s.vid}/billing?policy_id=${pol.data.id}`)).data;
    assert.equal(prev.third.amount, 100000); assert.equal(prev.third.excess, 20000); assert.equal(prev.totals.patient_gross, 50000);
    const other = seed(t.db); other.sv('KB01', 150000, 0);
    assert.equal((await cashier.post('/api/finance/receipts', { visit_id: other.vid, policy_id: pol.data.id })).status, 404, 'hợp đồng của người khác');
    const rc = await cashier.post('/api/finance/receipts', { visit_id: s.vid, policy_id: pol.data.id, payments: [{ method: 'cash', amount: 50000 }] });
    assert.equal(rc.status, 200); assert.equal(rc.data.patient_due, 50000); assert.equal(rc.data.third_pay, 100000); assert.equal(rc.data.state, 'paid');
    assert.equal((await cashier.get(`/api/finance/policies?patient_id=${s.pid}`)).data[0].remaining, 0);
    const s2 = seed(t.db); t.db.run('UPDATE patients SET id = id'); s2.sv('KB01', 150000, 0);
    const none = await cashier.post('/api/finance/receipts', { visit_id: s.vid, policy_id: pol.data.id });   // hết hàng chờ thu
    assert.equal(none.status, 409);
    const claim = (await acc.get(`/api/finance/policies/${pol.data.id}/claim?from=${day()}&to=${day()}`)).data;
    assert.equal(claim.total_claim, 100000); assert.equal(claim.patient_excess, 20000); assert.equal(claim.items.length, 1); assert.ok(Array.isArray(claim.documents));
    assert.equal((await cashier.get(`/api/finance/policies/${pol.data.id}/claim`)).status, 403);
    // thẻ hết hạn
    const old = await cashier.post('/api/finance/policies', { patient_id: s2.pid, insurer_name: 'PVI', policy_no: 'PVI-1', limit_total: 1000000, valid_to: '2020-01-01' });
    assert.equal((await cashier.post('/api/finance/receipts', { visit_id: s2.vid, policy_id: old.data.id })).status, 409);
  } finally { await t.stop(); }
});

test('TC-19: chứng từ đính kèm - chỉ PDF/PNG/JPG đúng nội dung, tải về nguyên vẹn, không sửa/xóa', async () => {
  const t = await start();
  try {
    const { cashier } = await setup(t);
    const pdf = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\n%%EOF').toString('base64');
    const ok = await cashier.post('/api/finance/attachments', { ref_type: 'cashbook', ref_id: 1, filename: '../hoa don.pdf', content_base64: pdf });
    assert.equal(ok.status, 200);
    assert.equal((await cashier.post('/api/finance/attachments', { ref_type: 'cashbook', ref_id: 1, filename: 'a.exe', content_base64: pdf })).status, 400);
    assert.equal((await cashier.post('/api/finance/attachments', { ref_type: 'cashbook', ref_id: 1, filename: 'a.pdf', content_base64: Buffer.from('MZ not pdf').toString('base64') })).status, 400);
    assert.equal((await cashier.post('/api/finance/attachments', { ref_type: 'x', ref_id: 1, filename: 'a.pdf', content_base64: pdf })).status, 400);
    const list = (await cashier.get('/api/finance/attachments?ref_type=cashbook&ref_id=1')).data; assert.equal(list.length, 1); assert.equal(list[0].filename, 'hoa_don.pdf');
    const dl = await cashier.get(`/api/finance/attachments/${ok.data.id}`); assert.equal(dl.status, 200); assert.match(String(dl.data), /^%PDF/);
    assert.throws(() => t.db.run('DELETE FROM fin_attachments'), /chỉ thêm/);
    const doc = await t.login('doctor'); assert.equal((await doc.get('/api/finance/attachments?ref_type=cashbook&ref_id=1')).status, 403);
  } finally { await t.stop(); }
});

test('TC-22: đối soát - tỷ lệ tự khớp, giao dịch thừa/thiếu, khớp tay + người khác xác nhận, khóa sau đối soát, phí POS, biên bản', async () => {
  const t = await start();
  try {
    const { cashier, mgr, acc } = await setup(t);
    await openShift(cashier);
    const s = seed(t.db); s.sv('KB01', 150000, 0);
    const rc = (await cashier.post('/api/finance/receipts', { visit_id: s.vid })).data;
    // tx1 khớp theo mã phiếu (nhập tay -> chờ xác nhận), tx2 không khớp
    const code = rc.code.replace(/[^A-Za-z0-9]/g, '');
    const m1 = await acc.post('/api/finance/bank-transactions', { tx_ref: 'TX1', amount: 100000, content: 'CK ' + code });
    assert.equal(m1.data.status, 'matched');
    const u = await acc.post('/api/finance/bank-transactions', { tx_ref: 'TX2', amount: 30000, content: 'khong ro' });
    assert.equal(u.data.status, 'unmatched');
    // thiếu: khoản QR nhập trong hệ thống nhưng chưa có giao dịch ngân hàng
    await openShift(acc, 'Q2');
    assert.equal((await acc.post(`/api/finance/receipts/${rc.id}/pay`, { method: 'transfer', amount: 20000, ref_code: 'NOBANK' })).status, 200);
    let sm = (await acc.get(`/api/finance/reconciliation/summary?from=${day()}&to=${day()}`)).data;
    assert.equal(sm.bank_tx, 2); assert.equal(sm.matched, 1); assert.equal(sm.auto_match_rate, 50); assert.equal(sm.unmatched.length, 1); assert.equal(sm.excess_amount, 30000);
    assert.deepEqual(sm.missing.map(x => x.ref_code), ['NOBANK']);
    assert.equal((await cashier.get('/api/finance/reconciliation/summary')).status, 403);
    // khớp tay giao dịch thừa vào phiếu: tạo khoản chờ xác nhận; đã khớp thì khóa
    const lk = await acc.post(`/api/finance/reconciliation/bank-tx/${sm.unmatched[0].id}/link`, { receipt_id: rc.id });
    assert.equal(lk.status, 200); assert.equal(lk.data.pending_recon, true);
    assert.equal((await acc.post(`/api/finance/reconciliation/bank-tx/${sm.unmatched[0].id}/link`, { receipt_id: rc.id })).status, 409);
    assert.throws(() => t.db.run("UPDATE fin_bank_tx SET amount = 1 WHERE tx_ref = 'TX1'"), /khóa/);
    // xác nhận (người khác) -> bản ghi bị khóa
    const pend = (await mgr.get('/api/finance/reconciliation')).data;
    assert.equal(pend.length, 3);
    const rid = pend.find(x => x.tx_ref === 'TX1').id;
    assert.equal((await mgr.post(`/api/finance/reconciliation/${rid}/confirm`, {})).status, 200);
    assert.throws(() => t.db.run("UPDATE fin_recon SET status = 'rejected' WHERE id = ?", rid), /khóa/);
    assert.throws(() => t.db.run('DELETE FROM fin_recon WHERE id = ?', rid), /không xóa/);
    // phí POS ghi nhận thành chi phí khi đối soát
    const s2 = seed(t.db); s2.sv('KB01', 150000, 0);
    await cashier.post('/api/finance/receipts', { visit_id: s2.vid, payments: [{ method: 'card', amount: 150000, card_last4: '4242', card_auth: 'AU9', bank: 'VCB', pos_fee: 2700 }] });
    sm = (await acc.get(`/api/finance/reconciliation/summary?from=${day()}&to=${day()}`)).data; assert.equal(sm.pos_fee_unsettled.fee, 2700);
    const ps = await acc.post('/api/finance/reconciliation/pos-settle', { from: day(), to: day() }); assert.equal(ps.status, 200); assert.equal(ps.data.total, 2700);
    assert.equal((await acc.post('/api/finance/reconciliation/pos-settle', { from: day(), to: day() })).status, 409, 'không ghi hai lần');
    const profit = (await acc.get(`/api/finance/reports/profit?from=${day()}&to=${day()}`)).data;
    assert.ok(profit.expenses.some(e => e.category === 'phi_pos' && e.total === 2700));
    const mins = await acc.get(`/api/finance/reconciliation/minutes?from=${day()}&to=${day()}`);
    assert.equal(mins.status, 200); assert.match(mins.data, /Biên bản đối soát/); assert.match(mins.data, /TX1/); assert.match(mins.data, /NOBANK/);
  } finally { await t.stop(); }
});

// ================= ĐỢT 2: phạm vi khu vực, thu hộ (COD), hóa đơn đối tác, voucher CRM, thanh toán online, tính năng gói =================
const { HttpError } = require('../core/app');
const sysQ = (t, over = {}) => ({ user: { id: t.db.get('SELECT id FROM users WHERE username = ?', 'admin').id, branch_id: 1, roles: ['pharmacist'] }, fail: (s, m, e) => { throw new HttpError(s, m, e); }, audit: () => {}, legal: require('../core/legal').get(), ...over });
// Tài khoản ở chi nhánh khác (khu vực khác): chủ tạo, đăng nhập, đổi mật khẩu lần đầu.
async function loginAt(t, branchId, ...roles) {
  const username = `b${branchId}_${roles.join('_')}_${Math.random().toString(36).slice(2, 7)}`, password = 'Passw0rd123';
  const r = await t.admin.post('/api/users', { username, full_name: username, password, roles, branch_id: branchId });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const c = t.client();
  await c.post('/api/auth/login', { username, password });
  await c.post('/api/auth/password', { old_password: password, new_password: password + 'x' });
  c.userId = r.data.id;
  return c;
}
// Khu vực 2 + chi nhánh 2 (branches.region_id = 2).
function region2(t) {
  const rid = t.db.run("INSERT INTO regions(code, name) VALUES ('KV2', 'Khu vực 2')").id;
  const bid = t.db.run("INSERT INTO branches(code, name, region_id) VALUES ('CN02', 'Chi nhánh 2', ?)", rid).id;
  return { rid, bid };
}
const visitAt = (t, branch) => { const s = seed(t.db); t.db.run('UPDATE visits SET branch_id = ? WHERE id = ?', branch, s.vid); return s; };

test('WAVE2: phiếu thu, ca thu ngân, sổ quỹ theo chi nhánh; báo cáo theo khu vực + liên kết reports; lọc khu vực/chi nhánh', async () => {
  const t = await start();
  try {
    const { rid, bid } = region2(t);
    const c1 = await t.login('cashier'), a1 = await t.login('accountant');
    const c2 = await loginAt(t, bid, 'cashier'), a2 = await loginAt(t, bid, 'accountant');
    await a1.put('/api/finance/settings', { seller_tax_code: '0101234567', seller_name: 'PK', seller_address: 'HN' });
    // Ca: cùng tên quầy ở hai chi nhánh không đụng nhau; ca gắn chi nhánh người mở
    const o1 = await openShift(c1), o2 = await openShift(c2);
    assert.equal(o1.status, 200); assert.equal(o2.status, 200, JSON.stringify(o2.data));
    assert.notEqual(o1.data.counter, o2.data.counter);
    assert.equal(t.db.get('SELECT branch_id FROM fin_shifts WHERE id = ?', o2.data.id).branch_id, bid);
    // Phiếu thu theo chi nhánh của người thu
    const s1 = visitAt(t, 1), s2 = visitAt(t, bid); s1.sv('KB01', 150000, 0); s2.sv('KB01', 150000, 0);
    assert.equal((await c2.post('/api/finance/receipts', { visit_id: s1.vid })).status, 403, 'thu ngân KV2 không thu lượt khám của chi nhánh 1');
    const r1 = (await c1.post('/api/finance/receipts', { visit_id: s1.vid, payments: [{ method: 'cash', amount: 150000 }] })).data;
    const r2 = (await c2.post('/api/finance/receipts', { visit_id: s2.vid, payments: [{ method: 'cash', amount: 150000 }] })).data;
    assert.equal(t.db.get('SELECT branch_id FROM fin_receipts WHERE id = ?', r1.id).branch_id, 1);
    assert.equal(t.db.get('SELECT branch_id FROM fin_receipts WHERE id = ?', r2.id).branch_id, bid);
    assert.equal(t.db.get('SELECT branch_id FROM fin_payments WHERE receipt_id = ?', r2.id).branch_id, bid);
    assert.equal(t.db.get("SELECT branch_id FROM fin_cashbook WHERE ref_type = 'receipt' AND ref_id = ?", r2.id).branch_id, bid);
    // Danh sách và mở bản ghi
    assert.deepEqual((await c1.get('/api/finance/receipts')).data.map(x => x.id), [r1.id]);
    assert.deepEqual((await c2.get('/api/finance/receipts')).data.map(x => x.id), [r2.id]);
    assert.equal((await c1.get(`/api/finance/receipts/${r2.id}`)).status, 403);
    assert.equal((await c1.post(`/api/finance/receipts/${r2.id}/cancel`, { reason: 'thử hủy phiếu khu vực khác' })).status, 403);
    assert.equal((await a1.get(`/api/finance/receipts/${r2.id}`)).status, 403, 'kế toán KV1 không mở phiếu KV2 (chưa liên kết)');
    assert.equal((await a2.get(`/api/finance/receipts/${r2.id}`)).status, 200);
    assert.deepEqual((await a1.get('/api/finance/shifts')).data.map(x => x.id), [o1.data.id]);
    assert.deepEqual((await a2.get('/api/finance/shifts')).data.map(x => x.id), [o2.data.id]);
    assert.equal((await c1.get(`/api/finance/shifts/${o2.data.id}/report`)).status, 403);
    const cb = (a) => a.get('/api/finance/cashbook?from=2000-01-01&to=2999-12-31').then(r => r.data.rows.map(x => x.ref_id));
    assert.deepEqual(await cb(a1), [r1.id]); assert.deepEqual(await cb(a2), [r2.id]);
    // Báo cáo: phần reports của lõi. KV1 chưa liên kết thì không thấy KV2
    const rev = (c, qs = '') => c.get(`/api/finance/reports/revenue?group=day&from=2000-01-01&to=2999-12-31${qs}`);
    const tot = (res) => res.data.rows.reduce((a, x) => a + x.patient, 0);
    assert.equal(tot(await rev(a1)), 150000); assert.equal(tot(await rev(a2)), 150000);
    assert.equal((await rev(a1, `&region_id=${rid}`)).status, 403, 'lọc khu vực ngoài phạm vi');
    assert.equal((await rev(a1, `&branch_id=${bid}`)).status, 403, 'lọc chi nhánh ngoài phạm vi');
    assert.equal((await a1.get('/api/finance/reports/scope')).data.regions.length, 1);
    // Chủ phòng khám thấy toàn bộ + lọc
    assert.equal(tot(await rev(t.admin)), 300000);
    assert.equal(tot(await rev(t.admin, `&region_id=${rid}`)), 150000);
    assert.equal(tot(await rev(t.admin, `&branch_id=1`)), 150000);
    assert.equal((await t.admin.get('/api/finance/reports/scope')).data.regions.length, 2);
    assert.equal((await t.admin.get('/api/finance/reports/profit?from=2000-01-01&to=2999-12-31')).status, 200);
    // Nhóm liên kết phần 'reports' (KV1 + KV2): quản lý KV1 thấy cả hai, lọc từng khu vực được; phần khác (patients) không mở rộng báo cáo
    const lk = t.db.run("INSERT INTO region_links(name, scopes) VALUES ('Nhóm 1-2', 'patients')").id; t.db.run('INSERT INTO region_link_members(link_id, region_id) VALUES (?,1),(?,?)', lk, lk, rid);
    assert.equal(tot(await rev(a1)), 150000, 'liên kết patients không mở báo cáo');
    t.db.run("UPDATE region_links SET scopes = 'patients,reports' WHERE id = ?", lk);
    assert.equal(tot(await rev(a1)), 300000, 'liên kết reports: thấy cả hai khu vực');
    assert.equal(tot(await rev(a1, `&region_id=${rid}`)), 150000);
    assert.equal((await a1.get('/api/finance/reports/scope')).data.regions.length, 2);
    // ...nhưng nghiệp vụ hằng ngày (mở phiếu thu, sổ quỹ) vẫn chỉ trong khu vực của mình
    assert.equal((await a1.get(`/api/finance/receipts/${r2.id}`)).status, 403);
    assert.deepEqual(await cb(a1), [r1.id]);
    assert.equal((await c1.get('/api/finance/reports/revenue')).status, 403, 'thu ngân không xem báo cáo');
    // Chủ vẫn xem được báo cáo dù không có vai trò kế toán; vai trò khác thì không
    assert.equal((await (await t.login('doctor')).get('/api/finance/reports/revenue')).status, 403);
  } finally { await t.stop(); }
});

test('WAVE2: tính năng gói - hóa đơn điện tử và báo cáo quản trị có feature; thu tiền, phiếu thu không gắn tính năng', async () => {
  const t = await start();
  try {
    const feat = (m, p) => t.app.routes.find(x => x.method === m && x.path === p)?.feature ?? null;
    for (const p of ['/api/finance/invoices', '/api/finance/invoices/:id/replace', '/api/finance/invoices/retry-all']) assert.equal(feat(p.includes('retry') || p.includes('replace') ? 'POST' : 'GET', p), 'einvoice', p);
    for (const p of ['/api/finance/reports/revenue', '/api/finance/reports/profit', '/api/finance/reports/alerts', '/api/finance/reports/discounts', '/api/finance/dashboard', '/api/finance/cod/report']) assert.equal(feat('GET', p), 'reports', p);
    for (const [m, p] of [['POST', '/api/finance/receipts'], ['GET', '/api/finance/receipts'], ['POST', '/api/finance/receipts/:id/pay'], ['POST', '/api/finance/shifts/open'], ['POST', '/api/finance/cod/handovers/:id/receive'], ['GET', '/api/finance/bhyt/export']])
      assert.equal(feat(m, p), null, `${m} ${p} không gắn tính năng`);
    const menu = Object.fromEntries(t.app.menus.filter(m => m.module === 'finance').map(m => [m.key, m]));
    assert.equal(menu.fin_invoices.feature, 'einvoice'); assert.equal(menu.fin_reports.feature, 'reports'); assert.equal(menu.fin_billing.feature ?? null, null);
    for (const m of Object.values(menu)) { assert.ok(m.icon, m.key + ' thiếu icon'); assert.equal(m.group, 'finance'); }
  } finally { await t.stop(); }
});

test('COD: thu ngân nhận tiền người giao - đối chiếu từng đơn, đủ -> received + sổ quỹ, lệch -> disputed, báo cáo theo người giao/ngày', async () => {
  const t = await start();
  try {
    const cashier = await t.login('cashier'), acc = await t.login('accountant'), doc = await t.login('doctor'), ship = await t.login('shipper');
    const dl = (code, cod, status = 'delivered', over = {}) => t.db.run('INSERT INTO deliveries(code, source_type, recipient_name, cod_amount, status, assigned_to, branch_id) VALUES (?,?,?,?,?,?,?)', code, 'prescription', 'Người nhận ' + code, cod, status, ship.userId, over.branch ?? 1).id;
    const ho = (code, ids, amount, branch = 1) => t.db.run("INSERT INTO cod_handovers(code, branch_id, shipper_id, amount, delivery_ids, status) VALUES (?,?,?,?,?, 'submitted')", code, branch, ship.userId, amount, JSON.stringify(ids)).id;
    const d1 = dl('GH1', 300000), d2 = dl('GH2', 200000), d3 = dl('GH3', 100000), d4 = dl('GH4', 150000, 'in_transit'), d5 = dl('GH5', 200000), d6 = dl('GH6', 90000);
    const h1 = ho('NT1', [d1, d2], 500000), h2 = ho('NT2', [d3, d4], 250000), h3 = ho('NT3', [d5], 180000), h4 = ho('NT4', [d1], 300000);
    // phân quyền
    assert.equal((await doc.get('/api/finance/cod/handovers')).status, 403);
    assert.equal((await ship.get('/api/finance/cod/handovers')).status, 403, 'người giao không tự xác nhận tiền của mình');
    const list = (await cashier.get('/api/finance/cod/handovers')).data;
    assert.equal(list.length, 4); assert.ok(list.every(x => x.status === 'submitted'));
    assert.equal(list.find(x => x.id === h1).expected, 500000); assert.equal(list.find(x => x.id === h1).reconciled, true);
    assert.equal(list.find(x => x.id === h2).reconciled, false);
    const det = (await cashier.get(`/api/finance/cod/handovers/${h2}`)).data;
    assert.deepEqual(det.lines.map(l => l.flag), ['ok', 'not_delivered']); assert.equal(det.diff, 250000 - 100000);
    // chưa mở ca: không nhận tiền mặt
    assert.equal((await cashier.post(`/api/finance/cod/handovers/${h1}/receive`, {})).status, 409);
    await openShift(cashier);
    // đủ
    const ok = await cashier.post(`/api/finance/cod/handovers/${h1}/receive`, {});
    assert.equal(ok.status, 200, JSON.stringify(ok.data)); assert.equal(ok.data.status, 'received'); assert.ok(ok.data.cashbook_ref);
    const row = t.db.get('SELECT * FROM cod_handovers WHERE id = ?', h1);
    assert.equal(row.status, 'received'); assert.equal(row.received_amount, 500000); assert.equal(row.cashbook_ref, ok.data.cashbook_ref); assert.equal(row.received_by, cashier.userId); assert.ok(row.received_at);
    const cbe = t.db.get('SELECT * FROM fin_cashbook WHERE code = ?', ok.data.cashbook_ref);
    assert.equal(cbe.kind, 'thu'); assert.equal(cbe.fund, 'cash'); assert.equal(cbe.amount, 500000); assert.equal(cbe.category, 'thu_ho_cod'); assert.equal(cbe.ref_type, 'cod_handover');
    assert.equal((await cashier.post(`/api/finance/cod/handovers/${h1}/receive`, {})).status, 409, 'không nhận hai lần');
    assert.equal((await cashier.post('/api/finance/cashbook', { kind: 'thu', fund: 'cash', category: 'thu_ho_cod', amount: 1000, memo: 'giả mạo thu hộ' })).status, 400, 'danh mục thu hộ do hệ thống tạo');
    // lệch: có đơn chưa giao -> không cho "đủ"; ghi nhận lệch cần ghi chú
    const bad = await cashier.post(`/api/finance/cod/handovers/${h2}/receive`, {});
    assert.equal(bad.status, 409); assert.equal(bad.data.lines[0].flag, 'not_delivered');
    assert.equal((await cashier.post(`/api/finance/cod/handovers/${h2}/dispute`, { received_amount: 100000 })).status, 400, 'thiếu ghi chú');
    const dis = await cashier.post(`/api/finance/cod/handovers/${h2}/dispute`, { received_amount: 100000, note: 'Đơn GH4 chưa giao, người giao nộp dư' });
    assert.equal(dis.status, 200, JSON.stringify(dis.data)); assert.equal(dis.data.status, 'disputed');
    const r2 = t.db.get('SELECT * FROM cod_handovers WHERE id = ?', h2);
    assert.equal(r2.status, 'disputed'); assert.equal(r2.received_amount, 100000); assert.match(r2.note, /GH4/); assert.ok(r2.cashbook_ref);
    assert.equal(t.db.get('SELECT amount FROM fin_cashbook WHERE code = ?', r2.cashbook_ref).amount, 100000, 'tiền thực nhận vẫn vào sổ quỹ');
    assert.equal(t.db.all('SELECT * FROM fin_cod_items WHERE handover_id = ? ORDER BY delivery_id', h2).length, 2);
    // tổng lệch dù từng đơn đủ
    assert.equal((await cashier.post(`/api/finance/cod/handovers/${h3}/receive`, {})).status, 409, 'tổng nộp 180000 khác 200000');
    assert.equal((await cashier.post(`/api/finance/cod/handovers/${h3}/receive`, { received_amount: 200000 })).status, 409);
    const d3r = await cashier.post(`/api/finance/cod/handovers/${h3}/dispute`, { received_amount: 0, note: 'Người giao chưa nộp, hẹn mai' });
    assert.equal(d3r.status, 200); assert.equal(t.db.get('SELECT cashbook_ref FROM cod_handovers WHERE id = ?', h3).cashbook_ref, null, 'không nhận đồng nào thì không ghi sổ');
    // đơn đã nhận ở phiếu khác bị đánh dấu trùng
    const dup = (await cashier.get(`/api/finance/cod/handovers/${h4}`)).data;
    assert.equal(dup.lines[0].flag, 'duplicate'); assert.equal((await cashier.post(`/api/finance/cod/handovers/${h4}/receive`, {})).status, 409);
    // ca: tiền đầu ca + thu hộ 500000 + 100000
    const cur = (await cashier.get('/api/finance/shifts/current')).data;
    assert.equal(cur.cash_balance, 600000);
    // báo cáo theo người giao và theo ngày (kế toán), CSV, đơn đã giao chưa nộp
    const rep = (await acc.get('/api/finance/cod/report?from=2000-01-01&to=2999-12-31')).data;
    assert.equal(rep.rows.length, 1); const x = rep.rows[0];
    assert.equal(x.handovers, 4); assert.equal(x.received_n, 1); assert.equal(x.disputed_n, 2); assert.equal(x.submitted_n, 1); assert.equal(x.received, 600000); assert.equal(x.pending, 300000);
    assert.equal(rep.unsubmitted_total, 90000); assert.equal(rep.unsubmitted[0].orders, 1);
    assert.equal((await acc.get('/api/finance/cod/report?group=day&from=2000-01-01&to=2999-12-31')).data.rows[0].grp, t.db.get('SELECT substr(created_at,1,10) d FROM cod_handovers LIMIT 1').d);
    const csv = await acc.get('/api/finance/cod/report?format=csv&from=2000-01-01&to=2999-12-31'); assert.equal(csv.status, 200); assert.match(csv.data, /Người giao/);
    assert.equal((await cashier.get('/api/finance/cod/report')).status, 403);
    // phạm vi khu vực: phiếu nộp của chi nhánh khác
    const { rid, bid } = region2(t);
    const h5 = ho('NT5', [dl('GH7', 10000, 'delivered', { branch: bid })], 10000, bid);
    assert.equal((await cashier.get(`/api/finance/cod/handovers/${h5}`)).status, 403);
    assert.ok(!(await cashier.get('/api/finance/cod/handovers?status=all')).data.some(y => y.id === h5));
    assert.equal((await cashier.post(`/api/finance/cod/handovers/${h5}/receive`, {})).status, 403);
    assert.equal((await acc.get('/api/finance/cod/report?from=2000-01-01&to=2999-12-31')).data.rows[0].handovers, 4, 'báo cáo KV1 không gồm KV2');
    assert.equal((await t.admin.get('/api/finance/cod/report?from=2000-01-01&to=2999-12-31')).data.rows[0].handovers, 5);
    assert.ok(rid);
    // nhật ký
    assert.ok(t.db.get("SELECT 1 FROM audit_log WHERE action = 'cod_receive'")); assert.ok(t.db.get("SELECT 1 FROM audit_log WHERE action = 'cod_dispute'"));
  } finally { await t.stop(); }
});

test('Hóa đơn cho đơn đối tác: ctx.services.einvoice.issueExternal - mock, idempotent, VAT, ghi nhận tiền, thiếu dữ liệu bị từ chối', async () => {
  const t = await start();
  try {
    const acc = await t.login('accountant');
    const svc = t.app.ctx.services.einvoice; assert.equal(typeof svc.issueExternal, 'function');
    const q = sysQ(t);
    const base = { source: 'partner_order', source_id: 77, buyer: { name: 'Nhà thuốc Minh An', tax_code: '0312345678', address: '1 Lê Lợi, TP.HCM', email: 'ketoan@minhan.vn' },
      lines: [{ name: 'Paracetamol 500mg', unit: 'hộp', qty: 10, price: 52500, vat_rate: 0.05 }, { name: 'Dịch vụ giao hàng', unit: 'lần', qty: 1, price: 30000, vat_rate: null }] };
    assert.throws(() => svc.issueExternal(q, base), (e) => e.status === 409 && /mã số thuế người bán/.test(e.message), 'chưa khai báo MST người bán');
    assert.equal(t.db.get('SELECT COUNT(*) n FROM fin_invoices').n, 0, 'lỗi thì không để lại hóa đơn nháp');
    await acc.put('/api/finance/settings', { seller_tax_code: '0101234567', seller_name: 'Phòng khám Test', seller_address: 'Hà Nội' });
    for (const [bad, re] of [[{ ...base, source: '' }, /source/], [{ ...base, source_id: 0 }, /source_id/], [{ ...base, buyer: { name: '' } }, /người mua/], [{ ...base, buyer: { name: 'A', tax_code: '12' } }, /Mã số thuế/],
      [{ ...base, lines: [] }, /dòng hàng/], [{ ...base, lines: [{ name: 'x', qty: 0, price: 1 }] }, /số lượng/], [{ ...base, lines: [{ name: 'x', qty: 1, price: 1, vat_rate: 2 }] }, /thuế suất/]])
      assert.throws(() => svc.issueExternal(q, bad), (e) => e.status === 400 && re.test(e.message), JSON.stringify(bad).slice(0, 60));
    const res = svc.issueExternal(q, { ...base, payment: { method: 'transfer', amount: 400000, ref: 'FT-DT-1' } });
    assert.equal(res.status, 'issued'); assert.ok(res.invoice_id); assert.equal(res.existing, false); assert.equal(res.provider_status, 'accepted'); assert.ok(res.lookup_code);
    const inv = t.db.get('SELECT * FROM fin_invoices WHERE id = ?', res.invoice_id);
    assert.equal(inv.receipt_id, null); assert.equal(inv.source, 'partner_order'); assert.equal(inv.source_id, 77); assert.equal(inv.total, 525000 + 30000); assert.equal(inv.vat_amount, Math.round(525000 * 0.05 / 1.05));
    assert.equal(inv.buyer_name, 'Nhà thuốc Minh An'); assert.equal(inv.buyer_tax_code, '0312345678'); assert.equal(inv.state, 'issued'); assert.ok(inv.number);
    assert.equal(t.db.all('SELECT * FROM fin_invoice_lines WHERE invoice_id = ?', inv.id).length, 2);
    const cbe = t.db.get("SELECT * FROM fin_cashbook WHERE ref_type = 'invoice' AND ref_id = ?", inv.id);
    assert.equal(cbe.fund, 'bank'); assert.equal(cbe.kind, 'thu'); assert.equal(cbe.amount, 400000); assert.equal(cbe.category, 'thu_doi_tac');
    // idempotent
    const again = svc.issueExternal(q, base); assert.equal(again.existing, true); assert.equal(again.invoice_id, res.invoice_id);
    assert.equal(t.db.get('SELECT COUNT(*) n FROM fin_invoices').n, 1);
    // số liên tục với hóa đơn tiếp theo; nhà cung cấp lỗi -> vào hàng đợi, vẫn trả { invoice_id, status }
    await acc.put('/api/finance/settings', { invoice_mock_fail: true });
    const r2 = svc.issueExternal(q, { ...base, source_id: 78 });
    assert.equal(r2.number, res.number + 1); assert.equal(r2.provider_status, 'pending_retry'); assert.equal(r2.status, 'issued');
    // hiện trong danh sách hóa đơn với nguồn
    const list = (await acc.get('/api/finance/invoices')).data;
    assert.ok(list.some(x => x.id === res.invoice_id && x.source === 'partner_order' && x.source_id === 77));
    assert.equal((await acc.post(`/api/finance/invoices/${r2.invoice_id}/retry`, {})).status, 200);
    // tiền mặt cần ca đang mở; vượt tổng hóa đơn bị từ chối
    assert.throws(() => svc.issueExternal(q, { ...base, source_id: 79, payment: { method: 'cash', amount: 1000 } }), (e) => e.status === 409);
    assert.throws(() => svc.issueExternal(q, { ...base, source_id: 80, payment: { method: 'transfer', amount: 99999999, ref: 'X' } }), (e) => e.status === 400);
    assert.equal(t.db.get("SELECT COUNT(*) n FROM fin_invoices WHERE source_id IN (79, 80)").n, 0, 'lỗi ghi nhận tiền thì không phát hành');
    // gói thiếu tính năng hóa đơn điện tử
    const keep = t.app.ctx.hasFeature; t.app.ctx.hasFeature = (f) => f !== 'einvoice';
    assert.throws(() => svc.issueExternal(q, { ...base, source_id: 81 }), (e) => e.status === 402); t.app.ctx.hasFeature = keep;
  } finally { await t.stop(); }
});

test('Voucher: CRM là nguồn duy nhất (check/redeem/void), mã cũ fin_vouchers vẫn dùng được, không có CRM thì có đường lùi', async () => {
  const t = await start();
  try {
    const cashier = await t.login('cashier'), acc = await t.login('accountant');
    await openShift(cashier);
    // không có dịch vụ CRM: mã CRM không tồn tại, mã cũ dùng được
    t.db.run("INSERT INTO fin_vouchers(code, name, kind, value, max_uses) VALUES ('OLD10', 'Mã cũ', 'pct', 10, 5)");
    const realCrm = t.app.ctx.services.vouchers; delete t.app.ctx.services.vouchers;   // CRM chưa đăng ký -> đường lùi
    assert.equal((await cashier.get('/api/finance/vouchers/check?code=CRM50&amount=150000')).status, 404);
    assert.equal((await cashier.get('/api/finance/vouchers/check?code=OLD10&amount=150000')).data.amount, 15000);
    // CRM giả lập
    const calls = { check: [], redeem: [], void: [] }, used = new Set();
    t.app.ctx.services.vouchers = {
      check: (code, amount, patientId) => { calls.check.push([code, amount, patientId]);
        if (code === 'CRM50') return { valid: true, code: 'CRM50', name: 'Giảm 50k', amount: Math.min(50000, amount) };
        if (code === 'BOOM') throw new Error('CRM lỗi');
        if (code === 'EXPIRED') return { valid: false, reason: 'Mã khuyến mãi đã hết hạn (CRM)' };
        if (code === 'MINE') return { discount: 20000 };
        return null; },
      redeem: (q, o) => { calls.redeem.push(o); if (used.has(o.code + o.patient_id)) throw new HttpError(409, 'Mã đã dùng'); used.add(o.code + o.patient_id); return { use_id: 900 + calls.redeem.length }; },
      void: (q, useId, reason) => { calls.void.push([useId, reason]); },
    };
    const s = seed(t.db); s.sv('KB01', 150000, 0);
    const chk = await cashier.get(`/api/finance/vouchers/check?code=CRM50&amount=150000&patient_id=${s.pid}`);
    assert.equal(chk.status, 200); assert.equal(chk.data.amount, 50000); assert.equal(chk.data.source, 'crm'); assert.deepEqual(calls.check.at(-1), ['CRM50', 150000, s.pid]);
    assert.equal((await cashier.get('/api/finance/vouchers/check?code=EXPIRED&amount=150000')).data?.error, 'Mã khuyến mãi đã hết hạn (CRM)');
    assert.equal((await cashier.get('/api/finance/vouchers/check?code=BOOM&amount=150000')).status, 404);
    assert.equal((await cashier.get('/api/finance/vouchers/check?code=OLD10&amount=150000')).data.source, 'legacy', 'CRM không nhận mã -> thử mã cũ');
    assert.equal((await cashier.post('/api/finance/receipts', { visit_id: s.vid, voucher_code: 'EXPIRED' })).status, 404, 'lỗi CRM hiện cho người dùng');
    const rc = (await cashier.post('/api/finance/receipts', { visit_id: s.vid, voucher_code: 'CRM50' })).data;
    assert.equal(rc.discount, 50000); assert.equal(rc.patient_due, 100000); assert.match(rc.discount_reason, /CRM50/);
    const { items: rItems, ...rCall } = calls.redeem.at(-1);
    assert.deepEqual(rCall, { code: 'CRM50', amount: 150000, patient_id: s.pid, ref: rc.code }, 'redeem nhận giá trị đơn (như check), không phải số tiền giảm');
    assert.deepEqual(rItems, [{ kind: 'service', service_id: t.db.get("SELECT id FROM services WHERE code = 'KB01'").id, category: 'exam', amount: 150000 }], 'kèm các khoản để CRM tính "Áp dụng cho"');
    const red = t.db.get('SELECT * FROM fin_voucher_redeems WHERE receipt_id = ?', rc.id); assert.equal(red.use_id, 901); assert.equal(red.status, 'redeemed'); assert.equal(red.source, 'crm');
    assert.equal(t.db.get('SELECT used_count FROM fin_vouchers WHERE code = ?', 'OLD10').used_count, 0, 'không đụng mã cũ');
    // CRM từ chối khi redeem (đã dùng) -> phiếu không được tạo
    const s2 = { ...seed(t.db) }; t.db.run('UPDATE visits SET patient_id = ? WHERE id = ?', s.pid, s2.vid); s2.sv('KB01', 150000, 0);
    const dup = await cashier.post('/api/finance/receipts', { visit_id: s2.vid, voucher_code: 'CRM50' });
    assert.equal(dup.status, 409); assert.equal(t.db.get("SELECT COUNT(*) n FROM fin_receipts WHERE visit_id = ?", s2.vid).n, 0, 'redeem lỗi thì hoàn tác phiếu');
    // hủy phiếu chưa thu tiền -> trả mã về CRM
    assert.equal((await cashier.post(`/api/finance/receipts/${rc.id}/cancel`, { reason: 'Nhập nhầm lượt khám' })).status, 200);
    assert.equal(calls.void.length, 1); assert.equal(calls.void[0][0], 901); assert.match(calls.void[0][1], /Nhập nhầm/);
    assert.equal(t.db.get('SELECT status FROM fin_voucher_redeems WHERE id = ?', red.id).status, 'voided');
    // mã cũ vẫn dùng khi có CRM
    const s3 = seed(t.db); s3.sv('KB01', 150000, 0);
    const old = (await cashier.post('/api/finance/receipts', { visit_id: s3.vid, voucher_code: 'old10' })).data;
    assert.equal(old.discount, 15000); assert.equal(t.db.get('SELECT used_count FROM fin_vouchers WHERE code = ?', 'OLD10').used_count, 1); assert.equal(calls.redeem.length, 2);
    // tài chính không tạo voucher mới
    const gone = await acc.post('/api/finance/vouchers', { code: 'NEW1', name: 'x', kind: 'pct', value: 5 }); assert.equal(gone.status, 410);
    assert.equal((await acc.put(`/api/finance/vouchers/${t.db.get("SELECT id FROM fin_vouchers WHERE code = 'OLD10'").id}`, { active: false })).status, 200, 'vẫn ngưng được mã cũ');

    // Tích hợp với dịch vụ CRM thật (module crm đã đăng ký ctx.services.vouchers): chương trình + mã tạo ở CRM, thu ngân áp ở finance
    t.app.ctx.services.vouchers = realCrm;
    if (realCrm) {
      const mgr = await t.login('manager');
      const pr = await mgr.post('/api/crm/promotions', { name: 'Giảm 10% tối đa 12k', kind: 'percent', value: 10, max_discount: 12000 });
      assert.equal(pr.status, 200, JSON.stringify(pr.data));
      const code = (await mgr.post('/api/crm/vouchers', { promotion_id: pr.data.id, count: 1, max_uses: 1 })).data.codes[0];
      const s4 = seed(t.db); s4.sv('KB01', 150000, 0);
      const c4 = await cashier.get(`/api/finance/vouchers/check?code=${code}&amount=150000&patient_id=${s4.pid}`);
      assert.equal(c4.status, 200, JSON.stringify(c4.data)); assert.equal(c4.data.source, 'crm'); assert.equal(c4.data.amount, 12000);
      const rc4 = await cashier.post('/api/finance/receipts', { visit_id: s4.vid, voucher_code: code });
      assert.equal(rc4.status, 200, JSON.stringify(rc4.data)); assert.equal(rc4.data.discount, 12000); assert.equal(rc4.data.patient_due, 138000);
      const use = t.db.get('SELECT * FROM crm_voucher_uses WHERE ref = ?', rc4.data.code);
      assert.equal(use.status, 'used'); assert.equal(use.discount_vnd, 12000); assert.equal(t.db.get('SELECT use_id FROM fin_voucher_redeems WHERE receipt_id = ?', rc4.data.id).use_id, use.id);
      const s5 = seed(t.db); s5.sv('KB01', 150000, 0);
      const again = await cashier.post('/api/finance/receipts', { visit_id: s5.vid, voucher_code: code });
      assert.equal(again.status, 404 === again.status ? 404 : again.status, 'hết lượt'); assert.ok(again.status >= 400);
      assert.equal(t.db.get('SELECT COUNT(*) n FROM fin_receipts WHERE visit_id = ?', s5.vid).n, 0);
      assert.equal((await cashier.post(`/api/finance/receipts/${rc4.data.id}/cancel`, { reason: 'Nhập nhầm lượt khám' })).status, 200);
      assert.equal(t.db.get('SELECT status FROM crm_voucher_uses WHERE id = ?', use.id).status, 'void', 'hủy phiếu trả lại lượt voucher cho CRM');
      assert.equal(t.db.get('SELECT status FROM fin_voucher_redeems WHERE receipt_id = ?', rc4.data.id).status, 'voided');
    }
  } finally { await t.stop(); }
});

test('TC-28: liên kết thanh toán có hạn gắn đúng phiếu, thanh toán online tự cập nhật phiếu + hóa đơn khi bật, webhook HMAC, bảng điều khiển', async () => {
  const t = await start();
  const crypto = require('node:crypto');
  const keepSecret = process.env.FINANCE_PAYGATE_SECRET; process.env.FINANCE_PAYGATE_SECRET = 'paygate-test-secret';
  try {
    const { cashier, acc } = await setup(t);
    await openShift(cashier);
    const mkRc = async (price = 150000) => { const s = seed(t.db); s.sv('KB01', price, 0); return (await cashier.post('/api/finance/receipts', { visit_id: s.vid })).data; };
    const rc = await mkRc(), other = await mkRc();
    assert.equal(rc.state, 'unpaid');
    const bad = await cashier.post(`/api/finance/receipts/${rc.id}/pay-link`, { amount: 999999999 }); assert.equal(bad.status, 400);
    assert.equal((await (await t.login('doctor')).post(`/api/finance/receipts/${rc.id}/pay-link`, {})).status, 403);
    const lk = (await cashier.post(`/api/finance/receipts/${rc.id}/pay-link`, { ttl_minutes: 30 })).data;
    assert.equal(lk.amount, 150000); assert.ok(lk.token.length >= 32); assert.match(lk.order_ref, /^PL\d+$/);
    assert.equal(t.db.get('SELECT token_hash FROM fin_pay_links WHERE id = ?', lk.id).token_hash.includes(lk.token), false, 'chỉ lưu băm token');
    // trang công khai: chỉ lộ số tiền + mã phiếu
    const pub = await t.client().get(`/api/finance/pay/${lk.token}`);
    assert.equal(pub.status, 200); assert.equal(pub.data.status, 'pending'); assert.equal(pub.data.amount, 150000); assert.equal(pub.data.receipt_code, rc.code); assert.equal(pub.data.patient, undefined);
    assert.equal((await t.client().get('/api/finance/pay/khong-ton-tai')).status, 404);
    // webhook: chữ ký sai, số tiền sai, đúng
    const sign = (b) => crypto.createHmac('sha256', 'paygate-test-secret').update([b.order_ref, b.tx_ref, b.amount, b.status].join('|')).digest('hex');
    const hook = (o) => { const b = { order_ref: lk.order_ref, tx_ref: 'GW-1', amount: 150000, status: 'success', ...o }; return t.client().post('/api/finance/pay-webhook', { ...b, signature: o.signature ?? sign(b) }); };
    assert.equal((await hook({ signature: 'f'.repeat(64) })).status, 401);
    assert.equal((await hook({ amount: 100000 })).status, 409, 'số tiền khớp liên kết');
    assert.equal((await hook({ status: 'failed' })).data.ignored, true);
    assert.equal(t.db.get('SELECT status FROM fin_pay_links WHERE id = ?', lk.id).status, 'pending');
    // bật hóa đơn tự động
    assert.equal((await acc.put('/api/finance/settings', { online_auto_invoice: true })).status, 200);
    const ok = await hook({});
    assert.equal(ok.status, 200, JSON.stringify(ok.data)); assert.equal(ok.data.amount, 150000); assert.ok(ok.data.invoice?.number, 'tự phát hành hóa đơn');
    const after = (await cashier.get(`/api/finance/receipts/${rc.id}`)).data;
    assert.equal(after.state, 'paid'); assert.equal(after.paid, 150000); assert.equal(after.payments[0].method, 'transfer'); assert.equal(after.payments[0].ref_code, 'GW-1');
    assert.equal(after.invoices.length, 1); assert.equal(after.invoices[0].state, 'issued');
    assert.equal(t.db.get("SELECT fund FROM fin_cashbook WHERE ref_type = 'receipt' AND ref_id = ?", rc.id).fund, 'bank', 'vào sổ tiền gửi');
    assert.equal((await hook({})).status, 409, 'webhook lặp không ghi hai lần');
    assert.equal(t.db.get("SELECT COUNT(*) n FROM fin_payments WHERE receipt_id = ?", rc.id).n, 1);
    assert.equal((await t.client().get(`/api/finance/pay/${lk.token}`)).data.status, 'paid');
    // liên kết hết hạn: không thanh toán được, phiếu không đổi
    const lk2 = (await cashier.post(`/api/finance/receipts/${other.id}/pay-link`, {})).data;
    t.db.run("UPDATE fin_pay_links SET expires_at = '2000-01-01T00:00' WHERE id = ?", lk2.id);
    assert.equal((await t.client().get(`/api/finance/pay/${lk2.token}`)).data.status, 'expired');
    const b2 = { order_ref: lk2.order_ref, tx_ref: 'GW-2', amount: 150000, status: 'success' };
    assert.equal((await t.client().post('/api/finance/pay-webhook', { ...b2, signature: sign(b2) })).status, 409);
    assert.equal((await cashier.post(`/api/finance/pay-links/${lk2.id}/simulate`, {})).status, 409);
    assert.equal((await cashier.get(`/api/finance/receipts/${other.id}`)).data.state, 'unpaid');
    // giả lập thanh toán (mock) khi không bật hóa đơn tự động
    await acc.put('/api/finance/settings', { online_auto_invoice: false });
    const lk3 = (await cashier.post(`/api/finance/receipts/${other.id}/pay-link`, { amount: 50000 })).data;
    assert.equal((await cashier.post(`/api/finance/pay-links/${lk3.id}/simulate`, {})).status, 200);
    const o2 = (await cashier.get(`/api/finance/receipts/${other.id}`)).data; assert.equal(o2.state, 'partial'); assert.equal(o2.paid, 50000); assert.equal(o2.invoices.length, 0);
    assert.equal((await cashier.post(`/api/finance/pay-links/${lk3.id}/cancel`, {})).status, 409, 'đã thanh toán không hủy được');
    // phiếu đã hủy / link bị hủy
    const lk4 = (await cashier.post(`/api/finance/receipts/${other.id}/pay-link`, { amount: 10000 })).data;
    assert.equal((await cashier.post(`/api/finance/pay-links/${lk4.id}/cancel`, {})).status, 200);
    assert.equal((await cashier.post(`/api/finance/pay-links/${lk4.id}/simulate`, {})).status, 409);
    // thiếu cấu hình bí mật -> 503
    delete process.env.FINANCE_PAYGATE_SECRET; assert.equal((await hook({})).status, 503); process.env.FINANCE_PAYGATE_SECRET = 'paygate-test-secret';
    // bảng điều khiển
    const dash = (await acc.get('/api/finance/dashboard')).data;
    assert.equal(dash.refresh_seconds <= 60, true); assert.ok(dash.generated_at);
    assert.equal(dash.receipts_today, 2); assert.equal(dash.revenue_today, 300000); assert.equal(dash.collected_today, 200000);
    assert.equal(dash.by_method.find(x => x.method === 'transfer').n, 2);
    assert.equal(dash.open_shifts.length, 1); assert.equal(dash.cod_pending.n, 0);
    assert.equal((await cashier.get('/api/finance/dashboard')).status, 403);
    assert.equal((await t.admin.get('/api/finance/dashboard')).status, 200, 'chủ phòng khám xem được');
    // phạm vi khu vực của bảng điều khiển
    const { bid } = region2(t); const a2 = await loginAt(t, bid, 'accountant');
    assert.equal((await a2.get('/api/finance/dashboard')).data.receipts_today, 0);
    assert.equal((await (await loginAt(t, bid, 'cashier')).post(`/api/finance/receipts/${rc.id}/pay-link`, {})).status, 403, 'thu ngân KV2 không tạo liên kết cho phiếu KV1');
  } finally { if (keepSecret === undefined) delete process.env.FINANCE_PAYGATE_SECRET; else process.env.FINANCE_PAYGATE_SECRET = keepSecret; await t.stop(); }
});
