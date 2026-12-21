# Module clinical (Khám & Điều trị)

Tệp: `modules/clinical.js`, `modules/clinical/{data,adapter}.js`, `public/modules/clin_{exam,records,orders}.js`.
Bảng riêng: `clinical_encounters`, `clinical_addenda`, `clinical_icd10` (~150 mã), `clinical_interactions` (~35 cặp), `clinical_alert_overrides`, `clinical_rx_prints`, `rx_templates`, `clinical_documents`.

## Luồng
Hàng chờ `GET /api/clinical/queue` -> `POST /visits/:id/start` (visits.status=examining, tạo bệnh án, mỗi lượt khám một bệnh án) -> sinh hiệu `PUT /encounters/:id/vitals` (bác sĩ/điều dưỡng; giá trị phi lý cần `confirm`) -> `PUT /encounters/:id` (lý do, bệnh sử, khám, ICD-10 chính/kèm theo, kết luận, hướng xử trí) -> `POST /encounters/:id/prescribe` -> `POST /encounters/:id/orders` -> `POST /encounters/:id/finish` (visits.status=done, finished_at; `followup_date` ghi vào `prescriptions.followup_date`; nếu không có đơn thì tạo đơn rỗng "Hẹn tái khám" chỉ để mang ngày) -> `POST /encounters/:id/sign`.
Sau finish bệnh án khóa (409 khi sửa); chỉ `POST /encounters/:id/addendum` (lý do, nội dung, người, thời điểm, bản chụp trước đó).

## API khác
- ICD-10: `GET /icd10?q=` (không phân biệt dấu), `POST /icd10` (admin, cập nhật danh mục).
- Kê đơn: `POST /encounters/:id/check-rx`; cảnh báo chặn (dị ứng, tương tác chống chỉ định/nghiêm trọng) trả `{ok:false, needs_confirmation:true, required_keys, warnings}`; gửi lại với `override_reasons: {key: lý do}`, được lưu ở `clinical_alert_overrides`. `POST /prescriptions/:id/cancel`, `/prescriptions/:id/print` (HTML, lần in thứ 2 trở đi có "BẢN SAO"), `/prescriptions/:id/national` (adapter mock).
- CLS: `GET /orders`, `POST /orders/:id/cancel` (lý do), `POST /orders/:id/result`; cảnh báo trùng chỉ định trong 24 giờ (`confirm_duplicate`).
- Tra cứu: `GET /records?q=`, `GET /records/:patientId` (lọc icd, from, to, doctor_id), `GET /records/:patientId/access-log` (admin/quản lý). Mọi lần xem ghi `audit_log` (entity `patient_record`).
- Mẫu đơn: `/templates` (GET/POST/DELETE mềm). Giấy: `POST /encounters/:id/documents` (`sick_leave`, `referral`), `/documents/:id/print`, `/documents/:id/cancel`.

