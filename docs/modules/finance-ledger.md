# Sổ cái & thuế (`finance/ledger`)

Tệp: `modules/finance/ledger.js` (sổ cái, TC-23), `modules/finance/ledger/mgmt.js` (lãi lỗ, ngân sách, thuế: TC-25, TC-26), giao diện `public/modules/fin_ledger.js`, kiểm thử `tests/finance-ledger.test.js`. Mọi API dưới `/api/finance`.

## TC-23 Hệ thống tài khoản + sổ cái
- Bảng: `fin_accounts` (danh mục theo TT 133/2016/TT-BTC, nạp sẵn), `fin_periods`, `fin_journal`, `fin_journal_lines`, `fin_gl_posted` (UNIQUE source_type+source_id, chống ghi trùng).
- Trigger: bút toán và dòng chỉ thêm (không UPDATE/DELETE); chặn INSERT vào kỳ đã khóa. Cân Nợ = Có kiểm trong code (400 nếu lệch) và kiểm lại trước khi khóa kỳ.
- Ghi sổ tự động `POST /gl/post` (idempotent): phiếu thu, thanh toán hiệu lực (L.PAY_OK), hoàn tiền, tạm ứng, hóa đơn nguồn ngoài, sổ quỹ (không trùng bản sao thanh toán), hủy phiếu (bút toán đảo). Nguồn nằm trong kỳ đã khóa ghi vào kỳ mở gần nhất, ghi chú ngày gốc.
- Thủ công: `POST /gl/journal` (≥ 2 dòng, cân, tài khoản tồn tại, kỳ mở, diễn giải bắt buộc), `POST /gl/journal/:id/reverse`.
- Sổ: `GET /gl/journal`, `/gl/ledger`, `/gl/subledger`, `/gl/trial`, `/gl/trace/:entryId` (chứng từ gốc), `/gl/periods`, `POST /gl/periods/:period/close`; CSV các sổ. Quyền `BOOK` (kế toán, quản lý); lọc khu vực bằng `L.reportScope`. Không gắn tính năng.

## TC-25 Chi phí, lãi lỗ, ngân sách
- `fin_cost_centers`, `fin_budgets`; `PUT/GET /budgets`; `GET /reports/pnl?from&to&compare=prev|yoy&cost_center=`; `GET /reports/budget?month=`. Quyền `REPORT`, `feature: 'reports'`.
- Giả định: giá bán đã gồm VAT (doanh thu thuần loại VAT); giá vốn thuốc là bình quân từ `ph_batches`/`ph_receipt_items.unit_cost` nhân `dispensed_qty` (thiếu bảng thì giá vốn 0 kèm cảnh báo trong `notes`); chi phí lấy từ sổ quỹ (phiếu chi, truy ngược `fin_cashbook.code` và `fin_attachments`); khấu hao nhập bằng bút toán thủ công (TK 214/642). Cảnh báo vượt ngân sách theo `finance.budget_warn_pct`.

## TC-26 Thuế
- `fin_tax_rates` (`GET/POST /tax/rates`, `GET /tax/rate`), hàm `taxRateFor(db, serviceId, date)` (xuất qua `module.exports.taxRateFor`): bản ghi hiệu lực mới nhất, rồi `services.vat_rate`. Khám chữa bệnh không chịu thuế (Luật Thuế GTGT 48/2024/QH15, Điều 5).
- `GET /tax/output` (CSV được): hóa đơn đã phát hành, kể cả điều chỉnh ±, loại hóa đơn hủy/bị thay thế; khớp từng hóa đơn.
- `fin_input_invoices` chỉ thêm, `POST/GET /tax/input`; `GET /tax/vat-return?period=YYYY-MM|YYYY-Qn` (đầu vào chỉ khấu trừ khi `deductible=1`); `GET /tax/cit-estimate?year&quarter` = lợi nhuận trước thuế x `tax.cit_rate`.
- Hạn chế: CHƯA đối chiếu mức ưu đãi TNDN cho doanh nghiệp nhỏ (Luật Thuế TNDN 67/2025/QH15 và NĐ hướng dẫn); không tự gửi cơ quan thuế, chỉ xuất CSV cho HTKK/iHTKK; hóa đơn điện tử là mô phỏng. Mọi số tạm tính ghi `Tham khảo, kế toán xác nhận`.

## Giới hạn chung
Chưa có kết chuyển cuối kỳ tự động; kỳ đã khóa không mở lại.

## Khóa pháp lý
`finance.budget_warn_pct` (90), `tax.cit_rate` (0.2), `e_invoice.tax_code_pattern` (có sẵn), `vat.medical_services` (null = không chịu thuế).
