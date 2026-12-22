---
title: Thưởng, trừ thưởng chuyên cần và tạm ứng lương
description: Lập khoản thưởng, trừ thưởng chuyên cần khi đi trễ, duyệt và chi tạm ứng. Đi trễ chỉ làm giảm thưởng chuyên cần, không trừ lương cứng.
roles: [manager, accountant, hr]
menus: [hr_adjust]
order: 40
---
Bài này hướng dẫn dùng menu **Thưởng/Chuyên cần/Ứng** để lập và duyệt thưởng, trừ thưởng chuyên cần, và xử lý tạm ứng lương. Các khoản đã duyệt được tự đưa vào phiếu lương khi bấm **Tính lương** (xem [Lương và phiếu lương](/huong-dan/nhan-su/luong-va-phieu-luong)).

## Quy tắc cần nhớ
- Hệ thống **không phạt tiền** và **không trừ vào lương cứng**. Đi trễ chỉ làm giảm **thưởng chuyên cần** của tháng.
- Mức trừ tối đa bằng mức thưởng chuyên cần. Phần vượt quá bị bỏ qua, không trừ sang lương.
- Không bao giờ trừ vào lương theo ngày công, phụ cấp hay lương đóng BHXH.
- Nhân viên chưa được gán thành phần lương loại **Thưởng chuyên cần** thì không lập được khoản **Trừ thưởng chuyên cần**. Cách gán nằm ở tab **Thành phần & hoa hồng** của menu **Lương**.

## Các bước
1. Mở menu **Thưởng/Chuyên cần/Ứng**. Chọn **Tháng** ở đầu trang. Bốn ô số liệu cho biết khoản chờ duyệt, thưởng đã duyệt, trừ chuyên cần đã duyệt và dư nợ tạm ứng.
2. Ở khung **Lập khoản thưởng / trừ thưởng chuyên cần**, chọn **Nhân viên**, **Loại** (**Thưởng** hoặc **Trừ thưởng chuyên cần**), **Tháng áp dụng**, **Số tiền (VND)** và **Lý do**. Bấm **Lập khoản (chờ duyệt)**.
3. Người có quyền duyệt xem bảng **Thưởng, trừ chuyên cần tháng ...** rồi bấm **Duyệt**, hoặc **Từ chối** và nhập lý do.
4. Muốn hủy khoản đang chờ hoặc đã duyệt, bấm **Thu hồi** và nhập lý do.
5. Khoản đã duyệt được tính vào phiếu lương khi kế toán bấm **Tính lương** của kỳ đó.

## Quy tắc tự trừ khi đi trễ
1. Kéo xuống khung **Quy tắc trừ thưởng chuyên cần khi đi trễ (theo phút trễ mỗi lần)**.
2. Nhập **Từ phút**, **Đến phút** (để trống nếu không giới hạn) và **Mức trừ thưởng chuyên cần (VND)**. Bấm **Thêm quy tắc**.
3. Khi tính lương, mỗi ngày đi trễ có số phút rơi vào một khoảng sẽ bị trừ đúng mức của khoảng đó, lấy từ thưởng chuyên cần.
4. Xóa quy tắc bằng nút thùng rác. Chưa có quy tắc nào thì hệ thống không tự trừ.
5. Đơn vị tự quyết định mức trừ và phải công bố quy chế thưởng công khai tại nơi làm việc.

## Tạm ứng lương
1. Bảng **Tạm ứng lương** liệt kê yêu cầu với **Số tiền**, **Số kỳ trừ**, **Đã trừ** và **Trạng thái**.
2. Yêu cầu **Chờ duyệt**: bấm **Duyệt** hoặc **Từ chối**.
3. Yêu cầu đã duyệt: bấm **Chi tiền** sau khi đã chi thực tế.
4. Hạn mức mặc định là 50% lương cơ bản, tính cả khoản đang nợ hoặc đang chờ. Số kỳ trừ từ 1 đến 12.
5. Mỗi kỳ lương tự trừ một phần đều theo số kỳ. Khi nhân viên nghỉ việc, lương cuối trừ hết nợ còn lại.

## Lưu ý
- Cần quyền xem và tính lương để vào trang. Nút **Duyệt**, **Từ chối**, **Chi tiền** chỉ hiện với người có quyền duyệt (kế toán, quản lý).
- Người duyệt phải khác người lập. Không được duyệt khoản của chính mình.
- Kỳ lương đã chốt thì không lập, duyệt hay thu hồi khoản của tháng đó được. Hãy ghi vào kỳ sau (truy lĩnh hoặc truy thu).
- Số tiền là số nguyên dương. Lý do là bắt buộc.
- Số liệu lương là dữ liệu cá nhân nhạy cảm. Không chia sẻ ngoài những người có quyền.
- Thưởng KPI và khoản quyết toán nghỉ việc cũng xuất hiện ở đây ở trạng thái chờ duyệt. Xem [KPI](/huong-dan/nhan-su/kpi) và [Nghỉ việc](/huong-dan/nhan-su/nghi-viec).
- Số lần đi trễ lấy từ chấm công. Xem [Chấm công và nghỉ phép](/huong-dan/nhan-su/cham-cong-va-nghi-phep).
