---
title: Danh mục thuốc và vật tư
description: Tìm, thêm, nhập hàng loạt từ CSV, đổi giá bán và ngừng sử dụng thuốc hoặc vật tư trong danh mục.
roles: [manager, doctor, pharmacist]
menus: [ph_drugs]
order: 10
---
Menu **Danh mục thuốc** là danh sách thuốc và vật tư dùng để kê đơn, bán và quản lý kho. Quản lý và dược sĩ sửa được; bác sĩ chỉ xem.

## Các bước

### Tìm thuốc
1. Mở menu **Danh mục thuốc**.
2. Gõ tên, hoạt chất, mã hoặc mã vạch vào ô **Tìm thuốc**, chọn **Nhóm kiểm soát** (Thường, Kháng sinh, Gây nghiện, Hướng thần, Tiền chất), bấm **Tìm**.
3. Nhãn **Sắp hết** hiện khi tồn thấp hơn mức tối thiểu.

### Thêm thuốc hoặc vật tư
1. Bấm **Thêm thuốc / vật tư**.
2. Chọn **Loại**: Thuốc hoặc Vật tư y tế. Vật tư chọn thêm **Phạm vi vật tư**: Bán cho bệnh nhân, hoặc Dùng nội bộ (không hiện ở kê đơn và bán).
3. Điền **Tên thương mại**, **Hoạt chất** (bắt buộc với thuốc), **Hàm lượng**, **Dạng bào chế**, **Đường dùng**, **Đơn vị cơ bản** (viên, ống, chai...), **Nhà sản xuất**, **Số đăng ký**, **Mã vạch**, **Nhóm kiểm soát**, **Giá bán (₫)**, **Điều kiện bảo quản**, **NCC mặc định**.
4. Bấm **Lưu**.

### Nhập từ CSV
1. Bấm **Nhập từ CSV**, bấm **Tải tệp mẫu** (`mau-nhap-thuoc.csv`).
2. Điền mẫu, lưu dạng CSV UTF-8 (Excel: Lưu thành CSV UTF-8). Cột bắt buộc: `name`, `unit`; thuốc cần thêm `active_ingredient`.
3. Chọn tệp, bấm **Nhập**. Máy báo "Đã tạo x/y"; dòng lỗi được liệt kê, dòng hợp lệ vẫn được tạo.

### Đổi giá, ngừng dùng
- Biểu tượng bút (**Giá, đơn vị, thông tin**) mở thẻ chi tiết với mục **Đổi giá bán**. Có thể đặt giá có hiệu lực từ ngày sau; máy báo "Đã lên lịch đổi giá".
- Biểu tượng **Ngừng sử dụng** ẩn thuốc khỏi kê đơn và bán; bấm **Dùng lại** để khôi phục.

## Lưu ý
- Đặt giá thấp hơn giá vốn cần quản lý xác nhận.
- Thuốc ngừng sử dụng đang có trong đơn phải được bác sĩ thay thế.
- Chọn đúng **Nhóm kiểm soát**: thuốc gây nghiện, hướng thần, tiền chất bị ràng buộc riêng về phát, hủy và sổ theo dõi ([Kho thuốc](/huong-dan/nha-thuoc/kho-thuoc)).
- Tồn kho từng lô: [Kho thuốc](/huong-dan/nha-thuoc/kho-thuoc).
