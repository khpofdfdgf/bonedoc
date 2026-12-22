// Đợt 5, nhóm GH: hồi quy bảo mật/riêng tư của giao hàng (người giao, đối tác vận chuyển) và cổng đối tác mua thuốc.
// B1 lộ thuốc qua lý do chặn, B2 ghi chú tự do, B4 dò id đơn, B5 dữ liệu đối tác không giới hạn, B8 chi tiết sự kiện hoàn kho.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { start } = require('./helper');

let t, dispatcher, ship1, ship2, n = 0;
const ids = [];
const mk = (o = {}) => t.db.run(`INSERT INTO deliveries(code, branch_id, source_type, source_id, recipient_name, recipient_phone, address, note, courier_note, cod_amount, fee, status, requires_cold)
  VALUES (?,?,?,?,?,?,?,?,?,0,0,?,0)`, 'W5G' + (++n) + '-' + Date.now(), 1, o.source_type ?? 'other', o.source_id ?? null, 'Nguyễn Văn A', '0912345678', '12 Lê Lợi, Quận 1',
  o.note ?? null, o.courier_note ?? null, o.status ?? 'packed').id;
// Đơn thuốc hợp lệ để giao: đã xuất, còn hạn, thuốc thường, bệnh án của lượt khám đã ký (GT-24).
let rxSeq = 0;
const goodRx = () => {
  const k = 'GR' + (++rxSeq) + Date.now() % 100000;
  const pat = t.db.run('INSERT INTO patients(code, full_name) VALUES (?, ?)', 'BN' + k, 'Bệnh nhân ' + k).id;
  const visit = t.db.run('INSERT INTO visits(code, patient_id) VALUES (?, ?)', 'LK' + k, pat).id;
  const e = t.db.run("INSERT INTO clinical_encounters(visit_id, patient_id, status, signed_at) VALUES (?,?,'signed','2026-01-01T00:00:00')", visit, pat).id;
  t.db.run("INSERT INTO clinical_signatures(encounter_id, signed_by, hash) VALUES (?,1,'x')", e);
  const drug = t.db.run("INSERT INTO drugs(code, name, active_ingredient, unit, control_class) VALUES (?, 'Thuốc thường', 'x', 'viên', 'normal')", 'D' + k).id;
  const rx = t.db.run("INSERT INTO prescriptions(code, visit_id, patient_id, doctor_id, rx_type, issued_at, status) VALUES (?,?,?,1,'normal',?, 'dispensed')", 'RX' + k, visit, pat, new Date().toISOString().replace('T', ' ').slice(0, 19)).id;
  t.db.run("INSERT INTO prescription_items(prescription_id, drug_id, quantity, unit) VALUES (?,?,1,'viên')", rx, drug);
  return rx;
};async function mkPartner(name, partner_type, partner_id) {
  if (partner_type === 'logistics' && !t.db.get('SELECT 1 FROM ph_partners WHERE id = ?', partner_id)) t.db.run('INSERT INTO ph_partners(id, code, name, types, active) VALUES (?,?,?,?,1)', partner_id, 'W5L' + partner_id, 'Vận chuyển ' + partner_id, 'logistics');
  const r = await t.admin.post('/api/users', { username: name, full_name: name, password: 'Passw0rd123', kind: 'partner', partner_type, partner_id });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const c = t.client(); await c.post('/api/auth/login', { username: name, password: 'Passw0rd123' });
  await c.post('/api/auth/password', { old_password: 'Passw0rd123', new_password: 'Passw0rd123x' });
  c.userId = r.data.id;
  return c;
}
const partnerRow = (code, types) => t.db.run('INSERT INTO ph_partners(code, name, types, active) VALUES (?,?,?,1)', code, 'Đối tác ' + code, types).id;

before(async () => { t = await start(); dispatcher = await t.login('pharmacist'); ship1 = await t.login('shipper'); ship2 = await t.login('shipper'); });
after(() => t.stop());

