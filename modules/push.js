// Thông báo đẩy (Web Push) cho nhân viên: đăng ký thiết bị, gửi tin TRUNG TÍNH, bộ quét nguồn tin của các nhóm app.
// Không có menu. Xem docs/modules/push.md. Mã hóa/gửi: modules/push/webpush.js (dùng chung với nền tảng).
// Tin trên màn hình khóa KHÔNG chứa tên, mã, tuổi, chẩn đoán, tên xét nghiệm/thuốc, kết quả: chỉ "Có việc cần xem". Chi tiết xem sau khi đăng nhập.
// Trạng thái của bộ quét nằm trong closure của từng phòng khám (routes(r, ctx)), không có trạng thái cấp module.
const runtime = require('../core/runtime');
const W = require('./push/webpush');
const { loadSources } = require('./push/loader');

const MAX_SUBS_PER_USER = 10, MAX_FAILS = 5, STALE_MARK_MS = 10 * 60e3, TICK_MS = 15e3, LOG_KEEP_DAYS = 30;
const REF_RE = /^#[A-Za-z0-9_?=&.,%-]{0,120}$/;

function migrate(db) {
  db.exec(`
  CREATE TABLE IF NOT EXISTS push_subs(
    id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, endpoint_hash TEXT NOT NULL UNIQUE,
    endpoint_enc TEXT NOT NULL, p256dh_enc TEXT NOT NULL, auth_enc TEXT NOT NULL,   -- mã hóa bằng ctx.crypto
    ua TEXT, created_at TEXT NOT NULL, last_ok_at TEXT, fail_count INTEGER NOT NULL DEFAULT 0);
  CREATE INDEX IF NOT EXISTS ix_push_subs_user ON push_subs(user_id);
  CREATE TABLE IF NOT EXISTS push_marks(key TEXT PRIMARY KEY, mark INTEGER NOT NULL DEFAULT 0, at TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS push_log(id INTEGER PRIMARY KEY, kind TEXT, user_id INTEGER, at TEXT NOT NULL, status INTEGER);   -- không có nội dung tin
  CREATE INDEX IF NOT EXISTS ix_push_log_at ON push_log(at);`);
}

