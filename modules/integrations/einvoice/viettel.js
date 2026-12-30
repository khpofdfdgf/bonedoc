// Adapter Viettel SInvoice (REST v2: /auth/login + InvoiceAPI/InvoiceWS/...).
// Tài liệu tham chiếu chuẩn REST của Viettel SInvoice:
//   - Đăng nhập: POST /auth/login { username, password } -> access_token (truyền qua Cookie: access_token=...)
//   - Phát hành / thay thế / điều chỉnh: POST .../createInvoice/{supplierTaxCode}
//   - Hủy: POST .../cancelTransactionInvoice (application/x-www-form-urlencoded)
// Lưu ý: Viettel thường yêu cầu khai báo IP whitelist cho máy chủ gọi API.
const {
  obj, clean, err, paymentLabel, normalizeLines, invoiceKey, stableUuid,
  toMillis, fmtCompactDateTime, groupByVat, joinUrl, readVND,
} = require('./common');

const DEFAULT_PATHS = {
  auth: '/auth/login',
  issue: '/services/einvoiceapplication/api/InvoiceAPI/InvoiceWS/createInvoice/{supplierTaxCode}',
  replace: '/services/einvoiceapplication/api/InvoiceAPI/InvoiceWS/createInvoice/{supplierTaxCode}',
  adjust: '/services/einvoiceapplication/api/InvoiceAPI/InvoiceWS/createInvoice/{supplierTaxCode}',
  cancel: '/services/einvoiceapplication/api/InvoiceAPI/InvoiceWS/cancelTransactionInvoice',
  test: '/auth/login',
};

const TAX_RE = /^[0-9A-Za-z-]{5,25}$/;

function resolveTaxCode(config, inv) {
  const code = clean(config.supplier_tax_code || obj(inv.seller).tax_code || '', 30);
  if (!TAX_RE.test(code)) throw err('INVALID_CONFIG', 'Mã số thuế người bán (supplier_tax_code) không hợp lệ');
  return code;
}

function buildPath(template, supplierTaxCode) {
  return String(template || '').replaceAll('{supplierTaxCode}', encodeURIComponent(supplierTaxCode));
}

async function login({ config, secrets, http }) {
  const s = obj(secrets);
  if (s.token && (!s.username || !s.password)) return clean(s.token, 4000);
  const username = clean(s.username, 200);
  const password = clean(s.password, 200);
  if (!username || !password) throw err('AUTH_FAILED', 'Viettel SInvoice cần username và password (hoặc Bearer token)');

  const cacheKey = `viettel:${config.base_url}:${username}:${password}`;
  const hit = http.tokenCache?.get(cacheKey);
  if (hit && hit.exp > Date.now() + 5000) return hit.token;

  const paths = { ...DEFAULT_PATHS, ...obj(config.action_paths) };
  const url = await http.assertPublicUrl(joinUrl(config.base_url, paths.auth || DEFAULT_PATHS.auth), http.allowPrivate);
  let res;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ username, password }),
      redirect: 'manual',
      signal: AbortSignal.timeout(config.timeout_ms || 8000),
    });
  } catch (e) {
    if (e?.name === 'TimeoutError' || e?.name === 'AbortError') throw err('TIMEOUT', 'Hết thời gian chờ đăng nhập Viettel SInvoice');
    throw err('HTTP_ERROR', 'Không gọi được API đăng nhập Viettel SInvoice: ' + e.message);
  }
  const data = await res.json().catch(() => null);
  const token = data?.access_token || data?.accessToken;
  if (!res.ok || !token) throw err('AUTH_FAILED', data?.message || `Đăng nhập Viettel SInvoice thất bại (HTTP ${res.status})`, { status: res.status });
  const ttlSec = Math.max(60, Number(data.expires_in) || 1200);
  http.tokenCache?.set(cacheKey, { token, exp: Date.now() + ttlSec * 1000 });
  return token;
}

function dropCachedToken({ config, secrets, http }) {
  const s = obj(secrets);
  if (!http.tokenCache) return;
  const cacheKey = `viettel:${config.base_url}:${clean(s.username, 200)}:${clean(s.password, 200)}`;
  http.tokenCache.delete(cacheKey);
}

