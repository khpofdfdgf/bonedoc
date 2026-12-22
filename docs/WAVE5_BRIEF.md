# ĐỢT 5 — App điện thoại cho ĐỐI TÁC: đối tác CĐHA (CT, MRI) và bác sĩ đọc phim, đối tác mua thuốc, giao hàng

Ngày: 22/12/2026. Chủ dự án yêu cầu: "làm giao diện cho đối tác nữa, thêm giao diện cho role đối tác CT và bác sĩ CT".
Đợt 4 đã có khung app điện thoại `/m` cho nhân viên; đối tác chưa có app. Đợt này: mỗi loại đối tác có app riêng trong `/m`,
và đối tác CĐHA tách 2 vị trí: **tiếp nhận / KTV chụp** (tải ảnh) và **bác sĩ đọc phim** (đọc ảnh, viết và KÝ báo cáo bằng tài khoản có CCHN).
Bác sĩ của phòng khám có quyền đọc CĐHA (`clinical.imaging_report`) cũng dùng app Đọc phim cho chỉ định nội bộ.
5 nhóm chạy SONG SONG trên cùng thư mục `U:\baichientruong`.

**Đọc trước, bắt buộc:** `docs/WAVE4_BRIEF.md` mục 0 (môi trường, lệnh), 2 (nguyên tắc), 4 (khung `/m`, thư viện màn hình, outbox, máy quét,
kiểm thử, camera giả), 6.1 (nguồn tin đẩy). Những phần đó áp dụng nguyên cho đợt này. Rồi đọc mục 1-4 dưới đây, mục 5 của nhóm mình, hợp đồng mục 6, tệp cấm mục 7.

---

## 1. Các nhóm

| Mã | App (`/m`) | Ai dùng | Phạm vi |
|---|---|---|---|
| **CT** | `cd` Ca chụp | đối tác `imaging`, mọi vị trí | Danh sách ca, quét phiếu hẹn (`CDHA:<mã ca>`), nhận diện người bệnh, hẹn giờ, bắt đầu chụp, tải ảnh/PDF từ điện thoại, xem ảnh, đối soát; tin đẩy "Có ca chụp mới" |
| **DPS** | (máy chủ + bản máy tính) | — | Vị trí đối tác CĐHA trong `modules/imaging.js`: bác sĩ đọc phim KÝ báo cáo bằng tài khoản (họ tên + CCHN lấy từ tài khoản, mã băm + chữ ký mô phỏng), tiếp nhận chỉ nộp được khi có PDF kết quả của trung tâm; danh sách chờ đọc; mẫu báo cáo; phòng khám trả ca để sửa; trang máy tính của đối tác + phòng khám; tin đẩy "Có ca chờ đọc", "Ca bị trả lại" |
| **DPM** | `dp` Đọc phim | đối tác `imaging` vị trí `doctor`; bác sĩ phòng khám có `clinical.imaging_report` | Danh sách chờ đọc (2 nguồn: ca đối tác, chỉ định nội bộ), xem ảnh toàn màn hình, viết báo cáo theo mẫu, nguy kịch, lưu nháp (lưu được khi mất mạng), ký và nộp / duyệt, đã đọc |
| **MT** | `mt` Mua thuốc | đối tác `buyer` | Danh mục, giỏ, đặt hàng, đơn hàng + giao hàng + phiếu giao, công nợ + hóa đơn; tin đẩy đổi trạng thái đơn |
| **GH** | `gh` Giao hàng | nhân viên `shipper` + đối tác `logistics` | Đơn cần giao, nhận hàng (mã niêm phong, giữ lạnh), gửi mã nhận hàng, giao thành công (ảnh camera, chữ ký, OTP, thu hộ), giao không thành công, thu hộ + nộp tiền, đã giao; tin đẩy "Có đơn giao mới" |

Không làm đợt này: một tài khoản đối tác cho nhiều phòng khám (mỗi phòng khám vẫn tạo tài khoản riêng: ghi vào báo cáo nếu thấy vướng),
cổng cho đối tác bảo hiểm/xét nghiệm/công ty/nhà cung cấp, ký số thật (chỉ chữ ký mô phỏng như bản máy tính), app gốc.

## 2. Nguyên tắc bắt buộc (thêm vào WAVE4_BRIEF mục 2)

1. **Đối tác chỉ thấy dữ liệu của chính đối tác.** Máy chủ lọc theo `q.user.partner_id` (+ `partner_type`); KHÔNG nhận mã đối tác từ trình duyệt.
   Ca/đơn của đối tác khác trả 404 như không tồn tại. Vị trí (`q.user.partner_role`) kiểm tra ở MÁY CHỦ; giao diện chỉ ẩn nút.
