# Module Tài chính (`finance`)

Tệp: `modules/finance.js` + `modules/finance/{lib,schema,billing,books,invoices,reports,xml}.js`; giao diện `public/modules/fin_*.js`; kiểm thử `tests/finance.test.js`. Bảng riêng tiền tố `fin_`. Đặc tả: `docs/spec/04.json` (TC-01..TC-27, ưu tiên Cao, giai đoạn 1-4).

## Tính năng đã làm
| Mã | Nội dung |
|---|---|
| TC-01 | Bảng giá dịch vụ (bảng chung `services`): tạo/sửa/ngưng áp dụng, mã không trùng, nhập hàng loạt báo dòng lỗi, nạp ~20 dịch vụ mẫu một lần khi migrate nếu bảng trống (giá tham khảo) |
| TC-02 | Lịch sử giá kèm người sửa; nhiều bảng giá theo đối tượng + hiệu lực (`fin_price_lists`, `GET /price`); giá lúc chỉ định nằm trên `visit_services.unit_price` nên đổi giá không ảnh hưởng phiếu cũ |
| TC-03/04/07 | Phiếu thu (`BK-<quầy>-<năm>-<số>`), mỗi khoản thu một phiếu thu `PT-...` liên tục theo quầy/năm; tiền mặt tính tiền thối, tiền đưa thiếu bị chặn; trả nhiều phương thức, trả từng phần, ghi công nợ; mỗi dịch vụ/số lượng chỉ thu một lần; in lại ghi "Bản sao" |
| TC-05/06 | QR VietQR (EMVCo, CRC16) theo số tiền + mã phiếu; biến động số dư khớp theo mã phiếu (webhook có HMAC ghi ngay; nhập tay chờ đối soát, xem NT-2), không khớp thì ở trạng thái `unmatched`; thẻ POS bắt buộc mã chuẩn chi, chỉ lưu 4 số cuối, từ chối PAN/CVV |
| TC-08 | Tạm ứng (số `TU-...`), số dư = tạm ứng − đã trừ − đã hoàn, trừ khi thanh toán/quyết toán, cảnh báo số dư thấp, hoàn tạm ứng cần duyệt |
| TC-09 | Hoàn tiền: yêu cầu (lý do bắt buộc) → quản lý duyệt (không tự duyệt) → thu ngân chi (phiếu chi `PC-...`); không hoàn quá số đã thu; dịch vụ đã thực hiện chỉ quản lý duyệt (ghi nhật ký riêng); tự sinh hóa đơn điều chỉnh giảm nếu phiếu đã có hóa đơn |
| TC-10 (một phần) | Giảm giá theo %/số tiền có lý do; vượt hạn mức thu ngân cần mã duyệt dùng một lần. Chưa có voucher/chương trình khuyến mại |
| TC-13 | BHYT: tra cứu thẻ (adapter **mock**), cảnh báo thẻ hết hạn/sai định dạng, tính phần BHYT chi trả và đồng chi trả theo `services.bhyt_price` / `drugs.bhyt_covered`, lưu mã tra cứu + thời điểm (`fin_bhyt_checks`) |
| TC-14 (một phần) | Xuất XML1/XML2/XML3 **mô phỏng** + danh sách hồ sơ lỗi kèm lý do. Chưa có xử lý xuất toán |
| TC-17 | Hóa đơn điện tử (xem dưới) |
| TC-18 | Công nợ bệnh nhân (`GET /patients/:id/debt`), thu nợ sinh phiếu thu, miễn nợ cần lý do + duyệt, báo cáo tuổi nợ |
| TC-19/20 | Phiếu thu/chi nội bộ có danh mục bắt buộc, chi vượt hạn mức cần duyệt, số phiếu liên tục; sổ quỹ tiền mặt/tiền gửi (cuối = đầu + thu − chi, quỹ tiền mặt không âm, chỉ thêm), xuất CSV theo mẫu S07-DN rút gọn |
| TC-21 | Mở/chốt ca: không thu khi chưa mở ca; chốt ca đối chiếu tiền kiểm đếm, chênh lệch bắt buộc giải trình và sinh bút toán thừa/thiếu quỹ; ca đã chốt bị khóa (trigger), chỉ điều chỉnh bằng bút toán có duyệt |
| TC-24/25 | Báo cáo doanh thu theo ngày/dịch vụ/bác sĩ/phương thức (CSV), không tính phiếu hủy; lãi lỗ đơn giản (doanh thu − chi phí, chưa có giá vốn) |
| TC-27 | Mọi thao tác ghi `audit_log`; bảng thanh toán, sổ quỹ, ca đã chốt, hóa đơn đã phát hành khóa bằng trigger; báo cáo cảnh báo bất thường theo ngưỡng |

