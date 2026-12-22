---
title: Tạo và sửa mẫu bệnh án chuyên khoa
description: Tạo mẫu bệnh án có các trường riêng cho từng chuyên khoa, sửa mẫu có sẵn và ẩn mẫu không dùng nữa.
roles: [manager, doctor]
menus: [clin_templates]
order: 40
---
Mẫu bệnh án là bộ ô nhập riêng cho từng chuyên khoa. Bác sĩ chọn mẫu khi khám.

## Các bước
1. Mở menu **Mẫu bệnh án**. Bảng hiện Tên mẫu, Chuyên khoa, Số trường, Phiên bản, Trạng thái (Đang dùng hoặc Đã ẩn). Mẫu có nhãn **dựng sẵn** là mẫu của hệ thống.
2. Bấm **Tạo mẫu mới**, hoặc **Sửa** ở dòng có sẵn.
3. Điền **Tên mẫu** và **Chuyên khoa (mã ngắn)**.
4. Ở mục **Các trường**, bấm **Thêm trường** rồi điền:
   - **Mã trường**: chữ thường không dấu, số, gạch dưới (a-z, 0-9, _), bắt đầu bằng chữ.
   - **Nhãn hiển thị**: chữ bác sĩ nhìn thấy.
   - **Kiểu**: Chữ ngắn, Chữ dài, Số, Ngày hoặc Chọn một.
   - **Lựa chọn**: chỉ dùng với kiểu Chọn một, cách nhau bằng dấu phẩy.
5. Bấm **Lưu mẫu**. Máy báo "Đã lưu mẫu". Bấm **Hủy** để bỏ.
6. Muốn ngừng dùng một mẫu, bấm **Ẩn** và xác nhận.

## Lưu ý
- Hai mẫu có trường cùng mã dùng chung dữ liệu khi bác sĩ đổi mẫu, nên đặt mã trường nhất quán.
- Ẩn mẫu không ảnh hưởng bệnh án đã lưu.
- Mỗi lần sửa mẫu tăng số **Phiên bản**.
- Không đưa dữ liệu cá nhân vào tên mẫu hay nhãn trường.
- Cách bác sĩ dùng mẫu: [Khám bệnh](/huong-dan/kham-benh/phieu-kham-ke-don).