test('B1: lý do chặn có thuốc chỉ tới điều phối; người giao nhận lời chung, không classes/mã đơn/tên thuốc', async () => {
  const pat = t.db.run("INSERT INTO patients(code, full_name) VALUES ('BNW5G1', 'Bệnh nhân W5')").id;
  const visit = t.db.run("INSERT INTO visits(code, patient_id) VALUES ('LKW5G1', ?)", pat).id;
  const enc = t.db.run("INSERT INTO clinical_encounters(visit_id, patient_id, status, signed_at) VALUES (?,?,'signed','2026-01-01T00:00:00')", visit, pat).id;
  t.db.run("INSERT INTO clinical_signatures(encounter_id, signed_by, hash) VALUES (?,1,'x')", enc);
  const drug = t.db.run("INSERT INTO drugs(code, name, active_ingredient, unit, control_class) VALUES ('W5N', 'MorphinSecret', 'x', 'viên', 'narcotic')").id;
  const now = new Date().toISOString().replace('T', ' ').slice(0, 19);
  const rx = t.db.run("INSERT INTO prescriptions(code, visit_id, patient_id, doctor_id, rx_type, issued_at, status) VALUES ('RXW5G1', ?, ?, 1, 'narcotic', ?, 'dispensed')", visit, pat, now).id;
  t.db.run("INSERT INTO prescription_items(prescription_id, drug_id, quantity, unit) VALUES (?,?,1,'viên')", rx, drug);
  const rxExp = t.db.run("INSERT INTO prescriptions(code, visit_id, patient_id, doctor_id, rx_type, issued_at, status) VALUES ('RXW5G2', ?, ?, 1, 'normal', '2000-01-01 00:00:00', 'dispensed')", visit, pat).id;
  const d = mk({ source_type: 'prescription', source_id: rx }), dExp = mk({ source_type: 'prescription', source_id: rxExp });
  // điều phối vẫn thấy đủ
  const full = await dispatcher.get(`/api/delivery/${d}`);
  assert.equal(full.status, 200);
  assert.equal(full.data.blocks[0].code, 'controlled_drug'); assert.deepEqual(full.data.blocks[0].classes, ['narcotic']);
  assert.match((await dispatcher.get(`/api/delivery/${dExp}`)).data.blocks[0].message, /RXW5G2/);
  // đơn đã gán trước khi luật chặn có hiệu lực (ép trạng thái bằng CSDL): người giao nhận lời chung
  t.db.run("UPDATE deliveries SET status = 'assigned', assigned_to = ? WHERE id IN (?,?)", ship1.userId, d, dExp);
  for (const id of [d, dExp]) {
    const r = await ship1.get(`/api/delivery/${id}`);
    assert.equal(r.status, 200);
    assert.deepEqual(r.data.blocks, [{ code: 'not_deliverable', message: 'Đơn không giao được, liên hệ điều phối' }]);
    const p = await ship1.post(`/api/delivery/${id}/pickup`, {});
    assert.equal(p.status, 409);
    assert.equal(p.data.error ?? p.data.message ?? '', 'Đơn không giao được, liên hệ điều phối');
    assert.deepEqual(p.data.blocks, [{ code: 'not_deliverable', message: 'Đơn không giao được, liên hệ điều phối' }]);
    assert.ok(!/RXW5|narcotic|psychotropic|MorphinSecret|gây nghiện|hướng thần|quá hạn/i.test(JSON.stringify([r.data, p.data])), JSON.stringify([r.data, p.data]));
  }
  // đối tác vận chuyển cũng vậy
  const vc = await mkPartner('w5g_vc1', 'logistics', 801);
  t.db.run("UPDATE deliveries SET assigned_to = NULL, carrier_partner_id = 801 WHERE id = ?", d);
  const rv = await vc.get(`/api/delivery/${d}`);
  assert.deepEqual(rv.data.blocks, [{ code: 'not_deliverable', message: 'Đơn không giao được, liên hệ điều phối' }]);
  assert.ok(!/RXW5|narcotic|MorphinSecret/.test(JSON.stringify(rv.data)));
});

