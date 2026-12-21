// Giải mã ma trận mô-đun QR đã lấy mẫu: thông tin định dạng/phiên bản (BCH), bỏ mặt nạ, Reed-Solomon, đọc đoạn dữ liệu.
import { EC_LEVELS, EC_BITS, ECC_PER_BLOCK, NUM_BLOCKS, sizeOf, totalCodewords, alignPositions, formatBits, versionBits, popcount } from './tables.js';
import { rsCorrect } from './rs.js';

// Mặt nạ chức năng: 1 = mô-đun của mẫu chức năng (không chứa dữ liệu)
const fnCache = new Map();
export function functionMask(v) {
  if (fnCache.has(v)) return fnCache.get(v);
  const size = sizeOf(v), f = new Uint8Array(size * size);
  const fill = (x0, y0, w, h) => { for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) if (x >= 0 && y >= 0 && x < size && y < size) f[y * size + x] = 1; };
  fill(0, 0, 9, 9); fill(size - 8, 0, 8, 9); fill(0, size - 8, 9, 8);      // mẫu định vị + vùng định dạng
  fill(6, 0, 1, size); fill(0, 6, size, 1);                                 // dải định thời
  const pos = alignPositions(v), na = pos.length;
  for (let i = 0; i < na; i++) for (let j = 0; j < na; j++) {
    if ((i === 0 && j === 0) || (i === 0 && j === na - 1) || (i === na - 1 && j === 0)) continue;
    fill(pos[i] - 2, pos[j] - 2, 5, 5);
  }
  if (v >= 7) { fill(size - 11, 0, 3, 6); fill(0, size - 11, 6, 3); }
  fnCache.set(v, f);
  return f;
}

const MASKS = [
  (x, y) => (x + y) % 2 === 0, (x, y) => y % 2 === 0, (x) => x % 3 === 0, (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0, (x, y) => (x * y) % 2 + (x * y) % 3 === 0,
  (x, y) => ((x * y) % 2 + (x * y) % 3) % 2 === 0, (x, y) => (((x + y) % 2) + (x * y) % 3) % 2 === 0,
];

// 32 mã định dạng hợp lệ
const FORMATS = [];
for (const lv of EC_LEVELS) for (let m = 0; m < 8; m++) FORMATS.push({ ec: lv, mask: m, bits: formatBits(EC_BITS[lv], m) });

const g = (bits, size, x, y) => bits[y * size + x] ? 1 : 0;
function readFormat(bits, size) {
  let a = 0, b = 0;
  const p1 = [[8, 0], [8, 1], [8, 2], [8, 3], [8, 4], [8, 5], [8, 7], [8, 8], [7, 8], [5, 8], [4, 8], [3, 8], [2, 8], [1, 8], [0, 8]];
  p1.forEach(([x, y], i) => { a |= g(bits, size, x, y) << i; });
  for (let i = 0; i < 8; i++) b |= g(bits, size, size - 1 - i, 8) << i;
  for (let i = 8; i < 15; i++) b |= g(bits, size, 8, size - 15 + i) << i;
  return [a, b];
}
// Danh sách (mức, mặt nạ) khả dĩ, khoảng cách Hamming ≤ 3, gần nhất trước
export function formatCandidates(bits, size) {
  const seen = new Map();
  for (const raw of readFormat(bits, size)) {
    for (const f of FORMATS) {
      const d = popcount(raw ^ f.bits);
      if (d > 3) continue;
      const k = f.ec + f.mask;
      if (!seen.has(k) || seen.get(k).dist > d) seen.set(k, { ec: f.ec, mask: f.mask, dist: d });
    }
  }
  return [...seen.values()].sort((p, q) => p.dist - q.dist);
}

const VERSIONS = [];
for (let v = 7; v <= 40; v++) VERSIONS.push({ v, bits: versionBits(v) });
// Phiên bản đọc từ khối thông tin phiên bản (≥ 7); null nếu không đọc được
export function readVersionInfo(bits, size) {
  let a = 0, b = 0;
  for (let i = 0; i < 18; i++) {
    a |= g(bits, size, size - 11 + (i % 3), Math.floor(i / 3)) << i;
    b |= g(bits, size, Math.floor(i / 3), size - 11 + (i % 3)) << i;
  }
  let best = null, bd = 4;
  for (const raw of [a, b]) for (const c of VERSIONS) { const d = popcount(raw ^ c.bits); if (d < bd) { bd = d; best = c.v; } }
  return best;
}

function codewordsOf(bits, v, mask) {
  const size = sizeOf(v), fn = functionMask(v), total = totalCodewords(v), out = new Uint8Array(total), fm = MASKS[mask];
  let i = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    const up = ((right + 1) & 2) === 0;
    for (let vert = 0; vert < size; vert++) for (let j = 0; j < 2; j++) {
      const x = right - j, y = up ? size - 1 - vert : vert;
      if (fn[y * size + x] || i >= total * 8) continue;
      const bit = bits[y * size + x] ? 1 : 0;
      if ((bit ^ (fm(x, y) ? 1 : 0))) out[i >>> 3] |= 0x80 >>> (i & 7);
      i++;
    }
  }
  return out;
}

