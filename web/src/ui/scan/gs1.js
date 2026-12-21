// Đọc nội dung mã vạch theo chuẩn GS1 trên hộp thuốc: EAN-13/EAN-8/UPC-A (chỉ GTIN) và GS1 DataMatrix/GS1-128
// (GTIN + hạn dùng + số lô + số sê-ri). Không thư viện. Dùng: const g = parseGs1(text); if (g) g.gtin, g.expiry, g.batch...
//   parseGs1(text) -> null | { gtin: '14 chữ số' | null, expiry: 'YYYY-MM-DD' | null, batch, serial, kind: 'ean'|'gs1', raw }
//   gtinOk(digits) -> boolean       chữ số kiểm tra (mod 10) của GTIN-8/12/13/14
//   toGtin14(digits) -> '14 chữ số' | null
// Dạng nhận: "8934567890123" (EAN-13), "]d2010893456789012317261231" + GS (ký tự 29) + "10AB12" (DataMatrix có tiền tố định danh),
// "(01)08934567890123(17)261231(10)AB12" (dạng in có ngoặc), "010893456789012317261231" + "10AB12" (không tiền tố).
const GS = '\u001d';

export function gtinOk(d) {
  const s = String(d || '');
  if (!/^\d{8}$|^\d{12,14}$/.test(s)) return false;
  let sum = 0;
  for (let i = s.length - 2, w = 3; i >= 0; i--, w = 4 - w) sum += Number(s[i]) * w;
  return (10 - (sum % 10)) % 10 === Number(s[s.length - 1]);
}
export const toGtin14 = (d) => (gtinOk(d) ? String(d).padStart(14, '0') : null);

// Độ dài cố định của các AI hay gặp (tính cả phần dữ liệu, không tính AI). AI không có ở đây = độ dài thay đổi, kết thúc bằng GS.
const FIXED = { '00': 18, '01': 14, '02': 14, '03': 14, '04': 16, '11': 6, '12': 6, '13': 6, '15': 6, '16': 6, '17': 6, '20': 2 };
// AI 3-4 chữ số hay gặp trên thuốc/thiết bị y tế (độ dài thay đổi, trừ 31xx-36xx: 6 chữ số).
const AI3 = new Set(['240', '241', '242', '243', '250', '251', '253', '254', '400', '401', '402', '403', '410', '411', '412', '413', '414', '415', '420', '421', '422', '710', '711', '712', '713', '714', '715']);
const AI2_VAR = new Set(['10', '21', '22', '30', '37', '90', '91', '92', '93', '94', '95', '96', '97', '98', '99']);

// YYMMDD -> YYYY-MM-DD. DD = 00 nghĩa là ngày cuối tháng. Thế kỷ: 00-50 -> 20xx, 51-99 -> 19xx.
function gs1Date(s) {
  if (!/^\d{6}$/.test(s)) return null;
  const yy = Number(s.slice(0, 2)), mm = Number(s.slice(2, 4)); let dd = Number(s.slice(4, 6));
  if (mm < 1 || mm > 12) return null;
  const y = yy <= 50 ? 2000 + yy : 1900 + yy;
  const last = new Date(Date.UTC(y, mm, 0)).getUTCDate();
  if (dd === 0) dd = last;
  if (dd > last) return null;
  return `${y}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;
}

function aiAt(s, i) {
  const two = s.slice(i, i + 2), three = s.slice(i, i + 3), four = s.slice(i, i + 4);
  if (FIXED[two] != null) return { ai: two, len: FIXED[two] };
  if (AI2_VAR.has(two)) return { ai: two, len: null };
  if (AI3.has(three)) return { ai: three, len: null };
  if (/^3[1-6]\d\d$/.test(four)) return { ai: four, len: 6 };
  if (/^(7003|8005|8008)$/.test(four)) return { ai: four, len: four === '8008' ? null : (four === '7003' ? 10 : 6) };
  return null;
}

function fill(out, ai, v) {
  if (ai === '01' || ai === '02') out.gtin = gtinOk(v) ? v : out.gtin;
  else if (ai === '17') out.expiry = gs1Date(v);
  else if (ai === '10') out.batch = v;
  else if (ai === '21') out.serial = v;
  out.ais[ai] = v;
}

export function parseGs1(text) {
  if (text == null) return null;
  let s = String(text).trim();
  if (!s) return null;
  // Mã một chiều thuần số: EAN-13, EAN-8, UPC-A, GTIN-14
  if (/^\d{8}$|^\d{12,14}$/.test(s)) {
    const g = toGtin14(s);
    return g ? { kind: 'ean', gtin: g, expiry: null, batch: null, serial: null, ais: {}, raw: String(text) } : null;
  }
  const out = { kind: 'gs1', gtin: null, expiry: null, batch: null, serial: null, ais: {}, raw: String(text) };
  // Dạng có ngoặc: (01)...(17)...(10)...
  if (s.startsWith('(')) {
    const re = /\((\d{2,4})\)([^(]*)/g; let m, n = 0;
    while ((m = re.exec(s))) { fill(out, m[1], m[2].replace(new RegExp(GS, 'g'), '').trim()); n++; }
    return n && (out.gtin || out.expiry || out.batch) ? out : null;
  }
  // Tiền tố định danh ký hiệu (]d2 DataMatrix, ]C1 GS1-128, ]Q3 QR GS1) và ký tự FNC1 đầu chuỗi
  s = s.replace(/^\][A-Za-z]\d/, '');
  while (s.startsWith(GS)) s = s.slice(1);
  if (!/^\d{2}/.test(s)) return null;
  let i = 0;
  while (i < s.length) {
    if (s[i] === GS) { i++; continue; }
    const a = aiAt(s, i);
    if (!a) break;   // AI lạ: dừng, giữ phần đã đọc
    i += a.ai.length;
    let v;
    if (a.len != null) { v = s.slice(i, i + a.len); i += a.len; if (v.length < a.len) break; }
    else { const j = s.indexOf(GS, i); v = j < 0 ? s.slice(i) : s.slice(i, j); i = j < 0 ? s.length : j + 1; }
    fill(out, a.ai, v);
  }
  return out.gtin || out.expiry || out.batch ? out : null;
}
