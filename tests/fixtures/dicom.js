// Tạo tệp DICOM Part 10 tối giản để kiểm thử (không thư viện): đơn sắc 8/16 bit, không nén,
// Explicit VR Little Endian (mặc định) hoặc Implicit VR Little Endian, một hoặc nhiều khung (frame).
//   const { makeDicom, makeSeries } = require('./fixtures/dicom');
//   const buf = makeDicom({ patientName: 'NGUYEN^VAN AN', birthDate: '19900501', modality: 'CT', instance: 1 });
//   const files = makeSeries({ count: 5, patientName: 'NGUYEN^VAN AN' });   // [{ name, buf, sop_uid, instance }]
const EXPLICIT = '1.2.840.10008.1.2.1', IMPLICIT = '1.2.840.10008.1.2';
const LONG_VR = new Set(['OB', 'OW', 'OF', 'OD', 'OL', 'SQ', 'UT', 'UN', 'UC', 'UR']);
const SOP_CLASS = { CT: '1.2.840.10008.5.1.4.1.1.2', MR: '1.2.840.10008.5.1.4.1.1.4', CR: '1.2.840.10008.5.1.4.1.1.1', DX: '1.2.840.10008.5.1.4.1.1.1.1', US: '1.2.840.10008.5.1.4.1.1.6.1', OT: '1.2.840.10008.5.1.4.1.1.7' };

let uidSeq = 0;
const newUid = () => `1.2.826.0.1.3680043.10.999.${Date.now() % 1e9}.${process.pid % 1e5}.${++uidSeq}`;

// Giá trị của phần tử: chuỗi (đệm về độ dài chẵn) hoặc Buffer / mảng số US.
function valueBuf(vr, v) {
  if (Buffer.isBuffer(v)) return v.length % 2 ? Buffer.concat([v, Buffer.alloc(1)]) : v;
  if (vr === 'US') { const b = Buffer.alloc(2 * [].concat(v).length); [].concat(v).forEach((n, i) => b.writeUInt16LE(n, i * 2)); return b; }
  if (vr === 'UL') { const b = Buffer.alloc(4); b.writeUInt32LE(v); return b; }
  let s = String(v ?? '');
  if (s.length % 2) s += vr === 'UI' ? '\0' : ' ';
  return Buffer.from(s, 'latin1');
}
function element(group, elem, vr, v, explicit = true) {
  const val = valueBuf(vr, v);
  const tag = Buffer.alloc(4); tag.writeUInt16LE(group, 0); tag.writeUInt16LE(elem, 2);
  if (!explicit) { const len = Buffer.alloc(4); len.writeUInt32LE(val.length); return Buffer.concat([tag, len, val]); }
  if (LONG_VR.has(vr)) { const h = Buffer.alloc(8); h.write(vr, 0, 'latin1'); h.writeUInt32LE(val.length, 4); return Buffer.concat([tag, h, val]); }
  const h = Buffer.alloc(4); h.write(vr, 0, 'latin1'); h.writeUInt16LE(val.length, 2);
  return Buffer.concat([tag, h, val]);
}

// Ảnh thử: nền dốc + hình tròn sáng ở giữa (dễ nhận ra khi hiển thị), đổi theo số thứ tự ảnh.
function testPixels(rows, cols, bits, instance, frames) {
  const bytes = bits === 8 ? 1 : 2, out = Buffer.alloc(rows * cols * bytes * frames);
  const max = bits === 8 ? 255 : 4000;
  for (let f = 0; f < frames; f++) {
    const r0 = Math.min(rows, cols) * (0.15 + 0.05 * ((instance + f) % 5));
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
      const d = Math.hypot(x - cols / 2, y - rows / 2);
      const v = d < r0 ? max : Math.round((x / cols) * max * 0.5);
      const i = ((f * rows + y) * cols + x) * bytes;
      if (bytes === 1) out[i] = v; else out.writeUInt16LE(v, i);
    }
  }
  return out;
}

