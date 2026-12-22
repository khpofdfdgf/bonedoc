# Trang tải app người bệnh (`/tai-app`) và bố cục máy tính của `/app`

Đợt 6, nhóm APP. Mô-đun nền tảng `platform/modules/getapp.js`, giao diện `web/src/site/getapp/*`.

## API công khai (không đăng nhập, giới hạn 30 lần/phút/IP, dùng chung hai đường dẫn)

| Đường dẫn | Trả về |
|---|---|
| `GET /api/platform/public/app-qr[?pk=MÃ]` | SVG mã QR (`image/svg+xml`) mở `<gốc>/app` (có `?pk=MÃ` khi mã hợp lệ) |
| `GET /api/platform/public/getapp[?pk=MÃ]` | `{ clinic: { code, name } \| null }` |

- Gốc địa chỉ: `PUBLIC_URL` nếu đúng dạng `http(s)://host[:port]`; không thì Host của yêu cầu nếu hợp lệ (`X-Forwarded-Proto: https` thì dùng https). Host không hợp lệ -> 400, không tạo QR. QR không bao giờ chứa địa chỉ nào khác. Nên đặt `PUBLIC_URL` khi chạy thật.
- `pk` sai, không có hoặc phòng khám `suspended`/`closed`/`locked`: trả y như không có `pk` (không lộ phòng khám có tồn tại hay không). Chỉ trả mã và tên.
- SEO: dùng mặc định của `core/site-html.js` cho phần `getapp`.

## Cách cài app (PWA)

- Android (Chrome): menu ba chấm -> Cài đặt ứng dụng / Thêm vào Màn hình chính.
- iPhone/iPad (Safari): Chia sẻ -> Thêm vào MH chính. Chỉ Safari cài được.
- Máy tính (Chrome/Edge): biểu tượng cài trên thanh địa chỉ.
- Nút "Cài app" trên `/tai-app` chỉ hiện nếu trình duyệt phát `beforeinstallprompt`. Sự kiện này chỉ có khi trang nằm trong phạm vi manifest (`scope: /app`), nên ở `/tai-app` thường không có. Quyết định: nút chính là "Mở app để cài hoặc dùng ngay" dẫn sang `/app`, nơi thẻ "Cài app" trên trang chủ dùng sự kiện đó.
- Hệ điều hành tự nhận từ User-Agent (iPadOS giả Mac được nhận bằng màn hình cảm ứng); người dùng bấm đổi được.

## Giới hạn PWA trên iOS

- Thông báo đẩy cần iOS 16.4 trở lên và phải mở app từ biểu tượng ở màn hình chính.
- Không có sự kiện cài đặt tự động, chỉ hướng dẫn thủ công.
- Trình duyệt khác Safari trên iPhone không cài được. Có thể bị xóa dữ liệu web nếu không dùng nhiều tuần.
- Bản Google Play / App Store: đang chuẩn bị (cần tài khoản nhà phát triển của chủ phần mềm). Trang ghi rõ, không có nút cửa hàng.

## Bố cục máy tính của `/app`

Chỉ CSS (`web/src/patient/patient.css`, khối `@media (min-width: 1024px)`, mọi luật bắt đầu bằng `body.pa` để không ảnh hưởng app nhân viên `/m` dùng chung tệp này):
điều hướng cố định bên trái (240 px, có tên Bonedoc), nội dung tối đa 1040 px (1160 px từ 1440 px), thẻ trang chủ dạng lưới, nội dung các màn hình khác tối đa 760 px, hộp thoại ở giữa. Dưới 1024 px giữ nguyên như điện thoại.

## Kiểm thử

`tests/site-app.test.js`; kịch bản `scripts/ui-flows/siteapp.js` (xem đầu tệp để biết lệnh chạy).
