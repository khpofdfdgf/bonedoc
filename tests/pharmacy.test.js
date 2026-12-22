const test = require('node:test');
const assert = require('node:assert');
const { start } = require('./helper');
const U = require('../modules/pharmacy/util');

const FAR = U.addMonths(U.today(), 24), MID = U.addMonths(U.today(), 12), PAST = U.addDays(U.today(), -10);
let seq = 0;

async function setup() {
  const t = await start();
  t.ph = await t.login('pharmacist');
  t.db.run('UPDATE users SET practice_license_no = ? WHERE id = ?', 'CCHN-001', t.ph.userId);
  t.mgr = await t.login('manager');
  t.acc = await t.login('accountant');
  t.doc = await t.login('doctor');
  t.db.run('UPDATE users SET practice_license_no = ? WHERE id = ?', 'CCHN-BS-1', t.doc.userId);
  t.rec = await t.login('receptionist');
  t.drug = (name) => t.db.get('SELECT * FROM drugs WHERE name LIKE ?', name + '%');
  t.sup = async (extra = {}) => (await t.mgr.post('/api/ph/suppliers', { name: 'NCC ' + (++seq), tax_code: 'MST' + seq, license_expiry: FAR, payment_days: 30, ...extra })).data.id;
  t.receive = async (supplier_id, items, extra = {}) => t.ph.post('/api/ph/receipts', { supplier_id, invoice_no: 'HD' + (++seq), items, ...extra });
  t.rx = (items, { rx_type = 'normal', doctor = t.doc.userId, branch = 1 } = {}) => {
    const n = ++seq;
    const pid = t.db.run('INSERT INTO patients(code, full_name) VALUES (?,?)', 'BN' + n, 'Bệnh nhân ' + n).id;
    const vid = t.db.run('INSERT INTO visits(code, patient_id, branch_id) VALUES (?,?,?)', 'LK' + n, pid, branch).id;
    const rid = t.db.run('INSERT INTO prescriptions(code, visit_id, patient_id, doctor_id, rx_type) VALUES (?,?,?,?,?)', 'DT' + n, vid, pid, doctor, rx_type).id;
    const ids = items.map(([drug_id, quantity]) => t.db.run('INSERT INTO prescription_items(prescription_id, drug_id, quantity) VALUES (?,?,?)', rid, drug_id, quantity).id);
    return { rid, ids, pid };
  };
  return t;
}
const batchOf = (t, drug_id, no, branch = 1) => t.db.get('SELECT * FROM ph_batches WHERE drug_id = ? AND batch_no = ? AND branch_id = ?', drug_id, no, branch);

test('danh mục thuốc: nạp mẫu, phân quyền, trùng bộ, không xóa khi đã phát sinh', async () => {
  const t = await setup();
  try {
    const list = await t.doc.get('/api/ph/drugs');
    assert.equal(list.status, 200);
    assert.ok(list.data.length >= 40, 'nạp sẵn >= 40 thuốc');
    assert.ok(list.data.some(d => d.control_class === 'narcotic') && list.data.some(d => d.control_class === 'psychotropic'));
    assert.equal((await t.ph.get('/api/ph/drugs?search=amoxicillin')).data.length >= 1, true);
    assert.equal((await t.rec.post('/api/ph/drugs', { name: 'X', active_ingredient: 'x', unit: 'viên' })).status, 403);
    assert.equal((await t.doc.post('/api/ph/drugs', { name: 'X', active_ingredient: 'x', unit: 'viên' })).status, 403);
    const d = { name: 'Thuốc thử', active_ingredient: 'thu', strength: '10mg', dosage_form: 'Viên', unit: 'viên' };
    const c = await t.ph.post('/api/ph/drugs', d);
    assert.equal(c.status, 200);
    assert.equal((await t.ph.post('/api/ph/drugs', d)).status, 409, 'trùng bộ tên+hàm lượng+dạng');
    assert.equal((await t.ph.put('/api/ph/drugs/' + c.data.id, { sale_price: 2000 })).status, 200);
    assert.equal((await t.ph.post('/api/ph/drugs/seed')).data.inserted, 0, 'chỉ nạp khi bảng trống');
    // đã phát sinh giao dịch: không xóa
    const s = await t.sup();
    assert.equal((await t.receive(s, [{ drug_id: c.data.id, batch_no: 'L1', expiry_date: FAR, qty: 10, unit_cost: 100 }])).status, 200);
    assert.equal((await t.ph.del('/api/ph/drugs/' + c.data.id)).status, 409);
    assert.equal((await t.ph.put('/api/ph/drugs/' + c.data.id, { active: 0 })).status, 200);
    assert.equal((await t.ph.post('/api/ph/drugs/seed')).status, 200);
    const free = await t.ph.post('/api/ph/drugs', { name: 'Chưa dùng', active_ingredient: 'a', unit: 'viên' });
    assert.equal((await t.ph.del('/api/ph/drugs/' + free.data.id)).status, 200);
  } finally { await t.stop(); }
});

test('nhập kho: bắt buộc lô/hạn, chặn hết hạn & cận date, đơn vị đếm số nguyên, tồn theo lô, bất biến', async () => {
  const t = await setup();
  try {
    const para = t.drug('Paracetamol').id, s = await t.sup();
    const bad = (it, extra) => t.receive(s, [{ drug_id: para, qty: 10, unit_cost: 100, batch_no: 'A', expiry_date: FAR, ...it }], extra);
    assert.equal((await bad({ batch_no: '' })).status, 400);
    assert.equal((await bad({ expiry_date: undefined })).status, 400);
    assert.equal((await bad({ expiry_date: PAST })).status, 400);
    assert.equal((await bad({ qty: 1.5 })).status, 400, 'viên là đơn vị đếm');
    assert.equal((await bad({ expiry_date: U.addMonths(U.today(), 3) })).status, 409, 'cận date cần ngoại lệ');
    assert.equal((await bad({ expiry_date: U.addMonths(U.today(), 3) }, { allow_short_dated: true })).status, 403, 'dược sĩ không có quyền ngoại lệ');
    const ok = await t.mgr.post('/api/ph/receipts', { supplier_id: s, items: [{ drug_id: para, batch_no: 'B1', expiry_date: U.addMonths(U.today(), 3), qty: 5, unit_cost: 100 }], allow_short_dated: true });
    assert.equal(ok.status, 200);
    const r1 = await bad({ batch_no: 'LOT1', qty: 100, unit_cost: 200, discount: 1000, vat: 0.05 });
    assert.equal(r1.status, 200);
    assert.equal(r1.data.total, Math.round((100 * 200 - 1000) * 1.05));
    await bad({ batch_no: 'LOT1', qty: 100, unit_cost: 400 });
    const b = batchOf(t, para, 'LOT1');
    assert.equal(b.qty_on_hand, 200); assert.equal(b.unit_cost, 300, 'giá vốn bình quân gia quyền');
    assert.equal((await bad({ batch_no: 'LOT1', expiry_date: MID })).status, 400, 'cùng số lô khác hạn');
    // thẻ kho + tổng tồn
    const st = await t.ph.get('/api/ph/stock');
    const tot = st.data.totals.find(x => x.drug_id === para);
    assert.equal(tot.on_hand, st.data.batches.filter(x => x.drug_id === para).reduce((a, x) => a + x.qty_on_hand, 0));
    const led = (await t.ph.get(`/api/ph/ledger?batch_id=${b.id}`)).data;
    assert.equal(led[0].balance_after, 200);
    // bất biến
    assert.throws(() => t.db.run('DELETE FROM ph_stock_ledger'), /append-only/);
    assert.throws(() => t.db.run('UPDATE ph_receipts SET total = 1'), /append-only/);
    assert.throws(() => t.db.run('UPDATE ph_batches SET qty_on_hand = -1'), /CHECK/);
    // phân quyền
    assert.equal((await t.doc.get('/api/ph/stock')).status, 403);
    assert.equal((await t.rec.post('/api/ph/receipts', {})).status, 403);
    assert.ok((await t.acc.get('/api/ph/stock')).status === 200);
  } finally { await t.stop(); }
});

test('phát thuốc: FEFO, bỏ lô hết hạn/khóa, phát một phần, không phát lại, đổi lô cần lý do', async () => {
  const t = await setup();
  try {
    const d = t.drug('Ibuprofen').id, s = await t.sup();
    await t.receive(s, [{ drug_id: d, batch_no: 'LATE', expiry_date: FAR, qty: 50, unit_cost: 100 }, { drug_id: d, batch_no: 'EARLY', expiry_date: MID, qty: 10, unit_cost: 100 }]);
    // lô hết hạn chèn trực tiếp (không nhập qua API được) và lô bị khóa
    t.db.run("INSERT INTO ph_batches(drug_id, branch_id, batch_no, expiry_date, qty_on_hand, unit_cost) VALUES (?,?,?,?,?,?)", d, 1, 'EXPIRED', PAST, 100, 100);
    t.db.run("INSERT INTO ph_batches(drug_id, branch_id, batch_no, expiry_date, qty_on_hand, unit_cost, status) VALUES (?,?,?,?,?,?,?)", d, 1, 'LOCKED', U.addMonths(U.today(), 6), 100, 100, 'locked');

    const rx = t.rx([[d, 25]]);
    assert.equal((await t.mgr.post('/api/ph/dispense', { prescription_id: rx.rid })).status, 403, 'quản lý không phải dược sĩ');
    assert.equal((await t.doc.post('/api/ph/dispense', { prescription_id: rx.rid })).status, 403);
    const out = await t.ph.post('/api/ph/dispense', { prescription_id: rx.rid });
    assert.equal(out.status, 200, JSON.stringify(out.data));
    assert.deepEqual(out.data.dispensed.map(x => [x.batch_no, x.qty]), [['EARLY', 10], ['LATE', 15]], 'FEFO: hết hạn trước xuất trước');
    assert.equal(out.data.status, 'dispensed');
    assert.equal(out.data.total, 25 * t.drug('Ibuprofen').sale_price);
    assert.equal(batchOf(t, d, 'EXPIRED').qty_on_hand, 100); assert.equal(batchOf(t, d, 'LOCKED').qty_on_hand, 100);
    assert.equal(t.db.get('SELECT dispensed_qty FROM prescription_items WHERE id = ?', rx.ids[0]).dispensed_qty, 25);
    assert.equal(t.db.get('SELECT status FROM prescriptions WHERE id = ?', rx.rid).status, 'dispensed');
    assert.equal((await t.ph.post('/api/ph/dispense', { prescription_id: rx.rid })).status, 409, 'đơn đã phát đủ');
    assert.ok(t.db.get("SELECT 1 AS x FROM audit_log WHERE action = 'dispense' AND entity_id = ?", String(rx.rid)));

    // phát một phần khi thiếu tồn (còn 35 lô LATE bán được)
    const rx2 = t.rx([[d, 100]]);
    const p = await t.ph.post('/api/ph/dispense', { prescription_id: rx2.rid });
    assert.equal(p.status, 200);
    assert.equal(p.data.status, 'partially_dispensed');
    assert.equal(p.data.shortages[0].missing, 65);
    assert.equal(batchOf(t, d, 'LATE').qty_on_hand, 0);
    // hết hàng bán được: 409, không ghi gì
    const before = t.db.get('SELECT COUNT(*) AS n FROM ph_dispenses').n;
    assert.equal((await t.ph.post('/api/ph/dispense', { prescription_id: rx2.rid })).status, 409);
    assert.equal(t.db.get('SELECT COUNT(*) AS n FROM ph_dispenses').n, before);
    // tồn khả dụng trừ số đã giữ
    const st = (await t.ph.get('/api/ph/stock')).data.totals.find(x => x.drug_id === d);
    assert.equal(st.sellable, 0); assert.equal(st.reserved, 65);
    // nhập thêm rồi phát nốt
    await t.receive(s, [{ drug_id: d, batch_no: 'N2', expiry_date: FAR, qty: 100, unit_cost: 100 }]);
    const p2 = await t.ph.post('/api/ph/dispense', { prescription_id: rx2.rid });
    assert.equal(p2.data.status, 'dispensed');
    assert.equal(t.db.get('SELECT dispensed_qty FROM prescription_items WHERE id = ?', rx2.ids[0]).dispensed_qty, 100);

    // đổi lô thủ công: cần lý do; không chọn được lô khóa/hết hạn
    await t.receive(s, [{ drug_id: d, batch_no: 'M1', expiry_date: U.addMonths(U.today(), 20), qty: 10, unit_cost: 100 }]);
    const rx3 = t.rx([[d, 5]]);
    const m1 = batchOf(t, d, 'M1').id;
    assert.equal((await t.ph.post('/api/ph/dispense', { prescription_id: rx3.rid, items: [{ item_id: rx3.ids[0], batch_id: m1 }] })).status, 400);
    assert.equal((await t.ph.post('/api/ph/dispense', { prescription_id: rx3.rid, items: [{ item_id: rx3.ids[0], batch_id: batchOf(t, d, 'EXPIRED').id, reason: 'x' }] })).status, 409);
    assert.equal((await t.ph.post('/api/ph/dispense', { prescription_id: rx3.rid, items: [{ item_id: rx3.ids[0], batch_id: batchOf(t, d, 'LOCKED').id, reason: 'x' }] })).status, 409);
    const man = await t.ph.post('/api/ph/dispense', { prescription_id: rx3.rid, items: [{ item_id: rx3.ids[0], batch_id: m1, reason: 'bệnh nhân yêu cầu lô này' }] });
    assert.equal(man.data.dispensed[0].batch_no, 'M1');
    // truy vết theo lô
    const tr = await t.ph.get('/api/ph/trace?batch_no=M1');
    assert.equal(tr.data.length, 1); assert.equal(tr.data[0].patient_id, rx3.pid);
    // khóa lô: không được phát; mở khóa cần quản lý
    const rx4 = t.rx([[d, 1]]);
    await t.ph.post(`/api/ph/batches/${m1}/lock`, { reason: 'thu hồi' });
    assert.equal((await t.ph.post(`/api/ph/batches/${m1}/unlock`, { reason: 'ok' })).status, 403);
    assert.equal((await t.mgr.post(`/api/ph/batches/${m1}/unlock`, { reason: 'ok' })).status, 200);
    // đơn khác chi nhánh bị chặn với dược sĩ
    assert.equal((await t.ph.get('/api/ph/stock?branch_id=2')).status, 403);
    // sổ cái khớp: số dư lô = tổng thay đổi thẻ kho
    for (const b of t.db.all('SELECT * FROM ph_batches')) {
      const sum = t.db.get('SELECT COALESCE(SUM(qty_change),0) AS s FROM ph_stock_ledger WHERE batch_id = ?', b.id).s;
      if (!['EXPIRED', 'LOCKED'].includes(b.batch_no)) assert.equal(sum, b.qty_on_hand, b.batch_no);
    }
    assert.ok(rx4);
  } finally { await t.stop(); }
});

test('thuốc kiểm soát đặc biệt: giấy phép, đơn đúng mẫu, người nhận, hai người xác nhận, sổ, báo cáo', async () => {
  const t = await setup();
  try {
    const dz = t.drug('Diazepam').id, s = await t.sup();
    // người không có chứng chỉ hành hành nghề không nhập được
    const ph2 = await t.login('pharmacist');
    assert.equal((await t.ph.post('/api/ph/receipts', { supplier_id: s, items: [{ drug_id: dz, batch_no: 'D1', expiry_date: FAR, qty: 100, unit_cost: 500 }] })).status, 200);
    assert.equal((await ph2.post('/api/ph/receipts', { supplier_id: s, items: [{ drug_id: dz, batch_no: 'D2', expiry_date: FAR, qty: 10, unit_cost: 500 }] })).status, 403);
    assert.equal((await t.mgr.post('/api/ph/receipts', { supplier_id: s, items: [{ drug_id: dz, batch_no: 'D2', expiry_date: FAR, qty: 10, unit_cost: 500 }] })).status, 403, 'quản lý không có chứng chỉ');

    const second = await t.login('pharmacist');   // người thứ hai (mật khẩu đổi thành Passw0rd123x)
    t.db.run('UPDATE users SET practice_license_no = ? WHERE id = ?', 'CCHN-002', second.userId);
    const su = t.db.get('SELECT username FROM users WHERE id = ?', second.userId).username;
    const rc = { name: 'Nguyễn Văn A', id_doc: 'CCCD 012345678901', address: 'Hà Nội' };
    const good = (rid, over = {}) => ({ prescription_id: rid, recipient: rc, second_user: { username: su, password: 'Passw0rd123x' }, ...over });

    const rxN = t.rx([[dz, 10]], { rx_type: 'normal' });
    assert.equal((await t.ph.post('/api/ph/dispense', good(rxN.rid))).status, 409, 'đơn thường không đủ');
    const rx = t.rx([[dz, 10]], { rx_type: 'psychotropic' });
    assert.equal((await ph2.post('/api/ph/dispense', good(rx.rid))).status, 403, 'dược sĩ không có chứng chỉ');
    assert.equal((await t.ph.post('/api/ph/dispense', { prescription_id: rx.rid, second_user: good(0).second_user })).status, 400, 'thiếu người nhận');
    assert.equal((await t.ph.post('/api/ph/dispense', { prescription_id: rx.rid, recipient: rc })).status, 400, 'thiếu người thứ hai');
    assert.equal((await t.ph.post('/api/ph/dispense', good(rx.rid, { second_user: { username: su, password: 'sai' } }))).status, 403);
    const self = t.db.get('SELECT username FROM users WHERE id = ?', t.ph.userId).username;
    assert.equal((await t.ph.post('/api/ph/dispense', good(rx.rid, { second_user: { username: self, password: 'Passw0rd123x' } }))).status, 403, 'hai người phải khác nhau');
    const rxNoLic = t.rx([[dz, 1]], { rx_type: 'psychotropic', doctor: (await t.login('doctor')).userId });
    assert.equal((await t.ph.post('/api/ph/dispense', good(rxNoLic.rid))).status, 409, 'bác sĩ chưa có chứng chỉ');
    const ok = await t.ph.post('/api/ph/dispense', good(rx.rid));
    assert.equal(ok.status, 200, JSON.stringify(ok.data));

    const led = (await t.ph.get(`/api/ph/controlled/ledger?drug_id=${dz}`)).data;
    assert.equal(led.length, 2);
    assert.equal(led[1].qty_out, 10); assert.equal(led[1].recipient_name, rc.name); assert.equal(led[1].second_user_id, second.userId); assert.equal(led[1].balance, 90);
    assert.throws(() => t.db.run('UPDATE ph_controlled_log SET qty_out = 0'), /append-only/);
    assert.equal((await t.rec.get('/api/ph/controlled/ledger')).status, 403);
    assert.equal((await t.doc.get('/api/ph/controlled/ledger')).status, 403);
    const rep = (await t.ph.get(`/api/ph/controlled/report?from=${U.today()}&to=${U.today()}`)).data;
    const row = rep.rows.find(x => x.drug_id === dz);
    assert.deepEqual([row.opening, row.qty_in, row.qty_out, row.closing], [0, 100, 10, 90]);
    assert.equal(rep.retention_years, 2);
    // kiểm kê cuối ngày
    const chk = await t.ph.post('/api/ph/controlled/daily-check', { counts: [{ drug_id: dz, counted: 89 }] });
    assert.equal(chk.data[0].diff, -1); assert.equal(chk.data[0].ok, false);
    // hủy thuốc kiểm soát cần biên bản >= 2 người + chứng kiến
    const b = batchOf(t, dz, 'D1').id;
    assert.equal((await t.ph.post('/api/ph/destructions', { reason: 'vỡ', items: [{ batch_id: b, qty: 2 }], council: ['A'] })).status, 400);
    const des = await t.ph.post('/api/ph/destructions', { reason: 'vỡ', items: [{ batch_id: b, qty: 2 }], council: ['A', 'B'], witness: 'C' });
    assert.equal(des.status, 200);
    assert.equal(batchOf(t, dz, 'D1').qty_on_hand, 90, 'chưa duyệt chưa trừ tồn');
    assert.equal((await t.ph.post(`/api/ph/destructions/${des.data.id}/approve`)).status, 403, 'dược sĩ không duyệt');
    assert.equal((await t.mgr.post(`/api/ph/destructions/${des.data.id}/approve`)).status, 403, 'người duyệt thuốc KSĐB phải có chứng chỉ');
    t.db.run('UPDATE users SET roles = ?, practice_license_no = ? WHERE id = ?', 'pharmacist,manager', 'CCHN-M', t.mgr.userId);
    assert.equal((await t.mgr.post(`/api/ph/destructions/${des.data.id}/approve`)).status, 200);
    assert.equal(batchOf(t, dz, 'D1').qty_on_hand, 88);
    assert.equal((await t.mgr.post(`/api/ph/destructions/${des.data.id}/approve`)).status, 409);
    assert.equal((await t.ph.post('/api/ph/destructions', { reason: 'x', items: [{ batch_id: b, qty: 1000 }], council: ['A', 'B'], witness: 'C' })).status, 400, 'không hủy quá tồn');
  } finally { await t.stop(); }
});

