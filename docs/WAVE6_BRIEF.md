# Đợt 6: trang web công khai và app cho khách hàng

Yêu cầu: "làm trang web cho khách hàng, app cho khách hàng, làm trang web site cho phòng khám và phần mềm".

| Phần | Đường dẫn | Nhóm |
|---|---|---|
| Trang web của từng phòng khám + trang soạn nội dung trong phần mềm | `/pk/<MÃ>[/<trang>]`, trang máy tính `site_editor` | PK |
| Trang web phần mềm: giới thiệu, bảng giá, đăng ký dùng thử, điều khoản, chính sách dữ liệu + trang admin hệ thống xử lý đăng ký | `/phan-mem[/<trang>]`, `/platform` trang `trials` | PM |
| Web cho người bệnh trên máy tính (app `/app` có bố cục rộng) + trang tải / cài app | `/app`, `/tai-app` | APP |

Đăng app lên Google Play / App Store: **chặn**, cần tài khoản nhà phát triển của chủ phần mềm. App người bệnh hiện là PWA (cài từ trình duyệt).

## Nền đã có (người tích hợp làm, KHÔNG nhóm nào sửa trừ khi ghi trong báo cáo)

- Entry Vite `site` = `web/site.html` -> `web/src/site/main.jsx`. Chọn phần theo đường dẫn bằng `web/src/site/common/route.js`
  (`matchSite`, `clinicPath`, `softwarePath`, `GETAPP_PATH`, `APP_PATH`, `bookingPath`). Mỗi phần là `web/src/site/<phần>/index.jsx`,
  nhận props `{ code, page, sub }` và tự vẽ cả trang. Bản tạm của ba phần đã có; nhóm thay bằng bản đầy đủ.
- Trang con: chữ thường không dấu, số, gạch nối (`dich-vu`, `bac-si`). Mỗi trang là một lần tải trang thật (`<a href>`), không router phía trình duyệt.
  Phòng khám: tối đa 2 cấp (`/pk/MÃ/<trang>/<mục>`); phần mềm: 1 cấp; `/tai-app`: không có cấp con (đọc tham số `?pk=MÃ` nếu cần).
- Máy chủ `core/site-html.js` (gắn vào `core/platform.js`): trả `site.html` cho các đường dẫn trên, chèn `<title>`, mô tả, canonical,
  Open Graph, JSON-LD vào `<!--SITE_HEAD-->` (đã thoát HTML). Trả `/robots.txt` (chỉ cho máy tìm kiếm vào `/pk/`, `/phan-mem`, `/tai-app`, `/assets/`)
  và `/sitemap.xml`. Gốc địa chỉ: biến môi trường `PUBLIC_URL`, không có thì Host của yêu cầu.
  - Nhà cung cấp theo phần, mô-đun NỀN TẢNG đăng ký: `pctx.site.register(section, { meta, urls })`.
    `meta({ section, code, page, sub, origin })` -> `{ title, description?, image? (đường dẫn nội bộ), jsonld?, noindex?, status? }` hoặc `null` (= 404).
    `urls({ origin })` -> danh sách đường dẫn cho sitemap. Có sẵn mặc định cho `software` (3 trang) và `getapp`; đăng ký lại sẽ ghi đè.
  - Phần `clinic` có sẵn: gọi `ctx.services.site.publicMeta({ page, sub, origin })` và `ctx.services.site.sitemap()` của mô-đun PHÒNG KHÁM `site`
    (nhóm PK viết). `publicMeta` trả `null` khi chưa xuất bản hoặc trang không có (-> 404). Phòng khám `suspended`/`closed` luôn 404.
- Khung chung `web/src/site/common/Layout.jsx`: `Page`, `SiteHeader({ brand, href, logo, nav, current, cta })`, `SiteFooter({ links, children })`,
  `Section({ id, title, lead, tone })`, `Loading`, `ErrorBox`, `NotFound`, `useTitle`. `common/api.js`: `getJSON`, `postJSON`
  (tự thêm `X-Requested-With: clinic`, không gửi cookie), `useJSON(url)`.
- CSS chung `web/src/site/site.css` (tiền tố `sx-`: nút, thẻ, lưới, biểu mẫu, bảng, thông báo, ô bẫy bot `sx-hp`).
  Mỗi phần có CSS riêng trong thư mục của mình, tiền tố riêng: `sc-` (phòng khám), `sw-` (phần mềm), `ga-` (tải app).
