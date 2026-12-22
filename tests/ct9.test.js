// Đợt 9, nhóm CT (chẩn đoán hình ảnh): tiêu đề DICOM Big Endian / Deflated (máy chủ + trình duyệt), giải RLE và JPEG Lossless đúng từng điểm ảnh,
// phạm vi hành nghề trước khi ký, khóa chống trùng khi tải lại, HEIC, giới hạn hàng chờ mất mạng.
// Chạy: node --test --no-warnings tests/ct9.test.js
const { test } = require('node:test');
const assert = require('node:assert/strict');
const zlib = require('node:zlib');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { start } = require('./helper');
const dicomLib = require('../modules/imaging/dicom');

const imp = (rel) => import(pathToFileURL(path.join(__dirname, '..', 'web', 'src', rel)).href);
const ab = (b) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);

// ---------- bộ dựng tệp DICOM nhỏ ----------
const LONG = new Set(['OB', 'OW', 'SQ', 'UN', 'UT']);
const padTo = (b, vr) => (b.length % 2 ? Buffer.concat([b, Buffer.from([vr === 'UI' ? 0 : 32])]) : b);
function el(g, e, vr, val, le = true) {
  const v = padTo(Buffer.isBuffer(val) ? val : Buffer.from(String(val), 'latin1'), vr);
  const w16 = (n) => { const b = Buffer.alloc(2); le ? b.writeUInt16LE(n) : b.writeUInt16BE(n); return b; };
  const w32 = (n) => { const b = Buffer.alloc(4); le ? b.writeUInt32LE(n) : b.writeUInt32BE(n); return b; };
  const head = Buffer.concat([w16(g), w16(e), Buffer.from(vr, 'latin1')]);
  return LONG.has(vr) ? Buffer.concat([head, Buffer.alloc(2), w32(v.length), v]) : Buffer.concat([head, w16(v.length), v]);
}
const us = (n, le = true) => { const b = Buffer.alloc(2); le ? b.writeUInt16LE(n) : b.writeUInt16BE(n); return b; };
const TS = { LE: '1.2.840.10008.1.2.1', BE: '1.2.840.10008.1.2.2', DEFLATE: '1.2.840.10008.1.2.1.99', RLE: '1.2.840.10008.1.2.5', LL: '1.2.840.10008.1.2.4.70', LL57: '1.2.840.10008.1.2.4.57' };

// ds: các phần tử bộ dữ liệu (đã mã hóa theo le); pixel: Buffer hoặc { frags: [Buffer] } (đóng gói)
function build({ ts = TS.LE, name = 'NGUYEN^VAN AN', dob = '19900501', rows = 4, cols = 4, bits = 16, signed = 0, spp = 1, pixel, frags, deflate = false, bodyOverride }) {
  const le = ts !== TS.BE;
  const meta = Buffer.concat([el(2, 2, 'UI', '1.2.840.10008.5.1.4.1.1.7'), el(2, 0x10, 'UI', ts)]);
  const lenEl = el(2, 0, 'UL', (() => { const b = Buffer.alloc(4); b.writeUInt32LE(meta.length); return b; })());
  const ds = [
    el(8, 0x60, 'CS', 'CT', le), el(0x10, 0x10, 'PN', name, le), el(0x10, 0x30, 'DA', dob, le),
    el(0x20, 0x0D, 'UI', '1.2.3.4.5', le), el(0x20, 0x0E, 'UI', '1.2.3.4.5.6', le), el(8, 0x18, 'UI', '1.2.3.4.5.6.7', le),
    el(0x28, 2, 'US', us(spp, le), le), el(0x28, 4, 'CS', spp === 3 ? 'RGB' : 'MONOCHROME2', le),
    el(0x28, 0x10, 'US', us(rows, le), le), el(0x28, 0x11, 'US', us(cols, le), le),
    el(0x28, 0x100, 'US', us(bits, le), le), el(0x28, 0x101, 'US', us(bits, le), le), el(0x28, 0x102, 'US', us(bits - 1, le), le), el(0x28, 0x103, 'US', us(signed, le), le),
  ];
  if (frags) {
    const item = (b) => { const h = Buffer.alloc(8); h.writeUInt16LE(0xFFFE, 0); h.writeUInt16LE(0xE000, 2); h.writeUInt32LE(b.length, 4); return Buffer.concat([h, b]); };
    const end = Buffer.from([0xFE, 0xFF, 0xDD, 0xE0, 0, 0, 0, 0]);
    ds.push(Buffer.concat([Buffer.from([0xE0, 0x7F, 0x10, 0x00]), Buffer.from('OB\0\0', 'latin1'), Buffer.from([255, 255, 255, 255]), item(Buffer.alloc(0)), ...frags.map((f) => item(padTo(f, 'OB'))), end]));
  } else ds.push(el(0x7FE0, 0x10, bits === 8 ? 'OB' : 'OW', pixel, le));
  let body = Buffer.concat(ds);
  if (deflate) body = zlib.deflateRawSync(body);
  if (bodyOverride) body = bodyOverride;
  return Buffer.concat([Buffer.alloc(128), Buffer.from('DICM'), lenEl, meta, body]);
}

