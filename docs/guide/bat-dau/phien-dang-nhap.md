---
title: Phiên đăng nhập, cảnh báo và đăng nhập bằng mã QR
description: Xem tài khoản đang đăng nhập ở đâu, đăng xuất thiết bị lạ, nhận cảnh báo thiết bị mới và đăng nhập máy tính bằng mã QR từ điện thoại.
roles: [owner, admin, manager, doctor, nurse, technician, receptionist, pharmacist, cashier, accountant, hr, shipper]
order: 35
---
Mỗi lần đăng nhập tạo một **phiên**. Mục **Phiên đăng nhập** cho bạn thấy các phiên đang mở và tắt được phiên lạ.

## Xem và đăng xuất phiên
1. Trên máy tính, bấm biểu tượng quả địa cầu ở thanh trên (**Phiên đăng nhập**). Trên điện thoại: **Tôi > Phiên đăng nhập**.
2. Mỗi dòng cho biết thiết bị (ví dụ "Chrome trên Windows", "App Android"), mạng đã che bớt (ví dụ 113.161.*.*), giờ đăng nhập và lần hoạt động gần nhất. Dòng của máy bạn đang dùng có nhãn **Thiết bị này**.
3. Bấm **Đăng xuất phiên này** để tắt một thiết bị, hoặc **Đăng xuất mọi thiết bị khác** để chỉ giữ lại máy đang dùng.

Phiên tự hết sau 8 giờ, hoặc sau 30 phút không thao tác. Thấy thiết bị lạ: đăng xuất nó rồi [đổi mật khẩu](/huong-dan/bat-dau/mat-khau-va-2fa).

## Cảnh báo đăng nhập từ thiết bị mới
Khi tài khoản đăng nhập từ một thiết bị mà 90 ngày qua chưa thấy, phần mềm báo ngay:
- Trong phần mềm: thanh trên hiện số cảnh báo, kèm dòng nhắc ở đầu trang. Điện thoại nhận thêm thông báo đẩy nếu đã bật.
- Qua email, nếu tài khoản có email và hệ thống đã cấu hình gửi email. Thư nêu giờ, thiết bị, mạng đã che bớt và đường dẫn tới **Phiên đăng nhập**.

Nếu không phải bạn, đổi mật khẩu ngay. Lần đăng nhập đầu tiên của một tài khoản không báo. Chủ phòng khám tắt được cảnh báo ở **Quản trị > An ninh > Đăng nhập: cảnh báo và mã QR** (mặc định bật). Lỗi khi báo không bao giờ làm hỏng việc đăng nhập.

## Đăng nhập máy tính bằng mã QR
Dùng khi không muốn gõ mật khẩu trên máy tính lạ, và điện thoại đã đăng nhập app nhân viên (/m/).
1. Trên máy tính, ở trang đăng nhập nhập **Mã phòng khám**, rồi bấm **Đăng nhập bằng mã QR từ điện thoại**. Màn hình hiện mã QR, sống 60 giây.
2. Trên điện thoại: **Tôi > Quét mã đăng nhập máy tính**, quét mã.
3. Điện thoại hiện tên thiết bị và mạng của máy tính đó. Chỉ bấm **Xác nhận đăng nhập** khi chính bạn đang mở trang đó. Không phải bạn thì bấm **Không phải tôi**.
4. Máy tính tự vào phần mềm sau vài giây, bằng tài khoản của điện thoại.

Mã chỉ dùng được một lần, chỉ trên đúng trình duyệt vừa xin mã, và chỉ trong đúng phòng khám. Tài khoản bị khóa hoặc hết hạn thì máy tính không vào được. Lần đăng nhập này ghi vào nhật ký và tính là thiết bị mới nếu máy tính lạ. Tài khoản đối tác không dùng được cách này. Chủ phòng khám tắt được tính năng ở cùng mục cài đặt trên.

## Dành cho quản trị
- **Quản trị > Tài khoản** hiện số phiên đang mở của từng người và nút **Đăng xuất mọi thiết bị** (khi nghi lộ mật khẩu, mất máy, nhân viên nghỉ việc). Thao tác ghi vào nhật ký.
- Quản trị nền tảng có mục **Phiên đăng nhập** ở **Tài khoản & 2FA**. Tài khoản **Toàn quyền** đăng xuất mọi thiết bị của quản trị khác ở **Tài khoản quản trị** (cần nhập mật khẩu của mình).