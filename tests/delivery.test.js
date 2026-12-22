// Kiểm thử module Giao thuốc. Dữ liệu tiên quyết (deliveries, đơn thuốc...) tạo thẳng bằng t.db.run.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { start } = require('./helper');

let t, n = 0;
const JPEG = (bytes = 2000) => 'data:image/jpeg;base64,' + Buffer.concat([Buffer.from([0xFF, 0xD8, 0xFF, 0xE0]), Buffer.alloc(bytes, 7)]).toString('base64');
const PNG = 'data:image/png;base64,' + Buffer.concat([Buffer.from([0x89, 0x50, 0x4E, 0x47]), Buffer.alloc(300, 1)]).toString('base64');
const svc = () => t.app.ctx.services;
const lastCode = (id) => {
  const m = svc().delivery.mockOutbox().filter(x => x.delivery_id === id).pop();
  assert.ok(m, 'phải có tin nhắn mã nhận hàng');
  return /(\d{6})/.exec(m.text)[1];
};
const mk = (o = {}) => t.db.run(`INSERT INTO deliveries(code, branch_id, source_type, recipient_name, recipient_phone, address, cod_amount, fee, status, requires_cold, seal_code, source_id, created_at)
  VALUES (?,?,?,?,?,?,?,?,?,?,?,?, COALESCE(?, CURRENT_TIMESTAMP))`, 'GH' + (++n) + '-' + Date.now(), o.branch ?? 1, o.source_type ?? 'other', o.name ?? 'Nguyễn Văn A', o.phone ?? '0912345678',
  o.address ?? '12 Lê Lợi, Quận 1', o.cod ?? 0, o.fee ?? 15000, o.status ?? 'packed', o.cold ? 1 : 0, o.seal ?? null, o.source_id ?? null, o.created_at ?? null).id;
const deliverBody = (otp, extra = {}) => ({ photo: JPEG(), signature: PNG, recipient_name: 'Nguyễn Thị B', relation: 'Vợ/chồng', otp, notice_ack: true, lat: 10.77, lng: 106.7, ...extra });
const failBody = (extra = {}) => ({ reason: 'absent', photo: JPEG(), note: 'Không có người', ...extra });
const status = (id) => t.db.get('SELECT status FROM deliveries WHERE id = ?', id).status;
// Bệnh án của lượt khám đã ký (chữ ký nội bộ) thì đơn thuốc của lượt đó được coi là đã ký (GT-24).
const signVisit = (visit, pat) => { const e = t.db.run("INSERT INTO clinical_encounters(visit_id, patient_id, status, signed_at) VALUES (?,?,'signed','2026-01-01T00:00:00')", visit, pat).id; t.db.run("INSERT INTO clinical_signatures(encounter_id, signed_by, hash) VALUES (?,1,'x')", e); return e; };
let dispatcher, manager, ship1, ship2;

before(async () => {
  t = await start();
  dispatcher = await t.login('pharmacist');
  manager = await t.login('manager');
  ship1 = await t.login('shipper');
  ship2 = await t.login('shipper');
});
after(() => t.stop());

// Gán, nhận hàng, trả mã nhận hàng (từ hộp thư mock).
async function toTransit(id, who = ship1, assignTo = who.userId) {
  const a = await dispatcher.post(`/api/delivery/${id}/assign`, { user_id: assignTo });
  assert.equal(a.status, 200, JSON.stringify(a.data));
  const p = await who.post(`/api/delivery/${id}/pickup`, {});
  assert.equal(p.status, 200, JSON.stringify(p.data));
  return lastCode(id);
}

