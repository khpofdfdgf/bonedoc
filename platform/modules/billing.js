// Mô-đun nền tảng "billing": thuê bao, hóa đơn thuê bao, thanh toán (VietQR mock), nhắc thanh toán, tự chuyển trạng thái,
// báo cáo doanh thu, truy cập hỗ trợ. Xem docs/modules/platform.md. Bảng nằm ở data/platform.db (tiền tố bill_, subscriptions).
// Mô-đun phòng khám `subscription` đọc/ghi các bảng này theo tenant_code của chính nó (ctx.platform).
const runtime = require('../../core/runtime');
const L = require('./billing/lib');
const DPA = require('./billing/dpa');
const V = require('./billing/voucher');
const fs = require('node:fs');
const path = require('node:path');
const legalFile = require('../../core/legal');
// Khóa pháp lý platform.* (config/legal-params.json -> platform); thiếu thì dùng mặc định theo docs/legal-keys/platform.json.
const LG = (k, d) => { try { const v = legalFile.get().platform?.[k]; return v === undefined ? d : v; } catch { return d; } };

const DEFAULT_CFG = {
  // Phí thuê bao phần mềm: không chịu thuế GTGT (platform.vat_software_status). 'rate' = tính theo vat_rate.
  vat_software_status: 'not_subject', vat_rate: '0',
  // Dòng dịch vụ chịu thuế đi kèm (SMS, thanh toán, lưu trữ riêng, đào tạo): 8% đến vat_reduction_end_date, sau đó vat_rate_after.
  vat_other_rate: '8', vat_rate_after: '10', vat_reduction_end_date: '2026-12-31',
  vat_note: 'CẦN KẾ TOÁN/THUẾ XÁC NHẬN: phí thuê bao có thuộc dịch vụ phần mềm không chịu thuế GTGT không, và thuế suất các dòng dịch vụ chịu thuế (8% đến 31/12/2026, 10% từ 01/01/2027 nếu không có văn bản gia hạn).',
  addon_region_month: '390000', addon_users_pack_month: '190000', addon_users_pack_size: '10',
  addon_partners_pack_month: '90000', addon_partners_pack_size: '5',
  // Đơn giá một đoạn SMS (₫, chưa thuế): CẦN CHỦ PHẦN MỀM QUYẾT ĐỊNH GIÁ (mặc định 500 chỉ là đề xuất).
  sms_segment_price: '500',
  grace_days: '15', readonly_days: '60', suspension_notice_days: '30', invoice_lead_days: '10', due_days: '7',
  export_window_days: '90', export_window_days_min: '60',
  bank_mode: 'mock', bank_bin: '970436', bank_account: '0123456789', bank_account_name: 'CONG TY MAU (CHE DO THU)',
};
// Ưu tiên: cấu hình admin nhập (bill_config) > khóa pháp lý > mặc định.
const LEGAL_CFG = { vat_software_status: 'vat_software_status', vat_other_rate: 'vat_rate_other_services_percent', vat_reduction_end_date: 'vat_reduction_end_date',
  grace_days: 'overdue_grace_days', readonly_days: 'overdue_readonly_after_days', suspension_notice_days: 'suspension_notice_days', export_window_days: 'export_window_days', export_window_days_min: 'export_window_days_min' };const INT_KEYS = ['suspension_notice_days', 'export_window_days', 'export_window_days_min', 'addon_region_month', 'addon_users_pack_month', 'addon_users_pack_size', 'addon_partners_pack_month', 'addon_partners_pack_size', 'sms_segment_price', 'grace_days', 'readonly_days', 'invoice_lead_days', 'due_days'];
const MANAGED = ['trial', 'active', 'grace', 'restricted', 'read_only'];   // trạng thái do tác vụ hằng ngày quản; suspended/closed là việc của admin
const REMIND = [1, 3, 7];
const SECRET_KEY = /secret|password|passwd|token|key|credential|private|hmac/i;

function migrate(pdb) {
  pdb.exec(`
  CREATE TABLE IF NOT EXISTS bill_config(key TEXT PRIMARY KEY, value TEXT);
  CREATE TABLE IF NOT EXISTS subscriptions(
    tenant_code TEXT PRIMARY KEY, cycle TEXT NOT NULL DEFAULT 'month', start_date TEXT, auto_renew INTEGER DEFAULT 1, note TEXT, retention_contract INTEGER DEFAULT 0,
    updated_at TEXT DEFAULT CURRENT_TIMESTAMP);
  CREATE TABLE IF NOT EXISTS bill_invoices(
    id INTEGER PRIMARY KEY, number TEXT UNIQUE NOT NULL, tenant_code TEXT NOT NULL, kind TEXT NOT NULL,
    period_start TEXT, period_end TEXT, cycle TEXT, plan_code TEXT, lines TEXT NOT NULL, subtotal INTEGER NOT NULL,
    vat_status TEXT, vat_rate REAL NOT NULL DEFAULT 0, vat_amount INTEGER NOT NULL DEFAULT 0, total INTEGER NOT NULL, vat_note TEXT,
    status TEXT NOT NULL DEFAULT 'unpaid', issue_date TEXT NOT NULL, due_date TEXT NOT NULL, paid_at TEXT,
    apply TEXT, qr_payload TEXT, void_reason TEXT, created_by TEXT, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
  CREATE INDEX IF NOT EXISTS bill_inv_tenant ON bill_invoices(tenant_code, status);
  CREATE TABLE IF NOT EXISTS bill_payments(
    id INTEGER PRIMARY KEY, invoice_id INTEGER NOT NULL REFERENCES bill_invoices(id), tenant_code TEXT NOT NULL, amount INTEGER NOT NULL,
    method TEXT NOT NULL, reference TEXT, note TEXT, paid_at TEXT NOT NULL, recorded_by TEXT, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
  CREATE TABLE IF NOT EXISTS platform_dpa_acceptances(
    id INTEGER PRIMARY KEY, tenant_code TEXT NOT NULL, version TEXT NOT NULL, doc_hash TEXT, accepted_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    accepted_by_user_id INTEGER, accepted_by TEXT NOT NULL, accepted_by_name TEXT, ip TEXT);
  CREATE INDEX IF NOT EXISTS dpa_tenant ON platform_dpa_acceptances(tenant_code, id);
  -- Chấm dứt hợp đồng: yêu cầu -> xuất dữ liệu -> chủ xác nhận đã nhận -> hết cửa sổ xuất thì xóa dữ liệu và hủy khóa.
  CREATE TABLE IF NOT EXISTS bill_terminations(
    id INTEGER PRIMARY KEY, tenant_code TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'requested', reason TEXT, requested_by TEXT, requested_date TEXT NOT NULL,
    window_days INTEGER NOT NULL, export_ready_at TEXT, manifest TEXT, confirmed_at TEXT, confirmed_by TEXT, retention_plan TEXT, confirm_note TEXT,
    deleted_at TEXT, deleted_by TEXT, cancelled_at TEXT, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
  CREATE TABLE IF NOT EXISTS bill_requests(
    id INTEGER PRIMARY KEY, tenant_code TEXT NOT NULL, kind TEXT NOT NULL, payload TEXT NOT NULL, note TEXT, requested_by TEXT,
    status TEXT NOT NULL DEFAULT 'open', handled_by TEXT, handled_note TEXT, invoice_id INTEGER, created_at TEXT DEFAULT CURRENT_TIMESTAMP, handled_at TEXT);
  -- Hóa đơn dịch vụ SMS: mỗi phòng khám + tháng (YYYY-MM, giờ VN) chỉ lập một lần. invoice_id NULL = đang lập.
  CREATE TABLE IF NOT EXISTS bill_sms_invoices(
    tenant_code TEXT NOT NULL, month TEXT NOT NULL, invoice_id INTEGER, segments INTEGER NOT NULL, unit_price INTEGER NOT NULL, amount INTEGER NOT NULL,
    created_by TEXT, created_at TEXT DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY(tenant_code, month));
  CREATE TABLE IF NOT EXISTS bill_reminders(
    id INTEGER PRIMARY KEY, tenant_code TEXT NOT NULL, ref TEXT NOT NULL, days_before INTEGER NOT NULL, due_date TEXT NOT NULL, on_date TEXT,
    channel TEXT NOT NULL DEFAULT 'mock', recipient TEXT, message TEXT, sent_at TEXT DEFAULT CURRENT_TIMESTAMP, UNIQUE(tenant_code, ref, days_before));
  CREATE TABLE IF NOT EXISTS bill_vouchers(
    id INTEGER PRIMARY KEY, code TEXT UNIQUE NOT NULL, name TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'percent',
    value INTEGER NOT NULL, max_discount INTEGER, min_order INTEGER NOT NULL DEFAULT 0, plan_codes TEXT NOT NULL DEFAULT '[]',
    max_uses INTEGER, used_count INTEGER NOT NULL DEFAULT 0, valid_from TEXT, valid_to TEXT,
    active INTEGER NOT NULL DEFAULT 1, created_by TEXT, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
  `);
  if (!pdb.hasColumn('bill_invoices', 'voucher_code')) pdb.exec('ALTER TABLE bill_invoices ADD COLUMN voucher_code TEXT');
  if (!pdb.hasColumn('bill_invoices', 'discount_amount')) pdb.exec('ALTER TABLE bill_invoices ADD COLUMN discount_amount INTEGER NOT NULL DEFAULT 0');
  if (!pdb.hasColumn('bill_invoices', 'owner_confirmed_at')) pdb.exec('ALTER TABLE bill_invoices ADD COLUMN owner_confirmed_at TEXT');
  if (!pdb.hasColumn('bill_invoices', 'owner_confirm_ref')) pdb.exec('ALTER TABLE bill_invoices ADD COLUMN owner_confirm_ref TEXT');
}

