// Đọc TIÊU ĐỀ tệp DICOM Part 10 phía máy chủ (không thư viện): chỉ lấy vài trường nhận dạng để đối chiếu bệnh nhân và gom loạt ảnh.
// Không giải mã điểm ảnh. Hỗ trợ Explicit/Implicit VR Little Endian (kể cả khi ảnh nén: chỉ đọc phần tiêu đề, dừng trước (7FE0,0010)).
// shortcut: Big Endian (đã bị loại khỏi chuẩn) và Deflated Explicit VR không đọc được tiêu đề (trả các trường null); tệp vẫn được nhận, patient_match = 'unknown'.
const EXPLICIT_LE = '1.2.840.10008.1.2.1', IMPLICIT_LE = '1.2.840.10008.1.2', DEFLATED = '1.2.840.10008.1.2.1.99', EXPLICIT_BE = '1.2.840.10008.1.2.2';
const LONG_VR = new Set(['OB', 'OW', 'OF', 'OD', 'OL', 'OV', 'SQ', 'UT', 'UN', 'UC', 'UR']);
const UNDEF = 0xFFFFFFFF;

const isDicom = (b) => b.length > 132 && b.toString('latin1', 128, 132) === 'DICM';

// Đọc một phần tử tại off. Trả null nếu hết dữ liệu.
function readEl(b, off, explicit) {
  if (off + 8 > b.length) return null;
  const group = b.readUInt16LE(off), elem = b.readUInt16LE(off + 2);
  let vr = null, len, vOff;
  const delim = group === 0xFFFE;
  if (explicit && !delim) {
    vr = b.toString('latin1', off + 4, off + 6);
    if (!/^[A-Z]{2}$/.test(vr)) return null;
    if (LONG_VR.has(vr)) { if (off + 12 > b.length) return null; len = b.readUInt32LE(off + 8); vOff = off + 12; }
    else { len = b.readUInt16LE(off + 6); vOff = off + 8; }
  } else { len = b.readUInt32LE(off + 4); vOff = off + 8; }
  return { group, elem, vr, len, vOff };
}

// Bỏ qua giá trị có độ dài không xác định (chuỗi + mục lồng nhau). Trả vị trí sau phần tử, hoặc -1 nếu thiếu dữ liệu.
function skipUndefined(b, off, explicit, depth = 0) {
  if (depth > 8) return -1;
  for (;;) {
    const e = readEl(b, off, false);   // thẻ mục (FFFE,xxxx) luôn dùng độ dài 4 byte
    if (!e) return -1;
    if (e.group === 0xFFFE && e.elem === 0xE0DD) return e.vOff;           // hết chuỗi
    if (e.group !== 0xFFFE || e.elem !== 0xE000) return -1;                // không phải mục: dữ liệu hỏng
    if (e.len !== UNDEF) { off = e.vOff + e.len; continue; }
    off = e.vOff;                                                           // mục độ dài không xác định: duyệt phần tử đến (FFFE,E00D)
    for (;;) {
      const x = readEl(b, off, explicit);
      if (!x) return -1;
      if (x.group === 0xFFFE && x.elem === 0xE00D) { off = x.vOff; break; }
      off = x.len === UNDEF ? skipUndefined(b, x.vOff, explicit, depth + 1) : x.vOff + x.len;
      if (off < 0) return -1;
    }
  }
}

const str = (b, e, utf8) => b.toString(utf8 ? 'utf8' : 'latin1', e.vOff, Math.min(b.length, e.vOff + e.len)).replace(/[\0 ]+$/, '').replace(/^ +/, '');

// -> { transfer_syntax, patient_name, birth_date, sex, modality, study_uid, series_uid, sop_uid, instance_no, series_desc, study_date, frames, rows, cols } hoặc null nếu không phải DICOM.
function readHeader(b) {
  if (!Buffer.isBuffer(b) || !isDicom(b)) return null;
  const out = { transfer_syntax: null, patient_name: null, birth_date: null, sex: null, modality: null, study_uid: null, series_uid: null, sop_uid: null, instance_no: null, series_desc: null, study_date: null, frames: 1, rows: null, cols: null };
  let off = 132, explicit = true, utf8 = false;
  // Nhóm 0002 (file meta) luôn Explicit VR Little Endian
  while (off < b.length) {
    const e = readEl(b, off, true);
    if (!e || e.group !== 0x0002) break;
    if (e.elem === 0x0010) out.transfer_syntax = str(b, e);
    off = e.vOff + e.len;
  }
  const ts = out.transfer_syntax;
  if (ts === EXPLICIT_BE || ts === DEFLATED) return out;
  explicit = ts !== IMPLICIT_LE;
  for (let n = 0; n < 5000 && off < b.length; n++) {
    const e = readEl(b, off, explicit);
    if (!e || e.group > 0x7FE0 || (e.group === 0x7FE0 && e.elem === 0x0010)) break;
    if (e.len === UNDEF) { off = skipUndefined(b, e.vOff, explicit); if (off < 0) break; continue; }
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
      case 0x00280010: if (e.len === 2) out.rows = b.readUInt16LE(e.vOff); break;
      case 0x00280011: if (e.len === 2) out.cols = b.readUInt16LE(e.vOff); break;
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
const mimeOf = (kind, b) => (kind === 'dicom' ? 'application/dicom' : kind === 'report_pdf' ? 'application/pdf' : b[0] === 0xFF ? 'image/jpeg' : 'image/png');

module.exports = { readHeader, matchPatient, nameKey, isDicom, MAGIC, mimeOf };
