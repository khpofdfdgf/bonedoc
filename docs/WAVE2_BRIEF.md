# Đợt 2: giai đoạn 5-7, nền tảng nhiều phòng khám, khu vực, đối tác, giao thuốc

Đọc kèm: `docs/DEV_BRIEF.md` (quy tắc chung), `docs/PHASE4_BRIEF.md` (mục 2 trạng thái đặc tả, mục 4 hợp đồng giao diện, mục 5 chụp màn hình), `docs/KE_HOACH_NEN_TANG.md` (kế hoạch đã chốt). Ngày: 2026-12-20. Node 24, không thư viện ngoài. Trả lời tiếng Việt.

## 1. Mục tiêu chung
- Mọi tính năng `phase` 5, 6, 7 trong `docs/spec/0X.json` của nhóm mình: làm xong (API + giao diện + test), hoặc `partial` kèm lý do không làm được trong code (cần đăng ký nhà cung cấp/cơ quan, dữ liệu chuẩn, chuyên gia xác nhận). Mục phase ≤ 4 đang `partial` vì việc làm được bằng code: làm nốt. Cập nhật `status`/`status_note` cho mọi tính năng.
- Áp **phạm vi khu vực** vào mọi danh sách, tìm kiếm và khi mở một bản ghi (mục 3).
- Không làm hỏng test của người khác. Cuối cùng chạy toàn bộ `tests/*.test.js` một lần (lỗi ở tệp người khác thì chỉ ghi lại).

## 2. Lõi đã đổi (chỉ điều phối sửa `core/*`, `public/core.js`, `public/style.css`, `public/icons.js`, `public/index.html`, `server.js`, `tests/helper.js`)
- **Nhiều phòng khám** (`core/platform.js`): mỗi phòng khám một CSDL + khóa riêng; một tiến trình chạy nhiều phòng khám. **Cấm biến cấp module giữ `db` hoặc dữ liệu** (ngoài hàm `routes`). Hằng số thì được. Hàng đợi/timer tạo trong `routes()` (mỗi phòng khám một bản).
- **Tài khoản**: `users.kind` = `owner` (chủ, đúng 1, có vai trò `owner`+`admin`) | `staff` | `partner` (đối tác, chỉ vai trò `partner`, có `partner_type`: buyer, insurer, lab, corporate, logistics, supplier, other và `partner_id` = id hồ sơ đối tác của module). `q.user.isOwner`, `q.user.kind`, `q.user.partner_type`, `q.user.partner_id`. Vai trò mới: `shipper` (Giao hàng), `partner`. `admin` nay là **Quản trị khu vực**.
- Tài khoản đối tác chỉ gọi được route có vai trò `'partner'` trong danh sách (và vài route `ANY` của xác thực). Route cho đối tác: `r.get('/api/x/portal/...', ['partner'], ...)` và **tự lọc theo `q.user.partner_id` và `q.user.partner_type`**. Menu cho đối tác: `roles: ['partner']` (chỉ đối tác thấy, nhân viên không thấy trừ khi thêm vai trò khác).
- Quản lý tài khoản: dùng `ctx.accounts.canManage(q, target)`, `ctx.accounts.assertManage(q, target)`, `ctx.accounts.cleanRoles(q, roles, kind)`, `ctx.accounts.checkBranch(q, branchId)`. Route lõi: `POST/PUT /api/users` (có `kind`, `partner_type`, `partner_id`, `expires_at`, `reset_2fa`), `GET/PUT /api/users/:id/regions`, `GET /api/regions`, `POST/PUT /api/regions` (chủ), `PUT /api/branches/:id/region` (chủ), `GET/POST/PUT/DELETE /api/region-links` (chủ; cần tính năng `region_links`), `GET /api/scope/me`, `/api/auth/2fa*`, `/api/auth/login/otp`.
- **Gói thuê bao**: `r.get(path, roles, fn, { feature: 'delivery' })` hoặc module khai báo `feature: 'crm'` (mọi route + menu của module). Tính năng: `einvoice, crm, delivery, reports, region_links, partner_sales, api`. Thiếu tính năng thì lõi trả 402 và ẩn menu. `featureExempt: [path...]` ở module = route vẫn chạy dù gói thiếu (quyền của người bệnh). Phòng khám `restricted` (quá hạn): khóa `reports` (mọi yêu cầu) và ghi của `crm, partner_sales, api`; `read_only`: khóa mọi ghi (route xuất dữ liệu có thể khai báo `{ allowReadOnly: true }`). Chế độ một phòng khám (test) có đủ mọi tính năng.
- **Dịch vụ giữa các module**: `ctx.services` (riêng từng phòng khám). Module đăng ký trong `routes()`: `ctx.services.vouchers = { check, redeem, void }`; module khác gọi lúc xử lý yêu cầu: `ctx.services.vouchers?.redeem(q, {...})`, luôn có đường lùi khi chưa có. Danh sách dịch vụ cần có ở mục 5.
- **Bảng dùng chung mới** (`core/db.js`): `regions`, `user_regions`, `region_links`, `region_link_members`, `branches.region_id`, `deliveries` (đơn giao; `recipient_phone`, `address` mã hóa, tìm bằng `recipient_phone_hash = ph_hash(?)`), `cod_handovers` (nộp tiền thu hộ). Cột mã hóa mới: `delivery_proofs.photo`, `delivery_proofs.signature` (module delivery tạo bảng này), `hr_attachments.data`, `patient_photos.data_url`, `users.totp_secret`.
- Route có thể khai báo giới hạn thân yêu cầu: `{ maxBody: 15e6 }` (tải tệp).
- Mã QR dùng chung: `require('../core/qr')` (`svg(text, px)`, `matrix(text)`), đường dẫn tương đối theo tệp.
- Menu tự khai báo icon và nhóm: `{ key, label, roles, icon: 'truck', group: 'delivery', order: 10 }`. Nhóm: reception, clinical, pharmacy, finance, crm, hr, delivery, partner, admin. Icon có sẵn: xem `public/icons.js` (mới thêm `map-pin camera qr credit-card link percent shopping-cart route signature`). **Không sửa `public/icons.js`**; thiếu icon thì dùng icon gần nghĩa và ghi đề xuất.

