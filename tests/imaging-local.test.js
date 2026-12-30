// Thư viện Hình ảnh y khoa nội bộ. Chạy: node --test --no-warnings tests/imaging-local.test.js
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { startPA, PW } = require('./pa_helper');
const C = require('../core/crypto');
const { makeDicom } = require('./fixtures/dicom');

let s, ids = {};
const U = {};
const base = '/api/imaging-local';

function png(w = 1, h = 1) {
  const b = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]).copy(b, 0);
  b.writeUInt32BE(13, 8); b.write('IHDR', 12, 'latin1');
  b.writeUInt32BE(w, 16); b.writeUInt32BE(h, 20);
  b[24] = 8; b[25] = 2;
  return b;
}
function jpg(w = 1, h = 1) {
  const b = Buffer.alloc(23);
  b[0] = 0xFF; b[1] = 0xD8; b[2] = 0xFF; b[3] = 0xC0;
  b.writeUInt16BE(17, 4); b[6] = 8;
  b.writeUInt16BE(h, 7); b.writeUInt16BE(w, 9); b[11] = 3;
  for (let i = 0; i < 3; i++) { b[12 + i * 3] = i + 1; b[13 + i * 3] = 0x11; }
  b[21] = 0xFF; b[22] = 0xD9;
  return b;
}
async function newStudy(c, patientId = ids.p1, extra = {}) {
  const r = await c.post(`${base}/studies`, { patient_id: patientId, modality: 'CT', body_part: 'Sọ não', ...extra });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  return r.data;
}
async function upload(c, studyId, name, buf, kind = 'dicom', clientKey) {
  const init = await c.post(`${base}/studies/${studyId}/files`, { name, size: buf.length, kind, ...(clientKey ? { client_key: clientKey } : {}) });
  if (init.status !== 200) return { init };
  for (let n = 0; n < init.data.parts; n++) {
    const part = await c.put(`${base}/files/${init.data.id}/parts/${n}`, {
      data: buf.subarray(n * init.data.part_size, (n + 1) * init.data.part_size).toString('base64'),
    });
    if (part.status !== 200) return { init, part };
  }
  const done = await c.post(`${base}/files/${init.data.id}/complete`, {});
  return { init, done, id: init.data.id };
}
const dicomFor = (o = {}) => makeDicom({ patientName: 'NGUYEN^VAN AN', birthDate: '19900501', modality: 'CT', ...o });

before(async () => {
  s = await startPA({ clinics: ['PKA', 'PKB'] });
  const hash = C.hashPassword(PW);
  ids = s.inClinic('PKA', (sv, db) => {
    const p1 = db.run("INSERT INTO patients(code, full_name, dob, gender, phone) VALUES ('BN-IMG1','Nguyễn Văn An','1990-05-01','male','0912345678')").id;
    const p2 = db.run("INSERT INTO patients(code, full_name, dob, gender) VALUES ('BN-IMG2','Trần Thị Bình','1985-03-02','female')").id;
    db.run("INSERT OR IGNORE INTO regions(id, code, name) VALUES (92,'KV92','Khu vực 92')");
    db.run("INSERT OR IGNORE INTO branches(id, code, name, region_id) VALUES (92,'CN92','Chi nhánh 92',92)");
    db.run("INSERT OR IGNORE INTO branches(id, code, name, region_id) VALUES (93,'CN93','Chi nhánh 93 cùng khu vực',1)");
    const p3 = db.run("INSERT INTO patients(code, full_name, dob, gender, branch_id) VALUES ('BN-IMG3','Lê Văn Cường','1970-01-02','male',92)").id;
    const p4 = db.run("INSERT INTO patients(code, full_name, dob, gender, branch_id) VALUES ('BN-IMG4','Phạm Thị Duyên','1988-08-08','female',93)").id;
    const partner = db.run("INSERT INTO ph_partners(code, name, types) VALUES ('DT-IMG-LOCAL','Đối tác ảnh','imaging')").id;
    db.run("INSERT INTO users(username, full_name, password_hash, roles, branch_id, must_change_password) VALUES ('bs_cn92','BS CN92',?,'doctor',92,0)", hash);
    db.run("INSERT INTO users(username, full_name, password_hash, roles, branch_id, must_change_password) VALUES ('ql_cn92','QL CN92',?,'manager',92,0)", hash);
    db.run("INSERT INTO users(username, full_name, password_hash, roles, kind, partner_type, partner_id, must_change_password) VALUES ('pt_img_local','Đối tác ảnh',?,'partner','partner','imaging',?,0)", hash, partner);
    return { p1, p2, p3, p4, partner };
  });
  ids.pkbPatient = s.inClinic('PKB', (sv, db) => db.run("INSERT INTO patients(code, full_name, dob, gender) VALUES ('BN-PKB-IMG','Phạm Thị D','1980-01-01','female')").id);
  U.owner = await s.staff('PKA', 'chu');
  U.admin = await s.staff('PKA', 'admin');
  U.manager = await s.staff('PKA', 'quanly');
  U.doctor = await s.staff('PKA', 'bacsi');
  U.nurse = await s.staff('PKA', 'dieuduong');
  U.ktv = await s.staff('PKA', 'ktv');
  U.accountant = await s.staff('PKA', 'ketoan');
  U.reception = await s.staff('PKA', 'tieptan');
  U.branchDoctor = await s.staff('PKA', 'bs_cn92');
  U.branchManager = await s.staff('PKA', 'ql_cn92');
  U.pkbDoctor = await s.staff('PKB', 'bacsi');
  U.partner = s.client({ 'X-Clinic': 'PKA' });
  const login = await U.partner.post('/api/auth/login?clinic=PKA', { username: 'pt_img_local', password: PW });
  assert.equal(login.status, 200, JSON.stringify(login.data));
});
after(async () => { await s.stop(); });

