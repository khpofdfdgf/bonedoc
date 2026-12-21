# Đợt 4 — Nhóm TT: App Tiếp tân (/m)

## 1. Đã làm
- Màn hình (`web/src/staff/screens/`): `tt_checkin` (tab; Scanner + tìm bệnh nhân), `tt_queue` (tab), `tt_appts` (tab), `tt_patient`, `tt_register`, `tt_appt`. Tất cả `roles = ['receptionist']`.
- Thành phần `web/src/staff/tt/`: `CheckinPanel` (ô "Đã đối chiếu CCCD/giấy tờ" -> gửi `id_checked`), `Ticket` (số thứ tự to), `PatientPicker`, `VisitSheet` (đăng ký khám), `AppLink` (liên kết app: quét/gõ `PALINK:<mã>` hoặc theo SĐT), `util.js` (chuyển CCCD giữa màn hình chỉ trong bộ nhớ), `tt.css` (tiền tố `tt-`).
- Không cần `modules/m_tt.js`: API `reception` và `pa_link` đủ dùng. Không route mới, không bảng mới.
- Nguồn tin đẩy `modules/push/sources/tt.js`: `tt_booking` (lịch tự đặt online/app/zalo đang `pending` -> vai trò receptionist, đúng chi nhánh, `quiet` 300). Tin trung tính: "Có lịch hẹn mới" / "Có N lịch hẹn mới chờ xác nhận", `ref` `#tt_appts`. Chỉ SELECT `id, branch_id`.
- API dùng: `/api/reception/{scan, appointments(/:id, /checkin, /status, /cancel), patients, visits, queue(+call-next, recall, restore, state, transfer), rooms, doctors}`, `/api/pa-link/patients/:id(/request)`.
- Ràng buộc: check-in, cấp số, gọi số không qua outbox (báo "Cần có mạng"); tiếp tân không thấy dị ứng/tiền sử (chỉ cờ), lý do khám không hiện; không dùng localStorage ngoài mã phòng (`useStored('tt.room')`).

## 2. Kiểm thử
- `node --test --no-warnings tests/m-tt.test.js`: 7/7 đạt (nguồn tin đẩy start/scan, scan, check-in id_checked, xác nhận/hủy, ẩn dữ liệu lâm sàng, hàng chờ, ràng buộc mã nguồn màn hình).
- Kịch bản `scripts/ui-flows/mtt.js` (+ `mtt-seed.js`) ở 390 px: 10 bước, 0 LỖI, 0 lỗi console. 2 bước "chú ý" là 4xx cố ý (mã lạ 404; mã liên kết sai 404). Kiểm tra `id_checked:true` trong thân yêu cầu và trạng thái trên máy chủ.
- Ảnh: `%KIROCREW_SCRATCH%\w4-TT\flow\shots` (13 ảnh: check-in, thẻ lịch hẹn, số thứ tự, lịch hẹn, xác nhận, hàng chờ, bỏ về, CCCD, đăng ký, hồ sơ, liên kết app).
- Toàn bộ kiểm thử: xem kết quả ghi ở cuối tệp này.

## 3. Hợp đồng
- Dùng `Scanner` bản tạm (ô gõ tay); đã truyền `formats/once/autoStart`. Khi QR thay bằng camera cần giữ `.qr-scanner input` và nút submit (kịch bản dựa vào đó, có dự phòng phím Enter).
- Nguồn tin đẩy đúng mục 6.1; chưa kiểm thử bộ quét thật (phần WP).

## 4. Pháp lý cần duyệt
Không thêm tham số pháp lý. Đăng ký nhanh dùng ô đồng ý xử lý dữ liệu như bản máy tính (chưa đối chiếu văn bản gốc; cần pháp chế duyệt nội dung giải thích khi đăng ký trên điện thoại).

## 5. Đề xuất sửa phần chung
- Kịch bản seed phải đăng ký hàm giả `enc_field`/`ph_hash` khi ghi thẳng bảng `appointments` (trigger mã hóa); có thể thêm hàm hỗ trợ trong `scripts/ui-flows/_lib`.

## 6. Việc còn lại / rủi ro
- Chưa thử camera thật (chờ nhóm QR) và tin đẩy thật trên máy.
- Đổi giờ lịch hẹn chưa làm trên điện thoại (liên kết bản đầy đủ).
- Liên kết app chỉ thử đến bước máy chủ từ chối mã sai; chưa thử với tài khoản app thật.

## Kết quả toàn bộ kiểm thử
579 test: 577 đạt, 2 lỗi không thuộc nhóm TT (không sửa): tests/crm.test.js "crm: tin tiếp thị chỉ cho khách đồng ý..." (lỗi lại khi chạy riêng; không đụng tệp TT) và tests/pa-booking.test.js "DK: số thứ tự trực tiếp theo hồ sơ đã liên kết..." (đạt khi chạy riêng, có vẻ phụ thuộc thời gian/tải khi chạy song song với nhóm khác).
