// DS (Đợt 4): module m_ds (mã vạch hộp thuốc, hàng chờ phát có nhận diện, nhật ký quét kiểm) và nguồn tin đẩy modules/push/sources/ds.js.
const test = require('node:test');
const assert = require('node:assert');
const { start } = require('./helper');
const U = require('../modules/pharmacy/util');
const sources = require('../modules/push/sources/ds.js');

const FAR = U.addMonths(U.today(), 24), SOON = U.addDays(U.today(), 40), PAST = U.addDays(U.today(), -10);
let seq = 0;

// EAN-13 hợp lệ từ 12 chữ số đầu
const ean13 = (body) => { let s = 0; for (let i = 0; i < 12; i++) s += Number(body[i]) * (i % 2 ? 3 : 1); return body + ((10 - (s % 10)) % 10); };

async function setup() {
  const t = await start();
  t.ph = await t.login('pharmacist');
  t.db.run('UPDATE users SET practice_license_no = ? WHERE id = ?', 'CCHN-DS-1', t.ph.userId);
  t.mgr = await t.login('manager');
  t.doc = await t.login('doctor');
  t.rec = await t.login('receptionist');
  t.nurse = await t.login('nurse');
  t.drug = (name) => t.db.get('SELECT * FROM drugs WHERE name LIKE ?', name + '%');
  t.batch = (drug_id, no, expiry, qty, branch = 1, status = 'ok') => t.db.run('INSERT INTO ph_batches(drug_id, branch_id, batch_no, expiry_date, qty_on_hand, unit_cost, status) VALUES (?,?,?,?,?,?,?)', drug_id, branch, no, expiry, qty, 100, status).id;
  t.rx = (items, { rx_type = 'normal', branch = 1, dob = '1985-06-20' } = {}) => {
    const n = ++seq;
    const pid = t.db.run('INSERT INTO patients(code, full_name, dob, gender) VALUES (?,?,?,?)', 'BNDS' + n, 'Bệnh nhân DS ' + n, dob, 'female').id;
    const vid = t.db.run('INSERT INTO visits(code, patient_id, branch_id) VALUES (?,?,?)', 'LKDS' + n, pid, branch).id;
    const rid = t.db.run('INSERT INTO prescriptions(code, visit_id, patient_id, doctor_id, rx_type) VALUES (?,?,?,?,?)', 'DTDS' + n, vid, pid, t.doc.userId, rx_type).id;
    const ids = items.map(([drug_id, quantity]) => t.db.run('INSERT INTO prescription_items(prescription_id, drug_id, quantity) VALUES (?,?,?)', rid, drug_id, quantity).id);
    return { rid, ids, pid, vid };
  };
  return t;
}

