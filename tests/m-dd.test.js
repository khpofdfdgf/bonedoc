// Nhóm DD (đợt 4): app Điều dưỡng trên điện thoại: API m_dd, hàm ngưỡng sinh hiệu khớp máy chủ, nguồn tin đẩy dd_waiting.
const test = require('node:test');
const assert = require('node:assert');
const { start } = require('./helper');

const nowLocal = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 19).replace('T', ' '); };

async function setup() {
  const t = await start();
  const nurse = await t.login('nurse');
  const doc = await t.login('doctor');
  const recep = await t.login('receptionist');
  const db = t.db;
  db.run("INSERT OR IGNORE INTO branches(id, code, name, region_id) VALUES (2, 'CN2', 'Chi nhánh 2', (SELECT region_id FROM branches WHERE id = 1))");
  let n = 0;
  const patient = (o = {}) => db.run('INSERT INTO patients(code, full_name, dob, gender, allergy) VALUES (?,?,?,?,?)',
    `BN${++n}${Date.now() % 100000}`, o.name || 'Trần Thị Bình', o.dob || '1985-03-09', 'female', o.allergy ?? null).id;
  const visit = (pid, o = {}) => {
    const id = db.run('INSERT INTO visits(code, branch_id, patient_id, room, queue_no, status, reason, registered_at) VALUES (?,?,?,?,?,?,?,?)',
      `DD${++n}${Date.now() % 100000}`, o.branch ?? 1, pid, o.room || 'PK1', o.no ?? n, o.status || 'waiting', 'Ho, sốt (lý do khám)', nowLocal()).id;
    if (o.display !== false) db.run('INSERT INTO reception_queue(visit_id, display_no, seq, cls) VALUES (?,?,?,0)', id, o.display || 'A' + String(n).padStart(3, '0'), n);
    return id;
  };
  const service = (name, category) => db.run('INSERT INTO services(code, name, category, price) VALUES (?,?,?,100000)', `S${++n}${Date.now() % 100000}`, name, category).id;
  const order = (vid, sid, by) => db.run('INSERT INTO visit_services(visit_id, service_id, quantity, unit_price, ordered_by) VALUES (?,?,1,100000,?)', vid, sid, by).id;
  return { t, nurse, doc, recep, db, patient, visit, service, order };
}

test('DD: hàm kiểm tra sinh hiệu trên máy KHỚP máy chủ (ngưỡng, thông báo, BMI, huyết áp)', async () => {
  const { checkVitals, derive, RANGES, KEYS } = await import('../web/src/staff/dd/vitals.js');
  const s = await setup();
  try {
    const { v, e } = await (async () => { const v = s.visit(s.patient()); const o = await s.nurse.post(`/api/clinical/visits/${v}/open`); assert.equal(o.status, 200); return { v, e: o.data.encounter_id }; })();
    const put = async (body) => { const r = await s.nurse.put(`/api/clinical/encounters/${e}/vitals`, { ...body, confirm: true }); assert.equal(r.status, 200, JSON.stringify(r.data)); return r.data; };
    const base = { temp: 36.8, pulse: 80, bp_sys: 120, bp_dia: 80, resp: 18, spo2: 98, weight: 60, height: 165, waist: 80, glucose: 5.5 };
    const nullAll = Object.fromEntries(KEYS.map((k) => [k, null]));
    const cases = [base];
    // sát hai biên của từng chỉ số: trong khoảng, ngay biên, ngay ngoài biên
    for (const k of KEYS) {
      const [lo, hi] = RANGES[k];
      const d = (k === 'weight' || k === 'glucose') ? 0.1 : 1;
      for (const val of [lo, hi, +(lo - d).toFixed(2), +(hi + d).toFixed(2)]) cases.push({ ...base, [k]: val });
    }
    cases.push({ ...base, bp_sys: 100, bp_dia: 100 }, { ...base, bp_sys: 90, bp_dia: 95 }, { ...base, bp_sys: 200, bp_dia: 130 }, { ...base, temp: 37.5 }, { ...base, temp: 35.4 },
      { ...base, spo2: 93 }, { ...base, pulse: 101 }, { ...base, pulse: 49 }, { ...base, bp_sys: 150, bp_dia: 95 }, { temp: 40 });
    for (const c of cases) {
      const r = await put({ ...nullAll, ...c });
      const mine = checkVitals(c);
      assert.deepEqual(mine, r.issues, 'ngưỡng lệch với ' + JSON.stringify(c));
      if (!mine.length || true) {
        const dv = derive(c), sv = r.vitals;
        assert.equal(dv.bmi, sv.bmi, 'BMI ' + JSON.stringify(c));
        assert.equal(dv.bp_class, sv.bp_class, 'phân loại huyết áp ' + JSON.stringify(c));
        assert.deepEqual(dv.flags, sv.flags, 'cờ bất thường ' + JSON.stringify(c));
      }
      // không xác nhận: máy chủ chặn đúng khi hàm trên máy báo có vấn đề
      const r2 = await s.nurse.put(`/api/clinical/encounters/${e}/vitals`, { ...nullAll, ...c });
      assert.equal(!!r2.data.needs_confirmation, mine.length > 0, 'needs_confirmation ' + JSON.stringify(c));
    }
  } finally { await s.t.stop(); }
});

