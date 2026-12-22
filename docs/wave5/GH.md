# Đợt 5 — Nhóm GH: app Giao hàng (`/m`, app `gh`)

Người dùng: nhân viên giao hàng (`shipper`) và đối tác vận chuyển (`partner_type = logistics`). Chỉ dùng API có sẵn của `modules/delivery/*` (không sửa module).

## 1. Đã làm

| Tệp | Nội dung |
|---|---|
| `web/src/staff/screens/gh_list.jsx` | Tab "Cần giao": đơn chờ nhận + đang giao (`/api/delivery/mine`, máy chủ lọc theo `assigned_to` / `carrier_partner_id`), đang giao → quá hạn → giờ hẹn; nhãn giữ lạnh, quá hạn, tiền thu hộ, tổng thu hộ; làm mới 25 giây khi màn hình hiện. |
| `web/src/staff/screens/gh_order.jsx` | Chi tiết `#gh_order?id=`: nhận diện người nhận + mã đơn (khung lớn), địa chỉ + "Chỉ đường" (Google Maps), "Gọi người nhận" (`tel:`), cảnh báo/chặn pháp lý của máy chủ, dòng thời gian. **Nhận hàng**: quét mã niêm phong (`Scanner`, QR/Code 128, có ô gõ tay), xác nhận thùng giữ lạnh, hỏi lại. **Giao thành công**: mã nhận hàng 6 số + "Gửi lại mã", tên người nhận, quan hệ, hướng dẫn + thông báo chụp ảnh (từ `/config/public`), ảnh camera nén, "Người nhận từ chối chụp" (bắt buộc chữ ký), bảng ký tên, thu hộ (xác nhận đã thu đủ), hỏi lại. **Giao không thành công**: lý do, ghi chú, ảnh hiện trường. Hai biểu mẫu luôn có mặt (chỉ ẩn), đổi tab không mất ảnh/chữ ký. |
| `web/src/staff/screens/gh_cod.jsx` | Tab "Thu hộ": hôm nay / 7 / 30 ngày, đã thu / đã nộp / chưa nộp, gom theo ngày, nộp tiền (`/cod/handover`, hỏi lại, cần mạng), phiếu nộp gần đây. |
| `web/src/staff/screens/gh_done.jsx` | Tab "Đã giao": đơn đã giao / không thành công / hoàn kho trong ngày, tổng thu hộ. |
| `web/src/staff/gh/core.js` | Phần thuần (kiểm thử bằng node): `fitUnder` + `compressSteps` (nén dưới giới hạn), `dataUrlBytes`, `normalizeOrder` (chỉ trường cần; bỏ ghi chú của đơn thuốc), `splitOrders`/`sortOrders`, `buildDeliverBody`/`buildFailBody` (kiểm như máy chủ), `codByDay`, `canQueue`. `PHOTO_MAX`/`SIGNATURE_MAX` khớp `modules/delivery/lib.js` (có test). |
| `web/src/staff/gh/Photo.jsx` | `<input type=file accept="image/*" capture="environment">` → canvas → JPEG; cạnh dài 1280 → 480 px, chất lượng 0,8 → 0,35 tới khi ≤ 900 KB (máy chủ: 1 MB). Thử: ảnh 4,3 MB → 573 KB. |
| `web/src/staff/gh/SignPad.jsx` | Ký bằng ngón tay (Pointer Events, `touch-action: none`), xuất PNG nền trắng ≤ 250 KB (máy chủ: 300 KB), dọn canvas khi rời màn hình. |
| `web/src/staff/gh/parts.jsx`, `gh.css` | Thẻ đơn, nhãn trạng thái, `needNet`/`netCall` ("Cần có mạng"), kiểm tài khoản dùng được app; CSS lớp `gh-`. |
| `modules/push/sources/gh.js` | Nguồn `gh_assigned` "Có đơn giao mới", `ref '#gh_list'`, mốc `delivery_events.id` (bảng chỉ thêm), sự kiện `assign`/`reassign`/`redeliver` của đơn còn `assigned`. Nhân viên: `users: [assigned_to]`. Đối tác: `carrier_partner_id` → `SELECT id FROM users WHERE kind='partner' AND active=1 AND (expires_at IS NULL OR expires_at > ?) AND partner_type='logistics' AND partner_id=?` (hợp đồng 6.2). Không bao giờ trả `roles`; chỉ SELECT id. |
| `tests/m-gh.test.js`, `scripts/ui-flows/mgh.js` + `mgh-seed.js` | Mục 2. |

