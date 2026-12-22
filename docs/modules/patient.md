# App người bệnh: tài khoản và đăng nhập (Đợt 8, nhóm PA)

Mã: `platform/modules/patient.js` (lõi), `patient_link.js`, `patient_booking.js`. Giao diện: `web/src/patient/Login.jsx`, `Onboard.jsx`, `Elevate.jsx`, `ContactAdd.jsx`, `screens/security.jsx`. Kiểm thử: `tests/pa-auth.test.js`.

## Tài khoản `pa_accounts`
- Có SĐT và / hoặc email (ít nhất một). Cột: `phone_hash/phone_enc`, `email_hash/email_enc`, `password_hash` (scrypt, `core/crypto`), `password_set_at`, `phone_verified_at`, `email_verified_at`. Băm và mã hóa bằng khóa chủ, không ghi rõ vào nhật ký.
- `migrate` dựng lại bảng cũ (SĐT bắt buộc) một lần khi chưa có cột `email_hash`: giữ nguyên id và dữ liệu, tài khoản cũ `phone_verified_at = created_at`.

## API
| Đường dẫn | Việc |
|---|---|
| `POST /api/patient/auth/otp` `{ id }` hoặc `{ email }` hoặc `{ phone }` | Nhận mã: SĐT qua SMS, email qua thư (mẫu `otp_login`). Có `@` là email. |
| `POST /api/patient/auth/verify` `{ id/email/phone, code }` | Đúng mã: đăng nhập, chưa có thì tạo tài khoản (đánh dấu đã xác minh). |
| `POST /api/patient/auth/password` `{ id, password }` | Đăng nhập bằng mật khẩu. Lỗi chung 400 "Sai thông tin đăng nhập". 5 lần sai / 15 phút / định danh (kể cả định danh không có thật) thì 429. |
| `POST /api/patient/auth/elevate/otp` `{ channel: phone\|email }`, `POST /auth/elevate` `{ code, channel }` hoặc `{ password }` | Xác nhận lại 10 phút. |
| `POST /api/patient/account/password` `{ new_password, old_password? }`, `/password/remove` `{ password? }` | Đặt / đổi / bỏ mật khẩu (≥ 8 ký tự, có chữ và số). Đã có mật khẩu: cần mật khẩu cũ hoặc phiên đã xác nhận lại. Đổi / bỏ thì đăng xuất thiết bị khác. |
| `POST /api/patient/account/contact/otp` `{ kind, value }`, `/contact/verify` `{ kind, value, code }`, `/contact/remove` `{ kind }` | Thêm / đổi / bỏ SĐT hoặc email. Mã gửi tới địa chỉ MỚI. Đã thuộc tài khoản khác: bước gửi mã đi đúng đường như địa chỉ trống (cùng phản hồi, cùng bộ đếm); 409 lời chung chỉ ở bước verify sau khi mã đúng. Giới hạn 5 mã / giờ, 10 mã / ngày / tài khoản và 15 mã / giờ / dải IP. Không bỏ định danh cuối cùng. |
| GET /api/patient/marketing | Phòng khám đã liên kết có dịch vụ CRM: { items: [{ tenant_code, tenant_name, consent }] }. |
| POST /api/patient/marketing/optout { tenant_code } | Người bệnh tự ngừng nhận tin khuyến mãi (cần phiên, không cần xác nhận lại): với mọi hồ sơ đã liên kết phòng khám đó gọi s.crm.patientOptout({ patientId, source: 'patient_app' }), ghi audit nền tảng. Phòng khám không có CRM thì bỏ qua. Bật lại chỉ ở phòng khám. |

Phiên mới đăng nhập (15 phút) được đặt mật khẩu đầu tiên và thêm SĐT / email còn thiếu mà không cần xác nhận lại; đổi, bỏ luôn cần xác nhận lại.

`realms.patient.resolve` trả `phone` (có thể null), `email`, `has_password`. `/api/patient/me` trả `account.phone_masked`, `email_masked`, `has_password`, `phone_verified`, `email_verified`.