function buildInvoicePayload(action, config, payload) {
  const inv = obj(payload.invoice || payload);
  const seller = obj(inv.seller);
  const buyer = obj(inv.buyer);
  const lines = normalizeLines(payload.lines);
  const totalWithTax = Math.round(Number(inv.total ?? lines.reduce((a, l) => a + l.amount, 0)));
  const totalTax = Math.round(Number(inv.vat_amount ?? lines.reduce((a, l) => a + l.vatAmount, 0)));
  const totalWithoutTax = totalWithTax - totalTax;
  const taxCode = resolveTaxCode(config, inv);
  const templateCode = clean(config.template_code || inv.form_no || '1/001', 40);
  const invoiceSeries = clean(config.invoice_series || inv.symbol || '', 40);
  const adjType = action === 'replace' ? '3' : action === 'adjust' ? '5' : '1';
  const refNo = inv.ref_symbol && inv.ref_number != null ? `${inv.ref_symbol}${inv.ref_number}` : (inv.ref_number != null ? String(inv.ref_number) : '');

  const generalInvoiceInfo = {
    invoiceType: templateCode.includes('/') ? templateCode.split('/')[0] : '1',
    templateCode,
    invoiceSeries,
    invoiceIssuedDate: toMillis(inv.issued_at),
    currencyCode: 'VND',
    adjustmentType: adjType,
    paymentStatus: true,
    paymentType: paymentLabel(inv.payment_method),
    paymentTypeName: paymentLabel(inv.payment_method),
    cusGetInvoiceRight: true,
    transactionUuid: stableUuid(invoiceKey(inv)),
    validation: 1,
  };
  if (action === 'replace' || action === 'adjust') {
    if (refNo) generalInvoiceInfo.originalInvoiceId = refNo;
    if (inv.ref_date) generalInvoiceInfo.originalInvoiceIssueDate = toMillis(inv.ref_date);
    if (inv.reason) generalInvoiceInfo.adjustedNote = clean(inv.reason, 500);
    if (action === 'adjust') generalInvoiceInfo.adjustmentInvoiceType = totalWithTax >= 0 ? '1' : '2';
  }

  return {
    taxCode,
    body: {
      generalInvoiceInfo,
      buyerInfo: {
        buyerName: clean(buyer.name || '', 200),
        buyerLegalName: clean(buyer.org || '', 250),
        buyerTaxCode: clean(buyer.tax_code || '', 30),
        buyerAddressLine: clean(buyer.address || '', 400),
        buyerEmail: clean(buyer.email || '', 120),
      },
      sellerInfo: {
        sellerLegalName: clean(seller.name || '', 250),
        sellerTaxCode: taxCode,
        sellerAddressLine: clean(seller.address || '', 400),
      },
      payments: [{ paymentMethodName: paymentLabel(inv.payment_method) }],
      itemInfo: lines.map((l) => ({
        lineNumber: l.stt,
        selection: l.isDiscount ? 3 : 1,
        itemName: l.name,
        unitName: l.unit,
        unitPrice: l.unitPrice,
        quantity: l.qty,
        itemTotalAmountWithoutTax: l.netAmount,
        taxPercentage: l.vatPct,
        taxAmount: l.vatAmount,
      })),
      summarizeInfo: {
        sumOfTotalLineAmountWithoutTax: totalWithoutTax,
        totalAmountWithoutTax: totalWithoutTax,
        totalTaxAmount: totalTax,
        totalAmountWithTax: totalWithTax,
        totalAmountWithTaxInWords: clean(inv.total_words || readVND(totalWithTax), 300),
        taxPercentage: groupByVat(lines).length === 1 ? groupByVat(lines)[0].vatPct : -1,
      },
      taxBreakdowns: groupByVat(lines).map((g) => ({
        taxPercentage: g.vatPct,
        taxableAmount: g.net,
        taxAmount: g.vat,
      })),
    },
  };
}

function buildCancelForm(config, payload) {
  const inv = obj(payload.invoice || payload);
  const taxCode = resolveTaxCode(config, inv);
  const invoiceNo = clean(payload.invoice_no || (inv.symbol && inv.number != null ? `${inv.symbol}${inv.number}` : ''), 60);
  const form = new URLSearchParams({
    supplierTaxCode: taxCode,
    invoiceNo,
    strIssueDate: fmtCompactDateTime(inv.issued_at),
    additionalReferenceDesc: clean(inv.minutes || inv.reason || 'Hủy hóa đơn theo thỏa thuận', 255),
    additionalReferenceDate: fmtCompactDateTime(payload.ref_date || inv.cancelled_at || Date.now()),
    reasonDelete: clean(inv.reason || 'Hủy hóa đơn', 255),
  });
  return form;
}

