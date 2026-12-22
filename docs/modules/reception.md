# Module Tiếp đón & Lịch (reception)

Tệp: `modules/reception.js`, giao diện `public/modules/{patients,register,appointments,queue,followups}.js`, trang đặt lịch công khai `public/modules/reception_booking.html`.

## Đã làm (spec 01)
TD-01..05, 07, 08 (phát hiện + gộp + hoàn tác 30 ngày), 09 (audit xem/sửa, che CCCD), 10, 11, 12, 14 (API công khai), 15 (ca, nghỉ phép, liệt kê lịch bị ảnh hưởng), 16 (phòng, ký hiệu số), 17, 18, 19/21 (hàng đợi nhắc, adapter mock), 20, 23, 24, 25 (màn hình TV công khai chỉ có số), một phần 27 (`/api/reception/stats`).
Chưa làm: ảnh webcam, danh mục hành chính 3 cấp, quét QR CCCD, lưu nháp, người thân nhiều-nhiều (TD-06 chỉ có 1 giám hộ trên hồ sơ), kiosk (13), tra cứu qua điện thoại (26), nhập hàng loạt (28), captcha thật và OTP, nhắc theo chu kỳ, đặt lịch nhiều bước, overbooking, giữ chỗ 5 phút, mở hồ sơ nhân viên cần lý do.

## Bảng
Dùng chung: `patients`, `visits` (tạo bởi module). Riêng: `patient_ext`, `patient_insurance`, `patient_consents`, `patient_merges`, `reception_rooms`, `reception_queue`, `queue_calls`, `doctor_schedules`, `doctor_leaves`, `appointments`, `waitlist`, `followups`, `reminders`.

## API chính (`/api/reception/...`)
- `patients` GET/POST, `patients/:id` GET/PUT, `patients/by-code/:code`, `patients/:id/insurance`, `/consents`, `/national-id` (quản lý, bắt buộc lý do, audit), `patients/duplicates`, `patients/merge`, `patients/merges/:id/undo`.
- `visits` POST/GET; `appointments` (POST, GET, `/:id/reschedule`, `/cancel`, `/status`, `/checkin`), `slots`, `schedules`, `leaves`, `waitlist`, `rooms`.
- `queue` GET, `queue/call-next`, `queue/:id/recall|restore|state|transfer|reorder`, `queue/calls`.
- `followups` GET/POST (module khác gọi POST), `followups/series`, `followups/sync` (đọc `prescriptions.followup_date` của lượt khám `done`), `/:id/book`, `/:id/cancel`; `reminders/generate|dispatch`.
- Công khai: `GET /api/public/booking/doctors|slots`, `POST /api/public/booking/book|lookup|cancel`, `GET /api/public/reception/display`.

## Quy tắc
- Lượt khám: số theo ngày + phòng, ký hiệu phòng A, B, C..., hiển thị `A012`. Ưu tiên: cấp cứu (visits.priority=2) lên đầu; nhóm ưu tiên (priority=1) xen kẽ 1:3 với người thường; quay lại sau CLS lên đầu hàng thường. Gọi tối đa 3 lần, lần recall tiếp theo thì tạm vắng và lùi 5 vị trí.
- Đặt lịch online: tối đa 3 lịch chưa khám/SĐT, giới hạn 10 yêu cầu/10 phút/IP và theo SĐT, honeypot chống bot, tra cứu/huỷ cần mã + SĐT, lỗi trả cùng một thông báo.
- Tích hợp ngoài chỉ có adapter `mock`: cổng giám định BHXH, SMS/Zalo. Cần đăng ký với nhà cung cấp/cơ quan.

## Căn cứ pháp lý và tham số (`q.legal`, có giá trị mặc định)
- Đồng ý xử lý dữ liệu cá nhân có phiên bản: `data_protection.consent_version`.
- Giám hộ trẻ < 16 tuổi: `minor_guardian_age` (mặc định 16); SĐT người thân cho trẻ < 14: `child_phone_age`.
- Ưu tiên: `queue_priority.child_under_age` (6), `queue_priority.elderly_from_age` (75), `queue_priority.normal_per_priority` (3). Chờ quá hạn: `queue.wait_alert_minutes` (45), `queue.max_calls` (3), `queue.absent_push_back` (5).
- BHYT: `insurance_expiry_warning_days` (30), `bhyt_benefit_rates` ([80,95,100]). Gộp: `merge_undo_days` (30). Lịch: `appointment.free_cancel_hours` (2), `appointment.on_time_minutes` (15), `appointment.reminder_hours` (24), `clinic_hours`, `public_booking.*`, `followup.*`, `dedupe.threshold` (60).
- Danh mục mã tỉnh trên CCCD trong code cần pháp chế xác nhận.

