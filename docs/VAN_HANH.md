# Vận hành Bonedoc (dành cho người cài và giữ máy chủ)

Sự cố dữ liệu (mất khóa, hỏng tệp, khôi phục, lỡ xóa nhầm): xem `docs/XU_LY_DU_LIEU.md`.

Tài liệu này dành cho chủ phần mềm hoặc người phụ trách máy chủ. Các tệp mẫu nằm ở thư mục `deploy/`.

## 1. Cài đặt lần đầu

Cần: máy Windows hoặc Linux, Node 22.5 trở lên (khuyên dùng Node 24), một tên miền trỏ về máy, và một chương trình đứng trước làm HTTPS (Caddy hoặc nginx). Không mở cổng 3000 của Node ra Internet.

1. Chép mã nguồn vào thư mục cố định (ví dụ `/opt/bonedoc` hoặc `C:\bonedoc`). Giao diện đã dựng nằm ở `web/dist`; muốn dựng lại: `cd web`, `npm.cmd ci`, `npm.cmd run build`.
2. Tạo tệp môi trường từ `deploy/.env.example`, đặt NGOÀI thư mục mã nguồn và NGOÀI thư mục dữ liệu, chỉ quản trị đọc được.
3. Tạo khóa. Mỗi khóa là 64 ký tự hex: `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`. Cần hai khóa KHÁC nhau: `CLINIC_KEY` (khóa chủ) và `CLINIC_BACKUP_KEY` (khóa sao lưu). **Chép cả hai sang nơi riêng ngay** (két mật khẩu, USB cất tủ, máy khác). Mất khóa chủ là mất toàn bộ dữ liệu đã mã hóa, không ai khôi phục được.
4. Đặt `NODE_ENV=production`, `HTTPS=1`, `TRUST_PROXY=1`, `PUBLIC_URL=https://ten-mien-cua-ban.vn`, `PUSH_SUBJECT=mailto:...`, `DATA_DIR` trỏ thư mục dữ liệu.
5. Chạy thử: `node --no-warnings server.js`. Lần đầu máy tạo tài khoản `sysadmin` và ghi mật khẩu tạm vào `<DATA_DIR>/sysadmin-initial-password.txt`.
6. Cho máy chạy nền:
   - Linux: dùng `deploy/bonedoc.service` (người dùng riêng `bonedoc`, hạn chế quyền, đọc tệp môi trường). Tệp dịch vụ đặt `UMask=0077` và `StateDirectoryMode=0700`: dữ liệu, bản sao lưu, tệp tạm chỉ tài khoản `bonedoc` đọc được. Sau khi cài kiểm: `ls -ld /var/lib/bonedoc /var/lib/bonedoc/data` phải là `drwx------`; nếu thư mục dữ liệu cũ vẫn `drwxr-xr-x` thì `sudo chmod -R go-rwx /var/lib/bonedoc`.
   - Windows: chạy PowerShell bằng quyền Administrator: `powershell -ExecutionPolicy Bypass -File deploy\windows\install-service.ps1 -AppDir C:\bonedoc -EnvFile C:\bonedoc-secrets\bonedoc.env`. Dùng Task Scheduler có sẵn, không tải phần mềm lạ. Script tự khóa quyền thư mục (xem mục "Quyền thư mục và tài khoản chạy" bên dưới) và ghi nhật ký ở `<AppDir>\logs\bonedoc.log`.
7. Đặt HTTPS: Caddy (`deploy/Caddyfile`, tự lấy chứng chỉ) hoặc nginx (`deploy/nginx.conf`). Cả hai chuyển tới `127.0.0.1:3000` và chỉ gửi MỘT giá trị `X-Forwarded-For`. Cả hai đã được cấu hình để nhật ký truy cập KHÔNG ghi query (`?password=...`, `token`, `code`): Caddy xóa các khóa đó khỏi `request>uri`, nginx ghi `$uri` thay vì `$request`. Nếu bạn dùng cấu hình khác, đừng ghi `$request_uri` / `$args` vào nhật ký.
8. Đăng nhập `https://ten-mien-cua-ban.vn/platform` bằng `sysadmin`, đổi mật khẩu, bật 2FA, **xóa** `sysadmin-initial-password.txt`.
9. Mở mục **Cấu hình hệ thống** ở `/platform`: các dòng "Thiếu" là việc còn lại. Nhập thông tin công ty ngay trên trang đó.
10. Tạo phòng khám ở mục "Phòng khám". Chủ phòng khám đăng nhập và làm theo trang "Thiết lập phòng khám".

