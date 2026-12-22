// Đợt 5, rà soát bảo mật nhóm IMG: trả ca CĐHA đối tác (A1), tài khoản đối tác (A2), cảnh báo nguy kịch nội bộ (A3),
// mã băm + khóa chữ ký mô phỏng (A4), kiểm loại tệp (A5), tệp hoàn tất / danh sách cổng đối tác (A6).
// Chạy: node --test --no-warnings tests/w5-sec-img.test.js
const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { start } = require('./helper');
const SIG = require('../modules/imaging/sig');

const P = '/api/imaging/ptl';
const body = { description: 'Không thấy tổn thương nhu mô não.', conclusion: 'Chưa thấy bất thường.' };
const SIGNED = 'Bác sĩ đã ký ca này. Chỉ bác sĩ đọc phim sửa và ký lại.';

async function login(t, username, password = 'Passw0rd123') {
  const c = t.client();
  await c.post('/api/auth/login', { username, password });
  await c.post('/api/auth/password', { old_password: password, new_password: password + 'x' });
  return c;
}
async function partner(t, o) {
  const username = 'p' + Math.random().toString(36).slice(2, 9), password = 'Passw0rd123';
  const r = await t.admin.post('/api/users', { username, full_name: o.full_name || username, password, kind: 'partner', ...o });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const c = await login(t, username, password);
  c.userId = r.data.id;
  return c;
}

async function world() {
  const t = await start(), db = t.db, w = { t, db, n: 0 };
  w.doctor = await t.login('doctor');       // bác sĩ chỉ định
  w.ktv = await t.login('technician');      // người trả ca (không phải bác sĩ chỉ định)
  w.svc = db.get("SELECT id FROM services WHERE category = 'imaging' LIMIT 1")?.id ?? db.run("INSERT INTO services(code, name, category, price) VALUES ('CT-SI','CT sọ não','imaging',1500000)").id;
  w.pat = db.run("INSERT INTO patients(code, full_name, dob, gender) VALUES ('BN-SI1','Nguyễn Văn An','1990-05-01','male')").id;
  w.pA = db.run("INSERT INTO ph_partners(code, name, types) VALUES ('DT-SI-A','Trung tâm A','imaging')").id;
  w.pB = db.run("INSERT INTO ph_partners(code, name, types) VALUES ('DT-SI-B','Trung tâm B','imaging')").id;
  w.staffA = await partner(t, { partner_type: 'imaging', partner_id: w.pA, partner_role: 'staff' });
  w.docA = await partner(t, { partner_type: 'imaging', partner_id: w.pA, partner_role: 'doctor', practice_license_no: 'CCHN-A-001', full_name: 'BS. Lê Minh' });
  w.doc2A = await partner(t, { partner_type: 'imaging', partner_id: w.pA, partner_role: 'doctor', practice_license_no: 'CCHN-A-002', full_name: 'BS. Hoàng Nam' });
  for (const d of [w.docA, w.doc2A]) assert.equal((await t.admin.put('/api/imaging/reader-scopes/' + d.userId, { modalities: ['ALL'] })).status, 200);   // Đợt 9: phạm vi hành nghề
  w.file = (orderId, kind, status = 'ready') => db.run('INSERT INTO img_ext_files(order_id, kind, name, size, parts, status, sha256) VALUES (?,?,?,?,?,?,?)', orderId, kind, `${kind}.bin`, 10, 1, status, crypto.createHash('sha256').update(kind + orderId).digest('hex')).id;
  w.mk = async ({ pdf = false } = {}) => {
    const v = db.run("INSERT INTO visits(code, patient_id, doctor_id, status) VALUES (?,?,?,'examining')", 'V-SI' + (++w.n) + Math.random().toString(36).slice(2, 6), w.pat, w.doctor.userId).id;
    const vs = db.run('INSERT INTO visit_services(visit_id, service_id, unit_price, ordered_by) VALUES (?,?,?,?)', v, w.svc, 1500000, w.doctor.userId).id;
    const r = await w.doctor.post('/api/imaging/orders', { visit_service_id: vs, partner_id: w.pA, consent: true, modality: 'CT', body_part: 'Sọ não', partner_cost: 400000 });
    assert.equal(r.status, 200, JSON.stringify(r.data));
    w.file(r.data.id, 'dicom');
    if (pdf) w.file(r.data.id, 'report_pdf');
    return r.data;
  };
  w.row = (id) => db.get('SELECT * FROM img_ext_orders WHERE id = ?', id);
  w.high = (action) => db.all('SELECT * FROM audit_log WHERE action = ?', action).filter(a => /"level":"high"/.test(a.detail || ''));
  return w;
}
const crit = { ...body, critical: true, critical_note: 'Đã báo BS. Trần lúc 09:00' };