## Tài khoản chỉ có email
Dùng được hồ sơ, người nhà, nhận hồ sơ bằng mã (mã gửi tới SĐT trên hồ sơ phòng khám). Đặt khám trả 422 "Thêm số điện thoại trong Tài khoản...".

## Đợt 8: sửa theo rà soát bảo mật (nhóm FX-AUTH)
Chi tiết mã phát hiện: AU1-AU14 (đăng nhập), NF1, NF3, NF5, NF11 (thông báo). Quyết định:

- **Giới hạn mã đăng nhập (AU2, AU3).** Đếm theo (mục đích, định danh, dải IP) 3 mã / 10 phút và gửi lại sau 60 giây; theo (mục đích, định danh) từ mọi IP 8 mã / giờ; trần 10 mã / ngày mỗi định danh (như cũ). Mã mới KHÔNG vô hiệu mã cũ: giữ tối đa 3 mã còn hạn mỗi (định danh, mục đích); kiểm nhận mã nào còn hạn chưa dùng; dùng đúng một mã thì các mã còn lại hết hiệu lực. Nhờ vậy người ngoài xin mã cho SĐT người khác không làm chủ SĐT bị khóa hay mất mã đã nhận. Cột `pa_otps.ip` giờ lưu dải IP, không lưu IP đầy đủ. Rủi ro còn lại: trần 10 mã / ngày mỗi SĐT vẫn dùng chung cho mọi IP (người ngoài kiên trì dùng nhiều IP vẫn làm cạn trong ngày; chủ SĐT dùng mật khẩu).
- **Khóa IP (AU3).** `core/ipbucket.js` `ipBucket(ip)`: IPv4 giữ nguyên, IPv6 gộp /64, `::ffff:a.b.c.d` là IPv4. Dùng cho mọi giới hạn theo IP của mô-đun patient, patient_link, email và đăng nhập nhân viên (`core/accounts.js`).
- **Đoán mã (AU8).** Ngoài 5 lần thử mỗi mã: 15 lần sai / ngày và 40 lần sai / 7 ngày mỗi (định danh, mục đích) thì 429 "Nhập sai mã quá nhiều lần. Thử lại sau hoặc đăng nhập bằng mật khẩu." Bảng `pa_otp_fails` (SMS), `email_otp_fails` (email), giữ 7 ngày. Đăng nhập bằng mật khẩu không bị bộ đếm này.
- **Mật khẩu (AU7, AU10).** Đăng nhập bằng mật khẩu đếm thêm khóa theo tài khoản (`acc:<id>`, 5 lần / 15 phút, dùng chung với xác nhận lại). Chỉ khóa tài khoản bị chạm: trả đúng lỗi chung 400 như sai mật khẩu (không kiểm thật, chạy kiểm giả), đếm vào khóa theo định danh. Luật mật khẩu: ≥ 8, có chữ và số, không nằm trong danh sách chặn (~150, không phân biệt hoa thường, khớp cả chuỗi), không chứa 6 số liền nhau của SĐT tài khoản, không chứa phần trước @ (≥ 4 ký tự) của email tài khoản.
- **Báo thay đổi (AU9).** Đặt / đổi / bỏ mật khẩu, thêm / đổi / bỏ SĐT hoặc email: ngoài thông báo trong app còn gửi thư mẫu `security_notice` tới email đã xác minh (đổi / bỏ email: email CŨ; thêm email lần đầu: chính email vừa xác minh). Thư không chứa SĐT / email mới. Lỗi gửi (hoặc quá hạn mức thư theo địa chỉ) không làm hỏng việc đổi. **SMS báo thay đổi: chưa làm** (cần đăng ký mẫu tin với nhà mạng); tài khoản chỉ có SĐT hiện chỉ có thông báo trong app.
- **Thông báo (NF1, NF3, NF11).** `notify` (xuất cho mô-đun khác) và `notifyPatient` thiếu `tenantCode` trả 0, không ghi gì (cảnh báo console một lần). `notifyPatient({ tenantCode, patientId, patientIds?, kind, title, body, ref })`: `patientIds` là các id hồ sơ đã gộp (phòng khám tính bằng `modules/pa/common.js` `patientIds`); dùng liên kết của bất kỳ id nào, mỗi hồ sơ người (tài khoản) một dòng; cách gọi cũ giữ nguyên. Thông báo của chính nền tảng (bảo mật tài khoản) dùng hàm nội bộ riêng, không cần `tenantCode`. Tài khoản `status <> 'active'` không nhận thông báo. Tin `kind: 'promo'` chỉ vào hộp thư, KHÔNG gửi thông báo đẩy. `pctx.services.patients.notifyHooks` để kiểm thử.
- **Tin khuyến mãi (NF5).** API ở bảng trên; màn "Tin khuyến mãi" (`screens/marketing.jsx`, mục trong Tài khoản) và nút "Không nhận tin khuyến mãi từ phòng khám này" dưới thông báo `promo` (hỏi lại trước khi làm). Dịch vụ phòng khám: `s.crm.patientMarketing({ patientId }) -> { consent }`, `s.crm.patientOptout({ patientId, source }) -> { ok, cancelled }`.
- **`Svg` (NF11).** Chỉ nhận SVG do máy chủ tạo (mã QR: `appointment`, `book_clinic`, `my_code`; đã kiểm mọi nơi gọi). Bộ lọc `web/src/patient/svgsafe.mjs`: bỏ nếu có `<script`, `<foreignObject`, `on*=` (cả `/onload`, `onload =`), `javascript:`, `href` ngoài `#`, `url()` ngoài `#`, thực thể `&#`, `data:`; không hợp lệ thì không vẽ.
- **Nhân viên (AU4, AU5, AU6).** Chỉ khóa theo tài khoản bị chạm thì trả 401 như sai mật khẩu (vẫn chạy kiểm giả) và đếm vào khóa theo chuỗi nhập; không có 429 riêng theo tài khoản. `findLogin` với chuỗi dạng số thử tên đăng nhập đúng y trước, rồi SĐT. SĐT trùng tên đăng nhập toàn số của người khác: 409; tạo tên đăng nhập toàn số trùng SĐT đã có: 409 "Tên đăng nhập trùng số điện thoại của tài khoản khác". `PUT /api/users/:id` với chính mình mà email / SĐT thật sự đổi: 403 (dùng `/api/auth/contact`, cần mật khẩu); giá trị không đổi thì bỏ qua; trang `adm_users` khóa ô email / SĐT của dòng chính mình.

### Ghi nhận, chưa sửa (AU11-AU13)
- **AU11.** Giới hạn theo IP làm cả mạng chung (Wi-Fi phòng khám) bị chặn chung; khi chạy sau reverse proxy phải đặt `TRUST_PROXY=1`, nếu không mọi người dùng chung một IP (địa chỉ proxy). Ghi vào tài liệu triển khai. Việc cho người tích hợp: cảnh báo lúc khởi động ở `core/app.js` khi `PROD` mà có `X-Forwarded-For` nhưng chưa đặt `TRUST_PROXY`.
- **AU12.** `scryptSync` chặn vòng lặp sự kiện; hành vi cũ, đổi sang `crypto.scrypt` bất đồng bộ khi cần mở rộng (cần đổi `core/crypto.js`).
- **AU13.** Email nhân viên lưu rõ trong `users.email`; cân nhắc mã hóa + cột băm như SĐT (đổi `core/db.js`); `GET /api/users` trả SĐT cho quản lý / nhân sự (cân nhắc che). Định dạng email nhân viên lỏng hơn cổng email: cần dùng `isEmail` của cổng khi nối `adm_report_outbox` với cổng email (`core/platform.js:154`, `accounts.js`).