const allowed = [['owner', 'owner'], ['manager', 'manager'], ['doctor', 'doctor'], ['nurse', 'nurse'], ['ktv', 'technician']];
const denied = ['admin', 'accountant', 'reception', 'partner'];

test('menu + tìm bệnh nhân + ma trận vai trò: đọc/tải lên được, xóa chỉ owner/manager', async () => {
  for (const [key, role] of allowed) {
    const c = U[key];
    const me = (await c.get('/api/me')).data;
    const keys = (me.menu || me.items || []).map((m) => m.key);
    assert.ok(keys.includes('img_library'), `${key}: thiếu menu`);
    const found = await c.get(`${base}/patients?q=${encodeURIComponent('Nguyễn')}&limit=10`);
    assert.equal(found.status, 200, `${key}: ${JSON.stringify(found.data)}`);
    const p = found.data.find((x) => x.id === ids.p1);
    assert.ok(p, key);
    assert.deepEqual(Object.keys(p).sort(), ['code', 'dob', 'full_name', 'gender', 'id']);
    const st = await newStudy(c);
    const up = await upload(c, st.id, 'one.png', png(), 'image');
    assert.equal(up.done.status, 200, `${key}: ${JSON.stringify(up.done.data)}`);
    const detail = await c.get(`${base}/studies/${st.id}`);
    assert.equal(detail.status, 200);
    const del = await c.post(`${base}/files/${up.id}/delete`, { reason: 'Kiểm thử quyền xóa' });
    assert.equal(del.status, ['owner', 'manager'].includes(key) ? 200 : 403, `${role}: xóa sai quyền`);
  }
  for (const key of denied) {
    const c = U[key];
    assert.equal((await c.get(`${base}/patients`)).status, 403, key);
    assert.equal((await c.post(`${base}/studies`, { patient_id: ids.p1 })).status, 403, key);
    assert.equal((await c.get(`${base}/studies`)).status, 403, key);
    assert.equal((await c.post(`${base}/studies/1/delete`, { reason: 'Không có quyền' })).status, 403, key);
    assert.equal((await c.post(`${base}/files/1/delete`, { reason: 'Không có quyền' })).status, 403, key);
    const me = (await c.get('/api/me')).data;
    assert.ok(!(me.menu || me.items || []).some((m) => m.key === 'img_library'), `${key}: không được thấy menu`);
  }
  const audits = s.inClinic('PKA', (sv, db) => db.all("SELECT detail FROM audit_log WHERE entity = 'img_lib_patients'"));
  assert.ok(audits.length > 0);
  assert.ok(audits.every((a) => !String(a.detail).includes('Nguyễn')), 'lộ từ khóa tìm kiếm vào audit');
});

