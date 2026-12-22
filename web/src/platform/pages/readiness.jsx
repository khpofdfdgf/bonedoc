// Cấu hình hệ thống: sẵn sàng chạy thật chưa (khóa chủ, HTTPS, PUBLIC_URL, SMS, email, thanh toán, thông tin công ty...) (Đợt 9, nhóm CH).
// KHUNG TẠM của điều phối: nhóm CH thay bằng trang thật (mỗi dòng Đạt / Thiếu / Cảnh báo + cách sửa; sửa thông tin công ty ngay trên trang).
// Máy chủ: platform/modules/readiness.js (chỉ trả có / không, không trả giá trị bí mật).
import { Empty } from '../../ui/index.js';

export default function Readiness() {
  return <div className="card"><Empty text="Trang Cấu hình hệ thống đang được làm." icon="settings" /></div>;
}