test('giao thành công: ảnh, chữ ký, mã nhận hàng, thu hộ, dòng thời gian, mã hóa', async () => {
  const id = mk({ cod: 250000 });
  assert.equal((await ship1.get(`/api/delivery/${id}`)).status, 404);   // chưa gán thì người giao không xem được (404 như đơn không tồn tại)
  const code = await toTransit(id);
  assert.equal(status(id), 'in_transit');
  assert.equal((await ship1.get('/api/delivery/mine')).data.find(x => x.id === id).status, 'in_transit');
  const row = t.db.get('SELECT otp_hash, picked_at, attempts FROM deliveries WHERE id = ?', id);
  assert.match(row.otp_hash, /^[0-9a-f]{64}$/);
  assert.notEqual(row.otp_hash, code);
  assert.equal(row.attempts, 1);
  // thiếu ảnh / chưa báo người nhận / ảnh không phải JPEG
  assert.equal((await ship1.post(`/api/delivery/${id}/deliver`, deliverBody(code, { photo: null }))).data.field, 'photo');
  assert.equal((await ship1.post(`/api/delivery/${id}/deliver`, deliverBody(code, { photo: 'data:image/jpeg;base64,AAAA' }))).status, 400);
  assert.equal((await ship1.post(`/api/delivery/${id}/deliver`, deliverBody(code, { notice_ack: false }))).data.field, 'notice_ack');
  assert.equal((await ship1.post(`/api/delivery/${id}/deliver`, deliverBody(code, { recipient_name: '' }))).data.field, 'recipient_name');
  assert.equal((await ship1.post(`/api/delivery/${id}/deliver`, deliverBody(code, { photo: JPEG(1.2e6) }))).status, 413);
  assert.equal(status(id), 'in_transit');
  // người giao khác không giao thay được
  assert.equal((await ship2.post(`/api/delivery/${id}/deliver`, deliverBody(code))).status, 404);
  const ok = await ship1.post(`/api/delivery/${id}/deliver`, deliverBody(code));
  assert.equal(ok.status, 200, JSON.stringify(ok.data));
  assert.equal(ok.data.cod_collected, 250000);
  assert.equal(status(id), 'delivered');
  assert.ok(t.db.get('SELECT delivered_at FROM deliveries WHERE id = ?', id).delivered_at);
  // ảnh và chữ ký được mã hóa khi lưu, đọc qua db tự giải mã
  const raw = t.db.raw.prepare('SELECT photo, signature FROM delivery_proofs WHERE delivery_id = ?').get(id);
  assert.ok(raw.photo.startsWith('enc1:') && raw.signature.startsWith('enc1:'));
  assert.ok(t.db.get('SELECT photo FROM delivery_proofs WHERE delivery_id = ?', id).photo.startsWith('data:image/jpeg'));
  const d = (await dispatcher.get(`/api/delivery/${id}`)).data;
  assert.deepEqual(d.events.map(e => e.event), ['assign', 'pickup', 'delivered']);
  assert.equal(d.proofs[0].otp_ok, 1);
  // không giao lại đơn đã giao
  assert.equal((await ship1.post(`/api/delivery/${id}/deliver`, deliverBody(code))).status, 409);
});

test('mã nhận hàng sai: đếm lần sai, khóa, điều phối mở khóa bằng mã mới', async () => {
  const id = mk();
  const code = await toTransit(id);
  const wrong = code === '000000' ? '111111' : '000000';
  let r = await ship1.post(`/api/delivery/${id}/deliver`, deliverBody(wrong));
  assert.equal(r.status, 400); assert.equal(r.data.remaining, 4);
  for (let i = 0; i < 4; i++) r = await ship1.post(`/api/delivery/${id}/deliver`, deliverBody(wrong));
  assert.equal(r.data.locked, true);
  r = await ship1.post(`/api/delivery/${id}/deliver`, deliverBody(code));   // đúng mã nhưng đã khóa
  assert.equal(r.status, 423);
  assert.equal(status(id), 'in_transit');
  assert.equal((await ship1.post(`/api/delivery/${id}/otp`, {})).status, 403);   // người giao không tự mở khóa
  assert.equal((await manager.post(`/api/delivery/${id}/otp`, {})).status, 429, 'vừa gửi mã: chờ 60 giây');
  t.db.run("UPDATE delivery_otp SET last_send_at = '2000-01-01T00:00:00' WHERE delivery_id = ?", id);
  assert.equal((await manager.post(`/api/delivery/${id}/otp`, {})).status, 200);
  const fresh = lastCode(id);
  assert.equal((await ship1.post(`/api/delivery/${id}/deliver`, deliverBody(fresh))).status, 200);
  assert.equal(t.db.all("SELECT id FROM audit_log WHERE action = 'delivery.otp_wrong' AND entity_id = ?", String(id)).length, 5);
});

test('mã nhận hàng định dạng sai không bị tính là một lần thử', async () => {
  const id = mk();
  await toTransit(id);
  const r = await ship1.post(`/api/delivery/${id}/deliver`, deliverBody('12ab'));
  assert.equal(r.status, 400); assert.equal(r.data.field, 'otp');
  assert.equal(t.db.get('SELECT wrong FROM delivery_otp WHERE delivery_id = ?', id).wrong, 0);
});

