// Đợt 5, nhóm CT: app Ca chụp (đối tác CĐHA, /m). Nguồn tin đẩy cd.js + API cổng đối tác mà app dựa vào + phần thuần của màn hình.
//   node --test --no-warnings tests/m-cd.test.js
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { start } = require('./helper');
const { makeSeries } = require('./fixtures/dicom');

const imp = (rel) => import(pathToFileURL(path.join(__dirname, '..', 'web', 'src', rel)).href);
const SRC = require('../modules/push/sources/cd.js');
const { loadSources } = require('../modules/push/loader.js');
const src = (key) => SRC.find((s) => s.key === key);

// Tạo tài khoản đối tác bằng API của admin rồi đăng nhập (mẫu của tests/partner-roles.test.js).
async function partner(t, o) {
  const username = 'p' + Math.random().toString(36).slice(2, 9), password = 'Passw0rd123';
  const r = await t.admin.post('/api/users', { username, full_name: o.full_name || username, password, kind: 'partner', ...o });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const c = t.client();
  await c.post('/api/auth/login', { username, password });
  await c.post('/api/auth/password', { old_password: password, new_password: password + 'x' });
  c.userId = r.data.id;
  return c;
}

async function setup() {
  const t = await start();
  const db = t.db;
  const doc = await t.login('doctor');
  let n = 0;
  const pid = (name = 'Lê Văn Chụp') => db.run('INSERT INTO patients(code, full_name, dob, gender, branch_id) VALUES (?,?,?,?,1)', `BNC${++n}${Date.now() % 1e5}`, name, '1980-05-05', 'male').id;
  const svc = db.get("SELECT id FROM services WHERE category = 'imaging' LIMIT 1")?.id ?? db.run("INSERT INTO services(code, name, category, price) VALUES ('CT-T','CT sọ não','imaging',1500000)").id;
  const vs = () => {
    const p = pid();
    const v = db.run("INSERT INTO visits(code, patient_id, doctor_id, branch_id, status, reason) VALUES (?,?,?,1,'examining','Khám')", `VC${++n}${Date.now() % 1e5}`, p, doc.userId).id;
    return db.run('INSERT INTO visit_services(visit_id, service_id, quantity, unit_price, ordered_by) VALUES (?,?,1,1500000,?)', v, svc, doc.userId).id;
  };
  const pA = db.run("INSERT INTO ph_partners(code, name, types) VALUES ('DT-A','Trung tâm A','imaging')").id;
  const pB = db.run("INSERT INTO ph_partners(code, name, types) VALUES ('DT-B','Trung tâm B','imaging')").id;
  const pL = db.run("INSERT INTO ph_partners(code, name, types) VALUES ('DT-L','Nhà thuốc L','buyer')").id;
  const send = async (partner_id, extra = {}) => {
    const r = await doc.post('/api/imaging/orders', { visit_service_id: vs(), partner_id, consent: true, modality: 'CT', body_part: 'Sọ não', safety_note: 'Dị ứng cản quang', partner_cost: 400000, ...extra });
    assert.equal(r.status, 200, JSON.stringify(r.data));
    return r.data;
  };
  const staffA = await partner(t, { partner_type: 'imaging', partner_id: pA });
  const docA = await partner(t, { partner_type: 'imaging', partner_id: pA, partner_role: 'doctor', practice_license_no: 'CCHN-A1' });
  const gone = await partner(t, { partner_type: 'imaging', partner_id: pA });
  const staffB = await partner(t, { partner_type: 'imaging', partner_id: pB });
  const buyer = await partner(t, { partner_type: 'buyer', partner_id: pL });
  db.run('UPDATE users SET active = 0 WHERE id = ?', gone.userId);
  return { t, db, doc, send, pA, pB, staffA, docA, gone, staffB, buyer };
}

async function upload(c, orderId, name, buf, kind = 'dicom') {
  const init = await c.post(`/api/imaging/ptl/orders/${orderId}/files`, { name, size: buf.length, kind });
  assert.equal(init.status, 200, JSON.stringify(init.data));
  for (let k = 0; k < init.data.parts; k++) {
    const r = await c.put(`/api/imaging/ptl/files/${init.data.id}/parts/${k}`, { data: buf.subarray(k * init.data.part_size, (k + 1) * init.data.part_size).toString('base64') });
    assert.equal(r.status, 200, JSON.stringify(r.data));
  }
  return { id: init.data.id, done: await c.post(`/api/imaging/ptl/files/${init.data.id}/complete`, {}) };
}

