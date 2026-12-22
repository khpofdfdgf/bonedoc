---
title: KPI, đánh giá hiệu suất và thưởng theo hạng
description: Tạo mẫu KPI theo chức danh, mở chu kỳ, tự đánh giá, quản lý chấm điểm, xếp hạng A/B/C và tạo thưởng chờ duyệt.
roles: [manager, doctor, nurse, technician, receptionist, pharmacist, cashier, accountant, hr, shipper]
menus: [hr_kpi]
order: 100
---
Menu **KPI** dùng để đánh giá nhân viên theo chu kỳ. Nhân viên tự chấm, quản lý chấm lại, hệ thống xếp hạng A, B hoặc C và có thể tạo khoản thưởng chờ duyệt.

## Nhân viên tự đánh giá
1. Mở menu **KPI**. Bảng **Phiếu đánh giá** chỉ hiện phiếu của bạn. Tài khoản chưa liên kết hồ sơ nhân viên sẽ thấy thông báo cần nhờ bộ phận Nhân sự liên kết.
2. Ở phiếu **Chờ tự đánh giá**, bấm **Tự đánh giá**.
3. Nhập điểm từ 0 đến 100 cho từng tiêu chí. Tiêu chí lấy dữ liệu tự động (số lượt khám, chấm công) có dòng **Gợi ý tự động** để bạn tham khảo.
4. Bấm **Lưu điểm**. Hệ thống báo tổng điểm tính theo trọng số. Bạn sửa lại được cho đến khi quản lý chấm.

## Quản lý chấm điểm
1. Ở phiếu của nhân viên, bấm **Chấm**.
2. Nhập điểm từng tiêu chí (mặc định lấy điểm tự chấm) và **Nhận xét**, bấm **Lưu điểm**.
3. Hệ thống báo tổng điểm và **Hạng**. Mặc định hạng A từ 90 điểm, B từ 70 điểm, còn lại là C. Ngưỡng có thể được cấu hình trên máy chủ.
4. Quản lý không chấm được phiếu của chính mình.

## Chốt xếp loại và tạo thưởng
1. Người có quyền xem lương bấm **Chốt, tạo thưởng** ở phiếu đã **Đã chấm**.
2. Hệ thống tạo khoản thưởng KPI ở trạng thái chờ duyệt, theo mức của hạng. Duyệt khoản ở menu **Thưởng/Chuyên cần/Ứng**, xem [Thưởng, trừ thưởng chuyên cần và tạm ứng lương](/huong-dan/nhan-su/thuong-chuyen-can-va-ung).
3. Nhân viên nhận thông báo kết quả hạng và điểm. Nếu tháng của chu kỳ đã chốt lương, khoản thưởng được ghi vào tháng gần nhất chưa chốt.
4. Đặt mức thưởng ở khung **Mức thưởng theo hạng**: nhập **Hạng A (VND)**, **Hạng B (VND)**, **Hạng C (VND)**, bấm **Lưu**. Mức bằng 0 thì chốt xong không tạo khoản thưởng.

## Nhân sự thiết lập
1. Khung **Mẫu KPI theo chức danh**: nhập **Chức danh**, **Tên mẫu** và **Tiêu chí**. Mỗi dòng một tiêu chí theo dạng `tên;trọng số;mục tiêu;nguồn`, nguồn là `manual` (nhập tay), `visits` (số lượt khám) hoặc `attendance` (chấm công). Tổng trọng số phải bằng 100. Bấm **Tạo mẫu**.
2. Khung **Chu kỳ**: nhập **Tên**, **Loại** (**Tháng** hoặc **Quý**), **Từ**, **Đến**, bấm **Tạo chu kỳ**.
3. Bấm **Mở phiếu cho nhân viên theo chức danh**. Hệ thống tạo phiếu cho mọi nhân viên có mẫu cùng chức danh và báo số nhân viên chưa có mẫu.

## Lưu ý
- Tạo mẫu, chu kỳ và chấm điểm cần quyền nhân sự hoặc quản lý. Nhân viên khác chỉ thấy và chấm phiếu của mình.
- Chốt xếp loại không đổi lại được vì phiếu chuyển sang **Đã chốt**. Kiểm tra điểm trước khi bấm **Chốt, tạo thưởng**.
- Không tự chốt xếp loại của chính mình.
- Điểm KPI và mức thưởng là dữ liệu cá nhân nhạy cảm.
- Gợi ý **chấm công** tính theo tỷ lệ ngày đúng giờ, xem [Chấm công và nghỉ phép](/huong-dan/nhan-su/cham-cong-va-nghi-phep).
