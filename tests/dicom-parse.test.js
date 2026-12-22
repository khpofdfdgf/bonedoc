// Kiểm thử bộ đọc DICOM của trình xem (web/src/ui/dicom/parse.js, render.js, loader.js). Không cần trình duyệt.
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { makeDicom, makeSeries, IMPLICIT } = require('./fixtures/dicom');

const imp = (rel) => import(pathToFileURL(path.join(__dirname, '..', 'web', 'src', rel)).href);
const ab = (buf) => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);

// ---- Bộ dựng tệp tối giản của riêng bài thử (RGB, planar, RLE, big endian, SQ độ dài không xác định...) ----
const LONG = new Set(['OB', 'OW', 'SQ', 'UN', 'UT']);
function pad(b, vr) { return b.length % 2 ? Buffer.concat([b, Buffer.from(vr === 'UI' ? [0] : [32])]) : b; }
function el(g, e, vr, val, { explicit = true, le = true } = {}) {
  const v = pad(Buffer.isBuffer(val) ? val : Buffer.from(String(val), 'latin1'), vr);
  const tag = Buffer.alloc(4); tag.writeUInt16LE(g, 0); tag.writeUInt16LE(e, 2);
  if (!le) { tag.writeUInt16BE(g, 0); tag.writeUInt16BE(e, 2); }
  const w32 = (n) => { const b = Buffer.alloc(4); (le ? b.writeUInt32LE(n) : b.writeUInt32BE(n)); return b; };
  if (!explicit) return Buffer.concat([tag, w32(v.length), v]);
  if (LONG.has(vr)) return Buffer.concat([tag, Buffer.from(vr + '\0\0', 'latin1'), w32(v.length), v]);
  const l = Buffer.alloc(2); (le ? l.writeUInt16LE(v.length) : l.writeUInt16BE(v.length));
  return Buffer.concat([tag, Buffer.from(vr, 'latin1'), l, v]);
}
const us = (n, le = true) => { const b = Buffer.alloc(2); (le ? b.writeUInt16LE(n) : b.writeUInt16BE(n)); return b; };
const u16s = (arr, le = true) => Buffer.concat(arr.map((n) => us(n & 0xFFFF, le)));
function item(len, body) { const h = Buffer.alloc(8); h.writeUInt16LE(0xFFFE, 0); h.writeUInt16LE(0xE000, 2); h.writeUInt32LE(len, 4); return Buffer.concat([h, body]); }
const delim = (e) => { const h = Buffer.alloc(8); h.writeUInt16LE(0xFFFE, 0); h.writeUInt16LE(e, 2); return h; };
const TSX = { EX: '1.2.840.10008.1.2.1', IM: '1.2.840.10008.1.2', BE: '1.2.840.10008.1.2.2', RLE: '1.2.840.10008.1.2.5', JPG: '1.2.840.10008.1.2.4.50', J2K: '1.2.840.10008.1.2.4.90' };