// ---------- mã hóa RLE (PackBits) ----------
function packBits(plane) {
  const out = [];
  let i = 0;
  while (i < plane.length) {
    let r = 1;
    while (i + r < plane.length && plane[i + r] === plane[i] && r < 128) r++;
    if (r >= 2) { out.push(257 - r, plane[i]); i += r; continue; }
    const s = i; let n = 0;
    while (i < plane.length && n < 128 && !(i + 1 < plane.length && plane[i] === plane[i + 1])) { i++; n++; }
    out.push(n - 1, ...plane.slice(s, i));
  }
  return Buffer.from(out);
}
function rleFrame(planes) {
  const segs = planes.map((p) => { const b = packBits(p); return b.length % 2 ? Buffer.concat([b, Buffer.from([0])]) : b; });
  const head = Buffer.alloc(64); head.writeUInt32LE(planes.length, 0);
  let off = 64;
  segs.forEach((s, k) => { head.writeUInt32LE(off, 4 + 4 * k); off += s.length; });
  return Buffer.concat([head, ...segs]);
}

// ---------- mã hóa JPEG Lossless (Huffman: 17 mã dài 5 bit, mã của loại s là s) ----------
function jpegLossless({ data, rows, cols, comps = 1, precision, ss = 1, pt = 0, dri = 0 }) {
  const seg = (m, body) => { const b = Buffer.alloc(4); b.writeUInt8(0xFF, 0); b.writeUInt8(m, 1); b.writeUInt16BE(body.length + 2, 2); return Buffer.concat([b, body]); };
  const bits = Buffer.alloc(16); bits[4] = 17;
  const dht = seg(0xC4, Buffer.concat([Buffer.from([0x00]), bits, Buffer.from(Array.from({ length: 17 }, (_, i) => i))]));
  const sof = seg(0xC3, Buffer.concat([Buffer.from([precision, rows >> 8, rows & 255, cols >> 8, cols & 255, comps]), ...Array.from({ length: comps }, (_, c) => Buffer.from([c + 1, 0x11, 0]))]));
  const sos = seg(0xDA, Buffer.concat([Buffer.from([comps]), ...Array.from({ length: comps }, (_, c) => Buffer.from([c + 1, 0x00])), Buffer.from([ss, 0, pt])]));
  const driSeg = dri ? seg(0xDD, Buffer.from([dri >> 8, dri & 255])) : Buffer.alloc(0);
  const out = [];
  let acc = 0, nb = 0;
  const put = (v, n) => { for (let i = n - 1; i >= 0; i--) { acc = (acc << 1) | ((v >> i) & 1); if (++nb === 8) { out.push(acc); if (acc === 0xFF) out.push(0); acc = 0; nb = 0; } } };
  const flushBits = () => { while (nb) put(1, 1); };
  const mask = (1 << (precision - pt)) - 1, init = 1 << (precision - pt - 1);
  const px = (i, c) => (data[i * comps + c] >> pt) & mask;
  let restartAt = 0, rst = 0;
  for (let i = 0; i < rows * cols; i++) {
    if (dri && i > 0 && i % dri === 0) { flushBits(); out.push(0xFF, 0xD0 + (rst++ & 7)); restartAt = i; }
    const x = i % cols;
    for (let c = 0; c < comps; c++) {
      let pred;
      if (i === restartAt) pred = init;
      else if (i < restartAt + cols) pred = px(i - 1, c);
      else if (x === 0) pred = px(i - cols, c);
      else {
        const ra = px(i - 1, c), rb = px(i - cols, c), rc = px(i - cols - 1, c);
        pred = [0, ra, rb, rc, ra + rb - rc, ra + ((rb - rc) >> 1), rb + ((ra - rc) >> 1), (ra + rb) >> 1][ss];
      }
      let diff = (px(i, c) - pred) & mask;
      if (diff >= (1 << (precision - pt - 1))) diff -= 1 << (precision - pt);   // sai số theo modulo 2^(P-Pt), dải [-2^(n-1), 2^(n-1))
      const ab2 = Math.abs(diff);
      const s = ab2 === 0 ? 0 : 32 - Math.clz32(ab2);
      put(s, 5);
      if (s && s < 16) put(diff < 0 ? diff + (1 << s) - 1 : diff, s);
    }
  }
  flushBits();
  return Buffer.concat([Buffer.from([0xFF, 0xD8]), dht, sof, driSeg, sos, Buffer.from(out), Buffer.from([0xFF, 0xD9])]);
}

// ảnh thử có đủ dải: gradient + nhiễu giả ngẫu nhiên xác định
function sample(rows, cols, comps, precision) {
  const max = (1 << precision) - 1, d = new Array(rows * cols * comps);
  let seed = 12345;
  for (let i = 0; i < d.length; i++) { seed = (seed * 1103515245 + 12345) & 0x7FFFFFFF; d[i] = ((i * 37) % (max + 1) + (seed % 50)) & max; }
  d[0] = 0; d[1] = max; d[d.length - 1] = max;
  return d;
}
const le16 = (arr) => { const b = Buffer.alloc(arr.length * 2); arr.forEach((v, i) => b.writeUInt16LE(v, i * 2)); return b; };

