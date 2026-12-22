---
title: SMS và email: trạng thái cổng, mẫu tin, gửi thử, nhật ký
description: Xem cổng SMS và email đang chạy thật hay mô phỏng, giới hạn chống lạm dụng, mẫu tin cần đăng ký với nhà mạng, gửi thử và đọc nhật ký gửi.
roles: [sysadmin]
apps: [platform]
order: 50
---
Mục **SMS & email** cho biết cổng gửi tin nhắn và thư của phần mềm đang ở trạng thái nào. Không bao giờ hiện giá trị bí mật.

## Kiểm cổng SMS
1. Xem **Trạng thái cổng SMS**: **Đang chạy thật**, **Mô phỏng (không gửi thật)** hoặc **Chế độ thử của nhà cung cấp**.
2. Nếu báo "Biến môi trường còn thiếu", đặt biến đó trên máy chủ rồi khởi động lại. Xem [Cấu hình hệ thống](/huong-dan/van-hanh/cau-hinh-he-thong).
3. Cảnh báo "Đang chạy thật mà chưa cấu hình nhà cung cấp: mọi tin sẽ bị từ chối (503)" nghĩa là chưa thể gửi tin nào.
4. Gửi SMS thật cần đăng ký nhà cung cấp SMS và brandname với nhà mạng.

## Giới hạn chống lạm dụng
Bảng **Giới hạn chống lạm dụng** cho số tin tối đa toàn hệ thống mỗi ngày, mỗi phòng khám, mỗi số điện thoại (10 phút và mỗi ngày), tin quảng cáo mỗi người. Giới hạn đặt bằng biến môi trường ghi trong cột **Biến môi trường**.

## Mẫu tin
Bảng **Mẫu tin** liệt kê nội dung từng loại tin (mã xác thực, thông báo, chăm sóc khách hàng, quảng cáo). Khi dùng brandname chăm sóc khách hàng, nhà mạng yêu cầu đăng ký đúng nội dung từng mẫu: bấm sao chép ở cột **Nội dung để đăng ký**. Tin chỉ gửi theo các mẫu này và không ghi thông tin sức khỏe.

## Gửi thử
1. Ở **Gửi thử**, nhập **Số điện thoại nhận**, bấm **Gửi tin thử**.
2. Chế độ mô phỏng: tin chỉ ghi nhật ký, không gửi thật. Chế độ thật: tin vào hàng gửi.
3. Email: mục **Gửi thử email**, nhập **Email nhận**, bấm **Gửi thư thử**.

## Nhật ký gửi
**Nhật ký gửi** (SMS) và **Nhật ký gửi email** lọc theo **Phòng khám** (mã, ví dụ PK002) và **Trạng thái** (**Đang chờ**, **Đã gửi**, **Đã nhận**, **Quá hạn**). Bấm **Tải lại** để cập nhật. **Thống kê theo tháng** cho số đoạn tin tính cước: tin đã gửi hoặc đã nhận; tin mô phỏng, lỗi và quá hạn không tính.

## Lưu ý
- Số điện thoại và email nhập để gửi thử là dữ liệu cá nhân thật, chỉ dùng số của chính bạn hoặc của người đồng ý.
- Giá SMS tính cho phòng khám ở [Thuê bao và hóa đơn](/huong-dan/quan-tri-he-thong/thue-bao-va-hoa-don).
