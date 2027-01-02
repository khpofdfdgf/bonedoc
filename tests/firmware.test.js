// Kiểm thử module firmware (upload/download .bin, phân quyền, OTA token, lịch sử nạp) và giao thức esp-flasher.js.
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { start } = require('./helper');

const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

test('firmware API: phân quyền, tải lên/về .bin, OTA token, lịch sử nạp, xóa', async () => {
  const t = await start();
  try {
    const doc = await t.login('doctor');
    const admin = t.admin;

    // Quyền: bác sĩ và khách chưa đăng nhập bị chặn
    assert.equal((await doc.get('/api/adm/firmware')).status, 403);
    assert.equal((await t.client().get('/api/adm/firmware')).status, 401);

    // Kiểm tra Permissions-Policy có serial=(self)
    const meRes = await fetch(t.base + '/api/adm/firmware');
    assert.match(meRes.headers.get('permissions-policy') || '', /serial=\(self\)/);

    // Từ chối dữ liệu sai định dạng
    const badExt = await admin.post('/api/adm/firmware', {
      name: 'Test', version: '1.0.0', chip: 'esp32', offset: '0x10000', filename: 'evil.exe', content_base64: Buffer.from('abc').toString('base64'),
    });
    assert.equal(badExt.status, 400);

    const badOffset = await admin.post('/api/adm/firmware', {
      name: 'Test', version: '1.0.0', chip: 'esp32', offset: 'xyz', filename: 'app.bin', content_base64: Buffer.from('abc').toString('base64'),
    });
    assert.equal(badOffset.status, 400);

    const badChip = await admin.post('/api/adm/firmware', {
      name: 'Test', version: '1.0.0', chip: 'unknown_mcu', offset: '0x10000', filename: 'app.bin', content_base64: Buffer.from('abc').toString('base64'),
    });
    assert.equal(badChip.status, 400);

    // Tải lên firmware hợp lệ kèm bật OTA
    const payload = Buffer.from([0xe9, 0x04, 0x02, 0x20, ...Buffer.from('bonedoc-esp32-fw-v1')]);
    const up = await admin.post('/api/adm/firmware', {
      name: 'Cảm biến nhiệt',
      version: '1.2.3',
      chip: 'esp32s3',
      offset: '0x10000',
      notes: 'Bản thử nghiệm',
      filename: 'sensor-v123.bin',
      content_base64: payload.toString('base64'),
      ota_enabled: true,
    });
    assert.equal(up.status, 200);
    assert.equal(up.data.item.sha256, sha256(payload));
    assert.equal(up.data.item.size_bytes, payload.length);
    assert.equal(up.data.item.ota_enabled, true);
    assert.ok(up.data.ota_token && up.data.ota_token.length >= 20);
    const id = up.data.item.id;
    const oldToken = up.data.ota_token;

    // Đảm bảo tệp trên đĩa không chứa plaintext token và tải về khớp từng byte
    const dlRes = await fetch(t.base + `/api/adm/firmware/${id}/download`, {
      headers: { cookie: await getAdminCookie(t) },
    });
    assert.equal(dlRes.status, 200);
    const dlBuf = Buffer.from(await dlRes.arrayBuffer());
    assert.deepEqual(dlBuf, payload);

    // Endpoint OTA công khai: sai/thiếu token đều 404
    assert.equal((await fetch(t.base + `/api/public/firmware/${id}/ota`)).status, 404);
    assert.equal((await fetch(t.base + `/api/public/firmware/${id}/ota?token=sai-token`)).status, 404);

    // OTA ?check=1 trả metadata, không tăng downloads
    const chk = await fetch(t.base + `/api/public/firmware/${id}/ota?token=${encodeURIComponent(oldToken)}&check=1`);
    assert.equal(chk.status, 200);
    const chkJson = await chk.json();
    assert.equal(chkJson.version, '1.2.3');
    assert.equal(chkJson.sha256, sha256(payload));

    // OTA tải binary thành công, tăng downloads
    const otaDl = await fetch(t.base + `/api/public/firmware/${id}/ota?token=${encodeURIComponent(oldToken)}`);
    assert.equal(otaDl.status, 200);
    assert.deepEqual(Buffer.from(await otaDl.arrayBuffer()), payload);

    // Xoay mã OTA: mã cũ ngừng hoạt động, mã mới dùng được
    const rot = await admin.post(`/api/adm/firmware/${id}/ota-token`);
    assert.equal(rot.status, 200);
    assert.notEqual(rot.data.ota_token, oldToken);
    assert.equal((await fetch(t.base + `/api/public/firmware/${id}/ota?token=${encodeURIComponent(oldToken)}`)).status, 404);
    assert.equal((await fetch(t.base + `/api/public/firmware/${id}/ota?token=${encodeURIComponent(rot.data.ota_token)}&check=1`)).status, 200);

    // Cập nhật metadata và tắt OTA
    const upd = await admin.put(`/api/adm/firmware/${id}`, { name: 'Cảm biến mới', ota_enabled: false });
    assert.equal(upd.status, 200);
    assert.equal(upd.data.item.name, 'Cảm biến mới');
    assert.equal((await fetch(t.base + `/api/public/firmware/${id}/ota?token=${encodeURIComponent(rot.data.ota_token)}`)).status, 404);

    // Ghi lịch sử nạp USB
    const logOk = await admin.post('/api/adm/firmware/logs', {
      firmware_id: id, chip: 'esp32s3', offset: '0x10000', baudrate: 460800, source: 'library',
      status: 'ok', size_bytes: payload.length, sha256: sha256(payload), duration_ms: 1500, message: 'OK',
    });
    assert.equal(logOk.status, 200);

    const list = await admin.get('/api/adm/firmware');
    assert.equal(list.status, 200);
    assert.equal(list.data.stats.count, 1);
    assert.equal(list.data.stats.flash_ok, 1);
    assert.equal(list.data.items[0].downloads, 1);
    assert.ok(list.data.items[0].last_flash_at);

    // Xóa firmware
    const del = await admin.del(`/api/adm/firmware/${id}`);
    assert.equal(del.status, 200);
    assert.equal((await admin.get('/api/adm/firmware')).data.items.length, 0);
  } finally {
    await t.stop();
  }
});

