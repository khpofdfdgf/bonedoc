// Đợt 9, nhóm GH (giao thuốc): chuỗi lạnh (GT-25), đơn thuốc đã ký / còn hạn (GT-24), thuốc kiểm soát đặc biệt cho đơn đối tác / bán lẻ (GT-23),
// mã hết hạn, client_ref chống bấm trùng, /mine from-to, tệp hóa đơn của đối tác mua thuốc.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { start } = require('./helper');
const DL = require('../modules/delivery/lib');

let t, n = 0, dispatcher, ship1, ship2;
const JPEG = (bytes = 2000) => 'data:image/jpeg;base64,' + Buffer.concat([Buffer.from([0xFF, 0xD8, 0xFF, 0xE0]), Buffer.alloc(bytes, 7)]).toString('base64');
const PNG = 'data:image/png;base64,' + Buffer.concat([Buffer.from([0x89, 0x50, 0x4E, 0x47]), Buffer.alloc(300, 1)]).toString('base64');
const svc = () => t.app.ctx.services;
const lastCode = (id) => {
  const m = svc().delivery.mockOutbox().filter(x => x.delivery_id === id).pop();
  assert.ok(m, 'phải có tin nhắn mã nhận hàng');
  return /(\d{6})/.exec(m.text)[1];
};
const mk = (o = {}) => t.db.run(`INSERT INTO deliveries(code, branch_id, source_type, source_id, recipient_name, recipient_phone, address, cod_amount, fee, status, requires_cold)
  VALUES (?,?,?,?,?,?,?,?,?,?,?)`, 'G9' + (++n) + '-' + Date.now(), 1, o.source_type ?? 'other', o.source_id ?? null, 'Nguyễn Văn A', '0912345678', '12 Lê Lợi, Quận 1', 0, 15000, o.status ?? 'packed', o.cold ? 1 : 0).id;
const deliverBody = (otp, extra = {}) => ({ photo: JPEG(), signature: PNG, recipient_name: 'Nguyễn Thị B', relation: 'Vợ/chồng', otp, notice_ack: true, ...extra });
const status = (id) => t.db.get('SELECT status FROM deliveries WHERE id = ?', id).status;
const events = (id, ev) => t.db.all('SELECT detail FROM delivery_events WHERE delivery_id = ? AND event = ?', id, ev).map(e => JSON.parse(e.detail));
const localIso = (d) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 19);

// Đơn thuốc: bệnh án của lượt khám đã ký (GT-24). opts.sign=false: chưa ký. opts.cls: nhóm kiểm soát của thuốc. opts.issued: ngày kê.
let seq = 0;
function rxOf({ sign = true, cls = 'normal', issued, status: st = 'dispensed' } = {}) {
  const k = 'G9R' + (++seq) + Date.now() % 100000;
  const pat = t.db.run('INSERT INTO patients(code, full_name) VALUES (?, ?)', 'BN' + k, 'Bệnh nhân ' + k).id;
  const visit = t.db.run('INSERT INTO visits(code, patient_id) VALUES (?, ?)', 'LK' + k, pat).id;
  let enc = null;
  if (sign) {
    enc = t.db.run("INSERT INTO clinical_encounters(visit_id, patient_id, status, signed_at) VALUES (?,?,'signed','2026-01-01T00:00:00')", visit, pat).id;
    t.db.run("INSERT INTO clinical_signatures(encounter_id, signed_by, hash) VALUES (?,1,'x')", enc);
  } else t.db.run("INSERT INTO clinical_encounters(visit_id, patient_id, status) VALUES (?,?,'completed')", visit, pat);
  const drug = t.db.run('INSERT INTO drugs(code, name, active_ingredient, unit, control_class) VALUES (?,?,?,?,?)', 'D' + k, 'Thuốc ' + k, 'x', 'viên', cls).id;
  const rx = t.db.run('INSERT INTO prescriptions(code, visit_id, patient_id, doctor_id, rx_type, issued_at, status) VALUES (?,?,?,1,?,?,?)', 'RX' + k, visit, pat, 'normal',
    issued ?? new Date().toISOString().replace('T', ' ').slice(0, 19), st).id;
  t.db.run("INSERT INTO prescription_items(prescription_id, drug_id, quantity, unit) VALUES (?,?,1,'viên')", rx, drug);
  return { rx, visit, enc, drug };
}

before(async () => {
  t = await start();
  dispatcher = await t.login('pharmacist');
  ship1 = await t.login('shipper');
  ship2 = await t.login('shipper');
});
after(() => t.stop());

// Gán và nhận hàng (đơn thường); trả mã nhận hàng.
async function toTransit(id, who = ship1, pick = {}) {
  const a = await dispatcher.post(`/api/delivery/${id}/assign`, { user_id: who.userId });
  assert.equal(a.status, 200, JSON.stringify(a.data));
  const p = await who.post(`/api/delivery/${id}/pickup`, pick);
  assert.equal(p.status, 200, JSON.stringify(p.data));
  return lastCode(id);
}

