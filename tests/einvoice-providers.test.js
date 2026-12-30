// Kiểm thử adapter hóa đơn điện tử có sẵn: VNPT Invoice (SOAP) và Viettel SInvoice (REST v2).
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { start } = require('./helper');
const { createService } = require('../modules/integrations/live');
const { buildActionRequest, parseVnptResult } = require('../modules/integrations/einvoice/vnpt');
const { buildInvoicePayload, buildCancelForm } = require('../modules/integrations/einvoice/viettel');
const C = require('../core/crypto');

let t;
before(async () => { t = await start(); });
after(() => t.stop());

function listen(handler) {
  const server = http.createServer(handler);
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({ server, base: `http://127.0.0.1:${server.address().port}` })));
}
const close = (server) => new Promise((resolve) => { server.closeAllConnections?.(); server.close(resolve); });
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const readBody = (req) => new Promise((resolve) => { let b = ''; req.on('data', (c) => { b += c; }); req.on('end', () => resolve(b)); });

const samplePayload = {
  invoice: {
    id: 42, kind: 'original', form_no: '1/001', symbol: 'C26TAA', number: 7,
    issued_at: '2026-12-27T08:30', total: 210000, vat_amount: 10000,
    seller: { name: 'Phòng khám Mẫu', tax_code: '0101234567', address: 'Hà Nội' },
    buyer: { name: 'Nguyễn Văn A', org: 'Công ty ABC', tax_code: '0301234567', address: 'TP.HCM', email: 'a@example.vn' },
    payment_method: 'transfer',
  },
  lines: [
    { line_type: 'goods', name: 'Khám tổng quát', unit: 'Lần', qty: 1, unit_price: 100000, amount: 100000, vat_rate: null, vat_amount: 0 },
    { line_type: 'goods', name: 'Thuốc kê đơn ]]>', unit: 'Hộp', qty: 1, unit_price: 110000, amount: 110000, vat_rate: 0.1, vat_amount: 10000 },
  ],
};

test('danh sách cấu hình trả provider_presets cho VNPT và Viettel', async () => {
  const r = await t.admin.get('/api/adm/integration-connections');
  assert.equal(r.status, 200);
  const einv = r.data.find((x) => x.kind === 'einvoice');
  assert.ok(einv.provider_presets?.vnpt);
  assert.ok(einv.provider_presets?.viettel);
  assert.ok(einv.fields.some((f) => f.key === 'template_code'));
  assert.ok(einv.fields.some((f) => f.key === 'invoice_series'));
  assert.ok(einv.fields.some((f) => f.key === 'supplier_tax_code'));
  assert.ok(einv.secret_fields.some((f) => f.key === 'account'));
  assert.ok(einv.secret_fields.some((f) => f.key === 'acpass'));
});

test('VNPT: dựng SOAP thoát CDATA an toàn và đọc kết quả OK / ERR', () => {
  const creds = { account: 'acc', acpass: 'pass-bi-mat', username: 'usr', password: 'pw' };
  const req = buildActionRequest('issue', { template_code: '1/001', invoice_series: 'C26TAA' }, creds, samplePayload);
  assert.equal(req.soapAction, 'ImportAndPublishInv');
  assert.ok(!req.body.includes('Thuốc kê đơn ]]>'));
  assert.ok(req.body.includes('Thuốc kê đơn ]]&gt;'));
  assert.ok(req.body.includes('<pattern>1/001</pattern>'));
  assert.ok(req.body.includes('<serial>C26TAA</serial>'));

  const ok = parseVnptResult('ImportAndPublishInv', '<soap:Envelope><soap:Body><ImportAndPublishInvResponse><ImportAndPublishInvResult>OK:1/001;C26TAA-BD-C26TAA-42-7_1001</ImportAndPublishInvResult></ImportAndPublishInvResponse></soap:Body></soap:Envelope>');
  assert.equal(ok.number, '1001');
  assert.equal(ok.lookup_code, 'BD-C26TAA-42-7_1001');

  assert.throws(() => parseVnptResult('ImportAndPublishInv', '<ImportAndPublishInvResult>ERR:30</ImportAndPublishInvResult>'), /ERR:30.*Ngày lập/);
  assert.throws(() => parseVnptResult('ImportAndPublishInv', '<ImportAndPublishInvResult>ERR:1</ImportAndPublishInvResult>'), (e) => e.code === 'AUTH_FAILED');
});

