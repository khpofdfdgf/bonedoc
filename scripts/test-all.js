#!/usr/bin/env node
// Chạy TOÀN BỘ kiểm tra rồi in bảng tổng kết:
//   1. tests   kiểm thử máy chủ + hàm giao diện (node --test tests/*.test.js)
//   2. pages   mở mọi mục menu bằng 15 tài khoản mẫu + cổng /platform + trang công khai + app bệnh nhân /app + app nhân viên /m (scripts/ui-check.js)
//   3. mobile  như trên ở màn hình điện thoại 390 px cho các vai trò hay dùng điện thoại
//   4. flow-*  mọi kịch bản thao tác trong scripts/ui-flows (mỗi kịch bản một máy chủ tạm riêng)
// Không đụng data/ thật: mỗi phần dùng máy chủ tạm với dữ liệu mẫu riêng.
//
//   node scripts/test-all.js                 dựng giao diện vào thư mục tạm rồi chạy tất cả
//   node scripts/test-all.js --no-build      dùng web/dist có sẵn (hoặc WEB_DIST)
//   node scripts/test-all.js --only tests,pages,flows --flows a1,c1 --jobs 4 --out THƯ_MỤC
// Mã thoát: 0 = mọi phần đạt; 1 = có phần lỗi.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { spawn, spawnSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..');
const args = process.argv.slice(2);
const opt = (k) => { const i = args.indexOf('--' + k); return i < 0 ? null : (args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : true); };
const list = (v) => (v && v !== true ? String(v).split(',').map((s) => s.trim()).filter(Boolean) : null);
const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\..*/, '').replace('T', '-');
const OUT = path.resolve(opt('out') && opt('out') !== true ? opt('out') : path.join(process.env.KIROCREW_SCRATCH || os.tmpdir(), 'test-all-' + stamp));
const JOBS = Math.max(1, Number(opt('jobs')) || 4);
const only = list(opt('only'));
const want = (k) => !only || only.includes(k) || (k.startsWith('flow-') && only.includes('flows'));
fs.mkdirSync(OUT, { recursive: true });

// ---- Dựng giao diện một lần cho mọi phần
let dist = process.env.WEB_DIST ? path.resolve(process.env.WEB_DIST) : path.join(ROOT, 'web', 'dist');
if (!opt('no-build')) {
  dist = path.join(OUT, 'dist');
  const env = { ...process.env, WEB_OUT: dist };
  for (const k of ['WEB_PAGES', 'WEB_PLATFORM_PAGES', 'WEB_ENTRIES', 'WEB_PATIENT_SCREENS', 'WEB_PATIENT_CARDS', 'WEB_STAFF_SCREENS']) delete env[k];
  const t0 = Date.now();
  const r = spawnSync(process.execPath, [path.join(ROOT, 'web', 'node_modules', 'vite', 'bin', 'vite.js'), 'build', '--logLevel', 'error', '--bypass-lock'], { cwd: path.join(ROOT, 'web'), env, encoding: 'utf8' });
  if (r.status !== 0) { console.error('LỖI DỰNG GIAO DIỆN\n' + r.stdout + r.stderr); process.exit(1); }
  console.log(`Dựng giao diện: ${dist} (${Date.now() - t0} ms)`);
}
if (!fs.existsSync(path.join(dist, 'index.html'))) { console.error('Không có giao diện đã dựng ở ' + dist + ' (bỏ --no-build hoặc chạy: cd web; npm.cmd run build)'); process.exit(1); }

