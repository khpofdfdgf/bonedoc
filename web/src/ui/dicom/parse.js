// Bộ đọc DICOM trên trình duyệt, không thư viện, chạy được cả trong node:test (ESM thuần, không JSX, không DOM).
//   readDicomHeader(buf) -> { ok, error?, transferSyntax, tags }        chỉ đọc phần đầu (đến Pixel Data)
//   decodeFrames(buf)    -> { ok, error?, kind, rows, cols, ..., frames }  kind: 'mono' | 'rgb' | 'bitmap'
//     mono   : mỗi khung là Uint8Array/Int8Array/Uint16Array/Int16Array (giá trị lưu, đã cắt theo BitsStored; chưa áp Rescale)
//     rgb    : mỗi khung là Uint8Array R,G,B xen kẽ (đã đổi từ planar / YBR_FULL)
//     bitmap : mỗi khung là Promise<ImageBitmap> (JPEG baseline giải bằng createImageBitmap của trình duyệt)
//   Với định dạng nén, frames[i] chỉ giải khi truy cập lần đầu (getter có nhớ kết quả).
// Hỗ trợ: Implicit/Explicit VR Little Endian, Explicit VR Big Endian, chuỗi độ dài không xác định (SQ), 8/16 bit có/không dấu,
// BitsStored, MONOCHROME1/2, RGB (cả planar), YBR_FULL, nhiều khung, RLE Lossless, JPEG baseline/extended (1.2.840.10008.1.2.4.50/51).
// Các định dạng nén khác -> thông báo tiếng Việt, không treo. Mọi vòng lặp đều chặn biên bộ nhớ và có giới hạn số phần tử/độ sâu.
// Deflated (1.2.840.10008.1.2.1.99): gọi `await inflateDeflated(buf)` trước (DecompressionStream('deflate-raw')), rồi đưa kết quả vào decodeFrames.
// JPEG Lossless (.57, .70): bộ giải tự viết ở jpeg-lossless.js (1-4 kênh, 2-16 bit).
// shortcut: không hỗ trợ JPEG-LS / JPEG 2000, PALETTE COLOR, 32 bit; nâng cấp khi có nhu cầu.

export const TS = {
  IMPLICIT: '1.2.840.10008.1.2',
  EXPLICIT_LE: '1.2.840.10008.1.2.1',
  DEFLATE: '1.2.840.10008.1.2.1.99',
  EXPLICIT_BE: '1.2.840.10008.1.2.2',
  RLE: '1.2.840.10008.1.2.5',
  JPEG_BASELINE: '1.2.840.10008.1.2.4.50',
  JPEG_EXTENDED: '1.2.840.10008.1.2.4.51',
  JPEG_LOSSLESS: '1.2.840.10008.1.2.4.57',
  JPEG_LOSSLESS_SV1: '1.2.840.10008.1.2.4.70',
};
import { decodeJpegLossless } from './jpeg-lossless.js';
import { assertImageSize } from './imgsize.js';

const TS_NAMES = {
  '1.2.840.10008.1.2.1.99': 'Deflate',
  '1.2.840.10008.1.2.4.80': 'JPEG-LS Lossless',
  '1.2.840.10008.1.2.4.81': 'JPEG-LS Near-lossless',
  '1.2.840.10008.1.2.4.90': 'JPEG 2000 Lossless',
  '1.2.840.10008.1.2.4.91': 'JPEG 2000',
  '1.2.840.10008.1.2.4.92': 'JPEG 2000 Part 2 Lossless',
  '1.2.840.10008.1.2.4.93': 'JPEG 2000 Part 2',
  '1.2.840.10008.1.2.4.100': 'MPEG-2',
  '1.2.840.10008.1.2.4.102': 'MPEG-4 AVC/H.264',
  '1.2.840.10008.1.2.4.201': 'HTJ2K',
};
const unsupportedMsg = (ts) => `Định dạng nén ${TS_NAMES[ts] || 'lạ'} (${ts}) chưa xem được trên trình duyệt. Tải tệp để xem bằng phần mềm chuyên dụng.`;

const UNDEF = 0xFFFFFFFF;
const LONG_VR = new Set(['OB', 'OW', 'OF', 'OD', 'OL', 'OV', 'SQ', 'UN', 'UT', 'UC', 'UR']);
const MAX_ELEMENTS = 200000;     // chặn tệp hỏng tạo vòng lặp rất dài
const MAX_DEPTH = 16;            // độ sâu lồng nhau của SQ
export const MAX_FRAMES = 5000;   // số khung tối đa; chặn tệp 1x1 khai báo hàng triệu khung
const MAX_FRAME_BYTES = 256 * 1024 * 1024;
const MAX_TOTAL_BYTES = 512 * 1024 * 1024;

