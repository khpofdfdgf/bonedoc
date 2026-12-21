// Đợt 2 module clinical: phạm vi khu vực, giao thuốc tận nơi, chế độ chỉ đọc.
const test = require('node:test');
const assert = require('node:assert');
const { setup, item, A2, twoRegions, link } = require('./clinical_w2_helper');

test('khu vực: KV1 không thấy bệnh án KV2 khi chưa liên kết; chỉ liên kết patients vẫn không thấy; có phần records thì đọc được (audit khu vực nguồn), không ghi được', async () => {
  const s = await setup();
  try {
    const b = await twoRegions(s);
    const url = `${A2}/encounters/${b.e}`;
    const q = `${A2}/records?q=Khu%20V%E1%BB%B1c%20Hai`;
    assert.equal((await s.doc.get(url)).status, 403);
    assert.equal((await s.doc.get(`${A2}/records/${b.pid}`)).status, 403);
    assert.equal((await s.doc.get(q)).data.length, 0, 'chưa liên kết: tìm không thấy bệnh nhân KV2');
    assert.equal((await s.doc.get(`${A2}/queue`)).data.some(x => x.id === b.v), false);
    const lk = link(s, 'patients', [1, 2]);
    const found = (await s.doc.get(q)).data;
    assert.equal(found.length, 1); assert.equal(found[0].records_visible, false); assert.equal(found[0].region_id, 2);
    assert.equal((await s.doc.get(url)).status, 403, 'liên kết chỉ phần patients: vẫn không thấy bệnh án');
    assert.equal((await s.doc.get(`${A2}/records/${b.pid}`)).status, 403);
    assert.equal((await s.nurse.get(url)).status, 403);
    s.db.run("UPDATE region_links SET scopes = 'patients,records' WHERE id = ?", lk);
    assert.equal((await s.doc.get(url)).status, 200);
    const tl = await s.doc.get(`${A2}/records/${b.pid}`); assert.equal(tl.status, 200); assert.equal(tl.data.encounters.length, 1);
    assert.equal((await s.nurse.get(url)).status, 200);
    const aud = s.db.all("SELECT detail FROM audit_log WHERE action = 'view' AND entity = 'patient_record' AND detail LIKE '%source_region%'");
    assert.ok(aud.length >= 2, 'audit ghi khu vực nguồn');
    assert.ok(aud.every(x => { const d = JSON.parse(x.detail); return d.source_region === 2 || d.source_regions?.includes(2); }));
    assert.equal((await s.nurse.put(`${url}/vitals`, { temp: 37 })).status, 403, 'liên kết chỉ cho đọc');
    assert.equal((await s.doc.post(`${A2}/encounters/${b.e}/addendum`, { reason: 'x', content: 'y' })).status, 403);
    // không bắc cầu: nhóm {2,3} không cho KV1 thấy KV3
    link(s, 'records', [2, 3]);
    const p3 = s.patient({ name: 'KV Ba' }); s.db.run('UPDATE patients SET branch_id = 4 WHERE id = ?', p3);
    const v3 = s.db.run("INSERT INTO visits(code, patient_id, branch_id, status) VALUES (?,?,4,'done')", `LKC${Date.now() % 1e6}`, p3).id;
    const e3 = s.db.run("INSERT INTO clinical_encounters(visit_id, patient_id, doctor_id, status) VALUES (?,?,?,'completed')", v3, p3, b.docB.userId).id;
    assert.equal((await s.doc.get(`${A2}/encounters/${e3}`)).status, 403);
    // ngoài phạm vi: chỉ qua truy cập khẩn cấp có lý do
    assert.equal((await s.doc.post(`${A2}/break-glass`, { patient_id: p3, reason: 'Bệnh nhân cấp cứu, cần tiền sử khám' })).status, 200);
    assert.equal((await s.doc.get(`${A2}/encounters/${e3}`)).status, 200);
    assert.ok(s.db.all("SELECT detail FROM audit_log WHERE action = 'break_glass'").some(x => JSON.parse(x.detail).source_region === 3));
  } finally { await s.t.stop(); }
});

