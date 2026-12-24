cảm ơn anh zai đẫ hỗ trợ em trong việc code cái này
collab with hieunghi
# Phần mềm quản lý phòng khám

Nhiều phòng khám trên một nền tảng. Mỗi phòng khám có CSDL SQLite riêng (`data/tenants/<MÃ>/clinic.db`) và khóa dữ liệu riêng.
Bệnh nhân dùng chung một **app bệnh nhân** (`/app`) cho mọi phòng khám trên nền tảng. Đối tác chẩn đoán hình ảnh có cổng riêng để tải ảnh CT, MRI.
Nhân viên có **app điện thoại theo vai trò** (`/m`): tiếp tân, bác sĩ, điều dưỡng, kỹ thuật viên, dược sĩ, quản lý.

| Phần | Công nghệ | Thư viện ngoài |
|---|---|---|
| Máy chủ (`server.js`, `core/`, `modules/`, `platform/`) | Node.js >= 22.5 (khuyên Node 24), `node:sqlite` | Không có |
| Giao diện (`web/`) | React 19, dựng bằng Vite 8 | `react`, `react-dom` (Vite chỉ dùng khi dựng) |

## Chạy trên máy

```powershell
cd U:\baichientruong
node server.js
```

- Trang giới thiệu phần mềm: http://127.0.0.1:3000 (gốc luôn là trang giới thiệu, có nút **Đăng nhập**).
- Phòng khám: http://127.0.0.1:3000/quan-ly (mã phòng khám + tên đăng nhập + mật khẩu, thêm mã 2FA nếu đã bật). `/dang-nhap` cũng chuyển tới đây.
- App bệnh nhân: http://127.0.0.1:3000/app (số điện thoại hoặc email + mã, hoặc mật khẩu nếu đã đặt). Khi chạy thử với `DEV_OTP=1`, mã hiện ngay trên màn hình.
- App nhân viên trên điện thoại: http://127.0.0.1:3000/m (cùng tài khoản nhân viên; mỗi vai trò một app).
- Cổng quản trị nền tảng: http://127.0.0.1:3000/platform (tài khoản `sysadmin`).
- Lần đầu, mật khẩu `sysadmin` nằm trong `data/sysadmin-initial-password.txt`. Đăng nhập, đổi mật khẩu, bật 2FA, rồi xóa tệp đó.
- Dữ liệu mẫu (chỉ để chạy thử, dừng máy chủ trước): `node scripts/seed-platform-demo.js`. Mật khẩu chung `Demo@12345`.
  - PK001: `chu_pk` (chủ), `admin_kv1..3`, `bacsi_kv1..3`, `tieptan_kv1..3`, `duocsi_kv1..3`, `thungan_kv1..3`, `giaohang_kv1..3`, `ktv_kv1`, `dieuduong_kv1`, `quanly_kv1`, `ketoan_kv1`, `nhansu_kv1`, `doitac_nhathuoc`, `doitac_vanchuyen`, `doitac_cdha` (trung tâm chẩn đoán hình ảnh: tiếp nhận), `bsdoc_cdha` (bác sĩ đọc phim của trung tâm).
  - PK002: `chu_pk2`, `bacsi_pk2`, `tieptan_pk2`.
  - Bảng giá mẫu có thêm dịch vụ CT, MRI (`CT01`, `CT02`, `MR01`, `MR02`) để thử gửi ca cho đối tác.
  - Đăng nhập bằng email / SĐT: `chu_pk@bonedoc.vn` hoặc `0900000001` (chủ PK001), `bacsi_kv1@bonedoc.vn` hoặc `0900000002`.
  - App người bệnh (sau `node scripts/seed-patient-demo.js` khi máy chủ đang chạy): SĐT `0912345678` (mã thử hiện trên màn hình).
- Quên mật khẩu: `node scripts/reset-password.js <tên> --clinic PK001` (hoặc `--platform` cho sysadmin).
- **Khóa chủ** khi chạy thử nằm ở `C:\Users\<tên>\.clinic\secret.key` (Windows) hoặc `~/.clinic/secret.key`. Đừng xóa thư mục `.clinic`:
  mất tệp này là không mở được dữ liệu đã mã hóa. Máy chủ thấy khóa không khớp dữ liệu thì dừng và báo cách sửa (khôi phục tệp, kể cả từ Thùng rác).

Máy chủ phục vụ giao diện đã dựng trong `web/dist/`. Thư mục này không có trong git: sau khi tải mã về, dựng giao diện một lần (mục dưới).
Chưa dựng thì trang chủ báo cách dựng.

## App bệnh nhân và cổng đối tác

| Việc | Ở đâu |
|---|---|
| Đặt khám, lịch hẹn, số thứ tự, tái khám | App `/app`, tab Đặt khám, Trang chủ |
| Hồ sơ khám, kết quả, ảnh, đơn thuốc | App, tab Hồ sơ (kết quả hiện theo cài đặt của phòng khám) |
| Thuốc đang dùng, nhắc uống thuốc (.ics) | App, tab Thuốc |
| Liên kết hồ sơ phòng khám với app | Bệnh nhân quét QR trên phiếu/đơn thuốc; hoặc tiếp tân bấm "Liên kết tài khoản app" ở trang Bệnh nhân; hoặc tự liên kết khi check-in lịch đặt trên app |
| Chia sẻ tiền sử, thuốc đang dùng giữa phòng khám | App, Tài khoản > Chia sẻ (mặc định tắt). Bác sĩ thấy khung "Từ phòng khám khác" ở màn hình khám |
| Phát hành kết quả, cài đặt app | Trang nhân viên "Kết quả trên app bệnh nhân", "Cài đặt app bệnh nhân" |
| Gửi ca CT/MRI cho đối tác, nhận kết quả | Trang "CĐHA gửi đối tác"; đối tác đăng nhập như nhân viên, vào "Ca chụp" |
| Zalo OA chatbot (mô phỏng) | Trang "Zalo OA & chatbot" (thử chat, hội thoại, cấu hình, mẫu tin) |

