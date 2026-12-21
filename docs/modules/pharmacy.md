# Module pharmacy (Kho thuốc & Đối tác)

Mã module: `pharmacy` (`modules/pharmacy.js` + `modules/pharmacy/*`). Bảng riêng tiền tố `ph_`. Đặc tả: `docs/spec/03.json` (KT-xx).

## Đã làm
KT-01 danh mục thuốc (nạp 43 thuốc mẫu khi bảng `drugs` trống, số đăng ký là số MẪU), KT-03 (kiểm số nguyên với đơn vị đếm; chưa có bảng quy đổi đơn vị), KT-05 (kho = chi nhánh, quyền theo chi nhánh), KT-06 nhập theo lô/hạn/NCC (ghi sổ ngay), KT-07 tồn theo lô + thẻ kho + nhập-xuất-tồn, KT-08 phát thuốc FEFO/một phần/đổi lô có lý do, KT-11 kiểm kê (có kiểm kê mù, duyệt mới điều chỉnh), KT-12 tồn thấp (tồn khả dụng), KT-13 cận date theo mốc cấu hình, KT-14 khóa lô + truy vết, KT-15 thuốc kiểm soát đặc biệt, KT-16 hủy thuốc, KT-17 chuyển kho, KT-18/19 NCC + PO, KT-21 công nợ NCC, KT-22/23 đối tác + hợp đồng (phiên bản, chồng lấn, sắp hết hạn).

Chưa làm: vật tư y tế (KT-02), bảng giá có hiệu lực (KT-04), nhập từ Excel, phiếu nhập nháp/chờ duyệt, bán lẻ (KT-09), trả thuốc (KT-10), trả hàng NCC (KT-20), hoa hồng/bảo hiểm/xét nghiệm/chuyển tuyến (KT-24..27), báo cáo xuất Excel/PDF, cảnh báo theo nhóm thuốc, thay thế thuốc cùng hoạt chất, tạo nhanh PO từ cảnh báo.

## API chính (`/api/ph/...`)
- `drugs` (GET mọi người đăng nhập; ghi: pharmacist, manager). Không xóa thuốc đã phát sinh giao dịch (409), chỉ `active = 0`.
- `receipts`, `ledger`, `stock`, `reports/nxt`, `adjustments`, `batches/:id/lock|unlock`, `levels`, `config`.
- `transfers` (+ `/:id/receive`, `/:id/resolve`, `/in-transit`), `stocktakes` (+ `/count`, `/approve`), `destructions` (+ `/approve`).
- `dispense/queue`, `dispense`, `dispenses`, `trace`.
- `controlled/ledger`, `controlled/report`, `controlled/daily-check`.
- `alerts`.
- `suppliers`, `po` (+ `submit|approve|send|cancel`), `payables`, `payables/aging`, `payables/:id/ledger`, `payments`.
- `partners`, `contracts` (+ `terminate`, `versions`, `effective`, `expiring`).

## Quy tắc chính
- Mọi biến động tồn qua `move()`: cập nhật lô + một dòng thẻ kho. Tồn không âm (CHECK). Thẻ kho, sổ KSĐB, phiếu nhập, phiếu xuất, thanh toán, điều chỉnh bị trigger chặn UPDATE/DELETE.
- Tồn khả dụng = tồn bán được (lô không khóa, còn hạn) − số còn lại của đơn `issued/partially_dispensed` cùng chi nhánh (theo `visits.branch_id`).
- Thuốc KSĐB (`narcotic|psychotropic|precursor`): chỉ dược sĩ có `practice_license_no` nhập/xuất/điều chỉnh/hủy/duyệt; đơn đúng loại (`narcotic` cần `rx_type=narcotic`; hướng thần/tiền chất cần `psychotropic` hoặc `narcotic`); bác sĩ kê phải có số chứng chỉ; có họ tên/giấy tờ/địa chỉ người nhận; người thứ hai xác nhận bằng tài khoản + mật khẩu (khác người xuất); hủy cần ≥ 2 thành viên hội đồng + người chứng kiến.
- Nhóm quyền ngoại lệ: nhập lô cận date, ngoại lệ giấy phép NCC, duyệt PO vượt hạn mức, duyệt kiểm kê/hủy, mở khóa lô, đổi cấu hình: `manager`. `admin` không có quyền chuyên môn trong module (không nhập kho, không phát thuốc, không xem danh mục/tồn).

## Cấu hình (`ph_config`, sửa qua `PUT /api/ph/config`)
`near_expiry_days` [180,90,30], `min_shelf_months` 6, `po_approval_limit` 20.000.000, `stocktake_diff_pct` 5, `lock_during_stocktake` 0, `supplier_due_warn_days` 7, `supplier_license_warn_days` 60, `contract_warn_days` [60,30,7]. Nếu pháp chế thêm khóa `pharmacy` vào `config/legal-params.json` thì giá trị đó thành mặc định.

