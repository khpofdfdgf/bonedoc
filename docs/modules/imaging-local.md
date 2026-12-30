# Thư viện Hình ảnh y khoa nội bộ

Module `imaging_local`, tự nạp từ `modules/imaging_local.js`. Menu `img_library`, nhãn **Hình ảnh y khoa**. API gốc `/api/imaging-local`. Ảnh gắn trực tiếp `patient_id`; không dùng `img_ext_*`, `clinical_*`, hóa đơn, giá, thanh toán hay đối soát.

## Dữ liệu và mã hóa

- `img_lib_studies`: mã study, bệnh nhân, chi nhánh, loại chụp, vị trí, ngày chụp, ghi chú, Study UID, người tạo, dấu xóa mềm/lý do.
- `img_lib_files`: metadata tối thiểu để hiển thị và đối chiếu; không lưu toàn bộ DICOM tags. JPG/PNG dùng `patient_match='ok'` vì không có metadata để đối chiếu và để không hiện cảnh báo DICOM; DICOM dùng `ok|mismatch|unknown`.
- `img_lib_file_parts`: từng phần 1 MiB, cột `data` là `ctx.crypto.encryptBuffer(phần)`. Xóa mềm xóa các phần nội dung, giữ metadata và lý do.
- `client_key` unique theo `(study_id, client_key)` kể cả bản đã xóa mềm; retry cùng tên/kích thước/loại nhận lại đúng tệp, khác tệp thì 409. Chấp nhận khóa đơn giản 8–64 ký tự chữ/số/`-`/`_` hoặc khóa thư viện có ít nhất ba dấu `:` (frontend ghép `study:path:size:mtime`, tối đa 512 ký tự).

## Ma trận quyền

`ktv` trong yêu cầu là vai trò hệ thống `technician`.

| Thao tác | Vai trò | Phạm vi |
|---|---|---|
| Tìm bệnh nhân, tạo/list/detail study, series, upload, download | `owner`, `manager`, `doctor`, `nurse`, `technician` | `owner/manager`: `patients`; vai trò lâm sàng: giao `patients` + `records`, và trong khu vực nhà chỉ đúng `branch_id` của tài khoản |
| Xóa mềm tệp/study | `owner`, `manager` | Cùng phạm vi trên |
| `admin`, partner, kế toán, tiếp tân, dược, thu ngân và vai trò khác | Không có route/menu | 403 |

Mọi API đều kiểm role ở route và scope ở truy vấn/đối tượng. Tìm bệnh nhân và list study lọc bằng `q.scope.sql`; detail/upload/series/download/delete nạp lại đối tượng và kiểm phạm vi. Với vai trò lâm sàng, chi nhánh khác trong cùng khu vực nhà bị chặn; khu vực khác chỉ mở khi cả phần `patients` và `records` được liên kết/chia sẻ. Đối tượng ngoài phạm vi trả 403; CSDL phòng khám khác không có dữ liệu. Không tin `patient_id`, tên, ngày sinh, MIME hay Study/Series UID do client gửi để đổi chủ sở hữu.

## Hợp đồng API

Tất cả API cần đăng nhập. Thao tác ghi cần header `X-Requested-With: clinic` (core kiểm CSRF). Lỗi theo core: `{ error, field?, ... }` với 400/401/403/404/409/413.

| API | Đầu vào chính | Kết quả |
|---|---|---|
| `GET /patients?q=&limit=20` | `q` tối đa 100 ký tự, `limit` 1–50 | Mảng `{id, code, full_name, dob, gender}` trong scope. Không audit từ khóa. |
| `POST /studies` | `{patient_id, modality, body_part?, study_date?, note?}` | `{id, code}`; `modality` ∈ CT/MR/XR/US/MG/OT; ngày `YYYY-MM-DD`. |
| `GET /studies?patient_id=&q=&modality=&before_id=&limit=50` | Lọc, `limit` 1–100 | Mảng study kèm `patient`, `file_count`, `mismatch_count`, `patient_match`. `q` tìm mã study/mã hoặc tên bệnh nhân/vị trí. |
| `GET /studies/:id` | — | Metadata, `patient`, `files`, `patient_match`, `can_delete`. |
| `POST /studies/:id/delete` | `{reason}` | Xóa mềm study và các tệp, xóa phần nội dung, audit mức cao. |
| `POST /studies/:id/files` | `{name, size, kind, client_key?}` | `kind=dicom|image`; `{id, parts, part_size, status}`. Retry cùng `client_key` trả thêm `duplicate`, `have`, và `file` nếu đã sẵn sàng. |
| `PUT /files/:id/parts/:n` | `{data}` base64 | `{ok, n, size}`; phần tối đa 1 MiB, route `maxBody: 2e6`. Sai base64/độ dài/vị trí: 400. |
| `POST /files/:id/complete` | `{}` | `{ok, file, warning?}`; kiểm đủ phần, kích thước thật, magic, SHA-256, pixel/frame, MIME, đối chiếu bệnh nhân. |
| `GET /studies/:id/series` | — | `{study, series:[{key,label,modality,count,files:[{id,url,name,instance_no,kind,patient_match}]}]}`. |
| `GET /files/:id/download` | — | Bytes đã giải mã, MIME do server suy ra, `Cache-Control: no-store`, không URL công khai. |
| `POST /files/:id/delete` | `{reason}` | Xóa mềm metadata, xóa phần nội dung, audit mức cao. |