## Căn cứ pháp lý đã áp dụng
- Thông tư 52/2017/TT-BYT (sửa đổi bởi 04/2022/TT-BYT): ghi hoạt chất + hàm lượng, liều, số lượng, đường dùng, cách dùng, số ngày; tối đa ngày từ `legal.prescription` (`max_days_normal` 30, `max_days_chronic` 90, `max_days_narcotic_acute` 10); gây nghiện/hướng thần/tiền chất tách đơn riêng, bắt buộc địa chỉ người bệnh; bác sĩ phải có `practice_license_no`; trẻ dưới 72 tháng ghi tháng tuổi, cân nặng, người giám hộ.
- Lưu đơn gây nghiện/hướng thần theo `legal.records_retention_years.narcotic_psychotropic_rx` (in trên đơn).
- Quyền xem bệnh án (C-1): chỉ `doctor`/`nurse`, KHÔNG còn mặc định cho admin (T-12; admin cần vai trò doctor/nurse). Được xem/ghi khi: (1) bác sĩ điều trị của lượt/bệnh án; (2) bác sĩ/điều dưỡng cùng chi nhánh với lượt đang `waiting`/`examining`; (3) bác sĩ đã từng khám bệnh nhân (cùng chi nhánh, chỉ đọc); (4) có quyền truy cập khẩn cấp còn hạn (chỉ đọc). Hàng chờ, tra cứu bệnh nhân, danh sách CLS lọc theo `branch_id`. Còn lại: 403 kèm hướng dẫn dùng "phá kính". Ghi audit mọi lần xem/in.
- Truy cập khẩn cấp: `POST /break-glass {patient_id|patient_code, reason}` (lý do tối thiểu 15 ký tự, hiệu lực 60 phút; audit `break_glass` mức `high`; các lần xem sau đó audit `level:high`). Quản lý: `GET /break-glass[?pending=1]` (lọc theo chi nhánh người truy cập hoặc bệnh nhân), `POST /break-glass/:id/review {outcome: justified|violation, note}` (xem xét xong thì thu hồi quyền; không tự xem xét lượt của mình). Bảng `clinical_break_glass`.
- Giấy phép hành nghề (T-3): `core/license.js` (số CCHN + `hr_licenses` còn hạn, không thu hồi) cho kê đơn, ký, cấp giấy, addendum.
- Toàn vẹn bệnh án (T-1, T-2): kết quả CLS bị chặn (409) khi bệnh án khóa, cần quyền trên lượt khám, ghi người nhập ở `clinical_order_results`; mỗi lần sửa bệnh án/sinh hiệu lưu giá trị cũ ở `clinical_revisions`; hoàn tất khám kiểm tra `clinical.required_fields_on_finish`; ký băm gồm bệnh án, đơn, chỉ định/kết quả, addendum (`clinical_signatures`), kiểm tra lại bằng `GET /encounters/:id/verify`; addendum chỉ bác sĩ phụ trách, có lý do.
- Kê đơn dài ngày (TH-10): cờ `chronic` (90 ngày) chỉ hợp lệ khi ICD chính thuộc `prescription.chronic_icd_prefixes` (mặc định trong module, CẦN đối chiếu danh mục bệnh mạn tính của Bộ Y tế).
- Khóa đề xuất thêm vào `config/legal-params.json`: xem `docs/legal-keys/clinical.json`.
- Khóa đề xuất chưa có trong `config/legal-params.json`: `sick_leave.max_days_per_certificate` (mặc định 30, cần pháp chế xác nhận), `prescription.max_days_psychotropic` (mặc định = gây nghiện cấp tính).

