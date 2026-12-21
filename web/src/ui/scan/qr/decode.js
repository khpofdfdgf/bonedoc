// Bộ giải mã mã QR thuần JS (không thư viện). Dùng trong Web Worker của Scanner và trong kiểm thử.
//   decodeQR({ data: RGBA | xám, width, height }, { invert }) -> { text, bytes, version, ecLevel } | null
// Quy trình: ảnh xám -> nhị phân (3 cách) -> mẫu định vị -> bộ ba -> ước lượng phiên bản -> phép biến đổi phối cảnh
// (3 mẫu định vị + các mẫu căn chỉnh tìm được) -> lấy mẫu lưới -> BCH định dạng/phiên bản -> bỏ mặt nạ -> Reed-Solomon -> đoạn dữ liệu.
import { toGray, binaryGlobal, binaryLocal } from './binarize.js';
import { findFinders } from './finder.js';
import { decodeGrid, readVersionInfo } from './grid.js';
import { alignPositions, sizeOf } from './tables.js';

// Giải hệ tuyến tính n x n (khử Gauss, chọn trụ). Trả null nếu suy biến.
function solve(M, n) {
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    if (Math.abs(M[p][c]) < 1e-12) return null;
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = M[r][c] / M[c][c];
      if (f) for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
    }
  }
  return M.map((row, i) => row[n] / row[i]);
}

// Phép chiếu từ tọa độ mô-đun sang tọa độ ảnh, khớp bình phương tối thiểu trên ≥ 4 cặp điểm [u, v, X, Y]
export function fitHomography(pairs) {
  const A = Array.from({ length: 8 }, () => new Array(9).fill(0));
  for (const [x, y, X, Y] of pairs) {
    const r1 = [x, y, 1, 0, 0, 0, -x * X, -y * X, X], r2 = [0, 0, 0, x, y, 1, -x * Y, -y * Y, Y];
    for (const r of [r1, r2]) for (let i = 0; i < 8; i++) { for (let j = 0; j < 9; j++) A[i][j] += r[i] * r[j]; }
  }
  const h = solve(A, 8);
  return h && h.every(Number.isFinite) ? h : null;
}
const proj = (h, x, y) => { const d = h[6] * x + h[7] * y + 1; return [(h[0] * x + h[1] * y + h[2]) / d, (h[3] * x + h[4] * y + h[5]) / d]; };

function pixel(bin, w, h, X, Y) {
  const x = Math.round(X), y = Math.round(Y);
  return x < 0 || y < 0 || x >= w || y >= h ? -1 : bin[y * w + x];
}

// Điểm khớp mẫu căn chỉnh 5x5 (viền tối, vòng sáng, tâm tối) tâm tại (u, v) trong tọa độ mô-đun
function alignScore(bin, w, h, H, u, v) {
  let s = 0;
  for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
    const want = Math.max(Math.abs(dx), Math.abs(dy)) !== 1 ? 1 : 0;
    const [X, Y] = proj(H, u + dx, v + dy);
    if (pixel(bin, w, h, X, Y) === want) s++;
  }
  return s;
}
// Tìm tâm mẫu căn chỉnh gần (u, v): trả [u', v'] tọa độ mô-đun (theo H hiện tại) hoặc null
function findAlignment(bin, w, h, H, u, v, radius) {
  let best = 0, bu = u, bv = v;
  for (let dv = -radius; dv <= radius + 1e-9; dv += 0.25) for (let du = -radius; du <= radius + 1e-9; du += 0.25) {
    const s = alignScore(bin, w, h, H, u + du, v + dv) - 0.05 * (Math.abs(du) + Math.abs(dv));
    if (s > best) { best = s; bu = u + du; bv = v + dv; }
  }
  return best >= 21 ? [bu, bv] : null;
}

function sampleGrid(bin, w, h, H, size) {
  const g = new Uint8Array(size * size);
  const o = [[0, 0], [0.25, 0], [-0.25, 0], [0, 0.25], [0, -0.25]];
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
    let dark = 0;
    for (const [a, b] of o) { const [X, Y] = proj(H, i + 0.5 + a, j + 0.5 + b); if (pixel(bin, w, h, X, Y) === 1) dark++; }
    g[j * size + i] = dark >= 3 ? 1 : 0;
  }
  return g;
}

