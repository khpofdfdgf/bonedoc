---
title: Khảo sát mức hài lòng sau khám
description: Gửi phiếu khảo sát cho người bệnh qua app hoặc tin nhắn, người bệnh trả lời bằng liên kết dùng một lần và xem kết quả theo bác sĩ, chi nhánh.
roles: [manager, receptionist]
menus: [crm_feedback]
apps: []
order: 30
---
Bài này giúp gửi phiếu khảo sát sau khám và hiểu người bệnh nhận phiếu như thế nào.

## Gửi phiếu
1. Mở menu **Phản hồi**.
2. Chọn lượt khám đã kết thúc rồi gửi khảo sát (hoặc dùng chức năng gửi tự động cho các lượt khám vừa xong).
3. Kênh mặc định theo cài đặt thông báo của phòng khám: người dùng app nhận trong app trước, người chưa có app nhận tin nhắn SMS mẫu "mời đánh giá". Có thể đổi kênh trong **Cài đặt kênh thông báo** ở mục Tiếp đón.

Người đã từ chối nhận tin hoặc nằm trong danh sách không liên hệ sẽ không nhận phiếu. Khách đang có khiếu nại chưa xử lý cũng không nhận, trừ khi quản lý cho phép.

## Người bệnh trả lời
- Liên kết có dạng `/khao-sat/<mã phòng khám>/<mã phiếu>`, mở được trên điện thoại, **không cần đăng nhập**.
- Mỗi phiếu chỉ trả lời **một lần** và hết hạn sau 14 ngày. Mở lại sau khi đã trả lời, hệ thống báo phiếu đã được trả lời.
- Trang phiếu không hiện tên hay số điện thoại người bệnh, và máy tìm kiếm không lập chỉ mục trang này.
- Ý kiến viết tay được mã hóa khi lưu. Trang nhắc người điền không ghi tên, số điện thoại hay thông tin bệnh.

## Xem kết quả
Điểm từ 0 đến 6 ở câu giới thiệu tạo nhiệm vụ gọi lại cho quản lý. Báo cáo NPS và hài lòng theo bác sĩ, chi nhánh nằm ở thẻ tổng hợp của trang **Phản hồi**.

> **Lưu ý:** SMS chỉ gửi được khi phòng khám đã khai địa chỉ công khai (cài đặt `reception.public_url` hoặc biến `PUBLIC_URL`), vì liên kết phải đầy đủ.
