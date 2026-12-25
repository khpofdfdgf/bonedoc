// Trợ lý AI cho nhân viên: cấu hình nhà cung cấp mô phỏng, hỏi RAG, thấy nguồn và trang tri thức.
//   node scripts/ui-check.js --build --entries index,platform --users none --flow scripts/ui-flows/ai.js --out "$env:KIROCREW_SCRATCH\ai-flow"
module.exports = async ({ B, base, pw, step, shot, login }) => {
  await step('quản trị thêm nhà cung cấp mô phỏng và tri thức y khoa', async () => {
    const r = await B.loginPlatform(base, pw);
    if (!r.ok) throw new Error('đăng nhập sysadmin: ' + r.error);
    const headers = "{ 'Content-Type': 'application/json', 'X-Requested-With': 'clinic' }";
    const p = await B.ev(`fetch('/api/platform/ai/providers', { method: 'POST', headers: ${headers}, body: JSON.stringify({ provider: 'mock', label: 'Mock', api_key: '', model: 'mock' }) }).then(r => r.status)`);
    if (p !== 200) throw new Error('thêm nhà cung cấp: ' + p);
    const body = { scope: 'global', category: 'medical', audience: 'all', title: 'Sốt xuất huyết: dấu hiệu cần đi khám', body: 'Sốt xuất huyết có thể gây đau đầu, đau sau hốc mắt, buồn nôn, xuất huyết. Cần đi khám khi có dấu hiệu nặng.', source_name: 'Tài liệu thử' };
    const k = await B.ev(`fetch('/api/platform/ai/knowledge', { method: 'POST', headers: ${headers}, body: JSON.stringify(${JSON.stringify(body)}) }).then(r => r.status)`);
    if (k !== 200) throw new Error('thêm tri thức: ' + k);
    return 'ok';
  });
  await step('nhân viên mở Trợ lý AI, hỏi và thấy nguồn RAG', async () => {
    await login('chu_pk');
    await B.goto(base + '/quan-ly#ai');
    if (!(await B.waitFor("document.querySelector('[data-page=ai] [data-form=ai-chat]')", 15000))) throw new Error('không mở được trang AI');
    await B.type('[data-form=ai-chat] input[name=message]', 'TOOL:knowledge_search {"query":"sot xuat huyet dau dau"}');
    await B.click('[data-form=ai-chat] button[type=submit]');
    const ok = await B.waitFor("document.querySelectorAll('[data-ai=messages] .ai-msg').length >= 2", 20000);
    if (!ok) throw new Error('không có câu trả lời');
    const t = await B.text('[data-ai=messages]');
    if (!/Kết quả công cụ/.test(t) || !/Sốt xuất huyết/.test(t)) throw new Error('không thấy kết quả RAG: ' + t.slice(0, 400));
    await shot('ai-chat');
    return 'ok';
  });
  await step('tab Tri thức hiện tài liệu dùng chung', async () => {
    await B.click('[data-page=ai] .tabs button:nth-child(2)');
    const ok = await B.waitFor("document.querySelector('[data-page=ai] [data-card=ai-knowledge]')", 10000);
    if (!ok) throw new Error('không thấy bảng tri thức');
    const t = await B.text('[data-page=ai] [data-card=ai-knowledge]');
    if (!/Sốt xuất huyết/.test(t)) throw new Error('thiếu tri thức: ' + t.slice(0, 300));
    await shot('ai-tri-thuc');
    return 'ok';
  });
  await step('thêm tri thức qua biểu mẫu, form không lỗi currentTarget', async () => {
    await B.type('[data-form=ai-knowledge-add] input[name=title]', 'Tri thức phòng khám');
    await B.type('[data-form=ai-knowledge-add] textarea[name=body]', 'Nội dung tri thức của phòng khám đủ dài để thêm mới.');
    await B.click('[data-form=ai-knowledge-add] button[type=submit]');
    if (!(await B.waitFor("document.querySelector('#toast') && /Đã thêm tri thức/.test(document.querySelector('#toast').textContent)", 10000))) throw new Error('không thêm được tri thức');
    const t = await B.text('[data-page=ai] [data-card=ai-knowledge]');
    if (!/Tri thức phòng khám/.test(t)) throw new Error('tri thức mới không hiện');
    return 'ok';
  });
};