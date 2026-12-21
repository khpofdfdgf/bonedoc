// CHỈ CHO KIỂM THỬ: bộ tạo mã QR đầy đủ (phiên bản 1-40, mức L/M/Q/H, số/chữ-số/byte/ECI/FNC1, chọn mặt nạ) và bộ dựng ảnh RGBA
// giống ảnh camera (xoay, phối cảnh, nhiễu, mờ, tương phản thấp, lệch sáng). Ứng dụng không dùng tệp này.
//   const { encode, render } = require('./fixtures/qr-encode');
//   const m = encode('PALINK:ABC', { ec: 'Q', version: 5, mask: 3 });     // m[y][x] boolean
//   const img = render(m, { scale: 4, rotate: 15, noise: 20, seed: 1 });   // { data: Uint8ClampedArray RGBA, width, height }
const T = require('../../web/src/ui/scan/qr/tables.js');
const { rsEncode } = require('../../web/src/ui/scan/qr/rs.js');

const ALNUM = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ $%*+-./:';

function bitsOf(segs, v) {
  const bits = [];
  const put = (val, len) => { for (let i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1); };
  const cb = (a, b, c) => (v < 10 ? a : v < 27 ? b : c);
  for (const s of segs) {
    if (s.fnc1) { put(5, 4); continue; }
    if (s.eci != null) { put(7, 4); if (s.eci < 128) put(s.eci, 8); else if (s.eci < 16384) put(0x8000 | s.eci, 16); else put(0xC00000 | s.eci, 24); continue; }
    if (s.mode === 'num') {
      put(1, 4); put(s.text.length, cb(10, 12, 14));
      for (let i = 0; i < s.text.length; i += 3) { const g = s.text.slice(i, i + 3); put(Number(g), g.length === 3 ? 10 : g.length === 2 ? 7 : 4); }
    } else if (s.mode === 'alnum') {
      put(2, 4); put(s.text.length, cb(9, 11, 13));
      for (let i = 0; i < s.text.length; i += 2) {
        if (i + 1 < s.text.length) put(ALNUM.indexOf(s.text[i]) * 45 + ALNUM.indexOf(s.text[i + 1]), 11); else put(ALNUM.indexOf(s.text[i]), 6);
      }
    } else {
      const bytes = s.bytes || [...Buffer.from(s.text, s.encoding || 'utf8')];
      put(4, 4); put(bytes.length, cb(8, 16, 16)); for (const b of bytes) put(b, 8);
    }
  }
  return bits;
}

function autoSegs(text) {
  if (/^\d+$/.test(text)) return [{ mode: 'num', text }];
  if ([...text].every((c) => ALNUM.includes(c))) return [{ mode: 'alnum', text }];
  return [{ mode: 'byte', text }];
}

function codewords(segs, v, ec) {
  const cap = T.dataCodewords(v, ec) * 8;
  const bits = bitsOf(segs, v);
  if (bits.length > cap) return null;
  for (let i = 0; i < 4 && bits.length < cap; i++) bits.push(0);
  while (bits.length % 8) bits.push(0);
  const data = [];
  for (let i = 0; i < bits.length; i += 8) data.push(parseInt(bits.slice(i, i + 8).join(''), 2));
  for (let pad = 0xEC; data.length < cap / 8; pad ^= 0xEC ^ 0x11) data.push(pad);
  const nb = T.NUM_BLOCKS[ec][v - 1], el = T.ECC_PER_BLOCK[ec][v - 1], total = T.totalCodewords(v);
  const nShort = nb - (total % nb), shortLen = Math.floor(total / nb);
  const blocks = []; let k = 0;
  for (let b = 0; b < nb; b++) {
    const dl = shortLen - el + (b < nShort ? 0 : 1), d = data.slice(k, k + dl); k += dl;
    blocks.push({ d, e: rsEncode(d, el) });
  }
  const out = [];
  for (let i = 0; i < shortLen - el + 1; i++) for (const b of blocks) if (i < b.d.length) out.push(b.d[i]);
  for (let i = 0; i < el; i++) for (const b of blocks) out.push(b.e[i]);
  return out;
}