const BAD = 'Tệp DICOM bị hỏng hoặc bị cắt ngắn, không đọc được.';

// Thẻ cần lấy ở cấp ngoài cùng: [khóa, kiểu, tên trường]. kiểu: s chuỗi, i số nguyên (IS), u US, d DS (mảng số)
const WANTED = new Map([
  [0x00080018, ['s', 'sopUid']], [0x00080060, ['s', 'modality']], [0x0008103E, ['s', 'seriesDescription']],
  [0x00100010, ['s', 'patientName']], [0x00100020, ['s', 'patientId']], [0x00100030, ['s', 'birthDate']], [0x00100040, ['s', 'sex']],
  [0x0020000D, ['s', 'studyUid']], [0x0020000E, ['s', 'seriesUid']], [0x00200011, ['i', 'seriesNumber']], [0x00200013, ['i', 'instanceNumber']],
  [0x00200032, ['d', 'imagePosition']],
  [0x00280002, ['u', 'samplesPerPixel']], [0x00280004, ['s', 'photometric']], [0x00280006, ['u', 'planarConfiguration']], [0x00280008, ['i', 'frames']],
  [0x00280010, ['u', 'rows']], [0x00280011, ['u', 'cols']], [0x00280030, ['d', 'pixelSpacing']], [0x00181164, ['d', 'imagerPixelSpacing']],
  [0x00280100, ['u', 'bitsAllocated']], [0x00280101, ['u', 'bitsStored']], [0x00280102, ['u', 'highBit']], [0x00280103, ['u', 'pixelRepresentation']],
  [0x00281050, ['d', 'windowCenter']], [0x00281051, ['d', 'windowWidth']], [0x00281052, ['d', 'intercept']], [0x00281053, ['d', 'slope']],
]);

function toArrayBuffer(input) {
  if (input instanceof ArrayBuffer) return input;
  if (ArrayBuffer.isView(input)) return input.buffer.slice(input.byteOffset, input.byteOffset + input.byteLength);
  return null;
}

// Đọc một phần tử tại p. Trả null nếu không đủ byte hoặc VR không hợp lệ.
function readElem(S, p, explicit, le) {
  const { dv, u8, n } = S;
  if (p + 8 > n) return null;
  const g = dv.getUint16(p, le), e = dv.getUint16(p + 2, le), tag = ((g << 16) | e) >>> 0;
  if (g === 0xFFFE) return { g, e, tag, vr: '', len: dv.getUint32(p + 4, le), vo: p + 8 };   // Item/Delimiter không có VR
  if (explicit) {
    const a = u8[p + 4], b = u8[p + 5];
    if (a < 65 || a > 90 || b < 65 || b > 90) return null;
    const vr = String.fromCharCode(a, b);
    if (LONG_VR.has(vr)) {
      if (p + 12 > n) return null;
      return { g, e, tag, vr, len: dv.getUint32(p + 8, le), vo: p + 12 };
    }
    return { g, e, tag, vr, len: dv.getUint16(p + 6, le), vo: p + 8 };
  }
  return { g, e, tag, vr: '', len: dv.getUint32(p + 4, le), vo: p + 8 };
}

// Bỏ qua một chuỗi SQ (đã đứng sau phần đầu phần tử). Trả vị trí sau dấu kết thúc, hoặc -1 nếu hỏng.
function skipSeq(S, p, explicit, le, depth) {
  if (depth > MAX_DEPTH) return -1;
  for (;;) {
    if (++S.count > MAX_ELEMENTS || p + 8 > S.n) return -1;
    const g = S.dv.getUint16(p, le), e = S.dv.getUint16(p + 2, le), len = S.dv.getUint32(p + 4, le);
    if (g !== 0xFFFE) return -1;
    if (e === 0xE0DD) return p + 8;
    if (e !== 0xE000) return -1;
    p += 8;
    if (len === UNDEF) {
      p = skipItem(S, p, explicit, le, depth + 1);
      if (p < 0) return -1;
    } else {
      if (len > S.n - p) return -1;
      p += len;
    }
  }
}

