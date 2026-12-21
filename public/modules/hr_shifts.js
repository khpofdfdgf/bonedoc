// Tab Xếp ca: lịch tuần, ca mẫu, xếp hàng loạt, sao chép, xung đột, xuất bản, đổi ca, ngày lễ.
App.view('hr_shifts', async (el, App) => {
  const { esc } = App, ic = (n) => App.icon(n);
  const canEdit = App.hasRole('hr') || App.hasRole('manager');
  const iso = (d) => d.toLocaleDateString('sv-SE');
  const monday = (d) => { const x = new Date(d); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x; };
  const start = App.hrWeek ? new Date(App.hrWeek) : monday(new Date());
  const days = Array.from({ length: 7 }, (_, i) => { const d = new Date(start); d.setDate(d.getDate() + i); return iso(d); });
  const [shifts, defs, holidays, swaps, emps] = await Promise.all([
    App.api(`/api/hr/shifts?from=${days[0]}&to=${days[6]}`), App.api('/api/hr/shift-defs'), App.api('/api/hr/holidays?year=' + days[0].slice(0, 4)),
    App.api('/api/hr/shift-swaps').catch(() => []), canEdit ? App.api('/api/hr/employees') : Promise.resolve([])]);
  const conflicts = canEdit ? (await App.api(`/api/hr/shifts/conflicts?from=${days[0]}&to=${days[6]}`)).conflicts : [];
  const names = [...new Map(shifts.map(s => [s.employee_id, s.full_name])).entries()];
  const dn = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];
  const draft = shifts.filter(s => s.published === 0).length;
  el.innerHTML = `
  <div class="toolbar"><button class="ghost" id="prev">${ic('chevron-down')} Tuần trước</button><b>${days[0]} đến ${days[6]}</b><button class="ghost" id="next">Tuần sau</button>
    ${canEdit ? `<button class="pri" id="pub">${ic('check')} Xuất bản tuần này</button><button class="ghost" id="copy">${ic('repeat')} Sao chép sang tuần sau</button>` : ''}</div>
  <div class="stats"><div class="stat"><div class="label">Ca trong tuần</div><div class="value">${shifts.length}</div></div>
    <div class="stat"><div class="label">Chưa xuất bản</div><div class="value">${draft}</div></div>
    <div class="stat"><div class="label">Xung đột</div><div class="value">${conflicts.length}</div></div></div>
  ${conflicts.length ? `<div class="card danger"><h3>${ic('alert-triangle')} Xung đột cần xử lý trước khi xuất bản</h3>${conflicts.map(c => `<div class="row"><span class="tag bad">${esc(c.type)}</span> ${esc(c.message)}</div>`).join('')}</div>` : ''}
  <div class="card"><h3>${ic('calendar')} Lịch tuần</h3>
    ${names.length ? `<table><tr><th>Nhân viên</th>${days.map((d, i) => `<th>${dn[i]} ${d.slice(8)}${holidays.some(h => h.date === d) ? ' <span class="tag warn">Lễ</span>' : ''}</th>`).join('')}</tr>
    ${names.map(([id, nm]) => `<tr><td>${esc(nm)}</td>${days.map(d => `<td>${shifts.filter(s => s.employee_id === id && s.work_date === d).map(s =>
      `<div class="tag ${s.published === 0 ? 'warn' : 'ok'}" title="${esc(s.name || '')} ${esc(s.room || '')}">${esc(s.start_time)}-${esc(s.end_time)}${s.kind === 'doctor' ? ' BS' : ''}${s.room ? ' ' + esc(s.room) : ''}
      ${canEdit ? `<button class="btn-icon ghost" data-del="${s.id}" title="Hủy ca" aria-label="Hủy ca">${ic('x')}</button>` : ''}</div>`).join('')}</td>`).join('')}</tr>`).join('')}</table>` : App.empty('Chưa có ca trong tuần này', 'calendar')}</div>
  ${canEdit ? `<form class="card" id="bf"><h3>Xếp ca hàng loạt (bản nháp)</h3><div class="form-grid">
    <label>Nhân viên (giữ Ctrl để chọn nhiều)<select name="employee_ids" multiple size="6">${emps.filter(e => e.status !== 'resigned').map(e => `<option value="${e.id}">${esc(e.full_name)}</option>`).join('')}</select></label>
    <label>Ca mẫu<select name="def_id"><option value="">(Nhập giờ)</option>${defs.filter(d => d.active).map(d => `<option value="${d.id}">${esc(d.name)} ${esc(d.start_time)}-${esc(d.end_time)}${d.overnight ? ' (qua đêm)' : ''}</option>`).join('')}</select></label>
    <label>Giờ vào<input name="start_time" type="time"></label><label>Giờ ra<input name="end_time" type="time"></label>
    <label>Từ ngày<input name="from" type="date" value="${days[0]}" required></label><label>Đến ngày<input name="to" type="date" value="${days[6]}" required></label>
    <label>Loại<select name="kind"><option value="office">Hành chính</option><option value="doctor">Bác sĩ khám</option><option value="technician">Kỹ thuật viên</option><option value="delivery">Giao hàng</option></select></label>
    <label>Phòng<input name="room"></label><label>Chi nhánh làm việc (mã số, để trống = chi nhánh của nhân viên; chỉ khu vực đã liên kết phần Nhân sự)<input name="branch_id" type="number" min="1"></label><label>Số lượt tối đa<input name="max_patients" type="number"></label>
    <label><input type="checkbox" name="skip_sunday" checked> Bỏ Chủ nhật</label></div><button class="pri">${ic('plus')} Xếp ca</button></form>
  <form class="card" id="df"><h3>Ca mẫu</h3>
    ${defs.length ? `<table><tr><th>Tên</th><th>Giờ</th><th class="num">Ngưỡng trễ (phút)</th></tr>${defs.map(d => `<tr><td>${esc(d.name)}</td><td>${esc(d.start_time)}-${esc(d.end_time)}${d.overnight ? ' <span class="tag warn">Qua đêm</span>' : ''}</td><td class="num">${d.late_grace_min ?? 'Mặc định (5)'}</td></tr>`).join('')}</table>` : App.empty('Chưa có ca mẫu', 'clock')}
    <div class="form-grid"><label>Tên ca<input name="name" required></label><label>Giờ vào<input name="start_time" type="time" required></label><label>Giờ ra<input name="end_time" type="time" required></label>
    <label>Ngưỡng trễ (phút)<input name="late_grace_min" type="number" min="0" max="120" placeholder="5"></label><div><button class="pri">${ic('plus')} Thêm ca mẫu</button></div></div></form>
  <form class="card" id="hf"><h3>Ngày lễ (dùng tính hệ số tăng ca)</h3>
    ${holidays.length ? `<table><tr><th>Ngày</th><th>Tên</th><th></th></tr>${holidays.map(h => `<tr><td>${esc(h.date)}</td><td>${esc(h.name)}</td><td><button class="btn-icon ghost" data-hd="${h.id}" title="Xóa" aria-label="Xóa ngày lễ">${ic('trash')}</button></td></tr>`).join('')}</table>` : App.empty('Chưa có ngày lễ năm này', 'calendar')}
    <div class="form-grid"><label>Ngày<input name="date" type="date" required></label><label>Tên<input name="name" required></label>
    <div><button class="pri">${ic('plus')} Thêm</button> <button type="button" class="ghost" id="seed">Thêm lễ dương lịch ${days[0].slice(0, 4)}</button></div></div></form>` : ''}
  <div class="card"><h3>${ic('repeat')} Đổi ca</h3>
    ${swaps.length ? `<table><tr><th>Ca</th><th>Từ</th><th>Sang</th><th>Trạng thái</th><th></th></tr>${swaps.map(w => `<tr><td>${esc(w.work_date)} ${esc(w.start_time)}-${esc(w.end_time)}</td><td>${esc(w.from_name)}</td><td>${esc(w.to_name)}</td>
      <td><span class="tag ${w.status === 'approved' ? 'ok' : w.status === 'pending' ? 'warn' : 'bad'}">${esc(w.status)}</span></td>
      <td>${canEdit && w.status === 'pending' ? `<button data-sw="${w.id}" data-a="1" class="pri">Duyệt</button> <button data-sw="${w.id}" data-a="0" class="ghost">Từ chối</button>` : ''}</td></tr>`).join('')}</table>` : App.empty('Chưa có yêu cầu đổi ca', 'repeat')}
    ${shifts.length ? `<form id="sf" class="form-grid"><label>Ca của tôi / cần đổi<select name="shift_id">${shifts.map(s => `<option value="${s.id}">${esc(s.full_name)} ${esc(s.work_date)} ${esc(s.start_time)}-${esc(s.end_time)}</option>`).join('')}</select></label>
      <label>Người nhận ca<select name="to_employee_id">${names.map(([id, nm]) => `<option value="${id}">${esc(nm)}</option>`).join('')}</select></label>
      <label>Lý do<input name="reason"></label><div><button class="pri">Gửi yêu cầu</button></div></form>` : ''}</div>`;
  const shift = (n) => { const d = new Date(start); d.setDate(d.getDate() + n); App.hrWeek = iso(d); App.go('hr_shifts'); };
  el.querySelector('#prev').addEventListener('click', () => shift(-7)); el.querySelector('#next').addEventListener('click', () => shift(7));
  el.querySelector('#pub')?.addEventListener('click', async () => {
    try { const r = await App.api('/api/hr/shifts/publish', 'POST', { from: days[0], to: days[6] }); App.toast(`Đã xuất bản ${r.published} ca`); App.go('hr_shifts'); } catch (e) { App.toast(e.message, true); }
  });
  el.querySelector('#copy')?.addEventListener('click', async () => { const r = await App.api('/api/hr/shifts/copy', 'POST', { from_start: days[0], to_start: iso(new Date(new Date(days[0]).getTime() + 7 * 864e5)) }); App.toast(`Đã sao chép ${r.created} ca (bản nháp)`); });
  el.querySelectorAll('button[data-del]').forEach(b => b.addEventListener('click', async () => { if (!confirm('Hủy ca này?')) return;
    const r = await App.api('/api/hr/shifts/' + b.dataset.del, 'DELETE'); const n = (r.affected_visits?.length || 0) + (r.affected_appointments?.length || 0);
    App.toast(n ? `Đã hủy ca. ${n} lịch hẹn/lượt khám bị ảnh hưởng: ${(r.affected_appointments || []).map(a => a.code).join(', ')}` : 'Đã hủy ca', !!n); App.go('hr_shifts'); }));
  el.querySelector('#bf')?.addEventListener('submit', async (ev) => { ev.preventDefault(); const f = ev.target, b = App.form(f);
    b.employee_ids = [...f.employee_ids.selectedOptions].map(o => Number(o.value)); b.skip_sunday = f.skip_sunday.checked;
    for (const k of ['def_id', 'start_time', 'end_time', 'room', 'max_patients', 'branch_id']) if (!b[k]) delete b[k];
    const r = await App.api('/api/hr/shifts/bulk', 'POST', b); App.toast(`Đã tạo ${r.created} ca nháp`); App.go('hr_shifts'); });
  el.querySelector('#df')?.addEventListener('submit', async (ev) => { ev.preventDefault(); const b = App.form(ev.target); if (!b.late_grace_min) delete b.late_grace_min; await App.api('/api/hr/shift-defs', 'POST', b); App.go('hr_shifts'); });
  el.querySelector('#hf')?.addEventListener('submit', async (ev) => { ev.preventDefault(); await App.api('/api/hr/holidays', 'POST', App.form(ev.target)); App.go('hr_shifts'); });
  el.querySelector('#seed')?.addEventListener('click', async () => { const r = await App.api('/api/hr/holidays/seed', 'POST', { year: Number(days[0].slice(0, 4)) }); App.toast(r.note); App.go('hr_shifts'); });
  el.querySelectorAll('button[data-hd]').forEach(b => b.addEventListener('click', async () => { await App.api('/api/hr/holidays/' + b.dataset.hd, 'DELETE'); App.go('hr_shifts'); }));
  el.querySelectorAll('button[data-sw]').forEach(b => b.addEventListener('click', async () => { try { await App.api(`/api/hr/shift-swaps/${b.dataset.sw}/decide`, 'POST', { approve: b.dataset.a === '1' }); App.go('hr_shifts'); } catch (e) { App.toast(e.message, true); } }));
  el.querySelector('#sf')?.addEventListener('submit', async (ev) => { ev.preventDefault(); const b = App.form(ev.target); b.shift_id = Number(b.shift_id); b.to_employee_id = Number(b.to_employee_id); await App.api('/api/hr/shift-swaps', 'POST', b); App.toast('Đã gửi yêu cầu'); App.go('hr_shifts'); });
});
