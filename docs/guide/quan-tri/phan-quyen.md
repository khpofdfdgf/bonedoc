---
title: Xem phân quyền và cấp quyền hạn riêng
description: Tra bảng route theo vai trò, xuất CSV và cấp thêm hoặc thu hồi quyền hạn riêng cho một tài khoản.
roles: [admin, manager]
menus: [adm_permissions]
order: 30
---
Menu **Phân quyền** cho biết vai trò nào gọi được route nào. Đây là trang chỉ xem.

## Các bước
1. Mở menu **Phân quyền**.
2. Ở thẻ **Route x vai trò**, gõ vào ô **Lọc (đường dẫn, phương thức, vai trò)**, ví dụ `/api/pharmacy` hoặc `doctor`.
3. Đọc bảng: ô `[x]` là vai trò được gọi route. Route có nhãn **công khai** mở cho mọi người.
4. Bấm **Xuất CSV** để lưu bảng, ví dụ khi kiểm toán nội bộ.

## Cấp quyền hạn riêng cho một người
Quản trị làm ở menu **Người dùng**:
1. Bấm **Quyền hạn riêng** ở dòng tài khoản.
2. Ở mỗi quyền, cột **Theo vai trò** cho biết người đó đã có hay chưa. Cột **Thiết lập riêng** chọn **Theo vai trò**, **Cấp thêm** hoặc **Thu hồi**.
3. Nhập **Hết hạn** và **Ghi chú** nếu cần, rồi bấm **Lưu quyền hạn**.

## Lưu ý
- Quản trị không tự đổi quyền của chính mình. Mọi thay đổi được ghi nhật ký.
- Đặt ngày **Hết hạn** cho quyền cấp thêm tạm thời để khỏi quên thu hồi.
- Xem thêm [Tài khoản người dùng](/huong-dan/quan-tri/tai-khoan-nguoi-dung).
