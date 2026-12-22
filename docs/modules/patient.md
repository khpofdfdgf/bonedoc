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
| `POST /api/patient/account/contact/otp` `{ kind, value }`, `/contact/verify` `{ kind, value, code }`, `/contact/remove` `{ kind }` | Thêm / đổi / bỏ SĐT hoặc email. Mã gửi tới địa chỉ MỚI. Đã thuộc tài khoản khác: 409 lời chung. Không bỏ định danh cuối cùng. |

Phiên mới đăng nhập (15 phút) được đặt mật khẩu đầu tiên và thêm SĐT / email còn thiếu mà không cần xác nhận lại; đổi, bỏ luôn cần xác nhận lại.

`realms.patient.resolve` trả `phone` (có thể null), `email`, `has_password`. `/api/patient/me` trả `account.phone_masked`, `email_masked`, `has_password`, `phone_verified`, `email_verified`.

## Tài khoản chỉ có email
Dùng được hồ sơ, người nhà, nhận hồ sơ bằng mã (mã gửi tới SĐT trên hồ sơ phòng khám). Đặt khám trả 422 "Thêm số điện thoại trong Tài khoản...".
