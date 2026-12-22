---
title: Làm việc khi mất mạng trên app nhân viên
description: Việc nào app lưu trên máy và tự gửi khi có mạng (hộp thư đi), việc nào cần mạng, và cách xử lý khi có việc không gửi được.
roles: [owner, admin, manager, doctor, nurse, technician, receptionist, pharmacist, cashier, accountant, hr, shipper, partner]
apps: []
order: 30
---
Khi sóng yếu, app không bỏ mất công việc của bạn. Một số việc được xếp hàng trên máy (hộp thư đi) và tự gửi lại khi có mạng. Việc còn lại cần mạng mới làm được.

## Dải báo ở đầu app
| Dải báo | Ý nghĩa |
|---|---|
| **Đang mất mạng.** | Máy không có mạng. Chỉ một số việc được lưu để gửi sau. |
| **Còn N việc chờ gửi** | Có N việc đang nằm trên máy. Có mạng, bấm **Gửi lại** để gửi ngay (app cũng tự gửi). |
| **Đăng nhập lại để gửi N việc chờ** | Phiên đã hết hạn. Đăng nhập lại đúng tài khoản đã làm việc đó thì việc mới được gửi. |
| **N việc không gửi được** | Máy chủ từ chối việc đó. Bấm vào dải, đọc lý do, bấm **Bỏ** nếu không cần nữa rồi nhập lại trên màn hình tương ứng. |

Không thấy dải nào nghĩa là có mạng và không còn việc chờ. Số việc chờ cũng hiện ở tab **Tôi**, mục **Việc chờ gửi (mất mạng)**; bấm vào để gửi lại.

## Việc được xếp hàng khi mất mạng
Khi lưu thành công trên máy, app báo "Đã lưu trên máy, sẽ gửi khi có mạng".
- **Điều dưỡng:** lưu sinh hiệu.
- **Bác sĩ:** xác nhận **Đã biết** kết quả nguy kịch.
- **Kỹ thuật viên:** lưu kết quả xét nghiệm đã nhập.
- **Đọc phim:** lưu nháp báo cáo chẩn đoán hình ảnh.
- **Giao hàng:** báo giao không thành công.
- **Đối tác Ca chụp:** ảnh ca chụp giữ trên máy (đã mã hóa) và tự tải lên khi có mạng. Xem [Tải ảnh ca chụp khi mất mạng](/huong-dan/doi-tac/cdha-tai-anh-mat-mang).

## Việc cần có mạng
App báo "Cần có mạng" và không lưu gì cho các việc sau:
- Check-in, đăng ký khám, cấp số (**Tiếp tân**).
- Mở lượt khám lần đầu để đo sinh hiệu, ghi dị ứng (**Điều dưỡng**), ghi kết quả thủ thuật.
- Lấy mẫu, duyệt trả kết quả, sửa kết quả đã duyệt (**Kỹ thuật viên**).
- Ký báo cáo (**Đọc phim**); nháp vẫn lưu được trên máy.
- Quyết định việc chờ duyệt (**Quản lý**).
- Nhận hàng, giao thành công, gửi lại mã nhận hàng (**Giao hàng**).
- Phát thuốc, đóng gói đơn giao (**Dược sĩ**).

## Lưu ý
- Việc chờ chỉ gửi khi đúng người đã làm việc đó đăng nhập. Không đăng nhập bằng tài khoản khác để gửi.
- Việc chờ quá hạn bị loại: nháp đọc phim sau 8 giờ, việc khác sau 24 giờ. Mở lại trong ngày để gửi.
- **Đăng xuất khi còn việc chưa gửi sẽ xóa chúng.** App luôn hỏi lại trước khi xóa.
- Dữ liệu chờ gửi được mã hóa trên máy. Trên máy dùng chung vẫn nên gửi hết rồi mới đăng xuất.
- Nếu nhập sai khi mất mạng, bạn chỉ phát hiện lúc gửi: máy chủ báo lỗi ở dải **việc không gửi được**.
