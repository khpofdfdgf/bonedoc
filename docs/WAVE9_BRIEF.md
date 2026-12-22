# Đợt 9: trang SEO, hướng dẫn sử dụng, hoàn thiện tính năng, cấu hình

Yêu cầu: "xây dựng các trang seo, hướng dẫn sử dụng, hoàn thiện toàn bộ các tính năng, cấu hình".

Cách hiểu (đã chốt, báo người dùng; người dùng có thể đổi):
1. **Trang SEO**: máy chủ trả sẵn NỘI DUNG chính của trang công khai (không chỉ thẻ `<head>`), thêm trang con cho máy tìm kiếm:
   trang phần mềm theo tính năng, theo loại phòng khám, hỏi đáp, bài viết; trang phòng khám theo từng dịch vụ, từng người hành nghề, từng tin.
2. **Hướng dẫn sử dụng**: trung tâm hướng dẫn công khai `/huong-dan` (theo vai trò, theo mục), nút "?" trong phần mềm nhân viên, app `/m`,
   app người bệnh, cổng `/platform` mở đúng bài; hướng dẫn cài đặt và vận hành cho chủ phần mềm.
3. **Hoàn thiện tính năng**: làm nốt các tính năng `partial` trong `docs/spec/*.json` làm được bằng mã (không cần đối tác ngoài), cập nhật trạng thái.
   Tính năng cần nhà cung cấp / cơ quan (SMS brandname, BHYT, PACS thật, chữ ký số CA, đơn thuốc quốc gia, máy xét nghiệm, Zalo OA...) giữ `partial`, ghi rõ cần gì.
4. **Cấu hình**: "Thiết lập phòng khám" (việc cần làm khi bắt đầu, có trạng thái), cài đặt đúng kiểu ô và tìm được mọi cài đặt ở một chỗ,
   trang "Cấu hình hệ thống" ở `/platform` (sẵn sàng chạy thật), bộ tệp cấu hình triển khai `deploy/`.

Chia hai lượt: **9a** (8 nhóm cùng lúc) rồi **9b** (nội dung hướng dẫn, việc phụ thuộc 9a). Giới hạn 8 nhóm để máy không quá tải (mỗi nhóm chạy Chrome + Vite).

| Lượt | Nhóm | Việc |
|---|---|---|
| nền | (điều phối) | `core/md.js`, khe nội dung `<!--SITE_BODY-->`, mục `guide` / `survey`, `/phan-mem` hai cấp, sitemap có `lastmod`, mẫu email mới, menu `/platform` |
| 9a | PM | Trang phần mềm: tính năng, giải pháp, hỏi đáp, bài viết (admin hệ thống soạn) |
| 9a | PK | Trang phòng khám: trang từng dịch vụ / người hành nghề / tin, JSON-LD, ô SEO trong trình soạn |
| 9a | HD | Nền hướng dẫn: đọc `docs/guide`, trang `/huong-dan`, tìm kiếm, nút "?" trong mọi app, bài khung |
| 9a | CH | Cấu hình: Thiết lập phòng khám, cài đặt có kiểu, tìm cài đặt, Cấu hình hệ thống, `deploy/` |
| 9a | HR | `core/pdf.js` (không thư viện, phông tiếng Việt), PDF hợp đồng và phiếu lương, báo phiếu lương qua email |
| 9a | QL | Sao lưu tự động trong máy chủ + cảnh báo, báo cáo theo lịch qua email, trang khảo sát công khai |
| 9a | GH | Giao thuốc: nhiệt độ chuỗi lạnh, đơn đã ký, mã hết hạn, lọc ngày, tệp hóa đơn đối tác mua thuốc |
| 9a | CT | DICOM nén (RLE, JPEG, JPEG lossless, deflate, big endian), tải ảnh khi mất mạng, kiểm phạm vi CCHN |
| 9b | HD-A/B/C | Nội dung hướng dẫn cho từng mục và vai trò (đọc mã giao diện thật, ảnh chụp từ kịch bản) |
| 9b | KB | Nhắc thuốc mạn tính / sắp hết thuốc qua app trước |
| 9b | TG | Giờ hiển thị: cột `created_at` (UTC) hiện đúng giờ Việt Nam |
| 9b | PDF | Xuất PDF cho báo cáo (QL-20, KT-28), hồ sơ bảo hiểm (KT-24) |

