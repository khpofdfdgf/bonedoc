# BS — App Bác sĩ trên điện thoại (Đợt 4)

## 1. Đã làm gì

Màn hình (`web/src/staff/screens/`, đều `roles = ['doctor']`):

| Màn hình | Nội dung | API dùng (có sẵn) |
|---|---|---|
| `bs_queue` (tab) | Hàng chờ "Của tôi" / "Tất cả", trạng thái, thời gian chờ, ưu tiên, dị ứng; tự làm mới 20 giây | `GET /api/clinical/queue[?all=1]` |
| `bs_visit` | Nhận diện 2 yếu tố (họ tên, năm sinh/tuổi, mã BN, STT, phòng), dị ứng nổi bật, lý do, sinh hiệu điều dưỡng, chỉ định + kết quả, đơn thuốc; "Mời vào khám" (hỏi lại); "Khám trên máy tính" (`/#clin_exam`). Không kê đơn/kết thúc khám | `visits/:id/encounter`, `records/:patientId` (khi chưa có bệnh án), `visits/:id/start` |
| `bs_patient` | Hồ sơ chỉ đọc: dị ứng, bệnh mạn tính, thuốc đơn gần nhất, lượt khám gần đây. 403 -> báo ngoài phạm vi + nút mở bản đầy đủ (không có "phá kính") | `records/:patientId`, `patients/:pid/chronic`, `encounters/:id` |
| `bs_results` (tab) | Kết quả nguy kịch chờ xác nhận ("Đã biết" + ghi chú, qua `outbox.send` key `ack:<id>`), đã xác nhận gần đây, kết quả mới 7 ngày của chỉ định do tôi ghi, nhãn trạng thái phát hành | `lab/alerts`, `lab/alerts/:id/ack`, `orders?status=done`, `pa-records/results` |
| `bs_result` | Nhận diện 2 yếu tố, bảng chỉ số (khoảng tham chiếu, cờ Cao/Thấp/Rất cao/Rất thấp), kết luận, đính chính; CĐHA: báo cáo + nút xem ảnh; xác nhận nguy kịch; "Cho bệnh nhân xem trên app" / "Đã báo bệnh nhân, cho hiện" (nguy kịch khi bật giữ lại), có hỏi lại | `lab/:id`, `imaging/:id/report`, `pa-records/results/:kind/:id/(release|publish)` |
| `bs_image` | `DicomViewer` (cảm ứng: vuốt đổi ảnh, hai ngón phóng/kéo), ảnh đính kèm + ca đối tác; có dòng nhận diện người bệnh phía trên, trên ảnh không có tên | `imaging/:id/report` (`viewer_url`), `/api/imaging/orders/:id/series` |
| `bs_followups` (tab) | Tái khám của tôi/tất cả: quá hạn, sắp tới, gọi `tel:`, mở hồ sơ; "Đặt lịch" chỉ hiện khi vai trò thuộc nhóm được phép (receptionist/nurse/manager, máy chủ vẫn kiểm tra) | `GET /api/reception/followups`, `followups/:id/book` |

Thành phần chung: `web/src/staff/bs/{common.jsx, AckSheet.jsx, bs.css}` (CSS tiền tố `bs-`).
Không viết `modules/m_bs.js`: API sẵn có đủ dùng. Không route mới, không bảng mới.

Nguồn tin đẩy `modules/push/sources/bs.js` (hợp đồng 6.1, trung tính, không giữ trạng thái):
- `bs_critical`: bảng `clinical_alerts` -> `users: [doctor_id]`, `urgent: true`, `quiet: 60`, "Có kết quả cần xem ngay", `ref #bs_results`.
- `bs_results`: bảng `clinical_order_results` -> bác sĩ chỉ định (`visit_services.ordered_by`), `quiet: 900`. Ca nguy kịch và kết quả bác sĩ tự nhập trả `users: []` (mốc vẫn tiến, không báo hai lần). **WP cần chấp nhận `users` rỗng** (chỉ bỏ qua dòng đó).

## 2. Kiểm thử

