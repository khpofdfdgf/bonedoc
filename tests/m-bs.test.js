// Nhóm BS (đợt 4): app Bác sĩ trên điện thoại. Kiểm thử nguồn tin đẩy, các API mà màn hình dùng (đúng vai trò/phạm vi) và tính nhất quán của màn hình.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { start } = require('./helper');
const SOURCES = require('../modules/push/sources/bs.js');

const ROOT = path.join(__dirname, '..');
const CRIT = [{ name: 'Glucose', value: '1.5', unit: 'mmol/L', ref_low: 3.9, ref_high: 6.4, crit_low: 2.2, crit_high: 25 }];
const NORMAL = [{ name: 'Glucose', value: '5.2', unit: 'mmol/L', ref_low: 3.9, ref_high: 6.4, crit_low: 2.2, crit_high: 25 }];

async function setup() {
  const t = await start();
  const doc = await t.login('doctor');
  await t.admin.put(`/api/users/${doc.userId}`, { practice_license_no: 'CCHN-BS-01' });
  const doc2 = await t.login('doctor');
  const nurse = await t.login('nurse');
  const tech = await t.login('technician');
  await t.admin.put(`/api/users/${tech.userId}`, { practice_license_no: 'KTV-BS-01' });
  const recep = await t.login('receptionist');
  const db = t.db;
  let n = 0;
  const patient = (o = {}) => db.run('INSERT INTO patients(code, full_name, dob, gender, allergy) VALUES (?,?,?,?,?)',
    `BS${++n}${Date.now() % 100000}`, o.name || 'Nguyễn Thị Bs', o.dob || '1985-03-04', 'female', o.allergy ?? null).id;
  const visit = (pid, doctorId = null, status = 'waiting') => db.run('INSERT INTO visits(code, patient_id, doctor_id, status, reason, queue_no, room) VALUES (?,?,?,?,?,?,?)',
    `BV${++n}${Date.now() % 100000}`, pid, doctorId, status, 'Đau đầu', n, 'P1').id;
  const svc = (cat, name = 'XN đường huyết') => db.run('INSERT INTO services(code, name, category, price) VALUES (?,?,?,?)', `BSV${++n}${Date.now() % 1e6}`, name, cat, 50000).id;
  // Bác sĩ `c` chỉ định một xét nghiệm cho bệnh nhân mới, kỹ thuật viên nhập `values` (trả luôn vì không bật bước duyệt riêng)
  const lab = async (c, values, o = {}) => {
    const pid = patient(o);
    const v = visit(pid, c.userId, 'waiting');
    const s = await c.post(`/api/clinical/visits/${v}/start`);
    assert.equal(s.status, 200, JSON.stringify(s.data));
    const od = await c.post(`/api/clinical/encounters/${s.data.encounter_id}/orders`, { service_id: svc('lab') });
    assert.equal(od.status, 200, JSON.stringify(od.data));
    const id = od.data.id;
    assert.equal((await tech.post(`/api/clinical/lab/${id}/collect`)).status, 200);
    assert.equal((await tech.post(`/api/clinical/lab/${id}/start`)).status, 200);
    const r = await tech.post(`/api/clinical/lab/${id}/result`, { values });
    assert.equal(r.status, 200, JSON.stringify(r.data));
    return { id, pid, v, e: s.data.encounter_id };
  };
  return { t, doc, doc2, nurse, tech, recep, db, patient, visit, svc, lab };
}

