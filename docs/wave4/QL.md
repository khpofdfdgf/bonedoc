# Nhóm QL: App Quản lý / chủ phòng khám (đợt 4)

## 1. Đã làm
- Module `modules/m_ql.js` (+ `modules/m_ql/{approvals,alerts,today,lib}.js`), chỉ đọc, không bảng, không menu. Route: `GET /api/m/ql/today`, `/approvals` (+ `/count`), `/alerts`. Mô tả đầy đủ: `docs/modules/m_ql.md`.
- 15 loại việc chờ duyệt (nghỉ phép, tăng ca, thưởng/trừ chuyên cần, ứng lương, đổi hồ sơ, đổi ca, thiết bị chấm công, điều chỉnh tồn kho, kiểm kê, hủy thuốc, đơn mua, trả hàng NCC, đơn bán buôn, thu chi, hoàn tiền, xem lại "phá kính"). Mỗi việc mang `decide` trỏ tới route gốc; app gọi route gốc, không viết lại logic duyệt.
- Cảnh báo: nguy kịch chưa xác nhận > 30 phút (không có tên/kết quả), tồn thấp, cận date, hết hạn, chứng chỉ, quản trị, kiosk, phá kính, bảo trì.
- Màn hình: `ql_today`, `ql_approvals`, `ql_alerts`, `ql_approval` (+ `web/src/staff/ql/{common.jsx,ql.css}`). Duyệt/từ chối hỏi lại, lý do khi route gốc lưu, "Cần có mạng" khi mất mạng.
- Nguồn tin đẩy `modules/push/sources/ql.js`: 15 nguồn `ql_approvals_<loại>` + `ql_critical_unacked`; tin trung tính.

## 2. Kiểm thử
- `node --test --no-warnings tests/m-ql.test.js`: 10/10 đạt (quyền từng loại, perm, phạm vi khu vực, không tự duyệt, quyết qua route gốc có nhật ký, bảng thiếu, hôm nay, cảnh báo không lộ dữ liệu, nguồn tin đẩy).
- Kịch bản `scripts/ui-flows/mql.js` + `mql-seed.js` (390 px): 7 bước ổn, 0 lỗi, 0 lỗi console. Ảnh: `%KIROCREW_SCRATCH%\w4-QL\flow\shots` (hom-nay, cho-duyet, chi-tiet-*, hoi-lai-duyet, thieu-ly-do, mat-mang, canh-bao, chu-*).
- Toàn bộ `tests/*.test.js`: 656 test, 653 đạt, 3 lỗi của nhóm khác, không sửa: `crm: tin tiếp thị chỉ cho khách đồng ý...` (tests/crm.test.js), `DK: số thứ tự trực tiếp theo hồ sơ đã liên kết...` (nhóm TT/PA), `WP: app bệnh nhân: đăng ký thiết bị, endpoint lạ bị chặn...` (tests/wp-push.test.js, WP đang làm dở).

## 3. Hợp đồng
- Đã dùng: nguồn tin đẩy 6.1 (kiểm bằng `modules/push/loader.js` `normalize`, có `area`); `Screen back`, `Load`, `ask`, `Sheet`, `Chips` của bộ giao diện điện thoại.
- Chưa dùng: `outbox` (duyệt/từ chối không xếp hàng theo 2.4). Huy hiệu số việc chờ duyệt trên tab chưa có (khung `Shell` không cho); số hiện ở màn Hôm nay.

## 4. Pháp lý cần duyệt (chưa đối chiếu văn bản gốc)
- Chủ phòng khám không có vai trò manager nên không thấy/duyệt các loại cần manager (đúng bản máy tính); cần chủ dự án xác nhận có muốn mở thêm không.
- Cảnh báo nguy kịch cho quản lý chỉ nêu bác sĩ + thời gian chờ, không nêu người bệnh/kết quả (Luật BVDLCN 91/2025, dữ liệu sức khỏe nhạy cảm).
- Không thêm khóa pháp lý mới.

## 5. Đề xuất sửa phần chung
- `web/src/staff/staff.css`: `.st-app button { height: auto }` làm nút quay lại `.pa-back` thấp ~22 px. Tạm sửa trong `ql.css` cho `[data-screen^="ql_"]`; nên sửa một chỗ.
- `Shell.jsx`/`apps.js`: cho tab hiện huy hiệu (số việc chờ duyệt, cảnh báo khẩn).
- Route gốc `/api/ph/po/:id/...` không có "từ chối": app dùng `/cancel` (cần lý do). Kiểm kê và hủy thuốc cũng không có từ chối; app chỉ có nút Duyệt.

## 6. Còn lại / rủi ro
- Chưa thử trên máy thật: thông báo đẩy `ql_*`, `navigator.onLine` trên iPhone.
- Kho: cảnh báo chỉ theo chi nhánh của người dùng (như `/api/ph/alerts` mặc định), chưa chọn chi nhánh khác.
- Danh sách mỗi loại tối đa 50-100 dòng mới nhất; cảnh báo tồn kho/chứng chỉ không có tin đẩy (tính theo ngày).
- Quyền `perm:` cấp riêng cho người ngoài vai trò manager/admin/owner thì không vào được app (route `/api/m/ql` giới hạn 3 vai trò).
