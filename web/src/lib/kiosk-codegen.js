// Bộ sinh mã nguồn firmware Kiosk BoneDoc (config.h, bonedoc_kiosk.ino, platformio.ini, pins.json)
// thuần JavaScript, không phụ thuộc thư viện ngoài.
// Hỗ trợ đa board, đa màn hình, driver XPT2046 trực tiếp (dùng chung/tách SPI + hiệu chỉnh 3 điểm lưu NVS),
// font UTF-8 tiếng Việt (U8g2_for_Adafruit_GFX trên ESP32 TFT), nút vật lý/MCP23017, và trọn bộ luồng lấy số Kiosk.
import { BOARDS, DISPLAYS, TOUCHES } from './kiosk-presets.js';

const cStr = (s) => `"${String(s ?? '')
  .replace(/\\/g, '\\\\')
  .replace(/"/g, '\\"')
  .replace(/\r/g, '\\r')
  .replace(/\n/g, '\\n')}"`;

const pinNum = (v) => {
  const n = Number(v);
  return Number.isInteger(n) && n >= 0 ? n : -1;
};

const mcpPinToIndex = (name) => {
  if (!name || typeof name !== 'string') return -1;
  const m = /^GP([AB])([0-7])$/.exec(name.trim().toUpperCase());
  if (!m) return -1;
  return (m[1] === 'B' ? 8 : 0) + Number(m[2]);
};

const hexAddr = (val, fallback) => {
  const s = String(val || '').trim();
  if (/^0x[0-9a-f]{1,2}$/i.test(s) && Number(s) > 0) return s;
  return fallback;
};

export function generateConfigHeader(cfg) {
  const b = BOARDS[cfg.board_id] || BOARDS.custom;
  const d = DISPLAYS[cfg.display_id] || DISPLAYS.none;
  const t = TOUCHES[cfg.touch_id] || TOUCHES.none;
  const p = cfg.pins || {};
  const m = cfg.mcp || {};
  const serverClean = String(cfg.server_url || '').trim().replace(/\/+$/, '');
  const dispAddr = hexAddr(cfg.display_addr, d.defaultAddr || '0x3C');
  const touchAddr = hexAddr(cfg.touch_addr, t.defaultAddr || '0x38');
  const mcpAddr = hexAddr(m.addr, '0x20');
  const is8266 = b.chip === 'esp8266';
  const isColorTft = d.driver === 'ST7789' || d.driver === 'ST7735' || d.driver === 'ILI9341';
  const rot = Number(cfg.display_rotation) || 0;
  const isAizawaPortrait = b.id === 'esp32s3_aizawa' && rot === 0 && t.id === 'xpt2046';
  const touchSwap = cfg.touch_swap_xy !== undefined ? (cfg.touch_swap_xy ? 1 : 0) : (rot % 2 === 1 ? 1 : 0);
  const touchInvX = cfg.touch_invert_x !== undefined ? (cfg.touch_invert_x ? 1 : 0) : 0;
  const touchInvY = cfg.touch_invert_y !== undefined ? (cfg.touch_invert_y ? 1 : 0) : (isAizawaPortrait ? 1 : 0);

  return `// Tự động sinh bởi BoneDoc Kiosk Studio
// Board: ${b.label} | Màn hình: ${d.label} | Cảm ứng: ${t.label}
#pragma once

// ===== Định danh & kết nối máy chủ BoneDoc =====
#define KIOSK_DEVICE_NAME    ${cStr(cfg.device_name || 'KIOSK-01')}
#define KIOSK_SERVER_URL     ${cStr(serverClean)}
#define KIOSK_CLINIC_CODE    ${cStr(String(cfg.clinic_code || '').trim().toUpperCase())}
#define KIOSK_TOKEN          ${cStr(String(cfg.kiosk_key || '').trim())}
#define KIOSK_OTA_URL        ${cStr(String(cfg.ota_url || '').trim())}

// ===== Wi-Fi =====
#define WIFI_SSID            ${cStr(cfg.wifi_ssid || '')}
#define WIFI_PASSWORD        ${cStr(cfg.wifi_pass || '')}

// ===== Serial & Thời gian =====
#define SERIAL_BAUD          ${Number(cfg.serial_baud) || 115200}
#define IDLE_SECONDS         ${Number(cfg.idle_seconds) || 60}
#define TICKET_SECONDS       15
#define POLL_INTERVAL_SEC    ${Number(cfg.poll_interval_sec) || 15}

// ===== Board & Màn hình =====
#define BOARD_ID             ${cStr(b.id)}
#define IS_ESP8266           ${is8266 ? 1 : 0}
#define USE_VN_FONT          ${!is8266 && isColorTft ? 1 : 0}
#define DISPLAY_DRIVER_${d.driver} 1
#define DISPLAY_BUS_SPI      ${d.bus === 'spi' ? 1 : 0}
#define DISPLAY_BUS_I2C      ${d.bus === 'i2c' ? 1 : 0}
#define DISPLAY_WIDTH        ${d.width}
#define DISPLAY_HEIGHT       ${d.height}
#define DISPLAY_ROTATION     ${rot}
#define DISPLAY_INVERT       ${cfg.display_invert ? 1 : 0}
#define DISPLAY_I2C_ADDR     ${dispAddr}

// ===== Chân màn hình =====
#define PIN_TFT_SCK          ${pinNum(p.tft_sck)}
#define PIN_TFT_MOSI         ${pinNum(p.tft_mosi)}
#define PIN_TFT_MISO         ${pinNum(p.tft_miso)}
#define PIN_TFT_CS           ${pinNum(p.tft_cs)}
#define PIN_TFT_DC           ${pinNum(p.tft_dc)}
#define PIN_TFT_RST          ${pinNum(p.tft_rst)}
#define PIN_TFT_BL           ${pinNum(p.tft_bl)}
#define PIN_I2C_SDA          ${pinNum(p.i2c_sda)}
#define PIN_I2C_SCL          ${pinNum(p.i2c_scl)}

// ===== Cảm ứng (${t.label}) =====
#define TOUCH_DRIVER_${t.id.toUpperCase()} 1
#define TOUCH_ENABLED        ${t.id !== 'none' ? 1 : 0}
#define TOUCH_BUS_SPI        ${t.bus === 'spi' ? 1 : 0}
#define TOUCH_BUS_I2C        ${t.bus === 'i2c' ? 1 : 0}
#define TOUCH_I2C_ADDR       ${touchAddr}
#define TOUCH_ROTATION       ${Number(cfg.touch_rotation) || 0}
#define TOUCH_SPI_HZ         1500000
#define TOUCH_Z_MIN          ${Number(cfg.touch_z_min) || 280}
#define TOUCH_SWAP_XY        ${touchSwap}
#define TOUCH_INVERT_X       ${touchInvX}
#define TOUCH_INVERT_Y       ${touchInvY}
#define TOUCH_CAL_MIN_X      240
#define TOUCH_CAL_MAX_X      3850
#define TOUCH_CAL_MIN_Y      240
#define TOUCH_CAL_MAX_Y      3850
#define PIN_TOUCH_CS         ${pinNum(p.touch_cs)}
#define PIN_TOUCH_IRQ        ${pinNum(p.touch_irq)}
#define PIN_TOUCH_RST        ${pinNum(p.touch_rst)}
#define PIN_TOUCH_SCK        ${pinNum(p.touch_sck)}
#define PIN_TOUCH_MOSI       ${pinNum(p.touch_mosi)}
#define PIN_TOUCH_MISO       ${pinNum(p.touch_miso)}

// ===== Nút vật lý trực tiếp =====
#define BTN_ACTIVE_LOW       ${cfg.btn_active_low ? 1 : 0}
#define PIN_BTN_UP           ${pinNum(p.btn_up)}
#define PIN_BTN_DOWN         ${pinNum(p.btn_down)}
#define PIN_BTN_OK           ${pinNum(p.btn_ok)}
#define PIN_BTN_BACK         ${pinNum(p.btn_back)}
#define PIN_BTN_A            ${pinNum(p.btn_a)}
#define PIN_BTN_B            ${pinNum(p.btn_b)}
#define PIN_BTN_HELP         ${pinNum(p.btn_help)}

// ===== Bộ mở rộng I/O MCP23017 (I2C) =====
#define USE_MCP23017         ${cfg.use_mcp23017 ? 1 : 0}
#define MCP23017_ADDR        ${mcpAddr}
#define PIN_MCP_INT          ${pinNum(p.mcp_int)}
#define MCP_PIN_UP           ${mcpPinToIndex(m.up)}
#define MCP_PIN_DOWN         ${mcpPinToIndex(m.down)}
#define MCP_PIN_LEFT         ${mcpPinToIndex(m.left)}
#define MCP_PIN_RIGHT        ${mcpPinToIndex(m.right)}
#define MCP_PIN_OK           ${mcpPinToIndex(m.ok)}
#define MCP_PIN_A            ${mcpPinToIndex(m.a)}
#define MCP_PIN_B            ${mcpPinToIndex(m.b)}
#define MCP_PIN_BACK         ${mcpPinToIndex(m.back)}
#define MCP_PIN_HELP         ${mcpPinToIndex(m.help)}

// ===== Ngoại vi Kiosk =====
#define ENABLE_PRINTER       ${cfg.enable_printer ? 1 : 0}
#define PRINTER_BAUD         ${Number(cfg.printer_baud) || 9600}
#define PIN_PRINTER_TX       ${pinNum(p.printer_tx)}
#define PIN_PRINTER_RX       ${pinNum(p.printer_rx)}
#define PIN_PAPER_SENSOR     ${pinNum(p.paper_sensor)}

#define ENABLE_SCANNER       ${cfg.enable_scanner ? 1 : 0}
#define SCANNER_BAUD         ${Number(cfg.scanner_baud) || 9600}
#define PIN_SCANNER_TX       ${pinNum(p.scanner_tx)}
#define PIN_SCANNER_RX       ${pinNum(p.scanner_rx)}

#define PIN_BUZZER           ${pinNum(p.buzzer)}
#define PIN_STATUS_LED       ${pinNum(p.status_led)}
#define PIN_SD_CS            ${pinNum(p.sd_cs)}

#define ENABLE_AUDIO         ${cfg.enable_audio ? 1 : 0}
#define PIN_AMP_BCLK         ${pinNum(p.amp_bclk)}
#define PIN_AMP_LRC          ${pinNum(p.amp_lrc)}
#define PIN_AMP_DOUT         ${pinNum(p.amp_dout)}
#define PIN_AMP_SD           ${pinNum(p.amp_sd)}
`;
}

