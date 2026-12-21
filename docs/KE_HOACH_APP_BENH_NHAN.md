# Kế hoạch: app bệnh nhân, liên kết hồ sơ, chia sẻ giữa phòng khám, Zalo, app theo vai trò

Ngày lập: 21/12/2026. Trạng thái: **đề xuất, chờ chủ dự án duyệt** (mục 12). Chưa viết mã.

## 0. Tóm tắt

Một **tài khoản bệnh nhân dùng chung cho mọi phòng khám trên nền tảng**. Bệnh nhân đặt khám, nhận kết quả, đơn thuốc,
nhắc tái khám, nhắc uống thuốc trên app hoặc Zalo. Hồ sơ vẫn nằm ở CSDL riêng của từng phòng khám. Nền tảng chỉ giữ
danh tính, liên kết và lựa chọn chia sẻ của bệnh nhân. Khi bệnh nhân đang khám ở phòng khám B và đã bật chia sẻ,
bác sĩ B thấy **tóm tắt** (dị ứng, tiền sử, thuốc đang dùng) từ phòng khám A trong đúng lượt khám đó. Mỗi lần xem
đều ghi nhật ký và bệnh nhân xem được.

Nhân viên mỗi vai trò có một app riêng trên điện thoại hoặc máy tính bảng (KTV, bác sĩ, điều dưỡng, dược sĩ, tiếp tân,
giao hàng, chủ). Tất cả dùng chung một mã nguồn React đã có, cài như app (PWA). App bệnh nhân chạy thêm trong Zalo (Mini App).

| Mục tiêu kinh doanh | Cách đo | Mục tiêu thử (phòng khám PK001, 3 tháng) |
|---|---|---|
| Giảm bỏ hẹn | tỷ lệ lịch hẹn không đến | giảm 30% |
| Tăng quay lại tái khám | tỷ lệ tái khám đúng hẹn | tăng 15 điểm % |
| Giảm tải quầy tiếp đón | % lượt khám đăng ký trước trên app/Zalo | 25% |
| Giữ chân bệnh nhân | % bệnh nhân đã liên kết tài khoản | 40% |
| An toàn kê đơn | số lần cảnh báo tương tác có dùng thuốc từ phòng khám khác | theo dõi, chưa đặt mục tiêu |

Các con số là mục tiêu đề xuất để thử, đo ở phòng khám thí điểm rồi chỉnh.

## 1. Tư duy kinh doanh

| Bên | Trả tiền? | Được gì | Ta cần gì từ họ |
|---|---|---|---|
| Phòng khám (khách hàng chính) | Có, thuê bao | Thêm lịch hẹn, ít bỏ hẹn, bệnh nhân quay lại, quầy nhẹ, đúng luật (bệnh án điện tử, đơn thuốc điện tử, dữ liệu cá nhân) | Gói thuê bao, phí tin nhắn |
| Bệnh nhân | Không | Đặt khám nhanh, một hồ sơ cho nhiều phòng khám, nhắc thuốc, giao thuốc, xem kết quả | Dùng app, đồng ý chia sẻ |
| Đối tác (nhà thuốc, xét nghiệm, giao hàng) | Theo giao dịch | Đơn hàng, kết nối | Phí dịch vụ giao hàng, phí kết nối |

**Vòng tăng trưởng của nền tảng:** bệnh nhân dùng app ở phòng khám A -> đi khám phòng khám B cũng trên nền tảng
-> hồ sơ đi theo (khi đồng ý) -> bác sĩ B kê đơn an toàn hơn -> bệnh nhân thích phòng khám trên nền tảng
-> phòng khám khác muốn tham gia. Đây là lợi thế khó sao chép: dữ liệu và thói quen của bệnh nhân nằm trên nền tảng.

**Không làm:** bán dữ liệu, quảng cáo nhắm theo bệnh, hoa hồng gắn với việc kê đơn. Ba việc này phạm luật hoặc làm mất lòng tin.

## 2. Hệ sinh thái app theo vai trò

