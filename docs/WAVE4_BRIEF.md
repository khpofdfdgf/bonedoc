# ĐỢT 4 — App nhân viên trên điện thoại theo vai trò (/m), cài app, thông báo đẩy, làm việc khi mất mạng, quét mã

Ngày: 21/12/2026. Chủ dự án đã duyệt đề xuất cuối Đợt 3 ("continue"): **app cho KTV, điều dưỡng, dược sĩ...** và các vai trò khác
trên điện thoại (kế hoạch `docs/KE_HOACH_APP_BENH_NHAN.md`, phần app theo vai trò). 8 nhóm chạy SONG SONG trên cùng thư mục `U:\baichientruong`.

Đọc kỹ mục 0-4 (chung) rồi mục 5 của nhóm mình. Hợp đồng giữa các nhóm ở mục 6. Tệp cấm sửa ở mục 7.

---

## 0. Môi trường và lệnh

- Dự án: `U:\baichientruong`. Node 24, Windows, PowerShell 5.1. Máy chủ KHÔNG dùng thư viện ngoài (`node:sqlite`, `node:test`, `node:crypto`, `node:https`).
  Chỉ `web/` dùng React 19 + Vite 8. **Không thêm gói npm nào** (kể cả thư viện QR, web-push, idb).
- Đọc trước: `README.md`, `docs/REACT_BRIEF.md` (quy ước trang React), `docs/WAVE2_BRIEF.md` (hợp đồng module, phạm vi khu vực),
  `docs/WAVE3_BRIEF.md` (app bệnh nhân, bộ giao diện điện thoại), `docs/phap-ly.md`. Mã nguồn module bạn dùng (mục 5) là nguồn sự thật về API:
  đọc route, vai trò, thân yêu cầu trong `modules/<module>.js` + thư mục con trước khi gọi.
- Lệnh (chạy từ `U:\baichientruong`, luôn đặt `cwd`):
  - Một tệp kiểm thử: `node --test --no-warnings tests/<tệp>.test.js`
  - Toàn bộ: `$f = Get-ChildItem tests\*.test.js | % FullName; node --test --no-warnings @f` (khoảng 4-5 phút; hiện 392/392 đạt)
  - Kịch bản giao diện app nhân viên (Chrome không màn hình, máy chủ tạm, dữ liệu mẫu riêng, 390 px do kịch bản tự đặt):
    `$env:WEB_STAFF_SCREENS='me,<khóa màn hình của nhóm>'; Start-Process node -ArgumentList '--no-warnings','scripts/ui-check.js','--build','--entries','staff,index','--users','none','--seed','scripts/ui-flows/m<nhóm>-seed.js','--flow','scripts/ui-flows/m<nhóm>.js','--out',"$env:KIROCREW_SCRATCH\w4-<NHÓM>\flow" -WorkingDirectory U:\baichientruong -RedirectStandardOutput "$env:KIROCREW_SCRATCH\w4-<NHÓM>\flow.log" -RedirectStandardError "$env:KIROCREW_SCRATCH\w4-<NHÓM>\flow.err" -PassThru -Wait -NoNewWindow`
    rồi đọc `flow.log` bằng `Get-Content -Encoding utf8`. `WEB_STAFF_SCREENS` chỉ đưa màn hình của nhóm vào bản dựng (màn hình đang viết dở của
    nhóm khác không làm hỏng bản dựng của bạn); bỏ `--seed` nếu không có seed. Ảnh chụp: `<out>\shots`.
  - Thêm `--camera <tệp.y4m>` (hoặc seed trả `{ camera }`) để Chrome có camera giả (xem 4.8).
