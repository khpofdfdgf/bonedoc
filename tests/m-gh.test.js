// Đợt 5, nhóm GH: app Giao hàng trên điện thoại (/m). Phần thuần (nén ảnh, chuẩn hóa dữ liệu, thân yêu cầu), nguồn tin đẩy gh_assigned,
// và các sự thật của máy chủ mà thiết kế mất mạng dựa vào (giao lần 2 phải 409; 409 của /deliver còn nghĩa khác nên không xếp hàng giao).
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { start } = require('./helper');
const SRC = require('../modules/push/sources/gh.js');
const DL = require('../modules/delivery/lib');
const { loadSources } = require('../modules/push/loader');

const imp = (rel) => import(pathToFileURL(path.join(__dirname, '..', 'web', 'src', rel)).href);
const JPEG = (bytes = 2000) => 'data:image/jpeg;base64,' + Buffer.concat([Buffer.from([0xFF, 0xD8, 0xFF, 0xE0]), Buffer.alloc(bytes, 7)]).toString('base64');
const PNG = 'data:image/png;base64,' + Buffer.concat([Buffer.from([0x89, 0x50, 0x4E, 0x47]), Buffer.alloc(300, 1)]).toString('base64');
const CFG = { fail_reasons: DL.FAIL_REASONS, relations: DL.RELATIONS, require_signature: 0 };

// ---------------------------------------------------------------- phần thuần

test('GH: hằng số ảnh của app khớp giới hạn của máy chủ (không lệch)', async () => {
  const C = await imp('staff/gh/core.js');
  assert.equal(C.PHOTO_MAX, DL.PHOTO_MAX);
  assert.equal(C.SIGNATURE_MAX, DL.SIGNATURE_MAX);
  assert.ok(C.PHOTO_TARGET < C.PHOTO_MAX && C.SIGNATURE_TARGET < C.SIGNATURE_MAX);
});

test('GH: dataUrlBytes và fitSide', async () => {
  const C = await imp('staff/gh/core.js');
  assert.equal(C.dataUrlBytes(JPEG(2000)), 2004);
  assert.equal(C.dataUrlBytes('data:image/png;base64,QQ=='), 1);
  assert.equal(C.dataUrlBytes('data:image/png;base64,QUI='), 2);
  assert.equal(C.dataUrlBytes('rác'), 0);
  assert.equal(C.dataUrlBytes(null), 0);
  assert.deepEqual(C.fitSide(4000, 3000, 1280), { w: 1280, h: 960 });
  assert.deepEqual(C.fitSide(3000, 4000, 1280), { w: 960, h: 1280 });
  assert.deepEqual(C.fitSide(400, 300, 1280), { w: 400, h: 300 }, 'không phóng to');
});

test('GH: fitUnder nén dần tới khi dưới giới hạn, ảnh nén được nhận bởi máy chủ', async () => {
  const C = await imp('staff/gh/core.js');
  const steps = C.compressSteps();
  assert.equal(steps.length, 20);
  assert.deepEqual(steps[0], { side: 1280, quality: 0.8 });
  // bộ mã hóa giả: kích thước tỷ lệ cạnh * chất lượng; ảnh gốc "10 MB"
  const tried = [];
  const encode = ({ side, quality }) => { tried.push([side, quality]); return JPEG(Math.round(side * side * quality * 0.75)); };
  const out = await C.fitUnder(encode, steps, C.PHOTO_TARGET);
  const n = C.dataUrlBytes(out);
  assert.ok(n <= C.PHOTO_TARGET && n <= DL.PHOTO_MAX);
  assert.ok(tried.length > 1, 'bước đầu quá lớn, phải thử tiếp');
  const first = C.dataUrlBytes(JPEG(Math.round(1280 * 1280 * 0.8 * 0.75)));
  assert.ok(first > C.PHOTO_TARGET);
  // máy chủ chấp nhận đúng ảnh này (checkImage)
  const fails = [];
  assert.equal(DL.checkImage((s) => fails.push(s), out, { field: 'photo', label: 'Ảnh', max: DL.PHOTO_MAX }), out);
  assert.deepEqual(fails, []);
  // không bước nào đủ nhỏ: ném lỗi tiếng Việt
  await assert.rejects(() => C.fitUnder(() => JPEG(2e6), steps, C.PHOTO_TARGET), /quá lớn/);
  // bộ mã hóa trả rác: coi như không đạt
  await assert.rejects(() => C.fitUnder(() => 'x', [{}], 100), /quá lớn/);
  // bộ mã hóa async cũng được
  assert.ok(await C.fitUnder(async () => JPEG(10), [{}], 100));
});

