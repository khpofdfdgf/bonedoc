# Module admin (quản trị) và crm (khách hàng)

Tệp: modules/admin.js, modules/crm.js, scripts/restore-backup.js; giao diện public/modules/adm_*.js, crm_*.js; kiểm thử tests/admin.test.js, tests/crm.test.js.
Bảng riêng: adm_config, adm_dsr_requests, adm_breaches, adm_backups, adm_dpo, adm_dpia, adm_data_transfers; crm_members, crm_tier_history, crm_points_ledger, crm_segments, crm_campaigns, crm_outbox, crm_optout, crm_dnc, crm_feedback, crm_tasks.
Khóa pháp lý đề xuất (chưa có trong config/legal-params.json, mã dùng mặc định): docs/legal-keys/admin.json, docs/legal-keys/crm.json.

## admin
- Dashboard `/api/adm/dashboard` (admin, manager): lượt khám hôm nay, đang chờ, doanh thu (đọc fin_payments/fin_invoices nếu có; không có thì báo "chưa có dữ liệu"), bệnh phổ biến theo prescriptions.diagnosis_icd, hiệu suất bác sĩ.
- Người dùng: dùng `/api/users`; thêm `/api/adm/users`, `/:id/status` (khóa/mở, không tự khóa, không xóa vật lý), `/:id/unlock` (gỡ khóa đăng nhập).
- Nhật ký: giao diện lọc `/api/audit` (chỉ xem).
- Chi nhánh `/api/adm/branches`: số giấy phép, mã số thuế (10 hoặc 13 số).
- Cấu hình `/api/adm/config` (khóa cố định, ghi trước/sau vào nhật ký); tham số pháp lý đọc `/api/legal`.
- Bảo vệ dữ liệu cá nhân (NĐ 13/2023/NĐ-CP, Luật BVDLCN 2025), `/api/adm/privacy/*`:
  - Yêu cầu chủ thể (T-9): `/requests` (xem, xuất JSON, chỉnh sửa, rút đồng ý, xóa; hạn `data_protection.dsr_hours`, mặc định 72 giờ). Phải `POST /requests/:id/verify-identity` (ghi người xác minh và cách xác minh) trước khi xử lý hoặc xuất; người xử lý phải khác người tạo; từ chối cần lý do. Xuất JSON che CCCD, chỉ đầy đủ khi có `?reason=` (>= 10 ký tự, ghi nhật ký). Bản xuất có thêm clinical_encounters/documents/addenda/order_results, appointments, fin_receipts/items/payments/refunds/invoices/advances nếu bảng tồn tại. Xóa: còn trong thời hạn lưu bệnh án thì từ chối phần bệnh án kèm căn cứ; hết hạn hoặc không có bệnh án thì đặt `deleted_at` và ẩn danh dữ liệu cá nhân (họ tên, SĐT, email, địa chỉ, CCCD, BHYT, người giám hộ, dị ứng, tiền sử), không xóa vật lý dòng dữ liệu.
  - Sự cố `/breaches` với hạn `breach_notify_hours`; `/breaches/:id/report` xuất mẫu báo cáo vi phạm 72 giờ (T-10; chỉ chuẩn bị mẫu, cần đối chiếu mẫu chính thức); `/retention` chỉ báo hồ sơ quá hạn, không tự xóa.
  - T-10: `/dpo` (người phụ trách BVDLCN, admin chỉ định, lịch sử chỉ thêm), `/dpia` (hồ sơ đánh giá tác động; hoàn tất cần rủi ro, biện pháp và đã có người phụ trách; `next_review_at` theo `data_protection.dpia_review_months`, mặc định 12), `/transfers` (cờ lưu trữ cloud/chuyển dữ liệu; `abroad` khi quốc gia khác Việt Nam; admin duyệt khi có mã hóa lúc lưu và lúc truyền, ngoài nước cần DPIA hoàn tất). Không có `PUT /api/legal`.