## Quy ước chung (mọi nhóm)

- Node 24, KHÔNG thư viện phía máy chủ, KHÔNG thêm gói npm; React chỉ trong `web/`. Windows PowerShell 5.1. Chữ tiếng Việt, từ dễ hiểu.
- Không commit / stash / reset / checkout / push; không chạy server thật cổng 3000; không đụng `data/`; không chạy `scripts/test-all.js`. Chỉ sửa tệp mình sở hữu.
  Cần sửa tệp của nhóm khác: ghi vào báo cáo cuối ("Việc cho người tích hợp"), không tự sửa.
- Mỗi việc có test; test không phụ thuộc giờ trong ngày; trả lại biến môi trường sau test. Kịch bản giao diện cũ phải xanh.
  Kịch bản: `node scripts/ui-check.js --build --entries <...> --users none [--seed X] --flow scripts/ui-flows/<x>.js --out "$env:KIROCREW_SCRATCH\<nhóm>-<x>"`.
- Dữ liệu cá nhân (Luật Bảo vệ dữ liệu cá nhân 91/2025/QH15, Nghị định 356/2025/NĐ-CP): không đưa SĐT / email / dữ liệu sức khỏe vào trang công khai,
  nhật ký, thông báo đẩy, email (email chỉ báo "có X, đăng nhập để xem"). Bí mật chỉ từ biến môi trường; API không trả giá trị bí mật.
- Trang công khai: mọi giá trị chèn vào HTML phải thoát; nội dung soạn (bài viết, tin) đi qua `core/md.js`; JSON-LD qua `ldJson` của `core/site-html.js`.
  Không hứa tính năng chưa có. Quảng cáo dịch vụ khám chữa bệnh có quy định riêng (cần xác nhận nội dung): nhắc trong trình soạn, ghi khóa pháp lý chờ luật sư
  vào `docs/legal-keys/wave9_<nhóm>.json` (giống các đợt trước).
- Mỗi nhóm viết luôn bài hướng dẫn cho phần mình làm vào `docs/guide/...` theo định dạng ở `docs/guide/README.md` (nhóm HD tạo ở đầu lượt; trước khi có thì
  theo mục "Định dạng bài hướng dẫn" dưới đây).
- Báo cáo cuối: bảng việc, tệp đã đổi, API mới, test (lệnh + kết quả), quyết định, việc cho người tích hợp, việc cần người thật.

### Định dạng bài hướng dẫn (`docs/guide/**/*.md`)

```
---
title: Đăng ký khám cho người bệnh          # bắt buộc, ≤ 70 ký tự
description: Tạo lượt khám mới ...          # bắt buộc, ≤ 160 ký tự (mô tả cho máy tìm kiếm)
roles: [receptionist, manager]              # mã vai trò (core/accounts.js ROLES), 'patient', 'partner', 'sysadmin', 'operator'
menus: [register]                           # mã menu phần mềm nhân viên (docs/phan-quyen.md) mà nút "?" mở bài này
apps: [m:tt]                                # app /m theo vai trò (web/src/staff/apps.js), 'patient', 'platform'
order: 10                                   # thứ tự trong nhóm
---
Đoạn mở đầu một hai câu: bài này giúp làm gì.

## Các bước
1. Mở menu **Đăng ký khám**.
2. ...

> **Lưu ý:** ...
```

