// Đợt 4, nhóm KTV: app Kỹ thuật viên trên điện thoại (/m). Kiểm thử phần máy chủ mà app dựa vào + nguồn tin đẩy + logic thuần của màn hình.
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const fs = require('node:fs');
const { pathToFileURL } = require('node:url');
const { start } = require('./helper');

const imp = (rel) => import(pathToFileURL(path.join(__dirname, '..', 'web', 'src', rel)).href);
const SRC = require('../modules/push/sources/ktv.js');
const src = (key) => SRC.find((s) => s.key === key);
const L = (id, p = '') => `/api/clinical/lab/${id}${p}`;

async function setup() {
  const t = await start();
  const db = t.db;
  db.run("INSERT OR IGNORE INTO regions(id, code, name) VALUES (2, 'KV2', 'Khu vực 2'), (3, 'KV3', 'Khu vực 3')");
  db.run("INSERT OR IGNORE INTO branches(id, code, name, region_id) VALUES (2, 'CN02', 'Chi nhánh 2', 2), (3, 'CN03', 'Chi nhánh 3', 3)");
  const tech = await t.login('technician');
  await t.admin.put(`/api/users/${tech.userId}`, { practice_license_no: 'KTV-0001' });
  const tech2 = await t.login('technician');
  await t.admin.put(`/api/users/${tech2.userId}`, { practice_license_no: 'KTV-0002' });
  const doc = await t.login('doctor');
  const nurse = await t.login('nurse');
  let n = 0;
  const svc = (cat, name = 'Sinh hóa máu') => db.run('INSERT INTO services(code, name, category, price) VALUES (?,?,?,?)', `K${Date.now() % 1e7}${++n}`, name, cat, 50000).id;
  const order = (cat = 'lab', { branch = 1, gender = 'male', dob = '1980-05-05', name = 'Lê Văn Mẫu' } = {}) => {
    const pid = db.run('INSERT INTO patients(code, full_name, dob, gender, branch_id) VALUES (?,?,?,?,?)', `BNK${++n}${Date.now() % 1e5}`, name, dob, gender, branch).id;
    const vid = db.run("INSERT INTO visits(code, patient_id, branch_id, status, reason) VALUES (?,?,?,'waiting','Khám')", `LKK${++n}${Date.now() % 1e5}`, pid, branch).id;
    const id = db.run('INSERT INTO visit_services(visit_id, service_id, quantity, unit_price, ordered_by) VALUES (?,?,?,?,?)', vid, svc(cat), 1, 50000, doc.userId).id;
    db.run('INSERT INTO clinical_order_codes(visit_service_id, code) VALUES (?,?)', id, `PCD${Date.now() % 1e6}${id}`);
    return id;
  };
  return { t, db, tech, tech2, doc, nurse, order };
}

test('KTV: nguồn tin đẩy ktv_new: chỉ việc lab/CĐHA chưa lấy mẫu, đúng vai trò + chi nhánh, không dữ liệu người bệnh', async () => {
  const s = await setup();
  try {
    const k = src('ktv_new');
    assert.ok(k.every >= 15 && /^[a-z0-9_]+$/.test(k.key) && k.title.length <= 40);
    const m0 = k.start(s.db);
    assert.equal(typeof m0, 'number');
    assert.deepEqual(k.scan(s.db, m0), []);
    const a = s.order('lab'), b = s.order('imaging'), c = s.order('procedure'), d = s.order('lab', { branch: 2 });
    const got = k.scan(s.db, m0);
    assert.deepEqual(got.map((x) => x.id), [a, b, d]);
    assert.ok(!got.some((x) => x.id === c), 'dịch vụ ngoài lab/imaging không gửi');
    for (const x of got) { assert.deepEqual(Object.keys(x).sort(), ['branch_id', 'id', 'roles']); assert.deepEqual(x.roles, ['technician']); }
    assert.equal(got.find((x) => x.id === d).branch_id, 2);
    assert.equal(got.find((x) => x.id === a).branch_id, 1);
    // mốc: không quét lại việc cũ; đã lấy mẫu thì không còn trong danh sách
    assert.deepEqual(k.scan(s.db, d), []);
    assert.equal((await s.tech.post(L(a, '/collect'))).status, 200);
    assert.deepEqual(k.scan(s.db, m0).map((x) => x.id), [b, d]);
    // tin trung tính
    for (const text of [k.title, k.body(1), k.body(5)]) {
      assert.ok(text.length <= 100);
      assert.ok(!/Lê Văn|Sinh hóa|MS\d|BNK/.test(text), 'tin không có tên/xét nghiệm/mã');
    }
    assert.equal(k.ref, '#ktv_work');
  } finally { await s.t.stop(); }
});

