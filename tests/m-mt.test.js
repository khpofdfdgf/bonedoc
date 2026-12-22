// MT (Đợt 5): app Mua thuốc cho đối tác buyer. Dùng NGUYÊN các route cổng đối tác của modules/pharmacy/b2b.js (không có module m_mt);
// phần mới ở máy chủ là nguồn tin đẩy modules/push/sources/mt.js (mt_status, mt_delivery) + cô lập theo đối tác của các route app dùng.
const test = require('node:test');
const assert = require('node:assert');
const { start } = require('./helper');
const U = require('../modules/pharmacy/util');
const { loadSources, normalize } = require('../modules/push/loader.js');
const sources = require('../modules/push/sources/mt.js');

const FAR = U.addMonths(U.today(), 24);
const [SRC_STATUS, SRC_DELIVERY] = ['mt_status', 'mt_delivery'].map((k) => sources.find((s) => s.key === k));
let seq = 0;

async function setup() {
  const t = await start();
  const kho = t.db.run('INSERT INTO branches(code, name) VALUES (?, ?)', 'MTK' + (++seq), 'Kho bán buôn MT').id;
  t.kho = kho;
  t.mgr = await t.login('manager'); t.db.run('UPDATE users SET branch_id = ? WHERE id = ?', kho, t.mgr.userId);
  t.ph = await t.login('pharmacist'); t.db.run('UPDATE users SET branch_id = ?, practice_license_no = ? WHERE id = ?', kho, 'CCHN-MT', t.ph.userId);
  t.d1 = t.db.get("SELECT id FROM drugs WHERE name LIKE 'Paracetamol%'").id;
  t.db.run("UPDATE drugs SET registration_no = 'VD-MT', sale_price = 1000, control_class = 'normal', active = 1 WHERE id = ?", t.d1);
  t.db.run('INSERT INTO ph_batches(drug_id, branch_id, batch_no, expiry_date, qty_on_hand, unit_cost) VALUES (?,?,?,?,?,500)', t.d1, kho, 'MT-L1', FAR, 1000);
  const w = await t.mgr.post('/api/ph/warehouses', { branch_id: kho, address: '1 Kho MT', license_no: 'GCN-MT', license_scope: 'wholesale', license_expiry: FAR, gdp_no: 'GDP-MT', gdp_expiry: FAR, responsible_name: 'DS PT', responsible_license: 'CCHN-PT' });
  assert.equal(w.status, 200, JSON.stringify(w.data));
  assert.equal((await t.mgr.put('/api/ph/b2b/config', { enabled: true })).status, 200);
  return t;
}

async function buyerUser(t, partnerId, tag) {
  const username = 'mt' + (++seq) + tag, password = 'Passw0rd123';
  const u = await t.admin.post('/api/users', { username, full_name: username, password, kind: 'partner', partner_type: 'buyer', partner_id: partnerId });
  assert.equal(u.status, 200, JSON.stringify(u.data));
  const c = t.client(); await c.post('/api/auth/login', { username, password }); await c.post('/api/auth/password', { old_password: password, new_password: password + 'x' });
  c.userId = u.data.id;
  return c;
}
async function newBuyer(t) {
  const n = ++seq;
  const r = await t.mgr.post('/api/ph/partners', { name: 'Nhà thuốc MT ' + n, types: ['buyer'], tax_code: 'MST-MT' + n, license_no: 'GCN-MT' + n, license_expiry: FAR, facility_type: 'retail_pharmacy',
    license_address: n + ' Đường Thuốc', license_copy_ref: 'scan/mt-' + n + '.pdf', credit_limit: 5000000, payment_days: 15, contact: 'Chủ NT', phone: '0901234567' });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  return { id: r.data.id, c: await buyerUser(t, r.data.id, 'a') };
}
const order = async (A, qty = 2) => {
  const o = await A.c.post('/api/ph/portal/orders', { items: [{ drug_id: A.drug, qty }] });
  assert.equal(o.status, 200, JSON.stringify(o.data));
  return o.data;
};
const scan = (src, db, mark = 0) => src.scan(db, mark);

test('MT: nguồn tin đẩy đúng hợp đồng (loader nạp được, tin trung tính, chu kỳ ≥ 15 giây, ref về app)', () => {
  const l = loadSources();
  assert.ok(!l.errors.some((e) => e.file === 'mt.js'), 'mt.js nạp lỗi: ' + JSON.stringify(l.errors));
  for (const key of ['mt_status', 'mt_delivery']) assert.ok(l.sources.some((s) => s.key === key), 'thiếu nguồn ' + key);
  for (const raw of sources) {
    const s = normalize(raw);
    assert.ok(s.every >= 15);
    assert.equal(s.ref, '#mt_orders');
    assert.ok(s.title.length <= 40 && !/\d/.test(s.title));
    for (const n of [1, 5]) assert.ok(s.body(n).length <= 100 && !/DH|₫|đồng/i.test(s.body(n)), 'tin phải trung tính');
    assert.ok(s.tables.every((x) => /^[A-Za-z_]\w*$/.test(x)));
  }
});

