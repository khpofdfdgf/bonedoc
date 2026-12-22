# Phân quyền theo vai trò

Tệp sinh tự động bởi `scripts/gen-permissions-doc.js` từ khai báo route và menu trong code. Không sửa tay; chạy lại script khi module đổi vai trò.

Nguyên tắc: admin là quản trị hệ thống và không tự có quyền chuyên môn (bệnh án, kê đơn, thu tiền, phát thuốc, lương chi tiết). Người cần cả hai được gán thêm vai trò tương ứng.

## Vai trò và phạm vi

| Mã | Tên | Phạm vi |
|---|---|---|
| owner | Chủ phòng khám | Đúng 1 tài khoản mỗi phòng khám, do admin hệ thống tạo. Toàn quyền quản trị mọi khu vực: khu vực, liên khu vực, admin khu vực, tài khoản, đối tác, cấu hình, sao lưu. Không tự có quyền chuyên môn. |
| admin | Quản trị khu vực | Quản trị khu vực được giao: tài khoản nhân viên và đối tác, chi nhánh, cấu hình, nhật ký, sao lưu, yêu cầu dữ liệu cá nhân. Không tạo admin khác. Không xem bệnh án, không kê đơn, không thu tiền. |
| manager | Quản lý | Xem báo cáo, duyệt (giảm giá, hoàn tiền, điều chỉnh kho, lịch làm việc), xem nhật ký. |
| doctor | Bác sĩ | Khám bệnh, bệnh án, chẩn đoán, kê đơn, chỉ định cận lâm sàng, hẹn tái khám, giấy tờ y tế. Cần chứng chỉ hành nghề còn hạn. |
| nurse | Điều dưỡng | Đo sinh hiệu, hỗ trợ khám, hàng chờ, xem bệnh án của lượt đang khám. |
| technician | Kỹ thuật viên | Danh sách chỉ định xét nghiệm/chẩn đoán hình ảnh, nhận mẫu, nhập và trả kết quả. Chỉ thấy thông tin hành chính tối thiểu và chỉ định, không xem toàn bộ bệnh án. |
| receptionist | Tiếp tân | Hồ sơ hành chính bệnh nhân, đăng ký khám, lấy số, lịch hẹn, tái khám, gọi nhắc. Không xem chẩn đoán, bệnh án. |
| pharmacist | Dược sĩ | Kho thuốc, phát thuốc theo đơn, nhà cung cấp, sổ thuốc kiểm soát đặc biệt, đóng gói đơn giao. |
| cashier | Thu ngân | Thu phí, phiếu thu, tạm ứng, chốt ca, nhận tiền thu hộ của người giao hàng. |
| accountant | Kế toán | Bảng giá, hóa đơn điện tử, sổ quỹ, đối soát, công nợ, lương. |
| hr | Nhân sự | Hồ sơ nhân viên, hợp đồng, ca, chấm công, kỳ lương. |
| shipper | Giao hàng | Đơn giao thuốc được giao cho mình: nhận hàng, giao, chụp ảnh xác nhận, thu hộ, nộp tiền cuối ca. |
| partner | Đối tác | Tài khoản đối tác do admin tạo: chỉ vào cổng đối tác, chỉ thấy dữ liệu của chính đối tác. |

## Quyền hạn riêng

Mỗi tài khoản có nhiều vai trò và nhiều quyền hạn. Quyền hạn mặc định theo vai trò bên dưới; admin cấp thêm hoặc thu hồi cho từng người (có thể đặt hạn) ở Quản trị > Người dùng, API `PUT /api/users/:id/permissions`. Admin không tự đổi quyền của chính mình.

| Mã | Mô tả | Mô-đun | Mặc định cho vai trò |
|---|---|---|---|
| `clinical.break_glass` | Truy cập khẩn cấp (phá kính) hồ sơ bệnh án; có hạn, bắt buộc lý do, audit mức cao | clinical | doctor, nurse |
| `clinical.imaging_report` | Đọc, nhập kết luận và duyệt/ký báo cáo chẩn đoán hình ảnh | clinical | doctor |
| `delivery.config` | Cấu hình giao thuốc: phí giao, số lần giao lại, mã nhận hàng | delivery | manager, admin |
| `delivery.dispatch` | Điều phối giao thuốc: gán người giao, theo dõi, giao lại, hoàn kho | delivery | pharmacist, manager |
| `delivery.proof_view` | Xem ảnh xác nhận giao hàng (mỗi lần xem ghi nhật ký) | delivery | pharmacist, manager |
| `finance.refund_done` | Duyệt hoàn tiền dịch vụ đã thực hiện | finance | manager |
| `hr.adjust.approve` | Duyệt thưởng, trừ thưởng chuyên cần và tạm ứng lương | hr | accountant, manager |
| `hr.payroll.lock` | Chốt kỳ lương | hr | accountant, manager |
| `hr.salary.view` | Xem và tính lương | hr | hr, manager, accountant |
| `pharmacy.audit` | Tra cứu nhật ký thao tác của kho và đối tác | pharmacy | manager, admin |
| `pharmacy.b2b_approve` | Duyệt/từ chối đơn đối tác mua thuốc | pharmacy | manager |
| `pharmacy.commission` | Quy tắc, đối soát, chốt và thanh toán hoa hồng đối tác | pharmacy | accountant, manager |
| `pharmacy.controlled` | Sổ, báo cáo, kiểm tra hằng ngày thuốc kiểm soát đặc biệt | pharmacy | pharmacist, manager |
| `pharmacy.po_approve` | Duyệt đơn đặt hàng | pharmacy | manager |
| `pharmacy.short_dated` | Ngoại lệ nhập lô cận date | pharmacy | pharmacist, manager |
| `pharmacy.unit_factor` | Sửa hệ số quy đổi đơn vị khi đã có tồn kho | pharmacy | manager |
| `reception.export_patients` | Xuất danh sách bệnh nhân (ghi nhật ký, cần mục đích) | reception | manager |
| `reception.import_patients` | Nhập hồ sơ bệnh nhân hàng loạt từ Excel/CSV | reception | manager |
| `reception.merge_patients` | Gộp/hoàn tác hồ sơ trùng | reception | manager |
| `reception.view_national_id` | Xem đầy đủ số giấy tờ định danh (ghi audit, cần lý do) | reception | manager |
| `site.manage` | Soạn và xuất bản trang web công khai của phòng khám (giới thiệu, dịch vụ và giá, người hành nghề, ảnh, tin / ưu đãi) | site | admin, manager |

## Ma trận menu x vai trò

| Menu | Mô-đun | owner | admin | manager | doctor | nurse | technician | receptionist | pharmacist | cashier | accountant | hr | shipper | partner | Ghi chú |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Tổng quan (`adm_dashboard`) | admin |  | [x] | [x] |  |  |  |  |  |  |  |  |  |  |  |
| Khu vực (`adm_regions`) | admin |  | [x] |  |  |  |  |  |  |  |  |  |  |  |  |
| Liên khu vực (`adm_links`) | admin | [x] |  |  |  |  |  |  |  |  |  |  |  |  |  |
| Người dùng (`adm_users`) | admin |  | [x] |  |  |  |  |  |  |  |  |  |  |  |  |
| Phân quyền (`adm_permissions`) | admin |  | [x] | [x] |  |  |  |  |  |  |  |  |  |  |  |
| Chi nhánh (`adm_branches`) | admin |  | [x] | [x] |  |  |  |  |  |  |  |  |  |  |  |
| Nhật ký (`adm_audit`) | admin |  | [x] | [x] |  |  |  |  |  |  |  |  |  |  |  |
| Báo cáo quản trị (`adm_reports`) | admin |  | [x] | [x] |  |  |  |  |  |  |  |  |  |  |  |
| An ninh (`adm_security`) | admin |  | [x] |  |  |  |  |  |  |  |  |  |  |  |  |
| Dữ liệu cá nhân (`adm_privacy`) | admin |  | [x] | [x] |  |  |  | [x] |  |  |  |  |  |  |  |
| Tích hợp (`adm_integrations`) | admin | [x] |  |  |  |  |  |  |  |  |  |  |  |  |  |
| Cấu hình (`adm_settings`) | admin | [x] |  |  |  |  |  |  |  |  |  |  |  |  |  |
| Sao lưu (`adm_backup`) | admin | [x] |  |  |  |  |  |  |  |  |  |  |  |  |  |
| Khám bệnh (`clin_exam`) | clinical |  |  |  | [x] |  |  |  |  |  |  |  |  |  |  |
| Tra cứu bệnh án (`clin_records`) | clinical |  |  |  | [x] | [x] |  |  |  |  |  |  |  |  |  |
| Chỉ định CLS (`clin_orders`) | clinical |  |  |  | [x] | [x] |  |  |  |  |  |  |  |  |  |
| Xét nghiệm & CĐHA (`clin_lab`) | clinical |  |  |  | [x] |  | [x] |  |  |  |  |  |  |  |  |
| Đọc kết quả CĐHA (`clin_imaging`) | clinical |  |  |  | [x] |  |  |  |  |  |  |  |  |  |  |
| Sơ đồ răng & hình vẽ (`clin_dental`) | clinical |  |  |  | [x] | [x] |  |  |  |  |  |  |  |  |  |
| Mẫu bệnh án (`clin_templates`) | clinical |  |  | [x] | [x] |  |  |  |  |  |  |  |  |  |  |
| Ký số hàng loạt (`clin_sign`) | clinical |  |  |  | [x] |  |  |  |  |  |  |  |  |  |  |
| Báo cáo chuyên môn (`clin_reports`) | clinical |  |  | [x] | [x] |  |  |  |  |  |  |  |  |  |  |
| Ngoại tuyến & đồng bộ (`clin_offline`) | clinical |  |  |  | [x] | [x] |  |  |  |  |  |  |  |  |  |
| Đơn thuốc quốc gia (`clin_national`) | clinical |  |  | [x] | [x] |  |  |  |  |  |  |  |  |  |  |
| Truy cập khẩn cấp (`clin_breakglass`) | clinical |  |  | [x] |  |  |  |  |  |  |  |  |  |  |  |
| Khách hàng (`crm_customers`) | crm |  |  | [x] |  |  |  | [x] |  | [x] |  |  |  |  |  |
| Chiến dịch (`crm_campaigns`) | crm |  |  | [x] |  |  |  | [x] |  |  |  |  |  |  |  |
| Phản hồi (`crm_feedback`) | crm |  |  | [x] |  |  |  | [x] |  |  |  |  |  |  |  |
| Đơn cần giao (`dl_ship`) | delivery |  |  |  |  |  |  |  |  |  |  |  | [x] |  |  |
| Điều phối giao thuốc (`dl_dispatch`) | delivery |  |  | [x] |  |  |  |  | [x] |  |  |  |  |  | quyền hạn `delivery.dispatch` |
| Ảnh xác nhận (`dl_proofs`) | delivery |  |  | [x] |  |  |  |  | [x] |  |  |  |  |  | quyền hạn `delivery.proof_view` |
| Phí và cấu hình giao (`dl_config`) | delivery |  | [x] | [x] |  |  |  |  |  |  |  |  |  |  | quyền hạn `delivery.config` |
| Đơn vận chuyển (`dl_partner`) | delivery |  |  |  |  |  |  |  |  |  |  |  |  | [x] |  |
| Bảng giá dịch vụ (`fin_services`) | finance |  |  | [x] |  |  |  |  |  | [x] | [x] |  |  |  |  |
| Thu ngân (`fin_billing`) | finance |  |  | [x] |  |  |  |  |  | [x] | [x] |  |  |  |  |
| Thu hộ (COD) (`fin_cod`) | finance |  |  | [x] |  |  |  |  |  | [x] | [x] |  |  |  |  |
| Hóa đơn điện tử (`fin_invoices`) | finance |  |  | [x] |  |  |  |  |  | [x] | [x] |  |  |  |  |
| Sổ quỹ & ca (`fin_cashbook`) | finance |  |  | [x] |  |  |  |  |  | [x] | [x] |  |  |  |  |
| BHYT & bảo hiểm (`fin_claims`) | finance |  |  | [x] |  |  |  |  |  |  | [x] |  |  |  |  |
| Sổ cái & thuế (`fin_ledger`) | finance |  |  | [x] |  |  |  |  |  |  | [x] |  |  |  |  |
| Bảng điều khiển (`fin_dashboard`) | finance | [x] |  | [x] |  |  |  |  |  |  | [x] |  |  |  |  |
| Báo cáo tài chính (`fin_reports`) | finance | [x] |  | [x] |  |  |  |  |  |  | [x] |  |  |  |  |
| Cổng nhân viên (`hr_portal`) | hr |  |  | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] |  |  |
| Nhân sự (`hr_employees`) | hr |  |  | [x] |  |  |  |  |  |  | [x] | [x] |  |  |  |
| Tổ chức (`hr_org`) | hr |  |  | [x] |  |  |  |  |  |  | [x] | [x] |  |  |  |
| Hợp đồng LĐ (`hr_contracts`) | hr |  |  | [x] |  |  |  |  |  |  |  | [x] |  |  |  |
| Xếp ca (`hr_shifts`) | hr |  |  | [x] | [x] | [x] | [x] | [x] |  |  | [x] | [x] | [x] |  |  |
| Chấm công/Phép (`hr_attendance`) | hr |  |  | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] |  |  |
| Bảng công (`hr_timesheet`) | hr |  |  | [x] |  |  |  |  |  |  | [x] | [x] |  |  |  |
| Thưởng/Chuyên cần/Ứng (`hr_adjust`) | hr |  |  | [x] |  |  |  |  |  |  | [x] | [x] |  |  |  |
| Lương (`hr_payroll`) | hr |  |  | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] |  |  |
| Báo cáo NS-Lương (`hr_reports`) | hr |  |  | [x] |  |  |  |  |  |  | [x] | [x] |  |  |  |
| Tuyển dụng (`hr_recruit`) | hr |  |  | [x] |  |  |  |  |  |  |  | [x] |  |  |  |
| Đào tạo (`hr_training`) | hr |  |  | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] |  |  |
| Nghỉ việc (`hr_offboard`) | hr |  |  | [x] |  |  |  |  |  |  | [x] | [x] |  |  |  |
| KPI (`hr_kpi`) | hr |  |  | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] |  |  |
| CĐHA gửi đối tác (`img_orders`) | imaging |  |  | [x] | [x] | [x] | [x] | [x] |  |  | [x] |  |  |  |  |
| Ca chụp (`img_ptl_orders`) | imaging |  |  |  |  |  |  |  |  |  |  |  |  | [x] |  |
| Đối soát ca chụp (`img_ptl_stats`) | imaging |  |  |  |  |  |  |  |  |  |  |  |  | [x] |  |
| Liên kết app bệnh nhân (`pa_links`) | pa_link |  |  | [x] |  |  |  | [x] |  |  |  |  |  |  |  |
| Kết quả trên app bệnh nhân (`pa_results`) | pa_records |  |  | [x] | [x] |  | [x] |  |  |  |  |  |  |  |  |
| Cài đặt app bệnh nhân (`pa_settings`) | pa_records |  | [x] | [x] |  |  |  |  |  |  |  |  |  |  |  |
| Danh mục thuốc (`ph_drugs`) | pharmacy |  |  | [x] | [x] |  |  |  | [x] |  |  |  |  |  |  |
| Kho thuốc (`ph_stock`) | pharmacy |  |  | [x] |  |  |  |  | [x] |  | [x] |  |  |  |  |
| Phát thuốc (`ph_dispense`) | pharmacy |  |  |  |  |  |  |  | [x] |  |  |  |  |  |  |
| Bán lẻ & trả thuốc (`ph_retail`) | pharmacy |  |  | [x] |  |  |  |  | [x] |  |  |  |  |  |  |
| Nhà cung cấp (`ph_suppliers`) | pharmacy |  |  | [x] |  |  |  |  | [x] |  | [x] |  |  |  |  |
| Đối tác (`ph_partners`) | pharmacy |  |  | [x] |  |  |  | [x] |  |  | [x] |  |  |  |  |
| Đơn thuốc giao tận nơi (`ph_rxship`) | pharmacy |  |  | [x] |  |  |  |  | [x] |  |  |  |  |  |  |
| Nhận hàng hoàn (`ph_returns_in`) | pharmacy |  |  | [x] |  |  |  |  | [x] |  |  |  |  |  |  |
| Bán buôn đối tác (`ph_b2b`) | pharmacy |  |  | [x] |  |  |  |  | [x] |  | [x] |  |  |  |  |
| Bảo hiểm (`ph_insurance`) | pharmacy |  |  | [x] |  |  |  |  |  | [x] | [x] |  |  |  |  |
| Xét nghiệm gửi ngoài (`ph_lab`) | pharmacy |  |  | [x] | [x] | [x] | [x] |  |  |  | [x] |  |  |  |  |
| Chuyển tuyến (`ph_referral`) | pharmacy |  |  | [x] | [x] |  |  | [x] |  |  |  |  |  |  |  |
| Hoa hồng đối tác (`ph_commission`) | pharmacy |  |  | [x] |  |  |  |  |  |  | [x] |  |  |  |  |
| Báo cáo kho & nhật ký (`ph_reports`) | pharmacy |  |  | [x] |  |  |  |  | [x] |  | [x] |  |  |  |  |
| Đặt hàng (`ph_ptl_shop`) | pharmacy |  |  |  |  |  |  |  |  |  |  |  |  | [x] |  |
| Đơn hàng & giao hàng (`ph_ptl_orders`) | pharmacy |  |  |  |  |  |  |  |  |  |  |  |  | [x] |  |
| Công nợ & hóa đơn (`ph_ptl_debt`) | pharmacy |  |  |  |  |  |  |  |  |  |  |  |  | [x] |  |
| Bệnh nhân (`patients`) | reception |  |  | [x] | [x] | [x] |  | [x] |  | [x] |  |  |  |  |  |
| Đăng ký khám (`register`) | reception |  |  | [x] |  | [x] |  | [x] |  |  |  |  |  |  |  |
| Lịch hẹn (`appointments`) | reception |  |  | [x] | [x] | [x] |  | [x] |  |  |  |  |  |  |  |
| Hàng chờ (`queue`) | reception |  |  | [x] | [x] | [x] | [x] | [x] |  |  |  |  |  |  |  |
| Tái khám (`followups`) | reception |  |  | [x] | [x] | [x] |  | [x] |  |  |  |  |  |  |  |
| Gọi lại bỏ hẹn (`followups_recall`) | reception |  |  | [x] |  |  |  | [x] |  |  |  |  |  |  |  |
| Báo cáo tiếp đón (`appointments_report`) | reception |  |  | [x] |  |  |  |  |  |  |  |  |  |  |  |
| Phòng & thiết bị (`queue_rooms`) | reception |  |  | [x] |  |  |  |  |  |  |  |  |  |  |  |
| Kiosk & màn hình TV (`queue_kiosks`) | reception |  |  | [x] |  |  |  |  |  |  |  |  |  |  |  |
| Nhập/xuất hồ sơ (`patients_import`) | reception |  |  | [x] |  |  |  |  |  |  |  |  |  |  | quyền hạn `reception.import_patients`, `reception.export_patients` |
| Thiết lập phòng khám (`adm_setup`) | setup |  | [x] |  |  |  |  |  |  |  |  |  |  |  |  |
| Trang web phòng khám (`site_editor`) | site |  | [x] | [x] |  |  |  |  |  |  |  |  |  |  | quyền hạn `site.manage` |
| Thuê bao & thanh toán (`sub_billing`) | subscription | [x] |  |  |  |  |  |  |  |  |  |  |  |  |  |
| Zalo OA & chatbot (`zalo_bot`) | zalobot |  |  | [x] |  |  |  | [x] |  |  |  |  |  |  |  |

## Ma trận route x vai trò (theo tiền tố /api/<x>/)

### /api/adm/

