// Adapter VNPT Invoice (SOAP 1.1: PublishService.asmx / BusinessService.asmx).
// Tài liệu tham chiếu chuẩn SOAP của VNPT Invoice (ImportAndPublishInv, ReplaceInvoiceAction, AdjustInvoiceAction, cancelInv).
// Chủ phòng khám cần nhập đúng địa chỉ máy chủ hợp đồng VNPT, mẫu/ký hiệu và 2 cặp tài khoản:
//   - Tài khoản phát hành (Account / ACpass)
//   - Tài khoản dịch vụ web (username / password)
// Lưu ý: trước khi chạy thật phải thử trên môi trường kiểm thử/sandbox do VNPT cấp cho từng đơn vị.
const {
  obj, clean, err, xmlEsc, cdata, xmlTagText,
  paymentLabel, normalizeLines, invoiceKey, refKey, fmtDateVN, groupByVat, joinUrl, readVND,
} = require('./common');

const SOAP_NS = 'http://tempuri.org/';
const DEFAULT_PATHS = {
  issue: '/PublishService.asmx',
  replace: '/BusinessService.asmx',
  adjust: '/BusinessService.asmx',
  cancel: '/BusinessService.asmx',
  test: '/PublishService.asmx',
};

const VNPT_ERRORS = {
  'ERR:1': 'Tài khoản đăng nhập sai hoặc không có quyền phát hành',
  'ERR:2': 'Không tồn tại hóa đơn theo khóa fkey',
  'ERR:3': 'Dữ liệu XML hóa đơn không hợp lệ',
  'ERR:5': 'Không phát hành được hóa đơn',
  'ERR:6': 'Dải hóa đơn đã hết số',
  'ERR:7': 'Tên đăng nhập hoặc mật khẩu dịch vụ không đúng',
  'ERR:10': 'Lô hóa đơn vượt quá số lượng tối đa cho phép',
  'ERR:13': 'Khóa hóa đơn (fkey) đã tồn tại',
  'ERR:20': 'Mẫu/ký hiệu hóa đơn không hợp lệ hoặc chưa phát hành',
  'ERR:30': 'Ngày lập hóa đơn nhỏ hơn hóa đơn đã phát hành gần nhất',
  'ERR:35': 'Đơn vị có nhiều mẫu/ký hiệu: cần khai báo template_code và invoice_series',
};

function vnptErrMessage(raw) {
  const code = clean(raw, 40).split(/[\s;-]/)[0];
  return VNPT_ERRORS[code] ? `${code}: ${VNPT_ERRORS[code]}` : `VNPT trả lỗi: ${clean(raw, 200)}`;
}

function resolveCreds(secrets) {
  const s = obj(secrets);
  const account = clean(s.account || s.client_id, 200);
  const acpass = clean(s.acpass || s.client_secret, 200);
  const username = clean(s.username, 200);
  const password = clean(s.password, 200);
  if (!account || !acpass || !username || !password) {
    throw err('AUTH_FAILED', 'VNPT Invoice cần đủ 4 thông tin: Account, ACpass, username và password');
  }
  return { account, acpass, username, password };
}

function buildProductsXml(lines) {
  return lines.map((l) => [
    '<Product>',
    `<ProdName>${xmlEsc(l.name)}</ProdName>`,
    `<ProdUnit>${xmlEsc(l.unit)}</ProdUnit>`,
    `<ProdQuantity>${l.qty}</ProdQuantity>`,
    `<ProdPrice>${l.unitPrice}</ProdPrice>`,
    `<Total>${l.netAmount}</Total>`,
    `<VATRate>${l.vatPct}</VATRate>`,
    `<VATAmount>${l.vatAmount}</VATAmount>`,
    `<Amount>${l.amount}</Amount>`,
    l.isDiscount ? '<Feature>3</Feature>' : '<Feature>1</Feature>',
    '</Product>',
  ].join('')).join('');
}

function summaryOf(inv, lines) {
  const total = Math.round(Number(inv.total ?? lines.reduce((a, l) => a + l.amount, 0)));
  const vatAmount = Math.round(Number(inv.vat_amount ?? lines.reduce((a, l) => a + l.vatAmount, 0)));
  const net = total - vatAmount;
  const groups = groupByVat(lines);
  const vatRate = groups.length === 1 ? groups[0].vatPct : -1;
  const words = clean(inv.total_words || readVND(total), 300);
  return { total, vatAmount, net, vatRate, words };
}

