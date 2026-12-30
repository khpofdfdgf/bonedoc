// Tự phát hành HĐĐT sau khi phiếu thu đủ tiền: cash/CK/QR/online, idempotent, retry, audit từng attempt.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { start } = require('./helper');
const { createService } = require('../modules/integrations/live');
const C = require('../core/crypto');

function seed(db) {
  const u = db.get('SELECT id FROM users WHERE username = ?', 'admin').id;
  const n = db.get('SELECT COUNT(*) n FROM patients').n + 1;
  const pid = db.run('INSERT INTO patients(code, full_name, dob, gender) VALUES (?,?,?,?)', 'BN' + n, 'Nguyễn Văn ' + n, '1990-01-01', 'male').id;
  const vid = db.run('INSERT INTO visits(code, patient_id, doctor_id, payer, registered_at) VALUES (?,?,?,?,?)', 'LK' + n, pid, u, 'self', '2026-12-19T08:00').id;
  const sid = db.run('INSERT INTO services(code,name,category,price) VALUES (?,?,?,?)', 'DV' + n, 'Khám ' + n, 'exam', 150000).id;
  db.run('INSERT INTO visit_services(visit_id, service_id, quantity, unit_price, status) VALUES (?,?,?,?,?)', vid, sid, 1, 150000, 'ordered');
  return { pid, vid };
}
async function setup(t) {
  const cashier = await t.login('cashier'), acc = await t.login('accountant');
  await acc.put('/api/finance/settings', { seller_tax_code: '0101234567', seller_name: 'Phòng khám Test', seller_address: 'Hà Nội' });
  await t.admin.put('/api/finance/settings', { auto_einvoice: true });
  await cashier.post('/api/finance/shifts/open', { counter: 'Q1' });
  return { cashier, acc };
}
const invoiceCount = (db, rid) => db.get("SELECT COUNT(*) n FROM fin_invoices WHERE receipt_id = ? AND kind = 'original'", rid).n;
const attempts = (db, id) => db.all("SELECT detail FROM audit_log WHERE action = 'provider_attempt' AND entity = 'invoice' AND entity_id = ? ORDER BY id", String(id)).map(x => JSON.parse(x.detail));
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
function listen(handler) {
  const server = http.createServer(handler);
  return new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve({ server, base: `http://127.0.0.1:${server.address().port}` })));
}
const close = (server) => new Promise(resolve => { server.closeAllConnections?.(); server.close(resolve); });

test('tiền mặt đủ: tự phát hành đúng một hóa đơn; cấu hình tự động chỉ owner; audit không có secret', async () => {
  const t = await start();
  try {
    const { cashier, acc } = await setup(t);
    assert.equal((await acc.put('/api/finance/settings', { auto_einvoice: false })).status, 403, 'chỉ chủ phòng khám bật/tắt tự động');
    const s = seed(t.db);
    const rc = await cashier.post('/api/finance/receipts', { visit_id: s.vid, payments: [{ method: 'cash', amount: 150000, tendered: 150000 }] });
    assert.equal(rc.status, 200, JSON.stringify(rc.data));
    assert.equal(rc.data.state, 'paid');
    assert.equal(rc.data.invoices.length, 1);
    assert.equal(rc.data.invoices[0].state, 'issued');
    assert.equal(rc.data.invoices[0].provider_status, 'accepted');
    const invId = rc.data.invoices[0].id;
    assert.equal(invoiceCount(t.db, rc.data.id), 1);
    assert.equal(t.db.get('SELECT provider_attempts FROM fin_invoices WHERE id = ?', invId).provider_attempts, 1);
    const logs = attempts(t.db, invId);
    assert.equal(logs.length, 1);
    assert.equal(logs[0].ok, true);
    assert.equal(logs[0].provider, 'mock');
    assert.equal(logs[0].trigger, 'receipt_paid');
    assert.ok(!JSON.stringify(logs).includes('0101234567'), 'audit không chứa payload/MST người bán');
    // event lặp: không tạo hóa đơn thứ hai
    assert.equal((await cashier.post('/api/finance/receipts', { visit_id: s.vid })).status, 409);
    assert.equal((await cashier.post(`/api/finance/receipts/${rc.data.id}/pay`, { method: 'cash', amount: 1 })).status, 400);
    assert.equal(invoiceCount(t.db, rc.data.id), 1);
    // retry sau lỗi mock: cùng hóa đơn, attempts tăng, không nhân đôi
    await acc.put('/api/finance/settings', { invoice_mock_fail: true });
    assert.equal((await cashier.post(`/api/finance/invoices/${invId}/retry`)).status, 409, 'đã accepted thì không retry');
    const rc2 = await cashier.post('/api/finance/receipts', { visit_id: seed(t.db).vid, payments: [{ method: 'cash', amount: 150000 }] });
    const inv2 = rc2.data.invoices[0];
    assert.equal(inv2.provider_status, 'pending_retry');
    assert.equal(invoiceCount(t.db, rc2.data.id), 1);
    await acc.put('/api/finance/settings', { invoice_mock_fail: false });
    const retry = await cashier.post(`/api/finance/invoices/${inv2.id}/retry`, {});
    assert.equal(retry.data.provider_status, 'accepted');
    assert.equal(invoiceCount(t.db, rc2.data.id), 1);
    assert.equal(t.db.get('SELECT provider_attempts FROM fin_invoices WHERE id = ?', inv2.id).provider_attempts, 2);
    assert.equal(attempts(t.db, inv2.id).length, 2);
  } finally { await t.stop(); }
});

