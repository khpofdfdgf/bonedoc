// Kho trạng thái dùng chung giữa các tiến trình trên CÙNG một máy (chỉ bật khi chạy nhiều tiến trình: WORKERS > 1 hoặc SHARED_STATE=1).
// Là một tệp SQLite WAL <DATA_DIR>/runtime.db: đọc / ghi ĐỒNG BỘ nên thay được các Map trong bộ nhớ mà không đổi cách gọi.
//   - map(ns): giống Map nhưng giá trị là JSON có hạn dùng (val.exp, mili giây) - mã thử thách đăng nhập 2FA, phiên kiosk...
//   - hits: bộ đếm trượt cho rateLimiter() của từng tính năng (đếm chính xác chung mọi tiến trình).
//   - win: bộ đếm cửa sổ cố định cho giới hạn ở cổng vào (core/ratelimit.js) khi không có Redis.
// Riêng tư: khóa được băm HMAC-SHA256 bằng khóa chủ (không lưu IP / số điện thoại thô xuống đĩa); giá trị chỉ là mã số nội bộ + bộ đếm.
// Dòng hết hạn được dọn định kỳ, không giữ quá hạn dùng.
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');

function openShared(file, secret) {
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA busy_timeout = 5000; PRAGMA secure_delete = ON;');
  db.exec(`CREATE TABLE IF NOT EXISTS kv(k TEXT PRIMARY KEY, v TEXT NOT NULL, exp INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS hits(k TEXT NOT NULL, t INTEGER NOT NULL, exp INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS hits_k ON hits(k);
    CREATE TABLE IF NOT EXISTS win(k TEXT PRIMARY KEY, n INTEGER NOT NULL, exp INTEGER NOT NULL);`);
  const h = (ns, key) => crypto.createHmac('sha256', secret).update(`${ns}\u0000${key}`).digest('hex').slice(0, 40);
  const st = {
    kvGet: db.prepare('SELECT v FROM kv WHERE k = ? AND exp > ?'), kvSet: db.prepare('INSERT INTO kv(k, v, exp) VALUES (?,?,?) ON CONFLICT(k) DO UPDATE SET v = excluded.v, exp = excluded.exp'),
    kvDel: db.prepare('DELETE FROM kv WHERE k = ?'),
    hitCount: db.prepare('SELECT COUNT(*) n FROM hits WHERE k = ? AND t > ?'), hitAdd: db.prepare('INSERT INTO hits(k, t, exp) VALUES (?,?,?)'),
    hitDel: db.prepare('DELETE FROM hits WHERE k = ?'), hitOld: db.prepare('SELECT MIN(t) t FROM hits WHERE k = ? AND t > ?'),
    winInc: db.prepare('INSERT INTO win(k, n, exp) VALUES (?, 1, ?) ON CONFLICT(k) DO UPDATE SET n = n + 1 RETURNING n'),
    sweep1: db.prepare('DELETE FROM kv WHERE exp <= ?'), sweep2: db.prepare('DELETE FROM hits WHERE exp <= ?'), sweep3: db.prepare('DELETE FROM win WHERE exp <= ?'),
  };
  const sweep = () => { const t = Date.now(); st.sweep1.run(t); st.sweep2.run(t); st.sweep3.run(t); };
  sweep();
  const timer = setInterval(() => { try { sweep(); } catch { /* CSDL đang đóng */ } }, 60e3); timer.unref?.();
  return {
    file,
    // Giống Map: get / set / delete. set(id, val) lấy hạn từ val.exp (mili giây, mặc định 5 phút).
    map(ns) {
      return {
        get: (id) => { const r = st.kvGet.get(h(ns, id), Date.now()); return r ? JSON.parse(r.v) : undefined; },
        set(id, val) { st.kvSet.run(h(ns, id), JSON.stringify(val), Number(val?.exp) || Date.now() + 300e3); return this; },
        delete: (id) => { st.kvDel.run(h(ns, id)); return true; },
      };
    },
    // Bộ đếm trượt cho rateLimiter(): số lần ghi trong windowMs gần nhất.
    count: (ns, key, windowMs) => Number(st.hitCount.get(h(ns, key), Date.now() - windowMs).n),
    // Lần ghi cũ nhất còn trong cửa sổ (để tính thời gian chờ), hoặc null.
    oldest: (ns, key, windowMs) => { const r = st.hitOld.get(h(ns, key), Date.now() - windowMs); return r && r.t != null ? Number(r.t) : null; },
    note(ns, key, windowMs) { const now = Date.now(); st.hitAdd.run(h(ns, key), now, now + windowMs); },
    clear: (ns, key) => { st.hitDel.run(h(ns, key)); },
    // Cửa sổ cố định (giới hạn ở cổng vào): tăng và trả số lần trong cửa sổ hiện tại.
    incrWindow(ns, key, windowMs) {
      const now = Date.now(), start = Math.floor(now / windowMs) * windowMs;
      return Number(st.winInc.get(h(ns, `${key}|${start}`), start + windowMs * 2).n);
    },
    close() { clearInterval(timer); try { db.close(); } catch { /* bỏ qua */ } },
  };
}

module.exports = { openShared };
