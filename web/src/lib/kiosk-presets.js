// Bảng cấu hình mặc định (đa board, đa màn hình, cảm ứng, nút vật lý, MCP23017, ngoại vi kiosk)
// và bộ kiểm tra xung đột chân GPIO dùng chung cho giao diện Kiosk Studio & bộ sinh code.

export const BOARDS = {
  esp32s3_aizawa: {
    id: 'esp32s3_aizawa',
    label: 'ESP32-S3 Bo màn hình Aizawa (N16R8)',
    chip: 'esp32s3',
    platform: 'espressif32',
    pioBoard: 'esp32-s3-devkitc-1',
    flashOffset: '0x10000',
    defaultDisplay: 'st7789_240x320',
    defaultTouch: 'xpt2046',
    useMcp23017: true,
    note: 'Khớp sơ đồ PINMAP.md của bo display_input_board (ST7789V SPI + MCP23017 0x20/0x21 + I2S MAX98357A + microSD). Tránh GPIO35/36/37 (Octal PSRAM).',
    reservedPins: [0, 19, 20, 35, 36, 37, 45, 46],
    pins: {
      tft_sck: 12, tft_mosi: 11, tft_miso: 3, tft_cs: 10, tft_dc: 9, tft_rst: 14, tft_bl: 13,
      i2c_sda: 1, i2c_scl: 2,
      touch_cs: 18, touch_irq: -1, touch_rst: -1, touch_sck: 12, touch_mosi: 11, touch_miso: 3,
      mcp_int: 41,
      btn_up: -1, btn_down: -1, btn_ok: -1, btn_back: -1, btn_a: -1, btn_b: -1, btn_help: -1,
      printer_tx: 43, printer_rx: 44, paper_sensor: -1,
      scanner_tx: -1, scanner_rx: -1,
      buzzer: -1, status_led: 47,
      sd_cs: 15, amp_bclk: 16, amp_lrc: 17, amp_dout: 8, amp_sd: 4,
    },
    mcp: {
      addr: '0x20',
      up: 'GPA0', down: 'GPA1', left: 'GPA2', right: 'GPA3',
      ok: 'GPA4', a: 'GPA5', b: 'GPA6', back: 'GPA7', help: 'GPB0',
    },
  },
  esp32s3_devkit: {
    id: 'esp32s3_devkit',
    label: 'ESP32-S3 DevKitC-1 / SuperMini',
    chip: 'esp32s3',
    platform: 'espressif32',
    pioBoard: 'esp32-s3-devkitc-1',
    flashOffset: '0x10000',
    defaultDisplay: 'st7789_240x320',
    defaultTouch: 'xpt2046',
    useMcp23017: false,
    note: 'Chân SPI/I2C an toàn trên ESP32-S3 thông dụng. Nút vật lý kéo xuống GND (INPUT_PULLUP).',
    reservedPins: [0, 19, 20, 35, 36, 37, 45, 46],
    pins: {
      tft_sck: 12, tft_mosi: 11, tft_miso: 13, tft_cs: 10, tft_dc: 9, tft_rst: 14, tft_bl: 21,
      i2c_sda: 1, i2c_scl: 2,
      touch_cs: 18, touch_irq: 17, touch_rst: -1, touch_sck: 12, touch_mosi: 11, touch_miso: 13,
      mcp_int: -1,
      btn_up: 4, btn_down: 5, btn_ok: 6, btn_back: 7, btn_a: 15, btn_b: 16, btn_help: 8,
      printer_tx: 43, printer_rx: 44, paper_sensor: 38,
      scanner_tx: 40, scanner_rx: 39,
      buzzer: 42, status_led: 48,
      sd_cs: -1, amp_bclk: -1, amp_lrc: -1, amp_dout: -1, amp_sd: -1,
    },
    mcp: {
      addr: '0x20',
      up: 'GPA0', down: 'GPA1', left: 'GPA2', right: 'GPA3',
      ok: 'GPA4', a: 'GPA5', b: 'GPA6', back: 'GPA7', help: 'GPB0',
    },
  },
  esp32_devkit: {
    id: 'esp32_devkit',
    label: 'ESP32 DevKit V1 / WROOM-32',
    chip: 'esp32',
    platform: 'espressif32',
    pioBoard: 'esp32dev',
    flashOffset: '0x10000',
    defaultDisplay: 'ili9341_240x320',
    defaultTouch: 'xpt2046',
    useMcp23017: false,
    note: 'Dùng VSPI chuẩn (SCK=18, MOSI=23, MISO=19). Lưu ý GPIO34/35/36/39 chỉ đọc (input-only, không có internal pull-up).',
    reservedPins: [6, 7, 8, 9, 10, 11],
    pins: {
      tft_sck: 18, tft_mosi: 23, tft_miso: 19, tft_cs: 5, tft_dc: 2, tft_rst: 4, tft_bl: 15,
      i2c_sda: 21, i2c_scl: 22,
      touch_cs: 14, touch_irq: 27, touch_rst: -1, touch_sck: 18, touch_mosi: 23, touch_miso: 19,
      mcp_int: -1,
      btn_up: 32, btn_down: 33, btn_ok: 25, btn_back: 26, btn_a: 13, btn_b: 12, btn_help: -1,
      printer_tx: 17, printer_rx: 16, paper_sensor: 34,
      scanner_tx: -1, scanner_rx: -1,
      buzzer: -1, status_led: 2,
      sd_cs: -1, amp_bclk: -1, amp_lrc: -1, amp_dout: -1, amp_sd: -1,
    },
    mcp: {
      addr: '0x20',
      up: 'GPA0', down: 'GPA1', left: 'GPA2', right: 'GPA3',
      ok: 'GPA4', a: 'GPA5', b: 'GPA6', back: 'GPA7', help: 'GPB0',
    },
  },
  esp32_cyd: {
    id: 'esp32_cyd',
    label: 'ESP32-2432S028R (CYD 2.8" liền cảm ứng)',
    chip: 'esp32',
    platform: 'espressif32',
    pioBoard: 'esp32dev',
    flashOffset: '0x10000',
    defaultDisplay: 'ili9341_240x320',
    defaultTouch: 'xpt2046',
    useMcp23017: false,
    note: 'Sơ đồ chân cố định trên mạch CYD: LCD HSPI (14/13/12/15/2), đèn nền GPIO21, cảm ứng XPT2046 riêng bus (25/32/39/33/36).',
    reservedPins: [6, 7, 8, 9, 10, 11],
    pins: {
      tft_sck: 14, tft_mosi: 13, tft_miso: 12, tft_cs: 15, tft_dc: 2, tft_rst: -1, tft_bl: 21,
      i2c_sda: 27, i2c_scl: 22,
      touch_cs: 33, touch_irq: 36, touch_rst: -1, touch_sck: 25, touch_mosi: 32, touch_miso: 39,
      mcp_int: -1,
      btn_up: -1, btn_down: -1, btn_ok: 0, btn_back: -1, btn_a: -1, btn_b: -1, btn_help: -1,
      printer_tx: 1, printer_rx: 3, paper_sensor: -1,
      scanner_tx: -1, scanner_rx: -1,
      buzzer: 26, status_led: 4,
      sd_cs: 5, amp_bclk: -1, amp_lrc: -1, amp_dout: -1, amp_sd: -1,
    },
    mcp: {
      addr: '0x20',
      up: 'GPA0', down: 'GPA1', left: 'GPA2', right: 'GPA3',
      ok: 'GPA4', a: 'GPA5', b: 'GPA6', back: 'GPA7', help: 'GPB0',
    },
  },
  esp32c3_supermini: {
    id: 'esp32c3_supermini',
    label: 'ESP32-C3 SuperMini / DevKit',
    chip: 'esp32c3',
    platform: 'espressif32',
    pioBoard: 'esp32-c3-devkitm-1',
    flashOffset: '0x10000',
    defaultDisplay: 'ssd1306_128x64',
    defaultTouch: 'none',
    useMcp23017: false,
    note: 'Ít chân GPIO: phù hợp kiosk nhỏ gọn OLED I2C hoặc màn hình nhỏ ST7735 + nút vật lý.',
    reservedPins: [11, 12, 13, 14, 15, 16, 17, 18, 19],
    pins: {
      tft_sck: 4, tft_mosi: 6, tft_miso: 5, tft_cs: 7, tft_dc: 3, tft_rst: 10, tft_bl: -1,
      i2c_sda: 8, i2c_scl: 9,
      touch_cs: -1, touch_irq: -1, touch_rst: -1, touch_sck: 4, touch_mosi: 6, touch_miso: 5,
      mcp_int: -1,
      btn_up: 0, btn_down: 1, btn_ok: 2, btn_back: 3, btn_a: -1, btn_b: -1, btn_help: -1,
      printer_tx: 21, printer_rx: 20, paper_sensor: -1,
      scanner_tx: -1, scanner_rx: -1,
      buzzer: -1, status_led: 8,
      sd_cs: -1, amp_bclk: -1, amp_lrc: -1, amp_dout: -1, amp_sd: -1,
    },
    mcp: {
      addr: '0x20',
      up: 'GPA0', down: 'GPA1', left: 'GPA2', right: 'GPA3',
      ok: 'GPA4', a: 'GPA5', b: 'GPA6', back: 'GPA7', help: 'GPB0',
    },
  },
  esp8266_nodemcu: {
    id: 'esp8266_nodemcu',
    label: 'ESP8266 NodeMCU / Wemos D1 Mini',
    chip: 'esp8266',
    platform: 'espressif8266',
    pioBoard: 'nodemcuv2',
    flashOffset: '0x0',
    defaultDisplay: 'ssd1306_128x64',
    defaultTouch: 'none',
    useMcp23017: false,
    note: 'Hỗ trợ màn hình I2C (OLED/LCD) hoặc SPI nhỏ + nút vật lý. GPIO số thật: D1=5, D2=4, D3=0, D4=2, D5=14, D6=12, D7=13, D8=15.',
    reservedPins: [6, 7, 8, 9, 10, 11],
    pins: {
      tft_sck: 14, tft_mosi: 13, tft_miso: 12, tft_cs: 15, tft_dc: 0, tft_rst: 2, tft_bl: -1,
      i2c_sda: 4, i2c_scl: 5,
      touch_cs: -1, touch_irq: -1, touch_rst: -1, touch_sck: 14, touch_mosi: 13, touch_miso: 12,
      mcp_int: -1,
      btn_up: 14, btn_down: 12, btn_ok: 13, btn_back: 0, btn_a: -1, btn_b: -1, btn_help: -1,
      printer_tx: 1, printer_rx: 3, paper_sensor: -1,
      scanner_tx: -1, scanner_rx: -1,
      buzzer: -1, status_led: 2,
      sd_cs: -1, amp_bclk: -1, amp_lrc: -1, amp_dout: -1, amp_sd: -1,
    },
    mcp: {
      addr: '0x20',
      up: 'GPA0', down: 'GPA1', left: 'GPA2', right: 'GPA3',
      ok: 'GPA4', a: 'GPA5', b: 'GPA6', back: 'GPA7', help: 'GPB0',
    },
  },
  custom: {
    id: 'custom',
    label: 'Tùy chỉnh hoàn toàn (tự điền chân)',
    chip: 'esp32',
    platform: 'espressif32',
    pioBoard: 'esp32dev',
    flashOffset: '0x10000',
    defaultDisplay: 'st7789_240x320',
    defaultTouch: 'none',
    useMcp23017: false,
    note: 'Tự đặt mọi chân GPIO theo mạch của bạn. Nhập -1 để tắt chân không sử dụng.',
    reservedPins: [],
    pins: {
      tft_sck: -1, tft_mosi: -1, tft_miso: -1, tft_cs: -1, tft_dc: -1, tft_rst: -1, tft_bl: -1,
      i2c_sda: -1, i2c_scl: -1,
      touch_cs: -1, touch_irq: -1, touch_rst: -1, touch_sck: -1, touch_mosi: -1, touch_miso: -1,
      mcp_int: -1,
      btn_up: -1, btn_down: -1, btn_ok: -1, btn_back: -1, btn_a: -1, btn_b: -1, btn_help: -1,
      printer_tx: -1, printer_rx: -1, paper_sensor: -1,
      scanner_tx: -1, scanner_rx: -1,
      buzzer: -1, status_led: -1,
      sd_cs: -1, amp_bclk: -1, amp_lrc: -1, amp_dout: -1, amp_sd: -1,
    },
    mcp: {
      addr: '0x20',
      up: 'GPA0', down: 'GPA1', left: 'GPA2', right: 'GPA3',
      ok: 'GPA4', a: 'GPA5', b: 'GPA6', back: 'GPA7', help: 'GPB0',
    },
  },
};

