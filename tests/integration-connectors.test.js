// Cấu hình kết nối thật do chủ phòng khám nhập: lưu mã hóa, kiểm tra và gọi API thật.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { start } = require('./helper');
const { createService, assertPublicUrl } = require('../modules/integrations/live');
const C = require('../core/crypto');

let t, owner, manager;
before(async () => { t = await start(); owner = t.admin; manager = await t.login('manager'); });
after(() => t.stop());

function listen(handler) {
  const server = http.createServer(handler);
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({ server, base: `http://127.0.0.1:${server.address().port}` })));
}
const close = (server) => new Promise((resolve) => { server.closeAllConnections?.(); server.close(resolve); });
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

test('chủ phòng khám thấy bốn kết nối, quản lý không được mở', async () => {
  const r = await owner.get('/api/adm/integration-connections');
  assert.equal(r.status, 200);
  assert.deepEqual(r.data.map(x => x.kind).sort(), ['bhyt', 'einvoice', 'health_data', 'national_rx']);
  assert.ok(r.data.every(x => !JSON.stringify(x).includes('secret_blob')));
  assert.equal((await manager.get('/api/adm/integration-connections')).status, 403);
});

test('lưu cấu hình áp dụng ngay, bí mật mã hóa và không trả về', async () => {
  const secret = 'token-bi-mat-123';
  const body = {
    enabled: false,
    config: { provider: 'misa', base_url: 'https://8.8.8.8', health_path: '/health', auth_type: 'bearer' },
    secrets: { token: secret },
  };
  const saved = await owner.put('/api/adm/integration-connections/einvoice', body);
  assert.equal(saved.status, 200);
  assert.equal(saved.data.config.base_url, 'https://8.8.8.8');
  assert.equal(saved.data.has_secret, true);
  assert.ok(!JSON.stringify(saved.data).includes(secret));
  const row = t.db.raw.prepare("SELECT * FROM adm_integration_connections WHERE kind = 'einvoice'").get();
  assert.ok(row.secret_blob.startsWith('enc1:'));
  assert.ok(!row.secret_blob.includes(secret));
  const fresh = await owner.get('/api/adm/integration-connections');
  assert.equal(fresh.data.find(x => x.kind === 'einvoice').config.health_path, '/health');
  const cleared = await owner.del('/api/adm/integration-connections/einvoice/secret');
  assert.equal(cleared.data.has_secret, false);
  assert.equal(cleared.data.enabled, false);
  assert.equal(t.db.get("SELECT secret_blob FROM adm_integration_connections WHERE kind = 'einvoice'").secret_blob, null);
});

test('chặn địa chỉ nội bộ khi chạy thật', async () => {
  await assert.rejects(() => assertPublicUrl('https://127.0.0.1/api'), /công cộng|private/i);
  await assert.rejects(() => assertPublicUrl('http://8.8.8.8/api'), /HTTPS/i);
  assert.equal((await assertPublicUrl('https://8.8.8.8/api')).hostname, '8.8.8.8');
});

test('kiểm tra kết nối và gọi API bằng cấu hình đã lưu', async () => {
  let seenAuth = '', seenBody = null;
  const { server, base } = await listen((req, res) => {
    if (req.url === '/health') { res.writeHead(200, { 'content-type': 'application/json' }); return res.end('{"ok":true}'); }
    if (req.url === '/invoice') {
      seenAuth = req.headers.authorization || '';
      let b = ''; req.on('data', c => { b += c; }); req.on('end', () => {
        seenBody = JSON.parse(b || '{}');
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ taxCode: 'CQT-001', lookup: 'TRA-CUU-001', xml: '<HDon/>' }));
      });
      return;
    }
    res.writeHead(404); res.end();
  });
  try {
    const svc = createService({ crypto: C }, { allowPrivate: true });
    svc.migrate(t.db);
    svc.save(t.db, 'einvoice', {
      enabled: true,
      config: { provider: 'custom', base_url: base, health_path: '/health', auth_type: 'bearer', action_paths: { issue: '/invoice' }, response_map: { cqt_code: 'taxCode', lookup_code: 'lookup', xml: 'xml' } },
      secrets: { token: 'secret-token' },
    }, 1);
    const checked = await svc.test(t.db, 'einvoice');
    assert.equal(checked.ok, true);
    assert.equal(checked.status, 'connected');
    const out = await svc.execute(t.db, 'einvoice', 'issue', { invoice: { id: 1 }, lines: [] });
    assert.equal(out.ok, true);
    assert.equal(out.mapped.cqt_code, 'CQT-001');
    assert.equal(out.mapped.lookup_code, 'TRA-CUU-001');
    assert.equal(out.mapped.xml, '<HDon/>');
    assert.equal(seenAuth, 'Bearer secret-token');
    assert.deepEqual(seenBody.data, { invoice: { id: 1 }, lines: [] });
    const row = t.db.get("SELECT status, last_test_at FROM adm_integration_connections WHERE kind = 'einvoice'");
    assert.equal(row.status, 'connected');
    assert.ok(row.last_test_at);
  } finally { await close(server); }
});