test('DS: gán/tra mã vạch: quyền, trùng mã, cùng GTIN, mã cũ của danh mục, lô FEFO + trạng thái', async () => {
  const t = await setup();
  try {
    const para = t.drug('Paracetamol').id, amox = t.drug('Amoxicillin').id;
    const code = ean13('893456789012');
    // quyền
    for (const c of [t.doc, t.rec, t.nurse]) {
      assert.equal((await c.get('/api/m/ds/barcodes/' + code)).status, 403);
      assert.equal((await c.post('/api/m/ds/barcodes', { code, drug_id: para })).status, 403);
    }
    // đầu vào sai
    assert.equal((await t.ph.post('/api/m/ds/barcodes', { code: 'a b', drug_id: para })).status, 400);
    assert.equal((await t.ph.post('/api/m/ds/barcodes', { code: '12', drug_id: para })).status, 400);
    assert.equal((await t.ph.post('/api/m/ds/barcodes', { code, drug_id: 'x' })).status, 400);
    assert.equal((await t.ph.post('/api/m/ds/barcodes', { code, drug_id: 999999 })).status, 404);
    assert.equal((await t.ph.get('/api/m/ds/barcodes/ab')).status, 400);
    // chưa gán -> 404
    assert.equal((await t.ph.get('/api/m/ds/barcodes/' + code)).status, 404);
    // gán
    const ok = await t.ph.post('/api/m/ds/barcodes', { code, drug_id: para });
    assert.equal(ok.status, 200);
    assert.equal((await t.ph.post('/api/m/ds/barcodes', { code, drug_id: para })).status, 409, 'trùng mã, cùng thuốc');
    assert.equal((await t.ph.post('/api/m/ds/barcodes', { code, drug_id: amox })).status, 409, 'trùng mã, thuốc khác');
    assert.equal((await t.ph.post('/api/m/ds/barcodes', { code: '0' + code, drug_id: amox })).status, 409, 'cùng GTIN-14 viết khác');
    // nhiều mã -> một thuốc
    const code2 = ean13('893456789013');
    assert.equal((await t.mgr.post('/api/m/ds/barcodes', { code: code2, drug_id: para })).status, 200);
    // lô: FEFO, hết hạn, khóa
    t.batch(para, 'L-SOON', SOON, 10); t.batch(para, 'L-FAR', FAR, 20); t.batch(para, 'L-OLD', PAST, 5); t.batch(para, 'L-LOCK', FAR, 7, 1, 'locked'); t.batch(para, 'L-ZERO', FAR, 0);
    const g = await t.ph.get('/api/m/ds/barcodes/' + encodeURIComponent('0' + code));   // tra bằng GTIN-14
    assert.equal(g.status, 200);
    assert.equal(g.data.drug.id, para);
    assert.equal(g.data.source, 'assigned');
    assert.deepEqual(g.data.batches.map(b => b.batch_no), ['L-OLD', 'L-SOON', 'L-FAR', 'L-LOCK'], 'lô hết 0 tồn không hiện; xếp theo hạn');
    assert.deepEqual(g.data.batches.map(b => b.state), ['expired', 'ok', 'ok', 'locked']);
    assert.equal(g.data.in_stock, 30, 'chỉ tính lô bán được');
    assert.ok(!('password_hash' in g.data.drug));
    // mã cũ của danh mục (ph_drug_ext.barcode): vẫn tra được
    const old = ean13('893000000001');
    t.db.run('INSERT INTO ph_drug_ext(drug_id, barcode) VALUES (?,?) ON CONFLICT(drug_id) DO UPDATE SET barcode = excluded.barcode', amox, old);
    const o = await t.ph.get('/api/m/ds/barcodes/' + old);
    assert.equal(o.status, 200); assert.equal(o.data.drug.id, amox); assert.equal(o.data.source, 'catalog');
    assert.equal((await t.ph.post('/api/m/ds/barcodes', { code: old, drug_id: para })).status, 409, 'mã cũ của danh mục cũng chặn gán trùng');
    // chi tiết thuốc
    const dd = await t.ph.get('/api/m/ds/drugs/' + para);
    assert.equal(dd.status, 200); assert.equal(dd.data.barcodes.length, 2);
    assert.equal((await t.ph.get('/api/m/ds/drugs/999999')).status, 404);
    // xóa: chỉ quản lý
    assert.equal((await t.ph.post(`/api/m/ds/barcodes/${ok.data.id}/delete`, {})).status, 403);
    assert.equal((await t.mgr.post(`/api/m/ds/barcodes/${ok.data.id}/delete`, {})).status, 200);
    assert.equal((await t.mgr.post(`/api/m/ds/barcodes/${ok.data.id}/delete`, {})).status, 404);
    assert.equal((await t.ph.get('/api/m/ds/barcodes/' + code)).status, 404);
    // audit
    const acts = t.db.all("SELECT action FROM audit_log WHERE entity = 'ph_drug_barcode'").map(a => a.action);
    assert.ok(acts.includes('create') && acts.includes('delete'));
    // không có menu
    assert.ok(!(await t.ph.get('/api/me')).data.menu.some(m => /m_ds|ds_/.test(m.key)));
  } finally { await t.stop(); }
});