test('study: tạo/list/detail, audit không từ khóa, chống IDOR/chi nhánh/phòng khám/CSRF', async () => {
  const st = await newStudy(U.doctor, ids.p1, { study_date: '2026-12-28', note: 'Ghi chú nội bộ' });
  assert.match(st.code, /^HA-[A-Z0-9]+$/);
  const list = await U.doctor.get(`${base}/studies?patient_id=${ids.p1}&limit=50`);
  assert.equal(list.status, 200);
  const row = list.data.find((x) => x.id === st.id);
  assert.ok(row);
  assert.equal(row.patient.full_name, 'Nguyễn Văn An');
  assert.equal(row.file_count, 0);
  assert.equal(row.patient_match, 'unknown');
  const detail = await U.doctor.get(`${base}/studies/${st.id}`);
  assert.equal(detail.status, 200);
  assert.equal(detail.data.note, 'Ghi chú nội bộ');
  assert.equal(detail.data.patient.dob, '1990-05-01');
  assert.equal(detail.data.can_delete, false);
  assert.equal((await U.manager.get(`${base}/studies/${st.id}`)).data.can_delete, true);
  assert.deepEqual((await U.doctor.get(`${base}/studies/${st.id}/series`)).data.series, []);
  const byCode = await U.doctor.get(`${base}/studies?q=${st.code}`);
  assert.equal(byCode.status, 200);
  assert.ok(byCode.data.some((x) => x.id === st.id));
  assert.equal((await U.doctor.get(`${base}/studies?patient_id=abc`)).status, 400);
  // Vai trò lâm sàng trong khu vực nhà chỉ thấy đúng chi nhánh; quản lý vẫn theo phạm vi khu vực.
  assert.equal((await U.doctor.post(`${base}/studies`, { patient_id: ids.p4, modality: 'CT' })).status, 403);
  const p4 = await U.doctor.get(`${base}/patients?q=BN-IMG4`);
  assert.equal(p4.status, 200);
  assert.ok(!p4.data.some((x) => x.id === ids.p4));
  const managerOtherBranch = await newStudy(U.manager, ids.p4);
  assert.ok(managerOtherBranch.id > 0);
  assert.equal((await U.doctor.get(`${base}/studies/${st.id}/series`)).status, 200);
  // IDOR và phạm vi: chi nhánh khác, phòng khám khác, vai trò không có quyền.
  for (const c of [U.branchDoctor, U.branchManager]) {
    assert.equal((await c.get(`${base}/studies/${st.id}`)).status, 403);
    assert.equal((await c.get(`${base}/studies/${st.id}/series`)).status, 403);
    assert.equal((await c.post(`${base}/studies/${st.id}/files`, { name: 'a.dcm', size: 10, kind: 'dicom' })).status, 403);
  }
  assert.equal((await U.accountant.get(`${base}/studies/${st.id}`)).status, 403);
  assert.equal((await U.partner.get(`${base}/studies/${st.id}`)).status, 403);
  const anon = s.client({ 'X-Clinic': 'PKA' });
  assert.equal((await anon.get(`${base}/studies/${st.id}`)).status, 401);
  const noCsrf = await U.doctor.post(`${base}/studies`, { patient_id: ids.p1 }, { 'X-Requested-With': '' });
  assert.equal(noCsrf.status, 403);
  // Cùng API nhưng CSDL phòng khám khác: không thấy study PKA.
  const stB = await newStudy(U.pkbDoctor, ids.pkbPatient);
  const listA = await U.doctor.get(`${base}/studies?q=${stB.code}`);
  assert.equal(listA.status, 200);
  assert.ok(!listA.data.some((x) => x.code === stB.code));
  const listB = await U.pkbDoctor.get(`${base}/studies?q=${st.code}`);
  assert.ok(!listB.data.some((x) => x.code === st.code));
  const audits = s.inClinic('PKA', (sv, db) => db.all("SELECT detail FROM audit_log WHERE entity = 'img_lib_studies'"));
  assert.ok(audits.every((a) => !String(a.detail).includes(st.code)), 'lộ từ khóa/mã tìm kiếm vào audit list');
});