## 3. Phạm vi khu vực (bắt buộc cho module có dữ liệu theo chi nhánh)
`q.scope` (`core/scope.js`): phòng khám → khu vực → chi nhánh. Phần dùng chung: `patients` (bệnh nhân, lịch hẹn, đăng ký), `records` (bệnh án), `pharmacy` (kho, điều chuyển), `staff` (nhân sự, ca), `reports` (báo cáo).
- Lọc danh sách: `const s = q.scope.sql('p.branch_id', 'patients'); db.all(\`... WHERE ${s.sql} ...\`, ...s.params)`.
- Mở một bản ghi: `if (!q.scope.has(row.branch_id, 'records')) q.fail(403, ...)` (bệnh án: có thể giữ truy cập khẩn cấp có lý do).
- Quản trị: `q.scope.canAdminRegion(rid)`, `q.scope.canAdminBranch(bid)`, `q.scope.adminRegions()`. Chủ phòng khám thấy mọi khu vực.
- Ghi mới: chi nhánh của bản ghi = chi nhánh người dùng (`q.user.branch_id`) hoặc chi nhánh chọn trong phạm vi.
- KHÔNG tự bắc cầu: chỉ dùng hàm của lõi, không tự suy liên kết.
- Test: tạo khu vực 2 + chi nhánh 2 bằng `t.db.run(...)` (bảng `regions`, `branches.region_id`), nhóm liên kết bằng `t.db.run` vào `region_links`/`region_link_members`; chứng minh người KV1 không thấy dữ liệu KV2 khi chưa liên kết và thấy khi có liên kết đúng phần.

## 4. Kiểm tra
- `node --test --no-warnings tests/<tệp của mình>.test.js` + `tests/core.test.js` + `tests/platform.test.js` + `tests/e2e.test.js` (e2e, platform, protection, password, ui-shell là của điều phối: không sửa; nếu bạn làm đỏ thì sửa code của bạn).
- Giao diện: `node C:\Users\ADMIN\.kiro\crew\scratch\be4469be\uishot\shot.js <thư mục ảnh> user:tab,... 1366 860` (CSDL tạm, chế độ một phòng khám; tài khoản mẫu như PHASE4_BRIEF mục 5; người dùng khác tạo qua SEED). Lưu ảnh vào `%KIROCREW_SCRATCH%\uishot\w2-<nhóm>`. Xem ảnh, sửa đến khi không vỡ bố cục, không lỗi console. Màn hình cho điện thoại (người giao hàng, đối tác) chụp thêm ở 390x844.

