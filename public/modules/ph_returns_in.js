// Nhận hàng hoàn về kho: đơn giao ở trạng thái "returned", nhập lại đúng lô khi còn nguyên bao bì.
App.view('ph_returns_in', async (el, App) => {
  const { esc, api } = App, ic = (n) => App.icon(n, 16), canRcv = App.hasRole('pharmacist'), canDestroy = App.hasRole('manager');
  const SRC = { prescription: 'Đơn thuốc bệnh nhân', partner_order: 'Đơn đối tác' };
  async function render() {
    const [pend, done] = await Promise.all([api('/api/ph/delivery-returns/pending'), api('/api/ph/delivery-returns')]);
    el.innerHTML = `<div class="toolbar"><span class="muted grow">Hàng chỉ nhập lại đúng lô gốc khi còn nguyên bao bì, lô không khóa/hết hạn; hàng lạnh cần xác nhận chuỗi lạnh. Còn lại chờ hủy.</span><button id="rf">${ic('refresh')} Làm mới</button></div>
      ${pend.length ? pend.map(d => `<div class="card" data-d="${d.id}"><div class="toolbar"><h3 style="margin:0">${esc(d.code)}</h3><span class="tag">${esc(SRC[d.source_type] || d.source_type)}</span>${d.requires_cold ? '<span class="tag warn">Hàng lạnh</span>' : ''}</div>
        <table><tr><th>Thuốc</th><th>Số lô</th><th>Hạn dùng</th><th class="num">SL hoàn</th><th>Tình trạng</th></tr>${d.lines.map(l => `<tr><td>${esc(l.drug_name)}</td><td>${esc(l.batch_no)}</td><td>${esc(l.expiry_date)}</td><td class="num">${l.qty}</td>
        <td>${canRcv ? `<select data-b="${l.batch_id}"><option value="intact">Còn nguyên</option><option value="opened">Đã mở</option><option value="damaged">Hư hỏng</option></select>` : ''}</td></tr>`).join('')}</table>
        ${canRcv ? `<div class="toolbar" style="margin:10px 0 0">${d.requires_cold ? '<label><input type="checkbox" data-cold> Chuỗi lạnh được bảo đảm</label>' : ''}<button class="pri" data-r="${d.id}">${ic('check')} Nhận về kho</button></div>` : ''}</div>`).join('') : `<div class="card">${App.empty('Không có hàng hoàn chờ nhận', 'refresh')}</div>`}
      <div class="card"><h3>Đã nhận gần đây</h3>${done.length ? `<table><tr><th>Đơn giao</th><th>Thời điểm</th><th>Người nhận</th><th>Dòng</th></tr>${done.slice(0, 20).map(x => `<tr><td>${esc(x.delivery_code)}</td><td>${esc(App.date(x.at))}</td><td>${esc(x.received_by_name)}</td>
        <td>${x.items.map(i => `${esc(i.drug_name)} · lô ${esc(i.batch_no)} × ${i.qty} ${i.disposition === 'restock' ? '<span class="tag ok">Nhập lại</span>' : i.destroyed ? '<span class="tag">Đã hủy</span>' : `<span class="tag warn">Chờ hủy</span>${canDestroy ? ` <button class="ghost" data-x="${i.id}">Xác nhận hủy</button>` : ''}`}`).join('<br>')}</td></tr>`).join('')}</table>` : App.empty('Chưa có', 'inbox')}</div>`;
    el.querySelector('#rf').onclick = render;
    el.querySelectorAll('[data-r]').forEach(b => b.onclick = async () => {
      const card = el.querySelector(`[data-d="${b.dataset.r}"]`);
      const items = [...card.querySelectorAll('[data-b]')].map(s => ({ batch_id: Number(s.dataset.b), condition: s.value }));
      const r = await api(`/api/ph/delivery-returns/${b.dataset.r}/receive`, 'POST', { items, cold_ok: !!card.querySelector('[data-cold]')?.checked });
      App.toast(`Đã nhận: ${r.restocked} dòng nhập lại, ${r.pending_destroy} dòng chờ hủy`); render();
    });
    el.querySelectorAll('[data-x]').forEach(b => b.onclick = async () => { await api(`/api/ph/delivery-returns/items/${b.dataset.x}/destroy`, 'POST', { note: 'Hủy hàng hoàn' }); render(); });
  }
  await render();
});