// ================= Máy chủ: tiêu đề DICOM =================
test('CT-1: máy chủ đọc tiêu đề Explicit VR Big Endian', () => {
  const buf = build({ ts: TS.BE, rows: 6, cols: 5, pixel: le16(new Array(30).fill(1)) });
  // Big Endian: pixel phải viết BE nhưng máy chủ không đọc điểm ảnh
  const h = dicomLib.readHeader(buf);
  assert.equal(h.transfer_syntax, TS.BE);
  assert.equal(h.patient_name, 'NGUYEN^VAN AN'); assert.equal(h.birth_date, '19900501'); assert.equal(h.modality, 'CT');
  assert.equal(h.study_uid, '1.2.3.4.5'); assert.equal(h.rows, 6); assert.equal(h.cols, 5);
  assert.equal(dicomLib.matchPatient(h, { full_name: 'Nguyễn Văn An', dob: '1990-05-01' }), 'ok');
  assert.equal(dicomLib.matchPatient(h, { full_name: 'Trần Thị Bình', dob: '1990-05-01' }), 'mismatch');
});

test('CT-2: máy chủ đọc tiêu đề Deflated Explicit VR LE (node:zlib), kể cả khi chỉ có phần đầu tệp', () => {
  const full = build({ ts: TS.DEFLATE, deflate: true, rows: 8, cols: 8, pixel: le16(sample(8, 8, 1, 16)) });
  const h = dicomLib.readHeader(full);
  assert.equal(h.transfer_syntax, TS.DEFLATE);
  assert.equal(h.patient_name, 'NGUYEN^VAN AN'); assert.equal(h.rows, 8);
  assert.equal(dicomLib.matchPatient(h, { full_name: 'Nguyễn Văn An', dob: '1990-05-01' }), 'ok');
  assert.equal(dicomLib.matchPatient(h, { full_name: 'Nguyễn Văn An', dob: '1991-05-01' }), 'mismatch');
  const cut = dicomLib.readHeader(full.subarray(0, full.length - 40));   // tệp bị cắt: vẫn đọc được phần đầu
  assert.equal(cut.patient_name, 'NGUYEN^VAN AN');
  const bad = Buffer.from(full); bad.fill(0xAB, bad.length - 60);        // dữ liệu hỏng: không ném lỗi
  assert.doesNotThrow(() => dicomLib.readHeader(bad));
});

test('CT-3: Deflated bom giải nén: giới hạn đầu ra, không treo, trả trường rỗng', () => {
  const bomb = build({ ts: TS.DEFLATE, rows: 1, cols: 1, pixel: le16([1]), bodyOverride: zlib.deflateRawSync(Buffer.alloc(64 * 1024 * 1024)) });
  const t0 = Date.now();
  const h = dicomLib.readHeader(bomb);
  assert.ok(h && Date.now() - t0 < 3000);
});

// ================= Trình duyệt: giải mã =================
test('CT-4: trình duyệt đọc Big Endian + Deflated (inflateDeflated), đối chiếu đúng điểm ảnh', async () => {
  const P = await imp('ui/dicom/parse.js');
  const px = sample(5, 7, 1, 16), le = Buffer.from(le16(px));
  // Deflated
  const df = build({ ts: TS.DEFLATE, deflate: true, rows: 5, cols: 7, pixel: le });
  const raw = P.decodeFrames(ab(df));
  assert.equal(raw.ok, false); assert.match(raw.error, /Deflate/);                  // chưa giải nén thì báo rõ
  const inflated = await P.inflateDeflated(ab(df));
  const d = P.decodeFrames(inflated);
  assert.equal(d.ok, true, d.error);
  assert.deepEqual(Array.from(d.frames[0]), px);
  assert.equal(P.readDicomHeader(inflated).tags.patientName, 'NGUYEN^VAN AN');
  // Big Endian
  const be = Buffer.alloc(px.length * 2); px.forEach((v, i) => be.writeUInt16BE(v, i * 2));
  const b = P.decodeFrames(ab(build({ ts: TS.BE, rows: 5, cols: 7, pixel: be })));
  assert.equal(b.ok, true, b.error); assert.deepEqual(Array.from(b.frames[0]), px);
  // Tệp hỏng không ném lỗi
  await assert.rejects(() => P.inflateDeflated(ab(build({ ts: TS.DEFLATE, rows: 5, cols: 7, pixel: le, bodyOverride: Buffer.alloc(300, 0xFF) }))), /Deflate|nén/);
});

