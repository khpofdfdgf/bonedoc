---
title: Soạn và xuất bản trang web của phòng khám
description: Soạn trang web công khai của phòng khám, xem trước, xuất bản và gỡ. Trang có địa chỉ /pk/ kèm mã phòng khám.
roles: [owner, admin, manager]
menus: [site_editor]
order: 10
---
Mỗi phòng khám có một trang web công khai tại `/pk/<mã phòng khám>`. Bài này hướng dẫn soạn nháp, xem trước và xuất bản. Chỉ chủ phòng khám, hoặc người quản trị / quản lý có quyền ở mọi khu vực, được soạn trang của phòng khám có nhiều khu vực.

## Các bước
1. Mở menu **Trang web phòng khám** (nhóm Quản trị).
2. Ở thẻ **Thông tin**, nhập tên hiển thị (bắt buộc), câu giới thiệu ngắn và phần giới thiệu.
3. Ở thẻ **Chi nhánh và giờ**, chọn chi nhánh nào hiện và nhập giờ làm việc.
4. Ở thẻ **Dịch vụ và giá**, chọn nhóm hoặc dịch vụ không muốn hiện. Giá luôn lấy từ bảng giá đang dùng.
5. Ở thẻ **Người hành nghề**, bật người sẽ hiện trên trang. Chỉ hiện họ tên, chức danh, chuyên khoa, số giấy phép hành nghề và lịch làm việc.
6. Ở thẻ **Ảnh**, tải logo, ảnh bìa và ảnh khác (PNG, JPEG hoặc WebP, tối đa 1 MB mỗi ảnh).
7. Bấm **Lưu nháp**, mở thẻ **Xem trước** để kiểm tra.
8. Bấm **Xuất bản**. Từ lúc này mọi người xem được trang.

Muốn đưa trang về trạng thái "chưa có trang web", bấm **Gỡ xuất bản**.

## Trang riêng cho từng dịch vụ, người hành nghề và tin
Sau khi xuất bản, phòng khám có thêm các trang con:

| Trang | Địa chỉ |
|---|---|
| Danh sách dịch vụ | `/pk/<mã>/dich-vu` |
| Một dịch vụ | `/pk/<mã>/dich-vu/<đường dẫn>` |
| Một người hành nghề | `/pk/<mã>/bac-si/<đường dẫn>` |
| Danh sách tin và ưu đãi | `/pk/<mã>/tin` |
| Một tin | `/pk/<mã>/tin/<đường dẫn>` |

Đường dẫn do phần mềm tự sinh từ tên (bỏ dấu, nối bằng gạch ngang) và sửa được. Xem [đường dẫn và tìm kiếm](/huong-dan/trang-web/duong-dan-va-tim-kiem).

> **Lưu ý:** ảnh của người hành nghề chỉ hiện khi bạn đã đánh dấu người đó đồng ý cho đăng ảnh. Trang không bao giờ hiện số điện thoại hay email cá nhân của nhân viên.