export const DISPLAYS = {
  st7789_240x320: { id: 'st7789_240x320', label: 'ST7789 240×320 (SPI)', driver: 'ST7789', bus: 'spi', width: 240, height: 320, lib: 'adafruit/Adafruit ST7735 and ST7789 Library' },
  st7789_240x240: { id: 'st7789_240x240', label: 'ST7789 240×240 (SPI)', driver: 'ST7789', bus: 'spi', width: 240, height: 240, lib: 'adafruit/Adafruit ST7735 and ST7789 Library' },
  st7789_170x320: { id: 'st7789_170x320', label: 'ST7789 170×320 (SPI)', driver: 'ST7789', bus: 'spi', width: 170, height: 320, lib: 'adafruit/Adafruit ST7735 and ST7789 Library' },
  ili9341_240x320: { id: 'ili9341_240x320', label: 'ILI9341 240×320 (SPI)', driver: 'ILI9341', bus: 'spi', width: 240, height: 320, lib: 'adafruit/Adafruit ILI9341' },
  ili9488_320x480: { id: 'ili9488_320x480', label: 'ILI9488 320×480 (SPI)', driver: 'ILI9488', bus: 'spi', width: 320, height: 480, lib: 'bodmer/TFT_eSPI' },
  st7735_128x160: { id: 'st7735_128x160', label: 'ST7735 128×160 (SPI)', driver: 'ST7735', bus: 'spi', width: 128, height: 160, lib: 'adafruit/Adafruit ST7735 and ST7789 Library' },
  ssd1306_128x64: { id: 'ssd1306_128x64', label: 'OLED SSD1306 128×64 (I2C)', driver: 'SSD1306', bus: 'i2c', width: 128, height: 64, defaultAddr: '0x3C', lib: 'adafruit/Adafruit SSD1306' },
  sh1106_128x64: { id: 'sh1106_128x64', label: 'OLED SH1106 128×64 (I2C)', driver: 'SH1106', bus: 'i2c', width: 128, height: 64, defaultAddr: '0x3C', lib: 'olikraus/U8g2' },
  lcd_2004_i2c: { id: 'lcd_2004_i2c', label: 'LCD 20×4 / 16×2 (I2C PCF8574)', driver: 'LCD_I2C', bus: 'i2c', width: 20, height: 4, defaultAddr: '0x27', lib: 'marcoschwartz/LiquidCrystal_I2C' },
  none: { id: 'none', label: 'Không màn hình (chỉ nút + LED/máy in)', driver: 'NONE', bus: 'none', width: 0, height: 0, lib: '' },
};

