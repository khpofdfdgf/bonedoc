# Đợt 5: rà soát bảo mật độc lập và việc đã sửa

Hai người rà soát độc lập sau khi 5 nhóm xong. Họ đọc mã và chạy thử server trong tiến trình, không sửa tệp:
(A) vị trí đối tác, ký báo cáo CĐHA, cảnh báo nguy kịch; (B) app đối tác (CĐHA, mua thuốc, giao hàng) và dữ liệu trả về.
Có một lỗi mức cao (A1). Không có SQL ghép chuỗi với dữ liệu người dùng. Ba nhóm sửa song song: IMG, GH, OUTBOX.

## Đã sửa

| # | Mức | Vấn đề | Sửa | Kiểm thử |
|---|---|---|---|---|
| A1 | Cao | Phòng khám trả ca xong, nhân viên đối tác nộp PDF bất kỳ thay báo cáo bác sĩ đã ký, tự gõ tên/CCHN, hạ cờ nguy kịch | Khi trả: lưu ảnh chụp báo cáo vào `img_ext_returns`. Ca bác sĩ đã ký vẫn thuộc bác sĩ (`draft_by`): nhân viên gọi `/report`, `/submit` bị 409. Hạ cờ nguy kịch ghi audit `critical_downgrade` mức cao. Trả ca nguy kịch báo người chỉ định (`imaging_return`, lời trung tính) | `w5-sec-img` |
| A2 | Vừa | Tạo/sửa tài khoản đối tác không kiểm `partner_id`; admin khu vực gắn được đối tác đang đọc ca của khu vực khác | `partner_id` bắt buộc, có trong `ph_partners`, còn hoạt động, đúng loại. Chỉ chủ hoặc admin mọi khu vực được tạo, đổi định danh, bật lại, đổi quyền riêng của tài khoản đối tác (`needGlobalAdmin`). Form chọn đối tác từ danh sách | `w5-sec-img`, `partner-roles`, `admin_regions` |
| A3 | Vừa | Cảnh báo nguy kịch CĐHA nội bộ không tới ai khi chỉ định không có `ordered_by` | Dùng bác sĩ lượt khám. Không có ai thì vẫn tạo cảnh báo và ghi audit mức cao. Quản lý thấy cả `imaging_critical` chưa xác nhận | `w5-sec-img` |
| A4 | Vừa-thấp | Mã băm ký thiếu ghi chú nguy kịch, đối tác, giờ đọc, sha256 tệp; khóa ký mô phỏng có dự phòng `'k'` | Băm v2 (`hash_ver=2`) đủ trường và sha256 tệp; bản nội bộ thêm cờ nguy kịch và CCHN. Khóa dẫn xuất HKDF từ khóa chủ (`modules/imaging/sig.js`). Dữ liệu cũ giữ `hash_ver` NULL | `w5-sec-img`, `m-dps` |
| A5 | Thấp | `kind='constructor'` vượt kiểm loại tệp | `Object.hasOwn(MAGIC, kind)`; kind lạ trả 400 | `w5-sec-img` |
| A6 | Thấp | `/files/:id/complete` chạy với ca đã đóng; danh sách đối tác trả cả ca hoàn tất lâu rồi kèm họ tên, ngày sinh | 409 khi ca đã đóng; ca hoàn tất/hủy chỉ hiện 30 ngày (`DONE_DAYS`) | `w5-sec-img` |
| B1 | Vừa | Người giao thấy lý do chặn đơn: mã đơn thuốc, nhóm thuốc gây nghiện/hướng thần | Người giao chỉ nhận "Đơn không giao được, liên hệ điều phối", cả ở 409 của `/pickup`. Điều phối vẫn thấy đủ | `w5-sec-gh` |
| B2 | Vừa | Ghi chú tự do của dược sĩ tới điện thoại người giao | Thêm `courier_note` (≤200 ký tự, gợi ý "Không ghi bệnh, tên thuốc"). Đơn thuốc chỉ trả cột này cho người giao | `w5-sec-gh` |
| B3 | Vừa | Nháp báo cáo xếp hàng mang `take_over`; 409 bị coi là trùng và xóa im lặng | Thân xếp hàng bỏ `take_over`. Nháp `dp:` gặp 409 thì vào "không gửi được" và hiện lời báo | `w5-sec-outbox` |
| B4 | Thấp | Người giao dò mã đơn (404 khác 403) | Đơn của người khác trả 404 như đơn không có | `w5-sec-gh`, `delivery`, `m-gh` |
| B5 | Thấp | Ghi chú, người nhận, SĐT, lý do hủy của đối tác mua không giới hạn | Giới hạn độ dài; kiểm SĐT như `fulfil.js` | `w5-sec-gh` |
| B7 | Thấp | Như A2; đổi `partner_id` không hủy phiên | Gộp vào A2: đổi định danh, vị trí, CCHN, hạn CCHN thì hủy phiên | `w5-sec-img` |
| B8 | Thấp | Sự kiện `return_failed` lộ tên thuốc/lô cho người giao | Lời chung "Trả hàng không thành công"; chi tiết vào audit; người giao không thấy `detail` của sự kiện ngoài danh sách an toàn | `w5-sec-gh` |
| B9 | Thấp | Hộp thư đi không xóa khi đăng xuất; nháp y khoa giữ 24 giờ | Đăng xuất khi còn việc chờ thì hỏi, rồi xóa mọi việc của người đó. Nháp `dp:` hết hạn sau 8 giờ | `w5-sec-outbox` |
| B10 | Thấp | Đổi vị trí/CCHN không có tác dụng ngay với phiên đang mở | Gộp vào A2 (hủy phiên) | `w5-sec-img` |

