// Mô-đun nền tảng "domains": tên miền riêng của phòng khám. Trang web (SEO) của phòng khám mở ở tên miền của họ
// (phongkhamabc.vn, /dich-vu, /bac-si...), mọi thứ vẫn chạy trên máy chủ Bonedoc. Xem docs/guide/quan-tri-he-thong/ten-mien-rieng.md.
//
// Phòng khám thêm ở nơi mua tên miền: (1) bản ghi A hoặc CNAME trỏ về máy chủ Bonedoc, (2) TXT _bonedoc.<tên miền> = bonedoc-verify=<mã>
// (chứng minh là chủ tên miền). Admin hệ thống bấm "Kiểm tra" ở /platform > Phòng khám > chi tiết > "Tên miền riêng".
// www.<tên miền> tự chuyển về <tên miền>. Chỉ tên miền đã xác minh mới được mở trang và được cấp HTTPS.
//
// services.domains:
//   lookup(host)    -> { domain, code, www } | null   (chỉ tên miền đã xác minh, phòng khám còn hoạt động)
//   primaryOf(code) -> 'phongkhamabc.vn' | null       (tên miền xác minh sớm nhất: trang /pk/<MÃ> chuyển 301 sang đây)
// API (sysadmin): GET|POST /api/platform/tenants/:code/domains ; POST .../domains/:domain/verify ; DELETE .../domains/:domain
// Công khai: GET /api/platform/public/domain-check?domain=<tên> -> 200 khi được phép (Caddy on_demand_tls hỏi trước khi xin chứng chỉ), 404 nếu không.
'use strict';
const runtime = require('../../core/runtime');
const crypto = require('node:crypto');
const dns = require('node:dns');

