// Kiểm thử màn hình code độc lập (/ide): phân quyền, cô lập sandbox, CRUD tệp, chặn path traversal và lệnh nguy hiểm.
const test = require('node:test');
const assert = require('node:assert');
const { start } = require('./helper');

test('IDE sandbox: phân quyền, CRUD tệp, tìm kiếm, chặn path traversal', async () => {
  const t = await start();
  try {
    const doc = await t.login('doctor');
    const tech = await t.login('tech_admin');

    // Khách và bác sĩ không vào được IDE
    assert.equal((await t.client().get('/api/ide/info')).status, 401);
    assert.equal((await doc.get('/api/ide/info')).status, 403);
    assert.equal((await doc.get('/api/ide/tree')).status, 403);

    // tech_admin truy cập được và thấy tệp khởi tạo
    const info = await tech.get('/api/ide/info');
    assert.equal(info.status, 200);
    assert.ok(info.data.stats.file_count >= 4);

    // Chặn path traversal / tên cấm
    for (const bad of ['../secret.txt', '/etc/passwd', 'C:\\Windows\\win.ini', 'node_modules/a.js', '.git/config', 'scripts/../../package.json']) {
      assert.equal((await tech.get(`/api/ide/file?path=${encodeURIComponent(bad)}`)).status, 400, bad);
      assert.equal((await tech.post('/api/ide/file', { path: bad, type: 'file', content: 'x' })).status, 400, bad);
    }

    // Tạo thư mục & tệp, đọc, sửa, tìm kiếm, đổi tên, xóa
    assert.equal((await tech.post('/api/ide/file', { path: 'demo', type: 'folder' })).status, 200);
    assert.equal((await tech.post('/api/ide/file', { path: 'demo/app.js', type: 'file', content: 'const x = "BONEDOC_UNIQUE_42";\n' })).status, 200);

    const read1 = await tech.get('/api/ide/file?path=demo/app.js');
    assert.equal(read1.status, 200);
    assert.match(read1.data.content, /BONEDOC_UNIQUE_42/);

    const upd = await tech.put('/api/ide/file', { path: 'demo/app.js', content: 'console.log("BONEDOC_UPDATED_99");\n' });
    assert.equal(upd.status, 200);

    const hit = await tech.get('/api/ide/search?q=BONEDOC_UPDATED_99');
    assert.equal(hit.status, 200);
    assert.equal(hit.data.results.length, 1);
    assert.equal(hit.data.results[0].path, 'demo/app.js');

    assert.equal((await tech.post('/api/ide/rename', { from: 'demo/app.js', to: 'demo/main.js' })).status, 200);
    assert.equal((await tech.get('/api/ide/file?path=demo/main.js')).status, 200);
    assert.equal((await tech.get('/api/ide/file?path=demo/app.js')).status, 404);

    assert.equal((await tech.del('/api/ide/file?path=demo')).status, 200);
    assert.equal((await tech.get('/api/ide/file?path=demo/main.js')).status, 404);
  } finally {
    await t.stop();
  }
});

