// Tải tệp về máy.
import { raw, ApiError } from './api.js';
import { toast } from '../ui/toast.js';

// Lưu chuỗi/Blob thành tệp: saveFile('bao-cao.csv', csvText)
export function saveFile(filename, content, type = 'text/csv;charset=utf-8') {
  const blob = content instanceof Blob ? content : new Blob([content], { type });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

// CSV có BOM để Excel đọc đúng tiếng Việt: saveCsv('x.csv', [['Tên','Tuổi'], ['An', 30]])
export function saveCsv(filename, rows) {
  const cell = (v) => { const s = String(v ?? ''); return /[",\r\n;]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  saveFile(filename, '\uFEFF' + rows.map((r) => r.map(cell).join(',')).join('\r\n'));
}

// Tải tệp từ API (GET, có cookie phiên + header). Hiểu cả kiểu máy chủ trả JSON { filename, csv } / { filename, content }.
//   await downloadUrl('/api/finance/cashbook/export?from=...', 'so-quy.csv')
export async function downloadUrl(url, fallbackName = 'tai-ve') {
  const r = await fetch(url, { headers: { 'X-Requested-With': 'clinic' }, credentials: 'same-origin' });
  const type = r.headers.get('content-type') || '';
  if (!r.ok) {
    const d = type.includes('json') ? await r.json().catch(() => ({})) : {};
    const msg = d.error || `Không tải được tệp (${r.status})`;
    toast(msg, true);
    throw new ApiError(msg, r.status, d);
  }
  if (type.includes('json')) {
    const d = await r.json();
    if (d && typeof d === 'object' && d.filename && (d.csv != null || d.content != null)) {
      return saveFile(d.filename, d.csv != null ? '\uFEFF' + String(d.csv).replace(/^\uFEFF/, '') : d.content, d.csv != null ? 'text/csv;charset=utf-8' : (d.type || 'text/plain;charset=utf-8'));
    }
    return saveFile(fallbackName.endsWith('.json') ? fallbackName : fallbackName + '.json', JSON.stringify(d, null, 2), 'application/json');
  }
  const cd = r.headers.get('content-disposition') || '';
  const m = /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(cd);
  let name = fallbackName;
  if (m) { try { name = decodeURIComponent(m[1]); } catch { name = m[1]; } }
  saveFile(name, await r.blob());
}

// Lấy tệp từ API thành Blob/URL tạm để xem (ảnh, PDF): const u = await blobUrl('/api/.../download'); <img src={u}>
export async function blobUrl(url) {
  const r = await fetch(url, { headers: { 'X-Requested-With': 'clinic' }, credentials: 'same-origin' });
  if (!r.ok) { const msg = `Không tải được tệp (${r.status})`; toast(msg, true); throw new ApiError(msg, r.status, null); }
  return URL.createObjectURL(await r.blob());
}
