// KT-28: báo cáo kho và đối tác. KT-29: tra cứu nhật ký thao tác của kho.
App.view('ph_reports', async (el, App) => {
  const { esc, api, money } = App, ic = (n) => App.icon(n, 16), canAudit = App.hasRole('manager') || App.hasRole('admin');
  const st = { tab: 'gop' };
  const tabs = [['gop', 'Báo cáo gộp'], ['value', 'Giá trị tồn'], ['movers', 'Bán chạy & tồn chậm'], ['partners', 'Đối tác'], ...(canAudit ? [['audit', 'Nhật ký thao tác']] : [])];
  const today = App.today(), from0 = today.slice(0, 8) + '01';
  async function render() {
    el.innerHTML = `<div class="tabs">${tabs.map(([k, v]) => `<button data-t="${k}" class="${k === st.tab ? 'on' : ''}">${v}</button>`).join('')}</div><div id="b"></div>`;
    el.querySelectorAll('[data-t]').forEach(b => b.onclick = () => { st.tab = b.dataset.t; render(); });
    await ({ gop, value, movers, partners, audit })[st.tab](el.querySelector('#b'));
  }
  const bar = (b, extra = '') => { b.innerHTML = `<div class="toolbar"><label>Từ <input id="fr" type="date" value="${from0}"></label><label>Đến <input id="to" type="date" value="${today}"></label><button class="pri" id="go">${ic('search')} Xem</button>${extra}</div><div id="out"></div>`; return () => `from=${b.querySelector('#fr').value}&to=${b.querySelector('#to').value}`; };
  async function gop(b) {
    const q = bar(b, `<a id="csv" href="#" download><button type="button">${ic('download')} Xuất Excel (CSV)</button></a>`);
    const go = async () => {
      b.querySelector('#csv').href = '/api/ph/reports/consolidated?format=csv&' + q();
      const r = await api('/api/ph/reports/consolidated?' + q());
      b.querySelector('#out').innerHTML = `<div class="card"><h3>Theo chi nhánh trong phạm vi báo cáo của bạn</h3><table><tr><th>Chi nhánh</th><th class="num">Giá trị tồn</th><th class="num">Bán lẻ</th><th class="num">Bán buôn</th><th class="num">Nhập hàng</th><th class="num">Hủy</th></tr>
        ${r.rows.map(x => `<tr><td>${esc(x.branch_name)}</td><td class="num">${money(x.stock_value)}</td><td class="num">${money(x.retail_revenue)}</td><td class="num">${money(x.b2b_revenue)}</td><td class="num">${money(x.purchases)}</td><td class="num">${money(x.destroyed)}</td></tr>`).join('')}
        <tr><td><b>Tổng</b></td>${['stock_value', 'retail_revenue', 'b2b_revenue', 'purchases', 'destroyed'].map(k => `<td class="num"><b>${money(r.total[k])}</b></td>`).join('')}</tr></table></div>`;
    };
    b.querySelector('#go').onclick = go; await go();
  }
  async function value(b) {
    const r = await api('/api/ph/reports/inventory-value');
    b.innerHTML = `<div class="stats"><div class="stat"><div class="label">Tổng giá trị tồn</div><div class="value">${money(r.total)}</div></div></div><div class="card"><table><tr><th>Chi nhánh</th><th class="num">Số lô</th><th class="num">Giá trị</th><th class="num">Trong đó hết hạn</th></tr>${r.rows.map(x => `<tr><td>${esc(x.branch_name)}</td><td class="num">${x.lots}</td><td class="num">${money(x.value)}</td><td class="num">${money(x.expired_value)}</td></tr>`).join('')}</table></div>`;
  }
  async function movers(b) {
    const q = bar(b);
    const go = async () => {
      const r = await api('/api/ph/reports/movers?' + q());
      b.querySelector('#out').innerHTML = `<div class="card"><h3>Bán chạy</h3>${r.top.length ? `<table><tr><th>Thuốc</th><th class="num">Số lượng xuất</th></tr>${r.top.map(x => `<tr><td>${esc(x.name)}</td><td class="num">${x.qty}</td></tr>`).join('')}</table>` : App.empty('Chưa có xuất kho trong kỳ', 'chart')}</div>
        <div class="card"><h3>Tồn chậm (có tồn, không xuất trong kỳ)</h3>${r.slow.length ? `<table><tr><th>Thuốc</th><th class="num">Tồn</th></tr>${r.slow.map(x => `<tr><td>${esc(x.name)}</td><td class="num">${x.on_hand}</td></tr>`).join('')}</table>` : App.empty('Không có', 'package')}</div>`;
    };
    b.querySelector('#go').onclick = go; await go();
  }
  async function partners(b) {
    const q = bar(b);
    const go = async () => {
      const r = await api('/api/ph/reports/partners?' + q()), tb = (rows, cols) => rows.length ? `<table><tr>${cols.map(c => `<th>${c[0]}</th>`).join('')}</tr>${rows.map(x => `<tr>${cols.map(c => `<td class="${c[2] ? 'num' : ''}">${c[2] ? money(x[c[1]]) : esc(x[c[1]])}</td>`).join('')}</tr>`).join('')}</table>` : App.empty('Không có dữ liệu', 'handshake');
      b.querySelector('#out').innerHTML = `<div class="card"><h3>Hoa hồng</h3>${tb(r.commission, [['Đối tác', 'partner_name'], ['Trạng thái', 'status'], ['Trả', 'total_pay', 1], ['Thu', 'total_receive', 1], ['Ròng', 'net', 1]])}</div>
        <div class="card"><h3>Chuyển tuyến</h3>${tb(r.referrals, [['Bệnh viện', 'partner_name'], ['Số ca', 'cases']])}</div><div class="card"><h3>Xét nghiệm gửi ngoài</h3>${tb(r.lab, [['Phòng XN', 'partner_name'], ['Số mẫu', 'samples'], ['Giá gốc', 'cost', 1], ['Giá bán', 'price', 1]])}</div>
        <div class="card"><h3>Doanh thu bảo hiểm đã thanh toán</h3>${tb(r.insurance, [['Công ty', 'partner_name'], ['Số hồ sơ', 'claims'], ['Đã nhận', 'paid', 1]])}</div>`;
    };
    b.querySelector('#go').onclick = go; await go();
  }
  async function audit(b) {
    b.innerHTML = `<div class="toolbar"><input id="en" placeholder="Đối tượng (vd. ph_batch)"><input id="us" type="number" placeholder="Mã người dùng"><label>Từ <input id="fr" type="date"></label><label>Đến <input id="to" type="date"></label><button class="pri" id="go">${ic('search')} Tra cứu</button></div><div id="out"></div>`;
    const go = async () => {
      const p = new URLSearchParams(); for (const [k, id] of [['entity', 'en'], ['user_id', 'us'], ['from', 'fr'], ['to', 'to']]) if (b.querySelector('#' + id).value) p.set(k, b.querySelector('#' + id).value);
      const r = await api('/api/ph/audit?' + p);
      b.querySelector('#out').innerHTML = `<div class="card"><p class="muted">Nhật ký chỉ thêm, không sửa hoặc xóa được qua giao diện.</p>${r.length ? `<table><tr><th>Thời điểm</th><th>Người</th><th>Thao tác</th><th>Đối tượng</th><th>IP</th><th>Chi tiết</th></tr>${r.map(x => `<tr><td>${esc(App.date(x.at))}</td><td>${esc(x.username)}</td><td>${esc(x.action)}</td><td>${esc(x.entity)} ${esc(x.entity_id || '')}</td><td>${esc(x.ip)}</td><td class="muted">${esc(String(x.detail || '').slice(0, 160))}</td></tr>`).join('')}</table>` : App.empty('Không có bản ghi', 'log')}</div>`;
    };
    b.querySelector('#go').onclick = go; await go();
  }
  await render();
});
