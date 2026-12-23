---
title: Khóa chủ và khóa sao lưu: giữ, đổi và mất khóa
description: Khóa chủ lấy từ đâu, vì sao mất khóa là mất dữ liệu, sự cố máy dừng khi khóa không khớp, và các điều cần biết khi đổi khóa.
roles: [sysadmin, operator]
apps: []
order: 50
---
Dữ liệu của mọi phòng khám được mã hóa. Khóa chủ (`CLINIC_KEY`) bọc khóa dữ liệu của từng phòng khám. **Mất khóa chủ là mất toàn bộ dữ liệu đã mã hóa, không ai khôi phục được.**

## Khóa chủ lấy từ đâu
Máy tìm theo thứ tự:
1. Biến môi trường `CLINIC_KEY`.
2. Tệp ghi ở `CLINIC_KEY_FILE`.
3. Tệp `~/.clinic/secret.key` của tài khoản chạy máy chủ (tự tạo lần đầu, chỉ khi chưa chạy thật).

Trang **Cấu hình hệ thống** cho biết nguồn nào đang dùng (không hiện giá trị) và cảnh báo khi khóa nằm ở thư mục nhà. Xem [Cấu hình hệ thống](/huong-dan/van-hanh/cau-hinh-he-thong).

## Giữ khóa an toàn
- Đặt khóa ở biến môi trường hoặc tệp ở nơi cố định, ngoài thư mục mã nguồn và dữ liệu.
- **Luôn có một bản ở nơi riêng** (két mật khẩu, USB cất tủ, máy khác). `CLINIC_KEY` và `CLINIC_BACKUP_KEY` là hai khóa khác nhau, giữ cả hai.
- Không chép khóa cùng chỗ với bản sao lưu.

## Sự cố: máy dừng vì khóa không khớp
Trường hợp từng xảy ra: thư mục `~/.clinic` bị chuyển vào Thùng rác, máy sau đó tự tạo khóa mới và không mở được dữ liệu cũ. Khi đó máy **dừng ngay lúc khởi động** và báo "Khóa chủ không khớp dữ liệu". Đây là cách máy tự bảo vệ dữ liệu.
1. **Không xóa gì.** Dữ liệu chưa bị đổi.
2. Có mã khôi phục: dừng máy chủ, chạy `node scripts/recover-key.js` trên máy chủ, nhập mã. Máy ghi lại đúng khóa cũ (tệp khóa sai được đổi tên, không xóa). Khởi động lại máy chủ. Lệnh cho bản cài sẵn: `docs/VAN_HANH.md` mục 4.
3. Không có mã: tìm lại tệp khóa cũ (Thùng rác, bản chép ở nơi riêng), đặt đúng `CLINIC_KEY` hoặc `CLINIC_KEY_FILE`, khởi động lại.
4. Không có cả hai thì dữ liệu đã mã hóa không mở lại được. Bản sao lưu cũng cần đúng khóa chủ này. Xem [Sao lưu và khôi phục](/huong-dan/van-hanh/sao-luu-va-khoi-phuc).

## Mã khôi phục khóa chủ
Tạo một lần ngay sau khi cài, để mất tệp khóa vẫn cấp lại được khóa:
1. Vào **Cấu hình hệ thống**, khung **Mã khôi phục khóa chủ**.
2. Nhập mật khẩu của bạn, bấm **Tạo mã khôi phục**.
3. Bấm **In mã** hoặc **Chép mã**, viết ra giấy. Mã chỉ hiện một lần.
4. Cất giấy ở nơi riêng (két, tủ khóa), không để cạnh máy chủ. Bấm **Tôi đã cất mã**.

Máy chủ chỉ giữ bản khóa đã mã hóa bằng mã này, không giữ mã. Ai có mã và thư mục dữ liệu thì mở được dữ liệu: giữ mã như giữ khóa. Bấm **Tạo mã mới** thì mã cũ hết dùng.

## Đổi khóa
- **Khóa chủ:** hiện **không có công cụ đổi khóa bằng một lệnh**. Nếu nghi khóa bị lộ: dừng dịch vụ, sao lưu thư mục dữ liệu, rồi liên hệ nhà phát triển để chạy quy trình bọc lại khóa. **Không tự sửa `platform.db`.**
- **Khóa sao lưu (`CLINIC_BACKUP_KEY`):** bản sao lưu cũ vẫn cần khóa cũ để giải mã. Giữ khóa cũ cùng nhãn ngày.
- **`SMS_DLR_VER`:** đổi để xoay địa chỉ nhận trạng thái tin SMS, rồi cập nhật địa chỉ mới ở nhà cung cấp SMS.

## Lưu ý
- Khóa là bí mật tuyệt đối. Không gửi qua chat hay email thường, không ghi vào nhật ký.
- Không dùng khóa mẫu `aaaa...` ngoài thử nghiệm.