- `node --test --no-warnings tests/m-bs.test.js`: **7/7 đạt** (hợp đồng nguồn tin; `start`/`scan` đúng người nhận, không đẩy việc cũ, chỉ `id`+`users`; hàng chờ của tôi/tất cả; sinh hiệu điều dưỡng hiện ở bệnh án; mời vào khám đúng quyền; xác nhận đã biết đúng người, 409 lần hai, vai trò khác 403; kết quả mới/tái khám/phát hành; nhất quán màn hình, tab, icon, không `localStorage`/`console`, không kê đơn/kết thúc khám/phá kính).
- Toàn bộ `tests\*.test.js`: 656 test, 654 đạt, 2 lỗi của nhóm khác (không sửa): `tests/crm.test.js` ("tin tiếp thị chỉ cho khách đồng ý...") và `tests/pa-booking.test.js` (DK: `start_at: định dạng YYYY-MM-DDTHH:mm`). Không liên quan tệp BS.
- Kịch bản: `$env:WEB_STAFF_SCREENS='me,bs_queue,bs_results,bs_followups,bs_visit,bs_result,bs_patient,bs_image'` rồi `ui-check --build --entries staff,index --users none --seed scripts/ui-flows/mbs-seed.js --flow scripts/ui-flows/mbs.js`: **11 bước, 0 LỖI**, kiểm tràn ngang và nút ≥ 44 px ở 390 px. Ảnh chụp: `$env:KIROCREW_SCRATCH\w4-BS\flow\shots\` (12 ảnh: hàng chờ, chi tiết, hỏi lại, đang khám, hồ sơ, nguy kịch, xác nhận, sau xác nhận, chi tiết kết quả, CĐHA, xem ảnh, tái khám).
- Seed `mbs-seed.js` dùng API thật (tiếp tân/điều dưỡng/bác sĩ/KTV); ghi thẳng CSDL tạm chỉ để đặt số chứng chỉ KTV và lùi ngày tái khám.

## 3. Hợp đồng với nhóm khác

- Dùng `outbox.send` (WP) cho xác nhận nguy kịch; bản tạm hiện gửi thẳng, mất mạng báo "Chưa gửi được". Chưa thử mất mạng thật (kịch bản không có bước offline vì phụ thuộc bản WP).
- Nguồn tin đẩy chờ WP nạp `modules/push/sources/bs.js` (chưa có `modules/push/` khi làm việc).
- `DicomViewer` (DV) dùng đúng hợp đồng. `Scanner` không dùng.

## 4. Pháp lý cần duyệt (chưa đối chiếu văn bản gốc)

Không thêm khóa pháp lý. Cần luật sư xem: (a) bác sĩ chỉ thấy hồ sơ trong phạm vi điều trị, hết phạm vi thì không có "phá kính" trên điện thoại; (b) ghi nhận "đã biết" kết quả nguy kịch kèm thời điểm, người, ghi chú (nhật ký `ack_alert`); (c) tin đẩy trung tính, tên/kết quả chỉ hiện sau khi đăng nhập; (d) màn hình không ghi dữ liệu bệnh nhân ra localStorage/log.

## 5. Đề xuất sửa phần chung

- `web/src/staff/staff.css`: dòng `.st-app button { height: auto; }` làm nút quay lại `.pa-back` (44 px trong patient.css) co còn ~22 px ở mọi màn hình chi tiết. Tạm sửa trong `bs.css` (`.st-app .pa-back { height: 44px; }`, có hiệu lực toàn app khi gói BS được nạp); nên chuyển vào `staff.css`.
- Thanh app `.st-appbar` cao dưới 44 px (kịch bản kiểm nút bỏ qua nó).
- Có thể gỡ `bs_visit` khỏi cần `clinical/queue?all=1` nếu thêm route chi tiết một lượt khám (hiện tải cả hàng chờ để lấy STT/trạng thái).

## 6. Việc còn lại / rủi ro

- Thử trên máy thật: cử chỉ chạm của `DicomViewer`, `tel:`, thông báo đẩy `bs_critical` (cần WP).
- Mất mạng thật cho xác nhận nguy kịch: chờ `outbox.js` thật của WP.
- Danh sách "kết quả mới" lọc phía máy khách theo `ordered_by` từ `GET /api/clinical/orders` (giới hạn 200 dòng mới nhất của máy chủ).
- Chưa có màn hình CĐHA đối tác riêng; ca đối tác xem qua `bs_image` khi chỉ định liên kết kiểu `partner`, chưa thử có dữ liệu thật.
