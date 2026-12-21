// Mã vạch Code 128 (ISO/IEC 15417): tạo mã (dùng để in nhãn mẫu xét nghiệm, mã gán cho thuốc) và bảng mẫu dùng chung với bộ đọc.
//   code128Symbols(text, { gs1 }) -> [giá trị ký hiệu...]  (gồm ký hiệu bắt đầu và chữ số kiểm tra, không gồm ký hiệu kết thúc)
//   code128Bits(text, { quiet = 0, gs1 })  -> chuỗi '1'/'0' theo từng mô-đun (1 = vạch đen); quiet = số mô-đun trắng mỗi đầu
//   code128Svg(text, { module = 2, height = 60, quiet = 10, label = false, gs1 }) -> chuỗi SVG (hiện bằng <Svg html={...} />)
// Ký tự 0-127 (tự chọn bộ A/B/C: cặp chữ số dùng bộ C). gs1 = true: thêm FNC1 sau ký hiệu bắt đầu (GS1-128), ký tự GS (29) -> FNC1.

// Độ rộng vạch/khoảng trống (bắt đầu bằng vạch) của ký hiệu 0-105, và 106 = ký hiệu kết thúc (7 phần tử)
export const CODE128 = ['212222', '222122', '222221', '121223', '121322', '131222', '122213', '122312', '132212', '221213', '221312', '231212', '112232', '122132', '122231', '113222', '123122', '123221', '223211', '221132',
  '221231', '213212', '223112', '312131', '311222', '321122', '321221', '312212', '322112', '322211', '212123', '212321', '232121', '111323', '131123', '131321', '112313', '132113', '132311', '211313',
  '231113', '231311', '112133', '112331', '132131', '113123', '113321', '133121', '313121', '211331', '231131', '213113', '213311', '213131', '311123', '311321', '331121', '312113', '312311', '332111',
  '314111', '221411', '431111', '111224', '111422', '121124', '121421', '141122', '141221', '112214', '112412', '122114', '122411', '142112', '142211', '241211', '221114', '413111', '241112', '134111',
  '111242', '121142', '121241', '114212', '124112', '124211', '411212', '421112', '421211', '212141', '214121', '412121', '111143', '111341', '131141', '114113', '114311', '411113', '411311', '113141',
  '114131', '311141', '411131', '211412', '211214', '211232', '2331112'];
export const START_A = 103, START_B = 104, START_C = 105, STOP = 106, FNC1 = 102;

export function code128Symbols(text, opts = {}) {
  const s = String(text), n = s.length;
  if (!n) throw new Error('Code 128: nội dung rỗng');
  for (const ch of s) if (ch.charCodeAt(0) > 127) throw new Error('Code 128: chỉ nhận ký tự ASCII (0-127)');
  const digits = (i) => { let k = 0; while (i + k < n && s[i + k] >= '0' && s[i + k] <= '9') k++; return k; };
  const out = []; let set = null, pos = 0;
  const start = (x) => { set = x; out.push(x === 'A' ? START_A : x === 'B' ? START_B : START_C); if (opts.gs1) out.push(FNC1); };
  const need = (c) => (c < 32 ? 'A' : c > 95 ? 'B' : null);   // null: có ở cả hai bộ
  while (pos < n) {
    let run = digits(pos);
    if (set !== 'C' && (run >= (pos === 0 ? 4 : 6) || (run === n - pos && run >= 4))) {
      if (run % 2) {   // lẻ: chữ số đầu ở bộ hiện tại (hoặc bộ B khi mới bắt đầu), rồi chuyển sang C
        if (set === null) start('B');
        out.push(s.charCodeAt(pos) - 32); pos++; run--;
      }
      if (set === null) start('C'); else { out.push(99); set = 'C'; }
    }
    if (set === 'C') {
      if (run >= 2) { out.push(Number(s.slice(pos, pos + 2))); pos += 2; continue; }
      // hết dãy chữ số: về bộ phù hợp với ký tự kế tiếp
      const c = s.charCodeAt(pos) === 29 && opts.gs1 ? null : s.charCodeAt(pos);
      const want = c !== null && need(c) === 'A' ? 'A' : 'B';
      out.push(want === 'A' ? 101 : 100); set = want;
    }
    const code = s.charCodeAt(pos);
    if (code === 29 && opts.gs1) { if (set === null) start('B'); out.push(FNC1); pos++; continue; }
    const nd = need(code);
    if (set === null) start(nd || 'B');
    if (nd && nd !== set) { out.push(nd === 'A' ? 101 : 100); set = nd; }
    out.push(set === 'A' ? (code < 32 ? code + 64 : code - 32) : code - 32);
    pos++;
  }
  let sum = out[0];
  for (let i = 1; i < out.length; i++) sum += i * out[i];
  out.push(sum % 103);
  return out;
}

export function code128Bits(text, opts = {}) {
  const syms = [...code128Symbols(text, opts), STOP];
  let bits = '0'.repeat(opts.quiet || 0), bar = true;
  for (const v of syms) for (const ch of CODE128[v]) { bits += (bar ? '1' : '0').repeat(Number(ch)); bar = !bar; }
  // mỗi ký hiệu có số phần tử chẵn trừ ký hiệu kết thúc (7), nên 'bar' luôn quay về vạch ở đầu ký hiệu kế tiếp
  return bits + '0'.repeat(opts.quiet || 0);
}

export function code128Svg(text, opts = {}) {
  const { module: mw = 2, height = 60, quiet = 10, label = false } = opts;
  const bits = code128Bits(text, { ...opts, quiet: 0 }), W = (bits.length + quiet * 2) * mw, H = height + (label ? 16 : 0);
  let d = '';
  for (let i = 0; i < bits.length;) {
    if (bits[i] !== '1') { i++; continue; }
    let j = i; while (j < bits.length && bits[j] === '1') j++;
    d += `M${(quiet + i) * mw} 0h${(j - i) * mw}v${height}h-${(j - i) * mw}z`;
    i = j;
  }
  const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const txt = label ? `<text x="${W / 2}" y="${height + 13}" text-anchor="middle" font-family="monospace" font-size="12" fill="#000">${esc(text)}</text>` : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" shape-rendering="crispEdges" role="img" aria-label="${esc('Mã vạch ' + text)}"><rect width="100%" height="100%" fill="#fff"/><path d="${d}" fill="#000"/>${txt}</svg>`;
}
