# Bộ sinh PDF `core/pdf.js` (Đợt 9)

PDF tự viết, **không thư viện**. Dùng cho hợp đồng lao động, phiếu lương và các báo cáo của các nhóm sau. Nén bằng `node:zlib` (FlateDecode).

## Phông chữ
- Be Vietnam Pro (giấy phép SIL OFL 1.1) ở `assets/fonts/be-vietnam-pro/`: `BeVietnamPro-Regular.ttf`, `BeVietnamPro-Bold.ttf`, `OFL.txt`. Tải từ kho `google/fonts` (`ofl/bevietnampro`). Không dùng phông của Windows.
- Nhúng **tập con** TrueType: CIDFontType2, mã hóa Identity-H, `CIDToGIDMap /Identity`, giữ GID gốc; chỉ giữ dữ liệu glyph đã dùng và glyph ghép phụ thuộc. Mảng `W` đúng bề rộng từng glyph, `ToUnicode` để tìm và chép chữ.
- Chữ đưa vào được chuẩn hóa NFC. Ký tự phông không có (emoji, chữ Hán) hiện thành `?`. Ký tự điều khiển bị bỏ.
- Phông đậm chỉ nhúng khi có chữ đậm.

## API
```js
const pdf = require('../core/pdf');
const doc = pdf.create({ title: 'Phiếu lương', author: 'Phòng khám', margins: { top: 64, right: 48, bottom: 64, left: 48 }, maxPages: 300 });
doc.header(({ page, pages }) => ({ left: 'Phòng khám', right: 'Bí mật' }));   // chuỗi (giữa) hoặc { left, center, right }
doc.footer();                                                                   // mặc định "Trang x/y"
doc.heading('PHIẾU LƯƠNG', 1);                                                   // cấp 1-3
doc.text('Nội dung', { size: 10, bold: false, align: 'left' /* center | right */, color: '#333333', gap: 4 });
doc.table({ columns: [{ label: 'Tên', width: 3, align: 'left' }, { label: 'Tiền', width: 1, align: 'right' }], rows: [['A', '1.000']], size: 9, zebra: true });
doc.image(jpegBuffer, { width: 120, align: 'right' });                           // JPEG 8 bit xám / RGB
doc.space(12); doc.pageBreak();
const buf = doc.end();                                                           // Buffer PDF, A4 dọc
```
- `table`: `width` là tỷ lệ (chia theo tổng); dòng là mảng hoặc đối tượng (theo `columns[].key`); ô tự xuống dòng; tự sang trang và **lặp dòng tiêu đề**; một ô quá cao bị cắt ở độ cao một trang (dấu `…`).
- `header` / `footer` vẽ khi `end()` nên biết tổng số trang.
- Thông tin tài liệu: `Title`, `Author` (UTF-16BE), `Producer` và `Creator` = `Bonedoc`, `CreationDate` (UTC; `opts.date` để cố định khi kiểm thử).

## Giới hạn
Tối đa 300 trang (`maxPages` nhỏ hơn được), 400.000 ký tự chữ, 20.000 dòng bảng, 30 cột, ảnh 8 MB, tệp ra 25 MB. Vượt thì ném `Error` có lời tiếng Việt (chỗ gọi đổi thành mã 4xx). Từ dài hơn một dòng bị cắt theo ký tự.

