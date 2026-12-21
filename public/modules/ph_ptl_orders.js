// Cổng đối tác: theo dõi đơn hàng và giao hàng.
App.view('ph_ptl_orders', async (el, App) => {
  const { esc, api, money } = App, ic = (n) => App.icon(n, 16);
  const ST = { pending: ['warn', 'Chờ duyệt'], approved: ['ok', 'Đã duyệt, đang chuẩn bị'], packed: ['ok', 'Đã xuất kho'], returned: ['bad', 'Hàng hoàn'], cancelled: ['bad', 'Đã hủy'], rejected: ['bad', 'Bị từ chối'] };
  const DL = { packed: 'Đã đóng gói', assigned: 'Đã gán người giao', in_transit: 'Đang giao', delivered: 'Đã giao', failed: 'Giao thất bại', returned: 'Hoàn về kho', cancelled: 'Hủy giao', pending: 'Chờ' };
  async function render() {
    const list = await api('/api/ph/portal/orders');
    el.innerHTML = `<div class="card"><h3>Đơn hàng của tôi</h3>${list.length ? `<div>${list.map(o => `<div class="card" style="box-shadow:none" data-o="${o.id}"><div class="toolbar" style="margin:0"><b>${esc(o.code)}</b><span class="tag ${ST[o.status][0]}">${ST[o.status][1]}</span><span class="grow"></span><b>${money(o.total)}</b></div>
      <div class="muted">${esc(App.date(o.created_at))} · ${o.payment_method === 'cod' ? 'Thu hộ khi nhận' : 'Ghi nợ, hạn ' + esc(o.due_date || 'sẽ tính khi xuất kho')}</div>
      ${o.delivery ? `<div>${ic('truck')} Giao hàng: <span class="tag ${o.delivery.status === 'delivered' ? 'ok' : 'warn'}">${esc(DL[o.delivery.status] || o.delivery.status)}</span> ${o.delivery.delivered_at ? esc(App.date(o.delivery.delivered_at)) : ''}</div>` : ''}
      ${o.reject_reason ? `<div class="muted">Lý do từ chối: ${esc(o.reject_reason)}</div>` : ''}
      <div class="toolbar" style="margin:6px 0 0"><button class="ghost" data-d="${o.id}">${ic('eye')} Chi tiết</button>${['packed', 'returned'].includes(o.status) ? `<button class="ghost" data-n="${o.id}">${ic('list-ordered')} Phiếu xuất theo lô</button>` : ''}${o.status === 'pending' ? `<button class="ghost danger" data-c="${o.id}">Hủy đơn</button>` : ''}</div></div>`).join('')}</div>` : App.empty('Chưa có đơn hàng', 'shopping-cart')}</div><div id="det"></div>`;
    el.querySelectorAll('[data-d]').forEach(b => b.onclick = async () => {
      const o = await api('/api/ph/portal/orders/' + b.dataset.d);
      el.querySelector('#det').innerHTML = `<div class="card"><h3>${esc(o.code)}</h3><table><tr><th>Thuốc</th><th class="num">SL</th><th class="num">Đơn giá</th><th class="num">Thành tiền</th></tr>${o.items.map(i => `<tr><td>${esc(i.drug_name)}</td><td class="num">${i.qty} ${esc(i.unit)}</td><td class="num">${money(i.unit_price)}</td><td class="num">${money(i.line_total)}</td></tr>`).join('')}</table></div>`;
    });
    el.querySelectorAll('[data-n]').forEach(b => b.onclick = async () => {
      const n = await api(`/api/ph/portal/orders/${b.dataset.n}/delivery-note`);
      el.querySelector('#det').innerHTML = `<div class="card"><h3>Phiếu xuất ${esc(n.order_code)}</h3><p class="muted">Giao đến: ${esc(n.deliver_to)} · Niêm phong ${esc(n.seal_code)}</p><table><tr><th>Thuốc</th><th>Số lô</th><th>Hạn dùng</th><th class="num">SL</th><th class="num">Thành tiền</th></tr>
        ${n.lines.map(l => `<tr><td>${esc(l.drug_name)}</td><td>${esc(l.batch_no)}</td><td>${esc(l.expiry_date)}</td><td class="num">${l.qty} ${esc(l.unit)}</td><td class="num">${money(l.amount)}</td></tr>`).join('')}</table></div>`;
    });
    el.querySelectorAll('[data-c]').forEach(b => b.onclick = async () => { if (!confirm('Hủy đơn này?')) return; await api(`/api/ph/portal/orders/${b.dataset.c}/cancel`, 'POST', { reason: 'Đối tác hủy' }); render(); });
  }
  await render();
});
