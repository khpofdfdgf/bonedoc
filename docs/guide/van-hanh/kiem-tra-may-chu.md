---
title: Kiểm tra máy chủ đang khỏe
description: Danh sách việc kiểm tra định kỳ: trang Cấu hình hệ thống, cổng chạy, nhật ký, dung lượng ổ, bản sao lưu mới nhất, SMS và email.
roles: [sysadmin, operator]
apps: []
order: 60
---
Kiểm tra nhanh mỗi ngày hoặc sau mỗi lần cập nhật.

## Các bước
1. Đăng nhập `/platform`, mở **Cấu hình hệ thống**. Các dòng **Đạt**, **Thiếu**, **Cảnh báo**. Mục tiêu: không còn **Thiếu**. Bấm **Kiểm lại** sau khi sửa và khởi động lại.
2. Kiểm tra cổng: `curl -I https://ten-mien-cua-ban.vn/` trả 200. Ngay trên máy chủ, `curl http://127.0.0.1:3000/` trả trang.
3. Đọc nhật ký: Linux `journalctl -u bonedoc -n 100`; Windows `C:\bonedoc\bonedoc.log`.
4. Kiểm tra ổ chứa `DATA_DIR` và ổ sao lưu còn trống.
5. Kiểm tra bản sao lưu mới nhất **không quá một ngày**.
6. SMS và email: mục **Gửi SMS** và **Gửi email** có nút gửi thử. Xem [SMS và email](/huong-dan/quan-tri-he-thong/sms-va-email).

## Lưu ý
- Trang Cấu hình hệ thống chỉ cho biết có hay không, không hiện giá trị bí mật.
- Phát hiện lỗi: xem [Xử lý sự cố](/huong-dan/van-hanh/xu-ly-su-co).