test('A1: bác sĩ ký ca nguy kịch, phòng khám trả ca: nhân viên đối tác không viết lại / nộp được; ảnh chụp báo cáo được lưu', async () => {
  const w = await world();
  try {
    const o = await w.mk();
    const s = await w.docA.post(`${P}/orders/${o.id}/sign`, crit);
    assert.equal(s.status, 200, JSON.stringify(s.data));
    const signed = w.row(o.id);
    assert.equal(signed.critical, 1);
    const r = await w.ktv.post(`/api/imaging/orders/${o.id}/return`, { reason: 'Kết luận chưa rõ ràng, cần xem lại' });
    assert.equal(r.status, 200, JSON.stringify(r.data));
    // ảnh chụp đầy đủ trong img_ext_returns
    const snap = w.db.get('SELECT * FROM img_ext_returns WHERE order_id = ?', o.id);
    assert.equal(snap.conclusion, body.conclusion); assert.equal(snap.description, body.description); assert.equal(snap.critical, 1);
    assert.equal(snap.critical_note, crit.critical_note); assert.equal(snap.radiologist_name, 'BS. Lê Minh'); assert.equal(snap.radiologist_license, 'CCHN-A-001');
    assert.equal(snap.sign_hash, signed.sign_hash); assert.equal(snap.signature, signed.signature); assert.equal(snap.read_by, w.docA.userId); assert.equal(snap.report_source, 'doctor');
    assert.equal(w.row(o.id).draft_by, w.docA.userId, 'giữ bác sĩ đã ký làm chủ bản nháp');
    assert.ok(w.high('return').length >= 1);
    // người chỉ định được báo, thông điệp trung tính (không tiền tố nguy kịch)
    const al = w.db.get("SELECT * FROM clinical_alerts WHERE kind = 'imaging_return' AND visit_service_id = ?", signed.visit_service_id);
    assert.equal(al.doctor_id, w.doctor.userId); assert.ok(!al.message.includes('[NGUY KỊCH]')); assert.ok(al.message.includes(o.code));
    // staff thử qua mặt: viết lại báo cáo, tự gõ tên + CCHN, hạ cờ nguy kịch, đẩy PDF bất kỳ
    w.file(o.id, 'report_pdf');
    let x = await w.staffA.post(`${P}/orders/${o.id}/report`, { ...body, radiologist_name: 'BS Fake', radiologist_license: 'X-1', critical: false });
    assert.equal(x.status, 409); assert.equal(x.data.error, SIGNED);
    x = await w.staffA.post(`${P}/orders/${o.id}/submit`, { ...body, radiologist_name: 'BS Fake', radiologist_license: 'X-1', critical: false });
    assert.equal(x.status, 409); assert.equal(x.data.error, SIGNED);
    const row = w.row(o.id);
    assert.equal(row.status, 'in_progress'); assert.equal(row.critical, 1); assert.equal(row.radiologist_name, 'BS. Lê Minh');
    const view = (await w.staffA.get(`${P}/orders/${o.id}`)).data;
    assert.equal(view.locked_by_doctor, true); assert.equal(view.can_submit_pdf, false); assert.equal(view.locked_message, SIGNED);
    // bác sĩ khác phải take_over (audit mức cao); bác sĩ đã ký sửa và ký lại được
    assert.equal((await w.doc2A.post(`${P}/orders/${o.id}/sign`, body)).status, 409);
    // ký lại hạ cờ nguy kịch 1 -> 0: audit mức cao kèm mã ca
    const re = await w.docA.post(`${P}/orders/${o.id}/sign`, { ...body, critical: false });
    assert.equal(re.status, 200, JSON.stringify(re.data));
    assert.equal(w.row(o.id).critical, 0);
    const down = w.high('critical_downgrade');
    assert.equal(down.length, 1); assert.ok(down[0].detail.includes(o.code));
  } finally { await w.t.stop(); }
});

