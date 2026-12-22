---
title: Báo cáo kho và nhật ký thao tác
description: Xem báo cáo gộp theo chi nhánh, giá trị tồn, thuốc bán chạy và tồn chậm, báo cáo đối tác và nhật ký thao tác kho thuốc.
roles: [manager, pharmacist, accountant]
menus: [ph_reports]
order: 80
---
Menu **Báo cáo kho & nhật ký** có nhiều thẻ. Thẻ nào hiện tùy vai trò của bạn.

## Các bước
1. Mở menu **Báo cáo kho & nhật ký**. Chọn **Từ**, **Đến** nếu có.
2. Chọn thẻ:
   - **Báo cáo gộp** (quản lý, kế toán): số liệu theo chi nhánh trong phạm vi của bạn, dòng **Tổng** ở cuối. Bấm **Xuất Excel (CSV)** để tải `bao-cao-gop.csv`.
   - **Giá trị tồn**: **Tổng giá trị tồn** theo chi nhánh.
   - **Bán chạy & tồn chậm**: bảng **Bán chạy** và **Tồn chậm (có tồn, không xuất trong kỳ)**.
   - **Đối tác** (quản lý, kế toán): **Chuyển tuyến**, **Xét nghiệm gửi ngoài**, **Doanh thu bảo hiểm đã thanh toán**.
   - **Nhật ký thao tác** (người có quyền xem nhật ký): điền **Đối tượng** (ví dụ ph_batch), **Mã người dùng**, **Từ**, **Đến**, bấm **Tra cứu**.

## Lưu ý
- Nhật ký chỉ thêm, không sửa hoặc xóa được qua giao diện.
- Thuốc tồn chậm là gợi ý để xem lại việc nhập hàng, không phải lệnh hủy.
- Nhật ký chứa tên người thao tác: chỉ dùng để kiểm tra, không chia sẻ ngoài phòng khám.
- Báo cáo nhập - xuất - tồn từng thuốc nằm ở thẻ **Báo cáo & thẻ kho** của [Kho thuốc](/huong-dan/nha-thuoc/kho-thuoc).