export function generateArduinoIno(cfg) {
  const b = BOARDS[cfg.board_id] || BOARDS.custom;
  const d = DISPLAYS[cfg.display_id] || DISPLAYS.none;
  const t = TOUCHES[cfg.touch_id] || TOUCHES.none;
  const is8266 = b.chip === 'esp8266';
  const isColorTft = d.driver === 'ST7789' || d.driver === 'ST7735' || d.driver === 'ILI9341';

  return `// =====================================================================
// BoneDoc Kiosk Firmware v2.0 — Tự động sinh bởi Kiosk Studio
// Board   : ${b.label}
// Màn hình: ${d.label} | Cảm ứng: ${t.label} | MCP23017: ${cfg.use_mcp23017 ? 'Bật' : 'Tắt'}
//
// Tính năng chính:
//   - Giao diện y tế BoneDoc rõ ràng, tự co giãn dọc (240x320) & ngang (320x240)
//   - Font UTF-8 tiếng Việt sắc nét (U8g2_for_Adafruit_GFX trên ESP32 TFT)
//   - Trọn bộ luồng Kiosk: Trang chủ -> Nhập mã (mã hẹn 9 số / mã BN / CCCD / SĐT)
//     -> Xác nhận tên che -> Check-in hẹn / Chọn phòng + BHYT/Dịch vụ -> In & hiện số
//   - Driver XPT2046 trực tiếp (dùng chung SPI hoặc HSPI riêng, median-of-5,
//     không khóa chết theo T_IRQ, tự bật lại PENIRQ sau mỗi lượt đọc, tự dò lỗi dây)
//   - Hiệu chỉnh cảm ứng 3 điểm trên màn hình (lệnh CALIBRATE) lưu thẳng vào NVS
//   - Kiểm tra cảm ứng trực tiếp (lệnh TEST_TOUCH hoặc nhấn giữ góc phải trên 3s)
//   - Điều khiển đầy đủ bằng cảm ứng HOẶC nút vật lý / MCP23017
//   - NVS không spam lỗi NOT_FOUND, Serial CLI chẩn đoán đầy đủ (gõ HELP)
// =====================================================================

#include "config.h"
#include <Arduino.h>
#include <Wire.h>
#include <SPI.h>
#include <ArduinoJson.h>
${is8266
    ? '#include <ESP8266WiFi.h>\n#include <ESP8266HTTPClient.h>\n#include <WiFiClientSecure.h>'
    : '#include <WiFi.h>\n#include <HTTPClient.h>\n#include <WiFiClientSecure.h>\n#include <Preferences.h>'}
${cfg.use_mcp23017 ? '#include <Adafruit_MCP23X17.h>' : ''}
${isColorTft ? '#include <Adafruit_GFX.h>' : ''}
${d.driver === 'ST7789' ? '#include <Adafruit_ST7789.h>' : ''}
${d.driver === 'ST7735' ? '#include <Adafruit_ST7735.h>' : ''}
${d.driver === 'ILI9341' ? '#include <Adafruit_ILI9341.h>' : ''}
${d.driver === 'SSD1306' ? '#include <Adafruit_GFX.h>\n#include <Adafruit_SSD1306.h>' : ''}
${d.driver === 'SH1106' ? '#include <U8g2lib.h>' : ''}
${d.driver === 'LCD_I2C' ? '#include <LiquidCrystal_I2C.h>' : ''}
${isColorTft && !is8266 ? '#include <U8g2_for_Adafruit_GFX.h>' : ''}
${t.id === 'ft6236' ? '#include <Adafruit_FT6206.h>' : ''}
${t.id === 'gt911' ? '#include <TAMC_GT911.h>' : ''}
${t.id === 'cst816s' ? '#include <CST816S.h>' : ''}

// Fallback nếu build cùng config.h đời cũ thiếu các macro hiệu chỉnh cảm ứng
#ifndef TOUCH_SPI_HZ
#define TOUCH_SPI_HZ     1500000
#endif
#ifndef TOUCH_Z_MIN
#define TOUCH_Z_MIN      280
#endif
#ifndef TOUCH_SWAP_XY
#define TOUCH_SWAP_XY    0
#endif
#ifndef TOUCH_INVERT_X
#define TOUCH_INVERT_X   0
#endif
#ifndef TOUCH_INVERT_Y
#define TOUCH_INVERT_Y   0
#endif
#ifndef TOUCH_CAL_MIN_X
#define TOUCH_CAL_MIN_X  240
#endif
#ifndef TOUCH_CAL_MAX_X
#define TOUCH_CAL_MAX_X  3850
#endif
#ifndef TOUCH_CAL_MIN_Y
#define TOUCH_CAL_MIN_Y  240
#endif
#ifndef TOUCH_CAL_MAX_Y
#define TOUCH_CAL_MAX_Y  3850
#endif
#ifndef TICKET_SECONDS
#define TICKET_SECONDS   15
#endif
#ifndef USE_VN_FONT
#define USE_VN_FONT      0
#endif

// ===== Bảng màu tương phản cao BoneDoc Dark Emerald (RGB565) =====
// Thiết kế riêng cho màn hình ST7789/ILI9341 đèn nền luôn sáng: chống lóa, chữ trắng dày sắc nét.
#define C_BG           0x08A3  // Nền xanh đen sâu
#define C_HEADER       0x0265  // Thanh tiêu đề xanh ngọc đậm
#define C_CARD         0x1146  // Nền thẻ nổi
#define C_CARD_BORDER  0x2B8D  // Viền thẻ sáng rõ
#define C_PRIMARY      0x054E  // Nút chính xanh ngọc sáng
#define C_PRIMARY_DK   0x0369  // Nút chính khi nhấn
#define C_MINT         0x0326  // Nền xanh nhạt
#define C_WHITE        0xFFFF
#define C_TEXT         0xFFFF  // Chữ chính trắng sáng
#define C_MUTED        0xBDF7  // Chữ phụ xám bạc rõ nét
#define C_BTN_SEC      0x1A08  // Nút phụ tối rõ viền
#define C_WARN         0xFEA0  // Vàng cam nổi bật
#define C_WARN_BG      0x41C0  // Nền cảnh báo đậm
#define C_DANGER       0xFB4C  // Đỏ san hô nổi bật
#define C_DANGER_BG    0x4041  // Nền lỗi đậm
#define C_OK           0x57F0  // Xanh lá sáng rõ
#define C_OK_BG        0x0305  // Nền thành công đậm
#define C_FOCUS        0xFFE0  // Viền vàng focus nút vật lý
#define C_FOOTER       0x0842  // Thanh chân trang & ô nhập tối sâu

// ===== Cấu hình chạy (lưu NVS Preferences trên ESP32) =====
struct RuntimeConfig {
  String deviceName;
  String serverUrl;
  String clinicCode;
  String kioskToken;
  String otaUrl;
  String wifiSsid;
  String wifiPass;
  int displayRot;
  bool displayInvert;
  int pinBtnUp, pinBtnDown, pinBtnOk, pinBtnBack, pinBtnA, pinBtnB, pinBtnHelp;
  int pinBuzzer, pinStatusLed, pinPaperSensor;
  // Tham số hiệu chỉnh cảm ứng
  int touchMinX, touchMaxX, touchMinY, touchMaxY;
  bool touchSwapXY, touchInvX, touchInvY;
  int touchZMin;
};

RuntimeConfig gCfg;
${is8266 ? '' : 'Preferences gPrefs;'}
${cfg.use_mcp23017 ? 'Adafruit_MCP23X17 gMcp;\nbool gMcpOk = false;' : ''}

// ===== Đối tượng màn hình & font =====
${d.driver === 'ST7789' ? (is8266 ? 'Adafruit_ST7789 tft(PIN_TFT_CS, PIN_TFT_DC, PIN_TFT_RST);' : 'Adafruit_ST7789 tft(&SPI, PIN_TFT_CS, PIN_TFT_DC, PIN_TFT_RST);') : ''}
${d.driver === 'ST7735' ? (is8266 ? 'Adafruit_ST7735 tft(PIN_TFT_CS, PIN_TFT_DC, PIN_TFT_RST);' : 'Adafruit_ST7735 tft(&SPI, PIN_TFT_CS, PIN_TFT_DC, PIN_TFT_RST);') : ''}
${d.driver === 'ILI9341' ? (is8266 ? 'Adafruit_ILI9341 tft(PIN_TFT_CS, PIN_TFT_DC, PIN_TFT_RST);' : 'Adafruit_ILI9341 tft(&SPI, PIN_TFT_CS, PIN_TFT_DC, PIN_TFT_RST);') : ''}
${isColorTft && !is8266 ? 'U8G2_FOR_ADAFRUIT_GFX u8f;' : ''}
${d.driver === 'SSD1306' ? 'Adafruit_SSD1306 oled(DISPLAY_WIDTH, DISPLAY_HEIGHT, &Wire, -1);' : ''}
${d.driver === 'SH1106' ? 'U8G2_SH1106_128X64_NONAME_F_HW_I2C u8g2(U8G2_R0, U8X8_PIN_NONE);' : ''}
${d.driver === 'LCD_I2C' ? 'LiquidCrystal_I2C lcd(DISPLAY_I2C_ADDR, DISPLAY_WIDTH, DISPLAY_HEIGHT);' : ''}

// ===== Đối tượng cảm ứng =====
${t.id === 'xpt2046' ? `
SPIClass *gTouchSpi = nullptr;
bool gTouchBitBang = false;
bool gTouchPresent = false;
int gLastRawX = 0, gLastRawY = 0, gLastZ1 = 0, gLastZ2 = 0, gLastZ = 0;
` : ''}
${t.id === 'ft6236' ? 'Adafruit_FT6206 gFtTouch;\nbool gTouchPresent = false;' : ''}
${t.id === 'gt911' ? 'TAMC_GT911 gGtTouch(PIN_I2C_SDA, PIN_I2C_SCL, PIN_TOUCH_IRQ, PIN_TOUCH_RST, DISPLAY_WIDTH, DISPLAY_HEIGHT);\nbool gTouchPresent = false;' : ''}
${t.id === 'cst816s' ? 'CST816S gCstTouch(PIN_I2C_SDA, PIN_I2C_SCL, PIN_TOUCH_RST, PIN_TOUCH_IRQ);\nbool gTouchPresent = false;' : ''}
${t.id === 'none' ? 'bool gTouchPresent = false;' : ''}

#if ENABLE_PRINTER && !IS_ESP8266
HardwareSerial PrinterSerial(1);
#endif

// ===== Màn hình & trạng thái phiên Kiosk =====
enum ScreenId : uint8_t {
  SCR_HOME = 0,
  SCR_INPUT,
  SCR_CONFIRM,
  SCR_ROOMS,
  SCR_TICKET,
  SCR_MESSAGE,
  SCR_TOUCH_TEST,
  SCR_CALIBRATE,
};

enum BtnAct : uint8_t {
  ACT_NONE = 0,
  ACT_START,
  ACT_REFRESH,
  ACT_HELP,
  ACT_DIGIT,
  ACT_CLR,
  ACT_BKSP,
  ACT_IDENTIFY,
  ACT_HOME,
  ACT_CONFIRM_YES,
  ACT_CONFIRM_NO,
  ACT_PAYER_SELF,
  ACT_PAYER_BHYT,
  ACT_CHECKIN_APPT,
  ACT_PICK_ROOM,
  ACT_PAGE_PREV,
  ACT_PAGE_NEXT,
  ACT_EXIT_TEST,
  ACT_RETRY_INPUT,
};

struct UiBtn {
  int16_t x, y, w, h;
  BtnAct act;
  int16_t val;
  uint16_t bg, fg, border;
  String label;
  bool bigAscii;
};

static const int MAX_BTNS = 24;
static const int MAX_ROOMS = 12;
static const int MAX_CANDS = 5;

UiBtn gBtns[MAX_BTNS];
int gBtnCount = 0;
int gFocusIdx = 0;

ScreenId gScreen = SCR_HOME;
String gClinicName = "Phòng khám BoneDoc";
String gKioskName = "Kiosk";
String gPaperStatus = "ok";
String gNetStatus = "Đang khởi động...";
bool gConfigOk = false;

String gRoomCodes[MAX_ROOMS];
String gRoomNames[MAX_ROOMS];
int gRoomCount = 0;
int gRoomPage = 0;

// Dữ liệu phiên lấy số hiện tại (xóa sạch khi về trang chủ để bảo mật)
String gInput = "";
String gSession = "";
int gCandCount = 0;
int gCandIdx = 0;
bool gCandHasPatient[MAX_CANDS];
String gCandName[MAX_CANDS];
int gCandBirthYear[MAX_CANDS];
bool gCandBhyt[MAX_CANDS];
bool gCandHasAppt[MAX_CANDS];
bool gCandApptToday[MAX_CANDS];
String gCandApptCode[MAX_CANDS];
String gCandApptDate[MAX_CANDS];
String gCandApptTime[MAX_CANDS];
String gCandApptDoctor[MAX_CANDS];
String gPayer = "self";

// Phiếu số vừa cấp
String gTkNo = "";
String gTkRoom = "";
String gTkCode = "";
String gTkWarn = "";
int gTkAhead = 0;

// Thông báo / lỗi tạm thời
String gMsgTitle = "";
String gMsgBody = "";
uint16_t gMsgColor = C_WARN;
bool gMsgRetryInput = false;

// Quản lý thời gian & polling
unsigned long gLastPollMs = 0;
unsigned long gLastWifiTryMs = 0;
unsigned long gLastActivityMs = 0;
unsigned long gLastBarMs = 0;
unsigned long gLastBtnDebounceMs = 0;
unsigned long gLastPaperCheckMs = 0;
int gLastPaperState = -1;
String gSerialLine = "";

// Trạng thái chạm (máy trạng thái xác nhận nhấn/nhả chống rung và xuyên màn hình)
bool gTouchWasDown = false;
int gTouchDownCount = 0;
int gTouchUpCount = 0;
unsigned long gTouchDownMs = 0;
unsigned long gLastTouchPollMs = 0;
unsigned long gLastTouchTapMs = 0;
unsigned long gTouchLockoutUntilMs = 0;
bool gWaitTouchRelease = false;
unsigned long gLastTestPrintMs = 0;
int gTouchDownX = 0, gTouchDownY = 0;
int gTouchStableX = 0, gTouchStableY = 0;
bool gTechLongPressFired = false;

// Trạng thái hiệu chỉnh cảm ứng 2 điểm
int gCalStep = 0;
int gCalRawX[2] = {0, 0};
int gCalRawY[2] = {0, 0};
bool gCalWaitingRelease = false;
int gCalStableCount = 0;
int gCalUpCount = 0;

// Trạng thái nút vật lý trước đó (chống lặp)
bool gPrevPhysBtn[7] = {false};
#if USE_MCP23017
bool gPrevMcpBtn[9] = {false};
#endif

// Forward declarations
void renderUi();
void goScreen(ScreenId s);
void resetSession();
void executeAction(BtnAct act, int16_t val);
bool fetchKioskConfig();
void apiReportStatus(const char *kind, const char *note = nullptr);
void pollSerial();
bool readTouchPoint(int &sx, int &sy, int &rx, int &ry);
bool readTouchRawDirect(int &rx, int &ry, int &z1, int &z2, int &z, int &irqLevel);

// ===== Tiện ích chuỗi & hiển thị UTF-8 =====
static int dispW() {
${isColorTft ? '  return tft.width();' : '  return DISPLAY_WIDTH;'}
}
static int dispH() {
${isColorTft ? '  return tft.height();' : '  return DISPLAY_HEIGHT;'}
}

static uint8_t utf8Step(const String &s, size_t i) {
  uint8_t c = (uint8_t)s[i];
  if ((c & 0xE0) == 0xC0) return 2;
  if ((c & 0xF0) == 0xE0) return 3;
  if ((c & 0xF8) == 0xF0) return 4;
  return 1;
}

static String utf8SafeSub(const String &s, size_t maxChars) {
  size_t i = 0, cnt = 0;
  while (i < s.length() && cnt < maxChars) {
    uint8_t step = utf8Step(s, i);
    if (i + step > s.length()) break;
    i += step;
    cnt++;
  }
  return s.substring(0, i);
}

static String vnFoldAscii(const String &in) {
  // Dùng làm bản dự phòng cho màn OLED/LCD/Serial khi không dùng font UTF-8
  String out;
  out.reserve(in.length());
  size_t i = 0;
  while (i < in.length()) {
    uint8_t c0 = (uint8_t)in[i];
    if (c0 < 0x80) { out += (char)c0; i++; continue; }
    uint32_t cp = '?';
    uint8_t step = utf8Step(in, i);
    if (step == 2 && i + 1 < in.length()) {
      cp = ((c0 & 0x1F) << 6) | ((uint8_t)in[i + 1] & 0x3F);
    } else if (step == 3 && i + 2 < in.length()) {
      cp = ((c0 & 0x0F) << 12) | (((uint8_t)in[i + 1] & 0x3F) << 6) | ((uint8_t)in[i + 2] & 0x3F);
    }
    i += step;
    if (cp == 0x0110) out += 'D';
    else if (cp == 0x0111) out += 'd';
    else if ((cp >= 0x00C0 && cp <= 0x00C3) || cp == 0x0102 || (cp >= 0x1EA0 && cp <= 0x1EB6 && cp % 2 == 0)) out += 'A';
    else if ((cp >= 0x00E0 && cp <= 0x00E3) || cp == 0x0103 || (cp >= 0x1EA1 && cp <= 0x1EB7 && cp % 2 == 1)) out += 'a';
    else if ((cp >= 0x00C8 && cp <= 0x00CA) || (cp >= 0x1EB8 && cp <= 0x1EC6 && cp % 2 == 0)) out += 'E';
    else if ((cp >= 0x00E8 && cp <= 0x00EA) || (cp >= 0x1EB9 && cp <= 0x1EC7 && cp % 2 == 1)) out += 'e';
    else if (cp == 0x00CC || cp == 0x00CD || cp == 0x0128 || cp == 0x1EC8 || cp == 0x1ECA) out += 'I';
    else if (cp == 0x00EC || cp == 0x00ED || cp == 0x0129 || cp == 0x1EC9 || cp == 0x1ECB) out += 'i';
    else if ((cp >= 0x00D2 && cp <= 0x00D5) || cp == 0x01A0 || (cp >= 0x1ECC && cp <= 0x1EE2 && cp % 2 == 0)) out += 'O';
    else if ((cp >= 0x00F2 && cp <= 0x00F5) || cp == 0x01A1 || (cp >= 0x1ECD && cp <= 0x1EE3 && cp % 2 == 1)) out += 'o';
    else if (cp == 0x00D9 || cp == 0x00DA || cp == 0x0168 || cp == 0x01AF || (cp >= 0x1EE4 && cp <= 0x1EF0 && cp % 2 == 0)) out += 'U';
    else if (cp == 0x00F9 || cp == 0x00FA || cp == 0x0169 || cp == 0x01B0 || (cp >= 0x1EE5 && cp <= 0x1EF1 && cp % 2 == 1)) out += 'u';
    else if (cp == 0x00DD || cp == 0x1EF2 || cp == 0x1EF4 || cp == 0x1EF6 || cp == 0x1EF8) out += 'Y';
    else if (cp == 0x00FD || cp == 0x1EF3 || cp == 0x1EF5 || cp == 0x1EF7 || cp == 0x1EF9) out += 'y';
    else if (cp == 0x00D7) out += 'x';
    else if (cp == 0x2013 || cp == 0x2014) out += '-';
    else if (cp == 0x2026) out += "...";
    else out += ' ';
  }
  return out;
}

static String maskTokenInUrl(String url) {
  int pos = url.indexOf("k=");
  if (pos < 0) return url;
  int end = url.indexOf('&', pos);
  if (end < 0) end = url.length();
  String tok = url.substring(pos + 2, end);
  if (tok.length() <= 6) return url.substring(0, pos + 2) + "***" + url.substring(end);
  return url.substring(0, pos + 2) + tok.substring(0, 5) + "..." + url.substring(end);
}

void beep(int ms = 25) {
  if (gCfg.pinBuzzer < 0) return;
  digitalWrite(gCfg.pinBuzzer, HIGH);
  delay(ms);
  digitalWrite(gCfg.pinBuzzer, LOW);
}

// ===== NVS Preferences (không spam lỗi NOT_FOUND khi mới nạp) =====
void loadConfig() {
  gCfg.deviceName     = KIOSK_DEVICE_NAME;
  gCfg.serverUrl      = KIOSK_SERVER_URL;
  gCfg.clinicCode     = KIOSK_CLINIC_CODE;
  gCfg.kioskToken     = KIOSK_TOKEN;
  gCfg.otaUrl         = KIOSK_OTA_URL;
  gCfg.wifiSsid       = WIFI_SSID;
  gCfg.wifiPass       = WIFI_PASSWORD;
  gCfg.displayRot     = DISPLAY_ROTATION;
  gCfg.displayInvert  = (DISPLAY_INVERT != 0);
  gCfg.pinBtnUp       = PIN_BTN_UP;
  gCfg.pinBtnDown     = PIN_BTN_DOWN;
  gCfg.pinBtnOk       = PIN_BTN_OK;
  gCfg.pinBtnBack     = PIN_BTN_BACK;
  gCfg.pinBtnA        = PIN_BTN_A;
  gCfg.pinBtnB        = PIN_BTN_B;
  gCfg.pinBtnHelp     = PIN_BTN_HELP;
  gCfg.pinBuzzer      = PIN_BUZZER;
  gCfg.pinStatusLed   = PIN_STATUS_LED;
  gCfg.pinPaperSensor = PIN_PAPER_SENSOR;
  gCfg.touchMinX      = TOUCH_CAL_MIN_X;
  gCfg.touchMaxX      = TOUCH_CAL_MAX_X;
  gCfg.touchMinY      = TOUCH_CAL_MIN_Y;
  gCfg.touchMaxY      = TOUCH_CAL_MAX_Y;
  gCfg.touchSwapXY    = (TOUCH_SWAP_XY != 0);
  gCfg.touchInvX      = (TOUCH_INVERT_X != 0);
  gCfg.touchInvY      = (TOUCH_INVERT_Y != 0);
  gCfg.touchZMin      = TOUCH_Z_MIN;

${is8266 ? '' : `
  if (gPrefs.begin("bonedoc", false)) {
    if (gPrefs.isKey("name"))    gCfg.deviceName     = gPrefs.getString("name", gCfg.deviceName);
    if (gPrefs.isKey("server"))  gCfg.serverUrl      = gPrefs.getString("server", gCfg.serverUrl);
    if (gPrefs.isKey("clinic"))  gCfg.clinicCode     = gPrefs.getString("clinic", gCfg.clinicCode);
    if (gPrefs.isKey("key"))     gCfg.kioskToken     = gPrefs.getString("key", gCfg.kioskToken);
    if (gPrefs.isKey("ota"))     gCfg.otaUrl         = gPrefs.getString("ota", gCfg.otaUrl);
    if (gPrefs.isKey("ssid"))    gCfg.wifiSsid       = gPrefs.getString("ssid", gCfg.wifiSsid);
    if (gPrefs.isKey("pass"))    gCfg.wifiPass       = gPrefs.getString("pass", gCfg.wifiPass);
    if (gPrefs.isKey("d_rot"))   gCfg.displayRot     = gPrefs.getInt("d_rot", gCfg.displayRot);
    if (gPrefs.isKey("d_inv"))   gCfg.displayInvert  = gPrefs.getBool("d_inv", gCfg.displayInvert);
    if (gPrefs.isKey("p_up"))    gCfg.pinBtnUp       = gPrefs.getInt("p_up", gCfg.pinBtnUp);
    if (gPrefs.isKey("p_dn"))    gCfg.pinBtnDown     = gPrefs.getInt("p_dn", gCfg.pinBtnDown);
    if (gPrefs.isKey("p_ok"))    gCfg.pinBtnOk       = gPrefs.getInt("p_ok", gCfg.pinBtnOk);
    if (gPrefs.isKey("p_bk"))    gCfg.pinBtnBack     = gPrefs.getInt("p_bk", gCfg.pinBtnBack);
    if (gPrefs.isKey("p_a"))     gCfg.pinBtnA        = gPrefs.getInt("p_a", gCfg.pinBtnA);
    if (gPrefs.isKey("p_b"))     gCfg.pinBtnB        = gPrefs.getInt("p_b", gCfg.pinBtnB);
    if (gPrefs.isKey("p_hp"))    gCfg.pinBtnHelp     = gPrefs.getInt("p_hp", gCfg.pinBtnHelp);
    if (gPrefs.isKey("p_bz"))    gCfg.pinBuzzer      = gPrefs.getInt("p_bz", gCfg.pinBuzzer);
    if (gPrefs.isKey("p_led"))   gCfg.pinStatusLed   = gPrefs.getInt("p_led", gCfg.pinStatusLed);
    if (gPrefs.isKey("p_pap"))   gCfg.pinPaperSensor = gPrefs.getInt("p_pap", gCfg.pinPaperSensor);
    if (gPrefs.isKey("tc_ok") && gPrefs.getBool("tc_ok", false)) {
      gCfg.touchMinX   = gPrefs.getInt("tc_minx", gCfg.touchMinX);
      gCfg.touchMaxX   = gPrefs.getInt("tc_maxx", gCfg.touchMaxX);
      gCfg.touchMinY   = gPrefs.getInt("tc_miny", gCfg.touchMinY);
      gCfg.touchMaxY   = gPrefs.getInt("tc_maxy", gCfg.touchMaxY);
      gCfg.touchSwapXY = gPrefs.getBool("tc_swap", gCfg.touchSwapXY);
      gCfg.touchInvX   = gPrefs.getBool("tc_invx", gCfg.touchInvX);
      gCfg.touchInvY   = gPrefs.getBool("tc_invy", gCfg.touchInvY);
    }
    if (gPrefs.isKey("tc_zmin")) gCfg.touchZMin = gPrefs.getInt("tc_zmin", gCfg.touchZMin);
    gPrefs.end();
  }`}
}

void saveConfig() {
${is8266 ? '  Serial.println("[CFG] ESP8266: Hay cap nhat config.h va nap lai de luu vinh vien.");' : `
  if (gPrefs.begin("bonedoc", false)) {
    gPrefs.putString("name", gCfg.deviceName);
    gPrefs.putString("server", gCfg.serverUrl);
    gPrefs.putString("clinic", gCfg.clinicCode);
    gPrefs.putString("key", gCfg.kioskToken);
    gPrefs.putString("ota", gCfg.otaUrl);
    gPrefs.putString("ssid", gCfg.wifiSsid);
    gPrefs.putString("pass", gCfg.wifiPass);
    gPrefs.putInt("d_rot", gCfg.displayRot);
    gPrefs.putBool("d_inv", gCfg.displayInvert);
    gPrefs.putInt("p_up", gCfg.pinBtnUp);
    gPrefs.putInt("p_dn", gCfg.pinBtnDown);
    gPrefs.putInt("p_ok", gCfg.pinBtnOk);
    gPrefs.putInt("p_bk", gCfg.pinBtnBack);
    gPrefs.putInt("p_a", gCfg.pinBtnA);
    gPrefs.putInt("p_b", gCfg.pinBtnB);
    gPrefs.putInt("p_hp", gCfg.pinBtnHelp);
    gPrefs.putInt("p_bz", gCfg.pinBuzzer);
    gPrefs.putInt("p_led", gCfg.pinStatusLed);
    gPrefs.putInt("p_pap", gCfg.pinPaperSensor);
    gPrefs.putInt("tc_zmin", gCfg.touchZMin);
    gPrefs.end();
    Serial.println("[CFG] Da luu cau hinh vao NVS!");
  }`}
}

void saveTouchCal() {
${is8266 ? '  Serial.println("[TOUCH] ESP8266: Khong luu NVS.");' : `
  if (gPrefs.begin("bonedoc", false)) {
    gPrefs.putBool("tc_ok", true);
    gPrefs.putInt("tc_minx", gCfg.touchMinX);
    gPrefs.putInt("tc_maxx", gCfg.touchMaxX);
    gPrefs.putInt("tc_miny", gCfg.touchMinY);
    gPrefs.putInt("tc_maxy", gCfg.touchMaxY);
    gPrefs.putBool("tc_swap", gCfg.touchSwapXY);
    gPrefs.putBool("tc_invx", gCfg.touchInvX);
    gPrefs.putBool("tc_invy", gCfg.touchInvY);
    gPrefs.putInt("tc_zmin", gCfg.touchZMin);
    gPrefs.end();
    Serial.println("[TOUCH] Da luu hieu chinh cam ung vao NVS!");
  }`}
}

void clearTouchCal() {
${is8266 ? '' : `
  if (gPrefs.begin("bonedoc", false)) {
    gPrefs.remove("tc_ok");
    gPrefs.remove("tc_minx");
    gPrefs.remove("tc_maxx");
    gPrefs.remove("tc_miny");
    gPrefs.remove("tc_maxy");
    gPrefs.remove("tc_swap");
    gPrefs.remove("tc_invx");
    gPrefs.remove("tc_invy");
    gPrefs.remove("tc_zmin");
    gPrefs.end();
  }`}
  gCfg.touchMinX   = TOUCH_CAL_MIN_X;
  gCfg.touchMaxX   = TOUCH_CAL_MAX_X;
  gCfg.touchMinY   = TOUCH_CAL_MIN_Y;
  gCfg.touchMaxY   = TOUCH_CAL_MAX_Y;
  gCfg.touchSwapXY = (TOUCH_SWAP_XY != 0);
  gCfg.touchInvX   = (TOUCH_INVERT_X != 0);
  gCfg.touchInvY   = (TOUCH_INVERT_Y != 0);
  gCfg.touchZMin   = TOUCH_Z_MIN;
}

// ===== Driver cảm ứng XPT2046 trực tiếp (dùng chung SPI hoặc HSPI/bit-bang) =====
${t.id === 'xpt2046' ? `
static uint8_t xptBitBangByte(uint8_t data) {
  uint8_t out = 0;
  for (int i = 7; i >= 0; i--) {
    digitalWrite(PIN_TOUCH_MOSI, (data >> i) & 1);
    delayMicroseconds(1);
    digitalWrite(PIN_TOUCH_SCK, HIGH);
    delayMicroseconds(1);
    out = (out << 1) | (digitalRead(PIN_TOUCH_MISO) ? 1 : 0);
    digitalWrite(PIN_TOUCH_SCK, LOW);
    delayMicroseconds(1);
  }
  return out;
}

static uint16_t xptTransfer12(uint8_t cmd) {
  uint8_t hi = 0, lo = 0;
  if (gTouchBitBang) {
    xptBitBangByte(cmd);
    hi = xptBitBangByte(0x00);
    lo = xptBitBangByte(0x00);
  } else {
    gTouchSpi->transfer(cmd);
    hi = gTouchSpi->transfer(0x00);
    lo = gTouchSpi->transfer(0x00);
  }
  return (((uint16_t)hi << 8) | lo) >> 3 & 0x0FFF;
}

// Đọc trực tiếp Z1, Z2, X, Y (median-of-5), luôn kết thúc bằng PD=00 để bật lại PENIRQ.
bool readTouchRawDirect(int &rx, int &ry, int &z1, int &z2, int &z, int &irqLevel) {
  irqLevel = (PIN_TOUCH_IRQ >= 0) ? digitalRead(PIN_TOUCH_IRQ) : -1;
  if (PIN_TOUCH_CS < 0 || (!gTouchBitBang && !gTouchSpi)) {
    rx = ry = z1 = z2 = z = 0;
    return false;
  }
  // Khi phần cứng có chân PENIRQ (active LOW) đang ở HIGH -> chắc chắn không ai chạm, tránh nhiễu SPI gây bấm ảo
  if (PIN_TOUCH_IRQ >= 0 && irqLevel == HIGH && gScreen != SCR_CALIBRATE) {
    rx = ry = z1 = z2 = z = 0;
    return false;
  }

  // Đảm bảo TFT không giữ CS khi dùng chung SPI
  if (gTouchSpi == &SPI && PIN_TFT_CS >= 0) {
    digitalWrite(PIN_TFT_CS, HIGH);
  }

  if (!gTouchBitBang) gTouchSpi->beginTransaction(SPISettings(TOUCH_SPI_HZ, MSBFIRST, SPI_MODE0));
  digitalWrite(PIN_TOUCH_CS, LOW);
  delayMicroseconds(5);

  z1 = xptTransfer12(0xB1); // Z1, 12-bit, differential, PD=01
  z2 = xptTransfer12(0xC1); // Z2, 12-bit, differential, PD=01

  // Đọc bỏ 1 mẫu đầu cho tụ điện màng cảm ứng ổn định
  xptTransfer12(0xD1);
  delayMicroseconds(15);

  int sx[5], sy[5];
  for (int i = 0; i < 5; i++) {
    sx[i] = xptTransfer12(0xD1); // X, diff, PD=01
    sy[i] = xptTransfer12(0x91); // Y, diff, PD=01
  }
  // Kết thúc bằng PD=00 để ngắt ADC và bật lại PENIRQ
  xptTransfer12(0x90);

  digitalWrite(PIN_TOUCH_CS, HIGH);
  if (!gTouchBitBang) gTouchSpi->endTransaction();

  // Sắp xếp để lấy trung vị (loại nhiễu gai)
  for (int i = 1; i < 5; i++) {
    int vx = sx[i], j = i - 1;
    while (j >= 0 && sx[j] > vx) { sx[j + 1] = sx[j]; j--; }
    sx[j + 1] = vx;
    int vy = sy[i]; j = i - 1;
    while (j >= 0 && sy[j] > vy) { sy[j + 1] = sy[j]; j--; }
    sy[j + 1] = vy;
  }

  rx = sx[2];
  ry = sy[2];
  z = z1 + 4095 - z2;

  gLastRawX = rx; gLastRawY = ry; gLastZ1 = z1; gLastZ2 = z2; gLastZ = z;

  // Loại bỏ đường MISO treo HIGH (4095) hoặc chập LOW (0)
  if ((z1 >= 4090 && z2 >= 4090) || (z1 == 0 && z2 == 0)) return false;
  if (z1 < gCfg.touchZMin || z1 >= 4050) return false;
  if (rx <= 10 || rx >= 4090 || ry <= 10 || ry >= 4090) return false;
  // Loại bỏ gai nhiễu quá lớn khi vừa nhấc tay (nới ngưỡng 900 để không bị liệt ở mép)
  if ((sx[4] - sx[0]) > 900 || (sy[4] - sy[0]) > 900) return false;
  return true;
}

static void initXpt2046() {
  if (PIN_TOUCH_CS < 0) {
    Serial.println("[TOUCH] PIN_TOUCH_CS = -1 (tat cam ung)");
    return;
  }
  pinMode(PIN_TOUCH_CS, OUTPUT);
  digitalWrite(PIN_TOUCH_CS, HIGH);
  if (PIN_TOUCH_IRQ >= 0) pinMode(PIN_TOUCH_IRQ, INPUT_PULLUP);
  if (PIN_TOUCH_RST >= 0) {
    pinMode(PIN_TOUCH_RST, OUTPUT);
    digitalWrite(PIN_TOUCH_RST, HIGH);
  }

  bool sharedSpi = (PIN_TOUCH_SCK < 0) || (PIN_TOUCH_SCK == PIN_TFT_SCK && PIN_TOUCH_MOSI == PIN_TFT_MOSI);
  if (sharedSpi) {
    gTouchSpi = &SPI;
    gTouchBitBang = false;
    Serial.printf("[TOUCH] XPT2046 dung chung SPI voi TFT (CS=%d, IRQ=%d)\\n", PIN_TOUCH_CS, PIN_TOUCH_IRQ);
  } else {
#if !IS_ESP8266 && defined(HSPI) && !defined(CONFIG_IDF_TARGET_ESP32C3)
    gTouchSpi = new SPIClass(HSPI);
    gTouchSpi->begin(PIN_TOUCH_SCK, PIN_TOUCH_MISO, PIN_TOUCH_MOSI, -1);
    gTouchBitBang = false;
    Serial.printf("[TOUCH] XPT2046 dung HSPI rieng (SCK=%d, MOSI=%d, MISO=%d, CS=%d, IRQ=%d)\\n",
      PIN_TOUCH_SCK, PIN_TOUCH_MOSI, PIN_TOUCH_MISO, PIN_TOUCH_CS, PIN_TOUCH_IRQ);
#else
    gTouchSpi = nullptr;
    gTouchBitBang = true;
    pinMode(PIN_TOUCH_SCK, OUTPUT); digitalWrite(PIN_TOUCH_SCK, LOW);
    pinMode(PIN_TOUCH_MOSI, OUTPUT); digitalWrite(PIN_TOUCH_MOSI, LOW);
    pinMode(PIN_TOUCH_MISO, INPUT_PULLUP);
    Serial.printf("[TOUCH] XPT2046 dung SPI mem (SCK=%d, MOSI=%d, MISO=%d, CS=%d, IRQ=%d)\\n",
      PIN_TOUCH_SCK, PIN_TOUCH_MOSI, PIN_TOUCH_MISO, PIN_TOUCH_CS, PIN_TOUCH_IRQ);
#endif
  }

  // Tự kiểm tra bus ngay khi khởi động để phát hiện đứt dây / sai chân
  int rx, ry, z1, z2, z, irq;
  readTouchRawDirect(rx, ry, z1, z2, z, irq);
  if (z1 >= 4090 && z2 >= 4090) {
    gTouchPresent = false;
    Serial.printf("[TOUCH][CANH BAO] Z1=%d Z2=%d -> MISO treo HIGH! Kiem tra day T_DO, T_CS, nguon 3V3.\\n", z1, z2);
  } else if (z1 == 0 && z2 == 0) {
    gTouchPresent = false;
    Serial.printf("[TOUCH][CANH BAO] Z1=0 Z2=0 -> Doc toan 0! Kiem tra T_CLK, T_DIN, T_DO, T_CS.\\n");
  } else {
    gTouchPresent = true;
    Serial.printf("[TOUCH] XPT2046 san sang (Z1=%d Z2=%d X=%d Y=%d IRQ=%d Z_MIN=%d)\\n", z1, z2, rx, ry, irq, gCfg.touchZMin);
  }
}
` : `
bool readTouchRawDirect(int &rx, int &ry, int &z1, int &z2, int &z, int &irqLevel) {
  z1 = z2 = z = 0;
  irqLevel = (PIN_TOUCH_IRQ >= 0) ? digitalRead(PIN_TOUCH_IRQ) : -1;
  rx = ry = 0;
${t.id === 'ft6236' ? `
  if (!gTouchPresent || !gFtTouch.touched()) return false;
  TS_Point p = gFtTouch.getPoint();
  rx = p.x; ry = p.y; z = 500;
  return true;
` : t.id === 'gt911' ? `
  if (!gTouchPresent) return false;
  gGtTouch.read();
  if (!gGtTouch.isTouched) return false;
  rx = gGtTouch.points[0].x; ry = gGtTouch.points[0].y; z = gGtTouch.points[0].size;
  return true;
` : t.id === 'cst816s' ? `
  if (!gTouchPresent || !gCstTouch.available()) return false;
  rx = gCstTouch.data.x; ry = gCstTouch.data.y; z = 500;
  return true;
` : '  return false;'}
}
`}

static void mapTouchToScreen(int rx, int ry, int &sx, int &sy) {
  int w = dispW();
  int h = dispH();
${t.id === 'xpt2046' ? `
  int xSpan = (gCfg.touchMaxX - gCfg.touchMinX);
  int ySpan = (gCfg.touchMaxY - gCfg.touchMinY);
  if (abs(xSpan) < 200) xSpan = (xSpan < 0) ? -3600 : 3600;
  if (abs(ySpan) < 200) ySpan = (ySpan < 0) ? -3600 : 3600;

  long nx = (long)(rx - gCfg.touchMinX) * 1000L / xSpan;
  long ny = (long)(ry - gCfg.touchMinY) * 1000L / ySpan;
  nx = constrain(nx, 0L, 1000L);
  ny = constrain(ny, 0L, 1000L);

  long mx = gCfg.touchSwapXY ? ny : nx;
  long my = gCfg.touchSwapXY ? nx : ny;
  if (gCfg.touchInvX) mx = 1000L - mx;
  if (gCfg.touchInvY) my = 1000L - my;

  sx = (int)(mx * (w - 1) / 1000L);
  sy = (int)(my * (h - 1) / 1000L);
` : `
  int mx = gCfg.touchSwapXY ? ry : rx;
  int my = gCfg.touchSwapXY ? rx : ry;
  if (gCfg.touchInvX) mx = (w - 1) - mx;
  if (gCfg.touchInvY) my = (h - 1) - my;
  sx = constrain(mx, 0, w - 1);
  sy = constrain(my, 0, h - 1);
`}
}

bool readTouchPoint(int &sx, int &sy, int &rx, int &ry) {
  int z1 = 0, z2 = 0, z = 0, irq = -1;
  if (!readTouchRawDirect(rx, ry, z1, z2, z, irq)) return false;
  mapTouchToScreen(rx, ry, sx, sy);
  return true;
}

// ===== Khởi tạo màn hình, cảm ứng, MCP23017, chân I/O =====
void initPins() {
  int mode = BTN_ACTIVE_LOW ? INPUT_PULLUP : INPUT;
  int btns[] = { gCfg.pinBtnUp, gCfg.pinBtnDown, gCfg.pinBtnOk, gCfg.pinBtnBack, gCfg.pinBtnA, gCfg.pinBtnB, gCfg.pinBtnHelp };
  for (int i = 0; i < 7; i++) if (btns[i] >= 0) pinMode(btns[i], mode);
  if (gCfg.pinPaperSensor >= 0) pinMode(gCfg.pinPaperSensor, INPUT_PULLUP);
  if (gCfg.pinBuzzer >= 0) { pinMode(gCfg.pinBuzzer, OUTPUT); digitalWrite(gCfg.pinBuzzer, LOW); }
  if (gCfg.pinStatusLed >= 0) { pinMode(gCfg.pinStatusLed, OUTPUT); digitalWrite(gCfg.pinStatusLed, LOW); }
#if ENABLE_PRINTER && !IS_ESP8266
  if (PIN_PRINTER_TX >= 0 && PIN_PRINTER_RX >= 0) {
    PrinterSerial.begin(PRINTER_BAUD, SERIAL_8N1, PIN_PRINTER_RX, PIN_PRINTER_TX);
  }
#endif
}

void initDisplayAndTouch() {
  // Kéo CS của các thiết bị SPI lên HIGH trước khi bật bus (chống xung đột chân)
  if (PIN_TFT_CS >= 0) { pinMode(PIN_TFT_CS, OUTPUT); digitalWrite(PIN_TFT_CS, HIGH); }
  if (PIN_TOUCH_CS >= 0) { pinMode(PIN_TOUCH_CS, OUTPUT); digitalWrite(PIN_TOUCH_CS, HIGH); }
  if (PIN_SD_CS >= 0) { pinMode(PIN_SD_CS, OUTPUT); digitalWrite(PIN_SD_CS, HIGH); }

#if DISPLAY_BUS_I2C || TOUCH_BUS_I2C || USE_MCP23017
  if (PIN_I2C_SDA >= 0 && PIN_I2C_SCL >= 0) Wire.begin(PIN_I2C_SDA, PIN_I2C_SCL);
  else Wire.begin();
#endif

${d.driver === 'ST7789' ? `
  if (PIN_TFT_BL >= 0) { pinMode(PIN_TFT_BL, OUTPUT); digitalWrite(PIN_TFT_BL, HIGH); }
${is8266 ? '  SPI.begin();' : '  SPI.begin(PIN_TFT_SCK, PIN_TFT_MISO, PIN_TFT_MOSI, -1);'}
  tft.init(DISPLAY_WIDTH, DISPLAY_HEIGHT);
${is8266 ? '' : '  tft.setSPISpeed(16000000); // Giảm xuống 16MHz giúp dây jumper ổn định, không rớt điểm ảnh'}
  tft.setRotation(gCfg.displayRot & 3);
  tft.invertDisplay(gCfg.displayInvert);
  tft.fillScreen(C_BG);
` : d.driver === 'ST7735' ? `
  if (PIN_TFT_BL >= 0) { pinMode(PIN_TFT_BL, OUTPUT); digitalWrite(PIN_TFT_BL, HIGH); }
${is8266 ? '  SPI.begin();' : '  SPI.begin(PIN_TFT_SCK, PIN_TFT_MISO, PIN_TFT_MOSI, -1);'}
  tft.initR(INITR_BLACKTAB);
${is8266 ? '' : '  tft.setSPISpeed(16000000);'}
  tft.setRotation(gCfg.displayRot & 3);
  tft.invertDisplay(gCfg.displayInvert);
  tft.fillScreen(C_BG);
` : d.driver === 'ILI9341' ? `
  if (PIN_TFT_BL >= 0) { pinMode(PIN_TFT_BL, OUTPUT); digitalWrite(PIN_TFT_BL, HIGH); }
${is8266 ? '  SPI.begin();' : '  SPI.begin(PIN_TFT_SCK, PIN_TFT_MISO, PIN_TFT_MOSI, -1);'}
  tft.begin();
${is8266 ? '' : '  tft.setSPISpeed(16000000);'}
  tft.setRotation(gCfg.displayRot & 3);
  tft.invertDisplay(gCfg.displayInvert);
  tft.fillScreen(C_BG);
` : d.driver === 'SSD1306' ? `
  oled.begin(SSD1306_SWITCHCAPVCC, DISPLAY_I2C_ADDR);
  oled.clearDisplay();
` : d.driver === 'SH1106' ? `
  u8g2.begin();
` : d.driver === 'LCD_I2C' ? `
  lcd.init();
  lcd.backlight();
` : ''}

${isColorTft && !is8266 ? `
  u8f.begin(tft);
  u8f.setFontMode(1);
  u8f.setFontDirection(0);
  u8f.setFont(u8g2_font_unifont_t_vietnamese2);
` : ''}

${t.id === 'xpt2046' ? '  initXpt2046();' : ''}
${t.id === 'ft6236' ? `
  gTouchPresent = gFtTouch.begin(40);
  Serial.println(gTouchPresent ? "[TOUCH] FT6236 san sang" : "[TOUCH][CANH BAO] Khong thay FT6236 tren I2C");
` : ''}
${t.id === 'gt911' ? `
  gGtTouch.begin();
  gGtTouch.setRotation(TOUCH_ROTATION);
  Wire.beginTransmission(TOUCH_I2C_ADDR);
  gTouchPresent = (Wire.endTransmission() == 0);
  Serial.println(gTouchPresent ? "[TOUCH] GT911 san sang" : "[TOUCH][CANH BAO] Khong thay GT911 tren I2C");
` : ''}
${t.id === 'cst816s' ? `
  gCstTouch.begin();
  Wire.beginTransmission(TOUCH_I2C_ADDR);
  gTouchPresent = (Wire.endTransmission() == 0);
  Serial.println(gTouchPresent ? "[TOUCH] CST816S san sang" : "[TOUCH][CANH BAO] Khong thay CST816S tren I2C");
` : ''}

${cfg.use_mcp23017 ? `
  if (MCP23017_ADDR >= 0x20 && MCP23017_ADDR <= 0x27) {
    gMcpOk = gMcp.begin_I2C(MCP23017_ADDR, &Wire);
    if (gMcpOk) {
      int mp[] = { MCP_PIN_UP, MCP_PIN_DOWN, MCP_PIN_LEFT, MCP_PIN_RIGHT, MCP_PIN_OK, MCP_PIN_A, MCP_PIN_B, MCP_PIN_BACK, MCP_PIN_HELP };
      for (int i = 0; i < 9; i++) if (mp[i] >= 0) gMcp.pinMode(mp[i], INPUT_PULLUP);
      Serial.printf("[MCP] MCP23017 (0x%02X) san sang\\n", MCP23017_ADDR);
    } else {
      Serial.printf("[MCP][CANH BAO] Khong thay MCP23017 tai 0x%02X\\n", MCP23017_ADDR);
    }
  } else {
    Serial.printf("[MCP][CANH BAO] Dia chi MCP23017 khong hop le: 0x%02X (phai tu 0x20 den 0x27)\\n", MCP23017_ADDR);
  }
` : ''}
}

// ===== Bộ vẽ giao diện BoneDoc Kiosk =====
${isColorTft ? `
static int textWidthVn(const String &s) {
${is8266
    ? '  return vnFoldAscii(s).length() * 6;'
    : '  u8f.setFont(u8g2_font_unifont_t_vietnamese2);\n  return u8f.getUTF8Width(s.c_str());'}
}

static String clipWidthVn(const String &s, int maxPx) {
  if (textWidthVn(s) <= maxPx) return s;
  String out = "";
  size_t i = 0;
  while (i < s.length()) {
    uint8_t step = utf8Step(s, i);
    if (i + step > s.length()) break;
    String cand = out + s.substring(i, i + step);
    if (textWidthVn(cand + "..") > maxPx) return out + "..";
    out = cand;
    i += step;
  }
  return out;
}

static void drawTextVn(int x, int yTop, const String &s, uint16_t color, int maxPx = 0, bool bold = false) {
  String txt = (maxPx > 0) ? clipWidthVn(s, bold ? (maxPx - 2) : maxPx) : s;
${is8266
    ? '  tft.setTextSize(1);\n  tft.setTextColor(color);\n  tft.setCursor(x, yTop + 4);\n  tft.print(vnFoldAscii(txt));\n  if (bold) { tft.setCursor(x + 1, yTop + 4); tft.print(vnFoldAscii(txt)); }'
    : `  u8f.setFont(u8g2_font_unifont_t_vietnamese2);
  u8f.setForegroundColor(color);
  u8f.drawUTF8(x, yTop + 13, txt.c_str());
  if (bold) u8f.drawUTF8(x + 1, yTop + 13, txt.c_str());`}
}

static void drawTextVnCenter(int x, int yTop, int w, int h, const String &s, uint16_t color, bool bold = false) {
  String txt = clipWidthVn(s, w - (bold ? 10 : 8));
  int tw = textWidthVn(txt) + (bold ? 1 : 0);
${is8266
    ? '  tft.setTextSize(1);\n  tft.setTextColor(color);\n  tft.setCursor(x + (w - tw) / 2, yTop + (h - 8) / 2);\n  tft.print(vnFoldAscii(txt));\n  if (bold) { tft.setCursor(x + (w - tw) / 2 + 1, yTop + (h - 8) / 2); tft.print(vnFoldAscii(txt)); }'
    : `  u8f.setFont(u8g2_font_unifont_t_vietnamese2);
  u8f.setForegroundColor(color);
  int px = x + (w - tw) / 2;
  int py = yTop + (h + 11) / 2;
  u8f.drawUTF8(px, py, txt.c_str());
  if (bold) u8f.drawUTF8(px + 1, py, txt.c_str());`}
}

static void drawBigNumCenter(int x, int yTop, int w, int h, const String &s, uint16_t color, bool huge = false) {
${is8266
    ? `  uint8_t sz = huge ? 4 : 2;
  tft.setTextSize(sz);
  tft.setTextColor(color);
  int tw = s.length() * 6 * sz;
  int th = 8 * sz;
  tft.setCursor(x + (w - tw) / 2, yTop + (h - th) / 2);
  tft.print(s);`
    : `  const uint8_t *font = huge ? u8g2_font_logisoso28_tr : u8g2_font_logisoso24_tn;
  u8f.setFont(font);
  u8f.setForegroundColor(color);
  int tw = u8f.getUTF8Width(s.c_str());
  int asc = huge ? 28 : 22;
  u8f.drawUTF8(x + (w - tw) / 2, yTop + (h + asc) / 2, s.c_str());`}
}

static void drawWrappedVn(int x, int yTop, int maxW, int maxLines, int lineH, const String &text, uint16_t color, bool center = false, bool bold = false) {
  int lineIdx = 0;
  String cur = "";
  String word = "";
  size_t len = text.length();
  for (size_t i = 0; i <= len; i++) {
    char c = (i < len) ? text[i] : ' ';
    if (c == ' ' || c == '\\n' || i == len) {
      if (word.length()) {
        String cand = cur.length() ? (cur + " " + word) : word;
        if (textWidthVn(cand) <= maxW) {
          cur = cand;
        } else {
          if (cur.length()) {
            if (center) drawTextVnCenter(x, yTop + lineIdx * lineH, maxW, lineH, cur, color, bold);
            else drawTextVn(x, yTop + lineIdx * lineH, cur, color, maxW, bold);
            lineIdx++;
            if (lineIdx >= maxLines) return;
          }
          cur = clipWidthVn(word, maxW);
        }
        word = "";
      }
      if (c == '\\n' && cur.length()) {
        if (center) drawTextVnCenter(x, yTop + lineIdx * lineH, maxW, lineH, cur, color, bold);
        else drawTextVn(x, yTop + lineIdx * lineH, cur, color, maxW, bold);
        cur = "";
        lineIdx++;
        if (lineIdx >= maxLines) return;
      }
    } else {
      word += c;
    }
  }
  if (cur.length() && lineIdx < maxLines) {
    if (center) drawTextVnCenter(x, yTop + lineIdx * lineH, maxW, lineH, cur, color, bold);
    else drawTextVn(x, yTop + lineIdx * lineH, cur, color, maxW, bold);
  }
}

static void drawButton(int idx, bool pressed = false) {
  UiBtn &b = gBtns[idx];
  uint16_t bg = pressed ? C_PRIMARY_DK : b.bg;
  uint16_t fg = pressed ? C_WHITE : b.fg;
  tft.fillRoundRect(b.x, b.y, b.w, b.h, 6, bg);
  if (idx == gFocusIdx && gBtnCount > 1 && gScreen != SCR_HOME) {
    tft.drawRoundRect(b.x, b.y, b.w, b.h, 6, C_FOCUS);
    tft.drawRoundRect(b.x + 1, b.y + 1, b.w - 2, b.h - 2, 5, C_FOCUS);
  } else if (b.border != bg) {
    tft.drawRoundRect(b.x, b.y, b.w, b.h, 6, b.border);
  }
  if (b.bigAscii) {
    drawBigNumCenter(b.x, b.y, b.w, b.h, b.label, fg, false);
  } else {
    drawTextVnCenter(b.x, b.y, b.w, b.h, b.label, fg, true);
  }
}

static int addBtn(int16_t x, int16_t y, int16_t w, int16_t h, BtnAct act, int16_t val,
                  const String &label, uint16_t bg, uint16_t fg, uint16_t border, bool bigAscii = false) {
  if (gBtnCount >= MAX_BTNS) return -1;
  UiBtn &b = gBtns[gBtnCount];
  b.x = x; b.y = y; b.w = w; b.h = h;
  b.act = act; b.val = val;
  b.bg = bg; b.fg = fg; b.border = border;
  b.label = label; b.bigAscii = bigAscii;
  return gBtnCount++;
}

static void drawChrome(const String &title, bool showIp = false) {
  int w = dispW(), h = dispH();
  int hh = (w > h) ? 32 : 34;
  tft.fillScreen(C_BG);
  // Thanh tiêu đề xanh ngọc đậm + đường nhấn dưới
  tft.fillRect(0, 0, w, hh, C_HEADER);
  tft.drawFastHLine(0, hh, w, C_PRIMARY);
  drawTextVn(10, (hh - 16) / 2, title, C_WHITE, w - 68, true);

  // Chỉ báo WiFi ở góc phải (nhấn giữ 3 giây để vào màn test cảm ứng)
  int wx = w - 44, wy = hh - 9;
  bool wf = (WiFi.status() == WL_CONNECTED);
  uint16_t wc = wf ? C_OK : C_DANGER;
  for (int i = 0; i < 3; i++) {
    int bh = 5 + i * 4;
    tft.fillRect(wx + i * 6, wy - bh, 4, bh, wc);
  }
  // Chấm trạng thái máy chủ / giấy in
  uint16_t sc = (gPaperStatus == "out") ? C_DANGER : (gConfigOk ? C_OK : C_WARN);
  tft.fillCircle(w - 14, hh / 2, 5, sc);

  // Thanh chân trang tối rõ nét
  tft.fillRect(0, h - 22, w, 22, C_FOOTER);
  tft.drawFastHLine(0, h - 22, w, C_CARD_BORDER);
  String foot;
  if (showIp) {
    foot = wf ? (gCfg.deviceName + " · " + WiFi.localIP().toString()) : (gCfg.deviceName + " · Chờ WiFi...");
  } else {
    foot = wf ? ("IP " + WiFi.localIP().toString()) : "Đang chờ WiFi...";
  }
  drawTextVn(8, h - 19, foot, C_MUTED, w - 16, false);
}

static void drawIdleProgressBar() {
  if (gScreen == SCR_HOME || gScreen == SCR_TOUCH_TEST || gScreen == SCR_CALIBRATE) return;
  unsigned long totalMs = (gScreen == SCR_TICKET ? (unsigned long)TICKET_SECONDS : (unsigned long)IDLE_SECONDS) * 1000UL;
  unsigned long elapsed = millis() - gLastActivityMs;
  int w = dispW(), h = dispH();
  int bw = (elapsed >= totalMs) ? 0 : (int)((uint64_t)(totalMs - elapsed) * w / totalMs);
  tft.fillRect(0, h - 4, bw, 4, (gScreen == SCR_TICKET) ? C_OK : C_PRIMARY);
  tft.fillRect(bw, h - 4, w - bw, 4, C_FOOTER);
}

static void renderHome() {
  int w = dispW(), h = dispH();
  bool land = (w > h);
  drawChrome(gClinicName, true);

  int pad = 10;
  int cardY = land ? 38 : 44;
  int cardH = land ? 84 : 126;
  tft.fillRoundRect(pad, cardY, w - pad * 2, cardH, 10, C_CARD);
  tft.drawRoundRect(pad, cardY, w - pad * 2, cardH, 10, C_CARD_BORDER);

  // Badge trạng thái (nền đậm + viền sáng nổi bật)
  uint16_t pillBg = C_OK_BG, pillFg = C_OK;
  String pillTxt = "Sẵn sàng lấy số";
  if (WiFi.status() != WL_CONNECTED) {
    pillBg = C_WARN_BG; pillFg = C_WARN; pillTxt = "Đang kết nối WiFi...";
  } else if (!gCfg.kioskToken.length()) {
    pillBg = C_DANGER_BG; pillFg = C_DANGER; pillTxt = "Chưa có Kiosk Key";
  } else if (gPaperStatus == "out") {
    pillBg = C_DANGER_BG; pillFg = C_DANGER; pillTxt = "Kiosk tạm hết giấy";
  } else if (!gConfigOk) {
    pillBg = C_WARN_BG; pillFg = C_WARN; pillTxt = gNetStatus;
  } else if (gRoomCount == 0) {
    pillBg = C_WARN_BG; pillFg = C_WARN; pillTxt = "Chưa có phòng mở";
  } else {
    pillTxt = String(gRoomCount) + " phòng đang mở";
  }

  drawTextVnCenter(pad, cardY + (land ? 6 : 18), w - pad * 2, 20, "Chào mừng quý khách", C_WHITE, true);
  drawTextVnCenter(pad, cardY + (land ? 27 : 44), w - pad * 2, 18, "Lấy số khám tự động", C_MUTED, false);

  int pillW = min(w - 36, textWidthVn(pillTxt) + 28);
  int pillX = (w - pillW) / 2;
  int pillY = cardY + (land ? 51 : 80);
  int pillH = land ? 25 : 28;
  tft.fillRoundRect(pillX, pillY, pillW, pillH, 12, pillBg);
  tft.drawRoundRect(pillX, pillY, pillW, pillH, 12, pillFg);
  drawTextVnCenter(pillX, pillY, pillW, pillH, pillTxt, pillFg, true);

  // Nút lớn chính: BẮT ĐẦU LẤY SỐ
  int btnY = cardY + cardH + (land ? 8 : 16);
  int btnH = land ? 42 : 48;
  addBtn(pad, btnY, w - pad * 2, btnH, ACT_START, 0, "BẮT ĐẦU LẤY SỐ", C_PRIMARY, C_WHITE, C_OK);

  // Hàng nút phụ: Làm mới + Hỗ trợ (luôn hiển thị đẹp ở cả màn dọc lẫn màn ngang 320x240)
  int subY = btnY + btnH + (land ? 8 : 12);
  int subH = land ? 32 : 38;
  int half = (w - pad * 2 - 8) / 2;
  addBtn(pad, subY, half, subH, ACT_REFRESH, 0, "Làm mới", C_BTN_SEC, C_WHITE, C_CARD_BORDER);
  addBtn(pad + half + 8, subY, half, subH, ACT_HELP, 0, "Hỗ trợ", C_BTN_SEC, C_WHITE, C_CARD_BORDER);
}

static void renderInput() {
  int w = dispW(), h = dispH();
  bool land = (w > h);
  drawChrome("Nhập mã tra cứu", false);

  int pad = 8;
  if (!land) {
    // Dọc (240x320): Ô nhập trên, bàn phím 3x4 giữa, nút dưới
    drawTextVnCenter(pad, 36, w - pad * 2, 18, "Mã hẹn (9 số) / BN / CCCD / SĐT", C_MUTED, false);
    tft.fillRoundRect(pad, 56, w - pad * 2, 36, 6, C_FOOTER);
    tft.drawRoundRect(pad, 56, w - pad * 2, 36, 6, C_PRIMARY);
    if (gInput.length()) drawBigNumCenter(pad + 4, 56, w - pad * 2 - 8, 36, gInput, C_WHITE, false);
    else drawTextVnCenter(pad, 56, w - pad * 2, 36, "Chạm số bên dưới...", C_MUTED, false);

    int gap = 5;
    int kw = (w - pad * 2 - gap * 2) / 3;
    int kh = (h - 98 - 26 - 42 - gap * 3) / 4;
    if (kh > 38) kh = 38;
    int ky0 = 98;
    const char *labels[12] = {"1","2","3","4","5","6","7","8","9","Xóa","0","<-"};
    for (int i = 0; i < 12; i++) {
      int r = i / 3, c = i % 3;
      int bx = pad + c * (kw + gap);
      int by = ky0 + r * (kh + gap);
      if (i == 9) addBtn(bx, by, kw, kh, ACT_CLR, 0, "Xóa", C_WARN_BG, C_WARN, C_WARN);
      else if (i == 11) addBtn(bx, by, kw, kh, ACT_BKSP, 0, "<-", C_BTN_SEC, C_WHITE, C_CARD_BORDER);
      else {
        int dv = (i == 10) ? 0 : (i + 1);
        addBtn(bx, by, kw, kh, ACT_DIGIT, dv, labels[i], C_CARD, C_WHITE, C_CARD_BORDER, true);
      }
    }
    int ay = ky0 + 4 * (kh + gap) + 4;
    int ah = min(38, h - 24 - ay);
    int hw = (w - pad * 2 - 8) / 2;
    addBtn(pad, ay, hw, ah, ACT_HOME, 0, "Quay lại", C_BTN_SEC, C_WHITE, C_CARD_BORDER);
    addBtn(pad + hw + 8, ay, hw, ah, ACT_IDENTIFY, 0, "Tiếp tục", C_PRIMARY, C_WHITE, C_OK);
  } else {
    // Ngang (320x240): Ô nhập + nút hành động bên trái, bàn phím 3x4 bên phải
    int kpW = 166;
    int leftW = w - pad * 3 - kpW;
    drawTextVn(pad, 38, "Nhập mã tra cứu:", C_WHITE, leftW, true);
    drawWrappedVn(pad, 56, leftW, 2, 16, "Mã hẹn 9 số, mã BN, CCCD hoặc SĐT", C_MUTED, false);

    tft.fillRoundRect(pad, 94, leftW, 38, 6, C_FOOTER);
    tft.drawRoundRect(pad, 94, leftW, 38, 6, C_PRIMARY);
    if (gInput.length()) drawBigNumCenter(pad + 2, 94, leftW - 4, 38, gInput, C_WHITE, false);
    else drawTextVnCenter(pad, 94, leftW, 38, "Chưa nhập", C_MUTED, false);

    addBtn(pad, 140, leftW, 34, ACT_IDENTIFY, 0, "Tiếp tục", C_PRIMARY, C_WHITE, C_OK);
    addBtn(pad, 180, leftW, 32, ACT_HOME, 0, "Quay lại", C_BTN_SEC, C_WHITE, C_CARD_BORDER);

    int gap = 5;
    int kw = (kpW - gap * 2) / 3;
    int kh = (h - 38 - 28 - gap * 3) / 4;
    int kx0 = pad * 2 + leftW;
    int ky0 = 38;
    const char *labels[12] = {"1","2","3","4","5","6","7","8","9","Xóa","0","<-"};
    for (int i = 0; i < 12; i++) {
      int r = i / 3, c = i % 3;
      int bx = kx0 + c * (kw + gap);
      int by = ky0 + r * (kh + gap);
      if (i == 9) addBtn(bx, by, kw, kh, ACT_CLR, 0, "Xóa", C_WARN_BG, C_WARN, C_WARN);
      else if (i == 11) addBtn(bx, by, kw, kh, ACT_BKSP, 0, "<-", C_BTN_SEC, C_WHITE, C_CARD_BORDER);
      else {
        int dv = (i == 10) ? 0 : (i + 1);
        addBtn(bx, by, kw, kh, ACT_DIGIT, dv, labels[i], C_CARD, C_WHITE, C_CARD_BORDER, true);
      }
    }
  }
}

static void renderConfirm() {
  int w = dispW(), h = dispH();
  drawChrome("Xác nhận thông tin", false);
  int pad = 10;
  int cardY = 42;
  int cardH = h - 118;
  tft.fillRoundRect(pad, cardY, w - pad * 2, cardH, 10, C_CARD);
  tft.drawRoundRect(pad, cardY, w - pad * 2, cardH, 10, C_CARD_BORDER);

  String who = gCandName[gCandIdx];
  if (gCandBirthYear[gCandIdx] > 0) who += " (" + String(gCandBirthYear[gCandIdx]) + ")";
  drawTextVnCenter(pad, cardY + 12, w - pad * 2, 20, "Xin chào quý khách", C_MUTED, false);
  drawTextVnCenter(pad, cardY + 36, w - pad * 2, 24, who, C_OK, true);

  int infoY = cardY + 66;
  if (gCandHasAppt[gCandIdx]) {
    String apptInfo = "Mã hẹn " + gCandApptCode[gCandIdx] + " · " + gCandApptDate[gCandIdx] + " " + gCandApptTime[gCandIdx];
    drawTextVnCenter(pad, infoY, w - pad * 2, 20, apptInfo, C_WHITE, false);
    infoY += 22;
  }

  int btnY = cardY + cardH + 8;
  int btnH = 40;
  if (!gCandHasPatient[gCandIdx]) {
    tft.fillRoundRect(pad + 10, infoY, w - pad * 2 - 20, 44, 6, C_WARN_BG);
    tft.drawRoundRect(pad + 10, infoY, w - pad * 2 - 20, 44, 6, C_WARN);
    drawWrappedVn(pad + 14, infoY + 4, w - pad * 2 - 28, 2, 18,
      "Chưa liên kết hồ sơ. Vui lòng ra quầy đối chiếu giấy tờ.", C_WARN, true, true);
    addBtn(pad, btnY, w - pad * 2, btnH, ACT_HOME, 0, "Về trang chủ", C_PRIMARY, C_WHITE, C_OK);
  } else {
    drawTextVnCenter(pad, infoY + 2, w - pad * 2, 20, "Thông tin này đúng là bạn?", C_WHITE, false);
    int hw = (w - pad * 2 - 8) / 2;
    addBtn(pad, btnY, hw, btnH, ACT_CONFIRM_NO, 0, "Không phải", C_BTN_SEC, C_WHITE, C_CARD_BORDER);
    addBtn(pad + hw + 8, btnY, hw, btnH, ACT_CONFIRM_YES, 0, "Đúng, tiếp tục", C_PRIMARY, C_WHITE, C_OK);
  }
}

static void renderRooms() {
  int w = dispW(), h = dispH();
  drawChrome("Chọn phòng khám", false);
  int pad = 8;
  int y = 38;

  // Nếu có lịch hẹn hôm nay -> hiện nút Check-in ưu tiên trên cùng
  if (gCandHasAppt[gCandIdx] && gCandApptToday[gCandIdx]) {
    String lbl = "Check-in hẹn " + gCandApptTime[gCandIdx];
    addBtn(pad, y, w - pad * 2, 34, ACT_CHECKIN_APPT, 0, lbl, C_OK_BG, C_OK, C_OK);
    y += 40;
  } else if (gCandHasAppt[gCandIdx] && !gCandApptToday[gCandIdx]) {
    drawTextVn(pad, y, "Hẹn " + gCandApptDate[gCandIdx] + " (không phải hôm nay)", C_WARN, w - pad * 2, false);
    y += 20;
  }

  // Nếu có BHYT hợp lệ -> hiện nút chọn Dịch vụ / BHYT
  if (gCandBhyt[gCandIdx]) {
    int hw = (w - pad * 2 - 8) / 2;
    bool isBhyt = (gPayer == "bhyt");
    addBtn(pad, y, hw, 26, ACT_PAYER_BHYT, 0, "BHYT", isBhyt ? C_PRIMARY : C_BTN_SEC, C_WHITE, isBhyt ? C_OK : C_CARD_BORDER);
    addBtn(pad + hw + 8, y, hw, 26, ACT_PAYER_SELF, 0, "Dịch vụ", !isBhyt ? C_PRIMARY : C_BTN_SEC, C_WHITE, !isBhyt ? C_OK : C_CARD_BORDER);
    y += 32;
  }

  int footAreaY = h - 62;
  int availH = footAreaY - y;
  int rowH = (w > h) ? 32 : 36;
  int gap = 5;
  int perPage = max(1, (availH + gap) / (rowH + gap));
  if (gRoomPage * perPage >= gRoomCount) gRoomPage = 0;

  if (gRoomCount == 0) {
    tft.fillRoundRect(pad, y + 6, w - pad * 2, 48, 8, C_WARN_BG);
    tft.drawRoundRect(pad, y + 6, w - pad * 2, 48, 8, C_WARN);
    drawTextVnCenter(pad, y + 6, w - pad * 2, 48, "Chưa có phòng đang mở", C_WARN, true);
  } else {
    int start = gRoomPage * perPage;
    int end = min(gRoomCount, start + perPage);
    for (int i = start; i < end; i++) {
      String lbl = gRoomNames[i].length() ? (gRoomCodes[i] + " - " + gRoomNames[i]) : gRoomCodes[i];
      addBtn(pad, y, w - pad * 2, rowH, ACT_PICK_ROOM, i, lbl, C_CARD, C_WHITE, C_PRIMARY);
      y += rowH + gap;
    }
  }

  // Thanh nút dưới: Quay lại (+ phân trang nếu nhiều phòng)
  int pages = max(1, (gRoomCount + perPage - 1) / perPage);
  if (pages > 1) {
    int navW = 46;
    addBtn(pad, footAreaY + 2, navW, 32, ACT_PAGE_PREV, 0, "<", C_BTN_SEC, C_WHITE, C_CARD_BORDER);
    addBtn(pad + navW + 6, footAreaY + 2, w - pad * 2 - navW * 2 - 12, 32, ACT_HOME, 0, "Quay lại", C_BTN_SEC, C_WHITE, C_CARD_BORDER);
    addBtn(w - pad - navW, footAreaY + 2, navW, 32, ACT_PAGE_NEXT, pages, ">", C_BTN_SEC, C_WHITE, C_CARD_BORDER);
  } else {
    addBtn(pad, footAreaY + 2, w - pad * 2, 32, ACT_HOME, 0, "Quay lại", C_BTN_SEC, C_WHITE, C_CARD_BORDER);
  }
}

static void renderTicket() {
  int w = dispW(), h = dispH();
  bool land = (w > h);
  drawChrome("Phiếu số thứ tự", false);
  int pad = 12;
  int cardY = 40;
  int cardH = h - 110;
  tft.fillRoundRect(pad, cardY, w - pad * 2, cardH, 12, C_CARD);
  tft.drawRoundRect(pad, cardY, w - pad * 2, cardH, 12, C_OK);
  tft.drawRoundRect(pad + 1, cardY + 1, w - pad * 2 - 2, cardH - 2, 11, C_OK);

  drawTextVnCenter(pad, cardY + (land ? 8 : 14), w - pad * 2, 18, "SỐ THỨ TỰ CỦA BẠN", C_MUTED, true);
  drawBigNumCenter(pad, cardY + (land ? 28 : 38), w - pad * 2, (land ? 42 : 52), gTkNo, C_OK, true);
  drawTextVnCenter(pad, cardY + (land ? 74 : 96), w - pad * 2, 20, "Phòng: " + gTkRoom, C_WHITE, true);
  drawTextVnCenter(pad, cardY + (land ? 96 : 120), w - pad * 2, 18, "Chờ trước bạn: " + String(gTkAhead) + " người", C_MUTED, false);
  if (gTkWarn.length() && !land) {
    drawWrappedVn(pad + 8, cardY + 144, w - pad * 2 - 16, 2, 16, gTkWarn, C_WARN, true);
  }

  addBtn(pad, cardY + cardH + 8, w - pad * 2, 36, ACT_HOME, 0, "Hoàn tất", C_PRIMARY, C_WHITE, C_OK);
}

static void renderMessage() {
  int w = dispW(), h = dispH();
  drawChrome(gMsgTitle.length() ? gMsgTitle : "Thông báo", false);
  int pad = 12;
  int cardY = 46;
  int cardH = h - 122;
  tft.fillRoundRect(pad, cardY, w - pad * 2, cardH, 10, C_CARD);
  tft.drawRoundRect(pad, cardY, w - pad * 2, cardH, 10, gMsgColor);
  drawWrappedVn(pad + 10, cardY + 18, w - pad * 2 - 20, 5, 20, gMsgBody, C_WHITE, true);

  int btnY = cardY + cardH + 10;
  if (gMsgRetryInput) {
    int hw = (w - pad * 2 - 8) / 2;
    addBtn(pad, btnY, hw, 38, ACT_HOME, 0, "Trang chủ", C_BTN_SEC, C_WHITE, C_CARD_BORDER);
    addBtn(pad + hw + 8, btnY, hw, 38, ACT_RETRY_INPUT, 0, "Nhập lại", C_PRIMARY, C_WHITE, C_OK);
  } else {
    addBtn(pad, btnY, w - pad * 2, 38, ACT_HOME, 0, "Về trang chủ", C_PRIMARY, C_WHITE, C_OK);
  }
}

static void renderTouchTest() {
  int w = dispW(), h = dispH();
  tft.fillScreen(0x0000);
  tft.drawRect(0, 0, w, h, 0x39E7);
  tft.drawFastHLine(0, h / 2, w, 0x18E3);
  tft.drawFastVLine(w / 2, 0, h, 0x18E3);
  drawTextVn(8, 8, "Kiểm tra cảm ứng", C_WHITE, w - 88, true);
  drawTextVn(8, 28, "Chạm để vẽ điểm thử", C_MUTED, w - 20, false);
  addBtn(w - 72, 6, 66, 28, ACT_EXIT_TEST, 0, "THOÁT", C_DANGER, C_WHITE, C_WHITE);
}

static void drawCalTarget(int x, int y, const String &msg) {
  int w = dispW(), h = dispH();
  tft.fillScreen(0x0000);
  drawTextVnCenter(10, h / 2 - 24, w - 20, 22, "HIỆU CHỈNH CẢM ỨNG", C_OK, true);
  drawTextVnCenter(10, h / 2 + 2, w - 20, 22, msg, C_WHITE, false);
  tft.drawCircle(x, y, 12, C_WARN);
  tft.drawCircle(x, y, 5, C_WHITE);
  tft.drawFastHLine(x - 18, y, 37, C_DANGER);
  tft.drawFastVLine(x, y - 18, 37, C_DANGER);
}

static void renderCalibrate() {
  int w = dispW(), h = dispH();
  if (gCalStep == 0) drawCalTarget(28, 28, "Bước 1/2: Chạm tâm TRÊN-TRÁI");
  else drawCalTarget(w - 28, h - 28, "Bước 2/2: Chạm tâm DƯỚI-PHẢI");
}

void renderUi() {
  gBtnCount = 0;
  switch (gScreen) {
    case SCR_HOME:       renderHome(); break;
    case SCR_INPUT:      renderInput(); break;
    case SCR_CONFIRM:    renderConfirm(); break;
    case SCR_ROOMS:      renderRooms(); break;
    case SCR_TICKET:     renderTicket(); break;
    case SCR_MESSAGE:    renderMessage(); break;
    case SCR_TOUCH_TEST: renderTouchTest(); break;
    case SCR_CALIBRATE:  renderCalibrate(); break;
  }
  if (gFocusIdx >= gBtnCount) gFocusIdx = 0;
  for (int i = 0; i < gBtnCount; i++) drawButton(i, false);
  drawIdleProgressBar();
}
` : `
// Fallback hiển thị cho OLED SSD1306 / SH1106 / LCD I2C / không màn hình
void renderUi() {
  gBtnCount = 0;
  String line1 = vnFoldAscii(gClinicName);
  String line2 = (gRoomCount > 0) ? ("> " + vnFoldAscii(gRoomCodes[gFocusIdx % gRoomCount] + " " + gRoomNames[gFocusIdx % gRoomCount])) : vnFoldAscii(gNetStatus);
  String line3 = gTkNo.length() ? ("So: " + gTkNo + " " + gTkRoom) : (WiFi.status() == WL_CONNECTED ? WiFi.localIP().toString() : "WiFi...");
${d.driver === 'SSD1306' ? `
  oled.clearDisplay();
  oled.setTextColor(SSD1306_WHITE);
  oled.setTextSize(1);
  oled.setCursor(0, 0); oled.println(line1.substring(0, 21));
  oled.drawFastHLine(0, 10, 128, SSD1306_WHITE);
  oled.setCursor(0, 20); oled.println(line2.substring(0, 21));
  oled.setCursor(0, 52); oled.println(line3.substring(0, 21));
  oled.display();
` : d.driver === 'SH1106' ? `
  u8g2.clearBuffer();
  u8g2.setFont(u8g2_font_6x10_tf);
  u8g2.drawStr(0, 10, line1.substring(0, 21).c_str());
  u8g2.drawHLine(0, 13, 128);
  u8g2.drawStr(0, 32, line2.substring(0, 21).c_str());
  u8g2.drawStr(0, 62, line3.substring(0, 21).c_str());
  u8g2.sendBuffer();
` : d.driver === 'LCD_I2C' ? `
  lcd.clear();
  lcd.setCursor(0, 0); lcd.print(line1.substring(0, DISPLAY_WIDTH));
  lcd.setCursor(0, 1); lcd.print(line2.substring(0, DISPLAY_WIDTH));
  if (DISPLAY_HEIGHT >= 4) { lcd.setCursor(0, 3); lcd.print(line3.substring(0, DISPLAY_WIDTH)); }
` : `
  Serial.println("[UI] " + line1 + " | " + line2 + " | " + line3);
`}
}
`}

static void showMessage(const String &title, const String &body, uint16_t color, bool retryInput = false) {
  gMsgTitle = title;
  gMsgBody = body;
  gMsgColor = color;
  gMsgRetryInput = retryInput;
  gScreen = SCR_MESSAGE;
  gFocusIdx = 0;
  gLastActivityMs = millis();
  renderUi();
}

void resetSession() {
  gInput = "";
  gSession = "";
  gCandCount = 0;
  gCandIdx = 0;
  gPayer = "self";
  gRoomPage = 0;
  gTkNo = ""; gTkRoom = ""; gTkCode = ""; gTkWarn = ""; gTkAhead = 0;
  gScreen = SCR_HOME;
  gFocusIdx = 0;
  gLastActivityMs = millis();
  gWaitTouchRelease = true;
  gTouchLockoutUntilMs = millis() + 300;
  gTouchDownCount = 0;
  gTouchUpCount = 0;
  gTouchWasDown = false;
  renderUi();
}

void goScreen(ScreenId s) {
  gScreen = s;
  gFocusIdx = 0;
  gLastActivityMs = millis();
  gWaitTouchRelease = true;
  gTouchLockoutUntilMs = millis() + 300;
  gTouchDownCount = 0;
  gTouchUpCount = 0;
  gTouchWasDown = false;
  renderUi();
}

// ===== Máy in nhiệt ESC/POS =====
static void printThermalTicket() {
#if ENABLE_PRINTER && !IS_ESP8266
  if (PIN_PRINTER_TX < 0) return;
  PrinterSerial.write(0x1B); PrinterSerial.write('@'); // Init
  PrinterSerial.write(0x1B); PrinterSerial.write('a'); PrinterSerial.write(1); // Center
  PrinterSerial.println(vnFoldAscii(gClinicName));
  PrinterSerial.println("--------------------------------");
  PrinterSerial.println("SO THU TU");
  PrinterSerial.write(0x1D); PrinterSerial.write('!'); PrinterSerial.write(0x22); // Double/Triple
  PrinterSerial.println(gTkNo);
  PrinterSerial.write(0x1D); PrinterSerial.write('!'); PrinterSerial.write(0x00);
  PrinterSerial.println("Phong: " + vnFoldAscii(gTkRoom));
  PrinterSerial.println("Truoc ban: " + String(gTkAhead) + " nguoi");
  if (gTkCode.length()) PrinterSerial.println("Ma luot: " + gTkCode);
  PrinterSerial.println("--------------------------------\\n\\n\\n");
  PrinterSerial.write(0x1D); PrinterSerial.write('V'); PrinterSerial.write(66); PrinterSerial.write(0); // Cut
#endif
}

// ===== Giao tiếp API BoneDoc =====
static String buildApiUrl(const String &path) {
  String url = gCfg.serverUrl + path;
  url += (path.indexOf('?') >= 0) ? "&k=" : "?k=";
  url += gCfg.kioskToken;
  if (gCfg.clinicCode.length()) url += "&clinic=" + gCfg.clinicCode;
  return url;
}

static bool httpRequest(const char *method, const String &path, const String &jsonBody, int &outCode, String &outBody) {
  outCode = -1; outBody = "";
  if (WiFi.status() != WL_CONNECTED) { gNetStatus = "Mất WiFi"; return false; }
  if (!gCfg.serverUrl.length() || !gCfg.kioskToken.length()) { gNetStatus = "Thiếu cấu hình"; return false; }

  String url = buildApiUrl(path);
  HTTPClient http;
  WiFiClient plainClient;
  WiFiClientSecure secClient;
  bool okBegin = false;
  if (url.startsWith("https://")) {
    secClient.setInsecure();
    okBegin = http.begin(secClient, url);
  } else {
    okBegin = http.begin(plainClient, url);
  }
  if (!okBegin) { gNetStatus = "URL không hợp lệ"; return false; }

  http.setTimeout(5000);
  if (gCfg.clinicCode.length()) http.addHeader("X-Clinic", gCfg.clinicCode);
  if (strcmp(method, "POST") == 0) {
    http.addHeader("Content-Type", "application/json");
    outCode = http.POST(jsonBody);
  } else {
    outCode = http.GET();
  }
  if (outCode > 0) outBody = http.getString();
  http.end();
  Serial.printf("[API] %s %s -> HTTP %d\\n", method, maskTokenInUrl(url).c_str(), outCode);
  return outCode > 0;
}

bool fetchKioskConfig() {
  int code = 0; String body;
  if (!httpRequest("GET", "/api/public/kiosk/config", "", code, body)) {
    gConfigOk = false;
    gNetStatus = "Không kết nối được server";
    if (gScreen == SCR_HOME) renderUi();
    return false;
  }
  if (code != 200) {
    gConfigOk = false;
    gNetStatus = (code == 403) ? "Kiosk chưa được cấp phép" : ("Lỗi server (" + String(code) + ")");
    if (gScreen == SCR_HOME) renderUi();
    return false;
  }

  JsonDocument doc;
  DeserializationError err = deserializeJson(doc, body);
  if (err) {
    gConfigOk = false;
    gNetStatus = "Lỗi JSON config";
    if (gScreen == SCR_HOME) renderUi();
    return false;
  }

  String newClinic = doc["clinic"] | gClinicName;
  String newPaper  = doc["paper_status"] | "ok";
  int newCount = 0;
  bool changed = (newClinic != gClinicName) || (newPaper != gPaperStatus) || !gConfigOk;
  gClinicName = newClinic;
  gKioskName = doc["name"] | gCfg.deviceName;
  gPaperStatus = newPaper;

  for (JsonObject rm : doc["rooms"].as<JsonArray>()) {
    if (newCount >= MAX_ROOMS) break;
    String rc = rm["code"] | "";
    String rn = rm["name"] | "";
    if (rc != gRoomCodes[newCount] || rn != gRoomNames[newCount]) changed = true;
    gRoomCodes[newCount] = rc;
    gRoomNames[newCount] = rn;
    newCount++;
  }
  if (newCount != gRoomCount) changed = true;
  gRoomCount = newCount;
  gConfigOk = true;
  gNetStatus = gRoomCount ? "Sẵn sàng" : "Chưa có phòng mở";

  if (changed && gScreen == SCR_HOME) renderUi();
  return true;
}

void apiReportStatus(const char *kind, const char *note) {
  JsonDocument req;
  req["k"] = gCfg.kioskToken;
  req["kind"] = kind;
  if (note) req["note"] = note;
  String payload; serializeJson(req, payload);
  int code = 0; String resp;
  httpRequest("POST", "/api/public/kiosk/report", payload, code, resp);
}

static void doIdentify(const String &inputCode) {
  String clean = inputCode; clean.trim();
  if (clean.length() < 6) {
    showMessage("Thiếu thông tin", "Vui lòng nhập ít nhất 6 chữ số (mã BN, mã hẹn 9 số, CCCD hoặc SĐT).", C_WARN, true);
    return;
  }
  JsonDocument req;
  req["k"] = gCfg.kioskToken;
  req["code"] = clean;
  String payload; serializeJson(req, payload);

  int code = 0; String body;
  if (!httpRequest("POST", "/api/public/kiosk/identify", payload, code, body)) {
    showMessage("Lỗi kết nối", "Không liên hệ được máy chủ phòng khám. Vui lòng thử lại hoặc ra quầy.", C_DANGER, true);
    return;
  }
  JsonDocument doc;
  deserializeJson(doc, body);
  if (code != 200) {
    String err = doc["error"].is<const char*>() ? doc["error"].as<String>() : String("Không tra cứu được (HTTP " + String(code) + ")");
    showMessage("Chưa hợp lệ", err, C_WARN, true);
    return;
  }
  if (!(doc["found"] | false)) {
    showMessage("Chưa có hồ sơ", "Không tìm thấy hồ sơ với mã này. Vui lòng đến quầy tiếp đón để được hỗ trợ.", C_WARN, true);
    return;
  }

  gSession = doc["session"] | "";
  gCandCount = 0;
  gCandIdx = 0;
  for (JsonObject c : doc["candidates"].as<JsonArray>()) {
    if (gCandCount >= MAX_CANDS) break;
    gCandHasPatient[gCandCount] = c["has_patient"].isNull() ? true : (bool)c["has_patient"];
    gCandName[gCandCount] = c["name_masked"] | "Quý khách";
    gCandBirthYear[gCandCount] = c["birth_year"] | 0;
    gCandBhyt[gCandCount] = c["bhyt_valid"] | false;
    JsonVariant ap = c["appointment"];
    if (!ap.isNull()) {
      gCandHasAppt[gCandCount] = true;
      gCandApptCode[gCandCount] = ap["code"] | "";
      gCandApptDate[gCandCount] = ap["date"] | "";
      gCandApptTime[gCandCount] = ap["time"] | "";
      gCandApptToday[gCandCount] = ap["today"].isNull() ? true : (bool)ap["today"];
      gCandApptDoctor[gCandCount] = ap["doctor"] | "";
    } else {
      gCandHasAppt[gCandCount] = false;
      gCandApptToday[gCandCount] = false;
      gCandApptCode[gCandCount] = "";
    }
    gCandCount++;
  }
  if (gCandCount == 0) {
    showMessage("Chưa có hồ sơ", "Vui lòng đến quầy tiếp đón để được hỗ trợ.", C_WARN, true);
    return;
  }
  gPayer = gCandBhyt[0] ? "bhyt" : "self";
  goScreen(SCR_CONFIRM);
}

static void doIssueTicket(bool useAppointment, const String &roomCode) {
  if (!gSession.length()) { resetSession(); return; }
  JsonDocument req;
  req["k"] = gCfg.kioskToken;
  req["session"] = gSession;
  req["choice"] = gCandIdx;
  req["payer"] = gPayer;
  if (useAppointment) req["use_appointment"] = true;
  else req["room"] = roomCode;
  String payload; serializeJson(req, payload);

  int code = 0; String body;
  if (!httpRequest("POST", "/api/public/kiosk/ticket", payload, code, body)) {
    showMessage("Lỗi kết nối", "Không lấy được số lúc này. Vui lòng thử lại hoặc ra quầy.", C_DANGER, false);
    return;
  }
  JsonDocument doc;
  deserializeJson(doc, body);
  if (code == 401) {
    showMessage("Hết phiên", "Phiên thao tác đã hết hạn. Vui lòng bắt đầu lại.", C_WARN, false);
    return;
  }
  if (doc["duplicate"] | false) {
    showMessage("Đã lấy số", doc["error"] | "Bạn đã lấy số khám hôm nay. Nếu cần hỗ trợ, vui lòng ra quầy.", C_WARN, false);
    return;
  }
  if (code != 200) {
    showMessage("Không cấp số được", doc["error"] | "Vui lòng đến quầy tiếp đón để được hỗ trợ.", C_WARN, false);
    return;
  }

  gTkNo = doc["display_no"] | "---";
  gTkRoom = doc["room"] | roomCode;
  gTkCode = doc["code"] | "";
  gTkAhead = doc["patients_ahead"] | 0;
  gTkWarn = doc["timing_warning"] | "";
  gSession = ""; // Phiên dùng một lần

  beep(60); delay(60); beep(80);
  goScreen(SCR_TICKET);
  printThermalTicket();
}

// ===== Xử lý hành động chung (cả cảm ứng lẫn nút vật lý) =====
void executeAction(BtnAct act, int16_t val) {
  gLastActivityMs = millis();
  switch (act) {
    case ACT_START:
      gInput = "";
      goScreen(SCR_INPUT);
      break;
    case ACT_REFRESH:
      gNetStatus = "Đang làm mới...";
      renderUi();
      fetchKioskConfig();
      break;
    case ACT_HELP:
      showMessage("Cần hỗ trợ?", "Vui lòng đến quầy tiếp đón. Nhân viên sẽ hỗ trợ bạn kiểm tra hồ sơ và lấy số.", C_PRIMARY, false);
      beep(100);
      break;
    case ACT_DIGIT:
      if (gInput.length() < 12) { gInput += String(val); renderUi(); }
      break;
    case ACT_CLR:
      if (gInput.length()) { gInput = ""; renderUi(); }
      break;
    case ACT_BKSP:
      if (gInput.length()) { gInput.remove(gInput.length() - 1); renderUi(); }
      break;
    case ACT_IDENTIFY:
      doIdentify(gInput);
      break;
    case ACT_RETRY_INPUT:
      goScreen(SCR_INPUT);
      break;
    case ACT_HOME:
    case ACT_EXIT_TEST:
      resetSession();
      break;
    case ACT_CONFIRM_YES:
      gPayer = gCandBhyt[gCandIdx] ? "bhyt" : "self";
      gRoomPage = 0;
      goScreen(SCR_ROOMS);
      break;
    case ACT_CONFIRM_NO:
      if (gCandIdx + 1 < gCandCount) {
        gCandIdx++;
        renderUi();
      } else {
        resetSession();
      }
      break;
    case ACT_PAYER_BHYT:
      gPayer = "bhyt"; renderUi(); break;
    case ACT_PAYER_SELF:
      gPayer = "self"; renderUi(); break;
    case ACT_CHECKIN_APPT:
      doIssueTicket(true, "");
      break;
    case ACT_PICK_ROOM:
      if (val >= 0 && val < gRoomCount) doIssueTicket(false, gRoomCodes[val]);
      break;
    case ACT_PAGE_PREV:
      if (gRoomPage > 0) gRoomPage--;
      renderUi();
      break;
    case ACT_PAGE_NEXT:
      if (val > 0) gRoomPage = (gRoomPage + 1) % val;
      renderUi();
      break;
    default:
      break;
  }
}

static void onNavButton(const char *cmd) {
  unsigned long now = millis();
  if (now - gLastBtnDebounceMs < 140) return;
  gLastBtnDebounceMs = now;
  gLastActivityMs = now;
  beep(20);

  if (gScreen == SCR_TOUCH_TEST || gScreen == SCR_CALIBRATE) {
    if (strcmp(cmd, "BACK") == 0 || strcmp(cmd, "OK") == 0) resetSession();
    return;
  }
  if (strcmp(cmd, "BACK") == 0) {
    if (gScreen == SCR_INPUT && gInput.length()) executeAction(ACT_BKSP, 0);
    else resetSession();
    return;
  }
  if (strcmp(cmd, "HELP") == 0) {
    if (gScreen == SCR_HOME) executeAction(ACT_REFRESH, 0);
    else executeAction(ACT_HELP, 0);
    return;
  }
  if (gBtnCount == 0) {
    if (strcmp(cmd, "OK") == 0) fetchKioskConfig();
    return;
  }
  if (strcmp(cmd, "UP") == 0 || strcmp(cmd, "LEFT") == 0) {
    gFocusIdx = (gFocusIdx - 1 + gBtnCount) % gBtnCount;
    renderUi();
  } else if (strcmp(cmd, "DOWN") == 0 || strcmp(cmd, "RIGHT") == 0) {
    gFocusIdx = (gFocusIdx + 1) % gBtnCount;
    renderUi();
  } else if (strcmp(cmd, "OK") == 0) {
    executeAction(gBtns[gFocusIdx].act, gBtns[gFocusIdx].val);
  } else if (strcmp(cmd, "A") == 0) {
    if (gScreen == SCR_HOME) executeAction(ACT_START, 0);
    else if (gScreen == SCR_ROOMS && gCandBhyt[gCandIdx]) executeAction(gPayer == "bhyt" ? ACT_PAYER_SELF : ACT_PAYER_BHYT, 0);
  } else if (strcmp(cmd, "B") == 0) {
    if (gScreen == SCR_INPUT) executeAction(ACT_CLR, 0);
    else executeAction(ACT_REFRESH, 0);
  }
}

// ===== Xử lý hiệu chỉnh cảm ứng 3 điểm & test trực tiếp =====
static void startCalibration() {
  gCalStep = 0;
  gCalWaitingRelease = true;
  gCalStableCount = 0;
  gCalUpCount = 0;
  gScreen = SCR_CALIBRATE;
  renderUi();
  Serial.println("[CAL] Bat dau hieu chinh cam ung. Cham giu tam TREN-TRAI, sau do DUOI-PHAI.");
}

static void finishCalibration() {
  int dx = gCalRawX[1] - gCalRawX[0];
  int dy = gCalRawY[1] - gCalRawY[0];
  if (abs(dx) < 300 && abs(dy) < 300) {
    Serial.println("[CAL][LOI] Khoang cach 2 diem qua gan. Thu lai!");
    showMessage("Hiệu chỉnh lỗi", "Tín hiệu cảm ứng không đổi. Kiểm tra lại dây SPI/I2C.", C_DANGER, false);
    return;
  }
  int w = dispW(), h = dispH();
  // Tự xác định swapXY dựa trên hướng chênh lệch lớn hơn
  int adx = abs(dx), ady = abs(dy);
  // Khi xoay màn ngang hay dọc: so sánh tỷ lệ chênh lệch X/Y
  bool swap = false;
  if (w > h) swap = (ady > adx);
  else if (h > w) swap = (adx > ady);
  else swap = (ady > adx);

  // Chờ tính đúng min/max ở biên thực (từ vị trí tâm 28px đến w-28)
  int rMinX = min(gCalRawX[0], gCalRawX[1]);
  int rMaxX = max(gCalRawX[0], gCalRawX[1]);
  int rMinY = min(gCalRawY[0], gCalRawY[1]);
  int rMaxY = max(gCalRawY[0], gCalRawY[1]);

  int spanW = swap ? (rMaxY - rMinY) : (rMaxX - rMinX);
  int spanH = swap ? (rMaxX - rMinX) : (rMaxY - rMinY);
  int padRawX = (int)((long)spanW * 28L / max(1, w - 56));
  int padRawY = (int)((long)spanH * 28L / max(1, h - 56));

  if (!swap) {
    gCfg.touchMinX = constrain(rMinX - padRawX, 0, 4095);
    gCfg.touchMaxX = constrain(rMaxX + padRawX, 0, 4095);
    gCfg.touchMinY = constrain(rMinY - padRawY, 0, 4095);
    gCfg.touchMaxY = constrain(rMaxY + padRawY, 0, 4095);
    gCfg.touchInvX = (dx < 0);
    gCfg.touchInvY = (dy < 0);
  } else {
    gCfg.touchMinX = constrain(rMinX - padRawY, 0, 4095);
    gCfg.touchMaxX = constrain(rMaxX + padRawY, 0, 4095);
    gCfg.touchMinY = constrain(rMinY - padRawX, 0, 4095);
    gCfg.touchMaxY = constrain(rMaxY + padRawX, 0, 4095);
    gCfg.touchInvX = (dy < 0);
    gCfg.touchInvY = (dx < 0);
  }
  gCfg.touchSwapXY = swap;
  saveTouchCal();
  Serial.printf("[CAL] XONG! swap=%d invX=%d invY=%d X=[%d..%d] Y=[%d..%d]\\n",
    gCfg.touchSwapXY, gCfg.touchInvX, gCfg.touchInvY,
    gCfg.touchMinX, gCfg.touchMaxX, gCfg.touchMinY, gCfg.touchMaxY);
  beep(50); delay(50); beep(100);
  showMessage("Hiệu chỉnh xong", "Đã lưu thông số cảm ứng vào bộ nhớ máy.", C_OK, false);
}

// ===== Quét cảm ứng & nút vật lý =====
static void pollTouch() {
#if !TOUCH_ENABLED
  return;
#else
  unsigned long now = millis();
  if (now - gLastTouchPollMs < 20) return;
  gLastTouchPollMs = now;

  int sx = 0, sy = 0, rx = 0, ry = 0, z1 = 0, z2 = 0, z = 0, irq = -1;
  bool down = readTouchRawDirect(rx, ry, z1, z2, z, irq);
  if (down) mapTouchToScreen(rx, ry, sx, sy);

  if (gScreen == SCR_TOUCH_TEST) {
    if (now - gLastTestPrintMs >= 250 && (down || irq == LOW)) {
      gLastTestPrintMs = now;
      Serial.printf("[TOUCH_TEST] down=%d RAW(%d,%d) Z1=%d Z2=%d Z=%d IRQ=%d -> SCR(%d,%d)\\n",
        down ? 1 : 0, rx, ry, z1, z2, z, irq, sx, sy);
    }
    if (down) {
      gLastActivityMs = now;
${isColorTft ? '      tft.fillCircle(sx, sy, 3, 0xFFE0);' : ''}
      if (!gTouchWasDown && sx >= dispW() - 74 && sy <= 38) {
        gTouchWasDown = true;
        beep(30);
        resetSession();
        return;
      }
    }
    gTouchWasDown = down;
    return;
  }

  if (gScreen == SCR_CALIBRATE) {
    if (gCalWaitingRelease) {
      if (!down) {
        gCalUpCount++;
        if (gCalUpCount >= 3) {
          gCalWaitingRelease = false;
          gCalUpCount = 0;
          gCalStableCount = 0;
          gTouchWasDown = false;
        }
      } else {
        gCalUpCount = 0;
      }
      return;
    }
    if (down) {
      gCalStableCount++;
      if (gCalStableCount >= 2 && !gTouchWasDown) {
        gTouchWasDown = true;
        gCalRawX[gCalStep] = rx;
        gCalRawY[gCalStep] = ry;
        Serial.printf("[CAL] Diem %d: RAW(%d,%d) Z1=%d Z2=%d\\n", gCalStep + 1, rx, ry, z1, z2);
        beep(40);
        gCalStep++;
        gCalWaitingRelease = true;
        gCalUpCount = 0;
        gCalStableCount = 0;
        if (gCalStep >= 2) finishCalibration();
        else renderUi();
      }
    } else {
      gCalStableCount = 0;
      gTouchWasDown = false;
    }
    return;
  }

  // Bắt buộc nhả tay hoàn toàn sau khi chuyển màn hình (chặn tuyệt đối bấm 1 lần ăn 2 màn)
  if (gWaitTouchRelease || (long)(now - gTouchLockoutUntilMs) < 0) {
    if (!down) {
      gTouchUpCount++;
      if (gTouchUpCount >= 4 && (long)(now - gTouchLockoutUntilMs) >= 0) {
        gWaitTouchRelease = false;
        gTouchUpCount = 0;
        gTouchDownCount = 0;
        gTouchWasDown = false;
      }
    } else {
      gTouchUpCount = 0;
    }
    return;
  }

  // Giữ góc phải trên (biểu tượng WiFi) 3 giây -> mở chế độ kiểm tra cảm ứng
  if (down) {
    gTouchUpCount = 0;
    gTouchDownCount++;
    if (!gTouchWasDown) {
      // Cần ít nhất 2 lần đọc liên tiếp (~40ms) mới xác nhận chạm thật (lọc nhiễu gai)
      if (gTouchDownCount >= 2) {
        gTouchWasDown = true;
        gTouchDownMs = now;
        gTouchDownX = sx; gTouchDownY = sy;
        gTouchStableX = sx; gTouchStableY = sy;
        gTechLongPressFired = false;
      }
    } else {
      // Làm mượt tọa độ khi giữ tay (tránh lấy mẫu gai đầu tiên)
      gTouchStableX = (gTouchStableX * 2 + sx) / 3;
      gTouchStableY = (gTouchStableY * 2 + sy) / 3;
      if (!gTechLongPressFired && gTouchDownX > dispW() - 60 && gTouchDownY < 38 && (now - gTouchDownMs >= 3000)) {
        gTechLongPressFired = true;
        gTouchLockoutUntilMs = now + 500;
        beep(120);
        gScreen = SCR_TOUCH_TEST;
        gLastActivityMs = now;
        renderUi();
        Serial.println("[TOUCH] Vao che do TEST_TOUCH (giu goc phai tren 3s)");
      }
    }
  } else {
    gTouchDownCount = 0;
    if (gTouchWasDown) {
      gTouchUpCount++;
      // Cần ít nhất 3 lần đọc liên tiếp không chạm (~60ms) mới xác nhận nhả tay (chống nảy tiếp điểm)
      if (gTouchUpCount < 3) return;
      gTouchUpCount = 0;
      gTouchWasDown = false;
      if (!gTechLongPressFired && (now - gLastTouchTapMs >= 260)) {
        int tx = gTouchStableX, ty = gTouchStableY;
        bool matched = false;
        // Nới nhẹ vùng bấm ±4px giúp bấm dễ trên màn điện trở nhỏ
        for (int i = 0; i < gBtnCount; i++) {
          UiBtn &b = gBtns[i];
          if (tx >= b.x - 4 && tx <= b.x + b.w + 4 && ty >= b.y - 4 && ty <= b.y + b.h + 4) {
            matched = true;
            gLastTouchTapMs = now;
            gTouchLockoutUntilMs = now + 450;
            gFocusIdx = i;
            Serial.printf("[TOUCH] TAP RAW(%d,%d) Z1=%d Z2=%d -> SCR(%d,%d) BTN='%s' act=%d\\n",
              gLastRawX, gLastRawY, gLastZ1, gLastZ2, tx, ty, b.label.c_str(), (int)b.act);
${isColorTft ? '            drawButton(i, true);' : ''}
            beep(25);
            delay(45);
            executeAction(b.act, b.val);
            gTouchDownCount = 0;
            gTouchUpCount = 0;
            gTouchWasDown = false;
            gTouchLockoutUntilMs = millis() + 450;
            break;
          }
        }
        if (!matched) {
          Serial.printf("[TOUCH] MISS RAW(%d,%d) Z1=%d Z2=%d -> SCR(%d,%d) (swap=%d invX=%d invY=%d X=[%d..%d] Y=[%d..%d])\\n",
            gLastRawX, gLastRawY, gLastZ1, gLastZ2, tx, ty,
            gCfg.touchSwapXY, gCfg.touchInvX, gCfg.touchInvY,
            gCfg.touchMinX, gCfg.touchMaxX, gCfg.touchMinY, gCfg.touchMaxY);
        }
      }
    }
  }
#endif
}

static void pollButtons() {
  int pressedLevel = BTN_ACTIVE_LOW ? LOW : HIGH;
  int pins[7] = { gCfg.pinBtnUp, gCfg.pinBtnDown, gCfg.pinBtnOk, gCfg.pinBtnBack, gCfg.pinBtnA, gCfg.pinBtnB, gCfg.pinBtnHelp };
  const char *cmds[7] = { "UP", "DOWN", "OK", "BACK", "A", "B", "HELP" };
  for (int i = 0; i < 7; i++) {
    bool cur = (pins[i] >= 0) && (digitalRead(pins[i]) == pressedLevel);
    if (cur && !gPrevPhysBtn[i]) onNavButton(cmds[i]);
    gPrevPhysBtn[i] = cur;
  }

#if USE_MCP23017
  if (gMcpOk) {
    int mp[9] = { MCP_PIN_UP, MCP_PIN_DOWN, MCP_PIN_LEFT, MCP_PIN_RIGHT, MCP_PIN_OK, MCP_PIN_A, MCP_PIN_B, MCP_PIN_BACK, MCP_PIN_HELP };
    const char *mc[9] = { "UP", "DOWN", "LEFT", "RIGHT", "OK", "A", "B", "BACK", "HELP" };
    for (int i = 0; i < 9; i++) {
      bool cur = (mp[i] >= 0) && (gMcp.digitalRead(mp[i]) == LOW);
      if (cur && !gPrevMcpBtn[i]) onNavButton(mc[i]);
      gPrevMcpBtn[i] = cur;
    }
  }
#endif

  if (gCfg.pinPaperSensor >= 0 && millis() - gLastPaperCheckMs > 3000) {
    gLastPaperCheckMs = millis();
    int st = digitalRead(gCfg.pinPaperSensor);
    if (gLastPaperState != -1 && st != gLastPaperState) {
      gPaperStatus = (st == LOW) ? "out" : "ok";
      apiReportStatus(st == LOW ? "paper_out" : "ok", st == LOW ? "Cam bien bao het giay" : nullptr);
      if (gScreen == SCR_HOME) renderUi();
    }
    gLastPaperState = st;
  }
}

// ===== Serial CLI chẩn đoán & cấu hình nhanh =====
static void printInfo() {
  Serial.println("=== BONEDOC KIOSK v2.0 INFO ===");
  Serial.printf("Device  : %s (%s)\\n", gCfg.deviceName.c_str(), BOARD_ID);
  Serial.println("Server  : " + gCfg.serverUrl);
  Serial.println("Clinic  : " + (gCfg.clinicCode.length() ? gCfg.clinicCode : "(mac dinh)"));
  Serial.printf("WiFi    : %s | connected=%d | IP=%s | RSSI=%d dBm\\n",
    gCfg.wifiSsid.c_str(), WiFi.status() == WL_CONNECTED ? 1 : 0, WiFi.localIP().toString().c_str(), WiFi.RSSI());
  Serial.println("Key     : " + (gCfg.kioskToken.length() ? (gCfg.kioskToken.substring(0, 5) + "...") : "(chua dat)"));
  Serial.printf("Display : %dx%d rot=%d invert=%d | SCK=%d MOSI=%d CS=%d DC=%d RST=%d BL=%d\\n",
    dispW(), dispH(), gCfg.displayRot, gCfg.displayInvert ? 1 : 0,
    PIN_TFT_SCK, PIN_TFT_MOSI, PIN_TFT_CS, PIN_TFT_DC, PIN_TFT_RST, PIN_TFT_BL);
  Serial.printf("Touch   : enabled=%d present=%d CS=%d IRQ=%d SCK=%d MOSI=%d MISO=%d\\n",
    TOUCH_ENABLED, gTouchPresent ? 1 : 0, PIN_TOUCH_CS, PIN_TOUCH_IRQ, PIN_TOUCH_SCK, PIN_TOUCH_MOSI, PIN_TOUCH_MISO);
  Serial.printf("TouchCal: swap=%d invX=%d invY=%d X=[%d..%d] Y=[%d..%d] Z_MIN=%d\\n",
    gCfg.touchSwapXY ? 1 : 0, gCfg.touchInvX ? 1 : 0, gCfg.touchInvY ? 1 : 0,
    gCfg.touchMinX, gCfg.touchMaxX, gCfg.touchMinY, gCfg.touchMaxY, gCfg.touchZMin);
  Serial.printf("Rooms   : %d | ConfigOK=%d | Paper=%s\\n", gRoomCount, gConfigOk ? 1 : 0, gPaperStatus.c_str());
}

static void scanI2c() {
#if DISPLAY_BUS_I2C || TOUCH_BUS_I2C || USE_MCP23017
  Serial.printf("[I2C] Dang quet (SDA=%d, SCL=%d)...\\n", PIN_I2C_SDA, PIN_I2C_SCL);
  int found = 0;
  for (uint8_t addr = 1; addr < 127; addr++) {
    Wire.beginTransmission(addr);
    if (Wire.endTransmission() == 0) {
      Serial.printf("  - Thay thiet bi tai 0x%02X\\n", addr);
      found++;
    }
  }
  Serial.printf("[I2C] Tong cong: %d thiet bi\\n", found);
#else
  Serial.println("[I2C] Khong bat bus I2C trong config.h");
#endif
}

static void handleSerialCommand(String line) {
  line.trim();
  if (!line.length()) return;
  if (line.equalsIgnoreCase("HELP")) {
    Serial.println("Lenh co ban: INFO | PING_API | ROOMS | SCAN_I2C | TEST_DISPLAY | TEST_TOUCH | CALIBRATE | TEST_BTN");
    Serial.println("Chinh cam ung: TOUCH_SWAP <0|1> | TOUCH_INVX <0|1> | TOUCH_INVY <0|1> | TOUCH_Z <100..2000> | RESET_TOUCH");
    Serial.println("Chinh man hinh: ROT <0..3> | INVERT <0|1> | UI <home|input|test>");
    Serial.println("Cau hinh NVS: SET SERVER <url> | SET CLINIC <code> | SET WIFI <ssid> <pass> | SET KEY <token> | SET NAME <ten> | SET PIN <UP|DN|OK|BK|A|B|HELP|BZ|LED|PAP> <gpio> | SAVE | RESET_CFG | REBOOT");
  } else if (line.equalsIgnoreCase("INFO")) {
    printInfo();
  } else if (line.equalsIgnoreCase("SCAN_I2C")) {
    scanI2c();
  } else if (line.equalsIgnoreCase("PING_API")) {
    fetchKioskConfig();
    Serial.printf("[PING_API] OK=%d | %s | rooms=%d\\n", gConfigOk ? 1 : 0, vnFoldAscii(gNetStatus).c_str(), gRoomCount);
  } else if (line.equalsIgnoreCase("ROOMS")) {
    for (int i = 0; i < gRoomCount; i++) Serial.printf("  %d) %s - %s\\n", i + 1, gRoomCodes[i].c_str(), vnFoldAscii(gRoomNames[i]).c_str());
    if (gRoomCount == 0) Serial.println("  (Khong co phong nao dang mo)");
  } else if (line.equalsIgnoreCase("TEST_DISPLAY")) {
${isColorTft ? `
    uint16_t colors[] = {0xF800, 0x07E0, 0x001F, 0xFFFF, 0x0000};
    for (int i = 0; i < 5; i++) { tft.fillScreen(colors[i]); delay(220); }
    renderUi();
    Serial.println("[OK] Da test mau man hinh & ve lai giao dien");
` : '    renderUi(); Serial.println("[OK] Da ve thu man hinh");'}
  } else if (line.equalsIgnoreCase("TEST_TOUCH") || line.equalsIgnoreCase("TOUCH_TEST")) {
    if (gScreen == SCR_TOUCH_TEST) resetSession();
    else { goScreen(SCR_TOUCH_TEST); Serial.println("[TOUCH] Dang o che do TEST_TOUCH. Cham man hinh de xem toa do (go TEST_TOUCH lan nua hoac bam THOAT de dung)."); }
  } else if (line.equalsIgnoreCase("CALIBRATE")) {
    startCalibration();
  } else if (line.startsWith("TOUCH_SWAP ")) {
    gCfg.touchSwapXY = (line.substring(11).toInt() != 0);
    saveTouchCal(); Serial.printf("[OK] touchSwapXY=%d\\n", gCfg.touchSwapXY ? 1 : 0);
  } else if (line.startsWith("TOUCH_INVX ")) {
    gCfg.touchInvX = (line.substring(11).toInt() != 0);
    saveTouchCal(); Serial.printf("[OK] touchInvX=%d\\n", gCfg.touchInvX ? 1 : 0);
  } else if (line.startsWith("TOUCH_INVY ")) {
    gCfg.touchInvY = (line.substring(11).toInt() != 0);
    saveTouchCal(); Serial.printf("[OK] touchInvY=%d\\n", gCfg.touchInvY ? 1 : 0);
  } else if (line.startsWith("TOUCH_Z ")) {
    gCfg.touchZMin = constrain(line.substring(8).toInt(), 50, 2500);
    saveTouchCal(); Serial.printf("[OK] touchZMin=%d\\n", gCfg.touchZMin);
  } else if (line.equalsIgnoreCase("RESET_TOUCH")) {
    clearTouchCal(); Serial.println("[OK] Da reset hieu chinh cam ung ve mac dinh");
  } else if (line.startsWith("ROT ")) {
    gCfg.displayRot = line.substring(4).toInt() & 3;
${isColorTft ? '    tft.setRotation(gCfg.displayRot);\n    renderUi();' : ''}
    saveConfig(); Serial.printf("[OK] displayRot=%d (%dx%d)\\n", gCfg.displayRot, dispW(), dispH());
  } else if (line.startsWith("INVERT ")) {
    gCfg.displayInvert = (line.substring(7).toInt() != 0);
${isColorTft ? '    tft.invertDisplay(gCfg.displayInvert);' : ''}
    saveConfig(); Serial.printf("[OK] displayInvert=%d\\n", gCfg.displayInvert ? 1 : 0);
  } else if (line.startsWith("UI ")) {
    String u = line.substring(3); u.trim(); u.toLowerCase();
    if (u == "home") resetSession();
    else if (u == "input") goScreen(SCR_INPUT);
    else if (u == "test") goScreen(SCR_TOUCH_TEST);
  } else if (line.equalsIgnoreCase("TEST_BTN")) {
    Serial.printf("[BTN] UP=%d DN=%d OK=%d BK=%d A=%d B=%d HELP=%d\\n",
      gCfg.pinBtnUp >= 0 ? digitalRead(gCfg.pinBtnUp) : -1,
      gCfg.pinBtnDown >= 0 ? digitalRead(gCfg.pinBtnDown) : -1,
      gCfg.pinBtnOk >= 0 ? digitalRead(gCfg.pinBtnOk) : -1,
      gCfg.pinBtnBack >= 0 ? digitalRead(gCfg.pinBtnBack) : -1,
      gCfg.pinBtnA >= 0 ? digitalRead(gCfg.pinBtnA) : -1,
      gCfg.pinBtnB >= 0 ? digitalRead(gCfg.pinBtnB) : -1,
      gCfg.pinBtnHelp >= 0 ? digitalRead(gCfg.pinBtnHelp) : -1);
    int rx, ry, z1, z2, z, irq;
    bool d = readTouchRawDirect(rx, ry, z1, z2, z, irq);
    Serial.printf("[TOUCH] down=%d RAW(%d,%d) Z1=%d Z2=%d Z=%d IRQ=%d\\n", d ? 1 : 0, rx, ry, z1, z2, z, irq);
  } else if (line.startsWith("SET SERVER ")) {
    gCfg.serverUrl = line.substring(11); gCfg.serverUrl.trim();
    Serial.println("[OK] SERVER=" + gCfg.serverUrl);
  } else if (line.startsWith("SET CLINIC ")) {
    String v = line.substring(11); v.trim();
    gCfg.clinicCode = (v == "-") ? "" : v;
    Serial.println("[OK] CLINIC=" + gCfg.clinicCode);
  } else if (line.startsWith("SET WIFI ")) {
    String rest = line.substring(9); rest.trim();
    int sp = rest.indexOf(' ');
    if (sp > 0) { gCfg.wifiSsid = rest.substring(0, sp); gCfg.wifiPass = rest.substring(sp + 1); Serial.println("[OK] WIFI=" + gCfg.wifiSsid); }
    else Serial.println("[ERR] Cu phap: SET WIFI <ssid> <pass>");
  } else if (line.startsWith("SET KEY ")) {
    gCfg.kioskToken = line.substring(8); gCfg.kioskToken.trim();
    Serial.println("[OK] Da cap nhat Kiosk Key");
  } else if (line.startsWith("SET OTA ")) {
    gCfg.otaUrl = line.substring(8); gCfg.otaUrl.trim();
    Serial.println("[OK] OTA=" + gCfg.otaUrl);
  } else if (line.startsWith("SET NAME ")) {
    gCfg.deviceName = line.substring(9); gCfg.deviceName.trim();
    Serial.println("[OK] NAME=" + gCfg.deviceName);
  } else if (line.startsWith("SET PIN ")) {
    String rest = line.substring(8); rest.trim();
    int sp = rest.indexOf(' ');
    if (sp > 0) {
      String k = rest.substring(0, sp); k.toUpperCase();
      int gpio = rest.substring(sp + 1).toInt();
      if (k == "UP") gCfg.pinBtnUp = gpio;
      else if (k == "DN" || k == "DOWN") gCfg.pinBtnDown = gpio;
      else if (k == "OK") gCfg.pinBtnOk = gpio;
      else if (k == "BK" || k == "BACK") gCfg.pinBtnBack = gpio;
      else if (k == "A") gCfg.pinBtnA = gpio;
      else if (k == "B") gCfg.pinBtnB = gpio;
      else if (k == "HELP") gCfg.pinBtnHelp = gpio;
      else if (k == "BZ" || k == "BUZZER") gCfg.pinBuzzer = gpio;
      else if (k == "LED") gCfg.pinStatusLed = gpio;
      else if (k == "PAP") gCfg.pinPaperSensor = gpio;
      else { Serial.println("[ERR] Ten chan khong hop le"); return; }
      initPins();
      Serial.printf("[OK] PIN %s = %d\\n", k.c_str(), gpio);
    }
  } else if (line.equalsIgnoreCase("SAVE")) {
    saveConfig();
  } else if (line.equalsIgnoreCase("RESET_CFG")) {
${is8266 ? '' : '    if (gPrefs.begin("bonedoc", false)) { gPrefs.clear(); gPrefs.end(); }'}
    loadConfig();
    Serial.println("[OK] Da xoa cau hinh NVS, dung lai config.h");
  } else if (line.equalsIgnoreCase("REBOOT")) {
    Serial.println("Dang khoi dong lai...");
    delay(200);
    ESP.restart();
  } else {
    Serial.println("[ERR] Lenh khong ho tro. Go HELP de xem huong dan.");
  }
}

void pollSerial() {
  while (Serial.available()) {
    char c = (char)Serial.read();
    if (c == '\\r') continue;
    if (c == '\\n') {
      handleSerialCommand(gSerialLine);
      gSerialLine = "";
    } else if (gSerialLine.length() < 300) {
      gSerialLine += c;
    }
  }
}

void setup() {
  Serial.begin(SERIAL_BAUD);
  delay(250);
  Serial.println("\\n=== BoneDoc Kiosk v2.0 khoi dong ===");
  loadConfig();
  initPins();
  initDisplayAndTouch();
  gNetStatus = "Đang kết nối WiFi...";
  renderUi();

  WiFi.mode(WIFI_STA);
  if (gCfg.wifiSsid.length()) {
    Serial.printf("[WIFI] Ket noi '%s'...\\n", gCfg.wifiSsid.c_str());
    WiFi.begin(gCfg.wifiSsid.c_str(), gCfg.wifiPass.c_str());
    unsigned long t0 = millis();
    while (WiFi.status() != WL_CONNECTED && millis() - t0 < 12000) {
      pollSerial();
      delay(150);
    }
  }
  if (gCfg.pinStatusLed >= 0) digitalWrite(gCfg.pinStatusLed, WiFi.status() == WL_CONNECTED ? HIGH : LOW);
  gLastWifiTryMs = millis();
  fetchKioskConfig();
  printInfo();
  gLastPollMs = millis();
  gLastActivityMs = millis();
  renderUi();
}

void loop() {
  unsigned long now = millis();
  pollSerial();
  pollTouch();
  pollButtons();

  // Tự về trang chủ sau IDLE_SECONDS (hoặc TICKET_SECONDS khi đang hiện phiếu)
  // Dùng millis() mới nhất để tránh tràn số âm (unsigned underflow) khi pollTouch/pollSerial vừa cập nhật gLastActivityMs
  now = millis();
  if (gScreen != SCR_HOME && gScreen != SCR_CALIBRATE) {
    unsigned long limit = (gScreen == SCR_TICKET ? (unsigned long)TICKET_SECONDS : (unsigned long)IDLE_SECONDS) * 1000UL;
    if ((long)(now - gLastActivityMs) >= (long)limit) {
      resetSession();
    }
${isColorTft ? `    else if ((long)(now - gLastBarMs) >= 500L) {
      gLastBarMs = now;
      drawIdleProgressBar();
    }` : ''}
  }

  // Duy trì WiFi không chặn luồng chính
  if (WiFi.status() != WL_CONNECTED && gCfg.wifiSsid.length() && (now - gLastWifiTryMs >= 15000UL)) {
    gLastWifiTryMs = now;
    Serial.println("[WIFI] Thu ket noi lai...");
    WiFi.reconnect();
  }
  if (gCfg.pinStatusLed >= 0) digitalWrite(gCfg.pinStatusLed, WiFi.status() == WL_CONNECTED ? HIGH : LOW);

  // Làm tươi danh sách phòng & trạng thái chỉ khi đang ở màn hình chờ (không giật khi đang thao tác)
  if (gScreen == SCR_HOME && (now - gLastPollMs >= (unsigned long)POLL_INTERVAL_SEC * 1000UL)) {
    gLastPollMs = now;
    if (WiFi.status() == WL_CONNECTED) fetchKioskConfig();
  }
  delay(8);
}
`;
}

