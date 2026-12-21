App.view('ph_partners', async (el, App) => {
  const { esc, api } = App, ic = (n) => App.icon(n, 16), canEdit = App.hasRole('manager') || App.hasRole('accountant');
  const TYPES = { insurance: 'Bảo hiểm', lab: 'Xét nghiệm', hospital: 'Bệnh viện chuyển tuyến', other: 'Khác', buyer: 'Đối tác mua thuốc', logistics: 'Vận chuyển' };
  const ST = { active: ['ok', 'Hiệu lực'], expired: ['bad', 'Hết hạn'], terminated: ['bad', 'Đã chấm dứt'], upcoming: ['warn', 'Chưa hiệu lực'] };
  const st = { q: '', type: '', sel: null, showP: false, showC: false };
  const field = (label, inner) => `<label>${label}${inner}</label>`;
  async function render() {
    const [partners, contracts, expiring] = await Promise.all([api('/api/ph/partners'), api('/api/ph/contracts'), api('/api/ph/contracts/expiring')]);
    const shown = partners.filter(p => (!st.q || (p.name + ' ' + p.code).toLowerCase().includes(st.q.toLowerCase())) && (!st.type || p.types.includes(st.type)));
    el.innerHTML = `
      <div class="stats"><div class="stat"><div class="label">Đối tác</div><div class="value">${partners.filter(p => p.active).length}</div></div>
        <div class="stat"><div class="label">Hợp đồng hiệu lực</div><div class="value">${contracts.filter(c => c.status === 'active').length}</div></div>
        <div class="stat"><div class="label">Sắp hết hạn</div><div class="value">${expiring.length}</div></div></div>
      ${expiring.length ? `<div class="card"><h3>${App.icon('alert-triangle', 16)} Hợp đồng sắp hết hạn</h3>${expiring.map(c => `<p>${esc(c.contract_no)} · ${esc(c.partner_name)} · còn <span class="tag ${c.days_left <= 7 ? 'bad' : 'warn'}">${c.days_left} ngày</span></p>`).join('')}</div>` : ''}
      <div class="toolbar"><input id="q" class="grow" placeholder="Tìm đối tác theo tên hoặc mã" value="${esc(st.q)}">
        <select id="tp"><option value="">Mọi loại</option>${Object.entries(TYPES).map(([k, v]) => `<option value="${k}" ${k === st.type ? 'selected' : ''}>${v}</option>`).join('')}</select>
        <button id="go">${ic('search')} Lọc</button>${canEdit ? `<button class="pri" id="np">${ic('plus')} Thêm đối tác</button><button id="nc">${ic('plus')} Thêm hợp đồng</button>` : ''}</div>
      ${st.showP ? `<form class="card" id="pf"><h3>Thêm đối tác</h3><div class="form-grid">${field('Tên', '<input name="name" required>')}
        ${field('Loại (giữ Ctrl để chọn nhiều)', `<select name="types" multiple size="4">${Object.entries(TYPES).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select>`)}
        ${field('Mã số thuế', '<input name="tax_code">')}${field('Người liên hệ', '<input name="contact">')}${field('Điện thoại', '<input name="phone">')}${field('Tài khoản ngân hàng', '<input name="bank_account">')}</div>
        <div class="toolbar" style="margin:10px 0 0"><button class="pri">${ic('save')} Lưu</button></div></form>` : ''}
      ${st.showC ? `<form class="card" id="cf"><h3>Thêm hợp đồng</h3><div class="form-grid">${field('Đối tác', `<select name="partner_id">${partners.filter(p => p.active).map(p => `<option value="${p.id}">${esc(p.name)}</option>`).join('')}</select>`)}
        ${field('Số hợp đồng', '<input name="contract_no" required>')}${field('Từ ngày', '<input name="start_date" type="date" required>')}${field('Đến ngày', '<input name="end_date" type="date" required>')}
        ${field('Phạm vi', '<input name="scope">')}${field('Hoa hồng (%)', '<input name="commission_pct" type="number" step="any" min="0" max="100" value="0">')}</div>
        <div class="toolbar" style="margin:10px 0 0"><button class="pri">${ic('save')} Lưu</button></div></form>` : ''}
      <div class="card"><h3>Đối tác</h3>${shown.length ? `<table><tr><th>Mã</th><th>Tên</th><th>Loại</th><th>Liên hệ</th><th>Trạng thái</th><th></th></tr>
      ${shown.map(p => `<tr><td>${esc(p.code)}</td><td>${esc(p.name)}</td><td>${p.types.map(t => `<span class="tag">${esc(TYPES[t] || t)}</span>`).join(' ')}</td><td>${esc(p.contact)} ${esc(p.phone)}</td>
      <td><span class="tag ${p.active ? 'ok' : 'bad'}">${p.active ? 'Hợp tác' : 'Ngừng'}</span></td>
      <td><button class="ghost btn-icon" title="Xem tổng hợp" aria-label="Xem tổng hợp" data-v="${p.id}">${ic('eye')}</button>${canEdit ? `<button class="ghost" data-t="${p.id}" data-a="${p.active ? 0 : 1}">${p.active ? 'Ngừng hợp tác' : 'Hợp tác lại'}</button>` : ''}</td></tr>`).join('')}</table>` : App.empty('Chưa có đối tác phù hợp', 'handshake')}</div>
      <div id="pd"></div>
      <div class="card"><h3>Hợp đồng</h3>${contracts.length ? `<table><tr><th>Số HĐ</th><th>Đối tác</th><th>Hiệu lực</th><th>Phạm vi</th><th class="num">Hoa hồng %</th><th class="num">Phiên bản</th><th>Trạng thái</th><th></th></tr>
      ${contracts.map(c => `<tr><td>${esc(c.contract_no)}</td><td>${esc(c.partner_name)}</td><td>${esc(c.start_date)} → ${esc(c.end_date)}</td><td>${esc(c.scope)}</td><td class="num">${c.commission_pct}</td><td class="num">${c.version}</td>
      <td><span class="tag ${ST[c.status][0]}">${ST[c.status][1]}</span></td><td>${canEdit && c.status !== 'terminated' ? `<button class="ghost" data-end="${c.id}">Chấm dứt</button>` : ''}
      <button class="ghost btn-icon" title="Lịch sử phiên bản" aria-label="Lịch sử phiên bản" data-ver="${c.id}">${ic('list-ordered')}</button></td></tr>`).join('')}</table>` : App.empty('Chưa có hợp đồng', 'file-medical')}</div><div id="vd"></div>`;
    el.querySelector('#go').onclick = () => { st.q = el.querySelector('#q').value; st.type = el.querySelector('#tp').value; render(); };
    el.querySelector('#q').onkeydown = (e) => { if (e.key === 'Enter') el.querySelector('#go').click(); };
    el.querySelector('#np')?.addEventListener('click', () => { st.showP = !st.showP; st.showC = false; render(); });
    el.querySelector('#nc')?.addEventListener('click', () => { st.showC = !st.showC; st.showP = false; render(); });
    el.querySelector('#pf')?.addEventListener('submit', async (e) => { e.preventDefault(); await api('/api/ph/partners', 'POST', App.form(e.target)); st.showP = false; render(); });
    el.querySelector('#cf')?.addEventListener('submit', async (e) => { e.preventDefault(); const f = App.form(e.target); f.partner_id = Number(f.partner_id); await api('/api/ph/contracts', 'POST', f); st.showC = false; render(); });
    el.querySelectorAll('[data-t]').forEach(x => x.onclick = async () => { await api('/api/ph/partners/' + x.dataset.t, 'PUT', { active: Number(x.dataset.a) }); render(); });
    el.querySelectorAll('[data-end]').forEach(x => x.onclick = async () => { const reason = prompt('Lý do chấm dứt hợp đồng:'); if (reason) { await api(`/api/ph/contracts/${x.dataset.end}/terminate`, 'POST', { reason }); render(); } });
    el.querySelectorAll('[data-v]').forEach(x => x.onclick = async () => {
      const p = await api('/api/ph/partners/' + x.dataset.v);
      el.querySelector('#pd').innerHTML = `<div class="card"><h3>${esc(p.name)}</h3><p class="muted">MST ${esc(p.tax_code) || '—'} · TK ${esc(p.bank_account) || '—'} · ${p.contracts.length} hợp đồng</p>
        ${p.contracts.length ? `<table><tr><th>Số HĐ</th><th>Hiệu lực</th><th>Phạm vi</th><th class="num">HH %</th><th>Trạng thái</th></tr>${p.contracts.map(c => `<tr><td>${esc(c.contract_no)}</td><td>${esc(c.start_date)} → ${esc(c.end_date)}</td><td>${esc(c.scope)}</td><td class="num">${c.commission_pct}</td><td><span class="tag ${ST[c.status][0]}">${ST[c.status][1]}</span></td></tr>`).join('')}</table>` : App.empty('Đối tác chưa có hợp đồng', 'file-medical')}</div>`;
    });
    el.querySelectorAll('[data-ver]').forEach(x => x.onclick = async () => {
      const v = await api(`/api/ph/contracts/${x.dataset.ver}/versions`);
      el.querySelector('#vd').innerHTML = `<div class="card"><h3>Lịch sử phiên bản hợp đồng</h3>${v.length ? `<table><tr><th class="num">Phiên bản</th><th>Thời điểm</th><th>Hiệu lực cũ</th><th class="num">HH % cũ</th></tr>${v.map(r => `<tr><td class="num">${r.version}</td><td>${esc(App.date(r.changed_at))}</td><td>${esc(r.snapshot.start_date)} → ${esc(r.snapshot.end_date)}</td><td class="num">${r.snapshot.commission_pct}</td></tr>`).join('')}</table>` : App.empty('Hợp đồng chưa có thay đổi', 'info')}</div>`;
    });
  }
  await render();
});
