---
title: Cài đặt máy chủ lần đầu
description: Các bước cài phần mềm lên máy chủ Windows hoặc Linux: tạo khóa, tệp môi trường, chạy nền, HTTPS và đăng nhập admin hệ thống đầu tiên.
roles: [sysadmin, operator]
apps: []
order: 20
---
Bài này dành cho người cài và giữ máy chủ. Tài liệu đầy đủ ở `docs/VAN_HANH.md`, các tệp mẫu ở thư mục `deploy/`.

## Chuẩn bị
- Máy Windows hoặc Linux, Node 22.5 trở lên (khuyên dùng Node 24).
- Một tên miền trỏ về máy.
- Chương trình đứng trước làm HTTPS: Caddy hoặc nginx. **Không mở cổng 3000 của Node ra Internet.**

## Các bước
1. Chép mã nguồn vào thư mục cố định (ví dụ `/opt/bonedoc` hoặc `C:\bonedoc`). Giao diện đã dựng nằm ở `web/dist`.
2. Tạo tệp môi trường từ `deploy/.env.example`. Đặt **ngoài** thư mục mã nguồn và **ngoài** thư mục dữ liệu, chỉ quản trị đọc được.
3. Tạo hai khóa khác nhau, mỗi khóa 64 ký tự hex: `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`. Một khóa là `CLINIC_KEY` (khóa chủ), một khóa là `CLINIC_BACKUP_KEY` (khóa sao lưu). **Chép cả hai sang nơi riêng ngay** (két mật khẩu, USB cất tủ, máy khác). Xem [Khóa chủ và khóa sao lưu](/huong-dan/van-hanh/khoa-chu).
4. Đặt `NODE_ENV=production`, `HTTPS=1`, `TRUST_PROXY=1`, `PUBLIC_URL=https://ten-mien-cua-ban.vn`, `PUSH_SUBJECT=mailto:...` (email thật), `DATA_DIR` trỏ thư mục dữ liệu.
5. Chạy thử: `node --no-warnings server.js`. Lần đầu máy tạo tài khoản `sysadmin` và ghi mật khẩu tạm vào `<DATA_DIR>/sysadmin-initial-password.txt`.
6. Cho máy chạy nền:
   - Linux: dùng `deploy/bonedoc.service`.
   - Windows: mở PowerShell bằng quyền Administrator, chạy `powershell -ExecutionPolicy Bypass -File deploy\windows\install-service.ps1 -AppDir C:\bonedoc -EnvFile C:\bonedoc-secrets\bonedoc.env`.
7. Đặt HTTPS bằng `deploy/Caddyfile` (tự lấy chứng chỉ) hoặc `deploy/nginx.conf`. Cả hai chuyển tới `127.0.0.1:3000` và chỉ gửi **một** giá trị `X-Forwarded-For`.
8. Đăng nhập `https://ten-mien-cua-ban.vn/platform` bằng `sysadmin`, đổi mật khẩu, bật 2FA, rồi **xóa** `sysadmin-initial-password.txt`. Xem [Tài khoản và 2FA](/huong-dan/quan-tri-he-thong/tai-khoan-va-2fa).
9. Mở **Cấu hình hệ thống** ở `/platform`: các dòng "Thiếu" là việc còn lại. Nhập thông tin công ty ngay trên trang đó. Xem [Cấu hình hệ thống](/huong-dan/van-hanh/cau-hinh-he-thong).
10. Tạo phòng khám ở mục **Phòng khám**. Chủ phòng khám đăng nhập và làm theo trang **Thiết lập phòng khám**. Xem [Phòng khám](/huong-dan/quan-tri-he-thong/phong-kham).

## Lưu ý
- **Không chạy `scripts/seed-platform-demo.js` khi chạy thật.** Máy từng chạy thử thì khóa hoặc xóa các tài khoản mẫu (dòng "Tài khoản mẫu" ở Cấu hình hệ thống báo còn hay hết).
- Thiếu `CLINIC_KEY` khi `NODE_ENV=production` thì máy từ chối chạy.
- Máy chạy phía sau proxy mà không đặt `TRUST_PROXY=1` sẽ khiến mọi người dùng chung một IP và bị khóa "thử quá nhiều lần". Xem [Xử lý sự cố](/huong-dan/van-hanh/xu-ly-su-co).
- SMS, email, thông báo đẩy thật cần đăng ký nhà cung cấp và đặt biến môi trường tương ứng.
