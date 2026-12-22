'use strict';
// Nội dung trang nhóm tính năng (phần A). Chỉ nêu tính năng spec ghi done,
// hoặc partial kèm điều kiện cần đăng ký với nhà cung cấp.
module.exports = {
  'tiep-don': {
    title: 'Phần mềm tiếp đón, đặt lịch hẹn, hàng chờ phòng khám - Bonedoc',
    description: 'Tạo hồ sơ bệnh nhân, đặt lịch hẹn chặn trùng, cấp số thứ tự, gọi số và kiosk tự lấy số cho phòng khám nhiều cơ sở.',
    intro: `Quầy tiếp đón là nơi bệnh nhân gặp phòng khám đầu tiên. Nhóm tính năng này giúp lễ tân nhập nhanh, ít sai và giữ hàng chờ có trật tự.

## Việc phần mềm làm được

**Hồ sơ bệnh nhân.** Lễ tân tạo hồ sơ với họ tên, ngày sinh (cho phép chỉ nhập năm sinh), địa chỉ ba cấp theo danh mục hành chính. Khi tạo mới, hệ thống chấm điểm nghi trùng và cho gộp hồ sơ. Một ô tìm kiếm nhận mã bệnh nhân, số điện thoại, CCCD, mã thẻ BHYT hoặc tên có dấu và không dấu.

**Đăng ký khám và hàng chờ.** Lễ tân đăng ký khám tại quầy theo hình thức BHYT, dịch vụ hoặc bảo hiểm tư nhân. Bệnh nhân có lịch hẹn thì check-in bằng mã hẹn, mã QR hoặc số điện thoại. Mỗi phòng và mỗi bác sĩ có hàng chờ riêng, kèm quy tắc ưu tiên như người cao tuổi, phụ nữ có thai, trẻ nhỏ. Màn hình TV hiển thị số đang khám theo thời gian thực. Kiosk cảm ứng chữ lớn có hai ngôn ngữ Việt và Anh để bệnh nhân tự lấy số.

**Lịch hẹn.** Lịch hẹn dạng ngày hoặc tuần, kéo thả để đặt hoặc dời, chặn trùng theo bác sĩ, phòng và thiết bị. Mỗi lần đổi giờ hoặc huỷ đều lưu lịch sử và lý do. Bác sĩ có thể tạo lịch tái khám ngay trong lượt khám. Cuối ngày hệ thống chuyển lịch không đến sang "vắng mặt" và lập danh sách để lễ tân gọi lại.

**Dữ liệu và báo cáo.** Dữ liệu nhạy cảm được che theo vai trò, mọi lần xem hồ sơ đều có nhật ký.

## Phần cần đăng ký với nhà cung cấp

Một số tính năng chạy được trong phần mềm nhưng chỉ gửi thật khi phòng khám có dịch vụ bên ngoài:

- **Đặt lịch trực tuyến.** Trang đặt lịch công khai đã có, kèm giới hạn số lịch mỗi số điện thoại. Mã OTP qua SMS và captcha cần nhà cung cấp.
- **Nhắc lịch.** Nhắc trước 24 giờ và 2 giờ, có khung giờ yên tĩnh. Gửi thật qua Zalo hoặc SMS cần đăng ký Zalo OA hoặc SMS Brandname. Khi chưa kết nối, hệ thống chạy mô phỏng.
- **Nhắc tái khám** và **thông báo khi còn ba người đứng trước** cũng cần các kênh đó. Trang theo dõi số thứ tự qua mã QR đã dùng được mà không cần đăng nhập.

## Dùng cùng các phần khác

Lượt đăng ký chuyển thẳng sang [khám bệnh và kê đơn](/phan-mem/tinh-nang/kham-benh). Phiếu dịch vụ được thu ở nhóm [thu phí, bảo hiểm và hóa đơn](/phan-mem/tinh-nang/tai-chinh). Chuỗi nhiều cơ sở xem thêm [giải pháp cho chuỗi nhiều chi nhánh](/phan-mem/giai-phap/chuoi-nhieu-chi-nhanh). Muốn xem thực tế, [dùng thử](/phan-mem/dung-thu).
`
  },

  'kham-benh': {
    title: 'Phần mềm khám bệnh, bệnh án điện tử và kê đơn thuốc - Bonedoc',
    description: 'Bệnh án điện tử theo lượt khám, chẩn đoán ICD-10, kê đơn có cảnh báo dị ứng và tương tác thuốc, giấy nghỉ ốm, chuyển tuyến, theo dõi bệnh mạn tính.',
    intro: `Nhóm này phục vụ bác sĩ trong phòng khám: ghi bệnh án, chẩn đoán, kê đơn và cấp các giấy tờ sau khám.

## Việc phần mềm làm được

**Bệnh án theo lượt khám.** Mỗi lượt khám có một bệnh án gắn với bệnh nhân, bác sĩ, phòng và chuyên khoa. Bác sĩ ghi sinh hiệu (mạch, nhiệt độ, huyết áp, SpO2, cân nặng, chiều cao), hệ thống tự tính BMI. Lý do khám, bệnh sử, triệu chứng và khám theo hệ cơ quan có thể nhập tự do hoặc chọn từ mẫu. Nha khoa có sơ đồ răng theo FDI.

**Chẩn đoán và lịch sử.** Tìm mã ICD-10 theo mã hoặc tên, không phân biệt dấu, và phân biệt chẩn đoán chính, kèm theo, sơ bộ. Bệnh án hoàn tất chỉ sửa được bằng bản điều chỉnh có lý do, bản cũ và người sửa đều được lưu.

**Kê đơn.** Danh mục thuốc có tên thương mại, hoạt chất, hàm lượng. Mỗi dòng thuốc ghi liều, số lần mỗi ngày, đường dùng, số ngày và lời dặn riêng. Hệ thống đối chiếu thuốc với dị ứng đã ghi, theo hoạt chất và theo nhóm thuốc, và cảnh báo tương tác, trùng lặp theo bốn mức nghiêm trọng. Đơn in theo mẫu có thông tin phòng khám, bác sĩ và số chứng chỉ hành nghề.

**Giấy tờ và theo dõi.** Cấp giấy nghỉ ốm, giấy chứng nhận khám sức khỏe, giấy xác nhận điều trị và giấy chuyển tuyến. Hồ sơ theo dõi bệnh mạn tính như tăng huyết áp, đái tháo đường, hen, gút có mục tiêu điều trị và chỉ số cần theo dõi. Quyền xem và sửa bệnh án chia theo vai trò, chuyên khoa và cơ sở.

## Phần cần đăng ký với nhà cung cấp

- **Chữ ký số.** Phần mềm ký nội bộ, có kiểm tra chứng thư hết hạn hoặc bị thu hồi, và ký hàng loạt. Chữ ký hiện là mô phỏng. Giá trị pháp lý của giấy chuyển tuyến và bệnh án ký số cần nhà cung cấp chữ ký số.
- **Đơn thuốc quốc gia.** Phần mềm tự đưa đơn vào hàng đợi, thử lại khi lỗi và có màn hình theo dõi, nhưng đang chạy mô phỏng. Gửi thật cần đăng ký cơ sở với cơ quan quản lý.
- **Nhắc tái khám.** Lịch tái khám do phần tiếp đón tạo, gửi thật cần Zalo hoặc SMS. Chưa có nhắc uống thuốc mạn tính định kỳ.
- **Máy tính bảng ngoại tuyến.** Nhập sinh hiệu và bệnh án nháp khi mất mạng, đồng bộ sau và cho chọn bản giữ khi có xung đột.

## Dùng cùng các phần khác

Chỉ định xét nghiệm và chẩn đoán hình ảnh ở [xét nghiệm và chẩn đoán hình ảnh](/phan-mem/tinh-nang/xet-nghiem-cdha). Đơn kê được phát tại [kho thuốc và nhà thuốc](/phan-mem/tinh-nang/nha-thuoc). Xem [giải pháp cho phòng khám đa khoa](/phan-mem/giai-phap/da-khoa) hoặc [phòng khám chuyên khoa](/phan-mem/giai-phap/chuyen-khoa).
`
  },

  'xet-nghiem-cdha': {
    title: 'Phần mềm xét nghiệm, chẩn đoán hình ảnh phòng khám - Bonedoc',
    description: 'Chỉ định và nhận kết quả xét nghiệm, đọc phim DICOM, hợp tác với đối tác chẩn đoán hình ảnh, cảnh báo kết quả nguy kịch, đối soát chi phí.',
    intro: `Nhóm này nối bác sĩ lâm sàng với nơi làm xét nghiệm và chụp phim, dù là phòng của chính bạn hay đối tác bên ngoài.

## Việc phần mềm làm được

**Xét nghiệm.** Bác sĩ chỉ định xét nghiệm lẻ hoặc theo gói, kèm ghi chú lâm sàng. Kết quả nhập tay hoặc nhận từ máy xét nghiệm, hiển thị theo khoảng tham chiếu và đánh dấu giá trị bất thường hoặc nguy kịch. Với mẫu gửi phòng xét nghiệm đối tác, phần mềm có danh mục xét nghiệm gửi ngoài với giá gốc và giá bán, phiếu gửi mẫu có mã duy nhất, người lấy, thời điểm lấy và đồng ý của bệnh nhân. Trạng thái đi từ đã lấy, đã gửi đến đã có kết quả, kết quả nhập tay hoặc PDF được gắn đúng bệnh nhân và báo cho bác sĩ chỉ định.

**Chẩn đoán hình ảnh trong phòng khám.** Bác sĩ chỉ định X-quang, siêu âm, CT, MRI, nội soi, điện tim, đo loãng xương kèm lâm sàng. Hệ thống cảnh báo dị ứng cản quang và thai kỳ. Báo cáo viết theo tám mẫu theo loại chụp, có nháp, duyệt và ký. Bản nháp bị ẩn với người không có quyền đọc.

**Làm việc với đối tác chẩn đoán hình ảnh.** Phòng khám gửi ca chụp cho đối tác sau khi ghi đồng ý của bệnh nhân. Đối tác có cổng riêng, chỉ thấy ca giao cho mình, với thông tin tối thiểu. Họ tải ảnh theo từng phần, ảnh được mã hóa khi lưu, và máy chủ đọc tiêu đề DICOM để đối chiếu tên, ngày sinh với hồ sơ. Bác sĩ đọc phim ký và nộp báo cáo bằng tài khoản của mình, họ tên và số chứng chỉ hành nghề lấy từ tài khoản. Kết quả nguy kịch bắt buộc ghi đã báo cho ai và lúc nào. Phòng khám nhận kết quả, hoặc trả ca về đối tác sửa kèm lý do.

## Phần cần đăng ký với nhà cung cấp

- **Máy xét nghiệm.** Phần mềm nhận dữ liệu HL7 và ASTM, gắn mẫu theo mã vạch, chờ duyệt trước khi trả, cảnh báo mất kết nối. Hiện chạy qua cổng mô phỏng. Nối máy thật qua RS232 hoặc TCP cần thiết bị và cấu hình với nhà cung cấp.
- **Máy chụp và PACS.** Danh sách chờ chụp là mô phỏng. Liên kết PACS dùng mã Study UID và địa chỉ cấu hình sẵn. Kết nối PACS thật cần nhà cung cấp.
- **Giới hạn của trình xem.** Trình xem trên trình duyệt chưa mở được ảnh nén JPEG 2000 và JPEG lossless, và chưa thử trên Safari, Firefox.

## Dùng cùng các phần khác

Chỉ định xuất phát từ [khám bệnh và kê đơn](/phan-mem/tinh-nang/kham-benh), phí dịch vụ đi vào [thu phí](/phan-mem/tinh-nang/tai-chinh). Đơn vị chuyên về hình ảnh xem [giải pháp chẩn đoán hình ảnh](/phan-mem/giai-phap/chan-doan-hinh-anh).
`
  },

  'nha-thuoc': {
    title: 'Phần mềm quản lý kho thuốc và nhà thuốc phòng khám - Bonedoc',
    description: 'Quản lý thuốc theo lô và hạn dùng, phát thuốc theo đơn, bán lẻ, kiểm kê, thuốc kiểm soát đặc biệt, chuyển kho giữa chi nhánh, công nợ nhà cung cấp.',
    intro: `Kho thuốc là nơi dễ thất thoát và dễ sai lô nhất. Nhóm này quản lý thuốc và vật tư từ lúc nhập đến lúc phát hoặc huỷ.

## Việc phần mềm làm được

**Danh mục và giá.** Danh mục thuốc có mã, tên thương mại, hoạt chất, hàm lượng, dạng bào chế. Mỗi mặt hàng có đơn vị cơ bản và các đơn vị quy đổi như vỉ, hộp.

**Nhập, tồn và kiểm kê.** Phiếu nhập ghi nhà cung cấp, chứng từ, số lô, ngày sản xuất, hạn dùng. Tồn kho xem được theo thuốc, lô và kho, thẻ kho ghi mọi biến động. Có thể khai báo nhiều kho cho từng chi nhánh như kho chính, tủ thuốc phòng khám, quầy lẻ. Đợt kiểm kê chốt số tồn hệ thống, nhập số đếm thực tế và xử lý chênh lệch.

**Phát và bán.** Dược sĩ nhận đơn bác sĩ đã kê, xem lại dị ứng và tương tác rồi phát thuốc. Bán lẻ không cần đơn tìm theo tên hoặc mã vạch. Khi bệnh nhân trả thuốc hoặc bác sĩ huỷ đơn, thuốc chỉ nhập lại kho khi còn đủ điều kiện. Đơn thuốc giao tận nơi được soạn, đóng gói và niêm phong, hàng hoàn về nhập lại đúng lô gốc, hàng lạnh cần xác nhận chuỗi lạnh.

**Cảnh báo và kiểm soát.** Mức tồn tối thiểu cho từng thuốc và kho, cảnh báo cận date theo mốc cấu hình (mặc định 180, 90, 30 ngày). Lô có thông báo thu hồi hoặc nghi ngờ chất lượng được khoá để không phát ra. Thuốc gây nghiện, hướng thần, tiền chất có kho hoặc tủ riêng, quyền truy cập riêng và sổ theo dõi. Thao tác nhạy cảm như sửa giá, điều chỉnh tồn, mở khoá lô đều vào nhật ký không sửa được.

**Nhà cung cấp và chi nhánh.** Hồ sơ nhà cung cấp, đơn đặt hàng từ cảnh báo tồn thấp với luồng duyệt, trả hàng nhà cung cấp, công nợ phải trả sinh từ phiếu nhập và phiếu chi thanh toán.

## Báo cáo và phần chưa có

Có báo cáo nhập xuất tồn, giá trị tồn, bán chạy và tồn chậm, công nợ theo tuổi nợ, sổ thuốc kiểm soát đặc biệt, hoa hồng và chuyển tuyến theo đối tác. Báo cáo gộp theo chi nhánh xuất được CSV, nhưng chưa có xuất PDF, và chưa có gửi báo cáo theo lịch qua email, vì việc này cần nhà cung cấp email.

## Dùng cùng các phần khác

Đơn thuốc đến từ [khám bệnh và kê đơn](/phan-mem/tinh-nang/kham-benh). Doanh thu bán thuốc và công nợ nằm trong [thu phí và hóa đơn](/phan-mem/tinh-nang/tai-chinh). Mô hình giao thuốc xem [giải pháp nhà thuốc giao thuốc](/phan-mem/giai-phap/nha-thuoc-giao-thuoc). Chi phí xem tại [bảng giá](/phan-mem/bang-gia).
`
  },

  'tai-chinh': {
    title: 'Phần mềm thu phí, BHYT, hóa đơn và kế toán phòng khám - Bonedoc',
    description: 'Phiếu thu, thanh toán tiền mặt, QR, POS, tạm ứng, hoàn tiền, BHYT và bảo hiểm tư nhân, hóa đơn điện tử, chốt ca thu ngân, báo cáo doanh thu.',
    intro: `Nhóm này gom việc thu tiền, bảo hiểm và sổ sách của phòng khám vào một chỗ, để cuối ca và cuối tháng số liệu khớp với nhau.

## Việc phần mềm làm được

**Bảng giá và phiếu thu.** Danh mục dịch vụ có nhiều bảng giá chạy song song theo đối tượng và thời gian hiệu lực, như viện phí, BHYT, bảo hiểm tư nhân. Phiếu thu lập từ các dịch vụ đã chỉ định chưa thanh toán, chọn từng dịch vụ hoặc toàn bộ.

**Cách thanh toán.** Tiền mặt tự tính tiền thối. Chuyển khoản dùng mã VietQR đúng số tiền và nội dung chứa mã phiếu. Một phiếu có thể trả bằng nhiều phương thức hoặc trả một phần. Hệ thống có tạm ứng, hoàn tiền khi huỷ dịch vụ chưa thực hiện, và công nợ bệnh nhân với nhắc nợ.

**Bảo hiểm.** Áp dụng mức hưởng BHYT theo thẻ, tách phần quỹ chi trả và phần bệnh nhân cùng chi trả. Bảo hiểm tư nhân có hợp đồng, hạn mức, bảo lãnh viện phí và theo dõi công nợ từng hãng theo tuổi nợ.

**Thu ngân và sổ sách.** Thu ngân mở ca với số tiền đầu ca, cuối ca đếm tiền thực tế để đối chiếu. Hệ thống tài khoản kế toán cho doanh nghiệp nhỏ và vừa với bút toán tự động, quản lý chi phí, lãi lỗ và thuế suất GTGT. Phân quyền theo từng thao tác như hoàn, giảm giá, sửa giá, chốt ca, kèm luồng duyệt nhiều cấp và nhật ký kiểm toán. Báo cáo doanh thu theo ngày, nhóm dịch vụ, bác sĩ và nguồn thanh toán, cùng bảng điều khiển làm mới theo thời gian thực.

## Phần cần đăng ký với nhà cung cấp

- **BHYT.** Tra cứu thẻ qua cổng giám định đang chạy mô phỏng. Hồ sơ đề nghị thanh toán theo kỳ có kiểm cấu trúc XML và chặn gửi khi còn lỗi, nhưng gửi lên cổng giám định thật cần đăng ký với BHXH và chứng thư số.
- **Hóa đơn điện tử.** Phát hành, thay thế, điều chỉnh, huỷ đều có, nhưng chạy mô phỏng khi chưa kết nối nhà cung cấp hóa đơn. Mẫu XML của nhà cung cấp cần cấu hình thêm.
- **Chuyển khoản tự động.** Webhook ngân hàng nhận được khi phòng khám đăng ký với ngân hàng. Chưa kết nối thì xác nhận thủ công.
- **Thanh toán trực tuyến.** Liên kết thanh toán cho bệnh nhân dùng cổng mô phỏng, cần đăng ký cổng hoặc ví điện tử để dùng thật.

## Dùng cùng các phần khác

Dịch vụ phát sinh từ [tiếp đón](/phan-mem/tinh-nang/tiep-don), [khám bệnh](/phan-mem/tinh-nang/kham-benh) và [kho thuốc](/phan-mem/tinh-nang/nha-thuoc) đều về cùng phiếu thu. Xem [bảng giá phần mềm](/phan-mem/bang-gia) và [hỏi đáp](/phan-mem/hoi-dap) để biết gói nào có hóa đơn điện tử.
`
  }
};
