// Bộ đọc Markdown nhỏ cho câu trả lời AI. Không chuyển HTML thô: phần hiển thị
// chỉ nhận cây phần tử do tệp này tạo ra, nên thẻ/script trong câu trả lời là text.

const ESCAPABLE = /^[\\`*_[\]{}()#+\-.!~>]$/;
const isSpace = (ch) => /\s/.test(ch || '');
const isWord = (ch) => /[\p{L}\p{N}]/u.test(ch || '');

function pushText(nodes, text) {
  if (!text) return;
  const last = nodes[nodes.length - 1];
  if (last?.type === 'text') last.text += text;
  else nodes.push({ type: 'text', text });
}

function runAt(src, i, ch) {
  let n = 0;
  while (src[i + n] === ch) n += 1;
  return n;
}

function backtickClose(src, from, size) {
  let i = from;
  while (i < src.length) {
    if (src[i] !== '`') { i += 1; continue; }
    const n = runAt(src, i, '`');
    if (n === size) return i;
    i += n;
  }
  return -1;
}

function safeLink(raw) {
  const url = String(raw ?? '').trim();
  if (!url || /[\u0000-\u001f\u007f]/.test(url)) return null;
  const compact = url.replace(/\s+/g, '');
  if (/^(?:javascript|data|vbscript):/i.test(compact)) return null;
  if (/^[a-z][a-z0-9+.-]*:/i.test(url)) return /^(?:https?|mailto|tel):/i.test(url) ? url : null;
  return url;
}

// Đọc [nhãn](địa-chỉ) hoặc ![alt](địa-chỉ). Chỉ trả về khi đóng đủ ngoặc.
function readLink(src, at, image = false) {
  const open = image ? at + 1 : at;
  if (src[open] !== '[') return null;
  let depth = 1;
  let close = open + 1;
  for (; close < src.length; close += 1) {
    if (src[close] === '\\') { close += 1; continue; }
    if (src[close] === '[') depth += 1;
    if (src[close] === ']') depth -= 1;
    if (depth === 0) break;
  }
  if (close >= src.length || src[close + 1] !== '(') return null;
  let parens = 1;
  let end = close + 2;
  for (; end < src.length; end += 1) {
    if (src[end] === '\\') { end += 1; continue; }
    if (src[end] === '(') parens += 1;
    if (src[end] === ')') parens -= 1;
    if (parens === 0) break;
  }
  if (end >= src.length) return null;
  const label = src.slice(open + 1, close);
  const inside = src.slice(close + 2, end).trim();
  const target = inside.startsWith('<')
    ? (inside.match(/^<([^>]*)>/)?.[1] || '')
    : (inside.match(/^(\S+)/)?.[1] || '');
  const href = safeLink(target);
  return {
    image,
    href,
    label,
    end: end + 1,
    node: image
      ? { type: 'text', text: label }
      : { type: 'link', href, children: parseInline(label) },
  };
}

function delimiterAt(src, i) {
  const ch = src[i];
  if (ch !== '*' && ch !== '_' && ch !== '~') return null;
  const run = runAt(src, i, ch);
  if (ch === '~' && run < 2) return null;
  const size = ch === '~' ? 2 : Math.min(run, 3);
  const next = src[i + size] || '';
  if (!next || isSpace(next)) return null;
  if (ch === '_' && isWord(src[i - 1]) && isWord(next)) return null;
  return { marker: ch.repeat(size), size, ch };
}

