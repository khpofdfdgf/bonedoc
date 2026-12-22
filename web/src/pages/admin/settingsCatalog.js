// Danh mục tĩnh MỌI trang cài đặt của mọi mô-đun, để ô "Tìm cài đặt" tìm không dấu và mở đúng trang.
// Mỗi mục: { id, title, desc, menu (khóa menu của trang, đúng khai báo ở modules/*.js), where (thẻ / nút trong trang), words (từ khóa thêm) }.
// Mục chỉ hiện khi menu của nó có trong /api/me của người xem (đúng quyền và gói thuê bao). Thêm trang cài đặt mới: thêm một dòng ở đây.
export const SETTINGS = [
  // Quản trị
  { id: 'cfg-clinic', title: 'Thông tin phòng khám', desc: 'Tên, địa chỉ, điện thoại, email, trang web in trên phiếu và trang web.', menu: 'adm_settings', where: 'Thẻ Cấu hình chung', words: 'ten phong kham dia chi sdt dien thoai email website' },
  { id: 'cfg-hours', title: 'Giờ mở cửa và đóng cửa', desc: 'Giờ làm việc chung của phòng khám.', menu: 'adm_settings', where: 'Thẻ Cấu hình chung', words: 'gio mo cua dong cua gio lam viec' },
  { id: 'cfg-kcb', title: 'Mã cơ sở khám chữa bệnh (BHYT)', desc: 'Mã do cơ quan bảo hiểm cấp, dùng khi lập hồ sơ BHYT.', menu: 'adm_settings', where: 'Thẻ Cấu hình chung', words: 'kcb bao hiem y te bhyt ma co so' },
  { id: 'cfg-format', title: 'Múi giờ, tiền tệ, làm tròn', desc: 'Định dạng số tiền và giờ trong báo cáo.', menu: 'adm_settings', where: 'Thẻ Cấu hình chung', words: 'mui gio tien te lam tron vnd' },
  { id: 'cfg-lock', title: 'Số ngày khóa sổ', desc: 'Sau số ngày này chứng từ không sửa được.', menu: 'adm_settings', where: 'Thẻ Cấu hình chung', words: 'khoa so chung tu' },
  { id: 'cfg-print', title: 'Đầu trang và chân trang mẫu in', desc: 'Nội dung đầu, cuối phiếu thu, đơn thuốc, giấy tờ; xem trước theo chi nhánh.', menu: 'adm_settings', where: 'Thẻ Cấu hình chung, Theo chi nhánh và mẫu in', words: 'mau in phieu don thuoc header footer' },
  { id: 'cfg-alert', title: 'Nơi nhận cảnh báo sao lưu, RPO và RTO', desc: 'Email, Zalo nhận cảnh báo; mục tiêu mất dữ liệu và thời gian khôi phục.', menu: 'adm_settings', where: 'Thẻ Cấu hình chung', words: 'canh bao rpo rto email zalo sao luu' },
  { id: 'cfg-expiry', title: 'Cảnh báo thuốc sắp hết hạn', desc: 'Số ngày báo trước khi lô thuốc hết hạn.', menu: 'adm_settings', where: 'Thẻ Cấu hình chung', words: 'han dung can date kho thuoc' },
  { id: 'cfg-branch', title: 'Cấu hình riêng từng chi nhánh', desc: 'Ghi đè tên, địa chỉ, mẫu in cho một chi nhánh.', menu: 'adm_settings', where: 'Thẻ Theo chi nhánh và mẫu in', words: 'chi nhanh ghi de' },
  { id: 'cfg-catalog', title: 'Danh mục dùng chung', desc: 'Thêm, nhập CSV, ngừng dùng các danh mục (mã dịch vụ kỹ thuật, nghề nghiệp...).', menu: 'adm_settings', where: 'Thẻ Danh mục dùng chung', words: 'danh muc csv' },
  { id: 'cfg-legal', title: 'Tham số pháp lý', desc: 'Lương tối thiểu, bảo hiểm, thuế, thời hạn lưu trữ (chỉ xem).', menu: 'adm_settings', where: 'Thẻ Tham số pháp lý', words: 'phap ly luong toi thieu thue bhxh luu tru' },
  { id: 'adm-setup', title: 'Thiết lập phòng khám (việc cần làm khi bắt đầu)', desc: 'Danh sách việc cần làm, trạng thái từng việc.', menu: 'adm_setup', where: 'Trang Thiết lập phòng khám', words: 'bat dau khoi tao huong dan' },
  { id: 'adm-users', title: 'Tài khoản nhân viên và đối tác', desc: 'Tạo, khóa, đổi vai trò, đặt lại mật khẩu, hạn dùng tài khoản.', menu: 'adm_users', where: 'Trang Người dùng', words: 'nguoi dung tai khoan vai tro mat khau' },
  { id: 'adm-perm', title: 'Phân quyền', desc: 'Ma trận vai trò và quyền hạn; cấp thêm hoặc thu hồi quyền riêng.', menu: 'adm_permissions', where: 'Trang Phân quyền', words: 'quyen han vai tro cap quyen' },
  { id: 'adm-regions', title: 'Khu vực', desc: 'Khu vực, chi nhánh thuộc khu vực, quản trị khu vực.', menu: 'adm_regions', where: 'Trang Khu vực', words: 'khu vuc admin khu vuc' },
  { id: 'adm-links', title: 'Liên khu vực', desc: 'Nhóm khu vực dùng chung bệnh nhân, bệnh án, kho thuốc, nhân sự, báo cáo.', menu: 'adm_links', where: 'Trang Liên khu vực', words: 'lien khu vuc dung chung' },
  { id: 'adm-branches', title: 'Chi nhánh', desc: 'Thêm chi nhánh, địa chỉ, điện thoại, số giấy phép, mã số thuế.', menu: 'adm_branches', where: 'Trang Chi nhánh', words: 'chi nhanh giay phep ma so thue' },
  { id: 'adm-security', title: 'An ninh và xác thực 2 lớp (2FA)', desc: 'Báo cáo 2FA, sự kiện an ninh, cảnh báo.', menu: 'adm_security', where: 'Trang An ninh', words: '2fa xac thuc hai lop bao mat canh bao' },
  { id: 'adm-privacy', title: 'Bảo vệ dữ liệu cá nhân', desc: 'Yêu cầu của chủ thể dữ liệu, sự cố, người phụ trách, đánh giá tác động (DPIA), chuyển dữ liệu.', menu: 'adm_privacy', where: 'Trang Dữ liệu cá nhân', words: 'du lieu ca nhan dpia dpo phu trach su co' },
  { id: 'adm-bhyt', title: 'Kết nối thẻ BHYT, máy xét nghiệm, API, webhook, ngôn ngữ', desc: 'Chế độ cổng BHYT, máy xét nghiệm (LIS), khóa API, webhook, ngôn ngữ giao diện.', menu: 'adm_integrations', where: 'Trang Tích hợp', words: 'tich hop bhyt lis may xet nghiem api webhook ngon ngu' },
  { id: 'adm-backup', title: 'Sao lưu và khôi phục', desc: 'Tạo, kiểm tra bản sao lưu mã hóa; diễn tập khôi phục; cảnh báo.', menu: 'adm_backup', where: 'Trang Sao lưu', words: 'sao luu khoi phuc backup restore ma hoa' },
  { id: 'adm-reports', title: 'Lịch gửi báo cáo và báo cáo tùy biến', desc: 'Hẹn lịch báo cáo, tạo báo cáo riêng.', menu: 'adm_reports', where: 'Trang Báo cáo quản trị, thẻ Lịch gửi', words: 'bao cao lich gui tuy bien' },
  { id: 'adm-audit', title: 'Nhật ký thao tác', desc: 'Xem ai đã làm gì, lúc nào.', menu: 'adm_audit', where: 'Trang Nhật ký', words: 'nhat ky audit lich su thao tac' },
  { id: 'sub-billing', title: 'Gói thuê bao và thanh toán', desc: 'Gói đang dùng, giới hạn, hóa đơn, thỏa thuận xử lý dữ liệu.', menu: 'sub_billing', where: 'Trang Thuê bao và thanh toán', words: 'goi cuoc thue bao hoa don dpa' },
  // Tài chính
  { id: 'fin-price', title: 'Bảng giá dịch vụ', desc: 'Dịch vụ, giá, thuế GTGT, giá BHYT.', menu: 'fin_services', where: 'Trang Bảng giá dịch vụ, thẻ Dịch vụ', words: 'dich vu gia vat' },
  { id: 'fin-pricelist', title: 'Bảng giá theo đối tượng, gói khám, voucher', desc: 'Giá riêng theo đối tượng, gói khám trọn gói, mã giảm giá.', menu: 'fin_services', where: 'Trang Bảng giá dịch vụ', words: 'goi kham voucher giam gia doi tuong' },
  { id: 'fin-cash', title: 'Ca thu ngân và sổ quỹ', desc: 'Mở, chốt ca, thu chi.', menu: 'fin_cashbook', where: 'Trang Sổ quỹ và ca', words: 'ca thu ngan so quy thu chi' },
  { id: 'fin-einv', title: 'Hóa đơn điện tử', desc: 'Ký hiệu, mẫu số, phát hành và tra cứu hóa đơn.', menu: 'fin_invoices', where: 'Trang Hóa đơn điện tử', words: 'hoa don ky hieu mau so' },
  { id: 'fin-claims', title: 'Hồ sơ BHYT và bảo hiểm', desc: 'Lập, gửi, điều chỉnh hồ sơ giám định.', menu: 'fin_claims', where: 'Trang BHYT và bảo hiểm', words: 'bhyt bao hiem giam dinh' },
  { id: 'fin-ledger', title: 'Kỳ kế toán, tài khoản và thuế', desc: 'Kỳ kế toán, hệ thống tài khoản, thuế.', menu: 'fin_ledger', where: 'Trang Sổ cái và thuế', words: 'ke toan so cai thue ky' },
  // Thuốc, giao thuốc
  { id: 'ph-drugs', title: 'Danh mục thuốc', desc: 'Thuốc, hoạt chất, nhóm kiểm soát, giá bán, đơn vị quy đổi.', menu: 'ph_drugs', where: 'Trang Danh mục thuốc', words: 'thuoc hoat chat kiem soat don vi' },
  { id: 'ph-stock', title: 'Ngưỡng cận date và kho thuốc', desc: 'Nhập kho, cảnh báo cận date, kiểm kê, hủy thuốc.', menu: 'ph_stock', where: 'Trang Kho thuốc', words: 'kho can date kiem ke nhap kho' },
  { id: 'ph-suppliers', title: 'Nhà cung cấp và bảng giá nhập', desc: 'Nhà cung cấp, bảng giá, đơn đặt hàng.', menu: 'ph_suppliers', where: 'Trang Nhà cung cấp', words: 'nha cung cap nhap hang don dat' },
  { id: 'ph-partners', title: 'Đối tác', desc: 'Đối tác mua thuốc, vận chuyển, chẩn đoán hình ảnh.', menu: 'ph_partners', where: 'Trang Đối tác', words: 'doi tac' },
  { id: 'ph-b2b', title: 'Bán buôn: bảng giá và kho', desc: 'Bảng giá đối tác, chiết khấu theo số lượng, kho bán buôn.', menu: 'ph_b2b', where: 'Trang Bán buôn đối tác, thẻ Bảng giá, Kho bán buôn', words: 'ban buon chiet khau' },
  { id: 'ph-comm', title: 'Quy tắc hoa hồng đối tác', desc: 'Tỷ lệ hoa hồng, đối soát, chốt kỳ.', menu: 'ph_commission', where: 'Trang Hoa hồng đối tác', words: 'hoa hong' },
  { id: 'dl-config', title: 'Phí giao thuốc và cấu hình giao', desc: 'Phí theo khu vực hoặc khoảng cách, số lần giao lại, mã nhận hàng.', menu: 'dl_config', where: 'Trang Phí và cấu hình giao', words: 'giao thuoc phi giao ma nhan hang' },
  // Người bệnh
  { id: 'notify-channel', title: 'Kênh thông báo cho người bệnh', desc: 'Nhắc lịch qua app trước rồi SMS, chỉ app hoặc chỉ SMS.', menu: 'followups', where: 'Trang Tái khám, nút Kênh thông báo', words: 'nhac lich sms app tai kham kenh' },
  { id: 'rooms', title: 'Phòng khám, quầy và thiết bị', desc: 'Phòng, quầy tiếp đón, thiết bị, bảo trì, tiền tố số thứ tự.', menu: 'queue_rooms', where: 'Trang Phòng và thiết bị', words: 'phong quay thiet bi so thu tu' },
  { id: 'kiosk', title: 'Kiosk lấy số và màn hình TV', desc: 'Kiosk, máy in, bố cục màn hình TV, hiển thị tên.', menu: 'queue_kiosks', where: 'Trang Kiosk và màn hình TV', words: 'kiosk tv man hinh lay so' },
  { id: 'patient-app', title: 'Cài đặt app người bệnh', desc: 'Hiệu lực mã QR nhận hồ sơ, công khai kết quả, thông báo.', menu: 'pa_settings', where: 'Trang Cài đặt app bệnh nhân', words: 'app benh nhan qr nhan ho so ket qua' },
  { id: 'pa-links', title: 'Liên kết hồ sơ với app người bệnh', desc: 'Cấp mã và theo dõi liên kết.', menu: 'pa_links', where: 'Trang Liên kết app bệnh nhân', words: 'lien ket ma qr' },
  { id: 'zalo', title: 'Zalo OA và chatbot', desc: 'Chế độ thử hoặc thật, mẫu tin, giờ trực, chuyển cho nhân viên.', menu: 'zalo_bot', where: 'Trang Zalo OA và chatbot, thẻ Cấu hình', words: 'zalo chatbot mau tin' },
  { id: 'crm-consent', title: 'Chiến dịch, khuyến mãi, đồng ý nhận tin', desc: 'Chiến dịch tin nhắn, voucher, danh sách không gọi, đồng ý nhận tin.', menu: 'crm_campaigns', where: 'Trang Chiến dịch', words: 'chien dich khuyen mai dong y nhan tin' },
  { id: 'site', title: 'Trang web phòng khám', desc: 'Giới thiệu, dịch vụ và giá, người hành nghề, ảnh, tin; xuất bản.', menu: 'site_editor', where: 'Trang Trang web phòng khám', words: 'website trang web seo xuat ban' },
  { id: 'import', title: 'Nhập và xuất hồ sơ bệnh nhân', desc: 'Nhập từ Excel hoặc CSV, xuất danh sách.', menu: 'patients_import', where: 'Trang Nhập/xuất hồ sơ', words: 'nhap xuat excel csv benh nhan' },
  { id: 'clin-templates', title: 'Mẫu bệnh án', desc: 'Mẫu nhập liệu theo chuyên khoa.', menu: 'clin_templates', where: 'Trang Mẫu bệnh án', words: 'mau benh an chuyen khoa' },
  { id: 'clin-national', title: 'Đơn thuốc quốc gia', desc: 'Hàng chờ liên thông, số lần thử lại.', menu: 'clin_national', where: 'Trang Đơn thuốc quốc gia', words: 'don thuoc quoc gia lien thong' },
  { id: 'clin-bg', title: 'Truy cập khẩn cấp (phá kính)', desc: 'Xem xét các lần truy cập khẩn cấp hồ sơ bệnh án.', menu: 'clin_breakglass', where: 'Trang Truy cập khẩn cấp', words: 'pha kinh khan cap' },
  // Nhân sự
  { id: 'hr-shifts', title: 'Ca làm việc và ngày lễ', desc: 'Định nghĩa ca, ngưỡng đi trễ, ngày lễ, đổi ca.', menu: 'hr_shifts', where: 'Trang Xếp ca', words: 'ca lam viec ngay le di tre' },
  { id: 'hr-org', title: 'Phòng ban và chức danh', desc: 'Cơ cấu tổ chức.', menu: 'hr_org', where: 'Trang Tổ chức', words: 'phong ban chuc danh to chuc' },
  { id: 'hr-pay', title: 'Thành phần lương, bảo hiểm, thuế', desc: 'Khoản lương, hoa hồng, bảo hiểm, quyết toán thuế.', menu: 'hr_payroll', where: 'Trang Lương, thẻ Thành phần và hoa hồng, Bảo hiểm', words: 'luong bao hiem thue thanh phan hoa hong' },
];

