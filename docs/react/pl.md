# Nhóm PL: cổng quản trị hệ thống /platform sang React

## Trang

| Khóa | Trạng thái | Ghi chú khác trang cũ |
|---|---|---|
| tenants (+ chi tiết `#tenant/<MÃ>`) | xong | Chi tiết ở `src/platform/tenant/` (Detail, Support, Termination). Hộp xác nhận/lý do dùng `confirmBox`/`promptBox` thay `confirm`/`prompt`. |
| billing | xong | 4 thẻ con (hóa đơn, yêu cầu, nhắc, cấu hình) dùng `Tabs`. Xuất CSV dùng `downloadUrl`. |
| plans | xong | |
| report | xong | 4 nút CSV dùng `downloadUrl` (API trả `{ filename, csv }`). |
| audit | xong | |
| account | xong | Đổi mật khẩu (`PasswordForm`) + bật 2FA (`TotpSetup`, `BackupCodes`). |

Khung: `web/platform.html`, `src/platform/{main,App,Layout}.jsx`, `ctx.js` (điều hướng `#<khóa>` / `#tenant/<MÃ>`). Đăng nhập 2 bước, đổi mật khẩu bắt buộc, bật 2FA bắt buộc dùng lại `shell/auth`. Giữ #side #nav #top #who #pagehead #main, `#nav button[data-k]`, mỗi trang bọc `<div data-page="<khóa>">`. Ghi chú pháp lý (thuế GTGT, hóa đơn điện tử, DPA, dữ liệu đặt tại Việt Nam) giữ nguyên.

## Kiểm tra

- `ui-check --build --entries platform --users none --platform`: 6 trang, 0 lỗi, 6 react. Báo cáo: `%KIROCREW_SCRATCH%\react-pl\check\report.json`.
- Kịch bản `scripts/ui-flows/pl.js`: 19 bước đạt (đăng nhập sai/đúng, danh sách, chi tiết PK002, đổi gói/trạng thái, báo giá, hóa đơn dịch vụ, khôi phục chủ, tạo PLT01 + chủ, hóa đơn/ghi thu/CSV, cấu hình, gói cước, báo cáo CSV, nhật ký, đổi mật khẩu, thoát, đăng nhập lại, điện thoại). 0 lỗi. Báo cáo: `...\react-pl\flow\report.json` và `...\react-pl\mobile\report.json` (có `--mobile`, 390 px). Cảnh báo "chú ý" còn lại là 401/400 cố ý (sai mật khẩu).

## Lỗi máy chủ phát hiện (không sửa, ngoài phạm vi)

- `POST /api/platform/invoices/:id/pay` trả 500 với hóa đơn dịch vụ (`kind=service`, cột `apply` NULL). Nguyên nhân: `platform/modules/billing.js` `applyPaid` dòng ~152, `parseJson(null, {})` trả `null` (JSON.parse(null) không ném lỗi) nên `a.plan_code` lỗi. Đề xuất: `const a = parseJson(inv.apply, {}) || {}`. Kịch bản thử ghi thu trên hóa đơn kỳ đầu để tránh lỗi này.
- Hóa đơn dịch vụ hiển thị kỳ "→" trống và loại thô `service` (chưa có nhãn trong `INVOICE_KIND`; giống trang cũ).

## Đề xuất cho `ui/` dùng chung

Không có.