## Mật khẩu mở tệp (Đợt 9b, NS-20)
```js
const doc = pdf.create({ title: 'Phiếu lương', author: 'Phòng khám', password: '123456' /*, ownerPassword: '...' */ });
```
- Theo chuẩn bảo mật của PDF (ISO 32000-2): Standard security handler, `/V 5 /R 6`, AES-256 (`/CFM /AESV3`), tự viết bằng `node:crypto`, không thư viện. Tệp có mật khẩu ghi đầu `%PDF-2.0`.
- Mã hóa **mọi luồng** (nội dung trang, phông, ToUnicode, ảnh) và **mọi chuỗi** (thông tin tài liệu `Title`, `Author`, `Producer`, `CreationDate`, `Lang`, `CIDSystemInfo`): AES-256-CBC, IV ngẫu nhiên 16 byte đặt đầu, đệm PKCS#7, khóa tệp 32 byte ngẫu nhiên. Chỉ từ điển `/Encrypt` (O, U, OE, UE, Perms) để nguyên như chuẩn quy định.
- `password`: mật khẩu mở tệp (người dùng), 1-127 byte UTF-8 (chuẩn hóa NFKC thay cho SASLprep đầy đủ; mật khẩu chữ số và chữ Latin cho kết quả giống nhau). `ownerPassword`: mật khẩu chủ; không đặt thì sinh ngẫu nhiên, không ai biết. Quyền `/P -4` (cho in, sao chép), vì mục đích là chặn người không có mật khẩu mở tệp, không phải khóa quyền in.
- Không đặt `password`: tệp y như trước (`%PDF-1.4`, không mã hóa).
- Mở được bằng trình đọc PDF thông thường hỗ trợ AES-256 (Adobe Reader, trình duyệt Chrome / Edge / Firefox, Foxit, ứng dụng Tệp trên điện thoại). Trình đọc rất cũ (chỉ hỗ trợ PDF 1.6 trở xuống) không mở được.
- Phiếu lương: `POST /api/hr/payslips/:id/pdf` với thân `{ "password": "..." }` (người tải tự đặt, 8-128 ký tự, có chữ và số; không có mật khẩu mặc định, mật khẩu không đi trên URL). `GET` có `?protected` hoặc `?password` trả 400; `GET` không tham số vẫn trả PDF không mật khẩu như cũ. Nhật ký `download_pdf` ghi `protected: true|false`.
- Kiểm thử: `tests/report-pdf.test.js` tự viết lại thuật toán 2.A (lấy khóa tệp từ mật khẩu người dùng) và 2.B (băm R6) độc lập với `core/pdf.js`, kiểm mật khẩu đúng mở được, mật khẩu sai không, đọc lại chữ sau giải mã, kiểm Perms (thuật toán 10) và mật khẩu chủ. Đã đối chiếu thêm bằng một trình đọc PDF độc lập (pypdf) ngoài kho mã: mở đúng mật khẩu, từ chối mật khẩu sai, đọc được chữ Việt.

## Báo cáo dạng bảng -> PDF (`modules/_lib/report-pdf.js`, Đợt 9b)
```js
const reportPdf = require('../_lib/report-pdf');
return reportPdf.respond(q, db, ctx, { title: 'Báo cáo gộp', filters: [['Từ ngày', from], ['Đến ngày', to]],
  sections: [{ title: 'Mục', columns: [{ key: 'name', label: 'Tên' }, { key: 'value', label: 'Giá trị', type: 'money' }], rows, total: { name: 'Tổng', value: 1 } }] },
  'ten-tep.pdf', ['export', 'entity', id, { format: 'pdf', rows: rows.length }]);   // audit ghi SAU khi dựng xong
```
- Có tên phòng khám (`settings.clinic_name`), tên báo cáo, bộ lọc (bỏ ô rỗng), người xuất, giờ xuất theo giờ Việt Nam, "Trang x/y" ở chân trang; bảng tự sang trang và lặp tiêu đề.
- Kiểu cột: `money` (1.234.567, làm tròn đồng), `num` (1.234,5), `date` (dd/mm/yyyy), `text` (giữ nguyên, cho mã số). Không ghi kiểu: số theo `num`, chuỗi `YYYY-MM-DD` theo `date`.
- Tối đa **5.000 dòng** mỗi tệp (tổng các mục, không tính dòng tổng); quá, hoặc dữ liệu đã bị cắt (`truncated`), thì lỗi 413 "Hãy tải CSV". Đo trong test: 5.000 dòng khoảng 0,1-0,2 giây, khoảng 130 trang, dưới 0,4 MB.
- Đang dùng ở: QL-20 `GET|POST /api/adm/report-templates/:id/run?format=pdf`, lịch gửi `format: 'pdf'`; QL-18 `GET /api/adm/reports/inventory/export?format=pdf`, `GET /api/ph/reports/nxt?format=pdf`, `GET /api/ph/stock/export?format=pdf`; KT-28 `GET /api/ph/reports/{consolidated,inventory-value,movers,partners,b2b}?format=pdf`, `GET /api/ph/b2b/aging?format=pdf`.

## Chưa có (giới hạn đã biết)
Không có chữ ký số, PNG, chữ nghiêng, canh đều hai bên, kerning, chữ viết từ phải sang trái. Mật khẩu chưa làm SASLprep đầy đủ (chỉ NFKC).

Kiểm thử: `tests/pdf.test.js` (cấu trúc xref và `startxref`, ToUnicode, tập con nhỏ hơn phông gốc, bảng nhiều trang, JPEG, giới hạn), `tests/report-pdf.test.js` (báo cáo, giới hạn 5.000 dòng, mật khẩu).