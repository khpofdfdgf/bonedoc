# Đợt 7 (SMS): rà soát bảo mật độc lập và việc đã sửa

Hai người rà soát độc lập sau khi 3 nhóm (P: nền tảng, T: phòng khám, B: hóa đơn) nối cổng SMS dùng chung. Họ đọc mã và chạy thử trong tiến trình, không sửa tệp:
(A) cổng SMS, mã OTP, trạng thái từ nhà cung cấp (DLR), hóa đơn SMS; (B) mã nhận hàng, nhắc lịch, CRM.
Một lỗi mức cao (B-H1). Không có SQL ghép chuỗi với dữ liệu người dùng; khóa nhà cung cấp chỉ ở biến môi trường; nhật ký không có số rõ / nội dung / mã.

## Đã sửa

| # | Mức | Vấn đề | Sửa | Kiểm thử |
|---|---|---|---|---|
| B-H1 | Cao | Lễ tân tạo chiến dịch "nhắc khám lại" với nội dung tự soạn, đi qua loại tin chăm sóc (không kiểm quảng cáo, không duyệt) | Cổng: tin chăm sóc CHỈ theo mẫu đã đăng ký, tự soạn chỉ cho quảng cáo. CRM: nhắc khám lại dùng mẫu `recall_remind`, khảo sát dùng `survey_invite`; kênh khác lọc từ khóa quảng cáo | `sms`, `sms-tenant`, `crm` |
| A-M1 | Vừa | Gọi xin mã OTP liên tục (nhiều IP, nhiều số) làm cạn trần chung, chặn mọi tin của mọi phòng khám | Trần riêng cho OTP (`SMS_OTP_DAILY_MAX`, 1000/24 giờ), tin khác có trần riêng; thêm giới hạn theo IP trong ngày; dùng tới 80% thì ghi cảnh báo | `sms` |
| A-M3 | Vừa | Triển khai thật mà quên `NODE_ENV=production` thì lộ mã OTP thử trong phản hồi | Mã thử chỉ trả khi bật rõ `DEV_OTP=1` (và không chạy thật); cảnh báo khi có nhà cung cấp thật mà không chạy chế độ thật | `sms`, `pa-*` |
| A-M4 | Vừa | Hết thời gian chờ / khởi động lại giữa lúc gửi thì gửi lại, người nhận có thể nhận 2 tin | Nhà cung cấp không chống trùng (SpeedSMS): hết giờ chờ không gửi lại; khởi động lại thì bỏ tin đã thử dở. eSMS (RequestId) và cổng riêng (trường `id`) vẫn gửi lại | `sms` |
| A-M5 / B-M4 | Vừa | Quảng cáo đi đường vòng qua loại tin chăm sóc; tin quảng cáo chưa có cách từ chối nhận | Như B-H1; quảng cáo gửi thật bắt buộc `SMS_ADS_OPTOUT`, cổng tự thêm cuối tin (chưa đặt thì 503) | `sms` |
| B-M1 | Vừa | Người ngoài đặt lịch online bằng số của người khác, người đó nhận tin xác nhận | Tin xác nhận đặt lịch chỉ gửi khi nhân viên tạo hoặc đã xác nhận lịch | `sms-tenant` |
| B-M2 | Vừa | Mã nhận hàng gửi lỗi vẫn tính lượt; số sai thì đơn kẹt | Chỉ tính lượt khi cổng nhận gửi; số sai trả 409 lúc nhận hàng, trước khi đổi trạng thái | `sms-tenant`, `delivery` |
| B-M3 | Vừa | Điều phối gửi lại mã không giới hạn (quấy rối người nhận, cạn hạn mức) | Chờ 60 giây giữa hai lần gửi, tối đa 10 lần mỗi đơn | `sms-tenant` |
| B-M5 | Vừa | Tin chăm sóc (nhắc điểm, khảo sát) gửi cả người đã từ chối / trong danh sách không làm phiền | Tin chăm sóc tôn trọng từ chối và DNC ở mọi kênh; nhắc điểm sắp hết hạn coi là quảng cáo (cần đồng ý) | `sms-tenant`, `crm` |
| B-M6 | Vừa | Ghi đồng ý nhận tin tiếp thị không có bằng chứng | CRM: bắt buộc nguồn + bằng chứng, lưu người ghi, thời điểm, audit. Tiếp đón: ghi đồng ý cần người đồng ý + bằng chứng; lúc đăng ký lưu nguồn | `crm`, `reception` |
| A-L1 | Thấp | Trạng thái từ nhà cung cấp ghi đè cước tùy ý | Cước chỉ ghi một lần, trong khoảng 0-100.000 đ | `sms` |
| A-L2 | Thấp | Khóa địa chỉ nhận trạng thái không xoay được | `SMS_DLR_VER` đổi phiên bản khóa | (tài liệu) |
| A-L3 | Thấp | Lỗi của nhà cung cấp có thể chứa số điện thoại, lưu vào nhật ký | Che dãy số dài trước khi lưu | `sms` |
| A-L4 | Thấp | Tin kẹt ở hàng chờ khi lỗi bất ngờ, giữ nội dung mã hóa | Dọn định kỳ: quá 10 phút thì bỏ và xóa nội dung | (mã) |
| A-L5 | Thấp | Đọc phản hồi nhà cung cấp không giới hạn | Chỉ đọc tối đa 4 KB | (mã) |
| A-L6 | Thấp | Đăng ký dùng thử: mã bị dùng mất khi hết trần ngày | Kiểm trần ngày trước khi kiểm mã | `site-software` |
| A-L8 | Thấp | `limit` số lẻ làm lỗi 500 ở nhật ký admin | Làm tròn | (mã) |
| A-L10 | Thấp | Tự lập hóa đơn SMS: một phòng khám lỗi làm dừng cả vòng, không có log | Ghi log, lập tiếp phòng khám khác | `sms-billing` |
| B-L1 | Thấp | Nhắc bị dời mãi khi quá giới hạn; lịch đã hủy vẫn có thể nhận tin muộn | Quá 24 giờ thì bỏ; mọi tin gắn lịch hẹn kiểm lại trạng thái trước khi gửi | `sms-tenant` |
| B-L2 | Thấp | CRM tính khung giờ theo giờ máy chủ | Theo giờ Việt Nam | `sms-tenant` |
| B-L3 | Thấp | Nhãn "QC [QC]" bị lặp | Cổng nhận cả "[QC]" | `sms` |
| B-L4 | Thấp | CRM cho 600 ký tự, cổng chỉ nhận 459 | Quảng cáo SMS tối đa 370 ký tự (còn chỗ cho dòng từ chối), có bộ đếm | `sms-tenant` |
| B-L5 | Thấp | Tin chăm sóc CRM gửi cả ban đêm | Dời sang 7:00 giờ VN | `sms-tenant` |
| B-L6 | Thấp | Tên phòng khám chèn được đường dẫn / số lạ vào tin OTP | Giá trị điền mẫu lọc theo loại (tên: chữ số dấu câu, bỏ đường dẫn; số điện thoại: chỉ số...) | `sms` |
| B-L7 | Thấp | Ngày giờ trong tin nhắc dò bằng regex từ nội dung | Lấy từ cột của lịch hẹn / tái khám | `sms-tenant` |
| B-L8 | Thấp | Gửi lại mã nhận hàng đặt lại số lần nhập sai (~25 lần đoán) | Trần 10 lần sai mỗi lượt giao, gửi lại không đặt lại | `sms-tenant` |
| B-13 | Thấp | Hộp tin thử giao hàng chỉ xét `NODE_ENV` | Dùng chung cờ chạy thật `PROD` | `delivery` |