test('DD: hàng chờ m_dd: vai trò, nhận diện, đã đo/chưa đo, chi nhánh, không lộ lý do khám', async () => {
  const s = await setup();
  try {
    assert.equal((await s.recep.get('/api/m/dd/queue')).status, 403);
    assert.equal((await s.doc.get('/api/m/dd/queue')).status, 403);
    const p1 = s.patient({ name: 'Lê Văn Một', dob: '1990-01-02', allergy: 'Penicillin' });
    const p2 = s.patient({ name: 'Phạm Thị Hai' });
    const p3 = s.patient({ name: 'Ngoài Chi Nhánh' });
    const v1 = s.visit(p1, { display: 'A001', room: 'PK1' });
    const v2 = s.visit(p2, { display: 'B001', room: 'PK2' });
    s.visit(p3, { branch: 2 });
    s.visit(s.patient(), { status: 'completed' });
    let r = await s.nurse.get('/api/m/dd/queue');
    assert.equal(r.status, 200);
    assert.equal(r.data.items.length, 2, 'chỉ chi nhánh của mình, chỉ chờ/đang khám');
    assert.deepEqual(r.data.rooms, ['PK1', 'PK2']);
    assert.equal(r.data.pending, 2);
    const a = r.data.items.find((x) => x.visit_id === v1);
    assert.equal(a.full_name, 'Lê Văn Một'); assert.equal(a.dob, '1990-01-02'); assert.ok(a.patient_code); assert.equal(a.display_no, 'A001');
    assert.equal(a.has_allergy, true); assert.equal(a.vitals_done, false); assert.equal(a.encounter_id, null);
    assert.ok(!('reason' in a) && !('allergy' in a), 'không trả lý do khám/nội dung dị ứng trong danh sách');
    assert.equal((await s.nurse.get('/api/m/dd/queue?room=PK2')).data.items.length, 1);
    // mở bệnh án, ghi sinh hiệu -> đã đo
    const o = await s.nurse.post(`/api/clinical/visits/${v1}/open`);
    assert.equal(o.status, 200);
    r = await s.nurse.get('/api/m/dd/queue');
    assert.equal(r.data.items.find((x) => x.visit_id === v1).vitals_done, false, 'mở bệnh án chưa phải đã đo');
    assert.equal((await s.nurse.put(`/api/clinical/encounters/${o.data.encounter_id}/vitals`, { temp: 37, pulse: 80 })).status, 200);
    r = await s.nurse.get('/api/m/dd/queue');
    assert.equal(r.data.items.find((x) => x.visit_id === v1).vitals_done, true);
    assert.equal(r.data.items.find((x) => x.visit_id === v2).vitals_done, false);
    assert.equal(r.data.pending, 1);
  } finally { await s.t.stop(); }
});