function buildInvoiceBodyXml(inv, rawLines, { rootTag = 'Invoice', extra = '' } = {}) {
  const buyer = obj(inv.buyer);
  const lines = normalizeLines(rawLines);
  const s = summaryOf(inv, lines);
  const arising = fmtDateVN(inv.issued_at);
  return [
    `<${rootTag}>`,
    `<CusCode>${xmlEsc(buyer.code || '')}</CusCode>`,
    `<CusName>${xmlEsc(buyer.org || buyer.name || '')}</CusName>`,
    `<Buyer>${xmlEsc(buyer.name || '')}</Buyer>`,
    `<CusAddress>${xmlEsc(buyer.address || '')}</CusAddress>`,
    `<CusTaxCode>${xmlEsc(buyer.tax_code || '')}</CusTaxCode>`,
    `<CusEmail>${xmlEsc(buyer.email || '')}</CusEmail>`,
    `<PaymentMethod>${xmlEsc(paymentLabel(inv.payment_method))}</PaymentMethod>`,
    arising ? `<ArisingDate>${xmlEsc(arising)}</ArisingDate>` : '',
    extra,
    `<Products>${buildProductsXml(lines)}</Products>`,
    `<Total>${s.net}</Total>`,
    `<VATRate>${s.vatRate}</VATRate>`,
    `<VATAmount>${s.vatAmount}</VATAmount>`,
    `<Amount>${s.total}</Amount>`,
    `<AmountInWords>${xmlEsc(s.words)}</AmountInWords>`,
    `</${rootTag}>`,
  ].join('');
}

function buildSoapEnvelope(action, innerXml) {
  return [
    '<?xml version="1.0" encoding="utf-8"?>',
    '<soap:Envelope xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:xsd="http://www.w3.org/2001/XMLSchema" xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/">',
    '<soap:Body>',
    `<${action} xmlns="${SOAP_NS}">${innerXml}</${action}>`,
    '</soap:Body>',
    '</soap:Envelope>',
  ].join('');
}