test('chuyển kho, kiểm kê, điều chỉnh', async () => {
  const t = await setup();
  try {
    t.db.run("INSERT INTO branches(id, code, name) VALUES (2, 'CN02', 'Chi nhánh 2')");
    const ph2 = await t.login('pharmacist'); t.db.run('UPDATE users SET branch_id = 2 WHERE id = ?', ph2.userId);
    const d = t.drug('Amlodipin').id, s = await t.sup();
    await t.receive(s, [{ drug_id: d, batch_no: 'T1', expiry_date: FAR, qty: 100, unit_cost: 600 }]);
    const b = batchOf(t, d, 'T1');
    const total = () => t.db.get('SELECT SUM(qty_on_hand) AS s FROM ph_batches WHERE drug_id = ?', d).s;
    assert.equal((await t.ph.post('/api/ph/transfers', { to_branch_id: 1, items: [{ batch_id: b.id, qty: 5 }] })).status, 400);
    assert.equal((await t.ph.post('/api/ph/transfers', { to_branch_id: 2, items: [{ batch_id: b.id, qty: 500 }] })).status, 409, 'vượt tồn');
    const tr = await t.ph.post('/api/ph/transfers', { to_branch_id: 2, items: [{ batch_id: b.id, qty: 40 }] });
    assert.equal(tr.status, 200);
    assert.equal(total(), 60, 'hàng đang chuyển không tính vào tồn');
    assert.equal((await t.ph.get('/api/ph/transfers/in-transit')).data[0].qty, 40);
    assert.equal((await t.ph.post(`/api/ph/transfers/${tr.data.id}/receive`, {})).status, 403, 'chi nhánh gửi không được xác nhận nhận');
    const item = t.db.get('SELECT id FROM ph_transfer_items WHERE transfer_id = ?', tr.data.id).id;
    const rcv = await ph2.post(`/api/ph/transfers/${tr.data.id}/receive`, { items: [{ item_id: item, received_qty: 38 }] });
    assert.equal(rcv.data.status, 'discrepancy');
    const nb = batchOf(t, d, 'T1', 2);
    assert.equal(nb.qty_on_hand, 38); assert.equal(nb.expiry_date, FAR); assert.equal(nb.unit_cost, 600, 'bảo toàn hạn dùng & giá vốn');
    assert.equal(total(), 98);
    assert.equal((await t.ph.post(`/api/ph/transfers/${tr.data.id}/resolve`, { action: 'return', note: 'x' })).status, 403);
    assert.equal((await t.mgr.post(`/api/ph/transfers/${tr.data.id}/resolve`, { action: 'return', note: 'hoàn về' })).status, 200);
    assert.equal(total(), 100, 'tổng tồn toàn hệ thống không đổi sau xử lý');

    // điều chỉnh
    assert.equal((await t.ph.post('/api/ph/adjustments', { batch_id: b.id, qty_delta: -1 })).status, 400, 'cần lý do');
    const bad = await t.ph.post('/api/ph/adjustments', { batch_id: b.id, qty_delta: -1000, reason: 'sai' });
    assert.equal(bad.data.status, 'pending');
    assert.equal((await t.mgr.post('/api/ph/adjustments/requests/' + bad.data.id + '/approve')).status, 409, 'không âm');
    const adj = await t.ph.post('/api/ph/adjustments', { batch_id: b.id, qty_delta: -2, reason: 'nhập nhầm' });
    assert.equal(adj.data.status, 'pending', 'điều chỉnh giảm cần duyệt');
    assert.equal((await t.ph.post('/api/ph/adjustments/requests/' + adj.data.id + '/approve')).status, 403, 'dược sĩ không duyệt');
    assert.equal((await t.mgr.post('/api/ph/adjustments/requests/' + adj.data.id + '/approve')).status, 200);

    // kiểm kê (kho 1): lô T1 còn 60
    const st = await t.ph.post('/api/ph/stocktakes', { kind: 'blind' });
    assert.equal(st.status, 200);
    assert.equal((await t.ph.post('/api/ph/stocktakes', {})).status, 409, 'đang có đợt mở');
    const detail = (await t.ph.get(`/api/ph/stocktakes/${st.data.id}`)).data;
    assert.equal(detail.items[0].system_qty, undefined, 'kiểm kê mù ẩn tồn hệ thống');
    const it = detail.items.find(x => x.batch_id === b.id);
    assert.equal((await t.mgr.post(`/api/ph/stocktakes/${st.data.id}/approve`)).status, 400, 'chưa nhập thực tế');
    await t.ph.put(`/api/ph/stocktakes/${st.data.id}/count`, { items: [{ item_id: it.id, counted_qty: 50 }] });
    assert.equal((await t.mgr.post(`/api/ph/stocktakes/${st.data.id}/approve`)).status, 400, 'chênh lệch vượt ngưỡng cần giải trình');
    await t.ph.put(`/api/ph/stocktakes/${st.data.id}/count`, { items: [{ item_id: it.id, counted_qty: 50, reason: 'hao hụt do vỡ' }] });
    assert.equal(batchOf(t, d, 'T1').qty_on_hand, 60, 'chưa duyệt chưa điều chỉnh');
    assert.equal((await t.ph.post(`/api/ph/stocktakes/${st.data.id}/approve`)).status, 403);
    assert.equal((await t.mgr.post(`/api/ph/stocktakes/${st.data.id}/approve`)).data.adjusted, 1);
    assert.equal(batchOf(t, d, 'T1').qty_on_hand, 50);
    assert.equal((await t.mgr.post(`/api/ph/stocktakes/${st.data.id}/approve`)).status, 409);
    // báo cáo nhập-xuất-tồn khớp
    const nxt = (await t.ph.get(`/api/ph/reports/nxt?from=${U.today()}&to=${U.today()}`)).data.find(x => x.drug_id === d);
    assert.equal(nxt.closing, 50);
  } finally { await t.stop(); }
});

test('cảnh báo tồn thấp & cận date, cấu hình', async () => {
  const t = await setup();
  try {
    const d = t.drug('Metformin').id, s = await t.sup();
    const today = U.today();
    t.db.run("INSERT INTO ph_batches(drug_id, branch_id, batch_no, expiry_date, qty_on_hand, unit_cost) VALUES (?,?,?,?,?,?)", d, 1, 'N20', U.addDays(today, 20), 10, 100);
    t.db.run("INSERT INTO ph_batches(drug_id, branch_id, batch_no, expiry_date, qty_on_hand, unit_cost) VALUES (?,?,?,?,?,?)", d, 1, 'N100', U.addDays(today, 100), 10, 100);
    t.db.run("INSERT INTO ph_batches(drug_id, branch_id, batch_no, expiry_date, qty_on_hand, unit_cost) VALUES (?,?,?,?,?,?)", d, 1, 'N400', U.addDays(today, 400), 10, 100);
    t.db.run("INSERT INTO ph_batches(drug_id, branch_id, batch_no, expiry_date, qty_on_hand, unit_cost) VALUES (?,?,?,?,?,?)", d, 1, 'OLD', U.addDays(today, -1), 10, 100);
    let a = (await t.ph.get('/api/ph/alerts')).data;
    assert.deepEqual(a.near_expiry.map(x => [x.batch_no, x.tier]), [['N20', 30], ['N100', 180]]);
    assert.deepEqual(a.expired.map(x => x.batch_no), ['OLD']);
    assert.equal((await t.ph.put('/api/ph/config', { near_expiry_days: [60] })).status, 403, 'chỉ quản lý đổi cấu hình');
    assert.equal((await t.mgr.put('/api/ph/config', { near_expiry_days: [60] })).status, 200);
    a = (await t.ph.get('/api/ph/alerts')).data;
    assert.deepEqual(a.near_expiry.map(x => x.batch_no), ['N20']);
    assert.equal((await t.mgr.put('/api/ph/config', { khong_co: 1 })).status, 400);
    // tồn thấp tính theo tồn khả dụng (đã trừ số giữ cho đơn chưa phát)
    await t.ph.put('/api/ph/levels', { drug_id: d, min_qty: 15, reorder_qty: 100 });
    a = (await t.ph.get('/api/ph/alerts')).data;
    assert.equal(a.low_stock.length, 0, 'sellable 30 >= 15');
    t.rx([[d, 20]]);
    a = (await t.ph.get('/api/ph/alerts')).data;
    assert.equal(a.low_stock[0].available, 10); assert.equal(a.low_stock[0].suggested_order, 90);
    assert.ok(a.low_stock[0].formula);
    assert.ok(s);
  } finally { await t.stop(); }
});

test('nhà cung cấp, đơn đặt hàng, công nợ', async () => {
  const t = await setup();
  try {
    const d = t.drug('Losartan').id;
    const s = await t.sup({ payment_days: 30 });
    assert.equal((await t.mgr.post('/api/ph/suppliers', { name: 'Trùng', tax_code: t.db.get('SELECT tax_code FROM ph_suppliers WHERE id = ?', s).tax_code })).status, 409, 'trùng MST');
    assert.equal((await t.rec.get('/api/ph/suppliers')).status, 403);
    const exp = await t.sup({ license_expiry: PAST });
    const po = { items: [{ drug_id: d, qty: 100, unit_price: 1000 }] };
    assert.equal((await t.ph.post('/api/ph/po', { supplier_id: exp, ...po })).status, 409, 'giấy phép hết hạn');
    assert.equal((await t.ph.post('/api/ph/po', { supplier_id: exp, ...po, override_license: true })).status, 403);
    assert.equal((await t.mgr.post('/api/ph/po', { supplier_id: exp, ...po, override_license: true })).status, 200);

    // PO nhỏ: tự duyệt; PO lớn: cần quản lý duyệt
    const p1 = (await t.ph.post('/api/ph/po', { supplier_id: s, ...po })).data;
    assert.equal(p1.total, 100000);
    assert.equal((await t.ph.post(`/api/ph/po/${p1.id}/send`)).status, 409, 'chưa duyệt');
    assert.equal((await t.ph.post(`/api/ph/po/${p1.id}/submit`)).data.status, 'approved');
    const big = (await t.ph.post('/api/ph/po', { supplier_id: s, items: [{ drug_id: d, qty: 30000, unit_price: 1000 }] })).data;
    assert.equal((await t.ph.post(`/api/ph/po/${big.id}/submit`)).data.status, 'pending');
    assert.equal((await t.ph.post(`/api/ph/po/${big.id}/send`)).status, 409);
    assert.equal((await t.ph.post(`/api/ph/po/${big.id}/approve`)).status, 403);
    assert.equal((await t.mgr.post(`/api/ph/po/${big.id}/approve`)).status, 200);
    assert.equal((await t.ph.put(`/api/ph/po/${p1.id}`, po)).status, 409, 'đã duyệt không sửa');
    assert.equal((await t.ph.post(`/api/ph/po/${p1.id}/send`)).status, 200);
    assert.equal((await t.ph.post(`/api/ph/po/${p1.id}/send`)).status, 409);

    // nhập từ PO: cập nhật số đã nhận và trạng thái
    assert.equal((await t.receive(s, [{ drug_id: d, batch_no: 'P1', expiry_date: FAR, qty: 150, unit_cost: 1000 }], { po_id: p1.id })).status, 400, 'vượt số đặt');
    assert.equal((await t.receive(s, [{ drug_id: d, batch_no: 'P1', expiry_date: FAR, qty: 60, unit_cost: 1000 }], { po_id: p1.id })).status, 200);
    assert.equal(t.db.get('SELECT status FROM ph_po WHERE id = ?', p1.id).status, 'partial');
    assert.equal(t.db.get('SELECT COUNT(*) AS n FROM ph_batches WHERE batch_no = ?', 'P1').n, 1, 'lỗi giữa chừng không để lại lô rác');
    assert.equal(t.db.get('SELECT received_qty FROM ph_po_items WHERE po_id = ?', p1.id).received_qty, 60);
    assert.equal((await t.ph.post(`/api/ph/po/${p1.id}/cancel`, { reason: 'x' })).status, 409, 'đã nhận hàng');
    const r2 = await t.receive(s, [{ drug_id: d, batch_no: 'P2', expiry_date: FAR, qty: 40, unit_cost: 1000 }], { po_id: p1.id });
    assert.equal(t.db.get('SELECT status FROM ph_po WHERE id = ?', p1.id).status, 'done');

    // công nợ: 60.000 + 40.000
    const pay = (await t.acc.get('/api/ph/payables')).data.find(x => x.id === s);
    assert.equal(pay.balance, 100000);
    assert.equal((await t.ph.get('/api/ph/payables')).status, 403);
    assert.equal((await t.acc.post('/api/ph/payments', { supplier_id: s, amount: 200000 })).status, 400, 'vượt công nợ');
    const p = await t.acc.post('/api/ph/payments', { supplier_id: s, amount: 70000, method: 'transfer' });
    assert.equal(p.status, 200);
    assert.deepEqual(p.data.allocations.map(a => a.amount), [60000, 10000], 'phân bổ hóa đơn cũ trước');
    assert.equal(p.data.balance, 30000);
    const rid2 = r2.data.id;
    assert.equal((await t.acc.post('/api/ph/payments', { supplier_id: s, amount: 30000, allocations: [{ receipt_id: rid2, amount: 31000 }] })).status, 400);
    const ledger = (await t.acc.get(`/api/ph/payables/${s}/ledger`)).data;
    assert.equal(ledger.balance, 30000);
    const ag = (await t.acc.get('/api/ph/payables/aging')).data;
    assert.equal(ag.total, 30000); assert.equal(ag.totals['0-30'], 30000);
    assert.throws(() => t.db.run('DELETE FROM ph_payments'), /append-only/);
    assert.equal((await t.acc.del('/api/ph/payments/1')).status, 404);
  } finally { await t.stop(); }
});

