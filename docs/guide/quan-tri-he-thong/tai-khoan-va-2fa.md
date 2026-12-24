---
title: Tài khoản và 2FA của admin hệ thống
description: Đổi mật khẩu admin hệ thống, bật xác thực 2 lớp bằng ứng dụng trên điện thoại và lưu mã dự phòng.
roles: [sysadmin]
apps: [platform]
order: 80
---
Mục **Tài khoản & 2FA** cho biết tên đăng nhập và trạng thái **Xác thực 2 lớp** (**Đang bật** hoặc **Chưa bật**). Admin hệ thống có quyền lớn nhất trên máy chủ nên cần bảo vệ kỹ.

## Đổi mật khẩu
1. Mở **Tài khoản & 2FA**, dùng biểu mẫu đổi mật khẩu.
2. Nhập mật khẩu hiện tại và mật khẩu mới theo yêu cầu hiện trên màn hình, rồi xác nhận. App báo "Đã đổi mật khẩu".

## Bật xác thực 2 lớp
1. Khi **Chưa bật**, trang hiện mã QR. Quét bằng ứng dụng xác thực trên điện thoại (Google Authenticator, Microsoft Authenticator...).
2. Nhập mã 6 số hiện trong ứng dụng.
3. App hiện các **mã dự phòng**. Chép và cất ở nơi an toàn, rồi xác nhận. App báo "Đã bật xác thực 2 lớp".

## Lưu ý
- Cổng này chưa có chức năng tự tắt 2FA hay tạo lại mã dự phòng. Mất cả điện thoại lẫn mã dự phòng thì nhờ một tài khoản **Toàn quyền** khác bấm **Đặt lại mật khẩu** ở [Tài khoản quản trị](/huong-dan/quan-tri-he-thong/tai-khoan-quan-tri). Không còn ai thì liên hệ nhà phát triển, không tự sửa `platform.db`.
- Lần cài đầu, đổi mật khẩu và bật 2FA ngay, rồi xóa tệp `sysadmin-initial-password.txt`. Xem [Cài đặt lần đầu](/huong-dan/van-hanh/cai-dat).
- Không dùng chung tài khoản admin hệ thống.