test('GT-25: cột nhiệt độ thêm bằng migrate, đơn cũ để trống, chạy lại migrate không mất dữ liệu', () => {
  const old = mk({ cold: true });
  for (const c of ['temp_pickup', 'temp_pickup_reason', 'temp_deliver', 'temp_deliver_reason']) assert.ok(t.db.hasColumn('deliveries', c), c);
  assert.equal(t.db.get('SELECT temp_pickup, temp_deliver FROM deliveries WHERE id = ?', old).temp_pickup, null);
  t.db.run('UPDATE deliveries SET temp_pickup = 4.5, temp_pickup_reason = ? WHERE id = ?', 'giữ', old);
  require('../modules/delivery/schema').migrate(t.db);
  assert.deepEqual({ ...t.db.get('SELECT temp_pickup, temp_pickup_reason FROM deliveries WHERE id = ?', old) }, { temp_pickup: 4.5, temp_pickup_reason: 'giữ' });
  assert.ok(t.db.get("SELECT name FROM sqlite_master WHERE name = 'delivery_client_refs'"));
});

test('GT-25: parseTemp chỉ nhận số có tối đa một chữ số thập phân; ngoài 2-8 là ngoài khoảng', () => {
  const fails = [];
  const f = (s, m) => { fails.push([s, m]); throw new Error(m); };   // như q.fail: ném lỗi
  const P = (v) => { try { return DL.parseTemp(f, v, 'x'); } catch { return undefined; } };
  assert.equal(P('5'), 5); assert.equal(P('5.5'), 5.5); assert.equal(P('5,5'), 5.5); assert.equal(P(-3), -3);
  assert.deepEqual(fails, []);
  for (const bad of ['', 'abc', '5.55', '5.', '.5', '100', '-41', '1e1', null]) { fails.length = 0; assert.equal(P(bad), undefined); assert.equal(fails.length, 1, String(bad)); }
  assert.deepEqual([1.9, 2, 5, 8, 8.1].map(DL.tempOut), [true, false, false, false, true]);
});

test('GT-25: đơn lạnh bắt buộc nhiệt độ lúc nhận; ngoài 2-8 °C bắt lý do, ghi sự kiện, cảnh báo điều phối', async () => {
  const id = mk({ cold: true });
  assert.equal((await dispatcher.post(`/api/delivery/${id}/assign`, { user_id: ship1.userId })).status, 200);
  const cfg = (await ship1.get('/api/delivery/config/public')).data;
  assert.equal(cfg.cold_min, 2); assert.equal(cfg.cold_max, 8); assert.equal(cfg.cold_max_hours, 4);
  const no = await ship1.post(`/api/delivery/${id}/pickup`, { cold_ack: true });
  assert.equal(no.status, 400); assert.equal(no.data.field, 'temp_c');
  assert.equal((await ship1.post(`/api/delivery/${id}/pickup`, { cold_ack: true, temp_c: '5.55' })).data.field, 'temp_c');
  assert.equal((await ship1.post(`/api/delivery/${id}/pickup`, { cold_ack: true, temp_c: 'lạnh' })).data.field, 'temp_c');
  const out = await ship1.post(`/api/delivery/${id}/pickup`, { cold_ack: true, temp_c: 12 });
  assert.equal(out.status, 400); assert.equal(out.data.field, 'temp_reason'); assert.equal(out.data.out_of_range, true);
  assert.equal((await ship1.post(`/api/delivery/${id}/pickup`, { cold_ack: true, temp_c: 12, temp_reason: 'ab' })).status, 400, 'lý do quá ngắn');
  assert.equal(status(id), 'assigned', 'lỗi không đổi trạng thái');
  const ok = await ship1.post(`/api/delivery/${id}/pickup`, { cold_ack: true, temp_c: 12.5, temp_reason: 'Mở thùng lâu ở cửa hàng' });
  assert.equal(ok.status, 200, JSON.stringify(ok.data));
  assert.ok(ok.data.warnings.some(w => w.code === 'cold_temp_out'));
  const row = t.db.get('SELECT temp_pickup, temp_pickup_reason FROM deliveries WHERE id = ?', id);
  assert.equal(row.temp_pickup, 12.5); assert.equal(row.temp_pickup_reason, 'Mở thùng lâu ở cửa hàng');
  assert.deepEqual(events(id, 'cold_temp').map(e => [e.when, e.temp, e.out]), [['pickup', 12.5, true]]);
  assert.equal(events(id, 'cold_alert')[0].kind, 'temp_out');
  assert.ok(t.db.get("SELECT 1 FROM audit_log WHERE action = 'delivery.cold_alert'"));
  // điều phối thấy cảnh báo, lý do, thống kê; người giao không thấy lý do tự do trong cảnh báo
  const det = (await dispatcher.get(`/api/delivery/${id}`)).data;
  assert.equal(det.cold_alerts[0].code, 'cold_temp_out'); assert.equal(det.cold_alerts[0].reason, 'Mở thùng lâu ở cửa hàng');
  assert.equal(det.delivery.cold.temp_pickup, 12.5);
  assert.ok((await dispatcher.get('/api/delivery/stats')).data.cold_alerts >= 1);
  assert.ok((await dispatcher.get('/api/delivery/list')).data.find(x => x.id === id).cold.alerts.length >= 1);
  const mine = (await ship1.get(`/api/delivery/${id}`)).data;
  assert.equal(mine.delivery.cold.temp_pickup_reason, undefined);
  assert.ok(!('reason' in (mine.delivery.cold.alerts[0] || {})));
});

