// TC-14 (lô hồ sơ BHYT, xuất toán) và TC-16 (công nợ bảo hiểm tư nhân, thanh toán lô, tuổi nợ).
const test = require('node:test');
const assert = require('node:assert');
const { start } = require('./helper');

const F = '/api/finance';
const ALL = 'from=2000-01-01&to=2999-12-31';
let seq = 0;

function seed(db, { payer = 'self', branch = 1 } = {}) {
  const u = db.get('SELECT id FROM users WHERE username = ?', 'admin').id;
  const n = db.get('SELECT COUNT(*) n FROM patients').n + 1;
  const pid = db.run('INSERT INTO patients(code, full_name, dob, gender, insurance_no, insurance_from, insurance_to) VALUES (?,?,?,?,?,?,?)',
    'BN' + n, 'Nguyễn Văn ' + n, '1990-01-01', 'male', payer === 'bhyt' ? 'HC40100123456' + String(n).padStart(2, '0') : null, '2026-01-01', '2099-12-31').id;
  const vid = db.run('INSERT INTO visits(code, patient_id, doctor_id, payer, registered_at) VALUES (?,?,?,?,?)', 'LK' + n, pid, u, payer, '2026-12-19T08:00').id;
  const sv = (code, price, bhyt) => {
    const sid = db.get('SELECT id FROM services WHERE code = ?', code)?.id ?? db.run('INSERT INTO services(code,name,category,price,bhyt_price,bhyt_code) VALUES (?,?,?,?,?,?)', code, 'Dịch vụ ' + code, 'exam', price, bhyt, 'MA' + code).id;
    return db.run('INSERT INTO visit_services(visit_id, service_id, quantity, unit_price, status) VALUES (?,?,?,?,?)', vid, sid, 1, price, 'ordered').id;
  };
  if (branch !== 1) { db.run('UPDATE patients SET branch_id = ? WHERE id = ?', branch, pid); db.run('UPDATE visits SET branch_id = ? WHERE id = ?', branch, vid); }
  return { u, pid, vid, sv };
}
async function setup(t, { facility = true } = {}) {
  const cashier = await t.login('cashier'), mgr = await t.login('manager'), acc = await t.login('accountant');
  if (facility) await acc.put(`${F}/settings`, { seller_tax_code: '0101234567', seller_name: 'Phòng khám Test', seller_address: 'Hà Nội', facility_code: '01001' });
  await cashier.post(`${F}/shifts/open`, {});
  return { cashier, mgr, acc };
}
// Phiếu thu BHYT: 150000, giá BHYT 100000 => BHYT chi 80000. icd = mã bệnh.
async function bhytReceipt(t, cashier, icd = 'J00', branch = 1) {
  const s = seed(t.db, { payer: 'bhyt', branch }); s.sv('KB-BH', 150000, 100000);
  if (icd) t.db.run("INSERT INTO prescriptions(code, visit_id, patient_id, doctor_id, diagnosis_icd) VALUES (?,?,?,?,?)", 'DT' + (++seq) + Date.now(), s.vid, s.pid, s.u, icd);
  const rc = await cashier.post(`${F}/receipts`, { visit_id: s.vid, payments: [{ method: 'cash', amount: 70000 }] });
  assert.equal(rc.status, 200, JSON.stringify(rc.data));
  return s;
}
// Phiếu thu có bảo hiểm tư nhân trả toàn bộ: trả về id hồ sơ công nợ.
async function privReceipt(t, cashier, insurer, amount, branch = 1) {
  const s = seed(t.db, { branch }); s.sv('PR' + (++seq), amount, 0);
  const pol = await cashier.post(`${F}/policies`, { patient_id: s.pid, insurer_name: insurer, policy_no: 'P' + seq, limit_total: 100000000, copay_pct: 0, valid_to: '2099-12-31' });
  assert.equal(pol.status, 200, JSON.stringify(pol.data));
  const rc = await cashier.post(`${F}/receipts`, { visit_id: s.vid, policy_id: pol.data.id });
  assert.equal(rc.status, 200, JSON.stringify(rc.data));
  return t.db.get('SELECT * FROM fin_ins_claims WHERE receipt_id = ?', rc.data.id);
}

