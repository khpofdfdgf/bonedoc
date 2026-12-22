// Đọc TIÊU ĐỀ tệp DICOM Part 10 phía máy chủ (không thư viện): chỉ lấy vài trường nhận dạng để đối chiếu bệnh nhân và gom loạt ảnh.
// Không giải mã điểm ảnh. Hỗ trợ Explicit/Implicit VR Little Endian (kể cả khi ảnh nén: chỉ đọc phần tiêu đề, dừng trước (7FE0,0010)).
// Đọc được cả Explicit VR Big Endian và Deflated Explicit VR Little Endian (node:zlib inflateRaw, chỉ giải phần đầu tệp, chặn dung lượng sau giải).
// shortcut: tiêu đề Deflated nằm ngoài ~64 KB đầu hoặc giải ra quá 8 MB thì các trường null, patient_match = 'unknown'; nâng cấp khi gặp máy chụp thật như vậy.
const zlib = require('node:zlib');
const DEFLATE_IN_MAX = 65536, DEFLATE_OUT_MAX = 8 * 1048576;
const EXPLICIT_LE = '1.2.840.10008.1.2.1', IMPLICIT_LE = '1.2.840.10008.1.2', DEFLATED = '1.2.840.10008.1.2.1.99', EXPLICIT_BE = '1.2.840.10008.1.2.2';
const LONG_VR = new Set(['OB', 'OW', 'OF', 'OD', 'OL', 'OV', 'SQ', 'UT', 'UN', 'UC', 'UR']);
const UNDEF = 0xFFFFFFFF;

const isDicom = (b) => b.length > 132 && b.toString('latin1', 128, 132) === 'DICM';

// Đọc một phần tử tại off. Trả null nếu hết dữ liệu.
function readEl(b, off, explicit, le = true) {
  if (off + 8 > b.length) return null;
  const R16 = le ? (o) => b.readUInt16LE(o) : (o) => b.readUInt16BE(o), R32 = le ? (o) => b.readUInt32LE(o) : (o) => b.readUInt32BE(o);
  const group = R16(off), elem = R16(off + 2);
  let vr = null, len, vOff;
  const delim = group === 0xFFFE;
  if (explicit && !delim) {
    vr = b.toString('latin1', off + 4, off + 6);
    if (!/^[A-Z]{2}$/.test(vr)) return null;
    if (LONG_VR.has(vr)) { if (off + 12 > b.length) return null; len = R32(off + 8); vOff = off + 12; }
    else { len = R16(off + 6); vOff = off + 8; }
  } else { len = R32(off + 4); vOff = off + 8; }
  return { group, elem, vr, len, vOff };
}

// Bỏ qua giá trị có độ dài không xác định (chuỗi + mục lồng nhau). Trả vị trí sau phần tử, hoặc -1 nếu thiếu dữ liệu.
function skipUndefined(b, off, explicit, depth = 0, le = true) {
  if (depth > 8) return -1;
  for (;;) {
    const e = readEl(b, off, false, le);   // thẻ mục (FFFE,xxxx) luôn dùng độ dài 4 byte
    if (!e) return -1;
    if (e.group === 0xFFFE && e.elem === 0xE0DD) return e.vOff;           // hết chuỗi
    if (e.group !== 0xFFFE || e.elem !== 0xE000) return -1;                // không phải mục: dữ liệu hỏng
    if (e.len !== UNDEF) { off = e.vOff + e.len; continue; }
    off = e.vOff;                                                           // mục độ dài không xác định: duyệt phần tử đến (FFFE,E00D)
    for (;;) {
      const x = readEl(b, off, explicit, le);
      if (!x) return -1;
      if (x.group === 0xFFFE && x.elem === 0xE00D) { off = x.vOff; break; }
      off = x.len === UNDEF ? skipUndefined(b, x.vOff, explicit, depth + 1, le) : x.vOff + x.len;
      if (off < 0) return -1;
    }
  }
}

const str = (b, e, utf8) => b.toString(utf8 ? 'utf8' : 'latin1', e.vOff, Math.min(b.length, e.vOff + e.len)).replace(/[\0 ]+$/, '').replace(/^ +/, '');