test('GH: normalizeOrder chỉ giữ trường người giao cần, bỏ ghi chú đơn thuốc, không lộ tên thuốc/chẩn đoán', async () => {
  const C = await imp('staff/gh/core.js');
  const raw = { id: 7, code: 'GHT-1', status: 'assigned', source_type: 'prescription', recipient_name: ' Lê Thị A ', recipient_phone: '0912345678', address: '12 Lê Lợi',
    note: 'Amoxicillin 500mg - viêm phổi', courier_note: 'Gọi trước khi tới', cod_amount: '150000', requires_cold: 1, has_seal: 1, overdue: false, scheduled_at: '2026-12-22T09:30', attempts: 0, max_attempts: 3,
    items: [{ name: 'Amoxicillin' }], diagnosis: 'Viêm phổi' };
  const o = C.normalizeOrder(raw);
  assert.equal(o.recipient, 'Lê Thị A'); assert.equal(o.cod, 150000); assert.equal(o.cold, true); assert.equal(o.hasSeal, true);
  assert.equal(o.note, 'Gọi trước khi tới', 'đơn thuốc chỉ hiện ghi chú cho người giao');
  assert.equal(C.normalizeOrder({ ...raw, courier_note: null }).note, '');
  assert.ok(!/Amoxicillin|viêm|diagnos|items/i.test(JSON.stringify(o)));
  assert.equal(C.normalizeOrder({ ...raw, source_type: 'partner_order', note: 'Đơn đối tác DH1' }).note, 'Đơn đối tác DH1');
  assert.equal(C.normalizeOrder(null).cod, 0);
  assert.equal(C.normalizeOrder({ cod_amount: -5 }).cod, 0);
});

test('GH: sắp xếp đơn (đang giao, quá hạn, giờ hẹn) và tách cần làm / đã xong', async () => {
  const C = await imp('staff/gh/core.js');
  const mk = (id, o) => ({ id, code: 'C' + id, status: 'assigned', ...o });
  const list = [mk(1, { scheduled_at: '2026-12-22T15:00' }), mk(2, {}), mk(3, { scheduled_at: '2026-12-22T09:00' }), mk(4, { status: 'in_transit' }), mk(5, { overdue: true, scheduled_at: '2026-12-22T20:00' }),
    mk(6, { status: 'delivered', updated_at: '2026-12-22 08:00' }), mk(7, { status: 'failed', updated_at: '2026-12-22 10:00' }), mk(8, { status: 'cancelled' })];
  const { todo, done } = C.splitOrders(list);
  assert.deepEqual(todo.map((o) => o.id), [4, 5, 3, 1, 2]);
  assert.deepEqual(done.map((o) => o.id), [7, 6], 'mới nhất trước; đơn hủy không hiện');
  assert.deepEqual(C.splitOrders(null), { todo: [], done: [] });
});