const MASKS = [
  (x, y) => (x + y) % 2 === 0, (x, y) => y % 2 === 0, (x) => x % 3 === 0, (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0, (x, y) => (x * y) % 2 + (x * y) % 3 === 0,
  (x, y) => ((x * y) % 2 + (x * y) % 3) % 2 === 0, (x, y) => (((x + y) % 2) + (x * y) % 3) % 2 === 0,
];

function build(cw, v, ec, mask) {
  const size = T.sizeOf(v), mod = Array.from({ length: size }, () => new Array(size).fill(false)), fn = Array.from({ length: size }, () => new Array(size).fill(false));
  const set = (x, y, d) => { if (x >= 0 && y >= 0 && x < size && y < size) { mod[y][x] = d; fn[y][x] = true; } };
  for (let i = 0; i < size; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
  const finder = (cx, cy) => { for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) { const d = Math.max(Math.abs(dx), Math.abs(dy)); set(cx + dx, cy + dy, d !== 2 && d !== 4); } };
  finder(3, 3); finder(size - 4, 3); finder(3, size - 4);
  const pos = T.alignPositions(v);
  for (let i = 0; i < pos.length; i++) for (let j = 0; j < pos.length; j++) {
    if ((i === 0 && j === 0) || (i === 0 && j === pos.length - 1) || (i === pos.length - 1 && j === 0)) continue;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) set(pos[i] + dx, pos[j] + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
  }
  const drawFormat = (m) => {
    const bits = T.formatBits(T.EC_BITS[ec], m), b = (i) => ((bits >>> i) & 1) !== 0;
    for (let i = 0; i <= 5; i++) set(8, i, b(i));
    set(8, 7, b(6)); set(8, 8, b(7)); set(7, 8, b(8));
    for (let i = 9; i < 15; i++) set(14 - i, 8, b(i));
    for (let i = 0; i < 8; i++) set(size - 1 - i, 8, b(i));
    for (let i = 8; i < 15; i++) set(8, size - 15 + i, b(i));
    set(8, size - 8, true);
  };
  drawFormat(0);
  if (v >= 7) {
    const bits = T.versionBits(v);
    for (let i = 0; i < 18; i++) { const c = ((bits >>> i) & 1) !== 0, a = size - 11 + (i % 3), b = Math.floor(i / 3); set(a, b, c); set(b, a, c); }
  }
  let i = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < size; vert++) for (let j = 0; j < 2; j++) {
      const x = right - j, up = ((right + 1) & 2) === 0, y = up ? size - 1 - vert : vert;
      if (!fn[y][x] && i < cw.length * 8) { mod[y][x] = ((cw[i >>> 3] >>> (7 - (i & 7))) & 1) !== 0; i++; }
    }
  }
  const apply = (m) => { for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (!fn[y][x] && MASKS[m](x, y)) mod[y][x] = !mod[y][x]; };
  const penalty = () => {
    let p = 0, dark = 0;
    for (let a = 0; a < size; a++) for (const row of [true, false]) {
      let run = 1;
      for (let b = 1; b < size; b++) {
        const cur = row ? mod[a][b] : mod[b][a], prev = row ? mod[a][b - 1] : mod[b - 1][a];
        if (cur === prev) { run++; if (run === 5) p += 3; else if (run > 5) p++; } else run = 1;
      }
    }
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      if (mod[y][x]) dark++;
      if (x + 1 < size && y + 1 < size && mod[y][x] === mod[y][x + 1] && mod[y][x] === mod[y + 1][x] && mod[y][x] === mod[y + 1][x + 1]) p += 3;
    }
    return p + Math.floor(Math.abs(dark * 20 - size * size * 10) / (size * size)) * 10;
  };
  let best = mask;
  if (mask == null) { let bp = Infinity; for (let m = 0; m < 8; m++) { apply(m); const p = penalty(); if (p < bp) { bp = p; best = m; } apply(m); } }
  apply(best); drawFormat(best);
  return mod;
}

