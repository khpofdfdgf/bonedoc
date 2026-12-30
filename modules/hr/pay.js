// Lương: thành phần lương, hoa hồng, thưởng / trừ thưởng chuyên cần, tạm ứng, bảo hiểm, quyết toán thuế năm (NS-13 đến NS-18).
// Không có khoản "phạt tiền" trừ vào lương (BLLĐ 2019 Điều 127): vi phạm chỉ làm giảm thưởng chuyên cần (thành phần kind = 'attendance_bonus').
const calc = require('./calc');
const APPROVE = ['perm:hr.adjust.approve'];
const COMPONENT_KINDS = ['earning', 'deduction', 'attendance_bonus'];   // cộng thêm | khấu trừ sau thuế | thưởng chuyên cần (giảm khi vi phạm)

module.exports = {
  migrate(db) {
    db.exec(`
    CREATE TABLE IF NOT EXISTS hr_pay_components(
      id INTEGER PRIMARY KEY, code TEXT NOT NULL UNIQUE, name TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'earning',   -- earning (cộng) | deduction (trừ sau thuế) | attendance_bonus (thưởng chuyên cần)
      taxable INTEGER DEFAULT 1, tax_exempt_max INTEGER, active INTEGER DEFAULT 1, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE IF NOT EXISTS hr_emp_components(
      id INTEGER PRIMARY KEY, employee_id INTEGER NOT NULL REFERENCES hr_employees(id), component_id INTEGER NOT NULL REFERENCES hr_pay_components(id),
      amount INTEGER NOT NULL, from_date TEXT NOT NULL, to_date TEXT, note TEXT, by_user INTEGER, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE IF NOT EXISTS hr_penalty_rules(
      id INTEGER PRIMARY KEY, name TEXT NOT NULL, from_min INTEGER NOT NULL, to_min INTEGER, amount INTEGER NOT NULL, active INTEGER DEFAULT 1);   -- mức trừ THƯỞNG CHUYÊN CẦN mỗi lần đi trễ (không phải phạt tiền)
    CREATE TABLE IF NOT EXISTS hr_advances(
      id INTEGER PRIMARY KEY, employee_id INTEGER NOT NULL REFERENCES hr_employees(id), amount INTEGER NOT NULL, installments INTEGER DEFAULT 1, reason TEXT,
      status TEXT DEFAULT 'pending',   -- pending | approved | rejected | paid | cancelled
      requested_by INTEGER, decided_by INTEGER, decided_at TEXT, paid_by INTEGER, paid_at TEXT, repaid INTEGER DEFAULT 0, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE IF NOT EXISTS hr_advance_repay(
      id INTEGER PRIMARY KEY, advance_id INTEGER NOT NULL REFERENCES hr_advances(id), period_id INTEGER NOT NULL REFERENCES hr_pay_periods(id), amount INTEGER NOT NULL,
      UNIQUE(advance_id, period_id));
    CREATE TABLE IF NOT EXISTS hr_commission_splits(
      id INTEGER PRIMARY KEY, visit_service_id INTEGER NOT NULL, user_id INTEGER NOT NULL, pct REAL NOT NULL, UNIQUE(visit_service_id, user_id));
    `);
    const addCol = (t, c, def) => { if (!db.all(`PRAGMA table_info(${t})`).some(x => x.name === c)) db.exec(`ALTER TABLE ${t} ADD COLUMN ${c} ${def}`); };
    addCol('hr_commission_rules', 'type', "TEXT DEFAULT 'percent'");   // percent | fixed | tiered
    addCol('hr_commission_rules', 'fixed_amount', 'INTEGER');
    addCol('hr_commission_rules', 'tiers_json', 'TEXT');
    addCol('hr_commission_rules', 'role', "TEXT DEFAULT 'orderer'");   // orderer: người chỉ định (cũ) | performer: người thực hiện (người nhập kết quả, vd. KTV)
    addCol('hr_commission_rules', 'service_id', 'INTEGER');            // áp dụng riêng một dịch vụ / gói (thắng quy tắc nhóm và quy tắc chung)
    addCol('hr_commission_rules', 'staff_role', 'TEXT');               // chỉ nhân viên có vai trò này (vd. technician); trống = mọi người
    addCol('hr_commission_rules', 'min_total', 'INTEGER');             // ngưỡng: tổng giá trị trong kỳ chưa đạt thì không có hoa hồng
    for (const [c, d] of [['decided_by', 'INTEGER'], ['decided_at', 'TEXT'], ['decision_note', 'TEXT'], ['revoked_by', 'INTEGER'], ['revoked_at', 'TEXT'], ['revoke_reason', 'TEXT']]) addCol('hr_adjustments', c, d);
    // Bỏ "phạt tiền": khoản phạt cũ chưa chốt kỳ thành khoản trừ thưởng chuyên cần (phiếu lương đã chốt giữ nguyên lịch sử).
    db.run("UPDATE hr_adjustments SET kind = 'attendance_cut' WHERE kind = 'penalty'");
  },

  routes(r, ctx, H) {
    const { db, fail } = ctx;
    const { HR, VIEW, PAY, empOf, myEmp, priv, today, addDays, addMonths, eachDay, daysBetween, isDate, esc, money, csvCell, lk } = H;
    const hasTable = (n) => !!db.get("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?", n);
    const csv = (rows, name, q) => q.file('\uFEFF' + rows.map(x => x.map(csvCell).join(',')).join('\r\n') + '\r\n', 'text/csv; charset=utf-8', name);
    const periodOfMonth = (m) => db.get('SELECT * FROM hr_pay_periods WHERE month = ?', m);

    // ================= NS-13 Thành phần lương =================
    r.get('/api/hr/pay-components', PAY, () => db.all('SELECT * FROM hr_pay_components ORDER BY kind, name'));
    r.post('/api/hr/pay-components', PAY, (q) => {
      const b = q.body; if (!String(b.name || '').trim()) fail(400, 'Thiếu tên thành phần');
      const code = String(b.code || b.name).trim().toUpperCase().replace(/[^A-Z0-9]+/g, '_').slice(0, 30);
      if (db.get('SELECT 1 FROM hr_pay_components WHERE code = ?', code)) fail(409, 'Mã thành phần đã tồn tại');
      if (!COMPONENT_KINDS.includes(b.kind || 'earning')) fail(400, 'Loại phải là earning, deduction hoặc attendance_bonus');
      const { id } = db.run('INSERT INTO hr_pay_components(code, name, kind, taxable, tax_exempt_max) VALUES (?,?,?,?,?)', code, b.name.trim(), b.kind || 'earning', b.taxable === false ? 0 : 1, b.tax_exempt_max ?? null);
      q.audit('create', 'hr_pay_component', id); return { id, code };
    });
    r.put('/api/hr/pay-components/:id', PAY, (q) => {
      const c = db.get('SELECT * FROM hr_pay_components WHERE id = ?', Number(q.params.id)) || fail(404, 'Không thấy thành phần'), b = { ...c, ...q.body };
      db.run('UPDATE hr_pay_components SET name = ?, taxable = ?, tax_exempt_max = ?, active = ? WHERE id = ?', b.name, b.taxable ? 1 : 0, b.tax_exempt_max ?? null, b.active ? 1 : 0, c.id);
      q.audit('update', 'hr_pay_component', c.id, q.body); return { ok: true };
    });
    r.get('/api/hr/employees/:id/components', PAY, (q) => db.all(`SELECT ec.*, pc.code, pc.name, pc.kind FROM hr_emp_components ec JOIN hr_pay_components pc ON pc.id = ec.component_id
      WHERE ec.employee_id = ? ORDER BY ec.from_date DESC, ec.id DESC`, Number(q.params.id)));
    // Gán/đổi mức: mức cũ tự đóng vào ngày trước ngày hiệu lực mới (giữ lịch sử).
    r.post('/api/hr/employees/:id/components', PAY, (q) => {
      const e = empOf(Number(q.params.id)), b = q.body;
      const c = db.get('SELECT * FROM hr_pay_components WHERE id = ? AND active = 1', Number(b.component_id)) || fail(400, 'Thành phần lương không tồn tại hoặc đã ngừng');
      const amount = Number(b.amount); if (!Number.isInteger(amount) || amount < 0) fail(400, 'Số tiền không hợp lệ');
      if (!isDate(b.from_date)) fail(400, 'Cần ngày hiệu lực');
      const lockedTo = db.get(`SELECT MAX(to_date) d FROM hr_pay_periods WHERE status = 'locked'`).d;
      db.tx(() => {
        db.run(`UPDATE hr_emp_components SET to_date = ? WHERE employee_id = ? AND component_id = ? AND from_date < ? AND (to_date IS NULL OR to_date >= ?)`, addDays(b.from_date.slice(0, 10), -1), e.id, c.id, b.from_date.slice(0, 10), b.from_date.slice(0, 10));
        db.run('INSERT INTO hr_emp_components(employee_id, component_id, amount, from_date, to_date, note, by_user) VALUES (?,?,?,?,?,?,?)', e.id, c.id, amount, b.from_date.slice(0, 10), b.to_date || null, b.note || null, q.user.id);
      });
      q.audit('assign', 'hr_emp_component', e.id, { component: c.code, amount, from: b.from_date });
      return { ok: true, note: lockedTo && b.from_date <= lockedTo ? 'Ngày hiệu lực nằm trong kỳ đã khóa: kỳ đó không đổi' : null };
    });

    // Thành phần lương hiệu lực trong kỳ, tính theo tỷ lệ số ngày hiệu lực trong kỳ.
    const componentLines = (e, p) => {
      const total = daysBetween(p.from_date, p.to_date) + 1, out = [];
      for (const x of db.all(`SELECT ec.*, pc.name, pc.kind, pc.taxable, pc.tax_exempt_max FROM hr_emp_components ec JOIN hr_pay_components pc ON pc.id = ec.component_id
        WHERE ec.employee_id = ? AND pc.active = 1 AND ec.from_date <= ? AND (ec.to_date IS NULL OR ec.to_date >= ?) ORDER BY ec.id`, e.id, p.to_date, p.from_date)) {
        const a = x.from_date > p.from_date ? x.from_date : p.from_date, b = x.to_date && x.to_date < p.to_date ? x.to_date : p.to_date;
        const days = daysBetween(a, b) + 1, amount = Math.round(x.amount * days / total);
        out.push({ name: x.name, kind: x.kind, amount, taxable: !!x.taxable, taxExemptMax: x.tax_exempt_max, days, of_days: total });
      }
      return out;
    };

    // Lương cơ bản/lương đóng BH theo phụ lục: bình quân gia quyền theo ngày trong kỳ (đổi lương giữa kỳ tính theo tỷ lệ ngày); lương BH theo ngày cuối kỳ.
    const salaryForPeriod = (c, p) => {
      const apps = db.all('SELECT * FROM hr_contract_appendices WHERE contract_id = ? ORDER BY effective_from, id', c.id);
      if (!apps.length) return { base: c.base_salary, ins: c.insurance_salary ?? c.base_salary, segments: null };
      const days = eachDay(p.from_date, p.to_date), segs = [];
      let sum = 0;
      for (const d of days) { const s = H.salaryAt(c, apps, d); sum += s.base; const last = segs[segs.length - 1]; if (last && last.base === s.base) last.days++; else segs.push({ from: d, base: s.base, days: 1 }); }
      return { base: Math.round(sum / days.length), ins: H.salaryAt(c, apps, p.to_date).ins, segments: segs.length > 1 ? segs : null };
    };

    // ================= NS-14 Hoa hồng =================
    const parseRule = (x) => ({ ...x, role: x.role || 'orderer', tiers: x.tiers_json ? JSON.parse(x.tiers_json) : [] });
    r.get('/api/hr/commission-rules', PAY, () => db.all(`SELECT r.*, s.code AS service_code, s.name AS service_name FROM hr_commission_rules r LEFT JOIN services s ON s.id = r.service_id
      WHERE r.active = 1 ORDER BY r.id`).map(parseRule));
    r.post('/api/hr/commission-rules', PAY, (q) => {
      const b = q.body, type = b.type || 'percent';
      if (!['percent', 'fixed', 'tiered'].includes(type)) fail(400, 'Loại quy tắc: percent, fixed hoặc tiered');
      const role = b.role || 'orderer';
      if (!['orderer', 'performer'].includes(role)) fail(400, 'Người nhận: orderer (người chỉ định) hoặc performer (người thực hiện)', { field: 'role' });
      let serviceId = null;
      if (b.service_code || b.service_id) {
        const s = b.service_code ? db.get('SELECT id FROM services WHERE upper(code) = upper(?)', String(b.service_code).trim()) : db.get('SELECT id FROM services WHERE id = ?', Number(b.service_id));
        if (!s) fail(400, 'Không thấy dịch vụ / gói ' + (b.service_code || '#' + b.service_id), { field: 'service_code' });
        serviceId = s.id;
      }
      const staffRole = b.staff_role ? String(b.staff_role) : null;
      if (staffRole && !/^[a-z_]{2,30}$/.test(staffRole)) fail(400, 'Vai trò nhân viên không hợp lệ', { field: 'staff_role' });
      const minTotal = b.min_total == null || b.min_total === '' ? null : Number(b.min_total);
      if (minTotal != null && !(Number.isInteger(minTotal) && minTotal >= 0)) fail(400, 'Ngưỡng tối thiểu phải là số nguyên không âm (đồng)', { field: 'min_total' });
      let rate = Number(b.rate ?? 0), tiers = null, fixed = null;
      if (type === 'percent' && !(rate >= 0 && rate <= 1)) fail(400, 'Tỉ lệ hoa hồng phải từ 0 đến 1');
      if (type === 'fixed') { fixed = Number(b.fixed_amount); if (!Number.isInteger(fixed) || fixed < 0) fail(400, 'Số tiền cố định không hợp lệ'); rate = 0; }
      if (type === 'tiered') {
        tiers = (b.tiers || []).map(t => ({ from: Number(t.from), rate: Number(t.rate) }));
        if (!tiers.length || tiers.some(t => !(t.from >= 0) || !(t.rate >= 0 && t.rate <= 1))) fail(400, 'Bậc lũy tiến cần from >= 0 và rate từ 0 đến 1');
        rate = 0;
      }
      const { id } = db.run('INSERT INTO hr_commission_rules(name, category, rate, effective_from, type, fixed_amount, tiers_json, role, service_id, staff_role, min_total) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
        b.name || null, serviceId ? null : b.category || null, rate, b.effective_from || '0000-00-00', type, fixed, tiers ? JSON.stringify(tiers) : null, role, serviceId, staffRole, minTotal);
      q.audit('create', 'hr_commission_rule', id, b); return { id };
    });
    r.del('/api/hr/commission-rules/:id', PAY, (q) => { db.run('UPDATE hr_commission_rules SET active = 0 WHERE id = ?', Number(q.params.id)); q.audit('deactivate', 'hr_commission_rule', q.params.id); return { ok: true }; });
    // Chia hoa hồng nhiều người cho một dịch vụ (tổng 100%).
    r.post('/api/hr/commission-splits', PAY, (q) => {
      const b = q.body, sh = Array.isArray(b.shares) ? b.shares : [];
      if (!db.get('SELECT 1 FROM visit_services WHERE id = ?', Number(b.visit_service_id))) fail(404, 'Không thấy dịch vụ');
      if (sh.length < 1 || Math.abs(sh.reduce((s, x) => s + Number(x.pct), 0) - 100) > 0.001) fail(400, 'Tổng tỉ lệ chia phải bằng 100%');
      if (sh.some(x => !(Number(x.pct) > 0) || !db.get('SELECT 1 FROM users WHERE id = ?', Number(x.user_id)))) fail(400, 'Người nhận hoặc tỉ lệ không hợp lệ');
      if (new Set(sh.map(x => Number(x.user_id))).size !== sh.length) fail(400, 'Người nhận bị trùng');
      db.tx(() => { db.run('DELETE FROM hr_commission_splits WHERE visit_service_id = ?', Number(b.visit_service_id));
        for (const x of sh) db.run('INSERT INTO hr_commission_splits(visit_service_id, user_id, pct) VALUES (?,?,?)', Number(b.visit_service_id), Number(x.user_id), Number(x.pct)); });
      q.audit('set', 'hr_commission_split', b.visit_service_id, { shares: sh }); return { ok: true };
    });
    r.get('/api/hr/commission-splits', PAY, (q) => db.all('SELECT * FROM hr_commission_splits WHERE visit_service_id = ?', Number(q.query.visit_service_id)));

    // Dòng hoa hồng của một nhân viên trong kỳ: dịch vụ hoàn thành (theo phần được chia) và hoàn tiền trong kỳ (trừ ngược).
    // Người thực hiện một dịch vụ = người nhập kết quả gần nhất (clinical_order_results.result_by), vd. KTV xét nghiệm, chụp chiếu.
    const PERFORMER_SQL = '(SELECT cr.result_by FROM clinical_order_results cr WHERE cr.visit_service_id = vs.id ORDER BY cr.id DESC LIMIT 1)';
    const commissionFor = (e, p) => {
      if (!e.user_id) return { total: 0, base: 0, lines: [], thresholds: [] };
      const rows = db.all(`SELECT vs.id, vs.visit_id, vs.service_id, s.category, s.name service, vs.quantity * vs.unit_price amount, 1.0 share FROM visit_services vs JOIN services s ON s.id = vs.service_id
          WHERE vs.ordered_by = ? AND vs.status = 'done' AND substr(COALESCE(vs.result_at, vs.created_at),1,10) >= ? AND substr(COALESCE(vs.result_at, vs.created_at),1,10) <= ?
          AND NOT EXISTS (SELECT 1 FROM hr_commission_splits c WHERE c.visit_service_id = vs.id)
        UNION ALL
        SELECT vs.id, vs.visit_id, vs.service_id, s.category, s.name, vs.quantity * vs.unit_price, c.pct / 100.0 FROM hr_commission_splits c JOIN visit_services vs ON vs.id = c.visit_service_id JOIN services s ON s.id = vs.service_id
          WHERE c.user_id = ? AND vs.status = 'done' AND substr(COALESCE(vs.result_at, vs.created_at),1,10) >= ? AND substr(COALESCE(vs.result_at, vs.created_at),1,10) <= ?
        ORDER BY 1`, e.user_id, p.from_date, p.to_date, e.user_id, p.from_date, p.to_date);
      const receiptOf = hasTable('fin_receipt_items') ? (vsId) => db.get(`SELECT r.id receipt_id, r.code receipt_code FROM fin_receipt_items i JOIN fin_receipts r ON r.id = i.receipt_id WHERE i.kind = 'service' AND i.ref_id = ? ORDER BY i.id LIMIT 1`, vsId) : () => null;
      const lines = rows.map(x => ({ id: x.id, type: 'service', role: 'orderer', visit_id: x.visit_id, service_id: x.service_id, service: x.service, category: x.category, amount: x.amount, share: x.share, base: Math.round(x.amount * x.share), ...(receiptOf(x.id) || {}) }));
      // Dịch vụ mình thực hiện (cho quy tắc "người thực hiện")
      const perf = hasTable('clinical_order_results');
      if (perf) {
        for (const x of db.all(`SELECT vs.id, vs.visit_id, vs.service_id, s.category, s.name service, vs.quantity * vs.unit_price amount FROM visit_services vs JOIN services s ON s.id = vs.service_id
            WHERE vs.status = 'done' AND substr(COALESCE(vs.result_at, vs.created_at),1,10) >= ? AND substr(COALESCE(vs.result_at, vs.created_at),1,10) <= ? AND ${PERFORMER_SQL} = ? ORDER BY vs.id`, p.from_date, p.to_date, e.user_id))
          lines.push({ id: x.id, type: 'service', role: 'performer', visit_id: x.visit_id, service_id: x.service_id, service: x.service, category: x.category, amount: x.amount, share: 1, base: x.amount, ...(receiptOf(x.id) || {}) });
      }
      if (hasTable('fin_refunds')) {
        for (const f of db.all(`SELECT * FROM fin_refunds WHERE status = 'paid' AND substr(paid_at,1,10) >= ? AND substr(paid_at,1,10) <= ?`, p.from_date, p.to_date)) {
          const ids = JSON.parse(f.item_ids || '[]');
          const items = db.all(`SELECT i.* FROM fin_receipt_items i WHERE i.receipt_id = ? AND i.kind = 'service' ${ids.length ? `AND i.id IN (${ids.map(() => '?').join(',')})` : ''}`, f.receipt_id, ...ids);
          const sum = items.reduce((s, i) => s + i.amount, 0), scale = sum ? Math.min(1, f.amount / sum) : 0;
          const rc = db.get('SELECT code FROM fin_receipts WHERE id = ?', f.receipt_id);
          for (const i of items) {
            const vs = db.get(`SELECT vs.id, vs.visit_id, vs.ordered_by, vs.service_id, s.category, s.name${perf ? `, ${PERFORMER_SQL} AS performer` : ''} FROM visit_services vs JOIN services s ON s.id = vs.service_id WHERE vs.id = ?`, i.ref_id); if (!vs) continue;
            const refundLine = (role, share) => ({ id: vs.id, type: 'refund', role, visit_id: vs.visit_id, service_id: vs.service_id, service: vs.name, category: vs.category, amount: -Math.round(i.amount * scale), share,
              base: -Math.round(i.amount * scale * share), negative: true, receipt_id: f.receipt_id, receipt_code: rc?.code, refund_id: f.id, receipt_item_id: i.id });
            const sp = db.all('SELECT user_id, pct FROM hr_commission_splits WHERE visit_service_id = ?', vs.id);
            const share = sp.length ? (sp.find(z => z.user_id === e.user_id)?.pct ?? 0) / 100 : (vs.ordered_by === e.user_id ? 1 : 0);
            if (share) lines.push(refundLine('orderer', share));
            if (perf && vs.performer === e.user_id) lines.push(refundLine('performer', 1));
          }
        }
      }
      // Quy tắc "chỉ cho vai trò" (vd. KTV): bỏ quy tắc không đúng vai trò của nhân viên
      const myRoles = String(db.get('SELECT roles FROM users WHERE id = ?', e.user_id)?.roles || '').split(',');
      const rules = db.all(`SELECT * FROM hr_commission_rules WHERE active = 1 AND effective_from <= ? ORDER BY effective_from DESC, id DESC`, p.to_date).map(parseRule)
        .filter(x => !x.staff_role || myRoles.includes(x.staff_role));
      const d = calc.commissionDetail(lines, rules);
      // Dòng "người thực hiện" chỉ giữ khi có quy tắc khớp: chưa đặt quy tắc KTV thì phiếu lương như cũ, doanh thu tính không bị đếm trùng.
      const kept = d.lines.filter(l => l.role !== 'performer' || l.rule_id != null);
      return { total: d.total, base: kept.reduce((s, l) => s + l.base, 0), lines: kept, thresholds: d.thresholds };
    };
    // C — shadow từ completion event/credit. Chỉ dùng để đối chiếu, không thay commissionFor.
    const commissionShadowFor = (e, p) => {
      if (!e.user_id) return { total: 0, base: 0, lines: [], thresholds: [] };
      const from = p.from_date, to = p.to_date;
      const receiptOf = hasTable('fin_receipt_items') ? (vsId) => db.get(`SELECT r.id receipt_id, r.code receipt_code FROM fin_receipt_items i JOIN fin_receipts r ON r.id = i.receipt_id WHERE i.kind = 'service' AND i.ref_id = ? ORDER BY i.id LIMIT 1`, vsId) : () => null;
      const lines = [];
      // Orderer không chia: chỉ có dòng khi event có credit orderer pay_eligible cho đúng người.
      for (const x of db.all(`SELECT vs.id, vs.visit_id, vs.service_id, s.category, s.name service, vs.quantity * vs.unit_price amount
          FROM visit_services vs JOIN services s ON s.id = vs.service_id
          WHERE vs.ordered_by = ? AND vs.status = 'done' AND substr(COALESCE(vs.result_at, vs.created_at),1,10) >= ? AND substr(COALESCE(vs.result_at, vs.created_at),1,10) <= ?
            AND NOT EXISTS (SELECT 1 FROM hr_commission_splits c WHERE c.visit_service_id = vs.id)
            AND EXISTS (SELECT 1 FROM completion_credits cc JOIN completion_events ce ON ce.id = cc.event_id
                        WHERE cc.visit_service_id = vs.id AND cc.user_id = vs.ordered_by AND cc.credit_role = 'orderer' AND cc.pay_eligible = 1 AND ce.event_type = 'service_completed')
          ORDER BY vs.id`, e.user_id, from, to)) {
        lines.push({ id: x.id, type: 'service', role: 'orderer', visit_id: x.visit_id, service_id: x.service_id, service: x.service, category: x.category,
          amount: x.amount, share: 1, base: Math.round(x.amount), ...(receiptOf(x.id) || {}) });
      }
      // Orderer chia nhiều người: lấy đúng phần chia hiện hành như commissionFor.
      for (const x of db.all(`SELECT vs.id, vs.visit_id, vs.service_id, s.category, s.name service, vs.quantity * vs.unit_price amount, c.pct / 100.0 share
          FROM hr_commission_splits c JOIN visit_services vs ON vs.id = c.visit_service_id JOIN services s ON s.id = vs.service_id
          WHERE c.user_id = ? AND vs.status = 'done' AND substr(COALESCE(vs.result_at, vs.created_at),1,10) >= ? AND substr(COALESCE(vs.result_at, vs.created_at),1,10) <= ?
            AND EXISTS (SELECT 1 FROM completion_credits cc JOIN completion_events ce ON ce.id = cc.event_id
                        WHERE cc.visit_service_id = vs.id AND cc.pay_eligible = 1 AND ce.event_type = 'service_completed')
          ORDER BY vs.id`, e.user_id, from, to)) {
        lines.push({ id: x.id, type: 'service', role: 'orderer', visit_id: x.visit_id, service_id: x.service_id, service: x.service, category: x.category,
          amount: x.amount, share: x.share, base: Math.round(x.amount * x.share), ...(receiptOf(x.id) || {}) });
      }
      // Performer: actor hiện hành theo clinical_order_results, nhưng chỉ tính khi event có credit performer.
      for (const x of db.all(`SELECT vs.id, vs.visit_id, vs.service_id, s.category, s.name service, vs.quantity * vs.unit_price amount
          FROM visit_services vs JOIN services s ON s.id = vs.service_id
          WHERE vs.status = 'done' AND substr(COALESCE(vs.result_at, vs.created_at),1,10) >= ? AND substr(COALESCE(vs.result_at, vs.created_at),1,10) <= ?
            AND ${PERFORMER_SQL} = ?
            AND EXISTS (SELECT 1 FROM completion_credits cc JOIN completion_events ce ON ce.id = cc.event_id
                        WHERE cc.visit_service_id = vs.id AND cc.credit_role = 'performer' AND cc.pay_eligible = 1 AND ce.event_type = 'service_completed')
          ORDER BY vs.id`, from, to, e.user_id)) {
        lines.push({ id: x.id, type: 'service', role: 'performer', visit_id: x.visit_id, service_id: x.service_id, service: x.service, category: x.category,
          amount: x.amount, share: 1, base: x.amount, ...(receiptOf(x.id) || {}) });
      }
      // Refund: lấy credit âm do I3 ghi, kỳ theo fin_refunds.paid_at như commissionFor.
      const refundItems = new Map();
      for (const x of db.all(`SELECT cc.id credit_id, cc.amount credit_amount, cc.credit_role, cc.visit_service_id,
            f.id refund_id, f.receipt_id, f.paid_at, f.amount refund_amount, f.item_ids, rc.code receipt_code,
            vs.visit_id, vs.service_id, vs.ordered_by, s.category, s.name service
          FROM completion_credits cc
          JOIN completion_events ce ON ce.id = cc.event_id
          JOIN fin_refunds f ON f.id = ce.source_id
          JOIN visit_services vs ON vs.id = cc.visit_service_id
          JOIN services s ON s.id = vs.service_id
          LEFT JOIN fin_receipts rc ON rc.id = f.receipt_id
          WHERE ce.event_type = 'service_reversed' AND ce.reversal_kind = 'refund'
            AND cc.user_id = ? AND cc.pay_eligible = 1
            AND substr(f.paid_at,1,10) >= ? AND substr(f.paid_at,1,10) <= ?
          ORDER BY f.id, cc.id`, e.user_id, from, to)) {
        const hasSplit = !!db.get('SELECT 1 FROM hr_commission_splits WHERE visit_service_id = ?', x.visit_service_id);
        const split = db.get('SELECT pct FROM hr_commission_splits WHERE visit_service_id = ? AND user_id = ?', x.visit_service_id, e.user_id);
        const share = x.credit_role === 'performer' ? 1 : hasSplit ? (split ? split.pct / 100 : 0) : (x.ordered_by === e.user_id ? 1 : 0);
        if (!share) continue;
        if (!refundItems.has(x.refund_id)) {
          const ids = JSON.parse(x.item_ids || '[]');
          const items = db.all(`SELECT i.* FROM fin_receipt_items i WHERE i.receipt_id = ? AND i.kind = 'service' ${ids.length ? `AND i.id IN (${ids.map(() => '?').join(',')})` : ''} ORDER BY i.id`, x.receipt_id, ...ids);
          const sum = items.reduce((s, i) => s + i.amount, 0), scale = sum ? Math.min(1, x.refund_amount / sum) : 0;
          refundItems.set(x.refund_id, { items, scale });
        }
        const { items, scale } = refundItems.get(x.refund_id);
        // Credit refund gom theo bốn cột; allocation giữ đúng từng fin_receipt_item để không mất/nhân đôi dòng.
        const allocations = db.all(`SELECT source_id FROM completion_credit_allocations
          WHERE credit_id = ? AND source_type = 'fin_receipt_item' ORDER BY source_id`, x.credit_id);
        const allocatedItems = allocations.map(a => items.find(i => i.id === a.source_id)).filter(Boolean);
        const sourceItems = allocatedItems.length ? allocatedItems : items.filter(i => i.ref_id === x.visit_service_id);
        for (const i of sourceItems) {
          const raw = i.amount * scale, amount = -Math.round(raw);
          lines.push({ id: x.visit_service_id, type: 'refund', role: x.credit_role, visit_id: x.visit_id, service_id: x.service_id,
            service: x.service, category: x.category, amount, share, base: -Math.round(raw * share), negative: true,
            receipt_id: x.receipt_id, receipt_code: x.receipt_code, refund_id: x.refund_id, receipt_item_id: i.id });
        }
      }
      const myRoles = String(db.get('SELECT roles FROM users WHERE id = ?', e.user_id)?.roles || '').split(',');
      const rules = db.all(`SELECT * FROM hr_commission_rules WHERE active = 1 AND effective_from <= ? ORDER BY effective_from DESC, id DESC`, to).map(parseRule)
        .filter(x => !x.staff_role || myRoles.includes(x.staff_role));
      const d = calc.commissionDetail(lines, rules);
      const kept = d.lines.filter(l => l.role !== 'performer' || l.rule_id != null);
      return { total: d.total, base: kept.reduce((s, l) => s + l.base, 0), lines: kept, thresholds: d.thresholds };
    };
    // Đối chiếu C: không ghi payroll, chỉ so legacy với shadow.
    r.get('/api/hr/payroll/periods/:id/commission/:employee_id/reconcile', PAY, (q) => {
      const p = db.get('SELECT * FROM hr_pay_periods WHERE id = ?', Number(q.params.id)) || fail(404, 'Không thấy kỳ lương');
      const e = empOf(Number(q.params.employee_id));
      const legacy = commissionFor(e, p), shadow = commissionShadowFor(e, p);
      const by = new Map();
      const add = (l, key) => {
        const k = `${l.id}|${l.role}|${l.receipt_item_id ?? ''}`;
        const cur = by.get(k) || { visit_service_id: l.id, role: l.role, receipt_item_id: l.receipt_item_id ?? null, legacy: 0, event_shadow: 0 };
        cur[key] += l.commission; by.set(k, cur);
      };
      for (const l of legacy.lines) add(l, 'legacy');
      for (const l of shadow.lines) add(l, 'event_shadow');
      const lines = [...by.values()].map(x => ({ ...x, diff: x.legacy - x.event_shadow }));
      q.audit('view', 'hr_commission_reconcile', p.id, { employee_id: e.id });
      return { period_id: p.id, employee_id: e.id, legacy_total: legacy.total, event_shadow_total: shadow.total,
        diff: legacy.total - shadow.total, currency: 'VND', legacy_base: legacy.base, event_shadow_base: shadow.base, lines };
    });
    // Hoa hồng tạm tính kỳ này của chính mình ("cộng vào lương liền"): tính tới hôm nay theo quy tắc đang có; chốt khi tính lương.
    r.get('/api/hr/my-commission', r.ANY, (q) => {
      const e = db.get('SELECT * FROM hr_employees WHERE user_id = ?', q.user.id);
      if (!e) return { employee: false };
      const t = new Date(Date.now() - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 10), month = t.slice(0, 7);
      const per = db.get('SELECT * FROM hr_pay_periods WHERE month = ?', month);
      const p = { from_date: per?.from_date || month + '-01', to_date: per && per.to_date < t ? per.to_date : t };
      const d = commissionFor(e, p);
      return { employee: true, month, from: p.from_date, to: p.to_date, total: d.total, base: d.base, thresholds: d.thresholds,
        lines: d.lines.filter(l => l.rule_id != null).slice(-100).map(({ id, type, role, service, category, amount, base, commission, below_min }) => ({ id, type, role, service, category, amount, base, commission, below_min: !!below_min })) };
    });
    r.get('/api/hr/payroll/periods/:id/commission/:employee_id', PAY, (q) => {
      const p = db.get('SELECT * FROM hr_pay_periods WHERE id = ?', Number(q.params.id)) || fail(404, 'Không thấy kỳ lương');
      const s = db.get('SELECT data_json FROM hr_payslips WHERE period_id = ? AND employee_id = ?', p.id, Number(q.params.employee_id)) || fail(404, 'Chưa có phiếu lương');
      const d = JSON.parse(s.data_json); q.audit('view', 'hr_commission', p.id, { employee_id: Number(q.params.employee_id) });
      return { month: p.month, commission: d.commission, lines: d.commission_lines || [] };
    });

    // ================= NS-15 Thưởng, trừ thưởng chuyên cần, điều chỉnh (có duyệt) =================
    // Nhân viên có thưởng chuyên cần (thành phần attendance_bonus, mức > 0) hiệu lực trong tháng không.
    const hasAttendanceBonus = (empId, month) => {
      const from = month + '-01', to = addDays(addMonths(from, 1), -1);
      return !!db.get(`SELECT 1 FROM hr_emp_components ec JOIN hr_pay_components pc ON pc.id = ec.component_id
        WHERE ec.employee_id = ? AND pc.kind = 'attendance_bonus' AND pc.active = 1 AND ec.amount > 0 AND ec.from_date <= ? AND (ec.to_date IS NULL OR ec.to_date >= ?)`, empId, to, from);
    };
    r.post('/api/hr/adjustments', PAY, (q) => {
      const b = { ...q.body }, e = empOf(Number(b.employee_id));
      if (b.kind === 'penalty') b.kind = 'attendance_cut';   // tên cũ: không còn phạt tiền, chỉ trừ thưởng chuyên cần
      if (!['bonus', 'attendance_cut', 'advance'].includes(b.kind)) fail(400, 'Loại khoản không hợp lệ (bonus, attendance_cut, advance)');
      if (!/^\d{4}-\d{2}$/.test(b.month || '')) fail(400, 'Tháng không hợp lệ (YYYY-MM)');
      if (!Number.isInteger(b.amount) || b.amount <= 0) fail(400, 'Số tiền phải là số nguyên dương');
      if (!b.reason) fail(400, 'Cần ghi lý do');
      const per = periodOfMonth(b.month);
      if (per?.status === 'locked') fail(409, 'Kỳ lương đã khóa; hãy ghi vào kỳ sau (truy lĩnh/truy thu)');
      if (b.kind === 'attendance_cut' && !hasAttendanceBonus(e.id, b.month)) {
        fail(409, 'Nhân viên không có thưởng chuyên cần trong tháng này nên không trừ được. Không phạt tiền, không trừ vào lương, phụ cấp, BHXH (Bộ luật Lao động 2019, Điều 127).', { field: 'kind' });
      }
      const { id } = db.run(`INSERT INTO hr_adjustments(employee_id, month, kind, amount, reason, status, created_by) VALUES (?,?,?,?,?,'pending',?)`, e.id, b.month, b.kind, b.amount, b.reason, q.user.id);
      q.audit('create', 'hr_adjustment', id, { employee_id: e.id, kind: b.kind, amount: b.amount }); return { id, status: 'pending' };
    });
    r.get('/api/hr/adjustments', PAY, (q) => db.all(`SELECT a.*, e.full_name FROM hr_adjustments a JOIN hr_employees e ON e.id = a.employee_id
      WHERE (? IS NULL OR a.month = ?) AND (? IS NULL OR a.status = ?) ORDER BY a.id DESC LIMIT 500`, q.query.month ?? null, q.query.month ?? null, q.query.status ?? null, q.query.status ?? null));
    // Duyệt: người duyệt phải khác người lập và khác chính nhân viên được thưởng/phạt.
    r.post('/api/hr/adjustments/:id/decide', APPROVE, (q) => {
      const a = db.get('SELECT * FROM hr_adjustments WHERE id = ?', Number(q.params.id)) || fail(404, 'Không thấy khoản điều chỉnh');
      if (a.status !== 'pending') fail(409, 'Khoản này đã được xử lý');
      if (a.created_by === q.user.id) fail(403, 'Người lập không được tự duyệt');
      if (empOf(a.employee_id).user_id === q.user.id) fail(403, 'Không tự duyệt khoản của chính mình');
      if (periodOfMonth(a.month)?.status === 'locked') fail(409, 'Kỳ lương đã khóa');
      const st = q.body.approve === false ? 'rejected' : 'approved';
      if (st === 'rejected' && !String(q.body.note || '').trim()) fail(400, 'Cần ghi lý do từ chối');
      db.run('UPDATE hr_adjustments SET status = ?, decided_by = ?, decided_at = CURRENT_TIMESTAMP, decision_note = ? WHERE id = ?', st, q.user.id, q.body.note || null, a.id);
      q.audit(st, 'hr_adjustment', a.id); return { ok: true, status: st };
    });
    // Thu hồi khoản chưa chốt kỳ.
    r.post('/api/hr/adjustments/:id/revoke', PAY, (q) => {
      const a = db.get('SELECT * FROM hr_adjustments WHERE id = ?', Number(q.params.id)) || fail(404, 'Không thấy khoản điều chỉnh');
      empOf(a.employee_id);
      if (!['pending', 'approved'].includes(a.status)) fail(409, 'Khoản không còn hiệu lực');
      if (periodOfMonth(a.month)?.status === 'locked') fail(409, 'Kỳ lương đã chốt, không thu hồi được');
      if (!String(q.body.reason || '').trim()) fail(400, 'Cần ghi lý do thu hồi');
      db.run(`UPDATE hr_adjustments SET status = 'revoked', revoked_by = ?, revoked_at = CURRENT_TIMESTAMP, revoke_reason = ? WHERE id = ?`, q.user.id, q.body.reason, a.id);
      q.audit('revoke', 'hr_adjustment', a.id, { reason: q.body.reason }); return { ok: true };
    });
    // Quy tắc trừ thưởng chuyên cần khi đi trễ: bậc theo số phút trễ của mỗi lần (bảng hr_penalty_rules giữ tên cũ).
    r.get('/api/hr/attendance-cut-rules', PAY, () => db.all('SELECT * FROM hr_penalty_rules WHERE active = 1 ORDER BY from_min'));
    r.post('/api/hr/attendance-cut-rules', PAY, (q) => {
      const b = q.body, from = Number(b.from_min), to = b.to_min == null || b.to_min === '' ? null : Number(b.to_min), amount = Number(b.amount);
      if (!(from >= 0) || (to != null && !(to >= from)) || !Number.isInteger(amount) || amount <= 0) fail(400, 'Cần from_min >= 0, to_min >= from_min (hoặc trống) và mức trừ nguyên dương');
      const { id } = db.run('INSERT INTO hr_penalty_rules(name, from_min, to_min, amount) VALUES (?,?,?,?)', b.name || `Trễ từ ${from} phút`, from, to, amount);
      q.audit('create', 'hr_attendance_cut_rule', id, b); return { id };
    });
    r.del('/api/hr/attendance-cut-rules/:id', PAY, (q) => { db.run('UPDATE hr_penalty_rules SET active = 0 WHERE id = ?', Number(q.params.id)); q.audit('deactivate', 'hr_attendance_cut_rule', q.params.id); return { ok: true }; });
    const autoCuts = (e, p) => {
      const rules = db.all('SELECT * FROM hr_penalty_rules WHERE active = 1 ORDER BY from_min');
      if (!rules.length) return [];
      const out = [];
      for (const a of db.all('SELECT work_date, late_min FROM hr_attendance WHERE employee_id = ? AND work_date >= ? AND work_date <= ? AND late_min > 0 ORDER BY work_date', e.id, p.from_date, p.to_date)) {
        const rule = [...rules].reverse().find(x => a.late_min >= x.from_min && (x.to_min == null || a.late_min <= x.to_min));
        if (rule) out.push({ date: a.work_date, late_min: a.late_min, amount: rule.amount, rule: rule.name });
      }
      return out;
    };

    // ================= NS-16 Tạm ứng lương =================
    const outstanding = (empId) => db.get(`SELECT COALESCE(SUM(amount - repaid),0) n FROM hr_advances WHERE employee_id = ? AND status IN ('pending','approved','paid')`, empId).n;
    r.get('/api/hr/advances/balance', r.ANY, (q) => {
      const e = q.query.employee_id && priv(q, VIEW) ? empOf(Number(q.query.employee_id)) : (myEmp(q) || fail(404, 'Chưa liên kết hồ sơ nhân viên'));
      const c = db.get(`SELECT base_salary FROM hr_contracts WHERE employee_id = ? AND status = 'active' ORDER BY start_date DESC LIMIT 1`, e.id);
      const pct = Number(lk(q.legal, 'hr.advance_max_pct', 0.5)), limit = c ? Math.round(c.base_salary * pct) : 0, owed = outstanding(e.id);
      return { outstanding: owed, limit, available: Math.max(0, limit - owed), max_pct: pct };
    });
    r.get('/api/hr/advances', r.ANY, (q) => {
      const me = myEmp(q), base = 'SELECT a.*, e.full_name, e.code FROM hr_advances a JOIN hr_employees e ON e.id = a.employee_id';
      if (priv(q, VIEW)) return db.all(base + ' WHERE (? IS NULL OR a.status = ?) ORDER BY a.id DESC LIMIT 300', q.query.status ?? null, q.query.status ?? null);
      return me ? db.all(base + ' WHERE a.employee_id = ? ORDER BY a.id DESC', me.id) : [];
    });
    r.post('/api/hr/advances', r.ANY, (q) => {
      const b = q.body, mine = myEmp(q);
      const e = b.employee_id && priv(q, HR) && Number(b.employee_id) !== mine?.id ? empOf(Number(b.employee_id)) : (mine || fail(404, 'Tài khoản chưa liên kết hồ sơ nhân viên'));
      if (e.status === 'resigned') fail(409, 'Nhân viên đã nghỉ việc');
      const amount = Number(b.amount), n = Number(b.installments ?? 1);
      if (!Number.isInteger(amount) || amount <= 0) fail(400, 'Số tiền phải là số nguyên dương');
      if (!Number.isInteger(n) || n < 1 || n > 12) fail(400, 'Số kỳ trừ từ 1 đến 12');
      const c = db.get(`SELECT base_salary FROM hr_contracts WHERE employee_id = ? AND status = 'active' ORDER BY start_date DESC LIMIT 1`, e.id) || fail(409, 'Chưa có hợp đồng hiệu lực');
      const pct = Number(lk(q.legal, 'hr.advance_max_pct', 0.5)), limit = Math.round(c.base_salary * pct), owed = outstanding(e.id);
      if (owed + amount > limit) fail(400, `Vượt hạn mức tạm ứng: hạn mức ${money(limit)}, đang nợ/chờ ${money(owed)}, còn được ứng ${money(Math.max(0, limit - owed))}`, { field: 'amount' });
      const { id } = db.run('INSERT INTO hr_advances(employee_id, amount, installments, reason, requested_by) VALUES (?,?,?,?,?)', e.id, amount, n, b.reason || null, q.user.id);
      q.audit('create', 'hr_advance', id, { employee_id: e.id, amount }); return { id, status: 'pending' };
    });
    r.post('/api/hr/advances/:id/decide', APPROVE, (q) => {
      const a = db.get('SELECT * FROM hr_advances WHERE id = ?', Number(q.params.id)) || fail(404, 'Không thấy yêu cầu');
      if (a.status !== 'pending') fail(409, 'Yêu cầu đã được xử lý');
      if (a.requested_by === q.user.id || empOf(a.employee_id).user_id === q.user.id) fail(403, 'Không tự duyệt yêu cầu của chính mình');
      const st = q.body.approve === false ? 'rejected' : 'approved';
      db.run('UPDATE hr_advances SET status = ?, decided_by = ?, decided_at = CURRENT_TIMESTAMP WHERE id = ?', st, q.user.id, a.id);
      H.notify(empOf(a.employee_id).user_id, `Yêu cầu tạm ứng ${money(a.amount)} đã ${st === 'approved' ? 'được duyệt' : 'bị từ chối'}`, null, 'hr_adjust');
      q.audit(st, 'hr_advance', a.id); return { ok: true, status: st };
    });
    r.post('/api/hr/advances/:id/pay', APPROVE, (q) => {      // chi tiền: sau khi duyệt
      const a = db.get('SELECT * FROM hr_advances WHERE id = ?', Number(q.params.id)) || fail(404, 'Không thấy yêu cầu');
      empOf(a.employee_id);
      if (a.status !== 'approved') fail(409, 'Chỉ chi khoản đã duyệt');
      db.run(`UPDATE hr_advances SET status = 'paid', paid_by = ?, paid_at = ? WHERE id = ?`, q.user.id, today(), a.id);
      q.audit('pay', 'hr_advance', a.id, { amount: a.amount }); return { ok: true };
    });
    r.post('/api/hr/advances/:id/cancel', r.ANY, (q) => {
      const a = db.get('SELECT * FROM hr_advances WHERE id = ?', Number(q.params.id)) || fail(404, 'Không thấy yêu cầu');
      if (a.requested_by !== q.user.id && !priv(q, HR)) fail(403, 'Không có quyền');
      if (!['pending', 'approved'].includes(a.status)) fail(409, 'Không hủy được khoản đã chi');
      db.run(`UPDATE hr_advances SET status = 'cancelled' WHERE id = ?`, a.id); q.audit('cancel', 'hr_advance', a.id); return { ok: true };
    });
    // Khoản trừ kỳ này: trả góp đều; nhân viên đã nghỉ (đến tháng của kỳ) bị trừ hết số nợ còn lại vào lương cuối.
    const advanceLines = (e, p) => {
      const final = e.status === 'resigned' && !!e.resigned_at && e.resigned_at.slice(0, 7) <= p.month;
      return db.all(`SELECT * FROM hr_advances WHERE employee_id = ? AND status = 'paid' AND paid_at <= ? ORDER BY id`, e.id, p.to_date).map(a => {
        const done = db.get('SELECT COALESCE(SUM(amount),0) n FROM hr_advance_repay WHERE advance_id = ? AND period_id <> ?', a.id, p.id).n, remaining = a.amount - done;
        if (remaining <= 0) return null;
        return { advance_id: a.id, amount: final ? remaining : Math.min(remaining, Math.ceil(a.amount / a.installments)), final, remaining };
      }).filter(Boolean);
    };

    // ================= Ghép dữ liệu cho phiếu lương =================
    H.buildInput = (e, p, legal) => {
      const warnings = [];
      const c = db.get(`SELECT * FROM hr_contracts WHERE employee_id = ? AND status <> 'terminated' AND start_date <= ? AND (end_date IS NULL OR end_date >= ?)
        ORDER BY start_date DESC, id DESC LIMIT 1`, e.id, p.to_date, p.from_date);
      if (!c) return { skip: 'Không có hợp đồng hiệu lực trong kỳ' };
      const sal = salaryForPeriod(c, p);
      const attendance = db.get('SELECT COALESCE(SUM(day_value),0) d FROM hr_attendance WHERE employee_id = ? AND work_date >= ? AND work_date <= ?', e.id, p.from_date, p.to_date).d;
      let paidLeave = 0;
      for (const l of db.all(`SELECT * FROM hr_leaves WHERE employee_id = ? AND status = 'approved' AND type IN ('annual','wedding','funeral','comp') AND from_date <= ? AND to_date >= ?`, e.id, p.to_date, p.from_date)) {
        const days = eachDay(l.from_date > p.from_date ? l.from_date : p.from_date, l.to_date < p.to_date ? l.to_date : p.to_date).filter(d => new Date(Date.parse(d + 'T00:00:00Z')).getUTCDay() !== 0).length;
        paidLeave += l.from_date === l.to_date ? Math.min(l.days, 1) : days;
      }
      const otRows = db.all(`SELECT hours, day_type, night, settle FROM hr_overtime WHERE employee_id = ? AND status = 'approved' AND work_date >= ? AND work_date <= ?`, e.id, p.from_date, p.to_date);
      const paidOt = otRows.filter(o => o.settle !== 'comp');   // nghỉ bù: không tính tiền
      const adjRows = db.all(`SELECT id, kind, amount, reason FROM hr_adjustments WHERE employee_id = ? AND month = ? AND status = 'approved' ORDER BY id`, e.id, p.month);
      const adj = (k) => adjRows.filter(x => x.kind === k).reduce((s, x) => s + x.amount, 0);
      const comm = commissionFor(e, p);
      const night = lk(legal, 'overtime.night_extra_ot_pct', 0.2); void night;
      lk(legal, 'overtime.night_extra_ot_multiplies_coef', true);
      const otb = calc.overtimeBreakdown(sal.base, p.standard_days, paidOt.map(o => ({ hours: o.hours, day_type: o.day_type, night: !!o.night })), legal);
      const flat = c.type === 'service' || (c.type !== 'indefinite' && c.end_date && c.end_date < addMonths(c.start_date, 3));
      const deps = db.get(`SELECT COUNT(*) n FROM hr_dependants WHERE employee_id = ? AND from_month <= ? AND (to_month IS NULL OR to_month >= ?)`, e.id, p.month, p.month).n;
      const comps = componentLines(e, p), cuts = autoCuts(e, p), adv = advanceLines(e, p);
      const ship = H.shipperAllowance(e, p, legal);   // phụ cấp giao hàng theo số đơn giao thành công trong kỳ (null nếu không có)
      const workDays = Math.min(attendance + paidLeave, p.standard_days);
      if (!attendance && !paidLeave) warnings.push('Không có ngày công');
      if (sal.segments) warnings.push('Lương đổi giữa kỳ: tính theo tỷ lệ ngày');
      if (adv.some(a => a.final)) warnings.push('Lương cuối kỳ: khấu trừ hết nợ tạm ứng còn lại');
      if (ship && ship.orders && !ship.configured) warnings.push(`Có ${ship.orders} đơn giao thành công nhưng chưa cấu hình mức phụ cấp giao hàng`);
      const earn = comps.filter(x => x.kind === 'earning'), ded = comps.filter(x => x.kind === 'deduction');
      // Thưởng chuyên cần và các mức trừ (khoản trừ đã duyệt + đi trễ theo quy tắc); trừ tối đa bằng mức thưởng (calcPayslip).
      const attendanceBonus = comps.filter(x => x.kind === 'attendance_bonus').reduce((s, x) => s + x.amount, 0);
      const attendanceCut = adj('attendance_cut') + cuts.reduce((s, x) => s + x.amount, 0);
      if (attendanceCut > attendanceBonus) warnings.push(attendanceBonus
        ? `Mức trừ chuyên cần ${money(attendanceCut)} vượt thưởng chuyên cần ${money(attendanceBonus)}: chỉ trừ hết thưởng chuyên cần, không trừ vào lương`
        : `Có vi phạm (${money(attendanceCut)}) nhưng nhân viên không có thưởng chuyên cần: không trừ vào lương`);
      return { contract: c, warnings, commissionBase: comm.base,
        extra: { delivery: ship, adjustments: adjRows, commission_lines: comm.lines, components: comps, attendance_cut_auto: cuts, advance_lines: adv, salary_segments: sal.segments, base_salary: sal.base, night_extra_pay: otb.nightExtra,
          overtime: paidOt.map(o => ({ hours: o.hours, day_type: o.day_type, night: !!o.night })), overtime_comp_hours: otRows.filter(o => o.settle === 'comp').reduce((s, o) => s + o.hours, 0) },
        inp: { baseSalary: sal.base, insuranceSalary: sal.ins, workDays, standardDays: p.standard_days,
          allowances: [...JSON.parse(c.allowances_json || '[]').map(a => ({ name: a.name, amount: a.amount, taxable: a.taxable, taxExemptMax: a.tax_exempt_max })),
            ...earn.map(x => ({ name: x.name, amount: x.amount, taxable: x.taxable, taxExemptMax: x.taxExemptMax })),
            ...(ship && ship.amount ? [{ name: ship.label, amount: ship.amount, taxable: true }] : [])],
          overtimePay: otb.total, overtimeExempt: otb.exempt,   // phần miễn thuế = chênh lệch so với lương giờ thường [C: kế toán xác nhận]
          commission: comm.total, bonus: adj('bonus'), attendanceBonus, attendanceCut,
          advance: adj('advance') + adv.reduce((s, x) => s + x.amount, 0), otherDeductions: ded.reduce((s, x) => s + x.amount, 0), dependants: deps,
          region: e.region || 'I', resident: e.resident !== 0, insured: c.type !== 'probation' && c.type !== 'service', flatTax: flat, periodDate: p.to_date } };
    };
    // Khi chốt kỳ: ghi các khoản đã trừ tạm ứng.
    H.onLock = (p) => {
      for (const s of db.all('SELECT data_json FROM hr_payslips WHERE period_id = ?', p.id)) {
        for (const l of JSON.parse(s.data_json).advance_lines || []) {
          db.run('INSERT OR REPLACE INTO hr_advance_repay(advance_id, period_id, amount) VALUES (?,?,?)', l.advance_id, p.id, l.amount);
          db.run('UPDATE hr_advances SET repaid = (SELECT COALESCE(SUM(amount),0) FROM hr_advance_repay WHERE advance_id = ?) WHERE id = ?', l.advance_id, l.advance_id);
        }
      }
    };

    // ================= NS-17 Bảo hiểm: bảng kê, tăng/giảm =================
    const slipsOf = (month, q) => { const p = periodOfMonth(month) || fail(404, `Chưa có kỳ lương tháng ${month}`);
      return { p, slips: H.slipsInScope(q, p.id) }; };
    const prevMonth = (m) => addMonths(m + '-01', -1).slice(0, 7);
    r.get('/api/hr/insurance/statement', PAY, (q) => {
      const m = q.query.month; if (!/^\d{4}-\d{2}$/.test(m || '')) fail(400, 'Tháng không hợp lệ (YYYY-MM)');
      const { p, slips } = slipsOf(m, q);
      const rows = slips.filter(s => s.input.insured).map(s => ({ code: s.employee.code, name: s.employee.name, si_no: db.get('SELECT si_no FROM hr_employees WHERE id = ?', s.employee.id)?.si_no ?? '', insurance_salary: s.input.insuranceSalary,
        employee: s.insurance.employee, employer: s.insurance.employer }));
      const sum = (side, k) => rows.reduce((t, x) => t + (x[side][k] || 0), 0);
      const total = { employee: sum('employee', 'total'), employer: sum('employer', 'total'), employee_bhxh: sum('employee', 'bhxh'), employee_bhyt: sum('employee', 'bhyt'), employee_bhtn: sum('employee', 'bhtn') };
      q.audit(q.query.format === 'csv' ? 'export' : 'view', 'hr_insurance', p.id, { month: m });
      if (q.query.format === 'csv') return csv([['STT', 'Mã NV', 'Họ tên', 'Số sổ BHXH', 'Lương đóng', 'BHXH NLĐ', 'BHYT NLĐ', 'BHTN NLĐ', 'Tổng NLĐ', 'Tổng đơn vị'],
        ...rows.map((x, i) => [i + 1, x.code, x.name, x.si_no, x.insurance_salary, x.employee.bhxh ?? 0, x.employee.bhyt ?? 0, x.employee.bhtn ?? 0, x.employee.total, x.employer.total]),
        ['', '', 'Tổng cộng', '', '', total.employee_bhxh, total.employee_bhyt, total.employee_bhtn, total.employee, total.employer]], `bhxh-${m}.csv`, q);
      return { month: m, status: p.status, rows, total };
    });
    r.get('/api/hr/insurance/changes', PAY, (q) => {
      const m = q.query.month; if (!/^\d{4}-\d{2}$/.test(m || '')) fail(400, 'Tháng không hợp lệ (YYYY-MM)');
      const cur = slipsOf(m, q).slips.filter(s => s.input.insured), prevP = periodOfMonth(prevMonth(m));
      const prev = prevP ? H.slipsInScope(q, prevP.id).filter(s => s.input.insured) : [];
      const curIds = new Set(cur.map(s => s.employee.id)), prevIds = new Set(prev.map(s => s.employee.id));
      const inc = cur.filter(s => prevP ? !prevIds.has(s.employee.id) : (db.get('SELECT join_date FROM hr_employees WHERE id = ?', s.employee.id)?.join_date || '').slice(0, 7) === m);
      const dec = prev.filter(s => !curIds.has(s.employee.id));
      const salaryChanged = cur.filter(s => { const o = prev.find(x => x.employee.id === s.employee.id); return o && o.input.insuranceSalary !== s.input.insuranceSalary; })
        .map(s => ({ code: s.employee.code, name: s.employee.name, from: prev.find(x => x.employee.id === s.employee.id).input.insuranceSalary, to: s.input.insuranceSalary }));
      const pick = (s) => ({ code: s.employee.code, name: s.employee.name, insurance_salary: s.input.insuranceSalary });
      q.audit(q.query.format === 'csv' ? 'export' : 'view', 'hr_insurance_changes', null, { month: m });
      if (q.query.format === 'csv') return csv([['Loại', 'Mã NV', 'Họ tên', 'Lương đóng'], ...inc.map(s => ['Tăng', s.employee.code, s.employee.name, s.input.insuranceSalary]),
        ...dec.map(s => ['Giảm', s.employee.code, s.employee.name, s.input.insuranceSalary]), ...salaryChanged.map(x => ['Đổi mức đóng', x.code, x.name, `${x.from} → ${x.to}`])], `bhxh-tang-giam-${m}.csv`, q);
      return { month: m, compared_with: prevP?.month ?? null, increase: inc.map(pick), decrease: dec.map(pick), salary_changed: salaryChanged };
    });

    // ================= Quyết toán thuế TNCN năm =================
    r.get('/api/hr/tax/annual', PAY, (q) => {
      const y = Number(q.query.year); if (!(y >= 2020 && y <= 2100)) fail(400, 'Năm không hợp lệ');
      const sc = q.scope.sql('e.branch_id', 'staff'), rg = H.regionFilter(q, 'e.branch_id');
      const slips = db.all(`SELECT s.data_json, p.month FROM hr_payslips s JOIN hr_pay_periods p ON p.id = s.period_id JOIN hr_employees e ON e.id = s.employee_id
        WHERE p.status = 'locked' AND substr(p.month,1,4) = ? AND ${sc.sql} ${rg.sql ? 'AND ' + rg.sql : ''} ORDER BY p.month`, String(y), ...sc.params, ...rg.params);
      const by = new Map();
      for (const s of slips) { const d = JSON.parse(s.data_json); if (!by.has(d.employee.id)) by.set(d.employee.id, { employee: d.employee, slips: [] }); by.get(d.employee.id).slips.push(d); }
      const rows = [...by.values()].map(({ employee, slips: ss }) => {
        const prog = ss.filter(d => d.taxMethod === 'progressive'), other = ss.filter(d => d.taxMethod !== 'progressive');
        const s = calc.annualSettlement(prog.map(d => ({ month: d.month, taxableBeforeDeduction: d.gross - d.taxExempt, insurance: d.insurance.employee.total, familyDeduction: d.familyDeduction, tax: d.tax })), y, q.legal);
        const withheldOther = other.reduce((t, d) => t + d.tax, 0);
        return { employee_id: employee.id, code: employee.code, name: employee.name, months: ss.length, income: s.income + other.reduce((t, d) => t + d.gross - d.taxExempt, 0), insurance: s.insurance, deductions: s.deductions,
          taxable: s.taxable, tax_due: s.taxDue + withheldOther, withheld: s.withheld + withheldOther, diff: s.diff,
          note: other.length ? `${other.length} tháng khấu trừ cuối cùng (không cư trú/HĐ ngắn hạn), không quyết toán` : '' };
      });
      const total = { tax_due: rows.reduce((t, x) => t + x.tax_due, 0), withheld: rows.reduce((t, x) => t + x.withheld, 0), pay_more: rows.reduce((t, x) => t + Math.max(0, x.diff), 0), refund: rows.reduce((t, x) => t + Math.max(0, -x.diff), 0) };
      const auth = new Set(db.all('SELECT employee_id FROM hr_tax_auth WHERE year = ? AND authorized = 1', y).map(x => x.employee_id));
      for (const x of rows) x.authorized = auth.has(x.employee_id);   // nhân viên ủy quyền công ty quyết toán thay
      q.audit(q.query.format === 'csv' || q.query.format === 'xml' ? 'export' : 'view', 'hr_tax_annual', null, { year: y, rows: rows.length });
      // XML mô phỏng cấu trúc bảng kê 05/QTT-TNCN (mock: cần đối chiếu lược đồ XML của cơ quan thuế/HTKK trước khi nộp).
      if (q.query.format === 'xml') {
        const x = (s) => String(s ?? '').replace(/[<>&"']/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' }[c]));
        return q.file('<?xml version="1.0" encoding="UTF-8"?>\n<QTT_TNCN mau="05/QTT-TNCN" nam="' + y + '" ghi_chu="Ban mo phong, can doi chieu luoc do cua co quan thue">\n' + rows.map(z =>
          '  <NguoiNopThue ma="' + x(z.code) + '" ten="' + x(z.name) + '" uy_quyen="' + (z.authorized ? 1 : 0) + '"><SoThang>' + z.months + '</SoThang><TongThuNhapChiuThue>' + z.income + '</TongThuNhapChiuThue><BaoHiem>' + z.insurance + '</BaoHiem><GiamTru>' + z.deductions + '</GiamTru><ThuNhapTinhThue>' + z.taxable
          + '</ThuNhapTinhThue><ThuePhaiNop>' + z.tax_due + '</ThuePhaiNop><DaKhauTru>' + z.withheld + '</DaKhauTru><ChenhLech>' + z.diff + '</ChenhLech></NguoiNopThue>').join('\n') + '\n</QTT_TNCN>\n', 'application/xml; charset=utf-8', `quyet-toan-thue-${y}.xml`);
      }
      if (q.query.format === 'csv') return csv([['Mã NV', 'Họ tên', 'Số tháng', 'Thu nhập chịu thuế', 'BH bắt buộc', 'Giảm trừ', 'Thu nhập tính thuế', 'Thuế phải nộp', 'Đã khấu trừ', 'Chênh lệch (+ nộp thêm, - được hoàn)', 'Ghi chú', 'Ủy quyền quyết toán'],
        ...rows.map(x => [x.code, x.name, x.months, x.income, x.insurance, x.deductions, x.taxable, x.tax_due, x.withheld, x.diff, x.note, x.authorized ? 'Có' : ''])], `quyet-toan-thue-${y}.csv`, q);
      return { year: y, rows, total, note: 'Chỉ gồm các kỳ lương đã chốt. Biểu thuế năm = biểu tháng × 12 theo ngày 31/12. [C: kế toán cần xác nhận trước khi nộp]' };
    });
  },
};