// o: { ts, rows, cols, spp, bits, stored, signed, photometric, planar, frames, pixel (Buffer) | encapsulated: [Buffer...] , pre (Buffer trước Rows), extra }
function build(o) {
  const ts = o.ts || TSX.EX, explicit = ts !== TSX.IM, le = ts !== TSX.BE, c = { explicit, le };
  const meta = Buffer.concat([el(2, 2, 'UI', '1.2.840.10008.5.1.4.1.1.7'), el(2, 0x10, 'UI', ts)]);
  const lenEl = el(2, 0, 'UL', (() => { const b = Buffer.alloc(4); b.writeUInt32LE(meta.length); return b; })());
  const bits = o.bits ?? 16;
  const parts = [
    el(8, 0x60, 'CS', o.modality || 'OT', c),
    el(0x10, 0x10, 'PN', 'TEST^BN', c),
    ...(o.pre ? [o.pre] : []),
    el(0x20, 0x13, 'IS', '7', c),
    el(0x28, 2, 'US', us(o.spp ?? 1, le), c), el(0x28, 4, 'CS', o.photometric || ((o.spp ?? 1) === 3 ? 'RGB' : 'MONOCHROME2'), c),
    ...((o.spp ?? 1) === 3 ? [el(0x28, 6, 'US', us(o.planar ? 1 : 0, le), c)] : []),
    ...(o.frames > 1 ? [el(0x28, 8, 'IS', String(o.frames), c)] : []),
    el(0x28, 0x10, 'US', us(o.rows, le), c), el(0x28, 0x11, 'US', us(o.cols, le), c),
    el(0x28, 0x30, 'DS', o.spacing || '0.5\\0.25', c),
    el(0x28, 0x100, 'US', us(bits, le), c), el(0x28, 0x101, 'US', us(o.stored ?? bits, le), c), el(0x28, 0x102, 'US', us((o.stored ?? bits) - 1, le), c),
    el(0x28, 0x103, 'US', us(o.signed ? 1 : 0, le), c),
    ...(o.window ? [el(0x28, 0x1050, 'DS', o.window[0], c), el(0x28, 0x1051, 'DS', o.window[1], c)] : []),
    ...(o.rescale ? [el(0x28, 0x1052, 'DS', o.rescale[0], c), el(0x28, 0x1053, 'DS', o.rescale[1], c)] : []),
  ];
  if (o.encapsulated) {
    const bot = item(0, Buffer.alloc(0));
    const frags = o.encapsulated.map((f) => item(f.length % 2 ? f.length + 1 : f.length, pad(f, 'OB')));
    const hdr = explicit
      ? Buffer.concat([Buffer.from([0xE0, 0x7F, 0x10, 0x00]), Buffer.from('OB\0\0', 'latin1'), Buffer.from([255, 255, 255, 255])])
      : Buffer.concat([Buffer.from([0xE0, 0x7F, 0x10, 0x00]), Buffer.from([255, 255, 255, 255])]);
    parts.push(Buffer.concat([hdr, bot, ...frags, delim(0xE0DD), Buffer.alloc(4)]));
  } else parts.push(el(0x7FE0, 0x10, bits === 8 ? 'OB' : 'OW', o.pixel, c));
  return Buffer.concat([Buffer.alloc(128), Buffer.from('DICM'), lenEl, meta, ...parts]);
}

// PackBits (RLE DICOM): chỉ dùng đoạn "lặp" và đoạn "nguyên văn" để thử cả hai nhánh
function packBits(plane) {
  const out = [];
  let i = 0;
  while (i < plane.length) {
    let r = 1;
    while (i + r < plane.length && plane[i + r] === plane[i] && r < 128) r++;
    if (r >= 3) { out.push(257 - r, plane[i]); i += r; continue; }
    const s = i; let n = 0;
    while (i < plane.length && n < 128 && !(i + 2 < plane.length && plane[i] === plane[i + 1] && plane[i] === plane[i + 2])) { i++; n++; }
    out.push(n - 1, ...plane.slice(s, i));
  }
  return Buffer.from(out);
}
function rleFrame(planes) {
  const segs = planes.map(packBits).map((b) => pad(b, 'OB'));
  const head = Buffer.alloc(64); head.writeUInt32LE(planes.length, 0);
  let off = 64;
  segs.forEach((s, k) => { head.writeUInt32LE(off, 4 + 4 * k); off += s.length; });
  return Buffer.concat([head, ...segs]);
}

test('DV: không phải DICOM, rỗng, quá ngắn -> lỗi tiếng Việt, không ném', async () => {
  const P = await imp('ui/dicom/parse.js');
  for (const b of [new ArrayBuffer(0), new ArrayBuffer(100), ab(Buffer.from('%PDF-1.4 '.repeat(100))), ab(Buffer.alloc(500)), null, 'abc']) {
    const h = P.readDicomHeader(b), d = P.decodeFrames(b);
    assert.equal(h.ok, false); assert.equal(d.ok, false);
    assert.match(h.error, /DICOM/);
  }
});

