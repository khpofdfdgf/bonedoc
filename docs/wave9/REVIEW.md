# Đợt 9 (trang SEO, hướng dẫn sử dụng, hoàn thiện tính năng, cấu hình): rà soát bảo mật độc lập và việc đã sửa

Lượt 9a có 8 nhóm (PM, PK, HD, CH, HR, QL, GH, CT), lượt 9b có 8 nhóm (HD-A..D, KB, PD, KT, TG). Sau đó hai người rà soát độc lập, chỉ đọc mã và chạy thử
trong thư mục tạm: (A) trang công khai và nội dung người dùng soạn (Markdown, trang web phòng khám, bài viết, hướng dẫn, khảo sát, chuyển hướng, bộ nhớ đệm);
(B) cấu hình, PDF, sao lưu và bộ chạy định kỳ, email, giao thuốc, DICOM, tải ảnh khi mất mạng, mã hóa nhân sự, tệp triển khai.
Tìm thấy 33 vấn đề: 2 mức Cao (A-1 treo máy chủ bằng một tiêu đề Markdown; B-1 tác vụ Windows chạy bằng SYSTEM mà thư mục ai cũng ghi được).
Không có lỗi lộ dữ liệu người bệnh ra trang công khai, không có XSS qua Markdown, không có chuyển hướng mở. Mọi lỗi đã sửa hoặc có quyết định ghi dưới đây.
Test hồi quy: `tests/md.test.js`, `tests/w9-review.test.js`, `tests/w9-fix-o.test.js`, `tests/hr_w9fix.test.js` và các ca "FX-I" trong test CĐHA, giao thuốc, thiết lập.

## Điều phối sửa khi ghép các nhóm

| # | Vấn đề | Sửa | Kiểm thử |
|---|---|---|---|
| C-1 | Cấu hình theo chi nhánh (`PUT /api/adm/config/branch/:id`) chỉ kiểm độ dài, ghi dở khi một ô sai | Cùng bộ kiểm kiểu với cấu hình chung (`modules/setup/config-schema.js`), kiểm hết các ô rồi mới ghi, lỗi báo đúng ô | `admin`, `setup` |
| C-2 | Quản trị khu vực đổi được phạm vi ký của bác sĩ đọc phim đối tác (ca mọi chi nhánh) | `PUT /api/imaging/reader-scopes/:id` cần quản trị toàn phòng khám như mọi thay đổi tài khoản đối tác (Đợt 5, A2); trang Người dùng có nút "Phạm vi đọc phim" | `w5-sec-img` |
| C-3 | Đăng xuất app `/m` không xóa ảnh CĐHA đang chờ gửi trên máy dùng chung | Đăng xuất hỏi cả số tệp ảnh chờ và xóa hàng chờ ảnh (`clearAll`) | kịch bản `mcd` |
| C-4 | Phòng khám chưa chấp nhận DPA không ẩn được việc thiết lập | `setup` vào `DPA_FREE` (chỉ ghi cờ ẩn việc) | `setup` |
| C-5 | Nút "?" của 6 app `/m` và app Giao hàng mở bài chấm công / giao thuốc lạnh thay vì bài của app | Bỏ `apps:` khỏi các bài chuyên đề, bài app đứng trước | `guide-coverage`, thử `go` trên máy thật |

## Đã sửa sau rà soát: phạm vi A (trang công khai)