test('GH: buildDeliverBody kiểm như máy chủ rồi dựng thân yêu cầu', async () => {
  const C = await imp('staff/gh/core.js');
  const ok = { otp: '123456', name: 'Nguyễn Thị B', relation: 'Con', photo: JPEG(), ack: true, signature: PNG };
  const r = C.buildDeliverBody(ok, CFG);
  assert.equal(r.ok, true);
  assert.deepEqual(Object.keys(r.body).sort(), ['notice_ack', 'otp', 'photo', 'photo_refused', 'recipient_name', 'relation', 'signature']);
  assert.equal(r.body.notice_ack, true); assert.equal(r.body.photo_refused, false);
  const field = (o, c = CFG) => { const x = C.buildDeliverBody({ ...ok, ...o }, c); assert.equal(x.ok, false); return x.field; };
  assert.equal(field({ name: ' a ' }), 'recipient_name');
  assert.equal(field({ relation: '' }), 'relation');
  assert.equal(field({ otp: '12ab56' }), 'otp');
  assert.equal(field({ otp: '12345' }), 'otp');
  assert.equal(field({ photo: null }), 'photo');
  assert.equal(field({ ack: false }), 'notice_ack');
  assert.equal(field({ signature: null }, { ...CFG, require_signature: 1 }), 'signature');
  assert.equal(C.buildDeliverBody({ ...ok, signature: null }, CFG).ok, true, 'chữ ký không bắt buộc khi cấu hình tắt');
  assert.equal(field({ photo: JPEG(1.2e6) }), 'photo');
  // từ chối chụp: không gửi ảnh, không cần ack, bắt buộc chữ ký
  const rf = C.buildDeliverBody({ ...ok, refused: true, photo: JPEG(), ack: false }, CFG);
  assert.equal(rf.ok, true);
  assert.equal(rf.body.photo, undefined); assert.equal(rf.body.photo_refused, true); assert.equal(rf.body.notice_ack, false);
  assert.equal(C.buildDeliverBody({ ...ok, refused: true, signature: null }, CFG).field, 'signature');
  // tọa độ chỉ khi hợp lệ
  assert.equal(C.buildDeliverBody({ ...ok, geo: { lat: 10.77, lng: 106.7 } }, CFG).body.lat, 10.77);
  assert.equal(C.buildDeliverBody({ ...ok, geo: {} }, CFG).body.lat, undefined);
});

test('GH: buildFailBody và gom thu hộ theo ngày', async () => {
  const C = await imp('staff/gh/core.js');
  assert.equal(C.buildFailBody({ reason: 'absent', photo: JPEG() }, CFG).ok, true);
  assert.equal(C.buildFailBody({ reason: 'bay', photo: JPEG() }, CFG).field, 'reason');
  assert.equal(C.buildFailBody({ reason: 'other', note: 'x', photo: JPEG() }, CFG).field, 'note');
  assert.equal(C.buildFailBody({ reason: 'other', note: 'Cổng khóa', photo: JPEG() }, CFG).ok, true);
  assert.equal(C.buildFailBody({ reason: 'absent', photo: null }, CFG).field, 'photo');
  const g = C.codByDay([{ delivery_id: 1, amount: 100, collected_at: '2026-12-21 10:00', handed: 1 }, { delivery_id: 2, amount: 200, collected_at: '2026-12-22 09:00', handed: 0 },
    { delivery_id: 3, amount: 50, collected_at: '2026-12-22 11:00', handed: 1 }]);
  assert.deepEqual(g.map((x) => [x.day, x.total, x.pending, x.count]), [['2026-12-22', 250, 200, 2], ['2026-12-21', 100, 0, 1]]);
  assert.deepEqual(C.codByDay(null), []);
  assert.equal(C.whenShort('2026-12-22T09:30:00'), '09:30 22/12');
  assert.equal(C.whenShort('2026-12-22'), '22/12');
  assert.equal(C.sealOf(' ab-12 '), 'AB-12');
  assert.equal(C.telUrl('0912 345 678'), 'tel:0912345678');
  // mất mạng: chỉ "không thành công" xếp hàng được
  assert.equal(C.canQueue('fail'), true);
  for (const a of ['pickup', 'deliver', 'otp', 'handover']) assert.equal(C.canQueue(a), false);
});

// ---------------------------------------------------------------- nguồn tin đẩy + máy chủ

let t, dispatcher, ship1, ship2, n = 0;
const mk = (o = {}) => t.db.run(`INSERT INTO deliveries(code, branch_id, source_type, source_id, recipient_name, recipient_phone, address, cod_amount, fee, status, requires_cold, seal_code)
  VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`, 'GHM' + (++n) + '-' + Date.now(), 1, o.source_type ?? 'other', o.source_id ?? null, 'Nguyễn Văn A', '0912345678', '12 Lê Lợi, Quận 1', o.cod ?? 0, 15000, o.status ?? 'packed', o.cold ? 1 : 0, null).id;
