# Báo cáo nhóm TH (Thuốc đang dùng, nhắc uống thuốc), Đợt 3

## 1. Đã làm
- **Phòng khám** `modules/pa_meds.js` (feature `patient_app`): dịch vụ `ctx.services.pa_meds.current` và `.prescription`. Đơn 180 ngày, bỏ đơn hủy, theo `show_prescriptions`, `appAudit` khi xem, tự giải hồ sơ gộp.
- **Nền tảng** `platform/modules/patient_meds.js`: bảng `pa_self_meds`, `pa_med_reminders`, `pa_med_doses` (tên, liều, ghi chú mã hóa bằng `pctx.patient.enc`).
  Route: `GET /meds`, `GET /meds/rx/:code/:id`, `POST|PUT /meds/self`, `POST /meds/self/:id/delete`, `POST|PUT /meds/reminders`, `POST /meds/reminders/:id/delete`, `GET /meds/today`, `POST /meds/doses`, `GET /meds/reminders.ics`.
  Lời nhắc theo đơn tự tắt khi đơn bị hủy. Gợi ý giờ theo số lần/ngày, sửa được.
- **Giao diện**: màn hình `meds`, `med_rx`, `med_self`, `med_reminders`, thẻ `meds_today` (order 15), `th/parts.jsx`, `th/th.css`. Luôn có "Không tự ý đổi liều..." và "Không bán thuốc kê đơn qua app".
- **.ics**: CRLF, gấp 75 octet, UID, DTSTAMP, RRULE hằng ngày đến ngày kết thúc, VALARM; mặc định không ghi tên thuốc.
- Chi tiết: `docs/modules/pa_meds.md`.

## 2. Kiểm thử
- `node --test --no-warnings tests/pa-meds.test.js`: 8/8 đạt (đơn còn hạn/hết hạn/hủy/quá 180 ngày, đơn kê qua API bác sĩ rồi hủy, cô lập bệnh nhân/phòng khám/tài khoản, người nhà, tự khai mã hóa, nhắc + đánh dấu, .ics, `show_prescriptions=0`).
- Toàn bộ `tests\*.test.js`: 388/388 đạt (tại thời điểm chạy, cùng các nhóm khác).
- Dựng giao diện vào `$env:KIROCREW_SCRATCH\w3-TH\dist`: đạt.
- Kịch bản `scripts/ui-flows/pathuoc.js` (+ `pathuoc-seed.js`) 390 px: 10 bước, 0 LỖI, 0 chú ý. Ảnh: `$env:KIROCREW_SCRATCH\w3-TH\flow\shots\` (thuoc-tab, don-thuoc, dat-nhac, da-uong, trang-chu-the, loi-nhac, tu-khai).
  Lệnh: `node --no-warnings scripts/ui-check.js --build --entries patient,index --users none --seed scripts/ui-flows/pathuoc-seed.js --flow scripts/ui-flows/pathuoc.js --out <thư mục>`.

## 3. Hợp đồng với nhóm khác
- Dùng: `pctx.patient` (gather, callTenant, linkFor, ownProfile, profileFromQ, enc/dec, audit), `modules/pa/common.js`. Không cần dịch vụ của nhóm khác (kiểm thử chèn `pa_links` trực tiếp).
- Cung cấp: `ctx.services.pa_meds` (nhóm CS có thể dùng cho "thuốc đang dùng" nếu muốn; hiện CS tự đọc theo hợp đồng riêng).
- Chưa làm: thông báo nhắc qua push (ngoài phạm vi Đợt 3).

## 4. Pháp lý cần duyệt
Xem `docs/legal-keys/wave3_th.json` (mục `patient_app_meds`): `rx_lookback_days` 180, giới hạn kỹ thuật; câu chữ cảnh báo an toàn; việc ghi tên thuốc vào lịch điện thoại (mặc định tắt). Mốc luật chưa đối chiếu văn bản gốc.

## 5. Đề xuất sửa phần chung
Không có. Không sửa `DEFAULTS` hay tệp dùng chung. Ghi chú: khi đổi màn hình, `App.jsx` giữ màn hình cũ một nhịp với `params` rỗng; màn hình mới phải bỏ qua việc tải khi thiếu tham số (med_rx đã làm).

## 6. Rủi ro, việc còn lại
- Giờ nhắc `.ics` là giờ địa phương của thiết bị (không gắn múi giờ). Ngày "hôm nay" ở máy chủ dùng giờ máy chủ khi client không gửi `date` (giao diện luôn gửi).
- `times_per_day` đọc từ chữ tự do của `frequency`; không đọc được thì gợi ý 1 lần/ngày (người dùng sửa).
- Không kiểm tra: trang nhân viên (nhóm không có trang nhân viên), máy thật iOS/Android mở .ics.
