# Module hr (Nhân sự & Lương, spec 05)

Tệp: `modules/hr.js`, `modules/hr/calc.js` (hàm tính lương thuần), `public/modules/hr_*.js`, `tests/hr.test.js`. Bảng `hr_*`.

## Đã làm (mã spec)
NS-01 hồ sơ (CCCD mã hóa AES-GCM + băm chống trùng, MST trùng bị chặn, lịch sử sửa, nhân viên chỉ xem hồ sơ mình), người phụ thuộc (phục vụ NS-18);
NS-03 chứng chỉ hành nghề (hết hạn/thu hồi chặn xếp lịch khám bác sĩ và lịch kỹ thuật viên CLS [C: KTV y cần CCHN theo Luật KCB 2023, cần xác nhận pháp lý]; báo cáo sắp hết hạn, mốc 90/60/30/7; `/api/hr/doctors/available`);
NS-04 hợp đồng (loại, lương >= tối thiểu vùng, thử việc tối đa theo nhóm, tối đa 2 HĐ xác định thời hạn, chấm dứt có lý do);
NS-06/07 xếp ca + lịch bác sĩ (trùng ca, trùng phòng, nghỉ phép, 48 giờ/tuần; huỷ ca liệt kê lượt khám ảnh hưởng);
NS-10/11/12 chấm công, nghỉ phép (quỹ phép theo thâm niên), tăng ca (giới hạn tháng/năm, cảnh báo 90%, duyệt, không tự duyệt);
NS-14 (một phần) hoa hồng theo % doanh thu `visit_services.ordered_by`, ưu tiên quy tắc theo nhóm dịch vụ; NS-15 (một phần) thưởng / trừ thưởng chuyên cần / tạm ứng theo tháng (không phạt tiền);
NS-17, NS-18, NS-19, NS-20 bảo hiểm, thuế TNCN, kỳ lương (nháp/khóa, khóa bằng trigger DB), phiếu lương in được (HTML), CSV ngân hàng; NS-26 phân quyền + audit.
Chưa làm: NS-02, 05, 08, 09, 13, 16 (luồng 2 cấp), 21-25, 27, 28; hoa hồng lũy tiến/chia nhiều người/trừ ngược hoàn tiền; PDF hợp đồng; nhập Excel; phụ lục hợp đồng; quyết toán thuế năm.

## API chính (`/api/hr/...`)
employees (GET/POST/PUT, /:id, /me, dependants, licenses), licenses/expiring, contracts (+terminate), shifts, attendance (+check), leaves (+balance, decide), overtime (+decide),
adjustments, commission-rules, payroll/periods (+calculate, lock, slips, bank-csv), payslips (mine, /:id, /:id/print).
Lương: vai trò hr/manager/accountant (chốt kỳ: accountant/manager). Nhân viên xem phiếu của mình khi kỳ đã chốt (lọc theo `q.user.id`).

## Căn cứ pháp lý (đọc từ `q.legal`)
`minimum_wage_monthly` (sàn đóng BH, kiểm tra lương HĐ), `base_salary` (trần BHXH/BHYT = N lần), `social_insurance.*` (mọi loại trong employee/employer được tính; trần BHTN theo lương tối thiểu vùng),
`personal_income_tax` (giảm trừ, biểu, `brackets_history` chọn theo ngày cuối kỳ, 10% khi HĐ dưới 3 tháng/CTV và >= `short_contract_threshold`), `overtime.*`, `leave.*`.
Khóa đề xuất thêm (mặc định nếu thiếu): `labor.probation_max_days` {manager:180, university:60, intermediate:30, other:6}, `labor.fixed_term_max_months` 36, `labor.fixed_term_max_count` 2, `labor.max_weekly_hours` 48, `hr.standard_days` 26.
`brackets_history`: mảng `{effective_from, brackets, self_deduction?, dependant_deduction?}`.
Hạn chế: bảo hiểm tính trên lương đóng BHXH của HĐ (không theo tỉ lệ ngày công); thử việc và CTV không đóng BH.