- Sao lưu `/api/adm/backups` (chỉ admin; C-6): `VACUUM INTO` ra tệp tạm, mã hóa AES-256-GCM bằng khóa riêng `CLINIC_BACKUP_KEY` (64 hex, phải khác `CLINIC_KEY`), xóa tệp tạm, lưu `backup-YYYYMMDD-HHmmss-<hex>.enc` kèm SHA-256 (adm_backups.sha256). Thiếu hoặc sai khóa thì từ chối (409), không tạo bản sao thô. `POST /api/adm/backups/:id/verify` thử giải mã trong bộ nhớ và kiểm SHA-256. Khôi phục: `CLINIC_BACKUP_KEY=... node scripts/restore-backup.js <tệp.enc> <đầu-ra.db> --sha256 <mã băm>` (không ghi đè nếu tệp đã có). Cần lưu khóa tách khỏi máy chủ và chép bản sao ra ngoài site; chưa có PITR.

## crm
- Khách hàng, nhóm đã lưu (bộ lọc tuổi, giới, số lần khám, ngày không khám, hạng, đồng ý tiếp thị), thẻ thành viên `TV000123`, sổ điểm chỉ ghi thêm (không âm, hạ hạng khi xét định kỳ, nâng hạng ngay). Ngưỡng hạng/hệ số điểm là mặc định kinh doanh trong code.
- Tích điểm (C-3): `POST /api/crm/points/earn { receipt_id }` (cashier/manager) đọc số tiền và trạng thái từ fin_receipts/fin_payments (chỉ đọc). Chỉ khi phiếu `active`, đã thu đủ, chưa hoàn tiền; mỗi phiếu một lần (ref `RC<id>`); từ chối nếu bảng fin_* không tồn tại; không nhận `amount_vnd`/`paid`/`invoice_ref` từ client. Hoàn phiếu thu hồi điểm bằng `/points/revoke { receipt_id }`.
- Chiến dịch recall (tin chăm sóc, không cần marketing consent, tự hủy khi khách đã khám trước hạn, không gửi trùng). Birthday/promo (tiếp thị, C-9): bắt buộc patients.marketing_consent=1 và chưa hủy nhận tin; khung giờ `messaging.marketing_window` (mặc định 07:00-22:00); tiền tố `[QC]` và "Soạn HUY"; tối đa `messaging.max_per_day` (mặc định 3) tin/ngày/khách, kiểm khi xếp hàng và khi gửi; bỏ qua khách trong danh sách không liên hệ `crm_dnc` (`/api/crm/dnc`, tự thêm khi khách từ chối `all`, gỡ cần quản lý và lý do); chặn từ cấm `messaging.forbidden_terms` ở `confirm-ad`, khi chạy và khi gửi; quản lý phải xác nhận nội dung quảng cáo, sửa nội dung thì xác nhận lại. Có xem trước và gửi thử 1 khách. Adapter `mock` ghi crm_outbox; kiểm tra lại đồng ý khi dispatch; kênh dự phòng.
- Hủy nhận tin: `/api/crm/optout`, `/api/crm/inbound` (tin "HUY"); lưu bất biến, bỏ cờ đồng ý, hủy tin đang chờ, thêm DNC.
- Phản hồi: khảo sát NPS/CSAT (một lần mỗi lượt khám, NPS ≤ 6 tạo nhiệm vụ), khiếu nại có mã, SLA phản hồi 24 giờ và giải quyết 5 ngày (`legal.complaint_sla` nếu có), leo thang cấp 1-2.

## Cần đăng ký/xác nhận
SMS brandname, Zalo OA/ZNS, email, nhà cung cấp thật; xác nhận nội dung quảng cáo với cơ quan có thẩm quyền; số năm lưu trữ và các khóa messaging trong legal-params chưa được pháp chế xác nhận.

