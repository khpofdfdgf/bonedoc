// Bộ giải JPEG Lossless (ITU T.81 Process 14, SOF3; DICOM 1.2.840.10008.1.2.4.57 và .70 SV1). ESM thuần, không DOM, chạy được trong node:test.
//   decodeJpegLossless(u8) -> { precision, rows, cols, comps, data }   data: Uint8Array (precision <= 8) hoặc Uint16Array, các kênh xen kẽ
// Hỗ trợ: Huffman, dự đoán 1-7 (Ss), điểm biến đổi Pt (Al), 2-16 bit, 1-4 kênh không lấy mẫu con, khoảng khởi động lại (DRI/RSTn).
// Ném Error(tiếng Việt) khi dữ liệu hỏng hoặc thuộc loại khác. Mọi vòng lặp bị chặn theo kích thước ảnh và độ dài dữ liệu.
// shortcut: mỗi khoảng khởi động lại coi như bắt đầu ảnh cho điểm đầu và phần còn lại của hàng đó; chưa gặp tệp RST giữa hàng ở máy thật, nâng cấp nếu cần.

const BAD = 'Dữ liệu JPEG Lossless trong tệp DICOM bị hỏng.';

function buildHuff(bits, vals) {
  // Giải mã theo độ dài mã chuẩn (T.81 Annex F): mincode/maxcode/valptr từng độ dài
  const maxcode = new Int32Array(18).fill(-1), mincode = new Int32Array(18), valptr = new Int32Array(18);
  let code = 0, k = 0;
  for (let l = 1; l <= 16; l++) {
    valptr[l] = k; mincode[l] = code;
    code += bits[l - 1]; k += bits[l - 1];
    maxcode[l] = bits[l - 1] ? code - 1 : -1;
    code <<= 1;
  }
  return { maxcode, mincode, valptr, vals };
}

export function decodeJpegLossless(u8, expect) {   // expect = { rows, cols, comps } của DICOM: so TRƯỚC khi cấp phát
  const n = u8.length;
  if (n < 4 || u8[0] !== 0xFF || u8[1] !== 0xD8) throw new Error(BAD);
  const tables = [];
  let frame = null, dri = 0, p = 2;
  for (;;) {
    while (p < n && u8[p] !== 0xFF) p++;
    while (p < n && u8[p] === 0xFF) p++;
    if (p >= n) throw new Error(BAD);
    const m = u8[p++];
    if (m === 0xD9) throw new Error(BAD);
    if (m === 0x01 || (m >= 0xD0 && m <= 0xD7) || m === 0xD8) continue;
    if (p + 2 > n) throw new Error(BAD);
    const len = (u8[p] << 8) | u8[p + 1];
    if (len < 2 || p + len > n) throw new Error(BAD);
    const s = p + 2, e = p + len;
    if (m === 0xC4) {
      let q = s;
      while (q < e) {
        const tc = u8[q] >> 4, th = u8[q] & 15;
        if (q + 17 > e || th > 3) throw new Error(BAD);
        const bits = u8.subarray(q + 1, q + 17);
        let cnt = 0;
        for (let i = 0; i < 16; i++) cnt += bits[i];
        if (cnt > 256 || q + 17 + cnt > e) throw new Error(BAD);
        if (tc === 0) tables[th] = buildHuff(bits, u8.subarray(q + 17, q + 17 + cnt));
        q += 17 + cnt;
      }
    } else if (m === 0xC3) {
      const precision = u8[s], rows = (u8[s + 1] << 8) | u8[s + 2], cols = (u8[s + 3] << 8) | u8[s + 4], nc = u8[s + 5];
      if (precision < 2 || precision > 16 || !rows || !cols || nc < 1 || nc > 4 || s + 6 + nc * 3 > e) throw new Error(BAD);
      if (expect && (rows !== expect.rows || cols !== expect.cols || nc !== expect.comps)) throw new Error('JPEG Lossless không khớp kích thước ảnh DICOM.');
      if (rows * cols * nc > 256 * 1024 * 1024) throw new Error('Ảnh JPEG Lossless quá lớn để xem trên trình duyệt.');
      const comps = [];
      for (let i = 0; i < nc; i++) {
        const hv = u8[s + 7 + i * 3];
        if (hv !== 0x11) throw new Error('JPEG Lossless có lấy mẫu con chưa được hỗ trợ.');
        comps.push({ id: u8[s + 6 + i * 3] });
      }
      frame = { precision, rows, cols, comps };
    } else if (m >= 0xC0 && m <= 0xCF && m !== 0xC4 && m !== 0xC8 && m !== 0xCC) {
      throw new Error('Không phải JPEG Lossless (SOF3).');
    } else if (m === 0xDD) {
      dri = (u8[s] << 8) | u8[s + 1];
    } else if (m === 0xDA) {
      if (!frame) throw new Error(BAD);
      const ns = u8[s];
      if (ns !== frame.comps.length || s + 1 + ns * 2 + 3 > e) throw new Error(BAD);
      const sel = [];
      for (let i = 0; i < ns; i++) {
        const td = u8[s + 2 + i * 2] >> 4, t = tables[td];
        if (!t) throw new Error(BAD);
        sel.push(t);
      }
      const ss = u8[s + 1 + ns * 2], pt = u8[s + 3 + ns * 2] & 15;
      if (ss < 1 || ss > 7) throw new Error(BAD);
      return scan(u8, e, frame, sel, ss, pt, dri);
    }
    p = e;
  }
}