- Đường dẫn: `docs/guide/<nhóm>/<bài>.md` -> `/huong-dan/<nhóm>/<bài>` (chữ thường không dấu, gạch nối). Nhóm: `bat-dau`, `tiep-don`, `kham-benh`, `can-lam-sang`,
  `nha-thuoc`, `giao-thuoc`, `tai-chinh`, `nhan-su`, `cham-soc-khach-hang`, `quan-tri`, `trang-web`, `app-dien-thoai`, `doi-tac`, `app-nguoi-benh`, `quan-tri-he-thong`, `van-hanh`.
- Markdown cho phép (đúng phần `core/md.js` hiểu): `##`/`###`, đoạn, **đậm**, *nghiêng*, `mã`, danh sách `-` và `1.`, trích dẫn `>`, bảng `|`,
  liên kết `[chữ](/huong-dan/...)` hoặc `https://...`, ảnh `![mô tả](/huong-dan/img/<tệp>)` (tệp ở `docs/guide/img/`, JPEG hoặc PNG ≤ 150 KB, tối đa 2 ảnh / bài).
  Không HTML thô.
- Nội dung đúng giao diện thật: đọc mã trang (`web/src/pages/...`, `web/src/staff/...`, `web/src/patient/...`), dùng đúng nhãn nút, tên menu.

## Nền ĐÃ CÓ (điều phối đã làm; KHÔNG sửa các tệp này, cần thêm gì thì ghi vào báo cáo)

Tệp nền: `core/md.js`, `core/site-html.js`, `core/crypto.js`, `core/db.js`, `core/app.js`, `web/site.html`, `web/src/site/main.jsx`, `web/src/site/common/*`,
`web/src/site/site.css` (phần chung), `web/src/platform/ctx.js`, `scripts/ui-check.js`, `scripts/test-all.js`, `README.md`, `docs/spec/*.json`.

- **`core/md.js`** (test `tests/md.test.js`): `render(src, { imageOk, idPrefix, maxImages }) -> { html, toc: [{ level, id, text }], text }`, `slugify(s)`,
  `excerpt(text, n)`, `safeHref(u)`, `esc(s)`. HTML ra đã thoát hết, không nhận HTML thô; liên kết chỉ `https:`, `http:`, `mailto:` (không `?`), `tel:`, `/...`, `#...`;
  ảnh chỉ khi `imageOk(src)` trả true hoặc trả địa chỉ thay thế (mặc định chỉ `/...`). Bảng dùng lớp `md-c` / `md-r` (không có `style`). `#` hạ thành `<h2>`.
  Chỉ HTML từ `md.render()` (hoặc `ssrPage`) mới được đưa vào `dangerouslySetInnerHTML` phía giao diện.
- **`core/site-html.js`** (test `tests/site-foundation.test.js`):
  - Đường dẫn: `/pk/<MÃ>[/<trang>[/<mục>]]`, `/phan-mem[/<trang>[/<mục>]]`, `/huong-dan[/<nhóm>[/<bài>]]`, `/huong-dan/img/<tệp>.png|jpg|jpeg|webp`,
    `/khao-sat/<MÃ>/<mã phiếu 16-128 ký tự [A-Za-z0-9_-]>`, `/tai-app`. Nhóm hướng dẫn KHÔNG được tên `img`.
  - `pctx.site.register(section, { meta, urls, asset })`. `meta({ section, code, page, sub, origin })` trả `null` (404) hoặc
    `{ title, description, image ('/...'), jsonld (đối tượng hoặc mảng), noindex, status, body (HTML dựng sẵn), redirect ('/phan-mem/...': 301),
    ogType ('article'), published, modified (ISO), verify: { google, bing } (mã xác minh Search Console / Bing, kiểm dạng sẵn) }`. `urls({ origin })` trả chuỗi hoặc `{ loc, lastmod }`. `asset(name)` (chỉ `guide`) trả `{ type, body: Buffer }`.
  - `body` chèn vào `#root` (máy tìm kiếm, người tắt JS đọc được); React vẽ đè. Dựng bằng `ssrPage({ brand, home, nav, crumbs, h1, lead, html, foot })`
    (thoát hết trừ `html` đã an toàn). `crumbsLd(origin, [[tên, đường dẫn]...])` trả JSON-LD `BreadcrumbList`. Xuất thêm `pathOf`, `esc`, `clip`.
  - Phần `clinic` (có sẵn) gọi `ctx.services.site.publicMeta({ page, sub, origin })` và `.sitemap()` của phòng khám; `sitemap()` nay nhận phần tử
    `'dich-vu'`, `'dich-vu/<slug>'` hoặc `{ loc: 'tin/<slug>', lastmod }` (tương đối với `/pk/<MÃ>`).
  - Phần `survey` (có sẵn): luôn noindex, `Referrer-Policy: no-referrer`, `no-store`; tiêu đề do `ctx.services.survey.publicMeta({ token })` của phòng khám
    (`{ title }`, `null` = phiếu không còn dùng được -> 404). Không vào sitemap.
  - Trang 404 / noindex có `X-Robots-Tag: noindex`; khung app `/`, `/app`, `/m`, `/platform` có `X-Robots-Tag: noindex, nofollow`. `robots.txt` cho phép `/huong-dan`.
