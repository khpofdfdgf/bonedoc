// Reed-Solomon trên GF(256) (đa thức 0x11D, gốc α^0..α^(n-1) như mã QR). Sửa lỗi bằng Berlekamp-Massey + Chien + Forney.
const EXP = new Uint8Array(512), LOG = new Uint8Array(256);
{
  let x = 1;
  for (let i = 0; i < 255; i++) { EXP[i] = x; LOG[x] = i; x <<= 1; if (x & 0x100) x ^= 0x11D; }
  for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
}
export const gmul = (a, b) => (a && b ? EXP[LOG[a] + LOG[b]] : 0);
const gdiv = (a, b) => (a === 0 ? 0 : EXP[(LOG[a] + 255 - LOG[b]) % 255]);

// Sửa tại chỗ mảng cw (dữ liệu + sửa lỗi, byte đầu là hệ số bậc cao nhất). Trả số byte đã sửa, hoặc -1 nếu không sửa được.
export function rsCorrect(cw, ecLen) {
  const n = cw.length;
  const S = new Array(ecLen).fill(0);
  let clean = true;
  for (let i = 0; i < ecLen; i++) {
    let s = 0;
    for (let j = 0; j < n; j++) s = gmul(s, EXP[i]) ^ cw[j];
    S[i] = s;
    if (s) clean = false;
  }
  if (clean) return 0;
  // Berlekamp-Massey
  let C = [1], B = [1], L = 0, m = 1, b = 1;
  for (let k = 0; k < ecLen; k++) {
    let d = S[k];
    for (let i = 1; i <= L; i++) d ^= gmul(C[i] || 0, S[k - i]);
    if (d === 0) { m++; continue; }
    const T = C.slice(), coef = gdiv(d, b);
    while (C.length < B.length + m) C.push(0);
    for (let i = 0; i < B.length; i++) C[i + m] ^= gmul(coef, B[i]);
    if (2 * L <= k) { L = k + 1 - L; B = T; b = d; m = 1; } else m++;
  }
  if (L === 0 || L > ecLen >> 1) return -1;
  // Chien: bậc đơn thức của vị trí j là n-1-j; nghiệm của C là α^(-bậc)
  const pos = [];
  for (let j = 0; j < n; j++) {
    const x = (255 - ((n - 1 - j) % 255)) % 255;   // α^(-bậc)
    let v = 0;
    for (let i = 0; i < C.length; i++) if (C[i]) v ^= EXP[(LOG[C[i]] + i * x) % 255];
    if (v === 0) pos.push(j);
  }
  if (pos.length !== L) return -1;
  // Ω = S·C mod x^ecLen
  const O = new Array(ecLen).fill(0);
  for (let i = 0; i < ecLen; i++) for (let j = 0; j <= i && j < C.length; j++) O[i] ^= gmul(S[i - j], C[j]);
  for (const j of pos) {
    const deg = n - 1 - j, xinv = (255 - (deg % 255)) % 255;
    let num = 0, den = 0;
    for (let i = 0; i < ecLen; i++) if (O[i]) num ^= EXP[(LOG[O[i]] + i * xinv) % 255];
    for (let i = 1; i < C.length; i += 2) if (C[i]) den ^= EXP[(LOG[C[i]] + (i - 1) * xinv) % 255];
    if (den === 0) return -1;
    cw[j] ^= gmul(EXP[deg % 255], gdiv(num, den));
  }
  // Kiểm lại
  for (let i = 0; i < ecLen; i++) {
    let s = 0;
    for (let j = 0; j < n; j++) s = gmul(s, EXP[i]) ^ cw[j];
    if (s) return -1;
  }
  return pos.length;
}

// Phần dư RS để bộ tạo mã kiểm thử dùng lại (data -> ecLen byte sửa lỗi)
export function rsEncode(data, ecLen) {
  let gen = [1];
  for (let i = 0; i < ecLen; i++) {
    const next = new Array(gen.length + 1).fill(0);
    for (let j = 0; j < gen.length; j++) { next[j] ^= gen[j]; next[j + 1] ^= gmul(gen[j], EXP[i]); }
    gen = next;   // hệ số từ bậc cao xuống thấp
  }
  const rem = new Array(ecLen).fill(0);
  for (const b of data) {
    const f = b ^ rem.shift(); rem.push(0);
    for (let i = 0; i < ecLen; i++) rem[i] ^= gmul(gen[i + 1], f);
  }
  return rem;
}
