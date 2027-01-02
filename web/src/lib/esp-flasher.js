// Bộ nạp firmware ESP (ESP32 / ESP32-S2 / ESP32-S3 / ESP32-C2 / ESP32-C3 / ESP32-C6 / ESP32-H2 / ESP8266)
// thuần JavaScript qua Web Serial API (không dùng thư viện ngoài).
// Thực hiện giao thức Espressif ROM Serial Bootloader (SLIP, SYNC, READ_REG, SPI_ATTACH, CHANGE_BAUDRATE, FLASH_BEGIN/DATA/END).

export const CMD = {
  FLASH_BEGIN: 0x02,
  FLASH_DATA: 0x03,
  FLASH_END: 0x04,
  SYNC: 0x08,
  READ_REG: 0x0a,
  SPI_ATTACH: 0x0d,
  CHANGE_BAUDRATE: 0x0f,
};

export const CHIP_DETECT_MAGIC_REG = 0x40001000;

export const CHIP_INFO = {
  esp8266: { label: 'ESP8266', blockSize: 0x400, statusLen: 2, hasSpiAttach: false, encryptedField: false, canChangeBaudRom: false, defaultOffset: '0x0' },
  esp32: { label: 'ESP32', blockSize: 0x1000, statusLen: 4, hasSpiAttach: true, encryptedField: false, canChangeBaudRom: true, defaultOffset: '0x10000' },
  esp32s2: { label: 'ESP32-S2', blockSize: 0x1000, statusLen: 4, hasSpiAttach: true, encryptedField: true, canChangeBaudRom: true, defaultOffset: '0x10000' },
  esp32s3: { label: 'ESP32-S3', blockSize: 0x1000, statusLen: 4, hasSpiAttach: true, encryptedField: true, canChangeBaudRom: true, defaultOffset: '0x10000' },
  esp32c2: { label: 'ESP32-C2', blockSize: 0x1000, statusLen: 4, hasSpiAttach: true, encryptedField: true, canChangeBaudRom: true, defaultOffset: '0x10000' },
  esp32c3: { label: 'ESP32-C3', blockSize: 0x1000, statusLen: 4, hasSpiAttach: true, encryptedField: true, canChangeBaudRom: true, defaultOffset: '0x10000' },
  esp32c6: { label: 'ESP32-C6', blockSize: 0x1000, statusLen: 4, hasSpiAttach: true, encryptedField: true, canChangeBaudRom: true, defaultOffset: '0x10000' },
  esp32h2: { label: 'ESP32-H2', blockSize: 0x1000, statusLen: 4, hasSpiAttach: true, encryptedField: true, canChangeBaudRom: true, defaultOffset: '0x10000' },
};

export const CHIP_MAGICS = {
  0xfff0c101: 'esp8266',
  0x00f01d83: 'esp32',
  0x000007c6: 'esp32s2',
  0x00000009: 'esp32s3',
  0xeb004136: 'esp32s3',
  0x6921506f: 'esp32c3',
  0x1b31506f: 'esp32c3',
  0x4881606f: 'esp32c3',
  0x6f51306f: 'esp32c2',
  0x7c41a06f: 'esp32c2',
  0x2ce0806f: 'esp32c6',
  0xd7b73e80: 'esp32h2',
};

const SLIP_END = 0xc0;
const SLIP_ESC = 0xdb;
const SLIP_ESC_END = 0xdc;
const SLIP_ESC_ESC = 0xdd;

export const isWebSerialSupported = () => typeof navigator !== 'undefined' && 'serial' in navigator;

export function parseOffset(input) {
  const s = String(input ?? '').trim();
  if (!s) return null;
  const norm = /^0[xX]/.test(s) ? s : '0x' + s;
  if (!/^0[xX][0-9a-fA-F]{1,8}$/.test(norm)) return null;
  const n = Number.parseInt(norm, 16);
  if (!Number.isFinite(n) || n < 0 || n > 0x10000000) return null;
  return n;
}

