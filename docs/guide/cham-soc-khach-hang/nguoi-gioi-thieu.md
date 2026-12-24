---
title: Người giới thiệu: thưởng cho khách giới thiệu khách mới
description: Bật chương trình giới thiệu, ghi khách mới do ai giới thiệu, thưởng voucher lần sau hoặc tiền mặt khi khách mới trả đủ lần đầu.
roles: [manager, receptionist, cashier]
menus: [crm_campaigns, fin_billing]
order: 22
---
Tab **Người giới thiệu** của menu **Chiến dịch** thưởng cho khách hàng giới thiệu khách mới đến phòng khám. Chương trình **chỉ dành cho khách hàng (người thường)**. Không áp dụng cho bác sĩ, nhân viên, đối tác. Mặc định chương trình tắt.

## Bật chương trình (quản lý)
1. Mở menu **Chiến dịch**, tab **Người giới thiệu**.
2. Ở thẻ **Cài đặt chương trình giới thiệu**, tick **Bật chương trình giới thiệu**.
3. Chọn **Cách thưởng**:
   - **Voucher giảm giá lần sau**: hệ thống tự tạo voucher riêng cho người giới thiệu, dùng một lần, có hạn theo **Hạn voucher (ngày)**.
   - **Tiền mặt**: tiền thưởng chờ thu ngân chi.
4. Nhập **Thưởng (% số tiền khách mới trả lần đầu)**, từ 1 đến 50. Có thể nhập **Thưởng tối đa (đ)** và **Khách mới trả từ (đ)**.
5. Bấm **Lưu cài đặt**.

Ví dụ: thưởng 10%, khách mới trả lần đầu 1.234.000 đ thì người giới thiệu được 123.000 đ (làm tròn xuống nghìn đồng).

## Ghi người giới thiệu (tiếp tân, quản lý)
1. Ở thẻ **Ghi người giới thiệu cho khách mới**, nhập **Khách mới** và **Người giới thiệu** bằng mã khách hàng hoặc số điện thoại.
2. Bấm **Ghi nhận**. Dòng mới hiện **Chờ khách mới thanh toán**.

Hệ thống từ chối khi:
- Khách mới đã có người giới thiệu, hoặc đã thanh toán ở phòng khám trước hôm nay.
- Người giới thiệu là chính khách đó.
- Số điện thoại của người giới thiệu trùng tài khoản nhân viên, bác sĩ hay đối tác.

## Khi khách mới thanh toán
- Khách mới trả **đủ** phiếu thu lần đầu (hoặc mua gói khám), thưởng được tính ngay. Lần trả nhỏ hơn **Khách mới trả từ** thì chờ lần sau.
- **Voucher**: khi người giới thiệu đến khám, ô **Voucher** ở màn hình thu tiền hiện gợi ý **Thưởng giới thiệu**. Thu ngân bấm **Áp dụng**. Hóa đơn nhỏ hơn voucher thì chỉ giảm bằng hóa đơn.
- **Tiền mặt**: trang **Thu ngân** hiện thẻ **Thưởng giới thiệu chờ chi**. Thu ngân kiểm đúng người, bấm **Chi tiền** rồi xác nhận. Hệ thống ghi phiếu chi vào sổ quỹ của ca. Khoản lớn hơn hạn mức chi phải do quản lý chi.

## Khi khách mới được hoàn tiền
- Thưởng chưa dùng / chưa chi: hệ thống gỡ thưởng, ghi chú "Đã gỡ thưởng" và chờ lần thanh toán sau.
- Voucher đã dùng hoặc tiền đã chi: thưởng giữ nguyên, dòng có cảnh báo để quản lý xem và tự xử lý.

## Lưu ý
- Chỉ quản lý được xóa một dòng đang **Chờ khách mới thanh toán** (ghi nhầm). Dòng đã có thưởng không xóa được.
- Chương trình **Thưởng giới thiệu** ở tab **Khuyến mãi và voucher** do hệ thống tạo: không tạm dừng hay phát mã tay được.
- Luật Khám bệnh, chữa bệnh 2023 (Điều 7) cấm giới thiệu người bệnh để trục lợi, nên chương trình không trả thưởng cho bác sĩ, nhân viên.
- Tiền thưởng cho cá nhân có thể phải khai thuế thu nhập cá nhân. Kế toán kiểm tra theo quy định hiện hành.
- Xem thêm [Khuyến mãi, voucher và hộp thư Zalo](/huong-dan/cham-soc-khach-hang/khuyen-mai-va-hop-thu-zalo) và [Thu ngân và thu tiền](/huong-dan/tai-chinh/thu-ngan-thu-tien).
