# Module m_ql: app Quản lý / chủ phòng khám trên điện thoại (/m, đợt 4)

Chỉ đọc, không có bảng riêng, không có menu. Gom dữ liệu của hr, pharmacy, finance, clinical, reception, admin cho màn hình điện thoại.
Mã: `modules/m_ql.js`, `modules/m_ql/{approvals,alerts,today,lib}.js`, nguồn tin đẩy `modules/push/sources/ql.js`,
màn hình `web/src/staff/screens/{ql_today,ql_approvals,ql_alerts,ql_approval}.jsx` (+ `web/src/staff/ql/`). Kiểm thử: `tests/m-ql.test.js`, kịch bản `scripts/ui-flows/mql.js`.

## Route (vai trò owner, admin, manager; quyền từng loại kiểm tra bên trong)

| Route | Nội dung |
|---|---|
| `GET /api/m/ql/today?branch_id=` | Lượt khám theo trạng thái (+ hôm qua), đang chờ, thời gian chờ TB/lâu nhất, lịch hẹn, doanh thu hôm nay + 7 ngày. `branches` chỉ có khi phạm vi có hơn 1 chi nhánh. Phạm vi `reports`. |
| `GET /api/m/ql/approvals[?type=]` | `{ items, types }`. Mỗi việc: `{ type, type_label, icon, id, title, sub, at, amount, by_name, details, blocked, desktop, decide }`. |
| `GET /api/m/ql/approvals/count` | `{ count, by_type }` |
| `GET /api/m/ql/alerts` | `{ items, high }`. Mỗi cảnh báo: `{ key, kind, severity, title, sub, at, count?, hint?, app?, desktop? }` |

`decide` = `{ method, url, reject_url, approve_body, reject_body, reason_required, reason_used, reason_field, approve_label, reject_label, approve_note_required }`.
App gọi thẳng `url` (duyệt) hoặc `reject_url` (từ chối) của route gốc, thêm `body[reason_field] = lý do`. Module này không duyệt hộ nên quyền, phạm vi khu vực và nhật ký (`q.audit` của route gốc) giữ nguyên.
`reject_url = null`: route gốc không có từ chối (kiểm kê, hủy thuốc). `blocked`: lý do route gốc sẽ chặn duyệt (thiếu đồng ý tăng ca, thuốc kiểm soát cần dược sĩ có chứng chỉ, hoàn tiền dịch vụ đã làm cần `finance.refund_done`); app khóa nút Duyệt.

## Loại việc chờ duyệt

| type | Route gốc | Quyền | Phạm vi |
|---|---|---|---|
| hr_leave, hr_overtime, hr_profile, hr_swap, hr_device | `/api/hr/{leaves,overtime,profile-changes,shift-swaps,trusted-devices}/:id/decide` | hr hoặc manager | `staff` theo chi nhánh nhân viên |
| hr_adjustment, hr_advance | `/api/hr/{adjustments,advances}/:id/decide` | `perm:hr.adjust.approve` | `staff`; bỏ khoản do mình lập hoặc của chính mình; bỏ kỳ lương đã khóa |
| ph_adjust, ph_return | `/api/ph/adjustments/requests/:id/{approve,reject}`, `/api/ph/supplier-returns/:id/{approve,reject}` | manager | chi nhánh mình hoặc phạm vi `pharmacy` |
| ph_stocktake, ph_destruction | `/api/ph/stocktakes/:id/approve`, `/api/ph/destructions/:id/approve` | manager | như trên; kiểm kê chỉ khi đã đếm đủ |
| ph_po | `/api/ph/po/:id/approve`; thay "từ chối" bằng `/cancel` (cần lý do) | `perm:pharmacy.po_approve` | như trên |
| ph_b2b | `/api/ph/b2b/orders/:id/{approve,reject}` | `perm:pharmacy.b2b_approve` + tính năng `partner_sales` | như trên |
| fin_approval, fin_refund | `/api/finance/approvals/:id/...`, `/api/finance/refunds/:id/...` | manager | hoàn tiền theo `finance/lib.opHas` |
| bg_review | `/api/clinical/break-glass/:id/review` (duyệt = `justified`, từ chối = `violation`, cả hai cần nhận xét) | manager | chi nhánh người truy cập hoặc bệnh nhân = chi nhánh của mình |

Việc do chính người dùng lập hoặc của chính họ bị bỏ (route gốc cấm tự duyệt). Bảng chưa có thì bỏ qua loại đó. Chủ phòng khám (roles owner, admin, không có manager) không thấy loại cần vai trò manager, đúng như bản máy tính.

## Cảnh báo

`critical_unacked` (manager; nguy kịch chưa ai xác nhận quá 30 phút; chỉ nêu bác sĩ và thời gian chờ, không có tên bệnh nhân/kết quả; phạm vi `records`), `low_stock`, `near_expiry`, `expired` (kho chi nhánh mình; pharmacist, manager, accountant), `license` (chứng chỉ hết hạn ≤ 30 ngày; hr, manager, accountant; phạm vi `staff`), `admin` (admin, gồm chủ), `kiosk` (manager; phạm vi `patients`), `break_glass` (gom số lượt chờ xem lại, mở tab Chờ duyệt), `maintenance` (lịch bảo trì quá hạn hoặc bắt đầu trong 24 giờ).

## Tin đẩy (`modules/push/sources/ql.js`)

`ql_approvals_<loại>` (mỗi loại một nguồn, cùng kind `ql_approvals`, `quiet` 1800, người nhận vai trò manager theo chi nhánh, `except` = người lập) và `ql_critical_unacked` (khẩn, 30 phút). Tin trung tính: "Có việc chờ duyệt", "Có cảnh báo cần xử lý"; `ref` `#ql_approvals` / `#ql_alerts`. Không có nguồn cho kiểm kê và cảnh báo theo ngày (không có id tăng dần).

## Giao diện

`ql_today` (làm mới 60 giây, chọn chi nhánh khi có nhiều), `ql_approvals` (nhóm theo loại, lọc, làm mới 30 giây), `ql_approval` (chi tiết, hỏi lại trước khi duyệt, ô lý do khi từ chối, "Cần có mạng" khi mất mạng, nút "Mở bản đầy đủ"), `ql_alerts`. Duyệt/từ chối không xếp hàng khi mất mạng.
