// Tô màu cú pháp nhẹ thuần JS (escape HTML an toàn, không dùng thư viện ngoài).
const esc = (s) => String(s ?? '')
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;');

const LANG_BY_EXT = {
  js: 'js', mjs: 'js', cjs: 'js', jsx: 'js', ts: 'js', tsx: 'js',
  c: 'cpp', cpp: 'cpp', cc: 'cpp', h: 'cpp', hpp: 'cpp', ino: 'cpp',
  json: 'json',
  ini: 'ini', cfg: 'ini', conf: 'ini',
  md: 'md',
  css: 'css',
  html: 'html', htm: 'html', xml: 'html', svg: 'html',
  sql: 'sql',
};

const LANG_LABELS = {
  js: 'JavaScript',
  cpp: 'C / C++ (Arduino)',
  json: 'JSON',
  ini: 'INI',
  md: 'Markdown',
  css: 'CSS',
  html: 'HTML / XML',
  sql: 'SQL',
  text: 'Plain Text',
};

const KEYWORDS = {
  js: new Set([
    'const', 'let', 'var', 'function', 'return', 'if', 'else', 'for', 'while', 'do', 'switch', 'case', 'break',
    'continue', 'try', 'catch', 'finally', 'throw', 'new', 'class', 'extends', 'import', 'export', 'from', 'default',
    'async', 'await', 'typeof', 'instanceof', 'in', 'of', 'true', 'false', 'null', 'undefined', 'this', 'require', 'module',
  ]),
  cpp: new Set([
    'void', 'int', 'long', 'short', 'char', 'bool', 'float', 'double', 'unsigned', 'signed', 'const', 'static',
    'struct', 'class', 'return', 'if', 'else', 'for', 'while', 'do', 'switch', 'case', 'break', 'continue', 'true',
    'false', 'nullptr', 'NULL', 'auto', 'sizeof', 'typedef', 'enum', 'extern', 'new', 'delete', 'String', 'uint8_t',
    'uint16_t', 'uint32_t', 'int16_t', 'int32_t', 'size_t', 'HIGH', 'LOW', 'INPUT', 'OUTPUT', 'INPUT_PULLUP',
  ]),
  sql: new Set([
    'SELECT', 'FROM', 'WHERE', 'INSERT', 'INTO', 'VALUES', 'UPDATE', 'SET', 'DELETE', 'CREATE', 'TABLE', 'IF',
    'NOT', 'EXISTS', 'PRIMARY', 'KEY', 'TEXT', 'INTEGER', 'REAL', 'JOIN', 'LEFT', 'ON', 'ORDER', 'BY', 'LIMIT', 'NULL',
  ]),
};

export function detectLang(filename) {
  const ext = String(filename || '').split('.').pop()?.toLowerCase() || '';
  return LANG_BY_EXT[ext] || 'text';
}

export function langLabel(lang) {
  return LANG_LABELS[lang] || 'Plain Text';
}

function highlightCodeLine(line, lang) {
  if (lang === 'md') {
    if (/^\s*#{1,6}\s/.test(line)) return `<span class="tok-kw">${esc(line)}</span>`;
    if (/^\s*[-*]\s/.test(line)) return `<span class="tok-pun">${esc(line.slice(0, line.indexOf(' ')))}</span>${esc(line.slice(line.indexOf(' ')))}`;
    return esc(line).replace(/`([^`]+)`/g, '<span class="tok-str">`$1`</span>');
  }
  if (lang === 'ini') {
    if (/^\s*[;#]/.test(line)) return `<span class="tok-com">${esc(line)}</span>`;
    if (/^\s*\[.*\]\s*$/.test(line)) return `<span class="tok-kw">${esc(line)}</span>`;
    const eq = line.indexOf('=');
    if (eq > 0) return `<span class="tok-prop">${esc(line.slice(0, eq))}</span>=<span class="tok-str">${esc(line.slice(eq + 1))}</span>`;
    return esc(line);
  }
  if (lang === 'cpp' && /^\s*#\s*(include|define|pragma|if|ifdef|ifndef|elif|else|endif)\b/.test(line)) {
    return `<span class="tok-pre">${esc(line)}</span>`;
  }
  if (lang === 'text') return esc(line);

  const kwSet = KEYWORDS[lang] || new Set();
  const re = lang === 'sql'
    ? /(--.*$)|('(?:\\.|[^'])*')|(\b\d+(?:\.\d+)?\b)|(\b[A-Za-z_]\w*\b)/g
    : lang === 'json'
      ? /("(?:\\.|[^"])*")(\s*:)?|(\b(?:true|false|null)\b)|(-?\b\d+(?:\.\d+)?\b)/g
      : /(\/\/.*$)|(\/\*[\s\S]*?\*\/)|("(?:\\.|[^"])*"|'(?:\\.|[^'])*'|`(?:\\.|[^`])*`)|(\b0x[0-9a-fA-F]+\b|\b\d+(?:\.\d+)?\b)|(\b[A-Za-z_]\w*\b)/g;

  let out = '';
  let last = 0;
  let m;
  while ((m = re.exec(line)) !== null) {
    if (m.index > last) out += esc(line.slice(last, m.index));
    const tok = m[0];
    if (lang === 'json') {
      if (m[1]) out += m[2] ? `<span class="tok-prop">${esc(m[1])}</span>${esc(m[2])}` : `<span class="tok-str">${esc(m[1])}</span>`;
      else if (m[3]) out += `<span class="tok-kw">${esc(tok)}</span>`;
      else if (m[4]) out += `<span class="tok-num">${esc(tok)}</span>`;
    } else if (lang === 'sql') {
      if (m[1]) out += `<span class="tok-com">${esc(tok)}</span>`;
      else if (m[2]) out += `<span class="tok-str">${esc(tok)}</span>`;
      else if (m[3]) out += `<span class="tok-num">${esc(tok)}</span>`;
      else if (kwSet.has(tok.toUpperCase())) out += `<span class="tok-kw">${esc(tok)}</span>`;
      else out += esc(tok);
    } else {
      if (m[1] || m[2]) out += `<span class="tok-com">${esc(tok)}</span>`;
      else if (m[3]) out += `<span class="tok-str">${esc(tok)}</span>`;
      else if (m[4]) out += `<span class="tok-num">${esc(tok)}</span>`;
      else if (m[5] && kwSet.has(m[5])) out += `<span class="tok-kw">${esc(tok)}</span>`;
      else out += esc(tok);
    }
    last = re.lastIndex;
  }
  if (last < line.length) out += esc(line.slice(last));
  return out;
}

export function highlightText(code, lang) {
  return String(code ?? '')
    .split('\n')
    .map((line) => highlightCodeLine(line, lang))
    .join('\n') + (String(code ?? '').endsWith('\n') ? ' ' : '');
}