test('DV: Explicit VR LE 16 bit không dấu: thẻ đầu + điểm ảnh', async () => {
  const P = await imp('ui/dicom/parse.js');
  const buf = makeDicom({ patientName: 'NGUYEN^VAN AN', birthDate: '19900501', modality: 'CT', rows: 40, cols: 50, bits: 16, instance: 3, seriesNumber: 2, rescaleIntercept: -1024, windowCenter: 40, windowWidth: 400 });
  const h = P.readDicomHeader(ab(buf));
  assert.equal(h.ok, true);
  assert.equal(h.transferSyntax, '1.2.840.10008.1.2.1');
  const t = h.tags;
  assert.equal(t.patientName, 'NGUYEN^VAN AN'); assert.equal(t.birthDate, '19900501'); assert.equal(t.modality, 'CT');
  assert.equal(t.rows, 40); assert.equal(t.cols, 50); assert.equal(t.frames, 1); assert.equal(t.bitsAllocated, 16); assert.equal(t.pixelRepresentation, 0);
  assert.equal(t.instanceNumber, 3); assert.equal(t.seriesNumber, 2); assert.equal(t.photometric, 'MONOCHROME2');
  assert.equal(t.windowCenter, 40); assert.equal(t.windowWidth, 400); assert.equal(t.intercept, -1024); assert.equal(t.slope, 1);
  assert.deepEqual(t.pixelSpacing, [0.5, 0.5]); assert.deepEqual(t.imagePosition, [0, 0, 15]);
  assert.ok(t.studyUid && t.seriesUid && t.sopUid);
  const d = P.decodeFrames(ab(buf));
  assert.equal(d.ok, true); assert.equal(d.kind, 'mono'); assert.equal(d.frames.length, 1);
  assert.ok(d.frames[0] instanceof Uint16Array); assert.equal(d.frames[0].length, 2000);
  assert.equal(d.frames[0][25 + 20 * 50], 4000);     // giữa ảnh: hình tròn sáng
  assert.equal(d.frames[0][0], 0);                   // góc trên trái: nền dốc bắt đầu từ 0
  assert.equal(d.inverted, false);
});

test('DV: Implicit VR LE và 8 bit', async () => {
  const P = await imp('ui/dicom/parse.js');
  const imp16 = P.decodeFrames(ab(makeDicom({ transferSyntax: IMPLICIT, rows: 30, cols: 30, bits: 16 })));
  assert.equal(imp16.ok, true); assert.equal(imp16.transferSyntax, IMPLICIT); assert.equal(imp16.frames[0][15 + 15 * 30], 4000);
  const e8 = P.decodeFrames(ab(makeDicom({ rows: 32, cols: 24, bits: 8 })));
  assert.equal(e8.ok, true); assert.ok(e8.frames[0] instanceof Uint8Array); assert.equal(e8.frames[0].length, 768); assert.equal(e8.frames[0][12 + 16 * 24], 255);
  const i8 = P.decodeFrames(ab(makeDicom({ transferSyntax: IMPLICIT, rows: 8, cols: 8, bits: 8 })));
  assert.equal(i8.ok, true); assert.equal(i8.frames[0].length, 64);
});

