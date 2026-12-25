// Kiểm tra ba giao diện AI, đa ngôn ngữ, popup, voice và nhắn tin hai chiều bệnh nhân - bác sĩ.
// Chạy: node scripts/ui-check.js --build --entries index,patient --pages ai,doctor_chat --users none --flow scripts/ui-flows/aichat-ui.js --out <dir>
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const PA = require('./_lib/patient');
const { client } = require('../../tests/pa_helper');

function outDir() {
  const i = process.argv.indexOf('--out');
  if (i < 0) throw new Error('kịch bản cần --out');
  return path.resolve(process.argv[i + 1]);
}
function linkPatient(profileId) {
  const pfile = path.join(outDir(), 'data', 'platform.db');
  const pdb = new DatabaseSync(pfile);
  pdb.exec('PRAGMA busy_timeout = 5000');
  pdb.prepare("INSERT INTO pa_links(profile_id, tenant_code, patient_id, patient_code, method, level) VALUES (?,?,?,?,'staff','M1')")
    .run(profileId, 'PK001', 900000 + profileId, 'DCHATUI' + profileId);
  pdb.close();
}
async function addMock(B, base, pw) {
  await B.goto(base + '/quan-ly');
  const headers = "{ 'Content-Type': 'application/json', 'X-Requested-With': 'clinic' }";
  const login = await B.ev(`fetch('/api/platform/login', { method: 'POST', headers: ${headers}, body: JSON.stringify({ username: 'sysadmin', password: ${JSON.stringify(pw)} }) }).then(r => r.status)`);
  if (login !== 200) throw new Error('đăng nhập sysadmin: ' + login);
  const p = await B.ev(`fetch('/api/platform/ai/providers', { method: 'POST', headers: ${headers}, body: JSON.stringify({ provider: 'mock', label: 'Mock', api_key: '', model: 'mock' }) }).then(r => r.status)`);
  if (p !== 200) throw new Error('thêm nhà cung cấp: ' + p);
}
const noOverflow = (B) => B.ev('document.documentElement.scrollWidth <= window.innerWidth + 1');

