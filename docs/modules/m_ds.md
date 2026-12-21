# Module m_ds (app Dược sĩ trên điện thoại)

Tệp: `modules/m_ds.js`, `modules/m_ds/{barcodes,rx}.js`, nguồn tin đẩy `modules/push/sources/ds.js`, màn hình `web/src/staff/screens/ds_*.jsx`, `web/src/staff/ds/{check.js,parts.jsx,ds.css}`.
Kiểm thử `tests/m-ds.test.js`, kịch bản `scripts/ui-flows/mds.js` (+ `mds-seed.js`). Không có `menu` (không có trang bản máy tính).

## Nguyên tắc
Phát thuốc, FEFO, thuốc kiểm soát (người nhận + người thứ hai), đóng gói đơn giao vẫn do `POST /api/ph/dispense` và `POST /api/ph/rx-delivery/:id/pack` của module pharmacy làm. m_ds chỉ đọc thêm và ghi mã vạch + nhật ký quét kiểm. Phát thuốc/đóng gói cần mạng (không dùng hộp thư đi).

## Bảng
- `ph_drug_barcodes(id, code UNIQUE, gtin UNIQUE khi có, drug_id, created_by, created_at)`: nhiều mã -> một thuốc; mã GTIN hợp lệ (EAN-8/UPC-A/EAN-13/GTIN-14) quy về GTIN-14 nên `893...` và `0893...` là một.
- `ph_scan_checks(id, prescription_id, branch_id, lines_total, lines_ok, mismatches, detail JSON, user_id, at)`: bằng chứng đã quét kiểm (detail chỉ có mã dòng đơn, kết quả, số lô; không tên).

## Route (`/api/m/ds/...`)
| Route | Vai trò | Ghi chú |
|---|---|---|
| `GET barcodes/:code` | pharmacist, manager | thuốc + lô tồn ở chi nhánh (`?branch_id` chỉ quản lý, trong phạm vi `pharmacy`); 404 nếu chưa gán; tra thêm `ph_drug_ext.barcode`, `ph_drug_units.barcode` |
| `POST barcodes` {code, drug_id} | pharmacist, manager | 409 trùng mã/cùng GTIN/mã cũ danh mục; audit `create` |
| `POST barcodes/:id/delete` | manager | audit `delete` |
| `GET drugs/:id` | pharmacist, manager | thuốc, lô, mã đã gán |
| `GET queue` | pharmacist, manager | đơn chờ phát + họ tên, năm sinh, mã BN, lô FEFO gợi ý, tồn, cờ `expired` |
| `GET rx/:id` | pharmacist, manager | một đơn, kiểm phạm vi chi nhánh |
| `GET ident?ids=` | pharmacist, manager | nhận diện bệnh nhân cho đơn giao (chỉ bệnh nhân có đơn trong phạm vi) |
| `POST scan-checks` | pharmacist | ghi nhật ký quét kiểm; audit `scan_check`; không chặn phát |
| `GET scan-checks?prescription_id=` | pharmacist, manager | |

## Màn hình
`ds_queue`, `ds_scan` (Kiểm thuốc), `ds_ship` (Đóng gói), `ds_rx` (chi tiết + kiểm quét + phát), `ds_drug` (thuốc, gán mã).
Kiểm quét (`check.js`): `parseGs1` -> `gtin` để tra, `expiry`/`batch` để so lô. Đỏ + rung: mã chưa gán, sai thuốc, hết hạn, lô không có trong kho/khóa, lô khác lô FEFO gợi ý (có thể "Phát theo lô trên hộp" kèm lý do, máy chủ vẫn kiểm), gần hết hạn ≤ 90 ngày (vẫn tích được).

## Nguồn tin đẩy
`ds_new_rx` (đơn mới có dòng thuốc, roles pharmacist theo chi nhánh, quiet 300), `ds_ship` (yêu cầu giao mới chưa đóng gói; mốc theo thời gian vì `clinical_rx_delivery` khóa theo mã đơn). Tin trung tính.

## Pháp lý
`docs/legal-keys/wave4_ds.json`. Báo cáo nhóm: `docs/wave4/DS.md`.