test('DICOM: đối chiếu bệnh nhân, gom Study/Series UID, InstanceNumber, JPG/PNG', async () => {
  const st = await newStudy(U.doctor);
  const studyUid = '1.2.826.0.1.3680043.10.999.100', seriesA = '1.2.826.0.1.3680043.10.999.101';
  const seriesB = '1.2.826.0.1.3680043.10.999.102';
  const big = dicomFor({ studyUid, seriesUid: seriesA, instance: 2, rows: 640, cols: 900, seriesDescription: 'Sọ não' });
  const upBig = await upload(U.doctor, st.id, 'IM2.dcm', big);
  assert.equal(upBig.init.data.parts, 2);
  assert.equal(upBig.done.status, 200, JSON.stringify(upBig.done.data));
  assert.equal(upBig.done.data.file.patient_match, 'ok');
  const one = await upload(U.doctor, st.id, 'IM1.dcm', dicomFor({ studyUid, seriesUid: seriesA, instance: 1 }));
  const three = await upload(U.doctor, st.id, 'IM3.dcm', dicomFor({ studyUid, seriesUid: seriesA, instance: 3 }));
  assert.equal(one.done.status, 200); assert.equal(three.done.status, 200);
  await upload(U.doctor, st.id, 'MR1.dcm', dicomFor({ studyUid, seriesUid: seriesB, instance: 1, modality: 'MR' }));
  // Cùng Series UID nhưng khác Study UID: không được gộp nhầm.
  await upload(U.doctor, st.id, 'OTHER.dcm', dicomFor({ studyUid: studyUid + '.9', seriesUid: seriesB, instance: 1, modality: 'MR' }));
  const j = await upload(U.doctor, st.id, 'photo.jpg', jpg(), 'image');
  const p = await upload(U.doctor, st.id, 'photo.png', png(), 'image');
  assert.equal(j.done.status, 200, JSON.stringify(j.done.data));
  assert.equal(p.done.status, 200, JSON.stringify(p.done.data));
  assert.equal(j.done.data.file.mime, 'image/jpeg');
  assert.equal(p.done.data.file.mime, 'image/png');
  assert.equal(j.done.data.file.patient_match, 'ok');
  assert.equal(j.done.data.warning, undefined);
  const series = (await U.doctor.get(`${base}/studies/${st.id}/series`)).data.series;
  const a = series.find((x) => x.key === `dicom:${studyUid}:${seriesA}`);
  const b = series.find((x) => x.key === `dicom:${studyUid}:${seriesB}`);
  const other = series.find((x) => x.key === `dicom:${studyUid}.9:${seriesB}`);
  const images = series.find((x) => x.key === 'images');
  assert.ok(a && b && other && images, JSON.stringify(series.map((x) => x.key)));
  assert.deepEqual(a.files.map((x) => x.instance_no), [1, 2, 3]);
  assert.equal(a.files[1].id, upBig.id);
  assert.equal(a.modality, 'CT');
  assert.equal(b.modality, 'MR');
  assert.equal(images.files.length, 2);
  assert.equal(images.count, 2);
  const detail = (await U.doctor.get(`${base}/studies/${st.id}`)).data;
  assert.equal(detail.study_uid, studyUid);
  assert.equal(detail.patient_match, 'ok');
  // Lệch họ tên/ngày sinh và thiếu dữ liệu đối chiếu.
  const mismatch = await upload(U.doctor, st.id, 'mismatch.dcm', dicomFor({ patientName: 'TRAN^THI BINH', birthDate: '19850302' }));
  assert.equal(mismatch.done.status, 200);
  assert.equal(mismatch.done.data.file.patient_match, 'mismatch');
  assert.match(mismatch.done.data.warning, /không khớp/);
  const unknown = await upload(U.doctor, st.id, 'unknown.dcm', dicomFor({ patientName: '', birthDate: '' }));
  assert.equal(unknown.done.status, 200);
  assert.equal(unknown.done.data.file.patient_match, 'unknown');
  assert.match(unknown.done.data.warning, /thiếu tên\/ngày sinh/);
  const after = (await U.doctor.get(`${base}/studies/${st.id}`)).data;
  assert.equal(after.patient_match, 'mismatch');
  assert.ok(after.mismatch_count >= 1);
  const au = s.inClinic('PKA', (sv, db) => db.all("SELECT action, detail FROM audit_log WHERE entity = 'img_lib_file'"));
  assert.ok(au.some((a) => a.action === 'patient_mismatch' && /"level":"high"/.test(a.detail)));
  assert.ok(au.every((a) => !String(a.detail).includes('TRAN^THI BINH') && !String(a.detail).includes('1985-03-02')));
  const cols = s.inClinic('PKA', (sv, db) => db.all('PRAGMA table_info(img_lib_files)').map((x) => x.name));
  assert.ok(!cols.includes('patient_name') && !cols.includes('birth_date') && !cols.includes('dicom_tags'));
});

