# Module `pa_meds` và `patient_meds` (thuốc đang dùng, nhắc uống thuốc)

Nhóm TH, Đợt 3. Hai phần: dịch vụ ở phòng khám (`modules/pa_meds.js`) và mô-đun nền tảng (`platform/modules/patient_meds.js`).
Gói tính năng: `patient_app`.

## Dịch vụ phòng khám `ctx.services.pa_meds`
- `current({ patientId, accountId?, profileId?, today? })` -> `{ enabled, as_of, prescriptions, items }`.
  Đơn kê trong 180 ngày (`q.legal.patient_app_meds.rx_lookback_days`), trạng thái khác `cancelled`.
  Mỗi thuốc: tên, hoạt chất, hàm lượng, dạng bào chế, liều, tần suất, `times_per_day` (đọc từ chữ "3 lần/ngày", "mỗi 8 giờ", "sáng, tối"), đường dùng, số ngày, cách dùng,
  `start_date` = ngày kê, `end_date` = bắt đầu + số ngày - 1, `active`, `days_left`, `dispense_status` (none/partial/full theo `dispensed_qty`), bác sĩ, mã đơn, mã đơn quốc gia.
  `items` = các thuốc còn trong thời gian dùng.
- `prescription({ patientId, id, ... })` -> một đơn; 404 nếu không thuộc bệnh nhân (kể cả hồ sơ đã gộp), đã hủy hoặc quá hạn tra cứu.
- `patientapp.show_prescriptions = 0`: `current` trả `enabled: false` và không có đơn; `prescription` trả 403.
- Mỗi lần xem ghi `audit_log` (`patient_app_view`, detail có `account_id`, `profile_id`).

## Bảng nền tảng (cột nhạy cảm mã hóa bằng khóa chủ `pctx.patient.enc`)
- `pa_self_meds(id, profile_id, name_enc, dose_enc, note_enc, active, created_at, updated_at)`
- `pa_med_reminders(id, profile_id, source rx|self, ref, name_enc, times JSON, start_date, end_date, active, created_at)`. `ref` của đơn = `<MÃ PK>:<id dòng thuốc>`.
- `pa_med_doses(reminder_id, date, time, taken_at)`, khóa chính (reminder_id, date, time). Bỏ đánh dấu thì xóa dòng.

## Route (`/api/patient/meds`, `profile_id` mặc định là hồ sơ bản thân, luôn kiểm tra thuộc tài khoản)
| Route | Việc |
|---|---|
| `GET /meds` | thuốc từ phòng khám + tự khai + lời nhắc; tự tắt lời nhắc của thuốc không còn trong đơn đang dùng (đơn bị hủy) |
| `GET /meds/rx/:code/:id` | chi tiết đơn; `patient_id` lấy từ `pa_links` |
| `POST /meds/self`, `PUT /meds/self/:id`, `POST /meds/self/:id/delete` | thuốc tự khai |
| `POST /meds/reminders`, `PUT /meds/reminders/:id`, `POST /meds/reminders/:id/delete` | lời nhắc. Đơn: ngày lấy trong phạm vi đơn; giờ mặc định theo số lần/ngày |
| `GET /meds/today?date=` | các liều trong ngày + trạng thái đã uống |
| `POST /meds/doses` `{reminder_id, date, time, taken}` | đánh dấu / bỏ đánh dấu |
| `GET /meds/reminders.ics?names=0\|1` | lịch .ics |

Gợi ý giờ: 1 lần 08:00; 2 lần 08:00, 20:00; 3 lần 07:00, 12:00, 19:00; 4 lần 07:00, 11:00, 15:00, 21:00; nhiều hơn thì chia đều 07:00-22:00. Người dùng sửa được.

## Tệp .ics (RFC 5545)
CRLF, gấp dòng 75 octet UTF-8 (không cắt giữa ký tự), `UID` (`med-<id>-<HHmm>@pa-meds`), `DTSTAMP` UTC, `DTSTART` giờ địa phương không gắn múi giờ,
`RRULE:FREQ=DAILY;UNTIL=<ngày kết thúc>T235959`, `VALARM` (`TRIGGER:PT0S`). Mỗi giờ uống một sự kiện. Mặc định tiêu đề "Đến giờ uống thuốc", không ghi tên thuốc; `names=1` mới ghi.
Không có lời nhắc còn hiệu lực: 404.

## An toàn
Mọi màn hình hiện "Không tự ý đổi liều. Hỏi bác sĩ, dược sĩ khi có thắc mắc." và "Không bán thuốc kê đơn qua app". Tin nhắn ngoài app không chứa tên thuốc (nhóm này không gửi tin ngoài app).

## Giao diện (`web/src/patient`)
`screens/meds.jsx` (tab Thuốc), `med_rx.jsx` (?clinic=&id=), `med_self.jsx` (?id=), `med_reminders.jsx`, `cards/meds_today.jsx` (order 15), `th/parts.jsx`, `th/th.css`.
Kiểm thử: `tests/pa-meds.test.js`; kịch bản `scripts/ui-flows/pathuoc.js` (+ `pathuoc-seed.js`).
