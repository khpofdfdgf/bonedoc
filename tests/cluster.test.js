// Chạy thật `node server.js` với WORKERS=2 trên cổng ngẫu nhiên, DATA_DIR tạm:
// đăng nhập nền tảng có 2FA (bước 2 rơi vào tiến trình khác bước 1), làm mới bộ nhớ đệm giữa tiến trình, việc nền chỉ một tiến trình chạy,
// healthz / readyz, giới hạn dùng chung giữa tiến trình, khởi động lại cuốn chiếu không rớt yêu cầu, mở lại sau khi dừng.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const net = require('node:net');
const path = require('node:path');
const http = require('node:http');
const { spawn } = require('node:child_process');
const T = require('../core/totp');

const tmp = (p) => fs.mkdtempSync(path.join(process.env.KIROCREW_SCRATCH || os.tmpdir(), p));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const freePort = () => new Promise((res) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); });
const PW = 'SysAdmin2026x';

// Mỗi yêu cầu một kết nối mới (agent: false, Connection: close) nên chia vòng tròn giữa các tiến trình.
function call(port, method, url, body, cookies = {}, headers = {}) {
  return new Promise((resolve, reject) => {
    const data = body === undefined ? null : JSON.stringify(body);
    const cookie = Object.entries(cookies).filter(([, v]) => v).map(([k, v]) => `${k}=${v}`).join('; ');
    const req = http.request({ host: '127.0.0.1', port, method, path: url, agent: false, headers: { Connection: 'close', 'X-Requested-With': 'clinic', ...(data ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) } : {}), ...(cookie ? { cookie } : {}), ...headers } }, (res) => {
      const chunks = []; res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        for (const c of res.headers['set-cookie'] || []) { const kv = c.split(';')[0], i = kv.indexOf('='); cookies[kv.slice(0, i)] = kv.slice(i + 1); }
        const txt = Buffer.concat(chunks).toString('utf8'); let json = null; try { json = JSON.parse(txt); } catch { /* không phải JSON */ }
        resolve({ status: res.statusCode, data: json, text: txt, headers: res.headers });
      });
    });
    req.setTimeout(8000, () => req.destroy(new Error('quá hạn')));
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });
}

