// CHỈ CHO KIỂM THỬ: bộ tạo mã vạch EAN-13/EAN-8/UPC-A (Code 128 dùng web/src/ui/scan/code128.js) và dựng ảnh RGBA giống ảnh camera.
//   const B = require('./fixtures/barcode');
//   const img = B.render(B.ean13Bits('4006381333931'), { module: 2, height: 80, rotate: 10, noise: 12 });
const E = require('./qr-encode');

const L = ['0001101', '0011001', '0010011', '0111101', '0100011', '0110001', '0101111', '0111011', '0110111', '0001011'];
const R = L.map((s) => s.replace(/[01]/g, (c) => (c === '1' ? '0' : '1')));
const G = R.map((s) => s.split('').reverse().join(''));
const PAR = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL'];

function check(d) { let s = 0; for (let i = d.length - 1, w = 3; i >= 0; i--, w = 4 - w) s += Number(d[i]) * w; return (10 - (s % 10)) % 10; }
const withCheck = (d) => d + check(d);

function ean13Bits(code) {
  const d = String(code); if (!/^\d{13}$/.test(d)) throw new Error('EAN-13 cần 13 chữ số');
  let b = '101';
  for (let i = 0; i < 6; i++) b += (PAR[d[0]][i] === 'L' ? L : G)[d[1 + i]];
  b += '01010';
  for (let i = 0; i < 6; i++) b += R[d[7 + i]];
  return b + '101';
}
function ean8Bits(code) {
  const d = String(code); if (!/^\d{8}$/.test(d)) throw new Error('EAN-8 cần 8 chữ số');
  let b = '101';
  for (let i = 0; i < 4; i++) b += L[d[i]];
  b += '01010';
  for (let i = 4; i < 8; i++) b += R[d[i]];
  return b + '101';
}
const upcABits = (code) => ean13Bits('0' + code);

// Ảnh mã vạch: bits (chuỗi 0/1 theo mô-đun) -> { data, width, height }. Cùng tùy chọn với E.render (module = px/mô-đun, height = px chiều cao vạch).
function render(bits, o = {}) {
  const { module: mw = 2, height = 80, quiet = 10, ...rest } = o;
  const cols = [...bits].map((c) => c === '1');
  const rows = Math.max(1, Math.round(height / mw));
  const mod = Array.from({ length: rows }, () => cols);
  return E.render(mod, { scale: mw, quiet, ...rest });
}

module.exports = { ean13Bits, ean8Bits, upcABits, withCheck, check, render };