2. **Ký báo cáo y khoa** chỉ bằng tài khoản người hành nghề: bác sĩ đọc phim của đối tác (vị trí `doctor`, có CCHN) hoặc bác sĩ phòng khám có
   `clinical.imaging_report` (đã có ở `modules/clinical/wave2.js`). Họ tên + CCHN trên báo cáo lấy từ TÀI KHOẢN, không gõ tay.
   Báo cáo đã ký/nộp không sửa trực tiếp (phòng khám trả ca về để sửa, có lý do, có nhật ký).
3. **Nhận diện người bệnh 2 yếu tố** ở mọi màn hình chi tiết (họ tên + ngày/năm sinh + mã ca hoặc mã bệnh nhân) — cả CT khi bệnh nhân đến chụp,
   bác sĩ đọc phim trước khi ký, người giao hàng trước khi giao (tên người nhận + mã đơn + mã nhận hàng).
4. **Tối thiểu dữ liệu.** Người giao hàng không thấy chẩn đoán, tên thuốc (chỉ mã gói, người nhận, địa chỉ, SĐT, tiền thu hộ, lưu ý giữ lạnh).
   Đối tác mua thuốc chỉ thấy đơn/công nợ của mình. Đối tác CĐHA thấy đúng phần phòng khám đã gửi (đồng ý `cdha-1`).
5. **Tin đẩy tới đối tác** chỉ theo danh sách người nhận cụ thể (`users: [id]`), không bao giờ theo vai trò (mục 6.2). Tin trung tính như đợt 4.
6. Đọc phim trên điện thoại: màn hình không chuyên dụng. Màn hình đọc ghi rõ một dòng nhắc "Đọc trên điện thoại: chỉ dùng khi màn hình đủ sáng,
   phóng to đủ; ca khó hãy đọc trên máy trạm" (không chặn). Ghi vào báo cáo nhóm phần pháp lý cần luật sư xem.

## 3. Phần nền ĐÃ CÓ (điều phối viên làm, đừng viết lại)

### 3.1 Vị trí trong đối tác (`core/accounts.js`, `core/app.js`, `core/db.js`)
- Cột `users.partner_role`. Bảng `PARTNER_ROLES` (xuất từ `core/accounts.js`):
  `imaging: { staff: { label: 'Tiếp nhận, kỹ thuật viên chụp' }, doctor: { label: 'Bác sĩ đọc phim (chẩn đoán hình ảnh)', license: true } }`.
  Loại đối tác khác: không chia vị trí (`partner_role = null`).
- `q.user.partner_role` = vị trí HIỆU LỰC (`partnerRoleOf(u)`): null với nhân viên/loại không chia; tài khoản cũ chưa có vị trí -> vị trí đầu ('staff').
  Trong SQL tự viết: `COALESCE(u.partner_role, 'staff')` với đối tác imaging.
- Tạo/sửa tài khoản (`POST/PUT /api/users`, admin): `partner_role` hợp lệ theo loại; vị trí `license` bắt buộc `practice_license_no` (CCHN). Trang `adm_users` có ô chọn vị trí + ô CCHN.
- `/api/me`: `user.partner_role`, `user.practice_license_no`, `user.partner_id`, `user.partner_type`; `partner_types`, `partner_roles` (nhãn). Trang React: `useSession().partnerRoles`.
- Menu bản máy tính có thể khai báo `partner_roles: ['doctor']` (lọc theo vị trí). 2FA bắt buộc (khi chạy thật) thêm bác sĩ đọc phim của đối tác.

### 3.2 App đối tác trong `/m` (`web/src/staff/apps.js`, cố định; cần đổi tab thì đề xuất)
| App | Ai | Tab |
|---|---|---|
| `dp` Đọc phim | nhân viên `doctor` + quyền `clinical.imaging_report`; đối tác `imaging` vị trí `doctor` | `dp_work` Chờ đọc, `dp_done` Đã đọc, `me` |
| `cd` Ca chụp | đối tác `imaging` (mọi vị trí) | `cd_cases` Ca chụp, `cd_scan` Quét phiếu, `cd_stats` Đối soát, `me` |
| `mt` Mua thuốc | đối tác `buyer` | `mt_shop` Đặt hàng, `mt_orders` Đơn hàng, `mt_debt` Công nợ, `me` |
| `gh` Giao hàng | nhân viên `shipper`; đối tác `logistics` | `gh_list` Cần giao, `gh_cod` Thu hộ, `gh_done` Đã giao, `me` |

Bác sĩ đọc phim của đối tác: app mặc định `dp`, đổi được sang `cd`. Bác sĩ phòng khám: mặc định `bs`, đổi được sang `dp`.
Màn hình xuất `export const roles = [...]` chỉ dùng cho nhân viên; màn hình của đối tác tự kiểm `me.user.kind === 'partner'` / `partner_type` /
`partner_role` khi cần (máy chủ vẫn chặn). Màn hình Tôi đã hiện "loại đối tác · vị trí".