- Test nền: `tests/site-foundation.test.js`.

## Quy ước chung

- Không thư viện phía máy chủ, không thêm gói npm. React chỉ trong `web/`. Node 24, Windows PowerShell 5.1.
- API công khai: phòng khám `GET/POST /api/public/site/...?clinic=MÃ` (mô-đun phòng khám, `r.PUBLIC`); nền tảng `/api/platform/public/...` (`pr.PUBLIC`).
  Luôn giới hạn tần suất theo IP. Chỉ trả dữ liệu đã công khai: không dữ liệu người bệnh, không SĐT/email cá nhân của nhân viên.
- Biểu mẫu công khai: ô bẫy bot tên `website` (lớp `sx-hp`), giới hạn độ dài, kiểm SĐT/email, ô đồng ý xử lý dữ liệu cá nhân có phiên bản lưu kèm bản ghi.
- CSP chung của máy chủ giữ nguyên (`default-src 'self'`, không script nội tuyến, không iframe). Bản đồ: liên kết ra ngoài, không nhúng.
- Chữ tiếng Việt, từ dễ hiểu. Trang chạy tốt ở 360 px và 1440 px; dùng được bằng bàn phím; ảnh có `alt`; độ tương phản đủ.
- Thời gian hiển thị theo giờ Việt Nam; test không phụ thuộc giờ trong ngày, ngày dùng giờ địa phương (`toLocaleDateString('sv-SE')`).
- Không commit, không stash, không reset, không chạy server thật cổng 3000, không đụng `data/`. Chỉ sửa tệp mình sở hữu.

## Ghi chú pháp lý (ghi vào `docs/legal-keys/wave6_*.json`, chờ luật sư xác nhận)

- Thông tin trên trang phòng khám phải trung tính: giới thiệu, dịch vụ và giá, người hành nghề, giờ làm, địa chỉ.
  Nội dung quảng cáo dịch vụ khám chữa bệnh cần cơ quan y tế xác nhận trước khi đăng (Luật Quảng cáo, Nghị định 181/2013/NĐ-CP, Thông tư 09/2015/TT-BYT, cần kiểm văn bản thay thế mới nhất).
  Khối "tin / ưu đãi" chỉ xuất bản khi đã nhập số và ngày giấy xác nhận nội dung quảng cáo. Nhắc tránh từ "tốt nhất", "số 1", "cam kết khỏi bệnh".
- Công khai giá dịch vụ khám chữa bệnh (Luật Khám bệnh, chữa bệnh 2023; Luật Giá 2023): bảng giá lấy từ danh mục dịch vụ đang dùng của phòng khám.
- Công khai danh sách người hành nghề: họ tên, số giấy phép hành nghề, phạm vi, thời gian làm việc (Luật KBCB 2023, Nghị định 96/2023/NĐ-CP). Ảnh nhân viên chỉ khi họ đồng ý.
- Dữ liệu cá nhân thu qua biểu mẫu (đăng ký dùng thử, đặt lịch): thông báo và xin đồng ý, chỉ giữ trong thời hạn cần thiết (Nghị định 13/2023/NĐ-CP, Luật Bảo vệ dữ liệu cá nhân 2025).
- Trang phần mềm có đăng ký mua / dùng thử: có thể phải thông báo website thương mại điện tử với Bộ Công Thương (Nghị định 52/2013/NĐ-CP, sửa đổi bởi 85/2021/NĐ-CP) và
  ghi rõ tên đơn vị, mã số thuế, địa chỉ, SĐT, email ở chân trang. **Chặn**: cần thông tin doanh nghiệp thật; tạm hiện "đang cập nhật".

## Nhóm PK: trang web phòng khám + soạn nội dung

Sở hữu: `modules/site.js` (+ `modules/site/*`), `web/src/site/clinic/*`, `web/src/pages/site_*.jsx` (+ `web/src/pages/site/*`),
`scripts/seed-platform-demo.js` (chỉ phần nội dung trang web demo), `tests/site-clinic.test.js`, `scripts/ui-flows/sitepk*.js`,
`docs/modules/site.md`, `docs/legal-keys/wave6_site.json`.

