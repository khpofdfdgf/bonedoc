# Báo cáo nhóm CS: chia sẻ liên phòng khám (Đợt 3)

## 1. Đã làm
- **Nền tảng** `platform/modules/patient_share.js` (+ `patient_share/text.js`): bảng `pa_consents`, `pa_share_requests`, `pa_access_log` (chỉ thêm), `pa_share_notices`; route `sharing`, `share-requests`, `access-log`; dịch vụ `patients.share` (mục 6.5, thêm `requestsFor`); `meExtras.pending_share_requests`.
- **Phòng khám** `modules/pa_share.js` (+ `pa_share/{schema,service,routes}.js`, feature `patient_app`): dịch vụ `summary/fullRecord/logExternal/externalDrugs`, route `/api/pa-share/...`, bảng `pa_external_meds`, `pa_external_conditions`.
- **Cảnh báo tương tác**: `modules/clinical.js` chỉ sửa 2 chỗ gọi `computeWarnings` (check-rx, prescribe), bọc try/catch.
- **Giao diện**: app `screens/{sharing,share_requests,access_log}.jsx`, thẻ `cards/share_pending.jsx` (order 8), `cs/{parts.jsx,cs.css}`; nhân viên `pages/clinical-exam/ExternalSummary.jsx` (+ `.module.css`) và 2 dòng chèn vào `ExamWorkspace.jsx`.
- Quy tắc: mặc định tắt; mức 1 chỉ khi lượt khám mở (+24 giờ); mức 2 một lần 4 giờ; mức 3 cần `clinical.break_glass` + lý do; không bắc cầu; nguồn/bên xem tắt `share_enabled` thì không tham gia; nhật ký hai phía + thông báo gộp; văn bản đồng ý có phiên bản `0.1-nhap` (bản nháp).

## 2. Kiểm thử
- `node --test tests/pa-share.test.js`: 7 test đạt (kịch bản mục 5.5: chưa đồng ý, bật đồng ý + OTP, hạn 24 giờ, nhập + cảnh báo tương tác simvastatin/clarithromycin ở cả check-rx và prescribe, mức 2, mức 3, nhật ký hai phía, không bắc cầu, rút đồng ý, vai trò, cô lập tài khoản).
- Toàn bộ `tests\*.test.js`: 388/388 đạt (tại thời điểm chạy, gồm test của nhóm khác).
- Dựng giao diện vào `WEB_OUT` riêng: đạt.
- `scripts/ui-flows/pacs.js` (+ `pacs-seed.js`): 0 LỖI (1 ghi chú: 403 need_elevation có chủ ý khi bật chia sẻ, trước hộp OTP). Ảnh 390 px: `%KIROCREW_SCRATCH%\w3-CS\flow\shots\flow_pacs__*.png`.
- `ui-check --pages clin_exam --users bacsi_kv1 --require-react`: 0 LỖI.

## 3. Hợp đồng
Đã làm: mục 6.5 và dịch vụ phòng khám `pa_share`. Đã dùng: `pa_links` (kiểm thử và kịch bản chèn trực tiếp), `pctx.patient.*`. Chưa kiểm với nhóm LK thật: `account.jsx` cần liên kết tới `#sharing`.

## 4. Pháp lý cần duyệt
Xem `docs/legal-keys/wave3_cs.json`: văn bản đồng ý (bản nháp), 24 giờ, 4 giờ, lý do khẩn cấp, 36 tháng lịch sử. Căn cứ khẩn cấp không cần đồng ý cần đối chiếu điều khoản.

## 5. Đề xuất sửa phần chung
Không cần sửa `DEFAULTS` (dùng `patientapp.share_enabled` có sẵn). Nên thêm vào `config/legal-params.json` mục `patient_share` khi luật sư duyệt.

## 6. Còn lại / rủi ro
- `vaccines` luôn rỗng (chưa có sổ tiêm chủng).
- Nhận diện dữ liệu nhập bằng tiền tố `[Từ ` trong `patients.allergy`; sửa tay mất tiền tố thì có thể bị chia tiếp.
- Nhập vào bệnh án khi khẩn cấp gọi lại `emergency` (ghi thêm một dòng nhật ký khẩn cấp).
- Nhật ký phòng khám nguồn cho thao tác nhập (`import`) chỉ ghi ở nền tảng và phòng khám xem.
- Chưa kiểm hiển thị 390 px của màn hình nhân viên (chỉ máy tính).
