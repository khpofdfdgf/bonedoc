# Mô-đun nền tảng `marketing` (trang web phần mềm + đăng ký dùng thử)

Tệp: `platform/modules/marketing.js`. Giao diện công khai: `web/src/site/software/*` (`/phan-mem[/<trang>]`). Trang admin: `web/src/platform/pages/trials.jsx` (`/platform#trials`, menu "Đăng ký dùng thử"). Test: `tests/site-software.test.js`. Kịch bản giao diện: `scripts/ui-flows/sitepm.js`. Khóa pháp lý: `docs/legal-keys/wave6_marketing.json`.

## Trang `/phan-mem`
`pctx.site.register('software', …)`: `''` (giới thiệu), `bang-gia`, `dung-thu`, `bao-mat` (chính sách dữ liệu cá nhân), `dieu-khoan`. Trang khác trả 404. Sitemap có đủ 5 trang. Điều khoản và chính sách ghi "Bản nháp, chờ luật sư duyệt".

## API công khai (`pr.PUBLIC`)
| Phương thức, đường dẫn | Trả về |
|---|---|
| `GET /api/platform/public/plans` | `{ plans: [{ code, name, price_month, price_year, max_regions, max_users, max_partners, features: [{ key, label }] }], trial, trial_days }`. Chỉ gói `active = 1`, không gồm gói `trial`. |
| `GET /api/platform/public/company` | `name, tax_code, address, phone, email, ecommerce_notice` (thiếu = "Đang cập nhật"), `complete`, `consent_version`, `retention_days`, `otp_required` (giao diện dùng để hiện ô mã). |
| `POST /api/platform/public/trial/otp` | Thân: `{ phone }`. Gửi mã 6 số qua cổng SMS dùng chung (mẫu `otp_trial`, mục đích `trial`). Trả `{ ok, expires_in, resend_in, phone_masked }`; khi cổng mô phỏng và không chạy thật có thêm `dev_code` để thử. Cần header `X-Requested-With` (thiếu: 403). |
| `POST /api/platform/public/trial` | Thân: `full_name, clinic_name, phone, email, province, branches, message?, consent: true, consent_version, website` (bẫy bot, phải rỗng), `otp?` (mã SMS, xem "Xác minh SĐT"). Trả `{ ok: true }`. |

Lỗi của `trial`: 400 (thiếu/sai dữ liệu, thiếu đồng ý hoặc sai phiên bản, bot; kèm `field`), 429 (quá 8 đăng ký hợp lệ/giờ/IP). Cùng SĐT trong 24 giờ: không lưu thêm, vẫn trả `{ ok: true, duplicate: true }` (không lộ số đã đăng ký). SĐT chấp nhận `0xxxxxxxxx`, `+84…`, `84…`.

## Xác minh SĐT bằng mã SMS
- Bắt buộc mã khi cổng SMS đang chạy thật (`sms.live()`) hoặc biến môi trường `TRIAL_REQUIRE_OTP=1` (để thử với cổng mô phỏng). `/company` trả `otp_required`.
- Luồng: `POST /trial/otp` -> người dùng nhập mã 6 số -> `POST /trial` kèm `otp`. Máy chủ kiểm mã bằng `sms.otp.verify` SAU khi các ô khác hợp lệ (nhập sai ô khác không làm cháy mã) và TRƯỚC khi lưu. Thiếu mã: 400, `field: 'otp'`. Mã sai hoặc hết hạn: 400, `field: 'otp'`; sai quá 5 lần: 429.
- Mã đúng thì `mk_trials.phone_verified = 1`. Không bắt buộc và không gửi mã thì `phone_verified = 0` như cũ. Nếu người dùng có gửi mã khi không bắt buộc thì vẫn kiểm.
- Giới hạn: 10 lần xin mã mỗi giờ mỗi IP (ở marketing); còn lại do cổng SMS (60 giây giữa hai lần gửi, 3 mã / 10 phút / số, giới hạn tin theo số và theo ngày).
- Các bảo vệ cũ giữ nguyên: bẫy bot, chống CSRF, giới hạn IP, trần chung, đồng ý có phiên bản, trùng SĐT 24 giờ vẫn trả `{ ok: true }` (không lộ số đã đăng ký).
- Cột `phone_verified` thêm bằng `ALTER TABLE ADD COLUMN` an toàn khi chạy lại. Trang admin `#trials` hiện nhãn "SĐT đã xác minh" / "SĐT chưa xác minh"; API admin trả `phone_verified` (true / false).
- Giao diện `/phan-mem/dung-thu`: khi `otp_required`, có ô "Mã xác nhận qua SMS" + nút Gửi mã, đếm ngược gửi lại, lỗi ngay ở ô mã. Mã thử (`dev_code`) chỉ hiện khi máy chủ trả về, tức là khi mô phỏng và không chạy thật.

