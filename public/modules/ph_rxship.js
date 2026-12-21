// Đơn thuốc giao tận nơi: danh sách yêu cầu từ bác sĩ, dược sĩ soạn, đóng gói, niêm phong, tạo đơn giao.
App.view('ph_rxship', async (el, App) => {
  const { esc, api, money } = App, ic = (n) => App.icon(n, 16), canPack = App.hasRole('pharmacist');
  const DL = { packed: 'Đã đóng gói', assigned: 'Đã gán người giao', in_transit: 'Đang giao', delivered: 'Đã giao', failed: 'Giao thất bại', returned: 'Hoàn về kho', cancelled: 'Hủy', pending: 'Chờ' };
  async function render() {
    const r = await api('/api/ph/rx-delivery/pending');
    if (!r.available) { el.innerHTML = `<div class="card">${App.empty('Chưa có yêu cầu giao thuốc từ module khám bệnh', 'map-pin')}</div>`; return; }
    el.innerHTML = `<div class="toolbar"><span class="muted grow">Chỉ đóng gói đơn đã được bác sĩ ký. Hệ thống phát thuốc theo FEFO, không đóng gói đơn có thuốc kiểm soát đặc biệt (gây nghiện, hướng thần, tiền chất, phóng xạ, độc).</span><button id="rf">${ic('refresh')} Làm mới</button></div>
      ${r.items.length ? r.items.map(p => `<div class="card" data-p="${p.prescription_id}"><div class="toolbar"><h3 style="margin:0">${esc(p.code)} · ${esc(p.patient_name)}</h3>
        ${p.signed ? '<span class="tag ok">Đã ký</span>' : '<span class="tag bad">Chưa ký</span>'}${p.has_controlled ? '<span class="tag bad">Có thuốc kiểm soát đặc biệt</span>' : ''}${p.has_cold ? '<span class="tag warn">Thuốc lạnh</span>' : ''}${p.short ? '<span class="tag warn">Thiếu tồn</span>' : ''}${p.expired ? '<span class="tag bad">Quá hạn đơn</span>' : ''}</div>
        <table><tr><th>Thuốc</th><th class="num">Cần giao</th><th class="num">Tồn bán được</th></tr>${p.items.map(i => `<tr><td>${esc(i.drug_name)} ${i.controlled ? '<span class="tag bad">Chặn</span>' : ''}${i.cold ? ' <span class="tag warn">Lạnh</span>' : ''}</td><td class="num">${i.remaining} ${esc(i.unit || '')}</td><td class="num">${i.in_stock}</td></tr>`).join('')}</table>
        ${canPack ? `<div class="form-grid" style="margin-top:10px"><label>Người nhận<input name="recipient_name" value="${esc(p.request?.recipient_name || p.patient_name)}"></label><label>Điện thoại<input name="recipient_phone" value="${esc(p.request?.phone || '')}"></label>
          <label>Địa chỉ giao<input name="address" value="${esc(p.request?.address || '')}"></label><label>Tiền thu hộ (₫)<input name="cod_amount" type="number" min="0" step="1" value="0"></label></div>
          <div class="toolbar" style="margin:10px 0 0"><button class="pri" data-pk="${p.prescription_id}" ${p.has_controlled || !p.signed || p.short || p.expired ? 'disabled' : ''}>${ic('package')} Đóng gói &amp; niêm phong</button></div>` : ''}</div>`).join('') : `<div class="card">${App.empty('Không có đơn chờ đóng gói', 'truck')}</div>`}
      <div class="card"><h3>Đơn đã đóng gói</h3>${r.packs.length ? `<table><tr><th>Phiếu</th><th>Đơn thuốc</th><th>Bệnh nhân</th><th>Niêm phong</th><th class="num">Thu hộ</th><th>Giao hàng</th></tr>${r.packs.map(k => `<tr><td>${esc(k.code)}</td><td>${esc(k.rx_code)}</td><td>${esc(k.patient_name)}</td><td>${esc(k.seal_code)}${k.requires_cold ? ' <span class="tag warn">Lạnh</span>' : ''}</td><td class="num">${money(k.cod_amount)}</td><td><span class="tag">${esc(DL[k.delivery_status] || k.delivery_status)}</span></td></tr>`).join('')}</table>` : App.empty('Chưa có', 'package')}</div>`;
    el.querySelector('#rf').onclick = render;
    el.querySelectorAll('[data-pk]').forEach(b => b.onclick = async () => {
      const card = el.querySelector(`[data-p="${b.dataset.pk}"]`), v = (n) => card.querySelector(`[name=${n}]`).value;
      const x = await api(`/api/ph/rx-delivery/${b.dataset.pk}/pack`, 'POST', { recipient_name: v('recipient_name'), recipient_phone: v('recipient_phone'), address: v('address'), cod_amount: Number(v('cod_amount')) || 0 });
      App.toast('Đã đóng gói, mã niêm phong ' + x.seal_code); render();
    });
  }
  await render();
});
