# App Android (Nhân viên + Bệnh nhân)

Hai app Android có sẵn giao diện bên trong (bản React đã dựng, ở `assets/web/`). App chỉ gọi máy chủ phòng khám để lấy dữ liệu (`/api/...`). Có camera (quét mã, chụp ảnh giao hàng), vị trí, chọn tệp, tải tệp. Mọi yêu cầu vẫn đúng địa chỉ máy chủ nên đăng nhập, cookie, CSP như bản web. Mở app, app hỏi `GET /api/platform/public/build`: khác bản giao diện trong app thì lấy giao diện từ máy chủ (nên cập nhật app); không tới được máy chủ thì vẫn mở giao diện trong app.

Chưa có thông báo đẩy khi app đóng (WebView của Android không có Web Push). Cần thông báo đẩy thì dựng bằng `--twa`: cách cũ, mở web trong Chrome (Trusted Web Activity), giao diện tải từ máy chủ.

| App | Tên gói | Mở | Tệp ra |
|---|---|---|---|
| Bonedoc Nhân viên | `vn.bonedoc.staff` | `<máy chủ>/m/` | `release/Bonedoc-NhanVien-<ver>.apk` (+ `.aab`) |
| Bonedoc (người bệnh) | `vn.bonedoc.patient` | `<máy chủ>/app` | `release/Bonedoc-BenhNhan-<ver>.apk` (+ `.aab`) |

Cần Android 7.0 trở lên (minSdk 24) và Android System WebView (có sẵn). Địa chỉ máy chủ ghi vào app lúc dựng; khi không tới được máy chủ, trang báo lỗi có nút "Đổi địa chỉ máy chủ". App chỉ mở máy chủ Bonedoc: địa chỉ mới phải trả lời đúng `GET /api/platform/public/build` mới được lưu; địa chỉ trả lời mà không phải Bonedoc (trang web khác, 404, chuyển hướng) thì app không mở, chỉ hiện "Đây không phải máy chủ Bonedoc".

## Dựng

```powershell
# Bản phát hành: bắt buộc địa chỉ https
node scripts/build-android.js --url https://phongkham.vn
# Bản thử cho máy ảo Android: mở http://10.0.2.2:3000 (10.0.2.2 là máy này nhìn từ máy ảo). KHÔNG dùng phát hành.
node scripts/build-android.js --dev
# Thêm --twa để dựng cách cũ (Chrome, có thông báo đẩy)
```

Hoặc qua lệnh chung: `node scripts/build-packages.js --url https://phongkham.vn --only android`.

Bản thử có hậu tố `.dev` ở tên gói, tên app có chữ "(thử)", tệp ra có `-dev` ở cuối và không có `.aab`. Vì là `http`, Chrome không xác minh được liên kết nên app hiện thanh địa chỉ (đúng như dự kiến).

Lưu ý: tệp `Bonedoc-*-0.1.0.apk` hiện có trong `release/` được dựng cho địa chỉ thử `https://bonedoc.example` để kiểm công cụ. Muốn phát hành thật, chạy lại với `--url` của phòng khám.

Công cụ đã chọn (thử thật trên máy này): Gradle 9.6.0 + Android Gradle Plugin 9.5.3 chạy thẳng trên JDK 25 (Oracle Java 25 hoặc JBR của Android Studio). Lý do: không phải tải JDK 21, và chạy đúng ngay lần đầu. Gradle 8.x không chạy trên Java 25 nên không dùng. Script tìm Gradle 9.6.0 trong `%USERPROFILE%\.gradle\wrapper\dists`; không có thì tải bản chính thức từ services.gradle.org vào `release/.cache`, kiểm SHA-256 do Gradle công bố. Dự án không chứa Gradle wrapper jar. Thư viện (`androidbrowserhelper` 2.8.0, `locationdelegation` 1.1.2, AGP) tải từ Google Maven lần đầu, sau đó nằm trong `%USERPROFILE%\.gradle`. Lần đầu AGP có thể tự cài thêm "Android SDK Platform 36" vào SDK (giấy phép đã chấp nhận sẵn trên máy này).

Mã nguồn: `packaging/android/` (mặc định: một lớp Java `MainActivity`, chỉ Android SDK, không thư viện ngoài) và `packaging/android-twa/` (`--twa`: thư viện `androidbrowserhelper`, lớp `DelegationService` để thêm vị trí). Script sao dự án vào `release/.work/`, ghi tên gói / địa chỉ / màu / biểu tượng, dựng, ký, rồi tự kiểm dấu vân tay bằng `apksigner`.

## Khóa ký (QUAN TRỌNG)

