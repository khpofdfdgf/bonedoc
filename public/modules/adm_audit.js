App.view('adm_audit', async (el, App) => {
  const e = App.esc, I = App.icon;
  const regions = await App.api('/api/regions');
  const rname = Object.fromEntries(regions.map(r => [r.id, r.code]));
  el.innerHTML = `<form id="f" class="toolbar">
    <label>Người dùng<input name="user"></label><label>Khu vực<select name="region_id"><option value="">Tất cả trong phạm vi</option>${regions.map(r => `<option value="${r.id}">${e(r.code)} - ${e(r.name)}</option>`).join('')}</select></label>
    <label>Đối tượng<input name="entity" placeholder="patient, prescription..."></label>
    <label>Mã đối tượng<input name="entity_id"></label><label>Từ ngày<input name="from" type="date"></label><label>Đến ngày<input name="to" type="date"></label>
    <button class="pri">${I('search')} Lọc</button></form>
    <p class="muted">Chỉ xem: nhật ký bất biến, không có chức năng sửa hoặc xóa. ${App.user.owner ? '' : 'Bạn chỉ thấy thao tác của người trong khu vực mình quản trị. '}Tối đa 500 dòng mới nhất.</p><div id="out"></div>`;
  const run = async () => {
    const o = App.form(el.querySelector('#f')), qs = new URLSearchParams(Object.entries(o).filter(([, v]) => v)).toString();
    const rows = await App.api('/api/adm/audit' + (qs ? '?' + qs : ''));
    el.querySelector('#out').innerHTML = rows.length ? `<div class="card"><table><tr><th>Thời gian (UTC)</th><th>Người dùng</th><th>Khu vực</th><th>IP</th><th>Hành động</th><th>Đối tượng</th><th>Chi tiết</th></tr>
      ${rows.map(r => `<tr><td>${e(r.at)}</td><td>${e(r.username)}</td><td>${r.region_id ? `<span class="tag">${e(rname[r.region_id] || r.region_id)}</span>` : ''}</td><td>${e(r.ip)}</td><td>${e(r.action)}</td><td>${e(r.entity)} ${e(r.entity_id)}</td><td class="muted">${e(r.detail)}</td></tr>`).join('')}</table></div>` : App.empty('Không có bản ghi phù hợp', 'log');
  };
  el.querySelector('#f').onsubmit = (ev) => { ev.preventDefault(); run(); };
  run();
});