## Sửa theo docs/review.md (đợt rà soát)
- C-10: tin nhắc (xác nhận đặt lịch, nhắc lịch, nhắc tái khám, danh sách chờ) chỉ gồm tên phòng khám (`settings.clinic_name`), mã lịch và giờ; không chèn `notes`, `note`, lý do hay mẫu chuỗi tái khám. Migrate cắt phần "Lưu ý:/Chuẩn bị:" khỏi tin còn đang `queued`.
- T-4: `cashier` chỉ gọi được `GET /patients`, `/patients/:id`, `/patients/by-code/:code` và nhận `{id, code, full_name, dob, gender}`; bị chặn ở lịch hẹn, tái khám, danh sách chờ; `GET /visits` bỏ `reason`. `allergy`/`medical_history` chỉ đọc được bởi doctor, nurse. Tiếp tân (receptionist) ghi được dị ứng bệnh nhân khai (bổ sung vào nội dung đã có, không ghi đè) nhưng không đọc lại; chỉ thấy cờ `has_allergy` và nhắc "báo bác sĩ/điều dưỡng" để chuyển thông tin. Tiếp tân không nhập/sửa `medical_history`. Quản lý và admin không thấy. `GET /patients` không `q` trả tối đa 10 dòng, không kèm dị ứng/BHYT/SĐT. Tìm kiếm và liệt kê ghi audit `search`/`list` (độ dài từ khóa và số kết quả, không ghi nội dung).
- T-5: audit `update` chỉ ghi `{fields:[tên trường]}`. Giá trị cũ/mới nằm ở `patient_history`, mã hóa bằng `q.crypto.encrypt`.
- T-6: `state=left` bắt buộc `reason` (audit), bị chặn khi lượt khám đã có `clinical_encounters`, `visit_services` hoặc `prescriptions`. `state=done` chỉ bác sĩ (lễ tân/điều dưỡng/quản lý nhận 403).
- T-7: `POST /patients/merge` bắt buộc `reason`. Nếu cả hai hồ sơ đều có bệnh án, cần `POST /patients/merge/approve {primary_id, secondary_id, reason}` của một bác sĩ khác người gộp (hiệu lực `merge_approval_hours`, mặc định 24, dùng một lần). Lưu `reason`, `approved_by` ở `patient_merges`.
- T-8: `GET /api/public/booking/consent` trả `{version, text}`; trang đặt lịch hiển thị và gửi `consent_version` (sai phiên bản thì 409). Lịch online lưu `consent_version`, `consent_at`; khi check-in gắn hồ sơ thì ghi `patient_consents` (kèm mã lịch) và cập nhật `patients.consent_*` nếu hồ sơ chưa có.
- TH-1 (reception): `GET /followups` không ghi. Tái khám từ đơn thuốc tạo bởi `POST /followups/sync` (có audit), khi khởi động và mỗi 15 phút. Tab Tái khám tự gọi sync trước khi tải. e2e gọi sync trước khi đọc.
- TH-5: bộ giới hạn tần suất dọn khóa hết hạn mỗi 5 phút; IP lấy từ `q.ip`, chỉ dùng `X-Forwarded-For` (phần tử cuối) khi `TRUST_PROXY=1` và `q.headers` có sẵn; giới hạn độ dài họ tên, SĐT, lý do, địa chỉ (tối đa 120/20/300/300).
- T-17 (reception): khóa cần thêm ở `docs/legal-keys/reception.json`; code đã dùng mặc định khi thiếu.

