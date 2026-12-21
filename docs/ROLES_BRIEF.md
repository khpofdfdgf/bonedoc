# Brief: phân quyền rõ theo vai trò

Đọc `docs/DEV_BRIEF.md` trước (quy tắc chung, chỉ sửa tệp module của mình).

## Thay đổi ở core (đã làm)
- `core/app.js`: **admin KHÔNG còn quyền ngoại lệ.** Route chỉ cho vai trò được liệt kê. Menu cũng vậy. `App.hasRole('x')` ở giao diện chỉ đúng khi user có vai trò x.
- Vai trò mới `technician` (Kỹ thuật viên). Tên hiển thị `receptionist` = "Tiếp tân".
- `ROLE_SCOPE` trong `core/app.js` mô tả phạm vi từng vai trò. **Đây là chuẩn để bạn rà khai báo vai trò.**
- `GET /api/permissions` (admin, manager): ma trận route/menu → vai trò, sinh từ code.

## Nguyên tắc
- admin = quản trị hệ thống: tài khoản, vai trò, chi nhánh, cấu hình, nhật ký, sao lưu, yêu cầu dữ liệu cá nhân. Admin KHÔNG xem bệnh án, KHÔNG kê đơn, KHÔNG thu tiền, KHÔNG phát thuốc, KHÔNG xem lương chi tiết. Bỏ 'admin' khỏi route/menu chuyên môn trong module của bạn. Bỏ mọi kiểm tra `roles.includes('admin')` / `isAdmin` dùng để vượt quyền trong handler.
- doctor: khám, bệnh án, kê đơn, chỉ định, kết luận. nurse: sinh hiệu, hỗ trợ.
- technician: danh sách chỉ định CLS (xét nghiệm, chẩn đoán hình ảnh: `services.category IN ('lab','imaging')`), nhận mẫu, nhập/trả kết quả. Chỉ thấy: mã BN, họ tên, năm sinh, giới, chỉ định, ghi chú chỉ định, chẩn đoán sơ bộ nếu bác sĩ ghi trong chỉ định. KHÔNG xem bệnh sử, đơn thuốc, bệnh án đầy đủ, CCCD, BHYT.
- receptionist (Tiếp tân): hành chính, đăng ký, lịch hẹn, tái khám, hàng chờ. KHÔNG xem chẩn đoán, dị ứng chi tiết, bệnh sử, đơn thuốc.
- manager: báo cáo, duyệt, nhật ký. Không tự động có quyền lâm sàng.
- Tách nhiệm vụ: người lập ≠ người duyệt (giữ nguyên các quy tắc đã có).

## Kiểm thử
- Test không được dựa vào việc admin vượt quyền. Dùng `t.login('<vai trò>')` đúng vai trò. `t.admin` chỉ dùng cho việc quản trị (tạo user, gán vai trò, cấp `practice_license_no` qua `PUT /api/users/:id`).
- Thêm ít nhất 1 test: admin bị 403 ở một route chuyên môn của module bạn.
- Chạy: `cd U:\baichientruong; node --test --no-warnings tests/<module>.test.js tests/e2e.test.js tests/integration.test.js tests/core.test.js`. Các agent khác sửa module khác song song; nếu e2e hỏng ở phần module khác, chờ vài phút chạy lại. Nếu hỏng ở phần của bạn, sửa phần đó trong `tests/e2e.test.js`.

## Báo cáo
Danh sách route/menu đã đổi vai trò (trước → sau), test pass/fail.