test('IDE sandbox runner: chạy test/JS an toàn, chặn lệnh nguy hiểm và thoát sandbox', async () => {
  const t = await start();
  try {
    const tech = await t.login('tech_admin');

    // ls & help
    const ls = await tech.post('/api/ide/run', { command: 'ls' });
    assert.equal(ls.status, 200);
    assert.equal(ls.data.ok, true);
    assert.match(ls.data.stdout, /README\.md/);

    // node --check & node --test
    const chk = await tech.post('/api/ide/run', { command: 'node --check scripts/hello.js' });
    assert.equal(chk.data.ok, true);

    const tst = await tech.post('/api/ide/run', { command: 'node --test tests/sample.test.js' });
    assert.equal(tst.data.ok, true);
    assert.match(tst.data.stdout, /pass 1/);

    // Chạy JS cố gắng đọc tệp ngoài sandbox -> Node --permission phải chặn (ERR_ACCESS_DENIED)
    await tech.post('/api/ide/file', {
      path: 'scripts/escape.js',
      type: 'file',
      content: `const fs = require('node:fs');
try { fs.readFileSync(${JSON.stringify(__filename)}); console.log('ESCAPED'); }
catch (e) { console.log('BLOCKED:' + e.code); }`,
    });
    const esc = await tech.post('/api/ide/run', { command: 'node scripts/escape.js' });
    assert.equal(esc.data.ok, true);
    assert.match(esc.data.stdout, /BLOCKED:ERR_ACCESS_DENIED/);
    assert.doesNotMatch(esc.data.stdout, /ESCAPED/);

    // Chạy chuỗi lệnh PowerShell / CMD / POSIX, pipe và redirection bên trong sandbox
    const chain = await tech.post('/api/ide/run', { command: 'md pws && cd pws && echo "xin chao sandbox" > note.txt && Add-Content note.txt "dong 2" && Get-Content note.txt' });
    assert.equal(chain.data.ok, true);
    assert.equal(chain.data.cwd, 'pws');
    assert.equal(chain.data.mutated, true);
    assert.match(chain.data.stdout, /xin chao sandbox/);
    assert.match(chain.data.stdout, /dong 2/);

    // Pipe & lọc nội dung trong sandbox
    const piped = await tech.post('/api/ide/run', { command: 'cat note.txt | Select-String "dong 2"' });
    assert.equal(piped.data.ok, true);
    assert.match(piped.data.stdout, /dong 2/);
    assert.doesNotMatch(piped.data.stdout, /xin chao/);

    // Test-Path, Copy-Item, Move-Item, cd .. về gốc sandbox, Remove-Item
    assert.equal((await tech.post('/api/ide/run', { command: 'Test-Path note.txt' })).data.stdout, 'True');
    assert.equal((await tech.post('/api/ide/run', { command: 'Copy-Item note.txt copy.txt && Move-Item copy.txt renamed.txt' })).data.ok, true);
    assert.equal((await tech.post('/api/ide/run', { command: 'cd .. && Remove-Item pws' })).data.ok, true);
    assert.equal((await tech.post('/api/ide/run', { command: 'pwd' })).data.cwd, '');
    assert.equal((await tech.post('/api/ide/run', { command: 'tree' })).data.ok, true);
    assert.equal((await tech.post('/api/ide/run', { command: 'node --version' })).data.ok, true);

    // Lệnh mạng cô lập & quản trị chỉ đọc (không sửa HĐH, không lộ bí mật)
    assert.equal((await tech.post('/api/ide/run', { command: 'ipconfig' })).data.ok, true);
    assert.equal((await tech.post('/api/ide/run', { command: 'Get-ComputerInfo' })).data.ok, true);
    assert.match((await tech.post('/api/ide/run', { command: 'ps' })).data.stdout, /sandbox-shell/);
    const envRes = await tech.post('/api/ide/run', { command: 'env' });
    assert.equal(envRes.data.ok, true);
    assert.doesNotMatch(envRes.data.stdout, /CLINIC_KEY|ADMIN_PASSWORD/);
    assert.equal((await tech.post('/api/ide/run', { command: 'nslookup localhost' })).data.ok, true);

    // Chặn SSRF / metadata đám mây & curl ghi/POST
    const meta1 = await tech.post('/api/ide/run', { command: 'curl http://169.254.169.254/latest/meta-data/' });
    assert.equal(meta1.data.blocked, true);
    const meta2 = await tech.post('/api/ide/run', { command: 'curl file:///etc/passwd' });
    assert.equal(meta2.data.blocked, true);
    const postCurl = await tech.post('/api/ide/run', { command: 'curl -X POST http://127.0.0.1:3000/api/auth/login' });
    assert.equal(postCurl.data.blocked, true);
    const pingMeta = await tech.post('/api/ide/run', { command: 'ping 169.254.169.254' });
    assert.equal(pingMeta.data.blocked, true);

    // Chặn toàn bộ lệnh mở shell HĐH / vượt ngoài sandbox / nguy hiểm
    const dangerous = [
      'rm -rf /',
      'rm ../server.js',
      'rm *',
      'del C:\\Windows\\win.ini',
      'mv scripts/hello.js ../escape.js',
      'cat ../package.json',
      'echo hack > ../escape.txt',
      'cd ..',
      'powershell -Command whoami',
      'cmd /c dir',
      'bash -c id',
      'wsl whoami',
      'sc query',
      'reg query HKLM\\Software',
      'netsh interface show interface',
      'ls && powershell whoami',
      'echo `whoami`',
      'echo $(whoami)',
      'node -e "console.log(1)"',
      'node --require evil.js scripts/hello.js',
      'python -c "print(1)"',
      'npm install lodash',
      'git push origin main',
      'pio run ..',
      'node ../server.js',
    ];
    for (const cmd of dangerous) {
      const r = await tech.post('/api/ide/run', { command: cmd });
      assert.equal(r.status, 200, cmd);
      assert.equal(r.data.blocked, true, `Phải chặn lệnh nguy hiểm: ${cmd}`);
      assert.equal(r.data.ok, false, cmd);
    }

    // Chặn platformio.ini chứa extra_scripts
    await tech.post('/api/ide/file', { path: 'badpio/platformio.ini', type: 'file', content: '[env:esp32]\nextra_scripts = pre:hack.py\n' });
    const badPio = await tech.post('/api/ide/run', { command: 'pio run badpio' });
    assert.equal(badPio.data.blocked, true);

    // Build ESP từ /ide: kiểm tra status, phân quyền, và chặn path traversal / thiếu nguồn
    const doc = await t.login('doctor');
    assert.equal((await doc.get('/api/ide/build-esp/status')).status, 403);
    const bst = await tech.get('/api/ide/build-esp/status');
    assert.equal(bst.status, 200);
    assert.equal(bst.data.available, true);
    assert.equal((await tech.post('/api/ide/build-esp', { project_dir: '../outside' })).status, 400);
    assert.equal((await tech.post('/api/ide/build-esp', { project_dir: 'kiosk' })).status, 400); // chưa có main/.ino
  } finally {
    await t.stop();
  }
});