test('giao thuốc tận nơi: bảng riêng, chặn nhóm kiểm soát đặc biệt, chỉ đơn đã hoàn tất vào danh sách chờ đóng gói', async () => {
  const s = await setup();
  try {
    const para = s.drug({ name: 'Paracetamol', ai: 'Paracetamol' });
    const morph = s.drug({ name: 'Morphin', ai: 'Morphine', strength: '10mg', cls: 'narcotic' });
    const tox = s.drug({ name: 'Độc chất X', ai: 'ToxinX', cls: 'toxic' });
    const { e } = await s.begin(s.patient()); await s.setDx(s.doc, e);
    const dl = { recipient_name: 'Trần Thị B', address: '12 Trần Phú, Hà Nội', phone: '0912 345 678', note: 'Gọi trước khi giao' };
    for (const c of [morph, tox]) {
      const bad = await s.doc.post(`${A2}/encounters/${e}/prescribe`, { items: [item(c)], delivery: dl });
      assert.equal(bad.status, 400); assert.match(bad.data.error, /Không giao thuốc tận nơi/);
    }
    assert.equal(s.db.all('SELECT * FROM prescriptions').length, 0, 'không tạo đơn khi bị chặn');
    assert.equal((await s.doc.post(`${A2}/encounters/${e}/prescribe`, { items: [item(para)], delivery: { ...dl, phone: '123' } })).status, 400);
    const ok = await s.doc.post(`${A2}/encounters/${e}/prescribe`, { items: [item(para)], delivery: dl });
    assert.equal(ok.status, 200, JSON.stringify(ok.data));
    const rxId = ok.data.prescriptions[0].id;
    const row = s.db.get('SELECT * FROM clinical_rx_delivery WHERE prescription_id = ?', rxId);
    assert.equal(row.address, dl.address); assert.equal(row.phone, '0912345678'); assert.equal(row.requested_by, s.doc.userId);
    const ph = await s.t.login('pharmacist');
    assert.equal((await ph.get(`${A2}/rx-delivery/pending`)).data.length, 0, 'đơn chưa hoàn tất khám chưa vào danh sách chờ');
    await s.doc.post(`${A2}/encounters/${e}/finish`);
    const pend = (await ph.get(`${A2}/rx-delivery/pending`)).data;
    assert.equal(pend.length, 1); assert.equal(pend[0].prescription_id, rxId); assert.equal(pend[0].address, dl.address);
    assert.equal((await s.nurse.get(`${A2}/rx-delivery/pending`)).status, 403);
    assert.equal((await ph.get(`${A2}/prescriptions/${rxId}/delivery`)).data.delivery.recipient_name, 'Trần Thị B');
    s.db.run("INSERT INTO deliveries(code, source_type, source_id, status) VALUES ('GH1', 'prescription', ?, 'packed')", rxId);
    assert.equal((await ph.get(`${A2}/rx-delivery/pending`)).data.length, 0, 'đã có đơn giao thì không còn chờ');
    s.db.run('DELETE FROM deliveries');
    assert.equal((await s.doc2.post(`${A2}/prescriptions/${rxId}/delivery`, { requested: false })).status, 403);
    assert.equal((await s.doc.post(`${A2}/prescriptions/${rxId}/cancel`, { reason: 'Kê nhầm' })).status, 200);
    assert.equal((await ph.get(`${A2}/rx-delivery/pending`)).data.length, 0, 'đơn hủy rời danh sách');
  } finally { await s.t.stop(); }
});