test('upload: magic bytes, kích thước thật, giới hạn pixel/frame, client_key, quota, phần lỗi', async () => {
  const st = await newStudy(U.doctor);
  assert.equal((await U.doctor.post(`${base}/studies/${st.id}/files`, { name: 'noext', size: 100, kind: 'dicom' })).status, 400);
  assert.equal((await U.doctor.post(`${base}/studies/${st.id}/files`, { name: 'x.pdf', size: 100, kind: 'image' })).status, 400);
  assert.equal((await U.doctor.post(`${base}/studies/${st.id}/files`, { name: 'x.jpg', size: 100, kind: 'dicom' })).status, 400);
  assert.equal((await U.doctor.post(`${base}/studies/${st.id}/files`, { name: 'x.dcm', size: 100, kind: 'image' })).status, 400);
  const fake = await upload(U.doctor, st.id, 'fake.dcm', Buffer.from('%PDF-1.4\n%%EOF'));
  assert.equal(fake.done.status, 400);
  assert.match(fake.done.data.error, /DICM/);
  assert.equal(s.inClinic('PKA', (sv, db) => db.get('SELECT COUNT(*) n FROM img_lib_file_parts WHERE file_id = ?', fake.id).n), 0);
  assert.equal(s.inClinic('PKA', (sv, db) => db.get('SELECT status FROM img_lib_files WHERE id = ?', fake.id).status), 'rejected');
  const fakeImg = await upload(U.doctor, st.id, 'fake.jpg', Buffer.from('not an image'), 'image');
  assert.equal(fakeImg.done.status, 400);
  const disguised = await upload(U.doctor, st.id, 'disguised.jpg', dicomFor(), 'image');
  assert.equal(disguised.done.status, 400);
  const hugeSide = await upload(U.doctor, st.id, 'side.dcm', dicomFor({ rows: 40000, cols: 1, pixels: Buffer.alloc(100) }));
  assert.equal(hugeSide.done.status, 400);
  assert.match(hugeSide.done.data.error, /quá lớn/);
  const hugePixels = await upload(U.doctor, st.id, 'pixels.dcm', dicomFor({ rows: 20000, cols: 20000, pixels: Buffer.alloc(100) }));
  assert.equal(hugePixels.done.status, 400);
  assert.match(hugePixels.done.data.error, /100 triệu/);
  const hugeFrames = await upload(U.doctor, st.id, 'frames.dcm', dicomFor({ frames: 5001, pixels: Buffer.alloc(100) }));
  assert.equal(hugeFrames.done.status, 400);
  assert.match(hugeFrames.done.data.error, /5000/);
  const hugeJpg = await upload(U.doctor, st.id, 'huge.jpg', jpg(20000, 20000), 'image');
  assert.equal(hugeJpg.done.status, 400);
  assert.match(hugeJpg.done.data.error, /100 triệu/);
  assert.equal((await U.doctor.post(`${base}/studies/${st.id}/files`, { name: 'huge.dcm', size: 101 * 1048576, kind: 'dicom' })).status, 413);
  // client_key: retry trả lại đúng tệp, đổi nội dung/tên là lỗi.
  const small = dicomFor();
  const first = await U.doctor.post(`${base}/studies/${st.id}/files`, { name: 'retry.dcm', size: small.length, kind: 'dicom', client_key: '12:CT/retry.dcm:3:4' });
  assert.equal(first.status, 200);
  const dup = await U.doctor.post(`${base}/studies/${st.id}/files`, { name: 'retry.dcm', size: small.length, kind: 'dicom', client_key: '12:CT/retry.dcm:3:4' });
  assert.equal(dup.status, 200);
  assert.equal(dup.data.id, first.data.id);
  assert.equal(dup.data.duplicate, true);
  assert.deepEqual(dup.data.have, []);
  assert.equal((await U.doctor.post(`${base}/studies/${st.id}/files`, { name: 'other.dcm', size: small.length, kind: 'dicom', client_key: '12:CT/retry.dcm:3:4' })).status, 409);
  assert.equal((await U.doctor.post(`${base}/studies/${st.id}/files`, { name: 'bad.dcm', size: small.length, kind: 'dicom', client_key: '' })).status, 400);
  assert.equal((await U.doctor.post(`${base}/studies/${st.id}/files`, { name: 'bad.dcm', size: small.length, kind: 'dicom', client_key: 'bad' })).status, 400);
  for (let n = 0; n < first.data.parts; n++) {
    const r = await U.doctor.put(`${base}/files/${first.data.id}/parts/${n}`, { data: small.subarray(n * first.data.part_size, (n + 1) * first.data.part_size).toString('base64') });
    assert.equal(r.status, 200);
  }
  const done = await U.doctor.post(`${base}/files/${first.data.id}/complete`, {});
  assert.equal(done.status, 200);
  const dupReady = await U.doctor.post(`${base}/studies/${st.id}/files`, { name: 'retry.dcm', size: small.length, kind: 'dicom', client_key: '12:CT/retry.dcm:3:4' });
  assert.equal(dupReady.status, 200);
  assert.equal(dupReady.data.status, 'ready');
  assert.equal(dupReady.data.file.patient_match, 'ok');
  // Phần sai base64/độ dài/vị trí và thiếu phần.
  const multi = await U.doctor.post(`${base}/studies/${st.id}/files`, { name: 'multi.dcm', size: 2 * 1048576 + 10, kind: 'dicom' });
  assert.equal(multi.data.parts, 3);
  assert.equal((await U.doctor.put(`${base}/files/${multi.data.id}/parts/0`, { data: Buffer.alloc(100).toString('base64') })).status, 400);
  assert.equal((await U.doctor.put(`${base}/files/${multi.data.id}/parts/3`, { data: 'AAAA' })).status, 400);
  assert.equal((await U.doctor.put(`${base}/files/${multi.data.id}/parts/0`, { data: '***' })).status, 400);
  assert.equal((await U.doctor.put(`${base}/files/${multi.data.id}/parts/0`, { data: Buffer.alloc(1048576).toString('base64') })).status, 200);
  const missing = await U.doctor.post(`${base}/files/${multi.data.id}/complete`, {});
  assert.equal(missing.status, 409);
  assert.deepEqual(missing.data.missing, [1, 2]);
  assert.equal((await U.doctor.post(`${base}/files/${multi.data.id}/delete`, { reason: 'Hủy bản tải dở' })).status, 403);
  assert.equal((await U.manager.post(`${base}/files/${multi.data.id}/delete`, {})).status, 400);
  assert.equal((await U.manager.post(`${base}/files/${multi.data.id}/delete`, { reason: 'Hủy bản tải dở' })).status, 200);
  assert.equal(s.inClinic('PKA', (sv, db) => db.get('SELECT COUNT(*) n FROM img_lib_file_parts WHERE file_id = ?', multi.data.id).n), 0);
  assert.equal((await U.doctor.put(`${base}/files/${multi.data.id}/parts/1`, { data: 'AAAA' })).status, 404);
  // 512 MB/study: năm tệp 100 MB đang giữ chỗ thì tệp thứ sáu bị từ chối.
  const quotaStudy = await newStudy(U.doctor);
  for (let i = 0; i < 5; i++) {
    const r = await U.doctor.post(`${base}/studies/${quotaStudy.id}/files`, { name: `q${i}.dcm`, size: 100 * 1048576, kind: 'dicom', client_key: `quota_key_${i}` });
    assert.equal(r.status, 200, JSON.stringify(r.data));
  }
  assert.equal((await U.doctor.post(`${base}/studies/${quotaStudy.id}/files`, { name: 'q5.dcm', size: 100 * 1048576, kind: 'dicom' })).status, 413);
});

