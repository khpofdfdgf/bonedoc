// Bộ thông dịch shell ảo an toàn cho /ide (hỗ trợ cú pháp PowerShell, CMD, POSIX).
// KHÔNG bao giờ mở cmd.exe / powershell.exe / bash thật trên máy chủ.
// Hỗ trợ: chuỗi lệnh (; && ||), pipe (|), ghi tệp (> >>) CHỈ trong sandbox, biến thư mục làm việc (cd).
const fs = require('node:fs');
const os = require('node:os');
const dns = require('node:dns').promises;
const net = require('node:net');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { detectToolchain } = require('../firmware/builder');

const MAX_PIPELINE_CMDS = 12;
const MAX_OUTPUT_BYTES = 128 * 1024;
const MAX_HTTP_BYTES = 64 * 1024;
const HTTP_TIMEOUT_MS = 8000;
const CMD_TIMEOUT_MS = 15000;
const PIO_TIMEOUT_MS = 10 * 60e3;

const BLOCKED_HEADS = new Set([
  'cmd', 'cmd.exe', 'powershell', 'powershell.exe', 'pwsh', 'pwsh.exe',
  'bash', 'sh', 'zsh', 'wsl', 'wsl.exe',
  'format', 'mkfs', 'dd', 'shutdown', 'reboot', 'taskkill', 'kill', 'pkill',
  'sudo', 'su', 'chmod', 'chown', 'icacls', 'takeown', 'reg', 'reg.exe',
  'sc', 'sc.exe', 'net', 'net.exe', 'netsh', 'netsh.exe', 'runas',
  'nc', 'ncat', 'ssh', 'scp', 'ftp',
  'npm', 'npx', 'yarn', 'pnpm',
]);

const HOST_RE = /^[A-Za-z0-9._:-]{1,253}$/;

function isBlockedIp(addr) {
  const ip = String(addr || '').trim().toLowerCase();
  if (!ip) return true;
  if (ip === '0.0.0.0' || ip === '::') return true;
  if (ip.startsWith('169.254.')) return true; // link-local / cloud metadata
  if (ip.startsWith('fe80:') || ip.startsWith('fec0:')) return true;
  if (ip.startsWith('::ffff:')) return isBlockedIp(ip.slice(7));
  return false;
}

async function checkNetworkTarget(hostname) {
  const host = String(hostname || '').trim().toLowerCase();
  if (!host || !HOST_RE.test(host)) return { ok: false, reason: 'Tên miền hoặc địa chỉ IP không hợp lệ' };
  if (host === 'metadata.google.internal' || host === 'metadata.goog') {
    return { ok: false, reason: 'Địa chỉ metadata đám mây bị chặn' };
  }
  if (net.isIP(host)) {
    if (isBlockedIp(host)) return { ok: false, reason: `Địa chỉ IP bị chặn (${host})` };
    return { ok: true, ips: [host] };
  }
  try {
    const records = await dns.lookup(host, { all: true });
    if (!records.length) return { ok: false, reason: `Không phân giải được tên miền: ${host}` };
    for (const r of records) {
      if (isBlockedIp(r.address)) return { ok: false, reason: `Tên miền trỏ tới IP bị chặn (${r.address})` };
    }
    return { ok: true, ips: records.map((r) => r.address) };
  } catch (e) {
    return { ok: false, reason: `Không phân giải được ${host}: ${e.code || e.message}` };
  }
}

function safeEnv() {
  const out = {
    PATH: process.env.PATH || '',
    NODE_ENV: 'development',
    PYTHONIOENCODING: 'utf-8',
    PLATFORMIO_SETTING_CHECK_PLATFORMIO_INTERVAL: '9999',
  };
  if (process.platform === 'win32') {
    for (const k of ['SystemRoot', 'USERPROFILE', 'LOCALAPPDATA', 'TEMP', 'TMP']) {
      if (process.env[k]) out[k] = process.env[k];
    }
  } else {
    for (const k of ['HOME', 'TMPDIR']) {
      if (process.env[k]) out[k] = process.env[k];
    }
  }
  return out;
}

function runProcessSafe(bin, args, cwd, timeoutMs) {
  return new Promise((resolve) => {
    const t0 = Date.now();
    let stdout = '';
    let stderr = '';
    let truncated = false;
    let timedOut = false;

    const child = spawn(bin, args, { cwd, shell: false, windowsHide: true, env: safeEnv() });
    const timer = setTimeout(() => {
      timedOut = true;
      try { child.kill(); } catch { /* ignore */ }
    }, timeoutMs);
    timer.unref?.();

    const append = (which, chunk) => {
      const s = chunk.toString('utf8');
      if (which === 'out') {
        if (stdout.length < MAX_OUTPUT_BYTES) stdout += s.slice(0, MAX_OUTPUT_BYTES - stdout.length);
        else truncated = true;
      } else {
        if (stderr.length < MAX_OUTPUT_BYTES) stderr += s.slice(0, MAX_OUTPUT_BYTES - stderr.length);
        else truncated = true;
      }
    };

    child.stdout.on('data', (d) => append('out', d));
    child.stderr.on('data', (d) => append('err', d));
    child.on('error', (err) => {
      clearTimeout(timer);
      resolve({ ok: false, code: -1, stdout, stderr: (stderr ? stderr + '\n' : '') + err.message, duration_ms: Date.now() - t0 });
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({
        ok: code === 0 && !timedOut,
        code: code ?? -1,
        stdout: stdout + (truncated ? '\n... (đã cắt bớt đầu ra vì quá dài)' : ''),
        stderr: timedOut ? (stderr + '\n[TIMEOUT] Quá thời gian cho phép, tiến trình đã bị dừng.') : stderr,
        duration_ms: Date.now() - t0,
      });
    });
  });
}

