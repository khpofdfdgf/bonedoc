// Giới hạn tốc độ ở CỔNG VÀO, trước khi định tuyến (core/platform.js gọi trong http.createServer).
// Chống dò mật khẩu / OTP, chống tràn yêu cầu từ một địa chỉ. Khác rateLimiter() của từng tính năng (đếm lần SAI): đây đếm MỌI yêu cầu.
// Nhóm luật (mỗi nhóm một bộ đếm riêng theo "IP bucket" - IPv6 gộp /64, xem core/ipbucket.js):
//   auth  : đăng nhập / 2FA / OTP / đổi mật khẩu / xác nhận bằng mật khẩu / đăng ký dùng thử (POST, PUT)     mặc định 20 lần / phút
//   form  : biểu mẫu công khai (POST /api/public/*, /api/platform/public/*, khảo sát)                        mặc định 30 lần / phút
//   api   : mọi yêu cầu còn lại tới /api và các trang động                                                   mặc định 600 lần / phút
//   Miễn: tệp tĩnh (js, css, ảnh, /assets...), /healthz, /readyz, webhook của nhà cung cấp (đã kiểm chữ ký: SMS DLR, ngân hàng, Zalo, thiết bị xét nghiệm).
// Bộ đếm: Redis (nếu cấu hình và đang chạy) -> kho dùng chung runtime.db (khi chạy nhiều tiến trình) -> bộ nhớ.
// Redis lỗi: tự quay về kho dùng chung / bộ nhớ (mở cửa khi lỗi), không chặn người dùng.
// Danh sách IP / CIDR cho phép: bỏ qua mọi giới hạn. Số lần bị chặn và IP bị chặn nhiều nhất chỉ giữ trong bộ nhớ (tối đa 24 giờ), không ghi đĩa.
const net = require('node:net');
const { ipBucket } = require('./ipbucket');

const WINDOW_MS = 60e3;
const DEFAULTS = { mode: 'auto', auth: 20, form: 30, api: 600, allow: [] };
const RULE_LABEL = { auth: 'Đăng nhập, mật khẩu, OTP', form: 'Biểu mẫu công khai', api: 'Yêu cầu khác (API, trang)' };

