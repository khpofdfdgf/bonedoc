// Tạo biểu tượng PNG cho app bệnh nhân (PWA) vào web/public, tự mã hóa PNG bằng node:zlib (không thư viện ngoài).
//   node scripts/gen-app-icons.js            -> web/public/app-icon-192.png, app-icon-512.png, app-icon-maskable-512.png
//   node scripts/gen-app-icons.js <thư mục>  -> ghi vào thư mục khác
// Hình: nền xanh thương hiệu (#0b6e4f), dấu cộng y tế trắng. Biểu tượng "maskable" phủ kín nền, dấu cộng nằm trong vùng an toàn 60%.
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const BRAND = [0x0b, 0x6e, 0x4f], WHITE = [255, 255, 255];
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = (buf) => { let c = 0xffffffff; for (const b of buf) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function encodePng(w, h, rgba) {
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6;   // 8 bit, RGBA
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) { raw[y * (w * 4 + 1)] = 0; rgba.copy(raw, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4); }
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

// Khoảng cách có dấu tới hình chữ nhật bo góc (tâm cx,cy; nửa rộng hx, nửa cao hy; bán kính r): <0 là bên trong
const sdRound = (x, y, cx, cy, hx, hy, r) => {
  const qx = Math.abs(x - cx) - (hx - r), qy = Math.abs(y - cy) - (hy - r);
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
};

function render(size, { maskable }) {
  const buf = Buffer.alloc(size * size * 4), S = 4;   // chia mẫu 4x4 mỗi điểm ảnh để mép mịn
  const c = size / 2, bgR = size * 0.22;
  const arm = size * (maskable ? 0.2 : 0.25), thick = size * (maskable ? 0.075 : 0.095), rr = thick * 0.45;   // vùng an toàn maskable: dấu cộng cách tâm <= 30%
  for (let py = 0; py < size; py++) for (let px = 0; px < size; px++) {
    let bg = 0, fg = 0;
    for (let sy = 0; sy < S; sy++) for (let sx = 0; sx < S; sx++) {
      const x = px + (sx + 0.5) / S, y = py + (sy + 0.5) / S;
      if (maskable || sdRound(x, y, c, c, c, c, bgR) < 0) bg++;
      if (sdRound(x, y, c, c, arm, thick, rr) < 0 || sdRound(x, y, c, c, thick, arm, rr) < 0) fg++;
    }
    const n = S * S, a = bg / n, f = fg / n, o = (py * size + px) * 4;
    buf[o] = Math.round(BRAND[0] * (1 - f) + WHITE[0] * f); buf[o + 1] = Math.round(BRAND[1] * (1 - f) + WHITE[1] * f); buf[o + 2] = Math.round(BRAND[2] * (1 - f) + WHITE[2] * f);
    buf[o + 3] = Math.round(255 * a);
  }
  return encodePng(size, size, buf);
}

function main(outDir) {
  fs.mkdirSync(outDir, { recursive: true });
  const files = { 'app-icon-192.png': render(192, { maskable: false }), 'app-icon-512.png': render(512, { maskable: false }), 'app-icon-maskable-512.png': render(512, { maskable: true }) };
  for (const [name, data] of Object.entries(files)) fs.writeFileSync(path.join(outDir, name), data);
  return Object.fromEntries(Object.entries(files).map(([k, v]) => [k, v.length]));
}

if (require.main === module) console.log(main(path.resolve(process.argv[2] || path.join(__dirname, '..', 'web', 'public'))));
module.exports = { render, encodePng, main };
