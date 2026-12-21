// Seed của kịch bản mqr: tạo video camera giả (Y4M) gồm 2 đoạn nối nhau, lặp lại: mã QR (2,5 giây) rồi mã vạch Code 128 (2,5 giây).
// Kịch bản chọn loại mã trên màn hình nên mỗi lượt chỉ đọc đúng loại cần thử. Trả { camera } cho ui-check.
const fs = require('node:fs');
const CAM = require('./_lib/camera');
const { QR_TEXT, CODE128_TEXT } = require('./mqr-data');

module.exports = async ({ log }) => {
  const { code128Bits } = await import(require('node:url').pathToFileURL(require('node:path').join(__dirname, '..', '..', 'web', 'src', 'ui', 'scan', 'code128.js')).href);
  const bits = code128Bits(CODE128_TEXT), module_ = Math.max(2, Math.min(4, Math.floor(600 / bits.length)));
  const a = fs.readFileSync(CAM.qrVideo(CAM.outFile('mqr-a.y4m'), QR_TEXT, { frames: 25 }));
  const b = fs.readFileSync(CAM.barsVideo(CAM.outFile('mqr-b.y4m'), bits, { module: module_, frames: 25 }));
  const out = CAM.outFile('mqr.y4m');
  fs.writeFileSync(out, Buffer.concat([a, b.subarray(b.indexOf(10) + 1)]));   // đầu tệp của đoạn 2 bỏ đi, giữ các khung FRAME
  log?.(`camera giả: ${out} (${bits.length} mô-đun, ${module_} px/mô-đun)`);
  return { camera: out };
};