test('giao thất bại, giao lại tối đa N lần, rồi hoàn về kho (gọi dịch vụ dược)', async () => {
  const calls = [];
  svc().pharmacy = { returnDelivery: (q, did) => { calls.push([did, t.db.get('SELECT status FROM deliveries WHERE id = ?', did).status]); } };
  const id = mk();
  await toTransit(id);
  assert.equal((await ship1.post(`/api/delivery/${id}/fail`, failBody({ photo: null }))).data.field, 'photo');
  assert.equal((await ship1.post(`/api/delivery/${id}/fail`, failBody({ reason: 'bay_bay' }))).data.field, 'reason');
  let r = await ship1.post(`/api/delivery/${id}/fail`, failBody());
  assert.equal(r.status, 200); assert.equal(r.data.attempts_left, 2);
  assert.equal(status(id), 'failed');
  assert.equal((await ship1.post(`/api/delivery/${id}/return`, { reason: 'x' })).status, 403);   // người giao không hoàn kho được
  // giao lại lần 2, 3
  for (const attempt of [2, 3]) {
    assert.equal((await dispatcher.post(`/api/delivery/${id}/redeliver`, {})).status, 200);
    assert.equal((await ship1.post(`/api/delivery/${id}/pickup`, {})).data.attempt, attempt);
    r = await ship1.post(`/api/delivery/${id}/fail`, failBody({ reason: 'no_answer' }));
  }
  assert.equal(r.data.attempts_left, 0);
  const again = await dispatcher.post(`/api/delivery/${id}/redeliver`, {});
  assert.equal(again.status, 409);
  assert.equal((await dispatcher.post(`/api/delivery/${id}/return`, {})).data.field, 'reason');
  r = await dispatcher.post(`/api/delivery/${id}/return`, { reason: 'Đã gọi 3 lần không được' });
  assert.equal(r.status, 200);
  assert.equal(status(id), 'returned');
  assert.deepEqual(calls, [[id, 'returned']]);
  assert.equal(t.db.all('SELECT * FROM delivery_proofs WHERE delivery_id = ? AND kind = ?', id, 'failed').length, 3);
  // dịch vụ dược báo lỗi: trả đơn về failed
  svc().pharmacy = { returnDelivery: () => { throw Object.assign(new Error('kho đóng cửa'), { status: 409 }); } };
  const id2 = mk();
  await toTransit(id2);
  await ship1.post(`/api/delivery/${id2}/fail`, failBody());
  const bad = await dispatcher.post(`/api/delivery/${id2}/return`, { reason: 'trả kho' });
  assert.equal(bad.status, 409);
  assert.equal(status(id2), 'failed');
  delete svc().pharmacy;
});

test('hủy đơn chưa đi giao; đơn đang giao không hủy được', async () => {
  const id = mk();
  assert.equal((await dispatcher.post(`/api/delivery/${id}/cancel`, { reason: 'Khách đổi ý' })).status, 200);
  assert.equal(status(id), 'cancelled');
  const id2 = mk();
  await toTransit(id2);
  assert.equal((await dispatcher.post(`/api/delivery/${id2}/cancel`, { reason: 'Khách đổi ý' })).status, 409);
});

test('quyền xem ảnh xác nhận và nhật ký mỗi lần xem', async () => {
  const id = mk();
  const code = await toTransit(id);
  const done = await ship1.post(`/api/delivery/${id}/deliver`, deliverBody(code));
  const pid = done.data.proof_id;
  const url = `/api/delivery/${id}/proofs/${pid}`;
  const before = t.db.all("SELECT id FROM audit_log WHERE action = 'delivery.proof_view'").length;
  for (const c of [ship1, dispatcher, manager]) {
    const r = await c.get(url);
    assert.equal(r.status, 200); assert.ok(r.data.photo.startsWith('data:image/jpeg')); assert.ok(r.data.signature);
  }
  assert.equal(t.db.all("SELECT id FROM audit_log WHERE action = 'delivery.proof_view'").length, before + 3);
  for (const role of ['receptionist', 'cashier', 'doctor', 'accountant']) assert.equal((await (await t.login(role)).get(url)).status, 403, role);
  assert.equal((await ship2.get(url)).status, 404);   // người giao khác (404 như đơn không tồn tại)
  assert.equal((await t.admin.get(url)).status, 403);   // quản trị không tự có quyền xem ảnh
  const list = await manager.get('/api/delivery/proofs');
  assert.ok(list.data.some(p => p.id === pid) && !('photo' in list.data[0]));
});

test('tự xóa ảnh sau thời hạn lưu (mặc định 90 ngày, đọc khóa pháp lý)', async () => {
  const id = mk();
  const code = await toTransit(id);
  const pid = (await ship1.post(`/api/delivery/${id}/deliver`, deliverBody(code))).data.proof_id;
  assert.equal(svc().delivery.purgeNow(), 0);   // còn mới
  t.db.run('UPDATE delivery_proofs SET at = ? WHERE id = ?', '2020-01-01T00:00:00', pid);
  assert.ok(svc().delivery.purgeNow() >= 1);
  const p = t.db.get('SELECT photo, signature, purged_at, recipient_name FROM delivery_proofs WHERE id = ?', pid);
  assert.equal(p.photo, null); assert.equal(p.signature, null); assert.ok(p.purged_at); assert.equal(p.recipient_name, 'Nguyễn Thị B');
  assert.equal((await manager.get(`/api/delivery/${id}/proofs/${pid}`)).status, 410);
  assert.ok(t.db.get("SELECT 1 AS x FROM audit_log WHERE action = 'delivery.proof_purge'"));
  // phòng khám chỉ rút ngắn được, không kéo dài hơn mặc định pháp lý
  assert.equal((await t.admin.put('/api/delivery/config', { photo_retention_days: 400 })).status, 400);
  assert.equal((await t.admin.put('/api/delivery/config', { photo_retention_days: 20 })).status, 400);   // dưới 30 ngày
  assert.equal((await t.admin.put('/api/delivery/config', { photo_retention_days: 30 })).status, 200);
  assert.equal((await t.admin.get('/api/delivery/config')).data.config.photo_retention_days, 30);
  assert.equal((await t.admin.get('/api/delivery/config')).data.records_retention_years, 10);
  await t.admin.put('/api/delivery/config', { photo_retention_days: 90 });
  const cfg = (await ship1.get('/api/delivery/config/public')).data;
  assert.match(cfg.notice, /90 ngày/);
});

