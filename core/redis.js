// Máy khách Redis không phụ thuộc thư viện ngoài (node:net / node:tls, giao thức RESP2).
//   const r = createRedis('redis://user:mat-khau@127.0.0.1:6379/0', { prefix: 'bonedoc:', log });
//   await r.cmd('SET', r.key('a'), '1', 'PX', 5000);      // lệnh đơn, trả Promise (lỗi / quá hạn -> reject)
//   await r.pipeline([['INCR', k], ['PEXPIRE', k, 60000]]);   // gửi một lượt, trả mảng kết quả (lỗi từng lệnh là đối tượng Error)
//   r.subscribe('kenh', (msg) => ...); r.publish('kenh', 'noi dung');   // kết nối riêng cho pub/sub
//   r.status() -> { configured, state: 'up' | 'down' | 'connecting', latency_ms, version, host, db, since, error }
// Quy ước an toàn:
//   - KHÔNG BAO GIỜ ghi mật khẩu ra nhật ký / trạng thái (mọi thông báo lỗi được lọc, địa chỉ chỉ hiện host:port).
//   - Chạy "mở cửa khi lỗi" (fail-open): mất kết nối thì lệnh báo lỗi ngay (không xếp hàng chờ), nơi dùng quay về xử lý nội bộ;
//     nhật ký chỉ ghi MỘT dòng khi mất và MỘT dòng khi nối lại. Tự nối lại với thời gian chờ tăng dần (tối đa 10 giây).
const net = require('node:net');
const tls = require('node:tls');

// ---- Đọc RESP2 theo từng đoạn dữ liệu
class Parser {
  constructor(onReply) { this.buf = Buffer.alloc(0); this.onReply = onReply; }
  push(chunk) {
    this.buf = this.buf.length ? Buffer.concat([this.buf, chunk]) : chunk;
    for (;;) {
      const r = this.read(0);
      if (!r) break;
      this.buf = this.buf.subarray(r.end);
      this.onReply(r.value);
    }
  }
  // Đọc một giá trị tại vị trí pos; trả { value, end } hoặc null nếu chưa đủ dữ liệu.
  read(pos) {
    const b = this.buf;
    if (pos >= b.length) return null;
    const nl = b.indexOf('\r\n', pos);
    if (nl < 0) return null;
    const t = String.fromCharCode(b[pos]), line = b.toString('utf8', pos + 1, nl), next = nl + 2;
    if (t === '+') return { value: line, end: next };
    if (t === '-') return { value: new Error(line), end: next };
    if (t === ':') return { value: Number(line), end: next };
    if (t === '$') {
      const n = Number(line);
      if (n < 0) return { value: null, end: next };
      if (b.length < next + n + 2) return null;
      return { value: b.toString('utf8', next, next + n), end: next + n + 2 };
    }
    if (t === '*') {
      const n = Number(line);
      if (n < 0) return { value: null, end: next };
      const out = []; let p = next;
      for (let i = 0; i < n; i++) { const r = this.read(p); if (!r) return null; out.push(r.value); p = r.end; }
      return { value: out, end: p };
    }
    throw new Error('Redis: dữ liệu trả về không đúng giao thức');
  }
}

const encode = (args) => {
  const parts = [`*${args.length}\r\n`];
  for (const a of args) {
    const s = Buffer.isBuffer(a) ? a : Buffer.from(String(a), 'utf8');
    parts.push(`$${s.length}\r\n`, s, '\r\n');
  }
  return Buffer.concat(parts.map((p) => (Buffer.isBuffer(p) ? p : Buffer.from(p))));
};

// Địa chỉ -> { tls, host, port, user, password, db }. Ném lỗi (không kèm mật khẩu) nếu sai dạng.
function parseUrl(url) {
  let u;
  try { u = new URL(String(url).trim()); } catch { throw new Error('Địa chỉ Redis không hợp lệ (dạng redis://máy:6379 hoặc rediss://máy:6380)'); }
  if (u.protocol !== 'redis:' && u.protocol !== 'rediss:') throw new Error('Địa chỉ Redis phải bắt đầu bằng redis:// hoặc rediss://');
  if (!u.hostname) throw new Error('Địa chỉ Redis thiếu tên máy');
  const dbn = u.pathname && u.pathname !== '/' ? Number(u.pathname.slice(1)) : 0;
  if (!Number.isInteger(dbn) || dbn < 0 || dbn > 255) throw new Error('Số CSDL Redis phải từ 0 đến 255');
  return { tls: u.protocol === 'rediss:', host: u.hostname.replace(/^\[|\]$/g, ''), port: Number(u.port || 6379),
    user: u.username ? decodeURIComponent(u.username) : '', password: u.password ? decodeURIComponent(u.password) : '', db: dbn };
}

