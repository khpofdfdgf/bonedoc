# Nhóm HS: hồ sơ khám, kết quả, phát hành kết quả (Đợt 3)

## 1. Đã làm
- **Phòng khám** `modules/pa_records.js` + `modules/pa_records/{core,routes}.js` (feature `patient_app`): bảng `pa_publications`;
  dịch vụ `ctx.services.pa_records` (`visits, visit, results, result, file, sweep`); route `/api/pa-records/{results, results/:kind/:id/hold|release|publish, settings}`;
  tác vụ nền 60 giây báo "Có kết quả mới" một lần; menu `pa_results`, `pa_settings`. Chi tiết: `docs/modules/pa_records.md`.
- **Nền tảng** `platform/modules/patient_records.js`: `GET /api/patient/records`, `records/:code/visits/:id`, `results`, `results/:code/:kind/:id`, `.../files/:fileId` (inline).
- **App**: màn hình `records, visit, results, result`; thẻ `new_results` (25); `web/src/patient/hs/{parts.jsx,hs.css}`. Ảnh DICOM qua `DicomViewer` (`load` gọi API bệnh nhân), JPG/PNG bằng `<img>` từ blob, PDF bằng `openFile`.
- **Nhân viên**: `web/src/pages/pa_results.jsx`, `pa_settings.jsx`.
- Nguồn kết quả: xét nghiệm, CĐHA phòng khám, xét nghiệm gửi ngoài (`ph_lab_orders`), CĐHA đối tác (`imagingExt?.resultsForPatient`, `fileForPatient`).

## 2. Kiểm thử
- `node --test --no-warnings tests/pa-records.test.js`: 7/7 đạt (ma trận chính sách, độ trễ, giữ, nguy kịch cần bác sĩ cho hiện, manual, cô lập bệnh nhân/phòng khám/hồ sơ, hồ sơ gộp, cài đặt + kiểm tra giá trị, thông báo đúng một lần và trung tính, quyền vai trò, phạm vi khu vực, ảnh/PDF/XN ngoài/đối tác, mã hóa tệp, nhật ký).
- Toàn bộ `tests\*.test.js`: 388 test, 387 đạt, 1 lỗi không thuộc HS: `integration: menu, giao diện, route không trùng` (thiếu `web/src/pages/pa_links.jsx` của nhóm LK).
- Dựng giao diện vào `$env:KIROCREW_SCRATCH\w3-HS\dist` đạt (bản dựng của ui-check ở `...\w3-HS\flow\dist`).
- `scripts/ui-flows/pahs.js` (390 px): 9 bước, 0 LỖI; 1 cảnh báo 404 cố ý (đường dẫn trực tiếp tới kết quả nguy kịch chưa hiện). Ảnh: `...\w3-HS\flow\shots\flow_pahs__*.png`.
  Chạy: đặt `WEB_PATIENT_SCREENS=home,records,visit,results,result`, `WEB_PATIENT_CARDS=new_results`, `WEB_PAGES=pa_results,pa_settings`, `WEB_ENTRIES=index,patient` để bản dựng không vướng mã dở của nhóm khác.
- `ui-check --pages pa_results,pa_settings` với `bacsi_kv1, ktv_kv1, admin_kv1, quanly_kv1`: 5 trang React, 0 LỖI.

## 3. Hợp đồng
- Đã dùng: `pctx.patient` (`gather, callTenant, linkFor, profileFromQ, notifyPatient, linkedPatientIds`), `modules/pa/common.js`, `DicomViewer` (bản tạm).
- Chờ nhóm HA: `imagingExt.resultsForPatient/fileForPatient` gọi bằng `?.`; trường dùng: `id, modality, body_part, partner_name, completed_at, findings, conclusion, radiologist_name, critical, visit_id, visit_code, report_pdf_file_id, series[].files[]`. Chưa thử với dịch vụ thật (kiểm thử dùng bản giả).
- Loại ra khỏi mục `imaging` các dịch vụ có `clinical_imaging_studies.kind = 'partner'` để không trùng với `ext_imaging`: cần HA ghi đúng loại `partner`.
- Chờ nhóm DV: `DicomViewer` thật (hiện là bản tạm).

## 4. Pháp lý cần duyệt
`docs/legal-keys/wave3_hs.json`: `patient_app_records.max_delay_hours` (168), `notify_window_days` (7); giữ kết quả nguy kịch; trẻ em/người giám hộ; lưu nhật ký xem.

## 5. Đề xuất sửa phần chung
Không sửa tệp chung nào (không thêm `DEFAULTS`).

## 6. Còn lại / rủi ro
- Danh sách nhân viên chỉ có CĐHA đối tác của bệnh nhân đã liên kết app.
- Thông báo `ref` đơn kết quả không kèm hồ sơ người: nếu đang chọn hồ sơ người nhà khác, màn hình kết quả báo không thấy.
- Giấy tờ đã ký chỉ hiện loại/mã/ngày, không hiện nội dung.
- Thứ tự nạp module: `pa_records` nạp trước `pharmacy`; mã chỉ truy vấn `ph_*` lúc chạy nên không vướng.
