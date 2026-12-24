---
title: AI & RAG: nhà cung cấp, tri thức, token MCP
description: Thêm khóa Gemini/Groq/ChatGPT/Grok, xoay vòng khóa, cài đặt internet và dữ liệu bệnh nhân, thêm tri thức y khoa, tạo token MCP.
roles: [sysadmin]
apps: [platform]
order: 55
---
Mở **AI & RAG** ở cổng quản trị nền tảng.

## Thêm nhà cung cấp
1. Vào khung **Nhà cung cấp và khóa**.
2. Chọn **Nhà cung cấp**, dán **API key**, kiểm model.
3. Bấm **Thêm khóa**. Thêm nhiều khóa để xoay vòng.
4. Khóa lỗi 429 hoặc lỗi máy chủ sẽ tạm nghỉ 60 giây.

Có thể dùng biến môi trường: `GEMINI_API_KEY`, `GROQ_API_KEY`, `OPENAI_API_KEY`, `XAI_API_KEY`.

## Cài đặt an toàn
- **Cho AI tìm internet**: bật để AI tra nguồn công khai. Truy vấn được bỏ số điện thoại, email và ngày.
- **Cho AI đọc dữ liệu bệnh nhân trong quyền**: tắt thì AI chỉ trả lời tri thức, không đọc dữ liệu bệnh nhân.
- **Lượt mỗi ngày**: giới hạn theo nhân viên và bệnh nhân.
- **Chỉ dẫn hệ thống**: giữ các câu về an toàn, nguồn và không chẩn đoán.

Bản free của Gemini có thể dùng nội dung để cải tiến sản phẩm. Không đưa dữ liệu nhận diện bệnh nhân lên bản free.

## Tri thức RAG
- Tri thức **Y khoa** có thể dùng chung toàn nền tảng.
- Tri thức **Doanh thu**, **Nhân sự** chỉ nên để ở phòng khám.
- Mỗi tài liệu nên có nguồn và người thêm.
- Xóa tài liệu sẽ gỡ khỏi kết quả tìm.

## Token MCP
Tạo token để trợ lý bên ngoài gọi `knowledge_search`, `knowledge_add`, `web_search`.

- Token chỉ hiện một lần.
- Chỉ cấp quyền ghi khi thật sự cần.
- Gọi `POST /api/platform/ai/mcp` với `Authorization: Bearer <token>`.