test('đối tác & hợp đồng', async () => {
  const t = await setup();
  try {
    assert.equal((await t.doc.get('/api/ph/partners')).status, 403);
    assert.equal((await t.rec.post('/api/ph/partners', { name: 'x', types: ['lab'] })).status, 403);
    assert.equal((await t.mgr.post('/api/ph/partners', { name: 'x', types: ['bad'] })).status, 400);
    const p = (await t.mgr.post('/api/ph/partners', { name: 'Bảo hiểm ABC', types: ['insurance', 'lab'] })).data.id;
    assert.equal((await t.rec.get('/api/ph/partners?type=lab')).data.length, 1, 'một đối tác thuộc nhiều loại');
    assert.equal((await t.rec.get('/api/ph/partners?type=hospital')).data.length, 0);
    const base = { partner_id: p, start_date: '2026-01-01', end_date: '2026-12-31', scope: 'khám', commission_pct: 5 };
    assert.equal((await t.mgr.post('/api/ph/contracts', { ...base, contract_no: 'HD1' })).status, 200);
    assert.equal((await t.mgr.post('/api/ph/contracts', { ...base, contract_no: 'HD2', start_date: '2026-06-01', end_date: '2027-06-01' })).status, 409, 'chồng lấn cùng phạm vi');
    assert.equal((await t.mgr.post('/api/ph/contracts', { ...base, contract_no: 'HD3', start_date: '2026-06-01', end_date: '2027-06-01', scope: 'xét nghiệm' })).status, 200, 'khác phạm vi');
    assert.equal((await t.mgr.post('/api/ph/contracts', { ...base, contract_no: 'HD4', end_date: '2025-01-01' })).status, 400);
    const c = t.db.get("SELECT id FROM ph_contracts WHERE contract_no = 'HD1'").id;
    assert.equal((await t.mgr.put(`/api/ph/contracts/${c}`, { commission_pct: 7 })).data.version, 2);
    const v = (await t.mgr.get(`/api/ph/contracts/${c}/versions`)).data;
    assert.equal(v.length, 1); assert.equal(v[0].snapshot.commission_pct, 5);
    // hết hạn tự chuyển trạng thái, không áp dụng cho giao dịch mới
    const exp = (await t.mgr.post('/api/ph/contracts', { ...base, contract_no: 'OLD', scope: 'cũ', start_date: '2020-01-01', end_date: '2020-12-31' })).data.id;
    assert.equal((await t.mgr.get('/api/ph/contracts?status=expired')).data.some(x => x.id === exp), true);
    assert.equal((await t.mgr.get(`/api/ph/contracts/effective?partner_id=${p}&date=${U.today()}`)).data.some(x => x.id === exp), false);
    // sắp hết hạn 60/30/7
    const soon = (await t.mgr.post('/api/ph/contracts', { ...base, contract_no: 'SOON', scope: 'sắp', start_date: U.addDays(U.today(), -300), end_date: U.addDays(U.today(), 20) })).data.id;
    const ex = (await t.mgr.get('/api/ph/contracts/expiring')).data.find(x => x.id === soon);
    assert.equal(ex.tier, 30);
    assert.equal((await t.mgr.post(`/api/ph/contracts/${soon}/terminate`, {})).status, 400);
    assert.equal((await t.mgr.post(`/api/ph/contracts/${soon}/terminate`, { reason: 'thanh lý' })).status, 200);
    assert.equal((await t.mgr.put(`/api/ph/contracts/${soon}`, { commission_pct: 1 })).status, 409);
    // ngừng hợp tác giữ lịch sử
    assert.equal((await t.mgr.put(`/api/ph/partners/${p}`, { active: 0 })).status, 200);
    assert.equal((await t.mgr.get(`/api/ph/partners/${p}`)).data.contracts.length >= 3, true);
    assert.equal((await t.mgr.del(`/api/ph/partners/${p}`)).status, 404);
    assert.ok(t.db.get("SELECT 1 AS x FROM audit_log WHERE entity = 'ph_contract'"));
  } finally { await t.stop(); }
});


// ---------- Rà soát: C-7, T-3, T-13, T-14, T-17 ----------
async function ctrlSetup() {
  const t = await setup();
  const dz = t.drug('Diazepam').id, s = await t.sup();
  await t.receive(s, [{ drug_id: dz, batch_no: 'C1', expiry_date: FAR, qty: 100, unit_cost: 500 }]);
  const second = await t.login('pharmacist');
  t.db.run('UPDATE users SET practice_license_no = ? WHERE id = ?', 'CCHN-S', second.userId);
  const uname = (c) => t.db.get('SELECT username FROM users WHERE id = ?', c.userId).username;
  const rc = { name: 'Nguyễn Văn A', id_doc: 'CCCD 1', address: 'Hà Nội' };
  const body = (rid, su, pw = 'Passw0rd123x') => ({ prescription_id: rid, recipient: rc, second_user: { username: su, password: pw } });
  return { t, dz, second, uname, body };
}

test('C-7: sai mật khẩu người thứ hai bị đếm, ghi audit, chặn 429 sau 5 lần', async () => {
  const { t, dz, second, uname, body } = await ctrlSetup();
  try {
    const rx = t.rx([[dz, 1]], { rx_type: 'psychotropic' });
    for (let i = 0; i < 5; i++) assert.equal((await t.ph.post('/api/ph/dispense', body(rx.rid, uname(second), 'sai'))).status, 403);
    assert.equal(t.db.get("SELECT COUNT(*) AS n FROM audit_log WHERE action = 'second_user_failed' AND user_id = ?", t.ph.userId).n, 5);
    assert.equal((await t.ph.post('/api/ph/dispense', body(rx.rid, uname(second)))).status, 429, 'đúng mật khẩu cũng bị chặn khi đã vượt giới hạn');
    // cửa sổ 15 phút: lần sai cũ hơn thì không tính
    t.db.exec("DROP TRIGGER audit_no_update"); t.db.run("UPDATE audit_log SET at = datetime('now','-16 minutes') WHERE action = 'second_user_failed'");
    assert.equal((await t.ph.post('/api/ph/dispense', body(rx.rid, uname(second)))).status, 200);
  } finally { await t.stop(); }
});

test('C-7: người thứ hai phải là bác sĩ/dược sĩ khác có giấy phép hợp lệ', async () => {
  const { t, dz, second, uname, body } = await ctrlSetup();
  try {
    const rec = await t.login('receptionist'); t.db.run('UPDATE users SET practice_license_no = ? WHERE id = ?', 'X', rec.userId);
    const nolic = await t.login('doctor');
    const exp = await t.login('doctor'); t.db.run('UPDATE users SET practice_license_no = ? WHERE id = ?', 'CCHN-E', exp.userId);
    const emp = t.db.run("INSERT INTO hr_employees(user_id, full_name, dob, national_id_enc, national_id_hash, position, join_date) VALUES (?,?,?,?,?,?,?)", exp.userId, 'BS hết hạn', '1980-01-01', 'x', 'h' + exp.userId, 'Bác sĩ', '2020-01-01').id;
    t.db.run("INSERT INTO hr_licenses(employee_id, number, expires_at, status) VALUES (?,?,?,?)", emp, 'CCHN-E', PAST, 'active');
    const mk = () => t.rx([[dz, 1]], { rx_type: 'psychotropic' }).rid;
    assert.equal((await t.ph.post('/api/ph/dispense', body(mk(), uname(rec), 'Passw0rd123x'))).status, 403, 'lễ tân không được');
    assert.equal((await t.ph.post('/api/ph/dispense', body(mk(), uname(nolic), 'Passw0rd123x'))).status, 403, 'bác sĩ không có giấy phép');
    assert.equal((await t.ph.post('/api/ph/dispense', body(mk(), uname(exp), 'Passw0rd123x'))).status, 403, 'giấy phép hết hạn');
    assert.ok(t.db.get("SELECT 1 FROM audit_log WHERE action = 'second_user_rejected'"));
    assert.equal((await t.ph.post('/api/ph/dispense', body(mk(), uname(t.doc), 'Passw0rd123x'))).status, 200, 'bác sĩ có giấy phép');
    assert.equal((await t.ph.post('/api/ph/dispense', body(mk(), uname(second)))).status, 200, 'dược sĩ khác có giấy phép');
  } finally { await t.stop(); }
});

test('T-3: giấy phép hr hết hạn/thu hồi chặn thao tác thuốc kiểm soát; thiếu hồ sơ hr vẫn qua', async () => {
  const { t, dz } = await ctrlSetup();
  try {
    const s = await t.sup();
    const rcv = (n) => t.ph.post('/api/ph/receipts', { supplier_id: s, items: [{ drug_id: dz, batch_no: n, expiry_date: FAR, qty: 5, unit_cost: 500 }] });
    assert.equal((await rcv('L1')).status, 200, 'không có hồ sơ hr');
    const emp = t.db.run("INSERT INTO hr_employees(user_id, full_name, dob, national_id_enc, national_id_hash, position, join_date) VALUES (?,?,?,?,?,?,?)", t.ph.userId, 'DS', '1985-01-01', 'x', 'hp', 'Dược sĩ', '2020-01-01').id;
    const lic = t.db.run("INSERT INTO hr_licenses(employee_id, number, expires_at, status) VALUES (?,?,?,?)", emp, 'CCHN-001', FAR, 'active').id;
    assert.equal((await rcv('L2')).status, 200, 'giấy phép còn hạn');
    t.db.run('UPDATE hr_licenses SET expires_at = ? WHERE id = ?', PAST, lic);
    assert.equal((await rcv('L3')).status, 403, 'hết hạn');
    t.db.run("UPDATE hr_licenses SET expires_at = ?, status = 'revoked' WHERE id = ?", FAR, lic);
    assert.equal((await rcv('L4')).status, 403, 'thu hồi');
  } finally { await t.stop(); }
});

test('T-13: kiểm hạn đơn và chi nhánh khi phát thuốc', async () => {
  const t = await setup();
  try {
    const d = t.drug('Amlodipin').id, s = await t.sup();
    await t.receive(s, [{ drug_id: d, batch_no: 'R1', expiry_date: FAR, qty: 100, unit_cost: 600 }]);
    const old = t.rx([[d, 1]]);
    t.db.run("UPDATE prescriptions SET issued_at = ? WHERE id = ?", U.addDays(U.today(), -6) + ' 08:00:00', old.rid);
    const r1 = await t.ph.post('/api/ph/dispense', { prescription_id: old.rid });
    assert.equal(r1.status, 409); assert.match(r1.data.error, /quá hạn/);
    t.db.run("UPDATE prescriptions SET issued_at = ? WHERE id = ?", U.addDays(U.today(), -5) + ' 08:00:00', old.rid);
    assert.equal((await t.ph.post('/api/ph/dispense', { prescription_id: old.rid })).status, 200, 'đúng 5 ngày vẫn còn hạn');
    // cấu hình theo q.legal.prescription.valid_days
    const { legalKey } = U;
    assert.equal(legalKey({ prescription: { valid_days: 7 } }, 'prescription.valid_days'), 7);
    assert.equal(legalKey({}, 'prescription.valid_days'), 5);
    // chi nhánh khác
    t.db.run("INSERT INTO branches(id, code, name) VALUES (2, 'CN02', 'Chi nhánh 2')");
    const other = t.rx([[d, 1]], { branch: 2 });
    assert.equal((await t.ph.post('/api/ph/dispense', { prescription_id: other.rid })).status, 403, 'đơn chi nhánh khác');
  } finally { await t.stop(); }
});

test('T-14: tách người lập/duyệt, điều chỉnh cần quản lý duyệt, thuốc KSĐB cần 2 người', async () => {
  const t = await setup();
  try {
    const d = t.drug('Amlodipin').id, dz = t.drug('Diazepam').id, s = await t.sup();
    await t.receive(s, [{ drug_id: d, batch_no: 'A1', expiry_date: FAR, qty: 100, unit_cost: 600 }, { drug_id: dz, batch_no: 'A2', expiry_date: FAR, qty: 100, unit_cost: 500 }]);
    const b = batchOf(t, d, 'A1'), bc = batchOf(t, dz, 'A2');
    // tăng nhỏ: áp dụng ngay
    const up = await t.ph.post('/api/ph/adjustments', { batch_id: b.id, qty_delta: 5, reason: 'đếm lại' });
    assert.equal(up.data.status, 'approved'); assert.equal(batchOf(t, d, 'A1').qty_on_hand, 105);
    // tăng vượt ngưỡng (1000 x 600 > 500.000) và giảm: chờ duyệt, chưa đổi tồn
    const big = await t.ph.post('/api/ph/adjustments', { batch_id: b.id, qty_delta: 1000, reason: 'nhập bù' });
    const dn = await t.ph.post('/api/ph/adjustments', { batch_id: b.id, qty_delta: -3, reason: 'hao hụt' });
    assert.equal(big.data.status, 'pending'); assert.equal(dn.data.status, 'pending'); assert.equal(batchOf(t, d, 'A1').qty_on_hand, 105);
    // quản lý lập thì không tự duyệt được
    const mine = await t.mgr.post('/api/ph/adjustments', { batch_id: b.id, qty_delta: -1, reason: 'tự lập' });
    assert.equal((await t.mgr.post(`/api/ph/adjustments/requests/${mine.data.id}/approve`)).status, 403, 'người lập không tự duyệt');
    assert.equal((await t.rec.post(`/api/ph/adjustments/requests/${dn.data.id}/approve`)).status, 403);
    assert.equal((await t.mgr.post(`/api/ph/adjustments/requests/${dn.data.id}/reject`, {})).status, 400, 'từ chối cần lý do');
    assert.equal((await t.mgr.post(`/api/ph/adjustments/requests/${dn.data.id}/approve`)).status, 200);
    assert.equal(batchOf(t, d, 'A1').qty_on_hand, 102);
    assert.equal((await t.mgr.post(`/api/ph/adjustments/requests/${dn.data.id}/approve`)).status, 409, 'không duyệt lại');
    assert.equal((await t.mgr.post(`/api/ph/adjustments/requests/${big.data.id}/reject`, { note: 'không đủ chứng từ' })).status, 200);
    assert.equal(batchOf(t, d, 'A1').qty_on_hand, 102);
    // thuốc KSĐB: luôn cần duyệt, người duyệt là dược sĩ quản lý có giấy phép và khác người lập
    const cr = await t.ph.post('/api/ph/adjustments', { batch_id: bc.id, qty_delta: 1, reason: 'đếm lại KSĐB' });
    assert.equal(cr.data.status, 'pending');
    assert.equal((await t.mgr.post(`/api/ph/adjustments/requests/${cr.data.id}/approve`)).status, 403, 'người duyệt thiếu giấy phép dược');
    t.db.run('UPDATE users SET roles = ?, practice_license_no = ? WHERE id = ?', 'pharmacist,manager', 'CCHN-M', t.mgr.userId);
    assert.equal((await t.mgr.post(`/api/ph/adjustments/requests/${cr.data.id}/approve`)).status, 200);
    assert.equal(batchOf(t, dz, 'A2').qty_on_hand, 101);
    assert.ok(t.db.get("SELECT 1 FROM audit_log WHERE action = 'adjust_request'"));

    // kiểm kê / hủy: người lập không tự duyệt
    t.db.run('UPDATE users SET roles = ?, practice_license_no = ? WHERE id = ?', 'pharmacist,manager', 'CCHN-001', t.ph.userId);
    const st = await t.ph.post('/api/ph/stocktakes', {});
    assert.equal((await t.ph.post(`/api/ph/stocktakes/${st.data.id}/approve`)).status, 403, 'người lập kiểm kê không tự duyệt');
    await t.ph.post(`/api/ph/stocktakes/${st.data.id}/approve`);
    const des = await t.ph.post('/api/ph/destructions', { reason: 'hết hạn', items: [{ batch_id: b.id, qty: 1 }] });
    assert.equal((await t.ph.post(`/api/ph/destructions/${des.data.id}/approve`)).status, 403, 'người lập phiếu hủy không tự duyệt');
    assert.equal((await t.mgr.post(`/api/ph/destructions/${des.data.id}/approve`)).status, 200);
  } finally { await t.stop(); }
});

test('T-17: cấu hình pharmacy có điều chỉnh ngưỡng duyệt', async () => {
  const t = await setup();
  try {
    assert.equal((await t.mgr.get('/api/ph/config')).data.adjust_approval_value, 500000);
    assert.equal((await t.mgr.put('/api/ph/config', { adjust_approval_value: 1000 })).data.adjust_approval_value, 1000);
    assert.equal((await t.mgr.put('/api/ph/config', { adjust_approval_value: -1 })).status, 400);
  } finally { await t.stop(); }
});
test('phân quyền theo vai trò: admin không vào route chuyên môn; bác sĩ xem danh mục và tồn khả dụng', async () => {
  const t = await setup();
  try {
    for (const [m, p] of [['get', '/api/ph/drugs'], ['get', '/api/ph/stock'], ['get', '/api/ph/availability'], ['get', '/api/ph/dispense/queue'], ['get', '/api/ph/adjustments/requests'], ['get', '/api/ph/controlled/ledger']]) {
      assert.equal((await t.admin[m](p)).status, 403, 'admin bị chặn ' + p);
    }
    assert.equal((await t.admin.post('/api/ph/receipts', {})).status, 403, 'admin không nhập kho');
    assert.equal((await t.admin.post('/api/ph/dispense', {})).status, 403, 'admin không phát thuốc');
    assert.equal((await t.rec.get('/api/ph/drugs')).status, 403);
    assert.equal((await t.doc.get('/api/ph/stock')).status, 403, 'bác sĩ không xem lô/giá vốn');
    const d = t.drug('Paracetamol');
    await t.receive(await t.sup(), [{ drug_id: d.id, batch_no: 'AV1', expiry_date: FAR, qty: 100, unit_cost: 500 }]);
    const av = await t.doc.get('/api/ph/availability');
    assert.equal(av.status, 200);
    assert.equal(av.data.find(x => x.drug_id === d.id).available, 100);
    assert.equal(av.data[0].unit_cost, undefined, 'không lộ giá vốn');
    assert.equal((await t.doc.get('/api/ph/drugs')).status, 200);
    const b = batchOf(t, d.id, 'AV1');
    const rq = await t.ph.post('/api/ph/adjustments', { batch_id: b.id, qty_delta: -5, reason: 'Vỡ hộp khi vận chuyển nội bộ' });
    assert.equal(rq.status, 200, JSON.stringify(rq.data)); assert.equal(rq.data.status, 'pending');
    const list = await t.mgr.get('/api/ph/adjustments/requests');
    assert.equal(list.status, 200);
    assert.ok(list.data[0].drug_name && list.data[0].batch_no && list.data[0].created_by_name, 'có tên thuốc, lô, người lập cho giao diện duyệt');
  } finally { await t.stop(); }
});

// ===================== Đợt hoàn thiện giai đoạn 4 =====================
const mkDrug = async (t, extra = {}) => (await t.ph.post('/api/ph/drugs', { name: 'Thuốc thử ' + (++seq), active_ingredient: 'ai' + seq, unit: 'viên', sale_price: 1000, ...extra })).data.id;
const stockOf = (t, id) => t.db.get('SELECT COALESCE(SUM(qty_on_hand),0) AS s FROM ph_batches WHERE drug_id = ?', id).s;

