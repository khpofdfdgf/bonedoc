---
title: Nhật ký thao tác và an ninh
description: Tra nhật ký thao tác, xử lý sự kiện an ninh, cảnh báo và theo dõi tài khoản chưa bật 2FA.
roles: [admin, manager]
menus: [adm_audit, adm_security]
order: 50
---
Hai menu giúp phát hiện và truy vết việc dùng sai hệ thống.

## Tra nhật ký (menu Nhật ký)
1. Mở menu **Nhật ký**.
2. Nhập điều kiện lọc: **Người dùng**, **Khu vực**, **Đối tượng** (ví dụ `patient`), **Mã đối tượng**, **Từ ngày**, **Đến ngày**.
3. Bấm **Lọc**.
4. Đọc các cột **Thời gian (UTC)**, **Hành động**, **Đối tượng**, **Chi tiết**.

## Xử lý an ninh (menu An ninh, quản trị)
1. Mở menu **An ninh**. Bốn ô đầu cho biết sự kiện đang mở, cảnh báo chưa xử lý và số tài khoản đã bật 2FA.
2. Bấm **Quét ngay** để tìm sự kiện mới.
3. Ở thẻ **Sự kiện an ninh**, chọn **Trạng thái** (**Đang mở**, **Đã xử lý**, **Tất cả**). Loại sự kiện gồm đọc hàng loạt hồ sơ, xuất dữ liệu lớn, đăng nhập sai nhiều lần, quản trị đăng nhập từ IP lạ.
4. Bấm **Xử lý** ở một sự kiện, nhập ghi chú (đã kiểm tra gì, kết luận) để đóng.
5. Ở thẻ **Cảnh báo chưa xử lý**, bấm **Đã xử lý** sau khi xem.
6. Thẻ **Báo cáo xác thực hai lớp (2FA)** liệt kê tài khoản chưa bật 2FA. Người ở dòng **Bắt buộc** cần bật sớm.

## Lưu ý
- Nhật ký chỉ xem. Không sửa hay xóa được. Hiện tối đa 500 dòng mới nhất.
- Quản trị khu vực chỉ thấy thao tác của người trong khu vực mình.
- Giờ trong hai trang này hiển thị theo UTC.
- Nếu nghi sự cố lộ dữ liệu cá nhân, ghi nhận ở [Dữ liệu cá nhân](/huong-dan/quan-tri/du-lieu-ca-nhan).