Không hiện tên thuốc/chẩn đoán: máy chủ không trả `items` cho người giao (chỉ điều phối); app còn bỏ `note` của đơn `source_type = 'prescription'` (ghi chú tự do có thể có tên thuốc, seed thử bằng "Amoxicillin 500mg - viêm phổi").

## 2. Kiểm thử

- `node --test --no-warnings tests/m-gh.test.js`: **12/12 đạt** (nén ảnh + ảnh nén được `checkImage` của máy chủ nhận, chuẩn hóa dữ liệu, thân yêu cầu, nguồn tin: đúng người nhận, đối tác khác/buyer/tài khoản khóa/hết hạn không nhận, không `roles`, nạp được bằng `loader.js`; cô lập đối tác; các 409 mà thiết kế mất mạng dựa vào; thu hộ/nộp trùng).
- Toàn bộ: `$f = Get-ChildItem tests\*.test.js | % FullName; node --test --no-warnings @f` → **703/703 đạt** (22/12/2026, cùng lúc các nhóm khác đang làm).
- Kịch bản `mgh.js` 390 px (`$env:WEB_STAFF_SCREENS='me,gh_list,gh_order,gh_cod,gh_done'`, lệnh mục 4 của brief): **0 LỖI**, 14 bước. Một "chú ý" cố ý: đối tác mở đơn của đối tác khác → 403.
  Luồng: `giaohang_kv1` thấy đúng 2 đơn → mở đơn A → quét mã niêm phong bằng **camera giả** (QR, bộ giải mã JS) → thiếu xác nhận giữ lạnh bị chặn → mất mạng: "Cần có mạng" → nhận hàng → mã nhận hàng từ `mock-outbox` → thiếu ảnh / chưa báo chụp / chưa xác nhận thu tiền bị chặn → ảnh 4,3 MB nén 573 KB + chữ ký → đã giao (máy chủ lưu ảnh ≤ 1 MB, có chữ ký, `otp_ok`) → nộp 250.000 → đơn B: không tên thuốc, **mất mạng báo không thành công → lưu trên máy → có mạng tự gửi**, đúng 1 bằng chứng, `attempts = 1` → "Đã giao" → `doitac_vanchuyen` chỉ thấy đơn C → nhận hàng → người nhận từ chối chụp (bắt buộc chữ ký) → giao → nộp 100.000.
- Ảnh: `%KIROCREW_SCRATCH%\w5-GH\flow\shots\flow_mgh__{1-can-giao, 2-don-a-nhan-hang, 3-nhan-hang-mat-mang, 4-dang-giao, 5-form-giao, 6-da-giao, 7-thu-ho, 8-da-nop, 9-khong-thanh-cong, 10-cho-gui, 11-da-giao, 12-doi-tac-can-giao, 13-doi-tac-giao, 14-doi-tac-thu-ho}.png` (thư mục tạm: `C:\Users\ADMIN\.kiro\crew\scratch\6fbdcb1c\w5-GH\flow\shots`).

## 3. Mất mạng (đã kiểm mã nguồn `modules/delivery/routes.js` và `web/src/lib/outbox-core.js`)

Outbox coi 409 là "máy chủ từ chối bản trùng = đã có" và bỏ việc. Nên chỉ xếp hàng thao tác mà 409 CHỈ có nghĩa là bản trùng:

| Thao tác | 409 của máy chủ | Quyết định |
|---|---|---|
| `/fail` | chỉ "đơn không ở trạng thái đang giao" (đã ghi rồi) | **Xếp hàng** (`outbox.send`, key `gh:fail:<id>`). Gửi lại lần 2 → 409, không ghi đôi (test). |
| `/deliver` | lần 2 → 409 (test), NHƯNG mã hết hạn / chưa có mã cũng 409 khi đơn vẫn đang giao | **Không xếp hàng**: outbox sẽ nuốt việc giao thật. Thêm nữa mã nhận hàng có hạn, nhập sai bị khóa (423), thu hộ cần biên nhận ngay. Báo "Cần có mạng". |
| `/pickup` | lần 2 → 409 | Không xếp hàng: máy chủ phải kiểm mã niêm phong + chặn pháp lý và gửi mã nhận hàng ngay. "Cần có mạng". |
| `/otp`, `/cod/handover` | `/otp` không từ chối bản trùng (gửi thêm tin, tính lần gửi); `/handover` theo khoảng ngày tạo phiếu mới nếu có khoản mới | "Cần có mạng". |

Lỗi kết nối giữa chừng (không phải ApiError) cũng báo "Cần có mạng ... thử lại khi có mạng".