test('DV: có dấu, Rescale slope/intercept, MONOCHROME1', async () => {
  const P = await imp('ui/dicom/parse.js'), R = await imp('ui/dicom/render.js');
  const px = Buffer.alloc(8); [-1000, 500, 0, -1].forEach((v, i) => px.writeInt16LE(v, i * 2));
  const d = P.decodeFrames(ab(makeDicom({ rows: 2, cols: 2, bits: 16, signed: true, pixels: px, rescaleSlope: 2, rescaleIntercept: -10, photometric: 'MONOCHROME1' })));
  assert.equal(d.ok, true); assert.ok(d.frames[0] instanceof Int16Array);
  assert.deepEqual([...d.frames[0]], [-1000, 500, 0, -1]);
  assert.equal(d.signed, true); assert.equal(d.slope, 2); assert.equal(d.intercept, -10); assert.equal(d.inverted, true);
  const f = await R.normalizeFrame(d, 0);
  assert.equal(f.kind, 'mono'); assert.equal(f.min, -1000 * 2 - 10); assert.equal(f.max, 500 * 2 - 10);
  // cửa sổ: giá trị = px*slope + intercept; wc=0 ww=100 -> -10 cho 0 (x = 0.4), MONOCHROME1 đảo
  const out = new Uint8ClampedArray(16);
  R.renderFrame(f, 0, 100, false, out);
  assert.equal(out[0], 255);                 // -2010 < cửa sổ -> 0 -> đảo thành 255 (MONOCHROME1)
  assert.equal(out[4], 0);                   // 990 > cửa sổ -> 255 -> đảo thành 0
  assert.ok(Math.abs(out[8] - (255 - 102)) <= 1);
  assert.equal(out[3], 255);
  R.renderFrame(f, 0, 100, true, out);       // người dùng đảo màu: triệt tiêu MONOCHROME1
  assert.equal(out[0], 0); assert.equal(out[4], 255);
});

test('DV: BitsStored < BitsAllocated cắt bit cao và mở rộng dấu', async () => {
  const P = await imp('ui/dicom/parse.js');
  const raw = [0xF001, 0x0FFF, 0x0800, 0x0000];          // 12 bit lưu; bit cao là rác
  const u = P.decodeFrames(ab(build({ rows: 2, cols: 2, bits: 16, stored: 12, pixel: u16s(raw) })));
  assert.deepEqual([...u.frames[0]], [1, 0x0FFF, 0x0800, 0]);
  const s = P.decodeFrames(ab(build({ rows: 2, cols: 2, bits: 16, stored: 12, signed: true, pixel: u16s(raw) })));
  assert.deepEqual([...s.frames[0]], [1, -1, -2048, 0]);
  const b8 = P.decodeFrames(ab(build({ rows: 1, cols: 4, bits: 8, stored: 4, pixel: Buffer.from([0xF3, 0x0F, 0x05, 0x00]) })));
  assert.deepEqual([...b8.frames[0]], [3, 15, 5, 0]);
});

test('DV: nhiều khung', async () => {
  const P = await imp('ui/dicom/parse.js');
  const d = P.decodeFrames(ab(makeDicom({ rows: 20, cols: 20, bits: 16, frames: 4, instance: 1 })));
  assert.equal(d.ok, true); assert.equal(d.count, 4); assert.equal(d.frames.length, 4);
  assert.equal(d.frames[3].length, 400);
  assert.notDeepEqual([...d.frames[0]], [...d.frames[2]]);       // bán kính hình tròn đổi theo khung
  assert.equal(P.readDicomHeader(ab(makeDicom({ frames: 4 }))).tags.frames, 4);
  const s = makeSeries({ count: 6, rows: 16, cols: 16 });
  assert.equal(s.length, 6);
  for (const f of s) assert.equal(P.readDicomHeader(ab(f.buf)).ok, true);
});

test('DV: RGB xen kẽ và planar, YBR_FULL', async () => {
  const P = await imp('ui/dicom/parse.js'), R = await imp('ui/dicom/render.js');
  const rgb = Buffer.from([255, 0, 0, 0, 255, 0, 0, 0, 255, 10, 20, 30]);
  const a = P.decodeFrames(ab(build({ rows: 2, cols: 2, bits: 8, spp: 3, pixel: rgb })));
  assert.equal(a.ok, true); assert.equal(a.kind, 'rgb'); assert.deepEqual([...a.frames[0]], [...rgb]);
  const planar = Buffer.from([255, 0, 0, 10, /* G */ 0, 255, 0, 20, /* B */ 0, 0, 255, 30]);
  const b = P.decodeFrames(ab(build({ rows: 2, cols: 2, bits: 8, spp: 3, planar: true, pixel: planar })));
  assert.deepEqual([...b.frames[0]], [...rgb]);
  const n = await R.normalizeFrame(a, 0);
  assert.equal(n.kind, 'rgba'); assert.deepEqual([...n.px.slice(0, 8)], [255, 0, 0, 255, 0, 255, 0, 255]);
  const ybr = P.decodeFrames(ab(build({ rows: 1, cols: 1, bits: 8, spp: 3, photometric: 'YBR_FULL', pixel: Buffer.from([128, 128, 128]) })));
  assert.ok([...ybr.frames[0]].every((v) => Math.abs(v - 128) <= 1));
  const two = P.decodeFrames(ab(build({ rows: 1, cols: 2, bits: 8, spp: 3, frames: 2, pixel: Buffer.from([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]) })));
  assert.deepEqual([...two.frames[1]], [7, 8, 9, 10, 11, 12]);
});

