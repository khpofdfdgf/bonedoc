---
title: Lương, kỳ lương và phiếu lương
description: Tạo kỳ lương, tính lương, duyệt hai cấp, chốt kỳ, xem bảo hiểm, thuế TNCN, và nhân viên xem phiếu lương của mình.
roles: [manager, doctor, nurse, technician, receptionist, pharmacist, cashier, accountant, hr, shipper]
menus: [hr_payroll]
order: 27
---
Menu **Lương** có hai cách dùng. Kế toán và quản lý có quyền xem lương làm kỳ lương, bảo hiểm và thuế. Các nhân viên khác chỉ xem phiếu lương của chính mình sau khi kỳ lương được chốt.

## Nhân viên xem phiếu lương của mình
1. Mở menu **Lương**. Tài khoản phải được bộ phận Nhân sự liên kết với hồ sơ nhân viên, nếu không trang báo chưa liên kết.
2. Bảng **Phiếu lương của tôi** hiện các tháng đã chốt với **Tổng thu nhập** và **Thực lĩnh**.
3. Bấm **Xem / In phiếu**, **Tải PDF** hoặc **Tải PDF có mật khẩu** (tự đặt mật khẩu tối thiểu 8 ký tự, có cả chữ và số, nhập hai lần; mật khẩu không được lưu).
4. Thấy sai thì bấm **Khiếu nại** và nhập nội dung từ 10 ký tự trở lên. Chỉ khiếu nại được trong 30 ngày kể từ ngày chốt kỳ lương (theo cấu hình mặc định).

Hướng dẫn tải PDF nằm ở [Tải PDF hợp đồng và phiếu lương](/huong-dan/nhan-su/tai-pdf-hop-dong-phieu-luong).

## Làm kỳ lương (kế toán, quản lý)
1. Mở menu **Lương**, tab **Kỳ lương**.
2. Nhập **Tháng YYYY-MM**, có thể nhập **Ngày công chuẩn** (mặc định 26), bấm **Tạo kỳ lương**. Mỗi tháng chỉ có một kỳ.
3. Bấm **Tính lương** ở dòng kỳ. Hệ thống tính cho từng nhân viên có hợp đồng hiệu lực trong kỳ và báo số phiếu đã tính và số người bị bỏ qua. Tính lại được nhiều lần khi kỳ còn **Nháp**.
4. Bấm **Xem phiếu** để kiểm tra từng dòng. Cột **Cảnh báo** nhắc các trường hợp như không có ngày công, thực lĩnh âm, lệch trên 30% so với kỳ trước, lương đổi giữa kỳ.
5. Bấm **Duyệt cấp 1** (kế toán xác nhận bảng nháp).
6. Người khác (không phải người tạo kỳ và không phải người duyệt cấp 1) bấm **Chốt**, rồi xác nhận **Chốt kỳ**.
7. Kỳ đã chốt có thêm các nút **CSV ngân hàng**, **BIDV**, **Techcombank**, **Gửi phiếu** và **Hạch toán**.

## Cách tính một phiếu lương
- **Lương theo công**: lương cơ bản nhân số ngày công chia ngày công chuẩn. Ngày công gồm ngày chấm công và ngày nghỉ phép có lương, tối đa bằng ngày công chuẩn.
- **Tăng ca**, **Hoa hồng** và **Thưởng** đã duyệt được cộng vào tổng thu nhập. Hoàn tiền trong kỳ tự trừ ngược khỏi hoa hồng. Bấm số hoa hồng để xem chi tiết từng hóa đơn.
- **Chuyên cần**: thưởng chuyên cần sau khi trừ các khoản vi phạm đã duyệt và đi trễ theo quy tắc. Mức trừ không vượt quá mức thưởng. Đi trễ không bao giờ trừ vào lương cứng, phụ cấp hay lương đóng BHXH.
- **BH (NLĐ)**: bảo hiểm người lao động đóng, tính trên **lương đóng BHXH** ghi trong hợp đồng (nếu không ghi thì lấy lương cơ bản), trong sàn và trần theo quy định tại ngày của kỳ. Hợp đồng thử việc và cộng tác viên không đóng bảo hiểm.
- **Thuế**: thuế TNCN lũy tiến từng phần trên thu nhập chịu thuế, sau khi trừ bảo hiểm, giảm trừ bản thân và người phụ thuộc đã đăng ký. Hợp đồng ngắn dưới 3 tháng khấu trừ cố định, người không cư trú tính theo tỷ lệ riêng.
- **Trừ tạm ứng**: các kỳ trả góp của khoản tạm ứng đã chi, và các khoản trừ khác sau thuế.
- **Thực lĩnh** = tổng thu nhập trừ bảo hiểm, thuế, tạm ứng và khấu trừ khác.

