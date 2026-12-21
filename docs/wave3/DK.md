# Nhóm DK: đặt khám, lịch hẹn, số thứ tự, tái khám, cài app (Đợt 3)

## 1. Đã làm
- Phòng khám: `modules/pa_booking.js` (bảng `pa_app_appointments`; dịch vụ `info/slots/book/appointments/appointment/cancel/queue/followups/onCheckin`).
- Nền tảng: `platform/modules/patient_booking.js` (bảng `pa_bookings`; 10 route `/api/patient/clinics|appointments|queue|followups`, `.ics`). Chi tiết: `docs/modules/pa_booking.md`.
- App: màn hình `book, book_clinic, appointments, appointment, queue, followups`; thẻ `queue_now, next_appointment, followup_due, install_app`; `web/src/patient/dk/`.
- PWA thật: `pwa.js` (đúng hợp đồng export, thêm `onInstallChange`), `web/public/{app.webmanifest, app-sw.js, app-offline.html, app-icon-192/512/maskable-512.png}`, `scripts/gen-app-icons.js`, thẻ manifest/apple-touch-icon trong `web/patient.html`.
- Trang nhân viên `web/src/pages/appointments.jsx`: nhãn App/Zalo, hộp "Đã đối chiếu giấy tờ" (`id_checked`) khi check-in lịch nguồn app, thông báo kết quả `app_link`. `appointments_report.jsx`: nhãn nguồn app/zalo (dự phòng).

## 2. Kiểm thử
- `node --test --no-warnings tests/pa-booking.test.js`: 10/10 (danh bạ, đặt, SĐT tài khoản, trùng giờ, đồng ý cũ, giới hạn tần suất, hủy đúng/sai chủ, người nhà, phòng khám tắt app/tắt đặt/chỉ đọc/chưa DPA, check-in cách C với dịch vụ giả và dịch vụ LK thật, số thứ tự, tái khám, .ics).
- Toàn bộ `tests\*.test.js`: 388/388 đạt.
- Dựng giao diện vào `WEB_OUT` riêng: đạt.
- Kịch bản `scripts/ui-flows/padk.js` (+ `padk-seed.js`) 390 px: 0 LỖI (đặt khám -> tiếp tân check-in có `id_checked`, liên kết M1 -> app thấy số A001; service worker hoạt động ở scope `/app`, không lưu đệm `/api`, không lỗi console). Ảnh: `%KIROCREW_SCRATCH%\w3-DK\flow\shots\`.
- `ui-check --pages appointments,appointments_report` với `tieptan_kv1`, `quanly_kv1`: 0 LỖI.

## 3. Hợp đồng
- Đã dùng: `ctx.services.booking` (reception), `links.fromBooking` (LK, chạy thật trong test), móc `onCheckin`/`app_link`/`id_checked` của reception.
- Chưa dùng được: không có. Nếu `links.fromBooking` vắng, `app_link = { linked: false, reason: 'unavailable' }` và check-in vẫn thành công.

## 4. Pháp lý cần duyệt
Xem `docs/legal-keys/wave3_dk.json` (nội dung đồng ý, đặt lịch cho người nhà/trẻ em, lý do khám là dữ liệu sức khỏe).

## 5. Đề xuất sửa phần chung
- `modules/reception/extras.js`: `SOURCES` của báo cáo tiếp đón chưa có `app`, `zalo` (số liệu vẫn đếm đúng, chỉ nhãn dùng dự phòng ở giao diện). Nên thêm `app: 'App bệnh nhân', zalo: 'Zalo'`.
- Check-in bằng quét QR/mã (`POST /api/reception/checkin`) ở ô "Check-in bằng QR" của trang Lịch hẹn chưa gửi `id_checked`; nên thêm ô chọn khi lịch có nguồn app (hiện chỉ nút Check-in từng dòng hỏi).

## 6. Rủi ro, việc còn lại
- Bộ đếm giới hạn đặt lịch nằm trong bộ nhớ tiến trình (comment `shortcut`).
- Lịch của hồ sơ chưa liên kết chỉ xem được lịch đã đặt qua app; số thứ tự chỉ hiện sau khi liên kết.
- Đặt cho người nhà dùng chung giới hạn 3 lịch/SĐT.
- Không thử service worker trên thiết bị thật, chưa thử màn offline (chỉ kiểm tra tệp có sẵn và SW hoạt động).