### Gom series

- JPG/PNG: một nhóm `images`.
- DICOM: khóa `dicom:<StudyInstanceUID>:<SeriesInstanceUID>`; thiếu một trong hai UID thì tách theo tệp, tránh gộp nhầm. File sắp theo `InstanceNumber`, rồi `id`.
- Không tin thứ tự client gửi. `series_desc` chỉ là metadata hiển thị, không đưa vào audit/log.

### Đối chiếu bệnh nhân

`complete` đọc tiêu đề bằng `modules/imaging/dicom.js`, so họ tên + ngày sinh với bệnh nhân trong DB. Không tự đổi bệnh nhân. `mismatch` và `unknown` trả `warning`; `mismatch` ghi thêm audit `patient_mismatch` mức cao, không ghi tên/ngày sinh/DICOM tags.

## Kiểm tra tệp

- Đuôi cho phép: `.dcm`, `.jpg`, `.jpeg`, `.png`; từ chối PDF/HEIC/SVG/HTML và DICOM không đuôi.
- Magic bytes: `DICM` ở offset 128, JPEG SOI, PNG signature. MIME do server suy ra và phải khớp đuôi.
- Kích thước khai báo phải bằng số byte thật sau ghép; đủ mọi phần; SHA-256 do server tính.
- DICOM phải có Pixel Data đầy đủ: tệp bị cắt ở phần pixel bị từ chối, kể cả khi chiều dài khai báo đã bị chỉnh nhỏ hơn dữ liệu cần cho rows/cols/frames/bits. Pixel Data đóng gói (RLE/JPEG) phải đủ item và có Sequence Delimitation Item. Tệp bị từ chối không ở trạng thái `ready` và các phần đã tải bị xóa.
- Ảnh: tối đa 100 triệu điểm ảnh. DICOM: tối đa 5.000 frame, cạnh 32.768, tích rows×cols 100 triệu.
- Mặc định 100 MiB/tệp và 512 MiB/study; 413 khi vượt. `client_key` nhận khóa đơn giản 8–64 ký tự hoặc khóa thư viện `study:path:size:mtime` (tối đa 512 ký tự).
- Tên tệp cắt path và ký tự HTML/Windows, chỉ phục vụ hiển thị/tải về.

## Audit

Ghi `create`, `upload`, `view` bệnh nhân/study/list/series, `download`, `delete`, `patient_mismatch`. Chi tiết chỉ gồm ID, số lượng, kích thước, loại tệp, SHA-256, `patient_match`, lý do xóa. Không ghi từ khóa tìm kiếm, tên/ngày sinh bệnh nhân, tên tệp, toàn bộ DICOM tags hay metadata DICOM. `mismatch` và xóa có `level: high`.

## Giới hạn còn lại

- `shortcut`: complete/download ghép toàn tệp trong RAM để giữ thay đổi nhỏ; nâng lên streaming/Range khi đo tải thật và cần giảm peak RSS.
- Chưa có job dọn upload dở quá 24 giờ, quota tenant, retention/backup policy hay thumbnail. Cần chốt chính sách lưu hồ sơ trước khi thêm job.
- Chưa kiểm với bộ DICOM thật đã khử nhận dạng; codec/transfer syntax vẫn do trình xem hiện có quyết định.
- Lượt sửa đã chạy mục tiêu `tests/imaging-local.test.js` 7/7 và `tests/guide-coverage.test.js` 2/2. Không chạy full suite hay build trong lượt này.
- Tích hợp toàn hệ thống cần trang `web/src/pages/img_library.jsx`; bài hướng dẫn cho menu mới đã có tại `docs/guide/can-lam-sang/thu-vien-hinh-anh-y-khoa.md`.