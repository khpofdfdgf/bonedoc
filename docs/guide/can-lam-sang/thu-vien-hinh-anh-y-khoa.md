---
title: Thư viện Hình ảnh y khoa
description: Tìm bệnh nhân, tạo study, tải ảnh JPG/PNG/DICOM và xem lại theo loạt trong thư viện ảnh nội bộ của phòng khám.
roles: [owner, manager, doctor, nurse, technician]
menus: [img_library]
order: 35
---
Menu **Hình ảnh y khoa** lưu ảnh chụp của phòng khám theo từng bệnh nhân, không cần tạo ca gửi đối tác. Ảnh được mã hóa khi lưu và mọi lượt xem, tải, xóa đều ghi nhật ký.

## Ai dùng được

Chủ phòng khám, quản lý, bác sĩ, điều dưỡng và kỹ thuật viên được tìm bệnh nhân, tạo study, tải ảnh, xem và tải xuống. Chỉ chủ phòng khám và quản lý được xóa mềm. Quản trị viên (`admin`) không mặc nhiên có quyền với ảnh lâm sàng; cần được gán thêm một vai trò trong danh sách trên.

## Các bước

1. Mở menu **Hình ảnh y khoa**.
2. Ở thẻ **Bệnh nhân**, gõ tên hoặc mã rồi chọn đúng người. Kiểm tra ngày sinh trước khi tạo study.
3. Ở thẻ **Study của …**, chọn **Loại chụp**, nhập **Vị trí**, **Ngày chụp** và ghi chú ngắn nếu cần, rồi bấm **Tạo study**.
4. Trong thẻ **Tải ảnh lên**, chọn một hoặc nhiều tệp, hoặc cả thư mục. Chỉ nhận `.dcm`, `.jpg`, `.jpeg`, `.png`; tối đa 100 MB mỗi tệp và 512 MB mỗi study. Giữ màn hình mở đến khi mọi tệp báo xong.
5. Mở study để xem danh sách tệp. Bấm **Mở trình xem** để xem theo loạt: cuộn ảnh, zoom, kéo, chỉnh window/level và xoay.

## Kiểm tra đúng bệnh nhân

Với DICOM, phần mềm đối chiếu họ tên và ngày sinh trong tệp với hồ sơ đã chọn:

- **Khớp hồ sơ**: có thể tiếp tục xem.
- **LỆCH hồ sơ**: dừng lại, đối chiếu giấy tờ và tệp gốc. Không tự đổi bệnh nhân; nếu sai, xóa có lý do rồi tải lên đúng hồ sơ.
- **Chưa đối chiếu**: tệp thiếu tên hoặc ngày sinh. Phải kiểm tra thủ công trước khi đóng.

## Lưu ý

- Không tải tệp có phần mở rộng giả hoặc tệp đã bị cắt cụt; máy chủ sẽ từ chối và xóa các phần đã tải.
- Không có liên kết ảnh công khai. Chỉ tải xuống khi cần và không gửi ảnh ra ngoài khi chưa được phép.
- Xóa là xóa mềm, phải có lý do; nhật ký giữ người thao tác và thời điểm.
- Các kiểu DICOM xem được trên trình duyệt: xem [Xem ảnh DICOM nén trên trình duyệt](/huong-dan/can-lam-sang/cdha-xem-anh-dicom).