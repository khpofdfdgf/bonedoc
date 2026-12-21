// Văn bản đồng ý chia sẻ tóm tắt sức khỏe giữa các phòng khám (có phiên bản). BẢN NHÁP, CẦN LUẬT SƯ/PHÁP CHẾ DUYỆT trước khi chạy thật.
// Ghi đè bằng khóa pháp lý patient_share.consent_text và patient_share.consent_text_version (xem docs/legal-keys/wave3_cs.json).
exports.VERSION = '0.1-nhap';
exports.TITLE = 'Đồng ý chia sẻ tóm tắt sức khỏe giữa các phòng khám';
exports.TEXT = `ĐỒNG Ý CHIA SẺ TÓM TẮT SỨC KHỎE GIỮA CÁC PHÒNG KHÁM (BẢN NHÁP, CẦN LUẬT SƯ DUYỆT)

1. Nội dung. Khi bạn bật, phòng khám bạn đang khám được xem BẢN TÓM TẮT do các phòng khám khác mà bạn đã liên kết trên app cung cấp: dị ứng, tiền sử bệnh, bệnh mạn tính, thuốc đang dùng, tiêm chủng. Bạn chọn được từng mục và từng phòng khám cung cấp.
2. Mục đích. Giúp bác sĩ khám an toàn hơn (tránh kê thuốc gây dị ứng, trùng thuốc, tương tác thuốc). Không dùng cho quảng cáo hay mục đích khác.
3. Khi nào có hiệu lực. Chỉ trong lúc bạn đang có lượt khám mở ở phòng khám xem (đang chờ, đang khám, hoặc vừa khám xong không quá 24 giờ). Hết thời gian đó phòng khám không còn xem được.
4. Hồ sơ đầy đủ. Muốn xem hồ sơ khám đầy đủ, bác sĩ phải xin riêng; bạn duyệt từng lần (cần xác nhận lại bằng mã OTP) và quyền xem chỉ kéo dài 4 giờ.
5. Khẩn cấp. Khi tính mạng hoặc sức khỏe bạn bị đe dọa và không thể xin phép, bác sĩ có quyền truy cập khẩn cấp phải ghi lý do; việc này được ghi nhật ký mức cao và báo ngay cho bạn.
6. Không chia tiếp. Dữ liệu phòng khám xem lấy từ phòng khám khác không được chia sẻ tiếp cho phòng khám thứ ba.
7. Minh bạch. Mỗi lần xem đều được ghi: ai xem, phòng khám nào, mục nào, căn cứ gì; bạn xem được ở mục "Ai đã xem hồ sơ" và nhận thông báo.
8. Rút lại. Bạn rút đồng ý bất cứ lúc nào, không cần mã OTP. Việc rút có hiệu lực ngay; thông tin phòng khám đã nhập vào bệnh án của mình trước đó vẫn do phòng khám đó lưu theo quy định về hồ sơ bệnh án.
Căn cứ: Luật Bảo vệ dữ liệu cá nhân 91/2025/QH15 (dữ liệu sức khỏe là dữ liệu nhạy cảm, đồng ý rõ ràng theo từng mục đích), Luật Khám bệnh, chữa bệnh 15/2023/QH15. Mốc luật chưa đối chiếu văn bản gốc.`;
exports.SCOPES = [
  { key: 'allergy', label: 'Dị ứng' },
  { key: 'history', label: 'Tiền sử bệnh' },
  { key: 'chronic', label: 'Bệnh mạn tính' },
  { key: 'meds', label: 'Thuốc đang dùng' },
  { key: 'vaccines', label: 'Tiêm chủng' },
];
