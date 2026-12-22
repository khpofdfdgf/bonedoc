---
title: Thuê bao, hóa đơn và thanh toán của phòng khám
description: Xem gói, mức dùng, trả hóa đơn thuê bao, yêu cầu nâng gói, chấp nhận DPA, xuất dữ liệu và cấp quyền hỗ trợ.
roles: [owner]
menus: [sub_billing]
order: 80
---
Menu **Thuê bao & thanh toán** cho chủ phòng khám quản lý gói dùng phần mềm.

## Xem gói và trả hóa đơn
1. Mở menu **Thuê bao & thanh toán**. Đầu trang là **Gói hiện tại**, **Trạng thái**, ngày hết kỳ và **Chu kỳ**.
2. Thẻ **Giới hạn và mức dùng** cho biết số tài khoản nhân viên, khu vực, tài khoản đối tác đang dùng so với giới hạn. Nhãn **Sắp đủ** hoặc **Đã đủ** là lúc cần nâng gói.
3. Ở thẻ **Hóa đơn thuê bao**, bấm **Thanh toán** ở hóa đơn chưa trả để xem số tài khoản, nội dung chuyển khoản và mã QR.
4. Chuyển khoản đúng **Số tiền** và **Nội dung**. Nền tảng đối chiếu rồi ghi nhận thanh toán.

## Yêu cầu nâng gói
1. Mục **Yêu cầu nâng gói / mua thêm**: chọn **Gói muốn dùng**, **Chu kỳ**, hoặc nhập số khu vực, tài khoản, đối tác muốn mua thêm.
2. Bấm **Gửi yêu cầu**. Nền tảng xem xét, lập hóa đơn và áp dụng sau khi bạn thanh toán.

## Việc khác
- **Thỏa thuận xử lý dữ liệu (DPA):** tích **Tôi đại diện phòng khám đồng ý thỏa thuận này** rồi bấm **Chấp nhận**. Cần chấp nhận trước khi nhập dữ liệu người bệnh.
- **Xuất dữ liệu và chấm dứt hợp đồng:** bấm **Tạo bản kê và mã băm**, rồi **Tải dữ liệu (JSON)**. Khi chấm dứt, nhập **Phương án lưu trữ bệnh án sau khi chấm dứt** và bấm **Xác nhận đã nhận**.
- **Quyền hỗ trợ cho quản trị hệ thống:** nhập **Số giờ (1-8)** và **Lý do**, bấm **Cấp quyền**. Nhân viên nền tảng chỉ xem cấu hình, không xem bệnh án. Bấm **Thu hồi** để dừng sớm.

## Lưu ý
- Quá hạn thanh toán: trước hết là **Ân hạn**, sau đó **Hạn chế** (khóa báo cáo và phần tạo mới của CRM, đối tác, API), rồi **Chỉ đọc**. Khám, kê đơn, phát thuốc và thu tiền vẫn dùng được ở giai đoạn hạn chế. Dữ liệu y tế không bị xóa vì nợ phí.
- Mã QR hiện ở chế độ thử, chưa nối ngân hàng thật. **Cần đăng ký nhà cung cấp** (ngân hàng, cổng thanh toán) để nhận tiền tự động.
- Việc chấm dứt hợp đồng làm xóa dữ liệu sau thời hạn ghi trên trang. Tải và kiểm tra dữ liệu trước.