function skipItem(S, p, explicit, le, depth) {
  if (depth > MAX_DEPTH) return -1;
  for (;;) {
    if (++S.count > MAX_ELEMENTS) return -1;
    const el = readElem(S, p, explicit, le);
    if (!el) return -1;
    if (el.g === 0xFFFE) {
      if (el.e === 0xE00D) return p + 8;
      return -1;
    }
    if (el.len === UNDEF) {
      p = skipSeq(S, el.vo, el.vr === 'UN' ? false : explicit, le, depth + 1);
      if (p < 0) return -1;
    } else {
      if (el.len > S.n - el.vo) return -1;
      p = el.vo + el.len;
    }
  }
}

const latin1 = (u8, o, len) => {
  let s = '';
  for (let i = 0; i < len; i++) s += String.fromCharCode(u8[o + i]);
  return s.replace(/[\0 ]+$/, '').replace(/^ +/, '');
};
const nums = (s) => s.split('\\').map((x) => parseFloat(x)).filter((x) => Number.isFinite(x));

// Đọc cấu trúc dữ liệu đóng gói (encapsulated Pixel Data): danh sách mảnh {off, len}, bảng offset cơ sở.
function readFragments(S, p, le) {
  const frags = [];
  let bot = [];
  let first = true, truncated = false;
  for (;;) {
    if (++S.count > MAX_ELEMENTS) return null;
    if (p + 8 > S.n) { truncated = true; break; }
    const g = S.dv.getUint16(p, le), e = S.dv.getUint16(p + 2, le), len = S.dv.getUint32(p + 4, le);
    if (g !== 0xFFFE) return null;
    if (e === 0xE0DD) break;
    if (e !== 0xE000 || len === UNDEF) return null;
    const off = p + 8;
    if (len > S.n - off) { frags.push({ off, len: S.n - off }); truncated = true; break; }
    if (first) {
      first = false;
      if (len % 4 === 0) { for (let i = 0; i < len; i += 4) bot.push(S.dv.getUint32(off + i, true)); }
    } else frags.push({ off, len });
    p = off + len;
  }
  return { frags, bot, truncated };
}

const INFLATED = new WeakSet();   // ArrayBuffer đã giải Deflate bởi inflateDeflated
const MAX_INFLATED = 512 * 1024 * 1024;