test('VNPT: test WSDL, phát hành, thay thế, điều chỉnh và hủy qua HTTP', async () => {
  const calls = [];
  const { server, base } = await listen(async (req, res) => {
    const body = await readBody(req);
    calls.push({ method: req.method, url: req.url, soapAction: req.headers.soapaction, body });
    if (req.method === 'GET' && req.url.includes('WSDL')) {
      res.writeHead(200, { 'content-type': 'text/xml' });
      return res.end('<definitions/>');
    }
    res.writeHead(200, { 'content-type': 'text/xml; charset=utf-8' });
    if (String(req.headers.soapaction).includes('ImportAndPublishInv')) {
      return res.end('<ImportAndPublishInvResponse><ImportAndPublishInvResult>OK:1/001;C26TAA-BD-C26TAA-42-7_2001</ImportAndPublishInvResult></ImportAndPublishInvResponse>');
    }
    if (String(req.headers.soapaction).includes('ReplaceInvoiceAction')) {
      return res.end('<ReplaceInvoiceActionResponse><ReplaceInvoiceActionResult>OK:1/001;C26TAA-BD-C26TAA-43-8_2002</ReplaceInvoiceActionResult></ReplaceInvoiceActionResponse>');
    }
    if (String(req.headers.soapaction).includes('AdjustInvoiceAction')) {
      return res.end('<AdjustInvoiceActionResponse><AdjustInvoiceActionResult>OK:1/001;C26TAA-BD-C26TAA-44-9_2003</AdjustInvoiceActionResult></AdjustInvoiceActionResponse>');
    }
    if (String(req.headers.soapaction).includes('cancelInv')) {
      return res.end('<cancelInvResponse><cancelInvResult>OK:</cancelInvResult></cancelInvResponse>');
    }
    res.end('<faultstring>ERR:5</faultstring>');
  });

  try {
    const svc = createService({ crypto: C }, { allowPrivate: true });
    svc.migrate(t.db);
    svc.save(t.db, 'einvoice', {
      enabled: true,
      config: { provider: 'vnpt', base_url: base, template_code: '1/001', invoice_series: 'C26TAA', health_path: '/PublishService.asmx?WSDL' },
      secrets: { account: 'vnpt_acc', acpass: 'vnpt_acpass', username: 'vnpt_user', password: 'vnpt_pass' },
    }, 1);

    const checked = await svc.test(t.db, 'einvoice');
    assert.equal(checked.ok, true);
    assert.equal(checked.status, 'connected');

    const issued = await svc.execute(t.db, 'einvoice', 'issue', samplePayload);
    assert.equal(issued.ok, true);
    assert.equal(issued.mapped.number, '2001');
    assert.equal(issued.mapped.lookup_code, 'BD-C26TAA-42-7_2001');

    const replaced = await svc.execute(t.db, 'einvoice', 'replace', {
      ...samplePayload,
      invoice: { ...samplePayload.invoice, id: 43, number: 8, kind: 'replacement', ref_invoice_id: 42, ref_symbol: 'C26TAA', ref_number: 7, reason: 'Sai tên đơn vị' },
    });
    assert.equal(replaced.ok, true);
    assert.equal(replaced.mapped.number, '2002');
    assert.ok(calls.some((c) => c.url === '/BusinessService.asmx' && c.soapAction.includes('ReplaceInvoiceAction') && c.body.includes('BD-C26TAA-42-7')));

    const adjusted = await svc.execute(t.db, 'einvoice', 'adjust', {
      ...samplePayload,
      invoice: { ...samplePayload.invoice, id: 44, number: 9, kind: 'adjustment', ref_invoice_id: 42, ref_symbol: 'C26TAA', ref_number: 7, total: -50000, vat_amount: 0, reason: 'Giảm tiền' },
    });
    assert.equal(adjusted.ok, true);
    assert.ok(calls.some((c) => c.soapAction?.includes('AdjustInvoiceAction') && c.body.includes('&lt;Type&gt;3&lt;/Type&gt;') || c.body.includes('<Type>3</Type>')));

    const cancelled = await svc.execute(t.db, 'einvoice', 'cancel', {
      invoice: { id: 42, symbol: 'C26TAA', number: 7 },
    });
    assert.equal(cancelled.ok, true);
    assert.ok(calls.some((c) => c.soapAction?.includes('cancelInv') && c.body.includes('<fkey>BD-C26TAA-42-7</fkey>')));
  } finally {
    await close(server);
  }
});