Thiết kế và hợp đồng giữa các phần: `docs/WAVE3_BRIEF.md`, báo cáo từng nhóm `docs/wave3/*.md`, kế hoạch `docs/KE_HOACH_APP_BENH_NHAN.md`.

## App nhân viên trên điện thoại (`/m`)

| App | Vai trò | Việc chính |
|---|---|---|
| Tiếp tân | receptionist | Check-in bằng quét QR lịch hẹn/mã bệnh nhân/CCCD, đăng ký nhanh, hàng chờ gọi số, xác nhận lịch đặt online, liên kết app |
| Bác sĩ | doctor | Hàng chờ của tôi, xem nhanh lượt khám, mời vào khám, kết quả nguy kịch (xác nhận đã biết), kết quả mới, ảnh CĐHA, tái khám |
| Điều dưỡng | nurse | Bệnh nhân chờ đo sinh hiệu, nhập sinh hiệu (cảnh báo bất thường), dị ứng, thủ thuật |
| Kỹ thuật viên | technician | Lấy mẫu (mã vạch Code 128), quét mã mẫu, nhập và duyệt kết quả, tin LIS, danh sách chụp chiếu |
| Dược sĩ | pharmacist | Đơn chờ phát, phát thuốc (FEFO, thuốc kiểm soát 2 người), kiểm thuốc bằng quét mã vạch hộp thuốc, đóng gói đơn giao |
| Quản lý | owner, admin, manager | Số liệu hôm nay, mọi việc chờ duyệt gom một chỗ, cảnh báo |

- Cài vào màn hình chính (PWA, phạm vi `/m/`); thông báo đẩy bật ở màn hình Tôi (iPhone: cài app trước). Tin đẩy chỉ có chữ trung tính.
- Mất mạng: sinh hiệu, nhập kết quả, xác nhận đã biết được lưu mã hóa trên máy và tự gửi khi có mạng (chỉ gửi bằng phiên của đúng người).
  Check-in, phát thuốc, lấy mẫu, duyệt cần có mạng.
- Máy quét dùng camera (BarcodeDetector, không có thì bộ giải mã QR/mã vạch viết bằng JS); luôn có ô gõ tay.
- Thiết kế: `docs/WAVE4_BRIEF.md`, báo cáo từng nhóm `docs/wave4/*.md`, rà soát bảo mật `docs/wave4/REVIEW.md`.

### App đối tác (cũng ở `/m`, đăng nhập bằng tài khoản đối tác)

| App | Ai dùng | Việc chính |
|---|---|---|
| Ca chụp | Đối tác CĐHA (tiếp nhận / KTV chụp) | Nhận ca, quét phiếu hẹn `CDHA:<mã ca>`, hẹn giờ, chụp, tải ảnh từ điện thoại, đối soát |
| Đọc phim | Bác sĩ đọc phim của đối tác; bác sĩ phòng khám có quyền đọc CĐHA | Chờ đọc, xem ảnh, viết theo mẫu, nguy kịch, ký bằng tài khoản (CCHN còn hạn) |
| Mua thuốc | Nhà thuốc đối tác | Đặt hàng, theo dõi đơn, công nợ |
| Giao hàng | Đối tác vận chuyển; nhân viên giao hàng | Nhận hàng, mã nhận hàng, ảnh + chữ ký, thu hộ, nộp tiền |

- Vị trí trong đối tác (tiếp nhận / bác sĩ đọc phim), số CCHN và hạn CCHN: trang Tài khoản (quản trị).
- Tài khoản mẫu: `doitac_cdha` (tiếp nhận), `bsdoc_cdha` (bác sĩ đọc phim), `doitac_nhathuoc`, `doitac_vanchuyen`, `giaohang_kv1`.
- Thiết kế: `docs/WAVE5_BRIEF.md`, báo cáo `docs/wave5/*.md`.

## Trang web công khai

| Trang | Địa chỉ | Ghi chú |
|---|---|---|
| Trang web phòng khám | `/pk/<MÃ>` (vd. `/pk/PK001`), trang con `dich-vu`, `bac-si`, `lien-he` | Soạn và xuất bản ở menu "Trang web phòng khám" (quyền `site.manage`; phòng khám nhiều khu vực: chủ hoặc người quản lý mọi khu vực) |
| Trang phần mềm | `/phan-mem`, `bang-gia`, `dung-thu`, `bao-mat`, `dieu-khoan` | Đăng ký dùng thử hiện ở cổng `/platform`, mục "Đăng ký dùng thử" |
| Tải / cài app người bệnh | `/tai-app` (thêm `?pk=<MÃ>` để ghi tên phòng khám) | App cài từ trình duyệt (PWA). Bản trên Google Play / App Store chưa có |
| App người bệnh trên máy tính | `/app` | Màn hình từ 1024 px có điều hướng bên trái |