function routes(r, ctx) {
  const { db, fail } = ctx, Cx = ctx.crypto;
  const now = () => new Date().toISOString();
  const enc = (v) => Cx.encrypt(String(v));
  const dec = (v) => { try { return Cx.decrypt(v); } catch { return null; } };
  const local = () => W.allowLocal();   // máy chủ đẩy giả 127.0.0.1: chỉ khi kiểm thử bật PUSH_ALLOW_LOCAL=1 (và không chạy thật)
  // Băm trên dạng chuẩn của endpoint: cùng một địa chỉ viết khác nhau (chữ hoa, :443) không thành 2 đăng ký.
  const hashOf = (endpoint) => Cx.blindHash(W.canonEndpoint(endpoint, { local: local() }) ?? String(endpoint));

  // ---------- Chuẩn hóa tin: trung tính, ngắn ----------
  const norm = (m = {}) => {
    const kind = /^[a-z0-9_]{1,40}$/.test(String(m.kind)) ? String(m.kind) : 'misc';
    const ref = REF_RE.test(String(m.ref ?? '')) ? String(m.ref) : '';
    return { kind, urgent: !!m.urgent, title: String(m.title || 'Thông báo mới').slice(0, 60), body: String(m.body || 'Có việc cần xem').slice(0, 140), url: '/m/' + ref };
  };

  // ---------- Gửi tới một thiết bị, cập nhật trạng thái ----------
  async function deliver(row, m) {
    const sub = { endpoint: dec(row.endpoint_enc), p256dh: dec(row.p256dh_enc), auth: dec(row.auth_enc) };
    const res = sub.endpoint && sub.p256dh && sub.auth
      ? await W.send(sub, { title: m.title, body: m.body, url: m.url, tag: m.kind }, { urgent: m.urgent, topic: m.kind, ttl: m.urgent ? 3600 : 6 * 3600, local: local() })
      : { status: 0, ok: false, gone: true };
    try {
      db.run('INSERT INTO push_log(kind, user_id, at, status) VALUES (?,?,?,?)', m.kind, row.user_id, now(), res.status);
      if (res.ok) db.run('UPDATE push_subs SET last_ok_at = ?, fail_count = 0 WHERE id = ?', now(), row.id);
      else if (res.gone) db.run('DELETE FROM push_subs WHERE id = ?', row.id);   // 404/410: thiết bị đã hủy đăng ký
      else if (W.deviceFault(res)) {   // lỗi của chính đăng ký này: 5 lần liên tiếp thì tắt
        if (row.fail_count + 1 >= MAX_FAILS) db.run('DELETE FROM push_subs WHERE id = ?', row.id);
        else db.run('UPDATE push_subs SET fail_count = fail_count + 1 WHERE id = ?', row.id);
      } else if (res.status === 401 || res.status === 403) warnOnce('vapid', `máy chủ đẩy từ chối khóa VAPID (${res.status}): kiểm tra PUSH_SUBJECT/PUSH_VAPID_PRIVATE`);
      // mất mạng, 5xx, 429: lỗi tạm thời, giữ đăng ký
    } catch { /* CSDL đã đóng */ }
    return res;
  }
  const SEND_LIMIT = 20;   // tối đa 20 kết nối tới máy chủ đẩy cùng lúc
  // Người nhận đang hoạt động. Tài khoản đối tác chỉ nhận tin theo danh sách người nhận CỤ THỂ (toUsers, nguồn trả users),
  // không bao giờ theo vai trò (vai trò 'partner' gồm mọi loại đối tác): activeSql cho danh sách cụ thể, activeUserSql cho theo vai trò.
  const activeSql = 'u.active = 1 AND (u.expires_at IS NULL OR u.expires_at > ?)';
  const activeUserSql = activeSql + " AND u.kind <> 'partner'";

  // ---------- Dịch vụ cho module khác: ctx.services.push ----------
  async function toUsers(userIds, msg) {
    const ids = [...new Set([].concat(userIds || []).map(Number).filter((n) => Number.isInteger(n) && n > 0))];
    if (!ids.length) return 0;
    const m = norm(msg);
    let rows;
    try { rows = db.all(`SELECT s.* FROM push_subs s JOIN users u ON u.id = s.user_id WHERE ${activeSql} AND s.user_id IN (${ids.map(() => '?').join(',')})`, now(), ...ids); } catch { return 0; }
    const out = await W.mapLimit(rows, SEND_LIMIT, (row) => deliver(row, m));
    return out.filter((x) => x.ok).length;
  }
  // Tin theo vai trò + chi nhánh: vai trò quản lý (phạm vi rộng) nhận theo phạm vi khu vực như API; nhân viên tác nghiệp
  // (tiếp tân, điều dưỡng, KTV, dược sĩ...) chỉ nhận việc của CHÍNH chi nhánh mình (không lộ việc chi nhánh khác cùng khu vực).
  const WIDE_ROLES = new Set(['manager', 'owner', 'admin']);
  const branchMatch = (u, rl, branchId, area, scope) => (rl.some((x) => WIDE_ROLES.has(x)) ? scope().has(branchId, area) : Number(u.branch_id || 1) === Number(branchId) && scope().has(branchId, area));
  // Nhân viên (có đăng ký đẩy, đang hoạt động) theo vai trò + phạm vi chi nhánh. -> mảng id
  function usersByRole(roles, { branchId = null, area = 'patients' } = {}) {
    const want = new Set([].concat(roles || []).map(String));
    if (!want.size) return [];
    let rows;
    try { rows = db.all(`SELECT DISTINCT u.id, u.roles, u.kind, u.branch_id FROM users u JOIN push_subs s ON s.user_id = u.id WHERE ${activeUserSql}`, now()); } catch { return []; }
    const out = [];
    for (const u of rows) {
      let rl = u.roles ? u.roles.split(',').filter(Boolean) : [];
      if (u.kind === 'owner') rl = [...new Set(['owner', 'admin', ...rl])];
      if (!rl.some((x) => want.has(x))) continue;
      if (branchId != null && !branchMatch(u, rl, branchId, area, () => ctx.scopeOf({ ...u, roles: rl }))) continue;
      out.push(u.id);
    }
    return out;
  }
  async function toRoles(roles, msg, o = {}) {
    const except = new Set([].concat(o.except || []).map(Number));
    return toUsers(usersByRole(roles, o).filter((id) => !except.has(id)), msg);
  }
  const publicKey = () => W.vapidKeys().publicKeyB64;

  // ---------- Bộ quét nguồn tin (hợp đồng mục 6.1) ----------
  let sources = null, loadedAt = 0, sourceErrors = 0;
  const lastRun = new Map(), held = new Map(), lastSent = new Map(), warned = new Set();
  let busy = false, lastPurge = 0;
  const warnOnce = (k, what) => { if (warned.has(k)) return; warned.add(k); console.error(`[push] ${k}: ${what}`); };   // chỉ tên nguồn + loại lỗi, không có dữ liệu
  function ensureSources(t) {
    if (sources && !(sourceErrors && t - loadedAt > 60e3)) return;
    const l = loadSources(); sources = l.sources; loadedAt = t; sourceErrors = l.errors.length;
    for (const e of l.errors) warnOnce('nguồn ' + e.file, e.error);
  }
  const hasTables = (s) => s.tables.every((t) => db.get("SELECT 1 AS x FROM sqlite_master WHERE type = 'table' AND name = ?", t));
  const saveMark = (key, mark, t) => db.run('INSERT INTO push_marks(key, mark, at) VALUES (?,?,?) ON CONFLICT(key) DO UPDATE SET mark = excluded.mark, at = excluded.at', key, mark, new Date(t).toISOString());

  function scanSource(s, t, getStaff, withSubs) {
    if (t - (lastRun.get(s.key) ?? 0) < s.every * 1000) return;
    lastRun.set(s.key, t);
    try {
      if (!hasTables(s)) return;
      const row = db.get('SELECT mark, at FROM push_marks WHERE key = ?', s.key);
      if (!row || t - Date.parse(row.at) > STALE_MARK_MS) { saveMark(s.key, Number(s.start(db)) || 0, t); return; }   // không đẩy việc cũ
      const items = s.scan(db, Number(row.mark)) || [];
      let mark = Number(row.mark);
      const per = new Map();
      for (const it of items) {
        if (Number(it.id) > mark) mark = Number(it.id);
        const set = new Set();
        for (const u of [].concat(it.users || [])) set.add(Number(u));
        if (it.roles?.length) {
          const want = new Set([].concat(it.roles));
          for (const u of getStaff()) {
            if (!u.roles.some((x) => want.has(x))) continue;
            if (it.branch_id != null && !branchMatch(u, u.roles, it.branch_id, s.area, u.scope)) continue;
            set.add(u.id);
          }
        }
        for (const x of [].concat(it.except || [])) set.delete(Number(x));
        for (const u of set) if (withSubs.has(u)) per.set(u, (per.get(u) || 0) + 1);
      }
      for (const [uid, n] of per) {
        const k = uid + '|' + s.kind, h = held.get(k);
        if (h) { h.n += n; h.src = s; } else held.set(k, { uid, n, src: s });
      }
      saveMark(s.key, mark, t);
    } catch (e) { warnOnce(s.key, e.name || 'lỗi'); }
  }

  async function flushHeld(t) {
    for (const [k, h] of [...held]) {
      const last = lastSent.get(k) ?? 0, s = h.src;
      if (t - last < s.quiet * 1000) continue;   // còn trong thời gian gộp: giữ lại, gửi một tin có số đếm sau
      held.delete(k); lastSent.set(k, t);
      let body; try { body = s.body(h.n); } catch { body = 'Có việc cần xem'; }
      await toUsers([h.uid], { kind: s.kind, title: String(s.title).slice(0, 40), body: String(body).slice(0, 100), ref: s.ref, urgent: s.urgent });
    }
    for (const [k, v] of lastSent) if (t - v > 3600e3 && !held.has(k)) lastSent.delete(k);
  }

  // t: thời điểm (ms), cho kiểm thử. Trả số nguồn đã quét.
  async function tick(t = Date.now()) {
    if (busy) return 0;
    busy = true;
    try {
      if (!db.get('SELECT 1 AS x FROM push_subs LIMIT 1')) { held.clear(); return 0; }   // chưa ai bật đẩy: không quét
      ensureSources(t);
      const withSubs = new Set(db.all(`SELECT DISTINCT s.user_id FROM push_subs s JOIN users u ON u.id = s.user_id WHERE ${activeSql}`, new Date(t).toISOString()).map((x) => x.user_id));
      let staff = null;
      const getStaff = () => (staff ??= usersWithRoles(t));
      for (const s of sources) scanSource(s, t, getStaff, withSubs);
      await flushHeld(t);
      if (t - lastPurge > 3600e3) { lastPurge = t; db.run('DELETE FROM push_log WHERE at < ?', new Date(t - LOG_KEEP_DAYS * 864e5).toISOString()); }
      return sources.length;
    } catch { return 0; /* CSDL đã đóng hoặc lỗi tạm */ } finally { busy = false; }
  }
  function usersWithRoles(t) {
    return db.all(`SELECT DISTINCT u.id, u.roles, u.kind, u.branch_id FROM users u JOIN push_subs s ON s.user_id = u.id WHERE ${activeUserSql}`, new Date(t).toISOString()).map((u) => {
      let rl = u.roles ? u.roles.split(',').filter(Boolean) : [];
      if (u.kind === 'owner') rl = [...new Set(['owner', 'admin', ...rl])];
      let sc; const user = { ...u, roles: rl };
      return { id: u.id, roles: rl, branch_id: u.branch_id, scope: () => (sc ??= ctx.scopeOf(user)) };
    });
  }
  const timer = setInterval(runtime.leaderOnly(() => { tick().catch(() => {}); }), TICK_MS); timer.unref?.();   // gửi thông báo đẩy: chỉ tiến trình chủ

  ctx.services.push = { toUsers, toRoles, publicKey,
    // Chỉ cho kiểm thử: quét ngay (t = ms), thay danh sách nguồn (không đọc thư mục)
    _tick: tick, _useSources: (list) => { sources = list.map(require('./push/loader').normalize); loadedAt = Date.now(); sourceErrors = 0; } };

  // ---------- Route (mọi nhân viên) ----------
  const ua = (q) => String(q.headers['user-agent'] || '').slice(0, 200);
  const keysOk = W.validKeys;
  const mine = (q, endpoint) => (typeof endpoint === 'string' && endpoint ? db.get('SELECT * FROM push_subs WHERE endpoint_hash = ? AND user_id = ?', hashOf(endpoint), q.user.id) : null);
  const ro = { allowReadOnly: true };

  r.get('/api/push/key', r.ANY, () => ({ publicKey: publicKey() }));
  r.post('/api/push/subscribe', r.ANY, (q) => {
    const endpoint = W.canonEndpoint(q.body.endpoint, { local: local() });   // lưu và băm dạng chuẩn
    if (!endpoint) fail(400, 'Địa chỉ nhận thông báo không hợp lệ', { field: 'endpoint' });
    if (!keysOk(q.body.keys)) fail(400, 'Khóa mã hóa thông báo không hợp lệ', { field: 'keys' });
    const h = hashOf(endpoint), old = db.get('SELECT id, user_id FROM push_subs WHERE endpoint_hash = ?', h);
    let id;
    if (old) {   // một thiết bị chỉ thuộc một người: đăng ký lại bằng người khác thì chuyển chủ
      db.run('UPDATE push_subs SET user_id = ?, p256dh_enc = ?, auth_enc = ?, ua = ?, fail_count = 0 WHERE id = ?', q.user.id, enc(q.body.keys.p256dh), enc(q.body.keys.auth), ua(q), old.id);
      id = old.id;
      if (old.user_id !== q.user.id) q.audit('push_transfer', 'push_subs', id, { from_user: old.user_id });
    } else {
      id = db.run('INSERT INTO push_subs(user_id, endpoint_hash, endpoint_enc, p256dh_enc, auth_enc, ua, created_at) VALUES (?,?,?,?,?,?,?)',
        q.user.id, h, enc(endpoint), enc(q.body.keys.p256dh), enc(q.body.keys.auth), ua(q), now()).id;
      db.run('DELETE FROM push_subs WHERE user_id = ? AND id NOT IN (SELECT id FROM push_subs WHERE user_id = ? ORDER BY id DESC LIMIT ?)', q.user.id, q.user.id, MAX_SUBS_PER_USER);
      q.audit('push_subscribe', 'push_subs', id);
    }
    return { ok: true };
  }, ro);
  r.post('/api/push/unsubscribe', r.ANY, (q) => {
    const row = mine(q, q.body.endpoint);
    if (row) { db.run('DELETE FROM push_subs WHERE id = ?', row.id); q.audit('push_unsubscribe', 'push_subs', row.id); }
    return { ok: true };
  }, ro);
  r.post('/api/push/check', r.ANY, (q) => ({ known: !!mine(q, q.body.endpoint) }), ro);
  const testAt = new Map();
  r.post('/api/push/test', r.ANY, async (q) => {
    if (Date.now() - (testAt.get(q.user.id) ?? 0) < 5e3) fail(429, 'Chờ vài giây rồi gửi thử lại');
    const rows = q.body.endpoint ? [mine(q, q.body.endpoint)].filter(Boolean) : db.all('SELECT * FROM push_subs WHERE user_id = ?', q.user.id);
    if (!rows.length) fail(404, 'Máy này chưa bật thông báo');
    testAt.set(q.user.id, Date.now());
    const m = norm({ kind: 'test', title: 'Thông báo thử', body: 'Thông báo đẩy đang hoạt động', ref: '#me' });
    const out = await Promise.all(rows.map((row) => deliver(row, m)));
    return { ok: out.some((x) => x.ok), sent: out.filter((x) => x.ok).length };
  }, ro);
}

module.exports = { name: 'push', migrate, routes };
