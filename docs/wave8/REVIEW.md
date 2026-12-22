# Đợt 8 (đăng nhập bằng email hoặc SĐT, thông báo qua app): rà soát bảo mật độc lập và việc đã sửa

Ba nhóm làm song song (PA: app người bệnh; ST: phần mềm nhân viên + trang email của admin hệ thống; NT: thông báo qua app ở phòng khám),
trên nền cổng email dùng chung (`platform/modules/email.js`). Sau đó hai người rà soát độc lập, chỉ đọc mã và chạy thử trong thư mục tạm:
(A) đăng nhập, mật khẩu, mã qua email, migrate bảng tài khoản, đăng nhập nhân viên; (B) thông báo qua app, SMS dự phòng, mã nhận thuốc, CRM kênh app.
Không có lỗi mức Cao: không chiếm được tài khoản, không vượt được bước xác nhận lại, không chèn được tiêu đề thư, mã không dùng lại giữa các mục đích.

## Điều phối sửa trước khi rà soát

| # | Vấn đề | Sửa | Kiểm thử |
|---|---|---|---|
| C-1 | `app_only` làm đơn thuốc của người chưa có app không giao được (nhận hàng trả 409) | Mã nhận thuốc là mã xác nhận: chưa có app thì luôn SMS, kể cả `app_only`; app không nhận giữa chừng thì SMS dự phòng | `app-notify` |
| C-2 | Nhân viên chỉ tự sửa email / SĐT qua API, không có màn hình | Nút "Email, số điện thoại đăng nhập" ở thanh trên (`GET` / `POST /api/auth/contact`, cần mật khẩu hiện tại); đối tác không có nút | `staff-login`, kịch bản `staffid` |
| C-3 | Tạo phòng khám: email liên hệ thành email đăng nhập của chủ mà không kiểm dạng, không kiểm trùng | Kiểm dạng trước khi tạo gì (không để lại phòng khám dở), kiểm trùng khi tạo chủ | `platform` |
| C-4 | Sự cố khi đưa lên máy thử: thư mục `~/.clinic` (tệp khóa chủ) bị chuyển vào Thùng rác lúc 13:20; lần chạy sau máy tự tạo khóa MỚI, không mở được dữ liệu cũ (lỗi "unable to authenticate data") | Lấy lại tệp khóa từ Thùng rác, trả dữ liệu về bản sao lưu ngay trước đó. Sửa mã: `createPlatform` thử mở khóa dữ liệu của một phòng khám, khóa không khớp thì DỪNG với lời rõ (nêu nguồn khóa, nhắc xem Thùng rác) trước khi mô-đun nào ghi; tự tạo khóa mới thì báo đường dẫn tệp | `key-guard` |

## Đã sửa sau rà soát