## Tab Thành phần & hoa hồng
1. **Thành phần lương**: bấm **Thêm thành phần**, nhập **Tên**, chọn **Loại** (**Cộng thêm**, **Khấu trừ (sau thuế)** hoặc **Thưởng chuyên cần (giảm khi vi phạm)**) và **Miễn thuế tối đa (VND)** nếu có.
2. Gán cho nhân viên: chọn **Nhân viên**, **Thành phần**, **Số tiền/tháng**, **Hiệu lực từ**, bấm **Gán**. Nếu ngày hiệu lực nằm trong kỳ đã chốt, kỳ đó không đổi.
3. **Quy tắc hoa hồng**: nhập **Tên** và chọn các mục sau, rồi bấm **Thêm quy tắc**. Nút thùng rác ngừng quy tắc.
   - **Người nhận**: **Người chỉ định** (người cho làm dịch vụ) hoặc **Người thực hiện** (người nhập kết quả, ví dụ kỹ thuật viên xét nghiệm, chụp chiếu).
   - **Chỉ cho vai trò**: ví dụ **Kỹ thuật viên**. Để **Mọi người** thì ai cũng áp dụng.
   - **Áp dụng cho nhóm** (trống là tất cả) hoặc **Một dịch vụ / gói (mã)**. Quy tắc riêng một mã thay quy tắc nhóm, quy tắc nhóm thay quy tắc chung. Các quy tắc không cộng dồn.
   - **Loại** (**Phần trăm**, **Cố định / dịch vụ**, **Lũy tiến**) và tỉ lệ từ 0 đến 1 hoặc số tiền cố định. Với lũy tiến nhập bậc dạng `0:0.05,3000000:0.1`.
   - **Ngưỡng tối thiểu trong kỳ**: tổng giá trị các dịch vụ dùng quy tắc này trong kỳ chưa đạt ngưỡng thì hoa hồng bằng 0. Ví dụ KTV làm từ 20.000.000 đ trở lên mới nhận 3%.
4. Nhân viên xem số tạm tính ở thẻ **Hoa hồng tạm tính tháng này** trong menu **Cổng nhân viên**, kèm số còn thiếu để đạt ngưỡng. Số chính thức là số trên phiếu lương khi chốt kỳ.

## Tab Bảo hiểm
1. Chọn **Tháng**. Bảng **Bảng kê đóng BHXH, BHYT, BHTN** lấy từ kỳ lương của tháng đó, nên cần có kỳ đã tính.
2. Xem **Lương đóng**, từng khoản BHXH, BHYT, BHTN, phần **NLĐ** và phần **Đơn vị**.
3. Bấm **Bảng kê đóng (CSV)** hoặc **Danh sách tăng/giảm (CSV)** để tải. Phần cuối trang cho biết người tăng, giảm và đổi mức đóng so với tháng trước.

## Tab Quyết toán thuế năm
1. Nhập **Năm**. Bảng chỉ dùng các kỳ lương đã chốt trong năm.
2. Xem **Thuế phải nộp**, **Đã khấu trừ** và **Chênh lệch** (nộp thêm hoặc được hoàn).
3. Bấm **Xuất CSV** để tải. Tệp XML mẫu 05/QTT có ở menu [Báo cáo nhân sự và lương](/huong-dan/nhan-su/bao-cao-nhan-su-luong).

## Tab Giao hàng, khiếu nại, tích hợp
- **Phụ cấp giao hàng**: nhập **Mức mỗi đơn (VND)** và **Hiệu lực từ**, bấm **Thêm mức**. Phụ cấp tính theo đơn giao thành công trong kỳ, hiện trên phiếu của nhân viên giao hàng.
- **Duyệt kỳ lương hai cấp**: ô **Bắt buộc duyệt hai cấp** đang bật theo mặc định. Chỉ người có quyền chốt kỳ lương đổi được.
- **Khiếu nại phiếu lương**: bấm **Phản hồi** và nhập nội dung trả lời nhân viên.
- **Hàng đợi tích hợp**: bấm **Gửi lại các mục lỗi** để thử gửi lại.

## Sau khi chốt
- **Gửi phiếu**: gửi thông báo trong app cho nhân viên (nội dung không ghi số tiền). Nhân viên không có tài khoản hoặc email bị bỏ qua. Kênh email cần đăng ký nhà cung cấp dịch vụ gửi thư, hiện chỉ ghi nhận ở dạng thử.
- **CSV ngân hàng**, **BIDV**, **Techcombank**: tệp chuyển lương theo mẫu, tổng khớp tổng thực lĩnh. Đối chiếu với mẫu thật của ngân hàng trước khi nộp.
- **Hạch toán**: xem bút toán Nợ/Có. Bấm **Đưa vào hàng đợi hạch toán** để chuyển bút toán đi.

## Lưu ý
- **Chốt kỳ không hoàn tác được.** Sau khi chốt không tính lại, không sửa phiếu và không thu hồi khoản của tháng đó. Sai sót sửa ở kỳ sau (truy lĩnh hoặc truy thu).
- Tính lại bản nháp sẽ xóa dấu duyệt cấp 1, cần duyệt lại trước khi chốt.
- Người tạo kỳ không được là người chốt, người duyệt cấp 1 cũng không được chốt. Cần quyền chốt kỳ lương để thấy nút **Duyệt cấp 1** và **Chốt**.
- Nếu kỳ có phiếu của nhân viên ngoài khu vực của bạn thì bạn không duyệt hay chốt được.
- Phiếu lương, thuế và bảo hiểm là dữ liệu cá nhân nhạy cảm. Chỉ tải và gửi cho người có quyền.
- Mức giảm trừ, biểu thuế, tỷ lệ bảo hiểm lấy theo tham số pháp lý cấu hình trên máy chủ. Kế toán cần kiểm tra lại các tham số này khi luật đổi.
- Xem thêm [Thưởng, trừ thưởng chuyên cần và tạm ứng lương](/huong-dan/nhan-su/thuong-chuyen-can-va-ung) và [Bảng công](/huong-dan/nhan-su/bang-cong).
