---
title: Phòng khám: tạo phòng khám mới và tìm phòng khám
description: Admin hệ thống xem danh sách phòng khám, tìm theo mã hoặc tên, tạo phòng khám mới và chuyển mật khẩu tạm cho chủ phòng khám.
roles: [sysadmin]
apps: [platform]
order: 10
---
Mục **Phòng khám** là trang đầu của cổng `/platform`. Mỗi dòng là một phòng khám với gói, trạng thái, số tài khoản, khu vực, đối tác và ngày hết hạn.

## Tìm và xem
1. Gõ vào ô **Tìm mã, tên, tài khoản chủ** để lọc.
2. Nhãn cảnh báo trên dòng: **Chưa 2FA**, **Chưa có chủ**, **Hết hạn**. Số tài khoản, khu vực, đối tác hiện kèm giới hạn của gói.
3. Bấm **Chi tiết** để mở trang một phòng khám. Xem [Chi tiết một phòng khám](/huong-dan/quan-tri-he-thong/chi-tiet-phong-kham).

## Tạo phòng khám mới
1. Bấm **Tạo phòng khám**.
2. Nhập **Mã phòng khám** (3-12 ký tự, chữ in hoa hoặc số, ví dụ `PK001`), **Tên phòng khám**, chọn gói, **Tên đăng nhập của chủ**, **Họ tên chủ**.
3. Nhập thêm **Email liên hệ**, **Điện thoại**, **Mã số thuế**, **Địa chỉ** nếu có.
4. Bấm **Tạo phòng khám mới**. Màn hình hiện **Mật khẩu tạm** của chủ.
5. Chuyển mật khẩu tạm và mã phòng khám cho chủ qua kênh an toàn. Chủ phải đổi mật khẩu khi đăng nhập lần đầu rồi làm theo trang **Thiết lập phòng khám**.

## Lưu ý
- **Mật khẩu tạm chỉ hiện một lần**, hệ thống không lưu bản rõ. Mất thì dùng chức năng khôi phục chủ ở trang chi tiết.
- Phòng khám dùng thử nên tạo từ [Đăng ký dùng thử](/huong-dan/quan-tri-he-thong/dang-ky-dung-thu).
- Trang chi tiết cho biết chủ đã chấp nhận thỏa thuận xử lý dữ liệu (DPA) chưa. Chưa chấp nhận thì chưa nên nhập dữ liệu người bệnh.
