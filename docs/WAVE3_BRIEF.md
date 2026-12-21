# ĐỢT 3 — App bệnh nhân, liên kết hồ sơ, chia sẻ liên phòng khám, Zalo bot, app đối tác CĐHA

Ngày: 22/12/2026. Chủ dự án đã duyệt `docs/KE_HOACH_APP_BENH_NHAN.md` ("làm tiếp đi") và thêm yêu cầu:
**app cho đối tác tải ảnh CT, MRI...** lên cho phòng khám. Đợt này làm Đợt 1 + Đợt 2 của kế hoạch, Zalo bot ở chế độ
mô phỏng, và cổng đối tác chẩn đoán hình ảnh (CĐHA). 8 nhóm chạy SONG SONG trên cùng thư mục `U:\baichientruong`.

Đọc kỹ mục 0-4 (chung) rồi mục 5 của nhóm mình. Hợp đồng giữa các nhóm ở mục 6. Tệp cấm sửa ở mục 7.

---

## 0. Môi trường và lệnh

- Dự án: `U:\baichientruong`. Node 24, Windows, PowerShell 5.1. Máy chủ KHÔNG dùng thư viện ngoài (`node:sqlite`, `node:test`, `node:crypto`).
  Chỉ `web/` dùng React 19 + Vite 8. Không thêm gói npm nào.
- Đọc trước: `README.md`, `docs/KE_HOACH_APP_BENH_NHAN.md` (kế hoạch), `docs/REACT_BRIEF.md` (quy ước trang React của nhân viên),
  `docs/WAVE2_BRIEF.md` (hợp đồng module, phạm vi khu vực, đối tác), `docs/phap-ly.md`, `docs/phap-ly-nen-tang.md`.
- Lệnh (chạy từ `U:\baichientruong`, luôn đặt `cwd`):
  - Một tệp kiểm thử: `node --test --no-warnings tests/<tệp>.test.js`
  - Toàn bộ: `$f = Get-ChildItem tests\*.test.js | % FullName; node --test --no-warnings @f` (khoảng 4 phút; hiện 314/314 đạt)
  - Dựng giao diện vào thư mục riêng (KHÔNG ghi đè `web/dist`):
    `$env:WEB_OUT="$env:KIROCREW_SCRATCH\w3-<NHÓM>\dist"; Start-Process node -ArgumentList 'node_modules/vite/bin/vite.js','build','--bypass-lock' -WorkingDirectory U:\baichientruong\web -RedirectStandardOutput "$env:KIROCREW_SCRATCH\w3-<NHÓM>\build.log" -RedirectStandardError "$env:KIROCREW_SCRATCH\w3-<NHÓM>\build.err" -PassThru -Wait -NoNewWindow`
  - Kịch bản giao diện (Chrome không màn hình, máy chủ tạm, dữ liệu mẫu riêng):
    `Start-Process node -ArgumentList '--no-warnings','scripts/ui-check.js','--build','--users','none','--flow','scripts/ui-flows/<kịch bản>.js','--out',"$env:KIROCREW_SCRATCH\w3-<NHÓM>\flow" -WorkingDirectory U:\baichientruong -RedirectStandardOutput "$env:KIROCREW_SCRATCH\w3-<NHÓM>\flow.log" -RedirectStandardError "$env:KIROCREW_SCRATCH\w3-<NHÓM>\flow.err" -PassThru -Wait -NoNewWindow`
    rồi đọc `flow.log` (đọc bằng `Get-Content -Encoding utf8`). Thêm `--seed scripts/ui-flows/<kịch bản>-seed.js` nếu có.
  - Mở các trang menu của nhóm bằng tài khoản mẫu: `... ui-check.js --build --pages k1,k2 --users bacsi_kv1,tieptan_kv1 --require-react --out ...`
    (thêm `--width 390 --height 844` để thử điện thoại). Tài khoản mẫu: mật khẩu `Demo@12345`, xem README (thêm mới: `doitac_cdha`).
