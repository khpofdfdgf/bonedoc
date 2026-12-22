# Báo cáo nhóm DPS (Đợt 5)

## 1. Đã làm
- `modules/imaging.js`: 12 cột mới của `img_ext_orders` (ALTER có kiểm `hasColumn`) + bảng `img_ext_returns`. Luật vị trí `staff` / `doctor` (`q.user.partner_role`, kiểm ở máy chủ).
- Route (hợp đồng 6.1): `GET /ptl/worklist`, `GET /ptl/templates`, `POST /ptl/orders/:id/report` (nháp bác sĩ; tiếp quản `take_over` có nhật ký), `POST /ptl/orders/:id/sign`, `/submit` đổi luật (staff cần PDF, doctor 409), `POST /api/imaging/orders/:id/return`; trường mới ở danh sách/chi tiết (`ready_images, has_report_pdf, report_state, read_by_name, waiting_minutes, report, can_sign, can_submit_pdf, my_role`; phòng khám: `read_by_name, signed, sign_hash, report_source, returned_at, return_reason, can_return`).
- Nguy kịch giữ tiền tố `[NGUY KỊCH]` (bs_critical vẫn đúng, có test); `critical_note` bắt buộc ở `/sign` và đường PDF.
- Nguồn tin đẩy `modules/push/sources/dp.js`: `dp_ready`, `dp_ready_stat` (urgent, ca Khẩn), `dp_returned` (bác sĩ, ref #dp_work), `dp_returned_staff` (tiếp nhận, ref #cd_cases).
- Trang: `img_ptl_orders` theo vị trí, `img_orders` hiện người ký/CCHN/mã băm/nguồn + nút Trả về; `imaging/common.js` thêm `REPORT_STATE`, `SOURCE_LABEL`. `img_ptl_stats` không đổi.
- Docs: `docs/modules/imaging.md` (mục Đợt 5), `docs/legal-keys/wave5_dps.json`.

## 2. Kiểm thử
- `tests/m-dps.test.js`: 8 test đạt. `tests/imaging-partner.test.js` sửa theo luật mới: 11/11 đạt.
- `scripts/ui-flows/cdha.js` (thêm 3 bước: bác sĩ đọc phim ký có nguy kịch, phòng khám xem người ký rồi trả ca, đối tác thấy lý do): 12/12 bước đạt (dòng "chú ý" chỉ là 400 chủ đích). Ảnh: `C:\Users\ADMIN\.kiro\crew\scratch\6fbdcb1c\w5-DPS\cdha\shots`.
- `ui-check --pages img_ptl_orders,img_ptl_stats,img_orders --users doitac_cdha,bsdoc_cdha,bacsi_kv1 --require-react`: 5 trang, 0 lỗi (máy tính `C:\Users\ADMIN\.kiro\crew\scratch\6fbdcb1c\w5-DPS\pc`, 390x844 `C:\Users\ADMIN\.kiro\crew\scratch\6fbdcb1c\w5-DPS\m`).
- Toàn bộ `tests/*.test.js`: 703 test, 702 đạt, 1 lỗi ngoài phạm vi DPS: `tests/reception.test.js:953` (reception TD-22/27, `4 == 5` ở dòng 993); không đụng imaging, chưa kiểm có phải do thời gian/nhóm khác.

## 3. Hợp đồng
Làm đủ mục 6.1 và 6.2. Thêm ngoài hợp đồng: `dp_ready_stat`, `dp_returned_staff` (vì `urgent` và `ref` là cố định theo nguồn), `sign` nhận `take_over`, `report_state` dùng thêm `returned`.
Lưu ý cho DPM/CT: `/report` của bác sĩ bỏ qua `radiologist_name/license` gõ tay; lỗi tiếp quản trả 409 kèm `draft_by_other: true`; nguy kịch ở `/sign` trả 400 `field: critical_note`; `waiting_minutes` tính từ tệp ảnh sẵn sàng đầu tiên.

## 4. Pháp lý cần duyệt
Xem `docs/legal-keys/wave5_dps.json`: chữ ký mô phỏng chưa có giá trị pháp lý; chưa kiểm phạm vi chuyên môn/hạn của CCHN; hợp đồng đọc phim từ xa; cách lưu bản đã ký bị trả (chỉ giữ mã băm trong nhật ký).

## 5. Đề xuất sửa phần chung
Không có chỗ bị chặn. (Tùy chọn) `core` nên có hạn CCHN cho tài khoản đối tác để `/sign` chặn CCHN hết hạn.

## 6. Còn lại / rủi ro
- Chưa thử trên máy thật; nguồn tin đẩy chỉ kiểm bằng `start`/`scan`, chưa qua bộ quét thật.
- Không có `img_ptl_stats` mới (đối soát không đổi). Ca trả về giữ lại `description`/`conclusion` cũ làm nháp.
- Tệp tải dở quá 15 phút không chặn mốc `dp_ready` nữa; nếu hoàn tất sau đó thì không có tin đẩy.