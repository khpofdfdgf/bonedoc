// Cổng đối tác: công nợ, kỳ hạn, hóa đơn.
App.view('ph_ptl_debt', async (el, App) => {
  const { esc, api, money } = App, ic = (n) => App.icon(n, 16);
  const INV = { none: 'Chưa có', pending: 'Chờ xuất hóa đơn', issued: 'Đã xuất', adjust_needed: 'Cần điều chỉnh' };
  const [d, inv] = await Promise.all([api('/api/ph/portal/debt'), api('/api/ph/portal/invoices')]);
  el.innerHTML = `<div class="stats"><div class="stat"><div class="label">Công nợ</div><div class="value">${money(d.outstanding)}</div></div><div class="stat"><div class="label">Quá hạn</div><div class="value">${d.overdue ? `<span class="tag bad">${money(d.overdue)}</span>` : money(0)}</div></div>
    <div class="stat"><div class="label">Hạn mức</div><div class="value">${money(d.credit_limit)}</div></div><div class="stat"><div class="label">Kỳ hạn</div><div class="value">${d.payment_days} ngày</div></div></div>
    ${d.overdue ? `<div class="card"><span class="tag bad">Có công nợ quá hạn: chưa đặt được đơn mới cho đến khi thanh toán</span></div>` : ''}
    <div class="card"><h3>Đơn còn nợ</h3>${d.orders.length ? `<table><tr><th>Đơn</th><th>Hạn thanh toán</th><th class="num">Tổng</th><th class="num">Còn nợ</th><th>Tình trạng</th></tr>${d.orders.map(o => `<tr><td>${esc(o.code)}</td><td>${esc(o.due_date)}</td><td class="num">${money(o.total)}</td><td class="num">${money(o.unpaid)}</td><td>${o.overdue_days ? `<span class="tag bad">Quá hạn ${o.overdue_days} ngày</span>` : '<span class="tag ok">Trong hạn</span>'}</td></tr>`).join('')}</table>` : App.empty('Không có công nợ', 'wallet')}</div>
    <div class="card"><h3>Đã thanh toán</h3>${d.payments.length ? `<table><tr><th>Phiếu</th><th>Ngày</th><th class="num">Số tiền</th></tr>${d.payments.map(p => `<tr><td>${esc(p.code)}</td><td>${esc(App.date(p.paid_at))}</td><td class="num">${money(p.amount)}</td></tr>`).join('')}</table>` : App.empty('Chưa có thanh toán', 'banknote')}</div>
    <div class="card"><h3>${ic('invoice')} Hóa đơn</h3>${inv.length ? `<table><tr><th>Đơn</th><th>Xuất kho</th><th class="num">Giá trị</th><th>Hóa đơn điện tử</th></tr>${inv.map(o => `<tr><td>${esc(o.code)}</td><td>${esc(App.date(o.packed_at))}</td><td class="num">${money(o.total)}</td><td>${esc(INV[o.invoice_status])} ${esc(o.invoice_no || '')}</td></tr>`).join('')}</table>` : App.empty('Chưa có hóa đơn', 'invoice')}</div>`;
});
