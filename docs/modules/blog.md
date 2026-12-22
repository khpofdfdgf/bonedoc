# Mô-đun blog (bài viết trên trang phần mềm)

`platform/modules/blog.js`, bảng `blog_*` trong `data/platform.db`: `blog_posts` (slug duy nhất, trạng thái draft / published / unpublished), `blog_slugs` (địa chỉ cũ -> bài, để chuyển hướng 301),
`blog_media` (ảnh PNG / JPEG / WebP, lưu BLOB, kiểm chữ ký tệp, tối đa 1 MB, 20 ảnh mỗi bài), `blog_log` (nhật ký từng bài). Mọi thao tác admin cũng ghi nhật ký nền tảng (`post_*`).

## API admin (vai trò sysadmin)
| Việc | Đường dẫn |
|---|---|
| Danh sách, đếm theo trạng thái, nhắc quảng cáo | `GET /api/platform/posts?status=` |
| Chi tiết (nội dung, ảnh, địa chỉ cũ, nhật ký) | `GET /api/platform/posts/:id` |
| Tạo nháp | `POST /api/platform/posts` `{ title, slug?, seo_title?, description?, body? }` |
| Sửa | `PUT /api/platform/posts/:id` (cũng đặt `cover_media_id`) |
| Xuất bản / gỡ | `POST /api/platform/posts/:id/publish`, `/unpublish` (xuất bản cần tiêu đề, mô tả, nội dung) |
| Xóa (không xóa bài đang xuất bản) | `DELETE /api/platform/posts/:id` |
| Tải ảnh `{ data: base64 }` | `POST /api/platform/posts/:id/media`; xem `GET .../media/:mid`; xóa `DELETE .../media/:mid` |
| Xem trước Markdown | `POST /api/platform/posts/preview` `{ body, post_id? }` |

## API công khai (chỉ bài đã xuất bản)
`GET /api/platform/public/posts?page=&size=` (size 1-20), `GET /api/platform/public/posts/:slug` (địa chỉ cũ trả `{ redirect }`), `GET /api/platform/public/posts/media/:id`.
Trang HTML `/phan-mem/bai-viet/<slug>`: BlogPosting + BreadcrumbList, `og:type=article`, ngày đăng / sửa, vào sitemap kèm `lastmod`. Nháp và bài đã gỡ: 404, không vào sitemap. Địa chỉ cũ của bài đang xuất bản: 301.

## Quy tắc
- Slug: tự sinh bằng `md.slugify` (tối đa 60 ký tự, cắt ở ranh giới từ), sửa được; trùng thì thêm `-2`. Slug cũ chỉ giữ chuyển hướng nếu bài từng xuất bản.
- Markdown qua `core/md.js` (không HTML thô). Ảnh trong bài chỉ nhận `/api/platform/public/posts/media/<id>` của chính bài.
- Cache ảnh công khai: handler trả thêm `cache: 'public, max-age=86400'`; `json()` trong `core/platform.js` cần đọc trường này để đặt `Cache-Control` (việc của người tích hợp, chưa có thì ảnh `no-store`).
- Khóa pháp lý: `docs/legal-keys/wave9_pm.json`. Bài mẫu: `node scripts/seed-pm-demo.js` (máy chủ dừng), xóa trước khi chạy thật.