- **Giao diện công khai**: `web/src/site/common/route.js` có `softwarePath(trang, mục)`, `guidePath(nhóm, bài)`, `surveyPath(mã, mã phiếu)`;
  `main.jsx` tải lười `./guide/index.jsx` (nhóm HD), `./survey/index.jsx` (nhóm QL) (bản khung). `common/Layout.jsx` có `PageLoading`
  (màn chờ cả trang hiện nội dung máy chủ dựng sẵn, `common/ssr.js`). `site.css` có lớp `.sx-ssr*` (khung dựng sẵn), `.sx-md` (nội dung Markdown), `.md-table`.
- **`/platform`**: menu "Bài viết" (`posts`, trang khung `web/src/platform/pages/posts.jsx`, nhóm PM) và "Cấu hình hệ thống"
  (`readiness`, `web/src/platform/pages/readiness.jsx`, nhóm CH). Kịch bản `pl` đếm 10 mục menu.
- **Email** (`platform/modules/email/lib.js`): mẫu `report_ready` {report, clinic, link}, `payslip_ready` {period MM/YYYY, clinic, link},
  `backup_alert` {clinic, problem ∈ 'sao lưu lỗi' | 'quá hạn sao lưu' | 'kiểm tra bản sao lưu lỗi', time}, `security_notice`. `link` chỉ `https://...` hoặc `/...`.
  Gửi từ phòng khám: `ctx.platform?.services?.email?.send({ to, template, vars }, { tenant: ctx.tenant?.code ?? ctx.platform?.code, ref })`
  (mô phỏng khi chưa cấu hình; lỗi gửi không được làm hỏng việc chính; `live()` cho biết chạy thật).
- **Mã hóa**: `users.email` lưu bản mã + `email_hash` (tìm bằng `email_hash = em_hash(?)`); `ph_lab_orders.result_text`, `result_file` lưu bản mã (KT-25).
  Cần mã hóa cột mới chứa dữ liệu cá nhân / sức khỏe: ghi vào báo cáo (điều phối thêm vào `core/db.js` `ENCRYPTED`), hoặc tự mã hóa bằng `q.crypto` / `ctx.crypto` như các mô-đun cũ.
- **Khóa chủ**: `C.keySource()` trả 'CLINIC_KEY' hoặc đường dẫn tệp khóa (không trả giá trị). Máy chủ dừng nếu khóa không khớp dữ liệu (`tests/key-guard.test.js`).

## Nhóm PM: trang phần mềm

Sở hữu: `platform/modules/marketing.js`, `platform/modules/marketing/*` (mới: nội dung), `platform/modules/blog.js` (mới), `web/src/site/software/*`,
`web/src/platform/pages/posts.jsx`, `tests/site-software.test.js`, `tests/blog.test.js` (mới), `scripts/ui-flows/pm*.js`, `docs/guide/quan-tri-he-thong/bai-viet.md`.

