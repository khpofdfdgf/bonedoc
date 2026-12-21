# Module crm (khách hàng)

Tệp: modules/crm.js, modules/crm/ext.js; giao diện public/modules/crm_customers.js, crm_campaigns.js, crm_feedback.js; kiểm thử tests/crm.test.js. Phần cơ bản (thẻ, điểm, chiến dịch, DNC, phản hồi) xem docs/modules/admin.md mục crm.

## Phase 4 (modules/crm/ext.js)
- QL-01 Nhóm khách: `POST /api/crm/segments` với `rule` cũ (bộ lọc), `{op:'and'|'or', conds:[{field,cmp,value}]}` (age, gender, area, service, visits, spend, chronic, last_visit_days, tier, marketing) hoặc `kind:'static'`. Nhóm động lưu thành viên ở `crm_segment_members`, cập nhật lần xem đầu mỗi ngày hoặc `POST /segments/refresh` (manager, cron đêm). `GET /segments/:id/export` CSV UTF-8: Mã KH, Họ tên, SĐT, Nhóm (ghi nhật ký `export`).
- QL-02 Hồ sơ chăm sóc: `POST /interactions` (bất biến), `POST /tasks`, `GET /customers/:id/timeline?type=` (tương tác, tin nhắn, phản hồi, lượt khám, điểm, nhiệm vụ; nhiệm vụ quá hạn `overdue`).
- QL-04/05 Khuyến mãi: `/promotions`, `/vouchers`, `/vouchers/validate`, `/vouchers/redeem` (có `receipt_id` thì lấy tiền từ phiếu thu, idempotent theo phiếu), `/vouchers/uses/:id/void`, `/promotions/report`. Chiến dịch sinh nhật nhận `promotion_id`, `voucher_days`; thẻ {ma_uu_dai} {han_dung}; mã tất định, một lần/năm/khách. Finance cần gọi `redeem` và ghi nhãn voucher vào `discount_reason` của phiếu thu để hiện mức giảm trên hóa đơn.
- QL-07 Điểm hết hạn: `GET /points/expiring`, `POST /points/expire` (FIFO, ghi `expire` vào sổ cái), `POST /points/expiry-notice` (tin chăm sóc 30 ngày trước).
- QL-11 Đồng ý: `POST /consent` (grant/withdraw), `GET /consent/:patientId/history`, `GET /consent/report`; `crm_consent_log` bất biến.
- QL-10/03 Thống kê: `campaigns[].summary` (gửi, thành công, thất bại, đã xem, chi phí theo đơn giá mock), `POST /outbox/:id/delivery`.
- QL-28 Zalo (mock): `/zalo/status`, `/zalo/token/refresh`, `/zalo/zns/send`, `/zalo/callback` (PUBLIC, HMAC-SHA256 bằng `ZALO_WEBHOOK_SECRET`, chống phát lại 5 phút, thiếu secret trả 503), `/inbox`. Token tự làm mới khi còn dưới 1 giờ; hết hạn thì cảnh báo và chặn gửi. Cần đăng ký Zalo OA/ZNS.


## Đợt 2: phạm vi khu vực, voucher, khảo sát
- Mọi danh sách và việc mở một khách (`getPatient(id, q)`), nhóm khách, đối tượng chiến dịch, gửi hàng đợi, khiếu nại, nhiệm vụ, DNC, đồng ý, hộp thư, điểm sắp hết hạn: lọc theo `q.scope` phần `patients`; khách khu vực khác trả 403 trừ khi có nhóm liên kết đúng phần (không bắc cầu).
- Dịch vụ `ctx.services.vouchers = { check(code, amount, patientId), redeem(q, { code, amount, patient_id, ref }), void(q, useId, reason) }`. Cùng `ref` gọi lại trả lượt cũ (`duplicate: true`). Lỗi ném qua `fail()` với thông báo rõ (hết hạn, hết lượt, ...).
- QL-08: `GET/PUT /api/crm/survey-forms` (bộ câu hỏi, đúng 1 câu NPS), `POST /api/crm/surveys/auto` (gửi sau lượt khám, đếm trong 2 giờ), `GET/POST /api/crm/survey/:token` (công khai, một lần, hết hạn 7 ngày), `GET /api/crm/surveys/report` (NPS/CSAT theo chi nhánh, bác sĩ, tháng). Trang điền khảo sát công khai cho khách cần trang tĩnh ở `public/` (lõi).
