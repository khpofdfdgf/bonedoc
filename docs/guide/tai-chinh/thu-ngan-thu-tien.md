---
title: Thu ngân: thu tiền, in phiếu, hoàn tiền
description: Mở ca, tìm lượt khám, thu tiền theo phương thức, giảm giá, xin duyệt, hoàn tiền và in phiếu thu.
roles: [manager, cashier, accountant]
menus: [fin_billing]
order: 20
---
Menu **Thu ngân** dùng để thu tiền một lượt khám: chọn các khoản, tách phần BHYT và phần người bệnh trả, lập phiếu thu và in. Phải mở ca trước khi thu.

## Các bước

### Mở ca
1. Mở menu **Thu ngân**.
2. Nếu thấy nhãn **Chưa mở ca**, bấm **Mở ca (Q1)**. Khi ca mở, nhãn xanh hiện số ca, quầy và quỹ tiền mặt.

### Thu tiền một lượt khám
1. Gõ tên, mã bệnh nhân hoặc mã lượt khám vào ô **Tìm tên/mã bệnh nhân, mã lượt khám**. Chọn **Ngày khám** hoặc tích **Mọi ngày**, bấm **Tìm**. Chỉ có một kết quả thì hệ thống mở luôn.
2. Ở dòng lượt khám, bấm **Thu tiền**.
3. Trong bảng khoản, bỏ chọn khoản chưa thu. Các cột cho biết **BHYT trả**, **Bên thứ ba**, **Người bệnh trả**.
4. Chọn **Phương thức**: **Tiền mặt**, **Chuyển khoản**, **QR**, **Thẻ (POS)** hoặc **Trừ tạm ứng**.
   - Tiền mặt: nhập **Khách đưa**, màn hình báo **Tiền thối** hoặc **Thiếu**.
   - Chuyển khoản, QR, thẻ: nhập **Mã giao dịch / mã chuẩn chi**. Thẻ cần thêm **Ngân hàng** và **4 số cuối thẻ**.
5. Để trống **Số tiền thu (trống = thu đủ)** nếu thu đủ. Thu một phần thì nhập số tiền; muốn ghi phần còn thiếu thành nợ, tích **Phần còn thiếu ghi công nợ**.
6. Bấm **Thu tiền và in phiếu**. Màn hình báo số phiếu và mở cửa sổ in.

### Giảm giá và voucher
- Nhập mã vào ô **Voucher**, rời khỏi ô để hệ thống tính số giảm.
- Voucher chỉ dành cho một nhóm dịch vụ hay một gói thì chỉ giảm trên các khoản phù hợp đang chọn.
- Bệnh nhân hợp một khuyến mãi tự động thì dưới ô **Voucher** hiện tên khuyến mãi và số giảm. Bấm **Áp dụng** để dùng.
- **Quẹt mã:** khách mở voucher trong app (mã QR hoặc mã vạch), thu ngân quẹt bằng đầu đọc mã vạch cắm USB hoặc Bluetooth. Không cần bấm vào ô nào: hệ thống tự điền ô **Voucher** và tính số giảm ngay. Chưa mở hóa đơn mà quẹt mã gắn riêng cho khách thì hệ thống mở luôn lượt khám chưa thu hôm nay của khách đó (nếu chỉ có một). Không có đầu đọc thì bấm **Quét voucher bằng camera** (máy tính bảng, điện thoại) hoặc gõ mã.
- Quẹt sai báo rõ: mã không đúng, hết hạn, của khách khác, chưa đạt điều kiện. Mã giảm giá vẫn được kiểm tra như khi gõ tay. Bán gói ở trang Gói khám cũng quẹt được.
- Khách có voucher **Thưởng giới thiệu** (do giới thiệu khách mới) cũng hiện gợi ý ở đây.
- Thưởng giới thiệu bằng tiền mặt hiện ở thẻ **Thưởng giới thiệu chờ chi** cuối trang. Kiểm đúng người, bấm **Chi tiền**. Xem [Người giới thiệu](/huong-dan/cham-soc-khach-hang/nguoi-gioi-thieu).
- Hoặc nhập **Giảm giá (%)** và **Lý do giảm**.
- Giảm vượt giới hạn cần **Mã phê duyệt**. Xin mã ở phần **Phê duyệt và hoàn tiền** (xem dưới).

### Bảo hiểm tư nhân, công ty, gói đã mua
- Ô **Bảo hiểm tư nhân**: chọn hợp đồng của bệnh nhân. Phần vượt quyền lợi tự chuyển cho người bệnh trả.
- Mục **Khám theo hợp đồng công ty**: chọn hợp đồng, bấm **Gắn lượt khám vào hợp đồng**. Công ty trả phần này.
- Nút **Trừ gói** ở dòng dịch vụ: trừ một lượt trong gói bệnh nhân đã mua.

### Thu thêm, QR, liên kết thanh toán
Mở **Chi tiết** của phiếu còn nợ:
1. **Thu thêm**: chọn phương thức, số tiền, bấm **Thu thêm**.
2. **QR**: hiện nội dung chuyển khoản và chuỗi QR.
3. **Liên kết thanh toán**: tạo đường dẫn có hạn dùng cho bệnh nhân. Cổng thanh toán đang mô phỏng, cần đăng ký nhà cung cấp cổng thật mới nhận ví điện tử và thẻ.

### In và đính kèm
Ở chi tiết phiếu: **In phiếu** in lại; **Đính kèm chứng từ** nhận PDF, PNG, JPG.

### Hoàn tiền và xin duyệt
1. Ở chi tiết phiếu, bấm **Yêu cầu hoàn tiền**, nhập **Số tiền hoàn** và **Lý do (bắt buộc)**, bấm **Đồng ý**.
2. Mở phần **Phê duyệt và hoàn tiền** ở cuối trang. Quản lý bấm **Duyệt** hoặc **Từ chối**.
3. Khi trạng thái là đã duyệt, bấm **Chi tiền**.
4. Xin duyệt việc khác (giảm giá, chi vượt hạn mức, miễn nợ, hoàn tạm ứng, điều chỉnh ca): chọn loại, nhập số tiền và lý do ít nhất 5 ký tự, bấm **Gửi yêu cầu duyệt**. Màn hình báo **Mã phê duyệt**.

## Lưu ý
- Cần vai trò thu ngân, kế toán hoặc quản lý. Chỉ quản lý được duyệt hoặc từ chối.
- Chưa mở ca thì không thu được tiền. Chốt ca xem [Sổ quỹ và ca](/huong-dan/tai-chinh/so-quy-va-ca).
- Phiếu đã lập không sửa trực tiếp. Sai thì dùng hoàn tiền hoặc hủy theo quy trình có duyệt.
- Chuyển khoản và QR nhập tay cần người khác xác nhận ở [Sổ quỹ và ca](/huong-dan/tai-chinh/so-quy-va-ca) mới tính là đã thu.
- Phiếu thu có tên, mã bệnh nhân và thông tin BHYT. Không chụp hay gửi ra ngoài. Mã tra cứu BHYT hiện là mô phỏng.
- Xuất hóa đơn sau khi thu: xem [Hóa đơn điện tử](/huong-dan/tai-chinh/hoa-don-dien-tu).