## Đề xuất sửa core
- `core/app.js`: đưa `req.headers` (hoặc `q.headers`) vào `q`, hoặc tính `q.ip` theo `TRUST_PROXY=1` + `X-Forwarded-For`. Trước khi core làm, `TRUST_PROXY` chưa có tác dụng trong reception (không có header để đọc).
- `core/db.js`/`core/app.js`: `audit_log.detail` của module khác (admin.js:232) cũng nên chỉ ghi tên trường (T-5 phần admin).

## Phân quyền theo vai trò (ROLES_BRIEF)
- Admin không có quyền ngoại lệ ở module này: mọi route/menu tiếp đón trả 403 cho admin. Lịch làm việc, phòng, nghỉ phép là việc của manager.
- Technician: đọc và gọi số hàng chờ (GET /queue, POST /queue/call-next, /queue/:id/recall, GET /queue/calls, GET /rooms) chỉ ở phòng có mã bắt đầu bằng XN, LAB, CDHA, CLS, IMG (quy ước mã phòng, cần xác nhận với phòng khám). Không thấy lý do khám/ưu tiên, không đổi trạng thái, không xem hồ sơ bệnh nhân.
- Xem CCCD đầy đủ: chỉ manager, có lý do, ghi audit.
- Tái khám lấy ghi chú từ lời dặn của bác sĩ trong đơn thuốc (dvice), nên bác sĩ không nên ghi chẩn đoán vào lời dặn.

## Đợt phase 4 (bổ sung)
- TD-01: `PUT/GET /api/reception/patients/:id/photo` (ảnh webcam JPEG/PNG ≤ ~300KB, bảng `patient_photos`, audit `update_photo`/`view_photo`).
- TD-19: nhắc 24h + 2h (`appointment`, `appointment_2h`), khung yên tĩnh qua settings `reception.quiet_hours` (mặc định 21:00-07:00, rỗng = tắt), `POST /api/reception/reminders/:id/reply` (1 xác nhận, 2 huỷ), thử lại 3 lần và đổi Zalo sang SMS. Gửi thật cần đăng ký Zalo OA/SMS Brandname.
- Giao diện: toolbar, App.empty, form-grid, nút Đăng ký khám từ danh sách bệnh nhân, mã vạch Code128 trên phiếu.
- Chưa làm: ảnh QR (cần bộ mã hóa QR), OTP/captcha thật, thiết bị phòng. Xem status trong docs/spec/01.json.


## Đợt 2: giai đoạn 5-7, mã QR, khu vực (WAVE2)

| Mã | Nội dung | API chính | Giao diện |
|---|---|---|---|
| TD-02/10 | QR trên thẻ bệnh nhân (`BN:<mã>`) và phiếu khám (mở trang theo dõi số). QR dựng ở máy chủ bằng `core/qr` | `GET /patients/:id/qr`, `GET /qr?text=`, visits trả `qr_svg`, `qr_url` | register, patients |
| TD-11 | Check-in bằng QR/mã hẹn; cảnh báo đến sớm/muộn | `POST /scan`, `POST /checkin`, `GET /appointments/:id/qr` | appointments (camera BarcodeDetector + ô nhập) |
| TD-03 | Đọc QR CCCD gắn chip `số|CMND cũ|họ tên|ddmmyyyy|giới tính|địa chỉ|ddmmyyyy` | `POST /cccd/parse` | patients (form tạo hồ sơ) |
| TD-16 | Phòng (loại, sức chứa, bật/tắt, bảo trì), thiết bị, lịch bảo trì, dịch vụ cần thiết bị | `/rooms`, `/equipment`, `/maintenance`, `/service-requirements`, `/slots?room=&service_id=` | queue_rooms |
| TD-13 | Kiosk | `/kiosks`, `/kiosk-alerts`, công khai `/api/public/kiosk/{config,identify,ticket,register,report}` (cần mã kiosk `k`) | queue_kiosk.html, queue_kiosks |
| TD-25 | Màn hình TV | `GET /api/public/reception/display?layout=`, `/tv-layouts` | queue_tv.html, queue_kiosks |
| TD-26 | Theo dõi số qua QR, báo một lần khi còn 3 người | `GET /api/public/track/:token` | queue_track.html |
| TD-22 | Vắng cuối ngày, gọi lại, cờ, bệnh nặng, tỷ lệ bỏ hẹn | `/noshow/sweep`, `/recall-list`, `/callbacks`, `/noshow-stats` | followups_recall |
| TD-27 | Báo cáo + xuất Excel | `GET /report` | appointments_report |
| TD-28 | Nhập/xuất hàng loạt | `POST /patient-import`, `GET /patient-import/template`, `GET /patient-export` | patients_import |