### 3.3 Thông báo đẩy cho đối tác (`modules/push.js`, `core/app.js`)
Đối tác đăng ký được máy (`/api/push/*` đã mở cho đối tác). `ctx.services.push.toUsers([id], msg)` và nguồn tin trả `users` gửi được tới đối tác;
`toRoles` và `roles` trong nguồn tin KHÔNG BAO GIỜ tới đối tác. Nguồn `bs_critical` chỉ báo tin có tiền tố `[NGUY KỊCH]` (lab_critical hoặc imaging_ext nguy kịch);
tin imaging_ext thường đi nguồn mới `bs_imaging` ("Có kết quả mới").

### 3.4 Dữ liệu mẫu, kiểm thử
- Tài khoản mẫu PK001 (mật khẩu `Demo@12345`): `doitac_cdha` (CĐHA, vị trí staff), **`bsdoc_cdha`** (CĐHA, vị trí doctor, CCHN `CCHN-CDHA-0001`, cùng đối tác `DT-CDHA`),
  `doitac_nhathuoc` (buyer), `doitac_vanchuyen` (logistics), `giaohang_kv1` (shipper), `bacsi_kv1` (bác sĩ, có `clinical.imaging_report` mặc định), `ktv_kv1`.
  `ui-check` mặc định và phần `mobile` của `test-all` có thêm `bsdoc_cdha`.
- Kịch bản: `scripts/ui-flows/_lib/staff.js` dùng được cho tài khoản đối tác (`ST.login(B, base, login, 'bsdoc_cdha')`). Mẫu: `scripts/ui-flows/m0.js`.
- Tạo dữ liệu cho kịch bản: xem `scripts/ui-flows/cdha.js` (+ seed của nó nếu có) cho ca CĐHA, `scripts/ui-flows/p1.js`/`p2.js` cho đơn mua thuốc đối tác,
  `scripts/ui-flows/d.js` cho đơn giao. Seed nhóm: `scripts/ui-flows/m<nhóm>-seed.js` (gọi API bằng `login(user)`, hoặc ghi thẳng CSDL tạm như `padk-seed.js`).
- Kiểm thử máy chủ: `tests/helper.js` (một phòng khám; tạo đối tác: `POST /api/users` với `kind: 'partner'`, `partner_type`, `partner_id`, `partner_role`,
  `practice_license_no` bằng `t.admin`, rồi đăng nhập + đổi mật khẩu — mẫu `partner()` trong `tests/partner-roles.test.js`).

## 4. Lệnh (như WAVE4_BRIEF mục 0)
Dựng + kịch bản 390 px của nhóm (lọc màn hình để màn hình dở của nhóm khác không làm hỏng bản dựng):
`$env:WEB_STAFF_SCREENS='me,<khóa màn hình của nhóm>'; Start-Process node -ArgumentList '--no-warnings','scripts/ui-check.js','--build','--entries','staff,index','--users','none','--seed','scripts/ui-flows/m<nhóm>-seed.js','--flow','scripts/ui-flows/m<nhóm>.js','--out',"$env:KIROCREW_SCRATCH\w5-<NHÓM>\flow" -WorkingDirectory U:\baichientruong -RedirectStandardOutput "$env:KIROCREW_SCRATCH\w5-<NHÓM>\flow.log" -RedirectStandardError "$env:KIROCREW_SCRATCH\w5-<NHÓM>\flow.err" -PassThru -Wait -NoNewWindow`
DPS kiểm trang máy tính: `... ui-check.js --build --pages img_ptl_orders,img_ptl_stats,img_orders --users doitac_cdha,bsdoc_cdha,bacsi_kv1 --require-react --out ...` (thêm `--width 390 --height 844`).
Kiểm thử toàn bộ: `$f = Get-ChildItem tests\*.test.js | % FullName; node --test --no-warnings @f` (hiện 667/667 đạt). Không chạy `scripts/test-all.js`, không mở cổng 3000, không `git commit`.

## 5. Các nhóm (tệp nhóm được sửa; mọi đường dẫn trong `U:\baichientruong`)