test('đối tác vận chuyển chỉ thấy và thao tác đơn của mình', async () => {
  const mkPartner = async (name, partner_type, partner_id) => {
    if (!t.db.get('SELECT 1 FROM ph_partners WHERE id = ?', partner_id)) t.db.run('INSERT INTO ph_partners(id, code, name, types, active) VALUES (?,?,?,?,1)', partner_id, 'TP' + partner_id, 'Đối tác ' + partner_id, 'logistics,buyer');
    const r = await t.admin.post('/api/users', { username: name, full_name: name, password: 'Passw0rd123', kind: 'partner', partner_type, partner_id });
    assert.equal(r.status, 200, JSON.stringify(r.data));
    const c = t.client(); await c.post('/api/auth/login', { username: name, password: 'Passw0rd123' });
    await c.post('/api/auth/password', { old_password: 'Passw0rd123', new_password: 'Passw0rd123x' });
    return c;
  };
  const a = await mkPartner('vc_a', 'logistics', 501), b = await mkPartner('vc_b', 'logistics', 502), buyer = await mkPartner('buyer_a', 'buyer', 503);
  const mineId = mk(), otherId = mk();
  assert.equal((await dispatcher.post(`/api/delivery/${mineId}/assign`, { carrier_partner_id: 501 })).status, 200);
  assert.equal((await dispatcher.post(`/api/delivery/${otherId}/assign`, { carrier_partner_id: 502 })).status, 200);
  assert.equal((await dispatcher.post(`/api/delivery/${mk()}/assign`, { carrier_partner_id: 999 })).status, 400);   // không có tài khoản đối tác này
  const list = (await a.get('/api/delivery/portal/orders')).data;
  assert.deepEqual(list.map(x => x.id), [mineId]);
  assert.deepEqual((await b.get('/api/delivery/portal/orders')).data.map(x => x.id), [otherId]);
  assert.equal((await buyer.get('/api/delivery/portal/orders')).status, 403);   // không phải đối tác vận chuyển
  assert.equal((await a.get(`/api/delivery/${otherId}`)).status, 404);
  assert.equal((await a.post(`/api/delivery/${otherId}/pickup`, {})).status, 404);
  assert.equal((await a.get('/api/delivery/list')).status, 403);   // không vào được màn hình điều phối
  assert.equal((await a.get('/api/delivery/config')).status, 403);
  // đối tác tự lấy hàng và giao
  assert.equal((await a.post(`/api/delivery/${mineId}/pickup`, {})).status, 200);
  const code = lastCode(mineId);
  const ok = await a.post(`/api/delivery/${mineId}/deliver`, deliverBody(code));
  assert.equal(ok.status, 200, JSON.stringify(ok.data));
  // đối tác không xem được ảnh xác nhận
  assert.equal((await a.get(`/api/delivery/${mineId}/proofs/${ok.data.proof_id}`)).status, 403);
  // điều phối thấy tên đối tác trong danh sách carriers
  assert.ok((await dispatcher.get('/api/delivery/carriers')).data.some(c => c.partner_id === 501));
});

test('thu hộ: tổng theo ca, nộp tiền, không nộp trùng, bị tranh chấp thì nộp lại được', async () => {
  const ids = [];
  for (const cod of [100000, 200000]) { const id = mk({ cod }); const code = await toTransit(id, ship2, ship2.userId); await ship2.post(`/api/delivery/${id}/deliver`, deliverBody(code)); ids.push(id); }
  const free = mk({ cod: 0 }); const c0 = await toTransit(free, ship2, ship2.userId); await ship2.post(`/api/delivery/${free}/deliver`, deliverBody(c0));
  let s = (await ship2.get('/api/delivery/cod')).data;
  assert.equal(s.collected, 300000); assert.equal(s.pending, 300000); assert.equal(s.handed, 0);
  assert.equal(s.rows.length, 2);   // đơn không thu hộ không có dòng
  assert.ok(!(await ship1.get('/api/delivery/cod')).data.rows.some(x => ids.includes(x.delivery_id)));   // ng??i giao kh?c kh?ng th?y kho?n thu n?y
  // nộp một đơn, rồi nộp đơn đó lần nữa
  const h1 = await ship2.post('/api/delivery/cod/handover', { delivery_ids: [ids[0]] });
  assert.equal(h1.status, 200); assert.equal(h1.data.amount, 100000);
  const row = t.db.get('SELECT * FROM cod_handovers WHERE id = ?', h1.data.handovers[0].id);
  assert.equal(row.status, 'submitted'); assert.equal(row.shipper_id, ship2.userId); assert.deepEqual(JSON.parse(row.delivery_ids), [ids[0]]);
  assert.equal((await ship2.post('/api/delivery/cod/handover', { delivery_ids: [ids[0]] })).status, 409);
  // nộp phần còn lại: không tính lại đơn đã nộp
  const h2 = await ship2.post('/api/delivery/cod/handover', {});
  assert.equal(h2.data.amount, 200000);
  assert.equal((await ship2.post('/api/delivery/cod/handover', {})).status, 409);
  s = (await ship2.get('/api/delivery/cod')).data;
  assert.equal(s.pending, 0); assert.equal(s.handed, 300000);
  // đơn của người khác không nộp hộ được
  assert.equal((await ship1.post('/api/delivery/cod/handover', { delivery_ids: [ids[1]] })).status, 400);
  // thu ngân báo tranh chấp: các đơn của phiếu đó nộp lại được
  t.db.run("UPDATE cod_handovers SET status = 'disputed' WHERE id = ?", h1.data.handovers[0].id);
  const h3 = await ship2.post('/api/delivery/cod/handover', {});
  assert.equal(h3.status, 200); assert.equal(h3.data.amount, 100000);
});

