# Chuyển giao diện sang React — hướng dẫn cho từng nhóm

> **Đã xong (21/12/2026):** 84 trang menu, cổng `/platform` và 4 trang công khai đã chạy bản React. Giao diện cũ
> (`public/`) và lớp chạy trang cũ (`LegacyView`, `web/src/legacy/`) đã bỏ; bản cũ còn trong lịch sử git (commit `51e02bf`).
> Báo cáo từng nhóm: `docs/react/*.md`. Kiểm tra toàn bộ: `node scripts/test-all.js`. Các mục dưới vẫn dùng làm quy ước khi viết trang mới.

Mục tiêu: mỗi màn hình cũ `public/modules/<khóa>.js` có bản React `web/src/pages/<khóa>.jsx` **đủ chức năng như cũ**
(cùng API, cùng trường, cùng nút, cùng quyền), giao diện gọn gàng, thống nhất. Máy chủ giữ nguyên, không thư viện ngoài.
Chỉ `web/` dùng React 19 (`react`, `react-dom`); Vite 8 là công cụ dựng (devDependency). **Không cài thêm gói nào.**

## 1. Cấu trúc

```
web/
  index.html                 app phòng khám (đã có)      platform.html   cổng /platform (nhóm PL tạo)
  modules/*.html             trang công khai: queue_kiosk, queue_track, queue_tv, reception_booking (nhóm R2 tạo)
  vite.config.js             KHÔNG SỬA
  src/
    main.jsx, shell/*        khung: đăng nhập, 2FA, đổi mật khẩu, thanh bên, tiêu đề, PageHost   KHÔNG SỬA
    lib/*                    api, format, form, hooks, router, session, download, print          KHÔNG SỬA
    ui/*                     thành phần dùng chung + icons.js                                     KHÔNG SỬA
    styles/base.css          CSS chung (= public/style.css cũ + phần React)                       KHÔNG SỬA
    legacy/*                 chạy trang cũ khi chưa có bản React (tạm thời)                       KHÔNG SỬA
    pages/<khóa>.jsx         MỖI TRANG MỘT TỆP, export default component. Tên tệp = khóa menu.
    pages/<thư-mục-nhóm>/    mã dùng chung TRONG nhóm (thành phần, hàm, CSS module). Không phải trang.
```

- Trang được nạp theo khóa menu: có `pages/<khóa>.jsx` thì khung dùng bản React, chưa có thì chạy trang cũ.
  Không cần đăng ký ở đâu (mô-đun ảo `virtual:pages` tự quét thư mục).
- Đọc trang cũ `public/modules/<khóa>.js` làm **đặc tả**: mọi lệnh gọi `App.api(...)`, mọi ô, nút, nhánh theo vai trò
  (`App.hasRole`, `App.user.owner`...), mọi thông báo phải có ở bản mới. Đọc thêm `docs/modules/<module>.md`,
  `docs/spec/*.json`, mã máy chủ `modules/<module>*.js` khi cần biết API trả gì.
- **Không xóa, không sửa** tệp cũ trong `public/`. Điều phối sẽ xóa sau khi kiểm tra xong toàn bộ.
- **Không sửa máy chủ** (`core/`, `modules/`, `platform/`, `server.js`). Thấy API thiếu/lỗi: giữ hành vi như trang cũ,
  ghi vào báo cáo (đường dẫn, lỗi, cách sửa đề xuất). Ngoại lệ ghi rõ ở bảng phân công (mục 7).
- Không sửa tệp của nhóm khác. Cần thành phần dùng chung mới: viết trong thư mục nhóm mình, ghi đề xuất vào báo cáo.

## 2. Viết một trang

```jsx
// web/src/pages/adm_audit.jsx (mẫu thật, đọc kèm pages/adm_regions.jsx: thêm + sửa từng dòng + hỏi xác nhận)
import { useState } from 'react';
import { useApi } from '../lib/hooks.js';
import { useSession } from '../lib/session.js';
import { formData } from '../lib/form.js';
import { qs } from '../lib/format.js';
import { Async, Button, Card, Empty, Field, Select, Table, Tag } from '../ui/index.js';

export default function AdmAudit({ params }) {          // params: tham số sau # (vd. #patients?id=5 -> { id: '5' })
  const { user, hasRole } = useSession();
  const [filter, setFilter] = useState({});
  const rows = useApi('/api/adm/audit' + qs(filter));    // tự tải lại khi URL đổi
  return (
    <>
      <form className="toolbar" onSubmit={(e) => { e.preventDefault(); setFilter(formData(e.currentTarget)); }}>
        <Field label="Người dùng"><input name="user" /></Field>
        <Button variant="pri" type="submit" icon="search">Lọc</Button>
      </form>
      <Async state={rows}>{(data) => <Card><Table rows={data} columns={[{ key: 'at', label: 'Thời gian' }]} /></Card>}</Async>
    </>
  );
}
```

