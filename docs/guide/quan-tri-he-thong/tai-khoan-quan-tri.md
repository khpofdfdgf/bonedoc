---
title: Tài khoản quản trị: thêm tài khoản quản lý cho cổng /platform
description: Tài khoản toàn quyền thêm tài khoản quản lý, đổi vai trò, khóa, mở khóa và đặt lại mật khẩu cho người cùng quản trị cổng /platform.
roles: [sysadmin]
apps: [platform]
order: 75
---
Mục **Tài khoản quản trị** cho nhiều người cùng làm việc ở cổng `/platform`, mỗi người một tài khoản. Chỉ tài khoản **Toàn quyền** thấy mục này. Tài khoản `sysadmin` có sẵn là **Toàn quyền**.

## Hai vai trò
| Vai trò | Làm được |
|---|---|
| **Quản lý** | Phòng khám, thuê bao và hóa đơn, gói cước, dùng thử, bài viết, báo cáo, nhật ký. Xem được cấu hình gửi tin nhưng không đổi được. |
| **Toàn quyền** | Mọi việc của Quản lý, thêm: tài khoản quản trị, mã khôi phục khóa, đổi cấu hình gửi Zalo / SMS / email. |

## Thêm tài khoản
1. Mở **Tài khoản quản trị**.
2. Ở **Thêm tài khoản quản trị**, nhập **Tên đăng nhập** (3-50 ký tự không dấu), **Họ tên**, **Email** nếu có, chọn **Vai trò**.
3. Nhập **Mật khẩu của bạn** để xác nhận, bấm **Tạo tài khoản**.
4. Thẻ **Mật khẩu tạm** hiện tên đăng nhập và mật khẩu tạm. Mật khẩu chỉ hiện một lần: gửi riêng cho người đó, rồi bấm **Đã ghi lại**.
5. Người đó đăng nhập `/platform` bằng mật khẩu tạm, bị buộc đổi mật khẩu (và bật xác thực 2 lớp nếu máy chủ bắt buộc) trước khi làm việc.

## Đổi vai trò, khóa, đặt lại mật khẩu
Ở dòng của tài khoản, bấm một nút rồi nhập mật khẩu của bạn để xác nhận:
- **Đổi thành Toàn quyền** / **Đổi thành Quản lý**: có hiệu lực ngay ở lần bấm tiếp theo của người đó.
- **Khóa**: người đó bị đăng xuất ngay và không đăng nhập được. **Mở khóa** để dùng lại.
- **Đặt lại mật khẩu**: tạo mật khẩu tạm mới, tắt xác thực 2 lớp và đăng xuất mọi phiên. Dùng khi người đó quên mật khẩu hoặc mất điện thoại.

## Lưu ý
- Bạn không tự khóa, tự đổi vai trò hay tự đặt lại tài khoản của mình. Luôn phải còn ít nhất một tài khoản **Toàn quyền** đang dùng.
- Mỗi người một tài khoản, không dùng chung. Người nghỉ việc thì **Khóa** ngay.
- Mọi lần thêm, sửa, khóa, đặt lại đều ghi vào [Nhật ký nền tảng](/huong-dan/quan-tri-he-thong/nhat-ky-nen-tang) (không ghi mật khẩu).
- Đổi mật khẩu và bật 2FA của chính mình ở [Tài khoản và 2FA](/huong-dan/quan-tri-he-thong/tai-khoan-va-2fa).
