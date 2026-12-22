---
title: Xử lý sự cố thường gặp trên máy chủ
description: Bảng dấu hiệu, nguyên nhân và cách xử lý: máy dừng vì khóa không khớp, thiếu khóa sao lưu, bị khóa đăng nhập hàng loạt, không nhận SMS, và khi nghi bị xâm nhập.
roles: [sysadmin, operator]
apps: []
order: 70
---
Mỗi dòng dưới đây là dấu hiệu, nguyên nhân thường gặp và cách xử lý.

| Dấu hiệu | Nguyên nhân thường gặp | Cách xử lý |
|---|---|---|
| Máy dừng ngay khi khởi động, báo "Khóa chủ không khớp dữ liệu" | Khóa chủ đang dùng khác khóa đã mã hóa dữ liệu: tệp khóa cũ bị xóa, thay, nằm trong Thùng rác; hoặc `CLINIC_KEY` sai | **Không xóa gì.** Tìm lại khóa cũ, đặt đúng `CLINIC_KEY` hoặc `CLINIC_KEY_FILE`, khởi động lại. Xem [Khóa chủ và khóa sao lưu](/huong-dan/van-hanh/khoa-chu). |
| "Chạy thật cần CLINIC_KEY hoặc CLINIC_KEY_FILE" | Chạy `NODE_ENV=production` mà chưa đặt khóa | Đặt một trong hai biến. |
| "Chưa cấu hình khóa sao lưu" khi bấm sao lưu | Chưa đặt `CLINIC_BACKUP_KEY` hoặc trùng `CLINIC_KEY` | Đặt khóa 64 hex khác khóa chủ, khởi động lại. |
| Nhiều người cùng bị "thử quá nhiều lần" | Sau proxy mà chưa đặt `TRUST_PROXY=1`: mọi người dùng chung IP của proxy | Đặt `TRUST_PROXY=1`; proxy chỉ gửi một `X-Forwarded-For`. |
| Không đăng nhập được, cookie không giữ | Truy cập bằng http khi đang `NODE_ENV=production` (cookie Secure) | Truy cập bằng https. |
| Chủ phòng khám quên mật khẩu hoặc mất 2FA | | Dùng chức năng khôi phục chủ ở trang chi tiết phòng khám. Xem [Chi tiết một phòng khám](/huong-dan/quan-tri-he-thong/chi-tiet-phong-kham). |
| Không nhận được SMS hoặc email | Cổng đang mô phỏng hoặc thiếu biến | Xem dòng SMS, Email ở Cấu hình hệ thống và nhật ký ở [SMS và email](/huong-dan/quan-tri-he-thong/sms-va-email). |
| Trang công khai không có canonical, `/sitemap.xml` báo 404 | Chưa đặt `PUBLIC_URL` | Đặt `PUBLIC_URL`. |
| Thông báo đẩy bị từ chối | `PUSH_SUBJECT` là địa chỉ mẫu | Đặt email thật. |

## Khi nghi bị xâm nhập
1. Dừng dịch vụ.
2. Giữ nguyên nhật ký và dữ liệu.
3. Đổi mật khẩu `sysadmin`.
4. Rà soát [Nhật ký nền tảng](/huong-dan/quan-tri-he-thong/nhat-ky-nen-tang) và nhật ký từng phòng khám.
5. Làm theo quy trình xử lý sự cố dữ liệu cá nhân ở menu **Dữ liệu cá nhân**. Hạn báo cáo do luật quy định, hỏi luật sư.

## Lưu ý
- Việc đổi khóa hoặc sửa trực tiếp `platform.db` có thể làm mất dữ liệu. Hỏi nhà phát triển trước.
- Mỗi lần xử lý sự cố nên ghi lại: thời điểm, dấu hiệu, việc đã làm.
