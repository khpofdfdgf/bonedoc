App.view('ph_retail', async (el, App) => {
  const { esc, api } = App, ic = (n) => App.icon(n, 16);
  let tab = 'sale', cart = [];
  const TABS = { sale: 'Bán lẻ tại quầy', ret: 'Trả thuốc về kho', pend: 'Chờ hủy', rep: 'Doanh thu quầy' };
  const isMgr = App.hasRole('manager');
  const field = (label, inner) => `<label>${label}${inner}</label>`;
  async function render() {
    el.innerHTML = `<div class="tabs">${Object.entries(TABS).map(([k, v]) => `<button data-k="${k}" class="${k === tab ? 'on' : ''}">${v}</button>`).join('')}</div><div id="body"></div>`;
    el.querySelectorAll('.tabs button').forEach(b => b.onclick = () => { tab = b.dataset.k; render(); });
    await ({ sale, ret, pend, rep }[tab])(el.querySelector('#body'));
  }

  // ---------- Bán lẻ
  async function sale(b) {
    const [drugs, avail, queue, cfg] = await Promise.all([api('/api/ph/drugs?active=1&context=sale'), api('/api/ph/availability'), api('/api/ph/dispense/queue'), api('/api/ph/config')]);
    const av = new Map(avail.map(a => [a.drug_id, a.available])), byId = new Map(drugs.map(d => [d.id, d]));
    const sellable = drugs.filter(d => !['narcotic', 'psychotropic', 'precursor'].includes(d.control_class));
    const sub = () => cart.reduce((s, l) => s + Math.round(l.qty * byId.get(l.drug_id).sale_price), 0);
    b.innerHTML = `<div class="card"><h3>Chọn hàng</h3><div class="toolbar"><input id="s" class="grow" placeholder="Tìm theo tên, hoạt chất hoặc quét mã vạch">
        <select id="pick"><option value="">Chọn thuốc / vật tư</option>${sellable.map(d => `<option value="${d.id}">${esc(d.name)}${d.rx_required ? ' (kê đơn)' : ''} · còn ${av.get(d.id) ?? 0} ${esc(d.unit)} · ${App.money(d.sale_price)}</option>`).join('')}</select>
        <button id="add">${ic('plus')} Thêm</button></div>
      <p class="muted">Thuốc kê đơn cần chọn đơn thuốc đính kèm. Thuốc kiểm soát đặc biệt chỉ phát theo đơn ở mục Phát thuốc.</p></div>
      <form class="card" id="f"><h3>Hóa đơn bán lẻ</h3>
      ${cart.length ? `<table><tr><th>Thuốc</th><th class="num">Đơn giá</th><th class="num">Số lượng</th><th class="num">Thành tiền</th><th></th></tr>
      ${cart.map((l, i) => { const d = byId.get(l.drug_id); return `<tr><td>${esc(d.name)} ${d.rx_required ? '<span class="tag warn">Kê đơn</span>' : ''}</td><td class="num">${App.money(d.sale_price)}</td>
        <td class="num"><input data-qty="${i}" type="number" step="any" min="0" value="${l.qty}" size="5"> ${esc(d.unit)}</td><td class="num">${App.money(Math.round(l.qty * d.sale_price))}</td>
        <td><button type="button" class="ghost btn-icon" title="Bỏ dòng" aria-label="Bỏ dòng" data-rm="${i}">${ic('trash')}</button></td></tr>`; }).join('')}</table>` : App.empty('Chưa chọn hàng', 'package')}
      <div class="form-grid" style="margin-top:10px">
        ${field('Khách hàng', '<input name="customer_name">')}
        ${field('Đơn thuốc đính kèm', `<select name="prescription_id"><option value="">Không có đơn</option>${queue.map(p => `<option value="${p.id}">${esc(p.code)} - ${esc(p.patient_name)}</option>`).join('')}</select>`)}
        ${field('Giảm giá (%)', `<input name="discount_pct" type="number" min="0" max="100" step="any" placeholder="Quá ${cfg.retail_discount_pct}% cần quản lý duyệt">`)}
        ${field('Lý do giảm giá', '<input name="discount_reason">')}
        ${field('Thanh toán', '<select name="payment_method"><option value="cash">Tiền mặt</option><option value="transfer">Chuyển khoản</option><option value="card">Thẻ</option></select>')}
        ${isMgr ? '' : `${field('Quản lý duyệt (tài khoản)', '<input name="ap_user" autocomplete="off">')}${field('Mật khẩu quản lý', '<input name="ap_pass" type="password" autocomplete="off">')}`}</div>
      <div class="toolbar" style="margin:10px 0 0"><span class="grow"><b>Tạm tính: ${App.money(sub())}</b></span><button class="pri" ${cart.length ? '' : 'disabled'}>${ic('receipt')} Thu tiền và xuất kho</button></div></form>`;
    b.querySelector('#add').onclick = () => { const id = Number(b.querySelector('#pick').value); if (!id) return; const l = cart.find(x => x.drug_id === id); if (l) l.qty += 1; else cart.push({ drug_id: id, qty: 1 }); sale(b); };
    b.querySelector('#s').onkeydown = async (e) => {
      if (e.key !== 'Enter') return; const v = e.target.value.trim(); if (!v) return;
      const r = (await api('/api/ph/drugs?active=1&context=sale&search=' + encodeURIComponent(v)))[0];
      if (!r) return App.toast('Không tìm thấy', true); const l = cart.find(x => x.drug_id === r.id); if (l) l.qty += 1; else cart.push({ drug_id: r.id, qty: 1 }); sale(b);
    };
    b.querySelectorAll('[data-qty]').forEach(i => i.onchange = () => { cart[Number(i.dataset.qty)].qty = Number(i.value) || 0; sale(b); });
    b.querySelectorAll('[data-rm]').forEach(x => x.onclick = () => { cart.splice(Number(x.dataset.rm), 1); sale(b); });
    b.querySelector('#f').onsubmit = async (e) => {
      e.preventDefault(); const f = App.form(e.target);
      const body = { items: cart.filter(l => l.qty > 0), customer_name: f.customer_name || undefined, payment_method: f.payment_method };
      if (f.prescription_id) body.prescription_id = Number(f.prescription_id);
      if (f.discount_pct) { body.discount_pct = f.discount_pct; body.discount_reason = f.discount_reason; }
      if (f.ap_user) body.approver = { username: f.ap_user, password: f.ap_pass };
      const r = await api('/api/ph/sales', 'POST', body); cart = []; App.toast(`Đã bán ${r.code}: ${App.money(r.total)}`); render();
    };
  }

  // ---------- Trả thuốc
  async function ret(b) {
    const [sales, disp, rets] = await Promise.all([api('/api/ph/sales'), api('/api/ph/dispenses'), api('/api/ph/returns')]);
    const doc = (kind, d) => {
      const rows = d.items.filter(i => kind === 'sale' ? i.returnable > 0 : true);
      if (!rows.length) return '';
      return `<div class="card" data-doc="${kind}:${d.id}"><div class="toolbar"><h3 class="grow" style="margin:0">${esc(d.code)} <span class="muted">${esc(App.date(d.at))}</span></h3><span class="tag">${kind === 'sale' ? 'Bán lẻ' : 'Phát theo đơn'}</span></div>
        <table><tr><th>Thuốc</th><th>Lô</th><th class="num">Đã xuất</th><th class="num">Trả</th><th>Tình trạng</th></tr>
        ${rows.map(i => `<tr><td>${esc(i.drug_name)}</td><td>${esc(i.batch_no)}</td><td class="num">${i.qty}</td><td class="num"><input data-it="${i.id}" type="number" min="0" step="any" max="${i.qty}" size="5"></td>
        <td><select data-cd="${i.id}"><option value="intact">Còn nguyên bao bì</option><option value="opened">Đã mở</option><option value="damaged">Hư hỏng</option></select></td></tr>`).join('')}</table>
        <div class="toolbar" style="margin-top:8px"><input data-rs placeholder="Lý do trả" class="grow"><button class="pri" data-go>${ic('refresh')} Lập phiếu trả</button></div></div>`;
    };
    b.innerHTML = `<p class="muted">Phiếu trả phải tham chiếu phiếu xuất/hóa đơn gốc. Chỉ nhập lại đúng lô gốc khi còn nguyên bao bì, chưa hết hạn và lô không bị khóa; ngược lại chuyển sang "Chờ hủy".</p>
      ${sales.map(s => doc('sale', s)).join('')}${disp.map(d => doc('dispense', d)).join('') || ''}
      ${!sales.length && !disp.length ? `<div class="card">${App.empty('Chưa có chứng từ để trả', 'receipt')}</div>` : ''}
      <div class="card"><h3>Phiếu trả đã lập</h3>${rets.length ? `<table><tr><th>Số phiếu</th><th>Thời điểm</th><th>Lý do</th><th>Thuốc</th><th class="num">Hoàn tiền</th></tr>${rets.map(r => `<tr><td>${esc(r.code)}</td><td>${esc(App.date(r.at))}</td><td>${esc(r.reason)}</td>
      <td>${r.items.map(i => `${esc(i.drug_name)} × ${i.qty} <span class="tag ${i.disposition === 'restock' ? 'ok' : 'warn'}">${i.disposition === 'restock' ? 'Nhập lại kho' : 'Chờ hủy'}</span>`).join('<br>')}</td><td class="num">${App.money(r.refund)}</td></tr>`).join('')}</table>` : App.empty('Chưa có phiếu trả', 'receipt')}</div>`;
    b.querySelectorAll('[data-go]').forEach(btn => btn.onclick = async () => {
      const card = btn.closest('[data-doc]'), [kind, id] = card.dataset.doc.split(':');
      const items = [...card.querySelectorAll('[data-it]')].filter(i => Number(i.value) > 0).map(i => ({ item_id: Number(i.dataset.it), qty: Number(i.value), condition: card.querySelector(`[data-cd="${i.dataset.it}"]`).value }));
      if (!items.length) return App.toast('Nhập số lượng trả', true);
      const r = await api('/api/ph/returns', 'POST', { [kind === 'sale' ? 'sale_id' : 'dispense_id']: Number(id), reason: card.querySelector('[data-rs]').value, items });
      App.toast(`Đã lập ${r.code}, hoàn ${App.money(r.refund)}`); render();
    });
  }

  async function pend(b) {
    const rows = await api('/api/ph/returns/pending-destroy');
    b.innerHTML = `<div class="card"><h3>Thuốc trả về chờ hủy</h3><p class="muted">Không tính vào tồn khả dụng. Quản lý xác nhận sau khi hủy thực tế.</p>
      ${rows.length ? `<table><tr><th>Phiếu trả</th><th>Thuốc</th><th>Lô</th><th>Hạn</th><th class="num">Số lượng</th><th>Lý do</th><th></th></tr>${rows.map(x => `<tr><td>${esc(x.return_code)}</td><td>${esc(x.drug_name)}</td><td>${esc(x.batch_no)}</td><td>${esc(x.expiry_date)}</td><td class="num">${x.qty} ${esc(x.unit)}</td><td>${esc(x.reason)}</td>
      <td>${isMgr ? `<button data-x="${x.id}">${ic('check')} Xác nhận đã hủy</button>` : ''}</td></tr>`).join('')}</table>` : App.empty('Không có hàng chờ hủy', 'check')}</div>`;
    b.querySelectorAll('[data-x]').forEach(x => x.onclick = async () => { await api(`/api/ph/returns/items/${x.dataset.x}/destroy`, 'POST', {}); render(); });
  }

  async function rep(b) {
    const first = App.today().slice(0, 8) + '01';
    b.innerHTML = `<div class="toolbar">${field('Từ ngày', `<input id="from" type="date" value="${first}">`)}${field('Đến ngày', `<input id="to" type="date" value="${App.today()}">`)}
      <button class="pri" id="go">${ic('search')} Xem</button><a id="csv" href="#" download><button type="button">${ic('download')} Xuất Excel (CSV)</button></a></div><div id="out"></div>`;
    const run = async () => {
      const from = b.querySelector('#from').value, to = b.querySelector('#to').value;
      b.querySelector('#csv').href = `/api/ph/reports/retail?from=${from}&to=${to}&format=csv`;
      const r = await api(`/api/ph/reports/retail?from=${from}&to=${to}`);
      b.querySelector('#out').innerHTML = `<div class="stats"><div class="stat"><div class="label">Số hóa đơn</div><div class="value">${r.invoices}</div></div><div class="stat"><div class="label">Doanh thu thuần</div><div class="value">${App.money(r.net_revenue)}</div></div>
        <div class="stat"><div class="label">Giảm giá</div><div class="value">${App.money(r.discount)}</div></div><div class="stat"><div class="label">Hoàn trả</div><div class="value">${App.money(r.refunds)}</div></div></div>
        <div class="card"><h3>Theo ngày (tách khỏi doanh thu khám)</h3>${r.by_day.length ? `<table><tr><th>Ngày</th><th class="num">Hóa đơn</th><th class="num">Doanh thu</th></tr>${r.by_day.map(x => `<tr><td>${esc(x.day)}</td><td class="num">${x.n}</td><td class="num">${App.money(x.revenue)}</td></tr>`).join('')}</table>` : App.empty('Chưa có hóa đơn trong kỳ', 'chart')}</div>`;
    };
    b.querySelector('#go').onclick = run; await run();
  }
  await render();
});