// Thẻ của trang Cấu hình (adm_settings) mà mục mở ra: truyền qua tham số tab của địa chỉ.
const TAB = { 'cfg-branch': 'branch', 'cfg-catalog': 'cat', 'cfg-legal': 'legal' };
for (const e of SETTINGS) if (e.menu === 'adm_settings') e.tab = TAB[e.id] || 'cfg';

// Bỏ dấu, hạ chữ thường (đ -> d) để tìm không dấu.
export const fold = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'd').toLowerCase();

// Tìm trong danh mục. allowedMenus: tập khóa menu của người xem (từ /api/me). Mọi từ gõ vào phải khớp (trong tiêu đề, mô tả, nơi, từ khóa);
// khớp tiêu đề xếp trước. Chuỗi trống: trả toàn bộ mục người xem được phép.
export function searchSettings(query, allowedMenus) {
  const ok = (e) => allowedMenus.has(e.menu);
  const terms = fold(query).split(/\s+/).filter(Boolean);
  const list = SETTINGS.filter(ok);
  if (!terms.length) return list;
  const scored = [];
  for (const e of list) {
    const title = fold(e.title), rest = fold(`${e.desc} ${e.where} ${e.words || ''} ${e.menu}`);
    if (!terms.every((t) => title.includes(t) || rest.includes(t))) continue;
    scored.push([terms.every((t) => title.includes(t)) ? 0 : 1, e]);
  }
  return scored.sort((a, b) => a[0] - b[0]).map((x) => x[1]);
}
