# Kế hoạch: nhiều phòng khám, khu vực, đối tác, giao thuốc, giai đoạn 5-7

Ngày lập: 2026-12-20. Bản này nối tiếp `docs/PHASE4_BRIEF.md`. Mọi quyết định "tùy chọn" dưới đây do người phát triển chọn theo yêu cầu "kinh tế tùy bạn chọn"; các con số giá có thể đổi trong cổng admin hệ thống.

## 1. Phạm vi

1. Làm nốt toàn bộ tính năng giai đoạn 5, 6, 7 trong `docs/spec/01..06.json` (53 tính năng).
2. Thêm mới:
   - Giao thuốc, có chụp ảnh xác nhận khi giao.
   - Tài khoản đối tác mua thuốc. Mọi tài khoản đối tác (mua thuốc, bảo hiểm, xét nghiệm, công ty hợp đồng, vận chuyển) chỉ admin tạo, không tự đăng ký.
   - Khu vực: mỗi khu vực có admin, bác sĩ và nhân viên riêng. Chủ phòng khám sắp xếp liên khu vực theo nhóm tùy ý (1-2, 2-3, 1-3, 1-2-3...).
   - Tài khoản admin hệ thống (quản lý cả nền tảng) và tài khoản chủ phòng khám. Mỗi phòng khám có đúng 1 tài khoản chủ.
   - Mô hình kinh tế: thuê bao phần mềm theo gói, cộng điều khoản thương mại cho đối tác mua thuốc và phí giao hàng.

## 2. Kiến trúc nhiều phòng khám

| Quyết định | Chọn | Lý do |
|---|---|---|
| Tách dữ liệu | Mỗi phòng khám một CSDL riêng: `data/tenants/<MÃ>/clinic.db`. CSDL nền tảng: `data/platform.db` | Dữ liệu y tế của phòng khám này không thể lẫn sang phòng khám khác do lỗi truy vấn. Sao lưu, xuất, chấm dứt theo từng phòng khám. Module hiện có chạy nguyên, không phải thêm `tenant_id` vào hàng trăm câu SQL |
| Khóa mã hóa | Mỗi phòng khám một khóa dữ liệu ngẫu nhiên, được bọc bằng khóa chủ `CLINIC_KEY` (lưu ở `platform.db`) | Đổi khóa chủ không phải mã hóa lại dữ liệu. Chấm dứt hợp đồng và hết hạn lưu trữ thì hủy khóa của phòng khám đó |
| Phòng khám hiện có | `data/clinic.db` thành phòng khám đầu tiên `PK001`, giữ khóa cũ | Không mất dữ liệu, không mã hóa lại. Sao lưu trước khi chuyển |
| Một tiến trình | Máy chủ nạp module riêng cho từng phòng khám, mỗi yêu cầu chạy trong ngữ cảnh khóa của phòng khám đó (AsyncLocalStorage) | Module không cần sửa cách gọi mã hóa. Cấm biến cấp module giữ `db` (sửa `pharmacy/util.js` `shared`) |

## 3. Tài khoản và vai trò

