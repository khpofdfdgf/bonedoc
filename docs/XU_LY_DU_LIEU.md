# Hướng dẫn xử lý sự cố dữ liệu

Dành cho người giữ máy chủ Bonedoc. Đọc một lần khi cài, giữ một bản in cạnh mã khôi phục.
Cài đặt, cập nhật, quyền thư mục: `docs/VAN_HANH.md`.

**Quy tắc vàng: khi có sự cố, KHÔNG XÓA GÌ.** Dừng máy chủ, chép cả thư mục dữ liệu ra chỗ khác, rồi mới xử lý trên bản chép.

---

## 1. Thứ gì nằm ở đâu

| Thứ | Máy này (chạy từ mã nguồn) | Bộ cài Windows | Bộ cài Linux |
|---|---|---|---|
| Thư mục dữ liệu | `U:\baichientruong\data` | `C:\Bonedoc\data` | `/var/lib/bonedoc/data` |
| CSDL nền tảng (phòng khám, tài khoản admin hệ thống, app người bệnh) | `data\platform.db` | `C:\Bonedoc\data\platform.db` | `/var/lib/bonedoc/data/platform.db` |
| CSDL từng phòng khám | `data\tenants\<MÃ>\clinic.db` (riêng PK001 ở `data\clinic.db`) | `C:\Bonedoc\data\tenants\<MÃ>\clinic.db` | `/var/lib/bonedoc/data/tenants/<MÃ>/clinic.db` |
| Bản sao lưu (`backup-*.enc`) | cạnh từng `clinic.db`, thư mục `backups\` | như bên trái | như bên trái |
| Khóa chủ | `C:\Users\<tên>\.clinic\secret.key` | `C:\Bonedoc\secrets\clinic.key` | `/etc/bonedoc/clinic.key` |
| Khóa sao lưu (`CLINIC_BACKUP_KEY`) | biến môi trường | `C:\Bonedoc\secrets\backup.key` | `/etc/bonedoc/secrets.env` |
| Mã khôi phục khóa chủ | giấy của bạn (máy chủ không giữ) | | |
| Khóa ký app Android | `C:\Users\<tên>\.bonedoc-signing\` | | |

Mỗi CSDL có thể có thêm tệp `-wal` và `-shm` bên cạnh. Luôn chép cả ba tệp cùng nhau, và chỉ chép khi máy chủ đã dừng.

### Khóa nào mở gì

```
Khóa chủ ──mở──> khóa riêng của từng phòng khám (nằm trong platform.db) ──mở──> cột đã mã hóa trong clinic.db
Khóa sao lưu ──mở──> tệp backup-*.enc ──ra──> clinic.db (cột đã mã hóa vẫn cần khóa chủ + platform.db)
Mã khôi phục ──mở──> bản khóa chủ cất trong platform.db ──ra──> khóa chủ
```

Cột đã mã hóa: SĐT, CCCD, dị ứng, tiền sử bệnh, bệnh sử, ảnh bệnh nhân, kết quả xét nghiệm gửi ngoài, tóm tắt chuyển tuyến,
địa chỉ và SĐT giao thuốc, ảnh xác nhận giao hàng, thông tin riêng và giấy tờ nhân viên, email / SĐT / 2FA tài khoản, dữ liệu app người bệnh.
Phần còn lại (tên, ngày sinh, lượt khám, chẩn đoán, đơn thuốc, hóa đơn, kho, bảng giá...) lưu dạng thường trong CSDL.

---

## 2. Làm ngay sau khi cài (để sau này cứu được)

| # | Việc | Ở đâu |
|---|---|---|
| 1 | Tạo **mã khôi phục khóa chủ**, in hai bản, cất ở hai nơi khác nhau | `/platform` > Cấu hình hệ thống > Mã khôi phục khóa chủ |
| 2 | Chép tệp khóa chủ ra USB | bảng mục 1 |
| 3 | Đặt **khóa sao lưu** (`CLINIC_BACKUP_KEY`, 64 ký tự hex, khác khóa chủ), chép ra USB | `deploy/.env.example`; bộ cài tự tạo |
| 4 | Bật **sao lưu tự động** cho từng phòng khám | phần mềm phòng khám > Sao lưu (chủ phòng khám) |
| 5 | Chép bản sao lưu ra máy khác hằng ngày | `deploy\backup\copy-backups.ps1` hoặc `copy-backups.sh` |
| 6 | Mỗi tuần: dừng máy chủ, chép cả thư mục dữ liệu ra ổ khác, rồi chạy lại | xem mục 3 |
| 7 | Mỗi quý: diễn tập phục hồi | phần mềm phòng khám > Sao lưu > nút **Diễn tập phục hồi** |
| 8 | Sao lưu khóa ký app Android (nếu có dựng app) | `C:\Users\<tên>\.bonedoc-signing\` |

Tạo khóa 64 ký tự hex (dùng cho khóa sao lưu, hoặc khóa chủ khi cài tay):

```
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Không để khóa, mã khôi phục và bản sao lưu ở cùng một chỗ. Ai có đủ cả ba thì đọc được hồ sơ bệnh nhân.

