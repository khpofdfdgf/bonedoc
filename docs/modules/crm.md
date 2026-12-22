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

## Cổng SMS dùng chung và luật tin nhắn (FX-T)
- Tin SMS đi qua cổng `ctx.platform.services.sms` (xem docs/modules/sms.md). Không có nền tảng: giữ adapter mô phỏng cũ.
- **Tin chăm sóc (category `care`) qua SMS chỉ theo mẫu** (cột `crm_outbox.tpl`, `tpl_vars`): nhắc khám lại dùng `recall_remind` (chiến dịch recall kênh sms không dùng nội dung tự soạn), mời khảo sát dùng `survey_invite` (chỉ liên kết, không tên người; địa chỉ lấy từ cài đặt `reception.public_url` hoặc biến `PUBLIC_URL`, không có thì không gửi SMS khảo sát, kênh khác vẫn gửi). Tin chăm sóc SMS không có mẫu bị đánh dấu `failed` (không gửi nội dung tự soạn).
- Chiến dịch recall kênh zalo / email: nội dung tự soạn phải qua bộ lọc từ khóa quảng cáo (khuyến mãi, giảm, %, voucher, ưu đãi, quà, tặng, miễn phí, combo; có / không dấu), vi phạm -> 400 khi tạo / sửa / chạy. Dùng chiến dịch loại khuyến mãi cho nội dung quảng cáo.
- Tin quảng cáo (sinh nhật, khuyến mãi, và nhắc điểm sắp hết hạn): chỉ người `marketing_consent = 1`, chưa từ chối, không DNC; cổng loại `ads` + `consent: true`, thêm "QC" và dòng từ chối `SMS_ADS_OPTOUT`. Nội dung soạn kênh sms (hoặc dự phòng sms) tối đa 370 ký tự sau khi bỏ dấu. Qua cổng SMS không thêm dòng "Soạn HUY" của CRM (cổng đã thêm dòng từ chối). `GET /api/crm/sms-info` cho màn xem trước biết dòng từ chối (`ads_optout`, `ads_blocked`).
- Tin chăm sóc tôn trọng từ chối nhận (`crm_optout`) và DNC ở mọi kênh (hủy khi gửi; từ chối / DNC cũng hủy tin đang chờ), và tránh khung yên tĩnh (cài đặt `reception.quiet_hours`, mặc định 21:00-07:00 giờ Việt Nam; rỗng = tắt): dời sang 7:00.
- Giờ (khung quảng cáo 7:00-22:00, khung yên tĩnh, ngày gửi, `scheduled_at`) tính theo giờ Việt Nam UTC+7, không theo múi giờ máy chủ (modules/crm/lib.js).
- `POST /api/crm/consent` (grant) bắt buộc `source` (`phieu_giay`, `truc_tiep`, `app`, `website`, `khac`) và `evidence` (tối đa 200 ký tự, ví dụ số phiếu); lưu ở `crm_consent_log` cùng thời điểm (`at`), người ghi (`created_by`) và ghi nhật ký kiểm toán. Rút đồng ý không cần nguồn. Lưu ý: đồng ý tick lúc đăng ký bệnh nhân ở module tiếp đón chưa ghi nguồn / bằng chứng.
- Chưa làm (chặn bởi nhà cung cấp): nhận trả lời "TC" qua SMS để tự động từ chối; cần số / đầu số nhận tin của nhà cung cấp và webhook tin đến. Hiện từ chối qua `POST /api/crm/optout` (nhân viên) hoặc `/api/crm/inbound` (tin HUY, cần nối nhà cung cấp).

- Kênh `app` (Đợt 8): chiến dịch chăm sóc và khuyến mãi gửi vào hộp thư trong app người bệnh (`services.patients.notifyPatient`, thông báo đẩy luôn trung tính), cước 0. Khuyến mãi qua app vẫn cần đồng ý tiếp thị + chưa từ chối / DNC; tin chăm sóc tôn trọng từ chối / DNC và lọc từ khóa quảng cáo như Zalo / email; không bị giới hạn mẫu SMS, tối đa 600 ký tự. Khách chưa liên kết app: tin chuyển kênh dự phòng của chiến dịch (SMS vẫn theo mẫu) hoặc bị hủy với lý do "người bệnh chưa dùng app". Hộp thư đi (`GET /api/crm/outbox`) hiện kênh đã dùng.