// Tokenizer hỗ trợ chuỗi "...", '...', và toán tử ; && || | > >>
function tokenizeShell(input) {
  const tokens = [];
  let i = 0;
  const n = input.length;
  while (i < n) {
    while (i < n && /\s/.test(input[i])) i++;
    if (i >= n) break;
    const ch = input[i];
    const next = input[i + 1];
    if (ch === '`') return { error: 'Không cho phép ký tự backtick (`) thực thi mã động' };
    if (ch === '$' && next === '(') return { error: 'Không cho phép subshell $(...)' };
    if (ch === ';' || ch === '|') {
      if (ch === '|' && next === '|') { tokens.push({ type: 'op', value: '||' }); i += 2; }
      else { tokens.push({ type: 'op', value: ch }); i++; }
      continue;
    }
    if (ch === '&' && next === '&') { tokens.push({ type: 'op', value: '&&' }); i += 2; continue; }
    if (ch === '&') return { error: 'Không cho phép chạy nền (&)' };
    if (ch === '>') {
      if (next === '>') { tokens.push({ type: 'op', value: '>>' }); i += 2; }
      else { tokens.push({ type: 'op', value: '>' }); i++; }
      continue;
    }
    if (ch === '<') return { error: 'Không hỗ trợ chuyển hướng đầu vào (<)' };

    let val = '';
    while (i < n && !/[\s;|&<>]/.test(input[i])) {
      const c = input[i];
      if (c === '`') return { error: 'Không cho phép ký tự backtick (`) thực thi mã động' };
      if (c === '$' && input[i + 1] === '(') return { error: 'Không cho phép subshell $(...)' };
      if (c === '"' || c === "'") {
        const quote = c;
        i++;
        while (i < n && input[i] !== quote) {
          if (quote === '"' && input[i] === '\\' && i + 1 < n && (input[i + 1] === '"' || input[i + 1] === '\\')) {
            val += input[i + 1];
            i += 2;
          } else {
            val += input[i++];
          }
        }
        if (i >= n) return { error: `Thiếu dấu đóng ngoặc kép (${quote})` };
        i++;
      } else {
        val += c;
        i++;
      }
    }
    tokens.push({ type: 'word', value: val });
  }
  return { tokens };
}

function parseStatements(tokens) {
  const stmts = [];
  let curPipe = [];
  let curCmd = [];
  let curRedirect = null;
  let expectRedirect = null;

  const flushCmd = () => {
    if (curCmd.length) {
      curPipe.push({ args: curCmd, redirect: curRedirect });
      curCmd = [];
      curRedirect = null;
    }
  };
  const flushStmt = (nextOp) => {
    flushCmd();
    if (curPipe.length) {
      stmts.push({ pipeline: curPipe, nextOp });
      curPipe = [];
    }
  };

  for (const t of tokens) {
    if (expectRedirect) {
      if (t.type !== 'word') return { error: `Thiếu tên tệp sau toán tử ${expectRedirect}` };
      curRedirect = { mode: expectRedirect, target: t.value };
      expectRedirect = null;
      continue;
    }
    if (t.type === 'op') {
      if (t.value === '>' || t.value === '>>') {
        expectRedirect = t.value;
      } else if (t.value === '|') {
        flushCmd();
      } else {
        flushStmt(t.value);
      }
    } else {
      curCmd.push(t.value);
    }
  }
  if (expectRedirect) return { error: `Thiếu tên tệp sau toán tử ${expectRedirect}` };
  flushStmt(null);
  return { stmts };
}

const HELP_TEXT = [
  'BoneDoc Safe Sandbox Shell — hỗ trợ cú pháp PowerShell, CMD & POSIX (cô lập 100% trong sandbox):',
  '  Điều hướng:   pwd | gl | Get-Location · cd <dir> | sl | Set-Location · cls | clear | Clear-Host',
  '  Xem/Tìm:      ls | dir | gci | Get-ChildItem · tree · find [dir] [tên] · Test-Path <path>',
  '                grep | findstr | sls | Select-String <từ-khóa> [dir] · stat | Get-Item <path>',
  '  Đọc/Xử lý:    cat | type | gc | Get-Content <file> · head/tail <file> [n] · wc · sort · uniq',
  '  Ghi/Quản lý:  mkdir | md | New-Item · touch · Set-Content | Add-Content · cp | copy | Copy-Item',
  '                mv | move | ren | Move-Item | Rename-Item · rm | del | erase | rd | rmdir | Remove-Item',
  '  Tiện ích:     whoami · date | Get-Date · echo | Write-Output | Write-Host · help | Get-Help',
  '  Mạng cô lập:  ipconfig | ifconfig | Get-NetIPAddress · nslookup | dig | Resolve-DnsName <host>',
  '                ping | Test-Connection <host> (giới hạn 3 gói) · curl | wget | iwr | Invoke-WebRequest <url> (GET/HEAD)',
  '  Quản trị xem: systeminfo | Get-ComputerInfo | uname · ps | tasklist | Get-Process (cô lập) · env · hostname · uptime',
  '  Dev/Test:     node --version | --test [files...] | --check <file.js> | <file.js> [args]',
  '                python | python3 --version | <file.py> [args]',
  '                pio --version | device list | run [dir] | check [dir] | pkg list [dir]',
  '                git --version | status | diff | log | show | branch (chỉ đọc)',
  '  Nối lệnh:     Hỗ trợ  ;  &&  ||  |  >  >>  (tất cả tệp ghi ra đều khóa chặt trong sandbox)',
  '  Chặn:         Sửa đổi HĐH thật (cmd/powershell/bash/wsl/reg/netsh/sc/taskkill/shutdown), ghi/xóa ngoài sandbox, IP metadata.',
].join('\n');