1. `/phan-mem/tinh-nang` và `/phan-mem/tinh-nang/<slug>` cho từng nhóm tính năng (12 nhóm theo `docs/spec/01..13.json`): lời giới thiệu riêng 300-600 chữ,
   danh sách tính năng (lấy từ spec, `partial` ghi "cần đăng ký nhà cung cấp" nếu là lý do), liên kết sang bảng giá / dùng thử / tính năng liên quan.
2. `/phan-mem/giai-phap/<slug>`: phòng khám đa khoa, phòng khám chuyên khoa, nha khoa, chẩn đoán hình ảnh, chuỗi nhiều chi nhánh, phòng khám có nhà thuốc và giao thuốc.
3. `/phan-mem/hoi-dap`: 15-25 câu (FAQPage). Câu trả lời đúng sự thật của phần mềm (dữ liệu lưu ở đâu, mã hóa, thử miễn phí, cần gì để gửi SMS...).
4. Bài viết: `/phan-mem/bai-viet` (danh sách, phân trang) và `/phan-mem/bai-viet/<slug>`. Admin hệ thống soạn ở `/platform` mục "Bài viết": nháp / xuất bản / gỡ,
   slug (tự sinh từ tiêu đề, sửa được, slug cũ chuyển hướng 301), tiêu đề SEO, mô tả, ảnh bìa (PNG/JPEG/WebP ≤ 1 MB, kiểm chữ ký tệp), nội dung Markdown (`core/md.js`),
   ngày đăng / sửa, nhật ký. JSON-LD `BlogPosting` + `BreadcrumbList`. 3 bài mẫu (ghi rõ "bài mẫu" trong seed, không trích luật sai).
5. Mọi trang có `body` dựng sẵn, `BreadcrumbList`, `SoftwareApplication` / `Organization` (thông tin công ty khi đã có `platform.company_*`), liên kết nội bộ ở đầu / cuối trang.

## Nhóm PK: trang web phòng khám

Sở hữu: `modules/site.js`, `modules/site/*`, `web/src/site/clinic/*`, trang soạn `site_editor` (`web/src/pages/` của trang web phòng khám), `tests/site-clinic.test.js`,
`scripts/ui-flows/pk*.js`, `docs/guide/trang-web/*.md`.

1. Trang con: `/pk/<MÃ>/dich-vu/<slug>`, `/pk/<MÃ>/bac-si/<slug>`, `/pk/<MÃ>/tin/<slug>` (tin / ưu đãi đã có). Slug tự sinh, duy nhất, sửa được, slug cũ chuyển hướng 301.
2. JSON-LD: `MedicalClinic` đủ hơn (giờ mở cửa theo ngày, `priceRange`, `medicalSpecialty`, `sameAs` khi có), `Physician` (chuyên khoa, nơi làm), dịch vụ + giá (`Offer`),
   tin (`NewsArticle`), `BreadcrumbList`. Ảnh người hành nghề chỉ khi đã có đồng ý (như hiện nay).
3. Trình soạn: tiêu đề / mô tả SEO theo trang, ảnh chia sẻ, "không cho máy tìm kiếm" (noindex), mã xác minh Google Search Console (`google-site-verification`,
   kiểm `^[A-Za-z0-9_-]{10,100}$`), xem trước kết quả tìm kiếm. Nhắc quy định quảng cáo dịch vụ khám chữa bệnh.
4. `body` dựng sẵn cho mọi trang phòng khám; sitemap có trang con + `lastmod` (giờ xuất bản).

## Nhóm HD: nền hướng dẫn

Sở hữu: `platform/modules/guide.js` (mới), `web/src/site/guide/*`, `docs/guide/README.md` + bài khung, `docs/guide/img/`, nút "?" ở `web/src/shell/Layout.jsx` (chỉ nút),
thanh trên app `/m` (`web/src/staff/Shell.jsx`, chỉ nút), `web/src/patient/screens/account.jsx` (chỉ một dòng "Hướng dẫn dùng app"), cổng `/platform` (chỉ liên kết),
`tests/guide.test.js` (mới), `scripts/ui-flows/hd*.js`.

