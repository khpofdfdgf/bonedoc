---
title: Bảo hiểm: tính phần bảo hiểm chi trả và hồ sơ thanh toán
description: Tách phần bảo hiểm chi trả và phần bệnh nhân tự trả theo hợp đồng, lập hồ sơ thanh toán theo kỳ và thêm gói bảo hiểm.
roles: [manager, cashier, accountant]
menus: [ph_insurance]
order: 90
---
Menu **Bảo hiểm** (nhóm nhà thuốc) giúp tính phần công ty bảo hiểm trả và phần bệnh nhân tự trả. Thu ngân chỉ dùng tab **Tính bảo hiểm**. Kế toán và quản lý có thêm tab **Hồ sơ thanh toán** và **Gói bảo hiểm**.

## Các bước

### Tính bảo hiểm
1. Mở menu **Bảo hiểm**, tab **Tính bảo hiểm**.
2. Nhập **Mã lượt khám (visit_id)** và **Mã hợp đồng bảo hiểm của bệnh nhân**.
3. Bấm **Tính**. Màn hình hiện tên gói và tỷ lệ **BH chi trả**, từng khoản với cột **Chi phí**, **BH chi trả**, **Bệnh nhân trả**, và dòng **Tổng**. Khoản ngoài danh mục có nhãn **Ngoài danh mục**. Dòng cuối cho biết hạn mức, số đã dùng, và có chạm hạn mức hay không.
4. Bấm **Ghi nhận vào hồ sơ bảo hiểm** để lưu.

### Lập hồ sơ thanh toán theo kỳ (kế toán, quản lý)
1. Mở tab **Hồ sơ thanh toán**. Xem hai số **Phải thu bảo hiểm** và **Chưa vào hồ sơ**.
2. Trong khung **Lập hồ sơ theo kỳ**, chọn **Công ty bảo hiểm**, **Từ ngày**, **Đến ngày**, bấm **Lập hồ sơ**.
3. Trong bảng **Hồ sơ**, dùng các nút theo trạng thái:
   - Nháp: **Gửi**.
   - Đã gửi: **Được duyệt** hoặc **Từ chối** (nhập lý do).
   - Đã duyệt: **Đã thanh toán**.
   - Bị từ chối: **Gửi lại**.
4. Bấm biểu tượng tải (**Xuất Excel (CSV)**) để lấy bảng kê.

### Thêm gói bảo hiểm (kế toán, quản lý)
1. Mở tab **Gói bảo hiểm**.
2. Chọn **Công ty bảo hiểm**, nhập **Tên gói**, **Bảo hiểm chi trả (%)**, **Hạn mức (₫, 0 = không giới hạn)**, **Nhóm dịch vụ được chi trả** (cách nhau dấu phẩy, dấu * là tất cả).
3. Bấm **Thêm**. Gói hiện trong bảng **Gói bảo hiểm** với **BH trả %** và **Đồng chi trả %**.

## Lưu ý
- Cần vai trò thu ngân, kế toán hoặc quản lý. Hai tab **Hồ sơ thanh toán** và **Gói bảo hiểm** chỉ dành cho kế toán và quản lý.
- Kết quả tính chỉ là phần chia tiền. Chưa có kết nối tự động với công ty bảo hiểm, hồ sơ được gửi và duyệt thủ công trên màn hình.
- Hồ sơ đã gửi, duyệt hoặc đã thanh toán không hoàn tác được. Kiểm tra số tiền trước khi bấm.
- Hồ sơ có thông tin bệnh nhân. Không gửi bảng kê CSV qua kênh không an toàn.
- Hồ sơ BHYT và bảo hiểm tư nhân ở phần tài chính xem [Hồ sơ BHYT, bảo hiểm tư nhân](/huong-dan/tai-chinh/bhyt-va-bao-hiem). Bản PDF xem [Bảo hiểm PDF](/huong-dan/tai-chinh/bao-hiem-pdf).