### 5.1 CT — app Ca chụp (đối tác CĐHA, tiếp nhận / KTV)
**Tệp:** `web/src/staff/screens/{cd_cases, cd_case, cd_scan, cd_stats}.jsx` (+ chi tiết tiền tố `cd_`), `web/src/staff/cd/*` (CSS `cd.css`, lớp `cd-`),
`modules/push/sources/cd.js`, `tests/m-cd.test.js`, `scripts/ui-flows/mcd.js` + `mcd-seed.js`, `docs/wave5/CT.md`.
API (đọc `modules/imaging.js` phần "cổng đối tác"): `/api/imaging/ptl/orders` (+`?status=&q=`), `/orders/:id`, `/lookup?code=`, `/orders/:id/status`
(scheduled + `scheduled_at`, in_progress + `performed_at`), tải lên theo phần `/orders/:id/files` -> `PUT /files/:id/parts/:n` (base64, ≤ 1 MB) -> `/files/:id/complete`,
`/files/:id/delete`, `/orders/:id/series` (cho `DicomViewer`), `/stats?month=`. Dùng lại được `web/src/pages/imaging/*` (Uploader...) bằng import, KHÔNG sửa.
- `cd_cases` (tab): chip trạng thái (Mới, Đã hẹn, Đang chụp, Chờ đọc/Đã nộp, Hoàn tất, Hủy), tìm mã/tên; mỗi dòng: mã ca, họ tên + năm sinh, loại + vùng chụp,
  ưu tiên (Khẩn nổi bật), cản quang, giờ hẹn, số ảnh; làm mới 30 giây. Trường mới của DPS (`ready_images`, `report_state`...) có thì dùng, chưa có thì tự tính.
- `cd_case?id=`: nhận diện 2 yếu tố + **lưu ý an toàn** (dị ứng cản quang, thai kỳ) nổi bật, thông tin lâm sàng ngắn; hẹn giờ (chọn ngày giờ), "Bắt đầu chụp"
  (hỏi xác nhận đúng người), tải ảnh từ điện thoại (nhiều tệp DICOM/JPG/PNG, chụp ảnh bằng camera `accept="image/*" capture="environment"`, PDF kết quả),
  tiến độ, thử lại, cảnh báo lệch thông tin bệnh nhân; danh sách tệp, xóa tệp (hỏi lại); xem ảnh toàn màn hình (`web/src/ui/dicom/DicomViewer.jsx`);
  trạng thái báo cáo (chờ bác sĩ đọc / đã nộp / bị trả lại + lý do). KHÔNG có viết/ký báo cáo ở app này (app `dp` hoặc bản máy tính).
- `cd_scan` (tab): `Scanner` đọc QR phiếu hẹn (`CDHA:<mã ca>`, mã ca dạng `CD-XXXXXXXX`) hoặc gõ mã -> `/lookup` -> mở `cd_case`; mã của đối tác khác/không có -> báo rõ.
- `cd_stats` (tab): đối soát theo tháng (số ca, theo loại, tiền đối tác), danh sách ca đã nộp/nhận.
- Nguồn tin đẩy `cd_new`: ca mới gửi tới đối tác (`img_ext_orders.id`) -> mọi tài khoản đối tác imaging của đúng `partner_id` đang hoạt động
  (mục 6.2), "Có ca chụp mới", `ref '#cd_cases'`, `quiet` 300; ca Khẩn `urgent`.
- Xong khi: kịch bản `mcd.js` 390 px (seed: phòng khám gửi 2 ca cho `DT-CDHA`, một ca khẩn) -> `doitac_cdha` thấy ca -> gõ mã ở `cd_scan` -> mở đúng ca ->
  hẹn giờ -> bắt đầu chụp -> tải 2 tệp DICOM (`tests/fixtures/dicom.js`) + 1 ảnh -> xem ảnh -> đối soát; kiểm thử nguồn tin `cd.js`. 0 LỖI, ảnh chụp.

### 5.2 DPS — máy chủ + bản máy tính cho đọc phim và ký báo cáo
**Tệp:** `modules/imaging.js` (+ `modules/imaging/*` thêm tệp), `web/src/pages/img_ptl_orders.jsx`, `web/src/pages/img_ptl_stats.jsx`, `web/src/pages/img_orders.jsx`,
`web/src/pages/imaging/*`, `modules/push/sources/dp.js`, `tests/imaging-partner.test.js` (sửa theo luật mới), `tests/m-dps.test.js`, `scripts/ui-flows/cdha.js`
(sửa theo luật mới) + `scripts/ui-flows/cdha*-seed.js`, `docs/modules/imaging.md`, `docs/wave5/DPS.md`, `docs/legal-keys/wave5_dps.json`.
- Làm đúng hợp đồng mục 6.1 (các nhóm CT, DPM dùng). Cột mới thêm bằng `ALTER TABLE ... ADD COLUMN` trong `migrate` (kiểm `db.hasColumn`).
- Vị trí: `staff` làm mọi việc của cổng cũ trừ ký; nộp kết quả (`/submit`) chỉ khi có tệp `report_pdf` sẵn sàng (kết quả đã ký từ hệ thống của trung tâm) + nhập lại
  họ tên/CCHN bác sĩ + mô tả/kết luận (`report_source = 'pdf'`). `doctor` làm mọi việc của staff + lưu nháp + **ký và nộp** (`/sign`): họ tên, CCHN từ tài khoản
  (thiếu CCHN -> 409), `read_by`, `read_at`, `sign_hash` (SHA-256 của mã ca + mã bệnh nhân + mô tả + kết luận + nguy kịch + người ký + CCHN), `signature`
  mô phỏng như `approveImaging` ở `modules/clinical/wave2.js` (ghi rõ "chữ ký mô phỏng"), `report_source = 'doctor'`. Nháp của bác sĩ khác: 409 trừ khi `take_over: true` (có nhật ký).