function routes(pr, pctx) {
  const { pdb, fail, audit, tenants, planOf } = pctx;
  const cfg = () => { const o = { ...DEFAULT_CFG }; for (const [k, lk] of Object.entries(LEGAL_CFG)) { const v = LG(lk, undefined); if (v != null) o[k] = String(v); } for (const r of pdb.all('SELECT key, value FROM bill_config')) o[r.key] = r.value; return o; };
  const int = (v, field, min = 0) => { const n = Number(v); if (!Number.isInteger(n) || n < min) fail(400, 'Giá trị không hợp lệ', { field }); return n; };
  const dueOf = (t) => (t.plan_code === 'trial' ? t.trial_ends_at : t.period_end);
  // Cột JSON rỗng (NULL, '', 'null') trả giá trị mặc định: JSON.parse(null) ra null, không ném lỗi, nên phải chặn riêng.
const parseJson = (s, d) => { if (s == null || s === '') return d; try { const v = JSON.parse(s); return v ?? d; } catch { return d; } };
  const exOf = (t) => ({ regions: t.extra_regions || 0, users: t.extra_users || 0, partners: t.extra_partners || 0 });
  const rowOf = (code) => tenants.rowOf(code) || fail(404, 'Không thấy phòng khám');

  function ensureSub(code) {
    let s = pdb.get('SELECT * FROM subscriptions WHERE tenant_code = ?', code);
    if (s) return s;
    const t = rowOf(code);
    pdb.run("INSERT INTO subscriptions(tenant_code, cycle, start_date) VALUES (?, 'month', ?)", code, (t.created_at || '').slice(0, 10) || L.today());
    return pdb.get('SELECT * FROM subscriptions WHERE tenant_code = ?', code);
  }
  function subOut(t) {
    const s = ensureSub(t.code), plan = planOf(t.plan_code), c = cfg();
    return { tenant_code: t.code, tenant_name: t.name, status: t.status, plan_code: t.plan_code, plan_name: plan?.name, cycle: s.cycle, start_date: s.start_date,
      end_date: dueOf(t) || null, auto_renew: !!s.auto_renew, extra_regions: t.extra_regions, extra_users: t.extra_users, extra_partners: t.extra_partners,
      retention_contract: !!s.retention_contract, mrr: t.plan_code === 'trial' || !plan ? 0 : L.monthly(plan, s.cycle, exOf(t), c), note: s.note };
  }
  const setTenant = (code, f) => {
    const ks = Object.keys(f); if (!ks.length) return;
    pdb.run(`UPDATE tenants SET ${ks.map(k => k + ' = ?').join(', ')} WHERE code = ?`, ...ks.map(k => f[k]), code); tenants.refresh(code);
  };
  const clinicAudit = (code, action, detail) => { try { tenants.withTenantDb(code, (db) => db.run('INSERT INTO audit_log(action, entity, entity_id, detail) VALUES (?,?,?,?)', action, 'subscription', code, JSON.stringify(detail))); } catch { /* phòng khám đã đóng */ } };

  // ---------- Báo giá / đổi gói ----------
  // Đang trong kỳ đã trả (gói trả phí, còn hạn): nâng gói giữa kỳ tính chênh lệch theo ngày còn lại.
  // Ngược lại (dùng thử, hết hạn, chưa có kỳ): kỳ mới từ hôm nay, tính đủ giá.
  function quote(code, b = {}, t0 = L.today()) {
    const t = rowOf(code), s = ensureSub(code), c = cfg();
    if (t.status === 'closed') fail(409, 'Phòng khám đã chấm dứt');
    const plan = planOf(b.plan_code ?? t.plan_code);
    if (!plan || (plan.code !== t.plan_code && !plan.active)) fail(400, 'Gói không hợp lệ', { field: 'plan_code' });
    const old = planOf(t.plan_code);
    const ex = { regions: b.extra_regions ?? t.extra_regions ?? 0, users: b.extra_users ?? t.extra_users ?? 0, partners: b.extra_partners ?? t.extra_partners ?? 0 };
    for (const k of Object.keys(ex)) ex[k] = int(ex[k], 'extra_' + k);
    const due = dueOf(t), mid = t.plan_code !== 'trial' && t.status === 'active' && due && due >= t0;
    const cycle = b.cycle ?? s.cycle;
    if (!['month', 'year'].includes(cycle)) fail(400, 'Chu kỳ phải là month hoặc year', { field: 'cycle' });
    const apply = { plan_code: plan.code, extra_regions: ex.regions, extra_users: ex.users, extra_partners: ex.partners, cycle };
    if (plan.code === 'trial' && t.plan_code !== 'trial') fail(400, 'Không chuyển về gói dùng thử', { field: 'plan_code' });
    if (mid) {
      if (cycle !== s.cycle) fail(400, 'Đổi chu kỳ tháng/năm chỉ áp dụng khi gia hạn, không đổi giữa kỳ', { field: 'cycle' });
      const pStart = L.addMonths(L.addDays(due, 1), cycle === 'year' ? -12 : -1), total = L.diffDays(due, pStart) + 1, rem = Math.max(0, Math.min(total, L.diffDays(due, t0) + 1));
      const po = L.parts(old, cycle, exOf(t), c), pn = L.parts(plan, cycle, ex, c), lines = [];
      for (const k of ['plan', 'regions', 'users', 'partners']) {
        const diff = pn[k].amount - po[k].amount; if (!diff) continue;
        const desc = k === 'plan' ? `Nâng gói ${old.name} → ${plan.name}` : pn[k].desc;
        lines.push({ desc: `${desc} (còn ${rem}/${total} ngày)`, amount: Math.round(diff * rem / total) });
      }
      const subtotal = lines.reduce((a, x) => a + x.amount, 0);
      return { mode: 'prorate', lines, subtotal: Math.max(0, subtotal), apply, period_start: pStart, period_end: due, cycle, remaining_days: rem, period_days: total,
        note: subtotal < 0 ? 'Hạ gói/giảm mua thêm giữa kỳ: không hoàn tiền, áp dụng ngay.' : null };
    }
    if (plan.code === 'trial') fail(400, 'Chọn gói trả phí để lập hóa đơn', { field: 'plan_code' });
    const lines = Object.values(L.parts(plan, cycle, ex, c)).filter(x => x.amount).map(x => ({ desc: x.desc, amount: x.amount }));
    const start = t0, end = L.periodEnd(start, cycle);
    return { mode: 'new', lines, subtotal: lines.reduce((a, x) => a + x.amount, 0), apply: { ...apply, start, end }, period_start: start, period_end: end, cycle, note: null };
  }

  // ---------- Hóa đơn ----------
  function issueInvoice(code, { kind, lines, apply, period_start, period_end, cycle, plan_code, by, voucher_code }) {
    const c = cfg(), t0 = L.today(), due = L.addDays(t0, Number(c.due_days) || 7);
    // Thuế theo từng dòng: phí phần mềm = không chịu thuế (hoặc vat_rate nếu cấu hình 'rate'); dòng taxable = 8% đến hết vat_reduction_end_date, sau đó vat_rate_after, theo NGÀY LẬP hóa đơn.
    const swRate = c.vat_software_status === 'rate' ? (Number(c.vat_rate) || 0) : null;
    const otherRate = t0 <= c.vat_reduction_end_date ? Number(c.vat_other_rate) : Number(c.vat_rate_after);
    lines = lines.map(x => { const rate = x.taxable ? otherRate : swRate; return { ...x, vat_rate: rate, vat: rate ? Math.round(x.amount * rate / 100) : 0 }; });
    const rawSubtotal = lines.reduce((a, x) => a + x.amount, 0);
    const rawVatAmount = lines.reduce((a, x) => a + x.vat, 0);
    const rawTotal = rawSubtotal + rawVatAmount;

    let appliedVoucher = null, discountAmount = 0;
    if (voucher_code && String(voucher_code).trim()) {
      const ev = V.evaluateVoucher(pdb, voucher_code, { subtotal: rawTotal, planCode: plan_code, today: t0 });
      if (!ev.ok) fail(400, ev.error, { field: 'voucher_code' });
      appliedVoucher = ev.code;
      discountAmount = ev.discount;
      lines = [...lines, { desc: `Giảm giá voucher ${ev.code}`, amount: -discountAmount, vat_rate: null, vat: 0, is_voucher: true }];
    }
    // Làm tròn về 0 đồng nếu voucher làm tổng <= 0
    const total = Math.max(0, rawTotal - discountAmount);
    const subtotal = Math.max(0, rawSubtotal - Math.min(rawSubtotal, discountAmount));
    const vatAmount = total === 0 ? 0 : rawVatAmount;
    const vat = swRate ?? 0;
    return pdb.tx(() => {
      const id = pdb.get('SELECT COALESCE(MAX(id), 0) + 1 n FROM bill_invoices').n, number = `TB${t0.slice(0, 4)}-${String(id).padStart(6, '0')}`;
      let qr = null;
      if (total > 0) {
        try { qr = L.vietqr({ bin: c.bank_bin, account: c.bank_account, amount: total, info: `${code} ${number.replace(/-/g, '')}` }); } catch { /* cấu hình ngân hàng sai: hóa đơn vẫn lập, không có QR */ }
      }
      if (appliedVoucher) {
        pdb.run('UPDATE bill_vouchers SET used_count = used_count + 1 WHERE code = ?', appliedVoucher);
      }
      const isZeroPaid = total === 0 && appliedVoucher;
      pdb.run(`INSERT INTO bill_invoices(id, number, tenant_code, kind, period_start, period_end, cycle, plan_code, lines, subtotal, vat_status, vat_rate, vat_amount, total, vat_note, status, issue_date, due_date, paid_at, apply, qr_payload, voucher_code, discount_amount, created_by)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, id, number, code, kind, period_start ?? null, period_end ?? null, cycle ?? null, plan_code ?? null, JSON.stringify(lines),
        subtotal, c.vat_software_status === 'rate' ? 'rate' : 'not_subject', vat, vatAmount, total, c.vat_note, isZeroPaid ? 'paid' : 'unpaid', t0, due, isZeroPaid ? new Date().toISOString() : null, apply ? JSON.stringify(apply) : null, qr, appliedVoucher, discountAmount, by ?? 'system');
      if (isZeroPaid) {
        const inv = pdb.get('SELECT * FROM bill_invoices WHERE id = ?', id);
        pdb.run('INSERT INTO bill_payments(invoice_id, tenant_code, amount, method, reference, note, paid_at, recorded_by) VALUES (?,?,?,?,?,?,?,?)',
          id, code, 0, 'voucher', appliedVoucher, 'Áp mã giảm giá 100% / làm tròn về 0 đồng', new Date().toISOString(), by ?? 'system');
        applyPaid(inv, t0);
        clinicAudit(code, 'invoice_paid_voucher', { number, voucher_code: appliedVoucher, discount_amount: discountAmount, total: 0 });
      }
      return id;
    });
  }
  const invOut = (r, withQr) => r && ({ ...r, vat_label: r.vat_status === 'not_subject' ? 'Không chịu thuế GTGT (phí thuê bao phần mềm)' : null, lines: parseJson(r.lines, []), apply: parseJson(r.apply, null), qr_payload: undefined, qr_text: withQr ? r.qr_payload : undefined,
    overdue: r.status === 'unpaid' && r.due_date < L.today(), qr_svg: withQr && r.qr_payload ? pctx.QR.svg(r.qr_payload, 4) : undefined });
  const invOrFail = (id) => pdb.get('SELECT * FROM bill_invoices WHERE id = ?', Number(id)) || fail(404, 'Không thấy hóa đơn');

  // Áp thay đổi của hóa đơn vào thuê bao khi đã thanh toán.
  function applyPaid(inv, t0) {
    const a = parseJson(inv.apply, {}), t = rowOf(inv.tenant_code), f = {};
    if (a.plan_code) f.plan_code = a.plan_code;
    for (const k of ['extra_regions', 'extra_users', 'extra_partners']) if (a[k] !== undefined) f[k] = a[k];
    if (a.cycle) { ensureSub(inv.tenant_code); pdb.run('UPDATE subscriptions SET cycle = ?, updated_at = CURRENT_TIMESTAMP WHERE tenant_code = ?', a.cycle, inv.tenant_code); }
    if (a.start) {
      let { start, end } = a;
      if (end < t0) { start = t0; end = L.periodEnd(t0, a.cycle || 'month'); }   // trả quá muộn: kỳ mới tính từ hôm nay
      pdb.run('UPDATE subscriptions SET start_date = ? WHERE tenant_code = ?', start, inv.tenant_code);
      f.period_end = end;
    }
    if (a.start && MANAGED.includes(t.status)) f.status = 'active';   // thanh toán kỳ mới -> hoạt động trở lại
    setTenant(inv.tenant_code, f); return f;
  }
  function markPaid(inv, { method, reference, note, by, ip, admin }) {
    if (inv.status !== 'unpaid') fail(409, inv.status === 'paid' ? 'Hóa đơn đã thanh toán' : 'Hóa đơn đã hủy');
    const t0 = L.today();
    const f = pdb.tx(() => {
      pdb.run("UPDATE bill_invoices SET status = 'paid', paid_at = ? WHERE id = ?", new Date().toISOString(), inv.id);
      pdb.run('INSERT INTO bill_payments(invoice_id, tenant_code, amount, method, reference, note, paid_at, recorded_by) VALUES (?,?,?,?,?,?,?,?)',
        inv.id, inv.tenant_code, inv.total, method, reference ?? null, note ?? null, new Date().toISOString(), by);
      return applyPaid(inv, t0);
    });
    audit(admin, ip, 'invoice_paid', inv.tenant_code, { number: inv.number, total: inv.total, method, reference: reference ?? null, note: note ?? null });
    clinicAudit(inv.tenant_code, 'subscription_invoice_paid', { number: inv.number, total: inv.total, method });
    return f;
  }

  // ---------- Hóa đơn dịch vụ SMS theo tháng ----------
  // Số đoạn tin đã gửi / đã nhận (billable_segments của cổng SMS, không tính mô phỏng / lỗi) x đơn giá sms_segment_price, một dòng taxable.
  // Chỉ lập cho tháng đã kết thúc (giờ VN), mỗi phòng khám + tháng một lần (khóa chính bill_sms_invoices), 0 đoạn thì không lập.
  const vnMonth = (t0) => t0.slice(0, 7);
  const prevMonth = (t0) => L.addMonths(vnMonth(t0) + '-01', -1).slice(0, 7);
  const grp = (n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const smsMonthOk = (month, t0) => { if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(String(month || ''))) fail(400, 'Tháng phải dạng YYYY-MM', { field: 'month' }); if (month >= vnMonth(t0)) fail(400, 'Chỉ lập hóa đơn SMS cho tháng đã kết thúc', { field: 'month' }); };
  const vnToday = () => require('./sms/lib').vnParts().day;
  function smsPlan(code, month) {
    const svc = pctx.services?.sms, price = Number(cfg().sms_segment_price) || 0;
    const done = pdb.get('SELECT invoice_id FROM bill_sms_invoices WHERE tenant_code = ? AND month = ?', code, month);
    const segments = svc ? Number(svc.usage({ tenant: code, month }).billable_segments) || 0 : 0;
    const reason = !svc ? 'no_sms' : done ? 'already' : !segments ? 'zero' : !price ? 'no_price' : null;
    return { tenant_code: code, segments, unit_price: price, amount: segments * price, invoice_id: done?.invoice_id ?? null, reason };
  }
  function issueSms(code, month, by, t0) {
    const pl = smsPlan(code, month); if (pl.reason) return { tenant_code: code, skipped: pl.reason };
    const [y, m] = month.split('-'), start = `${month}-01`, end = L.addDays(L.addMonths(start, 1), -1);
    pdb.run('INSERT INTO bill_sms_invoices(tenant_code, month, segments, unit_price, amount, created_by) VALUES (?,?,?,?,?,?)', code, month, pl.segments, pl.unit_price, pl.amount, by);
    try {
      const id = issueInvoice(code, { kind: 'sms', lines: [{ desc: `Dịch vụ SMS tháng ${m}/${y}: ${grp(pl.segments)} đoạn tin`, amount: pl.amount, taxable: true }], period_start: start, period_end: end, by });
      pdb.run('UPDATE bill_sms_invoices SET invoice_id = ? WHERE tenant_code = ? AND month = ?', id, code, month);
      return { tenant_code: code, invoice_id: id, number: invOrFail(id).number, segments: pl.segments, amount: pl.amount };
    } catch (e) { pdb.run('DELETE FROM bill_sms_invoices WHERE tenant_code = ? AND month = ? AND invoice_id IS NULL', code, month); throw e; }
  }
  function issueSmsAll(month, { code, by, t0 }) {
    smsMonthOk(month, t0);
    const list = code ? [rowOf(String(code).toUpperCase())] : tenants.list().filter(t => t.status !== 'closed'), out = { month, issued: [], skipped: [] };
    for (const t of list) {
      // một phòng khám lỗi không làm dừng cả vòng: ghi lại lý do, lập tiếp phòng khám khác
      let r;
      try { r = issueSms(t.code, month, by, t0); }
      catch (e) { if (code) throw e; pctx.log?.('[billing] lập hóa đơn SMS lỗi', t.code, month, e.message); r = { code: t.code, skipped: true, reason: 'error', error: String(e.message).slice(0, 200) }; }
      (r.skipped ? out.skipped : out.issued).push(r);
    }
    return out;
  }
  pr.get('/api/platform/billing/sms', 'sysadmin', (q) => {
    const t0 = vnToday(), month = q.query.month || prevMonth(t0);
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) fail(400, 'Tháng phải dạng YYYY-MM', { field: 'month' });
    const items = tenants.list().filter(t => t.status !== 'closed').map(t => ({ name: t.name, ...smsPlan(t.code, month) }));
    return { month, ended: month < vnMonth(t0), enabled: !!pctx.services?.sms, unit_price: Number(cfg().sms_segment_price) || 0, items,
      total_segments: items.reduce((a, x) => a + x.segments, 0), total_amount: items.filter(x => !x.reason || x.reason === 'already').reduce((a, x) => a + x.amount, 0) };
  });
  pr.post('/api/platform/billing/sms/invoice', 'sysadmin', (q) => {
    const t0 = vnToday(), month = q.body.month || prevMonth(t0);
    const out = issueSmsAll(month, { code: q.body.tenant || null, by: q.admin.username, t0 });
    audit(q.admin, q.ip, 'sms_invoice_issue', q.body.tenant ? String(q.body.tenant).toUpperCase() : null, { month, issued: out.issued.map(x => x.number), skipped: out.skipped.length });
    return out;
  });
  // ---------- Tác vụ hằng ngày ----------
  function statusFor(t, t0, c) {
    const due = dueOf(t); if (!due) return null;
    const d = L.diffDays(t0, due);
    if (d <= 0) return t.plan_code === 'trial' ? 'trial' : 'active';
    if (d <= Number(c.grace_days)) return 'grace';
    return d <= Number(c.readonly_days) ? 'restricted' : 'read_only';
  }
  function runDaily(t0 = L.today()) {
    const c = cfg(), out = { date: t0, status_changes: [], invoices: [], reminders: [] };
    out.terminations = [];
    for (const t of tenants.list()) {
      if (!MANAGED.includes(t.status) || openTermination(t.code)) continue;   // đang chấm dứt: trạng thái do luồng chấm dứt quản
      let to = statusFor(t, t0, c);
      // Báo trước suspension_notice_days ngày bằng văn bản (mock) rồi mới được chuyển chỉ đọc.
      const dueD = dueOf(t), over = dueD ? L.diffDays(t0, dueD) : 0, nd = Number(c.suspension_notice_days);
      if (dueD && over >= Number(c.readonly_days) - nd && over > 0 && !pdb.get('SELECT 1 FROM bill_reminders WHERE tenant_code = ? AND ref = ?', t.code, `readonly:${dueD}`)) {
        const ro = L.addDays(t0, nd);
        pdb.run('INSERT INTO bill_reminders(tenant_code, ref, days_before, due_date, on_date, recipient, message) VALUES (?,?,?,?,?,?,?)', t.code, `readonly:${dueD}`, nd, ro, t0, t.contact_email || t.contact_phone || null,
          `[Báo trước ${nd} ngày] Phòng khám ${t.name} đã quá hạn thanh toán. Từ ${ro} nếu chưa thanh toán sẽ chuyển sang chế độ chỉ đọc. Dữ liệu không bị xóa và vẫn xuất được.`);
        out.reminders.push({ code: t.code, ref: `readonly:${dueD}`, days_before: nd });
      }
      if (to === 'read_only' && t.status !== 'read_only' && !pdb.get('SELECT 1 FROM bill_reminders WHERE tenant_code = ? AND ref = ? AND on_date <= ?', t.code, `readonly:${dueD}`, L.addDays(t0, -nd))) to = 'restricted';
      if (to && to !== t.status) { setTenant(t.code, { status: to }); audit(null, null, 'billing_status', t.code, { from: t.status, to, due: dueOf(t), date: t0 }); out.status_changes.push({ code: t.code, from: t.status, to }); }
      const cur = tenants.rowOf(t.code), s = ensureSub(t.code);
      // Tự lập hóa đơn gia hạn trước hạn invoice_lead_days ngày.
      if (cur.plan_code !== 'trial' && cur.period_end && s.auto_renew && L.diffDays(cur.period_end, t0) <= Number(c.invoice_lead_days)) {
        const start = L.addDays(cur.period_end, 1), plan = planOf(cur.plan_code);
        const dup = pdb.get("SELECT 1 FROM bill_invoices WHERE tenant_code = ? AND kind = 'renewal' AND period_start = ? AND status <> 'void'", t.code, start);
        if (!dup && plan) {
          const end = L.periodEnd(start, s.cycle), lines = Object.values(L.parts(plan, s.cycle, exOf(cur), c)).filter(x => x.amount).map(x => ({ desc: x.desc, amount: x.amount }));
          if (lines.length) { const id = issueInvoice(t.code, { kind: 'renewal', lines, apply: { cycle: s.cycle, start, end }, period_start: start, period_end: end, cycle: s.cycle, plan_code: plan.code, by: 'system' }); out.invoices.push(id); }
        }
      }
      // Nhắc hết dùng thử 7/3/1 ngày.
      if (cur.status === 'trial' && cur.trial_ends_at) remind(cur, `trial:${cur.trial_ends_at}`, cur.trial_ends_at, `Dùng thử của ${cur.name} hết hạn ngày ${cur.trial_ends_at}. Chọn gói để tiếp tục.`, t0, out);
    }
    for (const inv of pdb.all("SELECT * FROM bill_invoices WHERE status = 'unpaid'")) {
      const t = tenants.rowOf(inv.tenant_code); if (!t || t.status === 'closed') continue;
      remind(t, inv.number, inv.due_date, `Hóa đơn thuê bao ${inv.number} (${inv.total.toLocaleString('vi-VN')} ₫) đến hạn ngày ${inv.due_date}.`, t0, out);
    }
    // Đầu tháng: tự lập hóa đơn SMS tháng trước (làm lại mỗi ngày vẫn an toàn: mỗi phòng khám + tháng chỉ một lần).
    try { const sm = issueSmsAll(prevMonth(t0), { by: 'system', t0 }); out.sms_invoices = sm.issued.map(x => x.invoice_id); if (sm.issued.length) audit(null, null, 'sms_invoice_auto', null, { month: sm.month, invoices: sm.issued.map(x => x.number) }); }
    catch (e) { out.sms_invoices = []; pctx.log?.('[billing] tự lập hóa đơn SMS lỗi', e.message); }
    for (const tm of pdb.all("SELECT * FROM bill_terminations WHERE status = 'confirmed'")) { const r = executeTermination(tm, t0, 'system'); if (r.deleted) out.terminations.push(tm.tenant_code); }
    pdb.run("INSERT INTO bill_config(key, value) VALUES ('last_run', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", JSON.stringify({ at: new Date().toISOString(), date: t0 }));
    return out;
  }
  // ---------- Chấm dứt hợp đồng: xuất/bàn giao -> chủ xác nhận -> hết cửa sổ xuất mới xóa dữ liệu + hủy khóa ----------
  const openTermination = (code) => pdb.get("SELECT * FROM bill_terminations WHERE tenant_code = ? AND status IN ('requested', 'export_ready', 'confirmed') ORDER BY id DESC LIMIT 1", code);
  const windowEnd = (tm) => L.addDays(tm.requested_date, tm.window_days);
  const termOut = (tm) => tm && ({ ...tm, manifest: parseJson(tm.manifest, null), window_end: windowEnd(tm) });
  // Xóa chỉ khi: chủ ĐÃ xác nhận đã nhận dữ liệu + hết cửa sổ xuất + không có hợp đồng lưu trữ riêng. Không bao giờ tự xóa khi chưa xác nhận.
  function executeTermination(tm, t0, by, admin, ip) {
    if (tm.status !== 'confirmed') return { deleted: false, reason: 'Chủ phòng khám chưa xác nhận đã nhận dữ liệu' };
    if (t0 < windowEnd(tm)) return { deleted: false, reason: `Chưa hết cửa sổ xuất dữ liệu (đến ${windowEnd(tm)})` };
    if (ensureSub(tm.tenant_code).retention_contract) return { deleted: false, reason: 'Có hợp đồng lưu trữ riêng: không xóa' };
    const row = rowOf(tm.tenant_code), e = tenants.open(tm.tenant_code);
    try { e?.app.db.raw.close(); } catch { /* đã đóng */ }
    setTenant(tm.tenant_code, { status: 'closed', closed_at: new Date().toISOString(), dek_wrapped: 'destroyed:' + new Date().toISOString() });   // hủy khóa mã hóa: dữ liệu còn sót không giải được
    const dataDir = path.dirname(pdb.get("SELECT file FROM pragma_database_list WHERE name = 'main'").file), dbFile = path.resolve(dataDir, row.db_path), dir = path.dirname(dbFile);
    for (const f of [dbFile, dbFile + '-wal', dbFile + '-shm']) fs.rmSync(f, { force: true });
    if (dir !== dataDir && path.basename(path.dirname(dir)) === 'tenants') fs.rmSync(dir, { recursive: true, force: true });
    pdb.run("UPDATE bill_terminations SET status = 'deleted', deleted_at = CURRENT_TIMESTAMP, deleted_by = ? WHERE id = ?", by, tm.id);
    audit(admin ?? null, ip ?? null, 'tenant_data_deleted', tm.tenant_code, { termination: tm.id, by, note: 'Sao lưu tự hết hạn sau platform.backup_retention_days (mặc định 35)' });
    return { deleted: true };
  }
  // ---------- Thỏa thuận xử lý dữ liệu (DPA) ----------
  const dpaDoc = () => DPA.document(String(LG('dpa_version', '2026-12-v1')), { minTerms: LG('dpa_min_terms', Object.keys(DPA.TERMS)), breachHours: LG('processor_breach_notice_hours', 24),
    exportDays: Number(cfg().export_window_days), exportMin: Number(cfg().export_window_days_min), residency: LG('data_residency', 'VN') });
  // true khi chủ phòng khám đã chấp nhận đúng phiên bản hiện hành (hoặc khóa platform.dpa_required_before_data = false).
  const dpaAccepted = (code) => LG('dpa_required_before_data', true) === false || !!pdb.get('SELECT 1 FROM platform_dpa_acceptances WHERE tenant_code = ? AND version = ? LIMIT 1', String(code).toUpperCase(), dpaDoc().version);
  // Phòng khám đọc bản hiện hành qua bill_config (không gọi hàm của nền tảng).
  function publishDpa() {
    const up = 'INSERT INTO bill_config(key, value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value = excluded.value';
    const c = cfg(); for (const k of ['bank_mode', 'bank_bin', 'bank_account', 'bank_account_name', 'vat_note']) pdb.run(up, k, c[k]);   // phòng khám chỉ đọc bill_config
    pdb.run(up, 'dpa_doc', JSON.stringify(dpaDoc()));
    pdb.run(up, 'compliance', JSON.stringify({ data_residency: LG('data_residency', 'VN'), breach_notice_hours: LG('processor_breach_notice_hours', 24) }));
  }
  publishDpa();
  pctx.dpaAccepted = dpaAccepted; tenants.dpaAccepted = dpaAccepted; pctx.dpaDocument = dpaDoc;

  // Mỗi mốc chỉ nhắc một lần: mốc nhỏ nhất (1, 3, 7) còn bao trùm số ngày còn lại.
  function remind(t, ref, due, message, t0, out) {
    const left = L.diffDays(due, t0); if (left < 0) return;
    const n = REMIND.find(x => left <= x); if (!n) return;
    if (pdb.get('SELECT 1 FROM bill_reminders WHERE tenant_code = ? AND ref = ? AND days_before = ?', t.code, ref, n)) return;
    pdb.run('INSERT INTO bill_reminders(tenant_code, ref, days_before, due_date, recipient, message) VALUES (?,?,?,?,?,?)', t.code, ref, n, due, t.contact_email || t.contact_phone || null, `[Nhắc trước ${n} ngày] ${message}`);
    out.reminders.push({ code: t.code, ref, days_before: n });
  }
  let lastDay = null;
  const tick = runtime.leaderOnly(() => { try { const d = L.today(); if (d !== lastDay) { runDaily(d); lastDay = d; } } catch { /* CSDL đã đóng hoặc lỗi tạm: thử lại ở lần sau */ } });   // nhắc / tạo hóa đơn: chỉ tiến trình chủ
  setTimeout(tick, 60e3).unref(); setInterval(tick, 3600e3).unref();

  // ---------- Cấu hình ----------
  pr.get('/api/platform/billing/config', 'sysadmin', () => cfg());
  pr.put('/api/platform/billing/config', 'sysadmin', (q) => {
    const b = q.body, set = {};
    if (b.vat_software_status !== undefined) { if (!['not_subject', 'rate'].includes(b.vat_software_status)) fail(400, 'not_subject hoặc rate', { field: 'vat_software_status' }); set.vat_software_status = b.vat_software_status; }
    if (b.vat_reduction_end_date !== undefined) { if (!L.isDate(b.vat_reduction_end_date)) fail(400, 'Ngày không hợp lệ', { field: 'vat_reduction_end_date' }); set.vat_reduction_end_date = b.vat_reduction_end_date; }
    for (const k of ['vat_other_rate', 'vat_rate_after']) if (b[k] !== undefined) { const n = Number(b[k]); if (!(n >= 0 && n <= 100)) fail(400, 'Thuế suất 0-100%', { field: k }); set[k] = String(n); }
    if (b.vat_rate !== undefined) { const n = Number(b.vat_rate); if (!(n >= 0 && n <= 100)) fail(400, 'Thuế suất 0-100%', { field: 'vat_rate' }); set.vat_rate = String(n); }
    for (const k of INT_KEYS) if (b[k] !== undefined) set[k] = String(int(b[k], k, k.endsWith('_size') ? 1 : 0));
    if (b.bank_bin !== undefined) { if (!/^\d{6}$/.test(String(b.bank_bin))) fail(400, 'BIN ngân hàng gồm 6 số', { field: 'bank_bin' }); set.bank_bin = String(b.bank_bin); }
    if (b.bank_account !== undefined) { if (!/^[A-Za-z0-9]{4,19}$/.test(String(b.bank_account))) fail(400, 'Số tài khoản 4-19 ký tự chữ số', { field: 'bank_account' }); set.bank_account = String(b.bank_account); }
    for (const k of ['bank_account_name', 'vat_note']) if (b[k] !== undefined) set[k] = String(b[k]).slice(0, 300);
    const merged = { ...cfg(), ...set };
    if (Number(merged.readonly_days) <= Number(merged.grace_days)) fail(400, 'Số ngày chuyển chỉ đọc phải lớn hơn số ngày ân hạn', { field: 'readonly_days' });
    if (Number(merged.export_window_days) < Number(merged.export_window_days_min)) fail(400, 'Cửa sổ xuất dữ liệu không được thấp hơn mức tối thiểu ' + merged.export_window_days_min, { field: 'export_window_days' });
    for (const [k, v] of Object.entries(set)) pdb.run('INSERT INTO bill_config(key, value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', k, v);
    publishDpa(); audit(q.admin, q.ip, 'billing_config', null, set); return cfg();
  });

  // ---------- Thuê bao ----------
  pr.get('/api/platform/subscriptions', 'sysadmin', () => tenants.list().filter(t => t.status !== 'closed').map(subOut));
  pr.get('/api/platform/subscriptions/:code', 'sysadmin', (q) => subOut(rowOf(q.params.code)));
  pr.put('/api/platform/subscriptions/:code', 'sysadmin', (q) => {
    const t = rowOf(q.params.code), b = q.body; ensureSub(t.code);
    if (b.cycle !== undefined) { if (!['month', 'year'].includes(b.cycle)) fail(400, 'Chu kỳ phải là month hoặc year', { field: 'cycle' }); pdb.run('UPDATE subscriptions SET cycle = ? WHERE tenant_code = ?', b.cycle, t.code); }
    if (b.start_date !== undefined) { if (!L.isDate(b.start_date)) fail(400, 'Ngày bắt đầu không hợp lệ', { field: 'start_date' }); pdb.run('UPDATE subscriptions SET start_date = ? WHERE tenant_code = ?', b.start_date, t.code); }
    if (b.auto_renew !== undefined) pdb.run('UPDATE subscriptions SET auto_renew = ? WHERE tenant_code = ?', b.auto_renew ? 1 : 0, t.code);
    if (b.end_date !== undefined) { if (!L.isDate(b.end_date)) fail(400, 'Ngày kết thúc không hợp lệ', { field: 'end_date' }); setTenant(t.code, t.plan_code === 'trial' ? { trial_ends_at: b.end_date } : { period_end: b.end_date }); }
    if (b.retention_contract !== undefined) pdb.run('UPDATE subscriptions SET retention_contract = ? WHERE tenant_code = ?', b.retention_contract ? 1 : 0, t.code);
    if (b.note !== undefined) pdb.run('UPDATE subscriptions SET note = ? WHERE tenant_code = ?', String(b.note || '').slice(0, 300) || null, t.code);
    audit(q.admin, q.ip, 'subscription_edit', t.code, b); return subOut(rowOf(t.code));
  });
  pr.get('/api/platform/subscriptions/:code/quote', 'sysadmin', (q) => {
    const b = { ...q.query }; for (const k of ['extra_regions', 'extra_users', 'extra_partners']) if (b[k] !== undefined) b[k] = Number(b[k]);
    const qt = quote(q.params.code, b);
    if (b.voucher_code && String(b.voucher_code).trim()) {
      const ev = V.evaluateVoucher(pdb, b.voucher_code, { subtotal: qt.subtotal, planCode: qt.apply.plan_code, today: L.today() });
      if (!ev.ok) return { ...qt, voucher_error: ev.error };
      const finalTotal = Math.max(0, qt.subtotal - ev.discount);
      return {
        ...qt,
        lines: [...qt.lines, { desc: `Giảm giá voucher ${ev.code}`, amount: -ev.discount }],
        voucher_code: ev.code,
        discount_amount: ev.discount,
        total_after_voucher: finalTotal,
        clamped_to_zero: ev.clamped_to_zero,
      };
    }
    return qt;
  });
  // Đổi gói/mua thêm/gia hạn. Có phí thì lập hóa đơn và áp khi thanh toán; không phí (hoặc voucher giảm về 0đ) thì áp ngay.
  function change(code, b, by, admin, ip) {
    const qt = quote(code, b);
    if (qt.subtotal > 0) {
      const id = issueInvoice(code, { kind: qt.mode === 'new' ? 'new' : 'upgrade', lines: qt.lines, apply: qt.apply, period_start: qt.period_start, period_end: qt.period_end, cycle: qt.cycle, plan_code: qt.apply.plan_code, by, voucher_code: b.voucher_code });
      const inv = invOut(invOrFail(id), true);
      audit(admin, ip, 'subscription_change', code, { invoice: id, mode: qt.mode, subtotal: qt.subtotal, voucher_code: inv.voucher_code || null, total: inv.total, apply: qt.apply });
      return { quote: qt, invoice: inv };
    }
    const f = {}; for (const k of ['plan_code', 'extra_regions', 'extra_users', 'extra_partners']) f[k] = qt.apply[k];
    setTenant(code, f); audit(admin, ip, 'subscription_change', code, { mode: qt.mode, free: true, apply: qt.apply }); return { quote: qt, invoice: null };
  }
  pr.post('/api/platform/subscriptions/:code/change', 'sysadmin', (q) => { const t = rowOf(q.params.code); return change(t.code, q.body, q.admin.username, q.admin, q.ip); });
  pr.post('/api/platform/subscriptions/:code/renew', 'sysadmin', (q) => {
    const t = rowOf(q.params.code), s = ensureSub(t.code), plan = planOf(t.plan_code), c = cfg();
    if (t.plan_code === 'trial' || !t.period_end) fail(400, 'Phòng khám chưa có kỳ trả phí: dùng "đổi gói" để lập hóa đơn kỳ đầu');
    const start = L.addDays(t.period_end, 1), end = L.periodEnd(start, s.cycle);
    if (pdb.get("SELECT 1 FROM bill_invoices WHERE tenant_code = ? AND kind = 'renewal' AND period_start = ? AND status <> 'void'", t.code, start)) fail(409, 'Đã có hóa đơn gia hạn kỳ này');
    const lines = Object.values(L.parts(plan, s.cycle, exOf(t), c)).filter(x => x.amount).map(x => ({ desc: x.desc, amount: x.amount }));
    if (!lines.length) fail(400, 'Gói miễn phí, không có hóa đơn');
    const id = issueInvoice(t.code, { kind: 'renewal', lines, apply: { cycle: s.cycle, start, end }, period_start: start, period_end: end, cycle: s.cycle, plan_code: plan.code, by: q.admin.username, voucher_code: q.body.voucher_code });
    audit(q.admin, q.ip, 'invoice_issue', t.code, { invoice: id }); return invOut(invOrFail(id), true);
  });

  // ---------- Mã giảm giá (Voucher) của nền tảng ----------
  const voucherFields = (b, create) => {
    const sets = {};
    if (b.name !== undefined || create) {
      const n = String(b.name ?? '').trim();
      if (!n || n.length > 100) fail(400, 'Tên voucher từ 1 đến 100 ký tự', { field: 'name' });
      sets.name = n;
    }
    if (b.kind !== undefined || create) {
      const k = b.kind === 'fixed' ? 'fixed' : 'percent';
      sets.kind = k;
    }
    if (b.value !== undefined || create) {
      const v = int(b.value, 'value', 1);
      const kind = sets.kind ?? b.kind ?? 'percent';
      if (kind === 'percent' && v > 100) fail(400, 'Voucher phần trăm tối đa 100%', { field: 'value' });
      sets.value = v;
    }
    for (const k of ['max_discount', 'max_uses']) if (b[k] !== undefined) {
      sets[k] = (b[k] === null || b[k] === '') ? null : int(b[k], k, 1);
    }
    if (b.min_order !== undefined) sets.min_order = (b.min_order === null || b.min_order === '') ? 0 : int(b.min_order, 'min_order', 0);
    if (b.plan_codes !== undefined) {
      const arr = Array.isArray(b.plan_codes) ? b.plan_codes.map(x => String(x).trim()).filter(Boolean) : String(b.plan_codes || '').split(',').map(x => x.trim()).filter(Boolean);
      sets.plan_codes = JSON.stringify([...new Set(arr)]);
    }
    for (const k of ['valid_from', 'valid_to']) if (b[k] !== undefined) {
      if (b[k] === null || b[k] === '') sets[k] = null;
      else { if (!L.isDate(b[k])) fail(400, 'Ngày không hợp lệ (YYYY-MM-DD)', { field: k }); sets[k] = b[k]; }
    }
    if (b.active !== undefined) sets.active = b.active ? 1 : 0;
    return sets;
  };
  pr.get('/api/platform/vouchers', 'sysadmin', () => pdb.all('SELECT * FROM bill_vouchers ORDER BY id DESC').map(V.shapeVoucher));
  pr.post('/api/platform/vouchers', 'sysadmin', (q) => {
    const code = V.normalizeCode(q.body.code);
    if (!V.VOUCHER_CODE_RE.test(code)) fail(400, 'Mã voucher 2-30 ký tự: chữ in hoa, số, - hoặc _', { field: 'code' });
    if (pdb.get('SELECT 1 FROM bill_vouchers WHERE code = ?', code)) fail(409, 'Mã voucher đã tồn tại', { field: 'code' });
    const sets = voucherFields(q.body, true);
    const cols = ['code', ...Object.keys(sets), 'created_by'];
    const id = pdb.run(`INSERT INTO bill_vouchers(${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`, code, ...Object.values(sets), q.admin.username).id;
    audit(q.admin, q.ip, 'voucher_create', null, { code, ...sets });
    return V.shapeVoucher(pdb.get('SELECT * FROM bill_vouchers WHERE id = ?', id));
  });
  pr.put('/api/platform/vouchers/:id', 'sysadmin', (q) => {
    const row = pdb.get('SELECT * FROM bill_vouchers WHERE id = ?', Number(q.params.id)) || fail(404, 'Không thấy voucher');
    const sets = voucherFields(q.body, false);
    const ks = Object.keys(sets);
    if (ks.length) pdb.run(`UPDATE bill_vouchers SET ${ks.map(k => k + ' = ?').join(', ')} WHERE id = ?`, ...ks.map(k => sets[k]), row.id);
    audit(q.admin, q.ip, 'voucher_update', null, { id: row.id, code: row.code, ...sets });
    return V.shapeVoucher(pdb.get('SELECT * FROM bill_vouchers WHERE id = ?', row.id));
  });
  pr.del('/api/platform/vouchers/:id', 'sysadmin', (q) => {
    const row = pdb.get('SELECT * FROM bill_vouchers WHERE id = ?', Number(q.params.id)) || fail(404, 'Không thấy voucher');
    if (row.used_count > 0) fail(409, 'Voucher đã có lượt dùng — hãy tạm khóa thay vì xóa');
    pdb.run('DELETE FROM bill_vouchers WHERE id = ?', row.id);
    audit(q.admin, q.ip, 'voucher_delete', null, { id: row.id, code: row.code });
    return { ok: true };
  });

  // ---------- Hóa đơn / thanh toán ----------
  pr.get('/api/platform/invoices', 'sysadmin', (q) => {
    const w = [], p = [];
    if (q.query.tenant) { w.push('tenant_code = ?'); p.push(String(q.query.tenant).toUpperCase()); }
    if (q.query.status === 'overdue') { w.push("status = 'unpaid' AND due_date < ?"); p.push(L.today()); } else if (q.query.status) { w.push('status = ?'); p.push(q.query.status); }
    return pdb.all(`SELECT * FROM bill_invoices ${w.length ? 'WHERE ' + w.join(' AND ') : ''} ORDER BY id DESC LIMIT 500`, ...p).map(r => invOut(r, false));
  });
  pr.get('/api/platform/invoices/:id', 'sysadmin', (q) => ({ ...invOut(invOrFail(q.params.id), true), payments: pdb.all('SELECT * FROM bill_payments WHERE invoice_id = ? ORDER BY id', Number(q.params.id)) }));
  // Đánh dấu đã thu tay (tiền mặt/chuyển khoản đã đối chiếu): bắt buộc ghi tham chiếu, có nhật ký.
  pr.post('/api/platform/invoices/:id/pay', 'sysadmin', (q) => {
    const inv = invOrFail(q.params.id), ref = String(q.body.reference || '').trim();
    if (ref.length < 3) fail(400, 'Ghi mã giao dịch/chứng từ đã đối chiếu (bắt buộc)', { field: 'reference' });
    markPaid(inv, { method: q.body.method === 'bank_transfer' ? 'bank_transfer' : 'manual', reference: ref.slice(0, 100), note: String(q.body.note || '').slice(0, 300) || null, by: q.admin.username, ip: q.ip, admin: q.admin });
    return { ok: true, invoice: invOut(invOrFail(inv.id), false) };
  });
  // Mô phỏng thông báo của ngân hàng (webhook thật cần đăng ký dịch vụ ngân hàng/cổng thanh toán): khớp theo nội dung + số tiền.
  pr.post('/api/platform/billing/bank-notify', 'sysadmin', (q) => {
    const content = String(q.body.content || '').replace(/[^A-Za-z0-9]/g, '').toUpperCase(), amount = Number(q.body.amount);
    const inv = pdb.all("SELECT * FROM bill_invoices WHERE status = 'unpaid'").find(i => content.includes(i.number.replace(/-/g, '')));
    if (!inv) fail(404, 'Không khớp hóa đơn nào theo nội dung chuyển khoản');
    if (amount !== inv.total) fail(409, `Số tiền ${amount} không khớp hóa đơn (${inv.total})`);
    markPaid(inv, { method: 'bank_transfer', reference: String(q.body.reference || 'MOCK-BANK').slice(0, 100), note: 'Thông báo ngân hàng (mô phỏng)', by: 'bank-mock', ip: q.ip, admin: q.admin });
    return { ok: true, number: inv.number };
  });
  pr.post('/api/platform/invoices/:id/void', 'sysadmin', (q) => {
    const inv = invOrFail(q.params.id);
    if (inv.status !== 'unpaid') fail(409, 'Chỉ hủy được hóa đơn chưa thanh toán');
    if (String(q.body.reason || '').trim().length < 5) fail(400, 'Ghi lý do hủy (bắt buộc)', { field: 'reason' });
    pdb.run("UPDATE bill_invoices SET status = 'void', void_reason = ? WHERE id = ?", String(q.body.reason).slice(0, 300), inv.id);
    audit(q.admin, q.ip, 'invoice_void', inv.tenant_code, { number: inv.number, reason: q.body.reason }); return { ok: true };
  });

  // ---------- Yêu cầu của chủ phòng khám ----------
  pr.get('/api/platform/billing/requests', 'sysadmin', (q) => pdb.all(`SELECT * FROM bill_requests ${q.query.status ? 'WHERE status = ?' : ''} ORDER BY id DESC LIMIT 200`, ...(q.query.status ? [q.query.status] : []))
    .map(r => ({ ...r, payload: parseJson(r.payload, {}) })));
  pr.post('/api/platform/billing/requests/:id/resolve', 'sysadmin', (q) => {
    const r = pdb.get('SELECT * FROM bill_requests WHERE id = ?', Number(q.params.id)); if (!r) fail(404, 'Không thấy yêu cầu');
    if (r.status !== 'open') fail(409, 'Yêu cầu đã xử lý');
    const action = q.body.action === 'reject' ? 'reject' : 'approve', note = String(q.body.note || '').slice(0, 300) || null;
    let res = { invoice: null };
    if (action === 'approve') res = change(r.tenant_code, parseJson(r.payload, {}), q.admin.username, q.admin, q.ip);
    pdb.run('UPDATE bill_requests SET status = ?, handled_by = ?, handled_note = ?, invoice_id = ?, handled_at = CURRENT_TIMESTAMP WHERE id = ?', action === 'approve' ? 'done' : 'rejected', q.admin.username, note, res.invoice?.id ?? null, r.id);
    audit(q.admin, q.ip, 'billing_request_' + action, r.tenant_code, { request: r.id, note }); return { ok: true, invoice: res.invoice };
  });
  pr.get('/api/platform/billing/reminders', 'sysadmin', () => pdb.all('SELECT * FROM bill_reminders ORDER BY id DESC LIMIT 200'));
  pr.post('/api/platform/billing/run', 'sysadmin', (q) => {
    const d = q.body.today ?? L.today(); if (!L.isDate(d)) fail(400, 'Ngày không hợp lệ', { field: 'today' });
    const out = runDaily(d); audit(q.admin, q.ip, 'billing_run', null, { date: d, changes: out.status_changes.length, invoices: out.invoices.length, reminders: out.reminders.length }); return out;
  });

  // ---------- Báo cáo doanh thu ----------
  function report(t0 = L.today()) {
    const c = cfg(), live = ['active', 'grace', 'restricted', 'read_only'], byPlan = {}, byStatus = {}, zero = {};
    let mrr = 0;
    for (const t of tenants.list()) {
      if (t.status === 'closed') continue;
      byStatus[t.status] = (byStatus[t.status] || 0) + 1;
      const plan = planOf(t.plan_code); if (!plan) continue;
      const row = (byPlan[plan.code] ??= { plan_code: plan.code, plan_name: plan.name, tenants: 0, mrr: 0 }); row.tenants++;
      if (live.includes(t.status) && t.plan_code !== 'trial') {
        const m = L.monthly(plan, ensureSub(t.code).cycle, exOf(t), c); row.mrr += m; mrr += m;
        // Phòng khám trả phí mà tính ra 0 ₫ (gói bị để giá 0): báo cho admin, không lặng lẽ cộng 0.
        if (m === 0) (zero[plan.code] ??= { plan_code: plan.code, plan_name: plan.name, tenants: 0 }).tenants++;
      }
    }
    const month = t0.slice(0, 7);
    const overdue = pdb.all("SELECT number, tenant_code, total, due_date FROM bill_invoices WHERE status = 'unpaid' AND due_date < ? ORDER BY due_date", t0).map(x => ({ ...x, days: L.diffDays(t0, x.due_date) }));
    return { date: t0, mrr, arr: mrr * 12, by_plan: Object.values(byPlan), by_status: byStatus, zero_price: Object.values(zero),
      overdue: { count: overdue.length, total: overdue.reduce((a, x) => a + x.total, 0), items: overdue },
      month: { month, invoiced: pdb.get("SELECT COALESCE(SUM(total), 0) n FROM bill_invoices WHERE status <> 'void' AND substr(issue_date, 1, 7) = ?", month).n,
        collected: pdb.get('SELECT COALESCE(SUM(amount), 0) n FROM bill_payments WHERE substr(paid_at, 1, 7) = ?', month).n },
      vat: { rate: Number(c.vat_rate), note: c.vat_note } };
  }
  pr.get('/api/platform/billing/report', 'sysadmin', (q) => { if (q.query.date && !L.isDate(q.query.date)) fail(400, 'Ngày không hợp lệ'); return report(q.query.date || L.today()); });
  // Xuất CSV: router nền tảng chỉ trả JSON nên trả { filename, csv } để trình duyệt tự tải xuống.
  pr.get('/api/platform/billing/export', 'sysadmin', (q) => {
    const type = q.query.type || 'invoices', stamp = L.today();
    if (type === 'invoices') return { filename: `hoa-don-thue-bao-${stamp}.csv`, csv: L.csv(['Số', 'Phòng khám', 'Loại', 'Kỳ từ', 'Kỳ đến', 'Chưa VAT', 'VAT', 'Tổng', 'Trạng thái', 'Ngày lập', 'Hạn', 'Ngày thu'],
      pdb.all('SELECT * FROM bill_invoices ORDER BY id').map(i => [i.number, i.tenant_code, i.kind, i.period_start, i.period_end, i.subtotal, i.vat_amount, i.total, i.status, i.issue_date, i.due_date, i.paid_at])) };
    if (type === 'payments') return { filename: `thanh-toan-${stamp}.csv`, csv: L.csv(['Phòng khám', 'Hóa đơn', 'Số tiền', 'Hình thức', 'Tham chiếu', 'Ngày thu', 'Người ghi'],
      pdb.all('SELECT p.*, i.number FROM bill_payments p JOIN bill_invoices i ON i.id = p.invoice_id ORDER BY p.id').map(p => [p.tenant_code, p.number, p.amount, p.method, p.reference, p.paid_at, p.recorded_by])) };
    if (type === 'subscriptions') return { filename: `thue-bao-${stamp}.csv`, csv: L.csv(['Mã', 'Phòng khám', 'Trạng thái', 'Gói', 'Chu kỳ', 'Bắt đầu', 'Hết hạn', 'Thêm KV', 'Thêm TK', 'Thêm đối tác', 'MRR'],
      tenants.list().filter(t => t.status !== 'closed').map(subOut).map(s => [s.tenant_code, s.tenant_name, s.status, s.plan_code, s.cycle, s.start_date, s.end_date, s.extra_regions, s.extra_users, s.extra_partners, s.mrr])) };
    if (type === 'revenue') { const r = report(); return { filename: `doanh-thu-${stamp}.csv`, csv: L.csv(['Gói', 'Số phòng khám', 'MRR'], [...r.by_plan.map(x => [x.plan_name, x.tenants, x.mrr]), ['TỔNG MRR', '', r.mrr], ['ARR', '', r.arr]]) }; }
    return fail(400, 'type: invoices | payments | subscriptions | revenue');
  }, { maxBody: 1e3 });

  // Hóa đơn dịch vụ lẻ: dòng taxable (SMS, thanh toán, lưu trữ riêng, đào tạo) chịu thuế theo ngày lập hóa đơn.
  pr.post('/api/platform/tenants/:code/invoice', 'sysadmin', (q) => {
    const t = rowOf(q.params.code), raw = Array.isArray(q.body.lines) ? q.body.lines : [];
    if (!raw.length || raw.length > 20) fail(400, 'Cần 1-20 dòng', { field: 'lines' });
    const lines = raw.map(x => { const amount = Number(x.amount), desc = String(x.desc || '').trim().slice(0, 200); if (!desc || !Number.isInteger(amount) || amount <= 0) fail(400, 'Mỗi dòng cần mô tả và số tiền nguyên dương', { field: 'lines' }); return { desc, amount, taxable: !!x.taxable }; });
    const id = issueInvoice(t.code, { kind: 'service', lines, by: q.admin.username });
    audit(q.admin, q.ip, 'invoice_issue', t.code, { invoice: id, service: true }); return invOut(invOrFail(id), true);
  });

  // ---------- Chấm dứt hợp đồng ----------
  pr.get('/api/platform/terminations', 'sysadmin', () => pdb.all('SELECT * FROM bill_terminations ORDER BY id DESC LIMIT 100').map(termOut));
  pr.post('/api/platform/tenants/:code/termination', 'sysadmin', (q) => {
    const t = rowOf(q.params.code), c = cfg();
    if (t.status === 'closed') fail(409, 'Phòng khám đã chấm dứt');
    if (openTermination(t.code)) fail(409, 'Đã có yêu cầu chấm dứt đang xử lý');
    if (String(q.body.reason || '').trim().length < 5) fail(400, 'Ghi lý do chấm dứt', { field: 'reason' });
    const w = q.body.window_days === undefined || q.body.window_days === null || q.body.window_days === '' ? Number(c.export_window_days) : Number(q.body.window_days);
    if (!Number.isInteger(w) || w < Number(c.export_window_days_min)) fail(400, `Cửa sổ xuất dữ liệu tối thiểu ${c.export_window_days_min} ngày`, { field: 'window_days' });
    const id = pdb.run('INSERT INTO bill_terminations(tenant_code, reason, requested_by, requested_date, window_days) VALUES (?,?,?,?,?)', t.code, String(q.body.reason).slice(0, 300), q.admin.username, L.today(), w).id;
    setTenant(t.code, { status: 'read_only' });   // chỉ đọc và xuất trong cửa sổ xuất
    audit(q.admin, q.ip, 'termination_request', t.code, { id, window_days: w, reason: q.body.reason }); clinicAudit(t.code, 'subscription_termination_requested', { window_days: w });
    return termOut(pdb.get('SELECT * FROM bill_terminations WHERE id = ?', id));
  });
  pr.post('/api/platform/tenants/:code/termination/cancel', 'sysadmin', (q) => {
    const tm = openTermination(rowOf(q.params.code).code); if (!tm) fail(404, 'Không có yêu cầu chấm dứt đang xử lý');
    pdb.run("UPDATE bill_terminations SET status = 'cancelled', cancelled_at = CURRENT_TIMESTAMP WHERE id = ?", tm.id);
    setTenant(tm.tenant_code, { status: 'active' }); runDaily(L.today());   // tác vụ hằng ngày tính lại trạng thái theo hạn thanh toán
    audit(q.admin, q.ip, 'termination_cancel', tm.tenant_code, { id: tm.id }); return { ok: true };
  });
  pr.post('/api/platform/tenants/:code/termination/execute', 'sysadmin', (q) => {
    const tm = openTermination(rowOf(q.params.code).code); if (!tm) fail(404, 'Không có yêu cầu chấm dứt đang xử lý');
    const d = q.body.today ?? L.today(); if (!L.isDate(d)) fail(400, 'Ngày không hợp lệ', { field: 'today' });
    const r = executeTermination(tm, d, q.admin.username, q.admin, q.ip);
    if (!r.deleted) fail(409, r.reason); return { ok: true };
  });

  // ---------- DPA ----------
  const compliance = () => ({ data_residency: LG('data_residency', 'VN'), breach_notice_hours: LG('processor_breach_notice_hours', 24), export_always_allowed: LG('export_always_allowed', true), dpa_required_before_data: LG('dpa_required_before_data', true) });
  pr.get('/api/platform/dpa', 'sysadmin', () => ({ document: dpaDoc(), compliance: compliance(), tenants: tenants.list().filter(t => t.status !== 'closed').map(t => ({ code: t.code, name: t.name, accepted: dpaAccepted(t.code),
    last: pdb.get('SELECT version, accepted_at, accepted_by FROM platform_dpa_acceptances WHERE tenant_code = ? ORDER BY id DESC LIMIT 1', t.code) || null })) }));
  pr.get('/api/platform/tenants/:code/dpa', 'sysadmin', (q) => ({ accepted: dpaAccepted(rowOf(q.params.code).code), current_version: dpaDoc().version,
    acceptances: pdb.all('SELECT * FROM platform_dpa_acceptances WHERE tenant_code = ? ORDER BY id DESC LIMIT 20', rowOf(q.params.code).code) }));
  pr.get('/api/platform/tenants/:code/termination', 'sysadmin', (q) => termOut(pdb.get('SELECT * FROM bill_terminations WHERE tenant_code = ? ORDER BY id DESC LIMIT 1', rowOf(q.params.code).code)) || null);

  // ---------- Truy cập hỗ trợ (chủ cấp quyền ở modules/subscription.js; admin hệ thống xem khi quyền còn hạn) ----------
  const grantOut = (g) => ({ ...g, active: !g.revoked_at && g.expires_at > new Date().toISOString() });
  pr.get('/api/platform/tenants/:code/support', 'sysadmin', (q) => pdb.all('SELECT * FROM support_grants WHERE tenant_code = ? ORDER BY id DESC LIMIT 50', rowOf(q.params.code).code).map(grantOut));
  pr.get('/api/platform/tenants/:code/support/view', 'sysadmin', (q) => {
    const t = rowOf(q.params.code);
    const g = pdb.get("SELECT * FROM support_grants WHERE tenant_code = ? AND revoked_at IS NULL AND expires_at > ? AND scope = 'config' ORDER BY expires_at DESC LIMIT 1", t.code, new Date().toISOString());
    if (!g) { audit(q.admin, q.ip, 'support_view_denied', t.code, null); fail(403, 'Chủ phòng khám chưa cấp quyền hỗ trợ còn hạn'); }
    const data = tenants.withTenantDb(t.code, (db) => {
      const out = {
        settings: db.all('SELECT key, value FROM settings ORDER BY key').map(s => ({ key: s.key, value: SECRET_KEY.test(s.key) ? '***' : s.value })),
        branches: db.all('SELECT id, code, name, address, active, region_id FROM branches ORDER BY id'),
        regions: db.all('SELECT id, code, name, active FROM regions ORDER BY id'),
        // Không trả mật khẩu, 2FA. Nhật ký chỉ gồm thời điểm, người, hành động, đối tượng (không có nội dung chi tiết, không mã bản ghi).
        users: db.all('SELECT id, username, full_name, roles, kind, partner_type, branch_id, active, expires_at, created_at FROM users ORDER BY id'),
        audit: db.all('SELECT at, username, action, entity FROM audit_log ORDER BY id DESC LIMIT 200'),
      };
      db.run('INSERT INTO audit_log(action, entity, entity_id, detail) VALUES (?,?,?,?)', 'platform_support_view', 'support_grant', String(g.id), JSON.stringify({ admin: q.admin.username, scope: g.scope }));
      return out;
    });
    pdb.run('UPDATE support_grants SET used_by = ?, used_at = ? WHERE id = ?', q.admin.id, new Date().toISOString(), g.id);
    audit(q.admin, q.ip, 'support_view', t.code, { grant: g.id });
    return { grant: grantOut(g), tenant: { code: t.code, name: t.name, status: t.status, plan_code: t.plan_code }, ...data };
  });
}

// Cho lõi nối vào: require('../platform/modules/billing').dpaAcceptedIn(platformDb, code) (hoặc ctx.platform.db). Cùng logic với tenants.dpaAccepted(code).
function dpaAcceptedIn(pdb, code) {
  return LG('dpa_required_before_data', true) === false || !!pdb.get('SELECT 1 FROM platform_dpa_acceptances WHERE tenant_code = ? AND version = ? LIMIT 1', String(code).toUpperCase(), String(LG('dpa_version', '2026-12-v1')));
}
module.exports = { migrate, routes, DEFAULT_CFG, dpaAcceptedIn };
