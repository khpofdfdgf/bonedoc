// Phần mở rộng Nhân sự & Lương, giai đoạn 5-7 (NS-18 đến NS-21, NS-27) và phụ cấp Giao hàng.
// Mọi số liệu luật (thuế, bảo hiểm) đã được phiếu lương tính theo q.legal tại ngày của từng kỳ; ở đây chỉ tổng hợp lại từ phiếu.
const nodeCrypto = require('node:crypto');

const BANKS = {   // mẫu file chuyển lương (mock: cần đối chiếu mẫu hiện hành với từng ngân hàng trước khi nộp)
  vcb: { name: 'Vietcombank', head: ['STT', 'Ten nguoi huong', 'So tai khoan', 'Ngan hang', 'So tien', 'Noi dung'] },
  bidv: { name: 'BIDV', head: ['STT', 'So tai khoan', 'Ten tai khoan', 'So tien', 'Noi dung', 'Ma NV'] },
  tcb: { name: 'Techcombank', head: ['STT', 'Ma NV', 'Ten', 'So tai khoan', 'Chi nhanh/Ngan hang', 'So tien', 'Noi dung'] },
};
const MAX_RETRY = 5;

module.exports = {
  migrate(db) {
    db.exec(`
    CREATE TABLE IF NOT EXISTS hr_ship_rates(      -- mức phụ cấp giao hàng theo đơn giao thành công; hiệu lực theo ngày
      id INTEGER PRIMARY KEY, per_order INTEGER NOT NULL, effective_from TEXT NOT NULL, note TEXT, by_user INTEGER, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE IF NOT EXISTS hr_tax_auth(        -- nhân viên ủy quyền công ty quyết toán thuế thay
      id INTEGER PRIMARY KEY, employee_id INTEGER NOT NULL REFERENCES hr_employees(id), year INTEGER NOT NULL, authorized INTEGER NOT NULL DEFAULT 1,
      note TEXT, by_user INTEGER, at TEXT DEFAULT CURRENT_TIMESTAMP, UNIQUE(employee_id, year));
    CREATE TABLE IF NOT EXISTS hr_slip_sends(      -- gửi phiếu lương (adapter mock: ghi nhận kênh, chưa gọi email/app thật)
      id INTEGER PRIMARY KEY, period_id INTEGER NOT NULL REFERENCES hr_pay_periods(id), employee_id INTEGER NOT NULL REFERENCES hr_employees(id),
      channel TEXT, status TEXT NOT NULL, note TEXT, sent_by INTEGER, sent_at TEXT DEFAULT CURRENT_TIMESTAMP, UNIQUE(period_id, employee_id));
    CREATE TABLE IF NOT EXISTS hr_slip_complaints(
      id INTEGER PRIMARY KEY, payslip_id INTEGER NOT NULL REFERENCES hr_payslips(id), employee_id INTEGER NOT NULL REFERENCES hr_employees(id),
      content TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'open',   -- open | reviewing | resolved | rejected
      response TEXT, handled_by INTEGER, created_at TEXT DEFAULT CURRENT_TIMESTAMP, handled_at TEXT);
    CREATE TABLE IF NOT EXISTS hr_outbox(          -- hàng đợi tích hợp (hạch toán, trạng thái nhân viên): lỗi ghi log và gửi lại
      id INTEGER PRIMARY KEY, kind TEXT NOT NULL, ref TEXT, payload_json TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending',   -- pending | sent | failed | dead
      attempts INTEGER DEFAULT 0, last_error TEXT, next_at TEXT, created_at TEXT DEFAULT CURRENT_TIMESTAMP, sent_at TEXT);
    CREATE INDEX IF NOT EXISTS ix_hr_outbox ON hr_outbox(status, next_at);
    `);
    const addCol = (t, c, def) => { if (!db.all(`PRAGMA table_info(${t})`).some(x => x.name === c)) db.exec(`ALTER TABLE ${t} ADD COLUMN ${c} ${def}`); };
    addCol('hr_pay_periods', 'reviewed_by', 'INTEGER');   // duyệt cấp 1 (kế toán)
    addCol('hr_pay_periods', 'reviewed_at', 'TEXT');
  },

  routes(r, ctx, H) {
    const { db, fail, crypto: C } = ctx;
    const { HR, VIEW, PAY, LOCK, priv, empOf, myEmp, today, addDays, addMonths, daysBetween, isDate, esc, money, csvCell, lk } = H;
    const csv = (rows, name, q) => q.file('\uFEFF' + rows.map(x => x.map(csvCell).join(',')).join('\r\n') + '\r\n', 'text/csv; charset=utf-8', name);
    const hasTable = (n) => !!db.get("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?", n);
    const kv = (k) => db.get('SELECT value FROM hr_kv WHERE key = ?', k)?.value;
    const setKv = (k, v) => db.run('INSERT INTO hr_kv(key, value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', k, String(v));
    const period = (id) => db.get('SELECT * FROM hr_pay_periods WHERE id = ?', id) || fail(404, 'Không thấy kỳ lương');
    const sum = (a, f) => a.reduce((t, x) => t + (Number(f(x)) || 0), 0);

    // ---------- Dùng chung ----------
    // Phiếu lương của kỳ, chỉ nhân viên trong phạm vi 'staff' của người gọi (và lọc region_id nếu có).
    H.slipsInScope = (q, periodId) => {
      const sc = q.scope.sql('e.branch_id', 'staff'), rg = H.regionFilter(q, 'e.branch_id');
      return db.all(`SELECT s.id, s.data_json FROM hr_payslips s JOIN hr_employees e ON e.id = s.employee_id
        WHERE s.period_id = ? AND ${sc.sql} ${rg.sql ? 'AND ' + rg.sql : ''} ORDER BY s.employee_id`, periodId, ...sc.params, ...rg.params)
        .map(s => ({ id: s.id, ...JSON.parse(s.data_json) }));
    };
    H.bankOf = (empId) => db.get('SELECT bank_account, bank_name FROM hr_employees WHERE id = ?', empId) || {};
    H.slipsOutside = (q, periodId) => {
      const sc = q.scope.sql('e.branch_id', 'staff');
      return db.get(`SELECT COUNT(*) n FROM hr_payslips s JOIN hr_employees e ON e.id = s.employee_id WHERE s.period_id = ? AND NOT (${sc.sql})`, periodId, ...sc.params).n;
    };
    H.twoLevel = () => kv('payroll_two_level') !== '0';

    // ================= Giao hàng (shipper): phụ cấp theo số đơn giao thành công trong kỳ =================
    // Đọc bảng deliveries của lõi: status 'delivered', assigned_to = users.id của nhân viên, delivered_at trong kỳ.
    H.shipperAllowance = (e, p, legal) => {
      if (!e.user_id || !hasTable('deliveries')) return null;
      const t = db.get('SELECT per_order FROM hr_ship_rates WHERE effective_from <= ? ORDER BY effective_from DESC, id DESC LIMIT 1', p.to_date);
      const rows = db.all(`SELECT id, code FROM deliveries WHERE assigned_to = ? AND status = 'delivered' AND substr(delivered_at,1,10) >= ? AND substr(delivered_at,1,10) <= ? ORDER BY id`, e.user_id, p.from_date, p.to_date);
      const per = t ? t.per_order : Number(lk(legal, 'hr.ship_allowance_per_order', 0));
      if (!rows.length && !t) return null;
      return { orders: rows.length, rate: per, amount: rows.length * per, configured: !!t || per > 0,
        label: `Phụ cấp giao hàng (${rows.length} đơn × ${money(per)})`, delivery_codes: rows.slice(0, 300).map(x => x.code ?? String(x.id)) };
    };
    r.get('/api/hr/ship-rates', PAY, () => ({ rates: db.all('SELECT * FROM hr_ship_rates ORDER BY effective_from DESC, id DESC'),
      current: db.get('SELECT * FROM hr_ship_rates WHERE effective_from <= ? ORDER BY effective_from DESC, id DESC LIMIT 1', today()) ?? null }));
    r.post('/api/hr/ship-rates', PAY, (q) => {
      const per = Number(q.body.per_order), from = String(q.body.effective_from || '').slice(0, 10);
      if (!Number.isInteger(per) || per < 0 || per > 10e6) fail(400, 'Mức phụ cấp mỗi đơn phải là số nguyên VND từ 0 đến 10.000.000', { field: 'per_order' });
      if (!isDate(from)) fail(400, 'Cần ngày hiệu lực (YYYY-MM-DD)', { field: 'effective_from' });
      const lockedTo = db.get(`SELECT MAX(to_date) d FROM hr_pay_periods WHERE status = 'locked'`).d;
      const { id } = db.run('INSERT INTO hr_ship_rates(per_order, effective_from, note, by_user) VALUES (?,?,?,?)', per, from, q.body.note || null, q.user.id);
      q.audit('create', 'hr_ship_rate', id, { per_order: per, effective_from: from });
      return { id, note: lockedTo && from <= lockedTo ? 'Ngày hiệu lực nằm trong kỳ đã khóa: kỳ đó không đổi' : null };
    });
    // Đơn giao thành công trong tháng của một nhân viên giao hàng (tự xem hoặc người có quyền lương).
    r.get('/api/hr/shipper/orders', r.ANY, (q) => {
      const m = /^\d{4}-\d{2}$/.test(q.query.month || '') ? q.query.month : today().slice(0, 7), from = m + '-01', to = addDays(addMonths(from, 1), -1);
      const e = q.query.employee_id && priv(q, PAY) ? empOf(Number(q.query.employee_id)) : (myEmp(q) || fail(404, 'Tài khoản chưa liên kết hồ sơ nhân viên'));
      const t = db.get('SELECT per_order FROM hr_ship_rates WHERE effective_from <= ? ORDER BY effective_from DESC, id DESC LIMIT 1', to);
      const rows = !e.user_id || !hasTable('deliveries') ? [] : db.all(`SELECT id, code, delivered_at, cod_amount FROM deliveries WHERE assigned_to = ? AND status = 'delivered'
        AND substr(delivered_at,1,10) >= ? AND substr(delivered_at,1,10) <= ? ORDER BY delivered_at`, e.user_id, from, to);
      return { month: m, employee_id: e.id, orders: rows.length, rate: t?.per_order ?? 0, allowance: rows.length * (t?.per_order ?? 0), rows };
    });

    // ================= NS-19 Duyệt hai cấp, cấu hình, file chuyển lương =================
    r.get('/api/hr/payroll/settings', PAY, () => ({ two_level: H.twoLevel() }));
    r.put('/api/hr/payroll/settings', LOCK, (q) => {
      if (q.body.two_level !== undefined) setKv('payroll_two_level', q.body.two_level === false || q.body.two_level === 0 || q.body.two_level === '0' ? '0' : '1');
      q.audit('update', 'hr_payroll_settings', null, q.body); return { two_level: H.twoLevel() };
    });
    // Duyệt cấp 1 (kế toán): xác nhận bảng nháp đã tính. Tính lại thì phải duyệt lại. Cấp cuối là POST .../lock (người khác người lập và người duyệt cấp 1).
    r.post('/api/hr/payroll/periods/:id/review', LOCK, (q) => {
      const p = period(Number(q.params.id));
      if (p.status === 'locked') fail(409, 'Kỳ lương đã khóa');
      if (!db.get('SELECT 1 FROM hr_payslips WHERE period_id = ?', p.id)) fail(400, 'Chưa tính lương cho kỳ này');
      const out = H.slipsOutside(q, p.id);
      if (out) fail(403, `Kỳ lương có ${out} phiếu của nhân viên ngoài phạm vi khu vực của bạn`);
      db.run('UPDATE hr_pay_periods SET reviewed_by = ?, reviewed_at = CURRENT_TIMESTAMP WHERE id = ?', q.user.id, p.id);
      q.audit('review', 'hr_pay_period', p.id); return { ok: true, reviewed_by: q.user.id };
    });
    r.get('/api/hr/payroll/periods/:id/summary', PAY, (q) => {
      const p = period(Number(q.params.id)), slips = H.slipsInScope(q, p.id), users = (id) => id ? db.get('SELECT id, username, full_name FROM users WHERE id = ?', id) : null;
      const prev = db.get(`SELECT id FROM hr_pay_periods WHERE month < ? ORDER BY month DESC LIMIT 1`, p.month);
      const prevNet = prev ? sum(H.slipsInScope(q, prev.id), s => s.net) : null;
      return { period: p, two_level: H.twoLevel(), created_by: users(p.created_by), reviewed_by: users(p.reviewed_by), locked_by: users(p.locked_by),
        count: slips.length, total_gross: sum(slips, s => s.gross), total_net: sum(slips, s => s.net), prev_total_net: prevNet,
        change_pct: prevNet ? Math.round((sum(slips, s => s.net) - prevNet) * 1000 / prevNet) / 10 : null,
        warnings: slips.filter(s => (s.warnings || []).length).map(s => ({ employee_id: s.employee.id, name: s.employee.name, warnings: s.warnings })) };
    });
    // File chuyển lương theo mẫu ngân hàng (mock): tổng tiền khớp tổng thực lĩnh; chỉ khi kỳ đã chốt.
    r.get('/api/hr/payroll/periods/:id/bank-file', PAY, (q) => {
      const p = period(Number(q.params.id)), bank = BANKS[q.query.bank || 'vcb'] || fail(400, 'Ngân hàng chưa hỗ trợ: vcb, bidv, tcb');
      if (p.status !== 'locked') fail(409, 'Chỉ xuất file ngân hàng khi kỳ lương đã chốt');
      const rows = [bank.head]; let i = 0, total = 0;
      for (const d of H.slipsInScope(q, p.id)) {
        const bk = H.bankOf(d.employee.id);   // B-4: số đầy đủ lấy từ hồ sơ nhân viên (đã mã hóa), phiếu chỉ giữ số che
        if (d.net <= 0 || !bk.bank_account) continue;
        const nd = `Luong thang ${p.month}`, e = { ...d.employee, bank_account: bk.bank_account, bank_name: bk.bank_name || d.employee.bank_name }; i++; total += d.net;
        rows.push(q.query.bank === 'bidv' ? [i, e.bank_account, e.name, d.net, nd, e.code] : q.query.bank === 'tcb' ? [i, e.code, e.name, e.bank_account, e.bank_name || '', d.net, nd] : [i, e.name, e.bank_account, e.bank_name || '', d.net, nd]);
      }
      q.audit('export', 'hr_bank_file', p.id, { bank: q.query.bank || 'vcb', rows: i, total });
      return csv(rows, `luong-${p.month}-${q.query.bank || 'vcb'}.csv`, q);
    });

    // ================= NS-20 Phiếu lương điện tử: dòng chi tiết, gửi, mật khẩu, khiếu nại =================
    // Dòng phiếu: tổng thu - tổng khấu trừ = thực lĩnh (kiểm tra khớp bảng lương).
    H.slipLines = (d) => {
      const ins = d.insurance?.employee || {}, inc = [], ded = [];
      const add = (a, label, amount) => { if (amount) a.push({ label, amount }); };
      add(inc, 'Lương theo ngày công', d.salaryByDays);
      for (const a of d.allowances || []) add(inc, 'Phụ cấp: ' + a.name, a.amount);
      add(inc, 'Làm thêm giờ', d.overtimePay); add(inc, 'Hoa hồng', d.commission); add(inc, 'Thưởng', d.bonus);
      add(inc, 'Thưởng chuyên cần' + (d.attendanceCut ? ` (đã trừ ${money(d.attendanceCut)} do vi phạm)` : ''), d.attendancePaid);
      add(ded, 'BHXH', ins.bhxh); add(ded, 'BHYT', ins.bhyt); add(ded, 'BHTN', ins.bhtn);
      add(ded, 'Bảo hiểm khác', (ins.total || 0) - (ins.bhxh || 0) - (ins.bhyt || 0) - (ins.bhtn || 0));
      // 'Phạt' chỉ còn ở phiếu lương cũ (trước khi bỏ phạt tiền); phiếu mới luôn 0.
      add(ded, 'Thuế TNCN', d.tax); add(ded, 'Phạt (phiếu cũ)', d.penalty); add(ded, 'Tạm ứng', d.advance); add(ded, 'Khấu trừ khác', d.otherDeductions);
      const income_total = sum(inc, x => x.amount), deduction_total = sum(ded, x => x.amount);
      return { income: inc, deductions: ded, income_total, deduction_total, net: d.net, balanced: income_total - deduction_total === d.net };
    };
    const slipOf = (q) => {
      const s = db.get('SELECT s.*, p.status pstatus, p.locked_at, p.month FROM hr_payslips s JOIN hr_pay_periods p ON p.id = s.period_id WHERE s.id = ?', Number(q.params.id)) || fail(404, 'Không thấy phiếu lương');
      const e = empOf(s.employee_id);
      if (!priv(q, PAY) && (e.user_id !== q.user.id || s.pstatus !== 'locked')) fail(403, e.user_id !== q.user.id ? 'Không có quyền' : 'Kỳ lương chưa được chốt');
      return { s, e, d: JSON.parse(s.data_json) };
    };
    r.get('/api/hr/payslips/:id/lines', r.ANY, (q) => { const { s, d } = slipOf(q); q.audit('view', 'hr_payslip', s.id); return { id: s.id, month: s.month, ...H.slipLines(d), delivery: d.delivery ?? null }; });
    r.post('/api/hr/payroll/periods/:id/send-slips', PAY, (q) => {
      const p = period(Number(q.params.id));
      if (p.status !== 'locked') fail(409, 'Chỉ gửi phiếu lương khi kỳ lương đã được duyệt và chốt');
      let sent = 0; const skipped = [];
      for (const d of H.slipsInScope(q, p.id)) {
        const e = db.get('SELECT * FROM hr_employees WHERE id = ?', d.employee.id);
        if (!e.user_id && !e.email) { skipped.push({ employee_id: e.id, name: e.full_name, reason: 'Chưa có tài khoản hoặc email để gửi' }); db.run(`INSERT OR REPLACE INTO hr_slip_sends(period_id, employee_id, channel, status, note, sent_by) VALUES (?,?,?,?,?,?)`, p.id, e.id, null, 'skipped', 'Thiếu kênh gửi', q.user.id); continue; }
        db.run(`INSERT OR REPLACE INTO hr_slip_sends(period_id, employee_id, channel, status, note, sent_by) VALUES (?,?,?,?,?,?)`, p.id, e.id, e.user_id ? 'app' : 'email', 'sent', e.user_id ? null : 'mock: chưa gọi dịch vụ email thật', q.user.id);
        H.notify(e.user_id, `Phiếu lương tháng ${p.month} đã sẵn sàng`, null, 'hr_payroll'); sent++;
      }
      q.audit('send', 'hr_payslips', p.id, { sent, skipped: skipped.length }); return { sent, skipped, channel_note: 'Kênh app (thông báo trong hệ thống) chạy thật; email là adapter mock, cần đăng ký dịch vụ gửi thư.' };
    });
    r.get('/api/hr/payroll/periods/:id/sends', PAY, (q) => db.all(`SELECT x.*, e.full_name, e.code FROM hr_slip_sends x JOIN hr_employees e ON e.id = x.employee_id WHERE x.period_id = ? ORDER BY x.id`, Number(q.params.id)));
    // Mật khẩu phiếu lương (B-8): người tải tự đặt, tối thiểu 8 ký tự, có chữ và số. Không có mật khẩu mặc định (CCCD chỉ 6 số, dò được).
    // Mật khẩu KHÔNG đi trên URL (nhật ký truy cập của proxy ghi cả query): nhận qua POST, thân JSON { password }. Không lưu ở đâu.
    H.slipPassword = (q) => {
      const pw = typeof q.body?.password === 'string' ? q.body.password : '';
      if (pw.length < 8 || pw.length > 128 || !/[A-Za-z]/.test(pw) || !/\d/.test(pw)) fail(400, 'Mật khẩu tối thiểu 8 ký tự, có cả chữ và số', { field: 'password' });
      return pw;
    };
    H.rejectUrlPassword = (q) => { if (q.query.password != null || q.query.protected != null) fail(400, 'Không gửi mật khẩu trên đường dẫn: dùng POST với thân { "password": "..." } (tối thiểu 8 ký tự, có chữ và số)'); };
    // Tải phiếu lương dạng tệp HTML đã mã hóa AES-256-GCM (PBKDF2-SHA256); mở bằng mật khẩu do người tải đặt (POST).
    // shortcut: tệp HTML mã hóa giữ cho ai cần; bản PDF có mật khẩu là đường chính (modules/hr/docs.js).
    r.get('/api/hr/payslips/:id/protected', r.ANY, () => fail(400, 'Tải bản mã hóa bằng POST với thân { "password": "..." } (tối thiểu 8 ký tự, có chữ và số); không gửi mật khẩu trên đường dẫn'));
    r.post('/api/hr/payslips/:id/protected', r.ANY, (q) => {
      const { s, e, d } = slipOf(q);
      const pw = H.slipPassword(q);
      const L = H.slipLines(d), row = (x) => `<tr><td>${esc(x.label)}</td><td style="text-align:right">${esc(money(x.amount))}</td></tr>`;
      const body = `<h2>Phiếu lương tháng ${esc(d.month)}</h2><p>${esc(d.employee.name)} (${esc(d.employee.code)}), ${esc(d.employee.position || '')}</p>
<table border="1" cellpadding="5" style="border-collapse:collapse;min-width:420px"><tr><th colspan="2">Thu nhập</th></tr>${L.income.map(row).join('')}<tr><th>Tổng thu nhập</th><th style="text-align:right">${esc(money(L.income_total))}</th></tr>
<tr><th colspan="2">Khấu trừ</th></tr>${L.deductions.map(row).join('')}<tr><th>Tổng khấu trừ</th><th style="text-align:right">${esc(money(L.deduction_total))}</th></tr>
<tr><th>THỰC LĨNH</th><th style="text-align:right">${esc(money(L.net))}</th></tr></table>`;
      const salt = nodeCrypto.randomBytes(16), iv = nodeCrypto.randomBytes(12), key = nodeCrypto.pbkdf2Sync(pw, salt, 200000, 32, 'sha256');
      const ci = nodeCrypto.createCipheriv('aes-256-gcm', key, iv), enc = Buffer.concat([ci.update(body, 'utf8'), ci.final(), ci.getAuthTag()]);
      const b64 = (b) => b.toString('base64');
      const html = `<!doctype html><html lang="vi"><meta charset="utf-8"><title>Phiếu lương (đã mã hóa)</title><body style="font-family:Arial;max-width:640px;margin:30px auto">
<h3>Phiếu lương tháng ${esc(d.month)} (đã mã hóa)</h3><form id="f"><label>Mật khẩu <input id="p" type="password" autofocus></label> <button>Mở phiếu</button></form><div id="o"></div>
<script>document.getElementById('f').addEventListener('submit',async function(ev){ev.preventDefault();var u=function(s){return Uint8Array.from(atob(s),function(c){return c.charCodeAt(0)})};
try{var k=await crypto.subtle.importKey('raw',new TextEncoder().encode(document.getElementById('p').value),'PBKDF2',false,['deriveKey']);
var key=await crypto.subtle.deriveKey({name:'PBKDF2',salt:u('${b64(salt)}'),iterations:200000,hash:'SHA-256'},k,{name:'AES-GCM',length:256},false,['decrypt']);
var pt=await crypto.subtle.decrypt({name:'AES-GCM',iv:u('${b64(iv)}')},key,u('${b64(enc)}'));document.getElementById('o').innerHTML=new TextDecoder().decode(pt)}catch(e){document.getElementById('o').textContent='Sai mật khẩu'}});</script></body></html>`;
      q.audit('export', 'hr_payslip', s.id, { protected: true });
      return q.file(html, 'text/html; charset=utf-8', `phieu-luong-${d.month}-${d.employee.code}.html`);
    });
    // Khiếu nại phiếu lương: nhân viên gửi trong hạn (khóa hr.slip_complaint_days, mặc định 30 ngày kể từ ngày chốt kỳ); kế toán xử lý và phản hồi.
    r.post('/api/hr/payslips/:id/complaints', r.ANY, (q) => {
      const { s, e } = slipOf(q);
      if (e.user_id !== q.user.id) fail(403, 'Chỉ nhân viên chủ phiếu gửi khiếu nại');
      const content = String(q.body.content || '').trim(); if (content.length < 10) fail(400, 'Nội dung khiếu nại tối thiểu 10 ký tự', { field: 'content' });
      const days = Number(lk(q.legal, 'hr.slip_complaint_days', 30)), lockedAt = String(s.locked_at || '').slice(0, 10);
      if (lockedAt && daysBetween(lockedAt, today()) > days) fail(409, `Đã quá hạn khiếu nại (${days} ngày kể từ ngày chốt kỳ lương)`);
      if (db.get(`SELECT 1 FROM hr_slip_complaints WHERE payslip_id = ? AND status IN ('open','reviewing')`, s.id)) fail(409, 'Phiếu này đang có khiếu nại chưa xử lý');
      const { id } = db.run('INSERT INTO hr_slip_complaints(payslip_id, employee_id, content) VALUES (?,?,?)', s.id, e.id, content);
      q.audit('create', 'hr_slip_complaint', id, { payslip_id: s.id }); return { id, status: 'open' };
    });
    r.get('/api/hr/payslip-complaints', r.ANY, (q) => {
      const base = `SELECT c.*, e.full_name, e.code, p.month FROM hr_slip_complaints c JOIN hr_employees e ON e.id = c.employee_id JOIN hr_payslips s ON s.id = c.payslip_id JOIN hr_pay_periods p ON p.id = s.period_id`;
      const st = q.query.status ?? null;
      if (priv(q, PAY)) return db.all(base + ' WHERE (? IS NULL OR c.status = ?) ORDER BY c.id DESC LIMIT 300', st, st);
      const me = myEmp(q); return me ? db.all(base + ' WHERE c.employee_id = ? ORDER BY c.id DESC', me.id) : [];
    });
    r.post('/api/hr/payslip-complaints/:id/respond', PAY, (q) => {
      const c = db.get('SELECT * FROM hr_slip_complaints WHERE id = ?', Number(q.params.id)) || fail(404, 'Không thấy khiếu nại');
      const e = empOf(c.employee_id), st = q.body.status;
      if (!['reviewing', 'resolved', 'rejected'].includes(st)) fail(400, 'Trạng thái phải là reviewing, resolved hoặc rejected');
      if (['resolved', 'rejected'].includes(st) && String(q.body.response || '').trim().length < 5) fail(400, 'Cần phản hồi cho nhân viên (tối thiểu 5 ký tự)', { field: 'response' });
      if (['resolved', 'rejected'].includes(c.status)) fail(409, 'Khiếu nại đã xử lý xong');
      db.run('UPDATE hr_slip_complaints SET status = ?, response = ?, handled_by = ?, handled_at = CURRENT_TIMESTAMP WHERE id = ?', st, q.body.response || null, q.user.id, c.id);
      H.notify(e.user_id, `Khiếu nại phiếu lương: ${{ reviewing: 'đang xem xét', resolved: 'đã xử lý', rejected: 'không chấp nhận' }[st]}`, q.body.response || null, 'hr_payroll');
      q.audit(st, 'hr_slip_complaint', c.id); return { ok: true, status: st };
    });

    // ================= NS-18 Thuế TNCN: ủy quyền quyết toán, chứng từ khấu trừ =================
    r.get('/api/hr/tax/authorizations', PAY, (q) => {
      const y = Number(q.query.year) || new Date().getFullYear();
      return db.all(`SELECT e.id employee_id, e.code, e.full_name, e.tax_code, e.branch_id, COALESCE(a.authorized, 0) authorized, a.note FROM hr_employees e
        LEFT JOIN hr_tax_auth a ON a.employee_id = e.id AND a.year = ? WHERE e.status <> 'resigned' ORDER BY e.id`, y).map(x => ({ ...x, year: y }));
    });
    r.put('/api/hr/tax/authorizations', PAY, (q) => {
      const e = empOf(Number(q.body.employee_id)), y = Number(q.body.year);
      if (!(y >= 2020 && y <= 2100)) fail(400, 'Năm không hợp lệ');
      db.run(`INSERT INTO hr_tax_auth(employee_id, year, authorized, note, by_user) VALUES (?,?,?,?,?) ON CONFLICT(employee_id, year) DO UPDATE SET authorized = excluded.authorized, note = excluded.note, by_user = excluded.by_user, at = CURRENT_TIMESTAMP`,
        e.id, y, q.body.authorized === false ? 0 : 1, q.body.note || null, q.user.id);
      q.audit('set', 'hr_tax_auth', e.id, { year: y, authorized: q.body.authorized !== false }); return { ok: true };
    });
    // Chứng từ khấu trừ thuế năm của một nhân viên (mẫu 03/TNCN dạng minh họa, cần kế toán đối chiếu mẫu hiện hành).
    r.get('/api/hr/tax/certificate', r.ANY, (q) => {
      const y = Number(q.query.year); if (!(y >= 2020 && y <= 2100)) fail(400, 'Năm không hợp lệ');
      const e = q.query.employee_id && priv(q, PAY) ? empOf(Number(q.query.employee_id)) : (myEmp(q) || fail(404, 'Tài khoản chưa liên kết hồ sơ nhân viên'));
      const slips = db.all(`SELECT s.data_json, p.month FROM hr_payslips s JOIN hr_pay_periods p ON p.id = s.period_id WHERE s.employee_id = ? AND p.status = 'locked' AND substr(p.month,1,4) = ? ORDER BY p.month`, e.id, String(y)).map(x => JSON.parse(x.data_json));
      const t = { income: sum(slips, d => d.gross), exempt: sum(slips, d => d.taxExempt), insurance: sum(slips, d => d.insurance.employee.total), deduction: sum(slips, d => d.familyDeduction), tax: sum(slips, d => d.tax) };
      q.audit('export', 'hr_tax_certificate', e.id, { year: y });
      const html = `<!doctype html><html lang="vi"><meta charset="utf-8"><title>Chứng từ khấu trừ thuế TNCN ${y}</title><body style="font-family:Arial;max-width:680px;margin:24px auto">
<h2 style="text-align:center">CHỨNG TỪ KHẤU TRỪ THUẾ THU NHẬP CÁ NHÂN năm ${y}</h2><p style="text-align:center;color:#666">Bản minh họa theo mẫu 03/TNCN, cần kế toán đối chiếu mẫu hiện hành trước khi phát hành</p>
<p>Người nộp thuế: <b>${esc(e.full_name)}</b> (${esc(e.code)}); MST: ${esc(e.tax_code || 'chưa có')}</p>
<table border="1" cellpadding="6" style="border-collapse:collapse;width:100%"><tr><td>Số tháng có phát sinh</td><td align="right">${slips.length}</td></tr>
<tr><td>Tổng thu nhập chịu thuế đã chi trả</td><td align="right">${esc(money(t.income - t.exempt))}</td></tr><tr><td>Các khoản bảo hiểm bắt buộc</td><td align="right">${esc(money(t.insurance))}</td></tr>
<tr><td>Các khoản giảm trừ gia cảnh</td><td align="right">${esc(money(t.deduction))}</td></tr><tr><td><b>Số thuế đã khấu trừ</b></td><td align="right"><b>${esc(money(t.tax))}</b></td></tr></table></body></html>`;
      return q.file(html, 'text/html; charset=utf-8');
    });

    // ================= NS-21 Báo cáo nhân sự và lương =================
    // Mọi báo cáo: lọc theo kỳ (month hoặc from_month..to_month), phòng ban, chi nhánh/khu vực (trong phạm vi 'staff'); xuất CSV (format=csv).
    // Báo cáo có số tiền lương chỉ cho người có quyền hr.salary.view. Bảng lương lấy từ các kỳ đã chốt (include_draft=1 để xem cả nháp).
    const SALARY_TYPES = new Set(['payroll', 'cost_ratio', 'commission', 'insurance_tax', 'advances']);
    const TYPES = { payroll: 'Bảng lương tổng hợp', cost_ratio: 'Chi phí lương trên doanh thu', commission: 'Hoa hồng theo bác sĩ/nhóm dịch vụ', attendance: 'Chấm công, đi trễ, nghỉ phép',
      overtime: 'Tăng ca', turnover: 'Biến động nhân sự', expiring: 'Chứng chỉ và hợp đồng sắp hết hạn', insurance_tax: 'Bảo hiểm và thuế TNCN', advances: 'Số dư tạm ứng', structure: 'Cơ cấu nhân sự' };
    const monthsOf = (q) => {
      const a = q.query.from_month || q.query.month || today().slice(0, 7), b = q.query.to_month || q.query.month || a;
      if (!/^\d{4}-\d{2}$/.test(a) || !/^\d{4}-\d{2}$/.test(b) || b < a) fail(400, 'Kỳ báo cáo không hợp lệ (month hoặc from_month..to_month, YYYY-MM)');
      return [a, b];
    };
    const scopedEmps = (q) => {
      const sc = q.scope.sql('branch_id', 'staff'), rg = H.regionFilter(q, 'branch_id');
      let rows = db.all(`SELECT * FROM hr_employees WHERE ${sc.sql} ${rg.sql ? 'AND ' + rg.sql : ''} ORDER BY id`, ...sc.params, ...rg.params);
      if (q.query.branch_id) { if (!q.scope.has(Number(q.query.branch_id), 'staff')) fail(403, 'Chi nhánh ngoài phạm vi của bạn'); rows = rows.filter(e => e.branch_id === Number(q.query.branch_id)); }
      if (q.query.department) rows = rows.filter(e => e.department === q.query.department);
      return rows;
    };
    const REPORTS = {
      payroll(q, emps) {
        const [a, b] = monthsOf(q), by = ['department', 'position', 'branch', 'employee'].includes(q.query.group_by) ? q.query.group_by : 'department';
        const ids = new Map(emps.map(e => [e.id, e])), groups = new Map(), allStaff = new Set();
        const ps = db.all(`SELECT * FROM hr_pay_periods WHERE month >= ? AND month <= ? ${q.query.include_draft === '1' ? '' : "AND status = 'locked'"} ORDER BY month`, a, b);
        for (const p of ps) for (const row of db.all('SELECT employee_id, data_json FROM hr_payslips WHERE period_id = ?', p.id)) {
          const e = ids.get(row.employee_id); if (!e) continue;
          const d = JSON.parse(row.data_json), key = by === 'employee' ? `${e.code} ${e.full_name}` : by === 'branch' ? `Chi nhánh ${e.branch_id}` : (e[by] || '(chưa gán)');
          const g = groups.get(key) ?? { group: key, staff: new Set(), slips: 0, gross: 0, insurance_employee: 0, insurance_employer: 0, tax: 0, attendance_cut: 0, penalty: 0, advance: 0, net: 0 };
          g.staff.add(e.id); allStaff.add(e.id); g.slips++; g.gross += d.gross; g.insurance_employee += d.insurance.employee.total; g.insurance_employer += d.insurance.employer.total; g.tax += d.tax;
          g.attendance_cut += d.attendanceCut || 0; g.penalty += d.penalty || 0; g.advance += d.advance || 0; g.net += d.net;
          groups.set(key, g);
        }
        const rows = [...groups.values()].map(g => ({ ...g, staff: g.staff.size }));
        // Trừ chuyên cần: thưởng chuyên cần giảm do vi phạm (đã nằm trong tổng thu nhập, không phải khoản trừ lương). Cột "Phạt" chỉ hiện khi có phiếu cũ.
        const oldPenalty = sum(rows, x => x.penalty);
        return { columns: [['group', 'Nhóm'], ['staff', 'Số NV'], ['slips', 'Số phiếu'], ['gross', 'Tổng thu nhập'], ['insurance_employee', 'BH người lao động'], ['insurance_employer', 'BH đơn vị'], ['tax', 'Thuế TNCN'],
          ['attendance_cut', 'Trừ thưởng chuyên cần'], ...(oldPenalty ? [['penalty', 'Phạt (phiếu cũ)']] : []), ['advance', 'Trừ tạm ứng'], ['net', 'Thực lĩnh']],
          rows, total: { group: 'Tổng', staff: allStaff.size, slips: sum(rows, x => x.slips), gross: sum(rows, x => x.gross), insurance_employee: sum(rows, x => x.insurance_employee), insurance_employer: sum(rows, x => x.insurance_employer),
            tax: sum(rows, x => x.tax), attendance_cut: sum(rows, x => x.attendance_cut), penalty: oldPenalty, advance: sum(rows, x => x.advance), net: sum(rows, x => x.net) }, periods: ps.map(p => ({ month: p.month, status: p.status })) };
      },
      cost_ratio(q, emps) {
        const [a, b] = monthsOf(q), ids = new Set(emps.map(e => e.id)), rows = [];
        const sc = q.scope.sql('branch_id', 'reports');
        for (const p of db.all(`SELECT * FROM hr_pay_periods WHERE month >= ? AND month <= ? ${q.query.include_draft === '1' ? '' : "AND status = 'locked'"} ORDER BY month`, a, b)) {
          const slips = db.all('SELECT employee_id, data_json FROM hr_payslips WHERE period_id = ?', p.id).filter(s => ids.has(s.employee_id)).map(s => JSON.parse(s.data_json));
          const cost = sum(slips, d => d.gross) + sum(slips, d => d.insurance.employer.total);
          const revenue = hasTable('fin_receipts') ? db.get(`SELECT COALESCE(SUM(patient_due),0) v FROM fin_receipts WHERE status = 'active' AND substr(created_at,1,7) = ? AND ${sc.sql}`, p.month, ...sc.params).v : null;
          rows.push({ month: p.month, labor_cost: cost, revenue, ratio_pct: revenue ? Math.round(cost * 1000 / revenue) / 10 : null });
        }
        return { columns: [['month', 'Tháng'], ['labor_cost', 'Chi phí lương (gồm BH đơn vị)'], ['revenue', 'Doanh thu (biên lai)'], ['ratio_pct', 'Tỷ lệ %']], rows, total: { month: 'Tổng', labor_cost: sum(rows, x => x.labor_cost), revenue: sum(rows, x => x.revenue), ratio_pct: null } };
      },
      commission(q, emps) {
        const [a, b] = monthsOf(q), ids = new Map(emps.map(e => [e.id, e])), by = q.query.group_by === 'category' ? 'category' : 'employee', g = new Map();
        for (const p of db.all(`SELECT * FROM hr_pay_periods WHERE month >= ? AND month <= ? ${q.query.include_draft === '1' ? '' : "AND status = 'locked'"}`, a, b))
          for (const s of db.all('SELECT employee_id, data_json FROM hr_payslips WHERE period_id = ?', p.id)) {
            const e = ids.get(s.employee_id); if (!e) continue; const d = JSON.parse(s.data_json);
            for (const l of d.commission_lines || []) {
              const key = by === 'category' ? (l.category || '(khác)') : `${e.code} ${e.full_name}`, x = g.get(key) ?? { group: key, lines: 0, base: 0 };
              x.lines++; x.base += l.base || 0; g.set(key, x);
            }
          }
        const rows = [...g.values()]; return { columns: [['group', by === 'category' ? 'Nhóm dịch vụ' : 'Bác sĩ/nhân viên'], ['lines', 'Số dòng'], ['base', 'Giá trị tính hoa hồng']], rows, total: { group: 'Tổng', lines: sum(rows, x => x.lines), base: sum(rows, x => x.base) } };
      },
      attendance(q, emps) {
        const [a, b] = monthsOf(q), from = a + '-01', to = addDays(addMonths(b + '-01', 1), -1);
        const rows = emps.filter(e => e.status !== 'resigned').map(e => {
          const at = db.all('SELECT * FROM hr_attendance WHERE employee_id = ? AND work_date >= ? AND work_date <= ?', e.id, from, to);
          const lv = db.all(`SELECT type, days FROM hr_leaves WHERE employee_id = ? AND status = 'approved' AND from_date <= ? AND to_date >= ?`, e.id, to, from);
          return { employee: `${e.code} ${e.full_name}`, department: e.department || '', work_days: sum(at, x => x.day_value ?? 1), late_count: at.filter(x => x.late_min > 0).length, late_min: sum(at, x => x.late_min), early_count: at.filter(x => x.early_min > 0).length,
            leave_paid: sum(lv.filter(x => x.type !== 'unpaid'), x => x.days), leave_unpaid: sum(lv.filter(x => x.type === 'unpaid'), x => x.days) };
        });
        return { columns: [['employee', 'Nhân viên'], ['department', 'Phòng ban'], ['work_days', 'Ngày công'], ['late_count', 'Đi trễ (lần)'], ['late_min', 'Phút trễ'], ['early_count', 'Về sớm (lần)'], ['leave_paid', 'Nghỉ có lương'], ['leave_unpaid', 'Nghỉ không lương']], rows,
          total: { employee: 'Tổng', work_days: sum(rows, x => x.work_days), late_count: sum(rows, x => x.late_count), late_min: sum(rows, x => x.late_min), early_count: sum(rows, x => x.early_count), leave_paid: sum(rows, x => x.leave_paid), leave_unpaid: sum(rows, x => x.leave_unpaid) } };
      },
      overtime(q, emps) {
        const [a, b] = monthsOf(q), from = a + '-01', to = addDays(addMonths(b + '-01', 1), -1), rows = [];
        for (const e of emps) {
          const o = db.all(`SELECT hours, day_type, settle FROM hr_overtime WHERE employee_id = ? AND status = 'approved' AND work_date >= ? AND work_date <= ?`, e.id, from, to); if (!o.length) continue;
          const h = (t) => sum(o.filter(x => x.day_type === t), x => x.hours);
          rows.push({ employee: `${e.code} ${e.full_name}`, weekday: h('weekday'), weekly_off: h('weekly_off'), holiday: h('holiday'), comp: sum(o.filter(x => x.settle === 'comp'), x => x.hours), total: sum(o, x => x.hours) });
        }
        return { columns: [['employee', 'Nhân viên'], ['weekday', 'Ngày thường (giờ)'], ['weekly_off', 'Ngày nghỉ (giờ)'], ['holiday', 'Ngày lễ (giờ)'], ['comp', 'Nghỉ bù (giờ)'], ['total', 'Tổng giờ']], rows,
          total: { employee: 'Tổng', weekday: sum(rows, x => x.weekday), weekly_off: sum(rows, x => x.weekly_off), holiday: sum(rows, x => x.holiday), comp: sum(rows, x => x.comp), total: sum(rows, x => x.total) } };
      },
      turnover(q, emps) {
        const [a, b] = monthsOf(q), from = a + '-01', to = addDays(addMonths(b + '-01', 1), -1);
        const joined = emps.filter(e => e.join_date >= from && e.join_date <= to), left = emps.filter(e => e.status === 'resigned' && e.resigned_at && e.resigned_at.slice(0, 10) >= from && e.resigned_at.slice(0, 10) <= to);
        const startN = emps.filter(e => e.join_date < from && !(e.status === 'resigned' && e.resigned_at && e.resigned_at.slice(0, 10) < from)).length, endN = startN + joined.length - left.length;
        const avg = (startN + endN) / 2, rows = [...joined.map(e => ({ kind: 'Vào làm', employee: `${e.code} ${e.full_name}`, date: e.join_date, department: e.department || '' })), ...left.map(e => ({ kind: 'Nghỉ việc', employee: `${e.code} ${e.full_name}`, date: e.resigned_at.slice(0, 10), department: e.department || '' }))];
        return { columns: [['kind', 'Loại'], ['employee', 'Nhân viên'], ['date', 'Ngày'], ['department', 'Phòng ban']], rows, total: { start: startN, end: endN, joined: joined.length, left: left.length, turnover_pct: avg ? Math.round(left.length * 1000 / avg) / 10 : 0 } };
      },
      expiring(q, emps) {
        const n = Math.min(Number(q.query.days) || 90, 3650), t = today(), lim = addDays(t, n), ids = new Map(emps.map(e => [e.id, e])), rows = [];
        for (const l of db.all(`SELECT * FROM hr_licenses WHERE status = 'active' AND expires_at IS NOT NULL AND substr(expires_at,1,10) <= ? ORDER BY expires_at`, lim)) { const e = ids.get(l.employee_id); if (e && e.status !== 'resigned') rows.push({ kind: 'Chứng chỉ', employee: `${e.code} ${e.full_name}`, doc: `${l.type || ''} ${l.number || ''}`.trim(), expires_at: l.expires_at.slice(0, 10), days_left: daysBetween(t, l.expires_at.slice(0, 10)) }); }
        for (const c of db.all(`SELECT * FROM hr_contracts WHERE status = 'active' AND end_date IS NOT NULL AND substr(end_date,1,10) <= ? ORDER BY end_date`, lim)) { const e = ids.get(c.employee_id); if (e && e.status !== 'resigned') rows.push({ kind: 'Hợp đồng', employee: `${e.code} ${e.full_name}`, doc: c.number || '', expires_at: c.end_date.slice(0, 10), days_left: daysBetween(t, c.end_date.slice(0, 10)) }); }
        return { columns: [['kind', 'Loại'], ['employee', 'Nhân viên'], ['doc', 'Số'], ['expires_at', 'Hết hạn'], ['days_left', 'Còn (ngày)']], rows, total: { kind: 'Tổng', employee: rows.length } };
      },
      insurance_tax(q, emps) {
        const [a, b] = monthsOf(q), ids = new Map(emps.map(e => [e.id, e])), g = new Map();
        for (const p of db.all(`SELECT * FROM hr_pay_periods WHERE month >= ? AND month <= ? ${q.query.include_draft === '1' ? '' : "AND status = 'locked'"}`, a, b))
          for (const s of db.all('SELECT employee_id, data_json FROM hr_payslips WHERE period_id = ?', p.id)) {
            const e = ids.get(s.employee_id); if (!e) continue; const d = JSON.parse(s.data_json), x = g.get(e.id) ?? { employee: `${e.code} ${e.full_name}`, bhxh: 0, bhyt: 0, bhtn: 0, employee_total: 0, employer_total: 0, tax: 0 };
            x.bhxh += d.insurance.employee.bhxh || 0; x.bhyt += d.insurance.employee.bhyt || 0; x.bhtn += d.insurance.employee.bhtn || 0; x.employee_total += d.insurance.employee.total; x.employer_total += d.insurance.employer.total; x.tax += d.tax; g.set(e.id, x);
          }
        const rows = [...g.values()]; return { columns: [['employee', 'Nhân viên'], ['bhxh', 'BHXH NLĐ'], ['bhyt', 'BHYT NLĐ'], ['bhtn', 'BHTN NLĐ'], ['employee_total', 'Tổng BH NLĐ'], ['employer_total', 'Tổng BH đơn vị'], ['tax', 'Thuế TNCN']], rows,
          total: { employee: 'Tổng', bhxh: sum(rows, x => x.bhxh), bhyt: sum(rows, x => x.bhyt), bhtn: sum(rows, x => x.bhtn), employee_total: sum(rows, x => x.employee_total), employer_total: sum(rows, x => x.employer_total), tax: sum(rows, x => x.tax) } };
      },
      advances(q, emps) {
        const ids = new Map(emps.map(e => [e.id, e])), rows = db.all(`SELECT employee_id, SUM(amount) amount, SUM(repaid) repaid FROM hr_advances WHERE status = 'paid' GROUP BY employee_id`).filter(x => ids.has(x.employee_id) && x.amount - x.repaid > 0)
          .map(x => { const e = ids.get(x.employee_id); return { employee: `${e.code} ${e.full_name}`, amount: x.amount, repaid: x.repaid, balance: x.amount - x.repaid }; });
        return { columns: [['employee', 'Nhân viên'], ['amount', 'Đã chi'], ['repaid', 'Đã trừ'], ['balance', 'Dư nợ']], rows, total: { employee: 'Tổng', amount: sum(rows, x => x.amount), repaid: sum(rows, x => x.repaid), balance: sum(rows, x => x.balance) } };
      },
      structure(q, emps) {
        const act = emps.filter(e => e.status !== 'resigned'), yr = new Date().getFullYear(), band = (e) => { const a = yr - Number(String(e.dob).slice(0, 4)); return a < 25 ? 'Dưới 25 tuổi' : a < 35 ? '25-34 tuổi' : a < 45 ? '35-44 tuổi' : a < 55 ? '45-54 tuổi' : 'Từ 55 tuổi'; };
        const cnt = (dim, f) => { const m = new Map(); for (const e of act) { const k = f(e) || '(chưa có)'; m.set(k, (m.get(k) || 0) + 1); } return [...m].map(([value, count]) => ({ dimension: dim, value, count })); };
        const rows = [...cnt('Độ tuổi', band), ...cnt('Trình độ', e => e.education), ...cnt('Phòng ban', e => e.department), ...cnt('Chức danh', e => e.position)];
        return { columns: [['dimension', 'Tiêu chí'], ['value', 'Giá trị'], ['count', 'Số NV']], rows, total: { dimension: 'Tổng nhân viên đang làm', count: act.length } };
      },
    };
    r.get('/api/hr/reports', VIEW, (q) => ({ types: Object.entries(TYPES).map(([key, title]) => ({ key, title, salary: SALARY_TYPES.has(key), allowed: !SALARY_TYPES.has(key) || q.user.can('hr.salary.view') })) }));
    r.get('/api/hr/reports/:type', VIEW, (q) => {
      const t = q.params.type, fn = REPORTS[t]; if (!fn) fail(404, 'Loại báo cáo không tồn tại');
      if (SALARY_TYPES.has(t) && !q.user.can('hr.salary.view')) fail(403, 'Báo cáo có số liệu lương chỉ dành cho người có quyền xem lương');
      const out = fn(q, scopedEmps(q));
      q.audit(q.query.format === 'csv' ? 'export' : 'view', 'hr_report', null, { type: t, rows: out.rows.length });
      if (q.query.format === 'csv') return csv([out.columns.map(c => c[1]), ...out.rows.map(x => out.columns.map(c => x[c[0]] ?? '')), out.columns.map((c, i) => i === 0 ? 'Tổng' : (out.total?.[c[0]] ?? ''))], `bao-cao-${t}.csv`, q);
      return { type: t, title: TYPES[t], columns: out.columns.map(([key, label]) => ({ key, label })), rows: out.rows, total: out.total, periods: out.periods };
    });

    // ================= NS-27 Hạch toán lương, hàng đợi tích hợp, trạng thái nhân viên =================
    // Bút toán theo TT 200/2014 (tài khoản mặc định, kế toán có thể đổi): Nợ 6421 / Có 334 (lương); Nợ 6421 / Có 3383,3384,3386 (BH đơn vị);
    // Nợ 334 / Có 3383,3384,3386 (BH người lao động), 3335 (thuế TNCN), 141 (tạm ứng), 3388 (khấu trừ khác; phạt chỉ còn ở phiếu cũ); Nợ 334 / Có 112 (chi lương).
    // Trừ thưởng chuyên cần không phải khoản khấu trừ: thưởng thực trả đã nhỏ hơn, nằm sẵn trong tổng thu nhập (chi phí lương).
    const journalOf = (q, p) => {
      const slips = H.slipsInScope(q, p.id), lines = [], dr = (acct, amount, extra = {}) => amount && lines.push({ account: acct, debit: amount, credit: 0, ...extra }), cr = (acct, amount, extra = {}) => amount && lines.push({ account: acct, debit: 0, credit: amount, ...extra });
      const depts = new Map();
      for (const d of slips) { const k = db.get('SELECT department, branch_id FROM hr_employees WHERE id = ?', d.employee.id); const key = (k?.department || '(chưa gán)') + '|' + (k?.branch_id ?? 1); const x = depts.get(key) ?? { department: k?.department || '(chưa gán)', branch_id: k?.branch_id ?? 1, gross: 0, employer: 0 }; x.gross += d.gross; x.employer += d.insurance.employer.total; depts.set(key, x); }
      for (const x of depts.values()) { dr('6421', x.gross, { memo: 'Chi phí lương', cost_center: x.department, branch_id: x.branch_id }); dr('6421', x.employer, { memo: 'BH phần đơn vị', cost_center: x.department, branch_id: x.branch_id }); }
      cr('334', sum(slips, d => d.gross), { memo: 'Phải trả người lao động' });
      for (const [side, key] of [['employer', 'employer'], ['employee', 'employee']]) {
        const acc = (f) => sum(slips, d => d.insurance[side][f]);
        const parts = [['3383', acc('bhxh')], ['3384', acc('bhyt')], ['3386', acc('bhtn')]], rest = acc('total') - parts.reduce((t, x) => t + x[1], 0);
        for (const [a, v] of parts) cr(a, v, { memo: key === 'employer' ? 'BH phần đơn vị' : 'BH phần người lao động' });
        if (rest) cr('3383', rest, { memo: 'BH khác (' + key + ')' });
      }
      const empIns = sum(slips, d => d.insurance.employee.total);
      const oldPen = sum(slips, d => d.penalty || 0), other = sum(slips, d => d.otherDeductions || 0);
      dr('334', empIns + sum(slips, d => d.tax) + oldPen + sum(slips, d => d.advance || 0) + other, { memo: 'Khấu trừ vào lương' });
      cr('3335', sum(slips, d => d.tax), { memo: 'Thuế TNCN khấu trừ' }); cr('141', sum(slips, d => d.advance || 0), { memo: 'Trừ tạm ứng' }); cr('3388', oldPen + other, { memo: oldPen ? 'Phạt (phiếu cũ), khấu trừ khác' : 'Khấu trừ khác' });
      // Đơn vị đóng BH: ghi Nợ 6421 ở trên đã gồm; thanh toán lương
      dr('334', sum(slips, d => d.net), { memo: 'Chi lương' }); cr('112', sum(slips, d => d.net), { memo: 'Chuyển khoản lương' });
      const debit = sum(lines, l => l.debit), credit = sum(lines, l => l.credit);
      return { period: p.month, status: p.status, lines, total_debit: debit, total_credit: credit, balanced: debit === credit, slips: slips.length };
    };
    r.get('/api/hr/payroll/periods/:id/journal', PAY, (q) => { const p = period(Number(q.params.id)); q.audit('view', 'hr_journal', p.id); return journalOf(q, p); });
    const enqueue = (kind, ref, payload) => db.run('INSERT INTO hr_outbox(kind, ref, payload_json, next_at) VALUES (?,?,?,?)', kind, ref, JSON.stringify(payload), new Date().toISOString()).id;
    H.enqueue = enqueue;
    // Gửi một mục đi: journal -> ctx.services.accounting.postJournal; employee_status -> các bên đăng ký qua ctx.services.hrEvents.subscribe.
    const deliver = (row) => {
      const payload = JSON.parse(row.payload_json);
      if (row.kind === 'payroll_journal') {
        const svc = ctx.services.accounting;
        if (!svc?.postJournal) throw new Error('Chưa có dịch vụ kế toán nhận bút toán (ctx.services.accounting.postJournal)');
        // ref lấy từ dòng hàng đợi (tháng + phạm vi, ổn định theo kỳ lương, không theo băm nội dung): tính lại ra số khác thì sổ cái trả 409
        // (đã ghi với nội dung khác) và mục nằm ở trạng thái lỗi để kế toán xử lý, không thành bút toán thứ hai.
        const month = String(payload.period || '');
        if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new Error('Bút toán lương thiếu kỳ (period YYYY-MM)');
        const [y, m] = month.split('-').map(Number);
        svc.postJournal({ ...payload, source: 'hr_payroll', ref: row.ref, date: `${month}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}` });
      } else {
        const subs = ctx.services.hrEvents?.subscribers || [];
        for (const f of subs) f(row.kind, payload);
      }
    };
    H.processOutbox = () => {
      let sent = 0, failed = 0;
      for (const row of db.all(`SELECT * FROM hr_outbox WHERE status IN ('pending','failed') AND (next_at IS NULL OR next_at <= ?) ORDER BY id LIMIT 200`, new Date().toISOString())) {
        try { deliver(row); db.run(`UPDATE hr_outbox SET status = 'sent', attempts = attempts + 1, sent_at = CURRENT_TIMESTAMP, last_error = NULL WHERE id = ?`, row.id); sent++; }
        catch (e) {
          const n = row.attempts + 1; failed++;
          db.run('UPDATE hr_outbox SET status = ?, attempts = ?, last_error = ?, next_at = ? WHERE id = ?', n >= MAX_RETRY ? 'dead' : 'failed', n, String(e.message).slice(0, 300), new Date(Date.now() + 60000 * n).toISOString(), row.id);
        }
      }
      return { sent, failed };
    };
    ctx.services.hrEvents ??= { subscribers: [], subscribe(fn) { this.subscribers.push(fn); } };
    r.post('/api/hr/payroll/periods/:id/journal/post', LOCK, (q) => {
      const p = period(Number(q.params.id));
      if (p.status !== 'locked') fail(409, 'Chỉ hạch toán kỳ lương đã chốt');
      const j = journalOf(q, p); if (!j.balanced) fail(500, 'Bút toán không cân Nợ/Có');
      if (db.get(`SELECT 1 FROM hr_outbox WHERE kind = 'payroll_journal' AND ref = ? AND status IN ('pending','failed','sent')`, `${p.month}:${q.scope.isOwner ? 'all' : q.user.branch_id}`)) fail(409, 'Kỳ này đã được đưa vào hàng đợi hạch toán');
      const id = enqueue('payroll_journal', `${p.month}:${q.scope.isOwner ? 'all' : q.user.branch_id}`, j); const res = H.processOutbox();
      q.audit('post', 'hr_journal', p.id, { outbox_id: id }); return { outbox_id: id, ...res, status: db.get('SELECT status, last_error FROM hr_outbox WHERE id = ?', id) };
    });
    r.get('/api/hr/outbox', PAY, (q) => db.all(`SELECT id, kind, ref, status, attempts, last_error, next_at, created_at, sent_at FROM hr_outbox WHERE (? IS NULL OR status = ?) ORDER BY id DESC LIMIT 200`, q.query.status ?? null, q.query.status ?? null));
    r.post('/api/hr/outbox/run', PAY, (q) => { const x = H.processOutbox(); q.audit('run', 'hr_outbox', null, x); return x; });
    r.post('/api/hr/outbox/:id/retry', PAY, (q) => {
      const row = db.get('SELECT * FROM hr_outbox WHERE id = ?', Number(q.params.id)) || fail(404, 'Không thấy mục');
      if (row.status === 'sent') fail(409, 'Mục đã gửi');
      db.run(`UPDATE hr_outbox SET status = 'pending', attempts = 0, next_at = ? WHERE id = ?`, new Date().toISOString(), row.id);
      q.audit('retry', 'hr_outbox', row.id); return { ...H.processOutbox() };
    });
    // Trạng thái nhân viên theo tài khoản: các module khác đọc trực tiếp (tức thời) qua ctx.services.hrStaff.statusOf(userId).
    H.statusOfUser = (userId) => {
      const e = db.get('SELECT * FROM hr_employees WHERE user_id = ?', Number(userId));
      if (!e) return { managed: false };
      const t = today(), resigned = e.status === 'resigned' && (!e.resigned_at || e.resigned_at.slice(0, 10) <= t);
      return { managed: true, employee_id: e.id, status: e.status, resigned, resigned_at: e.resigned_at, license_valid: H.hasValidLicense(e.id, t), can_practice: !resigned && H.hasValidLicense(e.id, t) };
    };
    r.get('/api/hr/staff-status/:user_id', ['hr', 'manager', 'accountant'], (q) => H.statusOfUser(q.params.user_id));
  },
};