// Xóa mật khẩu khỏi chuỗi bất kỳ (thông báo lỗi, địa chỉ).
function redact(s, cfg) {
  let out = String(s ?? '');
  if (cfg?.password) out = out.split(cfg.password).join('***');
  return out.replace(/(rediss?:\/\/)[^@\s/]*@/gi, '$1***@');
}

class Conn {
  constructor(cfg, o, mode) {
    this.cfg = cfg; this.o = o; this.mode = mode;   // mode: 'cmd' | 'sub'
    this.sock = null; this.state = 'connecting'; this.queue = []; this.attempt = 0; this.closed = false;
    this.version = null; this.error = null; this.since = Date.now(); this.timer = null;
    this.subs = new Map();   // kênh -> Set(fn)  (chỉ chế độ sub)
    this.onState = () => {};
    this.connect();
  }
  connect() {
    if (this.closed) return;
    this.state = 'connecting';
    const { cfg } = this;
    const opts = { host: cfg.host, port: cfg.port };
    const sock = cfg.tls ? tls.connect({ ...opts, servername: net.isIP(cfg.host) ? undefined : cfg.host }) : net.connect(opts);
    this.sock = sock; sock.setNoDelay(true); sock.setKeepAlive(true, 15000);
    const parser = new Parser((v) => this.reply(v));
    sock.on('data', (d) => { if (sock !== this.sock) return; try { parser.push(d); } catch (e) { this.fail(e); } });
    sock.on('error', (e) => { if (sock === this.sock) this.fail(e); });
    sock.on('close', () => { if (sock === this.sock) this.fail(new Error('Mất kết nối')); });
    sock.setTimeout(this.o.connectTimeoutMs, () => { if (sock === this.sock && this.state === 'connecting') this.fail(new Error('Quá hạn khi kết nối')); });
    sock.on(cfg.tls ? 'secureConnect' : 'connect', () => { sock.setTimeout(0); this.handshake(sock).catch((e) => this.fail(e)); });
  }
  async handshake(sock) {
    const { cfg } = this;
    // Bắt tay: mọi lệnh đi thẳng qua send() (trạng thái chưa 'up').
    if (cfg.password) await this.send(cfg.user ? ['AUTH', cfg.user, cfg.password] : ['AUTH', cfg.password], true);
    if (cfg.db) await this.send(['SELECT', cfg.db], true);
    if (this.mode === 'cmd') {
      try { const info = String(await this.send(['INFO', 'server'], true)); this.version = /redis_version:([^\r\n]+)/.exec(info)?.[1] || null; } catch { /* không bắt buộc */ }
    }
    if (sock !== this.sock || this.closed) return;
    this.state = 'up'; this.attempt = 0; this.error = null; this.since = Date.now();
    if (this.mode === 'sub') for (const ch of this.subs.keys()) this.sock.write(encode(['SUBSCRIBE', ch]));
    this.onState('up');
  }
  reply(v) {
    if (this.mode === 'sub' && Array.isArray(v)) {
      if (v[0] === 'message') for (const fn of this.subs.get(v[1]) || []) { try { fn(v[2], v[1]); } catch { /* người nghe lỗi không làm hỏng kết nối */ } }
      return;   // xác nhận subscribe / pong: bỏ qua
    }
    const w = this.queue.shift();
    if (!w) return;
    clearTimeout(w.t);
    if (v instanceof Error) w.rej(v); else w.res(v);
  }
  // Gửi một lệnh. boot=true: dùng trong bắt tay (chưa 'up').
  send(args, boot = false) {
    return new Promise((res, rej) => {
      if (!boot && this.state !== 'up') return rej(new Error('Redis chưa sẵn sàng'));
      if (!this.sock) return rej(new Error('Redis chưa sẵn sàng'));
      const w = { res, rej, t: null };
      w.t = setTimeout(() => { rej(new Error('Quá hạn chờ Redis')); this.fail(new Error('Quá hạn chờ Redis')); }, this.o.timeoutMs);
      w.t.unref?.();
      this.queue.push(w);
      this.sock.write(encode(args));
    });
  }
  // Nhiều lệnh một lượt: gửi liền, nhận theo thứ tự. Lỗi từng lệnh nằm trong mảng kết quả.
  pipeline(cmds) {
    if (this.state !== 'up' || !this.sock) return Promise.reject(new Error('Redis chưa sẵn sàng'));
    return Promise.all(cmds.map((c) => this.send(c).catch((e) => e)));
  }
  fail(err) {
    if (this.closed) return;
    const prev = this.state;
    try { this.sock?.destroy(); } catch { /* bỏ qua */ }
    this.sock = null; this.state = 'down';
    this.error = redact(err?.message || err, this.cfg).slice(0, 200);
    for (const w of this.queue.splice(0)) { clearTimeout(w.t); w.rej(new Error(this.error)); }
    if (prev !== 'down') { this.since = Date.now(); this.onState('down'); }
    clearTimeout(this.timer);
    const wait = Math.min(10000, 200 * 2 ** Math.min(this.attempt++, 6)) * (0.8 + Math.random() * 0.4);
    this.timer = setTimeout(() => this.connect(), wait); this.timer.unref?.();
  }
  close() {
    this.closed = true; clearTimeout(this.timer);
    for (const w of this.queue.splice(0)) { clearTimeout(w.t); w.rej(new Error('Đã đóng')); }
    try { this.sock?.destroy(); } catch { /* bỏ qua */ }
  }
}