- Máy chủ trả sẵn tiêu đề, mô tả, canonical, JSON-LD cho máy tìm kiếm (`core/site-html.js`), có `/robots.txt` và `/sitemap.xml`.
- Thiết kế: `docs/WAVE6_BRIEF.md`; mô-đun: `docs/modules/site.md`, `docs/modules/marketing.md`, `docs/modules/getapp.md`; rà soát bảo mật `docs/wave6/REVIEW.md`.

## Gửi SMS

Một cổng SMS dùng chung (`platform/modules/sms.js`, tài liệu `docs/modules/sms.md`): mã đăng nhập app người bệnh, mã xác nhận đăng ký dùng thử,
mã nhận hàng giao thuốc, nhắc lịch / xác nhận đặt lịch / sắp đến lượt, chiến dịch CRM. Admin hệ thống xem trạng thái, mẫu tin, nhật ký, gửi thử
ở `/platform` mục "SMS"; hóa đơn dịch vụ SMS lập hằng tháng ở mục "Thuê bao & hóa đơn".
Chưa cấu hình nhà cung cấp thì mô phỏng (không gửi thật). Muốn gửi thật: đăng ký brandname và 12 mẫu tin với nhà cung cấp, đặt các biến `SMS_*` ở mục "Biến môi trường khi chạy thật".
Rà soát bảo mật: `docs/wave7/REVIEW.md`.

## Gửi email

Một cổng email dùng chung (`platform/modules/email.js`, tài liệu `docs/modules/email.md`), viết bằng `node:net` / `node:tls`, không thư viện ngoài.
Dùng cho mã đăng nhập, mã xác minh, mã đặt lại mật khẩu, mã xác nhận lại. Chỉ gửi theo mẫu; địa chỉ trong nhật ký đã che (`a*@x.vn`).
Chưa cấu hình thì mô phỏng (không gửi thật). Muốn gửi thật: có tài khoản SMTP (hoặc dịch vụ gửi thư qua HTTP), tên miền gửi có SPF, DKIM, DMARC, đặt các biến `EMAIL_*` / `SMTP_*` ở mục "Biến môi trường khi chạy thật".

## Đăng nhập bằng email hoặc số điện thoại, thông báo qua app (Đợt 8)

| Ai | Đăng nhập bằng | Ghi chú |
|---|---|---|
| Người bệnh (`/app`) | Số điện thoại HOẶC email, một ô | Mã gửi qua SMS hoặc email theo cái đã nhập; mật khẩu tùy chọn (Tài khoản > Bảo mật); quên mật khẩu thì đăng nhập bằng mã rồi đặt lại |
| Nhân viên, đối tác (`/`, `/m`) | Tên đăng nhập, email hoặc số điện thoại | Vẫn cần mã phòng khám và mật khẩu; tự sửa email / SĐT ở nút "Email, số điện thoại đăng nhập" trên thanh trên |

- Thông báo cho người bệnh (nhắc lịch, xác nhận đặt lịch, tái khám, danh sách chờ, sắp đến lượt, mã nhận thuốc, tin CRM) đi qua app trước; chưa có app mới gửi SMS.
  Cài đặt "Kênh thông báo cho người bệnh" ở trang Tái khám: `app_then_sms` (mặc định), `app_only`, `sms_only`. Mã nhận thuốc luôn có SMS dự phòng.
- Người bệnh tự ngừng nhận tin khuyến mãi ở Tài khoản > Tin khuyến mãi; bật lại tại phòng khám.
- Thiết kế: `docs/WAVE8_BRIEF.md`; mô-đun: `docs/modules/patient.md`, `docs/modules/email.md`; rà soát bảo mật `docs/wave8/REVIEW.md`.

## Trang SEO, hướng dẫn sử dụng, cấu hình (Đợt 9)

| Phần | Ở đâu | Ghi chú |
|---|---|---|
| Trang phần mềm | `/phan-mem/tinh-nang[/<nhóm>]`, `/phan-mem/giai-phap/<loại>`, `/phan-mem/hoi-dap`, `/phan-mem/bai-viet[/<bài>]` | Bài viết soạn ở `/platform` mục "Bài viết" (3 bài mẫu: xóa trước khi chạy thật) |
| Trang phòng khám | `/pk/<MÃ>/dich-vu/<dịch vụ>`, `/bac-si/<người>`, `/tin[/<tin>]` | Tab "SEO và tìm kiếm" trong trình soạn; slug cũ chuyển 301 |
| Hướng dẫn sử dụng | `/huong-dan[/<nhóm>[/<bài>]]` | Bài Markdown ở `docs/guide/` (định dạng: `docs/guide/README.md`); nút "?" ở mọi app mở đúng bài |
| Khảo sát | `/khao-sat/<MÃ>/<mã phiếu>` | Dùng một lần, hết hạn 14 ngày, không cho máy tìm kiếm |
| Thiết lập phòng khám | menu "Thiết lập phòng khám" (`adm_setup`) | 19 việc có trạng thái; thẻ "Còn N việc thiết lập" trên Tổng quan |
| Cấu hình hệ thống | `/platform` mục "Cấu hình hệ thống" | Đạt / Thiếu / Cảnh báo cho từng biến và dịch vụ; sửa thông tin công ty ngay trên trang |
| Sao lưu tự động | trang Sao lưu (chỉ chủ) | Mỗi giờ hoặc mỗi ngày, giữ N bản; lỗi hoặc quá hạn thì cảnh báo, email, thông báo đẩy |
| PDF | Hợp đồng LĐ, phiếu lương (sau khi chốt kỳ), nút "Tải PDF" ở các báo cáo (tối đa 5.000 dòng), hồ sơ bảo hiểm | `core/pdf.js` tự viết, phông Be Vietnam Pro (OFL) ở `assets/fonts/`; PDF có mật khẩu AES-256, mật khẩu do người dùng tự đặt |
| Nhắc thuốc | Trang Tái khám mục "Sắp hết thuốc"; ô "Đơn dài ngày" ở phiếu khám; app người bệnh: thông báo đẩy đúng giờ uống | Qua app trước, chưa có app thì SMS mẫu `refill_remind`; tin không có tên thuốc, tên bệnh |
| Hướng dẫn cho admin hệ thống | `/platform` mục "Hướng dẫn" | Bài vận hành và quản trị hệ thống không hiện ở trang công khai |