test('Viettel: payload thay thế/điều chỉnh, form hủy và kiểm tra MST an toàn', () => {
  const rep = buildInvoicePayload('replace', { template_code: '1/001', invoice_series: 'C26TAA', supplier_tax_code: '0101234567' }, {
    ...samplePayload,
    invoice: { ...samplePayload.invoice, kind: 'replacement', ref_symbol: 'C26TAA', ref_number: 7, ref_date: '2026-12-26', reason: 'Sai thông tin' },
  });
  assert.equal(rep.body.generalInvoiceInfo.adjustmentType, '3');
  assert.equal(rep.body.generalInvoiceInfo.originalInvoiceId, 'C26TAA7');
  assert.equal(rep.body.generalInvoiceInfo.adjustedNote, 'Sai thông tin');

  const form = buildCancelForm({ supplier_tax_code: '0101234567' }, { invoice: { symbol: 'C26TAA', number: 7, issued_at: '2026-12-27T08:30', reason: 'Hủy nhầm', minutes: 'BB-01' } });
  assert.equal(form.get('invoiceNo'), 'C26TAA7');
  assert.equal(form.get('supplierTaxCode'), '0101234567');

  assert.throws(() => buildInvoicePayload('issue', { supplier_tax_code: '../admin' }, { invoice: { seller: {} }, lines: [] }), /không hợp lệ/);
});

test('Viettel: auth/login cache token, tự login lại khi 401, phát hành và hủy qua HTTP', async () => {
  let loginCount = 0;
  let force401Once = true;
  let seenCookie = '';
  let seenUrl = '';
  let seenCancel = '';

  const { server, base } = await listen(async (req, res) => {
    const body = await readBody(req);
    if (req.url === '/auth/login') {
      loginCount++;
      res.writeHead(200, { 'content-type': 'application/json' });
      return res.end(JSON.stringify({ access_token: `tok-${loginCount}`, expires_in: 600 }));
    }
    if (req.url.includes('/createInvoice/')) {
      seenUrl = req.url;
      seenCookie = req.headers.cookie || '';
      if (force401Once) {
        force401Once = false;
        res.writeHead(401, { 'content-type': 'application/json' });
        return res.end(JSON.stringify({ message: 'Token expired' }));
      }
      res.writeHead(200, { 'content-type': 'application/json' });
      return res.end(JSON.stringify({
        errorCode: null,
        result: { invoiceNo: 'C26TAA0000007', codeOfTax: 'MCT-VT-001', reservationCode: 'TRA-VT-001', xml: '<HDon>VT</HDon>' },
      }));
    }
    if (req.url.includes('/cancelTransactionInvoice')) {
      seenCancel = body;
      res.writeHead(200, { 'content-type': 'application/json' });
      return res.end(JSON.stringify({ errorCode: null, description: 'CANCEL TRANSACTION INVOICE SUCCESS' }));
    }
    res.writeHead(404); res.end();
  });

  try {
    const svc = createService({ crypto: C }, { allowPrivate: true });
    svc.migrate(t.db);
    svc.save(t.db, 'einvoice', {
      enabled: true,
      config: { provider: 'viettel', base_url: base, template_code: '1/001', invoice_series: 'C26TAA', supplier_tax_code: '0101234567' },
      secrets: { username: '0101234567', password: 'pw' },
    }, 1);

    const checked = await svc.test(t.db, 'einvoice');
    assert.equal(checked.ok, true);
    assert.equal(loginCount, 1);

    const issued = await svc.execute(t.db, 'einvoice', 'issue', samplePayload);
    assert.equal(issued.ok, true);
    assert.equal(loginCount, 2); // 401 -> tự đăng nhập lại 1 lần
    assert.equal(seenCookie, 'access_token=tok-2');
    assert.ok(seenUrl.endsWith('/createInvoice/0101234567'));
    assert.equal(issued.mapped.cqt_code, 'MCT-VT-001');
    assert.equal(issued.mapped.lookup_code, 'TRA-VT-001');
    assert.equal(issued.mapped.xml, '<HDon>VT</HDon>');

    const cancelled = await svc.execute(t.db, 'einvoice', 'cancel', { invoice: { symbol: 'C26TAA', number: 7, issued_at: '2026-12-27T08:30', reason: 'Hủy' } });
    assert.equal(cancelled.ok, true);
    assert.equal(loginCount, 2); // dùng lại token trong cache
    assert.ok(seenCancel.includes('invoiceNo=C26TAA7'));
  } finally {
    await close(server);
  }
});

