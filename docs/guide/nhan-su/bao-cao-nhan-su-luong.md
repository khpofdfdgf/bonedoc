---
title: Báo cáo nhân sự và lương
description: Xem và xuất CSV các báo cáo nhân sự, lương, bảo hiểm, thuế. Lọc theo tháng, phòng ban, khu vực. Cột lương chỉ cho người có quyền xem lương.
roles: [manager, accountant, hr]
menus: [hr_reports]
order: 60
---
Menu **Báo cáo NS-Lương** gom các báo cáo về cơ cấu nhân sự, chấm công, tăng ca, lương, hoa hồng, bảo hiểm và thuế. Mỗi báo cáo xem trên màn hình và xuất ra CSV.

## Các bước
1. Mở menu **Báo cáo NS-Lương**.
2. Ở ô **Báo cáo**, chọn một loại: **Bảng lương tổng hợp**, **Chi phí lương trên doanh thu**, **Hoa hồng theo bác sĩ/nhóm dịch vụ**, **Chấm công, đi trễ, nghỉ phép**, **Tăng ca**, **Biến động nhân sự**, **Chứng chỉ và hợp đồng sắp hết hạn**, **Bảo hiểm và thuế TNCN**, **Số dư tạm ứng**, **Cơ cấu nhân sự**.
3. Chọn **Từ tháng** và **Đến tháng**. Chọn **Nhóm theo** (**Phòng ban**, **Chức danh**, **Chi nhánh**, **Nhân viên**, **Nhóm dịch vụ (hoa hồng)** hoặc **Mặc định**). Có thể nhập **Phòng ban** để lọc. Nếu bạn có quyền ở nhiều khu vực, ô **Khu vực** xuất hiện.
4. Bấm **Xem**. Bảng hiện cột theo báo cáo và dòng tổng ở cuối.
5. Bấm **Xuất CSV** để tải tệp `bao-cao-<loại>.csv` theo đúng bộ lọc đang chọn.

## Báo cáo lương dựa trên kỳ nào
- Báo cáo có số liệu lương chỉ lấy **kỳ đã chốt**. Dòng **Kỳ lương** phía trên bảng liệt kê các kỳ được dùng và trạng thái của chúng.
- Tích ô **Gồm kỳ nháp** nếu muốn xem cả kỳ chưa chốt. Số của kỳ nháp có thể còn đổi.
- Không có kỳ phù hợp thì bảng báo **Không có dữ liệu**.

## Tải nhanh
Người có quyền xem lương thấy khung **Tải nhanh** ở cuối trang:
1. Chọn **Tháng BH**, bấm **Bảng kê BHXH (CSV)**.
2. Chọn **Năm thuế**, bấm **Quyết toán thuế (CSV)** hoặc **Quyết toán thuế (XML 05/QTT)**.

Dữ liệu quyết toán lấy từ các kỳ lương đã chốt trong năm. Hãy đối chiếu với chứng từ thuế trước khi nộp.

## Lưu ý
- Báo cáo **Bảng lương tổng hợp**, **Chi phí lương trên doanh thu**, **Hoa hồng ...**, **Bảo hiểm và thuế TNCN**, **Số dư tạm ứng** cần quyền xem lương. Người không có quyền thấy các mục này bị tắt kèm chữ "cần quyền xem lương".
- Chỉ thấy nhân viên thuộc chi nhánh và khu vực bạn được phép.
- Báo cáo lương và tệp CSV chứa dữ liệu cá nhân nhạy cảm. Chỉ lưu và gửi cho người có quyền, xóa bản tải về khi không còn cần.
- Mỗi lần xem hoặc xuất đều được ghi nhật ký.
- Cách tạo và chốt kỳ lương nằm ở [Lương, kỳ lương và phiếu lương](/huong-dan/nhan-su/luong-va-phieu-luong). Số liệu đi trễ lấy từ [Chấm công và nghỉ phép](/huong-dan/nhan-su/cham-cong-va-nghi-phep).