test('B2: đơn thuốc: người giao chỉ nhận courier_note, không nhận note tự do; đơn đối tác giữ note', async () => {
  const d = mk({ source_type: 'prescription', note: 'bệnh nhân HIV, giao kín đáo', courier_note: 'Gọi trước khi tới', status: 'assigned' });
  t.db.run('UPDATE deliveries SET assigned_to = ? WHERE id = ?', ship1.userId, d);
  const a = await ship1.get(`/api/delivery/${d}`);
  assert.equal(a.data.delivery.note, 'Gọi trước khi tới');
  assert.ok(!/HIV|kín đáo/.test(JSON.stringify(a.data)));
  assert.ok(!/HIV|kín đáo/.test(JSON.stringify((await ship1.get('/api/delivery/mine')).data)));
  const noCn = mk({ source_type: 'prescription', note: 'bệnh nhân HIV', status: 'assigned' });
  t.db.run('UPDATE deliveries SET assigned_to = ? WHERE id = ?', ship1.userId, noCn);
  assert.equal((await ship1.get(`/api/delivery/${noCn}`)).data.delivery.note, null);
  // điều phối thấy cả hai
  const disp = (await dispatcher.get(`/api/delivery/${d}`)).data.delivery;
  assert.equal(disp.note, 'bệnh nhân HIV, giao kín đáo'); assert.equal(disp.courier_note, 'Gọi trước khi tới');
  // điều phối đặt courier_note lúc gán; quá 200 ký tự thì 400
  const p = mk({ source_type: 'prescription', source_id: goodRx(), note: 'ghi chú riêng' });
  assert.equal((await dispatcher.post(`/api/delivery/${p}/assign`, { user_id: ship1.userId, courier_note: 'x'.repeat(201) })).status, 400);
  assert.equal((await dispatcher.post(`/api/delivery/${p}/assign`, { user_id: ship1.userId, courier_note: ' Để ở bảo vệ ' })).status, 200);
  assert.equal(t.db.get('SELECT courier_note FROM deliveries WHERE id = ?', p).courier_note, 'Để ở bảo vệ');
  assert.equal((await ship1.get(`/api/delivery/${p}`)).data.delivery.note, 'Để ở bảo vệ');
  // đóng gói: courier_note quá dài bị chặn trước mọi bước khác
  const long = await dispatcher.post('/api/ph/rx-delivery/999999/pack', { courier_note: 'y'.repeat(201) });
  assert.equal(long.status, 400); assert.equal(long.data.field, 'courier_note');
  // đơn đối tác: note giữ như cũ
  const b2b = mk({ source_type: 'partner_order', note: 'Đơn đối tác DH000001', status: 'assigned' });
  t.db.run('UPDATE deliveries SET assigned_to = ? WHERE id = ?', ship1.userId, b2b);
  assert.equal((await ship1.get(`/api/delivery/${b2b}`)).data.delivery.note, 'Đơn đối tác DH000001');
});

test('B4: người giao / đối tác vận chuyển: đơn của người khác và đơn không tồn tại cùng 404 cùng thân lỗi', async () => {
  const mine = mk({ status: 'assigned' }), other = mk({ status: 'assigned' }), carrier = mk({ status: 'assigned' });
  t.db.run('UPDATE deliveries SET assigned_to = ? WHERE id = ?', ship1.userId, mine);
  t.db.run('UPDATE deliveries SET assigned_to = ? WHERE id = ?', ship2.userId, other);
  t.db.run('UPDATE deliveries SET carrier_partner_id = 802 WHERE id = ?', carrier);
  const vc = await mkPartner('w5g_vc2', 'logistics', 803);
  const calls = [['get', ''], ['post', '/otp'], ['post', '/pickup'], ['post', '/deliver'], ['post', '/fail']];
  for (const who of [ship1, vc]) {
    for (const [m, suffix] of calls) {
      const miss = await who[m](`/api/delivery/99999999${suffix}`, {}), foreign = await who[m](`/api/delivery/${who === ship1 ? other : carrier}${suffix}`, {});
      assert.equal(miss.status, 404, m + suffix);
      assert.deepEqual([foreign.status, foreign.data], [miss.status, miss.data], `${m} ${suffix} phải y hệt đơn không tồn tại`);
    }
  }
  // đơn của chính mình vẫn truy cập được
  assert.equal((await ship1.get(`/api/delivery/${mine}`)).status, 200);
});