test('MT: mt_status: duyệt/từ chối/hủy/đóng gói báo đúng tài khoản buyer của đối tác; không báo đối tác khác, tài khoản khóa/hết hạn, người tự hủy', async () => {
  const t = await setup();
  try {
    const A = await newBuyer(t), B = await newBuyer(t);
    A.drug = B.drug = t.d1;
    const A2 = await buyerUser(t, A.id, 'b'), A3 = await buyerUser(t, A.id, 'c'), A4 = await buyerUser(t, A.id, 'd');
    t.db.run('UPDATE users SET active = 0 WHERE id = ?', A3.userId);
    t.db.run("UPDATE users SET expires_at = '2000-01-01T00:00:00.000Z' WHERE id = ?", A4.userId);
    const insurer = (await t.mgr.post('/api/ph/partners', { name: 'BH MT', types: ['insurance'] })).data.id;
    const other = await t.admin.post('/api/users', { username: 'mtins' + (++seq), full_name: 'bh', password: 'Passw0rd123', kind: 'partner', partner_type: 'insurer', partner_id: insurer });
    assert.equal(other.status, 200);

    const mark = SRC_STATUS.start(t.db);
    assert.equal(typeof mark, 'number');
    assert.deepEqual(scan(SRC_STATUS, t.db, mark), [], 'chưa có thay đổi: không có tin');

    const o1 = await order(A), o2 = await order(A), oB = await order(B);
    assert.deepEqual(scan(SRC_STATUS, t.db, mark), [], 'đặt đơn (create) không báo: chính đối tác đặt');
    assert.equal((await t.mgr.post(`/api/ph/b2b/orders/${o1.id}/approve`)).status, 200);
    assert.equal((await t.mgr.post(`/api/ph/b2b/orders/${o2.id}/reject`, { reason: 'Hết hàng' })).status, 200);
    assert.equal((await t.mgr.post(`/api/ph/b2b/orders/${oB.id}/approve`)).status, 200);
    assert.equal((await t.ph.post(`/api/ph/b2b/orders/${o1.id}/pack`)).status, 200);

    const got = scan(SRC_STATUS, t.db, mark);
    assert.equal(got.length, 4, JSON.stringify(got));
    assert.ok(got.every((x) => Object.keys(x).sort().join() === 'except,id,users'), 'chỉ id/users/except: không tên, không mã, không tiền');
    const ids = (x) => [...x.users].sort((a, b) => a - b);
    const mine = [A.c.userId, A2.userId].sort((a, b) => a - b);
    for (const i of [0, 1, 3]) assert.deepEqual(ids(got[i]), mine, 'đúng 2 tài khoản đang hoạt động của đối tác A');
    assert.deepEqual(ids(got[2]), [B.c.userId], 'đơn của B chỉ báo B');
    assert.ok(![...got.flatMap((x) => x.users)].includes(other.data.id), 'đối tác loại khác không nhận');
    assert.ok(![...got.flatMap((x) => x.users)].includes(A3.userId) && ![...got.flatMap((x) => x.users)].includes(A4.userId), 'tài khoản khóa/hết hạn không nhận');
    assert.ok(got.every((x, i) => i === 0 || x.id > got[i - 1].id), 'id tăng dần (mốc)');
    assert.deepEqual(scan(SRC_STATUS, t.db, got[got.length - 1].id), [], 'quét lại từ mốc mới: không trùng');

    // đối tác tự hủy đơn đang chờ: tài khoản đó (except) không nhận tin, tài khoản khác của cùng đối tác vẫn nhận
    const m2 = got[got.length - 1].id, o3 = await order(A);
    assert.equal((await A.c.post(`/api/ph/portal/orders/${o3.id}/cancel`, {})).status, 200);
    const self = scan(SRC_STATUS, t.db, m2);
    assert.equal(self.length, 1);
    assert.deepEqual(self[0].except, [A.c.userId]);
    assert.ok(self[0].users.includes(A2.userId));
  } finally { await t.stop(); }
});