// Tách xen kẽ, sửa lỗi từng khối, ghép phần dữ liệu. Trả Uint8Array dữ liệu hoặc null.
function dataOf(cw, v, ec) {
  const nb = NUM_BLOCKS[ec][v - 1], el = ECC_PER_BLOCK[ec][v - 1], total = cw.length;
  const nShort = nb - (total % nb), shortLen = Math.floor(total / nb);
  const blocks = [];
  for (let b = 0; b < nb; b++) blocks.push(new Uint8Array(shortLen + (b < nShort ? 0 : 1)));
  let k = 0;
  const maxData = shortLen - el + 1;
  for (let i = 0; i < maxData; i++) for (let b = 0; b < nb; b++) {
    const dl = shortLen - el + (b < nShort ? 0 : 1);
    if (i < dl) blocks[b][i] = cw[k++];
  }
  for (let i = 0; i < el; i++) for (let b = 0; b < nb; b++) blocks[b][shortLen - el + (b < nShort ? 0 : 1) + i] = cw[k++];
  const out = [];
  let fixed = 0;
  for (let b = 0; b < nb; b++) {
    const blk = Array.from(blocks[b]);
    const r = rsCorrect(blk, el);
    if (r < 0) return null;
    fixed += r;
    const dl = blk.length - el;
    for (let i = 0; i < dl; i++) out.push(blk[i]);
  }
  const res = Uint8Array.from(out);
  res.fixed = fixed;
  return res;
}

const ALNUM = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ $%*+-./:';
const ECI_NAMES = { 1: 'iso-8859-1', 3: 'iso-8859-1', 20: 'shift_jis', 21: 'windows-1250', 22: 'windows-1251', 23: 'windows-1252', 24: 'windows-1256', 25: 'utf-16be', 26: 'utf-8', 27: 'ascii', 28: 'big5', 29: 'gb18030', 30: 'euc-kr', 170: 'ascii' };
function eciName(n) {
  if (ECI_NAMES[n]) return ECI_NAMES[n];
  if (n >= 4 && n <= 18 && n !== 14) return 'iso-8859-' + (n - 2);
  return null;
}
function decodeBytes(bytes, enc) {
  if (!bytes.length) return '';
  try {
    if (enc) return new TextDecoder(enc).decode(bytes);
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    try { return new TextDecoder('iso-8859-1').decode(bytes); } catch { return String.fromCharCode(...bytes); }
  }
}

