---
title: Gửi SMS và gửi email: cấu hình, trạng thái, mẫu tin, gửi thử, nhật ký
description: Điền nhà cung cấp SMS và máy chủ thư ngay trên giao diện, xem cổng đang chạy thật hay mô phỏng, giới hạn chống lạm dụng, mẫu tin, gửi thử và đọc nhật ký.
roles: [sysadmin]
apps: [platform]
order: 50
---
Cổng `/platform` có hai mục riêng: **Gửi SMS** và **Gửi email**. Mỗi mục có khung **Cấu hình** để điền mọi thứ trên giao diện, không cần sửa tệp hay khởi động lại máy chủ. Không bao giờ hiện lại mật khẩu hay khóa đã lưu.

## Cấu hình SMS
1. Mở **Gửi SMS**, tới khung **Cấu hình**.
2. Chọn **Nhà cung cấp** (eSMS, SpeedSMS hoặc cổng riêng). Các ô của nhà cung cấp đó hiện ra.
3. Điền **Tên thương hiệu (brandname)**, khóa của nhà cung cấp, **Dòng từ chối quảng cáo**.
4. Mở **Giới hạn gửi** nếu muốn đổi số tin tối đa. Để trống là dùng mặc định. Quảng cáo tối đa 3 tin mỗi người mỗi ngày (luật).
5. Nhập **Mật khẩu của bạn**, bấm **Lưu cấu hình**. Có hiệu lực ngay.

## Cấu hình email
1. Mở **Gửi email**, tới khung **Cấu hình**.
2. Chọn **Cách gửi**: **Máy chủ thư SMTP** hoặc **Cổng HTTP riêng**.
3. Điền **Địa chỉ gửi**, **Tên người gửi**. Với SMTP: máy chủ, cổng (465 hoặc 587), mã hóa, tài khoản, mật khẩu.
4. Nhập **Mật khẩu của bạn**, bấm **Lưu cấu hình**.

## Ô bí mật và nguồn giá trị
- Ô bí mật (khóa, mật khẩu SMTP) chỉ báo "đã đặt". Để trống là giữ nguyên. Bấm **Xóa** để bỏ giá trị đã lưu.
- Nhãn **Đã lưu ở đây**: giá trị điền trên giao diện, lưu mã hóa trong `platform.db`.
- Nhãn **Từ biến môi trường**: giá trị lấy từ tệp môi trường của máy chủ.
- Giá trị lưu ở đây được ưu tiên hơn biến môi trường cùng tên. Xóa ô thì quay lại biến môi trường hoặc mặc định.
- Mỗi lần lưu ghi vào **Nhật ký nền tảng** (chỉ tên ô, không ghi giá trị).

## Kiểm trạng thái
1. Xem **Trạng thái cổng**: **Đang chạy thật** hoặc **Mô phỏng (không gửi thật)**.
2. Dòng "Còn thiếu" kể tên ô cần điền ở khung **Cấu hình**.
3. Gửi SMS thật cần đăng ký nhà cung cấp và brandname với nhà mạng. Gửi email thật cần tên miền có SPF, DKIM, DMARC.

## Mẫu tin
Bảng **Mẫu tin** liệt kê nội dung từng loại tin. Khi dùng brandname chăm sóc khách hàng, nhà mạng yêu cầu đăng ký đúng nội dung từng mẫu: bấm sao chép ở cột **Nội dung để đăng ký**. Tin chỉ gửi theo các mẫu này và không ghi thông tin sức khỏe.

## Gửi thử
1. SMS: ở **Gửi thử**, nhập **Số điện thoại nhận**, bấm **Gửi tin thử**.
2. Email: ở **Gửi thử email**, nhập **Email nhận**, bấm **Gửi thư thử**.
3. Chế độ mô phỏng: chỉ ghi nhật ký, không gửi thật.

## Nhật ký gửi
Nhật ký lọc theo **Phòng khám** và **Trạng thái**. Bấm **Tải lại** để cập nhật. **Thống kê theo tháng** (SMS) cho số đoạn tin tính cước; tin mô phỏng, lỗi và quá hạn không tính.

## Lưu ý
- Số điện thoại và email nhập để gửi thử là dữ liệu cá nhân thật, chỉ dùng của chính bạn hoặc của người đồng ý.
- Giá SMS tính cho phòng khám ở [Thuê bao và hóa đơn](/huong-dan/quan-tri-he-thong/thue-bao-va-hoa-don).