**Chưa làm:** TC-11 gói khám, TC-12 hợp đồng công ty, TC-15/16 bảo hiểm tư nhân, TC-22 đối soát đầy đủ, TC-23 sổ cái, TC-26 thuế, TC-28 thanh toán online, làm tròn tiền mặt cấu hình, đính kèm chứng từ, nhập Excel .xlsx (nhận JSON/CSV dán), voucher.

## Hóa đơn điện tử
- **Căn cứ hiện hành: NĐ 254/2026/NĐ-CP + TT 91/2026/TT-BTC (từ 01/07/2026). Cấu trúc XML dưới đây CHƯA được đối chiếu với đặc tả theo văn bản này** (chưa xác minh được); vẫn là mẫu cũ theo NĐ 123/2020, TT 78/2021, NĐ 70/2025. Phải thay khi có đặc tả chính thức.
- Dữ liệu (mẫu cũ): mẫu số `1`, ký hiệu `C26TAA` (C có mã CQT, 2 số năm, T, 2 chữ), số liên tục theo ký hiệu, người bán/người mua (tên, MST, địa chỉ), dòng hàng, thuế suất (`KCT` hoặc %), tổng tiền bằng số và chữ, hình thức thanh toán.
- Adapter `invoiceProvider` chỉ có chế độ `mock`: sinh mã cơ quan thuế giả (`MCCQT`) và XML mô phỏng. Bật `invoice_mock_fail` trong cấu hình để mô phỏng lỗi API: hóa đơn vào hàng đợi `pending_retry`, thử lại bằng `/invoices/:id/retry` hoặc `/invoices/retry-all` (số hóa đơn không đổi).
- Đã có số thì không sửa (trigger DB + API 409). Chỉ có: thay thế (hóa đơn mới tham chiếu, bản gốc thành `replaced`), điều chỉnh (hóa đơn điều chỉnh ±), hủy; mỗi thao tác bắt buộc lý do và nội dung biên bản, ghi `fin_invoice_events`.
- Giả định: đơn giá đã gồm VAT; VAT dịch vụ lấy `services.vat_rate` (>0) hoặc `legal.vat.medical_services` (null = KCT); thuốc `legal.vat.drugs` (mặc định 0,05).
- **Cần đăng ký với nhà cung cấp HĐĐT/cơ quan thuế trước khi dùng thật.** MST người bán lấy từ cấu hình (`PUT /settings seller_tax_code`) hoặc `branches.tax_code`.

## Xuất BHYT mô phỏng
`GET /api/finance/bhyt/export?from&to[&file=xml1|xml2|xml3]` trả `XML1` (tổng hợp), `XML2` (thuốc), `XML3` (dịch vụ kỹ thuật) theo cấu trúc bảng của Bộ Y tế (QĐ 130/QĐ-BYT, QĐ 4750/QĐ-BYT, QĐ 3176/QĐ-BYT) và danh sách hồ sơ lỗi (thiếu thẻ/thẻ hết hạn/thiếu ICD-10/thiếu mã BHYT). Mỗi tệp có ghi chú **bản mô phỏng**; chưa gửi Cổng giám định. Tên trường chỉ gần đúng, phải đối chiếu bản văn bản hiện hành và đăng ký với BHXH.