test('KT-01: nhà sản xuất, mã vạch, nhập CSV báo từng dòng lỗi', async () => {
  const t = await setup();
  try {
    const base = { name: 'Thuốc X', active_ingredient: 'x', strength: '5mg', dosage_form: 'Viên', unit: 'viên' };
    assert.equal((await t.ph.post('/api/ph/drugs', { ...base, manufacturer: 'A' })).status, 200);
    assert.equal((await t.ph.post('/api/ph/drugs', { ...base, manufacturer: 'A' })).status, 409, 'trùng tên+hàm lượng+dạng+NSX');
    assert.equal((await t.ph.post('/api/ph/drugs', { ...base, manufacturer: 'B', barcode: '893' })).status, 200, 'khác NSX không trùng');
    assert.equal((await t.ph.post('/api/ph/drugs', { ...base, name: 'Y', code: 'DUP1' })).status, 200);
    assert.equal((await t.ph.post('/api/ph/drugs', { ...base, name: 'Z', code: 'DUP1' })).status, 409, 'trùng mã');
    assert.equal((await t.ph.post('/api/ph/drugs', { ...base, name: 'W', barcode: '893' })).status, 409, 'trùng mã vạch');
    assert.equal((await t.ph.get('/api/ph/drugs?search=893')).data.length, 1, 'tìm theo mã vạch');
    const csv = 'name,active_ingredient,unit,sale_price,barcode\nThuốc N1,n1,viên,1000,111\nThuốc N2,,viên,500,\nThuốc N3,n3,viên,abc,\nThuốc N1,n1,viên,1000,222\n';
    assert.equal((await t.doc.post('/api/ph/drugs/import', { csv })).status, 403);
    const imp = await t.ph.post('/api/ph/drugs/import', { csv });
    assert.equal(imp.status, 200);
    assert.equal(imp.data.created, 1);
    assert.deepEqual(imp.data.errors.map(e => e.row), [3, 4, 5], 'báo đúng số dòng lỗi');
    assert.ok(imp.data.errors.every(e => e.error));
    assert.equal((await t.ph.post('/api/ph/drugs/import', { csv: 'ten,donvi\na,b' })).status, 400, 'thiếu cột bắt buộc');
    const tpl = await t.ph.get('/api/ph/drugs/import-template');
    assert.equal(tpl.status, 200);
    assert.ok(String(tpl.data).includes('active_ingredient'));
  } finally { await t.stop(); }
});

test('KT-02/03: vật tư nội bộ ẩn khỏi kê đơn/bán, định mức tự trừ kho, đơn vị quy đổi', async () => {
  const t = await setup();
  try {
    const s = await t.sup();
    const glove = (await t.ph.post('/api/ph/drugs', { name: 'Găng tay', unit: 'đôi', kind: 'supply', supply_scope: 'internal', requires_expiry: 0 }));
    assert.equal(glove.status, 200);
    const sale = await t.ph.post('/api/ph/drugs', { name: 'Que thử', unit: 'que', kind: 'supply', supply_scope: 'sale', sale_price: 5000 });
    assert.equal((await t.ph.post('/api/ph/drugs', { name: 'Sai', unit: 'cái', kind: 'supply', supply_scope: 'xx' })).status, 400);
    const names = (r) => r.data.map(d => d.name);
    assert.ok(names(await t.ph.get('/api/ph/drugs')).includes('Găng tay'), 'dược sĩ thấy vật tư nội bộ');
    assert.ok(!names(await t.ph.get('/api/ph/drugs?context=sale')).includes('Găng tay'));
    assert.ok(!names(await t.doc.get('/api/ph/drugs')).includes('Găng tay'), 'bác sĩ không thấy');
    assert.ok(names(await t.doc.get('/api/ph/drugs')).includes('Que thử'));
    assert.ok(!(await t.doc.get('/api/ph/availability')).data.some(a => a.drug_id === glove.data.id));
    // vật tư không bắt buộc hạn dùng nhập được không có hạn
    assert.equal((await t.receive(s, [{ drug_id: glove.data.id, batch_no: 'G1', qty: 50, unit_cost: 1000 }])).status, 200);
    // vật tư nội bộ không bán
    assert.equal((await t.ph.post('/api/ph/sales', { items: [{ drug_id: glove.data.id, qty: 1 }] })).status, 409);
    // định mức theo dịch vụ
    const svc = t.db.run('INSERT INTO services(code, name, price, category) VALUES (?,?,?,?)', 'DV' + (++seq), 'Tiêm', 50000, 'procedure').id;
    assert.equal((await t.ph.put('/api/ph/norms', { service_id: svc, items: [{ drug_id: glove.data.id, qty: 2 }] })).status, 200);
    const pid = t.db.run('INSERT INTO patients(code, full_name) VALUES (?,?)', 'BN' + (++seq), 'BN').id;
    const vid = t.db.run('INSERT INTO visits(code, patient_id, branch_id) VALUES (?,?,1)', 'LK' + seq, pid).id;
    t.db.run("INSERT INTO visit_services(visit_id, service_id, quantity, unit_price, status) VALUES (?,?,3,50000,'ordered')", vid, svc);
    assert.equal((await t.ph.get('/api/ph/stock')).status, 200);
    assert.equal(stockOf(t, glove.data.id), 50, 'chưa hoàn thành thì chưa trừ');
    t.db.run("UPDATE visit_services SET status = 'done' WHERE visit_id = ?", vid);
    await t.ph.get('/api/ph/stock');
    assert.equal(stockOf(t, glove.data.id), 44, 'hoàn thành 3 lần × 2 đôi');
    await t.ph.get('/api/ph/stock'); await t.ph.post('/api/ph/norms/sync');
    assert.equal(stockOf(t, glove.data.id), 44, 'không trừ lặp');
    assert.equal(t.db.get("SELECT type FROM ph_stock_ledger WHERE type = 'consume'").type, 'consume');
    // đơn vị quy đổi
    const para = t.drug('Paracetamol').id;
    for (const f of [0, -2, 1.5, '10']) assert.equal((await t.ph.put(`/api/ph/drugs/${para}/units`, { unit: 'hộp', factor: f })).status, 400, 'hệ số nguyên dương: ' + f);
    assert.equal((await t.ph.put(`/api/ph/drugs/${para}/units`, { unit: 'hộp', factor: 100 })).status, 200);
    assert.equal((await t.receive(s, [{ drug_id: para, unit: 'chai', batch_no: 'U1', expiry_date: FAR, qty: 2, unit_cost: 50000 }])).status, 400, 'đơn vị chưa khai báo');
    assert.equal((await t.receive(s, [{ drug_id: para, unit: 'hộp', batch_no: 'U1', expiry_date: FAR, qty: 2, unit_cost: 50000 }])).status, 200);
    const b = batchOf(t, para, 'U1');
    assert.equal(b.qty_on_hand, 200, '2 hộp = 200 viên');
    assert.equal(b.unit_cost, 500);
    const sale15 = await t.ph.post('/api/ph/sales', { items: [{ drug_id: para, qty: 15 }] });
    assert.equal(sale15.status, 200);
    assert.equal(batchOf(t, para, 'U1').qty_on_hand, 185, 'bán 15 viên trừ 15 viên cơ bản');
    assert.equal((await t.ph.put(`/api/ph/drugs/${para}/units`, { unit: 'hộp', factor: 50 })).status, 403, 'đã có tồn: cần quyền');
    assert.equal((await t.mgr.put(`/api/ph/drugs/${para}/units`, { unit: 'hộp', factor: 50 })).status, 200);
    assert.ok(t.db.get("SELECT 1 AS x FROM audit_log WHERE entity = 'ph_drug_unit' AND action = 'update'"), 'ghi log khi sửa hệ số');
    assert.equal((await t.ph.put(`/api/ph/drugs/${para}`, { unit: 'gói' })).status, 409, 'đã có tồn: không đổi đơn vị cơ bản');
    assert.equal(sale.status, 200);
  } finally { await t.stop(); }
});

test('KT-04: giá có hiệu lực tương lai, lịch sử giá, giá dưới giá vốn cần quản lý', async () => {
  const t = await setup();
  try {
    const d = await mkDrug(t), s = await t.sup();
    await t.receive(s, [{ drug_id: d, batch_no: 'P1', expiry_date: FAR, qty: 100, unit_cost: 600 }]);
    const future = U.addDays(U.today(), 5);
    const f = await t.ph.post(`/api/ph/drugs/${d}/price`, { price: 1500, effective_from: future, reason: 'bảng giá mới' });
    assert.equal(f.status, 200);
    assert.equal(f.data.applied, false);
    assert.equal(t.db.get('SELECT sale_price FROM drugs WHERE id = ?', d).sale_price, 1000, 'giá hiện tại không đổi');
    assert.equal((await t.ph.post(`/api/ph/drugs/${d}/price`, { price: 1500, effective_from: PAST })).status, 400, 'không hồi tố');
    // dưới giá vốn bình quân (600)
    const low = await t.ph.post(`/api/ph/drugs/${d}/price`, { price: 500 });
    assert.equal(low.status, 403);
    assert.equal(low.data.below_cost, true);
    assert.equal((await t.mgr.post(`/api/ph/drugs/${d}/price`, { price: 500 })).status, 409, 'cần xác nhận');
    const ok = await t.mgr.post(`/api/ph/drugs/${d}/price`, { price: 500, confirm_below_cost: true });
    assert.equal(ok.status, 200);
    assert.equal(t.db.get('SELECT sale_price FROM drugs WHERE id = ?', d).sale_price, 500);
    // đến ngày hiệu lực
    t.db.run('UPDATE ph_price_history SET effective_from = ? WHERE new_price = 1500', U.today());
    assert.equal((await t.ph.get('/api/ph/drugs')).data.find(x => x.id === d).sale_price, 1500);
    const h = await t.ph.get(`/api/ph/drugs/${d}/price-history`);
    assert.equal(h.data.length, 2);
    assert.ok(h.data.every(x => x.changed_by_name && x.changed_at && x.new_price !== undefined && x.old_price !== undefined), 'có người sửa, thời điểm, giá cũ/mới');
    // PUT drugs cũng đi qua kiểm tra giá vốn
    assert.equal((await t.ph.put(`/api/ph/drugs/${d}`, { sale_price: 100 })).status, 403);
    assert.equal((await t.doc.post(`/api/ph/drugs/${d}/price`, { price: 2000 })).status, 403);
  } finally { await t.stop(); }
});

test('KT-09/10: bán lẻ FEFO, đơn kê đơn, giảm giá cần duyệt, báo cáo, trả thuốc về kho', async () => {
  const t = await setup();
  try {
    const s = await t.sup(), para = t.drug('Paracetamol').id, ibu = t.drug('Ibuprofen').id, morp = t.drug('Morphin').id;
    await t.receive(s, [{ drug_id: para, batch_no: 'R1', expiry_date: MID, qty: 10, unit_cost: 300 }, { drug_id: para, batch_no: 'R2', expiry_date: FAR, qty: 10, unit_cost: 300 },
      { drug_id: ibu, batch_no: 'I1', expiry_date: FAR, qty: 50, unit_cost: 500 }]);
    assert.equal((await t.ph.post('/api/ph/sales', { items: [{ drug_id: ibu, qty: 2 }] })).status, 409, 'thuốc kê đơn không có đơn bị chặn');
    assert.equal((await t.ph.post('/api/ph/sales', { items: [{ drug_id: morp, qty: 1 }] })).status, 409, 'thuốc KSĐB không bán lẻ');
    assert.equal((await t.ph.post('/api/ph/sales', { items: [{ drug_id: para, qty: 99 }] })).status, 409, 'không đủ tồn');
    assert.equal((await t.doc.post('/api/ph/sales', { items: [{ drug_id: para, qty: 1 }] })).status, 403);
    const sale = await t.ph.post('/api/ph/sales', { items: [{ drug_id: para, qty: 12 }], customer_name: 'Khách' });
    assert.equal(sale.status, 200);
    assert.equal(sale.data.total, 12000);
    assert.equal(batchOf(t, para, 'R1').qty_on_hand, 0, 'FEFO: lô hạn gần trước');
    assert.equal(batchOf(t, para, 'R2').qty_on_hand, 8);
    // giảm giá
    const big = { items: [{ drug_id: para, qty: 2 }], discount_pct: 30, discount_reason: 'khách quen' };
    const need = await t.ph.post('/api/ph/sales', big);
    assert.equal(need.status, 403);
    assert.equal(need.data.needs_manager, true);
    assert.equal((await t.ph.post('/api/ph/sales', { ...big, approver: { username: 'khongco', password: 'x' } })).status, 403);
    assert.equal((await t.ph.post('/api/ph/sales', { items: [{ drug_id: para, qty: 2 }], discount_pct: 30 })).status, 400, 'cần lý do');
    const mg = await t.mgr.post('/api/ph/sales', big);
    assert.equal(mg.status, 200);
    assert.equal(mg.data.total, 1400);
    assert.equal(t.db.get('SELECT approved_by FROM ph_sales WHERE id = ?', mg.data.id).approved_by, t.mgr.userId);
    assert.equal((await t.ph.post('/api/ph/sales', { items: [{ drug_id: para, qty: 1 }], discount_pct: 5, discount_reason: 'nhỏ' })).status, 200, 'dưới ngưỡng không cần duyệt');
    // kê đơn đính kèm
    const rx = t.rx([[ibu, 5]]);
    assert.equal((await t.ph.post('/api/ph/sales', { prescription_id: rx.rid, items: [{ drug_id: ibu, qty: 6 }] })).status, 409, 'vượt số đơn');
    assert.equal((await t.ph.post('/api/ph/sales', { prescription_id: rx.rid, items: [{ drug_id: ibu, qty: 5 }] })).status, 200);
    assert.equal(t.db.get('SELECT status FROM prescriptions WHERE id = ?', rx.rid).status, 'dispensed');
    assert.equal((await t.ph.post('/api/ph/sales', { prescription_id: rx.rid, items: [{ drug_id: ibu, qty: 1 }] })).status, 409, 'đơn đã phát đủ');
    // báo cáo doanh thu quầy
    const from = U.addDays(U.today(), -1), to = U.addDays(U.today(), 1);
    const rep = await t.acc.get(`/api/ph/reports/retail?from=${from}&to=${to}`);
    assert.equal(rep.status, 200);
    assert.equal(rep.data.invoices, 4);
    assert.equal(rep.data.revenue, 12000 + 1400 + 950 + 5 * t.drug('Ibuprofen').sale_price);
    assert.equal(rep.data.source.includes('ph_sales'), true);
    assert.equal((await t.doc.get(`/api/ph/reports/retail?from=${from}&to=${to}`)).status, 403);
    // ---- trả thuốc
    const items = (await t.ph.get('/api/ph/sales')).data.find(x => x.id === sale.data.id).items;
    const r1item = items.find(i => i.batch_no === 'R1');
    assert.equal((await t.ph.post('/api/ph/returns', { items: [{ item_id: r1item.id, qty: 1, condition: 'intact' }], reason: 'đổi ý' })).status, 400, 'phải tham chiếu chứng từ gốc');
    assert.equal((await t.ph.post('/api/ph/returns', { sale_id: sale.data.id, reason: 'đổi ý', items: [{ item_id: r1item.id, qty: 11, condition: 'intact' }] })).status, 409, 'vượt số đã xuất');
    const ret = await t.ph.post('/api/ph/returns', { sale_id: sale.data.id, reason: 'đổi ý', items: [{ item_id: r1item.id, qty: 3, condition: 'intact' }] });
    assert.equal(ret.status, 200);
    assert.equal(ret.data.refund, 3000);
    assert.equal(batchOf(t, para, 'R1').qty_on_hand, 3, 'nhập lại đúng lô gốc');
    assert.equal((await t.ph.post('/api/ph/returns', { sale_id: sale.data.id, reason: 'trả nữa', items: [{ item_id: r1item.id, qty: 8, condition: 'intact' }] })).status, 409, 'cộng dồn các lần trả');
    const bad = await t.ph.post('/api/ph/returns', { sale_id: sale.data.id, reason: 'đã mở', items: [{ item_id: r1item.id, qty: 2, condition: 'opened' }] });
    assert.equal(bad.status, 200);
    assert.equal(bad.data.items[0].disposition, 'pending_destroy');
    assert.equal(batchOf(t, para, 'R1').qty_on_hand, 3, 'chờ hủy không cộng tồn');
    const pend = await t.ph.get('/api/ph/returns/pending-destroy');
    assert.equal(pend.data.length, 1);
    assert.equal((await t.ph.post(`/api/ph/returns/items/${pend.data[0].id}/destroy`, {})).status, 403);
    assert.equal((await t.mgr.post(`/api/ph/returns/items/${pend.data[0].id}/destroy`, {})).status, 200);
    assert.equal((await t.ph.get('/api/ph/returns/pending-destroy')).data.length, 0);
    const rep2 = (await t.acc.get(`/api/ph/reports/retail?from=${from}&to=${to}`)).data;
    assert.equal(rep2.refunds, 5000);
    // lô hết hạn: không nhập lại
    const rx2 = t.rx([[para, 4]]);
    const dis = await t.ph.post('/api/ph/dispense', { prescription_id: rx2.rid });
    assert.equal(dis.status, 200);
    const di = t.db.get('SELECT * FROM ph_dispense_items WHERE dispense_id = ?', dis.data.id);
    t.db.run('UPDATE ph_batches SET expiry_date = ? WHERE id = ?', PAST, di.batch_id);
    const r3x = await t.ph.post('/api/ph/returns', { dispense_id: dis.data.id, reason: 'hủy đơn', items: [{ item_id: di.id, qty: di.qty, condition: 'intact' }] });
    assert.equal(r3x.status, 200);
    assert.equal(r3x.data.items[0].disposition, 'pending_destroy', 'lô quá hạn không nhập lại');
    // truy vết gồm cả bán lẻ
    const tr = await t.ph.get('/api/ph/trace?batch_no=R2');
    assert.ok(tr.data.some(x => x.dispense_code.startsWith('BL')));
  } finally { await t.stop(); }
});