test('CT-5: RLE Lossless đúng từng điểm ảnh (8 bit, 16 bit có dấu, RGB)', async () => {
  const P = await imp('ui/dicom/parse.js');
  // 8 bit
  const p8 = sample(6, 9, 1, 8);
  let d = P.decodeFrames(ab(build({ ts: TS.RLE, rows: 6, cols: 9, bits: 8, frags: [rleFrame([Buffer.from(p8)])] })));
  assert.equal(d.ok, true, d.error); assert.deepEqual(Array.from(d.frames[0]), p8);
  // 16 bit không dấu: đoạn 0 = byte cao, đoạn 1 = byte thấp; có cả chuỗi lặp để thử nhánh lặp
  const p16 = sample(6, 9, 1, 16).map((v, i) => (i % 11 < 4 ? 40000 : v));
  const hi = Buffer.from(p16.map((v) => v >> 8)), lo = Buffer.from(p16.map((v) => v & 255));
  d = P.decodeFrames(ab(build({ ts: TS.RLE, rows: 6, cols: 9, bits: 16, frags: [rleFrame([hi, lo])] })));
  assert.equal(d.ok, true, d.error); assert.deepEqual(Array.from(d.frames[0]), p16);
  // 16 bit có dấu
  const s16 = p16.map((v) => (v & 0xFFFF) - (v & 0x8000 ? 65536 : 0));
  const u16 = s16.map((v) => v & 0xFFFF);
  d = P.decodeFrames(ab(build({ ts: TS.RLE, rows: 6, cols: 9, bits: 16, signed: 1, frags: [rleFrame([Buffer.from(u16.map((v) => v >> 8)), Buffer.from(u16.map((v) => v & 255))])] })));
  assert.equal(d.ok, true, d.error); assert.ok(d.frames[0] instanceof Int16Array); assert.deepEqual(Array.from(d.frames[0]), s16);
  // RGB (3 đoạn, mặt phẳng R, G, B)
  const n = 4 * 5, R = Buffer.from(sample(4, 5, 1, 8)), G = Buffer.from(R.map((v) => 255 - v)), B = Buffer.alloc(n, 77);
  d = P.decodeFrames(ab(build({ ts: TS.RLE, rows: 4, cols: 5, bits: 8, spp: 3, frags: [rleFrame([R, G, B])] })));
  assert.equal(d.ok, true, d.error); assert.equal(d.kind, 'rgb');
  for (let i = 0; i < n; i++) assert.deepEqual([d.frames[0][3 * i], d.frames[0][3 * i + 1], d.frames[0][3 * i + 2]], [R[i], G[i], B[i]]);
});

test('CT-6: JPEG Lossless đúng từng điểm ảnh: dự đoán 1-7, 8/12/16 bit, 3 kênh, điểm biến đổi, khởi động lại', async () => {
  const J = await imp('ui/dicom/jpeg-lossless.js');
  for (const precision of [8, 12, 16]) {
    for (let ss = 1; ss <= 7; ss++) {
      const rows = 7, cols = 9, data = sample(rows, cols, 1, precision);
      const r = J.decodeJpegLossless(new Uint8Array(jpegLossless({ data, rows, cols, precision, ss })));
      assert.equal(r.precision, precision); assert.equal(r.rows, rows); assert.equal(r.cols, cols);
      assert.deepEqual(Array.from(r.data), data, `P${precision} Ss${ss}`);
    }
  }
  const rgb = sample(5, 6, 3, 8);
  assert.deepEqual(Array.from(J.decodeJpegLossless(new Uint8Array(jpegLossless({ data: rgb, rows: 5, cols: 6, comps: 3, precision: 8, ss: 4 }))).data), rgb);
  const pt = sample(5, 6, 1, 12).map((v) => v & ~3);                   // Pt = 2: hai bit thấp bằng 0
  assert.deepEqual(Array.from(J.decodeJpegLossless(new Uint8Array(jpegLossless({ data: pt, rows: 5, cols: 6, precision: 12, ss: 1, pt: 2 }))).data), pt);
  const rs = sample(6, 8, 1, 12);                                       // khởi động lại mỗi hàng
  assert.deepEqual(Array.from(J.decodeJpegLossless(new Uint8Array(jpegLossless({ data: rs, rows: 6, cols: 8, precision: 12, ss: 6, dri: 8 }))).data), rs);
  // dữ liệu hỏng / cắt ngắn: ném Error tiếng Việt, không treo
  const good = jpegLossless({ data: sample(7, 9, 1, 12), rows: 7, cols: 9, precision: 12 });
  assert.throws(() => J.decodeJpegLossless(new Uint8Array(good.subarray(0, good.length - 30))), /JPEG Lossless/);
  assert.throws(() => J.decodeJpegLossless(new Uint8Array([1, 2, 3, 4, 5])), /JPEG Lossless/);
});

