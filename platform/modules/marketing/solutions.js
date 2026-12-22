'use strict';
// Giải pháp theo loại cơ sở. Chỉ nêu điều phần mềm đã làm; phần cần đăng ký ghi rõ.
module.exports = [
  {
    slug: 'da-khoa',
    name: 'Phòng khám đa khoa',
    title: 'Phần mềm cho phòng khám đa khoa - Bonedoc',
    description: 'Tiếp đón, khám, kê đơn, xét nghiệm, kho thuốc và thu phí trong một hệ thống cho phòng khám có nhiều chuyên khoa.',
    intro: `Phòng khám đa khoa có nhiều bác sĩ, nhiều phòng và nhiều bước nối tiếp nhau: đăng ký, đo sinh hiệu, khám, xét nghiệm, lấy thuốc, thanh toán. Phần mềm đưa các bước này vào một hồ sơ bệnh nhân, để mỗi bộ phận thấy đúng phần việc của mình.

## Phần mềm làm được gì

Tiếp tân tạo hồ sơ, đặt lịch và xếp số thứ tự. Bác sĩ khám, ghi bệnh án theo mẫu của từng chuyên khoa, kê đơn và chỉ định xét nghiệm hoặc chẩn đoán hình ảnh. Kết quả xét nghiệm nhập tay hoặc nhận từ máy xét nghiệm. Dược sĩ phát thuốc theo lô, thu ngân thu phí, và quản lý xem báo cáo doanh thu, bệnh thường gặp, hiệu suất bác sĩ.

Nhân viên cũng dùng được app trên điện thoại theo vai trò, cài từ trình duyệt.

## Phần chưa có hoặc cần đăng ký

Kết nối bảo hiểm y tế và cổng giám định mới chạy ở chế độ mô phỏng, cần đăng ký với cơ quan và nhà cung cấp mới dùng thật. Hóa đơn điện tử cần tài khoản của nhà cung cấp hóa đơn. Kết nối máy xét nghiệm thật và máy chụp thật cần cấu hình riêng. Gửi SMS thật cần đăng ký brandname.

Phần mềm không thay quy trình chuyên môn của phòng khám. Bạn nên chạy thử trên dữ liệu mẫu để xem có khớp cách làm hiện tại không, tại trang [dùng thử](/phan-mem/dung-thu).`,
    groups: ['tiep-don', 'kham-benh', 'xet-nghiem-cdha', 'nha-thuoc', 'tai-chinh'],
    bullets: [
      'Hồ sơ bệnh nhân, lịch hẹn và số thứ tự chung cho mọi chuyên khoa',
      'Bệnh án theo mẫu từng chuyên khoa, kê đơn, chỉ định xét nghiệm và chẩn đoán hình ảnh',
      'Kho thuốc theo lô và hạn dùng, cảnh báo tồn thấp và cận date',
      'Thu phí nhiều phương thức, tách phần bảo hiểm và phần tự trả',
      'Báo cáo doanh thu, bệnh phổ biến và hiệu suất bác sĩ'
    ]
  },
  {
    slug: 'chuyen-khoa',
    name: 'Phòng khám chuyên khoa',
    title: 'Phần mềm cho phòng khám chuyên khoa - Bonedoc',
    description: 'Mẫu bệnh án theo chuyên khoa, lịch hẹn, tái khám và chăm sóc người bệnh cho phòng khám nhi, sản, mắt, da liễu và các khoa khác.',
    intro: `Phòng khám chuyên khoa cần bệnh án đúng đặc thù của khoa mình, lịch tái khám đều đặn và liên lạc đúng lúc với người bệnh. Phần mềm có thư viện mẫu bệnh án dựng sẵn cho nhiều chuyên khoa và cho phép phòng khám tự chỉnh.

## Phần mềm làm được gì

Thư viện có 13 mẫu dựng sẵn, gồm nội tổng quát, nhi, sản phụ khoa, tai mũi họng, mắt, da liễu, tim mạch, nội tiết, cơ xương khớp và y học cổ truyền. Quản trị tạo hoặc sửa mẫu bằng trình dựng biểu mẫu, không cần lập trình. Sửa mẫu không làm đổi bệnh án đã lưu. Với các khoa cần minh họa, bác sĩ vẽ chú thích trên hình giải phẫu có sẵn.

Người bệnh nhận nhắc lịch và nhắc tái khám qua app, hoặc qua SMS khi chưa có app. Phòng khám gửi tin chăm sóc, và tin quảng cáo chỉ tới người đã đồng ý.

## Phần chưa có hoặc cần đăng ký

Mẫu dựng sẵn là điểm khởi đầu. Bác sĩ nên rà lại trường thông tin cho khớp quy trình của khoa. SMS thật cần đăng ký brandname và mẫu tin. Kết nối bảo hiểm y tế chạy mô phỏng cho đến khi đăng ký với cơ quan có thẩm quyền.

Xem nhóm [khám bệnh và kê đơn](/phan-mem/tinh-nang/kham-benh) để biết chi tiết.`,
    groups: ['tiep-don', 'kham-benh', 'cham-soc-khach-hang', 'tai-chinh'],
    bullets: [
      '13 mẫu bệnh án chuyên khoa dựng sẵn, tự tạo hoặc sửa mẫu không cần lập trình',
      'Vẽ chú thích trên hình giải phẫu có sẵn và lưu kèm bệnh án',
      'Lịch hẹn, nhắc tái khám qua app hoặc SMS',
      'Chiến dịch chăm sóc chỉ gửi người đã đồng ý, có chức năng từ chối',
      'Thu phí và báo cáo doanh thu theo dịch vụ, bác sĩ'
    ]
  },
  {
    slug: 'nha-khoa',
    name: 'Phòng khám nha khoa',
    title: 'Phần mềm cho phòng khám nha khoa, sơ đồ răng - Bonedoc',
    description: 'Sơ đồ răng FDI người lớn và trẻ em, mẫu bệnh án răng hàm mặt, lịch hẹn, tái khám và thu phí cho phòng khám nha khoa.',
    intro: `Nha khoa cần ghi tình trạng từng răng và theo dõi điều trị qua nhiều lần hẹn. Phần mềm có sơ đồ răng và mẫu bệnh án răng hàm mặt gắn trong hồ sơ khám.

## Phần mềm làm được gì

Sơ đồ răng theo hệ FDI có bản người lớn và trẻ em. Bác sĩ đánh dấu tình trạng từng răng, từng mặt răng và thủ thuật đã làm. Lịch sử thay đổi được giữ theo thời gian, và một ghi nhận bị vô hiệu phải kèm lý do. Sơ đồ lưu cùng bệnh án và in được.

Mẫu bệnh án theo chuyên khoa có mẫu răng hàm mặt, chỉnh được bằng trình dựng biểu mẫu. Phần còn lại giống mọi phòng khám khác: đặt lịch, nhắc tái khám, kê đơn, thu phí theo nhiều phương thức và xem báo cáo.

## Phần chưa có hoặc cần đăng ký

Phần mềm chưa có chức năng riêng cho chụp phim răng bằng máy chuyên dụng. Ảnh có thể đính kèm vào hồ sơ. Kết nối với máy chụp thật cần cấu hình riêng. SMS thật cần đăng ký brandname, hóa đơn điện tử cần tài khoản nhà cung cấp.

Bạn có thể xem sơ đồ răng trên dữ liệu mẫu tại trang [dùng thử](/phan-mem/dung-thu).`,
    groups: ['tiep-don', 'kham-benh', 'cham-soc-khach-hang', 'tai-chinh'],
    bullets: [
      'Sơ đồ răng FDI cho người lớn và trẻ em, đánh dấu theo từng răng và từng mặt',
      'Lịch sử sơ đồ theo thời gian, vô hiệu có ghi lý do, lưu kèm bệnh án và in được',
      'Mẫu bệnh án răng hàm mặt, chỉnh sửa không cần lập trình',
      'Lịch hẹn và nhắc tái khám qua app hoặc SMS',
      'Thu phí nhiều phương thức và báo cáo doanh thu'
    ]
  },
  {
    slug: 'chan-doan-hinh-anh',
    name: 'Chẩn đoán hình ảnh',
    title: 'Phần mềm chẩn đoán hình ảnh, gửi ca và đọc phim - Bonedoc',
    description: 'Gửi ca chụp cho đối tác, xem ảnh DICOM trên trình duyệt, đọc phim và nộp báo cáo theo mẫu. Kết nối máy chụp và PACS thật cần cấu hình.',
    intro: `Phòng khám có thể chỉ định chụp X-quang, siêu âm, CT, MRI và các loại khác, rồi gửi ca cho cơ sở chẩn đoán hình ảnh đối tác. Phần mềm quản lý đường đi của ca từ lúc chỉ định đến lúc nhận kết quả.

## Phần mềm làm được gì

Phòng khám gửi ca cho đối tác kèm ghi nhận đồng ý của người bệnh. Đối tác có tài khoản riêng, chỉ thấy ca giao cho mình và thông tin tối thiểu. Ảnh tải lên theo từng phần, có tiến độ và thử lại, được mã hóa khi lưu. Máy chủ đọc tiêu đề DICOM để đối chiếu họ tên và ngày sinh với hồ sơ.

Bác sĩ đọc phim xem ảnh trên trình duyệt, cuộn lát cắt, chỉnh độ sáng và tương phản, viết báo cáo theo mẫu từng loại chụp, rồi ký và nộp bằng tài khoản của mình. Kết quả nguy kịch bắt buộc ghi đã báo cho ai và lúc nào. Phòng khám nhận kết quả, trả ca về sửa nếu cần, và đối soát ca theo tháng.

## Phần chưa có hoặc cần cấu hình

Danh sách chờ chụp theo chuẩn DICOM MWL hiện là mô phỏng. Kết nối với máy chụp thật và hệ thống lưu trữ ảnh PACS thật cần cấu hình riêng. Trình xem chưa mở được ảnh nén JPEG 2000 và JPEG lossless. Một số định dạng DICOM hiếm không đối chiếu được người bệnh.

Xem nhóm [cổng đối tác](/phan-mem/tinh-nang/doi-tac).`,
    groups: ['xet-nghiem-cdha', 'doi-tac', 'app-nhan-vien', 'app-nguoi-benh'],
    bullets: [
      'Gửi ca chụp cho đối tác kèm ghi nhận đồng ý của người bệnh',
      'Tài khoản đối tác chỉ thấy ca được giao, tải ảnh theo phần và mã hóa khi lưu',
      'Trình xem DICOM trên trình duyệt, cuộn lát cắt, chỉnh sáng và tương phản',
      'Báo cáo đọc phim theo mẫu, bác sĩ ký và nộp bằng tài khoản, ghi nhận kết quả nguy kịch',
      'Đối soát ca theo tháng. PACS thật và máy chụp thật cần cấu hình riêng'
    ]
  },
  {
    slug: 'chuoi-nhieu-chi-nhanh',
    name: 'Chuỗi nhiều chi nhánh',
    title: 'Phần mềm cho chuỗi phòng khám nhiều chi nhánh - Bonedoc',
    description: 'Quản lý nhiều khu vực và chi nhánh, báo cáo hợp nhất, chuyển kho giữa chi nhánh và phân quyền dữ liệu theo khu vực.',
    intro: `Chuỗi phòng khám cần nhìn tổng thể mà vẫn để từng chi nhánh làm việc độc lập. Phần mềm tổ chức theo cấp: tổ chức, chi nhánh, rồi phòng hoặc khoa. Mỗi chi nhánh có thông tin pháp lý và giấy phép riêng.

## Phần mềm làm được gì

Phạm vi dữ liệu chia theo khu vực. Quản trị khu vực chỉ quản lý khu vực của mình. Chủ có thể lập nhóm khu vực dùng chung từng phần, như bệnh nhân, bệnh án, kho thuốc, nhân sự hoặc báo cáo. Việc chia sẻ không bắc cầu qua khu vực thứ ba.

Báo cáo hợp nhất nhiều chi nhánh có trong phạm vi được cấp: doanh thu, tồn kho, nhập xuất tồn, và xuất CSV. Kho chuyển hàng giữa chi nhánh theo quy trình: chi nhánh nhận tạo yêu cầu, chi nhánh gửi duyệt và xuất kho theo lô. Nhân sự có thể được gán làm ở nhiều chi nhánh.

Mọi thao tác nhạy cảm đều có nhật ký truy vết.

## Phần chưa có hoặc cần lưu ý

Điều chuyển nhân sự và lịch bác sĩ nhiều chi nhánh mới làm một phần. Mẫu sổ kho theo quy định cần đối chiếu với bộ phận dược hoặc pháp chế của chuỗi. Chấm công bằng máy thật cần cấu hình riêng.

Nếu chuỗi của bạn có cách tổ chức đặc thù, hãy thử trên dữ liệu mẫu tại trang [dùng thử](/phan-mem/dung-thu) và xem [bảng giá](/phan-mem/bang-gia).`,
    groups: ['quan-tri', 'nha-thuoc', 'nhan-su-luong', 'tai-chinh'],
    bullets: [
      'Cấu trúc tổ chức, chi nhánh, phòng hoặc khoa, mỗi chi nhánh có giấy phép riêng',
      'Phạm vi dữ liệu theo khu vực, chia sẻ từng phần giữa các khu vực',
      'Báo cáo hợp nhất nhiều chi nhánh trong phạm vi được cấp, xuất CSV',
      'Chuyển kho giữa chi nhánh có yêu cầu, duyệt và xuất theo lô',
      'Nhật ký thao tác và phân quyền theo vai trò'
    ]
  },
  {
    slug: 'nha-thuoc-giao-thuoc',
    name: 'Nhà thuốc và giao thuốc',
    title: 'Phần mềm nhà thuốc, kho theo lô và giao thuốc - Bonedoc',
    description: 'Kho thuốc theo lô FEFO, bán lẻ, giao thuốc tận nơi có mã nhận hàng và đối tác vận chuyển. Gửi SMS thật cần đăng ký brandname.',
    intro: `Nhà thuốc trong phòng khám hoặc đứng riêng cần kiểm soát lô và hạn dùng, và nếu giao thuốc tận nơi thì cần biết đơn đang ở đâu. Phần mềm xử lý cả hai phần này trên cùng một kho.

## Phần mềm làm được gì

Kho quản lý nhiều kho theo chi nhánh, nhập theo lô và hạn dùng, tra thẻ kho, kiểm kê. Khi phát thuốc, hệ thống gợi ý lô hết hạn trước xuất trước (FEFO), bỏ qua lô bị khóa hoặc hết hạn. Có cảnh báo tồn thấp và cận date, khóa lô khi có thu hồi, hủy thuốc và quản lý riêng thuốc kiểm soát đặc biệt. Bán lẻ không theo đơn dùng mã vạch.

Đơn giao thuốc đi qua các bước: đóng gói, gán người giao hoặc đối tác vận chuyển, nhận hàng với mã niêm phong, giao. Người nhận cung cấp mã nhận hàng 6 số. Người giao chụp ảnh xác nhận, có thể thu hộ và nộp tiền theo ca. Đơn giao không thành công được giao lại hoặc hoàn về kho.

Nhà thuốc đối tác mua buôn dùng cổng đối tác riêng, có bảng giá nhóm, hạn mức và công nợ.

## Phần cần đăng ký với nhà cung cấp

Gửi mã nhận hàng thật qua SMS cần đăng ký brandname, hoặc qua Zalo cần đăng ký với nhà cung cấp. Khi chưa có, mã chạy ở chế độ mô phỏng. Bảo quản lạnh mới có cảnh báo và xác nhận thùng lạnh, chưa ghi nhiệt độ. Đơn có thuốc kiểm soát đặc biệt bị chặn không cho giao.`,
    groups: ['nha-thuoc', 'giao-thuoc', 'doi-tac', 'tin-nhan-sms-email'],
    bullets: [
      'Kho theo lô và hạn dùng, gợi ý xuất theo FEFO, khóa lô khi thu hồi',
      'Bán lẻ bằng mã vạch, kiểm kê, cảnh báo tồn thấp và cận date',
      'Đơn giao thuốc có mã niêm phong, ảnh xác nhận và mã nhận hàng',
      'Giao bằng nhân viên hoặc đối tác vận chuyển, thu hộ và nộp tiền theo ca',
      'Nhà thuốc đối tác mua buôn có bảng giá, hạn mức và công nợ'
    ]
  }
];