1. Mô-đun phòng khám `site` (mẫu: `modules/delivery.js` khai báo `menu`, `permissions`; `modules/reception.js` cho route `r.PUBLIC` có giới hạn tần suất):
   - Bảng nội dung (nháp + bản đã xuất bản, có phiên bản, người sửa, giờ sửa) và bảng ảnh (logo, ảnh bìa, ảnh khác; PNG/JPEG/WebP kiểm magic bytes; ≤ 1 MB; số ảnh có giới hạn).
   - Quyền mới `site.manage` (admin, manager; chủ phòng khám luôn có). Menu "Trang web phòng khám" trỏ tới trang `site_editor`.
   - API quản lý: đọc/ghi nháp, xem trước, xuất bản, gỡ xuất bản, tải/xóa ảnh. Có audit.
   - API công khai `GET /api/public/site?clinic=MÃ` (chỉ bản đã xuất bản): tên, giới thiệu, ảnh, chi nhánh (tên, địa chỉ, SĐT chi nhánh, giờ làm),
     dịch vụ và giá (từ `services` đang dùng; ẩn được theo nhóm/dịch vụ), người hành nghề (họ tên, chức danh, chuyên khoa, số GPHN, chi nhánh, giờ làm),
     bật/tắt đặt lịch online, số xác nhận quảng cáo. `GET /api/public/site/media/:id?clinic=MÃ` trả ảnh (nosniff, có cache).
   - `ctx.services.site = { publicMeta({ page, sub, origin }), sitemap() }` cho `core/site-html.js`. JSON-LD kiểu schema.org `MedicalClinic`
     (name, address, telephone, openingHours, url). `sitemap()` trả các trang con có nội dung, `[]` hoặc `null` khi chưa xuất bản.
2. Giao diện công khai `web/src/site/clinic/*`: trang chủ (`''`), `dich-vu` (bảng giá, tìm kiếm, theo nhóm), `bac-si` (người hành nghề),
   `lien-he` (chi nhánh, giờ, SĐT, liên kết bản đồ ra ngoài). Nút "Đặt lịch khám" -> trang đặt lịch sẵn có (`bookingPath(code)`) khi phòng khám bật;
   "Tải app" -> `/tai-app?pk=MÃ`. Chưa xuất bản -> trang "chưa có trang web".
3. Trang soạn nội dung `web/src/pages/site_editor.jsx` (máy tính): soạn từng khối, chọn dịch vụ / người hành nghề hiện, tải ảnh, xem trước,
   xuất bản, nhắc pháp lý ngay cạnh khối "tin / ưu đãi".
4. Seed demo: PK001 có trang web đã xuất bản để `/pk/PK001` có nội dung thật.

## Nhóm PM: trang web phần mềm + bảng giá + dùng thử

Sở hữu: `platform/modules/marketing.js` (+ `platform/modules/marketing/*`), `web/src/site/software/*`, `web/src/platform/pages/trials.jsx`,
`web/src/platform/ctx.js` (chỉ thêm mục menu), `tests/site-software.test.js`, `scripts/ui-flows/sitepm*.js`, `docs/modules/marketing.md`,
`docs/legal-keys/wave6_marketing.json`.

1. Mô-đun nền tảng `marketing` (mẫu: `platform/modules/billing.js`; dữ liệu ở `platform.db`, tiền tố bảng `mk_`):
   - `pctx.site.register('software', { meta, urls })` cho các trang: `''` (giới thiệu), `bang-gia`, `dung-thu`, `bao-mat` (chính sách xử lý dữ liệu cá nhân), `dieu-khoan`.
   - `GET /api/platform/public/plans`: gói đang bán (tên, giá tháng/năm, giới hạn, tính năng kèm nhãn tiếng Việt từ `FEATURES`); không trả gói ngừng bán.
   - `GET /api/platform/public/company`: thông tin đơn vị cho chân trang (tham số pháp lý `platform.company_*`; thiếu thì "đang cập nhật").
   - `POST /api/platform/public/trial`: họ tên, tên phòng khám, SĐT, email, tỉnh/thành, số cơ sở, lời nhắn, đồng ý xử lý dữ liệu (lưu phiên bản),
     ô bẫy bot, giới hạn theo IP, chống trùng SĐT trong 24 giờ. SĐT và email mã hóa bằng khóa chủ (`pctx.PC`).
   - Admin hệ thống: danh sách, đổi trạng thái (mới, đã liên hệ, đã tạo, từ chối) + ghi chú, "tạo phòng khám dùng thử" từ đăng ký
     (gọi `pctx.tenants.createTenant`, gói `trial`), xóa. Tự xóa đăng ký không chuyển thành khách sau thời hạn trong tham số pháp lý. Có audit.
