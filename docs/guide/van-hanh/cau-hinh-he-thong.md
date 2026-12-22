---
title: Cấu hình hệ thống và thông tin công ty (/platform)
description: Kiểm máy chủ đã sẵn sàng chạy thật chưa, hiểu từng dòng Đạt, Thiếu, Cảnh báo, và nhập thông tin công ty ở chân trang web phần mềm.
roles: [sysadmin]
menus: []
apps: [platform]
order: 10
---
Mục **Cấu hình hệ thống** ở cổng `/platform` cho quản trị hệ thống biết máy chủ còn thiếu gì trước khi dùng thật. Trang chỉ cho biết có hay không, không bao giờ hiện giá trị bí mật.

## Các bước
1. Đăng nhập `/platform`, mở **Cấu hình hệ thống**.
2. Đọc từng dòng. **Đạt** là ổn, **Thiếu** là việc phải làm, **Cảnh báo** là nên xem lại. Cột **Cách sửa** nói cần làm gì, cột **Biến môi trường** là tên biến cần đặt.
3. Đặt biến trong tệp môi trường của máy chủ (mẫu: `deploy/.env.example`), khởi động lại máy chủ, bấm **Kiểm lại**.
4. Ở khung **Thông tin công ty** nhập tên, mã số thuế (10 hoặc 13 số), địa chỉ, điện thoại, email và số thông báo website với Bộ Công Thương, rồi bấm **Lưu thông tin công ty**. Ô sai báo lỗi dưới ô đó.

## Các dòng được kiểm
Chạy thật (NODE_ENV), HTTPS, proxy tin cậy, khóa chủ, khóa sao lưu, địa chỉ công khai, liên hệ thông báo đẩy, SMS, email, cổng thanh toán, Zalo OA, thông tin công ty, khóa pháp lý chờ luật sư, tài khoản mẫu và mật khẩu ban đầu, mã OTP thử.

> **Lưu ý:** Dòng **Khóa chủ** nhắc lưu một bản ở nơi riêng. Khóa nằm trong thư mục có thể bị xóa (như thư mục nhà) là rủi ro mất dữ liệu. Chi tiết cài đặt và xử lý sự cố: `docs/VAN_HANH.md`.
