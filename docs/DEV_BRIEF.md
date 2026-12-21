# Hướng dẫn phát triển (cho mọi agent)

Dự án: `U:\baichientruong`. Phần mềm quản lý phòng khám tại Việt Nam. Node.js >= 22.5 (máy có Node 24), **không thư viện ngoài** (không npm install). CSDL: `node:sqlite`. Kiểm thử: `node:test`.

## Đọc trước khi code
- `core/app.js`: hợp đồng module, router, vai trò (`ROLES`), `ANY`, `PUBLIC`, `q.audit`, `q.fail`, `q.file`.
- `core/db.js`: các **bảng dùng chung** (branches, users, patients, visits, drugs, prescriptions, prescription_items, services, visit_services, settings, audit_log). Đọc kỹ cột và chú thích.
- `core/crypto.js`: `encrypt/decrypt/blindHash/mask`.
- `config/legal-params.json` qua `q.legal` (lương tối thiểu, BHXH, thuế TNCN, thời hạn lưu trữ, giới hạn ngày kê đơn...). **Không hard-code** các con số pháp lý; đọc từ `q.legal`. Nếu cần khóa mới, dùng giá trị mặc định khi khóa chưa có (`q.legal.x?.y ?? mặcĐịnh`) và ghi khóa đề xuất trong báo cáo.
- `public/core.js`: khung giao diện, `App.view(key, fn)`, `App.api`, `App.esc`, `App.form`, `App.toast`, `App.money`.
- `docs/spec/*.json`: đặc tả tính năng của nhóm bạn (mã, mô tả, tiêu chí nghiệm thu, giai đoạn).
- `tests/helper.js`, `tests/core.test.js`: cách viết kiểm thử.

## Bạn CHỈ được tạo/sửa các tệp của module mình
- `modules/<module>.js` (có thể tách thêm thư mục `modules/<module>/` và require từ tệp chính; trình nạp chỉ đọc tệp `.js` ở cấp đầu)
- `public/modules/<key>.js` cho mỗi tab trong `menu`
- `tests/<module>.test.js`
- `docs/modules/<module>.md` (tài liệu ngắn: tính năng đã làm theo mã đặc tả, API, căn cứ pháp lý)

**Không sửa** `core/*`, `server.js`, `public/core.js`, `public/style.css`, `public/index.html`, `tests/helper.js`, `config/*`, tệp của module khác. Cần thay đổi ở đó thì ghi rõ trong báo cáo cuối (mục "Đề xuất sửa core").
Các agent khác đang làm song song trên cùng thư mục. Không xóa, không đổi tên tệp của người khác. Không tạo `data/clinic.db` thật.

## Quy tắc code
- Bảng riêng của module: tiền tố tên module (vd. `rx_templates`, `pay_runs`). `CREATE TABLE IF NOT EXISTS` trong `migrate(db)`.
- Được ĐỌC mọi bảng dùng chung; được GHI bảng dùng chung theo vai trò ghi chú trong `core/db.js` (vd. reception tạo `patients`, `visits`; clinical tạo `prescriptions`; pharmacy quản lý `drugs`; finance quản lý `services`).
- Mỗi route khai báo vai trò tối thiểu. Mọi thao tác đọc/ghi dữ liệu sức khỏe hoặc tiền: gọi `q.audit(action, entity, id)`. Xem hồ sơ bệnh án cũng phải ghi nhật ký.
- Tham số SQL luôn dùng `?`. Không nối chuỗi dữ liệu người dùng vào SQL.
- Không xóa cứng dữ liệu y tế/tài chính: dùng trạng thái `cancelled` / `deleted_at`, có lý do. Chứng từ đã chốt không sửa, chỉ điều chỉnh bằng chứng từ mới.
- Tiền: số nguyên VND. Ngày giờ: chuỗi ISO `YYYY-MM-DDTHH:mm` (giờ địa phương) hoặc `CURRENT_TIMESTAMP` (UTC) cho dấu thời gian hệ thống.
- Giao diện: tiếng Việt, dùng class sẵn có trong `style.css` (`card`, `row`, `pri`, `danger`, `tag ok|warn|bad`, `grid`, `stat`, `tabs`). Luôn `App.esc()` dữ liệu khi chèn HTML. Không dùng `onclick="..."` nội tuyến (CSP chặn); gắn bằng `addEventListener`.
- Tích hợp bên ngoài (Cổng BHYT, hóa đơn điện tử, Đơn thuốc quốc gia, Zalo, SMS, cổng thanh toán): làm **lớp adapter** có chế độ `mock` mặc định, xuất đúng cấu trúc dữ liệu có thể, ghi rõ "cần đăng ký với nhà cung cấp/cơ quan". Không gọi mạng thật.

## Kiểm thử
- `tests/<module>.test.js` dùng `start()` từ `tests/helper.js`. Mỗi test tự tạo dữ liệu cần. Dữ liệu tiên quyết của module khác: chèn thẳng vào bảng dùng chung qua `t.db.run(...)`, không phụ thuộc route của module khác.
- Chạy: `node --test --no-warnings tests/<module>.test.js`. Phải xanh trước khi báo xong. Chạy thêm `node --test --no-warnings tests/core.test.js` để chắc không làm hỏng lõi (mọi module được nạp chung).
- Kiểm tra tối thiểu: phân quyền (vai trò sai bị 403), quy tắc nghiệp vụ chính, có ghi audit.

## Báo cáo cuối (ngắn)
1. Tệp đã tạo. 2. Mã tính năng đã làm / chưa làm. 3. Kết quả test (số pass). 4. Căn cứ pháp lý đã áp dụng. 5. Đề xuất sửa core (nếu có).