test('DD: chi tiết lượt khám m_dd: nhận diện 2 yếu tố, dị ứng, sinh hiệu, chặn chi nhánh khác, ghi dị ứng, 400/404', async () => {
  const s = await setup();
  try {
    const p = s.patient({ name: 'Võ Minh Ba', dob: '1975-12-30', allergy: 'Hải sản' });
    const v = s.visit(p, { display: 'C007' });
    assert.equal((await s.recep.get(`/api/m/dd/visits/${v}`)).status, 403);
    assert.equal((await s.nurse.get('/api/m/dd/visits/99999')).status, 404);
    assert.equal((await s.nurse.get(`/api/m/dd/visits/${s.visit(s.patient(), { branch: 2 })}`)).status, 403);
    assert.equal((await s.nurse.get(`/api/m/dd/visits/${s.visit(s.patient(), { status: 'cancelled' })}`)).status, 403);
    let r = await s.nurse.get(`/api/m/dd/visits/${v}`);
    assert.equal(r.status, 200);
    assert.equal(r.data.full_name, 'Võ Minh Ba'); assert.equal(r.data.dob, '1975-12-30'); assert.equal(r.data.display_no, 'C007'); assert.equal(r.data.allergy, 'Hải sản');
    assert.equal(r.data.encounter_id, null);
    const o = await s.nurse.post(`/api/clinical/visits/${v}/open`);
    const put = await s.nurse.put(`/api/clinical/encounters/${o.data.encounter_id}/vitals`, { temp: 36.5, bp_sys: 118, bp_dia: 76 });
    assert.equal(put.status, 200);
    r = await s.nurse.get(`/api/m/dd/visits/${v}`);
    assert.equal(r.data.encounter_id, o.data.encounter_id); assert.equal(r.data.vitals.temp, 36.5); assert.equal(r.data.locked, false);
    // dị ứng qua API clinical (cần mạng)
    assert.equal((await s.nurse.post(`/api/clinical/encounters/${o.data.encounter_id}/allergy`, { text: 'x' })).status, 400);
    const al = await s.nurse.post(`/api/clinical/encounters/${o.data.encounter_id}/allergy`, { text: 'Aspirin' });
    assert.equal(al.status, 200);
    assert.match((await s.nurse.get(`/api/m/dd/visits/${v}`)).data.allergy, /Aspirin/);
    // nhật ký
    assert.ok(s.db.get("SELECT 1 AS x FROM audit_log WHERE action = 'view' AND detail LIKE '%m_dd%'"), 'có nhật ký xem');
  } finally { await s.t.stop(); }
});

