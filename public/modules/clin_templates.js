// Tab "Mẫu bệnh án": tạo/sửa mẫu bệnh án theo chuyên khoa không cần lập trình. Sửa mẫu không làm đổi bệnh án đã lưu.
App.view('clin_templates', async (el, App) => {
  const E = App.esc, A = '/api/clinical/enc-templates';
  const TYPES = { text: 'Chữ ngắn', textarea: 'Chữ dài', number: 'Số', date: 'Ngày', select: 'Chọn một' };
  const $ = (s, r = el) => r.querySelector(s);
  let list = [], edit = null;

  async function load() {
    list = await App.api(`${A}?all=1`);
    el.innerHTML = `<div class="toolbar"><button class="pri" id="new">${App.icon('plus')} Tạo mẫu mới</button><span class="muted">${list.filter(t => t.active).length} mẫu đang dùng</span></div><div id="form"></div>
      <div class="card">${list.length ? `<div class="table-wrap"><table><thead><tr><th>Tên mẫu</th><th>Chuyên khoa</th><th class="num">Số trường</th><th class="num">Phiên bản</th><th>Trạng thái</th><th></th></tr></thead><tbody>${list.map(t => `<tr>
        <td><b>${E(t.name)}</b>${t.builtin ? ' <span class="tag">dựng sẵn</span>' : ''}</td><td>${E(t.specialty)}</td><td class="num">${t.fields.length}</td><td class="num">${E(t.version)}</td>
        <td><span class="tag ${t.active ? 'ok' : 'bad'}">${t.active ? 'Đang dùng' : 'Đã ẩn'}</span></td>
        <td><button data-e="${E(t.id)}">${App.icon('edit', 14)} Sửa</button> ${t.active ? `<button class="ghost" data-h="${E(t.id)}">${App.icon('eye-off', 14)} Ẩn</button>` : ''}</td></tr>`).join('')}</tbody></table></div>` : App.empty('Chưa có mẫu', 'clipboard-list')}</div>`;
    $('#new').addEventListener('click', () => { edit = { name: '', specialty: '', fields: [{ key: '', label: '', type: 'text' }] }; form(); });
    el.querySelectorAll('[data-e]').forEach(b => b.addEventListener('click', () => { const t = list.find(x => String(x.id) === b.dataset.e); edit = JSON.parse(JSON.stringify(t)); form(); }));
    el.querySelectorAll('[data-h]').forEach(b => b.addEventListener('click', async () => {
      if (!confirm('Ẩn mẫu này? Bệnh án đã lưu không bị ảnh hưởng.')) return; await App.api(`${A}/${b.dataset.h}`, 'DELETE'); load();
    }));
  }

  function form() {
    const f = $('#form');
    f.innerHTML = `<form class="card" id="tf"><h3>${App.icon('clipboard-list')} ${edit.id ? 'Sửa mẫu' : 'Mẫu mới'}</h3>
      <div class="form-grid"><label>Tên mẫu<input name="name" value="${E(edit.name)}" required></label><label>Chuyên khoa (mã ngắn)<input name="specialty" value="${E(edit.specialty)}"></label></div>
      <h3 style="margin-top:14px">Các trường</h3><div class="table-wrap"><table><thead><tr><th>Mã trường (a-z, 0-9, _)</th><th>Nhãn hiển thị</th><th>Kiểu</th><th>Lựa chọn (cách nhau bằng dấu phẩy)</th><th></th></tr></thead><tbody id="fl"></tbody></table></div>
      <div class="toolbar" style="margin:8px 0 0"><button type="button" id="addf">${App.icon('plus', 14)} Thêm trường</button><span class="muted">Trường trùng mã giữa các mẫu dùng chung dữ liệu khi bác sĩ đổi mẫu.</span></div>
      <div class="toolbar" style="margin:12px 0 0"><button class="pri">${App.icon('save')} Lưu mẫu</button><button type="button" class="ghost" id="cx">Hủy</button></div></form>`;
    const body = $('#fl', f);
    const draw = () => {
      body.innerHTML = edit.fields.map((x, i) => `<tr data-i="${i}"><td><input data-k="key" value="${E(x.key)}" pattern="[a-z][a-z0-9_]{0,39}" required style="width:150px"></td>
        <td><input data-k="label" value="${E(x.label)}" required style="width:100%"></td>
        <td><select data-k="type">${Object.entries(TYPES).map(([k, l]) => `<option value="${k}" ${x.type === k ? 'selected' : ''}>${l}</option>`).join('')}</select></td>
        <td><input data-k="options" value="${E((x.options || []).join(', '))}" ${x.type === 'select' ? '' : 'disabled'} style="width:100%"></td>
        <td><button type="button" class="btn-icon ghost" data-d="${i}" title="Bỏ trường" aria-label="Bỏ trường ${E(x.label || x.key)}">${App.icon('trash', 14)}</button></td></tr>`).join('');
      body.querySelectorAll('[data-k]').forEach(inp => inp.addEventListener('input', () => {
        const x = edit.fields[Number(inp.closest('tr').dataset.i)], k = inp.dataset.k;
        if (k === 'options') x.options = inp.value.split(',').map(s => s.trim()).filter(Boolean); else x[k] = inp.value;
        if (k === 'type') draw();
      }));
      body.querySelectorAll('[data-d]').forEach(b => b.addEventListener('click', () => { edit.fields.splice(Number(b.dataset.d), 1); draw(); }));
    };
    draw();
    $('#addf', f).addEventListener('click', () => { edit.fields.push({ key: '', label: '', type: 'text' }); draw(); });
    $('#cx', f).addEventListener('click', () => { f.innerHTML = ''; });
    $('#tf', f).addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const fm = App.form(ev.target);
      const fields = edit.fields.map(x => ({ key: x.key, label: x.label, type: x.type, ...(x.type === 'select' ? { options: x.options || [] } : {}) }));
      if (edit.id) await App.api(`${A}/${edit.id}`, 'PUT', { name: fm.name, specialty: fm.specialty, fields }); else await App.api(A, 'POST', { name: fm.name, specialty: fm.specialty, fields });
      App.toast('Đã lưu mẫu'); load();
    });
  }
  await load();
});
