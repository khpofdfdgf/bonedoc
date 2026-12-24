// Phiên đăng nhập của nhân viên: danh sách / đăng xuất từng phiên, cảnh báo đăng nhập từ thiết bị mới, đăng nhập máy tính bằng mã QR.
// Mọi trạng thái nằm trong CSDL của phòng khám (bảng sessions, login_devices, login_alerts, qr_logins): không có Map trong bộ nhớ,
// để chạy nhiều tiến trình vẫn đúng. Route đăng nhập có sẵn (core/accounts.js) không đổi: chỉ gọi afterLogin() sau khi cấp phiên.
//
// CẢNH BÁO THIẾT BỊ LẠ: thiết bị = họ User-Agent (trình duyệt + hệ điều hành, hoặc App Windows / Android) + dải mạng thô (IPv4 /24, IPv6 /48),
// lưu dạng băm (HMAC bằng khóa phòng khám). Đăng nhập thành công từ thiết bị chưa thấy trong 90 ngày thì báo. Lần đăng nhập đầu tiên của
// tài khoản (chưa có thiết bị nào) không báo. Tắt bằng cài đặt security.login_alert = 0. Báo lỗi không bao giờ làm hỏng đăng nhập.
//
// ĐĂNG NHẬP BẰNG MÃ QR: máy tính xin mã (POST /api/auth/qr/start, gắn với trình duyệt bằng cookie qrn), hiện QR; điện thoại đã đăng nhập
// quét -> /qr/inspect (xem máy nào) -> /qr/approve; máy tính hỏi /qr/poll mỗi ~2 giây, khi đã duyệt thì nhận phiên MỘT lần. Mã sống 60 giây.
// Tắt bằng cài đặt security.qr_login = 0.
const { describeUa, maskIp, netOf, vnTime, NEW_DEVICE_DAYS } = require('./device');
const { ipBucket } = require('./ipbucket');
const QR = require('./qr');

const QR_TTL_SEC = 60, QR_GRACE_SEC = 30, QR_POLL_MS = 2000;
const QR_PREFIX = 'bonedoc-login:';
// Route nhân viên (kể cả đối tác với danh sách phiên) được phép khi phòng khám chỉ đọc / chưa ký DPA: đăng xuất là quyền cơ bản.
const SESSION_PATHS = ['/api/auth/sessions', '/api/auth/sessions/revoke', '/api/auth/sessions/revoke-others', '/api/auth/sessions/alerts/read',
  '/api/auth/qr/start', '/api/auth/qr/poll', '/api/auth/qr/inspect', '/api/auth/qr/approve', '/api/auth/qr/deny'];

const toIso = (v) => { if (!v) return null; const s = String(v); return /T|Z$/.test(s) ? s : new Date(s.replace(' ', 'T') + 'Z').toISOString(); };

