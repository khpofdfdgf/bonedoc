// Bán buôn cho đối tác mua thuốc: đơn hàng, công nợ, bảng giá, đối tác mua, kho bán buôn.
App.view('ph_b2b', async (el, App) => {
  const { esc, api, money } = App, ic = (n) => App.icon(n, 16);
  const can = { approve: App.hasRole('manager'), pack: App.hasRole('pharmacist'), pay: App.hasRole('accountant') || App.hasRole('manager'), cfg: App.hasRole('manager') };
  const ST = { pending: ['warn', 'Chờ duyệt'], approved: ['ok', 'Đã duyệt'], packed: ['ok', 'Đã xuất kho'], returned: ['bad', 'Hàng hoàn'], cancelled: ['bad', 'Đã hủy'], rejected: ['bad', 'Từ chối'] };
  const INV = { none: 'Chưa có', pending: 'Chờ xuất hóa đơn', issued: 'Đã xuất', adjust_needed: 'Cần điều chỉnh' };
  const FAC = { wholesaler: 'Cơ sở bán buôn', retail_pharmacy: 'Nhà thuốc', retail_counter: 'Quầy thuốc', medical_facility: 'Cơ sở khám chữa bệnh' };
  const st = { tab: 'orders', status: '' };
  const field = (l, i) => `<label>${l}${i}</label>`;
  const fin = App.hasRole('manager') || App.hasRole('accountant');
  const tabs = [['orders', 'Đơn hàng'], ...(fin ? [['debt', 'Công nợ'], ['buyers', 'Đối tác mua']] : []), ['prices', 'Bảng giá'], ['wh', 'Kho bán buôn']];
  async function render() {
    el.innerHTML = `<div class="tabs" role="tablist">${tabs.map(([k, v]) => `<button role="tab" data-t="${k}" class="${k === st.tab ? 'on' : ''}" aria-selected="${k === st.tab}">${v}</button>`).join('')}</div><div id="body"></div>`;
    el.querySelectorAll('[data-t]').forEach(b => b.onclick = () => { st.tab = b.dataset.t; render(); });
    await ({ orders, debt, buyers, prices, wh })[st.tab](el.querySelector('#body'));
  }
  async function gate(body) {
    const c = await api('/api/ph/b2b/config');
    if (!c.ok) body.insertAdjacentHTML('afterbegin', `<div class="card"><span class="tag warn">${esc(c.reason)}</span></div>`);
    return c;
  }
  async function orders(body) {
    await gate(body);
    const list = await api('/api/ph/b2b/orders' + (st.status ? '?status=' + st.status : ''));
    body.insertAdjacentHTML('beforeend', `<div class="toolbar"><select id="fs"><option value="">Mọi trạng thái</option>${Object.entries(ST).map(([k, v]) => `<option value="${k}" ${k === st.status ? 'selected' : ''}>${v[1]}</option>`).join('')}</select><button id="rf">${ic('refresh')} Làm mới</button></div>
      <div class="card"><h3>Đơn đối tác</h3>${list.length ? `<table><tr><th>Mã</th><th>Đối tác</th><th>Ngày đặt</th><th class="num">Tổng</th><th>Thanh toán</th><th>Trạng thái</th><th>Hóa đơn</th><th></th></tr>
      ${list.map(o => `<tr><td>${esc(o.code)}</td><td>${esc(o.partner_name)}</td><td>${esc(App.date(o.created_at))}</td><td class="num">${money(o.total)}</td><td>${o.payment_method === 'cod' ? 'Thu hộ' : 'Ghi nợ'}</td>
      <td><span class="tag ${ST[o.status][0]}">${ST[o.status][1]}</span></td><td>${esc(INV[o.invoice_status])}${o.invoice_no ? ' ' + esc(o.invoice_no) : ''}</td><td class="actions">
      <button class="ghost btn-icon" title="Chi tiết" aria-label="Chi tiết" data-v="${o.id}">${ic('eye')}</button>
      ${o.status === 'pending' && can.approve ? `<button data-a="approve" data-id="${o.id}">${ic('check')} Duyệt</button><button class="ghost" data-a="reject" data-id="${o.id}">Từ chối</button>` : ''}
      ${o.status === 'approved' && can.pack ? `<button class="pri" data-a="pack" data-id="${o.id}">${ic('package')} Đóng gói</button>` : ''}
      ${o.status === 'packed' && o.invoice_status !== 'issued' ? `<button class="ghost" data-a="invoice" data-id="${o.id}">${ic('invoice')} Xuất hóa đơn</button>` : ''}</td></tr>`).join('')}</table>` : App.empty('Chưa có đơn đối tác', 'shopping-cart')}</div><div id="det"></div>`);
    body.querySelector('#fs').onchange = (e) => { st.status = e.target.value; render(); };
    body.querySelector('#rf').onclick = render;
    body.querySelectorAll('[data-a]').forEach(b => b.onclick = async () => {
      const a = b.dataset.a, id = b.dataset.id, o = { reason: undefined };
      if (a === 'reject') { o.reason = prompt('Lý do từ chối:'); if (!o.reason) return; }
      const r = await api(`/api/ph/b2b/orders/${id}/${a}`, 'POST', a === 'reject' ? o : {});
      App.toast(a === 'pack' ? `Đã xuất kho theo lô, niêm phong ${r.seal_code}` : 'Đã cập nhật'); render();
    });
    body.querySelectorAll('[data-v]').forEach(b => b.onclick = async () => {
      const o = await api('/api/ph/b2b/orders/' + b.dataset.v);
      body.querySelector('#det').innerHTML = `<div class="card"><h3>${esc(o.code)} · ${esc(o.partner_name)}</h3>
        <table><tr><th>Thuốc</th><th class="num">SL</th><th class="num">Đơn giá</th><th class="num">CK %</th><th class="num">Thành tiền</th></tr>${o.items.map(i => `<tr><td>${esc(i.drug_name)}</td><td class="num">${i.qty} ${esc(i.unit)}</td><td class="num">${money(i.unit_price)}</td><td class="num">${i.discount_pct}</td><td class="num">${money(i.line_total)}</td></tr>`).join('')}</table>
        ${o.alloc.length ? `<h3>Phiếu xuất theo lô</h3><table><tr><th>Thuốc</th><th>Số lô</th><th>Hạn dùng</th><th class="num">SL</th></tr>${o.alloc.map(a => `<tr><td>${esc(a.drug_name)}</td><td>${esc(a.batch_no)}</td><td>${esc(a.expiry_date)}</td><td class="num">${a.qty}</td></tr>`).join('')}</table>` : ''}
        <p class="muted">Giao đến: ${esc(o.address)} · Hạn thanh toán: ${esc(o.due_date || '—')} ${o.buyer_license_no ? '· GCN bên mua ' + esc(o.buyer_license_no) + ' (hạn ' + esc(o.buyer_license_expiry) + ')' : ''} ${o.delivery ? '· Giao hàng: ' + esc(o.delivery.status) : ''}</p></div>`;
    });
  }
  async function debt(body) {
    const ag = await api('/api/ph/b2b/aging').catch(() => null);
    if (!ag) { body.innerHTML = `<div class="card">${App.empty('Bạn không có quyền xem công nợ', 'lock')}</div>`; return; }
    body.innerHTML = `<div class="stats"><div class="stat"><div class="label">Công nợ phải thu</div><div class="value">${money(ag.total.outstanding)}</div></div><div class="stat"><div class="label">Quá hạn</div><div class="value">${money(ag.total.overdue)}</div></div></div>
      <div class="card"><h3>Tuổi nợ theo đối tác</h3>${ag.partners.length ? `<table><tr><th>Đối tác</th><th class="num">Hạn mức</th><th class="num">Còn nợ</th><th class="num">Trong hạn</th><th class="num">1-30 ngày</th><th class="num">31-60</th><th class="num">&gt;60</th><th></th></tr>
      ${ag.partners.map(p => `<tr><td>${esc(p.name)}</td><td class="num">${money(p.credit_limit)}</td><td class="num">${money(p.outstanding)}</td><td class="num">${money(p.aging.current)}</td><td class="num">${money(p.aging.d1_30)}</td><td class="num">${money(p.aging.d31_60)}</td><td class="num">${money(p.aging.d61_plus)}</td>
      <td>${can.pay && p.outstanding ? `<button data-pay="${p.partner_id}" data-max="${p.outstanding}">${ic('banknote')} Ghi nhận thanh toán</button>` : ''}</td></tr>`).join('')}</table>` : App.empty('Chưa có đối tác mua', 'handshake')}</div>`;
    body.querySelectorAll('[data-pay]').forEach(b => b.onclick = async () => {
      const v = Number(prompt('Số tiền đối tác thanh toán (tối đa ' + b.dataset.max + '):')); if (!v) return;
      await api('/api/ph/b2b/payments', 'POST', { partner_id: Number(b.dataset.pay), amount: v, method: 'bank' }); App.toast('Đã ghi nhận thanh toán'); render();
    });
  }
  async function buyers(body) {
    const [ps, groups] = await Promise.all([api('/api/ph/partners'), api('/api/ph/b2b/price-groups')]);
    const bs = ps.filter(p => p.types.includes('buyer'));
    body.innerHTML = `${can.cfg ? `<div class="toolbar"><button class="pri" id="np">${ic('plus')} Thêm đối tác mua</button><span class="muted grow">Tài khoản đăng nhập cổng đối tác do quản trị tạo ở mục Tài khoản (loại đối tác mua thuốc).</span></div>` : ''}
      <div id="form"></div><div class="card"><h3>Đối tác mua thuốc</h3>${bs.length ? `<table><tr><th>Tên</th><th>Loại cơ sở</th><th>Giấy chứng nhận</th><th>Hạn</th><th class="num">Hạn mức</th><th class="num">Kỳ hạn</th><th></th></tr>
      ${bs.map(p => `<tr><td>${esc(p.name)}</td><td>${esc(FAC[p.facility_type] || '—')}</td><td>${esc(p.license_no || '—')}</td><td><span class="tag ${p.license_expiry && p.license_expiry >= App.today() ? 'ok' : 'bad'}">${esc(p.license_expiry || 'chưa có')}</span></td><td class="num">${money(p.credit_limit)}</td><td class="num">${p.payment_days} ngày</td>
      <td>${can.cfg ? `<button class="ghost" data-e="${p.id}">${ic('edit')} Sửa</button>` : ''}</td></tr>`).join('')}</table>` : App.empty('Chưa có đối tác mua thuốc', 'handshake')}</div>`;
    const open = (p) => {
      const v = (k) => esc(p?.[k] ?? '');
      body.querySelector('#form').innerHTML = `<form class="card" id="pf"><h3>${p ? 'Sửa' : 'Thêm'} đối tác mua</h3><div class="form-grid">
        ${field('Tên cơ sở', `<input name="name" required value="${v('name')}">`)}${field('Mã số thuế', `<input name="tax_code" value="${v('tax_code')}">`)}
        ${field('Loại cơ sở', `<select name="facility_type">${Object.entries(FAC).map(([k, t]) => `<option value="${k}" ${p?.facility_type === k ? 'selected' : ''}>${t}</option>`).join('')}</select>`)}
        ${field('Số giấy chứng nhận đủ điều kiện kinh doanh dược', `<input name="license_no" value="${v('license_no')}">`)}${field('Hạn giấy chứng nhận', `<input name="license_expiry" type="date" value="${v('license_expiry')}">`)}
        ${field('Địa chỉ theo giấy phép (nơi giao hàng)', `<input name="license_address" value="${v('license_address')}">`)}${field('Bản sao giấy phép (tham chiếu tệp)', `<input name="license_copy_ref" value="${v('license_copy_ref')}">`)}
        ${field('Người liên hệ', `<input name="contact" value="${v('contact')}">`)}${field('Điện thoại', `<input name="phone" value="${v('phone')}">`)}
        ${field('Nhóm giá', `<select name="group_id"><option value="">Giá niêm yết</option>${groups.map(g => `<option value="${g.id}" ${p?.group_id === g.id ? 'selected' : ''}>${esc(g.name)}</option>`).join('')}</select>`)}
        ${field('Hạn mức công nợ (₫)', `<input name="credit_limit" type="number" min="0" step="1" value="${p?.credit_limit ?? 0}">`)}
        ${field('Kỳ hạn thanh toán', `<select name="payment_days">${[7, 15, 30].map(d => `<option ${(p?.payment_days ?? 30) === d ? 'selected' : ''}>${d}</option>`).join('')}</select>`)}</div>
        <div class="toolbar" style="margin:10px 0 0"><button class="pri">${ic('save')} Lưu</button></div></form>`;
      body.querySelector('#pf').onsubmit = async (e) => {
        e.preventDefault(); const f = App.form(e.target); f.payment_days = Number(f.payment_days); f.group_id = f.group_id ? Number(f.group_id) : null; f.credit_limit = f.credit_limit || 0;
        if (p) await api('/api/ph/partners/' + p.id, 'PUT', f); else await api('/api/ph/partners', 'POST', { ...f, types: ['buyer'] });
        App.toast('Đã lưu'); render();
      };
    };
    body.querySelector('#np')?.addEventListener('click', () => open(null));
    body.querySelectorAll('[data-e]').forEach(b => b.onclick = () => open(bs.find(x => x.id === Number(b.dataset.e))));
  }
  async function prices(body) {
    const [groups, vols] = await Promise.all([api('/api/ph/b2b/price-groups'), api('/api/ph/b2b/volume-discounts')]);
    body.innerHTML = `${can.cfg ? `<form class="card" id="gf"><h3>Thêm nhóm giá</h3><div class="form-grid">${field('Tên nhóm', '<input name="name" required>')}${field('Chiết khấu mặc định (%)', '<input name="default_discount_pct" type="number" min="0" max="100" step="any" value="0">')}</div><div class="toolbar" style="margin:10px 0 0"><button class="pri">${ic('plus')} Thêm</button></div></form>` : ''}
      <div class="card"><h3>Nhóm giá</h3>${groups.length ? `<table><tr><th>Nhóm</th><th class="num">CK mặc định %</th><th>Giá riêng</th></tr>${groups.map(g => `<tr><td>${esc(g.name)}</td><td class="num">${g.default_discount_pct}</td><td>${g.items.map(i => `${esc(i.drug_name)}: ${money(i.price)}`).join('<br>') || '—'}</td></tr>`).join('')}</table>` : App.empty('Chưa có nhóm giá', 'percent')}</div>
      <div class="card"><h3>Chiết khấu theo số lượng</h3>${vols.length ? `<table><tr><th>Nhóm</th><th>Thuốc</th><th class="num">Từ SL</th><th class="num">CK %</th></tr>${vols.map(v => `<tr><td>${esc(groups.find(g => g.id === v.group_id)?.name || 'Mọi nhóm')}</td><td>${v.drug_id ? '#' + v.drug_id : 'Mọi thuốc'}</td><td class="num">${v.min_qty}</td><td class="num">${v.discount_pct}</td></tr>`).join('')}</table>` : App.empty('Chưa có bậc chiết khấu', 'percent')}
      ${can.cfg ? `<form id="vf" class="toolbar"><input name="min_qty" type="number" step="any" min="1" placeholder="Từ số lượng" required><input name="discount_pct" type="number" step="any" min="0" max="100" placeholder="Chiết khấu %" required><button>${ic('plus')} Thêm bậc (mọi nhóm, mọi thuốc)</button></form>` : ''}</div>`;
    body.querySelector('#gf')?.addEventListener('submit', async (e) => { e.preventDefault(); await api('/api/ph/b2b/price-groups', 'POST', App.form(e.target)); render(); });
    body.querySelector('#vf')?.addEventListener('submit', async (e) => {
      e.preventDefault(); const f = App.form(e.target);
      await api('/api/ph/b2b/volume-discounts', 'PUT', { rules: [...vols.map(v => ({ group_id: v.group_id, drug_id: v.drug_id, min_qty: v.min_qty, discount_pct: v.discount_pct })), { min_qty: f.min_qty, discount_pct: f.discount_pct }] }); render();
    });
  }
  async function wh(body) {
    const [c, ws, br] = await Promise.all([api('/api/ph/b2b/config'), api('/api/ph/warehouses'), api('/api/ph/branches')]);
    body.innerHTML = `<div class="card"><h3>Điều kiện bán buôn</h3><p>Giấy chứng nhận bán buôn thuộc pháp nhân và địa điểm kho. Phòng khám và nhà thuốc nội bộ không được bán buôn bằng tồn bán lẻ hoặc cấp phát: đơn đối tác chỉ xuất từ kho bán buôn riêng khai báo ở đây.</p>
      <p>Trạng thái: <span class="tag ${c.ok ? 'ok' : 'warn'}">${c.ok ? 'Đủ điều kiện, cổng đang mở' : esc(c.reason)}</span> ${can.cfg ? `<button id="tg" class="ghost">${c.enabled ? 'Tắt cổng bán buôn' : 'Bật cổng bán buôn'}</button>` : ''}</p></div>
      ${can.cfg ? `<form class="card" id="wf"><h3>Khai báo kho bán buôn</h3><p class="muted">Chọn một chi nhánh/điểm tồn riêng chỉ dùng cho bán buôn (tạo ở Quản trị > Chi nhánh).</p><div class="form-grid">
        ${field('Chi nhánh/điểm tồn', `<select name="branch_id">${br.map(b => `<option value="${b.id}">${esc(b.name)}</option>`).join('')}</select>`)}${field('Địa chỉ kho', '<input name="address" required>')}
        ${field('Số giấy chứng nhận ĐĐKKD dược', '<input name="license_no" required>')}${field('Phạm vi', '<input name="license_scope" value="wholesale" required>')}${field('Hạn giấy chứng nhận', '<input name="license_expiry" type="date" required>')}
        ${field('Số GDP', '<input name="gdp_no">')}${field('Hạn GDP', '<input name="gdp_expiry" type="date">')}${field('Người chịu trách nhiệm chuyên môn', '<input name="responsible_name">')}${field('Số chứng chỉ hành nghề dược', '<input name="responsible_license">')}</div>
        <div class="toolbar" style="margin:10px 0 0"><button class="pri">${ic('save')} Lưu kho</button></div></form>` : ''}
      <div class="card"><h3>Kho bán buôn</h3>${ws.length ? `<table><tr><th>Điểm tồn</th><th>Địa chỉ</th><th>Giấy chứng nhận</th><th>Hạn</th><th>GDP</th><th>Tình trạng</th></tr>${ws.map(w => `<tr><td>${esc(w.branch_name)}</td><td>${esc(w.address)}</td><td>${esc(w.license_no)}</td><td>${esc(w.license_expiry)}</td><td>${esc(w.gdp_no || '—')}</td><td>${w.problem ? `<span class="tag bad">${esc(w.problem)}</span>` : '<span class="tag ok">Hợp lệ</span>'}</td></tr>`).join('')}</table>` : App.empty('Chưa khai báo kho bán buôn', 'store')}</div>`;
    body.querySelector('#tg')?.addEventListener('click', async () => { await api('/api/ph/b2b/config', 'PUT', { enabled: !c.enabled }); render(); });
    body.querySelector('#wf')?.addEventListener('submit', async (e) => { e.preventDefault(); const f = App.form(e.target); f.branch_id = Number(f.branch_id); await api('/api/ph/warehouses', 'POST', f); App.toast('Đã lưu kho'); render(); });
  }
  await render();
});
