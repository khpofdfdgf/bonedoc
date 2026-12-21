App.view('adm_branches', async (el, App) => {
  const e = App.esc, I = App.icon, isAdmin = App.hasRole('admin'), owner = !!App.user.owner;
  const render = async () => {
    const [rows, regions] = await Promise.all([App.api('/api/adm/branches'), App.api('/api/regions')]);
    // Chọn được khu vực mình quản trị (chủ: mọi khu vực đang hoạt động).
    const usable = regions.filter(r => r.active && r.can_admin);
    const opt = (cur) => usable.map(r => `<option value="${r.id}" ${r.id === cur ? 'selected' : ''}>${e(r.code)} - ${e(r.name)}</option>`).join('');
    el.innerHTML = `${isAdmin ? `<div class="card"><h3>Thêm chi nhánh</h3><form id="nf" class="form-grid">
      <label>Mã<input name="code" required></label><label>Tên<input name="name" required></label><label>Địa chỉ<input name="address"></label>
      <label>Khu vực<select name="region_id">${opt(App.user.region_id)}</select></label>
      <label>Số giấy phép hoạt động<input name="license_no"></label><label>Mã số thuế<input name="tax_code" placeholder="10 hoặc 13 số"></label><div style="align-self:end"><button class="pri">${I('plus')} Thêm chi nhánh</button></div></form>
      <p class="muted">Thêm chi nhánh không cần cài đặt lại. ${owner ? '' : 'Quản trị khu vực chỉ thêm và sửa chi nhánh trong khu vực mình quản trị.'} Gán người dùng vào chi nhánh ở tab Người dùng.</p></div>` : ''}
      <div class="card"><h3>Danh sách chi nhánh</h3>${rows.length ? `<table><tr><th>Mã</th><th>Khu vực</th><th>Tên</th><th>Địa chỉ</th><th>Giấy phép hoạt động</th><th>Mã số thuế</th><th class="num">Người dùng</th><th></th></tr>
      ${rows.map(b => { const ed = isAdmin && b.can_edit; return `<tr data-id="${b.id}"><td>${e(b.code)}</td>
        <td>${ed && owner ? `<select name="region_id">${opt(b.region_id)}</select>` : `<span class="tag">${e(b.region_code || '')}</span>`}</td>
        <td>${ed ? `<input name="name" value="${e(b.name)}">` : e(b.name)}</td><td>${ed ? `<input name="address" value="${e(b.address)}">` : e(b.address)}</td>
        <td>${ed ? `<input name="license_no" value="${e(b.license_no)}">` : e(b.license_no)} ${b.missing_license ? '<span class="tag warn">Thiếu</span>' : ''}</td>
        <td>${ed ? `<input name="tax_code" value="${e(b.tax_code)}">` : e(b.tax_code)}</td><td class="num">${b.users}</td>
        <td>${ed ? `<button class="ghost" data-a="save">${I('save')} Lưu</button> <button class="ghost" data-a="toggle">${b.active ? 'Ngừng hoạt động' : 'Kích hoạt'}</button>` : (b.active ? '' : '<span class="tag bad">Ngừng</span>')}</td></tr>`; }).join('')}</table>` : App.empty('Chưa có chi nhánh', 'building')}</div>`;
    el.querySelector('#nf')?.addEventListener('submit', async (ev) => { ev.preventDefault(); const o = App.form(ev.target); o.region_id = Number(o.region_id); await App.api('/api/adm/branches', 'POST', o); App.toast('Đã thêm'); render(); });
    el.querySelectorAll('tr[data-id]').forEach((tr, i) => tr.addEventListener('click', async (ev) => {
      const a = ev.target.closest('button')?.dataset.a; if (!a) return;
      const body = a === 'save' ? Object.fromEntries([...tr.querySelectorAll('input,select')].map(x => [x.name, x.name === 'region_id' ? Number(x.value) : x.value])) : { active: !rows[i].active };
      await App.api('/api/adm/branches/' + tr.dataset.id, 'PUT', body); App.toast('Đã lưu'); render();
    }));
  };
  await render();
});