- Nguy kịch: tin `clinical_alerts` 'imaging_ext' GIỮ tiền tố `[NGUY KỊCH]` (nguồn đẩy `bs_critical` dựa vào đó); `critical_note` (đã báo cho ai, lúc nào) bắt buộc khi nguy kịch.
- Phòng khám trả ca về sửa: `POST /api/imaging/orders/:id/return` {reason ≥ 5 ký tự} (doctor, technician; ca `submitted`; người xem được ca) -> `in_progress`,
  báo cáo thành nháp, `returned_at`, `return_reason`, nhật ký; đối tác thấy lý do. Ca `completed` không trả về.
- Bản máy tính: `img_ptl_orders` của đối tác theo vị trí (staff: tải ảnh + "Nộp kết quả từ hệ thống của trung tâm" cần PDF; doctor: viết theo mẫu, nguy kịch,
  ký và nộp, tên + CCHN chỉ đọc); `img_orders` của phòng khám: người ký, CCHN, mã băm, nguồn kết quả, nút "Trả về đối tác sửa".
- Nguồn tin đẩy `dp.js`: `dp_ready` ca có ảnh sẵn sàng mới (mốc `img_ext_files.id`, chỉ ca còn mở) -> bác sĩ đọc phim của đúng đối tác, "Có ca chờ đọc", `ref '#dp_work'`,
  ca Khẩn `urgent`; `dp_returned` ca bị trả về -> mọi tài khoản của đối tác đó, "Có ca cần sửa kết quả" (mốc: tự chọn cột/bảng có id tăng, vd. nhật ký trả ca).
- Xong khi: kiểm thử máy chủ đủ luật (staff không ký 403, staff nộp thiếu PDF 400, bác sĩ thiếu CCHN 409, tên/CCHN không gõ tay được, nháp người khác 409,
  nguy kịch cần `critical_note`, trả ca, cô lập giữa đối tác, đối tác khác 404, nhật ký), `imaging-partner.test.js` + `cdha.js` đạt theo luật mới, trang máy tính 0 LỖI
  với `doitac_cdha`, `bsdoc_cdha`, `bacsi_kv1` (cả 390 px).

### 5.3 DPM — app Đọc phim (điện thoại)
**Tệp:** `web/src/staff/screens/{dp_work, dp_read, dp_done}.jsx` (+ chi tiết `dp_`), `web/src/staff/dp/*` (CSS `dp.css`, lớp `dp-`; phần thuần `dp/*.js` để kiểm thử node),
`tests/m-dpm.test.js`, `scripts/ui-flows/mdp.js` + `mdp-seed.js`, `docs/wave5/DPM.md`.
Hai nguồn, chọn theo `me.user.kind`:
- **Đối tác** (`bsdoc_cdha`): hợp đồng mục 6.1 (DPS đang làm song song: chưa có route thì báo "Đang cập nhật" êm, không lỗi console; khi có thì dùng đúng hợp đồng).
- **Nội bộ** (`bacsi_kv1`): route có sẵn `GET /api/clinical/imaging/reports?status=pending|draft|approved`, `GET/POST /api/clinical/imaging/:id/report`
  (`template_key`, `description` 5-4000, `conclusion` 3-2000; báo cáo `draft`), `POST /api/clinical/imaging/:id/approve` (duyệt + ký mô phỏng; cần CCHN, chứng thư mô phỏng),
  `GET /api/clinical/imaging/templates`, ảnh: `studies` trong báo cáo (đính kèm DICOM/JPG: `/api/clinical/attachments/:id/download`; PACS: liên kết ngoài).
  Chỉ định đã gửi đối tác (`/api/imaging/orders`, cùng `visit_service_id`) KHÔNG hiện ở danh sách nội bộ (lọc ở máy).
