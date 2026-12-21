// Cổng đối tác mua thuốc: danh mục, giá theo nhóm, tồn khả dụng, giỏ hàng, đặt hàng.
App.view('ph_ptl_shop', async (el, App) => {
  const { esc, api, money } = App, ic = (n) => App.icon(n, 16);
  const st = { q: '' };
  async function render() {
    const [ov, cat, cart] = await Promise.all([api('/api/ph/portal/overview'), api('/api/ph/portal/catalog' + (st.q ? '?search=' + encodeURIComponent(st.q) : '')), api('/api/ph/portal/cart').catch(() => ({ items: [], total: 0 }))]);
    if (!ov.enabled) { el.innerHTML = `<div class="card"><span class="tag warn">${esc(ov.reason)}</span><p class="muted">Cổng bán buôn của nhà cung cấp chưa mở. Vui lòng liên hệ phòng khám.</p></div>`; return; }
    const inCart = new Map(cart.items.map(i => [i.drug_id, i]));
    el.innerHTML = `${ov.blocked ? `<div class="card"><span class="tag bad">${esc(ov.blocked)}</span> Chưa thể đặt đơn mới.</div>` : ''}
      <div class="stats"><div class="stat"><div class="label">Hạn mức còn lại</div><div class="value">${money(ov.debt.available_credit)}</div></div><div class="stat"><div class="label">Công nợ</div><div class="value">${money(ov.debt.outstanding)}</div></div></div>
      <div class="toolbar"><input id="q" class="grow" type="search" placeholder="Tìm thuốc, hoạt chất, mã" value="${esc(st.q)}"><button id="go">${ic('search')} Tìm</button></div>
      <div class="card"><h3>Giỏ hàng</h3>${cart.items.length ? `<table><tr><th>Thuốc</th><th class="num">SL</th><th class="num">Đơn giá</th><th class="num">Thành tiền</th><th></th></tr>
        ${cart.items.map(i => `<tr><td>${esc(i.name)}</td><td class="num">${i.qty} ${esc(i.unit)}</td><td class="num">${money(i.unit_price)}${i.discount_pct ? ` <span class="tag ok">-${i.discount_pct}%</span>` : ''}</td><td class="num">${money(i.line_total)}</td>
        <td><button class="ghost btn-icon" title="Bỏ khỏi giỏ" aria-label="Bỏ khỏi giỏ" data-rm="${i.drug_id}">${ic('x')}</button></td></tr>`).join('')}
        <tr><td colspan="3"><b>Tổng</b></td><td class="num"><b>${money(cart.total)}</b></td><td></td></tr></table>
        <div class="form-grid"><label>Thanh toán<select id="pm"><option value="credit">Ghi công nợ (${ov.partner.payment_days} ngày)</option><option value="cod">Thu hộ khi nhận hàng</option></select></label><label>Ghi chú<input id="nt"></label></div>
        <div class="toolbar" style="margin:10px 0 0"><button class="pri" id="ord" ${ov.blocked ? 'disabled' : ''}>${ic('check')} Đặt hàng</button></div>` : App.empty('Giỏ hàng trống', 'shopping-cart')}</div>
      <div class="card"><h3>Danh mục thuốc</h3>${cat.items.length ? cat.items.map(d => `<div style="padding:10px 0;border-top:1px solid var(--border-soft)"><div class="toolbar" style="margin:0"><b class="grow">${esc(d.name)}</b><b>${money(d.price)}/${esc(d.unit)}</b></div>
        <div class="muted">${esc(d.strength || '')} ${esc(d.dosage_form || '')}${d.cold ? ' <span class="tag warn">Bảo quản lạnh</span>' : ''} · Tồn: ${d.available > 0 ? d.available : '<span class="tag bad">Hết</span>'}</div>
        ${d.tiers.length ? `<div class="muted">Chiết khấu: ${d.tiers.map(t => `từ ${t.min_qty} → ${money(t.price)}`).join(' · ')}</div>` : ''}
        <div class="toolbar" style="margin:6px 0 0"><input type="number" min="1" step="any" max="${d.available}" value="${inCart.get(d.drug_id)?.qty ?? ''}" data-q="${d.drug_id}" style="max-width:120px" aria-label="Số lượng ${esc(d.name)}" ${d.available > 0 ? '' : 'disabled'}><button data-add="${d.drug_id}" ${d.available > 0 ? '' : 'disabled'}>${ic('plus')} Thêm vào giỏ</button></div></div>`).join('') : App.empty('Không có thuốc phù hợp', 'pill')}</div>`;
    el.querySelector('#go').onclick = () => { st.q = el.querySelector('#q').value; render(); };
    el.querySelector('#q').onkeydown = (e) => { if (e.key === 'Enter') el.querySelector('#go').click(); };
    el.querySelectorAll('[data-add]').forEach(b => b.onclick = async () => {
      const v = Number(el.querySelector(`[data-q="${b.dataset.add}"]`).value);
      if (!(v > 0)) return App.toast('Nhập số lượng', true);
      await api('/api/ph/portal/cart', 'PUT', { drug_id: Number(b.dataset.add), qty: v }); render();
    });
    el.querySelectorAll('[data-rm]').forEach(b => b.onclick = async () => { await api('/api/ph/portal/cart', 'PUT', { drug_id: Number(b.dataset.rm), qty: 0 }); render(); });
    el.querySelector('#ord')?.addEventListener('click', async () => {
      const r = await api('/api/ph/portal/orders', 'POST', { payment_method: el.querySelector('#pm').value, note: el.querySelector('#nt').value });
      App.toast('Đã gửi đơn ' + r.code + ', chờ phòng khám duyệt'); render();
    });
  }
  await render();
});
