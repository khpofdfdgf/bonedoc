// Đọc mã vạch một chiều từ ảnh: EAN-13, EAN-8, UPC-A, Code 128. Không thư viện.
//   decode1D({ data: RGBA | xám, width, height }, formats?) -> { text, format } | null
//   formats: mảng trong ['ean_13', 'ean_8', 'upc_a', 'code_128'] (mặc định: cả bốn)
// Quét nhiều đường thẳng (góc 0/90 độ và nghiêng), mỗi đường: làm mịn, ngưỡng thích nghi, cạnh dưới điểm ảnh -> độ rộng vạch -> giải mã
// cả hai chiều. Chữ số kiểm tra EAN/UPC và chữ số kiểm tra Code 128 bắt buộc đúng.
import { toGray } from './qr/binarize.js';
import { CODE128, START_A, START_B, START_C, STOP, FNC1 } from './code128.js';
import { gtinOk } from './gs1.js';

// ---- bảng EAN (bit từng mô-đun, 1 = vạch) ----
const L_CODE = ['0001101', '0011001', '0010011', '0111101', '0100011', '0110001', '0101111', '0111011', '0110111', '0001011'];
const R_CODE = L_CODE.map((s) => [...s].map((b) => (b === '1' ? '0' : '1')).join(''));
const G_CODE = R_CODE.map((s) => [...s].reverse().join(''));
const PARITY = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL'];
const runsOf = (bits) => { const r = []; let i = 0; while (i < bits.length) { let j = i; while (j < bits.length && bits[j] === bits[i]) j++; r.push(j - i); i = j; } return r; };
// Mỗi mẫu 7 mô-đun = 4 độ rộng. Mã trái bắt đầu bằng khoảng trống, mã phải bằng vạch.
const LT = L_CODE.map(runsOf), GT = G_CODE.map(runsOf), RT = R_CODE.map(runsOf);

const err4 = (w, pat) => { let e = 0; for (let i = 0; i < 4; i++) e += Math.abs(w[i] - pat[i]); return e; };
function digit(runs, at, tables) {
  const w = runs.slice(at, at + 4), s = w[0] + w[1] + w[2] + w[3], n = w.map((x) => (x * 7) / s);
  let best = null;
  for (const [kind, tb] of tables) for (let d = 0; d < 10; d++) { const e = err4(n, tb[d]); if (!best || e < best.e) best = { d, kind, e }; }
  return best && best.e <= 1.5 ? best : null;
}
function guardOk(runs, at, count, m) {
  for (let i = 0; i < count; i++) { const x = runs[at + i] / m; if (x < 0.45 || x > 1.9) return false; }
  return true;
}

// runs: độ rộng liên tiếp, bars[i] = true nếu phần i là vạch. Trả { text, format } hoặc null.
export function ean(runs, bars, want) {
  const n = runs.length;
  for (let i = 1; i + 42 < n; i++) {
    if (!bars[i]) continue;
    const m = (runs[i] + runs[i + 1] + runs[i + 2]) / 3;
    if (!guardOk(runs, i, 3, m) || runs[i - 1] < m * 2.5) continue;   // vùng trắng trước mã
    for (const kind of ['13', '8']) {
      const nd = kind === '13' ? 6 : 4;
      if (i + 3 + nd * 4 * 2 + 5 + 3 > n) continue;
      if (!want.has(kind === '13' ? 'ean_13' : 'ean_8') && !(kind === '13' && want.has('upc_a'))) continue;
      let at = i + 3, digits = '', parity = '', ok = true;
      for (let k = 0; k < nd && ok; k++, at += 4) {
        const r = digit(runs, at, kind === '13' ? [['L', LT], ['G', GT]] : [['L', LT]]);
        if (!r) ok = false; else { digits += r.d; parity += r.kind; }
      }
      if (!ok || !guardOk(runs, at, 5, m)) continue;
      at += 5;
      for (let k = 0; k < nd && ok; k++, at += 4) { const r = digit(runs, at, [['R', RT]]); if (!r) ok = false; else digits += r.d; }
      if (!ok || !guardOk(runs, at, 3, m)) continue;
      let text = digits;
      if (kind === '13') { const f = PARITY.indexOf(parity); if (f < 0) continue; text = f + digits; }
      if (!gtinOk(text)) continue;
      if (kind === '8') return { text, format: 'ean_8' };
      if (text[0] === '0' && want.has('upc_a')) return { text: text.slice(1), format: 'upc_a' };
      if (want.has('ean_13')) return { text, format: 'ean_13' };
    }
  }
  return null;
}

