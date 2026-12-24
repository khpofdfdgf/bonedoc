---
title: Tổng quan cổng quản trị hệ thống /platform
description: Đăng nhập cổng /platform, các mục trong menu Quản trị hệ thống và bài hướng dẫn tương ứng. Dành cho admin hệ thống (chủ phần mềm).
roles: [sysadmin]
apps: [platform]
order: 1
---
Cổng `/platform` dành cho admin hệ thống: tạo phòng khám, thu phí thuê bao, xem nhật ký và cấu hình máy chủ. Admin hệ thống không xem được bệnh án của phòng khám.

## Đăng nhập
1. Mở `https://ten-mien-cua-ban.vn/platform`.
2. Nhập tên đăng nhập và mật khẩu của admin hệ thống. Nếu đã bật xác thực 2 lớp, nhập thêm mã.
3. Lần đầu bạn bị buộc **đổi mật khẩu** rồi **bật xác thực 2 lớp** trước khi vào được menu.
4. Nút **?** ở thanh trên mở hướng dẫn, nút **Thoát** để đăng xuất.

Mật khẩu tạm của lần cài đầu nằm trong tệp `sysadmin-initial-password.txt` trong thư mục dữ liệu. Xem [Cài đặt lần đầu](/huong-dan/van-hanh/cai-dat).

## Các mục trong menu
| Mục menu | Dùng để | Bài |
|---|---|---|
| **Phòng khám** | Tạo phòng khám, xem gói, tài khoản, hỗ trợ chủ, chấm dứt hợp đồng | [Phòng khám](/huong-dan/quan-tri-he-thong/phong-kham), [Chi tiết một phòng khám](/huong-dan/quan-tri-he-thong/chi-tiet-phong-kham) |
| **Thuê bao & hóa đơn** | Hóa đơn, yêu cầu của chủ, hóa đơn SMS, nhắc thanh toán, cấu hình | [Thuê bao và hóa đơn](/huong-dan/quan-tri-he-thong/thue-bao-va-hoa-don) |
| **Gói cước** | Giá và tính năng từng gói | [Gói cước](/huong-dan/quan-tri-he-thong/goi-cuoc) |
| **Đăng ký dùng thử** | Xử lý đăng ký dùng thử từ trang web | [Đăng ký dùng thử](/huong-dan/quan-tri-he-thong/dang-ky-dung-thu) |
| **Gửi SMS**, **Gửi email** | Cấu hình nhà cung cấp, mẫu tin, gửi thử, nhật ký | [SMS và email](/huong-dan/quan-tri-he-thong/sms-va-email) |
| **Bài viết** | Soạn bài cho trang phần mềm | [Soạn và xuất bản bài viết](/huong-dan/quan-tri-he-thong/bai-viet) |
| **Cấu hình hệ thống** | Kiểm máy chủ đã sẵn sàng chạy thật | [Cấu hình hệ thống](/huong-dan/van-hanh/cau-hinh-he-thong) |
| **Báo cáo doanh thu** | MRR, ARR, hóa đơn quá hạn | [Báo cáo doanh thu](/huong-dan/quan-tri-he-thong/bao-cao-doanh-thu) |
| **Nhật ký nền tảng** | Dấu vết thao tác của admin hệ thống | [Nhật ký nền tảng](/huong-dan/quan-tri-he-thong/nhat-ky-nen-tang) |
| **Tài khoản quản trị** | Thêm tài khoản quản lý, khóa, đặt lại mật khẩu (chỉ tài khoản **Toàn quyền** thấy) | [Tài khoản quản trị](/huong-dan/quan-tri-he-thong/tai-khoan-quan-tri) |
| **Tài khoản & 2FA** | Đổi mật khẩu, bật xác thực 2 lớp | [Tài khoản và 2FA](/huong-dan/quan-tri-he-thong/tai-khoan-va-2fa) |

## Lưu ý
- Thông tin bí mật (khóa, mật khẩu) không bao giờ hiện trên cổng.
- Mọi thao tác quan trọng ghi vào [Nhật ký nền tảng](/huong-dan/quan-tri-he-thong/nhat-ky-nen-tang).