## Chấp nhận (ghi chú)

| # | Vấn đề | Lý do |
|---|---|---|
| A6a | Ký không đòi xác thực lại hay 2FA lúc ký | Đang là chữ ký mô phỏng; chữ ký số thật (token hoặc ký từ xa) sẽ xác thực riêng |
| A6b | Đăng ký lại cùng endpoint thì chuyển chủ | Có audit `push_transfer`; nội dung tin trung tính |
| A6c | Danh sách ca của đối tác chỉ ghi audit số lượng | Xem chi tiết ca có audit riêng; danh sách đã giới hạn 30 ngày |
| A6d | Trả ca không cần vai trò bác sĩ | Người chỉ định đã nhận cảnh báo lúc ký; trả ca nguy kịch có audit mức cao và báo người chỉ định |
| B6 | Nút "Chỉ đường" gửi địa chỉ tới Google Maps | Người giao tự bấm; chỉ có địa chỉ, không có thông tin thuốc hay bệnh |
| — | Admin khu vực mở khóa đăng nhập (`/unlock`) cho tài khoản đối tác | Chỉ xóa đếm sai mật khẩu; không đổi định danh, mật khẩu hay trạng thái |

## Khác (khi gộp)

- `tests/patient-core.test.js`: tạo đối tác trước, rồi mới tạo tài khoản đối tác (do A2).
- `modules/admin.js` `/api/adm/users/:id/status`: bật lại tài khoản đối tác cần admin mọi khu vực; khóa thì admin khu vực vẫn làm được.
- `PUT /api/users/:id/permissions`: tài khoản đối tác chỉ admin mọi khu vực đổi được.
- Cột `courier_note` tạo trong `modules/delivery/schema.js` và `modules/pharmacy/schema2.js`.
- Sự kiện `return_failed` cũ trong dữ liệu thật giữ lời cũ; người giao không thấy vì đã ẩn `detail`.
- Chưa có kịch bản giao diện thử đăng xuất khi còn việc chờ, và 409 thật của nháp: mới có test hàm thuần.
