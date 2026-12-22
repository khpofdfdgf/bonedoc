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
Chưa có tác vụ xóa ảnh theo thời hạn lưu; phần tải lên giữ trong RAM khi ghép (tệp ≤ 100 MB); hủy ca chỉ khi chưa nộp; ca completed không trả về được.

## Đợt 5 (nhóm DPS): vị trí đối tác, bác sĩ đọc phim KÝ báo cáo, trả ca
Vị trí lấy từ `q.user.partner_role` (`core/accounts.js`; mặc định `staff`), kiểm ở máy chủ. Cột mới của `img_ext_orders` (ALTER có kiểm `hasColumn`): `critical_note, read_by, read_at, sign_hash, signature, report_source ('doctor'|'pdf'), report_template, draft_by, draft_at, returned_at, return_reason, returned_by`. Bảng mới `img_ext_returns` (nhật ký trả ca, id tăng, `prev_hash`).
- `staff` (tiếp nhận/KTV): mọi việc của cổng cũ trừ ký. `POST /ptl/orders/:id/report` lưu mô tả/kết luận/họ tên/CCHN gõ tay (409 nếu đang có nháp của bác sĩ). `POST /submit` chỉ khi có tệp `report_pdf` sẵn sàng (400 `field: report_pdf`), `report_source = 'pdf'`. `doctor` gọi `/submit`: 409.
- `doctor` (bác sĩ đọc phim, có CCHN): `GET /ptl/worklist` (staff 403; ca mở có ≥ 1 ảnh sẵn sàng; Khẩn -> Ưu tiên -> chờ lâu trước), `GET /ptl/templates?modality=` (mẫu của `modules/clinical/wave2_data.js`; không có mẫu đúng loại thì trả đủ), `POST /report` (nháp; tên/CCHN gõ tay bị bỏ qua; nháp người khác 409 `draft_by_other` trừ `take_over: true`, có nhật ký `report_take_over`), `POST /sign`.
- `/sign`: 403 không phải bác sĩ đọc phim; 409 thiếu CCHN / ca không mở / còn tệp đang tải / nháp người khác; 400 thiếu mô tả (≥ 5), kết luận (≥ 3), `critical_note` (≥ 3 khi nguy kịch), chưa có ảnh/PDF. Họ tên + CCHN lấy từ `users`. `sign_hash = SHA-256(mã ca|mã bệnh nhân|mô tả|kết luận|nguy kịch|họ tên|CCHN)`; `signature = 'MOCK-SIG-' + HMAC` như `approveImaging` (chữ ký MÔ PHỎNG, `signature_mode: 'mock'`). Nhật ký `sign`.
- Nguy kịch: tin `clinical_alerts` 'imaging_ext' giữ tiền tố `[NGUY KỊCH] ` (nguồn `bs_critical` dựa vào đó), kèm "Đã báo: <critical_note>".
- Trả ca: `POST /api/imaging/orders/:id/return {reason ≥ 5}` (doctor/technician xem được ca; ca `submitted`, `completed` 409): `in_progress`, nội dung giữ làm nháp, bỏ chữ ký/mã băm/nguồn, `returned_at`, `return_reason`, nhật ký `return` (kèm mã băm cũ) + dòng `img_ext_returns`.
- `report_state` (ptl): `none|draft|signed|pdf|returned`. Danh sách/chi tiết thêm `ready_images, has_report_pdf, read_by_name, waiting_minutes`; chi tiết thêm `report{...}, can_sign, can_submit_pdf, my_role`. Phòng khám: `read_by_name, signed, sign_hash, report_source, returned_at, return_reason, can_return`.
- Nguồn tin đẩy `modules/push/sources/dp.js`: `dp_ready` (+ `dp_ready_stat` urgent cho ca Khẩn; mốc `img_ext_files.id`, báo ở tệp ảnh sẵn sàng đầu tiên của ca, tệp đang tải chặn mốc tối đa 15 phút), `dp_returned` (bác sĩ, ref `#dp_work`) và `dp_returned_staff` (tiếp nhận, ref `#cd_cases`), mốc `img_ext_returns.id`. Chỉ `users: [id]`.
- Trang: `img_ptl_orders` đổi theo `my_role`; `img_orders` hiện người ký/CCHN/mã băm/nguồn và nút "Trả về đối tác sửa".
## Đợt 9 (nhóm CT)
- **Tiêu đề DICOM:** `modules/imaging/dicom.js` đọc thêm Explicit VR Big Endian và Deflated Explicit VR LE (`node:zlib` `inflateRawSync`, chỉ giải ≤ 64 KB đầu, đầu ra ≤ 8 MB; vượt thì các trường null, `patient_match = 'unknown'`).
- **Xem ảnh trên trình duyệt** (`web/src/ui/dicom`): `parse.js` thêm `inflateDeflated()` (`DecompressionStream('deflate-raw')`), `jpeg-lossless.js` (bộ giải JPEG Lossless Process 14, SV1, tự viết, không phụ thuộc DOM). RLE, JPEG Baseline đã có. JPEG 2000 / JPEG-LS: báo "chưa xem được trên trình duyệt ... phần mềm chuyên dụng".
- **Khóa chống trùng:** `POST /api/imaging/ptl/orders/:id/files` nhận `client_key` (8-64 ký tự `[A-Za-z0-9_-]`). Cột mới `img_ext_files.client_key` + chỉ mục duy nhất `(order_id, client_key)`. Gửi lại cùng mã trả đúng tệp cũ kèm `duplicate: true`, `have: [phần đã nhận]`, và `file` nếu đã `ready`. Mã dùng cho tệp khác 409; tệp đã bị từ chối / xóa 409.
- **Hàng chờ mất mạng** (app `/m` Ca chụp): `web/src/staff/cd/upq.js` + `upq-core.js`, IndexedDB `bonedoc-imgq`, mã hóa AES-GCM khóa không trích xuất, gắn userId + phòng khám, giới hạn 25 MB/tệp, 40 tệp, 120 MB, hạn 24 giờ. `clearAll()` xóa mọi tệp chờ (gọi khi đăng xuất).
- **Phạm vi hành nghề:** bảng `img_reader_scopes(user_id, modalities, note, updated_by, updated_at)`; `PUT /api/imaging/reader-scopes/:userId` (vai trò admin, kiểm khu vực), `GET /api/imaging/reader-scopes`, `GET /api/imaging/ptl/my-scope`. `POST .../sign` kiểm sau CCHN + hạn CCHN: thiếu phạm vi hoặc không gồm `modality` của ca (hoặc `ALL`) thì 409 `{ license: 'scope' }`.
- **HEIC:** tên `.heic/.heif` hoặc nội dung `ftyp heic...` bị từ chối với lời hướng dẫn chọn JPEG.
