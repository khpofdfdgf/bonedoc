# Báo cáo nhóm ZL: Zalo OA chatbot (mô phỏng), Đợt 3

## 1. Đã làm
- Module phòng khám `modules/zalobot.js` + `modules/zalobot/engine.js` (feature `patient_app`). Bảng `zb_settings`, `zb_users`, `zb_messages` (nội dung và payload mã hóa), `zb_handoffs`, `zb_templates`, thêm `zb_replay` (chống phát lại).
- Webhook PUBLIC `POST /api/zalobot/webhook?clinic=<MÃ>`: chữ ký trên `q.rawBody`, chống phát lại 5 phút (theo chữ ký và `msg_id`), 503 khi chưa cấu hình, bí mật/token chỉ ở biến môi trường (`ZALO_OA_SECRET_<MÃ>`, `ZALO_OA_APP_ID_<MÃ>`, `ZALO_OA_TOKEN_<MÃ>`).
- Máy trạng thái tiếng Việt: đặt lịch (`booking.book` nguồn `zalo`, trạng thái chờ xác nhận), xem/hủy lịch và số thứ tự (xác minh SĐT bằng OTP mục đích `zalo`), giờ làm việc và địa chỉ, gặp nhân viên, `0`/`menu` về đầu, 30 phút im lặng về đầu, giới hạn 30 tin/phút/người.
- Route nhân viên `/api/zalobot/`: simulate, conversations (+ reply, close), settings, templates (+ test). Chặn thông tin sức khỏe trong tin do người soạn (cụm từ + tên thuốc/hoạt chất trong danh mục thuốc).
- Menu `zalo_bot` (group crm, manager + receptionist), trang React 4 tab: Thử chatbot, Hội thoại, Cấu hình, Mẫu tin.
- Tài liệu: `docs/modules/zalobot.md`, `docs/legal-keys/wave3_zl.json`.

## 2. Kiểm thử
- `node --test --no-warnings tests/zalobot.test.js`: 8/8 đạt (chữ ký đúng/sai/hết hạn/phát lại/chưa cấu hình; đặt lịch trọn vòng -> lịch nguồn `zalo` `pending` hiện ở API Lịch hẹn; OTP, xem/hủy lịch, số thứ tự, xác minh hết hạn; giờ làm việc và về đầu sau 30 phút; chuyển nhân viên, trả lời, đóng, chặn thông tin sức khỏe; tin ra sạch; giới hạn tần suất; thử chatbot, cài đặt, mẫu tin, tắt bot; gói Cơ bản bị 402).
- Toàn bộ `tests\*.test.js`: 388/388 đạt (gồm các test của nhóm khác có mặt lúc chạy).
- Dựng giao diện vào `$env:KIROCREW_SCRATCH\w3-ZL\dist`: thành công.
- `scripts/ui-flows/zalo.js` (+ `zalo-seed.js`): 0 LỖI. Một dòng "chú ý" là cố ý: `POST .../reply -> 400` khi kịch bản thử gửi tin có chữ "kết quả" để chứng minh bị chặn. Ảnh: `$env:KIROCREW_SCRATCH\w3-ZL\flow\shots\`.
- `ui-check --pages zalo_bot --users tieptan_kv1,quanly_kv1 --require-react`: 0 LỖI, cả 1366 px và 390 px (`...\w3-ZL\pages-desktop`, `...\pages-m390`).

## 3. Hợp đồng
- Dùng: `ctx.services.booking` (branches, doctors, consent, slots, book, find, cancel, listByPhone, queueFor), `ctx.platform.services.patients.otp`, `q.rawBody`, `ctx.crypto.encrypt/decrypt`, `ctx.legal.get().clinic_hours`.
- Cung cấp: `ctx.services.zalobot = { handle(uid, text), purge() }` (chưa nhóm nào dùng).
- Chưa làm (ngoài phạm vi): gửi tin thật (tin nhắc lịch, kết quả mới) từ sự kiện của phòng khám qua mẫu ZBS; gắn `zb_users.patient_id` với liên kết app; Zalo Mini App.

## 4. Pháp lý cần duyệt
`docs/legal-keys/wave3_zl.json` (mục `zalo_bot`): thời hạn lưu hội thoại, hiệu lực xác minh, cửa sổ chống phát lại, câu chữ tóm tắt đồng ý. Công thức chữ ký **cần đối chiếu tài liệu Zalo** (developers.zalo.me không truy cập được; công thức theo brief và mô tả cộng đồng/SDK).

## 5. Đề xuất sửa phần chung
- `core/app.js` dòng tạo `q.headers`: thêm `'x-zevent-signature': req.headers['x-zevent-signature']` (và platform tương ứng nếu webhook đi qua đó). Hiện module nhận chữ ký từ `?mac=` khi header vắng; chạy thật với Zalo cần header, vì Zalo không thêm `?mac=`.
- `modules/pa/common.js`: không cần thêm khóa (cài đặt bot nằm ở `zb_settings`).

## 6. Việc còn lại / rủi ro
- Chưa kiểm với Zalo thật (chữ ký, định dạng sự kiện `user_send_text`, API `/v3.0/oa/message/cs`).
- OTP gửi qua nhà cung cấp của nền tảng (hiện mô phỏng): chạy thật cần cấu hình nhà cung cấp OTP/Zalo.
- Đặt lịch phụ thuộc lịch làm việc: bác sĩ có hồ sơ nhân sự mà chưa xuất bản ca thì không có giờ trống (đúng theo `hrSchedule`); kịch bản dùng `zalo-seed.js` để gỡ hồ sơ nhân sự của bác sĩ ở máy chủ tạm.
- Nhiều người dùng Zalo dùng chung một SĐT đã xác minh thấy cùng lịch; xác minh hết hạn sau 30 phút.
