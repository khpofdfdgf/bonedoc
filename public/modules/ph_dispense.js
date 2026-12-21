App.view('ph_dispense', async (el, App) => {
  const { esc, api } = App, ic = (n) => App.icon(n, 16);
  const CTRL = ['narcotic', 'psychotropic', 'precursor'];
  const ST = { issued: ['warn', 'Chờ phát'], partially_dispensed: ['warn', 'Đã phát một phần'] };
  async function render() {
    const [q, done] = await Promise.all([api('/api/ph/dispense/queue'), api('/api/ph/dispenses')]);
    el.innerHTML = `<div class="toolbar"><span class="grow muted">Hệ thống tự chọn lô theo FEFO (hết hạn trước xuất trước), bỏ qua lô hết hạn hoặc bị khóa. Thiếu tồn sẽ phát một phần, phần còn lại chờ phát.</span>
        <button id="rf">${ic('refresh')} Làm mới</button></div>
      ${q.length ? q.map(p => {
        const ctrl = p.items.some(i => CTRL.includes(i.control_class)), short = p.items.some(i => i.remaining > 0 && i.in_stock < i.remaining);
        return `<div class="card" data-p="${p.id}"><div class="toolbar"><h3 style="margin:0">${esc(p.code)} · ${esc(p.patient_name)}</h3>
          <span class="tag ${ST[p.status]?.[0] || ''}">${esc(ST[p.status]?.[1] || p.status)}</span>${ctrl ? '<span class="tag bad">Có thuốc KSĐB</span>' : ''}${short ? '<span class="tag warn">Thiếu tồn</span>' : ''}
          <span class="muted grow">BS ${esc(p.doctor_name)} · ${esc(App.date(p.issued_at))}</span></div>
        <table><tr><th>Thuốc</th><th class="num">Kê</th><th class="num">Đã phát</th><th class="num">Còn lại</th><th class="num">Tồn bán được</th><th class="num">Phát lần này</th></tr>
        ${p.items.map(i => `<tr><td>${esc(i.drug_name)} ${CTRL.includes(i.control_class) ? '<span class="tag bad">KSĐB</span>' : ''}</td><td class="num">${i.quantity}</td><td class="num">${i.dispensed_qty}</td>
        <td class="num">${i.remaining}</td><td class="num">${i.in_stock < i.remaining ? `<span class="tag warn">${i.in_stock}</span>` : i.in_stock}</td>
        <td class="num">${i.remaining > 0 ? `<input data-q="${i.id}" type="number" step="any" min="0" max="${i.remaining}" value="${Math.min(i.remaining, i.in_stock)}" size="5">` : '<span class="tag ok">Đủ</span>'}</td></tr>`).join('')}</table>
        ${ctrl ? `<div class="form-grid" data-ctrl="${p.id}" style="margin-top:10px">
          <label>Người nhận<input name="name"></label><label>Giấy tờ tùy thân<input name="id_doc"></label><label>Địa chỉ<input name="address"></label>
          <label>Người xác nhận thứ hai (tài khoản)<input name="su" autocomplete="off"></label><label>Mật khẩu người xác nhận<input name="sp" type="password" autocomplete="off"></label></div>` : ''}
        <div class="toolbar" style="margin:10px 0 0"><button class="pri" data-d="${p.id}">${ic('pill')} Phát thuốc</button></div></div>`;
      }).join('') : `<div class="card">${App.empty('Không có đơn thuốc chờ phát', 'clipboard-list')}</div>`}
      <div class="card"><h3>Phiếu đã phát gần đây</h3>${done.length ? `<table><tr><th>Phiếu</th><th>Thời điểm</th><th>Thuốc / lô</th><th class="num">Thành tiền</th></tr>
        ${done.slice(0, 15).map(x => `<tr><td>${esc(x.code)}</td><td>${esc(App.date(x.at))}</td><td>${x.items.map(i => `${esc(i.drug_name)} · lô ${esc(i.batch_no)} × ${i.qty}`).join('<br>')}</td><td class="num">${App.money(x.amount)}</td></tr>`).join('')}</table>` : App.empty('Chưa có phiếu phát', 'receipt')}
        <p class="muted">Trả thuốc về kho: dùng mục "Bán lẻ &amp; trả thuốc".</p></div>`;
    el.querySelector('#rf').onclick = render;
    el.querySelectorAll('[data-d]').forEach(b => b.onclick = async () => {
      const id = Number(b.dataset.d), card = el.querySelector(`[data-p="${id}"]`), c = card.querySelector('[data-ctrl]'), body = { prescription_id: id };
      const sel = [...card.querySelectorAll('[data-q]')].filter(i => i.value !== '' && Number(i.value) > 0).map(i => ({ item_id: Number(i.dataset.q), qty: Number(i.value) }));
      if (sel.length) body.items = sel;
      if (c) {
        const v = (n) => c.querySelector(`[name=${n}]`).value;
        body.recipient = { name: v('name'), id_doc: v('id_doc'), address: v('address') }; body.second_user = { username: v('su'), password: v('sp') };
      }
      const r = await api('/api/ph/dispense', 'POST', body);
      App.toast(r.shortages.length ? 'Đã phát một phần: ' + r.shortages.map(s => `${s.drug} thiếu ${s.missing}`).join(', ') : 'Đã phát đủ ' + r.code, !!r.shortages.length);
      render();
    });
  }
  await render();
});
