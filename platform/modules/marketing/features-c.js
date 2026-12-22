'use strict';
// Nội dung trang tính năng: doi-tac, app-nhan-vien, trang-web, tin-nhan-sms-email.
module.exports = {
  'doi-tac': {
    title: 'Cổng đối tác: chuyển tuyến, hoa hồng, bán buôn - Bonedoc',
    description: 'Quản lý đối tác bảo hiểm, xét nghiệm, chẩn đoán hình ảnh, vận chuyển và bên mua thuốc. Mỗi đối tác chỉ thấy phần của mình.',
    intro: `Phòng khám làm việc với nhiều bên ngoài: công ty bảo hiểm, phòng xét nghiệm, cơ sở chẩn đoán hình ảnh, bệnh viện nhận chuyển tuyến, đơn vị vận chuyển và nhà thuốc mua thuốc. Nhóm tính năng này gom các bên đó vào một chỗ, mỗi bên có hồ sơ, hợp đồng và quyền truy cập riêng.

## Hồ sơ, hợp đồng và hoa hồng

Mỗi đối tác có hồ sơ theo loại. Hợp đồng ghi số hợp đồng, thời hạn, phạm vi dịch vụ, bảng giá và chiết khấu. Quy tắc hoa hồng tính theo phần trăm hoặc số tiền cố định, theo loại dịch vụ hoặc theo bậc doanh số, rồi dùng để đối soát cuối kỳ.

Khi cần chuyển người bệnh sang bệnh viện hoặc cơ sở khác, bác sĩ lập giấy chuyển tuyến kèm tóm tắt bệnh án, chẩn đoán và lý do chuyển.

## Tài khoản đối tác và app trên điện thoại

Đối tác có tài khoản riêng, chỉ thấy dữ liệu giao cho mình. Với đối tác chẩn đoán hình ảnh, app trong trình duyệt điện thoại có màn hình ca chụp và màn hình đọc phim, theo vị trí của từng người (tiếp nhận, kỹ thuật viên, bác sĩ đọc phim). Đối tác cũng có thể nhận thông báo đẩy, chỉ gửi tới người được chọn.

Với nhà thuốc đối tác mua thuốc, phần mềm có kho bán buôn riêng, bảng giá theo nhóm, chiết khấu theo số lượng, hạn mức và công nợ. Đơn được xuất kho theo lô hết hạn trước xuất trước. Nhà thuốc đặt hàng qua app Mua thuốc và xem công nợ của chính mình.

## Phần cần đăng ký với nhà cung cấp

Phần bảo hiểm mới làm một phần. Phần mềm quản lý công ty bảo hiểm, gói bảo hiểm, tỷ lệ đồng chi trả, hạn mức và tách phần bảo hiểm với phần tự trả theo từng lượt khám. Kết nối trực tiếp với hệ thống của công ty bảo hiểm chưa có, cần thỏa thuận riêng với từng bên.

Kết nối với máy chụp và hệ thống lưu trữ ảnh thật của đối tác cũng cần cấu hình riêng. Xem thêm nhóm [xét nghiệm và chẩn đoán hình ảnh](/phan-mem/tinh-nang/xet-nghiem-cdha) và [giải pháp cho cơ sở chẩn đoán hình ảnh](/phan-mem/giai-phap/chan-doan-hinh-anh).

Muốn xem thử với dữ liệu mẫu, vào trang [dùng thử](/phan-mem/dung-thu).`
  },

  'app-nhan-vien': {
    title: 'App nhân viên trên điện thoại cho phòng khám - Bonedoc',
    description: 'App theo vai trò cho tiếp tân, bác sĩ, điều dưỡng, kỹ thuật viên, dược sĩ và quản lý. Cài từ trình duyệt, vẫn ghi nhận khi mất mạng.',
    intro: `Nhân viên phòng khám thường làm việc đứng, đi lại giữa các phòng. App nhân viên chạy trên điện thoại và máy tính bảng, mở bằng trình duyệt, dùng chung tài khoản, xác thực hai lớp và mật khẩu với bản máy tính.

## Mỗi vai trò một màn hình

Mỗi người chỉ thấy phần việc của mình:

- **Tiếp tân:** quét mã QR của lịch hẹn, mã bệnh nhân hoặc căn cước để check-in, có ô xác nhận đã đối chiếu giấy tờ.
- **Bác sĩ:** hàng chờ, thông tin nhanh về dị ứng, kết quả mới, xác nhận kết quả nguy kịch, xem ảnh chẩn đoán hình ảnh.
- **Điều dưỡng:** danh sách người đã check-in, nhập sinh hiệu, nhìn thấy ngay ai chưa được đo.
- **Kỹ thuật viên xét nghiệm:** lấy mẫu, in mã vạch, nhập kết quả theo từng bước.
- **Dược sĩ:** đơn chờ phát, lô gợi ý theo hạn dùng, quét mã vạch thuốc, kể cả mã GS1 trên hộp thuốc.
- **Quản lý:** số liệu trong ngày, việc chờ duyệt gom một chỗ, cảnh báo tồn kho và kết quả nguy kịch chưa ai xác nhận.

## Cài vào màn hình chính và làm việc khi mất mạng

App cài vào màn hình chính như một ứng dụng thường (PWA), không cần cửa hàng ứng dụng. Camera điện thoại dùng làm máy quét mã. Khi mất mạng, một số thao tác được lưu tạm trên máy ở dạng mã hóa, rồi gửi lại khi có mạng. Thao tác cần mạng, như đặt hàng cho đối tác, sẽ hỏi lại thay vì lưu ngầm.

Thông báo đẩy dùng nội dung trung tính, không ghi thông tin sức khỏe trên màn hình khóa. Với máy dùng chung, đăng xuất sẽ ngừng thông báo cho người đó.

## Phần cần lưu ý

App chưa có trên Google Play hoặc App Store, vì cần tài khoản nhà phát triển của chủ phần mềm. Hiện cài từ trình duyệt. Xem thêm [cổng đối tác](/phan-mem/tinh-nang/doi-tac) và [hướng dẫn](/huong-dan).`
  },

  'trang-web': {
    title: 'Trang web phòng khám và đăng ký dùng thử - Bonedoc',
    description: 'Mỗi phòng khám có trang web riêng để giới thiệu dịch vụ, chi nhánh và nhận đặt lịch. Có trang tải app và đăng ký dùng thử phần mềm.',
    intro: `Phần mềm tạo sẵn một trang web công khai cho từng phòng khám, và một nhóm trang để người quan tâm tìm hiểu, đăng ký dùng thử. Chủ phòng khám tự soạn và xuất bản, không cần thuê dựng trang riêng.

## Trang web của phòng khám

Trang web phòng khám có trang chủ giới thiệu, dịch vụ nổi bật, chi nhánh và giờ làm việc, trang dịch vụ kèm bảng giá, trang bác sĩ và trang liên hệ. Người bệnh bấm nút đặt lịch khám hoặc tải app ngay trên trang.

Người có quyền quản lý trang soạn thông tin chung, chọn nhóm dịch vụ cần ẩn và tải ảnh: logo, ảnh bìa, thư viện ảnh, ảnh người hành nghề. Tệp ảnh được kiểm tra định dạng và dung lượng trước khi dùng. Trang công khai trả cùng một kết quả cho mã không tồn tại và phòng khám bị khóa, nên không lộ thông tin trạng thái.

Khối tin và ưu đãi chỉ xuất bản khi nhập số và ngày giấy xác nhận nội dung quảng cáo. Căn cứ pháp lý của phần này vẫn chờ luật sư xác nhận.

## Tải app và đăng ký dùng thử

Trang tải app có mã QR mở thẳng app người bệnh và hướng dẫn cài theo từng loại điện thoại. App cài từ trình duyệt dạng PWA. App trên Google Play và App Store chưa có, vì cần tài khoản nhà phát triển của chủ phần mềm.

Phòng khám muốn thử điền biểu mẫu đăng ký dùng thử. Ô đồng ý không được tích sẵn. Quản trị hệ thống xem danh sách đăng ký, đổi trạng thái, ghi chú và tạo phòng khám thử.

## Phần chưa hoàn tất

Trang web giới thiệu phần mềm đang hoàn thiện. Trang này cần thông tin doanh nghiệp thật của đơn vị cung cấp và điều khoản, chính sách do luật sư duyệt, nên các mục đó có thể chưa đầy đủ. Xem [bảng giá](/phan-mem/bang-gia), [dùng thử](/phan-mem/dung-thu) và [hỏi đáp](/phan-mem/hoi-dap).`
  },

  'tin-nhan-sms-email': {
    title: 'Tin nhắn SMS, email và thông báo cho phòng khám - Bonedoc',
    description: 'Nhắc lịch, mã xác thực và tin chăm sóc qua app, SMS và email. Có nhật ký, giới hạn gửi và chức năng từ chối nhận tin quảng cáo.',
    intro: `Phòng khám cần nhắn cho người bệnh: nhắc lịch hẹn, báo sắp đến lượt, gửi mã xác thực, nhắc tái khám. Phần mềm gom các kênh vào cổng gửi chung và ghi lại mọi tin đã gửi.

## Các kênh và cách chọn

Mặc định, người bệnh đã cài app sẽ nhận tin trong app trước. Người chưa có app nhận SMS. Chủ hoặc quản lý có thể đổi sang chỉ app hoặc chỉ SMS cho cả phòng khám. Thông báo đẩy dùng câu trung tính, không ghi nội dung sức khỏe, và có giờ yên tĩnh buổi tối.

Tin SMS dùng 12 mẫu không dấu, không chứa thông tin sức khỏe. Phần mềm giới hạn số tin theo số điện thoại, địa chỉ mạng và phòng khám để tránh bị lạm dụng. Nhật ký lưu số đã băm và che, số đoạn tin, trạng thái và cước. Chủ phòng khám xem được số tin của chính mình trong tháng.

## Tin quảng cáo và quyền từ chối

Chiến dịch quảng cáo chỉ gửi cho người đã đồng ý, có ghi nguồn và bằng chứng, chưa từ chối. Tin có tiền tố quảng cáo và chỉ gửi trong khung giờ cho phép. Người bệnh có thể ngừng nhận tin khuyến mãi từng phòng khám ngay trong app, và dưới tin có chức năng từ chối nhận tin. Cách làm này nhằm phù hợp quy định về tin nhắn rác, thư rác.

## Phần cần đăng ký với nhà cung cấp

Gửi SMS thật cần đăng ký brandname và mẫu tin với nhà cung cấp, cùng tài khoản và khóa kết nối. Gửi email thật cần tài khoản SMTP hoặc dịch vụ gửi thư, và tên miền gửi có SPF, DKIM, DMARC. Cả hai phần này chưa được thử với nhà cung cấp thật.

Khi chưa cấu hình, cổng chạy ở chế độ mô phỏng: tin được ghi nhận nhưng không tới người nhận. Trang quản trị hệ thống cho biết đang chạy thật hay mô phỏng và còn thiếu thiết lập nào. Kênh Zalo hiện cũng chạy mô phỏng khi chưa đăng ký.

Hóa đơn dịch vụ SMS hằng tháng còn chờ chủ phần mềm chốt đơn giá. Thông báo đẩy trên điện thoại thật chưa được kiểm thử đầy đủ. Xem thêm [chăm sóc khách hàng](/phan-mem/tinh-nang/cham-soc-khach-hang).`
  }
};
