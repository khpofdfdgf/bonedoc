---
title: Xử lý yêu cầu và sự cố về dữ liệu cá nhân
description: Ghi nhận và xử lý yêu cầu của người bệnh về dữ liệu, sự cố lộ dữ liệu, người phụ trách, DPIA và chuyển dữ liệu.
roles: [admin, manager, receptionist]
menus: [adm_privacy]
order: 60
---
Menu **Dữ liệu cá nhân** gom các việc tuân thủ về dữ liệu của người bệnh. Có bốn tab: **Yêu cầu của chủ thể dữ liệu**, **Sự cố vi phạm dữ liệu**, **Hồ sơ quá hạn lưu trữ**, **DPIA, phụ trách, chuyển dữ liệu**.

## Xử lý yêu cầu của người bệnh
1. Mở menu **Dữ liệu cá nhân**, tab **Yêu cầu của chủ thể dữ liệu**.
2. Ở thẻ **Ghi nhận yêu cầu**, nhập **ID bệnh nhân**, chọn **Loại** (xem, xuất, chỉnh sửa, rút đồng ý tiếp thị, xóa), nhập **Nội dung**, bấm **Ghi nhận**.
3. Ở dòng yêu cầu, bấm **Xác minh danh tính** và ghi cách xác minh (ví dụ xuất trình CCCD trực tiếp).
4. Bấm **Thực hiện** hoặc **Từ chối** (phải ghi căn cứ).
5. **Tải JSON (che CCCD)** để trao dữ liệu cho người bệnh. **Tải kèm CCCD đầy đủ** cần ghi lý do từ 10 ký tự và được ghi nhật ký.

## Ghi nhận sự cố
1. Tab **Sự cố vi phạm dữ liệu**, thẻ **Ghi nhận sự cố**: nhập **Mô tả**, **Số người bị ảnh hưởng**, **Loại dữ liệu**, **Mức độ**, **Biện pháp**.
2. Bấm **Xuất mẫu báo cáo** để lấy mẫu gửi cơ quan có thẩm quyền.
3. Sau khi báo, bấm **Đã báo cơ quan** và **Đã báo chủ thể**.

## Các tab còn lại
- **Hồ sơ quá hạn lưu trữ:** danh sách bệnh án ngoại trú và đơn thuốc gây nghiện, hướng thần quá thời hạn lưu.
- **DPIA, phụ trách, chuyển dữ liệu:** chỉ định **Người phụ trách bảo vệ dữ liệu cá nhân**, tạo **Hồ sơ đánh giá tác động (DPIA)**, ghi nhận nơi lưu hoặc chuyển dữ liệu ra nước ngoài, đám mây. Quản trị bấm **Duyệt** hoặc **Từ chối**.

## Lưu ý
- Hạn xử lý yêu cầu mặc định là 72 giờ. Dòng **Quá hạn** có nhãn đỏ.
- Hồ sơ bệnh án trong thời hạn lưu trữ luật định không xóa được. Hệ thống chỉ dừng xử lý tiếp thị.
- Việc nào có thể trái luật hay chưa chắc thì hỏi luật sư trước khi từ chối hay xóa. Hạn thông báo cơ quan lấy từ tham số cấu hình `breach_notify_hours`.
- Tệp tải về có dữ liệu cá nhân, không gửi qua kênh công khai.
