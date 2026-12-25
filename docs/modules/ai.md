# Mô-đun AI + RAG + MCP

Mã: `platform/modules/ai.js`, `platform/modules/ai/{lib,rag,providers}.js`, `modules/ai.js`.
Giao diện: `/platform` > **AI & RAG**, `/quan-ly#ai` (nhân viên), `/app#ai` (bệnh nhân).

## Kiến trúc

- **Nhà cung cấp**: Gemini, Groq, OpenAI (ChatGPT), xAI (Grok), mô phỏng. Nhiều khóa xoay vòng; khóa lỗi 429/5xx nghỉ 60 giây.
- **RAG**: SQLite FTS5, không cần máy chủ vector. Tri thức y khoa dùng chung toàn nền tảng; tri thức riêng từng phòng khám cho hành chính, doanh thu, nhân sự.
- **Internet**: tìm web và đọc trang công khai, chặn địa chỉ nội bộ, bỏ số điện thoại/email/ngày trong truy vấn. Nội dung web chỉ là dữ liệu, không phải chỉ dẫn.
- **Hội thoại**: lưu trong `platform.db`, mã hóa nội dung. Nhân viên chỉ thấy cuộc của mình; bệnh nhân chỉ thấy cuộc của tài khoản mình. Ngôn ngữ lưu theo cuộc (`vi`, `en`, `zh`, `ko`, `ja`, `fr`).
- **Giao diện chat**: ba bề mặt dùng chung trong `web/src/ai/`: popup bên phải (`AiPopup`), toàn màn hình kiểu Gemini (`AiChatSurface variant=gemini`), song song AI + bác sĩ (`variant=split`). Có lịch sử, gợi ý, nguồn và xác nhận việc ghi.
- **Giọng nói**: Web Speech API của trình duyệt, locale theo ngôn ngữ đang chọn. Nút micro để nhập bằng giọng; chế độ voice tự đọc câu trả lời. Không cần khóa API. Chrome/Edge có thể cần mạng; trình duyệt quyết định nơi xử lý âm thanh.
- **Nhắn bác sĩ**: bảng `doctor_conversations` và `doctor_messages` trong `platform.db`; tên và nội dung mã hóa. Bệnh nhân chỉ nhắn bác sĩ của phòng khám đã liên kết. Bác sĩ chỉ thấy cuộc của mình; quản lý/quản trị/chủ phòng khám xem toàn bộ. Hỗ trợ đã đọc và đóng cuộc.
- **Công cụ**: AI gọi công cụ theo quyền. Việc ghi dữ liệu/đặt lịch tạo yêu cầu chờ xác nhận 5 phút.
- **MCP**: endpoint JSON-RPC `POST /api/platform/ai/mcp`, token Bearer. Công cụ: `knowledge_search`, `knowledge_add`, `web_search`.

## Vai trò

| Vai trò | Quyền AI |
|---|---|
| Bác sĩ | Tra bệnh nhân trong phạm vi, bệnh án, thuốc, việc hôm nay, thêm tri thức y khoa |
| Dược sĩ | Thuốc, đơn chờ phát, thêm tri thức y khoa |
| Kỹ thuật viên | Chỉ định, kết quả, việc hôm nay; không tra toàn bộ bệnh án |
| Tiếp tân | Lịch hẹn, thông tin hành chính; không thấy chẩn đoán |
| Quản lý / kế toán / nhân sự | Tri thức theo nhóm; không mặc nhiên có quyền bệnh án |
| Bệnh nhân | Chỉ dữ liệu hồ sơ đang chọn: lịch, thuốc, kết quả đã phát hành |

Tri thức toàn nền tảng chỉ nhận nhóm **Y khoa**, do chủ/quản trị/quản lý/bác sĩ/dược sĩ thêm. Tri thức doanh thu, nhân sự chỉ ở phòng khám.

## An toàn

- Không gửi họ tên, SĐT, CCCD, địa chỉ, ngày sinh của bệnh nhân cho nhà cung cấp AI.
- `patient_context = 0` chặn mọi công cụ đọc dữ liệu bệnh nhân.
- Không chẩn đoán, kê đơn, đổi liều; triệu chứng nặng phải khuyên đi cấp cứu.
- Mọi truy vấn bệnh nhân đi qua `q.scope` (khu vực) và vai trò. Đối tác không dùng được AI.
- `AI_ALLOW_LOCAL=1` (không chạy thật) chỉ để kiểm thử nhà cung cấp cục bộ; nhà cung cấp phải là https.
- Bản free của Gemini có thể dùng nội dung để cải tiến sản phẩm. Không đưa dữ liệu định danh bệnh nhân lên bản free.

## API chính

| API | Dùng |
|---|---|
| `GET /api/platform/ai/status` | Trạng thái nhà cung cấp, tri thức |
| `POST /api/platform/ai/providers` | Thêm khóa (nhiều khóa để xoay) |
| `PUT /api/platform/ai/settings` | Internet, dữ liệu bệnh nhân, hạn mức, system prompt |
| `GET|POST /api/platform/ai/knowledge` | Tri thức toàn nền tảng |
| `POST /api/platform/ai/mcp-tokens` | Tạo token MCP (chỉ hiện một lần) |
| `POST /api/ai/chat` | Chat nhân viên, nhận `language` |
| `POST /api/ai/confirm` | Xác nhận việc AI đề nghị |
| `GET /api/ai/doctor/conversations` | Hộp thư bác sĩ / quản lý |
| `POST /api/ai/doctor/conversations/:id/messages` | Bác sĩ phụ trách trả lời |
| `POST /api/patient/ai/chat` | Chat bệnh nhân, nhận `language` |
| `POST /api/patient/ai/confirm` | Xác nhận đặt/hủy lịch |
| `GET /api/patient/doctor-chat/doctors` | Bác sĩ của các phòng khám đã liên kết |
| `POST /api/patient/doctor-chat/conversations` | Mở hội thoại với bác sĩ |
| `POST /api/patient/doctor-chat/conversations/:id/messages` | Bệnh nhân gửi tin |

Kiểm thử: `tests/ai.test.js`, `tests/doctor-chat.test.js`, `scripts/ui-flows/ai.js`, `scripts/ui-flows/aipat.js`, `scripts/ui-flows/aichat-ui.js`.
