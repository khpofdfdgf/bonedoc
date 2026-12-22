# Module Trang web phòng khám (`modules/site.js`)

Đợt 6, nhóm PK. Mỗi phòng khám có trang web công khai `/pk/<MÃ>` (trang chủ, `dich-vu`, `bac-si`, `lien-he`). Quản lý soạn nháp, xem trước, xuất bản ở trang máy tính `site_editor` (menu "Trang web phòng khám", nhóm Quản trị).
Bảng riêng tiền tố `site_`. Không gắn tính năng gói thuê bao (mọi gói đều dùng được).

## Quyền
`site.manage`: vai trò `admin`, `manager`; chủ phòng khám luôn có (vai trò `owner,admin`). Có thể cấp riêng cho tài khoản ở trang Phân quyền. Ghi dữ liệu cần chủ đã chấp nhận Thỏa thuận xử lý dữ liệu (DPA) như mọi module khác; API công khai chỉ đọc (GET) nên không bị chặn.

## Bảng
- `site_content` (1 dòng, id = 1): `draft` + `draft_version`, `draft_by(_name)`, `draft_at`; `published` + `published_version`, `published_by(_name)`, `published_at`; `status` = `none | published | unpublished`. Nội dung là JSON đã làm sạch (`modules/site/lib.js sanitize`).
- `site_versions`: mỗi lần xuất bản một dòng (chỉ thêm; giữ `site.versions_kept` bản mới nhất).
- `site_media`: ảnh PNG/JPEG/WebP (`kind` = logo, cover, photo, other), `data` BLOB, `mime` lấy từ chữ ký tệp (magic bytes), `size` <= 1 MB, tối đa `site.max_media` ảnh.

## API quản lý (quyền `site.manage`, có audit `site.*`)
| Method | Đường dẫn | Việc |
|---|---|---|
| GET | `/api/site/state` | nháp, phiên bản, trạng thái, danh sách ảnh, lựa chọn (dịch vụ, người hành nghề, chi nhánh), giới hạn, nhắc/ lỗi xuất bản |
| PUT | `/api/site/draft` `{content, base_version?}` | lưu nháp; `base_version` lệch -> 409 |
| GET | `/api/site/preview` | dữ liệu công khai dựng từ nháp |
| POST | `/api/site/publish` `{version?}` | xuất bản (lỗi 400 kèm `errors`); trả `warnings` |
| POST | `/api/site/unpublish` | gỡ (409 nếu chưa xuất bản) |
| GET | `/api/site/versions` | lịch sử xuất bản |
| POST | `/api/site/media` `{kind, name, alt, data_url}` | tải ảnh (maxBody 1,7 MB): 400 sai loại, 413 quá lớn, 409 đủ số ảnh |
| PUT / GET / DELETE | `/api/site/media/:id` | sửa mô tả / xem / xóa (409 nếu đang hiện trên bản xuất bản; xóa thì tự gỡ khỏi nháp) |

## API công khai (không đăng nhập, giới hạn tần suất theo IP)
- `GET /api/public/site?clinic=MÃ`: chỉ bản đã xuất bản, 404 khi chưa. Trả `clinic` (tên, giới thiệu, ảnh, `booking_enabled`, email chung, `ad_cert_no`), `branches` (tên, địa chỉ, SĐT chi nhánh, số giấy phép hoạt động, giờ làm), `services` (nhóm -> dịch vụ + giá từ bảng `services` đang dùng, trừ nhóm/dịch vụ bị ẩn), `people` (họ tên, chức danh, chuyên khoa, giới thiệu, số GPHN, cơ sở, lịch làm từ `doctor_schedules`, ảnh nếu có đồng ý), `news` (chỉ khi có số + ngày giấy xác nhận).
- `GET /api/public/site/media/:id?clinic=MÃ`: ảnh đang được bản xuất bản dùng; `X-Content-Type-Options: nosniff`.
- Không bao giờ trả: SĐT, email cá nhân, tên đăng nhập, dữ liệu người bệnh.

## Dịch vụ cho lõi
`ctx.services.site = { publicMeta({ page, sub, origin }), sitemap() }` (đọc bởi `core/site-html.js`). `publicMeta` trả `{ title, description, image, jsonld }` hoặc `null` (chưa xuất bản; `sub` khác rỗng; trang không có nội dung: `dich-vu` cần có dịch vụ, `bac-si` cần có người, `lien-he` cần có chi nhánh). JSON-LD: schema.org `MedicalClinic` (name, url, telephone, address, openingHours, image, description). `sitemap()` trả `['', 'dich-vu', ...]` hoặc `[]`.

## Quy tắc xuất bản
- Cần tên hiển thị.
- Khối tin / ưu đãi bật và có tin -> phải có số và ngày giấy xác nhận (ngày không ở tương lai), nếu `site.ad_cert_required` bật (mặc định bật).
- Chỉ nhắc (không chặn): cụm từ cấm (`site.banned_phrases`), người hành nghề thiếu số GPHN, có ảnh nhưng chưa ghi nhận đồng ý.
- Nội dung chỉ là chữ (không nhận địa chỉ web hay HTML); giao diện React tự thoát.

## Giao diện
`web/src/site/clinic/` (`index.jsx`, `views.jsx`, `clinic.css`, tiền tố `sc-`), `web/src/pages/site_editor.jsx` + `web/src/pages/site/` (tiền tố `se-`). Kịch bản: `scripts/ui-flows/sitepk.js`. Dữ liệu mẫu: `scripts/seed-platform-demo.js` tạo trang đã xuất bản cho PK001.

## Giới hạn đã biết
- Ảnh công khai trả `Cache-Control: no-store` vì `core/app.js` đặt cố định cho phản hồi `q.file` (cần lõi hỗ trợ tiêu đề riêng để cache).
- Xem trước trong trang soạn là bản vẽ gọn từ dữ liệu nháp, không phải trang thật.
- Giờ làm của chi nhánh nhập tay ở trang soạn (bảng `branches` chưa có cột giờ).