| # | Mức | Vấn đề | Sửa | Kiểm thử |
|---|---|---|---|---|
| AU1 | Vừa | Thêm SĐT / email vào tài khoản: lỗi 409 "đã thuộc tài khoản khác" trả trước khi gửi mã, không dính giới hạn: dò được SĐT nào đã có tài khoản app | `contact/otp` cùng đường và cùng phản hồi cho mọi định danh; 409 lời chung chỉ ở `contact/verify` sau khi mã đúng; giới hạn theo tài khoản 5 / giờ, 10 / ngày, theo dải IP 15 / giờ | `pa-notify-sec`, `pa-auth` |
| AU2 | Vừa | Kẻ xấu xin mã cho SĐT / email nạn nhân mỗi phút: nạn nhân bị 429 và mã nạn nhân đang có bị vô hiệu | Giới hạn theo (mục đích, định danh, dải IP) 3 / 10 phút và (mục đích, định danh) 8 / giờ; mã mới không vô hiệu mã cũ còn hạn (giữ tối đa 3); dùng một mã thì các mã còn lại hết hiệu lực. Cho cả SMS và email | `pa-notify-sec` |
| AU3 | Vừa | Hạn mức mã email cả hệ thống bị cạn bằng ~20 IP hoặc một dải IPv6; địa chỉ `+tag` gửi thư rác tới cùng hộp thư | `core/ipbucket.js`: IPv6 gộp /64, `::ffff:a.b.c.d` là IPv4; khóa đếm email bỏ `+tag` và dấu chấm gmail; cảnh báo ở 80% hạn mức, `status()` trả `otp_today`, `near_limit` | `pa-notify-sec`, `email` |
| NF2 | Vừa | Mã nhận thuốc qua app còn giữ ở hộp tin thử khi máy chủ không đặt production (vd. HTTP nội bộ) dù SMS chạy thật: người có quyền cấu hình giao hàng đọc được mã | Chỉ giữ mã khi không chạy thật VÀ cổng SMS chưa chạy thật, cho cả nhánh app và SMS | `app-notify`, `sms-tenant` |
| NF3 | Vừa | Hồ sơ đã gộp: liên kết app nằm ở hồ sơ phụ nên tin nhắc cho hồ sơ chính đi SMS, hoặc bị bỏ khi `app_only` | `notifyPatient` nhận `patientIds` (mọi hồ sơ đã gộp); mọi nơi gọi truyền `patientIds(db, id)`; mã nhận thuốc xét cùng cách | `app-notify`, `pa-notify-sec` |
| NF4 | Vừa | Khuyến mãi qua app chuyển sang kênh dự phòng email / Zalo / SMS không cổng mà mất dòng từ chối nhận | Dự phòng tin quảng cáo (trừ app và SMS có cổng tự thêm) có dòng từ chối | `app-notify` |
| NF5 | Vừa | Người bệnh không tự rút đồng ý nhận tin khuyến mãi được (Luật 91/2025/QH15, Nghị định 356/2025/NĐ-CP) | Tài khoản > "Tin khuyến mãi" và nút dưới tin khuyến mãi; phòng khám ghi rút đồng ý (nguồn `patient_app`), hủy tin khuyến mãi còn chờ, vẫn gửi tin chăm sóc; tin khuyến mãi không đẩy thông báo | `app-notify`, `pa-notify-sec`, kịch bản `pamk` |
| AU4 | Thấp | Khóa theo tài khoản (nhân viên) làm lộ hai định danh cùng một tài khoản (429 khác 401) | Chỉ khóa tài khoản bị chạm thì trả 401 như sai mật khẩu (vẫn chạy kiểm giả) và đếm theo chuỗi nhập | `staff-login` |
| AU5 | Thấp | Nhân viên đặt SĐT trùng tên đăng nhập toàn số của người khác: người kia mất cách đăng nhập bằng tên | Tên đăng nhập đúng y được thử trước; SĐT trùng tên đăng nhập người khác và tên toàn số trùng SĐT có sẵn đều 409 | `staff-login` |
| AU6 | Thấp | Admin / chủ tự đổi email / SĐT của chính mình ở trang quản trị không cần mật khẩu | `PUT /api/users/:id` cho chính mình mà email / SĐT thật sự đổi thì 403, chỉ đổi qua màn có mật khẩu; ô bị khóa ở dòng của mình | `staff-login` |
| AU7 | Thấp | Tài khoản có cả SĐT và email được 10 lần sai mật khẩu thay vì 5 | Đếm thêm theo tài khoản; lỗi chung như sai mật khẩu | `pa-notify-sec` |
| AU8 | Thấp | Đoán mã 6 số: 50 lần / ngày / định danh, không có khóa tích lũy | Thêm 15 lần sai / ngày, 40 lần / 7 ngày mỗi (định danh, mục đích); đăng nhập bằng mật khẩu không bị bộ đếm này chặn | `pa-notify-sec` |
| AU9 | Thấp | Phiên bị chiếm đặt mật khẩu / thêm định danh mà chủ tài khoản chỉ được báo trong app | Email `security_notice` tới email đã xác minh (đổi / bỏ email thì báo email cũ); không chứa địa chỉ mới. SMS báo thay đổi chưa làm (cần đăng ký mẫu) | `pa-notify-sec` |
| AU10 | Thấp | Mật khẩu người bệnh 8 ký tự, không chặn mật khẩu phổ biến | Danh sách chặn ~150 mật khẩu (có kiểu Việt), không chứa 6 số liền của SĐT hoặc phần trước @ của email | `pa-notify-sec` |
| NF1 | Thấp | `notifyPatient` thiếu mã phòng khám thì ghi vào tài khoản có cùng `patient_id` ở phòng khám khác | Thiếu mã phòng khám: trả 0, không ghi, cảnh báo một lần | `pa-notify-sec` |
| NF6 | Thấp | Tin "sắp đến lượt" trong app có tên phòng (vd. "Phòng Tâm thần" lộ loại khám) | Bỏ tên phòng khỏi tin app | `app-notify` |
| NF7 | Thấp | Lỗi tạm khi gửi app làm mất tin "sắp đến lượt"; CRM đánh lỗi ngay | Thử lại tối đa 3 lần (sắp đến lượt), CRM dời 5 phút tối đa 3 lần | `app-notify` |
| NF8 | Thấp | Đơn giao cho người nhà mà mã nhận thuốc vào app người bệnh | Chỉ dùng app khi không có SĐT người nhận hoặc SĐT người nhận trùng SĐT hồ sơ | `app-notify` |
| NF9 | Thấp | Khảo sát kênh app vẫn cần SĐT và đường dẫn tuyệt đối | Kênh app dùng `app:<id>`, cho đường dẫn tương đối (SMS qua cổng mà thiếu địa chỉ công khai vẫn 409) | `app-notify` |
| NF10 | Thấp | `app_only` với khách đặt online lần đầu ghi lý do gây hiểu nhầm | Lý do riêng "Khách chưa có hồ sơ"; trang Tái khám cảnh báo khi chọn `app_only` | `app-notify` |
| NF11 | Thấp | Cài đặt kênh cả phòng khám chỉ cần vai quản lý một khu vực; audit thiếu giá trị cũ; `notify` gửi cho tài khoản đã khóa; lọc SVG lỏng | Chỉ chủ hoặc người quản lý mọi khu vực; audit cũ + mới; bỏ qua tài khoản không `active`; `Svg` chỉ nhận SVG máy chủ tạo, lọc chặt (`web/src/patient/svgsafe.mjs`) | `app-notify`, `pa-notify-sec` |
| AU14 | Ghi nhận | `DEV_OTP` đi cùng cổng email thật, `EMAIL_MOCK_OK` khi chạy thật | Cảnh báo khi khởi động; `status()` có `mock_ok` | (mã) |

