# Mô-đun nền tảng `sms`: cổng gửi SMS dùng chung

Một cổng gửi SMS cho cả hệ thống: mã OTP (đăng nhập app người bệnh, đăng ký dùng thử, nhận hàng giao thuốc),
tin chăm sóc khách hàng (nhắc lịch, sắp đến lượt) và tin quảng cáo (CRM, có kiểm luật).
Mã: `platform/modules/sms.js` (gửi, nhật ký, OTP, API) và `platform/modules/sms/lib.js` (phần thuần). Kiểm thử: `tests/sms.test.js`.

## Cấu hình (biến môi trường, không lưu khóa trong CSDL)

| Biến | Ý nghĩa |
|---|---|
| `SMS_PROVIDER` | `mock` (mặc định, không gửi thật), `zalo` (Zalo ZNS: gửi qua Zalo, KHÔNG gửi SMS), `esms` (eSMS.vn), `speedsms` (SpeedSMS.vn), `http` (cổng riêng) |
| `ZALO_APP_ID`, `ZALO_APP_SECRET`, `ZALO_REFRESH_TOKEN` | Zalo ZNS: ứng dụng Zalo liên kết OA, refresh token OA (lấy một lần ở API Explorer). Cổng tự làm mới token qua OAuth v4 (`oauth.zaloapp.com/v4/oa/access_token`); refresh token chỉ dùng một lần nên token mới được lưu ngay (bảng `zalo_token`, mã hóa). Nhập refresh token khác thì bắt đầu lại từ giá trị mới. Quá 7 ngày chưa làm mới thì tự làm mới (refresh token sống 3 tháng) |
| `ZALO_ZNS_TEMPLATES` | Mã mẫu ZNS đã duyệt: `khóa=mã`, cách nhau dấu phẩy, vd. `otp_login=231234, appt_remind=231235`. Tham số mẫu ZNS trùng tên chỗ điền của mẫu Bonedoc (bảng dưới). Mẫu chưa có mã: `send()` trả 503, không gửi SMS thay. Tin quảng cáo tự soạn: 400 |
| `ZALO_ZNS_DEV=1` | Chế độ thử của Zalo (`mode: development`): chỉ gửi tới số quản trị ứng dụng Zalo |
| `ZALO_API_URL`, `ZALO_OAUTH_URL` | Chỉ kiểm thử (cùng `SMS_ALLOW_LOCAL=1`, không chạy thật): máy giả Zalo |
| `SMS_BRANDNAME` | Tên thương hiệu đã đăng ký với nhà mạng (bắt buộc với `esms`; `speedsms` không có thì dùng brandname mặc định Verify/Notify) |
| `SMS_ESMS_API_KEY`, `SMS_ESMS_SECRET_KEY`, `SMS_ESMS_SANDBOX=1` | Khóa eSMS; `SANDBOX=1` gửi thử không trừ tiền, không về máy |
| `SMS_SPEEDSMS_TOKEN` | Access token SpeedSMS |
| `SMS_HTTP_URL`, `SMS_HTTP_SECRET` | Cổng riêng: chỉ `https://`; ký HMAC-SHA256 |
| `PUBLIC_URL` | Cần để nhà cung cấp gọi lại báo trạng thái tin (DLR) |
| `SMS_DAILY_MAX` (2000, tin không phải OTP), `SMS_OTP_DAILY_MAX` (1000), `SMS_TENANT_DAILY_MAX` (500), `SMS_PHONE_10MIN_MAX` (5), `SMS_PHONE_DAY_MAX` (20), `SMS_ADS_PHONE_DAY_MAX` (3) | Giới hạn chống lạm dụng / tốn tiền. Dùng tới 80% trần OTP thì ghi cảnh báo vào log |
| `SMS_ADS_OPTOUT` | Cách từ chối nhận quảng cáo do nhà cung cấp cấp, vd. `Tu choi QC: soan TC gui 8079`. Cổng tự thêm vào cuối tin quảng cáo; gửi quảng cáo thật mà chưa đặt thì báo 503 |
| `SMS_TIMEOUT_MS` (10000), `SMS_DLR_VER` (`v1`) | Thời gian chờ nhà cung cấp; đổi phiên bản để xoay khóa địa chỉ nhận trạng thái |
| `DEV_OTP=1` | Chỉ máy thử: trả mã OTP mô phỏng (`dev_code`) trong phản hồi để đăng nhập thử. Không bao giờ đặt khi chạy thật (luôn bỏ qua khi chạy thật) |
| `SMS_MOCK_OK=1` | Chỉ để thử: cho phép mô phỏng khi chạy thật (mặc định chạy thật mà chưa cấu hình thì báo 503) |
| `SMS_ALLOW_LOCAL=1`, `SMS_RETRY_MS` | Chỉ cho kiểm thử: cổng `http://127.0.0.1`, thời gian chờ thử lại |

Admin hệ thống xem trạng thái, mẫu tin, nhật ký, thống kê và gửi thử ở cổng `/platform`.

## Dùng trong mã