- Máy chủ trả sẵn nội dung chính của trang công khai (máy tìm kiếm và người tắt JavaScript đọc được), JSON-LD, sitemap có `lastmod`.
- Bộ chạy định kỳ trong máy chủ (`platform/modules/sched.js`) mỗi 5 phút: sao lưu tự động, gửi báo cáo theo lịch. `SCHED_OFF=1` tắt.
- Triển khai: `deploy/` (`.env.example`, Caddy, nginx, systemd, dịch vụ Windows, chép bản sao lưu ra ngoài máy) và `docs/VAN_HANH.md`.
- Bác sĩ đọc phim của đối tác CĐHA chỉ ký được ca thuộc phạm vi hành nghề đã khai (trang Người dùng, nút "Phạm vi đọc phim").
- Máy chủ không khởi động nếu khóa chủ không khớp dữ liệu (không tự tạo khóa mới đè lên).
- Giờ hiển thị: cột lưu giờ UTC (`CURRENT_TIMESTAMP`, ISO có `Z`) hiện theo giờ Việt Nam (`web/src/lib/format.js`, `core/time.js`).
- Thiết kế: `docs/WAVE9_BRIEF.md`; mô-đun: `docs/modules/guide.md`, `docs/modules/blog.md`, `docs/modules/pdf.md`, `docs/modules/site.md`, `docs/modules/marketing.md`; rà soát bảo mật `docs/wave9/REVIEW.md`.

## Bản cài cho thiết bị (Đợt 10)

`node scripts/build-packages.js --url https://ten-mien.vn` dựng vào `release/`: app Android (`.apk`, `.aab`, chạy bằng Chrome như PWA),
app Windows (`.exe`, mở bằng Edge chế độ app), bộ cài máy chủ Windows (`.exe`, có sẵn Node), app macOS (`.dmg`, `.zip`), máy chủ Linux (`.deb`, `.tar.gz`).
iPhone dùng PWA (chưa có `.ipa`: cần máy Mac + tài khoản Apple Developer). Chưa ký số nên Windows / macOS cảnh báo ở lần mở đầu.
Khóa ký Android nằm ở `%USERPROFILE%\.bonedoc-signing\` (sao lưu riêng). Chi tiết: `docs/PACKAGING.md`.

## Giao diện React (`web/`)

PowerShell chặn `npm.ps1`, nên gõ `npm.cmd` thay cho `npm`.

```powershell
cd U:\baichientruong\web
npm.cmd ci              # cài react, react-dom, vite (lần đầu)
npm.cmd run build       # dựng ra web/dist, máy chủ tự dùng bản mới (tải lại trang)
npm.cmd run dev         # chạy thử khi sửa: http://127.0.0.1:5173, chuyển /api sang máy chủ ở cổng 3000
```

| Thư mục | Nội dung |
|---|---|
| `web/src/shell/` | Khung: đăng nhập, 2FA, đổi mật khẩu, thanh bên, tiêu đề trang |
| `web/src/lib/` | Gọi API, định dạng, form, hook, điều hướng, phiên, tải tệp, in |
| `web/src/ui/` | Thành phần dùng chung (nút, bảng, hộp thoại, thẻ, icon...) |
| `web/src/pages/<khóa>.jsx` | Mỗi mục menu một trang; thư mục con là mã dùng chung của nhóm trang |
| `web/src/platform/` | Cổng quản trị nền tảng `/platform` |
| `web/src/patient/` + `web/patient.html` | App bệnh nhân `/app`: màn hình `screens/<khóa>.jsx` (mở bằng `#<khóa>`), thẻ trang chủ `cards/<khóa>.jsx` |
| `web/src/staff/` + `web/staff.html` | App nhân viên `/m`: app theo vai trò `apps.js`, màn hình `screens/<khóa>.jsx` (tiền tố `tt_`, `bs_`, `dd_`, `ktv_`, `ds_`, `ql_`) |
| `web/src/ui/scan/` | Máy quét mã bằng camera, bộ giải mã QR/EAN/Code 128, đọc mã GS1 hộp thuốc |
| `web/src/lib/push.js`, `outbox.js` | Thông báo đẩy (nhân viên, bệnh nhân); hộp thư đi khi mất mạng |
| `web/public/` | Tệp tĩnh: biểu tượng, tệp kê khai và service worker của app bệnh nhân (cài như ứng dụng) |
| `web/src/ui/dicom/` | Bộ đọc và trình xem ảnh DICOM (không thư viện) |
| `web/src/standalone/` + `web/modules/*.html` | Trang công khai: kiosk, theo dõi lượt, TV hàng chờ, đặt lịch online |

