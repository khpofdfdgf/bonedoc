// Hợp đồng upload dùng chung cho Uploader.
// Mặc định giữ nguyên luồng đối tác /api/imaging/ptl; thư viện ảnh nội bộ chỉ đổi URL/loại tệp/client_key.
export const PARTNER_BASE = '/api/imaging/ptl';
export const LIBRARY_BASE = '/api/imaging-local';
export const LIBRARY_ACCEPT = '.dcm,.jpg,.jpeg,.png';

const PDF = /\.pdf$/i;
const IMAGE = /\.(jpe?g|png)$/i;
const DICOM = /\.dcm$/i;

export function kindOf(name, { allowPdf = true } = {}) {
  if (PDF.test(name)) return allowPdf ? 'report_pdf' : 'pdf';
  if (IMAGE.test(name)) return 'image';
  if (DICOM.test(name)) return 'dicom';
  return 'dicom'; // giữ hành vi cũ: không phải ảnh/PDF thì coi là DICOM, Uploader kiểm chữ ký DICM
}

export function accepts(name, acceptExt) {
  if (!acceptExt) return true;
  const list = Array.isArray(acceptExt) ? acceptExt : String(acceptExt).split(',');
  return list.some((ext) => ext.trim() && name.toLowerCase().endsWith(ext.trim().toLowerCase()));
}

export function partnerUrls(orderId, base = PARTNER_BASE) {
  return {
    init: `${base}/orders/${orderId}/files`,
    part: (fileId, n) => `${base}/files/${fileId}/parts/${n}`,
    complete: (fileId) => `${base}/files/${fileId}/complete`,
  };
}

export function libraryUrls(studyId, base = LIBRARY_BASE) {
  return {
    init: `${base}/studies/${studyId}/files`,
    part: (fileId, n) => `${base}/files/${fileId}/parts/${n}`,
    complete: (fileId) => `${base}/files/${fileId}/complete`,
  };
}

// initUrl nhận chuỗi; partUrl/completeUrl nhận hàm (fileId, n) => url hoặc tiền tố chuỗi.
export function uploaderUrls({ orderId, initUrl, partUrl, completeUrl, base = PARTNER_BASE }) {
  const def = partnerUrls(orderId, base);
  return {
    init: typeof initUrl === 'function' ? initUrl(orderId) : initUrl || def.init,
    part: typeof partUrl === 'function' ? partUrl : partUrl ? (fileId, n) => `${partUrl}/${fileId}/parts/${n}` : def.part,
    complete: typeof completeUrl === 'function' ? completeUrl : completeUrl ? (fileId) => `${completeUrl}/${fileId}/complete` : def.complete,
  };
}

export function initBody(it, clientKey) {
  const body = { name: it.name, size: it.size, kind: it.kind };
  const key = typeof clientKey === 'function' ? clientKey(it) : clientKey;
  if (key) body.client_key = String(key);
  return body;
}

// client_key chỉ nằm trong thân request, không đưa vào URL/nhãn series.
export function libraryClientKey(studyId) {
  return (it) => `${studyId}:${it.path || it.name}:${it.size}:${it.file?.lastModified || 0}`;
}