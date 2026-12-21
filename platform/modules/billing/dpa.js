// Mẫu thỏa thuận xử lý dữ liệu (DPA) giữa phòng khám (bên kiểm soát) và nền tảng (bên xử lý).
// Mẫu kỹ thuật theo khóa pháp lý platform.dpa_min_terms; CẦN LUẬT SƯ DUYỆT trước khi dùng thật (docs/phap-ly-nen-tang.md).
const crypto = require('node:crypto');
const TERMS = {
  purpose_scope: ['Mục đích và phạm vi', 'Nền tảng chỉ xử lý dữ liệu của phòng khám (người bệnh, nhân viên, đối tác) để cung cấp phần mềm quản lý phòng khám theo hợp đồng thuê bao.'],
  instructions_only: ['Chỉ xử lý theo chỉ dẫn', 'Nền tảng chỉ xử lý theo chỉ dẫn bằng văn bản của phòng khám. Quản trị nền tảng không xem bệnh án; chỉ xem cấu hình khi chủ phòng khám cấp quyền hỗ trợ có thời hạn, mọi lần xem được ghi nhật ký.'],
  security_measures: ['Biện pháp bảo mật', 'Mã hóa dữ liệu lúc lưu (khóa riêng từng phòng khám) và lúc truyền, kiểm soát truy cập, 2FA cho tài khoản quản trị, nhật ký thao tác chỉ thêm.'],
  sub_processors: ['Bên xử lý phụ', 'Nền tảng chỉ dùng bên xử lý phụ (hạ tầng, SMS, thanh toán, hóa đơn điện tử) khi đã thông báo cho phòng khám; dữ liệu không chuyển ra nước ngoài nếu chưa có đánh giá tác động và thỏa thuận chuyển dữ liệu.'],
  breach_notice: ['Thông báo sự cố', 'Nền tảng báo cho chủ phòng khám trong vòng {breach_hours} giờ kể từ khi phát hiện sự cố dữ liệu, để phòng khám kịp báo cơ quan chuyên trách trong 72 giờ.'],
  data_subject_request_help: ['Hỗ trợ yêu cầu của chủ thể dữ liệu', 'Nền tảng cung cấp công cụ và hỗ trợ phòng khám đáp ứng yêu cầu truy cập, sao chép, chỉnh sửa, xóa của người bệnh.'],
  return_or_delete: ['Trả hoặc xóa dữ liệu', 'Khi chấm dứt: phòng khám xuất và nhận bàn giao dữ liệu, xác nhận đã nhận; sau {export_days} ngày (tối thiểu {export_min}) nền tảng xóa dữ liệu và hủy khóa mã hóa, trừ khi có hợp đồng lưu trữ riêng. Nghĩa vụ lưu bệnh án thuộc phòng khám. Không xóa hoặc giữ dữ liệu vì nợ phí.'],
  audit: ['Kiểm toán', 'Phòng khám được yêu cầu cung cấp thông tin chứng minh tuân thủ và được xem nhật ký truy cập hỗ trợ của nền tảng vào phòng khám mình.'],
  liability: ['Trách nhiệm', 'Mỗi bên chịu trách nhiệm theo phần nghĩa vụ của mình theo luật bảo vệ dữ liệu cá nhân và hợp đồng thuê bao.'],
};
function document(version, { minTerms, breachHours, exportDays, exportMin, residency }) {
  const fill = (s) => s.replace('{breach_hours}', breachHours).replace('{export_days}', exportDays).replace('{export_min}', exportMin);
  const terms = minTerms.filter(k => TERMS[k]).map(k => ({ key: k, title: TERMS[k][0], text: fill(TERMS[k][1]) }));
  terms.push({ key: 'data_residency', title: 'Nơi đặt dữ liệu', text: residency === 'VN' ? 'Máy chủ và bản sao lưu đặt tại Việt Nam.' : `Dữ liệu đặt tại: ${residency}.` });
  const hash = crypto.createHash('sha256').update(JSON.stringify(terms)).digest('hex');
  return { version, terms, hash, draft: 'Bản mẫu chưa qua luật sư.', data_residency: residency, breach_notice_hours: breachHours };
}
module.exports = { document, TERMS };