1. Đọc `docs/guide/**/*.md` khi khởi động (bộ nhớ đệm; kiểm front matter, bài lỗi bị bỏ qua và ghi cảnh báo), mục lục theo nhóm và theo vai trò, tìm không dấu,
   API công khai `/api/platform/public/guide/index|page|search|for` (`for?menu=<mã>` / `?app=<mã>` -> bài phù hợp nhất), ảnh `/huong-dan/img/<tệp>` (cache).
2. `pctx.site.register('guide', { meta, urls })` có `body` dựng sẵn; JSON-LD `TechArticle` + `BreadcrumbList`; trang chủ hướng dẫn có ô tìm, nhóm theo vai trò.
3. Nút "?" (mở tab mới): phần mềm nhân viên theo menu đang mở; app `/m` theo vai trò; app người bệnh; `/platform`. Không có bài thì mở trang chủ hướng dẫn.
4. Bài khung: `docs/guide/bat-dau/*` (bắt đầu nhanh cho chủ phòng khám, đăng nhập bằng tên / email / SĐT, đổi mật khẩu và 2FA), `docs/guide/app-nguoi-benh/*`
   (đăng nhập, cài app, nhận hồ sơ). Nhóm 9b viết phần còn lại.

## Nhóm CH: cấu hình

Sở hữu: `modules/setup.js` (mới), phần cấu hình của `modules/admin.js` (`/api/adm/config*`), `web/src/pages/adm_settings.jsx`, `web/src/pages/admin/Settings*.jsx`,
`web/src/pages/adm_setup.jsx` (mới), thẻ thiết lập trên `web/src/pages/adm_dashboard.jsx`, `platform/modules/readiness.js` (mới), `web/src/platform/pages/readiness.jsx`,
`deploy/**` (mới), `docs/VAN_HANH.md` (mới), `tests/setup.test.js`, `tests/readiness.test.js` (mới), `scripts/ui-flows/ch*.js`, `docs/guide/quan-tri/*.md`, `docs/guide/van-hanh/*.md`.

1. "Thiết lập phòng khám" (menu `adm_setup`, chủ + quản trị): khoảng 15 việc (thông tin phòng khám, chi nhánh và giờ làm việc, tài khoản nhân viên, bảng giá dịch vụ,
   danh mục thuốc và tồn đầu, mẫu in, kênh thông báo người bệnh, trang web, mã QR app người bệnh, 2FA cho chủ, sao lưu, hóa đơn điện tử, BHYT...),
   mỗi việc có trạng thái (xong / chưa / cần nhà cung cấp) tính từ dữ liệu thật và nút mở đúng trang; thẻ trên Tổng quan khi còn việc.
2. Cài đặt có kiểu: khóa của `/api/adm/config` có kiểu (chữ, số, giờ, chọn, bật / tắt, đoạn dài, SĐT, email, địa chỉ web), mô tả, giới hạn; máy chủ kiểm hợp lệ.
   Ô "Tìm cài đặt": danh mục tĩnh mọi cài đặt của mọi mô-đun (tên, mô tả, trang, quyền), bấm là mở đúng trang.
3. `/platform` "Cấu hình hệ thống": mỗi dòng (chạy production, HTTPS / proxy, khóa chủ, khóa sao lưu, `PUBLIC_URL`, `PUSH_SUBJECT`, SMS, email, cổng thanh toán, Zalo,
   thông tin công ty, khóa pháp lý chờ luật sư, tài khoản mẫu còn không, `DEV_OTP`) có trạng thái Đạt / Thiếu / Cảnh báo và cách sửa. Chỉ trả có / không, không trả giá trị.
   Sửa thông tin công ty ngay trên trang (tên, MST, địa chỉ, SĐT, email, số thông báo website với Bộ Công Thương): CH lưu trong platform.db (bảng riêng của
   `readiness.js`), API `GET|PUT /api/platform/company` (sysadmin), và cung cấp `pctx.services.company = { get() -> { name, tax_code, address, phone, email, ecommerce_notice } }`
   (giá trị trống = chưa có; không có trong CSDL thì lấy khóa pháp lý `platform.company_*` như cũ). Nhóm PM đổi `/api/platform/public/company` và chân trang dùng
   `pctx.services.company?.get?.()` (thiếu dịch vụ thì như cũ).