test('CT-7: tệp DICOM JPEG Lossless (.70 và .57): 16 bit không dấu / có dấu, 8 bit; JPEG 2000 và JPEG-LS báo chưa xem được', async () => {
  const P = await imp('ui/dicom/parse.js');
  const rows = 6, cols = 8, u = sample(rows, cols, 1, 16);
  for (const ts of [TS.LL, TS.LL57]) {
    const d = P.decodeFrames(ab(build({ ts, rows, cols, bits: 16, frags: [jpegLossless({ data: u, rows, cols, precision: 16, ss: ts === TS.LL ? 1 : 5 })] })));
    assert.equal(d.ok, true, d.error); assert.equal(d.kind, 'mono'); assert.deepEqual(Array.from(d.frames[0]), u);
  }
  const s = u.map((v) => (v & 0x8000 ? v - 65536 : v));
  const ds = P.decodeFrames(ab(build({ ts: TS.LL, rows, cols, bits: 16, signed: 1, frags: [jpegLossless({ data: u, rows, cols, precision: 16 })] })));
  assert.ok(ds.frames[0] instanceof Int16Array); assert.deepEqual(Array.from(ds.frames[0]), s);
  const p8 = sample(rows, cols, 1, 8);
  const d8 = P.decodeFrames(ab(build({ ts: TS.LL, rows, cols, bits: 8, frags: [jpegLossless({ data: p8, rows, cols, precision: 8 })] })));
  assert.deepEqual(Array.from(d8.frames[0]), p8);
  // kích thước không khớp: báo lỗi, không ném
  const wrong = P.decodeFrames(ab(build({ ts: TS.LL, rows: 5, cols, bits: 16, frags: [jpegLossless({ data: u, rows, cols, precision: 16 })] })));
  assert.equal(wrong.ok, false);
  for (const [ts, name] of [['1.2.840.10008.1.2.4.90', /JPEG 2000/], ['1.2.840.10008.1.2.4.80', /JPEG-LS/]]) {
    const j = P.decodeFrames(ab(build({ ts, rows, cols, bits: 16, frags: [Buffer.alloc(16, 1)] })));
    assert.equal(j.ok, false); assert.match(j.error, name); assert.match(j.error, /chưa xem được trên trình duyệt/); assert.match(j.error, /phần mềm chuyên dụng/);
  }
});

// ================= Hàng chờ mất mạng (phần thuần) =================
test('CT-8: giới hạn hàng chờ mất mạng, khóa chống trùng, hết hạn, đúng người + phòng khám', async () => {
  const Q = await imp('staff/cd/upq-core.js');
  const mk = (o) => ({ id: 1, userId: 5, clinic: 'a', orderId: 9, size: 1000, status: 'pending', createdAt: 0, attempts: 0, nextAt: 0, ...o });
  assert.equal(Q.roomFor([], 5, 'a', 1000).ok, true);
  assert.match(Q.roomFor([], 5, 'a', Q.LIMIT.fileBytes + 1).reason, /25 MB/);
  assert.match(Q.roomFor([], 5, 'a', 0).reason, /rỗng/);
  const many = Array.from({ length: Q.LIMIT.files }, (_, i) => mk({ id: i + 1 }));
  assert.match(Q.roomFor(many, 5, 'a', 10).reason, /40 tệp/);
  assert.equal(Q.roomFor(many, 6, 'a', 10).ok, true, 'người khác không bị tính');
  const big = Array.from({ length: 5 }, (_, i) => mk({ id: i + 1, size: 24 * 1048576 }));
  assert.match(Q.roomFor(big, 5, 'a', 5 * 1048576).reason, /120 MB/);
  assert.equal(Q.roomFor(big, 5, 'b', 5 * 1048576).ok, true, 'phòng khám khác');
  const key = Q.makeKey(new Uint8Array(16).fill(171));
  assert.match(key, /^[A-Za-z0-9_-]{8,64}$/);
  // đến hạn: chỉ việc của đúng người, đúng phòng khám, đã đến giờ; thứ tự tạo
  const items = [mk({ id: 3, createdAt: 3 }), mk({ id: 2, createdAt: 2, nextAt: 9e12 }), mk({ id: 4, userId: 6 }), mk({ id: 5, clinic: 'b' }), mk({ id: 6, status: 'failed' })];
  assert.deepEqual(Q.due(items, { userId: 5, clinic: 'a', now: 100 }).map((x) => x.id), [3]);
  assert.deepEqual(Q.due(items, { userId: 5, clinic: 'a', now: 100, force: true }).map((x) => x.id), [2, 3]);
  // kết quả
  assert.equal(Q.classify({ network: true }), 'retry'); assert.equal(Q.classify({ status: 503 }), 'retry'); assert.equal(Q.classify({ status: 401 }), 'auth');
  assert.equal(Q.classify({ status: 409 }), 'fail'); assert.equal(Q.classify({ status: 200 }), 'ok');
  const it = mk({ blob: { x: 1 } });
  assert.deepEqual(Q.applyOutcome(it, 'ok', 0), { remove: true });
  assert.equal(Q.applyOutcome(it, 'retry', 1000).patch.attempts, 1);
  const f = Q.applyOutcome(it, 'fail', 0, { error: 'Ca đã đóng' }).patch;
  assert.equal(f.status, 'failed'); assert.equal(f.blob, null);
  assert.equal(Q.expiredAll([mk({ createdAt: 0 })], Q.LIMIT.ttlMs + 1).length, 1);
  assert.equal(Q.expiredAll([mk({ createdAt: 0 })], 1000).length, 0);
  assert.deepEqual(Q.missingParts(5, [0, 2, 3]), [1, 4]);
});

