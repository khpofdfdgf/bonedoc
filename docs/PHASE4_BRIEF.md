# Đợt "Hoàn thiện tới giai đoạn 4" + làm lại giao diện

Đọc kèm `docs/DEV_BRIEF.md` (vẫn áp dụng: chỉ sửa tệp của mình, không thư viện ngoài, không sửa core...).
Ngày hiện tại: 2026-12-20. Node 24. Chạy test: `node --test --no-warnings tests/<module>.test.js`.

## 1. Mục tiêu

- Mọi tính năng trong `docs/spec/0X.json` có `phase` từ 1 đến 4 phải **chạy được**: API + giao diện + test, đạt `acceptance`.
- Phần tích hợp bên ngoài (cổng BHYT, hóa đơn điện tử, đơn thuốc quốc gia, SMS/Zalo, chữ ký số, ngân hàng) vẫn là adapter `mock`: coi là xong nếu luồng chạy đủ ở chế độ mock và dữ liệu xuất ra đúng cấu trúc; ghi chú "cần đăng ký với nhà cung cấp/cơ quan".
- Tính năng phase 5-7: không bắt buộc. Không làm trừ khi cần cho phase ≤ 4.

## 2. Cập nhật trạng thái đặc tả (bắt buộc)

Trong tệp đặc tả của nhóm mình (`docs/spec/0X.json`, chỉ bạn sửa tệp này), thêm vào **mọi** tính năng:
- `"status"`: `"done"` | `"partial"` | `"todo"`
- `"status_note"`: một câu ngắn tiếng Việt (đã làm gì / còn thiếu gì / cần ai xác nhận).
Phase ≤ 4 phải là `done`, hoặc `partial` kèm lý do không làm được trong code (cần đăng ký, cần dữ liệu chuẩn Bộ Y tế, cần chuyên gia xác nhận). Giữ nguyên các trường khác và định dạng JSON (UTF-8, thụt 2 dấu cách).

## 3. Thay đổi ở core từ đợt trước (phải tuân theo)

- **Mã hóa cột** (`core/db.js` `ENCRYPTED`): `patients.phone, guardian_phone, allergy, medical_history`, `clinical_encounters.history, extra_allergy`, `appointments.guest_phone`, `reminders.phone`, `crm_dnc.phone`, `patient_merges.snapshot`. Ghi bản rõ như bình thường (trigger tự mã hóa); `db.all/db.get` tự giải mã. **Không** so sánh, `LIKE`, `ORDER BY`, `GROUP BY`, nối chuỗi, `json_object` trên các cột này trong SQL. Tìm theo SĐT: `phone_hash = ph_hash(?)` (patients, crm_dnc), `guest_phone_hash = ph_hash(?)` (appointments). Cần mã hóa thêm cột nào thì ghi vào mục "Đề xuất sửa core".
- **Quyền hạn riêng** (`core/app.js`): module khai báo `permissions: { 'mod.key': { label, roles: [...] } }`; route dùng `['perm:mod.key']` hoặc trộn với vai trò; trong handler dùng `q.user.can('mod.key')`, `q.user.allowed([...])`. Admin cấp thêm/thu hồi từng người. Quyền mới cần thiết cho phase ≤ 4 thì khai báo theo cách này.
- `q.fail(status, message, extra)`: `extra` (vd. `{ field: 'dob' }`) được trả kèm trong JSON lỗi.
- Đổi mật khẩu, tài khoản: chỉ core. Không đụng.

## 4. Hợp đồng giao diện (agent giao diện làm, các agent module dùng)

Agent giao diện sở hữu `public/core.js`, `public/style.css`, `public/index.html`, `public/icons.js` (mới). Các agent module chỉ sửa `public/modules/<key>.js` của mình và dùng:

- `App.icon(name, size = 18)` → chuỗi SVG (màu theo chữ, `aria-hidden`). Tên hợp lệ:
  - Điều hướng: `home dashboard users user user-plus user-check id-card calendar calendar-plus calendar-check clock list-ordered repeat clipboard-list stethoscope file-medical flask scan pill package truck handshake receipt wallet invoice chart briefcase calendar-clock timer banknote heart megaphone message shield log building settings lock database alert-triangle bell`
  - Thao tác: `search plus edit trash check x save printer download upload refresh filter eye eye-off phone logout key menu chevron-down chevron-right arrow-left info external`
- `App.empty(text, icon)` → khối "chưa có dữ liệu" có icon. Dùng thay cho dòng chữ xám trong bảng rỗng.
- Lớp CSS dùng chung (agent giao diện định kiểu, giữ tương thích lớp cũ `card row pri danger tag ok|warn|bad muted warn grid stat tabs login`):
  - `.toolbar`: hàng ô tìm/lọc + nút, tự xuống dòng.
  - `.stats` + `.stat` (`.stat .label`, `.stat .value`): thẻ số liệu.
  - `button.ghost` (nút phụ), `button.btn-icon` (nút chỉ có icon: bắt buộc `title` và `aria-label`).
  - `.form-grid`: lưới ô nhập 2-3 cột, co về 1 cột trên điện thoại. `label` bọc `input/select/textarea`.
  - `td.num`, `th.num`: số căn phải. Bảng tự có kiểu (viền nhẹ, hàng xen màu, tiêu đề dính).
  - `.badge` = `.tag`.
- Nút có icon: `<button class="pri">${App.icon('plus')} Thêm bệnh nhân</button>`.
- **Khung trang hiển thị tiêu đề** (icon + tên tab) phía trên nội dung. Trang module **không** lặp lại tiêu đề trang; bắt đầu bằng `.toolbar` hoặc `.card` có `h3` cho từng phần.
- Không màu cứng ngoài biến CSS của `style.css` (`var(--...)`). Không `onclick="..."`.

## 5. Kiểm tra giao diện

Chụp màn hình bằng Chrome headless, CSDL tạm (không đụng `data/clinic.db`):
```
node %KIROCREW_SCRATCH%\uishot\shot.js <thư_mục_ảnh> bacsi:clin_exam,tieptan:patients 1366 860
```
Tài khoản mẫu: `admin quanly bacsi dieuduong ktv tieptan duocsi thungan ketoan nhansu bacsi_tieptan`. Muốn có dữ liệu trong ảnh: `set SEED=<tệp.js>` với `module.exports = async (api) => { await api('tieptan', 'POST', '/api/reception/patients', {...}); }`. Xem ảnh bằng công cụ đọc tệp ảnh; sửa đến khi không vỡ bố cục, không lỗi console.

## 6. Báo cáo cuối (ngắn, tiếng Việt)

1. Tính năng phase ≤ 4: số `done` / `partial` (kèm lý do) — đã ghi vào JSON.
2. Tệp đã sửa/tạo.
3. Test: số pass của tệp test của mình; kết quả chạy toàn bộ `tests/*.test.js` một lần cuối (lỗi ở tệp người khác thì chỉ ghi lại).
4. Ảnh chụp giao diện (đường dẫn).
5. Đề xuất sửa core / khóa pháp lý mới (ghi khóa vào `docs/legal-keys/<module>.json` như đợt trước).