test('KT-12/13: mốc cận date theo nhóm, thông báo người phụ trách, tạo PO nháp từ cảnh báo', async () => {
  const t = await setup();
  try {
    const s = await t.sup(), s2 = await t.sup(), s3 = await t.sup({ license_expiry: PAST });
    const amox = t.drug('Amoxicillin 500').id, para = t.drug('Paracetamol').id, ibu = t.drug('Ibuprofen').id;
    const near = U.addDays(U.today(), 100);
    assert.equal((await t.mgr.post('/api/ph/receipts', { supplier_id: s, allow_short_dated: true, items: [{ drug_id: amox, batch_no: 'N1', expiry_date: near, qty: 10, unit_cost: 100 }] })).status, 200);
    let a = (await t.ph.get('/api/ph/alerts')).data;
    assert.equal(a.near_expiry.length, 1);
    assert.equal(a.near_expiry[0].tier, 180);
    assert.equal((await t.ph.put(`/api/ph/drugs/${amox}`, { group_name: 'Kháng sinh' })).status, 200);
    assert.equal((await t.ph.put('/api/ph/config', { near_expiry_by_group: { 'Kháng sinh': [30] } })).status, 403, 'chỉ quản lý đổi cấu hình');
    assert.equal((await t.mgr.put('/api/ph/config', { near_expiry_by_group: { 'Kháng sinh': ['x'] } })).status, 400);
    assert.equal((await t.mgr.put('/api/ph/config', { near_expiry_by_group: { 'Kháng sinh': [30] } })).status, 200);
    a = (await t.ph.get('/api/ph/alerts')).data;
    assert.equal(a.near_expiry.length, 0, 'nhóm kháng sinh chỉ cảnh báo trong 30 ngày');
    assert.equal((await t.mgr.put('/api/ph/config', { near_expiry_by_group: { 'Kháng sinh': [120, 30] } })).status, 200);
    assert.equal((await t.ph.get('/api/ph/alerts')).data.near_expiry[0].tier, 120);
    // tồn thấp + thông báo
    await t.receive(s, [{ drug_id: para, batch_no: 'L1', expiry_date: FAR, qty: 5, unit_cost: 300 }, { drug_id: ibu, batch_no: 'L2', expiry_date: FAR, qty: 5, unit_cost: 500 }]);
    for (const [d, sup] of [[para, s], [ibu, s3]]) {
      assert.equal((await t.ph.put('/api/ph/levels', { drug_id: d, min_qty: 100, reorder_qty: 200 })).status, 200);
      assert.equal((await t.ph.put(`/api/ph/drugs/${d}`, { default_supplier_id: sup })).status, 200);
    }
    const low = (await t.ph.get('/api/ph/alerts')).data.low_stock;
    assert.equal(low.length, 2);
    assert.ok(low[0].formula.includes('đề xuất'));
    const n1 = await t.ph.post('/api/ph/alerts/notify', {});
    assert.ok(n1.data.sent >= 2, 'gửi cho dược sĩ và quản lý');
    assert.equal((await t.ph.post('/api/ph/alerts/notify', {})).data.sent, 0, 'không gửi lặp trong ngày');
    assert.ok((await t.ph.get('/api/ph/notifications')).data.some(x => x.kind === 'low_stock'));
    assert.ok((await t.mgr.get('/api/ph/notifications')).data.length >= 1);
    assert.equal((await t.rec.get('/api/ph/notifications')).status, 403);
    // giá NCC, gợi ý NCC rẻ nhất
    assert.equal((await t.ph.post(`/api/ph/suppliers/${s}/prices`, { drug_id: para, price: 700 })).status, 200);
    assert.equal((await t.ph.post(`/api/ph/suppliers/${s2}/prices`, { drug_id: para, price: 650 })).status, 200);
    const sg = await t.ph.get(`/api/ph/suppliers/suggest?drug_id=${para}`);
    assert.equal(sg.data[0].supplier_id, s2);
    assert.equal((await t.ph.post(`/api/ph/suppliers/${s}/prices`, { drug_id: para, price: 720 })).data.old_price, 700, 'lưu lịch sử giá');
    assert.equal((await t.ph.get(`/api/ph/suppliers/${s}/prices`)).data.history.length, 2);
    // từ cảnh báo -> PO nháp gom theo NCC mặc định
    const po = await t.ph.post('/api/ph/po/from-alerts', {});
    assert.equal(po.status, 200);
    assert.equal(po.data.created.length, 1);
    assert.equal(po.data.created[0].supplier, t.db.get('SELECT name FROM ph_suppliers WHERE id = ?', s).name);
    assert.equal(po.data.created[0].items[0].qty, 195, 'mức đặt lại 200 − tồn 5');
    assert.equal(po.data.created[0].items[0].unit_price, 720);
    assert.equal(po.data.skipped.length, 1, 'NCC của Ibuprofen hết hạn giấy phép');
    assert.equal(t.db.get('SELECT status FROM ph_po WHERE id = ?', po.data.created[0].id).status, 'draft');
    const again = await t.ph.post('/api/ph/po/from-alerts', {});
    assert.equal(again.data.created.length, 0, 'không tạo trùng khi đã có đơn mở');
  } finally { await t.stop(); }
});

test('KT-19: điều chỉnh PO đã gửi có phiên bản + log; xuất PO; KT-18 hiệu suất NCC', async () => {
  const t = await setup();
  try {
    const s = await t.sup(), para = t.drug('Paracetamol').id;
    const po = await t.ph.post('/api/ph/po', { supplier_id: s, expected_at: U.addDays(U.today(), 3), items: [{ drug_id: para, qty: 100, unit_price: 500 }] });
    assert.equal(po.status, 200);
    assert.equal((await t.ph.post('/api/ph/po', { supplier_id: s, items: [{ drug_id: para, qty: 1, unit_price: 1 }, { drug_id: para, qty: 2, unit_price: 1 }] })).status, 400, 'trùng thuốc');
    assert.equal((await t.ph.post(`/api/ph/po/${po.data.id}/revise`, { reason: 'x', items: [{ drug_id: para, qty: 1, unit_price: 1 }] })).status, 409, 'đơn nháp sửa trực tiếp');
    await t.ph.post(`/api/ph/po/${po.data.id}/submit`); await t.ph.post(`/api/ph/po/${po.data.id}/send`);
    assert.equal((await t.ph.put(`/api/ph/po/${po.data.id}`, { items: [{ drug_id: para, qty: 1, unit_price: 1 }] })).status, 409, 'đã gửi không sửa trực tiếp');
    assert.equal((await t.receive(s, [{ drug_id: para, batch_no: 'PO1', expiry_date: FAR, qty: 40, unit_cost: 500 }], { po_id: po.data.id })).status, 200);
    assert.equal(t.db.get('SELECT status FROM ph_po WHERE id = ?', po.data.id).status, 'partial');
    assert.equal((await t.ph.post(`/api/ph/po/${po.data.id}/revise`, { items: [{ drug_id: para, qty: 150, unit_price: 500 }] })).status, 400, 'cần lý do');
    assert.equal((await t.ph.post(`/api/ph/po/${po.data.id}/revise`, { reason: 'giảm', items: [{ drug_id: para, qty: 30, unit_price: 500 }] })).status, 409, 'không dưới số đã nhận');
    const rv = await t.ph.post(`/api/ph/po/${po.data.id}/revise`, { reason: 'tăng đơn', items: [{ drug_id: para, qty: 150, unit_price: 520 }] });
    assert.equal(rv.status, 200);
    assert.equal(rv.data.revision, 1);
    assert.equal(rv.data.total, 150 * 520);
    const huge = await t.ph.post(`/api/ph/po/${po.data.id}/revise`, { reason: 'rất lớn', items: [{ drug_id: para, qty: 100000, unit_price: 520 }] });
    assert.equal(huge.status, 403, 'vượt hạn mức cần quyền duyệt');
    assert.equal((await t.mgr.post(`/api/ph/po/${po.data.id}/revise`, { reason: 'rất lớn', items: [{ drug_id: para, qty: 100000, unit_price: 520 }] })).status, 200);
    const det = (await t.ph.get(`/api/ph/po/${po.data.id}`)).data;
    assert.equal(det.revisions.length, 2);
    assert.equal(det.revisions[0].snapshot.items[0].qty, 100, 'lưu bản cũ');
    assert.equal(det.items[0].received_qty, 40);
    assert.ok(t.db.get("SELECT 1 AS x FROM audit_log WHERE action = 'revise' AND entity = 'ph_po'"));
    const ex = await t.ph.get(`/api/ph/po/${po.data.id}/export`);
    assert.equal(ex.status, 200);
    assert.ok(String(ex.data).includes(det.code));
    const perf = await t.ph.get(`/api/ph/suppliers/${s}/performance`);
    assert.equal(perf.data.on_time_rate, 100);
  } finally { await t.stop(); }
});

test('KT-20/21: trả hàng NCC giảm công nợ; số dư = nhập − chi − trả; sổ chi tiết khớp', async () => {
  const t = await setup();
  try {
    const s = await t.sup(), para = t.drug('Paracetamol').id;
    const rc = await t.receive(s, [{ drug_id: para, batch_no: 'SR1', expiry_date: FAR, qty: 100, unit_cost: 100 }]);
    const item = (await t.ph.get(`/api/ph/receipts/${rc.data.id}`)).data.items[0];
    assert.equal((await t.ph.post('/api/ph/supplier-returns', { reason: 'lỗi', items: [{ receipt_item_id: item.id, qty: 5 }] })).status, 404, 'phải có phiếu nhập gốc');
    assert.equal((await t.ph.post('/api/ph/supplier-returns', { receipt_id: rc.data.id, reason: 'lỗi', items: [{ receipt_item_id: item.id, qty: 101 }] })).status, 409, 'không quá số đã nhập');
    const ret = await t.ph.post('/api/ph/supplier-returns', { receipt_id: rc.data.id, reason: 'lỗi bao bì', items: [{ receipt_item_id: item.id, qty: 10 }] });
    assert.equal(ret.status, 200);
    assert.equal(ret.data.total, 1000);
    assert.equal(batchOf(t, para, 'SR1').qty_on_hand, 100, 'chưa duyệt chưa trừ');
    assert.equal((await t.ph.post(`/api/ph/supplier-returns/${ret.data.id}/approve`)).status, 403, 'chỉ quản lý duyệt');
    const ap = await t.mgr.post(`/api/ph/supplier-returns/${ret.data.id}/approve`);
    assert.equal(ap.status, 200);
    assert.equal(ap.data.balance, 9000);
    assert.equal(batchOf(t, para, 'SR1').qty_on_hand, 90);
    t.db.run('UPDATE ph_batches SET qty_on_hand = 3 WHERE batch_no = ?', 'SR1');
    assert.equal((await t.ph.post('/api/ph/supplier-returns', { receipt_id: rc.data.id, reason: 'thêm', items: [{ receipt_item_id: item.id, qty: 5 }] })).status, 409, 'không quá tồn của lô');
    assert.equal((await t.ph.post(`/api/ph/supplier-returns/${ret.data.id}/supplier-status`, { status: 'refunded' })).status, 200);
    assert.equal(t.db.get('SELECT supplier_status FROM ph_supplier_returns WHERE id = ?', ret.data.id).supplier_status, 'refunded');
    const led = (await t.acc.get(`/api/ph/payables/${s}/ledger`)).data;
    assert.equal(led.balance, 9000);
    assert.ok(led.rows.some(x => x.type === 'return' && x.credit === 1000));
    const pay = await t.acc.post('/api/ph/payments', { supplier_id: s, amount: 9000 });
    assert.equal(pay.status, 200);
    assert.equal(pay.data.balance, 0);
    assert.equal((await t.acc.post('/api/ph/payments', { supplier_id: s, amount: 1 })).status, 400, 'hết nợ');
  } finally { await t.stop(); }
});

test('xuất CSV: nhập-xuất-tồn và tồn theo lô', async () => {
  const t = await setup();
  try {
    const s = await t.sup(), para = t.drug('Paracetamol').id;
    await t.receive(s, [{ drug_id: para, batch_no: 'CSV1', expiry_date: FAR, qty: 20, unit_cost: 100 }]);
    const from = U.addDays(U.today(), -1), to = U.addDays(U.today(), 1);
    const nxt = await t.ph.get(`/api/ph/reports/nxt?from=${from}&to=${to}&format=csv`);
    assert.equal(nxt.status, 200);
    assert.ok(String(nxt.data).includes('Paracetamol'));
    const st = await t.ph.get('/api/ph/stock/export');
    assert.equal(st.status, 200);
    assert.ok(String(st.data).includes('CSV1'));
    assert.equal((await t.doc.get('/api/ph/stock/export')).status, 403);
  } finally { await t.stop(); }
});


// ====================== Đợt 2: khu vực, bán buôn đối tác, giao thuốc, hàng hoàn, bảo hiểm, xét nghiệm, chuyển tuyến, hoa hồng ======================
const W2 = { drugs: ['Paracetamol', 'Amoxicillin'] };

// Kho bán buôn + nhân sự tại kho đó + hồ sơ đối tác mua. Trả về các client và id cần dùng.
async function setupB2B(t, { warehouse = true, enabled = true } = {}) {
  const kho = t.db.run("INSERT INTO branches(code, name) VALUES (?, ?)", 'KB' + (++seq), 'Kho bán buôn').id;
  t.kho = kho;
  t.ph2 = await t.login('pharmacist'); t.db.run('UPDATE users SET branch_id = ?, practice_license_no = ? WHERE id = ?', kho, 'CCHN-KHO', t.ph2.userId);
  t.mgr2 = await t.login('manager'); t.db.run('UPDATE users SET branch_id = ? WHERE id = ?', kho, t.mgr2.userId);
  const d1 = t.drug('Paracetamol'), d2 = t.drug('Amoxicillin');
  t.db.run("UPDATE drugs SET registration_no = 'VD-TEST', sale_price = 1000, control_class = 'normal', active = 1 WHERE id IN (?, ?)", d1.id, d2.id);
  t.d1 = d1.id; t.d2 = d2.id;
  if (warehouse) {
    const w = await t.mgr.post('/api/ph/warehouses', { branch_id: kho, address: '1 Kho Bán Buôn', license_no: 'GCN-BB-1', license_scope: 'wholesale', license_expiry: FAR, gdp_no: 'GDP-1', gdp_expiry: FAR, responsible_name: 'DS Phụ trách', responsible_license: 'CCHN-PT' });
    assert.equal(w.status, 200, JSON.stringify(w.data));
    t.whId = w.data.id;
    if (enabled) assert.equal((await t.mgr.put('/api/ph/b2b/config', { enabled: true })).status, 200);
  }
  return t;
}
const lot = (t, drug_id, branch, batch_no, expiry_date, qty) => t.db.run('INSERT INTO ph_batches(drug_id, branch_id, batch_no, expiry_date, qty_on_hand, unit_cost) VALUES (?,?,?,?,?,500)', drug_id, branch, batch_no, expiry_date, qty).id;
async function newBuyer(t, extra = {}) {
  const n = ++seq;
  const r = await t.mgr.post('/api/ph/partners', { name: 'Nhà thuốc ' + n, types: ['buyer'], tax_code: 'MST-B' + n, license_no: 'GCN-' + n, license_expiry: FAR, facility_type: 'retail_pharmacy',
    license_address: n + ' Đường Thuốc', license_copy_ref: 'scan/gcn-' + n + '.pdf', credit_limit: 5000000, payment_days: 15, contact: 'Chủ NT', phone: '0901234567', ...extra });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const username = 'ptl' + n, password = 'Passw0rd123';
  const u = await t.admin.post('/api/users', { username, full_name: username, password, kind: 'partner', partner_type: 'buyer', partner_id: r.data.id });
  assert.equal(u.status, 200, JSON.stringify(u.data));
  const c = t.client(); await c.post('/api/auth/login', { username, password }); await c.post('/api/auth/password', { old_password: password, new_password: password + 'x' });
  return { id: r.data.id, c };
}