| # | Mức | Vấn đề | Sửa | Kiểm thử |
|---|---|---|---|---|
| A-1 | Cao | Tiêu đề Markdown có nhiều dấu cách ở cuối làm biểu thức chính quy chạy thời gian lập phương: một tin 5000 ký tự treo máy chủ 11 giây mỗi lượt xem | Biểu thức tiêu đề tuyến tính, dấu `#` đóng cắt ngoài biểu thức (dòng 190000 ký tự: 1 ms) | `md` |
| A-2 | Vừa | Trang HTML công khai (`/pk/<MÃ>`, khảo sát...) không giới hạn tần suất, mỗi lượt mở CSDL phòng khám và dựng lại Markdown | 240 lượt / phút theo IP (IPv6 gộp /64), 429 + `Retry-After`; bộ nhớ đệm kết quả dựng Markdown của trang phòng khám | `w9-review` |
| A-3 | Vừa | Mọi giới hạn theo IP ở trang công khai dùng IP thô: IPv6 đổi địa chỉ trong dải /64 vượt được; bơm mã dùng thử làm hết trần mã chung, người bệnh không nhận được mã đăng nhập | `ipBucket` ở cổng SMS, đăng ký dùng thử, hướng dẫn, trang web phòng khám, khảo sát; mã dùng thử có trần riêng (`SMS_TRIAL_OTP_DAILY_MAX`, mặc định 1/5 trần chung) | `w9-review` |
| A-4 | Vừa | Bài vận hành và quản trị hệ thống (tên tài khoản `sysadmin`, tên tệp khóa, nơi để nhật ký) nằm trên `/huong-dan` công khai, vào sitemap | Nhóm `van-hanh`, `quan-tri-he-thong` là nội bộ: trang công khai 404 + noindex, không có trong API công khai và sitemap; đọc trong `/platform` mục "Hướng dẫn" (API chỉ sysadmin); nút "?" của `/platform` mở ngay trong cổng | `guide`, kịch bản `pl`, `hd9` |
| A-5 | Thấp | Chưa có mã SMS xác nhận thì vài IP làm đầy trần 200 đăng ký dùng thử mỗi ngày | Không có mã thì trần 30 (`trial_daily_max_no_otp`) | `w9-review` |
| A-6 | Thấp | Đồng ý đăng ảnh người hành nghề chỉ là một cờ, không chứng minh được ai ghi nhận | Máy chủ ghi người bật, lúc bật, ghi chú văn bản đồng ý; audit bật / tắt; trình soạn hiện "Đã ghi nhận đồng ý bởi ... lúc ..." | `site-clinic`, kịch bản `sitepk` |
| A-7 | Thấp | Cụm từ cấm trong quảng cáo khám chữa bệnh chỉ cảnh báo | Tham số `site.banned_phrases_block` (mặc định tắt, chờ luật sư): bật thì xuất bản 409 nêu từng cụm | `site-clinic` |
| A-8 | Thấp | Ảnh bài viết đã gỡ còn trong bộ đệm 24 giờ | `max-age=300` | `blog` |
| A-9 | Thấp | Nội dung dựng sẵn quá 300000 ký tự bị cắt giữa thẻ | Quá dài thì bỏ hẳn (React vẫn vẽ trang), ghi nhật ký | đọc mã |
| A-10 | Thấp | `robots.txt` chặn ảnh chia sẻ dưới `/api/` | `Allow` cho `/api/public/site/media/` và `/api/platform/public/posts/media/` | `w9-review` |
| A-11 | Thấp | Mã thừa đọc `X-Forwarded-For` ở trang web phòng khám và khảo sát | Dùng `q.ip` (lõi đã xử lý `TRUST_PROXY`) | `w9-review` |
| A-12 | Thấp | Phòng khám một khu vực: người có quyền `site.manage` (mặc định gồm quản lý) xuất bản được trang | Giữ: chủ phòng khám thu hồi được quyền này theo từng người; mọi lần xuất bản có audit (quyết định Đợt 6) | |

## Đã sửa sau rà soát: phạm vi B (cấu hình, PDF, sao lưu, DICOM)