test('CT-9: HEIC báo rõ cách chụp / chọn ảnh JPEG', async () => {
  const L = await imp('staff/cd/lib.js');
  assert.equal(L.isHeic('IMG_1.HEIC'), true); assert.equal(L.isHeic('a.jpg', 'image/heif'), true); assert.equal(L.isHeic('a.jpg', 'image/jpeg'), false);
  assert.equal(L.HEIC_MSG, 'Ảnh HEIC chưa nhận. Trên iPhone: Cài đặt > Camera > Định dạng > Tương thích nhất, hoặc chọn ảnh JPEG');
});

// ================= Máy chủ: phạm vi hành nghề, khóa chống trùng, HEIC =================
async function login(t, username, password = 'Passw0rd123') {
  const c = t.client();
  await c.post('/api/auth/login', { username, password });
  await c.post('/api/auth/password', { old_password: password, new_password: password + 'x' });
  return c;
}
async function partner(t, o) {
  const username = 'p' + Math.random().toString(36).slice(2, 9), password = 'Passw0rd123';
  const r = await t.admin.post('/api/users', { username, full_name: o.full_name || username, password, kind: 'partner', ...o });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const c = await login(t, username, password);
  c.userId = r.data.id;
  return c;
}
const P = '/api/imaging/ptl';
const rep = { description: 'Không thấy tổn thương nhu mô.', conclusion: 'Chưa thấy bất thường.' };

async function world() {
  const t = await start(), db = t.db, w = { t, db, n: 0 };
  w.doctor = await t.login('doctor');
  w.svc = db.get("SELECT id FROM services WHERE category = 'imaging' LIMIT 1")?.id ?? db.run("INSERT INTO services(code, name, category, price) VALUES ('CT-C9','CT sọ não','imaging',1500000)").id;
  w.pat = db.run("INSERT INTO patients(code, full_name, dob, gender) VALUES ('BN-C9','Nguyễn Văn An','1990-05-01','male')").id;
  w.pA = db.run("INSERT INTO ph_partners(code, name, types) VALUES ('DT-C9-A','Trung tâm A','imaging')").id;
  w.staffA = await partner(t, { partner_type: 'imaging', partner_id: w.pA, partner_role: 'staff' });
  w.docA = await partner(t, { partner_type: 'imaging', partner_id: w.pA, partner_role: 'doctor', practice_license_no: 'CCHN-C9-1', full_name: 'BS. Lê Minh' });
  w.mk = async (modality = 'CT') => {
    const v = db.run("INSERT INTO visits(code, patient_id, doctor_id, status) VALUES (?,?,?,'examining')", 'V-C9' + (++w.n) + Math.random().toString(36).slice(2, 6), w.pat, w.doctor.userId).id;
    const vs = db.run('INSERT INTO visit_services(visit_id, service_id, unit_price, ordered_by) VALUES (?,?,?,?)', v, w.svc, 1500000, w.doctor.userId).id;
    const r = await w.doctor.post('/api/imaging/orders', { visit_service_id: vs, partner_id: w.pA, consent: true, modality, body_part: 'Sọ não', partner_cost: 400000 });
    assert.equal(r.status, 200, JSON.stringify(r.data));
    db.run("INSERT INTO img_ext_files(order_id, kind, name, size, parts, status, sha256) VALUES (?,?,?,?,?,?,?)", r.data.id, 'dicom', 'a.dcm', 10, 1, 'ready', 'ab'.repeat(32));
    return r.data;
  };
  return w;
}
const scope = (w, user, modalities, note) => w.t.admin.put('/api/imaging/reader-scopes/' + user.userId, { modalities, note });

test('CT-10: ký bị chặn khi chưa khai báo / không phù hợp phạm vi hành nghề; ký được khi đúng; ca đã ký giữ nguyên quy tắc', async () => {
  const w = await world();
  try {
  const ct = await w.mk('CT'), us2 = await w.mk('US');
  // chưa khai báo
  let s = await w.docA.post(`${P}/orders/${ct.id}/sign`, rep);
  assert.equal(s.status, 409); assert.match(s.data.error, /chưa được khai báo/); assert.equal(s.data.license, 'scope');
  // nhân viên đối tác không có quyền xem / sửa phạm vi; bác sĩ phòng khám cũng không
  assert.equal((await w.staffA.put('/api/imaging/reader-scopes/' + w.docA.userId, { modalities: ['CT'] })).status, 403);
  assert.equal((await w.doctor.put('/api/imaging/reader-scopes/' + w.docA.userId, { modalities: ['CT'] })).status, 403);
  // giá trị sai
  assert.equal((await scope(w, w.docA, ['CT', 'XYZ'])).status, 400);
  assert.equal((await scope(w, w.docA, 'CT')).status, 400);
  assert.equal((await w.t.admin.put('/api/imaging/reader-scopes/' + w.staffA.userId, { modalities: ['CT'] })).status, 400, 'chỉ bác sĩ đọc phim');
  // chỉ có siêu âm + X-quang: ca CT bị chặn, lời rõ
  assert.equal((await scope(w, w.docA, ['US', 'XR'], 'CCHN siêu âm, X-quang')).status, 200);
  s = await w.docA.post(`${P}/orders/${ct.id}/sign`, rep);
  assert.equal(s.status, 409); assert.match(s.data.error, /CT \(cắt lớp vi tính\)/); assert.match(s.data.error, /phạm vi/);
  assert.equal(w.db.get('SELECT status FROM img_ext_orders WHERE id = ?', ct.id).status !== 'submitted', true);
  // ca siêu âm ký được
  s = await w.docA.post(`${P}/orders/${us2.id}/sign`, rep);
  assert.equal(s.status, 200, JSON.stringify(s.data));
  // thêm CT thì ký được ca CT
  await scope(w, w.docA, ['CT']);
  assert.equal((await w.docA.post(`${P}/orders/${ct.id}/sign`, rep)).status, 200);
  // phạm vi của chính mình + nhật ký
  assert.deepEqual((await w.docA.get(`${P}/my-scope`)).data.modalities, ['CT']);
  const list = await w.t.admin.get('/api/imaging/reader-scopes');
  assert.equal(list.status, 200); assert.deepEqual(list.data.find((u) => u.id === w.docA.userId).modalities, ['CT']);
  assert.ok(w.db.all("SELECT * FROM audit_log WHERE action = 'reader_scope'").length >= 2);
  // xóa phạm vi: lại bị chặn
  const again = await w.mk('CT');
  await scope(w, w.docA, []);
  assert.equal((await w.docA.post(`${P}/orders/${again.id}/sign`, rep)).status, 409);
  // ALL: mọi loại
  await scope(w, w.docA, ['ALL']);
  assert.equal((await w.docA.post(`${P}/orders/${again.id}/sign`, rep)).status, 200);
  } finally { await w.t.stop(); }
});