function buildActionRequest(action, config, creds, payload) {
  const inv = obj(payload.invoice || payload);
  const lines = payload.lines || [];
  const pattern = clean(config.template_code || inv.form_no || '', 40);
  const serial = clean(config.invoice_series || inv.symbol || '', 40);
  const fkey = clean(payload.fkey || invoiceKey(inv), 100);
  const targetFkey = clean(payload.ref_fkey || refKey(inv), 100);

  if (action === 'issue') {
    const xmlInvData = `<Invoices><Inv><key>${xmlEsc(fkey)}</key>${buildInvoiceBodyXml(inv, lines, { rootTag: 'Invoice' })}</Inv></Invoices>`;
    return {
      soapAction: 'ImportAndPublishInv',
      pathKey: 'issue',
      body: buildSoapEnvelope('ImportAndPublishInv', [
        `<Account>${xmlEsc(creds.account)}</Account>`,
        `<ACpass>${xmlEsc(creds.acpass)}</ACpass>`,
        `<xmlInvData>${cdata(xmlInvData)}</xmlInvData>`,
        `<username>${xmlEsc(creds.username)}</username>`,
        `<password>${xmlEsc(creds.password)}</password>`,
        `<pattern>${xmlEsc(pattern)}</pattern>`,
        `<serial>${xmlEsc(serial)}</serial>`,
        '<convert>0</convert>',
      ].join('')),
    };
  }
  if (action === 'replace') {
    const extra = `<Fkey>${xmlEsc(fkey)}</Fkey>${inv.reason ? `<Note>${xmlEsc(inv.reason)}</Note>` : ''}`;
    const xmlInvData = buildInvoiceBodyXml(inv, lines, { rootTag: 'ReplaceInv', extra });
    return {
      soapAction: 'ReplaceInvoiceAction',
      pathKey: 'replace',
      body: buildSoapEnvelope('ReplaceInvoiceAction', [
        `<Account>${xmlEsc(creds.account)}</Account>`,
        `<ACpass>${xmlEsc(creds.acpass)}</ACpass>`,
        `<xmlInvData>${cdata(xmlInvData)}</xmlInvData>`,
        `<username>${xmlEsc(creds.username)}</username>`,
        `<pass>${xmlEsc(creds.password)}</pass>`,
        `<fkey>${xmlEsc(targetFkey)}</fkey>`,
        '<AttachFile></AttachFile>',
        '<convert>0</convert>',
        `<pattern>${xmlEsc(pattern)}</pattern>`,
        `<serial>${xmlEsc(serial)}</serial>`,
      ].join('')),
    };
  }
  if (action === 'adjust') {
    const total = Number(inv.total ?? 0);
    const adjType = total > 0 ? '2' : total < 0 ? '3' : '4';
    const extra = `<Type>${adjType}</Type><Fkey>${xmlEsc(fkey)}</Fkey>${inv.reason ? `<Note>${xmlEsc(inv.reason)}</Note>` : ''}`;
    const xmlInvData = buildInvoiceBodyXml(inv, lines, { rootTag: 'AdjustInv', extra });
    return {
      soapAction: 'AdjustInvoiceAction',
      pathKey: 'adjust',
      body: buildSoapEnvelope('AdjustInvoiceAction', [
        `<Account>${xmlEsc(creds.account)}</Account>`,
        `<ACpass>${xmlEsc(creds.acpass)}</ACpass>`,
        `<xmlInvData>${cdata(xmlInvData)}</xmlInvData>`,
        `<username>${xmlEsc(creds.username)}</username>`,
        `<pass>${xmlEsc(creds.password)}</pass>`,
        `<fkey>${xmlEsc(targetFkey)}</fkey>`,
        '<AttachFile></AttachFile>',
        '<convert>0</convert>',
        `<pattern>${xmlEsc(pattern)}</pattern>`,
        `<serial>${xmlEsc(serial)}</serial>`,
      ].join('')),
    };
  }
  if (action === 'cancel') {
    const cancelKey = clean(payload.fkey || payload.ref_fkey || fkey, 100);
    return {
      soapAction: 'cancelInv',
      pathKey: 'cancel',
      body: buildSoapEnvelope('cancelInv', [
        `<Account>${xmlEsc(creds.account)}</Account>`,
        `<ACpass>${xmlEsc(creds.acpass)}</ACpass>`,
        `<fkey>${xmlEsc(cancelKey)}</fkey>`,
        `<userName>${xmlEsc(creds.username)}</userName>`,
        `<userPass>${xmlEsc(creds.password)}</userPass>`,
      ].join('')),
    };
  }
  throw err('BAD_ACTION', `VNPT Invoice chưa hỗ trợ tác vụ "${action}"`);
}

function parseVnptResult(soapAction, rawXml) {
  const resultTag = `${soapAction}Result`;
  const val = xmlTagText(rawXml, resultTag);
  const fault = val ? null : xmlTagText(rawXml, 'faultstring');
  if (fault) throw err('HTTP_ERROR', vnptErrMessage(fault));
  if (!val) throw err('HTTP_ERROR', `Phản hồi VNPT không có thẻ ${resultTag}`);
  if (/^ERR:/i.test(val)) {
    throw err(/^ERR:1$|^ERR:7$/i.test(val.trim()) ? 'AUTH_FAILED' : 'HTTP_ERROR', vnptErrMessage(val));
  }
  if (/^OK:/i.test(val)) {
    const rest = val.slice(3).trim();
    // Dạng phổ biến: OK:<pattern>;<serial>-<key>_<number> hoặc OK:<pattern>;<serial>-<number>
    const m = /^([^;]+);([^-]+)-(.+)$/.exec(rest);
    const tail = m ? m[3] : rest;
    const numMatch = /_(\d+)$/.exec(tail) || /^(\d+)$/.exec(tail);
    const number = numMatch ? numMatch[1] : null;
    return {
      ok: true,
      rawResult: val,
      pattern: m ? m[1] : null,
      serial: m ? m[2] : null,
      number,
      lookup_code: tail || null,
      cqt_code: null,
      xml: rawXml,
    };
  }
  return { ok: true, rawResult: val, lookup_code: val, cqt_code: null, xml: rawXml };
}

