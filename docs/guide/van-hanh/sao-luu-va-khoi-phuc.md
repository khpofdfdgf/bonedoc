---
title: Sao lưu và khôi phục dữ liệu
description: Cách sao lưu bản mã hóa của từng phòng khám, chép sang nơi khác mỗi ngày, khôi phục bản .enc hoặc cả thư mục dữ liệu và diễn tập mỗi quý.
roles: [sysadmin, operator]
apps: []
order: 40
---
Mỗi phòng khám tự tạo bản sao lưu mã hóa ở mục **Sao lưu** (do chủ phòng khám làm, xem [Sao lưu tự động và diễn tập phục hồi](/huong-dan/quan-tri/sao-luu)). Người giữ máy chủ lo phần chép bản sao lưu đi nơi khác và khôi phục.

## Sao lưu
- Bản sao lưu là tệp `backup-*.enc`, mã hóa AES-256-GCM bằng `CLINIC_BACKUP_KEY`. Chưa có khóa này, phần mềm từ chối sao lưu.
- Chép bản sao lưu sang ổ hoặc máy khác bằng `deploy/backup/copy-backups.ps1` (Windows) hoặc `deploy/backup/copy-backups.sh` (Linux, rsync). Chỉ chép tệp `.enc`. Chạy hằng ngày.
- Sao lưu nguyên thư mục dữ liệu (`platform.db`, `tenants/`): dừng dịch vụ rồi chép, hoặc dùng các bản `.enc`.
- **Khóa sao lưu và khóa chủ không được chép chung với bản sao lưu.**

## Khôi phục
1. Dừng dịch vụ.
2. Từ bản chép **thư mục dữ liệu**: đặt đúng `CLINIC_KEY` cũ, chép lại `platform.db` và `tenants/`.
3. Từ bản `.enc` của **một phòng khám**: giải mã ra tệp mới bằng lệnh `CLINIC_BACKUP_KEY=<khóa> node scripts/restore-backup.js backup-xxx.enc clinic-khoi-phuc.db`. Lệnh này không ghi đè tệp đang chạy. Sau đó thay tệp `tenants/<MÃ>/clinic.db` khi dịch vụ đã dừng.
4. Khởi động lại và đăng nhập thử.

## Diễn tập mỗi quý
Mục **Sao lưu** của phòng khám có nút kiểm tra và **diễn tập khôi phục**. Mỗi quý hãy khôi phục thử sang máy khác: bản sao lưu chưa từng khôi phục thử là bản chưa chắc dùng được.

## Lưu ý
- Khôi phục ghi đè dữ liệu hiện tại. Giữ lại bản của dữ liệu hiện tại trước khi thay tệp.
- Bản sao lưu chứa dữ liệu sức khỏe: cất ở nơi chỉ quản trị truy cập được, không gửi qua kênh không mã hóa.
- Sao lưu cần khóa. Mất khóa thì bản sao lưu không mở được. Xem [Khóa chủ và khóa sao lưu](/huong-dan/van-hanh/khoa-chu).
- Đổi `CLINIC_BACKUP_KEY`: bản cũ vẫn cần khóa cũ. Giữ khóa cũ cùng nhãn ngày cho tới khi hết bản sao lưu cũ.