export const TOUCHES = {
  none: { id: 'none', label: 'Không dùng cảm ứng', bus: 'none', defaultAddr: '', lib: '' },
  xpt2046: { id: 'xpt2046', label: 'XPT2046 (điện trở, SPI)', bus: 'spi', defaultAddr: '', lib: 'paulstoffregen/XPT2046_Touchscreen' },
  ft6236: { id: 'ft6236', label: 'FT6236 / FT6336 (điện dung, I2C)', bus: 'i2c', defaultAddr: '0x38', lib: 'adafruit/Adafruit FT6206 Library' },
  gt911: { id: 'gt911', label: 'GT911 (điện dung, I2C)', bus: 'i2c', defaultAddr: '0x5D', lib: 'tamctec/TAMC_GT911' },
  cst816s: { id: 'cst816s', label: 'CST816S (điện dung, I2C)', bus: 'i2c', defaultAddr: '0x15', lib: 'fbiego/CST816S' },
};

export const MCP_PIN_OPTIONS = [
  ['', '(Không dùng)'],
  'GPA0', 'GPA1', 'GPA2', 'GPA3', 'GPA4', 'GPA5', 'GPA6', 'GPA7',
  'GPB0', 'GPB1', 'GPB2', 'GPB3', 'GPB4', 'GPB5', 'GPB6', 'GPB7',
].map((x) => (Array.isArray(x) ? x : [x, x]));