4. `deploy/`: `.env.example` (mọi biến, giải thích, không giá trị thật), `Caddyfile`, `nginx.conf`, `bonedoc.service` (systemd), `windows/install-service.ps1`,
   sao lưu ngoài máy. `docs/VAN_HANH.md`: cài đặt, cập nhật, sao lưu / khôi phục, đổi khóa, kiểm tra máy chủ, xử lý sự cố.

## Nhóm HR: nhân sự + PDF

Sở hữu: `core/pdf.js` (mới), `assets/fonts/**` (mới), `modules/hr.js`, `modules/hr/*`, trang `web/src/pages/hr_*` (nút PDF), màn chấm công trong app `/m` (nếu thiếu),
`tests/pdf.test.js` (mới), `tests/hr*.test.js`, `docs/guide/nhan-su/*.md` (phần PDF, phiếu lương).

1. `core/pdf.js`: PDF tự viết (FlateDecode qua `node:zlib`), phông TrueType nhúng tập con (CIDFontType2, Identity-H, ToUnicode để tìm / chép chữ được),
   chữ tiếng Việt đủ dấu, xuống dòng theo bề rộng, tiêu đề, bảng có kẻ, đầu / chân trang, số trang, A4; ảnh JPEG nếu cần.
   Phông mã nguồn mở có hỗ trợ tiếng Việt (vd. Be Vietnam Pro hoặc Noto Sans, giấy phép OFL), kèm `OFL.txt`; không dùng phông của Windows.
2. PDF hợp đồng lao động (NS-04), PDF phiếu lương (NS-20; nhân viên tải phiếu của mình ở cổng nhân viên). Báo phiếu lương qua email `payslip_ready` khi kỳ đã chốt
   (chỉ báo có phiếu, không ghi số tiền), qua app nhân viên nếu đã có thông báo.
3. NS-09 / NS-24: kiểm app `/m` đã có chấm công QR và thông báo đẩy chưa; thiếu thì làm; cập nhật ghi chú.

## Nhóm QL: quản trị

Sở hữu: `modules/admin/ext.js` (sao lưu), `modules/admin/reports.js` (báo cáo theo lịch), phần khảo sát của `modules/crm*`, `web/src/site/survey/*`,
trang sao lưu / báo cáo quản trị / khảo sát trong `web/src/pages/`, `tests/admin*.test.js` (phần mình), `tests/survey*.test.js`, `docs/guide/quan-tri/sao-luu.md`, `bao-cao.md`.

1. QL-24: lịch sao lưu tự động trong máy chủ (bật / tắt, mỗi giờ hoặc mỗi ngày, giữ N bản), không cần Task Scheduler; quá hạn hoặc lỗi thì cảnh báo trong phần mềm
   và email `backup_alert` cho chủ (khi có email và cổng email chạy).
2. QL-20 / KT-28: lịch gửi báo cáo dùng cổng email: thư `report_ready` chỉ có tên báo cáo + đường dẫn mở trong phần mềm (cần đăng nhập, đúng quyền), không đính kèm dữ liệu;
   tệp tạo sẵn lưu trong phần mềm 30 ngày.
3. QL-08: trang điền khảo sát công khai `/khao-sat/<mã>` (mã dùng một lần, hết hạn, noindex), mời qua app người bệnh trước, SMS mẫu `survey_invite` nếu chưa có app.

## Nhóm GH: giao thuốc + đối tác

