#include <Arduino.h>
#include <Preferences.h>
#include <Arduino_GFX_Library.h>
#include <Fonts/FreeSans9pt7b.h>
#include <Fonts/FreeSans12pt7b.h>
#include <Fonts/FreeMonoBold24pt7b.h>
#include <WiFi.h>
#include <XPT2046_Touchscreen_TT.h>
#include <qrcode.h>

#include "KioskApi.h"
#include "config.h"

// Arduino_GFX colour aliases (TFT_eSPI compat)
#define TFT_BLACK  0x0000u
#define TFT_WHITE  0xFFFFu

// Display pins (separate SPI bus from XPT2046 touch on GPIO 11/12/13)
#define TFT_DC    16
#define TFT_CS    5
#define TFT_RST   17
#define TFT_SCLK  18
#define TFT_MOSI  20
#define TFT_MISO  19
#define TFT_BL    21

namespace {

// ---------- Display init ----------
Arduino_DataBus *bus = new Arduino_HWSPI(TFT_DC, TFT_CS, TFT_SCLK, TFT_MOSI, TFT_MISO);
// rotation=2, IPS=false (sends INVOFF; fixes inverted colors on this ST7789V panel)
Arduino_GFX *tft = new Arduino_ST7789(bus, TFT_RST, 2 /*rotation*/, false /*IPS*/, 240, 320);

Preferences preferences;
KioskApi api;
SPIClass touchSpi(HSPI);
// Polling mode (255) avoids permanent touch lockup if T_IRQ floats or is unwired.
XPT2046_Touchscreen touch(KIOSK_TOUCH_CS, 255);

KioskConfig config;
KioskIdentify identifyResult;
KioskTicket ticket;
std::vector<KioskCandidate> candidates;

String sessionId;
String input;
String messageText;
String quickName;
String quickDob;
String quickPhone;
String quickGender = "female";
int candidateChoice = 0;
int roomPage = 0;
bool payerBhyt = false;
bool qrVisible = true;

unsigned long idleDeadline = 0;
unsigned long ticketDeadline = 0;
unsigned long lastTouchAt = 0;
bool touchWasDown = false;

struct TouchCalibration {
    int32_t xLeft;
    int32_t xRight;
    int32_t yTop;
    int32_t yBottom;
    uint8_t swap;
    uint8_t valid;
};

TouchCalibration touchCal = {300, 3900, 300, 3900, 0, 1};

uint16_t C_BRAND;
uint16_t C_DARK;
uint16_t C_BG;
uint16_t C_TEXT;
uint16_t C_MUTED;
uint16_t C_SOFT;
uint16_t C_BAD;
uint16_t C_WHITE;
uint16_t C_PANEL;

enum class Screen {
    BOOT,
    HOME,
    IDENTIFY,
    CONFIRM,
    ROOMS,
    TICKET,
    MESSAGE,
    QUICK_NAME,
    QUICK_DOB,
    QUICK_PHONE,
    QUICK_GENDER,
    QUICK_CONSENT
};

enum class MessageAction { NONE, RETRY_CONFIG, QUICK_REGISTER };

Screen screen = Screen::BOOT;
MessageAction messageAction = MessageAction::NONE;
bool messageFatal = false;

struct Rect {
    int16_t x;
    int16_t y;
    int16_t w;
    int16_t h;

