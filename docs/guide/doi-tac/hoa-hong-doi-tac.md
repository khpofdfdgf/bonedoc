---
title: Hoa hồng đối tác: quy tắc và bảng đối soát
description: Đặt quy tắc hoa hồng theo hợp đồng, lập bảng đối soát theo kỳ, chốt, ghi thanh toán và xuất CSV.
roles: [manager, accountant]
menus: [ph_commission]
order: 40
---
Menu **Hoa hồng đối tác** tính tiền phòng khám trả đối tác (hoặc đối tác trả phòng khám) theo hợp đồng.

## Đặt quy tắc
1. Mở menu **Hoa hồng đối tác**, phần **Thêm quy tắc hoa hồng**.
2. Chọn **Hợp đồng** đang hiệu lực, **Loại dịch vụ** (mọi loại, xét nghiệm, chuyển tuyến, bảo hiểm), **Cách tính** (**Phần trăm**, **Cố định/giao dịch** hoặc **Bậc doanh số**).
3. Nhập **Giá trị**. Với bậc doanh số, nhập bậc dạng JSON, ví dụ `[{"from":0,"rate":5}]`.
4. Chọn **Chiều thu**: **Phòng khám trả đối tác** hoặc **Đối tác trả phòng khám**.
5. Bấm **Thêm quy tắc**. Bấm **Ngừng áp dụng** để tắt quy tắc cũ.
6. Hợp đồng không có quy tắc thì dùng tỷ lệ hoa hồng ghi trên hợp đồng.

## Lập bảng đối soát
1. Phần **Lập bảng đối soát**: chọn **Đối tác**, **Từ ngày**, **Đến ngày**, bấm **Lập bảng**.
2. Ở thẻ **Bảng đối soát**, bấm biểu tượng mắt để xem từng giao dịch. **Xuất Excel (CSV)** để lưu.
3. Bấm **Đối tác xác nhận** và ghi tên người đại diện đối tác, rồi **Chốt**.
4. Sau khi chuyển tiền, bấm **Đã thanh toán**.

## Lưu ý
- Bảng nháp hủy được bằng **Hủy nháp**. Bảng đã chốt và đã thanh toán không đổi được.
- Hai ô đầu trang cho biết tổng **Phải trả đối tác** và **Phải thu từ đối tác**.
- Sửa tỷ lệ trong hợp đồng ở [Danh bạ đối tác](/huong-dan/doi-tac/danh-ba-doi-tac).
- Chi tiết về trả hoa hồng cho đối tác chuyển người bệnh có thể chịu quy định pháp luật. Hỏi luật sư trước khi áp dụng.