test('bán buôn: kho wholesale có giấy phép mới bật cổng; hồ sơ đối tác; chặn KSĐB; cô lập theo đối tác', async () => {
  const t = await setup();
  try {
    await setupB2B(t, { warehouse: false });
    // Chưa có kho bán buôn: không bật được; cổng báo chưa đủ điều kiện
    assert.equal((await t.mgr.put('/api/ph/b2b/config', { enabled: true })).status, 409);
    const bad = await t.mgr.post('/api/ph/warehouses', { branch_id: t.kho, address: 'x', license_no: 'G', license_scope: 'bán lẻ', license_expiry: FAR });
    assert.equal(bad.status, 400, 'giấy phép không có phạm vi bán buôn');
    const old = await t.mgr.post('/api/ph/warehouses', { branch_id: t.kho, address: 'x', license_no: 'G', license_scope: 'wholesale', license_expiry: PAST, gdp_no: 'GDP' , responsible_license: 'CC'});
    assert.equal(old.status, 200);
    assert.ok((await t.mgr.get('/api/ph/warehouses')).data.find(w => w.id === old.data.id).problem.includes('hết hạn'));
    assert.equal((await t.mgr.put('/api/ph/b2b/config', { enabled: true })).status, 409, 'giấy phép kho hết hạn');
    const A = await newBuyer(t);
    const ov0 = (await A.c.get('/api/ph/portal/overview')).data;
    assert.equal(ov0.enabled, false);
    assert.match(ov0.reason, /chưa/i);
    assert.equal((await A.c.put('/api/ph/portal/cart', { drug_id: t.d1, qty: 1 })).status, 409);
    // Gia hạn giấy phép kho -> bật được
    assert.equal((await t.mgr.put('/api/ph/warehouses/' + old.data.id, { license_expiry: FAR, responsible_license: 'CC' })).status, 200);
    assert.equal((await t.mgr.put('/api/ph/b2b/config', { enabled: true })).status, 200);
    assert.equal((await A.c.get('/api/ph/portal/overview')).data.enabled, true);

    // Hồ sơ đối tác: kỳ hạn 7/15/30; loại cơ sở hợp lệ; kho xuất phải là kho bán buôn
    assert.equal((await t.mgr.post('/api/ph/partners', { name: 'X', types: ['buyer'], payment_days: 10 })).status, 400);
    assert.equal((await t.mgr.post('/api/ph/partners', { name: 'X', types: ['buyer'], facility_type: 'tap_hoa' })).status, 400);
    assert.equal((await t.mgr.post('/api/ph/partners', { name: 'X', types: ['buyer'], branch_id: 1 })).status, 400, 'kho bán lẻ không được làm kho xuất');
    assert.equal((await t.mgr.post('/api/ph/partners', { name: 'Vận chuyển', types: ['logistics'] })).status, 200);

    // Kho: bán buôn có lô 24 tháng; bán lẻ (chi nhánh 1) có thêm tồn của cùng thuốc
    lot(t, t.d1, t.kho, 'BB1', FAR, 100); lot(t, t.d1, 1, 'RETAIL1', FAR, 999);
    const narc = t.db.get("SELECT id FROM drugs WHERE control_class = 'narcotic' LIMIT 1");
    t.db.run("UPDATE drugs SET registration_no = 'VD-N', sale_price = 5000 WHERE id = ?", narc.id); lot(t, narc.id, t.kho, 'NARC1', FAR, 10);
    const noReg = t.db.run("INSERT INTO drugs(code, name, active_ingredient, unit, control_class, sale_price) VALUES ('NOREG','Thuốc chưa có SĐK','x','viên','normal',1000)").id; lot(t, noReg, t.kho, 'NR1', FAR, 10);
    const cat = (await A.c.get('/api/ph/portal/catalog')).data;
    const para = cat.items.find(i => i.drug_id === t.d1);
    assert.equal(para.available, 100, 'chỉ tính tồn kho bán buôn, không cộng tồn bán lẻ');
    assert.ok(!cat.items.some(i => i.drug_id === narc.id), 'không niêm yết thuốc kiểm soát đặc biệt');
    assert.ok(!cat.items.some(i => i.drug_id === noReg), 'không niêm yết thuốc chưa có số đăng ký');
    const ob = await A.c.post('/api/ph/portal/orders', { items: [{ drug_id: narc.id, qty: 1 }] });
    assert.equal(ob.status, 409); assert.equal(ob.data.code, 'controlled');
    t.db.run("UPDATE drugs SET control_class = 'toxic' WHERE id = ?", t.d2); lot(t, t.d2, t.kho, 'TX1', FAR, 10);
    assert.equal((await A.c.post('/api/ph/portal/orders', { items: [{ drug_id: t.d2, qty: 1 }] })).data.code, 'controlled', 'nhóm toxic cũng bị chặn');
    t.db.run("UPDATE drugs SET control_class = 'normal' WHERE id = ?", t.d2);
    assert.equal((await A.c.post('/api/ph/portal/orders', { items: [{ drug_id: t.d1, qty: 101 }] })).data.code, 'stock');

    // Cô lập: đối tác B không thấy đơn của A; nhân viên không vào cổng; đối tác không vào route nhân viên
    const o = await A.c.post('/api/ph/portal/orders', { items: [{ drug_id: t.d1, qty: 10 }] });
    assert.equal(o.status, 200, JSON.stringify(o.data));
    const B = await newBuyer(t);
    assert.equal((await B.c.get('/api/ph/portal/orders/' + o.data.id)).status, 404);
    assert.equal((await B.c.get('/api/ph/portal/orders')).data.length, 0);
    assert.equal((await t.ph.get('/api/ph/portal/overview')).status, 403);
    assert.equal((await A.c.get('/api/ph/b2b/orders')).status, 403);
    assert.equal((await A.c.get('/api/ph/stock')).status, 403);
    // Đối tác loại khác (bảo hiểm) không vào cổng mua thuốc
    const ins = (await t.mgr.post('/api/ph/partners', { name: 'BH', types: ['insurance'] })).data.id;
    const u = await t.admin.post('/api/users', { username: 'bhx' + seq, full_name: 'bh', password: 'Passw0rd123', kind: 'partner', partner_type: 'insurer', partner_id: ins });
    const ci = t.client(); await ci.post('/api/auth/login', { username: 'bhx' + seq, password: 'Passw0rd123' }); await ci.post('/api/auth/password', { old_password: 'Passw0rd123', new_password: 'Passw0rd123x' });
    assert.equal((await ci.get('/api/ph/portal/overview')).status, 403);
    // Kho bán buôn không bán lẻ / phát thuốc cho bệnh nhân
    const rs = await t.ph2.post('/api/ph/sales', { items: [{ drug_id: t.d1, qty: 1 }] });
    assert.equal(rs.status, 409);
    // Tắt công tắc: cổng báo chưa bật, không đặt được
    assert.equal((await t.mgr.put('/api/ph/b2b/config', { enabled: false })).status, 200);
    assert.equal((await A.c.get('/api/ph/portal/catalog')).data.enabled, false);
    assert.equal((await A.c.post('/api/ph/portal/orders', { items: [{ drug_id: t.d1, qty: 1 }] })).status, 409);
    assert.ok(t.db.get("SELECT 1 AS x FROM audit_log WHERE entity = 'ph_warehouse'"));
  } finally { await t.stop(); }
});

test('bán buôn: bảng giá nhóm + chiết khấu số lượng, duyệt, đóng gói FEFO từ kho bán buôn, giao hàng, hóa đơn, phiếu xuất theo lô', async () => {
  const t = await setup();
  try {
    await setupB2B(t);
    const g = (await t.mgr.post('/api/ph/b2b/price-groups', { name: 'Nhà thuốc lẻ', default_discount_pct: 10 })).data.id;
    assert.equal((await t.mgr.put('/api/ph/b2b/price-groups/' + g, { items: [{ drug_id: t.d2, price: 700 }] })).status, 200);
    assert.equal((await t.mgr.put('/api/ph/b2b/volume-discounts', { rules: [{ group_id: g, min_qty: 50, discount_pct: 5 }, { min_qty: 100, discount_pct: 8 }] })).data.n, 2);
    assert.equal((await t.acc.put('/api/ph/b2b/volume-discounts', { rules: [] })).status, 403);
    const A = await newBuyer(t, { group_id: g });
    // lô gần hết hạn (8 tháng) xuất trước lô xa hạn (24 tháng); lô 3 tháng (dưới hạn tối thiểu) và lô khóa bị loại
    const near = U.addMonths(U.today(), 8);
    lot(t, t.d1, t.kho, 'L-FAR', FAR, 100); lot(t, t.d1, t.kho, 'L-NEAR', near, 30); lot(t, t.d1, t.kho, 'L-SHORT', U.addMonths(U.today(), 3), 500);
    const locked = lot(t, t.d1, t.kho, 'L-LOCK', near, 500); t.db.run("UPDATE ph_batches SET status = 'locked' WHERE id = ?", locked);
    lot(t, t.d2, t.kho, 'M1', FAR, 50);
    const cat = (await A.c.get('/api/ph/portal/catalog')).data.items;
    assert.equal(cat.find(i => i.drug_id === t.d1).price, 900, 'giá nhóm: 1000 giảm 10%');
    assert.equal(cat.find(i => i.drug_id === t.d2).price, 700, 'giá riêng của nhóm');
    assert.equal(cat.find(i => i.drug_id === t.d1).available, 130, 'bỏ lô khóa và lô dưới hạn tối thiểu');
    // giỏ hàng + chiết khấu theo số lượng
    const cart = (await A.c.put('/api/ph/portal/cart', { drug_id: t.d1, qty: 60 })).data;
    assert.equal(cart.items[0].unit_price, 855, '900 giảm thêm 5% khi mua từ 50');
    assert.equal(cart.total, 51300);
    await A.c.put('/api/ph/portal/cart', { drug_id: t.d2, qty: 10 });
    const o = (await A.c.post('/api/ph/portal/orders', {})).data;
    assert.equal(o.status, 'pending'); assert.equal(o.total, 51300 + 7000);
    assert.equal((await A.c.get('/api/ph/portal/cart')).data.items.length, 0, 'đặt xong giỏ trống');
    // duyệt cần quyền duyệt; dược sĩ không duyệt được; chưa duyệt thì chưa đóng gói
    assert.equal((await t.ph2.post(`/api/ph/b2b/orders/${o.id}/approve`)).status, 403);
    assert.equal((await t.ph2.post(`/api/ph/b2b/orders/${o.id}/pack`)).status, 409);
    assert.equal((await t.mgr2.post(`/api/ph/b2b/orders/${o.id}/approve`)).status, 200);
    // đóng gói: chỉ dược sĩ; FEFO: lô L-NEAR (30) hết trước rồi mới tới L-FAR (30)
    assert.equal((await t.acc.post(`/api/ph/b2b/orders/${o.id}/pack`)).status, 403);
    assert.equal((await t.ph.post(`/api/ph/b2b/orders/${o.id}/pack`)).status, 403, 'dược sĩ chi nhánh bán lẻ không xuất kho bán buôn');
    const pk = await t.ph2.post(`/api/ph/b2b/orders/${o.id}/pack`);
    assert.equal(pk.status, 200, JSON.stringify(pk.data));
    const para = pk.data.lots.filter(l => l.drug === t.drug('Paracetamol').name);
    assert.deepEqual(para.map(l => [l.batch_no, l.qty]), [['L-NEAR', 30], ['L-FAR', 30]]);
    assert.equal(t.db.get("SELECT qty_on_hand AS q FROM ph_batches WHERE batch_no = 'L-NEAR'").q, 0);
    assert.equal(t.db.get("SELECT qty_on_hand AS q FROM ph_batches WHERE batch_no = 'L-FAR'").q, 70);
    assert.equal(t.db.get("SELECT qty_on_hand AS q FROM ph_batches WHERE batch_no = 'L-SHORT'").q, 500, 'lô dưới hạn tối thiểu không xuất');
    assert.ok(pk.data.seal_code);
    // dòng deliveries
    const d = t.db.get('SELECT * FROM deliveries WHERE id = ?', pk.data.delivery_id);
    assert.equal(d.source_type, 'partner_order'); assert.equal(d.status, 'packed'); assert.equal(d.source_id, o.id); assert.equal(d.partner_id, A.id); assert.equal(d.cod_amount, 0);
    assert.match(d.address, /Đường Thuốc/, 'giao đến địa chỉ ghi trên giấy phép');
    // chưa có dịch vụ hóa đơn -> chờ xuất
    let det = (await t.acc.get('/api/ph/b2b/orders/' + o.id)).data;
    assert.equal(det.invoice_status, 'pending');
    assert.equal(det.buyer_license_no.startsWith('GCN-'), true, 'lưu bản chụp giấy phép bên mua vào đơn');
    assert.ok(det.buyer_license_copy && det.seller_license_no === 'GCN-BB-1');
    t.app.ctx.services.einvoice = { issueExternal: async (q, x) => { assert.equal(x.source, 'partner_order'); assert.ok(x.lines.length === 2); return { invoice_no: 'HDDT-001' }; } };
    const inv = (await t.acc.post(`/api/ph/b2b/orders/${o.id}/invoice`)).data;
    assert.equal(inv.invoice_status, 'issued'); assert.equal(inv.invoice_no, 'HDDT-001');
    delete t.app.ctx.services.einvoice;
    // phiếu xuất ghi theo lô
    const note = (await A.c.get(`/api/ph/portal/orders/${o.id}/delivery-note`)).data;
    assert.deepEqual(note.lines.filter(l => l.batch_no.startsWith('L-')).map(l => [l.batch_no, l.expiry_date, l.qty]), [['L-NEAR', near, 30], ['L-FAR', FAR, 30]]);
    assert.equal(note.buyer.license_address.endsWith('Đường Thuốc'), true);
    // đối tác theo dõi giao hàng qua bảng deliveries
    t.db.run("UPDATE deliveries SET status = 'in_transit' WHERE id = ?", d.id);
    const mine = (await A.c.get('/api/ph/portal/orders/' + o.id)).data;
    assert.equal(mine.delivery.status, 'in_transit'); assert.equal(mine.status, 'packed');
    assert.equal((await A.c.get('/api/ph/portal/invoices')).data[0].invoice_no, 'HDDT-001');
    // không đóng gói lại
    assert.equal((await t.ph2.post(`/api/ph/b2b/orders/${o.id}/pack`)).status, 409);
    // đơn có tồn bán lẻ nhưng không có tồn bán buôn: không đặt được
    lot(t, t.d2, 1, 'RETAIL-ONLY', FAR, 1000);
    assert.equal((await A.c.post('/api/ph/portal/orders', { items: [{ drug_id: t.d2, qty: 100 }] })).data.code, 'stock');
    // báo cáo doanh thu đối tác
    const rep = (await t.mgr.get(`/api/ph/reports/b2b?from=${U.addDays(U.today(), -1)}&to=${U.addDays(U.today(), 1)}`)).data;
    assert.equal(rep.total, 58300);
  } finally { await t.stop(); }
});

test('bán buôn: hạn mức, kỳ hạn, công nợ quá hạn, giấy chứng nhận hết hạn chặn đặt và duyệt, thanh toán', async () => {
  const t = await setup();
  try {
    await setupB2B(t);
    const A = await newBuyer(t, { credit_limit: 100000, payment_days: 7 });
    lot(t, t.d1, t.kho, 'C1', FAR, 1000);
    const order = async (qty, method) => A.c.post('/api/ph/portal/orders', { items: [{ drug_id: t.d1, qty }], ...(method ? { payment_method: method } : {}) });
    const o1 = await order(60);                       // 60.000
    assert.equal(o1.status, 200);
    const over = await order(50);                     // 60.000 + 50.000 > 100.000
    assert.equal(over.status, 409); assert.equal(over.data.code, 'credit_limit');
    assert.equal((await order(50, 'cod')).status, 200, 'đơn thu hộ không cộng vào công nợ ghi nợ');
    await t.mgr2.post(`/api/ph/b2b/orders/${o1.data.id}/approve`);
    const pk = await t.ph2.post(`/api/ph/b2b/orders/${o1.data.id}/pack`);
    assert.equal(pk.data.due_date, U.addDays(U.today(), 7), 'kỳ hạn 7 ngày');
    const dl = t.db.get('SELECT cod_amount FROM deliveries WHERE id = ?', pk.data.delivery_id); assert.equal(dl.cod_amount, 0);
    assert.equal((await A.c.get('/api/ph/portal/debt')).data.outstanding, 60000);
    // quá hạn -> chặn đơn mới (kể cả đơn nhỏ)
    t.db.run('UPDATE ph_b2b_orders SET due_date = ? WHERE id = ?', U.addDays(U.today(), -5), o1.data.id);
    const od = await order(1);
    assert.equal(od.status, 409); assert.equal(od.data.code, 'overdue');
    const aging = (await t.acc.get('/api/ph/b2b/aging')).data;
    assert.equal(aging.total.overdue, 60000);
    assert.equal(aging.partners.find(p => p.partner_id === A.id).aging.d1_30, 60000);
    // thanh toán: không vượt công nợ, từng phần, ghi nhận audit, bất biến
    assert.equal((await t.acc.post('/api/ph/b2b/payments', { partner_id: A.id, amount: 70000 })).status, 400);
    assert.equal((await t.ph2.post('/api/ph/b2b/payments', { partner_id: A.id, amount: 1000 })).status, 403);
    const p1 = await t.acc.post('/api/ph/b2b/payments', { partner_id: A.id, amount: 20000, method: 'bank' });
    assert.equal(p1.data.outstanding, 40000); assert.equal(p1.data.overdue, 40000);
    assert.equal((await order(1)).status, 409, 'còn nợ quá hạn');
    assert.throws(() => t.db.run('UPDATE ph_b2b_payments SET amount = 1'), /append-only/);
    assert.equal((await t.acc.post('/api/ph/b2b/payments', { partner_id: A.id, amount: 40000 })).data.overdue, 0);
    const o3 = await order(10); assert.equal(o3.status, 200, 'hết nợ quá hạn thì đặt lại được');
    // giấy chứng nhận đối tác hết hạn: chặn đặt và duyệt
    t.db.run('UPDATE ph_partners SET license_expiry = ? WHERE id = ?', PAST, A.id);
    const ex = await order(1); assert.equal(ex.status, 409); assert.equal(ex.data.code, 'partner_license');
    assert.equal((await t.mgr2.post(`/api/ph/b2b/orders/${o3.data.id}/approve`)).status, 409);
    assert.equal((await A.c.get('/api/ph/portal/overview')).data.partner.license_valid, false);
    // thiếu bản sao giấy phép / địa chỉ theo giấy phép cũng chặn
    t.db.run('UPDATE ph_partners SET license_expiry = ?, license_copy_ref = NULL WHERE id = ?', FAR, A.id);
    assert.equal((await t.mgr2.post(`/api/ph/b2b/orders/${o3.data.id}/approve`)).status, 409);
    t.db.run("UPDATE ph_partners SET license_copy_ref = 'x.pdf' WHERE id = ?", A.id);
    assert.equal((await t.mgr2.post(`/api/ph/b2b/orders/${o3.data.id}/approve`)).status, 200);
    // đơn bị từ chối cần lý do; đối tác hủy đơn chờ duyệt
    const o4 = await order(1, 'cod');
    assert.equal((await t.mgr2.post(`/api/ph/b2b/orders/${o4.data.id}/reject`, {})).status, 400);
    assert.equal((await A.c.post(`/api/ph/portal/orders/${o4.data.id}/cancel`, { reason: 'đổi ý' })).status, 200);
    // đơn có KSĐB bị chặn khi đóng gói dù lọt vào đơn cũ
    const narc = t.db.get("SELECT id FROM drugs WHERE control_class = 'narcotic' LIMIT 1"); lot(t, narc.id, t.kho, 'NK', FAR, 5);
    t.db.run("UPDATE drugs SET control_class = 'special_control' WHERE id = ?", t.d2);
    t.db.run('INSERT INTO ph_b2b_order_items(order_id, drug_id, qty, list_price, unit_price, line_total) VALUES (?,?,?,?,?,?)', o3.data.id, t.d2, 1, 1000, 1000, 1000);
    lot(t, t.d2, t.kho, 'SC1', FAR, 5);
    assert.equal((await t.ph2.post(`/api/ph/b2b/orders/${o3.data.id}/pack`)).data.code, 'controlled');
  } finally { await t.stop(); }
});

