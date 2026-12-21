# Nhóm D: giao hàng, bán buôn B2B, cổng đối tác mua

| Khóa | Trạng thái | Ghi chú |
|---|---|---|
| dl_dispatch | xong | điều phối, gán người giao, báo cáo |
| dl_ship | xong | mobile 390 px; dùng `pages/delivery/mobile.jsx` |
| dl_partner | xong | dùng chung `mobile.jsx` (vai trò partner logistics) |
| dl_proofs | xong | xem ảnh xác nhận, máy chủ ghi nhật ký mỗi lần xem |
| dl_config | xong | phí và cấu hình giao |
| ph_b2b | xong | bán buôn từ kho bán buôn có giấy phép |
| ph_ptl_shop, ph_ptl_orders, ph_ptl_debt | xong | cổng đối tác mua |

Mã chung (thay dl_common.js, dl_mobile.js): `web/src/pages/delivery/common.jsx`, `mobile.jsx`, `delivery.module.css`.
Giao hàng: ảnh kiện hàng (không chụp mặt người nhận), nén bằng canvas, từ chối thì bắt OTP + chữ ký, thu COD, GPS mặc định tắt. Camera/canvas dọn khi rời trang. Giữ ghi chú pháp lý.

## Kiểm tra
- `ui-check --build --pages ... --mobile`: 30 lượt mở trang, 0 lỗi, 30 React.
- `ui-check --flow scripts/ui-flows/d.js`: 13 bước, 12 ổn, 1 "chú ý", 0 lỗi (tạo đơn, điều phối, nhận, gửi ảnh, hoàn tất, đối tác đặt hàng, xem ảnh).
- Báo cáo: `%KIROCREW_SCRATCH%\react-d\check\report.json`, `...\react-d\flow\report.json`.

## API / lưu ý
- Bước xem ảnh: `GET /api/audit?entity=delivery_proof` trả 403 cho dược sĩ (không có quyền đọc nhật ký). Trang bỏ qua êm, không ảnh hưởng xem ảnh.

## Đề xuất cho `ui/` dùng chung
- Thành phần chụp/nén ảnh bằng canvas và ô chữ ký (hiện nằm trong `pages/delivery/`).
