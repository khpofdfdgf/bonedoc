# Đợt 4 - Nhóm WP: cài app, thông báo đẩy, hộp thư đi khi mất mạng

Tài liệu kỹ thuật: `docs/modules/push.md`. Pháp lý: `docs/legal-keys/wave4_wp.json`.

## 1. Đã làm

- **Web Push không thư viện** `modules/push/webpush.js`: VAPID ES256, khóa suy ra HKDF từ khóa chủ (hoặc `PUSH_VAPID_PRIVATE`), mã hóa aes128gcm (khớp từng byte véc-tơ RFC 8291), gửi bằng `https.request`, chống SSRF (danh sách máy chủ đẩy), 404/410 xóa đăng ký, 5 lỗi liên tiếp thì tắt.
- **Phòng khám** `modules/push.js`: bảng `push_subs` (mã hóa), `push_marks`, `push_log`; route `/api/push/key|subscribe|unsubscribe|check|test`; `ctx.services.push = { toUsers, toRoles, publicKey }`; bộ quét nguồn `modules/push/sources/*.js` đúng hợp đồng mục 6.1 (nạp + kiểm hợp đồng ở `modules/push/loader.js`, gộp theo `quiet`, mốc cũ > 10 phút đặt lại, phạm vi chi nhánh bằng `ctx.scopeOf`).
  **Chưa có nguồn thật nào** trong `modules/push/sources/` khi tôi kết thúc (thư mục chưa có tệp); nguồn mẫu chỉ ở `tests/fixtures/push-source-sample.js`.
