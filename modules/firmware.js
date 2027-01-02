// Module quản lý và nạp firmware thiết bị qua web (Web Serial USB + kho tệp .bin / OTA).
// Bảng riêng: adm_firmwares, adm_firmware_logs. Chỉ chủ phòng khám (owner) và quản trị khu vực (admin).
// Tệp .bin được lưu trong thư mục firmware/ cạnh tệp CSDL (không nằm trong web/dist hay public/).
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { detectToolchain, createBuildManager } = require('./firmware/builder');
const { getKioskCodeLimits, kioskCodeLimitError } = require('../core/kiosk-limits');

const ADM = ['perm:firmware.manage'];
const BUILD = ['perm:firmware.build'];
const MAX_BIN_BYTES = 16 * 1024 * 1024; // 16 MB
const MAX_BODY_BYTES = 24e6; // ~16 MB binary ở dạng base64 JSON
const STORED_RE = /^fw-\d{8}-\d{6}-[0-9a-f]{8}\.bin$/;
const OFFSET_RE = /^0x[0-9a-fA-F]{1,8}$/;
const CHIPS = {
  esp32: 'ESP32',
  esp32s3: 'ESP32-S3',
  esp32c3: 'ESP32-C3',
  esp32s2: 'ESP32-S2',
  esp32c6: 'ESP32-C6',
  esp32h2: 'ESP32-H2',
  esp32c2: 'ESP32-C2',
  esp8266: 'ESP8266',
  other: 'Khác',
};
const VALID_BAUDS = new Set([9600, 57600, 115200, 230400, 460800, 921600]);

const pad = (n) => String(n).padStart(2, '0');
const stamp = (d = new Date()) => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
const sha256Hex = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