Không dùng dữ liệu mẫu khi chạy thật: không chạy `scripts/seed-platform-demo.js`. Nếu máy từng chạy thử, khóa hoặc xóa các tài khoản mẫu (dòng "Tài khoản mẫu" ở Cấu hình hệ thống báo còn hay hết).

## 2. Cập nhật phiên bản

1. Tạo bản sao lưu mới (mục 3) và kiểm tra bản đó giải mã được.
2. Dừng dịch vụ (`systemctl stop bonedoc` hoặc dừng tác vụ `Bonedoc`).
3. Chép mã mới đè lên thư mục mã nguồn. Không đụng thư mục dữ liệu, tệp môi trường, tệp khóa.
4. Khởi động lại. Cấu trúc dữ liệu tự nâng cấp khi khởi động.
5. Mở `/platform`, xem "Cấu hình hệ thống" và thử đăng nhập một phòng khám. Có lỗi thì dừng, trả mã cũ, dữ liệu giữ nguyên (bản sao lưu bước 1 là đường lui).

## 3. Sao lưu và khôi phục

- Mỗi phòng khám tự tạo bản sao lưu mã hóa ở mục **Sao lưu** (chủ phòng khám): tệp `backup-*.enc`, mã hóa AES-256-GCM bằng `CLINIC_BACKUP_KEY`. Phần mềm từ chối sao lưu nếu chưa có khóa này.
- Chép bản sao lưu sang ổ hoặc máy khác: `deploy/backup/copy-backups.ps1` (Windows) hoặc `copy-backups.sh` (Linux, rsync). Chỉ chép tệp `.enc`. Chạy hằng ngày. Bản chép giữ nguyên cấu trúc thư mục (`tenants/<MÃ>/backups/...`) nên biết bản nào của phòng khám nào; với đích rsync ở máy xa, tự thêm lệnh dọn bản cũ ở máy đích (script nhắc lệnh). **Khóa sao lưu và khóa chủ không chép chung với bản sao lưu.**
- Sao lưu thư mục dữ liệu nguyên thủy (`platform.db`, `tenants/`): dừng dịch vụ rồi chép, hoặc dùng bản `.enc`.
- Khôi phục: dừng dịch vụ; đặt đúng `CLINIC_KEY` cũ; chép lại `platform.db` và `tenants/` từ bản chép thư mục dữ liệu; với bản `.enc` của một phòng khám, giải mã ra tệp mới bằng `CLINIC_BACKUP_KEY=<khóa> node scripts/restore-backup.js backup-xxx.enc clinic-khoi-phuc.db` (không ghi đè tệp đang chạy), rồi thay tệp `tenants/<MÃ>/clinic.db` khi dịch vụ đã dừng. Mục Sao lưu có nút kiểm tra và "diễn tập khôi phục" mỗi quý. Khởi động lại và đăng nhập thử.
- Mỗi quý hãy diễn tập khôi phục sang máy thử: bản sao lưu chưa từng khôi phục thử là bản chưa chắc dùng được.

## 4. Khóa chủ và việc đổi khóa