test('DS: phạm vi chi nhánh (tra mã, hàng chờ, đơn, nhật ký quét kiểm)', async () => {
  const t = await setup();
  try {
    t.db.run("INSERT INTO regions(id, code, name) VALUES (2, 'KV2', 'Khu vực 2')");
    t.db.run("INSERT INTO branches(id, code, name, region_id) VALUES (2, 'CN02', 'Chi nhánh 2', 2)");
    const para = t.drug('Paracetamol').id;
    t.batch(para, 'B1-LOT', FAR, 10, 1); t.batch(para, 'B2-LOT', FAR, 99, 2);
    const code = ean13('893456789020');
    await t.ph.post('/api/m/ds/barcodes', { code, drug_id: para });
    // tồn chỉ của chi nhánh mình; chi nhánh khác ngoài khu vực -> 403
    assert.deepEqual((await t.ph.get('/api/m/ds/barcodes/' + code)).data.batches.map(b => b.batch_no), ['B1-LOT']);
    assert.equal((await t.ph.get(`/api/m/ds/barcodes/${code}?branch_id=2`)).status, 403, 'dược sĩ không chọn chi nhánh khác');
    assert.equal((await t.mgr.get(`/api/m/ds/barcodes/${code}?branch_id=2`)).status, 403, 'quản lý: chi nhánh ngoài phạm vi khu vực');
    assert.equal((await t.mgr.get('/api/m/ds/queue?branch_id=2')).status, 403);
    // đơn của chi nhánh 2
    const r1 = t.rx([[para, 3]], { branch: 1 }), r2 = t.rx([[para, 3]], { branch: 2 });
    const q = await t.ph.get('/api/m/ds/queue');
    assert.deepEqual(q.data.map(x => x.id), [r1.rid], 'hàng chờ chỉ có đơn chi nhánh mình');
    assert.equal((await t.ph.get('/api/m/ds/rx/' + r2.rid)).status, 403);
    assert.equal((await t.ph.get('/api/m/ds/rx/' + r1.rid)).status, 200);
    assert.equal((await t.ph.get('/api/m/ds/rx/999999')).status, 404);
    assert.equal((await t.ph.post('/api/m/ds/scan-checks', { prescription_id: r2.rid, lines_total: 1, lines_ok: 1 })).status, 403);
    assert.equal((await t.ph.get('/api/m/ds/scan-checks?prescription_id=' + r2.rid)).status, 403);
    // nhận diện: chỉ bệnh nhân có đơn trong phạm vi
    const id = await t.ph.get(`/api/m/ds/ident?ids=${r1.pid},${r2.pid}`);
    assert.deepEqual(Object.keys(id.data), [String(r1.pid)]);
    assert.equal(id.data[r1.pid].dob, '1985-06-20');
    for (const c of [t.doc, t.rec, t.nurse]) { assert.equal((await c.get('/api/m/ds/queue')).status, 403); assert.equal((await c.get('/api/m/ds/ident?ids=1')).status, 403); }
  } finally { await t.stop(); }
});

