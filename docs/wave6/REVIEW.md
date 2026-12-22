# Đợt 6: rà soát bảo mật độc lập và việc đã sửa

Hai người rà soát độc lập sau khi 3 nhóm (PK, PM, APP) xong. Họ đọc mã và chạy thử trong tiến trình, không sửa tệp:
(A) phía máy chủ: `core/site-html.js`, `modules/site*`, `platform/modules/marketing.js`, `platform/modules/getapp.js`;
(B) giao diện: `web/src/site/**`, trang soạn, trang admin đăng ký dùng thử, bố cục máy tính của app người bệnh.
Không có lỗi mức cao. Không có XSS, không có SQL ghép chuỗi với dữ liệu người dùng, JSON-LD và thẻ `<head>` thoát đúng.

## Đã sửa

| # | Mức | Vấn đề | Sửa | Kiểm thử |
|---|---|---|---|---|
| A1/B1 | Vừa | API đăng ký dùng thử trả `duplicate: true` khi SĐT đã đăng ký trong 24 giờ (dò được SĐT) | Trả `{ ok: true }` y hệt đăng ký mới | `site-software` |
| A2 | Vừa | Ảnh của người hành nghề đã nghỉ việc vẫn tải công khai được (trang đã ẩn người đó) | `publicMediaIds` chỉ tính ảnh của người còn làm việc (`liveUser`) | `site-clinic` |
| A3 | Vừa | Admin / quản lý một khu vực xem được danh sách nhân sự mọi khu vực ở trang soạn và xuất bản trang của cả phòng khám | Phòng khám nhiều khu vực: chỉ chủ hoặc người có phạm vi mọi khu vực được dùng `/api/site/*` | `site-clinic` |
| A4 | Vừa | Đăng ký đã tạo phòng khám giữ họ tên, SĐT, email mãi mãi | Tạo phòng khám xong thì xóa các trường cá nhân của đăng ký (chỉ giữ phiên bản + thời điểm đồng ý) | `site-software` |
| A5 | Vừa | Bộ đệm sitemap một ô đổi theo Host: đổi Host liên tục bắt mở lại CSDL mọi phòng khám | Giữ danh sách đường dẫn 10 phút cho mọi Host, chỉ ghép gốc lúc trả | `site-foundation` |
| A6 | Thấp | Biểu mẫu dùng thử nhận gửi chéo từ trang khác (không header, cả `text/plain`) | Route công khai nền tảng có tùy chọn `csrf: true`; đăng ký dùng thử bắt `X-Requested-With` | `site-software` |
| A7 | Thấp | API công khai phòng khám: mã lạ 401, phòng khám bị khóa 403 "bị tạm khóa" | Cùng 404 "Không tìm thấy phòng khám" cho `/api/public/*` (API nội bộ giữ nguyên) | `site-foundation`, `site-clinic` |
| A8 | Thấp | Ảnh công khai cache 1 giờ sau khi gỡ | Còn 5 phút | `site-clinic` |
| A9 | Thấp | Chạy thật mà chưa đặt `PUBLIC_URL`: canonical, sitemap lấy theo Host của yêu cầu | Chạy thật (`NODE_ENV=production` hoặc `HTTPS`) không có `PUBLIC_URL` thì bỏ canonical, sitemap 404, báo khi khởi động | `site-foundation` |
| A10 | Thấp | Không có trần chung cho đăng ký dùng thử (nhiều IP làm đầy bảng) | Trần 200 đăng ký mỗi 24 giờ (`platform.trial_daily_max`) | `site-software` |
| B2 | Vừa | Bố cục máy tính mới của app người bệnh áp cả vào app nhân viên `/m` (Shell gắn `body.pa`) | Khối máy tính chỉ áp `body.pa:not(.staff)` | kịch bản `m0` (1280 px) |
| B3 | Thấp | Mật khẩu tạm của chủ phòng khám mới nằm mãi trên màn hình; `role="alert"` làm trình đọc màn hình đọc to | Tự ẩn sau 5 phút; bỏ `role="alert"` | (giao diện) |
| B4 | Thấp | Email phòng khám / người đăng ký có `?`, `&` thì liên kết `mailto:` mang sẵn tiêu đề, nội dung thư | Phần trước `@` chỉ chữ, số, `. _ + -` (máy chủ và giao diện) | `site-clinic`, `site-software` |
| B5 | Thấp | `url(...)` ảnh nền không có dấu nháy | `url("...")` và ép số id | (giao diện) |
| B7 | Thấp | Biểu mẫu dùng thử chưa ghi đơn vị xử lý dữ liệu | Thêm dòng "Đơn vị xử lý dữ liệu" (từ thông tin đơn vị) | (giao diện) |
| B8 | Thấp | Tab Ảnh chưa nhắc đồng ý khi tải ảnh nhân viên | Thêm câu nhắc | (giao diện) |
| B9 | Thấp | Liên kết chính sách mở tab mới thiếu `noreferrer` | `rel="noopener noreferrer"` | (giao diện) |

## Chấp nhận (ghi chú)

| # | Vấn đề | Lý do |
|---|---|---|
| A4b | Tạo phòng khám chép tên, SĐT, email người liên hệ dạng rõ vào `tenants.contact_*` | Thiết kế sẵn có của nền tảng (cả phòng khám tạo tay), dùng cho hợp đồng thuê bao; cần luật sư xem cùng chính sách dữ liệu |
| A6b | Không xác minh SĐT / email người đăng ký dùng thử | Chưa có nhà cung cấp OTP / email; admin gọi lại trước khi tạo phòng khám |
| A7b | `/api/platform/public/getapp?pk=` trả tên phòng khám còn hoạt động, kể cả chưa xuất bản trang web | Phòng khám tự phát mã QR `?pk=` cho người bệnh; tên phòng khám là thông tin kinh doanh công khai; có giới hạn 30 lần/phút |
| A9b | QR ở `/tai-app` lấy Host khi chưa đặt `PUBLIC_URL` | Phản hồi `no-store`, chỉ ảnh hưởng chính người gửi; hướng dẫn triển khai ghi phải đặt `PUBLIC_URL` |
| A11 | Người đăng ký chưa tự yêu cầu xóa được | Chính sách ghi kênh liên hệ; admin hệ thống xóa được; chờ luật sư |
| A12 | Trang công khai có id người dùng tuần tự | Chỉ là khóa hiển thị; số giấy phép, giờ làm là thông tin bắt buộc công khai |
| B6 | Mã QR phụ thuộc Host | Như A9b |