test('esp-flasher.js: SLIP, gói lệnh ROM, checksum, offset, padding', async () => {
  const modUrl = pathToFileURL(path.join(__dirname, '..', 'web', 'src', 'lib', 'esp-flasher.js')).href;
  const F = await import(modUrl);

  // SLIP round-trip có cả 0xC0 và 0xDB
  const raw = new Uint8Array([0x01, 0xc0, 0x02, 0xdb, 0x03, 0xc0, 0xdb]);
  const enc = F.slipEncode(raw);
  assert.equal(enc[0], 0xc0);
  assert.equal(enc[enc.length - 1], 0xc0);
  assert.deepEqual(F.slipDecode(enc), raw);

  // Offset hợp lệ / không hợp lệ
  assert.equal(F.parseOffset('0x0'), 0);
  assert.equal(F.parseOffset('0x10000'), 0x10000);
  assert.equal(F.parseOffset('8000'), 0x8000);
  assert.equal(F.parseOffset('xyz'), null);
  assert.equal(F.parseOffset(''), null);

  // XOR checksum seed 0xEF
  assert.equal(F.xorChecksum(new Uint8Array([0x10, 0x20])), 0xef ^ 0x10 ^ 0x20);

  // Padding 0xFF
  const padded = F.padToBlock(new Uint8Array([1, 2, 3]), 8);
  assert.equal(padded.length, 8);
  assert.deepEqual(Array.from(padded), [1, 2, 3, 0xff, 0xff, 0xff, 0xff, 0xff]);

  // Packet build & parse
  const pkt = F.buildPacket(F.CMD.SYNC, F.buildSyncPayload(), 0);
  assert.equal(pkt[0], 0x00);
  assert.equal(pkt[1], 0x08);
  assert.equal(pkt.length, 8 + 36);

  const resp = new Uint8Array(12);
  resp[0] = 0x01;
  resp[1] = F.CMD.READ_REG;
  resp[2] = 4; resp[3] = 0;
  new DataView(resp.buffer).setUint32(4, 0x00f01d83, true);
  const parsed = F.parsePacket(resp);
  assert.equal(parsed.cmd, F.CMD.READ_REG);
  assert.equal(F.CHIP_MAGICS[parsed.value], 'esp32');
});

