# Bản Windows (app khách và bộ cài máy chủ)

Có hai bộ cài, chọn theo việc bạn làm:

| Tệp (`release\`) | Dùng cho | Quyền | Cài vào |
|---|---|---|---|
| `Bonedoc-<ver>-Windows-Setup.exe` | Máy của nhân viên: mở Bonedoc trong cửa sổ riêng, có biểu tượng | Người dùng thường (không cần quản trị) | `%LOCALAPPDATA%\Programs\Bonedoc` |
| `Bonedoc-Server-<ver>-Windows-Setup.exe` | Máy chủ của phòng khám (đã gồm Node, không cần cài thêm gì) | **Quản trị** (tự hiện hộp thoại UAC) | `C:\Bonedoc` |
| `Bonedoc-<ver>-Windows-Portable.zip` | Bản mang đi của app khách (giải nén là chạy, không cài) | Người dùng thường | tùy bạn |

## Dựng

```
node scripts/build-windows.js [--url https://phongkham.vn]
```

- Cần Windows có sẵn `csc.exe` (.NET Framework 4), `iexpress.exe`, `tar.exe`. Không cần cài thêm gì. Lần đầu tải Node chính thức và gói NuGet `Microsoft.Web.WebView2` (bản và SHA-256 ghi cố định trong `scripts\build-windows.js`) vào `release\.cache`.
- Giao diện được dựng lại và đóng vào app (`web\` + `web\bundle.json`, xem `scripts\pkg\common.js` `buildAppBundle`).
- `--url` (hoặc biến `PUBLIC_URL`) là địa chỉ máy chủ điền sẵn trong hộp hỏi ở lần mở đầu của app khách. Không có thì hộp để trống.
- Tệp ra nằm thẳng trong `release\`. Kiểm: `node --test --no-warnings tests/pkg-windows.test.js`.
- Mã nguồn: `packaging\windows\` (`Bonedoc.cs`, `cai-may-khach.ps1`, `cai-may-chu.ps1`, hai tệp `.cmd`).

## App khách

**Cài:** chạy `Bonedoc-<ver>-Windows-Setup.exe`. Bộ cài chép app vào `%LOCALAPPDATA%\Programs\Bonedoc`, tạo lối tắt ở Start Menu và màn hình nền, thêm mục "Bonedoc" vào *Settings > Apps* rồi mở app.

**Lần đầu mở:** app hỏi địa chỉ máy chủ (ví dụ `https://phongkham.vn` hoặc `http://192.168.1.10:3000`). Địa chỉ phải có dạng `http(s)://tên-máy[:cổng]`, không có đường dẫn. App lưu vào `%APPDATA%\Bonedoc\settings.json`. Muốn đổi: chạy `Bonedoc.exe --cai-dat`.

**Chỉ mở máy chủ Bonedoc:** trước khi lưu và mỗi lần mở, app hỏi `GET /api/platform/public/build`. Địa chỉ trả lời mà không phải máy chủ Bonedoc (trang web khác như `youtube.com`, lỗi 404, chuyển hướng) thì app không lưu, không mở trang đó, chỉ hiện "Đây không phải máy chủ Bonedoc" với nút **Đổi địa chỉ máy chủ**. Chưa tới được máy chủ (tắt máy, mất mạng, lỗi 5xx) thì app hỏi có lưu không, và khi mở thì dùng giao diện trong app. Kiểm nhanh một địa chỉ: `Bonedoc.exe --kiem-may-chu --url <địa chỉ>` (dòng cuối `MAY-CHU BONEDOC ...`, `MAY-CHU KHAC` hoặc `MAY-CHU KHONG-TOI`).

**Giao diện ở đâu:** nằm sẵn trong thư mục cài (`web\`), hiển thị bằng WebView2 (bộ hiển thị Edge có sẵn trên Windows 10/11; thiếu thì app chỉ trang tải của Microsoft). App chỉ gọi máy chủ cho `/api/...`. Vẫn đúng địa chỉ máy chủ nên đăng nhập, cookie, CSP như bản web. Mở app, app hỏi `GET /api/platform/public/build`: khác bản giao diện trong app thì lấy giao diện từ máy chủ (để khớp API, nên cập nhật app); không tới được máy chủ thì vẫn mở giao diện trong app và báo mất mạng. Dữ liệu WebView2 (phiên đăng nhập) ở `%LOCALAPPDATA%\Bonedoc\WebView2`. Liên kết ngoài mở bằng trình duyệt mặc định.

**Đổi địa chỉ máy chủ trong app:** Alt+Space > "Đổi địa chỉ máy chủ..." (hoặc `Bonedoc.exe --cai-dat`).

**Kiểm mà không mở cửa sổ:** `Bonedoc.exe --in-lenh` in 3 dòng: `DIA-CHI <máy chủ>/quan-ly`, `GIAO-DIEN <mã bản>`, `WEBVIEW2 <bản>` (hoặc `THIEU`).

**Nâng cấp:** chạy bộ cài mới. Bộ cài đóng app đang mở, xóa hẳn tệp cũ của app (kể cả giao diện cũ) rồi chép bản mới. Địa chỉ máy chủ đã lưu được giữ.

**Gỡ:** *Settings > Apps > Bonedoc > Uninstall*. Gỡ xóa app và lối tắt, KHÔNG xóa `%APPDATA%\Bonedoc` (địa chỉ đã lưu) và `%LOCALAPPDATA%\Bonedoc` (dữ liệu WebView2). Xóa tay hai thư mục này nếu muốn sạch hẳn.

## Bộ cài máy chủ

**Cài:** chạy `Bonedoc-Server-<ver>-Windows-Setup.exe`, bấm Yes ở hộp thoại UAC. Bộ cài:

1. Tạo `C:\Bonedoc` với `app\` (mã), `node\` (Node.js), `data\` (dữ liệu), `secrets\` (khóa và tệp môi trường). Nhật ký chạy nằm ở `app\logs\bonedoc.log` (bộ cài có sẵn của `deploy\windows\install-service.ps1` đặt cố định ở đó; bộ cài giữ lại khi nâng cấp).
2. **Lần đầu:** tạo trên chính máy này khóa dữ liệu `secrets\clinic.key` và khóa sao lưu `secrets\backup.key` (mỗi khóa 32 byte ngẫu nhiên, 64 ký tự hex), và tệp môi trường `secrets\bonedoc.env` (`NODE_ENV=production`, `HTTPS=1`, `TRUST_PROXY=1`, `HOST=127.0.0.1`, `PORT=3000`, `TZ=Asia/Ho_Chi_Minh`, `DATA_DIR`, `CLINIC_KEY_FILE`, `CLINIC_BACKUP_KEY`). Khóa không bao giờ nằm trong bộ cài hay thư mục dữ liệu.
3. Đặt múi giờ hệ thống thành "SE Asia Standard Time" nếu máy đang ở múi khác (`docs\VAN_HANH.md` mục 7). Chỉ làm ở lần cài đầu.
4. Khóa quyền bằng mã nhóm (SID): `C:\Bonedoc` và `node\` chỉ SYSTEM + Administrators ghi (Users chỉ đọc), `secrets\` và `data\` chỉ SYSTEM + Administrators; tệp `bonedoc.env` chỉ đọc. Thư mục `app\`, `data\`, logs do `deploy\windows\install-service.ps1` khóa như `docs\VAN_HANH.md` mục 8.
5. Đăng ký tác vụ "Bonedoc" (Task Scheduler, tài khoản SYSTEM, chạy lúc khởi động máy, tự chạy lại khi lỗi) bằng chính `deploy\windows\install-service.ps1`, rồi chờ máy chủ lên.
6. Mở `http://127.0.0.1:3000/platform` trong trình duyệt và hiện hộp nhắc.

Máy chủ chỉ nghe `127.0.0.1:3000`. Muốn phòng khám và người bệnh vào từ ngoài, đặt HTTPS (Caddy hoặc IIS) ở trước như `deploy\Caddyfile` và `docs\VAN_HANH.md`, rồi thêm dòng `PUBLIC_URL=https://tên-miền` vào `secrets\bonedoc.env` và khởi động lại tác vụ (`Restart-Computer`, hoặc `Stop-ScheduledTask Bonedoc; Start-ScheduledTask Bonedoc`).

**SAO LƯU KHÓA (bắt buộc):** chép `C:\Bonedoc\secrets\clinic.key` và `backup.key` ra nơi riêng, tách khỏi máy chủ (USB cất két, trình quản lý mật khẩu). Mất khóa là mất dữ liệu đã mã hóa, không khôi phục được. Mật khẩu quản trị lần đầu nằm ở `C:\Bonedoc\data\sysadmin-initial-password.txt`: đăng nhập, đổi mật khẩu, bật 2FA rồi xóa tệp.

**Nâng cấp:** chạy bộ cài mới. Nó dừng tác vụ, thay `app\` và `node\`, giữ nguyên `data\`, `secrets\` (khóa, tệp môi trường kể cả chỗ bạn đã sửa) và nhật ký, đăng ký lại tác vụ và khởi động lại. Nếu `data\` đã có dữ liệu mà thiếu `secrets\clinic.key`, bộ cài dừng (không tạo khóa mới, vì khóa mới làm dữ liệu cũ không mở được): chép lại khóa cũ rồi chạy lại. Phiên bản mới cần biến môi trường mới thì tệp `bonedoc.env` cũ không tự thêm: xem `deploy\.env.example` trong `app\`.

**Gỡ:** *Settings > Apps > Bonedoc máy chủ > Uninstall*, hoặc `powershell -ExecutionPolicy Bypass -File C:\Bonedoc\cai-may-chu.ps1 -GoCai` (PowerShell chạy bằng quyền quản trị). Gỡ xóa tác vụ, `app\` và `node\`; KHÔNG xóa `C:\Bonedoc\data` và `C:\Bonedoc\secrets`. Muốn xóa hẳn dữ liệu, tự xóa hai thư mục đó (nhớ đã sao lưu).

**Tham số cho người quản trị** (chạy `C:\Bonedoc\cai-may-chu.ps1` hoặc bản trong gói): `-ThuMuc <thư mục>`, `-Cong <số>` (chỉ lúc tạo tệp môi trường), `-GoCai`, `-KhongDichVu` (chế độ thử: không đăng ký dịch vụ, không khóa quyền, không cần quản trị; dùng để kiểm).

## Cảnh báo SmartScreen

Hai bộ cài và `Bonedoc.exe` chưa có chữ ký số, nên Windows hiện "Windows protected your PC" (SmartScreen) và có thể ghi "Unknown publisher". Cách mở: bấm **More info**, rồi **Run anyway**. Với tệp tải về: chuột phải tệp > Properties > tích **Unblock** > OK cũng được.

Muốn hết cảnh báo: mua chứng thư ký mã (Authenticode) từ một tổ chức cấp chứng thư (loại EV hiện uy tín ngay, loại OV phải tích lũy lượt tải), rồi ký bằng `signtool sign /fd SHA256 /tr <máy chủ dấu thời gian> /td SHA256 /f <chứng thư>.pfx <tệp>.exe` cho cả ba tệp. Đặt tệp `.pfx` ngoài thư mục dự án. Dự án chưa có chứng thư nên chưa ký.

Phần mềm diệt virus đôi khi cũng báo nhầm bộ cài tự giải nén của IExpress; báo lại cho hãng hoặc thêm vào danh sách tin cậy.
