---
title: Tạo và chạy chiến dịch tin nhắn
description: Tạo chiến dịch nhắc tái khám, sinh nhật hoặc khuyến mãi, xem trước người nhận, chạy và theo dõi hàng đợi tin.
roles: [manager, receptionist]
menus: [crm_campaigns]
order: 10
---
Menu **Chiến dịch** gồm bốn tab: **Chiến dịch**, **Khuyến mãi và voucher**, **Zalo và hộp thư**, **Đồng ý nhận tin**. Bài này nói về tab **Chiến dịch** và **Đồng ý nhận tin**.

> **Cần đăng ký nhà cung cấp:** tin SMS hoặc Zalo gửi thật cần đăng ký nhà cung cấp cổng SMS hoặc Zalo. Khi chưa có, trang báo "Cổng SMS đang ở chế độ thử (mô phỏng), tin chưa gửi thật".

## Tạo chiến dịch
1. Mở menu **Chiến dịch**, tab **Chiến dịch**, thẻ **Tạo chiến dịch**.
2. Nhập **Tên**, chọn **Loại**: **Nhắc tái khám (tin chăm sóc)**, **Sinh nhật (tiếp thị)** hoặc **Khuyến mãi (tiếp thị)**.
3. Chọn **Kênh**: **App người bệnh (miễn phí)**, **SMS**, **Zalo** hoặc **Email**. Có thể chọn **Kênh dự phòng**.
4. Với khuyến mãi, chọn **Nhóm khách**. Với sinh nhật, chọn **Ưu đãi kèm** và **Hạn mã ưu đãi (ngày)**.
5. Soạn **Nội dung**. Có thể dùng `{ten}`, `{ngay_kham}`, `{chi_nhanh}`, `{ma_uu_dai}`, `{han_dung}`.
6. Bấm **Tạo chiến dịch**.

## Chạy chiến dịch
1. Mở chiến dịch, bấm **Xem trước người nhận** để biết sẽ gửi cho ai và vì sao khách bị loại.
2. Bấm **Gửi thử 1 khách** để thử.
3. Bấm **Chạy chiến dịch**.
4. Chiến dịch quảng cáo có nhãn **Chờ xác nhận nội dung QC**: quản lý bấm **Xác nhận nội dung quảng cáo** trước khi chạy.
5. Ở thẻ **Hàng đợi tin nhắn**, bấm **Gửi các tin đến hạn** để gửi những tin đã đến giờ.

## Đồng ý nhận tin
Tab **Đồng ý nhận tin** cho biết số khách, số khách đồng ý tiếp thị, số khách trong danh sách không liên hệ (DNC), và lần thao tác gần nhất của từng khách.

## Lưu ý
- Tin tiếp thị chỉ gửi cho khách đã đồng ý, trong khung giờ cho phép (mặc định 07:00-22:00), tối đa 3 tin mỗi ngày mỗi khách, bỏ qua khách trong DNC. Tin tự gắn nhãn `[QC]` và cách từ chối nhận tin.
- Nội dung quảng cáo không được chứa từ cấm như "khỏi 100%" hay "tốt nhất".
- SMS nhắc tái khám dùng mẫu cố định. Nội dung bạn soạn chỉ dùng cho Zalo và email, và không chứa từ quảng cáo như khuyến mãi, giảm giá, voucher.
- Tin ngoài app (SMS, Zalo, email) không ghi chẩn đoán, kết quả hay tên thuốc.
- Ghi nhận đồng ý ở [Khách hàng](/huong-dan/cham-soc-khach-hang/khach-hang-va-nhom-khach).
