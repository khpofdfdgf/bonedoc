App.view('adm_dashboard', async (el, App) => {
  const e = App.esc, I = App.icon, isMgr = App.hasRole('manager');
  const today = new Date().toLocaleDateString('sv-SE'), monthStart = today.slice(0, 8) + '01';
  const stat = (label, value, small) => `<div class="stat"><span class="label">${label}</span><span class="value"${small ? ' style="font-size:16px"' : ''}>${value}</span></div>`;
  const tabs = isMgr ? [['over', 'Tổng quan', 'dashboard'], ['rev', 'Báo cáo doanh thu', 'banknote'], ['inv', 'Tồn kho và hạn dùng', 'package']] : [['over', 'Tổng quan', 'dashboard']];
  el.innerHTML = `${tabs.length > 1 ? `<div class="tabs">${tabs.map(([k, l, ic]) => `<button data-t="${k}">${I(ic)} ${l}</button>`).join('')}</div>` : ''}<div id="body"></div>`;
  const body = el.querySelector('#body');
  let cur = 'over', timer = null;
  const setTab = (k) => { cur = k; el.querySelectorAll('.tabs button').forEach(b => b.classList.toggle('on', b.dataset.t === k)); ({ over, rev, inv })[k](); };
  el.querySelector('.tabs')?.addEventListener('click', (ev) => { const b = ev.target.closest('button[data-t]'); if (b) setTab(b.dataset.t); });
  const sysHtml = (s) => `<div class="stats">
      ${stat('Tài khoản hoạt động', s.users_active ?? 0)}${stat('Tài khoản bị khóa', (s.users_disabled ?? 0) + (s.users_locked ?? 0))}${stat('Quản trị viên', s.admins_active ?? 0)}${stat('Chi nhánh', s.branches_active ?? 0)}
      ${stat('Thao tác 24 giờ (nhật ký)', s.audit_24h ?? 0)}${stat('Sao lưu gần nhất', e(s.backups?.last_at || 'chưa có'), true)}${stat('Cảnh báo chưa xử lý', s.alerts_open ?? 0)}
      ${stat('Yêu cầu dữ liệu cá nhân đang mở', s.dsr_open ?? 0)}${stat('Quá hạn xử lý', s.dsr_overdue ?? 0)}${stat('Sự cố dữ liệu đang mở', s.breaches_open ?? 0)}</div>`;

  const regionHtml = (rows) => (rows && rows.length ? `<div class="card"><h3> Theo khu vực</h3><table><tr><th>Khu vực</th><th class="num">Chi nhánh</th><th class="num">Tài khoản</th><th class="num">Quản trị khu vực</th><th class="num">Lượt khám hôm nay</th></tr>
      ${rows.map(x => `<tr><td><b>${e(x.code)}</b> ${e(x.name)} ${x.active ? '' : '<span class="tag bad">Ngừng</span>'}</td><td class="num">${x.branches}</td><td class="num">${x.users}</td><td class="num">${x.admins}</td><td class="num">${x.visits_today ?? '<span class="muted">-</span>'}</td></tr>`).join('')}</table></div>` : '');

  async function over() {
    const load = async () => {
      if (cur !== 'over') return;
      const d = await App.api('/api/adm/dashboard');
      if (d.scope === 'system') {
        body.innerHTML = `${regionHtml(d.by_region)}<div class="card"><h3>Số liệu hệ thống</h3>${sysHtml(d.system || {})}<p class="muted">Quản trị hệ thống không xem doanh thu, bệnh phổ biến hay hiệu suất bác sĩ. Các số liệu này dành cho vai trò Quản lý.</p></div>`;
        return;
      }
      const rev = (x) => x.available ? App.money(x.amount) : '<span class="muted">chưa có dữ liệu tài chính</span>';
      body.innerHTML = `<div class="stats">${stat('Lượt khám hôm nay', d.visits_today)}${stat('Đang chờ', d.waiting_now)}${stat('Doanh thu hôm nay', rev(d.revenue_today), true)}${stat('Doanh thu tháng', rev(d.revenue_month), true)}</div>
        <div class="card"><h3>Bệnh phổ biến (${d.days} ngày, theo mã ICD trên đơn thuốc)</h3>
        ${d.common_diseases.length ? `<table><tr><th>ICD</th><th>Chẩn đoán</th><th class="num">Số đơn</th></tr>${d.common_diseases.map(x => `<tr><td>${e(x.icd)}</td><td>${e(x.text)}</td><td class="num">${x.n}</td></tr>`).join('')}</table>` : App.empty('Chưa có dữ liệu chẩn đoán', 'stethoscope')}</div>
        <div class="card"><h3>Hiệu suất bác sĩ (${d.days} ngày)</h3>
        ${d.doctor_performance.length ? `<table><tr><th>Bác sĩ</th><th class="num">Lượt khám</th><th class="num">Hoàn thành</th><th class="num">TB phút/lượt</th><th class="num">Đơn thuốc</th></tr>${d.doctor_performance.map(x => `<tr><td>${e(x.full_name)}</td><td class="num">${x.visits}</td><td class="num">${x.done}</td><td class="num">${x.avg_minutes ?? ''}</td><td class="num">${x.prescriptions}</td></tr>`).join('')}</table>` : App.empty('Chưa có lượt khám', 'chart')}</div>
        ${regionHtml(d.by_region)}<div class="card"><h3>Hệ thống</h3>${sysHtml(d.system || {})}</div><p class="muted">${I('refresh', 14)} Tự làm mới mỗi 60 giây.</p>`;
    };
    await load();
    clearInterval(timer);
    timer = setInterval(() => { if (App.current !== 'adm_dashboard' || !el.isConnected) return clearInterval(timer); load().catch(() => {}); }, 60000);
  }

  async function rev() {
    clearInterval(timer);
    body.innerHTML = `<form id="f" class="toolbar"><label>Từ ngày<input name="from" type="date" value="${monthStart}"></label><label>Đến ngày<input name="to" type="date" value="${today}"></label>
      <button class="pri">${I('search')} Xem báo cáo</button><button type="button" class="ghost" id="ex">${I('download')} Xuất Excel (CSV)</button></form><div id="out"></div>`;
    const qs = () => new URLSearchParams(App.form(body.querySelector('#f'))).toString();
    const run = async () => {
      const r = await App.api('/api/adm/reports/revenue?' + qs()), out = body.querySelector('#out');
      if (!r.available) { out.innerHTML = App.empty('Chưa có dữ liệu tài chính', 'banknote'); return; }
      out.innerHTML = `<div class="stats">${stat('Tổng tiền thực thu', App.money(r.total), true)}${stat('Số giao dịch', r.payments)}${stat('Tổng phiếu thu còn hiệu lực', r.reconcile.receipts_due_total === null ? '—' : App.money(r.reconcile.receipts_due_total), true)}${stat('Chênh lệch với phiếu thu', r.reconcile.diff_vs_payments === null ? '—' : App.money(r.reconcile.diff_vs_payments), true)}</div>
        <div class="card"><h3>Theo ngày</h3>${r.by_day.length ? `<table><tr><th>Ngày</th><th class="num">Giao dịch</th><th class="num">Số tiền</th></tr>${r.by_day.map(x => `<tr><td>${e(x.date)}</td><td class="num">${x.count}</td><td class="num">${App.money(x.amount)}</td></tr>`).join('')}</table>` : App.empty('Không có giao dịch trong kỳ', 'banknote')}</div>
        <div class="card"><h3>Theo hình thức thanh toán</h3>${r.by_method.length ? `<table><tr><th>Hình thức</th><th class="num">Giao dịch</th><th class="num">Số tiền</th></tr>${r.by_method.map(x => `<tr><td>${e(x.method)}</td><td class="num">${x.count}</td><td class="num">${App.money(x.amount)}</td></tr>`).join('')}</table>` : App.empty('Không có dữ liệu', 'wallet')}</div>
        <div class="card"><h3>Đối chiếu theo ca thu ngân</h3>${r.by_shift.length ? `<table><tr><th>Ca</th><th>Thu ngân</th><th class="num">Thực thu</th><th class="num">Tiền mặt</th><th class="num">Tiền mặt kỳ vọng</th><th class="num">Kiểm đếm</th><th class="num">Chênh lệch</th></tr>
          ${r.by_shift.map(x => `<tr><td>${x.shift_id ?? '—'}</td><td>${e(x.cashier)}</td><td class="num">${App.money(x.amount)}</td><td class="num">${App.money(x.cash)}</td><td class="num">${x.expected_cash == null ? '' : App.money(x.expected_cash)}</td><td class="num">${x.counted_cash == null ? '' : App.money(x.counted_cash)}</td><td class="num">${x.diff == null ? '' : App.money(x.diff)}</td></tr>`).join('')}</table>` : App.empty('Không có ca thu trong kỳ', 'timer')}</div>`;
    };
    body.querySelector('#f').onsubmit = (ev) => { ev.preventDefault(); run(); };
    body.querySelector('#ex').onclick = () => window.location.assign('/api/adm/reports/revenue/export?' + qs());
    await run();
  }

  async function inv() {
    clearInterval(timer);
    body.innerHTML = `<form id="f" class="toolbar"><label>Từ ngày<input name="from" type="date" value="${monthStart}"></label><label>Đến ngày<input name="to" type="date" value="${today}"></label>
      <button class="pri">${I('search')} Xem báo cáo</button><button type="button" class="ghost" id="ex">${I('download')} Xuất sổ kho (CSV)</button></form><div id="out"></div>`;
    const qs = () => new URLSearchParams(App.form(body.querySelector('#f'))).toString();
    const run = async () => {
      const r = await App.api('/api/adm/reports/inventory?' + qs()), out = body.querySelector('#out');
      if (!r.available) { out.innerHTML = App.empty('Chưa có dữ liệu kho', 'package'); return; }
      out.innerHTML = `<div class="card"><h3>Nhập xuất tồn</h3>${r.rows.length ? `<table><tr><th>Mã</th><th>Tên thuốc</th><th>ĐVT</th><th class="num">Tồn đầu</th><th class="num">Nhập</th><th class="num">Xuất</th><th class="num">Tồn cuối</th><th>Khớp tồn lô</th></tr>
        ${r.rows.map(x => `<tr><td>${e(x.code)}</td><td>${e(x.name)}</td><td>${e(x.unit)}</td><td class="num">${x.opening}</td><td class="num">${x.qty_in}</td><td class="num">${x.qty_out}</td><td class="num">${x.closing}</td><td>${x.matches_batches === null ? '' : x.matches_batches ? '<span class="tag ok">Khớp</span>' : '<span class="tag bad">Lệch</span>'}</td></tr>`).join('')}</table>` : App.empty('Chưa có phát sinh kho', 'package')}</div>
        <div class="card"><h3>Lô hết hạn và sắp hết hạn (${r.warn_days} ngày)</h3>${r.expiring.length ? `<table><tr><th>Thuốc</th><th>Số lô</th><th>Hạn dùng</th><th class="num">Còn</th><th class="num">Ngày còn lại</th><th>Cảnh báo</th></tr>
        ${r.expiring.map(x => `<tr><td>${e(x.drug)}</td><td>${e(x.batch_no)}</td><td>${e(x.expiry_date.slice(0, 10))}</td><td class="num">${x.qty_on_hand}</td><td class="num">${x.days_left}</td><td>${x.flag === 'expired' ? '<span class="tag bad">Đã hết hạn</span>' : '<span class="tag warn">Sắp hết hạn</span>'}</td></tr>`).join('')}</table>` : App.empty('Không có lô sắp hết hạn', 'check')}</div>`;
    };
    body.querySelector('#f').onsubmit = (ev) => { ev.preventDefault(); run(); };
    body.querySelector('#ex').onclick = () => window.location.assign('/api/adm/reports/inventory/export?' + qs());
    await run();
  }
  setTab('over');
});