// ---- Code 128 ----
const C128 = CODE128.slice(0, 106).map((s) => [...s].map(Number));
const C128_STOP = [...CODE128[STOP]].map(Number);
function sym6(runs, at) {
  const w = runs.slice(at, at + 6), s = w.reduce((a, b) => a + b, 0), n = w.map((x) => (x * 11) / s);
  let best = -1, be = 1e9;
  for (let v = 0; v < 106; v++) { let e = 0; for (let k = 0; k < 6; k++) e += Math.abs(n[k] - C128[v][k]); if (e < be) { be = e; best = v; } }
  return be <= 2.4 ? best : -1;
}
function stopOk(runs, at) {
  if (at + 7 > runs.length) return false;
  const w = runs.slice(at, at + 7), s = w.reduce((a, b) => a + b, 0), n = w.map((x) => (x * 13) / s);
  let e = 0; for (let k = 0; k < 7; k++) e += Math.abs(n[k] - C128_STOP[k]);
  return e <= 2.6;
}
export function code128(runs, bars) {
  const n = runs.length;
  for (let i = 1; i + 19 < n; i++) {
    if (!bars[i]) continue;
    const s0 = sym6(runs, i);
    if (s0 < START_A || s0 > START_C) continue;
    const m = (runs[i] + runs[i + 1] + runs[i + 2] + runs[i + 3] + runs[i + 4] + runs[i + 5]) / 11;
    if (runs[i - 1] < m * 3) continue;
    const syms = [s0]; let at = i + 6, done = false;
    while (at + 6 <= n) {
      if (stopOk(runs, at)) { done = true; break; }
      const v = sym6(runs, at);
      if (v < 0) break;
      syms.push(v); at += 6;
    }
    if (!done || syms.length < 3) continue;
    let sum = syms[0];
    for (let k = 1; k < syms.length - 1; k++) sum += k * syms[k];
    if (sum % 103 !== syms[syms.length - 1]) continue;
    const text = c128Text(syms.slice(0, -1));
    if (text != null) return { text, format: 'code_128' };
  }
  return null;
}
function c128Text(syms) {
  let set = syms[0] === START_A ? 'A' : syms[0] === START_B ? 'B' : 'C', out = '', shift = false, up = false;
  const first = syms.length > 1 && syms[1] === FNC1;
  for (let k = 1; k < syms.length; k++) {
    const v = syms[k];
    if (v === FNC1) { if (!(first && k === 1)) out += '\u001d'; continue; }
    let cur = set; if (shift) { cur = set === 'A' ? 'B' : 'A'; shift = false; }
    if (cur === 'C') {
      if (v < 100) out += String(v).padStart(2, '0'); else if (v === 100) set = 'B'; else if (v === 101) set = 'A'; else return null;
    } else if (v < 96) {
      const code = cur === 'A' ? (v < 64 ? v + 32 : v - 64) : v + 32;
      out += String.fromCharCode(up ? code + 128 : code); up = false;
    } else if (v === 98) shift = true;
    else if (v === 99) set = 'C';
    else if (v === 100) { if (cur === 'A') set = 'B'; else up = true; }
    else if (v === 101) { if (cur === 'B') set = 'A'; else up = true; }
    else if (v >= 96 && v <= 97) { /* FNC2/FNC3: bỏ qua */ }
    else return null;
  }
  return (first ? ']C1' : '') + out;
}