test('KTV: nguồn tin đẩy ktv_lis: cảnh báo nguy kịch từ máy -> kỹ thuật viên, khẩn', async () => {
  const s = await setup();
  try {
    const k = src('ktv_lis');
    assert.equal(k.urgent, true);
    assert.ok(k.every >= 15 && k.title.length <= 40);
    assert.equal(k.start(s.db), 0);
    const dev = s.db.run("INSERT INTO adm_lis_devices(name, protocol, key_hash, branch_id) VALUES ('Máy sinh hóa', 'hl7', 'h1', 3)").id;
    const mid = s.db.run("INSERT INTO adm_lis_messages(device_id, direction, status, sample_code) VALUES (?, 'in', 'matched', 'MS1')", dev).id;
    const a1 = s.db.run("INSERT INTO adm_lis_alerts(kind, message_id, device_id, message) VALUES ('critical', ?, ?, 'Giá trị nguy kịch từ máy, mẫu MS1: K+ 7.2')", mid, dev).id;
    s.db.run("INSERT INTO adm_lis_alerts(kind, message_id, device_id, message) VALUES ('offline', ?, ?, 'Máy mất kết nối')", mid, dev);
    const got = k.scan(s.db, 0);
    assert.deepEqual(got, [{ id: a1, roles: ['technician'], branch_id: 3 }]);
    for (const text of [k.title, k.body(1), k.body(3)]) assert.ok(!/K\+|MS1|Máy sinh hóa/.test(text));
  } finally { await s.t.stop(); }
});

test('KTV: nhập kết quả gửi lại an toàn (ghi đè); đã duyệt thì 409; sửa đã duyệt bắt buộc lý do', async () => {
  const s = await setup();
  try {
    s.db.run("INSERT INTO settings(key, value) VALUES ('clinical.lab_require_approval', '1')");
    const id = s.order('lab');
    const c = await s.tech.post(L(id, '/collect'));
    assert.equal(c.status, 200); assert.match(c.data.sample_code, /^MS\d{8}-\d{4}$/);
    const v1 = { values: [{ name: 'Glucose', value: '5.2', unit: 'mmol/L', ref_low: 3.9, ref_high: 6.4 }, { name: 'Ure', value: '4', unit: 'mmol/L' }] };
    const v2 = { values: [{ name: 'Glucose', value: '5.2', unit: 'mmol/L', ref_low: 3.9, ref_high: 6.4 }] };
    assert.equal((await s.tech.post(L(id, '/result'), v1)).data.stage, 'resulted');
    // gửi lại cùng nội dung hoặc bản mới: ghi đè, không nhân đôi giá trị, không tạo dòng thứ hai
    assert.equal((await s.tech.post(L(id, '/result'), v1)).status, 200);
    assert.equal(s.db.all('SELECT * FROM clinical_lab_values WHERE lab_id = (SELECT id FROM clinical_lab_orders WHERE visit_service_id = ?)', id).length, 2);
    assert.equal((await s.tech.post(L(id, '/result'), v2)).status, 200);
    assert.equal(s.db.all('SELECT * FROM clinical_lab_values WHERE lab_id = (SELECT id FROM clinical_lab_orders WHERE visit_service_id = ?)', id).length, 1);
    assert.equal(s.db.all('SELECT * FROM clinical_lab_orders WHERE visit_service_id = ?', id).length, 1);
    // duyệt: người nhập không tự duyệt
    assert.equal((await s.tech.post(L(id, '/approve'))).status, 403);
    assert.equal((await s.tech2.post(L(id, '/approve'))).status, 200);
    // gửi lại sau khi đã duyệt: 409 (hộp thư đi coi như đã có), dữ liệu đã duyệt không đổi
    assert.equal((await s.tech.post(L(id, '/result'), v1)).status, 409);
    assert.equal((await s.tech.get(L(id))).data.values.length, 1);
    // sửa đã duyệt: cần lý do
    assert.equal((await s.tech2.post(L(id, '/correct'), v1)).status, 400);
    assert.equal((await s.tech2.post(L(id, '/correct'), { ...v1, reason: 'abc' })).status, 400);
    const ok = await s.tech2.post(L(id, '/correct'), { ...v1, reason: 'Nhập nhầm chỉ số' });
    assert.equal(ok.status, 200);
    assert.equal(s.db.get('SELECT reason FROM clinical_lab_corrections').reason, 'Nhập nhầm chỉ số');
    // các bước của app chỉ dành cho kỹ thuật viên
    for (const c2 of [s.nurse, s.doc]) assert.equal((await c2.post(L(id, '/correct'), { ...v1, reason: 'không được phép' })).status, 403);
    assert.equal((await s.nurse.get('/api/clinical/lab/worklist')).status, 403);
  } finally { await s.t.stop(); }
});