| App | Người dùng | Thiết bị | Việc chính |
|---|---|---|---|
| App bệnh nhân (web cài như app + Zalo Mini App) | Bệnh nhân, người nhà | Điện thoại | Chọn phòng khám, đặt khám, lấy số, xem đến lượt, kết quả, đơn thuốc, nhắc thuốc, tái khám, thanh toán, giao thuốc, chia sẻ hồ sơ |
| Zalo OA + chatbot | Bệnh nhân | Zalo | Đặt lịch bằng chat, nhắc lịch, báo đến lượt, báo có kết quả, nhắc tái khám, link thanh toán, khảo sát |
| App bác sĩ | Bác sĩ | Máy tính bảng, điện thoại | Hàng chờ, khám nhanh, kê đơn (có thuốc từ phòng khám khác), ký số từ xa, hẹn tái khám |
| App KTV | Kỹ thuật viên xét nghiệm, CĐHA | Điện thoại, máy tính bảng | Danh sách việc, quét mã bệnh nhân/mẫu, chụp ảnh, nhập kết quả, báo giá trị nguy hiểm |
| App điều dưỡng | Điều dưỡng | Điện thoại | Sinh hiệu, phân loại, thủ thuật, tiêm |
| App tiếp tân + kiosk | Tiếp tân | Máy tính bảng, kiosk | Check-in bằng QR/CCCD, liên kết tài khoản, hàng chờ |
| App dược sĩ | Dược sĩ | Điện thoại, máy tính bảng | Hàng chờ phát thuốc, quét lô, đóng gói giao |
| App giao hàng (đã có) | Người giao | Điện thoại | Đơn cần giao, ảnh gói hàng, mã nhận, thu hộ |
| App chủ / quản lý | Chủ, quản lý | Điện thoại | Số liệu trong ngày, duyệt giảm giá/chi/hoàn tiền, cảnh báo |
| Cổng đối tác (đã có) | Nhà thuốc mua, vận chuyển | Web, điện thoại | Đặt hàng, công nợ, giao nhận |

**Công nghệ (đề xuất):**
- Một mã nguồn React (`web/`). Mỗi app là một "vỏ" riêng: trang chủ, thanh tab dưới, quyền theo vai trò. Cài lên máy
  như app (PWA: tệp manifest + service worker tự viết, không thêm thư viện), chạy ngoại tuyến ở chỗ cần.
- Thông báo đẩy: Web Push (Android; iPhone từ iOS 16.4 khi đã cài app vào màn hình chính). Ai không cài app thì nhận qua Zalo.
- App gốc iOS/Android (bọc bằng Capacitor) **chỉ làm sau**, khi cần: định vị nền cho người giao hàng, máy in/máy quét
  Bluetooth, hoặc cần có mặt trên App Store/Google Play.
- Máy chủ vẫn không dùng thư viện ngoài.

## 3. App bệnh nhân

### 3.1 Màn hình (5 tab dưới)

| Tab | Nội dung |
|---|---|
| Trang chủ | Lịch hẹn sắp tới, số thứ tự đang chờ (cập nhật trực tiếp), thuốc cần uống hôm nay, tái khám sắp đến, nút nhanh: Đặt khám, Quét QR, Thuốc của tôi |
| Đặt khám | Chọn phòng khám (gần tôi, đã khám, tìm theo chuyên khoa) -> dịch vụ/chuyên khoa -> bác sĩ -> giờ trống -> phiếu khai trước (lý do, triệu chứng, ảnh thẻ BHYT) -> xác nhận -> mã QR check-in |
| Hồ sơ | Các lượt khám theo phòng khám: chẩn đoán, đơn thuốc, kết quả (khi phòng khám đã phát hành), tài liệu PDF, hóa đơn; tóm tắt sức khỏe; chuyển hồ sơ người nhà |
| Thuốc | Thuốc đang dùng (từ đơn + tự khai), lịch uống, nhắc giờ, đánh dấu đã uống, đơn giao thuốc + theo dõi giao |
| Tài khoản | Hồ sơ cá nhân, người nhà, phòng khám đã liên kết, **chia sẻ & đồng ý**, **ai đã xem hồ sơ của tôi**, thanh toán, thông báo, yêu cầu xuất/xóa dữ liệu, hỗ trợ |

### 3.2 Luồng chính

1. **Đăng ký online / đặt khám:** như trang đặt lịch công khai đã có (`web/modules/reception_booking.html`) nhưng đã
   đăng nhập: không nhập lại họ tên, SĐT, ngày sinh; chọn được hồ sơ người nhà; khai triệu chứng trước. Phòng khám nhận
   vào danh sách lịch hẹn như hiện nay. Tùy phòng khám: đặt cọc online để giảm bỏ hẹn (cần chính sách hoàn tiền).
