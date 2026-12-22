---
title: Xét nghiệm gửi ngoài: lấy mẫu, gửi, nhập kết quả
description: Lấy mẫu gửi phòng xét nghiệm đối tác, theo dõi mẫu quá hạn, nhập kết quả và đối chiếu chi phí với đối tác.
roles: [manager, doctor, nurse, technician, accountant]
menus: [ph_lab]
order: 50
---
Menu **Xét nghiệm gửi ngoài** dùng khi mẫu được gửi sang phòng xét nghiệm đối tác. Thẻ hiển thị tùy vai trò: bác sĩ, điều dưỡng, kỹ thuật viên thấy **Phiếu gửi mẫu** và **Lấy mẫu mới**; kế toán thấy **Danh mục xét nghiệm** và **Đối chiếu chi phí**; quản lý thấy cả bốn.

## Các bước

### Lấy mẫu mới
1. Mở thẻ **Lấy mẫu mới**.
2. Điền **Mã bệnh nhân**, chọn **Phòng xét nghiệm**, ghi **Tình trạng mẫu** (mặc định "Đạt"), chọn các **Xét nghiệm** (giữ Ctrl để chọn nhiều).
3. Tích **Bệnh nhân đồng ý gửi mẫu và dữ liệu cho phòng xét nghiệm**.
4. Bấm **Tạo phiếu**.

### Theo dõi phiếu
1. Mở thẻ **Phiếu gửi mẫu**. Bảng có Mã mẫu, Bệnh nhân, Phòng XN, Lấy mẫu, Hẹn trả, Trạng thái (Đã lấy mẫu, Đã gửi, Đã có kết quả, Đã hủy).
2. Phiếu **Đã lấy mẫu**: bấm **Gửi mẫu** khi đã giao.
3. Phiếu **Đã gửi**: bấm **Nhập kết quả** (bác sĩ, kỹ thuật viên, quản lý), nhập kết quả, có thể đính PDF sau.
4. Bấm **Hủy** và nhập lý do nếu không gửi nữa.
5. Khung **Mẫu quá thời gian trả kết quả** liệt kê mẫu trễ hẹn để gọi nhắc đối tác.

### Danh mục và đối chiếu (kế toán, quản lý)
1. Thẻ **Danh mục xét nghiệm**: điền phòng xét nghiệm, **Mã**, **Tên**, **Giá gốc phải trả (₫)**, **Giá bán (₫)**, **Cam kết trả kết quả (giờ)**, bấm **Thêm**.
2. Thẻ **Đối chiếu chi phí**: chọn **Từ ngày**, **Đến ngày**, bấm **Đối chiếu** để so với chi phí đối tác tính.

## Lưu ý
- Không có đồng ý của người bệnh thì không tạo được phiếu; đây là điều kiện chia sẻ dữ liệu sức khỏe ra ngoài.
- Hủy phiếu cần lý do và không hoàn tác.
- Phòng xét nghiệm phải được khai là đối tác loại xét nghiệm trước (menu **Đối tác**).
- Xét nghiệm tại phòng khám: [Xét nghiệm và CĐHA](/huong-dan/can-lam-sang/xet-nghiem-va-cdha-ky-thuat-vien).
