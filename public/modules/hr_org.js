// Tab Tổ chức: sơ đồ phòng ban, chức danh, điều chuyển.
App.view('hr_org', async (el, App) => {
  const { esc } = App, ic = (n) => App.icon(n);
  const canEdit = App.hasRole('hr') || App.hasRole('manager');
  const [org, depts, poss, emps] = await Promise.all([App.api('/api/hr/org'), App.api('/api/hr/departments'), App.api('/api/hr/positions'), App.api('/api/hr/employees')]);
  const node = (n) => `<li><b>${esc(n.name)}</b> <span class="tag ok">${n.staff.length} người</span>${n.head ? ` <span class="muted">Trưởng: ${esc(n.head)}</span>` : ''}
    ${n.staff.length ? `<div class="muted">${n.staff.map(s => esc(s.name) + ' (' + esc(s.position) + ')').join(', ')}</div>` : ''}
    ${n.children.length ? `<ul>${n.children.map(node).join('')}</ul>` : ''}</li>`;
  el.innerHTML = `
  <div class="stats"><div class="stat"><div class="label">Phòng ban</div><div class="value">${depts.filter(d => d.active).length}</div></div>
    <div class="stat"><div class="label">Chức danh</div><div class="value">${poss.filter(p => p.active).length}</div></div>
    <div class="stat"><div class="label">Chưa xếp phòng ban</div><div class="value">${org.unassigned.length}</div></div></div>
  <div class="card"><h3>${ic('building')} Sơ đồ tổ chức</h3>${org.tree.length ? `<ul>${org.tree.map(node).join('')}</ul>` : App.empty('Chưa có phòng ban', 'building')}
    ${org.unassigned.length ? `<p class="muted">Chưa thuộc phòng ban: ${org.unassigned.map(s => esc(s.name)).join(', ')}</p>` : ''}</div>
  ${canEdit ? `<div class="card"><h3>Phòng ban</h3>
    <table><tr><th>Tên</th><th>Phòng cha</th><th class="num">Nhân viên</th><th>Trạng thái</th><th></th></tr>
    ${depts.map(d => `<tr><td>${esc(d.name)}</td><td>${esc(depts.find(x => x.id === d.parent_id)?.name || '')}</td><td class="num">${d.staff}</td>
      <td><span class="tag ${d.active ? 'ok' : 'bad'}">${d.active ? 'Đang dùng' : 'Ngừng'}</span></td>
      <td><button class="ghost" data-tg="${d.id}" data-a="${d.active ? 0 : 1}">${d.active ? 'Ngừng sử dụng' : 'Dùng lại'}</button></td></tr>`).join('') || `<tr><td colspan="5">${App.empty('Chưa có phòng ban', 'building')}</td></tr>`}</table>
    <form id="df" class="form-grid"><label>Tên phòng ban<input name="name" required></label>
      <label>Phòng ban cha<select name="parent_id"><option value="">(Không)</option>${depts.filter(d => d.active).map(d => `<option value="${d.id}">${esc(d.name)}</option>`).join('')}</select></label>
      <div><button class="pri">${ic('plus')} Thêm phòng ban</button></div></form></div>
  <div class="card"><h3>Chức danh</h3>
    <table><tr><th>Tên</th><th class="num">Nhân viên</th><th>Trạng thái</th></tr>${poss.map(p => `<tr><td>${esc(p.name)}</td><td class="num">${p.staff}</td><td><span class="tag ${p.active ? 'ok' : 'bad'}">${p.active ? 'Đang dùng' : 'Ngừng'}</span></td></tr>`).join('') || `<tr><td colspan="3">${App.empty('Chưa có chức danh', 'briefcase')}</td></tr>`}</table>
    <form id="pf" class="form-grid"><label>Tên chức danh<input name="name" required></label><div><button class="pri">${ic('plus')} Thêm chức danh</button></div></form></div>
  <div class="card"><h3>${ic('repeat')} Điều chuyển</h3>
    <form id="tf" class="form-grid"><label>Nhân viên<select name="emp">${emps.filter(e => e.status !== 'resigned').map(e => `<option value="${e.id}">${esc(e.full_name)} (${esc(e.code)})</option>`).join('')}</select></label>
      <label>Phòng ban mới<select name="department"><option value="">(Giữ nguyên)</option>${depts.filter(d => d.active).map(d => `<option>${esc(d.name)}</option>`).join('')}</select></label>
      <label>Chức danh mới<select name="position"><option value="">(Giữ nguyên)</option>${poss.filter(p => p.active).map(p => `<option>${esc(p.name)}</option>`).join('')}</select></label>
      <label>Ngày hiệu lực<input name="effective_date" type="date" required></label><label>Lý do<input name="reason"></label>
      <div><button class="pri">${ic('check')} Điều chuyển</button></div></form></div>` : ''}`;
  el.querySelector('#df')?.addEventListener('submit', async (ev) => { ev.preventDefault(); const b = App.form(ev.target); if (!b.parent_id) delete b.parent_id; await App.api('/api/hr/departments', 'POST', b); App.go('hr_org'); });
  el.querySelector('#pf')?.addEventListener('submit', async (ev) => { ev.preventDefault(); await App.api('/api/hr/positions', 'POST', App.form(ev.target)); App.go('hr_org'); });
  el.querySelector('#tf')?.addEventListener('submit', async (ev) => { ev.preventDefault(); const b = App.form(ev.target), id = b.emp; delete b.emp;
    for (const k of ['department', 'position']) if (!b[k]) delete b[k];
    await App.api(`/api/hr/employees/${id}/transfer`, 'POST', b); App.toast('Đã ghi điều chuyển'); App.go('hr_org'); });
  el.querySelectorAll('button[data-tg]').forEach(b => b.addEventListener('click', async () => { await App.api('/api/hr/departments/' + b.dataset.tg, 'PUT', { active: Number(b.dataset.a) }); App.go('hr_org'); }));
});
