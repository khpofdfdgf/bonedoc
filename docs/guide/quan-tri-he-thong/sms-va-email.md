---
title: Gửi Zalo / SMS và email: cấu hình, mẫu tin, gửi thử, nhật ký
description: Gửi tin qua Zalo ZNS hoặc SMS, điền máy chủ thư trên giao diện, xem trạng thái, giới hạn, mẫu tin, gửi thử và nhật ký.
roles: [sysadmin]
apps: [platform]
order: 50
---
Cổng `/platform` có hai mục riêng: **Gửi Zalo / SMS** và **Gửi email**. Mỗi mục có khung **Cấu hình** để điền mọi thứ trên giao diện, không cần sửa tệp hay khởi động lại máy chủ. Không bao giờ hiện lại mật khẩu hay khóa đã lưu.

## Gửi qua Zalo (không gửi SMS)
Chọn **Zalo ZNS** thì mọi tin (mã đăng nhập, nhắc lịch, mã nhận hàng...) đi qua Zalo tới tài khoản Zalo của số điện thoại. Không gửi SMS. Zalo ZNS tính phí theo tin (trả trước vào tài khoản Zalo của bạn) và chỉ gửi theo mẫu đã được Zalo duyệt.

Việc cần làm một lần (trên Zalo):
1. Có **Zalo Official Account** (OA) đã xác thực của phòng khám hoặc công ty.
2. Tạo **ứng dụng** ở [developers.zalo.me](https://developers.zalo.me), liên kết với OA. Ghi lại **App ID** và **khóa bí mật** (secret key).
3. Lấy **refresh token của OA** ở công cụ **API Explorer** của Zalo (chọn loại OA Access Token). Chỉ cần lấy một lần.
4. Tạo **mẫu ZNS** cho từng tin cần gửi. Tham số trong mẫu phải trùng tên chỗ điền ở bảng **Mẫu tin** (vd. mẫu mã đăng nhập có `code` và `minutes`). Chờ Zalo duyệt, ghi lại mã mẫu.

Điền trên Bonedoc:
1. Mở **Gửi Zalo / SMS**, khung **Cấu hình**, chọn **Nhà cung cấp: Zalo ZNS**.
2. Điền **App ID**, **khóa bí mật**, **refresh token**.
3. Điền **mã mẫu ZNS** dạng `khóa=mã`, cách nhau dấu phẩy. Ví dụ: `otp_login=231234, otp_elevate=231235, appt_remind=231236`.
4. Nhập **Mật khẩu của bạn**, bấm **Lưu cấu hình**. Bấm **Kiểm tra kết nối Zalo** ở khung **Kết nối Zalo**.

Hệ thống tự làm mới token (access token sống 25 giờ, refresh token chỉ dùng được một lần) và tự lưu token mới, mã hóa. Mẫu nào chưa có mã Zalo thì tin đó báo lỗi, không chuyển sang SMS. Tin quảng cáo tự soạn không gửi được qua Zalo. Muốn thử trước: bật **chế độ thử** (Zalo chỉ gửi tới số quản trị ứng dụng).

## Cấu hình SMS
1. Mở **Gửi Zalo / SMS**, tới khung **Cấu hình**.
2. Chọn **Nhà cung cấp** (eSMS, SpeedSMS hoặc cổng riêng). Các ô của nhà cung cấp đó hiện ra.
3. Điền **Tên thương hiệu (brandname)**, khóa của nhà cung cấp, **Dòng từ chối quảng cáo**.
4. Mở **Giới hạn gửi** nếu muốn đổi số tin tối đa. Để trống là dùng mặc định. Quảng cáo tối đa 3 tin mỗi người mỗi ngày (luật).
5. Nhập **Mật khẩu của bạn**, bấm **Lưu cấu hình**. Có hiệu lực ngay.

## Cấu hình email
1. Mở **Gửi email**, tới khung **Cấu hình**.
2. Chọn **Cách gửi**: **Máy chủ thư SMTP** hoặc **Cổng HTTP riêng**.
3. Điền **Địa chỉ gửi**, **Tên người gửi**. Với SMTP: máy chủ, cổng (465 hoặc 587), mã hóa, tài khoản, mật khẩu.
4. Nhập **Mật khẩu của bạn**, bấm **Lưu cấu hình**.

## Tên email của từng phòng khám
Mọi phòng khám dùng chung **Địa chỉ gửi** ở trên, nhưng mỗi phòng khám có một tên người gửi riêng.

- Ở khung **Cấu hình**, ô **Tên người gửi thư của phòng khám** đặt mẫu chung. Mặc định `{clinic}` = tên phòng khám. Ví dụ `{clinic} qua Bonedoc`.
- Muốn một phòng khám dùng tên riêng: mở **Phòng khám**, bấm vào phòng khám, tới khung **Email gửi khách**, điền **Tên người gửi riêng** và (nếu cần) **Email nhận thư trả lời**. Bấm **Lưu tên email**.
- Phòng khám cũng tự đặt được ở **Cấu hình > Tên email gửi khách**. Chỉ chủ phòng khám hoặc quản trị sửa; quản lý chỉ xem.
- Dòng **Người nhận thấy** là bản xem trước. Tên có dấu vẫn hiện đúng trong hộp thư.
- Địa chỉ gửi không đổi, nên không cần đăng ký thêm tên miền hay SPF/DKIM/DMARC cho từng phòng khám.

## Ô bí mật và nguồn giá trị
- Ô bí mật (khóa, mật khẩu SMTP) chỉ báo "đã đặt". Để trống là giữ nguyên. Bấm **Xóa** để bỏ giá trị đã lưu.
- Nhãn **Đã lưu ở đây**: giá trị điền trên giao diện, lưu mã hóa trong `platform.db`.
- Nhãn **Từ biến môi trường**: giá trị lấy từ tệp môi trường của máy chủ.
- Giá trị lưu ở đây được ưu tiên hơn biến môi trường cùng tên. Xóa ô thì quay lại biến môi trường hoặc mặc định.
- Mỗi lần lưu ghi vào **Nhật ký nền tảng** (chỉ tên ô, không ghi giá trị).

## Kiểm trạng thái
1. Xem **Trạng thái cổng**: **Đang chạy thật** hoặc **Mô phỏng (không gửi thật)**.
2. Dòng "Còn thiếu" kể tên ô cần điền ở khung **Cấu hình**.
3. Gửi SMS thật cần đăng ký nhà cung cấp và brandname với nhà mạng. Gửi email thật cần tên miền có SPF, DKIM, DMARC.

## Mẫu tin
Bảng **Mẫu tin** liệt kê nội dung từng loại tin. Khi dùng brandname chăm sóc khách hàng, nhà mạng yêu cầu đăng ký đúng nội dung từng mẫu: bấm sao chép ở cột **Nội dung để đăng ký**. Tin chỉ gửi theo các mẫu này và không ghi thông tin sức khỏe.

## Gửi thử
1. SMS: ở **Gửi thử**, nhập **Số điện thoại nhận**, bấm **Gửi tin thử**.
2. Email: ở **Gửi thử email**, nhập **Email nhận**, bấm **Gửi thư thử**.
3. Chế độ mô phỏng: chỉ ghi nhật ký, không gửi thật.

## Nhật ký gửi
Nhật ký lọc theo **Phòng khám** và **Trạng thái**. Bấm **Tải lại** để cập nhật. **Thống kê theo tháng** (SMS) cho số đoạn tin tính cước; tin mô phỏng, lỗi và quá hạn không tính.

## Lưu ý
- Số điện thoại và email nhập để gửi thử là dữ liệu cá nhân thật, chỉ dùng của chính bạn hoặc của người đồng ý.
- Giá SMS tính cho phòng khám ở [Thuê bao và hóa đơn](/huong-dan/quan-tri-he-thong/thue-bao-va-hoa-don).