// Tệp Deflated Explicit VR LE: giữ nhóm 0002, giải nén phần còn lại; trả ArrayBuffer mới (hoặc chính đầu vào nếu không phải Deflated).
// Ném Error(tiếng Việt) khi trình duyệt không có DecompressionStream('deflate-raw') hoặc dữ liệu hỏng / giải ra quá lớn.
export async function inflateDeflated(input) {
  const ab = toArrayBuffer(input);
  if (!ab) return input;
  const u8 = new Uint8Array(ab);
  if (u8.length < 140 || u8[128] !== 0x44 || u8[129] !== 0x49 || u8[130] !== 0x43 || u8[131] !== 0x4D) return ab;
  const dv = new DataView(ab);
  let p = 132, ts = '';
  while (p + 8 <= u8.length && dv.getUint16(p, true) === 2) {
    const el = readElem({ dv, u8, n: u8.length }, p, true, true);
    if (!el || el.len === UNDEF || el.len > u8.length - el.vo) return ab;
    if (el.tag === 0x00020010) ts = latin1(u8, el.vo, el.len);
    p = el.vo + el.len;
  }
  if (ts !== TS.DEFLATE) return ab;
  if (typeof DecompressionStream !== 'function') throw new Error(unsupportedMsg(ts));
  let out;
  try {
    const rd = new Blob([u8.subarray(p)]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
    const chunks = []; let total = 0;
    for (;;) {
      const { done, value } = await rd.read();
      if (done) break;
      total += value.length;
      if (total > MAX_INFLATED) { await rd.cancel(); throw new Error('big'); }
      chunks.push(value);
    }
    out = new Uint8Array(p + total);
    out.set(u8.subarray(0, p), 0);
    let o = p;
    for (const c of chunks) { out.set(c, o); o += c.length; }
  } catch { throw new Error('Tệp DICOM nén Deflate bị hỏng hoặc quá lớn, không giải nén được.'); }
  INFLATED.add(out.buffer);
  return out.buffer;
}

function parse(input) {
  const ab = toArrayBuffer(input);
  if (!ab) return { ok: false, error: 'Không phải tệp DICOM hợp lệ.' };
  const n = ab.byteLength;
  const u8 = new Uint8Array(ab);
  if (n < 140 || u8[128] !== 0x44 || u8[129] !== 0x49 || u8[130] !== 0x43 || u8[131] !== 0x4D) return { ok: false, error: 'Không phải tệp DICOM hợp lệ.' };
  const S = { dv: new DataView(ab), u8, n, count: 0 };
  // Nhóm 0002: luôn Explicit VR Little Endian
  let p = 132, ts = TS.EXPLICIT_LE;
  while (p + 8 <= n && S.dv.getUint16(p, true) === 2) {
    const el = readElem(S, p, true, true);
    if (!el || el.len === UNDEF || el.len > n - el.vo || ++S.count > MAX_ELEMENTS) return { ok: false, error: BAD };
    if (el.tag === 0x00020010) ts = latin1(u8, el.vo, el.len);
    p = el.vo + el.len;
  }
  if (ts === TS.DEFLATE && !INFLATED.has(ab)) return { ok: false, error: 'Tệp DICOM nén Deflate: cần giải nén trước (inflateDeflated), hoặc trình duyệt chưa hỗ trợ giải nén. Tải tệp để xem bằng phần mềm chuyên dụng.', transferSyntax: ts };
  const explicit = ts !== TS.IMPLICIT, le = ts !== TS.EXPLICIT_BE;
  const tags = {};
  let pixel = null;
  while (p + 8 <= n) {
    if (++S.count > MAX_ELEMENTS) return { ok: false, error: BAD, transferSyntax: ts };
    const el = readElem(S, p, explicit, le);
    if (!el) return { ok: false, error: BAD, transferSyntax: ts };
    if (el.g === 0xFFFE) { p += 8; continue; }
    if (el.tag === 0x7FE00010) {
      if (el.len === UNDEF) {
        const f = readFragments(S, el.vo, le);
        if (!f) return { ok: false, error: BAD, transferSyntax: ts };
        pixel = { encapsulated: true, ...f };
      } else {
        pixel = { encapsulated: false, off: el.vo, len: Math.min(el.len, n - el.vo), truncated: el.len > n - el.vo };
      }
      break;
    }
    if (el.len === UNDEF) {
      p = skipSeq(S, el.vo, el.vr === 'UN' ? false : explicit, le, 1);
      if (p < 0) return { ok: false, error: BAD, transferSyntax: ts };
      continue;
    }
    if (el.len > n - el.vo) return { ok: false, error: BAD, transferSyntax: ts };
    const w = WANTED.get(el.tag);
    if (w && el.len > 0) {
      if (w[0] === 'u') { if (el.len >= 2) tags[w[1]] = S.dv.getUint16(el.vo, le); }
      else if (w[0] === 'i') { const v = parseInt(latin1(u8, el.vo, el.len), 10); if (Number.isFinite(v)) tags[w[1]] = v; }
      else if (w[0] === 'd') { const a = nums(latin1(u8, el.vo, el.len)); if (a.length) tags[w[1]] = a; }
      else tags[w[1]] = latin1(u8, el.vo, el.len);
    }
    p = el.vo + el.len;
  }
  const first = (a) => (Array.isArray(a) ? a[0] : undefined);
  const spacing = tags.pixelSpacing || tags.imagerPixelSpacing;
  const out = {
    patientName: tags.patientName, patientId: tags.patientId, birthDate: tags.birthDate, sex: tags.sex,
    studyUid: tags.studyUid, seriesUid: tags.seriesUid, sopUid: tags.sopUid, modality: tags.modality,
    instanceNumber: tags.instanceNumber, seriesNumber: tags.seriesNumber, seriesDescription: tags.seriesDescription,
    rows: tags.rows, cols: tags.cols, frames: tags.frames >= 1 ? tags.frames : 1,
    bitsAllocated: tags.bitsAllocated, bitsStored: tags.bitsStored, highBit: tags.highBit,
    pixelRepresentation: tags.pixelRepresentation ?? 0, samplesPerPixel: tags.samplesPerPixel ?? 1, planarConfiguration: tags.planarConfiguration ?? 0,
    photometric: tags.photometric, windowCenter: first(tags.windowCenter), windowWidth: first(tags.windowWidth),
    slope: first(tags.slope) ?? 1, intercept: first(tags.intercept) ?? 0,
    pixelSpacing: spacing && spacing.length >= 2 ? [spacing[0], spacing[1]] : undefined,
    imagePosition: tags.imagePosition && tags.imagePosition.length >= 3 ? tags.imagePosition.slice(0, 3) : undefined,
  };
  return { ok: true, transferSyntax: ts, tags: out, pixel, u8, le };
}

export function readDicomHeader(input) {
  try {
    const h = parse(input);
    if (!h.ok) return { ok: false, error: h.error, transferSyntax: h.transferSyntax };
    return { ok: true, transferSyntax: h.transferSyntax, tags: h.tags };
  } catch {
    return { ok: false, error: BAD };
  }
}

// ---- Giải khung ----

// Bytes (đã là little endian hoặc theo `le`) -> mảng một khung đơn sắc theo BitsStored/dấu.
function toMono(bytes, count, ba, signed, bitsStored, le) {
  if (ba === 8) {
    const out = signed ? new Int8Array(count) : new Uint8Array(count);
    out.set(bytes.subarray(0, count));
    if (bitsStored < 8) {
      const sh = 32 - bitsStored, mask = (1 << bitsStored) - 1;
      for (let i = 0; i < count; i++) { const r = out[i] & 0xFF; out[i] = signed ? (r << sh) >> sh : r & mask; }
    }
    return out;
  }
  const out = signed ? new Int16Array(count) : new Uint16Array(count);
  if (le) new Uint8Array(out.buffer).set(bytes.subarray(0, count * 2));   // máy chủ little endian (mọi trình duyệt/Node hiện hành)
  else { const dv = new DataView(bytes.buffer, bytes.byteOffset, count * 2); for (let i = 0; i < count; i++) out[i] = dv.getUint16(i * 2, false); }
  if (bitsStored < 16) {
    const sh = 32 - bitsStored, mask = (1 << bitsStored) - 1;
    for (let i = 0; i < count; i++) { const r = out[i] & 0xFFFF; out[i] = signed ? (r << sh) >> sh : r & mask; }
  }
  return out;
}

function toRgb(bytes, count, planar, ybr) {
  const out = new Uint8Array(count * 3);
  if (planar) { for (let i = 0; i < count; i++) { out[i * 3] = bytes[i]; out[i * 3 + 1] = bytes[count + i]; out[i * 3 + 2] = bytes[2 * count + i]; } }
  else out.set(bytes.subarray(0, count * 3));
  if (ybr) {
    const c = (v) => (v < 0 ? 0 : v > 255 ? 255 : v);
    for (let i = 0; i < count; i++) {
      const y = out[i * 3], cb = out[i * 3 + 1] - 128, cr = out[i * 3 + 2] - 128;
      out[i * 3] = c(y + 1.402 * cr); out[i * 3 + 1] = c(y - 0.344136 * cb - 0.714136 * cr); out[i * 3 + 2] = c(y + 1.772 * cb);
    }
  }
  return out;
}

// RLE Lossless: 64 byte tiêu đề (số đoạn + 15 offset), mỗi đoạn là một mặt phẳng byte (PackBits).
function rleFrame(bytes, planeSize, nSeg) {
  if (bytes.length < 64) throw new Error('RLE hỏng');
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  if (dv.getUint32(0, true) !== nSeg) throw new Error('RLE hỏng');
  const planes = [];
  for (let s = 0; s < nSeg; s++) {
    const start = dv.getUint32(4 + 4 * s, true), end = s + 1 < nSeg ? dv.getUint32(8 + 4 * s, true) : bytes.length;
    if (start < 64 || end < start || end > bytes.length) throw new Error('RLE hỏng');
    const out = new Uint8Array(planeSize);
    let i = start, o = 0;
    while (i < end && o < planeSize) {
      const c = bytes[i++];
      if (c < 128) {
        const cnt = Math.min(c + 1, end - i, planeSize - o);
        out.set(bytes.subarray(i, i + cnt), o); i += c + 1; o += cnt;
      } else if (c > 128) {
        const cnt = Math.min(257 - c, planeSize - o);
        out.fill(bytes[i++], o, o + cnt); o += cnt;
      }
    }
    if (o < planeSize) throw new Error('RLE hỏng');
    planes.push(out);
  }
  return planes;
}

// Gom các mảnh của từng khung. Trả mảng (mỗi phần tử là danh sách mảnh) hoặc null.
function frameFragments(px, nFrames) {
  const f = px.frags;
  if (nFrames === 1) return f.length ? [f] : null;
  if (f.length === nFrames) return f.map((x) => [x]);
  if (px.bot.length === nFrames) {
    const starts = []; let acc = 0;
    for (const x of f) { starts.push(acc); acc += 8 + x.len; }
    return px.bot.map((off, i) => {
      const end = i + 1 < nFrames ? px.bot[i + 1] : Infinity;
      return f.filter((_, k) => starts[k] >= off && starts[k] < end);
    });
  }
  return null;
}

const concat = (u8, list) => {
  if (list.length === 1) return u8.subarray(list[0].off, list[0].off + list[0].len);
  const out = new Uint8Array(list.reduce((a, x) => a + x.len, 0));
  let o = 0;
  for (const x of list) { out.set(u8.subarray(x.off, x.off + x.len), o); o += x.len; }
  return out;
};

// frames[i] giải lần đầu truy cập, nhớ kết quả (kể cả Promise).
function lazyFrames(count, make) {
  const frames = new Array(count);
  for (let i = 0; i < count; i++) {
    let done = false, val;
    Object.defineProperty(frames, i, { enumerable: true, configurable: true, get: () => { if (!done) { val = make(i); done = true; } return val; } });
  }
  return frames;
}

export function decodeFrames(input) {
  try {
    return decode(input);
  } catch {
    return { ok: false, error: BAD };
  }
}

function decode(input) {
  const h = parse(input);
  if (!h.ok) return { ok: false, error: h.error, transferSyntax: h.transferSyntax };
  const t = h.tags, ts = h.transferSyntax, px = h.pixel;
  const fail = (error) => ({ ok: false, error, transferSyntax: ts, tags: t });
  if (!px) return fail('Tệp DICOM không có dữ liệu điểm ảnh.');
  const { rows, cols } = t;
  if (!(rows >= 1 && cols >= 1 && rows <= 32768 && cols <= 32768)) return fail('Không đọc được kích thước ảnh DICOM.');
  const samples = t.samplesPerPixel, ba = t.bitsAllocated || 0;
  if (samples !== 1 && samples !== 3) return fail('Số kênh màu của ảnh DICOM chưa được hỗ trợ.');
  if (ba !== 8 && ba !== 16) return fail(`Ảnh DICOM ${ba || '?'} bit/điểm chưa xem được trên trình duyệt, tải về mở bằng phần mềm DICOM.`);
  const photometric = t.photometric || (samples === 3 ? 'RGB' : 'MONOCHROME2');
  if (photometric === 'PALETTE COLOR') return fail('Ảnh DICOM bảng màu (PALETTE COLOR) chưa xem được trên trình duyệt.');
  if (samples === 1 && photometric !== 'MONOCHROME1' && photometric !== 'MONOCHROME2') return fail(`Kiểu điểm ảnh ${photometric} chưa được hỗ trợ.`);
  if (samples === 3 && ba !== 8) return fail('Ảnh màu DICOM 16 bit chưa được hỗ trợ.');
  const nFrames = t.frames, n = rows * cols;
  if (!(nFrames >= 1 && nFrames <= MAX_FRAMES)) return fail(`Ảnh DICOM khai báo ${nFrames} khung, quá nhiều để xem trên trình duyệt (tối đa ${MAX_FRAMES}).`);
  const fb = n * samples * (ba / 8);
  if (fb > MAX_FRAME_BYTES || fb * nFrames > MAX_TOTAL_BYTES) return fail('Ảnh DICOM quá lớn để xem trên trình duyệt.');
  const signed = t.pixelRepresentation === 1;
  const bitsStored = t.bitsStored >= 1 && t.bitsStored <= ba ? t.bitsStored : ba;
  const ybr = photometric === 'YBR_FULL';
  if (samples === 3 && !['RGB', 'YBR_FULL'].includes(photometric) && !px.encapsulated) return fail(`Kiểu điểm ảnh ${photometric} chưa được hỗ trợ.`);
  const base = {
    ok: true, transferSyntax: ts, tags: t, rows, cols, samples, photometric, bitsAllocated: ba, bitsStored, signed,
    slope: t.slope || 1, intercept: t.intercept, windowCenter: t.windowCenter, windowWidth: t.windowWidth, pixelSpacing: t.pixelSpacing,
    count: nFrames, inverted: photometric === 'MONOCHROME1', compressed: px.encapsulated,
  };
  const u8 = h.u8;

  if (!px.encapsulated) {
    if (ts !== TS.IMPLICIT && ts !== TS.EXPLICIT_LE && ts !== TS.EXPLICIT_BE && ts !== TS.DEFLATE) return fail(unsupportedMsg(ts));
    if (px.truncated || px.len < fb * nFrames) return fail('Dữ liệu điểm ảnh bị cắt ngắn (tệp chưa tải đủ hoặc bị hỏng).');
    const planar = t.planarConfiguration === 1;
    const make = (i) => {
      const bytes = u8.subarray(px.off + i * fb, px.off + (i + 1) * fb);
      return samples === 3 ? toRgb(bytes, n, planar, ybr) : toMono(bytes, n, ba, signed, bitsStored, h.le);
    };
    const frames = lazyFrames(nFrames, make);   // giải khung khi xem, không giải hết một lần
    return { ...base, kind: samples === 3 ? 'rgb' : 'mono', frames };
  }

  // Đóng gói (nén)
  if (px.truncated) return fail('Dữ liệu điểm ảnh bị cắt ngắn (tệp chưa tải đủ hoặc bị hỏng).');
  const ff = frameFragments(px, nFrames);
  if (!ff || ff.some((l) => !l.length)) return fail('Không tách được các khung ảnh trong tệp DICOM nén.');
  if (ts === TS.JPEG_BASELINE || ts === TS.JPEG_EXTENDED) {
    const frames = lazyFrames(nFrames, (i) => {
      if (typeof createImageBitmap !== 'function') return Promise.reject(new Error('Trình duyệt không giải mã được ảnh JPEG.'));
      const jpg = concat(u8, ff[i]);
      try { assertImageSize(jpg, { rows, cols }); } catch (e) { return Promise.reject(e); }   // trước khi giải mã
      return createImageBitmap(new Blob([jpg], { type: 'image/jpeg' }));
    });
    return { ...base, kind: 'bitmap', frames };
  }
  if (ts === TS.RLE) {
    const frames = lazyFrames(nFrames, (i) => {
      const planes = rleFrame(concat(u8, ff[i]), n, samples * (ba / 8));
      if (samples === 3) return toRgb(planesToBytes(planes, n), n, true, ybr);
      const bytes = ba === 8 ? planes[0] : interleave16(planes, n);
      return toMono(bytes, n, ba, signed, bitsStored, true);
    });
    // Giải thử khung đầu để báo lỗi sớm khi tệp RLE hỏng
    try { void frames[0]; } catch { return fail('Dữ liệu RLE trong tệp DICOM bị hỏng.'); }
    return { ...base, kind: samples === 3 ? 'rgb' : 'mono', frames };
  }
  if (ts === TS.JPEG_LOSSLESS || ts === TS.JPEG_LOSSLESS_SV1) {
    const frames = lazyFrames(nFrames, (i) => {
      const d = decodeJpegLossless(concat(u8, ff[i]), { rows, cols, comps: samples });
      if (d.rows !== rows || d.cols !== cols || d.comps !== samples) throw new Error('JPEG Lossless không khớp kích thước ảnh DICOM.');
      if (ba === 8 && d.precision > 8) throw new Error('JPEG Lossless không khớp độ sâu bit của ảnh DICOM.');
      let bytes;
      if (ba === 8) bytes = d.data instanceof Uint8Array ? d.data : Uint8Array.from(d.data);
      else { bytes = new Uint8Array(d.data.length * 2); const v = new DataView(bytes.buffer); for (let k = 0; k < d.data.length; k++) v.setUint16(2 * k, d.data[k], true); }
      return samples === 3 ? toRgb(bytes, n, false, ybr) : toMono(bytes, n, ba, signed, bitsStored, true);
    });
    try { void frames[0]; } catch (e) { return fail(e?.message || 'Dữ liệu JPEG Lossless trong tệp DICOM bị hỏng.'); }
    return { ...base, kind: samples === 3 ? 'rgb' : 'mono', frames };
  }
  return fail(unsupportedMsg(ts));
}

function planesToBytes(planes, n) {
  const out = new Uint8Array(n * planes.length);
  planes.forEach((p, i) => out.set(p, i * n));
  return out;
}
function interleave16(planes, n) {      // đoạn 0 = byte cao, đoạn 1 = byte thấp -> little endian
  const out = new Uint8Array(n * 2);
  for (let i = 0; i < n; i++) { out[2 * i] = planes[1][i]; out[2 * i + 1] = planes[0][i]; }
  return out;
}
