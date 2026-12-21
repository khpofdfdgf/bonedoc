# Đợt 4 - Nhóm DD: App Điều dưỡng trên điện thoại (/m)

## 1. Đã làm
**Màn hình** (`web/src/staff/screens/`, chỉ vai trò `nurse`):
- `dd_queue` (tab Bệnh nhân): `GET /api/m/dd/queue`; người chưa đo sinh hiệu lên đầu, viền cam, nhãn "Chưa đo"; lọc phòng, nút "Chỉ người chưa đo"; tự làm mới 25 giây khi tab hiện.
- `dd_vitals?visit=`: tự mở bệnh án (`POST /api/clinical/visits/:id/open`), nhận diện (họ tên, năm sinh, tuổi, mã BN, số thứ tự, phòng), 10 ô số lớn (`inputMode="decimal"`, nhận cả dấu phẩy), BMI tự tính, cờ bất thường nhẹ, cảnh báo ngay trên ô khi ngoài khoảng. Lưu bằng `outbox.send` (PUT `/api/clinical/encounters/:id/vitals`, key `vitals:<encounter_id>`, nhãn `Sinh hiệu - số <STT>`, không chứa giá trị). Ngoài khoảng: hỏi xác nhận trên máy rồi gửi `confirm: true`; máy chủ trả `needs_confirmation` mà máy không thấy thì hỏi lại. Ghi dị ứng (`POST .../allergy`, cần mạng, hỏi lại trước khi ghi).
- `dd_tasks` (tab Thủ thuật): thủ thuật = dịch vụ `category = 'procedure'`; lọc "Chờ làm" / "Đã xong hôm nay".
- `dd_task?id=`: nhận diện, dặn của bác sĩ, ghi chú, "Làm xong" (hỏi lại, `POST /api/clinical/orders/:id/result`, cần mạng).
- `web/src/staff/dd/`: `vitals.js` (ngưỡng sao đúng `checkVitals`/`derive` của `modules/clinical.js`), `common.jsx`, `dd.css` (tiền tố `dd-`).

**Máy chủ:** `modules/m_dd.js` (không menu, vai trò `nurse`, đúng phạm vi chi nhánh + lượt chờ/đang khám như `accessReason` 'queue', có `q.audit`). Cần vì API sẵn có thiếu: (a) trạng thái "đã đo sinh hiệu" và số thứ tự trong hàng chờ, (b) năm sinh/mã BN trong danh sách thủ thuật.
Route: `GET /api/m/dd/queue`, `GET /api/m/dd/visits/:id`, `GET /api/m/dd/tasks?state=open|done`, `GET /api/m/dd/tasks/:id`. Không trả lý do khám, chẩn đoán gợi ý, nội dung dị ứng trong danh sách. Không thêm bảng.
**Nguồn tin đẩy:** `modules/push/sources/dd.js`, `dd_waiting` (nurse, đúng chi nhánh, quiet 300, tin trung tính, ref `#dd_queue`).

## 2. Kiểm thử
- `node --test --no-warnings tests/m-dd.test.js`: **5/5 đạt**: hàm ngưỡng khớp máy chủ (~50 ca sát biên cho cả 10 chỉ số + huyết áp, so `issues`, `needs_confirmation`, BMI, `bp_class`, `flags`), hàng chờ, chi tiết lượt, thủ thuật (+403/404/409, chi nhánh khác), nguồn tin đẩy start/scan.
- Toàn bộ `tests/*.test.js`: 569 test, 567 đạt, 2 lỗi **không thuộc DD** (không sửa): `tests/pa-booking.test.js:226` ("DK: số thứ tự trực tiếp..." trả 400 `start_at: định dạng YYYY-MM-DDTHH:mm`), `tests/crm.test.js:159` ("crm: tin tiếp thị chỉ cho khách đồng ý..."). Log: `$env:KIROCREW_SCRATCH\w4-DD\all.log`.
- Kịch bản `scripts/ui-flows/mdd.js` (+ `mdd-seed.js`), 390 px, `WEB_STAFF_SCREENS='me,dd_queue,dd_tasks,dd_vitals,dd_task'`: **10 bước, 0 LỖI**, 0 lỗi console. Bước: vào app, hàng chờ (4 người chưa đo), nhập sinh hiệu + BMI + lưu, nhiệt độ 50 hỏi xác nhận ("Sửa lại" không lưu, "Vẫn lưu" lưu), dị ứng, mất mạng, thủ thuật, làm xong. Ảnh: `$env:KIROCREW_SCRATCH\w4-DD\flow\shots\` (hang-cho, sinh-hieu-nhap, bat-thuong-hoi, di-ung, mat-mang-hoi, thu-thuat, thu-thuat-chi-tiet, thu-thuat-xong). Báo cáo: `...\flow\report.json`.
- Bước mất mạng: **hộp thư đi của WP vẫn là bản tạm** (chưa có IndexedDB), nên kịch bản chỉ kiểm tra phần hỏi xác nhận trên máy khi mất mạng (SpO2 40 -> "Sửa lại"). Phần xếp hàng, dải báo, tự gửi lại, nhãn không lộ giá trị đã viết sẵn trong kịch bản và tự chạy khi `web/src/lib/outbox.js` có `indexedDB`; **chưa được chạy thật**.

## 3. Hợp đồng
Đã dùng: `outbox.send` (6.3), nguồn tin đẩy 6.1 (viết, chưa có WP để quét thật), bộ giao diện `staff/ui.js`. Còn thiếu: outbox thật của WP.

## 4. Pháp lý cần duyệt (chưa đối chiếu văn bản gốc)
Không thêm khóa pháp lý. Lưu ý: sinh hiệu xếp hàng trên điện thoại là dữ liệu sức khỏe nằm tạm trên máy (WP mã hóa); luật sư xem về BVDLCN 91/2025/QH15. Ghi dị ứng và kết quả thủ thuật cố ý KHÔNG xếp hàng (không gửi lại an toàn).

## 5. Đề xuất sửa phần chung
- `.pa-back` (nút quay lại của `Screen`, `web/src/patient/patient.css:37`) đo được cao ~22 px ở 390 px dù khai báo 44 px; kịch bản mdd loại nút này khỏi kiểm tra 44 px. Cần điều phối viên xem.

## 6. Việc còn lại / rủi ro
- Chạy lại bước mất mạng khi outbox thật của WP vào; thử trên điện thoại thật (bàn phím số, tắt mạng thật).
- Ngưỡng ở `web/src/staff/dd/vitals.js` là bản sao; kiểm thử sẽ báo lệch nếu máy chủ đổi.
- Thủ thuật chỉ lọc `category = 'procedure'` (gồm cả ECG "CD03"); chưa có cấu hình riêng "việc của điều dưỡng".
- Nếu mở lượt khám lúc mất mạng thì không làm được (cần mạng để mở bệnh án lần đầu).
- Tin đẩy `dd_waiting` chưa thử với bộ quét thật của WP.