test('phạm vi khu vực: điều phối và người giao', async () => {
  t.db.run("INSERT OR IGNORE INTO regions(id, code, name) VALUES (2, 'KV2', 'Khu vực 2')");
  t.db.run("INSERT OR IGNORE INTO branches(id, code, name, region_id) VALUES (2, 'CN02', 'Chi nhánh 2', 2)");
  const d1 = mk({ branch: 1 }), d2 = mk({ branch: 2 });
  const disp2 = await t.login('pharmacist'); t.db.run('UPDATE users SET branch_id = 2 WHERE id = ?', disp2.userId);
  const shipB = await t.login('shipper'); t.db.run('UPDATE users SET branch_id = 2 WHERE id = ?', shipB.userId);
  const ids = (c) => c.get('/api/delivery/list').then(r => r.data.map(x => x.id));
  let l1 = await ids(dispatcher), l2 = await ids(disp2);
  assert.ok(l1.includes(d1) && !l1.includes(d2));
  assert.ok(l2.includes(d2) && !l2.includes(d1));
  assert.equal((await dispatcher.get(`/api/delivery/${d2}`)).status, 403);
  assert.equal((await dispatcher.post(`/api/delivery/${d2}/assign`, { user_id: shipB.userId })).status, 403);
  // người giao KV2 không gán được cho đơn KV1 khi chưa liên kết kho thuốc
  const bad = await dispatcher.post(`/api/delivery/${d1}/assign`, { user_id: shipB.userId });
  assert.equal(bad.status, 400); assert.equal(bad.data.field, 'user_id');
  assert.ok(!(await dispatcher.get(`/api/delivery/shippers?branch_id=1`)).data.some(s => s.id === shipB.userId));
  assert.ok((await disp2.get(`/api/delivery/shippers?branch_id=2`)).data.some(s => s.id === shipB.userId));
  assert.equal((await disp2.post(`/api/delivery/${d2}/assign`, { user_id: shipB.userId })).status, 200);
  // người giao chỉ thấy đơn gán cho mình
  assert.deepEqual((await shipB.get('/api/delivery/mine')).data.map(x => x.id), [d2]);
  assert.equal((await ship1.get(`/api/delivery/${d2}`)).status, 404);
  // liên kết kho thuốc KV1-KV2: điều phối KV1 thấy đơn KV2
  const link = t.db.run("INSERT INTO region_links(name, scopes, active) VALUES ('KV1-KV2', 'pharmacy', 1)").id;
  t.db.run('INSERT INTO region_link_members(link_id, region_id) VALUES (?,1),(?,2)', link, link);
  l1 = await ids(dispatcher);
  assert.ok(l1.includes(d1) && l1.includes(d2));
  assert.equal((await dispatcher.get(`/api/delivery/${d2}`)).status, 200);
  assert.equal((await dispatcher.post(`/api/delivery/${d1}/assign`, { user_id: shipB.userId })).status, 200);
  t.db.run('UPDATE region_links SET active = 0 WHERE id = ?', link);
});

