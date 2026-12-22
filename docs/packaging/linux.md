# Bonedoc máy chủ cho Linux

Bộ cài máy chủ cho phòng khám tự đặt máy chủ trên Linux x86_64 (amd64). Có sẵn Node 24, không cần cài thêm gì, chạy bằng systemd.

Tệp ra (thư mục `release/`):

| Tệp | Dùng khi |
|---|---|
| `bonedoc-server_<ver>_amd64.deb` | Debian, Ubuntu và bản phái sinh |
| `bonedoc-server-<ver>-linux-x64.tar.gz` | Bản Linux khác có systemd (có `install.sh`) |

Bản arm64 (Raspberry Pi, máy chủ ARM) chưa làm: cần thêm một gói Node `linux-arm64` (`nodeDist({ platform: 'linux', arch: 'arm64' })` đã hỗ trợ) và đổi `Architecture`; việc sau.

## Dựng

```
node scripts/build-linux.js
node scripts/build-linux.js --url https://phongkham.vn    # điền sẵn PUBLIC_URL trong bonedoc.env
```

Dựng được trên Windows, không cần `dpkg`: `.deb` được ghép bằng Node (kho `ar`) và `tar.exe` (bsdtar) đọc danh sách mtree để đặt quyền và chủ sở hữu root. Lần đầu tải Node linux-x64 chính thức (kiểm SHA-256) vào `release/.cache/node/`. Tệp dịch vụ và tệp môi trường lấy từ `deploy/bonedoc.service` và `deploy/.env.example`, sửa đúng vài dòng; nếu hai tệp mẫu đổi dạng, bước dựng dừng và báo dòng nào không còn khớp.

Mã nguồn ở `packaging/linux/`: `postinst`, `prerm`, `postrm` (gói `.deb`), `install.sh` và `uninstall.sh` (bản `.tar.gz`).

## Cài

**.deb:**

```
sudo apt install ./bonedoc-server_<ver>_amd64.deb
```

**.tar.gz:**

```
tar -xzpf bonedoc-server-<ver>-linux-x64.tar.gz
cd bonedoc-server-<ver>-linux-x64
sudo ./install.sh
```

(Giữ cờ `-p` để `node` còn quyền chạy.) Cả hai cách làm cùng một việc:

| Việc | Chi tiết |
|---|---|
| Mã và Node | `/opt/bonedoc` (`node/bin/node` là Node đi kèm) |
| Người dùng | `bonedoc` (hệ thống, không đăng nhập được), nhà `/var/lib/bonedoc` |
| Dữ liệu | `/var/lib/bonedoc/data`, quyền `0700`, chủ `bonedoc` |
| Cấu hình | `/etc/bonedoc/bonedoc.env` (tệp cấu hình của gói, `.deb` giữ nguyên bản bạn đã sửa khi nâng cấp) |
| Khóa chủ | `/etc/bonedoc/clinic.key`, quyền `0600`, chủ `bonedoc`, 64 ký tự hex tạo bằng Node đi kèm (không cần `openssl`) |
| Khóa sao lưu | `CLINIC_BACKUP_KEY` trong `/etc/bonedoc/secrets.env`, quyền `0600`, chủ `bonedoc` (khác khóa chủ) |
| Dịch vụ | `bonedoc.service` (từ `deploy/bonedoc.service`, giữ nguyên các hạn chế quyền và `TZ=Asia/Ho_Chi_Minh`; chỉ đổi đường dẫn Node và thêm `secrets.env`) |

Khóa **chỉ tạo khi chưa có**. Cài lại hoặc nâng cấp không đổi người dùng, khóa, dữ liệu, cấu hình. Nếu thư mục dữ liệu đã có dữ liệu mà tệp khóa chủ mất, bộ cài **không tạo khóa mới** (khóa mới không mở được dữ liệu cũ), không khởi động dịch vụ và báo rõ để bạn chép lại khóa cũ.

Khóa nằm ngoài thư mục dữ liệu nên bản sao lưu thư mục dữ liệu không kèm khóa. **Chép `clinic.key` và `secrets.env` sang nơi riêng ngay sau khi cài** (két mật khẩu, USB cất tủ, máy khác): mất khóa chủ là mất dữ liệu đã mã hóa.

