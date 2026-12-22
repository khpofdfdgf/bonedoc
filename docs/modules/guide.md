# Trung tâm hướng dẫn (`/huong-dan`)

Đợt 9, nhóm HD. Mô-đun nền tảng `platform/modules/guide.js` (+ `guide/lib.js`), giao diện `web/src/site/guide/*`, bài ở `docs/guide/<nhóm>/<bài>.md` (định dạng: `docs/guide/README.md`). Không có bảng dữ liệu.

## API công khai (không đăng nhập, 90 lần/phút/IP)

| Đường dẫn | Trả về |
|---|---|
| `GET /api/platform/public/guide/index` | `{ total, groups: [{ slug, label, articles }], roles: [{ code, label, articles }] }` |
| `GET .../page?group=&slug=` | `{ title, description, html, toc, roles, role_labels, group, updated, prev, next }`; 404 nếu không có |
| `GET .../search?q=` | `{ q, results: [{ group, slug, title, description, url, snippet }] }` tối đa 20, tìm không dấu, mọi từ khóa phải có |
| `GET .../go?menu=\|app=\|screen=patient\|platform` | chuyển tới bài khớp `menus` / `apps` (nhóm đứng trước, rồi `order`); không có thì `/huong-dan` |

- Đọc thư mục khi khởi động và đọc lại khi tệp đổi (kiểm tối đa 5 giây một lần). Thư mục: `docs/guide` tính từ mô-đun, đổi bằng `GUIDE_DIR` (test). Bài lỗi front matter bị bỏ, cảnh báo một lần.
- HTML bài luôn qua `core/md.js`. Ảnh chỉ `docs/guide/img/<tên [a-z0-9._-]>.png|jpg|webp`, ≤ 150 KB, đúng chữ ký tệp, không liên kết tượng trưng, tối đa 2 ảnh / bài. Nhóm tên `img` bị từ chối.
- `pctx.site.register('guide', { meta, urls, asset })`: trang chủ, nhóm, bài có `body` dựng sẵn, JSON-LD `TechArticle` + `BreadcrumbList`, sitemap có `lastmod` = ngày sửa tệp.

## Nút "?"

Mở tab mới tới `go`: phần mềm nhân viên `?menu=<mã menu>` (nút `#hd` ở thanh trên), app `/m` `?app=m:<mã app>`, app người bệnh `?screen=patient` (dòng "Hướng dẫn dùng app" ở Tài khoản), `/platform` `?screen=platform`.

## Giới hạn đã biết

- `go` chưa trả được HTTP 302 vì `core/platform.js` chưa cho route trả chuyển hướng: hiện trả trang HTML nhỏ có `meta refresh` (noindex, no-store). Khi lõi thêm `q.redirect(url)` (trả 302), `guide.js` tự dùng.