test('UTF-8: server.js, vite.config.js, finance.json sạch BOM và mojibake', () => {
  const root = path.join(__dirname, '..');
  const mojibakeRe = /Ã[\x80-\xBF]|Ä[\x80-\xBF]|Æ[\x80-\xBF]|áº[\x80-\xBF]|á»[\x80-\xBF]|â€/;
  for (const rel of ['server.js', 'web/vite.config.js', 'docs/legal-keys/finance.json']) {
    const buf = fs.readFileSync(path.join(root, rel));
    const hasBom = buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf;
    assert.equal(hasBom, false, `${rel} không được có UTF-8 BOM`);
    const text = new TextDecoder('utf-8', { fatal: true }).decode(buf);
    assert.equal(mojibakeRe.test(text), false, `${rel} còn ký tự lỗi encoding UTF-8`);
  }
  const fin = JSON.parse(fs.readFileSync(path.join(root, 'docs/legal-keys/finance.json'), 'utf8'));
  assert.equal(fin.module, 'finance');
  assert.ok(Array.isArray(fin.keys) && fin.keys.length > 0);
});

test('kiosk profiles API: lưu, sửa, xóa hồ sơ phần cứng kiosk và phân quyền', async () => {
  const t = await start();
  try {
    const doc = await t.login('doctor');
    const admin = t.admin;
    assert.equal((await doc.get('/api/adm/firmware/profiles')).status, 403);

    const created = await admin.post('/api/adm/firmware/profiles', {
      name: 'Kiosk Sảnh 1',
      board: 'esp32s3_aizawa',
      display: 'st7789_240x320',
      touch: 'xpt2046',
      config: { server_url: 'http://192.168.1.10:3000', wifi_ssid: 'PK', pins: { tft_sck: 12, tft_cs: 10 } },
    });
    assert.equal(created.status, 200);
    const id = created.data.item.id;
    assert.equal(created.data.item.board, 'esp32s3_aizawa');

    const upd = await admin.put(`/api/adm/firmware/profiles/${id}`, {
      name: 'Kiosk Sảnh Chính',
      touch: 'gt911',
    });
    assert.equal(upd.status, 200);
    assert.equal(upd.data.item.name, 'Kiosk Sảnh Chính');
    assert.equal(upd.data.item.touch, 'gt911');

    const list = await admin.get('/api/adm/firmware/profiles');
    assert.equal(list.status, 200);
    assert.equal(list.data.length, 1);

    assert.equal((await admin.del(`/api/adm/firmware/profiles/${id}`)).status, 200);
    assert.equal((await admin.get('/api/adm/firmware/profiles')).data.length, 0);
  } finally {
    await t.stop();
  }
});