test('DD: thủ thuật m_dd: chỉ nhóm procedure, nhận diện, làm xong qua clinical/orders/:id/result', async () => {
  const s = await setup();
  try {
    const p = s.patient({ name: 'Đinh Thị Tư', dob: '2001-07-07' });
    const v = s.visit(p, { display: 'D004' });
    const proc = s.service('Tiêm bắp', 'procedure'), lab = s.service('Đường huyết', 'lab');
    const o1 = s.order(v, proc, s.doc.userId), o2 = s.order(v, lab, s.doc.userId);
    s.db.run('INSERT INTO clinical_order_notes(visit_service_id, note, dx_hint) VALUES (?,?,?)', o1, 'Tiêm mông phải', 'bí mật chẩn đoán');
    assert.equal((await s.recep.get('/api/m/dd/tasks')).status, 403);
    let r = await s.nurse.get('/api/m/dd/tasks');
    assert.equal(r.status, 200);
    assert.deepEqual(r.data.items.map((x) => x.id), [o1], 'chỉ thủ thuật, không có xét nghiệm');
    assert.equal(r.data.items[0].full_name, 'Đinh Thị Tư'); assert.equal(r.data.items[0].dob, '2001-07-07'); assert.equal(r.data.items[0].note, 'Tiêm mông phải');
    assert.ok(!JSON.stringify(r.data).includes('bí mật'), 'không lộ chẩn đoán gợi ý');
    r = await s.nurse.get(`/api/m/dd/tasks/${o1}`);
    assert.equal(r.status, 200); assert.equal(r.data.service_name, 'Tiêm bắp'); assert.equal(r.data.status, 'ordered');
    assert.equal((await s.nurse.get(`/api/m/dd/tasks/${o2}`)).status, 403, 'xét nghiệm không phải việc điều dưỡng');
    assert.equal((await s.nurse.get('/api/m/dd/tasks/99999')).status, 404);
    assert.equal((await s.nurse.post(`/api/clinical/orders/${o1}/result`, { result: '  ' })).status, 400);
    assert.equal((await s.nurse.post(`/api/clinical/orders/${o1}/result`, { result: 'Đã thực hiện' })).status, 200);
    assert.equal((await s.nurse.get('/api/m/dd/tasks')).data.items.length, 0);
    r = await s.nurse.get('/api/m/dd/tasks?state=done');
    assert.deepEqual(r.data.items.map((x) => x.id), [o1]);
    const d = await s.nurse.get(`/api/m/dd/tasks/${o1}`);
    assert.equal(d.data.status, 'done'); assert.equal(d.data.result, 'Đã thực hiện');
    assert.equal((await s.nurse.post(`/api/clinical/orders/${o1}/result`, { result: 'lại' })).status, 409, 'gửi lại bị từ chối');
    // Rà soát bảo mật: lượt khám đã kết thúc thì điều dưỡng không còn xem được thủ thuật/kết quả (như GET /api/clinical/orders)
    s.db.run("UPDATE visits SET status = 'done' WHERE id = ?", v);
    assert.deepEqual((await s.nurse.get('/api/m/dd/tasks?state=done')).data.items.map((x) => x.id), [], 'lượt đã xong: không còn trong danh sách');
    assert.equal((await s.nurse.get(`/api/m/dd/tasks/${o1}`)).status, 403, 'lượt đã xong: không đọc được kết quả');
  } finally { await s.t.stop(); }
});

test('DD: nguồn tin đẩy dd_waiting: start/scan, đúng người nhận, tin trung tính', async () => {
  const src = require('../modules/push/sources/dd.js');
  assert.equal(src.length, 1);
  const [d] = src;
  assert.match(d.key, /^dd_[a-z0-9_]+$/); assert.ok(d.every >= 15); assert.deepEqual(d.tables, ['visits']);
  assert.ok(d.title.length <= 40 && d.body(1).length <= 100 && d.body(5).length <= 100);
  assert.match(d.body(3), /3/);
  for (const txt of [d.title, d.body(1), d.body(2)]) assert.doesNotMatch(txt, /BN|Nguyễn|Trần|Lê |tuổi|sinh hiệu: \d/);
  const s = await setup();
  try {
    s.visit(s.patient());
    const mark = d.start(s.t.db);
    assert.ok(mark > 0);
    assert.deepEqual(d.scan(s.t.db, mark), [], 'không đẩy việc cũ');
    const a = s.visit(s.patient({ name: 'Người mới' }));
    s.visit(s.patient(), { branch: 2 });
    s.visit(s.patient(), { status: 'completed' });
    const out = d.scan(s.t.db, mark);
    assert.equal(out.length, 2, 'chỉ lượt đang chờ (kể cả chi nhánh khác: lọc người nhận theo branch_id)');
    assert.deepEqual(out.map((x) => x.branch_id), [1, 2]);
    for (const x of out) { assert.deepEqual(x.roles, ['nurse']); assert.deepEqual(Object.keys(x).sort(), ['branch_id', 'id', 'roles']); }
    assert.equal(out[0].id, a);
    assert.deepEqual(d.scan(s.t.db, out[1].id), []);
  } finally { await s.t.stop(); }
});