test('CT-11: kiểm hạn CCHN cũ vẫn chạy (CCHN hết hạn bị chặn dù phạm vi đủ)', async () => {
  const w = await world();
  try {
  await scope(w, w.docA, ['ALL']);
  const o = await w.mk('CT');
  w.db.run("UPDATE users SET license_expires_at = '2020-01-01' WHERE id = ?", w.docA.userId);
  const s = await w.docA.post(`${P}/orders/${o.id}/sign`, rep);
  assert.equal(s.status, 409); assert.equal(s.data.license, 'invalid');
  } finally { await w.t.stop(); }
});

test('CT-12: khóa chống trùng khi tải lại: cùng ca + client_key trả đúng tệp cũ, tiếp tục phần dở, không tạo bản trùng', async () => {
  const w = await world();
  try {
  const o = await w.mk('CT');
  const data = Buffer.concat([build({ rows: 2, cols: 2, pixel: le16([1, 2, 3, 4]) }), Buffer.alloc(1024 * 1024 + 500, 7)]);
  const key = 'ckey-abcdef-0001';
  const open = { name: 'a.dcm', size: data.length, kind: 'dicom', client_key: key };
  const a = await w.staffA.post(`${P}/orders/${o.id}/files`, open);
  assert.equal(a.status, 200, JSON.stringify(a.data)); assert.equal(a.data.parts, 2); assert.equal(a.data.duplicate, undefined);
  // phần 0 lên, mất mạng trước phần 1, app gửi lại: cùng mã -> cùng tệp, báo đã có phần 0
  assert.equal((await w.staffA.put(`${P}/files/${a.data.id}/parts/0`, { data: data.subarray(0, 1048576).toString('base64') })).status, 200);
  const b = await w.staffA.post(`${P}/orders/${o.id}/files`, open);
  assert.equal(b.status, 200); assert.equal(b.data.id, a.data.id); assert.equal(b.data.duplicate, true); assert.deepEqual(b.data.have, [0]); assert.equal(b.data.status, 'uploading');
  assert.equal((await w.staffA.put(`${P}/files/${a.data.id}/parts/1`, { data: data.subarray(1048576).toString('base64') })).status, 200);
  const c = await w.staffA.post(`${P}/files/${a.data.id}/complete`, {});
  assert.equal(c.status, 200, JSON.stringify(c.data));
  // phản hồi complete bị mất, app gửi lại từ đầu: trả tệp đã xong, không tạo thêm
  const d = await w.staffA.post(`${P}/orders/${o.id}/files`, open);
  assert.equal(d.status, 200); assert.equal(d.data.id, a.data.id); assert.equal(d.data.status, 'ready'); assert.equal(d.data.file.status, 'ready');
  assert.equal(w.db.get('SELECT COUNT(*) AS n FROM img_ext_files WHERE client_key = ?', key).n, 1);
  // mã dùng cho tệp khác: 409; mã sai dạng: 400; không mã: tạo bản mới như cũ
  assert.equal((await w.staffA.post(`${P}/orders/${o.id}/files`, { ...open, name: 'b.dcm' })).status, 409);
  assert.equal((await w.staffA.post(`${P}/orders/${o.id}/files`, { ...open, client_key: 'x y' })).status, 400);
  assert.equal((await w.staffA.post(`${P}/orders/${o.id}/files`, { name: 'c.dcm', size: 100, kind: 'dicom' })).status, 200);
  // cùng mã ở ca khác là tệp khác
  const o2 = await w.mk('CT');
  const e = await w.staffA.post(`${P}/orders/${o2.id}/files`, open);
  assert.equal(e.status, 200); assert.notEqual(e.data.id, a.data.id); assert.equal(e.data.duplicate, undefined);
  // tệp bị từ chối: mã đó không dùng lại được
  const bad = await w.staffA.post(`${P}/orders/${o2.id}/files`, { name: 'x.dcm', size: 10, kind: 'dicom', client_key: 'ckey-bad-0002' });
  await w.staffA.put(`${P}/files/${bad.data.id}/parts/0`, { data: Buffer.alloc(10).toString('base64') });
  assert.equal((await w.staffA.post(`${P}/files/${bad.data.id}/complete`, {})).status, 400);
  const again = await w.staffA.post(`${P}/orders/${o2.id}/files`, { name: 'x.dcm', size: 10, kind: 'dicom', client_key: 'ckey-bad-0002' });
  assert.equal(again.status, 409); assert.match(again.data.error, /DICOM/);
  } finally { await w.t.stop(); }
});

