# Mô-đun nền tảng `email`: cổng gửi email dùng chung

Một cổng gửi email cho cả hệ thống, cùng cấu trúc với cổng SMS (`docs/modules/sms.md`). Dùng cho mã đăng nhập / xác minh email /
đặt lại mật khẩu / xác nhận thao tác của app người bệnh (Đợt 8). Mã: `platform/modules/email.js`, `platform/modules/email/lib.js`
(phần thuần: địa chỉ, mẫu thư, thư MIME UTF-8), `platform/modules/email/smtp.js` (SMTP không thư viện). Kiểm thử: `tests/email.test.js`.

## Cấu hình (biến môi trường, không lưu khóa trong CSDL)

| Biến | Ý nghĩa |
|---|---|
| `EMAIL_PROVIDER` | `mock` (mặc định, không gửi thật), `smtp`, `http` (cổng riêng) |
| `EMAIL_FROM`, `EMAIL_FROM_NAME` | Địa chỉ gửi (vd. `noreply@bonedoc.vn`), tên hiện (mặc định `Bonedoc`) |
| `EMAIL_CLINIC_FROM_NAME` | Tên người gửi thư của từng phòng khám, mặc định `{clinic}` (vd. `{clinic} qua Bonedoc`). Mọi phòng khám dùng chung `EMAIL_FROM`; tên riêng từng phòng khám đặt ở **Cấu hình > Tên email gửi khách** (hoặc `/platform` > chi tiết phòng khám) |
| `SMTP_HOST`, `SMTP_PORT` (465), `SMTP_SECURE` (`tls` khi 465, `starttls` khi cổng khác), `SMTP_USER`, `SMTP_PASS` | Máy chủ thư (Gmail / Google Workspace, Zoho, Amazon SES SMTP, máy chủ riêng...). Bắt buộc mã hóa (TLS / STARTTLS) |
| `EMAIL_HTTP_URL`, `EMAIL_HTTP_SECRET` | Cổng riêng: POST JSON `{ id, from, from_name, reply_to?, to, subject, text }`, ký HMAC-SHA256 như cổng SMS riêng (`X-Bonedoc-Timestamp`, `X-Bonedoc-Signature`); chỉ `https://` |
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

### Tên người gửi theo phòng khám

Thư của phòng khám (truyền `tenant`) gửi từ **cùng `EMAIL_FROM`** với hệ thống, nhưng tên người gửi khác nhau:

- Mặc định: tên phòng khám trong bảng `tenants` (`EMAIL_CLINIC_FROM_NAME='{clinic}'`).
- Đặt mẫu chung có `{clinic}` ở `/platform` > **Gửi email** (vd. `{clinic} qua Bonedoc`).
- Phòng khám tự đặt tên riêng / email trả lời ở **Cấu hình > Tên email gửi khách**; quản trị hệ thống đặt hộ ở `/platform` > **Phòng khám > chi tiết**.
- Tên ghép từ mẫu và tên riêng: bỏ ký tự dễ giả địa chỉ (`< > " \ @`, xuống dòng), cắt 60-78 ký tự; tên có dấu được mã hóa UTF-8, tên có dấu phẩy đặt trong ngoặc kép.
- `Reply-To` (nếu phòng khám đặt) để thư trả lời về email của phòng khám thay vì hộp thư gửi chung. Cổng HTTP riêng nhận thêm `reply_to`.

API:

- Phòng khám: `GET /api/adm/email-sender` (admin / quản lý), `PUT /api/adm/email-sender { from_name?, reply_to? }` (chủ / admin).
- Nền tảng: `GET|PUT /api/platform/tenants/:code/email-sender` (sysadmin). Trả `{ from_name, from_address, preview, format, custom_name, reply_to, live }`.