2. Giao diện `web/src/site/software/*`: các trang trên; bảng giá đọc API; biểu mẫu dùng thử; điều khoản và chính sách ghi rõ "bản nháp, chờ luật sư duyệt".
   Liên kết tới `/tai-app` và trang mẫu `/pk/PK001`.
3. Trang cổng admin hệ thống `web/src/platform/pages/trials.jsx` + mục menu trong `web/src/platform/ctx.js`.

## Nhóm APP: web người bệnh trên máy tính + trang tải app

Sở hữu: khung và CSS của app người bệnh (`web/src/patient/App.jsx`, `web/src/patient/ui.jsx`, `web/src/patient/patient.css`, `web/src/patient/main.jsx`;
màn hình con chỉ sửa chỗ bố cục, không đổi nghiệp vụ), `web/src/site/getapp/*`, `platform/modules/getapp.js`, `tests/site-app.test.js`,
`scripts/ui-flows/siteapp*.js`, `scripts/ui-flows/pa*.js` (chỉ khi phải sửa bộ chọn vì bố cục mới).

1. `/app` trên máy tính (≥ 1024 px): điều hướng cố định (bên trái hoặc trên), nội dung rộng, thẻ trang chủ dạng lưới, biểu mẫu không kéo hết bề ngang.
   Trên điện thoại giữ nguyên như hiện nay. Mọi kịch bản `pa*` phải xanh.
2. `/tai-app` (`web/src/site/getapp/*`): mã QR mở app (máy chủ tạo SVG: `GET /api/platform/public/app-qr[?pk=MÃ]` dùng `pctx.QR`,
   chỉ mã hóa địa chỉ của chính máy chủ), hướng dẫn cài trên Android (Chrome), iPhone (Safari: Chia sẻ -> Thêm vào MH chính; nhận thông báo từ iOS 16.4),
   máy tính (Chrome/Edge). Nút "Cài app" dùng sự kiện `beforeinstallprompt` khi trình duyệt hỗ trợ. Có `?pk=MÃ` thì ghi tên phòng khám.
   Ghi "Bản trên Google Play và App Store: đang chuẩn bị" (không có nút cửa hàng giả). Nút "Mở app trên web" -> `/app`.
3. Nếu cần nội dung SEO tốt hơn cho `/tai-app`: `pctx.site.register('getapp', { meta })` trong `platform/modules/getapp.js`.

## Kiểm thử

- Mỗi nhóm: tệp test riêng (ghi ở trên) + kịch bản giao diện riêng. Kịch bản trang web dựng với `--entries site,index` (thêm `patient`, `platform` khi cần):
  `node scripts/ui-check.js --build --entries site,index --users none [--seed scripts/ui-flows/X-seed.js] --flow scripts/ui-flows/X.js --out <thư mục riêng trong $env:KIROCREW_SCRATCH>`
  Trước khi chạy: `Remove-Item Env:WEB_OUT,Env:WEB_ENTRIES,Env:DATA_DIR,Env:WEB_DIST,Env:WEB_STAFF_SCREENS,Env:WEB_PATIENT_SCREENS,Env:WEB_PATIENT_CARDS,Env:WEB_PAGES -ErrorAction SilentlyContinue`.
  Xem `scripts/ui-flows/m0.js`, `scripts/ui-flows/pa0.js` làm mẫu; bước kịch bản phải ném lỗi khi sai.
- Chụp ảnh trang ở 390 px và 1280 px trong kịch bản (`shot`). Không chạy `scripts/test-all.js` (người tích hợp chạy).

## Không làm trong đợt này

- Tên miền riêng cho từng phòng khám, đường dẫn theo tên thân thiện (`/pk/hoa-binh`).
- Đăng app lên cửa hàng ứng dụng (chặn, cần tài khoản nhà phát triển).
- Thanh toán trực tuyến thuê bao trên trang phần mềm.
