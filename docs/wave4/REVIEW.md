# Đợt 4: rà soát bảo mật độc lập và việc đã sửa

Hai người rà soát độc lập, chỉ đọc mã (không sửa tệp), sau khi 8 nhóm xong:
(A) thông báo đẩy, service worker, hộp thư đi khi mất mạng; (B) module `m_dd`, `m_ds`, `m_ql` và nguồn tin đẩy.
Không có lỗi nghiêm trọng (critical). Không có SQL ghép chuỗi với dữ liệu người dùng.

## Đã sửa

| # | Mức | Vấn đề | Sửa | Kiểm thử |
|---|---|---|---|---|
| A1 | Vừa | Mất mạng, 5xx, 401/403 đếm vào lỗi: 5 lần thì xóa đăng ký hàng loạt | Chỉ đếm lỗi của chính thiết bị (4xx trừ 401/403/429); 401/403 chỉ cảnh báo một lần (`webpush.deviceFault`) | `wp-push`, `w4-security` |
| A2 | Vừa | Không giải mã được một việc thì coi là mất mạng, chặn cả hàng | Giải mã riêng; lỗi thì việc đó vào "không gửi được", gửi tiếp việc sau | (trình duyệt) |
| A3 | Vừa | Việc lỗi/quá hạn vẫn giữ thân yêu cầu (dữ liệu sức khỏe) trên máy; chỉ dọn khi đúng người quay lại | Lỗi/quá hạn bỏ thân yêu cầu, chỉ giữ nhãn; quá hạn của MỌI người trên máy | `wp-outbox`, `w4-security` |
| A4 | Vừa | POST không khóa chống trùng bị gửi lại có thể tạo bản trùng | Chỉ xếp hàng PUT/DELETE hoặc có `key`; còn lại báo "cần có mạng" (`outbox-core.replaySafe`) | `w4-security` |
| A5 | Vừa-thấp | Máy chủ đẩy giả `http://127.0.0.1` mở khi quên `NODE_ENV` | Cần cờ rõ ràng `PUSH_ALLOW_LOCAL=1` (chỉ kiểm thử, ui-check) và không chạy thật | `w4-security` |
| A6 | Thấp | Băm endpoint trên chuỗi thô: cùng địa chỉ viết khác thành 2 đăng ký | Băm và lưu dạng chuẩn (`webpush.canonEndpoint`) | `w4-security` |
| A9 | Thấp | Gửi song song không giới hạn | Tối đa 20 kết nối (bệnh nhân: 10) (`webpush.mapLimit`) | `w4-security` |
| A10 | Thấp | Đăng xuất app bệnh nhân không ngừng tin đẩy | Đăng xuất gọi `pauseBeforeLogout('patient')` (tối đa 2 giây) | (trình duyệt) |
| B1 | Vừa | Dược sĩ xem/ghi đơn của chi nhánh khác CÙNG khu vực qua `/api/m/ds/*` | Dùng `branchOf` như phát thuốc: dược sĩ chỉ chi nhánh mình, quản lý/kế toán theo phạm vi | `m-ds` |
| B2 | Vừa | Điều dưỡng đọc kết quả thủ thuật của lượt khám đã kết thúc | Chỉ lượt đang chờ/đang khám (như `GET /api/clinical/orders`) | `m-dd` |
| B3 | Vừa | Nhật ký quét kiểm do máy khách khai (giả được "đã quét đủ") | Chỉ ghi sau khi phát; số dòng, số dòng đúng do máy chủ tính từ dòng/lô đã xuất; tối đa 20 lần mỗi đơn | `m-ds` |
| B5 | Thấp | `LIMIT` trước khi lọc phạm vi: đếm thiếu việc chờ duyệt | Lấy rộng (500-1000) rồi lọc, mỗi loại hiện tối đa 100 | `m-ql` |
| B9 | Thấp | Tin đẩy theo vai trò gửi cả nhân viên chi nhánh khác cùng khu vực | Nhân viên tác nghiệp chỉ nhận việc chi nhánh mình; quản lý theo phạm vi khu vực | `w4-security` |

## Chấp nhận (ghi chú)

| # | Vấn đề | Lý do |
|---|---|---|
| A7 | Ai biết URL endpoint của người khác thì "chuyển chủ" được đăng ký | Endpoint là bí mật không đoán được; có audit `push_transfer`; nội dung tin trung tính |
| A8 | Đường dẫn tùy ý trên host máy chủ đẩy đã biết | Host đã khóa chặt, không theo chuyển hướng, không đọc phản hồi |
| A12 | Mốc của nguồn `ds_ship` theo giây có thể bỏ sót một tin khi 2 yêu cầu cùng giây | Bảng không có id tự tăng; hiếm; dược sĩ vẫn thấy trong app |
| B4 | Dược sĩ gán sai GTIN thì chỉ quản lý xóa được | Có audit; quản lý sửa được |
| B6 | Thu chi, bảo trì, cảnh báo quản trị không lọc chi nhánh | Giống route gốc (bảng không có cột chi nhánh) |
| B7 | Chủ phòng khám (không vai trò manager) xem số liệu Hôm nay | Chỉ số tổng hợp, không dữ liệu người bệnh |
| B8 | Quản lý thấy "nguy kịch chưa xác nhận" kèm tên bác sĩ | Mục đích giám sát; không thông tin người bệnh |
| B10 | 404 và 403 khác nhau | Giống bản máy tính |

## Khác (khi gộp)

- Giờ `CURRENT_TIMESTAMP` của SQLite là UTC (`YYYY-MM-DD HH:MM:SS`): app nhân viên đổi sang giờ máy (`web/src/staff/time.js`). Bản máy tính còn hiện giờ UTC ở một số cột `created_at` (việc sau).
- Nút "Duyệt" của KTV ẩn với chính người nhập kết quả (`labShape.entered_by`).
- Đăng xuất nhân viên ngừng tin đẩy; đúng người đăng nhập lại thì tự bật; người khác đăng nhập thì hủy đăng ký cũ (`web/src/staff/pushOwner.js`).
- `push` thêm vào `DPA_FREE` (đăng ký thiết bị không phải dữ liệu người bệnh).