// Thử một phiên bản cho một bộ ba (A: góc trên trái, B: trên phải, C: dưới trái). Trả kết quả hoặc null; hoặc { retry: phiênBảnKhác }.
function tryVersion(bin, w, h, A, B, C, v) {
  const size = sizeOf(v), e = size - 3.5;
  const D = [B.x + C.x - A.x, B.y + C.y - A.y];
  const base = [[3.5, 3.5, A.x, A.y], [e, 3.5, B.x, B.y], [3.5, e, C.x, C.y], [e, e, D[0], D[1]]];
  let H = fitHomography(base);
  if (!H) return null;
  const plain = H;
  if (v >= 2) {
    const pos = alignPositions(v), last = pos[pos.length - 1] + 0.5;
    const first = findAlignment(bin, w, h, H, last, last, 3);
    if (first) {
      const pairs = [base[0], base[1], base[2]];
      const [X, Y] = proj(H, first[0], first[1]);
      pairs.push([last, last, X, Y]);
      let H1 = fitHomography(pairs);
      if (H1) {
        // các mẫu căn chỉnh còn lại (phiên bản ≥ 7 có nhiều mẫu): tìm theo H1 rồi khớp lại
        if (pos.length > 2) {
          for (let i = 0; i < pos.length; i++) for (let j = 0; j < pos.length; j++) {
            if ((i === 0 && j === 0) || (i === 0 && j === pos.length - 1) || (i === pos.length - 1 && j === 0) || (i === pos.length - 1 && j === pos.length - 1)) continue;
            const u = pos[i] + 0.5, vv = pos[j] + 0.5, f = findAlignment(bin, w, h, H1, u, vv, 1.5);
            if (f) { const [px, py] = proj(H1, f[0], f[1]); pairs.push([u, vv, px, py]); }
          }
          H1 = fitHomography(pairs) || H1;
        }
        H = H1;
      }
    }
  }
  for (const Hh of H === plain ? [H] : [H, plain]) {
    const g = sampleGrid(bin, w, h, Hh, size);
    if (v >= 7) {
      const iv = readVersionInfo(g, size);
      if (iv && iv !== v) return { retry: iv };
    }
    const r = decodeGrid(g, size);
    if (r) return r;
  }
  return null;
}

// Chọn bộ ba mẫu định vị khả dĩ, tốt nhất trước. Trả danh sách { A, B, C, m } (A = góc vuông).
function triples(cands) {
  const c = cands.slice(0, 12), out = [];
  const d = (p, q) => Math.hypot(p.x - q.x, p.y - q.y);
  for (let i = 0; i < c.length; i++) for (let j = i + 1; j < c.length; j++) for (let k = j + 1; k < c.length; k++) {
    const t = [c[i], c[j], c[k]];
    const ms = t.map((p) => p.m), mr = Math.max(...ms) / Math.min(...ms);
    if (mr > 1.7) continue;
    // A = đỉnh đối diện cạnh dài nhất
    const dd = [d(t[1], t[2]), d(t[0], t[2]), d(t[0], t[1])];
    const ia = dd.indexOf(Math.max(...dd));
    const A = t[ia], P = t[(ia + 1) % 3], Q = t[(ia + 2) % 3];
    const a = d(A, P), b = d(A, Q), hyp = dd[ia];
    if (Math.min(a, b) / Math.max(a, b) < 0.6) continue;
    const ang = (a * a + b * b - hyp * hyp) / (2 * a * b);   // cos góc tại A
    if (Math.abs(ang) > 0.35) continue;
    let B = P, C = Q;
    if ((B.x - A.x) * (C.y - A.y) - (B.y - A.y) * (C.x - A.x) < 0) { B = Q; C = P; }
    const score = Math.abs(a - b) / Math.max(a, b) + Math.abs(ang) + (mr - 1) * 0.5 - Math.min(...t.map((p) => p.n)) * 0.002;
    out.push({ A, B, C, a, b, score, ms });
  }
  return out.sort((p, q) => p.score - q.score).slice(0, 6);
}

function decodeBinary(bin, w, h) {
  const cands = findFinders(bin, w, h);
  if (cands.length < 3) return null;
  const tried = new Set();
  for (const t of triples(cands)) {
    // kích thước mô-đun thật = độ dài quét / 7 * max(|cos|,|sin|) của hướng cạnh AB
    const ang = Math.atan2(t.B.y - t.A.y, t.B.x - t.A.x), k = Math.max(Math.abs(Math.cos(ang)), Math.abs(Math.sin(ang)));
    const m = ((t.ms[0] + t.ms[1] + t.ms[2]) / 3) * k;
    const dim = (t.a + t.b) / 2 / m + 7;
    const est = Math.max(1, Math.min(40, Math.round((dim - 17) / 4)));
    const order = [est, est + 1, est - 1, est + 2, est - 2].filter((v) => v >= 1 && v <= 40);
    for (let n = 0; n < order.length; n++) {
      const v = order[n], key = `${Math.round(t.A.x)},${Math.round(t.A.y)},${v}`;
      if (tried.has(key)) continue;
      tried.add(key);
      let r = tryVersion(bin, w, h, t.A, t.B, t.C, v);
      if (r && r.retry) {   // thông tin phiên bản trong ảnh nói phiên bản khác: thử lại đúng phiên bản đó
        const k2 = `${Math.round(t.A.x)},${Math.round(t.A.y)},${r.retry}`;
        if (tried.has(k2)) r = null; else { tried.add(k2); r = tryVersion(bin, w, h, t.A, t.B, t.C, r.retry); }
      }
      if (r && r.text !== undefined) return r;
    }
  }
  return null;
}

export function decodeQR(img, opts = {}) {
  const { width: w, height: h } = img;
  if (!(w >= 21 && h >= 21)) return null;
  const gray = toGray(img.data, w, h);
  const win = (d) => Math.max(15, ((Math.round(Math.min(w, h) / d)) | 1));
  const passes = [() => binaryLocal(gray, w, h, win(8)), () => binaryGlobal(gray), () => binaryLocal(gray, w, h, win(4))];
  for (const mk of passes) {
    let bin = mk();
    let r = decodeBinary(bin, w, h);
    if (r) return r;
    if (opts.invert) {
      bin = bin.map((x) => 1 - x);
      r = decodeBinary(bin, w, h);
      if (r) return r;
    }
  }
  return null;
}
