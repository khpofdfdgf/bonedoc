// Module "Thuê bao & thanh toán" của chủ phòng khám (xem docs/modules/platform.md).
// Dữ liệu thuê bao nằm ở data/platform.db; module chỉ đọc/ghi dòng WHERE tenant_code = ctx.platform.code.
// Chế độ một phòng khám (ctx.platform = null): trang báo "Không chạy trên nền tảng".
// Mọi route cho phép khi phòng khám ở chế độ chỉ đọc (allowReadOnly): chủ vẫn phải xem hóa đơn và thanh toán được.
const QR = require('../core/qr');
const BL = require('../platform/modules/billing/lib');
const V = require('../platform/modules/billing/voucher');

const OPEN = { allowReadOnly: true };
const BASE = '/api/sub';

module.exports = {
  name: 'subscription',
  menu: [{ key: 'sub_billing', label: 'Thuê bao & thanh toán', roles: ['owner'], icon: 'credit-card', group: 'admin', order: 90 }],
  routes(r, ctx) {
    const P = ctx.platform, fail = ctx.fail;
    const standalone = () => ({ standalone: true, message: 'Không chạy trên nền tảng' });
    const safe = (fn, d) => { try { return fn(); } catch { return d; } };
    const json = (s, d) => safe(() => JSON.parse(s), d);
    const plansOf = () => P.db.all('SELECT code, name, price_month, price_year, max_regions, max_users, max_partners, features, sort FROM plans WHERE active = 1 ORDER BY sort')
      .map(p => ({ ...p, features: json(p.features, []) }));
    const INV = 'id, number, kind, period_start, period_end, cycle, plan_code, subtotal, vat_rate, vat_amount, discount_amount, voucher_code, total, status, issue_date, due_date, paid_at, owner_confirmed_at, owner_confirm_ref';
    const grants = () => P.db.all('SELECT id, scope, reason, expires_at, revoked_at, used_at, created_at FROM support_grants WHERE tenant_code = ? ORDER BY id DESC LIMIT 20', P.code)
      .map(g => ({ ...g, active: !g.revoked_at && g.expires_at > new Date().toISOString() }));
    const usage = () => ({
      users: ctx.db.get("SELECT COUNT(*) n FROM users WHERE active = 1 AND kind <> 'partner'").n,
      partners: ctx.db.get("SELECT COUNT(*) n FROM users WHERE active = 1 AND kind = 'partner'").n,
      regions: ctx.db.get('SELECT COUNT(*) n FROM regions WHERE active = 1').n,
    });

    r.get(`${BASE}/overview`, ['owner'], (q) => {
      if (!P) return standalone();
      const t = P.db.get('SELECT code, name, status, plan_code, extra_regions, extra_users, extra_partners, trial_ends_at, period_end FROM tenants WHERE code = ?', P.code);
      const plan = plansOf().find(p => p.code === t.plan_code) || P.db.get('SELECT code, name FROM plans WHERE code = ?', t.plan_code);
      const sub = P.db.get('SELECT cycle, start_date, auto_renew FROM subscriptions WHERE tenant_code = ?', P.code) || { cycle: 'month' };
      const today = new Date().toLocaleDateString('sv-SE'), lim = (b, e) => (b == null ? null : b + (e || 0));
      return { tenant: t, plan, subscription: sub, usage: usage(),
        limits: { regions: lim(plan.max_regions, t.extra_regions), users: lim(plan.max_users, t.extra_users), partners: lim(plan.max_partners, t.extra_partners) },
        invoices: P.db.all(`SELECT ${INV} FROM bill_invoices WHERE tenant_code = ? ORDER BY id DESC LIMIT 50`, P.code).map(i => ({ ...i, overdue: i.status === 'unpaid' && i.due_date < today })),
        requests: P.db.all('SELECT id, kind, payload, note, status, handled_note, created_at FROM bill_requests WHERE tenant_code = ? ORDER BY id DESC LIMIT 20', P.code).map(x => ({ ...x, payload: json(x.payload, {}) })),
        plans: plansOf(), grants: grants(), dpa: { accepted: dpaState().accepted, version: dpaDoc()?.version },
        termination: termOut(termination()) || null, retention_contract: !!P.db.get('SELECT retention_contract r FROM subscriptions WHERE tenant_code = ?', P.code)?.r,
        compliance: json(P.db.get("SELECT value FROM bill_config WHERE key = 'compliance'")?.value, null), export_always_allowed: true };
    }, OPEN);

    // Chi tiết hóa đơn kèm mã VietQR (chuỗi EMVCo do nền tảng lập khi phát hành hóa đơn; chế độ mock, chưa kết nối ngân hàng).
    r.get(`${BASE}/invoices/:id`, ['owner'], (q) => {
      if (!P) return standalone();
      const i = P.db.get('SELECT * FROM bill_invoices WHERE id = ? AND tenant_code = ?', Number(q.params.id), P.code);
      if (!i) fail(404, 'Không thấy hóa đơn');
      const cfg = Object.fromEntries(P.db.all("SELECT key, value FROM bill_config WHERE key IN ('bank_bin', 'bank_account', 'bank_account_name', 'bank_mode', 'vat_note')").map(x => [x.key, x.value]));
      q.audit('view', 'subscription_invoice', i.id);
      return { ...i, lines: json(i.lines, []), apply: undefined, qr_payload: undefined, qr_text: i.qr_payload,
        qr_svg: i.status === 'unpaid' && i.qr_payload ? safe(() => QR.svg(i.qr_payload, 4), null) : null,
        bank: { bin: cfg.bank_bin, account: cfg.bank_account, name: cfg.bank_account_name, mode: cfg.bank_mode, content: `${P.code} ${i.number.replace(/-/g, '')}` } };
    }, OPEN);

    // Áp mã giảm giá (voucher của nền tảng) trực tiếp vào hóa đơn chưa thanh toán.
    // Nếu giảm xuống <= 0 đồng thì tự động làm tròn về 0 đồng và xác nhận đã thanh toán ngay.
    r.post(`${BASE}/invoices/:id/apply-voucher`, ['owner'], (q) => {
      if (!P) return standalone();
      const inv = P.db.get('SELECT * FROM bill_invoices WHERE id = ? AND tenant_code = ?', Number(q.params.id), P.code);
      if (!inv) fail(404, 'Không thấy hóa đơn');
      if (inv.status !== 'unpaid') fail(409, 'Chỉ áp mã giảm giá được cho hóa đơn chưa thanh toán');
      if (inv.voucher_code) fail(409, `Hóa đơn này đã áp mã ${inv.voucher_code}`);

      const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' });
      const ev = V.evaluateVoucher(P.db, q.body.voucher_code, { subtotal: inv.total, planCode: inv.plan_code, today });
      if (!ev.ok) fail(400, ev.error, { field: 'voucher_code' });

      const newTotal = Math.max(0, inv.total - ev.discount);
      const lines = [...json(inv.lines, []), { desc: `Giảm giá voucher ${ev.code}`, amount: -ev.discount, vat_rate: null, vat: 0, is_voucher: true }];
      const bankCfg = Object.fromEntries(P.db.all("SELECT key, value FROM bill_config WHERE key IN ('bank_bin', 'bank_account')").map(x => [x.key, x.value]));
      let qr = null;
      if (newTotal > 0) {
        qr = safe(() => BL.vietqr({ bin: bankCfg.bank_bin || '970436', account: bankCfg.bank_account || '0123456789', amount: newTotal, info: `${P.code} ${inv.number.replace(/-/g, '')}` }), null);
      }

      P.db.tx(() => {
        P.db.run('UPDATE bill_vouchers SET used_count = used_count + 1 WHERE code = ?', ev.code);
        if (newTotal === 0) {
          P.db.run("UPDATE bill_invoices SET lines = ?, voucher_code = ?, discount_amount = ?, total = 0, vat_amount = 0, qr_payload = NULL, status = 'paid', paid_at = ? WHERE id = ?",
            JSON.stringify(lines), ev.code, ev.discount, new Date().toISOString(), inv.id);
          P.db.run('INSERT INTO bill_payments(invoice_id, tenant_code, amount, method, reference, note, paid_at, recorded_by) VALUES (?,?,?,?,?,?,?,?)',
            inv.id, P.code, 0, 'voucher', ev.code, 'Chủ PK áp mã voucher giảm về 0 đồng', new Date().toISOString(), q.user.username);
          const a = json(inv.apply, {});
          const tf = {};
          if (a.plan_code) tf.plan_code = a.plan_code;
          for (const k of ['extra_regions', 'extra_users', 'extra_partners']) if (a[k] !== undefined) tf[k] = a[k];
          if (a.cycle) P.db.run('UPDATE subscriptions SET cycle = ?, updated_at = CURRENT_TIMESTAMP WHERE tenant_code = ?', a.cycle, P.code);
          if (a.start) {
            P.db.run('UPDATE subscriptions SET start_date = ? WHERE tenant_code = ?', a.start, P.code);
            tf.period_end = a.end;
            tf.status = 'active';
          }
          const ks = Object.keys(tf);
          if (ks.length) P.db.run(`UPDATE tenants SET ${ks.map(k => k + ' = ?').join(', ')} WHERE code = ?`, ...ks.map(k => tf[k]), P.code);
        } else {
          P.db.run('UPDATE bill_invoices SET lines = ?, voucher_code = ?, discount_amount = ?, total = ?, qr_payload = ? WHERE id = ?',
            JSON.stringify(lines), ev.code, ev.discount, newTotal, qr, inv.id);
        }
      });

      q.audit('invoice_apply_voucher', 'subscription_invoice', inv.id, { voucher_code: ev.code, discount: ev.discount, new_total: newTotal });
      return { ok: true, auto_paid: newTotal === 0, clamped_to_zero: ev.clamped_to_zero, voucher_code: ev.code, discount_amount: ev.discount, total: newTotal };
    }, OPEN);

    // Chủ phòng khám xác nhận trực tiếp đã chuyển khoản (hoặc gửi mã giao dịch để nền tảng đối chiếu)
    r.post(`${BASE}/invoices/:id/confirm-transfer`, ['owner'], (q) => {
      if (!P) return standalone();
      const inv = P.db.get('SELECT * FROM bill_invoices WHERE id = ? AND tenant_code = ?', Number(q.params.id), P.code);
      if (!inv) fail(404, 'Không thấy hóa đơn');
      if (inv.status !== 'unpaid') fail(409, 'Hóa đơn không ở trạng thái chờ thanh toán');
      const ref = String(q.body.reference || '').trim().slice(0, 100) || `Chủ PK ${q.user.username} xác nhận`;
      const now = new Date().toISOString();
      P.db.run('UPDATE bill_invoices SET owner_confirmed_at = ?, owner_confirm_ref = ? WHERE id = ?', now, ref, inv.id);
      q.audit('invoice_confirm_transfer', 'subscription_invoice', inv.id, { reference: ref });
      return { ok: true, owner_confirmed_at: now, owner_confirm_ref: ref };
    }, OPEN);

    // Yêu cầu nâng gói / mua thêm: nền tảng duyệt rồi lập hóa đơn (tính theo ngày còn lại của kỳ).
    r.post(`${BASE}/requests`, ['owner'], (q) => {
      if (!P) return standalone();
      const b = q.body, kind = b.kind === 'addon' ? 'addon' : 'upgrade', payload = {};
      if (b.plan_code) {
        if (!plansOf().some(p => p.code === b.plan_code && p.code !== 'trial')) fail(400, 'Gói không hợp lệ', { field: 'plan_code' });
        payload.plan_code = b.plan_code;
      }
      for (const k of ['extra_regions', 'extra_users', 'extra_partners']) if (b[k] !== undefined && b[k] !== null && b[k] !== '') {
        const n = Number(b[k]); if (!Number.isInteger(n) || n < 0 || n > 1000) fail(400, 'Số mua thêm không hợp lệ', { field: k }); payload[k] = n;
      }
      if (b.cycle) { if (!['month', 'year'].includes(b.cycle)) fail(400, 'Chu kỳ không hợp lệ', { field: 'cycle' }); payload.cycle = b.cycle; }
      if (b.voucher_code && String(b.voucher_code).trim()) payload.voucher_code = V.normalizeCode(b.voucher_code);
      if (!Object.keys(payload).length) fail(400, 'Chọn gói hoặc số lượng mua thêm');
      if (P.db.get("SELECT COUNT(*) n FROM bill_requests WHERE tenant_code = ? AND status = 'open'", P.code).n >= 5) fail(429, 'Đang có 5 yêu cầu chờ xử lý');
      const id = P.db.run('INSERT INTO bill_requests(tenant_code, kind, payload, note, requested_by) VALUES (?,?,?,?,?)', P.code, kind, JSON.stringify(payload), String(b.note || '').slice(0, 300) || null, q.user.username).id;
      q.audit('subscription_request', 'subscription', id, payload);
      return { id };
    }, OPEN);

    // Quyền hỗ trợ: chủ cho admin hệ thống xem CẤU HÌNH (không có bệnh án, mật khẩu, 2FA) trong N giờ.
    r.get(`${BASE}/support`, ['owner'], () => (P ? { grants: grants() } : standalone()), OPEN);
    r.post(`${BASE}/support`, ['owner'], (q) => {
      if (!P) return standalone();
      const hours = Number(q.body.hours), reason = String(q.body.reason || '').trim();
      const maxH = Number(q.legal.platform?.support_access_max_hours ?? 8);   // khóa platform.support_access_max_hours
      if (!Number.isInteger(hours) || hours < 1 || hours > maxH) fail(400, `Số giờ từ 1 đến ${maxH}`, { field: 'hours' });
      if (reason.length < 5) fail(400, 'Ghi lý do cấp quyền hỗ trợ', { field: 'reason' });
      const expires = new Date(Date.now() + hours * 3600e3).toISOString();
      const id = P.db.run("INSERT INTO support_grants(tenant_code, granted_by, scope, reason, expires_at) VALUES (?,?, 'config', ?, ?)", P.code, q.user.id, reason.slice(0, 300), expires).id;
      q.audit('support_grant', 'support_grant', id, { hours, reason: reason.slice(0, 300) });
      return { id, expires_at: expires };
    }, OPEN);
    // ---- Thỏa thuận xử lý dữ liệu (DPA): chủ phòng khám chấp nhận, lưu phiên bản + thời điểm + người chấp nhận ở platform.db
    // (bảng platform_dpa_acceptances). Lõi chặn nhập dữ liệu bệnh nhân khi chưa chấp nhận bằng tenants.dpaAccepted(code).
    const dpaDoc = () => json(P.db.get("SELECT value FROM bill_config WHERE key = 'dpa_doc'")?.value, null);
    const dpaState = () => { const d = dpaDoc(); const last = P.db.get('SELECT version, accepted_at, accepted_by, accepted_by_name FROM platform_dpa_acceptances WHERE tenant_code = ? ORDER BY id DESC LIMIT 1', P.code);
      return { document: d, accepted: !!d && last?.version === d.version, last: last || null }; };
    r.get(`${BASE}/dpa`, ['owner'], () => (P ? dpaState() : standalone()), OPEN);
    r.post(`${BASE}/dpa/accept`, ['owner'], (q) => {
      if (!P) return standalone();
      const d = dpaDoc(); if (!d) fail(503, 'Chưa có bản thỏa thuận xử lý dữ liệu');
      if (q.body.version !== d.version || q.body.agree !== true) fail(400, 'Cần đồng ý đúng phiên bản hiện hành', { field: 'agree' });
      P.db.run('INSERT INTO platform_dpa_acceptances(tenant_code, version, doc_hash, accepted_by_user_id, accepted_by, accepted_by_name, ip) VALUES (?,?,?,?,?,?,?)', P.code, d.version, d.hash, q.user.id, q.user.username, q.user.full_name, q.ip);
      q.audit('dpa_accept', 'dpa', d.version, { hash: d.hash });
      return dpaState();
    }, OPEN);

    // ---- Xuất dữ liệu (luôn cho phép, kể cả quá hạn/chỉ đọc) và chấm dứt hợp đồng
    // shortcut: xuất JSON toàn bộ bảng trong bộ nhớ, đủ cho phòng khám nhỏ; PDF/A theo bệnh án, XML BHYT, tệp đính kèm nguyên bản cần module tương ứng (platform.export_formats).
    const SKIP_TABLES = new Set(['sessions']);
    const SECRET_COL = /password|totp|backup_codes|token_hash/i;
    const dump = () => {
      const tables = {};
      for (const { name } of ctx.db.all("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")) {
        if (SKIP_TABLES.has(name)) continue;
        tables[name] = ctx.db.all(`SELECT * FROM "${name.replace(/"/g, '')}"`).map(row => Object.fromEntries(Object.entries(row).filter(([k]) => !SECRET_COL.test(k)).map(([k, v]) => [k, v instanceof Uint8Array ? Buffer.from(v).toString('base64') : v])));
      }
      return tables;
    };
    const sha = (s) => require('node:crypto').createHash('sha256').update(s).digest('hex');
    const manifestOf = (tables) => { const list = Object.entries(tables).map(([name, rows]) => ({ name, rows: rows.length, sha256: sha(JSON.stringify(rows)) }));
      return { generated_at: new Date().toISOString(), tables: list, total_rows: list.reduce((a, x) => a + x.rows, 0), sha256: sha(list.map(x => x.name + x.sha256).join('|')), format: 'json', excluded: 'mật khẩu, 2FA, phiên đăng nhập' }; };
    const termination = () => P.db.get("SELECT id, status, reason, requested_date, window_days, export_ready_at, manifest, confirmed_at, confirmed_by, retention_plan FROM bill_terminations WHERE tenant_code = ? AND status IN ('requested', 'export_ready', 'confirmed') ORDER BY id DESC LIMIT 1", P.code);
    const termOut = (t) => t && { ...t, manifest: json(t.manifest, null), window_end: new Date(Date.parse(t.requested_date + 'T00:00:00Z') + t.window_days * 86400e3).toISOString().slice(0, 10) };
    r.get(`${BASE}/termination`, ['owner'], () => (P ? { termination: termOut(termination()) || null } : standalone()), OPEN);
    // Tạo bản kê (danh mục + mã băm toàn vẹn) và ghi vào yêu cầu chấm dứt nếu có.
    r.post(`${BASE}/export`, ['owner'], (q) => {
      if (!P) return standalone();
      const m = manifestOf(dump()), t = termination();
      if (t && t.status !== 'confirmed') P.db.run("UPDATE bill_terminations SET status = 'export_ready', export_ready_at = ?, manifest = ? WHERE id = ?", new Date().toISOString(), JSON.stringify(m), t.id);
      q.audit('data_export_manifest', 'subscription', P.code, { total_rows: m.total_rows, sha256: m.sha256 });
      return m;
    }, OPEN);
    r.get(`${BASE}/export/data`, ['owner'], (q) => {
      if (!P) return standalone();
      const body = Buffer.from(JSON.stringify({ clinic: P.code, ...manifestOf({}), exported_at: new Date().toISOString(), tables: dump() }));
      q.audit('data_export', 'subscription', P.code, { bytes: body.length });
      return q.file(body, 'application/json; charset=utf-8', `xuat-du-lieu-${P.code}.json`);
    }, OPEN);
    // Chủ xác nhận đã nhận dữ liệu và phương án lưu bệnh án (nghĩa vụ lưu thuộc phòng khám). Chỉ sau xác nhận này nền tảng mới được xóa.
    r.post(`${BASE}/termination/confirm`, ['owner'], (q) => {
      if (!P) return standalone();
      const t = termination(); if (!t) fail(404, 'Không có yêu cầu chấm dứt hợp đồng');
      if (t.status === 'requested') fail(409, 'Cần xuất dữ liệu trước khi xác nhận');
      if (t.status === 'confirmed') fail(409, 'Đã xác nhận');
      if (q.body.received !== true) fail(400, 'Cần xác nhận đã nhận đầy đủ dữ liệu', { field: 'received' });
      const plan = String(q.body.retention_plan || '').trim(); if (plan.length < 5) fail(400, 'Ghi phương án lưu trữ bệnh án sau khi chấm dứt', { field: 'retention_plan' });
      P.db.run("UPDATE bill_terminations SET status = 'confirmed', confirmed_at = ?, confirmed_by = ?, retention_plan = ?, confirm_note = ? WHERE id = ?", new Date().toISOString(), q.user.username, plan.slice(0, 500), String(q.body.note || '').slice(0, 300) || null, t.id);
      q.audit('termination_confirm', 'subscription', t.id, { retention_plan: plan.slice(0, 200) });
      return { termination: termOut(termination()) };
    }, OPEN);

    r.post(`${BASE}/support/:id/revoke`, ['owner'], (q) => {
      if (!P) return standalone();
      const g = P.db.get('SELECT * FROM support_grants WHERE id = ? AND tenant_code = ?', Number(q.params.id), P.code);
      if (!g) fail(404, 'Không thấy quyền hỗ trợ');
      if (!g.revoked_at) P.db.run('UPDATE support_grants SET revoked_at = ? WHERE id = ?', new Date().toISOString(), g.id);
      q.audit('support_revoke', 'support_grant', g.id);
      return { ok: true };
    }, OPEN);
  },
};