test('KTV: danh sách việc theo bước; quét mã mẫu / mã phiếu mở đúng chỉ định, mã lạ không thấy', async () => {
  const s = await setup();
  try {
    const { matchCode, GROUPS } = await imp('staff/ktv/lab.js');
    const a = s.order('lab'), b = s.order('lab'), other = s.order('lab', { branch: 2 });
    const code = (await s.tech.post(L(a, '/collect'))).data.sample_code;
    const wl = (await s.tech.get('/api/clinical/lab/worklist')).data;
    assert.ok(!wl.some((x) => x.id === other), 'chi nhánh khác không thấy');
    const stages = Object.fromEntries(GROUPS.map((g) => [g.key, wl.filter((x) => g.stages.includes(x.stage)).map((x) => x.id)]));
    assert.deepEqual(stages.ordered, [b]); assert.deepEqual(stages.working, [a]);
    assert.equal(matchCode(wl, code).id, a);
    assert.equal(matchCode(wl, ' ' + code.toLowerCase() + ' ').id, a);
    assert.equal(matchCode(wl, wl.find((x) => x.id === b).order_barcode).id, b);
    assert.equal(matchCode(wl, 'MS00000000-0000'), null);
    assert.equal(matchCode(wl, ''), null);
    // imaging mwl ghép với phiếu bằng AccessionNumber
    const im = s.order('imaging');
    const mwl = (await s.tech.get('/api/clinical/imaging/mwl')).data;
    const wli = (await s.tech.get('/api/clinical/lab/worklist?category=imaging')).data;
    const it = mwl.items.find((x) => matchCode(wli, x.AccessionNumber)?.id === im);
    assert.ok(it, 'MWL ghép được với phiếu');
    assert.equal((await s.nurse.get('/api/clinical/imaging/mwl')).status, 403);
  } finally { await s.t.stop(); }
});