Sở hữu: `modules/delivery.js`, `modules/delivery/*`, trang `web/src/pages/dl_*`, app `/m` giao hàng (`web/src/staff/gh/*`) và đối tác vận chuyển / mua thuốc
(`web/src/staff/mt/*`), phần cổng đối tác mua thuốc của `modules/pharmacy/*` (chỉ tệp hóa đơn), `tests/delivery.test.js`, `tests/m-gh.test.js`, `tests/w5-sec-gh.test.js`,
`scripts/ui-flows/d.js`, `mgh*.js`, `docs/guide/giao-thuoc/*.md`.

1. GT-25: đơn cần lạnh ghi nhiệt độ lúc nhận và lúc giao, ngoài 2-8 °C thì cảnh báo và ghi lý do; thời gian vận chuyển tối đa (cấu hình, mặc định 4 giờ) quá thì cảnh báo điều phối.
2. GT-24: đơn thuốc phải đã ký (chữ ký nội bộ đã có) và còn hạn trước khi giao. GT-23: kiểm lại luồng chặn thuốc kiểm soát đặc biệt cho bán lẻ / đối tác.
   Đọc trạng thái ký qua dịch vụ: nếu `modules/clinical*` chưa có hàm phù hợp, GH được THÊM (không sửa hàm cũ) một hàm chỉ đọc
   `ctx.services.clinicalSign.isSigned({ kind: 'prescription', id })` vào tệp ký số của mô-đun clinical, kèm test.
3. Việc tồn: mã nhận hàng hết hạn báo riêng ("Mã đã hết hạn. Bấm Gửi lại mã."), `client_ref` chống bấm trùng ở app người giao, `/mine` nhận `from` / `to`,
   đối tác mua thuốc tải tệp hóa đơn của mình.

## Nhóm CT: chẩn đoán hình ảnh

Sở hữu: `modules/imaging.js`, `modules/imaging/*`, `web/src/ui/dicom/*`, màn đối tác CĐHA trong app `/m` (`web/src/staff/cd/*` và màn dùng chung của CĐHA),
`tests/imaging*.test.js`, `tests/dicom*.test.js`, `tests/w5-sec-img.test.js`, `scripts/ui-flows/` của CĐHA, `docs/guide/can-lam-sang/*.md` (phần CĐHA), `docs/guide/doi-tac/cdha*.md`.

1. CH-04: đọc tiêu đề DICOM Big Endian và Deflated. CH-09 / KB-22: xem được RLE Lossless, JPEG Baseline (trình duyệt tự giải), JPEG Lossless (Process 14) tự viết bộ giải;
   JPEG 2000 / JPEG-LS: báo rõ chưa xem được trên trình duyệt, cho tải tệp.
2. Tải ảnh khi mất mạng ở app đối tác CĐHA: hàng chờ tải lên riêng (IndexedDB, mã hóa như hộp thư đi), khóa chống trùng, tự gửi lại khi có mạng, hiện trạng thái; xóa khi đăng xuất.
3. Bác sĩ đọc phim của đối tác: kiểm phạm vi hành nghề (CCHN) phù hợp loại ca trước khi ký. HEIC: báo rõ cách chụp / chọn ảnh JPEG.

## Kiểm thử, rà soát, đưa lên

- Mỗi nhóm: test mới + test cũ liên quan xanh + kịch bản giao diện cũ của mình xanh.
- Điều phối: chạy toàn bộ `scripts/test-all.js`, 2 người rà soát độc lập (trang công khai + nội dung người dùng soạn; cấu hình + PDF + sao lưu + email), sửa, tài liệu
  (`docs/wave9/REVIEW.md`, `docs/spec/15.json`, cập nhật trạng thái các tính năng `partial` trong `docs/spec/*.json`, README), dựng, sao lưu dữ liệu, chạy thử, đưa lên GitHub.
- Báo cáo mỗi nhóm có mục "Tính năng trong docs/spec đã xong" (mã, ví dụ `NS-04`, và một câu ghi chú mới) để điều phối cập nhật `docs/spec/*.json`.