test('CK/QR nhập tay: chỉ tự phát hành sau đối soát, xác nhận lặp không nhân đôi', async () => {
  const t = await start();
  try {
    const { cashier, acc } = await setup(t);
    const s = seed(t.db);
    const rc = await cashier.post('/api/finance/receipts', { visit_id: s.vid });
    const pay = await cashier.post(`/api/finance/receipts/${rc.data.id}/pay`, { method: 'transfer', amount: 150000, ref_code: 'FT-AUTO-1' });
    assert.equal(pay.data.state, 'unpaid');
    assert.equal(pay.data.pending_recon, 150000);
    assert.equal(invoiceCount(t.db, rc.data.id), 0, 'chưa đối soát thì chưa phát hành');
    const recon = (await acc.get('/api/finance/reconciliation')).data.find(x => x.tx_ref === 'FT-AUTO-1');
    assert.equal((await acc.post(`/api/finance/reconciliation/${recon.id}/confirm`, {})).status, 200);
    assert.equal((await cashier.get(`/api/finance/receipts/${rc.data.id}`)).data.state, 'paid');
    assert.equal(invoiceCount(t.db, rc.data.id), 1);
    const inv = t.db.get("SELECT id, provider_status FROM fin_invoices WHERE receipt_id = ? AND kind = 'original'", rc.data.id);
    assert.equal(inv.provider_status, 'accepted');
    assert.equal((await acc.post(`/api/finance/reconciliation/${recon.id}/confirm`, {})).status, 409);
    assert.equal(invoiceCount(t.db, rc.data.id), 1);
  } finally { await t.stop(); }
});

test('QR nhập tay: chỉ tự phát hành sau đối soát', async () => {
  const t = await start();
  try {
    const { cashier, acc } = await setup(t);
    const s = seed(t.db);
    const rc = await cashier.post('/api/finance/receipts', { visit_id: s.vid });
    const pay = await cashier.post(`/api/finance/receipts/${rc.data.id}/pay`, { method: 'qr', amount: 150000, ref_code: 'QR-AUTO-1' });
    assert.equal(pay.data.pending_recon, 150000);
    assert.equal(invoiceCount(t.db, rc.data.id), 0);
    const recon = (await acc.get('/api/finance/reconciliation')).data.find(x => x.tx_ref === 'QR-AUTO-1');
    assert.equal((await acc.post(`/api/finance/reconciliation/${recon.id}/confirm`, {})).status, 200);
    assert.equal(invoiceCount(t.db, rc.data.id), 1);
    assert.equal(t.db.get("SELECT payment_method FROM fin_invoices WHERE receipt_id = ? AND kind = 'original'", rc.data.id).payment_method, 'transfer');
  } finally { await t.stop(); }
});

test('online: online_auto_invoice cũ vẫn chạy, webhook lặp không tạo thêm hóa đơn', async () => {
  const t = await start();
  try {
    const { cashier, acc } = await setup(t);
    await t.admin.put('/api/finance/settings', { auto_einvoice: false });
    await acc.put('/api/finance/settings', { online_auto_invoice: true });
    const s = seed(t.db);
    const rc = await cashier.post('/api/finance/receipts', { visit_id: s.vid });
    const lk = (await cashier.post(`/api/finance/receipts/${rc.data.id}/pay-link`, {})).data;
    const paid = await cashier.post(`/api/finance/pay-links/${lk.id}/simulate`, {});
    assert.equal(paid.status, 200, JSON.stringify(paid.data));
    assert.ok(paid.data.invoice?.number);
    assert.equal(paid.data.invoice.id, t.db.get('SELECT auto_invoice_id FROM fin_pay_links WHERE id = ?', lk.id).auto_invoice_id);
    assert.equal(invoiceCount(t.db, rc.data.id), 1);
    assert.equal((await cashier.post(`/api/finance/pay-links/${lk.id}/simulate`, {})).status, 409);
    assert.equal(invoiceCount(t.db, rc.data.id), 1);
  } finally { await t.stop(); }
});