## Phase 4: tính năng mở rộng (`modules/clinical/ext.js`, dữ liệu `ext_data.js`, QR `qr.js`)
- KB-03/04/06: `GET /symptoms?q=`, `GET /exam-systems`, `PUT /encounters/:id/structured` (khám theo hệ cơ quan `exam_json`, mẫu chuyên khoa `template_id` + `form_data` gộp không thay thế, `pregnancy`, `reviewed_copy`); mẫu: `GET/POST/PUT/DELETE /enc-templates` (13 mẫu dựng sẵn; bệnh án giữ bản chụp mẫu lúc áp dụng). `GET /encounters/:id/print` in bệnh án.
- KB-08/10: `POST /encounters/:id/copy-from` (đánh dấu, buộc rà soát trước `finish`), `GET /encounters/:id/revisions` (giá trị cũ mã hóa ở bảng), `GET /encounters/:id/audit-log[?format=csv]` (quản lý).
- KB-09: `POST /encounters/:id/attachments` -> `PUT /attachments/:id/parts/:n` (base64, ≤1 MB/phần) -> `POST /attachments/:id/complete`; `GET /attachments/:id/download`; `POST /attachments/:id/delete` (lý do). Tối đa `clinical.attachment_max_mb` (20), định dạng `clinical.attachment_allowed_ext`; kiểm tra chữ ký tệp; mã hóa AES-256-GCM.
- KB-12/14: item kê đơn nhận `mg_per_kg`; `POST /encounters/:id/dose-calc`; cảnh báo `max_dose` (bảng `clinical_dosing`); `POST /encounters/:id/allergy` ghi vào `patients.allergy`.
- KB-11/13/16: `GET /drugs` có `stock`; `GET/POST /advice`; `GET /templates/:id/expand`, `GET /prescriptions/:id/expand` (cờ `inactive`/`out_of_stock`).
- KB-17: `GET /prescriptions/:id/qr` (SVG), `GET /verify-rx?code=RX|mã|xác-thực`; đơn in có QR.
- KB-18: tự gửi khi kê đơn (tắt: `settings clinical.national_rx_auto=0`), `GET /national/queue`, `POST /national/retry`, `POST /national/:id/resend`; lỗi thử lại tối đa 5 lần (giãn cách 2^n phút, chạy mỗi phút). Thử lỗi: `settings clinical.national_rx_mock_fail=<số lần>`.
- KB-19/21: mã vạch `CDyyyymmdd-nnnn` mỗi chỉ định; cảnh báo cản quang/thai kỳ (`confirm_warnings`); `GET /imaging/mwl` (DICOM MWL mô phỏng).
- KB-20: `clinical_lab_refs` điền khoảng tham chiếu theo giới/tuổi khi KTV bỏ trống; `GET /lab-refs`.
- KB-23/24: số giấy `NOyyyy-nnnnn` / `CTyyyy-nnnnn` liên tục theo năm, cảnh báo chồng khoảng nghỉ (`confirm_overlap`), `to_facility_code` (BHYT), `POST /documents/:id/sign` (mock, `settings clinical.sign_mode`).
- KB-25: `GET/POST /patients/:pid/chronic`, `GET /chronic/defaults`, `GET /chronic/:id/chart`, `POST /chronic/:id/close`.
- KB-26: `GET /reports/followup-adherence?from=&to=` (đúng hẹn = quay lại ≤ `clinical.followup_grace_days` ngày sau hẹn).
- Giao diện: tab `clin_exam` (hàng chờ trái, phiếu khám), `clin_records`, `clin_orders`, `clin_lab`, `clin_breakglass`, `clin_templates`, `clin_national`.

## Chưa làm
Sơ đồ răng (KB-07), PACS/DICOM viewer (KB-22), báo cáo chuyên môn tổng hợp (KB-29), ngoại tuyến/đồng bộ (KB-30), chống chỉ định thai kỳ/suy gan/thận khi kê đơn, nhận kết quả CLS tự động HL7, nhắc dùng thuốc mạn tính định kỳ, ký số CA thật (hiện SHA-256 nội bộ + adapter mock, cần nhà cung cấp chữ ký số), Đơn thuốc quốc gia chế độ thật (mock, cần đăng ký với cơ quan quản lý).
## Kỹ thuật viên: xét nghiệm & CĐHA (tab `clin_lab`, vai trò technician + doctor)
Phạm vi theo `docs/ROLES_BRIEF.md`. KTV chỉ thấy: mã BN, họ tên, năm sinh, giới, chỉ định, ghi chú chỉ định, chẩn đoán sơ bộ bác sĩ ghi (`note`, `dx_hint` khi `POST /encounters/:id/orders`). Mọi route bệnh án/đơn/hàng chờ vẫn 403 với KTV; admin không có quyền ngoại lệ ở clinical.
- `GET /lab/worklist?date=&stage=&category=&q=&branch_id=` (branch_id chỉ được là chi nhánh của mình). Trạng thái: `ordered` (chờ lấy mẫu) → `collected` → `in_progress` → `resulted` → `approved`.
- `POST /lab/:id/collect` (KTV) nhận mẫu: ghi người, giờ, mã mẫu/barcode `MSyyyymmdd-nnnn`. `POST /lab/:id/start`.
- `POST /lab/:id/result` (KTV): XN `values[{name,value,unit,ref_low,ref_high,crit_low,crit_high}]` (cờ N/L/H/LL/HH tự tính); CĐHA `description` + `conclusion` (bắt buộc). Cần giấy phép hợp lệ (`checkLicense`) khi trả. Nếu `settings['clinical.lab_require_approval']='1'`, kết quả dừng ở `resulted` và `POST /lab/:id/approve` do KTV khác (≠ người nhập, có giấy phép) duyệt.
- `POST /lab/:id/correct {reason, ...}`: đính chính kết quả đã trả; lưu bản cũ ở `clinical_lab_corrections`.
- `GET /lab/:id`: bác sĩ chỉ thấy giá trị khi đã trả/duyệt. Kết quả LL/HH tạo `clinical_alerts` cho bác sĩ chỉ định: `GET /lab/alerts[?open=1]`, `POST /lab/alerts/:id/ack`.
- Bảng: `clinical_lab_orders`, `clinical_lab_values`, `clinical_lab_corrections`, `clinical_order_notes`, `clinical_alerts`; `clinical_order_results` vẫn ghi người trả. Tab `clin_orders` (chỉ định CLS, bác sĩ/điều dưỡng) giữ lại; chỉ định đã vào quy trình KTV không ghi kết quả/hủy bằng route cũ (409).
- Truy cập khẩn cấp chỉ cho doctor/nurse; xem xét lại chỉ manager (không còn admin).


