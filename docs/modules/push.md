# Thông báo đẩy (module `push`, `patient_push`), cài app nhân viên, hộp thư đi

Đợt 4, nhóm WP. Không thư viện ngoài: Web Push tự viết bằng `node:crypto` + `node:https`.

## Thành phần

| Phần | Tệp |
|---|---|
| Web Push thuần (VAPID, mã hóa, gửi, chống SSRF) | `modules/push/webpush.js` |
| Nạp nguồn tin của các nhóm app | `modules/push/loader.js`, `modules/push/sources/*.js` |
| Module phòng khám (nhân viên) | `modules/push.js` (`name: 'push'`, không menu) |
| Nền tảng (bệnh nhân) | `platform/modules/patient_push.js` |
| Trình duyệt | `web/src/lib/push.js`, `web/src/staff/pwa.js`, `web/public/m-sw.js`, `web/public/app-sw.js` |
| Hộp thư đi | `web/src/lib/outbox.js` (IndexedDB), `outbox-core.js` (logic thuần), `web/src/ui/OutboxBanner.jsx` |

## Web Push (`webpush.js`)

- **VAPID (RFC 8292):** JWT ES256 (`crypto.sign`, `dsaEncoding: 'ieee-p1363'`), `aud` = origin của endpoint, `exp` ≤ 12 giờ, `sub` = `PUSH_SUBJECT`.
  Khóa: `PUSH_VAPID_PRIVATE` nếu có, không thì suy ra HKDF-SHA256 từ khóa chủ (`core/crypto.defaultKey()`), một cặp cho cả máy chủ (mọi phòng khám + app bệnh nhân), không lưu đĩa.
- **Mã hóa (RFC 8291 + 8188):** aes128gcm, một bản ghi, kiểm bằng véc-tơ RFC 8291 mục 5 (từng byte). Ví dụ RFC ghi `Content-Length: 145`, độ dài đúng là 144 byte (86 + 41 + 1 + 16).
- **Gửi:** POST, `TTL`, `Urgency` (high khi tin khẩn), `Topic` (gộp tin cùng loại). 201/202 ổn; 404/410 xóa đăng ký; lỗi khác đếm `fail_count`, 5 lần liên tiếp thì xóa (tắt).
- **Chống SSRF:** chỉ `https:` cổng 443 tới `fcm.googleapis.com`, `*.push.services.mozilla.com`, `web.push.apple.com`, `*.notify.windows.com`; không user:pass, không IP, không `localhost`.
  Khi chưa chạy thật (`NODE_ENV != production` và không có `HTTPS`) thêm `http://127.0.0.1:<cổng>` cho máy chủ đẩy giả trong kiểm thử.

## Tin TRUNG TÍNH

Payload `{ title, body, url, tag }`. Nhân viên: tiêu đề ≤ 40, nội dung ≤ 100 ký tự do nguồn tin viết (không dữ liệu người bệnh). Bệnh nhân: luôn "Bạn có thông báo mới" / "Mở app để xem." (không tên phòng khám, không chuyên khoa).
`url` chỉ nhận `#...` ký tự an toàn, ghép sau `/m/` hoặc `/app`; service worker kiểm lại (cùng nguồn, trong phạm vi) trước khi mở.

## Nhân viên (`modules/push.js`)

Bảng: `push_subs` (endpoint, p256dh, auth mã hóa bằng `ctx.crypto`; `endpoint_hash` = HMAC để tìm/duy nhất), `push_marks` (mốc quét theo nguồn), `push_log` (kind, user_id, at, status; không nội dung).

Route (mọi nhân viên, không phải đối tác): `GET /api/push/key`, `POST /api/push/subscribe|unsubscribe|check|test`.
Đăng ký lại một thiết bị bằng người khác thì chuyển chủ (ghi `push_transfer`); hủy chỉ xóa thiết bị của chính mình; tối đa 10 thiết bị mỗi người; gửi thử cách nhau ≥ 5 giây.
Audit: `push_subscribe`, `push_transfer`, `push_unsubscribe` (không ghi endpoint).

Dịch vụ `ctx.services.push`: `toUsers(userIds, msg)`, `toRoles(roles, msg, { branchId, area = 'patients', except })`, `publicKey()`; `msg = { kind, title, body, ref, urgent }`. Chỉ tài khoản đang hoạt động, chưa hết hạn, không phải đối tác.
`_tick(ms)` và `_useSources(list)` chỉ dành cho kiểm thử.

### Bộ quét nguồn tin (hợp đồng mục 6.1 của brief)

