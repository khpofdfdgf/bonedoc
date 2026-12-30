// Kết nối thật do CHỦ PHÒNG KHÁM tự cấu hình trong trang Tích hợp.
// Không dùng biến môi trường, không cần khởi động lại. Mỗi phòng khám lưu cấu hình trong DB riêng.
// Đây là khung HTTP chung: cần tài liệu API và tài khoản của đơn vị tiếp nhận để chạy thật.
const dns = require('node:dns').promises;
const net = require('node:net');
const einvoiceAdapters = require('./einvoice');

const KINDS = {
  einvoice: {
    label: 'Hóa đơn điện tử',
    description: 'Gửi hóa đơn qua nhà cung cấp hoặc cổng đã đăng ký.',
    providers: { misa: 'MISA meInvoice', vnpt: 'VNPT Invoice (SOAP)', viettel: 'Viettel SInvoice (REST v2)', custom: 'API tùy chỉnh (JSON/XML)' },
    actions: { issue: '/invoice', test: '/test' },
    help: 'Chủ phòng khám nhập mã số thuế, mẫu/ký hiệu và thông tin API. Với VNPT/Viettel đã có sẵn adapter: chọn nhà cung cấp và bấm "Điền cấu hình mẫu". Không dùng tài khoản chung của Bonedoc.',
  },
  national_rx: {
    label: 'Đơn thuốc quốc gia',
    description: 'Gửi đơn thuốc đã kê lên hệ thống tiếp nhận.',
    providers: { national: 'Hệ thống đơn thuốc quốc gia', authorized: 'Nhà cung cấp được ủy quyền', custom: 'API tùy chỉnh (JSON/XML)' },
    actions: { submit: '/prescription', test: '/test' },
    help: 'Cần mã cơ sở, tài khoản và đặc tả của đơn vị tiếp nhận.',
  },
  bhyt: {
    label: 'Cổng BHYT',
    description: 'Kiểm tra thẻ và gửi hồ sơ giám định BHXH.',
    providers: { bhxh: 'Cổng giám định BHXH', authorized: 'Nhà cung cấp được ủy quyền', custom: 'API tùy chỉnh (JSON/XML)' },
    actions: { submit: '/claims', check_card: '/cards/check', test: '/test' },
    help: 'Chỉ bật khi phòng khám đã có hợp đồng khám chữa bệnh BHYT.',
  },
  health_data: {
    label: 'Dữ liệu y tế',
    description: 'Gửi dữ liệu quản lý hoạt động khám chữa bệnh theo địa phương.',
    providers: { local: 'Cổng dữ liệu y tế địa phương', custom: 'API tùy chỉnh (JSON/XML)' },
    actions: { submit: '/records', test: '/test' },
    help: 'Bản này chỉ gửi dữ liệu kiểm tra không định danh. Cần đặc tả địa phương trước khi gửi dữ liệu thật.',
  },
};
const SECRET_FIELDS = [
  ['username', 'Tên đăng nhập', 'text'], ['password', 'Mật khẩu', 'password'],
  ['account', 'Tài khoản phát hành (VNPT Account)', 'text', 'einvoice'],
  ['acpass', 'Mật khẩu phát hành (VNPT ACpass)', 'password', 'einvoice'],
  ['token', 'Bearer token', 'password'], ['api_key', 'API key', 'password'],
  ['client_id', 'Client ID', 'text'], ['client_secret', 'Client secret', 'password'],
  ['certificate', 'Chứng thư số (PEM)', 'textarea'], ['private_key', 'Khóa riêng (PEM)', 'textarea'],
];
const SECRET_KEYS = SECRET_FIELDS.map(x => x[0]);
const CONFIG_KEYS = ['provider', 'base_url', 'health_path', 'health_method', 'auth_type', 'api_key_header', 'token_url',
  'template_code', 'invoice_series', 'supplier_tax_code', 'auto_issue',
  'action_paths', 'payload_format', 'body_template', 'headers_json', 'response_map', 'timeout_ms'];