## API admin hệ thống (`sysadmin`)
| API | Việc |
|---|---|
| `GET /api/platform/trials[?status=]` | Danh sách (giải mã), đếm theo trạng thái, `retention_days`. Tối đa 500 dòng mới nhất. |
| `PUT /api/platform/trials/:id` | `{ status: new|contacted|rejected, note }`. `created` không đặt tay được. Đã tạo phòng khám thì 409. |
| `POST /api/platform/trials/:id/create-tenant` | `{ code, owner_username? }` gọi `tenants.createTenant` gói `trial`. Trả `{ code, owner: { username, temp_password } }`, mật khẩu chỉ hiện lần này. Trạng thái thành `created`. |
| `DELETE /api/platform/trials/:id` | Xóa. |
| `POST /api/platform/trials/purge` | Xóa ngay đăng ký quá hạn (cũng chạy mỗi giờ). Trả `{ deleted }`. |

Audit (`platform_audit`): `trial_submit` (không chứa SĐT/email), `trial_update`, `trial_create_tenant`, `trial_delete`, `trial_purge`.

## Bảng `mk_trials` (platform.db)
`id, status (new|contacted|created|rejected), full_name_enc, clinic_name, phone_enc, phone_hash, phone_verified (0 | 1), email_enc, province, branches, message_enc, consent_version, consent_at, ip_hash, note, tenant_code, handled_by, handled_at, created_at, updated_at`.
Họ tên, SĐT, email, lời nhắn mã hóa bằng khóa chủ (`pctx.PC`). `phone_hash` = HMAC để chống trùng. IP chỉ lưu mã băm.

## Thời hạn lưu
Đăng ký có trạng thái khác `created` bị xóa sau `platform.trial_retention_days` (mặc định 90) ngày kể từ lúc gửi. Đăng ký đã tạo phòng khám được giữ. Các khóa khác và việc cần luật sư: xem `docs/legal-keys/wave6_marketing.json`.

## Đợt 9: trang phần mềm mở rộng (nhóm PM)

Trang công khai mới: `/phan-mem/tinh-nang[/<nhóm>]`, `/phan-mem/giai-phap[/<loại>]`, `/phan-mem/hoi-dap`, `/phan-mem/bai-viet[/<slug>]` (bài viết: xem `docs/modules/blog.md`).
Mọi trang có `body` dựng sẵn (`ssrPage`), JSON-LD `BreadcrumbList`; hỏi đáp có `FAQPage`; trang chủ có `SoftwareApplication`; `Organization` chỉ khi có đủ tên và mã số thuế.
Thông tin công ty: `pctx.services.company?.get?.()` (nhóm CH, trường name, tax_code, address, phone, email, ecommerce_notice), thiếu thì khóa pháp lý `platform.company_*`; dịch vụ lỗi thì dùng khóa.

Tệp nội dung (`platform/modules/marketing/`): `pages.js` (dựng trang, sitemap, dữ liệu API), `spec.js` (nhóm tính năng), `needs.js` (điều cần nhà cung cấp theo mã tính năng),
`features-a|b|c.js` (lời giới thiệu từng nhóm, Markdown), `solutions.js`, `faq.js`, `spec-snapshot.json`.

Nhóm tính năng (slug): tiep-don, kham-benh, xet-nghiem-cdha, nha-thuoc, tai-chinh, nhan-su-luong, cham-soc-khach-hang, quan-tri, giao-thuoc, app-nguoi-benh, doi-tac, app-nhan-vien, trang-web, tin-nhan-sms-email.
Giải pháp: da-khoa, chuyen-khoa, nha-khoa, chan-doan-hinh-anh, chuoi-nhieu-chi-nhanh, nha-thuoc-giao-thuoc.

Danh sách tính năng đọc `docs/spec/01..14.json` lúc chạy (giữ 10 phút); không có thư mục docs thì dùng `spec-snapshot.json`.
Làm mới bản chụp: chạy trong thư mục gốc `node -e "const fs=require('fs');const o=[];for(let i=1;i<=14;i++){for(const x of JSON.parse(fs.readFileSync('docs/spec/'+String(i).padStart(2,'0')+'.json','utf8')).features)o.push([x.id,x.name,x.status==='done'?'d':x.status==='partial'?'p':'x'])}fs.writeFileSync('platform/modules/marketing/spec-snapshot.json',JSON.stringify(o))"`.
Tính năng `partial` hoặc chạy mô phỏng cần bên ngoài: thêm câu vào `needs.js` (mã -> chữ). Không có câu thì trang ghi "đang hoàn thiện".

API công khai thêm: `GET /api/platform/public/software/features[/<slug>]`, `/solutions[/<slug>]`, `/faq` (giao diện React dùng).
Sitemap giữ 10 phút (core/site-html.js): bài mới xuất bản có thể chậm tới 10 phút mới vào sitemap.