export const PIN_LABELS = {
  tft_sck: 'TFT SCK / CLK',
  tft_mosi: 'TFT MOSI / DIN',
  tft_miso: 'TFT MISO / DO',
  tft_cs: 'TFT CS',
  tft_dc: 'TFT DC / RS',
  tft_rst: 'TFT RST',
  tft_bl: 'TFT BL (Đèn nền)',
  i2c_sda: 'I2C SDA',
  i2c_scl: 'I2C SCL',
  touch_cs: 'Touch CS (T_CS)',
  touch_irq: 'Touch IRQ / INT',
  touch_rst: 'Touch RST',
  touch_sck: 'Touch SCK (T_CLK)',
  touch_mosi: 'Touch MOSI (T_DIN)',
  touch_miso: 'Touch MISO (T_DO)',
  mcp_int: 'MCP23017 INTA',
  btn_up: 'Nút LÊN',
  btn_down: 'Nút XUỐNG',
  btn_ok: 'Nút OK / LẤY SỐ',
  btn_back: 'Nút QUAY LẠI',
  btn_a: 'Nút PHỤ A',
  btn_b: 'Nút PHỤ B',
  btn_help: 'Nút GỌI HỖ TRỢ',
  printer_tx: 'Máy in TX (UART)',
  printer_rx: 'Máy in RX (UART)',
  paper_sensor: 'Cảm biến hết giấy',
  scanner_tx: 'Máy quét QR TX',
  scanner_rx: 'Máy quét QR RX',
  buzzer: 'Còi Buzzer',
  status_led: 'LED trạng thái',
  sd_cs: 'Thẻ nhớ SD CS',
  amp_bclk: 'I2S BCLK (Loa)',
  amp_lrc: 'I2S LRC/WS (Loa)',
  amp_dout: 'I2S DOUT (Loa)',
  amp_sd: 'MAX98357 SD_MODE',
};

