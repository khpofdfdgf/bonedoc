---
title: App Dược sĩ: phát thuốc, kiểm thuốc và đóng gói
description: Dược sĩ phát thuốc theo đơn có quét kiểm hộp và lô, gán mã vạch cho thuốc, thuốc kiểm soát đặc biệt và đóng gói đơn giao tận nơi.
roles: [pharmacist]
apps: [m:ds]
order: 60
---
App **Dược sĩ** có các tab **Đơn chờ phát**, **Kiểm thuốc**, **Đóng gói** và **Tôi**. Mọi thao tác cần có mạng.

## Phát thuốc
1. Mở tab **Đơn chờ phát**. Dùng ô **Tìm theo tên, mã bệnh nhân, mã đơn**. Nhãn trên đơn: **Quá hạn**, **Thiếu tồn**, **Phát 1 phần**.
2. Mở đơn (**Phát thuốc**). Với mỗi thuốc, quét mã vạch trên hộp để kiểm đúng thuốc và đúng lô, hoặc tick kiểm tay. Mã GS1 trên hộp cho biết cả lô và hạn dùng.
3. Phát theo lô trên hộp. Nếu hộp trên tay khác lô gợi ý (FEFO), bấm **Đổi sang lô trên hộp** và nhập **Lý do đổi lô** (ít nhất 3 ký tự).
4. Nhập **Phát lần này** (không vượt số còn lại). Bấm **Xác nhận phát thuốc**. Trạng thái đơn chuyển **Đã phát một phần** hoặc **Đã phát đủ**.

Đơn quá hạn không phát được. Hết tồn bán được (lô còn hạn, không khóa) thì app báo "Thiếu tồn".

## Thuốc kiểm soát đặc biệt
Đơn có nhãn **Có thuốc kiểm soát đặc biệt** cần thêm: **Họ tên người nhận**, **Giấy tờ tùy thân (số CCCD/hộ chiếu)**, **Địa chỉ người nhận**, và một **người xác nhận thứ hai** (bác sĩ hoặc dược sĩ khác) nhập tên đăng nhập và mật khẩu của họ. Thiếu một mục là không phát được.

## Kiểm thuốc và gán mã vạch
- Tab **Kiểm thuốc**: **Quét mã vạch trên hộp thuốc** để xem thuốc, tồn bán được và lô, hạn.
- Mã chưa gán cho thuốc nào: bấm **Gán mã này cho thuốc**, tìm thuốc theo tên, hoạt chất hay mã, bấm **Gán mã**. Gán nhầm thì **Xóa mã vạch**.

## Đóng gói đơn giao tận nơi
1. Mở tab **Đóng gói**. Đơn bác sĩ đánh dấu giao tận nơi hiện ở đây.
2. Bấm **Đóng gói**, nhập **Tiền thu hộ** nếu có (số nguyên, để trống nếu không thu) và **Ghi chú cho người giao** (không ghi bệnh, tên thuốc).
3. Bấm **Xác nhận đóng gói**. App cho **Mã niêm phong** để dán lên túi thuốc, rồi bấm **Đã dán xong**.

Không đóng gói được nếu: bác sĩ chưa ký đơn, đơn quá hạn, thiếu tồn, hoặc có thuốc kiểm soát đặc biệt (phát tại quầy). Đơn lạnh có nhãn **Bảo quản lạnh**. Xem [nhóm Giao thuốc](/huong-dan/giao-thuoc).

## Lưu ý
- Nội dung ghi chú cho người giao không được có bệnh hoặc tên thuốc.
- Chỉ dược sĩ thấy app này. Xem thêm [nhóm Nhà thuốc](/huong-dan/nha-thuoc).
