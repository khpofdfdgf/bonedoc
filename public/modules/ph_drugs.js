App.view('ph_drugs', async (el, App) => {
  const { esc, api } = App, ic = (n) => App.icon(n, 16);
  const canEdit = App.hasRole('pharmacist') || App.hasRole('manager'), isMgr = App.hasRole('manager');
  const CC = { normal: 'Thường', antibiotic: 'Kháng sinh', narcotic: 'Gây nghiện', psychotropic: 'Hướng thần', precursor: 'Tiền chất' };
  const KIND = (d) => d.kind === 'supply' ? (d.supply_scope === 'internal' ? 'Vật tư nội bộ' : 'Vật tư bán') : 'Thuốc';
  const st = { search: '', cls: '', kind: '', sel: null, showNew: false, showImport: false, importRes: null };
  // Gọi API nhưng giữ lại mã lỗi để xử lý riêng (cảnh báo giá thấp hơn giá vốn)
  const call = async (url, method = 'GET', body) => {
    const r = await fetch(url, { method, headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'clinic' }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { ok: r.ok, status: r.status, data: await r.json().catch(() => ({})) };
  };
  const field = (label, inner) => `<label>${label}${inner}</label>`;

  async function render() {
    const qs = new URLSearchParams({ ...(st.search && { search: st.search }), ...(st.cls && { control_class: st.cls }), ...(st.kind && { kind: st.kind }) });
    const rows = await api('/api/ph/drugs?' + qs);
    const avail = new Map((await api('/api/ph/availability')).map(a => [a.drug_id, a.available]));
    const levels = canEdit ? new Map((await api('/api/ph/levels')).map(l => [l.drug_id, l])) : new Map();
    const near = canEdit ? new Set((await api('/api/ph/alerts')).near_expiry.map(x => x.drug_id)) : new Set();
    const suppliers = canEdit ? await api('/api/ph/suppliers') : [];
    el.innerHTML = `
      <div class="toolbar">
        <input id="q" class="grow" placeholder="Tìm theo tên, hoạt chất, mã hoặc mã vạch" value="${esc(st.search)}">
        <select id="kd"><option value="">Thuốc và vật tư</option><option value="drug" ${st.kind === 'drug' ? 'selected' : ''}>Chỉ thuốc</option><option value="supply" ${st.kind === 'supply' ? 'selected' : ''}>Chỉ vật tư</option></select>
        <select id="cc"><option value="">Mọi nhóm kiểm soát</option>${Object.entries(CC).map(([k, v]) => `<option value="${k}" ${k === st.cls ? 'selected' : ''}>${v}</option>`).join('')}</select>
        <button id="go">${ic('search')} Tìm</button>
        ${canEdit ? `<button class="pri" id="new">${ic('plus')} Thêm thuốc / vật tư</button><button id="imp">${ic('upload')} Nhập từ CSV</button>` : ''}
      </div>
      ${st.showNew ? newForm(suppliers) : ''}
      ${st.showImport ? importCard() : ''}
      <div class="card">
        ${rows.length ? `<table><tr><th>Mã</th><th>Tên</th><th>Hoạt chất</th><th>Hàm lượng</th><th>Dạng</th><th>ĐV</th><th>Loại</th><th>Nhóm</th><th class="num">Giá bán</th><th class="num">Tồn khả dụng</th><th>Trạng thái</th><th></th></tr>
        ${rows.map(d => {
          const a = avail.get(d.id) ?? 0, lv = levels.get(d.id), low = lv && lv.min_qty > 0 && a < lv.min_qty;
          return `<tr data-id="${d.id}" class="${st.sel === d.id ? 'sel' : ''}"><td>${esc(d.code)}</td><td>${esc(d.name)} ${near.has(d.id) ? '<span class="tag warn">Cận date</span>' : ''}</td><td>${esc(d.active_ingredient)}</td><td>${esc(d.strength)}</td><td>${esc(d.dosage_form)}</td><td>${esc(d.unit)}</td>
          <td>${esc(KIND(d))}</td><td><span class="tag ${d.control_class === 'normal' ? '' : 'warn'}">${esc(CC[d.control_class] || d.control_class)}</span></td>
          <td class="num" style="white-space:nowrap">${App.money(d.sale_price)}</td><td class="num">${a} ${low ? '<span class="tag bad">Sắp hết</span>' : ''}</td>
          <td>${d.active ? '<span class="tag ok">Đang dùng</span>' : '<span class="tag bad">Ngừng</span>'}</td>
          <td>${canEdit ? `<button class="ghost btn-icon" title="Giá, đơn vị, thông tin" aria-label="Chi tiết" data-d="${d.id}">${ic('edit')}</button>
            <button class="ghost btn-icon" title="${d.active ? 'Ngừng sử dụng' : 'Dùng lại'}" aria-label="${d.active ? 'Ngừng sử dụng' : 'Dùng lại'}" data-t="${d.id}" data-a="${d.active ? 0 : 1}">${ic(d.active ? 'x' : 'check')}</button>` : ''}</td></tr>`;
        }).join('')}</table>` : App.empty('Không có thuốc/vật tư phù hợp', 'pill')}
      </div>
      <div id="detail"></div>`;
    el.querySelector('#go').onclick = () => { st.search = el.querySelector('#q').value.trim(); st.cls = el.querySelector('#cc').value; st.kind = el.querySelector('#kd').value; render(); };
    el.querySelector('#q').onkeydown = (e) => { if (e.key === 'Enter') el.querySelector('#go').click(); };
    el.querySelector('#new')?.addEventListener('click', () => { st.showNew = !st.showNew; st.showImport = false; render(); });
    el.querySelector('#imp')?.addEventListener('click', () => { st.showImport = !st.showImport; st.showNew = false; render(); });
    el.querySelector('#nf')?.addEventListener('submit', async (e) => {
      e.preventDefault(); const f = App.form(e.target); for (const k in f) if (f[k] === '' || f[k] === null) delete f[k];
      if (f.requires_expiry === false) f.requires_expiry = 0; else delete f.requires_expiry;
      await api('/api/ph/drugs', 'POST', f); App.toast('Đã thêm'); st.showNew = false; render();
    });
    el.querySelector('#kind')?.addEventListener('change', (e) => { el.querySelector('#scope-wrap').style.display = e.target.value === 'supply' ? '' : 'none'; });
    wireImport();
    el.querySelectorAll('button[data-t]').forEach(b => b.onclick = async () => { await api('/api/ph/drugs/' + b.dataset.t, 'PUT', { active: Number(b.dataset.a) }); render(); });
    el.querySelectorAll('button[data-d]').forEach(b => b.onclick = () => { st.sel = Number(b.dataset.d); render().then(() => el.querySelector('#detail').scrollIntoView({ behavior: 'smooth' })); });
    if (st.sel) await detail(rows.find(r => r.id === st.sel), suppliers, levels.get(st.sel));
  }

  function newForm(suppliers) {
    return `<form class="card" id="nf"><h3>Thêm thuốc / vật tư</h3><div class="form-grid">
      ${field('Loại', `<select name="kind" id="kind"><option value="drug">Thuốc</option><option value="supply">Vật tư y tế</option></select>`)}
      <span id="scope-wrap" style="display:none">${field('Phạm vi vật tư', `<select name="supply_scope"><option value="sale">Bán cho bệnh nhân</option><option value="internal">Dùng nội bộ (không hiện ở kê đơn/bán)</option></select>`)}</span>
      ${field('Tên thương mại', '<input name="name" required>')}${field('Hoạt chất (thuốc bắt buộc)', '<input name="active_ingredient">')}
      ${field('Hàm lượng', '<input name="strength">')}${field('Dạng bào chế', '<input name="dosage_form">')}${field('Đường dùng', '<input name="route">')}
      ${field('Đơn vị cơ bản', '<input name="unit" required placeholder="viên, ống, chai...">')}${field('Nhà sản xuất', '<input name="manufacturer">')}${field('Nước sản xuất', '<input name="country">')}
      ${field('Số đăng ký', '<input name="registration_no">')}${field('Mã vạch', '<input name="barcode">')}${field('Nhóm thuốc (ví dụ Kháng sinh)', '<input name="group_name">')}
      ${field('Nhóm kiểm soát', `<select name="control_class">${Object.entries(CC).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select>`)}
      ${field('Giá bán (₫)', '<input name="sale_price" type="number" min="0">')}${field('Điều kiện bảo quản', '<input name="storage">')}
      ${field('NCC mặc định', `<select name="default_supplier_id"><option value="">Chưa chọn</option>${suppliers.filter(s => s.active).map(s => `<option value="${s.id}">${esc(s.name)}</option>`).join('')}</select>`)}
      <label style="flex-direction:row;align-items:center;gap:6px"><input type="checkbox" name="requires_expiry" checked style="width:auto"> Bắt buộc hạn dùng (vật tư)</label>
    </div><div class="toolbar" style="margin:10px 0 0"><button class="pri">${ic('save')} Lưu</button></div></form>`;
  }

  function importCard() {
    const r = st.importRes;
    return `<div class="card"><h3>Nhập hàng loạt từ CSV (Excel: Lưu thành CSV UTF-8)</h3>
      <p class="muted">Cột bắt buộc: name, unit (thuốc cần thêm active_ingredient). Dòng hợp lệ vẫn được tạo; dòng lỗi được liệt kê bên dưới.</p>
      <div class="toolbar"><input type="file" id="file" accept=".csv,text/csv"><a href="/api/ph/drugs/import-template" download><button type="button">${ic('download')} Tải tệp mẫu</button></a></div>
      <textarea id="csv" rows="6" placeholder="name,active_ingredient,unit,sale_price&#10;Paracetamol 500mg,paracetamol,viên,1000"></textarea>
      <div class="toolbar" style="margin-top:8px"><button class="pri" id="do-imp">${ic('upload')} Nhập</button></div>
      ${r ? `<p><span class="tag ok">Đã tạo ${r.created}/${r.total}</span> ${r.errors.length ? `<span class="tag bad">${r.errors.length} dòng lỗi</span>` : ''}</p>
        ${r.errors.length ? `<table><tr><th class="num">Dòng</th><th>Tên</th><th>Lỗi</th></tr>${r.errors.map(e => `<tr><td class="num">${e.row}</td><td>${esc(e.name)}</td><td>${esc(e.error)}</td></tr>`).join('')}</table>` : ''}` : ''}</div>`;
  }
  function wireImport() {
    const f = el.querySelector('#file'); if (!f) return;
    f.onchange = async () => { if (f.files[0]) el.querySelector('#csv').value = await f.files[0].text(); };
    el.querySelector('#do-imp').onclick = async () => {
      const csv = el.querySelector('#csv').value; if (!csv.trim()) return App.toast('Chưa có dữ liệu CSV', true);
      st.importRes = await api('/api/ph/drugs/import', 'POST', { csv }); render();
    };
  }

  async function detail(d, suppliers, lv) {
    const box = el.querySelector('#detail'); if (!d) { box.innerHTML = ''; return; }
    const [hist, units] = await Promise.all([api(`/api/ph/drugs/${d.id}/price-history`), api(`/api/ph/drugs/${d.id}/units`)]);
    box.innerHTML = `<div class="card"><div class="toolbar"><h3 class="grow" style="margin:0">${esc(d.name)}</h3><button class="ghost" id="close">${ic('x')} Đóng</button></div>
      <div class="grid">
        <form id="pf"><h3>Đổi giá bán</h3><div class="form-grid">
          ${field('Giá mới (₫)', `<input name="price" type="number" min="0" required value="${d.sale_price}">`)}${field('Hiệu lực từ', `<input name="effective_from" type="date" min="${App.today()}" value="${App.today()}">`)}
          ${field('Lý do', '<input name="reason">')}</div>
          <p class="muted">Giá có ngày hiệu lực tương lai không ảnh hưởng hóa đơn cũ. Giá thấp hơn giá vốn bình quân cần quản lý xác nhận.</p>
          <button class="pri">${ic('save')} Lưu giá</button></form>
        <form id="uf"><h3>Đơn vị quy đổi</h3>
          <table><tr><th>Đơn vị</th><th class="num">= số ${esc(d.unit)}</th><th>Mã vạch</th></tr>${units.map(u => `<tr><td>${esc(u.unit)}${u.base ? ' <span class="tag">cơ bản</span>' : ''}</td><td class="num">${u.factor}</td><td>${esc(u.barcode)}</td></tr>`).join('')}</table>
          <div class="form-grid" style="margin-top:8px">${field('Đơn vị mới (hộp, vỉ...)', '<input name="unit" required>')}${field('Hệ số (số nguyên dương)', '<input name="factor" type="number" min="1" step="1" required>')}${field('Mã vạch', '<input name="barcode">')}</div>
          <p class="muted">Tồn kho luôn lưu theo đơn vị cơ bản. Sửa hệ số khi đã có tồn cần quyền quản lý và được ghi nhật ký.</p>
          <button class="pri">${ic('plus')} Lưu đơn vị</button></form>
        <form id="lf"><h3>Mức tồn &amp; nhà cung cấp</h3><div class="form-grid">
          ${field('Tồn tối thiểu', `<input name="min_qty" type="number" min="0" step="any" value="${lv?.min_qty ?? 0}">`)}${field('Mức đặt lại', `<input name="reorder_qty" type="number" min="0" step="any" value="${lv?.reorder_qty ?? 0}">`)}
          ${field('Nhóm thuốc (mốc cận date)', `<input name="group_name" value="${esc(d.group_name)}">`)}
          ${field('NCC mặc định', `<select name="default_supplier_id"><option value="">Chưa chọn</option>${suppliers.filter(s => s.active).map(s => `<option value="${s.id}" ${s.id === d.default_supplier_id ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}</select>`)}</div>
          <button class="pri">${ic('save')} Lưu</button></form>
      </div>
      <h3 style="margin-top:14px">Lịch sử giá</h3>
      ${hist.length ? `<table><tr><th>Thời điểm sửa</th><th>Người sửa</th><th>Hiệu lực từ</th><th class="num">Giá cũ</th><th class="num">Giá mới</th><th>Ghi chú</th></tr>
        ${hist.map(h => `<tr><td>${esc(App.date(h.changed_at))}</td><td>${esc(h.changed_by_name)}</td><td>${esc(h.effective_from)} ${h.applied ? '' : '<span class="tag warn">Chưa đến ngày</span>'}</td>
        <td class="num">${App.money(h.old_price)}</td><td class="num">${App.money(h.new_price)}</td><td>${esc(h.reason)} ${h.below_cost ? '<span class="tag bad">Dưới giá vốn</span>' : ''}</td></tr>`).join('')}</table>` : App.empty('Chưa có thay đổi giá', 'banknote')}</div>`;
    box.querySelector('#close').onclick = () => { st.sel = null; render(); };
    box.querySelector('#pf').onsubmit = async (e) => {
      e.preventDefault(); const f = App.form(e.target);
      let r = await call(`/api/ph/drugs/${d.id}/price`, 'POST', f);
      if (r.status === 409 && r.data.below_cost && isMgr && confirm(r.data.error + '\nXác nhận đặt giá thấp hơn giá vốn?')) r = await call(`/api/ph/drugs/${d.id}/price`, 'POST', { ...f, confirm_below_cost: true });
      if (!r.ok) return App.toast(r.data.error || 'Lỗi', true);
      App.toast(r.data.applied ? 'Đã đổi giá' : 'Đã lên lịch đổi giá ngày ' + r.data.effective_from); render();
    };
    box.querySelector('#uf').onsubmit = async (e) => { e.preventDefault(); const f = App.form(e.target); if (!f.barcode) delete f.barcode; await api(`/api/ph/drugs/${d.id}/units`, 'PUT', f); App.toast('Đã lưu đơn vị'); render(); };
    box.querySelector('#lf').onsubmit = async (e) => {
      e.preventDefault(); const f = App.form(e.target);
      await api('/api/ph/levels', 'PUT', { drug_id: d.id, min_qty: f.min_qty ?? 0, reorder_qty: f.reorder_qty ?? 0 });
      await api('/api/ph/drugs/' + d.id, 'PUT', { group_name: f.group_name || null, default_supplier_id: f.default_supplier_id || null });
      App.toast('Đã lưu'); render();
    };
  }
  await render();
});
