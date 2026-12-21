// Phần thuần (không React) của app Kỹ thuật viên: bước xử lý, cờ giá trị, khoảng tham chiếu. Kiểm thử bằng node (tests/m-ktv.test.js).
// Cờ và khoảng tham chiếu PHẢI khớp máy chủ (modules/clinical.js: labFlag, ext.js: labRefFor); máy chủ vẫn là nơi quyết định cuối cùng.
import { localStamp } from '../time.js';

export const STAGES = {
  ordered: { label: 'Chờ lấy mẫu', tone: 'warn' },
  collected: { label: 'Đã lấy mẫu', tone: 'info' },
  in_progress: { label: 'Đang làm', tone: 'info' },
  resulted: { label: 'Chờ duyệt', tone: 'brand' },
  approved: { label: 'Đã trả', tone: 'ok' },
  cancelled: { label: 'Đã hủy', tone: 'muted' },
};
export const stageLabel = (s) => STAGES[s]?.label || s || '';
export const stageTone = (s) => STAGES[s]?.tone || 'muted';

// Nhóm hiển thị ở "Việc cần làm"
export const GROUPS = [
  { key: 'ordered', label: 'Chờ lấy mẫu', stages: ['ordered'] },
  { key: 'working', label: 'Đang làm', stages: ['collected', 'in_progress'] },
  { key: 'resulted', label: 'Chờ duyệt', stages: ['resulted'] },
];

export const numOf = (x) => {
  if (x === null || x === undefined || x === '') return null;
  const n = Number(String(x).trim().replace(',', '.'));
  return Number.isFinite(n) ? n : null;
};

// Giống labFlag của máy chủ: LL/HH nguy kịch, L/H ngoài khoảng tham chiếu, A bất thường (không phải số), N bình thường.
export function labFlag(v) {
  const n = numOf(v.value);
  if (n === null) return v.abnormal === true ? 'A' : 'N';
  const cl = numOf(v.crit_low), ch = numOf(v.crit_high), rl = numOf(v.ref_low), rh = numOf(v.ref_high);
  if (cl !== null && n < cl) return 'LL';
  if (ch !== null && n > ch) return 'HH';
  if (rl !== null && n < rl) return 'L';
  if (rh !== null && n > rh) return 'H';
  return 'N';
}
export const isCritical = (flag) => flag === 'LL' || flag === 'HH';
export const FLAG_TEXT = { N: 'Bình thường', L: 'Thấp', H: 'Cao', LL: 'Nguy kịch thấp', HH: 'Nguy kịch cao', A: 'Bất thường' };
export const flagTone = (f) => (isCritical(f) ? 'bad' : f === 'L' || f === 'H' || f === 'A' ? 'warn' : 'ok');

// Bỏ dấu tiếng Việt, chữ thường (giống norm của máy chủ).
export const norm = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase();

// Chọn khoảng tham chiếu cho một chỉ số theo giới/tuổi, như labRefFor của máy chủ. refs: kết quả GET /api/clinical/lab-refs.
export function refFor(refs, name, gender, ageYears) {
  const n = norm(name), g = /^(m|nam)/i.test(String(gender ?? '').trim()) ? 'M' : /^(f|nu)/i.test(norm(gender)) ? 'F' : null;
  if (!n.trim()) return null;
  const rows = (refs || []).filter((r) => new RegExp(`(^|[^a-z0-9])${r.name}([^a-z0-9]|$)`).test(n) && (ageYears == null || (ageYears >= r.age_from && ageYears < r.age_to)));
  return rows.find((r) => r.gender && r.gender === g) || rows.find((r) => !r.gender) || null;
}
// Tên chỉ số gợi ý (không trùng) từ bảng tham chiếu.
export const refNames = (refs) => [...new Set((refs || []).map((r) => r.name))].sort();

export const ageFromYear = (y, now = new Date()) => (y ? now.getFullYear() - Number(y) : null);

// Dòng nhập kết quả <-> thân yêu cầu gửi máy chủ
export const emptyRow = () => ({ name: '', value: '', unit: '', ref_low: '', ref_high: '', crit_low: '', crit_high: '', auto: true });
export const rowFromServer = (v) => ({ name: v.name, value: String(v.value ?? ''), unit: v.unit ?? '', ref_low: v.ref_low ?? '', ref_high: v.ref_high ?? '', crit_low: v.crit_low ?? '', crit_high: v.crit_high ?? '', auto: false });
export const rowFlag = (r) => (String(r.value ?? '').trim() === '' ? null : labFlag(r));
export function fillFromRef(row, ref, force = false) {
  if (!ref) return row;
  return { ...row, unit: force ? ref.unit ?? '' : row.unit || ref.unit || '', ref_low: ref.ref_low ?? '', ref_high: ref.ref_high ?? '', crit_low: ref.crit_low ?? '', crit_high: ref.crit_high ?? '' };
}
export function valuesBody(rows) {
  return rows.filter((r) => String(r.name).trim() || String(r.value).trim()).map((r) => ({
    name: String(r.name).trim(), value: String(r.value).trim(), unit: r.unit ? String(r.unit).trim() : undefined,
    ref_low: r.ref_low === '' ? undefined : r.ref_low, ref_high: r.ref_high === '' ? undefined : r.ref_high,
    crit_low: r.crit_low === '' ? undefined : r.crit_low, crit_high: r.crit_high === '' ? undefined : r.crit_high,
  }));
}
// Lỗi nhập thấy ngay trên máy (máy chủ vẫn kiểm tra lại). Trả chuỗi hoặc ''.
export function rowsError(rows) {
  const body = rows.filter((r) => String(r.name).trim() || String(r.value).trim());
  if (!body.length) return 'Cần nhập ít nhất một chỉ số';
  if (body.length > 80) return 'Tối đa 80 chỉ số';
  for (let i = 0; i < body.length; i++) {
    const r = body[i];
    if (!String(r.name).trim() || !String(r.value).trim()) return `Chỉ số #${i + 1} thiếu tên hoặc giá trị`;
    for (const k of ['ref_low', 'ref_high', 'crit_low', 'crit_high']) if (r[k] !== '' && r[k] != null && numOf(r[k]) === null) return `Chỉ số "${r.name}": khoảng tham chiếu phải là số`;
  }
  return '';
}

// Mã quét -> chỉ định: khớp đúng mã mẫu (sample_code) hoặc mã phiếu chỉ định (order_barcode), không phân biệt hoa thường.
export function matchCode(list, text) {
  const t = String(text ?? '').trim().toUpperCase();
  if (!t) return null;
  return (list || []).find((x) => String(x.sample_code ?? '').toUpperCase() === t || String(x.order_barcode ?? '').toUpperCase() === t) || null;
}

// Giờ:phút theo giờ máy. created_at của chỉ định/tin LIS là giờ UTC của SQLite: đổi qua localStamp (staff/lib.js).
export const hhmm = (s) => localStamp(s).slice(11, 16);
