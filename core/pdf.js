// Bộ sinh PDF tự viết (không thư viện): A4, phông TrueType nhúng tập con (Be Vietnam Pro, OFL), chữ Việt đủ dấu,
// xuống dòng theo bề rộng, tiêu đề, bảng có kẻ (tự sang trang, lặp tiêu đề), ảnh JPEG, đầu / chân trang, "Trang x/y".
// Tài liệu: docs/modules/pdf.md. Dùng: const doc = pdf.create({ title, author }); doc.text('...'); const buf = doc.end();
// Lỗi (vượt giới hạn, ảnh hỏng...) ném Error có lời tiếng Việt; chỗ gọi đổi thành mã 4xx.
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const nodeCrypto = require('node:crypto');

const A4 = { w: 595.28, h: 841.89 };
const FONT_DIR = path.join(__dirname, '..', 'assets', 'fonts', 'be-vietnam-pro');
const FONT_FILES = { regular: 'BeVietnamPro-Regular.ttf', bold: 'BeVietnamPro-Bold.ttf' };
const LIMITS = { pages: 300, bytes: 25 * 1024 * 1024, textChars: 400000, rows: 20000, imageBytes: 8 * 1024 * 1024 };

// ---------- Phông TrueType ----------
const fontCache = new Map();
function loadFont(kind) {
  if (fontCache.has(kind)) return fontCache.get(kind);
  const file = path.join(FONT_DIR, FONT_FILES[kind]);
  let buf;
  try { buf = fs.readFileSync(file); } catch { throw new Error('Thiếu tệp phông chữ ' + FONT_FILES[kind] + ' trong assets/fonts/be-vietnam-pro'); }
  const f = parseTtf(buf);
  fontCache.set(kind, f);
  return f;
}

function parseTtf(buf) {
  if (buf.length < 12 || buf.readUInt32BE(0) !== 0x00010000) throw new Error('Phông không phải TrueType (chữ ký 0x00010000)');
  const n = buf.readUInt16BE(4), tables = {};
  for (let i = 0; i < n; i++) {
    const o = 12 + i * 16, tag = buf.toString('latin1', o, o + 4);
    tables[tag] = { off: buf.readUInt32BE(o + 8), len: buf.readUInt32BE(o + 12) };
  }
  for (const t of ['head', 'hhea', 'maxp', 'hmtx', 'cmap', 'loca', 'glyf']) if (!tables[t]) throw new Error('Phông thiếu bảng ' + t);
  const head = tables.head.off, upm = buf.readUInt16BE(head + 18);
  const font = {
    buf, tables, upm, locaLong: buf.readInt16BE(head + 50) === 1,
    bbox: [buf.readInt16BE(head + 36), buf.readInt16BE(head + 38), buf.readInt16BE(head + 40), buf.readInt16BE(head + 42)].map(v => Math.round(v * 1000 / upm)),
    numGlyphs: buf.readUInt16BE(tables.maxp.off + 4),
    ascent: Math.round(buf.readInt16BE(tables.hhea.off + 4) * 1000 / upm), descent: Math.round(buf.readInt16BE(tables.hhea.off + 6) * 1000 / upm),
    numHM: buf.readUInt16BE(tables.hhea.off + 34),
    cache: new Map(),
  };
  font.cap = tables['OS/2'] && tables['OS/2'].len >= 90 && buf.readUInt16BE(tables['OS/2'].off) >= 2 ? Math.round(buf.readInt16BE(tables['OS/2'].off + 88) * 1000 / upm) : Math.round(font.ascent * 0.7);
  // cmap: ưu tiên (3,10) định dạng 12, rồi (3,1) / (0,x) định dạng 4
  const cm = tables.cmap.off, cn = buf.readUInt16BE(cm + 2);
  let best = null;
  for (let i = 0; i < cn; i++) {
    const pid = buf.readUInt16BE(cm + 4 + i * 8), eid = buf.readUInt16BE(cm + 6 + i * 8), off = cm + buf.readUInt32BE(cm + 8 + i * 8), fmt = buf.readUInt16BE(off);
    const rank = (pid === 3 && eid === 10 && fmt === 12) ? 3 : (fmt === 12 ? 2 : (fmt === 4 && ((pid === 3 && eid === 1) || pid === 0) ? 1 : 0));
    if (rank && (!best || rank > best.rank)) best = { rank, off, fmt };
  }
  if (!best) throw new Error('Phông không có bảng ký tự Unicode');
  font.cmapOff = best.off; font.cmapFmt = best.fmt;
  return font;
}

function advance(f, gid) {
  const hm = f.tables.hmtx.off, i = Math.min(gid, f.numHM - 1);
  return f.buf.readUInt16BE(hm + i * 4);
}

