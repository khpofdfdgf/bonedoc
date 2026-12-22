---
title: Đăng tin và ưu đãi lên trang web phòng khám
description: Thêm tin và ưu đãi viết bằng Markdown, ảnh, ngày, đường dẫn riêng. Khối tin cần số và ngày giấy xác nhận nội dung quảng cáo mới xuất bản được.
roles: [owner, admin, manager]
menus: [site_editor]
order: 30
---
Khối **Tin và ưu đãi** cho phép phòng khám đăng thông báo, ưu đãi. Mỗi tin có trang riêng `/pk/<mã>/tin/<đường dẫn>` và có trong danh sách `/pk/<mã>/tin`.

## Các bước
1. Mở menu **Trang web phòng khám**, chọn thẻ **Tin và ưu đãi**.
2. Chọn **Hiện khối tin và ưu đãi trên trang web**.
3. Nhập **Số giấy xác nhận nội dung quảng cáo** và **Ngày giấy xác nhận** (không được ở tương lai). Thiếu hai ô này thì không xuất bản được khi có tin.
4. Bấm **Thêm tin**, nhập **Tiêu đề**, **Ngày**, nội dung và chọn ảnh của tin (không bắt buộc, ảnh lấy từ thẻ **Ảnh**).
5. Sửa **Đường dẫn (slug)** nếu muốn, bấm **Lưu nháp** rồi **Xuất bản**.

## Viết nội dung bằng Markdown
| Muốn có | Gõ |
|---|---|
| Tiêu đề nhỏ | `## Tiêu đề` |
| Chữ đậm | `**đậm**` |
| Danh sách | `- mục một` (mỗi mục một dòng) |
| Liên kết | `[chữ hiện](https://địa-chỉ)` |

Nội dung tối đa 5000 ký tự. Phần mềm không nhận mã HTML và không chèn ảnh trong nội dung: ảnh của tin chọn ở ô riêng.

> **Lưu ý:** không đăng hình ảnh hay lời cảm ơn của người bệnh. Bản nháp chưa xuất bản không hiện công khai. Số giấy xác nhận được in ở cuối mỗi tin.