2. **Đăng ký khám tại chỗ:** bệnh nhân mở app, đưa mã QR cá nhân cho tiếp tân hoặc quét ở kiosk -> có ngay hồ sơ đã liên kết,
   lấy số, xem đến lượt trên app (dùng lại API theo dõi lượt đã có).
3. **Tái khám:** bác sĩ hẹn ngày tái khám (đã có) -> app + Zalo nhắc trước 3 ngày và 1 ngày -> bấm một lần để đặt đúng bác sĩ cũ
   -> quá hẹn thì vào danh sách gọi lại của tiếp tân (đã có `followups_recall`).
4. **Thuốc:** đơn thuốc đã ký hiện trên app với cách dùng; app tự tạo lịch uống theo liều; nhắc giờ (đẩy hoặc Zalo, bệnh nhân tự bật).
   Mua thêm: chỉ thuốc không kê đơn. Thuốc kê đơn hết thì đặt tái khám. Giao thuốc tận nhà chỉ sau khi dược sĩ phát (luật đã chốt ở đợt trước).
5. **Kết quả:** phòng khám chọn kết quả nào phát hành cho bệnh nhân (mặc định: sau khi bác sĩ duyệt). Kết quả bất thường
   nặng: không đẩy lên app trước khi bác sĩ báo trực tiếp.
6. **Thanh toán:** xem phiếu thu, trả bằng VietQR / cổng thanh toán, tải hóa đơn điện tử.

### 3.3 Đăng nhập và bảo mật cho bệnh nhân

- Đăng nhập bằng SĐT + mã OTP (SMS hoặc Zalo). Không mật khẩu. Sau này thêm passkey (vân tay/khuôn mặt của máy).
- Giới hạn gửi OTP, khóa tạm khi thử sai, cảnh báo đăng nhập máy mới, "đăng xuất mọi thiết bị".
- Xem việc nhạy cảm (kết quả, bật chia sẻ, duyệt xem hồ sơ đầy đủ) phải xác nhận lại bằng OTP hoặc passkey.
- Phiên của bệnh nhân tách hẳn phiên nhân viên (cookie riêng, API riêng `/api/patient/*`).

## 4. Tài khoản bệnh nhân và liên kết hồ sơ

### 4.1 Lưu ở đâu

Tài khoản bệnh nhân là của **nền tảng** (`data/platform.db`), vì một người đi nhiều phòng khám. Hồ sơ bệnh án vẫn ở CSDL
từng phòng khám, mã hóa bằng khóa riêng của phòng khám đó. Nền tảng **không sao chép bệnh án**.

| Bảng (platform.db) | Nội dung |
|---|---|
| `patient_accounts` | SĐT (mã hóa + băm để tìm), họ tên (mã hóa), ngày sinh, mức xác minh, trạng thái |
| `patient_profiles` | Bản thân và người nhà (con, bố mẹ): quan hệ, giám hộ |
| `patient_sessions`, `patient_otps`, `patient_devices` | Phiên, mã OTP, máy nhận thông báo đẩy |
| `patient_links` | Hồ sơ người -> (mã phòng khám, mã bệnh nhân tại phòng khám), cách liên kết, ai liên kết, trạng thái |
| `patient_consents` | Đồng ý chia sẻ: phạm vi, phòng khám nhận, kiểu (tự động trong lượt khám / một lần), hạn, phiên bản văn bản |
| `patient_access_log` | Ai (phòng khám, người dùng) xem gì của ai, khi nào, lý do, lượt khám nào. Chỉ thêm, không sửa |

Mức xác minh: **M0** đã xác nhận SĐT bằng OTP; **M1** tiếp tân đã đối chiếu CCCD tại quầy; **M2** (sau này) xác thực qua VNeID.
Chia sẻ hồ sơ đầy đủ yêu cầu M1 trở lên.

### 4.2 Ba cách liên kết (đáp ứng "khám trực tiếp rồi mới tạo tài khoản")

