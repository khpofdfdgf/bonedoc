# Máy quét mã (web/src/ui/scan)

Máy quét camera dùng chung cho app nhân viên (/m) và app bệnh nhân. Chỉ chạy ở trình duyệt, không có route máy chủ, không thư viện npm.
Khung hình chỉ xử lý trên máy: không gửi đi, không lưu.

## Dùng

```jsx
import Scanner from '../../ui/scan/Scanner.jsx';
<Scanner onResult={(text, format) => ...} formats={['qr_code']} label="Quét mã lịch hẹn" placeholder="Hoặc gõ mã" autoStart={false} once />
```

- `format`: `qr_code | ean_13 | ean_8 | upc_a | code_128 | manual` (gõ tay; BarcodeDetector có thể trả thêm `data_matrix`...).
- `formats`: bộ giải mã JS đọc `qr_code, ean_13, ean_8, upc_a, code_128`. Có `BarcodeDetector` và hỗ trợ đủ `formats` thì dùng nó (`data-engine="native"`), không thì giải mã JS trong Web Worker (`data-engine="js"`).
- `once` (mặc định true): dừng camera sau mã đầu. `false`: đọc liên tục, cùng mã không báo lại trong 2 giây.
- Mã vạch 1D do bộ JS đọc phải trùng 2 lần trong 1,5 giây mới nhận (QR có Reed-Solomon nên nhận ngay).
- Camera tắt khi: đọc xong (once), rời màn hình, ẩn tab (tự bật lại khi hiện lại nếu đang quét), bấm "Tắt camera".
- Lỗi báo bằng chữ: quyền bị chặn, không có camera, camera bận, không có HTTPS, trình duyệt không hỗ trợ. Ô gõ tay luôn có. Không ghi lỗi ra console.
- Đèn flash (`torch`) và đổi camera chỉ hiện khi thiết bị hỗ trợ.
- Móc kiểm thử: `data-scanner`, `data-state` (idle|starting|scanning|error), `data-engine`, `[data-qr-start]`, `[data-qr-stop]`, `[data-qr-manual]`.

## Tệp

| Tệp | Việc |
|---|---|
| `Scanner.jsx`, `scanner.css` | thành phần giao diện (lớp `qr-`) |
| `worker.js` | Web Worker module cùng nguồn (CSP chặn `blob:`); nhận `{id,width,height,buffer,formats}`, trả `{id,result}` |
| `qr/decode.js` | `decodeQR({data,width,height}, {invert}) -> {text, bytes, version, ecLevel} \| null` |
| `qr/binarize.js` | xám, Otsu, ngưỡng cục bộ (ảnh tích phân) |
| `qr/finder.js` | mẫu định vị 1:1:3:1:1, kiểm tra chéo |
| `qr/grid.js` | BCH định dạng/phiên bản, bỏ mặt nạ, tách khối, đoạn dữ liệu (số, chữ-số, byte UTF-8, kanji, ECI, FNC1) |
| `qr/rs.js` | Reed-Solomon GF(256): Berlekamp-Massey, Chien, Forney |
| `qr/tables.js` | bảng phiên bản 1-40, mức L/M/Q/H |
| `barcode1d.js` | `decode1D(img, formats) -> {text, format} \| null` (EAN-13, EAN-8, UPC-A, Code 128) |
| `code128.js` | `code128Symbols/code128Bits/code128Svg` (tạo mã) + bảng mẫu |
| `gs1.js` | `parseGs1`, `gtinOk`, `toGtin14` (hợp đồng không đổi) |

## Thuật toán QR

Ảnh xám -> nhị phân (ngưỡng cục bộ cửa sổ 1/8, Otsu toàn cục, cục bộ 1/4; thử lần lượt) -> quét hàng tìm 1:1:3:1:1, kiểm tra chéo cột/hàng -> chọn bộ ba (góc vuông, cạnh gần bằng nhau) -> ước lượng phiên bản từ khoảng cách (bù góc xoay) -> thử phiên bản ước lượng và lân cận -> phép chiếu từ 3 tâm mẫu định vị + mẫu căn chỉnh tìm bằng so khớp mẫu 5x5 (khớp bình phương tối thiểu khi có nhiều mẫu) -> lấy mẫu mỗi ô bằng bỏ phiếu 5 điểm -> định dạng (BCH, khoảng cách ≤ 3, thử cả hai bản) và phiên bản (≥ 7) -> Reed-Solomon từng khối. Không đọc mã đối xứng gương; mã nền tối chữ sáng chỉ đọc khi `invert: true`.

## Mã vạch 1D

Quét 14 góc x 15 đường (0°, 90° và nghiêng), làm mịn, ngưỡng min/max cục bộ, cạnh dưới điểm ảnh, độ rộng vạch -> so khớp bảng (sai số tổng), hai chiều. Chữ số kiểm tra EAN/UPC và Code 128 bắt buộc đúng; vùng trắng trước mã bắt buộc. UPC-A trả về 12 số khi `formats` có `upc_a` (EAN-13 bắt đầu bằng 0). Giới hạn: dưới 2 px mỗi mô-đun hoặc mờ nặng thì không đọc được.

## Kiểm thử

`node --test --no-warnings tests/qr-decode.test.js tests/qr-barcode.test.js`; bộ tạo ảnh chỉ cho kiểm thử: `tests/fixtures/qr-encode.js`, `tests/fixtures/barcode.js`. Kịch bản giao diện: `scripts/ui-flows/mqr.js` (+ `mqr-seed.js`, `mqr-data.js`). Màn hình thử: `#scan` ("Tôi" -> "Kiểm tra camera, quét mã").