    bool contains(int px, int py) const {
        return px >= x && px < x + w && py >= y && py < y + h;
    }
};

const Rect HEADER_ACTION = {182, 4, 54, 24};
const Rect START_BUTTON = {20, 210, 200, 64};
const Rect IDENTIFY_OK = {10, 292, 220, 24};
const Rect CONFIRM_YES = {20, 200, 200, 52};
const Rect CONFIRM_NO = {20, 264, 200, 40};
const Rect APPOINTMENT_BUTTON = {10, 42, 220, 36};
const Rect PAYER_BHYT = {10, 88, 105, 36};
const Rect PAYER_SELF = {125, 88, 105, 36};
const Rect ROOM_BUTTONS[3] = {
        {10, 134, 220, 36}, {10, 176, 220, 36}, {10, 218, 220, 36}};
const Rect ROOM_PREV = {10, 270, 65, 34};
const Rect ROOM_NEXT = {87, 270, 65, 34};
const Rect ROOM_BACK = {165, 270, 65, 34};
const Rect TICKET_REPORT = {10, 282, 110, 28};
const Rect TICKET_DONE = {130, 282, 100, 28};
const Rect MESSAGE_PRIMARY = {20, 200, 200, 48};
const Rect MESSAGE_HOME = {20, 262, 200, 42};
const Rect QUICK_SPACE = {10, 250, 130, 32};
const Rect QUICK_OK = {150, 250, 80, 32};
const Rect QUICK_BACK = {10, 286, 220, 26};
const Rect GENDER_MALE = {20, 110, 200, 52};
const Rect GENDER_FEMALE = {20, 174, 200, 52};
const Rect CONSENT_YES = {20, 208, 200, 50};
const Rect CONSENT_NO = {20, 268, 200, 36};

const Rect KEYPAD[12] = {
        {10, 110, 70, 40}, {85, 110, 70, 40}, {160, 110, 70, 40},
        {10, 155, 70, 40}, {85, 155, 70, 40}, {160, 155, 70, 40},
        {10, 200, 70, 40}, {85, 200, 70, 40}, {160, 200, 70, 40},
        {10, 245, 70, 40}, {85, 245, 70, 40}, {160, 245, 70, 40}};

const char *const KEYPAD_LABELS[12] = {
        "1", "2", "3", "4", "5", "6", "7", "8", "9", "XOA", "0", "<"};
const char *const DIGIT_ROW = "1234567890";
const char *const QWERTY_ROW = "QWERTYUIOP";
const char *const ASDF_ROW = "ASDFGHJKL";
const char *const ZXCV_ROW = "ZXCVBNM<";

// ---------- Font helpers ----------
// Map legacy TFT_eSPI font numbers to GFXfont pointers.
// Font 0/1 = built-in tiny GLCD (nullptr = default GFX font)
// Font 2   = FreeSans9pt7b  (~14px cap height)
// Font 4   = FreeSans12pt7b (~17px cap height)
// Font 6/7 = FreeMonoBold24pt7b (~32px cap height)
static const GFXfont *mapFont(uint8_t fontNum) {
    switch (fontNum) {
        case 2:  return &FreeSans9pt7b;
        case 4:  return &FreeSans12pt7b;
        case 6:
        case 7:  return &FreeMonoBold24pt7b;
        default: return nullptr; // tiny GLCD built-in
    }
}

// Approximate cap height in pixels for each font (used for centering).
static int fontHeight(uint8_t fontNum) {
    switch (fontNum) {
        case 2:  return 14;
        case 4:  return 17;
        case 6:
        case 7:  return 32;
        default: return 8;
    }
}

// Set font by legacy number.
static void setFont(uint8_t fontNum) {
    tft->setFont(mapFont(fontNum));
}

// Measure text width using current font setting.
static int16_t textWidth(const String &str) {
    int16_t x1, y1;
    uint16_t w, h;
    tft->getTextBounds(str, 0, 0, &x1, &y1, &w, &h);
    return static_cast<int16_t>(w);
}

// Draw string with Middle-Center datum equivalent.
static void drawStringMC(const String &str, int16_t cx, int16_t cy, uint8_t fontNum) {
    int16_t tw = textWidth(str);
    int16_t fh = fontHeight(fontNum);
    // Built-in GLCD font (0/1) uses top-left cursor; custom GFXfonts use baseline.
    int16_t cursorY = (fontNum == 0 || fontNum == 1) ? (cy - fh / 2) : (cy + fh / 2);
    tft->setCursor(cx - tw / 2, cursorY);
    tft->print(str);
}

// Draw string with Top-Left datum equivalent.
static void drawStringTL(const String &str, int16_t x, int16_t y, uint8_t fontNum) {
    int16_t cursorY = (fontNum == 0 || fontNum == 1) ? y : (y + fontHeight(fontNum));
    tft->setCursor(x, cursorY);
    tft->print(str);
}

// Draw string with Bottom-Center datum equivalent.
static void drawStringBC(const String &str, int16_t cx, int16_t y, uint8_t fontNum) {
    int16_t tw = textWidth(str);
    int16_t cursorY = (fontNum == 0 || fontNum == 1) ? (y - fontHeight(fontNum)) : y;
    tft->setCursor(cx - tw / 2, cursorY);
    tft->print(str);
}

// ---------- Unicode helpers ----------
char foldCodepoint(uint32_t cp) {
    if (cp < 0x80) return static_cast<char>(cp);
    if (cp == 0x0110) return 'D';
    if (cp == 0x0111) return 'd';
    if (cp >= 0x1EA0 && cp <= 0x1EB7) return 'a';
    if (cp >= 0x1EB8 && cp <= 0x1EC7) return 'e';
    if (cp >= 0x1EC8 && cp <= 0x1ECB) return 'i';
    if (cp >= 0x1ECC && cp <= 0x1EE3) return 'o';
    if (cp >= 0x1EE4 && cp <= 0x1EF1) return 'u';
    if (cp >= 0x1EF2 && cp <= 0x1EF9) return 'y';
    if ((cp >= 0x00C0 && cp <= 0x00C5) || (cp >= 0x00E0 && cp <= 0x00E5)
            || (cp >= 0x0100 && cp <= 0x0105)) {
        return 'a';
    }
    if (cp == 0x00C7 || cp == 0x00E7) return 'c';
    if ((cp >= 0x00C8 && cp <= 0x00CB) || (cp >= 0x00E8 && cp <= 0x00EB)) return 'e';
    if ((cp >= 0x00CC && cp <= 0x00CF) || (cp >= 0x00EC && cp <= 0x00EF)) return 'i';
    if (cp == 0x00D1 || cp == 0x00F1) return 'n';
    if ((cp >= 0x00D2 && cp <= 0x00D6) || (cp >= 0x00F2 && cp <= 0x00F6)
            || (cp >= 0x01A0 && cp <= 0x01A1)) {
        return 'o';
    }
    if ((cp >= 0x00D9 && cp <= 0x00DC) || (cp >= 0x00F9 && cp <= 0x00FC)
            || (cp >= 0x01AF && cp <= 0x01B0)) {
        return 'u';
    }
    if (cp == 0x00DD || cp == 0x00FD || cp == 0x00FF) return 'y';
    return 0;
}

String asciiText(const String &value) {
    String output;
    output.reserve(value.length());
    for (size_t i = 0; i < value.length();) {
        const uint8_t first = static_cast<uint8_t>(value[i]);
        uint32_t cp = 0;
        size_t bytes = 0;
        if (first < 0x80) {
            cp = first;
            bytes = 1;
        } else if ((first & 0xE0) == 0xC0) {
            cp = first & 0x1F;
            bytes = 2;
        } else if ((first & 0xF0) == 0xE0) {
            cp = first & 0x0F;
            bytes = 3;
        } else if ((first & 0xF8) == 0xF0) {
            cp = first & 0x07;
            bytes = 4;
        } else {
            ++i;
            continue;
        }
        if (i + bytes > value.length()) break;
        bool valid = true;
        for (size_t j = 1; j < bytes; ++j) {
            const uint8_t next = static_cast<uint8_t>(value[i + j]);
            if ((next & 0xC0) != 0x80) {
                valid = false;
                break;
            }
            cp = (cp << 6) | (next & 0x3F);
        }
        if (valid) {
            const char folded = foldCodepoint(cp);
            if (folded >= 32 && folded < 127) output += folded;
        }
        i += bytes;
    }
    return output;
}

String fitText(const String &value, int maxWidth, uint8_t font) {
    setFont(font);
    if (textWidth(value) <= maxWidth) return value;
    String output = value;
    while (output.length() > 1 && textWidth(output + "..") > maxWidth) {
        output.remove(output.length() - 1);
    }
    return output + "..";
}

void drawHeader(const String &title, const String &action = "") {
    tft->fillRect(0, 0, 240, 32, C_BRAND);
    setFont(2);
    tft->setTextColor(C_WHITE, C_BRAND);
    String titleFit = fitText(asciiText(title), action.isEmpty() ? 228 : 170, 2);
    int16_t titleX = action.isEmpty() ? 120 : 90;
    drawStringMC(titleFit, titleX, 16, 2);
    if (!action.isEmpty()) {
        tft->fillRect(HEADER_ACTION.x, HEADER_ACTION.y, HEADER_ACTION.w, HEADER_ACTION.h, C_DARK);
        setFont(2);
        drawStringMC(action, HEADER_ACTION.x + HEADER_ACTION.w / 2, HEADER_ACTION.y + HEADER_ACTION.h / 2, 2);
    }
}

void clearBody() {
    tft->fillRect(0, 32, 240, 288, C_BG);
}

void drawCentered(const String &value, int y, uint8_t font, uint16_t color) {
    setFont(font);
    tft->setTextColor(color, C_BG);
    drawStringMC(fitText(asciiText(value), 224, font), 120, y, font);
}

int drawWrapped(
        const String &value,
        int x,
        int y,
        int maxWidth,
        uint8_t font,
        uint16_t color,
        int lineHeight = 0) {
    setFont(font);
    tft->setTextColor(color, C_BG);
    if (lineHeight <= 0) lineHeight = fontHeight(font) + 4;

    String text = asciiText(value);
    String line;
    int lineY = y;
    int start = 0;
    while (start <= static_cast<int>(text.length())) {
        int space = text.indexOf(' ', start);
        if (space < 0) space = text.length();
        String word = text.substring(start, space);
        String candidate = line.isEmpty() ? word : line + " " + word;
        if (!line.isEmpty() && textWidth(candidate) > maxWidth) {
            setFont(font);
            drawStringTL(fitText(line, maxWidth, font), x, lineY, font);
            setFont(font);
            lineY += lineHeight;
            line = word;
        } else {
            line = candidate;
        }
        if (space == static_cast<int>(text.length())) break;
        start = space + 1;
    }
    if (!line.isEmpty()) {
        setFont(font);
        drawStringTL(fitText(line, maxWidth, font), x, lineY, font);
        lineY += lineHeight;
    }
    return lineY;
}

void drawButton(
        const Rect &rect,
        const String &label,
        uint16_t background,
        uint16_t foreground,
        uint8_t font = 2) {
    tft->fillRect(rect.x, rect.y, rect.w, rect.h, background);
    tft->drawRect(rect.x, rect.y, rect.w, rect.h, C_DARK);
    setFont(font);
    tft->setTextColor(foreground, background);
    String fit = fitText(asciiText(label), rect.w - 10, font);
    drawStringMC(fit, rect.x + rect.w / 2, rect.y + rect.h / 2, font);
}

void armIdle(unsigned long milliseconds) {
    idleDeadline = millis() + milliseconds;
}

void armIdleFromConfig() {
    int seconds = config.idleSeconds > 0 ? config.idleSeconds : KIOSK_DEFAULT_IDLE_SECONDS;
    armIdle(static_cast<unsigned long>(seconds) * 1000UL);
}

void drawBusy(const String &text) {
    clearBody();
    drawCentered("DANG XU LY", 100, 4, C_TEXT);
    drawWrapped(text, 20, 150, 200, 2, C_MUTED);
}

void drawBoot(const String &status) {
    tft->fillScreen(C_BG);
    drawHeader("KIOSK ESP32");
    drawCentered("LAY SO KHAM", 105, 4, C_BRAND);
    drawCentered("ST7789V - " + String(KIOSK_FIRMWARE_VERSION), 145, 2, C_MUTED);
    drawWrapped(status, 20, 200, 200, 2, C_TEXT);
}

void drawHome() {
    screen = Screen::HOME;
    tft->fillScreen(C_BG);
    drawHeader("LAY SO KHAM");
    drawCentered(config.clinic.isEmpty() ? "PHONG KHAM" : config.clinic, 75, 4, C_TEXT);
    drawCentered("He thong lay so tu dong", 115, 2, C_MUTED);
    if (config.paperStatus == "out") {
        drawWrapped("Kiosk tam het giay. Vui long ra quay tiep don.", 25, 155, 190, 2, C_BAD);
        drawButton(START_BUTTON, "TAM NGUNG", C_MUTED, C_WHITE, 2);
    } else {
        drawButton(START_BUTTON, "CHAM DE LAY SO", C_BRAND, C_WHITE, 4);
    }
    setFont(1);
    tft->setTextColor(C_MUTED, C_BG);
    const String wifi = WiFi.status() == WL_CONNECTED
            ? "WiFi " + String(WiFi.RSSI()) + " dBm"
            : "Mat ket noi WiFi";
    // BC_DATUM equivalent: bottom-center at (120, 316)
    drawStringBC(wifi, 120, 316, 1);
    armIdleFromConfig();
}

void drawMessage() {
    screen = Screen::MESSAGE;
    tft->fillScreen(C_BG);
    drawHeader(messageFatal ? "LOI HE THONG" : "THONG BAO");
    drawWrapped(messageText, 20, 60, 200, 2, messageFatal ? C_BAD : C_TEXT);
    if (messageAction == MessageAction::RETRY_CONFIG) {
        drawButton(MESSAGE_PRIMARY, "THU LAI", C_BRAND, C_WHITE, 2);
    } else if (messageAction == MessageAction::QUICK_REGISTER) {
        drawButton(MESSAGE_PRIMARY, "DANG KY NHANH", C_BRAND, C_WHITE, 2);
        drawButton(MESSAGE_HOME, "VE TRANG CHU", C_PANEL, C_TEXT, 2);
    } else {
        drawButton(MESSAGE_HOME, "VE TRANG CHU", C_BRAND, C_WHITE, 2);
    }
    armIdleFromConfig();
}

void showMessage(const String &text, MessageAction action = MessageAction::NONE, bool fatal = false) {
    messageText = text;
    messageAction = action;
    messageFatal = fatal;
    drawMessage();
}

void goHome() {
    input = "";
    sessionId = "";
    candidates.clear();
    candidateChoice = 0;
    ticket = KioskTicket();
    qrVisible = true;
    quickName = "";
    quickDob = "";
    quickPhone = "";
    if (config.clinic.isEmpty() && config.name.isEmpty()) {
        showMessage("Chua tai duoc cau hinh kiosk.", MessageAction::RETRY_CONFIG, true);
        return;
    }
    drawHome();
}

void drawIdentify() {
    screen = Screen::IDENTIFY;
    tft->fillScreen(C_BG);
    drawHeader("NHAP SO", "X");
    drawCentered("CCCD 12 so hoac so dien thoai", 44, 2, C_MUTED);
    tft->drawRect(10, 58, 220, 42, C_DARK);
    setFont(4);
    tft->setTextColor(C_TEXT, C_BG);
    drawStringMC(input.isEmpty() ? "_" : input, 120, 79, 4);
    for (int i = 0; i < 12; ++i) {
        drawButton(KEYPAD[i], KEYPAD_LABELS[i], C_PANEL, C_TEXT, 2);
    }
    drawButton(IDENTIFY_OK, "TIEP TUC", C_BRAND, C_WHITE, 2);
    armIdleFromConfig();
}

void drawConfirm() {
    if (candidateChoice < 0 || candidateChoice >= static_cast<int>(candidates.size())) {
        goHome();
        return;
    }
    screen = Screen::CONFIRM;
    const auto &candidate = candidates[candidateChoice];
    tft->fillScreen(C_BG);
    drawHeader("XAC NHAN", "X");
    drawCentered("Xin chao", 58, 2, C_MUTED);
    String who = candidate.nameMasked;
    if (candidate.birthYear > 0) who += " (" + String(candidate.birthYear) + ")";
    drawCentered(who, 98, 4, C_TEXT);
    if (candidate.hasAppointment) {
        drawCentered("Lich hen: " + candidate.appointmentTime, 138, 2, C_TEXT);
        if (!candidate.appointmentDoctor.isEmpty()) {
            drawCentered(candidate.appointmentDoctor, 162, 2, C_MUTED);
        }
    }
    drawCentered("Dung la ban?", 184, 2, C_MUTED);
    drawButton(CONFIRM_YES, "DUNG", C_BRAND, C_WHITE, 4);
    drawButton(CONFIRM_NO, "KHONG PHAI", C_PANEL, C_TEXT, 2);
    armIdleFromConfig();
}

void drawRooms() {
    if (candidateChoice < 0 || candidateChoice >= static_cast<int>(candidates.size())) {
        goHome();
        return;
    }
    screen = Screen::ROOMS;
    const auto &candidate = candidates[candidateChoice];
    tft->fillScreen(C_BG);
    drawHeader("CHON PHONG KHAM", "X");

    if (candidate.hasAppointment) {
        drawButton(APPOINTMENT_BUTTON, "LICH HEN " + candidate.appointmentTime, C_SOFT, C_DARK, 2);
    } else {
        tft->fillRect(APPOINTMENT_BUTTON.x, APPOINTMENT_BUTTON.y, APPOINTMENT_BUTTON.w,
                APPOINTMENT_BUTTON.h, C_BG);
    }

    if (candidate.bhytValid) {
        drawButton(PAYER_BHYT, "BHYT", payerBhyt ? C_BRAND : C_PANEL,
                payerBhyt ? C_WHITE : C_TEXT, 2);
        drawButton(PAYER_SELF, "DICH VU", payerBhyt ? C_PANEL : C_BRAND,
                payerBhyt ? C_TEXT : C_WHITE, 2);
    } else {
        tft->fillRect(10, 88, 220, 36, C_BG);
        drawCentered("Kham dich vu", 106, 2, C_MUTED);
    }

    const int pageSize = 3;
    const int pages = config.rooms.empty()
            ? 1
            : (static_cast<int>(config.rooms.size()) + pageSize - 1) / pageSize;
    if (roomPage >= pages) roomPage = pages - 1;
    if (roomPage < 0) roomPage = 0;

    for (int i = 0; i < pageSize; ++i) {
        const int index = roomPage * pageSize + i;
        if (index >= static_cast<int>(config.rooms.size())) break;
        const auto &room = config.rooms[index];
        String label = room.name.isEmpty() ? room.code : room.name;
        drawButton(ROOM_BUTTONS[i], label, C_PANEL, C_TEXT, 2);
    }
    if (config.rooms.empty()) {
        drawWrapped("Khong co phong kham dang mo.", 20, 145, 200, 2, C_BAD);
    }

    drawButton(ROOM_PREV, "TRUOC", C_PANEL, C_TEXT, 2);
    drawButton(ROOM_NEXT, "SAU", C_PANEL, C_TEXT, 2);
    drawButton(ROOM_BACK, "QUAY LAI", C_PANEL, C_TEXT, 2);
    armIdleFromConfig();
}

void drawQrCode(const String &text, int centerX, int top, int maxSide) {
    if (text.isEmpty()) return;
    const int bufferSize = qrcode_getBufferSize(10);
    auto *modules = static_cast<uint8_t *>(malloc(bufferSize));
    if (modules == nullptr) return;

    QRCode qr;
    bool ok = false;
    for (uint8_t version = 4; version <= 10; ++version) {
        if (qrcode_initText(&qr, modules, version, ECC_LOW, text.c_str()) == 0) {
            ok = true;
            break;
        }
    }
    if (!ok) {
        free(modules);
        return;
    }

    int scale = maxSide / qr.size;
    if (scale < 1) scale = 1;
    const int side = qr.size * scale;
    const int x0 = centerX - side / 2;
    tft->fillRect(x0 - 4, top - 4, side + 8, side + 8, TFT_WHITE);
    for (uint8_t y = 0; y < qr.size; ++y) {
        for (uint8_t x = 0; x < qr.size; ++x) {
            if (qrcode_getModule(&qr, x, y)) {
                tft->fillRect(x0 + x * scale, top + y * scale, scale, scale, TFT_BLACK);
            }
        }
    }
    free(modules);
}

void drawTicket() {
    screen = Screen::TICKET;
    tft->fillScreen(C_BG);
    drawHeader("PHIEU CUA BAN");
    drawCentered("SO THU TU", 42, 2, C_MUTED);
    drawCentered(ticket.displayNo, 78, 4, C_BRAND);
    drawCentered("Phong: " + ticket.room, 122, 4, C_TEXT);
    drawCentered("Nguoi cho truoc: " + String(ticket.patientsAhead), 150, 2, C_MUTED);
    if (!ticket.timingWarning.isEmpty()) {
        drawWrapped(ticket.timingWarning, 15, 164, 210, 1, C_BAD, 12);
    }
    drawQrCode(qrVisible ? ticket.qrUrl : "", 120, 182, 96);
    drawButton(TICKET_REPORT, "BAO LOI IN", C_PANEL, C_TEXT, 1);
    drawButton(TICKET_DONE, "XONG", C_BRAND, C_WHITE, 2);
    ticketDeadline = millis() + KIOSK_TICKET_IDLE_SECONDS * 1000UL;
}

void drawKeyboardRow(const char *keys, int y, int xStart, int keyWidth) {
    const int length = strlen(keys);
    for (int i = 0; i < length; ++i) {
        Rect key = {static_cast<int16_t>(xStart + i * keyWidth),
                static_cast<int16_t>(y),
                static_cast<int16_t>(keyWidth),
                30};
        const char label[2] = {keys[i], 0};
        drawButton(key, label, C_PANEL, C_TEXT, 2);
    }
}

void drawQuickName() {
    screen = Screen::QUICK_NAME;
    tft->fillScreen(C_BG);
    drawHeader("NHAP HO TEN", "X");
    drawCentered("Viet khong dau, toi da 48 ky tu", 42, 2, C_MUTED);
    tft->drawRect(10, 60, 220, 38, C_DARK);
    setFont(2);
    tft->setTextColor(C_TEXT, C_BG);
    // TL_DATUM equivalent inside rect y=60..98 (font 2 height ~14)
    drawStringTL(fitText(quickName, 208, 2), 18, 72, 2);
    drawKeyboardRow(DIGIT_ROW, 108, 10, 22);
    drawKeyboardRow(QWERTY_ROW, 144, 10, 22);
    drawKeyboardRow(ASDF_ROW, 180, 21, 22);
    drawKeyboardRow(ZXCV_ROW, 216, 21, 22);
    drawButton(QUICK_SPACE, "SPACE", C_PANEL, C_TEXT, 2);
    drawButton(QUICK_OK, "TIEP", C_BRAND, C_WHITE, 2);
    drawButton(QUICK_BACK, "HUY", C_PANEL, C_TEXT, 2);
    armIdleFromConfig();
}

void drawNumericQuick(const String &title, const String &hint, const String &value) {
    tft->fillScreen(C_BG);
    drawHeader(title, "X");
    drawCentered(hint, 44, 2, C_MUTED);
    tft->drawRect(10, 58, 220, 42, C_DARK);
    setFont(4);
    tft->setTextColor(C_TEXT, C_BG);
    drawStringMC(value.isEmpty() ? "_" : value, 120, 79, 4);
    for (int i = 0; i < 12; ++i) {
        drawButton(KEYPAD[i], KEYPAD_LABELS[i], C_PANEL, C_TEXT, 2);
    }
    drawButton(IDENTIFY_OK, "TIEP TUC", C_BRAND, C_WHITE, 2);
    armIdleFromConfig();
}

void drawQuickDob() {
    screen = Screen::QUICK_DOB;
    drawNumericQuick("NAM SINH", "Nhap 4 chu so nam sinh", quickDob);
}

void drawQuickPhone() {
    screen = Screen::QUICK_PHONE;
    drawNumericQuick("SO DIEN THOAI", "Nhap 9-10 chu so", quickPhone);
}

void drawQuickGender() {
    screen = Screen::QUICK_GENDER;
    tft->fillScreen(C_BG);
    drawHeader("GIOI TINH", "X");
    drawCentered("Chon gioi tinh", 70, 2, C_MUTED);
    drawButton(GENDER_MALE, "NAM", C_PANEL, C_TEXT, 4);
    drawButton(GENDER_FEMALE, "NU", C_PANEL, C_TEXT, 4);
    armIdleFromConfig();
}

void drawQuickConsent() {
    screen = Screen::QUICK_CONSENT;
    tft->fillScreen(C_BG);
    drawHeader("XAC NHAN DANG KY", "X");
    drawWrapped(quickName + " - " + quickDob + " - " + quickPhone, 20, 48, 200, 2, C_TEXT);
    drawWrapped(
            "Toi dong y de phong kham xu ly thong tin ca nhan de dang ky kham.",
            20, 110, 200, 2, C_MUTED);
    drawButton(CONSENT_YES, "DONG Y & GUI", C_BRAND, C_WHITE, 2);
    drawButton(CONSENT_NO, "KHONG DONG Y", C_PANEL, C_TEXT, 2);
    armIdleFromConfig();
}

void startIdentify() {
    input = "";
    drawIdentify();
}

void sendIdentify() {
    if (input.length() < 9) {
        showMessage("Nhap it nhat 9 chu so.");
        return;
    }
    drawBusy("Dang tra cuu ho so...");
    String error;
    const bool oldId = input.length() == 9 && !input.startsWith("0");
    const bool idNumber = input.length() == 12 || oldId;
    if (!api.identify(idNumber ? input : "", idNumber ? "" : input, identifyResult, error)) {
        showMessage(error, MessageAction::NONE, identifyResult.fatal);
        return;
    }
    if (!identifyResult.found) {
        showMessage(
                "Chua tim thay ho so. Den quay hoac dang ky nhanh.",
                MessageAction::QUICK_REGISTER);
        return;
    }
    candidates = identifyResult.candidates;
    candidateChoice = 0;
    sessionId = identifyResult.session;
    payerBhyt = !candidates.empty() && candidates[0].bhytValid;
    drawConfirm();
}

void sendTicket(const String &room, bool useAppointment) {
    drawBusy("Dang tao phieu kham...");
    String error;
    const String payer = payerBhyt ? "bhyt" : "self";
    if (!api.createTicket(sessionId, candidateChoice, payer, room, useAppointment, ticket, error)) {
        if (api.lastStatus() == 401) {
            goHome();
        } else {
            showMessage(error);
        }
        return;
    }
    if (ticket.duplicate) {
        showMessage("Ban da lay so hom nay. Vui long ra quay de duoc ho tro.");
        return;
    }
    qrVisible = true;
    drawTicket();
}

void sendRegistration() {
    drawBusy("Dang dang ky...");
    String error;
    KioskRegister result;
    if (!api.quickRegister(quickName, quickDob, quickGender, quickPhone, result, error)) {
        showMessage(error);
        return;
    }
    if (!result.created || result.desk) {
        showMessage("Khong tao duoc ho so. Vui long ra quay tiep don.");
        return;
    }
    sessionId = result.session;
    candidates = result.candidates;
    candidateChoice = 0;
    payerBhyt = false;
    roomPage = 0;
    drawRooms();
}

void retryConnection();

bool tapHeaderAction(int x, int y) {
    return HEADER_ACTION.contains(x, y);
}

bool tapKeypad(int x, int y, int &index) {
    for (int i = 0; i < 12; ++i) {
        if (KEYPAD[i].contains(x, y)) {
            index = i;
            return true;
        }
    }
    return false;
}

bool tapKeyboard(int x, int y, char &key) {
    const struct Row {
        const char *keys;
        int y;
        int x;
        int width;
    } rows[] = {
            {DIGIT_ROW, 108, 10, 22},
            {QWERTY_ROW, 144, 10, 22},
            {ASDF_ROW, 180, 21, 22},
            {ZXCV_ROW, 216, 21, 22}};
    for (const auto &row : rows) {
        if (y < row.y || y >= row.y + 30) continue;
        const int length = strlen(row.keys);
        for (int i = 0; i < length; ++i) {
            const int left = row.x + i * row.width;
            if (x >= left && x < left + row.width) {
                key = row.keys[i];
                return true;
            }
        }
    }
    return false;
}

void handleMessageTap(int x, int y) {
    if (messageAction == MessageAction::RETRY_CONFIG && MESSAGE_PRIMARY.contains(x, y)) {
        retryConnection();
        return;
    }
    if (messageAction == MessageAction::QUICK_REGISTER && MESSAGE_PRIMARY.contains(x, y)) {
        quickName = "";
        quickDob = "";
        quickPhone = "";
        quickGender = "female";
        drawQuickName();
        return;
    }
    if (MESSAGE_HOME.contains(x, y)) goHome();
}

void handleTap(int x, int y) {
    if (screen == Screen::HOME) {
        if (START_BUTTON.contains(x, y)) {
            if (config.paperStatus == "out") {
                showMessage("Kiosk tam het giay. Vui long ra quay tiep don.");
            } else {
                startIdentify();
            }
        }
        return;
    }

    if (screen == Screen::MESSAGE) {
        handleMessageTap(x, y);
        return;
    }

    if (screen == Screen::IDENTIFY) {
        if (tapHeaderAction(x, y)) {
            goHome();
            return;
        }
        int index = -1;
        if (tapKeypad(x, y, index)) {
            if (index == 9) {
                input = "";
            } else if (index == 11) {
                if (!input.isEmpty()) input.remove(input.length() - 1);
            } else {
                const char *label = KEYPAD_LABELS[index];
                if (strlen(label) == 1 && input.length() < KIOSK_MAX_NUMERIC_INPUT) input += label;
            }
            drawIdentify();
            return;
        }
        if (IDENTIFY_OK.contains(x, y)) sendIdentify();
        return;
    }

    if (screen == Screen::CONFIRM) {
        if (tapHeaderAction(x, y)) {
            goHome();
            return;
        }
        if (CONFIRM_YES.contains(x, y)) {
            roomPage = 0;
            drawRooms();
        } else if (CONFIRM_NO.contains(x, y)) {
            if (candidateChoice + 1 < static_cast<int>(candidates.size())) {
                ++candidateChoice;
                drawConfirm();
            } else {
                goHome();
            }
        }
        return;
    }

    if (screen == Screen::ROOMS) {
        if (tapHeaderAction(x, y) || ROOM_BACK.contains(x, y)) {
            goHome();
            return;
        }
        if (candidateChoice >= 0 && candidateChoice < static_cast<int>(candidates.size())) {
            const auto &candidate = candidates[candidateChoice];
            if (candidate.hasAppointment && APPOINTMENT_BUTTON.contains(x, y)) {
                sendTicket("", true);
                return;
            }
            if (candidate.bhytValid) {
                if (PAYER_BHYT.contains(x, y)) {
                    payerBhyt = true;
                    drawRooms();
                    return;
                }
                if (PAYER_SELF.contains(x, y)) {
                    payerBhyt = false;
                    drawRooms();
                    return;
                }
            }
        }
        for (int i = 0; i < 3; ++i) {
            const int index = roomPage * 3 + i;
            if (index < static_cast<int>(config.rooms.size()) && ROOM_BUTTONS[i].contains(x, y)) {
                sendTicket(config.rooms[index].code, false);
                return;
            }
        }
        const int pages = config.rooms.empty()
                ? 1
                : (static_cast<int>(config.rooms.size()) + 2) / 3;
        if (ROOM_PREV.contains(x, y) && roomPage > 0) {
            --roomPage;
            drawRooms();
        } else if (ROOM_NEXT.contains(x, y) && roomPage + 1 < pages) {
            ++roomPage;
            drawRooms();
        }
        return;
    }

    if (screen == Screen::TICKET) {
        if (TICKET_DONE.contains(x, y)) {
            goHome();
        } else if (TICKET_REPORT.contains(x, y)) {
            String error;
            drawBusy("Dang gui bao cao...");
            if (api.report("printer_error", "Benh nhan bao khong nhan duoc phieu", error)) {
                showMessage("Da bao nhan vien. Vui long ra quay.");
            } else {
                showMessage(error);
            }
        }
        return;
    }

    if (screen == Screen::QUICK_NAME) {
        if (tapHeaderAction(x, y) || QUICK_BACK.contains(x, y)) {
            goHome();
            return;
        }
        char key = 0;
        if (tapKeyboard(x, y, key)) {
            if (key == '<') {
                if (!quickName.isEmpty()) quickName.remove(quickName.length() - 1);
            } else if (quickName.length() < KIOSK_MAX_NAME_INPUT) {
                quickName += key;
            }
            drawQuickName();
            return;
        }
        if (QUICK_SPACE.contains(x, y)) {
            if (quickName.length() < KIOSK_MAX_NAME_INPUT) quickName += ' ';
            drawQuickName();
        } else if (QUICK_OK.contains(x, y)) {
            quickName.trim();
            if (quickName.length() >= 2) {
                quickDob = "";
                drawQuickDob();
            }
        }
        return;
    }

    if (screen == Screen::QUICK_DOB || screen == Screen::QUICK_PHONE) {
        if (tapHeaderAction(x, y)) {
            if (screen == Screen::QUICK_DOB) {
                drawQuickName();
            } else {
                quickDob = "";
                drawQuickDob();
            }
            return;
        }
        int index = -1;
        if (tapKeypad(x, y, index)) {
            String &target = screen == Screen::QUICK_DOB ? quickDob : quickPhone;
            const int maxLength = screen == Screen::QUICK_DOB ? 4 : 10;
            if (index == 9) {
                target = "";
            } else if (index == 11) {
                if (!target.isEmpty()) target.remove(target.length() - 1);
            } else {
                const char *label = KEYPAD_LABELS[index];
                if (strlen(label) == 1 && target.length() < maxLength) target += label;
            }
            if (screen == Screen::QUICK_DOB) {
                drawQuickDob();
            } else {
                drawQuickPhone();
            }
            return;
        }
        if (IDENTIFY_OK.contains(x, y)) {
            if (screen == Screen::QUICK_DOB && quickDob.length() == 4) {
                drawQuickPhone();
            } else if (screen == Screen::QUICK_PHONE && quickPhone.length() >= 9) {
                drawQuickGender();
            }
        }
        return;
    }

    if (screen == Screen::QUICK_GENDER) {
        if (tapHeaderAction(x, y)) {
            drawQuickPhone();
            return;
        }
        if (GENDER_MALE.contains(x, y)) {
            quickGender = "male";
            drawQuickConsent();
        } else if (GENDER_FEMALE.contains(x, y)) {
            quickGender = "female";
            drawQuickConsent();
        }
        return;
    }

    if (screen == Screen::QUICK_CONSENT) {
        if (tapHeaderAction(x, y) || CONSENT_NO.contains(x, y)) {
            drawQuickGender();
            return;
        }
        if (CONSENT_YES.contains(x, y)) sendRegistration();
    }
}

long absLong(long value) {
    return value < 0 ? -value : value;
}

TS_Point sampleRawPoint() {
    const int samples = 8;
    long sumX = 0;
    long sumY = 0;
    for (int i = 0; i < samples; ++i) {
        unsigned long lastPrint = 0;
        while (!touch.touched()) {
            if (millis() - lastPrint > 1000) {
                lastPrint = millis();
                TS_Point p = touch.getPoint();
                Serial.printf("Waiting touch... raw=(%d,%d,z=%d)\n", p.x, p.y, p.z);
            }
            delay(10);
        }
        TS_Point point = touch.getPoint();
        Serial.printf("Cal sample %d: raw=(%d,%d,z=%d)\n", i, point.x, point.y, point.z);
        sumX += point.x;
        sumY += point.y;
        delay(15);
    }
    while (touch.touched()) {
        touch.getPoint();
        delay(20);
    }
    TS_Point point;
    point.x = sumX / samples;
    point.y = sumY / samples;
    point.z = 0;
    return point;
}

void drawCalibrationTarget(int x, int y) {
    tft->fillScreen(TFT_BLACK);
    setFont(2);
    tft->setTextColor(TFT_WHITE, TFT_BLACK);
    drawStringMC("Cham vao dau cong", 120, 150, 2);
    tft->drawLine(x - 9, y, x + 9, y, TFT_WHITE);
    tft->drawLine(x, y - 9, x, y + 9, TFT_WHITE);
}

bool runTouchCalibration() {
    const int16_t targets[4][2] = {{20, 20}, {220, 20}, {220, 300}, {20, 300}};
    TS_Point raw[4];
    for (int i = 0; i < 4; ++i) {
        drawCalibrationTarget(targets[i][0], targets[i][1]);
        raw[i] = sampleRawPoint();
        delay(250);
    }

    const long leftX = (raw[0].x + raw[3].x) / 2;
    const long rightX = (raw[1].x + raw[2].x) / 2;
    const long topX = (raw[0].x + raw[1].x) / 2;
    const long bottomX = (raw[3].x + raw[2].x) / 2;
    const long leftY = (raw[0].y + raw[3].y) / 2;
    const long rightY = (raw[1].y + raw[2].y) / 2;
    const long topY = (raw[0].y + raw[1].y) / 2;
    const long bottomY = (raw[3].y + raw[2].y) / 2;
    const long xFromRawX = absLong(rightX - leftX);
    const long xFromRawY = absLong(rightY - leftY);
    const long yFromRawX = absLong(bottomX - topX);
    const long yFromRawY = absLong(bottomY - topY);
    const bool swap = (xFromRawY + yFromRawX) > (xFromRawX + yFromRawY);

    TouchCalibration measured{};
    measured.swap = swap ? 1 : 0;
    if (swap) {
        measured.xLeft = leftY;
        measured.xRight = rightY;
        measured.yTop = topX;
        measured.yBottom = bottomX;
    } else {
        measured.xLeft = leftX;
        measured.xRight = rightX;
        measured.yTop = topY;
        measured.yBottom = bottomY;
    }
    if (measured.xLeft == measured.xRight || measured.yTop == measured.yBottom) {
        measured.valid = 0;
        return false;
    }
    measured.valid = 1;
    touchCal = measured;
    return true;
}

int mapTouchAxis(long value, long inMin, long inMax, int outMin, int outMax, int clampMax) {
    if (inMin == inMax) return clampMax / 2;
    const long mapped = outMin + (value - inMin) * (outMax - outMin) / (inMax - inMin);
    if (mapped < 0) return 0;
    if (mapped > clampMax) return clampMax;
    return static_cast<int>(mapped);
}

void setupTouch() {
#if KIOSK_HAS_TOUCH
    // Pass ss=-1 so XPT2046_Touchscreen controls CS (GPIO 14) exclusively.
    touchSpi.begin(KIOSK_TOUCH_CLK, KIOSK_TOUCH_DO, KIOSK_TOUCH_DIN, -1);
    touch.begin(touchSpi);
    touch.setRotation(2);
    touch.setThresholds(250, 75);
    Serial.printf("Touch init: CLK=%d MISO(DO)=%d MOSI(DIN)=%d CS=%d\n",
            KIOSK_TOUCH_CLK, KIOSK_TOUCH_DO, KIOSK_TOUCH_DIN, KIOSK_TOUCH_CS);
    preferences.begin(KIOSK_TOUCH_NAMESPACE, false);
    const bool stored =
            preferences.getBytes(KIOSK_TOUCH_CAL_KEY, &touchCal, sizeof(touchCal))
            == sizeof(touchCal) && touchCal.valid == 1;
    if (!stored && KIOSK_CALIBRATE_ON_FIRST_BOOT) {
        Serial.println("Touch calibration starting...");
        if (runTouchCalibration()) {
            preferences.putBytes(KIOSK_TOUCH_CAL_KEY, &touchCal, sizeof(touchCal));
            Serial.printf("Touch cal saved: x=[%ld..%ld] y=[%ld..%ld] swap=%u\n",
                    static_cast<long>(touchCal.xLeft), static_cast<long>(touchCal.xRight),
                    static_cast<long>(touchCal.yTop), static_cast<long>(touchCal.yBottom),
                    touchCal.swap);
        }
    } else if (stored) {
        Serial.printf("Touch cal loaded: x=[%ld..%ld] y=[%ld..%ld] swap=%u\n",
                static_cast<long>(touchCal.xLeft), static_cast<long>(touchCal.xRight),
                static_cast<long>(touchCal.yTop), static_cast<long>(touchCal.yBottom),
                touchCal.swap);
    }
    preferences.end();
#endif
}

bool readTouch(uint16_t &x, uint16_t &y) {
#if KIOSK_HAS_TOUCH
    if (!touch.touched()) return false;
    TS_Point point = touch.getPoint();
    long rawX = point.x;
    long rawY = point.y;
    if (touchCal.swap) {
        const long tmp = rawX;
        rawX = rawY;
        rawY = tmp;
    }
    x = static_cast<uint16_t>(mapTouchAxis(rawX, touchCal.xLeft, touchCal.xRight, 20, 220, 239));
    y = static_cast<uint16_t>(mapTouchAxis(rawY, touchCal.yTop, touchCal.yBottom, 20, 300, 319));
    Serial.printf("Touch raw=(%d,%d,z=%d) -> (%u,%u)\n", point.x, point.y, point.z, x, y);
    return true;
#else
    x = 0;
    y = 0;
    return false;
#endif
}

bool connectWifi() {
    if (strlen(KIOSK_WIFI_SSID) == 0) return false;
    WiFi.mode(WIFI_STA);
    WiFi.begin(KIOSK_WIFI_SSID, KIOSK_WIFI_PASSWORD);
    const unsigned long started = millis();
    while (WiFi.status() != WL_CONNECTED && millis() - started < KIOSK_WIFI_TIMEOUT_MS) {
        delay(250);
    }
    return WiFi.status() == WL_CONNECTED;
}

void retryConnection() {
    drawBoot("Dang ket noi lai...");
    if (!connectWifi()) {
        showMessage("Khong ket noi duoc WiFi. Kiem tra secrets.h.", MessageAction::RETRY_CONFIG, true);
        return;
    }
    api.begin(KIOSK_BASE_URL, KIOSK_TOKEN, KIOSK_CLINIC_CODE);
    drawBusy("Dang tai cau hinh...");
    String error;
    if (!api.getConfig(config, error)) {
        showMessage(error, MessageAction::RETRY_CONFIG, api.lastStatus() == 403);
        return;
    }
    goHome();
}

void handleTouch() {
    uint16_t x = 0;
    uint16_t y = 0;
    const bool down = readTouch(x, y);
    if (down && !touchWasDown && millis() - lastTouchAt > 250) {
        lastTouchAt = millis();
        if (screen == Screen::TICKET) {
            ticketDeadline = millis() + KIOSK_TICKET_IDLE_SECONDS * 1000UL;
        } else {
            armIdleFromConfig();
        }
        handleTap(x, y);
    }
    touchWasDown = down;
}

}  // namespace

