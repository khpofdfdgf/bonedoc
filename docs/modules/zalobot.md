# Module zalobot (Zalo OA chatbot, chế độ mô phỏng)

Tệp: `modules/zalobot.js` (route, bảng, menu), `modules/zalobot/engine.js` (máy trạng thái, gửi tin, chặn thông tin sức khỏe); giao diện `web/src/pages/zalo_bot.jsx` + `web/src/pages/zalobot/`; kiểm thử `tests/zalobot.test.js`; kịch bản `scripts/ui-flows/zalo.js` (+ `zalo-seed.js`). Tính năng gói: `patient_app` (gói Cơ bản: mọi route trả 402, menu ẩn).

## Bảng (clinic.db)
`zb_settings(key, value)`, `zb_users(zalo_uid PK, display_name, phone_hash, phone_enc, patient_id, verified_at, state JSON, last_at, blocked, marketing_optout)`,
`zb_messages(id, zalo_uid, dir in|out, text, payload, at, mode mock|live|sim, provider_id UNIQUE, status)` (text và payload mã hóa bằng `ctx.crypto.encrypt`),
`zb_handoffs(id, zalo_uid, status open|closed, opened_at, first_reply_at, assigned_*, closed_*)`, `zb_templates(key, label, kind care|marketing, template_id, body, params, approved, enabled)`, `zb_replay(mac_hash, at)`.

## Webhook `POST /api/zalobot/webhook?clinic=<MÃ>` (PUBLIC)
- Chữ ký: `mac = sha256_hex(appId + q.rawBody + timestamp + ZALO_OA_SECRET_<MÃ>)`; **cần đối chiếu tài liệu Zalo** (không truy cập được developers.zalo.me khi làm; công thức theo mô tả cộng đồng/SDK và brief). `timestamp` lấy trong thân. Sai hoặc thiếu: 401. Lệch quá 5 phút: 401 "hết hạn". Cùng chữ ký gửi lại, hoặc cùng `msg_id`: bỏ qua (`duplicate`). Chưa có bí mật/mã ứng dụng: 503.
- Chữ ký đọc từ header `X-ZEvent-Signature` nếu lõi chuyển sang `q.headers`, không thì từ `?mac=`. Hiện lõi (`core/app.js`) chưa chuyển header này: xem "Đề xuất sửa phần chung" trong `docs/wave3/ZL.md`; trước khi chạy thật phải sửa.
- Sự kiện: `user_send_text` (máy trạng thái), `follow` (chào + menu), `unfollow` (chặn), `user_send_*` khác (nhắc nhắn chữ). Bot tắt (`enabled=0` hoặc `patientapp.enabled=0`): trả 200 `ignored`, không lưu.
- Biến môi trường (không lưu CSDL): `ZALO_OA_SECRET_<MÃ>`, `ZALO_OA_APP_ID_<MÃ>` (hoặc cài đặt `app_id`), `ZALO_OA_TOKEN_<MÃ>`. `<MÃ>` viết hoa, ký tự khác chữ/số thành `_`.
- Gửi tin: `mock` chỉ lưu; `live` gọi `https://openapi.zalo.me/v3.0/oa/message/cs` chỉ khi có token (không có: trạng thái `no_token`). Bật `live` mà thiếu token: 409. Người thử `sim-...` không bao giờ gọi mạng.

## Hội thoại (menu số + từ khóa tiếng Việt)
1 Đặt lịch: chi nhánh (bỏ qua nếu một) → bác sĩ/bất kỳ → ngày (7 ngày, chỉ ngày còn giờ) → giờ → họ tên → năm sinh → SĐT → đồng ý (tóm tắt, phiên bản từ `booking.consent()`) → xác nhận → `ctx.services.booking.book(..., { source: 'zalo' })`, trạng thái `pending`. Không hỏi lý do khám.
2 Xem/hủy lịch, 3 Số thứ tự: cần xác minh SĐT bằng OTP (`ctx.platform.services.patients.otp`, mục đích `zalo`); xác minh có hiệu lực 30 phút; hủy chỉ áp dụng cho lịch thuộc SĐT đã xác minh (kiểm tra lại lúc hủy). Mã OTP không nằm trong nội dung tin; khi OTP mô phỏng (không chạy thật) mã nằm ở `payload.dev_code` của tin để trang Thử chatbot hiển thị.
4 Giờ làm việc & địa chỉ (từ `clinic_hours` và chi nhánh, hoặc cài đặt ghi đè). 5 Gặp nhân viên: mở `zb_handoffs`, bot im lặng cho đến khi nhân viên đóng hoặc người dùng gõ `0`. `0`/`menu` về đầu; im lặng quá 30 phút: về đầu. `TỪ CHỐI`/`STOP`: ghi `marketing_optout`.
Giới hạn tần suất: 30 tin/phút/người dùng (báo một lần rồi im).

## Route nhân viên (`manager`, `receptionist`; sửa cài đặt/mẫu: `manager`)
`POST /api/zalobot/simulate` {text, reset?} (uid luôn `sim-<id người dùng>`), `GET /conversations[?filter=handoff&q=]`, `GET /conversations/:uid`, `POST /conversations/:uid/reply` {text}, `POST /conversations/:uid/close`,
`GET|PUT /settings` (không trả bí mật/token, chỉ cho biết đã cấu hình chưa), `GET|PUT /templates`, `POST /templates/:key/test` (mô phỏng, gửi vào cuộc trò chuyện thử của chính người gọi).
Tin do nhân viên soạn (trả lời, lời chào, mẫu tin) bị từ chối (400) nếu chứa cụm chẩn đoán/kết quả/xét nghiệm/thuốc/bệnh..., hoặc tên thuốc/hoạt chất trong danh mục thuốc.

## Mẫu tin ZBS
Mẫu mặc định: xác nhận/nhắc lịch, sắp đến lượt, có kết quả mới ("mở app để xem"), nhắc tái khám, khảo sát (loại `care`), ưu đãi (loại `marketing`: bắt đầu bằng `[QC]` và có "Soạn TỪ CHỐI"). Tin chăm sóc không được mang nhãn quảng cáo. Mỗi mẫu có `template_id` (mã Zalo duyệt) và cờ `approved`. Gửi thử luôn là mô phỏng.

## Tham số pháp lý
Mục `zalo_bot` (xem `docs/legal-keys/wave3_zl.json`), mặc định trong mã.