Mỗi phòng khám một bộ quét (`setInterval` 15 giây, `unref`). Nguồn nạp từ `modules/push/sources/*.js` (xem `loader.js`: kiểm `key`, `tables`, `start/scan/body`, `every` tối thiểu 15 giây; nguồn sai hợp đồng bị bỏ và ghi log một lần).
- Chưa ai bật đẩy: không quét. Bảng của nguồn chưa có: bỏ qua nguồn. Nguồn ném lỗi: log một lần (tên nguồn + loại lỗi, không dữ liệu), nguồn khác vẫn chạy. CSDL đã đóng: bỏ qua êm.
- Mốc (`push_marks`) cũ hơn 10 phút (máy chủ nghỉ, hoặc không ai bật đẩy): đặt lại bằng `start(db)`, không đẩy việc cũ.
- Người nhận: `users` (id) và/hoặc `roles` (+ `branch_id` kiểm bằng `ctx.scopeOf(user).has(branch_id, area)`, `area` mặc định `patients`), trừ `except`; chỉ người có đăng ký đẩy.
- Gộp: mỗi người tối đa 1 tin mỗi `kind` trong `quiet` giây. Việc đến trong thời gian đó cộng dồn, gửi một tin `body(n)` khi hết `quiet` (cùng `tag` = `kind` nên thay tin trước).
- Độ phân giải thời gian thực tế của `quiet` là 15 giây (chu kỳ quét).

## Bệnh nhân (`patient_push.js`)

Bảng `pa_push_subs` (mã hóa bằng `pctx.PC`), `pa_push_queue` (tin hoãn, một dòng mỗi tài khoản).
Route (role `patient`): `GET /api/patient/push/key`, `POST /api/patient/push/subscribe|unsubscribe|check|test`.
Móc `pctx.patient.notifyHooks`: mỗi thông báo trong app -> một tin đẩy trung tính tới các thiết bị của tài khoản. Giờ yên tĩnh mặc định 22:00-06:30 giờ Việt Nam (UTC+7), đổi bằng `pa_config.push_quiet_start`/`push_quiet_end` (`HH:MM`): trong giờ đó tin được hoãn, gộp (đếm), gửi lúc hết giờ (quét mỗi phút). Mọi loại thông báo đều hoãn, kể cả `security`.
Xóa tài khoản (`dsrHooks.delete`) xóa đăng ký và tin chờ. `services.patients.push.flush(ms)` / `_setClock` chỉ cho kiểm thử.

## PWA nhân viên

`/m.webmanifest` (`id`, `scope`, `start_url` = `/m/`, màu `#1f4e8c` khác app bệnh nhân), biểu tượng `m-icon-*.png` (`node scripts/gen-staff-icons.js`), `m-offline.html`.
`m-sw.js` phạm vi `/m/`: không bao giờ lưu đệm `/api/*`; điều hướng mạng trước, mất mạng trả `m-offline.html`; `/assets/*-<băm>.*` lưu đệm; xử lý `push` và `notificationclick` (focus cửa sổ `/m/` đang mở và chuyển tới `url`, hoặc mở mới).
Đăng ký chỉ khi chạy ở `/m/` của bản dựng (không ở vite dev).

## Hộp thư đi (`outbox.js`)

- IndexedDB `bonedoc-outbox` (`items`, `keys`). Thân yêu cầu mã hóa AES-GCM 256 bằng khóa WebCrypto **không trích xuất được** (`extractable: false`) lưu trong chính IndexedDB. Không dùng localStorage/Cache Storage. URL và nhãn lưu rõ (nhãn không chứa dữ liệu lâm sàng).
- `send()`: có mạng thì gửi như `api()`; lỗi mạng, `navigator.onLine === false`, 502/503/504 thì xếp hàng; 4xx (và 500) ném `ApiError`.
- Gửi lại: khi `online`, khi mở app (`bind`), khi tab hiện lại, mỗi 30 giây (giãn cách 30 s, 60 s, 120 s... tối đa 10 phút), nút "Gửi lại" (bỏ giãn cách). Một tab gửi một lúc (`navigator.locks`).
- Trước mỗi lượt gửi hỏi `/api/me` và so `user.id` với người đã xếp hàng; khác người hoặc 401 thì dừng ("Đăng nhập lại để gửi"). 409 coi như đã có; 4xx khác vào "không gửi được" kèm lỗi của máy chủ; quá 24 giờ vào "Quá hạn".
- `OutboxBanner`: "Đang mất mạng", "Còn N việc chờ gửi" + Gửi lại, "N việc không gửi được" -> bảng trượt (lý do, Bỏ có hỏi lại).
- Kiểm thử giao diện: `localStorage['wp.debug'] = '1'` bật `window.__outbox` (`send`, `flush`, `bind`), cùng quyền với mã của trang.

## Kiểm thử

`tests/wp-webpush.test.js`, `wp-push.test.js`, `wp-patient-push.test.js`, `wp-outbox.test.js`; nguồn mẫu `tests/fixtures/push-source-sample.js`; giao diện `scripts/ui-flows/mwp.js`.
