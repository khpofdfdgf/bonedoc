// Gói cước: giá, giới hạn, tính năng. Hóa đơn điện tử bắt buộc ở mọi gói (máy chủ cũng chặn).
P.view('plans', async (el, P) => {
  const e = P.esc, I = P.icon, F = P.meta.features;
  const plans = await P.api('/api/platform/plans');
  const n = (name, v, ph = '') => `<input name="${name}" type="number" min="0" step="1" value="${v == null ? '' : e(v)}" placeholder="${e(ph)}">`;
  const wrap = document.createElement('div'); el.innerHTML = ''; el.append(wrap);
  wrap.innerHTML = `<p class="muted">Giá theo ₫. Để trống giới hạn = không giới hạn. Thay đổi giá chỉ áp dụng cho hóa đơn lập sau.</p>` + plans.map(p => `<form class="card plan-card" data-code="${e(p.code)}"><h3>${I('package', 18)} ${e(p.name)} <span class="tag">${e(p.code)}</span>${p.active ? '' : ' <span class="tag bad">Ngừng bán</span>'}</h3>
    <div class="form-grid"><label>Tên gói<input name="name" value="${e(p.name)}"></label><label>Giá / tháng${n('price_month', p.price_month)}</label><label>Giá / năm (mặc định 10 tháng)${n('price_year', p.price_year)}</label>
      <label>Số khu vực tối đa${n('max_regions', p.max_regions, 'Không giới hạn')}</label><label>Số tài khoản nhân viên tối đa${n('max_users', p.max_users, 'Không giới hạn')}</label><label>Số tài khoản đối tác tối đa${n('max_partners', p.max_partners, 'Không giới hạn')}</label></div>
    <div class="chips" role="group" aria-label="Tính năng của gói ${e(p.name)}">${Object.entries(F).map(([k, l]) => `<label><input type="checkbox" name="f_${k}"${p.features.includes(k) || k === 'einvoice' ? ' checked' : ''}${k === 'einvoice' ? ' disabled title="Bắt buộc ở mọi gói"' : ''}> ${e(l)}${k === 'einvoice' ? ' (bắt buộc)' : ''}</label>`).join('')}
      <label><input type="checkbox" name="active"${p.active ? ' checked' : ''}> Đang bán</label></div>
    <div class="gap-top"><button class="pri">${I('save')} Lưu gói</button></div></form>`).join('');
  wrap.addEventListener('submit', async (ev) => {
    ev.preventDefault(); const f = ev.target, o = P.form(f), body = { features: ['einvoice'] };
    for (const k of ['name', 'price_month', 'price_year', 'max_regions', 'max_users', 'max_partners', 'active']) body[k] = o[k];
    for (const k of Object.keys(F)) if (k !== 'einvoice' && o['f_' + k]) body.features.push(k);
    await P.api('/api/platform/plans/' + encodeURIComponent(f.dataset.code), 'PUT', body); P.toast('Đã lưu gói');
  });
});