- PowerShell: `& node ... 2>&1` hỏng khi có stderr: dùng `Start-Process` như trên. `npm` -> `npm.cmd`. Git: `git.exe`.
  `node -e` với `require` tương đối từ thư mục tạm lỗi: dùng đường dẫn tuyệt đối. Tệp tạm: `$env:KIROCREW_SCRATCH\w3-<NHÓM>\`.
- **Không** chạy `scripts/test-all.js`, không khởi động máy chủ cổng 3000, không đụng `data/`, không `git commit/stash/checkout/reset`
  (điều phối viên tự commit cuối đợt). Git chỉ đọc (`git.exe status`, `git.exe diff`) thì được.
- Các nhóm khác đang sửa cùng cây thư mục: chỉ sửa tệp của nhóm mình (mục 5, mục 7). Không xóa/viết lại tệp của nhóm khác.
  Kiểm thử của nhóm khác lỗi thì ghi vào báo cáo, không sửa hộ.

## 1. Mục tiêu đợt 3

| Mã nhóm | Phạm vi |
|---|---|
| **LK** Liên kết & tài khoản | 3 cách liên kết hồ sơ phòng khám với tài khoản app (A tự nhận bằng QR, B nhân viên đồng bộ, C từ lịch đặt app), mã "Mã của tôi", yêu cầu liên kết, hủy liên kết, hồ sơ người nhà, hộp thư, bảo mật thiết bị, xuất/xóa dữ liệu; nút "Liên kết tài khoản app" ở trang bệnh nhân của tiếp tân, phiếu nhận hồ sơ, QR trên đơn thuốc |
| **DK** Đặt khám | Danh bạ phòng khám, đặt khám online đã đăng nhập (người nhà, khai triệu chứng), lịch hẹn, hủy, số thứ tự trực tiếp, tái khám, lịch .ics; liên kết cách C khi check-in; cài app (PWA) |
| **HS** Hồ sơ & kết quả | Lượt khám, chẩn đoán, đơn trong lượt, phiếu thu, kết quả xét nghiệm/CĐHA (cả gửi ngoài, cả đối tác CĐHA), xem ảnh; chính sách phát hành kết quả, giữ lại kết quả nguy kịch; trang nhân viên "Kết quả trên app" + "Cài đặt app bệnh nhân" |
| **TH** Thuốc | Thuốc đang dùng từ các phòng khám, thuốc tự khai, lịch uống, đánh dấu đã uống, nhắc qua lịch điện thoại (.ics) |
| **CS** Chia sẻ liên phòng khám | Đồng ý chia sẻ (mặc định TẮT), tóm tắt tự động khi đang khám (dị ứng, tiền sử, bệnh mạn, thuốc đang dùng), xin xem hồ sơ đầy đủ một lần, khẩn cấp, nhật ký "ai đã xem"; khung "Từ phòng khám khác" ở màn hình khám của bác sĩ, nhập vào bệnh án, cảnh báo tương tác với thuốc ngoài |
| **HA** CĐHA đối tác | Phòng khám gửi ca chụp (CT, MRI...) cho trung tâm CĐHA đối tác; cổng đối tác (điện thoại + máy tính): danh sách ca, tải ảnh DICOM/JPG theo phần, mã hóa khi lưu, báo cáo đọc phim, nộp kết quả; phòng khám nhận kết quả, xem ảnh, đối soát |
| **DV** Trình xem DICOM | Bộ đọc DICOM trên trình duyệt (không thư viện) + trình xem loạt ảnh (cuộn lát cắt, chỉnh cửa sổ, phóng to, cine), dùng chung cho nhân viên, đối tác, bệnh nhân |
| **ZL** Zalo chatbot | Mỗi phòng khám một OA (chế độ mô phỏng), webhook có chữ ký, hội thoại đặt lịch / xem-hủy lịch / số thứ tự / giờ làm việc / gặp nhân viên, mẫu tin ZBS, trang nhân viên thử chatbot |

Không làm đợt này: nhà cung cấp OTP/SMS/Zalo thật (chỉ khung adapter + mô phỏng), thông báo đẩy Web Push, app gốc,
ký số thật, thanh toán online, app KTV/điều dưỡng (Đợt 4).

## 2. Nguyên tắc bắt buộc

1. **Bảo mật dữ liệu sức khỏe.** Dữ liệu cá nhân trên `platform.db` mã hóa bằng khóa chủ (`pctx.PC` / `pctx.patient.enc|dec`).
   Ở CSDL phòng khám: cột nhạy cảm theo `core/db.js ENCRYPTED` (tự mã hóa), tệp nhị phân dùng `ctx.crypto.encryptBuffer`
   (ngữ cảnh khóa phòng khám). Không ghi dữ liệu sức khỏe vào log (`console.log`). Không trả dữ liệu thừa.
2. **Bệnh nhân chỉ thấy hồ sơ của mình.** Id hồ sơ phòng khám (`patient_id`) LUÔN lấy từ `pa_links` (liên kết đang hiệu lực của hồ sơ người
   thuộc tài khoản đang đăng nhập), KHÔNG BAO GIỜ nhận từ trình duyệt. Dịch vụ phòng khám nhận `patientId` từ nền tảng, tự giải gộp hồ sơ
   (`resolvePatient`, `patientIds` trong `modules/pa/common.js`) và kiểm tra bản ghi thuộc đúng bệnh nhân.
3. **Nhật ký.** Bệnh nhân tự xem hồ sơ qua app: ghi `audit_log` của phòng khám (`appAudit(db, 'patient_app_view', ...)`, detail có
   `account_id`). Phòng khám khác xem: `pa_access_log` (nhóm CS) + `audit_log` của phòng khám nguồn. Thao tác tài khoản: `pctx.patient.audit`.
4. **Tin nhắn ngoài app (SMS, Zalo) không chứa chẩn đoán, kết quả, tên thuốc.** Chỉ "Bạn có kết quả mới, mở app để xem".
   Tiêu đề thông báo trong app cũng trung tính ("Có kết quả mới tại Phòng khám X").
5. **Chia sẻ giữa phòng khám mặc định TẮT**, đồng ý rõ ràng có phiên bản văn bản, rút lại dễ (không cần OTP), không bắc cầu
   (phòng khám B không chia tiếp dữ liệu nhận từ A).
6. **Việc nhạy cảm cần xác nhận lại bằng OTP** (`pctx.patient.requireElevated(q)`): bật/đổi đồng ý chia sẻ, duyệt cho xem hồ sơ đầy đủ,
   xuất dữ liệu, xóa tài khoản. Giao diện không cần tự làm: `papi()` tự mở hộp OTP khi máy chủ trả `403 need_elevation`.
7. **Pháp lý.** Tham số pháp lý mới: KHÔNG sửa `config/legal-params.json`; đọc bằng `q.legal.<mục>?.<khóa> ?? mặc_định` (phòng khám) hoặc
   `require('../../core/legal').get().<mục>?.<khóa>` (nền tảng); ghi khóa + nguồn + "cần luật sư/pháp chế duyệt" vào
   `docs/legal-keys/wave3_<nhóm>.json`. Mục của từng nhóm: LK `patient_app_link`, DK `patient_app_booking`, HS `patient_app_records`,
   TH `patient_app_meds`, CS `patient_share`, HA `imaging_partner`, ZL `zalo_bot`. Mốc luật lấy từ báo chí ghi rõ "chưa đối chiếu văn bản gốc".
8. **Giao diện tiếng Việt**, có trạng thái đang tải / trống / lỗi, nút cao ≥ 44 px ở app bệnh nhân, hiển thị tốt ở 390 px, không lỗi console.
9. Lỗi trả bằng `q.fail(status, 'thông báo tiếng Việt', { field })`. Không dùng module-level state gắn với `db` (một tiến trình nhiều phòng khám).
10. Tính năng gói: module phòng khám của app bệnh nhân khai báo `feature: 'patient_app'` (gói Dùng thử, Chuẩn, Chuyên nghiệp có; Cơ bản không).

## 3. Kiến trúc

```
Trình duyệt bệnh nhân (/app, cookie pt)              Trình duyệt nhân viên (/, cookie sid=MÃ.token)    Đối tác CĐHA (/, tài khoản partner)
        │  /api/patient/*                                    │  /api/<module>/*                              │  /api/imaging/ptl/*
        ▼                                                    ▼                                               ▼
core/platform.js ─ nhóm phiên 'patient' ─► platform/modules/patient*.js        core/app.js (mỗi phòng khám một app, CSDL + khóa riêng)
        │  pctx.patient.callTenant(MÃ, fn) / gather(profileId, fn)                 modules/pa_*.js, imaging.js, zalobot.js
        └──────────────── gọi dịch vụ phòng khám: e.app.ctx.services.pa_xxx ───────────►│
        ◄──────────────── phòng khám gọi nền tảng: ctx.platform.services.patients.xxx ───┘
data/platform.db: pa_accounts, pa_profiles, pa_links, ... (chỉ danh tính, liên kết, đồng ý, nhật ký; KHÔNG chép bệnh án)
data/tenants/<MÃ>/clinic.db: bệnh án, lịch hẹn, kết quả, ảnh (mã hóa bằng khóa riêng phòng khám)
```

- Tài khoản bệnh nhân thuộc **nền tảng** (một người đi nhiều phòng khám). Hồ sơ người (`pa_profiles`): bản thân + người nhà.
  Liên kết (`pa_links`): hồ sơ người ↔ (mã phòng khám, `patient_id` ở phòng khám đó). Một hồ sơ phòng khám chỉ liên kết với một hồ sơ người.
- Dữ liệu y tế đọc trực tiếp từ CSDL phòng khám mỗi lần (qua dịch vụ của phòng khám), không lưu bản sao trên nền tảng.

## 4. Phần nền ĐÃ CÓ (điều phối viên làm, đừng viết lại; cần đổi thì ghi vào báo cáo)

### 4.1 Nền tảng: nhóm phiên `patient` (`core/platform.js`)
- Mọi `/api/patient/*` do router nền tảng xử lý. Mô-đun nền tảng đăng ký route: `pr.get|post|put|del(path, 'patient' | pr.PUBLIC, fn, { maxBody })`.
  Route `'patient'` bắt buộc đường dẫn bắt đầu `/api/patient/`. Cookie `pt` (HttpOnly, SameSite=Strict, 30 ngày, nhàn rỗi 7 ngày).
- Mọi yêu cầu ghi ở `/api/patient/*` (kể cả PUBLIC) phải có header `X-Requested-With: clinic` (giao diện đã gửi).
- Handler nhận `q = { patient, body, rawBody, params, query, ip, ua, headers: { host, origin, 'x-forwarded-proto' }, fail, setCookie, file(buf, type, name, { inline }) }`.
  `q.patient = { id (mã tài khoản), phone (SĐT đã giải mã), elevated, elevated_until, self_profile_id, onboarded, token_hash }`.
  Trả tệp: `return q.file(buffer|chuỗi, 'text/calendar; charset=utf-8', 'lich-hen.ics', { inline: false })`.
- Chưa hoàn tất đăng ký (`!onboarded`): mọi route `'patient'` trừ `/api/patient/me`, `/onboard`, `/auth/logout*` trả `403 need_onboarding`.
- `/app` và `/app/` phục vụ `patient.html` của bản dựng.

### 4.2 Mô-đun lõi `platform/modules/patient.js` (route có sẵn)
`GET /api/patient/terms` (PUBLIC), `POST /auth/otp` {phone} (PUBLIC; trả `dev_code` khi OTP mô phỏng và không chạy thật),
`POST /auth/verify` {phone, code}, `POST /auth/logout`, `POST /auth/logout-all`, `GET /auth/sessions`, `POST /auth/elevate/otp`,
`POST /auth/elevate` {code} (hiệu lực 10 phút), `GET /me`, `POST /onboard` {full_name, dob, gender, accept_terms, terms_version},
`GET/POST /profiles`, `PUT /profiles/:id`, `POST /profiles/:id/delete` (thêm người nhà cần `confirm_guardian: true`),
`GET /notifications?unread=1` -> `{ unread, items }`, `POST /notifications/read` {ids?}.
`GET /me` -> `{ account: { id, phone_masked, created_at }, need_onboarding, elevated, self_profile_id, profiles: [hồ sơ], relations, unread_notifications, links: [liên kết], ...meExtras }`.
Hồ sơ: `{ id, relation, relation_label, is_self, full_name, dob, gender }`. Liên kết: `{ id, profile_id, tenant_code, tenant_name, patient_id, patient_code, method, level, status, linked_by_name, created_at }`.

### 4.3 `pctx.patient` (cho mô-đun nền tảng `platform/modules/patient_*.js`)
| Hàm | Việc |
|---|---|
| `PC`, `enc(v)`, `dec(v)` | mã hóa/giải mã bằng khóa chủ (dùng cho MỌI cột nhạy cảm ở platform.db) |
| `normPhone`, `phoneHash(p)`, `maskPhone(p)`, `PHONE_RE`, `now()`, `later(ms)` | tiện ích |
| `otp.send({ phone, purpose, ip, ref })` / `otp.verify({ phone, purpose, code })` / `otp.providers` | OTP 6 số, 5 phút, 5 lần thử, giới hạn gửi; `purpose` là chữ thường a-z_ (vd. `claim`, `zalo`). `providers[tên] = { label, send({ phone, code, purpose, text }) -> { ok, channel } }`, chọn bằng `pa_config.otp_provider` |
| `ownProfile(q, id)`, `profileFromQ(q)` (đọc `profile_id` ở query/body, thiếu thì hồ sơ bản thân), `profilesOf(accId)`, `profile(id)` | hồ sơ người |
| `requireElevated(q)` | ném `403 need_elevation` nếu chưa xác nhận lại |
| `links({ accountId?, profileId?, tenantCode?, patientId? })`, `ownLink(q, id)`, `linkFor(profileId, code)`, `linkView(row)` | liên kết đang hiệu lực |
| `clinic(code)` -> `{ code, name, status, address, enabled, reason }`, `clinics()` | phòng khám dùng được app (gói có `patient_app`, không khóa, `patientapp.enabled` khác '0') |
| `callTenant(code, (services, db, e) => ..., { write })` | chạy trong ngữ cảnh khóa phòng khám; `write: true` chặn khi phòng khám chỉ đọc/hạn chế/chưa chấp nhận DPA. Lỗi `403 clinic_disabled` khi phòng khám tắt app |
| `gather(profileId, (services, link, db, e) => mảng|đối tượng, { tenantCode?, write? })` -> `{ items, errors }` | gọi mọi phòng khám đã liên kết của hồ sơ; gắn `tenant_code`, `tenant_name`; phòng khám lỗi vào `errors` (giao diện hiện cảnh báo nhỏ, không hỏng cả trang) |
| `notify({ account_id | profile_id, tenant_code?, kind, title, body?, ref? })`, `notifyPatient({ tenantCode, patientId, kind, title, body, ref })` | hộp thư trong app (mã hóa) |
| `linkedPatientIds(code)` | các `patient_id` có liên kết app (cho tác vụ nền) |
| `audit(q, action, detail, accountId?, tenantCode?)` | nhật ký tài khoản (chỉ thêm) |
| `meExtras.push((q) => ({ khóa: giá_trị }))` | thêm trường vào `GET /me` (vd. số yêu cầu đang chờ) |
| `tenantName(code)`, `termsVersion()` | |

Khóa của platform `pctx`: `pdb`, `fail`, `tenants` (`rowOf, infoOf, call, withTenantDb, list`), `C`, `PC`, `QR` (`QR.svg(text, px)`), `PROD`, `services`.
**Không** dùng `C.encrypt` (khóa theo ngữ cảnh) cho dữ liệu platform.db; dùng `PC`.

### 4.4 `ctx.platform.services.patients` (module PHÒNG KHÁM gọi nền tảng)
Có sẵn: `otp.send/verify`, `notify`, `notifyPatient`, `linkedPatientIds`, `accountByPhone(phone)` -> `{ id, profiles }|null`, `clinic(code)`.
Nhóm LK thêm `links` (mục 6.1), nhóm CS thêm `share` (mục 6.5). Luôn gọi kiểu `ctx.platform?.services?.patients?.links?.x?.(...)`:
chế độ một phòng khám (kiểm thử cũ dùng `tests/helper.js`) không có nền tảng -> trả lỗi 503 "Cần chạy chế độ nền tảng" hoặc bỏ qua êm.

### 4.5 Bảng lõi trên `platform.db` (đã tạo; nhóm khác chỉ đọc, LK ghi `pa_links`)
`pa_accounts(id, phone_hash UNIQUE, phone_enc, status active|locked|deleted, terms_version, terms_at, created_at, last_login_at, deleted_at)`,
`pa_profiles(id, account_id, relation, full_name_enc, dob_enc, gender, created_at, updated_at, deleted_at)`,
`pa_otps`, `pa_sessions(token_hash, account_id, created_at, expires_at, last_seen, ip, device, elevated_until)`,
`pa_links(id, profile_id, tenant_code, patient_id, patient_code, method claim|staff|booking, level M0|M1, status active|revoked, linked_by_user, linked_by_name, created_at, revoked_at, revoked_by, revoke_reason)` — UNIQUE(tenant_code, patient_id) khi active,
`pa_notifications(id, account_id, profile_id, at, kind, title_enc, body_enc, tenant_code, ref, read_at)`, `pa_config(key, value)`, `pa_audit` (chỉ thêm).
Bảng riêng của nhóm: tạo trong `migrate(pdb)` của mô-đun nhóm, tiền tố `pa_`, mã hóa cột nhạy cảm bằng `PC`.

### 4.6 Phòng khám: `modules/pa/common.js`
`setting(db, key)`, `setSetting(db, key, value)`, `allSettings(db)`, `DEFAULTS`, `resolvePatient(db, id)`, `patientIds(db, mainId)` (gồm hồ sơ phụ đã gộp),
`appAudit(db, action, entity, id, detail)`, `clinicName(db, tenant)`. Cài đặt (bảng `settings`):

| Khóa | Mặc định | Ai dùng |
|---|---|---|
| `patientapp.enabled` | 1 | mọi nhóm (lõi kiểm tra) |
| `patientapp.booking_enabled`, `booking_auto_confirm`, `booking_days_ahead` | 1, 1, 30 | DK |
| `patientapp.results_policy` (after_approval/manual), `results_delay_hours`, `critical_hold`, `show_diagnosis`, `show_invoices` | after_approval, 0, 1, 1, 1 | HS |
| `patientapp.show_prescriptions` | 1 | HS, TH |
| `patientapp.share_enabled` | 1 | CS |
| `patientapp.claim_days`, `claim_on_prescription` | 30, 1 | LK |

Trang `pa_settings` (nhóm HS) sửa mọi khóa này. Nhóm cần khóa mới: thêm MỘT dòng vào `DEFAULTS` (đúng khóa của nhóm, có chú thích), báo trong báo cáo.

### 4.7 Dịch vụ đặt lịch `ctx.services.booking` (trong `modules/reception.js`)
`branches()`, `doctors(branchId?)`, `consent()` -> `{ version, text }`, `slots(doctorId, 'YYYY-MM-DD', { max_days_ahead })` -> `['YYYY-MM-DDTHH:mm']`,
`book({ doctor_id, start_at, branch_id?, service_id?, reason?, full_name, phone, dob, patient_id?, consent_version }, { source: 'app'|'zalo', ip, auto_confirm, max_days_ahead, audit })`
-> lịch hẹn `{ id, code, start_at, end_at, status, source, branch_id, doctor_id, doctor_name, room, patient_id, guest_name, guest_dob, reason, visit_id, ..., qr_text, qr_svg, flag }`
('app' xác nhận ngay trừ khi vắng nhiều lần; 'zalo' chờ xác nhận), `find(code)`, `cancel(code, { by, note, ip, audit })`,
`listByPhone(phone, { from, limit })`, `listByPatient(ids, { from, limit })`, `queueFor(ids)` -> `[{ visit_id, patient_id, display_no, room, branch_id, status, state, position, ahead, est_wait_minutes, registered_at, track_token }]`.
Móc check-in: `doCheckin` gọi `ctx.services.pa_booking?.onCheckin?.({ appointment, patientId, visitId, user, idChecked })`; kết quả trả về
trong phản hồi check-in ở trường `app_link`. Body check-in nhận thêm `id_checked: true` (tiếp tân đã đối chiếu giấy tờ).

### 4.8 Khác
- `ctx.crypto.encryptBuffer(buf)` / `decryptBuffer(buf)` (và `C.forKey(k).encryptBuffer`): mã hóa nhị phân cho cột BLOB (+30 byte).
- `q.rawBody` (chuỗi thân yêu cầu gốc) ở cả route phòng khám và nền tảng: kiểm tra chữ ký webhook.
- Đối tác loại `imaging` ("Chẩn đoán hình ảnh (CT, MRI, X-quang)") trong `PARTNER_TYPES`; `ph_partners.types` nhận `imaging`;
  `GET /api/ph/partner-options?type=imaging`. Dữ liệu mẫu: đối tác `DT-CDHA` "Trung tâm CĐHA Hòa Bình (mẫu)" + tài khoản `doitac_cdha` (PK001).
- Đơn thuốc in (`/api/clinical/prescriptions/:id/print`) gọi `ctx.services.pa_link?.claimBlock?.({ patientId, user, headers, via })` và chèn chuỗi HTML trả về.
- Tính năng gói `patient_app` ("App bệnh nhân & Zalo") có ở gói trial, standard, pro.

### 4.9 Giao diện app bệnh nhân (`web/patient.html`, `web/src/patient/`)
- `App.jsx`: đăng nhập OTP (`Login.jsx`) -> hoàn tất đăng ký (`Onboard.jsx`) -> khung có thanh tab dưới: Trang chủ `home`, Đặt khám `book`,
  Hồ sơ `records`, Thuốc `meds`, Tài khoản `account`. Thanh chọn hồ sơ (bản thân/người nhà) phía trên khi có ≥ 2 hồ sơ.
- **Màn hình** = tệp `web/src/patient/screens/<khóa>.jsx` (tự đăng ký), mở bằng `#<khóa>?thamso`. Mẫu:
  ```jsx
  import { usePapi, papi, useAct, go } from '../lib.js';
  import { Screen, Section, Load, Item, Btn, Empty } from '../ui.jsx';
  export const tab = 'records';                     // tab dưới được tô sáng (mặc định: khóa)
  export default function Visit({ params, me, profile, reloadMe }) {
    const st = usePapi(`/records/${params.clinic}/visits/${params.id}?profile_id=${profile.id}`);
    return <Screen title="Chi tiết lượt khám" back="records"><Load s={st}>{(v) => ...}</Load></Screen>;
  }
  ```
- **Thẻ trang chủ** = `web/src/patient/cards/<khóa>.jsx`: `export const order = 20; export default function C({ me, profile }) {...}`
  (tự tải dữ liệu, trả `null` khi không có gì).
- `lib.js`: `papi(path, method, body, { quiet, elevate })` (đường dẫn tương đối nối sau `/api/patient`), `usePapi(path)`, `useAct(fn, { ok, after })`,
  `usePatient()`, `useProfile()`, `go(key, params)`, `href`, `useRoute`, `money/date/dmy/today/addDays/qs/cx`, `useInterval`, `useStored`,
  `whenText(s)`, `daysUntil(d)`, `ageOf(dob)`, `openFile(path, filename)` (tải tệp có cookie), `requestElevation()`.
- `ui.jsx`: `Screen` (tiêu đề + nút quay lại), `Section`, `Card` (tone brand/warn/bad/ok), `Item` (dòng danh sách; bọc nhiều Item trong
  `<div className="pa-list">`), `Btn` (primary/secondary/ghost/danger, busy, block), `Badge`, `Empty`, `Spinner`, `ErrorView`, `Load`,
  `Sheet` (bảng trượt), `Field`, `Input`, `Textarea`, `Select`, `Check`, `Toggle`, `Chips`, `OtpInput`, `Svg` (QR từ máy chủ), `ask(text, opts)`, `Icon`.
  Lớp tiện ích CSS: `pa-stack`, `pa-row`, `pa-row-between`, `pa-grid2`, `pa-kv` (dl), `pa-big`, `pa-muted`, `pa-sticky-foot`.
- CSS riêng của nhóm: `web/src/patient/<nhóm viết thường>/<nhóm>.css`, lớp tiền tố `lk-`, `dk-`, `hs-`, `th-`, `cs-`. Không sửa `patient.css`.
- `pwa.js` (nhóm DK thay bản tạm): `registerPwa()`, `canInstall()`, `promptInstall()`, `isStandalone()`, `installHelp()`.
- Icon: chỉ dùng tên có sẵn trong `web/src/ui/icons.js` (home, calendar-plus, file-medical, pill, user, users, qr, scan, camera, bell, shield,
  lock, link, clock, list-ordered, stethoscope, flask, receipt, wallet, download, upload, printer, phone, map-pin, message, check, x, ...).

### 4.10 Kiểm thử
- `tests/pa_helper.js`: `startPA({ clinics: ['PKA','PKB'] })` -> `{ p, base, staff(code, username), patient(phone, person|false), client(headers), inClinic(code, fn), stop }`.
  Nhân viên mẫu mỗi phòng khám: `chu` (chủ), `bacsi`, `bacsi2`, `tieptan`, `ktv`, `dieuduong`, `duocsi`, `thungan`, `quanly`, `ketoan`, `admin` (mật khẩu `Demo@12345`).
  `patient()` đăng nhập bằng mã thử và hoàn tất đăng ký; client có `.me()`, `.elevate()`. Tạo nhanh dữ liệu: `s.inClinic('PKA', (services, db) => ...)`;
  liên kết thử: `s.p.pdb.run("INSERT INTO pa_links(profile_id, tenant_code, patient_id, patient_code, method, level) VALUES (?,?,?,?,'staff','M1')", ...)`.
  `localStamp(date)`, `localDate(date)`. Xem mẫu `tests/patient-core.test.js`. Tránh Chủ nhật khi đặt lịch (phòng khám nghỉ).
- `tests/fixtures/dicom.js`: `makeDicom({ patientName, birthDate, modality, rows, cols, bits, frames, instance, studyUid, seriesUid, transferSyntax })`, `makeSeries({ count, ... })`.
- Kịch bản giao diện app bệnh nhân: `scripts/ui-flows/_lib/patient.js` (`login(B, base, phone, person)`, `open(B, base, key, params)`, `api(B, method, url, body)`,
  `setValue`, `clickText`, `mobile(B)`, `reload(B)`). Mẫu: `scripts/ui-flows/pa0.js`. **Bước thất bại: ném lỗi** (trả chuỗi chỉ là ghi chú).
  Kịch bản tên `[a-z0-9]+.js` được `test-all` tự chạy; `<tên>-seed.js` chạy trước (xem `scripts/ui-flows/f1-seed.js`).

---

## 5. Các nhóm

Mỗi nhóm: viết mã + kiểm thử máy chủ + giao diện + kịch bản giao diện + tài liệu. Tất cả tệp dưới đây là đường dẫn trong `U:\baichientruong`.

### 5.1 LK — Liên kết hồ sơ & tài khoản

**Tệp:** `platform/modules/patient_link.js` (+ `platform/modules/patient_link/`), `modules/pa_link.js` (+ `modules/pa_link/`),
màn hình `web/src/patient/screens/{account,profiles,profile_edit,links,link_claim,my_code,link_requests,notifications,security,privacy,terms}.jsx`,
thẻ `web/src/patient/cards/notices.jsx` (order 10), `web/src/patient/lk/*`, trang nhân viên `web/src/pages/pa_links.jsx`,
`web/src/pages/reception/AppLinkPanel.jsx` + chèn panel vào `web/src/pages/patients.jsx` (chỉ phần chèn), `tests/pa-link.test.js`,
`scripts/ui-flows/palk.js` (+ `palk-seed.js` nếu cần), `docs/modules/pa_link.md`, `docs/wave3/LK.md`, `docs/legal-keys/wave3_lk.json`.

**Bảng nền tảng:** `pa_link_codes` ("Mã của tôi", băm, 10 phút), `pa_link_requests` (nhân viên gửi, bệnh nhân duyệt; 30 phút),
`pa_claims` (phiên nhận hồ sơ cách A, đếm lần thử), `pa_dsr` (yêu cầu xuất/xóa dữ liệu). **Bảng phòng khám:** `pa_claim_tokens`
(mã nhận hồ sơ dùng một lần: băm, patient_id, hạn `patientapp.claim_days`, số lần thử, ai tạo, dùng lúc nào, kênh slip|prescription|receipt).

**Ba cách liên kết** (xem kế hoạch mục 4.2):
- **A. Bệnh nhân tự nhận** (khám xong mới cài app). Mã nhận hồ sơ: `<MÃPK>-<12 ký tự base32 không nhầm lẫn>`; URL QR
  `<origin>/app#link_claim?c=<mã>` (origin từ `reception.public_url` nếu có, không thì từ `q.headers`). Phiếu in có cả QR và mã gõ tay.
  `POST /api/patient/links/claim/start` {code, profile_id} -> kiểm tra mã ở phòng khám (`claimInfo`), gửi OTP mục đích `claim` tới **SĐT
  phòng khám đang lưu** (nếu trùng SĐT tài khoản thì không cần OTP thứ hai) -> `{ claim_id, clinic, patient_hint (tên che bớt), need_otp, phone_masked, dev_code? }`.
  `POST /api/patient/links/claim/finish` {claim_id, dob, otp?} -> ngày sinh đúng (ngày đầy đủ, hoặc năm nếu hồ sơ chỉ có năm) + OTP đúng ->
  tạo liên kết `method 'claim', level 'M0'`, dùng mã. Sai 5 lần: hủy mã. Hồ sơ phòng khám đã liên kết tài khoản khác -> 409, báo liên hệ phòng khám.
- **B. Nhân viên đồng bộ** (bệnh nhân đã có app). App: `GET /api/patient/link-codes/my?profile_id=` -> `{ code (6 ký tự), qr_text 'PALINK:<code>', qr_svg, expires_at }`.
  Tiếp tân (trang bệnh nhân -> "Liên kết tài khoản app"): quét/gõ mã hoặc tìm theo SĐT trong hồ sơ, tích "Đã đối chiếu CCCD/giấy tờ" ->
  yêu cầu chờ bệnh nhân bấm đồng ý trên app (`GET /api/patient/link-requests`, `POST .../:id/approve` {profile_id khi yêu cầu theo SĐT}, `POST .../:id/reject`).
  Duyệt: `method 'staff'`, level `M1` nếu đã đối chiếu giấy tờ, ngược lại `M0`. Không tự gộp theo tên.
- **C. Từ lịch đặt trên app**: dịch vụ `links.fromBooking` (mục 6.1) cho nhóm DK gọi lúc check-in.
- Bệnh nhân hủy liên kết bất cứ lúc nào (`POST /api/patient/links/:id/revoke`, không cần OTP); quản lý phòng khám hủy được (`unlinkByClinic`, có lý do).
  Phòng khám vẫn giữ bệnh án (nghĩa vụ lưu trữ); chỉ ngừng hiện trên app.
- `GET /api/patient/links` (theo hồ sơ, tên phòng khám, cách liên kết, mức xác minh), `meExtras`: `{ pending_link_requests }`.
- Dữ liệu của tôi: `POST /api/patient/account/export` (cần OTP xác nhận lại) -> JSON các bảng `pa_*` của tài khoản (cả bảng của nhóm khác nếu tồn tại:
  kiểm tra `sqlite_master`; giải mã cột `_enc`); `POST /api/patient/account/delete` (cần OTP, `{ confirm: 'XOA' }`) -> hủy mọi liên kết, xóa phiên,
  xóa/ẩn tên hồ sơ, `phone_hash = 'deleted:<id>:<ngẫu nhiên>'` (số đó đăng ký lại được), `status 'deleted'`; giữ `pa_audit`, nhật ký truy cập.
- Phòng khám (module `pa_link`, roles tiếp tân/quản lý/thu ngân để in phiếu; hủy liên kết: quản lý):
  `GET /api/pa-link/patients/:id` (trạng thái), `POST /api/pa-link/patients/:id/claim-slip` (tạo mã + dữ liệu in), `POST /api/pa-link/patients/:id/request` {code | phone, id_checked},
  `GET /api/pa-link/requests?patient_id=`, `POST /api/pa-link/patients/:id/unlink` {reason}. Kiểm tra phạm vi khu vực bằng `q.scope.has(branch_id, 'patients')`.
  Dịch vụ `ctx.services.pa_link = { claimInfo(token), claimAttempt(tokenId), claimConsume(tokenId, { accountId }), patientCard(patientId), claimBlock({ patientId, user, headers, via }) }`
  (`claimBlock` trả HTML khối QR "Nhận hồ sơ trên app" cho đơn thuốc khi chưa liên kết và `claim_on_prescription` = 1, ngược lại '').
- Trang nhân viên `pa_links` (menu "Liên kết app bệnh nhân", roles receptionist, manager; icon `link`; group `reception`): yêu cầu đã gửi + trạng thái, liên kết gần đây.
  `AppLinkPanel`: nhãn trạng thái (Đã liên kết M1/M0, Chưa liên kết), nút Liên kết (quét mã bằng camera nếu có `BarcodeDetector`, không thì gõ tay),
  In phiếu nhận hồ sơ (`web/src/lib/print.js`), Hủy liên kết (quản lý).
- Màn hình app: `account` (tab Tài khoản: thông tin, hồ sơ, mục điều hướng tới `profiles`, `links`, `link_claim`, `my_code`, `link_requests`, `notifications`,
  `sharing`/`share_requests`/`access_log` (nhóm CS), `security`, `privacy`, `terms`, cài app nếu `canInstall()`, Đăng xuất), `profiles`, `profile_edit` (?id),
  `links`, `link_claim` (?c=; quét QR bằng camera nếu có, hoặc gõ mã), `my_code` (QR to, tự làm mới trước khi hết hạn, chọn hồ sơ),
  `link_requests`, `notifications` (đánh dấu đã đọc, bấm vào thì đi tới `ref` nếu là đường dẫn `#...`), `security` (thiết bị, đăng xuất mọi nơi),
  `privacy` (xuất, xóa tài khoản), `terms`.
- Xong khi: kiểm thử máy chủ đủ ba cách (cả trường hợp sai ngày sinh, sai OTP, mã hết hạn/đã dùng, hồ sơ đã liên kết người khác, cô lập giữa phòng khám,
  quyền), kịch bản `palk.js` (tiếp tân in phiếu -> bệnh nhân nhận hồ sơ trên app 390 px; bệnh nhân hiện "Mã của tôi" -> tiếp tân gửi yêu cầu -> bệnh nhân đồng ý) đạt.

### 5.2 DK — Đặt khám, lịch hẹn, số thứ tự, tái khám, cài app

**Tệp:** `platform/modules/patient_booking.js` (+ thư mục), `modules/pa_booking.js` (+ thư mục), màn hình `{book,book_clinic,appointments,appointment,queue,followups}.jsx`,
thẻ `queue_now` (5), `next_appointment` (20), `followup_due` (30), `install_app` (90), `web/src/patient/dk/*`, `web/src/patient/pwa.js` (thay bản tạm),
`web/public/{app.webmanifest, app-sw.js, app-offline.html, app-icon-192.png, app-icon-512.png, app-icon-maskable-512.png}`, `scripts/gen-app-icons.js`
(tự mã hóa PNG bằng `node:zlib`, không thư viện), phần `<head>` của `web/patient.html` (manifest, apple-touch-icon), nhãn nguồn 'app'/'zalo' trong
`web/src/pages/appointments.jsx` và `appointments_report.jsx` (chỉ nhãn), `tests/pa-booking.test.js`, `scripts/ui-flows/padk.js`, `docs/modules/pa_booking.md`,
`docs/wave3/DK.md`, `docs/legal-keys/wave3_dk.json`.

- Phòng khám: bảng `pa_app_appointments(appointment_id PK, account_id, profile_id, created_at)`. Dịch vụ `ctx.services.pa_booking`:
  `info()` (tên, chi nhánh, bác sĩ, có cho đặt không, số ngày đặt trước, nội dung đồng ý), `slots(doctorId, date)`,
  `book({ accountId, profileId, profile, phone, patientId?, doctor_id, start_at, branch_id, reason, symptoms, consent_version, ip })` (gọi `booking.book` nguồn 'app',
  ghi `pa_app_appointments`), `appointments({ patientIds, accountId, profileId })` (lịch theo hồ sơ đã liên kết + lịch hồ sơ này đã đặt qua app; `can_cancel`, QR khi sắp tới),
  `cancel({ code, accountId, profileId, patientIds })` (chỉ lịch của đúng hồ sơ), `queue(patientIds)`, `followups(patientIds)`,
  `onCheckin({ appointment, patientId, visitId, user, idChecked })` -> nếu lịch đặt từ app: gọi `ctx.platform?.services?.patients?.links?.fromBooking?.(...)`, trả `{ linked, reason, level }`.
  Lý do + triệu chứng khai trước lưu vào `reason` (tối đa 300 ký tự) — không đưa vào tin nhắn.
- Nền tảng: bảng `pa_bookings(id, account_id, profile_id, tenant_code, appointment_code, start_at, created_at)` (biết phòng khám nào cần hỏi khi hồ sơ chưa liên kết).
  Route: `GET /api/patient/clinics?q=` (phòng khám dùng được app; "của tôi" lên trước: đã liên kết hoặc đã đặt), `GET /api/patient/clinics/:code`,
  `GET /api/patient/clinics/:code/slots?doctor_id=&date=`, `POST /api/patient/clinics/:code/book` (callTenant `write: true`; SĐT = SĐT tài khoản đã xác minh;
  giới hạn 10 lần đặt / 10 phút / tài khoản), `GET /api/patient/appointments?profile_id=`, `POST /api/patient/appointments/:code/cancel` {tenant_code, profile_id},
  `GET /api/patient/appointments/:code/ics?tenant_code=&profile_id=` (VEVENT + VALARM trước 1 ngày và 2 giờ; chỉ "Lịch khám tại <phòng khám>"),
  `GET /api/patient/queue?profile_id=` (lượt khám hôm nay ở mọi phòng khám đã liên kết), `GET /api/patient/followups?profile_id=`.
- Màn hình: `book` (tab Đặt khám: danh sách phòng khám, tìm), `book_clinic` (?code=&doctor_id=&followup=: chi nhánh -> bác sĩ -> ngày (Chips N ngày tới) -> giờ trống -> lý do/triệu chứng ->
  đồng ý xử lý dữ liệu -> xác nhận -> màn hình thành công có QR check-in + "Thêm vào lịch"), `appointments`, `appointment` (?tenant=&code=), `queue` (số to, "còn N người",
  tự cập nhật 15 giây, dừng khi rời trang), `followups` ("Đặt lịch tái khám" mở `book_clinic` cùng bác sĩ).
- PWA: manifest (`name` "Bonedoc", `start_url` "/app", `scope` "/app", `display` standalone, màu #0b6e4f), service worker `/app-sw.js` đăng ký với `scope: '/app'`:
  KHÔNG lưu đệm `/api/*`; điều hướng: mạng trước, mất mạng thì `app-offline.html`; tệp `/assets/*-<băm>.*` lưu đệm được (bất biến). Chỉ đăng ký khi trang chạy ở `/app`
  (không đăng ký trong `vite dev`). `beforeinstallprompt` -> `canInstall()/promptInstall()`; iPhone: `installHelp()` "Bấm Chia sẻ > Thêm vào MH chính".
  Không làm lỗi console (ui-check coi lỗi console là LỖI): kiểm tra kỹ bằng kịch bản.
- Xong khi: kiểm thử (đặt, trùng giờ, hết chỗ, đồng ý cũ, hủy đúng/sai chủ, phòng khám tắt app/chỉ đọc/chưa DPA, cách C khi check-in qua route tiếp tân
  `POST /api/reception/appointments/:id/checkin` có `id_checked`, số thứ tự, tái khám, .ics), kịch bản `padk.js` (đặt khám 390 px -> tiếp tân check-in -> app thấy số thứ tự) đạt.

### 5.3 HS — Hồ sơ khám, kết quả, phát hành kết quả

**Tệp:** `platform/modules/patient_records.js` (+ thư mục), `modules/pa_records.js` (+ thư mục), màn hình `{records,visit,results,result}.jsx`, thẻ `new_results` (25),
`web/src/patient/hs/*`, trang nhân viên `web/src/pages/pa_results.jsx`, `web/src/pages/pa_settings.jsx`, `tests/pa-records.test.js`, `scripts/ui-flows/pahs.js` (+ seed),
`docs/modules/pa_records.md`, `docs/wave3/HS.md`, `docs/legal-keys/wave3_hs.json`.

- Chính sách hiện kết quả cho bệnh nhân (cài đặt `patientapp.results_policy`): **after_approval** — kết quả đã duyệt (xét nghiệm `clinical_lab_orders.stage = 'approved'`,
  báo cáo CĐHA `clinical_imaging_reports.status = 'approved'`, xét nghiệm gửi ngoài `ph_lab_orders.status = 'resulted'`, ca CĐHA đối tác đã nhận (mục 6.3))
  tự hiện sau `results_delay_hours` giờ, trừ khi bị giữ; **manual** — chỉ hiện khi nhân viên bấm Phát hành. Kết quả **nguy kịch** (giá trị LL/HH, hoặc đối tác đánh dấu
  nguy kịch) khi `critical_hold` = 1: chỉ hiện sau khi bác sĩ bấm "Đã báo bệnh nhân, cho hiện". Bảng `pa_publications(kind, ref_id, status published|held|released, by_user, at, reason, notified_at)`.
- Dịch vụ `ctx.services.pa_records`: `visits({ patientId, accountId, profileId })`, `visit({ patientId, visitId, ... })` (chẩn đoán khi lượt khám xong và `show_diagnosis`,
  lời dặn, đơn thuốc trong lượt khi `show_prescriptions`, dịch vụ đã làm + trạng thái kết quả, giấy tờ đã ký, phiếu thu khi `show_invoices`, ngày tái khám),
  `results({ patientId })`, `result({ patientId, kind, id })` (chỉ số + khoảng tham chiếu + cờ; báo cáo CĐHA + danh sách ảnh), `file({ patientId, kind, id, fileId })` -> `{ buffer, mime, name }`.
  Mọi lần xem: `appAudit`. Tác vụ nền (setInterval ~60 giây, `unref`, bọc try): kết quả MỚI hiện cho bệnh nhân có liên kết app (`ctx.platform?.services?.patients?.linkedPatientIds`)
  -> `notifyPatient` một lần ("Có kết quả mới tại <phòng khám>", không ghi nội dung).
- Nhân viên (feature patient_app): `GET /api/pa-records/results?status=&q=` (bác sĩ, KTV, quản lý; theo phạm vi khu vực 'records'), `POST /api/pa-records/results/:kind/:id/hold` {reason},
  `.../release`, `.../publish`; `GET/PUT /api/pa-records/settings` (admin, manager; kiểm tra từng khóa). Trang `pa_results` ("Kết quả trên app bệnh nhân", roles doctor, technician, manager;
  icon `file-medical`; group `clinical`): bảng kết quả gần đây, trạng thái (Đã hiện / Chờ đủ giờ / Đang giữ / Nguy kịch chờ báo / Chưa duyệt), bệnh nhân có app không; nút Giữ, Cho hiện.
  Trang `pa_settings` ("Cài đặt app bệnh nhân", roles admin, manager; icon `settings`; group `admin`): mọi khóa mục 4.6, giải thích ngắn.
- Nền tảng: `GET /api/patient/records?profile_id=` (gather: mọi phòng khám đã liên kết; `{ items, errors }`), `GET /api/patient/records/:code/visits/:id?profile_id=`,
  `GET /api/patient/results?profile_id=`, `GET /api/patient/results/:code/:kind/:id?profile_id=`, `GET /api/patient/results/:code/:kind/:id/files/:fileId?profile_id=` (ảnh/PDF, inline).
- Màn hình: `records` (tab Hồ sơ: lượt khám theo ngày, lọc theo phòng khám), `visit` (?clinic=&id=), `results`, `result` (?clinic=&kind=&id=: bảng chỉ số có cờ cao/thấp,
  báo cáo CĐHA, ảnh: DICOM bằng `DicomViewer` (mục 6.4) với `load` gọi API bệnh nhân, ảnh JPG/PNG bằng `<img>` từ blob, PDF mở bằng `openFile`). Lưu ý in nhỏ: "Kết quả cần được bác sĩ giải thích".
- Xong khi: kiểm thử ma trận chính sách (after_approval, độ trễ, giữ, nguy kịch cần cho hiện, manual), cô lập bệnh nhân/phòng khám, hồ sơ gộp, cài đặt, thông báo một lần;
  kịch bản `pahs.js` (bác sĩ trả kết quả -> bệnh nhân xem trên app 390 px; kết quả nguy kịch không hiện đến khi bác sĩ cho hiện) đạt.

### 5.4 TH — Thuốc và nhắc uống thuốc

**Tệp:** `platform/modules/patient_meds.js` (+ thư mục), `modules/pa_meds.js` (+ thư mục), màn hình `{meds,med_rx,med_self,med_reminders}.jsx`, thẻ `meds_today` (15),
`web/src/patient/th/*`, `tests/pa-meds.test.js`, `scripts/ui-flows/pathuoc.js`, `docs/modules/pa_meds.md`, `docs/wave3/TH.md`, `docs/legal-keys/wave3_th.json`.

- Dịch vụ phòng khám `ctx.services.pa_meds`: `current({ patientId })` (đơn đã kê trong 180 ngày, khác 'cancelled'; mỗi thuốc: tên, hoạt chất, hàm lượng, liều, số lần/ngày, đường dùng,
  số ngày, cách dùng, ngày bắt đầu = ngày kê, ngày kết thúc = bắt đầu + số ngày - 1, `active`, trạng thái phát thuốc, bác sĩ, mã đơn, mã đơn quốc gia nếu có),
  `prescription({ patientId, id })`. Chỉ khi `show_prescriptions` = 1. `appAudit` khi xem.
- Nền tảng: bảng `pa_self_meds(id, profile_id, name_enc, dose_enc, note_enc, active, created_at, updated_at)`, `pa_med_reminders(id, profile_id, source rx|self, ref, name_enc, times JSON, start_date, end_date, active, created_at)`,
  `pa_med_doses(reminder_id, date, time, taken_at, PRIMARY KEY(reminder_id, date, time))`. Route: `GET /api/patient/meds?profile_id=` (từ phòng khám + tự khai + nhắc),
  `GET /api/patient/meds/rx/:code/:id?profile_id=`, `POST /api/patient/meds/self`, `PUT /api/patient/meds/self/:id`, `POST /api/patient/meds/self/:id/delete`,
  `POST /api/patient/meds/reminders`, `PUT .../reminders/:id`, `POST .../reminders/:id/delete`, `GET /api/patient/meds/today?profile_id=&date=`, `POST /api/patient/meds/doses` {reminder_id, date, time, taken},
  `GET /api/patient/meds/reminders.ics?profile_id=&names=0|1` (sự kiện lặp hằng ngày đến ngày kết thúc + VALARM; mặc định KHÔNG ghi tên thuốc: "Đến giờ uống thuốc").
  Gợi ý giờ uống từ "số lần/ngày" (1: 08:00; 2: 08:00, 20:00; 3: 07:00, 12:00, 19:00; 4: 07:00, 11:00, 15:00, 21:00); người dùng sửa được.
- Màn hình: `meds` (tab Thuốc: hôm nay cần uống (đánh dấu), thuốc đang dùng từ phòng khám, thuốc tự khai), `med_rx` (?clinic=&id=), `med_self` (?id=), `med_reminders` (+ tải .ics).
  Ghi rõ: "Không tự ý đổi liều. Hỏi bác sĩ, dược sĩ khi có thắc mắc." Không bán thuốc kê đơn qua app.
- Xong khi: kiểm thử (đơn còn hạn/hết hạn, đơn hủy, cô lập, tự khai mã hóa, nhắc + đánh dấu, .ics hợp lệ RFC 5545: CRLF, gấp dòng 75 octet, UID, DTSTAMP) và kịch bản `pathuoc.js` đạt.

### 5.5 CS — Chia sẻ liên phòng khám

**Tệp:** `platform/modules/patient_share.js` (+ thư mục), `modules/pa_share.js` (+ thư mục), màn hình `{sharing,share_requests,access_log}.jsx`, thẻ `share_pending` (8),
`web/src/patient/cs/*`, `web/src/pages/clinical-exam/ExternalSummary.jsx` + chèn vào `web/src/pages/clinical-exam/ExamWorkspace.jsx` (chỉ phần chèn),
`modules/clinical.js` (chỉ chỗ gọi `computeWarnings(...)`: thêm thuốc ngoài vào `existingDrugs`), `tests/pa-share.test.js`, `scripts/ui-flows/pacs.js`,
`docs/modules/pa_share.md`, `docs/wave3/CS.md`, `docs/legal-keys/wave3_cs.json`.

- Nền tảng: bảng `pa_consents(id, profile_id, kind 'summary_auto', target '*'|MÃ, sources '*'|JSON, scopes JSON (allergy, history, chronic, meds, vaccines), status active|withdrawn, text_version, granted_at, withdrawn_at, via)`,
  `pa_share_requests(id, profile_id, viewer_tenant, viewer_user, viewer_name, viewer_patient_id, viewer_visit_id, source_tenant, scope summary|full, reason, status pending|approved|denied|expired|cancelled, created_at, decided_at, expires_at, used_count)`,
  `pa_access_log` (chỉ thêm: at, profile_id, viewer_tenant, viewer_user, viewer_name, viewer_role, source_tenant, what summary|full|emergency|import, basis consent:<id>|request:<id>|emergency, visit_ref, reason, items).
- Mức 1 (tóm tắt tự động): chỉ khi bệnh nhân đang có **lượt khám mở** ở phòng khám xem (trạng thái waiting/examining hôm nay, hoặc xong chưa quá 24 giờ) và có đồng ý `summary_auto`
  phủ phòng khám đó (target '*' = "phòng khám tôi đang khám"). Hết lượt khám + 24 giờ: hết quyền xem. Mức 2 (hồ sơ đầy đủ một lần): bác sĩ xin, bệnh nhân duyệt (cần OTP xác nhận lại),
  hiệu lực 4 giờ. Mức 3 (khẩn cấp): quyền `perm:clinical.break_glass`, lý do ≥ 10 ký tự, chỉ khi đã liên kết; báo ngay cho bệnh nhân; ghi mức cao ở phòng khám nguồn.
  Mỗi lần xem: `pa_access_log` + `audit_log` phòng khám nguồn (qua `logExternal`) + thông báo cho bệnh nhân (gộp: một thông báo cho mỗi lượt khám xem).
  Phòng khám tắt `patientapp.share_enabled`: không làm nguồn, không làm bên xem. Dữ liệu đã nhập từ phòng khám khác KHÔNG chia tiếp.
- Dịch vụ nền tảng `ctx.platform.services.patients.share` (mục 6.5) và dịch vụ phòng khám `ctx.services.pa_share = { summary({ patientId, scopes }), fullRecord({ patientId, since }), logExternal({...}), externalDrugs(patientId) }`.
- Phòng khám (roles doctor, nurse; feature patient_app): `GET /api/pa-share/visits/:visitId/external`, `POST /api/pa-share/visits/:visitId/request` {scope, reason},
  `GET /api/pa-share/requests/:id`, `GET /api/pa-share/requests/:id/record`, `POST /api/pa-share/visits/:visitId/emergency` {reason},
  `POST /api/pa-share/visits/:visitId/import` {items}: dị ứng -> nối vào `patients.allergy` ("[Từ <PK> ngày ...] ..."), thuốc -> bảng `pa_external_meds`, bệnh mạn -> `pa_external_conditions`;
  `GET /api/pa-share/patients/:id/external-meds`, `POST .../external-meds/:medId/stop`. Quyền xem lượt khám: bác sĩ của lượt khám hoặc bác sĩ/điều dưỡng cùng chi nhánh khi lượt khám đang mở.
- Cảnh báo tương tác: ở `modules/clinical.js` (hàm `computeWarnings(enc, patient, drugsWithItems, existingDrugs)`, gọi ở 2 chỗ ~dòng 514 và 531), thêm
  `...(ctx.services.pa_share?.externalDrugs?.(patient.id) || [])` vào `existingDrugs`: phần tử `{ id: <số âm>, name: '<tên> (đang dùng, kê ở <PK>)', active_ingredient }`.
  Bọc an toàn (lỗi dịch vụ không chặn kê đơn).
- Giao diện bác sĩ `ExternalSummary` ở màn hình khám: chưa liên kết app -> gợi ý; đã liên kết nhưng chưa đồng ý -> nút "Xin bệnh nhân đồng ý xem tóm tắt"; có tóm tắt -> từng phòng khám nguồn,
  ngày cập nhật, mục chọn "Nhập vào bệnh án"; "Xin xem hồ sơ đầy đủ"; "Khẩn cấp" (có lý do). Ghi rõ nguồn và ngày.
- Màn hình app: `sharing` (bật/tắt "Tự chia sẻ tóm tắt khi tôi đang khám", chọn mục, chọn phòng khám nguồn, đọc văn bản đồng ý có phiên bản; bật cần OTP; tắt không cần),
  `share_requests` (duyệt/từ chối), `access_log` (ai xem gì, khi nào, căn cứ). `meExtras`: `{ pending_share_requests }`.
- Xong khi: kiểm thử kịch bản kế hoạch: bệnh nhân khám PKA (dị ứng, đơn thuốc) rồi đến PKB; chưa đồng ý -> không thấy; bật đồng ý -> bác sĩ PKB thấy thuốc đang dùng khi lượt khám mở;
  đóng lượt + 24 giờ -> hết quyền; tương tác thuốc ngoài hiện khi kê đơn ở PKB sau khi nhập; mức 2, mức 3; nhật ký đầy đủ hai phía; không bắc cầu. Kịch bản `pacs.js` đạt.

### 5.6 HA — Đối tác chẩn đoán hình ảnh (CT, MRI...)

**Tệp:** `modules/imaging.js` (+ `modules/imaging/`), trang `web/src/pages/{img_orders,img_ptl_orders,img_ptl_stats}.jsx` (+ `web/src/pages/imaging/`),
`modules/clinical/wave2.js` (chỉ hàm `studiesOf` và chỗ trả danh sách ảnh: thêm loại 'partner'), `web/src/pages/clin_imaging.jsx` (chỉ phần hiện ảnh đối tác),
`tests/imaging-partner.test.js`, `scripts/ui-flows/cdha.js` (+ `cdha-seed.js`), `docs/modules/imaging.md`, `docs/wave3/HA.md`, `docs/legal-keys/wave3_ha.json`.

- Luồng: bác sĩ chỉ định dịch vụ CĐHA (category 'imaging') như hiện nay -> nhân viên "Gửi đối tác chụp" (chọn đối tác loại imaging, ghi đồng ý của bệnh nhân gửi thông tin cho đối tác — bắt buộc,
  mức ưu tiên, có cản quang, ghi chú kỹ thuật) -> in phiếu hẹn chụp (mã ca + QR, địa chỉ đối tác) -> đối tác thấy ca trong cổng -> hẹn giờ/đang chụp -> tải ảnh (DICOM theo từng tệp hoặc
  cả thư mục, JPG/PNG ảnh chính, PDF kết quả đã ký) + nhập mô tả, kết luận, tên + số CCHN bác sĩ đọc phim, đánh dấu nguy kịch nếu có -> Nộp kết quả -> báo bác sĩ chỉ định
  (`clinical_alerts`, kind 'imaging_ext') -> phòng khám xem ảnh + báo cáo, bấm **Nhận kết quả** (ca thành 'completed', `visit_services` 'done' + tóm tắt kết luận, liên kết vào
  `clinical_imaging_studies` loại 'partner') -> app bệnh nhân hiện theo chính sách nhóm HS.
- Bảng: `img_ext_orders` (mã ca, visit_service_id, patient_id, visit_id, branch_id, partner_id, modality CT|MR|XR|US|MG|OT, vùng chụp, cản quang, ưu tiên, ghi chú, thông tin lâm sàng,
  trạng thái sent|scheduled|in_progress|submitted|completed|cancelled, consent_at/by, giá đối tác, giá bán, hẹn lúc, chụp lúc, mô tả, kết luận, bác sĩ đọc phim + CCHN, nguy kịch,
  nộp lúc, nhận lúc/bởi, lý do hủy, cờ lệch bệnh nhân), `img_ext_files` (loại dicom|image|report_pdf, tên, mime, kích thước, số phần, trạng thái uploading|ready|rejected, sha256,
  study/series/sop uid, số ảnh, số loạt, mô tả loạt, modality, khớp bệnh nhân ok|mismatch|unknown, người tải, xóa lúc/lý do), `img_ext_file_parts(file_id, n, data BLOB = encryptBuffer(phần))`.
  Tải theo phần: JSON `{ data: base64 }`, phần ≤ 1 MB thô (`maxBody` 2 MB), tệp ≤ `imaging_partner.max_file_mb` (100), một ca ≤ `max_order_mb` (2048). Kiểm tra định dạng bằng chữ ký tệp
  (DICOM: 'DICM' ở byte 128; JPG, PNG, PDF). Đọc tiêu đề DICOM phía máy chủ (`modules/imaging/dicom.js`, không thư viện): uid, modality, số ảnh, tên + ngày sinh bệnh nhân -> so với hồ sơ:
  lệch thì đánh dấu, báo cả đối tác và phòng khám, phòng khám phải xác nhận trước khi Nhận kết quả.
- Cổng đối tác (roles ['partner'] + kiểm tra `q.user.partner_type === 'imaging'` và `q.user.partner_id`; chỉ thấy ca của chính đối tác): `/api/imaging/ptl/orders`, `/orders/:id`,
  `/orders/:id/status`, `/orders/:id/files` (khởi tạo), `PUT /api/imaging/ptl/files/:id/parts/:n`, `POST .../files/:id/complete`, `POST .../files/:id/delete` (trước khi phòng khám nhận),
  `/orders/:id/report`, `/orders/:id/submit`, `/lookup?code=` (tra ca bằng mã trên phiếu), `/stats?month=` (đối soát). Thông tin bệnh nhân tối thiểu: họ tên, ngày sinh, giới, mã ca,
  loại chụp, vùng chụp, cản quang + cảnh báo an toàn (dị ứng cản quang, thai kỳ — không gửi toàn văn tiền sử), thông tin lâm sàng ngắn, chi nhánh gửi. Không có SĐT trừ khi phòng khám bật.
- Phòng khám: `/api/imaging/orders` (danh sách theo phạm vi khu vực, tạo), `/orders/:id`, `/orders/:id/cancel`, `/orders/:id/slip`, `/orders/:id/series` -> `{ order, series: [...] (mục 6.4), report, report_pdf }`,
  `/files/:id/download`, `/orders/:id/accept` {confirm_mismatch?}, `/reconcile?partner_id=&from=&to=` (kế toán, quản lý). Xem ảnh: bác sĩ chỉ định / bác sĩ của lượt khám / bác sĩ có phạm vi 'records'
  của chi nhánh; KTV cùng chi nhánh. Ghi `audit_log` mỗi lần xem/tải.
- Dịch vụ `ctx.services.imagingExt` (mục 6.3). Menu: `img_orders` ("CĐHA gửi đối tác", roles doctor, technician, receptionist, nurse, manager; icon `scan`; group `clinical`),
  `img_ptl_orders` ("Ca chụp", roles ['partner'], partner_types ['imaging'], icon `scan`, group `partner`), `img_ptl_stats` ("Đối soát ca chụp", partner_types ['imaging'], icon `chart`, group `partner`).
- Giao diện đối tác: dùng tốt trên điện thoại (390 px) và máy tính; chọn nhiều tệp hoặc cả thư mục (`webkitdirectory`), tải song song 3-4 phần, thanh tiến độ, thử lại phần lỗi,
  xem trước bằng `DicomViewer`. Trang nhân viên: danh sách + tạo ca từ chỉ định CĐHA, chi tiết + ảnh + báo cáo + Nhận kết quả, đối soát.
- Xong khi: kiểm thử (đồng ý bắt buộc, chỉ dịch vụ imaging, cô lập đối tác, trường tối thiểu, tải theo phần + mã hóa (đọc BLOB không thấy 'DICM'), lệch bệnh nhân, báo cáo, nộp -> cảnh báo bác sĩ,
  nhận -> studies + visit_services, dịch vụ cho app, đối soát, quyền xem ảnh) và kịch bản `cdha.js` (tạo ca -> đối tác `doitac_cdha` tải ảnh DICOM tạo bằng `tests/fixtures/dicom.js`
  qua `DOM.setFileInputFiles` -> nộp -> bác sĩ `bacsi_kv1` nhận và xem ảnh) đạt.

### 5.7 DV — Trình xem DICOM

**Tệp:** `web/src/ui/dicom/*` (thay `DicomViewer.jsx` bản tạm; thêm `parse.js`, `dicom.css`, ...), `web/src/pages/clinical/ImageViewer.jsx` và `web/src/pages/clinical/dicom.js`
(chuyển sang bộ đọc mới, giữ tính năng chú thích), `tests/dicom-parse.test.js`, `scripts/ui-flows/dicom.js`, `docs/wave3/DV.md`.

- `parse.js` (ESM, không JSX, chạy được trong node:test): `readDicomHeader(arrayBuffer)` -> `{ ok, error?, transferSyntax, tags: { patientName, patientId, birthDate, sex, studyUid, seriesUid, sopUid,
  modality, instanceNumber, seriesNumber, seriesDescription, rows, cols, frames, bitsAllocated, pixelRepresentation, photometric, windowCenter, windowWidth, slope, intercept, pixelSpacing, imagePosition } }`;
  `decodeFrames(arrayBuffer)` -> `{ ok, error?, frames: [TypedArray | ImageBitmap-promise], ... }`. Hỗ trợ: Explicit/Implicit VR Little Endian, Explicit VR Big Endian (nếu gọn), chuỗi độ dài không xác định (SQ),
  8/16 bit có dấu/không dấu, BitsStored, Rescale, MONOCHROME1/2, RGB (cả planar), nhiều khung; JPEG baseline đóng gói (1.2.840.10008.1.2.4.50/51) giải bằng trình duyệt (`createImageBitmap`);
  RLE (1.2.840.10008.1.2.5) nếu làm được; định dạng khác (JPEG lossless, JPEG 2000) -> thông báo rõ "Định dạng nén ... chưa xem được trên trình duyệt, tải về mở bằng phần mềm DICOM".
- `DicomViewer.jsx` (hợp đồng mục 6.4): danh sách loạt, cuộn lát cắt (con lăn, thanh trượt, phím mũi tên, vuốt trên điện thoại), kéo chỉnh cửa sổ (WL/WW) + mẫu sẵn (CT phổi -600/1500, trung thất 40/400,
  xương 300/1500, não 40/80), phóng to/kéo, đảo màu, đặt lại, phát cine, đo khoảng cách (dùng PixelSpacing) nếu gọn; tải lười (chỉ loạt đang xem), 4 tải song song, bộ nhớ đệm giới hạn;
  hiển thị trạng thái đang tải/lỗi; bàn phím truy cập được; không lộ thông tin bệnh nhân trên ảnh ngoài số loạt/số ảnh/WL.
- Xong khi: kiểm thử bộ đọc với `tests/fixtures/dicom.js` (explicit/implicit, 8/16 bit, có dấu, nhiều khung, tệp hỏng không làm treo), kịch bản `dicom.js` (bác sĩ mở ảnh DICOM đính kèm ở màn hình khám/CĐHA ->
  canvas có điểm ảnh khác nền; đổi lát cắt) đạt.

### 5.8 ZL — Zalo OA chatbot (mô phỏng)

**Tệp:** `modules/zalobot.js` (+ `modules/zalobot/`), trang `web/src/pages/zalo_bot.jsx` (+ `web/src/pages/zalobot/`), `tests/zalobot.test.js`, `scripts/ui-flows/zalo.js`,
`docs/modules/zalobot.md`, `docs/wave3/ZL.md`, `docs/legal-keys/wave3_zl.json`.

- Mỗi phòng khám một Zalo OA. Bảng: `zb_settings(key, value)` (oa_id, oa_name, enabled, mode mock|live, lời chào, giờ làm việc, địa chỉ, cho đặt lịch), `zb_users(zalo_uid PK, display_name, phone_hash, phone_enc, patient_id,
  verified_at, state JSON, last_at, blocked)`, `zb_messages(id, zalo_uid, dir in|out, text, payload, at, mode)` (nội dung mã hóa bằng `ctx.crypto.encrypt`), `zb_handoffs`, `zb_templates` (mẫu tin ZBS: khóa, template_id, tham số).
- Webhook `POST /api/zalobot/webhook?clinic=<MÃ>` PUBLIC: kiểm tra chữ ký trên `q.rawBody` theo tài liệu Zalo OA (tra developers.zalo.me; nếu không tra được: `X-ZEvent-Signature: mac=<sha256(appId + body + timestamp + secret)>`
  và ghi "cần đối chiếu tài liệu Zalo") với bí mật trong biến môi trường (`ZALO_OA_SECRET_<MÃ>`); chống phát lại 5 phút; chưa cấu hình -> 503. Gửi tin: chế độ 'mock' chỉ lưu; 'live' gọi API OA bằng `fetch`
  chỉ khi có token trong biến môi trường (không lưu token trong CSDL).
- Hội thoại tiếng Việt (menu số + từ khóa): 1 Đặt lịch khám (chi nhánh -> bác sĩ/bất kỳ -> ngày (7 ngày tới) -> giờ trống -> họ tên -> năm sinh -> SĐT -> đồng ý xử lý dữ liệu -> xác nhận ->
  `ctx.services.booking.book(..., { source: 'zalo' })`, báo "chờ phòng khám xác nhận"), 2 Xem/hủy lịch (cần xác minh SĐT bằng OTP `ctx.platform?.services?.patients?.otp` mục đích 'zalo'),
  3 Số thứ tự hôm nay (cần xác minh), 4 Giờ làm việc & địa chỉ, 5 Gặp nhân viên (mở hàng chờ, nhân viên trả lời ở trang). "0"/"menu" về đầu; quá 30 phút im lặng thì đặt lại.
  Không bao giờ gửi chẩn đoán, kết quả, tên thuốc. Giới hạn tần suất theo zalo_uid.
- Nhân viên (feature patient_app): `POST /api/zalobot/simulate` {uid, name, text} (quản lý, tiếp tân) chạy đúng máy trạng thái như webhook; `GET /api/zalobot/conversations`, `GET .../:uid`, `POST .../:uid/reply`,
  `POST .../:uid/close`; `GET/PUT /api/zalobot/settings` (quản lý); `GET/PUT /api/zalobot/templates`, `POST /api/zalobot/templates/:key/test`. Trang `zalo_bot` ("Zalo OA & chatbot", roles manager, receptionist;
  icon `message`; group `crm`): Thử chatbot (khung chat giả lập), Hội thoại + chuyển nhân viên, Cấu hình, Mẫu tin.
- Xong khi: kiểm thử (chữ ký đúng/sai/hết hạn, đặt lịch trọn vòng qua chat, xác minh OTP, xem/hủy lịch, số thứ tự, chuyển nhân viên, tin ra không chứa thông tin sức khỏe, giới hạn tần suất, phòng khám tắt bot)
  và kịch bản `zalo.js` (tiếp tân thử đặt lịch bằng khung chat -> lịch hẹn xuất hiện ở trang Lịch hẹn) đạt.

---

## 6. Hợp đồng giữa các nhóm

### 6.1 `ctx.platform.services.patients.links` (LK làm; DK, LK phía phòng khám gọi)
```
statusFor({ tenantCode, patientId }) -> { platform: true, linked, links: [{ id, level, method, created_at, profile_hint }], pending: [{ id, kind, status, created_at, expires_at }] }
requestByCode({ tenantCode, code, patient: { id, code, full_name, dob }, staff: { id, name }, idChecked }) -> { request_id, status: 'pending', expires_at, profile_hint }   (mã sai/hết hạn: 404)
requestByPhone({ tenantCode, phone, patient, staff, idChecked }) -> { request_id, status: 'pending', expires_at } | { status: 'no_account' }
fromBooking({ tenantCode, accountId, profileId, patient: { id, code, full_name, dob }, staff, idChecked, appointmentCode })
   -> { linked: true, link_id, level } | { linked: false, reason: 'dob_mismatch' | 'already_linked' | 'profile_missing' }
unlinkByClinic({ tenantCode, patientId, staff, reason }) -> { ok, revoked }
```
`profile_hint`: tên che bớt + năm sinh (vd. "Ng*** V** A* · 1990"). Mọi hàm ghi `pa_audit` và thông báo cho bệnh nhân khi có yêu cầu/liên kết mới.

### 6.2 `ctx.services.pa_booking.onCheckin` (DK làm; lễ tân gọi qua móc có sẵn) — mục 4.7, 5.2.

### 6.3 `ctx.services.imagingExt` (HA làm; HS dùng; trang CĐHA của bác sĩ dùng)
```
resultsForPatient({ patientIds }) -> [{ id, code, modality, body_part, partner_name, performed_at, submitted_at, completed_at, findings, conclusion, radiologist_name, critical,
                                        visit_id, visit_code, report_pdf_file_id, series: [{ key, label, modality, count, files: [{ id, name, instance_no, kind }] }] }]   (chỉ ca 'completed')
fileForPatient({ patientIds, fileId }) -> { buffer, mime, name } | null     (chỉ tệp 'ready' của ca 'completed' thuộc đúng bệnh nhân)
studiesFor(visitServiceId) -> [{ ext_order_id, code, modality, partner_name, status, series: [...files có url '/api/imaging/files/<id>/download'] }]
```
HS coi `completed_at` là lúc "duyệt" của loại `ext_imaging`; `critical = 1` thì áp quy tắc nguy kịch.

### 6.4 `DicomViewer` (DV làm; HA, HS dùng): `import DicomViewer from '<tương đối>/ui/dicom/DicomViewer.jsx'`
```
<DicomViewer series={[{ key, label, modality, files: [{ url, name, instance_no, kind: 'dicom' | 'image' }] }]}
             load={(url) => Promise<ArrayBuffer>}   // tùy chọn; mặc định fetch(url, { credentials: 'same-origin', headers: { 'X-Requested-With': 'clinic', X-Clinic nếu có } })
             height={480} />
```
App bệnh nhân truyền `load` gọi `/api/patient/...` (không cần X-Clinic). Trong lúc DV chưa xong, bản tạm vẫn dựng được.

### 6.5 `ctx.platform.services.patients.share` (CS làm; `modules/pa_share.js` gọi)
```
summaryFor({ viewerTenant, viewerUser: { id, name, role }, patientId, visit: { id, code, status, open_until } })
   -> { linked: false } | { linked: true, consent: false, can_request: true, sources_count } | { linked: true, consent: true, basis, sources: [{ clinic, as_of, allergies, history, chronic, meds, vaccines }] }
requestAccess({ viewerTenant, viewerUser, patientId, visitId, scope: 'summary' | 'full', sourceTenant?, reason }) -> { request_id, status }
requestStatus({ viewerTenant, requestId }) -> { status, expires_at }
fullRecord({ viewerTenant, viewerUser, requestId }) -> { sources: [{ clinic, visits: [...] }] }
emergency({ viewerTenant, viewerUser, patientId, visitId, reason }) -> như summaryFor (basis 'emergency')
logImport({ viewerTenant, viewerUser, patientId, items }) -> ghi pa_access_log 'import'
```

### 6.6 Màn hình và thẻ của app bệnh nhân
| Nhóm | Màn hình (`screens/`) | Thẻ (`cards/`, order) |
|---|---|---|
| Điều phối (có sẵn) | `home` | |
| LK | `account`, `profiles`, `profile_edit`, `links`, `link_claim`, `my_code`, `link_requests`, `notifications`, `security`, `privacy`, `terms` | `notices` (10) |
| DK | `book`, `book_clinic`, `appointments`, `appointment`, `queue`, `followups` | `queue_now` (5), `next_appointment` (20), `followup_due` (30), `install_app` (90) |
| HS | `records`, `visit`, `results`, `result` | `new_results` (25) |
| TH | `meds`, `med_rx`, `med_self`, `med_reminders` | `meds_today` (15) |
| CS | `sharing`, `share_requests`, `access_log` | `share_pending` (8) |
Liên kết giữa màn hình bằng `href="#khóa?..."` hoặc `go('khóa', params)`. Thông báo có `ref` dạng `#khóa?...` để mở đúng chỗ.

### 6.7 Tiền tố route
Nền tảng `/api/patient/`: lõi `auth|me|onboard|terms|profiles|notifications`; LK `links|link-codes|link-requests|account`; DK `clinics|appointments|queue|followups`;
HS `records|results`; TH `meds`; CS `sharing|share-requests|access-log`. Phòng khám: LK `/api/pa-link/`, HS `/api/pa-records/`, CS `/api/pa-share/`, HA `/api/imaging/`, ZL `/api/zalobot/`.

## 7. Tệp dùng chung: KHÔNG sửa (trừ chỗ ghi rõ ở mục 5)
`core/*`, `server.js`, `platform/modules/patient.js`, `platform/modules/billing*`, `modules/reception*`, `modules/pa/common.js` (chỉ được thêm một dòng `DEFAULTS`),
`modules/clinical.js` (chỉ CS, đúng chỗ ghi), `modules/clinical/wave2.js` (chỉ HA), `web/vite.config.js`, `web/src/patient/{App,Login,Onboard,Elevate,main}.jsx`,
`web/src/patient/{lib.js,ui.jsx,patient.css}`, `web/src/patient/screens/home.jsx`, `web/src/lib/*`, `web/src/ui/*` (trừ `web/src/ui/dicom/*` của DV), `web/src/shell/*`,
`web/src/ui/icons.js`, `config/legal-params.json`, `scripts/ui-check.js`, `scripts/test-all.js`, `scripts/seed-platform-demo.js`, `scripts/ui-flows/_lib/*`,
`tests/pa_helper.js`, `tests/fixtures/*`, `tests/helper.js`, `README.md`, `docs/phan-quyen.md`, `docs/spec/*`, tệp của nhóm khác.
Cần đổi tệp dùng chung: làm tạm trong tệp của nhóm mình nếu được; ghi rõ đề xuất thay đổi (tệp, đoạn, lý do) ở mục "Đề xuất sửa phần chung" trong báo cáo.

## 8. Kiểm thử và chất lượng
- Kiểm thử máy chủ bằng `tests/pa_helper.js` (chế độ nền tảng thật). Đặt tên test có tiền tố nhóm, vd. `test('LK: ...')`.
- Chạy toàn bộ kiểm thử trước khi báo xong (những lỗi do nhóm khác đang làm dở: ghi rõ tên tệp, không sửa).
- Dựng giao diện vào `WEB_OUT` riêng; kịch bản giao diện của nhóm phải 0 LỖI (cảnh báo 4xx do kịch bản cố ý thử thì ghi chú). Chụp ảnh màn hình 390 px các màn chính (`shot()`).
- Mở trang menu nhân viên của nhóm bằng `ui-check --pages` với tài khoản đúng vai trò (PK001 gói pro có `patient_app`).
- Không để lỗi console, không gọi API ngoài khi chạy kiểm thử, không ghi dữ liệu ra ngoài thư mục tạm.

## 9. Báo cáo cuối (`docs/wave3/<NHÓM>.md`)
Ngắn gọn, tiếng Việt: (1) đã làm gì: bảng, route, dịch vụ, màn hình, trang; (2) kiểm thử: lệnh + kết quả (số test, kịch bản, ảnh chụp: đường dẫn);
(3) hợp đồng với nhóm khác đã làm/đã dùng và còn thiếu; (4) pháp lý cần duyệt; (5) đề xuất sửa phần chung; (6) việc còn lại/rủi ro.
Trả lời cuối cho điều phối viên: 5-10 dòng tóm tắt + đường dẫn báo cáo.

## 10. Pháp lý cần ghi nhận (mỗi nhóm thêm phần của mình)
- Luật Bảo vệ dữ liệu cá nhân 91/2025/QH15 (hiệu lực 01/01/2026) + Nghị định 356/2025: dữ liệu sức khỏe là dữ liệu nhạy cảm; đồng ý rõ ràng theo từng mục đích; quyền rút đồng ý, xem, sửa, xóa, xuất;
  trẻ em: cha mẹ/người giám hộ đồng ý; báo sự cố 72 giờ. Trường hợp khẩn cấp để bảo vệ tính mạng, sức khỏe được xử lý không cần đồng ý (cần đối chiếu điều khoản).
- Luật Khám bệnh, chữa bệnh 15/2023/QH15: bảo mật hồ sơ bệnh án, người bệnh được xem/sao hồ sơ; lưu trữ hồ sơ bệnh án (≥ 10 năm, phim ảnh theo quy định) — nhóm HA ghi rõ thời hạn lưu ảnh cần đối chiếu.
- TT 13/2025/TT-BYT (bệnh án điện tử), TT 26/2025/TT-BYT (đơn thuốc điện tử): mốc lấy từ báo, chưa đối chiếu văn bản gốc.
- Quảng cáo dịch vụ khám chữa bệnh: thông tin phòng khám trên app chỉ trung tính.
- Tin nhắn: tách tin chăm sóc khỏi tin quảng cáo; quảng cáo cần đồng ý riêng (đã có ở CRM).
