// Kịch bản kiểm giao diện fixture /ai-markdown-check.html.
// Chạy cùng Vite ở thư mục web, sau đó từ thư mục gốc:
//   node scripts/ui-check.js --base http://127.0.0.1:5173 --users none \
//     --flow scripts/ui-flows/ai-markdown-ui-check.js --out <thư-mục-kết-quả>
module.exports = async ({ B, base, step, shot, sleep }) => {
  await step('mở giao diện kiểm Markdown', async () => {
    await B.goto(base + '/ai-markdown-check.html');
    return B.waitFor("document.querySelectorAll('.ai2-md').length >= 2", 8000);
  });

  await step('đậm, nhạt, nghiêng, code, danh sách và link đúng', async () => {
    const result = await B.ev(`(() => {
      const root = document.querySelector('.ai2-msg.assistant .ai2-md');
      const strong = [...root.querySelectorAll('strong')].map((e) => e.textContent);
      const em = [...root.querySelectorAll('em')].map((e) => e.textContent);
      const del = root.querySelector('del');
      const code = root.querySelector('pre code')?.textContent || '';
      const inline = root.querySelector(':not(pre) > code')?.textContent || '';
      const hrefs = [...root.querySelectorAll('a')].map((a) => a.getAttribute('href'));
      return {
        strong,
        em,
        del: del?.textContent || '',
        delOpacity: del ? Number(getComputedStyle(del).opacity) : 1,
        code,
        inline,
        lists: root.querySelectorAll('ol > li, ul > li').length,
        hrefs,
        scriptTags: root.querySelectorAll('script').length,
        xss: window.__xss || 0,
        userMarkdown: document.querySelectorAll('.ai2-msg.user .ai2-md').length,
      };
    })()`);
    if (!result.strong.includes('Hạ sốt:') || !result.strong.includes('Giảm đau:')) throw new Error('thiếu đậm: ' + JSON.stringify(result));
    if (!result.em.some((x) => x.includes('Bác sĩ'))) throw new Error('thiếu nghiêng: ' + JSON.stringify(result));
    if (result.del !== 'Dòng nhạt' || !(result.delOpacity < 1)) throw new Error('thiếu nhạt: ' + JSON.stringify(result));
    if (result.inline !== 'paracetamol') throw new Error('sai inline code: ' + JSON.stringify(result));
    if (result.code !== '<script>window.__xss = 1</script>') throw new Error('sai code block: ' + JSON.stringify(result));
    if (result.lists < 4) throw new Error('thiếu danh sách: ' + JSON.stringify(result));
    if (!result.hrefs.includes('https://example.com/huong-dan')) throw new Error('mất link: ' + JSON.stringify(result));
    if (result.hrefs.some((x) => String(x).startsWith('javascript:'))) throw new Error('lọt link script: ' + JSON.stringify(result));
    if (result.scriptTags || result.xss) throw new Error('lọt HTML/script: ' + JSON.stringify(result));
    if (result.userMarkdown) throw new Error('tin nhắn người dùng bị render Markdown');
    return JSON.stringify(result);
  });

  await step('nội dung streaming cập nhật không vỡ', async () => {
    const before = await B.ev("document.querySelectorAll('.ai2-msg.assistant')[1].querySelector('.ai2-md').textContent");
    if (before !== '**đang gõ') throw new Error('dấu chưa đóng không giữ nguyên text: ' + before);
    await B.click('#finish-stream');
    await sleep(200);
    const after = await B.ev(`(() => {
      const box = document.querySelectorAll('.ai2-msg.assistant')[1].querySelector('.ai2-md');
      return { strong: box.querySelector('strong')?.textContent || '', em: box.querySelector('em')?.textContent || '' };
    })()`);
    if (after.strong !== 'đậm' || after.em !== 'nghiêng') throw new Error('streaming không cập nhật: ' + JSON.stringify(after));
    return JSON.stringify(after);
  });

  await shot('ai-markdown-check');
};