```js
const sms = pctx.services.sms;                 // mô-đun nền tảng
const sms = ctx.platform?.services?.sms;       // mô-đun phòng khám (không có nền tảng thì undefined: giữ cách mô phỏng cũ)
sms.live();                                    // có nhà cung cấp thật chưa
sms.send({ to, template: 'delivery_otp', vars: { clinic, code } }, { tenant: ctx.tenant?.code, ref: 'delivery:12' });
// Tin OTP / chăm sóc khách hàng CHỈ theo mẫu: tự soạn loại notice bị 400 (tránh quảng cáo trá hình; brandname CSKH chỉ gửi đúng mẫu)
sms.send({ to, kind: 'ads', text: '...', consent: true }, { tenant });          // quảng cáo tự soạn: thêm "QC", 7:00-22:00, tối đa 3 tin/ngày/người, thêm dòng từ chối
sms.otp.send({ phone, purpose: 'trial', ip, template: 'otp_trial' });         // mã 6 số, 5 phút, gửi lại sau 60 giây, 5 lần thử
sms.otp.verify({ phone, purpose: 'trial', code });                            // đúng: true; sai: HttpError 400 / 429
sms.usage({ tenant: 'PK001', month: '2026-12' });                             // số tin, số đoạn, billable_segments (đã gửi / đã nhận)
```

`send()` kiểm tra rồi ghi nhật ký và gửi ngầm (không chờ nhà cung cấp), trả `{ ok, id, mock, segments }`.
Lỗi kiểm tra ném `HttpError`: 400 (số / nội dung sai), 409 (quảng cáo ngoài giờ), 429 (quá giới hạn), 503 (chạy thật chưa cấu hình).
Gửi lỗi mạng / 5xx thì thử lại 2 lần (5 giây, 30 giây); quá 10 phút chưa gửi được thì bỏ.

## Mẫu tin (phải đăng ký đúng nội dung với nhà cung cấp khi dùng brandname chăm sóc khách hàng)

| Khóa | Loại | Nội dung |
|---|---|---|
| `otp_login` | otp | `Ma xac thuc Bonedoc cua ban la {code}. Het han sau {minutes} phut. Khong chia se ma nay cho bat ky ai.` |
| `otp_elevate` | otp | `Ma xac nhan Bonedoc cua ban la {code}. Het han sau {minutes} phut. Khong chia se ma nay cho bat ky ai.` |
| `otp_trial` | otp | `Ma xac nhan dang ky dung thu Bonedoc: {code}. Het han sau {minutes} phut.` |
| `delivery_otp` | otp | `Ma nhan hang {clinic}: {code}. Chi doc ma nay cho nguoi giao khi da nhan du hang.` |
| `appt_remind` | notice | `{clinic} nhac lich kham luc {time} ngay {date}. Can doi lich vui long goi {phone}.` |
| `queue_near` | notice | `{clinic}: sap den luot kham cua ban (so {no}). Vui long co mat tai phong kham.` |
| `booking_confirm` | notice | `{clinic} da nhan lich kham luc {time} ngay {date}. Can doi lich vui long goi {phone}.` |
| `followup_remind` | notice | `{clinic} nhac lich tai kham ngay {date}. Can doi lich vui long goi {phone}.` |
| `waitlist_open` | notice | `{clinic}: co gio kham trong luc {time} ngay {date}. Vui long goi {phone} de dat lich.` |
| `test` | notice | `Bonedoc: tin nhan thu nghiem luc {time}.` |

Tin không dấu (160 ký tự/đoạn). Không ghi chẩn đoán, kết quả, tên thuốc vào tin nhắn.

## Nhật ký và riêng tư

- `sms_log` (platform.db): thời điểm, phòng khám, loại, mẫu, mã tham chiếu, số điện thoại dạng băm + dạng che (`090****567`), số đoạn,
  nhà cung cấp, mã tin của nhà cung cấp, trạng thái (`mock`, `queued`, `sent`, `delivered`, `failed`, `expired`), lỗi, số lần thử, cước.
  Không lưu số rõ và nội dung; nội dung mã hóa (`payload_enc`) chỉ giữ trong lúc chờ gửi. Giữ 400 ngày để đối soát cước.
- `sms_otp`: mã OTP dạng băm, hạn, số lần thử; xóa sau 1 ngày.
- Trạng thái từ nhà cung cấp: `GET|POST /api/platform/public/sms/dlr/<nhà cung cấp>/<khóa>` (khóa suy ra từ khóa chủ; eSMS gọi GET,
  SpeedSMS / cổng riêng gọi POST). Địa chỉ đầy đủ hiện ở trang SMS của admin hệ thống.

## Pháp lý (cần luật sư xác nhận; kiểm văn bản thay thế mới nhất)

- Nghị định 91/2020/NĐ-CP (chống tin nhắn rác): tin quảng cáo cần người nhận đồng ý trước, có chữ "QC", chỉ 7:00-22:00,
  tối đa 3 tin/ngày/người, có cách từ chối nhận; phải dùng brandname đã đăng ký. Tin OTP / chăm sóc khách hàng không chứa quảng cáo.
- Luật Bảo vệ dữ liệu cá nhân 2025: đồng ý riêng cho mục đích quảng cáo; nhà cung cấp SMS là bên xử lý dữ liệu (ghi trong DPA với phòng khám).
- **Chặn**: cần doanh nghiệp đăng ký brandname và mẫu tin với nhà cung cấp, có tài khoản và khóa API.