test('GT-25: đơn lạnh trong khoảng 2-8 °C không cảnh báo; lúc giao cũng bắt buộc; quá giờ vận chuyển thì cảnh báo, không chặn', async () => {
  const id = mk({ cold: true });
  await dispatcher.post(`/api/delivery/${id}/assign`, { user_id: ship1.userId });
  const p = await ship1.post(`/api/delivery/${id}/pickup`, { cold_ack: true, temp_c: 2 });   // 2 là biên trong
  assert.equal(p.status, 200); assert.ok(!p.data.warnings.some(w => w.code === 'cold_temp_out'));
  const code = lastCode(id);
  assert.equal(events(id, 'cold_alert').length, 0);
  // thiếu nhiệt độ lúc giao: 400 và KHÔNG tốn lần thử mã
  const miss = await ship1.post(`/api/delivery/${id}/deliver`, deliverBody(code));
  assert.equal(miss.status, 400); assert.equal(miss.data.field, 'temp_c');
  assert.equal((await ship1.post(`/api/delivery/${id}/deliver`, deliverBody('000000', { temp_c: 5 }))).status, 400);   // mã sai: tính 1 lần
  assert.equal(t.db.get('SELECT wrong FROM delivery_otp WHERE delivery_id = ?', id).wrong, 1, 'chỉ mã sai mới tính lần thử');
  assert.equal((await ship1.post(`/api/delivery/${id}/deliver`, deliverBody(code, { temp_c: 9 }))).data.field, 'temp_reason');
  // đã vận chuyển 5 giờ: giao được nhưng báo điều phối
  t.db.run('UPDATE deliveries SET picked_at = ? WHERE id = ?', localIso(new Date(Date.now() - 5 * 3600e3)), id);
  const live = (await dispatcher.get(`/api/delivery/${id}`)).data;
  assert.ok(live.cold_alerts.some(a => a.code === 'cold_transit_over'), 'đang giao quá 4 giờ: điều phối thấy cảnh báo');
  const done = await ship1.post(`/api/delivery/${id}/deliver`, deliverBody(code, { temp_c: 9.5, temp_reason: 'Đá trong thùng đã tan' }));
  assert.equal(done.status, 200, JSON.stringify(done.data));
  assert.deepEqual(done.data.warnings.map(w => w.code).sort(), ['cold_temp_out', 'cold_transit_over']);
  const row = t.db.get('SELECT temp_pickup, temp_deliver, temp_deliver_reason FROM deliveries WHERE id = ?', id);
  assert.deepEqual({ ...row }, { temp_pickup: 2, temp_deliver: 9.5, temp_deliver_reason: 'Đá trong thùng đã tan' });
  assert.deepEqual(events(id, 'cold_alert').map(e => e.kind).sort(), ['temp_out', 'transit_over']);
  assert.equal(events(id, 'cold_alert').find(e => e.kind === 'transit_over').max_hours, 4);
  assert.ok((await dispatcher.get(`/api/delivery/${id}`)).data.cold_alerts.some(a => a.code === 'cold_transit_over'));
});

test('GT-25: giờ vận chuyển tối đa chỉnh được ở cấu hình; đơn không lạnh bỏ qua trường nhiệt độ', async () => {
  const mgr = await t.login('manager');
  assert.equal((await mgr.put('/api/delivery/config', { cold_max_hours: 0 })).status, 400);
  assert.equal((await mgr.put('/api/delivery/config', { cold_max_hours: 73 })).status, 400);
  assert.equal((await mgr.put('/api/delivery/config', { cold_max_hours: 2 })).data.config.cold_max_hours, 2);
  const id = mk({ cold: true });
  await dispatcher.post(`/api/delivery/${id}/assign`, { user_id: ship2.userId });
  await ship2.post(`/api/delivery/${id}/pickup`, { cold_ack: true, temp_c: 5 });
  t.db.run('UPDATE deliveries SET picked_at = ? WHERE id = ?', localIso(new Date(Date.now() - 3 * 3600e3)), id);
  assert.ok((await dispatcher.get(`/api/delivery/${id}`)).data.cold_alerts.some(a => a.code === 'cold_transit_over'), '3 giờ > 2 giờ cấu hình');
  assert.equal((await mgr.put('/api/delivery/config', { cold_max_hours: 4 })).status, 200);
  assert.equal((await dispatcher.get(`/api/delivery/${id}`)).data.cold_alerts.length, 0);
  const plain = mk();
  const code = await toTransit(plain, ship1, { temp_c: 99, temp_reason: 'x' });   // đơn thường: không kiểm, không lưu
  assert.equal(t.db.get('SELECT temp_pickup FROM deliveries WHERE id = ?', plain).temp_pickup, null);
  assert.equal((await ship1.post(`/api/delivery/${plain}/deliver`, deliverBody(code, { temp_c: 'rác' }))).status, 200);
});

