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

## Chưa có (giới hạn đã biết)
Không có mật khẩu / mã hóa PDF, chữ ký số, PNG, chữ nghiêng, canh đều hai bên, kerning, chữ viết từ phải sang trái. Cần mật khẩu: dùng tệp HTML mã hóa của phiếu lương (`GET /api/hr/payslips/:id/protected`), vẫn được giữ.

Kiểm thử: `tests/pdf.test.js` (cấu trúc xref và `startxref`, ToUnicode, tập con nhỏ hơn phông gốc, bảng nhiều trang, JPEG, giới hạn).