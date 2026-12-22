// App Ca chụp (đối tác CĐHA): phần thuần (không React, chạy được trong node:test). Nhãn, bộ lọc, suy ra trạng thái báo cáo, đọc mã phiếu hẹn.
import { date } from '../../lib/format.js';

export const STATUS = {
  sent: { label: 'Mới', tone: 'info' },
  scheduled: { label: 'Đã hẹn', tone: 'brand' },
  in_progress: { label: 'Đang chụp', tone: 'warn' },
  submitted: { label: 'Đã nộp', tone: 'ok' },
  completed: { label: 'Hoàn tất', tone: 'ok' },
  cancelled: { label: 'Đã hủy', tone: 'muted' },
};
export const OPEN = ['sent', 'scheduled', 'in_progress'];
export const PRIORITY = { routine: { label: 'Thường', tone: 'muted' }, urgent: { label: 'Ưu tiên', tone: 'warn' }, stat: { label: 'Khẩn', tone: 'bad' } };
export const MODALITY = { CT: 'CT', MR: 'MRI', XR: 'X-quang', US: 'Siêu âm', MG: 'Nhũ ảnh', OT: 'Khác' };

// Nhóm lọc ở danh sách ca (chip): 'open' = còn việc phải làm.
export const GROUPS = [
  { key: 'open', label: 'Cần làm', statuses: OPEN },
  { key: 'sent', label: 'Mới', statuses: ['sent'] },
  { key: 'scheduled', label: 'Đã hẹn', statuses: ['scheduled'] },
  { key: 'in_progress', label: 'Đang chụp', statuses: ['in_progress'] },
  { key: 'submitted', label: 'Chờ đọc / đã nộp', statuses: ['submitted'] },
  { key: 'completed', label: 'Hoàn tất', statuses: ['completed'] },
  { key: 'cancelled', label: 'Hủy', statuses: ['cancelled'] },
];

export const norm = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase().trim();
export const birthYear = (dob) => (dob ? String(dob).slice(0, 4) : '—');
export const modalityLabel = (m) => MODALITY[m] || m || '';
export const kindLabel = (k) => ({ dicom: 'DICOM', image: 'Ảnh', report_pdf: 'PDF kết quả' }[k] || k);

const prioRank = (p) => (p === 'stat' ? 0 : p === 'urgent' ? 1 : 2);

// Số ảnh sẵn sàng: trường mới của máy chủ (ready_images) nếu có; không thì tự tính từ files (chi tiết) hoặc file_count (danh sách, gồm cả PDF).
export function readyImages(o) {
  if (Number.isFinite(o?.ready_images)) return o.ready_images;
  if (Array.isArray(o?.files)) return o.files.filter((f) => f.status === 'ready' && f.kind !== 'report_pdf').length;
  return Number(o?.file_count) || 0;
}
export const hasPdf = (o) => (typeof o?.has_report_pdf === 'boolean' ? o.has_report_pdf : Array.isArray(o?.files) ? o.files.some((f) => f.status === 'ready' && f.kind === 'report_pdf') : false);

// Trạng thái báo cáo: none | draft | signed | pdf | returned (hợp đồng DPS 6.1); thiếu trường thì suy ra từ trường cũ.
export function reportState(o) {
  if (!o) return 'none';
  const rs = o.report_state;
  if (['none', 'draft', 'signed', 'pdf', 'returned'].includes(rs)) return rs;
  const ret = o.report?.return_reason || o.return_reason || o.returned_at;
  if (ret && OPEN.includes(o.status)) return 'returned';
  if (o.status === 'submitted' || o.status === 'completed') return hasPdf(o) ? 'pdf' : 'signed';
  if (OPEN.includes(o.status) && String(o.description || o.report?.description || '').trim()) return 'draft';
  return 'none';
}
export const returnReason = (o) => o?.report?.return_reason || o?.return_reason || '';

