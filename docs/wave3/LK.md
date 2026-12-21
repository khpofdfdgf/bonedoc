# Báo cáo nhóm LK (Liên kết hồ sơ & tài khoản), Đợt 3

## 1. Đã làm
- Nền tảng `platform/modules/patient_link.js`: bảng `pa_link_codes, pa_link_requests, pa_claims, pa_dsr`; dịch vụ `patients.links` (mục 6.1 + `listRequests, recentLinks, cancelRequest`); route `links`, `links/claim/start|resend|finish`, `link-codes/my`, `link-requests`, `account/export|delete|dsr`; `meExtras.pending_link_requests`; móc `pctx.patient.dsrHooks`.
- Phòng khám `modules/pa_link.js` (feature `patient_app`, menu `pa_links`): `pa_claim_tokens`, route `/api/pa-link/*`, dịch vụ `ctx.services.pa_link` gồm `claimBlock` (khối QR trên đơn thuốc đã được `modules/clinical.js` gọi sẵn).
- Giao diện nhân viên: `pages/pa_links.jsx`, `pages/reception/AppLinkPanel.jsx` (chèn 3 dòng vào `pages/patients.jsx`).
- App: màn hình account, profiles, profile_edit, links, link_claim, my_code, link_requests, notifications, security, privacy, terms; thẻ `notices` (order 10); `lk/{QrCam.jsx,util.js,lk.css}`.
- Ba cách A/B/C; hủy liên kết bởi bệnh nhân (không OTP) và quản lý (lý do); xuất/xóa dữ liệu (cần OTP).

## 2. Kiểm thử
- `node --test --no-warnings tests/pa-link.test.js`: 9/9 đạt (ba cách; sai ngày sinh, sai OTP, OTP/mã hết hạn, mã đã dùng, hủy sau 5 lần, hồ sơ đã liên kết người khác, cô lập PKA/PKB, quyền vai trò, phạm vi khu vực, chống dò mã "Mã của tôi", xuất/xóa dữ liệu, claimBlock).
- Toàn bộ `tests\*.test.js`: 388/388 đạt (không có lỗi của nhóm khác lúc chạy).
- Dựng giao diện vào `WEB_OUT` riêng đạt. Kịch bản `palk.js` (390 px): 11 bước, 0 LỖI (`$env:KIROCREW_SCRATCH\w3-LK\flow\report.json`, ảnh trong `flow\shots`); các dòng "chú ý" là 4xx cố ý (sai ngày sinh, 403 đòi OTP). Kịch bản chờ 62 giây giữa hai lần đăng nhập cùng số (giới hạn gửi lại OTP).
- `ui-check --pages pa_links,patients` với tieptan_kv1, quanly_kv1: 4 trang, 0 lỗi (`...\w3-LK\pages\report.json`).

## 3. Hợp đồng
- Đã làm: 6.1 đủ năm hàm; `claimBlock`. DK còn phải gọi `links.fromBooking` trong `onCheckin` (đã thử bằng dữ liệu tự tạo).
- Dùng: `pctx.patient.*` (otp, notify, callTenant, links), `reception.public_url`, `modules/pa/common.js` (không sửa).
- Thêm cho nhóm khác: `pctx.patient.dsrHooks.export/delete` để nhóm CS/DK/TH đưa bảng của mình vào bản xuất và xóa. Hiện chưa nhóm nào dùng.
- Màn hình `account` chỉ hiện mục `sharing`, `share_requests`, `access_log` khi màn hình đó có trong bản dựng.

## 4. Pháp lý cần duyệt
Xem `docs/legal-keys/wave3_lk.json` (mục `patient_app_link`, mốc luật chưa đối chiếu văn bản gốc): mức M0 có đủ không, thời hạn giữ nhật ký sau khi xóa tài khoản, quyền xuất/xóa dữ liệu.

## 5. Đề xuất sửa phần chung
- `scripts/ui-flows/_lib/patient.js`: `login` nên tự tải lại trang sau khi đăng xuất (hiện đăng nhập lần hai trong cùng trang không thấy màn hình đăng nhập); kịch bản palk tự xử lý bằng `patientLogin`.
- Đăng nhập nhân viên trong kịch bản xóa cookie `pt` của bệnh nhân, nên phải OTP lại và chờ 60 giây nếu cùng số.

## 6. Còn lại / rủi ro
- OTP cách A đi qua nhà cung cấp mô phỏng; khi chạy thật phụ thuộc SMS/Zalo thật.
- Giới hạn dò "Mã của tôi" tính theo phòng khám (10 lần sai / 10 phút), không theo từng nhân viên.
- Quét QR bằng camera dùng `BarcodeDetector` (Chrome/Android); trình duyệt khác dùng ô gõ tay. Chưa thử camera thật.
- Xóa tài khoản chỉ xóa dữ liệu bảng LK + lõi; bảng của nhóm khác cần đăng ký qua `dsrHooks.delete`.
- In phiếu (cửa sổ in) kiểm tra qua HTML chặn được, chưa in thật.