# Phần mềm quản lý phòng khám

Nhiều phòng khám trên một nền tảng. Mỗi phòng khám có CSDL SQLite riêng (`data/tenants/<MÃ>/clinic.db`) và khóa dữ liệu riêng.

| Phần | Công nghệ | Thư viện ngoài |
|---|---|---|
| Máy chủ (`server.js`, `core/`, `modules/`, `platform/`) | Node.js >= 22.5 (khuyên Node 24), `node:sqlite` | Không có |
| Giao diện (`web/`) | React 19, dựng bằng Vite 8 | `react`, `react-dom` (Vite chỉ dùng khi dựng) |

## Chạy trên máy

```powershell
cd U:\baichientruong
node server.js
```

- Phòng khám: http://127.0.0.1:3000 (mã phòng khám + tên đăng nhập + mật khẩu, thêm mã 2FA nếu đã bật).
- Cổng quản trị nền tảng: http://127.0.0.1:3000/platform (tài khoản `sysadmin`).
- Lần đầu, mật khẩu `sysadmin` nằm trong `data/sysadmin-initial-password.txt`. Đăng nhập, đổi mật khẩu, bật 2FA, rồi xóa tệp đó.
- Dữ liệu mẫu (chỉ để chạy thử, dừng máy chủ trước): `node scripts/seed-platform-demo.js`. Mật khẩu chung `Demo@12345`.
  - PK001: `chu_pk` (chủ), `admin_kv1..3`, `bacsi_kv1..3`, `tieptan_kv1..3`, `duocsi_kv1..3`, `thungan_kv1..3`, `giaohang_kv1..3`, `ktv_kv1`, `dieuduong_kv1`, `quanly_kv1`, `ketoan_kv1`, `nhansu_kv1`, `doitac_nhathuoc`, `doitac_vanchuyen`.
  - PK002: `chu_pk2`, `bacsi_pk2`, `tieptan_pk2`.
- Quên mật khẩu: `node scripts/reset-password.js <tên> --clinic PK001` (hoặc `--platform` cho sysadmin).

Máy chủ phục vụ giao diện đã dựng trong `web/dist/`. Thư mục này có sẵn trong bản giao. Sửa giao diện thì dựng lại (mục dưới).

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
| `web/src/standalone/` + `web/modules/*.html` | Trang công khai: kiosk, theo dõi lượt, TV hàng chờ, đặt lịch online |

Thêm trang: tạo `web/src/pages/<khóa>.jsx` (khóa = `key` trong `menu` của module máy chủ). Khung tự nạp theo khóa.
Hướng dẫn viết trang và bảng đổi từ giao diện cũ: `docs/REACT_BRIEF.md`.

## Kiểm thử

```powershell
$f = Get-ChildItem tests\*.test.js | % FullName; node --test --no-warnings @f      # máy chủ + hàm giao diện
node scripts/ui-check.js --build --platform                                         # mở mọi trang bằng Chrome không đầu
node scripts/ui-check.js --build --users none --flow scripts/ui-flows/auth.js        # một kịch bản thao tác
```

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
| `TRUST_PROXY=1` | Chỉ bật khi chạy sau reverse proxy tin cậy |
| `HTTPS=1` | Báo đang chạy sau HTTPS (giống production về cookie, HSTS) |
| `MAX_BODY_BYTES` | Giới hạn thân yêu cầu (mặc định 2 MB) |
| `FINANCE_PAYGATE_SECRET`, `FINANCE_PAYGATE_MODE=live` | Khóa ký cổng thanh toán; `live` tắt chế độ giả lập |
| `FINANCE_BANK_WEBHOOK_SECRET` | Khóa xác thực thông báo chuyển khoản từ ngân hàng |
| `ZALO_WEBHOOK_SECRET` | Khóa xác thực webhook Zalo OA |
| `OTP_PROVIDER` | Nhà cung cấp gửi mã OTP giao thuốc (chưa đặt: mô phỏng) |

Bắt buộc đặt máy chủ sau HTTPS (nginx, Caddy, IIS...). Không mở cổng Node trực tiếp ra Internet.

Trước khi dùng thật: xóa tài khoản mẫu, xóa `data/*-initial-password.txt`, sao lưu `CLINIC_KEY` ở nơi riêng.

## Mã hóa và quyền hạn

- **Cột được mã hóa** (AES-256-GCM, khai báo ở `core/db.js` `ENCRYPTED`): CCCD; SĐT và SĐT người giám hộ; dị ứng; tiền sử bệnh; bệnh sử và dị ứng ghi thêm trong lượt khám; SĐT trong lịch hẹn online, tin nhắc, danh sách không gọi; bản chụp hồ sơ khi gộp. Trigger tự mã hóa khi ghi; `db.all`/`db.get` tự giải mã khi đọc.
- **Tìm theo SĐT** dùng mã băm có khóa (`phone_hash = ph_hash(?)`), chỉ khớp SĐT đầy đủ.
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

## Ghép khóa pháp lý mới

Module đề xuất khóa vào `docs/legal-keys/<module>.json`. Chạy `python docs/merge_legal_keys.py` để thêm khóa còn thiếu, không ghi đè khóa đã có.