Khung đã vẽ tiêu đề trang (icon + tên menu + nhóm). Trang chỉ vẽ nội dung. Bọc ngoài là `<div data-page="<khóa>">`.

### 2.1 Thư viện (`web/src/lib`)

| Nhập từ | Dùng |
|---|---|
| `lib/api.js` | `api(url, method='GET', body, { quiet, signal })` gọi API, lỗi -> toast + ném `ApiError(message, status, data)`; `raw(url, method, body)` -> `{ status, ok, data }` không tự báo lỗi; `lookupUsers(role)`; `clinic()` mã phòng khám |
| `lib/hooks.js` | `useApi(url \| null)` -> `{ data, error, loading, reload, setData }` (GET, lỗi không toast); `useAction(fn, { ok: 'Đã lưu', after })` -> `[run, busy]`; `useInterval(fn, ms)`; `useDebounced(v, ms)`; `useStored(key, init)` |
| `lib/session.js` | `useSession()` -> `{ user, roles, menu, items, tenant, scope, partnerTypes, hasRole(r), can(perm), hasFeature(f), go(key, params), reload() }` |
| `lib/router.js` | `go(key, params)` chuyển trang (go vào chính trang đang mở = dựng lại trang, như `App.go` cũ); `href(key, params)`; `setParams(p)`; `useRoute()` |
| `lib/format.js` | `money`, `num`, `date` (YYYY-MM-DD HH:mm), `day`, `dmy`, `today`, `thisMonth`, `addDays`, `qs(obj)`, `cx(...)`, `esc` (chỉ khi tự ghép HTML) |
| `lib/form.js` | `formData(form)` = `App.form` cũ (checkbox -> bool, number -> số/null, multiple -> mảng, radio đúng); `readAsDataUrl(file)`, `readAsText(file)` |
| `lib/download.js` | `downloadUrl(url, tênMặcĐịnh)` tải tệp từ API (hiểu cả JSON `{ filename, csv }`); `saveFile(tên, nộiDung, type)`; `saveCsv(tên, rows)`; `blobUrl(url)` xem ảnh/PDF cần cookie |
| `lib/print.js` | `printHtml(tiêuĐề, bodyHtml, { css, features })` mở cửa sổ in. **Mọi dữ liệu trong bodyHtml qua `esc()`** |

### 2.2 Thành phần (`web/src/ui/index.js`)

| Thành phần | Ghi chú |
|---|---|
| `Button` | `variant="pri" \| "danger" \| "ghost"`, `icon`, `busy`, `iconOnly` (+ `title` bắt buộc), `type` mặc định `"button"` (form gửi: `type="submit"`) |
| `Card` | `title`, `icon`, `actions` (nút bên phải tiêu đề) |
| `Table` | `columns=[{ key, label, render(row,i), num, className, width }]`, `rows`, `rowKey`, `empty` (chuỗi hoặc phần tử), `onRowClick`, `rowClass`, `foot` |
| `Field` | nhãn + ô: `<Field label="Họ tên" hint=".." error=".."><input name="full_name" /></Field>`; đặt trong `FormGrid`, `Row` hoặc `form.toolbar` |
| `Select` | `options=[[v, nhãn]] \| [{ value, label }] \| { v: nhãn }`, `placeholder` (= lựa chọn rỗng đầu tiên) |
| `Modal` | `<dialog>` gốc: `open`, `title`, `icon`, `onClose`, `footer`, `size="wide" \| "full"` |
| `Tabs` | `tabs=[{ key, label, icon, badge }]`, `value`, `onChange` |
| `Async` | `<Async state={useApi(...)}>{(data) => ...}</Async>`: đang tải / lỗi + thử lại / nội dung |
| `Tag` | `tone="ok" \| "warn" \| "bad"` |
| `Stats` + `Stat` | ô số liệu: `label`, `value`, `icon`, `hint`, `onClick` |
| `Empty`, `Loading`, `ErrorBox`, `Toolbar`, `Row`, `FormGrid`, `Muted`, `Money`, `Icon` (`name`, `size`), `Logo` | |
| `toast(msg, isErr)` | thông báo góc màn hình |
| `confirmBox(msg, { danger, okText, title })` | thay `confirm()`: `if (!(await confirmBox('Xóa?', { danger: true }))) return;` |
| `promptBox(msg, { required, multiline, value, type, placeholder, pattern })` | thay `prompt()`: trả chuỗi đã trim hoặc `null` khi Hủy |

