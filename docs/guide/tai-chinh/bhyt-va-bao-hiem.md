---
title: Hồ sơ BHYT, bảo hiểm tư nhân và khoản phải thu
description: Lập lô hồ sơ BHYT, kiểm tra XML, ghi kết quả giám định, xử lý xuất toán, theo dõi công nợ bảo hiểm tư nhân và khoản phải thu.
roles: [manager, accountant]
menus: [fin_claims]
order: 60
---
Menu **BHYT & bảo hiểm** dành cho kế toán và quản lý. Trang có 3 tab: **Hồ sơ BHYT**, **Bảo hiểm tư nhân**, **Khoản phải thu**. Phần trên cùng có bộ lọc **Tất cả khu vực** và **Tất cả chi nhánh**.

> **Cổng giám định BHXH hiện là mô phỏng.** Nút **Gửi (mô phỏng)** không gửi hồ sơ thật. Để gửi thật cần đăng ký nhà cung cấp cổng giám định và chữ ký số (cần đăng ký nhà cung cấp). Đọc ghi chú màu vàng trong từng lô.

## Các bước

### Lập lô hồ sơ BHYT
1. Mở menu **BHYT & bảo hiểm**, tab **Hồ sơ BHYT**.
2. Trong khung **Lập lô hồ sơ đề nghị thanh toán BHYT**, chọn **Từ ngày**, **Đến ngày**. Ô **Mã cơ sở KCB (5 số, bỏ trống = theo cấu hình)** để trống nếu đã cấu hình.
3. Bấm **Lập lô**. Hồ sơ lỗi không vào lô; danh sách lỗi hiện ngay dưới. Sửa dữ liệu rồi lập lại.
4. Bấm **Mở** ở một lô trong bảng **Các lô hồ sơ**.

### Kiểm tra và gửi lô
1. Trong lô nháp, bấm **Kiểm tra cấu trúc XML**. Kết quả là **Cấu trúc đạt** hoặc còn bao nhiêu lỗi chặn.
2. Tải **XML1.xml**, **XML2.xml**, **XML3.xml** hoặc **Đối chiếu CSV** để kiểm tra.
3. Khi trạng thái là **Đã kiểm tra**, bấm **Gửi (mô phỏng)**.
4. Muốn bỏ lô chưa gửi, bấm **Hủy lô** và nhập lý do ít nhất 5 ký tự.

### Ghi kết quả giám định và xử lý xuất toán
1. Khi lô **Đã gửi**, nhập **Được duyệt** cho từng hồ sơ và **Lý do xuất toán** nếu có.
2. Bấm **Ghi kết quả giám định**.
3. Với khoản bị xuất toán, ở cột **Xử lý xuất toán** chọn một cách:
   - **Điều chỉnh giảm thu (cần duyệt)**: cần mã phê duyệt loại "adjust" do quản lý duyệt, số tiền không nhỏ hơn khoản xuất toán.
   - **Chuyển người bệnh**.
   - **Giữ phải thu BHXH**.
4. Nhập lý do ít nhất 5 ký tự.

Khung **Tổng hợp theo kỳ (báo cáo)** ở danh sách lô có nút tải CSV.

### Bảo hiểm tư nhân (công nợ theo hãng)
1. Mở tab **Bảo hiểm tư nhân**. Hệ thống tự đồng bộ hồ sơ từ phiếu thu.
2. Khung **Nhắc hạn thanh toán** liệt kê khoản quá hạn. **Tuổi nợ theo hãng** có nút tải CSV.
3. Ở **Hồ sơ bảo hiểm tư nhân**: bấm **Gửi hồ sơ**; khi hãng trả lời bấm **Duyệt** (nhập số tiền được duyệt, để trống nếu duyệt đủ) hoặc **Từ chối** (nhập lý do). Hồ sơ bị từ chối có nút **Chuyển người bệnh**.
4. Khi hãng chuyển tiền: ở **Ghi nhận thanh toán theo lô**, chọn **Hãng**, nhập **Tổng lô (₫)**, **Mã tham chiếu**, **Ngày nhận**, nhập **Phân bổ (₫)** cho từng hồ sơ sao cho tổng bằng tổng lô, bấm **Ghi nhận**.

### Khoản phải thu
1. Mở tab **Khoản phải thu**: danh sách khoản phải thu từ BHXH, hãng bảo hiểm, người bệnh.
2. Bấm **Thu tiền** ở dòng còn nợ, nhập số tiền (không vượt số còn nợ). Hệ thống ghi vào sổ quỹ tiền gửi.

## Lưu ý
- Cần vai trò kế toán hoặc quản lý.
- Xuất toán, hủy lô, điều chỉnh giảm thu và chuyển người bệnh không hoàn tác được. Kiểm tra số liệu trước.
- Hồ sơ có họ tên, mã thẻ BHYT, chẩn đoán của người bệnh. Chỉ tải và chia sẻ cho đúng cơ quan, không đăng lên kênh chung.
- Cần xem khoản bảo hiểm của nhà thuốc: [Bảo hiểm của nhà thuốc](/huong-dan/tai-chinh/bao-hiem-tinh-phan). Xuất PDF hồ sơ bảo hiểm: [Bảo hiểm PDF](/huong-dan/tai-chinh/bao-hiem-pdf).