test('DV: Explicit VR Big Endian', async () => {
  const P = await imp('ui/dicom/parse.js');
  const d = P.decodeFrames(ab(build({ ts: TSX.BE, rows: 1, cols: 3, bits: 16, pixel: u16s([1, 256, 4000], false) })));
  assert.equal(d.ok, true); assert.deepEqual([...d.frames[0]], [1, 256, 4000]); assert.equal(d.rows, 1); assert.equal(d.cols, 3);
});

test('DV: chuỗi SQ độ dài không xác định (lồng nhau) không làm lệch thẻ sau nó', async () => {
  const P = await imp('ui/dicom/parse.js');
  for (const ts of [TSX.EX, TSX.IM]) {
    const c = { explicit: ts !== TSX.IM };
    const inner = Buffer.concat([el(8, 0x1150, 'UI', '1.2.3', c), el(0x28, 0x10, 'US', us(999), c)]);   // Rows giả bên trong SQ: phải bị bỏ qua
    const nested = Buffer.concat([item(0xFFFFFFFF, Buffer.concat([inner, delim(0xE00D)])), item(inner.length, inner), delim(0xE0DD)]);
    const sqHead = c.explicit
      ? Buffer.concat([Buffer.from([8, 0, 0x40, 0x11]), Buffer.from('SQ\0\0', 'latin1'), Buffer.from([255, 255, 255, 255])])
      : Buffer.concat([Buffer.from([8, 0, 0x40, 0x11]), Buffer.from([255, 255, 255, 255])]);
    const buf = build({ ts, rows: 3, cols: 3, bits: 8, pre: Buffer.concat([sqHead, nested]), pixel: Buffer.from([1, 2, 3, 4, 5, 6, 7, 8, 9]) });
    const d = P.decodeFrames(ab(buf));
    assert.equal(d.ok, true, ts); assert.equal(d.rows, 3); assert.deepEqual([...d.frames[0]], [1, 2, 3, 4, 5, 6, 7, 8, 9]);
  }
  // SQ không bao giờ đóng -> lỗi, không treo
  const bad = build({ rows: 1, cols: 1, bits: 8, pre: Buffer.concat([Buffer.from([8, 0, 0x40, 0x11]), Buffer.from('SQ\0\0', 'latin1'), Buffer.from([255, 255, 255, 255]), item(0xFFFFFFFF, Buffer.alloc(0))]), pixel: Buffer.from([1]) });
  assert.equal(P.decodeFrames(ab(bad)).ok, false);
});