| Cách | Khi nào | Bước | Chống nhầm người |
|---|---|---|---|
| A. Bệnh nhân tự nhận hồ sơ | Khám xong mới cài app | Phiếu thu / đơn thuốc in mã QR "Nhận hồ sơ trên app" -> bệnh nhân quét -> OTP gửi tới **SĐT phòng khám đang lưu** -> nhập ngày sinh -> liên kết | Phải có cả OTP tới SĐT trong hồ sơ và ngày sinh đúng. Mã QR dùng một lần, hết hạn sau 30 ngày |
| B. Nhân viên đồng bộ | Bệnh nhân đã có tài khoản, đến khám | Tiếp tân bấm "Liên kết tài khoản" ở trang bệnh nhân -> quét QR cá nhân trên app bệnh nhân (hoặc tìm theo SĐT) -> bệnh nhân bấm đồng ý trên app -> liên kết, ghi M1 nếu đã xem CCCD | Bệnh nhân phải bấm đồng ý trên máy của mình. Không tự gộp chỉ theo tên |
| C. Đặt lịch trên app | Bệnh nhân mới đặt khám online | Khi check-in, tiếp tân xác nhận đúng người -> hồ sơ mới tạo đã liên kết sẵn | Như B |

- Trẻ em, người già: liên kết vào hồ sơ người nhà; tiếp tân kiểm tra giấy tờ quan hệ (giấy khai sinh...) khi liên kết lần đầu.
- Bệnh nhân xem và **hủy liên kết** bất cứ lúc nào. Phòng khám vẫn giữ bệnh án (nghĩa vụ lưu trữ của phòng khám), chỉ ngừng hiện trên app.
- Một hồ sơ phòng khám chỉ liên kết với một hồ sơ người. Phát hiện trùng thì đưa vào hàng chờ quản trị xử lý.

## 5. Chia sẻ giữa các phòng khám ("tự chia sẻ khi đang khám")

### 5.1 Ba mức chia sẻ

| Mức | Gồm | Khi nào | Cách đồng ý |
|---|---|---|---|
| 1. Tóm tắt tự động | Dị ứng, bệnh mạn tính / tiền sử, **thuốc đang dùng** (đơn còn hạn), tiêm chủng | Chỉ khi bệnh nhân **đang có lượt khám mở** ở phòng khám nhận; hết lượt khám (+24 giờ để hoàn tất ghi chép) thì hết quyền xem | Bệnh nhân bật sẵn trong app cho một số phòng khám hoặc cho "phòng khám tôi đang khám", hoặc bấm đồng ý khi check-in |
| 2. Hồ sơ đầy đủ một lần | Lượt khám, kết quả, ảnh CĐHA chọn lọc | Bác sĩ B bấm "Xin xem hồ sơ tại phòng khám A" | Bệnh nhân duyệt trên app/Zalo + OTP, hiệu lực vài giờ |
| 3. Khẩn cấp | Tóm tắt | Bệnh nhân bất tỉnh, cấp cứu | Bác sĩ ghi lý do; báo ngay cho bệnh nhân/người nhà và quản trị phòng khám A; rà soát sau |