const MAX_PER_TENANT = 5;
const DOMAIN_RE = /^(?=.{4,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,61}[a-z0-9]$/;
const TXT_PREFIX = 'bonedoc-verify=';
const HIDDEN = new Set(['suspended', 'closed']);   // giống core/site-html.js: phòng khám tạm khóa / đã đóng không mở trang

function migrate(pdb) {
  pdb.exec(`CREATE TABLE IF NOT EXISTS custom_domains(
    domain TEXT PRIMARY KEY, tenant_code TEXT NOT NULL, token TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending',
    created_at TEXT NOT NULL, created_by TEXT, verified_at TEXT, checked_at TEXT, check_error TEXT);
  CREATE INDEX IF NOT EXISTS custom_domains_tenant ON custom_domains(tenant_code);`);
}

// Tên người dùng gõ -> tên miền chuẩn (chữ thường, bỏ http://, đường dẫn, dấu chấm cuối, www. ở đầu). null nếu không hợp lệ.
function normDomain(s) {
  let d = String(s ?? '').trim().toLowerCase();
  d = d.replace(/^[a-z]+:\/\//, '').replace(/[/?#].*$/, '').replace(/\.$/, '').replace(/:\d+$/, '');
  if (d.startsWith('www.')) d = d.slice(4);
  if (!DOMAIN_RE.test(d) || /\.\./.test(d) || /^\d+(\.\d+)*$/.test(d)) return null;
  return d;
}

const mainHost = () => { try { return new URL(String(process.env.PUBLIC_URL || '')).hostname.toLowerCase(); } catch { return null; } };

function routes(pr, pctx) {
  const { pdb, fail, audit, tenants } = pctx;
  const iso = () => new Date().toISOString();
  let map = null;   // tên miền -> mã phòng khám (chỉ đã xác minh); dựng lại khi thay đổi
  const rebuild = (notify = true) => { if (notify) runtime.invalidate('domains'); map = new Map(pdb.all("SELECT domain, tenant_code FROM custom_domains WHERE status = 'verified' ORDER BY verified_at, domain").map((r) => [r.domain, r.tenant_code])); };
  const active = (code) => { const t = tenants.rowOf(code); return !!t && !HIDDEN.has(t.status); };

  runtime.onInvalidate('domains', () => rebuild(false));   // tiến trình khác vừa đổi tên miền
  function lookup(host) {
    if (!map) rebuild(false);
    const h = String(host || '').toLowerCase().replace(/:\d+$/, '').replace(/\.$/, '');
    if (!h) return null;
    const www = h.startsWith('www.'), domain = www ? h.slice(4) : h;
    const code = map.get(domain);
    return code && active(code) ? { domain, code, www } : null;
  }
  function primaryOf(code) {
    if (!map) rebuild(false);
    const c = String(code || '').toUpperCase();
    for (const [d, k] of map) if (k === c) return d;
    return null;
  }
  pctx.services.domains = { lookup, primaryOf, normDomain };

  // Hướng dẫn DNS cho một tên miền (máy chủ đích lấy từ PUBLIC_URL)
  const target = () => mainHost();
  const outRow = (r) => ({
    domain: r.domain, status: r.status, created_at: r.created_at, created_by: r.created_by, verified_at: r.verified_at, checked_at: r.checked_at, check_error: r.check_error,
    url: `https://${r.domain}`,
    dns: [
      { type: 'TXT', name: `_bonedoc.${r.domain}`, value: TXT_PREFIX + r.token, why: 'Chứng minh phòng khám là chủ tên miền' },
      { type: 'CNAME', name: `www.${r.domain}`, value: target() || '(địa chỉ máy chủ Bonedoc)', why: 'Trỏ www về máy chủ Bonedoc' },
      { type: 'A', name: r.domain, value: '(IP máy chủ Bonedoc)', why: 'Trỏ tên miền gốc về máy chủ (hoặc ALIAS / chuyển hướng về www nếu nhà cung cấp tên miền hỗ trợ)' },
    ],
  });
  const rowsOf = (code) => pdb.all('SELECT * FROM custom_domains WHERE tenant_code = ? ORDER BY created_at', code);
  const tenantOf = (q) => { const t = tenants.rowOf(q.params.code); if (!t) fail(404, 'Không thấy phòng khám'); return t; };
  const mine = (t, domain) => {
    const d = normDomain(domain);
    const r = d && pdb.get('SELECT * FROM custom_domains WHERE domain = ? AND tenant_code = ?', d, t.code);
    if (!r) fail(404, 'Phòng khám này không có tên miền đó');
    return r;
  };

  pr.get('/api/platform/tenants/:code/domains', 'sysadmin', (q) => {
    const t = tenantOf(q);
    return { items: rowsOf(t.code).map(outRow), target: target(), max: MAX_PER_TENANT };
  });

  pr.post('/api/platform/tenants/:code/domains', 'sysadmin', (q) => {
    const t = tenantOf(q);
    if (t.status === 'closed') fail(409, 'Phòng khám đã đóng');
    const d = normDomain(q.body?.domain);
    if (!d) fail(400, 'Tên miền không hợp lệ (vd. phongkhamabc.vn). Tên miền có dấu tiếng Việt: nhập dạng xn--...', { field: 'domain' });
    const main = mainHost();
    if (main && (d === main || d.endsWith('.' + main) || main.endsWith('.' + d))) fail(400, 'Đây là tên miền của Bonedoc, không dùng làm tên miền riêng', { field: 'domain' });
    const other = pdb.get('SELECT tenant_code FROM custom_domains WHERE domain = ?', d);
    if (other) fail(409, other.tenant_code === t.code ? 'Tên miền này đã thêm' : 'Tên miền này đang gắn với phòng khám khác', { field: 'domain' });
    if (pdb.get('SELECT COUNT(*) n FROM custom_domains WHERE tenant_code = ?', t.code).n >= MAX_PER_TENANT) fail(409, `Mỗi phòng khám tối đa ${MAX_PER_TENANT} tên miền`);
    const token = crypto.randomBytes(16).toString('hex');
    pdb.run('INSERT INTO custom_domains(domain, tenant_code, token, status, created_at, created_by) VALUES (?,?,?,?,?,?)', d, t.code, token, 'pending', iso(), q.admin.username);
    audit(q.admin, q.ip, 'domain_add', t.code, { domain: d });
    return outRow(pdb.get('SELECT * FROM custom_domains WHERE domain = ?', d));
  });

  // Đọc TXT _bonedoc.<tên miền>; có đúng mã thì xác minh. Mỗi phòng khám tối đa 20 lần kiểm / 10 phút (DNS bên ngoài).
  const checks = new Map();
  pr.post('/api/platform/tenants/:code/domains/:domain/verify', 'sysadmin', async (q) => {
    const t = tenantOf(q), r = mine(t, q.params.domain);
    const k = t.code, now = Date.now(), list = (checks.get(k) || []).filter((x) => now - x < 600e3);
    if (list.length >= 20) fail(429, 'Kiểm quá nhiều lần. Thử lại sau 10 phút.');
    list.push(now); checks.set(k, list);
    let found = [], error = null;
    try {
      const recs = await dns.promises.resolveTxt('_bonedoc.' + r.domain);
      found = recs.map((parts) => parts.join(''));
    } catch (e) { error = e.code === 'ENOTFOUND' || e.code === 'ENODATA' ? 'Chưa thấy bản ghi TXT _bonedoc.' + r.domain : 'Không đọc được DNS: ' + (e.code || e.message); }
    const ok = found.includes(TXT_PREFIX + r.token);
    if (!ok && !error) error = found.some((v) => v.startsWith(TXT_PREFIX)) ? 'Bản ghi TXT có nhưng sai mã' : 'Chưa thấy bản ghi TXT đúng mã';
    if (ok) pdb.run("UPDATE custom_domains SET status = 'verified', verified_at = COALESCE(verified_at, ?), checked_at = ?, check_error = NULL WHERE domain = ?", iso(), iso(), r.domain);
    else pdb.run('UPDATE custom_domains SET checked_at = ?, check_error = ? WHERE domain = ?', iso(), error, r.domain);
    rebuild();
    audit(q.admin, q.ip, 'domain_verify', t.code, { domain: r.domain, ok });
    return { ok, error: ok ? null : error, item: outRow(pdb.get('SELECT * FROM custom_domains WHERE domain = ?', r.domain)) };
  });

  pr.del('/api/platform/tenants/:code/domains/:domain', 'sysadmin', (q) => {
    const t = tenantOf(q), r = mine(t, q.params.domain);
    pdb.run('DELETE FROM custom_domains WHERE domain = ?', r.domain);
    rebuild();
    audit(q.admin, q.ip, 'domain_remove', t.code, { domain: r.domain });
    return { ok: true };
  });

  // Caddy (on_demand_tls ask) hỏi trước khi xin chứng chỉ cho một tên: chỉ tên miền đã xác minh (và www. của nó).
  pr.get('/api/platform/public/domain-check', pr.PUBLIC, (q) => {
    if (!lookup(q.query.domain)) fail(404, 'Không phải tên miền đã xác minh');
    return { ok: true };
  });
}

module.exports = { name: 'domains', migrate, routes, normDomain };
