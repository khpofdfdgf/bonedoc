---
title: Nhập và xuất danh sách bệnh nhân
description: Nhập hồ sơ bệnh nhân từ tệp Excel hoặc CSV (có chế độ chỉ kiểm tra) và xuất danh sách có ghi nhật ký mục đích.
roles: [manager]
menus: [patients_import]
order: 80
---
Bài này giúp quản lý chuyển hồ sơ từ hệ thống cũ vào và xuất danh sách để chăm sóc khách hàng.

## Các bước

### Nhập hồ sơ
1. Mở menu **Nhập/xuất hồ sơ**, mục **Nhập hồ sơ bệnh nhân**.
2. Bấm **Tải mẫu Excel** và điền theo mẫu. Cột bắt buộc: Họ tên, Ngày sinh (dd/mm/yyyy, yyyy-mm-dd hoặc năm). Nên có: Giới tính, SĐT, Địa chỉ, Số giấy tờ.
3. Ở **Tệp .xlsx hoặc .csv**, chọn tệp (tối đa 8 MB).
4. Giữ tích **Chỉ kiểm tra, chưa ghi** cho lần đầu, bấm **Chạy**.
5. Xem **Tổng dòng**, **Hợp lệ**, **Trùng**, **Lỗi** và bảng lý do từng dòng. Bấm **Tải báo cáo dòng lỗi/trùng (CSV)** để xem đủ (màn hình chỉ hiện 50 dòng đầu).
6. Sửa tệp, rồi bỏ tích **Chỉ kiểm tra** và bấm **Chạy** để nhập thật. Kết quả hiện số **Đã tạo**.

### Xuất danh sách
1. Ở mục **Xuất danh sách bệnh nhân**, chọn **Mục đích**: Chăm sóc khách hàng (chỉ người đã đồng ý nhận tin) hoặc Khác (nội bộ).
2. Điền **Lý do / chương trình** (bắt buộc), tùy chọn **Giới tính**, **Tạo từ ngày**, **đến ngày**, chọn **Định dạng** (Excel hoặc CSV).
3. Bấm **Xuất**.

## Lưu ý
- Dòng trùng hồ sơ có sẵn được đánh dấu và **không ghi đè**.
- Hồ sơ nhập vào chưa có ghi nhận đồng ý xử lý dữ liệu cá nhân; cần ghi nhận khi người bệnh đến.
- Tệp xuất chỉ gồm mã, họ tên, ngày sinh, giới tính, SĐT, địa chỉ, không có số giấy tờ và dữ liệu sức khỏe. Mỗi lần xuất đều ghi nhật ký kèm lý do.
- Cần quyền riêng: nhập hồ sơ (`reception.import_patients`), xuất hồ sơ (`reception.export_patients`). Quản trị viên cấp quyền này.
- Tệp xuất chứa SĐT: lưu nơi an toàn, xóa khi dùng xong, và chỉ dùng đúng mục đích đã ghi.
