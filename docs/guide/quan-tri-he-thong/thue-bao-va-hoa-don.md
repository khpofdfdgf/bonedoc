---
title: Thuê bao và hóa đơn: thu tiền, duyệt yêu cầu, cấu hình
description: Xem và lọc hóa đơn thuê bao, ghi thu tay, hủy hóa đơn, duyệt yêu cầu của chủ, lập hóa đơn SMS, xem nhắc thanh toán và chỉnh cấu hình thuê bao.
roles: [sysadmin]
apps: [platform]
order: 20
---
Mục **Thuê bao & hóa đơn** có 5 thẻ: **Hóa đơn**, **Yêu cầu của chủ**, **Hóa đơn SMS**, **Nhắc thanh toán**, **Cấu hình**.

## Hóa đơn
1. Lọc theo **Trạng thái** (**Tất cả**, **Chưa thu**, **Quá hạn**, **Đã thu**, **Đã hủy**) và **Phòng khám**. Bấm **Xuất CSV** để lấy danh sách.
2. Bấm **Xem** để mở hóa đơn: số, kỳ, **Thuế GTGT**, **Tổng thanh toán** và mã VietQR (chế độ thử, chưa nối ngân hàng).
3. Khi nhận được tiền chuyển khoản: bấm **Đánh dấu đã thu (thu tay)**, nhập **Mã giao dịch / chứng từ đã đối chiếu (bắt buộc)** và **Ghi chú**.
4. Hóa đơn lập nhầm: bấm **Hủy hóa đơn** và nhập **Lý do hủy hóa đơn (bắt buộc)**.

## Yêu cầu của chủ
Chủ phòng khám gửi yêu cầu đổi gói hoặc mua thêm. Mỗi yêu cầu có trạng thái **Chờ xử lý**, **Đã duyệt**, **Từ chối**. Bấm **Duyệt, lập hóa đơn** hoặc từ chối (nhập **Lý do từ chối**).

## Hóa đơn SMS
Số đoạn tin đã gửi hoặc đã nhận (không tính mô phỏng, tin lỗi) nhân đơn giá. Chọn tháng, bấm **Lập hóa đơn SMS tháng ...**. Tháng chưa kết thúc chỉ xem trước. Phòng khám chưa có đơn giá hiện **Chưa đặt đơn giá**.

## Nhắc thanh toán
Hệ thống nhắc trước hạn 7, 3, 1 ngày. Chế độ thử: nội dung chỉ ghi vào bảng này, chưa gửi email, SMS hay Zalo thật (cần đăng ký nhà cung cấp).

## Cấu hình
- Thuế GTGT: phí phần mềm, dòng dịch vụ, thuế suất theo ngày, **Ngày hết giảm thuế**, **Ghi chú thuế**.
- Giá mua thêm: khu vực, gói tài khoản nhân viên, gói tài khoản đối tác, **Đơn giá một đoạn SMS**.
- Thời hạn: **Hạn thanh toán sau khi lập**, **Lập hóa đơn gia hạn trước**, **Ân hạn**, **Chuyển chỉ đọc sau**, **Báo trước khi chỉ đọc**, **Cửa sổ xuất dữ liệu khi chấm dứt**.
- Tài khoản nhận tiền: **BIN ngân hàng nhận (6 số)**, **Số tài khoản nhận**, **Tên tài khoản nhận**.
- Bấm **Lưu cấu hình**. Khối **Tác vụ hằng ngày** tự chạy mỗi ngày (lập hóa đơn gia hạn, nhắc thanh toán, chuyển trạng thái dùng thử → ân hạn → hạn chế → chỉ đọc); bấm **Chạy ngay** để chạy tay.

## Lưu ý
- Thuế suất và nội dung hóa đơn cần kế toán xác nhận. Hóa đơn điện tử có giá trị pháp lý cần đăng ký nhà cung cấp riêng; mục này chưa thay thế việc đó.
- Chỉnh giá chỉ áp dụng cho hóa đơn lập sau.
- Ghi thu tay và hủy hóa đơn được ghi vào [Nhật ký nền tảng](/huong-dan/quan-tri-he-thong/nhat-ky-nen-tang).
- Phòng khám quá hạn bị chuyển chỉ đọc, nhưng xuất dữ liệu luôn được phép.
