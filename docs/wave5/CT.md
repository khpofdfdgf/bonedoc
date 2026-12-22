# CT — App Ca chụp (đối tác CĐHA, tiếp nhận / KTV chụp), Đợt 5

## 1. Đã làm
Màn hình (`web/src/staff/screens/`):
- `cd_cases` (tab): chip trạng thái có đếm (Cần làm, Mới, Đã hẹn, Đang chụp, Chờ đọc/đã nộp, Hoàn tất, Hủy), tìm mã/tên không dấu; dòng: mã ca, họ tên + năm sinh, loại + vùng, Khẩn/Ưu tiên nổi bật, cản quang, giờ hẹn, số ảnh, cờ lệch thông tin; Khẩn lên đầu; làm mới 30 giây.
- `cd_case?id=`: nhận diện 2 yếu tố (họ tên + ngày sinh + mã ca), khung lưu ý an toàn/cản quang nổi bật, thông tin lâm sàng, hẹn giờ (datetime-local), "Bắt đầu chụp" (hỏi xác nhận đúng người), tải tệp (nhiều tệp DICOM/JPG/PNG/PDF + ô chụp camera `accept="image/*" capture="environment"`), tiến độ, thử lại, cảnh báo lệch bệnh nhân, danh sách tệp, xóa tệp (hỏi lại), xem ảnh toàn màn hình (`DicomViewer`), trạng thái báo cáo (chờ đọc / đang viết / đã nộp / trả lại + lý do). Không viết/ký báo cáo.
- `cd_scan` (tab): `Scanner` (QR `CDHA:<mã>`) + ô gõ tay -> `/lookup` -> mở ca; mã sai dạng / không thuộc đối tác -> báo rõ.
- `cd_stats` (tab): đối soát theo tháng (trước/sau), số ca nộp/nhận, tiền, theo loại, ca đang mở, danh sách ca (bấm mở ca).
- Chung: `web/src/staff/cd/{lib.js (phần thuần), parts.jsx, Upload.jsx, Viewer.jsx, cd.css}`.
- Nguồn tin đẩy `modules/push/sources/cd.js`: `cd_new` ("Có ca chụp mới") và `cd_stat` ("Có ca chụp khẩn", urgent). Cờ `urgent` là của cả nguồn nên ca Khẩn tách nguồn riêng; mỗi nguồn trả `users` rỗng cho ca của nguồn kia để mốc vẫn tiến. Người nhận: mọi tài khoản đối tác imaging đang hoạt động, chưa hết hạn của đúng `partner_id` (cả tiếp nhận và bác sĩ đọc phim). Không theo vai trò. Bỏ qua ca đã hủy.
- Uploader viết riêng (`cd/Upload.jsx`) thay vì import `pages/imaging/Uploader`: bản đó không có camera và dùng nút bản máy tính. Cùng API, không sửa tệp của DPS.

## 2. Kiểm thử
- `tests/m-cd.test.js`: 4/4 đạt (nguồn tin: hợp đồng + loader; scan đúng đối tác/ưu tiên/hủy/hết hạn/khóa; API cổng dùng bởi app: hẹn giờ, bắt đầu, tải 2 DICOM + PNG, loạt ảnh, lệch bệnh nhân, cô lập đối tác 404/403, đối soát; phần thuần).
- Toàn bộ `tests\*.test.js`: 703 test, 702 đạt, 1 lỗi: `reception TD-22/27 ... báo cáo + Excel` (`tests/reception.test.js`), không thuộc CT (chạy riêng vẫn lỗi; ghi nhận, không sửa).
- Kịch bản `scripts/ui-flows/mcd.js` (+ `mcd-seed.js`) ở 390 px: 10 bước, 0 lỗi, 0 lỗi console. Hai dòng "chú ý" là 404 (mã lạ) và 403 (đối tác mua thuốc) có chủ đích.
  Ảnh: `%KIROCREW_SCRATCH%\w5-CT\flow\shots\` (`flow_mcd__1-danh-sach` ... `11-doi-soat`).

## 3. Hợp đồng
- Đã dùng: `/api/imaging/ptl/{orders, lookup, orders/:id, status, files, parts, complete, delete, series, stats}`.
- Trường mới của DPS (`ready_images`, `has_report_pdf`, `report_state`, `read_by_name`, `report.return_reason`): chưa có ở máy chủ khi làm; app dùng nếu có, không thì tự tính (`cd/lib.js`: `readyImages`, `reportState`, `reportText`). Chưa thử với dữ liệu thật của DPS.
- Nộp kết quả của đối tác không nằm trong app này; kịch bản gọi `/submit` bằng API kèm PDF + tên + CCHN để hợp cả luật cũ lẫn luật mới (chưa chạy lại sau khi DPS đổi luật).

## 4. Pháp lý cần duyệt (chưa đối chiếu văn bản gốc)
- Đối tác thấy họ tên, ngày sinh, giới, thông tin lâm sàng ngắn, lưu ý an toàn theo đồng ý `cdha-1`; ảnh DICOM chứa dữ liệu cá nhân (Luật BVDLCN 91/2025/QH15): cần hợp đồng xử lý dữ liệu và thời hạn lưu.
- Tin đẩy trung tính, không tên/mã ca/vùng chụp.
- Ảnh chụp bằng camera điện thoại đưa vào hồ sơ CĐHA: cần quy định chất lượng/nguồn ảnh với đối tác.

## 5. Đề xuất sửa phần chung
- Không có. Lưu ý: bản dựng `index` phụ thuộc mọi trang; lỗi cú pháp tạm thời ở `web/src/pages/img_ptl_orders.jsx` (DPS) từng chặn dựng của mọi nhóm vài phút.

## 6. Còn lại / rủi ro
- Chưa thử trên điện thoại thật: camera `capture`, tải tệp lớn (hàng chục MB) qua mạng di động, quét QR bằng camera (chỉ thử ô gõ tay).
- Tải lên không xếp hàng khi mất mạng (tệp lớn): báo "Cần có mạng", nút Thử lại.
- Ảnh HEIC/WebP bị từ chối phía app (máy chủ chỉ nhận JPG/PNG).
- Mỗi tài khoản đối tác một phòng khám (đúng phạm vi đợt 5).