function cmapLookup(f, cp) {
  const b = f.buf, o = f.cmapOff;
  if (f.cmapFmt === 12) {
    const n = b.readUInt32BE(o + 12);
    let lo = 0, hi = n - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1, g = o + 16 + mid * 12, s = b.readUInt32BE(g), e = b.readUInt32BE(g + 4);
      if (cp < s) hi = mid - 1; else if (cp > e) lo = mid + 1; else return (b.readUInt32BE(g + 8) + cp - s) & 0xFFFF;
    }
    return 0;
  }
  if (cp > 0xFFFF) return 0;
  const segX2 = b.readUInt16BE(o + 6), ends = o + 14, starts = ends + segX2 + 2, deltas = starts + segX2, ranges = deltas + segX2, n = segX2 / 2;
  for (let i = 0; i < n; i++) {
    if (cp > b.readUInt16BE(ends + i * 2)) continue;
    const s = b.readUInt16BE(starts + i * 2);
    if (cp < s) return 0;
    const d = b.readInt16BE(deltas + i * 2), ro = b.readUInt16BE(ranges + i * 2);
    if (ro === 0) return (cp + d) & 0xFFFF;
    const p = ranges + i * 2 + ro + (cp - s) * 2;
    if (p + 2 > b.length) return 0;
    const g = b.readUInt16BE(p);
    return g ? (g + d) & 0xFFFF : 0;
  }
  return 0;
}

// Ký tự -> { gid, w } (w theo 1000 đơn vị/em). Ký tự lạ -> '?'.
function glyphOf(f, cp) {
  let g = f.cache.get(cp);
  if (g) return g;
  let gid = cmapLookup(f, cp);
  if (!gid) { const q = f.cache.get(63) || (cp === 63 ? null : glyphOf(f, 63)); return q || { gid: 0, w: Math.round(advance(f, 0) * 1000 / f.upm), cp }; }
  g = { gid, w: Math.round(advance(f, gid) * 1000 / f.upm), cp };
  f.cache.set(cp, g);
  return g;
}

function glyphRange(f, gid) {
  const b = f.buf, l = f.tables.loca.off;
  if (gid + 1 > f.numGlyphs) return [0, 0];
  const a = f.locaLong ? b.readUInt32BE(l + gid * 4) : b.readUInt16BE(l + gid * 2) * 2;
  const z = f.locaLong ? b.readUInt32BE(l + gid * 4 + 4) : b.readUInt16BE(l + gid * 2 + 2) * 2;
  return z > a ? [a, z] : [0, 0];
}

// Tập con: giữ GID gốc, chỉ giữ dữ liệu glyph đã dùng + glyph ghép phụ thuộc; các glyph khác rỗng.
function subsetTtf(f, used) {
  const b = f.buf, keep = new Set([0]), stack = [...used];
  while (stack.length) {
    const g = stack.pop();
    if (keep.has(g) && g !== 0 && !used.has(g)) continue;
    keep.add(g);
    const [s, e] = glyphRange(f, g);
    if (e - s >= 10 && b.readInt16BE(f.tables.glyf.off + s) < 0) {
      let p = f.tables.glyf.off + s + 10;
      for (let guard = 0; guard < 256 && p + 4 <= b.length; guard++) {
        const flags = b.readUInt16BE(p), cg = b.readUInt16BE(p + 2);
        if (!keep.has(cg)) { keep.add(cg); stack.push(cg); }
        p += 4 + (flags & 1 ? 4 : 2) + (flags & 8 ? 2 : flags & 0x40 ? 4 : flags & 0x80 ? 8 : 0);
        if (!(flags & 0x20)) break;
      }
    }
  }
  const loca = Buffer.alloc((f.numGlyphs + 1) * 4), parts = [];
  let pos = 0;
  for (let g = 0; g < f.numGlyphs; g++) {
    loca.writeUInt32BE(pos, g * 4);
    if (keep.has(g)) {
      const [s, e] = glyphRange(f, g);
      if (e > s) { const d = b.subarray(f.tables.glyf.off + s, f.tables.glyf.off + e), pad = (4 - (d.length % 4)) % 4; parts.push(d, Buffer.alloc(pad)); pos += d.length + pad; }
    }
  }
  loca.writeUInt32BE(pos, f.numGlyphs * 4);
  const head = Buffer.from(b.subarray(f.tables.head.off, f.tables.head.off + f.tables.head.len));
  head.writeUInt32BE(0, 8); head.writeInt16BE(1, 50);
  const out = { head, hhea: b.subarray(f.tables.hhea.off, f.tables.hhea.off + f.tables.hhea.len), maxp: b.subarray(f.tables.maxp.off, f.tables.maxp.off + f.tables.maxp.len),
    hmtx: b.subarray(f.tables.hmtx.off, f.tables.hmtx.off + f.tables.hmtx.len), loca, glyf: Buffer.concat(parts) };
  for (const t of ['cvt ', 'fpgm', 'prep']) if (f.tables[t]) out[t] = b.subarray(f.tables[t].off, f.tables[t].off + f.tables[t].len);
  const tags = Object.keys(out).sort(), n = tags.length;
  let sr = 1, es = 0; while (sr * 2 <= n) { sr *= 2; es++; }
  const dir = Buffer.alloc(12 + n * 16);
  dir.writeUInt32BE(0x00010000, 0); dir.writeUInt16BE(n, 4); dir.writeUInt16BE(sr * 16, 6); dir.writeUInt16BE(es, 8); dir.writeUInt16BE(n * 16 - sr * 16, 10);
  const bodies = []; let off = dir.length;
  tags.forEach((t, i) => {
    const d = out[t], pad = (4 - (d.length % 4)) % 4, padded = Buffer.concat([d, Buffer.alloc(pad)]);
    let sum = 0; for (let k = 0; k < padded.length; k += 4) sum = (sum + padded.readUInt32BE(k)) >>> 0;
    const o = 12 + i * 16; dir.write(t, o, 'latin1'); dir.writeUInt32BE(sum, o + 4); dir.writeUInt32BE(off, o + 8); dir.writeUInt32BE(d.length, o + 12);
    bodies.push(padded); off += padded.length;
  });
  return Buffer.concat([dir, ...bodies]);
}