> **Chú ý:** bản sao lưu `backup-*.enc` chỉ chứa `clinic.db` của một phòng khám. Khóa riêng của phòng khám nằm trong `platform.db`.
> Vì vậy phải chép cả `platform.db` (bước 6). Mất `platform.db` mà chỉ còn `.enc` thì phần đã mã hóa của phòng khám đó không mở được.

---

## 3. Chép cả thư mục dữ liệu (sao lưu toàn bộ)

Máy chủ phải dừng để các tệp không ghi dở.

Windows (máy chạy từ mã nguồn, PowerShell):

```
$t = Get-Date -Format yyyyMMdd-HHmm
Copy-Item U:\baichientruong\data "E:\bonedoc-data-$t" -Recurse
```

Bộ cài Windows (PowerShell quyền quản trị):

```
Stop-ScheduledTask -TaskName Bonedoc
Get-Process node | Where-Object { $_.Path -like 'C:\Bonedoc\node\*' } | Stop-Process
Copy-Item C:\Bonedoc\data "E:\bonedoc-data-$(Get-Date -Format yyyyMMdd-HHmm)" -Recurse
Start-ScheduledTask -TaskName Bonedoc
```

Linux:

```
sudo systemctl stop bonedoc
sudo tar -czf /mnt/usb/bonedoc-data-$(date +%Y%m%d-%H%M).tar.gz -C /var/lib/bonedoc data
sudo systemctl start bonedoc
```