test('GT-24: đơn thuốc chưa ký bị chặn; ký rồi giao được; hết hiệu lực bị chặn; số ngày và cờ chỉnh được', async () => {
  const mgr = await t.login('manager');
  const u = rxOf({ sign: false });
  const dU = mk({ source_type: 'prescription', source_id: u.rx });
  const r = await dispatcher.post(`/api/delivery/${dU}/assign`, { user_id: ship1.userId });
  assert.equal(r.status, 409); assert.equal(r.data.blocks[0].code, 'rx_unsigned'); assert.match(r.data.blocks[0].message, /chưa được bác sĩ ký/);
  assert.equal(status(dU), 'packed');
  assert.equal(svc().clinicalSign.isSigned({ kind: 'prescription', id: u.rx }).signed, false);
  // điều phối thấy lý do rõ; người giao chỉ thấy lời chung
  assert.equal((await dispatcher.get(`/api/delivery/${dU}`)).data.blocks[0].code, 'rx_unsigned');
  t.db.run("UPDATE deliveries SET status = 'assigned', assigned_to = ? WHERE id = ?", ship1.userId, dU);
  const g = await ship1.get(`/api/delivery/${dU}`);
  assert.deepEqual(g.data.blocks, [{ code: 'not_deliverable', message: 'Đơn không giao được, liên hệ điều phối' }]);
  assert.equal((await ship1.post(`/api/delivery/${dU}/pickup`, {})).status, 409);
  t.db.run("UPDATE deliveries SET status = 'packed', assigned_to = NULL WHERE id = ?", dU);
  // bác sĩ ký bệnh án (mô phỏng): hết chặn
  const e = t.db.get('SELECT id FROM clinical_encounters WHERE visit_id = ?', u.visit).id;
  t.db.run("UPDATE clinical_encounters SET status = 'signed', signed_at = '2026-01-02T00:00:00' WHERE id = ?", e);
  assert.equal(svc().clinicalSign.isSigned({ kind: 'prescription', id: u.rx }).signed, false, 'status signed mà chưa có dòng chữ ký: chưa tính là đã ký');
  t.db.run("INSERT INTO clinical_signatures(encounter_id, signed_by, hash) VALUES (?,1,'x')", e);
  const s = svc().clinicalSign.isSigned({ kind: 'prescription', id: u.rx });
  assert.deepEqual([s.signed, s.signed_at, s.encounter_id], [true, '2026-01-02T00:00:00', e]);
  assert.equal((await dispatcher.post(`/api/delivery/${dU}/assign`, { user_id: ship1.userId })).status, 200);
  // loại khác và id lạ
  assert.equal(svc().clinicalSign.isSigned({ kind: 'lab', id: 1 }).signed, false);
  assert.equal(svc().clinicalSign.isSigned({ kind: 'prescription', id: 99999999 }).reason, 'not_found');
  // hết hiệu lực
  const old = rxOf({ issued: '2020-01-01 08:00:00' });
  const o = await dispatcher.post(`/api/delivery/${mk({ source_type: 'prescription', source_id: old.rx })}/assign`, { user_id: ship1.userId });
  assert.equal(o.status, 409); assert.equal(o.data.blocks[0].code, 'rx_expired');
  // chỉnh số ngày hiệu lực: đơn kê 4 ngày trước, hạn 2 ngày thì hết, hạn 7 ngày thì còn
  const three = rxOf({ issued: new Date(Date.now() - 4 * 86400e3).toISOString().replace('T', ' ').slice(0, 19) });   // 4 ngày trước (không phụ thuộc giờ trong ngày)
  const dT = mk({ source_type: 'prescription', source_id: three.rx });
  assert.equal((await mgr.put('/api/delivery/config', { prescription_valid_days: 2 })).data.config.prescription_valid_days, 2);
  assert.equal((await dispatcher.post(`/api/delivery/${dT}/assign`, { user_id: ship1.userId })).data.blocks[0].code, 'rx_expired');
  assert.equal((await mgr.put('/api/delivery/config', { prescription_valid_days: 0 })).status, 400);
  assert.equal((await mgr.put('/api/delivery/config', { prescription_valid_days: 7 })).status, 200);
  assert.equal((await dispatcher.post(`/api/delivery/${dT}/assign`, { user_id: ship1.userId })).status, 200);
  // tắt bắt buộc ký (cấu hình): đơn chưa ký giao được
  const u2 = rxOf({ sign: false });
  const d2 = mk({ source_type: 'prescription', source_id: u2.rx });
  assert.equal((await mgr.put('/api/delivery/config', { require_signed_rx: 0 })).status, 200);
  assert.equal((await dispatcher.post(`/api/delivery/${d2}/assign`, { user_id: ship1.userId })).status, 200);
  assert.equal((await mgr.put('/api/delivery/config', { require_signed_rx: 1, prescription_valid_days: 5 })).status, 200);
  // không có dịch vụ ký: không biết nên chặn an toàn
  const keep = svc().clinicalSign; delete svc().clinicalSign;
  try {
    const d3 = mk({ source_type: 'prescription', source_id: rxOf().rx });
    const r3 = await dispatcher.post(`/api/delivery/${d3}/assign`, { user_id: ship1.userId });
    assert.equal(r3.status, 409); assert.equal(r3.data.blocks[0].code, 'rx_sign_unknown');
  } finally { svc().clinicalSign = keep; }
});