## Sửa theo review (docs/review.md)
| Mã | Đã sửa |
|---|---|
| NT-2 | `POST /bank-transactions` chỉ `accountant`/`manager`. Thanh toán/tạm ứng `transfer`/`qr` nhập tay vào bảng `fin_recon` trạng thái `pending`: chưa tính vào `paid`, chưa vào sổ tiền gửi, chưa dùng được tạm ứng, chưa xuất được hóa đơn (`POST /invoices` và `issue` trả 409); phần chờ được giữ chỗ (`collectable`). `GET /reconciliation`, `POST /reconciliation/:id/confirm\|reject` chỉ kế toán/quản lý; **người xác nhận phải khác người nhập** (admin không có quyền này); từ chối cần lý do. Webhook `POST /bank-webhook` (PUBLIC): `signature` = HMAC-SHA256 hex của `tx_ref\|amount\|account\|occurred_at\|content` với secret `FINANCE_BANK_WEBHOOK_SECRET` (thiếu secret → 503, sai chữ ký → 401 + audit); hợp lệ thì ghi nhận ngay (`source=webhook`). Mã giao dịch ngân hàng không được dùng lại. Audit kèm `ref_code`/`tx_ref`. Cần thêm: allow-list IP và rate limit ở lớp mạng/core (core chưa có). View `fin_payments_effective` để module khác (admin, crm) đọc doanh thu loại khoản chưa đối soát. |
| C-2 | Bỏ `copay_share` khỏi request (gửi lên trả 400). Tỷ lệ = `legal.bhyt_copay.patient_share_by_benefit_level[benefit_rate]` của thẻ `patient_insurance` còn hiệu lực tại ngày khám (khớp số thẻ của bệnh nhân; module reception lưu, finance chỉ đọc). Thẻ không có mức hưởng/không tìm thấy: dùng `default_patient_share` và ghi `copay_source = default`. Ghi đè: `copay_override: {share, reason}` chỉ `manager`, lý do ≥ 5 ký tự, lưu `copay_override_reason/by` trên phiếu và audit `copay_override` (thu ngân bị 403 + audit). |
| C-4 | Đã kiểm tra bằng web search (KPMG, Crowe, Fraser, RSM, Lookuptax, Ascentium): NĐ 254/2026/NĐ-CP và TT 91/2026/TT-BTC **có thật**, ký 30/06/2026, hiệu lực 01/07/2026, thay NĐ 123/2020 (và NĐ 70/2025) và TT 32/2025. Ghi chú pháp lý đã cập nhật. **Chưa xác minh được** đặc tả XML/ký hiệu mới (không tìm được văn bản gốc/đặc tả của cơ quan thuế): cấu trúc XML, ký hiệu `C26TAA`, `PBan 2.0.0` giữ nguyên theo mẫu cũ và ghi rõ trong ghi chú trên hóa đơn/XML; KHÔNG suy đoán tên thẻ mới. Nguồn thứ cấp nêu: người mua cung cấp tên, địa chỉ, số định danh thì hóa đơn phải ghi; chưa thêm trường vì chưa có tên thẻ XML chính thức. |
| TH-1 | `GET /services` chỉ đọc. Dịch vụ mẫu nạp trong `migrate` (một lần, cờ `fin_settings.sample_services_seeded`, có audit hệ thống); nạp lại bằng `POST /services/seed-sample`. |
| TH-2 | `csvCell`: số (number) ghi nguyên kể cả số âm; chỉ chuỗi bắt đầu `= + - @ \t \r` mới thêm `'`; ô có `\r` được đặt trong ngoặc kép. |
| TH-3 | `from`/`to` phải đúng `YYYY-MM-DD` (400 nếu không) ở sổ quỹ, báo cáo, xuất BHYT; tên tệp qua `safeName`. |
| TH-4 | `fin_billing.js`: cửa sổ in dùng `App.esc` cho tên dịch vụ, số lượng, số tiền. |
| T-17 | Mọi ngưỡng/số liệu đọc qua `L.cfg(q.legal, 'a.b', mặc định)` (cảnh báo một lần khi thiếu khóa): 6 khóa `finance.*`, `vat.drugs`, `bhyt_copay.*`, `bhyt.card_no_pattern`, `e_invoice.symbol_pattern/tax_code_pattern/xml_version`. Danh sách khóa cần thêm, giá trị, căn cứ: `docs/legal-keys/finance.json`. `records_retention_years.invoice_accounting` chưa dùng (không có thao tác xóa nên không cần). |

## Căn cứ pháp lý đã áp dụng / tham số
- Đồng chi trả BHYT: theo mức hưởng của thẻ qua `q.legal.bhyt_copay.patient_share_by_benefit_level` (0 / 0,05 / 0,2); `default_patient_share` (0,2) chỉ là mặc định khi thiếu mức hưởng.
- VAT: `q.legal.vat.medical_services`, `q.legal.vat.drugs`. Lưu chứng từ kế toán/hóa đơn: `records_retention_years.invoice_accounting` (10 năm): không có thao tác xóa.
- Khóa **chưa có** trong `config/legal-params.json`, đang dùng giá trị mặc định và đề xuất bổ sung mục `finance`: `cashier_discount_max_pct` (5), `expense_approval_limit` (5.000.000), `advance_low_threshold` (500.000), `alert_discount_pct` (20), `alert_refund_count` (3), `alert_shift_diff` (100.000).