| Method | Đường dẫn | owner | admin | manager | doctor | nurse | technician | receptionist | pharmacist | cashier | accountant | hr | shipper | partner | Ghi chú |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| GET | `/api/adm/alerts` |  | [x] |  |  |  |  |  |  |  |  |  |  |  |  |
| POST | `/api/adm/alerts/:id/ack` |  | [x] |  |  |  |  |  |  |  |  |  |  |  |  |
| GET | `/api/adm/api-calls` | [x] |  |  |  |  |  |  |  |  |  |  |  |  |  |
| GET | `/api/adm/api-keys` | [x] |  |  |  |  |  |  |  |  |  |  |  |  |  |
| POST | `/api/adm/api-keys` | [x] |  |  |  |  |  |  |  |  |  |  |  |  |  |
| POST | `/api/adm/api-keys/:id/revoke` | [x] |  |  |  |  |  |  |  |  |  |  |  |  |  |
| GET | `/api/adm/api-scopes` | [x] |  |  |  |  |  |  |  |  |  |  |  |  |  |
| GET | `/api/adm/audit` |  | [x] | [x] |  |  |  |  |  |  |  |  |  |  |  |
| GET | `/api/adm/backups` | [x] |  |  |  |  |  |  |  |  |  |  |  |  |  |
| POST | `/api/adm/backups` | [x] |  |  |  |  |  |  |  |  |  |  |  |  |  |
| POST | `/api/adm/backups/:id/drill` | [x] |  |  |  |  |  |  |  |  |  |  |  |  |  |
| POST | `/api/adm/backups/:id/verify` | [x] |  |  |  |  |  |  |  |  |  |  |  |  |  |
| POST | `/api/adm/backups/check` | [x] |  |  |  |  |  |  |  |  |  |  |  |  |  |
| GET | `/api/adm/backups/drills` | [x] |  |  |  |  |  |  |  |  |  |  |  |  |  |
| GET | `/api/adm/backups/schedule` | [x] |  |  |  |  |  |  |  |  |  |  |  |  |  |
| PUT | `/api/adm/backups/schedule` | [x] |  |  |  |  |  |  |  |  |  |  |  |  |  |
| GET | `/api/adm/backups/status` | [x] |  |  |  |  |  |  |  |  |  |  |  |  |  |
| POST | `/api/adm/bhyt/check-card` |  | [x] | [x] |  |  |  | [x] |  | [x] |  |  |  |  |  |
| GET | `/api/adm/bhyt/claims` |  |  | [x] |  |  |  |  |  | [x] | [x] |  |  |  |  |
| GET | `/api/adm/bhyt/claims/:id` |  |  | [x] |  |  |  |  |  | [x] | [x] |  |  |  |  |
| POST | `/api/adm/bhyt/claims/:id/resubmit` |  |  | [x] |  |  |  |  |  | [x] | [x] |  |  |  |  |
| POST | `/api/adm/bhyt/claims/:id/submit` |  |  | [x] |  |  |  |  |  | [x] | [x] |  |  |  |  |
| GET | `/api/adm/bhyt/claims/:id/xml` |  |  | [x] |  |  |  |  |  | [x] | [x] |  |  |  |  |
| POST | `/api/adm/bhyt/claims/build` |  |  | [x] |  |  |  |  |  | [x] | [x] |  |  |  |  |
| GET | `/api/adm/branches` |  | [x] | [x] |  |  |  |  |  |  |  |  |  |  |  |
| POST | `/api/adm/branches` |  | [x] |  |  |  |  |  |  |  |  |  |  |  |  |
| PUT | `/api/adm/branches/:id` |  | [x] |  |  |  |  |  |  |  |  |  |  |  |  |
| GET | `/api/adm/catalogs` |  | [x] | [x] |  |  |  |  |  |  |  |  |  |  |  |
| GET | `/api/adm/catalogs/:cat/export` |  | [x] | [x] |  |  |  |  |  |  |  |  |  |  |  |
| POST | `/api/adm/catalogs/:cat/import` | [x] |  |  |  |  |  |  |  |  |  |  |  |  |  |
| GET | `/api/adm/catalogs/:cat/items` |  | [x] | [x] |  |  |  |  |  |  |  |  |  |  |  |
| POST | `/api/adm/catalogs/:cat/items` | [x] |  |  |  |  |  |  |  |  |  |  |  |  |  |
| DELETE | `/api/adm/catalogs/:cat/items/:id` | [x] |  |  |  |  |  |  |  |  |  |  |  |  |  |
| PUT | `/api/adm/catalogs/:cat/items/:id` | [x] |  |  |  |  |  |  |  |  |  |  |  |  |  |
| POST | `/api/adm/catalogs/:cat/items/:id/activate` | [x] |  |  |  |  |  |  |  |  |  |  |  |  |  |
| POST | `/api/adm/catalogs/:cat/items/:id/deactivate` | [x] |  |  |  |  |  |  |  |  |  |  |  |  |  |
| GET | `/api/adm/catalogs/:cat/items/:id/versions` |  | [x] | [x] |  |  |  |  |  |  |  |  |  |  |  |
| GET | `/api/adm/config` |  | [x] | [x] |  |  |  |  |  |  |  |  |  |  |  |
| PUT | `/api/adm/config` | [x] |  |  |  |  |  |  |  |  |  |  |  |  |  |
| PUT | `/api/adm/config/branch/:id` |  | [x] |  |  |  |  |  |  |  |  |  |  |  |  |
| GET | `/api/adm/config/effective` |  | [x] | [x] |  |  |  |  |  |  |  |  |  |  |  |
| POST | `/api/adm/config/preview` |  | [x] | [x] |  |  |  |  |  |  |  |  |  |  |  |
| GET | `/api/adm/dashboard` |  | [x] | [x] |  |  |  |  |  |  |  |  |  |  |  |
| GET | `/api/adm/i18n/:lang` | [x] |  |  |  |  |  |  |  |  |  |  |  |  |  |
| PUT | `/api/adm/i18n/:lang` | [x] |  |  |  |  |  |  |  |  |  |  |  |  |  |
| GET | `/api/adm/lis/alerts` |  | [x] |  | [x] |  | [x] |  |  |  |  |  |  |  |  |
| POST | `/api/adm/lis/alerts/:id/ack` |  | [x] |  | [x] |  | [x] |  |  |  |  |  |  |  |  |
| GET | `/api/adm/lis/devices` |  | [x] |  |  |  | [x] |  |  |  |  |  |  |  |  |
| POST | `/api/adm/lis/devices` |  | [x] |  |  |  |  |  |  |  |  |  |  |  |  |
| PUT | `/api/adm/lis/devices/:id` |  | [x] |  |  |  |  |  |  |  |  |  |  |  |  |
| POST | `/api/adm/lis/devices/:id/heartbeat-check` |  | [x] |  |  |  | [x] |  |  |  |  |  |  |  |  |
| GET | `/api/adm/lis/devices/:id/mapping` |  | [x] |  |  |  | [x] |  |  |  |  |  |  |  |  |
| PUT | `/api/adm/lis/devices/:id/mapping` |  | [x] |  |  |  |  |  |  |  |  |  |  |  |  |
| POST | `/api/adm/lis/devices/:id/send-order` |  | [x] |  |  |  | [x] |  |  |  |  |  |  |  |  |
| POST | `/api/adm/lis/heartbeat` | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | công khai (không cần đăng nhập) |
| POST | `/api/adm/lis/ingest` | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | công khai (không cần đăng nhập) |
| GET | `/api/adm/lis/messages` |  | [x] |  | [x] |  | [x] |  |  |  |  |  |  |  |  |
| GET | `/api/adm/lis/messages/:id` |  | [x] |  | [x] |  | [x] |  |  |  |  |  |  |  |  |
| POST | `/api/adm/lis/messages/:id/approve` |  |  |  | [x] |  | [x] |  |  |  |  |  |  |  |  |
| POST | `/api/adm/lis/queue/run` |  | [x] |  |  |  | [x] |  |  |  |  |  |  |  |  |
| GET | `/api/adm/partner-profiles` |  | [x] |  |  |  |  |  |  |  |  |  |  |  |  |
| GET | `/api/adm/privacy/breaches` |  | [x] | [x] |  |  |  |  |  |  |  |  |  |  |  |
| POST | `/api/adm/privacy/breaches` |  | [x] | [x] |  |  |  |  |  |  |  |  |  |  |  |
| PUT | `/api/adm/privacy/breaches/:id` |  | [x] | [x] |  |  |  |  |  |  |  |  |  |  |  |
| GET | `/api/adm/privacy/breaches/:id/report` |  | [x] | [x] |  |  |  |  |  |  |  |  |  |  |  |
| GET | `/api/adm/privacy/dpia` |  | [x] | [x] |  |  |  |  |  |  |  |  |  |  |  |
| POST | `/api/adm/privacy/dpia` |  | [x] | [x] |  |  |  |  |  |  |  |  |  |  |  |
| PUT | `/api/adm/privacy/dpia/:id` |  | [x] | [x] |  |  |  |  |  |  |  |  |  |  |  |
| GET | `/api/adm/privacy/dpo` |  | [x] | [x] |  |  |  |  |  |  |  |  |  |  |  |
| PUT | `/api/adm/privacy/dpo` |  | [x] |  |  |  |  |  |  |  |  |  |  |  |  |
| GET | `/api/adm/privacy/requests` |  | [x] | [x] |  |  |  | [x] |  |  |  |  |  |  |  |
| POST | `/api/adm/privacy/requests` |  | [x] | [x] |  |  |  | [x] |  |  |  |  |  |  |  |
| GET | `/api/adm/privacy/requests/:id/export` |  | [x] | [x] |  |  |  |  |  |  |  |  |  |  |  |
| POST | `/api/adm/privacy/requests/:id/process` |  | [x] | [x] |  |  |  |  |  |  |  |  |  |  |  |
| POST | `/api/adm/privacy/requests/:id/verify-identity` |  | [x] | [x] |  |  |  | [x] |  |  |  |  |  |  |  |
| GET | `/api/adm/privacy/retention` |  | [x] | [x] |  |  |  |  |  |  |  |  |  |  |  |
| GET | `/api/adm/privacy/transfers` |  | [x] | [x] |  |  |  |  |  |  |  |  |  |  |  |
| POST | `/api/adm/privacy/transfers` |  | [x] | [x] |  |  |  |  |  |  |  |  |  |  |  |
| POST | `/api/adm/privacy/transfers/:id/decision` |  | [x] |  |  |  |  |  |  |  |  |  |  |  |  |
| GET | `/api/adm/report-datasets` |  | [x] | [x] |  |  |  |  |  |  |  |  |  |  |  |
| GET | `/api/adm/report-runs/:id/file` | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | mọi người dùng đăng nhập |
| GET | `/api/adm/report-runs/mine` | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | mọi người dùng đăng nhập |
| GET | `/api/adm/report-schedules` |  | [x] | [x] |  |  |  |  |  |  |  |  |  |  |  |
| POST | `/api/adm/report-schedules` |  | [x] | [x] |  |  |  |  |  |  |  |  |  |  |  |
| DELETE | `/api/adm/report-schedules/:id` |  | [x] | [x] |  |  |  |  |  |  |  |  |  |  |  |
| PUT | `/api/adm/report-schedules/:id` |  | [x] | [x] |  |  |  |  |  |  |  |  |  |  |  |
| GET | `/api/adm/report-schedules/:id/runs` |  | [x] | [x] |  |  |  |  |  |  |  |  |  |  |  |
| POST | `/api/adm/report-schedules/run-due` |  | [x] | [x] |  |  |  |  |  |  |  |  |  |  |  |
| GET | `/api/adm/report-templates` |  | [x] | [x] |  |  |  |  |  |  |  |  |  |  |  |
| POST | `/api/adm/report-templates` |  | [x] | [x] |  |  |  |  |  |  |  |  |  |  |  |
| PUT | `/api/adm/report-templates/:id` |  | [x] | [x] |  |  |  |  |  |  |  |  |  |  |  |
| GET | `/api/adm/report-templates/:id/run` |  | [x] | [x] |  |  |  |  |  |  |  |  |  |  |  |
| POST | `/api/adm/report-templates/:id/run` |  | [x] | [x] |  |  |  |  |  |  |  |  |  |  |  |
| GET | `/api/adm/reports/consolidated` |  | [x] | [x] |  |  |  |  |  |  |  |  |  |  |  |
| GET | `/api/adm/reports/diseases` |  | [x] | [x] |  |  |  |  |  |  |  |  |  |  |  |
| GET | `/api/adm/reports/doctors` |  | [x] | [x] | [x] |  |  |  |  |  |  |  |  |  |  |
| GET | `/api/adm/reports/inventory` |  |  | [x] |  |  |  |  |  |  |  |  |  |  |  |
| GET | `/api/adm/reports/inventory/export` |  |  | [x] |  |  |  |  |  |  |  |  |  |  |  |
| GET | `/api/adm/reports/revenue` |  |  | [x] |  |  |  |  |  |  |  |  |  |  |  |
| GET | `/api/adm/reports/revenue/export` |  |  | [x] |  |  |  |  |  |  |  |  |  |  |  |
| GET | `/api/adm/security/2fa-report` |  | [x] |  |  |  |  |  |  |  |  |  |  |  |  |
| GET | `/api/adm/security/events` |  | [x] |  |  |  |  |  |  |  |  |  |  |  |  |
| POST | `/api/adm/security/events/:id/resolve` |  | [x] |  |  |  |  |  |  |  |  |  |  |  |  |
| POST | `/api/adm/security/scan` |  | [x] |  |  |  |  |  |  |  |  |  |  |  |  |
| GET | `/api/adm/users` |  | [x] |  |  |  |  |  |  |  |  |  |  |  |  |
| PUT | `/api/adm/users/:id/roles` |  | [x] |  |  |  |  |  |  |  |  |  |  |  |  |
| POST | `/api/adm/users/:id/status` |  | [x] |  |  |  |  |  |  |  |  |  |  |  |  |
| POST | `/api/adm/users/:id/unlock` |  | [x] |  |  |  |  |  |  |  |  |  |  |  |  |
| GET | `/api/adm/webhooks` | [x] |  |  |  |  |  |  |  |  |  |  |  |  |  |
| POST | `/api/adm/webhooks` | [x] |  |  |  |  |  |  |  |  |  |  |  |  |  |
| PUT | `/api/adm/webhooks/:id` | [x] |  |  |  |  |  |  |  |  |  |  |  |  |  |
| GET | `/api/adm/webhooks/deliveries` | [x] |  |  |  |  |  |  |  |  |  |  |  |  |  |
| POST | `/api/adm/webhooks/dispatch` | [x] |  |  |  |  |  |  |  |  |  |  |  |  |  |
| POST | `/api/adm/webhooks/test` | [x] |  |  |  |  |  |  |  |  |  |  |  |  |  |

### /api/audit/

| Method | Đường dẫn | owner | admin | manager | doctor | nurse | technician | receptionist | pharmacist | cashier | accountant | hr | shipper | partner | Ghi chú |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| GET | `/api/audit` |  | [x] | [x] |  |  |  |  |  |  |  |  |  |  |  |

### /api/auth/

| Method | Đường dẫn | owner | admin | manager | doctor | nurse | technician | receptionist | pharmacist | cashier | accountant | hr | shipper | partner | Ghi chú |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| GET | `/api/auth/2fa` | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | mọi người dùng đăng nhập |
| POST | `/api/auth/2fa/backup-codes` | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | mọi người dùng đăng nhập |
| POST | `/api/auth/2fa/disable` | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | mọi người dùng đăng nhập |
| POST | `/api/auth/2fa/enable` | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | mọi người dùng đăng nhập |
| POST | `/api/auth/2fa/setup` | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | mọi người dùng đăng nhập |
| GET | `/api/auth/contact` | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | mọi người dùng đăng nhập |
| POST | `/api/auth/contact` | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | mọi người dùng đăng nhập |
| POST | `/api/auth/login` | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | công khai (không cần đăng nhập) |
| POST | `/api/auth/login/otp` | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | công khai (không cần đăng nhập) |
| POST | `/api/auth/logout` | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | mọi người dùng đăng nhập |
| POST | `/api/auth/password` | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | mọi người dùng đăng nhập |

### /api/branches/

| Method | Đường dẫn | owner | admin | manager | doctor | nurse | technician | receptionist | pharmacist | cashier | accountant | hr | shipper | partner | Ghi chú |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| PUT | `/api/branches/:id/region` | [x] |  |  |  |  |  |  |  |  |  |  |  |  |  |

### /api/clinical/