Thêm trang: tạo `web/src/pages/<khóa>.jsx` (khóa = `key` trong `menu` của module máy chủ). Khung tự nạp theo khóa.
Hướng dẫn viết trang và bảng đổi từ giao diện cũ: `docs/REACT_BRIEF.md`.

## Kiểm thử

```powershell
node scripts/test-all.js                                                            # TẤT CẢ: kiểm thử máy chủ, mọi trang, điện thoại, mọi kịch bản
$f = Get-ChildItem tests\*.test.js | % FullName; node --test --no-warnings @f      # máy chủ + hàm giao diện
node scripts/ui-check.js --build --platform                                         # mở mọi trang bằng Chrome không đầu
node scripts/ui-check.js --build --users none --flow scripts/ui-flows/auth.js        # một kịch bản thao tác
```

Kiểm thử app bệnh nhân (chế độ nền tảng, OTP mô phỏng): `tests/pa_helper.js`. Kịch bản app bệnh nhân dùng `scripts/ui-flows/_lib/patient.js`.
Tệp DICOM thử: `tests/fixtures/dicom.js`.

`scripts/ui-check.js` dựng giao diện vào thư mục tạm, chạy máy chủ tạm với dữ liệu mẫu riêng, đăng nhập từng vai trò,
mở từng mục menu, ghi lỗi (console, API, trang hỏng) và chụp ảnh. Không đụng `data/` thật. Tham số: đầu tệp.
Kịch bản thao tác của từng nhóm trang: `scripts/ui-flows/*.js`.

## Module máy chủ

| Module | Tệp | Tài liệu |
|---|---|---|
| Lõi: đăng nhập, 2FA, phân quyền, khu vực, liên khu vực, mã hóa | `core/` | `docs/DEV_BRIEF.md`, `docs/KE_HOACH_NEN_TANG.md` |
| Nền tảng: phòng khám, gói cước, thuê bao, hóa đơn, DPA | `core/platform.js`, `platform/modules/` | `docs/modules/platform.md` |
| Tiếp đón, đăng ký khám, lịch hẹn, tái khám, hàng chờ | `modules/reception.js` | `docs/modules/reception.md` |
| Khám bệnh, bệnh án, kê đơn, cận lâm sàng | `modules/clinical.js` | `docs/modules/clinical.md` |
| Kho thuốc, nhà cung cấp, đối tác, bán buôn | `modules/pharmacy.js` | `docs/modules/pharmacy.md` |
| Giao thuốc, ảnh xác nhận, COD | `modules/delivery.js` | `docs/modules/delivery.md` |
| Thu phí, hóa đơn điện tử, BHYT, sổ quỹ, sổ cái | `modules/finance.js` | `docs/modules/finance.md` |
| Nhân sự, chấm công, tiền lương | `modules/hr.js` | `docs/modules/hr.md` |
| Quản trị, báo cáo, dữ liệu cá nhân, sao lưu | `modules/admin.js` | `docs/modules/admin.md` |
| Khách hàng (CRM) | `modules/crm.js` | `docs/modules/crm.md` |
| Thuê bao của chủ phòng khám | `modules/subscription.js` | `docs/modules/platform.md` |
| Tài khoản bệnh nhân (lõi): OTP, phiên, hồ sơ người nhà, thông báo | `platform/modules/patient.js` | `docs/WAVE3_BRIEF.md` mục 4 |
| Liên kết hồ sơ, xuất/xóa dữ liệu | `platform/modules/patient_link.js`, `modules/pa_link.js` | `docs/modules/pa_link.md` |
| Đặt khám qua app, số thứ tự, tái khám | `platform/modules/patient_booking.js`, `modules/pa_booking.js` | `docs/modules/pa_booking.md` |
| Hồ sơ, kết quả, phát hành kết quả | `platform/modules/patient_records.js`, `modules/pa_records.js` | `docs/modules/pa_records.md` |
| Thuốc, nhắc uống thuốc | `platform/modules/patient_meds.js`, `modules/pa_meds.js` | `docs/modules/pa_meds.md` |
| Chia sẻ giữa phòng khám | `platform/modules/patient_share.js`, `modules/pa_share.js` | `docs/modules/pa_share.md` |
| Đối tác chẩn đoán hình ảnh (CT, MRI) | `modules/imaging.js` | `docs/modules/imaging.md` |
| Zalo OA chatbot | `modules/zalobot.js` | `docs/modules/zalobot.md` |
| Trợ lý AI + RAG + MCP | `platform/modules/ai.js`, `modules/ai.js` | `docs/modules/ai.md` |
| Thông báo đẩy (Web Push, nguồn tin theo vai trò) | `modules/push.js`, `modules/push/`, `platform/modules/patient_push.js` | `docs/modules/push.md` |
| App điện thoại: điều dưỡng, dược sĩ (mã vạch thuốc), quản lý (việc chờ duyệt) | `modules/m_dd.js`, `modules/m_ds.js`, `modules/m_ql.js` | `docs/modules/m_ds.md`, `docs/modules/m_ql.md` |
| Thiết lập phòng khám, cài đặt có kiểu | `modules/setup.js`, `modules/setup/` | `docs/guide/quan-tri/thiet-lap-phong-kham.md` |
| Hướng dẫn sử dụng `/huong-dan` | `platform/modules/guide.js`, `platform/modules/guide/` | `docs/modules/guide.md` |
| Bài viết, trang phần mềm | `platform/modules/blog.js`, `platform/modules/marketing/` | `docs/modules/blog.md`, `docs/modules/marketing.md` |
| Cấu hình hệ thống, thông tin công ty | `platform/modules/readiness.js` | `docs/guide/van-hanh/cau-hinh-he-thong.md` |
| Bộ chạy định kỳ | `platform/modules/sched.js` | `docs/modules/admin.md` |
| PDF tiếng Việt | `core/pdf.js`, `modules/_lib/report-pdf.js` (bảng báo cáo -> PDF) | `docs/modules/pdf.md` |
| Nhắc thuốc mạn tính sắp hết | `modules/clinical/refill.js` | `docs/guide/tiep-don/tai-kham-va-goi-lai.md` |
| Giờ Việt Nam cho CSV / PDF / email | `core/time.js` | `docs/VAN_HANH.md` mục 7 |

