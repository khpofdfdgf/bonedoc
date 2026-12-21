// Tab "Báo cáo tài chính" (finance): doanh thu, lãi/lỗ, công nợ, giảm giá, cảnh báo bất thường, xuất BHYT mô phỏng.
App.view('fin_reports', async (el, App) => {
  const api = (u) => App.api('/api/finance' + u);
  const NUMKEYS = /^(receipts|visits|qty|n)$/;
  let tab = 'rev', group = 'day', codGroup = 'shipper';
  const TABS = { rev: ['chart', 'Doanh thu'], pf: ['banknote', 'Lãi/lỗ'], db: ['clock', 'Công nợ'], ds: ['megaphone', 'Giảm giá'], al: ['alert-triangle', 'Cảnh báo'], cod: ['truck', 'Thu hộ COD'], bh: ['shield', 'Xuất BHYT'] };
  el.innerHTML = `<div class="toolbar"><input type="date" id="from" value="${App.today().slice(0, 8)}01" aria-label="Từ ngày"><input type="date" id="to" value="${App.today()}" aria-label="Đến ngày"><select id="rg" aria-label="Khu vực"><option value="">Tất cả khu vực</option></select><select id="br" aria-label="Chi nhánh"><option value="">Tất cả chi nhánh</option></select><button class="pri" id="run">${App.icon('refresh', 16)} Xem</button></div>
    <div class="tabs" role="tablist">${Object.entries(TABS).map(([k, [ic, l]]) => `<button data-t="${k}" role="tab">${App.icon(ic, 16)} ${l}</button>`).join('')}</div><div id="out"></div>`;
  const out = el.querySelector('#out'), range = () => `from=${el.querySelector('#from').value}&to=${el.querySelector('#to').value}` + (el.querySelector('#rg').value ? '&region_id=' + el.querySelector('#rg').value : '') + (el.querySelector('#br').value ? '&branch_id=' + el.querySelector('#br').value : '');
  const isNum = (c, v) => typeof v === 'number' && !NUMKEYS.test(c.key);
  const table = (cols, rows) => rows.length ? `<div><table><thead><tr>${cols.map(c => `<th class="${rows.some(r => typeof r[c.key] === 'number') ? 'num' : ''}">${App.esc(c.label)}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr>${cols.map(c => `<td class="${typeof r[c.key] === 'number' ? 'num' : ''}">${isNum(c, r[c.key]) ? App.money(r[c.key]) : App.esc(r[c.key] ?? '')}</td>`).join('')}</tr>`).join('')}</tbody></table></div>` : App.empty('Không có dữ liệu trong kỳ', 'chart');
  const stat = (l, v) => `<div class="stat"><div class="label">${l}</div><div class="value">${v}</div></div>`;
  const csv = (u) => `<a href="/api/finance${u}${u.includes('?') ? '&' : '?'}format=csv" target="_blank" rel="noopener">${App.icon('download', 16)} Xuất CSV</a>`;

  const views = {
    async rev() {
      const url = `/reports/revenue?group=${group}&${range()}`, r = await api(url);
      const tot = r.rows.reduce((a, x) => a + (x.net ?? x.patient ?? x.amount ?? x.total ?? 0), 0);
      out.innerHTML = `<div class="toolbar"><select id="g" aria-label="Nhóm"><option value="day">Theo ngày</option><option value="service">Theo dịch vụ/thuốc</option><option value="doctor">Theo bác sĩ</option><option value="method">Theo phương thức thanh toán</option></select>${csv(url)}</div>
        <div class="stats">${stat('Số dòng', r.rows.length)}${stat('Tổng ghi nhận', App.money(tot))}</div><div class="card">${table(r.columns, r.rows)}<p class="muted">${App.esc(r.note)}</p></div>`;
      out.querySelector('#g').value = group; out.querySelector('#g').onchange = (e) => { group = e.target.value; views.rev(); };
    },
    async pf() {
      const p = await api('/reports/profit?' + range());
      out.innerHTML = `<div class="stats">${stat('Doanh thu thuần', App.money(p.net_revenue))}${stat('Hoàn tiền', App.money(p.refunds))}${stat('Thu khác (gồm bán gói)', App.money(p.other_income))}${stat('Tổng chi', App.money(p.total_expense))}${stat('Lãi/lỗ', `<b>${App.money(p.profit)}</b>`)}</div>
        <div class="card"><h3>Chi theo khoản mục</h3>${table([{ key: 'category', label: 'Khoản chi' }, { key: 'total', label: 'Số tiền' }], p.expenses)}<p class="muted">${App.esc(p.note)}</p><div class="toolbar">${csv('/reports/profit?' + range())}</div></div>`;
    },
    async db() {
      const d = await api('/debts');
      out.innerHTML = `<div class="stats">${stat('Số người bệnh còn nợ', d.length)}${stat('Tổng nợ', App.money(d.reduce((a, x) => a + x.total, 0)))}</div><div class="card">${table([{ key: 'patient_name', label: 'Người bệnh' }, { key: '0-30', label: '0-30 ngày' }, { key: '31-60', label: '31-60 ngày' }, { key: '61-90', label: '61-90 ngày' }, { key: '>90', label: 'Trên 90 ngày' }, { key: 'total', label: 'Tổng nợ' }], d)}</div>`;
    },
    async ds() {
      const u = '/reports/discounts?' + range(), r = await api(u);
      out.innerHTML = `<div class="stats">${stat('Tổng giảm giá', App.money(r.total))}</div><div class="card">${table(r.columns, r.rows)}<div class="toolbar">${csv(u)}</div></div>`;
    },
    async al() {
      const a = await api('/reports/alerts?' + range());
      out.innerHTML = `<div class="card">${a.alerts.length ? a.alerts.map(x => `<p class="tag bad">${App.icon('alert-triangle', 14)} ${App.esc(x.message)} ${App.esc(x.ref || '')}</p>`).join(' ') : App.empty('Không có cảnh báo bất thường', 'check')}
        <p class="muted">Ngưỡng: giảm giá > ${a.thresholds.discountAlertPct}%, chênh lệch ca > ${App.money(a.thresholds.shiftDiffAlert)}, > ${a.thresholds.refundAlertCount} yêu cầu hoàn/người.</p></div>`;
    },
    async cod() {
      const u = '/cod/report?group=' + codGroup + '&' + range(), r = await App.api('/api/finance' + u);
      out.innerHTML = `<div class="toolbar"><select id="cg" aria-label="Nhóm"><option value="shipper">Theo người giao</option><option value="day">Theo ngày</option></select><a href="/api/finance${u}&format=csv" target="_blank" rel="noopener">${App.icon('download', 16)} Xuất CSV</a></div>
        <div class="stats">${stat('Phiếu nộp', r.rows.reduce((a, x) => a + x.handovers, 0))}${stat('Thực nhận', App.money(r.rows.reduce((a, x) => a + x.received, 0)))}${stat('Đang chờ nhận', App.money(r.rows.reduce((a, x) => a + x.pending, 0)))}${stat('Đã giao chưa nộp', App.money(r.unsubmitted_total))}</div>
        <div class="card">${table(r.columns, r.rows)}<p class="muted">${App.esc(r.note)}</p></div>
        <div class="card"><h3>Đơn đã giao có thu hộ nhưng chưa nộp tiền</h3>${table([{ key: 'shipper', label: 'Người giao' }, { key: 'orders', label: 'Số đơn' }, { key: 'amount', label: 'Số tiền' }], r.unsubmitted)}</div>`;
      out.querySelector('#cg').value = codGroup; out.querySelector('#cg').onchange = (e) => { codGroup = e.target.value; views.cod(); };
    },
    async bh() {
      const x = await api('/bhyt/export?' + range());
      out.innerHTML = `<p class="tag warn">${App.icon('alert-triangle', 14)} ${App.esc(x.note)}</p><div class="stats">${stat('Hồ sơ hợp lệ', x.records)}${stat('BHYT đề nghị thanh toán', App.money(x.total_bhyt))}${stat('Hồ sơ lỗi', x.errors.length)}</div>
        <div class="card"><div class="toolbar">${['xml1', 'xml2', 'xml3'].map(f => `<a href="/api/finance/bhyt/export?file=${f}&${range()}" target="_blank" rel="noopener">${App.icon('download', 16)} ${f.toUpperCase()}.xml</a>`).join(' ')}</div>
        <h3>Hồ sơ lỗi</h3>${x.errors.length ? x.errors.map(e => `<p class="tag bad">${App.esc(e.ma_lk)} - ${App.esc(e.patient)}: ${App.esc(e.reasons.join('; '))}</p>`).join(' ') : App.empty('Không có hồ sơ lỗi', 'check')}</div>`;
    },
  };
  const draw = () => { el.querySelectorAll('.tabs [data-t]').forEach(b => { b.classList.toggle('on', b.dataset.t === tab); b.setAttribute('aria-selected', b.dataset.t === tab); }); return views[tab](); };
  el.querySelectorAll('.tabs [data-t]').forEach(b => b.onclick = () => { tab = b.dataset.t; draw(); });
  el.querySelector('#run').onclick = draw;
  (async () => {   // bộ lọc khu vực/chi nhánh: chỉ những gì nằm trong phạm vi báo cáo của người dùng
    try {
      const sc = await App.api('/api/finance/reports/scope'), rg = el.querySelector('#rg'), br = el.querySelector('#br');
      rg.innerHTML += sc.regions.map(r => `<option value="${r.id}">${App.esc(r.name)}</option>`).join('');
      br.innerHTML += sc.branches.map(b => `<option value="${b.id}" data-r="${b.region_id}">${App.esc(b.name)}</option>`).join('');
      if (sc.regions.length < 2 && sc.branches.length < 2) { rg.hidden = true; br.hidden = true; }
      rg.onchange = () => { br.value = ''; [...br.options].forEach(o => { o.hidden = !!(rg.value && o.value && o.dataset.r !== rg.value); }); draw(); };
      br.onchange = () => draw();
    } catch { /* không có quyền xem phạm vi */ }
  })();
  draw();
});
