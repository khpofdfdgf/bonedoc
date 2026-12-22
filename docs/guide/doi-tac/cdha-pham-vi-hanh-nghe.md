---
title: Phạm vi hành nghề của bác sĩ đọc phim đối tác
description: Quản trị nhập loại ca (CT, MRI, X-quang, siêu âm...) mà bác sĩ đối tác được đọc. Bác sĩ chỉ ký được ca nằm trong phạm vi.
roles: [owner, admin, partner]
apps: [m:dp]
order: 31
---
Trước khi ký báo cáo, phần mềm kiểm chứng chỉ hành nghề (CCHN) của bác sĩ đọc phim có ghi loại ca đó không.

## Việc của quản trị
1. Đối chiếu phạm vi ghi trên CCHN của bác sĩ đọc phim.
2. Nhập các loại ca được đọc: CT, MR (MRI), XR (X-quang), US (siêu âm), MG (nhũ ảnh), OT (khác). Dùng **ALL** nếu CCHN ghi mọi loại.
3. Hiện chưa có màn hình riêng để nhập. Quản trị gọi PUT /api/imaging/reader-scopes/<mã tài khoản> với nội dung { "modalities": ["CT", "XR"] }, và xem danh sách bằng GET /api/imaging/reader-scopes.
4. Quản trị khu vực chỉ nhập được cho tài khoản thuộc khu vực mình quản trị. Mọi thay đổi có nhật ký.

## Việc của bác sĩ đọc phim
1. Mở ca, viết báo cáo, bấm **Ký và nộp**.
2. Nếu thiếu phạm vi, hoặc loại ca không nằm trong phạm vi, phần mềm chặn ký và báo rõ lý do. Nhờ quản trị kiểm tra lại.
3. Hạn CCHN vẫn được kiểm như trước. CCHN hết hạn thì không ký được.

> **Lưu ý:** Ca đã ký không đổi. Chỉ phòng khám trả ca để sửa, và bác sĩ ký lại theo cùng quy tắc.