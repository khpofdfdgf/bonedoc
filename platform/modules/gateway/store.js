// Cấu hình cổng gửi (SMS, email) do admin hệ thống đặt trên giao diện /platform, lưu trong platform.db.
// Giá trị lưu ĐÈ lên biến môi trường cùng tên; xóa giá trị lưu thì quay lại biến môi trường (hoặc mặc định).
// Mọi giá trị mã hóa bằng khóa chủ (PC.encrypt); ô bí mật không bao giờ trả về giao diện, chỉ báo "đã đặt".
//   const S = store(pdb, PC); S.env('sms') -> { ...process.env, ...giá trị đã lưu }
//   S.view('sms', FIELDS) -> [{ key, label, ..., value (không phải bí mật), set, source: 'ui' | 'env' | null }]
//   S.save('sms', FIELDS, { KEY: 'giá trị' | '' (xóa) | undefined (giữ) }, who) -> danh sách khóa đã đổi
'use strict';
const runtime = require('../../../core/runtime');

function migrate(pdb) {
  pdb.exec(`CREATE TABLE IF NOT EXISTS gateway_settings(
    channel TEXT NOT NULL, k TEXT NOT NULL, v_enc TEXT NOT NULL, updated_at TEXT NOT NULL, updated_by TEXT,
    PRIMARY KEY(channel, k))`);
}

function store(pdb, PC) {
  const cache = new Map();   // channel -> { KEY: value } đã giải mã
  runtime.onInvalidate('gateway', (ch) => { if (ch == null) cache.clear(); else cache.delete(ch); });   // tiến trình khác vừa đổi cấu hình cổng
  const load = (ch) => {
    if (!cache.has(ch)) {
      const o = {};
      for (const r of pdb.all('SELECT k, v_enc FROM gateway_settings WHERE channel = ?', ch)) { try { o[r.k] = PC.decrypt(r.v_enc); } catch { /* khóa khác: bỏ */ } }
      cache.set(ch, o);
    }
    return cache.get(ch);
  };
  return {
    env: (ch) => ({ ...process.env, ...load(ch) }),
    view(ch, fields) {
      const saved = load(ch);
      return fields.map((f) => {
        const ui = Object.prototype.hasOwnProperty.call(saved, f.key), envv = String(process.env[f.key] ?? '').trim() !== '';
        const v = ui ? saved[f.key] : process.env[f.key] ?? '';
        return { ...f, value: f.secret ? '' : String(v ?? ''), set: String(v ?? '').trim() !== '', source: ui ? 'ui' : envv ? 'env' : null };
      });
    },
    save(ch, fields, values, who) {
      const changed = [], t = new Date().toISOString();
      for (const f of fields) {
        if (!Object.prototype.hasOwnProperty.call(values || {}, f.key)) continue;
        const raw = values[f.key];
        if (raw === undefined) continue;
        if (raw === null || String(raw).trim() === '') {
          if (pdb.run('DELETE FROM gateway_settings WHERE channel = ? AND k = ?', ch, f.key).changes) changed.push(f.key);
          continue;
        }
        const v = f.check(String(raw).trim());
        pdb.run(`INSERT INTO gateway_settings(channel, k, v_enc, updated_at, updated_by) VALUES (?,?,?,?,?)
          ON CONFLICT(channel, k) DO UPDATE SET v_enc = excluded.v_enc, updated_at = excluded.updated_at, updated_by = excluded.updated_by`, ch, f.key, PC.encrypt(v), t, who || null);
        changed.push(f.key);
      }
      cache.delete(ch);
      runtime.invalidate('gateway', ch);
      return changed;
    },
    reset: () => cache.clear(),
  };
}

// Kiểu ô: chuỗi ngắn một dòng, số nguyên trong khoảng, lựa chọn, bật/tắt.
const bad = (key, msg) => { const e = new Error(msg); e.status = 400; e.field = key; throw e; };
const text = (max = 200) => (key) => (v) => { if (/[\r\n\0]/.test(v)) bad(key, 'Không được xuống dòng'); if (v.length > max) bad(key, `Tối đa ${max} ký tự`); return v; };
const int = (min, max) => (key) => (v) => { const n = Number(v); if (!Number.isInteger(n) || n < min || n > max) bad(key, `Cần số nguyên từ ${min} đến ${max}`); return String(n); };
const pick = (opts) => (key) => (v) => { if (!opts.includes(v)) bad(key, 'Chọn một trong: ' + opts.join(', ')); return v; };
const https = (key) => (v) => { let u; try { u = new URL(v); } catch { bad(key, 'Địa chỉ không hợp lệ'); } if (u.protocol !== 'https:' && !['127.0.0.1', 'localhost'].includes(u.hostname)) bad(key, 'Cần địa chỉ https://'); if (u.username || u.password) bad(key, 'Không ghi tài khoản trong địa chỉ'); return v; };
const field = (key, label, type, o = {}) => ({ key, label, group: o.group || 'main', secret: !!o.secret, kind: o.kind || 'text', options: o.options || null, hint: o.hint || '', show: o.show || null, max: o.max || null, check: type(key) });

// GET/PUT /api/platform/<channel>/config. Lưu cần nhập lại mật khẩu admin (người mượn phiên đang mở không đổi được nơi gửi mã OTP).
function mountConfig(pr, pctx, { channel, fields, S, status, rateLimiter }) {
  const { pdb, fail, audit } = pctx;
  const pub = (f) => ({ key: f.key, label: f.label, group: f.group, secret: f.secret, kind: f.kind, options: f.options, hint: f.hint, show: f.show, max: f.max, value: f.value, set: f.set, source: f.source });
  const rl = rateLimiter({ windowMs: 15 * 60e3 });
  pr.get(`/api/platform/${channel}/config`, 'sysadmin', () => ({ fields: S.view(channel, fields).map(pub) }));
  pr.put(`/api/platform/${channel}/config`, 'sysadmin', (q) => {
    const k = `gw:${channel}:${q.admin.id}`;
    if (rl.count(k) >= 5) fail(429, 'Nhập sai mật khẩu quá nhiều lần. Thử lại sau 15 phút.');
    const a = pdb.get('SELECT password_hash FROM platform_admins WHERE id = ?', q.admin.id);
    if (!a || !pctx.C.verifyPassword(String(q.body?.password || ''), a.password_hash)) { rl.note(k); fail(400, 'Mật khẩu không đúng', { field: 'password' }); }
    const values = q.body?.values && typeof q.body.values === 'object' ? q.body.values : {};
    let changed;
    try { changed = S.save(channel, fields, values, q.admin.username); } catch (e) { if (e.status === 400) fail(400, e.message, { field: e.field }); throw e; }
    audit(q.admin, q.ip, `${channel}_config`, null, { changed });   // chỉ ghi tên khóa, không ghi giá trị
    return { ok: true, changed, fields: S.view(channel, fields).map(pub), status: status() };
  }, { super: true });   // khóa API / mật khẩu cổng gửi tin: chỉ tài khoản toàn quyền đổi
}

module.exports = { migrate, store, field, text, int, pick, https, mountConfig };