test('hàng hoàn: nhận về đúng lô; dịch vụ ctx.services.pharmacy.returnDelivery; hàng lạnh/hỏng không nhập lại', async () => {
  const t = await setup();
  try {
    await setupB2B(t);
    const A = await newBuyer(t);
    lot(t, t.d1, t.kho, 'R-A', U.addMonths(U.today(), 9), 20); lot(t, t.d1, t.kho, 'R-B', FAR, 50);
    const o = (await A.c.post('/api/ph/portal/orders', { items: [{ drug_id: t.d1, qty: 30 }] })).data;
    await t.mgr2.post(`/api/ph/b2b/orders/${o.id}/approve`);
    const pk = (await t.ph2.post(`/api/ph/b2b/orders/${o.id}/pack`)).data;
    const qty = (no) => t.db.get('SELECT qty_on_hand AS q FROM ph_batches WHERE batch_no = ?', no).q;
    assert.equal(qty('R-A'), 0); assert.equal(qty('R-B'), 40);
    // chưa ở trạng thái hoàn thì không nhận
    assert.equal((await t.ph2.post(`/api/ph/delivery-returns/${pk.delivery_id}/receive`, {})).status, 409);
    t.db.run("UPDATE deliveries SET status = 'returned' WHERE id = ?", pk.delivery_id);
    const pend = (await t.ph2.get('/api/ph/delivery-returns/pending')).data;
    assert.equal(pend.length, 1); assert.deepEqual(pend[0].lines.map(l => [l.batch_no, l.qty]).sort(), [['R-A', 20], ['R-B', 10]]);
    assert.equal((await t.acc.get('/api/ph/delivery-returns/pending')).status, 403);
    assert.equal((await t.ph.post(`/api/ph/delivery-returns/${pk.delivery_id}/receive`, {})).status, 403, 'dược sĩ chi nhánh khác không nhận');
    // một lô hỏng thì chờ hủy, không cộng tồn
    const rc = await t.ph2.post(`/api/ph/delivery-returns/${pk.delivery_id}/receive`, { items: [{ batch_id: t.db.get("SELECT id FROM ph_batches WHERE batch_no = 'R-B'").id, condition: 'damaged' }] });
    assert.equal(rc.status, 200, JSON.stringify(rc.data));
    assert.equal(rc.data.restocked, 1); assert.equal(rc.data.pending_destroy, 1);
    assert.equal(qty('R-A'), 20, 'về đúng lô gốc'); assert.equal(qty('R-B'), 40);
    assert.equal((await t.ph2.post(`/api/ph/delivery-returns/${pk.delivery_id}/receive`, {})).status, 409, 'nhận một lần');
    assert.equal(t.db.get('SELECT status FROM ph_b2b_orders WHERE id = ?', o.id).status, 'returned');
    assert.equal((await A.c.get('/api/ph/portal/debt')).data.outstanding, 0, 'đơn hoàn không còn nợ');
    const item = t.db.get("SELECT id FROM ph_delivery_return_items WHERE disposition = 'pending_destroy'");
    assert.equal((await t.mgr2.post(`/api/ph/delivery-returns/items/${item.id}/destroy`, { note: 'hủy' })).status, 200);
    assert.equal(typeof t.app.ctx.services.pharmacy.returnDelivery, 'function');
    // thẻ kho có dòng delivery_return
    assert.ok(t.db.get("SELECT 1 AS x FROM ph_stock_ledger WHERE type = 'delivery_return'"));
  } finally { await t.stop(); }
});

test('đơn thuốc giao tận nơi: chỉ đơn đã ký, không KSĐB, đóng gói + niêm phong + deliveries, hoàn về kho', async () => {
  const t = await setup();
  try {
    const s = await t.sup(), para = t.drug('Paracetamol').id;
    await t.receive(s, [{ drug_id: para, batch_no: 'GT1', expiry_date: MID, qty: 100, unit_cost: 100 }]);
    const rx = t.rx([[para, 10]]);
    // chưa có dịch vụ rxDelivery
    const orig = t.app.ctx.services.rxDelivery; delete t.app.ctx.services.rxDelivery;
    assert.equal((await t.ph.get('/api/ph/rx-delivery/pending')).data.available, false);   // chưa có dịch vụ của module khám bệnh
    const req = { prescription_id: rx.rid, address: '12 Lê Lợi', phone: '0912345678', recipient_name: 'Người nhà' };
    t.app.ctx.services.rxDelivery = { listPending: () => [req], get: (id) => id === rx.rid ? req : null };
    const pend = (await t.ph.get('/api/ph/rx-delivery/pending')).data;
    assert.equal(pend.available, true); assert.equal(pend.items.length, 1);
    assert.equal((await t.rec.get('/api/ph/rx-delivery/pending')).status, 403);
    // chưa ký: encounter ở trạng thái nháp
    t.db.run("INSERT INTO clinical_encounters(visit_id, patient_id, doctor_id, status) SELECT visit_id, patient_id, doctor_id, 'draft' FROM prescriptions WHERE id = ?", rx.rid);
    const un = await t.ph.post(`/api/ph/rx-delivery/${rx.rid}/pack`, { cod_amount: 50000 });
    assert.equal(un.status, 409); assert.equal(un.data.code, 'unsigned');
    t.db.run("UPDATE clinical_encounters SET status = 'signed' WHERE visit_id = (SELECT visit_id FROM prescriptions WHERE id = ?)", rx.rid);
    // thiếu thông tin người nhận / SĐT sai / COD sai
    t.db.run('UPDATE patients SET phone = NULL, address = NULL WHERE id = ?', rx.pid);
    assert.equal((await t.ph.post(`/api/ph/rx-delivery/${rx.rid}/pack`, { recipient_phone: 'abc' })).status, 400);
    assert.equal((await t.ph.post(`/api/ph/rx-delivery/${rx.rid}/pack`, { cod_amount: -1 })).status, 400);
    assert.equal((await t.doc.post(`/api/ph/rx-delivery/${rx.rid}/pack`, {})).status, 403, 'chỉ dược sĩ đóng gói');
    // thuốc lạnh được gắn cờ
    t.db.run("INSERT INTO ph_drug_ext(drug_id, storage) VALUES (?, ?) ON CONFLICT(drug_id) DO UPDATE SET storage = excluded.storage", para, 'Bảo quản lạnh 2-8°C');
    const pk = await t.ph.post(`/api/ph/rx-delivery/${rx.rid}/pack`, { cod_amount: 50000, note: 'gọi trước' });
    assert.equal(pk.status, 200, JSON.stringify(pk.data));
    assert.equal(pk.data.requires_cold, true);
    const d = t.db.get('SELECT * FROM deliveries WHERE id = ?', pk.data.delivery_id);
    assert.deepEqual([d.source_type, d.source_id, d.patient_id, d.status, d.cod_amount, d.requires_cold, d.recipient_name], ['prescription', rx.rid, rx.pid, 'packed', 50000, 1, 'Người nhà']);
    assert.equal(d.seal_code, pk.data.seal_code); assert.ok(d.seal_code.length >= 8);
    assert.equal(d.address, '12 Lê Lợi');
    assert.equal(t.db.get('SELECT dispensed_qty AS q FROM prescription_items WHERE id = ?', rx.ids[0]).q, 10);
    assert.equal(batchOf(t, para, 'GT1').qty_on_hand, 90);
    assert.equal(t.db.get('SELECT status FROM prescriptions WHERE id = ?', rx.rid).status, 'dispensed');
    assert.equal((await t.ph.post(`/api/ph/rx-delivery/${rx.rid}/pack`, {})).status, 409, 'không đóng gói hai lần');
    assert.ok(t.db.get("SELECT 1 AS x FROM audit_log WHERE action = 'pack' AND entity = 'ph_rx_delivery'"));
    // đơn có thuốc bị chặn (kiểm soát đặc biệt / độc / phóng xạ): không đóng gói
    for (const cls of ['narcotic', 'toxic', 'radioactive']) {
      const dr = t.db.run("INSERT INTO drugs(code, name, active_ingredient, unit, control_class, sale_price) VALUES (?,?,?,?,?,1000)", 'K' + (++seq), 'Thuốc ' + cls, 'x', 'viên', cls).id;
      const rx2 = t.rx([[dr, 1]], { rx_type: 'narcotic' }), r2 = { prescription_id: rx2.rid, address: 'a', phone: '0912345678' };
      t.app.ctx.services.rxDelivery = { listPending: () => [r2], get: () => r2 };
      const x = await t.ph.post(`/api/ph/rx-delivery/${rx2.rid}/pack`, {});
      assert.equal(x.status, 409, cls); assert.equal(x.data.code, 'controlled');
    }
    // hoàn về kho: dịch vụ nhận, đơn thuốc về trạng thái chờ phát
    t.db.run("UPDATE deliveries SET status = 'returned' WHERE id = ?", d.id);
    const rcv = await t.ph.post(`/api/ph/delivery-returns/${d.id}/receive`, {});
    assert.equal(rcv.status, 200, JSON.stringify(rcv.data));
    assert.equal(rcv.data.restocked, 0, 'hàng lạnh chưa xác nhận chuỗi lạnh thì chờ hủy');
    assert.equal(batchOf(t, para, 'GT1').qty_on_hand, 90);
    assert.equal(t.db.get('SELECT status FROM prescriptions WHERE id = ?', rx.rid).status, 'issued');
    assert.equal(t.db.get('SELECT dispensed_qty AS q FROM prescription_items WHERE id = ?', rx.ids[0]).q, 0);
  } finally { await t.stop(); }
});

test('phạm vi khu vực phần pharmacy: điều chuyển chỉ cùng khu vực hoặc khu vực liên kết, không bắc cầu; báo cáo theo reports', async () => {
  const t = await setup();
  try {
    const s = await t.sup(), para = t.drug('Paracetamol').id;
    await t.receive(s, [{ drug_id: para, batch_no: 'SC1', expiry_date: FAR, qty: 100, unit_cost: 100 }]);
    const r2 = t.db.run("INSERT INTO regions(code, name) VALUES ('KV2','Khu vực 2')").id, r3 = t.db.run("INSERT INTO regions(code, name) VALUES ('KV3','Khu vực 3')").id;
    const b2 = t.db.run('INSERT INTO branches(code, name, region_id) VALUES (?,?,?)', 'K2' + seq, 'CN KV2', r2).id;
    const b3 = t.db.run('INSERT INTO branches(code, name, region_id) VALUES (?,?,?)', 'K3' + seq, 'CN KV3', r3).id;
    const same = t.db.run('INSERT INTO branches(code, name, region_id) VALUES (?,?,1)', 'K1b' + seq, 'CN KV1 thứ hai').id;
    const lotId = batchOf(t, para, 'SC1').id;
    const xfer = (to) => t.ph.post('/api/ph/transfers', { to_branch_id: to, items: [{ batch_id: lotId, qty: 1 }] });
    assert.equal((await xfer(same)).status, 200, 'cùng khu vực');
    assert.equal((await xfer(b2)).status, 403, 'khu vực khác, chưa liên kết');
    assert.equal((await t.mgr.get('/api/ph/stock?branch_id=' + b2)).status, 403, 'quản lý không xem tồn khu vực chưa liên kết');
    // liên kết 1-2 (kho thuốc) và 2-3 (kho thuốc): 1 chuyển được sang 2, không sang 3 (không bắc cầu)
    const l12 = t.db.run("INSERT INTO region_links(name, scopes) VALUES ('1-2', 'pharmacy')").id; t.db.run('INSERT INTO region_link_members VALUES (?,1), (?,?)', l12, l12, r2);
    const l23 = t.db.run("INSERT INTO region_links(name, scopes) VALUES ('2-3', 'pharmacy')").id; t.db.run('INSERT INTO region_link_members VALUES (?,?), (?,?)', l23, r2, l23, r3);
    assert.equal((await xfer(b2)).status, 200, 'khu vực liên kết');
    assert.equal((await xfer(b3)).status, 403, 'không bắc cầu 1-2-3');
    assert.equal((await t.mgr.get('/api/ph/stock?branch_id=' + b2)).status, 200);
    assert.equal((await t.mgr.get('/api/ph/stock?branch_id=' + b3)).status, 403);
    // liên kết chỉ phần 'patients' không cho điều chuyển kho
    t.db.run("UPDATE region_links SET scopes = 'patients' WHERE id = ?", l12);
    assert.equal((await xfer(b2)).status, 403, 'liên kết không có phần kho thuốc');
    assert.equal((await t.mgr.get('/api/ph/stock?branch_id=' + b2)).status, 403);
    // danh sách phiếu đang vận chuyển lọc theo phạm vi
    t.db.run("UPDATE region_links SET scopes = 'pharmacy' WHERE id = ?", l12);
    const mine = (await t.mgr.get('/api/ph/transfers/in-transit')).data;
    assert.ok(mine.every(x => [1, same, b2].includes(x.to_branch_id) || [1, same, b2].includes(x.from_branch_id)));
    // báo cáo gộp theo phần reports: pharmacy-only không đủ
    const per = `from=${U.addDays(U.today(), -1)}&to=${U.addDays(U.today(), 1)}`;
    const ids = async () => (await t.mgr.get('/api/ph/reports/consolidated?' + per)).data.rows.map(x => x.branch_id);
    assert.ok(!(await ids()).includes(b2), 'phần kho thuốc không cho xem báo cáo gộp');
    t.db.run("UPDATE region_links SET scopes = 'pharmacy,reports' WHERE id = ?", l12);
    const got = await ids(); assert.ok(got.includes(b2)); assert.ok(!got.includes(b3));
    const csv = await t.mgr.get('/api/ph/reports/consolidated?format=csv&' + per); assert.equal(csv.status, 200); assert.ok(String(csv.data).includes('Doanh thu bán buôn'));
    assert.equal((await t.mgr.get('/api/ph/reports/inventory-value')).data.rows.some(x => x.branch_id === b3), false);
    assert.equal((await t.rec.get('/api/ph/reports/consolidated?' + per)).status, 403);
  } finally { await t.stop(); }
});

test('KT-24 bảo hiểm: tách phần BH/tự trả, hạn mức, hồ sơ theo kỳ, từ chối + gửi lại, công nợ phải thu', async () => {
  const t = await setup();
  try {
    const ins = (await t.mgr.post('/api/ph/partners', { name: 'Bảo Việt', types: ['insurance'] })).data.id;
    const plan = await t.acc.post('/api/ph/insurance/plans', { partner_id: ins, name: 'Gói vàng', insurer_pct: 80, limit_amount: 250000, coverage: { services: ['exam', 'lab'], drugs: true } });
    assert.equal(plan.status, 200, JSON.stringify(plan.data));
    assert.equal((await t.acc.post('/api/ph/insurance/plans', { partner_id: ins, name: 'x', insurer_pct: 120 })).status, 400);
    assert.equal((await t.rec.post('/api/ph/insurance/plans', { partner_id: ins, name: 'x', insurer_pct: 50 })).status, 403);
    const mk = (cat, price) => {
      const n = ++seq, pid = t.db.run('INSERT INTO patients(code, full_name) VALUES (?,?)', 'BH' + n, 'BN BH ' + n).id;
      const vid = t.db.run('INSERT INTO visits(code, patient_id, branch_id) VALUES (?,?,1)', 'LKB' + n, pid).id;
      const sid = t.db.run('INSERT INTO services(code, name, category, price) VALUES (?,?,?,?)', 'DV' + n, 'Dịch vụ ' + n, cat, price).id;
      t.db.run('INSERT INTO visit_services(visit_id, service_id, quantity, unit_price) VALUES (?,?,1,?)', vid, sid, price);
      return { pid, vid };
    };
    const pol = async (pid, no) => (await t.acc.post('/api/ph/insurance/policies', { patient_id: pid, plan_id: plan.data.id, policy_no: no, valid_from: U.addDays(U.today(), -30), valid_to: U.addDays(U.today(), 300) })).data.id;
    const a = mk('exam', 200000), b = mk('imaging', 100000);
    t.db.run("INSERT INTO visit_services(visit_id, service_id, quantity, unit_price) VALUES (?,?,1,?)", a.vid, t.db.run("INSERT INTO services(code,name,category,price) VALUES ('IMG1','Siêu âm','imaging',100000)").id, 100000);
    const pa = await pol(a.pid, 'HD-A');
    const c = (await t.acc.post('/api/ph/insurance/calc', { visit_id: a.vid, policy_id: pa })).data;
    // khám 200k được chi trả 80% = 160k; siêu âm không thuộc danh mục -> tự trả; hạn mức 250k chưa chạm
    assert.equal(c.total, 300000); assert.equal(c.insurer_amount, 160000); assert.equal(c.patient_amount, 140000);
    assert.equal(c.insurer_amount + c.patient_amount, c.total);
    assert.equal((await t.acc.post('/api/ph/insurance/calc', { visit_id: b.vid, policy_id: pa })).status, 409, 'hợp đồng không thuộc bệnh nhân');
    const l1 = await t.acc.post('/api/ph/insurance/lines', { visit_id: a.vid, policy_id: pa });
    assert.equal(l1.status, 200);
    assert.equal((await t.acc.post('/api/ph/insurance/lines', { visit_id: a.vid, policy_id: pa })).status, 409, 'một lượt khám một lần');
    // hạn mức: bệnh nhân thứ hai cùng một hợp đồng bảo hiểm gia đình không có; dùng bệnh nhân A với lượt khám khác để chạm trần
    const a2 = mk('exam', 200000); t.db.run('UPDATE visits SET patient_id = ? WHERE id = ?', a.pid, a2.vid);
    const c2 = (await t.acc.post('/api/ph/insurance/calc', { visit_id: a2.vid, policy_id: pa })).data;
    assert.equal(c2.insurer_amount, 90000, 'hạn mức còn 250k - 160k'); assert.equal(c2.limit.capped, true); assert.equal(c2.patient_amount, 110000);
    await t.acc.post('/api/ph/insurance/lines', { visit_id: a2.vid, policy_id: pa });
    // hồ sơ theo kỳ
    const per = { partner_id: ins, from: U.addDays(U.today(), -2), to: U.addDays(U.today(), 2) };
    const cl = (await t.acc.post('/api/ph/insurance/claims', per)).data;
    assert.equal(cl.total_requested, 250000); assert.equal(cl.lines, 2);
    assert.equal((await t.acc.post('/api/ph/insurance/claims', per)).status, 409, 'dòng đã vào hồ sơ');
    assert.equal((await t.acc.get('/api/ph/insurance/receivable')).data.receivable, 0, 'hồ sơ nháp chưa tính phải thu');
    assert.equal((await t.acc.post(`/api/ph/insurance/claims/${cl.id}/send`)).status, 200);
    assert.equal((await t.acc.get('/api/ph/insurance/receivable')).data.receivable, 250000);
    assert.equal((await t.acc.post(`/api/ph/insurance/claims/${cl.id}/decide`, { decision: 'rejected' })).status, 400, 'từ chối cần lý do');
    assert.equal((await t.acc.post(`/api/ph/insurance/claims/${cl.id}/decide`, { decision: 'rejected', reason: 'Thiếu giấy ra viện' })).status, 200);
    assert.equal((await t.acc.get('/api/ph/insurance/receivable')).data.receivable, 0, 'hồ sơ bị từ chối không còn là phải thu');
    const re = (await t.acc.post(`/api/ph/insurance/claims/${cl.id}/resubmit`)).data;
    await t.acc.post(`/api/ph/insurance/claims/${re.id}/send`);
    assert.equal((await t.acc.post(`/api/ph/insurance/claims/${re.id}/decide`, { decision: 'approved', total_approved: 240000 })).status, 200);
    let rv = (await t.acc.get('/api/ph/insurance/receivable')).data;
    assert.equal(rv.receivable, 240000);
    const sum = (await t.acc.get('/api/ph/insurance/claims')).data.filter(x => ['sent', 'approved'].includes(x.status)).reduce((s, x) => s + (x.status === 'approved' ? x.total_approved : x.total_requested), 0);
    assert.equal(rv.receivable, sum, 'khớp tổng hồ sơ chưa thanh toán');
    const csv = await t.acc.get(`/api/ph/insurance/claims/${re.id}/export`); assert.equal(csv.status, 200); assert.ok(String(csv.data).includes('HD-A'));
    assert.equal((await t.acc.post(`/api/ph/insurance/claims/${re.id}/pay`)).data.paid_amount, 240000);
    rv = (await t.acc.get('/api/ph/insurance/receivable')).data; assert.equal(rv.receivable, 0);
    assert.equal(rv.rows[0].paid, 240000);
    assert.equal(typeof t.app.ctx.services.insurance.split, 'function');
  } finally { await t.stop(); }
});