| # | Mức | Vấn đề | Sửa | Kiểm thử |
|---|---|---|---|---|
| B-1 | Cao | `install-service.ps1`: tác vụ chạy bằng SYSTEM, thư mục ứng dụng kế thừa quyền ghi của người dùng thường: người dùng máy sửa được mã chạy bằng SYSTEM | Khóa quyền bằng SID: ứng dụng chỉ SYSTEM + Administrators ghi, Users chỉ đọc; dữ liệu và nhật ký chỉ SYSTEM + Administrators; nhật ký ở `<AppDir>\logs`. Vẫn chạy bằng SYSTEM (tài khoản riêng cần mật khẩu do người quản trị giữ), rủi ro còn lại ghi ở `docs/VAN_HANH.md` | `w9-fix-o` |
| B-2 | Vừa | systemd không đặt `UMask`: CSDL và bản sao tạm không mã hóa lúc sao lưu đọc được bởi người dùng khác | `UMask=0077`, `StateDirectoryMode=0700` và hardening an toàn với Node; thư mục sao lưu 0700; dọn `*.plain.tmp` cũ | `w9-fix-o` |
| B-3 | Vừa | Bản sao lưu tự động hỏng vẫn gọi dọn bản cũ: bản tốt bị xóa, bản hỏng được giữ | Bản hỏng bị xóa, chỉ dọn bản cũ sau khi bản mới qua kiểm tra | `w9-fix-o` |
| B-4 | Vừa | Phiếu lương chụp số tài khoản ngân hàng đầy đủ dạng chữ thường (cột gốc đã mã hóa) | Phiếu chỉ giữ số che `****1234` (cả phiếu cũ); tệp chuyển lương đọc số đầy đủ từ hồ sơ nhân viên | `hr_w9fix` |
| B-5 | Vừa | Email phiếu lương gửi lỗi vẫn bị đánh dấu đã báo, không bao giờ gửi lại | Chỉ đánh dấu sau khi gửi được | `hr_w9fix` |
| B-6 | Vừa | DICOM không nén khai báo hàng triệu khung làm trình duyệt hết bộ nhớ | Tối đa 5000 khung, giải khung lười; máy chủ từ chối tệp quá lớn | `dicom-parse` |
| B-7 | Vừa | PNG / JPEG khai báo 60000x60000 làm tab nhân viên hết bộ nhớ | Máy chủ đọc kích thước khi hoàn tất, từ chối quá 100 triệu điểm ảnh; trình xem kiểm trước khi giải | `imaging-partner`, `dicom-parse` |
| B-8 | Vừa | Mật khẩu phiếu lương mặc định là 6 số cuối CCCD (1 triệu khả năng) và đi trên URL (nằm trong nhật ký proxy) | Người dùng tự đặt mật khẩu (8-128 ký tự, có chữ và số) gửi bằng POST; GET có `password` / `protected` trả 400; Caddy / nginx không ghi query nhạy cảm | `hr_w9fix`, `w9-fix-o`, kịch bản `mhr` |
| B-9 | Vừa | Cảnh báo sao lưu dùng chung hạn mức email với thư khác: hết hạn mức thì chủ không biết sao lưu lỗi | `backup_alert` không bị hạn mức chung chặn (vẫn giới hạn theo địa chỉ và 50 thư / phòng khám / ngày); gửi lỗi thì ghi `email-failed` | `w9-fix-o` |
| B-10 | Thấp | Cảnh báo quản trị chỉ ghi "mock-sent", không gửi | Gửi thật tới `alert_email` qua cổng email; trạng thái `email-sent` / `mock-sent` / `email-failed` / `not-sent` (Zalo chưa có cổng) | `w9-fix-o`, `admin` |
| B-11 | Thấp | Cấu hình giao thuốc không có cận trên: mã nhận hàng có thể không giới hạn lần sai, hiệu lực gần vĩnh viễn | Cận `otp_max_wrong`, `max_attempts`, `otp_max_sends` 1-10, `otp_ttl_minutes` 1-1440 (mặc định đang là 1440), `overdue_hours` 1-720; giá trị cũ ngoài cận bị kẹp | `delivery` |
| B-12 | Thấp | Báo cáo CĐHA nộp dạng PDF bởi nhân viên đối tác: tên và CCHN người ký do người nộp tự nhập | Màn phòng khám ghi rõ "chữ ký chưa được xác thực trong phần mềm"; nhận kết quả phải xác nhận đã kiểm tên và CCHN trên tệp (`confirm_pdf_signer`), có audit | `imaging-partner`, kịch bản `cdha` |
| B-13 | Thấp | Hàng chờ ảnh CĐHA còn trên máy sau khi phiên hết hạn | Không xóa ngay (người ở nơi mất sóng sẽ mất việc); phiên hết hạn quá 8 giờ thì xóa khi mở lại app; giữ hạn 24 giờ | `ct9` |
| B-14 | Thấp | Bộ giải JPEG Lossless coi tệp cụt là thành công, cấp phát theo kích thước khai báo trước khi so với DICOM | Báo lỗi khi gặp marker lúc cần bit; so kích thước SOF với DICOM trước khi cấp phát | `ct9` |
| B-15 | Thấp | Mã số thuế người phụ thuộc không mã hóa | `hr_dependants.tax_code` vào `ENCRYPTED` | `hr_w9fix` |
| B-16 | Thấp | Quản trị không phải chủ ẩn được việc an toàn (2FA của chủ, sao lưu) khỏi danh sách thiết lập | Chỉ chủ ẩn được việc nhóm an toàn (403) | `setup` |
| B-17 | Thấp | Mở danh sách lịch báo cáo (GET) tự chạy mọi lịch đến hạn | Bỏ; chạy tay bằng `POST run-due`; bộ chạy định kỳ lo phần tự động | `w9-fix-o` |
| B-18 | Thấp | Link trong email phiếu lương là đường dẫn tương đối | Dùng `reception.public_url` / `PUBLIC_URL` (https) | `hr_w9fix` |
| B-19 | Thấp | Tên báo cáo (do quản lý đặt) chèn được chữ giống tin giả mạo vào email | Thân thư chỉ giữ chữ, số và vài dấu an toàn; tên giống URL / email bị từ chối | `w9-fix-o` |
| B-20 | Thấp | Kịch bản chép bản sao lưu ra ngoài gộp mọi phòng khám vào một thư mục | Giữ `tenants/<MÃ>/backups/...`; nhắc lệnh dọn bản cũ ở máy xa | `w9-fix-o` |
| B-21 | Thấp | JPEG cụt trong PDF ném lỗi tiếng Anh (500) | Kiểm biên, lỗi tiếng Việt | `hr_w9fix` |

## Còn lại, cần người quyết hoặc thử trên máy thật

- Chạy `deploy/windows/install-service.ps1` trên máy Windows thật (quyền Administrator) và kiểm `icacls`; cài `deploy/bonedoc.service` trên Linux và kiểm quyền thư mục; thử cấu hình nhật ký của Caddy (2.4 trở lên) và nginx.
- Luật sư: bật `site.banned_phrases_block` mặc định hay không; mẫu văn bản đồng ý đăng ảnh; mẫu SMS `refill_remind`; các khóa `docs/legal-keys/wave9_*.json`, `wave9b_*.json`.
- Mã nhận hàng: giữ hiệu lực 24 giờ (mặc định hiện nay) hay hạ xuống 1 giờ.
- Phiếu lương HTML / PDF đã gửi trước Đợt 9 vẫn mở được bằng 6 số cuối CCCD; tệp đã gửi không thu hồi được.
- Thử trên điện thoại thật: thông báo đẩy giờ uống thuốc, hàng chờ ảnh khi mất mạng và hết phiên.
