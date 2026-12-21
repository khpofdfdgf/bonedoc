// Ảnh RGBA -> ảnh xám -> ảnh nhị phân (1 = tối). Hai cách: ngưỡng toàn cục Otsu và ngưỡng thích nghi theo trung bình cục bộ (ảnh tích phân).

export function toGray(data, w, h) {
  const n = w * h;
  if (data.length === n) return data instanceof Uint8Array ? data : Uint8Array.from(data);
  const g = new Uint8Array(n);
  for (let i = 0, j = 0; i < n; i++, j += 4) g[i] = (data[j] * 77 + data[j + 1] * 150 + data[j + 2] * 29) >> 8;
  return g;
}

export function otsu(gray) {
  const hist = new Uint32Array(256);
  for (let i = 0; i < gray.length; i++) hist[gray[i]]++;
  const total = gray.length;
  let sum = 0;
  for (let t = 0; t < 256; t++) sum += t * hist[t];
  let sumB = 0, wB = 0, best = 0, thr = 127;
  for (let t = 0; t < 256; t++) {
    wB += hist[t]; if (!wB) continue;
    const wF = total - wB; if (!wF) break;
    sumB += t * hist[t];
    const mB = sumB / wB, mF = (sum - sumB) / wF, v = wB * wF * (mB - mF) * (mB - mF);
    if (v > best) { best = v; thr = t; }
  }
  return thr + 0.5;
}

export function binaryGlobal(gray) {
  const t = otsu(gray), out = new Uint8Array(gray.length);
  for (let i = 0; i < gray.length; i++) out[i] = gray[i] < t ? 1 : 0;
  return out;
}

// Ngưỡng = trung bình trong cửa sổ win x win. Cửa sổ gần như phẳng (độ lệch chuẩn nhỏ) dùng ngưỡng toàn cục.
export function binaryLocal(gray, w, h, win) {
  const W = w + 1, S = new Float64Array(W * (h + 1)), Q = new Float64Array(W * (h + 1));
  for (let y = 0; y < h; y++) {
    let rs = 0, rq = 0;
    for (let x = 0; x < w; x++) {
      const v = gray[y * w + x]; rs += v; rq += v * v;
      S[(y + 1) * W + x + 1] = S[y * W + x + 1] + rs;
      Q[(y + 1) * W + x + 1] = Q[y * W + x + 1] + rq;
    }
  }
  const half = win >> 1, tg = otsu(gray), out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - half), y1 = Math.min(h, y + half + 1);
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - half), x1 = Math.min(w, x + half + 1), n = (x1 - x0) * (y1 - y0);
      const s = S[y1 * W + x1] - S[y0 * W + x1] - S[y1 * W + x0] + S[y0 * W + x0];
      const mean = s / n;
      const q = Q[y1 * W + x1] - Q[y0 * W + x1] - Q[y1 * W + x0] + Q[y0 * W + x0];
      const sd = Math.sqrt(Math.max(0, q / n - mean * mean));
      out[y * w + x] = gray[y * w + x] < (sd < 10 ? tg : mean) ? 1 : 0;
    }
  }
  return out;
}