## Chấp nhận (ghi chú)

| # | Vấn đề | Lý do |
|---|---|---|
| A-M2 | Gọi gửi mã tới số người khác để quấy rối (tối đa 3 mã/10 phút, 10 mã/ngày mỗi số) | Đã có giới hạn theo số, theo IP và trần chung; chưa có captcha (không dùng dịch vụ ngoài) |
| A-M5b | Cổng tin cờ `consent: true` do mô-đun gọi tự khai | Mô-đun phòng khám tự kiểm sổ đồng ý + bằng chứng + từ chối + DNC trước khi gọi; cổng không đọc được CSDL phòng khám |
| A-L7 | Gửi tuần tự, nhà cung cấp chậm thì hàng chờ chậm | Lượng tin của phòng khám nhỏ; mã OTP có hạn 5 phút, hàng chờ bỏ tin quá 10 phút |
| A-L9 | Hóa đơn tính tin "đã gửi" mà trạng thái thất bại về muộn | Hóa đơn chỉ lập cho tháng đã kết thúc; theo cách tính cước của nhà mạng, ghi trong tài liệu |
| A-M3b | `TRUST_PROXY=1` lấy IP cuối của `X-Forwarded-For`: đúng với một lớp proxy | Ghi trong README; nhiều lớp proxy (CDN + nginx) cần cấu hình proxy chuyển đúng IP |
| B-M4b | Người nhận trả lời "TC"/"HUY" qua SMS chưa tự ghi nhận | **Chặn**: cần đầu số nhận tin và webhook tin đến của nhà cung cấp; hiện nhân viên ghi tay (`/api/crm/optout`) |

## Khác (khi gộp)

- Kịch bản `mcd`: chờ đủ danh sách tệp sau khi tải (máy bận thì danh sách hiện chậm hơn tiến độ).
- `tests/e2e.test.js`: chiến dịch nhắc khám lại đổi sang kênh Zalo trong test (tin SMS nay là mẫu cố định).
- Máy chủ thử / máy demo cần `DEV_OTP=1` để thấy mã OTP mô phỏng; `scripts/ui-check.js` và `tests/pa_helper.js` đã đặt.
