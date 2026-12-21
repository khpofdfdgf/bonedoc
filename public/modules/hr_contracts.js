// Tab Hợp đồng lao động: danh sách, tạo, phụ lục đổi lương, chấm dứt, in.
App.view('hr_contracts', async (el, App) => {
  const { esc } = App, ic = (n) => App.icon(n);
  const canSal = (App.user.perms || []).includes('hr.salary.view');
  const [list, emps] = await Promise.all([App.api('/api/hr/contracts'), App.api('/api/hr/employees')]);
  const typeL = { probation: 'Thử việc', fixed: 'Xác định thời hạn', indefinite: 'Không xác định thời hạn', service: 'Cộng tác viên' };
  const stL = { active: ['ok', 'Hiệu lực'], ended: ['warn', 'Đã kết thúc'], terminated: ['bad', 'Đã chấm dứt'] };
  const soon = list.filter(c => c.status === 'active' && c.days_to_end != null && c.days_to_end <= 45);
  el.innerHTML = `
  <div class="stats"><div class="stat"><div class="label">Hợp đồng hiệu lực</div><div class="value">${list.filter(c => c.status === 'active').length}</div></div>
    <div class="stat"><div class="label">Sắp hết hạn (45 ngày)</div><div class="value">${soon.length}</div></div></div>
  ${soon.length ? `<div class="card warn"><h3>${ic('alert-triangle')} Hợp đồng sắp hết hạn</h3>${soon.map(c => `<div class="row">${esc(c.full_name)}: ${esc(c.number)} hết hạn ${esc(c.end_date)} (còn ${c.days_to_end} ngày)</div>`).join('')}</div>` : ''}
  <form class="card" id="f"><h3>Tạo hợp đồng</h3><div class="form-grid">
    <label>Nhân viên<select name="employee_id" required>${emps.map(e => `<option value="${e.id}">${esc(e.full_name)} (${esc(e.code)})</option>`).join('')}</select></label>
    <label>Loại<select name="type">${Object.entries(typeL).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></label>
    <label>Hiệu lực từ<input name="start_date" type="date" required></label><label>Đến ngày<input name="end_date" type="date"></label>
    <label>Lương cơ bản (VND)<input name="base_salary" type="number" required></label><label>Lương đóng BHXH<input name="insurance_salary" type="number"></label>
    <label>Phụ cấp (tên)<input name="al_name"></label><label>Phụ cấp (VND)<input name="al_amount" type="number"></label></div>
    <button class="pri">${ic('save')} Tạo hợp đồng</button></form>
  <div class="card"><table><tr><th>Số</th><th>Nhân viên</th><th>Loại</th><th>Từ</th><th>Đến</th><th class="num">Lương cơ bản</th><th>Trạng thái</th><th></th></tr>
  ${list.map(c => `<tr><td>${esc(c.number)}</td><td>${esc(c.full_name)}</td><td>${esc(typeL[c.type] || c.type)}</td><td>${esc(c.start_date)}</td><td>${esc(c.end_date || '')}</td>
    <td class="num">${c.salary_hidden ? '<span class="muted">Ẩn</span>' : App.money(c.base_salary)}</td><td><span class="tag ${stL[c.status]?.[0] || 'warn'}">${stL[c.status]?.[1] || esc(c.status)}</span></td>
    <td><a class="ghost" href="/api/hr/contracts/${c.id}/print" target="_blank">${ic('printer')} In</a>
      ${c.status === 'active' && canSal ? `<button class="ghost" data-ap="${c.id}">${ic('edit')} Phụ lục lương</button>` : ''}
      ${c.status === 'active' ? `<button class="ghost danger" data-end="${c.id}">${ic('x')} Chấm dứt</button>` : ''}</td></tr>`).join('') || `<tr><td colspan="8">${App.empty('Chưa có hợp đồng', 'file-medical')}</td></tr>`}</table></div><div id="d"></div>`;
  const f = el.querySelector('#f');
  f.addEventListener('submit', async (ev) => { ev.preventDefault(); const b = App.form(f);
    if (b.al_name && b.al_amount) b.allowances = [{ name: b.al_name, amount: Number(b.al_amount) }];
    delete b.al_name; delete b.al_amount; for (const k of ['end_date', 'insurance_salary']) if (!b[k]) delete b[k];
    b.base_salary = Number(b.base_salary); if (b.insurance_salary) b.insurance_salary = Number(b.insurance_salary);
    await App.api('/api/hr/contracts', 'POST', b); App.toast('Đã tạo hợp đồng'); App.go('hr_contracts'); });
  el.querySelectorAll('button[data-end]').forEach(b => b.addEventListener('click', async () => { const reason = prompt('Lý do chấm dứt hợp đồng:'); if (!reason) return;
    await App.api(`/api/hr/contracts/${b.dataset.end}/terminate`, 'POST', { reason }); App.go('hr_contracts'); }));
  el.querySelectorAll('button[data-ap]').forEach(b => b.addEventListener('click', async () => {
    const apps = await App.api(`/api/hr/contracts/${b.dataset.ap}/appendices`), d = el.querySelector('#d');
    d.innerHTML = `<div class="card"><h3>Phụ lục điều chỉnh lương</h3>
      ${apps.length ? `<table><tr><th>Số</th><th>Hiệu lực từ</th><th class="num">Lương cơ bản</th><th>Lý do</th></tr>${apps.map(a => `<tr><td>${esc(a.number)}</td><td>${esc(a.effective_from)}</td><td class="num">${App.money(a.base_salary)}</td><td>${esc(a.reason || '')}</td></tr>`).join('')}</table>` : App.empty('Chưa có phụ lục', 'file-medical')}
      <form id="af" class="form-grid"><label>Hiệu lực từ<input name="effective_from" type="date" required></label><label>Lương cơ bản mới<input name="base_salary" type="number" required></label>
        <label>Lương đóng BHXH<input name="insurance_salary" type="number"></label><label>Lý do<input name="reason" required></label>
        <div><button class="pri">${ic('save')} Lưu phụ lục</button></div></form>
      <p class="muted">Đổi lương giữa kỳ được tính theo tỷ lệ ngày; kỳ lương đã khóa không thay đổi.</p></div>`;
    d.querySelector('#af').addEventListener('submit', async (ev) => { ev.preventDefault(); const x = App.form(ev.target); x.base_salary = Number(x.base_salary); if (!x.insurance_salary) delete x.insurance_salary; else x.insurance_salary = Number(x.insurance_salary);
      const r = await App.api(`/api/hr/contracts/${b.dataset.ap}/appendices`, 'POST', x); App.toast(r.locked_periods_unchanged?.length ? 'Đã lưu. Kỳ đã khóa giữ nguyên: ' + r.locked_periods_unchanged.join(', ') : 'Đã lưu phụ lục'); App.go('hr_contracts'); });
  }));
});
