---
title: Tích hợp: thẻ BHYT, máy xét nghiệm, API và ngôn ngữ
description: Các tab của menu Tích hợp: kiểm tra thẻ BHYT, kết nối máy xét nghiệm, khóa API, webhook và từ điển giao diện.
roles: [owner]
menus: [adm_integrations]
order: 70
---
Menu **Tích hợp** dành cho chủ phòng khám. Có bốn tab: **Thẻ BHYT**, **Máy xét nghiệm**, **API và Webhook**, **Ngôn ngữ**.

> **Cần đăng ký nhà cung cấp:** kết nối thật với cổng bảo hiểm y tế hay máy xét nghiệm RS232/TCP, PACS/DICOM cần đăng ký với cơ quan hoặc nhà cung cấp. Khi chưa có, hệ thống chạy giả lập (mock) và không gửi ra ngoài.

## Thẻ BHYT
1. Tab **Thẻ BHYT**, thẻ **Kiểm tra thẻ BHYT**: nhập **Mã thẻ (15 ký tự)**, **Họ tên (đối chiếu)**, **Ngày sinh**, bấm **Kiểm tra**.
2. Thẻ **Hồ sơ giám định (bảng kê XML)**: nhập **Mã lượt khám (số)**, bấm **Dựng hồ sơ**; bấm **Gửi** hoặc **Gửi lại** cho hồ sơ bị từ chối.
3. Phần này chứa dữ liệu khám bệnh nên dành cho thu ngân, kế toán, quản lý, tiếp tân dùng tài khoản của họ. Quản trị không cấu hình phần này.

## Máy xét nghiệm
1. Tab **Máy xét nghiệm**, thẻ **Máy xét nghiệm**: nhập **Tên máy**, chọn **Giao thức** (HL7 v2 hoặc ASTM), bấm **Thêm máy**.
2. Sao chép **Khóa thiết bị mới** ngay: khóa chỉ hiện một lần.
3. Bấm **Kiểm tra kết nối** để biết máy có đang gửi dữ liệu.
4. Kết quả nhận từ máy luôn chờ kỹ thuật viên **Duyệt**.

## API và Webhook
1. Tab **API và Webhook**, thẻ **Khóa API**: nhập **Tên (đối tác)**, **Giới hạn/phút**, **Hết hạn**, chọn **Phạm vi quyền**, bấm **Tạo khóa**. Sao chép khóa ngay vì chỉ hiện một lần.
2. Bấm **Thu hồi** để hủy khóa, có hiệu lực ngay.
3. Webhook: nhập **URL nhận**, chọn **Sự kiện**, bấm **Thêm webhook**.
4. Cần gói thuê bao có tính năng API, nếu không trang báo "Gói thuê bao chưa có tính năng API".

## Ngôn ngữ
Chọn **Ngôn ngữ**, sửa cột **Bản dịch ghi đè** hoặc bấm **Nhập CSV** (cột `key,text`), rồi **Lưu thay đổi**. Hiện chỉ lưu từ điển, chưa đổi ngôn ngữ cho toàn giao diện.

## Lưu ý
- Khóa API và khóa thiết bị là bí mật. Không gửi qua email hay tin nhắn.
- Thu hồi ngay khóa nghi bị lộ.