## Biến môi trường khi chạy thật

| Biến | Ý nghĩa |
|---|---|
| `NODE_ENV=production` | Cookie Secure, HSTS, bắt buộc 2FA cho chủ / quản trị / đối tác mua thuốc / sysadmin, bắt buộc có khóa mã hóa |
| `CLINIC_KEY` hoặc `CLINIC_KEY_FILE` | Khóa chủ (32 byte, 64 hex) bọc khóa dữ liệu của từng phòng khám. Giữ riêng, tách khỏi bản sao lưu. Mất khóa là mất dữ liệu đã mã hóa |
| `CLINIC_BACKUP_KEY` | Khóa mã hóa bản sao lưu (64 hex), khác `CLINIC_KEY` |
| `DATA_DIR` | Thư mục dữ liệu (mặc định `./data`): `platform.db`, `tenants/<MÃ>/clinic.db` |
| `PORT`, `HOST` | Cổng, địa chỉ lắng nghe (mặc định 3000, 127.0.0.1) |
| `WEB_DIST` | Thư mục giao diện đã dựng (mặc định `web/dist`) |
| `PLATFORM_ADMIN_PASSWORD` | Mật khẩu `sysadmin` lần đầu (không đặt thì tạo ngẫu nhiên, ghi vào `data/sysadmin-initial-password.txt`) |
| `PLATFORM_REQUIRE_2FA=1` | Bắt buộc 2FA cho cổng nền tảng cả khi không chạy production |
| `PLATFORM_IDLE_MINUTES`, `SESSION_IDLE_MINUTES` | Hết phiên khi không dùng (mặc định 30 phút) |
| `TRUST_PROXY=1` | Chỉ bật khi chạy sau MỘT lớp reverse proxy tin cậy (lấy IP cuối của `X-Forwarded-For`). Nhiều lớp (CDN + nginx): cấu hình proxy chuyển đúng IP người dùng, nếu không mọi giới hạn theo IP dùng chung |
| `HTTPS=1` | Báo đang chạy sau HTTPS (giống production về cookie, HSTS) |
| `MAX_BODY_BYTES` | Giới hạn thân yêu cầu (mặc định 2 MB) |
| `FINANCE_PAYGATE_SECRET`, `FINANCE_PAYGATE_MODE=live` | Khóa ký cổng thanh toán; `live` tắt chế độ giả lập |
| `FINANCE_BANK_WEBHOOK_SECRET` | Khóa xác thực thông báo chuyển khoản từ ngân hàng |
| `ZALO_WEBHOOK_SECRET` | Khóa xác thực webhook Zalo OA (CRM) |
| `ZALO_OA_SECRET_<MÃ>`, `ZALO_OA_APP_ID_<MÃ>`, `ZALO_OA_TOKEN_<MÃ>` | Chatbot Zalo OA của từng phòng khám: khóa ký webhook, app id, token gửi tin (chế độ live). Không lưu trong CSDL |
| `OTP_PROVIDER` | Nhà cung cấp gửi mã OTP giao thuốc (chưa đặt: mô phỏng) |
| `PATIENT_SESSION_DAYS`, `PATIENT_IDLE_DAYS` | Phiên app bệnh nhân (mặc định 30 ngày, hết khi không dùng 7 ngày) |
| `PATIENT_OTP_MOCK=1` | Cho phép OTP mô phỏng khi chạy thật (chỉ để thử). Chạy thật phải cấu hình nhà cung cấp SMS/Zalo, nếu không đăng nhập app bị chặn |
| `PUSH_SUBJECT` | Liên hệ trong khóa VAPID của thông báo đẩy, dạng `mailto:email-that@...` hoặc URL https. Chạy thật phải đặt (Apple/Mozilla có thể từ chối địa chỉ mẫu) |
| `PUSH_VAPID_PRIVATE` | (Tùy chọn) khóa riêng VAPID, base64url 32 byte. Không đặt thì suy ra cố định từ khóa chủ (đổi khóa chủ thì máy phải bật lại thông báo) |
| `PUSH_ALLOW_LOCAL=1` | CHỈ cho kiểm thử: nhận máy chủ đẩy giả `http://127.0.0.1`. Không bao giờ đặt khi chạy thật (luôn bị bỏ qua khi `NODE_ENV=production`) |
| `PUBLIC_URL` | Địa chỉ gốc công khai, vd. `https://bonedoc.vn` (canonical, sitemap, mã QR tải app, địa chỉ nhận trạng thái SMS). Chạy thật phải đặt: không có thì trang công khai bỏ canonical và `/sitemap.xml` trả 404 |
| `SMS_PROVIDER` + `SMS_BRANDNAME`, `SMS_ESMS_API_KEY`, `SMS_ESMS_SECRET_KEY`, `SMS_SPEEDSMS_TOKEN`, `SMS_HTTP_URL`, `SMS_HTTP_SECRET` | Nhà cung cấp SMS (`esms`, `speedsms`, `http`; mặc định `mock` không gửi thật). Chi tiết, giới hạn, mẫu tin cần đăng ký: `docs/modules/sms.md` |
| `SMS_ADS_OPTOUT` | Dòng từ chối nhận quảng cáo do nhà cung cấp cấp (vd. `Tu choi QC: soan TC gui 8079`). Gửi quảng cáo thật bắt buộc có |
| `EMAIL_PROVIDER` + `EMAIL_FROM`, `EMAIL_FROM_NAME`, `EMAIL_CLINIC_FROM_NAME` | Cách gửi email: `smtp`, `http` (mặc định `mock` không gửi thật); địa chỉ và tên người gửi. `EMAIL_CLINIC_FROM_NAME` (mặc định `{clinic}`) là tên thư của từng phòng khám, cùng địa chỉ gửi. Chi tiết: `docs/modules/email.md` |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS` | Máy chủ SMTP. `SMTP_SECURE`: `tls` (mặc định, cổng 465), `starttls` (cổng 587), `none` (chỉ máy thử) |
| `EMAIL_HTTP_URL`, `EMAIL_HTTP_SECRET` | Gửi qua dịch vụ HTTP (ký HMAC) thay cho SMTP |
| `GEMINI_API_KEY`, `GROQ_API_KEY`, `OPENAI_API_KEY`, `XAI_API_KEY` | Khóa AI (hoặc thêm ở `/platform` > **AI & RAG**). Nhiều khóa xoay vòng; chi tiết: `docs/modules/ai.md` |
| `AI_GEMINI_MODEL`, `AI_GROQ_MODEL`, `AI_OPENAI_MODEL`, `AI_XAI_MODEL` | Model cho từng nhà cung cấp; mặc định Gemini `gemini-3.5-flash-lite` |
| `AI_ALLOW_LOCAL=1` | CHỈ kiểm thử: cho nhà cung cấp AI cục bộ (không dùng khi chạy thật) |
| `EMAIL_DAILY_MAX`, `EMAIL_OTP_DAILY_MAX`, `EMAIL_TENANT_DAILY_MAX`, `EMAIL_ADDR_10MIN_MAX`, `EMAIL_ADDR_DAY_MAX` | Giới hạn gửi (mặc định 2000 / ngày, 1000 mã / ngày, 500 / phòng khám / ngày, 5 / địa chỉ / 10 phút, 20 / địa chỉ / ngày) |
| `DEV_OTP=1` | CHỈ máy thử / demo: trả mã OTP mô phỏng trong phản hồi để đăng nhập thử. Luôn bị bỏ qua khi chạy thật |
| `TRIAL_REQUIRE_OTP=1` | Bắt buộc mã SMS khi đăng ký dùng thử cả khi SMS đang mô phỏng (mặc định chỉ bắt buộc khi có nhà cung cấp thật) |
| `SCHED_OFF=1` | Tắt bộ chạy định kỳ (sao lưu tự động, báo cáo theo lịch, nhắc giờ uống thuốc). Chỉ dùng khi kiểm thử |
| `WORKERS` (1-8 hoặc `auto`) | Số tiến trình sau một cổng (mặc định 1). Việc nền chỉ tiến trình số 1 chạy; `kill -HUP` hoặc nút ở /platform khởi động lại cuốn chiếu. Xem docs/guide/quan-tri-he-thong/nhieu-tien-trinh-redis-gioi-han.md |
| `REDIS_URL` | Redis tùy chọn (`redis://` hoặc `rediss://`): bộ đếm giới hạn tốc độ, tin báo giữa tiến trình, khóa tiến trình chủ. Mất Redis thì tự chạy bộ nhớ nội bộ |
| `RL_MODE` / `RL_AUTH` / `RL_FORM` / `RL_API` / `RL_ALLOW` | Giới hạn tốc độ ở cổng vào (mặc định tự bật khi NODE_ENV=production; 20 / 30 / 600 mỗi phút mỗi IP; IP luôn được phép) |
| `SHARED_STATE=1` / `JOBS_OFF=1` | Nhiều bản riêng cùng thư mục dữ liệu: dùng kho chung runtime.db / không làm việc nền |
| `TZ=Asia/Ho_Chi_Minh` | Múi giờ của tiến trình (ranh giới ngày, giờ yên tĩnh, lịch sao lưu). Windows: đặt múi giờ máy là "SE Asia Standard Time". `/platform` > Cấu hình hệ thống báo khi lệch +07:00 |
| `SMS_TRIAL_OTP_DAILY_MAX` | Trần mã SMS đăng ký dùng thử mỗi 24 giờ (mặc định 1/5 trần mã chung), để bơm mã dùng thử không làm hết mã đăng nhập của người bệnh |

