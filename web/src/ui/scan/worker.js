// Web Worker của Scanner: giải mã QR + mã vạch một chiều từ khung hình RGBA. Tệp cùng nguồn (CSP chặn worker blob:).
// Nhận { id, width, height, buffer (ArrayBuffer RGBA), formats } -> trả { id, result: { text, format } | null }
import { decodeQR } from './qr/decode.js';
import { decode1D } from './barcode1d.js';

self.onmessage = (e) => {
  const { id, width, height, buffer, formats } = e.data || {};
  let result = null;
  try {
    const img = { data: new Uint8ClampedArray(buffer), width, height };
    const f = formats && formats.length ? formats : ['qr_code'];
    if (f.includes('qr_code')) { const r = decodeQR(img); if (r) result = { text: r.text, format: 'qr_code' }; }
    if (!result) {
      const oned = f.filter((x) => ['ean_13', 'ean_8', 'upc_a', 'code_128'].includes(x));
      if (oned.length) result = decode1D(img, oned);
    }
  } catch { result = null; }
  self.postMessage({ id, result });
};