const SHARED_BUS_GROUPS = [
  new Set(['tft_sck', 'touch_sck']),
  new Set(['tft_mosi', 'touch_mosi']),
  new Set(['tft_miso', 'touch_miso']),
  new Set(['i2c_sda']),
  new Set(['i2c_scl']),
];

export function makeDefaultConfig({
  boardId = 'esp32s3_aizawa',
  displayId,
  touchId,
  serverUrl = '',
  clinicCode = '',
} = {}) {
  const b = BOARDS[boardId] || BOARDS.esp32s3_aizawa;
  const dispId = displayId || b.defaultDisplay;
  const tchId = touchId || b.defaultTouch;
  const d = DISPLAYS[dispId] || DISPLAYS.st7789_240x320;
  const t = TOUCHES[tchId] || TOUCHES.none;
  return {
    profile_name: `Kiosk ${b.label.split(' ')[0]}`,
    board_id: b.id,
    display_id: d.id,
    touch_swap_xy: false,
    touch_invert_x: false,
    touch_invert_y: b.id === 'esp32s3_aizawa',
    touch_z_min: 280,
    display_addr: d.defaultAddr || '',
    display_rotation: 1,
    display_invert: d.driver === 'ST7789',
    touch_id: t.id,
    touch_addr: t.defaultAddr || '',
    touch_rotation: 1,
    touch_swap_xy: false,
    touch_invert_x: false,
    touch_invert_y: b.id === 'esp32s3_aizawa',
    touch_z_min: 280,
    device_name: 'KIOSK-01',
    server_url: serverUrl || 'http://192.168.1.100:3000',
    clinic_code: clinicCode || '',
    wifi_ssid: 'TenWiFiPhongKham',
    wifi_pass: 'MatKhauWiFi',
    kiosk_key: '',
    ota_url: '',
    serial_baud: 115200,
    printer_baud: 9600,
    scanner_baud: 9600,
    idle_seconds: 60,
    poll_interval_sec: 15,
    btn_active_low: true,
    use_mcp23017: !!b.useMcp23017,
    enable_printer: false,
    enable_scanner: false,
    enable_audio: b.id === 'esp32s3_aizawa',
    pins: { ...b.pins },
    mcp: { ...b.mcp },
  };
}

export function applyBoardPreset(prev, boardId) {
  const b = BOARDS[boardId];
  if (!b) return prev;
  const d = DISPLAYS[b.defaultDisplay] || DISPLAYS.none;
  const t = TOUCHES[b.defaultTouch] || TOUCHES.none;
  return {
    ...prev,
    board_id: b.id,
    display_id: d.id,
    touch_swap_xy: false,
    touch_invert_x: false,
    touch_invert_y: b.id === 'esp32s3_aizawa',
    touch_z_min: 280,
    display_addr: d.defaultAddr || '',
    display_invert: d.driver === 'ST7789',
    touch_id: t.id,
    touch_addr: t.defaultAddr || '',
    use_mcp23017: !!b.useMcp23017,
    pins: { ...b.pins },
    mcp: { ...b.mcp },
  };
}

