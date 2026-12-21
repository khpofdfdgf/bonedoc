// Tab Đào tạo (NS-23): khóa học, đăng ký, điểm danh (cộng tiết CME), khóa bắt buộc chưa hoàn thành.
App.view('hr_training', async (el, App) => {
  const { esc } = App, ic = (n) => App.icon(n);
  const roles = App.user.roles || [], isHr = roles.includes('hr') || roles.includes('manager');
  const KIND = { internal: 'Nội bộ', external: 'Bên ngoài', cme: 'CME y khoa', infection_control: 'Kiểm soát nhiễm khuẩn', fire_safety: 'PCCC', radiation_safety: 'An toàn bức xạ' };
  const courses = await App.api('/api/hr/courses');
  const me = (await App.api('/api/hr/me').catch(() => ({}))).employee;
  const mine = me ? await App.api(`/api/hr/employees/${me.id}/training`) : null;
  const overdue = isHr ? await App.api('/api/hr/training/overdue') : [];
  const run = async (fn, msg) => { try { await fn(); if (msg) App.toast(msg); App.go('hr_training'); } catch (e) { App.toast(e.message, true); } };
  el.innerHTML = `
  ${mine ? `<div class="stats"><div class="stat"><div class="label">Tiết CME tích lũy</div><div class="value">${mine.cme_total}</div></div><div class="stat"><div class="label">CME năm nay</div><div class="value">${mine.cme_year}</div></div></div>` : ''}
  <div class="card"><h3>${ic('clipboard-list')} Khóa đào tạo</h3><table><tr><th>Khóa</th><th>Loại</th><th>Thời gian</th><th class="num">Giờ</th><th class="num">CME</th><th>Bắt buộc</th><th class="num">Đăng ký</th><th class="num">Hoàn thành</th><th></th></tr>
    ${courses.map(c => `<tr><td>${esc(c.title)}</td><td>${esc(KIND[c.kind] || c.kind)}</td><td>${esc(c.start_date || '')} ${c.end_date ? '→ ' + esc(c.end_date) : ''}</td><td class="num">${c.hours}</td><td class="num">${c.cme_hours}</td><td>${c.mandatory ? '<span class="tag warn">Bắt buộc</span>' : ''}</td><td class="num">${c.enrolled}</td><td class="num">${c.completed}</td>
      <td>${me ? `<button class="ghost" data-en="${c.id}">Đăng ký</button>` : ''}${isHr ? ` <button class="ghost" data-at="${c.id}">${ic('check')} Điểm danh</button>` : ''}</td></tr>`).join('') || `<tr><td colspan="9">${App.empty('Chưa có khóa đào tạo', 'clipboard-list')}</td></tr>`}</table>
    ${isHr ? `<form id="cf" class="form-grid"><label>Tên khóa<input name="title" required></label><label>Loại<select name="kind">${Object.entries(KIND).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></label>
      <label>Số giờ<input name="hours" type="number" step="0.5" value="0"></label><label>Tiết CME<input name="cme_hours" type="number" step="0.5" value="0"></label><label>Chi phí (VND)<input name="cost" type="number" value="0"></label><label>Cam kết gắn bó (tháng)<input name="bond_months" type="number" value="0"></label>
      <label>Bắt đầu<input name="start_date" type="date"></label><label>Kết thúc<input name="end_date" type="date"></label><label>Chức danh bắt buộc (cách nhau dấu phẩy; trống = tất cả)<input name="mandatory_positions"></label>
      <label><input type="checkbox" name="mandatory"> Khóa bắt buộc</label><div><button class="pri">${ic('plus')} Thêm khóa</button></div></form>` : ''}</div>
  ${mine ? `<div class="card"><h3>Đào tạo của tôi</h3>${mine.enrollments.length ? `<table><tr><th>Khóa</th><th>Trạng thái</th><th class="num">Điểm</th><th class="num">CME</th><th>Hoàn thành</th><th></th></tr>${mine.enrollments.map(x => `<tr><td>${esc(x.title)}</td><td>${esc(x.status)}</td><td class="num">${x.score ?? ''}</td><td class="num">${x.cme_awarded}</td><td>${esc(x.completed_at || '')}</td><td>${x.cert_name ? `<button class="ghost" data-ce="${x.id}">Chứng nhận</button>` : ''}</td></tr>`).join('')}</table>` : App.empty('Chưa đăng ký khóa nào', 'clipboard-list')}</div>` : ''}
  ${isHr ? `<div class="card"><h3>${ic('alert-triangle')} Chưa hoàn thành khóa bắt buộc</h3><div class="toolbar"><button class="ghost" id="rm">${ic('bell')} Nhắc nhân viên</button></div>${overdue.length ? `<table><tr><th>Nhân viên</th><th>Chức danh</th><th>Khóa</th><th>Hạn</th></tr>${overdue.map(o => `<tr><td>${esc(o.full_name)} (${esc(o.code)})</td><td>${esc(o.position)}</td><td>${esc(o.course)}</td><td>${esc(o.end_date || '')}</td></tr>`).join('')}</table>` : App.empty('Mọi người đã hoàn thành', 'circle-check')}</div>` : ''}`;
  el.querySelector('#cf')?.addEventListener('submit', (ev) => { ev.preventDefault(); const b = App.form(ev.target); for (const k of ['hours', 'cme_hours', 'cost', 'bond_months']) b[k] = Number(b[k] || 0); b.mandatory = ev.target.mandatory.checked;
    b.mandatory_positions = String(b.mandatory_positions || '').split(',').map(s => s.trim()).filter(Boolean); for (const k of ['start_date', 'end_date']) if (!b[k]) delete b[k]; run(() => App.api('/api/hr/courses', 'POST', b), 'Đã thêm khóa'); });
  el.querySelectorAll('button[data-en]').forEach(b => b.addEventListener('click', () => run(() => App.api(`/api/hr/courses/${b.dataset.en}/enroll`, 'POST', {}), 'Đã đăng ký')));
  el.querySelectorAll('button[data-ce]').forEach(b => b.addEventListener('click', async () => { try { const c = await App.api(`/api/hr/enrollments/${b.dataset.ce}/certificate`); const a = document.createElement('a'); a.href = 'data:application/octet-stream;base64,' + c.data; a.download = c.name; a.click(); } catch (e) { App.toast(e.message, true); } }));
  el.querySelectorAll('button[data-at]').forEach(b => b.addEventListener('click', async () => {
    const list = await App.api(`/api/hr/courses/${b.dataset.at}/enrollments`); if (!list.length) return App.toast('Chưa có người đăng ký', true);
    const out = []; for (const x of list) { const st = prompt(`${x.full_name}: completed / attended / absent / failed`, x.status === 'registered' ? 'completed' : x.status); if (st === null) return; const score = st === 'completed' ? prompt('Điểm (0-100, bỏ trống nếu không có):') : ''; out.push({ employee_id: x.employee_id, status: st, score: score ? Number(score) : undefined }); }
    run(() => App.api(`/api/hr/courses/${b.dataset.at}/attendance`, 'POST', { results: out }), 'Đã cập nhật điểm danh và tiết CME'); }));
  el.querySelector('#rm')?.addEventListener('click', () => run(() => App.api('/api/hr/training/remind', 'POST', {}), 'Đã gửi nhắc'));
});