Danh sách đầy đủ có giải thích: `deploy/.env.example`. Kiểm nhanh khi chạy: `/platform` mục "Cấu hình hệ thống".

Bắt buộc đặt máy chủ sau HTTPS (nginx, Caddy, IIS...). Không mở cổng Node trực tiếp ra Internet.

Trước khi dùng thật: xóa tài khoản mẫu, xóa `data/*-initial-password.txt`, sao lưu `CLINIC_KEY` ở nơi riêng.

## Mã hóa và quyền hạn

- **Cột được mã hóa** (AES-256-GCM, khai báo ở `core/db.js` `ENCRYPTED`): CCCD; SĐT và SĐT người giám hộ; dị ứng; tiền sử bệnh; bệnh sử và dị ứng ghi thêm trong lượt khám; SĐT trong lịch hẹn online, tin nhắc, danh sách không gọi; bản chụp hồ sơ khi gộp. Trigger tự mã hóa khi ghi; `db.all`/`db.get` tự giải mã khi đọc.
- **Tìm theo SĐT** dùng mã băm có khóa (`phone_hash = ph_hash(?)`), chỉ khớp SĐT đầy đủ.
- **App bệnh nhân**: SĐT, họ tên, ngày sinh, thông báo, thuốc tự khai trên `platform.db` mã hóa bằng khóa chủ; mã OTP và mã liên kết chỉ lưu băm. Bệnh án không chép lên nền tảng.
- **Ảnh CĐHA của đối tác** lưu theo phần dạng BLOB mã hóa AES-256-GCM bằng khóa của phòng khám.
- **Mã khôi phục khóa chủ** (Đợt 10): tạo ở `/platform` > Cấu hình hệ thống, in ra giấy. Mất tệp khóa chủ: dừng máy chủ, chạy `node scripts/recover-key.js`, nhập mã: máy cấp lại đúng khóa cũ, dữ liệu cũ mở được. Xem `docs/VAN_HANH.md` mục 4. Mọi sự cố dữ liệu (mất khóa, hỏng tệp, khôi phục): `docs/XU_LY_DU_LIEU.md`.
- **Tài khoản**: mỗi phòng khám có đúng một chủ. Quản trị khu vực chỉ quản lý khu vực mình. Đối tác do quản trị tạo, chỉ thấy cổng đối tác.
- **Quyền hạn**: mỗi tài khoản có nhiều vai trò và nhiều quyền hạn, cấp thêm hoặc thu hồi riêng, có hạn dùng. Danh sách quyền: `docs/phan-quyen.md`.
- **Liên khu vực**: chủ lập nhóm khu vực dùng chung từng phần (bệnh nhân, bệnh án, kho thuốc, nhân sự, báo cáo). Không bắc cầu.