test('DV: RLE 8 bit, 16 bit, RGB và nhiều khung', async () => {
  const P = await imp('ui/dicom/parse.js');
  const plane = Buffer.from([5, 5, 5, 5, 9, 8, 7, 1, 1, 1, 1, 1]);
  const d8 = P.decodeFrames(ab(build({ ts: TSX.RLE, rows: 3, cols: 4, bits: 8, encapsulated: [rleFrame([plane])] })));
  assert.equal(d8.ok, true); assert.equal(d8.compressed, true); assert.deepEqual([...d8.frames[0]], [...plane]);
  const vals = [300, 300, 300, 4000, 1, 2, 3, 65535 & 0x0FFF];
  const hi = Buffer.from(vals.map((v) => v >> 8)), lo = Buffer.from(vals.map((v) => v & 255));
  const d16 = P.decodeFrames(ab(build({ ts: TSX.RLE, rows: 2, cols: 4, bits: 16, encapsulated: [rleFrame([hi, lo])] })));
  assert.equal(d16.ok, true); assert.deepEqual([...d16.frames[0]], vals);
  const r = Buffer.from([200, 200, 200, 200]), g = Buffer.from([1, 2, 3, 4]), b = Buffer.from([0, 0, 0, 9]);
  const dc = P.decodeFrames(ab(build({ ts: TSX.RLE, rows: 2, cols: 2, bits: 8, spp: 3, encapsulated: [rleFrame([r, g, b])] })));
  assert.equal(dc.kind, 'rgb'); assert.deepEqual([...dc.frames[0]], [200, 1, 0, 200, 2, 0, 200, 3, 0, 200, 4, 9]);
  const f2 = P.decodeFrames(ab(build({ ts: TSX.RLE, rows: 3, cols: 4, bits: 8, frames: 2, encapsulated: [rleFrame([plane]), rleFrame([Buffer.alloc(12, 7)])] })));
  assert.deepEqual([...f2.frames[1]], new Array(12).fill(7));
  // RLE hỏng (số đoạn sai) -> lỗi rõ ràng
  const broken = rleFrame([plane]); broken.writeUInt32LE(5, 0);
  const bd = P.decodeFrames(ab(build({ ts: TSX.RLE, rows: 3, cols: 4, bits: 8, encapsulated: [broken] })));
  assert.equal(bd.ok, false); assert.match(bd.error, /RLE/);
});

test('DV: JPEG baseline đóng gói (giải bằng trình duyệt); JPEG 2000 báo rõ', async () => {
  const P = await imp('ui/dicom/parse.js');
  const jpg = Buffer.from([0xFF, 0xD8, 0xFF, 0xE0, 0, 0, 0xFF, 0xD9]);
  const d = P.decodeFrames(ab(build({ ts: TSX.JPG, rows: 4, cols: 4, bits: 8, encapsulated: [jpg, jpg], frames: 2 })));
  assert.equal(d.ok, true); assert.equal(d.kind, 'bitmap'); assert.equal(d.frames.length, 2);
  if (typeof createImageBitmap !== 'function') await assert.rejects(d.frames[0], /trình duyệt/i);   // Node không có createImageBitmap
  const j = P.decodeFrames(ab(build({ ts: TSX.J2K, rows: 4, cols: 4, bits: 16, encapsulated: [Buffer.alloc(32)] })));
  assert.equal(j.ok, false); assert.match(j.error, /JPEG 2000/); assert.match(j.error, /chưa xem được trên trình duyệt/); assert.match(j.error, /phần mềm chuyên dụng/);
  const h = P.readDicomHeader(ab(build({ ts: TSX.J2K, rows: 4, cols: 4, bits: 16, encapsulated: [Buffer.alloc(32)] })));
  assert.equal(h.ok, true); assert.equal(h.tags.rows, 4);   // đọc thẻ vẫn được dù không giải được ảnh
});

test('DV: tệp cụt/hỏng báo lỗi, không treo, không vượt biên', async () => {
  const P = await imp('ui/dicom/parse.js');
  const full = makeDicom({ rows: 64, cols: 64, bits: 16, frames: 2 });
  const px0 = full.length - 64 * 64 * 2 * 2;
  // cụt trong dữ liệu điểm ảnh
  for (const cut of [full.length - 1, full.length - 5000, px0 + 10]) {
    const d = P.decodeFrames(ab(full.subarray(0, cut)));
    assert.equal(d.ok, false); assert.match(d.error, /cắt ngắn/);
  }
  // cụt trong phần đầu
  for (const cut of [131, 133, 150, 200, 260, px0 - 3]) {
    assert.equal(P.decodeFrames(ab(full.subarray(0, cut))).ok, false, `cut ${cut}`);
  }
  // NumberOfFrames/kích thước khổng lồ
  const huge = build({ rows: 32768, cols: 32768, bits: 16, frames: 1, pixel: Buffer.alloc(16) });
  const dh = P.decodeFrames(ab(huge));
  assert.equal(dh.ok, false);
  const hugeFrames = build({ rows: 4, cols: 4, bits: 8, frames: 2000000000, pixel: Buffer.alloc(16) });
  assert.equal(P.decodeFrames(ab(hugeFrames)).ok, false);
  // dữ liệu ngẫu nhiên có tiêu đề DICM
  const rnd = Buffer.alloc(4096); for (let i = 0; i < rnd.length; i++) rnd[i] = (i * 2654435761) >>> 24;
  rnd.fill(0, 0, 128); rnd.write('DICM', 128, 'latin1');
  assert.equal(P.decodeFrames(ab(rnd)).ok, false);
});

