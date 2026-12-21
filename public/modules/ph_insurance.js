// KT-24: gói bảo hiểm, tính phần bảo hiểm/bệnh nhân, hồ sơ thanh toán theo kỳ, công nợ phải thu.
App.view('ph_insurance', async (el, App) => {
  const { esc, api, money } = App, ic = (n) => App.icon(n, 16), canClaim = App.hasRole('accountant') || App.hasRole('manager');
  const ST = { draft: ['', 'Nháp'], sent: ['warn', 'Đã gửi'], approved: ['ok', 'Đã duyệt'], rejected: ['bad', 'Từ chối'], paid: ['ok', 'Đã thanh toán'] };
  const st = { tab: 'calc', out: '' };
  const field = (l, i) => `<label>${l}${i}</label>`;
  async function render() {
    const tabs = [['calc', 'Tính bảo hiểm'], ...(canClaim ? [['claims', 'Hồ sơ thanh toán'], ['plans', 'Gói bảo hiểm']] : [])];
    el.innerHTML = `<div class="tabs">${tabs.map(([k, v]) => `<button data-t="${k}" class="${k === st.tab ? 'on' : ''}">${v}</button>`).join('')}</div><div id="b"></div>`;
    el.querySelectorAll('[data-t]').forEach(b => b.onclick = () => { st.tab = b.dataset.t; render(); });
    await ({ calc, claims, plans })[st.tab](el.querySelector('#b'));
  }
  async function calc(b) {
    b.innerHTML = `<form class="card" id="f"><h3>Tách phần bảo hiểm chi trả và phần tự trả</h3><div class="form-grid">${field('Mã lượt khám (visit_id)', '<input name="visit_id" type="number" required>')}${field('Mã hợp đồng bảo hiểm của bệnh nhân', '<input name="policy_id" type="number" required>')}</div>
      <div class="toolbar" style="margin:10px 0 0"><button class="pri">${ic('percent')} Tính</button></div></form><div id="res">${st.out}</div>`;
    b.querySelector('#f').onsubmit = async (e) => {
      e.preventDefault(); const f = App.form(e.target), c = await api('/api/ph/insurance/calc', 'POST', f);
      const html = `<div class="card"><h3>${esc(c.plan_name)} · BH chi trả ${c.insurer_pct}%</h3><table><tr><th>Khoản</th><th class="num">Chi phí</th><th class="num">BH chi trả</th><th class="num">Bệnh nhân trả</th></tr>
        ${c.lines.map(l => `<tr><td>${esc(l.name)} ${l.covered ? '' : '<span class="tag">Ngoài danh mục</span>'}</td><td class="num">${money(l.amount)}</td><td class="num">${money(l.insurer)}</td><td class="num">${money(l.patient)}</td></tr>`).join('')}
        <tr><td><b>Tổng</b></td><td class="num"><b>${money(c.total)}</b></td><td class="num"><b>${money(c.insurer_amount)}</b></td><td class="num"><b>${money(c.patient_amount)}</b></td></tr></table>
        <p class="muted">Hạn mức ${c.limit.limit ? money(c.limit.limit) + ', đã dùng ' + money(c.limit.used) + (c.limit.capped ? ' (đã chạm hạn mức)' : '') : 'không giới hạn'}</p>
        <button class="pri" id="sv">${ic('save')} Ghi nhận vào hồ sơ bảo hiểm</button></div>`;
      b.querySelector('#res').innerHTML = html;
      b.querySelector('#sv').onclick = async () => { await api('/api/ph/insurance/lines', 'POST', f); App.toast('Đã ghi nhận'); };
    };
  }
  async function claims(b) {
    const [cl, rv, ps] = await Promise.all([api('/api/ph/insurance/claims'), api('/api/ph/insurance/receivable'), api('/api/ph/partners')]);
    const ins = ps.filter(p => p.types.includes('insurance'));
    b.innerHTML = `<div class="stats"><div class="stat"><div class="label">Phải thu bảo hiểm</div><div class="value">${money(rv.receivable)}</div></div><div class="stat"><div class="label">Chưa vào hồ sơ</div><div class="value">${money(rv.unclaimed)}</div></div></div>
      <form class="card" id="nf"><h3>Lập hồ sơ theo kỳ</h3><div class="form-grid">${field('Công ty bảo hiểm', `<select name="partner_id">${ins.map(p => `<option value="${p.id}">${esc(p.name)}</option>`).join('')}</select>`)}${field('Từ ngày', '<input name="from" type="date" required>')}${field('Đến ngày', '<input name="to" type="date" required>')}</div>
      <div class="toolbar" style="margin:10px 0 0"><button class="pri">${ic('plus')} Lập hồ sơ</button></div></form>
      <div class="card"><h3>Hồ sơ</h3>${cl.length ? `<table><tr><th>Mã</th><th>Công ty</th><th>Kỳ</th><th class="num">Đề nghị</th><th class="num">Được duyệt</th><th>Trạng thái</th><th></th></tr>${cl.map(c => `<tr><td>${esc(c.code)}</td><td>${esc(c.partner_name)}</td><td>${esc(c.period_from)} → ${esc(c.period_to)}</td><td class="num">${money(c.total_requested)}</td><td class="num">${c.total_approved == null ? '—' : money(c.total_approved)}</td>
      <td><span class="tag ${ST[c.status][0]}">${ST[c.status][1]}</span>${c.reject_reason ? `<div class="muted">${esc(c.reject_reason)}</div>` : ''}</td><td class="actions">
      <a href="/api/ph/insurance/claims/${c.id}/export" download><button type="button" class="ghost btn-icon" title="Xuất Excel (CSV)" aria-label="Xuất Excel (CSV)">${ic('download')}</button></a>
      ${c.status === 'draft' ? `<button data-a="send" data-id="${c.id}">Gửi</button>` : ''}${c.status === 'sent' ? `<button data-a="ok" data-id="${c.id}">Được duyệt</button><button class="ghost" data-a="no" data-id="${c.id}">Từ chối</button>` : ''}
      ${c.status === 'approved' ? `<button data-a="pay" data-id="${c.id}">Đã thanh toán</button>` : ''}${c.status === 'rejected' && !c.resubmitted_to ? `<button data-a="re" data-id="${c.id}">Gửi lại</button>` : ''}</td></tr>`).join('')}</table>` : App.empty('Chưa có hồ sơ', 'shield')}</div>`;
    b.querySelector('#nf').onsubmit = async (e) => { e.preventDefault(); const f = App.form(e.target); f.partner_id = Number(f.partner_id); const r = await api('/api/ph/insurance/claims', 'POST', f); App.toast('Đã lập ' + r.code); render(); };
    b.querySelectorAll('[data-a]').forEach(x => x.onclick = async () => {
      const id = x.dataset.id, a = x.dataset.a, base = `/api/ph/insurance/claims/${id}/`;
      if (a === 'send') await api(base + 'send', 'POST', {});
      if (a === 'ok') await api(base + 'decide', 'POST', { decision: 'approved' });
      if (a === 'no') { const reason = prompt('Lý do bị từ chối:'); if (!reason) return; await api(base + 'decide', 'POST', { decision: 'rejected', reason }); }
      if (a === 'pay') await api(base + 'pay', 'POST', {});
      if (a === 're') await api(base + 'resubmit', 'POST', {});
      render();
    });
  }
  async function plans(b) {
    const [pl, ps] = await Promise.all([api('/api/ph/insurance/plans'), api('/api/ph/partners')]);
    const ins = ps.filter(p => p.types.includes('insurance'));
    b.innerHTML = `<form class="card" id="pf"><h3>Thêm gói bảo hiểm</h3><div class="form-grid">${field('Công ty bảo hiểm', `<select name="partner_id">${ins.map(p => `<option value="${p.id}">${esc(p.name)}</option>`).join('')}</select>`)}${field('Tên gói', '<input name="name" required>')}
      ${field('Bảo hiểm chi trả (%)', '<input name="insurer_pct" type="number" min="0" max="100" step="any" required>')}${field('Hạn mức (₫, 0 = không giới hạn)', '<input name="limit_amount" type="number" min="0" step="1" value="0">')}
      ${field('Nhóm dịch vụ được chi trả (cách nhau dấu phẩy, * = tất cả)', '<input name="cats" value="*">')}</div><div class="toolbar" style="margin:10px 0 0"><button class="pri">${ic('plus')} Thêm</button></div></form>
      <div class="card"><h3>Gói bảo hiểm</h3>${pl.length ? `<table><tr><th>Công ty</th><th>Gói</th><th class="num">BH trả %</th><th class="num">Đồng chi trả %</th><th class="num">Hạn mức</th></tr>${pl.map(p => `<tr><td>${esc(p.partner_name)}</td><td>${esc(p.name)}</td><td class="num">${p.insurer_pct}</td><td class="num">${p.patient_pct}</td><td class="num">${p.limit_amount ? money(p.limit_amount) : 'Không giới hạn'}</td></tr>`).join('')}</table>` : App.empty('Chưa có gói', 'shield')}</div>`;
    b.querySelector('#pf').onsubmit = async (e) => {
      e.preventDefault(); const f = App.form(e.target), cats = f.cats.trim() === '*' ? '*' : f.cats.split(',').map(s => s.trim()).filter(Boolean);
      await api('/api/ph/insurance/plans', 'POST', { partner_id: Number(f.partner_id), name: f.name, insurer_pct: f.insurer_pct, limit_amount: f.limit_amount || 0, coverage: { services: cats, drugs: true } }); render();
    };
  }
  await render();
});