test('quy tắc pháp lý: thuốc kiểm soát đặc biệt, đơn hết hạn, bảo quản lạnh, niêm phong', async () => {
  const pat = t.db.run("INSERT INTO patients(code, full_name) VALUES ('BNGT1', 'Bệnh nhân giao thuốc')").id;
  const visit = t.db.run("INSERT INTO visits(code, patient_id) VALUES ('LKGT1', ?)", pat).id;
  signVisit(visit, pat);
  const drug = (code, cls) => t.db.run('INSERT INTO drugs(code, name, active_ingredient, unit, control_class) VALUES (?,?,?,?,?)', code, 'Thuốc ' + code, 'hoạt chất', 'viên', cls).id;
  const rx = (code, issued, type = 'normal', st = 'dispensed') => t.db.run('INSERT INTO prescriptions(code, visit_id, patient_id, doctor_id, rx_type, issued_at, status) VALUES (?,?,?,?,?,?,?)', code, visit, pat, 1, type, issued, st).id;
  const item = (p, d) => t.db.run('INSERT INTO prescription_items(prescription_id, drug_id, quantity, unit) VALUES (?,?,1,?)', p, d, 'viên');
  const now = new Date().toISOString().replace('T', ' ').slice(0, 19);
  // thuốc gây nghiện
  const rxN = rx('RXGT1', now, 'narcotic'); item(rxN, drug('GTN', 'narcotic'));
  const dN = mk({ source_type: 'prescription', source_id: rxN });
  const r = await dispatcher.post(`/api/delivery/${dN}/assign`, { user_id: ship1.userId });
  assert.equal(r.status, 409); assert.equal(r.data.blocks[0].code, 'controlled_drug');
  assert.equal(status(dN), 'packed');
  // tiền chất trong đơn thường
  const rxP = rx('RXGT2', now); item(rxP, drug('GTP', 'precursor'));
  assert.equal((await dispatcher.post(`/api/delivery/${mk({ source_type: 'prescription', source_id: rxP })}/assign`, { user_id: ship1.userId })).status, 409);
  // thuốc phóng xạ, thuốc độc, kiểm soát đặc biệt: chặn cả nhóm
  for (const cls of ['radioactive', 'toxic', 'special_control']) {
    const rr = rx('RXGT-' + cls, now); item(rr, drug('G' + cls, cls));
    assert.equal((await dispatcher.post(`/api/delivery/${mk({ source_type: 'prescription', source_id: rr })}/assign`, { user_id: ship1.userId })).data.blocks[0].code, 'controlled_drug', cls);
  }
  // đơn chưa được dược sĩ xuất
  const rxU = rx('RXGT-U', now, 'normal', 'issued'); item(rxU, drug('GU', 'normal'));
  assert.equal((await dispatcher.post(`/api/delivery/${mk({ source_type: 'prescription', source_id: rxU })}/assign`, { user_id: ship1.userId })).data.blocks[0].code, 'not_dispensed');
  // đơn quá hạn (5 ngày)
  const rxO = rx('RXGT3', '2020-01-01 08:00:00'); item(rxO, drug('GTO', 'normal'));
  const dO = mk({ source_type: 'prescription', source_id: rxO });
  const o = await dispatcher.post(`/api/delivery/${dO}/assign`, { user_id: ship1.userId });
  assert.equal(o.status, 409); assert.equal(o.data.blocks[0].code, 'rx_expired');
  // đơn thường còn hạn + bảo quản lạnh: có cảnh báo, phải xác nhận thùng lạnh; niêm phong phải khớp
  const rxOk = rx('RXGT4', now); item(rxOk, drug('GTK', 'normal'));
  const dC = mk({ source_type: 'prescription', source_id: rxOk, cold: true, seal: 'SEAL-77' });
  const a = await dispatcher.post(`/api/delivery/${dC}/assign`, { user_id: ship1.userId });
  assert.equal(a.status, 200); assert.equal(a.data.warnings[0].code, 'cold_chain');
  const det = (await dispatcher.get(`/api/delivery/${dC}`)).data;
  assert.equal(det.warnings[0].code, 'cold_chain'); assert.equal(det.items[0].name, 'Thuốc GTK');
  const mineView = (await ship1.get(`/api/delivery/${dC}`)).data;
  assert.ok(!('items' in mineView) && mineView.delivery.has_seal === 1 && !('seal_code' in mineView.delivery));   // người giao không thấy tên thuốc, mã niêm phong
  assert.equal((await ship1.post(`/api/delivery/${dC}/pickup`, { seal_code: 'SAI', cold_ack: true })).data.field, 'seal_code');
  assert.equal((await ship1.post(`/api/delivery/${dC}/pickup`, { seal_code: 'seal-77' })).data.field, 'cold_ack');
  assert.equal((await ship1.post(`/api/delivery/${dC}/pickup`, { seal_code: 'seal-77', cold_ack: true, temp_c: 5 })).status, 200);
  // thuốc KSĐB phát hiện qua dịch vụ dược cho nguồn không phải đơn thuốc
  svc().pharmacy = { deliveryControlClasses: () => ['psychotropic'] };
  assert.equal((await dispatcher.post(`/api/delivery/${mk({ source_type: 'retail' })}/assign`, { user_id: ship1.userId })).status, 409);
  delete svc().pharmacy;
});

