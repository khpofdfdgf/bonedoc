// Tiện ích dùng chung cho tests/clinical_w2_*.test.js (đợt 2 của module clinical).
const assert = require('node:assert');
const { start } = require('./helper');

async function setup() {
  const t = await start();
  const doc = await t.login('doctor');
  await t.admin.put(`/api/users/${doc.userId}`, { practice_license_no: 'CCHN-001234' });
  const doc2 = await t.login('doctor');             // bác sĩ chưa có chứng chỉ hành nghề
  const nurse = await t.login('nurse');
  const recep = await t.login('receptionist');
  const db = t.db;
  let n = 0;
  const patient = (o = {}) => db.run('INSERT INTO patients(code, full_name, dob, gender, address, allergy) VALUES (?,?,?,?,?,?)',
    `BN${++n}${Date.now() % 100000}`, o.name || 'Nguyễn Văn A', o.dob || '1980-05-05', 'M', o.address === undefined ? '1 Lê Lợi, Hà Nội' : o.address, o.allergy ?? null).id;
  const visit = (pid, doctorId = null) => db.run('INSERT INTO visits(code, patient_id, doctor_id, status, reason) VALUES (?,?,?,?,?)', `LK${++n}${Date.now() % 100000}`, pid, doctorId, 'waiting', 'Đau đầu').id;
  const drug = (o) => db.run('INSERT INTO drugs(code, name, active_ingredient, strength, dosage_form, route, unit, control_class) VALUES (?,?,?,?,?,?,?,?)',
    `T${++n}${Date.now() % 100000}`, o.name, o.ai, o.strength === undefined ? '500mg' : o.strength, 'viên', 'uống', 'viên', o.cls || 'normal').id;
  const begin = async (pid, c = doc) => {
    const v = visit(pid);
    const s = await c.post(`/api/clinical/visits/${v}/start`);
    assert.equal(s.status, 200, JSON.stringify(s.data));
    return { v, e: s.data.encounter_id };
  };
  const setDx = (c, e) => c.put(`/api/clinical/encounters/${e}`, { dx_primary_icd: 'J06.9', reason: 'Ho, sốt' });
  return { t, doc, doc2, nurse, recep, db, patient, visit, drug, begin, setDx };
}
const item = (drug_id, extra = {}) => ({ drug_id, per_dose: 1, times_per_day: 3, days: 5, route: 'uống', ...extra });
const A2 = '/api/clinical';

// Khu vực 2 (chi nhánh 3) và khu vực 3 (chi nhánh 4); bác sĩ KV2 khám xong một bệnh nhân KV2.
async function twoRegions(s) {
  s.db.run("INSERT OR IGNORE INTO regions(id, code, name) VALUES (2, 'KV2', 'Khu vực 2'), (3, 'KV3', 'Khu vực 3')");
  s.db.run("INSERT OR IGNORE INTO branches(id, code, name, region_id) VALUES (3, 'CN03', 'Chi nhánh KV2', 2), (4, 'CN04', 'Chi nhánh KV3', 3)");
  const docB = await s.t.login('doctor');
  await s.t.admin.put(`/api/users/${docB.userId}`, { practice_license_no: 'CCHN-777', branch_id: 3 });
  const pid = s.patient({ name: 'Bệnh nhân Khu Vực Hai' }); s.db.run('UPDATE patients SET branch_id = 3 WHERE id = ?', pid);
  const v = s.db.run("INSERT INTO visits(code, patient_id, branch_id, status, reason) VALUES (?,?,3,'waiting','Ho')", `LKB${Date.now() % 1e6}`, pid).id;
  const st = await docB.post(`${A2}/visits/${v}/start`); assert.equal(st.status, 200, JSON.stringify(st.data));
  await docB.put(`${A2}/encounters/${st.data.encounter_id}`, { dx_primary_icd: 'J06.9', reason: 'Ho' });
  await docB.post(`${A2}/encounters/${st.data.encounter_id}/finish`);
  return { docB, pid, v, e: st.data.encounter_id };
}
const link = (s, scopes, regions) => {
  const id = s.db.run('INSERT INTO region_links(name, scopes) VALUES (?,?)', 'Nhóm ' + scopes, scopes).id;
  for (const r of regions) s.db.run('INSERT INTO region_link_members(link_id, region_id) VALUES (?,?)', id, r);
  return id;
};

module.exports = { setup, item, A2, twoRegions, link };
