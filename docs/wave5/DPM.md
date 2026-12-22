# Đợt 5, nhóm DPM: app Đọc phim trên điện thoại (`/m`, app `dp`)

## 1. Đã làm
- Màn hình `web/src/staff/screens/dp_work.jsx` (tab Chờ đọc), `dp_read.jsx` (chi tiết `?src=ptl|in&id=`), `dp_done.jsx` (tab Đã đọc).
- `web/src/staff/dp/`: `lib.js` (phần thuần: chuẩn hóa 2 nguồn, lọc/gộp/sắp xếp, kiểm báo cáo, mẫu, nguy kịch), `data.js` (tải 2 nguồn, tự làm mới 30 giây), `parts.jsx` (nhận diện người bệnh, xem ảnh toàn màn hình, biểu mẫu báo cáo, báo cáo đã ký), `dp.css` (lớp `dp-`).
- Nguồn chọn theo `me.user.kind`: đối tác dùng hợp đồng 6.1 (`/api/imaging/ptl/worklist|orders/:id|templates|orders/:id/report|sign|series`); nhân viên dùng `/api/clinical/imaging/*` và lọc bỏ chỉ định đã gửi đối tác (`visit_service_id` có trong `/api/imaging/orders`, trừ ca hủy), ca đã ký, ca chưa có ảnh (trừ nháp).
- Danh sách: Khẩn -> Ưu tiên -> Thường, chờ lâu trước; nhãn nguồn, nháp của tôi/của bác sĩ khác, bị trả về, nguy kịch; route chưa có (404/501) thì hiện "Đang cập nhật" êm (không lỗi).
- Ca: nhận diện 2 yếu tố (họ tên + ngày/năm sinh + mã ca/mã bệnh nhân), lưu ý an toàn, thông tin lâm sàng, lý do bị trả về; xem ảnh toàn màn hình bằng `DicomViewer` (dòng nhắc đọc trên điện thoại); mẫu theo loại chụp; nguy kịch bắt buộc ghi chú (≥ 5 ký tự); lưu nháp bằng `outbox.send` key `dp:<src>:<id>` (xếp hàng khi mất mạng); ký cần mạng, hỏi lại "không sửa được sau khi ký", phải tích đối chiếu người bệnh; họ tên + CCHN hiển thị từ tài khoản (không có ô nhập); sau ký hiện mã băm + chữ ký rút gọn.
- Nội bộ không có trường nguy kịch: ghi vào dòng đầu kết luận `[NGUY KỊCH] Đã báo cho: ...` (nằm trong văn bản được ký, đọc lại được khi mở nháp).

## 2. Kiểm thử
- `node --test --no-warnings tests/m-dpm.test.js`: 8/8 đạt (gộp/sắp xếp, lọc nội bộ, kiểm báo cáo, nguy kịch, chi tiết 2 nguồn + mẫu + mã băm, đã ký của tôi, app/tab/quyền, route nội bộ: nháp ghi đè, duyệt, đã ký không sửa, 403).
- Toàn bộ `tests\*.test.js`: 703 test, 702 đạt, 1 lỗi: `tests/reception.test.js` "reception TD-22/27 ... bệnh nặng lên đầu" (`4 == 5`), chạy riêng vẫn lỗi; không thuộc DPM, không sửa.
- Kịch bản `scripts/ui-flows/mdp.js` + `mdp-seed.js`, 390 px: 11/11 bước, 0 lỗi, 0 lỗi console (route 6.1 của DPS đã có lúc chạy nên chạy được cả 2 nguồn). `bsdoc_cdha`: danh sách (Khẩn đầu, không thấy ca nội bộ) -> mở ca -> xem ảnh toàn màn hình (canvas có ảnh) -> chặn khi chưa đối chiếu, chặn nguy kịch thiếu ghi chú -> ký và nộp (mã băm) -> rời Chờ đọc, có ở Đã đọc, máy chủ ghi đúng người ký/CCHN; mất mạng: lưu nháp xếp hàng, ký bị chặn, có mạng lại nháp lên máy chủ. `bacsi_kv1`: đổi sang Đọc phim -> ca đã gửi đối tác bị lọc -> xem ảnh đính kèm -> nguy kịch đòi ghi chú -> lưu nháp -> Duyệt và ký -> ở Đã đọc.
- Ảnh chụp: `%KIROCREW_SCRATCH%\w5-DPM\flow\shots` (14 ảnh `flow_mdp__*.png`); log `...\w5-DPM\flow.log`.
- Lệnh dựng phải dùng `--entries staff` (không có `index`): lúc chạy `src/pages/img_orders.jsx`, `img_ptl_orders.jsx` của DPS đang viết dở nên bản dựng `index` lỗi cú pháp (không phải lỗi DPM).

