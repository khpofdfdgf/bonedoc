'use strict';
// Markdown an toàn, không thư viện (Đợt 9). Dùng chung: hướng dẫn sử dụng (docs/guide), bài viết trang phần mềm, tin phòng khám.
//   const md = require('./md');
//   const { html, toc, text } = md.render(src, { imageOk, idPrefix, maxImages });
//     html: HTML đã thoát, dùng thẳng được trong trang; toc: [{ level: 2|3, id, text }]; text: chữ thuần (tìm kiếm, mô tả)
//   md.slugify('Đặt lịch khám') -> 'dat-lich-kham'      md.excerpt(text, 160) -> đoạn đầu, cắt ở ranh giới từ
//
// Hỗ trợ: # .. #### (# trong nội dung hạ thành <h2>, vì trang đã có <h1>), đoạn, xuống dòng cứng (2 dấu cách hoặc \ cuối dòng),
//   **đậm**, *nghiêng* / _nghiêng_, `mã`, khối ``` mã ```, danh sách - * + và 1. (lồng bằng thụt đầu dòng), > trích dẫn,
//   bảng | a | b | có dòng |---|:--:|---:|, đường kẻ ---, [chữ](địa chỉ "tiêu đề"), ![mô tả](ảnh), <https://...>.
// An toàn:
//   - KHÔNG nhận HTML thô: mọi < > & " ' đều được thoát.
//   - Liên kết chỉ https:, http:, mailto: (không có ?), tel:, đường dẫn /... (không //), #...; còn lại chỉ hiện chữ.
//   - Ảnh chỉ khi opts.imageOk(src) trả true (hoặc trả địa chỉ thay thế); mặc định chỉ đường dẫn /... cùng gốc. Quá maxImages thì hiện mô tả.
//   - Không dùng thuộc tính style (CSP): căn lề cột bảng bằng lớp md-c / md-r.
const MAX_SRC = 200000;
const MAX_DEPTH = 6;
const SCAN = 2000;   // tìm dấu đóng (**, ], ...) tối đa chừng này ký tự: chuỗi xấu không làm chậm máy chủ

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ESC[c]);
const WORD = /[A-Za-z0-9\u00C0-\u024F\u1E00-\u1EFF]/;

function slugify(s, max = 80) {
  return String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[đĐ]/g, 'd').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, max).replace(/-+$/g, '');
}

function excerpt(text, n = 160) {
  const t = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (t.length <= n) return t;
  const cut = t.slice(0, n - 1), sp = cut.lastIndexOf(' ');
  return (sp > n * 0.6 ? cut.slice(0, sp) : cut).replace(/[\s,.;:]+$/, '') + '…';
}