test('DV: phá hỏng ngẫu nhiên không ném lỗi và kết thúc nhanh', async () => {
  const P = await imp('ui/dicom/parse.js');
  const seeds = [makeDicom({ rows: 24, cols: 24, bits: 16, frames: 2 }), makeDicom({ rows: 16, cols: 16, bits: 8, transferSyntax: IMPLICIT }),
    build({ ts: TSX.RLE, rows: 3, cols: 4, bits: 8, encapsulated: [rleFrame([Buffer.from([5, 5, 5, 5, 9, 8, 7, 1, 1, 1, 1, 1])])] })];
  let x = 12345;
  const rand = () => { x = (x * 1103515245 + 12345) & 0x7fffffff; return x; };
  const t0 = Date.now();
  for (let k = 0; k < 600; k++) {
    const b = Buffer.from(seeds[k % seeds.length]);
    for (let j = 0; j < 1 + (k % 6); j++) b[132 + (rand() % (b.length - 132))] = rand() & 255;
    const m = k % 5 === 0 ? b.subarray(0, 132 + (rand() % (b.length - 132))) : b;
    const d = P.decodeFrames(ab(m));
    assert.equal(typeof d.ok, 'boolean');
    if (d.ok) for (let i = 0; i < Math.min(d.count, 3); i++) { try { void d.frames[i]; } catch { /* khung hỏng: cho phép ném khi truy cập */ } }
    assert.equal(typeof P.readDicomHeader(ab(m)).ok, 'boolean');
  }
  assert.ok(Date.now() - t0 < 20000, 'quá chậm');
});

test('DV: Loader tải tối đa 4 song song, ưu tiên ảnh đang xem, bộ đệm giới hạn', async () => {
  const L = await imp('ui/dicom/loader.js');
  const files = makeSeries({ count: 12, rows: 16, cols: 16, bits: 16 });
  let active = 0, peak = 0;
  const started = [];
  const load = async (url) => {
    started.push(url); active++; peak = Math.max(peak, active);
    await new Promise((r) => setTimeout(r, 15));
    active--;
    if (url === 'bad') return ab(Buffer.from('không phải dicom '.repeat(20)));
    return ab(files[Number(url)].buf);
  };
  let changes = 0;
  const one = 16 * 16 * 2 + 64;
  const ld = new L.Loader({ load, onChange: () => changes++, maxBytes: one * 5 });
  const items = (arr) => arr.map((u) => ({ url: String(u), file: { kind: 'dicom' } }));
  ld.request(items([5, 6, 4, 7, 3, 8, 2, 9, 1, 10, 0, 11]), '5');
  await new Promise((r) => setTimeout(r, 400));
  assert.ok(peak <= 4 && peak >= 2, `đỉnh song song ${peak}`);
  assert.deepEqual(started.slice(0, 3), ['5', '6', '4']);
  assert.ok(changes >= 12);
  let n = 0; for (const [, c] of ld.cache) if (c.state === 'ok') n++;
  assert.ok(n <= 6 && n >= 1, `số mục trong bộ đệm ${n}`);
  assert.ok(ld.peek('5'), 'ảnh đang xem không bị đẩy ra');
  ld.request(items(['bad']), 'bad');
  await new Promise((r) => setTimeout(r, 60));
  assert.equal(ld.state('bad'), 'error'); assert.match(ld.peek('bad').error, /DICOM|ảnh/i);
  ld.dispose();
});