## 3. Hợp đồng 6.1
Đã dùng đủ: `worklist`, `orders/:id` (`report`, `can_sign`), `templates?modality=`, `report` (nháp, `take_over`), `sign`, `series`, `orders` (list cho Đã đọc). Lệch/lưu ý:
- `GET /ptl/orders` không có chữ ký rút gọn: Đã đọc phải đọc chi tiết từng ca (tối đa 12). Đề xuất DPS thêm `sign_hash`, `read_at` vào dòng danh sách.
- Danh sách nội bộ (`/api/clinical/imaging/reports`) không nói ai là người lưu nháp và không có `approved_by`: Đã đọc nội bộ phải đọc chi tiết tối đa 24 ca rồi lọc theo họ tên người duyệt.
- `repView` nội bộ không trả `hash` (chỉ `signature`), nên mã nội bộ hiển thị là chữ ký `MOCK-SIG-...` rút gọn.
- Mã của ca không có `priority` nội bộ: tất cả "Thường".

## 4. Pháp lý cần luật sư duyệt (chưa đối chiếu văn bản gốc)
- Đọc phim từ xa (teleradiology): điều kiện, trách nhiệm hai bên, phạm vi chuyên môn CĐHA của người ký (Luật Khám bệnh, chữa bệnh 15/2023/QH15).
- Chữ ký chỉ là mô phỏng, chưa có giá trị chữ ký số (TT 13/2025/TT-BYT theo báo chí).
- Đọc trên màn hình điện thoại không chuyên dụng: chỉ có dòng nhắc, không chặn; cần quy định ca nào không được đọc trên điện thoại.
- Ảnh chỉ ở bộ nhớ trình duyệt; nháp trong hộp thư đi được mã hóa (nội dung có dữ liệu sức khỏe nằm trên máy người đọc).

## 5. Đề xuất sửa phần chung
- `modules/clinical/wave2.js`: thêm `critical`, `critical_note` cho `/api/clinical/imaging/:id/report` (hiện app ghi vào kết luận) và thông báo nguy kịch tới bác sĩ chỉ định; trả `birth_year`/`dob`, `hash`, `approved_by_id` ở báo cáo/danh sách.
- `staff.css`: nút quay lại `.pa-back` cao 22 px (đã có đề xuất từ nhóm BS; app dp không tự sửa).

## 6. Còn lại / rủi ro
- Chưa thử trên điện thoại thật (độ sáng, cử chỉ chạm, Safari iOS với `createImageBitmap`).
- Nháp đang nằm trong hộp thư đi mà người dùng ký luôn trên máy khác: nháp cũ gửi sau sẽ bị máy chủ từ chối (409 do đã nộp) và hiện ở danh sách việc lỗi của màn Tôi.
- Mẫu 6.1 và nội bộ khác khóa tên (`label`/`name`) đã gộp ở `normTemplates`.
- Seed có chuỗi mô tả loạt DICOM bị lỗi dấu (mã hóa latin1 của fixture), chỉ là dữ liệu thử.
- Nhiều phòng khám cho một tài khoản đối tác: không vướng ở app này.