test('CT: nguồn tin đẩy cd.js đúng hợp đồng (loader nạp được, khóa, tiêu đề trung tính)', () => {
  const { sources, errors } = loadSources();
  assert.deepEqual(errors.filter((e) => e.file === 'cd.js'), []);
  for (const k of ['cd_new', 'cd_stat']) {
    const s = src(k);
    assert.ok(s && sources.some((x) => x.key === k));
    assert.ok(s.every >= 15 && /^[a-z][a-z0-9_]*$/.test(s.key) && s.title.length <= 40);
    assert.ok(s.tables.includes('img_ext_orders'));
    assert.equal(s.ref, '#cd_cases');
    for (const text of [s.title, s.body(1), s.body(7)]) { assert.ok(text.length <= 100); assert.ok(!/CD-|Lê Văn|Sọ não|CT |cản quang/i.test(text), 'tin không có tên/mã/vùng chụp'); }
  }
  assert.equal(src('cd_new').urgent, false); assert.equal(src('cd_stat').urgent, true);
});

test('CT: cd_new / cd_stat: ca mới -> mọi tài khoản đối tác imaging đang hoạt động của ĐÚNG partner_id, chỉ theo users, ca Khẩn nguồn riêng', async () => {
  const s = await setup();
  try {
    const n = src('cd_new'), u = src('cd_stat');
    const m0 = n.start(s.db);
    assert.equal(typeof m0, 'number'); assert.equal(u.start(s.db), m0);
    assert.deepEqual(n.scan(s.db, m0), []);
    const a1 = await s.send(s.pA), a2 = await s.send(s.pA, { priority: 'stat' }), b1 = await s.send(s.pB, { priority: 'urgent' });
    const gotN = n.scan(s.db, m0), gotU = u.scan(s.db, m0);
    assert.deepEqual(gotN.map((x) => x.id), [a1.id, a2.id, b1.id]);
    assert.deepEqual(gotU.map((x) => x.id), [a1.id, a2.id, b1.id], 'mốc tiến lên cả với ca không thuộc nguồn');
    const usersA = [s.staffA.userId, s.docA.userId].sort((x, y) => x - y);
    assert.deepEqual(gotN[0].users, usersA, 'cả tiếp nhận và bác sĩ đọc phim; không có tài khoản đã khóa');
    assert.ok(!gotN[0].users.includes(s.gone.userId));
    assert.deepEqual(gotN[1].users, [], 'ca Khẩn không đi cd_new');
    assert.deepEqual(gotN[2].users, [s.staffB.userId], 'đối tác khác chỉ nhận ca của mình');
    assert.deepEqual(gotU[0].users, []); assert.deepEqual(gotU[1].users, usersA); assert.deepEqual(gotU[2].users, []);
    for (const x of [...gotN, ...gotU]) assert.deepEqual(Object.keys(x).sort(), ['id', 'users'], 'không roles: tin không bao giờ theo vai trò');
    assert.ok(!gotN.some((x) => x.users.includes(s.buyer.userId)), 'đối tác loại khác không nhận');
    // mốc: không quét lại; ca đã hủy không báo
    assert.deepEqual(n.scan(s.db, b1.id), []);
    const a3 = await s.send(s.pA);
    assert.equal((await s.doc.post(`/api/imaging/orders/${a3.id}/cancel`, { reason: 'Gửi nhầm' })).status, 200);
    assert.deepEqual(n.scan(s.db, b1.id), []);
    // tài khoản hết hạn không nhận
    s.db.run("UPDATE users SET expires_at = '2000-01-01T00:00:00.000Z' WHERE id = ?", s.docA.userId);
    const a4 = await s.send(s.pA);
    assert.deepEqual(n.scan(s.db, b1.id).find((x) => x.id === a4.id).users, [s.staffA.userId]);
  } finally { await s.t.stop(); }
});