// ---------- Tiện ích ----------
const num = (v) => { const s = (Math.round(v * 100) / 100).toString(); return s === '-0' ? '0' : s; };
const hex4 = (n) => n.toString(16).padStart(4, '0');
const utf16hex = (s) => 'FEFF' + [...s].map(c => { const cp = c.codePointAt(0); if (cp > 0xFFFF) { const v = cp - 0x10000; return hex4(0xD800 + (v >> 10)) + hex4(0xDC00 + (v & 0x3FF)); } return hex4(cp); }).join('');
const pdfStr = (s) => '(' + String(s).replace(/[\\()]/g, m => '\\' + m).replace(/[^\x20-\x7E]/g, '') + ')';
const clean = (s) => String(s ?? '').normalize('NFC').replace(/\r\n?/g, '\n').replace(/\t/g, '    ').replace(/[\u0000-\u0009\u000B-\u001F\u007F-\u009F\u200B-\u200F\u2028\u2029\uFEFF]/g, '');
function colorOps(c, stroke) {
  let r = 0, g = 0, b = 0;
  if (Array.isArray(c) && c.length === 3) [r, g, b] = c.map(x => Math.min(1, Math.max(0, Number(x) || 0)));
  else if (typeof c === 'string' && /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(c)) {
    let h = c.slice(1); if (h.length === 3) h = h.replace(/./g, '$&$&');
    [r, g, b] = [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16) / 255);
  }
  return `${num(r)} ${num(g)} ${num(b)} ${stroke ? 'RG' : 'rg'}`;
}
function margins(m) {
  const d = { top: 64, right: 48, bottom: 64, left: 48 };
  if (typeof m === 'number' && m >= 0) for (const k of Object.keys(d)) d[k] = m;
  else if (m && typeof m === 'object') for (const k of Object.keys(d)) if (Number.isFinite(m[k]) && m[k] >= 0) d[k] = m[k];
  if (d.left + d.right > A4.w - 100 || d.top + d.bottom > A4.h - 150) throw new Error('Lề trang quá lớn');
  return d;
}

function jpegInfo(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 4 || buf[0] !== 0xFF || buf[1] !== 0xD8) throw new Error('Ảnh không phải JPEG');
  if (buf.length > LIMITS.imageBytes) throw new Error('Ảnh quá lớn');
  let p = 2;
  while (p + 4 <= buf.length) {
    if (buf[p] !== 0xFF) { p++; continue; }
    const m = buf[p + 1];
    if (m === 0xFF) { p++; continue; }
    if (m === 0xD8 || m === 0x01 || (m >= 0xD0 && m <= 0xD7)) { p += 2; continue; }
    const len = buf.readUInt16BE(p + 2);
    if (m >= 0xC0 && m <= 0xCF && m !== 0xC4 && m !== 0xC8 && m !== 0xCC) {
      if (p + 10 > buf.length) throw new Error('Ảnh JPEG hỏng (bị cắt cụt trong phần mô tả kích thước)');
      const bits = buf[p + 4], h = buf.readUInt16BE(p + 5), w = buf.readUInt16BE(p + 7), comps = buf[p + 9];
      if (!w || !h || bits !== 8 || (comps !== 1 && comps !== 3)) throw new Error('Chỉ nhận ảnh JPEG 8 bit xám hoặc màu RGB');
      return { w, h, comps };
    }
    p += 2 + len;
  }
  throw new Error('Ảnh JPEG hỏng');
}

