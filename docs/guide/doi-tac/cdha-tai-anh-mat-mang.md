---
title: Tải ảnh ca chụp khi mất mạng
description: App Ca chụp giữ ảnh trên máy khi mất mạng và tự gửi lại khi có mạng. Giới hạn, trạng thái từng tệp và cách xóa.
roles: [partner]
apps: [m:cd]
order: 30
---
Ở nơi sóng yếu, app **Ca chụp** không bỏ mất ảnh. Tệp được giữ trên máy (đã mã hóa) và tự gửi lại khi có mạng.

## Các bước
1. Mở ca chụp, bấm **Chọn tệp** hoặc **Chụp ảnh**.
2. Nếu mất mạng giữa chừng, tệp chuyển sang khung **Đang chờ mạng** với trạng thái **Chờ mạng**.
3. Khi có mạng, app tự gửi lại. Bấm **Gửi ngay** nếu muốn gửi lập tức.
4. Gửi xong, tệp xuất hiện trong ca. Gửi lại nhiều lần không tạo tệp trùng.
5. Muốn bỏ một tệp đang chờ, bấm **Bỏ** ở dòng tệp đó.

## Giới hạn
- Mỗi tệp tối đa 25 MB khi mất mạng. Tệp lớn hơn cần có mạng để tải lên.
- Tối đa 40 tệp chờ, tổng 120 MB.
- Quá 24 giờ chưa gửi được, tệp bị bỏ và app báo **Quá hạn**: chọn lại tệp.
- Tệp bị máy chủ từ chối (ví dụ ca đã đóng) hiện **Không gửi được** kèm lý do.

## Trên máy dùng chung
Tệp chờ gắn với đúng tài khoản và phòng khám. Người khác đăng nhập trên cùng máy không gửi được tệp của bạn, và các tệp đó bị xóa.

> **Lưu ý:** Ảnh HEIC chưa nhận. Trên iPhone vào Cài đặt > Camera > Định dạng > Tương thích nhất, hoặc chọn ảnh JPEG.