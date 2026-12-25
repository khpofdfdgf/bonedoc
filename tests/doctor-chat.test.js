// AI đa ngôn ngữ + nhắn tin bệnh nhân / bác sĩ: quyền, cô lập phòng khám, mã hóa, trạng thái hội thoại.
const test = require('node:test');
const assert = require('node:assert');
const { startPA, client } = require('./pa_helper');

let seq = 0;
const nextPhone = () => '09' + String(71000000 + (++seq));
const profileOf = async (bn) => {
  const me = await bn.me();
  return me.profiles[0];
};
// Nối một hồ sơ người (app) với một hồ sơ bệnh nhân ở phòng khám.
function linkPatient(s, tenant, profileId, name) {
  const n = ++seq;
  const patientId = s.inClinic(tenant, (sv, db) => db.run(
    "INSERT INTO patients(code, branch_id, full_name, dob, gender) VALUES (?,1,?,'1990-01-15','female')",
    'DCHAT' + n, name).id);
  s.p.pdb.run("INSERT INTO pa_links(profile_id, tenant_code, patient_id, patient_code, method, level) VALUES (?,?,?,?,'staff','M1')",
    profileId, tenant, patientId, 'DCHAT' + n);
  return patientId;
}
async function sys(base) {
  const c = client(base);
  const r = await c.post('/api/platform/login', { username: 'sysadmin', password: process.env.PLATFORM_ADMIN_PASSWORD });
  assert.equal(r.status, 200);
  return c;
}
async function addMock(s) {
  const a = await sys(s.base);
  const r = await a.post('/api/platform/ai/providers', { provider: 'mock', label: 'Mock', api_key: '', model: 'mock' });
  assert.equal(r.status, 200, JSON.stringify(r.data));
}

test('AI: language lưu theo hội thoại, mặc định vi và cập nhật khi chat tiếp', async () => {
  const s = await startPA({ clinics: ['PKA'] });
  try {
    await addMock(s);
    const staff = await s.staff('PKA', 'bacsi');
    const first = await staff.post('/api/ai/chat', { message: 'Hello doctor', language: 'en' });
    assert.equal(first.status, 200, JSON.stringify(first.data));
    assert.equal(first.data.language, 'en');
    let conv = await staff.get('/api/ai/conversations/' + first.data.conversation_id);
    assert.equal(conv.status, 200);
    assert.equal(conv.data.conversation.language, 'en');
    assert.equal(s.p.pdb.get('SELECT language FROM ai_conversations WHERE id = ?', first.data.conversation_id).language, 'en');

    const second = await staff.post('/api/ai/chat', { conversation_id: first.data.conversation_id, message: 'Tiếp tục' });
    assert.equal(second.data.language, 'en', 'không gửi language thì giữ ngôn ngữ hội thoại');
    const changed = await staff.post('/api/ai/chat', { conversation_id: first.data.conversation_id, message: 'Xin chào', language: 'không-hợp-lệ' });
    assert.equal(changed.data.language, 'vi', 'mã không hợp lệ -> vi');
    conv = await staff.get('/api/ai/conversations/' + first.data.conversation_id);
    assert.equal(conv.data.conversation.language, 'vi');
    const list = await staff.get('/api/ai/conversations');
    assert.equal(list.data.items.find((x) => x.id === first.data.conversation_id).language, 'vi');

    const bn = await s.patient(nextPhone(), { full_name: 'Người Học Ngoại Ngữ', dob: '1992-02-02', gender: 'female' });
    const profile = await profileOf(bn);
    const pchat = await bn.post('/api/patient/ai/chat', { profile_id: profile.id, message: 'こんにちは', language: 'ja' });
    assert.equal(pchat.status, 200, JSON.stringify(pchat.data));
    assert.equal(pchat.data.language, 'ja');
    const pconv = await bn.get(`/api/patient/ai/conversations/${pchat.data.conversation_id}?profile_id=${profile.id}`);
    assert.equal(pconv.status, 200, JSON.stringify(pconv.data));
    assert.equal(pconv.data.conversation.language, 'ja');
    assert.equal(s.p.pdb.get('SELECT language FROM ai_conversations WHERE id = ?', pchat.data.conversation_id).language, 'ja');
  } finally { await s.stop(); }
});