function sanitizeFilename(name) {
  const base = path.basename(String(name || 'firmware.bin')).replace(/[\r\n\t\0"/\\<>:|?*]+/g, '_').trim();
  if (!base || base === '.' || base === '..') return 'firmware.bin';
  return base.toLowerCase().endsWith('.bin') ? base.slice(0, 120) : `${base.slice(0, 116)}.bin`;
}

function normalizeOffset(v, fallback = '0x10000') {
  const s = String(v ?? '').trim();
  if (!s) return fallback;
  const withPrefix = /^0[xX]/.test(s) ? '0x' + s.slice(2) : '0x' + s;
  if (!OFFSET_RE.test(withPrefix)) return null;
  const n = Number.parseInt(withPrefix, 16);
  if (!Number.isFinite(n) || n < 0 || n > 0x10000000) return null;
  return '0x' + n.toString(16);
}

function decodeBase64Strict(input) {
  if (typeof input !== 'string') return null;
  let clean = input.trim();
  const comma = clean.indexOf(',');
  if (clean.startsWith('data:') && comma !== -1) clean = clean.slice(comma + 1);
  clean = clean.replace(/\s+/g, '');
  if (!clean) return null;
  if (clean.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(clean)) return null;
  const buf = Buffer.from(clean, 'base64');
  if (!buf.length) return null;
  return buf;
}

function safeEqualHex(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length || !/^[0-9a-f]+$/i.test(a) || !/^[0-9a-f]+$/i.test(b)) return false;
  return crypto.timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'));
}

function shapeFirmware(row) {
  return {
    id: row.id,
    name: row.name,
    chip: row.chip,
    chip_label: CHIPS[row.chip] || row.chip,
    version: row.version,
    offset: row.offset,
    filename: row.filename,
    size_bytes: row.size_bytes,
    sha256: row.sha256,
    notes: row.notes || '',
    ota_enabled: !!row.ota_enabled,
    has_ota_token: !!row.ota_token_hash,
    ota_token_prefix: row.ota_token_prefix || null,
    downloads: row.downloads || 0,
    last_flash_at: row.last_flash_at || null,
    created_by: row.created_by ?? null,
    created_by_name: row.created_by_name || null,
    created_at: row.created_at,
  };
}

function buildOtaUrl(q, id, token) {
  const proto = q.headers['x-forwarded-proto'] === 'https' ? 'https' : 'http';
  const rawHost = String(q.headers.host || '').trim();
  const safeHost = /^[A-Za-z0-9.-]+(:\d{1,5})?$/.test(rawHost) || /^\[[0-9a-fA-F:]+\](:\d{1,5})?$/.test(rawHost) ? rawHost : '';
  const clinicQs = q.tenant?.code ? `&clinic=${encodeURIComponent(q.tenant.code)}` : '';
  const pathQs = `/api/public/firmware/${id}/ota?token=${encodeURIComponent(token)}${clinicQs}`;
  return safeHost ? `${proto}://${safeHost}${pathQs}` : pathQs;
}

module.exports = {
  name: 'firmware',

  migrate(db) {
    db.exec(`
    CREATE TABLE IF NOT EXISTS adm_firmwares(
      id INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      chip TEXT NOT NULL DEFAULT 'esp32',
      version TEXT NOT NULL,
      offset TEXT NOT NULL DEFAULT '0x10000',
      filename TEXT NOT NULL,
      stored_name TEXT UNIQUE NOT NULL,
      size_bytes INTEGER NOT NULL,
      sha256 TEXT NOT NULL,
      notes TEXT,
      ota_enabled INTEGER NOT NULL DEFAULT 0,
      ota_token_hash TEXT,
      ota_token_prefix TEXT,
      downloads INTEGER NOT NULL DEFAULT 0,
      last_flash_at TEXT,
      created_by INTEGER,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS ix_adm_firmwares_created ON adm_firmwares(id DESC);

    CREATE TABLE IF NOT EXISTS adm_firmware_logs(
      id INTEGER PRIMARY KEY,
      firmware_id INTEGER REFERENCES adm_firmwares(id) ON DELETE SET NULL,
      firmware_name TEXT,
      chip TEXT,
      offset TEXT,
      baudrate INTEGER,
      source TEXT NOT NULL DEFAULT 'local',
      status TEXT NOT NULL DEFAULT 'ok',
      size_bytes INTEGER,
      sha256 TEXT,
      duration_ms INTEGER,
      message TEXT,
      created_by INTEGER,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS ix_adm_firmware_logs_created ON adm_firmware_logs(id DESC);

    CREATE TABLE IF NOT EXISTS adm_kiosk_profiles(
      id INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      board TEXT NOT NULL,
      display TEXT NOT NULL,
      touch TEXT NOT NULL DEFAULT 'none',
      config_json TEXT NOT NULL,
      notes TEXT,
      created_by INTEGER,
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS ix_adm_kiosk_profiles_updated ON adm_kiosk_profiles(updated_at DESC);
    `);
  },

  menu: [
    { key: 'adm_firmware', label: 'Nạp firmware & Code', roles: ADM, icon: 'cpu', group: 'admin', order: 14 },
  ],

  permissions: {
    'firmware.manage': { label: 'Quản lý firmware, Kiosk Studio, chỉnh sửa code, nạp USB/Serial, OTA và hồ sơ phần cứng', roles: ['owner', 'admin', 'tech_admin'] },
    'firmware.build': { label: 'Biên dịch firmware .bin trực tiếp trên máy chủ (PlatformIO)', roles: ['owner', 'admin', 'tech_admin'] },
  },

  routes(r, ctx) {
    const { db, fail } = ctx;
    const builder = createBuildManager();
    const cachedToolchain = () => detectToolchain();

    const firmwareDir = () => {
      const f = db.all('PRAGMA database_list').find((x) => x.name === 'main')?.file;
      if (!f) fail(400, 'CSDL tạm trong bộ nhớ, không lưu tệp firmware được');
      return path.join(path.dirname(f), 'firmware');
    };

    const ensureFirmwareDir = () => {
      const dir = firmwareDir();
      fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
      return dir;
    };

    const resolveStoredPath = (storedName) => {
      if (!STORED_RE.test(String(storedName || ''))) fail(400, 'Tên tệp lưu trữ không hợp lệ');
      const dir = path.resolve(firmwareDir());
      const full = path.resolve(dir, storedName);
      if (!full.startsWith(dir + path.sep)) fail(400, 'Đường dẫn tệp không hợp lệ');
      return full;
    };

    const getRow = (id) => db.get(`
      SELECT f.*, u.full_name AS created_by_name
      FROM adm_firmwares f
      LEFT JOIN users u ON u.id = f.created_by
      WHERE f.id = ?`, Number(id)) || fail(404, 'Không tìm thấy bản firmware');

    r.get('/api/adm/firmware', ADM, () => {
      const rows = db.all(`
        SELECT f.*, u.full_name AS created_by_name
        FROM adm_firmwares f
        LEFT JOIN users u ON u.id = f.created_by
        ORDER BY f.id DESC`);
      const logs = db.all(`
        SELECT l.*, u.full_name AS created_by_name
        FROM adm_firmware_logs l
        LEFT JOIN users u ON u.id = l.created_by
        ORDER BY l.id DESC
        LIMIT 100`);
      const totalBytes = rows.reduce((s, x) => s + (x.size_bytes || 0), 0);
      return {
        items: rows.map(shapeFirmware),
        logs,
        chips: CHIPS,
        max_bytes: MAX_BIN_BYTES,
        stats: {
          count: rows.length,
          ota_count: rows.filter((x) => x.ota_enabled && x.ota_token_hash).length,
          total_bytes: totalBytes,
          flash_ok: logs.filter((x) => x.status === 'ok').length,
          flash_err: logs.filter((x) => x.status === 'error').length,
        },
      };
    });

    r.post('/api/adm/firmware', ADM, (q) => {
      const name = String(q.body.name || '').trim();
      const version = String(q.body.version || '').trim();
      const chip = String(q.body.chip || 'esp32').trim().toLowerCase();
      const notes = String(q.body.notes || '').trim().slice(0, 1000);
      const otaEnabled = !!q.body.ota_enabled;
      if (!name || name.length > 100) fail(400, 'Tên firmware phải từ 1 đến 100 ký tự', { field: 'name' });
      if (!version || version.length > 40) fail(400, 'Phiên bản phải từ 1 đến 40 ký tự', { field: 'version' });
      if (!Object.hasOwn(CHIPS, chip)) fail(400, 'Loại chip không hợp lệ', { field: 'chip' });

      const defaultOffset = chip === 'esp8266' ? '0x0' : '0x10000';
      const offset = normalizeOffset(q.body.offset, defaultOffset);
      if (!offset) fail(400, 'Địa chỉ offset không hợp lệ (ví dụ: 0x0, 0x1000, 0x10000)', { field: 'offset' });

      const rawFilename = String(q.body.filename || 'firmware.bin').trim();
      if (!rawFilename.toLowerCase().endsWith('.bin')) fail(400, 'Chỉ chấp nhận tệp firmware định dạng .bin', { field: 'file' });
      const filename = sanitizeFilename(rawFilename);

      const buf = decodeBase64Strict(q.body.content_base64);
      if (!buf) fail(400, 'Nội dung tệp firmware không hợp lệ hoặc đang rỗng', { field: 'file' });
      if (buf.length > MAX_BIN_BYTES) fail(413, `Tệp firmware vượt quá giới hạn ${Math.round(MAX_BIN_BYTES / (1024 * 1024))} MB`, { field: 'file' });

      const sha = sha256Hex(buf);
      const storedName = `fw-${stamp()}-${crypto.randomBytes(4).toString('hex')}.bin`;
      const dir = ensureFirmwareDir();
      const full = path.join(dir, storedName);

      let otaToken = null, otaHash = null, otaPrefix = null;
      if (otaEnabled) {
        otaToken = crypto.randomBytes(24).toString('base64url');
        otaHash = sha256Hex(Buffer.from(otaToken, 'utf8'));
        otaPrefix = otaToken.slice(0, 8);
      }

      fs.writeFileSync(full, buf, { mode: 0o600 });
      let id;
      try {
        id = db.run(`
          INSERT INTO adm_firmwares(name, chip, version, offset, filename, stored_name, size_bytes, sha256, notes, ota_enabled, ota_token_hash, ota_token_prefix, created_by)
          VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        name, chip, version, offset, filename, storedName, buf.length, sha, notes, otaEnabled ? 1 : 0, otaHash, otaPrefix, q.user.id).id;
      } catch (e) {
        try { fs.rmSync(full, { force: true }); } catch { /* ignore */ }
        throw e;
      }

      q.audit('firmware_upload', 'firmware', id, { name, chip, version, offset, size_bytes: buf.length, sha256: sha, ota_enabled: otaEnabled });
      const item = shapeFirmware(getRow(id));
      return otaToken
        ? { item, ota_token: otaToken, ota_url: buildOtaUrl(q, id, otaToken), ota_check_url: buildOtaUrl(q, id, otaToken) + '&check=1' }
        : { item };
    }, { maxBody: MAX_BODY_BYTES });

    r.put('/api/adm/firmware/:id', ADM, (q) => {
      const id = Number(q.params.id);
      const cur = getRow(id);
      const name = q.body.name !== undefined ? String(q.body.name).trim() : cur.name;
      const version = q.body.version !== undefined ? String(q.body.version).trim() : cur.version;
      const chip = q.body.chip !== undefined ? String(q.body.chip).trim().toLowerCase() : cur.chip;
      const notes = q.body.notes !== undefined ? String(q.body.notes).trim().slice(0, 1000) : (cur.notes || '');
      const offset = q.body.offset !== undefined ? normalizeOffset(q.body.offset, cur.offset) : cur.offset;
      const otaEnabled = q.body.ota_enabled !== undefined ? (q.body.ota_enabled ? 1 : 0) : cur.ota_enabled;

      if (!name || name.length > 100) fail(400, 'Tên firmware phải từ 1 đến 100 ký tự', { field: 'name' });
      if (!version || version.length > 40) fail(400, 'Phiên bản phải từ 1 đến 40 ký tự', { field: 'version' });
      if (!Object.hasOwn(CHIPS, chip)) fail(400, 'Loại chip không hợp lệ', { field: 'chip' });
      if (!offset) fail(400, 'Địa chỉ offset không hợp lệ', { field: 'offset' });

      db.run('UPDATE adm_firmwares SET name = ?, chip = ?, version = ?, offset = ?, notes = ?, ota_enabled = ? WHERE id = ?',
        name, chip, version, offset, notes, otaEnabled, id);
      q.audit('firmware_update', 'firmware', id, { name, chip, version, offset, ota_enabled: !!otaEnabled });
      return { item: shapeFirmware(getRow(id)) };
    });

    r.post('/api/adm/firmware/:id/ota-token', ADM, (q) => {
      const id = Number(q.params.id);
      getRow(id);
      const token = crypto.randomBytes(24).toString('base64url');
      const hash = sha256Hex(Buffer.from(token, 'utf8'));
      const prefix = token.slice(0, 8);
      db.run('UPDATE adm_firmwares SET ota_enabled = 1, ota_token_hash = ?, ota_token_prefix = ? WHERE id = ?', hash, prefix, id);
      q.audit('firmware_ota_token', 'firmware', id, { token_prefix: prefix });
      const otaUrl = buildOtaUrl(q, id, token);
      return {
        item: shapeFirmware(getRow(id)),
        ota_token: token,
        ota_url: otaUrl,
        ota_check_url: otaUrl + '&check=1',
      };
    });

    r.get('/api/adm/firmware/:id/download', ADM, (q) => {
      const row = getRow(q.params.id);
      const full = resolveStoredPath(row.stored_name);
      if (!fs.existsSync(full)) fail(404, 'Tệp firmware không còn trên đĩa');
      const buf = fs.readFileSync(full);
      q.audit('firmware_download', 'firmware', row.id, { filename: row.filename, sha256: row.sha256 });
      return q.file(buf, 'application/octet-stream', row.filename);
    });

    r.del('/api/adm/firmware/:id', ADM, (q) => {
      const row = getRow(q.params.id);
      const full = resolveStoredPath(row.stored_name);
      db.run('DELETE FROM adm_firmwares WHERE id = ?', row.id);
      try { fs.rmSync(full, { force: true }); } catch { /* ignore */ }
      q.audit('firmware_delete', 'firmware', row.id, { name: row.name, version: row.version, filename: row.filename });
      return { ok: true };
    });

    r.get('/api/adm/firmware/logs', ADM, () => {
      return db.all(`
        SELECT l.*, u.full_name AS created_by_name
        FROM adm_firmware_logs l
        LEFT JOIN users u ON u.id = l.created_by
        ORDER BY l.id DESC
        LIMIT 100`);
    });

    r.post('/api/adm/firmware/logs', ADM, (q) => {
      const rawId = q.body.firmware_id;
      const fwId = rawId !== null && rawId !== undefined && rawId !== '' ? Number(rawId) : null;
      let fw = null;
      if (fwId !== null) {
        if (!Number.isInteger(fwId) || fwId <= 0) fail(400, 'Mã firmware không hợp lệ');
        fw = db.get('SELECT id, name FROM adm_firmwares WHERE id = ?', fwId) || null;
      }
      const status = q.body.status === 'error' ? 'error' : 'ok';
      const source = q.body.source === 'library' ? 'library' : 'local';
      const chip = String(q.body.chip || '').trim().slice(0, 40) || null;
      const offset = String(q.body.offset || '').trim().slice(0, 20) || null;
      const baud = Number(q.body.baudrate);
      const baudrate = VALID_BAUDS.has(baud) ? baud : null;
      const sizeBytes = Number.isFinite(Number(q.body.size_bytes)) && Number(q.body.size_bytes) >= 0 ? Math.round(Number(q.body.size_bytes)) : null;
      const durationMs = Number.isFinite(Number(q.body.duration_ms)) && Number(q.body.duration_ms) >= 0 ? Math.round(Number(q.body.duration_ms)) : null;
      const sha = /^[0-9a-f]{64}$/i.test(String(q.body.sha256 || '')) ? String(q.body.sha256).toLowerCase() : null;
      const message = String(q.body.message || '').trim().slice(0, 500) || null;
      const fwName = String(q.body.firmware_name || fw?.name || '').trim().slice(0, 120) || null;

      const id = db.run(`
        INSERT INTO adm_firmware_logs(firmware_id, firmware_name, chip, offset, baudrate, source, status, size_bytes, sha256, duration_ms, message, created_by)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
      fw ? fw.id : null, fwName, chip, offset, baudrate, source, status, sizeBytes, sha, durationMs, message, q.user.id).id;

      if (fw && status === 'ok') {
        db.run('UPDATE adm_firmwares SET last_flash_at = ? WHERE id = ?', new Date().toISOString(), fw.id);
      }
      q.audit('firmware_flash', 'firmware', fw ? fw.id : 'local', { status, source, chip, offset, baudrate, duration_ms: durationMs });
      return { ok: true, id };
    });

    // Endpoint OTA công khai (có khóa bằng token bí mật) để thiết bị ESP32/ESP8266 tự kiểm tra & tải bản cập nhật.
    r.get('/api/public/firmware/:id/ota', r.PUBLIC, (q) => {
      const id = Number(q.params.id);
      const token = String(q.query.token || '').trim();
      if (!Number.isInteger(id) || id <= 0 || !token) fail(404, 'Không tìm thấy firmware');
      const row = db.get('SELECT * FROM adm_firmwares WHERE id = ? AND ota_enabled = 1 AND ota_token_hash IS NOT NULL', id);
      if (!row) fail(404, 'Không tìm thấy firmware');
      const hash = sha256Hex(Buffer.from(token, 'utf8'));
      if (!safeEqualHex(hash, row.ota_token_hash)) fail(404, 'Không tìm thấy firmware');

      if (q.query.check === '1') {
        return {
          id: row.id,
          name: row.name,
          chip: row.chip,
          version: row.version,
          offset: row.offset,
          size_bytes: row.size_bytes,
          sha256: row.sha256,
        };
      }
      const full = resolveStoredPath(row.stored_name);
      if (!fs.existsSync(full)) fail(404, 'Tệp firmware không còn trên đĩa');
      const buf = fs.readFileSync(full);
      db.run('UPDATE adm_firmwares SET downloads = downloads + 1 WHERE id = ?', row.id);
      q.audit('firmware_ota_download', 'firmware', row.id, { version: row.version, chip: row.chip });
      return q.file(buf, 'application/octet-stream', row.filename);
    });

    // ===== Hồ sơ cấu hình phần cứng Kiosk (đa board / màn hình / cảm ứng / chân GPIO) =====
    const shapeProfile = (row) => {
      let config = {};
      try { config = JSON.parse(row.config_json || '{}'); } catch { config = {}; }
      return {
        id: row.id,
        name: row.name,
        board: row.board,
        display: row.display,
        touch: row.touch,
        config,
        notes: row.notes || '',
        created_by: row.created_by ?? null,
        created_by_name: row.created_by_name || null,
        updated_at: row.updated_at,
        created_at: row.created_at,
      };
    };

    r.get('/api/adm/firmware/profiles', ADM, () => {
      const rows = db.all(`
        SELECT p.*, u.full_name AS created_by_name
        FROM adm_kiosk_profiles p
        LEFT JOIN users u ON u.id = p.created_by
        ORDER BY p.id DESC`);
      return rows.map(shapeProfile);
    });

    r.post('/api/adm/firmware/profiles', ADM, (q) => {
      const name = String(q.body.name || '').trim();
      const board = String(q.body.board || 'esp32s3_aizawa').trim().slice(0, 60);
      const display = String(q.body.display || 'st7789_240x320').trim().slice(0, 60);
      const touch = String(q.body.touch || 'none').trim().slice(0, 60);
      const notes = String(q.body.notes || '').trim().slice(0, 500);
      const cfg = q.body.config;
      if (!name || name.length > 100) fail(400, 'Tên hồ sơ phải từ 1 đến 100 ký tự', { field: 'name' });
      if (!cfg || typeof cfg !== 'object' || Array.isArray(cfg)) fail(400, 'Cấu hình hồ sơ không hợp lệ');
      const json = JSON.stringify(cfg);
      const jsonBytes = Buffer.byteLength(json, 'utf8');
      const kioskLim = getKioskCodeLimits(q.tenant);
      const maxProfileBytes = Math.max(256 * 1024, kioskLim.bytes);
      if (jsonBytes > maxProfileBytes) fail(413, kioskCodeLimitError('Dữ liệu cấu hình hồ sơ Kiosk', jsonBytes, kioskLim));

      const id = db.run(`
        INSERT INTO adm_kiosk_profiles(name, board, display, touch, config_json, notes, created_by, updated_at)
        VALUES (?,?,?,?,?,?,?,CURRENT_TIMESTAMP)`,
      name, board, display, touch, json, notes, q.user.id).id;
      q.audit('kiosk_profile_create', 'kiosk_profile', id, { name, board, display, touch });
      const row = db.get('SELECT p.*, u.full_name AS created_by_name FROM adm_kiosk_profiles p LEFT JOIN users u ON u.id = p.created_by WHERE p.id = ?', id);
      return { item: shapeProfile(row) };
    }, { maxBody: MAX_BODY_BYTES });

    r.put('/api/adm/firmware/profiles/:id', ADM, (q) => {
      const id = Number(q.params.id);
      const cur = db.get('SELECT * FROM adm_kiosk_profiles WHERE id = ?', id) || fail(404, 'Không tìm thấy hồ sơ cấu hình');
      const name = q.body.name !== undefined ? String(q.body.name).trim() : cur.name;
      const board = q.body.board !== undefined ? String(q.body.board).trim().slice(0, 60) : cur.board;
      const display = q.body.display !== undefined ? String(q.body.display).trim().slice(0, 60) : cur.display;
      const touch = q.body.touch !== undefined ? String(q.body.touch).trim().slice(0, 60) : cur.touch;
      const notes = q.body.notes !== undefined ? String(q.body.notes).trim().slice(0, 500) : (cur.notes || '');
      let json = cur.config_json;
      if (q.body.config !== undefined) {
        if (!q.body.config || typeof q.body.config !== 'object' || Array.isArray(q.body.config)) fail(400, 'Cấu hình hồ sơ không hợp lệ');
        json = JSON.stringify(q.body.config);
        const jsonBytes = Buffer.byteLength(json, 'utf8');
        const kioskLim = getKioskCodeLimits(q.tenant);
        const maxProfileBytes = Math.max(256 * 1024, kioskLim.bytes);
        if (jsonBytes > maxProfileBytes) fail(413, kioskCodeLimitError('Dữ liệu cấu hình hồ sơ Kiosk', jsonBytes, kioskLim));
      }
      if (!name || name.length > 100) fail(400, 'Tên hồ sơ phải từ 1 đến 100 ký tự', { field: 'name' });

      db.run(`UPDATE adm_kiosk_profiles SET name = ?, board = ?, display = ?, touch = ?, config_json = ?, notes = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
        name, board, display, touch, json, notes, id);
      q.audit('kiosk_profile_update', 'kiosk_profile', id, { name, board, display, touch });
      const row = db.get('SELECT p.*, u.full_name AS created_by_name FROM adm_kiosk_profiles p LEFT JOIN users u ON u.id = p.created_by WHERE p.id = ?', id);
      return { item: shapeProfile(row) };
    }, { maxBody: MAX_BODY_BYTES });

    r.del('/api/adm/firmware/profiles/:id', ADM, (q) => {
      const id = Number(q.params.id);
      const cur = db.get('SELECT id, name FROM adm_kiosk_profiles WHERE id = ?', id) || fail(404, 'Không tìm thấy hồ sơ cấu hình');
      db.run('DELETE FROM adm_kiosk_profiles WHERE id = ?', id);
      q.audit('kiosk_profile_delete', 'kiosk_profile', id, { name: cur.name });
      return { ok: true };
    });

    const triggerBuild = (q, opts = {}) => {
      const tc = cachedToolchain();
      if (!tc.found) fail(400, 'Máy chủ chưa cài PlatformIO (pio). Hãy cài PlatformIO Core hoặc đặt biến môi trường PIO_PATH.');
      if (builder.isBusy()) fail(409, 'Đang có một tiến trình build khác đang chạy. Vui lòng chờ hoàn tất hoặc hủy trước.');

      const name = String(opts.name ?? q.body.name ?? '').trim();
      const version = String(opts.version ?? q.body.version ?? '1.0.0').trim();
      const notes = String(opts.notes ?? q.body.notes ?? '').trim().slice(0, 1000);
      const boardId = String(opts.board_id ?? q.body.board_id ?? 'esp32_devkit').trim();
      const displayId = String(opts.display_id ?? q.body.display_id ?? 'st7789_240x320').trim();
      const touchId = String(opts.touch_id ?? q.body.touch_id ?? 'none').trim();
      const chip = String(opts.chip ?? q.body.chip ?? 'esp32').trim().toLowerCase();
      const useMcp23017 = !!(opts.use_mcp23017 ?? q.body.use_mcp23017);
      const serialBaud = Number(opts.serial_baud ?? q.body.serial_baud) || 115200;
      const otaEnabled = !!(opts.ota_enabled ?? q.body.ota_enabled);
      const configH = String(opts.config_h ?? q.body.config_h ?? '');
      const mainCpp = String(opts.main_cpp ?? q.body.main_cpp ?? '');
      const platformioIni = String(opts.platformio_ini ?? q.body.platformio_ini ?? '');
      const requireConfigH = opts.requireConfigH !== false;

      const kioskLim = getKioskCodeLimits(q.tenant);
      const maxConfigBytes = Math.max(256 * 1024, kioskLim.bytes);
      if (!name || name.length > 100) fail(400, 'Tên firmware phải từ 1 đến 100 ký tự', { field: 'name' });
      if (!version || version.length > 40) fail(400, 'Phiên bản phải từ 1 đến 40 ký tự', { field: 'version' });
      if ((requireConfigH && !configH) || configH.includes('\0')) fail(400, 'Nội dung config.h không hợp lệ');
      if (Buffer.byteLength(configH, 'utf8') > maxConfigBytes) fail(413, kioskCodeLimitError('config.h', Buffer.byteLength(configH, 'utf8'), kioskLim));
      if (!mainCpp || mainCpp.includes('\0')) fail(400, 'Nội dung mã nguồn .ino/.cpp không hợp lệ');
      if (Buffer.byteLength(mainCpp, 'utf8') > kioskLim.bytes) fail(413, kioskCodeLimitError('Mã nguồn .ino/.cpp', Buffer.byteLength(mainCpp, 'utf8'), kioskLim));
      if (platformioIni.length > 32000 || platformioIni.includes('\0')) fail(400, 'Nội dung platformio.ini không hợp lệ');

      const buildRoot = path.join(ensureFirmwareDir(), '.build');
      const jobId = `bld-${stamp()}-${crypto.randomBytes(3).toString('hex')}`;
      const userId = q.user.id;
      const auditReq = { headers: { ...q.headers }, tenant: q.tenant };
      const auditFn = q.audit;

      const started = builder.startBuild({
        id: jobId,
        buildRoot,
        pioPath: tc.path,
        name,
        version,
        boardId,
        displayId,
        touchId,
        useMcp23017,
        serialBaud,
        chip,
        configH,
        mainCpp,
        platformioIni,
        onSuccess: (binBuf, meta) => {
          const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'kiosk';
          const saveBinary = ({ buf, labelName, filenameRaw, offsetStr, noteText, enableOta }) => {
            const sha = sha256Hex(buf);
            const storedName = `fw-${stamp()}-${crypto.randomBytes(4).toString('hex')}.bin`;
            const filename = sanitizeFilename(filenameRaw);
            const full = path.join(ensureFirmwareDir(), storedName);
            let otaToken = null, otaHash = null, otaPrefix = null;
            if (enableOta) {
              otaToken = crypto.randomBytes(24).toString('base64url');
              otaHash = sha256Hex(Buffer.from(otaToken, 'utf8'));
              otaPrefix = otaToken.slice(0, 8);
            }
            fs.writeFileSync(full, buf, { mode: 0o600 });
            let id;
            try {
              id = db.run(`
                INSERT INTO adm_firmwares(name, chip, version, offset, filename, stored_name, size_bytes, sha256, notes, ota_enabled, ota_token_hash, ota_token_prefix, created_by)
                VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
              labelName, meta.chip, version, offsetStr, filename, storedName, buf.length, sha, noteText, enableOta ? 1 : 0, otaHash, otaPrefix, userId).id;
            } catch (e) {
              try { fs.rmSync(full, { force: true }); } catch { /* ignore */ }
              throw e;
            }
            auditFn('firmware_build', 'firmware', id, { name: labelName, chip: meta.chip, version, offset: offsetStr, board_id: boardId, size_bytes: buf.length, sha256: sha, ota_enabled: !!enableOta });
            return { item: shapeFirmware(getRow(id)), otaToken };
          };

          const baseNote = notes || `Build tự động (${boardId} / ${displayId} / ${touchId})`;
          const appRes = saveBinary({
            buf: binBuf,
            labelName: meta.merged ? `${name} (App/OTA)` : name,
            filenameRaw: meta.merged ? `${slug}-${meta.chip}-v${version}-app.bin` : `${slug}-${meta.chip}-v${version}.bin`,
            offsetStr: meta.offset,
            noteText: meta.merged ? `${baseNote} — Chỉ phân vùng app (${meta.offset}), dùng cho OTA.` : baseNote,
            enableOta: otaEnabled,
          });

          let fullItem = null;
          if (meta.merged?.buf) {
            const partsDesc = meta.merged.parts.map((p) => `${p.name}@${p.offset}`).join(' + ');
            const fullRes = saveBinary({
              buf: meta.merged.buf,
              labelName: `${name} (Full 0x0)`,
              filenameRaw: `${slug}-${meta.chip}-v${version}-full.bin`,
              offsetStr: '0x0',
              noteText: `${baseNote} — Gộp đủ: ${partsDesc}. Nạp 1 tệp duy nhất tại offset 0x0.`,
              enableOta: false,
            });
            fullItem = fullRes.item;
          }

          // Ưu tiên bản Full 0x0 làm bản mặc định khi bấm "Nạp USB ngay", còn OTA URL luôn trỏ tới bản App 0x10000
          const primaryItem = fullItem || appRes.item;
          const out = {
            item: primaryItem,
            app_item: appRes.item,
            full_item: fullItem,
            merged_parts: meta.merged?.parts || null,
          };
          if (appRes.otaToken) {
            out.ota_token = appRes.otaToken;
            out.ota_url = buildOtaUrl(auditReq, appRes.item.id, appRes.otaToken);
            out.ota_check_url = out.ota_url + '&check=1';
          }
          return out;
        },
        onError: (job) => {
          auditFn('firmware_build_failed', 'firmware', job.id, { name, version, board_id: boardId, error: job.error });
        },
      });

      if (started.busy) fail(409, 'Đang có một tiến trình build khác đang chạy.');
      if (started.invalid) fail(400, started.error || 'platformio.ini không hợp lệ');
      return { ok: true, job: started.job, toolchain: tc };
    };

    // Cho phép module khác (vd: /ide) dùng chung bộ biên dịch & thư viện firmware
    ctx.services.firmware = {
      triggerBuild,
      getBuildStatus: () => ({ toolchain: cachedToolchain(), job: builder.getJob() }),
      cancelBuild: () => ({ ok: builder.cancel(), job: builder.getJob() }),
      getDownload: (id) => {
        const row = getRow(id);
        const full = resolveStoredPath(row.stored_name);
        if (!fs.existsSync(full)) fail(404, 'Tệp firmware không còn trên đĩa');
        return { row, buf: fs.readFileSync(full) };
      },
    };

    // ===== Biên dịch firmware .bin tại chỗ (PlatformIO) & tự động lưu vào Thư viện =====
    r.get('/api/adm/firmware/build/status', ADM, () => {
      return {
        toolchain: cachedToolchain(),
        job: builder.getJob(),
      };
    });

    r.post('/api/adm/firmware/build/cancel', BUILD, () => {
      const ok = builder.cancel();
      return { ok, job: builder.getJob() };
    });

    r.post('/api/adm/firmware/build', BUILD, (q) => triggerBuild(q), { maxBody: MAX_BODY_BYTES });
  },
};
