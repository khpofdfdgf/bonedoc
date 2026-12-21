// Hàm thuần của mô-đun thuê bao (không đụng CSDL): ngày, giá, VietQR, CSV.
const DAY = 86400e3;
const isDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s + 'T00:00:00Z')) && new Date(s + 'T00:00:00Z').toISOString().slice(0, 10) === s;
const ymd = (d) => d.toISOString().slice(0, 10);
const parse = (s) => new Date(s + 'T00:00:00Z');
const today = () => new Date().toLocaleDateString('sv-SE');     // ngày địa phương YYYY-MM-DD
const addDays = (s, n) => ymd(new Date(parse(s).getTime() + n * DAY));
const diffDays = (a, b) => Math.round((parse(a) - parse(b)) / DAY);   // a - b
// shortcut: cộng tháng kẹp về ngày cuối tháng (31/01 + 1 tháng = 28/02), chu kỳ sau có thể lệch 1-3 ngày; chấp nhận cho thuê bao tháng.
function addMonths(s, n) {
  const d = parse(s), day = d.getUTCDate();
  const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n, 1));
  const last = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate();
  t.setUTCDate(Math.min(day, last)); return ymd(t);
}
// Kỳ bắt đầu ngày start, kết thúc (đã gồm) ngày trước ngày này của kỳ sau.
const periodEnd = (start, cycle) => addDays(addMonths(start, cycle === 'year' ? 12 : 1), -1);

// ---- Giá. Trả năm = giá năm của gói (mặc định 10 tháng, tức giảm 2 tháng); mua thêm trả năm = 10 tháng.
const planAmount = (plan, cycle) => (cycle === 'year' ? (plan.price_year > 0 ? plan.price_year : plan.price_month * 10) : plan.price_month);
const packs = (n, size) => Math.ceil((Number(n) || 0) / size);
// Các thành phần giá: { plan, regions, users, partners } mỗi phần { desc, amount }.
function parts(plan, cycle, ex, cfg) {
  const k = cycle === 'year' ? 10 : 1, N = (x) => Number(cfg[x]);
  const us = packs(ex.users, N('addon_users_pack_size')), ps = packs(ex.partners, N('addon_partners_pack_size'));
  return {
    plan: { desc: `Gói ${plan.name} (${cycle === 'year' ? 'trả năm, giảm 2 tháng' : 'trả tháng'})`, amount: planAmount(plan, cycle) },
    regions: { desc: `Mua thêm ${ex.regions || 0} khu vực`, amount: (ex.regions || 0) * N('addon_region_month') * k },
    users: { desc: `Mua thêm ${ex.users || 0} tài khoản nhân viên (${us} gói ${N('addon_users_pack_size')})`, amount: us * N('addon_users_pack_month') * k },
    partners: { desc: `Mua thêm ${ex.partners || 0} tài khoản đối tác (${ps} gói ${N('addon_partners_pack_size')})`, amount: ps * N('addon_partners_pack_month') * k },
  };
}
// Giá quy ra tháng (tính MRR).
function monthly(plan, cycle, ex, cfg) {
  const p = parts(plan, cycle, ex, cfg), sum = Object.values(p).reduce((a, x) => a + x.amount, 0);
  return Math.round(cycle === 'year' ? sum / 12 : sum);
}

// ---- VietQR (EMVCo MPM, NAPAS 247 chuyển đến tài khoản). Chế độ mock: chỉ sinh chuỗi, không gọi ngân hàng.
const tlv = (id, v) => id + String(v.length).padStart(2, '0') + v;
function crc16(s) {   // CRC-16/CCITT-FALSE
  let c = 0xFFFF;
  for (const b of Buffer.from(s, 'ascii')) { c ^= b << 8; for (let i = 0; i < 8; i++) c = (c & 0x8000) ? ((c << 1) ^ 0x1021) & 0xFFFF : (c << 1) & 0xFFFF; }
  return c.toString(16).toUpperCase().padStart(4, '0');
}
const cleanInfo = (s) => String(s || '').replace(/[^A-Za-z0-9 ]/g, '').trim().slice(0, 25);
function vietqr({ bin, account, amount, info }) {
  if (!/^\d{6}$/.test(String(bin))) throw new Error('BIN ngân hàng gồm 6 số');
  if (!/^[A-Za-z0-9]{4,19}$/.test(String(account))) throw new Error('Số tài khoản không hợp lệ');
  const amt = Math.round(Number(amount) || 0);
  const mai = tlv('00', 'A000000727') + tlv('01', tlv('00', String(bin)) + tlv('01', String(account))) + tlv('02', 'QRIBFTTA');
  let s = tlv('00', '01') + tlv('01', amt > 0 ? '12' : '11') + tlv('38', mai) + tlv('53', '704') + (amt > 0 ? tlv('54', String(amt)) : '')
    + tlv('58', 'VN') + tlv('62', tlv('08', cleanInfo(info)));
  s += '6304';
  return s + crc16(s);
}
// Đọc chuỗi TLV một cấp (dùng kiểm tra).
function parseTlv(s) { const o = {}; for (let i = 0; i < s.length;) { const id = s.slice(i, i + 2), n = Number(s.slice(i + 2, i + 4)); o[id] = s.slice(i + 4, i + 4 + n); i += 4 + n; } return o; }
const qrValid = (s) => /6304[0-9A-F]{4}$/.test(s) && crc16(s.slice(0, -4)) === s.slice(-4);

// ---- CSV (UTF-8 BOM cho Excel; chống chèn công thức)
const cell = (v) => { let s = v == null ? '' : String(v); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
const csv = (head, rows) => '\uFEFF' + [head, ...rows].map(r => r.map(cell).join(',')).join('\r\n') + '\r\n';

module.exports = { isDate, today, addDays, addMonths, diffDays, periodEnd, planAmount, parts, monthly, vietqr, crc16, parseTlv, qrValid, csv, cleanInfo };