test('CT: app dựa vào API cổng đối tác: danh sách, tra mã, hẹn giờ, bắt đầu chụp, tải 2 DICOM + 1 ảnh, xem loạt, xóa tệp, đối soát', async () => {
  const s = await setup();
  try {
    const o = await s.send(s.pA, { priority: 'stat', contrast: true, clinical_info: 'Đau đầu 3 ngày' });
    const list = await s.staffA.get('/api/imaging/ptl/orders');
    assert.equal(list.status, 200);
    const row = list.data.find((x) => x.id === o.id);
    assert.equal(row.code, o.code); assert.equal(row.priority, 'stat'); assert.equal(row.contrast, true);
    assert.equal(row.patient.full_name, 'Lê Văn Chụp'); assert.equal(row.patient.dob, '1980-05-05');
    assert.ok(row.file_count === 0 || row.ready_images === 0);
    // tra mã: chữ thường được (ô gõ tay); đối tác khác và loại khác không thấy
    assert.equal((await s.staffA.get(`/api/imaging/ptl/lookup?code=${o.code.toLowerCase()}`)).data.id, o.id);
    assert.equal((await s.docA.get(`/api/imaging/ptl/lookup?code=${o.code}`)).status, 200, 'bác sĩ đọc phim của đối tác cũng tra được');
    assert.equal((await s.staffB.get(`/api/imaging/ptl/lookup?code=${o.code}`)).status, 404);
    assert.equal((await s.staffB.get(`/api/imaging/ptl/orders/${o.id}`)).status, 404);
    assert.equal((await s.staffB.get('/api/imaging/ptl/orders')).data.length, 0);
    assert.equal((await s.buyer.get('/api/imaging/ptl/orders')).status, 403);
    assert.equal((await s.staffA.get('/api/imaging/ptl/lookup?code=CD-ZZZZZZZZ')).status, 404);
    // hẹn giờ rồi bắt đầu chụp
    assert.equal((await s.staffA.post(`/api/imaging/ptl/orders/${o.id}/status`, { status: 'scheduled', scheduled_at: 'không phải giờ' })).status, 400);
    assert.equal((await s.staffA.post(`/api/imaging/ptl/orders/${o.id}/status`, { status: 'scheduled', scheduled_at: '2026-12-23T08:30' })).status, 200);
    assert.equal((await s.staffA.get(`/api/imaging/ptl/orders/${o.id}`)).data.scheduled_at, '2026-12-23T08:30');
    assert.equal((await s.staffA.post(`/api/imaging/ptl/orders/${o.id}/status`, { status: 'in_progress' })).status, 200);
    // 2 DICOM đúng bệnh nhân + 1 ảnh PNG
    const ser = makeSeries({ count: 2, patientName: 'LE^VAN CHUP', birthDate: '19800505', modality: 'CT' });
    for (const f of ser) { const r = await upload(s.staffA, o.id, f.name, f.buf); assert.equal(r.done.status, 200, JSON.stringify(r.done.data)); assert.equal(r.done.data.file.patient_match, 'ok'); }
    const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]), Buffer.alloc(40, 1)]);
    const img = await upload(s.staffA, o.id, 'anh.png', png, 'image');
    assert.equal(img.done.status, 200, JSON.stringify(img.done.data));
    const d = (await s.staffA.get(`/api/imaging/ptl/orders/${o.id}`)).data;
    assert.equal(d.status, 'in_progress'); assert.equal(d.editable, true);
    const cl = await import(pathToFileURL(path.join(__dirname, '..', 'web', 'src', 'staff', 'cd', 'lib.js')).href);
    assert.equal(cl.readyImages(d), 3, 'tự tính số ảnh từ danh sách tệp khi máy chủ chưa có ready_images');
    const series = (await s.staffA.get(`/api/imaging/ptl/orders/${o.id}/series`)).data;
    assert.equal(series.series.reduce((a, x) => a + x.files.length, 0), 3);
    assert.ok(series.series.every((x) => x.files.every((f) => /^\/api\/imaging\/ptl\/files\/\d+\/download$/.test(f.url))));
    assert.equal((await s.staffA.get(series.series[0].files[0].url)).status, 200);
    assert.equal((await s.staffB.get(series.series[0].files[0].url)).status, 404, 'đối tác khác không tải được tệp');
    // DICOM của người khác: cảnh báo lệch
    const bad = makeSeries({ count: 1, patientName: 'TRAN^THI KHAC', birthDate: '19900101', modality: 'CT' })[0];
    const rb = await upload(s.staffA, o.id, bad.name, bad.buf);
    assert.equal(rb.done.data.file.patient_match, 'mismatch'); assert.ok(rb.done.data.warning);
    assert.equal((await s.staffA.get(`/api/imaging/ptl/orders/${o.id}`)).data.mismatch, true);
    // xóa tệp lệch: hết cảnh báo
    assert.equal((await s.staffA.post(`/api/imaging/ptl/files/${rb.id}/delete`, { reason: 'x' })).status, 200);
    assert.equal((await s.staffA.get(`/api/imaging/ptl/orders/${o.id}`)).data.mismatch, false);
    // đối soát tháng này (chưa có ca nộp) + tháng sai
    const st = await s.staffA.get('/api/imaging/ptl/stats');
    assert.equal(st.status, 200); assert.equal(st.data.submitted, 0); assert.equal(st.data.open.in_progress, 1);
    assert.equal((await s.staffA.get('/api/imaging/ptl/stats?month=2026-13')).status, 400);
  } finally { await s.t.stop(); }
});