## Cập nhật (NT-3, C-5, T-15, T-16, TH-9, T-17 phần hr)
- **NT-3/C-5**: mọi tham số BH/thuế chọn theo NGÀY KỲ LƯƠNG (`periodDate` = ngày cuối kỳ) qua một hàm `pickAt(history, date)` (bản có `effective_from` lớn nhất <= ngày; thiếu lịch sử thì dùng giá trị hiện hành). Trần BHXH/BHYT: `cap_bhxh_bhyt_amount_history` hoặc N × `base_salary_history`; sàn đóng và trần BHTN: `minimum_wage_history`; giảm trừ: `personal_income_tax.deduction_history` (hoặc `brackets_history[].self_deduction`); ngưỡng 10%: `short_contract_threshold_history`. `insurance(sal, legal, region, date)`.
- Cờ `hr_employees.resident` (1 cư trú, 0 không cư trú): không cư trú chịu `non_resident_rate` trên thu nhập chịu thuế, không giảm trừ (`taxMethod: 'non_resident'`).
- **T-15**: CCCD luôn che trong danh sách và chi tiết. `POST /api/hr/employees/:id/reveal-national-id {reason}` (>= 5 ký tự; hr/manager hoặc chính chủ) trả CCCD đầy đủ và ghi audit `reveal_national_id` kèm lý do.
- **T-16** (phần làm được): `POST /api/hr/overtime` cần `consent: true`, lưu `consent_at`/`consent_by`; không duyệt đơn thiếu đồng ý; kiểm tra tổng giờ/ngày (ca ngày thường đã xếp + tăng ca cùng ngày) <= `overtime.max_total_hours_day`; giới hạn năm đọc `overtime.max_hours_year` (200, bỏ mặc định 300); tiền làm thêm được miễn thuế = phần chênh lệch so với lương giờ thường (`overtimeExempt`, tính vào `taxExempt`) **[C: kế toán cần xác nhận]**. Chưa làm: cộng 20% giờ đêm của làm thêm ngày thường (Đ98.3) [C], `max_hours_year_special_sectors`.
- **TH-9**: `PUT /employees/:id` kiểm tra `region`, `join_date`, `dob`, `user_id` (tồn tại, chưa gán nhân viên khác).
- **T-17 (hr)**: khóa thiếu dùng mặc định và hiện ở `GET /api/hr/legal-missing`; danh sách khóa đề xuất ở `docs/legal-keys/hr.json`.
- `hr_licenses` giữ nguyên `employee_id, number, status, expires_at` (core/license.js đọc).

## Phân quyền (ROLES_BRIEF)
- admin không có quyền ở module này (không xem hồ sơ/lương/CCCD); bỏ ngoại lệ admin trong priv() và decide().
- Menu chấm công/lương: mọi vai trò nhân viên trừ admin (tự phục vụ). Xếp ca: thêm technician, accountant.

## Đợt hoàn thiện giai đoạn 4 (spec 05)
Tệp mới: `modules/hr/org.js` (NS-01 nhập/đính kèm, NS-02, NS-03 báo cáo, NS-04 phụ lục/in), `modules/hr/time.js` (NS-05..12), `modules/hr/pay.js` (NS-13..18). Tab mới: `hr_org`, `hr_timesheet`, `hr_adjust`.
Trạng thái từng mã: xem `status`/`status_note` trong `docs/spec/05.json`.

API thêm (`/api/hr/...`):
- Hồ sơ/tổ chức: `employees/import` (CSV), `employees-import-template`, `employees-export`, `employees/:id/attachments`, `attachments/:id`, `departments`, `positions`, `employees/:id/transfer|transfers`, `org`.
- Chứng chỉ/hợp đồng: `licenses/alerts(/run)`, `licenses/expiring-export`, `contracts/:id/appendices`, `contracts/:id/print`, `employees/:id/salary-history`.
- Ca/chấm công: `shift-defs`, `holidays(/seed)`, `shifts/bulk|copy|publish|conflicts`, `shifts/:id` (PUT), `shift-swaps(/:id/decide)`, `doctors/schedule`, `doctors/can-book` (cho module đặt hẹn), `devices(/:id/sync)`, `device-logs`, `qr/current`, `attendance/qr`, `trusted-devices`, `geofence`, `checkins(/:id/review)`, `timesheet`, `timesheet/:employee_id`, `timesheet/:month/lock|unlock`, `leaves/:id/cancel`, `overtime/comp-balance|summary`.
- Lương: `pay-components`, `employees/:id/components`, `commission-rules` (percent|fixed|tiered), `commission-splits`, `payroll/periods/:id/commission/:employee_id`, `adjustments(/:id/decide|revoke)` (kind: bonus | attendance_cut | advance; `penalty` cũ tự đổi thành attendance_cut), `attendance-cut-rules`, `advances(/balance|/:id/decide|pay|cancel)`, `insurance/statement|changes`, `tax/annual`.
Quyền mới: `hr.adjust.approve` (accountant, manager): duyệt thưởng, trừ thưởng chuyên cần và tạm ứng; người duyệt phải khác người lập.

