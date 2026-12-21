# Nhóm CRM: chuyển sang React

| Khóa | Trạng thái | Khác trang cũ |
|---|---|---|
| crm_customers | xong | Chi tiết khách là hộp thoại (mở bằng `#crm_customers?id=<mã bệnh nhân>`, thay cho `App.crmOpen`). Thêm ô "Cộng điểm từ phiếu thu" (manager/cashier, API `points/earn`) và "Đổi điểm" (`points/redeem`); lịch sử đồng ý hiện ngay trong hộp thoại (không dùng toast); `prompt/confirm` thành `promptBox/confirmBox`. Nút "Lịch sử đồng ý", "Xuất Excel" chỉ hiện cho manager/receptionist (API chỉ cho hai vai trò này; thu ngân trang cũ sẽ gặp 403). |
| crm_campaigns | xong | Giữ đủ 4 tab: Chiến dịch (kèm lịch gửi trong hàng đợi), Khuyến mãi và voucher (CRM là nguồn voucher duy nhất), Zalo và hộp thư, Đồng ý nhận tin. Ghi chú pháp lý (Nghị định 13/2023, chống tin nhắn rác) giữ nguyên. |
| crm_feedback | xong | Giải quyết khiếu nại dùng hai hộp nhập (biện pháp, mức hài lòng) thay `prompt`. |

Mã chung: `web/src/pages/crm/` (common, CustomerList, CustomerDetail, Segments, Points, Campaigns, Promotions, Zalo, ConsentReport).
Phân quyền: crm_customers manager/receptionist/cashier; crm_campaigns, crm_feedback manager/receptionist; admin không có quyền CRM.

## Kiểm tra
- `node scripts/ui-check.js --build --entries index --pages crm_customers,crm_campaigns,crm_feedback --out "$env:KIROCREW_SCRATCH\react-crm\check"`: 7 trang, 0 lỗi, 7 React. Báo cáo: `%KIROCREW_SCRATCH%\react-crm\check\report.json`. (Dùng `--entries index` vì lúc chạy `src/standalone/booking/Booking.jsx` của nhóm R2 chưa có nên dựng đủ mọi cổng bị lỗi.)
- Kịch bản `scripts/ui-flows/crm.js`: 19 bước, 0 lỗi (`--users none --flow ...`, báo cáo `...\react-crm\flow\report.json`). Dữ liệu dựng bằng API: bệnh nhân (lễ tân) -> lượt khám -> chỉ định (bác sĩ) -> phiếu thu thu đủ (thu ngân). Bước: mở chi tiết, cấp thẻ, ghi nhận đồng ý, cộng/đổi điểm, tương tác + nhiệm vụ, nhóm khách + xuất, khuyến mãi + phát/kiểm tra voucher, chiến dịch, khảo sát + khiếu nại xử lý, phân quyền lễ tân/thu ngân, điện thoại 390 px.

## API / đề xuất
- Không có API lỗi. Trang cũ không có giao diện cộng điểm; điểm chỉ cộng từ phiếu thu (`receipt_id`), nên cần ID phiếu thu.
- `GET /api/crm/consent/:id/history`, `segments/:id/export` yêu cầu manager/receptionist (thu ngân 403): trang React ẩn nút này.
- Không có đề xuất đưa vào `ui/`.
