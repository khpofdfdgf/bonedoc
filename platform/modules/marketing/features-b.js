'use strict';

module.exports = {
  'nhan-su-luong': {
    title: 'Phần mềm nhân sự và tính lương phòng khám - Bonedoc',
    description: 'Hồ sơ nhân viên, xếp ca, chấm công, nghỉ phép, tăng ca, hoa hồng bác sĩ, bảng lương, bảo hiểm và thuế TNCN cho phòng khám nhiều cơ sở.',
    intro: `Phòng khám có nhiều chức danh, nhiều ca và nhiều cách tính thu nhập. Nhóm này gom phần việc nhân sự và lương vào cùng một nơi, để bảng công, hoa hồng và phiếu lương dùng chung một nguồn dữ liệu.

## Việc phần mềm làm được

**Hồ sơ và tổ chức.** Tạo hồ sơ nhân viên với mã tự sinh, giấy tờ, tài khoản nhận lương và tệp đính kèm. Phần mềm chặn trùng CCCD và mã số thuế, lưu lịch sử sửa, và nhập danh sách từ tệp CSV. Phòng ban có nhiều cấp, có sơ đồ tổ chức và lịch sử điều chuyển. Chứng chỉ hành nghề được nhắc theo mốc 90, 60, 30 và 7 ngày.

**Ca làm việc và lịch bác sĩ.** Cấu hình ca sáng, chiều, tối, ca qua đêm và ngày lễ. Xếp ca theo tuần hoặc tháng, sao chép từ kỳ trước, và báo xung đột như trùng ca hay thiếu giờ nghỉ giữa hai ca. Lịch bác sĩ là nguồn cho việc đặt hẹn: bác sĩ nghỉ phép hoặc hết hạn chứng chỉ thì không nhận lịch.

**Công, phép, tăng ca.** Bảng công tháng tổng hợp từ ca và log chấm công, hiện dòng bất thường để quản lý xử lý. Mọi điều chỉnh đều có lịch sử, và kỳ công có thể khóa kèm lý do. Nghỉ phép tính quỹ phép theo thâm niên. Tăng ca chỉ được tính khi đã duyệt.

**Lương.** Thành phần lương cấu hình được mà không cần sửa mã. Hoa hồng tính theo ca khám hoặc theo dịch vụ, cố định, theo phần trăm hoặc lũy tiến, và trừ ngược khi hoàn tiền. Có thưởng, trừ thưởng chuyên cần, tạm ứng với hạn mức, bảng kê bảo hiểm và tính thuế thu nhập cá nhân. Kỳ lương duyệt hai cấp và khóa sau khi chốt.



## Phần cần đăng ký với nhà cung cấp

- **Máy chấm công vân tay hoặc khuôn mặt:** đồng bộ log đang chạy mô phỏng. Muốn nối máy thật, cần làm việc với nhà cung cấp máy.
- **Hợp đồng và phiếu lương:** in dạng HTML, chưa sinh PDF. Mẫu hợp đồng nên để pháp chế duyệt trước khi dùng.
- **Thuế và hạch toán:** cách tính một số khoản cần kế toán xác nhận. Quyết toán thuế xuất CSV và XML mô phỏng. Bút toán lương cần có dịch vụ kế toán nhận.

## Dùng cùng các phần khác

Lịch bác sĩ nối với đặt hẹn và khám bệnh. Hoa hồng lấy từ doanh thu và hoàn tiền ở thu ngân. Với [chuỗi nhiều chi nhánh](/phan-mem/giai-phap/chuoi-nhieu-chi-nhanh), quyền xem dữ liệu nhân sự chia theo khu vực. Xem thêm [phần quản trị](/phan-mem/tinh-nang/quan-tri) và [bảng giá](/phan-mem/bang-gia), hoặc [dùng thử](/phan-mem/dung-thu).`
  },

  'cham-soc-khach-hang': {
    title: 'Phần mềm chăm sóc khách hàng phòng khám - Bonedoc',
    description: 'Phân nhóm khách, nhắc tái khám, voucher, tích điểm, khảo sát NPS, xử lý khiếu nại và quản lý đồng ý nhận tin cho phòng khám.',
    intro: `Giữ liên lạc với người bệnh là việc lặp lại mỗi ngày: nhắc tái khám, chúc sinh nhật, tặng ưu đãi, nghe phản hồi. Nhóm này giúp làm việc đó có hệ thống, và tôn trọng người từ chối nhận tin.

## Việc phần mềm làm được

**Phân nhóm và hồ sơ chăm sóc.** Tạo nhóm khách tĩnh (chọn tay) hoặc nhóm động theo điều kiện như tuổi, giới tính, khu vực, dịch vụ đã dùng, số lần khám và chi tiêu. Nhóm động cập nhật mỗi ngày. Mỗi lần gọi, nhắn, ghi chú hay khiếu nại được lưu vào dòng thời gian của khách, kèm người phụ trách và nhiệm vụ có hạn xử lý. Quá hạn thì có cảnh báo.

**Nhắc lịch và chúc mừng.** Nhắc tái khám tự hủy khi khách đã đến khám và không gửi trùng. Chúc sinh nhật mỗi năm một lần kèm mã ưu đãi, chỉ gửi cho khách đã đồng ý.

**Ưu đãi và hạng thành viên.** Tạo chương trình giảm giá, voucher dùng một lần hoặc nhiều lần, giới hạn số lượt. Thu ngân kiểm tra và ghi mức giảm lên hóa đơn, hoàn lượt khi hủy. Thẻ thành viên chia hạng, tự nâng hạng và lưu lịch sử đổi hạng. Điểm tích theo hóa đơn, đổi lấy ưu đãi, thu hồi khi hoàn phiếu, hết hạn sau 12 tháng và báo trước 30 ngày.



**Tin nhắn hàng loạt và sự đồng ý.** Chiến dịch gửi theo mẫu có tên khách, ngày khám, chi nhánh. Phần mềm tôn trọng khách từ chối, khung giờ và giới hạn mỗi ngày. Sự đồng ý và rút đồng ý được ghi nhật ký không sửa được, và khách chưa đồng ý bị chặn gửi. Đây là chức năng cụ thể giúp việc gửi tin phù hợp quy định về bảo vệ dữ liệu cá nhân và về tin nhắn rác.

## Phần cần đăng ký với nhà cung cấp

- **SMS brandname và Zalo OA/ZNS:** hiện kênh gửi chạy mô phỏng. Gửi thật cần đăng ký với nhà mạng hoặc Zalo.
- **Trang khảo sát công khai** qua liên kết hoặc mã QR cần có trang để người bệnh mở. Phần này đang làm một phần.
- **Mã QR cho thẻ thành viên** chưa tự sinh ảnh. Tra cứu theo số thẻ, kể cả bằng máy quét nhập như bàn phím.

## Dùng cùng các phần khác

Voucher và điểm áp dụng ở thu ngân. Nhắc tái khám lấy ngày từ phiếu khám. Khách dùng [app cho người bệnh](/phan-mem/tinh-nang/app-nguoi-benh) có thêm kênh nhận thông báo. Chi phí xem ở [bảng giá](/phan-mem/bang-gia).`
  },

  'quan-tri': {
    title: 'Phần mềm quản trị phòng khám, báo cáo, bảo mật - Bonedoc',
    description: 'Dashboard điều hành, báo cáo doanh thu, bệnh phổ biến, phân quyền, nhật ký thao tác, sao lưu, API mở và quyền dữ liệu cá nhân.',
    intro: `Chủ phòng khám và quản lý cần thấy số liệu, kiểm soát ai làm gì và giữ dữ liệu an toàn. Nhóm này gồm báo cáo, tài khoản, phân quyền, cấu hình và các kết nối với bên ngoài.

## Việc phần mềm làm được

**Nhiều chi nhánh.** Tổ chức theo chi nhánh thuộc khu vực. Thêm chi nhánh không cần cài lại. Dữ liệu khách, báo cáo và nhật ký lọc theo phạm vi khu vực của người xem. Admin khu vực chỉ thấy khu vực mình. Có báo cáo hợp nhất nhiều chi nhánh trong phạm vi được cấp.

**Dashboard và báo cáo.** Dashboard cho quản lý tự làm mới mỗi 60 giây: lượt khám, doanh thu, bệnh phổ biến, hiệu suất bác sĩ. Báo cáo doanh thu theo ngày, hình thức thanh toán và ca thu ngân, đối chiếu với phiếu thu, xuất CSV. Thống kê bệnh theo mã ICD-10 có xu hướng, phân theo giới, tuổi, khu vực.

**Tài khoản và phân quyền.** Tạo, khóa, vô hiệu hóa tài khoản thay vì xóa. Khóa sau 5 lần sai mật khẩu. Hỗ trợ xác thực hai lớp bằng ứng dụng tạo mã. Nhân viên đăng nhập bằng tên, email hoặc số điện thoại, vẫn kèm mã phòng khám. Vai trò và quyền chi tiết chặn cả menu lẫn API.

**An toàn dữ liệu.** Nhật ký thao tác chỉ xem, không sửa được. Hệ thống quét nhật ký để cảnh báo đăng nhập sai nhiều, IP lạ, xem quá nhiều hồ sơ trong thời gian ngắn hoặc xuất dữ liệu lớn. Sự cố có đồng hồ 72 giờ và mẫu báo cáo. Yêu cầu của chủ thể dữ liệu (xem, sửa, xuất, rút đồng ý) có hạn xử lý và người phụ trách. Sao lưu được mã hóa, kiểm tra toàn vẹn và có diễn tập phục hồi theo quý.

**Cấu hình và kết nối.** API mở dùng khóa riêng, có phạm vi, giới hạn tốc độ, OpenAPI, webhook ký số và nhật ký gọi.

## Phần cần đăng ký với nhà cung cấp

- **Zalo OA, ZNS, cổng thanh toán, hóa đơn điện tử:** đang chạy mô phỏng. Dùng thật cần đăng ký với từng nhà cung cấp.
- **BHYT và cổng giám định:** kiểm tra thẻ, dựng bảng kê và gửi hồ sơ chạy mô phỏng. Kết nối thật cần đăng ký cổng và lược đồ chính thức.
- **Gửi báo cáo qua email** cần cấu hình SMTP. Báo cáo xuất CSV hoặc HTML, chưa phải PDF hay Excel.
- **Sao lưu:** chưa có phục hồi theo thời điểm. Sao lưu hằng giờ cần lịch của hệ điều hành.

## Dùng cùng các phần khác

Báo cáo lấy dữ liệu từ khám, thu ngân và kho. Chấm công và lương nằm ở [nhóm nhân sự](/phan-mem/tinh-nang/nhan-su-luong). Xem [giải pháp cho chuỗi nhiều chi nhánh](/phan-mem/giai-phap/chuoi-nhieu-chi-nhanh), [hỏi đáp](/phan-mem/hoi-dap) hoặc [dùng thử](/phan-mem/dung-thu).`
  },

  'giao-thuoc': {
    title: 'Phần mềm giao thuốc tận nơi cho nhà thuốc - Bonedoc',
    description: 'Điều phối đơn giao thuốc, xác nhận bằng mã 6 số, ảnh và chữ ký, thu hộ, giao lại, hoàn kho và báo cáo giao hàng cho phòng khám, nhà thuốc.',
    intro: `Giao thuốc cần biết ai đang giữ đơn, đã giao chưa, và tiền thu hộ về đâu. Nhóm này theo dõi đơn từ lúc dược đóng gói đến lúc người bệnh nhận, hoặc thuốc về lại kho.

## Việc phần mềm làm được

**Vòng đời đơn.** Đơn đi qua các bước đã đóng gói, đã gán, đang giao, đã giao hoặc thất bại. Đơn chưa đi có thể hủy, đơn thất bại có thể giao lại hoặc hoàn kho. Dòng thời gian của đơn chỉ thêm, không sửa hay xóa được.

**Điều phối.** Màn hình điều phối hiện đơn theo trạng thái, có tìm kiếm và thống kê. Điều phối gán người giao trong phạm vi chi nhánh, đổi người giao khi chưa nhận hàng, đặt giờ hẹn và đánh dấu đơn quá hạn.

**Người giao trên điện thoại.** Màn hình tối ưu cho điện thoại: danh sách đơn, gọi điện, chỉ đường bằng bản đồ theo địa chỉ, nhận hàng với mã niêm phong, chụp ảnh, ký tên, báo thất bại và thu hộ. Đơn cần giữ lạnh hiện cảnh báo 2-8 °C và người giao phải xác nhận có thùng lạnh.

**Xác nhận giao.** Người nhận đọc mã 6 số cho người giao. Mã chỉ lưu dạng băm, có hạn dùng và giới hạn nhập sai. Người giao chụp ảnh gói hàng hoặc nơi nhận, ghi tên và quan hệ của người nhận, và phải báo người nhận về việc chụp ảnh. Nếu người nhận từ chối, đơn giao bằng mã và chữ ký, ghi rõ lý do.

**Giao lại, hoàn kho và thu hộ.** Số lần giao lại mặc định 3, chỉnh được. Hết lần thì chỉ còn hoàn kho. Người giao tạo phiếu nộp tiền thu hộ theo khoảng ngày, không nộp trùng đơn.

**Bảo vệ dữ liệu giao hàng.** Ảnh và chữ ký được mã hóa, tự xóa theo thời hạn lưu cấu hình. Mỗi lần xem ảnh được ghi nhật ký. Báo cáo gồm tổng đơn, tỷ lệ thành công, thời gian giao trung bình và tiền thu hộ.

## Phần cần đăng ký với nhà cung cấp

- **Gửi mã nhận hàng qua SMS hoặc Zalo:** chạy mô phỏng khi chưa kết nối. Gửi thật cần đăng ký SMS brandname hoặc Zalo ZNS.
- **Thuốc kiểm soát đặc biệt:** đơn có thuốc gây nghiện, hướng thần, tiền chất bị chặn giao. Với đơn bán lẻ hoặc đơn của đối tác, việc kiểm tra cần module dược cung cấp thông tin thành phần.
- **Hiệu lực đơn thuốc:** phần mềm chặn đơn quá hạn và đơn chưa xuất thuốc. Số ngày hiệu lực nên được dược hoặc pháp chế xác nhận.

## Dùng cùng các phần khác

Đơn lấy từ kho và đơn thuốc của dược, tiền thu hộ được thu ngân xác nhận. Xem [giải pháp nhà thuốc giao thuốc](/phan-mem/giai-phap/nha-thuoc-giao-thuoc), [bảng giá](/phan-mem/bang-gia) hoặc [dùng thử](/phan-mem/dung-thu).`
  },

  'app-nguoi-benh': {
    title: 'Ứng dụng người bệnh: đặt khám, hồ sơ, nhắc thuốc - Bonedoc',
    description: 'Người bệnh đăng nhập bằng SĐT hoặc email, đặt khám online, xem hồ sơ và kết quả, quản lý thuốc, hồ sơ người nhà và quyết định chia sẻ dữ liệu.',
    intro: `Người bệnh mở app trên điện thoại để đặt lịch, xem kết quả và theo dõi thuốc, không cần cài từ cửa hàng ứng dụng. Họ cũng tự quyết định phòng khám nào được xem dữ liệu của mình.

## Việc phần mềm làm được

**Tài khoản.** Đăng nhập bằng số điện thoại hoặc email, nhận mã hoặc dùng mật khẩu. Việc nhạy cảm như xuất dữ liệu hay xóa tài khoản cần xác nhận lại bằng mã mới. Một tài khoản quản lý được tối đa 10 hồ sơ, gồm con, bố mẹ, vợ hoặc chồng.

**Liên kết với phòng khám.** Có hai cách. Bệnh nhân nhập mã QR in trên phiếu hoặc đơn thuốc, rồi xác minh bằng mã gửi tới số điện thoại phòng khám đang lưu. Hoặc tiếp tân đối chiếu giấy tờ và bệnh nhân đồng ý trên app. Bệnh nhân hủy liên kết, xuất dữ liệu hoặc xóa tài khoản bất cứ lúc nào. Bệnh án tại phòng khám vẫn được giữ theo nghĩa vụ lưu trữ.

**Đặt khám và hồ sơ.** Chọn chi nhánh, bác sĩ, ngày và giờ trống, khai lý do khám. Hồ sơ khám gồm chẩn đoán, lời dặn, đơn thuốc, dịch vụ, giấy tờ đã ký và phiếu thu từ các phòng khám đã liên kết.

**Kết quả và thuốc.** Phòng khám chọn chính sách phát hành: tự hiện sau một số giờ khi kết quả đã duyệt, hoặc nhân viên phát hành tay. Kết quả nguy kịch chỉ hiện sau khi bác sĩ xác nhận đã báo bệnh nhân. App liệt kê thuốc từ các đơn còn hạn, cho thêm thuốc tự khai, gợi ý lịch uống và tải lịch nhắc. App không bán thuốc kê đơn.

**Quyền kiểm soát dữ liệu.** Bệnh nhân bật chia sẻ tóm tắt khi đang khám, duyệt yêu cầu xem hồ sơ đầy đủ, và xem nhật ký ai đã xem hồ sơ của mình. Trường hợp khẩn cấp cần quyền đặc biệt và lý do, bệnh nhân được báo ngay.

## Phần cần đăng ký với nhà cung cấp

- **Mã OTP qua SMS hoặc Zalo:** đang chạy mô phỏng, mã hiện trên màn hình khi chạy thử. Gửi thật cần hợp đồng SMS brandname hoặc Zalo ZBS.
- **Zalo OA:** cần OA đã xác thực, token và mẫu tin được Zalo duyệt. Hiện chạy chế độ mô phỏng.
- **Điều khoản và văn bản đồng ý:** là bản nháp, cần luật sư duyệt trước khi dùng thật.
- **Cài app và nhắc thuốc:** app là PWA, cài từ trình duyệt. Chưa có thông báo đẩy. Chưa có sổ tiêm chủng. Phần quét QR bằng camera cần kiểm tra trên thiết bị của bạn.

## Dùng cùng các phần khác

Chatbot Zalo OA nhận đặt lịch nhưng không gửi chẩn đoán hay kết quả. App lấy lịch, kết quả và đơn thuốc từ phần mềm phòng khám. Nhắc tái khám nằm ở [chăm sóc khách hàng](/phan-mem/tinh-nang/cham-soc-khach-hang). Xem [hỏi đáp](/phan-mem/hoi-dap) hoặc [dùng thử](/phan-mem/dung-thu).`
  }
};