function createRedis(url, { prefix = 'bonedoc:', timeoutMs = 1500, connectTimeoutMs = 3000, log = () => {}, label = 'redis' } = {}) {
  const cfg = parseUrl(url);
  const o = { timeoutMs, connectTimeoutMs };
  const listeners = [];
  let latency = null, sub = null, warned = false, lastUp = null;
  const note = (state, c) => {
    if (state === 'down' && !warned) { warned = true; try { log(`[${label}] mất kết nối tới ${cfg.host}:${cfg.port} (${c.error || 'lỗi'}). Chạy bằng bộ nhớ nội bộ, tự nối lại.`); } catch { /* bỏ qua */ } }
    if (state === 'up' && warned) { warned = false; try { log(`[${label}] đã nối lại ${cfg.host}:${cfg.port}.`); } catch { /* bỏ qua */ } }
    if (state === 'up') lastUp = Date.now();
    for (const fn of listeners) { try { fn(state); } catch { /* bỏ qua */ } }
  };
  const main = new Conn(cfg, o, 'cmd');
  main.onState = (s) => note(s, main);
  const ping = setInterval(async () => {
    if (main.state !== 'up') { latency = null; return; }
    const t = process.hrtime.bigint();
    try { await main.send(['PING']); latency = Math.max(0.01, Number(process.hrtime.bigint() - t) / 1e6); } catch { latency = null; }
  }, 5000);
  ping.unref?.();
  const self = {
    config: { host: cfg.host, port: cfg.port, db: cfg.db, tls: cfg.tls },
    prefix,
    key: (s) => prefix + s,
    cmd: (...args) => main.send(args.flat()),
    pipeline: (cmds) => main.pipeline(cmds),
    get up() { return main.state === 'up'; },
    onState(fn) { listeners.push(fn); },
    async measure() {
      if (main.state !== 'up') return null;
      const t = process.hrtime.bigint();
      try { await main.send(['PING']); latency = Math.max(0.01, Number(process.hrtime.bigint() - t) / 1e6); } catch { latency = null; }
      return latency;
    },
    publish: (channel, message) => main.send(['PUBLISH', prefix + channel, message]),
    subscribe(channel, fn) {
      const ch = prefix + channel;
      if (!sub) { sub = new Conn(cfg, o, 'sub'); sub.onState = () => {}; }
      let set = sub.subs.get(ch);
      if (!set) { set = new Set(); sub.subs.set(ch, set); if (sub.state === 'up') sub.sock.write(encode(['SUBSCRIBE', ch])); }
      set.add(fn);
    },
    status() {
      return { configured: true, state: main.state, latency_ms: latency == null ? null : Math.round(latency * 100) / 100, version: main.version,
        host: `${cfg.host}:${cfg.port}`, db: cfg.db, tls: cfg.tls, since: new Date(main.since).toISOString(), last_up: lastUp ? new Date(lastUp).toISOString() : null,
        error: main.state === 'up' ? null : (main.error || null) };
    },
    close() { clearInterval(ping); main.close(); sub?.close(); },
  };
  return self;
}

module.exports = { createRedis, parseUrl, redact, Parser, encode };
