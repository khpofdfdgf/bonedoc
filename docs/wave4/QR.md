# Đợt 4 — Nhóm QR: máy quét mã dùng chung

## 1. Đã làm
- Bộ giải mã QR thuần JS `web/src/ui/scan/qr/*` (phiên bản 1-40, mức L/M/Q/H, số/chữ-số/byte UTF-8/kanji/ECI/FNC1, xoay, phối cảnh, mẫu căn chỉnh, BCH, Reed-Solomon).
- Mã vạch 1D `barcode1d.js` (EAN-13, EAN-8, UPC-A, Code 128, hai chiều, mọi góc); bộ tạo `code128.js` (`code128Bits`, `code128Svg`, GS1-128 qua `gs1: true`).
- `Scanner.jsx` thật + `scanner.css` + `worker.js`: BarcodeDetector khi đủ, không thì giải mã JS trong Worker cùng nguồn; đèn flash, đổi camera, rung/bíp, `once`, tắt camera khi ẩn tab/rời màn hình, báo lỗi quyền/không camera/không HTTPS, ô gõ tay luôn có. Hợp đồng props giữ nguyên (thêm format `upc_a`).
- `gs1.js`: giữ nguyên mã, thêm kiểm thử đầy đủ (không phải sửa).
- Màn hình `web/src/staff/screens/scan.jsx` ("Kiểm tra camera, quét mã", `tab = 'me'`): chọn loại mã, kết quả + giải GS1, lịch sử, thông tin máy. Chèn đúng một dòng `Item` vào `me.jsx`.
- Kịch bản `scripts/ui-flows/mqr.js` + `mqr-seed.js` (+ `mqr-data.js` dữ liệu chung).
- Không có route/bảng/nguồn tin đẩy (nhóm không cần máy chủ).

## 2. Kiểm thử
- `node --test --no-warnings tests/qr-decode.test.js tests/qr-barcode.test.js`: 131 + 71 = 202 test đạt.
- Toàn bộ `tests/*.test.js`: 656/656 đạt (không lỗi từ nhóm khác tại thời điểm chạy).
- Tỉ lệ giải mã (ca sinh tự động, ảnh RGBA):

| Nhóm | Đạt |
|---|---|
| nội dung app + core/qr.js (v1-10, mức M) | 16/16 |
| phiên bản 1-40 × L/M/Q/H (51 ca) | 51/51 |
| mặt nạ 0-7, chế độ dữ liệu | 18/18 |
| xoay 12 góc, phối cảnh nhẹ, ô 2-12 px | 23/23 |
| nhiễu, mờ, tương phản thấp, lệch sáng | 14/14 |
| sửa lỗi RS (ô hỏng rải rác) | 4/4 |
| tập khó ngẫu nhiên (xoay + phối cảnh + nhiễu + mờ, 40 ảnh) | 37/40 (93%) |
| mã vạch: Code 128 sạch / xoay-nhiễu-mờ | 14/14, 28/28 |
| mã vạch: EAN-13/8/UPC-A sạch / xoay-nhiễu-mờ | 11/11, 8/8 |
| phản ví dụ (trống, nhiễu, sọc, hỏng quá nặng, sai chữ số kiểm tra, QR gửi vào bộ 1D) | đều trả null |

  Bảng dung lượng dữ liệu của cả 40 phiên bản × 4 mức được so với bảng của thonky.com (nguồn độc lập): khớp.
- Kịch bản: `$env:WEB_STAFF_SCREENS='me,scan'` + `scripts/ui-check.js --build --entries staff,index --users none --seed scripts/ui-flows/mqr-seed.js --flow scripts/ui-flows/mqr.js` -> 5/5 bước ổn, 0 lỗi console. QR đọc sau 376 ms (bộ giải mã JS, `data-engine=js`; yêu cầu ≤ 5 s); Code 128 sau 2,7 s (video đợi tới đoạn mã vạch); gõ tay và GS1 chạy; camera tắt sau `once` và khi rời màn hình (kiểm bằng `track.readyState`).
- Ảnh: `$env:KIROCREW_SCRATCH\w4-QR\flow\shots` (`flow_mqr__scan-*.png`).

## 3. Hợp đồng
- Cung cấp: `Scanner` (4.7), `parseGs1`, `code128Svg/code128Bits` (6.2) cho TT, KTV, DS. Đã đúng chữ ký brief.
- Lưu ý khi dùng: mã vạch 1D cần trùng 2 lần trong 1,5 giây mới trả (chỉ ở bộ JS). `format` `manual` cho ô gõ tay.
- Không dùng hợp đồng của nhóm khác.

## 4. Pháp lý cần duyệt
Không thêm tham số pháp lý. Lưu ý cho luật sư/pháp chế: khung hình camera chỉ xử lý trên máy (không gửi, không lưu), phù hợp nguyên tắc bảo vệ dữ liệu cá nhân; chưa đối chiếu văn bản gốc.

## 5. Đề xuất sửa phần chung
- Không có việc chặn. Gợi ý: `scripts/ui-check.js` coi dòng console `LOG` (ví dụ cảnh báo `navigator.vibrate` của Chrome khi chưa có thao tác người dùng) là lỗi; Scanner đã tự kiểm tra `navigator.userActivation` trước khi rung nên không gặp.

## 6. Việc còn lại / rủi ro
- Cần thử trên máy thật: iPhone Safari (không có BarcodeDetector, quyền camera, `playsInline`), Android Chrome (BarcodeDetector, đèn flash), camera tự lấy nét kém, mã in nhỏ/bóng loáng, mã trên màn hình điện thoại khác (moiré).
- Bảng mẫu Code 128 gõ từ tài liệu (đã kiểm: 107 mẫu khác nhau, 11 mô-đun, tổng vạch chẵn, ví dụ 'A' khớp Wikipedia); chưa đối chiếu từng mẫu với máy quét thương mại.
- Không đọc: mã gương, QR nền tối chữ sáng (cần `invert`), Micro QR, DataMatrix (chỉ qua BarcodeDetector khi trình duyệt có), mã vạch dưới 2 px/mô-đun.
- Hiệu năng: v40 ảnh 780 px giải mã ~70 ms trên Node; trên điện thoại yếu chưa đo.
