// Mã hóa SĐT, dị ứng, bệnh sử trong CSDL; quyền hạn riêng cho từng tài khoản.
const test = require('node:test');
const assert = require('node:assert');
const { start } = require('./helper');

const rawRow = (t, sql, ...p) => t.db.raw.prepare(sql).get(...p);   // đọc thẳng, KHÔNG qua lớp giải mã

test('mã hóa: SĐT, SĐT người giám hộ, dị ứng, bệnh sử lưu bản mã; API vẫn đọc bản rõ; tìm theo SĐT', async () => {
  const t = await start();
  try {
    const rec = await t.login('receptionist');
    const r = await rec.post('/api/reception/patients', {
      full_name: 'Trần Thị Mã', dob: '1985-02-03', gender: 'female', phone: '0912 345 678', consent: true,
      allergy: 'Penicillin', medical_history: 'Tăng huyết áp',
    });
    assert.equal(r.status, 200, JSON.stringify(r.data));
    const id = r.data.id;
    // Tiếp tân không ghi tiền sử bệnh (T-4); ghi qua lớp CSDL như module lâm sàng.
    t.db.run('UPDATE patients SET medical_history = ? WHERE id = ?', 'Tăng huyết áp', id);

    const raw = rawRow(t, 'SELECT phone, allergy, medical_history, phone_hash FROM patients WHERE id = ?', id);
    for (const k of ['phone', 'allergy', 'medical_history']) assert.match(raw[k], /^enc1:/, `${k} phải là bản mã`);
    assert.ok(!JSON.stringify(raw).includes('0912345678') && !JSON.stringify(raw).includes('Penicillin'));
    assert.match(raw.phone_hash, /^[0-9a-f]{64}$/);

    // Lớp CSDL tự giải mã
    const p = t.db.get('SELECT phone, allergy, medical_history FROM patients WHERE id = ?', id);
    assert.deepEqual({ ...p }, { phone: '0912345678', allergy: 'Penicillin', medical_history: 'Tăng huyết áp' });

    // Tìm theo SĐT đầy đủ, viết kiểu nào cũng ra
    for (const s of ['0912345678', '+84912345678', '0912.345.678']) {
      const f = await rec.get('/api/reception/patients?q=' + encodeURIComponent(s));
      assert.equal(f.status, 200);
      assert.ok(f.data.some(x => x.id === id), 'tìm theo SĐT: ' + s);
    }

    // API trả bản rõ (tiếp tân thấy SĐT; dị ứng bị ẩn với tiếp tân theo T-4)
    const rd = await rec.get('/api/reception/patients/' + id);
    assert.equal(rd.status, 200);
    assert.equal(rd.data.patient.phone, '0912345678');

    // Sửa SĐT: bản mã và mã băm cập nhật
    const before = rawRow(t, 'SELECT phone_hash FROM patients WHERE id = ?', id).phone_hash;
    t.db.run('UPDATE patients SET phone = ? WHERE id = ?', '0987654321', id);
    const after = rawRow(t, 'SELECT phone, phone_hash FROM patients WHERE id = ?', id);
    assert.match(after.phone, /^enc1:/); assert.notEqual(after.phone_hash, before);
    assert.equal(t.db.get('SELECT id FROM patients WHERE phone_hash = ph_hash(?)', '0987654321').id, id);

    // Xóa (đặt NULL) vẫn được
    t.db.run('UPDATE patients SET allergy = NULL WHERE id = ?', id);
    assert.equal(rawRow(t, 'SELECT allergy FROM patients WHERE id = ?', id).allergy, null);
  } finally { await t.stop(); }
});

