// KT-25: xét nghiệm gửi phòng xét nghiệm đối tác: lấy mẫu, gửi, nhận kết quả, đối chiếu chi phí.
App.view('ph_lab', async (el, App) => {
  const { esc, api, money } = App, ic = (n) => App.icon(n, 16);
  const canFin = App.hasRole('accountant') || App.hasRole('manager'), canOp = ['technician', 'doctor', 'nurse', 'manager'].some(r => App.hasRole(r));
  const ST = { collected: ['warn', 'Đã lấy mẫu'], sent: ['warn', 'Đã gửi'], resulted: ['ok', 'Đã có kết quả'], cancelled: ['bad', 'Đã hủy'] };
  const st = { tab: 'orders', rec: '' };
  const field = (l, i) => `<label>${l}${i}</label>`;
  async function render() {
    const tabs = [...(canOp ? [['orders', 'Phiếu gửi mẫu'], ['new', 'Lấy mẫu mới']] : []), ...(canFin ? [['tests', 'Danh mục xét nghiệm'], ['rec', 'Đối chiếu chi phí']] : [])];
    if (!tabs.some(t => t[0] === st.tab)) st.tab = tabs[0][0];
    el.innerHTML = `<div class="tabs">${tabs.map(([k, v]) => `<button data-t="${k}" class="${k === st.tab ? 'on' : ''}">${v}</button>`).join('')}</div><div id="b"></div>`;
    el.querySelectorAll('[data-t]').forEach(b => b.onclick = () => { st.tab = b.dataset.t; render(); });
    await ({ orders, new: newOrder, tests, rec })[st.tab](el.querySelector('#b'));
  }
  async function orders(b) {
    const [list, od] = await Promise.all([api('/api/ph/lab/orders'), api('/api/ph/lab/overdue')]);
    b.innerHTML = `${od.length ? `<div class="card"><h3>${ic('alert-triangle')} Mẫu quá thời gian trả kết quả</h3>${od.map(o => `<p>${esc(o.sample_code)} · ${esc(o.partner_name)} · hẹn ${esc(App.date(o.due_at))}</p>`).join('')}</div>` : ''}
      <div class="card"><h3>Phiếu gửi mẫu</h3>${list.length ? `<table><tr><th>Mã mẫu</th><th>Bệnh nhân</th><th>Phòng XN</th><th>Lấy mẫu</th><th>Hẹn trả</th><th>Trạng thái</th><th></th></tr>
      ${list.map(o => `<tr><td>${esc(o.sample_code)}</td><td>${esc(o.patient_name)}</td><td>${esc(o.partner_name)}</td><td>${esc(App.date(o.collected_at))}</td><td>${o.overdue ? `<span class="tag bad">${esc(App.date(o.due_at))}</span>` : esc(App.date(o.due_at))}</td>
      <td><span class="tag ${ST[o.status][0]}">${ST[o.status][1]}</span>${o.result_text ? `<div class="muted">${esc(o.result_text)}</div>` : ''}</td><td class="actions">
      ${o.status === 'collected' ? `<button data-a="send" data-id="${o.id}">Gửi mẫu</button>` : ''}${o.status === 'sent' ? `<button data-a="res" data-id="${o.id}">Nhập kết quả</button>` : ''}${['collected', 'sent'].includes(o.status) ? `<button class="ghost" data-a="cancel" data-id="${o.id}">Hủy</button>` : ''}
      ${o.has_file ? `<a href="/api/ph/lab/orders/${o.id}/file" download><button type="button" class="ghost btn-icon" title="Tải PDF" aria-label="Tải PDF">${ic('download')}</button></a>` : ''}</td></tr>`).join('')}</table>` : App.empty('Chưa có phiếu gửi mẫu', 'flask')}</div>`;
    b.querySelectorAll('[data-a]').forEach(x => x.onclick = async () => {
      const id = x.dataset.id, a = x.dataset.a;
      if (a === 'send') await api(`/api/ph/lab/orders/${id}/send`, 'POST', {});
      if (a === 'cancel') { const reason = prompt('Lý do hủy:'); if (!reason) return; await api(`/api/ph/lab/orders/${id}/cancel`, 'POST', { reason }); }
      if (a === 'res') { const t = prompt('Kết quả (có thể đính kèm PDF sau):'); if (!t) return; await api(`/api/ph/lab/orders/${id}/result`, 'POST', { result_text: t }); }
      render();
    });
  }
  async function newOrder(b) {
    const [labs, tests] = await Promise.all([api('/api/ph/partner-options?type=lab'), api('/api/ph/lab/tests')]);
    b.innerHTML = `<form class="card" id="f"><h3>Lấy mẫu gửi phòng xét nghiệm</h3><div class="form-grid">${field('Mã bệnh nhân', '<input name="patient_id" type="number" required>')}${field('Phòng xét nghiệm', `<select name="partner_id">${labs.map(p => `<option value="${p.id}">${esc(p.name)}</option>`).join('')}</select>`)}
      ${field('Tình trạng mẫu', '<input name="sample_condition" value="Đạt" required>')}${field('Xét nghiệm (giữ Ctrl để chọn nhiều)', `<select name="test_ids" multiple size="5">${tests.filter(t => t.active).map(t => `<option value="${t.id}">${esc(t.partner_name)}: ${esc(t.name)} (${money(t.sale_price)})</option>`).join('')}</select>`)}</div>
      <label><input type="checkbox" name="consent"> Bệnh nhân đồng ý gửi mẫu và dữ liệu cho phòng xét nghiệm</label>
      <div class="toolbar" style="margin:10px 0 0"><button class="pri">${ic('flask')} Tạo phiếu</button></div></form>`;
    b.querySelector('#f').onsubmit = async (e) => {
      e.preventDefault(); const f = App.form(e.target); f.patient_id = Number(f.patient_id); f.partner_id = Number(f.partner_id); f.test_ids = (f.test_ids || []).map(Number);
      const r = await api('/api/ph/lab/orders', 'POST', f); App.toast('Mã mẫu ' + r.sample_code); st.tab = 'orders'; render();
    };
  }
  async function tests(b) {
    const [ts, ps] = await Promise.all([api('/api/ph/lab/tests'), api('/api/ph/partners')]);
    b.innerHTML = `<form class="card" id="f"><h3>Thêm xét nghiệm</h3><div class="form-grid">${field('Phòng xét nghiệm', `<select name="partner_id">${ps.filter(p => p.types.includes('lab')).map(p => `<option value="${p.id}">${esc(p.name)}</option>`).join('')}</select>`)}${field('Mã', '<input name="code" required>')}${field('Tên', '<input name="name" required>')}
      ${field('Giá gốc phải trả (₫)', '<input name="cost_price" type="number" min="0" step="1" value="0">')}${field('Giá bán (₫)', '<input name="sale_price" type="number" min="0" step="1" value="0">')}${field('Cam kết trả kết quả (giờ)', '<input name="turnaround_hours" type="number" min="1" step="1" value="48">')}</div>
      <div class="toolbar" style="margin:10px 0 0"><button class="pri">${ic('plus')} Thêm</button></div></form>
      <div class="card"><h3>Danh mục</h3>${ts.length ? `<table><tr><th>Phòng XN</th><th>Mã</th><th>Tên</th><th class="num">Giá gốc</th><th class="num">Giá bán</th><th class="num">Hẹn (giờ)</th></tr>${ts.map(t => `<tr><td>${esc(t.partner_name)}</td><td>${esc(t.code)}</td><td>${esc(t.name)}</td><td class="num">${money(t.cost_price)}</td><td class="num">${money(t.sale_price)}</td><td class="num">${t.turnaround_hours}</td></tr>`).join('')}</table>` : App.empty('Chưa có xét nghiệm', 'flask')}</div>`;
    b.querySelector('#f').onsubmit = async (e) => { e.preventDefault(); const f = App.form(e.target); f.partner_id = Number(f.partner_id); await api('/api/ph/lab/tests', 'POST', f); render(); };
  }
  async function rec(b) {
    const ps = (await api('/api/ph/partners')).filter(p => p.types.includes('lab'));
    b.innerHTML = `<div class="toolbar"><select id="pp">${ps.map(p => `<option value="${p.id}">${esc(p.name)}</option>`).join('')}</select><input id="fr" type="date"><input id="to" type="date"><button class="pri" id="go">${ic('search')} Đối chiếu</button></div><div id="out">${st.rec}</div>`;
    b.querySelector('#go').onclick = async () => {
      const r = await api(`/api/ph/lab/reconcile?partner_id=${b.querySelector('#pp').value}&from=${b.querySelector('#fr').value}&to=${b.querySelector('#to').value}`);
      b.querySelector('#out').innerHTML = `<div class="stats"><div class="stat"><div class="label">Số mẫu</div><div class="value">${r.samples}</div></div><div class="stat"><div class="label">Phải trả phòng XN</div><div class="value">${money(r.total_cost)}</div></div><div class="stat"><div class="label">Doanh thu bán</div><div class="value">${money(r.total_price)}</div></div></div>
        <div class="card"><table><tr><th>Mã mẫu</th><th>Gửi</th><th class="num">Giá gốc</th><th class="num">Giá bán</th></tr>${r.rows.map(x => `<tr><td>${esc(x.sample_code)}</td><td>${esc(App.date(x.sent_at))}</td><td class="num">${money(x.cost_total)}</td><td class="num">${money(x.price_total)}</td></tr>`).join('')}</table>${r.matches ? '<span class="tag ok">Khớp tổng các xét nghiệm</span>' : '<span class="tag bad">Không khớp</span>'}</div>`;
    };
  }
  await render();
});