function createSandboxShell(helpers) {
  const {
    sanitizeRelPath, resolveInsideSandbox, isTextFile, measureSandbox,
    listFlat, searchFiles, checkSafePlatformioIni,
    MAX_FILE_BYTES, MAX_TOTAL_BYTES, MAX_FILES, MAX_DEPTH, IGNORED_DIRS,
  } = helpers;

  // Resolves a user-supplied path relative to cwd inside the sandbox.
  // Rejects drive letters, leading absolute host paths, .git, node_modules, or escaping above sandbox root.
  function resolveRelFromCwd(cwd, input, { allowEmpty = false } = {}) {
    if (input == null || String(input).trim() === '') return allowEmpty ? cwd : null;
    let s = String(input).trim().replace(/\\/g, '/');
    if (s.includes('\0')) return null;
    if (/^[A-Za-z]:/.test(s)) return null;
    // Allow "/" or "~" to mean sandbox root ONLY when explicitly navigating/listing root? Safer to reject raw /etc/passwd.
    if (s.startsWith('/')) {
      if (s === '/' || s === '//') return allowEmpty ? '' : null;
      return null;
    }
    const baseParts = cwd ? cwd.split('/').filter(Boolean) : [];
    const relParts = s.split('/');
    const stack = [...baseParts];
    for (const part of relParts) {
      if (!part || part === '.') continue;
      if (part === '..') {
        if (stack.length === 0) return null; // vượt ra ngoài sandbox!
        stack.pop();
        continue;
      }
      stack.push(part);
    }
    const joined = stack.join('/');
    if (!joined) return allowEmpty ? '' : null;
    return sanitizeRelPath(joined, { allowEmpty });
  }

  function stripFlags(args) {
    const pos = [];
    const flags = [];
    for (let i = 0; i < args.length; i++) {
      const a = args[i];
      if (a.startsWith('-') && a !== '-') {
        flags.push(a.toLowerCase());
      } else {
        pos.push(a);
      }
    }
    return { pos, flags };
  }

  function writeSandboxFile(root, rel, content, mode = 'write') {
    if (!rel || !isTextFile(rel)) return { error: 'Chỉ được ghi tệp mã nguồn/văn bản hợp lệ bên trong sandbox' };
    const full = resolveInsideSandbox(root, rel, { mustExist: false });
    if (!full) return { error: 'Đường dẫn ghi vượt ngoài sandbox' };
    const exists = fs.existsSync(full);
    if (exists && fs.lstatSync(full).isDirectory()) return { error: 'Không thể ghi đè lên thư mục' };
    const prevContent = exists && mode === 'append' ? fs.readFileSync(full, 'utf8') : '';
    const prevSize = exists ? fs.lstatSync(full).size : 0;
    const nextContent = mode === 'append' ? (prevContent ? (prevContent.endsWith('\n') ? prevContent : prevContent + '\n') : '') + content : content;
    const buf = Buffer.from(nextContent, 'utf8');
    if (buf.length > MAX_FILE_BYTES) return { error: `Tệp vượt quá giới hạn ${Math.round(MAX_FILE_BYTES / 1024)} KB` };
    const stats = measureSandbox(root);
    if (!exists && stats.fileCount >= MAX_FILES) return { error: `Đã đạt giới hạn ${MAX_FILES} tệp trong sandbox` };
    if (stats.totalBytes - prevSize + buf.length > MAX_TOTAL_BYTES) return { error: 'Sandbox đã vượt giới hạn dung lượng (20 MB)' };
    fs.mkdirSync(path.dirname(full), { recursive: true, mode: 0o700 });
    fs.writeFileSync(full, buf, 'utf8');
    return { ok: true, size: buf.length };
  }

  function buildTreeLines(dir, prefix = '', depth = 0) {
    if (depth > MAX_DEPTH) return [];
    let ents = [];
    try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return []; }
    const valid = ents.filter((e) => !IGNORED_DIRS.has(e.name)).sort((a, b) => a.name.localeCompare(b.name));
    const lines = [];
    valid.forEach((ent, idx) => {
      const last = idx === valid.length - 1;
      const full = path.join(dir, ent.name);
      try {
        const st = fs.lstatSync(full);
        if (st.isSymbolicLink()) return;
        lines.push(`${prefix}${last ? '└── ' : '├── '}${ent.name}${st.isDirectory() ? '/' : ''}`);
        if (st.isDirectory()) {
          lines.push(...buildTreeLines(full, prefix + (last ? '    ' : '│   '), depth + 1));
        }
      } catch { /* ignore */ }
    });
    return lines;
  }

  async function execSingle({ args, stdin, root, state, q, audit, lockKey, runningByTenant }) {
    const rawHead = args[0];
    const head = rawHead.toLowerCase();
    const rest = args.slice(1);
    const { pos, flags } = stripFlags(rest);
    const deny = (reason) => ({ ok: false, blocked: true, code: 126, stdout: '', stderr: `[BỊ CHẶN] ${reason}` });
    const fail1 = (msg) => ({ ok: false, code: 1, stdout: '', stderr: msg });

    // Chặn các lệnh mở shell HĐH / mạng / quản trị OS thật
    if (BLOCKED_HEADS.has(head)) {
      audit('ide_cmd_blocked', 'sandbox', rawHead, { reason: 'host_os_command' });
      return deny(`Lệnh "${rawHead}" tác động ra hệ điều hành / ngoài sandbox nên bị chặn.`);
    }

    // ---- Trợ giúp & thông tin cơ bản ----
    if (head === 'help' || head === 'get-help') return { ok: true, code: 0, stdout: HELP_TEXT, stderr: '' };
    if (head === 'clear' || head === 'cls' || head === 'clear-host') return { ok: true, code: 0, stdout: '', stderr: '', clear: true };
    if (head === 'pwd' || head === 'gl' || head === 'get-location') {
      return { ok: true, code: 0, stdout: `/sandbox/${q.tenant?.code || 'LOCAL'}${state.cwd ? '/' + state.cwd : ''}`, stderr: '' };
    }
    if (head === 'whoami') return { ok: true, code: 0, stdout: `${q.user.username} (${q.user.roles.join(', ')})`, stderr: '' };
    if (head === 'date' || head === 'get-date') return { ok: true, code: 0, stdout: new Date().toISOString(), stderr: '' };
    if (head === 'echo' || head === 'write-output' || head === 'write-host') {
      return { ok: true, code: 0, stdout: rest.join(' '), stderr: '' };
    }
    if (head === 'hostname') {
      return { ok: true, code: 0, stdout: `bonedoc-sandbox-${(q.tenant?.code || 'local').toLowerCase()}`, stderr: '' };
    }
    if (head === 'uptime') {
      const sec = Math.floor(process.uptime());
      const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
      return { ok: true, code: 0, stdout: `up ${h}h ${m}m ${s}s`, stderr: '' };
    }
    if (head === 'env' || head === 'printenv' || head === 'set') {
      const lines = [
        `SANDBOX_CLINIC=${q.tenant?.code || 'LOCAL'}`,
        `SANDBOX_USER=${q.user.username}`,
        `SANDBOX_ROLES=${q.user.roles.join(',')}`,
        `SANDBOX_CWD=/${state.cwd || ''}`,
        `NODE_VERSION=${process.version}`,
        `PLATFORM=${process.platform}`,
        'ISOLATION=node-permission+virtual-shell',
      ];
      return { ok: true, code: 0, stdout: lines.join('\n'), stderr: '' };
    }
    if (head === 'systeminfo' || head === 'get-computerinfo' || head === 'uname') {
      const lines = [
        `Host (sandbox): bonedoc-sandbox-${(q.tenant?.code || 'local').toLowerCase()}`,
        `OS:             ${os.type()} ${os.release()} (${os.arch()})`,
        `CPU:            ${os.cpus().length} core(s)`,
        `RAM:            ${Math.round(os.freemem() / (1024 * 1024))} MB trống / ${Math.round(os.totalmem() / (1024 * 1024))} MB tổng`,
        `Node.js:        ${process.version}`,
        `Chế độ cô lập:  Sandbox ảo (không cho ghi/sửa HĐH thật)`,
      ];
      return { ok: true, code: 0, stdout: lines.join('\n'), stderr: '' };
    }
    if (head === 'ps' || head === 'tasklist' || head === 'get-process' || head === 'gps') {
      const busy = runningByTenant.get(lockKey);
      const lines = [
        'PID    TRẠNG THÁI   TIẾN TRÌNH (chỉ trong sandbox)',
        '1      running      sandbox-shell (virtual)',
        ...(busy ? ['2      running      active-runner (node/pio)'] : []),
      ];
      return { ok: true, code: 0, stdout: lines.join('\n'), stderr: '' };
    }

    // ---- Lệnh mạng cô lập (chỉ đọc, chống SSRF metadata, giới hạn dung lượng & thời gian) ----
    if (head === 'ipconfig' || head === 'ifconfig' || head === 'get-netipaddress') {
      const ifs = os.networkInterfaces();
      const lines = [];
      for (const [name, addrs] of Object.entries(ifs)) {
        const list = (addrs || []).filter((a) => !a.internal || a.family === 'IPv4');
        if (!list.length) continue;
        lines.push(`${name}:`);
        for (const a of list) {
          lines.push(`  ${a.family}: ${a.address} (netmask ${a.netmask})`);
        }
      }
      return { ok: true, code: 0, stdout: lines.join('\n') || '(không có giao diện mạng)', stderr: '' };
    }

    if (head === 'nslookup' || head === 'dig' || head === 'resolve-dnsname') {
      const target = pos[0];
      if (!target) return fail1(`Cú pháp: ${rawHead} <tên-miền-hoặc-ip>`);
      const chk = await checkNetworkTarget(target);
      if (!chk.ok) return deny(chk.reason);
      audit('ide_net', 'sandbox', rawHead, { target });
      return { ok: true, code: 0, stdout: `Tên miền: ${target}\nĐịa chỉ:\n${chk.ips.map((ip) => '  ' + ip).join('\n')}`, stderr: '' };
    }

    if (head === 'ping' || head === 'test-connection') {
      const target = pos[0];
      if (!target) return fail1(`Cú pháp: ${rawHead} <host-hoặc-ip>`);
      const chk = await checkNetworkTarget(target);
      if (!chk.ok) return deny(chk.reason);
      const pingArgs = process.platform === 'win32'
        ? ['-n', '3', '-w', '1500', target]
        : ['-c', '3', '-W', '2', target];
      audit('ide_net', 'sandbox', rawHead, { target });
      return runProcessSafe('ping', pingArgs, root, HTTP_TIMEOUT_MS);
    }

    if (head === 'curl' || head === 'wget' || head === 'iwr' || head === 'invoke-webrequest' || head === 'invoke-restmethod' || head === 'irm') {
      if (flags.some((f) => ['-x', '--request', '-d', '--data', '-f', '--form', '-o', '--output', '-u', '--upload-file'].includes(f))) {
        return deny('Mạng cô lập chỉ cho phép yêu cầu chỉ đọc (GET/HEAD). Dùng "> tệp" để lưu đầu ra vào trong sandbox.');
      }
      const urlStr = pos[0];
      if (!urlStr) return fail1(`Cú pháp: ${rawHead} [-I] <http(s)://url>`);
      let parsedUrl;
      try { parsedUrl = new URL(urlStr); } catch { return fail1(`URL không hợp lệ: ${urlStr}`); }
      if (!['http:', 'https:'].includes(parsedUrl.protocol)) {
        return deny(`Chỉ cho phép giao thức http:// hoặc https:// (chặn ${parsedUrl.protocol})`);
      }
      const chk = await checkNetworkTarget(parsedUrl.hostname);
      if (!chk.ok) return deny(chk.reason);

      const isHead = flags.includes('-i') || flags.includes('--head');

      const t0 = Date.now();
      try {
        const res = await fetch(parsedUrl.href, {
          method: isHead ? 'HEAD' : 'GET',
          redirect: 'manual',
          signal: AbortSignal.timeout(HTTP_TIMEOUT_MS),
          headers: { 'User-Agent': 'BoneDoc-Sandbox/1.0' },
        });
        const hdrLines = [`HTTP ${res.status} ${res.statusText}`];
        for (const [k, v] of res.headers.entries()) {
          if (['content-type', 'content-length', 'location', 'server', 'date', 'cache-control'].includes(k.toLowerCase())) {
            hdrLines.push(`${k}: ${v}`);
          }
        }
        let body = '';
        if (!isHead) {
          const buf = Buffer.from(await res.arrayBuffer());
          const sliced = buf.subarray(0, MAX_HTTP_BYTES);
          body = sliced.toString('utf8') + (buf.length > MAX_HTTP_BYTES ? '\n... (đã cắt bớt ở 64 KB)' : '');
        }
        audit('ide_net', 'sandbox', rawHead, { url: parsedUrl.origin + parsedUrl.pathname, status: res.status });
        return {
          ok: res.status >= 200 && res.status < 400,
          code: res.status >= 200 && res.status < 400 ? 0 : 1,
          stdout: isHead ? hdrLines.join('\n') : `${hdrLines.join('\n')}\n\n${body}`,
          stderr: '',
          duration_ms: Date.now() - t0,
        };
      } catch (e) {
        return { ok: false, code: 1, stdout: '', stderr: `Lỗi mạng: ${e.message}`, duration_ms: Date.now() - t0 };
      }
    }

    // ---- Điều hướng thư mục (cd / Set-Location) ----
    if (head === 'cd' || head === 'sl' || head === 'set-location' || head === 'chdir') {
      const targetArg = pos[0];
      if (!targetArg || targetArg === '~' || targetArg === '/' || targetArg === '\\') {
        state.cwd = '';
        return { ok: true, code: 0, stdout: '', stderr: '' };
      }
      const nextRel = resolveRelFromCwd(state.cwd, targetArg, { allowEmpty: true });
      if (nextRel === null) return deny('Không thể di chuyển ra ngoài thư mục sandbox.');
      const nextFull = resolveInsideSandbox(root, nextRel, { mustExist: true });
      if (!nextFull || !fs.lstatSync(nextFull).isDirectory()) return fail1(`Không tìm thấy thư mục: ${targetArg}`);
      state.cwd = nextRel;
      return { ok: true, code: 0, stdout: '', stderr: '' };
    }

    // ---- Liệt kê & kiểm tra ----
    if (head === 'ls' || head === 'dir' || head === 'gci' || head === 'get-childitem') {
      const targetRel = pos[0] ? resolveRelFromCwd(state.cwd, pos[0], { allowEmpty: true }) : state.cwd;
      if (targetRel === null) return deny('Đường dẫn liệt kê vượt ngoài sandbox.');
      const target = resolveInsideSandbox(root, targetRel, { mustExist: true });
      if (!target || !fs.lstatSync(target).isDirectory()) return fail1(`Không tìm thấy thư mục: ${pos[0] || '.'}`);
      const items = listFlat(target, targetRel);
      return { ok: true, code: 0, stdout: items.length ? items.join('\n') : '(thư mục trống)', stderr: '' };
    }

    if (head === 'tree') {
      const targetRel = pos[0] ? resolveRelFromCwd(state.cwd, pos[0], { allowEmpty: true }) : state.cwd;
      if (targetRel === null) return deny('Đường dẫn vượt ngoài sandbox.');
      const target = resolveInsideSandbox(root, targetRel, { mustExist: true });
      if (!target || !fs.lstatSync(target).isDirectory()) return fail1('Không tìm thấy thư mục');
      const lines = [targetRel ? `${targetRel}/` : '.', ...buildTreeLines(target)];
      return { ok: true, code: 0, stdout: lines.join('\n'), stderr: '' };
    }

    if (head === 'test-path') {
      if (!pos[0]) return fail1('Cú pháp: Test-Path <đường-dẫn>');
      const rel = resolveRelFromCwd(state.cwd, pos[0], { allowEmpty: true });
      if (rel === null) return { ok: true, code: 0, stdout: 'False', stderr: '' };
      const full = resolveInsideSandbox(root, rel, { mustExist: true });
      return { ok: true, code: 0, stdout: full ? 'True' : 'False', stderr: '' };
    }

    if (head === 'stat' || head === 'get-item' || head === 'gi') {
      const rel = resolveRelFromCwd(state.cwd, pos[0] || '.', { allowEmpty: true });
      if (rel === null) return deny('Đường dẫn vượt ngoài sandbox.');
      const full = resolveInsideSandbox(root, rel, { mustExist: true });
      if (!full) return fail1(`Không tìm thấy: ${pos[0]}`);
      const st = fs.lstatSync(full);
      return {
        ok: true, code: 0, stderr: '',
        stdout: `${rel || '.'}\nLoại: ${st.isDirectory() ? 'Thư mục' : 'Tệp'}\nKích thước: ${st.size} byte\nSửa đổi: ${st.mtime.toISOString()}`,
      };
    }

    if (head === 'find') {
      const hasDir = pos[0] && (() => {
        const r = resolveRelFromCwd(state.cwd, pos[0], { allowEmpty: true });
        if (r === null) return false;
        const f = resolveInsideSandbox(root, r, { mustExist: true });
        return !!f && fs.lstatSync(f).isDirectory();
      })();
      const targetRel = hasDir ? resolveRelFromCwd(state.cwd, pos[0], { allowEmpty: true }) : state.cwd;
      const needle = String((hasDir ? pos[1] : pos[0]) || '').toLowerCase();
      if (targetRel === null) return deny('Đường dẫn vượt ngoài sandbox.');
      const base = resolveInsideSandbox(root, targetRel, { mustExist: true });
      const found = [];
      const walk = (d, relBase, depth) => {
        if (depth > MAX_DEPTH || found.length >= 200) return;
        let ents = [];
        try { ents = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
        for (const ent of ents) {
          if (IGNORED_DIRS.has(ent.name)) continue;
          const rel = relBase ? `${relBase}/${ent.name}` : ent.name;
          const full = path.join(d, ent.name);
          try {
            const st = fs.lstatSync(full);
            if (st.isSymbolicLink()) continue;
            if (!needle || rel.toLowerCase().includes(needle)) found.push(st.isDirectory() ? `${rel}/` : rel);
            if (st.isDirectory()) walk(full, rel, depth + 1);
          } catch { /* ignore */ }
        }
      };
      walk(base, targetRel, 0);
      return { ok: true, code: 0, stdout: found.length ? found.join('\n') : '(không tìm thấy)', stderr: '' };
    }

    // ---- Đọc & xử lý văn bản (hỗ trợ pipe stdin) ----
    if (head === 'cat' || head === 'type' || head === 'gc' || head === 'get-content') {
      if (!pos[0]) return stdin != null ? { ok: true, code: 0, stdout: stdin, stderr: '' } : fail1(`Cú pháp: ${rawHead} <tệp>`);
      const rel = resolveRelFromCwd(state.cwd, pos[0]);
      if (!rel) return deny('Đường dẫn tệp vượt ngoài sandbox hoặc không hợp lệ.');
      const full = resolveInsideSandbox(root, rel, { mustExist: true });
      if (!full || !fs.lstatSync(full).isFile()) return fail1(`Không tìm thấy tệp: ${pos[0]}`);
      if (!isTextFile(rel) || fs.lstatSync(full).size > MAX_FILE_BYTES) return deny('Chỉ đọc tệp văn bản <= 512 KB trong sandbox.');
      return { ok: true, code: 0, stdout: fs.readFileSync(full, 'utf8'), stderr: '' };
    }

    if (head === 'head' || head === 'tail') {
      let text = stdin;
      let countArg = pos[0];
      if (text == null || (pos[0] && !/^\d+$/.test(pos[0]))) {
        if (!pos[0]) return fail1(`Cú pháp: ${rawHead} <tệp> [số-dòng]`);
        const rel = resolveRelFromCwd(state.cwd, pos[0]);
        if (!rel) return deny('Đường dẫn vượt ngoài sandbox.');
        const full = resolveInsideSandbox(root, rel, { mustExist: true });
        if (!full || !fs.lstatSync(full).isFile()) return fail1(`Không tìm thấy tệp: ${pos[0]}`);
        text = fs.readFileSync(full, 'utf8');
        countArg = pos[1];
      }
      const lines = String(text ?? '').split('\n');
      const n = Math.max(1, Math.min(500, Number(countArg) || 10));
      return { ok: true, code: 0, stdout: (head === 'head' ? lines.slice(0, n) : lines.slice(-n)).join('\n'), stderr: '' };
    }

    if (head === 'wc') {
      let text = stdin;
      let label = '';
      if (pos[0]) {
        const rel = resolveRelFromCwd(state.cwd, pos[0]);
        if (!rel) return deny('Đường dẫn vượt ngoài sandbox.');
        const full = resolveInsideSandbox(root, rel, { mustExist: true });
        if (!full || !fs.lstatSync(full).isFile()) return fail1(`Không tìm thấy tệp: ${pos[0]}`);
        text = fs.readFileSync(full, 'utf8');
        label = ` ${rel}`;
      }
      const s = String(text ?? '');
      const lines = s ? s.split('\n').length : 0;
      const words = s.trim() ? s.trim().split(/\s+/).length : 0;
      return { ok: true, code: 0, stdout: `${lines} dòng  ${words} từ  ${Buffer.byteLength(s, 'utf8')} byte${label}`, stderr: '' };
    }

    if (head === 'sort') {
      let text = stdin;
      if (text == null && pos[0]) {
        const rel = resolveRelFromCwd(state.cwd, pos[0]);
        if (!rel) return deny('Đường dẫn vượt ngoài sandbox.');
        const full = resolveInsideSandbox(root, rel, { mustExist: true });
        if (!full || !fs.lstatSync(full).isFile()) return fail1(`Không tìm thấy tệp: ${pos[0]}`);
        text = fs.readFileSync(full, 'utf8');
      }
      const lines = String(text ?? '').split('\n');
      lines.sort((a, b) => a.localeCompare(b));
      if (flags.includes('-r')) lines.reverse();
      return { ok: true, code: 0, stdout: lines.join('\n'), stderr: '' };
    }

    if (head === 'uniq') {
      const lines = String(stdin ?? '').split('\n');
      return { ok: true, code: 0, stdout: [...new Set(lines)].join('\n'), stderr: '' };
    }

    if (head === 'grep' || head === 'findstr' || head === 'sls' || head === 'select-string') {
      const pattern = pos[0];
      if (!pattern) return fail1(`Cú pháp: ${rawHead} <từ-khóa> [thư-mục]`);
      const needle = pattern.toLowerCase();
      if (stdin != null && !pos[1]) {
        const matches = String(stdin).split('\n').filter((l) => l.toLowerCase().includes(needle));
        return { ok: true, code: 0, stdout: matches.join('\n'), stderr: '' };
      }
      const sub = pos[1] ? resolveRelFromCwd(state.cwd, pos[1], { allowEmpty: true }) : state.cwd;
      if (sub === null) return deny('Đường dẫn tìm kiếm vượt ngoài sandbox.');
      const base = resolveInsideSandbox(root, sub, { mustExist: true });
      if (!base) return fail1(`Không tìm thấy: ${pos[1]}`);
      const hits = searchFiles(fs.lstatSync(base).isDirectory() ? base : path.dirname(base), pattern, 120);
      const out = hits.map((h) => `${sub ? sub + '/' : ''}${h.path}:${h.line}: ${h.text}`);
      return { ok: true, code: 0, stdout: out.length ? out.join('\n') : '(không có kết quả)', stderr: '' };
    }

    // ---- Ghi / Tạo / Sao chép / Đổi tên / Xóa (CHỈ trong sandbox!) ----
    if (head === 'mkdir' || head === 'md') {
      if (!pos[0]) return fail1(`Cú pháp: ${rawHead} <thư-mục>`);
      const rel = resolveRelFromCwd(state.cwd, pos[0]);
      if (!rel) return deny('Không thể tạo thư mục ngoài sandbox.');
      const full = resolveInsideSandbox(root, rel, { mustExist: false });
      if (!full) return deny('Đường dẫn vượt ngoài sandbox.');
      fs.mkdirSync(full, { recursive: true, mode: 0o700 });
      audit('ide_mkdir', 'sandbox', rel);
      return { ok: true, code: 0, stdout: `Đã tạo thư mục: ${rel}`, stderr: '', mutate: true };
    }

    if (head === 'touch' || head === 'new-item' || head === 'ni') {
      if (!pos[0]) return fail1(`Cú pháp: ${rawHead} <đường-dẫn>`);
      const rel = resolveRelFromCwd(state.cwd, pos[0]);
      if (!rel) return deny('Đường dẫn vượt ngoài sandbox.');
      const isDir = flags.includes('-itemtype') || rest.some((x) => /^directory$/i.test(x));
      if (isDir) {
        const full = resolveInsideSandbox(root, rel, { mustExist: false });
        if (!full) return deny('Đường dẫn vượt ngoài sandbox.');
        fs.mkdirSync(full, { recursive: true, mode: 0o700 });
        audit('ide_mkdir', 'sandbox', rel);
        return { ok: true, code: 0, stdout: `Đã tạo thư mục: ${rel}`, stderr: '', mutate: true };
      }
      const wr = writeSandboxFile(root, rel, '', 'append');
      if (!wr.ok) return deny(wr.error);
      audit('ide_create', 'sandbox', rel, { via: rawHead });
      return { ok: true, code: 0, stdout: `OK: ${rel}`, stderr: '', mutate: true };
    }

    if (head === 'set-content' || head === 'add-content' || head === 'ac') {
      const targetArg = pos[0];
      const textArg = pos.slice(1).join(' ') || (stdin ?? '');
      if (!targetArg) return fail1(`Cú pháp: ${rawHead} <tệp> <nội-dung>`);
      const rel = resolveRelFromCwd(state.cwd, targetArg);
      if (!rel) return deny('Đường dẫn ghi vượt ngoài sandbox.');
      const mode = head === 'set-content' ? 'write' : 'append';
      const wr = writeSandboxFile(root, rel, textArg, mode);
      if (!wr.ok) return deny(wr.error);
      audit('ide_save', 'sandbox', rel, { via: rawHead });
      return { ok: true, code: 0, stdout: `Đã ghi ${rel} (${wr.size} byte)`, stderr: '', mutate: true };
    }

    if (head === 'cp' || head === 'copy' || head === 'copy-item' || head === 'cpi'
      || head === 'mv' || head === 'move' || head === 'ren' || head === 'rename'
      || head === 'move-item' || head === 'mi' || head === 'rename-item' || head === 'rni') {
      const isCopy = ['cp', 'copy', 'copy-item', 'cpi'].includes(head);
      const fromRel = resolveRelFromCwd(state.cwd, pos[0]);
      const toRel = resolveRelFromCwd(state.cwd, pos[1]);
      if (!fromRel || !toRel) return deny('Đường dẫn nguồn hoặc đích vượt ngoài sandbox.');
      const fromFull = resolveInsideSandbox(root, fromRel, { mustExist: true });
      const toFull = resolveInsideSandbox(root, toRel, { mustExist: false });
      if (!fromFull) return fail1(`Không tìm thấy: ${pos[0]}`);
      if (!toFull) return deny('Đường dẫn đích vượt ngoài sandbox.');
      if (fs.lstatSync(fromFull).isFile() && !isTextFile(toRel)) return deny('Phần mở rộng tệp đích không được phép.');
      fs.mkdirSync(path.dirname(toFull), { recursive: true, mode: 0o700 });
      if (isCopy) {
        if (!fs.lstatSync(fromFull).isFile()) return deny('Copy chỉ hỗ trợ tệp.');
        fs.copyFileSync(fromFull, toFull);
        audit('ide_copy', 'sandbox', `${fromRel} -> ${toRel}`);
        return { ok: true, code: 0, stdout: `Đã sao chép ${fromRel} -> ${toRel}`, stderr: '', mutate: true };
      }
      if (toFull.startsWith(fromFull + path.sep)) return deny('Không thể di chuyển thư mục vào chính nó.');
      fs.renameSync(fromFull, toFull);
      audit('ide_rename', 'sandbox', `${fromRel} -> ${toRel}`);
      return { ok: true, code: 0, stdout: `Đã di chuyển ${fromRel} -> ${toRel}`, stderr: '', mutate: true };
    }

    if (head === 'rm' || head === 'del' || head === 'erase' || head === 'rd' || head === 'rmdir' || head === 'ri' || head === 'remove-item') {
      if (!pos[0]) return deny(`Cú pháp: ${rawHead} <tệp-hoặc-thư-mục-trong-sandbox>`);
      if (pos[0] === '*' || pos[0] === '.' || pos[0] === '/' || pos[0] === '\\') {
        return deny('Không cho phép xóa toàn bộ gốc sandbox bằng ký tự đại diện (* / . / \\).');
      }
      const rel = resolveRelFromCwd(state.cwd, pos[0]);
      if (!rel) return deny('Bị chặn: chỉ được xóa tệp/thư mục bên trong sandbox.');
      const full = resolveInsideSandbox(root, rel, { mustExist: true });
      if (!full || full === root) return fail1(`Không tìm thấy trong sandbox: ${pos[0]}`);
      fs.rmSync(full, { recursive: true, force: false });
      if (state.cwd === rel || state.cwd.startsWith(rel + '/')) state.cwd = '';
      audit('ide_delete', 'sandbox', rel, { via: rawHead });
      return { ok: true, code: 0, stdout: `Đã xóa trong sandbox: ${rel}`, stderr: '', mutate: true };
    }

    // ---- Toolchain dev an toàn (Node --permission, Python, Pio, Git read-only) ----
    if (head === 'node') {
      const sub = rest[0];
      if (sub === '-v' || sub === '--version') return { ok: true, code: 0, stdout: process.version, stderr: '' };
      if (!sub || /^(-e|--eval|-p|--print|-r|--require|--import|--loader|--experimental-loader)$/.test(sub)) {
        return deny('Không cho phép chạy mã động inline (-e/-r/--import); hãy chạy tệp .js trong sandbox.');
      }
      if (runningByTenant.get(lockKey)) return fail1('Đang có lệnh khác chạy trong sandbox. Vui lòng chờ.');
      const permFlags = ['--permission', `--allow-fs-read=${root}`, `--allow-fs-write=${root}`];
      const workDir = resolveInsideSandbox(root, state.cwd, { mustExist: true }) || root;
      let nodeArgs;
      if (sub === '--test') {
        const targets = rest.slice(1);
        for (const t of targets) {
          if (t.startsWith('-')) return deny('Không cho phép cờ tùy ý sau node --test.');
          const r = resolveRelFromCwd(state.cwd, t);
          if (!r || !resolveInsideSandbox(root, r, { mustExist: true })) return deny(`Đường dẫn test không hợp lệ: ${t}`);
        }
        nodeArgs = [...permFlags, '--test', '--test-isolation=none', ...targets.map((t) => {
          const abs = path.join(root, ...resolveRelFromCwd(state.cwd, t).split('/'));
          return path.relative(workDir, abs).replace(/\\/g, '/');
        })];
      } else if (sub === '--check') {
        const rel = resolveRelFromCwd(state.cwd, rest[1]);
        if (!rel || !/\.(js|mjs|cjs)$/i.test(rel)) return deny('Chỉ kiểm tra cú pháp tệp .js/.mjs/.cjs trong sandbox.');
        const full = resolveInsideSandbox(root, rel, { mustExist: true });
        if (!full || !fs.lstatSync(full).isFile()) return fail1(`Không tìm thấy tệp: ${rest[1]}`);
        nodeArgs = ['--check', full];
      } else {
        const rel = resolveRelFromCwd(state.cwd, sub);
        if (!rel || !/\.(js|mjs|cjs)$/i.test(rel)) return deny('Chỉ cho phép chạy tệp .js/.mjs/.cjs bên trong sandbox.');
        const full = resolveInsideSandbox(root, rel, { mustExist: true });
        if (!full || !fs.lstatSync(full).isFile()) return fail1(`Không tìm thấy tệp: ${sub}`);
        nodeArgs = [...permFlags, full, ...rest.slice(1)];
      }
      runningByTenant.set(lockKey, true);
      try {
        const res = await runProcessSafe(process.execPath, nodeArgs, workDir, CMD_TIMEOUT_MS);
        audit('ide_cmd', 'sandbox', args.join(' '), { ok: res.ok, code: res.code });
        return res;
      } finally {
        runningByTenant.delete(lockKey);
      }
    }

    if (head === 'python' || head === 'python3') {
      const sub = rest[0];
      if (!sub || sub === '--version' || sub === '-V') return runProcessSafe(head, ['--version'], root, 5000);
      if (sub.startsWith('-')) return deny('Không cho phép chạy Python inline (-c / -m); hãy chạy tệp .py bên trong sandbox.');
      const rel = resolveRelFromCwd(state.cwd, sub);
      if (!rel || !/\.py$/i.test(rel)) return deny('Chỉ cho phép chạy tệp .py bên trong sandbox.');
      const full = resolveInsideSandbox(root, rel, { mustExist: true });
      if (!full || !fs.lstatSync(full).isFile()) return fail1(`Không tìm thấy tệp Python: ${sub}`);
      if (runningByTenant.get(lockKey)) return fail1('Đang có lệnh khác chạy trong sandbox. Vui lòng chờ.');
      runningByTenant.set(lockKey, true);
      try {
        const res = await runProcessSafe(head, [full, ...rest.slice(1)], path.dirname(full), CMD_TIMEOUT_MS);
        audit('ide_cmd', 'sandbox', args.join(' '), { ok: res.ok, code: res.code });
        return res;
      } finally {
        runningByTenant.delete(lockKey);
      }
    }

    if (head === 'git') {
      const sub = rest[0];
      if (!new Set(['status', 'diff', 'log', 'show', 'branch', '--version']).has(sub)) {
        return deny('Chỉ cho phép lệnh git chỉ đọc: status, diff, log, show, branch, --version.');
      }
      const safeArgs = [sub, ...rest.slice(1).filter((a) => !a.includes('..') && !a.startsWith('/'))];
      return runProcessSafe('git', safeArgs, resolveInsideSandbox(root, state.cwd, { mustExist: true }) || root, CMD_TIMEOUT_MS);
    }

    if (head === 'pio') {
      const sub = rest[0];
      const tc = detectToolchain();
      if (!tc.found) return { ok: false, code: 127, stdout: '', stderr: 'Máy chủ chưa cài PlatformIO (pio).' };
      if (sub === '--version') return { ok: true, code: 0, stdout: tc.version, stderr: '' };
      if (sub === 'device' && rest[1] === 'list') return runProcessSafe(tc.path, ['device', 'list'], root, CMD_TIMEOUT_MS);
      if (sub === 'run' || sub === 'check' || (sub === 'pkg' && rest[1] === 'list')) {
        const dirTok = sub === 'pkg' ? rest[2] : rest[1];
        const subRel = dirTok ? resolveRelFromCwd(state.cwd, dirTok, { allowEmpty: true }) : state.cwd;
        if (subRel === null) return deny('Thư mục PlatformIO vượt ngoài sandbox.');
        const projDir = resolveInsideSandbox(root, subRel, { mustExist: true });
        if (!projDir || !fs.lstatSync(projDir).isDirectory()) return fail1('Không tìm thấy thư mục dự án trong sandbox.');
        const iniCheck = checkSafePlatformioIni(path.join(projDir, 'platformio.ini'));
        if (!iniCheck.ok) return deny(iniCheck.reason);
        if (runningByTenant.get(lockKey)) return fail1('Đang có lệnh khác chạy trong sandbox. Vui lòng chờ.');
        runningByTenant.set(lockKey, true);
        try {
          const res = await runProcessSafe(tc.path, sub === 'pkg' ? ['pkg', 'list'] : [sub], projDir, PIO_TIMEOUT_MS);
          audit('ide_cmd', 'sandbox', args.join(' '), { ok: res.ok, code: res.code });
          return res;
        } finally {
          runningByTenant.delete(lockKey);
        }
      }
      return deny('Chỉ cho phép: pio run [dir], pio check [dir], pio pkg list [dir], pio device list, pio --version.');
    }

    return deny(`Lệnh "${rawHead}" không nằm trong bộ lệnh sandbox. Gõ "help" để xem danh sách lệnh PowerShell/CMD/POSIX hỗ trợ.`);
  }

  async function execute(rawCmd, { root, state, q, audit, lockKey, runningByTenant }) {
    const t0 = Date.now();
    const lex = tokenizeShell(rawCmd);
    if (lex.error) {
      audit('ide_cmd_blocked', 'sandbox', rawCmd.slice(0, 120), { reason: lex.error });
      return { ok: false, blocked: true, command: rawCmd, code: 126, stdout: '', stderr: `[BỊ CHẶN] ${lex.error}`, duration_ms: 0, cwd: state.cwd };
    }
    const parsed = parseStatements(lex.tokens);
    if (parsed.error) {
      return { ok: false, command: rawCmd, code: 2, stdout: '', stderr: parsed.error, duration_ms: 0, cwd: state.cwd };
    }

    const totalCmds = parsed.stmts.reduce((s, st) => s + st.pipeline.length, 0);
    if (totalCmds > MAX_PIPELINE_CMDS) {
      return { ok: false, blocked: true, command: rawCmd, code: 126, stdout: '', stderr: `[BỊ CHẶN] Tối đa ${MAX_PIPELINE_CMDS} lệnh trong một chuỗi.`, duration_ms: 0, cwd: state.cwd };
    }

    let outParts = [];
    let errParts = [];
    let lastRes = { ok: true, code: 0, stdout: '', stderr: '' };
    let mutated = false;
    let shouldClear = false;
    let prevOp = null;

    for (const stmt of parsed.stmts) {
      if (prevOp === '&&' && !lastRes.ok) { prevOp = stmt.nextOp; continue; }
      if (prevOp === '||' && lastRes.ok) { prevOp = stmt.nextOp; continue; }

      let pipeData = null;
      for (let i = 0; i < stmt.pipeline.length; i++) {
        const seg = stmt.pipeline[i];
        const res = await execSingle({
          args: seg.args,
          stdin: i === 0 ? null : pipeData,
          root,
          state,
          q,
          audit,
          lockKey,
          runningByTenant,
        });
        if (res.clear) shouldClear = true;
        if (res.mutate) mutated = true;
        if (res.stderr) errParts.push(res.stderr);

        if (seg.redirect) {
          if (!res.ok && res.blocked) {
            lastRes = res;
            break;
          }
          const targetRel = resolveRelFromCwd(state.cwd, seg.redirect.target);
          if (!targetRel) {
            const msg = `[BỊ CHẶN] Không thể ghi tệp ra ngoài sandbox: ${seg.redirect.target}`;
            audit('ide_cmd_blocked', 'sandbox', rawCmd.slice(0, 120), { reason: msg });
            errParts.push(msg);
            lastRes = { ok: false, blocked: true, code: 126, stdout: '', stderr: msg };
            break;
          }
          const wr = writeSandboxFile(root, targetRel, res.stdout || '', seg.redirect.mode === '>>' ? 'append' : 'write');
          if (!wr.ok) {
            errParts.push(`[BỊ CHẶN] ${wr.error}`);
            lastRes = { ok: false, blocked: true, code: 126, stdout: '', stderr: wr.error };
            break;
          }
          mutated = true;
          pipeData = '';
          lastRes = { ...res, stdout: '' };
        } else {
          pipeData = res.stdout || '';
          lastRes = res;
        }
        if (lastRes.blocked) break;
      }

      if (pipeData) outParts.push(pipeData);
      if (lastRes.blocked) break;
      prevOp = stmt.nextOp;
    }

    return {
      ok: !!lastRes.ok,
      blocked: !!lastRes.blocked,
      command: rawCmd,
      code: lastRes.code ?? (lastRes.ok ? 0 : 1),
      stdout: outParts.join('\n'),
      stderr: errParts.join('\n'),
      duration_ms: Date.now() - t0,
      cwd: state.cwd,
      mutated,
      clear: shouldClear,
    };
  }

  return { execute };
}

module.exports = { createSandboxShell, tokenizeShell, parseStatements };
