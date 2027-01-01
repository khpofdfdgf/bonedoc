// Kiểm thử phần render Markdown của câu trả lời AI. Không cần trình duyệt.
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const imp = (rel) => import(pathToFileURL(path.join(__dirname, '..', 'web', 'src', rel)).href);
const text = (value) => ({ type: 'text', text: value });

test('ai markdown: đậm, nghiêng, nhạt và kiểu lồng nhau', async () => {
  const { parseAiMarkdown } = await imp('ai/markdown.js');
  assert.deepEqual(parseAiMarkdown('**đậm** và *nghiêng* và ~~nhạt~~')[0].children, [
    { type: 'strong', children: [text('đậm')] },
    text(' và '),
    { type: 'em', children: [text('nghiêng')] },
    text(' và '),
    { type: 'del', children: [text('nhạt')] },
  ]);
  assert.deepEqual(parseAiMarkdown('**đậm *nghiêng***')[0].children, [
    { type: 'strong', children: [text('đậm '), { type: 'em', children: [text('nghiêng')] }] },
  ]);
  assert.deepEqual(parseAiMarkdown('*nghiêng **đậm***')[0].children, [
    { type: 'em', children: [text('nghiêng '), { type: 'strong', children: [text('đậm')] }] },
  ]);
  assert.deepEqual(parseAiMarkdown('***cả hai***')[0].children, [
    { type: 'strongEm', children: [text('cả hai')] },
  ]);
});

test('ai markdown: giữ code, danh sách lồng và link an toàn', async () => {
  const { parseAiMarkdown } = await imp('ai/markdown.js');
  const blocks = parseAiMarkdown([
    '1. **một**',
    '   - con',
    '   - `hai`',
    '2. tiếp',
    '',
    '```js',
    '<script>alert(1)</script>',
    '```',
    '',
    '[đi](https://example.com) [x](javascript:alert(1))',
  ].join('\n'));

  assert.equal(blocks[0].type, 'list');
  assert.equal(blocks[0].ordered, true);
  assert.equal(blocks[0].items.length, 2);
  assert.deepEqual(blocks[0].items[0][1], {
    type: 'list',
    ordered: false,
    start: 1,
    items: [
      [{ type: 'paragraph', children: [text('con')] }],
      [{ type: 'paragraph', children: [{ type: 'code', text: 'hai' }] }],
    ],
  });
  assert.deepEqual(blocks[1], { type: 'code', lang: 'js', text: '<script>alert(1)</script>' });
  assert.deepEqual(blocks[2].children[0], {
    type: 'link', href: 'https://example.com', children: [text('đi')],
  });
  assert.deepEqual(blocks[2].children[2], {
    type: 'link', href: null, children: [text('x')],
  });
});

test('ai markdown: HTML thô là text, dấu chưa đóng không làm vỡ streaming', async () => {
  const { parseAiMarkdown } = await imp('ai/markdown.js');
  assert.deepEqual(parseAiMarkdown('<img src=x onerror="alert(1)">')[0].children, [
    text('<img src=x onerror="alert(1)">'),
  ]);
  assert.deepEqual(parseAiMarkdown('**đậm')[0].children, [text('**đậm')]);
  assert.deepEqual(parseAiMarkdown('**đậm**')[0].children, [
    { type: 'strong', children: [text('đậm')] },
  ]);
  assert.deepEqual(parseAiMarkdown('```js\nconst x = 1;'), [
    { type: 'code', lang: 'js', text: 'const x = 1;' },
  ]);
});