export function xorChecksum(bytes, seed = 0xef) {
  let chk = seed;
  for (let i = 0; i < bytes.length; i++) chk ^= bytes[i];
  return chk & 0xff;
}

export function u32le(values) {
  const buf = new Uint8Array(values.length * 4);
  const view = new DataView(buf.buffer);
  for (let i = 0; i < values.length; i++) view.setUint32(i * 4, values[i] >>> 0, true);
  return buf;
}

export function concatBytes(...arrays) {
  const total = arrays.reduce((s, a) => s + a.length, 0);
  const out = new Uint8Array(total);
  let pos = 0;
  for (const a of arrays) {
    out.set(a, pos);
    pos += a.length;
  }
  return out;
}

export function padToBlock(bytes, blockSize) {
  const rem = bytes.length % blockSize;
  if (rem === 0) return bytes;
  const out = new Uint8Array(bytes.length + (blockSize - rem));
  out.fill(0xff);
  out.set(bytes, 0);
  return out;
}

export function slipEncode(payload) {
  const out = [SLIP_END];
  for (let i = 0; i < payload.length; i++) {
    const b = payload[i];
    if (b === SLIP_END) out.push(SLIP_ESC, SLIP_ESC_END);
    else if (b === SLIP_ESC) out.push(SLIP_ESC, SLIP_ESC_ESC);
    else out.push(b);
  }
  out.push(SLIP_END);
  return new Uint8Array(out);
}

export function slipDecode(frame) {
  let start = 0;
  let end = frame.length;
  while (start < end && frame[start] === SLIP_END) start++;
  while (end > start && frame[end - 1] === SLIP_END) end--;
  const out = [];
  for (let i = start; i < end; i++) {
    const b = frame[i];
    if (b === SLIP_ESC) {
      i++;
      if (i >= end) return null;
      if (frame[i] === SLIP_ESC_END) out.push(SLIP_END);
      else if (frame[i] === SLIP_ESC_ESC) out.push(SLIP_ESC);
      else return null;
    } else if (b === SLIP_END) {
      return null;
    } else {
      out.push(b);
    }
  }
  return new Uint8Array(out);
}

export function buildPacket(cmd, payload = new Uint8Array(0), checksum = 0) {
  const header = new Uint8Array(8);
  const view = new DataView(header.buffer);
  header[0] = 0x00; // direction: request
  header[1] = cmd & 0xff;
  view.setUint16(2, payload.length, true);
  view.setUint32(4, checksum >>> 0, true);
  return concatBytes(header, payload);
}

export function parsePacket(raw) {
  if (!raw || raw.length < 8) return null;
  if (raw[0] !== 0x01) return null;
  const view = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
  const cmd = raw[1];
  const size = view.getUint16(2, true);
  const value = view.getUint32(4, true);
  const data = raw.subarray(8, 8 + size);
  return { cmd, size, value, data };
}

export function buildSyncPayload() {
  const p = new Uint8Array(36);
  p[0] = 0x07;
  p[1] = 0x07;
  p[2] = 0x12;
  p[3] = 0x20;
  p.fill(0x55, 4);
  return p;
}

export async function sha256Hex(bytes) {
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const hash = await crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(hash)).map((b) => b.toString(16).padStart(2, '0')).join('');
  }
  return '';
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const ROM_ERRORS = {
  0x05: 'Dữ liệu lệnh không hợp lệ',
  0x06: 'Lỗi nhận lệnh',
  0x07: 'Lỗi thực thi lệnh',
  0x08: 'Sai kích thước khối',
  0x09: 'Độ dài dữ liệu không khớp',
  0x0a: 'Lỗi ghi flash (kiểm tra nguồn/cáp USB)',
  0x0b: 'Lỗi đọc flash',
  0x0c: 'Không xóa được flash',
  0x0d: 'Chế độ giải nén không hợp lệ',
  0x0e: 'Flash chưa khởi tạo',
};

