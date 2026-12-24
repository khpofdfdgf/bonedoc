// Trợ lý AI cho bệnh nhân: mở màn hình, hỏi lịch của mình, thấy kết quả từ công cụ.
//   node scripts/ui-check.js --build --entries patient,index,platform --users none --flow scripts/ui-flows/aipat.js --out "$env:KIROCREW_SCRATCH\aipat"
const PA = require('./_lib/patient');

module.exports = async ({ B, base, pw, step, shot }) => {
  await step('thêm nhà cung cấp mô phỏng', async () => {
    const r = await B.loginPlatform(base, pw);
    if (!r.ok) throw new Error('đăng nhập sysadmin: ' + r.error);
    const headers = "{ 'Content-Type': 'application/json', 'X-Requested-With': 'clinic' }";
    const p = await B.ev(`fetch('/api/platform/ai/providers', { method: 'POST', headers: ${headers}, body: JSON.stringify({ provider: 'mock', label: 'Mock', api_key: '', model: 'mock' }) }).then(r => r.status)`);
    if (p !== 200) throw new Error('thêm nhà cung cấp: ' + p);
    return 'ok';
  });
  await step('bệnh nhân mở Trợ lý AI và hỏi lịch của mình', async () => {
    await PA.mobile(B);
    await PA.login(B, base, '0909000101', { full_name: 'Nguyễn Văn AI', dob: '1988-08-08', gender: 'male' });
    await B.goto(base + '/app#ai');
    if (!(await B.waitFor("document.querySelector('[data-screen=ai]')", 15000))) throw new Error('không mở được màn hình AI');
    await B.type('[data-screen=ai] form input', 'TOOL:my_appointments {}');
    await B.click('[data-screen=ai] form button[type=submit]');
    const ok = await B.waitFor("document.querySelectorAll('[data-ai=messages] .pa-card').length >= 2", 20000);
    if (!ok) throw new Error('không có câu trả lời');
    const t = await B.text('[data-screen=ai]');
    if (!/Kết quả công cụ/.test(t)) throw new Error('không thấy kết quả: ' + t.slice(0, 400));
    await shot('ai-benh-nhan');
    return 'ok';
  });
};