## API chính (`/api/finance/...`)
`services` (+`/import`, `/seed-sample`, `/:id/history`), `price-lists`, `price`, `visits`, `visits/:id/billing`, `receipts` (+`/:id/pay|cancel|print|qr|settle-advance|to-debt|waive`), `refunds` (+`/approve|reject|pay`), `advances`, `approvals`, `bank-transactions`, `shifts` (+`/open|close|current|:id/report|:id/adjust`), `cashbook` (+`/export|/categories`), `invoices` (+`/issue|retry|replace|adjust|cancel|xml`), `reports/revenue|profit|alerts`, `bhyt/export`, `patients/:id/debt`, `debts`, `settings`.
Vai trò: thu ngân/kế toán/quản lý dùng thu ngân; kế toán/quản lý dùng báo cáo, hóa đơn thay thế/điều chỉnh/hủy, cấu hình; duyệt giảm giá/hoàn/chi/miễn nợ là quản lý (không tự duyệt). `admin` KHÔNG thu tiền, KHÔNG duyệt hoàn, không vào menu thu ngân (403); tiếp tân/điều dưỡng/bác sĩ chỉ xem tổng công nợ bệnh nhân.

## Quy ước
Tiền VND nguyên; `fin_payments`, `fin_cashbook` chỉ thêm; mỗi quầy một ca mở, tiền đầu ca = số dư sổ quỹ tiền mặt của quầy; chênh lệch kiểm đếm tạo bút toán `kiem_ke_thua/thieu`.

## Đợt phase 4 (TC-10, 11, 12, 15, 19, 22) - `modules/finance/extras.js`
| Mã | API chính (`/api/finance/...`) | Ghi chú |
|---|---|---|
| TC-10 | `vouchers` (+`/check`, PUT), `POST /receipts {voucher_code}`, `reports/discounts` | Voucher dùng một lần mặc định (`max_uses`), UPDATE có điều kiện chống dùng đồng thời; giảm giá voucher không cần duyệt, giảm tay vượt hạn mức vẫn cần mã duyệt |
| TC-11 | `packages`, `packages/:id/sell`, `package-sales`, `package-sales/:id/redeem|refund` | Bán gói ghi sổ quỹ (`ban_goi`); dịch vụ đã trừ gói không thu lần hai (lib.billedQty); hoàn gói chỉ quản lý, theo tỷ lệ giá lẻ chưa dùng (`hoan_goi`) |
| TC-12 | `contracts`, `contracts/:id/members|visits|summary|statement|invoice` | Lượt khám gắn hợp đồng: phần người bệnh do công ty trả (`fin_third_party`, `third_pay` trên phiếu/dòng); hóa đơn gửi công ty gom theo dịch vụ |
| TC-15 | `policies`, `policies/:id/claim` (JSON/CSV), `POST /receipts {policy_id}` | Hãng trả = min(hạn mức còn lại, giá x (1 - đồng chi trả)); phần vượt quyền lợi nằm ở phần người bệnh. Chưa kết nối cổng hãng |
| TC-19 | `attachments` (POST base64, GET) | PDF/PNG/JPG, kiểm tra magic bytes, chỉ thêm. Giới hạn thực tế 2MB do `MAX_BODY_BYTES` của core |
| TC-22 | `reconciliation/summary|minutes|bank-tx/:id/link|pos-settle` | Tỷ lệ tự khớp, thừa/thiếu, khóa bản ghi đã đối soát (trigger), biên bản CSV, phí POS thành chi phí (`phi_pos`) |

Doanh thu/lãi lỗ cộng cả `third_pay`; bán gói là thu khác, hoàn gói trừ lại.
## Đợt 2 (giai đoạn 5-7, nhiều phòng khám)
Tài liệu riêng: `docs/modules/finance-ledger.md` (TC-23/25/26: sổ cái, lãi lỗ, thuế) và `docs/modules/finance-claims.md` (TC-14/16: hồ sơ BHYT, công nợ bảo hiểm tư nhân). Dưới đây là phần của lõi module.