## Pháp lý: việc phải làm trước khi dùng thật

- Tham số pháp lý ở `config/legal-params.json`. `verified` đang là `false`.
  - Danh sách `_pending_review` gồm 172 khóa cần pháp chế hoặc kế toán xác nhận.
  - Nguồn và checklist: `docs/phap-ly.md`, `docs/phap-ly-nen-tang.md`.
- Kết quả rà soát bảo mật và tuân thủ: `docs/review.md`.
- Các tích hợp sau đang ở chế độ mô phỏng (`mock`). Muốn dùng thật cần đăng ký với cơ quan hoặc nhà cung cấp:
  - Cổng giám định BHYT
  - Hóa đơn điện tử
  - Đơn thuốc quốc gia
  - SMS, Zalo OA
  - Ngân hàng, cổng thanh toán, VietQR
  - Chữ ký số, PACS
- Hóa đơn điện tử: NĐ 254/2026 và TT 91/2026 thay văn bản cũ từ 01/07/2026. Cấu trúc XML phải đối chiếu đặc tả của nhà cung cấp hóa đơn điện tử.
- Danh mục ICD-10, tương tác thuốc và danh mục thuốc mẫu là bản rút gọn. Bác sĩ hoặc dược sĩ phải rà soát và nạp bản chuẩn của Bộ Y tế.
- Ký số bệnh án và đơn thuốc cần chứng thư số của tổ chức cung cấp dịch vụ chứng thực. Hiện chỉ lưu mã băm.
- Cơ sở phải tự làm các thủ tục bảo vệ dữ liệu cá nhân: hồ sơ đánh giá tác động, người phụ trách, nội dung đồng ý. Phần mềm chỉ hỗ trợ ghi nhận.
- Giao thuốc kê đơn tận nhà: cần pháp chế xác nhận trước khi bật.
- App bệnh nhân: điều khoản sử dụng, văn bản đồng ý chia sẻ giữa phòng khám, văn bản đồng ý gửi thông tin cho đối tác CĐHA là bản nháp, cần luật sư duyệt.
  Khóa pháp lý mới của đợt 3 (mặc định đang nằm trong mã): `docs/legal-keys/wave3_*.json`.

## Ghép khóa pháp lý mới

Module đề xuất khóa vào `docs/legal-keys/<module>.json`. Chạy `python docs/merge_legal_keys.py` để thêm khóa còn thiếu, không ghi đè khóa đã có.
