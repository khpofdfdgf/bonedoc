---
title: Cấu hình chung của phòng khám
description: Nhập thông tin phòng khám, giờ mở cửa, mẫu in và các cài đặt khác; ô nào sai sẽ báo lỗi ngay dưới ô đó.
roles: [owner]
menus: [adm_settings]
apps: []
order: 20
---
Trang **Cấu hình** (chỉ chủ phòng khám) gom các cài đặt chung. Mỗi ô đúng kiểu dữ liệu: email, số điện thoại, địa chỉ web, số, giờ, danh sách chọn, đoạn văn dài.

## Các bước
1. Mở menu **Cấu hình**, thẻ **Cấu hình chung**.
2. Điền các ô theo nhóm: Thông tin phòng khám, Định dạng, Kế toán, Mẫu in, Cảnh báo và sao lưu, Kho thuốc.
3. Bấm **Lưu cấu hình**. Nếu có ô sai, phần mềm không lưu gì và báo lỗi ngay dưới ô sai (ví dụ "Email không đúng"). Sửa rồi lưu lại.
4. Muốn một chi nhánh khác giá trị chung, mở thẻ **Theo chi nhánh và mẫu in**, đổi ô cần khác rồi bấm **Lưu ghi đè**. Xóa trắng ô để quay về giá trị chung.

## Tên email gửi khách
Ngay dưới thẻ **Cấu hình chung** là thẻ **Tên email gửi khách**.

- Thư của phòng khám gửi từ địa chỉ chung của hệ thống. Chỉ phần tên trước địa chỉ là của phòng khám.
- **Tên người gửi**: để trống thì dùng tên phòng khám. Gõ tên khác nếu muốn, ví dụ `Nha khoa Ánh Dương`.
- **Email nhận thư trả lời**: không bắt buộc. Điền để thư người nhận bấm trả lời về email này.
- Dòng **Người nhận sẽ thấy** là bản xem trước. Bấm **Lưu tên email** là áp dụng cho các thư sau.

## Quy tắc từng kiểu ô
| Kiểu | Cách nhập |
|---|---|
| Điện thoại | `0912345678` hoặc số bàn có mã vùng `02838123456`; có thể có dấu cách, dấu chấm hoặc `+84` |
| Email | `ten@phongkham.vn` |
| Địa chỉ web | Bắt đầu bằng `https://` |
| Giờ | Dạng `07:30`; giờ đóng cửa phải sau giờ mở cửa |
| Số ngày, số giờ | Số nguyên trong khoảng ghi dưới ô |

> **Lưu ý:** Mọi thay đổi được ghi nhật ký (giá trị trước và sau). Đầu và chân trang mẫu in dùng được các thẻ như `{clinic_name}` và `{date}`.