| Tầng | Tài khoản | Ai tạo | Làm được | Không làm được |
|---|---|---|---|---|
| Nền tảng | Admin hệ thống (một hoặc vài người) | Lệnh cài đặt trên máy chủ | Tạo, khóa phòng khám; gói cước; hóa đơn thuê bao; chuyển chủ phòng khám; khôi phục tài khoản chủ | Xem dữ liệu bệnh nhân. Chỉ vào phòng khám khi chủ cấp quyền hỗ trợ có hạn giờ, không gồm bệnh án |
| Phòng khám | Chủ phòng khám (**đúng 1**) | Admin hệ thống, khi tạo phòng khám | Khu vực, liên khu vực, admin khu vực, mọi tài khoản, đối tác, cấu hình, xem thuê bao | Tự có quyền chuyên môn (muốn khám thì gán thêm vai trò). Không ai trong phòng khám khóa hoặc gỡ được chủ |
| Khu vực | Admin khu vực | Chủ phòng khám | Tài khoản nhân viên và đối tác của khu vực mình, chi nhánh, cấu hình khu vực | Đụng khu vực khác; tạo admin khác; cấp quyền vượt phạm vi của mình |
| Khu vực | Nhân viên: bác sĩ, điều dưỡng, kỹ thuật viên, tiếp tân, dược sĩ, thu ngân, kế toán, nhân sự, quản lý, **giao hàng** (mới) | Admin khu vực hoặc chủ | Theo vai trò, trong khu vực chính, khu vực được gán thêm và khu vực liên kết | Như hiện tại |
| Đối tác | Đối tác mua thuốc, bảo hiểm, xét nghiệm, công ty hợp đồng, vận chuyển | **Chỉ admin** (chủ hoặc admin khu vực) | Cổng đối tác: chỉ dữ liệu của chính đối tác đó | Menu nội bộ, dữ liệu bệnh nhân (trừ đúng đơn giao được giao cho đối tác vận chuyển) |

Ràng buộc kỹ thuật:
- Vai trò `owner` chỉ có ở đúng một tài khoản đang hoạt động. CSDL chặn bằng chỉ mục duy nhất. API chặn tạo, gán hoặc gỡ `owner`.
- Tài khoản đối tác là loại riêng (`kind = 'partner'`), gắn với một hồ sơ đối tác. Route nội bộ từ chối tài khoản đối tác, kể cả khi bị gán nhầm vai trò.
- Hết hạn hợp đồng đối tác thì tài khoản đối tác tự khóa.

## 4. Khu vực và liên khu vực

Cấu trúc: Phòng khám → Khu vực (1, 2, 3...) → Chi nhánh. Nhân viên có khu vực chính (theo chi nhánh), có thể được gán thêm khu vực.

**Nhóm liên kết**: chủ phòng khám tạo nhóm, chọn các khu vực trong nhóm và chọn phần dùng chung:

| Phần dùng chung | Nghĩa |
|---|---|
| Bệnh nhân & lịch hẹn | Tra hồ sơ, đặt lịch, đăng ký khám bệnh nhân của khu vực kia |
| Bệnh án | Bác sĩ xem lịch sử khám ở khu vực kia (ghi nhật ký kèm khu vực nguồn) |
| Kho thuốc | Xem tồn và điều chuyển thuốc giữa các khu vực |
| Nhân sự | Xếp ca, cho bác sĩ làm việc ở khu vực kia |
| Báo cáo | Quản lý xem báo cáo gộp |

Ví dụ: nhóm A = {1, 2} dùng chung bệnh nhân; nhóm B = {2, 3} dùng chung kho thuốc. Bác sĩ KV1 tra được bệnh nhân KV2, không thấy KV3. Dược sĩ KV2 điều chuyển thuốc với KV3, không với KV1. **Không tự bắc cầu**: có 1-2 và 2-3 không có nghĩa là có 1-3.

Lõi cung cấp: `q.scope.branches('patients')` → danh sách chi nhánh được phép; `q.scopeSql('p.branch_id', 'patients')` → `{ sql, params }`; `q.inScope(branchId, 'patients')`. Mỗi module áp vào truy vấn danh sách, tìm kiếm và kiểm tra khi mở một bản ghi.

## 5. Xác thực