| Method | Đường dẫn | owner | admin | manager | doctor | nurse | technician | receptionist | pharmacist | cashier | accountant | hr | shipper | partner | Ghi chú |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| GET | `/api/clinical/advice` |  |  |  | [x] |  |  |  |  |  |  |  |  |  |  |
| POST | `/api/clinical/advice` |  |  |  | [x] |  |  |  |  |  |  |  |  |  |  |
| POST | `/api/clinical/attachments/:id/complete` |  |  |  | [x] | [x] |  |  |  |  |  |  |  |  |  |
| POST | `/api/clinical/attachments/:id/delete` |  |  |  | [x] | [x] |  |  |  |  |  |  |  |  |  |
| GET | `/api/clinical/attachments/:id/download` |  |  |  | [x] | [x] |  |  |  |  |  |  |  |  |  |
| PUT | `/api/clinical/attachments/:id/parts/:n` |  |  |  | [x] | [x] |  |  |  |  |  |  |  |  |  |
| GET | `/api/clinical/break-glass` |  |  | [x] |  |  |  |  |  |  |  |  |  |  |  |
| POST | `/api/clinical/break-glass` |  |  |  | [x] | [x] |  |  |  |  |  |  |  |  | quyền hạn `clinical.break_glass` |
| POST | `/api/clinical/break-glass/:id/review` |  |  | [x] |  |  |  |  |  |  |  |  |  |  |  |
| GET | `/api/clinical/certs` |  | [x] |  | [x] |  |  |  |  |  |  |  |  |  |  |
| POST | `/api/clinical/certs` |  | [x] |  |  |  |  |  |  |  |  |  |  |  |  |
| POST | `/api/clinical/certs/:id/revoke` |  | [x] |  |  |  |  |  |  |  |  |  |  |  |  |
| GET | `/api/clinical/chronic/:id/chart` |  |  |  | [x] | [x] |  |  |  |  |  |  |  |  |  |
| POST | `/api/clinical/chronic/:id/close` |  |  |  | [x] |  |  |  |  |  |  |  |  |  |  |
| GET | `/api/clinical/chronic/defaults` |  |  |  | [x] |  |  |  |  |  |  |  |  |  |  |
| POST | `/api/clinical/dental/:id/void` |  |  |  | [x] |  |  |  |  |  |  |  |  |  |  |
| GET | `/api/clinical/dental/meta` |  |  |  | [x] | [x] |  |  |  |  |  |  |  |  |  |
| POST | `/api/clinical/documents/:id/cancel` |  |  |  | [x] |  |  |  |  |  |  |  |  |  |  |
| GET | `/api/clinical/documents/:id/print` |  |  |  | [x] | [x] |  |  |  |  |  |  |  |  |  |
| POST | `/api/clinical/documents/:id/sign` |  |  |  | [x] |  |  |  |  |  |  |  |  |  |  |
| GET | `/api/clinical/dosing` |  |  |  | [x] |  |  |  |  |  |  |  |  |  |  |
| POST | `/api/clinical/drawings/:id/delete` |  |  |  | [x] |  |  |  |  |  |  |  |  |  |  |
| GET | `/api/clinical/drugs` |  |  |  | [x] |  |  |  |  |  |  |  |  |  |  |
| GET | `/api/clinical/enc-templates` |  |  | [x] | [x] | [x] |  |  |  |  |  |  |  |  |  |
| POST | `/api/clinical/enc-templates` |  |  | [x] | [x] |  |  |  |  |  |  |  |  |  |  |
| DELETE | `/api/clinical/enc-templates/:id` |  |  | [x] | [x] |  |  |  |  |  |  |  |  |  |  |
| PUT | `/api/clinical/enc-templates/:id` |  |  | [x] | [x] |  |  |  |  |  |  |  |  |  |  |
| GET | `/api/clinical/encounters/:id` |  |  |  | [x] | [x] |  |  |  |  |  |  |  |  |  |
| PUT | `/api/clinical/encounters/:id` |  |  |  | [x] |  |  |  |  |  |  |  |  |  |  |
| POST | `/api/clinical/encounters/:id/addendum` |  |  |  | [x] |  |  |  |  |  |  |  |  |  |  |
| POST | `/api/clinical/encounters/:id/allergy` |  |  |  | [x] | [x] |  |  |  |  |  |  |  |  |  |
| GET | `/api/clinical/encounters/:id/attachments` |  |  |  | [x] | [x] |  |  |  |  |  |  |  |  |  |
| POST | `/api/clinical/encounters/:id/attachments` |  |  |  | [x] | [x] |  |  |  |  |  |  |  |  |  |
| GET | `/api/clinical/encounters/:id/audit-log` |  | [x] | [x] |  |  |  |  |  |  |  |  |  |  |  |
| POST | `/api/clinical/encounters/:id/check-rx` |  |  |  | [x] |  |  |  |  |  |  |  |  |  |  |
| POST | `/api/clinical/encounters/:id/copy-from` |  |  |  | [x] |  |  |  |  |  |  |  |  |  |  |
| POST | `/api/clinical/encounters/:id/dental` |  |  |  | [x] |  |  |  |  |  |  |  |  |  |  |
| GET | `/api/clinical/encounters/:id/dental/print` |  |  |  | [x] | [x] |  |  |  |  |  |  |  |  |  |
| POST | `/api/clinical/encounters/:id/documents` |  |  |  | [x] |  |  |  |  |  |  |  |  |  |  |
| POST | `/api/clinical/encounters/:id/dose-calc` |  |  |  | [x] |  |  |  |  |  |  |  |  |  |  |
| GET | `/api/clinical/encounters/:id/drawings` |  |  |  | [x] | [x] |  |  |  |  |  |  |  |  |  |
| POST | `/api/clinical/encounters/:id/drawings` |  |  |  | [x] |  |  |  |  |  |  |  |  |  |  |
| POST | `/api/clinical/encounters/:id/finish` |  |  |  | [x] |  |  |  |  |  |  |  |  |  |  |
| POST | `/api/clinical/encounters/:id/orders` |  |  |  | [x] |  |  |  |  |  |  |  |  |  |  |
| POST | `/api/clinical/encounters/:id/prescribe` |  |  |  | [x] |  |  |  |  |  |  |  |  |  |  |
| GET | `/api/clinical/encounters/:id/print` |  |  |  | [x] | [x] |  |  |  |  |  |  |  |  |  |
| GET | `/api/clinical/encounters/:id/revisions` |  |  |  | [x] | [x] |  |  |  |  |  |  |  |  |  |
| POST | `/api/clinical/encounters/:id/sign` |  |  |  | [x] |  |  |  |  |  |  |  |  |  |  |
| PUT | `/api/clinical/encounters/:id/structured` |  |  |  | [x] |  |  |  |  |  |  |  |  |  |  |
| GET | `/api/clinical/encounters/:id/verify` |  |  |  | [x] | [x] |  |  |  |  |  |  |  |  |  |
| PUT | `/api/clinical/encounters/:id/vitals` |  |  |  | [x] | [x] |  |  |  |  |  |  |  |  |  |
| GET | `/api/clinical/exam-systems` |  |  |  | [x] | [x] |  |  |  |  |  |  |  |  |  |
| GET | `/api/clinical/icd10` |  |  |  | [x] | [x] |  |  |  |  |  |  |  |  |  |
| POST | `/api/clinical/icd10` |  | [x] |  |  |  |  |  |  |  |  |  |  |  |  |
| POST | `/api/clinical/imaging/:id/approve` |  |  |  | [x] |  |  |  |  |  |  |  |  |  | quyền hạn `clinical.imaging_report` |
| GET | `/api/clinical/imaging/:id/report` |  |  |  | [x] | [x] |  |  |  |  |  |  |  |  |  |
| POST | `/api/clinical/imaging/:id/report` |  |  |  | [x] |  |  |  |  |  |  |  |  |  | quyền hạn `clinical.imaging_report` |
| POST | `/api/clinical/imaging/:id/studies` |  |  |  | [x] |  |  |  |  |  |  |  |  |  | quyền hạn `clinical.imaging_report` |
| GET | `/api/clinical/imaging/config` |  | [x] | [x] |  |  |  |  |  |  |  |  |  |  |  |
| POST | `/api/clinical/imaging/config` |  | [x] |  |  |  |  |  |  |  |  |  |  |  |  |
| GET | `/api/clinical/imaging/mwl` |  |  |  | [x] |  | [x] |  |  |  |  |  |  |  |  |
| GET | `/api/clinical/imaging/reports` |  |  |  | [x] |  |  |  |  |  |  |  |  |  | quyền hạn `clinical.imaging_report` |
| GET | `/api/clinical/imaging/templates` |  |  |  | [x] |  | [x] |  |  |  |  |  |  |  |  |
| GET | `/api/clinical/lab-refs` |  |  |  | [x] |  | [x] |  |  |  |  |  |  |  |  |
| GET | `/api/clinical/lab/:id` |  |  |  | [x] |  | [x] |  |  |  |  |  |  |  |  |
| POST | `/api/clinical/lab/:id/approve` |  |  |  |  |  | [x] |  |  |  |  |  |  |  |  |
| POST | `/api/clinical/lab/:id/collect` |  |  |  |  |  | [x] |  |  |  |  |  |  |  |  |
| POST | `/api/clinical/lab/:id/correct` |  |  |  |  |  | [x] |  |  |  |  |  |  |  |  |
| POST | `/api/clinical/lab/:id/result` |  |  |  |  |  | [x] |  |  |  |  |  |  |  |  |
| POST | `/api/clinical/lab/:id/start` |  |  |  |  |  | [x] |  |  |  |  |  |  |  |  |
| GET | `/api/clinical/lab/alerts` |  |  |  | [x] |  |  |  |  |  |  |  |  |  |  |
| POST | `/api/clinical/lab/alerts/:id/ack` |  |  |  | [x] |  |  |  |  |  |  |  |  |  |  |
| GET | `/api/clinical/lab/worklist` |  |  |  | [x] |  | [x] |  |  |  |  |  |  |  |  |
| POST | `/api/clinical/national/:id/resend` |  |  | [x] | [x] |  |  |  |  |  |  |  |  |  |  |
| GET | `/api/clinical/national/queue` |  |  | [x] | [x] |  |  |  |  |  |  |  |  |  |  |
| POST | `/api/clinical/national/retry` |  |  | [x] | [x] |  |  |  |  |  |  |  |  |  |  |
| GET | `/api/clinical/offline/pack` |  |  |  | [x] | [x] |  |  |  |  |  |  |  |  |  |
| GET | `/api/clinical/orders` |  |  |  | [x] | [x] |  |  |  |  |  |  |  |  |  |
| POST | `/api/clinical/orders/:id/cancel` |  |  |  | [x] |  |  |  |  |  |  |  |  |  |  |
| POST | `/api/clinical/orders/:id/result` |  |  |  | [x] | [x] |  |  |  |  |  |  |  |  |  |
| GET | `/api/clinical/patients/:pid/chronic` |  |  |  | [x] | [x] |  |  |  |  |  |  |  |  |  |
| POST | `/api/clinical/patients/:pid/chronic` |  |  |  | [x] |  |  |  |  |  |  |  |  |  |  |
| GET | `/api/clinical/patients/:pid/dental` |  |  |  | [x] | [x] |  |  |  |  |  |  |  |  |  |
| POST | `/api/clinical/prescriptions/:id/cancel` |  |  |  | [x] |  |  |  |  |  |  |  |  |  |  |
| GET | `/api/clinical/prescriptions/:id/delivery` |  |  |  | [x] | [x] |  |  | [x] |  |  |  |  |  |  |
| POST | `/api/clinical/prescriptions/:id/delivery` |  |  |  | [x] |  |  |  |  |  |  |  |  |  |  |
| GET | `/api/clinical/prescriptions/:id/expand` |  |  |  | [x] |  |  |  |  |  |  |  |  |  |  |
| POST | `/api/clinical/prescriptions/:id/long-term` |  |  |  | [x] |  |  |  |  |  |  |  |  |  |  |
| POST | `/api/clinical/prescriptions/:id/national` |  |  |  | [x] |  |  |  |  |  |  |  |  |  |  |
| GET | `/api/clinical/prescriptions/:id/print` |  |  |  | [x] | [x] |  |  | [x] |  |  |  |  |  |  |
| GET | `/api/clinical/prescriptions/:id/qr` |  |  |  | [x] | [x] |  |  | [x] |  |  |  |  |  |  |
| GET | `/api/clinical/queue` |  |  |  | [x] | [x] |  |  |  |  |  |  |  |  |  |
| GET | `/api/clinical/records` |  |  |  | [x] | [x] |  |  |  |  |  |  |  |  |  |
| GET | `/api/clinical/records/:patientId` |  |  |  | [x] | [x] |  |  |  |  |  |  |  |  |  |
| GET | `/api/clinical/records/:patientId/access-log` |  | [x] | [x] |  |  |  |  |  |  |  |  |  |  |  |
| GET | `/api/clinical/refills` |  |  | [x] | [x] | [x] |  | [x] |  |  |  |  |  |  |  |
| GET | `/api/clinical/refills/config` |  |  | [x] | [x] | [x] |  | [x] |  |  |  |  |  |  |  |
| PUT | `/api/clinical/refills/config` |  |  | [x] |  |  |  |  |  |  |  |  |  |  |  |
| GET | `/api/clinical/refills/marks` |  |  |  | [x] |  |  |  |  |  |  |  |  |  |  |
| POST | `/api/clinical/refills/run` |  |  | [x] |  |  |  |  |  |  |  |  |  |  |  |
| GET | `/api/clinical/reports/followup-adherence` |  |  | [x] | [x] |  |  |  |  |  |  |  |  |  |  |
| GET | `/api/clinical/reports/summary` |  |  | [x] | [x] |  |  |  |  |  |  |  |  |  |  |
| GET | `/api/clinical/rx-delivery/pending` |  |  | [x] |  |  |  |  | [x] |  |  |  |  |  |  |
| GET | `/api/clinical/services` |  |  |  | [x] | [x] |  |  |  |  |  |  |  |  |  |
| POST | `/api/clinical/sign-batch` |  |  |  | [x] |  |  |  |  |  |  |  |  |  |  |
| GET | `/api/clinical/sign-queue` |  |  |  | [x] |  |  |  |  |  |  |  |  |  |  |
| GET | `/api/clinical/symptoms` |  |  |  | [x] | [x] |  |  |  |  |  |  |  |  |  |
| POST | `/api/clinical/sync` |  |  |  | [x] | [x] |  |  |  |  |  |  |  |  |  |
| POST | `/api/clinical/sync/resolve` |  |  |  | [x] | [x] |  |  |  |  |  |  |  |  |  |
| GET | `/api/clinical/templates` |  |  |  | [x] |  |  |  |  |  |  |  |  |  |  |
| POST | `/api/clinical/templates` |  |  |  | [x] |  |  |  |  |  |  |  |  |  |  |
| DELETE | `/api/clinical/templates/:id` |  |  |  | [x] |  |  |  |  |  |  |  |  |  |  |
| GET | `/api/clinical/templates/:id/expand` |  |  |  | [x] |  |  |  |  |  |  |  |  |  |  |
| GET | `/api/clinical/verify-rx` |  |  |  | [x] | [x] |  |  | [x] |  |  |  |  |  |  |
| GET | `/api/clinical/visits/:id/encounter` |  |  |  | [x] | [x] |  |  |  |  |  |  |  |  |  |
| POST | `/api/clinical/visits/:id/open` |  |  |  | [x] | [x] |  |  |  |  |  |  |  |  |  |
| POST | `/api/clinical/visits/:id/start` |  |  |  | [x] |  |  |  |  |  |  |  |  |  |  |

### /api/crm/

| Method | Đường dẫn | owner | admin | manager | doctor | nurse | technician | receptionist | pharmacist | cashier | accountant | hr | shipper | partner | Ghi chú |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| GET | `/api/crm/campaigns` |  |  | [x] |  |  |  | [x] |  |  |  |  |  |  |  |
| POST | `/api/crm/campaigns` |  |  | [x] |  |  |  | [x] |  |  |  |  |  |  |  |
| PUT | `/api/crm/campaigns/:id` |  |  | [x] |  |  |  | [x] |  |  |  |  |  |  |  |
| POST | `/api/crm/campaigns/:id/confirm-ad` |  |  | [x] |  |  |  |  |  |  |  |  |  |  |  |
| POST | `/api/crm/campaigns/:id/run` |  |  | [x] |  |  |  | [x] |  |  |  |  |  |  |  |
| GET | `/api/crm/complaints` |  |  | [x] |  |  |  | [x] |  |  |  |  |  |  |  |
| POST | `/api/crm/complaints` |  |  | [x] |  |  |  | [x] |  |  |  |  |  |  |  |
| PUT | `/api/crm/complaints/:id` |  |  | [x] |  |  |  | [x] |  |  |  |  |  |  |  |
| POST | `/api/crm/complaints/escalate` |  |  | [x] |  |  |  |  |  |  |  |  |  |  |  |
| POST | `/api/crm/consent` |  |  | [x] |  |  |  | [x] |  | [x] |  |  |  |  |  |
| GET | `/api/crm/consent/:patientId/history` |  |  | [x] |  |  |  | [x] |  |  |  |  |  |  |  |
| GET | `/api/crm/consent/report` |  |  | [x] |  |  |  | [x] |  |  |  |  |  |  |  |
| GET | `/api/crm/customers` |  |  | [x] |  |  |  | [x] |  | [x] |  |  |  |  |  |
| GET | `/api/crm/customers/:id` |  |  | [x] |  |  |  | [x] |  | [x] |  |  |  |  |  |
| GET | `/api/crm/customers/:id/timeline` |  |  | [x] |  |  |  | [x] |  | [x] |  |  |  |  |  |
| GET | `/api/crm/dnc` |  |  | [x] |  |  |  | [x] |  |  |  |  |  |  |  |
| POST | `/api/crm/dnc` |  |  | [x] |  |  |  | [x] |  | [x] |  |  |  |  |  |
| POST | `/api/crm/dnc/:id/remove` |  |  | [x] |  |  |  |  |  |  |  |  |  |  |  |
| GET | `/api/crm/feedback/summary` |  |  | [x] |  |  |  | [x] |  |  |  |  |  |  |  |
| POST | `/api/crm/feedback/survey` |  |  | [x] |  |  |  | [x] |  |  |  |  |  |  |  |
| POST | `/api/crm/inbound` |  |  | [x] |  |  |  | [x] |  | [x] |  |  |  |  |  |
| GET | `/api/crm/inbox` |  |  | [x] |  |  |  | [x] |  |  |  |  |  |  |  |
| POST | `/api/crm/inbox/:id/handled` |  |  | [x] |  |  |  | [x] |  |  |  |  |  |  |  |
| POST | `/api/crm/interactions` |  |  | [x] |  |  |  | [x] |  | [x] |  |  |  |  |  |
| POST | `/api/crm/members` |  |  | [x] |  |  |  | [x] |  | [x] |  |  |  |  |  |
| GET | `/api/crm/members/lookup/:card` |  |  | [x] |  |  |  | [x] |  | [x] |  |  |  |  |  |
| POST | `/api/crm/members/review` |  |  | [x] |  |  |  |  |  |  |  |  |  |  |  |
| POST | `/api/crm/optout` |  |  | [x] |  |  |  | [x] |  | [x] |  |  |  |  |  |
| GET | `/api/crm/outbox` |  |  | [x] |  |  |  | [x] |  |  |  |  |  |  |  |
| POST | `/api/crm/outbox/:id/delivery` |  |  | [x] |  |  |  |  |  |  |  |  |  |  |  |
| POST | `/api/crm/outbox/dispatch` |  |  | [x] |  |  |  |  |  |  |  |  |  |  |  |
| POST | `/api/crm/points/earn` |  |  | [x] |  |  |  |  |  | [x] |  |  |  |  |  |
| POST | `/api/crm/points/expire` |  |  | [x] |  |  |  |  |  |  |  |  |  |  |  |
| GET | `/api/crm/points/expiring` |  |  | [x] |  |  |  | [x] |  | [x] |  |  |  |  |  |
| POST | `/api/crm/points/expiry-notice` |  |  | [x] |  |  |  |  |  |  |  |  |  |  |  |
| POST | `/api/crm/points/redeem` |  |  | [x] |  |  |  | [x] |  | [x] |  |  |  |  |  |
| POST | `/api/crm/points/revoke` |  |  | [x] |  |  |  |  |  | [x] |  |  |  |  |  |
| GET | `/api/crm/promotions` |  |  | [x] |  |  |  | [x] |  | [x] |  |  |  |  |  |
| POST | `/api/crm/promotions` |  |  | [x] |  |  |  |  |  |  |  |  |  |  |  |
| PUT | `/api/crm/promotions/:id` |  |  | [x] |  |  |  |  |  |  |  |  |  |  |  |
| GET | `/api/crm/promotions/report` |  |  | [x] |  |  |  |  |  |  |  |  |  |  |  |
| GET | `/api/crm/segments` |  |  | [x] |  |  |  | [x] |  | [x] |  |  |  |  |  |
| POST | `/api/crm/segments` |  |  | [x] |  |  |  | [x] |  |  |  |  |  |  |  |
| GET | `/api/crm/segments/:id/export` |  |  | [x] |  |  |  | [x] |  |  |  |  |  |  |  |
| GET | `/api/crm/segments/:id/members` |  |  | [x] |  |  |  | [x] |  | [x] |  |  |  |  |  |
| PUT | `/api/crm/segments/:id/members` |  |  | [x] |  |  |  | [x] |  |  |  |  |  |  |  |
| POST | `/api/crm/segments/refresh` |  |  | [x] |  |  |  |  |  |  |  |  |  |  |  |
| GET | `/api/crm/sms-info` |  |  | [x] |  |  |  | [x] |  |  |  |  |  |  |  |
| GET | `/api/crm/sms-usage` | [x] |  | [x] |  |  |  |  |  |  |  |  |  |  |  |
| GET | `/api/crm/survey-forms` |  |  | [x] |  |  |  | [x] |  |  |  |  |  |  |  |
| PUT | `/api/crm/survey-forms` |  |  | [x] |  |  |  |  |  |  |  |  |  |  |  |
| GET | `/api/crm/survey/:token` | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | công khai (không cần đăng nhập) |
| POST | `/api/crm/survey/:token` | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | công khai (không cần đăng nhập) |
| POST | `/api/crm/surveys/auto` |  |  | [x] |  |  |  | [x] |  |  |  |  |  |  |  |
| GET | `/api/crm/surveys/report` |  |  | [x] |  |  |  | [x] |  |  |  |  |  |  |  |
| POST | `/api/crm/surveys/send` |  |  | [x] |  |  |  | [x] |  |  |  |  |  |  |  |
| GET | `/api/crm/tasks` |  |  | [x] |  |  |  | [x] |  |  |  |  |  |  |  |
| POST | `/api/crm/tasks` |  |  | [x] |  |  |  | [x] |  |  |  |  |  |  |  |
| POST | `/api/crm/tasks/:id/done` |  |  | [x] |  |  |  | [x] |  |  |  |  |  |  |  |
| GET | `/api/crm/tiers` |  |  | [x] |  |  |  | [x] |  | [x] |  |  |  |  |  |
| GET | `/api/crm/vouchers` |  |  | [x] |  |  |  | [x] |  | [x] |  |  |  |  |  |
| POST | `/api/crm/vouchers` |  |  | [x] |  |  |  |  |  |  |  |  |  |  |  |
| POST | `/api/crm/vouchers/redeem` |  |  | [x] |  |  |  |  |  | [x] |  |  |  |  |  |
| POST | `/api/crm/vouchers/uses/:id/void` |  |  | [x] |  |  |  |  |  |  |  |  |  |  |  |
| POST | `/api/crm/vouchers/validate` |  |  | [x] |  |  |  | [x] |  | [x] |  |  |  |  |  |
| POST | `/api/crm/zalo/callback` | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | công khai (không cần đăng nhập) |
| GET | `/api/crm/zalo/status` |  |  | [x] |  |  |  | [x] |  |  |  |  |  |  |  |
| POST | `/api/crm/zalo/token/expire` |  |  | [x] |  |  |  |  |  |  |  |  |  |  |  |
| POST | `/api/crm/zalo/token/refresh` |  |  | [x] |  |  |  |  |  |  |  |  |  |  |  |
| POST | `/api/crm/zalo/zns/send` |  |  | [x] |  |  |  | [x] |  |  |  |  |  |  |  |

### /api/delivery/

| Method | Đường dẫn | owner | admin | manager | doctor | nurse | technician | receptionist | pharmacist | cashier | accountant | hr | shipper | partner | Ghi chú |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| GET | `/api/delivery/:id` |  |  | [x] |  |  |  |  | [x] |  |  |  | [x] | [x] | quyền hạn `delivery.dispatch` |
| POST | `/api/delivery/:id/assign` |  |  | [x] |  |  |  |  | [x] |  |  |  |  |  | quyền hạn `delivery.dispatch` |
| POST | `/api/delivery/:id/cancel` |  |  | [x] |  |  |  |  | [x] |  |  |  |  |  | quyền hạn `delivery.dispatch` |
| POST | `/api/delivery/:id/deliver` |  |  |  |  |  |  |  |  |  |  |  | [x] | [x] |  |
| POST | `/api/delivery/:id/fail` |  |  |  |  |  |  |  |  |  |  |  | [x] | [x] |  |
| POST | `/api/delivery/:id/otp` |  |  | [x] |  |  |  |  | [x] |  |  |  | [x] | [x] | quyền hạn `delivery.dispatch` |
| POST | `/api/delivery/:id/pickup` |  |  |  |  |  |  |  |  |  |  |  | [x] | [x] |  |
| GET | `/api/delivery/:id/proofs/:pid` |  |  | [x] |  |  |  |  | [x] |  |  |  | [x] |  | quyền hạn `delivery.proof_view` |
| POST | `/api/delivery/:id/proofs/:pid/hold` |  |  | [x] |  |  |  |  | [x] |  |  |  |  |  | quyền hạn `delivery.proof_view` |
| POST | `/api/delivery/:id/redeliver` |  |  | [x] |  |  |  |  | [x] |  |  |  |  |  | quyền hạn `delivery.dispatch` |
| POST | `/api/delivery/:id/requote` |  |  | [x] |  |  |  |  | [x] |  |  |  |  |  | quyền hạn `delivery.dispatch` |
| POST | `/api/delivery/:id/return` |  |  | [x] |  |  |  |  | [x] |  |  |  |  |  | quyền hạn `delivery.dispatch` |
| GET | `/api/delivery/carriers` |  |  | [x] |  |  |  |  | [x] |  |  |  |  |  | quyền hạn `delivery.dispatch` |
| GET | `/api/delivery/cod` |  |  |  |  |  |  |  |  |  |  |  | [x] | [x] |  |
| POST | `/api/delivery/cod/handover` |  |  |  |  |  |  |  |  |  |  |  | [x] | [x] |  |
| GET | `/api/delivery/config` |  | [x] | [x] |  |  |  |  | [x] |  |  |  |  |  | quyền hạn `delivery.dispatch`, `delivery.config` |
| PUT | `/api/delivery/config` |  | [x] | [x] |  |  |  |  |  |  |  |  |  |  | quyền hạn `delivery.config` |
| GET | `/api/delivery/config/public` |  |  |  |  |  |  |  |  |  |  |  | [x] | [x] |  |
| POST | `/api/delivery/fee/quote` |  |  | [x] |  |  |  | [x] | [x] | [x] |  |  |  |  | quyền hạn `delivery.dispatch` |
| POST | `/api/delivery/fees` |  | [x] | [x] |  |  |  |  |  |  |  |  |  |  | quyền hạn `delivery.config` |
| PUT | `/api/delivery/fees/:id` |  | [x] | [x] |  |  |  |  |  |  |  |  |  |  | quyền hạn `delivery.config` |
| GET | `/api/delivery/list` |  |  | [x] |  |  |  |  | [x] |  |  |  |  |  | quyền hạn `delivery.dispatch` |
| GET | `/api/delivery/mine` |  |  |  |  |  |  |  |  |  |  |  | [x] | [x] |  |
| GET | `/api/delivery/mock-outbox` |  | [x] | [x] |  |  |  |  |  |  |  |  |  |  | quyền hạn `delivery.config` |
| GET | `/api/delivery/portal/orders` |  |  |  |  |  |  |  |  |  |  |  |  | [x] |  |
| GET | `/api/delivery/proofs` |  |  | [x] |  |  |  |  | [x] |  |  |  |  |  | quyền hạn `delivery.proof_view` |
| GET | `/api/delivery/report` |  |  | [x] |  |  |  |  | [x] |  |  |  |  |  | quyền hạn `delivery.dispatch` |
| GET | `/api/delivery/shippers` |  |  | [x] |  |  |  |  | [x] |  |  |  |  |  | quyền hạn `delivery.dispatch` |
| GET | `/api/delivery/stats` |  |  | [x] |  |  |  |  | [x] |  |  |  |  |  | quyền hạn `delivery.dispatch` |

### /api/finance/

