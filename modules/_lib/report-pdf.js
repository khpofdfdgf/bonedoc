// Bảng báo cáo -> PDF (Đợt 9b, nhóm PD): QL-20, QL-18, KT-28. Dựng bằng core/pdf.js (không thư viện).
// PDF có: tên phòng khám, tên báo cáo, bộ lọc, người xuất, giờ xuất (giờ Việt Nam), "Trang x/y"; bảng tự sang trang và lặp dòng tiêu đề; tiền theo kiểu Việt Nam (1.234.567).
// Tối đa MAX_ROWS (5.000) dòng mỗi tệp: quá thì ném lỗi 413 bảo dùng CSV. Dùng:
//   const buf = reportPdf.make(fail, { title, clinic, user, filters: [['Từ ngày', '2026-12-01']], sections: [{ title, columns: [{ key, label, type: 'money' }], rows: [{...}] }] });
const pdf = require('../../core/pdf');

const MAX_ROWS = 5000;
const VN_OFFSET_MS = 7 * 3600e3;   // giờ Việt Nam cố định UTC+7 (không có giờ mùa hè)

const group = (digits) => digits.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
// Số nguyên: 1.234.567; số lẻ: 1.234,5 (tối đa `frac` chữ số, bỏ số 0 thừa).
function vnNumber(n, frac = 2) {
  if (!Number.isFinite(n)) return '';
  const neg = n < 0, s = Math.abs(n).toFixed(frac), [i, f = ''] = s.split('.'), fd = f.replace(/0+$/, '');
  return (neg && (Number(i) || fd) ? '-' : '') + group(i) + (fd ? ',' + fd : '');
}
const vnMoney = (n) => vnNumber(Math.round(Number(n) || 0), 0);
const vnDate = (s) => String(s).replace(/^(\d{4})-(\d{2})-(\d{2})/, '$3/$2/$1');
function vnStamp(ms = Date.now()) {   // dd/mm/yyyy HH:MM theo giờ Việt Nam
  const d = new Date(ms + VN_OFFSET_MS), p = (n) => String(n).padStart(2, '0');
  return `${p(d.getUTCDate())}/${p(d.getUTCMonth() + 1)}/${d.getUTCFullYear()} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`;
}
const NUMERIC = new Set(['money', 'num']);
function cell(v, type) {
  if (v == null) return '';
  if (type === 'text') return String(v);   // mã, số điện thoại...: không định dạng số / ngày
  if (typeof v === 'number') return type === 'money' ? vnMoney(v) : vnNumber(v);
  if (typeof v === 'boolean') return v ? 'Có' : 'Không';
  const s = String(v);
  if (type === 'date' || /^\d{4}-\d{2}-\d{2}$/.test(s)) return vnDate(s);
  return s;
}
const tooMany = (n) => Object.assign(new Error(`Báo cáo có ${vnNumber(n, 0)} dòng, vượt giới hạn ${vnNumber(MAX_ROWS, 0)} dòng của PDF. Hãy tải CSV để lấy đủ dữ liệu.`), { status: 413 });

// Bề rộng cột theo độ dài chữ (đầu cột và vài chục dòng đầu), kẹp trong [4, 26].
function weights(columns, rows) {
  return columns.map(c => {
    let w = String(c.label ?? '').length * 0.8;
    for (const r of rows.slice(0, 60)) { const v = cell(Array.isArray(r) ? r[columns.indexOf(c)] : r[c.key], c.type); w = Math.max(w, Math.min(String(v).length, 26)); }
    return Number(c.width) > 0 ? Number(c.width) : Math.min(26, Math.max(4, w));
  });
}

// spec: { title, clinic, user: { full_name }, filters: [[nhãn, giá trị]], sections: [{ title, columns: [{ key, label, type: 'text'|'money'|'num'|'date', width, align }], rows: [object | array], total: object | array }], note, now (ms, để kiểm thử), truncated }
function build(spec) {
  const sections = (spec.sections || []).filter(Boolean);
  const count = sections.reduce((s, x) => s + (x.rows?.length || 0), 0);
  if (spec.truncated || count > MAX_ROWS) throw tooMany(spec.truncated ? MAX_ROWS + 1 : count);
  const clinic = String(spec.clinic || 'Phòng khám'), title = String(spec.title || 'Báo cáo');
  const by = String(spec.user?.full_name || spec.user?.username || ''), at = vnStamp(spec.now);
  const doc = pdf.create({ title, author: clinic, date: spec.now ? new Date(spec.now) : undefined, maxPages: 300 });
  doc.header(() => ({ left: clinic, right: title })).footer(({ page, pages }) => ({ left: `Xuất bởi ${by || '-'}, ${at}`, right: `Trang ${page}/${pages}` }));
  doc.text(clinic.toUpperCase(), { align: 'center', bold: true, size: 11, gap: 2 });
  doc.heading(title, 1);
  const fl = (spec.filters || []).filter(([, v]) => v != null && String(v) !== '').map(([k, v]) => `${k}: ${cell(v)}`);
  if (fl.length) doc.text('Bộ lọc: ' + fl.join('; '), { size: 9, color: '#333333', gap: 2 });
  doc.text(`Người xuất: ${by || '-'}. Giờ xuất: ${at} (giờ Việt Nam). Số dòng: ${vnNumber(count, 0)}.`, { size: 9, color: '#555555', gap: 8 });
  for (const sec of sections) {
    if (sec.title) doc.heading(sec.title, 2);
    const cols = sec.columns || [], rows = [...(sec.rows || [])];
    if (sec.total) rows.push(sec.total);
    const w = weights(cols, rows), size = cols.length <= 6 ? 9 : cols.length <= 9 ? 8 : cols.length <= 14 ? 7 : 6;
    const table = rows.map(r => cols.map((c, i) => cell(Array.isArray(r) ? r[i] : r[c.key], c.type)));
    if (!rows.length) { doc.text('Không có dữ liệu trong kỳ này.', { size: 9, color: '#555555' }); continue; }
    doc.table({
      columns: cols.map((c, i) => ({ label: c.label, width: w[i], align: c.align || (NUMERIC.has(c.type) ? 'right' : 'left') })),
      rows: table, size, zebra: true,
    });
  }
  if (spec.note) doc.text(spec.note, { size: 8.5, color: '#555555' });
  return doc.end();
}

// Bọc lỗi: lỗi của thư viện (quá trang, quá dòng) thành 413, còn lại 500; `fail` là ctx.fail của route.
function make(fail, spec) {
  try { return build(spec); } catch (e) {
    if (e.status) fail(e.status, e.message);
    if (/vượt quá|quá nhiều|quá dài|quá lớn/.test(e.message)) fail(413, `${e.message}. Hãy chọn kỳ ngắn hơn hoặc tải CSV.`);
    fail(500, 'Không tạo được PDF: ' + e.message);
  }
}

// Tên phòng khám để in lên PDF.
const clinicName = (db, ctx) => db.get("SELECT value FROM settings WHERE key = 'clinic_name'")?.value || ctx?.tenant?.name || 'Phòng khám';

// Một dòng cho route: dựng PDF (lỗi thì trả 4xx), ghi audit khi dựng xong, trả tệp. audit = [action, entity, entityId, detail] của q.audit.
function respond(q, db, ctx, spec, filename, audit) {
  const buf = make(q.fail ?? ctx.fail, { clinic: clinicName(db, ctx), user: q.user, ...spec });
  if (audit) q.audit(...audit);
  return q.file(buf, 'application/pdf', filename);
}

module.exports = { make, respond, build, MAX_ROWS, vnNumber, vnMoney, vnDate, vnStamp, clinicName };
