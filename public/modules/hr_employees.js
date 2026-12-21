// Tab Nhân sự: danh sách, thêm, nhập CSV, chứng chỉ sắp hết hạn, chi tiết hồ sơ (lịch sử, chứng chỉ, người phụ thuộc, tệp, điều chuyển).
App.view('hr_employees', async (el, App) => {
  const { esc } = App, ic = (n) => App.icon(n);
  const canEdit = App.hasRole('hr') || App.hasRole('manager');
  const [list, exp] = await Promise.all([App.api('/api/hr/employees'), App.api('/api/hr/licenses/expiring?days=90')]);
  const stLabel = { working: 'Đang làm', probation: 'Thử việc', maternity: 'Nghỉ thai sản', unpaid_leave: 'Nghỉ không lương', resigned: 'Đã nghỉ việc' };
  const tag = (l) => l.state === 'expired' ? '<span class="tag bad">Hết hạn</span>' : `<span class="tag ${l.days_left <= 30 ? 'bad' : 'warn'}">Còn ${l.days_left} ngày</span>`;
  el.innerHTML = `
  <div class="stats">
    <div class="stat"><div class="label">Nhân viên</div><div class="value">${list.length}</div></div>
    <div class="stat"><div class="label">Đang làm</div><div class="value">${list.filter(e => e.status === 'working').length}</div></div>
    <div class="stat"><div class="label">Chứng chỉ sắp hết hạn (90 ngày)</div><div class="value">${exp.length}</div></div>
  </div>
  <div class="toolbar"><input id="q" placeholder="Tìm theo tên, mã, SĐT, chức danh..." aria-label="Tìm nhân viên">
    ${canEdit ? `<button class="pri" id="add">${ic('user-plus')} Thêm nhân viên</button><button class="ghost" id="imp">${ic('upload')} Nhập CSV</button>` : ''}
    <a class="ghost" href="/api/hr/employees-export" download>${ic('download')} Xuất CSV</a>
    <a class="ghost" href="/api/hr/licenses/expiring-export?days=90" download>${ic('download')} Chứng chỉ sắp hết hạn</a></div>
  <div id="form"></div>
  ${exp.length ? `<div class="card warn"><h3>${ic('alert-triangle')} Chứng chỉ hành nghề sắp hết hạn</h3>
    <table><tr><th>Nhân viên</th><th>Loại</th><th>Số</th><th>Hết hạn</th><th>Tình trạng</th></tr>
    ${exp.map(l => `<tr><td>${esc(l.full_name)}</td><td>${esc(l.type)}</td><td>${esc(l.number)}</td><td>${esc((l.expires_at || '').slice(0, 10))}</td><td>${tag(l)}</td></tr>`).join('')}</table></div>` : ''}
  <div class="card"><table id="t"></table></div><div id="d"></div>`;
  const draw = (rows) => {
    el.querySelector('#t').innerHTML = rows.length ? '<tr><th>Mã</th><th>Họ tên</th><th>Chức danh</th><th>Phòng ban</th><th>CCCD</th><th>SĐT</th><th>Trạng thái</th><th></th></tr>' +
      rows.map(e => `<tr><td>${esc(e.code)}</td><td>${esc(e.full_name)}</td><td>${esc(e.position)}</td><td>${esc(e.department || '')}</td>
        <td>${esc(e.national_id)} ${canEdit ? `<button class="btn-icon ghost" data-reveal="${e.id}" title="Xem CCCD đầy đủ" aria-label="Xem CCCD đầy đủ">${ic('eye')}</button>` : ''}</td>
        <td>${esc(e.phone || '')}</td><td><span class="tag ${e.status === 'working' ? 'ok' : e.status === 'resigned' ? 'bad' : 'warn'}">${esc(stLabel[e.status] || e.status)}</span></td>
        <td><button class="ghost" data-open="${e.id}">${ic('id-card')} Hồ sơ</button></td></tr>`).join('') : `<tr><td>${App.empty('Chưa có nhân viên', 'users')}</td></tr>`;
    el.querySelectorAll('#t button[data-reveal]').forEach(b => b.addEventListener('click', async () => {
      const reason = prompt('Lý do xem CCCD đầy đủ (được ghi nhật ký):'); if (!reason) return;
      const r = await App.api(`/api/hr/employees/${b.dataset.reveal}/reveal-national-id`, 'POST', { reason });
      b.parentNode.firstChild.textContent = r.national_id + ' '; b.remove();
    }));
    el.querySelectorAll('#t button[data-open]').forEach(b => b.addEventListener('click', () => open(Number(b.dataset.open))));
  };
  draw(list);
  el.querySelector('#q').addEventListener('input', async (ev) => draw(await App.api('/api/hr/employees?q=' + encodeURIComponent(ev.target.value))));

  const open = async (id) => {
    const [e, lic, deps, att, tr] = await Promise.all([App.api('/api/hr/employees/' + id), App.api(`/api/hr/employees/${id}/licenses`), App.api(`/api/hr/employees/${id}/dependants`),
      App.api(`/api/hr/employees/${id}/attachments`).catch(() => []), App.api(`/api/hr/employees/${id}/transfers`).catch(() => [])]);
    const d = el.querySelector('#d');
    d.innerHTML = `<div class="card"><h3>${ic('id-card')} ${esc(e.full_name)} (${esc(e.code)})</h3>
      <div class="stats"><div class="stat"><div class="label">Chức danh</div><div class="value">${esc(e.position)}</div></div>
      <div class="stat"><div class="label">Vào làm</div><div class="value">${esc(e.join_date)}</div></div>
      <div class="stat"><div class="label">MST</div><div class="value">${esc(e.tax_code || '-')}</div></div></div>
      <h3>Chứng chỉ hành nghề</h3>
      ${lic.length ? `<table><tr><th>Loại</th><th>Số</th><th>Hết hạn</th><th>Trạng thái</th></tr>${lic.map(l => `<tr><td>${esc(l.type)}</td><td>${esc(l.number)}</td><td>${esc((l.expires_at || '').slice(0, 10))}</td>
        <td><span class="tag ${l.state === 'valid' ? 'ok' : 'bad'}">${l.state === 'valid' ? 'Còn hiệu lực' : l.state === 'expired' ? 'Hết hạn' : 'Thu hồi'}</span></td></tr>`).join('')}</table>` : App.empty('Chưa có chứng chỉ', 'file-medical')}
      ${canEdit ? `<form id="lf" class="form-grid"><label>Loại<input name="type" value="CCHN" required></label><label>Số<input name="number" required></label>
        <label>Ngày hết hạn<input name="expires_at" type="date"></label><div><button class="pri">${ic('plus')} Thêm chứng chỉ</button></div></form>` : ''}
      <h3>Người phụ thuộc (giảm trừ thuế)</h3>
      ${deps.length ? `<table><tr><th>Họ tên</th><th>Quan hệ</th><th>Từ tháng</th><th>Đến tháng</th></tr>${deps.map(x => `<tr><td>${esc(x.name)}</td><td>${esc(x.relation || '')}</td><td>${esc(x.from_month)}</td><td>${esc(x.to_month || 'Đang giảm trừ')}</td></tr>`).join('')}</table>` : App.empty('Chưa có người phụ thuộc', 'users')}
      ${canEdit ? `<form id="df" class="form-grid"><label>Họ tên<input name="name" required></label><label>Quan hệ<input name="relation"></label>
        <label>Từ tháng<input name="from_month" placeholder="YYYY-MM" required pattern="\\d{4}-\\d{2}"></label><div><button class="pri">${ic('plus')} Thêm</button></div></form>` : ''}
      <h3>Tệp đính kèm</h3>
      ${att.length ? `<table><tr><th>Loại</th><th>Tên tệp</th><th class="num">Dung lượng</th></tr>${att.map(a => `<tr><td>${esc(a.kind)}</td><td><a href="/api/hr/attachments/${a.id}" target="_blank">${esc(a.filename)}</a></td><td class="num">${Math.round((a.size || 0) / 1024)} KB</td></tr>`).join('')}</table>` : App.empty('Chưa có tệp', 'file-medical')}
      ${canEdit ? `<div class="toolbar"><select id="akind"><option value="id_scan">Scan CCCD</option><option value="degree">Bằng cấp</option><option value="cv">Sơ yếu lý lịch</option><option value="health">Khám sức khỏe</option><option value="other">Khác</option></select>
        <input type="file" id="afile" aria-label="Chọn tệp (tối đa 1,3 MB)"></div>` : ''}
      <h3>Điều chuyển</h3>
      ${tr.length ? `<table><tr><th>Hiệu lực</th><th>Từ</th><th>Đến</th><th>Lý do</th></tr>${tr.map(x => `<tr><td>${esc(x.effective_date)}</td><td>${esc(x.from_department || '')} / ${esc(x.from_position || '')}</td><td>${esc(x.to_department || '')} / ${esc(x.to_position || '')}</td><td>${esc(x.reason || '')}</td></tr>`).join('')}</table>` : App.empty('Chưa có điều chuyển', 'repeat')}
      ${e.history ? `<h3>Lịch sử chỉnh sửa hồ sơ</h3>${e.history.length ? `<table><tr><th>Thời điểm</th><th>Trường</th><th>Cũ</th><th>Mới</th></tr>${e.history.map(h => `<tr><td>${esc(h.at)}</td><td>${esc(h.field)}</td><td>${esc(h.old_value || '')}</td><td>${esc(h.new_value || '')}</td></tr>`).join('')}</table>` : App.empty('Chưa có chỉnh sửa', 'log')}` : ''}
    </div>`;
    const lf = d.querySelector('#lf'); if (lf) lf.addEventListener('submit', async (ev) => { ev.preventDefault(); await App.api(`/api/hr/employees/${id}/licenses`, 'POST', App.form(lf)); App.toast('Đã thêm chứng chỉ'); open(id); });
    const df = d.querySelector('#df'); if (df) df.addEventListener('submit', async (ev) => { ev.preventDefault(); await App.api(`/api/hr/employees/${id}/dependants`, 'POST', App.form(df)); App.toast('Đã thêm'); open(id); });
    const af = d.querySelector('#afile'); if (af) af.addEventListener('change', async () => {
      const f = af.files[0]; if (!f) return;
      if (f.size > 1.3 * 1024 * 1024) return App.toast('Tệp tối đa 1,3 MB', true);
      const data = btoa(String.fromCharCode(...new Uint8Array(await f.arrayBuffer())));
      await App.api(`/api/hr/employees/${id}/attachments`, 'POST', { filename: f.name, mime: f.type, kind: d.querySelector('#akind').value, data }); App.toast('Đã đính kèm'); open(id);
    });
    d.scrollIntoView?.({ behavior: 'smooth' });
  };

  const form = el.querySelector('#form');
  el.querySelector('#add')?.addEventListener('click', () => {
    form.innerHTML = `<form class="card" id="f"><h3>Thêm nhân viên</h3><div class="form-grid">
      <label>Họ tên<input name="full_name" required></label><label>Ngày sinh<input name="dob" type="date" required></label>
      <label>CCCD (9-12 số)<input name="national_id" required pattern="\\d{9,12}"></label><label>Ngày vào làm<input name="join_date" type="date" required></label>
      <label>Chức danh<input name="position" required></label><label>Phòng ban<input name="department"></label>
      <label>Mã số thuế<input name="tax_code"></label><label>SĐT<input name="phone"></label>
      <label>Số tài khoản<input name="bank_account"></label><label>Ngân hàng<input name="bank_name"></label>
      <label>ID tài khoản đăng nhập<input name="user_id" type="number"></label>
      <label>Cư trú thuế<select name="resident"><option value="1">Cá nhân cư trú</option><option value="0">Không cư trú (thuế 20%)</option></select></label></div>
      <div class="toolbar"><button class="pri">${ic('save')} Lưu</button><button type="button" class="ghost" id="cancel">${ic('x')} Hủy</button></div></form>`;
    const f = form.querySelector('#f');
    f.addEventListener('submit', async (ev) => { ev.preventDefault(); await App.api('/api/hr/employees', 'POST', App.form(f)); App.toast('Đã lưu'); App.go('hr_employees'); });
    form.querySelector('#cancel').addEventListener('click', () => { form.innerHTML = ''; });
  });
  el.querySelector('#imp')?.addEventListener('click', () => {
    form.innerHTML = `<div class="card"><h3>Nhập nhân viên từ CSV</h3>
      <p class="muted">Dùng Excel: Lưu thành "CSV UTF-8". Cột: Họ tên, Ngày sinh (YYYY-MM-DD), CCCD, Ngày vào làm, Chức danh, Phòng ban, Mã số thuế, SĐT. Tối đa 2000 dòng. <a href="/api/hr/employees-import-template" download>Tải tệp mẫu</a></p>
      <div class="toolbar"><input type="file" id="cf" accept=".csv,text/csv"><button class="pri" id="go">${ic('upload')} Nhập</button></div><div id="res"></div></div>`;
    form.querySelector('#go').addEventListener('click', async () => {
      const f = form.querySelector('#cf').files[0]; if (!f) return App.toast('Chọn tệp CSV', true);
      const r = await App.api('/api/hr/employees/import', 'POST', { csv: await f.text() });
      form.querySelector('#res').innerHTML = `<p><span class="tag ok">Thành công ${r.created}</span> <span class="tag ${r.failed ? 'bad' : 'ok'}">Lỗi ${r.failed}</span></p>
        ${r.failed ? `<table><tr><th class="num">Dòng</th><th>Họ tên</th><th>Lỗi</th></tr>${r.errors.map(x => `<tr><td class="num">${x.row}</td><td>${esc(x.name)}</td><td>${esc(x.error)}</td></tr>`).join('')}</table>
        <a class="ghost" id="dl" href="#">${ic('download')} Tải tệp lỗi</a>` : ''}`;
      form.querySelector('#dl')?.addEventListener('click', (ev) => { ev.preventDefault(); const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([r.error_csv], { type: 'text/csv' })); a.download = 'loi-nhap-nhan-vien.csv'; a.click(); });
    });
  });
});