- Khóa chủ lấy theo thứ tự: biến `CLINIC_KEY`, rồi tệp `CLINIC_KEY_FILE`, rồi tệp `~/.clinic/secret.key` của tài khoản chạy máy chủ (tự tạo lần đầu, chỉ khi chưa chạy thật). Trang Cấu hình hệ thống cho biết nguồn nào đang dùng (không hiện giá trị) và cảnh báo khi khóa nằm ở thư mục nhà.
- **Bài học sự cố Đợt 8:** thư mục `~/.clinic` bị chuyển vào Thùng rác, máy sau đó tự tạo khóa mới và không mở được dữ liệu cũ. Vì vậy: đặt khóa ở biến môi trường hoặc tệp ở nơi cố định, và luôn có một bản ở nơi riêng.
- **Mã khôi phục (Đợt 10):** ngay sau khi cài, vào `/platform` > Cấu hình hệ thống > "Mã khôi phục khóa chủ", nhập mật khẩu, bấm **Tạo mã khôi phục**, chép hoặc in mã (32 ký tự) ra giấy, cất ở nơi riêng.
  Máy chủ cất một bản khóa chủ đã mã hóa bằng mã này trong `platform.db`; máy chủ không giữ mã. Tạo mã mới thì mã cũ hết dùng.
- **Mất tệp khóa chủ** (máy chủ dừng, báo "Khóa chủ không khớp dữ liệu"): dừng dịch vụ, chạy trên máy chủ
  `node scripts/recover-key.js` (thêm `--data <thư mục dữ liệu>` nếu không phải `./data`), rồi nhập mã khôi phục. Bản cài sẵn (chạy bằng quyền quản trị):
  Windows `C:\Bonedoc\node\node.exe C:\Bonedoc\app\scripts\recover-key.js --data C:\Bonedoc\data --ra C:\Bonedoc\secrets\clinic.key`;
  Linux `sudo /opt/bonedoc/node/bin/node /opt/bonedoc/scripts/recover-key.js --data /var/lib/bonedoc/data --ra /etc/bonedoc/clinic.key`
  rồi `sudo chown bonedoc:bonedoc /etc/bonedoc/clinic.key`.
  Công cụ kiểm khóa mở được dữ liệu rồi ghi lại ĐÚNG khóa cũ vào tệp khóa (`CLINIC_KEY_FILE` hoặc `~/.clinic/secret.key`, hoặc `--ra <tệp>`); tệp khóa sai đang có
  được đổi tên `<tệp>.sai-<giờ>`, không xóa. Khởi động lại máy chủ: mọi dữ liệu cũ mở được như trước. Mất cả tệp khóa lẫn mã khôi phục thì dữ liệu đã mã hóa không mở lại được.
- Đổi khóa chủ: hiện KHÔNG có công cụ đổi khóa một lệnh; khóa dữ liệu của từng phòng khám được bọc bởi khóa chủ. Nếu nghi lộ khóa: dừng dịch vụ, sao lưu thư mục dữ liệu, rồi liên hệ nhà phát triển để chạy quy trình bọc lại khóa. Không tự sửa `platform.db`.
- Đổi `CLINIC_BACKUP_KEY`: các bản sao lưu cũ vẫn cần khóa cũ để giải mã. Giữ khóa cũ cùng nhãn ngày cho tới khi hết bản sao lưu cũ.
- Đổi `SMS_DLR_VER` để xoay địa chỉ nhận trạng thái tin SMS, rồi cập nhật địa chỉ mới ở nhà cung cấp SMS.

## 5. Kiểm tra máy chủ đang khỏe

- `/platform` > **Cấu hình hệ thống**: các dòng Đạt / Thiếu / Cảnh báo. Mục tiêu: không còn "Thiếu".
- Cổng chạy: `curl -I https://ten-mien-cua-ban.vn/` trả 200; `curl http://127.0.0.1:3000/` trên máy trả trang.
- Nhật ký: Linux `journalctl -u bonedoc -n 100`; Windows `C:\bonedoc\logs\bonedoc.log` (bản cài cũ: `C:\bonedoc\bonedoc.log`, script cài mới chuyển nó vào `logs\bonedoc.old.log`).
- Dung lượng ổ chứa `DATA_DIR` và ổ sao lưu còn trống; bản sao lưu mới nhất không quá một ngày.
- SMS và email: mục "Gửi SMS" và "Gửi email" ở `/platform` có khung Cấu hình và nút gửi thử.

## 6. Xử lý sự cố

