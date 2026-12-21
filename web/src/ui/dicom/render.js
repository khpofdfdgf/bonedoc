// Chuẩn hóa khung đã giải (parse.js) và áp cửa sổ WL/WW thành RGBA. Hàm thuần, dùng chung DicomViewer và ImageViewer.
// Khung chuẩn hóa: { kind: 'mono', rows, cols, px, slope, icpt, min, max, inv, wc, ww, spacing }
//               hoặc { kind: 'rgba', rows, cols, px: Uint8ClampedArray(RGBA), spacing }

export const CT_PRESETS = [
  { key: 'lung', label: 'CT phổi', wc: -600, ww: 1500 },
  { key: 'mediastinum', label: 'CT trung thất', wc: 40, ww: 400 },
  { key: 'bone', label: 'CT xương', wc: 300, ww: 1500 },
  { key: 'brain', label: 'CT não', wc: 40, ww: 80 },
];

function bitmapToRgba(bmp) {
  const w = bmp.width, h = bmp.height;
  const cv = typeof OffscreenCanvas === 'function' ? new OffscreenCanvas(w, h) : Object.assign(document.createElement('canvas'), { width: w, height: h });
  const ctx = cv.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(bmp, 0, 0);
  const d = ctx.getImageData(0, 0, w, h);
  if (typeof bmp.close === 'function') bmp.close();
  return { rows: h, cols: w, px: d.data };
}

// dec: kết quả decodeFrames; trả Promise<khung chuẩn hóa>. Ném lỗi (tiếng Việt) nếu khung không giải được.
export async function normalizeFrame(dec, i) {
  const spacing = dec.pixelSpacing || null;
  const raw = dec.frames[i];
  if (dec.kind === 'bitmap') {
    const b = bitmapToRgba(await raw);
    return { kind: 'rgba', ...b, spacing };
  }
  if (dec.kind === 'rgb') {
    const n = dec.rows * dec.cols, px = new Uint8ClampedArray(n * 4);
    for (let k = 0; k < n; k++) { px[k * 4] = raw[k * 3]; px[k * 4 + 1] = raw[k * 3 + 1]; px[k * 4 + 2] = raw[k * 3 + 2]; px[k * 4 + 3] = 255; }
    return { kind: 'rgba', rows: dec.rows, cols: dec.cols, px, spacing };
  }
  let lo = Infinity, hi = -Infinity;
  for (let k = 0; k < raw.length; k++) { const v = raw[k]; if (v < lo) lo = v; if (v > hi) hi = v; }
  if (!raw.length) { lo = 0; hi = 1; }
  const slope = dec.slope || 1, icpt = dec.intercept || 0;
  let a = lo * slope + icpt, b = hi * slope + icpt;
  if (a > b) [a, b] = [b, a];
  const hasWin = Number.isFinite(dec.windowCenter) && Number.isFinite(dec.windowWidth) && dec.windowWidth > 0;
  return {
    kind: 'mono', rows: dec.rows, cols: dec.cols, px: raw, slope, icpt, min: a, max: b, inv: dec.inverted, spacing,
    wc: hasWin ? dec.windowCenter : (a + b) / 2, ww: hasWin ? dec.windowWidth : Math.max(1, b - a),
  };
}

export const frameBytes = (f) => f.px.byteLength + 64;

// Ghi RGBA vào out (Uint8ClampedArray rows*cols*4). invert: đảo màu theo người dùng (cộng với MONOCHROME1).
export function renderFrame(f, wc, ww, invert, out) {
  const n = f.rows * f.cols;
  if (f.kind === 'rgba') {
    if (!invert) { out.set(f.px); return; }
    for (let i = 0; i < n * 4; i += 4) { out[i] = 255 - f.px[i]; out[i + 1] = 255 - f.px[i + 1]; out[i + 2] = 255 - f.px[i + 2]; out[i + 3] = 255; }
    return;
  }
  const w = ww > 1 ? ww : 1, lo = wc - w / 2, k = 255 / w, flip = !!f.inv !== !!invert, slope = f.slope, icpt = f.icpt - lo, px = f.px;
  for (let i = 0; i < n; i++) {
    let g = (px[i] * slope + icpt) * k;
    g = g < 0 ? 0 : g > 255 ? 255 : g;
    if (flip) g = 255 - g;
    const o = i * 4;
    out[o] = out[o + 1] = out[o + 2] = g;
    out[o + 3] = 255;
  }
}