test('phí giao: theo khu vực, theo khoảng cách, miễn phí trên ngưỡng', async () => {
  await t.admin.put('/api/delivery/config', { default_fee: 30000, free_over: 500000 });
  assert.equal((await dispatcher.post('/api/delivery/fees', { kind: 'region', region_id: 1, fee: 20000 })).status, 403);   // chỉ người có quyền cấu hình
  const f1 = await t.admin.post('/api/delivery/fees', { kind: 'region', region_id: 1, fee: 20000 });
  assert.equal(f1.status, 200);
  await t.admin.post('/api/delivery/fees', { kind: 'distance', km_from: 0, km_to: 5, fee: 15000 });
  await t.admin.post('/api/delivery/fees', { kind: 'distance', km_from: 5, km_to: null, fee: 40000 });
  assert.equal((await t.admin.post('/api/delivery/fees', { kind: 'distance', km_from: 5, km_to: 2, fee: 1 })).status, 400);
  const quote = async (b) => (await dispatcher.post('/api/delivery/fee/quote', b)).data;
  assert.equal((await quote({ order_value: 100000, distance_km: 3 })).fee, 15000);
  assert.equal((await quote({ order_value: 100000, distance_km: 5 })).fee, 40000);
  assert.equal((await quote({ order_value: 100000 })).fee, 20000);          // không có km: theo khu vực
  const free = await quote({ order_value: 500000, distance_km: 9 });
  assert.equal(free.fee, 0); assert.equal(free.rule, 'free_over');
  await t.admin.put(`/api/delivery/fees/${f1.data.id}`, { active: false });
  assert.equal((await quote({ order_value: 100000 })).fee, 30000);          // hết dòng khu vực: phí mặc định
  const id = mk();
  const rq = await dispatcher.post(`/api/delivery/${id}/requote`, { order_value: 100000, distance_km: 3 });
  assert.equal(rq.data.fee, 15000);
  assert.equal(t.db.get('SELECT fee FROM deliveries WHERE id = ?', id).fee, 15000);
  assert.equal(svc().delivery.quoteFee({ branch_id: 1, order_value: 10 }).fee, 30000);
  await t.admin.put('/api/delivery/config', { default_fee: 0, free_over: 0 });
});

test('phân quyền route, đơn quá hạn, báo cáo, dịch vụ statusOf', async () => {
  const rec = await t.login('receptionist');
  for (const u of ['/api/delivery/list', '/api/delivery/stats', '/api/delivery/mine', '/api/delivery/report', '/api/delivery/proofs']) assert.equal((await rec.get(u)).status, 403, u);
  assert.equal((await ship1.get('/api/delivery/list')).status, 403);          // người giao không xem toàn bộ
  assert.equal((await dispatcher.get('/api/delivery/mine')).status, 403);
  assert.equal((await dispatcher.post('/api/delivery/fees', {})).status, 403);
  const old = mk({ created_at: '2020-01-01 00:00:00' });
  const sched = mk({ status: 'assigned' }); t.db.run("UPDATE deliveries SET scheduled_at = '2020-01-01T08:00' WHERE id = ?", sched);
  const late = (await dispatcher.get('/api/delivery/list?overdue=1')).data.map(x => x.id);
  assert.ok(late.includes(old) && late.includes(sched));
  assert.equal((await dispatcher.get('/api/delivery/stats')).data.overdue >= 2, true);
  const rep = (await manager.get('/api/delivery/report')).data;
  assert.ok(rep.total > 0 && rep.per_shipper.length > 0 && rep.success_rate !== undefined);
  assert.equal(svc().delivery.statusOf(old), 'packed');
  assert.equal(svc().delivery.statusOf(99999), null);
  // SĐT trong danh sách điều phối được che
  assert.match((await dispatcher.get('/api/delivery/list')).data[0].recipient_phone, /\*\*\*\*/);
  // SĐT và địa chỉ được mã hóa trong CSDL
  assert.ok(t.db.raw.prepare('SELECT recipient_phone, address FROM deliveries WHERE id = ?').get(old).address.startsWith('enc1:'));
  // thiếu SĐT: không nhận hàng được vì không có nơi gửi mã
  const nophone = mk({ phone: '' });
  await dispatcher.post(`/api/delivery/${nophone}/assign`, { user_id: ship1.userId });
  assert.equal((await ship1.post(`/api/delivery/${nophone}/pickup`, {})).data.field, 'recipient_phone');
  assert.equal(status(nophone), 'assigned');
});

test('người nhận từ chối chụp: bắt buộc mã nhận hàng và chữ ký, ghi lý do', async () => {
  const id = mk();
  const code = await toTransit(id);
  const body = (extra) => ({ recipient_name: 'Nguyễn Thị B', relation: 'Bản thân', photo_refused: true, otp: code, ...extra });
  assert.equal((await ship1.post(`/api/delivery/${id}/deliver`, body({ signature: null }))).data.field, 'signature');
  assert.equal((await ship1.post(`/api/delivery/${id}/deliver`, body({ signature: PNG, otp: '000000' === code ? '111111' : '000000' }))).data.field, 'otp');
  const ok = await ship1.post(`/api/delivery/${id}/deliver`, body({ signature: PNG }));
  assert.equal(ok.status, 200, JSON.stringify(ok.data));
  const p = t.db.get('SELECT photo, signature, reason, otp_ok FROM delivery_proofs WHERE id = ?', ok.data.proof_id);
  assert.equal(p.photo, null); assert.ok(p.signature); assert.equal(p.reason, 'photo_refused'); assert.equal(p.otp_ok, 1);
});