// -> { transfer_syntax, patient_name, birth_date, sex, modality, study_uid, series_uid, sop_uid, instance_no, series_desc, study_date, frames, rows, cols } hoặc null nếu không phải DICOM.
function readHeader(b0) {
  let b = b0;
  if (!Buffer.isBuffer(b) || !isDicom(b)) return null;
  const out = { transfer_syntax: null, patient_name: null, birth_date: null, sex: null, modality: null, study_uid: null, series_uid: null, sop_uid: null, instance_no: null, series_desc: null, study_date: null, frames: 1, rows: null, cols: null };
  let off = 132, explicit = true, utf8 = false, le = true;
  // Nhóm 0002 (file meta) luôn Explicit VR Little Endian
  while (off < b.length) {
    const e = readEl(b, off, true);
    if (!e || e.group !== 0x0002) break;
    if (e.elem === 0x0010) out.transfer_syntax = str(b, e);
    off = e.vOff + e.len;
  }
  const ts = out.transfer_syntax;
  if (ts === DEFLATED) {
    try {
      const inflated = zlib.inflateRawSync(b.subarray(off, off + DEFLATE_IN_MAX), { finishFlush: zlib.constants.Z_SYNC_FLUSH, maxOutputLength: DEFLATE_OUT_MAX });
      b = Buffer.concat([b.subarray(0, off), inflated]);
    } catch { return out; }
  }
  le = ts !== EXPLICIT_BE;
  explicit = ts !== IMPLICIT_LE;
  for (let n = 0; n < 5000 && off < b.length; n++) {
    const e = readEl(b, off, explicit, le);
    if (!e || e.group > 0x7FE0 || (e.group === 0x7FE0 && e.elem === 0x0010)) break;
    if (e.len === UNDEF) { off = skipUndefined(b, e.vOff, explicit, 0, le); if (off < 0) break; continue; }
    if (e.vOff + e.len > b.length) break;
    const key = (e.group << 16 | e.elem) >>> 0;
    switch (key) {
      case 0x00080005: utf8 = /ISO_IR 192/.test(str(b, e)); break;
      case 0x00080018: out.sop_uid = str(b, e); break;
      case 0x00080020: out.study_date = str(b, e); break;
      case 0x00080060: out.modality = str(b, e); break;
      case 0x0008103E: out.series_desc = str(b, e, utf8); break;
      case 0x00100010: out.patient_name = str(b, e, utf8); break;
      case 0x00100030: out.birth_date = str(b, e); break;
      case 0x00100040: out.sex = str(b, e); break;
      case 0x0020000D: out.study_uid = str(b, e); break;
      case 0x0020000E: out.series_uid = str(b, e); break;
      case 0x00200013: out.instance_no = parseInt(str(b, e), 10) || null; break;
      case 0x00280008: out.frames = Math.max(1, parseInt(str(b, e), 10) || 1); break;
      case 0x00280010: if (e.len === 2) out.rows = le ? b.readUInt16LE(e.vOff) : b.readUInt16BE(e.vOff); break;
      case 0x00280011: if (e.len === 2) out.cols = le ? b.readUInt16LE(e.vOff) : b.readUInt16BE(e.vOff); break;
      default:
    }
    off = e.vOff + e.len;
  }
  return out;
}

// Chuẩn hóa tên để so sánh: bỏ dấu, chữ hoa, '^' và ký tự lạ thành khoảng trắng, sắp xếp các từ (DICOM: HỌ^TÊN, hồ sơ: Họ Tên đệm).
const nameKey = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toUpperCase().replace(/[^A-Z0-9]+/g, ' ').trim().split(' ').filter(Boolean).sort().join(' ');