- Đăng nhập: **Mã phòng khám** + tên đăng nhập + mật khẩu (+ mã 2FA). Trình duyệt nhớ mã phòng khám. Admin hệ thống đăng nhập ở cổng riêng `/platform`.
- 2FA theo chuẩn TOTP (Google Authenticator, Microsoft Authenticator), kèm 10 mã dự phòng dùng một lần. Bắt buộc với admin hệ thống, chủ phòng khám, admin khu vực và đối tác mua thuốc khi chạy thật (`NODE_ENV=production`). Khi chạy thử chỉ nhắc.
- Phiên: cookie HttpOnly gắn với một phòng khám. Hết phiên sau 30 phút không dùng. Đổi mật khẩu, khóa tài khoản, đổi vai trò thì hủy phiên.
- Chủ phòng khám quên mật khẩu hoặc mất 2FA: chỉ admin hệ thống khôi phục, sau khi xác minh. Ghi nhật ký nền tảng và báo cho chủ.
- Chuyển chủ phòng khám: admin hệ thống làm, chủ cũ mất quyền ngay.
- Truy cập hỗ trợ: chủ cấp cho admin hệ thống trong vài giờ, chỉ phần cấu hình. Mọi thao tác ghi nhật ký của cả hai bên.
- Đăng nhập sai: giới hạn theo IP, theo tài khoản và theo mã phòng khám.

## 6. Giao thuốc

Nguồn đơn giao: đơn thuốc của bệnh nhân (chọn "giao tận nơi") hoặc đơn mua của đối tác.

Luồng: Dược sĩ soạn và đóng gói (quét lô, mã niêm phong) → gán người giao (nhân viên giao hàng hoặc đối tác vận chuyển) → **Đang giao** → **Đã giao** hoặc **Giao thất bại** → giao lại hoặc hoàn về kho.

Xác nhận đã giao, tất cả bắt buộc trừ khi ghi khác:
- Ảnh chụp ngay bằng camera điện thoại.
- Mã nhận hàng 6 số gửi cho người nhận.
- Tên người nhận và quan hệ với bệnh nhân.
- Chữ ký (tùy chọn).
- Vị trí (tùy chọn, cần người giao đồng ý).

Thu hộ (COD): người giao thu tiền, cuối ca nộp cho thu ngân, hệ thống đối soát theo từng đơn.

Ảnh xác nhận được mã hóa, chỉ người liên quan xem được, có nhật ký, tự xóa sau thời hạn cấu hình.

Ràng buộc (agent pháp lý xác minh và đặt mặc định):
- Không giao thuốc gây nghiện, hướng thần, tiền chất.
- Chỉ giao đơn còn hạn.
- Thuốc bảo quản lạnh phải được đánh dấu.
- Danh mục thuốc được giao và bán qua mạng theo Luật Dược sửa đổi 2024 và văn bản hướng dẫn. Cấu hình bằng khóa pháp lý.

## 7. Đối tác mua thuốc

- Admin tạo hồ sơ đối tác (mã số thuế, giấy chứng nhận đủ điều kiện kinh doanh dược và hạn), rồi tạo tài khoản đăng nhập.
- Cổng đối tác gồm:
  - Danh mục thuốc được bán và giá theo bảng giá của đối tác.
  - Tồn khả dụng.
  - Đặt hàng, theo dõi đơn và giao hàng.
  - Hóa đơn, công nợ.
- Điều khoản thương mại:
  - Bảng giá theo nhóm đối tác, chiết khấu theo số lượng.
  - Hạn mức công nợ, kỳ hạn thanh toán 7, 15 hoặc 30 ngày.
  - Vượt hạn mức hoặc có nợ quá hạn thì chặn đơn mới.
- Ràng buộc:
  - Chỉ bật khi phòng khám có giấy phép bán buôn (cấu hình).
  - Giấy chứng nhận của đối tác phải còn hạn.
  - Không bán thuốc kiểm soát đặc biệt.
  - Mỗi đơn có hóa đơn điện tử.
  - Xuất kho theo lô, lô gần hết hạn xuất trước.

## 8. Mô hình kinh tế (thuê bao phần mềm)

| Gói | Giá/tháng (gợi ý) | Khu vực | Tài khoản nhân viên | Đối tác | Thêm so với gói dưới |
|---|---|---|---|---|---|
| Dùng thử 30 ngày | 0 | 1 | 10 | 2 | Tính năng như gói Chuẩn |
| Cơ bản | 790.000 ₫ | 1 | 10 | 2 | Tiếp đón, khám, dược, thu ngân, nhân sự |
| Chuẩn | 1.990.000 ₫ | 3 | 30 | 10 | Hóa đơn điện tử, CRM, giao thuốc, báo cáo |
| Chuyên nghiệp | 4.990.000 ₫ | 10 | 100 | Không giới hạn | Liên khu vực, cổng đối tác mua thuốc, báo cáo gộp |