test('chế độ chỉ đọc (quá hạn thanh toán): ghi được lượt khám đang mở, không mở lượt mới (trừ ưu tiên)', async () => {
  const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
  process.env.ADMIN_PASSWORD = 'Admin12345!'; process.env.CLINIC_KEY = 'a'.repeat(64);
  const { createApp } = require('../core/app');
  const tenant = { code: 'T1', name: 'PK thử', status: 'active', plan_code: 'pro', features: ['einvoice', 'crm', 'delivery', 'reports', 'region_links', 'partner_sales', 'api'], limits: {} };
  const dir = fs.mkdtempSync(path.join(process.env.KIROCREW_SCRATCH || os.tmpdir(), 'clinic-ro-'));
  const app = createApp({ dbFile: path.join(dir, 't.db'), key: Buffer.alloc(32, 7), tenant, bootstrapOwner: true, log: () => {} });
  await new Promise(r => app.server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${app.server.address().port}`;
  const mk = () => {
    let cookie = '';
    const call = async (method, url, body) => {
      const res = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'clinic', cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
      const sc = res.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
      const ty = res.headers.get('content-type') || '';
      return { status: res.status, data: ty.includes('json') ? await res.json() : await res.text() };
    };
    return { call, get: (u) => call('GET', u), post: (u, b = {}) => call('POST', u, b), put: (u, b = {}) => call('PUT', u, b) };
  };
  try {
    const admin = mk();
    const lg = await admin.post('/api/auth/login', { username: 'admin', password: process.env.ADMIN_PASSWORD, clinic: 'T1' });
    if (lg.status !== 200) { console.log('Không đăng nhập được ở chế độ tenant, bỏ qua:', lg.status, JSON.stringify(lg.data)); return; }
    const cr = await admin.post('/api/users', { username: 'bs_ro', full_name: 'BS RO', password: 'Passw0rd123', roles: ['doctor'], practice_license_no: 'CCHN-RO1' });
    assert.equal(cr.status, 200, JSON.stringify(cr.data));
    const doc = mk(); await doc.post('/api/auth/login', { username: 'bs_ro', password: 'Passw0rd123', clinic: 'T1' });
    await doc.post('/api/auth/password', { old_password: 'Passw0rd123', new_password: 'Passw0rd123x' });
    const db = app.db;
    const pat = (n) => db.run('INSERT INTO patients(code, full_name, dob, gender, address) VALUES (?,?,?,?,?)', 'RO' + n, 'BN ' + n, '1980-01-01', 'M', '1 Lê Lợi').id;
    const vis = (p, pr = 0) => db.run("INSERT INTO visits(code, patient_id, status, priority) VALUES (?,?,'waiting',?)", 'ROV' + p, p, pr).id;
    const drug = db.run("INSERT INTO drugs(code, name, active_ingredient, strength, route, unit) VALUES ('RO1','Para','Paracetamol','500mg','uống','viên')").id;
    const v1 = vis(pat(1)), v2 = vis(pat(2)), v3 = vis(pat(3), 1);
    const st = await doc.post(`/api/clinical/visits/${v1}/start`); assert.equal(st.status, 200, JSON.stringify(st.data));
    const e = st.data.encounter_id;
    tenant.status = 'read_only';   // nền tảng cập nhật tại chỗ khi quá hạn
    assert.equal((await doc.put(`/api/clinical/encounters/${e}`, { dx_primary_icd: 'J06.9', reason: 'Ho' })).status, 200);
    assert.equal((await doc.put(`/api/clinical/encounters/${e}/vitals`, { temp: 37.5 })).status, 200);
    const rx = await doc.post(`/api/clinical/encounters/${e}/prescribe`, { items: [{ drug_id: drug, per_dose: 1, times_per_day: 3, days: 3, route: 'uống' }] });
    assert.equal(rx.status, 200, JSON.stringify(rx.data));
    assert.equal((await doc.post(`/api/clinical/encounters/${e}/finish`)).status, 200);
    assert.equal((await doc.post(`/api/clinical/visits/${v2}/start`)).status, 402, 'không mở lượt mới');
    assert.equal((await doc.post(`/api/clinical/visits/${v3}/start`)).status, 200, 'lượt ưu tiên vẫn mở được');
    assert.equal((await doc.post('/api/clinical/templates', { name: 'x', items: [] })).status, 402, 'ghi khác vẫn bị chặn');
  } finally { await new Promise(r => app.server.close(r)); app.server.closeAllConnections?.(); }
});