test('DICOM cụt phần pixel: từ chối, không để ready và dọn phần', async () => {
  const st = await newStudy(U.doctor);
  const full = dicomFor({ rows: 64, cols: 64 });
  const cut = full.subarray(0, full.length - 100);
  const up = await upload(U.doctor, st.id, 'truncated.dcm', cut);
  assert.equal(up.done.status, 400, JSON.stringify(up.done.data));
  assert.match(up.done.data.error, /cắt cụt|điểm ảnh/);
  let row = s.inClinic('PKA', (sv, db) => db.get('SELECT status, reject_reason FROM img_lib_files WHERE id = ?', up.id));
  assert.equal(row.status, 'rejected');
  assert.match(row.reject_reason, /cắt cụt|điểm ảnh/);
  assert.equal(s.inClinic('PKA', (sv, db) => db.get('SELECT COUNT(*) n FROM img_lib_file_parts WHERE file_id = ?', up.id).n), 0);
  // Cắt đúng chiều dài khai báo trong phần tử Pixel Data nhưng thiếu so với rows*cols*bits.
  const shortPixels = dicomFor({ rows: 64, cols: 64, pixels: Buffer.alloc(64 * 64 * 2 - 100) });
  const semantic = await upload(U.doctor, st.id, 'short-pixels.dcm', shortPixels);
  assert.equal(semantic.done.status, 400, JSON.stringify(semantic.done.data));
  row = s.inClinic('PKA', (sv, db) => db.get('SELECT status FROM img_lib_files WHERE id = ?', semantic.id));
  assert.equal(row.status, 'rejected');
  assert.equal(s.inClinic('PKA', (sv, db) => db.get('SELECT COUNT(*) n FROM img_lib_file_parts WHERE file_id = ?', semantic.id).n), 0);
  assert.equal((await U.doctor.get(`${base}/files/${up.id}/download`)).status, 409);
});

