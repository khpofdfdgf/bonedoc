# Module `pa_booking` (phòng khám) và `patient_booking` (nền tảng)

Đặt khám, lịch hẹn, số thứ tự, tái khám cho app bệnh nhân (`/app`). Tính năng gói: `patient_app`. Không có route HTTP riêng ở phòng khám: nền tảng gọi dịch vụ `ctx.services.pa_booking` qua `pctx.patient.callTenant`.

## Bảng
- Phòng khám: `pa_app_appointments(appointment_id PK, account_id, profile_id, created_at)`: lịch do hồ sơ người nào đặt qua app.
- Nền tảng: `pa_bookings(id, account_id, profile_id, tenant_code, appointment_code, start_at, created_at)`: biết phòng khám nào cần hỏi khi hồ sơ chưa liên kết.

## Dịch vụ `ctx.services.pa_booking`
`info()`, `slots(doctorId, date)`, `book({ accountId, profileId, profile, phone, patientId?, doctor_id, start_at, branch_id, reason, symptoms, followupId?, consent_version, ip })`,
`appointments({ patientId?, accountId, profileId })`, `appointment({ code, ... })`, `cancel({ code, accountId, profileId, patientId? })`, `queue({ patientId })`, `followups({ patientId })`,
`onCheckin({ appointment, patientId, visitId, user, idChecked })` -> `{ linked, level?, reason?, message }` (gọi `links.fromBooking` của nhóm LK; thiếu dịch vụ thì `reason: 'unavailable'`, check-in vẫn thành công).
`patientId` luôn do nền tảng lấy từ `pa_links`; dịch vụ tự giải gộp hồ sơ. Lịch thuộc hồ sơ nếu do hồ sơ đó đặt qua app hoặc thuộc bệnh nhân đã liên kết với hồ sơ đó; sai chủ trả 404.

## Route nền tảng (`/api/patient/...`, cần đăng nhập)
`GET clinics?q=`, `GET clinics/:code`, `GET clinics/:code/slots?doctor_id=&date=`, `POST clinics/:code/book`, `GET appointments?profile_id=`, `GET appointments/:code?tenant_code=`,
`POST appointments/:code/cancel` {tenant_code, profile_id}, `GET appointments/:code/ics?tenant_code=`, `GET queue`, `GET followups`.
Đặt lịch: SĐT = SĐT tài khoản; `callTenant(write: true)` chặn khi phòng khám tắt app, chỉ đọc, chưa chấp nhận DPA; giới hạn 10 lần/10 phút/tài khoản (bộ nhớ tiến trình); mỗi SĐT tối đa 3 lịch chưa khám (`public_booking.max_open_per_phone`, nên cả gia đình dùng chung giới hạn này); hồ sơ không được có hai lịch chồng giờ.
Tin nhắn/thông báo không chứa lý do khám; lý do + triệu chứng (≤ 300 ký tự) chỉ ở `appointments.reason`. Tái khám không trả ghi chú bác sĩ.
Số thứ tự và lịch không ghi `audit_log` mỗi lần xem (tự cập nhật 15 giây); đặt/hủy/check-in có ghi (`app_booking`, `patient_app_cancel_booking`, `patient_app_booking_checkin`, detail có `account_id`).

## Giao diện
Màn hình `book`, `book_clinic`, `appointments`, `appointment`, `queue`, `followups`; thẻ `queue_now`(5), `next_appointment`(20), `followup_due`(30), `install_app`(90); mã nguồn `web/src/patient/dk/`.
PWA: `web/public/app.webmanifest`, `app-sw.js` (scope `/app`, không lưu đệm `/api`, điều hướng mạng trước rồi `app-offline.html`, `/assets/*-<băm>` lưu đệm), biểu tượng do `scripts/gen-app-icons.js` tạo, `web/src/patient/pwa.js` (chỉ đăng ký ở bản dựng tại `/app`, không đăng ký trong vite dev).
Trang nhân viên `appointments`: nhãn nguồn App/Zalo, hộp xác nhận "Đã đối chiếu giấy tờ" khi check-in lịch app, thông báo `app_link`.

## Pháp lý
Khóa `patient_app_booking.*` xem `docs/legal-keys/wave3_dk.json`.