const AUTH = ['none', 'bearer', 'basic', 'api_key', 'oauth_client'];
const now = () => new Date().toISOString().slice(0, 16).replace('T', ' ');
const json = (v, d) => { if (v && typeof v === 'object') return v; try { return JSON.parse(v); } catch { return d; } };
const clean = (v, n = 2000) => String(v ?? '').trim().slice(0, n);
const obj = (v) => v && typeof v === 'object' && !Array.isArray(v) ? v : {};
const err = (code, message, extra = {}) => Object.assign(new Error(message), { code, ...extra });

function migrate(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS adm_integration_connections(
    kind TEXT PRIMARY KEY,
    enabled INTEGER NOT NULL DEFAULT 0,
    config_json TEXT NOT NULL DEFAULT '{}',
    secret_blob TEXT,
    status TEXT NOT NULL DEFAULT 'unconfigured',
    last_test_at TEXT,
    last_error TEXT,
    updated_by INTEGER,
    updated_at TEXT DEFAULT CURRENT_TIMESTAMP
  );`);
}

function defaultConfig(kind) {
  return {
    provider: Object.keys(KINDS[kind].providers)[0],
    base_url: '', health_path: '/', health_method: 'GET', auth_type: 'none', api_key_header: 'X-API-Key',
    token_url: '', template_code: '', invoice_series: '', supplier_tax_code: '', auto_issue: false,
    action_paths: { ...KINDS[kind].actions }, payload_format: 'json', body_template: '',
    headers_json: '', response_map: {}, timeout_ms: 8000,
  };
}

function sanitizeConfig(kind, input) {
  const raw = obj(input), base = defaultConfig(kind), out = {};
  const provider = KINDS[kind].providers[raw.provider] ? raw.provider : Object.keys(KINDS[kind].providers)[0];
  const adapter = kind === 'einvoice' ? einvoiceAdapters.getAdapter(provider) : null;
  const defaultPaths = adapter?.DEFAULT_PATHS ? { ...adapter.DEFAULT_PATHS } : { ...base.action_paths };
  for (const k of CONFIG_KEYS) {
    if (k === 'action_paths' || k === 'response_map') {
      const val = typeof raw[k] === 'string' ? json(raw[k], k === 'action_paths' ? defaultPaths : {}) : raw[k];
      out[k] = k === 'action_paths' ? { ...defaultPaths, ...obj(val) } : obj(val);
      for (const [a, p] of Object.entries(out[k])) out[k][a] = clean(p, 500);
    } else if (k === 'timeout_ms') out[k] = Math.min(15000, Math.max(1000, Number(raw[k]) || 8000));
    else if (k === 'health_method') out[k] = clean(raw[k] || 'GET', 4).toUpperCase() === 'POST' ? 'POST' : 'GET';
    else if (k === 'payload_format') out[k] = ['json', 'xml', 'form'].includes(raw[k]) ? raw[k] : 'json';
    else if (k === 'auth_type') out[k] = AUTH.includes(raw[k]) ? raw[k] : 'none';
    else if (k === 'provider') out[k] = provider;
    else if (k === 'auto_issue') out[k] = raw[k] === true || raw[k] === 1 || raw[k] === '1' || raw[k] === 'true';
    else if (k === 'headers_json') out[k] = typeof raw[k] === 'object' ? JSON.stringify(raw[k]).slice(0, 5000) : clean(raw[k] ?? base[k], 5000);
    else out[k] = clean(raw[k] ?? base[k], k === 'body_template' ? 20000 : 1000);
  }
  return out;
}

function xmlValue(v) {
  if (v == null) return '';
  if (typeof v === 'object') return Object.entries(v).map(([k, x]) => `<${k}>${xmlValue(x)}</${k}>`).join('');
  return String(v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c]));
}
function formValue(v) {
  const p = new URLSearchParams();
  for (const [k, x] of Object.entries(obj(v))) p.set(k, typeof x === 'object' ? JSON.stringify(x) : String(x ?? ''));
  return p.toString();
}
function pick(obj, path) {
  let v = obj;
  for (const part of String(path || '').split('.').filter(Boolean)) {
    if (v == null) return null;
    v = v[part];
  }
  return v ?? null;
}
function privateIp(ip) {
  if (net.isIPv4(ip)) {
    const p = ip.split('.').map(Number);
    return p[0] === 0 || p[0] === 10 || p[0] === 127 || (p[0] === 169 && p[1] === 254)
      || (p[0] === 172 && p[1] >= 16 && p[1] <= 31) || (p[0] === 192 && p[1] === 168)
      || (p[0] === 100 && p[1] >= 64 && p[1] <= 127) || (p[0] === 198 && (p[1] === 18 || p[1] === 19))
      || p[0] >= 224;
  }
  if (net.isIPv6(ip)) {
    const s = ip.toLowerCase();
    if (s === '::' || s === '::1' || s.startsWith('fe80:') || s.startsWith('fc') || s.startsWith('fd') || s.startsWith('ff')) return true;
    const m = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(s);
    return m ? privateIp(m[1]) : false;
  }
  return true;
}
async function assertPublicUrl(value, allowPrivate = false) {
  let u;
  try { u = new URL(String(value)); } catch { throw err('INVALID_URL', 'Địa chỉ API không hợp lệ'); }
  if (u.username || u.password) throw err('INVALID_URL', 'Không để tên đăng nhập hoặc mật khẩu trong URL');
  if (allowPrivate) return u;
  if (u.protocol !== 'https:') throw err('INVALID_URL', 'Kết nối thật phải dùng HTTPS');
  const host = u.hostname.replace(/^\[|\]$/g, '');
  const ips = net.isIP(host) ? [host] : await dns.lookup(host, { all: true, verbatim: true }).then(x => x.map(y => y.address)).catch(() => { throw err('INVALID_URL', 'Không phân giải được tên miền API'); });
  if (!ips.length || ips.some(privateIp)) throw err('INVALID_URL', 'Địa chỉ API phải là địa chỉ công cộng');
  return u;
}

function createService(ctx, opts = {}) {
  const tokenCache = new Map();
  const allowPrivate = opts.allowPrivate === true;

  function secretsOf(row) {
    if (!row?.secret_blob) return {};
    try { return json(ctx.crypto.decField(row.secret_blob), {}); } catch { return {}; }
  }
  function view(row, kind) {
    const def = KINDS[kind], config = sanitizeConfig(kind, json(row?.config_json, {}));
    const configured = !!config.base_url;
    return {
      kind, label: def.label, description: def.description, help: def.help,
      enabled: !!row?.enabled, configured, has_secret: !!row?.secret_blob,
      status: !row ? 'unconfigured' : !row.enabled ? 'disabled' : (row.status || 'draft'),
      last_test_at: row?.last_test_at || null, last_error: row?.last_error || null,
      config,
      provider_presets: kind === 'einvoice' ? einvoiceAdapters.presets() : undefined,
      fields: [
        { key: 'provider', label: 'Nhà cung cấp / cổng', type: 'select', options: Object.entries(def.providers).map(([value, label]) => ({ value, label })) },
        { key: 'base_url', label: 'Địa chỉ API (HTTPS)', type: 'url', placeholder: 'https://api.example.vn' },
        ...(kind === 'einvoice' ? [
          { key: 'template_code', label: 'Mẫu số hóa đơn (VD: 1/001 hoặc 01GTKT0/001)', type: 'text', placeholder: '1/001' },
          { key: 'invoice_series', label: 'Ký hiệu hóa đơn (VD: C26TAA)', type: 'text', placeholder: 'C26TAA' },
          { key: 'supplier_tax_code', label: 'Mã số thuế người bán (tùy chọn)', type: 'text', placeholder: 'Để trống sẽ lấy MST trên hóa đơn' },
          { key: 'auto_issue', label: 'Tự động phát hành khi phiếu thu đủ tiền (tiền mặt/CK/QR/online)', type: 'checkbox' },
        ] : []),
        { key: 'health_path', label: 'Đường dẫn kiểm tra', type: 'text', placeholder: '/' },
        { key: 'health_method', label: 'Cách kiểm tra', type: 'select', options: [{ value: 'GET', label: 'GET' }, { value: 'POST', label: 'POST' }] },
        { key: 'auth_type', label: 'Xác thực', type: 'select', options: AUTH.map(x => ({ value: x, label: x })) },
        { key: 'api_key_header', label: 'Tên header API key', type: 'text', placeholder: 'X-API-Key' },
        { key: 'token_url', label: 'URL lấy token OAuth', type: 'url', placeholder: 'https://api.example.vn/oauth/token' },
        { key: 'payload_format', label: 'Định dạng dữ liệu', type: 'select', options: [{ value: 'json', label: 'JSON' }, { value: 'xml', label: 'XML' }, { value: 'form', label: 'Form' }] },
        { key: 'action_paths', label: 'Đường dẫn tác vụ (JSON)', type: 'json' },
        { key: 'response_map', label: 'Ánh xạ kết quả (JSON)', type: 'json' },
        { key: 'headers_json', label: 'Header thêm (JSON, không bí mật)', type: 'json' },
        { key: 'body_template', label: 'Mẫu thân request (tùy chọn)', type: 'textarea' },
        { key: 'timeout_ms', label: 'Thời gian chờ (ms)', type: 'number' },
      ],
      secret_fields: SECRET_FIELDS.filter(x => !x[3] || x[3] === kind).map(([key, label, type]) => ({ key, label, type })),
    };
  }
  function list(db) {
    const rows = new Map(db.all('SELECT * FROM adm_integration_connections').map(r => [r.kind, r]));
    return Object.keys(KINDS).map(k => view(rows.get(k), k));
  }
  function get(db, kind) {
    if (!KINDS[kind]) throw err('BAD_KIND', 'Loại kết nối không hợp lệ');
    return view(db.get('SELECT * FROM adm_integration_connections WHERE kind = ?', kind), kind);
  }
  function save(db, kind, body, userId) {
    if (!KINDS[kind]) throw err('BAD_KIND', 'Loại kết nối không hợp lệ');
    const old = db.get('SELECT * FROM adm_integration_connections WHERE kind = ?', kind);
    const config = sanitizeConfig(kind, body?.config);
    const oldSecrets = secretsOf(old);
    const incoming = obj(body?.secrets);
    const nextSecrets = { ...oldSecrets };
    for (const k of SECRET_KEYS) {
      if (incoming[k] !== undefined && clean(incoming[k], 20000) !== '') nextSecrets[k] = clean(incoming[k], 20000);
    }
    if (body?.clear_secret) for (const k of SECRET_KEYS) delete nextSecrets[k];
    const secretText = Object.keys(nextSecrets).length ? ctx.crypto.encField(JSON.stringify(nextSecrets)) : null;
    const enabled = body?.enabled ? 1 : 0;
    const status = !enabled ? 'disabled' : (old?.status === 'connected' ? 'connected' : 'draft');
    db.run(`INSERT INTO adm_integration_connections(kind, enabled, config_json, secret_blob, status, updated_by, updated_at)
      VALUES (?,?,?,?,?,?,CURRENT_TIMESTAMP)
      ON CONFLICT(kind) DO UPDATE SET enabled = excluded.enabled, config_json = excluded.config_json,
        secret_blob = excluded.secret_blob, status = excluded.status, updated_by = excluded.updated_by, updated_at = CURRENT_TIMESTAMP`,
      kind, enabled, JSON.stringify(config), secretText, status, userId);
    return get(db, kind);
  }
  function removeSecret(db, kind, userId) {
    if (!KINDS[kind]) throw err('BAD_KIND', 'Loại kết nối không hợp lệ');
    db.run(`UPDATE adm_integration_connections SET secret_blob = NULL, enabled = 0, status = 'disabled', updated_by = ?, updated_at = CURRENT_TIMESTAMP WHERE kind = ?`, userId, kind);
    tokenCache.clear();
    return get(db, kind);
  }
  function extraHeaders(config) {
    const raw = json(config.headers_json, {});
    const out = {};
    for (const [k, v] of Object.entries(obj(raw))) {
      if (!/^[A-Za-z0-9-]{1,60}$/.test(k) || ['host', 'content-length', 'connection'].includes(k.toLowerCase())) continue;
      out[k] = clean(v, 1000);
    }
    return out;
  }
  async function tokenFor(config, secrets) {
    if (config.auth_type !== 'oauth_client') return null;
    const cacheKey = JSON.stringify([config.token_url, secrets.client_id, secrets.client_secret]);
    const hit = tokenCache.get(cacheKey);
    if (hit && hit.exp > Date.now() + 5000) return hit.token;
    const url = await assertPublicUrl(config.token_url || new URL('/oauth/token', config.base_url).href, allowPrivate);
    const body = new URLSearchParams({ grant_type: 'client_credentials', client_id: secrets.client_id || '', client_secret: secrets.client_secret || '' });
    const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body, redirect: 'manual', signal: AbortSignal.timeout(config.timeout_ms) });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data?.access_token) throw err('AUTH_FAILED', 'Không lấy được token OAuth', { status: res.status });
    const token = data.access_token;
    tokenCache.set(cacheKey, { token, exp: Date.now() + Math.max(30, Number(data.expires_in) || 300) * 1000 });
    return token;
  }
  async function authHeaders(config, secrets) {
    if (config.auth_type === 'bearer') return { authorization: `Bearer ${secrets.token || ''}` };
    if (config.auth_type === 'basic') return { authorization: 'Basic ' + Buffer.from(`${secrets.username || ''}:${secrets.password || ''}`).toString('base64') };
    if (config.auth_type === 'api_key') return { [clean(config.api_key_header, 60) || 'X-API-Key']: secrets.api_key || '' };
    if (config.auth_type === 'oauth_client') return { authorization: `Bearer ${await tokenFor(config, secrets)}` };
    return {};
  }
  function requestBody(config, action, payload) {
    const xml = `<request>${xmlValue(payload)}</request>`;
    if (config.body_template) {
      const raw = config.body_template
        .replaceAll('{{payload}}', config.payload_format === 'xml' ? xml : JSON.stringify(payload))
        .replaceAll('{{action}}', action)
        .replaceAll('{{timestamp}}', new Date().toISOString());
      return { body: raw, type: config.payload_format === 'xml' ? 'application/xml' : 'text/plain' };
    }
    if (config.payload_format === 'xml') return { body: xml, type: 'application/xml' };
    if (config.payload_format === 'form') return { body: formValue(payload), type: 'application/x-www-form-urlencoded' };
    return { body: JSON.stringify({ source: 'Bonedoc', action, sent_at: new Date().toISOString(), data: payload }), type: 'application/json' };
  }
  async function execute(db, kind, action, payload, extra = {}) {
    const row = db.get('SELECT * FROM adm_integration_connections WHERE kind = ?', kind);
    if (!row) throw err('NOT_CONFIGURED', 'Chưa cấu hình kết nối');
    if (!row.enabled) throw err('DISABLED', 'Kết nối đang tắt');
    const config = sanitizeConfig(kind, json(row.config_json, {}));
    if (!config.base_url) throw err('NOT_CONFIGURED', 'Chưa nhập địa chỉ API');
    const secrets = secretsOf(row);
    const adapter = kind === 'einvoice' ? einvoiceAdapters.getAdapter(config.provider) : null;
    if (adapter) {
      return adapter.execute({ config, secrets, action, payload, extra, http: { assertPublicUrl, allowPrivate, tokenCache } });
    }
    const paths = obj(config.action_paths);
    const path = clean(paths[action] || paths.test || config.health_path || '/', 500);
    const url = await assertPublicUrl(new URL(path, config.base_url).href, allowPrivate);
    const { body, type } = requestBody(config, action, payload);
    const headers = { accept: 'application/json, text/plain, */*', 'content-type': type, ...extraHeaders(config), ...await authHeaders(config, secrets), ...obj(extra.headers) };
    let res;
    try {
      res = await fetch(url, { method: 'POST', headers, body, redirect: 'manual', signal: AbortSignal.timeout(config.timeout_ms) });
    } catch (e) {
      if (e?.name === 'TimeoutError' || e?.name === 'AbortError') throw err('TIMEOUT', 'Hết thời gian chờ kết nối');
      throw err('HTTP_ERROR', 'Không gọi được API: ' + e.message);
    }
    if (res.status >= 300 && res.status < 400) throw err('HTTP_ERROR', 'API chuyển hướng; cần dùng URL đích cuối cùng', { status: res.status });
    const text = (await res.text()).slice(0, 1024 * 1024);
    const data = (() => { try { return JSON.parse(text); } catch { return null; } })();
    if (!res.ok) throw err(res.status === 401 || res.status === 403 ? 'AUTH_FAILED' : 'HTTP_ERROR', `API trả lỗi HTTP ${res.status}`, { status: res.status, detail: text.slice(0, 300) });
    const mapped = {};
    for (const [k, p] of Object.entries(obj(config.response_map))) mapped[k] = pick(data, p);
    return { ok: true, status: res.status, data, raw: data ? undefined : text.slice(0, 2000), mapped };
  }
  async function test(db, kind) {
    const row = db.get('SELECT * FROM adm_integration_connections WHERE kind = ?', kind);
    if (!row) throw err('NOT_CONFIGURED', 'Chưa cấu hình kết nối');
    const config = sanitizeConfig(kind, json(row.config_json, {}));
    if (!config.base_url) throw err('NOT_CONFIGURED', 'Chưa nhập địa chỉ API');
    const secrets = secretsOf(row);
    let status = 'error', message = '', http = null;
    const adapter = kind === 'einvoice' ? einvoiceAdapters.getAdapter(config.provider) : null;
    if (adapter?.test) {
      const checked = await adapter.test({ config, secrets, http: { assertPublicUrl, allowPrivate, tokenCache } });
      status = checked.status || 'error';
      message = checked.message || 'Không kết nối được';
      http = checked.http ?? null;
    } else {
      try {
        const url = await assertPublicUrl(new URL(config.health_path || '/', config.base_url).href, allowPrivate);
        const headers = { accept: 'application/json, text/plain, */*', ...extraHeaders(config), ...await authHeaders(config, secrets) };
        const init = { method: config.health_method, headers, redirect: 'manual', signal: AbortSignal.timeout(config.timeout_ms) };
        if (config.health_method === 'POST') {
          headers['content-type'] = 'application/json';
          init.body = JSON.stringify({ test: true, source: 'Bonedoc' });
        }
        const res = await fetch(url, init);
        http = res.status;
        if (res.ok) { status = 'connected'; message = 'Kết nối thành công'; }
        else if (res.status === 401 || res.status === 403) { status = 'auth_error'; message = 'Sai thông tin xác thực hoặc chưa được cấp quyền'; }
        else { status = 'error'; message = `API trả HTTP ${res.status}`; }
        await res.body?.cancel?.();
      } catch (e) {
        status = e.code === 'AUTH_FAILED' ? 'auth_error' : 'error';
        message = e.message || 'Không kết nối được';
      }
    }
    const at = now();
    db.run('UPDATE adm_integration_connections SET status = ?, last_test_at = ?, last_error = ?, enabled = CASE WHEN ? = \'connected\' THEN 1 ELSE 0 END WHERE kind = ?',
      status, at, status === 'connected' ? null : message, status, kind);
    return { ok: status === 'connected', status, message, http, at };
  }
  function routes(r, routeCtx) {
    const db = routeCtx.db;
    const bodyOf = (q) => obj(q.body);
    r.get('/api/adm/integration-connections', ['owner'], () => list(db));
    r.put('/api/adm/integration-connections/:kind', ['owner'], (q) => {
      const body = bodyOf(q);
      const out = save(db, q.params.kind, body, q.user.id);
      q.audit('save', 'integration_connection', q.params.kind, { provider: out.config.provider, enabled: out.enabled });
      return out;
    });
    r.post('/api/adm/integration-connections/:kind/test', ['owner'], async (q) => {
      const out = await test(db, q.params.kind);
      q.audit('test', 'integration_connection', q.params.kind, { ok: out.ok, status: out.status, http: out.http });
      return out;
    });
    r.post('/api/adm/integration-connections/:kind/send-test', ['owner'], async (q) => {
      const out = await execute(db, q.params.kind, 'test', { test: true, message: 'Bonedoc connection test', at: new Date().toISOString() });
      q.audit('send_test', 'integration_connection', q.params.kind, { ok: out.ok, status: out.status });
      return { ok: true, status: out.status, mapped: out.mapped };
    });
    r.del('/api/adm/integration-connections/:kind/secret', ['owner'], (q) => {
      const out = removeSecret(db, q.params.kind, q.user.id);
      q.audit('clear_secret', 'integration_connection', q.params.kind, {});
      return out;
    });
  }
  return { migrate, list, get, save, removeSecret, test, execute, routes };
}

module.exports = { KINDS, createService, migrate, assertPublicUrl };