| Dấu hiệu | Nguyên nhân thường gặp | Cách xử lý |
|---|---|---|
| Máy dừng ngay khi khởi động, báo "Khóa chủ không khớp dữ liệu" | Khóa chủ đang dùng khác khóa đã mã hóa dữ liệu: tệp khóa cũ bị xóa, thay, nằm trong Thùng rác; hoặc `CLINIC_KEY` sai | **Không xóa gì.** Dữ liệu chưa bị đổi. Tìm lại khóa cũ (xem cả Thùng rác, bản chép ở nơi riêng), đặt đúng `CLINIC_KEY` hoặc `CLINIC_KEY_FILE`, khởi động lại. Không có khóa cũ thì dữ liệu mã hóa không mở lại được: khôi phục từ bản sao lưu cùng khóa. |
| "Chạy thật cần CLINIC_KEY hoặc CLINIC_KEY_FILE" | Chạy `NODE_ENV=production` mà chưa đặt khóa | Đặt một trong hai biến. |
| "Chưa cấu hình khóa sao lưu" khi bấm sao lưu | Chưa đặt `CLINIC_BACKUP_KEY` hoặc trùng `CLINIC_KEY` | Đặt khóa 64 hex khác khóa chủ, khởi động lại. |
| Nhiều người bị "thử quá nhiều lần" cùng lúc | Sau proxy mà chưa đặt `TRUST_PROXY=1`: mọi người dùng chung IP của proxy | Đặt `TRUST_PROXY=1`, proxy chỉ gửi một `X-Forwarded-For`. |
| Không đăng nhập được, cookie không giữ | Truy cập bằng http khi đang `NODE_ENV=production` (cookie Secure) | Truy cập bằng https. |
| Chủ phòng khám quên mật khẩu hoặc mất 2FA | | Quản trị hệ thống dùng chức năng đặt lại chủ ở chi tiết phòng khám (có xác minh, ghi nhật ký). |
| Không nhận được SMS hoặc email | Cổng đang mô phỏng hoặc thiếu biến | Xem dòng SMS / Email ở Cấu hình hệ thống, điền ở khung Cấu hình của mục "Gửi SMS" / "Gửi email", xem nhật ký ở đó. |
| Trang công khai không có canonical, `/sitemap.xml` 404 | Chưa đặt `PUBLIC_URL` | Đặt `PUBLIC_URL`. |
| Thông báo đẩy bị từ chối | `PUSH_SUBJECT` là địa chỉ mẫu | Đặt email thật. |

Việc cần làm ngay khi nghi bị xâm nhập: dừng dịch vụ, giữ nguyên nhật ký và dữ liệu, đổi mật khẩu sysadmin, rà soát nhật ký ở mục "Nhật ký nền tảng" và "Nhật ký" từng phòng khám, và làm theo quy trình xử lý sự cố dữ liệu cá nhân ở menu "Dữ liệu cá nhân" (hạn báo cáo do luật quy định, hỏi luật sư).


## 7. Múi giờ máy chủ

Phần mềm lưu giờ theo hai cách: giờ UTC (cột `CURRENT_TIMESTAMP` của SQLite, `YYYY-MM-DD HH:MM:SS`; chuỗi ISO có `Z`) và giờ địa phương do chính phần mềm ghi (`YYYY-MM-DDTHH:MM`, không có `Z`). Giao diện đổi giờ UTC sang giờ Việt Nam khi hiển thị. Giờ địa phương, ranh giới ngày (hàng chờ, báo cáo), giờ yên tĩnh của tin chăm sóc và lịch sao lưu thì theo múi giờ của tiến trình Node.

- Máy chủ phải chạy ở `Asia/Ho_Chi_Minh` (+07:00). Mẫu `deploy/.env.example` và `deploy/bonedoc.service` đã đặt `TZ=Asia/Ho_Chi_Minh`.
- Windows không đọc `TZ` theo tên này: đặt múi giờ hệ thống là "SE Asia Standard Time" (`tzutil /s "SE Asia Standard Time"`).
- Kiểm tra: `/platform` > **Cấu hình hệ thống**, dòng "Múi giờ máy chủ" phải là Đạt. Lệch +07:00 thì dòng này báo Cảnh báo (không chặn chạy).
- Đổi múi giờ máy chủ giữa chừng làm các mốc giờ địa phương đã lưu lệch so với mốc mới: chỉ đổi khi đang cài lần đầu.

