// core/md.js: Markdown an toàn (Đợt 9). Kiểm đúng cú pháp hay dùng và KHÔNG lọt HTML / liên kết nguy hiểm, kể cả chuỗi ngẫu nhiên.
const test = require('node:test');
const assert = require('node:assert');
const md = require('../core/md');

const TAGS = new Set(['p', 'h2', 'h3', 'h4', 'strong', 'em', 'code', 'pre', 'ul', 'ol', 'li', 'blockquote', 'table', 'thead', 'tbody', 'tr', 'th', 'td', 'div', 'a', 'img', 'hr', 'br']);
const ATTRS = new Set(['id', 'href', 'title', 'rel', 'src', 'alt', 'loading', 'decoding', 'class', 'start']);
// Mọi '<' trong kết quả phải là thẻ trong danh sách, thuộc tính trong danh sách, giá trị trong ngoặc kép không có " < >; href / src an toàn.
function assertSafe(html, src) {
  const tagRe = /<\/?([a-z0-9]+)((?:\s+[a-z-]+="[^"<>]*")*)\s*>/g;
  let m, count = 0;
  while ((m = tagRe.exec(html))) {
    count++;
    assert.ok(TAGS.has(m[1]), `thẻ lạ <${m[1]}> từ ${JSON.stringify(src).slice(0, 120)}`);
    for (const a of m[2].matchAll(/([a-z-]+)="([^"]*)"/g)) {
      assert.ok(ATTRS.has(a[1]), `thuộc tính lạ ${a[1]} từ ${JSON.stringify(src).slice(0, 120)}`);
      const v = a[2].replace(/&amp;/g, '&');
      if (a[1] === 'href') assert.ok(md.safeHref(v) === v, `href không an toàn ${v}`);
      if (a[1] === 'src') assert.ok(/^\/[A-Za-z0-9/_.-]+$/.test(v), `src không an toàn ${v}`);
    }
  }
  assert.equal((html.match(/</g) || []).length, count, `có '<' không phải thẻ hợp lệ: ${html.slice(0, 300)}`);
  // (chữ "onerror=" hay "javascript:" nằm trong NỘI DUNG đã thoát thì vô hại; thẻ và thuộc tính đã kiểm ở trên)
}