test('GT-23: đơn đối tác mua thuốc có thuốc kiểm soát đặc biệt hoặc không rõ thuốc thì chặn; đơn bán lẻ cần dược trả lời', async () => {
  const pid = t.db.run("INSERT INTO ph_partners(code, name, types, active) VALUES ('G9P1', 'Nhà thuốc G9', 'buyer', 1)").id;
  const order = (cls) => {
    const o = t.db.run("INSERT INTO ph_b2b_orders(code, partner_id, status, created_at) VALUES (?,?,'packed',?)", 'G9O' + (++seq) + Date.now() % 100000, pid, '2026-01-01T00:00:00').id;
    if (cls) {
      const d = t.db.run('INSERT INTO drugs(code, name, active_ingredient, unit, control_class) VALUES (?,?,?,?,?)', 'G9D' + (++seq) + Date.now() % 100000, 'Thuốc ' + cls, 'x', 'viên', cls).id;
      t.db.run('INSERT INTO ph_b2b_order_items(order_id, drug_id, qty, list_price, unit_price, discount_pct, line_total) VALUES (?,?,1,1000,1000,0,1000)', o, d);
    }
    return o;
  };
  const assign = async (source_type, source_id) => dispatcher.post(`/api/delivery/${mk({ source_type, source_id })}/assign`, { user_id: ship1.userId });
  const bad = await assign('partner_order', order('psychotropic'));
  assert.equal(bad.status, 409); assert.equal(bad.data.blocks[0].code, 'controlled_drug'); assert.deepEqual(bad.data.blocks[0].classes, ['psychotropic']);
  assert.equal((await assign('partner_order', order('normal'))).status, 200, 'đơn thuốc thường qua');
  const none = await assign('partner_order', order(null));
  assert.equal(none.status, 409); assert.equal(none.data.blocks[0].code, 'unknown_content'); assert.match(none.data.blocks[0].message, /chặn để an toàn/i);
  assert.equal((await assign('partner_order', 99999999)).data.blocks[0].code, 'unknown_content');
  assert.equal((await assign('partner_order', null)).data.blocks[0].code, 'unknown_content');
  // bán lẻ: dược chưa trả lời được -> chặn; trả mảng rỗng -> qua; trả nhóm bị chặn -> chặn
  const retail = async (id = null) => assign('retail', id);
  assert.equal((await retail()).data.blocks[0].code, 'unknown_content');
  // dịch vụ thật của dược (Đợt 9): đọc thuốc trong hóa đơn bán lẻ ph_sales / ph_sale_items
  const sale = (cls) => {
    const drug = t.db.run("INSERT INTO drugs(code, name, active_ingredient, unit, control_class) VALUES (?, ?, 'x', 'viên', ?)", 'BL' + (++n) + '-' + Date.now(), 'Thuốc bán lẻ ' + cls, cls).id;
    const s = t.db.run("INSERT INTO ph_sales(code, branch_id, at, subtotal, total, created_by) VALUES (?, 1, ?, 1000, 1000, 1)", 'HDBL' + (++n) + '-' + Date.now(), new Date().toISOString()).id;
    t.db.run('INSERT INTO ph_sale_items(sale_id, drug_id, batch_id, qty, unit_price, line_total) VALUES (?,?,?,?,?,?)', s, drug, 1, 1, 1000, 1000);
    return s;
  };
  assert.equal((await retail(sale('normal'))).status, 200, 'bán lẻ thuốc thường: giao được');
  assert.equal((await retail(sale('narcotic'))).data.blocks[0].code, 'controlled_drug', 'bán lẻ thuốc gây nghiện: chặn');
  assert.equal((await retail(99999999)).data.blocks[0].code, 'unknown_content', 'hóa đơn không có: chặn an toàn');
  const realPharmacy = svc().pharmacy;
  svc().pharmacy = { deliveryControlClasses: () => [] };
  try {
    assert.equal((await retail()).status, 200);
    svc().pharmacy = { deliveryControlClasses: () => ['narcotic'] };
    assert.equal((await retail()).data.blocks[0].code, 'controlled_drug');
    svc().pharmacy = { deliveryControlClasses: () => { throw new Error('lỗi'); } };
    assert.equal((await retail()).data.blocks[0].code, 'unknown_content', 'dược lỗi thì không biết, chặn an toàn');
  } finally { svc().pharmacy = realPharmacy; }
  // người giao không biết lý do (không lộ nhóm thuốc)
  const dd = mk({ source_type: 'partner_order', source_id: order('narcotic'), status: 'assigned' });
  t.db.run('UPDATE deliveries SET assigned_to = ? WHERE id = ?', ship1.userId, dd);
  const g = await ship1.get(`/api/delivery/${dd}`);
  assert.deepEqual(g.data.blocks, [{ code: 'not_deliverable', message: 'Đơn không giao được, liên hệ điều phối' }]);
  assert.ok(!/narcotic|psychotropic|Thuốc/.test(JSON.stringify(g.data)));
  assert.equal((await ship1.post(`/api/delivery/${dd}/pickup`, {})).status, 409);
});

