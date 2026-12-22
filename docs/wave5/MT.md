# Đợt 5 - nhóm MT: app Mua thuốc (đối tác `buyer`) trên điện thoại

## 1. Đã làm
Không cần module mới: toàn bộ API có sẵn ở `modules/pharmacy/b2b.js` (`/api/ph/portal/*`) đủ cho app; không có `modules/m_mt.js`.

Màn hình (`web/src/staff/screens/`), CSS `web/src/staff/mt/mt.css` (lớp `mt-`), thành phần chung `web/src/staff/mt/parts.jsx`:
- `mt_shop` (tab Đặt hàng): hạn mức còn lại + công nợ, tìm thuốc (có trễ 350 ms), thẻ thuốc (tên, hàm lượng, nhà sản xuất, giá đối tác, nhãn lạnh, tồn, chiết khấu số lượng), thêm vào giỏ (chặn vượt tồn ngay trên máy), nút giỏ có số + tổng. Giỏ lưu ở máy chủ (`PUT /cart`).
- `mt_cart`: sửa số lượng (Enter/rời ô), bỏ dòng, hình thức thanh toán (ghi công nợ / thu hộ), người nhận, ghi chú, đặt hàng có hỏi lại, cần mạng. Địa chỉ giao: API chỉ dùng địa chỉ giấy phép, nên chỉ hiện dòng thông báo.
- `mt_orders` (tab): danh sách, lọc theo trạng thái, làm mới 30 giây.
- `mt_order?id=`: trạng thái, dòng thời gian (đặt, duyệt/từ chối/hủy, xuất kho, đang giao, đã giao), giao hàng, hóa đơn, hàng, phiếu xuất theo lô (xem + tải CSV trên máy), hủy khi chờ duyệt (hỏi lại, cần mạng).
- `mt_debt` (tab): công nợ, quá hạn, hạn mức, kỳ hạn, tuổi nợ, đơn còn nợ, thanh toán, hóa đơn (trạng thái + số).
- Thiếu tính năng gói `partner_sales` (402) hoặc sai loại đối tác (403): `MtLoad` hiện thông báo gọn; cổng chưa bật: thông báo kèm lý do.
- Nguồn tin đẩy `modules/push/sources/mt.js`, hai nguồn cùng `kind: mt_status`, tin "Đơn hàng có cập nhật", `ref '#mt_orders'`, trung tính (không mã đơn, thuốc, tiền):
  - `mt_status`: mốc `audit_log.id`, lọc `entity='ph_b2b_order'` và action `approve|reject|cancel|pack`, nối `ph_b2b_orders` lấy `partner_id`.
  - `mt_delivery`: mốc `delivery_events.id`, đơn giao `source_type='partner_order'`, `to_status` in_transit/delivered/failed/returned.
  - Người nhận: `users: [id]` các tài khoản buyer đang hoạt động, chưa hết hạn của đúng `partner_id` (SQL mục 6.2); đối tác tự hủy thì loại chính họ (`except`).

## 2. Kiểm thử
- `node --test --no-warnings tests/m-mt.test.js`: 4/4 đạt (nạp nguồn + tin trung tính; mt_status đúng người nhận, tài khoản khóa/hết hạn/đối tác khác loại không nhận, không trùng khi quét lại, tự hủy; mt_delivery; cô lập đối tác ở các route app dùng, hủy chỉ khi chờ duyệt).
- Toàn bộ `tests\*.test.js`: 703 test, 702 đạt, 1 lỗi của nhóm khác (ghi mục 6).
- Kịch bản 390 px: `scripts/ui-flows/mmt.js` + `mmt-seed.js`, 12 bước, 0 LỖI (tìm thuốc, giỏ, vượt tồn, sửa số lượng, đặt hàng có hỏi lại, đơn chờ duyệt, lọc, hủy, mất mạng "Cần có mạng", duyệt, đóng gói, phiếu xuất theo lô, đang giao, đã giao, công nợ + thanh toán + hóa đơn).
  Ảnh chụp 14 ảnh: `C:\Users\ADMIN\.kiro\crew\scratch\6fbdcb1c\w5-MT\flow\shots` (đã đọc: danh mục, đã giao). Báo cáo: `...\w5-MT\flow\report.json`.
  Lệnh: `$env:WEB_STAFF_SCREENS='me,mt_shop,mt_cart,mt_orders,mt_order,mt_debt'` rồi `ui-check.js --build --entries staff,index --users none --seed scripts/ui-flows/mmt-seed.js --flow scripts/ui-flows/mmt.js`.
  Lần dựng đầu thất bại vì `web/src/pages` của nhóm khác đang viết dở; lần sau đã dựng được.

## 3. Hợp đồng
Dùng: API cổng đối tác `/api/ph/portal/*`, mục 6.2 (người nhận tin), bảng `audit_log`, `delivery_events`. Không có hợp đồng cần từ nhóm khác. Còn thiếu: không có API tải tệp hóa đơn điện tử (chỉ có trạng thái + số), nên "tải hóa đơn" chưa làm.

## 4. Pháp lý cần duyệt (chưa đối chiếu văn bản gốc)
- Luật Dược 2016 (sửa đổi 2024): bán buôn cho nhà thuốc cần điều kiện kinh doanh/GDP; máy chủ đã chặn thuốc kiểm soát đặc biệt, hồ sơ giấy phép hết hạn, kho thiếu GDP. App chỉ hiển thị, không nới điều kiện. Giao thuốc lạnh: hiện nhãn "Bảo quản lạnh", điều kiện vận chuyển do bên giao hàng (nhóm GH).
- Luật Bảo vệ dữ liệu cá nhân 91/2025/QH15: tin đẩy trung tính; đối tác chỉ thấy đơn/công nợ của mình (máy chủ lọc theo `partner_id`); app không lưu dữ liệu đơn vào localStorage (giỏ ở máy chủ); phiếu xuất CSV chỉ tạo trên máy, không gửi đi.

## 5. Đề xuất sửa phần chung
Không có chặn. Gợi ý (không bắt buộc): cổng thêm `GET /api/ph/portal/invoices/:code/file` khi có dịch vụ hóa đơn điện tử, để app tải được hóa đơn; `GET /portal/orders` có thể trả `delivery` + `updated_at` để sắp xếp theo thay đổi gần nhất.

## 6. Còn lại / rủi ro
- Lỗi của nhóm khác: `tests/reception.test.js:993` ("reception TD-22/27", mong 5 nhận 4 `no_show`). Không liên quan MT, có vẻ phụ thuộc ngày/giờ lúc chạy (06:4x giờ địa phương +07). Không sửa.
- Chưa thử trên máy thật: nhận tin đẩy thật (kiểm thử chỉ ở mức `start`/`scan`), tải CSV trên iOS Safari, bàn phím số `inputMode=decimal` trên Android.
- Không thử 402 bằng kịch bản (nhà đơn lẻ không có tenant); phần hiển thị 402 chỉ kiểm bằng đọc mã.
- Tin `mt_status` bắt mốc từ `audit_log`: đơn bị nhân viên hủy qua `/api/ph/b2b/orders/:id/cancel` cũng báo (action `cancel`), đúng ý; đơn giao đổi `assigned` không báo.
- Đối tác chỉ có một địa chỉ giao (theo giấy phép); chưa chọn địa chỉ khác.