test('TC-14: lập lô, kiểm cấu trúc chặn gửi, gửi mock, kết quả giám định, xử lý xuất toán, số liệu bất biến', async () => {
  const t = await start();
  try {
    const { cashier, mgr, acc } = await setup(t, { facility: false });
    const a = await bhytReceipt(t, cashier), b = await bhytReceipt(t, cashier), c = await bhytReceipt(t, cashier);
    await bhytReceipt(t, cashier, 'abc');   // ICD sai định dạng
    await bhytReceipt(t, cashier, null);    // thiếu ICD

    assert.equal((await cashier.post(`${F}/claims/batches`, { from: '2000-01-01', to: '2999-12-31' })).status, 403);
    assert.equal((await acc.post(`${F}/claims/batches`, { from: '2026-13-01', to: '2999-12-31' })).status, 400);
    const cr = await acc.post(`${F}/claims/batches`, { from: '2000-01-01', to: '2999-12-31' });
    assert.equal(cr.status, 200, JSON.stringify(cr.data));
    assert.equal(cr.data.records, 3); assert.equal(cr.data.total_claimed, 240000);
    assert.equal(cr.data.errors.length, 2, 'hồ sơ lỗi được liệt kê kèm lý do');
    assert.ok(cr.data.errors.some(e => e.reasons.join().includes('ICD')));
    assert.match(cr.data.code, /^LH-BHYT-\d{4}-000001$/);
    const id = cr.data.id;
    // tạo lại cùng kỳ: các hồ sơ đã vào lô nên không còn hồ sơ mới
    assert.equal((await acc.post(`${F}/claims/batches`, { from: '2000-01-01', to: '2999-12-31' })).status, 409);

    // chưa có mã cơ sở KCB: kiểm cấu trúc không đạt, chặn gửi
    const v1 = await acc.post(`${F}/claims/batches/${id}/validate`, {});
    assert.equal(v1.data.ok, false); assert.ok(v1.data.errors.some(e => e.code === 'facility'));
    assert.equal((await acc.post(`${F}/claims/batches/${id}/submit`, {})).status, 409);
    assert.equal((await acc.put(`${F}/claims/batches/${id}`, { facility_code: 'AB' })).status, 400);
    assert.equal((await acc.put(`${F}/claims/batches/${id}`, { facility_code: '01001' })).status, 200);
    const v2 = await acc.post(`${F}/claims/batches/${id}/validate`, {});
    assert.equal(v2.data.ok, true, JSON.stringify(v2.data.errors));
    const x1 = await acc.get(`${F}/claims/batches/${id}/xml?file=xml1`); assert.match(x1.data, /^<\?xml/); assert.ok(x1.data.includes('<MA_CSKCB>01001</MA_CSKCB>'));
    assert.equal((await acc.get(`${F}/claims/batches/${id}/xml?file=xml9`)).status, 400);

    const sub = await acc.post(`${F}/claims/batches/${id}/submit`, {});
    assert.equal(sub.status, 200); assert.equal(sub.data.mock, true); assert.match(sub.data.ref, /^MOCK-GD-/); assert.match(sub.data.note, /đăng ký/);
    assert.equal((await acc.put(`${F}/claims/batches/${id}`, { facility_code: '02002' })).status, 409);

    // ghi kết quả: a duyệt đủ, b xuất toán một phần, c xuất toán toàn bộ
    const items = (await acc.get(`${F}/claims/batches/${id}`)).data.items, it = (v) => items.find(x => x.visit_id === v.vid);
    assert.equal((await acc.post(`${F}/claims/batches/${id}/result`, { items: [{ item_id: it(a).id, approved: 80000 }] })).status, 400, 'thiếu kết quả');
    assert.equal((await acc.post(`${F}/claims/batches/${id}/result`, { approve_rest: true, items: [{ item_id: it(b).id, approved: 90000 }] })).status, 400, 'duyệt vượt đề nghị');
    assert.equal((await acc.post(`${F}/claims/batches/${id}/result`, { approve_rest: true, items: [{ item_id: it(b).id, approved: 50000 }] })).status, 400, 'xuất toán phải có lý do');
    const rs = await acc.post(`${F}/claims/batches/${id}/result`, { approve_rest: true, items: [{ item_id: it(b).id, approved: 50000, reject_reason: 'Sai mức hưởng' }, { item_id: it(c).id, approved: 0, reject_reason: 'Thẻ không đúng tuyến' }] });
    assert.equal(rs.status, 200, JSON.stringify(rs.data)); assert.equal(rs.data.total_approved, 130000); assert.equal(rs.data.total_rejected, 110000); assert.equal(rs.data.status, 'reviewed');
    assert.equal((await acc.post(`${F}/claims/batches/${id}/result`, { approve_rest: true, items: [] })).status, 409, 'chỉ ghi một lần');
    const rep = (await acc.get(`${F}/claims/batches/${id}/report`)).data;
    assert.equal(rep.claimed - rep.approved - rep.rejected, 0); assert.equal(rep.unresolved, 110000);
    assert.match((await acc.get(`${F}/claims/batches/${id}/report?format=csv`)).data, /Xuất toán/);

    // xử lý xuất toán
    assert.equal((await acc.post(`${F}/claims/items/${it(a).id}/resolve`, { resolution: 'patient', reason: 'không có xuất toán' })).status, 409);
    assert.equal((await acc.post(`${F}/claims/items/${it(b).id}/resolve`, { resolution: 'adjust', reason: 'Điều chỉnh giảm thu' })).status, 403, 'điều chỉnh cần mã duyệt');
    const ap = (await acc.post(`${F}/approvals`, { type: 'adjust', amount: 30000, reason: 'Điều chỉnh xuất toán BHYT' })).data.id;
    assert.equal((await acc.post(`${F}/approvals/${ap}/approve`, {})).status, 403, 'người nhập không tự duyệt');
    assert.equal((await acc.post(`${F}/claims/items/${it(b).id}/resolve`, { resolution: 'adjust', reason: 'Điều chỉnh giảm thu', approval_id: ap })).status, 403, 'chưa duyệt');
    assert.equal((await mgr.post(`${F}/approvals/${ap}/approve`, {})).status, 200);
    const adj = await acc.post(`${F}/claims/items/${it(b).id}/resolve`, { resolution: 'adjust', reason: 'Điều chỉnh giảm thu', approval_id: ap });
    assert.equal(adj.status, 200, JSON.stringify(adj.data));
    assert.equal(t.db.get('SELECT amount FROM fin_claim_adjustments WHERE item_id = ?', it(b).id).amount, 30000);
    assert.equal((await acc.post(`${F}/claims/items/${it(b).id}/resolve`, { resolution: 'receivable', reason: 'đổi ý' })).status, 409, 'đã xử lý');
    const pt = await acc.post(`${F}/claims/items/${it(c).id}/resolve`, { resolution: 'patient', reason: 'Người bệnh không đúng tuyến' });
    assert.equal(pt.status, 200); const rv = t.db.get('SELECT * FROM fin_receivables WHERE id = ?', pt.data.receivable_id);
    assert.equal(rv.payer_type, 'patient'); assert.equal(rv.amount, 80000); assert.equal(rv.patient_id, c.pid);
    assert.equal((await acc.get(`${F}/claims/batches/${id}`)).data.batch.status, 'closed', 'xử lý hết xuất toán thì đóng lô');

    // số liệu bất biến
    assert.throws(() => t.db.run('UPDATE fin_claim_batches SET total_claimed = 1 WHERE id = ?', id), /đã đóng|bất biến/);
    assert.throws(() => t.db.run('UPDATE fin_claim_items SET claimed = 1 WHERE id = ?', it(a).id), /bất biến/);
    assert.throws(() => t.db.run('UPDATE fin_claim_items SET approved = 1 WHERE id = ?', it(b).id), /một lần/);
    assert.throws(() => t.db.run('DELETE FROM fin_claim_items'), /không xóa/);
    assert.throws(() => t.db.run('UPDATE fin_receivables SET amount = 1'), /bất biến/);
    for (const [act, ent] of [['create', 'claim_batch'], ['validate', 'claim_batch'], ['submit', 'claim_batch'], ['result', 'claim_batch'], ['resolve', 'claim_item'], ['export', 'claim_batch_xml']])
      assert.ok(t.db.get('SELECT 1 FROM audit_log WHERE action = ? AND entity = ?', act, ent), act);

    // khoản phải thu BHXH: giữ khiếu nại rồi thu về tiền gửi
    const d = await bhytReceipt(t, cashier), cb2 = await acc.post(`${F}/claims/batches`, { from: '2000-01-01', to: '2999-12-31', facility_code: '01001' });
    assert.equal(cb2.data.records, 1);
    await acc.post(`${F}/claims/batches/${cb2.data.id}/validate`, {}); await acc.post(`${F}/claims/batches/${cb2.data.id}/submit`, {});
    const i2 = (await acc.get(`${F}/claims/batches/${cb2.data.id}`)).data.items[0];
    await acc.post(`${F}/claims/batches/${cb2.data.id}/result`, { items: [{ item_id: i2.id, approved: 0, reject_reason: 'Xuất toán' }] });
    const rc = await acc.post(`${F}/claims/items/${i2.id}/resolve`, { resolution: 'receivable', reason: 'Khiếu nại BHXH' });
    assert.equal(t.db.get('SELECT payer_type FROM fin_receivables WHERE id = ?', rc.data.receivable_id).payer_type, 'bhyt');
    assert.equal((await acc.post(`${F}/receivables/${rc.data.receivable_id}/settle`, { amount: 90000 })).status, 409, 'vượt số còn phải thu');
    const st = await acc.post(`${F}/receivables/${rc.data.receivable_id}/settle`, { amount: 80000 });
    assert.equal(st.status, 200); assert.equal(t.db.get('SELECT status FROM fin_receivables WHERE id = ?', rc.data.receivable_id).status, 'settled');
    assert.equal(t.db.get("SELECT amount FROM fin_cashbook WHERE fund = 'bank' AND category = 'thu_bao_hiem' AND ref_type = 'receivable'").amount, 80000);
    void d;
    assert.equal((await cashier.get(`${F}/receivables`)).status, 403);
  } finally { await t.stop(); }
});