// Đơn thuốc hợp lệ để giao: đã xuất, còn hạn, thuốc thường, bệnh án của lượt khám đã ký (GT-24).
let rxSeq = 0;
const goodRx = () => {
  const k = 'GM' + (++rxSeq) + Date.now() % 100000;
  const pat = t.db.run('INSERT INTO patients(code, full_name) VALUES (?, ?)', 'BN' + k, 'Bệnh nhân ' + k).id;
  const visit = t.db.run('INSERT INTO visits(code, patient_id) VALUES (?, ?)', 'LK' + k, pat).id;
  const e = t.db.run("INSERT INTO clinical_encounters(visit_id, patient_id, status, signed_at) VALUES (?,?,'signed','2026-01-01T00:00:00')", visit, pat).id;
  t.db.run("INSERT INTO clinical_signatures(encounter_id, signed_by, hash) VALUES (?,1,'x')", e);
  const drug = t.db.run("INSERT INTO drugs(code, name, active_ingredient, unit, control_class) VALUES (?, 'Thuốc thường', 'x', 'viên', 'normal')", 'D' + k).id;
  const rx = t.db.run("INSERT INTO prescriptions(code, visit_id, patient_id, doctor_id, rx_type, issued_at, status) VALUES (?,?,?,1,'normal',?, 'dispensed')", 'RX' + k, visit, pat, new Date().toISOString().replace('T', ' ').slice(0, 19)).id;
  t.db.run("INSERT INTO prescription_items(prescription_id, drug_id, quantity, unit) VALUES (?,?,1,'viên')", rx, drug);
  return rx;
};
const status = (id) => t.db.get('SELECT status FROM deliveries WHERE id = ?', id).status;
const lastCode = (id) => /(\d{6})/.exec(t.app.ctx.services.delivery.mockOutbox().filter((x) => x.delivery_id === id).pop().text)[1];
const deliverBody = (otp, extra = {}) => ({ photo: JPEG(), signature: PNG, recipient_name: 'Nguyễn Thị B', relation: 'Con', otp, notice_ack: true, ...extra });
async function mkPartner(name, partner_type, partner_id, extra = {}) {
  if (!t.db.get('SELECT 1 FROM ph_partners WHERE id = ?', partner_id)) t.db.run('INSERT INTO ph_partners(id, code, name, types, active) VALUES (?,?,?,?,1)', partner_id, 'TP' + partner_id, 'Đối tác ' + partner_id, 'logistics,buyer');
  const r = await t.admin.post('/api/users', { username: name, full_name: name, password: 'Passw0rd123', kind: 'partner', partner_type, partner_id, ...extra });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const c = t.client(); await c.post('/api/auth/login', { username: name, password: 'Passw0rd123' });
  await c.post('/api/auth/password', { old_password: 'Passw0rd123', new_password: 'Passw0rd123x' });
  c.userId = r.data.id;
  return c;
}

before(async () => {
  t = await start();
  dispatcher = await t.login('pharmacist');
  ship1 = await t.login('shipper');
  ship2 = await t.login('shipper');
});
after(() => t.stop());

test('GH: nguồn tin gh_assigned đúng hợp đồng và nạp được bằng bộ nạp của WP', () => {
  assert.equal(SRC.length, 1);
  const s = SRC[0];
  assert.match(s.key, /^gh_[a-z0-9_]+$/);
  assert.ok(s.every >= 15);
  assert.equal(s.ref, '#gh_list');
  assert.equal(s.urgent, false);
  assert.deepEqual(s.tables, ['delivery_events', 'deliveries', 'users']);
  assert.equal(s.body(1), 'Có đơn giao mới'); assert.equal(s.body(3), 'Có 3 đơn giao mới');
  for (const text of [s.title, s.body(1), s.body(9)]) { assert.ok(text.length <= 100); assert.ok(!/\d{4,}|GH|Nguyễn|₫|đồng/.test(text.replace(/\d+ đơn/, '')), 'tin trung tính: ' + text); }
  assert.ok(s.title.length <= 40);
  const l = loadSources();
  assert.ok(l.sources.some((x) => x.key === 'gh_assigned'), JSON.stringify(l.errors));
  assert.ok(!l.errors.some((e) => e.file === 'gh.js'));
});

