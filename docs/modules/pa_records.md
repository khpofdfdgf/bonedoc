# Module pa_records: hồ sơ khám và kết quả trên app bệnh nhân

Phòng khám: `modules/pa_records.js` (+ `modules/pa_records/{core,routes}.js`), feature `patient_app`.
Nền tảng: `platform/modules/patient_records.js`. Giao diện: màn hình `records, visit, results, result`, thẻ `new_results`,
trang nhân viên `pa_results`, `pa_settings`.

## Bảng
`pa_publications(kind, ref_id, status, by_user, by_name, at, reason, notified_at)`, UNIQUE(kind, ref_id).
`status`: `auto` (chưa ai thao tác, chỉ lưu mốc đã báo) | `published` (nhân viên phát hành) | `held` (giữ) | `released` (bác sĩ đã báo bệnh nhân, cho hiện).
`kind`: `lab`, `imaging` (ref_id = visit_services.id), `ext_lab` (ph_lab_orders.id), `ext_imaging` (ca CĐHA đối tác, `ctx.services.imagingExt`).

## Chính sách hiện kết quả
Kết quả được tính là "đã duyệt": `clinical_lab_orders.stage = 'approved'` (hoặc dịch vụ `done` ghi trực tiếp), báo cáo CĐHA `approved`,
`ph_lab_orders.status = 'resulted'`, ca đối tác `completed`. Trạng thái (`stateOf`), theo thứ tự:

| Trạng thái | Điều kiện |
|---|---|
| `pending` Chưa duyệt | chưa duyệt |
| `held` Đang giữ | publication `held` (thắng mọi quy tắc khác) |
| `visible` | publication `released` (bác sĩ cho hiện) |
| `critical_wait` | nguy kịch (chỉ số LL/HH, hoặc đối tác đánh dấu) và `critical_hold` = 1 |
| `visible` | publication `published` |
| `wait_manual` | `results_policy = manual` |
| `delay` / `visible` | `after_approval`: hiện khi đã qua `results_delay_hours` kể từ lúc duyệt |

Bệnh nhân chỉ thấy `visible`. Kết quả chưa hiện trả 404 (không lộ có tồn tại), kể cả tệp ảnh/PDF. Trong lượt khám,
dịch vụ có kết quả chưa hiện chỉ ghi "Đang xử lý".

## Dịch vụ `ctx.services.pa_records` (nền tảng gọi qua callTenant)
`visits`, `visit`, `results`, `result`, `file`, `journey`, `sweep`. Tham số luôn có `patientId` (từ pa_links), `accountId`, `profileId`.
Dịch vụ tự giải gộp hồ sơ (`resolvePatient`, `patientIds`) và kiểm tra từng bản ghi thuộc đúng bệnh nhân.
Mỗi lần xem: `audit_log` (`username patient_app`, action `patient_app_view`, entity `visit|result|result_file|patient`, detail có `account_id`).
Tệp ảnh/PDF chỉ trả khi `fileId` thuộc chính kết quả đó; mime chỉ nhận PDF, ảnh, DICOM.

## Lộ trình bệnh nhân
`journey({ patientId, accountId, profileId, from, to, cursor, limit })` dựng mốc từ bảng nguồn, không đọc `completion_events`.
Mặc định `from` = hôm nay − 180 ngày, `to` = hôm nay + 180 ngày; khoảng tối đa 400 ngày, `limit` mặc định 50 và tối đa 100.
Kết quả sắp tăng dần theo `sort_at`, `kind`, `id`; cursor là base64url của `sort_at|kind|id`.
Mỗi lần gọi thành công ghi `patient_app_view` với `what='journey'`.

Các `kind`: `appointment`, `visit_registered`, `visit_started`, `exam_completed`, `visit_closed`, `service_ordered`,
`sample_collected`, `service_in_progress`, `service_completed`, `prescription_issued`, `medication_delivered`, `followup_due`.
Mốc ngày-only giữ `at='YYYY-MM-DD'`, `time_precision='date'`; mốc giờ trả offset `+07:00`. Kết quả chỉ có `result={kind,id}` khi
`stateOf='visible'`; `result_status` là `waiting|processing|ready`, không lộ `held/critical_wait/wait_manual/delay`, publication hay actor KTV.
Chẩn đoán theo `patientapp.show_diagnosis`; thuốc theo `patientapp.show_prescriptions`. Lịch hẹn không trả `guest_*`, ghi chú, SĐT;
giao thuốc không trả người nhận, shipper, OTP hay tọa độ. CĐHA đối tác chỉ lấy ca `completed` từ `imagingExt`; thư viện ảnh `img_lib_*`
không tạo mốc kết quả.

## Tác vụ nền
`setInterval` 60 giây (`unref`, bọc try). Với mỗi bệnh nhân có liên kết app (`linkedPatientIds`), kết quả `visible` chưa báo và hiện trong
`patient_app_records.notify_window_days` (7) ngày gần đây: gửi MỘT thông báo `notifyPatient` "Có kết quả mới tại <phòng khám>"
(nội dung "Mở app để xem kết quả."), đánh dấu `notified_at`. Không đưa tên xét nghiệm hay giá trị vào thông báo.
Bác sĩ bấm cho hiện/nhân viên phát hành thì quét ngay. Kiểm thử gọi `services.pa_records.sweep()`.

## Route nhân viên `/api/pa-records/...`
| Route | Vai trò | Việc |
|---|---|---|
| `GET /results?status=&q=&days=` | doctor, technician, manager | danh sách + trạng thái, lọc theo khu vực `records` |
| `POST /results/:kind/:id/hold` {reason} | như trên | giữ lại, lý do >= 3 ký tự |
| `POST /results/:kind/:id/release` {note?} | doctor | "Đã báo bệnh nhân, cho hiện" |
| `POST /results/:kind/:id/publish` | doctor, technician, manager | phát hành / bỏ giữ; nguy kịch khi bật giữ: 409 |
| `GET/PUT /settings` | admin, manager | mọi khóa `patientapp.*`, kiểm tra từng giá trị, ghi `pa_settings_update` |

## Route bệnh nhân `/api/patient/...`
`records`, `records/:code/journey`, `records/:code/visits/:id`, `results`, `results/:code/:kind/:id`, `results/:code/:kind/:id/files/:fileId`.
Hồ sơ người từ `profile_id` (kiểm tra thuộc tài khoản); liên kết từ `pa_links`; không nhận `patient_id` từ trình duyệt.

## Giới hạn
- Danh sách nhân viên chỉ gồm CĐHA đối tác của bệnh nhân đã liên kết app (hợp đồng imagingExt chỉ có `resultsForPatient`).
- "Giấy tờ đã ký" chỉ hiện loại/mã/ngày, không hiện nội dung.
