// Trạng thái chạy của TIẾN TRÌNH này: có chạy nhiều tiến trình không, ai là "tiến trình chủ" (leader) làm việc nền, kênh báo tin
// giữa các tiến trình (IPC của cluster trên cùng máy + Redis pub/sub nếu có), kho trạng thái dùng chung (core/shared.js).
// Mặc định (một tiến trình, không Redis): isLeader() luôn true, bus không làm gì, shared = null => hành vi y như trước.
//
//   runtime.isLeader()                  việc gửi tin / ghi dữ liệu nền chỉ chạy khi true
//   runtime.leaderOnly(fn)              bọc hàm của bộ hẹn giờ: không phải leader thì bỏ qua lượt
//   runtime.bus.on(topic, fn) / emit(topic, payload) / request(topic, payload, waitMs)
//   runtime.shared                      kho dùng chung (hoặc null)
//   runtime.invalidate(name, payload)   báo các tiến trình khác làm mới bộ nhớ đệm tên `name`; runtime.onInvalidate(name, fn) để nhận
const os = require('node:os');
const crypto = require('node:crypto');

const ME = `${os.hostname()}:${process.pid}`;
const handlers = new Map(), seen = new Map(), pending = new Map();
let redis = null, lock = null;

const runtime = {
  me: ME,
  startedAt: Date.now(),
  workers: Math.max(1, Number(process.env.BD_WORKERS) || 1),
  workerIndex: Number(process.env.BD_WORKER) || 0,   // 1..N khi chạy cluster, 0 = một tiến trình
  clustered: process.env.BD_CLUSTER === '1',
  scope: '',                                          // mã phòng khám đang dựng (để đặt tên bộ giới hạn); '' = nền tảng
  shared: null,
  resigned: false,                                    // đang được thay thế (khởi động lại cuốn chiếu): thôi làm leader
  draining: false,
  metrics: { requests: 0, inflight: 0, errors5xx: 0 },
  onLeaderFns: [],
  get redis() { return redis; },

  // Gọi một lần ở createPlatform: bật kho dùng chung nếu chạy nhiều tiến trình.
  initShared(dataDir, secret) {
    if (runtime.shared || !(runtime.clustered || process.env.SHARED_STATE === '1')) return runtime.shared;
    const path = require('node:path');
    runtime.shared = require('./shared').openShared(path.join(dataDir, 'runtime.db'), secret);
    return runtime.shared;
  },
  // Bản đồ tạm có hạn dùng (mỗi giá trị có .exp = mili giây): mã thử thách đăng nhập 2FA, phiên kiosk...
  // Một tiến trình: Map trong bộ nhớ như cũ. Nhiều tiến trình: kho dùng chung (mọi tiến trình thấy ngay). Giá trị là JSON thuần;
  // sửa giá trị xong phải set() lại. Tên gồm phòng khám đang dựng (withScope) nên mỗi phòng khám một không gian riêng.
  tempMap(name) {
    const ns = `tmp|${runtime.scope}|${name}`, local = new Map();
    const t = setInterval(() => { const now = Date.now(); for (const [k, v] of local) if (v.exp < now) local.delete(k); }, 60e3); t.unref?.();
    const sh = () => (runtime.shared ? runtime.shared.map(ns) : null);
    return {
      get: (id) => (sh() ? sh().get(id) : local.get(id)),
      set(id, val) { if (sh()) sh().set(id, val); else local.set(id, val); return this; },
      delete: (id) => (sh() ? sh().delete(id) : local.delete(id)),
    };
  },
  withScope(code, fn) { const prev = runtime.scope; runtime.scope = code || ''; try { return fn(); } finally { runtime.scope = prev; } },

  // ---- leader
  isLeader() {
    if (runtime.resigned || runtime.draining) return false;
    if (process.env.JOBS_OFF === '1') return false;
    if (lock && redis) {
      if (lock.held && Date.now() < lock.until) return true;
      if (redis.up) return false;                      // Redis đang chạy mà không giữ khóa: người khác là leader
      return lock.fallback;                            // Redis hỏng (mở cửa khi lỗi): khóa cũ đã hết hạn, quay về quy tắc nội bộ
    }
    return runtime.clustered ? runtime.workerIndex === 1 : true;
  },
  leaderOnly: (fn) => function leaderOnlyWrap(...a) { return runtime.isLeader() ? fn.apply(this, a) : undefined; },
  onBecomeLeader(fn) { runtime.onLeaderFns.push(fn); },
  _leaderNow(prev) { const now = runtime.isLeader(); if (now && !prev) for (const f of runtime.onLeaderFns) { try { f(); } catch { /* bỏ qua */ } } return now; },

  // ---- Redis (gắn / gỡ khi cấu hình đổi)
  attachRedis(r, log = () => {}) {
    runtime.detachRedis();
    redis = r;
    if (!r) return;
    r.subscribe('bus', (raw) => { try { deliver(JSON.parse(raw)); } catch { /* tin hỏng: bỏ */ } });
    // Khóa leader: SET NX PX, gia hạn bằng Lua chỉ khi còn là chủ khóa
    const key = r.key('leader'), ttl = 15000, token = `${ME}:${crypto.randomBytes(4).toString('hex')}`;
    lock = { held: false, until: 0, fallback: runtime.clustered ? runtime.workerIndex === 1 : true, timer: null, key, token };
    const renew = 'if redis.call("get", KEYS[1]) == ARGV[1] then return redis.call("pexpire", KEYS[1], ARGV[2]) else return 0 end';
    const tick = async () => {
      if (!lock) return;
      const was = runtime.isLeader();
      try {
        if (lock.held) {
          const ok = await r.cmd('EVAL', renew, 1, key, token, ttl);
          if (ok === 1) lock.until = Date.now() + ttl; else lock.held = false;
        }
        if (!lock.held && !runtime.resigned && !runtime.draining) {
          const got = await r.cmd('SET', key, token, 'NX', 'PX', ttl);
          if (got === 'OK') { lock.held = true; lock.until = Date.now() + ttl; log('[leader] tiến trình này giữ khóa việc nền (Redis).'); }
        }
      } catch { /* Redis lỗi: giữ trạng thái cũ tới khi hết hạn */ }
      runtime._leaderNow(was);
    };
    lock.timer = setInterval(tick, 5000); lock.timer.unref?.();
    r.onState((s) => { if (s === 'up') tick(); });   // vừa nối được: giành khóa ngay, không chờ nhịp 5 giây
    tick();
  },
  detachRedis() {
    if (lock) { clearInterval(lock.timer); if (lock.held && redis?.up) redis.cmd('EVAL', 'if redis.call("get", KEYS[1]) == ARGV[1] then return redis.call("del", KEYS[1]) else return 0 end', 1, lock.key, lock.token).catch(() => {}); lock = null; }
    if (redis) { try { redis.close(); } catch { /* bỏ qua */ } }
    redis = null;
  },
  leaderSource() { return lock ? (redis?.up ? 'redis' : 'redis (đang lỗi, dùng quy tắc nội bộ)') : runtime.clustered ? 'tiến trình số 1' : 'một tiến trình'; },
  resign() { const was = runtime.isLeader(); runtime.resigned = true; if (lock?.held && redis?.up) { redis.cmd('EVAL', 'if redis.call("get", KEYS[1]) == ARGV[1] then return redis.call("del", KEYS[1]) else return 0 end', 1, lock.key, lock.token).catch(() => {}); lock.held = false; } return was; },
};