test('mã nhận hàng hết hạn: trả lời riêng, không lộ mã, không tính nhập sai', async () => {
  const id = mk();
  const code = await toTransit(id);
  t.db.run("UPDATE delivery_otp SET expires_at = '2000-01-01T00:00:00' WHERE delivery_id = ?", id);
  for (const otp of [code, '000000']) {   // đúng hay sai đều cùng một lời: không cho dò mã
    const r = await ship1.post(`/api/delivery/${id}/deliver`, deliverBody(otp));
    assert.equal(r.status, 409);
    assert.equal(r.data.error, 'Mã đã hết hạn. Bấm Gửi lại mã.');
    assert.equal(r.data.expired, true); assert.equal(r.data.code, 'otp_expired');
    assert.ok(!JSON.stringify(r.data).includes(code));
  }
  assert.equal(t.db.get('SELECT wrong FROM delivery_otp WHERE delivery_id = ?', id).wrong, 0);
  assert.equal(status(id), 'in_transit');
  t.db.run("UPDATE delivery_otp SET last_send_at = '2000-01-01T00:00:00' WHERE delivery_id = ?", id);
  const re = await ship1.post(`/api/delivery/${id}/otp`, {});
  assert.equal(re.status, 200); assert.ok(!JSON.stringify(re.data).match(/\b\d{6}\b/), 'trả lời gửi lại không chứa mã');
  assert.equal((await ship1.post(`/api/delivery/${id}/deliver`, deliverBody(lastCode(id)))).status, 200);
});