| Method | Đường dẫn | owner | admin | manager | doctor | nurse | technician | receptionist | pharmacist | cashier | accountant | hr | shipper | partner | Ghi chú |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| GET | `/api/finance/advances` |  |  | [x] |  | [x] |  |  |  | [x] | [x] |  |  |  |  |
| POST | `/api/finance/advances` |  |  | [x] |  |  |  |  |  | [x] | [x] |  |  |  |  |
| POST | `/api/finance/advances/:id/refund` |  |  | [x] |  |  |  |  |  | [x] | [x] |  |  |  |  |
| GET | `/api/finance/approvals` |  |  | [x] |  |  |  |  |  | [x] | [x] |  |  |  |  |
| POST | `/api/finance/approvals` |  |  | [x] |  |  |  |  |  | [x] | [x] |  |  |  |  |
| POST | `/api/finance/approvals/:id/approve` |  |  | [x] |  |  |  |  |  |  |  |  |  |  |  |
| POST | `/api/finance/approvals/:id/reject` |  |  | [x] |  |  |  |  |  |  |  |  |  |  |  |
| GET | `/api/finance/attachments` |  |  | [x] |  |  |  |  |  | [x] | [x] |  |  |  |  |
| POST | `/api/finance/attachments` |  |  | [x] |  |  |  |  |  | [x] | [x] |  |  |  |  |
| GET | `/api/finance/attachments/:id` |  |  | [x] |  |  |  |  |  | [x] | [x] |  |  |  |  |
| GET | `/api/finance/bank-transactions` |  |  | [x] |  |  |  |  |  | [x] | [x] |  |  |  |  |
| POST | `/api/finance/bank-transactions` |  |  | [x] |  |  |  |  |  |  | [x] |  |  |  |  |
| POST | `/api/finance/bank-webhook` | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | công khai (không cần đăng nhập) |
| GET | `/api/finance/bhyt/export` | [x] |  | [x] |  |  |  |  |  |  | [x] |  |  |  |  |
| GET | `/api/finance/budgets` |  |  | [x] |  |  |  |  |  |  | [x] |  |  |  |  |
| PUT | `/api/finance/budgets` |  |  | [x] |  |  |  |  |  |  | [x] |  |  |  |  |
| GET | `/api/finance/cashbook` |  |  | [x] |  |  |  |  |  | [x] | [x] |  |  |  |  |
| POST | `/api/finance/cashbook` |  |  | [x] |  |  |  |  |  | [x] | [x] |  |  |  |  |
| GET | `/api/finance/cashbook/categories` |  |  | [x] |  |  |  |  |  | [x] | [x] |  |  |  |  |
| GET | `/api/finance/cashbook/export` |  |  | [x] |  |  |  |  |  |  | [x] |  |  |  |  |
| GET | `/api/finance/claims/batches` |  |  | [x] |  |  |  |  |  |  | [x] |  |  |  |  |
| POST | `/api/finance/claims/batches` |  |  | [x] |  |  |  |  |  |  | [x] |  |  |  |  |
| GET | `/api/finance/claims/batches/:id` |  |  | [x] |  |  |  |  |  |  | [x] |  |  |  |  |
| PUT | `/api/finance/claims/batches/:id` |  |  | [x] |  |  |  |  |  |  | [x] |  |  |  |  |
| POST | `/api/finance/claims/batches/:id/cancel` |  |  | [x] |  |  |  |  |  |  | [x] |  |  |  |  |
| GET | `/api/finance/claims/batches/:id/report` |  |  | [x] |  |  |  |  |  |  | [x] |  |  |  |  |
| POST | `/api/finance/claims/batches/:id/result` |  |  | [x] |  |  |  |  |  |  | [x] |  |  |  |  |
| POST | `/api/finance/claims/batches/:id/submit` |  |  | [x] |  |  |  |  |  |  | [x] |  |  |  |  |
| POST | `/api/finance/claims/batches/:id/validate` |  |  | [x] |  |  |  |  |  |  | [x] |  |  |  |  |
| GET | `/api/finance/claims/batches/:id/xml` |  |  | [x] |  |  |  |  |  |  | [x] |  |  |  |  |
| POST | `/api/finance/claims/items/:id/resolve` |  |  | [x] |  |  |  |  |  |  | [x] |  |  |  |  |
| GET | `/api/finance/claims/summary` | [x] |  | [x] |  |  |  |  |  |  | [x] |  |  |  |  |
| GET | `/api/finance/cod/handovers` |  |  | [x] |  |  |  |  |  | [x] | [x] |  |  |  |  |
| GET | `/api/finance/cod/handovers/:id` |  |  | [x] |  |  |  |  |  | [x] | [x] |  |  |  |  |
| POST | `/api/finance/cod/handovers/:id/dispute` |  |  | [x] |  |  |  |  |  | [x] | [x] |  |  |  |  |
| POST | `/api/finance/cod/handovers/:id/receive` |  |  | [x] |  |  |  |  |  | [x] | [x] |  |  |  |  |
| GET | `/api/finance/cod/report` | [x] |  | [x] |  |  |  |  |  |  | [x] |  |  |  |  |
| GET | `/api/finance/contracts` |  |  | [x] |  |  |  |  |  | [x] | [x] |  |  |  |  |
| POST | `/api/finance/contracts` |  |  | [x] |  |  |  |  |  |  | [x] |  |  |  |  |
| PUT | `/api/finance/contracts/:id` |  |  | [x] |  |  |  |  |  |  | [x] |  |  |  |  |
| POST | `/api/finance/contracts/:id/invoice` |  |  | [x] |  |  |  |  |  |  | [x] |  |  |  |  |
| POST | `/api/finance/contracts/:id/members` |  |  | [x] |  |  |  |  |  | [x] | [x] |  |  |  |  |
| GET | `/api/finance/contracts/:id/statement` |  |  | [x] |  |  |  |  |  |  | [x] |  |  |  |  |
| GET | `/api/finance/contracts/:id/summary` |  |  | [x] |  |  |  |  |  | [x] | [x] |  |  |  |  |
| POST | `/api/finance/contracts/:id/visits` |  |  | [x] |  |  |  |  |  | [x] | [x] |  |  |  |  |
| GET | `/api/finance/cost-centers` |  |  | [x] |  |  |  |  |  | [x] | [x] |  |  |  |  |
| POST | `/api/finance/cost-centers` |  |  | [x] |  |  |  |  |  |  | [x] |  |  |  |  |
| GET | `/api/finance/dashboard` | [x] |  | [x] |  |  |  |  |  |  | [x] |  |  |  |  |
| GET | `/api/finance/debts` |  |  | [x] |  |  |  |  |  |  | [x] |  |  |  |  |
| GET | `/api/finance/gl/accounts` |  |  | [x] |  |  |  |  |  |  | [x] |  |  |  |  |
| POST | `/api/finance/gl/accounts` |  |  | [x] |  |  |  |  |  |  | [x] |  |  |  |  |
| PUT | `/api/finance/gl/accounts/:code` |  |  | [x] |  |  |  |  |  |  | [x] |  |  |  |  |
| GET | `/api/finance/gl/journal` |  |  | [x] |  |  |  |  |  |  | [x] |  |  |  |  |
| POST | `/api/finance/gl/journal` |  |  | [x] |  |  |  |  |  |  | [x] |  |  |  |  |
| POST | `/api/finance/gl/journal/:id/reverse` |  |  | [x] |  |  |  |  |  |  | [x] |  |  |  |  |
| GET | `/api/finance/gl/ledger` |  |  | [x] |  |  |  |  |  |  | [x] |  |  |  |  |
| GET | `/api/finance/gl/periods` |  |  | [x] |  |  |  |  |  |  | [x] |  |  |  |  |
| POST | `/api/finance/gl/periods/:period/close` |  |  | [x] |  |  |  |  |  |  | [x] |  |  |  |  |
| POST | `/api/finance/gl/post` |  |  | [x] |  |  |  |  |  |  | [x] |  |  |  |  |
| GET | `/api/finance/gl/subledger` |  |  | [x] |  |  |  |  |  |  | [x] |  |  |  |  |
| GET | `/api/finance/gl/trace/:entryId` |  |  | [x] |  |  |  |  |  |  | [x] |  |  |  |  |
| GET | `/api/finance/gl/trial` |  |  | [x] |  |  |  |  |  |  | [x] |  |  |  |  |
| GET | `/api/finance/ins/aging` | [x] |  | [x] |  |  |  |  |  |  | [x] |  |  |  |  |
| GET | `/api/finance/ins/claims` |  |  | [x] |  |  |  |  |  |  | [x] |  |  |  |  |
| POST | `/api/finance/ins/claims/:id/approve` |  |  | [x] |  |  |  |  |  |  | [x] |  |  |  |  |
| POST | `/api/finance/ins/claims/:id/reject` |  |  | [x] |  |  |  |  |  |  | [x] |  |  |  |  |
| POST | `/api/finance/ins/claims/:id/submit` |  |  | [x] |  |  |  |  |  |  | [x] |  |  |  |  |
| POST | `/api/finance/ins/claims/:id/to-patient` |  |  | [x] |  |  |  |  |  |  | [x] |  |  |  |  |
| POST | `/api/finance/ins/claims/sync` |  |  | [x] |  |  |  |  |  |  | [x] |  |  |  |  |
| GET | `/api/finance/ins/payments` |  |  | [x] |  |  |  |  |  |  | [x] |  |  |  |  |
| POST | `/api/finance/ins/payments` |  |  | [x] |  |  |  |  |  |  | [x] |  |  |  |  |
| GET | `/api/finance/ins/reminders` |  |  | [x] |  |  |  |  |  |  | [x] |  |  |  |  |
| GET | `/api/finance/ins/summary` | [x] |  | [x] |  |  |  |  |  |  | [x] |  |  |  |  |
| GET | `/api/finance/invoices` |  |  | [x] |  |  |  |  |  | [x] | [x] |  |  |  |  |
| POST | `/api/finance/invoices` |  |  | [x] |  |  |  |  |  | [x] | [x] |  |  |  |  |
| GET | `/api/finance/invoices/:id` |  |  | [x] |  |  |  |  |  | [x] | [x] |  |  |  |  |
| PUT | `/api/finance/invoices/:id` |  |  | [x] |  |  |  |  |  | [x] | [x] |  |  |  |  |
| POST | `/api/finance/invoices/:id/adjust` |  |  | [x] |  |  |  |  |  |  | [x] |  |  |  |  |
| POST | `/api/finance/invoices/:id/cancel` |  |  | [x] |  |  |  |  |  |  | [x] |  |  |  |  |
| POST | `/api/finance/invoices/:id/issue` |  |  | [x] |  |  |  |  |  | [x] | [x] |  |  |  |  |
| POST | `/api/finance/invoices/:id/replace` |  |  | [x] |  |  |  |  |  |  | [x] |  |  |  |  |
| POST | `/api/finance/invoices/:id/retry` |  |  | [x] |  |  |  |  |  | [x] | [x] |  |  |  |  |
| GET | `/api/finance/invoices/:id/xml` |  |  | [x] |  |  |  |  |  | [x] | [x] |  |  |  |  |
| POST | `/api/finance/invoices/retry-all` |  |  | [x] |  |  |  |  |  |  | [x] |  |  |  |  |
| GET | `/api/finance/package-sales` |  |  | [x] | [x] | [x] |  |  |  | [x] | [x] |  |  |  |  |
| POST | `/api/finance/package-sales/:id/redeem` |  |  | [x] | [x] | [x] |  |  |  | [x] | [x] |  |  |  |  |
| POST | `/api/finance/package-sales/:id/refund` |  |  | [x] |  |  |  |  |  |  |  |  |  |  |  |
| GET | `/api/finance/packages` |  |  | [x] |  |  |  |  |  | [x] | [x] |  |  |  |  |
| POST | `/api/finance/packages` |  |  | [x] |  |  |  |  |  |  | [x] |  |  |  |  |
| PUT | `/api/finance/packages/:id` |  |  | [x] |  |  |  |  |  |  | [x] |  |  |  |  |
| POST | `/api/finance/packages/:id/sell` |  |  | [x] |  |  |  |  |  | [x] | [x] |  |  |  |  |
| GET | `/api/finance/patients/:id/debt` |  |  | [x] | [x] | [x] |  | [x] |  | [x] | [x] |  |  |  |  |
| POST | `/api/finance/pay-links/:id/cancel` |  |  | [x] |  |  |  |  |  | [x] | [x] |  |  |  |  |
| POST | `/api/finance/pay-links/:id/simulate` |  |  | [x] |  |  |  |  |  | [x] | [x] |  |  |  |  |
| POST | `/api/finance/pay-webhook` | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | công khai (không cần đăng nhập) |
| GET | `/api/finance/pay/:token` | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | công khai (không cần đăng nhập) |
| GET | `/api/finance/policies` |  |  | [x] |  |  |  |  |  | [x] | [x] |  |  |  |  |
| POST | `/api/finance/policies` |  |  | [x] |  |  |  |  |  | [x] | [x] |  |  |  |  |
| PUT | `/api/finance/policies/:id` |  |  | [x] |  |  |  |  |  |  | [x] |  |  |  |  |
| GET | `/api/finance/policies/:id/claim` |  |  | [x] |  |  |  |  |  |  | [x] |  |  |  |  |
| GET | `/api/finance/price` |  |  | [x] |  |  |  |  |  | [x] | [x] |  |  |  |  |
| GET | `/api/finance/price-lists` |  |  | [x] |  |  |  |  |  | [x] | [x] |  |  |  |  |
| POST | `/api/finance/price-lists` |  |  | [x] |  |  |  |  |  |  | [x] |  |  |  |  |
| PUT | `/api/finance/price-lists/:id/items` |  |  | [x] |  |  |  |  |  |  | [x] |  |  |  |  |
| GET | `/api/finance/receipts` |  |  | [x] |  |  |  |  |  | [x] | [x] |  |  |  |  |
| POST | `/api/finance/receipts` |  |  | [x] |  |  |  |  |  | [x] | [x] |  |  |  |  |
| GET | `/api/finance/receipts/:id` |  |  | [x] |  |  |  |  |  | [x] | [x] |  |  |  |  |
| POST | `/api/finance/receipts/:id/cancel` |  |  | [x] |  |  |  |  |  | [x] | [x] |  |  |  |  |
| POST | `/api/finance/receipts/:id/pay` |  |  | [x] |  |  |  |  |  | [x] | [x] |  |  |  |  |
| POST | `/api/finance/receipts/:id/pay-link` |  |  | [x] |  |  |  |  |  | [x] | [x] |  |  |  |  |
| GET | `/api/finance/receipts/:id/pay-links` |  |  | [x] |  |  |  |  |  | [x] | [x] |  |  |  |  |
| GET | `/api/finance/receipts/:id/print` |  |  | [x] |  |  |  |  |  | [x] | [x] |  |  |  |  |
| GET | `/api/finance/receipts/:id/qr` |  |  | [x] |  |  |  |  |  | [x] | [x] |  |  |  |  |
| POST | `/api/finance/receipts/:id/settle-advance` |  |  | [x] |  |  |  |  |  | [x] | [x] |  |  |  |  |
| POST | `/api/finance/receipts/:id/to-debt` |  |  | [x] |  |  |  |  |  | [x] | [x] |  |  |  |  |
| POST | `/api/finance/receipts/:id/waive` |  |  | [x] |  |  |  |  |  | [x] | [x] |  |  |  |  |
| GET | `/api/finance/receivables` |  |  | [x] |  |  |  |  |  |  | [x] |  |  |  |  |
| POST | `/api/finance/receivables/:id/settle` |  |  | [x] |  |  |  |  |  |  | [x] |  |  |  |  |
| POST | `/api/finance/receivables/:id/write-off` |  |  | [x] |  |  |  |  |  |  | [x] |  |  |  |  |
| GET | `/api/finance/reconciliation` |  |  | [x] |  |  |  |  |  |  | [x] |  |  |  |  |
| POST | `/api/finance/reconciliation/:id/confirm` |  |  | [x] |  |  |  |  |  |  | [x] |  |  |  |  |
| POST | `/api/finance/reconciliation/:id/reject` |  |  | [x] |  |  |  |  |  |  | [x] |  |  |  |  |
| POST | `/api/finance/reconciliation/bank-tx/:id/link` |  |  | [x] |  |  |  |  |  |  | [x] |  |  |  |  |
| GET | `/api/finance/reconciliation/minutes` |  |  | [x] |  |  |  |  |  |  | [x] |  |  |  |  |
| POST | `/api/finance/reconciliation/pos-settle` |  |  | [x] |  |  |  |  |  |  | [x] |  |  |  |  |
| GET | `/api/finance/reconciliation/summary` |  |  | [x] |  |  |  |  |  |  | [x] |  |  |  |  |
| GET | `/api/finance/refunds` |  |  | [x] |  |  |  |  |  | [x] | [x] |  |  |  |  |
| POST | `/api/finance/refunds` |  |  | [x] |  |  |  |  |  | [x] | [x] |  |  |  |  |
| POST | `/api/finance/refunds/:id/approve` |  |  | [x] |  |  |  |  |  |  |  |  |  |  |  |
| POST | `/api/finance/refunds/:id/pay` |  |  | [x] |  |  |  |  |  | [x] | [x] |  |  |  |  |
| POST | `/api/finance/refunds/:id/reject` |  |  | [x] |  |  |  |  |  |  |  |  |  |  |  |
| GET | `/api/finance/reports/alerts` | [x] |  | [x] |  |  |  |  |  |  | [x] |  |  |  |  |
| GET | `/api/finance/reports/budget` | [x] |  | [x] |  |  |  |  |  |  | [x] |  |  |  |  |
| GET | `/api/finance/reports/discounts` | [x] |  | [x] |  |  |  |  |  |  | [x] |  |  |  |  |
| GET | `/api/finance/reports/expenses` | [x] |  | [x] |  |  |  |  |  |  | [x] |  |  |  |  |
| GET | `/api/finance/reports/pnl` | [x] |  | [x] |  |  |  |  |  |  | [x] |  |  |  |  |
| GET | `/api/finance/reports/profit` | [x] |  | [x] |  |  |  |  |  |  | [x] |  |  |  |  |
| GET | `/api/finance/reports/revenue` | [x] |  | [x] |  |  |  |  |  |  | [x] |  |  |  |  |
| GET | `/api/finance/reports/scope` | [x] |  | [x] |  |  |  |  |  |  | [x] |  |  |  |  |
| GET | `/api/finance/services` | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | mọi người dùng đăng nhập |
| POST | `/api/finance/services` |  |  | [x] |  |  |  |  |  |  | [x] |  |  |  |  |
| PUT | `/api/finance/services/:id` |  |  | [x] |  |  |  |  |  |  | [x] |  |  |  |  |
| GET | `/api/finance/services/:id/history` |  |  | [x] |  |  |  |  |  | [x] | [x] |  |  |  |  |
| POST | `/api/finance/services/import` |  |  | [x] |  |  |  |  |  |  | [x] |  |  |  |  |
| POST | `/api/finance/services/seed-sample` |  |  | [x] |  |  |  |  |  |  | [x] |  |  |  |  |
| GET | `/api/finance/settings` |  |  | [x] |  |  |  |  |  | [x] | [x] |  |  |  |  |
| PUT | `/api/finance/settings` |  |  | [x] |  |  |  |  |  |  | [x] |  |  |  |  |
| GET | `/api/finance/shifts` |  |  | [x] |  |  |  |  |  | [x] | [x] |  |  |  |  |
| POST | `/api/finance/shifts/:id/adjust` |  |  | [x] |  |  |  |  |  | [x] | [x] |  |  |  |  |
| GET | `/api/finance/shifts/:id/report` |  |  | [x] |  |  |  |  |  | [x] | [x] |  |  |  |  |
| POST | `/api/finance/shifts/close` |  |  | [x] |  |  |  |  |  | [x] | [x] |  |  |  |  |
| GET | `/api/finance/shifts/current` |  |  | [x] |  |  |  |  |  | [x] | [x] |  |  |  |  |
| POST | `/api/finance/shifts/open` |  |  | [x] |  |  |  |  |  | [x] | [x] |  |  |  |  |
| GET | `/api/finance/tax/cit-estimate` |  |  | [x] |  |  |  |  |  |  | [x] |  |  |  |  |
| GET | `/api/finance/tax/input` |  |  | [x] |  |  |  |  |  |  | [x] |  |  |  |  |
| POST | `/api/finance/tax/input` |  |  | [x] |  |  |  |  |  |  | [x] |  |  |  |  |
| GET | `/api/finance/tax/output` |  |  | [x] |  |  |  |  |  |  | [x] |  |  |  |  |
| GET | `/api/finance/tax/rate` |  |  | [x] |  |  |  |  |  | [x] | [x] |  |  |  |  |
| GET | `/api/finance/tax/rates` |  |  | [x] |  |  |  |  |  |  | [x] |  |  |  |  |
| POST | `/api/finance/tax/rates` |  |  | [x] |  |  |  |  |  |  | [x] |  |  |  |  |
| GET | `/api/finance/tax/vat-return` |  |  | [x] |  |  |  |  |  |  | [x] |  |  |  |  |
| GET | `/api/finance/visits` |  |  | [x] |  |  |  |  |  | [x] | [x] |  |  |  |  |
| GET | `/api/finance/visits/:id/billing` |  |  | [x] |  |  |  |  |  | [x] | [x] |  |  |  |  |
| GET | `/api/finance/vouchers` |  |  | [x] |  |  |  |  |  | [x] | [x] |  |  |  |  |
| POST | `/api/finance/vouchers` |  |  | [x] |  |  |  |  |  |  | [x] |  |  |  |  |
| PUT | `/api/finance/vouchers/:id` |  |  | [x] |  |  |  |  |  |  | [x] |  |  |  |  |
| GET | `/api/finance/vouchers/check` |  |  | [x] |  |  |  |  |  | [x] | [x] |  |  |  |  |

### /api/hr/

