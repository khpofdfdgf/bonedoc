// Hàm dùng chung cho các adapter hóa đơn điện tử (VNPT Invoice, Viettel SInvoice).
// Không dùng thư viện ngoài; chỉ sử dụng hàm chuẩn của Node.js và tiện ích nội bộ của module finance.
const crypto = require('node:crypto');
const { readVND } = require('../../finance/lib');

const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
const clean = (v, n = 2000) => String(v ?? '').trim().slice(0, n);
const err = (code, message, extra = {}) => Object.assign(new Error(message), { code, ...extra });

// Thoát ký tự XML và xử lý chuỗi kết thúc CDATA an toàn.
const xmlEsc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c]));
const cdata = (v) => `<![CDATA[${String(v ?? '').replaceAll(']]>', ']]]]><![CDATA[>')}]]>`;
const xmlDecode = (s) => String(s ?? '')
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
  .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
  .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
  .replace(/&amp;/g, '&');

// Lấy nội dung text của thẻ XML đầu tiên khớp tên thẻ (hỗ trợ cả tiền tố namespace như soap: hoặc tns:).
function xmlTagText(xml, tag) {
  const safe = String(tag).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`<(?:[\\w.-]+:)?${safe}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:[\\w.-]+:)?${safe}>`, 'i');
  const m = re.exec(String(xml ?? ''));
  return m ? xmlDecode(m[1]).trim() : null;
}

const PAY_LABEL = { cash: 'TM', transfer: 'CK', qr: 'CK', card: 'CK', mixed: 'TM/CK' };
const paymentLabel = (m) => PAY_LABEL[m] || 'TM/CK';

// Đổi thuế suất dạng thập phân (0.05, 0.08, 0.1, null) sang số %; null = KCT (-1).
function vatPercent(rate) {
  if (rate === null || rate === undefined || rate === '') return -1;
  const n = Number(rate);
  if (!Number.isFinite(n) || n < 0) return -1;
  return n <= 1 ? Math.round(n * 100) : Math.round(n);
}

// Tính tiền hàng chưa thuế và tiền thuế từng dòng từ dữ liệu hóa đơn Bonedoc (giá đã gồm VAT).
function normalizeLines(lines) {
  return (Array.isArray(lines) ? lines : []).map((l, i) => {
    const isDiscount = l.line_type === 'discount';
    const amount = Math.round(Number(l.amount) || 0);
    const vatRate = l.vat_rate == null || l.vat_rate === '' ? null : Number(l.vat_rate);
    const vatAmount = Math.round(Number(l.vat_amount) || 0);
    const netAmount = amount - vatAmount;
    const qty = Number(l.qty) > 0 ? Number(l.qty) : 1;
    const unitPrice = qty ? Math.round((Math.abs(netAmount) / qty) * 100) / 100 : Math.abs(netAmount);
    return {
      stt: i + 1,
      isDiscount,
      name: clean(l.name || 'Dịch vụ khám chữa bệnh', 500),
      unit: clean(l.unit || 'Lần', 100),
      qty,
      unitPrice,
      amount,
      netAmount,
      vatRate,
      vatPct: vatPercent(vatRate),
      vatAmount,
    };
  });
}

// Khóa định danh chống phát hành trùng (idempotent) cho từng hóa đơn.
function invoiceKey(inv) {
  const sym = clean(inv.symbol || 'HD', 20).replace(/[^A-Za-z0-9]/g, '');
  return `BD-${sym}-${inv.id || '0'}-${inv.number || '0'}`;
}

function refKey(inv) {
  const sym = clean(inv.ref_symbol || inv.symbol || 'HD', 20).replace(/[^A-Za-z0-9]/g, '');
  if (inv.ref_invoice_id) return `BD-${sym}-${inv.ref_invoice_id}-${inv.ref_number || '0'}`;
  return `BD-${sym}-${inv.ref_number || '0'}`;
}

// Sinh UUID tất định từ khóa nghiệp vụ để retry không tạo hai hóa đơn trùng.
function stableUuid(seed) {
  const hex = crypto.createHash('sha256').update(String(seed)).digest('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

// Chuyển ngày (YYYY-MM-DD hoặc YYYY-MM-DDTHH:MM) sang timestamp ms; lỗi trả Date.now().
function toMillis(v) {
  if (!v) return Date.now();
  const s = String(v).trim();
  const iso = /^\d{4}-\d{2}-\d{2}$/.test(s) ? `${s}T00:00:00+07:00` : /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(s) ? `${s}+07:00` : s;
  const t = Date.parse(iso);
  return Number.isFinite(t) ? t : Date.now();
}

function fmtDateVN(v) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(v || ''));
  return m ? `${m[3]}/${m[2]}/${m[1]}` : '';
}

function fmtCompactDateTime(v) {
  const d = new Date(toMillis(v) + 7 * 3600 * 1000);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}`;
}

// Cộng gộp thuế suất phục vụ bảng tổng hợp thuế.
function groupByVat(lines) {
  const map = new Map();
  for (const l of lines) {
    const k = l.vatPct;
    const g = map.get(k) || { vatPct: k, net: 0, vat: 0, total: 0 };
    g.net += l.netAmount;
    g.vat += l.vatAmount;
    g.total += l.amount;
    map.set(k, g);
  }
  return [...map.values()];
}

function joinUrl(base, p) {
  return new URL(clean(p || '/', 500), base).href;
}

module.exports = {
  obj, clean, err, xmlEsc, cdata, xmlDecode, xmlTagText,
  paymentLabel, vatPercent, normalizeLines, invoiceKey, refKey, stableUuid,
  toMillis, fmtDateVN, fmtCompactDateTime, groupByVat, joinUrl, readVND,
};
