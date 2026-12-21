// Tab "Bảng điều khiển" (finance, TC-28): số liệu trong ngày theo khu vực/chi nhánh, tự làm mới mỗi 30 giây (tối đa 1 phút).
// Không dùng onclick nội tuyến (CSP). Dữ liệu chèn HTML qua App.esc.
App.view('fin_dashboard', async (el, App) => {
  const METHODS = { cash: 'Tiền mặt', transfer: 'Chuyển khoản', qr: 'QR', card: 'Thẻ (POS)', advance: 'Trừ tạm ứng' };
  let region = '', branch = '', timer = null;
  const stat = (l, v, sub = '') => `<div class="stat"><div class="label">${App.esc(l)}</div><div class="value">${v}</div>${sub ? `<div class="muted">${sub}</div>` : ''}</div>`;
  el.innerHTML = `<div class="toolbar"><select id="rg" aria-label="Khu vực"></select><select id="br" aria-label="Chi nhánh"></select><button id="rf" class="ghost">${App.icon('refresh', 16)} Làm mới</button><span id="at" class="muted"></span></div><div id="out"></div>`;
  const $ = (s) => el.querySelector(s);
  async function draw() {
    const qs = [region && 'region_id=' + region, branch && 'branch_id=' + branch].filter(Boolean).join('&');
    const d = await App.api('/api/finance/dashboard' + (qs ? '?' + qs : ''));
    if (!el.isConnected) return;
    if (!$('#rg').options.length) {
      $('#rg').innerHTML = `<option value="">Tất cả khu vực</option>` + d.regions.map(r => `<option value="${r.id}">${App.esc(r.name)}</option>`).join('');
      $('#br').innerHTML = `<option value="">Tất cả chi nhánh</option>` + d.branches.map(b => `<option value="${b.id}" data-r="${b.region_id}">${App.esc(b.name)}</option>`).join('');
      $('#rg').value = region; $('#br').value = branch;
    }
    $('#at').textContent = 'Cập nhật ' + d.generated_at.replace('T', ' ');
    const max = Math.max(1, ...d.trend.map(x => x.total));
    $('#out').innerHTML = `<div class="stats">${stat('Doanh thu hôm nay', App.money(d.revenue_today), d.receipts_today + ' phiếu thu')}${stat('Đã thu hôm nay', App.money(d.collected_today), d.refunded_today ? 'Đã hoàn ' + App.money(d.refunded_today) : '')}
        ${stat('Tiền mặt tại quầy', App.money(d.cash_in_drawers), d.open_shifts.length + ' ca đang mở')}${stat('Công nợ bệnh nhân', App.money(d.debt_total), d.debt_count + ' phiếu còn nợ')}
        ${stat('Thu hộ chờ nhận', App.money(d.cod_pending.total), d.cod_pending.n + ' phiếu nộp')}${stat('Liên kết thanh toán chờ', App.money(d.pay_links_pending.total), d.pay_links_pending.n + ' liên kết còn hạn')}</div>
      <div class="grid"><div class="card"><h3>${App.icon('credit-card', 18)} Lượt thanh toán theo phương thức</h3>${d.by_method.length ? `<div><table><thead><tr><th>Phương thức</th><th>Loại</th><th class="num">Số lượt</th><th class="num">Tổng</th></tr></thead><tbody>
        ${d.by_method.map(m => `<tr><td>${App.esc(METHODS[m.method] || m.method)}</td><td>${m.kind === 'refund' ? 'Hoàn' : 'Thu'}</td><td class="num">${m.n}</td><td class="num">${App.money(m.total)}</td></tr>`).join('')}</tbody></table></div>` : App.empty('Hôm nay chưa có giao dịch', 'credit-card')}</div>
        <div class="card"><h3>${App.icon('timer', 18)} Ca thu ngân đang mở</h3>${d.open_shifts.length ? `<div><table><thead><tr><th>Quầy</th><th>Thu ngân</th><th>Mở lúc</th><th class="num">Tiền mặt</th></tr></thead><tbody>
        ${d.open_shifts.map(s => `<tr><td>${App.esc(s.counter)}</td><td>${App.esc(s.cashier_name)}</td><td>${App.esc(s.opened_at.replace('T', ' '))}</td><td class="num">${App.money(s.cash_balance)}</td></tr>`).join('')}</tbody></table></div>` : App.empty('Không có ca đang mở', 'timer')}</div></div>
      <div class="card"><h3>${App.icon('chart', 18)} Doanh thu 7 ngày gần nhất</h3>${d.trend.length ? d.trend.map(x => `<div class="toolbar"><span style="min-width:90px">${App.esc(x.day)}</span><span style="display:inline-block;height:14px;border-radius:4px;background:var(--brand);width:${Math.max(2, Math.round(x.total * 60 / max))}%" role="img" aria-label="${App.esc(App.money(x.total))}"></span><b>${App.money(x.total)}</b></div>`).join('') : App.empty('Chưa có doanh thu', 'chart')}
        ${d.pending_recon ? `<p class="tag warn">${App.icon('alert-triangle', 14)} ${d.pending_recon} khoản chuyển khoản/QR chờ đối soát</p>` : ''}</div>`;
  }
  $('#rg').onchange = (e) => { region = e.target.value; branch = ''; $('#br').value = ''; [...$('#br').options].forEach(o => { o.hidden = !!(region && o.value && o.dataset.r !== region); }); draw(); };
  $('#br').onchange = (e) => { branch = e.target.value; draw(); };
  $('#rf').onclick = draw;
  await draw();
  timer = setInterval(() => { if (!el.isConnected) return clearInterval(timer); draw().catch(() => {}); }, 30000);
});