**Mặc định là TẮT.** Dữ liệu sức khỏe là dữ liệu nhạy cảm: phải có đồng ý rõ ràng, theo từng mục đích
([Luật BVDLCN 91/2025](https://english.luatvietnam.vn/dan-su/law-on-personal-data-protection-law-no-91-2025-qh15-405135-d1.html),
hiệu lực 01/01/2026 cùng [NĐ 356/2025](https://www.vietnam-briefing.com/doing-business-guide/vietnam/company-establishment/vietnam-personal-data-privacy-law)).

### 5.2 Luồng mức 1 (trường hợp hay gặp nhất)

1. Bệnh nhân check-in ở phòng khám B (đã liên kết tài khoản).
2. Nền tảng kiểm tra: có đồng ý mức 1 cho B (hoặc "phòng khám tôi đang khám"), lượt khám ở B đang mở, tài khoản đúng người.
3. Dịch vụ nền tảng đọc **tóm tắt** từ CSDL các phòng khám đã liên kết (A, C...) bằng khóa của từng nơi, trong máy chủ, không lưu lại.
4. Bác sĩ B thấy khung "Từ phòng khám khác" ở màn hình khám, ghi rõ nguồn và ngày. Kê đơn: bộ kiểm tra tương tác thuốc
   tính cả thuốc đang dùng ở A ("khi cả hai đang điều trị").
5. Bác sĩ B chọn mục nào **nhập vào bệnh án của B** (vd. dị ứng). Từ lúc đó mục đó là dữ liệu của B.
6. Ghi `patient_access_log` + nhật ký của A và B. Bệnh nhân nhận thông báo "Phòng khám B đã xem tóm tắt sức khỏe của bạn".
7. Đóng lượt khám + 24 giờ: B hết quyền xem.
8. Tùy chọn hai chiều: nếu bệnh nhân cho phép, A được báo B vừa kê thuốc mới (để bác sĩ A biết khi tái khám).

### 5.3 Vai trò pháp lý

- Bệnh án của mỗi phòng khám: phòng khám là **bên kiểm soát**, nền tảng là **bên xử lý** (như đã chốt trong
  `docs/phap-ly-nen-tang.md` D1).
- Tài khoản bệnh nhân, đồng ý, nhật ký truy cập: nền tảng là **bên kiểm soát** riêng phần này.
- Chia sẻ A -> B là chuyển dữ liệu giữa hai bên kiểm soát dựa trên đồng ý của bệnh nhân. Cần: văn bản đồng ý có phiên bản,
  bổ sung hợp đồng xử lý dữ liệu (DPA) với phòng khám, cập nhật hồ sơ đánh giá tác động. **Cần luật sư duyệt trước khi bật thật.**
- Bảo mật bệnh án theo Luật Khám bệnh, chữa bệnh 2023 (15/2023/QH15): chỉ người có quyền mới xem; mỗi lần xem có lý do và nhật ký.

## 6. Zalo

| Phần | Làm gì | Ghi chú |
|---|---|---|
| Zalo OA | Mỗi phòng khám nối OA của mình (đề xuất) vào nền tảng ở trang Tích hợp; phòng khám chưa có OA dùng OA chung của nền tảng | OA phải được Zalo xác thực mới dùng được nhắn tin, chatbot và tin mẫu ([tổng hợp chính sách Zalo, 12/2026](https://www.communicat-o.com/zalo-official-account/)) |
| Tin mẫu (ZBS Template Message, trước gọi là ZNS) | Nhắc lịch, đến lượt, có kết quả mới, nhắc tái khám, nhắc thuốc, link thanh toán, khảo sát sau khám | Mỗi mẫu phải được Zalo duyệt trước ([Infobip](https://www.infobip.com/docs/zalo)); tính phí theo tin |
| Chatbot | Đặt lịch qua chat (chọn dịch vụ -> ngày -> giờ -> xác nhận), xem/dời/hủy lịch, lấy số, hỏi đáp giờ làm việc, chuyển sang nhân viên | Đã có khung Zalo ở `modules/crm/ext.js` (webhook, gửi tin) để mở rộng |
| Mini App | App bệnh nhân chạy trong Zalo, không cần cài | Dùng lại thành phần React; build riêng cho Zalo; Zalo duyệt trước khi phát hành |
| Đăng nhập Zalo | Gắn Zalo với tài khoản bệnh nhân | Vẫn cần OTP SĐT lần đầu để khớp hồ sơ phòng khám |

Nguyên tắc nội dung: **không gửi chẩn đoán, kết quả, tên thuốc trong tin Zalo/SMS**, chỉ báo "Bạn có kết quả mới, mở app để xem".
Tin chăm sóc (lịch hẹn, kết quả) tách khỏi tin quảng cáo; tin quảng cáo cần đồng ý riêng (chống tin nhắn rác, đã có trong CRM).

## 7. App theo vai trò cho nhân viên

| App | Màn hình chính | Thao tác chính | Đã có sẵn để dùng lại |
|---|---|---|---|
| KTV | Danh sách việc theo độ gấp (STAT trước) | Quét QR bệnh nhân / mã mẫu -> xem chỉ định -> chụp ảnh / tải tệp máy -> nhập kết quả (khoảng tham chiếu) -> giá trị nguy hiểm báo ngay bác sĩ -> gửi duyệt | `clin_lab`, `clin_imaging`, `ph_lab` |
| Bác sĩ | Hàng chờ hôm nay | Gọi bệnh nhân, mẫu khám nhanh, kê đơn có cảnh báo (cả thuốc phòng khám khác), ký số từ xa, hẹn tái khám, xem kết quả | `clin_exam`, `clin_sign`, `followups` |
| Điều dưỡng | Bệnh nhân đang chờ | Sinh hiệu, phân loại, thủ thuật, tiêm | phần sinh hiệu trong `clin_exam` |
| Dược sĩ | Đơn chờ phát | Quét lô (hạn gần trước), in nhãn, phát, đóng gói giao | `ph_dispense`, `ph_rxship` |
| Tiếp tân | Check-in | Quét QR app bệnh nhân / CCCD, liên kết tài khoản, lấy số | `patients`, `register`, `queue` |
| Chủ / quản lý | Hôm nay | Doanh thu, lượt khám, bỏ hẹn, tồn kho thấp, việc chờ duyệt | `adm_dashboard`, `fin_dashboard` |

Kỹ thuật:
- Quét mã: `BarcodeDetector` chạy trên Chrome Android; iPhone chưa có -> nhập tay hoặc thêm thư viện đọc mã (cần bạn cho phép thêm thư viện cho giao diện) hoặc dùng máy Android cho KTV/dược sĩ.
- Ngoại tuyến: hàng chờ tải ảnh/kết quả khi mất mạng, tự gửi lại khi có mạng (đã có mẫu ở `clin_offline`).
- **Ký số từ xa cho bác sĩ** (ký trên điện thoại qua nhà cung cấp chứng thư số) là việc gấp vì hạn bệnh án điện tử (mục 10).

## 8. Mô hình doanh thu (đề xuất, cần bạn duyệt giá)

| Nguồn | Đề xuất |
|---|---|
| Gói thuê bao | App bệnh nhân + Zalo + app theo vai trò có trong gói Chuẩn và Chuyên nghiệp. Gói Cơ bản: chỉ trang đặt lịch công khai |
| Gói thêm "Kết nối bệnh nhân" cho gói Cơ bản | 490.000 ₫/tháng |
| Tin Zalo / SMS / OTP | Giá nhà cung cấp + 15% phí vận hành, trừ dần vào số dư phòng khám nạp trước |
| Thanh toán online | Phí cổng thanh toán tính thẳng cho phòng khám, nền tảng không cộng thêm năm đầu |
| Giao thuốc | Phí dịch vụ cố định mỗi đơn giao (không theo giá trị thuốc, không gắn với kê đơn) |
| Chuỗi phòng khám | Báo cáo so sánh chi nhánh, xuất dữ liệu: gói riêng |

Chi phí biến đổi cần theo dõi: tin nhắn, OTP, lưu ảnh CĐHA, băng thông.

## 9. Chỉ số theo dõi

Kích hoạt (% bệnh nhân đã liên kết), người dùng hoạt động tháng, % đặt khám qua app/Zalo, tỷ lệ bỏ hẹn, tỷ lệ tái khám đúng hẹn,
% bệnh nhân bật chia sẻ, số lần xem tóm tắt liên phòng khám, cảnh báo tương tác có thuốc ngoài, chi phí tin nhắn trên mỗi lượt khám,
điểm hài lòng (NPS), số yêu cầu hỗ trợ trên 1.000 lượt khám.

## 10. Pháp lý và rủi ro

| Nội dung | Ảnh hưởng | Nguồn |
|---|---|---|
| Luật Bảo vệ dữ liệu cá nhân 91/2025/QH15 + NĐ 356/2025, hiệu lực 01/01/2026 | Dữ liệu sức khỏe nhạy cảm: đồng ý rõ từng mục đích, nhật ký, báo sự cố 72 giờ, đánh giá tác động | [Vietnam Briefing](https://www.vietnam-briefing.com/doing-business-guide/vietnam/company-establishment/vietnam-personal-data-privacy-law), [Viet An Law](https://vietanlaw.com/patient-personal-data-protection-in-clinics-and-healthcare-facilities-in-vietnam/) |
| TT 13/2025/TT-BYT bệnh án điện tử | Theo báo, cơ sở thuộc phạm vi phải hoàn tất bệnh án điện tử **trước 31/12/2026** -> ký số thật là việc gấp | [vietnam.vn, 12/2026](https://www.vietnam.vn/en/tro-ly-thong-minh-cho-phong-kham-tu-nhan) |
| TT 26/2025/TT-BYT đơn thuốc | Cơ sở không phải bệnh viện kê đơn điện tử từ 01/01/2026 -> app bệnh nhân hiện đơn điện tử, liên thông Đơn thuốc quốc gia thật | [The Straits Times](https://www.straitstimes.com/asia/se-asia/all-hospitals-in-vietnam-required-to-implement-e-prescriptions-by-oct-1), [vietnam.vn](https://www.vietnam.vn/en/tro-ly-thong-minh-cho-phong-kham-tu-nhan) |
| Sổ sức khỏe điện tử, thẻ BHYT trên VNeID | Ngành y tế đang đẩy; sau này cho bệnh nhân xác thực M2 và đồng bộ với VNeID | [vietnam.vn, 12/2026](https://www.vietnam.vn/en/nganh-y-te-tap-trung-trien-khai-so-suc-khoe-dien-tu-tich-hop-the-bhyt-tren-ung-dung-vneid) |
| Luật Khám bệnh, chữa bệnh 15/2023/QH15 | Bảo mật bệnh án, quyền người bệnh được xem và sao hồ sơ | `docs/phap-ly.md` |
| Quảng cáo dịch vụ khám chữa bệnh | Trang giới thiệu phòng khám trên app có thể bị coi là quảng cáo: chỉ đăng thông tin trung tính, nội dung quảng cáo cần xác nhận trước | `docs/phap-ly.md` mục 7 |
| Khám chữa bệnh từ xa | Chưa làm. Nếu thêm tư vấn video phải đối chiếu quy định riêng | cần tra |

Rủi ro chính và cách giảm:
- **Liên kết nhầm người** (nặng nhất: lộ bệnh án người khác) -> hai yếu tố (OTP tới SĐT trong hồ sơ + ngày sinh), bệnh nhân tự bấm đồng ý, không gộp theo tên.
- **Chiếm tài khoản bệnh nhân** -> OTP giới hạn, xác nhận lại cho việc nhạy cảm, báo đăng nhập máy mới.
- **Phụ thuộc Zalo** (đổi chính sách, giá) -> luôn có app web + SMS dự phòng; không để chatbot là kênh duy nhất.
- **Máy chủ phải ra Internet** cho bệnh nhân dùng -> thuê máy chủ ở Việt Nam, HTTPS, tường lửa ứng dụng, sao lưu tách khóa.
- **Tải hỗ trợ** khi nhiều bệnh nhân dùng -> trang hỏi đáp, chatbot trả lời giờ làm việc, nút chuyển nhân viên.

## 11. Lộ trình theo đợt (cùng cách làm nhiều nhóm song song như các đợt trước)

| Đợt | Phạm vi | Xong khi | Cần bạn |
|---|---|---|---|
| 0 (đang làm) | Xong chuyển React, bỏ giao diện cũ, đẩy GitHub | Kiểm tra toàn bộ đạt | |
| 1. Tài khoản bệnh nhân + app MVP | Dịch vụ tài khoản (OTP, phiên, người nhà), 3 cách liên kết, nút liên kết ở trang tiếp tân, phát hành kết quả cho bệnh nhân; app bệnh nhân: trang chủ, đặt khám, lấy số, hồ sơ, thuốc + nhắc, tái khám, tài khoản | Bệnh nhân thử ở PK001 đặt khám, nhận hồ sơ sau khám, nhận nhắc; kiểm thử máy chủ + kịch bản giao diện đạt | Chọn nhà cung cấp OTP (SMS brandname hay Zalo) |
| 2. Chia sẻ liên phòng khám | Bộ đồng ý, tóm tắt tự động trong lượt khám, khung "Từ phòng khám khác" cho bác sĩ, kiểm tra tương tác với thuốc ngoài, xin xem hồ sơ đầy đủ, khẩn cấp, nhật ký cho bệnh nhân | Kịch bản: bệnh nhân khám PK001 rồi PK002, bác sĩ PK002 thấy thuốc đang dùng, hết lượt thì hết quyền | Luật sư duyệt văn bản đồng ý + DPA |
| 3. Zalo | Nối OA, tin mẫu, chatbot đặt lịch, đăng nhập Zalo, bản Mini App | Đặt lịch qua chat, nhận nhắc qua Zalo ở PK001 | OA đã xác thực, tài khoản nhà phát triển Zalo, duyệt mẫu tin |
| 4. App theo vai trò | Vỏ PWA (cài app, đẩy thông báo, ngoại tuyến), app KTV, bác sĩ, điều dưỡng, dược sĩ, tiếp tân, chủ | Mỗi vai trò làm trọn việc chính trên điện thoại 390 px | Chọn máy cho KTV/dược sĩ (Android để quét mã) |
| 5. Thanh toán + giao thuốc trên app | Trả tiền online, theo dõi giao, đánh giá sau khám | Một vòng thật ở PK001 | Hợp đồng cổng thanh toán |
| 6. Liên thông + ký số thật | Ký số từ xa cho bác sĩ, Đơn thuốc quốc gia thật, cổng BHYT, VNeID | Ký và gửi thật ở môi trường thử của nhà cung cấp | Hợp đồng chứng thư số, đăng ký các cổng |

**Đề xuất thứ tự:** chạy song song **Đợt 1** và phần **ký số từ xa của Đợt 6** (vì hạn bệnh án điện tử 31/12/2026), rồi Đợt 2, 3, 4, 5.

## 12. Việc cần bạn quyết

| Câu hỏi | Đề xuất của tôi |
|---|---|
| App bệnh nhân làm dạng nào trước? | Web cài như app + Zalo Mini App. App gốc iOS/Android để sau |
| Tên app bệnh nhân? | Dùng "Bonedoc" theo tên repo, nếu đó là thương hiệu |
| Phòng khám của bạn chuyên khoa gì? | Nếu là cơ xương khớp: thêm liệu trình vật lý trị liệu, bài tập tại nhà, ảnh X-quang trên app |
| Zalo OA: mỗi phòng khám một OA hay một OA chung? | Mỗi phòng khám một OA (thương hiệu riêng), OA chung cho phòng khám chưa có |
| Ai trả phí tin nhắn? | Phòng khám nạp trước, giá gốc + 15% |
| Nhà cung cấp OTP? | Zalo OTP trước (rẻ, nhiều người dùng), SMS dự phòng |
| Máy chủ thật đặt ở đâu? | Nhà cung cấp trong nước (dữ liệu ở Việt Nam), HTTPS, tên miền riêng |
| Cho phép thêm thư viện cho giao diện (đọc mã vạch trên iPhone, Mini App)? | Có, chỉ cho `web/`, máy chủ vẫn không thư viện ngoài |

## Nguồn

- Luật BVDLCN 91/2025/QH15: [LuatVietnam](https://english.luatvietnam.vn/dan-su/law-on-personal-data-protection-law-no-91-2025-qh15-405135-d1.html), [Vietnam Briefing](https://www.vietnam-briefing.com/doing-business-guide/vietnam/company-establishment/vietnam-personal-data-privacy-law), [Viet An Law](https://vietanlaw.com/patient-personal-data-protection-in-clinics-and-healthcare-facilities-in-vietnam/)
- TT 26/2025 và TT 13/2025: [vietnam.vn – Smart assistant for private clinics](https://www.vietnam.vn/en/tro-ly-thong-minh-cho-phong-kham-tu-nhan), [The Straits Times](https://www.straitstimes.com/asia/se-asia/all-hospitals-in-vietnam-required-to-implement-e-prescriptions-by-oct-1)
- VNeID: [vietnam.vn – sổ sức khỏe điện tử, thẻ BHYT trên VNeID](https://www.vietnam.vn/en/nganh-y-te-tap-trung-trien-khai-so-suc-khoe-dien-tu-tich-hop-the-bhyt-tren-ung-dung-vneid)
- Zalo OA, tin mẫu ZBS: [Communicat-O](https://www.communicat-o.com/zalo-official-account/), [Infobip – Zalo](https://www.infobip.com/docs/zalo), [Infobip – ZBS templates](https://www.infobip.com/docs/zalo/message-templates)
- Mẫu Zalo Mini App cho phòng khám (tham khảo): [ZAUI](https://github.com/namquan79/ZAUI)

Nội dung từ các nguồn trên đã được diễn đạt lại, không chép nguyên văn. Các mốc pháp lý lấy từ báo và công ty luật, chưa đối chiếu
văn bản gốc: cần pháp chế kiểm tra trước khi dùng làm căn cứ.
