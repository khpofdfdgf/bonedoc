// Báo cáo doanh thu nền tảng: MRR, ARR, theo gói, quá hạn, xuất CSV.
P.view('report', async (el, P) => {
  const e = P.esc, I = P.icon;
  const r = await P.api('/api/platform/billing/report');
  const total = Object.values(r.by_status).reduce((a, b) => a + b, 0);
  el.innerHTML = `<div class="stats">
      <div class="stat"><div class="label">MRR (doanh thu định kỳ/tháng)</div><div class="value">${P.money(r.mrr)}</div></div>
      <div class="stat"><div class="label">ARR (quy năm)</div><div class="value">${P.money(r.arr)}</div></div>
      <div class="stat"><div class="label">Đã lập tháng ${e(r.month.month)}</div><div class="value">${P.money(r.month.invoiced)}</div></div>
      <div class="stat"><div class="label">Đã thu tháng ${e(r.month.month)}</div><div class="value">${P.money(r.month.collected)}</div></div>
      <div class="stat"><div class="label">Quá hạn (${r.overdue.count} hóa đơn)</div><div class="value">${P.money(r.overdue.total)}</div></div>
      <div class="stat"><div class="label">Phòng khám</div><div class="value">${total}</div></div></div>
    <div class="toolbar">${[['revenue', 'Doanh thu theo gói'], ['invoices', 'Hóa đơn'], ['payments', 'Thanh toán'], ['subscriptions', 'Thuê bao']].map(([k, l]) => `<button class="ghost" data-x="${k}">${I('download', 16)} CSV ${e(l)}</button>`).join('')}</div>
    <div class="card"><h3>Theo gói</h3><div class="table-wrap"><table><thead><tr><th>Gói</th><th class="num">Phòng khám</th><th class="num">MRR</th></tr></thead><tbody>
      ${r.by_plan.map(x => `<tr><td>${e(x.plan_name)}</td><td class="num">${x.tenants}</td><td class="num">${P.money(x.mrr)}</td></tr>`).join('')}</tbody></table></div>
      <p class="muted">Theo trạng thái: ${Object.entries(r.by_status).map(([k, v]) => `${e(P.meta.statuses[k] || k)}: ${v}`).join(' · ')}. MRR chỉ tính phòng khám đã trả phí (không tính dùng thử, tạm khóa).</p></div>
    <div class="card"><h3>Hóa đơn quá hạn</h3>${r.overdue.items.length ? `<div class="table-wrap"><table><thead><tr><th>Số</th><th>Phòng khám</th><th>Hạn</th><th class="num">Quá hạn (ngày)</th><th class="num">Số tiền</th></tr></thead><tbody>
      ${r.overdue.items.map(x => `<tr><td>${e(x.number)}</td><td>${e(x.tenant_code)}</td><td>${e(x.due_date)}</td><td class="num">${x.days}</td><td class="num">${P.money(x.total)}</td></tr>`).join('')}</tbody></table></div>` : P.empty('Không có hóa đơn quá hạn', 'circle-check')}</div>
    <p class="muted">${I('info', 14)} Thuế GTGT: ${e(r.vat.rate)}%. ${e(r.vat.note)}</p>`;
  el.querySelector('.toolbar').addEventListener('click', async (ev) => { const b = ev.target.closest('button[data-x]'); if (!b) return; const x = await P.api('/api/platform/billing/export?type=' + b.dataset.x); P.download(x.filename, x.csv); });
});
