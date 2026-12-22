# Gửi SMS thật cho cả hệ thống

Yêu cầu: "SMS". Trước đây mọi chỗ gửi tin (mã đăng nhập app người bệnh, mã nhận hàng, nhắc lịch, chiến dịch CRM) chỉ là mô phỏng.
Nay có MỘT cổng SMS dùng chung (đã làm, xem `docs/modules/sms.md`), các nhóm nối các chỗ gửi tin vào cổng này.

## Nền đã có (KHÔNG sửa, trừ ngoại lệ ghi ở nhóm T)

- `platform/modules/sms.js` + `platform/modules/sms/lib.js`, kiểm thử `tests/sms.test.js`, tài liệu `docs/modules/sms.md`.
- Dịch vụ: `pctx.services.sms` (mô-đun nền tảng) = `ctx.platform?.services?.sms` (mô-đun phòng khám; chạy không có nền tảng,
  ví dụ `tests/helper.js start()`, thì `undefined`: giữ cách mô phỏng cũ).
  `live()`, `status()`, `send(msg, { tenant, ref })`, `otp.send/verify`, `usage({ tenant, month })`, `mockOutbox()` (chỉ khi không chạy thật), `drain()`.
- `send()` đồng bộ: kiểm tra, ghi nhật ký, gửi ngầm; trả `{ ok, id, mock, segments }`; lỗi ném HttpError 400 / 409 / 429 / 503.
  Chế độ mô phỏng (chưa cấu hình, không chạy thật): không gửi, tin nằm ở `mockOutbox()` (có số và nội dung) để thử.
- API admin hệ thống: `GET /api/platform/sms/status`, `GET /api/platform/sms/log`, `GET /api/platform/sms/usage?month=`, `POST /api/platform/sms/test {phone}`.
- Mẫu tin: `otp_login`, `otp_elevate`, `otp_trial`, `delivery_otp`, `appt_remind`, `queue_near`, `test`.

## Quy ước chung

- Node 24, không thư viện phía máy chủ, không thêm gói npm; React chỉ trong `web/`. Windows PowerShell 5.1. Chữ tiếng Việt, từ dễ hiểu.
- Tin nhắn không chứa thông tin sức khỏe (chẩn đoán, kết quả, tên thuốc). Tin OTP / chăm sóc khách hàng không chứa quảng cáo.
- Quảng cáo (CRM): chỉ người đã đồng ý nhận (`patients.marketing_consent = 1`, chưa từ chối), cổng tự thêm "QC", chỉ 7:00-22:00
  (ngoài giờ cổng trả 409: dời lại, không coi là lỗi hẳn), tối đa 3 tin/ngày/người (429).
- Giữ hành vi cũ khi không có nền tảng hoặc cổng đang mô phỏng, để các test / kịch bản cũ vẫn chạy. Khi cổng mô phỏng và không chạy thật,
  chỗ nào trước đây trả `dev_code` để thử thì vẫn trả.
- Không commit, không stash, không reset, không chạy server thật cổng 3000, không đụng `data/`. Chỉ sửa tệp mình sở hữu.
- Mỗi việc có test; chạy test của mình + test cũ liên quan; không chạy `scripts/test-all.js`.
- Kiểm thử với nhà cung cấp "thật": đặt `SMS_PROVIDER=http`, `SMS_HTTP_URL=http://127.0.0.1:<cổng máy giả>/send`, `SMS_HTTP_SECRET=...`,
  `SMS_ALLOW_LOCAL=1`, `SMS_RETRY_MS=5,5` trong test (xem `tests/sms.test.js` hàm `fakeProvider`), trả lại biến môi trường sau test.

## Nhóm P: nền tảng (app người bệnh, đăng ký dùng thử, trang SMS của admin hệ thống)

Sở hữu: `platform/modules/patient.js` (chỉ phần gửi OTP), `platform/modules/marketing.js`, `web/src/site/software/*`, `web/src/platform/pages/sms.jsx` (mới),
`web/src/platform/ctx.js` (thêm mục menu), `scripts/ui-flows/pl.js` (số mục menu), `scripts/ui-flows/sitepm.js`, `scripts/ui-flows/smsadmin.js` (mới),
`tests/sms-platform.test.js` (mới), và các test cũ hỏng vì thay đổi của mình (`pa-*`, `patient-core`, `site-software`).

1. OTP app người bệnh: thêm nhà cung cấp `sms` gửi qua cổng (mẫu `otp_login` / `otp_elevate`). Mặc định dùng `sms` khi `sms.live()`,
   không thì `mock` như cũ (giữ `pa_config.otp_provider` nếu đã đặt). Chạy thật mà cổng chưa cấu hình: giữ 503 như cũ (trừ `PATIENT_OTP_MOCK=1`).