## Phân quyền theo vai trò (ROLES_BRIEF)
Admin = quản trị hệ thống; không có quyền chuyên môn. Ma trận đầy đủ sinh tự động: `docs/phan-quyen.md` (`node scripts/gen-permissions-doc.js`, chạy lại khi module khác đổi vai trò).
- Tab `adm_permissions` "Phân quyền" (admin, manager): đọc `GET /api/permissions`; thẻ vai trò + scope, ma trận menu x vai trò, ma trận route nhóm theo `/api/<x>/` có ô lọc, nút xuất CSV (gồm cả menu và route đang lọc).
- Tab `adm_users`: chọn nhiều vai trò bằng checkbox kèm scope (có `technician`). Cảnh báo, không chặn: gán doctor/technician/pharmacist khi chưa có số chứng chỉ hành nghề; tài khoản vừa admin vừa có vai trò chuyên môn. Cảnh báo cũng trả trong `GET /api/adm/users` (`warnings`).
- `PUT /api/adm/users/:id/roles` (admin): thay cho `PUT /api/users/:id` của core khi đổi vai trò. Không gỡ vai trò admin của quản trị viên đang hoạt động cuối cùng (409, kể cả tự gỡ); `POST /api/adm/users/:id/status` cũng không khóa admin cuối cùng. Ghi audit `update_roles` (trước/sau). Lưu ý: route `PUT /api/users/:id` của core vẫn cho gỡ admin cuối (đề xuất sửa core).
- Dashboard `/api/adm/dashboard` (admin, manager): admin chỉ nhận `scope: 'system'` (số tài khoản, quản trị viên, chi nhánh, thao tác 24h, sao lưu gần nhất, yêu cầu dữ liệu cá nhân, sự cố). Doanh thu, lượt khám, bệnh phổ biến, hiệu suất bác sĩ chỉ trả khi người gọi có vai trò manager (`scope: 'management'`).
- Giữ cho admin (quy trình BVDLCN, NĐ 13/2023/NĐ-CP và Luật BVDLCN): menu `adm_privacy`, tạo/xác minh/xử lý/xuất yêu cầu chủ thể dữ liệu. Lý do giữ: tổ chức phải đáp ứng yêu cầu của chủ thể dữ liệu trong hạn; việc này là quy trình hệ thống, không phải xem bệnh án. Mỗi lần xuất ghi audit `export` kèm mã yêu cầu, `basis`, `actor_roles`, lý do; CCCD đầy đủ chỉ khi có lý do; xác minh danh tính bắt buộc; người xử lý khác người tạo.
- Đã bỏ kiểm tra vượt quyền admin: `crm.js` (`surveys/send` với `allow_open_complaint` chỉ manager), `admin.js` (kiểm tra thừa trong hoàn tất DPIA).
- CRM: `crm_customers` (manager, receptionist, cashier); `crm_campaigns`, `crm_feedback` (manager, receptionist). Không có route/menu CRM nào cho admin; CRM không trả chẩn đoán hay bệnh sử.

