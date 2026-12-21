# Module pa_share: chia sẻ tóm tắt sức khỏe giữa các phòng khám

Gồm hai phần: mô-đun nền tảng `platform/modules/patient_share.js` (đồng ý, yêu cầu, nhật ký, đọc dữ liệu từ phòng khám nguồn) và module phòng khám `modules/pa_share.js` (feature `patient_app`; vai nguồn và vai bên xem).

## Nguyên tắc
- Mặc định TẮT. Mức 1 (tóm tắt) chỉ khi bệnh nhân đã bật đồng ý `summary_auto` VÀ lượt khám ở phòng khám xem còn mở (đang chờ/đang khám trong ngày; xong chưa quá 24 giờ).
- Mức 2: bác sĩ xin, bệnh nhân duyệt (OTP xác nhận lại), hiệu lực 4 giờ kể từ lúc duyệt, chỉ người đã xin xem được.
- Mức 3 (khẩn cấp): quyền `clinical.break_glass`, lý do ≥ 10 ký tự, chỉ khi đã liên kết và lượt khám mở; không cần đồng ý; báo bệnh nhân mỗi lần.
- Không bắc cầu: dòng `[Từ <PK> ngày ...]` trong `patients.allergy`, `pa_external_meds`, `pa_external_conditions` không bao giờ nằm trong tóm tắt/hồ sơ chia tiếp.
- Phòng khám tắt `patientapp.share_enabled` (hoặc `patientapp.enabled`) không làm nguồn, không làm bên xem.
- Mỗi lần xem: `pa_access_log` (nền tảng) + `audit_log` phòng khám nguồn (`external_view`, không chứa nội dung sức khỏe) + `audit_log` phòng khám xem + thông báo cho bệnh nhân (gộp mỗi lượt khám/mức một thông báo; khẩn cấp báo mọi lần). Tóm tắt tải lặp trong 10 phút chỉ ghi một dòng nhật ký.
- Bật/đổi đồng ý và duyệt yêu cầu cần `requireElevated`; rút đồng ý và từ chối không cần.

## Bảng
Nền tảng (`platform.db`): `pa_consents`, `pa_share_requests` (lý do mã hóa), `pa_access_log` (chỉ thêm, trigger chặn sửa/xóa), `pa_share_notices` (gộp thông báo).
Phòng khám: `pa_external_meds`, `pa_external_conditions` (cột tên/hoạt chất/liều mã hóa bằng `encField`).

## Route bệnh nhân (`/api/patient/`)
`GET|PUT sharing` (PUT `enabled:false` = rút), `GET share-requests`, `POST share-requests/:id/approve|deny`, `GET access-log`. `GET /me` thêm `pending_share_requests`.

## Route phòng khám (`/api/pa-share/`)
| Route | Vai trò |
|---|---|
| `GET visits/:visitId/external` | doctor, nurse |
| `POST visits/:visitId/request` {scope summary\|full, reason} | doctor, nurse |
| `GET requests/:id`, `GET requests/:id/record` | doctor, nurse (record: chỉ người xin) |
| `POST visits/:visitId/emergency` {reason} | `perm:clinical.break_glass` |
| `POST visits/:visitId/import` {items:[{source,key}], emergency?} | doctor |
| `GET patients/:id/external-meds`, `POST .../external-meds/:medId/stop` | doctor, nurse / doctor |
Quyền xem lượt khám: bác sĩ của lượt khám, hoặc bác sĩ/điều dưỡng cùng chi nhánh khi lượt khám đang chờ/khám.

## Dịch vụ
`ctx.platform.services.patients.share`: `summaryFor, requestAccess, requestStatus, requestsFor, fullRecord, emergency, logImport` (hợp đồng mục 6.5; `emergency` trả `consent:false, emergency:true, basis:'emergency'`).
`ctx.services.pa_share`: `summary, fullRecord, logExternal, externalDrugs, enabled`.
Cảnh báo tương tác: `modules/clinical.js` (check-rx và prescribe) thêm `externalDrugs(patient.id)` vào `existingDrugs` (id âm, bọc try/catch).

## Giới hạn đã biết
- Chưa có sổ tiêm chủng nên mục `vaccines` luôn rỗng.
- Dòng dị ứng nhập từ ngoài nhận diện bằng tiền tố `[Từ `; nếu bác sĩ sửa tay làm mất tiền tố thì dòng đó coi như dữ liệu gốc.
- Nhập vào bệnh án chỉ có dị ứng, thuốc, bệnh mạn; tiền sử chỉ xem.
- Văn bản đồng ý là BẢN NHÁP (`0.1-nhap`), cần luật sư duyệt.