2. Đăng ký dùng thử xác minh SĐT bằng SMS: `POST /api/platform/public/trial/otp { phone }` (chống CSRF, giới hạn) gửi mã `otp_trial`;
   `POST /api/platform/public/trial` nhận thêm `otp` và kiểm bằng `sms.otp.verify` trước khi lưu, lưu `phone_verified = 1`.
   Bắt buộc mã khi `sms.live()` hoặc biến `TRIAL_REQUIRE_OTP=1` (để thử với mô phỏng); không bắt buộc thì như cũ và `phone_verified = 0`.
   API `/company` (hoặc API riêng) cho giao diện biết có cần mã. Giao diện: bước "Gửi mã" + ô nhập mã + đếm ngược gửi lại.
   Trang admin đăng ký dùng thử hiện "SĐT đã xác minh".
3. Trang "SMS" ở cổng `/platform` (`sms.jsx`, menu mới): trạng thái (nhà cung cấp, chạy thật / mô phỏng, biến còn thiếu, brandname, địa chỉ nhận trạng thái),
   giới hạn, bảng mẫu tin (để đăng ký với nhà cung cấp), gửi thử, nhật ký (lọc phòng khám / trạng thái / loại), thống kê theo tháng theo phòng khám.

## Nhóm T: phòng khám (mã nhận hàng, nhắc lịch, sắp đến lượt, chiến dịch CRM)

Sở hữu: `modules/delivery*`, `modules/reception.js` + `modules/reception/*`, `modules/crm.js` + `modules/crm/*`, các trang `web/src/pages/` của giao hàng,
tiếp đón, CRM (chỉ phần liên quan SMS), `tests/sms-tenant.test.js` (mới), test / kịch bản cũ hỏng vì thay đổi của mình
(`delivery`, `m-gh`, `reception`, `crm`, kịch bản `mgh`, `r1`, `r2`, `crm`...).
Ngoại lệ nền: được THÊM mẫu tin mới vào `TEMPLATES` trong `platform/modules/sms/lib.js` (không sửa mẫu cũ, không sửa chỗ khác) và thêm dòng vào bảng mẫu ở `docs/modules/sms.md`.

1. Mã nhận hàng (giao thuốc): gửi qua cổng (`delivery_otp`), `ref: 'delivery:<id>'`. Màn hình đang ghi "mô phỏng" theo `OTP_PROVIDER` thì đổi theo `sms.live()`.
   Chạy thật mà cổng chưa cấu hình (503): báo rõ cho người giao / điều phối, không lộ mã.
2. Nhắc lịch, xác nhận đặt lịch, sắp đến lượt (`reception.js`): kênh `sms` gửi qua cổng (mẫu có sẵn hoặc thêm mẫu); kênh `zalo` giữ mô phỏng.
   Giữ khung giờ yên tĩnh, số lần thử lại, chuyển Zalo -> SMS như cũ. 429 / 409 thì dời lại, 400 thì đánh dấu lỗi.
3. CRM: tin quảng cáo gửi qua cổng loại `ads` (kèm `consent: true` chỉ khi khách đã đồng ý); tin chăm sóc (ví dụ điểm sắp hết hạn) loại `notice`
   hoặc mẫu mới. Giữ kiểm đồng ý / từ chối sẵn có. Ngoài giờ (409) thì dời sang 7:00 hôm sau.
4. Trang của phòng khám có ô nhỏ "Tin SMS tháng này" (số tin, số đoạn, đã nhận) từ `sms.usage({ tenant })` cho chủ / quản lý.

## Nhóm B: hóa đơn dịch vụ SMS

Sở hữu: `platform/modules/billing.js` + `platform/modules/billing/*`, `web/src/platform/pages/billing.jsx`, trang thuê bao của phòng khám
(chỉ phần hiện dòng SMS nếu cần), `tests/sms-billing.test.js` (mới), `tests/platform-billing.test.js` (nếu hỏng vì mình).

1. Lập hóa đơn dịch vụ SMS theo tháng cho từng phòng khám: `billable_segments` từ `sms.usage({ tenant, month })` × đơn giá một đoạn
   (tham số cấu hình billing, mặc định hợp lý, ghi "cần chủ phần mềm quyết định giá"), dòng `taxable` (thuế như dòng dịch vụ đi kèm hiện có).
   Không lập hai lần cho cùng phòng khám + tháng. 0 tin thì không lập.
2. Admin hệ thống: nút / API "Lập hóa đơn SMS tháng ..." (cho một hoặc mọi phòng khám), và tự lập đầu tháng nếu billing đang có lịch chạy tự động.
3. Phòng khám thấy dòng SMS trong hóa đơn như các dòng khác.

## Báo cáo cuối của mỗi nhóm (tiếng Việt, ngắn)

Bảng việc -> xong / chưa (lý do); tệp đã đổi; test + kết quả (pass/fail); kịch bản + ảnh chụp; quyết định; việc cần người tích hợp / người thật.