test('mã hóa BLOB, SHA-256, download đúng byte, audit và xóa mềm', async () => {
  const st = await newStudy(U.doctor);
  const buf = dicomFor({ rows: 640, cols: 900, seriesDescription: 'Không lộ metadata' });
  const up = await upload(U.doctor, st.id, '../<img src=x>.dcm', buf);
  assert.equal(up.done.status, 200, JSON.stringify(up.done.data));
  assert.ok(!up.done.data.file.name.includes('<') && !up.done.data.file.name.includes('/') && !up.done.data.file.name.includes('\\'));
  const parts = s.inClinic('PKA', (sv, db) => db.all('SELECT data FROM img_lib_file_parts WHERE file_id = ? ORDER BY n', up.id));
  assert.ok(parts.length >= 2);
  for (const part of parts) {
    const raw = Buffer.from(part.data);
    assert.ok(!raw.includes('DICM'));
    assert.ok(!raw.includes('NGUYEN'));
    assert.ok(!raw.includes('Không lộ metadata'));
  }
  const row = s.inClinic('PKA', (sv, db) => db.get('SELECT sha256, mime FROM img_lib_files WHERE id = ?', up.id));
  assert.equal(row.sha256, crypto.createHash('sha256').update(buf).digest('hex'));
  assert.equal(row.mime, 'application/dicom');
  const dl = await U.doctor.get(`${base}/files/${up.id}/download`);
  assert.equal(dl.status, 200);
  assert.ok(Buffer.isBuffer(dl.data));
  assert.equal(Buffer.compare(dl.data, buf), 0);
  assert.match(dl.headers.get('content-type'), /application\/dicom/);
  assert.ok(!String(dl.headers.get('content-disposition')).includes('<'));
  assert.equal((await U.branchDoctor.get(`${base}/files/${up.id}/download`)).status, 403);
  assert.equal((await U.branchManager.get(`${base}/files/${up.id}/download`)).status, 403);
  assert.equal((await U.accountant.get(`${base}/files/${up.id}/download`)).status, 403);
  assert.equal((await U.partner.get(`${base}/files/${up.id}/download`)).status, 403);
  await U.doctor.get(`${base}/studies/${st.id}/series`);
  const actions = s.inClinic('PKA', (sv, db) => db.all("SELECT action, detail FROM audit_log WHERE entity IN ('img_lib_file','img_lib_images')"));
  for (const a of ['upload', 'download']) assert.ok(actions.some((x) => x.action === a), a);
  assert.ok(actions.some((x) => x.action === 'view'));
  const allText = JSON.stringify(actions);
  for (const secret of ['Nguyễn Văn An', '1990-05-01', 'Không lộ metadata', 'NGUYEN^VAN AN']) assert.ok(!allText.includes(secret), 'lộ PII/DICOM vào audit: ' + secret);
  assert.equal((await U.nurse.post(`${base}/files/${up.id}/delete`, { reason: 'Không đủ quyền' })).status, 403);
  assert.equal((await U.manager.post(`${base}/files/${up.id}/delete`, {})).status, 400);
  const del = await U.manager.post(`${base}/files/${up.id}/delete`, { reason: 'Sai bệnh nhân, tải lại' });
  assert.equal(del.status, 200);
  assert.equal((await U.doctor.get(`${base}/files/${up.id}/download`)).status, 404);
  const deleted = s.inClinic('PKA', (sv, db) => db.get('SELECT deleted_at, delete_reason FROM img_lib_files WHERE id = ?', up.id));
  assert.ok(deleted.deleted_at);
  assert.equal(deleted.delete_reason, 'Sai bệnh nhân, tải lại');
  assert.equal(s.inClinic('PKA', (sv, db) => db.get('SELECT COUNT(*) n FROM img_lib_file_parts WHERE file_id = ?', up.id).n), 0);
  const delAudit = s.inClinic('PKA', (sv, db) => db.get("SELECT detail FROM audit_log WHERE action = 'delete' AND entity = 'img_lib_file' AND entity_id = ?", String(up.id)));
  assert.match(delAudit.detail, /Sai bệnh nhân/);
  assert.match(delAudit.detail, /"level":"high"/);
  const detail = (await U.doctor.get(`${base}/studies/${st.id}`)).data;
  assert.equal(detail.file_count, 0);
  assert.equal(detail.files.length, 0);
});