// ---- Danh sách việc
const node = process.execPath;
const check = path.join(ROOT, 'scripts', 'ui-check.js');
const jobs = [];
if (want('tests')) {
  const files = fs.readdirSync(path.join(ROOT, 'tests')).filter((f) => f.endsWith('.test.js')).map((f) => path.join('tests', f));
  jobs.push({ name: 'tests', cmd: [node, '--test', '--no-warnings', ...files], parse: parseTests });
}
if (want('pages')) {
  jobs.push({ name: 'pages', cmd: [node, check, '--platform', '--require-react', '--urls', '/modules/reception_booking.html?clinic=PK001,/modules/queue_tv.html?clinic=PK001,/app,/m/', '--out', path.join(OUT, 'pages')], parse: parseCheck });
}
if (want('mobile')) {
  jobs.push({ name: 'mobile', cmd: [node, check, '--require-react', '--width', '390', '--height', '844', '--users', 'giaohang_kv1,doitac_nhathuoc,doitac_vanchuyen,doitac_cdha,bsdoc_cdha,tieptan_kv1,bacsi_kv1,nhansu_kv1', '--out', path.join(OUT, 'mobile')], parse: parseCheck });
}
const flowDir = path.join(ROOT, 'scripts', 'ui-flows');
const onlyFlows = list(opt('flows'));
for (const f of fs.readdirSync(flowDir).filter((x) => /^[a-z0-9]+\.js$/.test(x)).sort()) {
  const k = f.slice(0, -3);
  if (onlyFlows && !onlyFlows.includes(k)) continue;
  if (!want('flow-' + k)) continue;
  const seed = path.join(flowDir, k + '-seed.js');
  const cmd = [node, check, '--users', 'none', ...(fs.existsSync(seed) ? ['--seed', seed] : []), '--flow', path.join(flowDir, f), '--out', path.join(OUT, 'flow-' + k)];
  jobs.push({ name: 'flow-' + k, cmd, parse: parseCheck });
}

// ---- Chạy song song tối đa JOBS việc
function run(job) {
  return new Promise((resolve) => {
    const t0 = Date.now();
    const logFile = path.join(OUT, job.name + '.log');
    const fd = fs.openSync(logFile, 'w');
    const p = spawn(job.cmd[0], job.cmd.slice(1), { cwd: ROOT, env: { ...process.env, WEB_DIST: dist }, stdio: ['ignore', fd, fd] });
    p.on('exit', (code) => {
      fs.closeSync(fd);
      const text = fs.readFileSync(logFile, 'utf8');
      const s = job.parse(text);
      const r = { name: job.name, code, sec: Math.round((Date.now() - t0) / 1000), log: logFile, ...s, ok: code === 0 && !s.bad };
      console.log(`${r.ok ? 'ĐẠT ' : 'LỖI '} ${job.name.padEnd(10)} ${r.summary}  (${r.sec} s)`);
      resolve(r);
    });
  });
}
function parseTests(t) {
  const n = (k) => Number((new RegExp('ℹ ' + k + ' (\\d+)').exec(t) || [])[1] || 0);
  const fails = [...t.matchAll(/^✖ (.+?) \(\d/gm)].map((m) => m[1]).filter((x, i, a) => a.indexOf(x) === i);
  return { summary: `${n('pass')}/${n('tests')} đạt, ${n('fail')} lỗi`, bad: n('fail') > 0 || n('tests') === 0, details: fails.slice(0, 20) };
}
function parseCheck(t) {
  const m = /Tổng: (\d+) trang, (\d+) có lỗi, (\d+) còn giao diện cũ, (\d+) React/.exec(t);
  if (!m) return { summary: 'không chạy xong (xem log)', bad: true, details: t.trim().split('\n').slice(-8) };
  const details = [];
  const i = t.indexOf('\nLỖI:');
  if (i >= 0) details.push(...t.slice(i + 5).split('\n').map((s) => s.trim()).filter((s) => s && !s.startsWith('Báo cáo') && !s.startsWith('Ảnh')).slice(0, 25));
  return { summary: `${m[1]} trang/bước, ${m[2]} lỗi, ${m[3]} giao diện cũ`, bad: Number(m[2]) > 0, details };
}

(async () => {
  console.log(`Chạy ${jobs.length} phần, ${JOBS} phần cùng lúc. Kết quả: ${OUT}`);
  const queue = [...jobs];
  const results = [];
  await Promise.all(Array.from({ length: Math.min(JOBS, queue.length) }, async () => {
    while (queue.length) results.push(await run(queue.shift()));
  }));
  results.sort((a, b) => jobs.findIndex((j) => j.name === a.name) - jobs.findIndex((j) => j.name === b.name));
  fs.writeFileSync(path.join(OUT, 'summary.json'), JSON.stringify(results, null, 2));
  console.log('\nTỔNG KẾT');
  for (const r of results) {
    console.log(`  ${r.ok ? 'ĐẠT' : 'LỖI'}  ${r.name.padEnd(10)} ${r.summary}`);
    if (!r.ok) for (const d of r.details || []) console.log('         ' + d);
  }
  const bad = results.filter((r) => !r.ok).length;
  console.log(`\n${results.length - bad}/${results.length} phần đạt. Chi tiết: ${path.join(OUT, 'summary.json')}`);
  process.exit(bad ? 1 : 0);
})();