Icon: chỉ dùng tên có sẵn trong `web/src/ui/icons.js` (không sửa tệp đó). Cần icon mới: dùng icon gần nghĩa, ghi đề xuất.

### 2.3 Đổi từ kiểu cũ sang React

| Cũ | Mới |
|---|---|
| `el.innerHTML = \`...\`` + `addEventListener` | JSX + `onClick` / `onSubmit` / `onChange` |
| `App.api(u, m, b)` | `api(u, m, b)`; tải danh sách: `useApi(u)` |
| `App.form(f)` | `formData(e.currentTarget)` trong `onSubmit` (ô không điều khiển, `defaultValue`) hoặc `useState` khi giao diện phụ thuộc giá trị đang gõ |
| `render()` gọi lại sau khi lưu | `reload()` của `useApi`, hoặc `useAction(fn, { after: reload })` |
| `App.go('hr_adjust')` để vẽ lại | đổi state / `reload()`. Chuyển trang khác: `go('khóa', { id })` |
| Trạng thái gắn vào `App.hrMonth`, `App.crmOpen`... | `useState` trong trang; muốn giữ khi tải lại trang: `params` (`go(khóa, { month })`) hoặc `useStored` |
| `confirm()` / `prompt()` | `await confirmBox()` / `await promptBox()` |
| `App.toast(m, true)` | `toast(m, true)` (lỗi API đã tự toast, đừng báo lặp) |
| `App.empty(t, icon)` | `<Empty text=".." icon=".." />` |
| `App.icon('x', 16)` | `<Icon name="x" size={16} />` (nút: `<Button icon="x">`) |
| `App.esc(s)` trong HTML | không cần (JSX tự thoát). Chỉ dùng `esc` trong `printHtml` |
| `window.DL`, tệp phụ `dl_common.js` | `import` từ thư mục nhóm (`pages/delivery/common.jsx`) |
| `setInterval` | `useInterval(fn, ms)` (tự dừng khi rời trang) |
| `<dialog>` tự tạo | `<Modal>` |
| `style="..."` | `style={{ ... }}` hoặc CSS module `pages/<nhóm>/x.module.css` (`import s from './x.module.css'`) |
| `location.href = '/api/...csv'`, `<a href=/api/.. download>` | giữ `<a href download>` được (cùng cookie), hoặc `downloadUrl(u, tên)` |
| `innerHTML = svg từ máy chủ` (QR...) | `<div dangerouslySetInnerHTML={{ __html: svg }} />` **chỉ** cho SVG do máy chủ tạo; ghi chú lý do |
| `navigator.mediaDevices`, canvas | `useRef` + `useEffect`, nhớ dừng camera (`track.stop()`) khi đóng/rời trang |

Quy tắc khác:
- `dangerouslySetInnerHTML` chỉ cho SVG/HTML do máy chủ tạo sẵn, không bao giờ cho dữ liệu người dùng nhập.
- Không `onclick="..."` trong chuỗi, không `eval`, không script nội tuyến (CSP chặn).
- Không lưu dữ liệu bệnh nhân vào `localStorage` (trừ chức năng ngoại tuyến đã có ở trang cũ, giữ đúng như cũ).
- Phân quyền: ẩn nút theo vai trò như trang cũ, nhưng máy chủ mới là nơi chặn thật; đừng bỏ kiểm tra nào của trang cũ.
- Chữ trên giao diện: tiếng Việt có dấu, giữ đúng câu chữ trang cũ (kể cả ghi chú pháp lý).
- Mỗi trang phải dùng được trên điện thoại 390 px (bảng nằm trong `.table-wrap` đã tự cuộn ngang).
- Không `console.log` thừa. Không để cảnh báo key của React (`key` cho mọi danh sách).

## 3. Kiểm tra (bắt buộc trước khi báo xong)

