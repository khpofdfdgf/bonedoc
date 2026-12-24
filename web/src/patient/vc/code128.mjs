// Mã vạch Code 128 tự viết (không dùng thư viện): Code Set B cho chữ và số, tự chuyển sang Code Set C cho dãy chữ số dài.
// File .mjs thuần (không React) để kiểm thử bằng node (tests/vi-voucher.test.js).
//   modules('VC1A2B3C4D5E') -> '1101001000011...'  (1 = vạch đen, 0 = trắng, theo từng "module" rộng như nhau, chưa gồm vùng trống hai bên)
//   runs(text) -> [{ x, w }]  các vạch đen liền nhau (để vẽ SVG)
// Máy quét mã vạch và camera (BarcodeDetector 'code_128') đọc được; nội dung mã vạch là chính chuỗi nhập vào.

// 107 mẫu: giá trị 0..105 (6 số: rộng vạch, trắng, vạch, trắng, vạch, trắng; tổng 11 module), 106 = Stop (7 số, tổng 13).
export const PATTERNS = [
  '212222', '222122', '222221', '121223', '121322', '131222', '122213', '122312', '132212', '221213',
  '221312', '231212', '112232', '122132', '122231', '113222', '123122', '123221', '223211', '221132',
  '221231', '213212', '223112', '312131', '311222', '321122', '321221', '312212', '322112', '322211',
  '212123', '212321', '232121', '111323', '131123', '131321', '112313', '132113', '132311', '211313',
  '231113', '231311', '112133', '112331', '132131', '113123', '113321', '133121', '313121', '211331',
  '231131', '213113', '213311', '213131', '311123', '311321', '331121', '312113', '312311', '332111',
  '314111', '221411', '431111', '111224', '111422', '121124', '121421', '141122', '141221', '112214',
  '112412', '122114', '122411', '142112', '142211', '241211', '221114', '413111', '241112', '134111',
  '111242', '121142', '121241', '114212', '124112', '124211', '411212', '421112', '421211', '212141',
  '214121', '412121', '111143', '111341', '131141', '114113', '114311', '411113', '411311', '113141',
  '114131', '311141', '411131', '211412', '211214', '211232', '2331112',
];
const START_B = 104, START_C = 105, CODE_B = 100, CODE_C = 99, STOP = 106;

const isDigit = (c) => c >= '0' && c <= '9';
const check = (text) => {
  const s = String(text ?? '');
  if (!s) throw new Error('Chuỗi rỗng: không mã hóa được');
  for (const ch of s) if (ch < ' ' || ch > '~') throw new Error(`Ký tự "${ch}" không mã hóa được thành mã vạch (chỉ nhận chữ, số, dấu cơ bản)`);
  return s;
};
const digitRun = (s, i) => { let n = 0; while (i + n < s.length && isDigit(s[i + n])) n++; return n; };

// Dãy giá trị ký hiệu: [Start, ...dữ liệu, mã kiểm tra, Stop]
export function encodeValues(text) {
  const s = check(text), vals = [];
  let mode = null, i = 0;
  while (i < s.length) {
    const run = digitRun(s, i);
    if (mode !== 'C' && run >= (i === 0 || i + run === s.length ? 4 : 6)) {
      let take = run;
      if (take % 2) {   // số chữ số lẻ: chữ số đầu đi bằng Code Set B
        if (mode === null) { vals.push(START_B); mode = 'B'; }
        vals.push(s.charCodeAt(i) - 32); i++; take--;
      }
      if (mode === null) vals.push(START_C); else vals.push(CODE_C);
      mode = 'C';
      for (let k = 0; k < take; k += 2) vals.push(Number(s.slice(i + k, i + k + 2)));
      i += take;
      continue;
    }
    if (mode === 'C') { vals.push(CODE_B); mode = 'B'; }
    if (mode === null) { vals.push(START_B); mode = 'B'; }
    vals.push(s.charCodeAt(i) - 32); i++;
  }
  vals.push(checksum(vals), STOP);
  return vals;
}
// Mã kiểm tra: (Start + Σ giá trị x vị trí) mod 103 (vị trí tính từ 1 sau Start). vals gồm Start và dữ liệu, chưa có mã kiểm tra.
export function checksum(vals) { return vals.reduce((a, v, i) => a + v * (i === 0 ? 1 : i), 0) % 103; }

export function modules(text) {
  let out = '';
  for (const v of encodeValues(text)) {
    const p = PATTERNS[v];
    for (let k = 0; k < p.length; k++) out += (k % 2 === 0 ? '1' : '0').repeat(Number(p[k]));
  }
  return out;
}
export function runs(text) {
  const m = modules(text), out = [];
  for (let i = 0; i < m.length;) {
    let j = i;
    while (j < m.length && m[j] === m[i]) j++;
    if (m[i] === '1') out.push({ x: i, w: j - i });
    i = j;
  }
  return { runs: out, width: m.length };
}