// So với hồ sơ: 'ok' | 'mismatch' | 'unknown'. dob hồ sơ 'YYYY-MM-DD' (hoặc chỉ năm); ngày sinh DICOM 'YYYYMMDD'.
function matchPatient(h, patient) {
  if (!h) return 'unknown';
  const checks = [];
  if (h.patient_name) checks.push(nameKey(h.patient_name) === nameKey(patient.full_name));
  const d = String(h.birth_date || '').replace(/\D/g, '');
  if (d.length >= 4 && patient.dob) {
    const p = String(patient.dob).replace(/\D/g, '');
    checks.push(p.length >= 8 && d.length >= 8 ? p.slice(0, 8) === d.slice(0, 8) : p.slice(0, 4) === d.slice(0, 4));
  }
  return !checks.length ? 'unknown' : checks.every(Boolean) ? 'ok' : 'mismatch';
}

// Chữ ký tệp theo loại khai báo
const MAGIC = {
  dicom: (b) => isDicom(b),
  image: (b) => (b[0] === 0xFF && b[1] === 0xD8 && b[2] === 0xFF) || (b.length > 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]))),
  report_pdf: (b) => b.toString('latin1', 0, 4) === '%PDF',
};
// Giới hạn chống "bom giải nén": trình xem phải giải ảnh thành điểm ảnh, tệp nhỏ có thể khai báo kích thước khổng lồ.
const MAX_PIXELS = 100e6, MAX_FRAMES = 5000, MAX_DICOM_SIDE = 32768;
// Kích thước PNG (IHDR) / JPEG (SOF) từ phần đầu tệp -> { w, h } hoặc null nếu không đọc được.
function imageSize(b) {
  if (b.length > 24 && b[0] === 0x89 && b[1] === 0x50) {
    if (b.toString('latin1', 12, 16) !== 'IHDR') return null;
    return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
  }
  if (b[0] !== 0xFF || b[1] !== 0xD8) return null;
  let p = 2;
  while (p + 4 <= b.length) {
    if (b[p] !== 0xFF) { p++; continue; }
    const m = b[p + 1];
    if (m === 0xFF) { p++; continue; }
    if (m === 0xD8 || m === 0x01 || (m >= 0xD0 && m <= 0xD7) || m === 0) { p += 2; continue; }
    if (m === 0xD9 || m === 0xDA) return null;                      // hết tiêu đề mà chưa thấy SOF
    const len = b.readUInt16BE(p + 2);
    if (m >= 0xC0 && m <= 0xCF && m !== 0xC4 && m !== 0xC8 && m !== 0xCC) {
      if (p + 9 > b.length) return null;
      return { h: b.readUInt16BE(p + 5), w: b.readUInt16BE(p + 7) };
    }
    if (len < 2) return null;
    p += 2 + len;
  }
  return null;
}
// Trả lời tiếng Việt khi tệp ảnh / DICOM khai báo kích thước quá lớn, null nếu chấp nhận được.
function sizeProblem(kind, head, hdr) {
  if (kind === 'image') {
    const s = imageSize(head);
    // shortcut: tệp không đọc được kích thước trong 3 MB đầu vẫn nhận; trình xem kiểm lại và từ chối khi không đọc được kích thước (loader.js), nâng cấp nếu cần chặn từ máy chủ.
    if (s && (!s.w || !s.h || s.w * s.h > MAX_PIXELS)) return `Ảnh quá lớn (${s.w} x ${s.h} điểm ảnh, tối đa 100 triệu điểm); hãy chụp / xuất lại với kích thước nhỏ hơn`;
  } else if (kind === 'dicom' && hdr) {
    if (hdr.frames > MAX_FRAMES) return `Tệp DICOM khai báo ${hdr.frames} khung ảnh, quá nhiều (tối đa ${MAX_FRAMES})`;
    if (hdr.rows > MAX_DICOM_SIDE || hdr.cols > MAX_DICOM_SIDE) return `Tệp DICOM khai báo kích thước ảnh quá lớn (${hdr.cols} x ${hdr.rows}, tối đa ${MAX_DICOM_SIDE} mỗi chiều)`;
  }
  return null;
}
const mimeOf = (kind, b) => (kind === 'dicom' ? 'application/dicom' : kind === 'report_pdf' ? 'application/pdf' : b[0] === 0xFF ? 'image/jpeg' : 'image/png');

module.exports = { readHeader, matchPatient, nameKey, isDicom, MAGIC, mimeOf, imageSize, sizeProblem };