// encode(text | segments, { ec, version, mask }) -> mod[y][x] boolean. segments: [{ mode:'num'|'alnum'|'byte', text|bytes }, { eci }, { fnc1: true }]
function encode(input, { ec = 'M', version, mask } = {}) {
  const segs = typeof input === 'string' ? autoSegs(input) : input;
  let v = version || 1;
  for (; v <= 40; v++) { const cw = codewords(segs, v, ec); if (cw) return build(cw, v, ec, mask); if (version) break; }
  throw new Error('Nội dung quá dài cho mã QR');
}
const versionOf = (m) => (m.length - 17) / 4;

// ---------- Dựng ảnh ----------
function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const gauss = (r) => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r());

// Phép chiếu hình vuông đơn vị -> tứ giác (Heckbert), trả ma trận 3x3 [a..i]
function squareToQuad(q) {
  const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = q;   // (0,0) (1,0) (1,1) (0,1)
  const dx1 = x1 - x2, dx2 = x3 - x2, dx3 = x0 - x1 + x2 - x3, dy1 = y1 - y2, dy2 = y3 - y2, dy3 = y0 - y1 + y2 - y3;
  let a, b, c, d, e, f, g, h;
  if (Math.abs(dx3) < 1e-12 && Math.abs(dy3) < 1e-12) { a = x1 - x0; b = x2 - x1; c = x0; d = y1 - y0; e = y2 - y1; f = y0; g = 0; h = 0; }
  else {
    const den = dx1 * dy2 - dx2 * dy1;
    g = (dx3 * dy2 - dx2 * dy3) / den; h = (dx1 * dy3 - dx3 * dy1) / den;
    a = x1 - x0 + g * x1; b = x3 - x0 + h * x3; c = x0; d = y1 - y0 + g * y1; e = y3 - y0 + h * y3; f = y0;
  }
  return [a, b, c, d, e, f, g, h, 1];
}
function inv3([a, b, c, d, e, f, g, h, i]) {
  const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g, det = a * A + b * B + c * C;
  return [A, -(b * i - c * h), b * f - c * e, B, a * i - c * g, -(a * f - c * d), C, -(a * h - b * g), a * e - b * d].map((x) => x / det);
}