test('DS: hàng chờ phát: 2 yếu tố, lô FEFO gợi ý, thuốc kiểm soát, quá hạn; phát thuốc + nhật ký quét kiểm', async () => {
  const t = await setup();
  try {
    const para = t.drug('Paracetamol').id, dz = t.db.get("SELECT id FROM drugs WHERE control_class = 'narcotic' LIMIT 1").id;
    t.batch(para, 'P-B', FAR, 50); t.batch(para, 'P-A', SOON, 4); t.batch(para, 'P-X', PAST, 100);
    const a = t.rx([[para, 10]]);
    const old = t.rx([[para, 1]]); t.db.run("UPDATE prescriptions SET issued_at = datetime('now', '-30 days') WHERE id = ?", old.rid);
    const c = t.rx([[dz, 2]], { rx_type: 'narcotic' });
    const empty = t.rx([]);   // đơn chỉ hẹn tái khám: không có dòng thuốc -> không vào hàng chờ
    const q = (await t.ph.get('/api/m/ds/queue')).data;
    assert.deepEqual(q.map(x => x.id).sort(), [a.rid, old.rid, c.rid].sort());
    const x = q.find(i => i.id === a.rid);
    assert.match(x.patient.name, /^Bệnh nhân DS \d+$/);
    assert.equal(x.patient.dob, '1985-06-20'); assert.match(x.patient.code, /^BNDS/);
    assert.equal(x.items[0].in_stock, 54, 'chỉ lô còn hạn, không khóa');
    assert.deepEqual(x.items[0].batches.map(b => b.batch_no), ['P-A', 'P-B'], 'FEFO: hết hạn trước ở đầu');
    assert.equal(x.expired, false);
    assert.equal(q.find(i => i.id === old.rid).expired, true);
    assert.equal(q.find(i => i.id === c.rid).items[0].control_class, 'narcotic');
    assert.ok(!JSON.stringify(q).includes('national_id'), 'không có CCCD');
    // phát thuốc bằng route gốc: FEFO lấy P-A (4) rồi P-B (6)
    const d = await t.ph.post('/api/ph/dispense', { prescription_id: a.rid });
    assert.equal(d.status, 200);
    assert.deepEqual(d.data.dispensed.map(i => [i.batch_no, i.qty]), [['P-A', 4], ['P-B', 6]]);
    assert.ok(!(await t.ph.get('/api/m/ds/queue')).data.some(i => i.id === a.rid), 'đã phát đủ thì rời hàng chờ');
    assert.equal((await t.ph.get('/api/m/ds/rx/' + a.rid)).data.status, 'dispensed');
    // nhật ký quét kiểm
    const ck = (b) => t.ph.post('/api/m/ds/scan-checks', b);
    assert.equal((await ck({ prescription_id: a.rid, lines_total: 2, lines_ok: 1 })).status, 400, 'nhiều dòng hơn đơn');
    assert.equal((await ck({ prescription_id: a.rid, lines_total: 1, lines_ok: 2 })).status, 400);
    assert.equal((await ck({ prescription_id: 999999, lines_total: 1, lines_ok: 1 })).status, 404);
    assert.equal((await t.mgr.post('/api/m/ds/scan-checks', { prescription_id: a.rid, lines_total: 1, lines_ok: 1 })).status, 403, 'chỉ dược sĩ ghi');
    const good = await ck({ prescription_id: a.rid, lines_total: 1, lines_ok: 1, mismatches: 2, detail: [{ item_id: a.ids[0], ok: true, batch_no: 'P-A', name: 'không lưu' }, { item_id: 99999, ok: true }] });
    assert.equal(good.status, 200);
    const row = t.db.get('SELECT * FROM ph_scan_checks WHERE id = ?', good.data.id);
    assert.deepEqual(JSON.parse(row.detail), [{ item_id: a.ids[0], ok: true, batch_no: 'P-A' }], 'chỉ giữ dòng thuộc đơn, không tên');
    assert.equal(row.user_id, t.ph.userId); assert.equal(row.mismatches, 2);
    const list = await t.mgr.get('/api/m/ds/scan-checks?prescription_id=' + a.rid);
    assert.equal(list.status, 200); assert.equal(list.data.length, 1);
    assert.ok(t.db.get("SELECT 1 AS x FROM audit_log WHERE action = 'scan_check'"));
    void empty;
  } finally { await t.stop(); }
});