export function generatePlatformioIni(cfg) {
  const b = BOARDS[cfg.board_id] || BOARDS.custom;
  const d = DISPLAYS[cfg.display_id] || DISPLAYS.none;
  const t = TOUCHES[cfg.touch_id] || TOUCHES.none;
  const is8266 = b.chip === 'esp8266';
  const isColorTft = d.driver === 'ST7789' || d.driver === 'ST7735' || d.driver === 'ILI9341';

  const deps = ['bblanchon/ArduinoJson@^7'];
  if (d.lib) deps.push(d.lib);
  if (isColorTft || d.driver === 'SSD1306') {
    if (!deps.includes('adafruit/Adafruit GFX Library')) deps.push('adafruit/Adafruit GFX Library');
  }
  if (!is8266 && isColorTft) deps.push('olikraus/U8g2_for_Adafruit_GFX');
  // XPT2046 dùng driver nội bộ trong bonedoc_kiosk.ino (hỗ trợ cả chung SPI & HSPI riêng + hiệu chỉnh NVS)
  if (t.lib && t.id !== 'xpt2046') deps.push(t.lib);
  if (cfg.use_mcp23017) deps.push('adafruit/Adafruit MCP23017 Arduino Library');

  const flags = [];
  if (b.id === 'esp32s3_aizawa') {
    flags.push('-DARDUINO_USB_CDC_ON_BOOT=0');
  }

  return `; Tự động sinh bởi BoneDoc Kiosk Studio
; Board: ${b.label} | Màn hình: ${d.label} | Cảm ứng: ${t.label}
[env:${b.id}]
platform = ${b.platform}
board = ${b.pioBoard}
framework = arduino
monitor_speed = ${Number(cfg.serial_baud) || 115200}
upload_speed = ${is8266 ? 115200 : 460800}
${flags.length ? `build_flags =\n  ${flags.join('\n  ')}\n` : ''}lib_deps =
  ${deps.join('\n  ')}
`;
}

export function generatePinsJson(cfg) {
  return JSON.stringify(cfg, null, 2);
}

export function generateAllFiles(cfg) {
  return {
    'config.h': generateConfigHeader(cfg),
    'bonedoc_kiosk.ino': generateArduinoIno(cfg),
    'platformio.ini': generatePlatformioIni(cfg),
    'pins.json': generatePinsJson(cfg),
  };
}