| Method | Đường dẫn | owner | admin | manager | doctor | nurse | technician | receptionist | pharmacist | cashier | accountant | hr | shipper | partner | Ghi chú |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| GET | `/api/hr/adjustments` |  |  | [x] |  |  |  |  |  |  | [x] | [x] |  |  | quyền hạn `hr.salary.view` |
| POST | `/api/hr/adjustments` |  |  | [x] |  |  |  |  |  |  | [x] | [x] |  |  | quyền hạn `hr.salary.view` |
| POST | `/api/hr/adjustments/:id/decide` |  |  | [x] |  |  |  |  |  |  | [x] |  |  |  | quyền hạn `hr.adjust.approve` |
| POST | `/api/hr/adjustments/:id/revoke` |  |  | [x] |  |  |  |  |  |  | [x] | [x] |  |  | quyền hạn `hr.salary.view` |
| GET | `/api/hr/advances` | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | mọi người dùng đăng nhập |
| POST | `/api/hr/advances` | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | mọi người dùng đăng nhập |
| POST | `/api/hr/advances/:id/cancel` | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | mọi người dùng đăng nhập |
| POST | `/api/hr/advances/:id/decide` |  |  | [x] |  |  |  |  |  |  | [x] |  |  |  | quyền hạn `hr.adjust.approve` |
| POST | `/api/hr/advances/:id/pay` |  |  | [x] |  |  |  |  |  |  | [x] |  |  |  | quyền hạn `hr.adjust.approve` |
| GET | `/api/hr/advances/balance` | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | mọi người dùng đăng nhập |
| GET | `/api/hr/attachments/:id` | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | mọi người dùng đăng nhập |
| GET | `/api/hr/attendance` | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | mọi người dùng đăng nhập |
| POST | `/api/hr/attendance` |  |  | [x] |  |  |  |  |  |  |  | [x] |  |  |  |
| GET | `/api/hr/attendance-cut-rules` |  |  | [x] |  |  |  |  |  |  | [x] | [x] |  |  | quyền hạn `hr.salary.view` |
| POST | `/api/hr/attendance-cut-rules` |  |  | [x] |  |  |  |  |  |  | [x] | [x] |  |  | quyền hạn `hr.salary.view` |
| DELETE | `/api/hr/attendance-cut-rules/:id` |  |  | [x] |  |  |  |  |  |  | [x] | [x] |  |  | quyền hạn `hr.salary.view` |
| POST | `/api/hr/attendance/check` | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | mọi người dùng đăng nhập |
| POST | `/api/hr/attendance/qr` | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | mọi người dùng đăng nhập |
| GET | `/api/hr/candidates` |  |  | [x] |  |  |  |  |  |  |  | [x] |  |  |  |
| POST | `/api/hr/candidates` |  |  | [x] |  |  |  |  |  |  |  | [x] |  |  |  |
| GET | `/api/hr/candidates/:id` |  |  | [x] |  |  |  |  |  |  |  | [x] |  |  |  |
| POST | `/api/hr/candidates/:id/convert` |  |  | [x] |  |  |  |  |  |  |  | [x] |  |  |  |
| GET | `/api/hr/candidates/:id/cv` |  |  | [x] |  |  |  |  |  |  |  | [x] |  |  |  |
| POST | `/api/hr/candidates/:id/interviews` |  |  | [x] |  |  |  |  |  |  |  | [x] |  |  |  |
| PUT | `/api/hr/candidates/:id/license` |  |  | [x] |  |  |  |  |  |  |  | [x] |  |  |  |
| POST | `/api/hr/candidates/:id/stage` |  |  | [x] |  |  |  |  |  |  |  | [x] |  |  |  |
| GET | `/api/hr/checkins` |  |  | [x] |  |  |  |  |  |  |  | [x] |  |  |  |
| POST | `/api/hr/checkins/:id/review` |  |  | [x] |  |  |  |  |  |  |  | [x] |  |  |  |
| GET | `/api/hr/commission-rules` |  |  | [x] |  |  |  |  |  |  | [x] | [x] |  |  | quyền hạn `hr.salary.view` |
| POST | `/api/hr/commission-rules` |  |  | [x] |  |  |  |  |  |  | [x] | [x] |  |  | quyền hạn `hr.salary.view` |
| DELETE | `/api/hr/commission-rules/:id` |  |  | [x] |  |  |  |  |  |  | [x] | [x] |  |  | quyền hạn `hr.salary.view` |
| GET | `/api/hr/commission-splits` |  |  | [x] |  |  |  |  |  |  | [x] | [x] |  |  | quyền hạn `hr.salary.view` |
| POST | `/api/hr/commission-splits` |  |  | [x] |  |  |  |  |  |  | [x] | [x] |  |  | quyền hạn `hr.salary.view` |
| GET | `/api/hr/contracts` |  |  | [x] |  |  |  |  |  |  | [x] | [x] |  |  |  |
| POST | `/api/hr/contracts` |  |  | [x] |  |  |  |  |  |  |  | [x] |  |  |  |
| GET | `/api/hr/contracts/:id/appendices` |  |  | [x] |  |  |  |  |  |  | [x] | [x] |  |  | quyền hạn `hr.salary.view` |
| POST | `/api/hr/contracts/:id/appendices` |  |  | [x] |  |  |  |  |  |  |  | [x] |  |  |  |
| GET | `/api/hr/contracts/:id/pdf` | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | mọi người dùng đăng nhập |
| GET | `/api/hr/contracts/:id/print` | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | mọi người dùng đăng nhập |
| POST | `/api/hr/contracts/:id/terminate` |  |  | [x] |  |  |  |  |  |  |  | [x] |  |  |  |
| GET | `/api/hr/courses` | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | mọi người dùng đăng nhập |
| POST | `/api/hr/courses` |  |  | [x] |  |  |  |  |  |  |  | [x] |  |  |  |
| POST | `/api/hr/courses/:id/attendance` |  |  | [x] |  |  |  |  |  |  |  | [x] |  |  |  |
| POST | `/api/hr/courses/:id/certificate` |  |  | [x] |  |  |  |  |  |  |  | [x] |  |  |  |
| POST | `/api/hr/courses/:id/enroll` | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | mọi người dùng đăng nhập |
| GET | `/api/hr/courses/:id/enrollments` |  |  | [x] |  |  |  |  |  |  |  | [x] |  |  |  |
| GET | `/api/hr/departments` | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | mọi người dùng đăng nhập |
| POST | `/api/hr/departments` |  |  | [x] |  |  |  |  |  |  |  | [x] |  |  |  |
| PUT | `/api/hr/departments/:id` |  |  | [x] |  |  |  |  |  |  |  | [x] |  |  |  |
| PUT | `/api/hr/dependants/:id` |  |  | [x] |  |  |  |  |  |  | [x] | [x] |  |  |  |
| GET | `/api/hr/device-logs` |  |  | [x] |  |  |  |  |  |  | [x] | [x] |  |  |  |
| GET | `/api/hr/devices` |  |  | [x] |  |  |  |  |  |  |  | [x] |  |  |  |
| POST | `/api/hr/devices` |  |  | [x] |  |  |  |  |  |  |  | [x] |  |  |  |
| POST | `/api/hr/devices/:id/sync` |  |  | [x] |  |  |  |  |  |  |  | [x] |  |  |  |
| GET | `/api/hr/doctors/available` | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | mọi người dùng đăng nhập |
| GET | `/api/hr/doctors/can-book` | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | mọi người dùng đăng nhập |
| GET | `/api/hr/doctors/schedule` | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | mọi người dùng đăng nhập |
| GET | `/api/hr/employees` |  |  | [x] |  |  |  |  |  |  | [x] | [x] |  |  |  |
| POST | `/api/hr/employees` |  |  | [x] |  |  |  |  |  |  |  | [x] |  |  |  |
| GET | `/api/hr/employees-export` |  |  | [x] |  |  |  |  |  |  | [x] | [x] |  |  |  |
| GET | `/api/hr/employees-import-template` |  |  | [x] |  |  |  |  |  |  |  | [x] |  |  |  |
| GET | `/api/hr/employees/:id` | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | mọi người dùng đăng nhập |
| PUT | `/api/hr/employees/:id` |  |  | [x] |  |  |  |  |  |  |  | [x] |  |  |  |
| GET | `/api/hr/employees/:id/attachments` | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | mọi người dùng đăng nhập |
| POST | `/api/hr/employees/:id/attachments` |  |  | [x] |  |  |  |  |  |  |  | [x] |  |  |  |
| GET | `/api/hr/employees/:id/components` |  |  | [x] |  |  |  |  |  |  | [x] | [x] |  |  | quyền hạn `hr.salary.view` |
| POST | `/api/hr/employees/:id/components` |  |  | [x] |  |  |  |  |  |  | [x] | [x] |  |  | quyền hạn `hr.salary.view` |
| GET | `/api/hr/employees/:id/dependants` | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | mọi người dùng đăng nhập |
| POST | `/api/hr/employees/:id/dependants` |  |  | [x] |  |  |  |  |  |  | [x] | [x] |  |  |  |
| GET | `/api/hr/employees/:id/licenses` | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | mọi người dùng đăng nhập |
| POST | `/api/hr/employees/:id/licenses` |  |  | [x] |  |  |  |  |  |  |  | [x] |  |  |  |
| POST | `/api/hr/employees/:id/reveal-national-id` | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | mọi người dùng đăng nhập |
| GET | `/api/hr/employees/:id/salary-history` |  |  | [x] |  |  |  |  |  |  | [x] | [x] |  |  | quyền hạn `hr.salary.view` |
| GET | `/api/hr/employees/:id/training` | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | mọi người dùng đăng nhập |
| POST | `/api/hr/employees/:id/transfer` |  |  | [x] |  |  |  |  |  |  |  | [x] |  |  |  |
| GET | `/api/hr/employees/:id/transfers` | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | mọi người dùng đăng nhập |
| POST | `/api/hr/employees/import` |  |  | [x] |  |  |  |  |  |  |  | [x] |  |  |  |
| GET | `/api/hr/enrollments/:id/certificate` | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | mọi người dùng đăng nhập |
| GET | `/api/hr/geofence` |  |  | [x] |  |  |  |  |  |  |  | [x] |  |  |  |
| PUT | `/api/hr/geofence` |  |  | [x] |  |  |  |  |  |  |  | [x] |  |  |  |
| GET | `/api/hr/holidays` | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | mọi người dùng đăng nhập |
| POST | `/api/hr/holidays` |  |  | [x] |  |  |  |  |  |  |  | [x] |  |  |  |
| DELETE | `/api/hr/holidays/:id` |  |  | [x] |  |  |  |  |  |  |  | [x] |  |  |  |
| POST | `/api/hr/holidays/seed` |  |  | [x] |  |  |  |  |  |  |  | [x] |  |  |  |
| GET | `/api/hr/insurance/changes` |  |  | [x] |  |  |  |  |  |  | [x] | [x] |  |  | quyền hạn `hr.salary.view` |
| GET | `/api/hr/insurance/statement` |  |  | [x] |  |  |  |  |  |  | [x] | [x] |  |  | quyền hạn `hr.salary.view` |
| POST | `/api/hr/interviews/:id/result` |  |  | [x] |  |  |  |  |  |  |  | [x] |  |  |  |
| GET | `/api/hr/interviews/upcoming` |  |  | [x] |  |  |  |  |  |  |  | [x] |  |  |  |
| GET | `/api/hr/kpi/bonus-config` |  |  | [x] |  |  |  |  |  |  | [x] | [x] |  |  | quyền hạn `hr.salary.view` |
| PUT | `/api/hr/kpi/bonus-config` |  |  | [x] |  |  |  |  |  |  | [x] | [x] |  |  | quyền hạn `hr.salary.view` |
| GET | `/api/hr/kpi/cycles` | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | mọi người dùng đăng nhập |
| POST | `/api/hr/kpi/cycles` |  |  | [x] |  |  |  |  |  |  |  | [x] |  |  |  |
| POST | `/api/hr/kpi/cycles/:id/open-reviews` |  |  | [x] |  |  |  |  |  |  |  | [x] |  |  |  |
| GET | `/api/hr/kpi/reviews` | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | mọi người dùng đăng nhập |
| GET | `/api/hr/kpi/reviews/:id/auto` | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | mọi người dùng đăng nhập |
| POST | `/api/hr/kpi/reviews/:id/finalize` |  |  | [x] |  |  |  |  |  |  | [x] | [x] |  |  | quyền hạn `hr.salary.view` |
| POST | `/api/hr/kpi/reviews/:id/review` |  |  | [x] |  |  |  |  |  |  |  | [x] |  |  |  |
| POST | `/api/hr/kpi/reviews/:id/self` | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | mọi người dùng đăng nhập |
| GET | `/api/hr/kpi/templates` | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | mọi người dùng đăng nhập |
| POST | `/api/hr/kpi/templates` |  |  | [x] |  |  |  |  |  |  |  | [x] |  |  |  |
| GET | `/api/hr/leaves` | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | mọi người dùng đăng nhập |
| POST | `/api/hr/leaves` | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | mọi người dùng đăng nhập |
| POST | `/api/hr/leaves/:id/cancel` | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | mọi người dùng đăng nhập |
| POST | `/api/hr/leaves/:id/decide` |  |  | [x] |  |  |  |  |  |  |  | [x] |  |  |  |
| GET | `/api/hr/leaves/balance` | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | mọi người dùng đăng nhập |
| GET | `/api/hr/legal-missing` |  |  | [x] |  |  |  |  |  |  |  | [x] |  |  |  |
| PUT | `/api/hr/licenses/:id` |  |  | [x] |  |  |  |  |  |  |  | [x] |  |  |  |
| GET | `/api/hr/licenses/alerts` |  |  | [x] |  |  |  |  |  |  | [x] | [x] |  |  |  |
| POST | `/api/hr/licenses/alerts/run` |  |  | [x] |  |  |  |  |  |  |  | [x] |  |  |  |
| GET | `/api/hr/licenses/expiring` |  |  | [x] |  |  |  |  |  |  | [x] | [x] |  |  |  |
| GET | `/api/hr/licenses/expiring-export` |  |  | [x] |  |  |  |  |  |  | [x] | [x] |  |  |  |
| GET | `/api/hr/me` | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | mọi người dùng đăng nhập |
| GET | `/api/hr/notifications` | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | mọi người dùng đăng nhập |
| POST | `/api/hr/notifications/read` | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | mọi người dùng đăng nhập |
| POST | `/api/hr/offboard-items/:id` |  |  | [x] |  |  |  |  |  |  |  | [x] |  |  |  |
| GET | `/api/hr/offboardings` |  |  | [x] |  |  |  |  |  |  | [x] | [x] |  |  |  |
| POST | `/api/hr/offboardings` |  |  | [x] |  |  |  |  |  |  |  | [x] |  |  |  |
| GET | `/api/hr/offboardings/:id` |  |  | [x] |  |  |  |  |  |  | [x] | [x] |  |  |  |
| POST | `/api/hr/offboardings/:id/apply-settlement` |  |  | [x] |  |  |  |  |  |  | [x] | [x] |  |  | quyền hạn `hr.salary.view` |
| POST | `/api/hr/offboardings/:id/cancel` |  |  | [x] |  |  |  |  |  |  |  | [x] |  |  |  |
| GET | `/api/hr/offboardings/:id/certificate` |  |  | [x] |  |  |  |  |  |  | [x] | [x] |  |  |  |
| POST | `/api/hr/offboardings/:id/complete` |  |  | [x] |  |  |  |  |  |  |  | [x] |  |  |  |
| GET | `/api/hr/offboardings/:id/settlement` |  |  | [x] |  |  |  |  |  |  | [x] | [x] |  |  | quyền hạn `hr.salary.view` |
| GET | `/api/hr/org` | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | mọi người dùng đăng nhập |
| GET | `/api/hr/outbox` |  |  | [x] |  |  |  |  |  |  | [x] | [x] |  |  | quyền hạn `hr.salary.view` |
| POST | `/api/hr/outbox/:id/retry` |  |  | [x] |  |  |  |  |  |  | [x] | [x] |  |  | quyền hạn `hr.salary.view` |
| POST | `/api/hr/outbox/run` |  |  | [x] |  |  |  |  |  |  | [x] | [x] |  |  | quyền hạn `hr.salary.view` |
| GET | `/api/hr/overtime` | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | mọi người dùng đăng nhập |
| POST | `/api/hr/overtime` | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | mọi người dùng đăng nhập |
| POST | `/api/hr/overtime/:id/decide` |  |  | [x] |  |  |  |  |  |  |  | [x] |  |  |  |
| GET | `/api/hr/overtime/comp-balance` | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | mọi người dùng đăng nhập |
| GET | `/api/hr/overtime/summary` |  |  | [x] |  |  |  |  |  |  |  | [x] |  |  |  |
| GET | `/api/hr/pay-components` |  |  | [x] |  |  |  |  |  |  | [x] | [x] |  |  | quyền hạn `hr.salary.view` |
| POST | `/api/hr/pay-components` |  |  | [x] |  |  |  |  |  |  | [x] | [x] |  |  | quyền hạn `hr.salary.view` |
| PUT | `/api/hr/pay-components/:id` |  |  | [x] |  |  |  |  |  |  | [x] | [x] |  |  | quyền hạn `hr.salary.view` |
| GET | `/api/hr/payroll/periods` |  |  | [x] |  |  |  |  |  |  | [x] | [x] |  |  | quyền hạn `hr.salary.view` |
| POST | `/api/hr/payroll/periods` |  |  | [x] |  |  |  |  |  |  | [x] | [x] |  |  | quyền hạn `hr.salary.view` |
| GET | `/api/hr/payroll/periods/:id/bank-csv` |  |  | [x] |  |  |  |  |  |  | [x] | [x] |  |  | quyền hạn `hr.salary.view` |
| GET | `/api/hr/payroll/periods/:id/bank-file` |  |  | [x] |  |  |  |  |  |  | [x] | [x] |  |  | quyền hạn `hr.salary.view` |
| POST | `/api/hr/payroll/periods/:id/calculate` |  |  | [x] |  |  |  |  |  |  | [x] | [x] |  |  | quyền hạn `hr.salary.view` |
| GET | `/api/hr/payroll/periods/:id/commission/:employee_id` |  |  | [x] |  |  |  |  |  |  | [x] | [x] |  |  | quyền hạn `hr.salary.view` |
| GET | `/api/hr/payroll/periods/:id/journal` |  |  | [x] |  |  |  |  |  |  | [x] | [x] |  |  | quyền hạn `hr.salary.view` |
| POST | `/api/hr/payroll/periods/:id/journal/post` |  |  | [x] |  |  |  |  |  |  | [x] |  |  |  | quyền hạn `hr.payroll.lock` |
| POST | `/api/hr/payroll/periods/:id/lock` |  |  | [x] |  |  |  |  |  |  | [x] |  |  |  | quyền hạn `hr.payroll.lock` |
| POST | `/api/hr/payroll/periods/:id/review` |  |  | [x] |  |  |  |  |  |  | [x] |  |  |  | quyền hạn `hr.payroll.lock` |
| POST | `/api/hr/payroll/periods/:id/send-slips` |  |  | [x] |  |  |  |  |  |  | [x] | [x] |  |  | quyền hạn `hr.salary.view` |
| GET | `/api/hr/payroll/periods/:id/sends` |  |  | [x] |  |  |  |  |  |  | [x] | [x] |  |  | quyền hạn `hr.salary.view` |
| GET | `/api/hr/payroll/periods/:id/slips` |  |  | [x] |  |  |  |  |  |  | [x] | [x] |  |  | quyền hạn `hr.salary.view` |
| GET | `/api/hr/payroll/periods/:id/summary` |  |  | [x] |  |  |  |  |  |  | [x] | [x] |  |  | quyền hạn `hr.salary.view` |
| GET | `/api/hr/payroll/settings` |  |  | [x] |  |  |  |  |  |  | [x] | [x] |  |  | quyền hạn `hr.salary.view` |
| PUT | `/api/hr/payroll/settings` |  |  | [x] |  |  |  |  |  |  | [x] |  |  |  | quyền hạn `hr.payroll.lock` |
| GET | `/api/hr/payslip-complaints` | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | mọi người dùng đăng nhập |
| POST | `/api/hr/payslip-complaints/:id/respond` |  |  | [x] |  |  |  |  |  |  | [x] | [x] |  |  | quyền hạn `hr.salary.view` |
| GET | `/api/hr/payslips/:id` | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | mọi người dùng đăng nhập |
| POST | `/api/hr/payslips/:id/complaints` | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | mọi người dùng đăng nhập |
| GET | `/api/hr/payslips/:id/lines` | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | mọi người dùng đăng nhập |
| GET | `/api/hr/payslips/:id/pdf` | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | mọi người dùng đăng nhập |
| POST | `/api/hr/payslips/:id/pdf` | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | mọi người dùng đăng nhập |
| GET | `/api/hr/payslips/:id/print` | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | mọi người dùng đăng nhập |
| GET | `/api/hr/payslips/:id/protected` | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | mọi người dùng đăng nhập |
| POST | `/api/hr/payslips/:id/protected` | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | mọi người dùng đăng nhập |
| GET | `/api/hr/payslips/mine` | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | mọi người dùng đăng nhập |
| GET | `/api/hr/portal` | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | mọi người dùng đăng nhập |
| POST | `/api/hr/portal/profile` | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | mọi người dùng đăng nhập |
| GET | `/api/hr/positions` | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | mọi người dùng đăng nhập |
| POST | `/api/hr/positions` |  |  | [x] |  |  |  |  |  |  |  | [x] |  |  |  |
| PUT | `/api/hr/positions/:id` |  |  | [x] |  |  |  |  |  |  |  | [x] |  |  |  |
| GET | `/api/hr/profile-changes` | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | mọi người dùng đăng nhập |
| POST | `/api/hr/profile-changes/:id/decide` |  |  | [x] |  |  |  |  |  |  |  | [x] |  |  |  |
| GET | `/api/hr/qr/current` |  |  | [x] |  |  |  | [x] |  |  |  | [x] |  |  |  |
| GET | `/api/hr/recruit/report` |  |  | [x] |  |  |  |  |  |  |  | [x] |  |  |  |
| GET | `/api/hr/reports` |  |  | [x] |  |  |  |  |  |  | [x] | [x] |  |  |  |
| GET | `/api/hr/reports/:type` |  |  | [x] |  |  |  |  |  |  | [x] | [x] |  |  |  |
| GET | `/api/hr/requisitions` |  |  | [x] |  |  |  |  |  |  |  | [x] |  |  |  |
| POST | `/api/hr/requisitions` |  |  | [x] |  |  |  |  |  |  |  | [x] |  |  |  |
| PUT | `/api/hr/requisitions/:id` |  |  | [x] |  |  |  |  |  |  |  | [x] |  |  |  |
| GET | `/api/hr/shift-defs` |  |  | [x] | [x] | [x] | [x] | [x] |  |  | [x] | [x] | [x] |  |  |
| POST | `/api/hr/shift-defs` |  |  | [x] |  |  |  |  |  |  |  | [x] |  |  |  |
| PUT | `/api/hr/shift-defs/:id` |  |  | [x] |  |  |  |  |  |  |  | [x] |  |  |  |
| GET | `/api/hr/shift-swaps` | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | mọi người dùng đăng nhập |
| POST | `/api/hr/shift-swaps` | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | mọi người dùng đăng nhập |
| POST | `/api/hr/shift-swaps/:id/decide` |  |  | [x] |  |  |  |  |  |  |  | [x] |  |  |  |
| GET | `/api/hr/shifts` |  |  | [x] | [x] | [x] | [x] | [x] |  |  | [x] | [x] | [x] |  |  |
| POST | `/api/hr/shifts` |  |  | [x] |  |  |  |  |  |  |  | [x] |  |  |  |
| DELETE | `/api/hr/shifts/:id` |  |  | [x] |  |  |  |  |  |  |  | [x] |  |  |  |
| PUT | `/api/hr/shifts/:id` |  |  | [x] |  |  |  |  |  |  |  | [x] |  |  |  |
| POST | `/api/hr/shifts/bulk` |  |  | [x] |  |  |  |  |  |  |  | [x] |  |  |  |
| GET | `/api/hr/shifts/conflicts` |  |  | [x] |  |  |  |  |  |  |  | [x] |  |  |  |
| POST | `/api/hr/shifts/copy` |  |  | [x] |  |  |  |  |  |  |  | [x] |  |  |  |
| POST | `/api/hr/shifts/publish` |  |  | [x] |  |  |  |  |  |  |  | [x] |  |  |  |
| GET | `/api/hr/ship-rates` |  |  | [x] |  |  |  |  |  |  | [x] | [x] |  |  | quyền hạn `hr.salary.view` |
| POST | `/api/hr/ship-rates` |  |  | [x] |  |  |  |  |  |  | [x] | [x] |  |  | quyền hạn `hr.salary.view` |
| GET | `/api/hr/shipper/orders` | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | mọi người dùng đăng nhập |
| GET | `/api/hr/staff-status/:user_id` |  |  | [x] |  |  |  |  |  |  | [x] | [x] |  |  |  |
| GET | `/api/hr/tax/annual` |  |  | [x] |  |  |  |  |  |  | [x] | [x] |  |  | quyền hạn `hr.salary.view` |
| GET | `/api/hr/tax/authorizations` |  |  | [x] |  |  |  |  |  |  | [x] | [x] |  |  | quyền hạn `hr.salary.view` |
| PUT | `/api/hr/tax/authorizations` |  |  | [x] |  |  |  |  |  |  | [x] | [x] |  |  | quyền hạn `hr.salary.view` |
| GET | `/api/hr/tax/certificate` | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | mọi người dùng đăng nhập |
| GET | `/api/hr/timesheet` | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | mọi người dùng đăng nhập |
| GET | `/api/hr/timesheet/:employee_id` | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | mọi người dùng đăng nhập |
| POST | `/api/hr/timesheet/:month/lock` |  |  | [x] |  |  |  |  |  |  |  | [x] |  |  |  |
| POST | `/api/hr/timesheet/:month/unlock` |  |  | [x] |  |  |  |  |  |  |  | [x] |  |  |  |
| GET | `/api/hr/training/overdue` |  |  | [x] |  |  |  |  |  |  |  | [x] |  |  |  |
| POST | `/api/hr/training/remind` |  |  | [x] |  |  |  |  |  |  |  | [x] |  |  |  |
| GET | `/api/hr/trusted-devices` | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | mọi người dùng đăng nhập |
| POST | `/api/hr/trusted-devices` | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | mọi người dùng đăng nhập |
| POST | `/api/hr/trusted-devices/:id/decide` |  |  | [x] |  |  |  |  |  |  |  | [x] |  |  |  |

