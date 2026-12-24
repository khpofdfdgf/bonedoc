// Phiên đăng nhập của quản trị nền tảng (/platform): danh sách / đăng xuất từng phiên, cảnh báo đăng nhập từ thiết bị mới.
// Cùng quy tắc với nhân viên phòng khám (core/sessions.js): thiết bị = họ User-Agent + dải mạng thô, lưu dạng băm; 90 ngày chưa thấy thì báo;
// lần đăng nhập đầu tiên không báo; báo trong cổng, kèm email nếu tài khoản có email và cổng email đã cấu hình. Không bao giờ làm hỏng đăng nhập.
const { describeUa, maskIp, netOf, vnTime, NEW_DEVICE_DAYS } = require('./device');

const toIso = (v) => { if (!v) return null; const s = String(v); return /T|Z$/.test(s) ? s : new Date(s.replace(' ', 'T') + 'Z').toISOString(); };

function createPlatformSessions({ pdb, PC, fail, paudit, getServices, idleMin, log = console.log }) {
  function migrate() {
    for (const [col, ddl] of [['ua', 'TEXT'], ['device', 'TEXT']]) if (!pdb.hasColumn('platform_sessions', col)) pdb.exec(`ALTER TABLE platform_sessions ADD COLUMN ${col} ${ddl}`);
    pdb.exec(`
    CREATE TABLE IF NOT EXISTS platform_devices(
      admin_id INTEGER NOT NULL, dev_hash TEXT NOT NULL, first_seen TEXT NOT NULL, last_seen TEXT NOT NULL, PRIMARY KEY (admin_id, dev_hash));
    CREATE TABLE IF NOT EXISTS platform_login_alerts(
      id INTEGER PRIMARY KEY, admin_id INTEGER NOT NULL, at TEXT NOT NULL, device TEXT, network TEXT, emailed INTEGER DEFAULT 0, read_at TEXT);
    `);
    // session_hash: phiên gây ra cảnh báo; chính phiên đó không hiện cảnh báo, các phiên khác mới hiện (giống core/sessions.js).
    if (!pdb.hasColumn('platform_login_alerts', 'session_hash')) pdb.exec('ALTER TABLE platform_login_alerts ADD COLUMN session_hash TEXT');
  }
  const unreadFor = (adminId, tokenHash) => pdb.get('SELECT COUNT(*) n FROM platform_login_alerts WHERE admin_id = ? AND read_at IS NULL AND (session_hash IS NULL OR session_hash <> ?)',
    adminId, tokenHash || '').n;
  const LIVE = 'expires_at > ? AND (last_seen IS NULL OR last_seen > ?)';
  const liveArgs = () => { const now = new Date(); return [now.toISOString(), new Date(now - idleMin * 60e3).toISOString()]; };
  const sessionsOf = (adminId) => pdb.all(`SELECT token_hash, created_at, expires_at, ip, last_seen, ua, device FROM platform_sessions WHERE admin_id = ? AND ${LIVE}
    ORDER BY COALESCE(last_seen, created_at) DESC`, adminId, ...liveArgs());
  const countByAdmin = () => Object.fromEntries(pdb.all(`SELECT admin_id, COUNT(*) n FROM platform_sessions WHERE ${LIVE} GROUP BY admin_id`, ...liveArgs()).map((x) => [x.admin_id, x.n]));
  const deviceOf = (s) => s.device || describeUa(s.ua).label;
  const view = (s, cur) => ({ id: s.token_hash.slice(0, 16), device: deviceOf(s), ip: maskIp(s.ip), created_at: toIso(s.created_at), last_seen: toIso(s.last_seen || s.created_at), current: s.token_hash === cur });

  function afterLogin(q, adminId, dev, sessionHash = null) {
    try {
      const now = new Date(), nowIso = now.toISOString();
      const dh = PC.blindHash(`pdev|${adminId}|${dev.family}|${netOf(q.ip)}`);
      const hadAny = pdb.get('SELECT 1 FROM platform_devices WHERE admin_id = ? LIMIT 1', adminId);
      const known = pdb.get('SELECT last_seen FROM platform_devices WHERE admin_id = ? AND dev_hash = ?', adminId, dh);
      pdb.run('INSERT INTO platform_devices(admin_id, dev_hash, first_seen, last_seen) VALUES (?,?,?,?) ON CONFLICT(admin_id, dev_hash) DO UPDATE SET last_seen = excluded.last_seen', adminId, dh, nowIso, nowIso);
      pdb.run('DELETE FROM platform_devices WHERE last_seen < ?', new Date(now - 365 * 864e5).toISOString());
      if (!hadAny || (known && known.last_seen >= new Date(now - NEW_DEVICE_DAYS * 864e5).toISOString())) return null;
      const a = pdb.get('SELECT id, username, email FROM platform_admins WHERE id = ?', adminId);
      if (!a) return null;
      const network = maskIp(q.ip);
      let emailed = 0;
      const mail = getServices().email;
      if (mail && a.email) {
        try {
          mail.send({ to: a.email, template: 'login_alert', vars: { clinic: 'cổng quản trị nền tảng', time: vnTime(now), device: dev.label, network, link: '/platform#account' } }, { ref: `login_alert:padmin${adminId}` });
          emailed = 1;
        } catch { /* cổng email chưa cấu hình / quá hạn mức: vẫn có cảnh báo trong cổng */ }
      }
      pdb.run('INSERT INTO platform_login_alerts(admin_id, at, device, network, emailed, session_hash) VALUES (?,?,?,?,?,?)', adminId, nowIso, dev.label, network, emailed, sessionHash);
      paudit(a, q.ip, 'login_new_device', null, { device: dev.label, network, emailed: !!emailed });
      return true;
    } catch (e) { log('[phiên nền tảng] cảnh báo thiết bị lạ lỗi:', e.message); return null; }
  }

  function registerRoutes(pr) {
    pr.get('/api/platform/sessions', 'sysadmin', (q) => ({
      sessions: sessionsOf(q.admin.id).map((s) => view(s, q.tokenHash)),
      alerts: pdb.all('SELECT id, at, device, network, emailed, read_at FROM platform_login_alerts WHERE admin_id = ? ORDER BY id DESC LIMIT 10', q.admin.id),
      unread: unreadFor(q.admin.id, q.tokenHash),
    }));
    pr.post('/api/platform/sessions/revoke', 'sysadmin', (q) => {
      const id = String(q.body.id || '').slice(0, 16);
      if (!/^[0-9a-f]{16}$/.test(id)) fail(400, 'Thiếu mã phiên');
      const s = pdb.get('SELECT token_hash, device, ua FROM platform_sessions WHERE admin_id = ? AND substr(token_hash, 1, 16) = ?', q.admin.id, id);
      if (!s) fail(404, 'Không thấy phiên này (có thể đã hết hạn)');
      pdb.run('DELETE FROM platform_sessions WHERE token_hash = ?', s.token_hash);
      paudit(q.admin, q.ip, 'session_revoke', null, { device: deviceOf(s) });
      const current = s.token_hash === q.tokenHash;
      if (current) q.setCookie('');
      return { ok: true, current };
    });
    pr.post('/api/platform/sessions/revoke-others', 'sysadmin', (q) => {
      const n = pdb.run('DELETE FROM platform_sessions WHERE admin_id = ? AND token_hash <> ?', q.admin.id, q.tokenHash).changes;
      paudit(q.admin, q.ip, 'session_revoke_others', null, { count: n });
      return { ok: true, count: n };
    });
    pr.post('/api/platform/sessions/alerts/read', 'sysadmin', (q) => ({ ok: true, count: pdb.run('UPDATE platform_login_alerts SET read_at = ? WHERE admin_id = ? AND read_at IS NULL', new Date().toISOString(), q.admin.id).changes }));
  }
  return { migrate, afterLogin, registerRoutes, countByAdmin, unreadFor };
}

module.exports = { createPlatformSessions };