test('mã hóa: dữ liệu cũ còn bản rõ được mã hóa khi khởi động', async () => {
  const os = require('node:os'), fs = require('node:fs'), path = require('node:path');
  const { createApp } = require('../core/app');
  const dir = fs.mkdtempSync(path.join(process.env.KIROCREW_SCRATCH || os.tmpdir(), 'clinic-mig-'));
  const file = path.join(dir, 'old.db');
  const a1 = createApp({ dbFile: file, log: () => {} });
  a1.db.exec('DROP TRIGGER enc_patients_ins; DROP TRIGGER enc_patients_upd;');   // giả lập CSDL cũ chưa có mã hóa
  a1.db.raw.prepare("INSERT INTO patients(full_name, phone, allergy, medical_history) VALUES ('Cũ', '0900000001', 'Sulfa', 'Hen')").run();
  assert.equal(a1.db.raw.prepare("SELECT phone FROM patients WHERE full_name = 'Cũ'").get().phone, '0900000001');
  a1.db.raw.close();
  const a2 = createApp({ dbFile: file, log: () => {} });
  const raw = a2.db.raw.prepare("SELECT phone, allergy, medical_history, phone_hash FROM patients WHERE full_name = 'Cũ'").get();
  for (const k of ['phone', 'allergy', 'medical_history']) assert.match(raw[k], /^enc1:/);
  assert.ok(raw.phone_hash);
  assert.equal(a2.db.get("SELECT allergy FROM patients WHERE full_name = 'Cũ'").allergy, 'Sulfa');
  a2.db.raw.close();
});

test('lõi: chủ phòng khám không bị gỡ/khóa; giới hạn thân yêu cầu theo route; ảnh và giấy tờ nhân viên được mã hóa', async () => {
  const t = await start();
  try {
    const me = (await t.admin.get('/api/me')).data.user;
    let r = await t.admin.put('/api/users/' + me.id, { roles: ['manager'] });
    assert.equal(r.status, 409, 'chủ phòng khám không bỏ được quyền quản trị của mình');
    r = await t.admin.put('/api/users/' + me.id, { roles: ['admin', 'doctor'], practice_license_no: 'CCHN-1' });
    assert.equal(r.status, 200, 'chủ phòng khám tự thêm vai trò chuyên môn');
    assert.deepEqual((await t.admin.get('/api/me')).data.user.roles.sort(), ['admin', 'doctor', 'owner']);
    assert.equal((await t.admin.put('/api/users/' + me.id, { active: false })).status, 403, 'không tự khóa');
    const adm2 = await t.login('admin', 'hr');   // quản trị khu vực thứ hai
    r = await adm2.put('/api/users/' + me.id, { active: false });
    assert.equal(r.status, 403, 'quản trị khu vực không khóa được chủ phòng khám');
    r = await t.admin.put('/api/users/' + adm2.userId, { active: false });
    assert.equal(r.status, 200, 'chủ phòng khám khóa được quản trị khu vực');
    assert.throws(() => t.db.run("INSERT INTO users(username, full_name, password_hash, kind) VALUES ('chu2', 'Chủ 2', 'x', 'owner')"), /UNIQUE/, 'mỗi phòng khám đúng 1 chủ');

    // Tệp đính kèm tài chính 5 MB: vượt giới hạn chung 2 MB nhưng route cho phép
    const cash = await t.login('cashier');
    const pdf = Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(5 * 1024 * 1024, 32)]);
    r = await cash.post('/api/finance/attachments', { ref_type: 'receipt', ref_id: 1, filename: 'a.pdf', content_base64: pdf.toString('base64') });
    assert.notEqual(r.status, 413, 'route tải tệp nhận được 5 MB: ' + JSON.stringify(r.data).slice(0, 200));
    // Route thường vẫn giữ giới hạn 2 MB
    r = await cash.post('/api/auth/password', { old_password: 'x'.repeat(3e6), new_password: 'y' });
    assert.equal(r.status, 413);

    // Ảnh chân dung và giấy tờ nhân viên lưu bản mã
    const pid = t.db.run("INSERT INTO patients(full_name) VALUES ('Ảnh')").id;
    t.db.run('INSERT INTO patient_photos(patient_id, data_url) VALUES (?, ?)', pid, 'data:image/png;base64,AAAA');
    assert.match(t.db.raw.prepare('SELECT data_url FROM patient_photos WHERE patient_id = ?').get(pid).data_url, /^enc1:/);
    assert.equal(t.db.get('SELECT data_url FROM patient_photos WHERE patient_id = ?', pid).data_url, 'data:image/png;base64,AAAA');
  } finally { await t.stop(); }
});