function findClosing(src, marker, from) {
  const ch = marker[0];
  const size = marker.length;
  let i = from;
  while (i < src.length) {
    if (src[i] === '\\') { i += 2; continue; }
    if (src[i] === '`') {
      const n = runAt(src, i, '`');
      const close = backtickClose(src, i + n, n);
      i = close < 0 ? i + n : close + n;
      continue;
    }
    if (src[i] === '!' && src[i + 1] === '[') {
      const link = readLink(src, i, true);
      if (link) { i = link.end; continue; }
    }
    if (src[i] === '[') {
      const link = readLink(src, i);
      if (link) { i = link.end; continue; }
    }
    if (src[i] !== ch) { i += 1; continue; }
    const run = runAt(src, i, ch);
    if (run < size) {
      // Dấu nhỏ hơn có thể là phần mở của kiểu lồng bên trong.
      const nested = ch.repeat(Math.min(run, 3));
      const close = findClosing(src, nested, i + nested.length);
      if (close >= 0) { i = close + nested.length; continue; }
      i += run;
      continue;
    }
    // Dấu lồng nhau: *nghiêng **đậm*** hoặc **đậm *nghiêng***.
    const nestedSize = Math.min(run, 3);
    if (run > size && size < 3 && nestedSize > size) {
      const nested = ch.repeat(nestedSize);
      const close = findClosing(src, nested, i + nestedSize);
      if (close >= 0) { i = close + nestedSize; continue; }
    }
    const prev = src[i - 1] || '';
    if (!prev || isSpace(prev)) { i += run; continue; }
    if (run === size) {
      if (ch === '_' && isWord(prev) && isWord(src[i + run])) { i += run; continue; }
      return i;
    }
    return i;
  }
  return -1;
}

export function parseInline(src) {
  const nodes = [];
  let text = '';
  const flush = () => { pushText(nodes, text); text = ''; };
  let i = 0;
  while (i < src.length) {
    const ch = src[i];
    if (ch === '\\' && ESCAPABLE.test(src[i + 1] || '')) {
      text += src[i + 1];
      i += 2;
      continue;
    }
    if (ch === '\n') { flush(); nodes.push({ type: 'br' }); i += 1; continue; }
    if (ch === '`') {
      const n = runAt(src, i, '`');
      const close = backtickClose(src, i + n, n);
      if (close >= 0) {
        let code = src.slice(i + n, close).replace(/\n/g, ' ');
        if (code.startsWith(' ') && code.endsWith(' ') && code.trim()) code = code.slice(1, -1);
        flush();
        nodes.push({ type: 'code', text: code });
        i = close + n;
        continue;
      }
      text += src.slice(i, i + n);
      i += n;
      continue;
    }
    if (ch === '!' && src[i + 1] === '[') {
      const link = readLink(src, i, true);
      if (link) { flush(); nodes.push(link.node); i = link.end; continue; }
    }
    if (ch === '[') {
      const link = readLink(src, i);
      if (link) { flush(); nodes.push(link.node); i = link.end; continue; }
    }
    const d = delimiterAt(src, i);
    if (d) {
      const close = findClosing(src, d.marker, i + d.size);
      const inner = close >= 0 ? src.slice(i + d.size, close) : '';
      if (close >= 0 && inner.trim()) {
        flush();
        const type = d.size === 3 ? 'strongEm' : d.size === 2 ? (d.ch === '~' ? 'del' : 'strong') : 'em';
        nodes.push({ type, children: parseInline(inner) });
        i = close + d.size;
        continue;
      }
    }
    text += ch;
    i += 1;
  }
  flush();
  return nodes;
}

function indentOf(line) {
  let n = 0;
  for (const ch of line) {
    if (ch === ' ') n += 1;
    else if (ch === '\t') n += 2;
    else break;
  }
  return n;
}

function stripIndent(line, count) {
  let n = 0;
  let i = 0;
  while (i < line.length && n < count) {
    if (line[i] === ' ') n += 1;
    else if (line[i] === '\t') n += 2;
    else break;
    i += 1;
  }
  return line.slice(i);
}

function matchList(line) {
  const m = line.match(/^([ \t]*)([-+*]|\d{1,9}[.)])([ \t]+)(.*)$/);
  if (!m) return null;
  const ordered = /^\d/.test(m[2]);
  return {
    indent: indentOf(m[1]),
    ordered,
    number: ordered ? Number(m[2].match(/^\d+/)[0]) : null,
    markerWidth: m[2].length + m[3].length,
    content: m[4],
  };
}