// ---- Đợt 9 sửa lỗi rà soát (nhóm FX-I): B-6 ----
test('FX-I B-6: chặn số khung DICOM và giải khung lười cho DICOM không nén', async () => {
  const P = await imp('ui/dicom/parse.js');
  const t0 = performance.now();
  const bomb = P.decodeFrames(ab(build({ rows: 1, cols: 1, bits: 8, frames: 3000000, pixel: Buffer.alloc(8) })));
  assert.equal(bomb.ok, false); assert.match(bomb.error, /quá nhiều/);
  assert.ok(performance.now() - t0 < 100, 'từ chối nhanh, không cấp phát hàng triệu khung');
  assert.equal(P.decodeFrames(ab(build({ rows: 1, cols: 1, bits: 8, frames: P.MAX_FRAMES + 1, pixel: Buffer.alloc(P.MAX_FRAMES + 1) }))).ok, false);
  const edge = P.decodeFrames(ab(build({ rows: 1, cols: 1, bits: 8, frames: P.MAX_FRAMES, pixel: Buffer.alloc(P.MAX_FRAMES, 9) })));
  assert.equal(edge.ok, true); assert.equal(edge.count, P.MAX_FRAMES);
  assert.equal(typeof Object.getOwnPropertyDescriptor(edge.frames, 7).get, 'function', 'khung chưa giải cho tới khi dùng');
  assert.equal(edge.frames[7][0], 9);
  assert.equal(edge.frames[7], edge.frames[7], 'có nhớ kết quả');
  const some = P.decodeFrames(ab(build({ rows: 4, cols: 4, bits: 16, frames: 3, pixel: u16s(Array.from({ length: 48 }, (_, i) => i)) })));
  assert.equal(some.ok, true); assert.deepEqual(Array.from(some.frames[2]), Array.from({ length: 16 }, (_, i) => 32 + i));
});

test('FX-I B-7: trình xem đọc kích thước PNG/JPEG và từ chối ảnh quá lớn trước khi giải mã', async () => {
  const Z = await imp('ui/dicom/imgsize.js');
  const png = (w, h) => { const b = Buffer.alloc(40); Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]).copy(b); b.writeUInt32BE(13, 8); b.write('IHDR', 12, 'latin1'); b.writeUInt32BE(w, 16); b.writeUInt32BE(h, 20); return new Uint8Array(b); };
  const jpeg = (w, h) => new Uint8Array([0xFF, 0xD8, 0xFF, 0xE0, 0, 4, 0, 0, 0xFF, 0xC0, 0, 11, 8, h >> 8, h & 255, w >> 8, w & 255, 1, 1, 0x11, 0, 0xFF, 0xD9]);
  assert.deepEqual(Z.imageSize(png(640, 480)), { w: 640, h: 480 });
  assert.deepEqual(Z.imageSize(jpeg(1024, 768)), { w: 1024, h: 768 });
  assert.equal(Z.imageSize(new Uint8Array([1, 2, 3])), null);
  assert.throws(() => Z.assertImageSize(png(60000, 60000)), /quá lớn/);
  assert.throws(() => Z.assertImageSize(jpeg(60000, 60000)), /quá lớn/);
  assert.throws(() => Z.assertImageSize(new Uint8Array([0xFF, 0xD8, 0xFF, 0xD9])), /kích thước/);
  assert.doesNotThrow(() => Z.assertImageSize(png(4000, 3000)));
  assert.doesNotThrow(() => Z.assertImageSize(jpeg(4, 4), { rows: 4, cols: 4 }));
  assert.throws(() => Z.assertImageSize(jpeg(60000, 60000), { rows: 4, cols: 4 }));
  assert.throws(() => Z.assertImageSize(jpeg(8, 4), { rows: 4, cols: 4 }), /không khớp/);
  const L = await imp('ui/dicom/loader.js');
  await assert.rejects(() => L.decodeBuffer(png(60000, 60000).buffer, { kind: 'image' }), /quá lớn/);
});