// ---------- Mật khẩu PDF: Standard security handler, AES-256, /V 5 /R 6 (ISO 32000-2), chỉ dùng node:crypto ----------
const sha = (alg, ...parts) => nodeCrypto.createHash(alg).update(Buffer.concat(parts)).digest();
const ZERO_IV = Buffer.alloc(16);
// Mật khẩu -> byte UTF-8, tối đa 127 byte (chuẩn hóa NFKC thay cho SASLprep đầy đủ; mật khẩu chữ số / chữ Latin cho cùng kết quả).
function passwordBytes(pw, what) {
  if (typeof pw !== 'string' || !pw.length) throw new Error(`Mật khẩu ${what} không được để trống`);
  const b = Buffer.from(pw.normalize('NFKC'), 'utf8');
  if (b.length > 127) throw new Error(`Mật khẩu ${what} tối đa 127 byte`);
  return b;
}
const aesNoPad = (alg, key, iv, data, encrypt) => {
  const c = (encrypt ? nodeCrypto.createCipheriv : nodeCrypto.createDecipheriv)(alg, key, iv); c.setAutoPadding(false);
  return Buffer.concat([c.update(data), c.final()]);
};
// Thuật toán 2.B (ISO 32000-2): băm tăng cường cho R6. udata rỗng với mật khẩu người dùng, là 48 byte U với mật khẩu chủ.
function hashR6(pw, salt, udata) {
  let k = sha('sha256', pw, salt, udata), i = 0, last = 0;
  while (i < 64 || last > i - 32) {
    const k1 = Buffer.concat([pw, k, udata]), rep = Buffer.concat(Array(64).fill(k1));
    const e = aesNoPad('aes-128-cbc', k.subarray(0, 16), k.subarray(16, 32), rep, true);
    let m = 0; for (let j = 0; j < 16; j++) m += e[j];   // 256 ≡ 1 (mod 3): tổng 16 byte đầu cùng dư với số 128 bit đó
    k = sha(['sha256', 'sha384', 'sha512'][m % 3], e);
    last = e[e.length - 1]; i++;
  }
  return k.subarray(0, 32);
}
const PERMS = -4;   // mọi quyền (in, sao chép, sửa); bit 1-2 bằng 0, các bit dự trữ bằng 1
// Từ mật khẩu người mở (user) và mật khẩu chủ (owner) -> khóa tệp 32 byte + các giá trị O, U, OE, UE, Perms (thuật toán 8, 9, 10).
function makeEncryption(userPw, ownerPw) {
  const up = passwordBytes(userPw, 'mở tệp'), op = ownerPw == null ? nodeCrypto.randomBytes(24) : passwordBytes(ownerPw, 'chủ');
  const fileKey = nodeCrypto.randomBytes(32), rnd = () => nodeCrypto.randomBytes(8), empty = Buffer.alloc(0);
  const uv = rnd(), uk = rnd(), ov = rnd(), ok = rnd();
  const U = Buffer.concat([hashR6(up, uv, empty), uv, uk]);
  const UE = aesNoPad('aes-256-cbc', hashR6(up, uk, empty), ZERO_IV, fileKey, true);
  const O = Buffer.concat([hashR6(op, ov, U), ov, ok]);
  const OE = aesNoPad('aes-256-cbc', hashR6(op, ok, U), ZERO_IV, fileKey, true);
  const perms = Buffer.alloc(16); perms.writeInt32LE(PERMS, 0); perms.writeUInt32LE(0xFFFFFFFF, 4); perms.write('Tadb', 8, 'latin1'); nodeCrypto.randomFillSync(perms, 12, 4);
  return { fileKey, O, U, OE, UE, Perms: aesNoPad('aes-256-ecb', fileKey, null, perms, true) };
}
// Luồng và chuỗi: AES-256-CBC, IV ngẫu nhiên 16 byte đặt đầu, đệm PKCS#7, khóa = khóa tệp (AESV3).
function encryptBytes(key, data) {
  const iv = nodeCrypto.randomBytes(16), c = nodeCrypto.createCipheriv('aes-256-cbc', key, iv);
  return Buffer.concat([iv, c.update(data), c.final()]);
}