- **Bệnh nhân** `platform/modules/patient_push.js`: bảng `pa_push_subs` (mã hóa), `pa_push_queue`, route `/api/patient/push/*`, móc `notifyHooks` -> tin "Bạn có thông báo mới", giờ yên tĩnh 22:00-06:30 (giờ VN, đổi bằng `pa_config`), xóa tài khoản xóa đăng ký.
- **PWA /m/**: `web/public/m.webmanifest`, `m-sw.js` (không đệm `/api`, trang offline, push + notificationclick), `m-offline.html`, `m-icon-192/512/maskable-512.png` (`scripts/gen-staff-icons.js`), `<head>` của `web/staff.html`, `web/src/staff/pwa.js`.
- **Trình duyệt**: `web/src/lib/push.js` (thật, 2 realm), `web/src/lib/outbox.js` + `outbox-core.js` (IndexedDB, AES-GCM khóa không trích xuất được, giãn cách, chống trùng key, đúng người), `web/src/ui/OutboxBanner.jsx/.css`.
- **App bệnh nhân**: `web/src/patient/wp/PushToggle.jsx`, thẻ `cards/push_offer.jsx` (order 92), chèn `<PushToggle realm="patient" />` vào `screens/account.jsx`, `public/app-sw.js` thêm `push` + `notificationclick` (`VERSION` = `bonedoc-app-v2`).
- Màn hình Tôi (`me.jsx`) dùng đúng hợp đồng, không phải sửa.

## 2. Kiểm thử

| Lệnh | Kết quả |
|---|---|
| `node --test --no-warnings tests/wp-webpush.test.js` | 6/6 (véc-tơ RFC 8291, JWT VAPID kiểm chữ ký, SSRF, máy chủ đẩy giả giải mã được tin) |
| `... tests/wp-push.test.js` | 6/6 (đăng ký/chuyển chủ/hủy, cột mã hóa, audit, tin trung tính, toUsers/toRoles + chi nhánh, 410 và 5 lỗi, nguồn mẫu: đúng người/chi nhánh/gộp/mốc cũ, nguồn lỗi, nạp thư mục) |
| `... tests/wp-patient-push.test.js` | 4/4 (đăng ký, notifyHooks -> tin trung tính, giờ yên tĩnh + gộp, 410, xóa tài khoản) |
| `... tests/wp-outbox.test.js` | 6/6 (phân loại lỗi, giãn cách, chống trùng, đúng người, hết hạn) |
| Toàn bộ `tests/*.test.js` | 656 test, 654 đạt, 2 lỗi **không thuộc WP** (xem mục 6) |
| Kịch bản `scripts/ui-flows/mwp.js` (390 px) | 9 bước, 0 lỗi, 0 lỗi console; 2 cảnh báo 4xx cố ý |

Lệnh kịch bản: `$env:WEB_STAFF_SCREENS='me'; node --no-warnings scripts/ui-check.js --build --entries staff,index --users none --flow scripts/ui-flows/mwp.js --out "$env:KIROCREW_SCRATCH\w4-WP\flow"` (chạy bằng `Start-Process`).
Ảnh: `C:\Users\ADMIN\.kiro\crew\scratch\be4469be\w4-WP\flow\shots\` (`flow_mwp__toi.png`, `mat-mang.png`, `khong-gui-duoc.png`, `toi-cuoi.png`).
Kịch bản kiểm: manifest + biểu tượng + head; service worker `/m-sw.js` phạm vi `/m/` đang chạy và Cache Storage không có `/api`; mất mạng bằng DevTools -> `send` xếp hàng, dải báo "Đang mất mạng / Còn 1 việc chờ gửi", chống trùng key; thân yêu cầu nhị phân, khóa `extractable = false`; có mạng lại -> tự gửi, máy chủ nhận bản mới nhất; 4xx không xếp hàng; việc bị từ chối -> "không gửi được" -> Bỏ có hỏi lại; việc của người khác không hiện, không gửi, gửi khi trả đúng chủ.

## 3. Hợp đồng với nhóm khác

- **Đã làm:** `ctx.services.push` (`toUsers`, `toRoles`), bộ quét nguồn mục 6.1, `outbox.send/bind/useOutbox/flush`, `OutboxBanner`, `push.js` 4.5, `pwa.js` 4.4.
- **Nhóm app cần làm:** `modules/push/sources/<nhóm>.js` (TT, BS, DD, KTV, DS, QL). `loader.js` bỏ nguồn sai hợp đồng và log một lần; `tests/wp-push.test.js` có một ca khẳng định thư mục thật không có nguồn sai hợp đồng, ca đó sẽ đỏ nếu một nhóm giao tệp nguồn sai.
- **Còn thiếu:** chưa có nhóm nào dùng `outbox.send` khi tôi kết thúc (DD, KTV, BS sẽ dùng).

## 4. Pháp lý cần duyệt (chưa đối chiếu văn bản gốc)

Chi tiết `docs/legal-keys/wave4_wp.json`: chuyển endpoint + bản mã ra dịch vụ đẩy nước ngoài (FCM, Mozilla, Apple, Microsoft) có phải chuyển dữ liệu cá nhân ra nước ngoài không; khung giờ yên tĩnh; tin khẩn ngoài giờ làm việc (Bộ luật Lao động 2019) và công tắc tắt thông báo ngoài giờ cho nhân viên; thời hạn tối đa lưu việc chờ gửi (mã hóa) trên thiết bị cá nhân (24 giờ hiện tại).

## 5. Đề xuất sửa phần chung

1. `core/app.js`: module `push` không có `featureExempt`/`DPA_FREE`. Khi phòng khám chưa chấp nhận Thỏa thuận xử lý dữ liệu, mọi POST của module `push` (đăng ký/hủy thông báo) trả 403 `need_dpa`. Đề xuất thêm `push` vào `DPA_FREE` (thông báo đẩy không chứa dữ liệu cá nhân). Ảnh hưởng thấp, chưa sửa.
2. `web/src/staff/Shell.jsx` / `shell/App.jsx`: khi đăng xuất, đăng ký đẩy của thiết bị vẫn còn (thiết bị tiếp tục nhận tin trung tính "có việc cần xem" của người đã đăng xuất). Đề xuất gọi `disablePush('staff')` trong `logout` của Shell nếu máy dùng chung, hoặc hỏi người dùng. Chưa làm.
3. `core/platform.js` `STATIC_ALIAS`: không cần sửa; `/m-sw.js`, `/m.webmanifest` được phục vụ như tệp tĩnh trong `web/dist`. Nhưng `server.js` chế độ một phòng khám không có `/m/` (chỉ nền tảng): PWA nhân viên chỉ chạy ở chế độ nhiều phòng khám.
4. `scripts/test-all.js`: nếu chạy `mwp.js` tự động, cần `WEB_STAFF_SCREENS` hoặc bản dựng đủ màn hình; không dùng seed.

## 6. Việc còn lại và rủi ro

- **Lỗi của nhóm khác (không sửa):** `tests/crm.test.js:159` ("crm: tin tiếp thị chỉ cho khách đồng ý...": mong 1, nhận 0) và `tests/pa-booking.test.js:258` ("DK: số thứ tự trực tiếp...": `start_at: định dạng YYYY-MM-DDTHH:mm`, có thể phụ thuộc giờ chạy 21:xx). Không liên quan tệp WP; chưa kiểm tra nguyên nhân.
- **Cần thử trên máy thật:** đăng ký push thật với FCM/Mozilla/Apple (headless Chrome không có dịch vụ đẩy; phần gửi chỉ kiểm bằng máy chủ đẩy giả 127.0.0.1); `notificationclick` mở đúng màn hình; iPhone (chỉ nhận push khi đã cài vào màn hình chính, iOS 16.4 trở lên); `beforeinstallprompt` trên Android; `navigator.locks` và IndexedDB ở chế độ riêng tư.
- Đặt `PUSH_SUBJECT` (email thật) khi chạy thật; đổi khóa chủ làm mất mọi đăng ký đẩy.
- Chưa làm: huy hiệu app (`setAppBadge`, tùy chọn), công tắc giờ yên tĩnh cho nhân viên, `pushsubscriptionchange` trong service worker (app tự đồng bộ lại khi người dùng mở màn hình Tôi/Tài khoản, `pushState` trả `off` nếu máy chủ không nhận ra).
- 500 từ máy chủ khi gửi lại được coi là lỗi tạm (thử lại có giãn cách, tối đa 24 giờ); khi `send()` gặp 500 thì ném lỗi, không xếp hàng.