- `dp_work` (tab): gộp danh sách, Khẩn/Ưu tiên lên đầu, thời gian chờ, loại + vùng chụp, nhãn nguồn (Đối tác / Nội bộ), nháp của tôi; làm mới 30 giây.
- `dp_read?src=ptl|in&id=`: nhận diện 2 yếu tố, thông tin lâm sàng, lưu ý an toàn; nút xem ảnh toàn màn hình (`DicomViewer`, cử chỉ chạm; dòng nhắc mục 2.6);
  báo cáo: chọn mẫu theo loại chụp, mô tả, kết luận, nguy kịch (bật thì bắt buộc ghi đã báo cho ai), lưu nháp (`outbox.send` PUT/POST có `key` `dp:<src>:<id>` —
  ghi đè an toàn), **Ký và nộp** (đối tác `/sign`) / **Duyệt và ký** (nội bộ `/approve`) cần mạng, hỏi lại "không sửa được sau khi ký"; ca bị trả về: hiện lý do.
- `dp_done` (tab): đã ký gần đây của tôi (cả 2 nguồn), mã băm rút gọn.
- Xong khi: kịch bản `mdp.js` 390 px (seed: 1 ca đối tác có ảnh DICOM sẵn sàng; 1 chỉ định CĐHA nội bộ có ảnh đính kèm) -> `bsdoc_cdha` đọc, viết theo mẫu, ký và nộp ->
  ca rời "Chờ đọc", có ở "Đã đọc"; `bacsi_kv1` đổi sang app Đọc phim -> đọc chỉ định nội bộ -> duyệt; nguy kịch hỏi ghi chú. 0 LỖI, ảnh chụp.

### 5.4 MT — app Mua thuốc (đối tác `buyer`)
**Tệp:** `web/src/staff/screens/{mt_shop, mt_cart, mt_orders, mt_order, mt_debt}.jsx` (+ `mt_`), `web/src/staff/mt/*` (CSS `mt.css`), `modules/push/sources/mt.js`,
`tests/m-mt.test.js`, `scripts/ui-flows/mmt.js` + `mmt-seed.js`, `docs/wave5/MT.md`. Module mới `modules/m_mt.js` CHỈ nếu API sẵn có không đủ (không menu, chỉ dữ liệu của đúng đối tác).
API (đọc `modules/pharmacy/b2b.js` + trang `web/src/pages/ph_ptl_*.jsx`): `/api/ph/portal/overview|catalog|cart (GET/PUT)|orders (GET/POST)|orders/:id|orders/:id/cancel|debt|invoices|orders/:id/delivery-note`.
Tính năng gói `partner_sales` (thiếu -> 402: hiện thông báo gọn).
- `mt_shop` (tab): tóm tắt (công nợ, hạn mức nếu có), tìm thuốc, thẻ thuốc (tên, hàm lượng, quy cách, giá đối tác, còn hàng), thêm vào giỏ (số lượng theo đơn vị bán),
  nút giỏ có số; `mt_cart`: sửa số lượng, ghi chú, địa chỉ giao (nếu API có), đặt hàng (hỏi lại, cần mạng).
- `mt_orders` (tab) + `mt_order?id=`: trạng thái, dòng thời gian, giao hàng, tải phiếu giao, hủy khi API cho phép.
- `mt_debt` (tab): số dư, quá hạn, hóa đơn (tải về nếu có).
- Nguồn tin đẩy `mt_status`: đơn của đối tác đổi trạng thái (duyệt, từ chối, đóng gói, giao) -> tài khoản buyer của đúng `partner_id`, "Đơn hàng có cập nhật", `ref '#mt_orders'`
  (mốc: id tăng của bảng sự kiện/nhật ký đơn; nếu chỉ có `audit_log` thì dùng `audit_log.id` lọc đúng action/entity).
- Xong khi: kịch bản `mmt.js` 390 px (seed: danh mục + giá đối tác như `p1`/`p2`) -> tìm thuốc -> thêm giỏ -> đặt hàng -> thấy đơn -> (seed/quản lý duyệt) -> trạng thái đổi -> công nợ. 0 LỖI.