Tất cả đường dẫn `/api/reception/...` trừ khi ghi khác.

**Phạm vi khu vực**: danh sách/tìm bệnh nhân, lịch hẹn, hàng chờ, lượt khám, tái khám, nhắc, thống kê lọc theo `q.scope` (patients; báo cáo dùng reports); mở bản ghi ngoài phạm vi trả 403; bản ghi mới gắn chi nhánh người dùng; `GET /doctors` chỉ trả bác sĩ trong phạm vi; đặt lịch ngoài phạm vi bị chặn. Trang đặt lịch online nhận `?clinic=MÃ` (header X-Clinic) và cho chọn chi nhánh (`/api/public/booking/branches`).

**Lịch làm việc nhân sự**: nếu `ctx.services.hrSchedule.canBook(doctorId, startAt)` có thì đặt lịch/đổi giờ bị chặn khi trả `{ ok: false, reason }` và khung giờ đó bị loại khỏi danh sách trống. Lỗi dịch vụ không chặn đặt lịch.

**Phòng khám read_only** (quá hạn thanh toán): `POST /visits` và các thao tác gọi số/hàng chờ khai báo `allowReadOnly`; chỉ nhận lượt `priority_reason = emergency`, đăng ký thường trả 402; tra cứu và xuất dữ liệu không bị khóa.

**Căn cứ pháp lý**: Luật BVDLCN (đồng ý xử lý, kiosk/TV không hiện tên đầy đủ, xuất danh sách chăm sóc chỉ người đồng ý nhận tin, ghi nhật ký xuất); khóa pháp lý mới ở docs/legal-keys/reception.json.

**Chưa làm bằng code**: gửi Zalo/SMS thật (TD-14 OTP/captcha, TD-19, TD-21, TD-26) cần đăng ký nhà cung cấp; đọc trạng thái giấy máy in tự động cần máy in hỗ trợ; WebSocket cần lõi hỗ trợ (TV đang hỏi mỗi giây).


## Kênh thông báo cho người bệnh (Đợt 8)

- Cài đặt `reception.patient_channel`: `app_then_sms` (mặc định), `app_only`, `sms_only`. API `GET / PUT /api/reception/notify-config` (quản lý), giao diện ở trang Tái khám (Gửi nhắc). `PUT` là cài đặt của CẢ phòng khám: chỉ chủ phòng khám hoặc người có phạm vi mọi khu vực (quản lý mọi khu vực); audit ghi giá trị cũ (`from`) và mới. Khách đặt online lần đầu (không có `patient_id`) với `app_only` bị bỏ qua với lý do "Khách chưa có hồ sơ (đặt online lần đầu)"; giao diện cảnh báo khi chọn `app_only`. Mọi lời gọi `notifyPatient` truyền thêm `patientIds` (hồ sơ đã gộp). Lỗi tạm khi gửi app tin "sắp đến lượt": thử lại ở lần quét sau, tối đa 3 lần cho mỗi lượt (đếm trong bộ nhớ) rồi mới ghi lỗi. Tin "sắp đến lượt" trong app không có tên phòng (tên phòng là chuỗi tự do, có thể lộ chuyên khoa): "Mời bạn có mặt gần khu khám và theo dõi màn hình gọi số."; không đặt tên phòng mô tả chuyên khoa.
- Nhắc lịch, xác nhận đặt lịch, tái khám, danh sách chờ, sắp đến lượt: `notifyPatient` trả > 0 thì tin vào app (dòng nhắc ghi `channel = 'app'`, `mode = 'app'`); chưa có app thì SMS / Zalo như cũ; `app_only` thì bỏ qua với lý do "Người bệnh chưa dùng app". Nội dung trong app: tiêu đề ngắn + giờ, ngày, chi nhánh, không có chẩn đoán / kết quả. Vẫn kiểm trạng thái lịch hẹn, khung yên tĩnh và hạn 24 giờ trước khi gửi.