Thư CHỈ theo mẫu: `otp_login`, `otp_verify`, `otp_reset`, `otp_elevate`, `test` và các mẫu thông báo (không mã) `security_notice`, `login_alert` (cảnh báo đăng nhập thiết bị mới, core/sessions.js), `report_ready`, `payslip_ready`, `backup_alert`. Không ghi thông tin sức khỏe vào thư.
Biến mẫu được lọc: `change` (`security_notice`: 'đặt mật khẩu', 'đổi mật khẩu', 'bỏ mật khẩu', 'thêm / đổi / bỏ số điện thoại', 'thêm / đổi / bỏ email') và `problem` (`backup_alert`: 'sao lưu lỗi', 'quá hạn sao lưu', 'kiểm tra bản sao lưu lỗi') chỉ nhận đúng giá trị trong danh sách; `period` dạng MM/YYYY; `report` ≤ 80 ký tự; `link` chỉ đường dẫn https hoặc bắt đầu bằng '/' (không '//', không khoảng trắng); sai thì 400. Mẫu `report_ready` / `payslip_ready` / `backup_alert` dành cho Đợt 9: chỉ báo có việc, không kèm số liệu.
Mã OTP: 6 số, hết hạn 5 phút, 5 lần thử mỗi mã. Giới hạn đếm theo (mục đích, địa chỉ, dải IP) 3 mã / 10 phút và gửi lại sau 60 giây; theo (mục đích, địa chỉ) từ mọi IP 8 mã / giờ; trần 10 mã / ngày mỗi địa chỉ; theo dải IP 20 / 10 phút và 50 / ngày. IPv6 gộp /64 (`core/ipbucket.js`). Khóa ĐẾM bỏ `+tag` và (gmail.com / googlemail.com) dấu chấm, nên `a+1@gmail.com` và `a.b@gmail.com` chung hộp thư; thư vẫn gửi tới địa chỉ gốc, tài khoản vẫn theo địa chỉ gốc. Mã mới KHÔNG vô hiệu mã cũ còn hạn (giữ tối đa 3 mã còn hạn mỗi địa chỉ, mục đích); dùng đúng một mã thì các mã còn lại hết hiệu lực. Nhập sai: 15 lần / ngày và 40 lần / 7 ngày mỗi (địa chỉ, mục đích) thì 429 (bảng `email_otp_fails`).
Hạn mức mã email trong ngày (`EMAIL_OTP_DAILY_MAX`): đạt 80% thì ghi cảnh báo một lần mỗi ngày; `status()` trả `otp_today`, `otp_daily_max`, `near_limit`. Rủi ro còn lại: giới hạn 5 thư / 10 phút theo địa chỉ (mọi loại thư, `EMAIL_ADDR_10MIN_MAX`) vẫn dùng chung, nên người ngoài dùng nhiều dải IP có thể làm thư báo tới hộp thư nạn nhân bị từ chối tạm thời.
AU14: `DEV_OTP=1` chỉ trả `dev_code` khi gửi mô phỏng và không chạy thật; khởi động ghi cảnh báo nếu `DEV_OTP=1` cùng cổng email thật, hoặc `EMAIL_MOCK_OK=1` khi chạy thật (thư không được gửi; `status()` có `mock_ok`). Hàng đợi gửi tuần tự (SMTP treo giữ cả hàng đợi tới hết thời gian chờ) và việc giữ băm địa chỉ 400 ngày: chấp nhận ở quy mô hiện tại.

## Nhật ký và riêng tư

- `email_log` (platform.db): địa chỉ dạng băm + che (`ng***@gmail.com`), mẫu, trạng thái (`mock`, `queued`, `sent`, `failed`, `expired`), lỗi (đã che địa chỉ / dãy số).
  Không lưu địa chỉ rõ và nội dung; nội dung mã hóa chỉ giữ trong lúc chờ gửi. Giữ 400 ngày.
- `email_otp`: mã dạng băm (cột `ck_hash` là khóa đếm giới hạn, `ip_hash` băm dải IP); xóa sau 1 ngày. `email_otp_fails`: lần nhập sai (băm địa chỉ, mục đích, giờ), xóa sau 7 ngày.
- Admin hệ thống: `GET /api/platform/email/status` (không trả mật khẩu SMTP), `GET /api/platform/email/log`, `POST /api/platform/email/test { email }`.

## Pháp lý

- Thư mã xác thực là thư giao dịch, không chứa quảng cáo. Nhà cung cấp email là bên xử lý dữ liệu (ghi vào DPA, Luật Bảo vệ dữ liệu cá nhân 2025).
- Gửi thư quảng cáo qua email: CHƯA làm (cần đồng ý riêng, cách từ chối, Nghị định 91/2020/NĐ-CP).
- **Chặn**: cần tài khoản máy chủ thư / nhà cung cấp email và tên miền gửi (khuyên cấu hình SPF, DKIM, DMARC để thư không vào thư rác).