test('A1: bác sĩ khác tiếp quản ca đã trả (take_over, audit mức cao); ca PDF bị trả: nhân viên nộp lại được, hạ cờ nguy kịch có audit', async () => {
  const w = await world();
  try {
    const o = await w.mk();
    assert.equal((await w.docA.post(`${P}/orders/${o.id}/sign`, crit)).status, 200);
    assert.equal((await w.ktv.post(`/api/imaging/orders/${o.id}/return`, { reason: 'Cần xem lại kết luận' })).status, 200);
    const tk = await w.doc2A.post(`${P}/orders/${o.id}/sign`, { ...crit, take_over: true });
    assert.equal(tk.status, 200, JSON.stringify(tk.data));
    assert.equal(w.row(o.id).radiologist_license, 'CCHN-A-002');
    assert.ok(w.high('report_take_over').length >= 1);
    // ca PDF
    const p = await w.mk({ pdf: true });
    assert.equal((await w.staffA.post(`${P}/orders/${p.id}/submit`, { ...crit, radiologist_name: 'BS. Trung tâm', radiologist_license: 'CCHN-T' })).status, 200);
    assert.equal(w.row(p.id).critical, 1);
    assert.equal((await w.ktv.post(`/api/imaging/orders/${p.id}/return`, { reason: 'PDF mờ, nộp lại' })).status, 200);
    assert.equal(w.row(p.id).draft_by, null);
    assert.equal((await w.staffA.get(`${P}/orders/${p.id}`)).data.locked_by_doctor, false);
    const re = await w.staffA.post(`${P}/orders/${p.id}/submit`, { ...body, critical: false, radiologist_name: 'BS. Trung tâm', radiologist_license: 'CCHN-T' });
    assert.equal(re.status, 200, JSON.stringify(re.data));
    assert.equal(w.row(p.id).critical, 0);
    const down = w.high('critical_downgrade');
    assert.equal(down.length, 1); assert.ok(down[0].detail.includes(p.code));
  } finally { await w.t.stop(); }
});