// ---- Bus giữa các tiến trình
function post(msg) {
  if (runtime.clustered && typeof process.send === 'function' && process.connected) { try { process.send({ bd: msg }); } catch { /* kênh đóng */ } }
  if (redis?.up) redis.publish('bus', JSON.stringify(msg)).catch(() => {});
}
function deliver(msg) {
  if (!msg || msg.from === ME || seen.has(msg.id)) return;
  seen.set(msg.id, Date.now());
  if (seen.size > 2000) { const t = Date.now() - 60e3; for (const [k, v] of seen) if (v < t) seen.delete(k); }
  if (msg.topic === '$reply') { const w = pending.get(msg.payload?.to); if (w) w.push(msg.payload.data); return; }
  for (const fn of handlers.get(msg.topic) || []) {
    Promise.resolve().then(() => fn(msg.payload, msg)).then((r) => {
      if (msg.reply && r !== undefined) post({ id: crypto.randomBytes(8).toString('hex'), from: ME, topic: '$reply', payload: { to: msg.reply, data: r } });
    }).catch(() => {});
  }
}
runtime.bus = {
  on(topic, fn) { (handlers.get(topic) || handlers.set(topic, new Set()).get(topic)).add(fn); },
  emit(topic, payload) { post({ id: crypto.randomBytes(8).toString('hex'), from: ME, topic, payload }); },
  // Gửi câu hỏi tới mọi tiến trình khác, gom trả lời trong waitMs.
  request(topic, payload, waitMs = 500) {
    const id = crypto.randomBytes(8).toString('hex'), got = [];
    pending.set(id, got);
    post({ id, from: ME, topic, payload, reply: id });
    const expect = !redis ? runtime.workers - 1 : Infinity;
    return new Promise((res) => {
      const t0 = Date.now(), iv = setInterval(() => { if (got.length >= expect || Date.now() - t0 >= waitMs) { clearInterval(iv); pending.delete(id); res(got); } }, 20);
    });
  },
  deliver,
};
if (runtime.clustered) process.on('message', (m) => { if (m && m.bd) deliver(m.bd); });

// Báo mọi tiến trình khác làm mới bộ nhớ đệm (vd. 'tenant', 'domains', 'gateway:sms').
runtime.invalidate = (name, payload) => runtime.bus.emit('inval:' + name, payload ?? null);
runtime.onInvalidate = (name, fn) => runtime.bus.on('inval:' + name, fn);

module.exports = runtime;
