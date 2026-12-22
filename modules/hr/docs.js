// Tài liệu PDF của Nhân sự (Đợt 9): hợp đồng lao động (NS-04), phiếu lương (NS-20) và báo "phiếu lương đã sẵn sàng" khi chốt kỳ.
// Dựng bằng core/pdf.js. Phiếu lương chỉ tải được SAU KHI kỳ đã chốt (kể cả với người có quyền lương).
// Mật khẩu PDF không bắt buộc: POST /api/hr/payslips/:id/pdf với thân { password } (tối thiểu 8 ký tự, có chữ và số) cho PDF mở bằng mật khẩu (AES-256).
// Không có mật khẩu mặc định và mật khẩu không đi trên URL (GET có ?password / ?protected: 400). Bản HTML mã hóa: POST /api/hr/payslips/:id/protected.
const pdf = require('../../core/pdf');

const TYPE_NAME = { probation: 'HỢP ĐỒNG THỬ VIỆC', fixed: 'HỢP ĐỒNG LAO ĐỘNG XÁC ĐỊNH THỜI HẠN', indefinite: 'HỢP ĐỒNG LAO ĐỘNG KHÔNG XÁC ĐỊNH THỜI HẠN', service: 'HỢP ĐỒNG CỘNG TÁC VIÊN / DỊCH VỤ' };
const EMAIL_RE = /^[^\s@<>"',;]{1,64}@[^\s@<>"',;]{1,190}\.[A-Za-z]{2,}$/;
const mmyyyy = (month) => String(month).slice(5, 7) + '/' + String(month).slice(0, 4);

module.exports = {
  migrate(db) {
    db.exec(`CREATE TABLE IF NOT EXISTS hr_payslip_notices(      -- đã báo phiếu lương khi chốt kỳ (mỗi kênh một lần, chốt lại / gọi lại không báo lặp)
      id INTEGER PRIMARY KEY, period_id INTEGER NOT NULL REFERENCES hr_pay_periods(id), employee_id INTEGER NOT NULL REFERENCES hr_employees(id),
      channel TEXT NOT NULL, at TEXT DEFAULT CURRENT_TIMESTAMP, UNIQUE(period_id, employee_id, channel));`);
  },

  routes(r, ctx, H) {
    const { db, fail } = ctx;
    const { HR, PAY, priv, empOf, esc, money } = H;
    const clinicName = (branchId) => db.get('SELECT name FROM branches WHERE id = ?', branchId || 1)?.name || ctx.tenant?.name || 'Phòng khám';
    const send = (q, buf, name) => q.file(buf, 'application/pdf', name);
    const build = (fn) => { try { return fn(); } catch (e) { fail(500, 'Không tạo được PDF: ' + e.message); } };

    // ---------- PDF hợp đồng lao động ----------
    r.get('/api/hr/contracts/:id/pdf', r.ANY, (q) => {
      const c = db.get('SELECT * FROM hr_contracts WHERE id = ?', Number(q.params.id)) || fail(404, 'Không thấy hợp đồng');
      const e = empOf(c.employee_id);
      if (!priv(q, HR.concat('accountant')) && e.user_id !== q.user.id) fail(403, 'Không có quyền');   // nhân viên tải hợp đồng của chính mình
      const canSal = q.user.can('hr.salary.view') || e.user_id === q.user.id;
      const apps = canSal ? db.all('SELECT * FROM hr_contract_appendices WHERE contract_id = ? ORDER BY effective_from', c.id) : [];
      const al = JSON.parse(c.allowances_json || '[]');
      const org = clinicName(e.branch_id), title = TYPE_NAME[c.type] || 'HỢP ĐỒNG';
      const buf = build(() => {
        const d = pdf.create({ title: `${title} ${c.number || ''}`.trim(), author: org });
        d.footer(({ page, pages }) => ({ left: c.number || '', right: `Trang ${page}/${pages}` }));
        d.text('CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM', { align: 'center', bold: true, size: 11, gap: 0 });
        d.text('Độc lập - Tự do - Hạnh phúc', { align: 'center', gap: 14 });
        d.heading(title, 1);
        d.text('Số: ' + (c.number || ''), { align: 'center', gap: 12 });
        d.text(`Bên A (Người sử dụng lao động): ${org}`, { bold: true });
        d.text(`Bên B (Người lao động): ${e.full_name} (${e.code}), sinh ngày ${e.dob}`, { bold: true, gap: 10 });
        d.heading('Điều 1. Thời hạn và công việc', 3);
        d.text(`Loại hợp đồng: ${TYPE_NAME[c.type] || c.type}. Từ ngày ${c.start_date}${c.end_date ? ' đến ngày ' + c.end_date : ', không xác định thời hạn'}. Chức danh: ${c.position || e.position}.`);
        d.heading('Điều 2. Tiền lương', 3);
        if (canSal) {
          d.text(`Lương cơ bản: ${money(c.base_salary)} đồng/tháng. Mức lương đóng BHXH: ${money(c.insurance_salary ?? c.base_salary)} đồng.`);
          if (al.length) d.text('Phụ cấp: ' + al.map(a => `${a.name} ${money(a.amount)}`).join('; ') + '.');
          if (apps.length) d.text('Phụ lục điều chỉnh lương: ' + apps.map(a => `${a.number} (từ ${a.effective_from}: ${money(a.base_salary)})`).join('; ') + '.');
        } else d.text('(Nội dung lương ẩn theo phân quyền)');
        d.heading('Điều 3. Bảo hiểm và chế độ', 3);
        d.text('Hai bên thực hiện đóng BHXH, BHYT, BHTN và các chế độ theo Bộ luật Lao động 2019 và quy định hiện hành.', { gap: 28 });
        d.table({ columns: [{ label: 'NGƯỜI LAO ĐỘNG', width: 1, align: 'center' }, { label: 'NGƯỜI SỬ DỤNG LAO ĐỘNG', width: 1, align: 'center' }],
          rows: [['(Ký, ghi rõ họ tên)\n\n\n\n', '(Ký, đóng dấu)\n\n\n\n']] });
        return d.end();
      });
      q.audit('download_pdf', 'hr_contract', c.id);
      return send(q, buf, `hop-dong-${c.number || c.id}.pdf`);
    });

    // ---------- PDF phiếu lương (chỉ kỳ đã chốt) ----------
    // GET: PDF không mật khẩu. Có ?protected hoặc ?password: 400 (mật khẩu không đi trên URL). POST { password }: PDF mở bằng mật khẩu đó.
    const payslipPdf = (q, password) => {
      const s = db.get('SELECT s.*, p.status pstatus, p.month FROM hr_payslips s JOIN hr_pay_periods p ON p.id = s.period_id WHERE s.id = ?', Number(q.params.id)) || fail(404, 'Không thấy phiếu lương');
      const e = empOf(s.employee_id);   // ngoài phạm vi khu vực: 403
      if (e.user_id !== q.user.id && !priv(q, PAY)) fail(403, 'Không có quyền');
      if (s.pstatus !== 'locked') fail(409, 'Kỳ lương chưa được chốt, chưa tải được PDF');
      const d = JSON.parse(s.data_json), L = H.slipLines(d), org = clinicName(e.branch_id);
      const buf = build(() => {
        const doc = pdf.create({ title: `Phiếu lương tháng ${mmyyyy(s.month)} - ${d.employee.name}`, author: org, password });
        doc.header(() => ({ left: org, right: 'Phiếu lương - bảo mật' })).footer();
        doc.heading(`PHIẾU LƯƠNG THÁNG ${mmyyyy(s.month)}`, 1);
        doc.text(`Hợp đồng ${d.contract_number || ''} (${d.contract_type || ''})`, { color: '#555555', gap: 8 });
        doc.text(`Nhân viên: ${d.employee.name} (${d.employee.code})   Chức danh: ${d.employee.position || ''}`, { bold: true });
        doc.text(`Phòng ban: ${d.employee.department || ''}   Tài khoản: ${d.employee.bank_name || ''} ${d.employee.bank_account || ''}`, { gap: 10 });
        const cols = [{ label: 'Khoản', width: 4 }, { label: 'Số tiền (đồng)', width: 1.5, align: 'right' }];
        doc.table({ columns: [{ label: 'A. THU NHẬP', width: 4 }, cols[1]], rows: [...L.income.map(x => [x.label, money(x.amount)]), ['TỔNG THU NHẬP', money(L.income_total)]] });
        doc.table({ columns: [{ label: 'B. KHẤU TRỪ', width: 4 }, cols[1]], rows: [...L.deductions.map(x => [x.label, money(x.amount)]), ['TỔNG KHẤU TRỪ', money(L.deduction_total)]] });
        doc.table({ columns: [{ label: 'THỰC LĨNH', width: 4 }, cols[1]], rows: [['Thu nhập - khấu trừ', money(L.net)]] });
        if (d.attendanceCutUnapplied) doc.text(`Ghi chú: phần trừ chuyên cần vượt mức thưởng chuyên cần (${money(d.attendanceCutUnapplied)} đồng) không trừ vào lương, phụ cấp hay BHXH.`, { size: 8.5, color: '#555555' });
        doc.text('Phiếu này do phần mềm Bonedoc tạo. Thắc mắc về phiếu lương: gửi khiếu nại trong Cổng nhân viên trong thời hạn quy định.', { size: 8.5, color: '#555555' });
        return doc.end();
      });
      q.audit('download_pdf', 'hr_payslip', s.id, { month: s.month, own: e.user_id === q.user.id, protected: !!password });
      return send(q, buf, `phieu-luong-${s.month}-${d.employee.code}.pdf`);
    };
    r.get('/api/hr/payslips/:id/pdf', r.ANY, (q) => { H.rejectUrlPassword(q); return payslipPdf(q); });
    r.post('/api/hr/payslips/:id/pdf', r.ANY, (q) => payslipPdf(q, H.slipPassword(q)));

    // ---------- Báo phiếu lương khi chốt kỳ (email payslip_ready + thông báo trong app + đẩy); KHÔNG ghi số tiền ----------
    const noticed = (pid, eid, ch) => !!db.get('SELECT 1 FROM hr_payslip_notices WHERE period_id = ? AND employee_id = ? AND channel = ?', pid, eid, ch);
    const mark = (pid, eid, ch) => db.run('INSERT OR IGNORE INTO hr_payslip_notices(period_id, employee_id, channel) VALUES (?,?,?)', pid, eid, ch);
    const once = (pid, eid, ch) => { if (noticed(pid, eid, ch)) return false; mark(pid, eid, ch); return true; };
    // B-18: thư văn bản thuần cần đường dẫn đầy đủ: địa chỉ công khai https (cài đặt reception.public_url hoặc PUBLIC_URL), không có thì đường dẫn tương đối như cũ.
    const slipLink = () => {
      const cfg = db.get('SELECT value FROM settings WHERE key = ?', 'reception.public_url')?.value;
      const origin = [cfg, process.env.PUBLIC_URL].map(x => String(x || '').trim().replace(/\/+$/, '')).find(x => /^https:\/\/[A-Za-z0-9.-]+(:\d{1,5})?$/.test(x)) ?? '';
      return `${origin}/m/#me_payslips`;
    };
    H.announcePayslips = (p) => {
      const mail = ctx.platform?.services?.email, pushIds = [];
      for (const row of db.all('SELECT DISTINCT employee_id FROM hr_payslips WHERE period_id = ?', p.id)) {
        const e = db.get('SELECT * FROM hr_employees WHERE id = ?', row.employee_id);
        if (!e) continue;
        try {
          if (e.user_id && once(p.id, e.id, 'app')) { H.notify(e.user_id, `Phiếu lương tháng ${p.month} đã sẵn sàng`, null, 'hr_payroll'); pushIds.push(e.user_id); }
          const to = String(e.email || '').trim();
          if (mail && EMAIL_RE.test(to) && !noticed(p.id, e.id, 'email')) {
            // B-5: chỉ đánh dấu "đã báo" SAU khi thư được nhận gửi (chưa cấu hình email, quá hạn mức: không đánh dấu, lần gọi lại sẽ gửi).
            // Lỗi gửi không làm hỏng việc chốt kỳ.
            const pr = Promise.resolve(mail.send({ to, template: 'payslip_ready', vars: { period: mmyyyy(p.month), clinic: clinicName(e.branch_id), link: slipLink() } },
              { tenant: ctx.tenant?.code ?? ctx.platform?.code, ref: `payslip:${p.id}:${e.id}` }));
            mark(p.id, e.id, 'email');
            pr.catch(() => { try { db.run('DELETE FROM hr_payslip_notices WHERE period_id = ? AND employee_id = ? AND channel = ?', p.id, e.id, 'email'); } catch { /* đóng CSDL */ } });
          }
        } catch { /* một nhân viên lỗi không chặn người khác */ }
      }
      try { Promise.resolve(ctx.services.push?.toUsers(pushIds, { kind: 'payslip', title: 'Phiếu lương', body: `Phiếu lương tháng ${p.month} đã sẵn sàng. Mở app để xem.`, ref: '#me_payslips' })).catch(() => {}); } catch { /* chưa bật thông báo đẩy */ }
    };
    ctx.services.hrPayslipAnnounce = H.announcePayslips;   // gọi lại không báo lặp (bảng hr_payslip_notices)
    const prev = H.onLock;
    H.onLock = (p) => { prev?.(p); try { H.announcePayslips(p); } catch { /* không làm hỏng việc chốt */ } };
  },
};
