// Video camera giả cho Chrome không đầu (tệp Y4M, Chrome phát lặp lại khi trang gọi getUserMedia).
// Dùng trong <kịch bản>-seed.js (seed trả { camera } thì ui-check mở Chrome với camera giả này):
//   const CAM = require('./_lib/camera');
//   module.exports = async ({ log }) => ({ camera: CAM.qrVideo(CAM.outFile('cam-qr.y4m'), 'NỘI DUNG MÃ') });
// Chrome trên Windows KHÔNG có BarcodeDetector: camera giả kiểm tra được bộ giải mã QR viết bằng JS (web/src/ui/scan/).
const fs = require('node:fs');
const path = require('node:path');
const { matrix } = require('../../../core/qr');

// Thư mục --out của lần chạy ui-check hiện tại (tệp tạm để ở đây, không ghi vào dự án).
function outFile(name) {
  const i = process.argv.indexOf('--out');
  const dir = i >= 0 ? path.resolve(process.argv[i + 1]) : path.join(process.env.KIROCREW_SCRATCH || require('node:os').tmpdir(), 'ui-camera');
  fs.mkdirSync(dir, { recursive: true });
  return path.join(dir, name);
}

// Ghi tệp Y4M (4:2:0) từ ảnh xám: draw(Y, w, h) tô mặt phẳng độ sáng Y (0 = đen, 255 = trắng). w, h chẵn.
function y4m(file, { w = 640, h = 480, frames = 5, fps = 10, draw }) {
  const Y = Buffer.alloc(w * h, 235);
  draw(Y, w, h);
  const U = Buffer.alloc((w / 2) * (h / 2), 128), V = Buffer.alloc((w / 2) * (h / 2), 128);
  const parts = [Buffer.from(`YUV4MPEG2 W${w} H${h} F${fps}:1 Ip A1:1 C420jpeg\n`)];
  for (let i = 0; i < frames; i++) parts.push(Buffer.from('FRAME\n'), Y, U, V);
  fs.writeFileSync(file, Buffer.concat(parts));
  return file;
}

// Video có mã QR (core/qr.js: chế độ byte, mức M, phiên bản 1-10) ở giữa khung hình, viền trắng 4 ô.
function qrVideo(file, text, { w = 640, h = 480, scale, frames = 5 } = {}) {
  const m = matrix(text), n = m.length;
  const s = scale || Math.max(2, Math.floor((Math.min(w, h) * 0.75) / (n + 8)));
  const x0 = Math.floor((w - n * s) / 2), y0 = Math.floor((h - n * s) / 2);
  return y4m(file, { w, h, frames, draw: (Y) => {
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (m[r][c]) {
      for (let dy = 0; dy < s; dy++) { const o = (y0 + r * s + dy) * w + x0 + c * s; Y.fill(20, o, o + s); }
    }
  } });
}

// Video có mã vạch một chiều: bits = chuỗi '1'/'0' theo từng mô-đun (1 = vạch đen), vd. từ bộ tạo EAN-13/Code 128.
function barsVideo(file, bits, { w = 640, h = 480, module = 3, frames = 5 } = {}) {
  const total = bits.length * module, x0 = Math.floor((w - total) / 2), top = Math.floor(h * 0.3), bottom = Math.floor(h * 0.7);
  if (x0 < 10) throw new Error('mã vạch quá dài cho khung hình: giảm module hoặc tăng w');
  return y4m(file, { w, h, frames, draw: (Y) => {
    for (let y = top; y < bottom; y++) for (let i = 0; i < bits.length; i++) if (bits[i] === '1') { const o = y * w + x0 + i * module; Y.fill(20, o, o + module); }
  } });
}

module.exports = { outFile, y4m, qrVideo, barsVideo };
