---
title: Zalo OA và chatbot đặt lịch
description: Thử chatbot, trả lời người dùng cần nhân viên, cấu hình Zalo OA và quản lý mẫu tin ZBS.
roles: [manager, receptionist]
menus: [zalo_bot]
order: 50
---
Menu **Zalo OA & chatbot** có bốn tab: **Thử chatbot**, **Hội thoại**, **Cấu hình**, **Mẫu tin**.

> **Cần đăng ký nhà cung cấp:** chế độ gửi tin thật cần Zalo OA, token và mẫu tin được Zalo duyệt. Mặc định chạy **Mô phỏng (chỉ lưu tin)**.

## Thử chatbot
1. Tab **Thử chatbot**, gõ tin như người dùng Zalo, bấm **Gửi**. Các phím tắt: Đặt lịch, Xem/hủy lịch, Số thứ tự, Giờ & địa chỉ, Gặp nhân viên, Về menu.
2. Bấm **Bắt đầu lại** để thử từ đầu. Đặt lịch ở đây tạo lịch hẹn thật, chờ xác nhận.

## Trả lời người dùng
1. Tab **Hội thoại**, chọn **Chờ nhân viên** ở ô lọc để thấy người cần trả lời.
2. Chọn một người dùng, gõ nội dung, bấm **Trả lời**. Không ghi chẩn đoán, kết quả hay tên thuốc.
3. Xong việc, bấm **Đóng yêu cầu**. Chatbot trả lời lại người này.

## Cấu hình (quản lý)
1. Tab **Cấu hình**, xem trạng thái **Bí mật webhook**, **Mã ứng dụng**, **Token gửi tin**. Bí mật và token đặt trong biến môi trường của máy chủ, không nhập ở đây.
2. Nhập **Tên Zalo OA**, **Mã OA (OA ID)**, **Chế độ gửi tin**, **Lời chào**, **Giờ làm việc**, **Địa chỉ**.
3. Tích **Bật chatbot** và **Cho đặt lịch qua Zalo** khi sẵn sàng. Bấm **Lưu cấu hình**.

## Mẫu tin
Tab **Mẫu tin**: bấm **Thêm mẫu** hoặc **Sửa**, nhập **Mã mẫu Zalo**, nội dung `{{ten_tham_so}}`, tích **Zalo đã duyệt mẫu** khi Zalo đã duyệt. Bấm **Gửi thử** để xem bản mô phỏng.

## Lưu ý
- Chỉ quản lý sửa được cấu hình và mẫu.
- Chatbot không nhận tin khi phòng khám tắt app bệnh nhân ([Cài đặt app](/huong-dan/cham-soc-khach-hang/cai-dat-app-benh-nhan)).
- Tin chăm sóc chỉ báo chung "mở app để xem", không có thông tin sức khỏe. Nhãn **Đã xác minh SĐT** cho biết người dùng đã xác minh số điện thoại với chatbot.
- Thời gian lưu hội thoại và các giới hạn đặt ở tham số pháp lý `zalo_bot`, chờ pháp chế duyệt.
