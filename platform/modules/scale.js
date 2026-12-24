// Mô-đun nền tảng "scale": chạy nhiều tiến trình, Redis (tùy chọn) và giới hạn tốc độ ở cổng vào, cấu hình ở /platform > Cấu hình hệ thống.
//   GET  /api/platform/scale/status    tiến trình (pid, thời gian chạy, bộ nhớ, số yêu cầu), Redis, giới hạn tốc độ, số lần bị chặn  (mọi tài khoản quản trị xem được)
//   GET|PUT /api/platform/scale/config cấu hình (chỉ tài khoản toàn quyền sửa, nhập lại mật khẩu của mình; địa chỉ Redis lưu mã hóa)
//   POST /api/platform/scale/restart   khởi động lại cuốn chiếu các tiến trình (chỉ toàn quyền, nhập lại mật khẩu; cần WORKERS >= 2)
// Biến môi trường REDIS_URL và WORKERS, nếu có, được ưu tiên hơn giá trị lưu ở giao diện (giống nơi cài đặt máy chủ ghi cố định).
// RL_MODE / RL_AUTH / RL_FORM / RL_API / RL_ALLOW: giá trị đặt ở giao diện ghi đè biến môi trường cùng tên (giống cổng gửi tin).
// Số WORKERS còn được ghi ra <DATA_DIR>/scale.json để tiến trình điều phối (đọc trước khi mở CSDL) biết số tiến trình cần chạy.
// Xem docs/guide/quan-tri-he-thong/nhieu-tien-trinh-redis-gioi-han.md.
'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const G = require('./gateway/store');
const runtime = require('../../core/runtime');
const { createRedis, parseUrl } = require('../../core/redis');
const { parseAllow, mergeSnapshots, DEFAULTS, RULE_LABEL } = require('../../core/ratelimit');
const { rateLimiter } = require('../../core/app');

const MAX_WORKERS = 8;
const redisUrl = (key) => (v) => { try { parseUrl(v); } catch (e) { const x = new Error(e.message); x.status = 400; x.field = key; throw x; } return v; };
const allowList = (key) => (v) => {
  if (v.length > 1500) { const e = new Error('Tối đa 1500 ký tự'); e.status = 400; e.field = key; throw e; }
  const { list, bad } = parseAllow(v);
  if (bad.length) { const e = new Error('Không đúng dạng IP hoặc CIDR: ' + bad.slice(0, 3).join(', ')); e.status = 400; e.field = key; throw e; }
  return v.split(/[\s,;]+/).filter(Boolean).join(', ');
};
const workersCheck = (key) => (v) => {
  if (v === 'auto') return v;
  const n = Number(v);
  if (!Number.isInteger(n) || n < 1 || n > MAX_WORKERS) { const e = new Error(`Số tiến trình từ 1 đến ${MAX_WORKERS}, hoặc "auto"`); e.status = 400; e.field = key; throw e; }
  return String(n);
};

const FIELDS = [
  G.field('WORKERS', 'Số tiến trình', workersCheck, { group: 'proc', kind: 'text', hint: `1 = một tiến trình như bình thường. "auto" = theo số lõi CPU (tối đa ${MAX_WORKERS}). Có hiệu lực khi khởi động lại.` }),
  G.field('REDIS_URL', 'Địa chỉ Redis', redisUrl, { group: 'redis', secret: true, kind: 'text', hint: 'vd. redis://:mat-khau@127.0.0.1:6379/0 (rediss:// nếu có TLS). Để trống = không dùng Redis. Biến môi trường REDIS_URL, nếu có, được ưu tiên.' }),
  G.field('RL_MODE', 'Giới hạn tốc độ', G.pick(['auto', 'on', 'off']), { group: 'rate', kind: 'select', options: [{ value: 'auto', label: 'Tự động (bật khi chạy thật)' }, { value: 'on', label: 'Bật' }, { value: 'off', label: 'Tắt' }] }),
  G.field('RL_AUTH', 'Đăng nhập, mật khẩu, OTP: tối đa mỗi phút mỗi IP', G.int(1, 100000), { group: 'rate', kind: 'number', hint: `Mặc định ${DEFAULTS.auth}` }),
  G.field('RL_FORM', 'Biểu mẫu công khai (đặt lịch, khảo sát...): tối đa mỗi phút mỗi IP', G.int(1, 100000), { group: 'rate', kind: 'number', hint: `Mặc định ${DEFAULTS.form}` }),
  G.field('RL_API', 'Yêu cầu khác (API, trang): tối đa mỗi phút mỗi IP', G.int(1, 1000000), { group: 'rate', kind: 'number', hint: `Mặc định ${DEFAULTS.api}. Phòng khám dùng chung một IP (mạng nội bộ) cần đặt cao hơn.` }),
  G.field('RL_ALLOW', 'IP / CIDR luôn được phép (không giới hạn)', allowList, { group: 'rate', kind: 'text', hint: 'Cách nhau bằng dấu phẩy, vd. 203.0.113.5, 10.0.0.0/8, 2001:db8::/32' }),
];