test('md: cú pháp hay dùng (tiêu đề + mục lục, đoạn, đậm, nghiêng, mã, danh sách lồng, trích dẫn, bảng, đường kẻ, xuống dòng)', () => {
  const src = [
    '# Đăng ký khám', '', 'Mở menu **Đăng ký khám**, chọn *bệnh nhân* rồi bấm `Lưu`.  ', 'Dòng sau xuống dòng cứng.', '',
    '## Các bước', '1. Tìm bệnh nhân', '2. Bấm **Đăng ký**', '   - chọn phòng', '   - chọn bác sĩ', '3. In phiếu', '',
    '### Lưu ý', '> **Lưu ý:** kiểm tra BHYT.', '> Dòng hai.', '', '| Ô | Ý nghĩa | Số |', '|---|:---:|---:|', '| Họ tên | bắt buộc | 1 |', '| SĐT | nên có | 2 |', '',
    '---', '', '```', '<script>x</script>', '```', '', '## Các bước', 'Trùng tiêu đề.',
  ].join('\n');
  const r = md.render(src);
  assertSafe(r.html, src);
  assert.match(r.html, /<h2 id="dang-ky-kham">Đăng ký khám<\/h2>/, '# hạ thành h2');
  assert.match(r.html, /<strong>Đăng ký khám<\/strong>/);
  assert.match(r.html, /<em>bệnh nhân<\/em>/);
  assert.match(r.html, /<code>Lưu<\/code>/);
  assert.match(r.html, /<br>/);
  assert.match(r.html, /<ol>\n<li>Tìm bệnh nhân<\/li>\n<li>Bấm <strong>Đăng ký<\/strong>\n<ul>\n<li>chọn phòng<\/li>\n<li>chọn bác sĩ<\/li>\n<\/ul><\/li>\n<li>In phiếu<\/li>\n<\/ol>/);
  assert.match(r.html, /<blockquote><p><strong>Lưu ý:<\/strong> kiểm tra BHYT.\nDòng hai.<\/p><\/blockquote>/);
  assert.match(r.html, /<div class="md-table"><table><thead><tr><th>Ô<\/th><th class="md-c">Ý nghĩa<\/th><th class="md-r">Số<\/th><\/tr><\/thead>/);
  assert.match(r.html, /<td class="md-r">2<\/td>/);
  assert.match(r.html, /<hr>/);
  assert.match(r.html, /<pre><code>&lt;script&gt;x&lt;\/script&gt;<\/code><\/pre>/);
  assert.deepEqual(r.toc.map((t) => [t.level, t.id]), [[2, 'dang-ky-kham'], [2, 'cac-buoc'], [3, 'luu-y'], [2, 'cac-buoc-2']]);
  assert.match(r.text, /Mở menu Đăng ký khám, chọn bệnh nhân rồi bấm Lưu\./);
  assert.doesNotMatch(r.text, /\*\*|`|\|/);
  const ol = md.render('3. ba\n4. bốn').html;
  assert.match(ol, /<ol start="3">/);
});

test('md: liên kết và ảnh: chỉ địa chỉ an toàn; ảnh qua imageOk; giới hạn số ảnh', () => {
  const r = md.render('[Bảng giá](/phan-mem/bang-gia) [web](https://bonedoc.vn/x?a=1&b=2 "Trang") [mail](mailto:hotro@bonedoc.vn) [gọi](tel:+84912345678) [mục](#cac-buoc) <https://vn.vn>');
  assertSafe(r.html, 'links');
  assert.match(r.html, /<a href="\/phan-mem\/bang-gia">Bảng giá<\/a>/);
  assert.match(r.html, /<a href="https:\/\/bonedoc.vn\/x\?a=1&amp;b=2" title="Trang" rel="noopener noreferrer">web<\/a>/);
  assert.match(r.html, /href="mailto:hotro@bonedoc.vn"/);
  assert.match(r.html, /href="tel:\+84912345678"/);
  assert.match(r.html, /href="#cac-buoc"/);
  assert.match(r.html, /<a href="https:\/\/vn.vn" rel="noopener noreferrer">https:\/\/vn.vn<\/a>/);
  // "\e" trong Markdown là chữ e thường -> /evil.com là đường dẫn cùng gốc (vô hại); "\\" là dấu \ thật -> /\evil.com (trình duyệt hiểu như //evil.com) bị chặn
  assert.match(md.render('[a](/\\evil.com)').html, /<a href="\/evil.com">a<\/a>/);
  for (const bad of ['javascript:alert(1)', 'JaVaScRiPt:alert(1)', 'data:text/html;base64,PHNjcmlwdD4=', '//evil.com/x', '/\\\\evil.com', 'vbscript:x', 'mailto:a@b.vn?subject=Khuyen-mai', 'file:///etc/passwd', 'java\tscript:alert(1)']) {
    const h = md.render(`[bấm](${bad})`).html;
    assertSafe(h, bad);
    assert.doesNotMatch(h, /<a /, 'không thành liên kết: ' + bad);
    assert.match(h, /bấm/);
  }
  const img = md.render('![Màn hình đăng ký](/huong-dan/img/dang-ky.png) ![ngoài](https://evil.com/a.png) ![x](/a/../b.png)');
  assertSafe(img.html, 'img');
  assert.match(img.html, /<img src="\/huong-dan\/img\/dang-ky.png" alt="Màn hình đăng ký" loading="lazy" decoding="async">/);
  assert.equal((img.html.match(/<img/g) || []).length, 1, 'ảnh ngoài / có .. không hiện');
  assert.match(img.html, /ngoài/);
  const custom = md.render('![a](x.png) ![b](y.png) ![c](z.png)', { imageOk: (s) => (/^[a-z]\.png$/.test(s) ? '/huong-dan/img/' + s : false), maxImages: 2 });
  assert.equal((custom.html.match(/<img/g) || []).length, 2, 'tối đa 2 ảnh');
  assert.match(custom.html, /src="\/huong-dan\/img\/x.png"/);
});

test('md: chặn HTML thô và chèn thuộc tính', () => {
  const cases = [
    '<script>alert(1)</script>', '<img src=x onerror=alert(1)>', '"><svg onload=alert(1)>', "<a href='javascript:alert(1)'>x</a>",
    '[x](/ok" onmouseover="alert(1))', '[x](/ok"onmouseover=alert(1))', '![x](/a.png" onerror="alert(1))', '**<b>đậm</b>**', '`<i>`',
    '# <img src=x onerror=1>', '| <b> | c |\n|---|---|\n| <script> | x |', '> <iframe src=//evil>', '- <style>*{}</style>', '[<img src=x onerror=1>](/a)',
    '[a](/b "t\\"><script>")', '<https://a.vn/"onmouseover="x>', '<javascript:alert(1)>', '&lt;script&gt;', '\\<script>', '***x***', '_a_ __b__ ___c___',
  ];
  for (const c of cases) {
    const r = md.render(c);
    assertSafe(r.html, c);
    assert.doesNotMatch(r.html, /<(script|img src=x|svg|iframe|style|i>|b>)/i, c);
  }
  assert.match(md.render('&lt;b&gt;').html, /&amp;lt;b&amp;gt;/, 'thực thể có sẵn cũng được thoát');
  assert.match(md.render('tên_biến_ok và *nghiêng*').html, /tên_biến_ok và <em>nghiêng<\/em>/, 'snake_case không thành nghiêng');
  assert.match(md.render('\\*không nghiêng\\*').html, /\*không nghiêng\*/);
});

test('md: chuỗi ngẫu nhiên luôn an toàn; chuỗi xấu dài không làm chậm', () => {
  const alphabet = ['<', '>', '"', "'", '&', '[', ']', '(', ')', '!', '*', '_', '`', '#', '|', '-', ':', '/', '\\', ' ', '\n', 'a', 'b', 'đ', '1', '.', 'javascript:', 'https://x.vn', 'on', '=', '>'];
  let seed = 12345;
  const rnd = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
  for (let k = 0; k < 1500; k++) {
    let s = '';
    const len = 1 + rnd(80);
    for (let j = 0; j < len; j++) s += alphabet[rnd(alphabet.length)];
    assertSafe(md.render(s).html, s);
  }
  for (const ch of ['*', '[', '`', '_', '<', '![', '[a](', '**a', '|', '> ', '- ']) {
    const t0 = Date.now();
    const r = md.render(ch.repeat(Math.floor(200000 / ch.length)));
    assert.ok(Date.now() - t0 < 3000, `chậm với "${ch}": ${Date.now() - t0} ms`);
    assertSafe(r.html.slice(0, 5000).replace(/<[^>]*$/, ''), ch);
  }
});

test('md: tiêu đề nhiều dấu cách ở cuối không làm treo (A-1), dấu # đóng vẫn cắt đúng', () => {
  for (const src of ['# a' + ' '.repeat(190000) + 'x', '## b' + ' '.repeat(190000), '# ' + '# '.repeat(90000) + 'x']) {
    const t0 = Date.now();
    md.render(src);
    assert.ok(Date.now() - t0 < 300, `chậm: ${Date.now() - t0} ms`);
  }
  const h = (s) => md.render(s).html.replace(/ id="[^"]*"/, '');
  assert.equal(h('## Tiêu đề ##'), '<h2>Tiêu đề</h2>');
  assert.equal(h('# a #b'), '<h2>a #b</h2>');
  assert.equal(h('# a #'), '<h2>a</h2>');
  assert.equal(h('### C#'), '<h3>C#</h3>');
  assert.equal(h('#    x   '), '<h2>x</h2>');
});

test('md: slugify, excerpt', () => {
  assert.equal(md.slugify('Đặt lịch khám – nhanh!'), 'dat-lich-kham-nhanh');
  assert.equal(md.slugify('  Điều trị   răng hàm mặt  '), 'dieu-tri-rang-ham-mat');
  assert.equal(md.slugify('Ưu đãi 50% THÁNG 12'), 'uu-dai-50-thang-12');
  assert.equal(md.slugify('!!!'), '');
  assert.ok(md.slugify('a'.repeat(200)).length <= 80);
  assert.equal(md.excerpt('ngắn'), 'ngắn');
  const e = md.excerpt('Phần mềm quản lý phòng khám '.repeat(20), 60);
  assert.ok(e.length <= 60 && e.endsWith('…'), e);
});