// Địa chỉ liên kết được phép, hoặc null.
function safeHref(raw) {
  const s = String(raw ?? '').trim();
  if (!s || s.length > 2000 || /[\s\u0000-\u001f\u007f<>"'`\\]/.test(s)) return null;
  if (/^https?:\/\/[^/?#\s]+/i.test(s)) return s;
  if (/^mailto:[^?@\s]+@[^?@\s]+$/i.test(s)) return s;
  if (/^tel:\+?[0-9.()-]{3,20}$/i.test(s)) return s;
  if (/^\/(?![/\\])/.test(s)) return s;
  if (/^#[A-Za-z0-9_-]*$/.test(s)) return s;
  return null;
}
const defaultImageOk = (src) => /^\/[A-Za-z0-9/_.-]{1,300}$/.test(src) && !src.includes('..') && !src.startsWith('//');

// Cặp [ ] của cả chuỗi trong MỘT lượt (bỏ qua ký tự sau \): pair[i] = vị trí ] khớp với [ ở i, hoặc -1.
// Tính một lần cho mỗi đoạn: chuỗi xấu kiểu "![![![..." không làm mỗi [ phải quét lại cả chuỗi.
function bracketPairs(s) {
  const pair = new Int32Array(s.length).fill(-1), stack = [];
  for (let k = 0; k < s.length; k++) {
    const ch = s[k];
    if (ch === '\\') { k++; continue; }
    if (ch === '[') stack.push(k);
    else if (ch === ']' && stack.length) pair[stack.pop()] = k;
  }
  return pair;
}

// [nhãn](đích "tiêu đề") bắt đầu ở s[i] === '['. Trả { label, href, title, end } hoặc null.
function linkAt(s, i, pairOf) {
  const j = pairOf(i);
  if (j < 0 || s[j + 1] !== '(') return null;
  let k = j + 2, pd = 0;
  while (s[k] === ' ') k++;
  const ds = k;
  for (; k < s.length && k < j + 2 + 500; k++) {
    const ch = s[k];
    if (ch === '\\') { k++; continue; }
    if (ch === '(') pd++;
    else if (ch === ')') { if (pd === 0) break; pd--; }
    else if (ch === ' ' || ch === '\n') break;
  }
  const dest = s.slice(ds, k);
  let title = '';
  while (s[k] === ' ') k++;
  if (s[k] === '"') { const e = s.indexOf('"', k + 1); if (e < 0 || e - k > 300) return null; title = s.slice(k + 1, e); k = e + 1; while (s[k] === ' ') k++; }
  if (s[k] !== ')') return null;
  return { label: s.slice(i + 1, j), href: dest.replace(/\\(.)/g, '$1'), title, end: k + 1 };
}

// Dấu đóng của ** / * / __ / _ từ vị trí from, hoặc -1.
function findClose(s, from, d) {
  const c = d[0], stop = Math.min(s.length, from + SCAN);
  for (let k = s.indexOf(d, from + 1); k > -1 && k < stop; k = s.indexOf(d, k + 1)) {
    if (/\s/.test(s[k - 1])) continue;
    if (d.length === 1 && (s[k + 1] === c || s[k - 1] === c)) continue;
    if (c === '_' && k + d.length < s.length && WORD.test(s[k + d.length])) continue;
    if ((s.slice(from, k).match(/`/g) || []).length % 2) continue;   // không cắt ngang `mã`
    return k;
  }
  return -1;
}

function inline(src, ctx, depth) {
  const s = String(src);
  let html = '', text = '', i = 0;
  const n = s.length, noClose = {};
  let pairs = null;
  const pairOf = (k) => (pairs ??= bracketPairs(s))[k];
  const push = (h, t) => { html += h; text += t; };
  while (i < n) {
    const c = s[i];
    if (c === '\u0000') { push('<br>\n', ' '); i++; continue; }   // xuống dòng cứng (đặt bởi paragraph)
    if (c === '\\' && i + 1 < n && /[!-/:-@[-`{-~]/.test(s[i + 1])) { push(esc(s[i + 1]), s[i + 1]); i += 2; continue; }
    if (c === '`') {
      let j = i; while (j < n && s[j] === '`') j++;
      const tick = s.slice(i, j), end = s.indexOf(tick, j);
      if (end > -1 && end - j < SCAN * 5) {
        let code = s.slice(j, end).replace(/\n/g, ' ');
        if (/^ .* $/.test(code) && code.trim()) code = code.slice(1, -1);
        push(`<code>${esc(code)}</code>`, code); i = end + tick.length; continue;
      }
      push(esc(tick), tick); i = j; continue;
    }
    if (c === '!' && s[i + 1] === '[') {
      const r = linkAt(s, i + 1, pairOf);
      if (r) {
        const alt = r.label.replace(/[\\`*_[\]]/g, '').replace(/\s+/g, ' ').trim();
        const ok = ctx.imageOk(r.href);
        const src2 = typeof ok === 'string' ? ok : ok ? r.href : null;
        if (src2 && ctx.st.images < ctx.maxImages) {
          ctx.st.images++;
          push(`<img src="${esc(src2)}" alt="${esc(alt)}"${r.title ? ` title="${esc(r.title)}"` : ''} loading="lazy" decoding="async">`, alt);
        } else push(esc(alt), alt);
        i = r.end; continue;
      }
    }
    if (c === '[' && !ctx.inLink) {
      const r = linkAt(s, i, pairOf);
      if (r) {
        const href = safeHref(r.href), inner = inline(r.label, { ...ctx, inLink: true }, depth + 1);
        if (href) push(`<a href="${esc(href)}"${r.title ? ` title="${esc(r.title)}"` : ''}${/^https?:/i.test(href) ? ' rel="noopener noreferrer"' : ''}>${inner.html}</a>`, inner.text);
        else push(inner.html, inner.text);
        i = r.end; continue;
      }
    }
    if (c === '<') {
      const m = /^<(https?:\/\/[^\s<>]{1,2000})>/i.exec(s.slice(i, i + 2010));
      if (m && safeHref(m[1]) && !ctx.inLink) { push(`<a href="${esc(m[1])}" rel="noopener noreferrer">${esc(m[1])}</a>`, m[1]); i += m[0].length; continue; }
    }
    if (c === '*' || c === '_') {
      const d = s[i + 1] === c ? c + c : c;
      const leftWord = c === '_' && i > 0 && WORD.test(s[i - 1]);   // snake_case: không phải nghiêng
      const start = i + d.length;
      if (!leftWord && depth < MAX_DEPTH && !noClose[d] && start < n && !/\s/.test(s[start])) {
        const end = findClose(s, start, d);
        if (end > start) {
          const inner = inline(s.slice(start, end), ctx, depth + 1);
          push(d.length === 2 ? `<strong>${inner.html}</strong>` : `<em>${inner.html}</em>`, inner.text);
          i = end + d.length; continue;
        }
        noClose[d] = true;
      }
      push(esc(d), d); i += d.length; continue;
    }
    let j = i + 1;
    while (j < n && !'\u0000\\`![<*_'.includes(s[j])) j++;
    const t = s.slice(i, j); push(esc(t), t); i = j;
  }
  return { html, text };
}

const LIST_RE = /^(\s*)([-*+]|\d{1,9}[.)])\s+(.*)$/;
const TABLE_SEP = /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?\s*$/;
const FENCE = /^\s{0,3}(`{3,}|~{3,})\s*([\w-]{0,30})\s*$/;
// Một nhóm bắt cả phần còn lại của dòng (tuyến tính). Dấu # đóng (sau dấu cách) cắt ở headingText, không cắt trong biểu thức:
// mẫu cũ (.*?)\s*#*\s*$ chạy thời gian lập phương với dòng có nhiều dấu cách ở cuối (rà soát Đợt 9, A-1).
const HEADING = /^\s{0,3}(#{1,6})\s+([^\n]*)$/;
const headingText = (s) => s.trimEnd().replace(/(^|\s)#+$/, '$1').trimEnd();
const HR = /^\s{0,3}([-*_])(\s*\1){2,}\s*$/;
const QUOTE = /^\s{0,3}>/;
const indentOf = (l) => l.length - l.trimStart().length;
const startsBlock = (l, next) => FENCE.test(l) || HEADING.test(l) || HR.test(l) || QUOTE.test(l) || (l.includes('|') && next !== undefined && TABLE_SEP.test(next));

function paragraph(lines, ctx) {
  // Dòng kết thúc bằng 2 dấu cách hoặc \ -> xuống dòng cứng (ký tự \u0000 nội bộ); còn lại nối bằng \n (trình duyệt hiện như dấu cách).
  const joined = lines.map((l, k) => {
    const t = l.trim();
    if (k === lines.length - 1) return t;
    if (/ {2,}$/.test(l)) return t + '\u0000';
    if (/\\$/.test(t) && !/\\\\$/.test(t)) return t.slice(0, -1) + '\u0000';
    return t + '\n';
  }).join('');
  return inline(joined, ctx, 0);
}

function splitRow(line) {
  let s = line.trim();
  if (s.startsWith('|')) s = s.slice(1);
  if (s.endsWith('|') && !s.endsWith('\\|')) s = s.slice(0, -1);
  const out = []; let cur = '', tick = false;
  for (let k = 0; k < s.length; k++) {
    const ch = s[k];
    if (ch === '\\' && s[k + 1] === '|') { cur += '|'; k++; continue; }
    if (ch === '`') tick = !tick;
    if (ch === '|' && !tick) { out.push(cur.trim()); cur = ''; continue; }
    cur += ch;
  }
  out.push(cur.trim());
  return out.slice(0, 20);
}

function table(lines, start, ctx) {
  const head = splitRow(lines[start]);
  const al = splitRow(lines[start + 1]).map((c) => (/^:-+:$/.test(c) ? ' class="md-c"' : /^-+:$/.test(c) ? ' class="md-r"' : ''));
  let i = start + 2;
  const rows = [];
  while (i < lines.length && lines[i].trim() && lines[i].includes('|') && rows.length < 500) rows.push(splitRow(lines[i++]));
  const txt = [];
  const cell = (tag, v, k) => { const r = inline(v ?? '', ctx, 0); txt.push(r.text); return `<${tag}${al[k] || ''}>${r.html}</${tag}>`; };
  const thead = `<tr>${head.map((v, k) => cell('th', v, k)).join('')}</tr>`;
  const tbody = rows.map((r) => `<tr>${head.map((_, k) => cell('td', r[k], k)).join('')}</tr>`).join('\n');
  return { html: `<div class="md-table"><table><thead>${thead}</thead>${rows.length ? `<tbody>\n${tbody}\n</tbody>` : ''}</table></div>`, text: txt.join(' '), next: i };
}

function list(lines, start, ctx, depth) {
  const first = LIST_RE.exec(lines[start]);
  const base = first[1].length, ordered = /\d/.test(first[2]);
  const items = [];
  let i = start;
  while (i < lines.length) {
    const line = lines[i], m = LIST_RE.exec(line);
    if (m && m[1].length === base && /\d/.test(m[2]) === ordered) { items.push([m[3]]); i++; continue; }
    if (m && m[1].length < base) break;
    if (!line.trim()) {
      const nx = lines[i + 1];
      const goOn = nx !== undefined && nx.trim() && (indentOf(nx) > base || (LIST_RE.test(nx) && LIST_RE.exec(nx)[1].length === base && /\d/.test(LIST_RE.exec(nx)[2]) === ordered));
      if (!goOn) break;
      items[items.length - 1].push(''); i++; continue;
    }
    if (indentOf(line) > base) { items[items.length - 1].push(line.slice(Math.min(indentOf(line), base + (ordered ? 3 : 2)))); i++; continue; }
    if (m || startsBlock(line, lines[i + 1])) break;
    items[items.length - 1].push(line.trim()); i++;   // dòng nối tiếp không thụt (lazy)
  }
  const txt = [];
  const lis = items.map((it) => {
    const r = depth < MAX_DEPTH ? blocks(it, ctx, depth + 1) : inline(it.join(' '), ctx, 0);
    txt.push(r.text);
    let h = r.html;
    if (!it.includes('')) h = h.replace(/^<p>([\s\S]*?)<\/p>/, '$1');   // danh sách gọn: không bọc <p>
    return `<li>${h}</li>`;
  });
  const startNum = ordered ? parseInt(first[2], 10) : 1;
  const open = ordered ? (startNum !== 1 ? `<ol start="${startNum}">` : '<ol>') : '<ul>';
  return { html: `${open}\n${lis.join('\n')}\n${ordered ? '</ol>' : '</ul>'}`, text: txt.join('\n'), next: i };
}

function blocks(lines, ctx, depth) {
  const out = [], text = [], para = [];
  const flush = () => { if (!para.length) return; const r = paragraph(para, ctx); out.push(`<p>${r.html}</p>`); text.push(r.text); para.length = 0; };
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) { flush(); i++; continue; }
    let m;
    if ((m = FENCE.exec(line))) {
      flush();
      const fence = m[1], buf = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith(fence)) buf.push(lines[i++]);
      i++;
      out.push(`<pre><code${m[2] ? ` class="lang-${esc(m[2])}"` : ''}>${esc(buf.join('\n'))}</code></pre>`); text.push(buf.join('\n'));
      continue;
    }
    if ((m = HEADING.exec(line))) {
      flush();
      const lv = Math.min(Math.max(m[1].length, 2), 4), r = inline(headingText(m[2]), ctx, 0);
      const baseId = ctx.idPrefix + (slugify(r.text, 60) || 'muc');
      let id = baseId, k = 2;
      while (ctx.st.ids.has(id)) id = `${baseId}-${k++}`;
      ctx.st.ids.add(id);
      out.push(`<h${lv} id="${esc(id)}">${r.html}</h${lv}>`); text.push(r.text);
      if (lv <= 3 && depth === 0) ctx.st.toc.push({ level: lv, id, text: r.text });
      i++; continue;
    }
    if (HR.test(line)) { flush(); out.push('<hr>'); i++; continue; }
    if (QUOTE.test(line)) {
      flush();
      const buf = [];
      while (i < lines.length && QUOTE.test(lines[i])) buf.push(lines[i++].replace(/^\s{0,3}> ?/, ''));
      const r = depth < MAX_DEPTH ? blocks(buf, ctx, depth + 1) : paragraph(buf, ctx);
      out.push(`<blockquote>${r.html}</blockquote>`); text.push(r.text);
      continue;
    }
    if (LIST_RE.test(line)) { flush(); const r = list(lines, i, ctx, depth); out.push(r.html); text.push(r.text); i = r.next; continue; }
    if (line.includes('|') && i + 1 < lines.length && TABLE_SEP.test(lines[i + 1])) { flush(); const r = table(lines, i, ctx); out.push(r.html); text.push(r.text); i = r.next; continue; }
    para.push(line); i++;
  }
  flush();
  return { html: out.join('\n'), text: text.join('\n') };
}

function render(src, opts = {}) {
  let s = String(src ?? '');
  if (s.length > MAX_SRC) s = s.slice(0, MAX_SRC);
  s = s.replace(/\r\n?/g, '\n').replace(/\t/g, '    ').replace(/[\u0000\u2028\u2029]/g, ' ');
  const ctx = { imageOk: typeof opts.imageOk === 'function' ? opts.imageOk : defaultImageOk, idPrefix: String(opts.idPrefix || '').replace(/[^a-z0-9-]/g, ''),
    maxImages: Number.isInteger(opts.maxImages) ? opts.maxImages : 20, inLink: false, st: { images: 0, ids: new Set(), toc: [] } };
  const r = blocks(s.split('\n'), ctx, 0);
  return { html: r.html, toc: ctx.st.toc, text: r.text.replace(/\s+/g, ' ').trim() };
}

module.exports = { render, slugify, excerpt, safeHref, esc };