### /api/i18n/

| Method | Đường dẫn | owner | admin | manager | doctor | nurse | technician | receptionist | pharmacist | cashier | accountant | hr | shipper | partner | Ghi chú |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| GET | `/api/i18n/:lang` | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | mọi người dùng đăng nhập |
| GET | `/api/i18n/fold` | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | mọi người dùng đăng nhập |

### /api/imaging/

| Method | Đường dẫn | owner | admin | manager | doctor | nurse | technician | receptionist | pharmacist | cashier | accountant | hr | shipper | partner | Ghi chú |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| GET | `/api/imaging/candidates` |  |  | [x] | [x] | [x] | [x] | [x] |  |  |  |  |  |  |  |
| GET | `/api/imaging/config` |  |  | [x] | [x] | [x] | [x] | [x] |  |  | [x] |  |  |  |  |
| GET | `/api/imaging/files/:id/download` |  |  | [x] | [x] | [x] | [x] | [x] |  |  |  |  |  |  |  |
| GET | `/api/imaging/orders` |  |  | [x] | [x] | [x] | [x] | [x] |  |  |  |  |  |  |  |
| POST | `/api/imaging/orders` |  |  | [x] | [x] | [x] | [x] | [x] |  |  |  |  |  |  |  |
| GET | `/api/imaging/orders/:id` |  |  | [x] | [x] | [x] | [x] | [x] |  |  |  |  |  |  |  |
| POST | `/api/imaging/orders/:id/accept` |  |  |  | [x] |  | [x] |  |  |  |  |  |  |  |  |
| POST | `/api/imaging/orders/:id/cancel` |  |  | [x] | [x] | [x] | [x] | [x] |  |  |  |  |  |  |  |
| POST | `/api/imaging/orders/:id/return` |  |  |  | [x] |  | [x] |  |  |  |  |  |  |  |  |
| GET | `/api/imaging/orders/:id/series` |  |  | [x] | [x] | [x] | [x] | [x] |  |  |  |  |  |  |  |
| GET | `/api/imaging/orders/:id/slip` |  |  | [x] | [x] | [x] | [x] | [x] |  |  |  |  |  |  |  |
| GET | `/api/imaging/partners` |  |  | [x] | [x] | [x] | [x] | [x] |  |  | [x] |  |  |  |  |
| POST | `/api/imaging/ptl/files/:id/complete` |  |  |  |  |  |  |  |  |  |  |  |  | [x] |  |
| POST | `/api/imaging/ptl/files/:id/delete` |  |  |  |  |  |  |  |  |  |  |  |  | [x] |  |
| GET | `/api/imaging/ptl/files/:id/download` |  |  |  |  |  |  |  |  |  |  |  |  | [x] |  |
| PUT | `/api/imaging/ptl/files/:id/parts/:n` |  |  |  |  |  |  |  |  |  |  |  |  | [x] |  |
| GET | `/api/imaging/ptl/lookup` |  |  |  |  |  |  |  |  |  |  |  |  | [x] |  |
| GET | `/api/imaging/ptl/my-scope` |  |  |  |  |  |  |  |  |  |  |  |  | [x] |  |
| GET | `/api/imaging/ptl/orders` |  |  |  |  |  |  |  |  |  |  |  |  | [x] |  |
| GET | `/api/imaging/ptl/orders/:id` |  |  |  |  |  |  |  |  |  |  |  |  | [x] |  |
| POST | `/api/imaging/ptl/orders/:id/files` |  |  |  |  |  |  |  |  |  |  |  |  | [x] |  |
| POST | `/api/imaging/ptl/orders/:id/report` |  |  |  |  |  |  |  |  |  |  |  |  | [x] |  |
| GET | `/api/imaging/ptl/orders/:id/series` |  |  |  |  |  |  |  |  |  |  |  |  | [x] |  |
| POST | `/api/imaging/ptl/orders/:id/sign` |  |  |  |  |  |  |  |  |  |  |  |  | [x] |  |
| POST | `/api/imaging/ptl/orders/:id/status` |  |  |  |  |  |  |  |  |  |  |  |  | [x] |  |
| POST | `/api/imaging/ptl/orders/:id/submit` |  |  |  |  |  |  |  |  |  |  |  |  | [x] |  |
| GET | `/api/imaging/ptl/stats` |  |  |  |  |  |  |  |  |  |  |  |  | [x] |  |
| GET | `/api/imaging/ptl/templates` |  |  |  |  |  |  |  |  |  |  |  |  | [x] |  |
| GET | `/api/imaging/ptl/worklist` |  |  |  |  |  |  |  |  |  |  |  |  | [x] |  |
| GET | `/api/imaging/reader-scopes` |  | [x] |  |  |  |  |  |  |  |  |  |  |  |  |
| PUT | `/api/imaging/reader-scopes/:id` |  | [x] |  |  |  |  |  |  |  |  |  |  |  |  |
| GET | `/api/imaging/reconcile` |  |  | [x] |  |  |  |  |  |  | [x] |  |  |  |  |

### /api/legal/

| Method | Đường dẫn | owner | admin | manager | doctor | nurse | technician | receptionist | pharmacist | cashier | accountant | hr | shipper | partner | Ghi chú |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| GET | `/api/legal` | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | mọi người dùng đăng nhập |

### /api/m/

| Method | Đường dẫn | owner | admin | manager | doctor | nurse | technician | receptionist | pharmacist | cashier | accountant | hr | shipper | partner | Ghi chú |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| GET | `/api/m/dd/queue` |  |  |  |  | [x] |  |  |  |  |  |  |  |  |  |
| GET | `/api/m/dd/tasks` |  |  |  |  | [x] |  |  |  |  |  |  |  |  |  |
| GET | `/api/m/dd/tasks/:id` |  |  |  |  | [x] |  |  |  |  |  |  |  |  |  |
| GET | `/api/m/dd/visits/:id` |  |  |  |  | [x] |  |  |  |  |  |  |  |  |  |
| POST | `/api/m/ds/barcodes` |  |  | [x] |  |  |  |  | [x] |  |  |  |  |  |  |
| GET | `/api/m/ds/barcodes/:code` |  |  | [x] |  |  |  |  | [x] |  |  |  |  |  |  |
| POST | `/api/m/ds/barcodes/:id/delete` |  |  | [x] |  |  |  |  |  |  |  |  |  |  |  |
| GET | `/api/m/ds/drugs/:id` |  |  | [x] |  |  |  |  | [x] |  |  |  |  |  |  |
| GET | `/api/m/ds/ident` |  |  | [x] |  |  |  |  | [x] |  |  |  |  |  |  |
| GET | `/api/m/ds/queue` |  |  | [x] |  |  |  |  | [x] |  |  |  |  |  |  |
| GET | `/api/m/ds/rx/:id` |  |  | [x] |  |  |  |  | [x] |  |  |  |  |  |  |
| GET | `/api/m/ds/scan-checks` |  |  | [x] |  |  |  |  | [x] |  |  |  |  |  |  |
| POST | `/api/m/ds/scan-checks` |  |  |  |  |  |  |  | [x] |  |  |  |  |  |  |
| GET | `/api/m/ql/alerts` | [x] | [x] | [x] |  |  |  |  |  |  |  |  |  |  |  |
| GET | `/api/m/ql/approvals` | [x] | [x] | [x] |  |  |  |  |  |  |  |  |  |  |  |
| GET | `/api/m/ql/approvals/count` | [x] | [x] | [x] |  |  |  |  |  |  |  |  |  |  |  |
| GET | `/api/m/ql/today` | [x] | [x] | [x] |  |  |  |  |  |  |  |  |  |  |  |

### /api/me/

| Method | Đường dẫn | owner | admin | manager | doctor | nurse | technician | receptionist | pharmacist | cashier | accountant | hr | shipper | partner | Ghi chú |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| GET | `/api/me` | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | mọi người dùng đăng nhập |

### /api/open/

| Method | Đường dẫn | owner | admin | manager | doctor | nurse | technician | receptionist | pharmacist | cashier | accountant | hr | shipper | partner | Ghi chú |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| GET | `/api/open/v1/appointments` | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | công khai (không cần đăng nhập) |
| GET | `/api/open/v1/invoices` | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | công khai (không cần đăng nhập) |
| GET | `/api/open/v1/openapi.json` | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | công khai (không cần đăng nhập) |
| GET | `/api/open/v1/patients/lookup` | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | công khai (không cần đăng nhập) |
| GET | `/api/open/v1/results` | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | công khai (không cần đăng nhập) |

### /api/pa-link/

| Method | Đường dẫn | owner | admin | manager | doctor | nurse | technician | receptionist | pharmacist | cashier | accountant | hr | shipper | partner | Ghi chú |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| GET | `/api/pa-link/overview` |  |  | [x] |  |  |  | [x] |  |  |  |  |  |  |  |
| GET | `/api/pa-link/patients/:id` |  |  | [x] |  |  |  | [x] |  | [x] |  |  |  |  |  |
| POST | `/api/pa-link/patients/:id/claim-slip` |  |  | [x] |  |  |  | [x] |  | [x] |  |  |  |  |  |
| POST | `/api/pa-link/patients/:id/request` |  |  | [x] |  |  |  | [x] |  |  |  |  |  |  |  |
| POST | `/api/pa-link/patients/:id/unlink` |  |  | [x] |  |  |  |  |  |  |  |  |  |  |  |
| GET | `/api/pa-link/requests` |  |  | [x] |  |  |  | [x] |  |  |  |  |  |  |  |
| POST | `/api/pa-link/requests/:id/cancel` |  |  | [x] |  |  |  | [x] |  |  |  |  |  |  |  |

### /api/pa-records/

| Method | Đường dẫn | owner | admin | manager | doctor | nurse | technician | receptionist | pharmacist | cashier | accountant | hr | shipper | partner | Ghi chú |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| GET | `/api/pa-records/results` |  |  | [x] | [x] |  | [x] |  |  |  |  |  |  |  |  |
| POST | `/api/pa-records/results/:kind/:id/hold` |  |  | [x] | [x] |  | [x] |  |  |  |  |  |  |  |  |
| POST | `/api/pa-records/results/:kind/:id/publish` |  |  | [x] | [x] |  | [x] |  |  |  |  |  |  |  |  |
| POST | `/api/pa-records/results/:kind/:id/release` |  |  |  | [x] |  |  |  |  |  |  |  |  |  |  |
| GET | `/api/pa-records/settings` |  | [x] | [x] |  |  |  |  |  |  |  |  |  |  |  |
| PUT | `/api/pa-records/settings` |  | [x] | [x] |  |  |  |  |  |  |  |  |  |  |  |

### /api/pa-share/

| Method | Đường dẫn | owner | admin | manager | doctor | nurse | technician | receptionist | pharmacist | cashier | accountant | hr | shipper | partner | Ghi chú |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| GET | `/api/pa-share/patients/:id/external-meds` |  |  |  | [x] | [x] |  |  |  |  |  |  |  |  |  |
| POST | `/api/pa-share/patients/:id/external-meds/:medId/stop` |  |  |  | [x] |  |  |  |  |  |  |  |  |  |  |
| GET | `/api/pa-share/requests/:id` |  |  |  | [x] | [x] |  |  |  |  |  |  |  |  |  |
| GET | `/api/pa-share/requests/:id/record` |  |  |  | [x] | [x] |  |  |  |  |  |  |  |  |  |
| POST | `/api/pa-share/visits/:visitId/emergency` |  |  |  | [x] | [x] |  |  |  |  |  |  |  |  | quyền hạn `clinical.break_glass` |
| GET | `/api/pa-share/visits/:visitId/external` |  |  |  | [x] | [x] |  |  |  |  |  |  |  |  |  |
| POST | `/api/pa-share/visits/:visitId/import` |  |  |  | [x] |  |  |  |  |  |  |  |  |  |  |
| POST | `/api/pa-share/visits/:visitId/request` |  |  |  | [x] | [x] |  |  |  |  |  |  |  |  |  |

### /api/permissions/

| Method | Đường dẫn | owner | admin | manager | doctor | nurse | technician | receptionist | pharmacist | cashier | accountant | hr | shipper | partner | Ghi chú |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| GET | `/api/permissions` |  | [x] | [x] |  |  |  |  |  |  |  |  |  |  |  |

### /api/ph/