test('DS: nguồn tin đẩy ds_new_rx, ds_ship: đúng người nhận, trung tính, mốc không đẩy việc cũ', async () => {
  const t = await setup();
  try {
    t.db.run("INSERT INTO regions(id, code, name) VALUES (2, 'KV2', 'Khu vực 2')");
    t.db.run("INSERT INTO branches(id, code, name, region_id) VALUES (2, 'CN02', 'Chi nhánh 2', 2)");
    const para = t.drug('Paracetamol').id;
    const src = Object.fromEntries(sources.map(s => [s.key, s]));
    assert.deepEqual(Object.keys(src).sort(), ['ds_new_rx', 'ds_ship']);
    for (const s of sources) {
      assert.ok(/^[a-z0-9_]+$/.test(s.key) && s.every >= 15 && s.title.length <= 40 && s.ref.startsWith('#'));
      for (const n of [1, 5]) assert.ok(s.body(n).length <= 100 && !/\d{4}/.test(s.body(n).replace(String(n), '')));
      for (const tb of s.tables) assert.ok(t.db.get("SELECT 1 AS x FROM sqlite_master WHERE name = ?", tb), 'bảng ' + tb);
    }
    // ds_new_rx
    const old = t.rx([[para, 1]]);
    const m0 = src.ds_new_rx.start(t.db);
    assert.equal(m0, old.rid, 'mốc = đơn lớn nhất hiện có');
    assert.deepEqual(src.ds_new_rx.scan(t.db, m0), []);
    const n1 = t.rx([[para, 1]]), n2 = t.rx([[para, 1]], { branch: 2 }), noItems = t.rx([]);
    const got = src.ds_new_rx.scan(t.db, m0);
    assert.deepEqual(got.map(g => g.id), [n1.rid, n2.rid], 'đơn không có dòng thuốc không báo');
    assert.deepEqual(got.map(g => g.branch_id), [1, 2]);
    assert.ok(got.every(g => g.roles.join() === 'pharmacist' && !g.users));
    assert.deepEqual(Object.keys(got[0]).sort(), ['branch_id', 'id', 'roles'], 'không có tên/cột mã hóa');
    t.db.run("UPDATE prescriptions SET status = 'cancelled' WHERE id = ?", n1.rid);
    assert.deepEqual(src.ds_new_rx.scan(t.db, m0).map(g => g.id), [n2.rid], 'đơn đã hủy không báo');
    void noItems;
    // ds_ship
    const s0 = src.ds_ship.start(t.db);
    assert.equal(s0, 0);
    const a = t.rx([[para, 1]]);
    t.db.run("INSERT INTO clinical_rx_delivery(prescription_id, recipient_name, address, phone, requested_by) VALUES (?,?,?,?,?)", a.rid, 'Người nhận', 'Địa chỉ', '0900000000', t.doc.userId);
    const sg = src.ds_ship.scan(t.db, s0);
    assert.equal(sg.length, 1); assert.equal(sg[0].branch_id, 1); assert.deepEqual(sg[0].roles, ['pharmacist']);
    assert.deepEqual(Object.keys(sg[0]).sort(), ['branch_id', 'id', 'roles']);
    const m1 = src.ds_ship.start(t.db);
    assert.equal(m1, sg[0].id, 'mốc bắt kịp yêu cầu hiện có');
    assert.deepEqual(src.ds_ship.scan(t.db, m1), []);
    // yêu cầu giao thêm SAU cho đơn cũ (mã đơn nhỏ hơn) vẫn bị bắt (mốc theo thời gian, không theo mã đơn)
    t.db.run("UPDATE clinical_rx_delivery SET at = datetime('now', '+5 seconds') WHERE prescription_id = ?", a.rid);
    const late = t.rx([[para, 1]]);
    t.db.run("INSERT INTO clinical_rx_delivery(prescription_id, recipient_name, address, phone, requested_by, at) VALUES (?,?,?,?,?, datetime('now', '+20 seconds'))", late.rid, 'N', 'Đ', '0900000000', t.doc.userId);
    assert.ok(src.ds_ship.scan(t.db, m1).some(g => g.branch_id === 1));
    // đã đóng gói rồi thì không báo
    t.db.run("UPDATE prescriptions SET status = 'dispensed' WHERE id = ?", late.rid);
    t.db.run("UPDATE prescriptions SET status = 'dispensed' WHERE id = ?", a.rid);
    assert.deepEqual(src.ds_ship.scan(t.db, 0), []);
  } finally { await t.stop(); }
});

test('DS: logic kiểm quét (GS1 -> GTIN/hạn/lô; sai thuốc, hết hạn, gần hết hạn, lô khác FEFO, lô khóa)', async () => {
  const { readCode, matchLine, judge } = await import('../web/src/staff/ds/check.js');
  const T = '2026-12-21', GS = '\u001d';
  const g = readCode(']d2' + '01' + '0' + ean13('893456789012') + '17261231' + GS + '10AB12');
  assert.equal(g.gtin?.length, 14); assert.equal(g.expiry, '2026-12-31'); assert.equal(g.batch, 'AB12');
  const e = readCode(ean13('893456789012'));
  assert.equal(e.gtin, '0' + ean13('893456789012')); assert.equal(e.code, e.gtin); assert.equal(e.batch, null);
  const free = readCode('  PH-0001 '); assert.equal(free.code, 'PH-0001'); assert.equal(free.gtin, null);
  const batches = [{ id: 1, batch_no: 'A1', expiry_date: '2027-06-30', state: 'ok' }, { id: 2, batch_no: 'B2', expiry_date: '2028-01-31', state: 'ok' },
    { id: 3, batch_no: 'OLD', expiry_date: '2026-01-31', state: 'expired' }, { id: 4, batch_no: 'LK', expiry_date: '2028-01-31', state: 'locked' }, { id: 5, batch_no: 'NEAR', expiry_date: '2027-01-15', state: 'ok' }];
  const found = { drug: { id: 7, name: 'Paracetamol' }, batches };
  const line = { id: 11, drug_id: 7, remaining: 10, batches: [batches[0], batches[1]] };
  const ticked = {};
  assert.equal(matchLine([line], found, ticked), line);
  assert.equal(matchLine([{ ...line, remaining: 0 }], found, ticked), null, 'đã phát đủ -> không khớp');
  assert.equal(matchLine([{ ...line, drug_id: 8 }], found, ticked), null);
  const j = (info, f = found, l = line) => judge({ expiry: null, batch: null, ...info }, f, l, T);
  assert.equal(j({}, null).kind, 'unknown');
  assert.equal(j({}, found, null).kind, 'wrong_drug');
  const okRes = j({ batch: 'A1', expiry: '2027-06-30' });
  assert.deepEqual([okRes.ok, okRes.tone, okRes.batch_id], [true, 'ok', 1]);
  const noLot = j({}); assert.deepEqual([noLot.ok, noLot.tone], [true, 'warn']);
  const mis = j({ batch: 'B2' }); assert.deepEqual([mis.ok, mis.kind, mis.tone, mis.switchTo?.id], [false, 'lot_mismatch', 'bad', 2]);
  const exp = j({ batch: 'OLD' }); assert.deepEqual([exp.ok, exp.kind], [false, 'expired']);
  const exp2 = j({ batch: 'ZZ', expiry: '2026-12-01' }); assert.deepEqual([exp2.ok, exp2.kind], [false, 'expired']);
  const lock = j({ batch: 'LK' }); assert.equal(lock.ok, false);
  const unk = j({ batch: 'KHONG-CO' }); assert.equal(unk.ok, false);
  const near = j({ batch: 'A1', expiry: '2027-02-01' }); assert.deepEqual([near.ok, near.tone], [true, 'bad'], 'gần hết hạn: báo đỏ nhưng vẫn tích được');
});