## 4. Hợp đồng

- Đã dùng: `apps.js` app `gh` (tab `gh_list`, `gh_cod`, `gh_done`, `me`), `Shell`, `ui.js`, `outbox.js` (`send`), `Scanner`, `ui-flows/_lib/{staff,camera}.js`, nguồn tin 6.1/6.2, API delivery như brief.
- Màn hình thêm: `gh_order` (chi tiết, `tab = 'gh_list'`).
- Không cần route mới. Không thiếu gì từ nhóm khác.

## 5. Pháp lý cần duyệt (chưa đối chiếu văn bản gốc)

- Luật BVDLCN 91/2025/QH15 + NĐ 356/2025: ảnh/chữ ký xác nhận giao là dữ liệu cá nhân; app hiện thông báo của máy chủ (mục đích, người xem, thời hạn lưu `photo_retention_days`) và bắt người giao xác nhận đã báo người nhận; "từ chối chụp" thay bằng mã nhận hàng + chữ ký. Đối tác vận chuyển là bên xử lý dữ liệu: cần hợp đồng xử lý dữ liệu; đối tác không xem lại được ảnh đã gửi (máy chủ 403). Ảnh chỉ nằm trong bộ nhớ trang tới khi gửi, không lưu trên máy (riêng báo "không thành công" khi mất mạng: ảnh hiện trường nằm trong outbox, mã hóa AES-GCM, tối đa 24 giờ).
- Luật Dược 2016 (sửa đổi 2024): không giao thuốc kiểm soát đặc biệt (máy chủ chặn, app hiện lý do chặn); bảo quản lạnh: app bắt xác nhận thùng giữ lạnh khi nhận hàng — mức nhiệt thực tế không được ghi (đề xuất dưới).
- Tối thiểu dữ liệu: người giao thấy tên người nhận, SĐT, địa chỉ, tiền thu hộ, lưu ý giữ lạnh, mã đơn; không thấy thuốc/chẩn đoán. Tên người nhận + địa chỉ của đơn thuốc vẫn cho biết người đó đang dùng thuốc: cần luật sư xem mức này đã đủ tối thiểu chưa.
- Không thêm khóa pháp lý mới (không tạo `docs/legal-keys/wave5_gh.json`).

## 6. Đề xuất sửa phần chung (không tự sửa)

1. `modules/delivery/routes.js` `/deliver`: trả mã lỗi khác 409 cho "mã hết hạn" và "chưa có mã" (vd. 410 / 422 kèm `expired`), để 409 chỉ có nghĩa "đã giao" → khi đó có thể cân nhắc xếp hàng giao thành công (vẫn còn vấn đề mã có hạn). Đồng thời thêm `client_ref` chống trùng nếu muốn gửi lại an toàn hơn.
2. `/api/delivery/:id` cho người giao: trả cờ `note_hidden` thay vì để app tự bỏ `note` của đơn thuốc; hoặc tách "ghi chú cho người giao" khỏi ghi chú nội bộ ở module dược.
3. `/pickup`: nhận thêm nhiệt độ thùng lạnh (số) khi `requires_cold`, ghi vào `delivery_events.detail`.
4. `/api/delivery/mine` chỉ trả đơn đã xong TRONG NGÀY: tab "Đã giao" vì vậy chỉ hiện hôm nay; nếu cần lịch sử dài hơn, thêm `?from=&to=` (giới hạn 30 ngày).
5. `scripts/ui-check.js` `settle()` chờ tới 8-15 giây mỗi bước ở `/m` (có kết nối nền chạy liên tục); kịch bản mgh mất ~15 phút. Đề xuất WP/điều phối xem lại.

## 7. Còn lại / rủi ro (cần thử trên máy thật)

- Camera thật: `capture="environment"` mở camera sau trên Android/iPhone; ảnh HEIC trên iPhone (Safari tự đổi sang JPEG khi chọn qua `<input>`, cần thử); ảnh rất lớn (48 MP) có thể chậm/thiếu bộ nhớ canvas trên máy yếu.
- Bảng ký tên: thử ngón tay thật trên iOS Safari (cuộn trang khi ký, `touch-action: none` đã đặt).
- Quét mã niêm phong bằng camera thật (QR in trên tem; mã Code 128 nếu tem dùng mã vạch).
- Tin đẩy `gh_assigned` trên máy thật của đối tác (đăng ký push của tài khoản đối tác).
- Đã bỏ qua: không kiểm `capture_gps` bật (mặc định tắt; app chỉ gọi định vị khi bật); không kiểm nhiều chi nhánh khác nhau.