test('Doctor chat: danh bạ theo liên kết, hội thoại hai chiều, phân quyền, đóng và mã hóa', async () => {
  const s = await startPA({ clinics: ['PKA', 'PKB'] });
  try {
    const bacsi = await s.staff('PKA', 'bacsi');
    const bacsi2 = await s.staff('PKA', 'bacsi2');
    const chu = await s.staff('PKA', 'chu');
    const bacsiB = await s.staff('PKB', 'bacsi');
    const patientName = 'Bệnh Nhân Bí Mật 9A7';
    const bn = await s.patient(nextPhone(), { full_name: patientName, dob: '1990-01-15', gender: 'female' });
    const profile = await profileOf(bn);
    linkPatient(s, 'PKA', profile.id, patientName);

    // Chỉ thấy bác sĩ của phòng khám đã liên kết; chưa liên kết PKB.
    const onlyA = await bn.get(`/api/patient/doctor-chat/doctors?profile_id=${profile.id}`);
    assert.equal(onlyA.status, 200, JSON.stringify(onlyA.data));
    assert.ok(onlyA.data.items.length >= 2);
    assert.ok(onlyA.data.items.every((d) => d.tenant_code === 'PKA'));
    assert.ok(onlyA.data.items.some((d) => d.doctor_id === bacsi.me.id && d.doctor_name === 'BS. Mẫu'));
    assert.ok(!onlyA.data.items.some((d) => d.tenant_code === 'PKB'));

    // Liên kết thêm PKB: danh bạ gồm cả hai, không trùng theo tenant + bác sĩ.
    linkPatient(s, 'PKB', profile.id, patientName);
    const both = await bn.get(`/api/patient/doctor-chat/doctors?profile_id=${profile.id}`);
    assert.equal(both.status, 200);
    assert.ok(both.data.items.some((d) => d.tenant_code === 'PKB'));
    const keys = both.data.items.map((d) => d.tenant_code + ':' + d.doctor_id);
    assert.equal(new Set(keys).size, keys.length);

    // Bệnh nhân mở hội thoại với bác sĩ PKA.
    const started = await bn.post('/api/patient/doctor-chat/conversations', {
      profile_id: profile.id, tenant_code: 'PKA', doctor_id: bacsi.me.id,
    });
    assert.equal(started.status, 200, JSON.stringify(started.data));
    const conv = started.data.conversation;
    assert.equal(conv.tenant_code, 'PKA');
    assert.equal(conv.tenant_name, 'Phòng khám PKA');
    assert.equal(conv.doctor_id, bacsi.me.id);
    assert.equal(conv.doctor_name, 'BS. Mẫu');
    assert.equal(conv.patient_profile_id, profile.id);
    assert.equal(conv.patient_name, patientName);
    assert.equal(conv.status, 'open');
    const again = await bn.post('/api/patient/doctor-chat/conversations', {
      profile_id: profile.id, tenant_code: 'PKA', doctor_id: bacsi.me.id,
    });
    assert.equal(again.data.conversation.id, conv.id, 'mở lại cùng hội thoại, không tạo trùng');

    const firstText = 'Chào bác sĩ, tôi cần tư vấn 9A7';
    const sent = await bn.post(`/api/patient/doctor-chat/conversations/${conv.id}/messages`, { profile_id: profile.id, body: firstText });
    assert.equal(sent.status, 200, JSON.stringify(sent.data));
    assert.equal(sent.data.message.sender_role, 'patient');
    assert.equal(sent.data.message.mine, true);
    assert.equal(sent.data.message.body, firstText);
    assert.ok(s.p.pdb.get("SELECT 1 x FROM pa_audit WHERE action = 'doctor_message_send' AND tenant_code = 'PKA'"));

    // Bác sĩ phụ trách thấy hội thoại, tin chưa đọc và trả lời.
    const doctorList = await bacsi.get('/api/ai/doctor/conversations');
    assert.equal(doctorList.status, 200, JSON.stringify(doctorList.data));
    const row = doctorList.data.items.find((x) => x.id === conv.id);
    assert.ok(row);
    assert.equal(row.patient_name, patientName);
    assert.equal(row.unread, 1);
    assert.equal(row.last_message, firstText);
    const detail = await bacsi.get('/api/ai/doctor/conversations/' + conv.id);
    assert.equal(detail.status, 200, JSON.stringify(detail.data));
    assert.equal(detail.data.messages.length, 1);
    assert.equal(detail.data.messages[0].mine, false);
    assert.equal(detail.data.messages[0].sender_name, patientName);
    assert.equal((await bacsi.post('/api/ai/doctor/conversations/' + conv.id + '/read', {})).status, 200);
    const afterRead = await bacsi.get('/api/ai/doctor/conversations');
    assert.equal(afterRead.data.items.find((x) => x.id === conv.id).unread, 0);
    const replyText = 'Chào bạn, bác sĩ đã nhận được tin';
    const reply = await bacsi.post('/api/ai/doctor/conversations/' + conv.id + '/messages', { body: replyText });
    assert.equal(reply.status, 200, JSON.stringify(reply.data));
    assert.equal(reply.data.message.sender_role, 'doctor');
    assert.equal(reply.data.message.sender_name, 'BS. Mẫu');
    assert.equal(reply.data.message.mine, true);

    // Bệnh nhân thấy phản hồi của bác sĩ; đánh dấu đã đọc.
    const pDetail = await bn.get(`/api/patient/doctor-chat/conversations/${conv.id}?profile_id=${profile.id}`);
    assert.equal(pDetail.status, 200, JSON.stringify(pDetail.data));
    assert.deepEqual(pDetail.data.messages.map((m) => m.sender_role), ['patient', 'doctor']);
    assert.deepEqual(pDetail.data.messages.map((m) => m.mine), [true, false]);
    assert.equal(pDetail.data.conversation.unread, 1);
    assert.equal(pDetail.data.conversation.last_message, replyText);
    assert.equal((await bn.post(`/api/patient/doctor-chat/conversations/${conv.id}/read`, { profile_id: profile.id })).status, 200);
    const pList = await bn.get(`/api/patient/doctor-chat/conversations?profile_id=${profile.id}`);
    assert.equal(pList.status, 200);
    assert.equal(pList.data.items.find((x) => x.id === conv.id).unread, 0);

    // Bác sĩ khác không xem/gửi; chủ phòng khám xem được toàn bộ; bác sĩ phòng khác bị cô lập.
    assert.equal((await bacsi2.get('/api/ai/doctor/conversations/' + conv.id)).status, 403);
    assert.equal((await bacsi2.post('/api/ai/doctor/conversations/' + conv.id + '/messages', { body: 'Tôi không phụ trách' })).status, 403);
    assert.ok(!(await bacsi2.get('/api/ai/doctor/conversations')).data.items.some((x) => x.id === conv.id));
    const ownerList = await chu.get('/api/ai/doctor/conversations');
    assert.equal(ownerList.status, 200);
    assert.ok(ownerList.data.items.some((x) => x.id === conv.id), 'owner xem được tất cả');
    assert.equal((await bacsiB.get('/api/ai/doctor/conversations/' + conv.id)).status, 404);
    assert.ok(!(await bacsiB.get('/api/ai/doctor/conversations')).data.items.some((x) => x.id === conv.id));

    // Bệnh nhân khác không đọc hoặc gửi vào hội thoại này.
    const other = await s.patient(nextPhone(), { full_name: 'Người Khác', dob: '1985-03-03', gender: 'male' });
    const otherProfile = await profileOf(other);
    assert.equal((await other.get(`/api/patient/doctor-chat/conversations/${conv.id}?profile_id=${otherProfile.id}`)).status, 404);
    assert.equal((await other.post(`/api/patient/doctor-chat/conversations/${conv.id}/messages`, { profile_id: otherProfile.id, body: 'Xin chen vào' })).status, 404);

    // Đóng hội thoại thì cả hai phía đều không gửi được.
    assert.equal((await bacsi.post('/api/ai/doctor/conversations/' + conv.id + '/status', { status: 'closed' })).status, 200);
    assert.equal((await bn.post(`/api/patient/doctor-chat/conversations/${conv.id}/messages`, { profile_id: profile.id, body: 'Gửi sau khi đóng' })).status, 409);
    assert.equal((await bacsi.post('/api/ai/doctor/conversations/' + conv.id + '/messages', { body: 'Bác sĩ gửi sau khi đóng' })).status, 409);

    // CSDL không chứa thân tin hoặc tên ở dạng rõ.
    const rawMessages = s.p.pdb.all('SELECT * FROM doctor_messages');
    const rawConversations = s.p.pdb.all('SELECT * FROM doctor_conversations');
    const raw = JSON.stringify({ rawMessages, rawConversations });
    assert.ok(!raw.includes(firstText));
    assert.ok(!raw.includes(replyText));
    assert.ok(!raw.includes(patientName));
    assert.ok(!raw.includes('BS. Mẫu'));
    assert.ok(rawMessages.every((m) => m.body_enc && !m.body_enc.includes('Chào')));
    assert.ok(rawConversations.every((c) => c.doctor_name_enc && c.patient_name_enc));
  } finally { await s.stop(); }
});