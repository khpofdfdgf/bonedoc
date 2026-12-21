// Adapter hóa đơn điện tử (mock) và xuất XML mô phỏng hồ sơ giám định BHYT.
// CẢ HAI ĐỀU LÀ BẢN MÔ PHỎNG: cần đăng ký với nhà cung cấp HĐĐT / cơ quan thuế / cơ quan BHXH để dùng thật.
const crypto = require('node:crypto');
const { esc, readVND } = require('./lib');

const INV_NOTE = 'BẢN MÔ PHỎNG. Căn cứ pháp lý hiện hành: NĐ 254/2026/NĐ-CP và TT 91/2026/TT-BTC (hiệu lực 01/07/2026, thay NĐ 123/2020, NĐ 70/2025, TT 32/2025). Tên thẻ XML và ký hiệu trong tệp này theo mẫu cũ (NĐ 123/2020, TT 78/2021), CHƯA đối chiếu được đặc tả XML chính thức theo NĐ 254/TT 91. Chưa có giá trị pháp lý; cần đăng ký với nhà cung cấp HĐĐT và cơ quan thuế.';
const BHYT_NOTE = 'BẢN MÔ PHỎNG theo cấu trúc bảng XML1/XML2/XML3 của Bộ Y tế (QĐ 130/QĐ-BYT, QĐ 4750/QĐ-BYT, QĐ 3176/QĐ-BYT và văn bản thay thế). Chưa dùng để gửi Cổng giám định BHYT; cần đăng ký với cơ quan BHXH và đối chiếu bản cập nhật mới nhất.';

const tag = (n, v) => `<${n}>${esc(v)}</${n}>`;
const vatLabel = (r) => r == null ? 'KCT' : `${Math.round(r * 100)}%`;
const PAY = { cash: 'TM', transfer: 'CK', qr: 'CK', card: 'CK', mixed: 'TM/CK' };