### Dịch vụ tự bật

Bộ cài bật và khởi động dịch vụ ngay. Lý do: máy chủ chỉ nghe `127.0.0.1:3000` (`HOST` trong `bonedoc.env`), nên từ ngoài máy chưa vào được cho tới khi bạn đặt proxy HTTPS; bật sẵn không mở thêm cổng nào ra ngoài. Máy không chạy systemd thì bộ cài không bật gì và chỉ in cách chạy.

### Việc làm tiếp theo

1. Đọc mật khẩu sysadmin lần đầu: `sudo cat /var/lib/bonedoc/data/sysadmin-initial-password.txt` (đổi mật khẩu rồi xóa tệp). Trang quản trị: `http://127.0.0.1:3000/platform` (từ chính máy đó).
2. Sửa `/etc/bonedoc/bonedoc.env`: `PUBLIC_URL` (địa chỉ https thật), `PUSH_SUBJECT` (`mailto:` email thật).
3. Đặt HTTPS bằng Caddy hoặc nginx (mẫu `/opt/bonedoc/deploy/Caddyfile`, `nginx.conf`; chi tiết trong `docs/VAN_HANH.md`). `bonedoc.env` đã đặt `NODE_ENV=production`, `HTTPS=1`, `TRUST_PROXY=1` cho đúng cách chạy sau proxy.
4. `sudo systemctl restart bonedoc`. Xem nhật ký: `journalctl -u bonedoc -e`. Trang Cấu hình hệ thống kiểm các mục còn thiếu.

## Nâng cấp

- `.deb`: `sudo apt install ./bonedoc-server_<ver mới>_amd64.deb`. Dịch vụ dừng, thay mã, chạy lại.
- `.tar.gz`: giải nén bản mới, `sudo ./install.sh`. Nếu `bonedoc.env` đã sửa và khác bản mới, bản mới để cạnh bên là `bonedoc.env.new` để so sánh.

## Gỡ

- `.deb`: `sudo apt remove bonedoc-server` (hoặc `purge`).
- `.tar.gz`: `sudo ./uninstall.sh`.

Gỡ **không xóa** dữ liệu `/var/lib/bonedoc`, khóa và cấu hình `/etc/bonedoc`, người dùng `bonedoc` (xóa nhầm là mất dữ liệu bệnh nhân; cài lại dùng tiếp). Muốn xóa hẳn, không khôi phục được:

```
sudo rm -rf /var/lib/bonedoc /etc/bonedoc && sudo userdel bonedoc
```

## Phiên bản

Tên tệp dùng số phiên bản `package.json` (ví dụ `0.1.0`). Trường `Version` bên trong `.deb` là `0.1.0+git<mã commit>` (hợp lệ theo Debian, đổi theo mỗi commit để `apt` nhận ra bản mới).

## Kiểm

`tests/pkg-linux.test.js` đọc lại `.deb` không cần `dpkg`: thứ tự `debian-binary`, `control.tar.gz`, `data.tar.gz`; các trường `control`; quyền và chủ của `node`, `postinst`, `prerm`, `postrm`; `conffiles` và `md5sums`; dịch vụ và tệp môi trường; `.tar.gz`; cú pháp kịch bản bằng `bash -n`. Không có máy Linux thật ở đây nên chưa chạy `dpkg -i` và `lintian`.

## Việc cần người thật

- Cài thử trên Ubuntu / Debian thật: `sudo apt install ./...deb`, kiểm `systemctl status bonedoc`, `ls -l /etc/bonedoc`, `curl http://127.0.0.1:3000/platform`, rồi nâng cấp, gỡ, cài lại. Chưa làm: chạy `postinst` với `useradd`, `chown`, `systemctl` thật (đã kiểm logic tạo khóa, cài lại không đổi khóa và nhánh mất khóa bằng `bash` giả lập trên Windows).
- Chạy `lintian` trên `.deb` (địa chỉ `Maintainer` hiện là chỗ giữ `bonedoc@localhost`, cần đổi thành địa chỉ thật nếu phát hành lên kho `apt`).
- Kho `apt` riêng (ký bằng GPG) nếu muốn cài bằng `apt install bonedoc-server` không cần tải tệp.
