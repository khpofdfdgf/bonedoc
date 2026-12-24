---
title: Gói cước: tạo gói mới, giá, giới hạn và tính năng
description: Tạo gói mới, chỉnh tên, giá tháng, giá năm, số khu vực, tài khoản nhân viên và đối tác tối đa, bật tính năng và ngừng bán một gói.
roles: [sysadmin]
apps: [platform]
order: 30
---
Mục **Gói cước** liệt kê các gói bán cho phòng khám. Mỗi gói là một thẻ có thể sửa. Thẻ **Thêm gói cước** ở đầu trang tạo gói mới.

## Thêm gói mới
1. Ở thẻ **Thêm gói cước**, nhập **Mã gói**: chữ thường không dấu, số, `-` hoặc `_`, ví dụ `vang`. Mã không đổi được sau khi tạo.
2. Nhập **Tên gói**, **Giá / tháng**, **Giá / năm**. Gói miễn phí thì gõ `0`, không để trống.
3. Nhập các giới hạn (để trống là không giới hạn) và tick tính năng.
4. Bấm **Tạo gói**. App báo "Đã tạo gói ...", gói mới hiện cuối danh sách và chọn được khi tạo hay đổi gói cho phòng khám.

Gói không xóa được vì phòng khám và hóa đơn cũ còn dùng mã gói. Không bán nữa thì bỏ tick **Đang bán**.

## Sửa một gói
1. Mở **Gói cước**, chọn thẻ của gói cần sửa.
2. Sửa **Tên gói**, **Giá / tháng**, **Giá / năm (mặc định 10 tháng)**.
3. Nhập **Số khu vực tối đa**, **Số tài khoản nhân viên tối đa**, **Số tài khoản đối tác tối đa**. Để trống là không giới hạn.
4. Ở **Tính năng của gói**, tick các tính năng gói được dùng. Tính năng ghi **(bắt buộc)** có ở mọi gói.
5. Bỏ tick **Đang bán** để **Ngừng bán** gói. Bấm **Lưu gói**, app báo "Đã lưu gói".

## Lưu ý
- Giá tính theo ₫. Thay đổi giá chỉ áp dụng cho hóa đơn lập sau, hóa đơn đã lập không đổi.
- Số tài khoản, khu vực, đối tác đang dùng so với giới hạn hiện ở [Phòng khám](/huong-dan/quan-tri-he-thong/phong-kham).
