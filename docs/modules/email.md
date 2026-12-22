# Mô-đun nền tảng `email`: cổng gửi email dùng chung

Một cổng gửi email cho cả hệ thống, cùng cấu trúc với cổng SMS (`docs/modules/sms.md`). Dùng cho mã đăng nhập / xác minh email /
đặt lại mật khẩu / xác nhận thao tác của app người bệnh (Đợt 8). Mã: `platform/modules/email.js`, `platform/modules/email/lib.js`
(phần thuần: địa chỉ, mẫu thư, thư MIME UTF-8), `platform/modules/email/smtp.js` (SMTP không thư viện). Kiểm thử: `tests/email.test.js`.

## Cấu hình (biến môi trường, không lưu khóa trong CSDL)

| Biến | Ý nghĩa |
|---|---|
| `EMAIL_PROVIDER` | `mock` (mặc định, không gửi thật), `smtp`, `http` (cổng riêng) |
| `EMAIL_FROM`, `EMAIL_FROM_NAME` | Địa chỉ gửi (vd. `noreply@bonedoc.vn`), tên hiện (mặc định `Bonedoc`) |
| `SMTP_HOST`, `SMTP_PORT` (465), `SMTP_SECURE` (`tls` khi 465, `starttls` khi cổng khác), `SMTP_USER`, `SMTP_PASS` | Máy chủ thư (Gmail / Google Workspace, Zoho, Amazon SES SMTP, máy chủ riêng...). Bắt buộc mã hóa (TLS / STARTTLS) |
| `EMAIL_HTTP_URL`, `EMAIL_HTTP_SECRET` | Cổng riêng: POST JSON `{ id, from, from_name, to, subject, text }`, ký HMAC-SHA256 như cổng SMS riêng (`X-Bonedoc-Timestamp`, `X-Bonedoc-Signature`); chỉ `https://` |
| `EMAIL_DAILY_MAX` (2000), `EMAIL_OTP_DAILY_MAX` (1000), `EMAIL_TENANT_DAILY_MAX` (500), `EMAIL_ADDR_10MIN_MAX` (5), `EMAIL_ADDR_DAY_MAX` (20) | Giới hạn chống lạm dụng |
| `EMAIL_TIMEOUT_MS` (15000), `EMAIL_RETRY_MS` (`5000,30000`) | Thời gian chờ, giãn cách thử lại |
| `EMAIL_MOCK_OK=1` | Chỉ để thử: cho phép mô phỏng khi chạy thật (mặc định chạy thật chưa cấu hình thì 503) |
| `EMAIL_ALLOW_LOCAL=1` | Chỉ kiểm thử: SMTP không mã hóa / `http://` tới máy cục bộ |
| `DEV_OTP=1` | Chỉ máy thử: trả mã mô phỏng (`dev_code`) trong phản hồi |

## Dùng trong mã

```js
const email = pctx.services.email;                  // mô-đun nền tảng
const email = ctx.platform?.services?.email;        // mô-đun phòng khám
email.live();                                       // có nhà cung cấp thật chưa
email.otp.send({ email: 'an@x.vn', purpose: 'login', ip, template: 'otp_login' });   // -> { ok, channel: 'email', email_masked, expires_in, resend_in, dev_code? }
email.otp.verify({ email: 'an@x.vn', purpose: 'login', code });                      // đúng: true; sai: HttpError 400 / 429
email.send({ to, template: 'otp_verify', vars: { code, minutes: 5 } }, { tenant, ref });
```

Thư CHỈ theo mẫu: `otp_login`, `otp_verify`, `otp_reset`, `otp_elevate`, `test`. Không ghi thông tin sức khỏe vào thư.
Mã OTP: 6 số, hết hạn 5 phút, gửi lại sau 60 giây, 5 lần thử, tối đa 3 mã / 10 phút và 10 mã / ngày mỗi địa chỉ, theo IP 20 / 10 phút và 50 / ngày.

## Nhật ký và riêng tư

- `email_log` (platform.db): địa chỉ dạng băm + che (`ng***@gmail.com`), mẫu, trạng thái (`mock`, `queued`, `sent`, `failed`, `expired`), lỗi (đã che địa chỉ / dãy số).
  Không lưu địa chỉ rõ và nội dung; nội dung mã hóa chỉ giữ trong lúc chờ gửi. Giữ 400 ngày.
- `email_otp`: mã dạng băm; xóa sau 1 ngày.
- Admin hệ thống: `GET /api/platform/email/status` (không trả mật khẩu SMTP), `GET /api/platform/email/log`, `POST /api/platform/email/test { email }`.

## Pháp lý

- Thư mã xác thực là thư giao dịch, không chứa quảng cáo. Nhà cung cấp email là bên xử lý dữ liệu (ghi vào DPA, Luật Bảo vệ dữ liệu cá nhân 2025).
- Gửi thư quảng cáo qua email: CHƯA làm (cần đồng ý riêng, cách từ chối, Nghị định 91/2020/NĐ-CP).
- **Chặn**: cần tài khoản máy chủ thư / nhà cung cấp email và tên miền gửi (khuyên cấu hình SPF, DKIM, DMARC để thư không vào thư rác).