function makeDicom(o = {}) {
  const ts = o.transferSyntax || EXPLICIT, explicit = ts !== IMPLICIT;
  const rows = o.rows ?? 64, cols = o.cols ?? 64, bits = o.bits ?? 16, frames = o.frames ?? 1, modality = o.modality || 'CT';
  const sopClass = SOP_CLASS[modality] || SOP_CLASS.OT, sopUid = o.sopUid || newUid();
  const metaRest = Buffer.concat([
    element(0x0002, 0x0001, 'OB', Buffer.from([0, 1])),
    element(0x0002, 0x0002, 'UI', sopClass),
    element(0x0002, 0x0003, 'UI', sopUid),
    element(0x0002, 0x0010, 'UI', ts),
    element(0x0002, 0x0012, 'UI', '1.2.826.0.1.3680043.10.999.1'),
  ]);
  const meta = Buffer.concat([element(0x0002, 0x0000, 'UL', metaRest.length), metaRest]);
  const pixels = o.pixels || testPixels(rows, cols, bits, o.instance ?? 1, frames);
  // Phần tử phải xếp tăng dần theo (nhóm, phần tử).
  const ds = [
    [0x0008, 0x0016, 'UI', sopClass], [0x0008, 0x0018, 'UI', sopUid], [0x0008, 0x0020, 'DA', o.studyDate || '20261221'], [0x0008, 0x0060, 'CS', modality],
    [0x0008, 0x103E, 'LO', o.seriesDescription || `${modality} thử`],
    [0x0010, 0x0010, 'PN', o.patientName ?? 'NGUYEN^VAN AN'], [0x0010, 0x0020, 'LO', o.patientId || 'BN000001'], [0x0010, 0x0030, 'DA', o.birthDate ?? '19900501'], [0x0010, 0x0040, 'CS', o.sex || 'M'],
    [0x0018, 0x0050, 'DS', '5'],
    [0x0020, 0x000D, 'UI', o.studyUid || newUid()], [0x0020, 0x000E, 'UI', o.seriesUid || newUid()], [0x0020, 0x0011, 'IS', String(o.seriesNumber ?? 1)], [0x0020, 0x0013, 'IS', String(o.instance ?? 1)],
    [0x0020, 0x0032, 'DS', `0\\0\\${(o.instance ?? 1) * 5}`],
    [0x0028, 0x0002, 'US', 1], [0x0028, 0x0004, 'CS', o.photometric || 'MONOCHROME2'],
    ...(frames > 1 ? [[0x0028, 0x0008, 'IS', String(frames)]] : []),
    [0x0028, 0x0010, 'US', rows], [0x0028, 0x0011, 'US', cols], [0x0028, 0x0030, 'DS', '0.5\\0.5'],
    [0x0028, 0x0100, 'US', bits], [0x0028, 0x0101, 'US', bits === 8 ? 8 : 12], [0x0028, 0x0102, 'US', bits === 8 ? 7 : 11], [0x0028, 0x0103, 'US', o.signed ? 1 : 0],
    [0x0028, 0x1050, 'DS', String(o.windowCenter ?? (bits === 8 ? 128 : 1000))], [0x0028, 0x1051, 'DS', String(o.windowWidth ?? (bits === 8 ? 256 : 2000))],
    [0x0028, 0x1052, 'DS', String(o.rescaleIntercept ?? 0)], [0x0028, 0x1053, 'DS', String(o.rescaleSlope ?? 1)],
    [0x7FE0, 0x0010, bits === 8 ? 'OB' : 'OW', pixels],
  ].map(([g, e, vr, v]) => element(g, e, vr, v, explicit));
  return Buffer.concat([Buffer.alloc(128), Buffer.from('DICM', 'latin1'), meta, ...ds]);
}

// Một loạt ảnh cùng ca chụp (study) và cùng loạt (series), số thứ tự 1..count.
function makeSeries({ count = 5, studyUid = newUid(), seriesUid = newUid(), ...o } = {}) {
  return Array.from({ length: count }, (_, i) => {
    const sopUid = newUid();
    return { name: `IM${String(i + 1).padStart(4, '0')}.dcm`, sop_uid: sopUid, instance: i + 1, study_uid: studyUid, series_uid: seriesUid,
      buf: makeDicom({ ...o, studyUid, seriesUid, sopUid, instance: i + 1 }) };
  });
}

module.exports = { makeDicom, makeSeries, newUid, EXPLICIT, IMPLICIT, SOP_CLASS };