export function detectPinConflicts(cfg) {
  const board = BOARDS[cfg.board_id] || BOARDS.custom;
  const disp = DISPLAYS[cfg.display_id] || DISPLAYS.none;
  const touch = TOUCHES[cfg.touch_id] || TOUCHES.none;
  const active = [];
  const push = (key) => {
    const val = Number(cfg.pins?.[key]);
    if (Number.isInteger(val) && val >= 0) active.push({ key, pin: val, label: PIN_LABELS[key] || key });
  };

  if (disp.bus === 'spi') ['tft_sck', 'tft_mosi', 'tft_miso', 'tft_cs', 'tft_dc', 'tft_rst', 'tft_bl'].forEach(push);
  if (disp.bus === 'i2c' || touch.bus === 'i2c' || cfg.use_mcp23017) ['i2c_sda', 'i2c_scl'].forEach(push);
  if (touch.bus === 'spi') ['touch_sck', 'touch_mosi', 'touch_miso', 'touch_cs', 'touch_irq', 'touch_rst'].forEach(push);
  if (touch.bus === 'i2c') ['touch_irq', 'touch_rst'].forEach(push);
  if (cfg.use_mcp23017) push('mcp_int');
  ['btn_up', 'btn_down', 'btn_ok', 'btn_back', 'btn_a', 'btn_b', 'btn_help', 'paper_sensor', 'buzzer', 'status_led', 'sd_cs'].forEach(push);
  if (cfg.enable_printer) ['printer_tx', 'printer_rx'].forEach(push);
  if (cfg.enable_scanner) ['scanner_tx', 'scanner_rx'].forEach(push);
  if (cfg.enable_audio) ['amp_bclk', 'amp_lrc', 'amp_dout', 'amp_sd'].forEach(push);

  const byPin = new Map();
  for (const a of active) {
    if (!byPin.has(a.pin)) byPin.set(a.pin, []);
    byPin.get(a.pin).push(a);
  }

  const issues = [];
  for (const [pin, items] of byPin.entries()) {
    if (items.length > 1) {
      const keys = items.map((x) => x.key);
      const isAllowedShared = SHARED_BUS_GROUPS.some((grp) => keys.every((k) => grp.has(k)));
      if (!isAllowedShared) {
        issues.push({
          severity: 'error',
          pin,
          items: keys,
          message: `Trùng chân GPIO${pin}: ${items.map((x) => x.label).join(' & ')}`,
        });
      }
    }
    if (board.reservedPins?.includes(pin)) {
      issues.push({
        severity: 'warn',
        pin,
        items: items.map((x) => x.key),
        message: `GPIO${pin} (${items.map((x) => x.label).join(', ')}) là chân đặc biệt/PSRAM/USB/Boot trên ${board.label}`,
      });
    }
  }
  return issues;
}

// Danh sách lệnh CLI để đẩy cấu hình trực tiếp xuống thiết bị qua USB Serial (lưu vào NVS Preferences).
export function buildSerialProvisionCommands(cfg) {
  const cmds = [];
  if (cfg.server_url) cmds.push(`SET SERVER ${String(cfg.server_url).trim().replace(/\/+$/, '')}`);
  if (cfg.clinic_code) cmds.push(`SET CLINIC ${String(cfg.clinic_code).trim().toUpperCase()}`);
  else cmds.push('SET CLINIC -');
  if (cfg.wifi_ssid) cmds.push(`SET WIFI ${String(cfg.wifi_ssid).trim()} ${String(cfg.wifi_pass ?? '')}`);
  if (cfg.kiosk_key) cmds.push(`SET KEY ${String(cfg.kiosk_key).trim()}`);
  if (cfg.ota_url) cmds.push(`SET OTA ${String(cfg.ota_url).trim()}`);
  cmds.push(`SET NAME ${String(cfg.device_name || 'KIOSK-01').trim()}`);
  cmds.push('SAVE');
  return cmds;
}
