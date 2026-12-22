---
title: Kho thuốc: nhập kho, chuyển kho, kiểm kê, hủy thuốc
description: Xem tồn theo lô, nhập kho, xử lý cảnh báo cận date, chuyển kho giữa chi nhánh, kiểm kê, duyệt điều chỉnh, hủy thuốc và sổ thuốc kiểm soát đặc biệt.
roles: [manager, pharmacist, accountant]
menus: [ph_stock]
order: 20
---
Menu **Kho thuốc** có nhiều thẻ. Dược sĩ và quản lý thấy đủ; kế toán chỉ thấy **Tồn theo lô**, **Cảnh báo** và **Báo cáo & thẻ kho**.

## Các bước

### Tồn theo lô
1. Mở thẻ **Tồn theo lô**. Phía trên: **Mặt hàng có tồn**, **Giá trị tồn**, **Sắp hết hàng**, **Lô cận date**, **Lô hết hạn**.
2. Gõ tên thuốc hoặc số lô để lọc. Nhãn: **Còn hạn**, **Cận date: còn N ngày**, **Hết hạn - khóa**, **Biệt trữ**.
3. Bấm **Xuất CSV** để tải `ton-kho.csv`.
4. Biểu tượng khóa (**Khóa lô**) đưa lô vào biệt trữ (nhập lý do). Quản lý bấm **Mở khóa** khi lô dùng lại được.

### Nhập kho
1. Mở thẻ **Nhập kho**.
2. Chọn **Nhà cung cấp**, điền **Số hóa đơn**, **Ngày nhập**; có thể chọn **Theo đơn đặt hàng**.
3. Mỗi dòng: thuốc, **Đơn vị**, **Số lô**, **Ngày sản xuất**, **Hạn dùng**, số lượng, giá. Bấm **Thêm dòng** cho thuốc khác.
4. Bấm **Nhập kho**. Phiếu hiện ở **Phiếu nhập gần đây**.

### Cảnh báo
Thẻ **Cảnh báo** liệt kê thuốc sắp hết và lô cận date, hết hạn. Bấm **Gửi thông báo cho người phụ trách** để báo (mỗi ngày gửi một lần). Cảnh báo tự tắt khi tồn phục hồi.

### Chuyển kho
1. Thẻ **Chuyển kho**: chọn **Chi nhánh nhận**, **Lô chuyển**, **Số lượng**, bấm **Chuyển**.
2. Chi nhánh nhận bấm **Xác nhận nhận đủ**. Nếu thực nhận khác, phiếu thành **Chênh lệch chờ xử lý**; quản lý bấm **Xử lý chênh lệch**, nhập ghi chú rồi chọn **Trả hàng thiếu về kho gửi** hoặc **Ghi giảm (writeoff)**.

### Kiểm kê
1. Thẻ **Kiểm kê**: bấm **Tạo đợt kiểm kê (chốt tồn)**.
2. Mở đợt, nhập số đếm thực tế, bấm **Lưu số đếm**.
3. Quản lý bấm **Duyệt và điều chỉnh** để điều chỉnh tồn theo số đếm.

### Duyệt điều chỉnh
Thẻ **Duyệt điều chỉnh**: lập yêu cầu với **Lô**, **Chênh lệch (+ tăng, − giảm)**, **Lý do**, bấm **Gửi yêu cầu**. Quản lý khác người lập bấm **Duyệt** hoặc **Từ chối** (nhập lý do). Không tự duyệt yêu cầu của mình.

### Hủy thuốc
Thẻ **Hủy thuốc**: chọn lô, điền **Số lượng hủy**, **Lý do**, **Phương pháp**, **Hội đồng hủy** (mỗi dòng một người), **Người chứng kiến**, bấm **Lập phiếu**. Phiếu được duyệt mới trừ tồn.

### Sổ thuốc KSĐB và Báo cáo & thẻ kho
- **Sổ thuốc KSĐB**: sổ theo dõi thuốc gây nghiện, hướng thần, tiền chất. Chỉ xem.
- **Báo cáo & thẻ kho**: chọn **Từ ngày**, **Đến ngày** xem bảng **Nhập - xuất - tồn**, bấm **Xuất Excel (CSV)**; dược sĩ và quản lý xem thêm **Thẻ kho theo thuốc**. Báo cáo khác: [Báo cáo kho và nhật ký](/huong-dan/nha-thuoc/bao-cao-kho).

## Lưu ý
- Hàng đang vận chuyển không tính vào tồn của cả hai kho.
- Thuốc kiểm soát đặc biệt: biên bản hủy cần tối thiểu hai thành viên hội đồng và người chứng kiến. Sổ KSĐB chỉ ghi thêm, không sửa hoặc xóa.
- Điều chỉnh giảm, tăng vượt hạn mức hoặc thuốc KSĐB cần quản lý khác người lập duyệt.
- Hủy thuốc và duyệt điều chỉnh không hoàn tác; đối chiếu số lô trước khi bấm.
- Nhà cung cấp và đơn đặt hàng: [Nhà cung cấp](/huong-dan/nha-thuoc/nha-cung-cap).