test('TC-16: đồng bộ hồ sơ, tuổi nợ 0-30/31-60/61-90/>90, nhắc hạn, phân bổ thanh toán lô, từ chối về bệnh nhân, phân quyền', async () => {
  const t = await start();
  try {
    const { cashier, acc } = await setup(t);
    const c1 = await privReceipt(t, cashier, 'Bảo Việt', 1000000), c2 = await privReceipt(t, cashier, 'Bảo Việt', 2000000);
    const c3 = await privReceipt(t, cashier, 'Bảo Việt', 3000000), c4 = await privReceipt(t, cashier, 'Bảo Việt', 4000000);
    const c5 = await privReceipt(t, cashier, 'Prudential', 500000);
    assert.equal(t.db.get('SELECT COUNT(*) n FROM fin_ins_claims').n, 5, 'phiếu thu tự sinh hồ sơ công nợ');
    assert.equal(c1.status, 'pending');
    assert.equal((await cashier.get(`${F}/ins/claims`)).status, 403);
    assert.equal((await cashier.get(`${F}/ins/aging`)).status, 403);

    // đồng bộ lại dữ liệu cũ (idempotent): xóa hồ sơ công nợ không được (trigger), nên chèn dòng bên thứ ba cũ rồi sync
    const s = seed(t.db); s.sv('OLD1', 100000, 0);
    const pol = t.db.run('INSERT INTO fin_policies(patient_id, insurer_name, policy_no, limit_total) VALUES (?,?,?,?)', s.pid, 'AIA', 'A1', 1000000).id;
    const rid = t.db.run('INSERT INTO fin_receipts(code, visit_id, patient_id, cashier_id, shift_id, counter, subtotal, patient_gross, patient_due, third_pay, third_type, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)',
      'OLD-1', s.vid, s.pid, s.u, null, 'Q1', 100000, 100000, 0, 100000, 'private', '2026-01-01T08:00').id;
    t.db.run("INSERT INTO fin_third_party(receipt_id, payer_type, ref_id, amount, created_at) VALUES (?,?,?,?,?)", rid, 'private', pol, 100000, '2026-01-01T08:00');
    assert.equal((await acc.post(`${F}/ins/claims/sync`, {})).data.created, 1);
    assert.equal((await acc.post(`${F}/ins/claims/sync`, {})).data.created, 0, 'idempotent');
    assert.equal(t.db.get("SELECT insurer FROM fin_ins_claims WHERE receipt_id = ?", rid).insurer, 'AIA');

    // tuổi nợ: gửi hồ sơ với ngày khác nhau (as_of cố định 2026-12-20)
    const sub = (c, at) => acc.post(`${F}/ins/claims/${c.id}/submit`, { submitted_at: at });
    assert.equal((await sub(c1, '2026-12-10')).status, 200);   // 10 ngày
    assert.equal((await sub(c2, '2026-11-10')).status, 200);   // 40 ngày
    assert.equal((await sub(c3, '2026-10-10')).status, 200);   // 71 ngày
    assert.equal((await sub(c4, '2026-08-01')).status, 200);   // 141 ngày
    assert.equal((await sub(c5, '2026-11-20')).status, 200);   // 30 ngày (biên 0-30)
    assert.equal((await sub(c1, '2026-12-10')).status, 409, 'không gửi hai lần');
    assert.equal((await acc.post(`${F}/ins/claims/${c1.id}/submit`, { submitted_at: 'x' })).status, 409);
    assert.equal(t.db.get('SELECT due_date FROM fin_ins_claims WHERE id = ?', c1.id).due_date, '2027-01-09', 'hạn = ngày gửi + 30');
    const ag = (await acc.get(`${F}/ins/aging?as_of=2026-12-20`)).data, bv = ag.rows.find(x => x.insurer === 'Bảo Việt'), pr = ag.rows.find(x => x.insurer === 'Prudential');
    assert.deepEqual([bv.d0_30, bv.d31_60, bv.d61_90, bv.d90p, bv.total], [1000000, 2000000, 3000000, 4000000, 10000000]);
    assert.deepEqual([pr.d0_30, pr.d31_60, pr.d61_90, pr.d90p], [500000, 0, 0, 0]);
    assert.equal(ag.total.total, 10600000);
    const aia = ag.rows.find(x => x.insurer === 'AIA'); assert.equal(aia.d90p, 100000, 'chưa gửi: tính từ ngày tạo hồ sơ');
    assert.match((await acc.get(`${F}/ins/aging?as_of=2026-12-20&format=csv`)).data, /Trên 90 ngày/);
    assert.equal((await acc.get(`${F}/ins/aging?as_of=2026-02-30`)).status, 400);

    // nhắc hạn: gửi từ 2026-08-01 + 30 = 2026-08-31 đã quá hạn (so với ngày hiện tại của hệ thống)
    const rem = (await acc.get(`${F}/ins/reminders`)).data;
    assert.ok(rem.some(x => x.id === c4.id && x.overdue && x.days_overdue > 0)); assert.ok(!rem.some(x => x.id === c1.id));

    // duyệt / từ chối
    assert.equal((await acc.post(`${F}/ins/claims/${c1.id}/approve`, { approved_amount: 2000000 })).status, 400, 'duyệt vượt đề nghị');
    assert.equal((await acc.post(`${F}/ins/claims/${c1.id}/approve`, { approved_amount: 900000 })).status, 400, 'duyệt thiếu cần lý do');
    assert.equal((await acc.post(`${F}/ins/claims/${c1.id}/approve`, { approved_amount: 900000, reason: 'Ngoài quyền lợi' })).status, 200);
    assert.equal((await acc.post(`${F}/ins/claims/${c2.id}/approve`, {})).status, 200);
    assert.equal((await acc.post(`${F}/ins/claims/${c5.id}/approve`, {})).status, 200);
    assert.equal((await acc.post(`${F}/ins/claims/${c3.id}/reject`, {})).status, 400, 'từ chối cần lý do');
    assert.equal((await acc.post(`${F}/ins/claims/${c3.id}/reject`, { reason: 'Bệnh có từ trước' })).status, 200);
    assert.equal((await acc.post(`${F}/ins/claims/${c2.id}/to-patient`, { reason: 'không từ chối' })).status, 409, 'chỉ chuyển hồ sơ bị từ chối');

    // thanh toán lô
    const pay = (b) => acc.post(`${F}/ins/payments`, { insurer: 'Bảo Việt', ref: 'FT-' + (++seq), ...b });
    assert.equal((await pay({ amount: 2900000, allocations: [{ claim_id: c1.id, amount: 900000 }, { claim_id: c2.id, amount: 1900000 }] })).status, 400, 'tổng phân bổ lệch tổng lô');
    assert.equal((await pay({ amount: 1000000, allocations: [{ claim_id: c1.id, amount: 1000000 }] })).status, 409, 'vượt số đã duyệt');
    assert.equal((await pay({ amount: 100, allocations: [{ claim_id: c3.id, amount: 100 }] })).status, 409, 'hồ sơ bị từ chối không nhận tiền');
    assert.equal((await pay({ amount: 500000, allocations: [{ claim_id: c5.id, amount: 500000 }] })).status, 400, 'sai hãng');
    assert.equal(t.db.get("SELECT COUNT(*) n FROM fin_ins_payments").n, 0, 'lỗi thì không ghi gì');
    const bank0 = t.db.get("SELECT COALESCE(SUM(amount),0) n FROM fin_cashbook WHERE fund = 'bank' AND kind = 'thu'").n;
    const ok = await pay({ ref: 'FT-OK', amount: 2900000, allocations: [{ claim_id: c1.id, amount: 900000 }, { claim_id: c2.id, amount: 2000000 }] });
    assert.equal(ok.status, 200, JSON.stringify(ok.data));
    assert.equal(t.db.get("SELECT COALESCE(SUM(amount),0) n FROM fin_cashbook WHERE fund = 'bank' AND kind = 'thu'").n - bank0, 2900000, 'ghi sổ quỹ tiền gửi đúng tổng lô');
    assert.equal(t.db.get('SELECT status FROM fin_ins_claims WHERE id = ?', c1.id).status, 'paid');
    assert.equal((await pay({ ref: 'FT-OK', amount: 100, allocations: [{ claim_id: c2.id, amount: 100 }] })).status, 409, 'trùng mã tham chiếu');
    assert.throws(() => t.db.run('UPDATE fin_ins_payments SET amount = 1'), /chỉ thêm/);
    assert.throws(() => t.db.run('DELETE FROM fin_ins_alloc'), /chỉ thêm/);
    const pays = (await acc.get(`${F}/ins/payments?insurer=${encodeURIComponent('Bảo Việt')}`)).data; assert.equal(pays.length, 1); assert.equal(pays[0].allocations.length, 2);

    // từ chối -> về người bệnh
    const tp = await acc.post(`${F}/ins/claims/${c3.id}/to-patient`, { reason: 'Người bệnh tự thanh toán' });
    assert.equal(tp.status, 200); assert.equal(tp.data.amount, 3000000);
    const rv = t.db.get('SELECT * FROM fin_receivables WHERE id = ?', tp.data.receivable_id); assert.equal(rv.payer_type, 'patient'); assert.equal(rv.patient_id, c3.patient_id);
    assert.equal(t.db.get('SELECT status FROM fin_ins_claims WHERE id = ?', c3.id).status, 'to_patient');
    assert.equal((await acc.post(`${F}/ins/claims/${c3.id}/to-patient`, { reason: 'lần hai nữa' })).status, 409);
    const ag2 = (await acc.get(`${F}/ins/aging?as_of=2026-12-20`)).data; assert.equal(ag2.rows.find(x => x.insurer === 'Bảo Việt').total, 4000000, 'chỉ còn hồ sơ c4 chưa duyệt');
    const sm = (await acc.get(`${F}/ins/summary`)).data.rows.find(x => x.insurer === 'Bảo Việt'); assert.equal(sm.n_paid, 2); assert.equal(sm.n_to_patient, 1); assert.equal(sm.n_submitted, 1);
    for (const [act, ent] of [['submit', 'ins_claim'], ['approve', 'ins_claim'], ['reject', 'ins_claim'], ['to_patient', 'ins_claim'], ['payment', 'ins_payment'], ['report', 'ins_aging']])
      assert.ok(t.db.get('SELECT 1 FROM audit_log WHERE action = ? AND entity = ?', act, ent), act);
  } finally { await t.stop(); }
});