test('A2: tài khoản đối tác bắt buộc partner_id hợp lệ, đúng loại, còn hoạt động; chỉ admin toàn phòng khám tạo / đổi; đổi định danh hủy phiên', async () => {
  const t = await start();
  try {
    const mkBody = (o) => ({ username: 'ac' + Math.random().toString(36).slice(2, 8), full_name: 'Đối tác', password: 'Passw0rd123', kind: 'partner', partner_type: 'imaging', ...o });
    const img = t.db.run("INSERT INTO ph_partners(code, name, types) VALUES ('DT-A2-I','CĐHA','imaging')").id;
    const lab = t.db.run("INSERT INTO ph_partners(code, name, types) VALUES ('DT-A2-L','XN','lab')").id;
    const off = t.db.run("INSERT INTO ph_partners(code, name, types, active) VALUES ('DT-A2-O','Ngừng','imaging', 0)").id;
    const bad = async (o, st) => { const r = await t.admin.post('/api/users', mkBody(o)); assert.equal(r.status, st, JSON.stringify(o) + JSON.stringify(r.data)); return r; };
    await bad({}, 400);                                                                            // thiếu partner_id
    await bad({ partner_id: 99999 }, 400);                                                         // không có trong danh bạ
    await bad({ partner_id: 99999, partner_role: 'doctor', practice_license_no: 'C1' }, 400);      // kể cả bác sĩ đọc phim
    await bad({ partner_id: lab }, 400);                                                           // sai loại
    await bad({ partner_id: off }, 409);                                                           // đã ngừng
    const ok = await bad({ partner_id: img }, 200);
    // admin khu vực (khu vực 2) không tạo / đổi được
    const rg = await t.admin.post('/api/regions', { code: 'KV2', name: 'Khu vực 2' });
    const br = await t.admin.post('/api/adm/branches', { code: 'CN02', name: 'Chi nhánh 2', region_id: rg.data.id });
    const un = 'admkv2', ra = await t.admin.post('/api/users', { username: un, full_name: un, password: 'Passw0rd123', roles: ['admin'], branch_id: br.data.id });
    assert.equal(ra.status, 200, JSON.stringify(ra.data));
    const kv2 = await login(t, un);
    assert.equal((await kv2.post('/api/users', mkBody({ partner_id: img, branch_id: br.data.id }))).status, 403);
    const row = t.db.get('SELECT id FROM users WHERE id = ?', ok.data.id);
    t.db.run('UPDATE users SET branch_id = ? WHERE id = ?', br.data.id, row.id);   // tài khoản đối tác nằm trong khu vực của admin KV2
    for (const patch of [{ partner_id: img }, { partner_role: 'doctor', practice_license_no: 'C9' }, { practice_license_no: 'C9' }, { license_expires_at: '2030-01-01' }, { password: 'Passw0rd123!x' }, { active: true }])
      assert.equal((await kv2.put('/api/users/' + row.id, patch)).status, 403, JSON.stringify(patch));
    assert.equal((await kv2.put('/api/imaging/reader-scopes/' + row.id, { modalities: ['ALL'] })).status, 403, 'Đợt 9: phạm vi hành nghề cũng chỉ admin toàn phòng khám đổi');
    // đổi partner_id: kiểm lại danh bạ; đổi định danh hủy phiên đang mở
    const pc = t.client(); await pc.post('/api/auth/login', { username: ok.data.username ?? t.db.get('SELECT username u FROM users WHERE id = ?', row.id).u, password: 'Passw0rd123' });
    assert.ok(t.db.get('SELECT COUNT(*) n FROM sessions WHERE user_id = ?', row.id).n > 0);
    assert.equal((await t.admin.put('/api/users/' + row.id, { partner_id: 99999 })).status, 400);
    assert.equal((await t.admin.put('/api/users/' + row.id, { partner_id: lab })).status, 400);
    assert.ok(t.db.get('SELECT COUNT(*) n FROM sessions WHERE user_id = ?', row.id).n > 0, 'sửa bị từ chối thì không hủy phiên');
    const img2 = t.db.run("INSERT INTO ph_partners(code, name, types) VALUES ('DT-A2-I2','CĐHA 2','imaging')").id;
    assert.equal((await t.admin.put('/api/users/' + row.id, { partner_id: img2 })).status, 200);
    assert.equal(t.db.get('SELECT COUNT(*) n FROM sessions WHERE user_id = ?', row.id).n, 0, 'đổi partner_id hủy phiên');
    await pc.post('/api/auth/login', { username: t.db.get('SELECT username u FROM users WHERE id = ?', row.id).u, password: 'Passw0rd123' });
    assert.equal((await t.admin.put('/api/users/' + row.id, { partner_role: 'doctor', practice_license_no: 'C9' })).status, 200);
    assert.equal(t.db.get('SELECT COUNT(*) n FROM sessions WHERE user_id = ?', row.id).n, 0, 'đổi vị trí + CCHN hủy phiên');
    // admin khu vực vẫn khóa được tài khoản đối tác của khu vực mình
    assert.equal((await kv2.put('/api/users/' + row.id, { active: false })).status, 200);
    // ... nhưng không bật lại được qua trang quản trị, và không đổi quyền riêng của tài khoản đối tác
    assert.equal((await kv2.post(`/api/adm/users/${row.id}/status`, { active: true })).status, 403);
    assert.equal(t.db.get('SELECT active FROM users WHERE id = ?', row.id).active, 0);
    assert.equal((await kv2.post(`/api/adm/users/${row.id}/status`, { active: false })).status, 200);
    assert.equal((await kv2.put(`/api/users/${row.id}/permissions`, { grant: [], deny: [] })).status, 403);
    assert.equal((await t.admin.post(`/api/adm/users/${row.id}/status`, { active: true })).status, 200);
    assert.equal(t.db.get('SELECT active FROM users WHERE id = ?', row.id).active, 1);
  } finally { await t.stop(); }
});

