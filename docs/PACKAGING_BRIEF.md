# Đóng gói cho thiết bị: exe, apk, dmg, deb (Đợt 10)

Yêu cầu: "làm phần mềm build exe, apk, dmg, ... cho thiết bị".

Cách hiểu (đã chốt):
- Bonedoc là phần mềm máy chủ + giao diện web. "App cho thiết bị" gồm hai loại:
  1. **App khách** (nhân viên, người bệnh) mở máy chủ của phòng khám trong cửa sổ riêng, có biểu tượng, cài như phần mềm thường.
  2. **Bộ cài máy chủ** cho phòng khám tự đặt máy chủ (Windows, Linux), có sẵn Node, không cần cài gì thêm.
- Mọi app khách dùng đúng giao diện web hiện có (PWA). Không viết lại giao diện; không thêm gói npm; không thêm thư viện phía máy chủ.
- Android: Trusted Web Activity (TWA, chạy bằng Chrome): giữ thông báo đẩy, camera, vị trí, tải tệp, chạy khi mất mạng như PWA.
  Dùng Gradle + Android Gradle Plugin + thư viện `androidbrowserhelper` (tải từ Google Maven) CHỈ để đóng gói app; không đưa vào máy chủ.
- iOS (.ipa) KHÔNG làm được trên máy này: cần máy Mac, Xcode và tài khoản Apple Developer. Người dùng iPhone dùng PWA (Safari > Chia sẻ > Thêm vào MH chính).
- Không có chứng thư ký mã (Windows Authenticode, Apple Developer ID): bản Windows sẽ bị SmartScreen cảnh báo, bản macOS bị Gatekeeper chặn lần đầu. Ghi rõ cách mở.

| Thiết bị | Tệp ra (`release/`) | App |
|---|---|---|
| Android | `Bonedoc-NhanVien-<ver>.apk`, `Bonedoc-BenhNhan-<ver>.apk` (+ `.aab` cho Google Play) | TWA mở `<máy chủ>/m/` và `<máy chủ>/app` |
| Windows | `Bonedoc-<ver>-Windows-Setup.exe` (app khách), `Bonedoc-Server-<ver>-Windows-Setup.exe` (máy chủ) | App khách mở `<máy chủ>/` bằng Edge chế độ app |
| macOS | `Bonedoc-<ver>-macOS.dmg` (+ `.zip`) | `Bonedoc.app` mở `<máy chủ>/` |
| Linux | `bonedoc-server_<ver>_amd64.deb`, `bonedoc-server-<ver>-linux-x64.tar.gz` | Máy chủ chạy bằng systemd |
| iOS | (không làm được: cần Mac + Apple Developer) | PWA |

Lệnh chung: `node scripts/build-packages.js [--url https://phongkham.vn] [--only android,windows,macos,linux]`.
`--url` (hoặc biến `PUBLIC_URL`) là địa chỉ máy chủ mặc định của app khách. Không có thì app khách hỏi địa chỉ ở lần mở đầu (Android: xem mục Android).

## Quy ước chung (mọi nhóm)

- Dùng `scripts/pkg/common.js` (điều phối viết sẵn): `version()`, `releaseDir()`, `workDir(tên)`, `sh()`, `stageServer(dst)` (bộ chạy máy chủ + giao diện đã dựng,
  không có `data/`, khóa, test), `appUrl(argv)`, `nodeDist({ platform, arch })` (Node chính thức cùng phiên bản, kiểm SHA-256), `download()`, `copyTree()`.
  Cần thêm gì vào `common.js`: ghi vào báo cáo, không sửa.
- Mỗi nhóm viết `scripts/build-<đích>.js` xuất `async function build({ url, version, release, argv }) -> [đường dẫn tệp ra]`, và chạy được trực tiếp
  (`node scripts/build-<đích>.js --url ...`). Tệp ra nằm thẳng trong `release/` (đã có trong `.gitignore`). Thư mục tạm: `workDir('<đích>')`.
- Mã nguồn đóng gói ở `packaging/<đích>/` (mẫu, mã C#, tệp Gradle, kịch bản cài). Tài liệu: `docs/packaging/<đích>.md` (cách dựng, cách cài, cách gỡ,
  cách mở khi bị cảnh báo, việc cần người thật). Chữ tiếng Việt, từ dễ hiểu.