// Đọc đoạn dữ liệu (số, chữ-số, byte, kanji, ECI, FNC1, ghép cấu trúc). Trả { text, bytes, gs1 } hoặc null.
export function parseSegments(data, v) {
  let pos = 0; const nbits = data.length * 8;
  const read = (n) => {
    if (pos + n > nbits) throw new RangeError('hết bit');
    let r = 0;
    for (let i = 0; i < n; i++, pos++) r = (r << 1) | ((data[pos >>> 3] >>> (7 - (pos & 7))) & 1);
    return r >>> 0;
  };
  const cb = (a, b, c) => (v < 10 ? a : v < 27 ? b : c);
  const chunks = [];   // { enc, bytes: number[] }
  let enc = null, gs1 = false;
  const cur = () => { let c = chunks[chunks.length - 1]; if (!c || c.enc !== enc) { c = { enc, bytes: [] }; chunks.push(c); } return c.bytes; };
  try {
    while (nbits - pos >= 4) {
      const mode = read(4);
      if (mode === 0) break;
      if (mode === 1) {
        let n = read(cb(10, 12, 14)); const out = cur();
        while (n >= 3) { const x = read(10); if (x > 999) return null; out.push(48 + Math.floor(x / 100), 48 + Math.floor(x / 10) % 10, 48 + x % 10); n -= 3; }
        if (n === 2) { const x = read(7); if (x > 99) return null; out.push(48 + Math.floor(x / 10), 48 + x % 10); }
        else if (n === 1) { const x = read(4); if (x > 9) return null; out.push(48 + x); }
      } else if (mode === 2) {
        let n = read(cb(9, 11, 13)); const s = [];
        while (n >= 2) { const x = read(11); if (x >= 45 * 45) return null; s.push(ALNUM[Math.floor(x / 45)], ALNUM[x % 45]); n -= 2; }
        if (n === 1) { const x = read(6); if (x >= 45) return null; s.push(ALNUM[x]); }
        let t = s.join('');
        if (gs1) t = t.replace(/%%|%/g, (m) => (m === '%%' ? '%' : '\u001d'));
        const out = cur();
        for (const ch of t) out.push(ch.charCodeAt(0));
      } else if (mode === 4) {
        const n = read(cb(8, 16, 16)), out = cur();
        for (let i = 0; i < n; i++) out.push(read(8));
      } else if (mode === 8) {
        const n = read(cb(8, 10, 12)), save = enc; enc = 'shift_jis'; const out = cur();
        for (let i = 0; i < n; i++) {
          const x = read(13); let w = Math.floor(x / 0xC0) * 256 + (x % 0xC0);
          w += w < 0x1F00 ? 0x8140 : 0xC140;
          out.push(w >> 8, w & 255);
        }
        enc = save;
      } else if (mode === 7) {
        let n = read(8);
        if ((n & 0x80) === 0) { /* 1 byte */ } else if ((n & 0xC0) === 0x80) n = ((n & 0x3F) << 8) | read(8); else if ((n & 0xE0) === 0xC0) n = ((n & 0x1F) << 16) | read(16); else return null;
        enc = eciName(n);
      } else if (mode === 5) gs1 = true;
      else if (mode === 9) read(8);
      else if (mode === 3) read(16);
      else return null;
    }
  } catch (e) {
    if (e instanceof RangeError) { /* dữ liệu cắt cụt: dùng phần đã đọc */ if (!chunks.length) return null; } else throw e;
  }
  // Ghép các đoạn cùng bảng mã rồi giải mã
  let text = gs1 ? ']Q3' : '', all = [];
  for (let i = 0; i < chunks.length;) {
    let j = i, bytes = [];
    while (j < chunks.length && chunks[j].enc === chunks[i].enc) { bytes = bytes.concat(chunks[j].bytes); j++; }
    text += decodeBytes(Uint8Array.from(bytes), chunks[i].enc);
    all = all.concat(bytes); i = j;
  }
  return { text, bytes: Uint8Array.from(all), gs1 };
}

// bits: Uint8Array size*size (1 = tối). Trả { text, bytes, version, ecLevel } hoặc null. version suy từ kích thước.
export function decodeGrid(bits, size) {
  const v = (size - 17) / 4;
  if (!Number.isInteger(v) || v < 1 || v > 40) return null;
  for (const f of formatCandidates(bits, size)) {
    const cw = codewordsOf(bits, v, f.mask);
    const data = dataOf(cw, v, f.ec);
    if (!data) continue;
    const seg = parseSegments(data, v);
    if (seg) return { text: seg.text, bytes: seg.bytes, version: v, ecLevel: f.ec, corrected: data.fixed };
  }
  return null;
}