async function callSoap({ config, url, soapAction, body, http }) {
  const safeUrl = await http.assertPublicUrl(url, http.allowPrivate);
  let res;
  try {
    res = await fetch(safeUrl, {
      method: 'POST',
      headers: {
        'content-type': 'text/xml; charset=utf-8',
        soapaction: `"${SOAP_NS}${soapAction}"`,
        accept: 'text/xml, application/xml, */*',
      },
      body,
      redirect: 'manual',
      signal: AbortSignal.timeout(config.timeout_ms || 8000),
    });
  } catch (e) {
    if (e?.name === 'TimeoutError' || e?.name === 'AbortError') throw err('TIMEOUT', 'Hết thời gian chờ cổng VNPT Invoice');
    throw err('HTTP_ERROR', 'Không gọi được cổng VNPT Invoice: ' + e.message);
  }
  if (res.status >= 300 && res.status < 400) throw err('HTTP_ERROR', 'Cổng VNPT chuyển hướng; hãy nhập URL đích cuối cùng', { status: res.status });
  const text = (await res.text()).slice(0, 1024 * 1024);
  if (!res.ok) throw err(res.status === 401 || res.status === 403 ? 'AUTH_FAILED' : 'HTTP_ERROR', `VNPT Invoice trả HTTP ${res.status}`, { status: res.status });
  return { status: res.status, text };
}

async function execute({ config, secrets, action, payload, http }) {
  if (action === 'test') {
    const r = await test({ config, secrets, http });
    if (!r.ok) throw err(r.status === 'auth_error' ? 'AUTH_FAILED' : 'HTTP_ERROR', r.message);
    return { ok: true, status: r.http || 200, data: r, mapped: {} };
  }
  const creds = resolveCreds(secrets);
  const paths = { ...DEFAULT_PATHS, ...obj(config.action_paths) };
  const req = buildActionRequest(action, config, creds, obj(payload));
  const url = joinUrl(config.base_url, paths[req.pathKey] || DEFAULT_PATHS[req.pathKey]);
  const res = await callSoap({ config, url, soapAction: req.soapAction, body: req.body, http });
  const parsed = parseVnptResult(req.soapAction, res.text);
  return {
    ok: true,
    status: res.status,
    data: parsed,
    raw: res.text.slice(0, 2000),
    mapped: {
      cqt_code: parsed.cqt_code,
      lookup_code: parsed.lookup_code,
      number: parsed.number,
      xml: parsed.xml,
    },
  };
}

// Kiểm tra khả năng kết nối tới endpoint SOAP (WSDL) mà KHÔNG phát hành hóa đơn thật.
async function test({ config, secrets, http }) {
  try {
    resolveCreds(secrets);
    const paths = { ...DEFAULT_PATHS, ...obj(config.action_paths) };
    const p = clean(config.health_path && config.health_path !== '/' ? config.health_path : `${paths.issue}?WSDL`, 500);
    const url = await http.assertPublicUrl(joinUrl(config.base_url, p), http.allowPrivate);
    const res = await fetch(url, { method: 'GET', redirect: 'manual', signal: AbortSignal.timeout(config.timeout_ms || 8000) });
    await res.body?.cancel?.();
    if (res.ok) return { status: 'connected', ok: true, http: res.status, message: 'Kết nối endpoint VNPT Invoice thành công (đã kiểm cấu hình tài khoản; chưa phát hành hóa đơn thật)' };
    if (res.status === 401 || res.status === 403) return { status: 'auth_error', ok: false, http: res.status, message: 'VNPT Invoice từ chối truy cập (401/403)' };
    return { status: 'error', ok: false, http: res.status, message: `VNPT Invoice trả HTTP ${res.status}` };
  } catch (e) {
    return { status: e.code === 'AUTH_FAILED' ? 'auth_error' : 'error', ok: false, http: null, message: e.message || 'Không kết nối được VNPT Invoice' };
  }
}

const preset = {
  label: 'VNPT Invoice (SOAP)',
  hint: 'Dùng SOAP 1.1 (PublishService.asmx / BusinessService.asmx). Cần 4 bí mật: Account, ACpass, username, password cùng mẫu số và ký hiệu hóa đơn.',
  defaults: {
    base_url: '',
    health_path: '/PublishService.asmx?WSDL',
    health_method: 'GET',
    auth_type: 'basic',
    payload_format: 'xml',
    action_paths: { ...DEFAULT_PATHS },
  },
};

module.exports = { DEFAULT_PATHS, preset, execute, test, buildActionRequest, parseVnptResult, vnptErrMessage };
