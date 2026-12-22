---
title: Tra cứu bệnh án và truy cập khẩn cấp
description: Tìm bệnh nhân, xem bệnh án cũ, lọc theo ICD-10, xem báo cáo tái khám đúng hẹn; truy cập khẩn cấp và cách quản lý xem xét.
roles: [manager, doctor, nurse]
menus: [clin_records, clin_breakglass]
order: 20
---
Bài này gồm menu **Tra cứu bệnh án** (bác sĩ, điều dưỡng) và **Truy cập khẩn cấp** (quản lý xem xét các lượt khẩn cấp).

## Các bước

### Tra cứu bệnh án
1. Mở menu **Tra cứu bệnh án**, thẻ **Tra cứu**.
2. Gõ họ tên, mã bệnh nhân hoặc số điện thoại (ít nhất 2 ký tự), bấm **Tìm**.
3. Bấm **Xem hồ sơ**. Màn hình hiện dị ứng, tiền sử và danh sách bệnh án.
4. Lọc bằng **Mã ICD-10** (ví dụ I10), **Từ**, **Đến**, bấm **Lọc**. Mỗi bệnh án có lý do khám, đơn thuốc, CLS và nút **In bệnh án**.
5. Bấm **Quay lại danh sách** để về.
6. Thẻ **Tái khám đúng hẹn**: chọn **Từ**, **Đến**, bấm **Xem báo cáo** để xem lượt có hẹn, đúng hẹn, trễ, bỏ hẹn theo từng bệnh (ICD-10).

### Khi không có quyền xem hồ sơ
1. Nếu bệnh nhân thuộc khu vực khác hoặc bạn không thuộc nhóm được xem, màn hình hiện **Truy cập khẩn cấp**.
2. Nhập **Lý do truy cập khẩn cấp** (tối thiểu 15 ký tự), bấm **Xác nhận truy cập khẩn cấp**. Quyền có thời hạn, máy báo giờ hết hạn (giờ UTC).

### Quản lý xem xét (Truy cập khẩn cấp)
1. Mở menu **Truy cập khẩn cấp**. Xem số **Lượt truy cập khẩn cấp** và **Chờ xem xét**.
2. Tích **Chỉ hiện lượt chưa xem xét** để lọc.
3. Mỗi dòng có Lúc, Người truy cập, Bệnh nhân, Lý do, Hết hạn. Chọn **Kết quả xem xét** (**Hợp lý** hoặc **Vi phạm**), điền **Nhận xét**, bấm **Lưu**.

## Lưu ý
- Chỉ dùng truy cập khẩn cấp khi thật sự cần cứu người bệnh. Mọi lượt được ghi nhật ký mức cao và quản lý xem lại; lạm dụng có thể bị xử lý theo quy chế.
- Quyền khẩn cấp cần được cấp cho tài khoản (`clinical.break_glass`).
- Đừng chép bệnh án ra tin nhắn cá nhân hay tệp ngoài hệ thống.
- Điền nhận xét rõ ràng trước khi bấm **Lưu**; đây là hồ sơ kiểm tra việc truy cập dữ liệu sức khỏe.