function invoiceXml(inv, lines, extra = {}) {
  const goods = lines.filter(l => l.line_type !== 'note');
  const byRate = new Map();
  for (const l of goods) { const k = vatLabel(l.vat_rate); const o = byRate.get(k) || { net: 0, vat: 0 }; o.net += l.amount - l.vat_amount; o.vat += l.vat_amount; byRate.set(k, o); }
  const rel = inv.ref_number ? `<TTHDLQuan><TCHDon>${inv.kind === 'replacement' ? 1 : 2}</TCHDon><LHDCLQuan>1</LHDCLQuan><KHMSHDCLQuan>${esc(inv.form_no)}</KHMSHDCLQuan><KHHDCLQuan>${esc(inv.ref_symbol)}</KHHDCLQuan><SHDCLQuan>${esc(inv.ref_number)}</SHDCLQuan><NLHDCLQuan>${esc(inv.ref_date)}</NLHDCLQuan><GChu>${esc(inv.reason || '')}</GChu></TTHDLQuan>` : '';
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<!-- ${INV_NOTE} -->
<HDon>
<DLHDon Id="HD${esc(inv.symbol)}${inv.number}">
<TTChung><PBan>${esc(extra.pban || '2.0.0')}</PBan><THDon>Hóa đơn điện tử dịch vụ khám chữa bệnh</THDon><KHMSHDon>${esc(inv.form_no)}</KHMSHDon><KHHDon>${esc(inv.symbol)}</KHHDon><SHDon>${inv.number}</SHDon><NLap>${esc((inv.issued_at || '').slice(0, 10))}</NLap><DVTTe>VND</DVTTe><TGia>1</TGia><HTTToan>${esc(PAY[inv.payment_method] || 'TM/CK')}</HTTToan>${rel}</TTChung>
<NDHDon>
<NBan>${tag('Ten', inv.seller_name)}${tag('MST', inv.seller_tax_code)}${tag('DChi', inv.seller_address)}</NBan>
<NMua>${tag('Ten', inv.buyer_org || inv.buyer_name)}${tag('MST', inv.buyer_tax_code)}${tag('DChi', inv.buyer_address)}${tag('HVTNMHang', inv.buyer_name)}${tag('Email', inv.buyer_email)}</NMua>
<DSHHDVu>${goods.map((l, i) => `<HHDVu>${tag('TChat', l.line_type === 'discount' ? 3 : 1)}${tag('STT', i + 1)}${tag('THHDVu', l.name)}${tag('DVTinh', l.unit)}${tag('SLuong', l.qty)}${tag('DGia', l.unit_price)}${tag('ThTien', l.amount - l.vat_amount)}${tag('TSuat', vatLabel(l.vat_rate))}</HHDVu>`).join('')}</DSHHDVu>
<TToan><THTTLTSuat>${[...byRate].map(([k, o]) => `<LTSuat>${tag('TSuat', k)}${tag('ThTien', o.net)}${tag('TThue', o.vat)}</LTSuat>`).join('')}</THTTLTSuat>${tag('TgTCThue', inv.total - inv.vat_amount)}${tag('TgTThue', inv.vat_amount)}${tag('TgTTTBSo', inv.total)}${tag('TgTTTBChu', readVND(inv.total) + (inv.total < 0 ? ' (âm)' : ''))}</TToan>
</NDHDon>
</DLHDon>
${extra.cqt_code ? `<MCCQT Id="MCCQT">${esc(extra.cqt_code)}</MCCQT>` : ''}
</HDon>`;
  return xml;
}

// Nhà cung cấp HĐĐT giả lập. fail=true mô phỏng lỗi API để kiểm tra hàng đợi thử lại.
const invoiceProvider = {
  mode: 'mock',
  issue(inv, lines, { fail = false, pban } = {}) {
    if (fail) return { ok: false, error: 'MOCK: nhà cung cấp HĐĐT không phản hồi (mô phỏng lỗi API)' };
    const cqt = crypto.createHash('sha256').update(`${inv.symbol}|${inv.number}|${inv.total}|${inv.issued_at}`).digest('hex').slice(0, 34).toUpperCase();
    const lookup = crypto.createHash('sha1').update(cqt).digest('hex').slice(0, 12).toUpperCase();
    return { ok: true, cqt_code: cqt, lookup_code: lookup, xml: invoiceXml(inv, lines, { cqt_code: cqt, pban }) };
  },
};

// ---- BHYT
const fmtDate = (s) => (s || '').replace(/[-:T]/g, '').slice(0, 12).padEnd(12, '0');
function bhytXml({ facility, records }) {
  const xml1 = [], xml2 = [], xml3 = [];
  records.forEach((r, i) => {
    xml1.push(`<TONG_HOP>${tag('MA_LK', r.ma_lk)}${tag('STT', i + 1)}${tag('MA_BN', r.patient_code)}${tag('HO_TEN', r.patient_name)}${tag('NGAY_SINH', (r.dob || '').replace(/-/g, ''))}${tag('GIOI_TINH', r.gender === 'male' || r.gender === 'Nam' ? 1 : 2)}${tag('MA_THE_BHYT', r.card)}${tag('GT_THE_TU', (r.card_from || '').replace(/-/g, ''))}${tag('GT_THE_DEN', (r.card_to || '').replace(/-/g, ''))}${tag('MA_BENH', r.icd)}${tag('NGAY_VAO', fmtDate(r.in))}${tag('NGAY_RA', fmtDate(r.out))}${tag('T_TONGCHI', r.total)}${tag('T_BHTT', r.bhyt)}${tag('T_BNCCT', r.copay)}${tag('T_BNTT', r.total - r.bhyt - r.copay)}${tag('MA_CSKCB', facility.code)}</TONG_HOP>`);
    r.items.filter(x => x.kind === 'drug').forEach((x, j) => xml2.push(`<CHI_TIET_THUOC>${tag('MA_LK', r.ma_lk)}${tag('STT', j + 1)}${tag('MA_THUOC', x.bhyt_code || x.code)}${tag('TEN_THUOC', x.name)}${tag('DON_VI_TINH', x.unit)}${tag('SO_LUONG', x.qty)}${tag('DON_GIA', x.unit_price)}${tag('THANH_TIEN', x.amount)}${tag('T_BHTT', x.bhyt_pay)}${tag('T_BNCCT', Math.round(x.bhyt_base - x.bhyt_pay))}</CHI_TIET_THUOC>`));
    r.items.filter(x => x.kind === 'service').forEach((x, j) => xml3.push(`<CHI_TIET_DVKT>${tag('MA_LK', r.ma_lk)}${tag('STT', j + 1)}${tag('MA_DICH_VU', x.bhyt_code || x.code)}${tag('TEN_DICH_VU', x.name)}${tag('SO_LUONG', x.qty)}${tag('DON_GIA', x.unit_price)}${tag('THANH_TIEN', x.amount)}${tag('T_BHTT', x.bhyt_pay)}${tag('T_BNCCT', Math.round(x.bhyt_base - x.bhyt_pay))}</CHI_TIET_DVKT>`));
  });
  const wrap = (root, child, rows) => `<?xml version="1.0" encoding="UTF-8"?>\n<!-- ${BHYT_NOTE} -->\n<${root}><MA_CSKCB>${esc(facility.code)}</MA_CSKCB><SO_HO_SO>${rows.length}</SO_HO_SO><DSACH_${child}>${rows.join('')}</DSACH_${child}></${root}>`;
  return { xml1: wrap('XML1', 'HO_SO', xml1), xml2: wrap('XML2', 'CHI_TIET_THUOC', xml2), xml3: wrap('XML3', 'CHI_TIET_DVKT', xml3) };
}

module.exports = { invoiceXml, invoiceProvider, bhytXml, INV_NOTE, BHYT_NOTE };