function scan(u8, start, frame, sel, ss, pt, dri) {
  const { precision, rows, cols, comps } = frame, nc = comps.length, n = u8.length;
  const total = rows * cols * nc, out = precision <= 8 ? new Uint8Array(total) : new Uint16Array(total);
  const mask = (1 << (precision - pt)) - 1, init = 1 << (precision - pt - 1);
  let p = start, acc = 0, nb = 0;
  const fill = () => {   // nạp một byte, bỏ 0xFF00; gặp marker thì nạp bit 0 (chặn đọc quá)
    if (p >= n) throw new Error(BAD);
    let b = u8[p];
    if (b === 0xFF) {
      const nx = u8[p + 1];
      if (nx === 0) { p += 2; } else throw new Error(BAD);   // gặp marker khi còn cần bit: dữ liệu cụt
    } else p++;
    acc = (acc << 8) | b; nb += 8;
  };
  const bit = () => { if (!nb) fill(); nb--; return (acc >> nb) & 1; };
  const bitsN = (c) => { let v = 0; for (let i = 0; i < c; i++) v = (v << 1) | bit(); return v; };
  const huff = (t) => {
    let code = 0;
    for (let l = 1; l <= 16; l++) {
      code = (code << 1) | bit();
      if (t.maxcode[l] >= 0 && code <= t.maxcode[l] && code >= t.mincode[l]) return t.vals[t.valptr[l] + code - t.mincode[l]];
    }
    throw new Error(BAD);
  };
  const resync = () => {   // đọc marker RSTn tiếp theo, bỏ bit lẻ
    acc = 0; nb = 0;
    while (p + 1 < n && !(u8[p] === 0xFF && u8[p + 1] >= 0xD0 && u8[p + 1] <= 0xD7)) {
      if (u8[p] === 0xFF && u8[p + 1] === 0xD9) throw new Error(BAD);
      p++;
    }
    if (p + 1 >= n) throw new Error(BAD);
    p += 2;
  };
  const pixels = rows * cols;
  let restartAt = 0;   // chỉ số điểm ảnh bắt đầu khoảng khởi động lại hiện tại
  for (let i = 0; i < pixels; i++) {
    if (dri && i > 0 && i % dri === 0) { resync(); restartAt = i; }
    const x = i % cols, firstRow = i < restartAt + cols;
    for (let c = 0; c < nc; c++) {
      const o = i * nc + c;
      let pred;
      if (i === restartAt) pred = init;
      else if (firstRow) pred = out[o - nc];
      else if (x === 0) pred = out[o - cols * nc];
      else {
        const ra = out[o - nc], rb = out[o - cols * nc], rc = out[o - cols * nc - nc];
        switch (ss) {
          case 1: pred = ra; break;
          case 2: pred = rb; break;
          case 3: pred = rc; break;
          case 4: pred = ra + rb - rc; break;
          case 5: pred = ra + ((rb - rc) >> 1); break;
          case 6: pred = rb + ((ra - rc) >> 1); break;
          default: pred = (ra + rb) >> 1;
        }
      }
      const s = huff(sel[c]);
      let diff = 0;
      if (s === 16) diff = 32768;
      else if (s > 0) { diff = bitsN(s); if (diff < (1 << (s - 1))) diff -= (1 << s) - 1; }
      out[o] = (pred + diff) & mask;
    }
  }
  if (pt) for (let i = 0; i < total; i++) out[i] <<= pt;
  return { precision, rows, cols, comps: nc, data: out };
}
