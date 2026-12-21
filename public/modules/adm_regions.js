// Khu vực: chủ phòng khám tạo/đổi tên/ngừng khu vực, gán chi nhánh vào khu vực, xem quản trị viên từng khu vực.
// Quản trị khu vực chỉ xem các khu vực của mình (API /api/regions trả mine/can_admin).
App.view('adm_regions', async (el, App) => {
  const e = App.esc, I = App.icon, owner = !!App.user.owner;
  const render = async () => {
    const regions = await App.api('/api/regions');
    const shown = owner ? regions : regions.filter(r => r.can_admin || r.mine);
    const opts = (cur) => regions.filter(r => r.active).map(r => `<option value="${r.id}" ${r.id === cur ? 'selected' : ''}>${e(r.code)} - ${e(r.name)}</option>`).join('');
    el.innerHTML = `${owner ? `<div class="card"><h3>Tạo khu vực</h3><form id="nf" class="form-grid">
      <label>Mã khu vực (chữ in hoa, số)<input name="code" required maxlength="20" placeholder="KV2"></label>
      <label>Tên khu vực<input name="name" required placeholder="Khu vực 2"></label>
      <div style="align-self:end"><button class="pri">${I('plus')} Tạo khu vực</button></div></form>
      <p class="muted">Mỗi khu vực có quản trị viên, bác sĩ và nhân viên riêng. Gói thuê bao giới hạn số khu vực. Dữ liệu chỉ chia sẻ giữa các khu vực khi chủ lập nhóm ở trang Liên khu vực.</p></div>` : ''}
      ${shown.length ? shown.map(r => `<div class="card" data-id="${r.id}"><h3>${I('map-pin')} ${e(r.code)} ${r.active ? '' : '<span class="tag bad">Đã ngừng</span>'} ${r.mine ? '<span class="tag ok">Khu vực của bạn</span>' : ''}</h3>
        <div class="toolbar">${owner ? `<label>Tên<input class="nm" value="${e(r.name)}"></label><button class="ghost" data-a="rename">${I('save')} Đổi tên</button>
          <button class="${r.active ? 'danger' : 'ghost'}" data-a="toggle">${I(r.active ? 'lock' : 'check')} ${r.active ? 'Ngừng khu vực' : 'Kích hoạt lại'}</button>` : `<b>${e(r.name)}</b>`}</div>
        <p><b>Quản trị khu vực:</b> ${r.admins.length ? r.admins.map(a => `<span class="tag">${e(a.full_name)}</span>`).join(' ') : '<span class="muted">chưa có</span>'}</p>
        <table><tr><th>Chi nhánh</th><th>Mã</th><th>Trạng thái</th>${owner ? '<th>Chuyển sang khu vực</th>' : ''}</tr>
        ${r.branches.length ? r.branches.map(b => `<tr data-b="${b.id}"><td>${e(b.name)}</td><td>${e(b.code)}</td><td>${b.active ? '<span class="tag ok">Hoạt động</span>' : '<span class="tag bad">Ngừng</span>'}</td>
          ${owner ? `<td><select class="mv">${opts(r.id)}</select> <button class="ghost" data-a="move">${I('arrow-left')} Chuyển</button></td>` : ''}</tr>`).join('') : `<tr><td colspan="4" class="muted">Chưa có chi nhánh. Tạo chi nhánh ở trang Chi nhánh và chọn khu vực này.</td></tr>`}</table></div>`).join('') : App.empty('Chưa có khu vực nào bạn xem được', 'map-pin')}`;

    el.querySelector('#nf')?.addEventListener('submit', async (ev) => {
      ev.preventDefault(); const o = App.form(ev.target); o.code = String(o.code).toUpperCase();
      await App.api('/api/regions', 'POST', o); App.toast('Đã tạo khu vực'); render();
    });
    el.querySelectorAll('.card[data-id]').forEach(card => card.addEventListener('click', async (ev) => {
      const btn = ev.target.closest('button[data-a]'); if (!btn) return;
      const id = card.dataset.id, r = regions.find(x => String(x.id) === id);
      if (btn.dataset.a === 'rename') await App.api('/api/regions/' + id, 'PUT', { name: card.querySelector('.nm').value });
      else if (btn.dataset.a === 'toggle') {
        if (r.active && !confirm(`Ngừng khu vực ${r.code}? Cần chuyển hết chi nhánh sang khu vực khác trước.`)) return;
        await App.api('/api/regions/' + id, 'PUT', { active: !r.active });
      } else if (btn.dataset.a === 'move') {
        const tr = btn.closest('tr'); await App.api(`/api/branches/${tr.dataset.b}/region`, 'PUT', { region_id: Number(tr.querySelector('.mv').value) });
      }
      App.toast('Đã cập nhật'); render();
    }));
  };
  await render();
});
