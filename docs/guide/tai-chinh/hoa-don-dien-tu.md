---
title: Hóa đơn điện tử, hợp đồng công ty, bảo hiểm tư nhân
description: Xuất hóa đơn từ phiếu thu, thay thế, điều chỉnh, hủy; lập hợp đồng khám công ty và hợp đồng bảo hiểm tư nhân của bệnh nhân.
roles: [manager, cashier, accountant]
menus: [fin_invoices]
order: 40
---
Menu **Hóa đơn điện tử** có 3 tab: **Hóa đơn**, **Hợp đồng công ty**, **Bảo hiểm tư nhân**.

> **Hóa đơn điện tử hiện là mô phỏng (mock).** Hóa đơn chưa có giá trị pháp lý. Muốn phát hành thật, phòng khám cần đăng ký nhà cung cấp hóa đơn điện tử và làm việc với cơ quan thuế (cần đăng ký nhà cung cấp). Tệp XML chưa đối chiếu với mẫu của nhà cung cấp.

## Các bước

### Xuất hóa đơn
1. Mở menu **Hóa đơn điện tử**, tab **Hóa đơn**.
2. Trong khung **Phiếu thu chờ xuất hóa đơn**, bấm **Xuất hóa đơn** ở phiếu cần xuất.
3. Điền **Thông tin người mua**: tên (trống thì lấy tên bệnh nhân), **Đơn vị**, **Mã số thuế**, **Địa chỉ**, **Email**.
4. Bấm **Phát hành**. Màn hình báo số hóa đơn.

Chỉ phiếu đã thu đủ mới hiện ở đây. Chuyển khoản hoặc QR chưa được xác nhận thì chưa xuất được (xem [Sổ quỹ và ca](/huong-dan/tai-chinh/so-quy-va-ca)).

### Xem, tải, gửi lại
1. Trong **Danh sách hóa đơn**, bấm biểu tượng mắt để xem.
2. **Tải XML (mô phỏng)** lưu tệp XML.
3. Hóa đơn ở trạng thái **Chờ gửi lại** thì bấm **Gửi lại**, hoặc **Gửi lại hóa đơn lỗi** để gửi hết (kế toán, quản lý).

### Thay thế, điều chỉnh, hủy (kế toán, quản lý)
1. Mở hóa đơn **Đã phát hành**.
2. Bấm **Thay thế**, **Điều chỉnh** hoặc **Hủy**.
3. Nhập **Lý do** và **Nội dung biên bản thỏa thuận hai bên**. Điều chỉnh cần **Số tiền điều chỉnh (âm = giảm)**. Thay thế có thể đổi **Tên người mua mới**.
4. Bấm **Đồng ý**.

### Hợp đồng công ty
1. Mở tab **Hợp đồng công ty**.
2. Kế toán, quản lý điền khung **Hợp đồng khám sức khỏe mới**: **Mã hợp đồng**, **Công ty**, **Mã số thuế**, **Địa chỉ**, **Số người theo hợp đồng**, **Đơn giá/người (₫)**, **Hiệu lực từ**, **Đến**. Bấm **Tạo hợp đồng**.
3. Bấm **Chi tiết** ở một hợp đồng. Tìm bệnh nhân, chọn, bấm **Thêm vào danh sách**.
4. Kế toán, quản lý bấm **Bảng kê (CSV)** để tải bảng kê, hoặc **Xuất hóa đơn cho công ty** để xuất hóa đơn các khoản chưa xuất. **Đóng hợp đồng** để dừng; **Mở lại** để dùng tiếp.
5. Gắn lượt khám vào hợp đồng ở màn hình thu tiền (xem [Thu ngân và thu tiền](/huong-dan/tai-chinh/thu-ngan-thu-tien)). Công ty trả phần người bệnh trả.

### Bảo hiểm tư nhân của bệnh nhân
1. Mở tab **Bảo hiểm tư nhân**.
2. Tìm và chọn bệnh nhân.
3. Điền **Hãng bảo hiểm**, **Số hợp đồng/thẻ**, **Hạn mức (₫)**, **Đồng chi trả của người bệnh (0..1)**, **Hiệu lực từ**, **Đến**. Bấm **Thêm hợp đồng bảo hiểm**.
4. Kế toán, quản lý có nút **Bảng kê CSV** ở từng hợp đồng.

Hệ thống chưa kết nối cổng của hãng bảo hiểm. Nhập hồ sơ thủ công.

## Lưu ý
- Cần vai trò thu ngân, kế toán hoặc quản lý. Thay thế, điều chỉnh, hủy, tạo hợp đồng và tải bảng kê chỉ dành cho kế toán và quản lý.
- Hóa đơn đã phát hành không sửa trực tiếp. Thay thế, điều chỉnh, hủy đều cần lý do và biên bản, và không hoàn tác được.
- Hóa đơn có tên, mã số thuế, email người mua. Chỉ gửi đúng người nhận.
- Chữ ký số hóa đơn cần chứng thư số và nhà cung cấp (cần đăng ký nhà cung cấp).