test('KT-25 xét nghiệm gửi ngoài + KT-26 chuyển tuyến', async () => {
  const t = await setup();
  try {
    const tech = await t.login('technician'), lab = (await t.mgr.post('/api/ph/partners', { name: 'PXN Hòa Hảo', types: ['lab'] })).data.id;
    const hosp = (await t.mgr.post('/api/ph/partners', { name: 'BV Chợ Rẫy', types: ['hospital'] })).data.id;
    const tt = (await t.acc.post('/api/ph/lab/tests', { partner_id: lab, code: 'CBC', name: 'Công thức máu', cost_price: 40000, sale_price: 90000, turnaround_hours: 24 })).data.id;
    const tt2 = (await t.acc.post('/api/ph/lab/tests', { partner_id: lab, code: 'GLU', name: 'Đường huyết', cost_price: 20000, sale_price: 50000, turnaround_hours: 48 })).data.id;
    assert.equal((await t.acc.post('/api/ph/lab/tests', { partner_id: hosp, code: 'X', name: 'x' })).status, 400, 'đối tác không phải phòng xét nghiệm');
    const n = ++seq, pid = t.db.run('INSERT INTO patients(code, full_name, branch_id) VALUES (?,?,1)', 'XN' + n, 'BN XN').id;
    const body = { patient_id: pid, partner_id: lab, test_ids: [tt, tt2], sample_condition: 'Đạt', consent: true, doctor_id: t.doc.userId };
    assert.equal((await tech.post('/api/ph/lab/orders', { ...body, consent: false })).status, 400);
    assert.equal((await tech.post('/api/ph/lab/orders', { ...body, sample_condition: '' })).status, 400);
    assert.equal((await t.rec.post('/api/ph/lab/orders', body)).status, 403);
    const o = (await tech.post('/api/ph/lab/orders', body)).data;
    assert.equal(o.cost_total, 60000); assert.equal(o.price_total, 140000);
    assert.match(o.sample_code, /^MX/);
    const o2 = (await tech.post('/api/ph/lab/orders', body)).data; assert.notEqual(o2.sample_code, o.sample_code, 'mã mẫu duy nhất');
    const detail = (await tech.get('/api/ph/lab/orders/' + o.id)).data;
    assert.equal(detail.collected_by, tech.userId); assert.ok(detail.collected_at);
    assert.equal((await tech.post(`/api/ph/lab/orders/${o.id}/result`, { result_text: 'x' })).status, 409, 'chưa gửi mẫu');
    await tech.post(`/api/ph/lab/orders/${o.id}/send`); await tech.post(`/api/ph/lab/orders/${o2.id}/send`);
    // quá thời gian cam kết
    t.db.run("UPDATE ph_lab_orders SET due_at = '2000-01-01T00:00' WHERE id = ?", o2.id);
    assert.deepEqual((await tech.get('/api/ph/lab/overdue')).data.map(x => x.id), [o2.id]);
    // kết quả: không nhận patient_id từ người gọi, gắn đúng bệnh nhân, báo bác sĩ
    assert.equal((await tech.post(`/api/ph/lab/orders/${o.id}/result`, {})).status, 400);
    assert.equal((await tech.post(`/api/ph/lab/orders/${o.id}/result`, { file_data: 'data:text/html;base64,AAAA' })).status, 400);
    const rs = await tech.post(`/api/ph/lab/orders/${o.id}/result`, { result_text: 'Hb 13', patient_id: 9999, file_data: 'data:application/pdf;base64,JVBERi0xLg==', file_name: 'kq.pdf' });
    assert.equal(rs.status, 200, JSON.stringify(rs.data)); assert.equal(rs.data.patient_id, pid);
    assert.equal((await t.doc.get('/api/ph/notifications')).status, 403, 'thông báo kho chỉ cho dược sĩ/quản lý');
    assert.ok(t.db.get("SELECT 1 AS x FROM ph_notifications WHERE user_id = ? AND kind = 'lab_result'", t.doc.userId));
    assert.equal((await tech.get(`/api/ph/lab/orders/${o.id}/file`)).status, 200);
    // Đợt 9 (KT-25): kết quả (chữ + tệp) lưu bản mã, đọc qua tầng CSDL tự giải mã
    const rawLab = t.db.raw.prepare('SELECT result_text, result_file FROM ph_lab_orders WHERE id = ?').get(o.id);
    assert.ok(rawLab.result_text.startsWith('enc1:') && rawLab.result_file.startsWith('enc1:'), 'kết quả xét nghiệm gửi ngoài phải mã hóa');
    assert.ok(!rawLab.result_text.includes('Hb 13') && !rawLab.result_file.includes('JVBERi0'));
    assert.equal(t.db.get('SELECT result_text FROM ph_lab_orders WHERE id = ?', o.id).result_text, 'Hb 13');
    assert.equal((await t.app.ctx.services.labResults.forPatient({ user: { branch_id: 1, roles: ['doctor'] }, scope: { has: () => true }, fail: (s, m) => { throw new Error(m); } }, pid)).length, 1);
    // đối chiếu chi phí khớp tổng; mẫu hủy bị loại
    const o3 = (await tech.post('/api/ph/lab/orders', body)).data; await tech.post(`/api/ph/lab/orders/${o3.id}/send`);
    assert.equal((await tech.post(`/api/ph/lab/orders/${o3.id}/cancel`, { reason: 'mẫu hỏng' })).status, 200);
    const rec = (await t.acc.get(`/api/ph/lab/reconcile?partner_id=${lab}&from=${U.addDays(U.today(), -1)}&to=${U.addDays(U.today(), 1)}`)).data;
    assert.equal(rec.samples, 2); assert.equal(rec.total_cost, 120000); assert.equal(rec.matches, true);

    // ---- chuyển tuyến
    const ref = { patient_id: pid, partner_id: hosp, diagnosis: 'Viêm ruột thừa cấp', reason: 'Cần phẫu thuật', consent: true };
    assert.equal((await t.doc.post('/api/ph/referrals', { ...ref, diagnosis: '' })).status, 400);
    assert.equal((await t.doc.post('/api/ph/referrals', { ...ref, reason: ' ' })).status, 400);
    assert.equal((await t.doc.post('/api/ph/referrals', { ...ref, consent: false })).status, 400);
    assert.equal((await t.doc.post('/api/ph/referrals', { ...ref, partner_id: lab })).status, 400, 'đích phải là bệnh viện');
    assert.equal((await t.acc.post('/api/ph/referrals', ref)).status, 403);
    const rf = (await t.doc.post('/api/ph/referrals', ref)).data;
    assert.match(rf.code, /^CT/);
    const pr = await t.doc.get(`/api/ph/referrals/${rf.id}/print`);
    assert.equal(pr.status, 200); assert.ok(String(pr.data).includes('GIẤY CHUYỂN TUYẾN') && String(pr.data).includes('Viêm ruột thừa cấp') && String(pr.data).includes('BN XN'));
    assert.equal((await t.doc.get('/api/ph/referrals?patient_id=' + pid)).data.length, 1);
    assert.equal((await t.rec.post(`/api/ph/referrals/${rf.id}/feedback`, { feedback: 'Đã mổ, ra viện' })).status, 200);
    assert.equal((await t.doc.get('/api/ph/referrals/' + rf.id)).data.feedback, 'Đã mổ, ra viện');
    const st = (await t.mgr.get('/api/ph/referrals/stats')).data;
    assert.equal(st.total, 1); assert.equal(st.by_partner[0].partner_name, 'BV Chợ Rẫy');
    // phạm vi: bệnh nhân khu vực khác không có liên kết bị chặn
    const r2 = t.db.run("INSERT INTO regions(code, name) VALUES ('KVX','x')").id, bx = t.db.run('INSERT INTO branches(code, name, region_id) VALUES (?,?,?)', 'KX' + seq, 'x', r2).id;
    const px = t.db.run('INSERT INTO patients(code, full_name, branch_id) VALUES (?,?,?)', 'PX' + seq, 'BN KV2', bx).id;
    assert.equal((await t.doc.post('/api/ph/referrals', { ...ref, patient_id: px })).status, 403);
    assert.equal((await tech.post('/api/ph/lab/orders', { ...body, patient_id: px })).status, 403);
  } finally { await t.stop(); }
});

test('KT-27 hoa hồng: quy tắc theo hợp đồng hiệu lực tại ngày giao dịch, loại hủy/hoàn, bậc, đối soát bất biến, điều chỉnh kỳ sau', async () => {
  const t = await setup();
  try {
    const lab = (await t.mgr.post('/api/ph/partners', { name: 'PXN HH', types: ['lab', 'hospital'] })).data.id;
    const pid = t.db.run('INSERT INTO patients(code, full_name, branch_id) VALUES (?,?,1)', 'HH' + (++seq), 'BN HH').id;
    const sample = (price, date, status = 'sent') => t.db.run(`INSERT INTO ph_lab_orders(sample_code, patient_id, partner_id, branch_id, collected_by, collected_at, status, cost_total, price_total, consent_at, due_at)
      VALUES (?,?,?,1,1,?,?,0,?,'x','2999-01-01T00:00')`, 'MXT' + (++seq), pid, lab, date + 'T09:00', status, price).id;
    const D = (n) => U.addDays(U.today(), n);
    const c1 = (await t.mgr.post('/api/ph/contracts', { contract_no: 'HD-HH-' + seq, partner_id: lab, start_date: D(-60), end_date: D(-31), scope: 'lab', commission_pct: 0 })).data.id;
    const c2 = (await t.mgr.post('/api/ph/contracts', { contract_no: 'HD-HH-B' + seq, partner_id: lab, start_date: D(-30), end_date: D(60), scope: 'lab', commission_pct: 3 })).data.id;
    assert.equal((await t.rec.post('/api/ph/commission/rules', { contract_id: c2, kind: 'percent', value: 5 })).status, 403);
    assert.equal((await t.acc.post('/api/ph/commission/rules', { contract_id: c2, service_type: 'lab', kind: 'percent', value: 120 })).status, 400);
    const ru = (await t.acc.post('/api/ph/commission/rules', { contract_id: c2, service_type: 'lab', kind: 'percent', value: 10, direction: 'pay' })).data.id;
    assert.ok(ru);
    const s1 = sample(1000000, D(-10)), s2 = sample(500000, D(-5)), sx = sample(900000, D(-4), 'cancelled'), sold = sample(200000, D(-45));   // sold: hợp đồng c1 hết hạn, không có quy tắc
    const per = { partner_id: lab, from: D(-50), to: D(-1) };
    assert.equal((await t.acc.post('/api/ph/commission/statements', { ...per, partner_id: 99999 })).status, 404);
    const st = (await t.acc.post('/api/ph/commission/statements', per)).data;
    assert.equal(st.lines, 2, 'bỏ mẫu hủy và giao dịch không có quy tắc');
    assert.equal(st.total_pay, 150000); assert.equal(st.net, 150000);
    assert.equal(st.skipped.length, 1); assert.match(st.skipped[0].reason, /quy tắc/);
    assert.equal((await t.acc.post('/api/ph/commission/statements', per)).status, 409, 'đang có bản nháp');
    const det = (await t.acc.get('/api/ph/commission/statements/' + st.id)).data;
    assert.equal(det.lines.reduce((s, l) => s + l.amount, 0), det.total_pay, 'tổng khớp từng dòng');
    // chốt cần đối tác xác nhận
    assert.equal((await t.acc.post(`/api/ph/commission/statements/${st.id}/confirm`)).status, 409);
    await t.acc.post(`/api/ph/commission/statements/${st.id}/partner-ack`, { name: 'Đại diện PXN' });
    assert.equal((await t.acc.post(`/api/ph/commission/statements/${st.id}/confirm`)).data.payable, 150000);
    // bất biến: không sửa/xóa dòng, không sửa bảng đã chốt, không hủy nháp
    assert.throws(() => t.db.run('UPDATE ph_comm_lines SET amount = 1 WHERE statement_id = ?', st.id), /immutable/);
    assert.throws(() => t.db.run('DELETE FROM ph_comm_lines WHERE statement_id = ?', st.id), /closed/);
    assert.throws(() => t.db.run('UPDATE ph_comm_statements SET net = 1 WHERE id = ?', st.id), /closed/);
    assert.equal((await t.acc.post(`/api/ph/commission/statements/${st.id}/discard`)).status, 409);
    // giao dịch đã đối soát không tính lại; mẫu hủy sau khi chốt -> điều chỉnh sang kỳ sau
    sample(100000, D(-3));
    const adj = (await t.acc.post('/api/ph/commission/adjustments', { partner_id: lab, amount: -50000, reason: 'Mẫu MXT hủy sau khi chốt kỳ' })).data;
    assert.ok(adj.id);
    assert.equal((await t.acc.post('/api/ph/commission/adjustments', { partner_id: lab, amount: 0, reason: 'xxx' })).status, 400);
    const st2 = (await t.acc.post('/api/ph/commission/statements', { partner_id: lab, from: D(-50), to: D(0) })).data;
    assert.equal(st2.lines, 1); assert.equal(st2.adjustments, 1); assert.equal(st2.net, 10000 - 50000, 'giao dịch mới + điều chỉnh âm; không tính lại giao dịch đã chốt');
    // bậc doanh số + chiều thu (đối tác trả phòng khám) với loại chuyển tuyến? dùng lab tiered ở kỳ khác
    await t.acc.post(`/api/ph/commission/statements/${st2.id}/discard`);
    assert.equal(t.db.get('SELECT statement_id AS s FROM ph_comm_adjust WHERE id = ?', adj.id).s, null, 'hủy nháp trả điều chỉnh về hàng chờ');
    await t.acc.post(`/api/ph/commission/rules/${ru}/deactivate`);
    assert.ok((await t.acc.post('/api/ph/commission/rules', { contract_id: c2, service_type: 'lab', kind: 'tiered', tiers: [{ from: 0, rate: 5 }, { from: 100000, rate: 20 }], direction: 'receive' })).data.id);
    const st3 = (await t.acc.post('/api/ph/commission/statements', { partner_id: lab, from: D(-50), to: D(0) })).data;
    assert.equal(st3.total_receive, 20000, 'doanh số kỳ 100.000 đạt bậc 20%, chiều đối tác trả');
    assert.equal(st3.total_pay, -50000, 'điều chỉnh chiều trả');
    assert.equal(st3.net, -50000 - 20000);
    await t.acc.post(`/api/ph/commission/statements/${st3.id}/partner-ack`, { name: 'x' }); await t.acc.post(`/api/ph/commission/statements/${st3.id}/confirm`);
    const bal = (await t.acc.get('/api/ph/commission/balances')).data;
    assert.equal(bal.payable, 150000); assert.equal(bal.receivable, 70000);
    assert.equal((await t.acc.post(`/api/ph/commission/statements/${st.id}/pay`, { method: 'bank' })).data.status, 'paid');
    assert.equal((await t.acc.get('/api/ph/commission/balances')).data.payable, 0);
    assert.ok(t.db.get("SELECT 1 AS x FROM audit_log WHERE entity = 'ph_comm_rule' AND action = 'create'"));
  } finally { await t.stop(); }
});

test('KT-28/29: báo cáo kho & đối tác, tra cứu nhật ký theo người/đối tượng/thời gian, phân quyền', async () => {
  const t = await setup();
  try {
    const s = await t.sup(), para = t.drug('Paracetamol').id;
    await t.receive(s, [{ drug_id: para, batch_no: 'RP1', expiry_date: FAR, qty: 40, unit_cost: 100 }]);
    const per = `from=${U.addDays(U.today(), -1)}&to=${U.addDays(U.today(), 1)}`;
    const iv = (await t.mgr.get('/api/ph/reports/inventory-value')).data;
    assert.equal(iv.rows.find(x => x.branch_id === 1).value >= 4000, true);
    const mv = (await t.mgr.get('/api/ph/reports/movers?' + per)).data;
    assert.ok(mv.slow.some(x => x.drug_id === para), 'thuốc có tồn nhưng không xuất là tồn chậm');
    assert.equal((await t.mgr.get('/api/ph/reports/partners?' + per)).status, 200);
    assert.equal((await t.rec.get('/api/ph/reports/partners?' + per)).status, 403);
    assert.equal((await t.mgr.get('/api/ph/reports/movers')).status, 400);
    // nhật ký
    await t.ph.post('/api/ph/batches/' + batchOf(t, para, 'RP1').id + '/lock', { reason: 'nghi ngờ chất lượng' });
    const all = (await t.mgr.get('/api/ph/audit?entity=ph_batch')).data;
    assert.ok(all.some(x => x.action === 'lock' && x.entity_id === String(batchOf(t, para, 'RP1').id)));
    assert.equal((await t.mgr.get(`/api/ph/audit?user_id=${t.ph.userId}`)).data.every(x => x.user_id === t.ph.userId), true);
    assert.equal((await t.mgr.get('/api/ph/audit?from=2999-01-01')).data.length, 0);
    assert.ok((await t.mgr.get('/api/ph/audit')).data.every(x => /^ph_|^prescription$|^drugs?$/.test(x.entity)));
    assert.equal((await t.ph.get('/api/ph/audit')).status, 403);
    assert.equal((await t.acc.get('/api/ph/audit')).status, 403);
    assert.throws(() => t.db.run('DELETE FROM audit_log'), /append-only/);
  } finally { await t.stop(); }
});