- KHÔNG đưa khóa ký, mật khẩu, tệp `.jks` / `.pfx` vào thư mục dự án. Khóa ký tạo một lần ở `%USERPROFILE%\.bonedoc-signing\` (ngoài dự án), báo người dùng sao lưu.
  Khóa dữ liệu của máy chủ (`CLINIC_KEY`, `CLINIC_BACKUP_KEY`) KHÔNG tạo lúc dựng; bộ cài tạo trên máy đích lúc cài, lưu ngoài thư mục dữ liệu, quyền chỉ quản trị.
- Cài lại / nâng cấp: giữ nguyên dữ liệu, khóa, tệp cấu hình; chỉ thay mã. Gỡ: không xóa dữ liệu (ghi rõ đường dẫn để người dùng tự xóa nếu muốn).
- Máy chủ cài sẵn: chạy sau proxy HTTPS như `deploy/` và `docs/VAN_HANH.md` (đã có `deploy/bonedoc.service`, `deploy/windows/install-service.ps1`, `deploy/.env.example`).
  Đọc kỹ các tệp đó và dùng lại, không viết lại khác nghĩa.
- Không commit / push. Không chạy `scripts/test-all.js`. Không đụng `U:\baichientruong\data`, cổng 3000, `C:\Users\ADMIN\.clinic`.
  Không mở cửa sổ trình duyệt / app trên màn hình người dùng khi kiểm (dùng chế độ "chỉ in lệnh" hoặc máy chạy thử không giao diện).
- Kiểm: mỗi tệp ra phải được kiểm tự động (cấu trúc, chữ ký, nội dung, quyền tệp) trong `tests/pkg-<đích>.test.js` (nhanh, không tải mạng; bỏ qua có lý do nếu thiếu công cụ)
  và một lần dựng thật bằng `node scripts/build-<đích>.js`. Ghi kích thước và SHA-256 của từng tệp ra.
- Báo cáo cuối: 1) bảng việc; 2) tệp đã đổi / mới; 3) tệp ra (tên, kích thước, SHA-256); 4) kiểm (lệnh + kết quả); 5) quyết định đã chốt;
  6) việc cho người tích hợp; 7) việc cần người thật (chứng thư ký, tài khoản cửa hàng, máy thật để thử).

## Nhóm AN: Android

Sở hữu: `packaging/android/**`, `scripts/build-android.js`, `tests/pkg-android.test.js`, `docs/packaging/android.md`, route `/.well-known/assetlinks.json` trong `core/platform.js`
(chỉ thêm đoạn này) + test của route, tệp `config/android-assetlinks.json` (công khai: tên gói + dấu vân tay SHA-256 của khóa ký).

1. Hai app TWA: `vn.bonedoc.staff` "Bonedoc Nhân viên" mở `<url>/m/` (biểu tượng `web/public/m-icon-*`), `vn.bonedoc.patient` "Bonedoc" mở `<url>/app` (biểu tượng `app-icon-*`).
   Thông báo đẩy qua Chrome (DelegationService, quyền POST_NOTIFICATIONS Android 13+), màn chờ, màu thương hiệu, mở liên kết ngoài máy chủ bằng trình duyệt.
2. Địa chỉ: TWA cần địa chỉ cố định lúc dựng (để Chrome xác minh Digital Asset Links). Có `--url` thì dựng bản phát hành cho địa chỉ đó.
   Không có thì dựng bản thử `--dev` mở `http://10.0.2.2:3000` (máy ảo Android trỏ về máy này), ghi rõ không dùng phát hành.
3. Ký: khóa phát hành `%USERPROFILE%\.bonedoc-signing\android-release.jks` + tệp mật khẩu cạnh nó (mật khẩu ngẫu nhiên), tạo lần đầu bằng `keytool`.
   Ghi dấu vân tay vào `config/android-assetlinks.json`; máy chủ trả `GET /.well-known/assetlinks.json` từ tệp đó (404 khi không có, `application/json`, cache 1 giờ).
4. Công cụ có sẵn trên máy: Android SDK `%LOCALAPPDATA%\Android\Sdk` (build-tools 34.0.0, 36.0.0; platforms android-34, android-37.0; emulator; system-images),
   Android Studio (JBR = OpenJDK 25 ở `C:\Program Files\Android\Android Studio\jbr`), Oracle Java 25, Gradle 8.0 / 8.5 / 8.6 / 8.9 / 9.6 trong
   `%USERPROFILE%\.gradle\wrapper\dists`, bộ đệm Gradle có AGP 8.1.2 và 8.5.0. Gradle 8.x không chạy trên Java 25: chọn Gradle 9.x + AGP tương thích (tải),
   hoặc tải JDK 21 vào `release/.cache` để dùng AGP 8.5 + Gradle 8.9. Tự chọn, ghi lý do.
5. Kiểm: `apksigner verify --print-certs`, `aapt2 dump badging` (gói, tên, versionCode = `version().code`, minSdk, quyền); nếu được thì cài lên máy ảo
   (`emulator -no-window`), mở app, chụp màn hình bằng `adb exec-out screencap -p` (máy chủ thử riêng trên cổng khác, không dùng cổng 3000).

## Nhóm WI: Windows

Sở hữu: `packaging/windows/**`, `scripts/build-windows.js`, `tests/pkg-windows.test.js`, `docs/packaging/windows.md`.

1. App khách `Bonedoc.exe`: C# biên dịch bằng `C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe` (có sẵn, không NuGet). Mở `<máy chủ>/` bằng Microsoft Edge chế độ app
   (`--app=`, hồ sơ riêng `%LOCALAPPDATA%\Bonedoc\Edge`), không có Edge thì Chrome, không có nữa thì trình duyệt mặc định. Lần đầu (hoặc `Bonedoc.exe --cai-dat`) hỏi địa chỉ
   máy chủ (điền sẵn `--url` lúc dựng), lưu `%APPDATA%\Bonedoc\settings.json`. Biểu tượng `.ico` (tạo từ `scripts/gen-app-icons.js`), thông tin phiên bản (thuộc tính assembly).
   Có chế độ `--in-lenh` chỉ in lệnh sẽ chạy (để test, không mở cửa sổ).
2. `Bonedoc-<ver>-Windows-Setup.exe` (IExpress `C:\Windows\System32\iexpress.exe`, có sẵn): cài cho người dùng hiện tại (không cần quyền quản trị) vào
   `%LOCALAPPDATA%\Programs\Bonedoc`, lối tắt Start Menu + màn hình nền, mục gỡ cài đặt (HKCU).
3. `Bonedoc-Server-<ver>-Windows-Setup.exe` (IExpress): Node chính thức (`nodeDist({ platform: 'win', arch: 'x64' })`) + `stageServer()`; xin quyền quản trị;
   cài vào `C:\Bonedoc` (`app\`, `node\`, `data\`, `secrets\`, `logs\`); lần đầu tạo khóa dữ liệu, khóa sao lưu, tệp môi trường ở `secrets\` (quyền chỉ SYSTEM + Administrators);
   đăng ký dịch vụ bằng `deploy/windows/install-service.ps1`; mở `http://127.0.0.1:3000/platform`. Cài lại = nâng cấp (giữ data, secrets). Có kịch bản gỡ.
   IExpress làm phẳng thư mục: đóng một `payload.zip` + kịch bản giải nén.
4. Kiểm: dựng cả hai; chạy bộ cài máy chủ ở chế độ thử (thư mục đích tạm, không đăng ký dịch vụ), chạy máy chủ đã giải nén trên cổng khác với dữ liệu tạm, `GET /platform` 200;
   app khách `--in-lenh` in đúng lệnh Edge.

## Nhóm ML: macOS + Linux

Sở hữu: `packaging/macos/**`, `packaging/linux/**`, `scripts/build-macos.js`, `scripts/build-linux.js`, `tests/pkg-macos.test.js`, `tests/pkg-linux.test.js`,
`docs/packaging/macos.md`, `docs/packaging/linux.md`.

1. macOS: `Bonedoc.app` (`Info.plist` bundle `vn.bonedoc.desktop`, `Contents/MacOS/Bonedoc` là kịch bản shell, biểu tượng `.icns` có ảnh PNG 16-1024 tạo từ
   `scripts/gen-app-icons.js`). Lần đầu hỏi địa chỉ máy chủ bằng `osascript`, lưu `~/Library/Application Support/Bonedoc/`; mở bằng Chrome / Edge chế độ app nếu có,
   không thì trình duyệt mặc định.
2. `Bonedoc-<ver>-macOS.dmg`: máy này không có `hdiutil`. Dùng ảnh đĩa ISO 9660 + Rock Ridge (macOS mở được như ổ đĩa) dựng bằng `tar.exe` (bsdtar 3.8, libarchive)
   từ danh sách mtree để đặt quyền chạy (0755) và lối tắt `Applications -> /Applications`; thêm bản `.zip`. Ghi rõ trong tài liệu: đây là ảnh ISO đặt đuôi `.dmg`;
   DMG chuẩn (UDIF) có ký và công chứng cần máy Mac + Apple Developer ID.
3. Linux: `bonedoc-server_<ver>_amd64.deb` (Node chính thức linux-x64 + `stageServer()` vào `/opt/bonedoc`, dịch vụ systemd từ `deploy/bonedoc.service`,
   `/etc/bonedoc/bonedoc.env` là conffile, `postinst` tạo người dùng hệ thống `bonedoc`, thư mục dữ liệu 0700, khóa dữ liệu và khóa sao lưu trên máy đích,
   `prerm` / `postrm` dừng dịch vụ, không xóa dữ liệu), và `bonedoc-server-<ver>-linux-x64.tar.gz` (cùng nội dung + `install.sh`).
   Dựng `.deb` bằng Node (`ar` + `tar.gz` qua bsdtar với mtree: uid/gid 0, quyền đúng). Không có `dpkg` trên máy này: test đọc lại cấu trúc `.deb` (thứ tự thành viên,
   `control`, quyền tệp trong `data.tar.gz`).
