---
title: Khuyến mãi, voucher và hộp thư Zalo
description: Tạo chương trình khuyến mãi, phát và kiểm tra voucher, gửi ZNS và xử lý tin khách nhắn về qua Zalo OA.
roles: [manager, receptionist]
menus: [crm_campaigns]
order: 20
---
Hai tab của menu **Chiến dịch**: **Khuyến mãi và voucher** và **Zalo và hộp thư**.

## Tạo khuyến mãi và phát voucher
1. Mở menu **Chiến dịch**, tab **Khuyến mãi và voucher**.
2. Ở thẻ **Tạo chương trình khuyến mãi**, nhập **Tên**, chọn **Loại giảm** (phần trăm hay số tiền), nhập **Mức giảm**, **Đơn tối thiểu**, **Giảm tối đa**, **Từ ngày**, **Đến ngày**.
3. Ở phần **Điều kiện** (không bắt buộc):
   - **Áp dụng cho nhóm**: đánh dấu nhóm (Khám, Xét nghiệm, Chẩn đoán hình ảnh, Thủ thuật, Gói khám, Thuốc). Để trống là mọi khoản.
   - **Hoặc dịch vụ / gói cụ thể (mã)**: mã trong bảng giá hoặc mã gói, cách nhau dấu phẩy. Voucher chỉ giảm trên các khoản này.
   - **Mua bao nhiêu giảm bấy nhiêu**: các bậc dạng `số tiền từ:mức giảm`, ví dụ `5000000:5, 10000000:10` (từ 5 triệu giảm 5%, từ 10 triệu giảm 10%). Có bậc thì để trống **Mức giảm**. Khoản áp dụng chưa tới bậc thấp nhất thì không giảm.
   - **Mỗi khách dùng tối đa (lần)**, **Chỉ khách mới** (khách chưa từng thanh toán).
   - **Tự áp dụng**: không cần phát mã. Khi thu tiền lượt khám hoặc bán gói, thu ngân thấy dòng **Khuyến mãi tự động** và bấm **Áp dụng**.
4. Bấm **Tạo chương trình**. Cột **Điều kiện** ở thẻ **Chương trình** tóm tắt các điều kiện.
4. Ở thẻ **Chương trình**, bấm **Phát voucher** và nhập số voucher (1-500). Bấm **Tạm dừng** hoặc **Kích hoạt** để đổi trạng thái.
5. Khi khách đưa mã, vào thẻ **Kiểm tra voucher**, nhập **Mã voucher** và **Số tiền hóa đơn (đ)**, bấm **Kiểm tra** để biết số còn phải thu.

## Zalo và hộp thư
1. Tab **Zalo và hộp thư** cho biết kết nối Zalo OA đang hoạt động hay mất kết nối và số giờ token còn lại. Quản lý bấm **Làm mới token** khi cần.
2. Thẻ **Gửi thông báo ZNS**: nhập **ID bệnh nhân**, **Mã mẫu ZNS**, **Tham số**, bấm **Gửi ZNS**.
3. Thẻ **Hộp thư khách nhắn về**: đọc tin, bấm **Đã xử lý** khi xong. Tin có nhãn **Chưa gắn hồ sơ** chưa khớp với người bệnh nào.

> **Cần đăng ký nhà cung cấp:** gửi ZNS hay nhận tin Zalo thật cần đăng ký Zalo OA và mẫu tin được Zalo duyệt. Chế độ thử không gửi ra ngoài.

## Lưu ý
- Voucher chỉ dùng được trong hạn và số lần tối đa ghi trên bảng **Voucher gần đây**.
- Tin Zalo không ghi thông tin sức khỏe. Đừng nhập chẩn đoán hay kết quả vào tham số ZNS.
- Chatbot trả lời tự động xem [Zalo OA và chatbot](/huong-dan/cham-soc-khach-hang/zalo-chatbot).
- Chương trình **Thưởng giới thiệu** (nhãn **Hệ thống**) do tab **Người giới thiệu** tạo; voucher của nó tự sinh. Xem [Người giới thiệu](/huong-dan/cham-soc-khach-hang/nguoi-gioi-thieu).
