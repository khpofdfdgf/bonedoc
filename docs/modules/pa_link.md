# Module Liên kết app bệnh nhân (pa_link)

Tệp: `modules/pa_link.js` (phòng khám, feature `patient_app`), `platform/modules/patient_link.js` (nền tảng), giao diện `web/src/pages/{pa_links.jsx,reception/AppLinkPanel.jsx}`, `web/src/patient/{screens,cards/notices.jsx,lk/}`. Kiểm thử `tests/pa-link.test.js`, kịch bản `scripts/ui-flows/palk.js`.

## Nguyên tắc an toàn
- `patient_id` không bao giờ đến từ trình duyệt bệnh nhân: nền tảng tự tra từ mã (cách A), từ yêu cầu nhân viên (B), từ DK (C) và ghi vào `pa_links`.
- Mã chỉ lưu băm (HMAC khóa chủ ở nền tảng, khóa phòng khám ở `pa_claim_tokens`); dữ liệu nhạy cảm ở `platform.db` mã hóa bằng khóa chủ.
- Sai ngày sinh / sai OTP / OTP hết hạn trả cùng một thông báo (không lộ cái nào sai); sai 5 lần thì hủy mã.

## Ba cách liên kết
- **A (claim, M0)**: mã `<MÃPK>-<12 ký tự>` in trên phiếu/đơn thuốc (QR `<origin>/app#link_claim?c=`). `claim/start` -> OTP tới SĐT phòng khám lưu (trùng SĐT tài khoản thì bỏ OTP) -> `claim/finish` {claim_id, dob, otp}. 409 nếu hồ sơ đã liên kết người khác.
- **B (staff, M1 nếu đã đối chiếu giấy tờ)**: app `GET /link-codes/my` (mã 6 ký tự, 10 phút, một lần). Tiếp tân `POST /api/pa-link/patients/:id/request` {code | phone, id_checked} -> bệnh nhân duyệt ở `link-requests`. Lệch ngày sinh phải xác nhận (`confirm_mismatch`).
- **C (booking)**: `links.fromBooking` (DK gọi lúc check-in): so ngày sinh hồ sơ app với hồ sơ phòng khám.

## API nền tảng `/api/patient/`
`links` GET; `links/:id/revoke`; `links/claim/start|resend|finish`; `link-codes/my`; `link-requests` GET, `/:id/approve|reject`; `account/export` (cần OTP), `account/delete` (cần OTP, `confirm: 'XOA'`), `account/dsr`. `GET /me` thêm `pending_link_requests`.
Móc cho nhóm khác: `pctx.patient.dsrHooks.export.push((accountId) => ({ bảng: [dòng] }))`, `.delete.push((accountId) => {...})`.

## Dịch vụ `ctx.platform.services.patients.links`
`statusFor, requestByCode, requestByPhone, fromBooking, unlinkByClinic` (mục 6.1) + thêm `listRequests, recentLinks, cancelRequest` (cho trang nhân viên).

## API phòng khám `/api/pa-link/`
`GET patients/:id` (tiếp tân, quản lý, thu ngân), `POST patients/:id/claim-slip` ({regenerate}), `POST patients/:id/request` (tiếp tân, quản lý), `GET overview`, `GET requests`, `POST requests/:id/cancel`, `POST patients/:id/unlink` (quản lý, bắt buộc lý do). Kiểm tra phạm vi khu vực bằng `q.scope.has(branch_id, 'patients')`; hồ sơ gộp được giải về hồ sơ chính.
Dịch vụ `ctx.services.pa_link`: `claimInfo, claimAttempt, claimConsume, patientCard, noteLink, claimBlock`.

## Bảng
Nền tảng: `pa_link_codes, pa_link_requests, pa_claims, pa_dsr`. Phòng khám: `pa_claim_tokens` (thêm cột `code_enc` mã hóa để in lại cùng mã trong hạn).

## Tham số pháp lý
`patient_app_link.*`: xem `docs/legal-keys/wave3_lk.json`. Cài đặt phòng khám dùng `patientapp.claim_days`, `patientapp.claim_on_prescription`.