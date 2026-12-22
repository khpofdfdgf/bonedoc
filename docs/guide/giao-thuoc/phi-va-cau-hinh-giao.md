---
title: Phí giao và cấu hình giao thuốc
description: Đặt bảng phí giao theo khu vực hoặc khoảng cách, số lần giao, mã nhận hàng, hạn lưu ảnh, hàng lạnh và đơn thuốc.
roles: [admin, manager]
menus: [dl_config]
order: 30
---
Menu **Phí và cấu hình giao** có hai phần: **Cấu hình** và **Bảng phí giao**.

## Chỉnh cấu hình
1. Mở menu **Phí và cấu hình giao**, thẻ **Cấu hình**.
2. Sửa các ô cần đổi, ví dụ:
   - **Số lần giao tối đa (kể cả lần đầu)**.
   - **Số lần nhập sai mã nhận hàng trước khi khóa** và **Số lần người giao được gửi lại mã**.
   - **Quá hạn sau (giờ kể từ lúc đóng gói)**.
   - **Miễn phí giao khi đơn từ (₫...)** và **Phí mặc định khi không có dòng khớp (₫)**.
   - **Lưu ảnh xác nhận (ngày, từ 30 đến 365)**.
   - **Hàng lạnh: thời gian vận chuyển tối đa (giờ, từ 1 đến 72; mặc định 4)**.
   - **Đơn thuốc: số ngày còn hiệu lực để giao** (chờ xác nhận pháp lý) và **Chỉ giao đơn thuốc đã được bác sĩ ký**.
3. Bấm **Lưu cấu hình**.

## Thêm dòng phí
1. Thẻ **Bảng phí giao**: chọn **Loại** (**Theo khu vực** hoặc **Theo khoảng cách**).
2. Theo khu vực: chọn **Khu vực**. Theo khoảng cách: nhập **Từ km** và **Đến km** (trống là không giới hạn).
3. Nhập **Phí (₫)** và **Ghi chú**, bấm **Thêm dòng phí**.
4. Bấm **Tắt** hoặc **Bật** ở cột trạng thái để ngừng hay dùng lại một dòng.

## Lưu ý
- Chưa có dòng phí thì đơn dùng phí mặc định.
- Phiếu giao (không kèm ảnh) được giữ theo số năm ghi trên trang. Ảnh có cờ giữ khiếu nại không tự xóa.
- Mã nhận hàng gửi thật cần cổng SMS của hệ thống (cần đăng ký nhà cung cấp SMS, do quản trị hệ thống cấu hình). Ở chế độ thử, thẻ **Tin nhắn thử (chưa gửi thật)** hiện mã để thử.
- Số ngày hiệu lực đơn thuốc đang chờ xác nhận pháp lý. Xem [đơn bị chặn](/huong-dan/giao-thuoc/dieu-phoi-don-bi-chan).
