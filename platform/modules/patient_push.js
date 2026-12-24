// Mô-đun nền tảng "patient_push": thông báo đẩy (Web Push) cho app bệnh nhân (/app). Xem docs/modules/push.md.
// - Đăng ký thiết bị: /api/patient/push/key|subscribe|unsubscribe|check|test (role 'patient'); endpoint/khóa mã hóa bằng pctx.PC.
// - Móc pctx.patient.notifyHooks: mỗi thông báo trong app -> MỘT tin đẩy trung tính "Bạn có thông báo mới" (không tên phòng khám,
//   không chuyên khoa, không nội dung: tin hiện trên màn hình khóa). Bấm vào tin mở /app (ref dạng '#...' thì mở đúng màn hình sau khi đăng nhập).
// - Giờ yên tĩnh (mặc định 22:00-06:30 giờ Việt Nam, pa_config.push_quiet_start / push_quiet_end): hoãn tới hết giờ yên tĩnh, gộp thành một tin.
// - Xóa tài khoản (pctx.patient.dsrHooks.delete): xóa đăng ký và tin chờ.
const runtime = require('../../core/runtime');
const W = require('../../modules/push/webpush');

const MAX_SUBS = 10, MAX_FAILS = 5, TICK_MS = 60e3, VN_OFFSET_MS = 7 * 3600e3;
const REF_RE = /^#[A-Za-z0-9_?=&.,%-]{0,120}$/;
const TITLE = 'Bạn có thông báo mới', BODY = 'Mở app để xem.';
const DEF_START = '22:00', DEF_END = '06:30';

const minutesOf = (hhmm, def) => { const m = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm ?? '').trim()); const v = m ? +m[1] * 60 + +m[2] : NaN; return m && +m[1] < 24 && +m[2] < 60 ? v : minutesOf(def); };
// Giờ Việt Nam (UTC+7) tính từ ms: số phút trong ngày
const vnMinute = (t) => Math.floor(((t + VN_OFFSET_MS) % 864e5) / 6e4);
function inQuiet(t, start, end) { const m = vnMinute(t); return start === end ? false : start > end ? (m >= start || m < end) : (m >= start && m < end); }
// Thời điểm (ms) hết giờ yên tĩnh kế tiếp sau t
function quietEnd(t, end) {
  const vn = t + VN_OFFSET_MS, day = Math.floor(vn / 864e5) * 864e5;
  let due = day + end * 6e4;
  if (due <= vn) due += 864e5;
  return due - VN_OFFSET_MS;
}

function migrate(pdb) {
  pdb.exec(`
  CREATE TABLE IF NOT EXISTS pa_push_subs(
    id INTEGER PRIMARY KEY, account_id INTEGER NOT NULL, endpoint_hash TEXT NOT NULL UNIQUE,
    endpoint_enc TEXT NOT NULL, p256dh_enc TEXT NOT NULL, auth_enc TEXT NOT NULL,   -- mã hóa bằng PC
    ua TEXT, created_at TEXT NOT NULL, last_ok_at TEXT, fail_count INTEGER NOT NULL DEFAULT 0);
  CREATE INDEX IF NOT EXISTS ix_pa_push_subs_acc ON pa_push_subs(account_id);
  CREATE TABLE IF NOT EXISTS pa_push_queue(   -- tin hoãn do giờ yên tĩnh: mỗi tài khoản một dòng (gộp)
    account_id INTEGER PRIMARY KEY, due_at TEXT NOT NULL, n INTEGER NOT NULL DEFAULT 1, ref_enc TEXT, created_at TEXT NOT NULL);`);
}