| Method | Đường dẫn | owner | admin | manager | doctor | nurse | technician | receptionist | pharmacist | cashier | accountant | hr | shipper | partner | Ghi chú |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| POST | `/api/ph/adjustments` |  |  | [x] |  |  |  |  | [x] |  |  |  |  |  |  |
| GET | `/api/ph/adjustments/requests` |  |  | [x] |  |  |  |  | [x] |  |  |  |  |  |  |
| POST | `/api/ph/adjustments/requests/:id/approve` |  |  | [x] |  |  |  |  |  |  |  |  |  |  |  |
| POST | `/api/ph/adjustments/requests/:id/reject` |  |  | [x] |  |  |  |  |  |  |  |  |  |  |  |
| GET | `/api/ph/alerts` |  |  | [x] |  |  |  |  | [x] |  | [x] |  |  |  |  |
| POST | `/api/ph/alerts/notify` |  |  | [x] |  |  |  |  | [x] |  |  |  |  |  |  |
| GET | `/api/ph/audit` |  | [x] | [x] |  |  |  |  |  |  |  |  |  |  | quyền hạn `pharmacy.audit` |
| GET | `/api/ph/availability` |  |  | [x] | [x] |  |  |  | [x] |  |  |  |  |  |  |
| GET | `/api/ph/b2b/aging` |  |  | [x] |  |  |  |  |  |  | [x] |  |  |  |  |
| GET | `/api/ph/b2b/config` |  |  | [x] |  |  |  |  | [x] |  | [x] |  |  |  |  |
| PUT | `/api/ph/b2b/config` |  |  | [x] |  |  |  |  |  |  |  |  |  |  |  |
| GET | `/api/ph/b2b/orders` |  |  | [x] |  |  |  |  | [x] |  | [x] |  |  |  |  |
| GET | `/api/ph/b2b/orders/:id` |  |  | [x] |  |  |  |  | [x] |  | [x] |  |  |  |  |
| POST | `/api/ph/b2b/orders/:id/approve` |  |  | [x] |  |  |  |  |  |  |  |  |  |  | quyền hạn `pharmacy.b2b_approve` |
| POST | `/api/ph/b2b/orders/:id/cancel` |  |  | [x] |  |  |  |  | [x] |  |  |  |  |  |  |
| GET | `/api/ph/b2b/orders/:id/delivery-note` |  |  | [x] |  |  |  |  | [x] |  | [x] |  |  |  |  |
| POST | `/api/ph/b2b/orders/:id/invoice` |  |  | [x] |  |  |  |  | [x] |  | [x] |  |  |  |  |
| POST | `/api/ph/b2b/orders/:id/pack` |  |  |  |  |  |  |  | [x] |  |  |  |  |  |  |
| POST | `/api/ph/b2b/orders/:id/reject` |  |  | [x] |  |  |  |  |  |  |  |  |  |  | quyền hạn `pharmacy.b2b_approve` |
| GET | `/api/ph/b2b/partners/:id/debt` |  |  | [x] |  |  |  |  |  |  | [x] |  |  |  |  |
| POST | `/api/ph/b2b/payments` |  |  | [x] |  |  |  |  |  |  | [x] |  |  |  |  |
| GET | `/api/ph/b2b/pending-invoices` |  |  | [x] |  |  |  |  | [x] |  | [x] |  |  |  |  |
| GET | `/api/ph/b2b/price-groups` |  |  | [x] |  |  |  |  | [x] |  | [x] |  |  |  |  |
| POST | `/api/ph/b2b/price-groups` |  |  | [x] |  |  |  |  |  |  |  |  |  |  |  |
| PUT | `/api/ph/b2b/price-groups/:id` |  |  | [x] |  |  |  |  |  |  |  |  |  |  |  |
| GET | `/api/ph/b2b/volume-discounts` |  |  | [x] |  |  |  |  | [x] |  | [x] |  |  |  |  |
| PUT | `/api/ph/b2b/volume-discounts` |  |  | [x] |  |  |  |  |  |  |  |  |  |  |  |
| POST | `/api/ph/batches/:id/lock` |  |  | [x] |  |  |  |  | [x] |  |  |  |  |  |  |
| POST | `/api/ph/batches/:id/unlock` |  |  | [x] |  |  |  |  |  |  |  |  |  |  |  |
| GET | `/api/ph/branches` |  |  | [x] |  |  |  |  | [x] |  | [x] |  |  |  |  |
| GET | `/api/ph/commission/adjustments` |  |  | [x] |  |  |  |  |  |  | [x] |  |  |  | quyền hạn `pharmacy.commission` |
| POST | `/api/ph/commission/adjustments` |  |  | [x] |  |  |  |  |  |  | [x] |  |  |  | quyền hạn `pharmacy.commission` |
| GET | `/api/ph/commission/balances` |  |  | [x] |  |  |  |  |  |  | [x] |  |  |  | quyền hạn `pharmacy.commission` |
| GET | `/api/ph/commission/rules` |  |  | [x] |  |  |  |  |  |  | [x] |  |  |  | quyền hạn `pharmacy.commission` |
| POST | `/api/ph/commission/rules` |  |  | [x] |  |  |  |  |  |  | [x] |  |  |  | quyền hạn `pharmacy.commission` |
| POST | `/api/ph/commission/rules/:id/deactivate` |  |  | [x] |  |  |  |  |  |  | [x] |  |  |  | quyền hạn `pharmacy.commission` |
| GET | `/api/ph/commission/statements` |  |  | [x] |  |  |  |  |  |  | [x] |  |  |  | quyền hạn `pharmacy.commission` |
| POST | `/api/ph/commission/statements` |  |  | [x] |  |  |  |  |  |  | [x] |  |  |  | quyền hạn `pharmacy.commission` |
| GET | `/api/ph/commission/statements/:id` |  |  | [x] |  |  |  |  |  |  | [x] |  |  |  | quyền hạn `pharmacy.commission` |
| POST | `/api/ph/commission/statements/:id/confirm` |  |  | [x] |  |  |  |  |  |  | [x] |  |  |  | quyền hạn `pharmacy.commission` |
| POST | `/api/ph/commission/statements/:id/discard` |  |  | [x] |  |  |  |  |  |  | [x] |  |  |  | quyền hạn `pharmacy.commission` |
| GET | `/api/ph/commission/statements/:id/export` |  |  | [x] |  |  |  |  |  |  | [x] |  |  |  | quyền hạn `pharmacy.commission` |
| POST | `/api/ph/commission/statements/:id/partner-ack` |  |  | [x] |  |  |  |  |  |  | [x] |  |  |  | quyền hạn `pharmacy.commission` |
| POST | `/api/ph/commission/statements/:id/pay` |  |  | [x] |  |  |  |  |  |  | [x] |  |  |  | quyền hạn `pharmacy.commission` |
| GET | `/api/ph/config` |  |  | [x] |  |  |  |  | [x] |  | [x] |  |  |  |  |
| PUT | `/api/ph/config` |  |  | [x] |  |  |  |  |  |  |  |  |  |  |  |
| GET | `/api/ph/contracts` |  |  | [x] |  |  |  | [x] |  |  | [x] |  |  |  |  |
| POST | `/api/ph/contracts` |  |  | [x] |  |  |  |  |  |  | [x] |  |  |  |  |
| PUT | `/api/ph/contracts/:id` |  |  | [x] |  |  |  |  |  |  | [x] |  |  |  |  |
| POST | `/api/ph/contracts/:id/terminate` |  |  | [x] |  |  |  |  |  |  | [x] |  |  |  |  |
| GET | `/api/ph/contracts/:id/versions` |  |  | [x] |  |  |  | [x] |  |  | [x] |  |  |  |  |
| GET | `/api/ph/contracts/effective` |  |  | [x] |  |  |  | [x] |  |  | [x] |  |  |  |  |
| GET | `/api/ph/contracts/expiring` |  |  | [x] |  |  |  | [x] |  |  | [x] |  |  |  |  |
| POST | `/api/ph/controlled/daily-check` |  |  | [x] |  |  |  |  | [x] |  |  |  |  |  | quyền hạn `pharmacy.controlled` |
| GET | `/api/ph/controlled/ledger` |  |  | [x] |  |  |  |  | [x] |  |  |  |  |  | quyền hạn `pharmacy.controlled` |
| GET | `/api/ph/controlled/report` |  |  | [x] |  |  |  |  | [x] |  |  |  |  |  | quyền hạn `pharmacy.controlled` |
| GET | `/api/ph/delivery-returns` |  |  | [x] |  |  |  |  | [x] |  |  |  |  |  |  |
| POST | `/api/ph/delivery-returns/:id/receive` |  |  |  |  |  |  |  | [x] |  |  |  |  |  |  |
| POST | `/api/ph/delivery-returns/items/:id/destroy` |  |  | [x] |  |  |  |  |  |  |  |  |  |  |  |
| GET | `/api/ph/delivery-returns/pending` |  |  | [x] |  |  |  |  | [x] |  |  |  |  |  |  |
| GET | `/api/ph/destructions` |  |  | [x] |  |  |  |  | [x] |  | [x] |  |  |  |  |
| POST | `/api/ph/destructions` |  |  | [x] |  |  |  |  | [x] |  |  |  |  |  |  |
| POST | `/api/ph/destructions/:id/approve` |  |  | [x] |  |  |  |  |  |  |  |  |  |  |  |
| POST | `/api/ph/dispense` |  |  |  |  |  |  |  | [x] |  |  |  |  |  |  |
| GET | `/api/ph/dispense/queue` |  |  | [x] |  |  |  |  | [x] |  |  |  |  |  |  |
| GET | `/api/ph/dispenses` |  |  | [x] |  |  |  |  | [x] |  | [x] |  |  |  |  |
| GET | `/api/ph/drugs` |  |  | [x] | [x] |  |  |  | [x] |  |  |  |  |  |  |
| POST | `/api/ph/drugs` |  |  | [x] |  |  |  |  | [x] |  |  |  |  |  |  |
| DELETE | `/api/ph/drugs/:id` |  |  | [x] |  |  |  |  | [x] |  |  |  |  |  |  |
| PUT | `/api/ph/drugs/:id` |  |  | [x] |  |  |  |  | [x] |  |  |  |  |  |  |
| POST | `/api/ph/drugs/:id/price` |  |  | [x] |  |  |  |  | [x] |  |  |  |  |  |  |
| GET | `/api/ph/drugs/:id/price-history` |  |  | [x] |  |  |  |  | [x] |  |  |  |  |  |  |
| GET | `/api/ph/drugs/:id/units` |  |  | [x] |  |  |  |  | [x] |  |  |  |  |  |  |
| PUT | `/api/ph/drugs/:id/units` |  |  | [x] |  |  |  |  | [x] |  |  |  |  |  |  |
| POST | `/api/ph/drugs/import` |  |  | [x] |  |  |  |  | [x] |  |  |  |  |  |  |
| GET | `/api/ph/drugs/import-template` |  |  | [x] |  |  |  |  | [x] |  |  |  |  |  |  |
| POST | `/api/ph/drugs/seed` |  |  | [x] |  |  |  |  | [x] |  |  |  |  |  |  |
| POST | `/api/ph/insurance/calc` |  |  | [x] |  |  |  | [x] |  | [x] | [x] |  |  |  |  |
| GET | `/api/ph/insurance/claims` |  |  | [x] |  |  |  |  |  |  | [x] |  |  |  |  |
| POST | `/api/ph/insurance/claims` |  |  | [x] |  |  |  |  |  |  | [x] |  |  |  |  |
| GET | `/api/ph/insurance/claims/:id` |  |  | [x] |  |  |  |  |  |  | [x] |  |  |  |  |
| POST | `/api/ph/insurance/claims/:id/decide` |  |  | [x] |  |  |  |  |  |  | [x] |  |  |  |  |
| GET | `/api/ph/insurance/claims/:id/export` |  |  | [x] |  |  |  |  |  |  | [x] |  |  |  |  |
| POST | `/api/ph/insurance/claims/:id/pay` |  |  | [x] |  |  |  |  |  |  | [x] |  |  |  |  |
| GET | `/api/ph/insurance/claims/:id/pdf` |  |  | [x] |  |  |  |  |  |  | [x] |  |  |  |  |
| POST | `/api/ph/insurance/claims/:id/resubmit` |  |  | [x] |  |  |  |  |  |  | [x] |  |  |  |  |
| POST | `/api/ph/insurance/claims/:id/send` |  |  | [x] |  |  |  |  |  |  | [x] |  |  |  |  |
| GET | `/api/ph/insurance/lines` |  |  | [x] |  |  |  |  |  |  | [x] |  |  |  |  |
| POST | `/api/ph/insurance/lines` |  |  | [x] |  |  |  | [x] |  | [x] | [x] |  |  |  |  |
| POST | `/api/ph/insurance/lines/:id/void` |  |  | [x] |  |  |  |  |  |  | [x] |  |  |  |  |
| GET | `/api/ph/insurance/plans` |  |  | [x] |  |  |  | [x] |  | [x] | [x] |  |  |  |  |
| POST | `/api/ph/insurance/plans` |  |  | [x] |  |  |  |  |  |  | [x] |  |  |  |  |
| PUT | `/api/ph/insurance/plans/:id` |  |  | [x] |  |  |  |  |  |  | [x] |  |  |  |  |
| GET | `/api/ph/insurance/policies` |  |  | [x] |  |  |  | [x] |  | [x] | [x] |  |  |  |  |
| POST | `/api/ph/insurance/policies` |  |  | [x] |  |  |  | [x] |  | [x] | [x] |  |  |  |  |
| GET | `/api/ph/insurance/receivable` |  |  | [x] |  |  |  |  |  |  | [x] |  |  |  |  |
| GET | `/api/ph/lab/orders` |  |  | [x] | [x] | [x] | [x] |  |  |  |  |  |  |  |  |
| POST | `/api/ph/lab/orders` |  |  | [x] | [x] | [x] | [x] |  |  |  |  |  |  |  |  |
| GET | `/api/ph/lab/orders/:id` |  |  | [x] | [x] | [x] | [x] |  |  |  |  |  |  |  |  |
| POST | `/api/ph/lab/orders/:id/cancel` |  |  | [x] | [x] | [x] | [x] |  |  |  |  |  |  |  |  |
| GET | `/api/ph/lab/orders/:id/file` |  |  | [x] | [x] | [x] | [x] |  |  |  |  |  |  |  |  |
| POST | `/api/ph/lab/orders/:id/result` |  |  | [x] | [x] |  | [x] |  |  |  |  |  |  |  |  |
| POST | `/api/ph/lab/orders/:id/send` |  |  | [x] | [x] | [x] | [x] |  |  |  |  |  |  |  |  |
| GET | `/api/ph/lab/overdue` |  |  | [x] | [x] | [x] | [x] |  |  |  |  |  |  |  |  |
| GET | `/api/ph/lab/reconcile` |  |  | [x] |  |  |  |  |  |  | [x] |  |  |  |  |
| GET | `/api/ph/lab/tests` |  |  | [x] | [x] | [x] | [x] |  |  |  | [x] |  |  |  |  |
| POST | `/api/ph/lab/tests` |  |  | [x] |  |  |  |  |  |  | [x] |  |  |  |  |
| PUT | `/api/ph/lab/tests/:id` |  |  | [x] |  |  |  |  |  |  | [x] |  |  |  |  |
| GET | `/api/ph/ledger` |  |  | [x] |  |  |  |  | [x] |  | [x] |  |  |  |  |
| GET | `/api/ph/levels` |  |  | [x] |  |  |  |  | [x] |  | [x] |  |  |  |  |
| PUT | `/api/ph/levels` |  |  | [x] |  |  |  |  | [x] |  |  |  |  |  |  |
| GET | `/api/ph/norms` |  |  | [x] |  |  |  |  | [x] |  |  |  |  |  |  |
| PUT | `/api/ph/norms` |  |  | [x] |  |  |  |  | [x] |  |  |  |  |  |  |
| GET | `/api/ph/norms/consumed` |  |  | [x] |  |  |  |  | [x] |  |  |  |  |  |  |
| POST | `/api/ph/norms/sync` |  |  | [x] |  |  |  |  | [x] |  |  |  |  |  |  |
| GET | `/api/ph/notifications` |  |  | [x] |  |  |  |  | [x] |  |  |  |  |  |  |
| POST | `/api/ph/notifications/read` |  |  | [x] |  |  |  |  | [x] |  |  |  |  |  |  |
| GET | `/api/ph/partner-options` |  |  | [x] | [x] | [x] | [x] | [x] |  |  | [x] |  |  |  |  |
| GET | `/api/ph/partners` |  |  | [x] |  |  |  | [x] |  |  | [x] |  |  |  |  |
| POST | `/api/ph/partners` |  |  | [x] |  |  |  |  |  |  | [x] |  |  |  |  |
| GET | `/api/ph/partners/:id` |  |  | [x] |  |  |  | [x] |  |  | [x] |  |  |  |  |
| PUT | `/api/ph/partners/:id` |  |  | [x] |  |  |  |  |  |  | [x] |  |  |  |  |
| GET | `/api/ph/payables` |  |  | [x] |  |  |  |  |  |  | [x] |  |  |  |  |
| GET | `/api/ph/payables/:id/ledger` |  |  | [x] |  |  |  |  |  |  | [x] |  |  |  |  |
| GET | `/api/ph/payables/aging` |  |  | [x] |  |  |  |  |  |  | [x] |  |  |  |  |
| POST | `/api/ph/payments` |  |  | [x] |  |  |  |  |  |  | [x] |  |  |  |  |
| GET | `/api/ph/po` |  |  | [x] |  |  |  |  | [x] |  | [x] |  |  |  |  |
| POST | `/api/ph/po` |  |  | [x] |  |  |  |  | [x] |  |  |  |  |  |  |
| GET | `/api/ph/po/:id` |  |  | [x] |  |  |  |  | [x] |  | [x] |  |  |  |  |
| PUT | `/api/ph/po/:id` |  |  | [x] |  |  |  |  | [x] |  |  |  |  |  |  |
| POST | `/api/ph/po/:id/approve` |  |  | [x] |  |  |  |  |  |  |  |  |  |  | quyền hạn `pharmacy.po_approve` |
| POST | `/api/ph/po/:id/cancel` |  |  | [x] |  |  |  |  | [x] |  |  |  |  |  |  |
| GET | `/api/ph/po/:id/export` |  |  | [x] |  |  |  |  | [x] |  | [x] |  |  |  |  |
| POST | `/api/ph/po/:id/revise` |  |  | [x] |  |  |  |  | [x] |  |  |  |  |  |  |
| POST | `/api/ph/po/:id/send` |  |  | [x] |  |  |  |  | [x] |  |  |  |  |  |  |
| POST | `/api/ph/po/:id/submit` |  |  | [x] |  |  |  |  | [x] |  |  |  |  |  |  |
| POST | `/api/ph/po/from-alerts` |  |  | [x] |  |  |  |  | [x] |  |  |  |  |  |  |
| GET | `/api/ph/portal/cart` |  |  |  |  |  |  |  |  |  |  |  |  | [x] |  |
| PUT | `/api/ph/portal/cart` |  |  |  |  |  |  |  |  |  |  |  |  | [x] |  |
| GET | `/api/ph/portal/catalog` |  |  |  |  |  |  |  |  |  |  |  |  | [x] |  |
| GET | `/api/ph/portal/debt` |  |  |  |  |  |  |  |  |  |  |  |  | [x] |  |
| GET | `/api/ph/portal/invoices` |  |  |  |  |  |  |  |  |  |  |  |  | [x] |  |
| GET | `/api/ph/portal/invoices/:code/file` |  |  |  |  |  |  |  |  |  |  |  |  | [x] |  |
| GET | `/api/ph/portal/orders` |  |  |  |  |  |  |  |  |  |  |  |  | [x] |  |
| POST | `/api/ph/portal/orders` |  |  |  |  |  |  |  |  |  |  |  |  | [x] |  |
| GET | `/api/ph/portal/orders/:id` |  |  |  |  |  |  |  |  |  |  |  |  | [x] |  |
| POST | `/api/ph/portal/orders/:id/cancel` |  |  |  |  |  |  |  |  |  |  |  |  | [x] |  |
| GET | `/api/ph/portal/orders/:id/delivery-note` |  |  |  |  |  |  |  |  |  |  |  |  | [x] |  |
| GET | `/api/ph/portal/overview` |  |  |  |  |  |  |  |  |  |  |  |  | [x] |  |
| GET | `/api/ph/receipts` |  |  | [x] |  |  |  |  | [x] |  | [x] |  |  |  |  |
| POST | `/api/ph/receipts` |  |  | [x] |  |  |  |  | [x] |  |  |  |  |  |  |
| GET | `/api/ph/receipts/:id` |  |  | [x] |  |  |  |  | [x] |  | [x] |  |  |  |  |
| GET | `/api/ph/referrals` |  |  | [x] | [x] |  |  | [x] |  |  | [x] |  |  |  |  |
| POST | `/api/ph/referrals` |  |  | [x] | [x] |  |  | [x] |  |  |  |  |  |  |  |
| GET | `/api/ph/referrals/:id` |  |  | [x] | [x] |  |  | [x] |  |  |  |  |  |  |  |
| POST | `/api/ph/referrals/:id/cancel` |  |  | [x] | [x] |  |  |  |  |  |  |  |  |  |  |
| POST | `/api/ph/referrals/:id/feedback` |  |  | [x] | [x] |  |  | [x] |  |  |  |  |  |  |  |
| GET | `/api/ph/referrals/:id/print` |  |  | [x] | [x] |  |  | [x] |  |  |  |  |  |  |  |
| GET | `/api/ph/referrals/stats` |  |  | [x] | [x] |  |  |  |  |  | [x] |  |  |  |  |
| GET | `/api/ph/reports/b2b` |  |  | [x] |  |  |  |  |  |  | [x] |  |  |  |  |
| GET | `/api/ph/reports/consolidated` |  |  | [x] |  |  |  |  |  |  | [x] |  |  |  |  |
| GET | `/api/ph/reports/destructions` |  |  | [x] |  |  |  |  | [x] |  | [x] |  |  |  |  |
| GET | `/api/ph/reports/inventory-value` |  |  | [x] |  |  |  |  | [x] |  | [x] |  |  |  |  |
| GET | `/api/ph/reports/movers` |  |  | [x] |  |  |  |  | [x] |  | [x] |  |  |  |  |
| GET | `/api/ph/reports/nxt` |  |  | [x] |  |  |  |  | [x] |  | [x] |  |  |  |  |
| GET | `/api/ph/reports/partners` |  |  | [x] |  |  |  |  |  |  | [x] |  |  |  |  |
| GET | `/api/ph/reports/retail` |  |  | [x] |  |  |  |  | [x] |  | [x] |  |  |  |  |
| GET | `/api/ph/returns` |  |  | [x] |  |  |  |  | [x] |  | [x] |  |  |  |  |
| POST | `/api/ph/returns` |  |  | [x] |  |  |  |  | [x] |  |  |  |  |  |  |
| POST | `/api/ph/returns/items/:id/destroy` |  |  | [x] |  |  |  |  |  |  |  |  |  |  |  |
| GET | `/api/ph/returns/pending-destroy` |  |  | [x] |  |  |  |  | [x] |  |  |  |  |  |  |
| POST | `/api/ph/rx-delivery/:id/pack` |  |  |  |  |  |  |  | [x] |  |  |  |  |  |  |
| GET | `/api/ph/rx-delivery/pending` |  |  | [x] |  |  |  |  | [x] |  |  |  |  |  |  |
| GET | `/api/ph/sales` |  |  | [x] |  |  |  |  | [x] |  | [x] |  |  |  |  |
| POST | `/api/ph/sales` |  |  | [x] |  |  |  |  | [x] |  |  |  |  |  |  |
| GET | `/api/ph/stock` |  |  | [x] |  |  |  |  | [x] |  | [x] |  |  |  |  |
| GET | `/api/ph/stock/export` |  |  | [x] |  |  |  |  | [x] |  | [x] |  |  |  |  |
| GET | `/api/ph/stocktakes` |  |  | [x] |  |  |  |  | [x] |  | [x] |  |  |  |  |
| POST | `/api/ph/stocktakes` |  |  | [x] |  |  |  |  | [x] |  |  |  |  |  |  |
| GET | `/api/ph/stocktakes/:id` |  |  | [x] |  |  |  |  | [x] |  | [x] |  |  |  |  |
| POST | `/api/ph/stocktakes/:id/approve` |  |  | [x] |  |  |  |  |  |  |  |  |  |  |  |
| PUT | `/api/ph/stocktakes/:id/count` |  |  | [x] |  |  |  |  | [x] |  |  |  |  |  |  |
| GET | `/api/ph/supplier-returns` |  |  | [x] |  |  |  |  | [x] |  | [x] |  |  |  |  |
| POST | `/api/ph/supplier-returns` |  |  | [x] |  |  |  |  | [x] |  |  |  |  |  |  |
| POST | `/api/ph/supplier-returns/:id/approve` |  |  | [x] |  |  |  |  |  |  |  |  |  |  |  |
| POST | `/api/ph/supplier-returns/:id/reject` |  |  | [x] |  |  |  |  |  |  |  |  |  |  |  |
| POST | `/api/ph/supplier-returns/:id/supplier-status` |  |  | [x] |  |  |  |  | [x] |  | [x] |  |  |  |  |
| GET | `/api/ph/suppliers` |  |  | [x] |  |  |  |  | [x] |  | [x] |  |  |  |  |
| POST | `/api/ph/suppliers` |  |  | [x] |  |  |  |  | [x] |  | [x] |  |  |  |  |
| PUT | `/api/ph/suppliers/:id` |  |  | [x] |  |  |  |  | [x] |  | [x] |  |  |  |  |
| GET | `/api/ph/suppliers/:id/performance` |  |  | [x] |  |  |  |  | [x] |  | [x] |  |  |  |  |
| GET | `/api/ph/suppliers/:id/prices` |  |  | [x] |  |  |  |  | [x] |  | [x] |  |  |  |  |
| POST | `/api/ph/suppliers/:id/prices` |  |  | [x] |  |  |  |  | [x] |  | [x] |  |  |  |  |
| GET | `/api/ph/suppliers/suggest` |  |  | [x] |  |  |  |  | [x] |  | [x] |  |  |  |  |
| GET | `/api/ph/trace` |  |  | [x] |  |  |  |  | [x] |  |  |  |  |  |  |
| GET | `/api/ph/transfers` |  |  | [x] |  |  |  |  | [x] |  | [x] |  |  |  |  |
| POST | `/api/ph/transfers` |  |  | [x] |  |  |  |  | [x] |  |  |  |  |  |  |
| POST | `/api/ph/transfers/:id/receive` |  |  | [x] |  |  |  |  | [x] |  |  |  |  |  |  |
| POST | `/api/ph/transfers/:id/resolve` |  |  | [x] |  |  |  |  |  |  |  |  |  |  |  |
| GET | `/api/ph/transfers/in-transit` |  |  | [x] |  |  |  |  | [x] |  | [x] |  |  |  |  |
| GET | `/api/ph/warehouses` |  |  | [x] |  |  |  |  | [x] |  | [x] |  |  |  |  |
| POST | `/api/ph/warehouses` |  |  | [x] |  |  |  |  |  |  |  |  |  |  |  |
| PUT | `/api/ph/warehouses/:id` |  |  | [x] |  |  |  |  |  |  |  |  |  |  |  |

### /api/public/

