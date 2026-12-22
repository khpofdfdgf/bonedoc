# Đợt 8: đăng nhập bằng email hoặc số điện thoại, thông báo qua app

Yêu cầu: "chỉnh là 1 trong 2 có thể là email, sđt; thông báo là thông báo qua app".
Cách hiểu (đã chốt): (1) đăng nhập bằng email HOẶC số điện thoại, ở app người bệnh và ở phần mềm nhân viên;
(2) người bệnh có mật khẩu để không phải nhận mã mỗi lần; mã (khi cần) gửi qua email hoặc SMS theo cái người dùng nhập;
(3) thông báo cho người bệnh đi qua app (hộp thư trong app + thông báo đẩy) trước, không có app mới dùng SMS. Mục tiêu: ít phụ thuộc SMS (tốn tiền, phải đăng ký).

| Nhóm | Việc |
|---|---|
| PA | App người bệnh: SĐT hoặc email, mật khẩu, mã qua SMS hoặc email, thêm / đổi SĐT, email trong tài khoản |
| ST | Phần mềm nhân viên + app /m: đăng nhập bằng tên đăng nhập, email hoặc SĐT; số điện thoại nhân viên; trang Email cho admin hệ thống |
| NT | Phòng khám: nhắc lịch, xác nhận đặt lịch, sắp đến lượt, tái khám, mã nhận hàng, tin CRM gửi qua app trước, rồi SMS |

## Nền đã có (KHÔNG sửa)

- Cổng email `platform/modules/email.js` (+ `email/lib.js`, `email/smtp.js`), tài liệu `docs/modules/email.md`, kiểm thử `tests/email.test.js`.
  `pctx.services.email` = `ctx.platform?.services?.email`: `live()`, `status()`, `send({ to, template, vars }, { tenant, ref })`,
  `otp.send({ email, purpose, ip, template })` -> `{ ok, channel: 'email', email_masked, expires_in, resend_in, dev_code? }`, `otp.verify({ email, purpose, code })`,
  `mockOutbox()`, `drain()`. Mẫu: `otp_login`, `otp_verify`, `otp_reset`, `otp_elevate`, `test`. API admin: `/api/platform/email/status|log|test`.
- Cổng SMS `platform/modules/sms.js` (`docs/modules/sms.md`): tin OTP / chăm sóc chỉ theo mẫu, quảng cáo có luật riêng.
- Thông báo trong app người bệnh: `pctx.services.patients.notifyPatient({ tenantCode, patientId, kind, title, body, ref })` -> số tài khoản đã báo
  (0 = người đó chưa liên kết app). Tạo dòng hộp thư mã hóa + thông báo đẩy trung tính ("Bạn có thông báo mới"). Nhóm PA KHÔNG đổi hàm này.
- Mã thử `dev_code` chỉ khi `DEV_OTP=1` và không chạy thật (`tests/pa_helper.js`, `scripts/ui-check.js` đã đặt).

## Quy ước chung

- Node 24, không thư viện phía máy chủ, không thêm gói npm; React chỉ trong `web/`. Windows PowerShell 5.1. Chữ tiếng Việt, từ dễ hiểu.
- Không commit / stash / reset / checkout / push; không chạy server thật cổng 3000; không đụng `data/`; không chạy `scripts/test-all.js`. Chỉ sửa tệp mình sở hữu.
- Mật khẩu băm bằng `C.hashPassword` / `C.verifyPassword` (core/crypto.js, như nhân viên); luôn chạy hàm kiểm (kể cả khi không có tài khoản) để không lộ qua thời gian;
  giới hạn theo IP + theo định danh; lời lỗi chung "Sai thông tin đăng nhập" (không cho biết SĐT / email có tài khoản hay không).
- Số điện thoại / email là dữ liệu cá nhân: lưu bản mã + mã băm để tìm (như `pa_accounts.phone_*`, `patients.phone`). Không ghi vào nhật ký / audit dạng rõ.
- Mỗi việc có test; test không phụ thuộc giờ trong ngày; trả lại biến môi trường sau test. Kịch bản giao diện cũ phải xanh.

## Nhóm PA: app người bệnh