## 8. Quyền thư mục và tài khoản chạy

**Linux.** Dịch vụ chạy bằng người dùng riêng `bonedoc` (không phải root), `UMask=0077`, `StateDirectoryMode=0700`. Bản sao lưu nằm trong `<DATA_DIR>/.../backups` quyền `0700`, tệp `.enc` quyền `0600`. Tệp tạm không mã hóa của lúc sao lưu (`*.plain.tmp`) nằm cùng thư mục đó và bị xóa ngay sau khi mã hóa; nếu máy chủ bị dừng giữa chừng, lần khởi động sau phần mềm tự xóa tệp còn sót (cũ hơn 60 giây). Không bật `MemoryDenyWriteExecute` trong tệp dịch vụ: nó làm hỏng bộ biên dịch JIT của Node.

**Windows.** Script `install-service.ps1` đặt quyền bằng mã nhóm (SID), không dùng tên nhóm vì Windows tiếng Việt đổi tên nhóm: SYSTEM `*S-1-5-18`, Administrators `*S-1-5-32-544`, Users `*S-1-5-32-545`.

| Thư mục / tệp | SYSTEM | Administrators | Users |
|---|---|---|---|
| Thư mục ứng dụng (`-AppDir`) và `deploy\windows\run-bonedoc.ps1` | Toàn quyền | Toàn quyền | Chỉ đọc / chạy |
| Thư mục dữ liệu (`DATA_DIR`, mặc định `<AppDir>\data`) | Toàn quyền | Toàn quyền | Không có quyền |
| Thư mục nhật ký (`<AppDir>\logs`) | Toàn quyền | Toàn quyền | Không có quyền |

Kiểm tra sau khi cài: `icacls C:\bonedoc` và `icacls C:\bonedoc\data` không được có dòng `Users` hoặc `Authenticated Users` kèm `(M)`, `(W)`, `(F)`. Tệp môi trường (`-EnvFile`) nằm ngoài các thư mục trên: tự đặt quyền chỉ SYSTEM + Administrators đọc (`icacls <tệp> /inheritance:r /grant:r "*S-1-5-18:R" "*S-1-5-32-544:R"`).

**Vì sao vẫn chạy bằng SYSTEM.** Task Scheduler chỉ chạy tác vụ không cần mật khẩu bằng SYSTEM (hoặc tài khoản có mật khẩu lưu trong Windows). Tạo thêm một tài khoản dịch vụ cần người quản trị đặt và giữ mật khẩu, nên bản mặc định chọn SYSTEM cộng với khóa quyền ghi ở trên.

**Rủi ro còn lại.** (1) Quản trị viên Windows của máy vẫn sửa được mã và đọc được dữ liệu: đó là điều chấp nhận được vì họ cũng đọc được khóa. (2) Nếu có lỗ hổng chạy mã trong chính Node (ví dụ lỗi trong một thư viện hệ điều hành), mã đó chạy bằng SYSTEM, quyền rộng hơn tài khoản dịch vụ riêng. Giảm rủi ro: chỉ mở cổng 80/443 qua Caddy/nginx, không mở cổng 3000 ra ngoài, cập nhật Windows và Node đều. (3) Script chỉ khóa các thư mục nó biết (`AppDir`, `DATA_DIR`, `logs`): nếu bạn đặt thư mục sao lưu hoặc tệp tải lên ở nơi khác, tự khóa tương tự. Nếu cần tách hẳn quyền, tạo tài khoản cục bộ không phải admin, cấp nó quyền Modify trên `DATA_DIR` và `logs` và Read trên `AppDir`, rồi đăng ký tác vụ bằng tài khoản đó (`Register-ScheduledTask -User <tên> -Password <mật khẩu>`).