test('phạm vi khu vực: KV1 không thấy lô/hồ sơ KV2; báo cáo thấy khi có nhóm liên kết reports', async () => {
  const t = await start();
  try {
    const { cashier, acc } = await setup(t);
    t.db.run("INSERT OR IGNORE INTO regions(id, code, name) VALUES (2, 'KV2', 'Khu vực 2')");
    t.db.run("INSERT OR IGNORE INTO branches(id, code, name, region_id) VALUES (3, 'CN03', 'Chi nhánh KV2', 2)");
    // dữ liệu KV2: lô BHYT + hồ sơ bảo hiểm tư nhân
    const accB = await t.login('accountant'); await t.admin.put(`/api/users/${accB.userId}`, { branch_id: 3 });
    const cB = await t.login('cashier'); await t.admin.put(`/api/users/${cB.userId}`, { branch_id: 3 });
    assert.equal((await cB.post(`${F}/shifts/open`, { counter: 'Q1' })).status, 200);
    await accB.put(`${F}/settings`, { facility_code: '01001' });
    const sb = await bhytReceipt(t, cB, 'J00', 3);
    const insB = await privReceipt(t, cB, 'Bảo Minh', 700000, 3);
    assert.equal(t.db.get('SELECT branch_id FROM fin_receipts WHERE visit_id = ?', sb.vid).branch_id, 3);
    const batchB = await accB.post(`${F}/claims/batches`, { from: '2000-01-01', to: '2999-12-31' });
    assert.equal(batchB.status, 200, JSON.stringify(batchB.data));
    assert.equal(insB.branch_id, 3);
    await accB.post(`${F}/ins/claims/${insB.id}/submit`, { submitted_at: '2026-12-01' });

    // KV1 (kế toán chi nhánh 1)
    assert.equal((await acc.get(`${F}/claims/batches`)).data.length, 0);
    assert.equal((await acc.get(`${F}/claims/batches/${batchB.data.id}`)).status, 403);
    assert.equal((await acc.post(`${F}/claims/batches`, { from: '2000-01-01', to: '2999-12-31', branch_id: 3 })).status, 403);
    assert.equal((await acc.post(`${F}/claims/batches/${batchB.data.id}/submit`, {})).status, 403);
    assert.equal((await acc.get(`${F}/ins/claims`)).data.length, 0);
    assert.equal((await acc.post(`${F}/ins/claims/${insB.id}/approve`, {})).status, 403);
    assert.equal((await acc.post(`${F}/ins/payments`, { insurer: 'Bảo Minh', amount: 1, allocations: [{ claim_id: insB.id, amount: 1 }] })).status, 403);
    assert.equal((await acc.get(`${F}/ins/aging?as_of=2026-12-20`)).data.rows.length, 0);
    assert.equal((await acc.get(`${F}/claims/summary?${ALL}`)).data.rows.length, 0);
    assert.equal((await acc.get(`${F}/claims/summary?${ALL}&branch_id=3`)).status, 403);
    // KV2 thấy dữ liệu của mình
    assert.equal((await accB.get(`${F}/claims/batches`)).data.length, 1);
    assert.equal((await accB.get(`${F}/ins/aging?as_of=2026-12-20`)).data.rows.length, 1);

    // liên kết chỉ phần patients: báo cáo vẫn không thấy
    const lk = t.db.run('INSERT INTO region_links(name, scopes) VALUES (?,?)', 'Nhóm', 'patients').id;
    for (const rg of [1, 2]) t.db.run('INSERT INTO region_link_members(link_id, region_id) VALUES (?,?)', lk, rg);
    assert.equal((await acc.get(`${F}/ins/aging?as_of=2026-12-20`)).data.rows.length, 0);
    t.db.run("UPDATE region_links SET scopes = 'patients,reports' WHERE id = ?", lk);
    assert.equal((await acc.get(`${F}/ins/aging?as_of=2026-12-20`)).data.rows.length, 1, 'có phần reports thì báo cáo thấy KV2');
    assert.equal((await acc.get(`${F}/claims/summary?${ALL}`)).data.rows.length, 1);
    assert.equal((await acc.get(`${F}/claims/batches/${batchB.data.id}`)).status, 403, 'thao tác nghiệp vụ vẫn không mở sang KV2');
    assert.equal((await acc.post(`${F}/ins/claims/${insB.id}/approve`, {})).status, 403);
    assert.equal((await t.admin.get(`${F}/ins/aging?as_of=2026-12-20`)).data.rows.length, 1, 'chủ thấy tất cả');
  } finally { await t.stop(); }
});