## Ghi nhận, chưa sửa (có lý do)

| # | Vấn đề | Lý do / kế hoạch |
|---|---|---|
| AU11 | Khóa theo IP ảnh hưởng mạng chung; quên `TRUST_PROXY=1` sau reverse proxy thì mọi người chung một IP | Ghi ở README và `docs/VAN_HANH.md` (Đợt 9); trang "Cấu hình hệ thống" Đợt 9 kiểm `TRUST_PROXY` |
| AU12 | `scryptSync` chặn vòng lặp sự kiện khi nhiều người đăng nhập cùng lúc | Đã có giới hạn tần suất; chuyển sang `scrypt` bất đồng bộ cần đổi lõi `core/crypto.js` và mọi nơi gọi: để đợt sau |
| AU13 | `users.email` của nhân viên lưu rõ; `GET /api/users` trả SĐT rõ cho quản lý / nhân sự | Đợt 9 nền: mã hóa `users.email` + mã băm để tìm (như SĐT) |
| NF11 | Thu hồi liên kết không xóa thông báo cũ của phòng khám đó; hộp thư hiện cả tin của hồ sơ người nhà | Đúng thiết kế tài khoản gia đình; ghi ở `docs/modules/patient.md` |
| NF11 | Giờ yên tĩnh gộp thông báo đẩy, mã nhận thuốc vào hộp thư ngay nhưng chuông bị hoãn | Đúng quy định giờ yên tĩnh; người giao gọi điện khi người nhận chưa thấy mã |

## Điểm đã kiểm và thấy ổn (tóm tắt)

- Đăng nhập bằng mã / mật khẩu không lộ tài khoản có tồn tại (lời lỗi, mã trạng thái, thời gian chạy kiểm mật khẩu giả).
- Mã OTP gắn mục đích (đăng nhập / xác nhận lại / xác minh), mã email không dùng cho SĐT và ngược lại.
- SMTP: kiểm chứng chỉ TLS, STARTTLS không hạ cấp, không chèn được tiêu đề (CRLF), dot-stuffing đúng, mật khẩu SMTP không vào nhật ký / trạng thái / lỗi.
- Migrate `pa_accounts` trên bản sao dữ liệu thật: giữ đủ 2 tài khoản, 3 hồ sơ, 3 phiên; `foreign_key_check` 0 lỗi; chạy lại lần 2 không đổi gì.
- Audit không ghi chuỗi nhập, email, SĐT; 2FA vẫn bắt khi đăng nhập bằng email / SĐT.
- Thông báo đẩy trung tính; nội dung tin app không có chẩn đoán, kết quả, lý do khám; SMS dự phòng giữ đúng mẫu; khuyến mãi qua app kiểm đồng ý lúc xếp và lúc gửi.

## Kết quả kiểm thử

- `scripts/test-all.js` sau khi sửa: 46/47 phần đạt, 834/836 ca kiểm thử. Hai ca lỗi ở `tests/wp-patient-push.test.js` vì test gọi `notify` không có
  `tenant_code` (đúng hành vi mới của NF1): sửa test, chạy lại 12/12 cùng `zalobot`. Sửa thêm một test chập chờn ở `tests/zalobot.test.js`
  (tìm chữ "hi" trong bản mã base64 ngẫu nhiên; nay kiểm bằng giải mã). Kịch bản `pamk` chạy riêng: 3 bước đạt.
- Tệp test mới: `tests/pa-auth.test.js`, `tests/pa-notify-sec.test.js`, `tests/staff-login.test.js`, `tests/app-notify.test.js`, `tests/email.test.js`.
- Kịch bản giao diện mới: `paauth` (app người bệnh: email, mật khẩu, thêm SĐT), `staffid` (máy tính bằng email, /m bằng SĐT, màn email / SĐT đăng nhập), `pamk` (ngừng nhận tin khuyến mãi).