export class EspFlasher {
  constructor(port, { onLog = () => {} } = {}) {
    this.port = port;
    this.onLog = onLog;
    this.reader = null;
    this.writer = null;
    this.rxBuf = [];
    this.inFrame = false;
    this.esc = false;
    this.frameQueue = [];
    this.reading = false;
    this.chip = 'esp32';
    this.chipMagic = null;
    this.baudRate = 115200;
    this._readLoopPromise = null;
  }

  log(msg, level = 'info') {
    this.onLog({ msg, level, at: Date.now() });
  }

  async open(baudRate = 115200) {
    this.baudRate = baudRate;
    await this.port.open({ baudRate, bufferSize: 16384 });
    this.writer = this.port.writable.getWriter();
    this._startReadLoop();
  }

  _startReadLoop() {
    this.reading = true;
    this.rxBuf = [];
    this.inFrame = false;
    this.esc = false;
    this.frameQueue = [];
    this.reader = this.port.readable.getReader();
    this._readLoopPromise = (async () => {
      try {
        while (this.reading) {
          const { value, done } = await this.reader.read();
          if (done) break;
          if (value) this._consumeBytes(value);
        }
      } catch {
        // cổng đóng hoặc bị hủy
      }
    })();
  }

  _consumeBytes(chunk) {
    for (let i = 0; i < chunk.length; i++) {
      const b = chunk[i];
      if (!this.inFrame) {
        if (b === SLIP_END) {
          this.inFrame = true;
          this.rxBuf = [];
          this.esc = false;
        }
        continue;
      }
      if (b === SLIP_END) {
        if (this.rxBuf.length > 0) {
          this.frameQueue.push(new Uint8Array(this.rxBuf));
          this.rxBuf = [];
        }
        // giữ inFrame = true để bắt frame tiếp theo nếu không có 0xC0 kép
        this.esc = false;
      } else if (this.esc) {
        this.esc = false;
        if (b === SLIP_ESC_END) this.rxBuf.push(SLIP_END);
        else if (b === SLIP_ESC_ESC) this.rxBuf.push(SLIP_ESC);
        else {
          this.inFrame = false;
          this.rxBuf = [];
        }
      } else if (b === SLIP_ESC) {
        this.esc = true;
      } else {
        this.rxBuf.push(b);
        if (this.rxBuf.length > 65536) {
          this.inFrame = false;
          this.rxBuf = [];
        }
      }
    }
  }

  async _stopIo() {
    this.reading = false;
    if (this.reader) {
      try { await this.reader.cancel(); } catch { /* ignore */ }
      if (this._readLoopPromise) {
        try { await this._readLoopPromise; } catch { /* ignore */ }
      }
      try { this.reader.releaseLock(); } catch { /* ignore */ }
      this.reader = null;
    }
    if (this.writer) {
      try { this.writer.releaseLock(); } catch { /* ignore */ }
      this.writer = null;
    }
  }

  async close() {
    await this._stopIo();
    try { await this.port.close(); } catch { /* ignore */ }
  }

  async enterBootloader() {
    this.log('Đang đưa chip vào chế độ nạp (DTR/RTS)...');
    try {
      await this.port.setSignals({ dataTerminalReady: false, requestToSend: true });
      await sleep(100);
      await this.port.setSignals({ dataTerminalReady: true, requestToSend: false });
      await sleep(100);
      await this.port.setSignals({ dataTerminalReady: false, requestToSend: false });
    } catch {
      this.log('Không điều khiển được DTR/RTS. Nếu không kết nối được, hãy giữ nút BOOT rồi bấm EN/RESET.', 'warn');
    }
  }

  async hardReset() {
    this.log('Đang khởi động lại thiết bị...');
    try {
      await this.port.setSignals({ dataTerminalReady: false, requestToSend: true });
      await sleep(120);
      await this.port.setSignals({ dataTerminalReady: false, requestToSend: false });
    } catch {
      this.log('Không tự reset được thiết bị. Hãy nhấn nút EN/RESET trên bo mạch.', 'warn');
    }
  }

