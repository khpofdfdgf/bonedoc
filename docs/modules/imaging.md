# Module imaging: CĐHA gửi đối tác (CT, MRI...)

Tệp: `modules/imaging.js`, `modules/imaging/dicom.js`. Bảng `img_ext_orders`, `img_ext_files`, `img_ext_file_parts` (BLOB = `ctx.crypto.encryptBuffer`).
Trang: `img_orders` (nhân viên), `img_ptl_orders`, `img_ptl_stats` (đối tác loại imaging), `web/src/pages/imaging/` (Uploader, ViewerPanel).

## Luồng
Bác sĩ chỉ định dịch vụ `category = 'imaging'` -> nhân viên "Gửi đối tác chụp" (bắt buộc `consent: true`, ghi `audit_log` `consent`) -> phiếu hẹn có mã ca `CD-XXXXXXXX` + QR
-> đối tác hẹn giờ / chụp / tải ảnh / báo cáo -> **Nộp** (`clinical_alerts` kind `imaging_ext` cho bác sĩ chỉ định và bác sĩ của lượt khám)
-> phòng khám xem ảnh, **Nhận kết quả**: ca `completed`, `visit_services.status = 'done'` kèm tóm tắt kết luận, `clinical_imaging_studies` loại `partner` (accession = mã ca).
Trạng thái: sent, scheduled, in_progress, submitted, completed, cancelled.

## Tải tệp
`POST /api/imaging/ptl/orders/:id/files {name,size,kind}` -> `PUT .../files/:id/parts/:n {data: base64}` (phần 1 MB, đúng độ dài) -> `POST .../complete`.
Complete kiểm tra đủ phần, kích thước, chữ ký tệp (DICM byte 128, JPG, PNG, %PDF), tính sha256, đọc tiêu đề DICOM (uid, modality, số khung, tên + ngày sinh) và so với hồ sơ:
`patient_match` ok | mismatch | unknown. Có tệp lệch -> `mismatch = 1` (đối tác và phòng khám đều thấy; nộp thì cảnh báo ghi "LỆCH"); `accept` trả 409 `need_confirm` cho tới khi gửi `confirm_mismatch: true`.
Giới hạn: `imaging_partner.max_file_mb` (100), `max_order_mb` (2048). Đọc DICOM: Explicit/Implicit VR Little Endian; Big Endian và Deflated không đọc được tiêu đề (match = unknown).

## Route
Cổng đối tác (`roles: ['partner']`, kiểm tra `partner_type = 'imaging'` + `partner_id`; ca của đối tác khác trả 404): `/api/imaging/ptl/` `orders`, `orders/:id`, `orders/:id/status`, `orders/:id/files`,
`files/:id/parts/:n` (PUT), `files/:id/complete`, `files/:id/delete`, `files/:id/download`, `orders/:id/series`, `orders/:id/report`, `orders/:id/submit`, `lookup?code=`, `stats?month=`.
Thông tin bệnh nhân gửi đối tác: họ tên, ngày sinh, giới, + cảnh báo an toàn/thông tin lâm sàng ngắn do nhân viên nhập. Không SĐT trừ khi `settings imaging.share_phone = '1'`; không tiền sử, dị ứng, mã bệnh nhân.
Phòng khám: `/api/imaging/` `partners`, `config`, `candidates`, `orders` (GET/POST), `orders/:id`, `orders/:id/cancel`, `orders/:id/slip`, `orders/:id/series`, `files/:id/download`, `orders/:id/accept`, `reconcile?partner_id=&from=&to=` (kế toán, quản lý).
Quyền xem ảnh/báo cáo: bác sĩ chỉ định, bác sĩ của lượt khám, bác sĩ có phạm vi `records` của chi nhánh; KTV cùng chi nhánh. Mọi lần xem/tải ghi `audit_log` (`view img_ext_images`, `download img_ext_file`).

## Dịch vụ `ctx.services.imagingExt`
`resultsForPatient({patientIds})`, `fileForPatient({patientIds, fileId})`, `studiesFor(visitServiceId)` đúng hợp đồng 6.3 (chỉ ca `completed` cho app bệnh nhân).

## Việc ngoài phạm vi / giới hạn
Chưa có tác vụ xóa ảnh theo thời hạn lưu; phần tải lên giữ trong RAM khi ghép (tệp ≤ 100 MB); chưa trả lại ca đã nộp cho đối tác sửa; hủy ca chỉ khi chưa nộp.