const STATIC_RE = /\.(?:js|mjs|css|map|png|jpe?g|gif|webp|avif|svg|ico|woff2?|ttf|otf|webmanifest|json|txt|xml|mp4|webm|mp3|pdf|wasm)$/i;
const STATIC_DIR = /^\/(?:assets|icons|fonts|images|img|static)\//;
// Webhook / thiết bị: có chữ ký hoặc khóa riêng, bên gọi là máy chủ của nhà cung cấp (dùng chung IP) nên không giới hạn theo IP.
const HOOK_RE = /^\/api\/(?:platform\/public\/sms\/dlr\/|platform\/billing\/bank-notify|zalobot\/webhook|crm\/zalo\/callback|adm\/lis\/|bank\/)/;
const AUTH_POST = [
  // /api/auth/qr/poll: máy tính hỏi trạng thái mã QR mỗi ~2 giây (30 lần / phút): tính vào nhóm 'api', không phải 'auth'.
  /^\/api\/auth\/(?!logout$|qr\/poll$)/, /^\/api\/platform\/(?:login|password|2fa)(?:\/|$)/, /^\/api\/patient\/auth\/(?!logout)/,
  /^\/api\/patient\/account\/(?:password|contact)(?:\/|$)/, /^\/api\/patient\/links\/claim\//, /^\/api\/platform\/public\/trial(?:\/|$)/,
  /^\/api\/platform\/key-recovery$/, /^\/api\/platform\/admins(?:\/|$)/, /^\/api\/platform\/[a-z-]+\/config$/, /^\/api\/platform\/tenants\/[^/]+\/owner\/(?:reset|transfer)$/,
];
const FORM_POST = [/^\/api\/public\//, /^\/api\/platform\/public\//, /^\/api\/crm\/survey\//];

// Phân loại yêu cầu -> 'auth' | 'form' | 'api' | null (miễn).
function classify(method, pathname) {
  if (pathname === '/healthz' || pathname === '/readyz') return null;
  if (!pathname.startsWith('/api/')) return STATIC_RE.test(pathname) || STATIC_DIR.test(pathname) ? null : 'api';
  if (HOOK_RE.test(pathname)) return null;
  const write = method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS';
  if (write && AUTH_POST.some((re) => re.test(pathname))) return 'auth';
  if (write && FORM_POST.some((re) => re.test(pathname))) return 'form';
  return 'api';
}

// ---- IP / CIDR
function parseAddr(s) {
  s = String(s ?? '').trim().toLowerCase();
  const z = s.indexOf('%'); if (z >= 0) s = s.slice(0, z);
  if (s.startsWith('[') && s.endsWith(']')) s = s.slice(1, -1);
  if (net.isIPv4(s)) return { v: 4, n: s.split('.').reduce((a, o) => (a << 8n) | BigInt(o), 0n) };
  if (!net.isIPv6(s)) return null;
  const tail = /^(.*:)(\d+\.\d+\.\d+\.\d+)$/.exec(s);
  if (tail) { const o = tail[2].split('.').map(Number); s = tail[1] + ((o[0] << 8) | o[1]).toString(16) + ':' + ((o[2] << 8) | o[3]).toString(16); }
  let g;
  if (s.includes('::')) { const [a, b] = s.split('::'), l = a ? a.split(':') : [], r = b ? b.split(':') : []; g = [...l, ...Array(8 - l.length - r.length).fill('0'), ...r]; } else g = s.split(':');
  if (g.length !== 8) return null;
  const n = g.reduce((a, x) => (a << 16n) | BigInt(parseInt(x, 16) || 0), 0n);
  if ((n >> 32n) === 0xffffn) return { v: 4, n: n & 0xffffffffn };   // ::ffff:a.b.c.d
  return { v: 6, n };
}
// "1.2.3.4", "10.0.0.0/8", "2001:db8::/32" -> { v, n, bits } hoặc null nếu sai dạng.
function parseCidr(s) {
  const [a, len] = String(s ?? '').trim().split('/');
  const p = parseAddr(a); if (!p) return null;
  const max = p.v === 4 ? 32 : 128;
  const bits = len === undefined ? max : /^\d{1,3}$/.test(len) ? Number(len) : -1;
  if (bits < 0 || bits > max) return null;
  return { ...p, bits, max };
}
function inList(ip, list) {
  const p = parseAddr(ip); if (!p) return false;
  return list.some((c) => c.v === p.v && (c.bits === 0 || (p.n >> BigInt(c.max - c.bits)) === (c.n >> BigInt(c.max - c.bits))));
}
// Chuỗi người dùng nhập (tách bằng dấu phẩy / xuống dòng) -> { list, bad: [mục sai] }
function parseAllow(text) {
  const list = [], bad = [];
  for (const raw of String(text ?? '').split(/[\s,;]+/).filter(Boolean)) { const c = parseCidr(raw); if (c) list.push(c); else bad.push(raw); }
  return { list, bad };
}

function createEdge({ getConfig, runtime, log = () => {} }) {
  const mem = new Map();       // khóa -> { n, exp }
  const blocked = new Map();   // luật -> Map(phút -> số lần)
  const top = new Map();       // IP bucket -> { n, last, rules: {luật: n} }
  let cfgCache = null, cfgAt = 0, warned = false;
  const cfg = () => {
    const t = Date.now();
    if (!cfgCache || t - cfgAt > 2000) {
      const c = { ...DEFAULTS, ...(getConfig?.() || {}) };
      cfgCache = { ...c, allowList: parseAllow(Array.isArray(c.allow) ? c.allow.join(',') : c.allow).list }; cfgAt = t;
    }
    return cfgCache;
  };
  const sweepMem = () => { const t = Date.now(); for (const [k, v] of mem) if (v.exp <= t) mem.delete(k); };
  setInterval(sweepMem, 60e3).unref?.();
  const enabled = (c) => c.mode === 'on' || (c.mode === 'auto' && process.env.NODE_ENV === 'production');

  // Tăng bộ đếm cửa sổ hiện tại, trả số lần (kể cả lần này).
  async function bump(rule, bucket) {
    const start = Math.floor(Date.now() / WINDOW_MS) * WINDOW_MS, key = `rl:${rule}:${bucket}:${start}`;
    const r = runtime.redis;
    if (r?.up) {
      try {
        const out = await r.pipeline([['INCR', r.key(key)], ['PEXPIRE', r.key(key), WINDOW_MS * 2]]);
        if (typeof out[0] === 'number') { warned = false; return { n: out[0], via: 'redis' }; }
      } catch { /* quay về kho dùng chung / bộ nhớ */ }
      if (!warned) { warned = true; log('[giới hạn tốc độ] Redis lỗi, tạm đếm bằng bộ nhớ / kho dùng chung.'); }
    }
    if (runtime.shared) { try { return { n: runtime.shared.incrWindow('edge', `${rule}:${bucket}`, WINDOW_MS), via: 'shared' }; } catch { /* quay về bộ nhớ */ } }
    let e = mem.get(key); if (!e) mem.set(key, (e = { n: 0, exp: start + WINDOW_MS * 2 }));
    return { n: ++e.n, via: 'memory' };
  }

  function recordBlock(rule, bucket) {
    const now = Date.now(), min = Math.floor(now / 60e3);
    let m = blocked.get(rule); if (!m) blocked.set(rule, (m = new Map()));
    m.set(min, (m.get(min) || 0) + 1);
    for (const k of m.keys()) if (k < min - 60) m.delete(k);
    let t = top.get(bucket); if (!t) top.set(bucket, (t = { n: 0, last: 0, rules: {} }));
    t.n++; t.last = now; t.rules[rule] = (t.rules[rule] || 0) + 1;
    if (top.size > 500) { for (const [k, v] of top) if (now - v.last > 864e5) top.delete(k); for (const k of top.keys()) { if (top.size <= 400) break; top.delete(k); } }
  }

  // Trả { ok, headers, status?, retry?, rule? }. Không ném lỗi.
  async function check(req, pathname, ip) {
    const c = cfg();
    if (!enabled(c)) return { ok: true };
    const rule = classify(req.method, pathname);
    if (!rule) return { ok: true };
    if (c.allowList.length && inList(ip, c.allowList)) return { ok: true };
    const bucket = ipBucket(ip) || 'khong-ro';
    const limit = Math.max(1, Number(c[rule]) || DEFAULTS[rule]);
    let n;
    try { ({ n } = await bump(rule, bucket)); } catch { return { ok: true }; }
    const reset = Math.max(1, Math.ceil((WINDOW_MS - (Date.now() % WINDOW_MS)) / 1000));
    const headers = { 'RateLimit-Limit': String(limit), 'RateLimit-Remaining': String(Math.max(0, limit - n)), 'RateLimit-Reset': String(reset) };
    if (n <= limit) return { ok: true, headers };
    recordBlock(rule, bucket);
    return { ok: false, status: 429, retry: reset, rule, headers: { ...headers, 'Retry-After': String(reset) } };
  }

  // Số liệu trong tiến trình này (gộp giữa các tiến trình ở platform/modules/scale.js).
  function snapshot() {
    const min = Math.floor(Date.now() / 60e3), byRule = {};
    for (const [rule, m] of blocked) { let n = 0; for (const [k, v] of m) if (k > min - 60) n += v; byRule[rule] = n; }
    const t = Date.now() - 864e5;
    return { blocked_last_hour: byRule, top: [...top].filter(([, v]) => v.last > t).map(([bucket, v]) => ({ bucket, n: v.n, last: new Date(v.last).toISOString(), rules: v.rules })) };
  }
  return { check, snapshot, cfg, enabled: () => enabled(cfg()), reset() { cfgCache = null; } };
}

// Gộp nhiều bản snapshot (mỗi tiến trình một bản).
function mergeSnapshots(list) {
  const by = {}, top = new Map();
  for (const s of list) {
    for (const [r, n] of Object.entries(s.blocked_last_hour || {})) by[r] = (by[r] || 0) + n;
    for (const t of s.top || []) {
      const e = top.get(t.bucket) || { bucket: t.bucket, n: 0, last: t.last, rules: {} };
      e.n += t.n; if (t.last > e.last) e.last = t.last;
      for (const [r, n] of Object.entries(t.rules || {})) e.rules[r] = (e.rules[r] || 0) + n;
      top.set(t.bucket, e);
    }
  }
  return { blocked_last_hour: by, top: [...top.values()].sort((a, b) => b.n - a.n).slice(0, 20) };
}

module.exports = { createEdge, classify, parseAllow, parseCidr, inList, mergeSnapshots, DEFAULTS, RULE_LABEL, WINDOW_MS };