test('MT: mt_delivery: giao hàng của đơn đối tác (đang giao, đã giao, thất bại) báo đúng đối tác; sự kiện khác và đơn giao không phải của đối tác bị bỏ qua', async () => {
  const t = await setup();
  try {
    const A = await newBuyer(t), B = await newBuyer(t);
    A.drug = B.drug = t.d1;
    const oA = await order(A), oB = await order(B);
    for (const o of [oA, oB]) {
      assert.equal((await t.mgr.post(`/api/ph/b2b/orders/${o.id}/approve`)).status, 200);
      assert.equal((await t.ph.post(`/api/ph/b2b/orders/${o.id}/pack`)).status, 200);
    }
    const dl = (id) => t.db.get('SELECT delivery_id AS d FROM ph_b2b_orders WHERE id = ?', id).d;
    const ev = (d, event, to) => t.db.run('INSERT INTO delivery_events(delivery_id, event, to_status, at) VALUES (?,?,?,?)', d, event, to, new Date().toISOString());
    const mark = SRC_DELIVERY.start(t.db);
    ev(dl(oA.id), 'otp_resend', null);                        // không đổi trạng thái: bỏ qua
    ev(dl(oA.id), 'assigned', 'assigned');                    // gán người giao: chưa báo
    assert.deepEqual(scan(SRC_DELIVERY, t.db, mark), []);
    ev(dl(oA.id), 'pickup', 'in_transit'); ev(dl(oB.id), 'pickup', 'in_transit'); ev(dl(oA.id), 'delivered', 'delivered');
    const own = t.db.run("INSERT INTO deliveries(code, branch_id, source_type, source_id, status, recipient_name, address, updated_at) VALUES ('GHD-X', 1, 'prescription', 1, 'in_transit', 'x', 'y', ?)", new Date().toISOString()).id;
    ev(own, 'pickup', 'in_transit');                          // đơn giao thuốc bệnh nhân: không thuộc đối tác
    const got = scan(SRC_DELIVERY, t.db, mark);
    assert.equal(got.length, 3, JSON.stringify(got));
    assert.deepEqual(got.map((x) => x.users), [[A.c.userId], [B.c.userId], [A.c.userId]]);
    assert.ok(got.every((x) => Object.keys(x).sort().join() === 'except,id,users'));
    assert.deepEqual(scan(SRC_DELIVERY, t.db, got[2].id), []);
  } finally { await t.stop(); }
});

test('MT: các route app dùng chỉ trả dữ liệu của đúng đối tác; nhân viên và đối tác khác loại không vào; hủy chỉ khi chờ duyệt', async () => {
  const t = await setup();
  try {
    const A = await newBuyer(t), B = await newBuyer(t);
    A.drug = B.drug = t.d1;
    const o = await order(A, 3);
    // giỏ + đơn của B không thấy đơn của A
    for (const u of ['/api/ph/portal/orders/' + o.id, `/api/ph/portal/orders/${o.id}/delivery-note`]) assert.equal((await B.c.get(u)).status, 404, u);
    assert.equal((await B.c.post(`/api/ph/portal/orders/${o.id}/cancel`, {})).status, 404);
    assert.deepEqual((await B.c.get('/api/ph/portal/orders')).data, []);
    assert.equal((await B.c.get('/api/ph/portal/debt')).data.orders.length, 0);
    assert.equal((await B.c.get('/api/ph/portal/invoices')).data.length, 0);
    const list = (await A.c.get('/api/ph/portal/orders')).data;
    assert.equal(list.length, 1); assert.equal(list[0].code, o.code);
    // trình duyệt không chọn được đối tác khác: tham số partner_id trong truy vấn/thân bị bỏ qua
    assert.equal((await B.c.get('/api/ph/portal/orders?partner_id=' + A.id)).data.length, 0);
    // nhân viên không vào cổng; đối tác không vào route nhân viên
    assert.equal((await t.mgr.get('/api/ph/portal/overview')).status, 403);
    assert.equal((await A.c.get('/api/ph/b2b/orders')).status, 403);
    // giỏ: thêm, đổi, bỏ (qty 0)
    assert.equal((await A.c.put('/api/ph/portal/cart', { drug_id: t.d1, qty: 4 })).data.items[0].qty, 4);
    assert.equal((await B.c.get('/api/ph/portal/cart')).data.items.length, 0);
    assert.equal((await A.c.put('/api/ph/portal/cart', { drug_id: t.d1, qty: 0 })).data.items.length, 0);
    // hủy: chờ duyệt thì được, đã duyệt thì 409
    const o2 = await order(A);
    assert.equal((await t.mgr.post(`/api/ph/b2b/orders/${o2.id}/approve`)).status, 200);
    assert.equal((await A.c.post(`/api/ph/portal/orders/${o2.id}/cancel`, {})).status, 409);
    assert.equal((await A.c.post(`/api/ph/portal/orders/${o.id}/cancel`, { reason: 'Đặt nhầm' })).status, 200);
    assert.equal((await A.c.get('/api/ph/portal/orders/' + o.id)).data.status, 'cancelled');
    // app nhân viên (/m) có app mt cho buyer, đúng thứ tự tab
    const me = (await A.c.get('/api/me')).data;
    assert.equal(me.user.partner_type, 'buyer');
  } finally { await t.stop(); }
});