void setup() {
    Serial.begin(115200);
    C_BRAND = tft->color565(0, 121, 107);
    C_DARK  = tft->color565(0, 77, 64);
    C_BG    = TFT_WHITE;
    C_TEXT  = tft->color565(33, 33, 33);
    C_MUTED = tft->color565(96, 125, 139);
    C_SOFT  = tft->color565(178, 223, 219);
    C_BAD   = tft->color565(198, 40, 40);
    C_WHITE = TFT_WHITE;
    C_PANEL = tft->color565(236, 239, 241);

    // Bat backlight truoc khi init man hinh
    pinMode(TFT_BL, OUTPUT);
    digitalWrite(TFT_BL, HIGH);
    Serial.println("BL on");

    // begin() khoi dong SPI va init ST7789V; truyen SPI clock 27 MHz
    if (!tft->begin(27000000UL)) {
        Serial.println("TFT init FAILED");
    } else {
        Serial.println("TFT init done");
    }
    // rotation=2 da duoc truyen vao constructor; co the goi lai day neu can
    // tft->setRotation(2);
    // IPS=true trong constructor da xu ly inversion; khong can writecommand(0x21)
    tft->fillScreen(C_BG);
    Serial.println("fillScreen done");
#if KIOSK_HAS_TOUCH
    setupTouch();
#endif
    drawBoot("Dang khoi dong...");
    retryConnection();
}

void loop() {
    handleTouch();
    if (screen == Screen::TICKET && millis() > ticketDeadline) {
        goHome();
    } else if (screen != Screen::HOME && screen != Screen::BOOT && screen != Screen::MESSAGE
            && millis() > idleDeadline) {
        goHome();
    }
    delay(10);
}
