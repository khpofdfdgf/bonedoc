# Báo cáo nhóm DS (App Dược sĩ, Đợt 4)

## 1. Đã làm
- Module `m_ds` (không menu): bảng `ph_drug_barcodes`, `ph_scan_checks`; route `/api/m/ds/` {barcodes/:code, barcodes (POST), barcodes/:id/delete, drugs/:id, queue, rx/:id, ident, scan-checks (GET/POST)}. Chi tiết: `docs/modules/m_ds.md`.
- Màn hình: `ds_queue`, `ds_scan`, `ds_ship`, `ds_rx`, `ds_drug` (+ `web/src/staff/ds/`, CSS `ds-`). Phát thuốc/đóng gói gọi nguyên `/api/ph/dispense`, `/api/ph/rx-delivery/:id/pack` (cần mạng, hỏi lại, kiểm tra `navigator.onLine`). Nhận diện 2 yếu tố (họ tên, năm sinh, mã BN) ở đầu `ds_rx` và `ds_ship`.
- Nguồn tin đẩy `modules/push/sources/ds.js`: `ds_new_rx`, `ds_ship` (trung tính).
- Không làm yếu quy trình: thuốc kiểm soát vẫn cần người nhận + người thứ hai (mật khẩu chỉ giữ trong bộ nhớ trang, xóa sau khi gửi), FEFO và kiểm tra của máy chủ; quét kiểm không bắt buộc và không chặn.

## 2. Kiểm thử
- `node --test --no-warnings tests/m-ds.test.js`: 5/5 đạt (quyền, phạm vi chi nhánh, trùng mã/cùng GTIN, audit, hàng chờ, phát FEFO, nhật ký quét kiểm, nguồn tin đẩy, logic `check.js`).
- Toàn bộ `tests/*.test.js`: 654/656 đạt. 2 lỗi KHÔNG thuộc DS (không sửa): `tests/crm.test.js` ("crm: tin tiếp thị chỉ cho khách đồng ý...", dòng 159) và `tests/pa-booking.test.js` ("DK: số thứ tự trực tiếp...", dòng 258, lỗi định dạng `start_at`).
- Kịch bản `mds.js` (390 px, máy quét thật của nhóm QR, ô gõ tay): 14 bước, 0 LỖI; 2 cảnh báo 404 cố ý (tra mã chưa gán). Ảnh: `%KIROCREW_SCRATCH%\w4-DS\flow\shots` (16 ảnh: hang-cho, chi-tiet-don, quet-sai-thuoc, quet-het-han, quet-lo-khac, da-phat, thuoc-kiem-soat, mat-mang, niem-phong, kiem-thuoc...). Báo cáo: `...\w4-DS\flow\report.json`.
  Lệnh: `$env:WEB_STAFF_SCREENS='me,ds_queue,ds_scan,ds_ship,ds_rx,ds_drug'` + `scripts/ui-check.js --build --entries staff,index --users none --seed scripts/ui-flows/mds-seed.js --flow scripts/ui-flows/mds.js`.

## 3. Hợp đồng
- Dùng: `Scanner` (QR, ô gõ tay), `parseGs1`, PWA/đẩy tin (WP nạp `modules/push/sources/ds.js`, chưa kiểm cùng bộ quét thật của WP).
- Thiếu/ghi chú: `once={false}` (quét liên tục) phụ thuộc Scanner thật hỗ trợ; kịch bản chỉ dùng ô gõ tay.

## 4. Pháp lý cần duyệt
`docs/legal-keys/wave4_ds.json`: không khóa mới; dùng lại khóa pharmacy; GPP, TT 20/2017 (thuốc kiểm soát), Luật BVDLCN: chưa đối chiếu văn bản gốc.

## 5. Đề xuất sửa phần chung
- Không có chỗ bị chặn. Gợi ý: `clinical_rx_delivery` khóa theo mã đơn nên nguồn `ds_ship` phải dùng mốc thời gian (có chú thích `shortcut`); thêm cột id tự tăng sẽ gọn hơn.
- Danh sách `rx-delivery/pending` chỉ trả họ tên: m_ds bù bằng `/ident`.

## 6. Còn lại / rủi ro
- Chưa thử camera thật và máy thật (quét GS1 DataMatrix trên hộp thật, rung, mất mạng giữa chừng).
- Gần hết hạn cố định 90 ngày (`NEAR_DAYS`), chưa đọc cấu hình kho.
- Không hiện cảnh báo dị ứng (không có API dược sĩ chuyên cho việc này; tránh mở rộng quyền xem dữ liệu lâm sàng).
- Lô thủ công qua "Phát theo lô trên hộp" dùng cơ chế sẵn của máy chủ (cần lý do); chưa thử với thuốc kiểm soát.
