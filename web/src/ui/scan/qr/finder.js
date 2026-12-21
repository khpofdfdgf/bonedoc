// Tìm mẫu định vị QR (tỉ lệ 1:1:3:1:1) trên ảnh nhị phân (1 = tối): quét hàng, kiểm tra chéo theo cột rồi theo hàng.

// Kiểm tra 5 đoạn có đúng tỉ lệ 1:1:3:1:1 (dung sai theo độ mờ). Trả tổng độ dài hoặc 0.
function ratioOk(c) {
  const total = c[0] + c[1] + c[2] + c[3] + c[4];
  if (total < 7) return 0;
  const m = total / 7, tol = m * 0.7;
  if (Math.abs(c[0] - m) > tol || Math.abs(c[1] - m) > tol || Math.abs(c[3] - m) > tol || Math.abs(c[4] - m) > tol) return 0;
  if (Math.abs(c[2] - 3 * m) > 3 * tol * 0.75) return 0;
  return total;
}

// Đếm 5 đoạn quanh (x, y) theo hướng (dx, dy): tối (giữa) -> sáng -> tối về hai phía. Trả { c, centerShift } hoặc null.
function crossRuns(bin, w, h, x, y, dx, dy) {
  const at = (i) => { const xx = x + dx * i, yy = y + dy * i; return xx < 0 || yy < 0 || xx >= w || yy >= h ? -1 : bin[yy * w + xx]; };
  if (at(0) !== 1) return null;
  const c = [0, 0, 0, 0, 0];
  let i = 0;
  while (at(i) === 1) { c[2]++; i++; } const fwdMid = i;
  while (at(i) === 0) { c[3]++; i++; }
  while (at(i) === 1) { c[4]++; i++; }
  if (c[3] === 0 || c[4] === 0) return null;
  i = -1;
  while (at(i) === 1) { c[2]++; i--; } const backMid = i;
  while (at(i) === 0) { c[1]++; i--; }
  while (at(i) === 1) { c[0]++; i--; }
  if (c[1] === 0 || c[0] === 0) return null;
  // vị trí tâm so với điểm đầu: giữa đoạn tối giữa
  const centerShift = (fwdMid + backMid) / 2;   // trung điểm của [backMid+1, fwdMid-1]
  return { c, centerShift };
}

export function findFinders(bin, w, h) {
  const cands = [];
  const merge = (x, y, m, tot) => {
    for (const k of cands) {
      if (Math.abs(k.x - x) <= k.m * 1.2 && Math.abs(k.y - y) <= k.m * 1.2 && k.m / m < 1.8 && m / k.m < 1.8) {
        const n = k.n; k.x = (k.x * n + x) / (n + 1); k.y = (k.y * n + y) / (n + 1); k.m = (k.m * n + m) / (n + 1); k.tot = (k.tot * n + tot) / (n + 1); k.n = n + 1; return;
      }
    }
    cands.push({ x, y, m, tot, n: 1 });
  };
  const lens = [], starts = [];
  for (let y = 0; y < h; y++) {
    lens.length = 0; starts.length = 0;
    let first = bin[y * w], run = 1, st = 0;
    for (let x = 1; x < w; x++) {
      if (bin[y * w + x] !== bin[y * w + x - 1]) { lens.push(run); starts.push(st); run = 1; st = x; } else run++;
    }
    lens.push(run); starts.push(st);
    for (let i = first === 1 ? 0 : 1; i + 4 < lens.length; i += 2) {
      const c = [lens[i], lens[i + 1], lens[i + 2], lens[i + 3], lens[i + 4]];
      if (!ratioOk(c)) continue;
      const cx = Math.round(starts[i + 2] + lens[i + 2] / 2 - 0.5);
      const v = crossRuns(bin, w, h, cx, y, 0, 1);
      if (!v) continue;
      const vt = ratioOk(v.c); if (!vt) continue;
      const cy = Math.round(y + v.centerShift);
      // kiểm tra lại theo hàng tại cy
      const hz = crossRuns(bin, w, h, cx, cy, 1, 0);
      if (!hz) continue;
      const ht = ratioOk(hz.c); if (!ht) continue;
      if (ht / vt > 1.6 || vt / ht > 1.6) continue;
      const fx = cx + hz.centerShift, fy = cy;
      const tot = (ht + vt) / 2;
      merge(fx, fy, tot / 7, tot);
    }
  }
  return cands.filter((k) => k.n >= 2).sort((a, b) => b.n - a.n);
}
