// Tab Lương: kỳ lương, phiếu lương, cấu hình thành phần/hoa hồng, bảo hiểm, quyết toán thuế năm. Nhân viên chỉ thấy phiếu của mình.
App.view('hr_payroll', async (el, App) => {
  const { esc } = App, ic = (n) => App.icon(n);
  const perms = App.user.perms || [], canPay = perms.includes('hr.salary.view'), canLock = perms.includes('hr.payroll.lock');
  if (!canPay) {   // nhân viên: chỉ phiếu lương của mình
    const mine = await App.api('/api/hr/payslips/mine');
    el.innerHTML = `<div class="card"><h3>${ic('receipt')} Phiếu lương của tôi</h3>${mine.length ? `<table><tr><th>Tháng</th><th class="num">Tổng thu nhập</th><th class="num">Thực lĩnh</th><th></th></tr>
      ${mine.map(s => `<tr><td>${esc(s.month)}</td><td class="num">${App.money(s.gross)}</td><td class="num">${App.money(s.net)}</td><td><a class="ghost" href="/api/hr/payslips/${s.id}/print" target="_blank">${ic('printer')} Xem / In phiếu</a> <a class="ghost" href="/api/hr/payslips/${s.id}/protected">${ic('lock')} Tải bản mã hóa</a> <button class="ghost" data-cp="${s.id}">${ic('message')} Khiếu nại</button></td></tr>`).join('')}</table>`
      : App.empty('Chưa có phiếu lương nào được chốt', 'receipt')}</div>`;
    el.querySelectorAll('button[data-cp]').forEach(b => b.addEventListener('click', async () => { const content = prompt('Nội dung khiếu nại (tối thiểu 10 ký tự):'); if (!content) return;
      try { await App.api(`/api/hr/payslips/${b.dataset.cp}/complaints`, 'POST', { content }); App.toast('Đã gửi khiếu nại'); } catch (e) { App.toast(e.message, true); } }));
    return;
  }
  const sec = App.hrPaySec || 'periods', y = new Date().getFullYear();
  const tabs = [['periods', 'Kỳ lương'], ['config', 'Thành phần & hoa hồng'], ['insurance', 'Bảo hiểm'], ['tax', 'Quyết toán thuế năm'], ['ext', 'Giao hàng, khiếu nại, tích hợp']];
  const head = `<div class="tabs">${tabs.map(([k, v]) => `<button class="${sec === k ? 'pri' : 'ghost'}" data-sec="${k}">${v}</button>`).join('')}</div>`;
  const body = el.appendChild(document.createElement('div'));
  const go = (k) => { App.hrPaySec = k; App.go('hr_payroll'); };
  const bind = () => el.querySelectorAll('button[data-sec]').forEach(b => b.addEventListener('click', () => go(b.dataset.sec)));
  const run = async (fn, msg) => { try { const r = await fn(); if (msg) App.toast(typeof msg === 'function' ? msg(r) : msg); App.go('hr_payroll'); } catch (e) { App.toast(e.message, true); } };
  el.innerHTML = head; el.appendChild(body); bind();

  if (sec === 'periods') {
    const periods = await App.api('/api/hr/payroll/periods');
    body.innerHTML = `<form class="toolbar" id="f"><input name="month" placeholder="Tháng YYYY-MM" required pattern="\\d{4}-\\d{2}" aria-label="Tháng"><input name="standard_days" type="number" step="0.5" placeholder="Ngày công chuẩn (26)" aria-label="Ngày công chuẩn">
      <button class="pri">${ic('plus')} Tạo kỳ lương</button></form>
    <div class="card"><table><tr><th>Tháng</th><th>Từ - đến</th><th>Trạng thái</th><th></th></tr>
    ${periods.map(p => `<tr><td>${esc(p.month)}</td><td>${esc(p.from_date)} → ${esc(p.to_date)}</td><td><span class="tag ${p.status === 'locked' ? 'ok' : 'warn'}">${p.status === 'locked' ? 'Đã chốt' : 'Nháp'}</span></td><td>
      <button class="ghost" data-v="${p.id}">${ic('eye')} Xem phiếu</button>${p.status === 'draft' ? ` <button class="ghost" data-c="${p.id}">${ic('refresh')} Tính lương</button>` : ''}
      ${p.status === 'draft' && canLock ? ` <button class="ghost" data-rv="${p.id}">${ic('check')} Duyệt cấp 1</button> <button class="danger" data-l="${p.id}">${ic('lock')} Chốt</button>` : ''}
      ${p.status === 'locked' ? ` <a class="ghost" href="/api/hr/payroll/periods/${p.id}/bank-csv">${ic('download')} CSV ngân hàng</a> <a class="ghost" href="/api/hr/payroll/periods/${p.id}/bank-file?bank=bidv">BIDV</a> <a class="ghost" href="/api/hr/payroll/periods/${p.id}/bank-file?bank=tcb">Techcombank</a> <button class="ghost" data-sd="${p.id}">${ic('message')} Gửi phiếu</button> <button class="ghost" data-jn="${p.id}">${ic('invoice')} Hạch toán</button>` : (p.reviewed_by ? ' <span class="tag ok">Đã duyệt cấp 1</span>' : '')}</td></tr>`).join('') || `<tr><td colspan="4">${App.empty('Chưa có kỳ lương', 'wallet')}</td></tr>`}</table></div><div id="d"></div>`;
    const f = body.querySelector('#f');
    f.addEventListener('submit', (ev) => { ev.preventDefault(); const b = App.form(f); if (!b.standard_days) delete b.standard_days; else b.standard_days = Number(b.standard_days); run(() => App.api('/api/hr/payroll/periods', 'POST', b), 'Đã tạo kỳ'); });
    body.querySelectorAll('button[data-c]').forEach(b => b.addEventListener('click', () => run(() => App.api(`/api/hr/payroll/periods/${b.dataset.c}/calculate`, 'POST', {}), (r) => `Đã tính ${r.slips.length} phiếu, bỏ qua ${r.skipped.length}`)));
    body.querySelectorAll('button[data-rv]').forEach(b => b.addEventListener('click', () => run(() => App.api(`/api/hr/payroll/periods/${b.dataset.rv}/review`, 'POST', {}), 'Đã duyệt cấp 1')));
    body.querySelectorAll('button[data-sd]').forEach(b => b.addEventListener('click', () => run(() => App.api(`/api/hr/payroll/periods/${b.dataset.sd}/send-slips`, 'POST', {}), (r) => `Đã gửi ${r.sent} phiếu, bỏ qua ${r.skipped.length}`)));
    body.querySelectorAll('button[data-jn]').forEach(b => b.addEventListener('click', async () => { try { const j = await App.api(`/api/hr/payroll/periods/${b.dataset.jn}/journal`);
      body.querySelector('#d').innerHTML = `<div class="card"><h3>Bút toán lương ${esc(j.period)} ${j.balanced ? '<span class="tag ok">Cân Nợ/Có</span>' : '<span class="tag bad">Lệch</span>'}</h3><table><tr><th>Tài khoản</th><th>Diễn giải</th><th>Bộ phận</th><th class="num">Nợ</th><th class="num">Có</th></tr>
        ${j.lines.map(l => `<tr><td>${esc(l.account)}</td><td>${esc(l.memo || '')}</td><td>${esc(l.cost_center || '')}</td><td class="num">${App.money(l.debit)}</td><td class="num">${App.money(l.credit)}</td></tr>`).join('')}
        <tr><th colspan="3">Tổng</th><th class="num">${App.money(j.total_debit)}</th><th class="num">${App.money(j.total_credit)}</th></tr></table><button class="pri" id="jp">${ic('upload')} Đưa vào hàng đợi hạch toán</button></div>`;
      body.querySelector('#jp').addEventListener('click', () => run(() => App.api(`/api/hr/payroll/periods/${b.dataset.jn}/journal/post`, 'POST', {}), (r) => `Trạng thái: ${r.status.status}`)); } catch (e) { App.toast(e.message, true); } }));
    body.querySelectorAll('button[data-l]').forEach(b => b.addEventListener('click', () => { if (confirm('Chốt kỳ lương? Không thể sửa sau khi chốt.')) run(() => App.api(`/api/hr/payroll/periods/${b.dataset.l}/lock`, 'POST', {}), 'Đã chốt kỳ lương'); }));
    body.querySelectorAll('button[data-v]').forEach(b => b.addEventListener('click', async () => {
      const r = await App.api(`/api/hr/payroll/periods/${b.dataset.v}/slips`), sum = (k) => r.slips.reduce((s, x) => s + (x[k] || 0), 0);
      body.querySelector('#d').innerHTML = `<div class="stats"><div class="stat"><div class="label">Số phiếu</div><div class="value">${r.slips.length}</div></div>
        <div class="stat"><div class="label">Tổng thu nhập</div><div class="value">${App.money(sum('gross'))}</div></div><div class="stat"><div class="label">Tổng thuế TNCN</div><div class="value">${App.money(sum('tax'))}</div></div>
        <div class="stat"><div class="label">Tổng thực lĩnh</div><div class="value">${App.money(sum('net'))}</div></div></div>
        <div class="card"><table><tr><th>Nhân viên</th><th class="num">Lương theo công</th><th class="num">Tăng ca</th><th class="num">Hoa hồng</th><th class="num">Tổng thu nhập</th><th class="num">BH (NLĐ)</th><th class="num">Thuế</th><th class="num">Phạt/Ứng</th><th class="num">Thực lĩnh</th><th>Cảnh báo</th><th></th></tr>
        ${r.slips.map(s => `<tr class="${s.negative ? 'danger' : ''}"><td>${esc(s.employee.name)}</td><td class="num">${App.money(s.salaryByDays)}</td><td class="num">${App.money(s.overtimePay)}</td>
          <td class="num">${s.commission ? `<a href="#" data-cm="${b.dataset.v}:${s.employee.id}">${App.money(s.commission)}</a>` : App.money(0)}</td><td class="num">${App.money(s.gross)}</td>
          <td class="num">${App.money(s.insurance.employee.total)}</td><td class="num">${App.money(s.tax)}</td><td class="num">${App.money(s.penalty + s.advance)}</td><td class="num"><b>${App.money(s.net)}</b></td>
          <td>${(s.warnings || []).map(w => `<span class="tag warn">${esc(w)}</span>`).join(' ')}</td><td><a class="ghost" href="/api/hr/payslips/${s.id}/print" target="_blank">${ic('printer')} In</a></td></tr>`).join('')}</table></div><div id="cm"></div>`;
      body.querySelectorAll('a[data-cm]').forEach(a => a.addEventListener('click', async (ev) => { ev.preventDefault(); const [pid, eid] = a.dataset.cm.split(':');
        const c = await App.api(`/api/hr/payroll/periods/${pid}/commission/${eid}`);
        body.querySelector('#cm').innerHTML = `<div class="card"><h3>Chi tiết hoa hồng tháng ${esc(c.month)}</h3><table><tr><th>Loại</th><th>Dịch vụ</th><th>Hóa đơn gốc</th><th class="num">Giá trị</th><th class="num">Tỷ lệ nhận</th><th class="num">Hoa hồng</th></tr>
          ${c.lines.map(l => `<tr><td>${l.type === 'refund' ? '<span class="tag bad">Hoàn tiền</span>' : 'Dịch vụ'}</td><td>${esc(l.service)}</td><td>${esc(l.receipt_code || '(chưa có hóa đơn)')}</td><td class="num">${App.money(l.amount)}</td><td class="num">${Math.round(l.share * 100)}%</td><td class="num">${App.money(l.commission)}</td></tr>`).join('')}</table></div>`; }));
    }));
  } else if (sec === 'config') {
    const [comps, rules, emps] = await Promise.all([App.api('/api/hr/pay-components'), App.api('/api/hr/commission-rules'), App.api('/api/hr/employees')]);
    const rt = { percent: 'Phần trăm', fixed: 'Cố định / dịch vụ', tiered: 'Lũy tiến' };
    body.innerHTML = `<div class="card"><h3>Thành phần lương</h3><p class="muted">Thêm phụ cấp hoặc khấu trừ mới không cần sửa mã. Gán cho từng nhân viên theo ngày hiệu lực.</p>
      <table><tr><th>Mã</th><th>Tên</th><th>Loại</th><th>Chịu thuế</th></tr>${comps.map(c => `<tr><td>${esc(c.code)}</td><td>${esc(c.name)}</td><td>${c.kind === 'earning' ? 'Cộng thêm' : 'Khấu trừ'}</td><td>${c.taxable ? 'Có' : 'Không'}</td></tr>`).join('') || `<tr><td colspan="4">${App.empty('Chưa có thành phần', 'wallet')}</td></tr>`}</table>
      <form id="cf" class="form-grid"><label>Tên<input name="name" required></label><label>Loại<select name="kind"><option value="earning">Cộng thêm</option><option value="deduction">Khấu trừ (sau thuế)</option></select></label>
      <label>Miễn thuế tối đa (VND)<input name="tax_exempt_max" type="number"></label><div><button class="pri">${ic('plus')} Thêm thành phần</button></div></form>
      <form id="gf" class="form-grid"><label>Nhân viên<select name="eid">${emps.map(e => `<option value="${e.id}">${esc(e.full_name)}</option>`).join('')}</select></label>
      <label>Thành phần<select name="component_id">${comps.filter(c => c.active).map(c => `<option value="${c.id}">${esc(c.name)}</option>`).join('')}</select></label>
      <label>Số tiền/tháng<input name="amount" type="number" required></label><label>Hiệu lực từ<input name="from_date" type="date" required></label><div><button class="pri">${ic('check')} Gán</button></div></form></div>
    <div class="card"><h3>Quy tắc hoa hồng</h3><table><tr><th>Tên</th><th>Nhóm dịch vụ</th><th>Loại</th><th>Mức</th><th></th></tr>
      ${rules.map(r => `<tr><td>${esc(r.name || '')}</td><td>${esc(r.category || 'Tất cả')}</td><td>${rt[r.type] || r.type}</td><td>${r.type === 'fixed' ? App.money(r.fixed_amount) : r.type === 'tiered' ? r.tiers.map(t => `từ ${App.money(t.from)}: ${t.rate * 100}%`).join('; ') : r.rate * 100 + '%'}</td>
      <td><button class="btn-icon ghost" data-rd="${r.id}" title="Ngừng quy tắc" aria-label="Ngừng quy tắc">${ic('trash')}</button></td></tr>`).join('') || `<tr><td colspan="5">${App.empty('Chưa có quy tắc hoa hồng', 'wallet')}</td></tr>`}</table>
      <form id="rf" class="form-grid"><label>Tên<input name="name"></label><label>Nhóm dịch vụ (trống = tất cả)<input name="category"></label>
      <label>Loại<select name="type"><option value="percent">Phần trăm</option><option value="fixed">Cố định / dịch vụ</option><option value="tiered">Lũy tiến</option></select></label>
      <label>Tỉ lệ (0-1) hoặc số tiền cố định<input name="value" type="number" step="any" required></label>
      <label>Bậc lũy tiến (từ:tỉ lệ, cách nhau dấu phẩy)<input name="tiers" placeholder="0:0.05,3000000:0.1"></label><div><button class="pri">${ic('plus')} Thêm quy tắc</button></div></form>
      <p class="muted">Chia hoa hồng nhiều người cho một dịch vụ: dùng API /api/hr/commission-splits (tổng 100%). Hoàn tiền trong kỳ tự trừ ngược.</p></div>`;
    body.querySelector('#cf').addEventListener('submit', (ev) => { ev.preventDefault(); const b = App.form(ev.target); if (!b.tax_exempt_max) delete b.tax_exempt_max; run(() => App.api('/api/hr/pay-components', 'POST', b), 'Đã thêm'); });
    body.querySelector('#gf').addEventListener('submit', (ev) => { ev.preventDefault(); const b = App.form(ev.target), id = b.eid; delete b.eid; b.component_id = Number(b.component_id); b.amount = Number(b.amount);
      run(() => App.api(`/api/hr/employees/${id}/components`, 'POST', b), 'Đã gán'); });
    body.querySelector('#rf').addEventListener('submit', (ev) => { ev.preventDefault(); const b = App.form(ev.target), v = Number(b.value), o = { name: b.name, category: b.category || null, type: b.type };
      if (b.type === 'percent') o.rate = v; else if (b.type === 'fixed') o.fixed_amount = v; else o.tiers = String(b.tiers || '').split(',').filter(Boolean).map(x => { const [f, r] = x.split(':'); return { from: Number(f), rate: Number(r) }; });
      run(() => App.api('/api/hr/commission-rules', 'POST', o), 'Đã thêm quy tắc'); });
    body.querySelectorAll('button[data-rd]').forEach(b => b.addEventListener('click', () => run(() => App.api('/api/hr/commission-rules/' + b.dataset.rd, 'DELETE'))));
  } else if (sec === 'insurance') {
    const month = App.hrInsMonth || new Date().toLocaleDateString('sv-SE').slice(0, 7);
    let st = null, ch = null, err = '';
    try { [st, ch] = await Promise.all([App.api('/api/hr/insurance/statement?month=' + month), App.api('/api/hr/insurance/changes?month=' + month)]); } catch (e) { err = e.message; }
    body.innerHTML = `<div class="toolbar"><label>Tháng <input type="month" id="m" value="${month}"></label>
      <a class="ghost" href="/api/hr/insurance/statement?month=${month}&format=csv" download>${ic('download')} Bảng kê đóng (CSV)</a><a class="ghost" href="/api/hr/insurance/changes?month=${month}&format=csv" download>${ic('download')} Danh sách tăng/giảm (CSV)</a></div>
      ${st ? `<div class="stats"><div class="stat"><div class="label">Người đóng</div><div class="value">${st.rows.length}</div></div><div class="stat"><div class="label">Người lao động đóng</div><div class="value">${App.money(st.total.employee)}</div></div>
        <div class="stat"><div class="label">Đơn vị đóng</div><div class="value">${App.money(st.total.employer)}</div></div></div>
      <div class="card"><h3>Bảng kê đóng BHXH, BHYT, BHTN tháng ${esc(month)}</h3><table><tr><th>Mã</th><th>Họ tên</th><th class="num">Lương đóng</th><th class="num">BHXH</th><th class="num">BHYT</th><th class="num">BHTN</th><th class="num">NLĐ</th><th class="num">Đơn vị</th></tr>
      ${st.rows.map(r => `<tr><td>${esc(r.code)}</td><td>${esc(r.name)}</td><td class="num">${App.money(r.insurance_salary)}</td><td class="num">${App.money(r.employee.bhxh)}</td><td class="num">${App.money(r.employee.bhyt)}</td><td class="num">${App.money(r.employee.bhtn)}</td><td class="num">${App.money(r.employee.total)}</td><td class="num">${App.money(r.employer.total)}</td></tr>`).join('')}</table></div>
      <div class="card"><h3>Tăng / giảm so với tháng trước</h3><p>Tăng: ${ch.increase.map(x => esc(x.name)).join(', ') || 'không'}. Giảm: ${ch.decrease.map(x => esc(x.name)).join(', ') || 'không'}. Đổi mức đóng: ${ch.salary_changed.map(x => esc(x.name)).join(', ') || 'không'}.</p></div>` : App.empty(err || 'Chưa có kỳ lương cho tháng này', 'shield')}`;
    body.querySelector('#m').addEventListener('change', (ev) => { App.hrInsMonth = ev.target.value; App.go('hr_payroll'); });
  } else if (sec === 'tax') {
    const year = App.hrTaxYear || y;
    const t = await App.api('/api/hr/tax/annual?year=' + year);
    body.innerHTML = `<div class="toolbar"><label>Năm <input type="number" id="y" value="${year}" min="2020" max="2100"></label><a class="ghost" href="/api/hr/tax/annual?year=${year}&format=csv" download>${ic('download')} Xuất CSV</a></div>
      <div class="stats"><div class="stat"><div class="label">Thuế phải nộp cả năm</div><div class="value">${App.money(t.total.tax_due)}</div></div><div class="stat"><div class="label">Đã khấu trừ</div><div class="value">${App.money(t.total.withheld)}</div></div>
        <div class="stat"><div class="label">Nộp thêm</div><div class="value">${App.money(t.total.pay_more)}</div></div><div class="stat"><div class="label">Được hoàn</div><div class="value">${App.money(t.total.refund)}</div></div></div>
      <div class="card"><table><tr><th>Mã</th><th>Họ tên</th><th class="num">Tháng</th><th class="num">Thu nhập chịu thuế</th><th class="num">BH</th><th class="num">Giảm trừ</th><th class="num">Tính thuế</th><th class="num">Thuế phải nộp</th><th class="num">Đã khấu trừ</th><th class="num">Chênh lệch</th></tr>
      ${t.rows.map(r => `<tr><td>${esc(r.code)}</td><td>${esc(r.name)}</td><td class="num">${r.months}</td><td class="num">${App.money(r.income)}</td><td class="num">${App.money(r.insurance)}</td><td class="num">${App.money(r.deductions)}</td><td class="num">${App.money(r.taxable)}</td>
        <td class="num">${App.money(r.tax_due)}</td><td class="num">${App.money(r.withheld)}</td><td class="num"><span class="tag ${r.diff > 0 ? 'warn' : r.diff < 0 ? 'ok' : ''}">${r.diff > 0 ? 'Nộp thêm ' : r.diff < 0 ? 'Hoàn ' : ''}${App.money(Math.abs(r.diff))}</span></td></tr>`).join('') || `<tr><td colspan="10">${App.empty('Chưa có kỳ lương đã chốt trong năm', 'invoice')}</td></tr>`}</table></div>
      <p class="muted">${esc(t.note)}</p>`;
    body.querySelector('#y').addEventListener('change', (ev) => { App.hrTaxYear = Number(ev.target.value); App.go('hr_payroll'); });
  } else if (sec === 'ext') {
    const [rates, cfg, comps, box] = await Promise.all([App.api('/api/hr/ship-rates'), App.api('/api/hr/payroll/settings'), App.api('/api/hr/payslip-complaints'), App.api('/api/hr/outbox')]);
    body.innerHTML = `<div class="card"><h3>${ic('truck')} Phụ cấp giao hàng (theo đơn giao thành công trong kỳ)</h3>
      <p class="muted">Mức hiện tại: <b>${App.money(rates.current?.per_order || 0)}</b> mỗi đơn. Hiện trên phiếu lương của nhân viên giao hàng.</p>
      <table><tr><th>Hiệu lực từ</th><th class="num">Mức/đơn</th><th>Ghi chú</th></tr>${rates.rates.map(r => `<tr><td>${esc(r.effective_from)}</td><td class="num">${App.money(r.per_order)}</td><td>${esc(r.note || '')}</td></tr>`).join('') || `<tr><td colspan="3">${App.empty('Chưa cấu hình mức phụ cấp', 'truck')}</td></tr>`}</table>
      <form id="rf" class="form-grid"><label>Mức mỗi đơn (VND)<input name="per_order" type="number" min="0" required></label><label>Hiệu lực từ<input name="effective_from" type="date" required></label><label>Ghi chú<input name="note"></label><div><button class="pri">${ic('plus')} Thêm mức</button></div></form></div>
    <div class="card"><h3>${ic('shield')} Duyệt kỳ lương hai cấp</h3><p class="muted">Kế toán duyệt cấp 1, người khác (không phải người lập) chốt. Nhỏ phòng khám chỉ có một kế toán có thể tắt.</p>
      <label><input type="checkbox" id="two" ${cfg.two_level ? 'checked' : ''}> Bắt buộc duyệt hai cấp</label></div>
    <div class="card"><h3>${ic('message')} Khiếu nại phiếu lương</h3><table><tr><th>Nhân viên</th><th>Kỳ</th><th>Nội dung</th><th>Trạng thái</th><th></th></tr>
      ${comps.map(c => `<tr><td>${esc(c.full_name)}</td><td>${esc(c.month)}</td><td>${esc(c.content)}</td><td><span class="tag ${c.status === 'resolved' ? 'ok' : c.status === 'rejected' ? 'bad' : 'warn'}">${esc(c.status)}</span></td>
      <td>${['open', 'reviewing'].includes(c.status) ? `<button class="ghost" data-cr="${c.id}">Phản hồi</button>` : esc(c.response || '')}</td></tr>`).join('') || `<tr><td colspan="5">${App.empty('Chưa có khiếu nại', 'message')}</td></tr>`}</table></div>
    <div class="card"><h3>${ic('refresh')} Hàng đợi tích hợp (hạch toán, trạng thái nhân viên)</h3><div class="toolbar"><button class="ghost" id="ob">${ic('refresh')} Gửi lại các mục lỗi</button></div>
      <table><tr><th>Loại</th><th>Tham chiếu</th><th>Trạng thái</th><th class="num">Lần thử</th><th>Lỗi</th></tr>${box.map(x => `<tr><td>${esc(x.kind)}</td><td>${esc(x.ref || '')}</td><td><span class="tag ${x.status === 'sent' ? 'ok' : x.status === 'pending' ? 'warn' : 'bad'}">${esc(x.status)}</span></td><td class="num">${x.attempts}</td><td>${esc(x.last_error || '')}</td></tr>`).join('') || `<tr><td colspan="5">${App.empty('Hàng đợi trống', 'inbox')}</td></tr>`}</table></div>`;
    body.querySelector('#rf').addEventListener('submit', (ev) => { ev.preventDefault(); const b = App.form(ev.target); b.per_order = Number(b.per_order); run(() => App.api('/api/hr/ship-rates', 'POST', b), 'Đã thêm mức phụ cấp'); });
    body.querySelector('#two').addEventListener('change', (ev) => run(() => App.api('/api/hr/payroll/settings', 'PUT', { two_level: ev.target.checked }), 'Đã lưu cấu hình'));
    body.querySelector('#ob').addEventListener('click', () => run(() => App.api('/api/hr/outbox/run', 'POST', {}), (r) => `Đã gửi ${r.sent}, lỗi ${r.failed}`));
    body.querySelectorAll('button[data-cr]').forEach(b => b.addEventListener('click', () => { const response = prompt('Phản hồi cho nhân viên:'); if (!response) return; run(() => App.api(`/api/hr/payslip-complaints/${b.dataset.cr}/respond`, 'POST', { status: 'resolved', response }), 'Đã phản hồi'); }));
  }
});
