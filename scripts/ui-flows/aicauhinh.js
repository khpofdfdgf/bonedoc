// Kịch bản /platform > AI & RAG: thêm nhà cung cấp bằng biểu mẫu, lưu cài đặt, thêm tri thức, tạo token MCP.
//   node scripts/ui-check.js --build --entries index,platform --users none --flow scripts/ui-flows/aicauhinh.js --out "$env:KIROCREW_SCRATCH\aicauhinh"
module.exports = async ({ B, base, pw, step, shot }) => {
  await step('mở AI & RAG, thêm nhà cung cấp mô phỏng bằng biểu mẫu', async () => {
    const r = await B.loginPlatform(base, pw);
    if (!r.ok) throw new Error('đăng nhập sysadmin: ' + r.error);
    await B.goto(base + '/platform#ai');
    if (!(await B.waitFor("document.querySelector('#ai-tab [data-card=ai-providers]')", 15000))) throw new Error('không mở được trang AI & RAG');
    await B.select('[data-form=ai-provider] select[name=provider]', 'mock');
    await B.type('[data-form=ai-provider] input[name=label]', 'Mock UI');
    await B.click('[data-form=ai-provider] button[type=submit]');
    if (!(await B.waitFor("document.querySelector('#toast') && /Đã thêm nhà cung cấp/.test(document.querySelector('#toast').textContent)", 10000))) throw new Error('không thêm được nhà cung cấp');
    await shot('ai-nha-cung-cap');
    return 'ok';
  });
  await step('lưu cài đặt AI', async () => {
    await B.click('[data-form=ai-settings] button[type=submit]');
    if (!(await B.waitFor("document.querySelector('#toast') && /Đã lưu cài đặt AI/.test(document.querySelector('#toast').textContent)", 10000))) throw new Error('không lưu được cài đặt');
    return 'ok';
  });
  await step('thêm tri thức dùng chung bằng biểu mẫu', async () => {
    await B.type('[data-form=ai-knowledge-add] input[name=title]', 'Tri thức thử');
    await B.type('[data-form=ai-knowledge-add] textarea[name=body]', 'Nội dung tri thức đủ dài để kiểm tra thêm mới.');
    await B.click('[data-form=ai-knowledge-add] button[type=submit]');
    if (!(await B.waitFor("document.querySelector('#toast') && /Đã thêm tri thức dùng chung/.test(document.querySelector('#toast').textContent)", 10000))) throw new Error('không thêm được tri thức');
    const t = await B.text('#ai-tab [data-card=ai-knowledge]');
    if (!/Tri thức thử/.test(t)) throw new Error('tri thức không hiện trong bảng');
    await shot('ai-tri-thuc-chung');
    return 'ok';
  });
  await step('tạo token MCP, token chỉ hiện một lần', async () => {
    await B.type('[data-form=ai-mcp-token] input[name=label]', 'Token thử');
    await B.click('[data-form=ai-mcp-token] button[type=submit]');
    if (!(await B.waitFor("document.querySelector('[data-card=ai-mcp] .secret-box')", 10000))) throw new Error('không tạo được token');
    return 'ok';
  });
};