Mỗi nhóm dùng thư mục riêng `%KIROCREW_SCRATCH%\react-<mã nhóm>\` (biến môi trường `$env:KIROCREW_SCRATCH`).
**Không** chạy `npm run build` vào `web/dist`, **không** dùng máy chủ ở cổng 3000 (máy chủ thật của người dùng).

1. Dựng + mở từng trang bằng mọi vai trò có quyền (máy chủ tạm, dữ liệu mẫu riêng, cổng trống):
   ```powershell
   node scripts/ui-check.js --build --pages k1,k2,k3 --out "$env:KIROCREW_SCRATCH\react-<mã>\check"
   ```
   `--pages` chỉ đưa trang của bạn vào bản dựng (trang nhóm khác đang viết dở không làm hỏng bản dựng của bạn).
   Không có `--users`: chạy 14 tài khoản mẫu (chu_pk, admin_kv1, quanly_kv1, bacsi_kv1, dieuduong_kv1, ktv_kv1, tieptan_kv1,
   duocsi_kv1, thungan_kv1, ketoan_kv1, nhansu_kv1, giaohang_kv1, doitac_nhathuoc, doitac_vanchuyen), mỗi tài khoản mở các
   trang mình có quyền. Yêu cầu: mọi trang của bạn `react`, **0 LỖI** (console, trang hỏng, thông báo lỗi đỏ khi vừa mở
   trang, API 400 / 5xx / 404 "Không có API này"). Dòng "chú ý" (401/402/403/409, 404 có lý do) phải giải thích được.
   Trang cũ báo lỗi đỏ khi mở (vd. gọi API mà vai trò đó không được phép, "Không có quyền") thì bản React phải xử lý êm:
   chỉ gọi API khi vai trò có quyền như máy chủ quy định (đọc `roles` của route ở `modules/*.js` / `docs/phan-quyen.md`),
   hoặc gọi `{ quiet: true }` và hiện ghi chú ngay trong trang.
   Máy chủ tạm luôn có dữ liệu mẫu chung `scripts/ui-seed/*.js` (vd. hồ sơ nhân viên liên kết tài khoản Khu vực 1).
   Không thêm tệp vào `scripts/ui-seed/`; dữ liệu riêng của nhóm: `scripts/ui-flows/<mã>-seed.js` + `--seed`.
2. Thử tương tác thật: viết `scripts/ui-flows/<mã>.js` (xem `scripts/ui-flows/auth.js`), mỗi chức năng chính một `step`
   (thêm, sửa, lọc, duyệt, in, tải...). Cần dữ liệu thì tạo bằng API ngay trong kịch bản
   (`await B.ev("fetch('/api/...', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'clinic' }, body: JSON.stringify({...}) }).then(r => r.json())")`)
   hoặc `--seed tệp.js`. Chạy:
   ```powershell
   node scripts/ui-check.js --build --pages k1,k2 --users none --flow scripts/ui-flows/<mã>.js --out "$env:KIROCREW_SCRATCH\react-<mã>\flow"
   ```
3. Xem ảnh chụp (thư mục `shots`) của vài trang chính, cả `--mobile` cho trang dùng trên điện thoại; sửa chỗ vỡ bố cục.
4. Sửa kiểm thử máy chủ (nếu bảng phân công giao): `node --test --no-warnings tests/<tệp>.test.js`.

Tham số khác của `scripts/ui-check.js`: đọc đầu tệp. `--keys` giới hạn trang mở, `--users a,b`, `--mobile`, `--full`,
`--platform` (cổng nền tảng), `--urls` (trang công khai), `--entries` (trang HTML cần dựng), `--require-react`.

## 4. Báo cáo

Viết `docs/react/<mã nhóm>.md` (tiếng Việt, ngắn):
- Bảng trang: khóa | xong/chưa | ghi chú khác trang cũ (nếu có).
- Kết quả kiểm tra: số trang, số lỗi, số bước kịch bản đạt; đường dẫn report.json.
- API lỗi/thiếu thấy được (đường dẫn, trạng thái, đề xuất sửa máy chủ).
- Đề xuất đưa vào `ui/` dùng chung (nếu có).
Tin nhắn cuối: tóm tắt 5–10 dòng + đường dẫn báo cáo.

## 5. Điểm dừng

Xong khi mọi trang được giao có bản React, kiểm tra mục 3 đạt, báo cáo đã viết.
Thứ tự ưu tiên: (1) chuyển đủ chức năng mọi trang, (2) kiểm tra + sửa lỗi, (3) làm đẹp.
Quá 150 phút: dừng, báo phần đã xong (trang chưa xong vẫn chạy bản cũ, không hỏng gì) — **không để tệp trang viết dở
làm hỏng bản dựng**: trang chưa dựng được thì đổi tên tạm thành `<khóa>.wip.jsx` (không được quét) và ghi vào báo cáo.

## 6. Tài khoản mẫu

Mật khẩu chung `Demo@12345`, phòng khám `PK001` (gói pro, 3 khu vực; liên khu vực 1-2: bệnh nhân + bệnh án, 2-3: kho thuốc).
`PK002:chu_pk2`, `PK002:bacsi_pk2`, `PK002:tieptan_pk2` (gói standard). Cổng nền tảng: `sysadmin`.
Vai trò: owner, admin (quản trị khu vực), manager, doctor, nurse, technician, receptionist, pharmacist, cashier, accountant,
hr, shipper, partner (`partner_type`: buyer, logistics...). Ma trận quyền: `docs/phan-quyen.md`.

## 7. Phân công

| Mã | Trang (khóa menu) | Thư mục riêng | Việc thêm |
|---|---|---|---|
| R1 | patients, patients_import, register, appointments, appointments_report, followups, followups_recall, queue, queue_rooms, queue_kiosks, queue_scan | `pages/reception/` | |
| R2 | 4 trang công khai: `web/modules/queue_kiosk.html`, `queue_track.html`, `queue_tv.html`, `reception_booking.html` (giữ đúng đường dẫn, tham số `?k=`, `?t=`, `?clinic=`, `?room=`, `?layout=`) | `src/standalone/` | sửa `tests/reception.test.js` (đoạn đọc `reception_booking.html`: kiểm tra mã nguồn React có `consent_version`) |
| C1 | clin_exam, clin_orders, clin_templates, clin_sign, clin_breakglass | `pages/clinical-exam/` | |
| C2 | clin_records, clin_dental, clin_imaging, clin_lab, clin_offline, clin_reports, clin_national | `pages/clinical/` | |
| P1 | ph_stock, ph_suppliers, ph_drugs, ph_returns_in, ph_reports | `pages/pharmacy-stock/` | |
| P2 | ph_retail, ph_dispense, ph_rxship, ph_insurance, ph_lab, ph_referral, ph_partners, ph_commission | `pages/pharmacy/` | |
| D | dl_dispatch, dl_ship, dl_partner, dl_proofs, dl_config (+ mã chung dl_common, dl_mobile), ph_b2b, ph_ptl_shop, ph_ptl_orders, ph_ptl_debt | `pages/delivery/` | |
| F1 | fin_billing, fin_services, fin_cashbook, fin_cod, fin_dashboard | `pages/billing/` | sửa `tests/finance.test.js` TH-4 (kiểm tra mẫu in phiếu thu trong mã React dùng `esc(i.name)`) |
| F2 | fin_ledger, fin_claims, fin_invoices, fin_reports | `pages/finance/` | |
| H1 | hr_employees, hr_org, hr_contracts, hr_offboard, hr_recruit, hr_training, hr_portal, hr_reports | `pages/hr-people/` | |
| H2 | hr_payroll, hr_adjust, hr_shifts, hr_timesheet, hr_attendance, hr_kpi | `pages/hr-pay/` | |
| CRM | crm_customers, crm_campaigns, crm_feedback | `pages/crm/` | |
| A1 | adm_users, adm_permissions, adm_links, adm_branches, adm_security, adm_settings, adm_backup (adm_audit, adm_regions đã có mẫu) | `pages/admin/` | sửa `tests/admin.test.js` (kiểm tra `web/src/pages/adm_permissions.jsx` thay cho tệp cũ) |
| A2 | adm_dashboard, adm_reports, adm_integrations, adm_privacy, sub_billing | `pages/admin-reports/` | |
| PL | cổng `/platform`: `web/platform.html`, `src/platform/main.jsx`, khung riêng (đăng nhập sysadmin + 2FA bắt buộc, menu 6 mục), trang `src/platform/pages/<khóa>.jsx`: tenants (+ chi tiết `#tenant/<MÃ>`), billing, plans, report, audit, account | `src/platform/` | dùng lại `shell/auth/index.jsx` (LoginForm, OtpForm, PasswordForm, TotpSetup, BackupCodes), `configureApi({ clinicHeader: false })`, `styles/platform.css`; trang bọc `<div data-page="<khóa>">`; nút menu `#nav button[data-k]` (ui-check `--platform` dựa vào đó). Kiểm tra: `--build --entries platform --users none --platform` |

Một trang có ở nhiều vai trò (vd. `adm_users` của chủ và quản trị khu vực) phải đúng cho từng vai trò như trang cũ.