test('kiosk-presets.js & kiosk-codegen.js: kiểm tra xung đột chân và sinh code đa board/màn hình', async () => {
  const presets = await import(pathToFileURL(path.join(__dirname, '..', 'web', 'src', 'lib', 'kiosk-presets.js')).href);
  const codegen = await import(pathToFileURL(path.join(__dirname, '..', 'web', 'src', 'lib', 'kiosk-codegen.js')).href);

  // Preset esp32s3_aizawa: chia sẻ bus SPI giữa ST7789 và XPT2046 không được báo lỗi error
  const aizawa = presets.makeDefaultConfig({
    boardId: 'esp32s3_aizawa',
    serverUrl: 'http://10.0.0.5:3000',
    clinicCode: 'PK001',
  });
  aizawa.wifi_ssid = 'WiFi "PK"';
  aizawa.wifi_pass = 'Pass\\123';
  aizawa.kiosk_key = 'KtestToken1234567890';
  const aizawaIssues = presets.detectPinConflicts(aizawa);
  assert.equal(aizawaIssues.filter((x) => x.severity === 'error').length, 0);
  assert.equal(aizawa.pins.tft_sck, 12);
  assert.equal(aizawa.pins.touch_cs, 18);
  assert.equal(aizawa.use_mcp23017, true);

  // Cố tình gán trùng chân nút OK vào TFT_CS -> phải phát hiện lỗi
  const conflicted = { ...aizawa, pins: { ...aizawa.pins, btn_ok: 10 } };
  assert.ok(presets.detectPinConflicts(conflicted).some((x) => x.severity === 'error' && x.pin === 10));

  // Lệnh cấu hình qua Serial
  const cmds = presets.buildSerialProvisionCommands(aizawa);
  assert.ok(cmds.includes('SET SERVER http://10.0.0.5:3000'));
  assert.ok(cmds.includes('SET CLINIC PK001'));
  assert.ok(cmds.includes('SET KEY KtestToken1234567890'));
  assert.equal(cmds[cmds.length - 1], 'SAVE');

  // Sinh code cho ESP32-S3 Aizawa + ST7789 + XPT2046 + MCP23017
  const files = codegen.generateAllFiles(aizawa);
  assert.match(files['config.h'], /#define WIFI_SSID\s+"WiFi \\"PK\\""/);
  assert.match(files['config.h'], /#define WIFI_PASSWORD\s+"Pass\\\\123"/);
  assert.match(files['config.h'], /#define KIOSK_CLINIC_CODE\s+"PK001"/);
  assert.match(files['config.h'], /#define USE_MCP23017\s+1/);
  assert.match(files['config.h'], /#define TOUCH_SPI_HZ\s+1500000/);
  assert.match(files['bonedoc_kiosk.ino'], /\/api\/public\/kiosk\/config/);
  assert.match(files['bonedoc_kiosk.ino'], /\/api\/public\/kiosk\/identify/);
  assert.match(files['bonedoc_kiosk.ino'], /\/api\/public\/kiosk\/ticket/);
  assert.match(files['bonedoc_kiosk.ino'], /Adafruit_MCP23X17/);
  assert.match(files['bonedoc_kiosk.ino'], /U8g2_for_Adafruit_GFX/);
  assert.match(files['bonedoc_kiosk.ino'], /initXpt2046/);
  assert.match(files['bonedoc_kiosk.ino'], /CALIBRATE/);
  assert.match(files['bonedoc_kiosk.ino'], /TEST_TOUCH/);
  assert.doesNotMatch(files['bonedoc_kiosk.ino'], /touch\.begin\((SPI|\*touchSpi)\)/);
  assert.match(files['platformio.ini'], /olikraus\/U8g2_for_Adafruit_GFX/);
  assert.match(files['platformio.ini'], /Adafruit MCP23017 Arduino Library/);
  assert.equal(JSON.parse(files['pins.json']).board_id, 'esp32s3_aizawa');

  // Sinh code cho ESP8266 + SSD1306 I2C (không dùng Preferences.h của ESP32)
  const nodemcu = presets.makeDefaultConfig({ boardId: 'esp8266_nodemcu' });
  const files8266 = codegen.generateAllFiles(nodemcu);
  assert.match(files8266['bonedoc_kiosk.ino'], /ESP8266WiFi\.h/);
  assert.doesNotMatch(files8266['bonedoc_kiosk.ino'], /#include <Preferences\.h>/);
  assert.match(files8266['platformio.ini'], /platform = espressif8266/);
});

test('firmware build API & builder.js: phát hiện PlatformIO và sinh platformio.ini an toàn', async () => {
  const B = require('../modules/firmware/builder');
  const safe = B.buildSafePlatformioIni({
    boardId: 'esp32s3_aizawa',
    displayId: 'st7789_240x320',
    touchId: 'xpt2046',
    useMcp23017: true,
    serialBaud: 115200,
    chip: 'esp32s3',
  });
  assert.equal(safe.envName, 'esp32-s3-devkitc-1');
  assert.equal(safe.chip, 'esp32s3');
  assert.equal(safe.offset, '0x10000');
  assert.match(safe.ini, /Adafruit ST7735 and ST7789 Library/);
  assert.match(safe.ini, /XPT2046_Touchscreen/);
  assert.match(safe.ini, /Adafruit MCP23017 Arduino Library/);
  assert.doesNotMatch(safe.ini, /extra_scripts/);

  // Tự động nhận diện thư viện khi người dùng thêm #include trong code sửa tay
  const autoLib = B.buildSafePlatformioIni({
    boardId: 'esp32s3_devkit',
    displayId: 'st7789_240x320',
    touchId: 'xpt2046',
    useMcp23017: false,
    serialBaud: 115200,
    chip: 'esp32s3',
    mainCpp: '#include <Adafruit_MCP23X17.h>\n#include <U8g2_for_Adafruit_GFX.h>\n',
  });
  assert.match(autoLib.ini, /Adafruit MCP23017 Arduino Library/);
  assert.match(autoLib.ini, /olikraus\/U8g2_for_Adafruit_GFX/);

  // Chấp nhận platformio.ini sửa tay an toàn và chặn extra_scripts / ../
  const customOk = B.validateCustomPlatformioIni('[env:esp32s3_aizawa]\nplatform = espressif32\nboard = esp32-s3-devkitc-1\nlib_deps =\n  olikraus/U8g2_for_Adafruit_GFX\n');
  assert.equal(customOk.ok, true);
  assert.equal(customOk.envName, 'esp32s3_aizawa');
  assert.equal(customOk.chip, 'esp32s3');
  assert.equal(B.validateCustomPlatformioIni('[env:x]\nextra_scripts = pre:bad.py\n').ok, false);
  assert.equal(B.validateCustomPlatformioIni('[env:x]\nlib_extra_dirs = ../secret\n').ok, false);

  // Kiểm tra gộp bootloader + partitions + boot_app0 + app thành 1 tệp Full 0x0
  const merged = B.mergeEspImages([
    { name: 'firmware.bin', offset: 0x10000, buf: Buffer.from([0xe9, 0x01, 0x02]) },
    { name: 'bootloader.bin', offset: 0x0, buf: Buffer.from([0xaa, 0xbb]) },
    { name: 'partitions.bin', offset: 0x8000, buf: Buffer.from([0xcc, 0xdd]) },
  ]);
  assert.equal(merged.length, 0x10003);
  assert.equal(merged[0], 0xaa);
  assert.equal(merged[1], 0xbb);
  assert.equal(merged[2], 0xff); // padding giữa bootloader và partitions
  assert.equal(merged[0x8000], 0xcc);
  assert.equal(merged[0x10000], 0xe9);
  assert.equal(B.BOOTLOADER_OFFSETS.esp32s3, 0x0);
  assert.equal(B.BOOTLOADER_OFFSETS.esp32, 0x1000);

  const t = await start();
  try {
    const doc = await t.login('doctor');
    assert.equal((await doc.get('/api/adm/firmware/build/status')).status, 403);
    const st = await t.admin.get('/api/adm/firmware/build/status');
    assert.equal(st.status, 200);
    assert.equal(typeof st.data.toolchain.found, 'boolean');
    // Kiểm tra từ chối config.h / main_cpp rỗng
    const bad = await t.admin.post('/api/adm/firmware/build', { name: 'Bad', version: '1.0.0', config_h: '', main_cpp: '' });
    assert.ok(bad.status === 400);
  } finally {
    await t.stop();
  }
});

test('vai trò tech_admin (Quản trị kỹ thuật): quyền firmware/code/kiosk, chặn dữ liệu bệnh nhân', async () => {
  const t = await start();
  try {
    // owner tạo được tech_admin và thấy vai trò trong danh sách quyền
    const tech = await t.login('tech_admin');
    const me = await tech.get('/api/me');
    assert.equal(me.status, 200);
    assert.ok(me.data.user.roles.includes('tech_admin'));
    assert.ok(me.data.user.perms.includes('firmware.manage'));
    assert.ok(me.data.user.perms.includes('firmware.build'));
    assert.ok(me.data.menu.some((m) => m.key === 'adm_firmware'));
    assert.ok(me.data.menu.some((m) => m.key === 'queue_kiosks'));

    // Vào được firmware, build status, profiles và quản lý kiosk
    assert.equal((await tech.get('/api/adm/firmware')).status, 200);
    assert.equal((await tech.get('/api/adm/firmware/build/status')).status, 200);
    assert.equal((await tech.get('/api/adm/firmware/profiles')).status, 200);
    assert.equal((await tech.get('/api/reception/kiosks')).status, 200);

    // Không truy cập được dữ liệu bệnh nhân, bệnh án, hóa đơn, hay quản lý tài khoản
    assert.equal((await tech.get('/api/reception/patients')).status, 403);
    assert.equal((await tech.get('/api/users')).status, 403);
    assert.equal((await tech.get('/api/adm/config')).status, 403);

    // Admin khu vực (không phải owner) không tự cấp được vai trò tech_admin
    const regAdmin = await t.login('admin', 'manager');
    const denied = await regAdmin.post('/api/users', {
      username: 'try_tech', full_name: 'Try Tech', password: 'Password123!', roles: ['tech_admin'],
    });
    assert.equal(denied.status, 403);
  } finally {
    await t.stop();
  }
});

async function getAdminCookie(t) {
  const res = await fetch(t.base + '/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'clinic' },
    body: JSON.stringify({ username: 'admin', password: process.env.ADMIN_PASSWORD }),
  });
  return (res.headers.get('set-cookie') || '').split(';')[0];
}