## Căn cứ pháp lý
Luật Dược 2016, GPP, Thông tư 20/2017/TT-BYT (và sửa đổi) về thuốc kiểm soát đặc biệt. Thời hạn lưu hồ sơ lấy từ `legal.records_retention_years.narcotic_psychotropic_rx` (mặc định 2). Biểu mẫu báo cáo KSĐB trong `controlled/report` là bảng tổng hợp theo kỳ, cần đối chiếu mẫu chính thức hiện hành. Các giá trị trong `legal-params.json` đang ở trạng thái `verified: false`.

## Rà soát (C-7, T-3, T-13, T-14, T-17)
- **C-7** Phát thuốc KSĐB: người thứ hai (`second_user`) phải là `doctor` hoặc `pharmacist` khác người xuất (căn cứ docs/phap-ly.md: xác nhận 2 người dược sĩ + bác sĩ), có giấy phép hợp lệ qua `ctx.checkLicense`. Sai mật khẩu/tài khoản ghi audit `second_user_failed`; từ 5 lần trong 15 phút theo người gọi (đếm từ `audit_log`) trả 429. Vai trò/giấy phép không đạt ghi audit `second_user_rejected` (403).
- **T-3** `needLicense` và kiểm bác sĩ kê đơn dùng `checkLicense` (core/license.js): chặn khi thiếu số CCHN, giấy phép hr hết hạn hoặc bị thu hồi.
- **T-13** Phát thuốc kiểm hạn đơn (`legal.prescription.valid_days`, mặc định 5 ngày theo TT 52/2017/TT-BYT, chưa xác minh) → 409 quá hạn; đơn phải cùng chi nhánh kho (`visits.branch_id`) → 403.
- **T-14** `POST /api/ph/adjustments`: tăng nhỏ thuốc thường (giá trị ≤ `adjust_approval_value`) áp dụng ngay; giảm, tăng vượt ngưỡng và mọi thuốc KSĐB tạo yêu cầu `pending` (bảng `ph_adjustment_requests`). Duyệt/từ chối: `POST /api/ph/adjustments/requests/:id/approve|reject` (manager, khác người lập; thuốc KSĐB cần người duyệt là dược sĩ có giấy phép), `GET /api/ph/adjustments/requests`. Duyệt kiểm kê và phiếu hủy cũng phải khác người lập.
- **T-17** Khóa mới ghi ở `docs/legal-keys/pharmacy.json`; `legalKey()` dùng mặc định và log cảnh báo một lần khi khóa chưa có trong `legal-params.json`. Thêm cấu hình `adjust_approval_value` (500.000).
## Phân quyền theo vai trò (ROLES_BRIEF)
- Bỏ mọi ngoại lệ admin trong util.js (has, WIDE), stock.js (nhận chuyển kho), drugs.js (đổi nhóm kiểm soát).
- GET /api/ph/drugs: `*` -> pharmacist, manager, doctor (admin/receptionist/... bị 403).
- Mới GET /api/ph/availability (doctor, pharmacist, manager): tồn khả dụng theo thuốc của chi nhánh mình, không lộ lô/giá vốn. ph_drugs hiển thị cột Tồn khả dụng.
- GET /api/ph/adjustments/requests trả thêm drug_name, unit, batch_no, expiry_date, created_by_name.
- Giao diện ph_stock: tab **Duyệt điều chỉnh** (pharmacist/manager xem; chỉ manager duyệt/từ chối, không tự duyệt yêu cầu của mình, từ chối bắt buộc lý do).

## Đợt hoàn thiện giai đoạn 4
Trạng thái từng tính năng: `docs/spec/03.json` (status/status_note). Mã mới: `drugs.js` (mở rộng danh mục, đơn vị quy đổi, giá có hiệu lực, nhập CSV, định mức vật tư), `retail.js` (bán lẻ KT-09, trả thuốc KT-10), thêm vào `suppliers.js` (bảng giá NCC, điều chỉnh PO, tạo PO từ cảnh báo, trả hàng NCC) và `stock.js` (thông báo, CSV, mốc cận date theo nhóm).
- Bảng mới: `ph_drug_ext`, `ph_drug_units`, `ph_price_history`, `ph_service_norms`, `ph_norm_consumed`, `ph_supplier_prices`, `ph_po_revisions`, `ph_sales(+items)`, `ph_returns(+items)`, `ph_supplier_returns(+items)`, `ph_notifications`.
- API mới: `drugs/import|import-template`, `drugs/:id/price|price-history|units`, `norms`, `norms/sync`, `sales`, `reports/retail`, `returns`, `returns/pending-destroy`, `po/:id/revise|export`, `po/from-alerts`, `suppliers/:id/prices|performance`, `suppliers/suggest`, `supplier-returns`, `alerts/notify`, `notifications`, `stock/export`, `branches`.
- Quyền mới: `pharmacy.unit_factor` (sửa hệ số quy đổi khi đã có tồn). Cấu hình mới: `retail_discount_pct` (10), `near_expiry_by_group`.
- Giao diện: thêm mục `ph_retail` (Bán lẻ & trả thuốc); các tab khác làm lại theo PHASE4_BRIEF.
- Hạn chế: xuất CSV (Excel mở được), chưa PDF/.xlsx; định mức vật tư trừ khi xem tồn/cảnh báo hoặc gọi norms/sync.


