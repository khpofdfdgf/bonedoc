// Máy chủ Redis giả (node:net, RESP2) để kiểm thử core/redis.js và giới hạn tốc độ. Chỉ hỗ trợ vài lệnh dùng trong dự án.
//   const f = await startFake({ password: 'bi-mat' });  f.port; f.dropAll() (cắt mọi kết nối); f.stop(); f.log (các lệnh đã nhận)
const net = require('node:net');
const { Parser } = require('../../core/redis');

const bulk = (s) => (s == null ? '$-1\r\n' : `$${Buffer.byteLength(String(s))}\r\n${s}\r\n`);
const arr = (a) => `*${a.length}\r\n${a.map((x) => (typeof x === 'number' ? `:${x}\r\n` : bulk(x))).join('')}`;

function startFake({ password = '', port = 0, version = '7.2.4' } = {}) {
  const data = new Map(), subs = new Map(), socks = new Set(), log = [];
  const state = { slow: false, hold: false };
  const live = (k) => { const e = data.get(k); if (e && e.exp && e.exp < Date.now()) { data.delete(k); return null; } return e || null; };
  const server = net.createServer((sock) => {
    socks.add(sock); sock.on('close', () => { socks.delete(sock); for (const s of subs.values()) s.delete(sock); }); sock.on('error', () => {});
    let authed = !password;
    const parser = new Parser((cmd) => {
      const [name, ...a] = cmd; const N = String(name).toUpperCase();
      log.push([N, ...a.map(String)]);
      const w = (s) => { if (!sock.destroyed) sock.write(s); };
      if (N === 'AUTH') { const pw = a[a.length - 1]; if (pw === password) { authed = true; return w('+OK\r\n'); } return w('-WRONGPASS invalid password\r\n'); }
      if (!authed) return w('-NOAUTH Authentication required.\r\n');
      switch (N) {
        case 'SELECT': return w('+OK\r\n');
        case 'INFO': return w(bulk(`# Server\r\nredis_version:${version}\r\n`));
        case 'PING': return w('+PONG\r\n');
        case 'SLOW': return;   // không bao giờ trả lời (thử quá hạn)
        case 'SET': {
          const [k, v, ...o] = a; const nx = o.map(String).includes('NX'); const pxi = o.map(String).indexOf('PX');
          if (nx && live(k)) return w('$-1\r\n');
          data.set(k, { v: String(v), exp: pxi >= 0 ? Date.now() + Number(o[pxi + 1]) : 0 }); return w('+OK\r\n');
        }
        case 'GET': return w(bulk(live(a[0])?.v));
        case 'DEL': return w(`:${data.delete(a[0]) ? 1 : 0}\r\n`);
        case 'INCR': { const e = live(a[0]) || { v: '0', exp: 0 }; e.v = String(Number(e.v) + 1); data.set(a[0], e); return w(`:${e.v}\r\n`); }
        case 'PEXPIRE': { const e = live(a[0]); if (!e) return w(':0\r\n'); e.exp = Date.now() + Number(a[1]); return w(':1\r\n'); }
        case 'EVAL': {   // chỉ hai script của dự án: gia hạn / xóa khóa nếu đúng chủ
          const script = String(a[0]), key = a[2], tok = a[3], e = live(key);
          if (!e || e.v !== tok) return w(':0\r\n');
          if (/pexpire/.test(script)) e.exp = Date.now() + Number(a[4]); else data.delete(key);
          return w(':1\r\n');
        }
        case 'PUBLISH': { let n = 0; for (const s of subs.get(a[0]) || []) { s.write(arr(['message', a[0], a[1]])); n++; } return w(`:${n}\r\n`); }
        case 'SUBSCRIBE': { for (const ch of a) { (subs.get(ch) || subs.set(ch, new Set()).get(ch)).add(sock); w(arr(['subscribe', ch, 1])); } return; }
        default: return w(`-ERR unknown command '${N}'\r\n`);
      }
    });
    sock.on('data', (d) => parser.push(d));
  });
  return new Promise((resolve) => server.listen(port, '127.0.0.1', () => resolve({
    port: server.address().port, log, data, state,
    dropAll() { for (const s of socks) s.destroy(); },
    stop() { return new Promise((r) => { for (const s of socks) s.destroy(); server.close(() => r()); }); },
  })));
}

module.exports = { startFake };