- Lần dựng đầu tạo khóa phát hành: `%USERPROFILE%\.bonedoc-signing\android-release.jks` (RSA 4096, hạn khoảng 27 năm, bí danh `bonedoc`) và mật khẩu ngẫu nhiên ở `android-release.pass` cùng thư mục. Hai tệp chỉ người dùng hiện tại đọc được. Chúng nằm NGOÀI dự án và không bao giờ vào git.
- **Sao lưu cả hai tệp** (thư mục `.bonedoc-signing`) vào chỗ an toàn ngoài máy này (ổ USB cất tủ, kho mật khẩu). **Mất khóa là không cập nhật được app đã cài**: phải gỡ app, cài lại gói mới có khóa mới, và với Google Play là không đưa được bản cập nhật. Lộ khóa thì người khác ký được app giả mạo.
- Dấu vân tay công khai của khóa (SHA-256) được ghi vào `config/android-assetlinks.json`. Tệp này không chứa bí mật và được commit cùng mã nguồn. Dấu vân tay hiện tại: `5E:C8:1F:39:B3:E2:D7:FB:43:80:8C:20:B6:98:34:72:3A:C0:A8:A8:4A:E6:1E:B8:F9:F3:93:AC:24:48:C7:CE`.
- Dùng Google Play App Signing thì Google giữ khóa phân phối riêng; lúc đó thêm dấu vân tay "App signing key certificate" lấy trong Play Console vào `config/android-assetlinks.json` (thêm vào mảng `sha256_cert_fingerprints` của cả hai gói).

## Đặt `assetlinks.json` trên máy chủ thật

Chrome chỉ bỏ thanh địa chỉ khi `https://<máy chủ>/.well-known/assetlinks.json` khai đúng tên gói và dấu vân tay của app. Máy chủ Bonedoc tự trả đường dẫn này (`application/json`, cache 1 giờ) từ `config/android-assetlinks.json`; không có tệp thì trả 404. Việc cần làm:

1. Triển khai bản máy chủ có tệp `config/android-assetlinks.json` (có sẵn sau lần dựng đầu).
2. Kiểm: `curl https://phongkham.vn/.well-known/assetlinks.json` phải ra JSON có hai gói `vn.bonedoc.staff`, `vn.bonedoc.patient`.
3. Proxy HTTPS phía trước (nginx, Caddy...) phải chuyển đường dẫn `/.well-known/` về máy chủ Bonedoc, không chặn.
4. Địa chỉ phải là `https` có chứng chỉ hợp lệ, đúng tên miền đã dựng vào app.

Nếu sai, app vẫn chạy nhưng hiện thanh địa chỉ của Chrome. Xóa dữ liệu Chrome hoặc cài lại app sau khi sửa vì Chrome nhớ kết quả xác minh.

## Cài APK ngoài cửa hàng

1. Chép `Bonedoc-NhanVien-<ver>.apk` hoặc `Bonedoc-BenhNhan-<ver>.apk` sang điện thoại (cáp, Zalo, thư, tải từ trang web của phòng khám).
2. Mở tệp. Android hỏi cho phép "cài ứng dụng không rõ nguồn" cho trình mở tệp: bấm Cài đặt, bật cho phép, quay lại.
3. Nếu Play Protect cảnh báo "ứng dụng chưa được xác minh": chọn "Cài đặt dù sao". Đây là cảnh báo thường gặp với app không qua Google Play.
4. Mở app, cho phép thông báo khi được hỏi (Android 13 trở lên).

Từ máy tính, có `adb`: `adb install -r Bonedoc-NhanVien-<ver>.apk`.

Cập nhật: cài bản mới đè lên (cùng khóa ký, `versionCode` tăng theo số commit). Gỡ: Cài đặt > Ứng dụng > Bonedoc > Gỡ. Dữ liệu phòng khám nằm trên máy chủ nên không mất.

## Đưa lên Google Play

Cần việc của người thật, không làm tự động được:

1. Tài khoản nhà phát triển Google Play (phí đăng ký một lần 25 USD, xác minh danh tính hoặc tổ chức).
2. Tạo app trong Play Console, tải tệp `.aab` (không phải `.apk`) lên một kênh thử nội bộ trước. Dùng bản `.aab` dựng bằng `--url` thật.
3. Bật Play App Signing; thêm dấu vân tay do Play cấp vào `config/android-assetlinks.json` như mục trên, triển khai lại máy chủ.
4. Điền mô tả, ảnh chụp màn hình, chính sách quyền riêng tư (app xử lý dữ liệu sức khỏe: cần trang chính sách rõ ràng) và biểu mẫu "An toàn dữ liệu". Thông báo, vị trí cần giải thích mục đích.
5. Mỗi bản cập nhật tăng `versionCode` (tự động theo số commit). `targetSdk` hiện là 35; Google nâng yêu cầu hằng năm, cập nhật `packaging/android/app/build.gradle` khi cần.

## Kiểm đã làm

- `node --test tests/pkg-android.test.js`: sinh cấu hình, route `assetlinks.json` (404 khi không có hoặc hỏng, 200 JSON cache 1 giờ, loại trường lạ), mẫu dự án không có khóa, `apksigner verify`, `aapt2 dump badging` (gói, `versionCode`, minSdk 24, quyền, nhãn), `.aab`.
- Máy ảo `Medium_Phone` (API 37, Google Play): cài cả hai APK bản thử, mở app, Chrome mở `http://10.0.2.2:3000/app`, thanh trạng thái xanh theo màu thương hiệu. Lần thử đầu app bị tắt ngay (thiếu `ManageDataLauncherActivity` và đường dẫn `files/twa_splash` trong FileProvider); đã sửa trong `packaging/android/`.
- Chưa thử: bản `https` có xác minh liên kết (cần máy chủ thật có chứng chỉ), thông báo đẩy và vị trí trên máy thật.
