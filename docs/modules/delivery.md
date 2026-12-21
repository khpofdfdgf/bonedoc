# Module Giao thuốc (`modules/delivery.js`)

Đặc tả: `docs/spec/07.json` (GT-01..GT-29). Tính năng gói thuê bao: `delivery`. Bảng riêng tiền tố `delivery_`; dùng bảng lõi `deliveries`, `cod_handovers`.

## Luồng
`packed` (dược tạo) → điều phối gán (`assigned`) → người giao nhận hàng (`in_transit`, gửi mã nhận hàng) → `delivered` (ảnh gói hàng hoặc từ chối chụp + mã + chữ ký) hoặc `failed` (lý do + ảnh) → giao lại (tối đa 3 lần) hoặc `returned` (gọi `ctx.services.pharmacy?.returnDelivery(q, id)`). `packed/assigned` có thể `cancelled`.

## API chính (`/api/delivery/...`)
- Điều phối (quyền `delivery.dispatch`): `GET list|stats|shippers|carriers|report`, `POST :id/assign|redeliver|return|cancel|requote|otp`, `GET :id`.
- Người giao / đối tác vận chuyển: `GET mine`, `GET portal/orders`, `POST :id/pickup|deliver|fail|otp`, `GET cod`, `POST cod/handover`, `GET config/public`.
- Ảnh (`delivery.proof_view`): `GET proofs`, `GET :id/proofs/:pid` (ghi audit `delivery.proof_view`), `POST :id/proofs/:pid/hold` (giữ do khiếu nại).
- Cấu hình (`delivery.config`): `GET/PUT config`, `GET/POST fees`, `PUT fees/:id`, `POST fee/quote` (cả dược, thu ngân, tiếp đón), `GET mock-outbox` (chỉ khi chưa chạy production).
- Dịch vụ: `ctx.services.delivery = { statusOf(id), quoteFee({branch_id, distance_km, order_value}), purgeNow(), mockOutbox() }`. Module đọc tùy chọn `ctx.services.pharmacy.returnDelivery(q, id)` và `deliveryControlClasses(q, delivery)`.

## Giao diện
`dl_ship` (người giao, 390 px), `dl_dispatch`, `dl_proofs`, `dl_config`, `dl_partner` (đối tác vận chuyển); dùng chung `dl_common.js`, `dl_mobile.js`.

## Pháp lý và dữ liệu cá nhân
Khóa đọc qua `q.legal.delivery?.*`, thiếu thì dùng mặc định trong `modules/delivery/lib.js` (khớp `docs/legal-keys/delivery.json`): `blocked_control_classes` (chỉ thêm vào danh sách cố định narcotic, psychotropic, precursor, radioactive, toxic, special_control), `max_attempts` 3, `photo_retention_days` 90 (30-365), `signature_retention_days` 365, `gps_retention_days` 30, `capture_gps` false, `require_pharmacist_release`, `require_valid_rx` (hạn đơn theo `prescription.valid_days`), `records_retention_years` 10.
Ảnh/chữ ký mã hóa (lõi), chỉ người giao của đơn, điều phối, quản lý xem; mỗi lần xem ghi nhật ký; timer mỗi phòng khám xóa ảnh quá hạn (bỏ qua ảnh giữ do khiếu nại).

## Giới hạn
Gửi mã nhận hàng chỉ ở chế độ mock (cần đăng ký SMS/Zalo); khoảng cách nhập tay (không gọi bản đồ); "ca" thu hộ tính theo khoảng ngày; chưa ghi nhiệt độ thuốc lạnh; chưa kiểm tra "đơn đã ký".
