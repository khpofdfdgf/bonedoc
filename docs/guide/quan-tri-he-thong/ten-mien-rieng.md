---
title: Tên miền riêng cho trang web phòng khám
description: Gắn tên miền của phòng khám (vd. phongkhamabc.vn) vào trang web của phòng khám, xác minh bằng DNS, HTTPS tự động.
roles: [sysadmin]
apps: [platform]
order: 55
---
Trang web của phòng khám (trang chủ, dịch vụ, bác sĩ, tin, liên hệ) mở ở tên miền của phòng khám thay vì `/pk/<MÃ>`. Đặt lịch, dữ liệu, SMS, email vẫn chạy trên máy chủ Bonedoc. App người bệnh vẫn ở tên miền chính, để một tài khoản dùng được cho mọi phòng khám.

## Một lần trên máy chủ
1. Đặt `PUBLIC_URL` (vd. `https://bonedoc.vn`) trong tệp môi trường.
2. Dùng Caddy theo mẫu `deploy/Caddyfile`: khối `on_demand_tls` và khối `https://` ở cuối. Caddy chỉ xin chứng chỉ cho tên miền Bonedoc đã xác minh.

## Mỗi phòng khám
1. Mở **Phòng khám**, bấm vào phòng khám, tới khung **Tên miền riêng**.
2. Nhập tên miền (vd. `phongkhamabc.vn`), bấm **Thêm tên miền**.
3. Gửi bảng bản ghi DNS cho phòng khám. Họ thêm ở nơi mua tên miền:

| Loại | Tên | Giá trị |
|---|---|---|
| TXT | `_bonedoc.phongkhamabc.vn` | `bonedoc-verify=...` (mã trong bảng) |
| CNAME | `www.phongkhamabc.vn` | địa chỉ máy chủ Bonedoc |
| A | `phongkhamabc.vn` | IP máy chủ Bonedoc |

4. Chờ DNS cập nhật (thường vài phút, có khi vài giờ), bấm **Kiểm tra**. Thấy **Đã xác minh** là xong.
5. Mở `https://phongkhamabc.vn`. Lần đầu mất vài giây để Caddy lấy chứng chỉ.

## Sau khi xác minh
- `www.phongkhamabc.vn` tự chuyển về `phongkhamabc.vn`.
- Địa chỉ cũ `/pk/<MÃ>/...` chuyển hẳn (301) sang tên miền mới: Google dồn thứ hạng về tên miền của phòng khám.
- `https://phongkhamabc.vn/dat-lich` mở trang đặt lịch. `/quan-ly` để nhân viên đăng nhập.
- `robots.txt` và `sitemap.xml` riêng cho tên miền. Khai `https://phongkhamabc.vn/sitemap.xml` ở Google Search Console (mã xác minh nhập ở thẻ SEO và tìm kiếm của trang web phòng khám).
- Cổng `/platform` không mở ở tên miền riêng.

## Gỡ
Bấm **Gỡ** ở dòng tên miền. Trang web quay về `/pk/<MÃ>`. Nhắc phòng khám xóa bản ghi DNS trỏ về máy chủ.

## Lưu ý
- Tên miền có dấu tiếng Việt: nhập dạng `xn--...` (punycode).
- Mỗi phòng khám tối đa 5 tên miền. Một tên miền chỉ gắn với một phòng khám.
- Phòng khám tạm khóa hoặc đã đóng: tên miền riêng không mở trang.
