---
title: Hồ sơ nhân viên: thêm, nhập CSV, chứng chỉ và CCCD
description: Nhân sự thêm nhân viên, nhập danh sách từ CSV, theo dõi chứng chỉ hành nghề sắp hết hạn, người phụ thuộc, tệp đính kèm và xem CCCD đầy đủ có ghi lý do.
roles: [manager, accountant, hr]
menus: [hr_employees]
order: 20
---
Menu **Nhân sự** lưu hồ sơ của mọi nhân viên. Quản lý và nhân sự được thêm, sửa. Kế toán chỉ xem.

## Các bước
1. Mở menu **Nhân sự**. Đầu trang có ba ô: **Nhân viên**, **Đang làm**, **Chứng chỉ sắp hết hạn (90 ngày)**.
2. Gõ vào ô tìm kiếm để lọc theo tên, mã, SĐT hoặc chức danh.
3. Bấm **Thêm nhân viên**. Điền **Họ tên**, **Ngày sinh**, **CCCD (9-12 số)**, **Ngày vào làm**, **Chức danh** (bắt buộc), các ô còn lại như **Phòng ban**, **Mã số thuế**, **SĐT**, **Số tài khoản**, **Ngân hàng**, **ID tài khoản đăng nhập** là tùy chọn. Ô **Cư trú thuế** chọn **Cá nhân cư trú** hoặc **Không cư trú (thuế 20%)**. Bấm **Lưu**.
4. Để thêm nhiều người, bấm **Nhập CSV**. Bấm **Tải tệp mẫu**, điền theo cột Họ tên, Ngày sinh (YYYY-MM-DD), CCCD, Ngày vào làm, Chức danh, Phòng ban, Mã số thuế, SĐT. Lưu dạng "CSV UTF-8", tối đa 2000 dòng. Chọn tệp rồi bấm **Nhập**. Kết quả hiện số **Thành công** và **Lỗi**. Nếu có lỗi, bấm **Tải tệp lỗi** để sửa và nhập lại.
5. Bấm **Hồ sơ** ở cuối dòng để mở chi tiết, gồm:
   - **Chứng chỉ hành nghề**: nhập **Loại**, **Số**, **Ngày hết hạn**, bấm **Thêm chứng chỉ**. Trạng thái hiện **Còn hiệu lực**, **Hết hạn** hoặc **Thu hồi**.
   - **Người phụ thuộc (giảm trừ thuế)**: nhập **Họ tên**, **Quan hệ**, **Từ tháng** (YYYY-MM) và MST hoặc CCCD của người đó, bấm **Thêm**. Cần có MST hoặc CCCD thì mới được giảm trừ.
   - **Tệp đính kèm**: chọn loại (**Scan CCCD**, **Bằng cấp**, **Sơ yếu lý lịch**, **Khám sức khỏe**, **Khác**) rồi chọn tệp, tối đa 1,3 MB.
   - **Điều chuyển** và **Lịch sử chỉnh sửa hồ sơ** hiển thị để đối chiếu.
6. Bấm **Xuất CSV** để tải danh sách, hoặc **Chứng chỉ sắp hết hạn** để tải danh sách chứng chỉ hết hạn trong 90 ngày. Thẻ **Chứng chỉ hành nghề sắp hết hạn** cũng hiện ngay trên trang, nhãn đỏ khi còn từ 30 ngày trở xuống hoặc đã hết hạn.

## Xem CCCD đầy đủ
1. Trong bảng, cột **CCCD** chỉ hiện số đã che. Bấm biểu tượng mắt (**Xem CCCD đầy đủ**).
2. Nhập lý do, tối thiểu 5 ký tự, rồi xác nhận. Số đầy đủ hiện ra trên dòng đó.

## Lưu ý
- CCCD được mã hóa khi lưu. Mọi lần xem đầy đủ đều ghi vào nhật ký kèm lý do. Chỉ xem khi thật sự cần.
- CCCD, mã số thuế, số tài khoản và tệp khám sức khỏe là dữ liệu cá nhân nhạy cảm. Không gửi qua tin nhắn hay in ra khi không cần.
- Ngoài các trường tùy chọn, hồ sơ cần **Họ tên**, **Ngày sinh**, **CCCD**, **Ngày vào làm**, **Chức danh**. Thiếu một trong các ô này, hệ thống không lưu.
- Gán phòng ban và chức danh theo danh mục ở [Tổ chức và phòng ban](/huong-dan/nhan-su/to-chuc-phong-ban). Sau khi có hồ sơ, tạo hợp đồng ở [Hợp đồng lao động](/huong-dan/nhan-su/hop-dong-lao-dong).
- Nhân viên tự cập nhật điện thoại, email, địa chỉ ở [Cổng nhân viên](/huong-dan/nhan-su/cong-nhan-vien). Số tài khoản và mã số thuế đổi qua cổng này cần nhân sự duyệt.
