import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { AiChatSurface } from './AiChatSurface.jsx';

// Fixture giao diện cho AiMarkdown. Từ thư mục web chạy:
//   node node_modules/vite/bin/vite.js --host 127.0.0.1 --port 5173 --strictPort
// Từ thư mục gốc chạy:
//   node scripts/ui-check.js --base http://127.0.0.1:5173 --users none \
//     --flow scripts/ui-flows/ai-markdown-ui-check.js --out <thư-mục-kết-quả>
const answer = [
  '1. **Hạ sốt:** Khi người bệnh có biểu hiện sốt.',
  '   - Đau đầu, đau nửa đầu.',
  '   - Đau nhức cơ, xương khớp.',
  '2. **Giảm đau:** Dùng `paracetamol` đúng liều.',
  '',
  '**Lưu ý quan trọng:**',
  '*(Bác sĩ là người quyết định liều dùng phù hợp).*',
  '~~Dòng nhạt~~ và [liên kết](https://example.com/huong-dan).',
  '',
  '```js',
  '<script>window.__xss = 1</script>',
  '```',
  '',
  '<img src=x onerror="window.__xss = 2"> và [thử](javascript:window.__xss=3)',
].join('\n');

function Check() {
  const [partial, setPartial] = useState('**đang gõ');
  const messages = [
    { id: 'user', role: 'user', content: '**tin nhắn người dùng**' },
    { id: 'answer', role: 'assistant', content: answer },
    { id: 'stream', role: 'assistant', content: partial },
  ];
  return (
    <div style={{ height: '100vh', position: 'relative' }}>
      <button id="finish-stream" type="button" onClick={() => setPartial('**đậm** *nghiêng*')}>
        Hoàn tất
      </button>
      <AiChatSurface chat={{ messages, pending: [] }} title="Kiểm tra Markdown" />
    </div>
  );
}

createRoot(document.getElementById('root')).render(<Check />);