## Bổ sung phase ≤ 4 (modules/admin/ext.js)
- Báo cáo (chỉ manager): `GET /api/adm/reports/revenue?from&to` (+ `/export` CSV): tổng tiền thực thu từ fin_payments (trừ hoàn tiền) theo ngày, hình thức, ca thu ngân (kèm tiền mặt kỳ vọng/kiểm đếm của fin_shifts), đối chiếu tổng phiếu thu còn hiệu lực. `GET /api/adm/reports/inventory` (+ `/export`): tồn đầu, nhập, xuất, tồn cuối từ ph_stock_ledger, cờ khớp tồn lô, lô hết hạn/sắp hết hạn (`adm_config.expiry_warn_days`, mặc định 90). Mẫu sổ kho theo quy định cần đối chiếu.
- Cấu hình theo chi nhánh: `GET /api/adm/config/effective?branch_id`, `PUT /api/adm/config/branch/:id` (admin, ghi nhật ký trước/sau), `POST /api/adm/config/preview` xem trước mẫu in (thẻ {clinic_name} {branch_name} {date}...), không lưu.
- Danh mục dùng chung `/api/adm/catalogs/:cat/items` (thêm, sửa có `effective_from`, ngừng dùng/dùng lại, DELETE trả 409), `/import` (CSV code,name[,extra,effective_from], báo lỗi từng dòng, `dry_run`), `/export`, `?as_of=` tra theo ngày. Phiên bản bất biến.
- Sao lưu: `GET /api/adm/backups/status` (RPO/RTO), `POST /backups/check` (gọi theo giờ; tạo cảnh báo), `POST /backups/:id/drill` (giải mã vào thư mục tạm, integrity_check, đếm bản ghi, ghi `adm_restore_drills` theo quý), `GET /backups/drills`, `GET/POST /api/adm/alerts`. Sao lưu hỏng, RPO quá hạn, diễn tập lỗi tạo cảnh báo gửi tới `alert_email`/`alert_zalo_phone` (mock, cần đăng ký email/Zalo thật).
- Không làm trong code: 2FA (cần core), lọc dữ liệu theo chi nhánh toàn hệ thống, PITR.


## Đợt 2: khu vực, liên khu vực, tài khoản (QL-12, QL-21)
- Menu mới (group `admin`): `adm_regions` Khu vực, `adm_links` Liên khu vực (chủ, gói có `region_links`), `adm_reports`, `adm_security`, `adm_integrations` (chủ). Sao lưu, khôi phục, diễn tập, cấu hình toàn phòng khám, danh mục: chỉ vai trò `owner`.
- `GET /api/adm/users[?region_id=&kind=]`: mỗi dòng có `can_manage`, `region_id`, `extra_regions`, `expired`; UI ẩn nút khi `can_manage = false`. `GET /api/adm/partner-profiles` lấy hồ sơ từ `ph_partners`.
- `GET /api/adm/audit`: nhật ký theo khu vực (admin khu vực/quản lý chỉ thấy người trong khu vực mình). Route `/api/audit` của lõi chưa lọc: UI dùng route này.
- `GET /api/adm/branches`, `POST/PUT`: có `region_id`; admin khu vực chỉ chi nhánh khu vực mình; chuyển khu vực chỉ chủ.
- `GET /api/adm/dashboard`: thêm `by_region`; số liệu hệ thống và doanh thu/lượt khám/bệnh phổ biến lọc theo phạm vi `reports`.
- Báo cáo doanh thu/tồn kho lọc theo phạm vi (`reports`, `pharmacy`).
- Đặt lại 2FA: `PUT /api/users/:id { reset_2fa: true }` (lõi). Báo cáo tài khoản chưa bật 2FA: `GET /api/adm/security/2fa-report`.
- Test: `tests/admin_regions.test.js`, `tests/admin_reports.test.js`, `tests/admin_integrations.test.js`.


## Đợt 9 (nhóm QL): lịch sao lưu, báo cáo theo lịch, bộ chạy định kỳ
- `platform/modules/sched.js`: nền tảng gọi `services.backup.runDue()` và `services.reports.runDue()` của từng phòng khám chưa đóng (5 phút một vòng, lỗi một phòng khám không chặn phòng khác; `SCHED_OFF=1` tắt).
- Sao lưu theo lịch (`adm_backup_schedule`, mặc định tắt): `GET/PUT /api/adm/backups/schedule` (chỉ chủ). Quá hạn / lỗi: `adm_alerts` (khóa `sched:<loại>:<ngày>`), email `backup_alert`, đẩy trung tính; mỗi loại một lần mỗi ngày.
- Báo cáo theo lịch: email `report_ready` (không số liệu), tệp mã hóa lưu 30 ngày (`adm_report_outbox.expires_at`), `GET /api/adm/report-runs/mine`, `GET /api/adm/report-runs/:id/file` (chỉ người nhận, còn quyền với tập dữ liệu).