test('BS: nguồn tin đẩy đúng hợp đồng 6.1 (khóa, bảng, chu kỳ, tin trung tính)', () => {
  assert.ok(Array.isArray(SOURCES) && SOURCES.length >= 1);
  const keys = new Set();
  for (const s of SOURCES) {
    assert.match(s.key, /^bs_[a-z0-9_]+$/); assert.ok(!keys.has(s.key)); keys.add(s.key);
    assert.ok(Array.isArray(s.tables) && s.tables.length);
    assert.ok(s.every >= 15);
    assert.equal(typeof s.start, 'function'); assert.equal(typeof s.scan, 'function');
    assert.ok(s.title.length <= 40);
    for (const k of [1, 2, 7]) {
      const b = s.body(k);
      assert.ok(b.length <= 100);
      // trung tính: chỉ có số lượng, không tên người/xét nghiệm/giá trị
      assert.ok(!/\d/.test(b.replace(String(k), '')), b);
    }
    assert.match(s.ref, /^#bs_/);
  }
  assert.equal(SOURCES.find((s) => s.key === 'bs_critical').urgent, true);
  assert.equal(SOURCES.find((s) => s.key === 'bs_critical').quiet, 60);
  assert.equal(SOURCES.find((s) => s.key === 'bs_results').quiet, 900);
});

test('BS: bs_critical chỉ báo đúng bác sĩ chỉ định, không đẩy việc cũ, không đọc cột mã hóa', async () => {
  const s = await setup();
  try {
    const src = SOURCES.find((x) => x.key === 'bs_critical');
    await s.lab(s.doc, CRIT, { name: 'Việc cũ' });
    const mark = src.start(s.db);
    assert.ok(mark > 0, 'mốc = id lớn nhất hiện có');
    assert.deepEqual(src.scan(s.db, mark), [], 'không đẩy việc cũ');
    await s.lab(s.doc, NORMAL);
    assert.deepEqual(src.scan(s.db, mark), [], 'kết quả bình thường không có cảnh báo');
    await s.lab(s.doc2, CRIT);
    await s.lab(s.doc, CRIT);
    const out = src.scan(s.db, mark);
    assert.equal(out.length, 2);
    assert.deepEqual(out.map((x) => x.users), [[s.doc2.userId], [s.doc.userId]], 'đúng bác sĩ chỉ định');
    assert.ok(out[0].id < out[1].id && out[0].id > mark);
    for (const x of out) assert.deepEqual(Object.keys(x).sort(), ['id', 'users'], 'chỉ id + người nhận (không tên, không nội dung)');
    assert.deepEqual(src.scan(s.db, out[1].id), [], 'qua mốc mới thì hết');
  } finally { await s.t.stop(); }
});

test('BS: bs_results báo bác sĩ chỉ định khi có kết quả; ca nguy kịch và kết quả tự nhập không báo lần hai', async () => {
  const s = await setup();
  try {
    const src = SOURCES.find((x) => x.key === 'bs_results');
    const mark = src.start(s.db);
    await s.lab(s.doc, NORMAL);
    await s.lab(s.doc, CRIT);
    // bác sĩ tự ghi kết quả trực tiếp (không qua quy trình KTV)
    const pid = s.patient();
    const v = s.visit(pid, s.doc.userId);
    const st = await s.doc.post(`/api/clinical/visits/${v}/start`);
    const od = await s.doc.post(`/api/clinical/encounters/${st.data.encounter_id}/orders`, { service_id: s.svc('procedure', 'Thủ thuật') });
    assert.equal((await s.doc.post(`/api/clinical/orders/${od.data.id}/result`, { result: 'Đã làm' })).status, 200);
    const out = src.scan(s.db, mark);
    assert.equal(out.length, 3);
    assert.deepEqual(out.map((x) => x.users), [[s.doc.userId], [], []]);
    for (const x of out) assert.deepEqual(Object.keys(x).sort(), ['id', 'users']);
  } finally { await s.t.stop(); }
});

test('BS: hàng chờ của tôi / tất cả; sinh hiệu điều dưỡng hiện ở bệnh án; mời vào khám; vai trò khác bị chặn', async () => {
  const s = await setup();
  try {
    const mineP = s.patient({ name: 'Bệnh nhân của tôi', allergy: 'Penicillin' });
    const otherP = s.patient({ name: 'Bệnh nhân bác sĩ khác' });
    const freeP = s.patient({ name: 'Bệnh nhân chưa giao' });
    const vMine = s.visit(mineP, s.doc.userId), vOther = s.visit(otherP, s.doc2.userId), vFree = s.visit(freeP, null);
    const mine = (await s.doc.get('/api/clinical/queue')).data.map((x) => x.id);
    assert.ok(mine.includes(vMine) && mine.includes(vFree) && !mine.includes(vOther), 'mặc định: của tôi + chưa giao');
    const all = (await s.doc.get('/api/clinical/queue?all=1')).data.map((x) => x.id);
    assert.ok(all.includes(vOther));
    const row = (await s.doc.get('/api/clinical/queue')).data.find((x) => x.id === vMine);
    for (const k of ['queue_no', 'full_name', 'dob', 'reason', 'status', 'registered_at', 'has_allergy', 'patient_id']) assert.ok(k in row, 'thiếu ' + k);
    assert.ok(row.has_allergy);
    // điều dưỡng mở bệnh án + đo sinh hiệu, bác sĩ thấy ở visits/:id/encounter (nguồn của bs_visit)
    assert.equal((await s.doc.get(`/api/clinical/visits/${vMine}/encounter`)).status, 404, 'chưa có bệnh án: màn hình dùng hồ sơ thay thế');
    const o = await s.nurse.post(`/api/clinical/visits/${vMine}/open`);
    assert.equal(o.status, 200, JSON.stringify(o.data));
    assert.equal((await s.nurse.put(`/api/clinical/encounters/${o.data.encounter_id}/vitals`, { temp: 37.2, pulse: 80, bp_sys: 120, bp_dia: 80, spo2: 98 })).data.ok, true);
    const e = (await s.doc.get(`/api/clinical/visits/${vMine}/encounter`)).data;
    assert.equal(e.encounter.vitals.pulse, 80);
    assert.equal(e.patient.allergy, 'Penicillin');
    assert.ok(e.patient.code && e.patient.dob, 'có mã + ngày sinh để nhận diện 2 yếu tố');
    assert.ok(Array.isArray(e.orders) && Array.isArray(e.prescriptions));
    // mời vào khám
    assert.equal((await s.doc2.post(`/api/clinical/visits/${vMine}/start`)).status, 403, 'bác sĩ khác không mời được lượt của tôi');
    assert.equal((await s.recep.post(`/api/clinical/visits/${vMine}/start`)).status, 403);
    assert.equal((await s.nurse.post(`/api/clinical/visits/${vMine}/start`)).status, 403);
    const st = await s.doc.post(`/api/clinical/visits/${vMine}/start`);
    assert.equal(st.status, 200);
    assert.equal(s.db.get('SELECT status FROM visits WHERE id = ?', vMine).status, 'examining');
    // hồ sơ chỉ đọc (bs_patient)
    const rec = await s.doc.get(`/api/clinical/records/${mineP}`);
    assert.equal(rec.status, 200);
    assert.equal(rec.data.patient.allergy, 'Penicillin');
    assert.equal((await s.doc.get(`/api/clinical/patients/${mineP}/chronic`)).status, 200);
  } finally { await s.t.stop(); }
});

test('BS: kết quả nguy kịch: danh sách, xem chi tiết, xác nhận đã biết (đúng người, một lần)', async () => {
  const s = await setup();
  try {
    const a = await s.lab(s.doc, CRIT, { name: 'Ca nguy kịch' });
    const b = await s.lab(s.doc2, CRIT);
    const list = (await s.doc.get('/api/clinical/lab/alerts?open=1')).data;
    assert.equal(list.length, 1, 'chỉ cảnh báo của chính mình');
    assert.equal(list[0].visit_service_id, a.id);
    assert.ok(list[0].message && !list[0].ack_at);
    // chi tiết kết quả (bs_result)
    const d = (await s.doc.get(`/api/clinical/lab/${a.id}`)).data;
    assert.equal(d.stage, 'approved'); assert.equal(d.critical, true);
    assert.equal(d.values[0].flag, 'LL');
    for (const k of ['full_name', 'birth_year', 'patient_code', 'visit_code', 'service_name']) assert.ok(d[k], 'thiếu ' + k);
    assert.equal((await s.doc.get(`/api/clinical/lab/${b.id}`)).status, 200, 'cùng chi nhánh, ca đang chờ/khám: xem được như bản máy tính');
    // xác nhận
    const id = list[0].id;
    assert.equal((await s.doc2.post(`/api/clinical/lab/alerts/${id}/ack`, { note: 'x' })).status, 404, 'bác sĩ khác không xác nhận hộ');
    for (const c of [s.tech, s.nurse, s.recep]) assert.equal((await c.post(`/api/clinical/lab/alerts/${id}/ack`, {})).status, 403);
    assert.equal((await s.doc.post(`/api/clinical/lab/alerts/${id}/ack`, { note: 'Đã gọi bệnh nhân' })).status, 200);
    assert.equal((await s.doc.post(`/api/clinical/lab/alerts/${id}/ack`, {})).status, 409, 'lần hai: 409 (gửi lại từ hộp thư đi an toàn)');
    const row = s.db.get('SELECT ack_by, ack_at, ack_note FROM clinical_alerts WHERE id = ?', id);
    assert.equal(row.ack_by, s.doc.userId); assert.ok(row.ack_at); assert.equal(row.ack_note, 'Đã gọi bệnh nhân');
    assert.ok(s.db.get("SELECT 1 FROM audit_log WHERE action = 'ack_alert'"));
    assert.equal((await s.doc.get('/api/clinical/lab/alerts?open=1')).data.length, 0);
    assert.equal((await s.doc.get('/api/clinical/lab/alerts')).data.length, 1, 'danh sách đầy đủ vẫn có (đã xác nhận)');
  } finally { await s.t.stop(); }
});

test('BS: kết quả mới (orders), tái khám, phát hành lên app bệnh nhân: quyền bác sĩ', async () => {
  const s = await setup();
  try {
    const a = await s.lab(s.doc, NORMAL);
    const od = (await s.doc.get('/api/clinical/orders?status=done')).data;
    const x = od.find((o) => o.id === a.id);
    assert.ok(x, 'kết quả đã trả có trong danh sách');
    assert.equal(x.ordered_by, s.doc.userId, 'lọc "của tôi" theo người chỉ định');
    for (const k of ['service_name', 'category', 'full_name', 'result_at', 'visit_code']) assert.ok(x[k], 'thiếu ' + k);
    // tái khám: bác sĩ đọc được, tách theo bác sĩ phụ trách
    const f = await s.doc.post('/api/reception/followups', { patient_id: a.pid, doctor_id: s.doc.userId, after_days: 7, note: 'Tái khám sau 1 tuần' });
    assert.equal(f.status, 200, JSON.stringify(f.data));
    const fl = (await s.doc.get('/api/reception/followups?status=pending')).data;
    const mine = fl.find((r) => r.id === f.data.id);
    assert.ok(mine && mine.doctor_id === s.doc.userId && mine.full_name && mine.patient_code && 'phone' in mine && 'overdue' in mine);
    assert.equal((await s.doc2.post(`/api/reception/followups/${f.data.id}/book`, {})).status, 403, 'bác sĩ không đặt lịch (nút ẩn trên app)');
    // phát hành kết quả: module có thể chưa bật tính năng trong CSDL thử; nếu có thì bác sĩ được liệt kê
    const pr = await s.doc.get('/api/pa-records/results?days=30');
    assert.ok([200, 404].includes(pr.status), 'trạng thái ' + pr.status);
    if (pr.status === 200) {
      const it = pr.data.items.find((i) => i.kind === 'lab' && i.id === a.id);
      assert.ok(it && it.state_label && 'has_app' in it);
      assert.equal((await s.nurse.get('/api/pa-records/results')).status, 403);
    }
  } finally { await s.t.stop(); }
});

test('BS: màn hình, tab và nhóm tệp nhất quán; icon hợp lệ; không lưu dữ liệu ra localStorage/console', async () => {
  const { APPS } = await import('../web/src/staff/apps.js');
  const bs = APPS.find((a) => a.key === 'bs');
  const dir = path.join(ROOT, 'web', 'src', 'staff', 'screens');
  for (const tab of bs.tabs.filter((x) => x.key !== 'me')) assert.ok(fs.existsSync(path.join(dir, tab.key + '.jsx')), 'thiếu màn hình tab ' + tab.key);
  const screens = ['bs_queue', 'bs_results', 'bs_followups', 'bs_visit', 'bs_result', 'bs_patient', 'bs_image'];
  const icons = fs.readFileSync(path.join(ROOT, 'web', 'src', 'ui', 'icons.js'), 'utf8');
  const files = [...screens.map((k) => path.join(dir, k + '.jsx')), ...fs.readdirSync(path.join(ROOT, 'web', 'src', 'staff', 'bs')).filter((f) => f.endsWith('.jsx')).map((f) => path.join(ROOT, 'web', 'src', 'staff', 'bs', f))];
  for (const f of files) {
    assert.ok(fs.existsSync(f), 'thiếu ' + f);
    const src = fs.readFileSync(f, 'utf8');
    if (path.dirname(f) === dir) assert.ok(/export default function/.test(src), path.basename(f) + ': thiếu export default');
    assert.ok(!/console\.(log|info|debug)|localStorage|sessionStorage|caches\./.test(src), path.basename(f) + ': không ghi dữ liệu ra máy/log');
    for (const m of src.matchAll(/\bicon="([a-z0-9-]+)"/g)) assert.ok(new RegExp(`['"]?${m[1]}['"]?\\s*:`).test(icons), `${path.basename(f)}: icon không có: ${m[1]}`);
  }
  for (const k of screens) {
    const src = fs.readFileSync(path.join(dir, k + '.jsx'), 'utf8');
    assert.ok(/export const roles = \['doctor'\]/.test(src), k + ': giới hạn vai trò bác sĩ');
    if (!bs.tabs.some((x) => x.key === k)) assert.ok(/export const tab = '/.test(src) || k === 'bs_visit', k + ': màn hình chi tiết khai báo tab');
  }
  // chi tiết: nhận diện 2 yếu tố
  for (const k of ['bs_visit', 'bs_result', 'bs_patient']) assert.ok(/PatientHead/.test(fs.readFileSync(path.join(dir, k + '.jsx'), 'utf8')), k + ': thiếu nhận diện người bệnh');
  // không kê đơn/kết thúc khám trên điện thoại
  for (const k of screens) assert.ok(!/\/(prescribe|finish)\b/.test(fs.readFileSync(path.join(dir, k + '.jsx'), 'utf8')), k + ': không kê đơn/kết thúc khám');
  assert.ok(!/break-glass/.test(fs.readFileSync(path.join(dir, 'bs_patient.jsx'), 'utf8').replace(/\/\/.*$/gm, '')), 'không có phá kính trên điện thoại');
});