  async _readPacket(cmd, timeoutMs = 3000) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      while (this.frameQueue.length > 0) {
        const raw = this.frameQueue.shift();
        const pkt = parsePacket(raw);
        if (pkt && pkt.cmd === cmd) return pkt;
      }
      await sleep(5);
    }
    throw new Error(`Hết thời gian chờ phản hồi lệnh 0x${cmd.toString(16).padStart(2, '0')}`);
  }

  async command(cmd, payload = new Uint8Array(0), checksum = 0, timeoutMs = 3000, checkStatus = true) {
    this.frameQueue = [];
    const packet = slipEncode(buildPacket(cmd, payload, checksum));
    await this.writer.write(packet);
    const resp = await this._readPacket(cmd, timeoutMs);
    if (checkStatus) {
      const sl = CHIP_INFO[this.chip]?.statusLen || 4;
      if (resp.data.length >= sl) {
        const status = resp.data[resp.data.length - sl];
        const err = resp.data[resp.data.length - sl + 1];
        if (status !== 0) {
          throw new Error(`Chip báo lỗi 0x${err.toString(16).padStart(2, '0')}: ${ROM_ERRORS[err] || 'Lỗi không xác định'}`);
        }
      }
    }
    return resp;
  }

  async sync(attempts = 12, { autoReset = true, signal } = {}) {
    if (autoReset) await this.enterBootloader();
    const syncPayload = buildSyncPayload();
    for (let i = 1; i <= attempts; i++) {
      if (signal?.aborted) throw new Error('Đã hủy');
      try {
        await this.command(CMD.SYNC, syncPayload, 0, 400, false);
        // đọc thêm tối đa vài phản hồi SYNC thừa mà ROM gửi về
        await sleep(50);
        this.frameQueue = [];
        this.log(`Đồng bộ thành công với ROM bootloader (lần thử ${i}).`, 'ok');
        return;
      } catch {
        if (i === 6 && autoReset) {
          await this.enterBootloader();
        }
      }
    }
    throw new Error('Không kết nối được bootloader. Hãy giữ nút BOOT, nhấn RESET/EN rồi thả BOOT và thử lại.');
  }

  async detectChip(overrideChip = 'auto') {
    if (overrideChip && overrideChip !== 'auto' && CHIP_INFO[overrideChip]) {
      this.chip = overrideChip;
      this.log(`Dùng cấu hình chip chỉ định: ${CHIP_INFO[overrideChip].label}.`);
      return this.chip;
    }
    try {
      const resp = await this.command(CMD.READ_REG, u32le([CHIP_DETECT_MAGIC_REG]), 0, 1500, false);
      const magic = resp.value >>> 0;
      this.chipMagic = magic;
      const found = CHIP_MAGICS[magic];
      if (found) {
        this.chip = found;
        this.log(`Đã nhận diện chip: ${CHIP_INFO[found].label} (magic 0x${magic.toString(16).padStart(8, '0')}).`, 'ok');
        return found;
      }
      this.chip = 'esp32';
      this.log(`Không rõ mã magic 0x${magic.toString(16).padStart(8, '0')}, mặc định dùng giao thức ESP32. Có thể chọn chip thủ công.`, 'warn');
      return this.chip;
    } catch {
      this.chip = 'esp32';
      this.log('Không đọc được mã chip, mặc định dùng giao thức ESP32.', 'warn');
      return this.chip;
    }
  }

  async spiAttach() {
    const info = CHIP_INFO[this.chip] || CHIP_INFO.esp32;
    if (!info.hasSpiAttach) return;
    this.log('Đang gắn kết bộ nhớ Flash (SPI_ATTACH)...');
    await this.command(CMD.SPI_ATTACH, u32le([0, 0]), 0, 3000, true);
  }

  async changeBaudRate(newBaud) {
    const info = CHIP_INFO[this.chip] || CHIP_INFO.esp32;
    if (!newBaud || newBaud === this.baudRate) return;
    if (!info.canChangeBaudRom) {
      this.log(`Chip ${info.label} ở chế độ ROM giữ nguyên baud ${this.baudRate} để ổn định.`, 'warn');
      return;
    }
    this.log(`Đang đổi tốc độ nạp sang ${newBaud} baud...`);
    await this.command(CMD.CHANGE_BAUDRATE, u32le([newBaud, 0]), 0, 2000, true);
    await sleep(50);
    await this._stopIo();
    await this.port.close();
    await this.open(newBaud);
    await sleep(50);
    this.frameQueue = [];
    this.log(`Đã chuyển sang ${newBaud} baud.`, 'ok');
  }

  async flashSegments(segments, { baudRate = 115200, reboot = true, onProgress = () => {}, signal } = {}) {
    const info = CHIP_INFO[this.chip] || CHIP_INFO.esp32;
    const blockSize = info.blockSize;

    await this.spiAttach();
    if (baudRate && baudRate !== this.baudRate) {
      await this.changeBaudRate(baudRate);
    }

    const totalBytes = segments.reduce((s, seg) => s + seg.bytes.length, 0);
    let writtenTotal = 0;

    for (let sIdx = 0; sIdx < segments.length; sIdx++) {
      if (signal?.aborted) throw new Error('Đã hủy');
      const seg = segments[sIdx];
      const offset = typeof seg.offset === 'number' ? seg.offset : parseOffset(seg.offset);
      if (offset === null) throw new Error(`Offset không hợp lệ ở mục #${sIdx + 1}`);
      const padded = padToBlock(seg.bytes, blockSize);
      const numBlocks = padded.length / blockSize;
      const eraseSize = seg.bytes.length;

      this.log(`Đang xóa vùng nhớ và bắt đầu ghi "${seg.label || seg.filename || 'firmware.bin'}" tại 0x${offset.toString(16)} (${seg.bytes.length.toLocaleString('vi-VN')} byte, ${numBlocks} khối)...`);

      const beginArgs = info.encryptedField
        ? [eraseSize, numBlocks, blockSize, offset, 0]
        : [eraseSize, numBlocks, blockSize, offset];
      const eraseTimeout = Math.max(8000, Math.ceil(eraseSize / 65536) * 2000);
      await this.command(CMD.FLASH_BEGIN, u32le(beginArgs), 0, eraseTimeout, true);

      for (let seq = 0; seq < numBlocks; seq++) {
        if (signal?.aborted) throw new Error('Đã hủy');
        const start = seq * blockSize;
        const block = padded.subarray(start, start + blockSize);
        const payload = concatBytes(u32le([block.length, seq, 0, 0]), block);
        await this.command(CMD.FLASH_DATA, payload, xorChecksum(block), 5000, true);

        const segDone = Math.min((seq + 1) * blockSize, seg.bytes.length);
        const overallDone = writtenTotal + segDone;
        onProgress({
          segmentIndex: sIdx,
          segmentLabel: seg.label || seg.filename || 'firmware.bin',
          written: overallDone,
          total: totalBytes,
          pct: totalBytes > 0 ? Math.min(100, Math.round((overallDone / totalBytes) * 100)) : 100,
        });
      }

      writtenTotal += seg.bytes.length;
      this.log(`Hoàn tất ghi mục #${sIdx + 1} tại 0x${offset.toString(16)}.`, 'ok');
    }

    this.log('Đang hoàn tất phiên nạp (FLASH_END)...');
    try {
      await this.command(CMD.FLASH_END, u32le([reboot ? 0 : 1]), 0, 3000, true);
    } catch {
      // một số biến thể ROM thoát ngay sau FLASH_END nên không trả ack
    }

    if (reboot) {
      await this.hardReset();
    }
    this.log('Nạp firmware hoàn tất!', 'ok');
  }
}
