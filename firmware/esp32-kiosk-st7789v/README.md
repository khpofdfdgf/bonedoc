# Kiosk ESP32-S3 + ST7789V

Bản kiosk lấy số chạy trực tiếp trên ESP32-S3, dùng màn hình ST7789V 240×320 và cảm ứng
XPT2046. Firmware dùng cùng API công khai với kiosk React, không đọc dữ liệu bệnh nhân ngoài
phạm vi API kiosk.

## Chức năng

- Màn hình chờ hiển thị tên phòng khám, trạng thái giấy.
- Nhập CCCD 12 số hoặc số điện thoại bằng bàn phím cảm ứng.
- Xác nhận bệnh nhân bằng tên viết tắt và năm sinh.
- Check-in lịch hẹn, chọn BHYT/dịch vụ, chọn phòng khám.
- Hiển thị số thứ tự, phòng, số người chờ và QR theo dõi.
- Đăng ký nhanh khi chưa có hồ sơ.
- Tự về màn hình chờ sau 60 giây; màn hình phiếu tự đóng sau 20 giây.
- Báo lỗi máy in về trang quản trị.

Không có camera quét QR CCCD và không điều khiển máy in nhiệt. Nút **BAO LOI IN** gửi cảnh
báo cho nhân viên. Bản này không hiển thị dấu tiếng Việt vì dùng font ASCII tích hợp của
TFT_eSPI; tên đăng ký nhanh nhập không dấu.

## Phần cứng mặc định

| Chân màn hình | ESP32-S3 DevKitC-1 | Ghi chú |
|---|---:|---|
| VCC | 3V3 | Không cấp 5V cho logic |
| GND | GND | |
| SCL / SCK | GPIO18 | SPI clock |
| SDA / MOSI | GPIO20 | SPI data |
| MISO | GPIO19 | Có thể bỏ qua nếu màn không có chân này |
| CS | GPIO5 | |
| DC | GPIO16 | |
| RST | GPIO17 | |
| BL | GPIO21 | Có thể nối 3V3 nếu không cần điều khiển |

Cảm ứng XPT2046 dùng **bus SPI riêng**, không nối chung với màn hình:

| Chân cảm ứng | ESP32-S3 | Ghi chú |
|---|---:|---|
| T_CLK | GPIO12 | Clock riêng |
| T_DIN | GPIO11 | MOSI riêng |
| T_DO | GPIO13 | MISO riêng |
| T_CS | GPIO14 | Chip select riêng |
| T_IRQ | GPIO15 | Ngắt cảm ứng |

Không nối T_CLK/T_DIN/T_DO vào GPIO18/20/19 của màn hình. Nếu màn hình chỉ có 7 chân và
không có cảm ứng, cần thêm touch ngoài; firmware hiện tại cần cảm ứng để thao tác.

## Cài đặt

1. Cài PlatformIO.
2. Sao chép cấu hình bí mật:

```powershell
cd U:\baichientruong\firmware\esp32-kiosk-st7789v
Copy-Item src\secrets.example.h src\secrets.h
```

3. Sửa `src/secrets.h`:

```cpp
#define KIOSK_WIFI_SSID "WiFi phong kham"
#define KIOSK_WIFI_PASSWORD "mat khau"
#define KIOSK_BASE_URL "http://192.168.1.10:3000"
#define KIOSK_TOKEN "K..."
#define KIOSK_CLINIC_CODE "PK001"   // de trong neu may chu khong yeu cau
```

Lấy `KIOSK_TOKEN` tại trang quản trị tiếp đón, mục kiosk. Mã chỉ hiện khi tạo hoặc đổi mã.
Không đưa `secrets.h` vào git.

4. Build và nạp:

```powershell
 pio run
 pio run -t upload
 pio device monitor
```

Firmware đầu ra: `.pio/build/esp32-s3/firmware.bin`.

Lần đầu có cảm ứng, màn hình yêu cầu chạm 4 góc để hiệu chuẩn. Dữ liệu lưu trong NVS.
Muốn hiệu chuẩn lại, xóa NVS bằng `pio run -t erase` rồi nạp lại firmware.

## Màn hình và màu sắc

Firmware dùng `TFT_eSPI`, driver `ST7789_DRIVER`, 240×320, SPI 40 MHz. Nếu màu bị đảo,
thử thêm cờ build `-DTFT_INVERSION_ON=1`. Nếu đỏ và xanh bị đổi chỗ, thêm
`-DTFT_RGB_ORDER=TFT_BGR` hoặc `TFT_RGB` tùy lô màn hình.

Nếu cảm ứng lệch trục, đổi rotation hoặc hiệu chuẩn lại. Các tham số chân màn hình nằm trong `platformio.ini`; chân cảm ứng nằm trong
`src/config.h`; logic màn hình nằm trong `src/main.cpp`.

## API và bảo mật

- `GET /api/public/kiosk/config?k=...`
- `POST /api/public/kiosk/identify`
- `POST /api/public/kiosk/ticket`
- `POST /api/public/kiosk/register`
- `POST /api/public/kiosk/report`

Mỗi request gửi mã kiosk, các request POST gửi trong JSON `k`. Nếu máy chủ đa phòng
khám, firmware gửi thêm header `X-Clinic`.

Mặc định dùng HTTP trong LAN. Với HTTPS, khai báo `KIOSK_CA_CERT` trong `secrets.h`.
Nếu không khai báo, firmware gọi `setInsecure()` để thử nghiệm; không dùng cách đó khi
vận hành thật vì không xác minh máy chủ.

Mã kiosk nằm trong firmware và có thể bị đọc nếu ai đó lấy được thiết bị. Đặt kiosk ở nơi
kiểm soát, đổi mã khi mất thiết bị và tắt kiosk trong trang quản trị. Không ghi log CCCD,
phiên làm việc hoặc token ra Serial.

## Giới hạn hiện tại

- Không quét QR CCCD bằng camera.
- Không in phiếu nhiệt và không tự phát hiện hết giấy.
- Bàn phím tên chỉ có A–Z, số và dấu cách; tên gửi lên máy chủ không dấu.
- Chỉ hỗ trợ một thiết bị kiosk trên một firmware. Muốn nhiều kiosk cần build từng mã
  hoặc thêm màn hình cấu hình lưu NVS.
- Chưa có OTA, captive portal hay màn hình cấu hình WiFi.
