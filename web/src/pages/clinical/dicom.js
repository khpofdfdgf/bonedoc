// Đọc DICOM tối giản: Explicit/Implicit VR little endian không nén, 8/16 bit, đơn sắc (giữ đúng như trình xem cũ).
// shortcut: không giải nén JPEG/RLE, không ảnh màu; ảnh nén mở bằng PACS. Nâng cấp khi có yêu cầu dùng trình xem tích hợp cho ảnh nén.
// Trả { error } hoặc { rows, cols, px, min, max, slope, icpt, inv, wc, ww }.
export function parseDicom(buf) {
  const dv = new DataView(buf), u8 = new Uint8Array(buf);
  if (buf.byteLength < 140 || String.fromCharCode(...u8.subarray(128, 132)) !== 'DICM') return { error: 'Không phải tệp DICOM hợp lệ.' };
  let p = 132, explicit = true, tsx = '1.2.840.10008.1.2.1';
  const meta = {};
  const txt = (o, n) => String.fromCharCode(...u8.subarray(o, o + n)).replace(/[\0 ]+$/, '');
  while (p + 8 <= buf.byteLength) {
    const g = dv.getUint16(p, true), e = dv.getUint16(p + 2, true);
    if (g === 0x0002) {
      const vr = txt(p + 4, 2);
      let len, hdr;
      if (['OB', 'OW', 'SQ', 'UN', 'UT'].includes(vr)) { len = dv.getUint32(p + 8, true); hdr = 12; } else { len = dv.getUint16(p + 6, true); hdr = 8; }
      if (g === 2 && e === 0x0010) tsx = txt(p + hdr, len);
      p += hdr + len;
      continue;
    }
    break;
  }
  if (tsx === '1.2.840.10008.1.2') explicit = false;
  else if (tsx !== '1.2.840.10008.1.2.1') return { error: 'DICOM nén (' + tsx + ') chưa hiển thị được trên trình xem tích hợp; mở bằng PACS.' };
  let px = null;
  while (p + 8 <= buf.byteLength) {
    const g = dv.getUint16(p, true), e = dv.getUint16(p + 2, true);
    let vr = '', len, hdr;
    if (explicit) {
      vr = txt(p + 4, 2);
      if (['OB', 'OW', 'OF', 'SQ', 'UN', 'UT', 'UC', 'UR', 'OD', 'OL'].includes(vr)) { len = dv.getUint32(p + 8, true); hdr = 12; } else { len = dv.getUint16(p + 6, true); hdr = 8; }
    } else { len = dv.getUint32(p + 4, true); hdr = 8; }
    const key = ((g << 16) | e) >>> 0;
    if (len === 0xFFFFFFFF) {   // chuỗi không xác định độ dài: đi vào trong
      if (key === 0x7FE00010) return { error: 'Ảnh DICOM đóng gói nén, cần mở bằng PACS.' };
      p += hdr;
      continue;
    }
    if (key === 0x7FE00010) { px = [p + hdr, len]; break; }
    const us = () => dv.getUint16(p + hdr, true);
    if (key === 0x00280010) meta.rows = us();
    if (key === 0x00280011) meta.cols = us();
    if (key === 0x00280100) meta.bits = us();
    if (key === 0x00280103) meta.signed = us();
    if (key === 0x00280002) meta.spp = us();
    if (key === 0x00280004) meta.photo = txt(p + hdr, len);
    if (key === 0x00281050) meta.wc = parseFloat(txt(p + hdr, len).split('\\')[0]);
    if (key === 0x00281051) meta.ww = parseFloat(txt(p + hdr, len).split('\\')[0]);
    if (key === 0x00281052) meta.icpt = parseFloat(txt(p + hdr, len));
    if (key === 0x00281053) meta.slope = parseFloat(txt(p + hdr, len));
    p += hdr + len;
  }
  if (!px || !meta.rows || !meta.cols) return { error: 'Không đọc được dữ liệu điểm ảnh.' };
  if ((meta.spp || 1) !== 1) return { error: 'Ảnh màu DICOM chưa hỗ trợ trên trình xem tích hợp; mở bằng PACS.' };
  const n = meta.rows * meta.cols, bits = meta.bits || 16;
  if (px[0] + n * (bits === 8 ? 1 : 2) > buf.byteLength) return { error: 'Dữ liệu điểm ảnh bị cắt ngắn.' };
  const view = bits === 8 ? new Uint8Array(buf, px[0], n) : (meta.signed ? new Int16Array(buf.slice(px[0], px[0] + n * 2)) : new Uint16Array(buf.slice(px[0], px[0] + n * 2)));
  let min = Infinity, max = -Infinity;
  for (let i = 0; i < n; i++) { const v = view[i]; if (v < min) min = v; if (v > max) max = v; }
  const slope = meta.slope || 1, icpt = meta.icpt || 0;
  return {
    rows: meta.rows, cols: meta.cols, px: view, min: min * slope + icpt, max: max * slope + icpt, slope, icpt, inv: meta.photo === 'MONOCHROME1',
    wc: Number.isFinite(meta.wc) ? meta.wc : ((min + max) / 2) * slope + icpt,
    ww: Number.isFinite(meta.ww) && meta.ww > 0 ? meta.ww : Math.max(1, (max - min) * slope),
  };
}