test('CT-13: HEIC bị từ chối rõ ràng (theo tên tệp và theo nội dung)', async () => {
  const w = await world();
  try {
  const o = await w.mk('CT');
  const MSG = 'Ảnh HEIC chưa nhận. Trên iPhone: Cài đặt > Camera > Định dạng > Tương thích nhất, hoặc chọn ảnh JPEG';
  const r = await w.staffA.post(`${P}/orders/${o.id}/files`, { name: 'IMG_0001.HEIC', size: 100, kind: 'image' });
  assert.equal(r.status, 400); assert.equal(r.data.error, MSG);
  const heic = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypheic', 'latin1'), Buffer.alloc(40)]);
  const f = await w.staffA.post(`${P}/orders/${o.id}/files`, { name: 'anh.jpg', size: heic.length, kind: 'image' });
  assert.equal(f.status, 200);
  await w.staffA.put(`${P}/files/${f.data.id}/parts/0`, { data: heic.toString('base64') });
  const c = await w.staffA.post(`${P}/files/${f.data.id}/complete`, {});
  assert.equal(c.status, 400); assert.equal(c.data.error, MSG);
  } finally { await w.t.stop(); }
});

// ---- Đợt 9 sửa lỗi rà soát (nhóm FX-I): B-14, B-13 ----
test('FX-I B-14: JPEG Lossless cụt báo lỗi; kích thước SOF so với DICOM trước khi cấp phát', async () => {
  const J = await imp('ui/dicom/jpeg-lossless.js'), P = await imp('ui/dicom/parse.js');
  // thân ảnh rỗng: trước đây "giải được" ra ảnh đen
  const full = jpegLossless({ data: sample(40, 40, 1, 12), rows: 40, cols: 40, precision: 12 });
    const empty = Buffer.concat([full.subarray(0, full.indexOf(Buffer.from([0xFF, 0xDA])) + 2 + 8), Buffer.from([0xFF, 0xD9])]);
  assert.throws(() => J.decodeJpegLossless(new Uint8Array(empty)), /JPEG Lossless/);
  for (const cut of [20, 60, 120]) assert.throws(() => J.decodeJpegLossless(new Uint8Array(full.subarray(0, full.length - cut))), /JPEG Lossless/);
  assert.equal(J.decodeJpegLossless(new Uint8Array(full)).rows, 40, 'tệp đủ vẫn giải được');
  // SOF 6000x6000 nhưng DICOM 4x4: từ chối trước khi cấp phát, nhanh
  const big = Buffer.from(jpegLossless({ data: sample(4, 4, 1, 12), rows: 4, cols: 4, precision: 12 }));
  const i = big.indexOf(Buffer.from([0xFF, 0xC3]));
  big.writeUInt16BE(6000, i + 5); big.writeUInt16BE(6000, i + 7);
  const t0 = performance.now();
  assert.throws(() => J.decodeJpegLossless(new Uint8Array(big), { rows: 4, cols: 4, comps: 1 }), /không khớp/);
  assert.ok(performance.now() - t0 < 50);
  const d = P.decodeFrames(ab(build({ ts: TS.LL, rows: 4, cols: 4, bits: 16, frags: [big] })));
  assert.equal(d.ok, false); assert.match(d.error, /không khớp/);
});

test('FX-I B-13: hàng chờ chỉ bị xóa khi phiên đã hết (401) và lần cuối thấy hợp lệ quá 8 giờ', async () => {
  const Q = await imp('staff/cd/upq-core.js');
  const H = 3600e3, now = 1e12;
  assert.equal(Q.SESSION_GRACE_MS, 8 * H);
  assert.equal(Q.sessionLapsed(now - 9 * H, now, true), true);
  assert.equal(Q.sessionLapsed(now - 7 * H, now, true), false, 'chưa quá 8 giờ: giữ việc (mất sóng, đăng nhập lại là gửi tiếp)');
  assert.equal(Q.sessionLapsed(now - 9 * H, now, false), false, 'phiên còn hợp lệ: không xóa');
  assert.equal(Q.sessionLapsed(null, now, true), false, 'chưa biết lần cuối: giữ hạn 24 giờ');
  assert.equal(Q.LIMIT.ttlMs, 24 * H, 'hạn 24 giờ theo createdAt giữ nguyên');
});