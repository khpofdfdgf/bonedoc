// Đợt 5 (gộp): hạn CCHN của tài khoản đối tác, kết quả CĐHA nội bộ nguy kịch báo bác sĩ chỉ định.
const { test } = require('node:test');
const assert = require('node:assert');
const { start } = require('./helper');

test('W5: hạn chứng chỉ hành nghề của bác sĩ đọc phim đối tác: lưu, kiểm tra ngày, quá hạn thì không hợp lệ', async () => {
  const t = await start();
  try {
    const pid = t.db.run("INSERT INTO ph_partners(code, name, types) VALUES ('DT-W5','Trung tâm W5','imaging')").id;   // Đợt 5: đối tác phải có trong danh bạ
    const mk = (o) => t.admin.post('/api/users', { partner_id: pid, username: 'bd' + Math.random().toString(36).slice(2, 8), full_name: 'BS đọc phim', password: 'Passw0rd123', kind: 'partner', partner_type: 'imaging', partner_role: 'doctor', practice_license_no: 'CCHN-X', ...o });
    assert.equal((await mk({ license_expires_at: '2026-13-40' })).status, 400, 'ngày sai');
    const old = await mk({ license_expires_at: '2020-01-01' }), ok = await mk({ license_expires_at: '2099-12-31' }), none = await mk({});
    for (const r of [old, ok, none]) assert.equal(r.status, 200, JSON.stringify(r.data));
    const chk = (id) => t.app.ctx.checkLicense(id);
    assert.equal(chk(old.data.id).ok, false); assert.match(chk(old.data.id).reason, /hết hạn/);
    assert.equal(chk(ok.data.id).ok, true);
    assert.equal(chk(none.data.id).ok, true, 'không ghi hạn: chỉ cần có số CCHN');
    // gia hạn bằng PUT
    assert.equal((await t.admin.put('/api/users/' + old.data.id, { license_expires_at: '2099-01-01' })).status, 200);
    assert.equal(chk(old.data.id).ok, true);
    // tiếp nhận (không phải vị trí hành nghề) không lưu hạn khi không có CCHN
    const st = await t.admin.post('/api/users', { username: 'st' + Math.random().toString(36).slice(2, 8), full_name: 'Tiếp nhận', password: 'Passw0rd123', kind: 'partner', partner_id: pid, partner_type: 'imaging', partner_role: 'staff', license_expires_at: '2099-01-01' });
    assert.equal(st.status, 200);
    assert.equal(t.db.get('SELECT license_expires_at AS e FROM users WHERE id = ?', st.data.id).e, null);
  } finally { await t.stop(); }
});

test('W5: CĐHA nội bộ nguy kịch: bắt buộc ghi đã báo cho ai; khi duyệt báo bác sĩ chỉ định (tin khẩn bs_critical)', async () => {
  const t = await start();
  try {
    const ordering = await t.login('doctor'), reader = await t.login('doctor');
    t.db.run('UPDATE users SET practice_license_no = ? WHERE id = ?', 'CCHN-READER', reader.userId);
    const now = new Date().toLocaleString('sv-SE').slice(0, 16).replace(' ', 'T');
    const pid = t.db.run("INSERT INTO patients(code, full_name, dob, gender) VALUES ('BNW5', 'Bệnh Nhân Năm', '1981-02-03', 'male')").id;
    const vid = t.db.run("INSERT INTO visits(code, patient_id, branch_id, status, registered_at) VALUES ('VW5', ?, 1, 'examining', ?)", pid, now).id;
    const sid = t.db.run("INSERT INTO services(code, name, category, price) VALUES ('CTW5', 'CT sọ não', 'imaging', 100000)").id;
    const vs = t.db.run('INSERT INTO visit_services(visit_id, service_id, quantity, unit_price, ordered_by) VALUES (?,?,1,100000,?)', vid, sid, ordering.userId).id;
    const url = `/api/clinical/imaging/${vs}`;
    const body = { description: 'Khối máu tụ dưới màng cứng bán cầu trái.', conclusion: 'Máu tụ dưới màng cứng cấp.', critical: true };
    const miss = await reader.post(url + '/report', body);
    assert.equal(miss.status, 400, 'nguy kịch thiếu ghi chú'); assert.match(miss.data.error, /đã báo/);
    assert.equal((await reader.post(url + '/report', { ...body, critical_note: 'Gọi BS chỉ định 07:40' })).status, 200);
    const g = (await reader.get(url + '/report')).data;
    assert.equal(g.report.critical, true); assert.equal(g.report.critical_note, 'Gọi BS chỉ định 07:40');
    assert.equal(g.order.birth_year, '1981'); assert.equal(g.order.gender, 'male');
    const before = t.db.get('SELECT COALESCE(MAX(id), 0) AS m FROM clinical_alerts').m;
    const ap = await reader.post(url + '/approve', {});
    assert.equal(ap.status, 200, JSON.stringify(ap.data));
    const al = t.db.get('SELECT kind, doctor_id, message FROM clinical_alerts WHERE id > ? ORDER BY id DESC', before);
    assert.equal(al.kind, 'imaging_critical'); assert.equal(al.doctor_id, ordering.userId); assert.match(al.message, /^\[NGUY KỊCH\]/);
    const src = require('../modules/push/sources/bs.js').find((s) => s.key === 'bs_critical');
    assert.ok(src.scan(t.db, before).some((x) => x.users.includes(ordering.userId)), 'bs_critical gửi tin khẩn tới bác sĩ chỉ định');
    // danh sách đọc: người duyệt + mã băm rút gọn
    const row = (await reader.get('/api/clinical/imaging/reports?status=approved')).data.find((x) => x.id === vs);
    assert.equal(row.approved_by_id, reader.userId); assert.equal(row.hash.length, 12); assert.equal(row.critical, true);
    // kết quả thường: không có tin nguy kịch
    const vs2 = t.db.run('INSERT INTO visit_services(visit_id, service_id, quantity, unit_price, ordered_by) VALUES (?,?,1,100000,?)', vid, sid, ordering.userId).id;
    assert.equal((await reader.post(`/api/clinical/imaging/${vs2}/report`, { description: 'Nhu mô não bình thường.', conclusion: 'Bình thường.' })).status, 200);
    const b2 = t.db.get('SELECT COALESCE(MAX(id), 0) AS m FROM clinical_alerts').m;
    assert.equal((await reader.post(`/api/clinical/imaging/${vs2}/approve`, {})).status, 200);
    assert.equal(t.db.get('SELECT COUNT(*) AS n FROM clinical_alerts WHERE id > ?', b2).n, 0);
  } finally { await t.stop(); }
});