async function callWithAuth({ config, secrets, http, url, method = 'POST', headers = {}, body }) {
  const safeUrl = await http.assertPublicUrl(url, http.allowPrivate);
  for (let attempt = 0; attempt < 2; attempt++) {
    const token = await login({ config, secrets, http });
    let res;
    try {
      res = await fetch(safeUrl, {
        method,
        headers: { accept: 'application/json', Cookie: `access_token=${token}`, ...headers },
        body,
        redirect: 'manual',
        signal: AbortSignal.timeout(config.timeout_ms || 8000),
      });
    } catch (e) {
      if (e?.name === 'TimeoutError' || e?.name === 'AbortError') throw err('TIMEOUT', 'Hết thời gian chờ cổng Viettel SInvoice');
      throw err('HTTP_ERROR', 'Không gọi được cổng Viettel SInvoice: ' + e.message);
    }
    if (res.status === 401 && attempt === 0) {
      await res.body?.cancel?.();
      dropCachedToken({ config, secrets, http });
      continue;
    }
    if (res.status >= 300 && res.status < 400) throw err('HTTP_ERROR', 'Cổng Viettel chuyển hướng; hãy nhập URL đích cuối cùng', { status: res.status });
    const text = (await res.text()).slice(0, 1024 * 1024);
    const data = (() => { try { return JSON.parse(text); } catch { return null; } })();
    if (!res.ok) {
      throw err(res.status === 401 || res.status === 403 ? 'AUTH_FAILED' : 'HTTP_ERROR',
        data?.description || data?.message || `Viettel SInvoice trả HTTP ${res.status}`, { status: res.status });
    }
    if (data && data.errorCode) {
      throw err('HTTP_ERROR', `Viettel SInvoice lỗi ${data.errorCode}: ${clean(data.description || data.message || '', 250)}`, { codeDetail: data.errorCode });
    }
    return { status: res.status, data, text };
  }
  throw err('AUTH_FAILED', 'Đăng nhập lại Viettel SInvoice không thành công');
}

async function execute({ config, secrets, action, payload, http }) {
  if (action === 'test') {
    const r = await test({ config, secrets, http });
    if (!r.ok) throw err(r.status === 'auth_error' ? 'AUTH_FAILED' : 'HTTP_ERROR', r.message);
    return { ok: true, status: r.http || 200, data: r, mapped: {} };
  }
  const paths = { ...DEFAULT_PATHS, ...obj(config.action_paths) };
  if (action === 'cancel') {
    const url = joinUrl(config.base_url, paths.cancel || DEFAULT_PATHS.cancel);
    const form = buildCancelForm(config, obj(payload));
    const res = await callWithAuth({
      config, secrets, http, url,
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: form.toString(),
    });
    return { ok: true, status: res.status, data: res.data, mapped: {} };
  }
  if (!['issue', 'replace', 'adjust'].includes(action)) {
    throw err('BAD_ACTION', `Viettel SInvoice chưa hỗ trợ tác vụ "${action}"`);
  }
  const built = buildInvoicePayload(action, config, obj(payload));
  const url = joinUrl(config.base_url, buildPath(paths[action] || DEFAULT_PATHS[action], built.taxCode));
  const res = await callWithAuth({
    config, secrets, http, url,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(built.body),
  });
  const result = obj(res.data?.result || res.data);
  const xml = result.xml || (result.fileToBytes ? Buffer.from(result.fileToBytes, 'base64').toString('utf8') : null);
  return {
    ok: true,
    status: res.status,
    data: res.data,
    mapped: {
      cqt_code: result.codeOfTax || result.taxCode || null,
      lookup_code: result.reservationCode || result.transactionID || result.invoiceNo || null,
      number: result.invoiceNo || null,
      xml: xml || null,
    },
  };
}

// Kiểm tra đăng nhập /auth/login để xác nhận tài khoản và kết nối mà KHÔNG phát hành hóa đơn.
async function test({ config, secrets, http }) {
  try {
    dropCachedToken({ config, secrets, http });
    await login({ config, secrets, http });
    return { status: 'connected', ok: true, http: 200, message: 'Đăng nhập Viettel SInvoice thành công' };
  } catch (e) {
    return { status: e.code === 'AUTH_FAILED' ? 'auth_error' : 'error', ok: false, http: e.status || null, message: e.message || 'Không kết nối được Viettel SInvoice' };
  }
}

const preset = {
  label: 'Viettel SInvoice (REST v2)',
  hint: 'Dùng API REST v2 (https://api-vinvoice.viettel.vn hoặc demo-sinvoice.viettel.vn:8443). Nhập username/password (hoặc Bearer token), mẫu số, ký hiệu và mã số thuế người bán.',
  defaults: {
    base_url: 'https://api-vinvoice.viettel.vn',
    health_path: '/auth/login',
    health_method: 'POST',
    auth_type: 'bearer',
    payload_format: 'json',
    action_paths: { ...DEFAULT_PATHS },
  },
};

module.exports = { DEFAULT_PATHS, preset, execute, test, buildInvoicePayload, buildCancelForm };
