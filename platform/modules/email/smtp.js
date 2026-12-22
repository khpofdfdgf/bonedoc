// Gửi một thư qua SMTP (không thư viện): TLS trực tiếp (cổng 465), STARTTLS (587) hoặc không mã hóa (chỉ kiểm thử, máy cục bộ).
// AUTH PLAIN / LOGIN; chuyển dấu chấm đầu dòng (dot-stuffing); hết thời gian chờ thì hủy.
// smtpSend({ host, port, secure: 'tls'|'starttls'|'none', user, pass, from, to, data, timeoutMs }) -> Promise<{ id }>
// Lỗi ném Error có .retry (true: lỗi tạm 4xx / mạng / hết giờ; false: 5xx, sai cấu hình) và .code (mã SMTP nếu có).
// Lời lỗi KHÔNG chứa mật khẩu / tên đăng nhập.
const net = require('node:net');
const tls = require('node:tls');
const os = require('node:os');

const ehloName = () => (String(os.hostname() || '').replace(/[^A-Za-z0-9.-]/g, '').slice(0, 60) || 'bonedoc.local');
const err = (message, retry, extra = {}) => Object.assign(new Error(message), { retry, ...extra });

function smtpSend({ host, port, secure = 'tls', user = '', pass = '', from, to, data, timeoutMs = 15000, rejectUnauthorized = true } = {}) {
  return new Promise((resolve, reject) => {
    let sock = null, buf = '', waiter = null, done = false;
    const finish = (fn, v) => { if (done) return; done = true; clearTimeout(timer); fn(v); };
    const fail = (e) => finish((x) => { try { sock?.destroy(); } catch { /* đã đóng */ } reject(x); }, e);
    const timer = setTimeout(() => fail(err('Hết thời gian chờ máy chủ thư', true, { timeout: true })), timeoutMs);
    timer.unref?.();

    // Đọc một trả lời SMTP đầy đủ (nhiều dòng "250-..." kết thúc bằng "250 ...")
    function pump() {
      if (!waiter) return;
      const lines = buf.split('\r\n');
      let end = -1;
      for (let i = 0; i < lines.length - 1; i++) if (/^\d{3}( |$)/.test(lines[i])) { end = i; break; }
      if (end < 0) { if (buf.length > 65536) fail(err('Trả lời của máy chủ thư quá dài', false)); return; }
      const reply = lines.slice(0, end + 1);
      buf = lines.slice(end + 1).join('\r\n');
      const w = waiter; waiter = null;
      w({ code: Number(reply[end].slice(0, 3)), lines: reply });
    }
    const onData = (chunk) => { buf += chunk.toString('utf8'); pump(); };
    const read = () => new Promise((res) => { waiter = res; pump(); });
    const attach = (s) => {
      s.on('data', onData);
      s.on('error', (e) => fail(err('Lỗi kết nối máy chủ thư: ' + (e.code || e.message || 'không rõ'), true)));
      s.on('close', () => fail(err('Máy chủ thư đóng kết nối', true)));
    };
    const check = (r, expect, label) => {
      if (expect.includes(r.code)) return r;
      const text = r.lines.map((l) => l.slice(4)).join(' ').replace(/[^\x20-\x7e]/g, '').slice(0, 160);
      throw err(`SMTP ${r.code} (${label}): ${text}`, r.code >= 400 && r.code < 500, { code: r.code });
    };
    // label: tên lệnh ghi vào lời lỗi (không bao giờ là dòng có thông tin đăng nhập)
    const cmd = async (line, expect, label = line.split(' ')[0]) => { sock.write(line + '\r\n'); return check(await read(), expect, label); };

    (async () => {
      sock = secure === 'tls' ? tls.connect({ host, port, servername: host, rejectUnauthorized }) : net.connect({ host, port });
      attach(sock);
      check(await read(), [220], 'chào');
      let r = await cmd('EHLO ' + ehloName(), [250]);
      if (secure === 'starttls') {
        if (!r.lines.some((l) => /^250[- ]STARTTLS\b/i.test(l))) throw err('Máy chủ thư không hỗ trợ STARTTLS', false);
        await cmd('STARTTLS', [220]);
        sock.removeAllListeners('data'); sock.removeAllListeners('close'); sock.removeAllListeners('error');
        const plain = sock;
        sock = tls.connect({ socket: plain, servername: host, rejectUnauthorized });
        await new Promise((res, rej) => { sock.once('secureConnect', res); sock.once('error', rej); });
        attach(sock); buf = '';
        r = await cmd('EHLO ' + ehloName(), [250]);
      }
      if (user) {
        const auth = r.lines.filter((l) => /^250[- ]AUTH[ =]/i.test(l)).join(' ').toUpperCase();
        if (/\bPLAIN\b/.test(auth)) await cmd('AUTH PLAIN ' + Buffer.from(`\0${user}\0${pass}`, 'utf8').toString('base64'), [235], 'AUTH');
        else if (/\bLOGIN\b/.test(auth)) {
          await cmd('AUTH LOGIN', [334], 'AUTH');
          await cmd(Buffer.from(user, 'utf8').toString('base64'), [334], 'AUTH');
          await cmd(Buffer.from(pass, 'utf8').toString('base64'), [235], 'AUTH');
        } else throw err('Máy chủ thư không hỗ trợ đăng nhập AUTH PLAIN hoặc LOGIN', false);
      }
      await cmd(`MAIL FROM:<${from}>`, [250], 'MAIL FROM');
      await cmd(`RCPT TO:<${to}>`, [250, 251], 'RCPT TO');
      await cmd('DATA', [354]);
      const body = String(data).replace(/\r?\n/g, '\r\n').split('\r\n').map((l) => (l.startsWith('.') ? '.' + l : l)).join('\r\n');
      sock.write(body.endsWith('\r\n') ? body : body + '\r\n');
      r = await cmd('.', [250], 'gửi nội dung');
      const id = r.lines.join(' ').slice(4).replace(/[^\x20-\x7e]/g, '').slice(0, 120);
      try { sock.write('QUIT\r\n'); } catch { /* bỏ qua */ }
      finish((v) => { try { sock.end(); } catch { /* đã đóng */ } resolve(v); }, { id });
    })().catch(fail);
  });
}

module.exports = { smtpSend };