async function startServer(extra = {}) {
  const port = await freePort(), dataDir = tmp('cluster-'), probe = path.join(dataDir, 'probe.txt'), logs = [];
  const env = { ...process.env, PORT: String(port), HOST: '127.0.0.1', DATA_DIR: dataDir, CLINIC_KEY: 'c'.repeat(64), PLATFORM_ADMIN_PASSWORD: PW, SCHED_OFF: '1', WORKERS: '2', SCALE_TEST_PROBE: probe, ...extra };
  for (const k of ['NODE_ENV', 'REDIS_URL', 'RL_MODE', 'TRUST_PROXY', 'PUBLIC_URL', 'JOBS_OFF', 'BD_CLUSTER', 'BD_WORKER', 'BD_WORKERS']) if (!(k in extra)) delete env[k];
  const child = spawn(process.execPath, ['--no-warnings', path.join(__dirname, '..', 'server.js')], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  child.stdout.on('data', (d) => logs.push(String(d))); child.stderr.on('data', (d) => logs.push(String(d)));
  const exited = new Promise((r) => child.once('exit', r));
  for (let i = 0; i < 120; i++) { try { if ((await call(port, 'GET', '/healthz')).status === 200) break; } catch { /* chưa nghe cổng */ } await sleep(250); }
  return { port, dataDir, probe, child, logs, exited, stop: async () => { try { child.kill(); } catch { /* đã thoát */ } await Promise.race([exited, sleep(8000)]); } };
}

const loginAdmin = async (port) => { const jar = {}; const r = await call(port, 'POST', '/api/platform/login', { username: 'sysadmin', password: PW }, jar); return { jar, r }; };
const status = async (port, jar) => (await call(port, 'GET', '/api/platform/scale/status', undefined, jar)).data;

test('WORKERS=2: hai tiến trình, đăng nhập 2FA bước 2 sang tiến trình khác, làm mới bộ nhớ đệm, việc nền chỉ leader, healthz / readyz, giới hạn dùng chung', { timeout: 120000 }, async (t) => {
  const s = await startServer();
  try {
    // ---- healthz / readyz
    const hz = await call(s.port, 'GET', '/healthz'); assert.equal(hz.status, 200); assert.deepEqual(hz.data, { ok: true });
    const rz = await call(s.port, 'GET', '/readyz'); assert.equal(rz.status, 200); assert.equal(rz.data.ready, true); assert.equal(rz.data.db, 'ok'); assert.equal(rz.data.redis, 'tat');

    // ---- bật 2FA cho sysadmin
    const { jar, r } = await loginAdmin(s.port); assert.equal(r.status, 200);
    const setup = await call(s.port, 'POST', '/api/platform/2fa/setup', {}, jar); assert.equal(setup.status, 200);
    const en = await call(s.port, 'POST', '/api/platform/2fa/enable', { code: T.totp(setup.data.secret) }, jar);
    assert.equal(en.status, 200, JSON.stringify(en.data)); assert.ok(en.data.backup_codes.length > 0);
    const backup = en.data.backup_codes;

    // ---- 2FA: bước 1 và bước 2 là hai kết nối liên tiếp => hai tiến trình khác nhau; lặp để chắc chắn mọi cặp đều chạy được
    const before = await status(s.port, jar);
    assert.equal(before.processes.length, 2, JSON.stringify(before.processes));
    assert.equal(before.mode.clustered, true); assert.equal(before.mode.shared_state, true);
    for (let i = 0; i < 3; i++) {
      const c = {}, a = await call(s.port, 'POST', '/api/platform/login', { username: 'sysadmin', password: PW }, c);
      assert.equal(a.data.need_otp, true, JSON.stringify(a.data));
      const b = await call(s.port, 'POST', '/api/platform/login/otp', { challenge: a.data.challenge, code: backup[i] }, c);
      assert.equal(b.status, 200, JSON.stringify(b.data));
      assert.equal((await call(s.port, 'GET', '/api/platform/me', undefined, c)).status, 200);
    }
    // mã thử thách dùng một lần: dùng lại ở tiến trình nào cũng bị từ chối
    const c2 = {}, a2 = await call(s.port, 'POST', '/api/platform/login', { username: 'sysadmin', password: PW }, c2);
    assert.equal((await call(s.port, 'POST', '/api/platform/login/otp', { challenge: a2.data.challenge, code: backup[3] }, c2)).status, 200);
    assert.equal((await call(s.port, 'POST', '/api/platform/login/otp', { challenge: a2.data.challenge, code: backup[4] }, {})).status, 401);
    // số lần thử sai cũng đếm chung giữa tiến trình: 5 lần sai (xen kẽ tiến trình) rồi khóa
    const c3 = {}, a3 = await call(s.port, 'POST', '/api/platform/login', { username: 'sysadmin', password: PW }, c3);
    for (let i = 0; i < 5; i++) assert.equal((await call(s.port, 'POST', '/api/platform/login/otp', { challenge: a3.data.challenge, code: '000000' }, {})).status, 401);
    assert.equal((await call(s.port, 'POST', '/api/platform/login/otp', { challenge: a3.data.challenge, code: '000000' }, {})).status, 429);
    const after = await status(s.port, jar);
    assert.ok(after.processes.every((p) => p.requests > 3), 'cả hai tiến trình đều phục vụ: ' + JSON.stringify(after.processes.map((p) => p.requests)));

    // ---- làm mới bộ nhớ đệm giữa tiến trình: đổi cấu hình ở một tiến trình, tiến trình kia thấy trong ~2 giây
    const cfgRead = async () => (await call(s.port, 'GET', '/api/platform/scale/config', undefined, jar)).data.fields.find((f) => f.key === 'RL_API').value;
    for (let i = 0; i < 4; i++) assert.equal(await cfgRead(), '');   // đưa bộ nhớ đệm của cả hai tiến trình vào trạng thái "chưa đặt"
    const put = await call(s.port, 'PUT', '/api/platform/scale/config', { password: PW, values: { RL_API: '777' } }, jar);
    assert.equal(put.status, 200, JSON.stringify(put.data));
    const t0 = Date.now(); let seen = 0, tries = 0;
    while (Date.now() - t0 < 2500 && seen < 6) { tries++; if (await cfgRead() === '777') seen++; else seen = 0; await sleep(100); }
    assert.ok(seen >= 6, `cả hai tiến trình phải thấy giá trị mới trong 2,5 giây (seen=${seen}, tries=${tries})`);

    // ---- việc nền chỉ một tiến trình (leader = tiến trình số 1) chạy
    await sleep(1200);
    const pids = fs.readFileSync(s.probe, 'utf8').split('\n').filter(Boolean);
    assert.ok(pids.length >= 3, 'việc nền có chạy'); assert.equal(new Set(pids).size, 1, 'chỉ một tiến trình chạy việc nền: ' + [...new Set(pids)]);
    const leaders = after.processes.filter((p) => p.leader); assert.equal(leaders.length, 1); assert.equal(leaders[0].index, 1);
    assert.equal(String(leaders[0].pid), pids[0]);

    // ---- giới hạn tốc độ ở cổng vào dùng chung giữa tiến trình: đặt 4 lần / phút cho nhóm đăng nhập, bật; 4 lần đầu qua, lần 5 bị chặn dù rơi vào tiến trình nào
    const p2 = await call(s.port, 'PUT', '/api/platform/scale/config', { password: PW, values: { RL_MODE: 'on', RL_AUTH: '4', RL_API: '1000' } }, jar);
    assert.equal(p2.status, 200);
    await sleep(2500);   // chờ cả hai tiến trình đọc lại cấu hình (2 giây)
    while (Date.now() % 60000 > 52000) await sleep(500);   // không vắt qua ranh giới phút
    const codes = [];
    for (let i = 0; i < 6; i++) codes.push((await call(s.port, 'POST', '/api/platform/login', { username: 'nobody' + i, password: 'x' }, {})).status);
    assert.deepEqual(codes, [401, 401, 401, 401, 429, 429], 'đúng 4 lần rồi chặn, không yếu đi 2 lần: ' + codes);
  } finally { await s.stop(); }
});

test('khởi động lại cuốn chiếu không rớt yêu cầu; tiến trình chết được chạy lại; dừng máy chủ thì các tiến trình thoát', { timeout: 120000 }, async () => {
  const s = await startServer();
  try {
    const { jar, r } = await loginAdmin(s.port); assert.equal(r.status, 200);
    const pidsOf = async () => (await status(s.port, jar)).processes.map((p) => p.pid).sort();
    const old = await pidsOf(); assert.equal(old.length, 2);
    // bắn yêu cầu liên tục trong lúc khởi động lại
    let stop = false; const fails = []; let sent = 0;
    const hammer = (async () => { while (!stop) { try { const x = await call(s.port, 'GET', '/healthz'); sent++; if (x.status !== 200) fails.push(x.status); } catch (e) { fails.push(e.message); } await sleep(3); } })();
    const denied = await call(s.port, 'POST', '/api/platform/scale/restart', { password: 'sai-sai-sai-1' }, jar); assert.equal(denied.status, 400);
    const go = await call(s.port, 'POST', '/api/platform/scale/restart', { password: PW }, jar); assert.equal(go.status, 200, JSON.stringify(go.data));
    let now = old; const t0 = Date.now();
    while (Date.now() - t0 < 60000) { await sleep(500); try { now = await pidsOf(); } catch { continue; } if (now.length === 2 && now.every((p) => !old.includes(p))) break; }
    stop = true; await hammer;
    assert.ok(now.length === 2 && now.every((p) => !old.includes(p)), `cả hai tiến trình phải được thay: ${old} -> ${now}`);
    assert.deepEqual(fails, [], `không rớt yêu cầu nào (đã gửi ${sent})`); assert.ok(sent > 15, 'đã gửi ' + sent);
    // vẫn có đúng một leader
    const st = await status(s.port, jar); assert.equal(st.processes.filter((p) => p.leader).length, 1);
    // tiến trình chết bất ngờ: được chạy lại
    process.kill(now[1], 'SIGKILL');
    let back = false; for (let i = 0; i < 60 && !back; i++) { await sleep(500); try { const p = await pidsOf(); back = p.length === 2 && !p.includes(now[1]); } catch { /* đang chạy lại */ } }
    assert.ok(back, 'tiến trình chết được chạy lại');
    assert.equal((await call(s.port, 'GET', '/readyz')).status, 200);
  } finally {
    await s.stop();
  }
  // sau khi dừng: cổng không còn nghe
  await sleep(1500);
  await assert.rejects(call(s.port, 'GET', '/healthz'));
});