**Phạm vi khu vực** (`lib.js`: `opScope`, `opHas`, `reportScope`, `reportChoices`). Cột `branch_id` đã thêm cho `fin_shifts`, `fin_cashbook`, `fin_payments`, `fin_advances`, `fin_invoices` (`fin_receipts` có sẵn); dữ liệu cũ mặc định chi nhánh 1.
- Nghiệp vụ hằng ngày (phiếu thu, lượt khám cần thu, ca, sổ quỹ, hoàn tiền, đối soát, hóa đơn, thu hộ): thu ngân chỉ chi nhánh của mình; kế toán/quản lý/admin cả khu vực của mình (không gồm khu vực liên kết); chủ phòng khám tất cả. Mở bản ghi ngoài phạm vi: 403.
- Ca thu ngân gắn chi nhánh người mở; quầy ở chi nhánh khác 1 có hậu tố `B<id>` (vd. `Q1B2`) nên cùng tên quầy không đụng nhau.
- Báo cáo (`/reports/*`, `/dashboard`, `/cod/report`): theo phần `reports` của lõi (khu vực mình + khu vực liên kết phần `reports`; chủ thấy tất cả), lọc `?region_id=` / `?branch_id=` (ngoài phạm vi: 403). `GET /reports/scope` trả danh sách khu vực/chi nhánh chọn được. Vai trò xem báo cáo: kế toán, quản lý, chủ.
- Tính năng gói: hóa đơn điện tử `einvoice` (mọi route `/invoices*`, menu `fin_invoices`); báo cáo quản trị `reports` (`/reports/*` trừ `bhyt/export`, `/dashboard`, `/cod/report`, menu `fin_reports`, `fin_dashboard`). Thu tiền, phiếu thu, ca, sổ quỹ, thu hộ: không gắn tính năng.

**Thu hộ COD** (`cod.js`; bảng dùng chung `cod_handovers`, `deliveries`): `GET /cod/handovers?status=`, `GET /cod/handovers/:id` (đối chiếu từng đơn: `ok`, `not_delivered`, `no_cod`, `duplicate`, `missing`), `POST /cod/handovers/:id/receive` (chỉ khi từng đơn và tổng khớp: `received`, ghi sổ quỹ tiền mặt danh mục `thu_ho_cod` vào ca đang mở, điền `received_by/at/amount`, `cashbook_ref`), `POST /cod/handovers/:id/dispute` (`disputed`, ghi chú bắt buộc; tiền thực nhận > 0 vẫn vào sổ quỹ để két khớp sổ), `GET /cod/report?group=shipper|day` (+ đơn đã giao chưa nộp, CSV). COD là tiền thu hộ, không tính doanh thu. Chống nhận hai lần bằng `UPDATE ... WHERE status='submitted'`.

**Hóa đơn cho đơn đối tác**: `ctx.services.einvoice.issueExternal(q, { source, source_id, buyer: { name, tax_code, address, email }, lines: [{ name, unit, qty, price|unit_price, amount?, vat_rate }], payment?: { method: transfer|qr|cash, amount, ref } })` → `{ invoice_id, status, number, symbol, provider_status, lookup_code, existing }`. Giá đã gồm VAT (cùng quy ước phiếu thu); `vat_rate` 0..1 hoặc null (KCT). Idempotent theo (source, source_id). `payment` ghi sổ quỹ (`thu_doi_tac`; chuyển khoản vào tiền gửi, tiền mặt cần ca mở). Lỗi nhà cung cấp hóa đơn: vẫn có số, vào hàng đợi `pending_retry`. Công nợ đối tác do dược quản lý.

**Voucher**: CRM là nguồn duy nhất qua `ctx.services.vouchers` (`check(code, amount, patientId)` trả `discount_vnd`; `redeem(q, { code, amount = giá trị đơn, patient_id, ref = mã phiếu thu })`; `void(q, useId, reason)` khi hủy phiếu). Gọi trong giao dịch của finance qua `H.flatTx` (CRM dùng `db.tx` nên phải chạy phẳng). Mã không dùng được ở CRM thì thử mã cũ `fin_vouchers`; `POST /vouchers` trả 410 (chuyển sang trang Khuyến mãi của CRM). Lịch sử dùng: `fin_voucher_redeems`.

**Thanh toán trực tuyến + bảng điều khiển (TC-28)** (`online.js`): `POST /receipts/:id/pay-link` (token 192 bit, chỉ lưu băm, hạn `finance.pay_link_ttl_minutes` mặc định 30 phút), `GET /pay/:token` (công khai, chỉ số tiền + mã phiếu), `POST /pay-webhook` (HMAC-SHA256 trên `order_ref|tx_ref|amount|status`, bí mật `FINANCE_PAYGATE_SECRET`; số tiền phải khớp; hết hạn/lặp bị từ chối), `POST /pay-links/:id/simulate` (chỉ chế độ mock, tắt khi `FINANCE_PAYGATE_MODE=live`), `GET /dashboard` (làm mới ≤ 1 phút: giao diện tự gọi lại sau 30 giây). Thanh toán thành công ghi thanh toán `transfer` tin cậy (không cần đối soát tay) và, nếu `online_auto_invoice` bật và gói có `einvoice`, phát hành hóa đơn (lỗi hóa đơn không làm mất khoản thu, ghi vào `fin_pay_links.note`). **Cần đăng ký cổng thanh toán/ví điện tử để có trang thanh toán thật.**