test('vị trí mặc định tắt; bật thì lưu một lần ở bằng chứng, không vào dòng thời gian, tự xóa sau 30 ngày', async () => {
  const a = mk(); let code = await toTransit(a);
  const r1 = await ship1.post(`/api/delivery/${a}/deliver`, deliverBody(code));   // máy khách có gửi lat/lng
  const p1 = t.db.get('SELECT lat, lng FROM delivery_proofs WHERE id = ?', r1.data.proof_id);
  assert.equal(p1.lat, null); assert.equal(p1.lng, null);
  assert.equal((await ship1.get('/api/delivery/config/public')).data.capture_gps, 0);
  assert.equal((await t.admin.put('/api/delivery/config', { capture_gps: 1 })).status, 200);
  const b = mk(); code = await toTransit(b);
  const r2 = await ship1.post(`/api/delivery/${b}/deliver`, deliverBody(code));
  assert.equal(t.db.get('SELECT lat FROM delivery_proofs WHERE id = ?', r2.data.proof_id).lat, 10.77);
  assert.ok(t.db.all('SELECT lat, lng FROM delivery_events WHERE delivery_id = ?', b).every(e => e.lat === null && e.lng === null));
  t.db.run('UPDATE delivery_proofs SET at = ? WHERE id = ?', new Date(Date.now() - 40 * 864e5).toISOString().slice(0, 19), r2.data.proof_id);
  svc().delivery.purgeNow();
  const after = t.db.get('SELECT lat, photo FROM delivery_proofs WHERE id = ?', r2.data.proof_id);
  assert.equal(after.lat, null); assert.ok(after.photo);   // vị trí hết hạn 30 ngày, ảnh còn (90 ngày)
  await t.admin.put('/api/delivery/config', { capture_gps: 0 });
});

test('giữ ảnh do khiếu nại: không tự xóa; bỏ giữ thì xóa được', async () => {
  const id = mk(); const code = await toTransit(id);
  const pid = (await ship1.post(`/api/delivery/${id}/deliver`, deliverBody(code))).data.proof_id;
  const old = '2020-01-01T00:00:00';
  t.db.run('UPDATE delivery_proofs SET at = ? WHERE id = ?', old, pid);
  assert.equal((await ship1.post(`/api/delivery/${id}/proofs/${pid}/hold`, { reason: 'khách khiếu nại' })).status, 403);   // người giao không giữ/bỏ giữ
  assert.equal((await manager.post(`/api/delivery/${id}/proofs/${pid}/hold`, {})).data.field, 'reason');
  assert.equal((await manager.post(`/api/delivery/${id}/proofs/${pid}/hold`, { reason: 'khách khiếu nại thiếu thuốc' })).status, 200);
  svc().delivery.purgeNow();
  assert.ok(t.db.get('SELECT photo FROM delivery_proofs WHERE id = ?', pid).photo);
  assert.ok(t.db.get("SELECT 1 AS x FROM audit_log WHERE action = 'delivery.proof_hold' AND entity_id = ?", String(pid)));
  await manager.post(`/api/delivery/${id}/proofs/${pid}/hold`, { hold: false });
  svc().delivery.purgeNow();
  assert.equal(t.db.get('SELECT photo FROM delivery_proofs WHERE id = ?', pid).photo, null);
});

test('FX-I B-11: cận trên cho cấu hình giao thuốc (nhập sai mã, hạn mã, số lần giao, số lần gửi lại)', async () => {
  const bad = async (body, field) => { const r = await t.admin.put('/api/delivery/config', body); assert.equal(r.status, 400, JSON.stringify(body)); assert.equal(r.data.field, field); };
  await bad({ otp_max_wrong: 1000000 }, 'otp_max_wrong');
  await bad({ otp_max_wrong: 11 }, 'otp_max_wrong');
  await bad({ otp_ttl_minutes: 1e9 }, 'otp_ttl_minutes');
  await bad({ otp_ttl_minutes: 1441 }, 'otp_ttl_minutes');
  await bad({ max_attempts: 11 }, 'max_attempts');
  await bad({ otp_max_sends: 11 }, 'otp_max_sends');
  await bad({ otp_max_wrong: 0 }, 'otp_max_wrong');
  await bad({ overdue_hours: 100000 }, 'overdue_hours');
  assert.equal((await t.admin.put('/api/delivery/config', { otp_max_wrong: 10, otp_ttl_minutes: 1440, max_attempts: 10, otp_max_sends: 10 })).status, 200);
  assert.equal((await t.admin.put('/api/delivery/config', { otp_max_wrong: 5, otp_ttl_minutes: 1440, max_attempts: 3, otp_max_sends: 5 })).status, 200);
  // giá trị cũ ngoài cận (lưu trước khi sửa) không còn có hiệu lực
  t.db.run("INSERT INTO delivery_config(key, value) VALUES ('otp_max_wrong', '1000000') ON CONFLICT(key) DO UPDATE SET value = excluded.value");
  assert.equal((await t.admin.get('/api/delivery/config')).data.config.otp_max_wrong, 10);
  t.db.run("INSERT INTO delivery_config(key, value) VALUES ('otp_max_wrong', '5') ON CONFLICT(key) DO UPDATE SET value = excluded.value");
});