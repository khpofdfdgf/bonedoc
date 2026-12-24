---
title: Nhiều tiến trình, Redis và giới hạn tốc độ
description: Chạy nhiều tiến trình cho một máy chủ, dùng Redis (tùy chọn), chặn yêu cầu dồn dập theo IP. Cài ở /platform, biến môi trường, mẫu Caddy.
roles: [sysadmin, operator]
apps: [platform]
order: 60
---
Mặc định Bonedoc chạy **một tiến trình, không Redis**, giống các bản trước. Bài này cho người cần chịu tải cao hơn hoặc muốn chặn người dò mật khẩu. Chỉnh ở **Cấu hình hệ thống** > khung **Nhiều tiến trình, Redis, giới hạn tốc độ**. Chỉ tài khoản toàn quyền sửa được (nhập lại mật khẩu của mình); tài khoản quản lý chỉ xem.

## Khi nào cần
- **Nhiều tiến trình**: máy có nhiều lõi CPU, một tiến trình thường xuyên đầy. Đặt `WORKERS=2` đến `8` (hoặc `auto` = số lõi). Không cần cấu hình thêm ở proxy, không cần "dính phiên".
- **Redis**: tùy chọn. **Trên một máy chủ không cần Redis**: các tiến trình dùng chung tệp `runtime.db` trong thư mục dữ liệu. Redis giúp bộ đếm giới hạn tốc độ ở cổng vào và tin báo giữa tiến trình đi qua một nơi chung, và chọn "tiến trình chủ" bằng khóa Redis.
- **Giới hạn tốc độ**: nên bật khi chạy thật (tự bật khi `NODE_ENV=production`).

Lưu ý quan trọng: dữ liệu phòng khám là các tệp SQLite nằm trên **một** máy chủ. Chạy nhiều máy chủ cần làm thêm (chia phòng khám theo máy, hoặc đổi cách lưu dữ liệu). Nhiều tiến trình hoặc Redis một mình không biến Bonedoc thành hệ thống nhiều máy.

## Cách hoạt động
- `WORKERS=N`: một tiến trình điều phối chạy N tiến trình con sau cùng một cổng, chia kết nối vòng tròn. Tiến trình chết được chạy lại (chờ lâu dần nếu chết liên tục).
- Mã đăng nhập 2FA, phiên kiosk, bộ đếm sai mật khẩu / OTP dùng chung giữa tiến trình nên bước 1 và bước 2 có thể rơi vào tiến trình khác nhau. Khóa lưu băm, không có IP hay số điện thoại thô.
- Đổi cấu hình cổng gửi tin, tên miền riêng, gói / trạng thái phòng khám ở một tiến trình thì các tiến trình khác biết trong vài giây.
- **Việc nền** (gửi SMS / Zalo / email / thông báo đẩy, hóa đơn, nhắc lịch, xóa dữ liệu quá hạn) chỉ **tiến trình chủ** chạy: tiến trình số 1, hoặc người giữ khóa Redis khi có Redis. Các tiến trình phụ chỉ phục vụ yêu cầu.
- Redis hỏng: hệ thống tự chạy bằng bộ nhớ nội bộ / tệp chung, ghi nhật ký một dòng, tự nối lại.
- Hai bản chạy riêng (cổng khác nhau, cùng thư mục dữ liệu, không dùng `WORKERS`): đặt `SHARED_STATE=1` ở cả hai, và `JOBS_OFF=1` ở bản không làm việc nền (hoặc dùng Redis để tự chọn).

## Giới hạn tốc độ ở cổng vào
Mỗi IP (IPv6 tính theo /64) mỗi phút, mặc định:

| Nhóm | Gồm | Mặc định |
|---|---|---|
| Đăng nhập | đăng nhập nhân viên / nền tảng / bệnh nhân, 2FA, OTP, đổi mật khẩu, xác nhận bằng mật khẩu, đăng ký dùng thử | 20 |
| Biểu mẫu công khai | đặt lịch online, khảo sát... | 30 |
| Khác | mọi `/api` còn lại, các trang | 600 |