### 5.5 GH — app Giao hàng (nhân viên `shipper` + đối tác `logistics`)
**Tệp:** `web/src/staff/screens/{gh_list, gh_order, gh_cod, gh_done}.jsx` (+ `gh_`), `web/src/staff/gh/*` (CSS `gh.css`; bảng ký tên canvas, chụp + nén ảnh),
`modules/push/sources/gh.js`, `tests/m-gh.test.js`, `scripts/ui-flows/mgh.js` + `mgh-seed.js`, `docs/wave5/GH.md`.
API (đọc `modules/delivery/routes.js`, `modules/delivery/lib.js` + trang `web/src/pages/dl_ship.jsx`, `dl_partner.jsx`): `/api/delivery/mine` (đối tác: cũng `/portal/orders`),
`/api/delivery/:id`, `/:id/pickup` (`seal_code`, `cold_ack`), `/:id/otp` (gửi lại mã), `/:id/deliver` (`recipient_name`, `relation`, `photo` ảnh camera hoặc `photo_refused`,
`signature` PNG, `notice_ack`, `otp` 6 số, thu hộ), `/:id/fail` (`reason`, `note`, `photo`), `/api/delivery/cod`, `/cod/handover`, `/config/public`.
- `gh_list` (tab): đơn cần nhận + đang giao, sắp theo giờ hẹn, khu vực, tiền thu hộ, nhãn giữ lạnh; `gh_order?id=`: nhận diện người nhận + mã đơn, địa chỉ (mở bản đồ),
  gọi điện (`tel:`), nhận hàng (quét/gõ mã niêm phong, xác nhận giữ lạnh), gửi mã nhận hàng, giao thành công (thông báo chụp ảnh cho người nhận, chụp ảnh camera nén ≤ giới hạn
  của máy chủ, ký tên trên màn hình, nhập OTP, quan hệ với người bệnh, thu hộ), giao không thành công (lý do, ảnh). Không hiện tên thuốc/chẩn đoán.
- Mất mạng: chỉ xếp hàng `outbox` nếu máy chủ từ chối bản trùng (kiểm tra mã nguồn: giao lần 2 phải trả 409); không thì báo "Cần có mạng". Ghi rõ trong báo cáo.
- `gh_cod` (tab): tiền đang giữ theo ngày, nộp tiền (`/cod/handover`, hỏi lại); `gh_done` (tab): đã giao/không thành công gần đây.
- Nguồn tin đẩy `gh_assigned`: đơn mới giao cho tôi (nhân viên: `assigned_to`; đối tác: `carrier_partner_id` -> tài khoản logistics của đối tác đó), "Có đơn giao mới", `ref '#gh_list'`
  (mốc: id tăng của bảng sự kiện giao hàng).
- Xong khi: kịch bản `mgh.js` 390 px (seed: 1 đơn gán `giaohang_kv1`, 1 đơn gán đối tác `DT-GHN` như `d.js`) -> nhận hàng -> lấy mã OTP (chế độ mô phỏng: đọc từ API mô phỏng
  như `d.js`) -> giao thành công có ảnh (camera giả hoặc tệp) + chữ ký -> thu hộ -> nộp tiền; đối tác `doitac_vanchuyen` thấy đúng đơn của mình. 0 LỖI.

## 6. Hợp đồng

### 6.1 API đọc phim của đối tác (DPS làm trong `modules/imaging.js`; DPM, CT dùng)
- `GET /api/imaging/ptl/orders` (có sẵn) thêm mỗi dòng: `ready_images` (số tệp dicom/image sẵn sàng), `has_report_pdf`, `report_state`
  (`none` | `draft` | `signed` | `pdf` | `returned`), `read_by_name`, `waiting_minutes` (từ lúc có ảnh đầu tiên).
- `GET /api/imaging/ptl/worklist` (vị trí `doctor`; staff 403): ca còn mở có ≥ 1 ảnh sẵn sàng, chưa nộp; Khẩn -> Ưu tiên -> cũ trước;
  mỗi dòng như trên + `draft_by_me` (bool), `draft_by_other` (bool).
- `GET /api/imaging/ptl/orders/:id` (có sẵn) thêm `report: { description, conclusion, critical, critical_note, radiologist_name, radiologist_license, read_by, read_by_name,
  read_at, sign_hash, signature, source, returned_at, return_reason, template_key }`, `can_sign` (doctor + ca mở), `can_submit_pdf` (ca mở + có PDF), `my_role`.
- `GET /api/imaging/ptl/templates?modality=CT` -> `[{ key, label, modality, description, conclusion }]` (lấy từ mẫu báo cáo CĐHA của phòng khám, lọc loại chụp nếu được).
- `POST /api/imaging/ptl/orders/:id/report` {description, conclusion, critical, critical_note, template_key, take_over?} -> `{ ok, report_state: 'draft' }` (lưu nháp, ghi đè an toàn).
- `POST /api/imaging/ptl/orders/:id/sign` (doctor) {description?, conclusion?, critical?, critical_note?} -> `{ status: 'submitted', sign_hash, signature, read_at }`.
  Lỗi: 403 không phải bác sĩ đọc phim; 409 thiếu CCHN / ca không mở / nháp của người khác / còn tệp đang tải; 400 thiếu mô tả, kết luận, `critical_note` khi nguy kịch, chưa có ảnh/PDF.
- `POST /api/imaging/ptl/orders/:id/submit` (có sẵn, đổi luật): staff cần PDF (`report_source='pdf'`); doctor -> 409 "Dùng Ký và nộp".
- Phòng khám: `POST /api/imaging/orders/:id/return` {reason}; `GET /api/imaging/orders/:id` thêm `read_by_name`, `signed`, `sign_hash`, `report_source`, `returned_at`, `return_reason`.