function createSessions({ db, C, fail, ANY, PUBLIC, audit, getTenant, getPlatform, getServices, idleMinutes, getNewSession, log = console.log }) {
  // ---------- CSDL ----------
  function migrate() {
    for (const [col, ddl] of [['ua', 'TEXT'], ['device', 'TEXT'], ['via', 'TEXT']]) if (!db.hasColumn('sessions', col)) db.exec(`ALTER TABLE sessions ADD COLUMN ${col} ${ddl}`);
    db.exec(`
    CREATE TABLE IF NOT EXISTS login_devices(
      user_id INTEGER NOT NULL, dev_hash TEXT NOT NULL, first_seen TEXT NOT NULL, last_seen TEXT NOT NULL, PRIMARY KEY (user_id, dev_hash));
    CREATE TABLE IF NOT EXISTS login_alerts(
      id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, at TEXT NOT NULL, device TEXT, network TEXT, via TEXT, emailed INTEGER DEFAULT 0, read_at TEXT);
    CREATE INDEX IF NOT EXISTS ix_login_alerts_user ON login_alerts(user_id, id);
    CREATE TABLE IF NOT EXISTS qr_logins(
      id TEXT PRIMARY KEY, token_hash TEXT UNIQUE NOT NULL, nonce_hash TEXT NOT NULL, created_at TEXT NOT NULL, expires_at TEXT NOT NULL,
      ip TEXT, ua TEXT, device TEXT, status TEXT NOT NULL DEFAULT 'pending', user_id INTEGER, scanned_at TEXT, decided_at TEXT, used_at TEXT);
    CREATE INDEX IF NOT EXISTS ix_qr_logins_ip ON qr_logins(ip, created_at);
    `);
    // session_hash: phiên vừa đăng nhập gây ra cảnh báo. Chính phiên đó không hiện cảnh báo (người dùng vừa tự đăng nhập ở đây);
    // các phiên khác (máy cũ) mới hiện, để chủ tài khoản thấy có người vào từ thiết bị lạ.
    if (!db.hasColumn('login_alerts', 'session_hash')) db.exec('ALTER TABLE login_alerts ADD COLUMN session_hash TEXT');
  }
  // Số cảnh báo chưa xem, không tính cảnh báo do chính phiên này gây ra.
  const unreadFor = (userId, tokenHash) => db.get('SELECT COUNT(*) n FROM login_alerts WHERE user_id = ? AND read_at IS NULL AND (session_hash IS NULL OR session_hash <> ?)',
    userId, tokenHash || '').n;
  const setting = (k) => db.get('SELECT value FROM settings WHERE key = ?', k)?.value;
  const settingOn = (k) => setting(k) !== '0';   // mặc định bật

  // ---------- Phiên còn sống ----------
  const liveArgs = () => { const now = new Date(); return [now.toISOString(), new Date(now - idleMinutes * 60e3).toISOString()]; };
  const LIVE = 'expires_at > ? AND (last_seen IS NULL OR last_seen > ?)';
  const sessionsOf = (userId) => db.all(`SELECT token_hash, created_at, expires_at, ip, last_seen, ua, device, via FROM sessions WHERE user_id = ? AND ${LIVE}
    ORDER BY COALESCE(last_seen, created_at) DESC`, userId, ...liveArgs());
  // Số phiên còn sống của nhiều tài khoản (trang Quản trị > Tài khoản).
  function countByUser() {
    const m = {};
    for (const x of db.all(`SELECT user_id, COUNT(*) n FROM sessions WHERE ${LIVE} GROUP BY user_id`, ...liveArgs())) m[x.user_id] = x.n;
    return m;
  }
  const deviceOf = (s) => s.device || describeUa(s.ua).label;
  const view = (s, currentHash) => ({ id: s.token_hash.slice(0, 16), device: deviceOf(s), ip: maskIp(s.ip), created_at: toIso(s.created_at), last_seen: toIso(s.last_seen || s.created_at),
    via: s.via || 'password', current: s.token_hash === currentHash });
  const alertsOf = (userId, limit = 10) => db.all('SELECT id, at, device, network, via, emailed, read_at FROM login_alerts WHERE user_id = ? ORDER BY id DESC LIMIT ?', userId, limit);

  // ---------- Cảnh báo thiết bị lạ ----------
  const ORIGIN = /^https:\/\/[A-Za-z0-9.-]+(:\d{1,5})?$/;
  const link = () => {
    const origin = [setting('reception.public_url'), process.env.PUBLIC_URL].map((x) => String(x || '').trim().replace(/\/+$/, '')).find((x) => ORIGIN.test(x)) ?? '';
    return `${origin}/quan-ly#phien-dang-nhap`;
  };
  // Gọi sau khi cấp phiên đăng nhập. dev = describeUa(UA). Không ném lỗi: đăng nhập không bao giờ hỏng vì cảnh báo.
  function afterLogin(q, userId, dev, via = 'password', sessionHash = null) {
    try {
      const now = new Date(), nowIso = now.toISOString();
      const dh = C.blindHash(`dev|${userId}|${dev.family}|${netOf(q.ip)}`);
      const hadAny = db.get('SELECT 1 FROM login_devices WHERE user_id = ? LIMIT 1', userId);
      const known = db.get('SELECT last_seen FROM login_devices WHERE user_id = ? AND dev_hash = ?', userId, dh);
      db.run('INSERT INTO login_devices(user_id, dev_hash, first_seen, last_seen) VALUES (?,?,?,?) ON CONFLICT(user_id, dev_hash) DO UPDATE SET last_seen = excluded.last_seen',
        userId, dh, nowIso, nowIso);
      db.run('DELETE FROM login_devices WHERE last_seen < ?', new Date(now - 365 * 864e5).toISOString());
      const isNew = !!hadAny && (!known || known.last_seen < new Date(now - NEW_DEVICE_DAYS * 864e5).toISOString());
      if (!isNew || !settingOn('security.login_alert')) return null;
      const u = db.get('SELECT id, username, full_name, email, kind FROM users WHERE id = ?', userId);
      if (!u) return null;
      const network = maskIp(q.ip);
      let emailed = 0;
      const mail = getPlatform()?.services?.email;
      if (mail && u.email) {
        try {
          mail.send({ to: u.email, template: 'login_alert', vars: { clinic: getTenant()?.name || setting('clinic.name') || 'Phòng khám', time: vnTime(now), device: dev.label, network, link: link() } },
            { tenant: getTenant()?.code ?? getPlatform()?.code, ref: `login_alert:${userId}` });
          emailed = 1;
        } catch { /* cổng email chưa cấu hình / quá hạn mức: vẫn có cảnh báo trong phần mềm */ }
      }
      const { id } = db.run('INSERT INTO login_alerts(user_id, at, device, network, via, emailed, session_hash) VALUES (?,?,?,?,?,?,?)', userId, nowIso, dev.label, network, via, emailed, sessionHash);
      audit(u, q.ip)('login_new_device', 'user', userId, { device: dev.label, network, via, emailed: !!emailed });
      try { Promise.resolve(getServices().push?.toUsers?.([userId], { kind: 'login_alert', title: 'Đăng nhập từ thiết bị mới', body: `${dev.label}, mạng ${network}`, ref: '#me_sessions' })).catch(() => {}); } catch { /* không có thông báo đẩy */ }
      return id;
    } catch (e) { log('[phiên] cảnh báo thiết bị lạ lỗi:', e.message); return null; }
  }

  // ---------- Route ----------
  function registerRoutes(r) {
    // Phiên của chính mình + cảnh báo đăng nhập gần đây.
    r.get('/api/auth/sessions', ANY, (q) => {
      const rows = sessionsOf(q.user.id);
      return { sessions: rows.map((s) => view(s, q.tokenHash)), alerts: alertsOf(q.user.id), unread: unreadFor(q.user.id, q.tokenHash),
        alert_setting: settingOn('security.login_alert') };
    });
    r.post('/api/auth/sessions/revoke', ANY, (q) => {
      const id = String(q.body.id || '').slice(0, 16);
      if (!/^[0-9a-f]{16}$/.test(id)) fail(400, 'Thiếu mã phiên');
      const s = db.get('SELECT token_hash, device, ua FROM sessions WHERE user_id = ? AND substr(token_hash, 1, 16) = ?', q.user.id, id);
      if (!s) fail(404, 'Không thấy phiên này (có thể đã hết hạn)');
      db.run('DELETE FROM sessions WHERE token_hash = ?', s.token_hash);
      q.audit('session_revoke', 'user', q.user.id, { device: deviceOf(s) });
      const current = s.token_hash === q.tokenHash;
      if (current) q.setCookie('');
      return { ok: true, current };
    });
    r.post('/api/auth/sessions/revoke-others', ANY, (q) => {
      const n = db.run('DELETE FROM sessions WHERE user_id = ? AND token_hash <> ?', q.user.id, q.tokenHash).changes;
      q.audit('session_revoke_others', 'user', q.user.id, { count: n });
      return { ok: true, count: n };
    });
    r.post('/api/auth/sessions/alerts/read', ANY, (q) => ({ ok: true, count: db.run('UPDATE login_alerts SET read_at = ? WHERE user_id = ? AND read_at IS NULL', new Date().toISOString(), q.user.id).changes }));

    // Cài đặt của phòng khám: cảnh báo đăng nhập mới, đăng nhập bằng mã QR (mặc định bật).
    r.get('/api/adm/security/login-settings', ['admin'], () => ({ login_alert: settingOn('security.login_alert'), qr_login: settingOn('security.qr_login') }));
    r.post('/api/adm/security/login-settings', ['owner'], (q) => {
      const out = {};
      for (const [k, key] of [['login_alert', 'security.login_alert'], ['qr_login', 'security.qr_login']]) {
        if (q.body[k] === undefined) continue;
        db.run('INSERT OR REPLACE INTO settings(key, value) VALUES (?, ?)', key, q.body[k] ? '1' : '0');
        out[k] = !!q.body[k];
      }
      if (!Object.keys(out).length) fail(400, 'Không có gì để lưu');
      q.audit('login_settings', 'setting', null, out);
      return { ok: true, login_alert: settingOn('security.login_alert'), qr_login: settingOn('security.qr_login') };
    });

    // ---------- Đăng nhập bằng mã QR ----------
    const nowIso = () => new Date().toISOString();
    const needQrOn = () => { if (!settingOn('security.qr_login')) fail(403, 'Phòng khám này đã tắt đăng nhập bằng mã QR. Hãy nhập tên đăng nhập và mật khẩu.'); };
    const qrRow = (token) => db.get('SELECT * FROM qr_logins WHERE token_hash = ?', C.sha256(String(token || '').slice(0, 200)));
    const BAD_CODE = 'Mã không dùng được: đã hết hạn, đã dùng, hoặc của phòng khám khác. Làm mới mã trên máy tính rồi quét lại.';
    // Máy tính xin mã: trả QR + id để hỏi trạng thái. Cookie qrn (HttpOnly, chỉ gửi tới /api/auth/qr) gắn mã với đúng trình duyệt này.
    r.post('/api/auth/qr/start', PUBLIC, (q) => {
      needQrOn();
      const ipk = ipBucket(q.ip) ?? String(q.ip), since = new Date(Date.now() - 600e3).toISOString();
      if (db.get('SELECT COUNT(*) n FROM qr_logins WHERE ip = ? AND created_at > ?', ipk, since).n >= 20) fail(429, 'Xin mã quá nhiều lần. Thử lại sau vài phút.');
      if (db.get('SELECT COUNT(*) n FROM qr_logins WHERE created_at > ?', since).n >= 300) fail(429, 'Hệ thống đang nhận quá nhiều yêu cầu mã QR. Thử lại sau vài phút.');
      db.run('DELETE FROM qr_logins WHERE created_at < ?', new Date(Date.now() - 3600e3).toISOString());
      const id = C.randomToken().slice(0, 22), token = C.randomToken(), nonce = C.randomToken(), dev = describeUa(q.headers?.['user-agent']);
      const exp = new Date(Date.now() + QR_TTL_SEC * 1000).toISOString();
      db.run('INSERT INTO qr_logins(id, token_hash, nonce_hash, created_at, expires_at, ip, ua, device) VALUES (?,?,?,?,?,?,?,?)',
        id, C.sha256(token), C.sha256(nonce), nowIso(), exp, ipk, String(q.headers?.['user-agent'] || '').slice(0, 200), dev.label);
      q.setExtraCookie('qrn', nonce, QR_TTL_SEC + QR_GRACE_SEC + 30, '/api/auth/qr');
      const payload = `${QR_PREFIX}${getTenant()?.code || '-'}:${token}`;
      return { id, payload, qr_svg: QR.svg(payload, 4), expires_at: exp, expires_in: QR_TTL_SEC, interval_ms: QR_POLL_MS, device: dev.label, network: maskIp(q.ip) };
    });
    // Máy tính hỏi trạng thái. Khi điện thoại đã duyệt: cấp phiên MỘT lần (UPDATE có điều kiện nên hai lần hỏi cùng lúc chỉ một lần thành công).
    r.post('/api/auth/qr/poll', PUBLIC, (q) => {
      const id = String(q.body.id || '').slice(0, 40), nonce = q.getCookie('qrn');
      const row = id && nonce ? db.get('SELECT * FROM qr_logins WHERE id = ?', id) : null;
      if (!row || row.nonce_hash !== C.sha256(nonce)) return { status: 'expired' };
      const now = nowIso();
      if (row.status === 'used') return { status: 'expired' };
      if (row.status === 'denied') return { status: 'denied' };
      if (row.status !== 'approved') {
        if (row.expires_at <= now) return { status: 'expired' };
        return { status: row.status === 'scanned' ? 'scanned' : 'pending', expires_in: Math.max(0, Math.round((Date.parse(row.expires_at) - Date.now()) / 1000)) };
      }
      if (new Date(Date.parse(row.expires_at) + QR_GRACE_SEC * 1000).toISOString() <= now) return { status: 'expired' };
      if (!db.run("UPDATE qr_logins SET status = 'used', used_at = ? WHERE id = ? AND status = 'approved'", now, id).changes) return { status: 'expired' };
      const t = getTenant();
      if (t && ['suspended', 'closed'].includes(t.status)) fail(403, 'Phòng khám đang bị tạm khóa trên nền tảng. Liên hệ quản trị hệ thống.');
      const u = db.get("SELECT * FROM users WHERE id = ? AND active = 1 AND kind <> 'partner'", row.user_id);
      if (!u) return { status: 'denied', error: 'Tài khoản không còn dùng được.' };
      if (u.expires_at && u.expires_at <= now) return { status: 'denied', error: 'Tài khoản đã hết hạn sử dụng. Liên hệ quản trị phòng khám.' };
      db.run('UPDATE users SET failed_logins = 0, locked_until = NULL WHERE id = ?', u.id);
      db.run('DELETE FROM sessions WHERE expires_at < ?', now);
      getNewSession()(q, u.id, { login: true, via: 'qr' });
      q.setExtraCookie('qrn', '', 0, '/api/auth/qr');
      audit(u, q.ip)('login', 'user', u.id, { via: 'qr' });
      return { status: 'approved', ok: true, must_change_password: !!u.must_change_password };
    });
    // Điện thoại: xem máy tính nào đang xin đăng nhập (chưa cấp gì).
    const staffOnly = (q) => { if (q.user.kind === 'partner') fail(403, 'Tài khoản đối tác không dùng được đăng nhập bằng mã QR'); };
    const openRow = (token) => {
      const row = qrRow(token), now = nowIso();
      if (!row || !['pending', 'scanned'].includes(row.status) || row.expires_at <= now) fail(404, BAD_CODE);
      return row;
    };
    r.post('/api/auth/qr/inspect', ANY, (q) => {
      staffOnly(q); needQrOn();
      const row = openRow(q.body.token);
      db.run("UPDATE qr_logins SET status = 'scanned', scanned_at = ? WHERE id = ? AND status IN ('pending','scanned')", nowIso(), row.id);
      return { device: row.device || 'Thiết bị không rõ', network: maskIp(row.ip), created_at: row.created_at, expires_at: row.expires_at,
        expires_in: Math.max(0, Math.round((Date.parse(row.expires_at) - Date.now()) / 1000)), same_network: netOf(row.ip) === netOf(q.ip) };
    });
    r.post('/api/auth/qr/approve', ANY, (q) => {
      staffOnly(q); needQrOn();
      const row = openRow(q.body.token);
      if (!db.run("UPDATE qr_logins SET status = 'approved', user_id = ?, decided_at = ? WHERE id = ? AND status IN ('pending','scanned')", q.user.id, nowIso(), row.id).changes) fail(404, BAD_CODE);
      q.audit('qr_login_approve', 'user', q.user.id, { device: row.device, network: maskIp(row.ip) });
      return { ok: true };
    });
    r.post('/api/auth/qr/deny', ANY, (q) => {
      staffOnly(q);
      const row = openRow(q.body.token);
      db.run("UPDATE qr_logins SET status = 'denied', user_id = ?, decided_at = ? WHERE id = ? AND status IN ('pending','scanned')", q.user.id, nowIso(), row.id);
      q.audit('qr_login_deny', 'user', q.user.id, { device: row.device, network: maskIp(row.ip) });
      return { ok: true };
    });
  }

  return { migrate, registerRoutes, afterLogin, countByUser, sessionsOf, view, settingOn, unreadFor };
}

module.exports = { createSessions, SESSION_PATHS, QR_PREFIX, QR_TTL_SEC };