test('client_ref: nhận hàng / giao / không giao được: cùng client_ref trả kết quả cũ, khác nội dung thì 409', async () => {
  // nhận hàng
  const id = mk();
  await dispatcher.post(`/api/delivery/${id}/assign`, { user_id: ship1.userId });
  const ref = 'ref-pickup-0001';
  const a = await ship1.post(`/api/delivery/${id}/pickup`, { client_ref: ref });
  assert.equal(a.status, 200); assert.equal(a.data.replayed, undefined);
  const b = await ship1.post(`/api/delivery/${id}/pickup`, { client_ref: ref });
  assert.equal(b.status, 200); assert.equal(b.data.replayed, true); assert.equal(b.data.attempt, 1);
  assert.equal(t.db.get('SELECT attempts FROM deliveries WHERE id = ?', id).attempts, 1, 'không nhận hàng hai lần');
  assert.equal(t.db.all("SELECT 1 FROM delivery_events WHERE delivery_id = ? AND event = 'pickup'", id).length, 1);
  assert.equal((await ship1.post(`/api/delivery/${id}/pickup`, {})).status, 409, 'không có client_ref: hành xử cũ');
  assert.equal((await ship1.post(`/api/delivery/${id}/pickup`, { client_ref: ref, seal_code: 'khác' })).status, 409, 'cùng client_ref, khác nội dung');
  const conflict = await ship1.post(`/api/delivery/${id}/pickup`, { client_ref: ref, seal_code: 'khác' });
  assert.equal(conflict.data.conflict, true); assert.equal(conflict.data.field, 'client_ref');
  // cùng client_ref dùng cho thao tác khác (fail) cũng 409
  assert.equal((await ship1.post(`/api/delivery/${id}/fail`, { client_ref: ref, reason: 'absent', photo: JPEG() })).status, 409);
  assert.equal(status(id), 'in_transit');
  // dạng client_ref
  for (const bad of ['ngắn', 'có dấu cách ở đây', 'x'.repeat(65), 12345678, { a: 1 }]) {
    const r = await ship1.post(`/api/delivery/${id}/fail`, { client_ref: bad, reason: 'absent', photo: JPEG() });
    assert.equal(r.status, 400, JSON.stringify(bad)); assert.equal(r.data.field, 'client_ref');
  }
  assert.equal((await ship1.post(`/api/delivery/${id}/fail`, { client_ref: 'ngắn', reason: 'absent', photo: JPEG() })).data.field, 'client_ref');
  // người khác dùng cùng client_ref: độc lập (và vẫn bị chặn quyền trên đơn của người khác)
  assert.equal((await ship2.post(`/api/delivery/${id}/pickup`, { client_ref: ref })).status, 404);
  // lỗi không được lưu: sửa rồi gửi lại cùng client_ref vẫn được
  const dref = 'ref-deliver-0001', code = lastCode(id);
  const wrong = await ship1.post(`/api/delivery/${id}/deliver`, deliverBody('000000', { client_ref: dref }));
  assert.equal(wrong.status, 400);
  const body = deliverBody(code, { client_ref: dref });
  const d1 = await ship1.post(`/api/delivery/${id}/deliver`, body);
  assert.equal(d1.status, 200, JSON.stringify(d1.data));
  const d2 = await ship1.post(`/api/delivery/${id}/deliver`, body);
  assert.equal(d2.status, 200); assert.equal(d2.data.replayed, true); assert.equal(d2.data.proof_id, d1.data.proof_id);
  assert.equal(t.db.all("SELECT id FROM delivery_proofs WHERE delivery_id = ? AND kind = 'delivered'", id).length, 1, 'không ghi bằng chứng hai lần');
  assert.equal((await ship1.post(`/api/delivery/${id}/deliver`, { ...body, recipient_name: 'Người khác' })).status, 409);
  assert.equal((await ship1.post(`/api/delivery/${id}/deliver`, { ...body, client_ref: 'ref-deliver-0002' })).status, 409, 'client_ref mới: đơn đã giao');
  // không giao được
  const f = mk(); await toTransit(f);
  const fb = { reason: 'absent', photo: JPEG(), note: 'Không có người', client_ref: 'ref-fail-00001' };
  const f1 = await ship1.post(`/api/delivery/${f}/fail`, fb), f2 = await ship1.post(`/api/delivery/${f}/fail`, fb);
  assert.equal(f1.status, 200); assert.equal(f2.status, 200); assert.equal(f2.data.replayed, true); assert.equal(f2.data.proof_id, f1.data.proof_id);
  assert.equal(t.db.all("SELECT id FROM delivery_proofs WHERE delivery_id = ? AND kind = 'failed'", f).length, 1);
  assert.equal((await ship1.post(`/api/delivery/${f}/fail`, { ...fb, note: 'Khác' })).status, 409);
  // dọn client_ref cũ cùng lần xóa ảnh quá hạn
  t.db.run("UPDATE delivery_client_refs SET at = '2000-01-01T00:00:00'");
  svc().delivery.purgeNow();
  assert.equal(t.db.all('SELECT 1 FROM delivery_client_refs').length, 0);
});

test('/mine nhận from / to: kiểm dạng ngày, tối đa 31 ngày, lọc theo ngày cập nhật', async () => {
  const mkAt = (day, st = 'delivered') => { const id = mk({ status: st }); t.db.run('UPDATE deliveries SET assigned_to = ?, updated_at = ? WHERE id = ?', ship2.userId, day + 'T10:00:00', id); return id; };
  const inMar = mkAt('2026-03-10'), edge = mkAt('2026-03-31'), feb = mkAt('2026-02-20'), jan = mkAt('2026-01-05', 'returned');
  const ids = async (qs) => (await ship2.get('/api/delivery/mine' + qs)).data.map(x => x.id).sort((a, b) => a - b);
  assert.deepEqual(await ids('?from=2026-03-01&to=2026-03-31'), [inMar, edge].sort((a, b) => a - b));
  assert.deepEqual(await ids('?from=2026-03-10&to=2026-03-10'), [inMar]);
  assert.deepEqual(await ids('?from=2026-02-01&to=2026-03-01'), [feb], 'ngày cuối 2026-03-01: chưa tới đơn 03-10');
  assert.ok((await ids('?from=2026-01-01&to=2026-01-31')).includes(jan), 'đơn đã hoàn kho cũng có');
  // dạng và giới hạn
  for (const qs of ['?from=2026-3-1&to=2026-03-31', '?from=abc', '?to=2026-13-01', '?from=2026-02-31&to=2026-03-01', '?from=2026-03-31&to=2026-03-01', '?from=&to=2026-03-01', '?from=2026-03-01&to=2026-04-01', '?from=2026-01-01&to=2026-12-31']) {
    const r = await ship2.get('/api/delivery/mine' + qs);
    assert.equal(r.status, 400, qs);
  }
  assert.equal((await ship2.get('/api/delivery/mine?from=2026-03-01&to=2026-03-31')).status, 200, 'đúng 31 ngày');
  // chỉ gửi một đầu: đầu kia mặc định (to = hôm nay, from = to - 30 ngày)
  assert.equal((await ship2.get('/api/delivery/mine?to=2026-03-31')).status, 200);
  assert.deepEqual(await ids('?to=2026-03-31'), [feb, inMar, edge].sort((a, b) => a - b).filter(x => x !== feb), 'to-30 ngày = 03-01: không có đơn tháng 2');
  assert.equal((await ship2.get('/api/delivery/mine?from=2020-01-01')).status, 400, 'từ 2020 đến hôm nay quá 31 ngày');
  // không gửi: hành xử cũ (đơn đang làm + đơn cập nhật hôm nay), không thấy đơn cũ đã giao
  assert.ok(!(await ids('')).includes(inMar));
  // chỉ thấy đơn của mình
  assert.ok(!(await (async () => (await ship1.get('/api/delivery/mine?from=2026-03-01&to=2026-03-31')).data.map(x => x.id))()).includes(inMar));
});