test('xóa mềm study: chỉ owner/manager, xóa phần nội dung và giữ metadata', async () => {
  const st = await newStudy(U.doctor);
  const up = await upload(U.doctor, st.id, 'one.dcm', dicomFor());
  assert.equal(up.done.status, 200);
  assert.equal((await U.doctor.post(`${base}/studies/${st.id}/delete`, { reason: 'Không đủ quyền' })).status, 403);
  assert.equal((await U.manager.post(`${base}/studies/${st.id}/delete`, {})).status, 400);
  const del = await U.manager.post(`${base}/studies/${st.id}/delete`, { reason: 'Gộp hồ sơ trùng' });
  assert.equal(del.status, 200);
  assert.equal((await U.doctor.get(`${base}/studies/${st.id}`)).status, 404);
  assert.equal((await U.doctor.get(`${base}/files/${up.id}/download`)).status, 404);
  const row = s.inClinic('PKA', (sv, db) => db.get('SELECT deleted_at, delete_reason FROM img_lib_studies WHERE id = ?', st.id));
  assert.ok(row.deleted_at);
  assert.equal(row.delete_reason, 'Gộp hồ sơ trùng');
  assert.equal(s.inClinic('PKA', (sv, db) => db.get('SELECT COUNT(*) n FROM img_lib_file_parts WHERE file_id = ?', up.id).n), 0);
  const audit = s.inClinic('PKA', (sv, db) => db.get("SELECT detail FROM audit_log WHERE action = 'delete' AND entity = 'img_lib_study' AND entity_id = ?", String(st.id)));
  assert.match(audit.detail, /Gộp hồ sơ trùng/);
  assert.match(audit.detail, /"level":"high"/);
});