- Mua thêm: 1 khu vực 390.000 ₫/tháng; 10 tài khoản 190.000 ₫/tháng.
- Trả theo năm được giảm 2 tháng. Thuế GTGT của dịch vụ phần mềm để cấu hình, kế toán xác nhận.
- Thanh toán: chuyển khoản VietQR (chế độ thử), hóa đơn điện tử cho phòng khám (chế độ thử). Nhắc thanh toán trước hạn 7, 3 và 1 ngày.
- Quá hạn thanh toán:
  1. 15 ngày ân hạn: đủ tính năng, có nhắc.
  2. **Hạn chế**: khóa phần tạo mới ở CRM, đối tác và báo cáo. Tiếp đón, khám, kê đơn, phát thuốc và thu tiền **vẫn chạy**, để không làm gián đoạn chữa bệnh.
  3. Sau 60 ngày: chỉ đọc và xuất dữ liệu.
- Không bao giờ xóa dữ liệu y tế vì nợ. Khi chấm dứt hợp đồng: xuất và bàn giao dữ liệu, giữ đủ thời hạn luật định, rồi hủy khóa của phòng khám đó.
- Phí giao hàng của phòng khám: bảng phí theo khu vực hoặc khoảng cách, miễn phí trên một ngưỡng giá trị đơn.

## 9. Thứ tự thực hiện

| Bước | Việc | Ai làm |
|---|---|---|
| 0 | Đợi 3 agent đợt trước (khám, dược, nhân sự), ghép, sửa test, thêm icon cho tab mới, sửa lỗi tiêu đề bảng | Điều phối |
| 1 | Sao lưu dự án. Lõi: nhiều phòng khám, khóa theo phòng khám, đăng nhập bằng mã phòng khám, 2FA, chủ phòng khám duy nhất, khu vực và liên khu vực, hàm lọc phạm vi, loại tài khoản đối tác, vai trò giao hàng, bảng giao hàng dùng chung, giới hạn theo gói | Điều phối |
| 2 | 9 agent song song: tiếp đón · khám · dược + đối tác mua thuốc · giao thuốc (module mới) · tài chính · nhân sự · khách hàng + quản trị khu vực · cổng admin hệ thống + thuê bao · pháp lý | Agent |
| 3 | Ghép, chạy luồng đầu-cuối qua nhiều phòng khám và khu vực, rà bảo mật, xuất lại docx/xlsx, chạy máy chủ, tạo tài khoản mẫu | Điều phối + 1 agent rà soát |

Tài khoản mẫu sẽ có:
- Admin hệ thống `sysadmin`.
- Phòng khám `PK001`:
  - Chủ phòng khám `chu_pk`.
  - Khu vực 1, 2, 3, mỗi khu vực có admin (`admin_kv1`...) và nhân viên theo vai trò.
  - Người giao hàng.
  - Một đối tác nhà thuốc và một đối tác vận chuyển.
- Liên khu vực mẫu: nhóm 1-2 dùng chung bệnh nhân, nhóm 2-3 dùng chung kho thuốc.

## 10. Cần người thật xác nhận trước khi dùng thật

- Giá các gói và chính sách quá hạn.
- Pháp lý: bán và giao thuốc qua mạng, bán buôn cho đối tác, lưu ảnh người nhận, thỏa thuận xử lý dữ liệu giữa nền tảng và phòng khám (Luật Bảo vệ dữ liệu cá nhân).
- Đăng ký nhà cung cấp: SMS/Zalo (mã nhận hàng), VietQR hoặc cổng thanh toán, hóa đơn điện tử, chữ ký số, bản đồ (nếu tính phí theo khoảng cách).
