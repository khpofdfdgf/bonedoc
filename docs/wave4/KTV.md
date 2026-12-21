# Đợt 4 — Nhóm KTV: app Kỹ thuật viên trên điện thoại (/m)

## 1. Đã làm
Không thêm route/bảng mới: API sẵn có đủ dùng, nên **không có `modules/m_ktv.js`**.

| Màn hình (`web/src/staff/screens/`) | Nội dung | API |
|---|---|---|
| `ktv_work` (tab) | Việc theo bước: chờ lấy mẫu / đang làm / chờ duyệt, tìm nhanh, tự làm mới 25 giây; mục "Kết quả từ máy chờ nhận" (LIS) | `GET /api/clinical/lab/worklist`, `/api/adm/lis/messages?status=matched`, `/api/adm/lis/messages/:id(/approve)` |
| `ktv_order?id=` | Nhận diện 2 yếu tố (họ tên, năm sinh, mã BN, cỡ lớn), dòng thời gian, lấy mẫu (hỏi lại, cần mạng) -> mã mẫu to + mã vạch Code 128, bắt đầu, nhập kết quả theo chỉ số (khoảng tham chiếu tự điền theo giới/tuổi, tô cao/thấp/nguy kịch, hỏi lại khi nguy kịch), CĐHA (mô tả + kết luận), duyệt (cần mạng), sửa kết quả đã duyệt (bắt buộc lý do ≥ 5 ký tự, hỏi lại) | `/api/clinical/lab/:id` + `collect, start, result, approve, correct`, `/api/clinical/lab-refs` |
| `ktv_scan` (tab) | `Scanner` (`code_128, qr_code, ean_13`) -> khớp đúng `sample_code` hoặc mã phiếu (`order_barcode`) -> mở `ktv_order`; không thấy -> báo rõ | worklist |
| `ktv_done` (tab) | Đã duyệt hôm nay (lọc theo `approved_at`), nhãn "Đã sửa N", "Nguy kịch" | worklist?stage=approved |
| `ktv_imaging` | Chờ chụp (MWL, chỉ đọc), ghép phiếu bằng AccessionNumber | `GET /api/clinical/imaging/mwl` |

Tệp: `web/src/staff/ktv/{lab.js (logic thuần), parts.jsx, ResultForm.jsx, Lis.jsx, ktv.css}`, `modules/push/sources/ktv.js` (`ktv_new`: chỉ định lab/CĐHA chưa lấy mẫu -> technician theo chi nhánh, quiet 300; `ktv_lis`: cảnh báo nguy kịch từ máy -> technician, urgent, quiet 60; tin trung tính, ref `#ktv_work`), `tests/m-ktv.test.js`, `scripts/ui-flows/mktv.js` + `mktv-seed.js`.

Mã vạch: nhập bằng `import.meta.glob` tới `web/src/ui/scan/code128.js` (không làm hỏng bản dựng nếu thiếu tệp; thiếu/lỗi thì chỉ hiện chữ). Tệp đã có khi chạy kịch bản và mã vạch hiện đúng (ảnh 3).

### Hộp thư đi (outbox)
Chỉ **nhập kết quả** dùng `send({ key: 'lab:<id>' })`. Đã kiểm tra mã nguồn `clinical.js`: `/result` chỉ nhận khi stage ∈ collected/in_progress/resulted và `storeContent` xóa rồi ghi lại giá trị của đúng chỉ định (ghi đè, không nhân đôi); sau khi đã trả thì 409 (hộp thư đi coi như đã có). Có test. Lưu ý: khi `clinical.lab_require_approval` tắt (mặc định), `/result` trả luôn kết quả và tạo cảnh báo nguy kịch một lần; gửi lại sau đó 409 nên không tạo trùng. Lấy mẫu (sinh mã mẫu), bắt đầu, duyệt, sửa đã duyệt, nhận kết quả máy: không xếp hàng, mất mạng báo "Cần có mạng".

## 2. Kiểm thử
- `node --test --no-warnings tests/m-ktv.test.js`: 6/6 đạt (nguồn tin đẩy start/scan, đúng vai trò/chi nhánh, không dữ liệu người bệnh; ghi đè an toàn, 409 sau duyệt, người nhập không tự duyệt, sửa cần lý do; luồng danh sách + khớp mã quét; cờ giá trị và khoảng tham chiếu trên máy khớp máy chủ; quét tệp màn hình: icon hợp lệ, không localStorage/console.log).
- Toàn bộ: 579 test, 577 đạt, 2 lỗi của nhóm khác (không sửa): `tests/crm.test.js:159` ("crm: tin tiếp thị chỉ cho khách đồng ý...") và `tests/pa-booking.test.js:258` ("DK: số thứ tự trực tiếp...", lỗi `start_at: định dạng YYYY-MM-DDTHH:mm`).
- Kịch bản `mktv` (390 px, 9 bước): **0 LỖI**. Ảnh: `%KIROCREW_SCRATCH%\w4-KTV\flow\shots\flow_mktv__*.png` (13 ảnh). Bước: danh sách việc -> lấy mẫu -> mã mẫu + mã vạch -> Quét mã (mã lạ báo không thấy; gõ đúng mã mở đúng phiếu) -> bắt đầu -> nhập kết quả (nguy kịch hỏi lại) -> ktv2 duyệt -> Đã trả -> sửa kết quả cần lý do -> chụp chiếu -> mất mạng lấy mẫu báo "Cần có mạng".

## 3. Hợp đồng nhóm khác
- Scanner (QR): dùng đúng 4.7; kịch bản dùng ô gõ tay (`input` đầu tiên trong form). Code128 (QR): đã dùng được.
- Outbox (WP): dùng đúng 4.6. **Chưa thử** gửi lại thật khi mất mạng bằng outbox của WP (kịch bản chỉ kiểm lấy mẫu offline); cần thử lại khi tích hợp.
- Nguồn tin đẩy: đúng 6.1; bộ quét của WP chưa được kiểm thử cùng nguồn của KTV.

## 4. Pháp lý cần duyệt (chưa đối chiếu văn bản gốc)
- Giá trị nguy kịch: app hỏi lại trước khi trả; máy chủ ghi cảnh báo cho bác sĩ chỉ định (có người nhận, giờ, xác nhận). Duyệt bởi người khác người nhập + kiểm giấy phép hành nghề do máy chủ. Luật Khám bệnh, chữa bệnh 15/2023: cần luật sư/pháp chế duyệt.
- Dữ liệu sức khỏe không ghi vào localStorage/log; nhãn hộp thư đi chỉ ghi mã mẫu.

## 5. Đề xuất sửa phần chung
- `ktv_imaging` không có tab riêng: có nút "Chụp chiếu" trên đầu `ktv_work`; nếu muốn thành tab thì sửa `apps.js`.
- Giờ `created_at` của chỉ định là UTC còn `collected_at` là giờ địa phương (lệch 7 giờ trên dòng thời gian). Gốc ở `clinical.js`/db; chưa sửa.
- `GET /api/clinical/lab/:id` không trả `entered_by`: app chưa ẩn nút "Duyệt" cho người nhập (máy chủ trả 403).

## 6. Còn lại / rủi ro
- Chưa thử camera thật, máy thật (iPhone/Android), in nhãn mẫu.
- Khoảng tham chiếu chỉ điền khi bảng `lab-refs` đã tải xong lúc gõ tên chỉ số.
- Danh sách `worklist` không có phân trang (máy chủ trả tối đa 500).
