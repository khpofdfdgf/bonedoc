---
title: Phòng, thiết bị, kiosk lấy số và màn hình TV
description: Thêm phòng và thiết bị, lên lịch bảo trì, tạo kiosk tự lấy số, đổi mã kiosk và cấu hình màn hình TV theo khu vực.
roles: [manager]
menus: [queue_rooms, queue_kiosks]
order: 70
---
Bài này dành cho quản lý, gồm hai menu: **Phòng & thiết bị** và **Kiosk & màn hình TV**.

## Các bước

### Phòng và thiết bị
1. Mở menu **Phòng & thiết bị**.
2. Mục **Phòng**: điền **Mã phòng**, **Tên**, **Loại** (Khám tổng quát, Siêu âm, Xét nghiệm, Thủ thuật, Khác), **Sức chứa**, bấm **Thêm/cập nhật phòng**. Mỗi dòng có nút **Chuyển bảo trì** / **Hoạt động lại** và **Tắt** / **Bật**.
3. Mục **Thiết bị**: điền **Mã thiết bị**, **Tên**, **Loại** (ví dụ `ultrasound`), **Đặt ở phòng**, bấm **Thêm thiết bị**.
4. Mục **Lịch bảo trì**: chọn **Đối tượng** (Phòng hoặc Thiết bị), mã, **Từ**, **Đến**, **Loại** (Định kỳ hoặc Sửa chữa), **Lý do**, bấm **Lên lịch bảo trì**. Khi xong bấm **Hoàn tất**, hoặc biểu tượng **Huỷ lịch**.
5. Mục **Dịch vụ cần thiết bị riêng**: điền **Mã dịch vụ** (ID trong bảng giá) và **Loại thiết bị**, bấm **Gắn dịch vụ**.

### Kiosk và màn hình TV
1. Mở menu **Kiosk & màn hình TV**.
2. Mục **Kiosk tự lấy số**: gõ **Tên kiosk**, bấm **Thêm kiosk**. Máy hiện **Mã kiosk mới (chỉ hiện một lần)** cùng đường dẫn. Mở đường dẫn đó trên máy kiosk và chép mã lại ngay.
3. Mỗi kiosk có **Tắt** / **Bật**, **Đổi mã** và hiện tình trạng máy in (Bình thường, Hết giấy, Lỗi máy in).
4. Khi kiosk báo hết giấy, thẻ **Cảnh báo kiosk** hiện sự cố. Thay giấy rồi bấm **Đã xử lý**.
5. Mục **Màn hình TV theo khu vực**: điền **Mã bố cục**, **Tên**, chọn **Phòng** (giữ Ctrl để chọn nhiều), **Hiển thị** (Chỉ số thứ tự hoặc Tên viết tắt), **Chữ chạy**, **Video khi nhàn rỗi**, bấm **Lưu bố cục**. Bấm **Mở TV** để mở màn hình đó.

## Lưu ý
- Phòng tự được tạo khi đăng ký khám lần đầu; có thể thêm sẵn ở đây.
- Phòng đang bảo trì bị loại khỏi khung giờ trống. Lịch hẹn trùng khoảng bảo trì được liệt kê để bạn dời.
- **Đổi mã** làm kiosk hiện tại ngừng chạy cho đến khi nhập mã mới. Mã chỉ hiện một lần; mất mã thì đổi mã lại.
- Nên dùng **Chỉ số thứ tự** trên TV nơi công cộng để không lộ tên người bệnh.
- Dùng với [Hàng chờ](/huong-dan/tiep-don/hang-cho-goi-benh-nhan).