test('KTV: cờ giá trị và khoảng tham chiếu trên máy khớp máy chủ', async () => {
  const s = await setup();
  try {
    const { labFlag, refFor, rowFlag, rowsError, valuesBody, emptyRow, fillFromRef } = await imp('staff/ktv/lab.js');
    const id = s.order('lab');
    await s.tech.post(L(id, '/collect'));
    const cases = [
      { name: 'a', value: '5', ref_low: 3.9, ref_high: 6.4, crit_low: 2.2, crit_high: 25 }, { name: 'b', value: '3', ref_low: 3.9, ref_high: 6.4, crit_low: 2.2 },
      { name: 'c', value: '2', ref_low: 3.9, ref_high: 6.4, crit_low: 2.2 }, { name: 'd', value: '7,5', ref_high: 6.4 }, { name: 'e', value: '30', ref_high: 6.4, crit_high: 25 },
      { name: 'f', value: 'dương tính' }, { name: 'g', value: '0', ref_low: 0, ref_high: 10 },
    ];
    const r = await s.tech.post(L(id, '/result'), { values: cases });
    assert.equal(r.status, 200, JSON.stringify(r.data));
    const server = (await s.tech.get(L(id))).data.values.map((v) => v.flag);
    assert.deepEqual(cases.map((c) => labFlag(c)), server);
    assert.deepEqual(server, ['N', 'L', 'LL', 'H', 'HH', 'N', 'N']);
    // khoảng tham chiếu theo giới/tuổi
    const refs = (await s.tech.get('/api/clinical/lab-refs')).data;
    for (const [name, gender, age] of [['Hemoglobin', 'male', 40], ['hemoglobin', 'female', 40], ['Hemoglobin', 'male', 5], ['Glucose lúc đói', 'female', 30], ['Creatinine', 'male', 50], ['không có', 'male', 30]]) {
      const mine = refFor(refs, name, gender, age);
      const srv = (await s.tech.get(`/api/clinical/lab-refs?name=${encodeURIComponent(name)}&gender=${gender}&age=${age}`)).data;
      assert.equal(mine?.id ?? null, srv?.id ?? null, `${name}/${gender}/${age}`);
    }
    // hàm dựng thân yêu cầu / kiểm tra
    assert.equal(rowsError([emptyRow()]), 'Cần nhập ít nhất một chỉ số');
    assert.match(rowsError([{ ...emptyRow(), name: 'x' }]), /thiếu tên hoặc giá trị/);
    assert.match(rowsError([{ ...emptyRow(), name: 'x', value: '1', ref_low: 'abc' }]), /phải là số/);
    assert.equal(rowsError([{ ...emptyRow(), name: 'x', value: '1' }]), '');
    const row = fillFromRef({ ...emptyRow(), name: 'glucose', value: '30' }, refFor(refs, 'glucose', 'male', 30));
    assert.equal(rowFlag(row), 'HH');
    assert.deepEqual(valuesBody([row, emptyRow()]).map((v) => v.name), ['glucose']);
    assert.equal(rowFlag(emptyRow()), null);
  } finally { await s.t.stop(); }
});

test('KTV: màn hình có đủ tệp, không dùng biểu tượng ngoài danh sách, không ghi vào localStorage/console', () => {
  const root = path.join(__dirname, '..', 'web', 'src', 'staff');
  const files = ['screens/ktv_work.jsx', 'screens/ktv_scan.jsx', 'screens/ktv_done.jsx', 'screens/ktv_order.jsx', 'screens/ktv_imaging.jsx', 'ktv/ktv.css', 'ktv/lab.js', 'ktv/parts.jsx', 'ktv/ResultForm.jsx', 'ktv/Lis.jsx'];
  const icons = new Set(fs.readFileSync(path.join(__dirname, '..', 'web', 'src', 'ui', 'icons.js'), 'utf8').match(/['"]?([a-z0-9-]+)['"]?\s*:/g)?.map((x) => x.replace(/[^a-z0-9-]/g, '')) || []);
  for (const f of files) {
    assert.ok(fs.existsSync(path.join(root, f)), f);
    if (!/\.(jsx?|)$/.test(f)) continue;
    const txt = fs.readFileSync(path.join(root, f), 'utf8');
    assert.ok(!/localStorage|sessionStorage|console\.(log|info)/.test(txt), f + ' không được ghi dữ liệu ra máy/log');
    for (const m of txt.matchAll(/icon[=:]\s*["'{]+([a-z0-9-]+)["']/g)) assert.ok(icons.has(m[1]), `${f}: biểu tượng "${m[1]}" không có trong icons.js`);
  }
});