// ---------- Tài liệu ----------
// opts.password: mật khẩu mở tệp (chuỗi, 127 byte UTF-8 trở xuống); opts.ownerPassword: mật khẩu chủ (không đặt = ngẫu nhiên, không ai biết).
function create(opts = {}) {
  const encOpts = opts.password == null ? null : makeEncryption(opts.password, opts.ownerPassword);
  const mg = margins(opts.margins), maxPages = Math.min(Number(opts.maxPages) || LIMITS.pages, LIMITS.pages);
  const W = A4.w, H = A4.h, cw = W - mg.left - mg.right;
  const used = { regular: new Map(), bold: new Map() };   // gid -> codepoint
  const pages = [], images = [];
  let hdr = null, ftr = null, ended = false, y = 0, chars = 0, page = null;
  const info = { title: String(opts.title || '').slice(0, 200), author: String(opts.author || '').slice(0, 200) };

  const newPage = () => {
    if (pages.length >= maxPages) throw new Error(`Tài liệu vượt quá ${maxPages} trang`);
    page = { ops: [], imgs: [] }; pages.push(page); y = H - mg.top;
  };
  const room = (h) => { if (!page) newPage(); if (y - h < mg.bottom) newPage(); };
  const fontOf = (bold) => loadFont(bold ? 'bold' : 'regular');

  // Chuỗi -> [{ gid, w }] theo từng ký tự (theo điểm mã)
  const glyphs = (s, bold) => { const f = fontOf(bold), u = used[bold ? 'bold' : 'regular']; return [...s].map(ch => { const g = glyphOf(f, ch.codePointAt(0)); if (g.gid && !u.has(g.gid)) u.set(g.gid, g.cp); return g; }); };
  const widthOf = (gs, size) => gs.reduce((t, g) => t + g.w, 0) * size / 1000;
  const measure = (s, size, bold) => widthOf(glyphs(s, bold), size);
  // Cắt dòng theo bề rộng: theo từ; từ dài hơn dòng thì cắt theo ký tự.
  const wrap = (s, size, bold, maxW) => {
    const out = [];
    for (const para of s.split('\n')) {
      let line = '', lw = 0;
      const push = () => { out.push(line.replace(/\s+$/, '')); line = ''; lw = 0; };
      for (const word of para.split(/(?<= )/)) {
        const ww = measure(word, size, bold), trimmed = measure(word.replace(/ +$/, ''), size, bold);
        if (lw + trimmed <= maxW || (!line && trimmed <= maxW)) { line += word; lw += ww; continue; }
        if (line) push();
        if (trimmed <= maxW) { line = word; lw = ww; continue; }
        for (const ch of word) {   // từ dài hơn một dòng
          const cwid = measure(ch, size, bold);
          if (lw + cwid > maxW && line) push();
          line += ch; lw += cwid;
        }
      }
      push();
    }
    return out;
  };
  const guardText = (s) => { chars += s.length; if (chars > LIMITS.textChars) throw new Error('Nội dung PDF quá dài'); return s; };
  // Ghi một dòng tại (x, baseline)
  const put = (pg, s, x, base, size, bold, color) => {
    if (!s) return;
    const gs = glyphs(s, bold);
    pg.ops.push(`BT ${colorOps(color)} /${bold ? 'F2' : 'F1'} ${num(size)} Tf 1 0 0 1 ${num(x)} ${num(base)} Tm <${gs.map(g => hex4(g.gid)).join('')}> Tj ET`);
  };
  const xFor = (align, w, x0, boxW) => (align === 'right' ? x0 + boxW - w : align === 'center' ? x0 + (boxW - w) / 2 : x0);

  const api = {
    // doc.text(str, { size = 10, bold, align = 'left'|'center'|'right', color, gap = 0.4 * size (khoảng sau đoạn) })
    text(str, o = {}) {
      if (ended) throw new Error('Tài liệu đã kết thúc');
      const size = Math.min(72, Math.max(4, Number(o.size) || 10)), lh = size * 1.4, s = guardText(clean(str));
      for (const line of wrap(s, size, !!o.bold, cw)) {
        room(lh);
        put(page, line, xFor(o.align, measure(line, size, !!o.bold), mg.left, cw), y - size * 1.05, size, !!o.bold, o.color);
        y -= lh;
      }
      y -= Number.isFinite(o.gap) ? o.gap : size * 0.4;
      return api;
    },
    heading(str, level = 1) {
      const l = Math.min(3, Math.max(1, Number(level) || 1)), size = [18, 14, 11.5][l - 1];
      if (page && y < H - mg.top) y -= size * 0.4;
      room(size * 1.4 * 2);   // tiêu đề không đứng một mình cuối trang
      return api.text(str, { size, bold: true, gap: size * 0.3 });
    },
    space(pt) { if (!page) newPage(); y -= Math.min(Math.max(Number(pt) || 0, 0), H); if (y < mg.bottom) newPage(); return api; },
    pageBreak() { newPage(); return api; },
    // doc.table({ columns: [{ label, width (tỷ lệ), align, key }], rows: [[...] | {key: ...}], size, zebra })
    table(t = {}) {
      const cols = Array.isArray(t.columns) ? t.columns.slice(0, 30) : [], rows = Array.isArray(t.rows) ? t.rows : [];
      if (!cols.length) throw new Error('Bảng cần ít nhất một cột');
      if (rows.length > LIMITS.rows) throw new Error('Bảng quá nhiều dòng');
      const size = Math.min(14, Math.max(5, Number(t.size) || 9)), lh = size * 1.35, padX = 4, padY = 3;
      const wt = cols.map(c => (Number(c.width) > 0 ? Number(c.width) : 1)), tw = wt.reduce((a, b) => a + b, 0);
      const ws = wt.map(w => w / tw * cw), xs = []; ws.reduce((x, w, i) => (xs[i] = x, x + w), mg.left);
      const bodyH = H - mg.top - mg.bottom, maxLines = Math.max(1, Math.floor((bodyH - 2 * padY) / lh) - 2);
      const cellLines = (v, i, bold) => {
        let ls = wrap(guardText(clean(v)), size, bold, ws[i] - 2 * padX);
        if (ls.length > maxLines) { ls = ls.slice(0, maxLines); ls[maxLines - 1] = ls[maxLines - 1].replace(/.{0,2}$/, '…'); }
        return ls;
      };
      const prep = (cells, bold) => { const L = cols.map((c, i) => cellLines(cells[i] ?? '', i, bold)); return { L, h: Math.max(...L.map(l => l.length), 1) * lh + 2 * padY }; };
      const draw = (r, bold, fill) => {
        room(r.h);
        const top = y, pg = page;
        if (fill) pg.ops.push(`q ${colorOps(fill)} ${num(mg.left)} ${num(top - r.h)} ${num(cw)} ${num(r.h)} re f Q`);
        r.L.forEach((ls, i) => ls.forEach((ln, k) => put(pg, ln, xFor(cols[i].align, measure(ln, size, bold), xs[i] + padX, ws[i] - 2 * padX), top - padY - size * 1.05 - k * lh, size, bold)));
        pg.ops.push(`q 0.6 G 0.5 w ${num(mg.left)} ${num(top - r.h)} ${num(cw)} ${num(r.h)} re S ${xs.slice(1).map(x => `${num(x)} ${num(top)} m ${num(x)} ${num(top - r.h)} l`).join(' ')} S Q`);
        y -= r.h;
      };
      const head = prep(cols.map(c => c.label ?? ''), true);
      const header = () => draw(head, true, '#e8edf2');
      room(head.h + lh + 2 * padY); header();
      rows.forEach((row, n) => {
        const cells = Array.isArray(row) ? row : cols.map(c => (row && typeof row === 'object' ? row[c.key] : ''));
        const r = prep(cells.map(v => (v == null ? '' : v)), false);
        if (y - r.h < mg.bottom) { newPage(); header(); }
        draw(r, false, t.zebra && n % 2 ? '#f6f8fa' : null);
      });
      y -= size * 0.6;
      return api;
    },
    // doc.image(jpegBuffer, { width (pt), align })
    image(buf, o = {}) {
      const inf = jpegInfo(buf), bodyH = H - mg.top - mg.bottom;
      let w = Math.min(cw, Number(o.width) > 0 ? Number(o.width) : inf.w * 0.75), h = w * inf.h / inf.w;
      if (h > bodyH) { h = bodyH; w = h * inf.w / inf.h; }
      room(h);
      let idx = images.findIndex(i => i.buf === buf);
      if (idx < 0) { images.push({ buf, ...inf }); idx = images.length - 1; }
      if (!page.imgs.includes(idx)) page.imgs.push(idx);
      page.ops.push(`q ${num(w)} 0 0 ${num(h)} ${num(xFor(o.align, w, mg.left, cw))} ${num(y - h)} cm /Im${idx} Do Q`);
      y -= h + 6;
      return api;
    },
    // fn({ page, pages }) -> chuỗi (giữa) hoặc { left, center, right }. Vẽ khi end() nên biết tổng số trang.
    header(fn) { hdr = typeof fn === 'function' ? fn : null; return api; },
    footer(fn) { ftr = typeof fn === 'function' ? fn : (({ page: p, pages: n }) => `Trang ${p}/${n}`); return api; },
    end() {
      if (ended) throw new Error('Tài liệu đã kết thúc');
      ended = true;
      if (!pages.length) newPage();
      pages.forEach((pg, i) => {
        const draw = (fn, base) => {
          if (!fn) return;
          let v = fn({ page: i + 1, pages: pages.length }); if (v == null) return;
          if (typeof v !== 'object') v = { center: v };
          for (const k of ['left', 'center', 'right']) if (v[k] != null && v[k] !== '') {
            const s = clean(v[k]).replace(/\n/g, ' '), size = 8, sw = measure(s, size, false);
            put(pg, s, k === 'left' ? mg.left : k === 'right' ? W - mg.right - sw : (W - sw) / 2, base, size, false, '#555555');
          }
        };
        draw(hdr, H - mg.top + 22); draw(ftr, mg.bottom - 28);
        if (hdr) pg.ops.push(`q 0.75 G 0.5 w ${num(mg.left)} ${num(H - mg.top + 16)} m ${num(W - mg.right)} ${num(H - mg.top + 16)} l S Q`);
        if (ftr) pg.ops.push(`q 0.75 G 0.5 w ${num(mg.left)} ${num(mg.bottom - 16)} m ${num(W - mg.right)} ${num(mg.bottom - 16)} l S Q`);
      });
      return build();
    },
  };

  // ---------- Ghi tệp ----------
  function build() {
    const objs = [];   // objs[i] = Buffer thân đối tượng số i+1
    const add = (b) => { objs.push(Buffer.isBuffer(b) ? b : Buffer.from(b, 'latin1')); return objs.length; };
    const enc = encOpts, seal = (b) => (enc ? encryptBytes(enc.fileKey, b) : b);
    // Chuỗi trong từ điển: có mật khẩu thì mã hóa (chuỗi hex), không thì (chuỗi) thường. utf16: chuỗi Unicode dạng UTF-16BE có BOM.
    const S = (s) => (enc ? `<${seal(Buffer.from(s, 'latin1')).toString('hex')}>` : pdfStr(s));
    const SU = (s) => (enc ? `<${seal(Buffer.from(utf16hex(s), 'hex')).toString('hex')}>` : `<${utf16hex(s)}>`);
    const stream = (dict, data, flate = true) => {
      const body = seal(flate ? zlib.deflateSync(data, { level: 9 }) : data);
      return Buffer.concat([Buffer.from(`<< ${dict}${flate ? ' /Filter /FlateDecode' : ''} /Length ${body.length} >>\nstream\n`, 'latin1'), body, Buffer.from('\nendstream', 'latin1')]);
    };
    const catalog = add(''), pagesId = add(''), infoId = add('');
    const fontIds = {};
    for (const kind of ['regular', 'bold']) {
      const f = loadFont(kind), u = used[kind];
      if (!u.size && (kind === 'bold' || images.length || !pages.some(pg => pg.ops.length))) continue;
      const gids = new Set(u.keys()), sorted = [...gids].sort((a, b) => a - b);
      const sub = subsetTtf(f, gids);
      const file = add(stream(`/Length1 ${sub.length}`, sub));
      const name = 'BonedocBVP' + (kind === 'bold' ? 'Bold' : 'Regular'), tag = (kind === 'bold' ? 'BBBBBB+' : 'AAAAAA+') + name;
      const desc = add(`<< /Type /FontDescriptor /FontName /${tag} /Flags 4 /FontBBox [${f.bbox.join(' ')}] /ItalicAngle 0 /Ascent ${f.ascent} /Descent ${f.descent} /CapHeight ${f.cap} /StemV ${kind === 'bold' ? 140 : 80} /FontFile2 ${file} 0 R >>`);
      const w = sorted.map(g => `${g} [${Math.round(advance(f, g) * 1000 / f.upm)}]`).join(' ');
      const cid = add(`<< /Type /Font /Subtype /CIDFontType2 /BaseFont /${tag} /CIDSystemInfo << /Registry ${S('Adobe')} /Ordering ${S('Identity')} /Supplement 0 >> /FontDescriptor ${desc} 0 R /CIDToGIDMap /Identity /DW 1000 /W [${w}] >>`);
      const chunks = []; for (let i = 0; i < sorted.length; i += 100) chunks.push(sorted.slice(i, i + 100));
      let cm = '/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def /CMapName /Adobe-Identity-UCS def /CMapType 2 def\n1 begincodespacerange <0000> <FFFF> endcodespacerange\n';
      for (const ch of chunks) cm += `${ch.length} beginbfchar\n${ch.map(g => `<${hex4(g)}> <${utf16hex(String.fromCodePoint(u.get(g))).slice(4)}>`).join('\n')}\nendbfchar\n`;
      cm += 'endcmap CMapName currentdict /CMap defineresource pop end end';
      const tu = add(stream('', Buffer.from(cm, 'latin1')));
      fontIds[kind] = add(`<< /Type /Font /Subtype /Type0 /BaseFont /${tag} /Encoding /Identity-H /DescendantFonts [${cid} 0 R] /ToUnicode ${tu} 0 R >>`);
    }
    const imgIds = images.map(im => { const body = seal(im.buf); return add(Buffer.concat([Buffer.from(`<< /Type /XObject /Subtype /Image /Width ${im.w} /Height ${im.h} /ColorSpace /${im.comps === 1 ? 'DeviceGray' : 'DeviceRGB'} /BitsPerComponent 8 /Filter /DCTDecode /Length ${body.length} >>\nstream\n`, 'latin1'), body, Buffer.from('\nendstream', 'latin1')])); });
    const fontRes = Object.entries({ F1: fontIds.regular, F2: fontIds.bold }).filter(([, v]) => v).map(([k, v]) => `/${k} ${v} 0 R`).join(' ');
    const kids = [];
    for (const pg of pages) {
      const c = add(stream('', Buffer.from(pg.ops.join('\n'), 'latin1')));
      const xo = pg.imgs.length ? ` /XObject << ${pg.imgs.map(i => `/Im${i} ${imgIds[i]} 0 R`).join(' ')} >>` : '';
      kids.push(add(`<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${A4.w} ${A4.h}] /Resources << /Font << ${fontRes} >>${xo} >> /Contents ${c} 0 R >>`));
    }
    objs[catalog - 1] = Buffer.from(`<< /Type /Catalog /Pages ${pagesId} 0 R /Lang ${S('vi')} /ViewerPreferences << /DisplayDocTitle true >> >>`, 'latin1');
    objs[pagesId - 1] = Buffer.from(`<< /Type /Pages /Count ${kids.length} /Kids [${kids.map(k => k + ' 0 R').join(' ')}] >>`, 'latin1');
    const d = opts.date instanceof Date ? opts.date : new Date(), p2 = (n) => String(n).padStart(2, '0');
    const stamp = `D:${d.getUTCFullYear()}${p2(d.getUTCMonth() + 1)}${p2(d.getUTCDate())}${p2(d.getUTCHours())}${p2(d.getUTCMinutes())}${p2(d.getUTCSeconds())}Z`;
    objs[infoId - 1] = Buffer.from(`<< /Title ${SU(info.title)} /Author ${SU(info.author)} /Producer ${S('Bonedoc')} /Creator ${S('Bonedoc')} /CreationDate ${S(stamp)} >>`, 'latin1');
    let encId = 0;
    if (enc) {   // từ điển mã hóa: các giá trị O, U, OE, UE, Perms để nguyên (không mã hóa)
      const h = (b) => `<${b.toString('hex')}>`;
      encId = add(`<< /Filter /Standard /V 5 /R 6 /Length 256 /P ${PERMS} /EncryptMetadata true /CF << /StdCF << /AuthEvent /DocOpen /CFM /AESV3 /Length 32 >> >> /StmF /StdCF /StrF /StdCF /O ${h(enc.O)} /U ${h(enc.U)} /OE ${h(enc.OE)} /UE ${h(enc.UE)} /Perms ${h(enc.Perms)} >>`);
    }

    const parts = [Buffer.from(enc ? '%PDF-2.0\n%\xE2\xE3\xCF\xD3\n' : '%PDF-1.4\n%\xE2\xE3\xCF\xD3\n', 'latin1')], offs = [];
    let pos = parts[0].length;
    objs.forEach((o, i) => {
      offs.push(pos);
      const b = Buffer.concat([Buffer.from(`${i + 1} 0 obj\n`, 'latin1'), o, Buffer.from('\nendobj\n', 'latin1')]);
      parts.push(b); pos += b.length;
    });
    const id = require('node:crypto').createHash('md5').update(Buffer.concat(offs.map(o => Buffer.from(String(o))))).update(info.title).digest('hex');
    let x = `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + offs.map(o => String(o).padStart(10, '0') + ' 00000 n \n').join('');
    x += `trailer\n<< /Size ${objs.length + 1} /Root ${catalog} 0 R /Info ${infoId} 0 R${encId ? ` /Encrypt ${encId} 0 R` : ''} /ID [<${id}> <${id}>] >>\nstartxref\n${pos}\n%%EOF\n`;
    parts.push(Buffer.from(x, 'latin1'));
    const out = Buffer.concat(parts);
    if (out.length > LIMITS.bytes) throw new Error('Tệp PDF quá lớn');
    return out;
  }
  return api;
}

module.exports = { create, A4, LIMITS, _internal: { parseTtf, subsetTtf, loadFont, glyphOf, jpegInfo, clean } };