test('GH: gh_assigned: nhân viên theo assigned_to, đối tác theo carrier_partner_id -> chỉ tài khoản logistics đúng đối tác, chỉ danh sách cụ thể', async () => {
  const s = SRC[0];
  const a1 = await mkPartner('gh_vc_a1', 'logistics', 701), a2 = await mkPartner('gh_vc_a2', 'logistics', 701), b1 = await mkPartner('gh_vc_b1', 'logistics', 702);
  const buyer = await mkPartner('gh_buyer', 'buyer', 701);          // cùng partner_id nhưng khác loại
  const gone = await mkPartner('gh_vc_gone', 'logistics', 701);
  const expired = await mkPartner('gh_vc_exp', 'logistics', 701);
  t.db.run('UPDATE users SET active = 0 WHERE id = ?', gone.userId);
  t.db.run('UPDATE users SET expires_at = ? WHERE id = ?', new Date(Date.now() - 3600e3).toISOString(), expired.userId);
  const mark = s.start(t.db);
  assert.equal(typeof mark, 'number');
  assert.deepEqual(s.scan(t.db, mark), []);

  const dMine = mk(), dPartner = mk(), dOther = mk(), dPacked = mk();
  assert.equal((await dispatcher.post(`/api/delivery/${dMine}/assign`, { user_id: ship1.userId })).status, 200);
  assert.equal((await dispatcher.post(`/api/delivery/${dPartner}/assign`, { carrier_partner_id: 701 })).status, 200);
  assert.equal((await dispatcher.post(`/api/delivery/${dOther}/assign`, { carrier_partner_id: 702 })).status, 200);
  const got = s.scan(t.db, mark);
  assert.equal(got.length, 3, 'đơn chỉ đóng gói (chưa gán) không có tin');
  assert.deepEqual(got[0].users, [ship1.userId]);
  assert.deepEqual([...got[1].users].sort(), [a1.userId, a2.userId].sort(), 'không có buyer, tài khoản đã khóa, tài khoản hết hạn, đối tác khác');
  assert.deepEqual(got[2].users, [b1.userId]);
  for (const x of got) {
    assert.deepEqual(Object.keys(x).sort(), ['id', 'users'], 'không roles (tin tới đối tác không bao giờ theo vai trò), không cột nhạy cảm');
    assert.ok(!x.users.includes(buyer.userId) && !x.users.includes(gone.userId) && !x.users.includes(expired.userId) && !x.users.includes(ship2.userId));
  }
  // quét tiếp từ mốc cuối: không lặp
  assert.deepEqual(s.scan(t.db, got[2].id), []);
  // giao lại sau giao thất bại và đổi người giao đều báo cho người mới
  assert.equal((await dispatcher.post(`/api/delivery/${dMine}/assign`, { user_id: ship2.userId })).status, 200);   // reassign
  const re = s.scan(t.db, got[2].id);
  assert.equal(re.length, 1); assert.deepEqual(re[0].users, [ship2.userId]);
  // đơn đã nhận hàng (không còn "assigned") rồi mới quét: không báo
  const m2 = s.start(t.db);
  const dQuick = mk();
  await dispatcher.post(`/api/delivery/${dQuick}/assign`, { user_id: ship1.userId });
  assert.equal((await ship1.post(`/api/delivery/${dQuick}/pickup`, {})).status, 200);
  assert.deepEqual(s.scan(t.db, m2), []);
  // redeliver
  const code = lastCode(dQuick);
  assert.ok(code);
  assert.equal((await ship1.post(`/api/delivery/${dQuick}/fail`, { reason: 'absent', photo: JPEG() })).status, 200);
  const m3 = s.start(t.db);
  assert.equal((await dispatcher.post(`/api/delivery/${dQuick}/redeliver`, { user_id: ship1.userId })).status, 200);
  const rd = s.scan(t.db, m3);
  assert.equal(rd.length, 1); assert.deepEqual(rd[0].users, [ship1.userId]);
});