module.exports = async ({ B, base, pw, step, shot, login }) => {
  await step('thêm nhà cung cấp mô phỏng', async () => { await addMock(B, base, pw); return 'ok'; });

  let profileId;
  let convId;
  await step('bệnh nhân liên kết và mở chế độ song song', async () => {
    await PA.mobile(B);
    await PA.login(B, base, '0909000202', { full_name: 'Nguyễn Văn Chat', dob: '1990-01-15', gender: 'male' });
    const me = await PA.api(B, 'GET', '/api/patient/me');
    profileId = me.data.profiles[0].id;
    linkPatient(profileId);
    await B.ev("localStorage.setItem('pa.ai.mode', JSON.stringify('split'))");
    await PA.open(B, base, 'ai');
    if (!(await B.waitFor("document.querySelector('.ai2-split-layout')", 15000))) throw new Error('không thấy bố cục song song');
    if (!(await B.waitFor("document.querySelector('.ai2-doc-section .ai2-doc-row')", 15000))) throw new Error('không thấy bác sĩ');
    if (!(await noOverflow(B))) throw new Error('tràn ngang trên điện thoại');
    await shot('ai-song-song-benh-nhan');
    return 'ok';
  });

  await step('bệnh nhân nhắn bác sĩ', async () => {
    await B.click('.ai2-doc-section .ai2-doc-row');
    if (!(await B.waitFor("document.querySelector('.ai2-doc-chat .ai2-doc-composer input')", 10000))) throw new Error('không mở được ô nhắn');
    await B.type('.ai2-doc-chat .ai2-doc-composer input', 'Chào bác sĩ, tôi cần tư vấn');
    await B.click('.ai2-doc-chat .ai2-doc-composer button[type=submit]');
    if (!(await B.waitFor("/Chào bác sĩ, tôi cần tư vấn/.test(document.querySelector('[data-ai=doctor-messages]')?.textContent || '')", 10000))) throw new Error('tin không hiện');
    const list = await PA.api(B, 'GET', `/api/patient/doctor-chat/conversations?profile_id=${profileId}`);
    convId = list.data.items?.[0]?.id;
    if (!convId) throw new Error('không lấy được hội thoại');
    return 'ok';
  });

  await step('bác sĩ thấy tin và trả lời', async () => {
    const c = client(base, { 'X-Clinic': 'PK001' });
    const li = await c.post('/api/auth/login?clinic=PK001', { username: 'bacsi_kv1', password: 'Demo@12345' });
    if (li.status !== 200) throw new Error('đăng nhập bác sĩ: ' + li.status);
    const detail = await c.get('/api/ai/doctor/conversations/' + convId);
    if (detail.status !== 200 || !/Chào bác sĩ, tôi cần tư vấn/.test(JSON.stringify(detail.data))) throw new Error('bác sĩ không thấy tin');
    const reply = await c.post('/api/ai/doctor/conversations/' + convId + '/messages', { body: 'Chào bạn, bác sĩ đã nhận được tin' });
    if (reply.status !== 200) throw new Error('không gửi được trả lời');
    return 'ok';
  });

  await step('bệnh nhân nhận phản hồi', async () => {
    await PA.open(B, base, 'ai');
    if (!(await B.waitFor("document.querySelector('.ai2-split-layout')", 15000))) throw new Error('không mở lại được app');
    await B.click('.ai2-doc-section .ai2-doc-row');
    if (!(await B.waitFor("/bác sĩ đã nhận được tin/.test(document.querySelector('[data-ai=doctor-messages]')?.textContent || '')", 15000))) throw new Error('bệnh nhân không thấy phản hồi');
    return 'ok';
  });

  await step('popup nhân viên mở được và không tràn ngang', async () => {
    await login('bacsi_kv1');
    await B.goto(base + '/quan-ly#doctor_chat');
    if (!(await B.waitFor("document.querySelector('.ai2-doc-row')", 15000))) throw new Error('không thấy cuộc trò chuyện');
    await B.click('.ai2-doc-row');
    if (!(await B.waitFor("/bác sĩ đã nhận được tin/.test(document.querySelector('[data-ai=doctor-messages]')?.textContent || '')", 10000))) throw new Error('hộp thư không có phản hồi');
    await shot('hop-thu-bac-si');
    await B.click('.ai2-fab');
    if (!(await B.waitFor("document.querySelector('.ai2-popup-shell [data-form=ai-chat]')", 10000))) throw new Error('không mở được popup');
    if (!(await noOverflow(B))) throw new Error('popup tràn ngang');
    await shot('popup-nhan-vien');
    return 'ok';
  });

  await step('trang AI có đủ ngôn ngữ, voice và hai chế độ', async () => {
    await B.goto(base + '/quan-ly#ai');
    if (!(await B.waitFor("document.querySelector('[data-page=ai] [data-form=ai-chat]')", 15000))) throw new Error('không mở được trang AI');
    const langs = await B.ev("document.querySelectorAll('.ai2-lang option').length");
    if (langs !== 6) throw new Error('không đủ 6 ngôn ngữ: ' + langs);
    if (!(await B.exists('.ai2-voice-btn'))) throw new Error('không có nút voice');
    await B.click('[data-page=ai] .ai2-mode-switch button:nth-child(2)');
    if (!(await B.waitFor("document.querySelector('[data-page=ai] .ai2-split-layout')", 10000))) throw new Error('không chuyển được sang song song');
    await B.click('[data-page=ai] .ai2-mode-switch button:nth-child(1)');
    if (!(await B.waitFor("document.querySelector('[data-page=ai] .ai2-gemini')", 10000))) throw new Error('không chuyển được sang toàn màn hình');
    await shot('ai-toan-man-hinh');
    return 'ok';
  });
};