Sở hữu: `platform/modules/patient.js`, `platform/modules/patient_link.js`, `platform/modules/patient_booking.js` (chỉ chỗ giả định tài khoản luôn có SĐT),
`modules/zalobot*` (chỉ khi hỏng vì tài khoản không có SĐT), `web/src/patient/Login.jsx`, `Onboard.jsx`, `Elevate.jsx`, các màn tài khoản / bảo mật trong `web/src/patient/screens/*`,
`web/src/patient/patient.css` (chỉ phần mới), `tests/pa-auth.test.js` (mới), `tests/pa_helper.js`, `tests/pa-*.test.js`, `tests/patient-core.test.js`, `tests/zalobot.test.js`,
`scripts/ui-flows/pa*.js`, `scripts/ui-flows/_lib/patient.js`, `scripts/seed-patient-demo.js`, `docs/modules/patient.md` (hoặc tài liệu app người bệnh hiện có).

1. Tài khoản: `pa_accounts` thêm email (bản mã + băm, duy nhất), mật khẩu (băm), thời điểm xác minh SĐT / email. SĐT không còn bắt buộc
   (dựng lại bảng theo cách chuẩn của SQLite trong `migrate`, giữ nguyên dữ liệu cũ và id; có test chuyển đổi từ bảng cũ). Mỗi tài khoản có ít nhất SĐT hoặc email.
2. Đăng nhập: MỘT ô "Số điện thoại hoặc email" (có `@` là email).
   - Nhận mã: SĐT -> SMS (cổng SMS, mô phỏng thì như cũ); email -> email (`email.otp.send`, mẫu `otp_login`). Mã đúng: đăng nhập; chưa có tài khoản thì tạo (như hiện nay).
   - Mật khẩu: `POST /api/patient/auth/password { id, password }`; sai 5 lần trong 15 phút / định danh thì khóa tạm; lời lỗi chung.
   - Giữ API cũ `/api/patient/auth/otp { phone }` và `/auth/verify { phone, code }` (app cũ, Zalo bot, kịch bản cũ); thêm trường `email` / `id`.
   - Quên mật khẩu: đăng nhập bằng mã rồi đặt mật khẩu mới (ghi rõ trên màn hình).
3. Tài khoản > Bảo mật: đặt / đổi mật khẩu (độ dài ≥ 8, có chữ và số; đổi khi đã có thì cần mật khẩu cũ hoặc phiên đã xác nhận lại); thêm / đổi SĐT hoặc email
   (mã gửi tới địa chỉ MỚI; đã thuộc tài khoản khác thì 409 lời chung); bỏ mật khẩu. Đổi định danh / mật khẩu: báo trong app, đăng xuất các thiết bị khác (tùy chọn).
4. Xác nhận lại (elevate) trước việc nhạy cảm: bằng mã tới SĐT hoặc email của tài khoản (người dùng chọn), hoặc bằng mật khẩu.
5. Chỗ đang giả định tài khoản luôn có SĐT (`q.patient.phone`, `accountByPhone`, nhận hồ sơ, đặt khám, Zalo): tài khoản chỉ có email vẫn dùng được;
   việc cần SĐT thì báo "Thêm số điện thoại trong Tài khoản". Mã nhận hồ sơ gửi tới SĐT trên hồ sơ phòng khám giữ nguyên.
6. Trang Onboard: hỏi thêm SĐT / email còn thiếu (không bắt buộc), đặt mật khẩu (không bắt buộc).

## Nhóm ST: phần mềm nhân viên + trang Email của admin hệ thống

Sở hữu: `core/accounts.js`, `core/db.js` (chỉ cột mới của `users`), `web/src/shell/auth/*`, `web/src/shell/App.jsx` (chỉ phần đăng nhập), màn đăng nhập của app /m
(`web/src/staff/*` phần đăng nhập), `web/src/pages/adm_users.jsx`, `web/src/pages/admin/UserPanels.jsx`, `web/src/platform/pages/sms.jsx`, `web/src/platform/ctx.js` (chỉ nhãn menu),
`tests/staff-login.test.js` (mới), `tests/admin*.test.js`, `tests/core.test.js`, `tests/partner-roles.test.js`, `tests/w5-sec-img.test.js` (chỉ khi hỏng vì mình),
`scripts/ui-flows/auth.js`, `a1.js`, `a2.js`, `smsadmin.js`, `pl.js` (chỉ khi hỏng vì mình).