test('CT: phần thuần của màn hình: mã phiếu hẹn, lọc/sắp danh sách, trạng thái báo cáo, giờ hẹn, loại tệp', async () => {
  const L = await imp('staff/cd/lib.js');
  assert.equal(L.parseCode('CDHA:CD-ABCD2345'), 'CD-ABCD2345');
  assert.equal(L.parseCode(' cd-abcd2345 '), 'CD-ABCD2345');
  assert.equal(L.parseCode('https://x/CD-ABCD2345'), 'CD-ABCD2345');
  assert.equal(L.parseCode('CD-ABC'), ''); assert.equal(L.parseCode('XCD-ABCD2345'), ''); assert.equal(L.parseCode('CD-ABCD23456'), ''); assert.equal(L.parseCode(''), '');
  const rows = [
    { id: 1, code: 'CD-AAAAAAA1', status: 'sent', priority: 'routine', patient: { full_name: 'Nguyễn Văn An' }, body_part: 'Ngực' },
    { id: 2, code: 'CD-AAAAAAA2', status: 'scheduled', priority: 'urgent', scheduled_at: '2026-12-23T09:00', patient: { full_name: 'Trần Thị Bình' } },
    { id: 3, code: 'CD-AAAAAAA3', status: 'in_progress', priority: 'stat', patient: { full_name: 'Lê Đình Cường' } },
    { id: 4, code: 'CD-AAAAAAA4', status: 'submitted', priority: 'routine', patient: { full_name: 'Phạm D' } },
    { id: 5, code: 'CD-AAAAAAA5', status: 'cancelled', priority: 'routine', patient: { full_name: 'Hoàng E' } },
  ];
  assert.deepEqual(L.listCases(rows, 'open').map((x) => x.id), [3, 2, 1], 'Khẩn -> Ưu tiên -> thường');
  assert.deepEqual(L.listCases(rows, 'open', 'binh').map((x) => x.id), [2], 'tìm không dấu theo tên');
  assert.deepEqual(L.listCases(rows, 'open', 'aaaaaaa3').map((x) => x.id), [3]);
  assert.deepEqual(L.listCases(rows, 'submitted').map((x) => x.id), [4]);
  assert.deepEqual(L.countGroups(rows), { open: 3, sent: 1, scheduled: 1, in_progress: 1, submitted: 1, completed: 0, cancelled: 1 });
  // trạng thái báo cáo: trường mới của DPS nếu có, không thì suy ra
  assert.equal(L.reportState({ status: 'in_progress', report_state: 'draft' }), 'draft');
  assert.equal(L.reportState({ status: 'in_progress', description: 'Mô tả' }), 'draft');
  assert.equal(L.reportState({ status: 'in_progress', report: { return_reason: 'Thiếu kết luận' } }), 'returned');
  assert.equal(L.reportState({ status: 'submitted', files: [{ kind: 'dicom', status: 'ready' }] }), 'signed');
  assert.equal(L.reportState({ status: 'submitted', files: [{ kind: 'report_pdf', status: 'ready' }] }), 'pdf');
  assert.equal(L.reportState({ status: 'sent' }), 'none');
  assert.equal(L.reportText({ status: 'in_progress', ready_images: 3 }).title, 'Chờ bác sĩ đọc phim');
  assert.equal(L.reportText({ status: 'in_progress', report_state: 'returned', report: { return_reason: 'Sửa lại' } }).text, 'Sửa lại');
  assert.equal(L.readyImages({ ready_images: 4, file_count: 9 }), 4); assert.equal(L.readyImages({ file_count: 2 }), 2);
  // giờ hẹn, tháng, loại tệp
  assert.equal(L.defaultSlot(null, new Date(2026, 11, 22, 10, 20)), '2026-12-22T11:00');
  assert.equal(L.defaultSlot('2026-12-23T08:30'), '2026-12-23T08:30');
  assert.ok(L.slotOk('2026-12-23T08:30')); assert.ok(!L.slotOk('2026-12-23')); assert.ok(!L.slotOk(''));
  assert.equal(L.shiftMonth('2026-01', -1), '2025-12'); assert.equal(L.shiftMonth('2026-12', 1), '2027-01');
  assert.equal(L.uploadKind('a.PDF'), 'report_pdf'); assert.equal(L.uploadKind('a.jpg'), 'image'); assert.equal(L.uploadKind('IM0001.dcm'), 'dicom'); assert.equal(L.uploadKind('IM0001'), 'dicom');
  assert.equal(L.uploadKind('a.heic'), null); assert.equal(L.uploadKind('ghi-chu.txt'), null); assert.equal(L.uploadKind('x', 'image/webp'), null);
});
