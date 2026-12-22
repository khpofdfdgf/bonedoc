---
title: Báo cáo theo lịch gửi qua email
description: Đặt lịch gửi báo cáo cho người phụ trách, nhận thư báo có báo cáo mới và mở báo cáo trong phần mềm trong vòng 30 ngày.
roles: [manager, admin, owner]
menus: [adm_reports]
apps: []
order: 41
---
Bài này giúp quản lý đặt lịch để báo cáo tự được tạo và báo cho người nhận bằng email.

## Đặt lịch gửi
1. Mở menu **Báo cáo quản trị**, thẻ **Báo cáo tùy biến**, tạo mẫu báo cáo cần gửi.
2. Mở thẻ **Lịch gửi** và tạo lịch: chọn mẫu, chu kỳ (ngày, tuần, tháng), giờ chạy và người nhận.
3. Lưu lịch.

Người nhận phải là tài khoản còn hoạt động và còn quyền xem loại báo cáo đó. Người không đủ điều kiện bị bỏ qua, lý do ghi trong lịch sử của lịch.

## Người nhận mở báo cáo
- Email có tên báo cáo và một đường dẫn mở phần mềm. Email **không kèm số liệu** hay tên bệnh nhân.
- Bấm đường dẫn, đăng nhập, phần mềm mở thẻ **Báo cáo đã tạo**.
- Bấm **Tải CSV** (hoặc **Tải HTML**) ở dòng báo cáo. Mỗi người chỉ mở được báo cáo của chính mình, theo phạm vi dữ liệu của mình.

Tệp được lưu trong phần mềm 30 ngày (mã hóa khi lưu), sau đó bị xóa. Cần số liệu cũ hơn thì chạy lại báo cáo từ thẻ **Báo cáo tùy biến**.

> **Lưu ý:** Nếu phòng khám chưa bật hệ thống email, báo cáo vẫn được tạo và xem được trong thẻ **Báo cáo đã tạo**, chỉ không có thư báo.

<!-- Đoạn thêm của Đợt 9b, nhóm PD (xuất PDF). -->
## Tải báo cáo dạng PDF
1. Mở thẻ **Báo cáo tùy biến**, ở dòng mẫu báo cáo bấm **Tải PDF** (cạnh nút **CSV**).
2. Ở menu **Báo cáo kho & nhật ký**, các thẻ **Báo cáo gộp**, **Giá trị tồn**, **Bán chạy & tồn chậm**, **Đối tác** cũng có nút **Tải PDF**. Chọn kỳ và bấm **Xem** trước khi tải.
3. Muốn lịch gửi tạo tệp PDF: ở thẻ **Lịch gửi**, ô **Định dạng** chọn **PDF (tối đa 5.000 dòng)**. Người nhận tải tệp ở thẻ **Báo cáo đã tạo** bằng nút **Tải PDF**.

Tệp PDF ghi tên phòng khám, tên báo cáo, bộ lọc, người xuất, giờ xuất (giờ Việt Nam) và số trang. Số tiền viết kiểu Việt Nam (1.234.567).

## Lưu ý về PDF
- PDF có cùng số liệu với CSV: cùng quyền, cùng phạm vi khu vực của người tải. Mỗi lần tải được ghi nhật ký.
- Mỗi tệp PDF tối đa 5.000 dòng. Báo cáo lớn hơn sẽ báo lỗi; khi đó chọn kỳ ngắn hơn hoặc bấm **CSV**.
- Tệp PDF tải về có thể chứa dữ liệu cá nhân. Không gửi tệp qua kênh không an toàn, xóa khi không còn cần.