Thay `E:\` và `/mnt/usb` bằng ổ của bạn. Bản chép này không mã hóa toàn bộ: cất ở nơi khóa cửa, giống như cất khóa.

---

## 4. Các tình huống

### 4.1. Máy chủ không chạy, báo "Khóa chủ không khớp dữ liệu"

Nghĩa là tệp khóa chủ bị mất hoặc bị thay. Dữ liệu chưa bị đổi.

1. Không xóa gì. Không chạy lại bộ cài.
2. Tìm tệp khóa cũ: Thùng rác, USB, máy khác, mục "Phiên bản trước" của thư mục.
   Tìm thấy: chép về đúng chỗ (bảng mục 1), chạy lại máy chủ. Xong.
3. Không thấy tệp nhưng có **mã khôi phục**: dừng máy chủ, chạy:

```
node scripts/recover-key.js
```

   Nhập mã trên giấy (gõ chữ thường, có hay không có dấu gạch đều được). Bộ cài sẵn:

```
C:\Bonedoc\node\node.exe C:\Bonedoc\app\scripts\recover-key.js --data C:\Bonedoc\data --ra C:\Bonedoc\secrets\clinic.key
```

```
sudo /opt/bonedoc/node/bin/node /opt/bonedoc/scripts/recover-key.js --data /var/lib/bonedoc/data --ra /etc/bonedoc/clinic.key
sudo chown bonedoc:bonedoc /etc/bonedoc/clinic.key
```

4. Chạy lại máy chủ. Dữ liệu cũ mở được như trước.
5. Chép ngay tệp khóa ra USB. Tệp khóa sai được giữ lại với tên `...sai-<giờ>`, xóa khi đã chắc.

Mã thoát của `recover-key.js`: 0 xong, 2 máy chưa có mã khôi phục, 3 mã đúng nhưng thư mục dữ liệu không khớp, 4 sai mã.

### 4.2. Mất cả khóa chủ lẫn mã khôi phục

Phần đã mã hóa (mục 1) mất hẳn, không ai mở được. Phần còn lại lấy tay được:

1. Không xóa thư mục dữ liệu. Chép nó ra chỗ khác, chỉ làm trên bản chép.
2. Cài phần mềm miễn phí **DB Browser for SQLite**.
3. Mở `clinic.db` của từng phòng khám trong bản chép (chép kèm tệp `-wal`).
4. Ô bắt đầu bằng `enc1:` là phần đã mất. Bỏ qua.
5. Xuất các bảng cần dùng ra CSV (File > Export > Table(s) as CSV file):

| Bảng | Có gì còn đọc được |
|---|---|
| `patients` | `code`, `full_name`, `dob`, `gender`, `address`, `email`, `insurance_no`, `guardian_name` |
| `visits` | lượt khám, ngày, bác sĩ |
| `clinical_encounters` | chẩn đoán (trừ bệnh sử) |
| `prescriptions` | đơn thuốc |
| `fin_invoices`, `fin_receipts` | hóa đơn, phiếu thu |
| `services`, `ph_batches` | bảng giá, lô thuốc trong kho |
| `users` | tên đăng nhập, họ tên nhân viên |

6. Cài máy chủ mới (dữ liệu trống, khóa mới). Tạo mã khôi phục ngay (mục 2).
7. Nhập lại danh sách bệnh nhân: phần mềm phòng khám > **Nhập/xuất hồ sơ** > **Tải mẫu Excel**,
   dán cột từ CSV vào mẫu (Họ tên, Ngày sinh, Giới tính, Địa chỉ...), chạy **Chỉ kiểm tra, chưa ghi** trước, rồi nhập thật.
8. Lịch sử khám, đơn cũ: giữ các tệp CSV làm hồ sơ tra cứu. Bảng giá, thuốc: nhập lại bằng mẫu nhập của từng trang.
9. Báo người bệnh và nhân viên: SĐT, 2FA, ảnh phải nhập lại. Mất dữ liệu cá nhân có thể phải báo cơ quan quản lý: hỏi luật sư.

### 4.3. Mất hoặc hỏng cả thư mục dữ liệu (ổ cứng hỏng, máy mất)

Cần: bản chép thư mục dữ liệu (mục 3) **hoặc** bản sao lưu `.enc` + `platform.db`; cộng khóa chủ (hoặc mã khôi phục) và khóa sao lưu.

1. Cài máy chủ mới, CHƯA chạy.
2. Có bản chép thư mục dữ liệu: chép nó vào thư mục dữ liệu mới. Đặt khóa chủ cũ vào đúng chỗ (hoặc dùng mã khôi phục, mục 4.1). Chạy máy chủ.
3. Chỉ có `.enc` mới hơn bản chép: làm bước 2 với bản chép cũ, rồi thay `clinic.db` của phòng khám bằng bản giải mã từ `.enc` (mục 4.4).
4. Kiểm: đăng nhập, mở vài hồ sơ, xem SĐT hiện đúng.

### 4.4. Lỡ xóa nhầm hoặc sửa sai dữ liệu một phòng khám

Lấy lại một phòng khám từ bản sao lưu `.enc` (khóa chủ và `platform.db` hiện tại vẫn dùng được):

1. Chọn bản sao lưu trước lúc sai, trong thư mục `backups\` cạnh `clinic.db` của phòng khám.
2. Giải mã ra tệp mới (không ghi đè tệp đang chạy):

```
$env:CLINIC_BACKUP_KEY = '<64 ký tự hex của khóa sao lưu>'
node scripts/restore-backup.js <tệp.enc> E:\khoi-phuc\clinic.db
Remove-Item Env:CLINIC_BACKUP_KEY
```

3. Dừng máy chủ.
4. Đổi tên `clinic.db` đang có (và `-wal`, `-shm`) thành `clinic.db.truoc-khoi-phuc`. Không xóa.
5. Chép tệp vừa giải mã vào đúng chỗ, tên `clinic.db`.
6. Chạy máy chủ, kiểm dữ liệu. Sai thì đổi tên ngược lại.

Dữ liệu nhập sau thời điểm sao lưu sẽ không có trong bản khôi phục: ghi lại để nhập bù.

### 4.5. Lộ khóa hoặc mất máy chủ vào tay người khác

1. Đổi mật khẩu `sysadmin` và mật khẩu chủ các phòng khám. Đăng xuất mọi phiên.
2. Tạo mã khôi phục mới (mã cũ hết dùng).
3. Đổi khóa sao lưu: bản sao lưu cũ vẫn cần khóa cũ, giữ khóa cũ kèm ngày.
4. Đổi khóa chủ: chưa có công cụ một lệnh. Dừng máy chủ, chép thư mục dữ liệu, liên hệ nhà phát triển. Không tự sửa `platform.db`.
5. Lộ dữ liệu cá nhân có thể phải báo cơ quan quản lý và người bệnh trong thời hạn luật định: hỏi luật sư ngay.

### 4.6. Mất khóa ký app Android

Dữ liệu không bị ảnh hưởng. Chỉ không cập nhật được app đã cài.

1. Đổi tên thư mục `.bonedoc-signing` cũ nếu còn sót.
2. Dựng lại: `node scripts/build-android.js --url https://<tên miền>` (tự tạo khóa mới, ghi `config/android-assetlinks.json`).
3. Đưa `config/android-assetlinks.json` mới lên máy chủ thật.
4. Trên mỗi điện thoại: gỡ app cũ, cài app mới. App đã lên Google Play: nhờ Google hỗ trợ đổi khóa tải lên.

---

## 5. Kiểm tra nhanh mỗi tháng

| Kiểm | Cách |
|---|---|
| Mã khôi phục còn khớp | `/platform` > Cấu hình hệ thống: dòng "Mã khôi phục khóa chủ" là Đạt |
| Sao lưu chạy đều | phần mềm phòng khám > Sao lưu: bản mới nhất trong ngày |
| Bản chép ngoài máy có thật | mở ổ USB / máy khác, thấy tệp mới |
| Giấy mã khôi phục còn | xem hai nơi cất |
| Thử khôi phục | diễn tập mỗi quý (mục 2, bước 7) |
