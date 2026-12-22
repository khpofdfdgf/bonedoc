---
title: Xem ảnh DICOM nén trên trình duyệt
description: Những kiểu tệp DICOM xem được ngay trên màn hình, kiểu nào cần tải về, và cách xử lý khi báo chưa xem được.
roles: [doctor, technician, manager]
menus: [img_orders]
order: 40
---
Bài này giúp bạn biết tệp DICOM nào mở được ngay trong phần mềm và phải làm gì với tệp còn lại.

## Xem được ngay
- DICOM không nén (Little Endian, Big Endian).
- DICOM nén Deflate: phần mềm tự giải nén khi mở. Trình duyệt cũ không hỗ trợ giải nén sẽ báo lỗi và bạn tải tệp về để xem.
- DICOM nén RLE Lossless.
- DICOM nén JPEG thường (JPEG Baseline) do trình duyệt tự giải.
- DICOM nén JPEG Lossless (không mất chi tiết), 8 đến 16 bit.

## Chưa xem được
JPEG 2000 và JPEG-LS chưa xem được trên trình duyệt. Khi mở tệp này, phần mềm báo **chưa xem được trên trình duyệt** và gợi ý tải tệp để xem bằng phần mềm chuyên dụng.

## Các bước khi gặp tệp chưa xem được
1. Trong ca chụp, bấm tải tệp về máy.
2. Mở tệp bằng phần mềm xem phim DICOM chuyên dụng của trung tâm chẩn đoán hình ảnh.
3. Nếu cần xem ngay trên phần mềm, nhờ trung tâm gửi lại ảnh ở dạng không nén hoặc JPEG Lossless.

> **Lưu ý:** Ảnh HEIC từ iPhone không nhận. Trên iPhone vào Cài đặt > Camera > Định dạng > Tương thích nhất, hoặc chọn ảnh JPEG.