test('A3: CĐHA nội bộ nguy kịch: ordered_by trống -> bác sĩ lượt khám; đã có người chỉ định thì không báo bác sĩ lượt khám; không ai -> vẫn có cảnh báo cho quản lý + audit cao', async () => {
  const t = await start();
  try {
    const db = t.db;
    const rep = await t.login('doctor'), vdoc = await t.login('doctor'), orderer = await t.login('doctor'), mgr = await t.login('manager');
    db.run("UPDATE users SET practice_license_no = 'CCHN-A3-1' WHERE id = ?", rep.userId);
    const svc = db.get("SELECT id FROM services WHERE category = 'imaging' LIMIT 1")?.id ?? db.run("INSERT INTO services(code, name, category, price) VALUES ('CT-A3','CT','imaging',1)").id;
    const pat = db.run("INSERT INTO patients(code, full_name, dob, gender) VALUES ('BN-A3','Trần Thị B','1980-01-01','female')").id;
    const mkVs = (doctorId, orderedBy) => {
      const v = db.run("INSERT INTO visits(code, patient_id, doctor_id, status) VALUES (?,?,?,'examining')", 'V-A3' + Math.random().toString(36).slice(2, 7), pat, doctorId).id;
      return db.run('INSERT INTO visit_services(visit_id, service_id, unit_price, ordered_by) VALUES (?,?,?,?)', v, svc, 1, orderedBy).id;
    };
    const approve = async (vs) => {
      let r = await rep.post(`/api/clinical/imaging/${vs}/report`, { description: 'Có đám mờ thùy trên phổi phải.', conclusion: 'Nghi u phổi', critical: true, critical_note: 'Đã báo BS qua điện thoại 10:00' });
      assert.equal(r.status, 200, JSON.stringify(r.data));
      r = await rep.post(`/api/clinical/imaging/${vs}/approve`, {});
      return r;
    };
    // 1) ordered_by trống -> bác sĩ của lượt khám
    const a = mkVs(vdoc.userId, null), r1 = await approve(a);
    assert.equal(r1.status, 200, JSON.stringify(r1.data));
    const al1 = db.all("SELECT * FROM clinical_alerts WHERE visit_service_id = ? AND kind = 'imaging_critical'", a);
    assert.equal(al1.length, 1); assert.equal(al1[0].doctor_id, vdoc.userId); assert.ok(al1[0].message.startsWith('[NGUY KỊCH]'));
    // 2) đã có người chỉ định -> chỉ người đó
    const b = mkVs(vdoc.userId, orderer.userId);
    assert.equal((await approve(b)).status, 200);
    const al2 = db.all("SELECT * FROM clinical_alerts WHERE visit_service_id = ? AND kind = 'imaging_critical'", b);
    assert.deepEqual(al2.map(x => x.doctor_id), [orderer.userId]);
    // 3) không ai: vẫn có dòng cảnh báo, audit cao, quản lý thấy khi quá 30 phút chưa ai xác nhận
    const c = mkVs(null, null);
    assert.equal((await approve(c)).status, 200);
    const al3 = db.all("SELECT * FROM clinical_alerts WHERE visit_service_id = ? AND kind = 'imaging_critical'", c);
    assert.equal(al3.length, 1); assert.ok(!al3[0].message.startsWith('[NGUY KỊCH]'));
    assert.ok(db.all("SELECT * FROM audit_log WHERE action = 'imaging_critical_unrouted'").some(x => /"level":"high"/.test(x.detail)));
    db.run("UPDATE clinical_alerts SET created_at = datetime('now', '-45 minutes') WHERE id = ?", al3[0].id);
    const q = await mgr.get('/api/m/ql/alerts');
    assert.equal(q.status, 200, JSON.stringify(q.data));
    assert.ok(JSON.stringify(q.data).includes(`critical:${al3[0].id}`), 'quản lý thấy cảnh báo chưa ai nhận');
  } finally { await t.stop(); }
});

