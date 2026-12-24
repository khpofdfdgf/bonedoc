// Tiến trình điều phối (primary) khi chạy nhiều tiến trình: WORKERS=N (hoặc "auto" = số lõi CPU, tối đa 8).
//   - node:cluster, chia kết nối vòng tròn (SCHED_RR, đặt rõ vì Windows mặc định khác), cùng một cổng.
//   - Tiến trình con chết -> chạy lại đúng vị trí số đó, chờ lâu dần nếu chết liên tục (tối đa 30 giây).
//   - Chuyển tin giữa các tiến trình con (bus trong core/runtime.js dùng IPC này).
//   - Khởi động lại cuốn chiếu (SIGHUP, hoặc nút ở /platform): thay từng tiến trình một, tiến trình mới nghe cổng xong mới tắt êm cái cũ,
//     không rớt yêu cầu. Áp dụng luôn số WORKERS mới (đọc lại env / scale.json).
//   - Tắt êm: SIGINT / SIGTERM -> báo các tiến trình con ngừng nhận kết nối, chờ yêu cầu đang chạy tối đa ~10 giây, đóng CSDL rồi thoát.
// Vị trí số 1 là tiến trình chủ (leader) làm việc nền (core/runtime.js). Khi thay vị trí 1, cái cũ nhả vai trò trước khi cái mới nhận.
const cluster = require('node:cluster');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const MAX_WORKERS = 8;
// WORKERS (môi trường) > <DATA_DIR>/scale.json (lưu từ /platform) > 1. "auto" = số lõi CPU, tối đa 8.
function resolveWorkers(dataDir, env = process.env) {
  let v = String(env.WORKERS || '').trim();
  if (!v) { try { v = String(JSON.parse(fs.readFileSync(path.join(dataDir, 'scale.json'), 'utf8')).workers || '').trim(); } catch { v = ''; } }
  if (!v) return 1;
  if (v === 'auto') return Math.max(1, Math.min(MAX_WORKERS, (os.availableParallelism?.() || os.cpus().length || 1)));
  const n = Number(v);
  return Number.isInteger(n) && n >= 1 ? Math.min(n, MAX_WORKERS) : 1;
}

function runPrimary({ dataDir, workers, log = console.log, graceMs = 10e3 }) {
  cluster.schedulingPolicy = cluster.SCHED_RR;
  cluster.setupPrimary({ exec: process.argv[1], args: process.argv.slice(2) });
  const slots = new Map();      // vị trí -> worker
  const crashes = new Map();    // vị trí -> [thời điểm chết]
  let stopping = false, rolling = false, size = workers;

  const spawn = (i) => {
    const w = cluster.fork({ BD_CLUSTER: '1', BD_WORKER: String(i), BD_WORKERS: String(size) });
    w.__slot = i; slots.set(i, w);
    w.on('message', (m) => {
      if (m && m.bd) { for (const o of Object.values(cluster.workers)) if (o && o.id !== w.id && o.isConnected()) { try { o.send({ bd: m.bd }); } catch { /* đang đóng */ } } }
      else if (m && m.bdcmd === 'rolling') rollingRestart().catch((e) => log('[cluster] khởi động lại cuốn chiếu lỗi:', e.message));
    });
    return w;
  };
  const listening = (w, ms = 30e3) => new Promise((res, rej) => {
    const t = setTimeout(() => rej(new Error('tiến trình mới không nghe cổng sau 30 giây')), ms);
    w.once('listening', () => { clearTimeout(t); res(); });
    w.once('exit', () => { clearTimeout(t); rej(new Error('tiến trình mới thoát sớm')); });
  });
  const retire = (w) => new Promise((res) => {   // tắt êm một tiến trình con, không chạy lại
    w.__retired = true;
    if (!w.isConnected() || w.isDead()) return res();
    const t = setTimeout(() => { try { w.process.kill(); } catch { /* bỏ qua */ } }, graceMs + 5e3);
    w.once('exit', () => { clearTimeout(t); res(); });
    try { w.send({ bdcmd: 'shutdown' }); } catch { try { w.process.kill(); } catch { /* bỏ qua */ } }
  });

  cluster.on('exit', (w, code, signal) => {
    if (slots.get(w.__slot) === w) slots.delete(w.__slot);
    if (stopping || w.__retired) return;
    const i = w.__slot, now = Date.now(), list = (crashes.get(i) || []).filter((t) => now - t < 60e3); list.push(now); crashes.set(i, list);
    const wait = Math.min(30e3, 500 * 2 ** (list.length - 1));
    log(`[cluster] tiến trình số ${i} thoát (${signal || 'mã ' + code}), chạy lại sau ${(wait / 1000).toFixed(1)} giây.`);
    setTimeout(() => { if (!stopping && !slots.has(i) && i <= size) spawn(i); }, wait);
  });

  async function rollingRestart() {
    if (rolling || stopping) return;
    rolling = true;
    try {
      size = resolveWorkers(dataDir);
      if (size < 2) { log('[cluster] WORKERS < 2: giữ nguyên số tiến trình hiện tại cho tới khi khởi động lại máy chủ.'); size = Math.max(2, slots.size); }
      log(`[cluster] khởi động lại cuốn chiếu (${size} tiến trình)...`);
      const top = Math.max(size, ...slots.keys());
      for (let i = 1; i <= top; i++) {
        const old = slots.get(i);
        if (i > size) { if (old) { slots.delete(i); await retire(old); } continue; }
        if (old) { try { old.send({ bdcmd: 'resign' }); } catch { /* bỏ qua */ } slots.delete(i); }
        const nw = spawn(i);
        try { await listening(nw); } catch (e) { log('[cluster]', e.message); }
        if (old) await retire(old);
      }
      log('[cluster] khởi động lại cuốn chiếu xong.');
    } finally { rolling = false; }
  }

  async function shutdown(sig) {
    if (stopping) return;
    stopping = true;
    log(`[cluster] nhận ${sig}, tắt êm các tiến trình...`);
    await Promise.all([...Object.values(cluster.workers)].filter(Boolean).map(retire));
    process.exit(0);
  }
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  if (process.platform !== 'win32') process.on('SIGHUP', () => { rollingRestart().catch((e) => log('[cluster] khởi động lại cuốn chiếu lỗi:', e.message)); });

  for (let i = 1; i <= size; i++) spawn(i);
  return { rollingRestart, shutdown, slots };
}

module.exports = { runPrimary, resolveWorkers, MAX_WORKERS };
