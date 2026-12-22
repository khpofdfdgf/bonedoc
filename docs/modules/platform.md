# Cổng admin hệ thống + thuê bao

Tệp: `platform/modules/billing.js` (+ `billing/lib.js`, `billing/dpa.js`), `modules/subscription.js`, `public/platform.html`, `public/platform/*`, `public/modules/sub_billing.js`, `tests/platform-billing.test.js`.
Bảng (platform.db): `subscriptions`, `bill_invoices`, `bill_payments`, `bill_requests`, `bill_reminders`, `bill_terminations`, `bill_config`, `platform_dpa_acceptances` (+ `support_grants`, `platform_audit` của lõi).

## Quy tắc
- Giá: năm = `plans.price_year` (mặc định 10 tháng). Mua thêm: khu vực 390.000/tháng, 10 tài khoản 190.000, 5 đối tác 90.000 (đề xuất, chỉnh ở Cấu hình). Nâng gói giữa kỳ = chênh lệch theo ngày còn lại; có phí thì áp khi hóa đơn được trả.
- Thuế: phí phần mềm KHÔNG CHỊU THUẾ GTGT (`platform.vat_software_status`); dòng `taxable` 8% đến `vat_reduction_end_date` (31/12/2026), sau đó 10%, theo ngày lập hóa đơn. Cần kế toán xác nhận.
- Trạng thái hằng ngày: quá hạn 1-15 ngày `grace`, 16-60 `restricted`, >60 `read_only`, nhưng chỉ chuyển `read_only` sau khi đã báo trước 30 ngày (bản ghi `bill_reminders.ref = 'readonly:<hạn>'`). Thanh toán kỳ mới -> `active`. Xuất dữ liệu luôn được phép.
- Chấm dứt: yêu cầu (cửa sổ >= 60, mặc định 90 ngày, phòng khám chuyển chỉ đọc) -> chủ `POST /api/sub/export` -> chủ `POST /api/sub/termination/confirm` -> hết cửa sổ mới xóa tệp CSDL và hủy khóa (`dek_wrapped = 'destroyed:...'`). Không xóa khi chưa xác nhận hoặc `subscriptions.retention_contract = 1`.
- DPA: nối vào lõi bằng `tenants.dpaAccepted(code)` (cũng `pctx.dpaAccepted`) hoặc `require('../platform/modules/billing').dpaAcceptedIn(platformDb, code)`.
- Hỗ trợ: tối đa `platform.support_access_max_hours` (8) giờ, chỉ cấu hình, ghi nhật ký hai phía.

## API chính (sysadmin)
`/api/platform/subscriptions[/:code[/quote|change|renew]]`, `/invoices[/:id[/pay|void]]`, `/tenants/:code/invoice`, `/billing/{config,requests,reminders,run,report,export,bank-notify}`, `/tenants/:code/{support,support/view,termination[/cancel|execute],dpa}`, `/dpa`, `/terminations`.
Chủ phòng khám: `/api/sub/{overview,invoices/:id,requests,support,dpa,dpa/accept,export,export/data,termination,termination/confirm}`.

## Hóa đơn dịch vụ SMS
- Lập theo tháng cho từng phòng khám từ cổng SMS dùng chung (`docs/modules/sms.md`): `sms.usage({ tenant, month }).billable_segments` (đoạn đã gửi / đã nhận, không tính mô phỏng và tin lỗi) x `sms_segment_price` (Cấu hình; mặc định 500 ₫/đoạn là đề xuất, **cần chủ phần mềm quyết định giá**).
- Một dòng `taxable` (thuế 8% đến `vat_reduction_end_date`, sau đó `vat_rate_after`, theo ngày lập), mô tả ví dụ "Dịch vụ SMS tháng 12/2026: 1.234 đoạn tin", `kind = 'sms'`, kỳ = cả tháng. Phòng khám thấy như hóa đơn khác ở trang thuê bao.
- Chỉ lập cho tháng đã kết thúc (giờ VN). Mỗi phòng khám + tháng đúng một lần (bảng `bill_sms_invoices`, khóa chính phòng khám + tháng; hủy hóa đơn không cho lập lại, cần lập tay bằng `/tenants/:code/invoice`). 0 đoạn, giá = 0, hoặc không có cổng SMS thì bỏ qua.
- API (sysadmin): `GET /api/platform/billing/sms?month=` xem trước (số đoạn, thành tiền, đã lập chưa); `POST /api/platform/billing/sms/invoice { month?, tenant? }` lập cho một phòng khám hoặc mọi phòng khám (mặc định tháng trước), có audit `sms_invoice_issue`.
- Tự động: tác vụ hằng ngày (`runDaily`) lập hóa đơn SMS của tháng trước cho mọi phòng khám chưa có (audit `sms_invoice_auto`). Giao diện: tab "Hóa đơn SMS" ở trang Thuê bao & hóa đơn.
- Hóa đơn cần thanh toán như hóa đơn khác; phí SMS không đổi gói / hạn thuê bao.

## Chưa làm / cần bên ngoài
VietQR, ngân hàng, email/SMS nhắc, hóa đơn điện tử: mock. Xuất dữ liệu mới có JSON (PDF/A, XML BHYT, tệp đính kèm nguyên bản cần module tương ứng). CSV trả qua JSON `{filename, csv}` vì router nền tảng chỉ trả JSON.