- PowerShell: `& node ... 2>&1` hỏng khi có stderr: dùng `Start-Process` như trên. Không có `&&`/`||`. `npm` -> `npm.cmd`. Git: `git.exe`.
  `node -e` với `require` tương đối từ thư mục tạm lỗi: dùng đường dẫn tuyệt đối. Tệp tạm: `$env:KIROCREW_SCRATCH\w4-<NHÓM>\`.
- **Không** chạy `scripts/test-all.js`, không khởi động máy chủ cổng 3000, không đụng `data/`, không `git commit/stash/checkout/reset`
  (điều phối viên tự commit cuối đợt). Git chỉ đọc (`git.exe status`, `git.exe diff`) thì được.
- Các nhóm khác đang sửa cùng cây thư mục: chỉ sửa tệp của nhóm mình (mục 5, mục 7). Không xóa/viết lại tệp của nhóm khác.
  Kiểm thử của nhóm khác lỗi thì ghi vào báo cáo, không sửa hộ. Viết mỗi tệp một lần cho trọn (tệp nửa chừng làm hỏng bản dựng của nhóm khác).

## 1. Mục tiêu đợt 4

| Mã nhóm | Phạm vi |
|---|---|
| **WP** Cài app, đẩy tin, mất mạng | PWA của app nhân viên (phạm vi `/m/`), Web Push không thư viện (VAPID ES256 + mã hóa aes128gcm RFC 8291) cho cả nhân viên và bệnh nhân, bộ quét nguồn tin đẩy, hộp thư đi khi mất mạng (IndexedDB, mã hóa), dải báo mất mạng |
| **QR** Quét mã | Máy quét camera dùng chung (`Scanner`): BarcodeDetector khi có, bộ giải mã QR viết bằng JS (iPhone, Chrome Windows không có BarcodeDetector), mã vạch một chiều EAN-13/Code 128, màn hình "Kiểm tra camera" |
| **TT** App Tiếp tân | Check-in bằng quét mã (lịch hẹn, mã bệnh nhân, CCCD), đăng ký nhanh khách vãng lai, hàng chờ (gọi số), lịch hẹn hôm nay (xác nhận lịch đặt online/app/Zalo), liên kết app bệnh nhân bằng "Mã của tôi" |
| **BS** App Bác sĩ | Hàng chờ của tôi, xem nhanh lượt khám/hồ sơ, mời vào khám, kết quả nguy kịch (xác nhận đã biết), kết quả mới, xem ảnh CĐHA, tái khám của tôi |
| **DD** App Điều dưỡng | Bệnh nhân chờ đo sinh hiệu, nhập sinh hiệu (bàn phím số, cảnh báo giá trị bất thường), dị ứng, thủ thuật được giao; lưu khi mất mạng |
| **KTV** App Kỹ thuật viên | Danh sách việc xét nghiệm theo bước (lấy mẫu, làm, nhập kết quả, duyệt), quét mã mẫu, giá trị nguy kịch, đã trả; danh sách chụp chiếu (MWL) |
| **DS** App Dược sĩ | Đơn chờ phát, phát thuốc (FEFO, thuốc kiểm soát 2 người), kiểm thuốc bằng quét mã vạch hộp thuốc (GS1), gán mã vạch cho thuốc, đóng gói đơn giao |
| **QL** App Quản lý/chủ | Hôm nay (bệnh nhân, doanh thu, chờ khám, lịch hẹn), mọi việc chờ duyệt gom một chỗ (nghỉ phép, tăng ca, ứng lương, điều chỉnh kho, đơn mua...), cảnh báo (kết quả nguy kịch chưa ai xác nhận, tồn kho, chứng chỉ hết hạn...) |

Không làm đợt này: app gốc (Capacitor), ký số trên điện thoại, kê đơn/kết thúc khám đầy đủ trên điện thoại (bác sĩ mở bản đầy đủ),
chấm công bằng điện thoại, chat nội bộ, máy in nhãn qua Bluetooth.

## 2. Nguyên tắc bắt buộc

1. **Bảo mật dữ liệu sức khỏe.** App điện thoại dùng ĐÚNG API, vai trò và phạm vi khu vực như bản máy tính; không mở rộng quyền.
   Route mới: khai báo vai trò, kiểm tra phạm vi chi nhánh (`q.scope.has(branch_id, '<area>')` như module gốc), ghi `q.audit(...)` khi ghi dữ liệu,
   chỉ trả trường cần cho màn hình. Không ghi dữ liệu sức khỏe vào log (`console.log`), localStorage, sessionStorage, Cache Storage.
2. **Tin đẩy trung tính.** Tin hiện trên màn hình khóa KHÔNG có tên/mã/tuổi bệnh nhân, chẩn đoán, tên xét nghiệm/thuốc, kết quả.
   Chỉ "Có kết quả cần xem ngay", "Có 3 đơn chờ phát", "Có việc chờ duyệt". Bấm vào tin mở app (phải đăng nhập) rồi mới thấy chi tiết.
   App bệnh nhân: chỉ "Bạn có thông báo mới" (không cả tên phòng khám: tên chuyên khoa cũng là dữ liệu sức khỏe).
3. **Nhận diện người bệnh bằng 2 yếu tố** trước mọi thao tác lâm sàng trên điện thoại (đo sinh hiệu, lấy mẫu, nhập kết quả, phát thuốc):
   màn hình chi tiết luôn hiện họ tên + năm sinh/tuổi + mã bệnh nhân (hoặc số thứ tự) ở đầu, cỡ chữ lớn.
4. **Mất mạng.** Chỉ thao tác gửi lại an toàn (ghi đè cùng giá trị, hoặc máy chủ từ chối bản trùng) mới được xếp hàng (`outbox.send`, mục 4.6):
   sinh hiệu, nhập kết quả nháp, xác nhận đã biết cảnh báo. KHÔNG xếp hàng: check-in, cấp số, phát thuốc, lấy mẫu (sinh mã mẫu), duyệt kết quả, duyệt đơn từ.
   Những thao tác đó báo "Cần có mạng" khi mất mạng.
5. **Camera.** Khung hình chỉ xử lý trên máy, không gửi ảnh lên máy chủ, không lưu. Tắt camera khi rời màn hình, khi ẩn tab, sau khi đọc được mã (`once`).
   Luôn có ô gõ tay (camera bị chặn, máy không có camera).
6. **Giao diện tiếng Việt**, 390 px, nút cao ≥ 44 px, có trạng thái đang tải / trống / lỗi (`Load`), không lỗi console, hỏi lại trước thao tác khó hoàn tác (`ask`).
   Danh sách việc tự làm mới 20-30 giây khi màn hình đang hiện (`useInterval` + `document.visibilityState === 'visible'`). Việc phức tạp: nút "Mở bản đầy đủ" (`href="/#<khóa trang>"`).
7. **Pháp lý.** Tham số pháp lý mới: KHÔNG sửa `config/legal-params.json`; đọc bằng `q.legal.<mục>?.<khóa> ?? mặc_định`; ghi khóa + nguồn + "cần luật sư/pháp chế duyệt"
   vào `docs/legal-keys/wave4_<nhóm>.json`. Mốc luật lấy từ báo chí ghi rõ "chưa đối chiếu văn bản gốc".
8. Lỗi trả bằng `q.fail(status, 'thông báo tiếng Việt', { field })`. Không dùng module-level state gắn với `db` (một tiến trình nhiều phòng khám; tệp nguồn tin đẩy cũng vậy).

## 3. Kiến trúc

```
Điện thoại nhân viên: /m/ (staff.html, cookie sid=MÃ.token như bản máy tính)        Điện thoại bệnh nhân: /app (cookie pt)
  web/src/staff/Shell.jsx: thanh app theo vai trò + tab dưới + màn hình screens/<khóa>.jsx      web/src/patient/...
  service worker /m-sw.js (phạm vi /m/)  ── push ──┐                                     service worker /app-sw.js (phạm vi /app)
  IndexedDB: hộp thư đi (outbox, mã hóa)           │ FCM / Mozilla / Apple Web Push              ▲
        │ /api/<module>/* (API sẵn có) + /api/m/<nhóm>/* (mới, không menu) + /api/push/*         │ /api/patient/push/*
        ▼                                          │                                            │
core/app.js (mỗi phòng khám một app)  ── modules/push.js: bộ quét modules/push/sources/<nhóm>.js mỗi 15 s -> tin trung tính
core/platform.js ── platform/modules/patient_push.js ◄── pctx.patient.notifyHooks (mỗi thông báo trong app bệnh nhân)
```

- App nhân viên trên điện thoại là **một khung khác cho cùng tài khoản nhân viên**: đăng nhập, 2FA, đổi mật khẩu dùng chung với bản máy tính
  (`shell/App.jsx` nhận `Main`), cùng API, cùng quyền. Một tài khoản nhiều vai trò thì chọn app ở thanh trên (nhớ trên máy).
- Khóa VAPID: MỘT cặp cho cả máy chủ (mọi phòng khám + app bệnh nhân), vì mỗi máy chỉ có một đăng ký đẩy cho một phạm vi service worker
  và nhân viên có thể làm ở 2 phòng khám (mục 5.1).

## 4. Phần nền ĐÃ CÓ (điều phối viên làm, đừng viết lại; cần đổi thì ghi vào báo cáo)

### 4.1 Đường dẫn, trang HTML
- `/m` chuyển hướng 302 sang `/m/` (`core/platform.js` `REDIRECT`); `/m/` phục vụ `staff.html` của bản dựng (`STATIC_ALIAS`). Vite dev: `/m`, `/m/` -> `staff.html`.
  Phạm vi service worker là `/m/` (phạm vi `/m` sẽ chứa cả `/modules/*` vì phạm vi so theo tiền tố chuỗi).
- `web/staff.html` (nhóm WP thêm thẻ manifest/icon trong `<head>`), `web/src/staff/main.jsx`: `<App Main={Shell} />`, nạp `base.css`, `patient.css`, `staff.css`, gọi `registerPwa()`.
- `web/vite.config.js`: mục dựng `staff`, mô-đun ảo `virtual:staff-screens` (lọc bằng `WEB_STAFF_SCREENS`).

### 4.2 Khung `web/src/staff/Shell.jsx` và app theo vai trò `web/src/staff/apps.js`
- Thanh trên `.st-appbar` (tên app · mã phòng khám · tên người dùng; bấm để đổi app), dải `OutboxBanner`, `<main class="pa-main" data-screen="<khóa>">`, tab dưới `.pa-tabs`.
- **Màn hình** = tệp `web/src/staff/screens/<khóa>.jsx` (tự đăng ký), mở bằng `#<khóa>?thamso` (`go('khóa', params)`, `href('khóa', params)`). Mẫu:
  ```jsx
  import { useApi, api, go, useInterval } from '../lib.js';
  import { Screen, Section, Load, Item, Btn, Empty, Badge } from '../ui.js';
  export const roles = ['technician'];       // (tùy chọn) vai trò được mở; thiếu = mọi nhân viên. Máy chủ vẫn kiểm tra quyền.
  export const tab = 'ktv_work';             // (tùy chọn) tab dưới được tô sáng; mặc định = khóa
  export default function KtvOrder({ params, me, session, app }) {
    const st = useApi(`/api/clinical/lab/${params.id}`);
    return <Screen title="Xét nghiệm" back="ktv_work"><Load s={st}>{(x) => ...}</Load></Screen>;
  }
  ```
  `Screen` của bộ giao diện điện thoại: LUÔN truyền `back="<khóa>"` ở màn hình chi tiết (mặc định của nó quay về `#home` của app bệnh nhân).
  Màn hình lỗi được `ErrorBoundary` bắt; khóa chưa có tệp hiện "Chưa có màn hình này".
- `apps.js` (cố định, cần đổi tab thì đề xuất trong báo cáo):

| App | Vai trò | Tab (khóa màn hình) |
|---|---|---|
| `tt` Tiếp tân | receptionist | `tt_checkin` Check-in, `tt_queue` Hàng chờ, `tt_appts` Lịch hẹn, `me` Tôi |
| `bs` Bác sĩ | doctor | `bs_queue` Hàng chờ, `bs_results` Kết quả, `bs_followups` Tái khám, `me` |
| `dd` Điều dưỡng | nurse | `dd_queue` Bệnh nhân, `dd_tasks` Thủ thuật, `me` |
| `ktv` Kỹ thuật viên | technician | `ktv_work` Việc cần làm, `ktv_scan` Quét mã, `ktv_done` Đã trả, `me` |
| `ds` Dược sĩ | pharmacist | `ds_queue` Đơn chờ phát, `ds_scan` Kiểm thuốc, `ds_ship` Đóng gói, `me` |
| `ql` Quản lý | owner, admin, manager | `ql_today` Hôm nay, `ql_approvals` Chờ duyệt, `ql_alerts` Cảnh báo, `me` |

  Màn hình chi tiết đặt tên theo tiền tố app (`ktv_order`, `bs_visit`...): mở liên kết của app khác thì khung tự chuyển app (nếu được dùng).
  Đối tác (`kind = 'partner'`) không có app nhân viên. Thu ngân, kế toán, nhân sự, giao hàng chưa có app điện thoại (dùng bản đầy đủ).
- `screens/me.jsx` "Tôi": tài khoản, đổi app, bật thông báo đẩy (`push.js`), cài app (`pwa.js`), việc chờ gửi (`outbox.js`), bản đầy đủ, đăng xuất
  (đăng xuất khi còn việc chờ gửi thì hỏi lại; việc chờ vẫn giữ trên máy, chỉ gửi khi đúng người đó đăng nhập lại).

### 4.3 Thư viện màn hình
- `web/src/staff/lib.js`: `api, raw, ApiError, clinic` (lib/api.js: header CSRF + X-Clinic tự gửi; 401 về đăng nhập; lỗi hiện toast trừ `{ quiet: true }`),
  `useApi(url)` -> `{ data, error, loading, reload, setData }`, `useAction(fn, { ok, after })`, `useInterval(fn, ms)`, `useDebounced`, `useStored`,
  `go, href, useRoute, setParams`, `money, num, date, day, dmy, today, addDays, qs, cx, esc`, `useSession`, `toast(msg, isError)`,
  `whenText, daysUntil, ageOf`, `useStaff()` -> `{ me, apps, app, setApp, reload, logout }`, `ageGender(dob, gender)` -> "34 tuổi · Nam", `GENDER`.
- `web/src/staff/ui.js`: bộ điện thoại của app bệnh nhân (`Screen, Section, Card, Item, Btn, Badge, Empty, Spinner, ErrorView, Load, Sheet, Field, Input,
  Textarea, Select, Check, Toggle, Chips, OtpInput, Svg, ask, AskHost, Icon`) + của bản máy tính (`Table, Modal, Tabs, confirmBox, promptBox, Tag`).
  Bọc nhiều `Item` trong `<div className="pa-list">`. Lớp tiện ích: `pa-stack`, `pa-row`, `pa-row-between`, `pa-grid2`, `pa-kv`, `pa-big`, `pa-muted`, `pa-sticky-foot`.
  Ô số: `<Input inputMode="decimal" />` (bàn phím số trên điện thoại).
- `me` (`/api/me`): `me.user = { id, username, full_name, roles: [...], kind, branch_id, region_id, regions, owner, ... }`, `me.roles` (nhãn vai trò),
  `me.menu` (trang bản đầy đủ được mở), `me.tenant = { code, name, features, ... }`, `me.scope`.
- CSS riêng của nhóm: `web/src/staff/<nhóm>/<nhóm>.css` (nhập từ màn hình của nhóm), lớp tiền tố `tt-`, `bs-`, `dd-`, `ktv-`, `ds-`, `ql-`, `wp-`, `qr-`.
  Không sửa `staff.css`, `patient.css`, `base.css`. Thành phần dùng chung trong nhóm: `web/src/staff/<nhóm>/*.jsx` (thư mục con không tự đăng ký màn hình).
- Icon: chỉ tên có trong `web/src/ui/icons.js`: home, dashboard, users, user, user-plus, user-check, id-card, calendar, calendar-plus, calendar-check,
  calendar-clock, clock, list-ordered, repeat, clipboard-list, stethoscope, file-medical, flask, scan, pill, package, truck, receipt, wallet, invoice, chart,
  briefcase, timer, banknote, heart, megaphone, message, shield, log, building, settings, lock, alert-triangle, bell, search, plus, edit, trash, check, x, save,
  printer, download, upload, refresh, filter, eye, eye-off, phone, logout, key, menu, chevron-down, chevron-right, arrow-left, info, external, panel-left,
  circle-check, circle-x, inbox, cross, table, coins, store, globe, map-pin, camera, qr, credit-card, link, percent, route, signature, patients, queue.

### 4.4 Hợp đồng `web/src/staff/pwa.js` (WP thay bản tạm)
`registerPwa()`, `canInstall()`, `promptInstall()` -> `Promise<boolean>`, `isStandalone()`, `installHelp()` (chuỗi hướng dẫn iPhone).

### 4.5 Hợp đồng `web/src/lib/push.js` (WP thay bản tạm), realm `'staff' | 'patient'`
`pushSupported()`, `pushState(realm)` -> `Promise<'unsupported'|'denied'|'off'|'on'>`, `enablePush(realm)` -> `Promise<boolean>`, `disablePush(realm)`, `testPush(realm)`.

### 4.6 Hợp đồng `web/src/lib/outbox.js` (WP thay bản tạm)
- `bind({ userId, clinic })`: khung gọi sau đăng nhập. Việc chờ gắn với đúng người + phòng khám; chỉ gửi lại khi đúng người đó đăng nhập.
- `send({ method, url, body, label, key })` -> `Promise<{ queued: false, data } | { queued: true, id }>`. Có mạng: gửi ngay như `api()`
  (lỗi 4xx ném `ApiError`, không xếp hàng). Mất mạng / lỗi mạng / 502-504: xếp hàng, trả `{ queued: true }` (màn hình báo "Đã lưu trên máy, sẽ gửi khi có mạng").
  `key`: khóa chống trùng (cùng key đang chờ thì thay bằng bản mới), vd. `vitals:<encounter_id>`. `label`: chữ cho người dùng, KHÔNG có chẩn đoán/kết quả.
- `useOutbox()` -> `{ pending, failed: [{ id, label, error }], flush(), discard(id) }`; `flush()`.

### 4.7 Hợp đồng `web/src/ui/scan/Scanner.jsx` (QR thay bản tạm)
```jsx
import Scanner from '../../ui/scan/Scanner.jsx';
<Scanner onResult={(text, format) => ...}  // format: 'qr_code' | 'ean_13' | 'ean_8' | 'code_128' | 'data_matrix' | 'manual' ...
         formats={['qr_code']}             // loại mã cần đọc; bộ giải mã JS dự phòng: QR + EAN-13/EAN-8/UPC-A + Code 128
         label="Quét mã lịch hẹn" placeholder="Hoặc gõ mã"   // luôn có ô gõ tay
         autoStart={false} once={true} />
```
`web/src/ui/scan/gs1.js` (đã có, QR viết kiểm thử): `parseGs1(text)` -> `null | { kind: 'ean'|'gs1', gtin (14 số), expiry 'YYYY-MM-DD', batch, serial, ais, raw }`,
`gtinOk(digits)`, `toGtin14(digits)`. Đọc EAN-13/EAN-8/UPC-A, GS1 DataMatrix/GS1-128 (có/không tiền tố `]d2`, ký tự GS), dạng in có ngoặc `(01)...(17)...(10)...`.

### 4.8 Kiểm thử
- Máy chủ: `tests/helper.js` (một phòng khám: `const t = await start(); const c = await t.login('nurse')` -> client `get/post/put/del` -> `{ status, data }`; `t.db`; `t.stop()`),
  `tests/pa_helper.js` (nền tảng nhiều phòng khám + bệnh nhân, xem WAVE3_BRIEF 4.10). Mẫu mới: `tests/staff-mobile.test.js`.
- Kịch bản: `scripts/ui-flows/_lib/staff.js`: `mobile(B)` (390x844), `login(B, base, loginFn, 'ktv_kv1')` (đăng nhập + mở `/m/`), `open(B, base, 'ktv_work', { id: 5 })`
  (chờ `[data-screen="ktv_work"] .pa-screen|.pa-empty`), `api(B, method, url, body)` (gọi API bằng phiên trình duyệt), `setValue`, `clickText`, `reload`. Mẫu: `scripts/ui-flows/m0.js`.
  `B.cdp(method, params)` gọi thẳng DevTools, vd. mất mạng giả lập: `await B.cdp('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1 })`
  (đặt lại `offline: false` sau bước). `B.ev(biểu_thức)` chạy JS trong trang (trả Promise thì chờ).
  **Bước thất bại: ném lỗi** (trả chuỗi chỉ là ghi chú; lỗi console và API 5xx trong bước = thất bại). Kịch bản tên `[a-z0-9]+.js` được `test-all` tự chạy;
  `<tên>-seed.js` chạy trước (nhận `{ login(user, code?), log, base }`, ghi thẳng CSDL tạm: xem `scripts/ui-flows/padk-seed.js`).
- Tài khoản mẫu (PK001, mật khẩu `Demo@12345`): `tieptan_kv1`, `bacsi_kv1`, `dieuduong_kv1`, `ktv_kv1`, `duocsi_kv1`, `quanly_kv1`, `chu_pk`, `admin_kv1`, `thungan_kv1`, `doitac_cdha`.
- Camera giả: `scripts/ui-flows/_lib/camera.js`: `qrVideo(outFile('x.y4m'), 'nội dung')`, `barsVideo(file, '1010...')`, `y4m(file, { draw })`.
  Seed trả `{ camera: tệp }` (hoặc `--camera tệp`) -> Chrome mở với camera giả (quyền camera tự cho phép). Chrome Windows **không có BarcodeDetector**:
  camera giả kiểm tra được bộ giải mã JS. Nhóm ngoài QR: kịch bản dùng ô gõ tay của `Scanner` (bộ giải mã đang được viết song song).

## 5. Các nhóm

Mỗi nhóm: viết mã + kiểm thử máy chủ + màn hình + kịch bản giao diện 390 px + tài liệu. Đường dẫn trong `U:\baichientruong`.
Module máy chủ mới của nhóm app: `modules/m_<nhóm>.js` (+ `modules/m_<nhóm>/`), `name: 'm_<nhóm>'`, route `/api/m/<nhóm>/...`, **không khai báo `menu`**
(kiểm thử tích hợp bắt mọi mục menu phải có trang), chỉ làm khi API sẵn có không đủ. Nguồn tin đẩy: `modules/push/sources/<nhóm>.js` (mục 6.1).

### 5.1 WP — Cài app, thông báo đẩy, hộp thư đi khi mất mạng

**Tệp:** `web/src/staff/pwa.js` (thay bản tạm), `web/public/{m.webmanifest, m-sw.js, m-offline.html, m-icon-192.png, m-icon-512.png, m-icon-maskable-512.png}`
(+ tạo biểu tượng: thêm tham số vào `scripts/gen-app-icons.js` hoặc tệp mới `scripts/gen-staff-icons.js`; biểu tượng app bệnh nhân phải giữ nguyên),
phần `<head>` của `web/staff.html`, `web/src/lib/push.js`, `web/src/lib/outbox.js` (+ `web/src/lib/outbox-core.js` phần thuần để kiểm thử bằng node),
`web/src/ui/OutboxBanner.jsx` (+ `.css`), phần push/notificationclick trong `web/public/app-sw.js` (đổi `VERSION`), `web/src/patient/wp/PushToggle.jsx`,
thẻ `web/src/patient/cards/push_offer.jsx` (order 92) + chèn `<PushToggle realm="patient" />` vào `web/src/patient/screens/account.jsx` (chỉ phần chèn),
`modules/push.js` (+ `modules/push/webpush.js`, `modules/push/*.js`), `platform/modules/patient_push.js`, `tests/wp-*.test.js`, `scripts/ui-flows/mwp.js` (+ seed),
`docs/modules/push.md`, `docs/wave4/WP.md`, `docs/legal-keys/wave4_wp.json`.

- **PWA nhân viên:** manifest `/m.webmanifest` (tên "Bonedoc Nhân viên", `start_url` `/m/`, `scope` `/m/`, `display` standalone, màu khác app bệnh nhân để phân biệt);
  `pwa.js` đăng ký `/m-sw.js` phạm vi `/m/` chỉ khi chạy ở `/m/` của bản dựng (không khi `import.meta.env.DEV`). `m-sw.js`: KHÔNG lưu đệm `/api/*`;
  điều hướng: mạng trước, mất mạng trả `m-offline.html`; tệp `/assets/*-<băm>.*` lưu đệm; xử lý `push` + `notificationclick` (mục dưới).
- **Web Push không thư viện** (`modules/push/webpush.js`, hàm thuần, dùng chung cho phòng khám và nền tảng):
  - VAPID (RFC 8292): JWT ES256 (`crypto.sign('sha256', ..., { key, dsaEncoding: 'ieee-p1363' })`), `aud` = origin của endpoint, `exp` ≤ 12 giờ,
    `sub` = env `PUSH_SUBJECT` (mặc định `mailto:` quản trị; ghi chú: chạy thật phải đặt email thật). Header `Authorization: vapid t=<jwt>, k=<khóa công khai>`.
  - Khóa: env `PUSH_VAPID_PRIVATE` (base64url 32 byte) nếu có; không có thì SUY RA cố định bằng HKDF-SHA256 từ khóa chủ (`require('../../core/crypto').defaultKey()`,
    nhãn riêng, kiểm tra 0 < d < n) — không lưu ra đĩa, mọi phòng khám + nền tảng ra cùng một khóa. Khóa công khai: 65 byte không nén, base64url.
  - Mã hóa nội dung aes128gcm (RFC 8291 + RFC 8188): ECDH P-256 (`crypto.createECDH('prime256v1')`) + HKDF + AES-128-GCM, một bản ghi, đệm.
    Kiểm thử bằng véc-tơ mẫu RFC 8291 Phụ lục A (cho phép truyền `salt`, khóa máy chủ tạm khi kiểm thử).
  - Gửi: `https.request` POST tới endpoint, `TTL`, `Urgency` (high cho tin khẩn), `Topic` (gộp tin cùng loại). 201/202 = ổn; 404/410 = xóa đăng ký;
    429/5xx = đếm lỗi (5 lần liên tiếp thì tắt). **Chống SSRF:** chỉ `https:` tới máy chủ đẩy đã biết (`fcm.googleapis.com`, `*.push.services.mozilla.com`,
    `web.push.apple.com`, `*.notify.windows.com`); khi không chạy thật (`PROD` false) cho thêm `http://127.0.0.1:<cổng>` để kiểm thử với máy chủ đẩy giả.
  - Nội dung đẩy (JSON nhỏ): `{ title, body, url, tag }`; SW hiện thông báo (icon/badge của app), bấm thì focus cửa sổ đang mở trong phạm vi hoặc mở `url`.
- **Phòng khám** (`modules/push.js`, `name: 'push'`, không menu): bảng `push_subs(id, user_id, endpoint_hash UNIQUE, endpoint_enc, p256dh_enc, auth_enc, ua, created_at, last_ok_at, fail_count)`
  (mã hóa bằng `ctx.crypto`), `push_marks(key PRIMARY KEY, mark, at)`, `push_log` (không nội dung: kind, user_id, at, status). Route (mọi nhân viên, `ANY`):
  `GET /api/push/key` -> `{ publicKey }`, `POST /api/push/subscribe` {endpoint, keys: {p256dh, auth}} (một endpoint chỉ thuộc một người: đăng ký lại bằng
  người khác thì chuyển chủ), `POST /api/push/unsubscribe` {endpoint}, `POST /api/push/check` {endpoint} -> `{ known }`, `POST /api/push/test` (tin thử tới máy của chính mình).
  Dịch vụ `ctx.services.push = { toUsers(userIds, msg), toRoles(roles, msg, { branchId }), publicKey() }`, `msg = { kind, title, body, ref, urgent }`.
  **Bộ quét nguồn tin** (mục 6.1): `setInterval(..., 15e3).unref()` mỗi phòng khám; nạp mọi tệp `modules/push/sources/*.js`; bảng chưa có -> bỏ qua nguồn;
  chưa ai bật đẩy -> không quét; mốc cũ hơn 10 phút -> đặt lại bằng `start(db)` (không đẩy việc cũ); gộp: mỗi người tối đa 1 tin mỗi `kind` mỗi `quiet` giây
  (tin sau có số đếm, cùng `tag` để thay tin trước); người nhận theo `users` và/hoặc `roles` + phạm vi chi nhánh (`ctx.scopeOf(user)`), chỉ tài khoản đang hoạt động;
  nguồn lỗi -> ghi log một lần (không dữ liệu), không làm hỏng nguồn khác; CSDL đã đóng -> bỏ qua êm. Gửi bất đồng bộ, không chặn xử lý yêu cầu.
- **Bệnh nhân** (`platform/modules/patient_push.js`): bảng `pa_push_subs` (mã hóa bằng `pctx.PC`), route `/api/patient/push/key|subscribe|unsubscribe|check|test` (role `'patient'`),
  móc `pctx.patient.notifyHooks.push(fn)` -> tin "Bạn có thông báo mới", `url` = `/app` + `ref` (nếu `ref` là `#...`). Khung giờ yên tĩnh 22:00-06:30:
  hoãn tới 06:30 (bảng chờ + quét mỗi phút). Xóa tài khoản: xóa đăng ký (`pctx.patient.dsrHooks.delete`). `app-sw.js`: thêm `push` + `notificationclick`.
- **Hộp thư đi** (`outbox.js`): IndexedDB (`bonedoc-outbox`), thân yêu cầu mã hóa AES-GCM bằng khóa WebCrypto **không trích xuất được** lưu trong IndexedDB;
  gửi lại khi `online`, khi mở app, khi hiện lại tab, mỗi 30 giây có giãn cách; 401 -> dừng, báo "Đăng nhập lại để gửi"; 409 -> coi như đã có (bỏ, ghi chú);
  4xx khác -> vào `failed` kèm lỗi máy chủ; quá 24 giờ -> `failed` "Quá hạn". Gửi lại kèm header như `api()` (CSRF, X-Clinic của việc đó).
  `OutboxBanner`: "Đang mất mạng", "Còn N việc chờ gửi" + nút Gửi lại, "N việc không gửi được" -> bảng trượt danh sách + Bỏ.
- Màn hình Tôi (`me.jsx`, có sẵn) dùng đúng hợp đồng 4.4-4.6: không cần sửa. Huy hiệu app (`navigator.setAppBadge`) tùy chọn.
- Xong khi: kiểm thử máy chủ (véc-tơ RFC 8291, JWT VAPID kiểm chữ ký được, máy chủ đẩy giả nhận + giải mã được tin trung tính; đăng ký/hủy/chuyển chủ;
  nguồn tin mẫu -> đúng người, đúng chi nhánh, gộp; 410 xóa đăng ký; chặn endpoint lạ; cột mã hóa; bệnh nhân: notifyHooks -> tin, giờ yên tĩnh, xóa tài khoản),
  kiểm thử logic hộp thư đi bằng node (`outbox-core.js`: phân loại lỗi, giãn cách, chống trùng theo key, đúng người), kịch bản `mwp.js` (manifest + SW phạm vi `/m/`
  đăng ký được; mất mạng giả lập bằng DevTools -> `send` xếp hàng -> dải báo -> có mạng lại -> gửi được; màn hình Tôi không lỗi) đạt.

### 5.2 QR — Máy quét mã dùng chung

**Tệp:** `web/src/ui/scan/Scanner.jsx` (thay bản tạm), `web/src/ui/scan/scanner.css`, `web/src/ui/scan/qr/*` (bộ giải mã QR), `web/src/ui/scan/barcode1d.js`,
`web/src/ui/scan/code128.js` (tạo mã Code 128: `code128Bits(text)`, `code128Svg(text, opts)`), `web/src/ui/scan/worker.js` (nếu dùng Web Worker),
cải tiến `web/src/ui/scan/gs1.js` (giữ hợp đồng), màn hình `web/src/staff/screens/scan.jsx` ("Kiểm tra camera, quét mã", `export const tab = 'me'`)
+ chèn MỘT dòng `<Item icon="scan" title="Kiểm tra camera, quét mã" href="#scan" />` vào mục "Trên máy này" của `web/src/staff/screens/me.jsx`,
`tests/fixtures/qr-encode.js` / `tests/fixtures/barcode.js` (bộ tạo ảnh mã chỉ cho kiểm thử), `tests/qr-*.test.js`, `scripts/ui-flows/mqr.js` + `mqr-seed.js`,
`docs/modules/scan.md`, `docs/wave4/QR.md`.

- `Scanner`: `getUserMedia({ video: { facingMode: 'environment' } })`, `<video playsInline muted>`; có `BarcodeDetector` và hỗ trợ đúng `formats` -> dùng nó;
  không có -> giải mã JS từ khung hình (thu nhỏ ≤ 640-800 px, 4-8 lần/giây, chạy trong Web Worker nếu được). Worker: tệp cùng nguồn
  `new Worker(new URL('./worker.js', import.meta.url), { type: 'module' })` (CSP chặn worker `blob:`). Đèn flash nếu thiết bị hỗ trợ (`torch`), đổi camera,
  rung/âm báo khi đọc được, `once` dừng camera sau mã đầu, tắt camera khi ẩn tab/rời màn hình, báo rõ khi bị chặn quyền / không có camera / không có HTTPS.
  Ô gõ tay luôn có (`format = 'manual'`). Không lỗi console khi không có camera.
- **Giải mã QR bằng JS** (`qr/decode.js`: `decodeQR({ data, width, height })` -> `{ text, bytes, version, ecLevel } | null`): nhị phân hóa thích nghi, tìm 3 mẫu định vị,
  mẫu căn chỉnh (phiên bản ≥ 2), biến đổi phối cảnh, đọc thông tin định dạng/phiên bản (sửa lỗi BCH), bỏ mặt nạ, Reed-Solomon GF(256) sửa lỗi,
  chế độ số / chữ-số / byte (UTF-8, tiếng Việt) / ECI; phiên bản 1-40, mức L/M/Q/H. Đọc được mã in trên giấy và mã trên màn hình điện thoại khác.
- **Mã vạch một chiều** (`barcode1d.js`: `decode1D({ data, width, height }, formats)` -> `{ text, format } | null`): EAN-13, EAN-8, UPC-A, Code 128
  (nhãn mẫu xét nghiệm `sample_code`, hộp thuốc), nhiều dòng quét, hai chiều, kiểm tra chữ số kiểm tra.
- Kiểm thử: ≥ 60 ca sinh tự động: ma trận từ `core/qr.js` (byte, mức M, phiên bản 1-10) + bộ tạo riêng cho kiểm thử (mức khác, phiên bản lớn hơn) ->
  ảnh RGBA (2-8 px/ô, viền), xoay 0/90/180/270 và ±15°, phối cảnh nhẹ, nhiễu, mờ, tương phản thấp; nội dung thật của app: mã lịch hẹn, QR bệnh nhân,
  `PALINK:<mã>`, URL nhận hồ sơ `/app#link_claim?c=...`, chuỗi QR CCCD (`số|số cũ|Họ tên|ddmmyyyy|Nam|Địa chỉ|ddmmyyyy`); 1D: EAN-13/Code 128 có nhiễu;
  `gs1.js`: các dạng ở 4.7, ngày `00` cuối tháng, ngày sai.
- Xong khi: kiểm thử đạt; kịch bản `mqr.js` với camera giả (`mqr-seed.js` trả `{ camera: qrVideo(...) }`): mở `#scan` -> bấm quét -> đọc đúng nội dung bằng
  bộ giải mã JS trong ≤ 5 giây; thêm một lần với video mã vạch Code 128 (`barsVideo` + `code128Bits`); gõ tay vẫn chạy.

### 5.3 TT — App Tiếp tân

**Tệp:** màn hình `web/src/staff/screens/{tt_checkin, tt_queue, tt_appts, tt_patient, tt_register, tt_appt}.jsx` (+ chi tiết khác tiền tố `tt_`), `web/src/staff/tt/*`,
`modules/m_tt.js` (+ thư mục, nếu cần), `modules/push/sources/tt.js`, `tests/m-tt.test.js`, `scripts/ui-flows/mtt.js` (+ `mtt-seed.js`), `docs/wave4/TT.md`.
API chính: `modules/reception.js` + `modules/reception/*` (đọc trước), `modules/pa_link.js` (liên kết app).

- `tt_checkin` (tab): `Scanner` (QR lịch hẹn, QR bệnh nhân, QR CCCD; `formats: ['qr_code']`) -> `POST /api/reception/scan` (phân loại nội dung) -> thẻ kết quả
  (lịch hẹn: giờ, bác sĩ, trạng thái; bệnh nhân: tên, năm sinh, mã; CCCD mới: nút "Đăng ký mới" sang `tt_register`) -> "Check-in" với ô
  **"Đã đối chiếu CCCD/giấy tờ"** (`id_checked: true` — bản máy tính còn thiếu ở hộp quét lịch hẹn) -> hiện số thứ tự + phòng thật to,
  `app_link` (nếu lịch đặt từ app). Tìm nhanh theo tên/SĐT/mã (`GET /api/reception/patients?q=`) -> mở `tt_patient` -> "Đăng ký khám" (`POST /api/reception/visits`).
- `tt_register`: đăng ký bệnh nhân mới tối thiểu (họ tên, ngày sinh, giới, SĐT, địa chỉ; điền sẵn từ `POST /api/reception/cccd/parse` khi quét CCCD),
  đồng ý xử lý dữ liệu như bản máy tính, rồi đăng ký khám. Báo trùng hồ sơ nếu máy chủ trả.
- `tt_queue` (tab): hàng chờ theo phòng (`GET /api/reception/queue`), gọi số tiếp (`/queue/call-next`), gọi lại, đổi trạng thái/bỏ lượt, chuyển phòng (đúng quyền).
- `tt_appts` (tab): lịch hẹn hôm nay/ngày mai (`GET /api/reception/appointments`), lọc "chờ xác nhận" (nguồn online/app/zalo), xác nhận, hủy có lý do, check-in từ lịch;
  `tt_appt` chi tiết.
- `tt_patient`: thông tin cơ bản (tiếp tân không xem dữ liệu lâm sàng), trạng thái liên kết app (`GET /api/pa-link/patients/:id`), "Liên kết app": quét QR
  "Mã của tôi" của bệnh nhân (`PALINK:<mã>`) hoặc theo SĐT + ô đối chiếu giấy tờ -> `POST /api/pa-link/patients/:id/request`.
- Nguồn tin đẩy `tt_booking`: lịch hẹn mới chờ xác nhận từ nguồn tự đặt (online/app/zalo) -> roles receptionist, chi nhánh của lịch; `quiet` 300.
- Xong khi: kịch bản `mtt.js` (gõ mã lịch hẹn vào ô của Scanner -> check-in có `id_checked` -> thấy số thứ tự; hàng chờ gọi số; xác nhận một lịch đặt online) đạt, ảnh 390 px.

### 5.4 BS — App Bác sĩ

**Tệp:** màn hình `{bs_queue, bs_results, bs_followups, bs_visit, bs_result, bs_patient, bs_image}.jsx` (+ chi tiết `bs_`), `web/src/staff/bs/*`,
`modules/m_bs.js` (nếu cần), `modules/push/sources/bs.js`, `tests/m-bs.test.js`, `scripts/ui-flows/mbs.js` (+ seed), `docs/wave4/BS.md`.
API chính: `modules/clinical.js` + `modules/clinical/*`, `modules/reception.js` (tái khám), `modules/imaging.js` (CĐHA đối tác), `modules/pa_records*` (phát hành kết quả).

- `bs_queue` (tab): hàng chờ của tôi (`GET /api/clinical/queue`, nút "Tất cả" `all=1`), trạng thái, thời gian chờ -> `bs_visit?id=`.
- `bs_visit`: đầu trang nhận diện 2 yếu tố, dị ứng (nổi bật), lý do khám, sinh hiệu điều dưỡng đã đo, chỉ định + trạng thái kết quả, đơn thuốc hiện tại;
  "Mời vào khám" (`POST /api/clinical/visits/:id/start`), "Khám trên máy tính" (`href` bản đầy đủ đúng trang khám). Không kê đơn/kết thúc khám trên điện thoại.
- `bs_patient`: tóm tắt hồ sơ (`GET /api/clinical/records/:patientId`: lượt khám gần đây, bệnh mạn tính, thuốc đang dùng) — chỉ đọc; không có "phá kính" trên điện thoại.
- `bs_results` (tab): kết quả nguy kịch (`GET /api/clinical/lab/alerts`) -> "Đã biết" kèm ghi chú (`POST .../ack`; dùng `outbox.send` key `ack:<id>`);
  kết quả mới của bệnh nhân của tôi (`GET /api/clinical/orders`) -> `bs_result?id=` (giá trị, khoảng tham chiếu, cờ cao/thấp; báo cáo CĐHA; kết quả CĐHA đối tác);
  phát hành lên app bệnh nhân nếu chính sách là thủ công và vai trò được phép (xem `modules/pa_records*`).
- `bs_image`: xem ảnh DICOM toàn màn hình bằng `web/src/ui/dicom/DicomViewer.jsx` (đọc `docs/wave3/DV.md`), cử chỉ chạm.
- `bs_followups` (tab): tái khám của tôi sắp tới/quá hạn (`GET /api/reception/followups`), gọi điện (`tel:`), đặt lịch nếu vai trò được phép.
- Nguồn tin đẩy: `bs_critical` (cảnh báo nguy kịch mới -> bác sĩ chỉ định, `urgent: true`, `quiet` 60), `bs_results` (kết quả đã duyệt của bệnh nhân tôi chỉ định, `quiet` 900; tùy chọn).
- Xong khi: kịch bản `mbs.js` (seed: một lượt chờ của `bacsi_kv1` + một cảnh báo nguy kịch) -> hàng chờ -> chi tiết -> mời vào khám; xác nhận đã biết cảnh báo; ảnh 390 px.

### 5.5 DD — App Điều dưỡng

**Tệp:** màn hình `{dd_queue, dd_tasks, dd_vitals, dd_task}.jsx` (+ chi tiết `dd_`), `web/src/staff/dd/*`, `modules/m_dd.js` (nếu cần), `modules/push/sources/dd.js`,
`tests/m-dd.test.js`, `scripts/ui-flows/mdd.js` (+ seed), `docs/wave4/DD.md`. API chính: `modules/clinical.js` (+ thư mục), `modules/reception.js` (hàng chờ).

- `dd_queue` (tab): bệnh nhân đã check-in (`GET /api/clinical/queue?all=1`), nổi bật người **chưa đo sinh hiệu**, lọc theo phòng -> `dd_vitals?visit=`.
- `dd_vitals`: mở lượt (`POST /api/clinical/visits/:id/open`) -> ô số lớn (`inputMode="decimal"`): nhiệt độ, mạch, huyết áp tâm thu/tâm trương, nhịp thở, SpO2,
  cân nặng, chiều cao (BMI tự tính), vòng eo, đường huyết -> `PUT /api/clinical/encounters/:id/vitals`. Máy chủ trả `needs_confirmation` khi giá trị bất thường:
  hiện cảnh báo, điều dưỡng xác nhận rồi gửi lại `confirm: true`. **Mất mạng:** kiểm tra khoảng giá trị trên máy với ĐÚNG ngưỡng của máy chủ (đọc mã nguồn,
  tách ra hàm dùng chung trong `web/src/staff/dd/`), hỏi xác nhận trên máy, rồi `outbox.send({ method: 'PUT', url, body: { ..., confirm }, key: 'vitals:<encounter_id>', label: 'Sinh hiệu - số <STT>' })`.
  Ghi dị ứng phát hiện khi hỏi bệnh (`POST /api/clinical/encounters/:id/allergy`, cần mạng).
- `dd_tasks` (tab): thủ thuật/chỉ định giao điều dưỡng (`GET /api/clinical/orders`, lọc loại dịch vụ phù hợp: đọc `services.category`), `dd_task`: làm xong / nhập kết quả
  (`POST /api/clinical/orders/:id/result`) nếu vai trò được phép.
- Nguồn tin đẩy `dd_waiting` (bệnh nhân mới check-in chờ đo sinh hiệu -> roles nurse, chi nhánh, `quiet` 300; tùy chọn).
- Xong khi: kịch bản `mdd.js` (seed: lượt đã check-in) -> nhập sinh hiệu -> giá trị bất thường hỏi xác nhận -> lưu; thêm một lần mất mạng giả lập nếu WP đã xong
  (không thì ghi chú); ảnh 390 px.

### 5.6 KTV — App Kỹ thuật viên

**Tệp:** màn hình `{ktv_work, ktv_scan, ktv_done, ktv_order, ktv_imaging}.jsx` (+ chi tiết `ktv_`), `web/src/staff/ktv/*`, `modules/m_ktv.js` (nếu cần),
`modules/push/sources/ktv.js`, `tests/m-ktv.test.js`, `scripts/ui-flows/mktv.js` (+ seed), `docs/wave4/KTV.md`.
API chính: `modules/clinical.js` (route `/api/clinical/lab/*`, `/api/clinical/lab-refs`, `/api/clinical/imaging/mwl`), `modules/admin/integrations.js` (LIS).

- `ktv_work` (tab): danh sách theo bước (`GET /api/clinical/lab/worklist?stage=`): chờ lấy mẫu, đang làm, chờ duyệt; tìm nhanh; mỗi dòng: tên + năm sinh, xét nghiệm, giờ chỉ định.
- `ktv_order?id=`: nhận diện 2 yếu tố, xét nghiệm, dòng thời gian các bước; "Lấy mẫu" (`/collect`, cần mạng) -> hiện mã mẫu to + mã vạch Code 128
  (`web/src/ui/scan/code128.js` của nhóm QR; chưa có thì hiện chữ); "Bắt đầu" (`/start`); nhập kết quả theo từng chỉ số với khoảng tham chiếu (`lab-refs`),
  tô cao/thấp/nguy kịch, hỏi lại khi giá trị nguy kịch (`/result`; chỉ dùng `outbox.send` nếu gửi lại là ghi đè an toàn — kiểm tra mã nguồn);
  "Duyệt" (`/approve`, cần mạng, đúng quy tắc của máy chủ); "Sửa kết quả đã duyệt" (`/correct`, bắt buộc lý do).
- `ktv_scan` (tab): `Scanner` (`formats: ['code_128', 'qr_code', 'ean_13']`) đọc mã mẫu (`sample_code`) hoặc mã phiếu chỉ định -> mở đúng `ktv_order`; không thấy -> báo rõ.
- `ktv_done` (tab): đã duyệt hôm nay; `ktv_imaging`: danh sách chụp chiếu chờ làm (`GET /api/clinical/imaging/mwl`, chỉ đọc).
- Nguồn tin đẩy: `ktv_new` (chỉ định xét nghiệm mới chờ lấy mẫu -> roles technician, chi nhánh, `quiet` 300), `ktv_lis` (tin LIS có giá trị nguy kịch chờ duyệt -> technician, `urgent`).
- Xong khi: kịch bản `mktv.js` (seed: chỉ định xét nghiệm đã sẵn sàng) -> lấy mẫu -> gõ mã mẫu vào `ktv_scan` -> mở đúng phiếu -> nhập kết quả -> duyệt -> có ở `ktv_done`; ảnh 390 px.

### 5.7 DS — App Dược sĩ

**Tệp:** màn hình `{ds_queue, ds_scan, ds_ship, ds_rx, ds_drug}.jsx` (+ chi tiết `ds_`), `web/src/staff/ds/*`, `modules/m_ds.js` (+ thư mục), `modules/push/sources/ds.js`,
`tests/m-ds.test.js`, `scripts/ui-flows/mds.js` (+ seed), `docs/modules/m_ds.md`, `docs/wave4/DS.md`, `docs/legal-keys/wave4_ds.json`.
API chính: `modules/pharmacy.js` + `modules/pharmacy/*` (phát thuốc, tồn lô FEFO, thuốc kiểm soát, giao đơn), `modules/clinical.js` (đơn thuốc).

- `ds_queue` (tab): đơn chờ phát (`GET /api/ph/dispense/queue`) -> `ds_rx?id=`: nhận diện 2 yếu tố, từng dòng thuốc (tên, hàm lượng, số lượng, cách dùng),
  lô gợi ý FEFO + hạn dùng, tồn; cảnh báo của máy chủ; thuốc kiểm soát: người nhận + dược sĩ thứ hai như bản máy tính; "Phát thuốc" (`POST /api/ph/dispense`, cần mạng, hỏi lại).
  **Kiểm bằng quét:** quét từng hộp -> tích đúng dòng (đúng thuốc), báo đỏ + rung khi sai thuốc / lô khác lô đã chọn / hết hạn / gần hết hạn; ghi số dòng đã quét kiểm.
- Module `m_ds`: bảng `ph_drug_barcodes(id, code UNIQUE, gtin, drug_id, created_by, created_at)` (một mã -> một thuốc; nhiều mã -> một thuốc được),
  `GET /api/m/ds/barcodes/:code` (pharmacist, manager: thuốc + lô tồn ở chi nhánh của người dùng), `POST /api/m/ds/barcodes` {code, drug_id} (gán mã cho thuốc, ghi audit,
  trùng -> 409), `POST /api/m/ds/barcodes/:id/delete` (manager), (tùy chọn) nhật ký quét kiểm khi phát thuốc `ph_scan_checks` (đơn, số dòng, số dòng quét đúng, người, lúc) để
  chứng minh đã kiểm (thực hành tốt nhà thuốc). Mã đọc bằng `parseGs1()`: dùng `gtin` để tra; `expiry`, `batch` để so lô.
- `ds_scan` (tab) "Kiểm thuốc": quét một hộp -> thuốc, lô, hạn dùng, tồn; chưa có mã -> "Gán mã này cho thuốc..." (tìm thuốc) -> `ds_drug`.
- `ds_ship` (tab): đơn giao chờ đóng gói (`GET /api/ph/rx-delivery/pending`) -> đóng gói (`POST /api/ph/rx-delivery/:id/pack`) -> hiện mã niêm phong to.
- Nguồn tin đẩy: `ds_new_rx` (đơn mới vào hàng chờ phát -> roles pharmacist, chi nhánh, `quiet` 300), `ds_ship` (đơn giao mới chờ đóng gói).
- Xong khi: kiểm thử `m_ds` (quyền, phạm vi chi nhánh, trùng mã, audit); kịch bản `mds.js` (seed: đơn chờ phát có thuốc còn tồn + một mã vạch đã gán) -> gõ mã vạch
  vào ô quét -> tích đúng dòng; gõ mã sai -> báo sai thuốc; phát thuốc; ảnh 390 px.

### 5.8 QL — App Quản lý / chủ phòng khám

**Tệp:** màn hình `{ql_today, ql_approvals, ql_alerts, ql_approval}.jsx` (+ chi tiết `ql_`), `web/src/staff/ql/*`, `modules/m_ql.js` (+ thư mục), `modules/push/sources/ql.js`,
`tests/m-ql.test.js`, `scripts/ui-flows/mql.js` (+ seed), `docs/modules/m_ql.md`, `docs/wave4/QL.md`.
API chính (đọc trước): `modules/admin.js` (`/api/adm/dashboard`), `modules/finance.js` (`/api/finance/dashboard`), `modules/hr.js` + `modules/hr/*`
(`/api/hr/{leaves,overtime,adjustments,advances,profile-changes,shift-swaps,trusted-devices}/:id/decide`), `modules/pharmacy/*`
(`b2b/orders`, `adjustments/requests`, `stocktakes`, `destructions`, `po`, `supplier-returns` approve/reject), `modules/clinical.js` (`break-glass` cần xem lại).

- Module `m_ql` (roles owner, admin, manager theo từng loại; tôn trọng quyền `perm:` và phạm vi khu vực như route gốc):
  `GET /api/m/ql/today?branch_id=` (một lần gọi: lượt khám theo trạng thái, đang chờ + thời gian chờ trung bình, lịch hẹn, doanh thu hôm nay nếu vai trò xem được tài chính, so với hôm qua),
  `GET /api/m/ql/approvals` -> `[{ type, id, title, sub, at, amount?, by_name, decide: { url, method, approve_body, reject_body, reason_required }, desktop: '#<trang>' }]`
  (CHỈ việc người dùng hiện tại được quyết; quyết định gọi ĐÚNG route gốc, không viết lại logic duyệt), `GET /api/m/ql/approvals/count`,
  `GET /api/m/ql/alerts` (kết quả nguy kịch chưa ai xác nhận quá 30 phút, tồn kho thấp/gần hết hạn, chứng chỉ hành nghề sắp hết hạn, cảnh báo quản trị, kiosk hết giấy,
  "phá kính" chờ xem lại, bảo trì thiết bị đến hạn — mỗi loại có liên kết trang bản đầy đủ). Bảng của module khác chưa có -> bỏ qua loại đó.
- `ql_today` (tab): thẻ số liệu lớn, chọn chi nhánh (nếu nhiều), làm mới 60 giây. `ql_approvals` (tab): nhóm theo loại, `ql_approval` chi tiết -> Duyệt / Từ chối (lý do).
  `ql_alerts` (tab): danh sách cảnh báo, bấm mở bản đầy đủ đúng trang.
- Nguồn tin đẩy: `ql_approvals` (việc chờ duyệt mới -> người có quyền duyệt theo loại; `quiet` 1800), `ql_critical_unacked` (nguy kịch chưa ai xác nhận > 30 phút -> manager; tùy chọn).
- Xong khi: kiểm thử `m_ql` (đúng quyền từng loại, phạm vi khu vực, không lộ việc của chi nhánh khác, quyết định qua route gốc có audit); kịch bản `mql.js`
  (seed: một đơn nghỉ phép + một yêu cầu điều chỉnh kho chờ duyệt) -> thấy cả hai -> duyệt một, từ chối một có lý do; ảnh 390 px.

## 6. Hợp đồng giữa các nhóm

### 6.1 Nguồn tin đẩy `modules/push/sources/<nhóm>.js` (nhóm app viết; WP nạp và gửi)
```js
// CommonJS, KHÔNG giữ trạng thái trong tệp (mọi phòng khám dùng chung một bản nạp). db = ctx.db của phòng khám (get/all/run).
module.exports = [{
  key: 'bs_critical',                 // duy nhất: <nhóm>_<tên>, a-z0-9_
  tables: ['clinical_alerts'],        // bảng cần có; thiếu -> bỏ qua nguồn
  every: 30,                          // giây giữa hai lần quét (≥ 15)
  start: (db) => db.get('SELECT COALESCE(MAX(id), 0) AS m FROM clinical_alerts').m,        // mốc ban đầu: không đẩy việc cũ
  scan: (db, mark) => db.all('SELECT id, ... FROM clinical_alerts WHERE id > ? ORDER BY id LIMIT 200', mark)
    .map((r) => ({ id: r.id, users: [r.doctor_id] /* và/hoặc roles: ['technician'], branch_id: r.branch_id, except: [userId gây ra việc] */ })),
  kind: 'critical', quiet: 60, urgent: true,                      // gộp: 1 tin / người / kind / quiet giây
  title: 'Kết quả nguy kịch',                                     // TRUNG TÍNH (mục 2.2), ≤ 40 ký tự
  body: (n) => (n > 1 ? `Có ${n} kết quả cần xem ngay` : 'Có kết quả cần xem ngay'),      // ≤ 100 ký tự, không dữ liệu người bệnh
  ref: '#bs_results',                 // mở /m/#... khi bấm vào tin
}];
```
`id` tăng dần (mốc = id lớn nhất đã xử lý). Chỉ SELECT id/user_id/branch_id (không cột mã hóa, không tên). Nhóm app tự kiểm thử `start`/`scan` của mình
bằng `tests/helper.js` (`require('../modules/push/sources/<nhóm>.js')`, gọi với `t.db`); WP kiểm thử bộ quét bằng nguồn mẫu của WP.
Gửi trực tiếp lúc xử lý yêu cầu (trong route của `m_<nhóm>`): `ctx.services.push?.toUsers?.([id], { kind, title, body, ref, urgent })` (luôn `?.`).

### 6.2 Máy quét (QR làm; TT, KTV, DS dùng): mục 4.7. Mã GS1 (DS dùng): `parseGs1`. Mã vạch Code 128 để hiện mã mẫu (KTV dùng): `import { code128Svg } from '../../ui/scan/code128.js'`
-> chuỗi SVG, hiện bằng `<Svg html={...} />`. KTV viết phòng khi tệp chưa có (bắt lỗi, hiện chữ) — điều phối viên nối lại khi tích hợp.

### 6.3 Hộp thư đi (WP làm; DD, KTV, BS dùng): mục 4.6. Cách dùng trong màn hình:
```js
import { send } from '../../lib/outbox.js';
const r = await send({ method: 'PUT', url: `/api/clinical/encounters/${id}/vitals`, body, key: `vitals:${id}`, label: `Sinh hiệu - số ${stt}` });
toast(r.queued ? 'Đã lưu trên máy, sẽ gửi khi có mạng' : 'Đã lưu');
```

### 6.4 Màn hình app nhân viên
| Nhóm | Màn hình (`web/src/staff/screens/`) |
|---|---|
| Điều phối (có sẵn) | `me` |
| QR | `scan` |
| TT | `tt_checkin`, `tt_queue`, `tt_appts`, `tt_patient`, `tt_register`, `tt_appt` |
| BS | `bs_queue`, `bs_results`, `bs_followups`, `bs_visit`, `bs_result`, `bs_patient`, `bs_image` |
| DD | `dd_queue`, `dd_tasks`, `dd_vitals`, `dd_task` |
| KTV | `ktv_work`, `ktv_scan`, `ktv_done`, `ktv_order`, `ktv_imaging` |
| DS | `ds_queue`, `ds_scan`, `ds_ship`, `ds_rx`, `ds_drug` |
| QL | `ql_today`, `ql_approvals`, `ql_alerts`, `ql_approval` |
Thêm màn hình chi tiết khác: đúng tiền tố của nhóm, ghi vào báo cáo.

### 6.5 Tiền tố route
WP `/api/push/`, `/api/patient/push/`; TT `/api/m/tt/`; BS `/api/m/bs/`; DD `/api/m/dd/`; KTV `/api/m/ktv/`; DS `/api/m/ds/`; QL `/api/m/ql/`.

## 7. Tệp dùng chung: KHÔNG sửa (trừ chỗ ghi rõ ở mục 5)
`core/*`, `server.js`, `modules/*.js` và thư mục con có sẵn (chỉ ĐỌC API của module khác), `platform/modules/*` có sẵn, `web/vite.config.js`,
`web/src/staff/{Shell.jsx, main.jsx, apps.js, lib.js, ui.js, staff.css}`, `web/src/staff/screens/me.jsx` (trừ dòng QR chèn), `web/staff.html` (trừ `<head>` của WP),
`web/src/shell/*`, `web/src/lib/*` (trừ `push.js`, `outbox.js`, `outbox-core.js` của WP), `web/src/ui/*` (trừ `scan/*` của QR, `OutboxBanner.*` của WP),
`web/src/ui/icons.js`, `web/src/patient/*` (trừ phần WP ghi ở 5.1), `web/public/*` có sẵn (trừ `app-sw.js` phần đẩy của WP), `config/legal-params.json`,
`scripts/ui-check.js`, `scripts/test-all.js`, `scripts/seed-*.js`, `scripts/ui-flows/_lib/*`, `scripts/ui-flows/m0.js`, `tests/helper.js`, `tests/pa_helper.js`,
`tests/fixtures/*` có sẵn, `tests/staff-mobile.test.js`, `README.md`, `docs/phan-quyen.md`, `docs/spec/*`, tệp của nhóm khác.
Cần đổi tệp dùng chung: làm tạm trong tệp của nhóm mình nếu được; ghi rõ đề xuất (tệp, đoạn, lý do) ở mục "Đề xuất sửa phần chung" trong báo cáo.

## 8. Kiểm thử và chất lượng
- Đặt tên test có tiền tố nhóm, vd. `test('KTV: ...')`. Tệp `tests/m-<nhóm>.test.js` (WP: `tests/wp-*.test.js`, QR: `tests/qr-*.test.js`).
- Kiểm thử máy chủ cho mọi route mới: đúng vai trò (vai trò khác -> 403), phạm vi chi nhánh, đầu vào sai (400), audit; nguồn tin đẩy: `start`/`scan` đúng người nhận, không cột mã hóa.
- Chạy toàn bộ kiểm thử trước khi báo xong (lỗi do nhóm khác đang làm dở: ghi rõ tên tệp, không sửa).
- Kịch bản giao diện của nhóm 0 LỖI ở 390 px (cảnh báo 4xx do kịch bản cố ý thử thì ghi chú); chụp ảnh các màn chính (`shot()`). Không lỗi console.
- Không gọi API/mạng ngoài khi kiểm thử (máy chủ đẩy giả ở 127.0.0.1), không ghi dữ liệu ra ngoài thư mục tạm.

## 9. Báo cáo cuối (`docs/wave4/<NHÓM>.md`)
Ngắn gọn, tiếng Việt: (1) đã làm gì: màn hình, route, bảng, nguồn tin đẩy; (2) kiểm thử: lệnh + kết quả (số test, kịch bản, ảnh chụp: đường dẫn);
(3) hợp đồng với nhóm khác đã làm/đã dùng và còn thiếu; (4) pháp lý cần duyệt; (5) đề xuất sửa phần chung; (6) việc còn lại/rủi ro (cần thử trên máy thật: gì).
Trả lời cuối cho điều phối viên: 5-10 dòng tóm tắt + đường dẫn báo cáo.

## 10. Pháp lý cần ghi nhận (mỗi nhóm thêm phần của mình, chưa đối chiếu văn bản gốc)
- Luật Bảo vệ dữ liệu cá nhân 91/2025/QH15 (hiệu lực 01/01/2026) + Nghị định 356/2025: dữ liệu sức khỏe là dữ liệu nhạy cảm; thiết bị cá nhân của nhân viên xử lý dữ liệu
  phải có biện pháp bảo vệ (khóa màn hình, phiên ngắn, không lưu dữ liệu trên máy, xóa từ xa = thu hồi phiên). Dịch vụ đẩy của Google/Apple/Mozilla ở nước ngoài:
  nội dung đã mã hóa đầu cuối và trung tính, chỉ endpoint (định danh thiết bị) đi qua — WP ghi rõ để luật sư xem về chuyển dữ liệu ra nước ngoài.
- Luật Khám bệnh, chữa bệnh 15/2023/QH15: bảo mật hồ sơ; người hành nghề chỉ truy cập hồ sơ người bệnh mình điều trị (hàng chờ "của tôi" là mặc định).
- Luật Dược 2016 sửa đổi 2024 (44/2024/QH15), Thực hành tốt nhà thuốc (GPP), thuốc kiểm soát đặc biệt (TT 20/2017/TT-BYT và văn bản sửa đổi): app điện thoại không làm yếu
  quy trình (2 người với thuốc kiểm soát, sổ theo dõi), quét kiểm là bằng chứng bổ sung — nhóm DS ghi rõ.
- Xét nghiệm: báo giá trị nguy kịch phải có người nhận và thời điểm (nhật ký xác nhận), duyệt kết quả bởi người có thẩm quyền — KTV, BS ghi rõ.
- Bộ luật Lao động 2019: tin đẩy ngoài giờ làm việc cho việc không khẩn — đề xuất cho người dùng tắt; tin khẩn (nguy kịch) vẫn gửi — WP ghi chú.