test('GH: đối tác vận chuyển chỉ thấy đơn của mình; người giao không thấy tên thuốc/chẩn đoán', async () => {
  const a = await mkPartner('gh_vc_x', 'logistics', 711), b = await mkPartner('gh_vc_y', 'logistics', 712), buyer = await mkPartner('gh_buyer_y', 'buyer', 711);
  const mine = mk({ source_type: 'prescription', source_id: goodRx() }), other = mk();
  await dispatcher.post(`/api/delivery/${mine}/assign`, { carrier_partner_id: 711 });
  await dispatcher.post(`/api/delivery/${other}/assign`, { carrier_partner_id: 712 });
  assert.deepEqual((await a.get('/api/delivery/mine')).data.map((x) => x.id), [mine]);
  assert.deepEqual((await b.get('/api/delivery/mine')).data.map((x) => x.id), [other]);
  assert.equal((await buyer.get('/api/delivery/mine')).status, 403);
  assert.equal((await a.get(`/api/delivery/${other}`)).status, 404);
  const d = (await a.get(`/api/delivery/${mine}`)).data;
  assert.ok(!('items' in d) && !('otp' in d) && !('shipper_name' in d), 'người giao không nhận danh sách thuốc/trạng thái mã');
  assert.ok(d.can.actor && !d.can.dispatch);
  assert.ok(!/control_class|drug|diagnos/i.test(JSON.stringify(d)));
  const cfg = (await a.get('/api/delivery/config/public')).data;
  assert.ok(cfg.fail_reasons && cfg.relations && cfg.notice && cfg.photo_guidance);
});

test('GH: mất mạng: giao/nhận/không thành công lần 2 đều 409; mã hết hạn cũng 409 nên giao thành công KHÔNG xếp hàng', async () => {
  const id = mk({ cod: 120000 });
  assert.equal((await dispatcher.post(`/api/delivery/${id}/assign`, { user_id: ship1.userId })).status, 200);
  assert.equal((await ship1.post(`/api/delivery/${id}/pickup`, {})).status, 200);
  assert.equal((await ship1.post(`/api/delivery/${id}/pickup`, {})).status, 409, 'nhận hàng lần 2');
  const code = lastCode(id);
  // mã hết hạn: 409 nhưng đơn VẪN đang giao (không phải bản trùng): outbox coi 409 là "đã có" sẽ nuốt mất việc giao
  t.db.run("UPDATE delivery_otp SET expires_at = '2000-01-01T00:00:00' WHERE delivery_id = ?", id);
  const exp = await ship1.post(`/api/delivery/${id}/deliver`, deliverBody(code));
  assert.equal(exp.status, 409); assert.equal(exp.data.expired, true);
  assert.equal(status(id), 'in_transit');
  t.db.run("UPDATE delivery_otp SET last_send_at = '2000-01-01T00:00:00' WHERE delivery_id = ?", id);   // quá 60 giây từ lần gửi trước
  assert.equal((await ship1.post(`/api/delivery/${id}/otp`, {})).status, 200);
  const ok = await ship1.post(`/api/delivery/${id}/deliver`, deliverBody(lastCode(id)));
  assert.equal(ok.status, 200, JSON.stringify(ok.data));
  assert.equal(ok.data.cod_collected, 120000);
  assert.equal((await ship1.post(`/api/delivery/${id}/deliver`, deliverBody(lastCode(id)))).status, 409, 'giao lần 2');
  assert.equal((await ship1.post(`/api/delivery/${id}/fail`, { reason: 'absent', photo: JPEG() })).status, 409, 'báo không thành công sau khi đã giao');
  // không thành công: gửi lại cùng bản (mô phỏng outbox gửi lại sau khi bản đầu đã tới máy chủ) = 409, không ghi đôi
  const f = mk();
  await dispatcher.post(`/api/delivery/${f}/assign`, { user_id: ship1.userId });
  await ship1.post(`/api/delivery/${f}/pickup`, {});
  const body = { reason: 'absent', photo: JPEG(), note: 'Không có người' };
  assert.equal((await ship1.post(`/api/delivery/${f}/fail`, body)).status, 200);
  assert.equal((await ship1.post(`/api/delivery/${f}/fail`, body)).status, 409);
  assert.equal(t.db.all("SELECT id FROM delivery_proofs WHERE delivery_id = ? AND kind = 'failed'", f).length, 1);
  assert.equal(t.db.get('SELECT attempts FROM deliveries WHERE id = ?', f).attempts, 1);
});