function migrate(pdb) { G.migrate(pdb); }

function routes(pr, pctx) {
  const { pdb, PC, audit, fail, services, log, dataDir } = pctx;
  const S = G.store(pdb, PC);
  const int = (v, d) => { const n = Number(v); return Number.isInteger(n) && n > 0 ? n : d; };
  const saved = () => S.env('scale');   // { ...process.env, ...giá trị đã lưu }
  const view = () => Object.fromEntries(S.view('scale', FIELDS).map((f) => [f.key, f]));

  // ---- Giới hạn tốc độ: cấu hình cho core/ratelimit.js (đọc lại mỗi 2 giây)
  const edgeConfig = () => {
    const v = saved();
    return { mode: ['auto', 'on', 'off'].includes(v.RL_MODE) ? v.RL_MODE : 'auto', auth: int(v.RL_AUTH, DEFAULTS.auth), form: int(v.RL_FORM, DEFAULTS.form),
      api: int(v.RL_API, DEFAULTS.api), allow: String(v.RL_ALLOW || '') };
  };

  // ---- Redis
  let redisCur = null, redisErr = null;
  const redisSource = () => (String(process.env.REDIS_URL || '').trim() ? 'env' : view().REDIS_URL?.source === 'ui' ? 'ui' : null);
  const redisWanted = () => (String(process.env.REDIS_URL || '').trim() || String(S.env('scale').REDIS_URL || '').trim() || '').trim();
  function applyRedis() {
    const url = process.env.REDIS_URL?.trim() || String(S.env('scale').REDIS_URL || '').trim();
    if ((url || '') === (redisCur || '')) return;
    redisCur = url || null; redisErr = null;
    if (!url) { runtime.detachRedis(); return; }
    try { runtime.attachRedis(createRedis(url, { log }), log); }
    catch (e) { redisErr = String(e.message).slice(0, 200); runtime.detachRedis(); log('[redis] cấu hình không dùng được:', redisErr); }
  }
  // Số tiến trình mong muốn: WORKERS (môi trường) > giao diện > 1. Ghi ra scale.json cho tiến trình điều phối.
  const workersWanted = () => String(process.env.WORKERS || '').trim() || String(S.env('scale').WORKERS || '').trim() || '1';
  function writeWorkersFile() {
    try {
      const file = path.join(dataDir, 'scale.json'), v = String(view().WORKERS?.source === 'ui' ? S.env('scale').WORKERS : '').trim();
      if (v) fs.writeFileSync(file, JSON.stringify({ workers: v }) + '\n'); else fs.rmSync(file, { force: true });
    } catch (e) { log('[scale] không ghi được scale.json:', e.message); }
  }
  const apply = () => { applyRedis(); pctx.edge.reset(); };
  runtime.onInvalidate('gateway', (ch) => { if (ch === 'scale' || ch == null) apply(); });   // tiến trình khác vừa lưu cấu hình
  services.scale = { edgeConfig, apply };
  apply();
  if (!runtime.clustered) runtime.workers = 1;

  // ---- Số liệu từng tiến trình
  const procInfo = () => {
    const m = process.memoryUsage(), e = pctx.edge.snapshot();
    return { pid: process.pid, host: os.hostname(), index: runtime.workerIndex, leader: runtime.isLeader(), uptime_s: Math.round((Date.now() - runtime.startedAt) / 1000),
      rss_mb: Math.round(m.rss / 1048576), requests: runtime.metrics.requests, inflight: runtime.metrics.inflight, errors5xx: runtime.metrics.errors5xx, edge: e };
  };
  runtime.bus.on('scale:stats', () => procInfo());
  // Chỉ để kiểm thử tự động (tests/cluster.test.js): việc nền mẫu, ghi pid của tiến trình đang chạy nó. Không đặt ở máy thật.
  if (process.env.SCALE_TEST_PROBE) {
    const probe = process.env.SCALE_TEST_PROBE;
    setInterval(runtime.leaderOnly(() => { try { fs.appendFileSync(probe, process.pid + '\n'); } catch { /* bỏ qua */ } }), 200).unref();
  }

  pr.get('/api/platform/scale/status', 'sysadmin', async () => {
    const mine = procInfo(), others = await runtime.bus.request('scale:stats', null, 700);
    const seen = new Set([`${mine.host}:${mine.pid}`]), list = [mine];
    for (const o of others) { const k = `${o.host}:${o.pid}`; if (!seen.has(k)) { seen.add(k); list.push(o); } }
    list.sort((a, b) => (a.host === b.host ? 0 : a.host < b.host ? -1 : 1) || (a.index || 0) - (b.index || 0) || a.pid - b.pid);
    const merged = mergeSnapshots(list.map((p) => p.edge));
    const cfg = pctx.edge.cfg(), r = runtime.redis?.status?.() || null, v = view();
    return {
      processes: list.map(({ edge, ...p }) => p),
      mode: { clustered: runtime.clustered, running_workers: runtime.clustered ? runtime.workers : 1, wanted_workers: workersWanted(), workers_source: String(process.env.WORKERS || '').trim() ? 'env' : v.WORKERS?.source === 'ui' ? 'ui' : null,
        shared_state: !!runtime.shared, leader_source: runtime.leaderSource(), max_workers: MAX_WORKERS, platform: process.platform,
        can_restart: runtime.clustered && typeof process.send === 'function' },
      redis: { configured: !!redisWanted(), source: redisSource(), ...(r || { state: redisCur ? 'down' : 'off' }), error: redisErr || r?.error || null },
      rate: { enabled: pctx.edge.enabled(), mode: cfg.mode, production: process.env.NODE_ENV === 'production', limits: { auth: cfg.auth, form: cfg.form, api: cfg.api }, allow: String(saved().RL_ALLOW || ''),
        window_s: 60, labels: RULE_LABEL, blocked_last_hour: { auth: 0, form: 0, api: 0, ...merged.blocked_last_hour }, top: merged.top },
    };
  });

  // GET / PUT cấu hình (xác nhận mật khẩu, mã hóa, chỉ toàn quyền sửa): dùng chung mountConfig của cổng gửi tin.
  G.mountConfig(pr, pctx, { channel: 'scale', fields: FIELDS, S, status: () => { apply(); writeWorkersFile(); return { ok: true, restart_needed: true }; }, rateLimiter });

  // Khởi động lại cuốn chiếu: tiến trình điều phối thay từng tiến trình một, không rớt yêu cầu. Cũng áp dụng số WORKERS mới.
  const rl = rateLimiter({ windowMs: 15 * 60e3 });
  pr.post('/api/platform/scale/restart', 'sysadmin', (q) => {
    const k = `scale-restart:${q.admin.id}`;
    if (rl.count(k) >= 5) fail(429, 'Nhập sai mật khẩu quá nhiều lần. Thử lại sau 15 phút.');
    const a = pdb.get('SELECT password_hash FROM platform_admins WHERE id = ?', q.admin.id);
    if (!a || !pctx.C.verifyPassword(String(q.body?.password || ''), a.password_hash)) { rl.note(k); fail(400, 'Mật khẩu không đúng', { field: 'password' }); }
    if (!runtime.clustered || typeof process.send !== 'function') fail(409, 'Chỉ khởi động lại cuốn chiếu được khi đang chạy từ 2 tiến trình trở lên (WORKERS=2...). Một tiến trình thì khởi động lại máy chủ.');
    process.send({ bdcmd: 'rolling' });
    audit(q.admin, q.ip, 'scale_restart', null, null);
    return { ok: true };
  }, { super: true });
}

module.exports = { name: 'scale', migrate, routes, FIELDS, MAX_WORKERS };