function routes(pr, pctx) {
  const { pdb, fail, PC } = pctx;
  const PT = () => pctx.patient;
  const now = () => new Date().toISOString();
  const local = () => W.allowLocal();   // máy chủ đẩy giả 127.0.0.1: chỉ khi kiểm thử bật PUSH_ALLOW_LOCAL=1 (và không chạy thật)
  const dec = (v) => { try { return PC.decrypt(v); } catch { return null; } };
  let clock = () => Date.now();   // kiểm thử đổi đồng hồ qua services.patients.push._setClock
  const cfg = (k, d) => { try { return pdb.get('SELECT value FROM pa_config WHERE key = ?', k)?.value ?? d; } catch { return d; } };
  const quiet = () => ({ start: minutesOf(cfg('push_quiet_start', DEF_START), DEF_START), end: minutesOf(cfg('push_quiet_end', DEF_END), DEF_END) });
  const urlOf = (ref) => '/app' + (REF_RE.test(String(ref ?? '')) ? ref : '');

  async function deliver(row, url, { tag = 'patient-notify', title = TITLE, body = BODY } = {}) {
    const sub = { endpoint: dec(row.endpoint_enc), p256dh: dec(row.p256dh_enc), auth: dec(row.auth_enc) };
    const res = sub.endpoint && sub.p256dh && sub.auth
      ? await W.send(sub, { title, body, url, tag }, { topic: 'pa', ttl: 24 * 3600, local: local() })
      : { status: 0, ok: false, gone: true };
    try {
      if (res.ok) pdb.run('UPDATE pa_push_subs SET last_ok_at = ?, fail_count = 0 WHERE id = ?', now(), row.id);
      else if (res.gone) pdb.run('DELETE FROM pa_push_subs WHERE id = ?', row.id);   // 404/410: thiết bị đã hủy đăng ký
      else if (W.deviceFault(res)) {   // lỗi của chính đăng ký này (không tính mất mạng, 5xx, 401/403/429)
        if (row.fail_count + 1 >= MAX_FAILS) pdb.run('DELETE FROM pa_push_subs WHERE id = ?', row.id);
        else pdb.run('UPDATE pa_push_subs SET fail_count = fail_count + 1 WHERE id = ?', row.id);
      }
    } catch { /* CSDL đã đóng */ }
    return res;
  }
  const subsOf = (accountId) => pdb.all('SELECT * FROM pa_push_subs WHERE account_id = ?', Number(accountId));
  async function sendTo(accountId, ref, o) {
    const out = await W.mapLimit(subsOf(accountId), 10, (row) => deliver(row, urlOf(ref), o));
    return out.filter((x) => x.ok).length;
  }

  // Móc thông báo của app (đồng bộ, không chặn): không ném lỗi
  PT().notifyHooks.push((n) => {
    try {
      if (!pdb.get('SELECT 1 AS x FROM pa_push_subs WHERE account_id = ? LIMIT 1', n.account_id)) return;
      const t = clock(), { start, end } = quiet();
      if (inQuiet(t, start, end)) {
        const ref = n.ref == null ? null : PC.encrypt(String(n.ref));
        pdb.run(`INSERT INTO pa_push_queue(account_id, due_at, n, ref_enc, created_at) VALUES (?,?,1,?,?)
          ON CONFLICT(account_id) DO UPDATE SET n = n + 1, ref_enc = excluded.ref_enc`, n.account_id, new Date(quietEnd(t, end)).toISOString(), ref, now());
        return;
      }
      sendTo(n.account_id, n.ref).catch(() => {});
    } catch { /* móc lỗi không làm hỏng việc chính */ }
  });
  // Gửi tin chờ đã tới hạn. t: ms (kiểm thử). Trả số tài khoản đã xử lý.
  let busy = false;
  async function flush(t = clock()) {
    if (busy) return 0;
    busy = true;
    try {
      const rows = pdb.all('SELECT * FROM pa_push_queue WHERE due_at <= ?', new Date(t).toISOString());
      for (const q of rows) {
        pdb.run('DELETE FROM pa_push_queue WHERE account_id = ?', q.account_id);
        await sendTo(q.account_id, q.ref_enc ? dec(q.ref_enc) : null);
      }
      return rows.length;
    } catch { return 0; } finally { busy = false; }
  }
  const timer = setInterval(runtime.leaderOnly(() => { flush().catch(() => {}); }), TICK_MS); timer.unref?.();   // gửi thông báo đẩy chờ: chỉ tiến trình chủ
  PT().dsrHooks.delete.push((accountId) => {
    pdb.run('DELETE FROM pa_push_subs WHERE account_id = ?', Number(accountId));
    pdb.run('DELETE FROM pa_push_queue WHERE account_id = ?', Number(accountId));
  });
  pctx.services.patients = Object.assign(pctx.services.patients || {}, { push: { flush, _setClock: (fn) => { clock = fn || (() => Date.now()); } } });

  // ---------- Route ----------
  // Băm trên dạng chuẩn của endpoint (cùng địa chỉ viết khác nhau không thành 2 đăng ký)
  const hashOf = (e) => PC.blindHash(W.canonEndpoint(e, { local: local() }) ?? String(e));
  const mine = (q, endpoint) => (typeof endpoint === 'string' && endpoint ? pdb.get('SELECT * FROM pa_push_subs WHERE endpoint_hash = ? AND account_id = ?', hashOf(endpoint), q.patient.id) : null);
  const ua = (q) => String(q.ua || '').slice(0, 200);
  pr.get('/api/patient/push/key', 'patient', () => ({ publicKey: W.vapidKeys().publicKeyB64 }));
  pr.post('/api/patient/push/subscribe', 'patient', (q) => {
    const endpoint = W.canonEndpoint(q.body.endpoint, { local: local() });   // lưu và băm dạng chuẩn
    if (!endpoint) fail(400, 'Địa chỉ nhận thông báo không hợp lệ', { field: 'endpoint' });
    if (!W.validKeys(q.body.keys)) fail(400, 'Khóa mã hóa thông báo không hợp lệ', { field: 'keys' });
    const h = hashOf(endpoint), old = pdb.get('SELECT id, account_id FROM pa_push_subs WHERE endpoint_hash = ?', h);
    const k = q.body.keys;
    if (old) {   // một thiết bị chỉ thuộc một tài khoản: đăng ký lại bằng tài khoản khác thì chuyển chủ
      pdb.run('UPDATE pa_push_subs SET account_id = ?, p256dh_enc = ?, auth_enc = ?, ua = ?, fail_count = 0 WHERE id = ?', q.patient.id, PC.encrypt(k.p256dh), PC.encrypt(k.auth), ua(q), old.id);
      if (old.account_id !== q.patient.id) PT().audit(q, 'push_transfer', null);
    } else {
      pdb.run('INSERT INTO pa_push_subs(account_id, endpoint_hash, endpoint_enc, p256dh_enc, auth_enc, ua, created_at) VALUES (?,?,?,?,?,?,?)',
        q.patient.id, h, PC.encrypt(endpoint), PC.encrypt(k.p256dh), PC.encrypt(k.auth), ua(q), now());
      pdb.run('DELETE FROM pa_push_subs WHERE account_id = ? AND id NOT IN (SELECT id FROM pa_push_subs WHERE account_id = ? ORDER BY id DESC LIMIT ?)', q.patient.id, q.patient.id, MAX_SUBS);
      PT().audit(q, 'push_subscribe', null);
    }
    return { ok: true };
  });
  pr.post('/api/patient/push/unsubscribe', 'patient', (q) => {
    const row = mine(q, q.body.endpoint);
    if (row) { pdb.run('DELETE FROM pa_push_subs WHERE id = ?', row.id); PT().audit(q, 'push_unsubscribe', null); }
    return { ok: true };
  });
  pr.post('/api/patient/push/check', 'patient', (q) => ({ known: !!mine(q, q.body.endpoint) }));
  const testAt = new Map();
  pr.post('/api/patient/push/test', 'patient', async (q) => {
    if (clock() - (testAt.get(q.patient.id) ?? 0) < 5e3) fail(429, 'Chờ vài giây rồi gửi thử lại');
    const rows = q.body.endpoint ? [mine(q, q.body.endpoint)].filter(Boolean) : subsOf(q.patient.id);
    if (!rows.length) fail(404, 'Máy này chưa bật thông báo');
    testAt.set(q.patient.id, clock());
    const out = await Promise.all(rows.map((row) => deliver(row, '/app', { tag: 'patient-test', title: 'Thông báo thử', body: 'Thông báo đẩy đang hoạt động.' })));
    return { ok: out.some((x) => x.ok), sent: out.filter((x) => x.ok).length };
  });
}

module.exports = { name: 'patient_push', migrate, routes, _inQuiet: inQuiet, _quietEnd: quietEnd, _vnMinute: vnMinute };