## 5. Phân công và hợp đồng giữa các nhóm
| Nhóm | Sở hữu | Cung cấp cho nhóm khác |
|---|---|---|
| Tiếp đón | `modules/reception.js`, `modules/reception/*`, `public/modules/{patients,register,appointments,queue,followups,reception_booking}*`, `tests/reception.test.js`, `docs/spec/01.json`, `docs/modules/reception.md` | — (dùng `ctx.services.hrSchedule?.canBook(doctorId, startAt)` nếu có) |
| Khám bệnh | `modules/clinical.js`, `modules/clinical/*`, `public/modules/clin_*`, `tests/clinical.test.js`, `docs/spec/02.json`, `docs/modules/clinical.md` | Đơn thuốc có cờ giao tận nơi: cột `prescriptions` không sửa được (bảng lõi) → lưu ở bảng riêng `clinical_rx_delivery(prescription_id, address, phone, note, requested_by, at)` và đăng ký `ctx.services.rxDelivery = { get(prescriptionId) }` |
| Dược + đối tác mua thuốc | `modules/pharmacy.js`, `modules/pharmacy/*`, `public/modules/ph_*`, `tests/pharmacy.test.js`, `docs/spec/03.json`, `docs/modules/pharmacy.md` | Tạo dòng `deliveries` khi đóng gói (đơn thuốc giao tận nơi, đơn đối tác); nhận hàng hoàn (`deliveries.status = 'returned'`) về kho. Cổng đối tác mua thuốc (vai trò `partner`, `partner_type = 'buyer'`, tính năng `partner_sales`). `ph_partners.types` thêm `buyer`, `logistics`. Đăng ký `ctx.services.pharmacy = { returnDelivery(q, deliveryId) }` |
| Giao thuốc (module MỚI) | `modules/delivery.js`, `modules/delivery/*`, `public/modules/dl_*`, `tests/delivery.test.js`, `docs/modules/delivery.md`, `docs/spec/07.json` (mới) | Vòng đời `deliveries`, bảng `delivery_events`, `delivery_proofs` (ảnh, chữ ký: lõi tự mã hóa), mã nhận hàng, thu hộ, tạo `cod_handovers` (submitted). Đăng ký `ctx.services.delivery = { statusOf(id) }`. Tính năng `delivery` |
| Tài chính | `modules/finance.js`, `modules/finance/*`, `public/modules/fin_*`, `tests/finance.test.js`, `docs/spec/04.json`, `docs/modules/finance.md` | Xác nhận `cod_handovers` (received/disputed) và ghi sổ quỹ. Đăng ký `ctx.services.einvoice = { issueExternal(q, { source, source_id, buyer, lines }) }` cho đơn đối tác. Thu ngân dùng `ctx.services.vouchers` (CRM) khi có, mã cũ `fin_vouchers` vẫn đọc được |
| Nhân sự | `modules/hr.js`, `modules/hr/*`, `public/modules/hr_*`, `tests/hr.test.js`, `docs/spec/05.json`, `docs/modules/hr.md` | Đăng ký `ctx.services.hrSchedule = { canBook(doctorId, startAt) }`. Vai trò `shipper` trong ca, công |
| Khách hàng + quản trị khu vực | `modules/crm.js`, `modules/crm/*`, `modules/admin.js`, `modules/admin/*`, `public/modules/{crm_*,adm_*}`, `tests/{crm,admin}.test.js`, `docs/spec/06.json`, `docs/modules/{crm,admin}.md` | Đăng ký `ctx.services.vouchers = { check(code, amount, patientId), redeem(q, { code, amount, patient_id, ref }), void(q, useId, reason) }` (CRM là nguồn voucher duy nhất). Trang quản trị khu vực, liên khu vực, tài khoản đối tác |
| Cổng admin hệ thống + thuê bao | `platform/modules/*`, `public/platform.html`, `public/platform/*`, `modules/subscription.js`, `modules/subscription/*`, `public/modules/sub_*`, `tests/platform-billing.test.js`, `docs/modules/platform.md` | — |
| Pháp lý | `docs/phap-ly-nen-tang.md`, `docs/legal-keys/{delivery,platform,partner_sales}.json` | Mặc định cho khóa pháp lý giao thuốc, bán buôn, ảnh người nhận, thuê bao |

Mọi khóa pháp lý mới: đọc bằng `q.legal.<nhóm>?.<khóa> ?? mặc định`, ghi đề xuất vào `docs/legal-keys/<module>.json` như các đợt trước.

## 6. Báo cáo cuối (ngắn, tiếng Việt)
1. Tính năng: số `done` / `partial` / `todo` theo giai đoạn (đã ghi vào JSON), lý do của từng `partial`.
2. Tệp đã sửa/tạo.
3. Test: số pass của tệp mình; kết quả chạy toàn bộ một lần.
4. Ảnh chụp (đường dẫn, đã xem những ảnh nào).
5. Đề xuất sửa lõi / khóa pháp lý / icon mới.
