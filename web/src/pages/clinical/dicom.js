// Đọc tệp ảnh cho trình xem có chú thích (ImageViewer) bằng bộ đọc chung ui/dicom/parse.js:
// DICOM không nén / RLE / JPEG baseline, 8/16 bit, đơn sắc và màu, nhiều khung; ảnh thường (PNG/JPEG/WebP/GIF).
// Trả { error } hoặc { frames: [khung chuẩn hóa], mono: boolean } (xem ui/dicom/render.js).
import { decodeBuffer } from '../../ui/dicom/loader.js';

export async function readImage(buf, contentType = '') {
  try {
    const { frames } = await decodeBuffer(buf, /^image\//.test(contentType) ? { kind: 'image' } : {});
    return { frames, mono: frames[0].kind === 'mono' };
  } catch (e) {
    return { error: e?.message || 'Không hiển thị được ảnh.' };
  }
}
