---
title: Sao lưu tự động và diễn tập phục hồi
description: Đặt lịch sao lưu tự động mỗi giờ hoặc mỗi ngày, xem cảnh báo khi sao lưu lỗi hoặc quá hạn, kiểm tra bản sao lưu và diễn tập phục hồi.
roles: [owner]
menus: [adm_backup]
apps: []
order: 40
---
Bài này giúp chủ phòng khám bật sao lưu tự động để dữ liệu luôn có bản dự phòng, và biết phải làm gì khi có cảnh báo.

## Bật lịch sao lưu tự động
1. Mở menu **Sao lưu**.
2. Trong thẻ **Lịch sao lưu tự động**, đánh dấu **Bật sao lưu tự động**.
3. Chọn **Chu kỳ**: **Mỗi ngày** (chọn **Giờ sao lưu mỗi ngày**) hoặc **Mỗi giờ**.
4. Nhập **Số bản tự động giữ lại** (1 đến 90). Bản cũ hơn tự bị xóa. Bản sao lưu tay không bị xóa.
5. Bấm **Lưu lịch**.

Mặc định lịch **tắt**. Chỉ chủ phòng khám đổi được lịch. Muốn bật, máy chủ phải có khóa sao lưu `CLINIC_BACKUP_KEY` (xem phần ghi chú trên trang). Bản sao lưu tự động được mã hóa giống bản sao lưu tay, và có nhãn **Tự động** trong danh sách **Bản sao lưu**.

## Khi sao lưu lỗi hoặc quá hạn
Phần mềm báo theo ba cách, mỗi loại sự cố chỉ báo một lần mỗi ngày:
- Cảnh báo hiện ở đầu trang **Sao lưu**. Bấm **Đã xử lý** sau khi xong.
- Email báo "sao lưu lỗi", "quá hạn sao lưu" hoặc "kiểm tra bản sao lưu lỗi" gửi tới email đăng nhập của chủ phòng khám (nếu có email và hệ thống email đang chạy). Email không chứa dữ liệu bệnh nhân.
- Thông báo đẩy trung tính tới điện thoại của chủ (nếu đã bật thông báo).

Nên làm: kiểm tra khóa sao lưu và dung lượng ổ đĩa, rồi bấm **Sao lưu ngay**.

## Kiểm tra và diễn tập
- **Kiểm tra** một bản: bấm **Kiểm tra** ở dòng của bản sao lưu để đối chiếu mã băm và giải mã thử.
- **Diễn tập phục hồi**: mỗi quý làm một lần ở dòng bản sao lưu, kết quả ghi vào **Báo cáo diễn tập phục hồi**.

> **Lưu ý:** Lịch chỉ chạy khi máy chủ phần mềm đang bật. Hãy chép các bản sao lưu ra ngoài máy chủ (ổ khác hoặc nơi lưu trữ khác).