test('provider lỗi: phiếu thu/tiền vẫn còn, sending/pending_retry rõ, retry cùng hóa đơn, audit từng lần', async () => {
  let mode = 'fail';
  const secret = 'pw-bi-mat-khong-duoc-ghi-log';
  const { server, base } = await listen((req, res) => {
    let b = ''; req.on('data', c => { b += c; }); req.on('end', () => {
      if (req.url === '/auth/login') {
        res.writeHead(200, { 'content-type': 'application/json' });
        return res.end(JSON.stringify({ access_token: 'tok-test', expires_in: 600 }));
      }
      if (req.url.includes('/createInvoice/')) {
        if (mode === 'fail') { res.writeHead(500, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ message: 'provider down' })); }
        res.writeHead(200, { 'content-type': 'application/json' });
        return res.end(JSON.stringify({ errorCode: null, result: { invoiceNo: 'C26TAA0000001', codeOfTax: 'CQT-AUTO', reservationCode: 'RES-AUTO', xml: '<HDon/>' } }));
      }
      res.writeHead(404); res.end();
    });
  });
  const t = await start();
  const previous = t.app.ctx.liveIntegrations;
  try {
    const { cashier, acc } = await setup(t);
    await t.admin.put('/api/finance/settings', { auto_einvoice: false });
    const svc = createService({ crypto: C }, { allowPrivate: true });
    svc.migrate(t.db);
    svc.save(t.db, 'einvoice', {
      enabled: true,
      config: { provider: 'viettel', base_url: base, template_code: '1/001', invoice_series: 'C26TAA', supplier_tax_code: '0101234567', auto_issue: true },
      secrets: { username: '0101234567', password: secret },
    }, 1);
    t.app.ctx.liveIntegrations = svc;
    const s = seed(t.db);
    const rc = await cashier.post('/api/finance/receipts', { visit_id: s.vid, payments: [{ method: 'cash', amount: 150000 }] });
    assert.equal(rc.status, 200, JSON.stringify(rc.data));
    assert.equal(rc.data.state, 'paid');
    assert.equal(rc.data.paid, 150000);
    assert.equal(rc.data.invoices.length, 1);
    const invId = rc.data.invoices[0].id;
    let row;
    for (let i = 0; i < 50; i++) {
      row = t.db.get('SELECT provider_status, provider_attempts FROM fin_invoices WHERE id = ?', invId);
      if (row.provider_status === 'pending_retry') break;
      await sleep(100);
    }
    assert.equal(row.provider_status, 'pending_retry');
    assert.equal(row.provider_attempts, 1);
    assert.equal(t.db.get('SELECT status FROM fin_receipts WHERE id = ?', rc.data.id).status, 'active');
    assert.equal(t.db.get("SELECT COUNT(*) n FROM fin_payments WHERE receipt_id = ? AND kind = 'pay'", rc.data.id).n, 1);
    assert.ok(t.db.get("SELECT 1 FROM fin_cashbook WHERE ref_type = 'receipt' AND ref_id = ?", rc.data.id), 'tiền vẫn vào sổ quỹ');
    let logs = attempts(t.db, invId);
    assert.equal(logs.length, 1);
    assert.equal(logs[0].ok, false);
    assert.equal(logs[0].error_code, 'HTTP_ERROR');
    assert.ok(!JSON.stringify(logs).includes(secret), 'audit không lộ mật khẩu provider');
    // retry: cùng id, không nhân đôi
    mode = 'ok';
    const retry = await cashier.post(`/api/finance/invoices/${invId}/retry`, {});
    assert.equal(retry.data.queued, true);
    assert.equal(retry.data.provider_status, 'sending');
    for (let i = 0; i < 50; i++) {
      row = t.db.get('SELECT provider_status, provider_attempts, cqt_code FROM fin_invoices WHERE id = ?', invId);
      if (row.provider_status === 'accepted') break;
      await sleep(100);
    }
    assert.equal(row.provider_status, 'accepted');
    assert.equal(row.provider_attempts, 2);
    assert.equal(row.cqt_code, 'CQT-AUTO');
    assert.equal(invoiceCount(t.db, rc.data.id), 1);
    logs = attempts(t.db, invId);
    assert.equal(logs.length, 2);
    assert.equal(logs[1].ok, true);
    assert.equal(logs[1].trigger, 'retry');
    assert.ok(!JSON.stringify(logs).includes(secret));
    assert.equal((await acc.get(`/api/finance/invoices/${invId}`)).data.provider_attempts_log.length, 2);
  } finally {
    t.app.ctx.liveIntegrations = previous;
    await t.stop();
    await close(server);
  }
});

test('cấu hình tích hợp: manager không được mở/sửa, auto_issue lưu trong config, secret mã hóa', async () => {
  const t = await start();
  try {
    const manager = await t.login('manager');
    assert.equal((await manager.get('/api/adm/integration-connections')).status, 403);
    assert.equal((await manager.put('/api/adm/integration-connections/einvoice', { enabled: true, config: { auto_issue: true }, secrets: {} })).status, 403);
    const secret = 'token-bi-mat-456';
    const saved = await t.admin.put('/api/adm/integration-connections/einvoice', {
      enabled: true,
      config: { provider: 'viettel', base_url: 'https://8.8.8.8', auto_issue: true },
      secrets: { username: 'u', password: secret },
    });
    assert.equal(saved.status, 200, JSON.stringify(saved.data));
    assert.equal(saved.data.config.auto_issue, true);
    assert.ok(!JSON.stringify(saved.data).includes(secret));
    const row = t.db.raw.prepare("SELECT secret_blob FROM adm_integration_connections WHERE kind = 'einvoice'").get();
    assert.ok(row.secret_blob.startsWith('enc1:'));
    assert.ok(!row.secret_blob.includes(secret));
  } finally { await t.stop(); }
});