### 6.2 Nguồn tin đẩy tới đối tác (thêm vào WAVE4_BRIEF 6.1)
Đối tác chỉ nhận qua `users: [id]`. Lấy id bằng SQL (chỉ cột id):
`SELECT id FROM users WHERE kind = 'partner' AND active = 1 AND (expires_at IS NULL OR expires_at > ?) AND partner_type = ? AND partner_id = ?`
(+ `AND COALESCE(partner_role, 'staff') = 'doctor'` khi chỉ bác sĩ đọc phim). Mỗi nguồn tự kiểm thử `start`/`scan` bằng `tests/helper.js`.
Tin trung tính, `ref` là màn hình `/m/#...` của app đối tác.

### 6.3 Màn hình
| Nhóm | Màn hình (`web/src/staff/screens/`) |
|---|---|
| Điều phối (có sẵn) | `me` |
| CT | `cd_cases`, `cd_case`, `cd_scan`, `cd_stats` |
| DPM | `dp_work`, `dp_read`, `dp_done` |
| MT | `mt_shop`, `mt_cart`, `mt_orders`, `mt_order`, `mt_debt` |
| GH | `gh_list`, `gh_order`, `gh_cod`, `gh_done` |

## 7. Tệp dùng chung: KHÔNG sửa (trừ chỗ ghi rõ ở mục 5)
Như WAVE4_BRIEF mục 7, cộng: `web/src/staff/apps.js`, `web/src/staff/screens/me.jsx`, các màn hình và thư mục của nhóm đợt 4 (`tt_*`, `bs_*`, `dd_*`, `ktv_*`, `ds_*`, `ql_*`, `scan`),
`modules/push/sources/{tt,bs,dd,ktv,ds,ql}.js`, `modules/push.js`, `modules/push/*.js`, `core/*`, `web/src/pages/adm_users.jsx`, `modules/clinical*`, `modules/pharmacy*`,
`modules/delivery*`, `tests/partner-roles.test.js`, `tests/staff-mobile.test.js`, `scripts/ui-flows/m0.js`, `scripts/seed-platform-demo.js`.
Chỉ DPS sửa `modules/imaging.js`, `web/src/pages/img_*.jsx`, `web/src/pages/imaging/*`. Cần đổi phần chung: ghi đề xuất (tệp, đoạn, lý do) trong báo cáo.

## 8. Kiểm thử, báo cáo
- Như WAVE4_BRIEF mục 8-9: tên test có tiền tố nhóm (`test('CT: ...')`), kịch bản 0 LỖI ở 390 px, ảnh chụp các màn chính, không lỗi console,
  chạy toàn bộ kiểm thử trước khi báo xong (lỗi của nhóm khác: ghi tên tệp, không sửa).
- Báo cáo `docs/wave5/<NHÓM>.md`: (1) đã làm, (2) kiểm thử + kết quả + đường dẫn ảnh, (3) hợp đồng đã làm/đã dùng/còn thiếu, (4) pháp lý cần duyệt, (5) đề xuất sửa phần chung,
  (6) còn lại/rủi ro (cần thử trên máy thật). Trả lời cuối cho điều phối viên: 5-10 dòng + đường dẫn báo cáo.

## 9. Pháp lý cần ghi nhận (chưa đối chiếu văn bản gốc)
- Luật Khám bệnh, chữa bệnh 15/2023/QH15: người hành nghề chỉ làm trong phạm vi hành nghề; kết quả CĐHA do bác sĩ có phạm vi chuyên môn CĐHA đọc và ký;
  hồ sơ, kết quả bảo mật; người bệnh được biết đơn vị thực hiện (đối tác). Đọc từ xa (teleradiology): điều kiện, trách nhiệm hai bên cần hợp đồng — DPS, DPM ghi rõ.
- Bệnh án điện tử (TT 13/2025/TT-BYT theo báo chí): chữ ký số của người hành nghề; hiện chỉ chữ ký mô phỏng.
- Luật Dược 2016 (sửa đổi 2024): bán buôn thuốc cho nhà thuốc cần đủ điều kiện kinh doanh (GDP), hóa đơn; giao thuốc qua đơn vị vận chuyển: điều kiện bảo quản
  (giữ lạnh), không giao thuốc kiểm soát đặc biệt — MT, GH ghi rõ.
- Luật Bảo vệ dữ liệu cá nhân 91/2025/QH15 + NĐ 356/2025: đối tác là bên xử lý dữ liệu (hợp đồng xử lý dữ liệu), tối thiểu dữ liệu cho người giao hàng, ảnh xác nhận giao hàng
  có thời hạn lưu và thông báo cho người nhận.