// Dòng chữ cho phần "Báo cáo" ở chi tiết ca (app này KHÔNG viết/ký báo cáo).
export function reportText(o) {
  const st = reportState(o), who = o?.read_by_name || o?.report?.read_by_name || '';
  if (o?.status === 'cancelled') return { tone: 'muted', title: 'Ca đã hủy', text: o.cancel_reason || '' };
  // Ca bác sĩ đã ký rồi bị trả: nhân viên không viết lại hay nộp được, chỉ bác sĩ đọc phim sửa và ký lại.
  if (o?.locked_by_doctor) return { tone: 'bad', title: 'Phòng khám trả ca, chờ bác sĩ sửa', text: `Bác sĩ đã ký ca này. Chỉ bác sĩ đọc phim sửa và ký lại.${returnReason(o) ? ' Lý do: ' + returnReason(o) : ''}` };
  if (st === 'returned') return { tone: 'bad', title: 'Phòng khám trả lại để sửa', text: returnReason(o) || 'Xem lý do ở bản máy tính.' };
  if (st === 'signed') return { tone: 'ok', title: 'Đã nộp báo cáo', text: who ? `Bác sĩ đọc: ${who}` : 'Bác sĩ đọc phim đã ký và nộp.' };
  if (st === 'pdf') return { tone: 'ok', title: 'Đã nộp kết quả từ hệ thống của trung tâm', text: who ? `Bác sĩ: ${who}` : '' };
  if (st === 'draft') return { tone: 'info', title: 'Bác sĩ đang viết báo cáo', text: '' };
  if (OPEN.includes(o?.status) && readyImages(o) > 0) return { tone: 'info', title: 'Chờ bác sĩ đọc phim', text: 'Báo cáo do bác sĩ đọc phim viết và ký (app Đọc phim hoặc bản máy tính).' };
  return { tone: 'muted', title: 'Chưa có báo cáo', text: 'Tải ảnh lên để bác sĩ đọc phim.' };
}

// Danh sách đã lọc + sắp: ca còn mở lên đầu, Khẩn -> Ưu tiên -> thường, giờ hẹn gần trước.
export function listCases(rows, group, text) {
  const g = GROUPS.find((x) => x.key === group) || GROUPS[0], k = norm(text);
  const out = (rows || []).filter((o) => g.statuses.includes(o.status)
    && (!k || norm(`${o.code} ${o.patient?.full_name} ${o.body_part || ''}`).includes(k)));
  if (g.key === 'open') {
    return out.slice().sort((a, b) => prioRank(a.priority) - prioRank(b.priority)
      || (a.scheduled_at ? 0 : 1) - (b.scheduled_at ? 0 : 1) || String(a.scheduled_at || '').localeCompare(String(b.scheduled_at || '')) || b.id - a.id);
  }
  return out;
}
export const countGroups = (rows) => Object.fromEntries(GROUPS.map((g) => [g.key, (rows || []).filter((o) => g.statuses.includes(o.status)).length]));

// Mã ca trong nội dung quét: "CDHA:CD-ABCD2345" hoặc chỉ "CD-ABCD2345" (không phân biệt hoa thường). Không đúng dạng -> ''.
export function parseCode(text) {
  const m = /(?:^|[^A-Z0-9])(CD-[A-Z0-9]{8})(?![A-Z0-9])/.exec(String(text || '').trim().toUpperCase());
  return m ? m[1] : '';
}

// Giờ hẹn mặc định cho ô datetime-local: đã hẹn thì giữ, không thì giờ tròn kế tiếp.
export function defaultSlot(cur, now = new Date()) {
  if (cur) return cur;
  const d = new Date(now.getTime() + 60 * 60000); d.setMinutes(0, 0, 0);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:00`;
}
export const slotOk = (s) => /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(String(s || '')) && !Number.isNaN(Date.parse(s));
export const slotText = (s) => date(s);   // giờ hẹn là giờ địa phương (không Z) nên giữ nguyên; chuỗi UTC (có Z / dấu cách) đổi sang giờ Việt Nam

// Tháng YYYY-MM cộng/trừ n tháng.
export function shiftMonth(m, n) {
  const [y, mo] = String(m).split('-').map(Number), d = new Date(y, mo - 1 + n, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

// Loại tệp khi tải lên: pdf -> report_pdf; jpg/png -> image; còn lại coi là DICOM (kiểm chữ ký DICM sau). null = không nhận.
export function uploadKind(name, type = '') {
  const n = String(name || ''), t = String(type || '').toLowerCase();
  if (/\.pdf$/i.test(n) || t === 'application/pdf') return 'report_pdf';
  if (/\.(jpe?g|png)$/i.test(n) || t === 'image/jpeg' || t === 'image/png') return 'image';
  if (/\.(heic|heif|webp|gif|bmp|tiff?)$/i.test(n) || /^image\//.test(t)) return null;
  if (/\.(txt|xml|html?|exe|dll|ini|log|json|csv|zip|jar|js|css|db)$/i.test(n) || /(^|\/)(dicomdir|\.ds_store|thumbs\.db)$/i.test(n)) return null;
  return 'dicom';
}
export const HEIC_MSG = 'Ảnh HEIC chưa nhận. Trên iPhone: Cài đặt > Camera > Định dạng > Tương thích nhất, hoặc chọn ảnh JPEG';
export const isHeic = (name, type = '') => /\.(heic|heif)$/i.test(String(name || '')) || /^image\/hei[cf]/i.test(String(type || ''));
export const sizeText = (n) => (n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB');