Quy tắc: **không phạt tiền, cắt lương** (BLLĐ 2019 Điều 127). Vi phạm chỉ làm giảm thưởng chuyên cần (thành phần lương `kind = attendance_bonus`), tối đa bằng mức thưởng chuyên cần của kỳ; phần vượt bỏ qua, có cảnh báo; không bao giờ trừ vào lương theo ngày công, phụ cấp, tiền lương đóng BHXH (`calc.calcPayslip`). Không có thưởng chuyên cần thì không lập được khoản trừ (409). Thưởng / trừ chuyên cần vào kỳ lương chỉ khi `approved`; đi trễ tự trừ thưởng chuyên cần theo `hr_penalty_rules` (bảng giữ tên cũ, API `attendance-cut-rules`); tạm ứng trừ theo số kỳ, lương cuối trừ hết nợ; đổi lương giữa kỳ tính bình quân theo ngày; tăng ca ban đêm cộng 20% (khóa `overtime.night_extra_ot_pct`, mặc định 0,2, [C] kế toán xác nhận), nghỉ bù (`settle: comp`) không tính tiền; ca qua đêm tính vào ngày bắt đầu ca.
Thay đổi hành vi: `POST /adjustments` trả `pending` (trước đây vào kỳ ngay); `night_extra` (0,3) không còn dùng cho tăng ca.
Hạn chế: tệp đính kèm tối đa ~1,3 MB (giới hạn body 2 MB); nhập từ CSV, chưa đọc .xlsx; hợp đồng in ra HTML (lưu PDF từ trình duyệt); máy chấm công và ứng dụng di động là adapter mock/web.
Đề xuất sửa core: `core/db.js` thêm `hr_attachments.data` vào danh sách mã hóa nếu cần bảo mật tệp; module đặt hẹn (reception) nên gọi `/api/hr/doctors/can-book`.

## Đợt 2 (giai đoạn 5-7, khu vực, giao hàng)
Tệp mới: `modules/hr/ext.js` (phụ cấp giao hàng, duyệt hai cấp, file ngân hàng, phiếu mã hóa, khiếu nại, thuế: ủy quyền/chứng từ, báo cáo, bút toán, hàng đợi), `modules/hr/people.js` (tuyển dụng, đào tạo, cổng nhân viên, nghỉ việc, KPI, thông báo).
- **Phạm vi khu vực (phần `staff`)**: danh sách (nhân viên, hợp đồng, ca, công, bảng công, nghỉ/tăng ca, thưởng/trừ chuyên cần, tạm ứng...) lọc theo `q.scope`; mở nhân viên ngoài phạm vi trả 403 (`empOf`). Ca có `hr_shifts.branch_id` (địa điểm): xếp ca liên khu vực chỉ khi khu vực liên kết phần staff. Kỳ lương: tính/xóa nháp chỉ phần trong phạm vi, `region_id` lọc, chốt kỳ bị chặn nếu có phiếu ngoài phạm vi.
- **Dịch vụ**: `ctx.services.hrSchedule.canBook(doctorId, startAt, endAt?)` → `{ok, reason}`; `hrStaff.statusOf(userId)`; `hrEvents.subscribe(fn)`; hạch toán nhận qua `ctx.services.accounting.postJournal(j)` nếu có.
- **Giao hàng (shipper)**: ca (`kind: delivery`), chấm công; phụ cấp = số đơn `deliveries` `delivered` (assigned_to, delivered_at trong kỳ) × mức `hr_ship_rates` (hiệu lực theo ngày; `/api/hr/ship-rates`), dòng "Phụ cấp giao hàng" trên phiếu lương.
- API chính mới: `/api/hr/reports/:type`, `/api/hr/payroll/periods/:id/{review,summary,bank-file,send-slips,journal,journal/post}`, `/api/hr/payslips/:id/{lines,protected (POST),pdf (GET/POST),complaints}`, `/api/hr/tax/{authorizations,certificate}` (+ `format=xml`), `/api/hr/{requisitions,candidates,courses,portal,offboardings,kpi/*,notifications,outbox}`.
- Mặc định: duyệt kỳ lương hai cấp BẬT (tắt bằng PUT `/api/hr/payroll/settings`); chuyển nhân viên sang Đã nghỉ việc cần hoàn tất bàn giao (hoặc `skip_offboarding_reason`).
- Khóa pháp lý đề xuất (có mặc định): `hr.ship_allowance_per_order` 0, `hr.slip_complaint_days` 30, `labor.resign_notice_days` {indefinite:45,fixed:30,probation:3,service:3}, `labor.severance_months_per_year` 0.5, `hr.kpi_grades` {A:90,B:70,C:0}.

