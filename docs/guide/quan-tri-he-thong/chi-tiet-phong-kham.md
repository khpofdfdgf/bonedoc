---
title: Chi tiết một phòng khám: gói, chủ, hỗ trợ, chấm dứt hợp đồng
description: Đổi gói và trạng thái, mua thêm, khôi phục tài khoản chủ, xem cấu hình khi chủ cấp quyền hỗ trợ, lập hóa đơn dịch vụ và chấm dứt hợp đồng.
roles: [sysadmin]
apps: [platform]
order: 15
---
Trang này mở từ nút **Chi tiết** ở mục **Phòng khám**. Địa chỉ dạng `/platform#tenant/PK001`. Nút quay lại là **Danh sách phòng khám**.

## Gói, trạng thái, mua thêm
1. Ở khối **Gói, trạng thái, mua thêm** chọn gói, chu kỳ (**Theo tháng** hoặc **Theo năm (giảm 2 tháng)**), **Mua thêm khu vực**, **Mua thêm tài khoản nhân viên**, **Mua thêm tài khoản đối tác**.
2. Điền liên hệ (**Mã số thuế**, **Điện thoại**, **Địa chỉ**, **Ghi chú**) rồi **Lưu thuê bao**.
3. Đổi gói giữa kỳ: chọn **Gói mới**, bấm **Xem báo giá** (tính theo ngày còn lại), rồi **Lập hóa đơn (đổi gói/mua thêm)**. Thay đổi áp dụng khi hóa đơn được thanh toán.
4. **Lập hóa đơn gia hạn kỳ kế** để lập hóa đơn kỳ sau.

Trạng thái do tác vụ hằng ngày tự chuyển theo hạn thanh toán. Chỉ đặt tay khi cần (tạm khóa, chấm dứt).

## Hóa đơn dịch vụ
Mục **Lập hóa đơn dịch vụ** dành cho dịch vụ chịu thuế (SMS, thanh toán, lưu trữ riêng, đào tạo): nhập **Nội dung** và **Số tiền (₫, chưa thuế)**. Thuế GTGT tính theo ngày lập hóa đơn; cần kế toán xác nhận thuế suất. Phí thuê bao phần mềm không chịu thuế GTGT.

## Chủ phòng khám
- **Khôi phục chủ (quên mật khẩu / mất 2FA)**: nhập **Cách đã xác minh chủ phòng khám (bắt buộc)** (ví dụ gọi số đăng ký, đối chiếu CCCD), bấm **Cấp mật khẩu tạm, tắt 2FA**. Mọi phiên của chủ bị đăng xuất. Mật khẩu tạm hiện một lần.
- **Chuyển chủ sang nhân viên đang có**: nhập **Tên đăng nhập của chủ mới** và **Lý do và căn cứ (bắt buộc)**, bấm **Chuyển chủ**. Chủ cũ mất quyền ngay.

## Truy cập hỗ trợ
Admin hệ thống chỉ xem được cấu hình (không có bệnh án, mật khẩu, 2FA) khi chủ phòng khám cấp quyền còn hạn. Khối **Truy cập hỗ trợ** cho thấy **Cấp lúc**, **Hết hạn**, **Lý do**, **Còn hạn** hoặc **Đã thu hồi**. Khi còn hạn, bấm **Xem cấu hình phòng khám** để xem cấu hình, tài khoản (không gồm mật khẩu, 2FA) và nhật ký thao tác (không gồm nội dung). Mỗi lần xem được ghi nhật ký ở cả hai phía.

## Thỏa thuận xử lý dữ liệu (DPA)
Khối này cho biết **Đã chấp nhận** hay **Chưa chấp nhận**, phiên bản và người chấp nhận. Chưa chấp nhận thì chưa nên nhập dữ liệu người bệnh.

## Chấm dứt hợp đồng và bàn giao dữ liệu
1. Nhập **Lý do chấm dứt** và **Cửa sổ xuất dữ liệu (ngày, tối thiểu 60)**, bấm **Bắt đầu chấm dứt**.
2. Phòng khám chuyển sang chỉ đọc. Chủ xuất dữ liệu rồi xác nhận đã nhận.
3. Hết cửa sổ xuất và chủ đã xác nhận, bấm **Xóa dữ liệu và hủy khóa** (**Xóa vĩnh viễn**). Chọn **Hủy chấm dứt** nếu đổi ý trước đó.

## Lưu ý
- **Xóa vĩnh viễn và hủy khóa mã hóa không hoàn tác.** Chỉ làm khi chủ đã xác nhận nhận dữ liệu. Có hợp đồng lưu trữ riêng thì dữ liệu không bị xóa.
- Chuyển chủ và khôi phục chủ phải có căn cứ xác minh thật; mọi thao tác ghi vào [Nhật ký nền tảng](/huong-dan/quan-tri-he-thong/nhat-ky-nen-tang).