test('B5: đối tác mua: giới hạn độ dài ghi chú, tên, lý do hủy; số điện thoại phải hợp lệ', async () => {
  const pid = partnerRow('W5BUY', 'buyer');
  const c = await mkPartner('w5g_buyer', 'buyer', pid);
  const base = { items: [{ drug_id: 1, qty: 1 }] };
  const cases = [
    [{ note: 'n'.repeat(501) }, 'note'], [{ recipient_name: 'a'.repeat(121) }, 'recipient_name'],
    [{ recipient_phone: 'abc' }, 'recipient_phone'], [{ recipient_phone: '1'.repeat(40) }, 'recipient_phone'],
  ];
  for (const [extra, field] of cases) {
    const r = await c.post('/api/ph/portal/orders', { ...base, ...extra });
    assert.equal(r.status, 400, JSON.stringify(extra).slice(0, 60) + ' ' + JSON.stringify(r.data));
    assert.equal(r.data.field, field);
  }
  // đúng giới hạn thì qua bước kiểm này (sau đó có thể bị chặn vì lý do khác, không phải 400 field của ba trường)
  const ok = await c.post('/api/ph/portal/orders', { ...base, note: 'n'.repeat(500), recipient_name: 'a'.repeat(120), recipient_phone: '0912 345 678' });
  assert.ok(!(ok.status === 400 && ['note', 'recipient_name', 'recipient_phone'].includes(ok.data.field)), JSON.stringify(ok.data));
  const cancel = await c.post('/api/ph/portal/orders/1/cancel', { reason: 'z'.repeat(501) });
  assert.equal(cancel.status, 400); assert.equal(cancel.data.field, 'reason');
});

test('B8: return_failed không ghi lời lỗi (có tên thuốc, lô) vào sự kiện; chi tiết vào audit; người giao không thấy lý do tự do của điều phối', async () => {
  const d = mk({ status: 'failed' });
  t.db.run('UPDATE deliveries SET assigned_to = ? WHERE id = ?', ship1.userId, d);
  const svc = t.app.ctx.services, orig = svc.pharmacy;
  svc.pharmacy = { ...(orig || {}), returnDelivery: () => { throw new Error('Thuốc ParacetamolBi lô LOT-9 không nhập lại được'); } };
  try {
    const r = await dispatcher.post(`/api/delivery/${d}/return`, { reason: 'khách HIV từ chối' });
    assert.equal(r.status, 409);   // điều phối vẫn nhận lỗi đầy đủ
  } finally { svc.pharmacy = orig; }
  const evs = t.db.all('SELECT event, detail FROM delivery_events WHERE delivery_id = ?', d);
  assert.equal(evs.find((e) => e.event === 'return_failed').detail, 'Trả hàng không thành công');
  assert.ok(!/ParacetamolBi|LOT-9/.test(JSON.stringify(evs)));
  assert.ok(t.db.get("SELECT 1 AS x FROM audit_log WHERE action = 'delivery.return_failed' AND detail LIKE '%ParacetamolBi%'"));
  // người giao: chỉ sự kiện của luồng giao kèm chi tiết; lý do hoàn/hủy (tự do) bị ẩn
  const seen = (await ship1.get(`/api/delivery/${d}`)).data.events;
  assert.ok(seen.length >= 2);
  for (const e of seen.filter((x) => ['return', 'return_failed'].includes(x.event))) assert.equal(e.detail, null);
  assert.ok(!/HIV|ParacetamolBi/.test(JSON.stringify(seen)));
  assert.ok((await dispatcher.get(`/api/delivery/${d}`)).data.events.some((e) => e.event === 'return' && /HIV/.test(e.detail)), 'điều phối vẫn thấy lý do');
});
