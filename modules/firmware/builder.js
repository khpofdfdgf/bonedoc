// Bộ phát hiện toolchain (PlatformIO / arduino-cli) và biên dịch firmware Kiosk tại chỗ.
// Không dùng thư viện ngoài; chỉ sử dụng node:child_process (spawn với shell: false), fs, path, os.
// platformio.ini luôn được tạo trên máy chủ từ danh sách board và thư viện an toàn (không nhận extra_scripts từ client).
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn, execFileSync } = require('node:child_process');

const shortHash = (s) => crypto.createHash('sha256').update(String(s ?? ''), 'utf8').digest('hex').slice(0, 8);

const HEADER_LIB_MAP = [
  [/#include\s*<U8g2_for_Adafruit_GFX\.h>/, 'olikraus/U8g2_for_Adafruit_GFX'],
  [/#include\s*<Adafruit_MCP23X17\.h>/, 'adafruit/Adafruit MCP23017 Arduino Library'],
  [/#include\s*<XPT2046_Touchscreen\.h>/, 'paulstoffregen/XPT2046_Touchscreen'],
  [/#include\s*<Adafruit_ST7789\.h>/, 'adafruit/Adafruit ST7735 and ST7789 Library'],
  [/#include\s*<Adafruit_ST7735\.h>/, 'adafruit/Adafruit ST7735 and ST7789 Library'],
  [/#include\s*<Adafruit_ILI9341\.h>/, 'adafruit/Adafruit ILI9341'],
  [/#include\s*<Adafruit_SSD1306\.h>/, 'adafruit/Adafruit SSD1306'],
  [/#include\s*<Adafruit_GFX\.h>/, 'adafruit/Adafruit GFX Library'],
  [/#include\s*<U8g2lib\.h>/, 'olikraus/U8g2'],
  [/#include\s*<LiquidCrystal_I2C\.h>/, 'marcoschwartz/LiquidCrystal_I2C'],
  [/#include\s*<Adafruit_FT6206\.h>/, 'adafruit/Adafruit FT6206 Library'],
  [/#include\s*<TAMC_GT911\.h>/, 'tamctec/TAMC_GT911'],
  [/#include\s*<CST816S\.h>/, 'fbiego/CST816S'],
  [/#include\s*<ArduinoJson\.h>/, 'bblanchon/ArduinoJson@^7'],
];

function validateCustomPlatformioIni(raw) {
  const text = String(raw ?? '').trim();
  if (!text) return { ok: false, error: 'platformio.ini rỗng' };
  if (text.length > 32000 || text.includes('\0')) return { ok: false, error: 'platformio.ini không hợp lệ hoặc quá lớn' };
  if (/^\s*(extra_scripts|custom_.*|upload_command)\s*=/im.test(text)) {
    return { ok: false, error: 'platformio.ini không được phép chứa extra_scripts, custom_* hoặc upload_command' };
  }
  if (/(\.\.[/\\]|file:\/\/|symlink:\/\/)/i.test(text)) {
    return { ok: false, error: 'platformio.ini không được phép tham chiếu đường dẫn ngoài thư mục build' };
  }
  const m = /^\s*\[env:([A-Za-z0-9_-]{1,60})\]/m.exec(text);
  if (!m) return { ok: false, error: 'platformio.ini phải có mục [env:<tên>] hợp lệ' };
  const envName = m[1];
  const platM = /^\s*platform\s*=\s*([A-Za-z0-9_.-]+)/m.exec(text);
  const platform = platM ? platM[1].toLowerCase() : 'espressif32';
  const boardM = /^\s*board\s*=\s*([A-Za-z0-9_.-]+)/m.exec(text);
  const board = boardM ? boardM[1].toLowerCase() : '';
  let chip = 'esp32';
  let offset = '0x10000';
  if (platform.includes('8266')) { chip = 'esp8266'; offset = '0x0'; }
  else if (board.includes('s3') || envName.includes('s3')) chip = 'esp32s3';
  else if (board.includes('c3') || envName.includes('c3')) chip = 'esp32c3';
  else if (board.includes('s2') || envName.includes('s2')) chip = 'esp32s2';
  else if (board.includes('c6') || envName.includes('c6')) chip = 'esp32c6';
  else if (board.includes('h2') || envName.includes('h2')) chip = 'esp32h2';
  return { ok: true, ini: text + '\n', envName, platform, chip, offset, custom: true };
}

const BUILD_SPECS = {
  esp32s3_aizawa: {
    platform: 'espressif32', board: 'esp32-s3-devkitc-1', chip: 'esp32s3', offset: '0x10000',
    flags: ['-DARDUINO_USB_CDC_ON_BOOT=0'],
  },
  esp32s3_devkit: {
    platform: 'espressif32', board: 'esp32-s3-devkitc-1', chip: 'esp32s3', offset: '0x10000',
    flags: [],
  },
  esp32_devkit: {
    platform: 'espressif32', board: 'esp32dev', chip: 'esp32', offset: '0x10000',
    flags: [],
  },
  esp32_cyd: {
    platform: 'espressif32', board: 'esp32dev', chip: 'esp32', offset: '0x10000',
    flags: [],
  },
  esp32c3_supermini: {
    platform: 'espressif32', board: 'esp32-c3-devkitm-1', chip: 'esp32c3', offset: '0x10000',
    flags: [],
  },
  esp8266_nodemcu: {
    platform: 'espressif8266', board: 'nodemcuv2', chip: 'esp8266', offset: '0x0',
    flags: [],
  },
  custom: {
    platform: 'espressif32', board: 'esp32dev', chip: 'esp32', offset: '0x10000',
    flags: [],
  },
};

const DISPLAY_LIBS = {
  st7789_240x320: ['adafruit/Adafruit ST7735 and ST7789 Library', 'adafruit/Adafruit GFX Library'],
  st7789_240x240: ['adafruit/Adafruit ST7735 and ST7789 Library', 'adafruit/Adafruit GFX Library'],
  st7789_170x320: ['adafruit/Adafruit ST7735 and ST7789 Library', 'adafruit/Adafruit GFX Library'],
  ili9341_240x320: ['adafruit/Adafruit ILI9341', 'adafruit/Adafruit GFX Library'],
  ili9488_320x480: ['bodmer/TFT_eSPI'],
  st7735_128x160: ['adafruit/Adafruit ST7735 and ST7789 Library', 'adafruit/Adafruit GFX Library'],
  ssd1306_128x64: ['adafruit/Adafruit SSD1306', 'adafruit/Adafruit GFX Library'],
  sh1106_128x64: ['olikraus/U8g2'],
  lcd_2004_i2c: ['marcoschwartz/LiquidCrystal_I2C'],
  none: [],
};

const TOUCH_LIBS = {
  none: [],
  xpt2046: ['paulstoffregen/XPT2046_Touchscreen'],
  ft6236: ['adafruit/Adafruit FT6206 Library'],
  gt911: ['tamctec/TAMC_GT911'],
  cst816s: ['fbiego/CST816S'],
};

const MAX_LOG_LINES = 400;
const BUILD_TIMEOUT_MS = 10 * 60e3;

function fileExists(p) {
  try { return p && fs.statSync(p).isFile(); } catch { return false; }
}

const BOOTLOADER_OFFSETS = {
  esp32: 0x1000,
  esp32s2: 0x1000,
  esp32s3: 0x0,
  esp32c2: 0x0,
  esp32c3: 0x0,
  esp32c6: 0x0,
  esp32h2: 0x0,
};

function findBootApp0Path() {
  const roots = [
    process.env.PLATFORMIO_CORE_DIR,
    path.join(os.homedir(), '.platformio'),
  ].filter(Boolean);
  for (const r of roots) {
    const p = path.join(r, 'packages', 'framework-arduinoespressif32', 'tools', 'partitions', 'boot_app0.bin');
    if (fileExists(p)) return p;
  }
  return null;
}

function mergeEspImages(segments) {
  const valid = segments
    .filter((s) => s && Buffer.isBuffer(s.buf) && s.buf.length > 0 && Number.isInteger(s.offset) && s.offset >= 0)
    .sort((a, b) => a.offset - b.offset);
  if (!valid.length) return null;
  let end = 0;
  for (const s of valid) {
    if (s.offset < end) {
      throw new Error(`Phân vùng ${s.name} (0x${s.offset.toString(16)}) bị chồng lấn với phân vùng trước`);
    }
    end = s.offset + s.buf.length;
  }
  const out = Buffer.alloc(end, 0xff);
  for (const s of valid) s.buf.copy(out, s.offset);
  return out;
}

function buildMergedEspImage(pioOutDir, chip, appBuf) {
  if (chip === 'esp8266') return null;
  const bootOffset = BOOTLOADER_OFFSETS[chip];
  if (bootOffset === undefined) return null;

  const segments = [];
  const bootPath = path.join(pioOutDir, 'bootloader.bin');
  const partPath = path.join(pioOutDir, 'partitions.bin');
  const bootApp0Path = findBootApp0Path();

  if (fileExists(bootPath)) segments.push({ name: 'bootloader.bin', offset: bootOffset, buf: fs.readFileSync(bootPath) });
  if (fileExists(partPath)) segments.push({ name: 'partitions.bin', offset: 0x8000, buf: fs.readFileSync(partPath) });
  if (bootApp0Path) segments.push({ name: 'boot_app0.bin', offset: 0xe000, buf: fs.readFileSync(bootApp0Path) });
  segments.push({ name: 'firmware.bin', offset: 0x10000, buf: appBuf });

  // Chỉ gộp khi có ít nhất bootloader.bin và partitions.bin
  if (!segments.some((s) => s.name === 'bootloader.bin') || !segments.some((s) => s.name === 'partitions.bin')) {
    return null;
  }

  return {
    buf: mergeEspImages(segments),
    offset: '0x0',
    parts: segments.map((s) => ({ name: s.name, offset: '0x' + s.offset.toString(16), size_bytes: s.buf.length })),
  };
}

function findInPath(cmd) {
  try {
    const tool = process.platform === 'win32' ? 'where.exe' : 'which';
    const out = execFileSync(tool, [cmd], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true });
    const first = out.split(/\r?\n/).map((s) => s.trim()).find(Boolean);
    return first && fileExists(first) ? first : null;
  } catch {
    return null;
  }
}

function listInstalledPioPlatforms() {
  const dirs = [
    process.env.PLATFORMIO_CORE_DIR ? path.join(process.env.PLATFORMIO_CORE_DIR, 'platforms') : null,
    path.join(os.homedir(), '.platformio', 'platforms'),
  ].filter(Boolean);
  for (const d of dirs) {
    try {
      return fs.readdirSync(d, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name);
    } catch { /* thử thư mục tiếp */ }
  }
  return [];
}

function detectToolchain() {
  const home = os.homedir();
  const pioCandidates = [
    process.env.PIO_PATH,
    findInPath('pio'),
    findInPath('platformio'),
    path.join(home, '.platformio', 'penv', 'Scripts', 'pio.exe'),
    path.join(home, '.platformio', 'penv', 'bin', 'pio'),
    '/root/.platformio/penv/bin/pio',
  ].filter(Boolean);

  for (const p of pioCandidates) {
    if (fileExists(p)) {
      let version = '';
      try {
        version = execFileSync(p, ['--version'], { encoding: 'utf8', timeout: 5000, stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true }).trim();
      } catch { /* không bắt buộc */ }
      return {
        found: true,
        kind: 'pio',
        path: p,
        version: version || 'PlatformIO',
        platforms: listInstalledPioPlatforms(),
      };
    }
  }
  return { found: false, kind: null, path: null, version: '', platforms: [] };
}

function buildSafePlatformioIni({ boardId, displayId, touchId, useMcp23017, serialBaud, chip, mainCpp = '' }) {
  let spec = BUILD_SPECS[boardId] || BUILD_SPECS.custom;
  if (boardId === 'custom' && chip === 'esp8266') {
    spec = BUILD_SPECS.esp8266_nodemcu;
  }
  const deps = new Set(['bblanchon/ArduinoJson@^7']);
  for (const lib of DISPLAY_LIBS[displayId] || []) deps.add(lib);
  for (const lib of TOUCH_LIBS[touchId] || []) deps.add(lib);
  if (useMcp23017) deps.add('adafruit/Adafruit MCP23017 Arduino Library');
  // Tự động bổ sung thư viện nếu người dùng thêm #include trong code sửa tay
  for (const [re, lib] of HEADER_LIB_MAP) {
    if (re.test(String(mainCpp || ''))) deps.add(lib);
  }

  const baud = [9600, 57600, 115200, 230400, 460800, 921600].includes(Number(serialBaud)) ? Number(serialBaud) : 115200;
  const lines = [
    '; Tự động sinh bởi máy chủ BoneDoc Kiosk Build',
    `[env:${spec.board}]`,
    `platform = ${spec.platform}`,
    `board = ${spec.board}`,
    'framework = arduino',
    `monitor_speed = ${baud}`,
    `upload_speed = ${spec.chip === 'esp8266' ? 115200 : 460800}`,
  ];
  if (spec.flags.length) {
    lines.push('build_flags =');
    for (const f of spec.flags) lines.push(`  ${f}`);
  }
  lines.push('lib_deps =');
  for (const lib of deps) lines.push(`  ${lib}`);
  lines.push('');

  return { ini: lines.join('\n'), envName: spec.board, chip: spec.chip, offset: spec.offset, platform: spec.platform };
}

function pushLogLines(job, chunk) {
  const text = String(chunk || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  for (const line of text.split('\n')) {
    if (!line.length) continue;
    job.logs.push(line.slice(0, 500));
  }
  if (job.logs.length > MAX_LOG_LINES) {
    job.logs.splice(0, job.logs.length - MAX_LOG_LINES);
  }
}

function createBuildManager() {
  let active = null; // { job, proc }
  let lastJob = null;

  const publicJob = (j) => (j ? {
    id: j.id,
    status: j.status,
    name: j.name,
    version: j.version,
    board_id: j.board_id,
    chip: j.chip,
    offset: j.offset,
    env_name: j.env_name,
    started_at: j.started_at,
    finished_at: j.finished_at,
    duration_ms: j.finished_at ? Date.parse(j.finished_at) - Date.parse(j.started_at) : Date.now() - Date.parse(j.started_at),
    error: j.error || null,
    logs: j.logs,
    result: j.result || null,
  } : null);

  function startBuild({ id, buildRoot, pioPath, name, version, boardId, displayId, touchId, useMcp23017, serialBaud, chip, configH, mainCpp, platformioIni, onSuccess, onError }) {
    if (active) return { busy: true };

    let safe;
    if (platformioIni && String(platformioIni).trim()) {
      const checked = validateCustomPlatformioIni(platformioIni);
      if (!checked.ok) return { invalid: true, error: checked.error };
      safe = checked;
    } else {
      safe = buildSafePlatformioIni({ boardId, displayId, touchId, useMcp23017, serialBaud, chip, mainCpp });
    }
    // Tái sử dụng thư mục build theo envName để cache framework/thư viện, nhưng xóa object cũ nếu code thay đổi
    const projDir = path.join(buildRoot, safe.envName);
    const srcDir = path.join(projDir, 'src');
    fs.mkdirSync(srcDir, { recursive: true, mode: 0o700 });

    const iniPath = path.join(projDir, 'platformio.ini');
    const cfgPath = path.join(srcDir, 'config.h');
    const mainPath = path.join(srcDir, 'main.cpp');
    const writeIfChanged = (p, content) => {
      try {
        if (fs.existsSync(p) && fs.readFileSync(p, 'utf8') === content) return false;
      } catch { /* ghi lại */ }
      fs.writeFileSync(p, content, 'utf8');
      return true;
    };
    const iniChanged = writeIfChanged(iniPath, safe.ini);
    const cfgChanged = configH ? writeIfChanged(cfgPath, configH) : false;
    const mainChanged = writeIfChanged(mainPath, mainCpp);

    // Xóa main.cpp.o và firmware.bin cũ khi mã nguồn đổi để chắc chắn PlatformIO biên dịch lại đúng bản mới
    if (iniChanged || cfgChanged || mainChanged) {
      const pioOutDir = path.join(projDir, '.pio', 'build', safe.envName);
      for (const stale of [path.join(pioOutDir, 'src', 'main.cpp.o'), path.join(pioOutDir, 'firmware.bin'), path.join(pioOutDir, 'firmware.elf')]) {
        try { fs.rmSync(stale, { force: true }); } catch { /* ignore */ }
      }
    }

    const srcDigest = `main:${shortHash(mainCpp)} cfg:${shortHash(configH)} ini:${shortHash(safe.ini)}${safe.custom ? ' [platformio.ini sửa tay]' : ''}`;
    const job = {
      id,
      status: 'running',
      name,
      version,
      board_id: boardId,
      chip: safe.chip,
      offset: safe.offset,
      env_name: safe.envName,
      started_at: new Date().toISOString(),
      finished_at: null,
      error: null,
      logs: [
        `[BUILD] Bắt đầu biên dịch "${name} v${version}" (${safe.platform} / ${safe.envName})...`,
        `[BUILD] Mã kiểm tra nguồn: ${srcDigest}`,
      ],
      result: null,
      cancelled: false,
    };
    lastJob = job;

    const proc = spawn(pioPath, ['run', '-e', safe.envName], {
      cwd: projDir,
      shell: false,
      windowsHide: true,
      env: { ...process.env, PYTHONIOENCODING: 'utf-8', PLATFORMIO_SETTING_CHECK_PLATFORMIO_INTERVAL: '9999' },
    });
    active = { job, proc };

    const timer = setTimeout(() => {
      if (active?.job === job) {
        job.cancelled = true;
        pushLogLines(job, '[BUILD] Quá thời gian biên dịch (10 phút), đang dừng tiến trình...');
        try { proc.kill(); } catch { /* ignore */ }
      }
    }, BUILD_TIMEOUT_MS);
    timer.unref?.();

    proc.stdout.on('data', (d) => pushLogLines(job, d.toString('utf8')));
    proc.stderr.on('data', (d) => pushLogLines(job, d.toString('utf8')));

    proc.on('error', (err) => {
      clearTimeout(timer);
      active = null;
      job.status = 'error';
      job.finished_at = new Date().toISOString();
      job.error = `Không chạy được PlatformIO: ${err.message}`;
      pushLogLines(job, `[BUILD] LỖI: ${job.error}`);
      onError?.(job);
    });

    proc.on('close', (code) => {
      clearTimeout(timer);
      active = null;
      job.finished_at = new Date().toISOString();

      if (job.cancelled) {
        job.status = 'error';
        job.error = job.error || 'Đã hủy phiên biên dịch';
        pushLogLines(job, `[BUILD] ${job.error}.`);
        onError?.(job);
        return;
      }

      const pioOutDir = path.join(projDir, '.pio', 'build', safe.envName);
      const binPath = path.join(pioOutDir, 'firmware.bin');
      if (code !== 0 || !fileExists(binPath)) {
        job.status = 'error';
        job.error = code !== 0 ? `Biên dịch thất bại (mã thoát ${code})` : 'Không tìm thấy tệp firmware.bin sau khi biên dịch';
        pushLogLines(job, `[BUILD] LỖI: ${job.error}`);
        onError?.(job);
        return;
      }

      try {
        const binBuf = fs.readFileSync(binPath);
        const merged = buildMergedEspImage(pioOutDir, safe.chip, binBuf);
        if (merged) {
          pushLogLines(job, `[BUILD] Đã gộp bản Full Factory (offset 0x0, ${merged.buf.length.toLocaleString('vi-VN')} byte): ${merged.parts.map((p) => `${p.name}@${p.offset}`).join(' + ')}`);
        }
        const result = onSuccess?.(binBuf, {
          chip: safe.chip,
          offset: safe.offset,
          envName: safe.envName,
          merged,
          job,
        });
        job.result = result || null;
        job.status = 'ok';
        pushLogLines(job, merged
          ? `[BUILD] THÀNH CÔNG! Đã lưu bản Full Factory (0x0) để nạp USB & bản App (0x10000) cho OTA vào Thư viện.`
          : `[BUILD] THÀNH CÔNG! Tệp firmware.bin (${binBuf.length.toLocaleString('vi-VN')} byte) đã tự động lưu vào Thư viện.`);
      } catch (e) {
        job.status = 'error';
        job.error = e?.message || 'Không lưu được firmware sau khi biên dịch';
        pushLogLines(job, `[BUILD] LỖI lưu thư viện: ${job.error}`);
        onError?.(job);
      }
    });

    return { busy: false, job: publicJob(job) };
  }

  function cancel() {
    if (!active) return false;
    active.job.cancelled = true;
    active.job.error = 'Đã hủy bởi người dùng';
    try { active.proc.kill(); } catch { /* ignore */ }
    return true;
  }

  return {
    getJob: () => publicJob(active?.job || lastJob),
    isBusy: () => !!active,
    startBuild,
    cancel,
  };
}

module.exports = {
  BUILD_SPECS,
  BOOTLOADER_OFFSETS,
  detectToolchain,
  buildSafePlatformioIni,
  validateCustomPlatformioIni,
  mergeEspImages,
  buildMergedEspImage,
  createBuildManager,
};
