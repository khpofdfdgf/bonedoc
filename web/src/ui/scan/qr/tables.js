// Bảng thông số mã QR (ISO/IEC 18004) cho phiên bản 1-40, mức sửa lỗi L/M/Q/H. Dùng chung bộ giải mã và bộ tạo ảnh kiểm thử.

export const EC_LEVELS = ['L', 'M', 'Q', 'H'];
// Hai bit mức sửa lỗi trong thông tin định dạng: L=01, M=00, Q=11, H=10
export const EC_BITS = { L: 1, M: 0, Q: 3, H: 2 };
export const EC_FROM_BITS = ['M', 'L', 'H', 'Q'];

// Số byte sửa lỗi mỗi khối, chỉ số [mức][phiên bản - 1]
export const ECC_PER_BLOCK = {
  L: [7, 10, 15, 20, 26, 18, 20, 24, 30, 18, 20, 24, 26, 30, 22, 24, 28, 30, 28, 28, 28, 28, 30, 30, 26, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
  M: [10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26, 26, 26, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28],
  Q: [13, 22, 18, 26, 18, 24, 18, 22, 20, 24, 28, 26, 24, 20, 30, 24, 28, 28, 26, 30, 28, 30, 30, 30, 30, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
  H: [17, 28, 22, 16, 22, 28, 26, 26, 24, 28, 24, 28, 22, 24, 24, 30, 28, 28, 26, 28, 30, 24, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
};
// Số khối sửa lỗi
export const NUM_BLOCKS = {
  L: [1, 1, 1, 1, 1, 2, 2, 2, 2, 4, 4, 4, 4, 4, 6, 6, 6, 6, 7, 8, 8, 9, 9, 10, 12, 12, 12, 13, 14, 15, 16, 17, 18, 19, 19, 20, 21, 22, 24, 25],
  M: [1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16, 17, 17, 18, 20, 21, 23, 25, 26, 28, 29, 31, 33, 35, 37, 38, 40, 43, 45, 47, 49],
  Q: [1, 1, 2, 2, 4, 4, 6, 6, 8, 8, 8, 10, 12, 16, 12, 17, 16, 18, 21, 20, 23, 23, 25, 27, 29, 34, 34, 35, 38, 40, 43, 45, 48, 51, 53, 56, 59, 62, 65, 68],
  H: [1, 1, 2, 4, 4, 4, 5, 6, 8, 8, 11, 11, 16, 16, 18, 16, 19, 21, 25, 25, 25, 34, 30, 32, 35, 37, 40, 42, 45, 48, 51, 54, 57, 60, 63, 66, 70, 74, 77, 81],
};

export const sizeOf = (v) => v * 4 + 17;

// Số mô-đun dữ liệu (không tính mẫu chức năng)
export function rawModules(v) {
  let n = (16 * v + 128) * v + 64;
  if (v >= 2) { const a = Math.floor(v / 7) + 2; n -= (25 * a - 10) * a - 55; if (v >= 7) n -= 36; }
  return n;
}
export const totalCodewords = (v) => Math.floor(rawModules(v) / 8);
export const dataCodewords = (v, ec) => totalCodewords(v) - ECC_PER_BLOCK[ec][v - 1] * NUM_BLOCKS[ec][v - 1];

// Vị trí tâm mẫu căn chỉnh (cùng cách tính với core/qr.js)
export function alignPositions(v) {
  if (v === 1) return [];
  const na = Math.floor(v / 7) + 2, size = sizeOf(v);
  const step = v === 32 ? 26 : Math.ceil((v * 4 + 4) / (na * 2 - 2)) * 2, pos = [6];
  for (let p = size - 7; pos.length < na; p -= step) pos.splice(1, 0, p);
  return pos;
}

// BCH(15,5) thông tin định dạng; trả 15 bit đã XOR mặt nạ 0x5412
export function formatBits(ecBits, mask) {
  const data = (ecBits << 3) | mask;
  let rem = data;
  for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
  return ((data << 10) | rem) ^ 0x5412;
}
// BCH(18,6) thông tin phiên bản (phiên bản 7-40)
export function versionBits(v) {
  let rem = v;
  for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1F25);
  return (v << 12) | rem;
}

export const popcount = (x) => { let n = 0; while (x) { n += x & 1; x >>>= 1; } return n; };
