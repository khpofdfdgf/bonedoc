// Tạo biểu tượng PNG cho app nhân viên (PWA /m/) vào web/public, dùng bộ mã hóa PNG của scripts/gen-app-icons.js (không thư viện ngoài).
//   node scripts/gen-staff-icons.js            -> web/public/m-icon-192.png, m-icon-512.png, m-icon-maskable-512.png
//   node scripts/gen-staff-icons.js <thư mục>  -> ghi vào thư mục khác
// Khác app bệnh nhân (xanh lá, dấu cộng): nền xanh dương #1f4e8c, dấu cộng trắng trong vòng tròn. Biểu tượng app bệnh nhân không bị đổi.
const fs = require('node:fs');
const path = require('node:path');
const { encodePng } = require('./gen-app-icons');

const BRAND = [0x1f, 0x4e, 0x8c], WHITE = [255, 255, 255];
const sdRound = (x, y, cx, cy, hx, hy, r) => {
  const qx = Math.abs(x - cx) - (hx - r), qy = Math.abs(y - cy) - (hy - r);
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
};

function render(size, { maskable }) {
  const buf = Buffer.alloc(size * size * 4), S = 4;
  const c = size / 2, bgR = size * 0.22;
  const arm = size * (maskable ? 0.15 : 0.19), thick = size * (maskable ? 0.055 : 0.07), rr = thick * 0.45;
  const ring = size * (maskable ? 0.27 : 0.34), ringW = size * (maskable ? 0.02 : 0.026);   // vòng ngoài nằm trong vùng an toàn 60% khi maskable
  for (let py = 0; py < size; py++) for (let px = 0; px < size; px++) {
    let bg = 0, fg = 0;
    for (let sy = 0; sy < S; sy++) for (let sx = 0; sx < S; sx++) {
      const x = px + (sx + 0.5) / S, y = py + (sy + 0.5) / S;
      if (maskable || sdRound(x, y, c, c, c, c, bgR) < 0) bg++;
      const d = Math.hypot(x - c, y - c);
      if (sdRound(x, y, c, c, arm, thick, rr) < 0 || sdRound(x, y, c, c, thick, arm, rr) < 0 || Math.abs(d - ring) < ringW) fg++;
    }
    const n = S * S, a = bg / n, f = fg / n, o = (py * size + px) * 4;
    for (let k = 0; k < 3; k++) buf[o + k] = Math.round(BRAND[k] * (1 - f) + WHITE[k] * f);
    buf[o + 3] = Math.round(255 * a);
  }
  return encodePng(size, size, buf);
}

function main(outDir) {
  fs.mkdirSync(outDir, { recursive: true });
  const files = { 'm-icon-192.png': render(192, { maskable: false }), 'm-icon-512.png': render(512, { maskable: false }), 'm-icon-maskable-512.png': render(512, { maskable: true }) };
  for (const [name, data] of Object.entries(files)) fs.writeFileSync(path.join(outDir, name), data);
  return Object.fromEntries(Object.entries(files).map(([k, v]) => [k, v.length]));
}

if (require.main === module) console.log(main(path.resolve(process.argv[2] || path.join(__dirname, '..', 'web', 'public'))));
module.exports = { render, main };
