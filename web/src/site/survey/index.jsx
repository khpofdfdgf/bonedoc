// Phiếu khảo sát người bệnh: /khao-sat/<MÃ phòng khám>/<mã phiếu> (Đợt 9, nhóm QL). Không cho máy tìm kiếm (noindex), không gửi Referer.
// KHUNG TẠM của điều phối: nhóm QL thay bằng phiếu thật (câu hỏi NPS / CSAT, gửi một lần, cảm ơn). Máy chủ: ctx.services.survey của phòng khám
// (core/site-html.js gọi services.survey.publicMeta({ token }) để đặt tiêu đề; API công khai do mô-đun CRM của phòng khám cung cấp).
import { NotFound } from '../common/Layout.jsx';

export default function SurveySite() {
  return <NotFound title="Phiếu khảo sát chưa mở" />;
}