1. Đăng nhập (`/api/auth/login`): ô "Tên đăng nhập" nhận tên đăng nhập, email hoặc số điện thoại (trong phòng khám đang chọn; vẫn cần mã phòng khám).
   Có `@` -> tìm theo email (không phân biệt hoa thường); toàn số / `+84` -> tìm theo SĐT (băm); còn lại -> tên đăng nhập.
   Trùng nhiều tài khoản -> không cho đăng nhập bằng định danh đó (lời chung, gợi ý dùng tên đăng nhập). Giữ 2FA, khóa khi sai nhiều, giới hạn tần suất, audit (không ghi chuỗi nhập).
2. Tài khoản nhân viên / đối tác: thêm SĐT (bản mã + băm); email và SĐT duy nhất trong phòng khám (tạo / sửa trùng -> 409); trang quản trị tài khoản có ô SĐT.
   Nhân viên tự sửa email / SĐT của mình ở trang tài khoản cá nhân (nếu có trang đó; cần mật khẩu hiện tại).
3. Màn đăng nhập (máy tính + /m): nhãn "Tên đăng nhập, email hoặc số điện thoại", `autocomplete="username"`.
4. Trang SMS của admin hệ thống (`sms.jsx`) thêm phần Email (hoặc tab): trạng thái cổng email (nhà cung cấp, chạy thật / mô phỏng, biến còn thiếu, địa chỉ gửi, SMTP),
   giới hạn, mẫu thư, gửi thử, nhật ký (địa chỉ đã che). Đổi nhãn menu thành "SMS & email". Dùng API sẵn có `/api/platform/email/status|log|test`.

## Nhóm NT: thông báo qua app (phòng khám)

Sở hữu: `modules/reception.js`, `modules/reception/*`, `modules/delivery*`, `modules/crm.js`, `modules/crm/*`, trang `web/src/pages/` của tiếp đón / nhắc lịch / giao hàng / CRM
(chỉ phần kênh thông báo), `tests/app-notify.test.js` (mới), `tests/sms-tenant.test.js`, `tests/reception.test.js`, `tests/crm.test.js`, `tests/delivery.test.js`, `tests/m-gh.test.js`,
`scripts/ui-flows/r1.js`, `r2*.js`, `crm.js`, `mgh*.js`, `d.js` (chỉ khi hỏng vì mình), `docs/modules/crm.md`, `docs/modules/delivery.md`.

1. Cài đặt phòng khám "Kênh thông báo cho người bệnh": `app_then_sms` (mặc định), `app_only`, `sms_only`. Giao diện ở trang cấu hình nhắc lịch / tiếp đón.
2. Nhắc lịch, xác nhận đặt lịch, tái khám, danh sách chờ, sắp đến lượt: người bệnh đã liên kết app (`notifyPatient` trả > 0) -> gửi trong app (ghi kênh `app`);
   không có app -> SMS như hiện nay (trừ `app_only`). Nội dung trong app có thể đầy đủ hơn tin SMS (giờ, chi nhánh) nhưng không có chẩn đoán / kết quả;
   thông báo đẩy luôn trung tính. Giữ khung yên tĩnh cho thông báo đẩy.
3. Mã nhận hàng: đơn của người bệnh có app -> gửi mã trong app ("Mã nhận thuốc của đơn ...: 123456. Chỉ đọc cho người giao khi đã nhận đủ hàng.");
   không có app -> SMS. Giữ mọi giới hạn gửi lại / nhập sai; vẫn không lộ mã cho người giao / điều phối.
4. CRM: thêm kênh `app` cho chiến dịch (chăm sóc và khuyến mãi). Khuyến mãi qua app cũng cần đồng ý tiếp thị + chưa từ chối; tin chăm sóc tôn trọng từ chối / DNC; không lọc mẫu SMS cho kênh app
   nhưng vẫn lọc từ khóa quảng cáo cho chiến dịch chăm sóc. Kênh `app` không tốn cước SMS.
5. Danh sách nhắc / hộp thư đi hiện kênh đã dùng (app / SMS / Zalo).

## Kiểm thử

- Mỗi nhóm có tệp test mới (ghi ở trên) + test cũ liên quan xanh + kịch bản giao diện của mình (`node scripts/ui-check.js --build ... --out <thư mục riêng trong $env:KIROCREW_SCRATCH>`).
- Kiểm với nhà cung cấp "thật" giả lập: SMS như `tests/sms.test.js` (`fakeProvider`), email như `tests/email.test.js` (`fakeSmtp` hoặc cổng HTTP giả).
