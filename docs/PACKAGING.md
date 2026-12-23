# Bản cài cho thiết bị (exe, apk, dmg, deb)

Một lệnh dựng mọi bản vào `release/` (thư mục này không đưa lên git):

```
node scripts/build-packages.js --url https://ten-mien-cua-phong-kham.vn
```

- `--url` (hoặc biến `PUBLIC_URL`): địa chỉ máy chủ mặc định của app. Không có thì app Windows / macOS hỏi địa chỉ ở lần mở đầu,
  còn Android dựng bản THỬ (mở `http://10.0.2.2:3000` trên máy ảo), vì app Android cần địa chỉ `https` cố định lúc dựng.
- `--only android,windows,macos,linux`: chỉ dựng một số đích. `--dev`: bản thử Android.
- Xong thì có `release/SHA256SUMS.txt` (mã băm mọi tệp) và `release/README.txt` (tệp nào cho thiết bị nào).
- Một đích lỗi không chặn đích khác; lệnh trả mã 1 nếu có đích lỗi.

| Thiết bị | Tệp | App | Chi tiết |
|---|---|---|---|
| Android | `Bonedoc-NhanVien-<ver>.apk`, `Bonedoc-BenhNhan-<ver>.apk`, `.aab` cho Google Play | Giao diện nằm sẵn trong app, chỉ gọi máy chủ để lấy dữ liệu: camera, vị trí, tải tệp. Chưa có thông báo đẩy khi app đóng (cần thì dựng `--twa`) | `docs/packaging/android.md` |
| Windows | `Bonedoc-<ver>-Windows-Setup.exe`, `Bonedoc-<ver>-Windows-Portable.zip` | App nhân viên: giao diện nằm sẵn trong app (WebView2), chỉ gọi máy chủ để lấy dữ liệu | `docs/packaging/windows.md` |
| Windows | `Bonedoc-Server-<ver>-Windows-Setup.exe` | Máy chủ có sẵn Node, cài vào `C:\Bonedoc`, chạy nền bằng Task Scheduler | `docs/packaging/windows.md` |
| macOS | `Bonedoc-<ver>-macOS.dmg`, `.zip` | `Bonedoc.app` mở `<máy chủ>/` bằng Chrome / Edge chế độ app, không có thì trình duyệt mặc định | `docs/packaging/macos.md` |
| Linux | `bonedoc-server_<ver>_amd64.deb`, `bonedoc-server-<ver>-linux-x64.tar.gz` | Máy chủ chạy bằng systemd, ở `/opt/bonedoc` | `docs/packaging/linux.md` |
| iPhone, iPad | (không có) | Safari > Chia sẻ > Thêm vào MH chính (PWA) | |

## Khóa và dữ liệu

- Khóa ký app Android nằm NGOÀI dự án: `%USERPROFILE%\.bonedoc-signing\` (`android-release.jks` + `android-release.pass`). Sao lưu ra nơi an toàn:
  mất khóa thì không cập nhật được app đã cài. Dấu vân tay (công khai) ở `config/android-assetlinks.json`; máy chủ trả ở `/.well-known/assetlinks.json`
  để Chrome mở app không có thanh địa chỉ. Proxy HTTPS phải chuyển `/.well-known/` về Bonedoc.
- Khóa dữ liệu (`CLINIC_KEY_FILE`) và khóa sao lưu (`CLINIC_BACKUP_KEY`) KHÔNG có trong bản cài: bộ cài tạo trên máy đích ở lần cài đầu
  (Windows: `C:\Bonedoc\secrets\`, Linux: `/etc/bonedoc/`), không tạo lại khi nâng cấp, và dừng nếu còn dữ liệu mà mất khóa. Sao lưu hai khóa này ngay sau khi cài.
- Cài lại = nâng cấp: giữ dữ liệu, khóa, tệp cấu hình. Gỡ: không xóa dữ liệu.

## Chưa làm được trên máy này (cần người thật)

| Việc | Cần gì |
|---|---|
| Hết cảnh báo SmartScreen (Windows) | Chứng thư ký mã Authenticode |
| Hết chặn Gatekeeper, DMG chuẩn có ký (macOS) | Máy Mac + tài khoản Apple Developer (có phí) |
| App iPhone (.ipa) | Máy Mac, Xcode, tài khoản Apple Developer |
| Đưa lên Google Play | Tài khoản nhà phát triển Google Play, chính sách quyền riêng tư, khai báo an toàn dữ liệu |
| Thử trên máy thật | Windows sạch (quyền quản trị), Mac, Ubuntu / Debian, điện thoại Android thật (thông báo đẩy, vị trí) |

Thiết kế và quyết định: `docs/PACKAGING_BRIEF.md`.