test('gửi dữ liệu kiểm tra không chứa thông tin bệnh nhân', async () => {
  let body = null;
  const { server, base } = await listen((req, res) => {
    let b = ''; req.on('data', c => { b += c; }); req.on('end', () => { body = JSON.parse(b || '{}'); res.writeHead(200, { 'content-type': 'application/json' }); res.end('{}'); });
  });
  try {
    const svc = createService({ crypto: C }, { allowPrivate: true });
    svc.save(t.db, 'health_data', { enabled: true, config: { provider: 'custom', base_url: base, health_path: '/', action_paths: { test: '/' } }, secrets: {} }, 1);
    const out = await svc.execute(t.db, 'health_data', 'test', { test: true, message: 'Bonedoc connection test' });
    assert.equal(out.ok, true);
    assert.equal(body.data.test, true);
    assert.ok(!JSON.stringify(body).match(/patient|benh_nhan|full_name|insurance_no/i));
  } finally { await close(server); }
});

test('hóa đơn dùng kết nối thật và cập nhật kết quả từ cổng', async () => {
  const { server, base } = await listen((req, res) => {
    if (req.url === '/health') { res.writeHead(200, { 'content-type': 'application/json' }); return res.end('{"ok":true}'); }
    if (req.url === '/invoice') {
      let b = ''; req.on('data', c => { b += c; }); req.on('end', () => {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ taxCode: 'CQT-LIVE-1', lookup: 'LOOKUP-1', xml: '<HDon/>' }));
      });
      return;
    }
    res.writeHead(404); res.end();
  });
  const previous = t.app.ctx.liveIntegrations;
  try {
    const svc = createService({ crypto: C }, { allowPrivate: true });
    svc.migrate(t.db);
    svc.save(t.db, 'einvoice', {
      enabled: true,
      config: { provider: 'custom', base_url: base, health_path: '/health', action_paths: { issue: '/invoice', test: '/invoice' }, response_map: { cqt_code: 'taxCode', lookup_code: 'lookup', xml: 'xml' } },
      secrets: {},
    }, 1);
    assert.equal((await svc.test(t.db, 'einvoice')).ok, true);
    t.app.ctx.liveIntegrations = svc;
    const invId = t.db.run(`INSERT INTO fin_invoices(symbol, kind, state, seller_name, seller_tax_code, seller_address, buyer_name, total, branch_id)
      VALUES ('C26TAA','original','draft','Phòng khám Test','0101234567','Hà Nội','Nguyễn Văn A',100000,1)`).id;
    t.db.run('INSERT INTO fin_invoice_lines(invoice_id, stt, name, amount) VALUES (?,?,?,?)', invId, 1, 'Khám bệnh', 100000);
    const acc = await t.login('accountant');
    const issued = await acc.post(`/api/finance/invoices/${invId}/issue`, {});
    assert.equal(issued.status, 200, JSON.stringify(issued.data));
    let row;
    for (let i = 0; i < 50; i++) {
      row = t.db.get('SELECT provider_status, cqt_code, lookup_code, xml FROM fin_invoices WHERE id = ?', invId);
      if (row.provider_status === 'accepted') break;
      await sleep(100);
    }
    assert.equal(row.provider_status, 'accepted');
    assert.equal(row.cqt_code, 'CQT-LIVE-1');
    assert.equal(row.lookup_code, 'LOOKUP-1');
    assert.equal(row.xml, '<HDon/>');
  } finally {
    t.app.ctx.liveIntegrations = previous;
    await close(server);
  }
});