test('fin_invoices phát hành qua adapter Viettel không vướng trigger bất biến cột number', async () => {
  const { server, base } = await listen(async (req, res) => {
    await readBody(req);
    res.writeHead(200, { 'content-type': 'application/json' });
    if (req.url === '/auth/login') return res.end(JSON.stringify({ access_token: 'tok-live', expires_in: 600 }));
    if (req.url.includes('/createInvoice/')) {
      return res.end(JSON.stringify({
        errorCode: null,
        result: { invoiceNo: 'C26TAA0000999', codeOfTax: 'CQT-VT-LIVE', reservationCode: 'RES-VT-LIVE', xml: '<HDon>LIVE</HDon>' },
      }));
    }
    res.end('{}');
  });
  const previous = t.app.ctx.liveIntegrations;
  try {
    const svc = createService({ crypto: C }, { allowPrivate: true });
    svc.migrate(t.db);
    svc.save(t.db, 'einvoice', {
      enabled: true,
      config: { provider: 'viettel', base_url: base, template_code: '1/001', invoice_series: 'C26TAA', supplier_tax_code: '0101234567' },
      secrets: { username: '0101234567', password: 'pw' },
    }, 1);
    t.app.ctx.liveIntegrations = svc;

    const invId = t.db.run(`INSERT INTO fin_invoices(symbol, kind, state, seller_name, seller_tax_code, seller_address, buyer_name, total, branch_id)
      VALUES ('C26TAA','original','draft','Phòng khám Test','0101234567','Hà Nội','Nguyễn Văn A',100000,1)`).id;
    t.db.run('INSERT INTO fin_invoice_lines(invoice_id, stt, name, amount) VALUES (?,?,?,?)', invId, 1, 'Khám bệnh', 100000);
    const acc = await t.login('accountant');
    const issued = await acc.post(`/api/finance/invoices/${invId}/issue`, {});
    assert.equal(issued.status, 200, JSON.stringify(issued.data));

    let row;
    for (let i = 0; i < 50; i++) {
      row = t.db.get('SELECT provider, provider_status, cqt_code, lookup_code, xml, number FROM fin_invoices WHERE id = ?', invId);
      if (row.provider_status === 'accepted') break;
      await sleep(100);
    }
    assert.equal(row.provider, 'viettel');
    assert.equal(row.provider_status, 'accepted');
    assert.equal(row.cqt_code, 'CQT-VT-LIVE');
    assert.equal(row.lookup_code, 'RES-VT-LIVE');
    assert.equal(row.xml, '<HDon>LIVE</HDon>');
    assert.equal(typeof row.number, 'number');
  } finally {
    t.app.ctx.liveIntegrations = previous;
    await close(server);
  }
});