## Đợt 9 (nhóm HR): PDF, báo phiếu lương, chấm công trên điện thoại
Tệp mới: `core/pdf.js` (xem `docs/modules/pdf.md`), `modules/hr/docs.js`, `assets/fonts/be-vietnam-pro/*`, màn `/m`: `me_attendance`, `me_payslips`.
- **PDF hợp đồng (NS-04)**: `GET /api/hr/contracts/:id/pdf`. Quyền như bản in: hr / manager / accountant hoặc chính nhân viên đó; lương ẩn nếu không có quyền xem lương. Audit `download_pdf`.
- **PDF phiếu lương (NS-20)**: `GET /api/hr/payslips/:id/pdf`. **Chỉ khi kỳ đã chốt** (409 nếu chưa, kể cả người có quyền lương). Nhân viên tải phiếu của mình; người có quyền `hr.salary.view` tải phiếu người khác trong phạm vi khu vực (ngoài phạm vi: 403). Audit `download_pdf` (kèm tháng, `own`). Số liệu lấy từ `H.slipLines` giống phiếu in: phạt đi trễ chỉ trừ vào thưởng chuyên cần, không trừ lương cứng, phụ cấp, BHXH.
- **Mật khẩu PDF (B-8)**: không bắt buộc, không có mật khẩu mặc định (bỏ 6 số cuối CCCD). `POST /api/hr/payslips/:id/pdf` thân `{ password }` (8-128 ký tự, có chữ và số) trả PDF AES-256; `GET` có `?password` hoặc `?protected` trả 400 (mật khẩu không đi trên URL vì proxy ghi nhật ký cả query). Tệp HTML mã hóa AES-256-GCM: `POST /api/hr/payslips/:id/protected` cùng luật (GET trả 400). Giao diện: nút **Tải PDF có mật khẩu** (Cổng nhân viên, Lương của tôi, app /m `me_payslips`) hỏi mật khẩu hai lần, không lưu.
- **Số tài khoản trong phiếu (B-4)**: `hr_payslips.data_json` chỉ lưu bản che (`****1234`). Tệp chuyển lương (`bank-csv`, `bank-file`) đọc số đầy đủ từ `hr_employees.bank_account` (đã mã hóa). `migrate` che số trong phiếu cũ (kể cả kỳ đã chốt: tắt trigger khóa trong chính giao dịch rồi dựng lại), chạy lại an toàn. Không mã hóa cả `data_json`: phần còn lại của phiếu (lương, thuế, bảo hiểm) không phải số định danh và được đọc bằng JSON.parse ở nhiều nơi (báo cáo, hạch toán, thuế); mã hóa cột sẽ làm mọi chỗ đọc phải giải mã. Nếu muốn, thêm `{ table: 'hr_payslips', cols: ['data_json'] }` vào `ENCRYPTED` (mọi truy vấn đều đi qua `db.all/get` nên tự giải mã) và chạy lại bộ test hr.
- **MST người phụ thuộc (B-15)**: `hr_dependants.tax_code` nằm trong `ENCRYPTED` (core/db.js); không có chỗ tra theo MST nên không cần cột băm. Bản rõ cũ được mã hóa khi khởi động (`protect()`).
- **Hàng đợi tích hợp kế toán**: bút toán lương gửi `ctx.services.accounting.postJournal` với `source: 'hr_payroll'`, `ref` = ref của dòng `hr_outbox` (tháng + phạm vi, ổn định theo kỳ), `date` = ngày cuối tháng. Tính lại kỳ ra số khác rồi gửi lại cùng ref: sổ cái trả 409 ("đã ghi với nội dung khác"), mục chuyển trạng thái lỗi để kế toán dùng bút toán đảo, không thành bút toán thứ hai.
- **Báo phiếu lương khi chốt kỳ**: `H.onLock` gọi `H.announcePayslips`: (1) email `payslip_ready` {period MM/YYYY, clinic, link `/m/#me_payslips`} tới `hr_employees.email` hợp lệ qua `ctx.platform?.services?.email?.send` (lỗi gửi bị nuốt, không làm hỏng việc chốt); (2) thông báo trong cổng nhân viên (`hr_notifications`); (3) thông báo đẩy `ctx.services.push.toUsers` (ref `#me_payslips`). Không ghi số tiền. Bảng `hr_payslip_notices` (UNIQUE kỳ, nhân viên, kênh) để gọi lại không báo lặp; dịch vụ `ctx.services.hrPayslipAnnounce(period)`.
- **NS-09 / NS-24 trên /m**: trước Đợt 9 app `/m` đã có thông báo đẩy (bật trong "Tôi") nhưng chưa có chấm công. Nay "Tôi" có mục Nhân sự: **Chấm công** (quét QR bằng camera hoặc dán mã, đăng ký máy, 14 ngày công gần đây) và **Phiếu lương, hợp đồng** (tải PDF). Máy chấm công vân tay vẫn là adapter mock.
- Giao diện máy tính: nút "Tải PDF" ở trang Hợp đồng LĐ, Cổng nhân viên, Lương (phiếu của mình và danh sách phiếu kỳ đã chốt).
- Kiểm thử: `tests/hr_pdf.test.js`, `tests/pdf.test.js`; kịch bản `h1`, `h2` (có bước tải PDF), `mhr` (app /m).