test('GH: thu hộ và nộp tiền: nộp trùng một đơn bị 409, nộp theo khoảng ngày; người giao khác không thấy', async () => {
  const ids = [];
  for (const cod of [80000, 20000]) {
    const id = mk({ cod });
    await dispatcher.post(`/api/delivery/${id}/assign`, { user_id: ship2.userId });
    await ship2.post(`/api/delivery/${id}/pickup`, {});
    assert.equal((await ship2.post(`/api/delivery/${id}/deliver`, deliverBody(lastCode(id)))).status, 200);
    ids.push(id);
  }
  const before0 = (await ship2.get('/api/delivery/cod')).data;
  assert.ok(before0.pending >= 100000);
  assert.ok(before0.rows.every((r) => typeof r.collected_at === 'string' && r.code));
  assert.equal((await ship2.post('/api/delivery/cod/handover', { delivery_ids: [ids[0]] })).status, 200);
  assert.equal((await ship2.post('/api/delivery/cod/handover', { delivery_ids: [ids[0]] })).status, 409);
  const all = await ship2.post('/api/delivery/cod/handover', {});
  assert.equal(all.status, 200); assert.ok(all.data.amount >= 20000);
  assert.equal((await ship2.get('/api/delivery/cod')).data.pending, 0);
  assert.equal((await ship2.post('/api/delivery/cod/handover', {})).status, 409, 'không còn gì để nộp');
  assert.ok(!(await ship1.get('/api/delivery/cod')).data.rows.some((r) => ids.includes(r.delivery_id)));
});

test('GH9: nhiệt độ hàng lạnh và client_ref ở phần thuần của app', async () => {
  const C = await imp('staff/gh/core.js');
  assert.deepEqual([C.COLD_MIN, C.COLD_MAX], [2, 8]);
  assert.deepEqual(C.parseTemp('5,5'), { ok: true, value: 5.5 });
  for (const bad of ['', 'abc', '5.55', '99', '-50']) assert.equal(C.parseTemp(bad).ok, false, bad);
  assert.deepEqual(C.coldFields({ temp: '5' }), { ok: true, body: { temp_c: 5 } });
  assert.equal(C.coldFields({ temp: '12' }).field, 'temp_reason');
  assert.deepEqual(C.coldFields({ temp: '12', tempReason: ' Mở thùng lâu ' }).body, { temp_c: 12, temp_reason: 'Mở thùng lâu' });
  const ref = C.newClientRef();
  assert.match(ref, /^[A-Za-z0-9_-]{8,64}$/);
  assert.notEqual(ref, C.newClientRef());
  const base = { otp: '123456', name: 'Nguyễn Thị B', relation: 'Bản thân', photo: JPEG(), ack: true };
  assert.equal(C.buildDeliverBody({ ...base, cold: true }, CFG).field, 'temp_c');
  const b = C.buildDeliverBody({ ...base, cold: true, temp: '4.5', clientRef: ref }, CFG);
  assert.equal(b.body.temp_c, 4.5); assert.equal(b.body.client_ref, ref);
  assert.equal('temp_c' in C.buildDeliverBody(base, CFG).body, false, 'đơn thường không gửi nhiệt độ');
  assert.equal(C.buildFailBody({ reason: 'absent', photo: JPEG(), clientRef: ref }, CFG).body.client_ref, ref);
});