const isBlank = (line) => !line.trim();
const isFence = (line) => /^ {0,3}(`{3,}|~{3,})/.test(line);
const isHeading = (line) => /^ {0,3}#{1,6}[ \t]+/.test(line);
const isQuote = (line) => /^ {0,3}>/.test(line);
const isRule = (line) => /^ {0,3}(?:(?:\*[ \t]*){3,}|(?:-[ \t]*){3,}|(?:_[ \t]*){3,})$/.test(line);
const isBlockStart = (line) => isBlank(line) || isFence(line) || isHeading(line) || isQuote(line) || isRule(line) || !!matchList(line);

function nextNonBlank(lines, i) {
  while (i < lines.length && isBlank(lines[i])) i += 1;
  return i;
}

function parseList(lines, start) {
  const first = matchList(lines[start]);
  const base = first.indent;
  const node = { type: 'list', ordered: first.ordered, start: first.number || 1, items: [] };
  let i = start;
  while (i < lines.length) {
    if (isBlank(lines[i])) {
      const k = nextNonBlank(lines, i);
      const next = k < lines.length ? matchList(lines[k]) : null;
      if (!next || next.indent !== base || next.ordered !== first.ordered) break;
      i = k;
    }
    const item = matchList(lines[i]);
    if (!item || item.indent !== base || item.ordered !== first.ordered) break;
    const contentCol = item.indent + item.markerWidth;
    const itemLines = [item.content];
    let afterBlank = false;
    i += 1;
    while (i < lines.length) {
      if (isBlank(lines[i])) {
        const k = nextNonBlank(lines, i);
        const next = k < lines.length ? matchList(lines[k]) : null;
        if (k < lines.length && indentOf(lines[k]) > base) {
          itemLines.push('');
          afterBlank = true;
          i += 1;
          continue;
        }
        if (next && next.indent === base && next.ordered === first.ordered) i = k;
        break;
      }
      const nested = matchList(lines[i]);
      const indent = indentOf(lines[i]);
      if (nested && indent === base) break;
      if (indent < base) break;
      if (!nested && indent === base && afterBlank) break;
      itemLines.push(stripIndent(lines[i], Math.min(indent, contentCol)));
      afterBlank = false;
      i += 1;
    }
    node.items.push(parseBlocks(itemLines));
  }
  return { node, next: i };
}

function parseBlocks(lines) {
  const blocks = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (isBlank(line)) { i += 1; continue; }

    const fence = line.match(/^ {0,3}(`{3,}|~{3,})([^\n]*)$/);
    if (fence) {
      const ch = fence[1][0];
      const size = fence[1].length;
      const lang = ch === '`' ? fence[2].trim().split(/\s+/)[0] || '' : '';
      const closeRe = new RegExp('^ {0,3}' + (ch === '`' ? '`' : '~') + '{' + size + ',}[ \\t]*$');
      let end = i + 1;
      while (end < lines.length && !closeRe.test(lines[end])) end += 1;
      blocks.push({ type: 'code', lang, text: lines.slice(i + 1, end).join('\n') });
      i = end < lines.length ? end + 1 : end;
      continue;
    }

    const heading = line.match(/^ {0,3}(#{1,6})[ \t]+(.*?)[ \t]*#*[ \t]*$/);
    if (heading) {
      blocks.push({ type: 'heading', level: heading[1].length, children: parseInline(heading[2]) });
      i += 1;
      continue;
    }

    if (isRule(line)) { blocks.push({ type: 'rule' }); i += 1; continue; }

    if (isQuote(line)) {
      const quoted = [];
      while (i < lines.length && isQuote(lines[i])) {
        quoted.push(lines[i].replace(/^ {0,3}>[ \t]?/, ''));
        i += 1;
      }
      blocks.push({ type: 'quote', blocks: parseBlocks(quoted) });
      continue;
    }

    if (matchList(line)) {
      const parsed = parseList(lines, i);
      blocks.push(parsed.node);
      i = parsed.next;
      continue;
    }

    let end = i + 1;
    while (end < lines.length && !isBlockStart(lines[end])) end += 1;
    blocks.push({ type: 'paragraph', children: parseInline(lines.slice(i, end).join('\n')) });
    i = end;
  }
  return blocks;
}

export function parseAiMarkdown(input) {
  return parseBlocks(String(input ?? '').replace(/\r\n?/g, '\n').split('\n'));
}