test('A4: băm v2 gồm critical_note, partner_id, read_at, sha256 tệp; chữ ký dùng khóa HKDF từ khóa chủ (không dự phòng "k")', async () => {
  const w = await world();
  try {
    const o = await w.mk();
    const s = await w.docA.post(`${P}/orders/${o.id}/sign`, crit);
    assert.equal(s.status, 200, JSON.stringify(s.data));
    const row = w.row(o.id), shas = w.db.all("SELECT sha256 FROM img_ext_files WHERE order_id = ? AND status = 'ready'", o.id).map(x => x.sha256).sort();
    const pc = w.db.get('SELECT code FROM patients WHERE id = ?', row.patient_id).code;
    const want = SIG.hashV2([row.code, pc, row.partner_id, row.description, row.conclusion, 1, crit.critical_note, 'BS. Lê Minh', 'CCHN-A-001', row.read_at, shas]);
    assert.equal(row.sign_hash, want); assert.equal(row.hash_ver, 2); assert.equal(s.data.sign_hash, want);
    // đổi bất kỳ trường nào -> băm khác
    for (const alt of [[row.code, pc, row.partner_id + 1], [row.code, pc, row.partner_id, row.description, row.conclusion, 1, 'khác']])
      assert.notEqual(SIG.hashV2([...alt, ...[]]), want);
    // chữ ký: không tính lại được bằng khóa dự phòng cũ
    const old = 'MOCK-SIG-' + crypto.createHmac('sha256', crypto.createHash('sha256').update('imgsig:' + 'k').digest('hex')).update(want).digest('hex').slice(0, 32).toUpperCase();
    assert.notEqual(row.signature, old);
    assert.equal(row.signature, SIG.mockSign(want)); assert.match(row.signature, /^MOCK-SIG-[0-9A-F]{32}$/);
    assert.equal(s.data.signature_mode, 'mock');
  } finally { await w.t.stop(); }
});

test('A5: kind lạ (constructor, toString, mảng) -> 400; A6: tệp của ca đã đóng không hoàn tất được; ca hoàn tất cũ hơn 30 ngày không hiện trên cổng', async () => {
  const w = await world();
  try {
    const o = await w.mk();
    for (const kind of ['constructor', 'toString', '__proto__', ['dicom'], 7]) {
      const r = await w.staffA.post(`${P}/orders/${o.id}/files`, { name: 'x.bin', size: 4, kind });
      assert.equal(r.status, 400, JSON.stringify(kind) + JSON.stringify(r.data));
    }
    // /complete không kiểm ca còn mở: tạo tệp đang tải, đóng ca, rồi hoàn tất -> 409
    const f = (await w.staffA.post(`${P}/orders/${o.id}/files`, { name: 'a.pdf', size: 4, kind: 'report_pdf' }))?.data;
    assert.ok(f.id);
    await w.staffA.put(`${P}/files/${f.id}/parts/0`, { data: Buffer.from('%PDF').toString('base64') });
    w.db.run("UPDATE img_ext_orders SET status = 'cancelled', cancelled_at = ? WHERE id = ?", new Date().toLocaleDateString('sv-SE') + 'T09:00', o.id);
    assert.equal((await w.staffA.post(`${P}/files/${f.id}/complete`, {})).status, 409);
    assert.equal(w.db.get('SELECT status s FROM img_ext_files WHERE id = ?', f.id).s, 'uploading');
    // danh sách cổng: hoàn tất > 30 ngày bị ẩn; trong 30 ngày vẫn hiện
    const day = (d) => new Date(Date.now() - d * 86400000).toLocaleDateString('sv-SE') + 'T10:00';
    const oldO = await w.mk(), newO = await w.mk();
    w.db.run("UPDATE img_ext_orders SET status = 'completed', submitted_at = ?, accepted_at = ? WHERE id = ?", day(45), day(45), oldO.id);
    w.db.run("UPDATE img_ext_orders SET status = 'completed', submitted_at = ?, accepted_at = ? WHERE id = ?", day(5), day(5), newO.id);
    const ids = (await w.staffA.get(`${P}/orders`)).data.map(x => x.id);
    assert.ok(!ids.includes(oldO.id)); assert.ok(ids.includes(newO.id));
  } finally { await w.t.stop(); }
});
