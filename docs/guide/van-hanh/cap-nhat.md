---
title: Cập nhật phiên bản phần mềm
description: Quy trình cập nhật an toàn: sao lưu trước, dừng dịch vụ, chép mã mới, khởi động lại, kiểm tra và đường lui khi có lỗi.
roles: [sysadmin, operator]
apps: []
order: 30
---
Cập nhật chỉ thay mã nguồn. Dữ liệu, tệp môi trường và tệp khóa giữ nguyên. Cấu trúc dữ liệu tự nâng cấp khi khởi động.

## Các bước
1. Tạo bản sao lưu mới và kiểm tra bản đó giải mã được. Xem [Sao lưu và khôi phục](/huong-dan/van-hanh/sao-luu-va-khoi-phuc).
2. Dừng dịch vụ: `systemctl stop bonedoc` (Linux) hoặc dừng tác vụ `Bonedoc` (Windows).
3. Chép mã mới đè lên thư mục mã nguồn. **Không đụng** thư mục dữ liệu, tệp môi trường, tệp khóa.
4. Khởi động lại dịch vụ.
5. Mở `/platform`, xem **Cấu hình hệ thống**, rồi thử đăng nhập một phòng khám. Xem [Kiểm tra máy chủ](/huong-dan/van-hanh/kiem-tra-may-chu).

## Khi có lỗi
Dừng dịch vụ, trả mã cũ về, khởi động lại. Dữ liệu vẫn nguyên; bản sao lưu ở bước 1 là đường lui. Nếu máy dừng và báo khóa không khớp, xem [Xử lý sự cố](/huong-dan/van-hanh/xu-ly-su-co).

## Lưu ý
- Làm ngoài giờ khám để không ngắt việc của phòng khám.
- Thông báo cho phòng khám trước khi dừng dịch vụ.
- Không đổi hoặc xóa tệp khóa trong lúc cập nhật.
