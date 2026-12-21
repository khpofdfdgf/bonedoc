// Tab Thưởng/Phạt/Ứng: lập khoản, duyệt (người duyệt khác người lập), thu hồi, quy tắc phạt đi trễ, duyệt và chi tạm ứng.
App.view('hr_adjust', async (el, App) => {
  const { esc } = App, ic = (n) => App.icon(n);
  const perms = App.user.perms || [], canApprove = perms.includes('hr.adjust.approve'), canPay = perms.includes('hr.salary.view');
  if (!canPay) { el.innerHTML = App.empty('Bạn không có quyền xem và tính lương', 'lock'); return; }
  const month = App.hrAdjMonth || new Date().toLocaleDateString('sv-SE').slice(0, 7);
  const [adj, adv, rules, emps] = await Promise.all([App.api('/api/hr/adjustments?month=' + month), App.api('/api/hr/advances'), App.api('/api/hr/penalty-rules'), App.api('/api/hr/employees')]);
  const kind = { bonus: 'Thưởng', penalty: 'Phạt', advance: 'Trừ tạm ứng' };
  const stL = { pending: ['warn', 'Chờ duyệt'], approved: ['ok', 'Đã duyệt'], rejected: ['bad', 'Từ chối'], revoked: ['bad', 'Đã thu hồi'], paid: ['ok', 'Đã chi'], cancelled: ['bad', 'Đã hủy'] };
  const tg = (s) => `<span class="tag ${stL[s]?.[0] || 'warn'}">${stL[s]?.[1] || esc(s)}</span>`;
  const owed = adv.filter(a => a.status === 'paid').reduce((s, a) => s + a.amount - a.repaid, 0);
  el.innerHTML = `
  <div class="toolbar"><label>Tháng <input type="month" id="m" value="${month}"></label></div>
  <div class="stats"><div class="stat"><div class="label">Khoản chờ duyệt</div><div class="value">${adj.filter(a => a.status === 'pending').length + adv.filter(a => a.status === 'pending').length}</div></div>
    <div class="stat"><div class="label">Thưởng đã duyệt tháng này</div><div class="value">${App.money(adj.filter(a => a.kind === 'bonus' && a.status === 'approved').reduce((s, a) => s + a.amount, 0))}</div></div>
    <div class="stat"><div class="label">Dư nợ tạm ứng</div><div class="value">${App.money(owed)}</div></div></div>
  <form class="card" id="f"><h3>Lập khoản thưởng/phạt</h3><div class="form-grid">
    <label>Nhân viên<select name="employee_id">${emps.map(e => `<option value="${e.id}">${esc(e.full_name)} (${esc(e.code)})</option>`).join('')}</select></label>
    <label>Loại<select name="kind"><option value="bonus">Thưởng</option><option value="penalty">Phạt</option></select></label>
    <label>Tháng áp dụng<input name="month" value="${month}" pattern="\\d{4}-\\d{2}" required></label><label>Số tiền (VND)<input name="amount" type="number" required></label>
    <label>Lý do<input name="reason" required></label></div><button class="pri">${ic('plus')} Lập khoản (chờ duyệt)</button></form>
  <div class="card"><h3>Thưởng, phạt tháng ${esc(month)}</h3><table><tr><th>Nhân viên</th><th>Loại</th><th class="num">Số tiền</th><th>Lý do</th><th>Trạng thái</th><th></th></tr>
    ${adj.map(a => `<tr><td>${esc(a.full_name)}</td><td>${esc(kind[a.kind])}</td><td class="num">${App.money(a.amount)}</td><td>${esc(a.reason)}</td><td>${tg(a.status)}</td>
      <td>${a.status === 'pending' && canApprove ? `<button class="pri" data-ad="${a.id}" data-a="1">${ic('check')} Duyệt</button> <button class="ghost" data-ad="${a.id}" data-a="0">Từ chối</button>` : ''}
      ${['pending', 'approved'].includes(a.status) ? `<button class="ghost danger" data-rv="${a.id}">Thu hồi</button>` : ''}</td></tr>`).join('') || `<tr><td colspan="6">${App.empty('Chưa có khoản nào', 'wallet')}</td></tr>`}</table></div>
  <div class="card"><h3>${ic('banknote')} Tạm ứng lương</h3><table><tr><th>Nhân viên</th><th class="num">Số tiền</th><th class="num">Số kỳ trừ</th><th class="num">Đã trừ</th><th>Lý do</th><th>Trạng thái</th><th></th></tr>
    ${adv.map(a => `<tr><td>${esc(a.full_name)}</td><td class="num">${App.money(a.amount)}</td><td class="num">${a.installments}</td><td class="num">${App.money(a.repaid)}</td><td>${esc(a.reason || '')}</td><td>${tg(a.status)}</td>
      <td>${a.status === 'pending' && canApprove ? `<button class="pri" data-vd="${a.id}" data-a="1">Duyệt</button> <button class="ghost" data-vd="${a.id}" data-a="0">Từ chối</button>` : ''}
      ${a.status === 'approved' && canApprove ? `<button class="pri" data-vp="${a.id}">${ic('banknote')} Chi tiền</button>` : ''}</td></tr>`).join('') || `<tr><td colspan="7">${App.empty('Chưa có yêu cầu tạm ứng', 'banknote')}</td></tr>`}</table>
    <p class="muted">Hạn mức mặc định 50% lương cơ bản. Kỳ lương tự trừ theo số kỳ; khi nhân viên nghỉ việc, lương cuối trừ hết số nợ còn lại.</p></div>
  <div class="card"><h3>${ic('clock')} Quy tắc phạt đi trễ (theo phút trễ mỗi lần)</h3><table><tr><th class="num">Từ phút</th><th class="num">Đến phút</th><th class="num">Mức phạt</th><th></th></tr>
    ${rules.map(r => `<tr><td class="num">${r.from_min}</td><td class="num">${r.to_min ?? '∞'}</td><td class="num">${App.money(r.amount)}</td><td><button class="btn-icon ghost" data-pr="${r.id}" title="Xóa quy tắc" aria-label="Xóa quy tắc">${ic('trash')}</button></td></tr>`).join('') || `<tr><td colspan="4">${App.empty('Chưa có quy tắc: không phạt tự động', 'clock')}</td></tr>`}</table>
    <form id="pf" class="form-grid"><label>Từ phút<input name="from_min" type="number" required></label><label>Đến phút (trống = không giới hạn)<input name="to_min" type="number"></label>
    <label>Mức phạt (VND)<input name="amount" type="number" required></label><div><button class="pri">${ic('plus')} Thêm quy tắc</button></div></form></div>`;
  const run = async (fn) => { try { await fn(); App.go('hr_adjust'); } catch (e) { App.toast(e.message, true); } };
  el.querySelector('#m').addEventListener('change', (ev) => { App.hrAdjMonth = ev.target.value; App.go('hr_adjust'); });
  el.querySelector('#f').addEventListener('submit', (ev) => { ev.preventDefault(); const b = App.form(ev.target); b.employee_id = Number(b.employee_id); b.amount = Number(b.amount); run(() => App.api('/api/hr/adjustments', 'POST', b)); });
  el.querySelectorAll('button[data-ad]').forEach(b => b.addEventListener('click', () => { const ap = b.dataset.a === '1', note = ap ? '' : prompt('Lý do từ chối:'); if (!ap && !note) return;
    run(() => App.api(`/api/hr/adjustments/${b.dataset.ad}/decide`, 'POST', { approve: ap, note })); }));
  el.querySelectorAll('button[data-rv]').forEach(b => b.addEventListener('click', () => { const reason = prompt('Lý do thu hồi:'); if (reason) run(() => App.api(`/api/hr/adjustments/${b.dataset.rv}/revoke`, 'POST', { reason })); }));
  el.querySelectorAll('button[data-vd]').forEach(b => b.addEventListener('click', () => run(() => App.api(`/api/hr/advances/${b.dataset.vd}/decide`, 'POST', { approve: b.dataset.a === '1' }))));
  el.querySelectorAll('button[data-vp]').forEach(b => b.addEventListener('click', () => run(() => App.api(`/api/hr/advances/${b.dataset.vp}/pay`, 'POST', {}))));
  el.querySelectorAll('button[data-pr]').forEach(b => b.addEventListener('click', () => run(() => App.api('/api/hr/penalty-rules/' + b.dataset.pr, 'DELETE'))));
  el.querySelector('#pf').addEventListener('submit', (ev) => { ev.preventDefault(); const b = App.form(ev.target); if (!b.to_min) delete b.to_min; run(() => App.api('/api/hr/penalty-rules', 'POST', b)); });
});
