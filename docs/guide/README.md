# Bài hướng dẫn sử dụng

Mỗi bài là một tệp Markdown `docs/guide/<nhóm>/<bài>.md`, hiện ở `/huong-dan/<nhóm>/<bài>` (trang công khai, máy tìm kiếm đọc được). Máy chủ đọc lại thư mục khi có tệp đổi (kiểm tối đa 5 giây một lần), không cần khởi động lại.

Mã nguồn: `platform/modules/guide.js`, `platform/modules/guide/lib.js`. Mô tả API: `docs/modules/guide.md`.

## Định dạng

```
---
title: Đăng ký khám cho người bệnh          # bắt buộc, tối đa 70 ký tự
description: Tạo lượt khám mới ...          # bắt buộc, tối đa 160 ký tự (mô tả cho máy tìm kiếm)
roles: [receptionist, manager]              # vai trò dùng bài này
menus: [register]                           # mã menu phần mềm nhân viên mà nút "?" mở bài này
apps: [m:tt]                                # app mà nút "?" mở bài này: m:<mã app /m>, patient, platform
order: 10                                   # thứ tự trong nhóm (nhỏ trước)
---
Đoạn mở đầu một hai câu: bài này giúp làm gì.

## Các bước
1. Mở menu **Đăng ký khám**.
```

- Tên nhóm và tên tệp: chữ thường không dấu, số, gạch nối. Tên nhóm `img` không dùng được (dành cho ảnh).
- Bài thiếu hay sai `title`, `description` (hoặc quá dài), `order` không phải số, thiếu front matter: **bị bỏ qua** và máy chủ ghi một dòng cảnh báo "[hướng dẫn] bỏ bài ...". Mã vai trò, menu hoặc app sai dạng chỉ bị bỏ khỏi danh sách (bài vẫn hiện).
- `roles`: mã trong `core/app.js` ROLES (`owner`, `admin`, `manager`, `doctor`, `nurse`, `technician`, `receptionist`, `pharmacist`, `cashier`, `accountant`, `hr`, `shipper`, `partner`) và `patient`, `sysadmin`, `operator`.
- `menus`: mã menu trong `docs/phan-quyen.md`. Nút "?" ở thanh trên phần mềm nhân viên mở bài có `menus` chứa menu đang xem.
- `apps`: nút "?" ở app `/m` dùng `m:<mã app>` (mã trong `web/src/staff/apps.js`, ví dụ `m:tt`, `m:bs`); app người bệnh dùng `patient`; cổng `/platform` dùng `platform`.
- Nhiều bài cùng khớp: lấy bài của nhóm đứng trước, rồi `order` nhỏ hơn. Không bài nào khớp: nút mở trang chủ hướng dẫn.

## Viết nội dung

Dùng đúng phần Markdown mà `core/md.js` hiểu: `##` và `###` (mục lục tự dựng từ đây), đoạn, **đậm**, *nghiêng*, `mã`, danh sách `-` và `1.`, trích dẫn `>`, bảng `|`, liên kết `[chữ](/huong-dan/nhom/bai)` hoặc `https://...`, ảnh. **Không dùng HTML thô** (bị thoát thành chữ). Dòng `#` ở đầu nội dung bị hạ thành `##` vì trang đã có tiêu đề.

Viết đúng nhãn nút và tên menu trên giao diện thật. Đọc mã trang trước khi viết.

## Thêm ảnh

1. Chụp ảnh (nên từ kịch bản giao diện, `scripts/ui-check.js`), thu nhỏ để **tệp không quá 150 KB**. Định dạng PNG, JPEG hoặc WebP.
2. Đặt vào `docs/guide/img/`. Tên chỉ gồm chữ thường không dấu, số, `.`, `_`, `-` (ví dụ `dang-nhap-1.png`).
3. Trong bài: `![Màn hình đăng nhập](/huong-dan/img/dang-nhap-1.png)`. Mô tả ảnh là chữ thay thế cho người dùng đọc màn hình.

Máy chủ kiểm chữ ký tệp (đuôi `.png` phải đúng là PNG...), từ chối tệp quá cỡ, tên lạ, liên kết tượng trưng. Mỗi bài chỉ hiện tối đa 2 ảnh; ảnh thứ ba trở đi chỉ còn chữ mô tả. Ảnh không hợp lệ cũng chỉ còn chữ mô tả.

## Danh sách nhóm (thứ tự hiển thị)

| Mã nhóm | Tên hiển thị | Ai viết |
|---|---|---|
| `bat-dau` | Bắt đầu | HD |
| `tiep-don` | Tiếp đón | 9b |
| `kham-benh` | Khám bệnh | 9b |
| `can-lam-sang` | Cận lâm sàng | 9b, CT |
| `nha-thuoc` | Nhà thuốc | 9b |
| `giao-thuoc` | Giao thuốc | GH |
| `tai-chinh` | Tài chính | 9b |
| `nhan-su` | Nhân sự | HR |
| `cham-soc-khach-hang` | Chăm sóc khách hàng | 9b |
| `quan-tri` | Quản trị phòng khám | CH, QL |
| `trang-web` | Trang web phòng khám | PK |
| `app-dien-thoai` | App điện thoại cho nhân viên | 9b |
| `doi-tac` | Đối tác | 9b, CT |
| `app-nguoi-benh` | App người bệnh | HD |
| `quan-tri-he-thong` | Quản trị hệ thống | PM |
| `van-hanh` | Vận hành và cài đặt | CH |

Nhóm khác có tên hợp lệ vẫn hiện, xếp cuối, tên hiển thị lấy từ mã nhóm. Muốn đặt tên đẹp, thêm vào `GROUPS` trong `platform/modules/guide/lib.js`.
