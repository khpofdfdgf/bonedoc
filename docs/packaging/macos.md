# Bonedoc cho macOS

App khách `Bonedoc.app`: mở máy chủ Bonedoc của phòng khám trong cửa sổ riêng, có biểu tượng trong Dock. Giao diện là chính trang web của máy chủ, không có bản riêng.

Tệp ra (thư mục `release/`):

| Tệp | Dùng để |
|---|---|
| `Bonedoc-<ver>-macOS.dmg` | Kéo thả cài đặt (xem "Đây là ảnh ISO" bên dưới) |
| `Bonedoc-<ver>-macOS.zip` | Giải nén ra `Bonedoc.app`, dùng khi `.dmg` không mở được |

## Dựng

```
node scripts/build-macos.js                              # app hỏi địa chỉ máy chủ ở lần mở đầu
node scripts/build-macos.js --url https://phongkham.vn   # điền sẵn địa chỉ đó
```

Dựng được ngay trên Windows, không cần máy Mac: `tar.exe` (bsdtar) ghi ảnh ISO 9660 + Rock Ridge từ một danh sách mtree, nhờ đó đặt được quyền chạy `0755` cho kịch bản khởi chạy và lối tắt `Applications`. Mã nguồn nằm ở `packaging/macos/` (`Bonedoc.sh` là chương trình chính, `Info.plist.in` là mẫu thông tin app). Biểu tượng `.icns` tự tạo từ `scripts/gen-app-icons.js` (ảnh PNG 16 đến 1024).

## Cài

1. Mở tệp `.dmg` (bấm đúp). Một ổ đĩa tên `Bonedoc` hiện ra.
2. Kéo `Bonedoc` vào `Applications` (lối tắt nằm ngay trong cửa sổ).
3. Mở Bonedoc từ Launchpad hoặc thư mục Applications. Lần đầu app hỏi **địa chỉ máy chủ** của phòng khám (ví dụ `https://phongkham.vn`) và lưu lại ở `~/Library/Application Support/Bonedoc/server-url`.

App mở máy chủ bằng Google Chrome, Microsoft Edge hoặc Brave (theo thứ tự đó) ở chế độ cửa sổ riêng với hồ sơ riêng `~/Library/Application Support/Bonedoc/Profile`. Máy không có trình duyệt nào trong ba loại này thì mở bằng trình duyệt mặc định (Safari). Thông báo đẩy, camera và các tính năng khác chạy như trên trang web.

## Mở lần đầu: macOS sẽ chặn

Bản này **chưa ký và chưa công chứng** (không có chứng thư Apple Developer ID), nên Gatekeeper chặn ở lần mở đầu với thông báo kiểu "không thể mở vì nhà phát triển không xác minh được". Cách mở:

- **macOS 13 (Ventura) trở lên:** bấm **Hủy** hoặc **Đã hiểu** ở hộp thoại, mở **Cài đặt hệ thống > Quyền riêng tư & Bảo mật**, kéo xuống mục **Bảo mật**, bấm **Vẫn mở** cạnh dòng nói về Bonedoc, nhập mật khẩu máy rồi bấm **Mở**.
- **macOS 12 trở xuống:** bấm chuột phải (hoặc Control + bấm) vào `Bonedoc` > **Mở** > **Mở**.
- Cách chắc chắn khi hai cách trên không hiện: mở **Terminal**, chạy
  `xattr -dr com.apple.quarantine /Applications/Bonedoc.app`
  rồi mở app như thường.

Chỉ cần làm một lần cho mỗi máy.

## Đổi địa chỉ máy chủ

Mở Terminal, chạy `/Applications/Bonedoc.app/Contents/MacOS/Bonedoc --cai-dat`. Hoặc xóa tệp `~/Library/Application Support/Bonedoc/server-url`, lần mở sau app hỏi lại.

## Gỡ

Kéo `Bonedoc.app` ra Thùng rác. Địa chỉ đã lưu và hồ sơ trình duyệt riêng nằm ở `~/Library/Application Support/Bonedoc` (xóa thư mục này nếu muốn dọn hẳn). App không lưu dữ liệu bệnh nhân.

## Đây là ảnh ISO đặt đuôi .dmg

Máy dựng không có `hdiutil`, nên `.dmg` ở đây là **ảnh đĩa ISO 9660 (Rock Ridge + Joliet)** đặt đuôi `.dmg`. macOS mở được như ổ đĩa thường (bấm đúp), và `hdiutil attach` cũng nhận. Nó không nén và không phải DMG chuẩn (UDIF). Khác biệt này không ảnh hưởng người dùng; muốn có DMG chuẩn có ký và công chứng thì cần một máy Mac cùng tài khoản Apple Developer (xem bên dưới). Bản `.zip` là phương án dự phòng.

## Việc cần người thật

- **Thử trên máy Mac thật.** Chưa thử trên Mac. Đã kiểm bằng máy: đọc lại ISO và `.zip` (quyền, lối tắt), `Info.plist` là XML plist đúng khóa, đầu `.icns` và các ảnh PNG, `bash -n` và chạy thử kịch bản khởi chạy với `--in-lenh`. Chưa kiểm: hộp thoại hỏi địa chỉ (`osascript`), Gatekeeper, mở thật bằng Chrome / Edge.
- **Ký và công chứng** (để hết cảnh báo ở lần mở đầu): cần máy Mac, Xcode, tài khoản Apple Developer (có phí hằng năm) và chứng thư Developer ID Application. Các bước: ký `Bonedoc.app` bằng `codesign --options runtime`, tạo DMG bằng `hdiutil create`, ký DMG, gửi `xcrun notarytool submit --wait`, rồi `xcrun stapler staple`.
- **Kiến trúc:** kịch bản shell chạy trên cả Mac Intel và Apple Silicon, không cần Rosetta.