| Method | Đường dẫn | owner | admin | manager | doctor | nurse | technician | receptionist | pharmacist | cashier | accountant | hr | shipper | partner | Ghi chú |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| POST | `/api/public/booking/book` | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | công khai (không cần đăng nhập) |
| GET | `/api/public/booking/branches` | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | công khai (không cần đăng nhập) |
| POST | `/api/public/booking/cancel` | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | công khai (không cần đăng nhập) |
| GET | `/api/public/booking/consent` | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | công khai (không cần đăng nhập) |
| GET | `/api/public/booking/doctors` | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | công khai (không cần đăng nhập) |
| POST | `/api/public/booking/lookup` | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | công khai (không cần đăng nhập) |
| GET | `/api/public/booking/slots` | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | công khai (không cần đăng nhập) |
| GET | `/api/public/kiosk/config` | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | công khai (không cần đăng nhập) |
| POST | `/api/public/kiosk/identify` | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | công khai (không cần đăng nhập) |
| POST | `/api/public/kiosk/register` | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | công khai (không cần đăng nhập) |
| POST | `/api/public/kiosk/report` | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | công khai (không cần đăng nhập) |
| POST | `/api/public/kiosk/ticket` | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | công khai (không cần đăng nhập) |
| GET | `/api/public/reception/display` | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | công khai (không cần đăng nhập) |
| GET | `/api/public/site` | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | công khai (không cần đăng nhập) |
| GET | `/api/public/site/media/:id` | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | công khai (không cần đăng nhập) |
| GET | `/api/public/survey/:token` | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | công khai (không cần đăng nhập) |
| POST | `/api/public/survey/:token` | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | công khai (không cần đăng nhập) |
| GET | `/api/public/track/:token` | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | công khai (không cần đăng nhập) |

### /api/push/

| Method | Đường dẫn | owner | admin | manager | doctor | nurse | technician | receptionist | pharmacist | cashier | accountant | hr | shipper | partner | Ghi chú |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| POST | `/api/push/check` | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | mọi người dùng đăng nhập |
| GET | `/api/push/key` | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | mọi người dùng đăng nhập |
| POST | `/api/push/subscribe` | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | mọi người dùng đăng nhập |
| POST | `/api/push/test` | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | mọi người dùng đăng nhập |
| POST | `/api/push/unsubscribe` | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | mọi người dùng đăng nhập |

### /api/reception/

| Method | Đường dẫn | owner | admin | manager | doctor | nurse | technician | receptionist | pharmacist | cashier | accountant | hr | shipper | partner | Ghi chú |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| GET | `/api/reception/appointments` |  |  | [x] | [x] | [x] |  | [x] |  |  |  |  |  |  |  |
| POST | `/api/reception/appointments` |  |  | [x] |  | [x] |  | [x] |  |  |  |  |  |  |  |
| GET | `/api/reception/appointments/:id` |  |  | [x] | [x] | [x] |  | [x] |  |  |  |  |  |  |  |
| POST | `/api/reception/appointments/:id/cancel` |  |  | [x] |  | [x] |  | [x] |  |  |  |  |  |  |  |
| POST | `/api/reception/appointments/:id/checkin` |  |  | [x] |  | [x] |  | [x] |  |  |  |  |  |  |  |
| GET | `/api/reception/appointments/:id/qr` |  |  | [x] | [x] | [x] |  | [x] |  |  |  |  |  |  |  |
| PUT | `/api/reception/appointments/:id/reschedule` |  |  | [x] |  | [x] |  | [x] |  |  |  |  |  |  |  |
| POST | `/api/reception/appointments/:id/status` |  |  | [x] |  | [x] |  | [x] |  |  |  |  |  |  |  |
| POST | `/api/reception/callbacks` |  |  | [x] |  |  |  | [x] |  |  |  |  |  |  |  |
| POST | `/api/reception/cccd/parse` |  |  | [x] |  | [x] |  | [x] |  |  |  |  |  |  |  |
| POST | `/api/reception/checkin` |  |  | [x] |  | [x] |  | [x] |  |  |  |  |  |  |  |
| GET | `/api/reception/doctors` |  |  | [x] | [x] | [x] | [x] | [x] |  | [x] |  |  |  |  |  |
| GET | `/api/reception/equipment` |  |  | [x] | [x] | [x] |  | [x] |  |  |  |  |  |  |  |
| POST | `/api/reception/equipment` |  |  | [x] |  |  |  |  |  |  |  |  |  |  |  |
| PUT | `/api/reception/equipment/:id` |  |  | [x] |  |  |  |  |  |  |  |  |  |  |  |
| GET | `/api/reception/followups` |  |  | [x] | [x] | [x] |  | [x] |  |  |  |  |  |  |  |
| POST | `/api/reception/followups` |  |  | [x] | [x] | [x] |  | [x] |  |  |  |  |  |  |  |
| POST | `/api/reception/followups/:id/book` |  |  | [x] |  | [x] |  | [x] |  |  |  |  |  |  |  |
| POST | `/api/reception/followups/:id/cancel` |  |  | [x] | [x] | [x] |  | [x] |  |  |  |  |  |  |  |
| POST | `/api/reception/followups/series` |  |  | [x] | [x] |  |  |  |  |  |  |  |  |  |  |
| POST | `/api/reception/followups/sync` |  |  | [x] | [x] | [x] |  | [x] |  |  |  |  |  |  |  |
| GET | `/api/reception/integrations` |  |  | [x] |  |  |  |  |  |  |  |  |  |  |  |
| GET | `/api/reception/kiosk-alerts` |  |  | [x] |  |  |  |  |  |  |  |  |  |  |  |
| POST | `/api/reception/kiosk-alerts/:id/resolve` |  |  | [x] |  |  |  |  |  |  |  |  |  |  |  |
| GET | `/api/reception/kiosks` |  |  | [x] |  |  |  |  |  |  |  |  |  |  |  |
| POST | `/api/reception/kiosks` |  |  | [x] |  |  |  |  |  |  |  |  |  |  |  |
| PUT | `/api/reception/kiosks/:id` |  |  | [x] |  |  |  |  |  |  |  |  |  |  |  |
| POST | `/api/reception/kiosks/:id/rotate` |  |  | [x] |  |  |  |  |  |  |  |  |  |  |  |
| GET | `/api/reception/leaves` |  |  | [x] | [x] | [x] |  | [x] |  | [x] |  |  |  |  |  |
| POST | `/api/reception/leaves` |  |  | [x] |  |  |  |  |  |  |  |  |  |  |  |
| GET | `/api/reception/maintenance` |  |  | [x] | [x] | [x] |  | [x] |  |  |  |  |  |  |  |
| POST | `/api/reception/maintenance` |  |  | [x] |  |  |  |  |  |  |  |  |  |  |  |
| POST | `/api/reception/maintenance/:id/:action` |  |  | [x] |  |  |  |  |  |  |  |  |  |  |  |
| GET | `/api/reception/noshow-stats` |  |  | [x] |  |  |  |  |  |  |  |  |  |  |  |
| POST | `/api/reception/noshow/sweep` |  |  | [x] |  |  |  |  |  |  |  |  |  |  |  |
| GET | `/api/reception/notify-config` |  |  | [x] |  |  |  |  |  |  |  |  |  |  |  |
| PUT | `/api/reception/notify-config` |  |  | [x] |  |  |  |  |  |  |  |  |  |  |  |
| GET | `/api/reception/patient-export` |  |  | [x] |  |  |  |  |  |  |  |  |  |  | quyền hạn `reception.export_patients` |
| POST | `/api/reception/patient-import` |  |  | [x] |  |  |  |  |  |  |  |  |  |  | quyền hạn `reception.import_patients` |
| GET | `/api/reception/patient-import/template` |  |  | [x] |  |  |  |  |  |  |  |  |  |  | quyền hạn `reception.import_patients` |
| GET | `/api/reception/patients` |  |  | [x] | [x] | [x] |  | [x] |  | [x] |  |  |  |  |  |
| POST | `/api/reception/patients` |  |  | [x] |  | [x] |  | [x] |  |  |  |  |  |  |  |
| GET | `/api/reception/patients/:id` |  |  | [x] | [x] | [x] |  | [x] |  | [x] |  |  |  |  |  |
| PUT | `/api/reception/patients/:id` |  |  | [x] |  | [x] |  | [x] |  |  |  |  |  |  |  |
| POST | `/api/reception/patients/:id/consents` |  |  | [x] |  | [x] |  | [x] |  |  |  |  |  |  |  |
| POST | `/api/reception/patients/:id/insurance` |  |  | [x] |  | [x] |  | [x] |  |  |  |  |  |  |  |
| POST | `/api/reception/patients/:id/insurance/verify` |  |  | [x] |  | [x] |  | [x] |  |  |  |  |  |  |  |
| POST | `/api/reception/patients/:id/national-id` |  |  | [x] |  |  |  |  |  |  |  |  |  |  | quyền hạn `reception.view_national_id` |
| GET | `/api/reception/patients/:id/photo` |  |  | [x] |  | [x] |  | [x] |  |  |  |  |  |  |  |
| PUT | `/api/reception/patients/:id/photo` |  |  | [x] |  | [x] |  | [x] |  |  |  |  |  |  |  |
| GET | `/api/reception/patients/:id/qr` |  |  | [x] | [x] | [x] |  | [x] |  | [x] |  |  |  |  |  |
| GET | `/api/reception/patients/by-code/:code` |  |  | [x] | [x] | [x] |  | [x] |  | [x] |  |  |  |  |  |
| GET | `/api/reception/patients/duplicates` |  |  | [x] |  |  |  |  |  |  |  |  |  |  |  |
| POST | `/api/reception/patients/merge` |  |  | [x] |  |  |  |  |  |  |  |  |  |  | quyền hạn `reception.merge_patients` |
| POST | `/api/reception/patients/merge/approve` |  |  |  | [x] |  |  |  |  |  |  |  |  |  |  |
| GET | `/api/reception/patients/merges` |  |  | [x] |  |  |  |  |  |  |  |  |  |  |  |
| POST | `/api/reception/patients/merges/:id/undo` |  |  | [x] |  |  |  |  |  |  |  |  |  |  | quyền hạn `reception.merge_patients` |
| GET | `/api/reception/qr` |  |  | [x] | [x] | [x] | [x] | [x] |  | [x] |  |  |  |  |  |
| GET | `/api/reception/queue` |  |  | [x] | [x] | [x] | [x] | [x] |  |  |  |  |  |  |  |
| POST | `/api/reception/queue/:id/recall` |  |  | [x] | [x] | [x] | [x] | [x] |  |  |  |  |  |  |  |
| POST | `/api/reception/queue/:id/reorder` |  |  | [x] | [x] | [x] |  |  |  |  |  |  |  |  |  |
| POST | `/api/reception/queue/:id/restore` |  |  | [x] | [x] | [x] |  | [x] |  |  |  |  |  |  |  |
| POST | `/api/reception/queue/:id/state` |  |  | [x] | [x] | [x] |  | [x] |  |  |  |  |  |  |  |
| POST | `/api/reception/queue/:id/transfer` |  |  | [x] | [x] | [x] |  | [x] |  |  |  |  |  |  |  |
| POST | `/api/reception/queue/call-next` |  |  | [x] | [x] | [x] | [x] | [x] |  |  |  |  |  |  |  |
| GET | `/api/reception/queue/calls` |  |  | [x] | [x] | [x] | [x] | [x] |  |  |  |  |  |  |  |
| GET | `/api/reception/recall-list` |  |  | [x] |  |  |  | [x] |  |  |  |  |  |  |  |
| GET | `/api/reception/reminders` |  |  | [x] |  |  |  | [x] |  |  |  |  |  |  |  |
| POST | `/api/reception/reminders/:id/reply` |  |  | [x] |  | [x] |  | [x] |  |  |  |  |  |  |  |
| POST | `/api/reception/reminders/dispatch` |  |  | [x] |  |  |  |  |  |  |  |  |  |  |  |
| POST | `/api/reception/reminders/generate` |  |  | [x] |  |  |  | [x] |  |  |  |  |  |  |  |
| GET | `/api/reception/report` |  |  | [x] |  |  |  |  |  |  |  |  |  |  |  |
| GET | `/api/reception/rooms` |  |  | [x] | [x] | [x] | [x] | [x] |  | [x] |  |  |  |  |  |
| POST | `/api/reception/rooms` |  |  | [x] |  |  |  |  |  |  |  |  |  |  |  |
| POST | `/api/reception/scan` |  |  | [x] | [x] | [x] |  | [x] |  |  |  |  |  |  |  |
| GET | `/api/reception/schedules` |  |  | [x] | [x] | [x] |  | [x] |  | [x] |  |  |  |  |  |
| POST | `/api/reception/schedules` |  |  | [x] |  |  |  |  |  |  |  |  |  |  |  |
| DELETE | `/api/reception/schedules/:id` |  |  | [x] |  |  |  |  |  |  |  |  |  |  |  |
| GET | `/api/reception/service-requirements` |  |  | [x] | [x] | [x] |  | [x] |  |  |  |  |  |  |  |
| POST | `/api/reception/service-requirements` |  |  | [x] |  |  |  |  |  |  |  |  |  |  |  |
| DELETE | `/api/reception/service-requirements/:id/:type` |  |  | [x] |  |  |  |  |  |  |  |  |  |  |  |
| GET | `/api/reception/slots` |  |  | [x] | [x] | [x] |  | [x] |  | [x] |  |  |  |  |  |
| GET | `/api/reception/stats` |  |  | [x] |  |  |  | [x] |  |  |  |  |  |  |  |
| GET | `/api/reception/tv-layouts` |  |  | [x] |  |  |  |  |  |  |  |  |  |  |  |
| POST | `/api/reception/tv-layouts` |  |  | [x] |  |  |  |  |  |  |  |  |  |  |  |
| GET | `/api/reception/visits` |  |  | [x] | [x] | [x] |  | [x] |  | [x] |  |  |  |  |  |
| POST | `/api/reception/visits` |  |  | [x] |  | [x] |  | [x] |  |  |  |  |  |  |  |
| GET | `/api/reception/waitlist` |  |  | [x] | [x] | [x] |  | [x] |  |  |  |  |  |  |  |
| POST | `/api/reception/waitlist` |  |  | [x] |  | [x] |  | [x] |  |  |  |  |  |  |  |

### /api/region-links/

| Method | Đường dẫn | owner | admin | manager | doctor | nurse | technician | receptionist | pharmacist | cashier | accountant | hr | shipper | partner | Ghi chú |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| GET | `/api/region-links` |  | [x] | [x] |  |  |  |  |  |  |  |  |  |  |  |
| POST | `/api/region-links` | [x] |  |  |  |  |  |  |  |  |  |  |  |  |  |
| DELETE | `/api/region-links/:id` | [x] |  |  |  |  |  |  |  |  |  |  |  |  |  |
| PUT | `/api/region-links/:id` | [x] |  |  |  |  |  |  |  |  |  |  |  |  |  |

### /api/regions/

| Method | Đường dẫn | owner | admin | manager | doctor | nurse | technician | receptionist | pharmacist | cashier | accountant | hr | shipper | partner | Ghi chú |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| GET | `/api/regions` | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | mọi người dùng đăng nhập |
| POST | `/api/regions` | [x] |  |  |  |  |  |  |  |  |  |  |  |  |  |
| PUT | `/api/regions/:id` | [x] |  |  |  |  |  |  |  |  |  |  |  |  |  |

### /api/scope/

| Method | Đường dẫn | owner | admin | manager | doctor | nurse | technician | receptionist | pharmacist | cashier | accountant | hr | shipper | partner | Ghi chú |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| GET | `/api/scope/me` | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | mọi người dùng đăng nhập |

### /api/setup/

| Method | Đường dẫn | owner | admin | manager | doctor | nurse | technician | receptionist | pharmacist | cashier | accountant | hr | shipper | partner | Ghi chú |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| GET | `/api/setup/summary` |  | [x] |  |  |  |  |  |  |  |  |  |  |  |  |
| GET | `/api/setup/tasks` |  | [x] |  |  |  |  |  |  |  |  |  |  |  |  |
| PUT | `/api/setup/tasks/:key/hidden` |  | [x] |  |  |  |  |  |  |  |  |  |  |  |  |

### /api/site/

| Method | Đường dẫn | owner | admin | manager | doctor | nurse | technician | receptionist | pharmacist | cashier | accountant | hr | shipper | partner | Ghi chú |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| PUT | `/api/site/draft` |  | [x] | [x] |  |  |  |  |  |  |  |  |  |  | quyền hạn `site.manage` |
| POST | `/api/site/media` |  | [x] | [x] |  |  |  |  |  |  |  |  |  |  | quyền hạn `site.manage` |
| DELETE | `/api/site/media/:id` |  | [x] | [x] |  |  |  |  |  |  |  |  |  |  | quyền hạn `site.manage` |
| GET | `/api/site/media/:id` |  | [x] | [x] |  |  |  |  |  |  |  |  |  |  | quyền hạn `site.manage` |
| PUT | `/api/site/media/:id` |  | [x] | [x] |  |  |  |  |  |  |  |  |  |  | quyền hạn `site.manage` |
| GET | `/api/site/preview` |  | [x] | [x] |  |  |  |  |  |  |  |  |  |  | quyền hạn `site.manage` |
| POST | `/api/site/publish` |  | [x] | [x] |  |  |  |  |  |  |  |  |  |  | quyền hạn `site.manage` |
| GET | `/api/site/state` |  | [x] | [x] |  |  |  |  |  |  |  |  |  |  | quyền hạn `site.manage` |
| POST | `/api/site/unpublish` |  | [x] | [x] |  |  |  |  |  |  |  |  |  |  | quyền hạn `site.manage` |
| GET | `/api/site/versions` |  | [x] | [x] |  |  |  |  |  |  |  |  |  |  | quyền hạn `site.manage` |

### /api/sub/

| Method | Đường dẫn | owner | admin | manager | doctor | nurse | technician | receptionist | pharmacist | cashier | accountant | hr | shipper | partner | Ghi chú |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| GET | `/api/sub/dpa` | [x] |  |  |  |  |  |  |  |  |  |  |  |  |  |
| POST | `/api/sub/dpa/accept` | [x] |  |  |  |  |  |  |  |  |  |  |  |  |  |
| POST | `/api/sub/export` | [x] |  |  |  |  |  |  |  |  |  |  |  |  |  |
| GET | `/api/sub/export/data` | [x] |  |  |  |  |  |  |  |  |  |  |  |  |  |
| GET | `/api/sub/invoices/:id` | [x] |  |  |  |  |  |  |  |  |  |  |  |  |  |
| GET | `/api/sub/overview` | [x] |  |  |  |  |  |  |  |  |  |  |  |  |  |
| POST | `/api/sub/requests` | [x] |  |  |  |  |  |  |  |  |  |  |  |  |  |
| GET | `/api/sub/support` | [x] |  |  |  |  |  |  |  |  |  |  |  |  |  |
| POST | `/api/sub/support` | [x] |  |  |  |  |  |  |  |  |  |  |  |  |  |
| POST | `/api/sub/support/:id/revoke` | [x] |  |  |  |  |  |  |  |  |  |  |  |  |  |
| GET | `/api/sub/termination` | [x] |  |  |  |  |  |  |  |  |  |  |  |  |  |
| POST | `/api/sub/termination/confirm` | [x] |  |  |  |  |  |  |  |  |  |  |  |  |  |

### /api/users/

| Method | Đường dẫn | owner | admin | manager | doctor | nurse | technician | receptionist | pharmacist | cashier | accountant | hr | shipper | partner | Ghi chú |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| GET | `/api/users` |  | [x] | [x] |  |  |  |  |  |  |  | [x] |  |  |  |
| POST | `/api/users` |  | [x] |  |  |  |  |  |  |  |  |  |  |  |  |
| PUT | `/api/users/:id` |  | [x] |  |  |  |  |  |  |  |  |  |  |  |  |
| GET | `/api/users/:id/permissions` |  | [x] | [x] |  |  |  |  |  |  |  |  |  |  |  |
| PUT | `/api/users/:id/permissions` |  | [x] |  |  |  |  |  |  |  |  |  |  |  |  |
| GET | `/api/users/:id/regions` |  | [x] |  |  |  |  |  |  |  |  |  |  |  |  |
| PUT | `/api/users/:id/regions` |  | [x] |  |  |  |  |  |  |  |  |  |  |  |  |
| GET | `/api/users/lookup` | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | mọi người dùng đăng nhập |

### /api/zalobot/

| Method | Đường dẫn | owner | admin | manager | doctor | nurse | technician | receptionist | pharmacist | cashier | accountant | hr | shipper | partner | Ghi chú |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| GET | `/api/zalobot/conversations` |  |  | [x] |  |  |  | [x] |  |  |  |  |  |  |  |
| GET | `/api/zalobot/conversations/:uid` |  |  | [x] |  |  |  | [x] |  |  |  |  |  |  |  |
| POST | `/api/zalobot/conversations/:uid/close` |  |  | [x] |  |  |  | [x] |  |  |  |  |  |  |  |
| POST | `/api/zalobot/conversations/:uid/reply` |  |  | [x] |  |  |  | [x] |  |  |  |  |  |  |  |
| GET | `/api/zalobot/settings` |  |  | [x] |  |  |  | [x] |  |  |  |  |  |  |  |
| PUT | `/api/zalobot/settings` |  |  | [x] |  |  |  |  |  |  |  |  |  |  |  |
| POST | `/api/zalobot/simulate` |  |  | [x] |  |  |  | [x] |  |  |  |  |  |  |  |
| GET | `/api/zalobot/templates` |  |  | [x] |  |  |  | [x] |  |  |  |  |  |  |  |
| PUT | `/api/zalobot/templates` |  |  | [x] |  |  |  |  |  |  |  |  |  |  |  |
| POST | `/api/zalobot/templates/:key/test` |  |  | [x] |  |  |  | [x] |  |  |  |  |  |  |  |
| POST | `/api/zalobot/webhook` | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | [x] | công khai (không cần đăng nhập) |