## Đợt 2: khu vực, bán buôn đối tác, giao thuốc, bảo hiểm, xét nghiệm, chuyển tuyến, hoa hồng
Trạng thái từng tính năng: `docs/spec/03.json` (KT-24..KT-37).
- **Phạm vi khu vực (phần `pharmacy`, `reports`)**: `util.branchOf(q, explicit)` và `util.inScope` chặn chi nhánh ngoài `q.scope`; danh sách PO, phiếu chuyển đang đi, báo cáo hủy lọc theo phạm vi. `util.canTransfer`: chuyển kho chỉ cùng khu vực hoặc hai khu vực cùng một nhóm liên kết đang hoạt động có phần `pharmacy` (không bắc cầu, áp cả cho chủ phòng khám). Báo cáo gộp `GET /api/ph/reports/consolidated` theo phần `reports`.
- **Bán buôn (tính năng gói `partner_sales`)**: `b2b.js`. Giấy phép bán buôn gắn với kho: `ph_warehouses` (kho `wholesale` là một điểm tồn riêng trong `branches`, kèm số GCN phạm vi bán buôn, GDP, địa chỉ, người chịu trách nhiệm). Đơn đối tác chỉ xuất từ kho này; kho wholesale không bán lẻ/phát thuốc. Công tắc `PUT /api/ph/b2b/config {enabled}`. Hồ sơ đối tác mua ở `ph_partners` (loại cơ sở, GCN + hạn, địa chỉ theo giấy phép, tham chiếu bản sao, nhóm giá, hạn mức, kỳ hạn 7/15/30). Mỗi lần bán kiểm tra và chụp giấy phép vào đơn. Chặn nhóm thuốc `narcotic, psychotropic, precursor, radioactive, toxic, special_control` (+ `legal.partner_sales.blocked_control_classes`), thuốc chưa có số đăng ký, lô dưới `min_shelf_months`. FEFO, phiếu xuất ghi lô `GET /api/ph/b2b/orders/:id/delivery-note`. Công nợ: thanh toán trừ dần vào đơn cũ nhất, đơn quá hạn/vượt hạn mức chặn đơn mới.
- **Cổng đối tác** (`/api/ph/portal/*`, vai trò `partner`, `partner_type=buyer`, lọc theo `q.user.partner_id`): overview, catalog, cart, orders, debt, invoices, delivery-note. Menu nhóm `partner`: `ph_ptl_shop`, `ph_ptl_orders`, `ph_ptl_debt`.
- **Đơn thuốc giao tận nơi** `fulfil.js`: nguồn `ctx.services.rxDelivery.listPending()/get(id)`; chỉ đơn đã ký, không thuốc nhóm kiểm soát đặc biệt; phát thuốc FEFO + tạo `deliveries` (`source_type=prescription`, `status=packed`, mã niêm phong) trong một giao dịch. **Hàng hoàn**: `ctx.services.pharmacy.returnDelivery(q, deliveryId, opts)`.
- **Dịch vụ cung cấp**: `ctx.services.pharmacy`, `ctx.services.insurance.split`, `ctx.services.labResults.forPatient`, `ctx.services.b2b.orderOfDelivery`. **Dịch vụ dùng**: `einvoice.issueExternal`, `rxDelivery`.
- **KT-24** `insurance.js`, **KT-25/26** `labref.js`, **KT-27** `commission.js`, **KT-28/29** `reports.js`. Bảng mới trong `schema2.js`.
- Quyền mới: `pharmacy.b2b_approve`, `pharmacy.commission`, `pharmacy.audit`. Khóa pháp lý đọc từ `docs/legal-keys/partner_sales.json` và `delivery.json` (mặc định khi `q.legal` chưa có).
- Hạn chế: không PDF, không gửi email theo lịch, hồ sơ bảo hiểm/xét nghiệm chưa liên thông điện tử; thuốc mẫu nạp sẵn chưa có số đăng ký nên phải nhập `registration_no` trước khi bán buôn.