## Đợt 2 (giai đoạn 5-7, khu vực, giao thuốc)

**Phạm vi khu vực (thay quy tắc cùng chi nhánh C-1).** Lý do được xem bệnh án: `treating` (bác sĩ điều trị), `queue` (ca chờ/khám ở chi nhánh của người dùng), `prior` (bác sĩ từng khám, bản ghi trong phần `records` của mình), `linked` (khu vực khác được liên kết phần `records`, chỉ đọc, audit ghi `source_region`), `break_glass` (truy cập khẩn cấp có lý do, giữ nguyên). Tìm bệnh nhân theo phần `patients` (kết quả có `records_visible`); báo cáo theo phần `reports`. Liên kết chỉ phần `patients` không cho xem bệnh án. Không bắc cầu giữa các nhóm.

**Giao thuốc tận nơi.** `POST .../prescribe` nhận `delivery { recipient_name, address, phone, note }`; bảng `clinical_rx_delivery` (lõi mã hóa address, phone). Chặn đơn có thuốc `narcotic, psychotropic, precursor, radioactive, toxic, special_control` (+ khóa `delivery.blocked_control_classes`). `POST /api/clinical/prescriptions/:id/delivery` (sửa/bỏ khi chưa phát). Dịch vụ `ctx.services.rxDelivery = { get(prescriptionId), listPending({branchIds}) }`: chỉ đơn có lượt khám đã hoàn tất/ký, chưa hủy, chưa có dòng `deliveries`. `GET /api/clinical/rx-delivery/pending` (dược sĩ, quản lý).

**Chế độ chỉ đọc (quá hạn thanh toán).** Các route ghi phiếu khám, sinh hiệu, chẩn đoán, kê đơn, kết thúc khai báo `allowReadOnly`; handler chỉ cho lượt `examining`; mở lượt mới bị 402 trừ lượt ưu tiên (`priority = 1`).

**KB-07** `GET /api/clinical/dental/meta`, `GET /patients/:pid/dental`, `POST /encounters/:id/dental`, `POST /dental/:id/void`, `GET/POST /encounters/:id/drawings`, `POST /drawings/:id/delete`, `GET /encounters/:id/dental/print`.
**KB-22** `GET /imaging/templates`, `GET /imaging/reports`, `GET/POST /imaging/:id/report`, `POST /imaging/:id/approve`, `POST /imaging/:id/studies`, `GET/POST /imaging/config`; quyền `clinical.imaging_report`; dịch vụ `ctx.services.clinicalImaging.approvedReports(patientId)` chỉ trả báo cáo đã duyệt.
**KB-27** `GET/POST /certs`, `POST /certs/:id/revoke`, `GET /sign-queue`, `POST /sign-batch` (tối đa 100, từng tài liệu độc lập).
**KB-29** `GET /reports/summary?from&to&branch_id&doctor_id&format=json|csv|html[&detail=1]`.
**KB-30** `GET /offline/pack`, `POST /sync`, `POST /sync/resolve`; xung đột = có bản sửa mới hơn `base_rev` chạm cùng trường.