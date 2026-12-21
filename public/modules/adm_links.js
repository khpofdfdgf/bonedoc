// Liên khu vực (chủ phòng khám): nhóm ≥ 2 khu vực + phần dùng chung. Ma trận khu vực x khu vực cho từng phần.
// Không bắc cầu: nhóm {1,2} và {2,3} không cho khu vực 1 thấy khu vực 3.
App.view('adm_links', async (el, App) => {
  const e = App.esc, I = App.icon;
  const render = async (edit) => {
    const [regions, d] = await Promise.all([App.api('/api/regions'), App.api('/api/region-links')]);
    const active = regions.filter(r => r.active), links = d.links, cur = edit ? links.find(l => l.id === edit) : null;
    const chk = (name, val, on) => `<label class="chk" style="display:flex;flex-direction:row;align-items:center;gap:6px"><input type="checkbox" style="width:auto" name="${name}" value="${e(val)}" ${on ? 'checked' : ''}>`;
    // Ma trận: ô (A,B) = có ít nhất một nhóm đang hoạt động chứa cả A và B và có phần đó.
    const linked = (scope, a, b) => links.some(l => l.active && l.scopes.includes(scope) && l.region_ids.includes(a) && l.region_ids.includes(b));
    const matrix = (s) => `<div class="card"><h3>Ma trận: ${e(s.label)}</h3><table><tr><th>Xem dữ liệu của &rarr;<br><span class="muted">người ở khu vực &darr;</span></th>${active.map(r => `<th>${e(r.code)}</th>`).join('')}</tr>
      ${active.map(a => `<tr><th>${e(a.code)}</th>${active.map(b => `<td>${a.id === b.id ? '<span class="muted">-</span>' : linked(s.key, a.id, b.id) ? `<span class="tag ok">${I('check', 14)} có</span>` : '<span class="muted">không</span>'}</td>`).join('')}</tr>`).join('')}</table></div>`;
    el.innerHTML = `<div class="card"><h3>${cur ? 'Sửa nhóm liên kết' : 'Tạo nhóm liên kết'}</h3>
      <form id="lf" class="form-grid"><label>Tên nhóm<input name="name" value="${e(cur?.name || '')}" placeholder="Nhóm 1-2"></label><label>Ghi chú<input name="note" value="${e(cur?.note || '')}"></label>
      <fieldset style="grid-column:1/-1"><legend>Khu vực trong nhóm (chọn ít nhất 2)</legend>${active.map(r => chk('region_ids', r.id, cur?.region_ids.includes(r.id)) + `<b>${e(r.code)}</b> ${e(r.name)}</label>`).join('')}</fieldset>
      <fieldset style="grid-column:1/-1"><legend>Phần dùng chung</legend>${d.scopes.map(s => chk('scopes', s.key, cur?.scopes.includes(s.key)) + `${e(s.label)}</label>`).join('')}</fieldset>
      <div><button class="pri">${I('save')} ${cur ? 'Lưu nhóm' : 'Tạo nhóm'}</button> ${cur ? '<button type="button" class="ghost" id="cx">Hủy sửa</button>' : ''}</div></form>
      <p class="muted">${I('info', 14)} Không tự bắc cầu: có nhóm 1-2 và nhóm 2-3 không có nghĩa khu vực 1 thấy khu vực 3. Muốn 1-3 phải tạo nhóm riêng. Chủ phòng khám luôn thấy mọi khu vực.</p></div>
      <div class="card"><h3>Các nhóm liên kết</h3>${links.length ? `<table><tr><th>Nhóm</th><th>Khu vực</th><th>Phần dùng chung</th><th>Trạng thái</th><th></th></tr>
      ${links.map(l => `<tr data-id="${l.id}"><td>${e(l.name)}${l.note ? `<br><span class="muted">${e(l.note)}</span>` : ''}</td>
        <td>${l.region_ids.map(id => `<span class="tag">${e(regions.find(r => r.id === id)?.code || id)}</span>`).join(' ')}</td>
        <td>${l.scopes.map(k => `<span class="tag">${e(d.scopes.find(s => s.key === k)?.label || k)}</span>`).join(' ')}</td>
        <td>${l.active ? '<span class="tag ok">Đang dùng</span>' : '<span class="tag bad">Đã ngừng</span>'}</td>
        <td><button class="ghost" data-a="edit">${I('edit')} Sửa</button> ${l.active ? `<button class="danger" data-a="stop">${I('lock')} Ngừng</button>` : `<button class="ghost" data-a="on">${I('check')} Dùng lại</button>`}</td></tr>`).join('')}</table>` : App.empty('Chưa có nhóm liên kết: các khu vực đang tách biệt hoàn toàn', 'link')}</div>
      ${d.scopes.map(matrix).join('')}`;
    const f = el.querySelector('#lf');
    f.onsubmit = async (ev) => {
      ev.preventDefault();
      const body = { name: f.name.value.trim(), note: f.note.value.trim() || null,
        region_ids: [...f.querySelectorAll('[name=region_ids]:checked')].map(x => Number(x.value)), scopes: [...f.querySelectorAll('[name=scopes]:checked')].map(x => x.value) };
      if (cur) await App.api('/api/region-links/' + cur.id, 'PUT', { ...body, active: cur.active }); else await App.api('/api/region-links', 'POST', body);
      App.toast('Đã lưu nhóm liên kết'); render();
    };
    el.querySelector('#cx')?.addEventListener('click', () => render());
    el.querySelectorAll('tr[data-id]').forEach(tr => tr.addEventListener('click', async (ev) => {
      const a = ev.target.closest('button[data-a]')?.dataset.a; if (!a) return; const id = Number(tr.dataset.id), l = links.find(x => x.id === id);
      if (a === 'edit') return render(id);
      if (a === 'stop') { if (!confirm('Ngừng nhóm này? Các khu vực sẽ không còn thấy dữ liệu của nhau qua nhóm.')) return; await App.api('/api/region-links/' + id, 'DELETE'); }
      else await App.api('/api/region-links/' + id, 'PUT', { name: l.name, note: l.note, region_ids: l.region_ids, scopes: l.scopes, active: true });
      App.toast('Đã cập nhật'); render();
    }));
  };
  await render();
});