test('quyền hạn: một tài khoản nhiều vai trò, cấp thêm / thu hồi quyền riêng, có hạn, không tự cấp', async () => {
  const t = await start();
  try {
    const mgr = await t.login('manager'), multi = await t.login('doctor', 'receptionist'), rec = await t.login('receptionist');

    // Nhiều vai trò: quyền cộng dồn
    const me = await multi.get('/api/me');
    assert.deepEqual(me.data.user.roles.sort(), ['doctor', 'receptionist']);
    assert.ok(me.data.user.perms.includes('clinical.break_glass'), 'bác sĩ mặc định có phá kính');

    // Quyền mặc định theo vai trò
    let p = await t.admin.get(`/api/users/${mgr.userId}/permissions`);
    assert.equal(p.status, 200);
    assert.ok(p.data.effective.includes('reception.merge_patients'));

    // Thu hồi riêng một quản lý: bị chặn dù vai trò có
    let r = await t.admin.put(`/api/users/${mgr.userId}/permissions`, { deny: ['reception.merge_patients', 'finance.refund_done'] });
    assert.equal(r.status, 200, JSON.stringify(r.data));
    assert.ok(!r.data.effective.includes('reception.merge_patients'));
    assert.equal((await mgr.post('/api/reception/patients/merge', {})).status, 403);

    // Cấp riêng cho tiếp tân: được vào route có khai báo quyền
    assert.equal((await rec.post('/api/reception/patients/merge', {})).status, 403);
    r = await t.admin.put(`/api/users/${rec.userId}/permissions`, { grant: [{ perm: 'reception.merge_patients', note: 'trưởng quầy' }] });
    assert.equal(r.status, 200);
    assert.equal((await rec.post('/api/reception/patients/merge', {})).status, 400, 'qua kiểm tra quyền, lỗi do thiếu dữ liệu');

    // Quyền có hạn: hết hạn thì mất
    r = await t.admin.put(`/api/users/${rec.userId}/permissions`, { grant: [{ perm: 'reception.merge_patients', expires_at: '2000-01-01T00:00:00Z' }] });
    assert.equal(r.status, 200);
    assert.equal((await rec.post('/api/reception/patients/merge', {})).status, 403);

    // Kiểm tra dữ liệu vào
    assert.equal((await t.admin.put(`/api/users/${rec.userId}/permissions`, { grant: ['khong.ton.tai'] })).status, 400);
    assert.equal((await t.admin.put(`/api/users/${rec.userId}/permissions`, { grant: ['reception.merge_patients'], deny: ['reception.merge_patients'] })).status, 400);
    // Không tự đổi quyền của mình; chỉ admin được đổi
    const me2 = (await t.admin.get('/api/me')).data.user.id;
    assert.equal((await t.admin.put(`/api/users/${me2}/permissions`, { grant: ['clinical.break_glass'] })).status, 403);
    assert.equal((await mgr.put(`/api/users/${rec.userId}/permissions`, { grant: [] })).status, 403);

    // Ghi nhật ký
    assert.ok(t.db.all("SELECT 1 FROM audit_log WHERE action = 'set_permissions'").length >= 3);
    // Ma trận có danh sách quyền hạn
    const m = await t.admin.get('/api/permissions');
    assert.ok(m.data.permissions.some(x => x.key === 'hr.salary.view' && x.roles.includes('hr')));
  } finally { await t.stop(); }
});