// render(mod, opts) -> { data, width, height }
//  scale px/ô, quiet ô viền trắng, rotate độ, persp (0..0.3) độ méo phối cảnh, tilt hướng méo (độ), margin px quanh mã,
//  noise σ nhiễu Gauss (mức xám), sp tỉ lệ điểm muối-tiêu, blur bán kính (px), lo/hi mức xám tối/sáng, grad độ lệch sáng (mức xám) theo chiều ngang, seed, ss siêu lấy mẫu
function render(mod, o = {}) {
  const { scale = 4, quiet = 4, rotate = 0, persp = 0, tilt = 0, margin = 20, noise = 0, sp = 0, blur = 0, lo = 20, hi = 235, grad = 0, seed = 1, ss = 3, bg = null } = o;
  const nx = mod[0].length, ny = mod.length, sw = (nx + 2 * quiet) * scale, sh = (ny + 2 * quiet) * scale, side = Math.min(sw, sh), rnd = rng(seed);
  // tứ giác của mã (tọa độ ảnh) trước khi xoay: hình vuông side x side, méo phối cảnh bằng cách dịch hai góc phải
  const k = persp * side;
  let quad = [[0, 0], [sw, 0], [sw, sh], [0, sh]];
  if (persp) {
    const t = (tilt * Math.PI) / 180;
    quad = [[0, 0], [sw, k * Math.sin(t) * 0.8], [sw - k * Math.cos(t), sh - k * 0.6], [k * 0.3, sh]];
  }
  const c = Math.cos((rotate * Math.PI) / 180), s = Math.sin((rotate * Math.PI) / 180), cx = sw / 2, cy = sh / 2;
  quad = quad.map(([x, y]) => [(x - cx) * c - (y - cy) * s, (x - cx) * s + (y - cy) * c]);
  const xs = quad.map((p) => p[0]), ys = quad.map((p) => p[1]);
  const minx = Math.min(...xs), miny = Math.min(...ys);
  quad = quad.map(([x, y]) => [x - minx + margin, y - miny + margin]);
  const W = Math.ceil(Math.max(...quad.map((p) => p[0])) + margin), H = Math.ceil(Math.max(...quad.map((p) => p[1])) + margin);
  const M = inv3(squareToQuad(quad));   // ảnh -> hình vuông đơn vị
  const g = new Float32Array(W * H);
  const bgv = bg == null ? hi : bg;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let acc = 0;
    for (let j = 0; j < ss; j++) for (let i = 0; i < ss; i++) {
      const X = x + (i + 0.5) / ss - 0.5, Y = y + (j + 0.5) / ss - 0.5, d = M[6] * X + M[7] * Y + M[8];
      const u = ((M[0] * X + M[1] * Y + M[2]) / d) * (nx + 2 * quiet) - quiet, v = ((M[3] * X + M[4] * Y + M[5]) / d) * (ny + 2 * quiet) - quiet;
      const inside = (M[0] * X + M[1] * Y + M[2]) / d >= 0 && (M[0] * X + M[1] * Y + M[2]) / d < 1 && (M[3] * X + M[4] * Y + M[5]) / d >= 0 && (M[3] * X + M[4] * Y + M[5]) / d < 1;
      const ui = Math.floor(u), vi = Math.floor(v);
      const dark = inside && ui >= 0 && vi >= 0 && ui < nx && vi < ny && mod[vi][ui];
      acc += dark ? lo : inside ? hi : bgv;
    }
    g[y * W + x] = acc / (ss * ss);
  }
  let img = g;
  if (blur > 0) {   // làm mờ hộp tách rời, bán kính nguyên
    const r = Math.max(1, Math.round(blur)), tmp = new Float32Array(W * H), out = new Float32Array(W * H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { let a = 0, cnt = 0; for (let d = -r; d <= r; d++) { const xx = x + d; if (xx >= 0 && xx < W) { a += img[y * W + xx]; cnt++; } } tmp[y * W + x] = a / cnt; }
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { let a = 0, cnt = 0; for (let d = -r; d <= r; d++) { const yy = y + d; if (yy >= 0 && yy < H) { a += tmp[yy * W + x]; cnt++; } } out[y * W + x] = a / cnt; }
    img = out;
  }
  const data = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let v = img[y * W + x] + grad * (x / W - 0.5) * 2;
    if (noise) v += gauss(rnd) * noise;
    if (sp && rnd() < sp) v = rnd() < 0.5 ? 0 : 255;
    const o4 = (y * W + x) * 4; data[o4] = data[o4 + 1] = data[o4 + 2] = v; data[o4 + 3] = 255;
  }
  return { data, width: W, height: H };
}

// Làm hỏng ngẫu nhiên n mô-đun dữ liệu (không đụng mẫu chức năng) để thử sửa lỗi Reed-Solomon
function damage(mod, n, seed = 1) {
  const r = rng(seed), size = mod.length, v = versionOf(mod), out = mod.map((row) => row.slice());
  const fn = Array.from({ length: size }, () => new Array(size).fill(false));
  const mark = (x0, y0, w, h) => { for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) if (x >= 0 && y >= 0 && x < size && y < size) fn[y][x] = true; };
  mark(0, 0, 9, 9); mark(size - 8, 0, 8, 9); mark(0, size - 8, 9, 8); mark(6, 0, 1, size); mark(0, 6, size, 1);
  const pos = T.alignPositions(v);
  for (let i = 0; i < pos.length; i++) for (let j = 0; j < pos.length; j++) { if ((i === 0 && j === 0) || (i === 0 && j === pos.length - 1) || (i === pos.length - 1 && j === 0)) continue; mark(pos[i] - 2, pos[j] - 2, 5, 5); }
  if (v >= 7) { mark(size - 11, 0, 3, 6); mark(0, size - 11, 6, 3); }
  let done = 0;
  while (done < n) { const x = Math.floor(r() * size), y = Math.floor(r() * size); if (fn[y][x]) continue; fn[y][x] = true; out[y][x] = !out[y][x]; done++; }
  return out;
}

module.exports = { encode, render, damage, versionOf, rng, MASKS };