test('đối tác mua thuốc tải tệp hóa đơn của chính mình; đối tác khác / chưa xuất / lạ: 404', async () => {
  const mkBuyer = async (name) => {
    const pid = t.db.run("INSERT INTO ph_partners(code, name, types, active) VALUES (?,?,'buyer',1)", 'G9B' + name, 'Nhà thuốc ' + name).id;
    const r = await t.admin.post('/api/users', { username: 'g9b_' + name, full_name: 'g9b_' + name, password: 'Passw0rd123', kind: 'partner', partner_type: 'buyer', partner_id: pid });
    assert.equal(r.status, 200, JSON.stringify(r.data));
    const c = t.client(); await c.post('/api/auth/login', { username: 'g9b_' + name, password: 'Passw0rd123' });
    await c.post('/api/auth/password', { old_password: 'Passw0rd123', new_password: 'Passw0rd123x' });
    return { pid, c };
  };
  const A = await mkBuyer('a'), B = await mkBuyer('b');
  const order = (pid, code, st = 'packed') => t.db.run("INSERT INTO ph_b2b_orders(code, partner_id, status, invoice_status, created_at, packed_at) VALUES (?,?,?,'issued','2026-01-01T00:00:00','2026-01-01T00:00:00')", code, pid, st).id;
  const inv = (oid, number, xml, state = 'issued') => t.db.run("INSERT INTO fin_invoices(symbol, number, kind, state, total, source, source_id, xml, buyer_name) VALUES ('C26TAA', ?, 'original', ?, 1000, 'partner_order', ?, ?, 'x')", number, state, oid, xml).id;
  const oA = order(A.pid, 'G9HDA1'), oB = order(B.pid, 'G9HDB1'), oNo = order(A.pid, 'G9HDA2'), oDraft = order(A.pid, 'G9HDA3');
  inv(oA, 9001, '<HDon><SoHD>9001</SoHD></HDon>'); inv(oB, 9002, '<HDon><SoHD>9002</SoHD></HDon>'); inv(oDraft, 9003, null, 'draft');
  const own = await A.c.get('/api/ph/portal/invoices/G9HDA1/file');
  assert.equal(own.status, 200); assert.equal(own.data, '<HDon><SoHD>9001</SoHD></HDon>');
  const raw = await fetch(t.base + '/api/ph/portal/invoices/G9HDA1/file', { headers: { cookie: await (async () => { const r = await fetch(t.base + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'clinic' }, body: JSON.stringify({ username: 'g9b_a', password: 'Passw0rd123x' }) }); return r.headers.get('set-cookie').split(';')[0]; })() } });
  assert.equal(raw.status, 200); assert.match(raw.headers.get('content-type'), /xml/); assert.match(raw.headers.get('content-disposition') || '', /HD-C26TAA-9001\.xml/);
  // đơn của đối tác khác, đơn chưa xuất, nháp, mã lạ: cùng 404, cùng thân lỗi
  const miss = await A.c.get('/api/ph/portal/invoices/KHONGCO/file');
  assert.equal(miss.status, 404);
  for (const code of ['G9HDB1', 'G9HDA2', 'G9HDA3']) { const r = await A.c.get('/api/ph/portal/invoices/' + code + '/file'); assert.equal(r.status, 404, code); assert.deepEqual(r.data, miss.data, code + ' phải y hệt mã lạ'); }
  assert.equal((await B.c.get('/api/ph/portal/invoices/G9HDA1/file')).status, 404, 'B không tải được hóa đơn của A');
  assert.equal((await B.c.get('/api/ph/portal/invoices/G9HDB1/file')).status, 200);
  // danh sách hóa đơn cho biết có tệp; nhân viên (không phải đối tác) không dùng được cổng
  const list = (await A.c.get('/api/ph/portal/invoices')).data;
  assert.equal(list.find(x => x.code === 'G9HDA1').has_file, 1); assert.equal(list.find(x => x.code === 'G9HDA2').has_file, 0);
  assert.equal((await dispatcher.get('/api/ph/portal/invoices/G9HDA1/file')).status, 403);
  assert.ok(t.db.get("SELECT 1 FROM audit_log WHERE action = 'invoice_download'"));
});