test('DS (rà soát bảo mật): dược sĩ chỉ chi nhánh của mình, kể cả chi nhánh cùng khu vực; nhật ký quét kiểm theo dữ liệu máy chủ', async () => {
  const t = await setup();
  try {
    t.db.run("INSERT INTO branches(id, code, name, region_id) VALUES (3, 'CN03', 'Chi nhánh 3', (SELECT region_id FROM branches WHERE id = 1))");   // cùng khu vực chi nhánh 1
    const para = t.drug('Paracetamol').id;
    t.batch(para, 'B1-A', FAR, 50, 1);
    const r3 = t.rx([[para, 2]], { branch: 3 }), r1 = t.rx([[para, 2], [para, 1]], { branch: 1 });
    assert.equal((await t.ph.get('/api/m/ds/rx/' + r3.rid)).status, 403, 'dược sĩ: đơn chi nhánh khác cùng khu vực');
    assert.equal((await t.mgr.get('/api/m/ds/rx/' + r3.rid)).status, 200, 'quản lý: trong phạm vi khu vực');
    assert.deepEqual(Object.keys((await t.ph.get(`/api/m/ds/ident?ids=${r1.pid},${r3.pid}`)).data), [String(r1.pid)], 'nhận diện: chỉ chi nhánh mình');
    assert.equal((await t.ph.post('/api/m/ds/scan-checks', { prescription_id: r3.rid, lines_total: 1, lines_ok: 1 })).status, 403);
    // chỉ ghi sau khi phát; số dòng và số dòng đúng do máy chủ tính (lô không khớp lô đã xuất thì không tính đúng)
    assert.equal((await t.ph.post('/api/m/ds/scan-checks', { prescription_id: r1.rid, lines_total: 2, lines_ok: 2 })).status, 409, 'chưa phát');
    assert.equal((await t.ph.post('/api/ph/dispense', { prescription_id: r1.rid })).status, 200);
    const ck = await t.ph.post('/api/m/ds/scan-checks', { prescription_id: r1.rid, lines_total: 2, lines_ok: 2,
      detail: [{ item_id: r1.ids[0], ok: true, batch_no: 'B1-A' }, { item_id: r1.ids[1], ok: true, batch_no: 'SAI-LO' }] });
    assert.equal(ck.status, 200, JSON.stringify(ck.data));
    const row = t.db.get('SELECT lines_total, lines_ok FROM ph_scan_checks WHERE id = ?', ck.data.id);
    assert.equal(row.lines_total, 2);
    assert.equal(row.lines_ok, 1, 'lô SAI-LO không phải lô đã xuất');
  } finally { await t.stop(); }
});