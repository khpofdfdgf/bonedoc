---
title: Sổ cái, công nợ, kỳ kế toán, lãi lỗ và thuế
description: Ghi sổ tự động, lập bút toán thủ công, xem sổ cái và công nợ chi tiết, khóa kỳ kế toán, theo dõi ngân sách, tờ khai GTGT và thuế TNDN tạm tính.
roles: [manager, accountant]
menus: [fin_ledger]
order: 70
---
Menu **Sổ cái & thuế** dành cho kế toán và quản lý. Trang có 7 tab: **Bút toán**, **Sổ cái**, **Công nợ chi tiết**, **Bảng cân đối**, **Kỳ kế toán**, **Lãi lỗ & ngân sách**, **Thuế**. Số liệu tạm tính đều kèm ghi chú "tham khảo, kế toán xác nhận".

## Các bước

### Chọn kỳ và ghi sổ tự động
1. Mở menu **Sổ cái & thuế**.
2. Chọn **Từ ngày**, **Đến ngày**, **Khu vực**, **Chi nhánh**, bấm **Xem**.
3. Bấm **Ghi sổ tự động** để sinh bút toán từ phiếu thu, thanh toán, hóa đơn, sổ quỹ chưa lên sổ. Màn hình báo số bút toán đã ghi. Nếu có phiếu sổ quỹ chưa có tài khoản ánh xạ, màn hình báo số phiếu đó.

### Bút toán
1. Mở tab **Bút toán**. Gõ số bút toán, diễn giải hoặc chứng từ vào ô tìm, bấm **Tìm**.
2. Bấm **Chứng từ** ở một dòng để xem chứng từ gốc. Bấm **Mở tab chứng từ** để đến màn hình nguồn.
3. Bút toán thủ công: bấm **Lập bút toán thủ công**, chọn **Ngày**, nhập **Diễn giải / lý do**, nhập các dòng **Tài khoản**, **Nợ**, **Có**, **Đối tượng** (bấm **Thêm dòng** nếu cần), bấm **Ghi sổ**.
4. Sai bút toán thì bấm **Đảo** ở dòng đó, nhập lý do ít nhất 5 ký tự. Hệ thống tạo bút toán đảo, không xóa bút toán cũ.
5. **Xuất CSV** tải nhật ký chung.

### Sổ cái và công nợ chi tiết
1. Tab **Sổ cái**: nhập **Tài khoản**, bấm **Xem sổ cái**. Màn hình hiện **Dư đầu kỳ**, **Phát sinh Nợ**, **Phát sinh Có**, **Dư cuối kỳ**.
2. Tab **Công nợ chi tiết**: nhập tài khoản, tìm tên đối tượng, bấm **Xem**. Bấm **Chi tiết** để xem một đối tượng, **Tất cả đối tượng** để quay lại.
3. Tab **Bảng cân đối**: xem **Cân đối** là **Cân** hay **Lệch**. Có nút **Xuất CSV**.

### Khóa kỳ kế toán
1. Mở tab **Kỳ kế toán**. Kỳ chưa khóa có nhãn **Đang mở**.
2. Bấm **Khóa kỳ** ở kỳ đã qua hoặc kỳ hiện tại, rồi xác nhận **Khóa kỳ**.

### Lãi lỗ và ngân sách
1. Tab **Lãi lỗ & ngân sách**: chọn **So với kỳ trước** hoặc **So với cùng kỳ năm trước**, hoặc một trung tâm chi phí.
2. Xem **Doanh thu thuần**, **Giá vốn**, **Chi phí**, **Lợi nhuận** và bảng **Chi phí theo khoản mục**. Bấm **Phiếu chi** để xem phiếu của từng khoản.
3. Ở **Ngân sách tháng**: chọn tháng, nhập ngân sách từng danh mục, bấm **Lưu ngân sách tháng**. Trạng thái là **Trong mức**, **Sắp hết**, **Vượt** hoặc **Chưa đặt**.

### Thuế
Tab **Thuế** gồm:
- **Tờ khai GTGT tạm tính**: nhập **Kỳ tính thuế** (dạng YYYY-MM hoặc YYYY-Qn), bấm **Xem kỳ**.
- **Thuế TNDN tạm tính**.
- **Bảng kê hóa đơn đầu ra** và **Bảng kê hóa đơn đầu vào**. Thêm hóa đơn đầu vào bằng nút **Thêm hóa đơn đầu vào**.
- **Thuế suất GTGT theo dịch vụ**. Thêm bằng **Thêm thuế suất**. Khám chữa bệnh để **Không chịu thuế**.

Mỗi bảng có nút tải CSV.

## Lưu ý
- Cần vai trò kế toán hoặc quản lý.
- **Khóa kỳ không thể mở lại.** Kiểm tra bảng cân đối trước khi khóa.
- Sổ chỉ thêm, không sửa hay xóa. Sai sót xử lý bằng bút toán đảo. Sổ thuế suất cũng chỉ thêm.
- Số liệu thuế là tạm tính để tham khảo. Kế toán phải kiểm tra và tự kê khai với cơ quan thuế. Hóa đơn đầu ra lấy từ hóa đơn điện tử đang ở chế độ mô phỏng, xem [Hóa đơn điện tử](/huong-dan/tai-chinh/hoa-don-dien-tu).
- Bút toán có tên đối tượng (người bệnh, nhà cung cấp). Không chia sẻ ngoài bộ phận kế toán.