// ---- Quét đường thẳng ----
export function lineRuns(vals, median = false) {
  const n = vals.length;
  if (n < 30) return null;
  // làm mịn [1 2 1]/4; median = true: lọc trung vị 3 trước (khử điểm muối-tiêu, nhưng làm hẹp vạch 1-2 px nên chỉ thử ở lượt hai)
  const a = new Float32Array(n), b = new Float32Array(n);
  for (let i = 0; i < n; i++) { const p = vals[Math.max(0, i - 1)], q = vals[i], r = vals[Math.min(n - 1, i + 1)]; a[i] = median ? Math.max(Math.min(p, q), Math.min(Math.max(p, q), r)) : q; }
  for (let i = 0; i < n; i++) b[i] = (a[Math.max(0, i - 1)] + 2 * a[i] + a[Math.min(n - 1, i + 1)]) / 4;
  // ngưỡng cục bộ: giữa min và max trong cửa sổ
  const W = Math.max(24, Math.floor(n / 5)), thr = new Float32Array(n), rng = new Float32Array(n);
  const step = Math.max(1, W >> 2);
  for (let c = 0; c < n; c += step) {
    let lo = 255, hi = 0;
    for (let i = Math.max(0, c - W); i < Math.min(n, c + W + 1); i++) { if (b[i] < lo) lo = b[i]; if (b[i] > hi) hi = b[i]; }
    for (let i = c; i < Math.min(n, c + step); i++) { thr[i] = (lo + hi) / 2; rng[i] = hi - lo; }
  }
  const edges = []; let state = null;
  for (let i = 0; i < n; i++) {
    if (rng[i] < 40) { state = null; continue; }   // vùng phẳng: không có mã
    const dark = b[i] < thr[i];
    if (state === null) { state = dark; continue; }
    if (dark !== state) {
      const p = b[i - 1], q = b[i], t = Math.abs(q - p) < 1e-6 ? 0.5 : (thr[i] - p) / (q - p);
      edges.push({ x: i - 1 + Math.min(1, Math.max(0, t)), toDark: dark });
      state = dark;
    }
  }
  if (edges.length < 12) return null;
  const runs = [], bars = [];
  for (let i = 0; i + 1 < edges.length; i++) { runs.push(edges[i + 1].x - edges[i].x); bars.push(edges[i].toDark); }
  // vùng trắng hai đầu mã không có cạnh: thêm đoạn trắng rất dài để bộ giải mã kiểm tra được vùng trắng yên tĩnh
  runs.unshift(1e6); bars.unshift(false); runs.push(1e6); bars.push(false);
  return { runs, bars };
}

function lines(w, h) {
  const out = [], D = Math.hypot(w, h), half = Math.min(w, h) * 0.47, N = 15;
  for (const deg of [0, 90, 8, -8, 98, 82, 20, -20, 110, 70, 35, -35, 55, 125]) {
    const t = (deg * Math.PI) / 180, dx = Math.cos(t), dy = Math.sin(t), nx = -dy, ny = dx;
    for (let k = 0; k < N; k++) {
      const off = ((k - (N - 1) / 2) / ((N - 1) / 2)) * half * (Math.abs(deg % 90) > 5 ? 0.8 : 1), cx = w / 2 + nx * off, cy = h / 2 + ny * off;
      out.push({ cx, cy, dx, dy, half: D / 2 });
    }
  }
  return out;
}

export function decode1D(img, formats) {
  const { width: w, height: h } = img;
  if (!(w >= 20 && h >= 20)) return null;
  const want = new Set(formats && formats.length ? formats : ['ean_13', 'ean_8', 'upc_a', 'code_128']);
  const doEan = want.has('ean_13') || want.has('ean_8') || want.has('upc_a'), doC128 = want.has('code_128');
  if (!doEan && !doC128) return null;
  const gray = toGray(img.data, w, h);
  const at = (x, y) => {   // nội suy song tuyến
    const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0;
    const g = (xx, yy) => gray[Math.min(h - 1, Math.max(0, yy)) * w + Math.min(w - 1, Math.max(0, xx))];
    return (g(x0, y0) * (1 - fx) + g(x0 + 1, y0) * fx) * (1 - fy) + (g(x0, y0 + 1) * (1 - fx) + g(x0 + 1, y0 + 1) * fx) * fy;
  };
  const axis = (l) => Math.abs(l.dx) > 0.999 || Math.abs(l.dy) > 0.999;
  for (const l of lines(w, h)) {
    const vals = [];
    for (let s = -Math.ceil(l.half); s <= Math.ceil(l.half); s++) {
      const x = l.cx + l.dx * s, y = l.cy + l.dy * s;
      if (x < 0 || y < 0 || x > w - 1 || y > h - 1) { if (vals.length) break; continue; }
      vals.push(axis(l) ? gray[Math.round(y) * w + Math.round(x)] : at(x, y));
    }
    for (const median of [false, true]) {
      const lr = lineRuns(vals, median);
      if (!lr) continue;
      const { runs, bars } = lr;
      const rev = runs.slice().reverse(), revBars = bars.slice().reverse();
      for (const [r, b] of [[runs, bars], [rev, revBars]]) {
        const res = (doEan && ean(r, b, want)) || (doC128 && code128(r, b));
        if (res) return res;
      }
    }
  }
  return null;
}