Miễn giới hạn: tệp tĩnh, `/healthz`, `/readyz`, webhook nhà cung cấp (SMS báo kết quả, ngân hàng, Zalo, thiết bị xét nghiệm). Quá hạn nhận mã 429, thông báo "Bạn thao tác quá nhanh. Thử lại sau N giây." và tiêu đề `Retry-After`, `RateLimit-Limit`, `RateLimit-Remaining`, `RateLimit-Reset`. IP / CIDR trong danh sách **luôn được phép** thì không bị giới hạn.

Phòng khám dùng chung một địa chỉ IP (mạng nội bộ) có thể chạm giới hạn "Khác": tăng số này hoặc thêm IP vào danh sách cho phép. Số lần bị chặn và IP bị chặn nhiều nhất chỉ giữ trong bộ nhớ tối đa 24 giờ.

## Biến môi trường
| Biến | Ý nghĩa |
|---|---|
| `WORKERS` | số tiến trình (1 đến 8, hoặc `auto`). Ưu tiên hơn giá trị lưu ở giao diện |
| `REDIS_URL` | `redis://[tên:mật khẩu@]máy:6379/0` hoặc `rediss://` (TLS). Ưu tiên hơn giao diện. Ở giao diện, địa chỉ lưu mã hóa |
| `RL_MODE` | `auto` (mặc định), `on`, `off` |
| `RL_AUTH`, `RL_FORM`, `RL_API` | số yêu cầu tối đa mỗi phút mỗi IP |
| `RL_ALLOW` | IP / CIDR luôn được phép, cách nhau dấu phẩy |
| `SHARED_STATE=1` | bật kho chung `runtime.db` khi chạy nhiều bản riêng |
| `JOBS_OFF=1` | tiến trình này không làm việc nền |

Giá trị đặt ở giao diện (trừ `REDIS_URL`, `WORKERS`) ghi đè biến môi trường cùng tên. Giới hạn tốc độ và Redis có hiệu lực ngay; số tiến trình có hiệu lực khi khởi động lại.

## Khởi động lại không rớt yêu cầu
- Linux: `systemctl reload bonedoc` (gửi SIGHUP, đã có `ExecReload` trong `deploy/bonedoc.service`).
- Mọi hệ điều hành: nút **Khởi động lại cuốn chiếu** ở khung trên (cần `WORKERS` từ 2). Tiến trình mới nghe cổng xong mới tắt êm tiến trình cũ, mỗi cái chờ tối đa khoảng 10 giây cho yêu cầu đang chạy. Nút này cũng áp dụng số `WORKERS` mới.
- Từ một tiến trình lên nhiều tiến trình: khởi động lại cả máy chủ một lần.

## Kiểm tra trạng thái
- `GET /healthz`: còn sống (không đụng CSDL).
- `GET /readyz`: CSDL mở được, không đang tắt dần. Trả `redis`: `ok`, `loi` hoặc `tat`. Redis lỗi **không** làm `/readyz` hỏng; thêm `?strict=1` nếu muốn coi Redis lỗi là chưa sẵn sàng.
- Khung ở **Cấu hình hệ thống**: từng tiến trình (pid, thời gian chạy, bộ nhớ, số yêu cầu, ai là "Chủ"), Redis (độ trễ, phiên bản), số lần bị chặn trong 1 giờ.

## Nhiều bản sau Caddy
Có thể chạy vài bản Bonedoc ở các cổng khác nhau (cùng thư mục dữ liệu, `SHARED_STATE=1`) thay vì `WORKERS`. Mẫu `reverse_proxy` nhiều điểm đến, kiểm tra sức khỏe và cân bằng tải nằm (đã chú thích) trong `deploy/Caddyfile`.
