---
title: Bảng giá dịch vụ, gói khám và voucher
description: Thêm và sửa dịch vụ, nhập giá hàng loạt, lập bảng giá theo đối tượng, bán gói khám và xem báo cáo giảm giá.
roles: [manager, cashier, accountant]
menus: [fin_services]
order: 10
---
Menu **Bảng giá dịch vụ** là nơi giữ giá mọi dịch vụ của phòng khám. Thu ngân dùng giá này khi thu tiền. Kế toán và quản lý được sửa; thu ngân chỉ xem và bán gói.

Trang có 4 tab: **Dịch vụ**, **Bảng giá theo đối tượng**, **Gói khám**, **Voucher**.

## Các bước

### Thêm hoặc sửa dịch vụ (kế toán, quản lý)
1. Mở menu **Bảng giá dịch vụ**, tab **Dịch vụ**.
2. Gõ mã hoặc tên vào ô **Tìm mã/tên dịch vụ** để tìm dịch vụ có sẵn.
3. Bấm **Thêm dịch vụ**. Muốn sửa thì bấm biểu tượng bút ở dòng dịch vụ.
4. Điền **Mã**, **Tên**, **Nhóm** (Khám, Xét nghiệm, Chẩn đoán hình ảnh, Thủ thuật, Gói), **Giá (₫)**.
5. Nếu dịch vụ có bảo hiểm y tế, điền thêm **Giá BHYT (₫)** và **Mã BHYT**.
6. Ô **VAT (0..1, trống = không chịu thuế)**: để trống với khám chữa bệnh. Nhập 0,1 cho thuế 10%.
7. Bấm **Lưu**. Màn hình báo **Đã lưu**.

Dịch vụ không còn dùng thì bấm **Ngưng** ở cuối dòng. Muốn thấy các dịch vụ này, tích **Hiện dịch vụ ngưng áp dụng**; bấm **Áp dụng lại** để dùng tiếp. Bấm biểu tượng đồng hồ (**Lịch sử giá**) để xem giá cũ, giá mới, người sửa.

### Nhập giá hàng loạt
1. Ở tab **Dịch vụ**, bấm **Nhập hàng loạt**.
2. Dán dữ liệu từ Excel hoặc chọn tệp CSV/TSV. Mỗi dòng gồm: mã; tên; nhóm; giá; giá BHYT; mã BHYT.
3. Bấm **Nhập**. Màn hình hiện số dòng **Thêm mới**, **Cập nhật**, **Lỗi**. Dòng lỗi được báo riêng, dòng đúng vẫn được nhập. Tối đa 2000 dòng.

### Bảng giá theo đối tượng
1. Mở tab **Bảng giá theo đối tượng**.
2. Trong khung **Thêm bảng giá**, điền **Mã**, **Tên**, chọn **Đối tượng** (Tự nguyện, BHYT, BH tư nhân, Người nước ngoài, VIP), chọn **Hiệu lực từ** và **Đến** nếu cần.
3. Bấm **Thêm**. Bảng giá hiện trong khung **Bảng giá hiện có**.

Chưa có bảng giá theo đối tượng thì hệ thống dùng giá chung của dịch vụ.

### Gói khám
1. Mở tab **Gói khám**.
2. **Bán gói**: trong khung **Bán gói cho bệnh nhân**, tìm bệnh nhân, chọn bệnh nhân, chọn gói, chọn phương thức (**Tiền mặt**, **Thẻ (POS)**, hoặc **Chuyển khoản** nếu bạn là kế toán, quản lý), rồi bấm **Bán gói**. Màn hình báo số phiếu thu và hạn dùng. Có mã giảm giá thì nhập vào ô **Mã giảm giá**: màn hình hiện giá gói, số giảm và số thu. Có khuyến mãi tự động thì bấm **Áp dụng**.
3. **Tạo gói mới** (kế toán, quản lý): điền **Mã**, **Tên**, **Giá bán (₫)**, **Hiệu lực (ngày)**, nhập số lượt cho từng dịch vụ trong gói, bấm **Tạo gói**.
4. **Ngừng bán** hoặc **Bán lại** một gói ở bảng **Danh sách gói**.
5. Khi bệnh nhân dùng gói, thu ngân bấm **Trừ gói** ở dòng dịch vụ trong màn hình thu tiền. Xem [Thu ngân và thu tiền](/huong-dan/tai-chinh/thu-ngan-thu-tien).

Quản lý có nút **Hoàn gói** cho gói còn hạn: nhập lý do ít nhất 5 ký tự.

### Voucher
- Voucher mới được tạo ở trang **Khuyến mãi** của CRM. Tab **Voucher** chỉ liệt kê **Mã cũ** (kế toán, quản lý có nút **Ngừng** hoặc **Bật lại**).
- Kế toán, quản lý chọn **Từ ngày**, **Đến ngày**, bấm **Xem** ở khung **Báo cáo giảm giá** để biết tổng giảm theo lý do và người áp dụng.

## Lưu ý
- Cần vai trò kế toán hoặc quản lý để thêm, sửa, ngưng dịch vụ, nhập hàng loạt, tạo gói và xem báo cáo giảm giá. Thu ngân chỉ xem và bán gói.
- Mỗi lần đổi giá được ghi vào **Lịch sử giá**. Giá mới chỉ áp dụng cho lần thu sau.
- Hoàn gói không hoàn tác được. Kiểm tra kỹ trước khi xác nhận.
- Chọn bệnh nhân khi bán gói là xử lý dữ liệu cá nhân. Chỉ làm khi bệnh nhân đã đồng ý mua.
